import type { CompareSide } from '../shared/dataCompareMapping';
import { sqliteNetworkCompareProfileSchema, type SqliteNetworkCompareProfile as Profile } from '../shared/sqliteNetworkCompare';
import { sqliteNetworkCompareProfilesZh as text } from './locales/dataCompareProfiles.zh-CN';

export type ProfileColumns = Record<CompareSide, string[]>;
export type FieldReplacement = { side: CompareSide; column: string; replacement: string };
export type MissingProfileField = {
  side: CompareSide; column: string; pairedWith?: string; key: boolean; filter: boolean; candidates: string[];
};

/** 映射按左右侧保存，筛选按数据库保存。同一列兼作匹配键和多条筛选时只询问一次。 */
export function missingProfileFields(profile: Profile, columns: ProfileColumns): MissingProfileField[] {
  const missing: MissingProfileField[] = [];
  for (const side of ['source', 'target'] as const) {
    const names = new Set(columns[side]);
    const pairs = new Map(profile.mapping.map(pair => [pair[side], pair]));
    const candidates = columns[side].filter(name => !pairs.has(name));
    const rules = side === profile.sqliteSide ? profile.filters?.sqlite?.filters : profile.filters?.network?.rules;
    // 仅停用条件引用的列不阻断原方案。若同列也在映射或启用条件中，改名仍覆盖它的全部引用。
    const filtered = new Set(rules?.filter(rule => rule.enabled !== false).map(rule => rule.column));
    for (const column of new Set([...pairs.keys(), ...filtered])) {
      if (names.has(column)) continue;
      const pair = pairs.get(column);
      missing.push({ side, column, pairedWith: pair?.[side === 'source' ? 'target' : 'source'],
        key: !!pair?.key, filter: filtered.has(column), candidates: pair ? candidates : columns[side] });
    }
  }
  return missing;
}

/** 确认时针对新读取的目录逐项核对，旧列恢复、另有缺列或候选已消失都需要重新选择。 */
export function repairNetworkProfile(profile: Profile, columns: ProfileColumns, changes: FieldReplacement[]): Profile {
  const missing = missingProfileFields(profile, columns);
  const replacements = { source: new Map<string, string>(), target: new Map<string, string>() };
  if (!missing.length || missing.length !== changes.length) throw Error(text.columnsChanged);
  for (const field of missing) {
    const change = changes.find(item => item.side === field.side && item.column === field.column);
    if (!change || !field.candidates.includes(change.replacement)) throw Error(text.columnsChanged);
    replacements[field.side].set(field.column, change.replacement);
  }
  const sqlite = replacements[profile.sqliteSide];
  const network = replacements[profile.sqliteSide === 'source' ? 'target' : 'source'];
  const { mapping, filters } = profile;
  // 只替换列引用，保留原值、规则序号和括号分组，避免把值中出现的旧列名一并改掉。
  const next = sqliteNetworkCompareProfileSchema.safeParse({
    ...profile,
    mapping: mapping.map(({ source, target, key }) => ({
      source: replacements.source.get(source) ?? source, target: replacements.target.get(target) ?? target, key,
    })),
    ...(filters && { filters: {
      ...(filters.sqlite && { sqlite: { ...filters.sqlite, filters: filters.sqlite.filters.map(rule =>
        ({ ...rule, column: sqlite.get(rule.column) ?? rule.column })) } }),
      ...(filters.network && { network: { ...filters.network, rules: filters.network.rules.map(rule =>
        ({ ...rule, column: network.get(rule.column) ?? rule.column })) } }),
    } }),
  });
  if (!next.success) throw Error(text.invalidRepair);
  return next.data;
}
