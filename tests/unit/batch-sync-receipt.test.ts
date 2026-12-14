import { describe, expect, it } from 'vitest';
import { batchSyncReceiptSchema, createBatchSyncReceipt, recoverBatchSyncTask } from '../../src/shared/batchSyncReceipt';
import type { TaskRecord } from '../../src/shared/contracts';
import { requireBatchSyncSelection, type BatchSyncPreview } from '../../src/shared/dataCompareBatchSync';

const tables: BatchSyncPreview<string>['tables'] = [{ table: 'parent', confirmation: 'main.parent', counts: { insert: 1, update: 1, delete: 0 },
  rows: [{ action: 'insert', key: ['私有记录键'], cells: [], writeBytes: 1 }, { action: 'update', key: ['未选记录'], cells: [], writeBytes: 1 }] },
{ table: 'child', confirmation: 'main.child', counts: { insert: 0, update: 0, delete: 1 }, rows: [{ action: 'delete', key: ['另一键'], cells: [], writeBytes: 1 }] }];
const selection = requireBatchSyncSelection(tables, [0, 2]);
const task: TaskRecord = { id: 'batch', kind: 'mysql.compareData.batchApply', startedAt: '2026-12-15T00:00:00Z', status: 'running', progress: 0, message: '' };
const target = { connection: '目标连接', database: 'main' };

describe('多表数据同步任务回执', () => {
  it('仅从认领的预览计算逐表增删改，校验范围且省略原值与确认文字', () => {
    const receipt = createBatchSyncReceipt('mysql', target, tables, selection);
    expect(receipt.tables).toEqual([{ table: 'parent', counts: { insert: 1, update: 0, delete: 0 } },
      { table: 'child', counts: { insert: 0, update: 0, delete: 1 } }]);
    expect(JSON.stringify(receipt)).not.toMatch(/私有记录键|未选记录|另一键|confirmation/);
    expect(batchSyncReceiptSchema.safeParse({ ...receipt, tables: [...receipt.tables, receipt.tables[0]] }).success).toBe(false);
  });

  it('重启后保留网络已提交终态，在途记录保持待核对', () => {
    const receipt = createBatchSyncReceipt('mysql', target, tables, selection);
    expect(recoverBatchSyncTask({ ...task, batchSyncReceipt: receipt })).toMatchObject({ status: 'failed', batchSyncReceipt: { outcome: 'unknown' } });
    expect(recoverBatchSyncTask({ ...task, batchSyncReceipt: { ...receipt, outcome: 'committed' } })).toMatchObject({ status: 'completed', progress: 100 });
  });

  it('SQLite 仅从匹配原表、批次及准确行数的已确认事实恢复提交', () => {
    const receipt = createBatchSyncReceipt('sqlite', target, tables, selection);
    const sqlite: TaskRecord = { ...task, kind: 'sqlite.tableEdit.apply', batchSyncReceipt: receipt,
      sqliteWrite: { operationId: 'b5cb8ba3-bf96-4b47-a3e4-1f013245aacc', target: { connectionId: 'target', database: 'main', table: 'parent' },
        batchTables: ['parent', 'child'], requestedRows: 2, appliedRows: 2, phase: 'committed', commitMayHaveBeenSent: true,
        commitAcknowledged: true, rollbackAcknowledged: false } };
    expect(recoverBatchSyncTask(sqlite)).toMatchObject({ status: 'completed', batchSyncReceipt: { outcome: 'committed' } });
    expect(recoverBatchSyncTask({ ...sqlite, sqliteWrite: { ...sqlite.sqliteWrite!, appliedRows: 1 } })).toMatchObject({ status: 'failed', batchSyncReceipt: { outcome: 'unknown' } });
  });
});
