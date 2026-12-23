import type { MysqlDataTransferConfiguration, MysqlDataTransferPreview } from '../shared/mysqlDataTransfer';
import type { PostgresTableTransferBatchConfiguration, PostgresTableTransferBatchPreview,
  PostgresTableTransferConfiguration, PostgresTableTransferPreview } from '../shared/postgresTableTransfer';
import type { SqliteTableCreatePreviewOutput, SqliteTableTransferBatchDraft } from '../shared/sqliteTableCreate';
import { usesMatchKey, type TableMode } from './transferBatchModes';

export type ImpactCounts = { inserted: number; updated: number; deleted: number; skipped: number };
export type TransferImpact = ImpactCounts & {
  source: string; target: string; mode: ReturnType<typeof impactMode>; filtered: boolean;
};
export type ImpactFilter = 'any' | 'whole' | 'range' | 'empty' | 'filtered' | keyof ImpactCounts;
export type ImpactOrder = 'plan' | 'writes' | 'deletes';

export function impactMode(mode: TableMode, range = false) {
  switch (mode) {
    case 'schema': case 'create-structure': return 'structure';
    case 'all': case 'create-data': return 'data';
    case 'updateExisting': return 'update-existing';
    case 'insertMissing': return 'skip-existing';
    case 'replaceRange': return 'range';
    case 'replace': return range ? 'range' : 'whole';
    default: return mode;
  }
}

/** 只汇总完整的原生预览。按原请求核准的配对读取筛选设置，来源被筛掉的记录不计入跳过。 */
export function sqliteImpact(counts: SqliteTableCreatePreviewOutput['transferRows'], copy: SqliteTableTransferBatchDraft) {
  if (!counts || counts.length !== copy.tables.length) return [];
  return counts.map(({ source, target, rows, inserted, updated, deleted }, index): TransferImpact => {
    const pair = copy.tables[index];
    return { source, target, mode: impactMode(pair.mode ?? copy.mode, !!pair.targetFilter), filtered: !!pair.sourceFilter,
      inserted, updated, deleted, skipped: rows - inserted - updated };
  });
}

/** 单表及分批剩余一表沿用同一计数口径。 */
export function postgresSingleImpact(preview: PostgresTableTransferPreview, config: PostgresTableTransferConfiguration) {
  const { source, target, mode = 'append', sourceFilter, replacement } = config;
  const pair = { source: source.table, target: target.table };
  return postgresImpact({ ...preview, tables: [{ ...pair, rows: preview.rows, merge: preview.merge, replacement: preview.replacement }] },
    { source, target, mode, tables: [{ ...pair, sourceFilter, replacement }] });
}

/** 外键依赖可能重排表，不能用配置下标推断目标删除范围。 */
export function postgresImpact(preview: PostgresTableTransferBatchPreview, config: PostgresTableTransferBatchConfiguration) {
  const result: TransferImpact[] = [];
  for (const table of preview.tables) {
    const { source, target, merge, replacement, rows } = table;
    const pair = config.tables.find(item => item.source === source && item.target === target);
    if (!pair) return [];
    const mode = table.mode ?? pair.mode ?? config.mode, counts = merge?.counts;
    if (usesMatchKey(mode) !== !!counts || (mode === 'replace') !== !!replacement) return [];
    result.push({ source, target, mode: impactMode(mode, pair.replacement?.scope === 'filtered'), filtered: !!pair.sourceFilter,
      inserted: counts?.inserted ?? rows, updated: counts?.matchedUpdates ?? 0, deleted: replacement?.deleted ?? 0,
      skipped: counts ? counts.skippedExisting + counts.skippedMissing : 0 });
  }
  return result;
}

/** 目标保留行含未参与匹配的旧记录，只能用 skippedSourceRows 统计跳过的来源。未完成映射时不显示部分合计。 */
export function mysqlImpact(preview: MysqlDataTransferPreview, batch: MysqlDataTransferConfiguration['content']) {
  const result: TransferImpact[] = [];
  if (preview.collationSelectionRequired || batch === 'syncViews') return result;
  for (const table of preview.tables) {
    if (table.kind === 'view') continue;
    const source = table.sourceName ?? table.name, target = table.name;
    const action = table.content ?? batch, mode = impactMode(action);
    const matches = (item: { sourceName?: string; name: string }) => item.name === target && (item.sourceName ?? item.name) === source;
    const selection = preview.sourceSelection?.find(matches), merge = preview.merge?.find(matches);
    const replace = preview.replacement?.tables.find(matches);
    const inserted = mode === 'structure' ? 0 : merge?.insertedRows ?? replace?.sourceRows ?? selection?.rows;
    if (inserted === undefined || usesMatchKey(action) !== !!merge || (mode === 'range' || mode === 'whole') !== !!replace) return [];
    result.push({ source, target, mode, filtered: !!selection?.filtered, inserted, deleted: replace?.targetRows ?? 0,
      updated: merge?.matchedRows ?? 0, skipped: merge?.skippedSourceRows ?? 0 });
  }
  return result;
}

export function emptyReplacement(row: TransferImpact) {
  return (row.mode === 'whole' || row.mode === 'range') && row.inserted === 0;
}

export function impactTotals(rows: TransferImpact[]) {
  return rows.reduce<ImpactCounts>((total, row) => ({
    inserted: total.inserted + row.inserted, updated: total.updated + row.updated,
    deleted: total.deleted + row.deleted, skipped: total.skipped + row.skipped,
  }), { inserted: 0, updated: 0, deleted: 0, skipped: 0 });
}

/** 只排序筛选后的副本，原计划顺序与确认范围始终不变。 */
export function visibleImpact(rows: TransferImpact[], search: string, filter: ImpactFilter, order: ImpactOrder) {
  const query = search.trim().toLowerCase();
  const visible = rows.filter(row => {
    if (!row.source.toLowerCase().includes(query) && !row.target.toLowerCase().includes(query)) return false;
    switch (filter) {
      case 'any': return true;
      case 'whole': case 'range': return row.mode === filter;
      case 'empty': return emptyReplacement(row);
      case 'filtered': return row.filtered;
      default: return row[filter] > 0;
    }
  });
  if (order === 'deletes') visible.sort((a, b) => b.deleted - a.deleted);
  if (order === 'writes') visible.sort((a, b) => b.inserted + b.updated - a.inserted - a.updated);
  return visible;
}
