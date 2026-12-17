import { describe, expect, it } from 'vitest';
import { captureBatchSyncSelection, createBatchSyncCandidates } from '../../src/engine/batchSyncRetainedSelection';
import { batchSyncLimits, batchSyncPreviewRowBytes, requireBatchSyncSelection, type BatchSyncRow } from '../../src/shared/dataCompareBatchSync';
import { validateCommand } from '../../src/shared/validation';

const previewId = '31f0759b-9e09-4eb3-ac92-a1b50f6000d3';
const update = (id: string, target: string) => ({ before: [id, target], after: [id, '新值'] });
const preview = (key: string, size = 100): BatchSyncRow<string> => ({ action: 'update', key: [key], writeBytes: size,
  cells: [{ sourceColumn: 'value', targetColumn: 'note', source: '新值', target: '旧值', updateField: 1 }] });
const table = (rows: BatchSyncRow<string>[]) => ({ table: 'b', confirmation: 'main.b', rows, counts: { insert: 0, update: rows.length, delete: 0 } });

describe('跨候选段同步勾选', () => {
  it('恢复范围外的原值及字段限制，丢弃变化记录并给结果分配新序号', () => {
    const old = captureBatchSyncSelection({ previewId, selected: [0, 1], updateFields: [{ rowIndex: 0, fields: [1] }] },
      [table([preview('1'), preview('2')])], () => ({ stamp: '同一目录', rows: [update('1', '旧值'), update('2', '旧值')] }));
    const candidates = createBatchSyncCandidates(0, old);
    const include = candidates.forTable('b', '同一目录');
    const rows = [include(update('0', '旧值'), true, () => preview('0')),
      include(update('1', '旧值'), false, () => preview('1')),
      include(update('2', '已改动'), false, () => preview('2'))].filter(row => row !== undefined);
    expect(rows.map(row => [row.key[0], row.outsideWindow])).toEqual([['0', undefined], ['1', true]]);
    const restored = candidates.restoredSelection();
    expect(restored).toEqual({ selected: [1], updateFields: [{ rowIndex: 1, fields: [1] }] });
    expect(requireBatchSyncSelection([table(rows)], restored.selected, restored.updateFields).counts.update).toBe(1);
  });

  it('重合记录只保留一次，并为范围外记录保留条数和字节预算', () => {
    const evidence = update('旧键', '旧值');
    const carried = captureBatchSyncSelection({ previewId, selected: [0] }, [table([preview('旧键')])],
      () => ({ stamp: '目录', rows: [evidence] }));
    const candidates = createBatchSyncCandidates(0, carried);
    const include = candidates.forTable('b', '目录');
    expect(include(evidence, true, () => preview('旧键'))?.outsideWindow).toBeUndefined();
    const normal = preview('新键');
    const rows = Array.from({ length: batchSyncLimits.candidates }, (_, index) => include(update(String(index), '旧值'), true, () => normal));
    expect(rows.filter(Boolean)).toHaveLength(batchSyncLimits.candidates - 1);
    expect(candidates.range()?.nextOffset).toBe(batchSyncLimits.candidates);
    expect(candidates.restoredSelection()).toEqual({ selected: [0] });

    const changed = createBatchSyncCandidates(0, carried);
    const inNewScope = changed.forTable('b', '修改后的目录');
    expect(inNewScope(evidence, false, () => preview('旧键'))).toBeUndefined();
    const tooLarge = preview('大记录', batchSyncLimits.previewBytes - carried.reserved.bytes - batchSyncPreviewRowBytes(preview('大记录', 0)) + 32);
    expect(inNewScope(update('大记录', '旧值'), true, () => tooLarge)).toBeUndefined();
    expect(changed.range()?.oversized).toBe(1);
  });

  it('切换到后段时合并前段的勾选，候选偏移仍按当前查找范围计算', () => {
    const first = update('前段', '旧值');
    const carry = captureBatchSyncSelection({ previewId, selected: [0] }, [table([preview('前段')])],
      () => ({ stamp: '原目标目录', rows: [first] }));
    const candidates = createBatchSyncCandidates(1, carry);
    const include = candidates.forTable('b', '原目标目录');
    expect(include(first, true, () => preview('前段'))?.outsideWindow).toBe(true);
    expect(include(update('后段', '旧值'), true, () => preview('后段'))?.outsideWindow).toBeUndefined();
    expect(candidates.range()).toEqual({ start: 1, end: 2, total: 2, oversized: 0 });
    expect(candidates.restoredSelection()).toEqual({ selected: [0] });
  });

  it('只允许预览入口接收旧预览序号，校验条数和更新字段', () => {
    const base = { pairs: [{ source: 'a', target: 'b' }], actions: ['update'], taskId: previewId };
    const network = { ...base, source: { connectionId: 'left', database: 'db' }, target: { connectionId: 'right', database: 'db' } };
    const previousSelection = { previewId, selected: [1999], updateFields: [{ rowIndex: 1999, fields: [1] }] };
    for (const [command, request] of [
      ['sqlite.compareSync.batchPreview', { ...base, sourceConnectionId: 'left', targetConnectionId: 'right' }],
      ['postgres.compareData.batchPreview', network], ['mysql.compareData.batchPreview', network],
    ] as const) {
      expect(validateCommand(command, { ...request, previousSelection })).toMatchObject({ previousSelection });
      expect(() => validateCommand(command, { ...request, previousSelection: { ...previousSelection, selected: [2000] } })).toThrow();
    }
    expect(() => validateCommand('sqlite.compareSync.batchApply', { previewId, taskId: previewId, confirmation: 'main.b', previousSelection })).toThrow();
  });
});
