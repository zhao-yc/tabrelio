import { differenceKey, differenceLayout, differenceMaterial } from '../shared/batchDifferenceSelection';
import type { DataCompareReport } from '../shared/dataCompareReport';
import type { BatchSyncPreview } from '../shared/dataCompareBatchSync';
import type { BatchDifference, indexBatchDifferences } from './dataCompareBatchDifferences';

type Index = ReturnType<typeof indexBatchDifferences>;
type Current = 'added' | 'changed' | 'unchanged' | 'unknown';
type Previous = 'gone' | 'unavailable';
export type DifferenceView = 'all' | 'recheck' | 'submitted' | Current | Previous;
export type DifferenceChanges = ReturnType<typeof reconcileDifferences>;

/** 同一窗口的连接版本由调用方校验。表对、匹配顺序、列类型或读取范围变化时，不能解释为新增或消失。 */
function scope(report: DataCompareReport) {
  const { source, target, columns, keyColumns, filterScope } = report;
  return JSON.stringify([report.engine, source.connection, source.database, target.connection, target.database,
    differenceLayout(source.table, target.table, columns, keyColumns, filterScope),
    report.comparisonFilter, report.transferScope, report.sqliteNetworkFilters, report.sqliteNetworkKeyRange]);
}

function uniqueKeys(rows: BatchDifference[]) {
  const keys = new Map<string, BatchDifference | null>();
  for (const item of rows) {
    const key = differenceKey(item.row);
    keys.set(key, keys.has(key) ? null : item);
  }
  return keys;
}

/** 预览可能因重新读取改变顺序。用引擎回传的差异摘要定位提交行，排除前一批已经处理的记录。 */
export function submittedDifferences(ordinals: ReadonlyMap<string, number>, tables: BatchSyncPreview<unknown>['tables'],
  omitted: ReadonlySet<number>) {
  const submitted = new Set<number>(), checked = new Set<number>();
  let index = 0;
  for (const table of tables) for (const row of table.rows) {
    const ordinal = row.differenceId && ordinals.get(row.differenceId);
    if (typeof ordinal !== 'number' || submitted.has(ordinal) || checked.has(ordinal)) return;
    (omitted.has(index++) ? checked : submitted).add(ordinal);
  }
  if (submitted.size && checked.size === omitted.size) return { submitted, checked };
}

/** 只比较相邻两轮。旧行与新行各用本轮序号，重复键及失败表对均不沿用勾选。 */
export function reconcileDifferences(previous: Index, current: Index, checked: ReadonlySet<number>, submitted: ReadonlySet<number> = new Set()) {
  const status = new Array<Current>(current.total).fill('unknown');
  const history = new Array<Previous | undefined>(previous.total).fill('unavailable');
  const before = new Map<number, BatchDifference>(), retained = new Set<number>(), recheck = new Set<number>();
  const outstanding = new Set<number>();
  const prior = new Map(previous.groups.map(group => [scope(group.report), group]));
  for (const group of current.groups) {
    const old = prior.get(scope(group.report));
    if (!old) continue;
    const left = uniqueKeys(old.rows), right = uniqueKeys(group.rows);
    for (const [key, item] of left) {
      if (item && !right.has(key)) history[item.ordinal] = 'gone';
    }
    for (const [key, item] of right) {
      const original = left.get(key);
      if (!item || original === null) continue;
      if (!original) { status[item.ordinal] = 'added'; continue; }
      history[original.ordinal] = undefined;
      const same = differenceMaterial('', original.row) === differenceMaterial('', item.row);
      status[item.ordinal] = same ? 'unchanged' : 'changed';
      if (!same) before.set(item.ordinal, original);
      if (submitted.has(original.ordinal)) outstanding.add(item.ordinal);
      else if (checked.has(original.ordinal)) (same ? retained : recheck).add(item.ordinal);
    }
  }
  const counts = { added: 0, changed: 0, unchanged: 0, unknown: 0, gone: 0, unavailable: 0 };
  for (const kind of status) counts[kind]++;
  for (const kind of history) if (kind) counts[kind]++;
  const cleared = Array.from(submitted).filter(id => history[id] === 'gone').length;
  return { previous, status, history, before, retained, recheck, checked, counts, submitted, outstanding, cleared };
}

export const previousView = (view: DifferenceView) => view === 'gone' || view === 'unavailable';

/** 历史分组只能查看。切换分组不改变当前快照的序号，也不混合两个快照的记录。 */
export function differenceGroups(index: Index, changes: DifferenceChanges | undefined, view: DifferenceView) {
  if (!changes || view === 'all') return index.groups;
  const old = previousView(view);
  const groups = old ? changes.previous.groups : index.groups;
  return groups.flatMap(group => {
    const rows = group.rows.filter(({ ordinal }) => view === 'submitted' ? changes.outstanding.has(ordinal)
      : view === 'recheck' ? changes.recheck.has(ordinal)
      : old ? changes.history[ordinal] === view : changes.status[ordinal] === view);
    return rows.length ? [{ ...group, rows }] : [];
  });
}
