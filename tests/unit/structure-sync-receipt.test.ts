import { createRequire } from 'node:module';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { LocalStore } from '../../src/main/storage';
import { SqliteStructureSyncPlans } from '../../src/main/sqliteStructureSync';
import { publicCommands } from '../../src/shared/commands';
import type { TaskRecord } from '../../src/shared/contracts';
import { advanceSqliteStructureReceipt, restoreSqliteStructureSyncReceipt } from '../../src/shared/sqliteStructureSyncFact';
import { recoverSqliteIndexesTask } from '../../src/shared/sqliteIndexesFact';
import { validateCommand } from '../../src/shared/validation';
import {
  createCrossEngineStructureReceipt, createPostgresStructureReceipt, mergeStructureSyncProgress, recoverStructureSyncTask,
  settlePostgresStructureReceipt, settleSqliteStructureReceipt, settleStructureSyncReceipt,
  structureSyncProgressSchema, structureSyncReceiptSchema, structureSyncTaskKind,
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
const postgresPending = createPostgresStructureReceipt('postgres.structureCompare.batch.apply', {
  source: { connectionId: 'source-id', database: 'source_db' },
  target: { connectionId: 'target-id', database: 'target_db' },
  taskId: '4d89d79c-d998-4fbb-beb8-ed25a022e547', token: '4d89d79c-d998-4fbb-beb8-ed25a022e548', confirmation: 'target_db',
  tables: [{ source: '"源 区"."case"', target: '"目标 区"."Case"', comparison: 'a'.repeat(64), selected: ['所选字段', '所选约束'] }],
  createTables: [{ source: '"源 区"."new_table"', target: '"目标 区"."case"' }],
  views: [{ source: '"源 区"."old_view"', target: '"目标 区"."new_view"', create: true, comparison: 'b'.repeat(64), selected: ['create'] }],
}, 'PostgreSQL 来源连接', 'PostgreSQL 目标连接');

it('SQLite 比较入口保留原生写命令白名单，只使用当前文档已发布的目标范围', () => {
  const command = 'sqlite.structureCompare.apply';
  const args = { command: 'sqlite.objects.apply' as const, input: { previewId: 'preview', taskId: 'task', confirmation: 'main',
    acknowledgements: ['native-validation' as const] },
    sourceConnectionId: 'source-id', pairs: [
      { kind: 'view' as const, source: '历史汇总', target: 'Live_View' },
      { kind: 'view' as const, source: '越界来源', target: '越界目标' },
    ] };
  expect(publicCommands[command]).toBe(true);
  expect(validateCommand(command, args)).toEqual(args);
  expect(() => validateCommand(command, { ...args, command: 'query.execute' })).toThrow();
  expect(() => validateCommand(command, { ...args, input: { ...args.input, sql: '非预览语句' } })).toThrow();
  const plans = new SqliteStructureSyncPlans(), document = {};
  const preview = { previewId: 'preview', target: { kind: 'view' as const, connectionId: 'target-id', name: 'live_view' },
    views: ['live_view', 'snapshot'], viewReplacements: [{ name: 'live_view' }], action: 'create' };
  const display = (id: string) => id === 'source-id' ? '来源' : '目标';
  plans.remember(document, 'objects', preview);
  expect(plans.receipt({}, args, display)).toBeUndefined();
  expect(plans.receipt(document, { ...args, command: 'sqlite.indexes.apply' }, display)).toBeUndefined();
  const receipt = plans.receipt(document, args, display);
  expect(receipt).toMatchObject({ outcome: 'pending', tables: [
    { table: 'live_view', kind: 'view', source: { table: '历史汇总' } }, { table: 'snapshot', kind: 'view', create: true },
  ] });
  expect(receipt?.tables[0].create).toBeUndefined();
  expect(receipt?.tables[1].source?.table).toBeUndefined();
  expect(plans.receipt(document, args, display)).toBeUndefined();
});

it('SQLite 在途或缺失 ACK 时保留待核对，原生提交与回滚决定整批结论', () => {
  const sqliteReceipt = structureSyncReceiptSchema.parse({
    outcome: 'pending', mode: 'batch', planned: 2, sqliteWriter: 'sqlite.indexes.apply',
    target: { dialect: 'sqlite', connection: '目标连接', database: 'main' },
    tables: ['甲表', '乙表'].map(table => ({ table, stage: 'pending', selected: 1, verified: 0, warnings: null })),
  });
  const original: TaskRecord = { id: '任务', kind: 'sqlite.indexes.apply', status: 'running', progress: 0, message: '',
    startedAt: '2026-12-15T00:00:00Z', structureSyncReceipt: sqliteReceipt };
  const fact = { operationId: '操作', target: { connectionId: 'target-id', table: '甲表', database: 'main' as const },
    tables: ['甲表', '乙表'], requestedStatements: 2, completedStatements: 0,
    commitMayHaveBeenSent: false, commitAcknowledged: false, rollbackAcknowledged: false };
  const notSent: TaskRecord = { ...original, sqliteIndexes: { ...fact, phase: 'not-sent' } };
  expect(advanceSqliteStructureReceipt(notSent, sqliteReceipt, 'running')).toBe(sqliteReceipt);
  expect(advanceSqliteStructureReceipt(notSent, sqliteReceipt, 'cancelled').outcome).toBe('not-sent');
  const writing: TaskRecord = { ...original, sqliteIndexes: { ...fact, phase: 'writing', completedStatements: 1 } };
  const saved = { ...writing, structureSyncReceipt: settleSqliteStructureReceipt(sqliteReceipt, 'committed') };
  expect(restoreSqliteStructureSyncReceipt(saved, recoverSqliteIndexesTask(saved)).structureSyncReceipt)
    .toEqual(settleSqliteStructureReceipt(sqliteReceipt, 'unknown'));
  const rolledBack: TaskRecord = { ...original, sqliteIndexes: { ...fact, phase: 'rolled-back', completedStatements: 1, rollbackAcknowledged: true } };
  expect(advanceSqliteStructureReceipt(rolledBack, sqliteReceipt, 'failed'))
    .toEqual(settleSqliteStructureReceipt(sqliteReceipt, 'rolled-back'));
  const committed: TaskRecord = { ...original, sqliteIndexes: { ...fact, phase: 'committed', completedStatements: 2,
    commitMayHaveBeenSent: true, commitAcknowledged: true } };
  expect(restoreSqliteStructureSyncReceipt(committed, recoverSqliteIndexesTask(committed)).structureSyncReceipt)
    .toEqual(settleSqliteStructureReceipt(sqliteReceipt, 'committed'));
});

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

it('跨库逐表进度接受 PostgreSQL 限定名，恢复时保留已核验的 MySQL 表', () => {
  const tables = ['alpha', 'beta', 'gamma'].map((name, index) => ({ source: `"${'schema_'.repeat(8)}"."${name}_archive"`, target: name,
    ...(index === 0 ? { create: true as const, fields: [{ source: 'id', target: 'id' }] } : {}) }));
  const receipt = createCrossEngineStructureReceipt({ taskId: '4d89d79c-d998-4fbb-beb8-ed25a022e555',
    source: { connectionId: 'source-id', database: 'source_db' }, target: planned.target,
    confirmation: 'target_db', tables, selections: [0,1,2].map(tableIndex => ({ tableIndex, references: [], stamp: 'a'.repeat(64),
      selected: [tableIndex === 0 ? 'create:0' : 'add:1'] })),
  }, '来源连接', pending.target);
  const observations = planned.tables.map((row, index) => ({ ...row, source: { ...row.source, table: tables[index].source } }));
  expect(structureSyncProgressSchema.safeParse({ ...planned, tables: observations }).success).toBe(false);
  const progress = structureSyncProgressSchema.parse({ ...planned, crossEngine: true, tables: [
    { ...observations[0], stage: 'verified', verified: 1, warnings: 0 },
    { ...observations[1], stage: 'submitted' }, observations[2],
  ] });
  const active = mergeStructureSyncProgress(receipt, progress, displayName)!;
  const kind = structureSyncTaskKind(active);
  expect(kind).toBe('mysql.dataTransfer.crossApplyStructureBatch');
  const restarted = recoverStructureSyncTask({ id: '跨库任务', kind, status: 'running', progress: 0,
    message: '', startedAt: '2026-12-16T00:00:00Z', structureSyncReceipt: active });
  expect(restarted.structureSyncReceipt?.outcome).toBe('unknown');
  expect(restarted.structureSyncReceipt?.tables.map(table => table.stage)).toEqual(['verified', 'unverified', 'unverified']);
  expect(restarted.structureSyncReceipt?.tables[0].create).toBe(true);
  expect(JSON.stringify(restarted)).not.toContain('source-id');
});

it('PostgreSQL 整批提交后才核验计数，同时保留大小写不同的对象及补建用途', () => {
  expect(structureSyncTaskKind(postgresPending)).toBe('postgres.structureCompare.batch.apply');
  expect(postgresPending.tables.map(table => table.stage)).toEqual(['pending', 'pending', 'pending']);
  for (const [result, stage, verified] of [
    ['committed', 'verified', [2, 1, 1]], ['rolledBack', 'rolled-back', [0, 0, 0]], ['notSent', 'not-committed', [0, 0, 0]],
    ['unknown', 'unverified', [0, 0, 0]],
  ] as const) {
    const receipt = settlePostgresStructureReceipt(postgresPending, result);
    expect(structureSyncReceiptSchema.safeParse(receipt).success).toBe(true);
    expect(receipt.tables.map(table => table.stage)).toEqual([stage, stage, stage]);
    expect(receipt.tables.map(table => table.verified)).toEqual(verified);
  }
  expect(postgresPending.tables[1]).toMatchObject({ table: '"目标 区"."case"', create: true });
  expect(postgresPending.tables[2]).toMatchObject({ table: '"目标 区"."new_view"', create: true, kind: 'view' });
  expect(JSON.stringify(postgresPending)).not.toMatch(/所选字段|所选约束|source-id/);
  const uncertain = settlePostgresStructureReceipt(postgresPending, 'unknown');
  expect(structureSyncReceiptSchema.safeParse({ ...uncertain,
    tables: [{ ...uncertain.tables[0], verified: 1 }, ...uncertain.tables.slice(1)],
  }).success).toBe(false);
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
      store.saveTask({ id: 'PostgreSQL 在途', kind: 'postgres.structureCompare.batch.apply', status: 'running', progress: 0,
        startedAt: '2026-12-15T00:00:00Z', message: '正在提交', structureSyncReceipt: postgresPending });
      store.saveTask({ id: 'PostgreSQL 已提交', kind: 'postgres.structureCompare.batch.apply', status: 'completed', progress: 100,
        startedAt: '2026-12-15T00:00:00Z', message: '已提交', structureSyncReceipt: settlePostgresStructureReceipt(postgresPending, 'committed') });
    } finally { store.close(); }
    const reopened = await open();
    try {
      const tasks = new Map(reopened.tasks().map(task => [task.id, task]));
      expect(tasks.get('同步中')).toMatchObject({ status: 'failed', structureSyncReceipt: settleStructureSyncReceipt(running, 'lost') });
      expect(tasks.get('同步中')?.structureSyncReceipt?.tables.map(table => table.stage)).toEqual(['verified', 'unverified', 'unverified']);
      expect(tasks.get('PostgreSQL 在途')?.status).toBe('failed');
      expect(tasks.get('PostgreSQL 已提交')?.status).toBe('completed');
      expect(tasks.get('PostgreSQL 在途')?.structureSyncReceipt).toEqual(settlePostgresStructureReceipt(postgresPending, 'unknown'));
      expect(tasks.get('PostgreSQL 已提交')?.structureSyncReceipt).toEqual(settlePostgresStructureReceipt(postgresPending, 'committed'));
      expect(JSON.stringify(reopened.tasks())).not.toContain('私有原文');
    } finally { reopened.close(); }
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
