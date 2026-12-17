import { createRequire } from 'node:module';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LocalStore } from '../../src/main/storage';
import type { TaskRecord } from '../../src/shared/contracts';
import {
  advanceMysqlTransferReceipt, dataTransferReceiptSchema, dataTransferReceiptZh as text, finishDataTransferReceipt,
  interruptedDataTransferReceipt, mysqlDataTransferCheckpointSchema, recoverDataTransferTask,
  type DataTransferReceipt, type MysqlDataTransferCheckpoint,
} from '../../src/shared/dataTransferReceipt';

const pending: DataTransferReceipt = {
  kind: 'mysql-family', outcome: 'pending', tables: [],
  source: { connection: '来源', database: 'source_db', dialect: 'mariadb' },
  target: { connection: '目标', database: 'target_db', dialect: 'mysql' },
};
const require = createRequire(import.meta.url);
const checkpoint = {
  dataOutcome: 'not-sent',
  tables: [
    { name: 'target_table', sourceName: 'old_table', structure: 'created', rows: null },
    { name: 'target_view', sourceName: 'old_view', kind: 'view', structure: 'submitted', rows: null },
  ],
  triggers: [{ name: 'track_insert', table: 'target_table', status: 'pending' }],
} satisfies MysqlDataTransferCheckpoint['facts'];

