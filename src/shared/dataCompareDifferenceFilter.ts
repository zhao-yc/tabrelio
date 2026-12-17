import { z } from 'zod';
import type { SqliteValue } from '../engine/sqlite/protocol';
import type { CellValue } from './contracts';
import { createDataCompareKeyMatcher, dataCompareKeySearchLimit } from './dataCompareValues';

export const dataCompareDifferenceKinds = ['source-only', 'target-only', 'different'] as const;
export const dataCompareValueSearchLimit = 4096;
const column = z.number().int().min(0).max(4095);
const valueScope = { side: z.enum(['either', 'source', 'target']), column: column.optional() };
const valueSearch = z.discriminatedUnion('mode', [
  z.object({ ...valueScope, mode: z.literal('contains'), query: z.string().min(1).max(dataCompareValueSearchLimit) }).strict(),
  z.object({ ...valueScope, mode: z.literal('null') }).strict(),
  z.object({ ...valueScope, mode: z.literal('empty') }).strict(),
]);
export const dataCompareDifferenceFilterSchema = z.object({
  kind: z.enum(['all', ...dataCompareDifferenceKinds]), key: z.string().max(dataCompareKeySearchLimit),
  changedColumn: column.optional(), valueSearch: valueSearch.optional(),
}).strict().refine(filter => filter.changedColumn === undefined || filter.kind === 'different', '变更字段筛选须用于同键差异');
export type DataCompareDifferenceFilter = z.infer<typeof dataCompareDifferenceFilterSchema>;
export type DataCompareValueSearch = z.infer<typeof valueSearch>;
export type DataCompareDifferenceValue = CellValue | SqliteValue;

export interface DataCompareResultRow<Value extends DataCompareDifferenceValue = DataCompareDifferenceValue> {
  kind: typeof dataCompareDifferenceKinds[number];
  key: readonly Value[];
  cells: readonly { column: number; source?: DataCompareDifferenceValue; target?: DataCompareDifferenceValue }[];
}

export function hasDataCompareDifferenceFilter({ kind, key, changedColumn, valueSearch }: DataCompareDifferenceFilter) {
  return kind !== 'all' || !!key.trim() || changedColumn !== undefined || !!valueSearch;
}

/** 用完整差异原值匹配。缺行、SQL NULL、空串和文本 NULL 保持各自的语义。 */
export function createDataCompareDifferenceMatcher<Value extends DataCompareDifferenceValue>(
  filter: DataCompareDifferenceFilter, displayKey: (value: Value) => string,
) {
  const { kind, changedColumn, valueSearch: search } = filter;
  const matchKey = createDataCompareKeyMatcher(filter.key, displayKey);
  const query = search?.mode === 'contains' ? search.query : '';
  const folded = query.toLowerCase();
  const matchValue = (value: DataCompareDifferenceValue | undefined) => {
    if (value === undefined) return false;
    if (search?.mode === 'null') return value === null;
    if (search?.mode === 'empty') return value === '';
    if (value === null) return false;
    if (typeof value === 'object' && value.type === 'binary') return value.base64.includes(query);
    const text = typeof value === 'object' ? value.value : Object.is(value, -0) ? '-0' : String(value);
    return text.toLowerCase().includes(folded);
  };
  return (row: DataCompareResultRow<Value>) => (kind === 'all' || row.kind === kind) && matchKey(row.key) &&
    (changedColumn === undefined || row.kind === 'different' && row.cells.some(cell => cell.column === changedColumn)) &&
    (!search || row.cells.some(cell => (search.column === undefined || cell.column === search.column) &&
      (search.side !== 'target' && matchValue(cell.source) || search.side !== 'source' && matchValue(cell.target))));
}
