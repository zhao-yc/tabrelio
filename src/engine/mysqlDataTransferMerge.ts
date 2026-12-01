import { createHmac } from 'node:crypto';
import type { ResultSetHeader } from 'mysql2';
import { mysqlDataTransferLimits as limits, type MysqlDataTransferEndpoint, type MysqlDataTransferPrimaryMode } from '../shared/mysqlDataTransfer';
import { completionQuery } from './completionQuery';
import { readTransferRows, transferColumnExpression, transferParameter, transferValuePlaceholder, writeTransferRows,
  type TransferContext, type TransferRows, type TransferRowTable, type TransferTable, type TransferValues } from './mysqlDataTransfer';
import type { ExistingTransferTarget } from './mysqlDataTransferExisting';
import { identifier, qualified } from './sql';
import { readForeignKeyNamespace } from './tableForeignKeyNamespaceRead';
import type { StructureTaskContext } from './structureDefinition';

interface MergeColumns {
  target: ExistingTransferTarget;
  mode: MysqlDataTransferPrimaryMode;
  keys: number[];
  targetKeys: number[];
  projection: number[];
  update: number[];
  omitted: number[];
}
interface MergeRow {
  untouched?: string;
  retained?: string;
  projected?: string;
}
interface MergeFacts {
  before: TransferRows;
  matchedRows: number;
  insertedRows: number;
  retainedRows: number;
  skippedSourceRows?: number;
}
export interface MergeTargetState extends MergeFacts { rows: Map<string, MergeRow>; }
type Budget = { rows: number; bytes: number };
const hash = (key: Buffer, values: TransferValues) => createHmac('sha256', key).update(JSON.stringify(values)).digest('base64');
const extract = (row: TransferValues, indexes: readonly number[]) => indexes.map(index => row[index]);

/** 主键配对使用完整有序元组的原值，区分排序规则下相等但字节不同的文本。 */
export function transferMergePrimary(table: TransferTable, selected: TransferRowTable): number[] {
  const key = table.indexes.find(index => index.kind === 'primary' && index.method === 'BTREE');
  if (!key?.parts.length || key.parts.some(part => part.prefixLength !== undefined || !part.columnName))
    throw Error('表「' + table.name + '」须有完整的主键才能合并');
  const indexes = key.parts.map(part => selected.columns.findIndex(column => column.name === part.columnName && !column.generated));
  if (indexes.some(index => index < 0)) throw Error('表「' + table.name + '」的全部主键字段都须参与映射');
  return indexes;
}

export function transferMergeKey(key: Buffer, row: TransferValues, indexes: readonly number[]): string {
  const values = extract(row, indexes);
  if (values.some(value => typeof value !== 'string')) throw Error('合并记录的主键值无法完整核对');
  return hash(key, values);
}

/** 使用源主键顺序核对映射，目标复合主键可以使用不同的字段顺序。 */
export function planTransferMerge(source: TransferTable, target: ExistingTransferTarget, mode: MysqlDataTransferPrimaryMode): MergeColumns {
  const selected = { ...target.write, name: source.name, columns: target.mapping.fields.flatMap(field => field.target === null ?
    [] : [source.columns.find(column => column.name === field.source)!]) };
  const keys = transferMergePrimary(source, selected), targetKeys = transferMergePrimary(target.table, target.table);
  const projection = target.write.columns.map(column => target.table.columns.findIndex(actual => actual.name === column.name));
  const matched = keys.map(index => projection[index]);
  if (targetKeys.length !== matched.length || matched.some(index => !targetKeys.includes(index)))
    throw Error('表「' + target.table.name + '」的主键须与源主键完整配对');
  return { target, mode, keys, targetKeys: matched, projection,
    update: mode === 'insertMissing' ? [] : target.write.columns.flatMap((column, index) => column.generated || keys.includes(index) ? [] : [index]),
    omitted: target.table.columns.flatMap((column, index) => column.generated || projection.includes(index) ? [] : [index]) };
}

