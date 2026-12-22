import { describe, expect, it } from 'vitest';
import { locateBatchDifferences } from '../../src/engine/batchDifferenceSelection';
import { batchSyncRequestStamp } from '../../src/engine/batchSyncRetainedSelection';
import { differenceSyncPlan, identifyBatchDifferences, remainingDifferences } from '../../src/renderer/batchDifferenceSync';
import { differenceGroups, reconcileDifferences, submittedDifferences } from '../../src/renderer/batchDifferenceRefresh';
import { indexBatchDifferences, selectedBatchDifferences } from '../../src/renderer/dataCompareBatchDifferences';
import { captureDataCompareReport, collectDataCompareBatchReport } from '../../src/renderer/dataCompareReport';
import { assertDifferencePreview, differenceMaterial } from '../../src/shared/batchDifferenceSelection';
import type { ComparePair } from '../../src/shared/dataCompareBatch';
import { batchSyncLimits, type BatchSyncPreview } from '../../src/shared/dataCompareBatchSync';
import type { SqliteDataCompareOutput } from '../../src/shared/sqliteDataCompare';
import { validateCommand } from '../../src/shared/validation';

const pair: ComparePair = { source: 'a', target: 'b', mapping: [
  { source: 'id', target: 'ref', key: true }, { source: 'region', target: 'area', key: true },
  { source: 'old', target: 'note', key: false },
] };
const second: ComparePair = { ...pair, source: 'c', target: 'd' };
const raw: SqliteDataCompareOutput = {
  snapshot: 'two-files', columns: ['id', 'region', 'old'], keyColumns: ['id', 'region'], sourceRows: 1, targetRows: 2,
  equal: 0, counts: { different: 1, 'source-only': 0, 'target-only': 1 },
  differences: [
    { kind: 'different', key: [{ type: 'integer', value: '9007199254740993' }, '分 / 区'], cells: [
      { column: 2, source: { type: 'binary', base64: 'AAE=' }, target: null },
    ] },
    { kind: 'target-only', key: ['缺', '行'], cells: [{ column: 2, target: '' }] },
  ],
};
function reading() {
  const batch = collectDataCompareBatchReport();
  for (const { source, target, mapping } of [pair, second]) {
    const report = captureDataCompareReport(raw, mapping!, raw.differences, {
      engine: 'sqlite', source: { connection: '左', database: 'main', table: source },
      target: { connection: '右', database: 'main', table: target }, scope: { mode: 'filtered', kind: 'all', key: '' },
    });
    batch.append({ status: 'compared', report });
  }
  return batch.document;
}

const groups = () => indexBatchDifferences(reading()).groups;

