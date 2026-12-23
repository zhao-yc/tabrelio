import type { ReactNode } from 'react';
import type { ComparePair, DataCompareBatchDraft } from '../shared/dataCompareBatch';
import { subsetStatus, type BatchPairResult, type SubsetStatus } from './dataCompareBatchSubset';
import { comparisonTableName } from './structureDataCompare';
import type { TransferImpact } from './transferBatchImpact';

type Counts = Extract<BatchPairResult, { counts: unknown }>['counts'];
export type SplitComparison = { row: TransferImpact; status: SubsetStatus; counts?: Counts; adjusted: boolean };
export type SplitComparisons = ReadonlyMap<string, SplitComparison>;
export type RenderComparisonSplit = (review: SplitComparisons, cancel: () => void, applied: () => void) => ReactNode;
export type ComparisonFilter = 'all' | SubsetStatus | 'outside' | 'adjusted' | 'source-only' | 'target-only' | 'changed';

/** 比较清单可能只覆盖一部分表。只带回原预览的表名、状态和行数，绝不把临时比较键、字段、错误或记录值写回传输。 */
export function splitComparisons(family: DataCompareBatchDraft['family'], pairs: readonly ComparePair[],
  results: ReadonlyMap<ComparePair, BatchPairResult>, impacts: ReadonlyMap<string, TransferImpact>,
  original: readonly ComparePair[]): SplitComparisons | undefined {
  if (!results.size || pairs.length !== impacts.size || pairs.length !== original.length) return;
  const initial = new Map(original.map(pair => [pair.source, pair]));
  const summaries = new Map<string, SplitComparison>();
  let found = 0;
  for (const pair of pairs) {
    const row = impacts.get(pair.source), before = initial.get(pair.source);
    if (!row || !before || before.target !== pair.target || summaries.has(row.source) || comparisonTableName(family, row.source) !== pair.source ||
      comparisonTableName(family, row.target) !== pair.target) return;
    const result = results.get(pair);
    if (result) found++;
    const adjusted = before.mapping !== pair.mapping && JSON.stringify(before.mapping) !== JSON.stringify(pair.mapping);
    summaries.set(row.source, { row: { ...row }, adjusted, status: subsetStatus(result),
      counts: result && 'counts' in result ? { ...result.counts } : undefined });
  }
  // 重新设置过比较字段的同名表不能借上次的结果预选。
  if (found === results.size) return summaries;
}

/** 核对整份预览和外键排序后的实际表对，拒绝用错配或残留的比较结果初始化分批。 */
export function matchesSplitPreview(rows: TransferImpact[], review: SplitComparisons) {
  const bySource = new Map(rows.map(row => [row.source, row]));
  if (!review.size || rows.length !== bySource.size) return false;
  for (const [name, { row }] of review) {
    const current = bySource.get(name);
    if (!current || current.source !== row.source || current.target !== row.target || current.mode !== row.mode ||
      current.filtered !== row.filtered || current.inserted !== row.inserted || current.deleted !== row.deleted ||
      current.updated !== row.updated || current.skipped !== row.skipped) return false;
  }
  return true;
}

export function differenceSources(review: SplitComparisons) {
  return new Set([...review].filter(([, item]) => item.status === 'different').map(([name]) => name));
}

export function matchesComparison(item: SplitComparison | undefined, filter: ComparisonFilter) {
  if (filter === 'all') return true;
  if (!item) return filter === 'outside';
  if (filter === 'adjusted') return item.adjusted;
  if (filter === 'source-only' || filter === 'target-only' || filter === 'changed')
    return item.status === 'different' && !!item.counts?.[filter === 'changed' ? 'different' : filter];
  return item.status === filter;
}
