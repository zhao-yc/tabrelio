import type { MysqlDataTransferTableContent } from '../shared/mysqlDataTransfer';
import type { PostgresTableTransferMode } from '../shared/postgresTableTransfer';
import type { SqliteTableTransferMode } from '../shared/sqliteTableCreate';
import type { DataCompareProfileFamily } from '../shared/dataCompareProfiles';

export type TableMode = MysqlDataTransferTableContent['content'] | PostgresTableTransferMode | SqliteTableTransferMode;
export type TransferModeRow<M extends TableMode> = {
  source: string; target: string; mode?: M; editing?: boolean;
  key?: string[]; filtered?: boolean; targetFiltered?: boolean;
};
export type TransferModes<M extends TableMode> = {
  family: DataCompareProfileFamily; batch: M; choices: readonly M[]; rows: TransferModeRow<M>[];
};
// Map 中缺项表示保留原设置，值为 undefined 表示移除逐表覆盖。即使当前效果相同也要保存继承关系。
export type ModeEdits<M extends TableMode> = Map<string, M | undefined>;

export function createsTable(mode: TableMode) {
  return mode === 'schema' || mode === 'all' || mode === 'structure' || mode === 'data' ||
    mode === 'create-structure' || mode === 'create-data';
}
export function usesMatchKey(mode: TableMode) {
  return mode === 'merge' || mode === 'update-existing' || mode === 'skip-existing' ||
    mode === 'updateExisting' || mode === 'insertMissing';
}

/** 新建表与已有表的目标名、依赖和可用选项不同。批量改变写入行为时不转换目标类型。 */
export function canSetMode<M extends TableMode>(options: TransferModes<M>, row: TransferModeRow<M>, mode: M | undefined) {
  const current = row.mode ?? options.batch, next = mode ?? options.batch;
  return !row.editing && options.choices.includes(next) && createsTable(current) === createsTable(next);
}

/** 整组校验通过后再更新窗口内草稿。阶段之间不触碰父窗口的预览和确认。 */
export function stageModes<M extends TableMode>(options: TransferModes<M>, pending: ModeEdits<M>, sources: Set<string>, mode: M | undefined) {
  const selected = options.rows.filter(row => sources.has(row.source));
  if (selected.length !== sources.size || selected.some(row => !canSetMode(options, row, mode))) return pending;
  const next = new Map(pending);
  for (const row of selected) {
    if (row.mode === mode) next.delete(row.source);
    else next.set(row.source, mode);
  }
  return next;
}

/** 目标替换的范围由各引擎分别维护。PostgreSQL 切换方式后要重新选择范围，SQLite 可能保留原条件草稿。 */
export function replacementScope(family: DataCompareProfileFamily, next: TableMode, current: TableMode,
  targetFiltered?: boolean): 'filtered' | 'required' | 'all' | undefined {
  if (next === 'replaceRange') return 'filtered';
  if (next !== 'replace') return;
  // MySQL 的整表替换和条件替换是不同方式，切换时原条件会被清除。
  if (family === 'mysql') return 'all';
  if (family === 'postgresql' && (next !== current || targetFiltered === undefined)) return 'required';
  return targetFiltered ? 'filtered' : 'all';
}

export function reviewModes<M extends TableMode>(options: TransferModes<M>, pending: ModeEdits<M>,
  selected: Set<string>, filter: string, search: string) {
  const needle = search.trim().toLowerCase();
  const rows = options.rows.map(row => {
    const current = row.mode ?? options.batch, changed = pending.has(row.source);
    const override = changed ? pending.get(row.source) : row.mode;
    const next = override ?? options.batch;
    const visible = (!filter || filter === current || filter === 'inherited' && !row.mode || filter === 'fixed' && !!row.mode ||
      filter === 'changed' && changed) && (!needle || row.source.toLowerCase().includes(needle) || row.target.toLowerCase().includes(needle));
    const scope = replacementScope(options.family, next, current, row.targetFiltered);
    return { row, current, changed, override, next, visible, scope };
  });
  const visible = rows.filter(item => item.visible);
  const changed = rows.filter(item => item.changed);
  const picked = visible.filter(item => selected.has(item.row.source));
  const hiddenPicks = selected.size - picked.length, hiddenChanges = changed.filter(item => !item.visible).length;
  const full = changed.filter(item => item.scope === 'all').length;
  const valid = changed.length === pending.size && new Set(rows.map(item => item.row.source)).size === rows.length &&
    changed.every(item => item.override !== item.row.mode && canSetMode(options, item.row, item.override));
  return { visible, picked, hiddenPicks, hiddenChanges, full,
    ready: valid && !selected.size && !hiddenChanges && changed.length > 0 };
}
