import { sqliteFilterDrafts, type SqliteFilterDraft, type SqliteSortDraft } from './sqliteTableBrowser';
import { validateSqlitePresetColumns, type SqliteTablePresetQuery } from '../shared/sqliteTablePresets';

/** 一次构造完整条件表单，typed原文与缺省启用标记保持；不创建读取或编辑器。 */
export function sqlitePresetDraft(raw: unknown, columns: readonly string[], id: () => string): { query: SqliteTablePresetQuery; filters: SqliteFilterDraft[]; sort: SqliteSortDraft[] } {
  const query = validateSqlitePresetColumns(raw, columns);
  return { query, filters: sqliteFilterDrafts(query.filters, id), sort: query.sort.map(rule => ({ id: id(), ...rule })) };
}
