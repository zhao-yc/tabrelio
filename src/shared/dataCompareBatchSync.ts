import { z } from 'zod';
import type { DataCompareMapping } from './dataCompareMapping';
import type { DataCompareFilterScope } from './dataCompareFilterScope';
import { createDataCompareCellValueMatcher, dataCompareValueConditionSchema, type DataCompareCellValues } from './dataCompareDifferenceFilter';
import { createDataCompareKeyMatcher, dataCompareKeySearchLimit } from './dataCompareValues';
import { dataSyncFieldSelection, selectDataSyncRows, validDataSyncFieldSelection, type DataSyncFieldLayout,
  type DataSyncFieldSelection } from './dataCompareSyncSelection';

export const batchSyncActions = ['insert', 'update', 'delete'] as const;
export type BatchSyncAction = typeof batchSyncActions[number];
export const batchSyncActionScopeSchema = z.array(z.enum(batchSyncActions)).min(1).max(batchSyncActions.length)
  .refine(actions => new Set(actions).size === actions.length, '表对同步操作不能重复');

/** 表级设置只能收窄本次已勾选的操作，尤其不能通过载入方案直接开启删除。 */
export function batchSyncActionsForPair(batch: readonly BatchSyncAction[], allowed?: readonly BatchSyncAction[]) {
  return allowed ? batch.filter(action => allowed.includes(action)) : batch;
}

export type BatchSyncCounts = Record<BatchSyncAction, number>;
export const batchSyncLimits = { candidates: 2000, previewBytes: 8 * 1024 * 1024, selected: 100, writeBytes: 1024 * 1024, page: 25 } as const;
export const batchSyncWindowOffsetSchema = z.number().int().nonnegative().optional();
export const batchSyncTargetNameLimit = 1024;
const targetName = z.string().max(batchSyncTargetNameLimit).refine(value => !value.includes('\0'));
const targetField = targetName.min(1).optional();
const batchPreviewFilterFields = z.object({
  table: targetName,
  action: z.enum(['', ...batchSyncActions]),
  key: z.string().max(dataCompareKeySearchLimit),
  changedField: targetField,
  valueSearch: dataCompareValueConditionSchema.safeExtend({ field: targetField }).optional(),
}).strict();
export type BatchPreviewFilter = z.infer<typeof batchPreviewFilterFields>;
export const batchPreviewFilterSchema = batchPreviewFilterFields.refine(hasBatchPreviewFilter, '至少设置一个差异查找条件')
  .refine(({ changedField, action }) => !changedField || !action || action === 'update', '变更字段筛选须用于更新差异');

export function hasBatchPreviewFilter({ table, action, key, changedField, valueSearch }: BatchPreviewFilter): boolean {
  return !!(table || action || key.trim() || changedField || valueSearch);
}

/** 当前段和全量查找都按映射后的目标字段名与原值匹配。字段序号可能因表而异。 */
export function createBatchPreviewMatcher<Value>(filter: BatchPreviewFilter | undefined, display: (value: Value) => string) {
  const matchesKey = createDataCompareKeyMatcher(filter?.key ?? '', display);
  const { changedField, valueSearch } = filter ?? {};
  const matchCell = valueSearch && createDataCompareCellValueMatcher(valueSearch);
  return <Cell extends DataCompareCellValues>(table: string, action: BatchSyncAction, key: readonly Value[],
    cells: readonly Cell[] = [], targetFieldName?: (cell: Cell) => string): boolean =>
    (!filter?.table || table === filter.table) && (!filter?.action || action === filter.action) && matchesKey(key) &&
    (!changedField || action === 'update' && cells.some(cell => targetFieldName?.(cell) === changedField)) &&
    (!matchCell || cells.some(cell => (!valueSearch?.field || targetFieldName?.(cell) === valueSearch.field) && matchCell(cell)));
}

/** 预览和引擎查找共用同一个目标字段解析规则。 */
export function batchSyncTargetColumn(columns: readonly string[], column: number, mapping?: DataCompareMapping) {
  return mapping?.[column]?.target ?? columns[column];
}

/** 即使两侧独立筛选恰好显示零差异，也不能据此签发其它表的批量写入预览。 */
export function requireBatchSyncFilterScope(table: string, scope?: DataCompareFilterScope) {
  if (scope !== 'either-side') throw Error(`表「${table}」的筛选范围无法完整核对，不能生成批量同步预览`);
}

