import { z } from 'zod';
import type { SqliteValue } from '../engine/sqlite/protocol';
import type { CellValue } from './contracts';
import { createDataCompareKeyMatcher, dataCompareKeySearchLimit } from './dataCompareValues';

export const dataCompareDifferenceKinds = ['source-only', 'target-only', 'different'] as const;
export const dataCompareValueSearchLimit = 4096;
const column = z.number().int().min(0).max(4095);
export const dataCompareValueConditionSchema = z.object({
  side: z.enum(['either', 'source', 'target']), mode: z.enum(['contains', 'null', 'empty']),
  query: z.string().min(1).max(dataCompareValueSearchLimit).optional(),
}).strict().refine(({ mode, query }) => (mode === 'contains') === (query !== undefined), '仅包含值模式需要查找文本');
const valueSearch = dataCompareValueConditionSchema.safeExtend({ column: column.optional() });
export const dataCompareDifferenceFilterSchema = z.object({
  kind: z.enum(['all', ...dataCompareDifferenceKinds]), key: z.string().max(dataCompareKeySearchLimit),
  changedColumn: column.optional(), valueSearch: valueSearch.optional(),
}).strict().refine(filter => filter.changedColumn === undefined || filter.kind === 'different', '变更字段筛选须用于同键差异');
export type DataCompareDifferenceFilter = z.infer<typeof dataCompareDifferenceFilterSchema>;
export type DataCompareValueCondition = z.infer<typeof dataCompareValueConditionSchema>;
export type DataCompareDifferenceValue = CellValue | SqliteValue;
export interface DataCompareCellValues { source?: DataCompareDifferenceValue; target?: DataCompareDifferenceValue; }

export interface DataCompareResultRow<Value extends DataCompareDifferenceValue = DataCompareDifferenceValue> {
  kind: typeof dataCompareDifferenceKinds[number];
  key: readonly Value[];
  cells: readonly (DataCompareCellValues & { column: number })[];
}

export function hasDataCompareDifferenceFilter({ kind, key, changedColumn, valueSearch }: DataCompareDifferenceFilter) {
  return kind !== 'all' || !!key.trim() || changedColumn !== undefined || !!valueSearch;
}

/** 用完整差异原值匹配。缺行、SQL NULL、空串和文本 NULL 保持各自的语义。 */
export function createDataCompareCellValueMatcher(search: DataCompareValueCondition) {
  const query = search.query ?? '';
  const folded = query.toLowerCase();
  const matchValue = (value: DataCompareDifferenceValue | undefined) => {
    if (value === undefined) return false;
    if (search.mode === 'null') return value === null;
    if (search.mode === 'empty') return value === '';
    if (value === null) return false;
    if (typeof value === 'object' && value.type === 'binary') return value.base64.includes(query);
    const text = typeof value === 'object' ? value.value : Object.is(value, -0) ? '-0' : String(value);
    return text.toLowerCase().includes(folded);
  };
  return (cell: DataCompareCellValues) =>
    (search.side !== 'target' && matchValue(cell.source)) || (search.side !== 'source' && matchValue(cell.target));
}

export function createDataCompareDifferenceMatcher<Value extends DataCompareDifferenceValue>(
  filter: DataCompareDifferenceFilter, displayKey: (value: Value) => string,
) {
  const { kind, changedColumn, valueSearch: search } = filter;
  const matchKey = createDataCompareKeyMatcher(filter.key, displayKey);
  const matchCell = search && createDataCompareCellValueMatcher(search);
  return (row: DataCompareResultRow<Value>) => (kind === 'all' || row.kind === kind) && matchKey(row.key) &&
    (changedColumn === undefined || row.kind === 'different' && row.cells.some(cell => cell.column === changedColumn)) &&
    (!matchCell || row.cells.some(cell => (search?.column === undefined || cell.column === search.column) && matchCell(cell)));
}
