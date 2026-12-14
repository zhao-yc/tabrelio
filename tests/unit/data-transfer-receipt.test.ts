import { createRequire } from 'node:module';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LocalStore } from '../../src/main/storage';
import type { TaskRecord } from '../../src/shared/contracts';
import {
  dataTransferReceiptSchema, dataTransferReceiptZh as text, finishDataTransferReceipt, recoverDataTransferTask,
  type DataTransferReceipt,
} from '../../src/shared/dataTransferReceipt';

const pending: DataTransferReceipt = {
  kind: 'mysql-family', outcome: 'pending', tables: [],
  source: { connection: '来源', database: 'source_db', dialect: 'mariadb' },
  target: { connection: '目标', database: 'target_db', dialect: 'mysql' },
};
const require = createRequire(import.meta.url);

describe('任务中心数据传输回执', () => {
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
    try {
      const store = await open();
      try {
        store.saveTask(task);
        store.saveTask({ ...task, id: '已回滚的任务', status: 'failed', progress: 0, message: text.incomplete, dataTransferReceipt: rolledBack });
        store.saveTask({ ...task, id: 'PostgreSQL 已提交', kind: 'postgres.tableTransfer.apply',
          status: 'completed', progress: 100, message: text.completed, dataTransferReceipt: pgReceipt,
        });
      } finally { store.close(); }
      const reopened = await open();
      try {
        const tasks = reopened.tasks();
        expect(tasks.find(item => item.id === task.id)).toMatchObject({ status: 'failed', message: text.unknown,
          dataTransferReceipt: { ...pending, outcome: 'unknown' },
        });
        expect(tasks.find(item => item.id === '已回滚的任务')?.dataTransferReceipt).toEqual(rolledBack);
        expect(tasks.find(item => item.id === 'PostgreSQL 已提交')).toMatchObject({ status: 'completed', dataTransferReceipt: pgReceipt });
      } finally { reopened.close(); }
    } finally { rmSync(directory, { recursive: true, force: true }); }
  });
});
