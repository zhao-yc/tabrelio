import { postgresRelationName } from '../shared/postgresSql';

export type TablePair = { source: string; target: string };
export type PairCandidate = TablePair & {
  record?: number;
  issue?: 'missing' | 'ambiguous' | 'duplicate' | 'self' | 'occupied' | 'missingSource' | 'ambiguousSource' |
    'repeatedSource' | 'invalidPair' | 'invalidSingle' | 'unavailableSource' | 'unavailableTarget';
};
export type TablePairRules = {
  sourcePrefix: string; sourceSuffix: string; targetPrefix: string; targetSuffix: string;
  sourceSchema: string; targetSchema: string; ignoreCase: boolean;
};
export const emptyTablePairRules: TablePairRules = {
  sourcePrefix: '', sourceSuffix: '', targetPrefix: '', targetSuffix: '',
  sourceSchema: '', targetSchema: '', ignoreCase: false,
};

export type TablePairEntry = { full: string; schema: string; name: string; unavailable?: boolean };
/** 先按完整目录消除歧义，再检查配对资格。已用、筛掉的表仍参与短名冲突检查。 */
export function tablePairDirectory(names: readonly string[], postgres: boolean, available?: readonly string[]) {
  const allowed = available && new Set(available);
  const entries = [...new Set(names)].map(full => ({
    full, ...(postgres ? postgresRelationName(full) : { schema: '', name: full }),
    ...(allowed && !allowed.has(full) ? { unavailable: true } : {}),
  }));
  return { entries, schemas: [...new Set(entries.map(item => item.schema))].filter(Boolean).sort() };
}

/** 仅折叠 ASCII 大小写，避免 Unicode 字符大小写转换改变长度，导致截取前后缀时偏移。 */
const foldTableName = (name: string) => name.replace(/[A-Z]/g, char => char.toLowerCase());

/** 同名或折叠后重名的项标记为 null，不能任取一张表。schema 始终精确匹配。 */
export function tablePairIndex(entries: readonly TablePairEntry[], schema: string, ignoreCase: boolean) {
  const normalize = ignoreCase ? foldTableName : (value: string) => value;
  const byName = new Map<string, TablePairEntry | null>(), qualified = new Map<string, TablePairEntry | null>();
  function index(map: Map<string, TablePairEntry | null>, key: string, entry: TablePairEntry) {
    map.set(key, map.has(key) ? null : entry);
  }
  for (const entry of entries) {
    if (schema && entry.schema !== schema) continue;
    const name = normalize(entry.name);
    index(byName, name, entry);
    index(qualified, JSON.stringify([entry.schema, name]), entry);
  }
  return (name: string, owner?: string) => owner === undefined ? byName.get(normalize(name)) :
    qualified.get(JSON.stringify([owner, normalize(name)]));
}

/** 已有表配对与新对象命名共用字面替换。区分未命中与命中后结果为空，后者需按目标库规则报错。 */
export function applyTableNameRule(name: string, rules: Pick<TablePairRules,
  'sourcePrefix' | 'sourceSuffix' | 'targetPrefix' | 'targetSuffix' | 'ignoreCase'>) {
  const normalize = rules.ignoreCase ? foldTableName : (value: string) => value;
  const prefix = normalize(rules.sourcePrefix), suffix = normalize(rules.sourceSuffix), source = normalize(name);
  if (name.length < prefix.length + suffix.length || !source.startsWith(prefix) || !source.endsWith(suffix)) return;
  return rules.targetPrefix + name.slice(prefix.length, name.length - suffix.length) + rules.targetSuffix;
}

/** 只按字面规则查找目录中的真实表名。目标短名仅用于检索或显示缺失项，不能作为待执行的标识符。 */
export function planTablePairs(sources: readonly TablePairEntry[], targets: readonly TablePairEntry[], sameScope: boolean, rules: TablePairRules,
  targetOwners?: ReadonlyMap<string, string>): PairCandidate[] {
  const lookup = tablePairIndex(targets, rules.targetSchema, rules.ignoreCase);
  const result: PairCandidate[] = [];
  const owners = new Map<string, PairCandidate>();
  for (const entry of sources) {
    if (rules.sourceSchema && entry.schema !== rules.sourceSchema) continue;
    const expected = applyTableNameRule(entry.name, rules);
    if (expected === undefined) continue;
    // 未指定目标 schema 时先试同一 schema，找不到才接受唯一短名。null 表示有歧义，不能继续回退。
    const local = lookup(expected, rules.targetSchema || entry.schema);
    const target = local === undefined ? lookup(expected) : local;
    const candidate: PairCandidate = { source: entry.full, target: target?.full ?? expected };
    if (!target) candidate.issue = target === null ? 'ambiguous' : 'missing';
    else if (target.unavailable) candidate.issue = 'unavailableTarget';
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
