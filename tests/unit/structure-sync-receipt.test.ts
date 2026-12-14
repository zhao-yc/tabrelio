import { createRequire } from 'node:module';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { LocalStore } from '../../src/main/storage';
import {
  mergeStructureSyncProgress, settleStructureSyncReceipt, structureSyncProgressSchema,
  type StructureSyncProgress, type StructureSyncReceipt,
} from '../../src/shared/structureSyncReceipt';

const pending: StructureSyncReceipt = { mode: 'batch', planned: 3, outcome: 'pending', tables: [],
  target: { connection: '目标连接', database: 'target_db', dialect: 'mysql' },
};
const planned: StructureSyncProgress = {
  target: { connectionId: 'target-id', database: 'target_db' }, finished: false,
  tables: ['alpha', 'beta', 'gamma'].map(table => ({
    table, source: { connectionId: 'source-id', database: 'source_db', table },
    stage: 'not-sent', selected: 1, verified: 0, warnings: null,
  })),
};
const displayName = () => '来源连接';

it('保留已回读前缀，批次正常失败时区分已拒绝与后续尚未发送', () => {
  const started = mergeStructureSyncProgress(pending, planned, displayName)!;
  const verified: StructureSyncProgress = { ...planned, tables: [
    { ...planned.tables[0], stage: 'verified', verified: 1, warnings: 0 },
    { ...planned.tables[1], stage: 'submitted' }, planned.tables[2],
  ] };
  const running = mergeStructureSyncProgress(started, verified, displayName)!;
  const late = mergeStructureSyncProgress(running, planned, displayName);
  expect(late?.tables).toEqual(running.tables);
  const finished = mergeStructureSyncProgress(running, { ...verified, finished: true, tables: [
    verified.tables[0], { ...verified.tables[1], stage: 'rejected' }, verified.tables[2],
  ] }, displayName);
  expect(finished?.outcome).toBe('incomplete');
  expect(finished?.tables.map(table => table.stage)).toEqual(['verified', 'rejected', 'not-sent']);
  expect(mergeStructureSyncProgress(finished!, planned, displayName)).toBeUndefined();
  expect(JSON.stringify(finished)).not.toContain('source-id');
});

it('拒绝其它目标与未核验的完成事件', () => {
  const other = { ...planned, target: { ...planned.target, database: 'elsewhere' } };
  expect(mergeStructureSyncProgress(pending, other, displayName)).toBeUndefined();
  const forged = { ...planned, tables: [{ ...planned.tables[0], stage: 'verified' }, ...planned.tables.slice(1)] };
  expect(structureSyncProgressSchema.safeParse(forged).success).toBe(false);
  expect(structureSyncProgressSchema.safeParse({ ...planned, sql: '原始 SQL' }).success).toBe(false);
});

it('重开本地任务库后保留已核验前表，在途表待核对并移除旧错误原文', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'dbark-structure-sync-'));
  const filename = join(directory, 'dbark.sqlite');
  const require = createRequire(import.meta.url);
  const open = () => LocalStore.open(filename, require.resolve('sql.js/dist/sql-wasm.wasm'), {
    available: () => false, encrypt: () => { throw Error('本例不加密凭据'); }, decrypt: () => { throw Error('本例不解密凭据'); },
  });
  const running = mergeStructureSyncProgress(pending, { ...planned, tables: [
    { ...planned.tables[0], stage: 'verified', verified: 1, warnings: 0 },
    { ...planned.tables[1], stage: 'submitted' }, planned.tables[2],
  ] }, displayName)!;
  try {
    const store = await open();
    try {
      store.saveTask({ id: '同步中', kind: 'schema.compareBatchApply', status: 'running', progress: 33,
        startedAt: '2026-12-15T00:00:00Z', message: '服务器私有原文', errors: ['服务器私有原文'], structureSyncReceipt: running });
    } finally { store.close(); }
    const reopened = await open();
    try {
      expect(reopened.tasks()[0]).toMatchObject({ status: 'failed', structureSyncReceipt: settleStructureSyncReceipt(running, 'lost') });
      expect(reopened.tasks()[0].structureSyncReceipt?.tables.map(table => table.stage)).toEqual(['verified', 'unverified', 'unverified']);
      expect(JSON.stringify(reopened.tasks())).not.toContain('私有原文');
    } finally { reopened.close(); }
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
