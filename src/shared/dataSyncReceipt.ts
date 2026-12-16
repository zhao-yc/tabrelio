import { z } from 'zod';
import type { TaskRecord } from './contracts';
import { batchSyncLimits, type BatchSyncCounts, type requireBatchSyncSelection } from './dataCompareBatchSync';
import type { SqliteWriteFact } from './sqliteTableEdit';
import type { FileImportConflictCounts } from './fileImportConflict';
import type { CrossEngineSyncRow, PostgresMysqlTransferPreview, PostgresMysqlTransferResult } from './postgresMysqlTransfer';

const count = z.number().int().min(0).max(batchSyncLimits.selected);
const label = z.string().min(1).max(1024).refine(value => !value.includes('\0'));
const counts = z.object({ insert: count, update: count, delete: count }).strict();
const outcome = z.enum(['pending', 'committed', 'rolled-back', 'not-sent', 'unknown']);
const syncReceiptRows = (value: BatchSyncCounts) => value.insert + value.update + value.delete;
export const syncReceiptCount = (receipt: { tables: readonly { counts: BatchSyncCounts }[] }) =>
  receipt.tables.reduce((total, item) => total + syncReceiptRows(item.counts), 0);

/** 持久回执来自 Main 认领的表对及事务终态，仅包含显示名称和操作计数。 */
export const dataSyncReceiptSchema = z.object({
  mode: z.enum(['single', 'batch']).default('batch'),
  engine: z.enum(['sqlite', 'postgresql', 'mysql', 'mariadb']),
  target: z.object({ connection: label, database: label }).strict(),
  source: z.object({ connection: label, database: label, dialect: z.enum(['postgresql', 'mysql', 'mariadb']) }).strict().optional(),
  tables: z.array(z.object({ table: label, sourceTable: label.optional(), counts }).strict()).min(1).max(32),
  outcome,
}).strict().refine(receipt => (receipt.mode === 'batch' || receipt.tables.length === 1) &&
  new Set(receipt.tables.map(item => item.table)).size === receipt.tables.length &&
  receipt.tables.every(item => syncReceiptRows(item.counts) > 0 && !!item.sourceTable === !!receipt.source) &&
  (!receipt.source || receipt.engine !== 'sqlite' && (receipt.source.dialect === 'postgresql') !== (receipt.engine === 'postgresql')) &&
  syncReceiptCount(receipt) <= batchSyncLimits.selected,
'数据同步回执的表范围或计数无效');

export type DataSyncReceipt = z.infer<typeof dataSyncReceiptSchema>;
export type DataSyncReceiptOutcome = DataSyncReceipt['outcome'];

export const dataSyncReceiptZh = {
  title: '多表数据同步', detail: '查看逐表回执',
  singleTitle: '单表数据同步', singleDetail: '查看同步回执',
  crossEngineTitle: '跨库数据同步', source: '来源', target: '目标', sourceTable: '来源表', targetTable: '目标表',
  table: '右侧表', insert: '插入', update: '更新', delete: '删除',
  committedScope: '已提交差异', selectedScope: '本次所选差异',
  total: (count: number, scope: string) => `${scope} ${count} 条`,
  pending: '正在提交多表同步', committed: '多表同步已确认提交', 'rolled-back': '多表同步事务已确认回滚',
  'not-sent': '多表同步写入尚未发送', unknown: '多表同步终态待核对，请先核对右侧数据',
} as const;

const singleMessages: Record<DataSyncReceiptOutcome, string> = {
  pending: '正在提交单表同步', committed: '单表同步已确认提交', 'rolled-back': '单表同步事务已确认回滚',
  'not-sent': '单表同步写入尚未发送', unknown: '单表同步终态待核对，请先核对右侧数据',
};
const crossEngineMessages: Record<DataSyncReceiptOutcome, string> = {
  pending: '正在提交跨库数据同步', committed: '跨库数据同步已确认提交', 'rolled-back': '跨库数据同步事务已确认回滚',
  'not-sent': '跨库数据同步写入尚未发送', unknown: '跨库数据同步结果待核对，请先检查目标数据库',
};

export function dataSyncReceiptMessage(receipt: DataSyncReceipt): string {
  return receipt.source ? crossEngineMessages[receipt.outcome] : receipt.mode === 'single' ? singleMessages[receipt.outcome] : dataSyncReceiptZh[receipt.outcome];
}

export function dataSyncReceiptTitle(receipt: DataSyncReceipt): string {
  return receipt.source ? dataSyncReceiptZh.crossEngineTitle : receipt.mode === 'single' ? dataSyncReceiptZh.singleTitle : dataSyncReceiptZh.title;
}

export function createDataSyncReceipt(engine: DataSyncReceipt['engine'], target: DataSyncReceipt['target'],
  mode: DataSyncReceipt['mode'], tables: DataSyncReceipt['tables']): DataSyncReceipt {
  return dataSyncReceiptSchema.parse({ engine, target, mode, tables, outcome: 'pending' });
}

export function createBatchSyncReceipt(engine: DataSyncReceipt['engine'], target: DataSyncReceipt['target'],
  tables: readonly { table: string }[], selection: ReturnType<typeof requireBatchSyncSelection>): DataSyncReceipt {
  return createDataSyncReceipt(engine, target, 'batch', selection.groups.map(({ tableIndex, counts }) => ({ table: tables[tableIndex].table, counts })));
}

function crossEngineSyncCounts(records: number, matching?: FileImportConflictCounts, deleted = 0): BatchSyncCounts | undefined {
  const result = { insert: matching?.inserted ?? 0, update: matching?.matchedUpdates ?? 0, delete: deleted };
  return records === result.insert + result.update && !matching?.skippedExisting && !matching?.skippedMissing &&
    counts.safeParse(result).success ? result : undefined;
}

