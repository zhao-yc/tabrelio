import { parse } from 'csv-parse/browser/esm/sync';
import { parsePostgresCatalogName } from '../shared/postgresSql';
import { tablePairIndex, type PairCandidate, type TablePairEntry, type TablePairRules } from './tablePairRules';

export const pairListLimits = { characters: 524_288, records: 10_000 };
export type PairList = { input: string; format: 'tsv' | 'csv' | 'literal'; header: boolean; sameName: boolean };
export const emptyPairList: PairList = { input: '', format: 'tsv', header: false, sameName: false };
type PairListResult = { rows: PairCandidate[]; error?: 'tooLarge' | 'tooMany' | 'badQuotes' | 'badText' };

/** 表格引号和 PostgreSQL 标识符引号是两层语法。只有数据库目录里的原始名称能进入最终表对。 */
function resolveName(value: string, postgres: boolean, lookup: ReturnType<typeof tablePairIndex>) {
  if (!postgres) return lookup(value);
  const relation = parsePostgresCatalogName(value);
  if (relation) return lookup(relation.name, relation.schema);
  // 有点号时只接受 schema.table，表名本身含点号须用完整的双引号形式，不能匹配失败后改查另一个短名。
  const separator = value.indexOf('.');
  if (separator < 0) return lookup(value);
  if (separator === 0 || separator !== value.lastIndexOf('.') || separator === value.length - 1) return;
  return lookup(value.slice(separator + 1), value.slice(0, separator));
}

/** 清单只能引用已读取、可用的目录项。先核对全部记录，再供界面筛选，避免搜索隐藏重复配对。 */
export function planTablePairList(list: PairList, sources: readonly TablePairEntry[], targets: readonly TablePairEntry[],
  rules: Pick<TablePairRules, 'ignoreCase' | 'sourceSchema' | 'targetSchema'>, postgres: boolean, sameScope: boolean,
  targetOwners?: ReadonlyMap<string, string>): PairListResult {
  if (list.input.length > pairListLimits.characters) return { rows: [], error: 'tooLarge' };
  if (/[\0\uD800-\uDFFF]/u.test(list.input)) return { rows: [], error: 'badText' };
  const offset = Number(list.header);
  let records: string[][];
  try {
    // 多读一条识别超限。列数不符时保留该记录的错误，语法错误则不接纳任何前缀。
    records = parse(list.input, { delimiter: list.format === 'csv' ? ',' : '\t', quote: list.format === 'literal' ? false : '"',
      bom: true, skip_empty_lines: true, record_delimiter: ['\r\n', '\n', '\r'], relax_column_count: true,
      to: pairListLimits.records + offset + 1 });
  } catch { return { rows: [], error: 'badQuotes' }; }
  if (records.length > pairListLimits.records + offset) return { rows: [], error: 'tooMany' };
  const left = tablePairIndex(sources, rules.sourceSchema, rules.ignoreCase);
  const right = tablePairIndex(targets, rules.targetSchema, rules.ignoreCase);
  const rows: PairCandidate[] = [];
  const seenSource = new Map<string, PairCandidate>(), seenTarget = new Map<string, PairCandidate>();
  for (let index = offset; index < records.length; index++) {
    const cells = records[index], [source = '', target = ''] = cells;
    const row: PairCandidate = { source, target: list.sameName ? source : target, record: index + 1 };
    rows.push(row);
    if (cells.length !== (list.sameName ? 1 : 2) || !source || !list.sameName && !target) {
      row.issue = list.sameName ? 'invalidSingle' : 'invalidPair';
      continue;
    }
    const a = resolveName(source, postgres, left);
    if (!a) { row.issue = a === null ? 'ambiguousSource' : 'missingSource'; continue; }
    row.source = a.full;
    if (a.unavailable) { row.issue = 'unavailableSource'; continue; }
    // 单列清单与同名规则相同，优先匹配同一 schema；显式两列清单不会自行消解同名歧义。
    const local = list.sameName ? right(a.name, rules.targetSchema || a.schema) : undefined;
    const b = list.sameName ? local === undefined ? right(a.name) : local : resolveName(target, postgres, right);
    if (!b) { row.issue = b === null ? 'ambiguous' : 'missing'; continue; }
    row.target = b.full;
    if (b.unavailable) { row.issue = 'unavailableTarget'; continue; }
    if (sameScope && a.schema === b.schema && a.name === b.name) { row.issue = 'self'; continue; }
    if (targetOwners?.has(b.full) && targetOwners.get(b.full) !== a.full) { row.issue = 'occupied'; continue; }
    const priorSource = seenSource.get(a.full), priorTarget = seenTarget.get(b.full);
    if (priorSource) priorSource.issue = row.issue = 'repeatedSource';
    if (priorTarget && priorTarget.source !== row.source) priorTarget.issue = row.issue = 'duplicate';
    if (!priorSource) seenSource.set(a.full, row);
    if (!priorTarget) seenTarget.set(b.full, row);
  }
  return { rows };
}
