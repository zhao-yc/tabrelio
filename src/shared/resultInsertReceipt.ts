import { z } from 'zod';
import type { TaskRecord } from './contracts';
import { fileImportConflictCountsSchema, fileImportConflictModes, type FileImportConflictCounts } from './fileImportConflict';
import { resultInsertCountsMatch, resultInsertLimits, resultInsertProgressSchema, resultInsertTargetSchema } from './resultInsert';
import { postgresTableLimits } from './postgresTableLimits';

export const postgresRecordMatchTaskKind = 'postgres.table.recordMatchApply';

/** 任务历史保留目标显示名与事务结果，来源内容、字段映射及匹配键不落盘。 */
export const resultInsertReceiptSchema = z.object({
  connection: z.string().min(1).max(256), dialect: z.enum(['mysql', 'mariadb', 'postgresql']),
  database: z.string().min(1).max(200).refine(value => !value.includes('\0')),
  table: z.string().min(1).max(512).refine(value => !value.includes('\0')),
  rows: z.number().int().min(1).max(Math.max(resultInsertLimits.rows, postgresTableLimits.changes)),
  mode: z.enum(['append', ...fileImportConflictModes]),
  outcome: z.enum(['pending', 'committed', 'rolled-back', 'not-sent', 'unknown']),
  counts: fileImportConflictCountsSchema.optional(),
}).strict().refine(receipt => receipt.dialect === 'postgresql' ? receipt.mode !== 'append' && receipt.rows <= postgresTableLimits.changes :
  receipt.rows <= resultInsertLimits.rows && resultInsertTargetSchema.shape.database.safeParse(receipt.database).success &&
  resultInsertTargetSchema.shape.table.safeParse(receipt.table).success).refine(receipt => receipt.outcome === 'committed'
  ? resultInsertCountsMatch(receipt.mode === 'append' ? undefined : { mode: receipt.mode }, receipt.counts) &&
    (!receipt.counts || Object.values(receipt.counts).reduce((sum, count) => sum + count, 0) === receipt.rows)
  : receipt.counts === undefined);

export type ResultInsertReceipt = z.infer<typeof resultInsertReceiptSchema>;
export function resultInsertReceiptTaskKind(receipt: ResultInsertReceipt) {
  return receipt.dialect === 'postgresql' ? postgresRecordMatchTaskKind : 'result.insertApply';
}

export function confirmResultInsertReceipt(receipt: ResultInsertReceipt, rows: number, counts?: FileImportConflictCounts): ResultInsertReceipt {
  if (receipt.outcome === 'committed' || rows !== receipt.rows) return receipt;
  const parsed = resultInsertReceiptSchema.safeParse({ ...receipt, outcome: 'committed', ...(counts && { counts }) });
  return parsed.success ? parsed.data : receipt;
}

/** 只有原批的完整提交或事务保护内的回滚响应可以确认终态。 */
export function advanceResultInsertReceipt(receipt: ResultInsertReceipt, raw: unknown, terminal: boolean): ResultInsertReceipt {
  const parsed = resultInsertProgressSchema.safeParse(raw);
  const progress = parsed.success ? parsed.data : undefined;
  if (progress?.commitAcknowledged && progress.commitMayHaveBeenSent && progress.transactionProtected &&
      progress.outcome === 'committed' && progress.totalRows === receipt.rows) {
    const committed = confirmResultInsertReceipt(receipt, progress.rows, progress.conflictCounts);
    if (committed !== receipt) return committed;
  }
  if (receipt.outcome !== 'pending') return receipt;
  if (progress?.rollbackAcknowledged && progress.totalRows === receipt.rows && progress.transactionProtected && progress.dmlMayHaveBeenSent &&
      !progress.commitMayHaveBeenSent && !progress.commitAcknowledged)
    return { ...receipt, outcome: 'rolled-back' };
  if (!terminal) return receipt;
  return { ...receipt, outcome: progress?.outcome === 'not-sent' && !progress.dmlMayHaveBeenSent && !progress.commitMayHaveBeenSent ? 'not-sent' : 'unknown' };
}

const postgresOutcome = z.object({ outcome: z.enum(['committed', 'rolledBack', 'notSent', 'unknown']),
  affected: z.number().int().nonnegative().max(postgresTableLimits.changes), conflictCounts: fileImportConflictCountsSchema.optional() });

/** PostgreSQL 的回包在连接清理之后仍保留原事务结果。持久化只使用状态和经过整批核对的计数。 */
export function finishPostgresRecordMatchReceipt(receipt: ResultInsertReceipt, raw: unknown): ResultInsertReceipt {
  if (receipt.dialect !== 'postgresql' || receipt.outcome !== 'pending') return receipt;
  const parsed = postgresOutcome.safeParse(raw);
  if (parsed.success) {
    const { outcome, affected, conflictCounts } = parsed.data;
    if (outcome === 'committed' && conflictCounts && affected === conflictCounts.inserted + conflictCounts.matchedUpdates) {
      const committed = confirmResultInsertReceipt(receipt, receipt.rows, conflictCounts);
      if (committed !== receipt) return committed;
    }
    if (!conflictCounts && affected === 0 && (outcome === 'rolledBack' || outcome === 'notSent'))
      return { ...receipt, outcome: outcome === 'rolledBack' ? 'rolled-back' : 'not-sent' };
  }
  return { ...receipt, outcome: 'unknown' };
}

export function resultInsertReceiptMessage(receipt: ResultInsertReceipt): string {
  const target = `${receipt.connection} / ${receipt.database}.${receipt.table}`;
  if (receipt.outcome === 'committed') {
    const counts = receipt.counts;
    return counts ? `${target} 已确认提交，新增 ${counts.inserted} 行，匹配更新 ${counts.matchedUpdates} 行，跳过已有 ${counts.skippedExisting} 行，跳过未匹配 ${counts.skippedMissing} 行。`
      : `${target} 已确认提交，新增 ${receipt.rows} 行。`;
  }
  const status = { pending: '正在写入', 'rolled-back': '写入已回滚', 'not-sent': '写入未发送', unknown: '写入结果未知，请核对目标表后再操作' };
  return `${target} ${status[receipt.outcome]}。`;
}

/** 重启时只恢复可验证事实。在途任务没有确认结果，保留核对目标所需的标识。 */
export function recoverResultInsertTask(task: TaskRecord): TaskRecord {
  const { resultInsertReceipt: raw, errors: _errors, ...safe } = task;
  const parsed = resultInsertReceiptSchema.safeParse(raw);
  const receipt = parsed.success && task.kind === resultInsertReceiptTaskKind(parsed.data)
    ? parsed.data.outcome === 'pending' ? { ...parsed.data, outcome: 'unknown' as const } : parsed.data : undefined;
  const cancellableOutcome = receipt?.outcome === 'not-sent' || receipt?.outcome === 'rolled-back';
  const status = receipt?.outcome === 'committed' ? 'completed' : task.status === 'cancelled' && cancellableOutcome ? 'cancelled' : 'failed';
  return { ...safe, ...(receipt && { resultInsertReceipt: receipt }), status, progress: status === 'completed' ? 100 : 0,
    message: receipt ? resultInsertReceiptMessage(receipt) : '结果写入状态未知，请核对目标表后再操作。',
    finishedAt: task.finishedAt ?? new Date().toISOString() };
}
