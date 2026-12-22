import { dataCompareMappingLimit, dataCompareMappingSchema, type DataCompareMapping } from '../shared/dataCompareMapping';
import type { CompareIndexKey } from './dataCompareFields';

export function unmatchedNames(source: string[], target: string[], mapping: DataCompareMapping) {
  const available = new Set(target);
  for (const pair of mapping) { available.delete(pair.source); available.delete(pair.target); }
  return source.filter(name => available.has(name));
}

type Plan = { mapping: DataCompareMapping; ordered: boolean } |
  { issue: 'choose' | 'length' | 'conflict' | 'missing' | 'stale' } | { issue: 'limit'; count: number };

/** 既有字段对不可改绑。单侧选键时只补精确同名列；两侧都选时先保留显式和同名配对，再按索引顺序建议剩余列。 */
export function compareKeyPlan(source: string[], target: string[], mapping: DataCompareMapping,
  left: CompareIndexKey | undefined, right: CompareIndexKey | undefined, includeNames: boolean): Plan {
  if (!left && !right) return { issue: 'choose' };
  if (left && right && left.columns.length !== right.columns.length) return { issue: 'length' };
  const bySource = new Map(mapping.map(pair => [pair.source, pair.target]));
  const byTarget = new Map(mapping.map(pair => [pair.target, pair.source]));
  const selected = new Map<string, string>();
  let ordered = false;
  if (left && right) {
    const free = new Set(left.columns);
    for (const name of right.columns) {
      const original = byTarget.get(name);
      if (original === undefined) continue;
      if (!free.delete(original)) return { issue: 'conflict' };
      selected.set(name, original);
    }
    if ([...free].some(name => bySource.has(name))) return { issue: 'conflict' };
    for (const name of right.columns) {
      if (!selected.has(name) && free.delete(name)) selected.set(name, name);
    }
    const remaining = [...free];
    ordered = !!remaining.length;
    for (const name of right.columns) if (!selected.has(name)) selected.set(name, remaining.shift()!);
  }
  const keys = right ? right.columns.map(name => ({
    source: selected.get(name) ?? byTarget.get(name) ?? name, target: name, key: true,
  })) : left!.columns.map(name => ({ source: name, target: bySource.get(name) ?? name, key: true }));
  if (keys.some(pair => bySource.has(pair.source) && bySource.get(pair.source) !== pair.target ||
    byTarget.has(pair.target) && byTarget.get(pair.target) !== pair.source)) return { issue: 'conflict' };
  const a = new Set(source), b = new Set(target);
  if (mapping.some(pair => !a.has(pair.source) || !b.has(pair.target))) return { issue: 'stale' };
  if (keys.some(pair => !a.has(pair.source) || !b.has(pair.target))) return { issue: 'missing' };

  // 联合键以目标索引顺序排在前面，其余手工字段保持原次序。未选中的旧键保留为普通比较字段。
  const keyed = new Set(keys.map(pair => pair.source));
  const next = [...keys, ...mapping.filter(pair => !keyed.has(pair.source)).map(pair => ({ ...pair, key: false }))];
  if (includeNames) {
    for (const name of unmatchedNames(source, target, next)) next.push({ source: name, target: name, key: false });
  }
  if (next.length > dataCompareMappingLimit) return { issue: 'limit', count: next.length };
  if (!dataCompareMappingSchema.safeParse(next).success) return { issue: 'stale' };
  return { mapping: next, ordered };
}
