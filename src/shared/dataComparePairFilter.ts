import { z } from 'zod';
import { postgresQuickTableFilterSchema } from './postgresTable';
import { sqliteTableFilterSchema } from './sqliteTableBrowse';

export const networkCompareFilterSchema = postgresQuickTableFilterSchema.refine(value => value.text.length > 0, '请填写筛选文本');
export const sqliteCompareFilterSchema = z.object({ column: sqliteTableFilterSchema.shape.column,
  value: sqliteTableFilterSchema.shape.value.unwrap() }).strict();

export type NetworkCompareFilter = z.infer<typeof networkCompareFilterSchema>;
export type SqliteCompareFilter = z.infer<typeof sqliteCompareFilterSchema>;
export type DataComparePairFilter = NetworkCompareFilter | SqliteCompareFilter;

/** 和单表比较使用同一条带存储类型的精确条件。 */
export function sqliteCompareCondition(filter?: SqliteCompareFilter) {
  return { mode: 'and' as const, filters: filter ? [{ ...filter, operator: 'eq' as const }] : [] };
}
