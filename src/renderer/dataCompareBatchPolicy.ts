import { batchPairLimit, type ComparePair } from '../shared/dataCompareBatch';
import { batchSyncActions, batchSyncActionsForPair, batchSyncActionScopeSchema, type BatchSyncAction } from '../shared/dataCompareBatchSync';
import { orderedSubset, type BatchPairResult } from './dataCompareBatchSubset';

export type SyncPolicyRule = {
  scope: 'keep' | 'include' | 'exclude' | 'only';
  mode: 'keep' | 'replace' | 'allow' | 'forbid' | 'inherit';
  actions: BatchSyncAction[];
};
export const initialSyncRule: SyncPolicyRule = { scope: 'keep', mode: 'keep', actions: [] };

export function policyKey(actions?: readonly BatchSyncAction[]) {
  return batchSyncActions.filter(action => actions?.includes(action)).join(',');
}

/** 表的设置是允许范围，和本次批次勾选取交集。禁止某项时，沿用批次的表按全部可用操作计算，避免意外固化当前批次。 */
function changePolicy(pair: ComparePair, rule: SyncPolicyRule): ComparePair | undefined {
  if (rule.mode === 'keep') return pair;
  const prior = pair.syncActions ?? batchSyncActions;
  const next = rule.mode === 'inherit' ? undefined : batchSyncActions.filter(action => {
    const chosen = rule.actions.includes(action);
    if (rule.mode === 'replace') return chosen;
    if (rule.mode === 'allow') return chosen || prior.includes(action);
    return !chosen && prior.includes(action);
  });
  // 空数组无法作为持久化的表级限制。必须明确排除该表，不能把空集合转换成沿用批次。
  if (next && !next.length) return;
  if (policyKey(next) === policyKey(pair.syncActions) || rule.mode === 'allow' && !pair.syncActions) return pair;
  const updated = { ...pair };
  if (next) updated.syncActions = next;
  else delete updated.syncActions;
  return updated;
}

/** 所有受影响的表都出现在核对清单中，包括使用「仅所选」时会被移出的未勾选表。任一选择或操作失效时整批拒绝。 */
export function planSyncPolicy(pairs: ComparePair[], excluded: ReadonlySet<string>, checked: ReadonlySet<ComparePair>,
  rule: SyncPolicyRule) {
  if (!orderedSubset(pairs, checked, batchPairLimit).length ||
      [...excluded].some(name => !pairs.some(pair => pair.source === name))) return { issue: 'stale' } as const;
  if (rule.mode !== 'keep' && rule.mode !== 'inherit' && !batchSyncActionScopeSchema.safeParse(rule.actions).success)
    return { issue: 'choose' } as const;
  const nextExcluded = new Set(excluded);
  const next: ComparePair[] = [];
  const changed = new Set<ComparePair>();
  for (const pair of pairs) {
    const picked = checked.has(pair);
    const updated = picked ? changePolicy(pair, rule) : pair;
    if (!updated) return { issue: 'empty', pair } as const;
    if (rule.scope === 'only' || picked && rule.scope !== 'keep') {
      if (!picked || rule.scope === 'exclude') nextExcluded.add(pair.source);
      else nextExcluded.delete(pair.source);
    }
    if (pair !== updated || excluded.has(pair.source) !== nextExcluded.has(pair.source)) changed.add(pair);
    next.push(updated);
  }
  return { pairs: next, excluded: nextExcluded, changed };
}

/** 同步限制不改变比较条件。按原表对对象迁移结果，未选表和已有错误也必须保留。 */
export function retainPolicyResults(results: ReadonlyMap<ComparePair, BatchPairResult>, pairs: ComparePair[], next: ComparePair[]) {
  const retained = new Map<ComparePair, BatchPairResult>();
  pairs.forEach((pair, index) => {
    const result = results.get(pair);
    if (result) retained.set(next[index], result);
  });
  return retained;
}

/** 只汇总已完整核对的差异。这里不判断能否写入，预览必须重新读取两侧数据。 */
export function policyEstimate(pair: ComparePair, included: boolean, actions: readonly BatchSyncAction[], result?: BatchPairResult) {
  const effective = included ? batchSyncActionsForPair(actions, pair.syncActions) : [];
  if (!effective.length || !result || 'error' in result || result.filterScope === 'independent' ||
      pair.filter && result.filterScope !== 'either-side') return { effective };
  return { effective, counts: {
    insert: effective.includes('insert') ? result.counts['source-only'] : 0,
    update: effective.includes('update') ? result.counts.different : 0,
    delete: effective.includes('delete') ? result.counts['target-only'] : 0,
  } };
}

/** 临时选区只可缩小当前同步范围。禁用、换向、失效或没有交集的表不能被悄悄跳过，也不能退回全部表。 */
export function temporarySyncPairs(pairs: ComparePair[], excluded: ReadonlySet<string>, checked: ReadonlySet<ComparePair>,
  actions: readonly BatchSyncAction[]) {
  const selected = orderedSubset(pairs, checked, batchPairLimit);
  return selected.every(pair => !excluded.has(pair.source) && batchSyncActionsForPair(actions, pair.syncActions).length) ? selected : [];
}
