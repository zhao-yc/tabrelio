import { mysqlDataTransferLimits as limits, type MysqlDataTransferEndpoint } from '../shared/mysqlDataTransfer';
import { readTransferRows, type TransferContext, type TransferRows, type TransferTable } from './mysqlDataTransfer';
import { qualified } from './sql';
import { structureTaskQuery, type StructureTaskContext } from './structureDefinition';
import { readForeignKeyNamespace } from './tableForeignKeyNamespaceRead';

/** 使用完整原生及逻辑目录，不能把账号看不到的外键误当作没有引用。 */
async function incomingReplacementKeys(context: StructureTaskContext, target: MysqlDataTransferEndpoint,
  replacing: readonly TransferTable[]) {
  const { rows } = await structureTaskQuery<{ enabled: unknown }[]>(context, 'SELECT @@SESSION.foreign_key_checks AS enabled');
  if (rows.length !== 1 || rows[0].enabled !== 1 && rows[0].enabled !== '1')
    throw Error('目标外键检查未启用，未确认数据替换');
  const { evidence } = await readForeignKeyNamespace(context);
  if (evidence.kind !== 'complete') throw Error('无法完整核对替换目标的入向外键');
  const parents = new Set(replacing.map(table => table.name));
  return evidence.entries.filter(key => key.parent.database === target.database && parents.has(key.parent.table));
}

export async function assertTransferReplacementBoundary(context: StructureTaskContext, target: MysqlDataTransferEndpoint,
  replacing: readonly TransferTable[], tables: readonly TransferTable[]): Promise<void> {
  const selected = new Set(tables.map(table => table.name));
  const outside = (await incomingReplacementKeys(context, target, replacing))
    .find(key => key.child.database !== target.database || !selected.has(key.child.table));
  if (outside) throw Error(`替换目标表 ${outside.parent.table} 被批次外的表 ${outside.child.database}.${outside.child.table} 引用`);
}

/** 跨库替换始终启用外键。限制性引用由 InnoDB 核对，拒绝有副作用的删除动作。 */
export async function assertTransferReplacementActions(context: StructureTaskContext, endpoint: MysqlDataTransferEndpoint,
  replacing: readonly TransferTable[]): Promise<void> {
  const action = (await incomingReplacementKeys(context, endpoint, replacing))
    .find(key => key.onDelete !== 'RESTRICT' && key.onDelete !== 'NO ACTION');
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