/** 预览的原生计数必须覆盖本次选择的每类操作。持久回执只保留表对、方向及计数。 */
export function createCrossEngineSyncReceipt(source: NonNullable<DataSyncReceipt['source']>,
  target: DataSyncReceipt['target'] & { dialect: Exclude<DataSyncReceipt['engine'], 'sqlite'> },
  rows: readonly CrossEngineSyncRow[], preview: PostgresMysqlTransferPreview): DataSyncReceipt {
  const { dialect: engine, ...destination } = target;
  const expected = { insert: 0, update: 0, delete: 0 };
  const sides = { source: 'insert', changed: 'update', target: 'delete' } as const;
  for (const row of rows) expected[sides[row.side]]++;
  const totals = { insert: 0, update: 0, delete: 0 };
  const invalid = '跨库同步预览与所选差异不一致，请重新核对';
  const tables = preview.tables.map(table => {
    const actual = crossEngineSyncCounts(table.records, table.matching?.counts, table.deleted);
    if (!actual || table.creation || table.replacement || table.referenceOnly) throw Error(invalid);
    totals.insert += actual.insert; totals.update += actual.update; totals.delete += actual.delete;
    return { table: table.target, sourceTable: table.source, counts: actual };
  });
  if (totals.insert !== expected.insert || totals.update !== expected.update || totals.delete !== expected.delete ||
      preview.records !== totals.insert + totals.update || tables.length !== new Set(rows.map(row => row.tableIndex)).size ||
      preview.confirmation !== (totals.delete ? destination.database : undefined)) throw Error(invalid);
  return dataSyncReceiptSchema.parse({ engine, source, target: destination, mode: tables.length === 1 ? 'single' : 'batch', tables, outcome: 'pending' });
}

/** 只在事务回包与原预览的逐表提交计数一致时确认提交。 */
export function crossEngineSyncReceiptOutcome(receipt: DataSyncReceipt, result: PostgresMysqlTransferResult): DataSyncReceiptOutcome {
  if (!result || typeof result !== 'object') return 'unknown';
  if (result.status === 'rolledBack') return 'rolled-back';
  if (result.status === 'notSent') return 'not-sent';
  if (result.status !== 'committed' || !Array.isArray(result.tables) || result.tables.length !== receipt.tables.length ||
      result.tables.some(table => !table || typeof table.target !== 'string')) return 'unknown';
  const tables = new Map(result.tables.map(table => [table.target, table]));
  return receipt.tables.every(({ table, counts: expected }) => {
    const applied = tables.get(table);
    const actual = applied && !applied.created && crossEngineSyncCounts(applied.records, applied.counts, applied.deleted);
    return actual && actual.insert === expected.insert && actual.update === expected.update && actual.delete === expected.delete;
  }) ? 'committed' : 'unknown';
}

export function dataSyncReceiptStatus(receipt: DataSyncReceipt): TaskRecord['status'] {
  return receipt.outcome === 'pending' ? 'running' : receipt.outcome === 'committed' ? 'completed' : 'failed';
}

export function dataSyncReceiptTaskKind(receipt: DataSyncReceipt) {
  if (receipt.source) return 'mysql.dataTransfer.crossApply';
  if (receipt.engine === 'sqlite') return 'sqlite.tableEdit.apply';
  return `${receipt.engine === 'postgresql' ? 'postgres' : 'mysql'}.compareData.${receipt.mode === 'single' ? 'syncApply' : 'batchApply'}` as const;
}

/** SQLite在原写入记录中确认ACK。只有表范围及行数准确对应时才可恢复逐表提交事实。 */
export function sqliteDataSyncReceiptOutcome(receipt: DataSyncReceipt, fact: SqliteWriteFact | undefined): DataSyncReceiptOutcome | undefined {
  if (receipt.engine !== 'sqlite' || !fact || fact.target.database !== receipt.target.database ||
    syncReceiptCount(receipt) !== fact.requestedRows ||
    JSON.stringify(receipt.tables.map(item => item.table)) !== JSON.stringify(fact.batchTables ?? [fact.target.table])) return;
  if (fact.commitAcknowledged) return fact.appliedRows === fact.requestedRows ? 'committed' : 'unknown';
  if (fact.rollbackAcknowledged) return 'rolled-back';
  if (fact.phase === 'unknown') return 'unknown';
}

/** 重启只恢复已记录的事务事实。上次运行中的网络任务保持待核对。 */
export function recoverDataSyncTask(task: TaskRecord & { batchSyncReceipt?: unknown }): TaskRecord {
  const { dataSyncReceipt: input, batchSyncReceipt: legacy, errors: _errors, ...safe } = task;
  const parsed = dataSyncReceiptSchema.safeParse(input ?? legacy);
  const receipt = parsed.success ? parsed.data : undefined;
  if (!receipt || task.kind !== dataSyncReceiptTaskKind(receipt)) return safe;
  const outcome = receipt.engine === 'sqlite' ? sqliteDataSyncReceiptOutcome(receipt, task.sqliteWrite) ??
    (receipt.outcome === 'not-sent' ? 'not-sent' : 'unknown') : receipt.outcome === 'pending' ? 'unknown' : receipt.outcome;
  const recovered = { ...receipt, outcome };
  return { ...safe, dataSyncReceipt: recovered, status: dataSyncReceiptStatus(recovered), progress: outcome === 'committed' ? 100 : 0,
    message: dataSyncReceiptMessage(recovered), finishedAt: task.finishedAt ?? new Date().toISOString() };
}
