import { batchPairLimit, type ComparePair, type DataCompareBatchConfiguration } from '../shared/dataCompareBatch';
import { batchSyncActionsForPair, type BatchSyncAction } from '../shared/dataCompareBatchSync';
import type { PostgresDataCompareOutput } from '../shared/postgresDataCompare';
import { mysqlDataTransferLimits } from '../shared/mysqlDataTransfer';
import { postgresTableTransferBatchLimits } from '../shared/postgresTableTransfer';
import { sqliteTableCopyBatchLimit } from '../shared/sqliteTableCreate';

export type BatchPairResult = Pick<PostgresDataCompareOutput, 'counts' | 'equal' | 'filterScope'> | { error: string };
export type SubsetAction = 'compare' | 'browse' | 'export' | 'structure' | 'transfer' | 'keyed' | 'sync' | 'policy' | 'preview';
export type SubsetStatus = 'pending' | 'failed' | 'incomplete' | 'different' | 'same';
export const syncSubsetViews = ['included', 'excluded', 'inherit', 'custom', 'inactive', 'insert', 'update', 'delete'] as const;
export type SubsetView = 'all' | SubsetStatus | 'source-only' | 'target-only' | 'changed' | 'checked' | typeof syncSubsetViews[number];

/** 不完整的独立筛选没有核对两侧全部同键记录，不能判定为相同或已确认的数据差异。 */
export function subsetStatus(result?: BatchPairResult): SubsetStatus {
  if (!result) return 'pending';
  if ('error' in result) return 'failed';
  if (result.filterScope === 'independent') return 'incomplete';
  const { counts } = result;
  return counts.different || counts['source-only'] || counts['target-only'] ? 'different' : 'same';
}

export function subsetMatches(pair: ComparePair, result: BatchPairResult | undefined, view: SubsetView, query: string,
  checked: ReadonlySet<ComparePair>, excluded: ReadonlySet<string>, actions: readonly BatchSyncAction[] = []) {
  const name = query.toLowerCase();
  if (name && !pair.source.toLowerCase().includes(name) && !pair.target.toLowerCase().includes(name)) return false;
  if (view === 'all') return true;
  if (view === 'checked') return checked.has(pair);
  if (view === 'included' || view === 'excluded') return excluded.has(pair.source) === (view === 'excluded');
  if (view === 'inherit' || view === 'custom') return !!pair.syncActions === (view === 'custom');
  // 逐表限制可随方案保存。按本次可用操作查找时，还要考虑本批次开关与表的纳入状态。
  if (view === 'inactive' || view === 'insert' || view === 'update' || view === 'delete') {
    if (excluded.has(pair.source)) return false;
    const effective = batchSyncActionsForPair(actions, pair.syncActions);
    return view === 'inactive' ? !effective.length : effective.includes(view);
  }
  const status = subsetStatus(result);
  if (view === 'source-only' || view === 'target-only' || view === 'changed') {
    return status === 'different' && !!result && 'counts' in result && result.counts[view === 'changed' ? 'different' : view] > 0;
  }
  return status === view;
}

/** 按目的窗口的实际容量分批。范围超限时不截断，交给用户确认要带入的清单。 */
export function subsetLimit(family: DataCompareBatchConfiguration['family'], action: SubsetAction) {
  if (action === 'structure') return family === 'sqlite' ? sqliteTableCopyBatchLimit : batchPairLimit;
  if (action !== 'transfer' && action !== 'keyed') return batchPairLimit;
  return family === 'sqlite' ? sqliteTableCopyBatchLimit :
    family === 'postgresql' ? postgresTableTransferBatchLimits.tables : mysqlDataTransferLimits.tables;
}

/** 选择跟随原清单对象，不能凭相同表名沿用旧方向的配置。按清单顺序执行，拒绝部分接纳。 */
export function orderedSubset(pairs: readonly ComparePair[], checked: ReadonlySet<ComparePair>, limit: number): ComparePair[] {
  if (!checked.size || checked.size > limit) return [];
  const selected = pairs.filter(pair => checked.has(pair));
  return selected.length === checked.size && new Set(selected).size === checked.size ? selected : [];
}

/** 已改动的表对重新读取。未选表保留最近一次的结果，不参与本次导出。 */
export function resetSubsetResults(previous: ReadonlyMap<ComparePair, BatchPairResult>, selected: readonly ComparePair[]) {
  const retained = new Map(previous);
  for (const pair of selected) retained.delete(pair);
  return retained;
}
