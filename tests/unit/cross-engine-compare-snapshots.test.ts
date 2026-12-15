import { afterEach, describe, expect, it, vi } from 'vitest';
import { countComparedRow, CrossEngineCompareSnapshots, packCompareRow, type CompletedCrossEngineCompare, type PackedCompareRow } from '../../src/engine/crossEngineCompareSnapshots';
import { verifyFilteredCrossSyncResult, type CrossSyncTable } from '../../src/engine/crossEngineCompareSync';
import { addTransferRowDigest } from '../../src/engine/transferRowDigest';
import { canReverseCrossEngineCompareBatch, crossEngineComparePageSize, crossEngineSyncPreviewSchema, crossEngineTransferCompareSchema,
  reverseCrossEngineCompareRequest } from '../../src/shared/postgresMysqlTransfer';

const hex = (value: string) => Buffer.from(value, 'utf8').toString('hex');
const first = { tableIndex: 0, side: 'source' as const, page: 0 };
const large = 'a'.repeat(63) + '😀' + '完整字段';

function compared(): CompletedCrossEngineCompare {
  const rows = new Map<string, PackedCompareRow>();
  for (let index = 0; index <= crossEngineComparePageSize; index++)
    countComparedRow(rows, String(index), [hex(String(index)), '00ff', null, '', hex(large)]);
  countComparedRow(rows, '0', ['30', '00ff', null, '', hex(large)]);
  return {
    tables: [{ source: '来自', target: '目标', fields: [], equal: 0, sourceOnly: crossEngineComparePageSize + 2, targetOnly: 0 }],
    details: [{ source: { rows: [...rows.values()], formats: ['text', 'mysql-binary', 'text', 'text', 'text'] }, target: { rows: [], formats: [] } }],
  };
}

afterEach(() => vi.useRealTimers());

describe('跨库反向核对请求', () => {
  const route = { source: { connectionId: 'postgres', database: 'pg_source' }, target: { connectionId: 'mysql', database: 'my_target' },
    taskId: 'a54b1e88-ffe0-4ffa-9aff-cc99771f9fcd' };
  const newTaskId = '10356b5c-9bb6-4b32-83ce-32d0b936d169';
  const pair = { source: '"public"."orders"', target: 'invoice',
    fields: [{ source: 'pg_id', target: 'my_id' }, { source: 'account', target: 'customer' }] };

  it('交换两端已有表及筛选，并按原顺序转换复合核对键', () => {
    const filter = { mode: 'all', rules: [{ column: 'pg_scope', operator: '=', value: '甲' }] };
    const targetFilter = { mode: 'any', rules: [{ column: 'my_scope', operator: '=', value: '乙' }] };
    const request = crossEngineTransferCompareSchema.parse({
      ...route, tables: [{ ...pair, compareKey: ['customer', 'my_id'], filter, targetFilter },
        { source: '"archive"."logs"', target: 'history', fields: [{ source: 'message', target: 'memo' }] }],
    });
    const reversed = reverseCrossEngineCompareRequest(request, newTaskId);
    if (!reversed.success) throw reversed.error;
    expect(reversed.data).toEqual({
      source: route.target, target: route.source, taskId: newTaskId, direction: 'mysql-to-postgres',
      tables: [{ source: 'invoice', target: '"public"."orders"', compareKey: ['account', 'pg_id'],
        fields: [{ source: 'my_id', target: 'pg_id' }, { source: 'customer', target: 'account' }],
        filter: request.tables[0].targetFilter, targetFilter: request.tables[0].filter },
      { source: 'history', target: '"archive"."logs"', fields: [{ source: 'memo', target: 'message' }] }],
    });
    expect(reverseCrossEngineCompareRequest(reversed.data, route.taskId)).toEqual({ success: true, data: request });
  });

  it('按两种引擎的表名规则识别换向冲突，仍可单独核对每个配对', () => {
    const pg = crossEngineTransferCompareSchema.parse({ ...route,
      tables: [pair, { ...pair, target: 'invoice_2' }] });
    expect(canReverseCrossEngineCompareBatch(pg)).toBe(false);
    expect(() => reverseCrossEngineCompareRequest(pg, newTaskId)).toThrow('请逐表反向核对');
    expect(reverseCrossEngineCompareRequest(pg, newTaskId, 1)).toMatchObject({ success: true, data: { tables: [{ source: 'invoice_2', target: pair.source }] } });
    const mysql = crossEngineTransferCompareSchema.parse({ ...route, source: route.target, target: route.source, direction: 'mysql-to-postgres',
      tables: [{ ...pair, source: 'invoice', target: pair.source }, { ...pair, source: 'INVOICE', target: '"public"."orders_2"' }] });
    expect(canReverseCrossEngineCompareBatch(mysql)).toBe(false);
    expect(reverseCrossEngineCompareRequest(mysql, newTaskId, 0)).toMatchObject({ success: true, data: { tables: [{ target: 'invoice' }] } });
    expect(reverseCrossEngineCompareRequest(mysql, newTaskId, 2).success).toBe(false);
  });
});

