import { z } from 'zod';
import type { TaskRecord } from './contracts';
import { schemaCompareLimits, schemaCompareScopeSchema, schemaCompareTargetSchema } from './schemaCompare';

const name = schemaCompareTargetSchema.shape.table;
const stage = z.enum(['not-sent', 'submitted', 'verified', 'rejected', 'unverified']);
const facts = {
  table: name,
  stage,
  selected: z.number().int().min(1).max(schemaCompareLimits.selections),
  verified: z.number().int().min(0).max(schemaCompareLimits.selections),
  warnings: z.number().int().nonnegative().nullable(),
};
const coherent = ({ stage, verified, selected, warnings }: z.infer<z.ZodObject<typeof facts>>) =>
  verified <= selected && (stage === 'verified' ? verified === selected
    : stage === 'unverified' || (verified === 0 && warnings === null));
const progressTable = z.object({ ...facts, source: schemaCompareTargetSchema }).strict().refine(coherent);
const tableReceipt = z.object({ ...facts, source: z.object({
  connection: z.string().min(1).max(1024).refine(value => !value.includes('\0')), database: name, table: name,
}).strict() }).strict().refine(coherent);
const uniqueTables = ({ tables }: { tables: readonly { table: string }[] }) =>
  new Set(tables.map(({ table }) => table.toLowerCase())).size === tables.length;

/** 引擎内部事件只带这批已绑定的表与确认事实。主进程另核对原任务和库。 */
export const structureSyncProgressSchema = z.object({
  target: schemaCompareScopeSchema, tables: z.array(progressTable).min(1).max(schemaCompareLimits.snapshots), finished: z.boolean(),
}).strict().refine(uniqueTables).refine(value => !value.finished || value.tables.every(table => table.stage !== 'submitted'));
export type StructureSyncProgress = z.infer<typeof structureSyncProgressSchema>;

/** 持久化回执记录显示名及数量，不保存差异定义、说明原文或预览能力。 */
export const structureSyncReceiptSchema = z.object({
  mode: z.enum(['single', 'batch']),
  target: z.object({ connection: tableReceipt.shape.source.shape.connection, database: name, dialect: z.enum(['mysql', 'mariadb']), table: name.optional() }).strict(),
  planned: z.number().int().min(1).max(schemaCompareLimits.snapshots),
  outcome: z.enum(['pending', 'verified', 'incomplete', 'unknown', 'not-sent']),
  tables: z.array(tableReceipt).max(schemaCompareLimits.snapshots),
}).strict().refine(uniqueTables).refine(receipt =>
  (receipt.mode === 'single' ? receipt.planned === 1 && !!receipt.target.table : receipt.planned > 1 && !receipt.target.table) &&
  (!receipt.tables.length || receipt.tables.length === receipt.planned) &&
  (receipt.mode !== 'single' || receipt.tables.every(table => table.table === receipt.target.table)) &&
  (receipt.outcome === 'pending' || receipt.tables.every(table => table.stage !== 'submitted')) &&
  (receipt.outcome !== 'verified' || receipt.tables.length === receipt.planned && receipt.tables.every(table => table.stage === 'verified')) &&
  (receipt.outcome !== 'not-sent' || receipt.tables.every(table => table.stage === 'not-sent')));
export type StructureSyncReceipt = z.infer<typeof structureSyncReceiptSchema>;

export const structureSyncReceiptZh = {
  title: '结构同步', detail: '查看结构同步回执', target: '目标', source: '来源', table: '目标表', state: '执行状态',
  changes: '已核验变更', warnings: '警告数', unavailable: '—',
  pending: '正在同步并核对结构', verified: '结构同步已回读核验', incomplete: '结构同步未全部核验，请查看逐表结果',
  unknown: '结构同步结果待核对，请重新比较目标', 'not-sent': '结构同步尚未发送',
  stages: { 'not-sent': '未发送', submitted: '已发送，待核对', verified: '已回读核验', rejected: '服务器已拒绝', unverified: '结果待核对' },
} as const;

export function structureSyncTaskKind(receipt: StructureSyncReceipt) {
  return receipt.mode === 'single' ? 'schema.compareApply' : 'schema.compareBatchApply';
}

export function structureSyncTaskStatus(receipt: StructureSyncReceipt, status: TaskRecord['status']): TaskRecord['status'] {
  if (receipt.outcome === 'verified') return 'completed';
  if (status === 'cancelled') return 'cancelled';
  return receipt.outcome === 'pending' ? 'running' : 'failed';
}

/** 丢失终态时，晚到或未送达的发送事件无法证明其余 DDL 未执行。 */
export function settleStructureSyncReceipt(receipt: StructureSyncReceipt, delivery: 'finished' | 'lost' | 'not-sent'): StructureSyncReceipt {
  if (receipt.outcome !== 'pending') return receipt;
  const tables = receipt.tables.map(table => table.stage === 'submitted' || delivery === 'lost' && table.stage === 'not-sent'
    ? { ...table, stage: 'unverified' as const } : table);
  const outcome = tables.length === receipt.planned && tables.every(table => table.stage === 'verified') ? 'verified'
    : delivery === 'lost' ? 'unknown' : tables.every(table => table.stage === 'not-sent') ? 'not-sent' : 'incomplete';
  return { ...receipt, tables, outcome };
}

/** 原计划固定后，只接受同一顺序和身份的结果，不让旧进度擦掉已核验事实。 */
export function mergeStructureSyncProgress(receipt: StructureSyncReceipt, progress: StructureSyncProgress,
  displayName: (connectionId: string) => string): StructureSyncReceipt | undefined {
  if (receipt.outcome !== 'pending' || progress.target.database !== receipt.target.database || progress.tables.length !== receipt.planned) return;
  const tables = progress.tables.map(({ source, ...table }, index) => {
    const previous = receipt.tables[index];
    if (!previous) return { ...table, source: { connection: displayName(source.connectionId), database: source.database, table: source.table } };
    if (previous.table !== table.table || previous.selected !== table.selected || previous.source.database !== source.database ||
      previous.source.table !== source.table) return;
    if (previous.stage === 'verified' || previous.stage === 'rejected' || previous.stage === 'unverified') return previous;
    if (previous.stage === 'submitted' && table.stage === 'not-sent') return previous;
    return { ...table, source: previous.source };
  });
  const parsed = structureSyncReceiptSchema.safeParse({ ...receipt, tables });
  if (parsed.success) return progress.finished ? settleStructureSyncReceipt(parsed.data, 'finished') : parsed.data;
}

/** 重启恢复已核验表及确切拒绝，其余在途表标为待核对。 */
export function recoverStructureSyncTask(task: TaskRecord): TaskRecord {
  const { structureSyncReceipt: _old, errors: _errors, ...safe } = task;
  const parsed = structureSyncReceiptSchema.safeParse(task.structureSyncReceipt);
  if (!parsed.success || structureSyncTaskKind(parsed.data) !== task.kind) return { ...safe, status: 'failed', progress: 0,
    message: structureSyncReceiptZh.unknown, finishedAt: safe.finishedAt ?? new Date().toISOString() };
  const receipt = settleStructureSyncReceipt(parsed.data, 'lost');
  return { ...safe, structureSyncReceipt: receipt, status: structureSyncTaskStatus(receipt, task.status),
    progress: receipt.outcome === 'verified' ? 100 : 0, message: structureSyncReceiptZh[receipt.outcome],
    finishedAt: safe.finishedAt ?? new Date().toISOString() };
}
