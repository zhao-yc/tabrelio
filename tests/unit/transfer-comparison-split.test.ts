import { expect, it } from 'vitest';
import type { ComparePair } from '../../src/shared/dataCompareBatch';
import type { BatchPairResult } from '../../src/renderer/dataCompareBatchSubset';
import { differenceSources, matchesComparison, matchesSplitPreview, splitComparisons } from '../../src/renderer/transferComparisonSplit';
import type { TransferImpact } from '../../src/renderer/transferBatchImpact';

const rows: TransferImpact[] = ['orders', 'line', 'stock', 'cash', 'shop', 'price'].map(source => ({
  source, target: 'copy_' + source, mode: 'merge', inserted: 2, updated: 1, deleted: 0, skipped: 0, filtered: false,
}));
const pairs: ComparePair[] = rows.slice(0, 5).map(({ source, target }) => ({
  source, target, mapping: [{ source: '临时键', target: '另一列', key: true }],
}));
const same = { equal: 2, counts: { 'source-only': 0, 'target-only': 0, different: 0 } };
const changed = { equal: 1, counts: { 'source-only': 1, 'target-only': 0, different: 2 } };
const results = new Map<ComparePair, BatchPairResult>([
  [pairs[0], changed], [pairs[1], same], [pairs[2], { error: '读取错误详情' }],
  [pairs[3], { ...changed, filterScope: 'independent' }],
]);
const impacts = new Map(rows.slice(0, 5).map(row => [row.source, row]));

it('只预选可确认差异，区分未比较、范围外、失败、独立筛选和无差异，不携带字段与原错误', () => {
  const review = splitComparisons('mysql', pairs, results, impacts, pairs)!;
  expect(matchesSplitPreview([...rows].reverse(), review)).toBe(true);
  expect(rows.map(row => review.get(row.source)?.status)).toEqual(['different', 'same', 'failed', 'incomplete', 'pending', undefined]);
  expect(rows.map(row => matchesComparison(review.get(row.source), 'different'))).toEqual([true, false, false, false, false, false]);
  expect(matchesComparison(review.get('orders'), 'source-only')).toBe(true);
  expect(matchesComparison(review.get('orders'), 'changed')).toBe(true);
  expect(matchesComparison(review.get('orders'), 'target-only')).toBe(false);
  expect(matchesComparison(review.get('cash'), 'changed')).toBe(false);
  expect(matchesComparison(review.get('shop'), 'pending')).toBe(true);
  expect(matchesComparison(review.get('shop'), 'outside')).toBe(false);
  expect(matchesComparison(review.get('price'), 'outside')).toBe(true);
  expect(JSON.stringify([...review])).not.toMatch(/临时键|读取错误详情/);
  expect(review.get('orders')?.counts).not.toBe(changed.counts);
});

it('同名表重新配对、目标变更、预览数变化或比较结果不属于当前清单时整批拒绝', () => {
  const review = splitComparisons('sqlite', pairs, results, impacts, pairs)!;
  expect(splitComparisons('sqlite', pairs, new Map(), impacts, pairs)).toBeUndefined();
  expect(splitComparisons('sqlite', pairs.slice(1), results, impacts, pairs)).toBeUndefined();
  expect(splitComparisons('sqlite', [{ ...pairs[0] }, ...pairs.slice(1)], results, impacts, pairs)).toBeUndefined();
  expect(splitComparisons('sqlite', [...pairs.slice(0, -1), pairs[0]], results, impacts, pairs)).toBeUndefined();
  expect(splitComparisons('sqlite', [...pairs.slice(0, -1), { ...pairs[4], target: '其他' }], results, impacts, pairs)).toBeUndefined();
  expect(splitComparisons('sqlite', pairs, results, impacts, [...pairs.slice(1), { ...pairs[0], target: '其他' }])).toBeUndefined();
  expect(matchesSplitPreview(rows.slice(1), review)).toBe(false);
  expect(matchesSplitPreview([...rows, rows[0]], review)).toBe(false);
  for (const next of [{ target: '其他' }, { inserted: 3 }, { mode: 'whole' as const }, { filtered: true }])
    expect(matchesSplitPreview([{ ...rows[0], ...next }, ...rows.slice(1)], review)).toBe(false);
});

it('同一表对重新比较后提示字段已改变。仅克隆映射不提示，差异预选独立于原批次的顺序', () => {
  const original = structuredClone(pairs);
  original[0].mapping![0].source = '原字段';
  const review = splitComparisons('mysql', pairs, results, impacts, original)!;
  expect(matchesComparison(review.get('orders'), 'adjusted')).toBe(true);
  expect(matchesComparison(review.get('line'), 'adjusted')).toBe(false);
  expect(differenceSources(review)).toEqual(new Set(['orders']));
  expect(JSON.stringify([...review])).not.toContain('原字段');
});

it('PostgreSQL 用带 schema 的两端名称对照，分批继续用预览中原始表名', () => {
  const one = { ...rows[0], source: 'orders', target: '"b"."items"' };
  const two = { ...rows[1], source: '"a.b"."orders"', target: '"c"."items"' };
  const first = { source: '"public"."orders"', target: '"b"."items"' };
  const second = { source: '"a.b"."orders"', target: '"c"."items"' };
  const review = splitComparisons('postgresql', [first, second], new Map([[first, same], [second, changed]]),
    new Map([[first.source, one], [second.source, two]]), [second, first])!;
  expect(matchesSplitPreview([two, one], review)).toBe(true);
  expect(review.get(one.source)?.status).toBe('same');
  expect(review.get(two.source)?.status).toBe('different');
});
