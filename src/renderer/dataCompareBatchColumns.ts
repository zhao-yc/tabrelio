import type { ComparePair, CompareScope } from '../shared/dataCompareBatch';
import { dataCompareMappingLimit, dataCompareMappingSchema, type DataCompareMapping } from '../shared/dataCompareMapping';
import type { DataCompareProfileFamily } from '../shared/dataCompareProfiles';
import { readCompareIndexKeys, readDataCompareDirectory } from './dataCompareFields';
import { unmatchedNames } from './dataCompareKeyPlan';
import { batchColumnsZh as text } from './locales/dataCompareBatchColumns.zh-CN';
import { dataCompareMappingZh as fields } from './locales/dataCompareMapping.zh-CN';

type Side = { names: string[]; primary?: string[] };
export type ColumnPair = { pair: ComparePair; left: Side; right: Side };
export type ColumnRead = ColumnPair | { pair: ComparePair; error: string };
export type ColumnRule = { mode: 'keep' | 'exclude'; names: ReadonlySet<string> }
  | { mode: 'copy'; template?: ColumnPair; keepKeys: boolean } | { mode: 'fill' } | { mode: 'reset' };
type Plan = { issue: string } | { next: DataCompareMapping | undefined };

/** 只取字段和主键。SQLite 的字段目录已含主键序号，不再取索引。两侧目录都释放后才继续下一对。 */
export async function readColumnPair(family: DataCompareProfileFamily, source: CompareScope, target: CompareScope,
  pair: ComparePair, current: () => boolean): Promise<ColumnPair | undefined> {
  async function read(scope: CompareScope, table: string) {
    const endpoint = { ...scope, table };
    const directory = await readDataCompareDirectory(family, endpoint);
    if (!current() || directory.primary) return directory;
    const keys = await readCompareIndexKeys(family, endpoint, directory);
    return { ...directory, primary: keys.find(key => key.primary)?.columns ?? [] };
  }
  const [left, right] = await Promise.allSettled([read(source, pair.source), read(target, pair.target)]);
  if (!current()) return;
  if (left.status === 'rejected') throw left.reason;
  if (right.status === 'rejected') throw right.reason;
  return { pair, left: left.value, right: right.value };
}

/** 沿用默认比较的同名主键集合，不猜测唯一索引。宽表先按用户选择缩小投影，再检查映射上限。 */
function defaultFields({ left, right }: ColumnPair): DataCompareMapping | undefined {
  const keys = new Set(left.primary);
  if (!keys.size || keys.size !== left.primary?.length || keys.size !== right.primary?.length ||
    new Set(right.primary).size !== keys.size || !right.primary.every(name => keys.has(name) &&
      left.names.includes(name) && right.names.includes(name))) return;
  return left.names.map(name => ({ source: name, target: name, key: keys.has(name) }));
}

export function currentFields(row: ColumnPair) {
  return row.pair.mapping ?? defaultFields(row);
}

function issueFor(row: ColumnPair, mapping: DataCompareMapping): string | undefined {
  if (mapping.length > dataCompareMappingLimit) return fields.limit(mapping.length, dataCompareMappingLimit);
  if (!mapping.some(field => field.key)) return text.missingKey;
  const left = new Set(row.left.names), right = new Set(row.right.names);
  const a = mapping.filter(field => !left.has(field.source));
  const b = mapping.filter(field => !right.has(field.target));
  if (a.length) return text.missing(a.map(field => field.source));
  if (b.length) return text.missingRight(b.map(field => field.target));
  if (!dataCompareMappingSchema.safeParse(mapping).success) return fields.conflict;
}

export function columnTemplate(row: ColumnRead): row is ColumnPair {
  if ('error' in row) return false;
  const mapping = currentFields(row);
  return !!mapping && !issueFor(row, mapping);
}

/** 排除和保留按左列名称查找原配对，绝不把异名列改回同名列。复用时要么接受完整范例，要么明确沿用本表的全部键。 */
export function planBatchColumns(row: ColumnPair, rule: ColumnRule): Plan {
  const previous = row.pair.mapping;
  const base = currentFields(row);
  let next: DataCompareMapping;
  if (rule.mode === 'reset') {
    if (!previous) return { issue: text.same };
    if (!defaultFields(row)) return { issue: text.missingPrimary };
    if (row.left.names.length !== row.right.names.length || row.left.names.some((name, i) => row.right.names[i] !== name))
      return { issue: text.cannotReset };
    return { next: undefined };
  }
  if (rule.mode === 'copy') {
    if (!rule.template || !columnTemplate(rule.template)) return { issue: text.noTemplate };
    if (row.pair === rule.template.pair) return { issue: text.templateSelf };
    next = currentFields(rule.template)!;
    if (rule.keepKeys) {
      if (!base) return { issue: text.missingPrimary };
      const keys = base.filter(item => item.key), data = next.filter(item => !item.key);
      if (keys.some(key => data.some(field => field.source === key.source || field.target === key.target)))
        return { issue: text.conflict };
      next = [...keys, ...data];
    }
  } else if (rule.mode === 'fill') {
    if (!previous) return { issue: text.same };
    const names = unmatchedNames(row.left.names, row.right.names, previous);
    next = [...previous, ...names.map(name => ({ source: name, target: name, key: false }))];
  } else {
    if (!base) return { issue: text.missingPrimary };
    if (!rule.names.size) return { issue: text.noColumns };
    if (rule.mode === 'exclude') {
      const key = base.find(item => item.key && rule.names.has(item.source));
      if (key) return { issue: text.key(key.source) };
      next = base.filter(item => !rule.names.has(item.source));
      if (base.length === next.length) return { issue: text.noMatch };
    } else {
      const mapped = new Set(base.map(item => item.source));
      const absent = [...rule.names].filter(name => !mapped.has(name));
      if (absent.length) return { issue: text.missing(absent) };
      next = base.filter(item => item.key || rule.names.has(item.source));
    }
  }
  const issue = issueFor(row, next);
  if (issue) return { issue };
  if (previous && previous.length === next.length && previous.every((field, i) =>
    field.source === next[i].source && field.target === next[i].target && field.key === next[i].key)) return { issue: text.same };
  return { next: next.map(item => ({ ...item })) };
}

/** 提交时按打开顺序和表对身份重算。清单、范例或勾选失效时，整批均不应用。 */
export function applyBatchColumns(pairs: ComparePair[], rows: ColumnRead[], rule: ColumnRule, checked: ReadonlySet<ComparePair>) {
  if (!checked.size || pairs.length !== rows.length || pairs.some((pair, i) => rows[i].pair !== pair) ||
    rule.mode === 'copy' && (!rule.template || !rows.includes(rule.template))) return pairs;
  const changes = new Map<ComparePair, ComparePair>();
  for (const row of rows) {
    if (!checked.has(row.pair) || 'error' in row) continue;
    const plan = planBatchColumns(row, rule);
    if ('issue' in plan) return pairs;
    const updated = { ...row.pair };
    if (plan.next) updated.mapping = plan.next;
    else delete updated.mapping;
    changes.set(row.pair, updated);
  }
  return changes.size === checked.size ? pairs.map(pair => changes.get(pair) ?? pair) : pairs;
}