interface BatchSyncCell<Value> { sourceColumn: string; targetColumn: string; source?: Value; target?: Value; updateField?: number; sourceWriteDelta?: number; }
export interface BatchSyncRow<Value> {
  action: BatchSyncAction; key: Value[]; cells: BatchSyncCell<Value>[]; writeBytes: number; retainedWriteBytes?: number;
  outsideWindow?: true;
  differenceId?: string;
}
interface BatchSyncTable<Value> { table: string; confirmation: string; counts: BatchSyncCounts; rows: BatchSyncRow<Value>[]; }
interface BatchSyncWindow { total: number; start: number; end: number; oversized: number; nextOffset?: number; }
export interface BatchSyncPreview<Key> {
  previewId: string;
  confirmation: string;
  counts: BatchSyncCounts;
  tables: BatchSyncTable<Key>[];
  window?: BatchSyncWindow;
  candidateTables?: string[];
  restoredSelection?: { selected: number[]; updateFields?: DataSyncFieldSelection };
}

export function batchSyncPreviewRow<Value>(action: BatchSyncAction, row: { key: Value[]; cells: { column: number; source?: Value; target?: Value }[] },
  columns: string[], evidence: { before?: readonly unknown[]; after?: readonly unknown[] }, mapping?: DataCompareMapping,
  layout?: DataSyncFieldLayout, differenceId?: string): BatchSyncRow<Value> {
  const writeBytes = jsonBytes(evidence) + 1;
  const writable = action === 'update' ? layout?.writableFields : undefined;
  const { before, after } = evidence;
  const originals = layout?.originalColumns ?? layout?.columns;
  // 以全保留目标旧值为基准。差量使用真正的绑定值及原字段顺序，不从界面显示文字估算。
  const deltas = writable?.length && before && after && layout && originals ? layout.columns.map((name, index) =>
    jsonBytes(after[index] ?? null) - jsonBytes(before[originals.indexOf(name)] ?? null)) : undefined;
  const retainedWriteBytes = deltas ? writeBytes - deltas.reduce((total, delta) => total + delta, 0) : undefined;
  return { action, key: row.key, writeBytes, ...(differenceId ? { differenceId } : {}), ...(retainedWriteBytes === undefined ? {} : { retainedWriteBytes }),
    cells: row.cells.map(({ column, source, target }) => ({
      sourceColumn: columns[column], targetColumn: batchSyncTargetColumn(columns, column, mapping), source, target,
      ...(writable?.includes(column) ? { updateField: column, ...(deltas?.[column] ? { sourceWriteDelta: deltas[column] } : {}) } : {}),
    })) };
}

const utf8 = new TextEncoder();
const jsonBytes = (value: unknown) => utf8.encode(JSON.stringify(value)).length;
export const batchSyncPreviewRowBytes = (row: BatchSyncRow<unknown>) => row.writeBytes + jsonBytes(row);

export function batchSyncRowWriteBytes(row: BatchSyncRow<unknown>, fields?: readonly number[]) {
  if (!fields || row.retainedWriteBytes === undefined) return row.writeBytes;
  return row.retainedWriteBytes + ',"updateFields":'.length + jsonBytes(fields) + row.cells.reduce((total, cell) =>
    cell.updateField !== undefined && fields.includes(cell.updateField) ? total + (cell.sourceWriteDelta ?? 0) : total, 0);
}

/** 只冻结当前候选段，仍遍历其余差异核对范围。证据和字段详情共用原负载预算。 */
export function createBatchSyncPreviewWindow(offset = 0, reserved = { rows: 0, bytes: 0 }) {
  let total = 0, kept = 0, bytes = 0, oversized = 0, nextOffset: number | undefined;
  const maxRows = batchSyncLimits.candidates - reserved.rows, maxBytes = batchSyncLimits.previewBytes - reserved.bytes;
  return {
    include<Value>(build: () => BatchSyncRow<Value>, alreadyReserved = false) {
      const index = total++;
      if (index < offset || nextOffset !== undefined) return;
      if (alreadyReserved) return build();
      if (kept === maxRows) { nextOffset = index; return; }
      const row = build();
      const size = batchSyncPreviewRowBytes(row);
      // 单条就超出整个预算时继续浏览后续差异，并明确报告跳过的数量。
      if (size > maxBytes) { oversized++; return; }
      if (bytes + size > maxBytes) { nextOffset = index; return; }
      kept++; bytes += size;
      return row;
    },
    range(): BatchSyncWindow | undefined {
      if (!total || (!offset && nextOffset === undefined && !oversized)) return;
      return { total, start: Math.min(offset, total), end: nextOffset ?? total, oversized,
        ...(nextOffset !== undefined ? { nextOffset } : {}) };
    },
  };
}

export function batchSyncConfirmation(targets: readonly string[]): string {
  return targets.length > 1 ? targets[0] + ` 等 ${targets.length} 张表` : targets[0] ?? '';
}

