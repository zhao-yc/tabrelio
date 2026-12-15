import type { TaskRecord } from './contracts';
import { dataTransferReceiptSchema, dataTransferReceiptTaskKind, dataTransferReceiptZh, settleSqliteTransferReceipt } from './dataTransferReceipt';
import { sqliteExistingTransferAction, sqliteTableCreateFactSchema, sqliteTableCreateMessages as text, type SqliteTableCreateFact } from './sqliteTableCreate';

/** 持久化只使用最小事务事实，不保存设计、SQL、默认值、驱动原错或文件路径。 */
export function sqliteCreateFactMessage(fact: SqliteTableCreateFact): string {
  if (fact.action) {
    const action = sqliteExistingTransferAction[fact.action];
    return fact.commitAcknowledged ? `SQLite ${action}已确认提交` : fact.rollbackAcknowledged ? `SQLite ${action}已确认整批回滚` :
      fact.phase === 'not-sent' ? `SQLite ${action}尚未发送` : fact.phase === 'unknown' || fact.commitMayHaveBeenSent ? `SQLite ${action}结果待核对` : `正在核对并${action} SQLite 记录`;
  }
  return fact.commitAcknowledged ? text.committed : fact.rollbackAcknowledged ? text.rolledBack : fact.phase === 'not-sent' ? text.notSent : fact.phase === 'unknown' || fact.commitMayHaveBeenSent ? text.unknown : text.running;
}

/** 重启保留已确认提交/回滚；任何在途DDL都转未知，绝不自动重放原设计。 */
export function recoverSqliteTableCreateTask(task: TaskRecord): TaskRecord {
  const allowed = new Set(['id', 'kind', 'status', 'progress', 'message', 'startedAt', 'finishedAt']);
  const safe = Object.fromEntries(Object.entries(task).filter(([key]) => allowed.has(key))) as TaskRecord;
  const parsed = sqliteTableCreateFactSchema.safeParse(task.sqliteCreate);
  if (!parsed.success) return { ...safe, status: 'failed', finishedAt: task.finishedAt ?? new Date().toISOString(), message: 'SQLite上次建表回执无法核验，请核对原库，不会自动重放。' };
  const original = parsed.data, fact: SqliteTableCreateFact = ['writing', 'commit-pending'].includes(original.phase) ? { ...original, phase: 'unknown', commitAcknowledged: false, rollbackAcknowledged: false } : original;
  // 重启后仍以同一原生事务的事实为准。在途的对象计数不能成为提交记录。
  const parsedTransfer = dataTransferReceiptSchema.safeParse(task.dataTransferReceipt);
  const transfer = parsedTransfer.success && dataTransferReceiptTaskKind(parsedTransfer.data) === 'sqlite.tableCreate.apply'
    ? parsedTransfer.data : undefined;
  const outcome = fact.commitAcknowledged ? 'committed' : fact.rollbackAcknowledged ? 'rolled-back' : fact.phase === 'not-sent' ? 'not-sent' : 'unknown';
  const receipt = transfer && settleSqliteTransferReceipt(transfer, outcome, transfer);
  return { ...safe, sqliteCreate: fact, ...(receipt && { dataTransferReceipt: receipt }),
    status: fact.commitAcknowledged ? 'completed' : task.status === 'cancelled' && (fact.phase === 'not-sent' || fact.rollbackAcknowledged) ? 'cancelled' : 'failed',
    progress: fact.commitAcknowledged ? 100 : safe.progress, finishedAt: task.finishedAt ?? new Date().toISOString(),
    message: receipt ? dataTransferReceiptZh[receipt.outcome] : sqliteCreateFactMessage(fact) };
}
