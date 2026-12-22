import { differenceLayout, differenceMaterial, type DifferenceIds } from '../shared/batchDifferenceSelection';
import type { ComparePair } from '../shared/dataCompareBatch';
import { batchSyncLimits, type BatchSyncAction, type BatchSyncPreview } from '../shared/dataCompareBatchSync';
import type { selectedBatchDifferences } from './dataCompareBatchDifferences';

type Groups = ReturnType<typeof selectedBatchDifferences>;
export type DifferencePolicy = { pairs: ComparePair[]; actions: readonly BatchSyncAction[]; excluded: ReadonlySet<string> };
const byKind = { 'source-only': 'insert', 'target-only': 'delete', different: 'update' } as const;
type Rejection = 'excluded' | 'incomplete' | 'batchAction' | 'pairAction' | 'readOnly';

/** 按原清单和本次批次操作复核，保留被拦截的行供用户明确取消，不能自动打开删除或丢弃不适用项。 */
export function differenceSyncPlan(groups: Groups, policy: DifferencePolicy) {
  const checked = new Set<ComparePair>(), rejected = new Map<number, Rejection>();
  const counts = { insert: 0, update: 0, delete: 0 };
  let size = 0;
  for (const { report, rows } of groups) {
    const pair = policy.pairs.find(item => item.source === report.source.table && item.target === report.target.table);
    const reason = !pair || report.transferScope ? 'readOnly' : policy.excluded.has(pair.source) ? 'excluded' :
      report.filterScope === 'independent' || (pair.filter && report.filterScope !== 'either-side') ? 'incomplete' : undefined;
    if (pair) checked.add(pair);
    for (const item of rows) {
      const action = byKind[item.row.kind];
      if (reason) rejected.set(item.ordinal, reason);
      else if (!policy.actions.includes(action)) rejected.set(item.ordinal, 'batchAction');
      else if (pair?.syncActions && !pair.syncActions.includes(action)) rejected.set(item.ordinal, 'pairAction');
      else counts[action]++;
      size++;
    }
  }
  const ordered = policy.pairs.filter(pair => checked.has(pair));
  const valid = !!size && size <= batchSyncLimits.candidates && !rejected.size && ordered.length === groups.length &&
    ordered.every((pair, i) => pair.source === groups[i].report.source.table);
  return { valid, size, checked, rejected, counts };
}

async function digest(material: string) {
  const result = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(material));
  return Array.from(new Uint8Array(result), byte => byte.toString(16).padStart(2, '0')).join('');
}

/** 一次处理少量记录，避免同时复制整份报告到 Web Crypto。中止时不发送部分清单。 */
export async function identifyBatchDifferences(groups: Groups, stopped: () => boolean) {
  const result: DifferenceIds = [];
  for (const { report, rows } of groups) {
    const layout = await digest(differenceLayout(report.source.table, report.target.table, report.columns, report.keyColumns, report.filterScope));
    const ids: string[] = [];
    for (let start = 0; start < rows.length; start += 32) {
      if (stopped()) return;
      const part = rows.slice(start, start + 32);
      ids.push(...await Promise.all(part.map(item => digest(differenceMaterial(layout, item.row)))));
    }
    result.push(ids);
  }
  return result;
}

/** 提交后仅保留用户未提交的原勾选。按新预览中的摘要定位，不假设两次查询返回顺序相同。 */
export function remainingDifferences<T extends { checked: ReadonlySet<ComparePair>; differenceIds?: DifferenceIds }>(
  scope: T, tables: BatchSyncPreview<unknown>['tables'], omitted: ReadonlySet<number>,
) {
  if (!scope.differenceIds || !omitted.size) return;
  let ordinal = 0;
  const pending = new Set(tables.flatMap(table => table.rows.flatMap(row =>
    omitted.has(ordinal++) && row.differenceId ? [row.differenceId] : [])));
  if (pending.size !== omitted.size) return;
  const checked = new Set<ComparePair>(), differenceIds: DifferenceIds = [];
  for (const [i, pair] of Array.from(scope.checked).entries()) {
    const ids = scope.differenceIds[i].filter(id => pending.delete(id));
    if (ids.length) { checked.add(pair); differenceIds.push(ids); }
  }
  if (pending.size || !checked.size) return;
  return { ...scope, checked, differenceIds };
}