/** 禁止合并改写有外键引用的非主键和生成列，避免事务内触发任何表外级联更新。 */
export async function assertTransferMergeBoundary(context: StructureTaskContext, endpoint: MysqlDataTransferEndpoint,
  plans: readonly MergeColumns[], facts: readonly MergeFacts[]): Promise<void> {
  const updated = new Map(plans.flatMap(({ target, update }, index) => !update.length || !facts[index].matchedRows ? [] :
    [[target.table.name, new Set([...update.map(slot => target.write.columns[slot].name),
      ...target.table.columns.filter(column => column.generated).map(column => column.name)].map(name => name.toLowerCase()))] as const]));
  if (!updated.size) return;
  const { evidence } = await readForeignKeyNamespace(context);
  if (evidence.kind !== 'complete') throw Error('无法完整核对合并目标的入向外键');
  const outside = evidence.entries.find(key => key.parent.database === endpoint.database &&
    key.parentColumns.some(column => updated.get(key.parent.table)?.has(column.toLowerCase())));
  if (outside) throw Error('合并会更新外键「' + outside.name + '」引用的目标字段，未写入数据');
}

/** 预览只保留摘要和行数。执行用当前读锁定全表，并按主键记录写入及保留字段的验证证据。 */
export async function readTransferMergeTarget(context: TransferContext, endpoint: MysqlDataTransferEndpoint, plan: MergeColumns,
  incoming: ReadonlySet<string>, key: Buffer, budget: Budget, lock = false): Promise<MergeTargetState> {
  const rows = new Map<string, MergeRow>();
  let matchingKeys = 0;
  const before = await readTransferRows(context, endpoint, plan.target.table, budget, key, {
    lock: lock ? 'update' : undefined, async accept(row) {
      const identity = transferMergeKey(key, row, plan.targetKeys);
      if (rows.has(identity)) throw Error('合并目标含无法区分的主键值');
      const hit = incoming.has(identity);
      if (hit) matchingKeys++;
      // 仅新增时把所有原行作为整行保留证据，包括键已存在的来源行。
      const updates = hit && plan.mode !== 'insertMissing';
      rows.set(identity, !lock ? {} : updates ? { retained: hash(key, extract(row, plan.omitted)) } : { untouched: hash(key, row) });
    },
  });
  budget.rows -= before.records; budget.bytes -= before.bytes;
  const matchedRows = plan.mode === 'insertMissing' ? 0 : matchingKeys;
  const insertedRows = plan.mode === 'updateExisting' ? 0 : incoming.size - matchingKeys;
  return { before, matchedRows, insertedRows, retainedRows: before.records - matchedRows, rows,
    ...(plan.mode !== 'merge' ? { skippedSourceRows: incoming.size - matchedRows - insertedRows } : {}) };
}

export const transferMergeFacts = ({ rows: _rows, ...facts }: MergeTargetState): MergeFacts => facts;

/** 预处理参数携带每行完整主键。布尔连接再次核对原始编码，避免排序规则替换主键。 */
function mergeUpdate(plan: MergeColumns, endpoint: MysqlDataTransferEndpoint, rows: number) {
  const { target, keys, update } = plan;
  const keyColumns = keys.map(index => target.write.columns[index]);
  const fields = update.map(index => target.write.columns[index]);
  const projection = [...keyColumns.map((column, index) => (['DOUBLE', 'FLOAT'].includes(column.typeName) ? '?' : 'CAST(? AS CHAR CHARACTER SET ascii)') + ' AS k' + index),
    ...fields.map((column, index) => transferValuePlaceholder(column) + ' AS v' + index)].join(', ');
  const identity = keyColumns.map((column, index) => {
    const original = 'dest.' + identifier(column.name), incoming = 'incoming.k' + index;
    if (['DOUBLE', 'FLOAT'].includes(column.typeName)) return original + ' = ' + incoming;
    if (column.binary) return original + ' = UNHEX(' + incoming + ')';
    const exact = transferColumnExpression(original, column.typeName, column.binary) + ' = ' + incoming;
    const text = 'CONVERT(UNHEX(' + incoming + ') USING utf8mb4)';
    if (/^(?:TINYINT|SMALLINT|MEDIUMINT|INT|INTEGER|BIGINT)$/.test(column.typeName))
      return original + ' = CAST(' + text + ' AS DECIMAL(20,0)) AND ' + exact;
    return exact;
  }).join(' AND ');
  const setters = fields.map((column, index) => 'dest.' + identifier(column.name) + ' = incoming.v' + index);
  const written = new Set(fields.map(column => column.name));
  // 自动更新时间也可能是主键。显式保留所有未写的自动时间，防止服务器移动匹配行的主键。
  for (const column of target.table.columns.filter(column => column.onUpdate && !written.has(column.name))) {
    const field = 'dest.' + identifier(column.name);
    setters.push(field + ' = ' + field);
  }
  return 'UPDATE ' + qualified(endpoint.database, target.table.name) + ' AS dest JOIN (' +
    Array<string>(rows).fill('SELECT ' + projection).join(' UNION ALL ') + ') AS incoming ON ' + identity + ' SET ' + setters.join(', ');
}