/** 序号只引用原预览。按原表和行顺序提取，禁止重复或引用预览之外的记录。 */
export function resolveBatchSyncSelection(tables: readonly BatchSyncTable<unknown>[], selected?: readonly number[], updateFields?: DataSyncFieldSelection) {
  const wanted = selected && new Set(selected);
  const masks = updateFields && new Map(updateFields.map(({ rowIndex, fields }) => [rowIndex, fields]));
  if (masks && (!wanted || masks.size !== updateFields?.length)) throw Error('更新字段只能用于已勾选的批次记录');
  const counts: BatchSyncCounts = { insert: 0, update: 0, delete: 0 };
  let ordinal = 0, matched = 0, writeBytes = 1, projectedWriteBytes = 1;
  const groups = tables.flatMap((table, tableIndex) => {
    const counts: BatchSyncCounts = { insert: 0, update: 0, delete: 0 };
    const localFields: DataSyncFieldSelection = [];
    const rows = table.rows.flatMap((row, rowIndex) => {
      const id = ordinal++;
      if (wanted && !wanted.has(id)) return [];
      matched++;
      writeBytes += row.writeBytes;
      counts[row.action]++;
      const fields = masks?.get(id);
      projectedWriteBytes += batchSyncRowWriteBytes(row, fields);
      if (fields) {
        if (row.action !== 'update' || !fields.length || fields.some(field => !row.cells.some(cell => cell.updateField === field)))
          throw Error('所选更新字段不在该记录的可写差异中，请重新选择');
        localFields.push({ rowIndex, fields });
        masks!.delete(id);
      }
      return [rowIndex];
    });
    return rows.length ? [{ tableIndex, rows, counts, ...(localFields.length ? { updateFields: localFields } : {}) }] : [];
  });
  if (selected && matched !== selected.length) throw Error('同步选择包含重复或已失效的预览记录');
  if (masks?.size) throw Error('更新字段只能用于已勾选的批次记录');
  for (const group of groups) for (const action of batchSyncActions) counts[action] += group.counts[action];
  return { groups, counts, rowCount: matched, writeBytes, ...(updateFields?.length ? { projectedWriteBytes } : {}),
    confirmation: batchSyncConfirmation(groups.map(group => tables[group.tableIndex].confirmation)) };
}

export function batchSyncSelectionIssue(selection: { rowCount: number; writeBytes: number; projectedWriteBytes?: number }) {
  if (selection.rowCount > batchSyncLimits.selected) return '单次同步最多提交 100 条差异，请减少选择';
  if (Math.max(selection.writeBytes, selection.projectedWriteBytes ?? 0) > batchSyncLimits.writeBytes)
    return '所选写入证据超过 1 MiB，请减少选择';
}

/** 引擎和 Main 都从可信预览计算预算，不能由页面提供写入大小。 */
export function requireBatchSyncSelection(tables: readonly BatchSyncTable<unknown>[], selected?: readonly number[], updateFields?: DataSyncFieldSelection) {
  const selection = resolveBatchSyncSelection(tables, selected, updateFields);
  const issue = batchSyncSelectionIssue(selection);
  if (!selection.rowCount || issue) throw Error(issue ?? '至少选中一条差异');
  return selection;
}

/** 使用冻结证据投影所选字段，并在编译 SQL 前复核整个批次的实际原值预算。 */
export function selectBatchSyncGroups<Group extends { rows: { before?: unknown[]; after?: unknown[] }[] }>(
  groups: readonly Group[], selection: ReturnType<typeof requireBatchSyncSelection>, layout: (group: Group) => DataSyncFieldLayout,
): Group[] {
  const planned = selection.groups.map(({ tableIndex, rows, updateFields }) => {
    const group = groups[tableIndex];
    return { ...group, rows: updateFields
      ? selectDataSyncRows(group.rows, rows, updateFields, layout(group), batchSyncLimits.writeBytes)
      : rows.map(index => group.rows[index]) };
  });
  if (planned.reduce((bytes, group) => bytes + jsonBytes(group.rows) - 1, 1) > batchSyncLimits.writeBytes)
    throw Error('所选写入证据超过 1 MiB，请减少选择');
  return planned;
}

export const batchSyncSelectedSchema = z.array(z.number().int().min(0).max(batchSyncLimits.candidates - 1)).min(1).max(batchSyncLimits.selected).refine(
  rows => new Set(rows).size === rows.length, '同步选择不能重复');
export const batchSyncPreviousSelectionSchema = z.object({
  previewId: z.uuid(), selected: batchSyncSelectedSchema, updateFields: dataSyncFieldSelection,
}).strict().refine(validDataSyncFieldSelection, '只能为已勾选的差异指定更新字段');
export type BatchSyncPreviousSelection = z.infer<typeof batchSyncPreviousSelectionSchema>;
export const batchSyncApplySchema = z.object({
  previewId: z.uuid(), taskId: z.uuid(), confirmation: z.string().min(1).max(1024), selected: batchSyncSelectedSchema.optional(),
  updateFields: dataSyncFieldSelection,
}).strict().refine(validDataSyncFieldSelection, '只能为已勾选的差异指定更新字段');
export type BatchSyncApplyInput = z.infer<typeof batchSyncApplySchema>;
