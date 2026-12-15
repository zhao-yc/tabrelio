import { z } from 'zod';
import type { TaskRecord } from './contracts';
import { fileImportConflictCountsSchema, fileImportConflictModes, type FileImportConflictCounts } from './fileImportConflict';
import { resultInsertCountsMatch, resultInsertLimits, resultInsertProgressSchema, resultInsertTargetSchema } from './resultInsert';

/** 任务历史保留目标显示名与事务结果，来源内容、字段映射及匹配键不落盘。 */
export const resultInsertReceiptSchema = z.object({
  connection: z.string().min(1).max(256), dialect: z.enum(['mysql', 'mariadb']),
  ...resultInsertTargetSchema.pick({ database: true, table: true }).shape,
  rows: z.number().int().min(1).max(resultInsertLimits.rows),
  mode: z.enum(['append', ...fileImportConflictModes]),
  outcome: z.enum(['pending', 'committed', 'rolled-back', 'not-sent', 'unknown']),
  counts: fileImportConflictCountsSchema.optional(),
}).strict().refine(receipt => receipt.outcome === 'committed'
  ? resultInsertCountsMatch(receipt.mode === 'append' ? undefined : { mode: receipt.mode }, receipt.counts) &&
    (!receipt.counts || Object.values(receipt.counts).reduce((sum, count) => sum + count, 0) === receipt.rows)
  : receipt.counts === undefined);

export type ResultInsertReceipt = z.infer<typeof resultInsertReceiptSchema>;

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
  const receipt = parsed.success && task.kind === 'result.insertApply' ? advanceResultInsertReceipt(parsed.data, undefined, true) : undefined;
  const status = receipt?.outcome === 'committed' ? 'completed' : task.status === 'cancelled' ? 'cancelled' : 'failed';
  return { ...safe, ...(receipt && { resultInsertReceipt: receipt }), status, progress: status === 'completed' ? 100 : 0,
    message: receipt ? resultInsertReceiptMessage(receipt) : '结果写入状态未知，请核对目标表后再操作。',
    finishedAt: task.finishedAt ?? new Date().toISOString() };
}
