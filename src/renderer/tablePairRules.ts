import { postgresRelationName } from '../shared/postgresSql';

export type TablePair = { source: string; target: string };
export type PairCandidate = TablePair & { issue?: 'missing' | 'ambiguous' | 'duplicate' | 'self' | 'occupied' };
export type TablePairRules = {
  sourcePrefix: string; sourceSuffix: string; targetPrefix: string; targetSuffix: string;
  sourceSchema: string; targetSchema: string; ignoreCase: boolean;
};
export const emptyTablePairRules: TablePairRules = {
  sourcePrefix: '', sourceSuffix: '', targetPrefix: '', targetSuffix: '',
  sourceSchema: '', targetSchema: '', ignoreCase: false,
};

type Entry = { full: string; schema: string; name: string };
export function tablePairDirectory(names: readonly string[], postgres: boolean) {
  const entries = [...new Set(names)].map(full => ({
    full, ...(postgres ? postgresRelationName(full) : { schema: '', name: full }),
  }));
  return { entries, schemas: [...new Set(entries.map(item => item.schema))].filter(Boolean).sort() };
}

/** 仅折叠 ASCII 大小写，避免 Unicode 字符大小写转换改变长度，导致截取前后缀时偏移。 */
const fold = (name: string) => name.replace(/[A-Z]/g, char => char.toLowerCase());

/** 只按字面规则查找目录中的真实表名。目标短名仅用于检索或显示缺失项，不能作为待执行的标识符。 */
export function planTablePairs(sources: readonly Entry[], targets: readonly Entry[], sameScope: boolean, rules: TablePairRules,
  targetOwners?: ReadonlyMap<string, string>): PairCandidate[] {
  const normalize = rules.ignoreCase ? fold : (value: string) => value;
  const prefix = normalize(rules.sourcePrefix), suffix = normalize(rules.sourceSuffix);
  const byName = new Map<string, Entry | null>(), qualified = new Map<string, Entry | null>();
  function index(map: Map<string, Entry | null>, key: string, entry: Entry) {
    map.set(key, map.has(key) ? null : entry);
  }
  for (const entry of targets) {
    if (rules.targetSchema && entry.schema !== rules.targetSchema) continue;
    const name = normalize(entry.name);
    index(byName, name, entry);
    index(qualified, JSON.stringify([entry.schema, name]), entry);
  }
  const result: PairCandidate[] = [];
  const owners = new Map<string, PairCandidate>();
  for (const entry of sources) {
    if (rules.sourceSchema && entry.schema !== rules.sourceSchema) continue;
    const name = normalize(entry.name);
    if (name.length < prefix.length + suffix.length || !name.startsWith(prefix) || !name.endsWith(suffix)) continue;
    const middle = entry.name.slice(prefix.length, name.length - suffix.length);
    const expected = rules.targetPrefix + middle + rules.targetSuffix;
    const lookup = normalize(expected);
    // 未指定目标 schema 时先试同一 schema，找不到才接受唯一短名。null 表示有歧义，不能继续回退。
    const local = qualified.get(JSON.stringify([rules.targetSchema || entry.schema, lookup]));
    const target = local === undefined ? byName.get(lookup) : local;
    const candidate: PairCandidate = { source: entry.full, target: target?.full ?? expected };
    if (!target) candidate.issue = target === null ? 'ambiguous' : 'missing';
    else if (sameScope && entry.schema === target.schema && entry.name === target.name) candidate.issue = 'self';
    else if (targetOwners?.has(target.full) && targetOwners.get(target.full) !== entry.full) candidate.issue = 'occupied';
    else {
      const first = owners.get(target.full);
      if (first) first.issue = candidate.issue = 'duplicate';
      else owners.set(target.full, candidate);
    }
    result.push(candidate);
  }
  return result;
}

/** 搜索和翻页只改变显示范围。提交时按目录顺序提取完整表对，拒绝隐藏项越界、已失效的勾选及重复目标。 */
export function selectedTablePairs(rows: readonly PairCandidate[], selected: ReadonlySet<string>, capacity: number): TablePair[] {
  if (!selected.size || selected.size > capacity) return [];
  const pairs = rows.filter(row => selected.has(row.source) && !row.issue).map(({ source, target }) => ({ source, target }));
  if (pairs.length !== selected.size || new Set(pairs.map(pair => pair.source)).size !== pairs.length ||
    new Set(pairs.map(pair => pair.target)).size !== pairs.length) return [];
  return pairs;
}
