import type { ComparePair, CompareScope } from '../shared/dataCompareBatch';
import { compareFilterColumn, networkCompareFilterSchema, sqliteCompareFilterSchema, type DataComparePairFilter, type SqliteCompareFilter } from '../shared/dataComparePairFilter';
import type { DataCompareProfileFamily } from '../shared/dataCompareProfiles';
import { readDataCompareFields } from './dataCompareFields';

export type FilterDirectory = { pair: ComparePair; left: string[]; right: string[] };
export type BatchFilterDraft = {
  mode: 'set' | 'replace' | 'clear'; column: string; targetColumn: string;
  kind: SqliteCompareFilter['value']['kind']; value: string; empty: boolean;
};
type Plan = { next: DataComparePairFilter | undefined } |
  { issue: 'choose' | 'missingLeft' | 'missingRight' | 'claimed' | 'invalid' | 'absent' | 'same' | 'enterValue'; column?: string };

/** 每对只取两侧字段目录，不读取样本行。即使一侧失败，也要等另一侧归还目录后才继续下一对。 */
export async function readFilterDirectory(family: DataCompareProfileFamily, source: CompareScope, target: CompareScope,
  pair: ComparePair): Promise<FilterDirectory> {
  const [left, right] = await Promise.allSettled([
    readDataCompareFields(family, { ...source, table: pair.source }),
    readDataCompareFields(family, { ...target, table: pair.target }),
  ]);
  if (left.status === 'rejected') throw left.reason;
  if (right.status === 'rejected') throw right.reason;
  return { pair, left: left.value, right: right.value };
}

/** 只复制来源条件，异名目标随各自字段映射重新解析。保留二进制和长整数的原始字符串。 */
export function copyBatchFilter(filter: DataComparePairFilter): BatchFilterDraft {
  const { kind, value } = 'value' in filter ? filter.value : { kind: 'text' as const, value: filter.text };
  return { mode: 'set', column: filter.column, targetColumn: '', kind, value, empty: value === '' };
}

/** 只换值时保留每对原有的筛选列及存储类型。设置新条件时优先使用显式右列，再按已有映射和准确同名查找。 */
export function planBatchFilter(family: DataCompareProfileFamily, { pair, left, right }: FilterDirectory, draft: BatchFilterDraft): Plan {
  const previous = pair.filter;
  if (draft.mode === 'clear') return previous ? { next: undefined } : { issue: 'absent' };
  const retained = draft.mode === 'replace' ? previous : undefined;
  if (draft.mode === 'replace' && !retained) return { issue: 'absent' };
  const column = retained?.column ?? draft.column;
  if (!column) return { issue: 'choose' };
  if (!left.includes(column)) return { issue: 'missingLeft', column };
  let targetColumn = retained ? retained.targetColumn : draft.targetColumn || undefined;
  if (!retained && !targetColumn) {
    const mapped = pair.mapping?.find(item => item.source === column);
    // 同名列已配给另一个来源时，要求用户明确指定，避免自动筛到含义不同的列。
    if (!mapped && pair.mapping?.some(item => item.target === column)) return { issue: 'claimed', column };
    if (mapped && mapped.target !== column) targetColumn = mapped.target;
  }
  const target = targetColumn ?? column;
  if (!right.includes(target)) return { issue: 'missingRight', column: target };
  if (!draft.value && !draft.empty) return { issue: 'enterValue' };
  const value = draft.empty ? '' : draft.value;
  const fields = { column, ...(targetColumn ? { targetColumn } : {}) };
  const kind = retained && 'value' in retained ? retained.value.kind : draft.kind;
  const parsed = family === 'sqlite'
    ? sqliteCompareFilterSchema.safeParse({ ...fields, value: { kind, value } })
    : networkCompareFilterSchema.safeParse({ ...fields, text: value });
  if (!parsed.success) return { issue: 'invalid' };
  const next = parsed.data;
  if (previous && previous.column === column && compareFilterColumn(previous, 'target') === target &&
    ('text' in previous ? 'text' in next && previous.text === next.text :
      'value' in next && previous.value.kind === next.value.kind && previous.value.value === next.value.value)) {
    return { issue: 'same' };
  }
  return { next };
}

/** 只接纳本次预览的完整勾选集合。按表对对象身份核对，不能把旧结果套到换向或重新载入后的同名表。 */
export function applyBatchFilters(pairs: ComparePair[], selected: ReadonlyMap<ComparePair, DataComparePairFilter | undefined>) {
  if (!selected.size || [...selected.keys()].some(pair => !pairs.includes(pair))) return pairs;
  return pairs.map(pair => {
    if (!selected.has(pair)) return pair;
    const filter = selected.get(pair);
    if (filter) return { ...pair, filter };
    const next = { ...pair };
    delete next.filter;
    return next;
  });
}
