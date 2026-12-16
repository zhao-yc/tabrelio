import { createRequire } from 'node:module';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createBatchSyncReceipt, createCrossEngineSyncReceipt, createDataSyncReceipt, crossEngineSyncReceiptOutcome,
  dataSyncReceiptSchema, recoverDataSyncTask } from '../../src/shared/dataSyncReceipt';
import type { TaskRecord } from '../../src/shared/contracts';
import type { CrossEngineSyncPreviewInput, CrossEngineTransferApplyInput, PostgresMysqlTransferPreview, PostgresMysqlTransferResult } from '../../src/shared/postgresMysqlTransfer';
import { requireBatchSyncSelection, type BatchSyncPreview } from '../../src/shared/dataCompareBatchSync';
import { CrossEngineSyncPreviews } from '../../src/main/crossEngineSyncPreviews';
import { LocalStore } from '../../src/main/storage';

const tables: BatchSyncPreview<string>['tables'] = [{ table: 'parent', confirmation: 'main.parent', counts: { insert: 1, update: 1, delete: 0 },
  rows: [{ action: 'insert', key: ['私有记录键'], cells: [], writeBytes: 1 }, { action: 'update', key: ['未选记录'], cells: [], writeBytes: 1 }] },
{ table: 'child', confirmation: 'main.child', counts: { insert: 0, update: 0, delete: 1 }, rows: [{ action: 'delete', key: ['另一键'], cells: [], writeBytes: 1 }] }];
const selection = requireBatchSyncSelection(tables, [0, 2]);
const task: TaskRecord = { id: 'batch', kind: 'mysql.compareData.batchApply', startedAt: '2026-12-15T00:00:00Z', status: 'running', progress: 0, message: '' };
const target = { connection: '目标连接', database: 'main' };
const crossSource = { connection: '来源连接', dialect: 'postgresql' as const, database: 'orders' };
const crossTarget = { ...target, dialect: 'mysql' as const };
const previewInput: CrossEngineSyncPreviewInput = {
  taskId: '预览任务', source: { connectionId: '左侧', database: crossSource.database }, target: { connectionId: '右侧', database: target.database },
  selection: { snapshotId: '快照', rows: [{ tableIndex: 0, side: 'source', rowIndex: 0 }, { tableIndex: 0, side: 'changed', rowIndex: 0 },
    { tableIndex: 2, side: 'target', rowIndex: 1 }] },
};
const matching = { key: '私有键名', counts: { inserted: 1, matchedUpdates: 1, skippedExisting: 0, skippedMissing: 0 } };
const preview: PostgresMysqlTransferPreview = {
  previewId: '预览能力', expiresAt: new Date(3000).toISOString(), records: 2, confirmation: target.database,
  tables: [{ source: '原父表', target: '新父表', records: 2, defaultFields: ['私有默认字段'], matching },
    { source: '原子表', target: '新子表', records: 0, deleted: 1, defaultFields: [] }],
};
const committed: PostgresMysqlTransferResult = { status: 'committed', tables: [
  { target: '新子表', records: 0, deleted: 1 }, { target: '新父表', records: 2, counts: matching.counts },
] };

