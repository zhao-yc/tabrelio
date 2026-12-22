import type { FilterMode, FilterRule } from '../shared/contracts';
import type { DataCompareProfileFamily } from '../shared/dataCompareProfiles';
import { mysqlDataTransferLimits, mysqlDataTransferRowFilterSchema } from '../shared/mysqlDataTransfer';
import { postgresAdvancedTableFilterSchema } from '../shared/postgresTable';
import { foldSqliteCompletionName as fold } from '../shared/sqliteCompletion';
import { sqliteTransferFilterSchema } from '../shared/transferCompareScope';
import type { SqliteTransferFilterDraft } from './components/SqliteTransferFilter';
import { sqliteTableDraft } from './sqliteTableBrowser';
import { transferBatchFiltersZh as text, transferBatchRangesZh as range } from './locales/transferBatchFilters.zh-CN';

export type NetworkSourceFilter = { mode: FilterMode; filters: FilterRule[] };
export type SourceFilter = SqliteTransferFilterDraft | NetworkSourceFilter;
export type FilterAction = keyof typeof text.actions;
export type RangeAction = keyof typeof range.actions;
export type FilterTable<T extends SourceFilter = SourceFilter> = {
  source: string; target: string; policy: string; replacing: boolean; current?: T;
  scope?: 'filtered' | 'all' | 'required'; origin?: T; editing?: boolean;
  mapping?: { source: string; target: string | null }[]; converted?: string[];
};
export type FilterPlan = { issue: string } | { next: SourceFilter | undefined };

export function isSqliteFilter(value: SourceFilter): value is SqliteTransferFilterDraft {
  return value.mode === 'and' || value.mode === 'or';
}

/** 编辑器行号只用于界面。复制时拆开列表值和各行身份，避免两张表共享可编辑的筛选草稿。 */
export function cloneSourceFilter<T extends SourceFilter>(value: T, id: () => string): T {
  const copy = structuredClone(value);
  if (isSqliteFilter(copy)) for (const rule of copy.filters) rule.id = id();
  return copy;
}

function fingerprint(value: SourceFilter) {
  return JSON.stringify([value.mode, value.filters.map(rule => [rule.column, rule.operator, rule.enabled !== false,
    rule.value, rule.values, 'kind' in rule && [rule.kind, rule.secondValue, rule.selectedValues]])]);
}

export function planSourceFilter(family: DataCompareProfileFamily, row: FilterTable, columns: readonly string[],
  action: FilterAction, template: SourceFilter, aliases?: ReadonlyMap<string, string>): FilterPlan {
  if (!columns.length) return { issue: text.noFields };
  if (action === 'clear') return row.current?.filters.length ? { next: undefined } : { issue: text.empty };
  if (action === 'fill' && row.current?.filters.length) return { issue: text.existing };
  return mapTemplate(family, row, columns, template, aliases);
}

/** 停用的条件也保留字段和值。逐表检查实际映射后的条件，不能因缺列而丢掉部分条件扩大范围。 */
function mapTemplate(family: DataCompareProfileFamily, row: FilterTable, columns: readonly string[],
  template: SourceFilter, aliases?: ReadonlyMap<string, string>): FilterPlan {
  if (!template.filters.some(rule => rule.enabled !== false)) return { issue: text.enable };
  const fields = new Set(columns), assigned = new Map<string, string>();
  const next = structuredClone(template);
  for (const rule of next.filters) {
    const name = aliases?.get(rule.column) ?? rule.column;
    if (!fields.has(name)) return { issue: text.missing(name) };
    if (assigned.has(name) && assigned.get(name) !== rule.column) return { issue: text.collapsed };
    assigned.set(name, rule.column);
    rule.column = name;
  }
  if (isSqliteFilter(next)) {
    if (family !== 'sqlite') return { issue: text.invalid };
    try {
      const { mode, filters } = sqliteTableDraft({ connectionId: 'transfer', database: 'main', table: row.source }, 1, next.mode, next.filters, []);
      if (!sqliteTransferFilterSchema.safeParse({ mode, filters }).success) return { issue: text.invalid };
    } catch { return { issue: text.invalid }; }
  } else if (family === 'mysql') {
    if (!mysqlDataTransferRowFilterSchema.safeParse({ table: row.source, filters: next.filters, filterMode: next.mode }).success)
      return { issue: text.invalid };
  } else if (family !== 'postgresql' || !postgresAdvancedTableFilterSchema.safeParse({ rules: next.filters, mode: next.mode }).success)
    return { issue: text.invalid };
  if (row.current && fingerprint(row.current) === fingerprint(next)) return { issue: text.same };
  return { next };
}

/** 有显式字段清单时，已跳过或一对多的字段不能退回同名目标。只有用户逐列改配才可解除歧义。 */
export function targetColumnsForSource(family: DataCompareProfileFamily, row: FilterTable,
  columns: readonly string[], manual?: ReadonlyMap<string, string>) {
  const normalize = family === 'sqlite' ? fold : (name: string) => name;
  const targets = new Map(columns.map(name => [normalize(name), name]));
  const mapped = new Map<string, string>();
  for (const pair of row.mapping ?? []) {
    const from = normalize(pair.source);
    mapped.set(from, mapped.has(from) ? '' : pair.target ?? '');
  }
  const result = new Map<string, string>();
  for (const { column } of row.origin?.filters ?? []) {
    const name = row.mapping ? mapped.get(normalize(column)) : column;
    result.set(column, manual?.get(column) ?? (name ? targets.get(normalize(name)) : undefined) ?? '');
  }
  return result;
}

/** 仅显式整表动作可以产生无条件删除。缺少来源筛选、没有目标目录或条件无效均不得退化为整表。 */
export function planTargetRange(family: DataCompareProfileFamily, row: FilterTable, columns: readonly string[],
  action: RangeAction, template: SourceFilter, aliases?: ReadonlyMap<string, string>): FilterPlan {
  if (!row.replacing || !row.scope) return { issue: range.notReplacing };
  if (!row.target) return { issue: range.noTarget };
  if (!columns.length) return { issue: range.noFields };
  if (action === 'whole') return row.scope === 'all' ? { issue: range.whole } : { next: undefined };
  if (action === 'fill' && row.current?.filters.length) return { issue: range.existing };
  if (action === 'source') {
    if (row.editing) return { issue: range.editing };
    if (!row.origin?.filters.some(rule => rule.enabled !== false)) return { issue: range.noOrigin };
    // 外键重映射会改变实际写入值，不能仅改列名就把旧键作为删除条件。
    if (row.origin.filters.some(rule => row.converted?.some(name => fold(name) === fold(rule.column)))) return { issue: range.converted };
    const mapping = targetColumnsForSource(family, row, columns, aliases);
    for (const [from, to] of mapping) if (!to) return { issue: range.unmapped(from) };
    return mapTemplate(family, row, columns, row.origin, mapping);
  }
  return mapTemplate(family, row, columns, template, aliases);
}

/** MySQL 的来源与目标条件分别按来源表名保存，各自的字节预算须合计未选中的原条件。 */
export function mysqlSourceFiltersFit(rows: readonly Pick<FilterTable<NetworkSourceFilter>, 'source' | 'current'>[],
  changes: ReadonlyMap<string, NetworkSourceFilter | undefined>): boolean {
  const filters = rows.flatMap(row => {
    const value = changes.has(row.source) ? changes.get(row.source) : row.current;
    return value?.filters.length ? [{ table: row.source, filterMode: value.mode, filters: value.filters }] : [];
  });
  return new TextEncoder().encode(JSON.stringify(filters)).byteLength <= mysqlDataTransferLimits.filterBytes;
}