export function transferMergeUpdateSql(endpoint: MysqlDataTransferEndpoint, plan: MergeColumns): string | undefined {
  return plan.update.length ? mergeUpdate(plan, endpoint, 1) : undefined;
}

/** 先按已锁定的主键拆分 UPDATE 和 INSERT。其他唯一索引冲突由服务器拒绝。 */
export async function writeTransferMergeRows(context: StructureTaskContext, endpoint: MysqlDataTransferEndpoint, plan: MergeColumns,
  state: MergeTargetState, batch: readonly TransferValues[], key: Buffer, writing: () => void): Promise<void> {
  const inserts: TransferValues[] = [], updates: (string | number | null)[] = [];
  let updatesCount = 0;
  for (const row of batch) {
    const id = transferMergeKey(key, row, plan.keys), before = state.rows.get(id);
    if (before ? plan.mode === 'insertMissing' : plan.mode === 'updateExisting') continue;
    const projected = hash(key, row);
    if (!before) { inserts.push(row); state.rows.set(id, { projected }); continue; }
    if (before.untouched || before.projected) throw Error('合并的主键配对与预览不一致');
    before.projected = projected;
    if (!plan.update.length) continue;
    updatesCount++;
    for (const index of plan.keys) {
      const column = plan.target.write.columns[index];
      updates.push(['DOUBLE', 'FLOAT'].includes(column.typeName) ? transferParameter(column, row[index]) : row[index]);
    }
    for (const index of plan.update) updates.push(transferParameter(plan.target.write.columns[index], row[index]));
  }
  if (updatesCount) {
    const { rows } = await completionQuery<ResultSetHeader>(context.managed, context, mergeUpdate(plan, endpoint, updatesCount), updates, writing);
    if (rows.warningStatus !== 0 || !Number.isSafeInteger(rows.affectedRows) || rows.affectedRows < 0 || rows.affectedRows > updatesCount)
      throw Error('按主键更新返回警告或记录数异常');
  }
  if (inserts.length) {
    writing();
    await writeTransferRows(context, endpoint, plan.target.write, inserts);
  }
}

/** 验证新增行及更新字段，核对所有目标独有记录和匹配行未映射的普通字段。 */
export async function verifyTransferMergeTarget(context: TransferContext, endpoint: MysqlDataTransferEndpoint, plan: MergeColumns,
  state: MergeTargetState, budget: Budget, key: Buffer): Promise<void> {
  const { rows } = state;
  const expected = rows.size;
  const result = await readTransferRows(context, endpoint, plan.target.table, budget, key, { lock: 'share', async accept(row) {
    const id = transferMergeKey(key, row, plan.targetKeys), entry = rows.get(id);
    if (!entry || (entry.untouched ? entry.untouched !== hash(key, row) :
        entry.projected !== hash(key, extract(row, plan.projection)) ||
        entry.retained !== undefined && entry.retained !== hash(key, extract(row, plan.omitted))))
      throw Error('按主键合并后的目标记录与预览不一致');
    rows.delete(id);
  } });
  if (rows.size || result.records !== expected) throw Error('按主键合并后的记录数与预览不一致');
  budget.rows -= result.records; budget.bytes -= result.bytes;
}

export const newTransferMergeBudget = (): Budget => ({ rows: limits.rows, bytes: limits.bytes });
