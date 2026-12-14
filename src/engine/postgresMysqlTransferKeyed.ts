import { randomUUID } from 'node:crypto';
import type { FileImportConflictCounts } from '../shared/fileImportConflict';
import type { MysqlDataTransferEndpoint } from '../shared/mysqlDataTransfer';
import { completionQuery } from './completionQuery';
import { transferColumnExpression, writeTransferRows, type TransferContext, type TransferRowTable, type TransferValues } from './mysqlDataTransfer';
import { readTransferMergeTarget, transferMergeKey, type MergeColumns, type MergeTargetState } from './mysqlDataTransferMerge';
import { identifier, qualified } from './sql';
import { structureTaskQuery } from './structureDefinition';

type Column = TransferRowTable['columns'][number];
const ordinal: Column = { name: 'row_no', type: 'int', typeName: 'INT', binary: false, allowsOmission: false, typeSignature: '', expression: '' };
const pageSize = 100;

function encodedKey(values: unknown[], columns: Column[]): TransferValues {
  return values.map((value, index) => {
    if (typeof value === 'number' && ['FLOAT', 'DOUBLE'].includes(columns[index].typeName) && Number.isFinite(value)) {
      const bytes = Buffer.alloc(8);
      bytes.writeDoubleBE(value);
      return bytes.toString('hex').toUpperCase();
    }
    if (value === null || typeof value === 'string' && value.length % 2 === 0 && /^[0-9A-F]*$/.test(value)) return value;
    throw Error('无法核对目标匹配键的原值');
  });
}

/** 复用真实列类型和编码声明。只暂存本批的键；临时表的唯一索引按目标规则判重。 */
function stageColumn(column: Column) {
  const [, charset, collation] = JSON.parse(column.typeSignature) as [unknown, string | null, string | null];
  const bare = identifier(column.name) + ' ' + column.type;
  if (charset === null && collation === null) return bare + ' NOT NULL';
  if (!charset || !collation || !/^[A-Za-z0-9_]+$/.test(charset) || !/^[A-Za-z0-9_]+$/.test(collation))
    throw Error('无法确认目标匹配键列的字符集和排序规则');
  return bare + ' CHARACTER SET ' + charset + ' COLLATE ' + collation + ' NOT NULL';
}

export interface PostgresMysqlKeyedState {
  state: MergeTargetState;
  normalize(row: TransferValues): TransferValues;
}

/** 比较源键与目标原值。实际更新沿用已锁定的目标键，不改变大小写等原始表示。 */
export async function readPostgresMysqlMatches(context: TransferContext, endpoint: MysqlDataTransferEndpoint, plan: MergeColumns,
  batches: AsyncIterable<TransferValues[]>, total: number, digestKey: Buffer, budget: { rows: number; bytes: number }, writing: boolean): Promise<PostgresMysqlKeyedState> {
  if (!total) return { state: await readTransferMergeTarget(context, endpoint, plan, new Set(), digestKey, budget, writing), normalize: row => row };
  const actual = plan.keys.map(index => plan.target.write.columns[index]);
  const columns = actual.map((column, index) => ({ ...column, name: 'k' + index }));
  const stage: TransferRowTable = { name: 'tabrelio_keys_' + randomUUID().replaceAll('-', ''), columns: [ordinal, ...columns], dialect: plan.target.table.dialect };
  const temp = qualified(endpoint.database, stage.name);
  const index = columns.map(column => identifier(column.name)).join(', ');
  await structureTaskQuery(context, `CREATE TEMPORARY TABLE ${temp} (row_no INT PRIMARY KEY, ${columns.map(stageColumn).join(', ')}, UNIQUE (${index})) ENGINE=InnoDB`);
  const sourceKeys: string[] = [];
  for await (const batch of batches) {
    const keys = batch.map(row => {
      const values = plan.keys.map(index => row[index]);
      const hash = transferMergeKey(digestKey, values);
      if (!hash) throw Error('来源匹配键不能包含空值');
      sourceKeys.push(hash);
      return [Buffer.from(String(sourceKeys.length)).toString('hex'), ...values];
    });
    try { await writeTransferRows(context, endpoint, stage, keys); }
    catch (reason) {
      if ((reason as { code?: string })?.code === 'ER_DUP_ENTRY') throw Error('来源匹配键按目标规则存在重复值');
      throw reason;
    }
  }
  if (sourceKeys.length !== total) throw Error('暂存匹配键的数量与来源记录不符');
  const normalized = new Map<string, TransferValues>();
  const state = await readTransferMergeTarget(context, endpoint, plan, async () => {
    const keySet = new Set<string>();
    const table = qualified(endpoint.database, plan.target.write.name);
    const projection = columns.flatMap((column, i) => [
      transferColumnExpression('src.' + identifier(column.name), column.typeName, column.binary) + ' AS s' + i,
      transferColumnExpression('dest.' + identifier(actual[i].name), column.typeName, column.binary) + ' AS d' + i,
    ]).join(', ');
    const on = columns.map((column, i) => 'src.' + identifier(column.name) + ' = dest.' + identifier(actual[i].name)).join(' AND ');
    const sql = `SELECT src.row_no, ${projection} FROM ${temp} src LEFT JOIN ${table} dest ON ${on} ` +
      `WHERE src.row_no > ? ORDER BY src.row_no LIMIT ${pageSize}${writing ? ' FOR UPDATE' : ''}`;
    let processed = 0;
    while (processed < total) {
      const { rows } = await completionQuery<Record<string, unknown>[]>(context.managed, context, sql, [processed]);
      if (rows.length !== Math.min(pageSize, total - processed) || (await structureTaskQuery<unknown[]>(context, 'SHOW WARNINGS LIMIT 1')).rows.length)
        throw Error('匹配键读取的行数或警告终态异常');
      for (const row of rows) {
        const original = transferMergeKey(digestKey, encodedKey(columns.map((_, i) => row['s' + i]), columns));
        if (Number(row.row_no) !== processed + 1 || original !== sourceKeys[processed++]) throw Error('目标类型转换改变了来源匹配键');
        const values = encodedKey(columns.map((_, i) => row['d' + i]), columns);
        const destination = transferMergeKey(digestKey, values);
        if (!destination && !values.every(value => value === null)) throw Error('目标匹配键读取不完整');
        if (destination && destination !== original) normalized.set(original!, values);
        keySet.add(destination ?? original!);
      }
    }
    if (keySet.size !== total) throw Error('来源匹配键未能唯一绑定目标');
    return keySet;
  }, digestKey, budget, writing);
  await structureTaskQuery(context, 'DROP TEMPORARY TABLE ' + temp);
  return { state, normalize(row) {
    const original = transferMergeKey(digestKey, row, plan.keys);
    const actual = original ? normalized.get(original) : undefined;
    if (!actual) return row;
    const next = [...row];
    for (const [i, index] of plan.keys.entries()) next[index] = actual[i];
    return next;
  } };
}

export function postgresMysqlMatchCounts(plan: MergeColumns, state: MergeTargetState): FileImportConflictCounts {
  return { inserted: state.insertedRows, matchedUpdates: plan.update.length ? state.matchedRows : 0,
    skippedExisting: plan.mode === 'insertMissing' ? state.skippedSourceRows ?? 0 : plan.update.length ? 0 : state.matchedRows,
    skippedMissing: plan.mode === 'updateExisting' ? state.skippedSourceRows ?? 0 : 0 };
}
