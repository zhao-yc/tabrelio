import { z } from 'zod';
import type { CompareSide } from './dataCompareMapping';
import { postgresQuickTableFilterSchema } from './postgresTable';
import { sqliteTableFilterSchema } from './sqliteTableBrowse';

export const networkCompareRequestFilterSchema = postgresQuickTableFilterSchema.extend({
  targetColumn: postgresQuickTableFilterSchema.shape.column.optional(),
}).strict().refine(filter => !filter.targetColumn || filter.text.length > 0, '指定右侧筛选列后请填写筛选文本');
export const networkCompareFilterSchema = networkCompareRequestFilterSchema.refine(value => value.text.length > 0, '请填写筛选文本');
export const sqliteCompareFilterSchema = z.object({ column: sqliteTableFilterSchema.shape.column,
  targetColumn: sqliteTableFilterSchema.shape.column.optional(),
  value: sqliteTableFilterSchema.shape.value.unwrap() }).strict();

export type NetworkCompareFilter = z.infer<typeof networkCompareFilterSchema>;
export type SqliteCompareFilter = z.infer<typeof sqliteCompareFilterSchema>;
export type DataComparePairFilter = NetworkCompareFilter | SqliteCompareFilter;

export function compareFilterColumn(filter: Pick<DataComparePairFilter, 'column' | 'targetColumn'>, side: CompareSide) {
  return side === 'target' ? filter.targetColumn ?? filter.column : filter.column;
}

/** 只有显式异名条件需要交换列。已有同名筛选的表示保持兼容。 */
export function reverseCompareFilter<Filter extends DataComparePairFilter>(filter: Filter): Filter {
  return filter.targetColumn ? { ...filter, column: filter.targetColumn, targetColumn: filter.column } : filter;
}

/** 和单表比较使用同一条带存储类型的精确条件。 */
export function sqliteCompareCondition(filter?: SqliteCompareFilter) {
  return { mode: 'and' as const,
    filters: filter ? [{ column: filter.column, value: filter.value, operator: 'eq' as const }] : [],
    ...(filter?.targetColumn ? { targetFilterColumns: [filter.targetColumn] } : {}) };
}