describe('刷新跨表差异', () => {
  it('重排表对和行后只保留同键同值的勾选，区分变动、原键消失和新增', () => {
    const previous = indexBatchDifferences(reading()), next = reading();
    const [second, first] = next.comparisons.reverse();
    if (first.status !== 'compared' || second.status !== 'compared') throw Error('缺少比较报告');
    second.report.differences.reverse();
    first.report.differences = [
      { ...raw.differences[0], cells: [{ column: 2, source: { type: 'binary', base64: 'AAE=' }, target: '' }] },
      { ...raw.differences[1], key: ['缺 / 行', ''] },
    ];
    const current = indexBatchDifferences(next);
    const delta = reconcileDifferences(previous, current, new Set([0, 1, 2]));
    expect(delta.counts).toEqual({ added: 1, changed: 1, unchanged: 2, gone: 1, unknown: 0, unavailable: 0 });
    expect(delta.retained).toEqual(new Set([1]));
    expect(delta.recheck).toEqual(new Set([2]));
    expect(delta.before.get(2)).toBe(previous.groups[0].rows[0]);
    expect(differenceGroups(current, delta, 'gone')[0].rows).toEqual([previous.groups[0].rows[1]]);
    expect(differenceGroups(current, delta, 'recheck')[0].rows).toEqual([current.groups[1].rows[0]]);
    expect(differenceGroups(current, delta, 'added')[0].rows).toEqual([current.groups[1].rows[1]]);
    expect(differenceGroups(current, delta, 'unchanged')[0].rows).toEqual(current.groups[0].rows);
  });

  it('失败、恢复、字段换序和筛选范围变化不能报告为已解决或沿用旧勾选', () => {
    const old = indexBatchDifferences(reading()), next = reading();
    const [first, second] = next.comparisons;
    if (first.status !== 'compared' || second.status !== 'compared') throw Error('缺少比较报告');
    next.comparisons[1] = { status: 'failed', source: second.report.source, target: second.report.target };
    first.report.columns.reverse();
    const after = indexBatchDifferences(next), all = new Set([0, 1, 2, 3]);
    const delta = reconcileDifferences(old, after, all);
    expect(delta.retained.size).toBe(0);
    expect(delta.counts).toMatchObject({ unavailable: 4, gone: 0, added: 0, unknown: 2 });
    expect(differenceGroups(after, delta, 'unavailable')).toHaveLength(2);
    first.report.columns.reverse();
    first.report.filterScope = 'independent';
    expect(reconcileDifferences(after, old, all).counts).toMatchObject({ unknown: 4, added: 0, unavailable: 2 });
  });

  it('重复键、整型与同文字符串键、联合键分隔符均不误认同一行', () => {
    const previous = reading(), current = reading();
    const [a, b] = previous.comparisons, [c, d] = current.comparisons;
    if (a.status !== 'compared' || b.status !== 'compared' || c.status !== 'compared' || d.status !== 'compared') throw Error('缺少表对');
    a.report.differences[1] = { ...raw.differences[1], key: ['缺 / 一', '行'] };
    c.report.differences[0] = { ...raw.differences[0], key: ['9007199254740993', '分 / 区'] };
    c.report.differences[1] = { ...raw.differences[1], key: ['缺', '一 / 行'] };
    d.report.differences.push(raw.differences[0]);
    b.report.differences.push(raw.differences[1]);
    const delta = reconcileDifferences(indexBatchDifferences(previous), indexBatchDifferences(current), new Set([0, 1, 2, 3, 4]));
    expect(delta.retained.size).toBe(0);
    expect(delta.counts).toEqual({ added: 2, gone: 2, unknown: 3, unavailable: 3, changed: 0, unchanged: 0 });
  });

  it('按提交前读取的表对与原键复查，只恢复未提交的勾选，无法复核的行与不再出现的行分别计数', () => {
    const previous = indexBatchDifferences(reading()), next = reading();
    const [first, second] = next.comparisons;
    if (first.status !== 'compared' || second.status !== 'compared') throw Error('缺少表对');
    first.report.differences.shift();
    next.comparisons[1] = { status: 'failed', source: second.report.source, target: second.report.target };
    const current = indexBatchDifferences(next);
    const delta = reconcileDifferences(previous, current, new Set([1]), new Set([0, 1, 3]));
    expect(delta.cleared).toBe(1);
    expect(delta.history[3]).toBe('unavailable');
    expect(delta.outstanding).toEqual(new Set([0]));
    expect(delta.retained.size).toBe(0);
    expect(differenceGroups(current, delta, 'submitted')[0].rows).toEqual(current.groups[0].rows);
  });
});

