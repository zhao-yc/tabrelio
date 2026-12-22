import { describe, expect, it } from 'vitest';
import { dataCompareBatchConfigurationSchema, type ComparePair } from '../../src/shared/dataCompareBatch';
import { batchSyncActions, batchSyncActionsForPair, type BatchSyncAction } from '../../src/shared/dataCompareBatchSync';
import { initialSyncRule, planSyncPolicy, policyEstimate, retainPolicyResults, temporarySyncPairs,
  type SyncPolicyRule } from '../../src/renderer/dataCompareBatchPolicy';
import type { BatchPairResult } from '../../src/renderer/dataCompareBatchSubset';

const a: ComparePair = { source: 'a', target: '甲', syncActions: ['update'], filter: { column: '地区', text: '北' } };
const b: ComparePair = { source: 'b', target: '乙', mapping: [{ source: 'id', target: '编号', key: true }] };
const c: ComparePair = { source: 'c', target: '丙', syncActions: ['delete'] };
const pairs = [a, b, c];
const excluded = new Set(['a']);
const checked = new Set([b, a]);
const complete = { equal: 2, counts: { 'source-only': 3, different: 5, 'target-only': 7 }, filterScope: 'either-side' as const };
const base: BatchSyncAction[] = ['insert', 'update'];
const plan = (patch: Partial<SyncPolicyRule>) => planSyncPolicy(pairs, excluded, checked, { ...initialSyncRule, ...patch });

describe('为勾选表对批量调整同步范围和操作', () => {
  it('临时勾选和同步范围独立，可追加、移出、只保留或保持原范围，未勾选表的限制不变', () => {
    for (const [scope, names, changed] of [
      ['keep', ['a'], []], ['include', [], [a]], ['exclude', ['a', 'b'], [b]], ['only', ['c'], [a, c]],
    ] as const) {
      const result = plan({ scope });
      if ('issue' in result) throw Error(result.issue);
      expect(result.excluded).toEqual(new Set(names));
      expect(result.changed).toEqual(new Set(changed));
      expect(result.pairs).toEqual(pairs);
      expect(result.pairs[2]).toBe(c);
    }
    expect(excluded).toEqual(new Set(['a']));
  });

  it('操作按语义求并集、差集或替换，恢复沿用批次时移除字段', () => {
    for (const [mode, actions, left, right] of [
      ['allow', ['delete'], ['update', 'delete'], undefined],
      ['forbid', ['insert'], ['update'], ['update', 'delete']],
      ['replace', ['delete', 'insert'], ['insert', 'delete'], ['insert', 'delete']],
      ['inherit', [], undefined, undefined],
    ] as const) {
      const result = plan({ mode, actions: [...actions] });
      if ('issue' in result) throw Error(result.issue);
      expect(result.pairs[0].syncActions).toEqual(left);
      expect(result.pairs[1].syncActions).toEqual(right);
      expect(result.pairs[0].filter).toBe(a.filter);
      expect(result.pairs[1].mapping).toBe(b.mapping);
      if (mode === 'inherit') expect(result.pairs[0]).not.toHaveProperty('syncActions');
      if (mode === 'allow') expect(result.pairs[1]).toBe(b);
      expect(result.excluded).toEqual(excluded);
    }
  });

  it('完整拒绝空操作、重复动作或过期选择，禁止最后一种操作时不能回退为沿用批次', () => {
    for (const actions of [[], ['update', 'update'], ['unknown']] as BatchSyncAction[][])
      expect(plan({ mode: 'replace', actions })).toEqual({ issue: 'choose' });
    expect(plan({ scope: 'only', mode: 'forbid', actions: ['update'] })).toEqual({ issue: 'empty', pair: a });
    for (const items of [[], [a, { ...b }]]) expect(planSyncPolicy(pairs, excluded, new Set(items), initialSyncRule)).toEqual({ issue: 'stale' });
    expect(planSyncPolicy(pairs, new Set(['已移除']), checked, initialSyncRule)).toEqual({ issue: 'stale' });
    expect(a.syncActions).toEqual(['update']);
    expect(b.syncActions).toBeUndefined();
  });

  it('方案只保存表级限制，重新载入不能打开批次删除，比较结果跟随新对象', () => {
    const result = plan({ scope: 'only', mode: 'allow', actions: ['delete'] });
    if ('issue' in result) throw Error(result.issue);
    const saved = dataCompareBatchConfigurationSchema.parse({ family: 'mysql', pairs: result.pairs, excludedSyncSources: [...result.excluded],
      source: { connectionId: 'left', database: 'db' }, target: { connectionId: 'right', database: 'db' } });
    expect(saved.excludedSyncSources).toEqual(['c']);
    expect(saved.pairs[0].syncActions).toEqual(['update', 'delete']);
    expect(batchSyncActionsForPair(base, saved.pairs[0].syncActions)).toEqual(['update']);
    const failed = { error: '读取失败' };
    const prior = new Map<ComparePair, BatchPairResult>([[a, complete], [c, failed]]);
    const retained = retainPolicyResults(prior, pairs, result.pairs);
    expect(retained.has(a)).toBe(false);
    expect(retained.get(result.pairs[0])).toBe(complete);
    expect(retained.get(c)).toBe(failed);
    expect(retained.size).toBe(2);
    expect(prior.get(a)).toBe(complete);
  });

  it('只估算已完整比较且本批次采用的操作，未知和独立筛选均不能显示为零差异', () => {
    expect(policyEstimate(a, true, batchSyncActions, complete).counts).toEqual({ insert: 0, update: 5, delete: 0 });
    expect(policyEstimate(b, true, base, complete).counts).toEqual({ insert: 3, update: 5, delete: 0 });
    expect(policyEstimate(c, true, batchSyncActions, complete).counts).toEqual({ insert: 0, update: 0, delete: 7 });
    expect(policyEstimate(c, true, base, complete).effective).toEqual([]);
    expect(policyEstimate(b, false, base, complete).counts).toBeUndefined();
    for (const result of [undefined, { error: '失败' }, { ...complete, filterScope: undefined }, { ...complete, filterScope: 'independent' as const }])
      expect(policyEstimate(a, true, base, result).counts).toBeUndefined();
  });

  it('临时预览按原清单顺序，不能扩大范围、丢弃失效表或覆盖表级限制', () => {
    expect(temporarySyncPairs(pairs, new Set(), checked, base)).toEqual([a, b]);
    expect(temporarySyncPairs(pairs, excluded, checked, base)).toEqual([]);
    for (const selection of [[], [a, { ...b }], [a, c]])
      expect(temporarySyncPairs(pairs, new Set(), new Set(selection), base)).toEqual([]);
    expect(temporarySyncPairs(pairs, new Set(), new Set([c, b]), batchSyncActions)).toEqual([b, c]);
  });
});
