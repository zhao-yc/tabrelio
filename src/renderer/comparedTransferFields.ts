import { dataCompareMappingLimit, dataCompareMappingSchema, type DataCompareMapping } from '../shared/dataCompareMapping';
import type { CompareIndexKey } from './dataCompareFields';
import type { ComparePair } from '../shared/dataCompareBatch';
import type { KeyReadResult, KeyReviewRow } from './comparedTransferReview';
import { resolveComparedTransferKey } from './comparedTableTransfer';
import { transferFieldsZh as text } from './locales/dataCompareBatch.zh-CN';

export type FieldBindings = ReadonlyMap<string, string>;
export type TransferProjection = { mapping: DataCompareMapping } | { issue: string };
export type FieldOverride = { chosen: CompareIndexKey; fields: DataCompareMapping };

/** 键为目标列，值为来源列。自动配对只能领取未被手工占用的同名字段，不能移动已有配对。 */
export function addMatchingFields(row: KeyReviewRow, bindings: FieldBindings, targets = row.targetNames): FieldBindings {
  const next = new Map(bindings);
  const sources = new Set(row.sourceNames);
  for (const name of next.values()) sources.delete(name);
  for (const name of targets) if (sources.has(name) && !next.has(name)) next.set(name, name);
  return next;
}

export function startingFields(row: KeyReviewRow, key?: CompareIndexKey): FieldBindings {
  if (row.fields) return fieldBindings(row.fields);
  const initial = row.pair.mapping;
  return addMatchingFields(row, fieldBindings(initial ?? []), initial ? key?.columns ?? [] : row.targetNames);
}

export function fieldBindings(fields: DataCompareMapping): FieldBindings {
  return new Map(fields.map(item => [item.target, item.source]));
}

/** 目标目录决定完整键及列序。手工清空的列不得在生成草稿时自动补回。 */
export function transferProjection(row: KeyReviewRow, key: CompareIndexKey, bindings: FieldBindings): TransferProjection {
  if (!row.keys.includes(key) || !key.columns.length) return { issue: text.unavailable };
  const required = new Set(key.columns);
  const missing = key.columns.filter(name => !bindings.has(name));
  if (missing.length) return { issue: text.required(missing) };
  if (bindings.size > dataCompareMappingLimit) return { issue: text.limit(bindings.size, dataCompareMappingLimit) };
  const sources = new Set(row.sourceNames), targets = new Set(row.targetNames);
  const names = [...key.columns, ...Array.from(bindings.keys()).filter(name => !required.has(name))];
  const mapping = names.map(target => ({ source: bindings.get(target)!, target, key: required.has(target) }));
  if (mapping.some(pair => !targets.has(pair.target) || !sources.has(pair.source))) return { issue: text.unavailable };
  if (new Set(bindings.values()).size !== bindings.size) return { issue: text.duplicate };
  if (!dataCompareMappingSchema.safeParse(mapping).success) return { issue: text.unavailable };
  return { mapping };
}

/** 已应用的配对也要按本表目录复核。不能靠 Map 去重后只接纳其中一部分字段。 */
export function checkedTransferFields(row: KeyReviewRow, key: CompareIndexKey, fields: DataCompareMapping) {
  if (!dataCompareMappingSchema.safeParse(fields).success) throw Error(text.unavailable);
  const plan = transferProjection(row, key, fieldBindings(fields));
  if ('issue' in plan) throw Error(plan.issue);
  if (fields.some(field => key.columns.includes(field.target) !== field.key)) throw Error(text.unavailable);
  return plan.mapping;
}

/** 复用要求全部来源、目标字段同名存在。目标索引按本表的完整列集领取，不复制范例的索引名称、筛选或写入方式。 */
export function copyTransferFields(fields: DataCompareMapping, row: KeyReviewRow): FieldOverride {
  const missingSource = fields.filter(field => !row.sourceNames.includes(field.source)).map(field => field.source);
  const missingTarget = fields.filter(field => !row.targetNames.includes(field.target)).map(field => field.target);
  if (missingSource.length || missingTarget.length) throw Error(text.missing(missingSource, missingTarget));
  const { key } = resolveComparedTransferKey({ ...row.pair, mapping: fields }, [], row.keys);
  return { chosen: key, fields: checkedTransferFields(row, key, fields) };
}

/** 用当前窗口中的表对对象重新领取勾选范围，任一表失效时整次修改都不生效。 */
export function transferFieldCopies(rows: KeyReadResult[], excluded: ReadonlySet<ComparePair>, template: KeyReviewRow,
  checked: ReadonlySet<KeyReviewRow>) {
  const fields = template.fields ?? template.pair.mapping;
  if (!rows.includes(template) || excluded.has(template.pair) || !fields || !checked.size || checked.has(template)) throw Error(text.unavailable);
  const next = new Map<KeyReviewRow, FieldOverride>();
  for (const row of checked) {
    if (!rows.includes(row) || excluded.has(row.pair)) throw Error(text.unavailable);
    next.set(row, copyTransferFields(fields, row));
  }
  return rows.map(row => 'error' in row || !next.has(row) ? row : { ...row, ...next.get(row) });
}