describe('跨表明细的同步范围', () => {
  it('浏览和引擎以有序原值核对联合键，重新排序后仅选择正确目标，拒绝映射或任一侧变化', async () => {
    const selected = selectedBatchDifferences(groups(), new Set([0, 2]));
    const ids = (await identifyBatchDifferences(selected, () => false))!;
    expect(ids[0]).not.toEqual(ids[1]);
    expect(locateBatchDifferences(ids[0], pair, { ...raw, differences: [...raw.differences].reverse() }))
      .toEqual(new Map([[1, ids[0][0]]]));
    expect(() => locateBatchDifferences(ids[0], second, raw)).toThrow();
    expect(() => locateBatchDifferences(ids[0], { ...pair, mapping: pair.mapping!.map(item => ({ ...item, target: item.target + '2' })) }, raw)).toThrow();
    const first = raw.differences[0];
    for (const output of [
      { ...raw, keyColumns: ['region', 'id'] }, { ...raw, columns: ['id', 'region', 'new'] },
      { ...raw, differences: [first, first] }, { ...raw, differences: [] },
      { ...raw, differences: [{ ...first, key: ['9007199254740993', '分 / 区'] }] },
      { ...raw, differences: [{ ...first, cells: [{ ...first.cells[0], source: 'AAE=' }] }] },
      { ...raw, differences: [{ ...first, cells: [{ ...first.cells[0], target: '' }] }] },
    ]) expect(() => locateBatchDifferences(ids[0], pair, output)).toThrow();
    expect(await identifyBatchDifferences(selected, () => true)).toBeUndefined();
  });

  it('数值负零、正零、缺行、空字符串、NULL 和二进制的标记各自独立', () => {
    const keys = [undefined, null, '', 0, -0, '0', false, { type: 'binary' as const, base64: '' }];
    const materials = keys.map(source => differenceMaterial('表', { kind: 'different', key: [1], cells: [{ column: 0, source }] }));
    expect(new Set(materials).size).toBe(keys.length);
  });

  it('三类预览协议拒绝重复、不完整和超量清单，禁止混入分页、搜索及上一批勾选', () => {
    const source = { connectionId: 'left', database: 'db' }, target = { connectionId: 'right', database: 'db' };
    const taskId = '9f427aab-1112-4b42-801a-4584171ee34a', id = 'a'.repeat(64);
    for (const [command, scope] of [
      ['sqlite.compareSync.batchPreview', { sourceConnectionId: source.connectionId, targetConnectionId: target.connectionId }],
      ['mysql.compareData.batchPreview', { source, target }], ['postgres.compareData.batchPreview', { source, target }],
    ] as const) {
      const request = { ...scope, taskId, pairs: [pair], actions: ['update'], differenceIds: [[id]] };
      expect(validateCommand(command, request)).toMatchObject(request);
      for (const patch of [
        { differenceIds: [] }, { differenceIds: [[]] }, { differenceIds: [['行值']] }, { differenceIds: [[id, id]] },
        { differenceIds: [[id], [id]] }, { pairs: [pair, second], differenceIds: [[id], [id]] },
        { differenceIds: [Array.from({ length: batchSyncLimits.candidates + 1 }, (_, i) => i.toString(16).padStart(64, '0'))] },
        { windowOffset: 0 }, { candidateFilter: { key: '1', table: '', action: '' } },
        { previousSelection: { previewId: taskId, selected: [0] } },
      ]) expect(() => validateCommand(command, { ...request, ...patch })).toThrow();
    }
    expect(batchSyncRequestStamp(source, target, [pair], ['update'], [[id]])).not.toBe(batchSyncRequestStamp(source, target, [pair], ['update']));
  });

  it('逐表限制、排除表、只读核对和不完整筛选不自动放行', () => {
    const selected = groups();
    const policy = { pairs: [pair, second], excluded: new Set<string>(), actions: ['update' as const, 'delete' as const] };
    expect(differenceSyncPlan(selected, policy).valid).toBe(true);
    expect(differenceSyncPlan(selected, { ...policy, actions: ['update'] }).rejected).toEqual(new Map([[1, 'batchAction'], [3, 'batchAction']]));
    expect(differenceSyncPlan(selected, { ...policy, pairs: [pair, { ...second, syncActions: ['update'] }] }).rejected).toEqual(new Map([[3, 'pairAction']]));
    expect(differenceSyncPlan(selected, { ...policy, excluded: new Set(['a']) }).rejected).toEqual(new Map([[0, 'excluded'], [1, 'excluded']]));
    expect(differenceSyncPlan(selected, { ...policy, pairs: [second, pair] }).valid).toBe(false);
    selected[0].report.filterScope = 'independent';
    selected[1].report.transferScope = { family: 'sqlite', range: { targetRange: 'keys' } };
    expect(differenceSyncPlan(selected, policy).rejected).toEqual(new Map([[0, 'incomplete'], [1, 'incomplete'], [2, 'readOnly'], [3, 'readOnly']]));
  });

  it('完整预览拒绝少行、多行、重复、换表或预算截断，剩余范围按新序号对应的原摘要缩小', () => {
    const ids = [['甲', '乙'], ['丙']];
    const table = (...items: string[]): BatchSyncPreview<string>['tables'][number] => ({
      table: 't', confirmation: 't', counts: { insert: 0, update: items.length, delete: 0 },
      rows: items.map(differenceId => ({ differenceId, cells: [], action: 'update', key: ['k'], writeBytes: 1 })),
    });
    const tables = [table('乙', '甲'), table('丙')];
    const ordinals = new Map([['甲', 0], ['乙', 2], ['丙', 5]]);
    expect(submittedDifferences(ordinals, tables, new Set([0]))).toEqual({ submitted: new Set([0, 5]), checked: new Set([2]) });
    expect(submittedDifferences(ordinals, [table('丙')], new Set())).toEqual({ submitted: new Set([5]), checked: new Set() });
    expect(submittedDifferences(ordinals, [table('甲', '甲')], new Set())).toBeUndefined();
    expect(submittedDifferences(ordinals, [table('未知')], new Set())).toBeUndefined();
    assertDifferencePreview(ids, tables);
    for (const wrong of [[], [table('甲'), table('丙')], [table('甲', '甲'), table('丙')], tables.slice().reverse(),
      [table('甲', '乙', '丙'), table('丙')]]) expect(() => assertDifferencePreview(ids, wrong)).toThrow();
    expect(() => assertDifferencePreview(ids, tables, { oversized: 1 })).toThrow();
    const scope = { checked: new Set([pair, second]), differenceIds: ids };
    expect(remainingDifferences(scope, tables, new Set([0]))).toEqual({ checked: new Set([pair]), differenceIds: [['乙']] });
    expect(remainingDifferences(scope, tables, new Set([2]))).toEqual({ checked: new Set([second]), differenceIds: [['丙']] });
    expect(remainingDifferences(scope, tables, new Set([3]))).toBeUndefined();
    expect(remainingDifferences(scope, tables, new Set())).toBeUndefined();
  });
});
