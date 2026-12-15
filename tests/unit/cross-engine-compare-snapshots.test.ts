import { afterEach, describe, expect, it, vi } from 'vitest';
import { countComparedRow, CrossEngineCompareSnapshots, packCompareRow, type CompletedCrossEngineCompare, type PackedCompareRow } from '../../src/engine/crossEngineCompareSnapshots';
import { crossEngineComparePageSize } from '../../src/shared/postgresMysqlTransfer';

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

describe('跨库数据核对快照', () => {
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
});
