import type { TaskRecord } from './contracts';
import { settleSqliteStructureReceipt, structureSyncReceiptSchema, structureSyncReceiptZh, type StructureSyncReceipt } from './structureSyncReceipt';

/** 原生执行器先验证操作身份，再由这些事实结算比较窗口的回执。 */
function nativeFact(task: TaskRecord) {
  switch (task.kind) {
    case 'sqlite.columns.apply': return task.sqliteColumns;
    case 'sqlite.indexes.apply': return task.sqliteIndexes;
    case 'sqlite.tableRebuild.apply': return task.sqliteTableRebuild;
    case 'sqlite.tableCreate.apply': return task.sqliteCreate;
    case 'sqlite.objects.apply': return task.sqliteObjects;
  }
}

export function advanceSqliteStructureReceipt(task: TaskRecord, receipt: StructureSyncReceipt, status: TaskRecord['status']): StructureSyncReceipt {
  if (receipt.sqliteWriter !== task.kind || receipt.outcome !== 'pending') return receipt;
  const fact = nativeFact(task);
  if (fact?.commitAcknowledged) return settleSqliteStructureReceipt(receipt, 'committed');
  if (fact?.rollbackAcknowledged) return settleSqliteStructureReceipt(receipt, 'rolled-back');
  if (status === 'running' && fact?.phase !== 'unknown') return receipt;
  return settleSqliteStructureReceipt(receipt, fact?.phase === 'not-sent' ? 'not-sent' : 'unknown');
}

/** 先走原执行器的隐私清理及事实恢复，再恢复 SQLite 比较回执。 */
export function restoreSqliteStructureSyncReceipt(original: TaskRecord, recovered: TaskRecord): TaskRecord {
  if (!original.structureSyncReceipt) return recovered;
  const parsed = structureSyncReceiptSchema.safeParse(original.structureSyncReceipt);
  if (!parsed.success || parsed.data.target.dialect !== 'sqlite' || parsed.data.sqliteWriter !== recovered.kind) return recovered;
  const pending: StructureSyncReceipt = { ...parsed.data, outcome: 'pending',
    tables: parsed.data.tables.map(table => ({ ...table, stage: 'pending', verified: 0 })),
  };
  const receipt = advanceSqliteStructureReceipt(recovered, pending, recovered.status);
  return { ...recovered, structureSyncReceipt: receipt, message: structureSyncReceiptZh[receipt.outcome] };
}
