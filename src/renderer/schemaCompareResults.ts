import { isSchemaPrimaryKeyChange, schemaCompareColumnPairsSchema, schemaCompareDefaultEncoding, schemaCompareLimits, schemaCompareRenameAttributeChoices, schemaCompareTriggerChange, type SchemaCompareCategory, type SchemaCompareColumnPair, type SchemaCompareDifference, type SchemaComparePreview, type SchemaComparePreviewInput, type SchemaCompareRenameSelection, type SchemaCompareResult, type SchemaCompareStatus } from '../shared/schemaCompare';
import { schemaCompareZh as text } from './locales/schemaCompare.zh-CN';
import type { SchemaCompareSavedColumnPair } from '../shared/dataCompareProfiles';
import { matchesStructureDifferenceName } from './structureDifferenceSearch';

export interface SchemaCompareResultsFilter {
  category: 'all' | SchemaCompareCategory;
  status: 'differences' | 'all' | SchemaCompareStatus;
  name: string;
}
export const defaultSchemaCompareResultsFilter: SchemaCompareResultsFilter = { category: 'all', status: 'differences', name: '' };
export type SchemaCompareNameScope = Pick<SchemaCompareResultsFilter, 'name' | 'category'>;

export function matchesSchemaCompareScope(row: SchemaCompareDifference, scope: SchemaCompareNameScope): boolean {
  return (scope.category === 'all' || row.category === scope.category) && matchesStructureDifferenceName(scope.name, row.name);
}
export type SchemaCompareResultsSelection = { snapshotId: string } & (
  | { kind: 'toggle'; id: string; checked: boolean }
  | { kind: 'selectVisible'; ids: readonly string[] }
  | { kind: 'clearVisible'; ids: readonly string[] }
  | { kind: 'clearHidden'; ids: readonly string[] }
);

/** 类别和原始名称共同标识差异；搜索大小写归一不影响选择身份。 */
export function schemaCompareResultsId(row: Pick<SchemaCompareDifference, 'category' | 'name'>): string {
  return JSON.stringify([row.category, row.name]);
}

export const isSchemaCompareSelectable = (row: SchemaCompareDifference, syncTriggers = false) =>
  row.category === 'triggers' ? syncTriggers && !!schemaCompareTriggerChange(row) : row.status !== 'same' && row.status !== 'unknown';

export interface SchemaCompareSelection {
  ids: string[];
  columnPairs?: SchemaCompareColumnPair[];
  renameAttributes?: SchemaCompareRenameSelection[];
  targetDefaultCollation?: string;
  targetColumnCollations?: ReadonlyMap<string, string>;
}
export type SchemaCompareCollationChange = { value: string } & ({ kind: 'default' } | { kind: 'column'; name: string });
export const defaultEncodingSelection = schemaCompareResultsId({ category: 'tableOptions', name: schemaCompareDefaultEncoding });

/** 配对需要独立预览。同一张表的其它结构差异在改名后重新比较。 */
export function changeSchemaCompareColumnPairs(report: SchemaCompareResult, selection: SchemaCompareSelection,
  pairs: SchemaCompareColumnPair[], attributes: SchemaCompareRenameSelection[] = []): SchemaCompareSelection {
  if (!report.canRenameColumns) return selection;
  if (!pairs.length) return selection.columnPairs?.length ? { ids: [] } : selection;
  const parsed = schemaCompareColumnPairsSchema.safeParse(pairs);
  if (!parsed.success || pairs.some(pair => !report.rows.some(row => row.category === 'columns' && row.status === 'added' && row.name === pair.source) ||
      !report.rows.some(row => row.category === 'columns' && row.status === 'removed' && row.name === pair.target))) return selection;
  const renameAttributes = pairs.flatMap(pair => {
    const selected = attributes.find(item => item.name === pair.source)?.attributes;
    const allowed = schemaCompareRenameAttributeChoices(report.renameFacts, pair, selected?.includes('type')).filter(attribute => selected?.includes(attribute));
    return allowed.length ? [{ name: pair.source, attributes: allowed }] : [];
  });
  return { ids: pairs.map(pair => schemaCompareResultsId({ category: 'columns', name: pair.source })),
    columnPairs: selection.columnPairs === pairs ? pairs : parsed.data, ...(renameAttributes.length ? { renameAttributes } : {}) };
}

export function saveSchemaCompareColumnPairs(selection: SchemaCompareSelection): SchemaCompareSavedColumnPair[] {
  return (selection.columnPairs ?? []).map(pair => {
    const attributes = selection.renameAttributes?.find(item => item.name === pair.source)?.attributes;
    return { ...pair, ...(attributes?.length ? { attributes } : {}) };
  });
}

/** 方案中的属性仅是意图。相同属性无需选择，无法同步的差异交给界面提示。 */
export function restoreSchemaCompareColumnPairs(report: SchemaCompareResult, saved: SchemaCompareSavedColumnPair[]) {
  const pairs = saved.map(({ source, target }) => ({ source, target }));
  const attributes = saved.flatMap(({ source, attributes }) => attributes?.length ? [{ name: source, attributes }] : []);
  const selection = changeSchemaCompareColumnPairs(report, { ids: [] }, pairs, attributes);
  const invalid = saved.find(pair => pair.attributes?.some(attribute => {
    const left = report.renameFacts?.source.find(column => column.name === pair.source);
    const right = report.renameFacts?.target.find(column => column.name === pair.target);
    return !left || !right || left[attribute] !== right[attribute] &&
      !selection.renameAttributes?.find(item => item.name === pair.source)?.attributes.includes(attribute);
  }));
  return { selection, unavailable: invalid?.source };
}