describe('数据同步任务回执', () => {
  it('仅从认领的预览计算逐表增删改，校验范围且省略原值与确认文字', () => {
    const receipt = createBatchSyncReceipt('mysql', target, tables, selection);
    expect(receipt.tables).toEqual([{ table: 'parent', counts: { insert: 1, update: 0, delete: 0 } },
      { table: 'child', counts: { insert: 0, update: 0, delete: 1 } }]);
    expect(JSON.stringify(receipt)).not.toMatch(/私有记录键|未选记录|另一键|confirmation/);
    expect(dataSyncReceiptSchema.safeParse({ ...receipt, tables: [...receipt.tables, receipt.tables[0]] }).success).toBe(false);
  });

  it('重启后保留网络已提交终态，在途记录保持待核对', () => {
    const receipt = createBatchSyncReceipt('mysql', target, tables, selection);
    expect(recoverDataSyncTask({ ...task, dataSyncReceipt: receipt })).toMatchObject({ status: 'failed', dataSyncReceipt: { outcome: 'unknown' } });
    expect(recoverDataSyncTask({ ...task, dataSyncReceipt: { ...receipt, outcome: 'committed' } })).toMatchObject({ status: 'completed', progress: 100 });
  });

  it('单表回执只绑定一张表和对应的网络同步任务', () => {
    const receipt = createDataSyncReceipt('mariadb', target, 'single', [{ table: 'child', counts: { insert: 0, update: 1, delete: 0 } }]);
    expect(dataSyncReceiptSchema.safeParse({ ...receipt, tables: [...receipt.tables, { ...receipt.tables[0], table: 'parent' }] }).success).toBe(false);
    expect(recoverDataSyncTask({ ...task, dataSyncReceipt: receipt }).dataSyncReceipt).toBeUndefined();
    expect(recoverDataSyncTask({ ...task, kind: 'mysql.compareData.syncApply', dataSyncReceipt: { ...receipt, outcome: 'rolled-back' } })).toMatchObject({
      status: 'failed', message: '单表同步事务已确认回滚', dataSyncReceipt: { mode: 'single', outcome: 'rolled-back' },
    });
  });

  it('跨库同步核对每张表的实际增删改和任务终态，回执不包含能力、行键或默认字段', () => {
    const receipt = createCrossEngineSyncReceipt(crossSource, crossTarget, previewInput.selection.rows, preview);
    expect(receipt.tables).toEqual([{ sourceTable: '原父表', table: '新父表', counts: { insert: 1, update: 1, delete: 0 } },
      { sourceTable: '原子表', table: '新子表', counts: { insert: 0, update: 0, delete: 1 } }]);
    expect(JSON.stringify(receipt)).not.toMatch(/预览能力|快照|私有键名|私有默认字段|confirmation/);
    expect(crossEngineSyncReceiptOutcome(receipt, committed)).toBe('committed');
    expect(crossEngineSyncReceiptOutcome(receipt, { ...committed, tables: [committed.tables[0], committed.tables[0]] })).toBe('unknown');
    expect(crossEngineSyncReceiptOutcome(receipt, { ...committed, tables: [{ ...committed.tables[0], deleted: 2 }, committed.tables[1]] })).toBe('unknown');
    expect(crossEngineSyncReceiptOutcome(receipt, { status: 'rolledBack', message: '目标已回滚' })).toBe('rolled-back');
    const crossTask = { ...task, kind: 'mysql.dataTransfer.crossApply' };
    expect(recoverDataSyncTask({ ...crossTask, dataSyncReceipt: receipt })).toMatchObject({ status: 'failed', dataSyncReceipt: { outcome: 'unknown' } });
    expect(recoverDataSyncTask({ ...crossTask, dataSyncReceipt: { ...receipt, outcome: 'committed' } })).toMatchObject({ status: 'completed', progress: 100 });
    expect(() => createCrossEngineSyncReceipt(crossSource, crossTarget, previewInput.selection.rows, { ...preview, confirmation: undefined })).toThrow('不一致');
  });

  it('跨库同步预览只能由原文档在原方向和修订一次认领，释放及到期后拒绝复用', () => {
    let now = 1000;
    const grants = new CrossEngineSyncPreviews(() => now), document = {}, otherDocument = {};
    const apply: CrossEngineTransferApplyInput = { source: previewInput.source, target: previewInput.target, taskId: '执行任务',
      previewId: preview.previewId, confirmed: true, confirmation: target.database };
    grants.capture(document, previewInput, 4, preview, crossSource, crossTarget);
    expect(grants.claim(otherDocument, apply, 4)).toBeUndefined();
    expect(() => grants.read(otherDocument, preview.previewId, 4)).toThrow('预览已失效');
    expect(() => grants.read(document, preview.previewId, 5)).toThrow('预览已失效');
    expect(grants.read(document, preview.previewId, 4).receipt.source).toEqual(crossSource);
    expect(grants.read(document, preview.previewId, 4).receipt.outcome).toBe('pending');
    expect(() => grants.claim(document, { ...apply, target: { ...apply.target, database: '另一个库' } }, 4)).toThrow('绑定的连接已变化');
    expect(() => grants.claim(document, apply, 5)).toThrow('绑定的连接已变化');
    expect(() => grants.claim(document, { ...apply, confirmation: '另一个库' }, 4)).toThrow('确认所选删除');
    expect(grants.claim(document, apply, 4)?.source).toEqual(crossSource);
    expect(() => grants.read(document, preview.previewId, 4)).toThrow('预览已失效');
    expect(grants.claim(document, apply, 4)).toBeUndefined();
    grants.capture(document, previewInput, 4, preview, crossSource, crossTarget);
    grants.release(document, preview.previewId);
    expect(() => grants.read(document, preview.previewId, 4)).toThrow('预览已失效');
    expect(grants.claim(document, apply, 4)).toBeUndefined();
    grants.capture(document, previewInput, 4, preview, crossSource, crossTarget);
    now = 3000;
    expect(() => grants.read(document, preview.previewId, 4)).toThrow('预览已失效');
    expect(() => grants.claim(document, apply, 4)).toThrow('预览或绑定的连接已变化');
  });

  it('重开本地配置库后保留跨库同步终态并标记在途回执', async () => {
    const root = await mkdtemp(join(tmpdir(), 'tabrelio-cross-sync-receipts-'));
    const file = join(root, 'settings.sqlite'), wasm = createRequire(import.meta.url).resolve('sql.js/dist/sql-wasm.wasm');
    const protector = { available: () => false, encrypt() { throw Error('核对回执不使用凭据'); }, decrypt() { throw Error('核对回执不使用凭据'); } };
    const receipt = createCrossEngineSyncReceipt(crossSource, crossTarget, previewInput.selection.rows, preview);
    try {
      const writer = await LocalStore.open(file, wasm, protector);
      try {
        const initial = { ...task, kind: 'mysql.dataTransfer.crossApply' };
        writer.saveTask({ ...initial, id: '在途同步', dataSyncReceipt: receipt });
        writer.saveTask({ ...initial, id: '已提交同步', status: 'completed', dataSyncReceipt: { ...receipt, outcome: 'committed' } });
      } finally { writer.close(); }
      const reader = await LocalStore.open(file, wasm, protector);
      try {
        const restored = new Map(reader.tasks().map(item => [item.id, item]));
        expect(restored.get('在途同步')).toMatchObject({ status: 'failed', dataSyncReceipt: { ...receipt, outcome: 'unknown' } });
        expect(restored.get('已提交同步')).toMatchObject({ status: 'completed', dataSyncReceipt: { ...receipt, outcome: 'committed' } });
      } finally { reader.close(); }
    } finally { await rm(root, { recursive: true, force: true }); }
  });

  it('SQLite 仅从匹配原表、批次及准确行数的已确认事实恢复提交', () => {
    const receipt = createBatchSyncReceipt('sqlite', target, tables, selection);
    const sqlite: TaskRecord = { ...task, kind: 'sqlite.tableEdit.apply', dataSyncReceipt: receipt,
      sqliteWrite: { operationId: 'b5cb8ba3-bf96-4b47-a3e4-1f013245aacc', target: { connectionId: 'target', database: 'main', table: 'parent' },
        batchTables: ['parent', 'child'], requestedRows: 2, appliedRows: 2, phase: 'committed', commitMayHaveBeenSent: true,
        commitAcknowledged: true, rollbackAcknowledged: false } };
    expect(recoverDataSyncTask(sqlite)).toMatchObject({ status: 'completed', dataSyncReceipt: { outcome: 'committed' } });
    expect(recoverDataSyncTask({ ...sqlite, sqliteWrite: { ...sqlite.sqliteWrite!, appliedRows: 1 } })).toMatchObject({ status: 'failed', dataSyncReceipt: { outcome: 'unknown' } });
  });
});