describe('跨库数据核对快照', () => {
  it('筛选范围回读校验原值，即使越界后行数和字节数恰好一样也会拒绝', async () => {
    const key = Buffer.alloc(32, 7);
    const old = ['31', 'AA'], removed = ['32', null], kept = ['33', 'CC'];
    const updated = ['31', 'BB'], inserted = ['34', null], unexpected = ['35', null];
    const summary = (rows: (string | null)[][]) => ({
      records: rows.length,
      bytes: rows.reduce((sum, values) => sum + values.reduce((bytes, value) => bytes + 8 + (value?.length ?? 0), 0), 0),
      digest: rows.reduce((sum, values) => addTransferRowDigest(sum, key, values), 0n).toString(16),
    });
    const table: CrossSyncTable = { stamp: '目标身份', sourceStamp: '来源身份', target: summary([old, removed, kept]),
      keys: ['id'], inserted: 1, changedFields: ['memo'], rows: [updated, inserted], before: [old], deletions: [removed] };
    const valid = summary([kept, inserted, updated]), invalid = summary([kept, unexpected, updated]);
    expect(invalid.records).toBe(valid.records);
    expect(invalid.bytes).toBe(valid.bytes);
    await expect(verifyFilteredCrossSyncResult(table, key.toString('hex'), async () => valid)).resolves.toBeUndefined();
    await expect(verifyFilteredCrossSyncResult(table, key.toString('hex'), async () => invalid)).rejects.toThrow('与目标筛选范围不一致');
  });

  it('只有同键值不同的记录时仍可分页并读取两端完整字段', async () => {
    const store = new CrossEngineCompareSnapshots();
    const { snapshotId } = await store.capture('窗口一', 4, async () => ({
      tables: [{ source: '来自', target: '目标', fields: [{ source: 'id', target: 'id' }, { source: 'note', target: 'memo' }],
        compareKey: ['id'], equal: 0, sourceOnly: 0, targetOnly: 0, changed: 1 }],
      details: [{ source: { rows: [], formats: ['text', 'text'] }, target: { rows: [], formats: ['text', 'text'] },
        changed: [{ source: packCompareRow([hex('419'), null]), target: packCompareRow([hex('419'), hex(large)]), fieldIndexes: Uint8Array.of(1) }] }],
    }));
    const input = { ...first, snapshotId: snapshotId!, side: 'changed' as const };
    expect(store.page(input, '窗口一', 4)).toEqual({ groups: 1,
      records: [{ rowIndex: 0, copies: 1, values: ['419', null], shortened: [], fieldIndexes: [1] }] });
    expect(store.record({ ...input, rowIndex: 0 }, '窗口一', 4)).toEqual({ rowIndex: 0, copies: 1, values: ['419', null],
      change: { targetValues: ['419', large], fieldIndexes: [1] } });
    store.clear();
  });

  it('按差异组合分页，完整字段仍保留长文本、NULL、空串、二进制与重复次数', async () => {
    const store = new CrossEngineCompareSnapshots();
    const { snapshotId } = await store.capture('窗口一', 4, async () => compared());
    const input = { snapshotId: snapshotId!, ...first };
    const page = store.page(input, '窗口一', 4);
    expect(page.groups).toBe(crossEngineComparePageSize + 1);
    expect(page.records).toHaveLength(crossEngineComparePageSize);
    expect(page.records[0]).toEqual({ rowIndex: 0, copies: 2, values: ['0', '0x00ff', null, '', 'a'.repeat(63)], shortened: [4] });
    expect(store.record({ ...input, rowIndex: 0 }, '窗口一', 4)).toEqual({ rowIndex: 0, copies: 2, values: ['0', '0x00ff', null, '', large] });
    expect(store.page({ ...input, page: 1 }, '窗口一', 4).records.map(row => row.rowIndex)).toEqual([crossEngineComparePageSize]);
    expect(store.page({ ...input, side: 'target' }, '窗口一', 4)).toEqual({ groups: 0, records: [] });
    store.clear();
  });

  it('拒绝其他文档与新连接修订，并精确释放旧快照或超时快照', async () => {
    vi.useFakeTimers();
    const store = new CrossEngineCompareSnapshots();
    const older = (await store.capture('窗口一', 4, async () => compared())).snapshotId!;
    expect(() => store.page({ ...first, snapshotId: older }, '窗口二', 4)).toThrow('快照已失效');
    store.release(older, '窗口二');
    expect(store.page({ ...first, snapshotId: older }, '窗口一', 4).records.length).toBeGreaterThan(0);
    const active = (await store.capture('窗口一', 4, async () => compared())).snapshotId!;
    expect(() => store.page({ ...first, snapshotId: older }, '窗口一', 4)).toThrow('快照已失效');
    expect(() => store.page({ ...first, snapshotId: active }, '窗口一', 5)).toThrow('快照已失效');
    const idle = (await store.capture('窗口一', 5, async () => compared())).snapshotId!;
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(() => store.page({ ...first, snapshotId: idle }, '窗口一', 5)).toThrow('快照已失效');
    store.clear();
  });

  it('只能用原窗口和原路线的快照选择增删改，写入值和键来自引擎', async () => {
    const store = new CrossEngineCompareSnapshots();
    const route = {
      direction: 'mysql-to-postgres',
      source: { connectionId: 'mysql', database: 'source' },
      target: { connectionId: 'postgres', database: 'target' },
      taskId: 'a54b1e88-ffe0-4ffa-9aff-cc99771f9fcd',
    };
    const fields = [{ source: 'id', target: 'id' }, { source: 'note', target: 'memo' }];
    const input = crossEngineTransferCompareSchema.parse({
      ...route, tables: [{ source: 'feed', target: '"public"."archive"', fields, compareKey: ['id'] }],
    });
    const targetProof = { stamp: '目标身份', sourceStamp: '来源身份', target: { records: 2, bytes: 30, digest: '123' } };
    const completed: CompletedCrossEngineCompare = {
      sync: { input, targetKey: '证明密钥' },
      tables: [{ ...input.tables[0], equal: 0, sourceOnly: 1, targetOnly: 1, changed: 1 }],
      details: [{ source: { rows: [packCompareRow([hex('2'), '00ff'])], formats: ['text', 'mysql-binary'] },
        target: { rows: [packCompareRow([hex('3'), hex('旧')])], formats: ['text', 'text'] }, sync: targetProof,
        changed: [{ source: packCompareRow([hex('1'), null]), target: packCompareRow([hex('1'), hex('旧')]), fieldIndexes: Uint8Array.of(1) }] }],
    };
    const { snapshotId } = await store.capture('窗口一', 4, async () => completed);
    const choice = { tableIndex: 0, side: 'source', rowIndex: 0 };
    const selection = { snapshotId, rows: [choice, { ...choice, side: 'changed' }, { ...choice, side: 'target' }] };
    const request = crossEngineSyncPreviewSchema.parse({ ...route, selection });
    expect(store.syncSelection(request, '窗口一', 4)).toEqual({
      input: { ...route, tables: [{ source: 'feed', target: '"public"."archive"', fields, mode: 'merge' }] },
      selection: { targetKey: '证明密钥', tables: [{ ...targetProof, keys: ['id'], rows: [['32', '00FF'], ['31', null]],
        before: [], deletions: [['33', hex('旧').toUpperCase()]], inserted: 1, changedFields: ['memo'] }] },
    });
    expect(() => store.syncSelection(request, '窗口二', 4)).toThrow('快照已失效');
    expect(() => store.syncSelection({ ...request, target: { ...request.target, database: '另一目标' } }, '窗口一', 4)).toThrow('快照已失效');
    expect(crossEngineSyncPreviewSchema.safeParse({ ...route, selection: { snapshotId, rows: [choice, choice] } }).success).toBe(false);
    expect(crossEngineSyncPreviewSchema.safeParse({ ...route, selection: { snapshotId, rows: [{ ...choice, side: 'target', values: ['33'] }] } }).success).toBe(false);
    store.release(snapshotId!, '窗口一');
    expect(() => store.syncSelection(request, '窗口一', 4)).toThrow('快照已失效');

    const filter = { mode: 'all' as const, rules: [{ column: 'id', operator: '=' as const, value: '2' }] };
    const filtered = crossEngineTransferCompareSchema.parse({ ...route, tables: [{ ...input.tables[0], filter, targetFilter: filter }] });
    const filteredId = (await store.capture('窗口一', 4, async () => ({ ...completed, sync: { input: filtered, targetKey: '证明密钥' },
      details: [{ ...completed.details[0], sync: { ...targetProof, targetFilter: filter } }] }))).snapshotId!;
    const onlySource = { ...request, selection: { snapshotId: filteredId, rows: [{ ...choice, side: 'source' as const }] } };
    expect(store.syncSelection(onlySource, '窗口一', 4).selection.tables[0].inserted).toBe(1);
    const table = store.syncSelection({ ...request, selection: { ...request.selection, snapshotId: filteredId } }, '窗口一', 4).selection.tables[0];
    expect(table.targetFilter).toEqual(filter);
    expect(table.before).toEqual([['31', hex('旧').toUpperCase()]]);
    expect(table.deletions).toEqual([['33', hex('旧').toUpperCase()]]);
    store.clear();
  });
});
