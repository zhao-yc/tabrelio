import { z } from 'zod';
import type { DataCompareResultRow } from './dataCompareDifferenceFilter';
import type { DataCompareFilterScope } from './dataCompareFilterScope';
import { batchSyncLimits, type BatchSyncPreview } from './dataCompareBatchSync';

export const differenceSelectionZh = {
  invalid: '明细选择须与表对逐一对应，不能与换段、搜索或旧勾选合用。',
  stale: '勾选的差异、匹配键或字段已变化，请重新比较并核对变动。',
  overflow: '勾选的明细超过预览容量，请减少勾选后重试。',
};

/** 每组对应一个表对。只接受差异摘要，写入值始终由引擎重新读取。 */
export const differenceIdsSchema = z.array(z.string().regex(/^[0-9a-f]{64}$/)).min(1).max(batchSyncLimits.candidates);
export type DifferenceIds = string[][];
export function validDifferenceSelection(input: {
  differenceIds?: DifferenceIds; pairs: unknown[]; windowOffset?: number; candidateFilter?: unknown; previousSelection?: unknown;
}) {
  const { differenceIds } = input;
  if (!differenceIds) return true;
  if (differenceIds.length !== input.pairs.length || input.windowOffset !== undefined || input.candidateFilter || input.previousSelection) return false;
  const ids = differenceIds.flat();
  return ids.length <= batchSyncLimits.candidates && new Set(ids).size === ids.length;
}

type Column = { source: string; target: string; type?: string };

/** 使用原始标识符、类型与有序键。两端共用格式，避免列重排或换键后仍按原序号同步。 */
export function differenceLayout(source: string, target: string, columns: Column[], keys: Column[], filterScope?: DataCompareFilterScope) {
  return JSON.stringify([source, target, columns.map(item => [item.source, item.target, item.type]),
    keys.map(item => [item.source, item.target]), filterScope]);
}

/** 区分缺行、SQL NULL、负零、二进制和 SQLite 原生数值。 */
function value(item: DataCompareResultRow['key'][number] | undefined) {
  return item === undefined ? ['absent'] : item !== null && typeof item === 'object'
    ? [item.type, item.type === 'binary' ? item.base64 : item.value] : Object.is(item, -0) ? ['-0'] : item;
}

/** 同键只用于定位新旧记录，恢复勾选还须核对完整差异。 */
export function differenceKey(row: DataCompareResultRow) {
  return JSON.stringify(row.key.map(value));
}

export function differenceMaterial(layoutId: string, row: DataCompareResultRow) {
  return JSON.stringify([layoutId, row.kind, row.key.map(value), row.cells.map(cell => [cell.column, value(cell.source), value(cell.target)])]);
}

/** 明细预览须一次完整返回。禁止因预算、权限或操作约束而漏行，更不能退回普通预览。 */
export function assertDifferencePreview(ids: DifferenceIds | undefined, tables: BatchSyncPreview<unknown>['tables'], window?: unknown) {
  if (!ids) return;
  if (window) throw Error(differenceSelectionZh.overflow);
  if (tables.length !== ids.length || tables.some(({ rows }, index) => {
    const remaining = new Set(ids[index]);
    return rows.some(row => !row.differenceId || !remaining.delete(row.differenceId)) || remaining.size > 0;
  })) throw Error(differenceSelectionZh.stale);
}