describe('任务中心数据传输回执', () => {
  it('按批次保留阶段事实，拒绝身份变化、迟到状态和未经提交的计数', () => {
    const envelope = { previewId: 'fc12997d-3ce7-484b-8187-5ca0d61beb39', source: { connectionId: 'left', database: 'source_db' },
      target: { connectionId: 'right', database: 'target_db' }, facts: checkpoint };
    expect(mysqlDataTransferCheckpointSchema.safeParse(envelope).success).toBe(true);
    expect(mysqlDataTransferCheckpointSchema.safeParse({ ...envelope, facts: { ...checkpoint, sql: '原始 SQL' } }).success).toBe(false);
    const started = advanceMysqlTransferReceipt(pending, checkpoint)!;
    expect(started).toMatchObject({ outcome: 'pending', dataOutcome: 'not-sent', tables: checkpoint.tables });
    const updated = { ...checkpoint, dataOutcome: 'committed' as const,
      tables: [{ ...checkpoint.tables[0], rows: 5 }, { ...checkpoint.tables[1], structure: 'created' as const }] };
    const committed = advanceMysqlTransferReceipt(started, updated)!;
    expect(committed.dataOutcome).toBe('committed');
    expect(advanceMysqlTransferReceipt(committed, checkpoint)).toBeUndefined();
    expect(advanceMysqlTransferReceipt(committed, { ...updated, tables: [...updated.tables].reverse() })).toBeUndefined();
    expect(advanceMysqlTransferReceipt(committed, { ...updated, tables: [{ ...updated.tables[0], rows: 4 }, updated.tables[1]] })).toBeUndefined();
    expect(advanceMysqlTransferReceipt(started, { ...updated, dataOutcome: 'unknown' })).toBeUndefined();
    expect(finishDataTransferReceipt(committed, { status: 'unknown', tables: [] })).toEqual(interruptedDataTransferReceipt(committed));
    expect(finishDataTransferReceipt(committed, { status: 'completed', ...updated,
      triggers: [{ name: 'track_insert', table: 'target_table', status: 'verified' }] })).toMatchObject({ outcome: 'completed', dataOutcome: 'committed' });
  });

  it('触发器结果未知时仍保留已经确认提交的数据，且去掉回包错误原文', () => {
    const receipt = finishDataTransferReceipt(pending, {
      status: 'unknown', dataOutcome: 'committed', message: '服务器原始错误原文',
      tables: [{ name: 'target_table', sourceName: 'source_table', structure: 'created', rows: 3, foreignKeys: 'verified' }],
      triggers: [{ table: 'target_table', name: 'before_insert', status: 'submitted' }],
    });
    expect(receipt).toMatchObject({ outcome: 'unknown', dataOutcome: 'committed',
      tables: [{ name: 'target_table', structure: 'created', rows: 3, foreignKeys: 'verified' }],
      triggers: [{ table: 'target_table', name: 'before_insert', status: 'submitted' }],
    });
    expect(JSON.stringify(receipt)).not.toContain('服务器原始错误原文');
    expect(dataTransferReceiptSchema.safeParse({ ...receipt, dataOutcome: 'rolled-back' }).success).toBe(false);
  });

  it('分清跨库新表未发布和已发布待核对，不从错误原文推断逐表结果', () => {
    const cross: DataTransferReceipt = { ...pending, kind: 'cross-engine', source: { ...pending.source, dialect: 'postgresql' } };
    for (const [status, outcome] of [['notPublished', 'not-published'], ['publishedUnverified', 'published-unverified']] as const) {
      const receipt = finishDataTransferReceipt(cross, { status, message: '原始错误' });
      expect(receipt).toEqual({ ...cross, outcome, tables: [] });
    }
  });

  it('混合跨库批次将已发布的结构与数据回滚分别持久化', () => {
    const cross: DataTransferReceipt = { ...pending, kind: 'cross-engine', source: { ...pending.source, database: '来源 数据库', dialect: 'postgresql' } };
    const facts = { dataOutcome: 'not-sent', tables: [
      { name: 'old_table', sourceName: '"public"."first"', structure: 'existing', rows: null },
      { name: 'new_table', sourceName: '"public"."second"', structure: 'created', rows: null },
    ] } satisfies MysqlDataTransferCheckpoint['facts'];
    const published = advanceMysqlTransferReceipt(cross, facts)!;
    expect(interruptedDataTransferReceipt(published)).toMatchObject({ outcome: 'unknown', dataOutcome: 'unknown', tables: facts.tables });
    const partial = { status: 'incomplete', dataOutcome: 'rolled-back', message: '原始错误', created: ['new_table'] } as const;
    expect(finishDataTransferReceipt(published, { ...partial, created: [...partial.created] })).toEqual({ ...published, outcome: 'incomplete', dataOutcome: 'rolled-back' });
    expect(finishDataTransferReceipt(published, { ...partial, created: ['old_table'] }).outcome).toBe('unknown');
    expect(finishDataTransferReceipt(published, { status: 'committed', tables: [{ target: 'new_table', records: 3, created: true },
      { target: 'old_table', records: 2 }] })).toMatchObject({ outcome: 'completed', dataOutcome: 'committed',
      tables: [{ ...facts.tables[0], rows: 2 }, { ...facts.tables[1], rows: 3 }] });
  });

  it('SQLite 到 MySQL 的回执按原任务恢复，并保留执行前拦截或已提交的结果', () => {
    const cross: DataTransferReceipt = { ...pending, kind: 'cross-engine',
      source: { connection: 'SQLite 来源', database: 'main', dialect: 'sqlite' } };
    const task = { id: 'sqlite-mysql', kind: 'mysql.dataTransfer.sqliteApply', status: 'running', progress: 0, message: '',
      startedAt: '2026-12-15T12:00:00.000Z' } satisfies TaskRecord;
    const blocked = finishDataTransferReceipt(cross, { status: 'notSent', message: '来源发生变化' });
    expect(recoverDataTransferTask({ ...task, dataTransferReceipt: blocked })).toMatchObject({
      status: 'failed', dataTransferReceipt: { outcome: 'not-sent' },
    });
    const committed = finishDataTransferReceipt(cross, { status: 'committed', tables: [{ target: '目标表', records: 7 }] });
    expect(recoverDataTransferTask({ ...task, dataTransferReceipt: committed })).toMatchObject({
      status: 'completed', dataTransferReceipt: { outcome: 'completed', tables: [{ name: '目标表', structure: 'existing', rows: 7 }] },
    });
  });

  it('PostgreSQL 失败时只记录事务结算，成功时区分视图和实际写入行数', () => {
    const postgres: DataTransferReceipt = { ...pending, kind: 'postgresql-batch',
      source: { ...pending.source, dialect: 'postgresql' }, target: { ...pending.target, dialect: 'postgresql' },
    };
    const transferredObjects = [
      { source: 'public.source', target: 'public.target', records: 0, deleted: 2 },
      { source: 'public.report', target: 'public.report_copy', view: true, created: true, records: null } as const,
    ];
    const finish = (outcome: 'notSent' | 'committed' | 'unknown') =>
      finishDataTransferReceipt(postgres, { outcome, affected: 2, message: '原始消息', transferredObjects });
    expect(finish('notSent')).toEqual({ ...postgres, outcome: 'not-committed' });
    expect(finish('unknown')).toEqual({ ...postgres, outcome: 'unknown' });
    expect(finish('committed')).toMatchObject({ outcome: 'completed', tables: [
      { name: 'public.target', sourceName: 'public.source', structure: 'existing', rows: 0, replacedRows: 2 },
      { name: 'public.report_copy', sourceName: 'public.report', structure: 'created', kind: 'view', rows: null },
    ] });
  });

  it('恢复在途任务时显示待核对，排除原错误和无效对象事实', () => {
    const task: TaskRecord = {
      id: '在途任务', kind: 'mysql.dataTransfer.apply', startedAt: '2026-12-15T00:00:00Z',
      status: 'running', progress: 66, message: '旧消息原文', errors: ['旧错误原文'], dataTransferReceipt: pending,
    };
    const restored = recoverDataTransferTask(task);
    expect(restored).toMatchObject({ status: 'failed', progress: 0, message: text.unknown,
      dataTransferReceipt: { ...pending, outcome: 'unknown' },
    });
    expect(JSON.stringify(restored)).not.toContain('原文');
    const invalid = recoverDataTransferTask({ ...task, dataTransferReceipt: {
      ...pending, tables: [{ name: '未核对的表', structure: 'created', rows: 99 }],
    } });
    expect(invalid).toMatchObject({ status: 'failed', progress: 0, message: text.unknown });
    expect(invalid).not.toHaveProperty('dataTransferReceipt');
  });

  it('重开本地任务库保留已确认的视图与回滚，在途任务恢复为待核对', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'dbark-transfer-receipt-'));
    const filename = join(directory, 'dbark.sqlite');
    const open = () => LocalStore.open(filename, require.resolve('sql.js/dist/sql-wasm.wasm'), {
      available: () => false,
      encrypt: () => { throw Error('本例不写入凭据'); },
      decrypt: () => { throw Error('本例不读取凭据'); },
    });
    const rolledBack = finishDataTransferReceipt(pending, { status: 'incomplete', dataOutcome: 'rolled-back',
      tables: [{ name: 'target_view', kind: 'view', structure: 'created', rows: null }],
    });
    const task: TaskRecord = { id: '在途任务', kind: 'mysql.dataTransfer.apply', status: 'running',
      startedAt: '2026-12-15T00:00:00Z', progress: 30, message: text.pending, dataTransferReceipt: pending };
    const pgReceipt: DataTransferReceipt = { ...pending, kind: 'postgresql-single', outcome: 'completed',
      source: { ...pending.source, dialect: 'postgresql' }, target: { ...pending.target, dialect: 'postgresql' },
      tables: [{ name: 'public.target_table', structure: 'existing', rows: 2 }],
    };
    const crossReceipt = finishDataTransferReceipt({ ...pending, kind: 'cross-engine', target: { ...pending.target, dialect: 'postgresql' } }, {
      status: 'committed', tables: [
        { source: 'incoming', target: '"public"."archive"', records: 0, dataIncluded: true, created: true },
        { source: 'shape', target: '"public"."schema_only"', records: 0, dataIncluded: false, created: true },
      ],
    });
    try {
      const store = await open();
      try {
        store.saveTask(task);
        const interrupted = advanceMysqlTransferReceipt(pending, checkpoint)!;
        store.saveTask({ ...task, id: '视图发送后中断', dataTransferReceipt: interrupted });
        store.saveTask({ ...task, id: '数据提交后中断', dataTransferReceipt: advanceMysqlTransferReceipt(interrupted, {
          ...checkpoint, dataOutcome: 'committed', tables: [{ ...checkpoint.tables[0], rows: 1 }, { ...checkpoint.tables[1], structure: 'created' }],
        }) });
        store.saveTask({ ...task, id: '已回滚的任务', status: 'failed', progress: 0, message: text.incomplete, dataTransferReceipt: rolledBack });
        store.saveTask({ ...task, id: 'PostgreSQL 已提交', kind: 'postgres.tableTransfer.apply',
          status: 'completed', progress: 100, message: text.completed, dataTransferReceipt: pgReceipt,
        });
        store.saveTask({ ...task, id: '跨引擎已提交', kind: 'mysql.dataTransfer.crossApply',
          status: 'completed', progress: 100, message: text.completed, dataTransferReceipt: crossReceipt,
        });
      } finally { store.close(); }
      const reopened = await open();
      try {
        const tasks = reopened.tasks();
        expect(tasks.find(item => item.id === task.id)).toMatchObject({ status: 'failed', message: text.unknown,
          dataTransferReceipt: { ...pending, outcome: 'unknown' },
        });
        expect(tasks.find(item => item.id === '已回滚的任务')?.dataTransferReceipt).toEqual(rolledBack);
        expect(tasks.find(item => item.id === '视图发送后中断')?.dataTransferReceipt).toMatchObject({
          outcome: 'unknown', dataOutcome: 'unknown', tables: [{ structure: 'created' }, { structure: 'submitted' }],
          triggers: [{ status: 'unverified' }],
        });
        expect(tasks.find(item => item.id === '数据提交后中断')?.dataTransferReceipt).toMatchObject({
          outcome: 'unknown', dataOutcome: 'committed', tables: [{ structure: 'created', rows: 1 }, { structure: 'created', rows: null }],
        });
        expect(tasks.find(item => item.id === 'PostgreSQL 已提交')).toMatchObject({ status: 'completed', dataTransferReceipt: pgReceipt });
        expect(tasks.find(item => item.id === '跨引擎已提交')).toMatchObject({ status: 'completed', dataTransferReceipt: { tables: [
          { sourceName: 'incoming', name: '"public"."archive"', content: 'all', rows: 0 },
          { sourceName: 'shape', name: '"public"."schema_only"', content: 'schema', rows: null },
        ] } });
      } finally { reopened.close(); }
    } finally { rmSync(directory, { recursive: true, force: true }); }
  });
});
