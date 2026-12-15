import type { PostgresStructureSavedColumnPair } from '../shared/dataCompareProfiles';
import { postgresRenameAttributeSchema, postgresStructureRenameDifferences,
  type PostgresStructureColumnPair, type PostgresStructureDifference } from '../shared/postgresStructureCompare';

export function savePostgresStructureColumnPairs(pairs: readonly PostgresStructureColumnPair[], selected: readonly string[]): PostgresStructureSavedColumnPair[] {
  const chosen = new Set(selected);
  return pairs.map(pair => {
    const attributes = postgresRenameAttributeSchema.options.filter(category => chosen.has(JSON.stringify([category, pair.source])));
    return { ...pair, ...(attributes.length ? { attributes } : {}) };
  });
}

/** 恢复属性使用本轮差异及其前置选择，方案从不保存可直接提交的差异编号。 */
export function restorePostgresStructureColumnPairs(differences: readonly PostgresStructureDifference[], saved: PostgresStructureSavedColumnPair[]) {
  const pairs = saved.map(({ source, target }) => ({ source, target }));
  const attributes = postgresStructureRenameDifferences(differences, pairs);
  const requested = new Set(saved.flatMap(pair => pair.attributes?.map(category => JSON.stringify([category, pair.source])) ?? []));
  const available = new Set(attributes.filter(row => !row.blocked && requested.has(row.id)).map(row => row.id));
  const selected = attributes.filter(row => available.has(row.id) && (!row.requiresRenameType || available.has(row.requiresRenameType)))
    .map(row => row.id);
  const blocked = attributes.find(row => requested.has(row.id) && !selected.includes(row.id));
  const missing = saved.find(pair => pair.attributes?.length && ![pair.source, pair.target].every(name =>
    differences.some(row => row.category === 'column' && row.name === name && row.renameAttributes)));
  return { pairs, selected, unavailable: missing?.source ?? blocked?.name };
}
