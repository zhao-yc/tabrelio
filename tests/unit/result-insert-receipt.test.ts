import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LocalStore } from '../../src/main/storage';
import type { TaskRecord } from '../../src/shared/contracts';
import type { ResultInsertProgress } from '../../src/shared/resultInsert';
import { advanceResultInsertReceipt, confirmResultInsertReceipt, finishPostgresRecordMatchReceipt, postgresRecordMatchTaskKind,
  resultInsertReceiptSchema } from '../../src/shared/resultInsertReceipt';

const pending = resultInsertReceiptSchema.parse({ connection: '本机演示', dialect: 'mariadb', database: '测试库', table: '目标表',
  rows: 4, mode: 'skip-existing', outcome: 'pending' });
const counts = { inserted: 1, matchedUpdates: 0, skippedExisting: 3, skippedMissing: 0 };
const postgres = resultInsertReceiptSchema.parse({ ...pending, dialect: 'postgresql', table: '"public"."目标表"' });
const acknowledged: ResultInsertProgress = { phase: 'releasing', rows: 4, totalRows: 4, dmlMayHaveBeenSent: true,
  commitMayHaveBeenSent: true, commitAcknowledged: true, rollbackAcknowledged: false, transactionProtected: true, outcome: 'committed', conflictCounts: counts };

describe('记录写入任务回执', () => {
  it('提交确认必须属于原批并与原写入策略一致，晚进度不能覆盖确认', () => {
    const committed = advanceResultInsertReceipt(pending, acknowledged, false);
    expect(committed).toEqual({ ...pending, outcome: 'committed', counts });
    expect(advanceResultInsertReceipt(committed, undefined, true)).toBe(committed);
    expect(confirmResultInsertReceipt(pending, 3, counts)).toBe(pending);
    expect(confirmResultInsertReceipt(pending, 4, { ...counts, matchedUpdates: 1, skippedExisting: 2 })).toBe(pending);
    expect(advanceResultInsertReceipt(pending, { ...acknowledged, totalRows: 5 }, true).outcome).toBe('unknown');
    expect(advanceResultInsertReceipt(pending, { ...acknowledged, transactionProtected: false }, true).outcome).toBe('unknown');
  });

  it('回滚和未知结果不保存已处理但未提交的计数', () => {
    const progress: ResultInsertProgress = { ...acknowledged, phase: 'finished', rows: 1, commitMayHaveBeenSent: false, commitAcknowledged: false,
      rollbackAcknowledged: true, outcome: 'rolled-back', conflictCounts: { ...counts, skippedExisting: 0 } };
    expect(advanceResultInsertReceipt(pending, progress, true)).toEqual({ ...pending, outcome: 'rolled-back' });
    expect(advanceResultInsertReceipt(pending, { ...progress, commitMayHaveBeenSent: true }, true)).toEqual({ ...pending, outcome: 'unknown' });
  });

  it('PostgreSQL 的实际影响行数、来源总数和写入策略须同时匹配', () => {
    const result = { outcome: 'committed', affected: 1, conflictCounts: counts, message: '驱动信息' };
    expect(finishPostgresRecordMatchReceipt(postgres, result)).toEqual({ ...postgres, outcome: 'committed', counts });
    expect(finishPostgresRecordMatchReceipt(postgres, { ...result, affected: 2 })).toEqual({ ...postgres, outcome: 'unknown' });
    expect(finishPostgresRecordMatchReceipt(postgres, { ...result, conflictCounts: { ...counts, skippedExisting: 2 } })).toEqual({ ...postgres, outcome: 'unknown' });
    expect(finishPostgresRecordMatchReceipt(postgres, { outcome: 'rolledBack', affected: 0 })).toEqual({ ...postgres, outcome: 'rolled-back' });
    expect(finishPostgresRecordMatchReceipt(postgres, { outcome: 'notSent', affected: 0 })).toEqual({ ...postgres, outcome: 'not-sent' });
  });

  it('重开真实本地任务库恢复已提交计数，在途任务保留目标并标为未知', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'tabrelio-insert-receipt-'));
    const open = () => LocalStore.open(join(directory, 'tasks.sqlite'), require.resolve('sql.js/dist/sql-wasm.wasm'), {
      available: () => false, encrypt: () => { throw Error('本例不写入凭据'); }, decrypt: () => { throw Error('本例不读取凭据'); },
    });
    const task: TaskRecord = { id: '在途任务', kind: 'result.insertApply', status: 'running', progress: 75,
      startedAt: '2026-12-15T00:00:00Z', message: '等待事务', resultInsertReceipt: pending };
    try {
      const store = await open();
      try {
        store.saveTask(task);
        store.saveTask({ ...task, id: '收到确认', resultInsertReceipt: advanceResultInsertReceipt(pending, acknowledged, false) });
        store.saveTask({ ...task, kind: postgresRecordMatchTaskKind, id: 'PostgreSQL提交',
          resultInsertReceipt: finishPostgresRecordMatchReceipt(postgres, { outcome: 'committed', affected: 1, conflictCounts: counts }) });
        store.saveTask({ ...task, kind: postgresRecordMatchTaskKind, id: 'PostgreSQL退出', status: 'cancelled', resultInsertReceipt: postgres });
      } finally { store.close(); }
      const restored = await open();
      try {
        const tasks = new Map(restored.tasks().map(task => [task.id, task]));
        expect(tasks.get('在途任务')).toMatchObject({ status: 'failed', progress: 0, resultInsertReceipt: { ...pending, outcome: 'unknown' } });
        expect(tasks.get('收到确认')).toMatchObject({ status: 'completed', progress: 100, resultInsertReceipt: { ...pending, outcome: 'committed', counts } });
        expect(tasks.get('PostgreSQL提交')).toMatchObject({ status: 'completed', progress: 100, resultInsertReceipt: { ...postgres, outcome: 'committed', counts } });
        expect(tasks.get('PostgreSQL退出')).toMatchObject({ status: 'failed', progress: 0, resultInsertReceipt: { ...postgres, outcome: 'unknown' } });
      } finally { restored.close(); }
    } finally { rmSync(directory, { recursive: true, force: true }); }
  });
});
