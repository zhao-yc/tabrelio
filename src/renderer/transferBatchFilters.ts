import type { FilterMode, FilterRule } from '../shared/contracts';
import type { DataCompareProfileFamily } from '../shared/dataCompareProfiles';
import { mysqlDataTransferLimits, mysqlDataTransferRowFilterSchema } from '../shared/mysqlDataTransfer';
import { postgresAdvancedTableFilterSchema } from '../shared/postgresTable';
import { sqliteTransferFilterSchema } from '../shared/transferCompareScope';
import type { SqliteTransferFilterDraft } from './components/SqliteTransferFilter';
import { sqliteTableDraft } from './sqliteTableBrowser';
import { transferBatchFiltersZh as text } from './locales/transferBatchFilters.zh-CN';

export type NetworkSourceFilter = { mode: FilterMode; filters: FilterRule[] };
export type SourceFilter = SqliteTransferFilterDraft | NetworkSourceFilter;
export type FilterAction = keyof typeof text.actions;
export type FilterTable<T extends SourceFilter = SourceFilter> = {
  source: string; target: string; policy: string; replacing: boolean; current?: T;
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

/** 停用的条件也保留字段和值。逐表检查实际映射后的条件，缺列时不能丢掉一部分条件扩大传输范围。 */
export function planSourceFilter(family: DataCompareProfileFamily, row: FilterTable, columns: readonly string[],
  action: FilterAction, template: SourceFilter, aliases?: ReadonlyMap<string, string>): FilterPlan {
  if (!columns.length) return { issue: text.noFields };
  if (action === 'clear') return row.current?.filters.length ? { next: undefined } : { issue: text.empty };
  if (action === 'fill' && row.current?.filters.length) return { issue: text.existing };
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

/** MySQL 的字节预算覆盖所有传输来源，必须合计未选中的原条件。 */
export function mysqlSourceFiltersFit(rows: readonly FilterTable<NetworkSourceFilter>[],
  changes: ReadonlyMap<string, NetworkSourceFilter | undefined>): boolean {
  const filters = rows.flatMap(row => {
    const value = changes.has(row.source) ? changes.get(row.source) : row.current;
    return value?.filters.length ? [{ table: row.source, filterMode: value.mode, filters: value.filters }] : [];
  });
  return new TextEncoder().encode(JSON.stringify(filters)).byteLength <= mysqlDataTransferLimits.filterBytes;
}
