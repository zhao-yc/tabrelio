import { z } from 'zod';
import type { DataCompareMapping } from './dataCompareMapping';
import type { DataCompareFilterScope } from './dataCompareFilterScope';
import { createDataCompareKeyMatcher, dataCompareKeySearchLimit } from './dataCompareValues';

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
export const batchPreviewFilterSchema = z.object({
  table: z.string().max(1024).refine(value => !value.includes('\0')),
  action: z.enum(['', ...batchSyncActions]),
  key: z.string().max(dataCompareKeySearchLimit),
}).strict().refine(filter => !!(filter.table || filter.action || filter.key.trim()), '至少设置一个差异查找条件');
export type BatchPreviewFilter = z.infer<typeof batchPreviewFilterSchema>;

/** 两种查找沿用界面显示的精确键文本，保留大整数、复合键和二进制原值。 */
export function createBatchPreviewMatcher<Value>(filter: BatchPreviewFilter | undefined, display: (value: Value) => string) {
  const matchesKey = createDataCompareKeyMatcher(filter?.key ?? '', display);
  return (table: string, action: BatchSyncAction, key: readonly Value[]): boolean =>
    (!filter?.table || table === filter.table) && (!filter?.action || action === filter.action) && matchesKey(key);
}

/** 即使两侧独立筛选恰好显示零差异，也不能据此签发其它表的批量写入预览。 */
export function requireBatchSyncFilterScope(table: string, scope?: DataCompareFilterScope) {
  if (scope !== 'either-side') throw Error(`表「${table}」的筛选范围无法完整核对，不能生成批量同步预览`);
}

interface BatchSyncCell<Value> { sourceColumn: string; targetColumn: string; source?: Value; target?: Value; }
interface BatchSyncRow<Value> { action: BatchSyncAction; key: Value[]; cells: BatchSyncCell<Value>[]; writeBytes: number; }
interface BatchSyncTable<Value> { table: string; confirmation: string; counts: BatchSyncCounts; rows: BatchSyncRow<Value>[]; }
interface BatchSyncWindow { total: number; start: number; end: number; oversized: number; nextOffset?: number; }
export interface BatchSyncPreview<Key> {
  previewId: string;
  confirmation: string;
  counts: BatchSyncCounts;
  tables: BatchSyncTable<Key>[];
  window?: BatchSyncWindow;
  candidateTables?: string[];
}

export function batchSyncPreviewRow<Value>(action: BatchSyncAction, row: { key: Value[]; cells: { column: number; source?: Value; target?: Value }[] },
  columns: string[], evidence: unknown, mapping?: DataCompareMapping): BatchSyncRow<Value> {
  return { action, key: row.key, writeBytes: jsonBytes(evidence) + 1, cells: row.cells.map(({ column, source, target }) => ({
    sourceColumn: columns[column], targetColumn: mapping?.[column].target ?? columns[column], source, target,
  })) };
}

const utf8 = new TextEncoder();
const jsonBytes = (value: unknown) => utf8.encode(JSON.stringify(value)).length;

/** 只冻结当前候选段，仍遍历其余差异核对范围。证据和字段详情共用原负载预算。 */
export function createBatchSyncPreviewWindow(offset = 0) {
  let total = 0, kept = 0, bytes = 0, oversized = 0, nextOffset: number | undefined;
  return {
    include<Value>(build: () => BatchSyncRow<Value>) {
      const index = total++;
      if (index < offset || nextOffset !== undefined) return;
      if (kept === batchSyncLimits.candidates) { nextOffset = index; return; }
      const row = build();
      const size = row.writeBytes + jsonBytes(row);
      // 单条就超出整个预算时继续浏览后续差异，并明确报告跳过的数量。
      if (size > batchSyncLimits.previewBytes) { oversized++; return; }
      if (bytes + size > batchSyncLimits.previewBytes) { nextOffset = index; return; }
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
export function resolveBatchSyncSelection(tables: readonly BatchSyncTable<unknown>[], selected?: readonly number[]) {
  const wanted = selected && new Set(selected);
  const counts: BatchSyncCounts = { insert: 0, update: 0, delete: 0 };
  let ordinal = 0, matched = 0, writeBytes = 1;
  const groups = tables.flatMap((table, tableIndex) => {
    const counts: BatchSyncCounts = { insert: 0, update: 0, delete: 0 };
    const rows = table.rows.flatMap((row, rowIndex) => {
      const id = ordinal++;
      if (wanted && !wanted.has(id)) return [];
      matched++;
      writeBytes += row.writeBytes;
      counts[row.action]++;
      return [rowIndex];
    });
    return rows.length ? [{ tableIndex, rows, counts }] : [];
  });
  if (selected && matched !== selected.length) throw Error('同步选择包含重复或已失效的预览记录');
  for (const group of groups) for (const action of batchSyncActions) counts[action] += group.counts[action];
  return { groups, counts, rowCount: matched, writeBytes,
    confirmation: batchSyncConfirmation(groups.map(group => tables[group.tableIndex].confirmation)) };
}

export function batchSyncSelectionIssue(selection: { rowCount: number; writeBytes: number }) {
  if (selection.rowCount > batchSyncLimits.selected) return '单次同步最多提交 100 条差异，请减少选择';
  if (selection.writeBytes > batchSyncLimits.writeBytes) return '所选写入证据超过 1 MiB，请减少选择';
}

/** 引擎和 Main 都从可信预览计算预算，不能由页面提供写入大小。 */
export function requireBatchSyncSelection(tables: readonly BatchSyncTable<unknown>[], selected?: readonly number[]) {
  const selection = resolveBatchSyncSelection(tables, selected);
  const issue = batchSyncSelectionIssue(selection);
  if (!selection.rowCount || issue) throw Error(issue ?? '至少选中一条差异');
  return selection;
}

/** 按预览序号领取各表写入证据，保留预览中的表和行顺序。 */
export function selectBatchSyncGroups<Group extends { rows: unknown[] }>(groups: readonly Group[], selection: ReturnType<typeof requireBatchSyncSelection>): Group[] {
  return selection.groups.map(({ tableIndex, rows }) => {
    const group = groups[tableIndex];
    return { ...group, rows: rows.map(index => group.rows[index]) };
  });
}

export const batchSyncSelectedSchema = z.array(z.number().int().min(0).max(batchSyncLimits.candidates - 1)).min(1).max(batchSyncLimits.selected).refine(
  rows => new Set(rows).size === rows.length, '同步选择不能重复');
export const batchSyncApplySchema = z.object({
  previewId: z.uuid(), taskId: z.uuid(), confirmation: z.string().min(1).max(1024), selected: batchSyncSelectedSchema.optional(),
}).strict();
export type BatchSyncApplyInput = z.infer<typeof batchSyncApplySchema>;