/** 替代排序规则必须属于原报告的候选，且绑定当前选中的差异。 */
export function changeSchemaCompareCollation(report: SchemaCompareResult, selection: SchemaCompareSelection, change: SchemaCompareCollationChange): SchemaCompareSelection {
  const { value } = change;
  if (change.kind === 'default') {
    if (!selection.ids.includes(defaultEncodingSelection) || value && !report.defaultCollationChoices?.targets.includes(value)) return selection;
    return { ...selection, targetDefaultCollation: value || undefined };
  }
  const { name } = change, options = report.columnCollationChoices;
  const choice = options?.columns.find(item => item.name === name);
  if (!choice || !selection.ids.includes(schemaCompareResultsId({ category: 'columns', name })) ||
      value && (!options?.targetsByCharset[choice.source.charset]?.includes(value) ||
        choice.source.charset === choice.current.charset && value === choice.current.collation)) return selection;
  const targetColumnCollations = new Map(selection.targetColumnCollations);
  if (value) targetColumnCollations.set(name, value); else targetColumnCollations.delete(name);
  return { ...selection, targetColumnCollations };
}

/** 单表与批量只提交类别、名称和选中的替代规则，SQL 始终由引擎生成。 */
export function schemaComparePreviewInput(report: SchemaCompareResult, selection: SchemaCompareSelection): SchemaComparePreviewInput {
  const ids = new Set(selection.ids);
  const selections = report.rows.flatMap(row => ids.has(schemaCompareResultsId(row)) ? [{ category: row.category, name: row.name }] : []);
  if (selection.columnPairs?.length) return { snapshotId: report.snapshotId, selections, columnPairs: selection.columnPairs,
    ...(selection.renameAttributes ? { renameAttributes: selection.renameAttributes } : {}) };
  const targetColumnCollations = selections.flatMap(({ category, name }) => {
    const collation = category === 'columns' ? selection.targetColumnCollations?.get(name) : undefined;
    return collation ? [{ name, collation }] : [];
  });
  return { snapshotId: report.snapshotId, selections, ...(targetColumnCollations.length ? { targetColumnCollations } : {}),
    ...(selection.targetDefaultCollation && ids.has(defaultEncodingSelection) ? { targetDefaultCollation: selection.targetDefaultCollation } : {}) };
}

/** 单表和批量确认显示相同的逐表风险提示。 */
export function synchronizationWarnings(statements: SchemaComparePreview['statements']): string[] {
  const warnings: string[] = [];
  if (statements.some(item => item.category === 'foreignKeys' && item.destructive && !item.foreignKeyReplacement)) warnings.push(text.syncDropForeignKeyRisk);
  if (statements.some(item => item.foreignKeyReplacement)) warnings.push(text.syncReplaceForeignKeyRisk);
  if (statements.some(item => item.category === 'columns' && item.destructive)) warnings.push(text.syncDropColumnRisk);
  if (statements.some(isSchemaPrimaryKeyChange)) warnings.push(text.syncPrimaryKeyRisk);
  if (statements.some(item => item.indexChange && !isSchemaPrimaryKeyChange(item))) warnings.push(text.syncIndexChangeRisk);
  if (statements.some(item => item.reducesCapacity)) warnings.push(text.syncReduceCapacityRisk);
  if (statements.some(item => item.numericConversion)) warnings.push(text.syncNumericConversionRisk);
  if (statements.some(item => item.columnMembers)) warnings.push(text.syncColumnMembersRisk);
  if (statements.some(item => item.checkChange)) warnings.push(text.syncCheckChangeRisk);
  return warnings;
}

/** 只投影当前报告，不排序或修改输入；名称为普通子串，绝不解释为正则或 SQL。 */
export function projectSchemaCompareResults(report: SchemaCompareResult, filter: SchemaCompareResultsFilter, selectedIds: readonly string[],
  scope?: SchemaCompareNameScope) {
  const name = filter.name.toLowerCase();
  const rows = report.rows.filter(row => (filter.category === 'all' || row.category === filter.category)
    && (filter.status === 'all' || (filter.status === 'differences' ? row.status !== 'same' : row.status === filter.status))
    && row.name.toLowerCase().includes(name)
    && (!scope || matchesSchemaCompareScope(row, scope)));
  const visible = new Set(rows.map(schemaCompareResultsId));
  return { rows, total: report.rows.length, hiddenSelectedIds: [...new Set(selectedIds)].filter(id => !visible.has(id)) };
}

/** 父级核对当前快照后仍按原报告校验意图；迟到事件不能把旧选择集合覆盖回来。 */
export function applySchemaCompareResultsSelection(report: SchemaCompareResult, previous: string[], event: SchemaCompareResultsSelection, syncTriggers = false): string[] {
  if (event.snapshotId !== report.snapshotId) return previous;
  if (event.kind === 'clearHidden') {
    const cleared = new Set(event.ids);
    return previous.filter(id => !cleared.has(id));
  }
  if (event.kind === 'clearVisible') {
    const cleared = new Set(event.ids);
    return previous.filter(id => !cleared.has(id));
  }
  if (event.kind === 'selectVisible') {
    const rows = new Set(report.rows.filter(row => isSchemaCompareSelectable(row, syncTriggers)).map(schemaCompareResultsId));
    const ids = [...new Set(event.ids)].filter(id => rows.has(id));
    const next = [...new Set([...previous, ...ids])];
    return next.length <= schemaCompareLimits.selections ? next : previous;
  }
  const row = report.rows.find(item => schemaCompareResultsId(item) === event.id);
  if (!row || !isSchemaCompareSelectable(row, syncTriggers)) return previous;
  if (event.checked) return previous.includes(event.id) || previous.length >= schemaCompareLimits.selections ? previous : [...previous, event.id];
  return previous.filter(id => id !== event.id);
}
