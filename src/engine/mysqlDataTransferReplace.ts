import { mysqlDataTransferLimits as limits, type MysqlDataTransferEndpoint, type MysqlDataTransferTableReference } from '../shared/mysqlDataTransfer';
import { readTransferRows, type TransferContext, type TransferRows, type TransferTable } from './mysqlDataTransfer';
import { qualified } from './sql';
import { structureTaskQuery, type StructureTaskContext } from './structureDefinition';
import { foreignKeyNamespaceRelationKey } from './tableForeignKeyNamespaceEvidence';
import { readForeignKeyNamespace } from './tableForeignKeyNamespaceRead';

/** 使用完整原生及逻辑目录，不能把账号看不到的外键误当作没有引用。 */
async function incomingReplacementKeys(context: StructureTaskContext, target: MysqlDataTransferEndpoint,
  replacing: readonly Pick<TransferTable, 'name'>[]) {
  const { rows } = await structureTaskQuery<{ enabled: unknown }[]>(context, 'SELECT @@SESSION.foreign_key_checks AS enabled');
  if (rows.length !== 1 || rows[0].enabled !== 1 && rows[0].enabled !== '1')
    throw Error('目标外键检查未启用，未确认数据替换');
  const { evidence } = await readForeignKeyNamespace(context, { allowMacMode2: true, allowMysqlMode1: true });
  if (evidence.kind !== 'complete') throw Error('无法完整核对替换目标的入向外键');
  const keyOf = (reference: MysqlDataTransferTableReference) => foreignKeyNamespaceRelationKey(evidence.facts, reference);
  const parents = new Map(replacing.map(table => [keyOf({ database: target.database, table: table.name }), table.name]));
  const keys = evidence.entries.filter(key => parents.has(keyOf(key.parent)));
  return { keys, keyOf, parents, facts: evidence.facts };
}

export async function assertTransferReplacementBoundary(context: StructureTaskContext, target: MysqlDataTransferEndpoint,
  replacing: readonly TransferTable[], tables: readonly TransferTable[]): Promise<void> {
  const { keys, keyOf, parents, facts } = await incomingReplacementKeys(context, target, replacing);
  const selected = new Map(tables.map(table => [keyOf({ database: target.database, table: table.name }), table]));
  const outside = keys.find(key => !selected.has(keyOf(key.child)));
  if (outside) throw Error(`替换目标表 ${parents.get(keyOf(outside.parent))} 被批次外的表 ${outside.child.database}.${outside.child.table} 引用`);
  // 替换可能短暂关闭本会话外键检查，批内引用必须已用真实拼写纳入排序和复核。
  if (facts.lowerCaseTableNames !== 0 && keys.some(key => !selected.get(keyOf(key.child))!.foreignKeys.some(planned =>
    planned.name === key.name && planned.parent.database === target.database && planned.parent.table === parents.get(keyOf(key.parent)))))
    throw Error('无法核对替换计划与实际批内外键，未确认数据替换');
}

/** 跨库替换始终启用外键。限制性引用由 InnoDB 核对，拒绝有副作用的删除动作。 */
export async function assertTransferReplacementActions(context: StructureTaskContext, endpoint: MysqlDataTransferEndpoint,
  replacing: readonly Pick<TransferTable, 'name'>[]): Promise<void> {
  const { keys } = await incomingReplacementKeys(context, endpoint, replacing);
  const action = keys.find(key => key.onDelete !== 'RESTRICT' && key.onDelete !== 'NO ACTION');
  if (action) throw Error('目标表「' + action.parent.table + '」存在可能级联删除或清空引用列的外键');
}

/** 预览读取快照，执行以当前读锁定和复核相同的内容及键范围。缺省范围沿用整表替换。 */
export async function readReplacementTargetRows(context: TransferContext, endpoint: MysqlDataTransferEndpoint,
  replacements: readonly { table: TransferTable; where?: string }[], key: Buffer, lock?: 'update'): Promise<TransferRows[]> {
  const remaining = { rows: limits.rows as number, bytes: limits.bytes as number }, output: TransferRows[] = [];
  for (const { table, where } of replacements) {
    const rows = await readTransferRows(context, endpoint, table, remaining, key, { lock, where });
    remaining.rows -= rows.records; remaining.bytes -= rows.bytes;
    output.push(rows);
  }
  return output;
}

/** 使用事务内 DELETE 而非会隐式提交的 TRUNCATE。 */
export function transferDeleteSql(endpoint: MysqlDataTransferEndpoint, table: TransferTable, where?: string): string {
  return 'DELETE FROM ' + qualified(endpoint.database, table.name) + (where ?? '');
}
