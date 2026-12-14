import { z } from 'zod';
import type { TaskRecord } from './contracts';
import { batchSyncLimits, type BatchSyncCounts, type requireBatchSyncSelection } from './dataCompareBatchSync';
import type { SqliteWriteFact } from './sqliteTableEdit';

const count = z.number().int().min(0).max(batchSyncLimits.selected);
const label = z.string().min(1).max(1024).refine(value => !value.includes('\0'));
const counts = z.object({ insert: count, update: count, delete: count }).strict();
const outcome = z.enum(['pending', 'committed', 'rolled-back', 'not-sent', 'unknown']);
const syncReceiptRows = (value: BatchSyncCounts) => value.insert + value.update + value.delete;
export const syncReceiptCount = (receipt: { tables: readonly { counts: BatchSyncCounts }[] }) =>
  receipt.tables.reduce((total, item) => total + syncReceiptRows(item.counts), 0);

/** 持久回执来自 Main 认领的表对及事务终态，仅包含显示名称和操作计数。 */
export const batchSyncReceiptSchema = z.object({
  engine: z.enum(['sqlite', 'postgresql', 'mysql', 'mariadb']),
  target: z.object({ connection: label, database: label }).strict(),
  tables: z.array(z.object({ table: label, counts }).strict()).min(1).max(32),
  outcome,
}).strict().refine(receipt => new Set(receipt.tables.map(item => item.table)).size === receipt.tables.length &&
  receipt.tables.every(item => syncReceiptRows(item.counts) > 0) && syncReceiptCount(receipt) <= batchSyncLimits.selected,
'数据同步回执的表范围或计数无效');

export type BatchSyncReceipt = z.infer<typeof batchSyncReceiptSchema>;
export type BatchSyncReceiptOutcome = BatchSyncReceipt['outcome'];

export const batchSyncReceiptZh = {
  title: '多表数据同步', detail: '查看逐表回执',
  table: '右侧表', insert: '插入', update: '更新', delete: '删除',
  committedScope: '已提交差异', selectedScope: '本次所选差异',
  total: (count: number, scope: string) => `${scope} ${count} 条`,
  pending: '正在提交多表同步', committed: '多表同步已确认提交', 'rolled-back': '多表同步事务已确认回滚',
  'not-sent': '多表同步写入尚未发送', unknown: '多表同步终态待核对，请先核对右侧数据',
} as const;

export function createBatchSyncReceipt(engine: BatchSyncReceipt['engine'], target: BatchSyncReceipt['target'],
  tables: readonly { table: string }[], selection: ReturnType<typeof requireBatchSyncSelection>): BatchSyncReceipt {
  return batchSyncReceiptSchema.parse({ engine, target, outcome: 'pending',
    tables: selection.groups.map(({ tableIndex, counts }) => ({ table: tables[tableIndex].table, counts })) });
}

export function batchSyncReceiptStatus(receipt: BatchSyncReceipt): TaskRecord['status'] {
  return receipt.outcome === 'pending' ? 'running' : receipt.outcome === 'committed' ? 'completed' : 'failed';
}

export function batchSyncReceiptTaskKind(engine: BatchSyncReceipt['engine']) {
  return engine === 'sqlite' ? 'sqlite.tableEdit.apply' : engine === 'postgresql' ? 'postgres.compareData.batchApply' : 'mysql.compareData.batchApply';
}

/** SQLite在原写入记录中确认ACK。只有表范围及行数准确对应时才可恢复逐表提交事实。 */
export function sqliteBatchSyncReceiptOutcome(receipt: BatchSyncReceipt, fact: SqliteWriteFact | undefined): BatchSyncReceiptOutcome | undefined {
  if (receipt.engine !== 'sqlite' || !fact || fact.target.database !== receipt.target.database ||
    syncReceiptCount(receipt) !== fact.requestedRows ||
    JSON.stringify(receipt.tables.map(item => item.table)) !== JSON.stringify(fact.batchTables ?? [fact.target.table])) return;
  if (fact.commitAcknowledged) return fact.appliedRows === fact.requestedRows ? 'committed' : 'unknown';
  if (fact.rollbackAcknowledged) return 'rolled-back';
  if (fact.phase === 'unknown') return 'unknown';
}

/** 重启只恢复已记录的事务事实。上次运行中的网络任务保持待核对。 */
export function recoverBatchSyncTask(task: TaskRecord): TaskRecord {
  const { batchSyncReceipt: input, errors: _errors, ...safe } = task;
  const parsed = batchSyncReceiptSchema.safeParse(input);
  const receipt = parsed.success ? parsed.data : undefined;
  if (!receipt || task.kind !== batchSyncReceiptTaskKind(receipt.engine)) return safe;
  const outcome = receipt.engine === 'sqlite' ? sqliteBatchSyncReceiptOutcome(receipt, task.sqliteWrite) ??
    (receipt.outcome === 'not-sent' ? 'not-sent' : 'unknown') : receipt.outcome === 'pending' ? 'unknown' : receipt.outcome;
  const recovered = { ...receipt, outcome };
  return { ...safe, batchSyncReceipt: recovered, status: batchSyncReceiptStatus(recovered), progress: outcome === 'committed' ? 100 : 0,
    message: batchSyncReceiptZh[outcome], finishedAt: task.finishedAt ?? new Date().toISOString() };
}
