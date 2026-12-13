import type { SqliteObjectsInspectOutput } from '../shared/sqliteObjects';
import { bindSqliteViewDefinition } from '../shared/sqliteObjects';
import { foldSqliteCompletionName as fold } from '../shared/sqliteCompletion';
import type { SqliteTableCopyParentPair } from '../shared/sqliteTableCreate';
import { remapSqliteViewQuery } from '../shared/viewReferences';
import { invoke } from './lib';
import { sqliteViewBatchZh as text } from './locales/sqliteStructureCompare.zh-CN';

export interface SqliteViewSyncScope {
  source: string;
  target: string;
  tablePairs: SqliteTableCopyParentPair[];
}

export async function readSqliteViewRelations(connectionId: string) {
  const items = await invoke('metadata.objects', { connectionId, database: 'main', tableDetails: true });
  return {
    tables: items.filter(item => item.kind === 'table' &&
      (item.details?.relation === 'rowid' || item.details?.relation === 'withoutRowid')).map(item => item.name),
    views: items.filter(item => item.kind === 'view').map(item => item.name),
    occupied: new Set(items.filter(item => item.kind === 'table' || item.kind === 'view').map(item => fold(item.name))),
  };
}

/** 以实际目标名称对齐定义，只在 SQLite 回读的输出列也一致时判定相同。 */
export function sqliteViewDefinitionMatches(left: SqliteObjectsInspectOutput, right: SqliteObjectsInspectOutput, sql: string) {
  if (!left.viewColumns || !right.viewColumns || !right.sourceSql ||
    JSON.stringify(left.viewColumns) !== JSON.stringify(right.viewColumns)) return false;
  try { return sql === bindSqliteViewDefinition(right.sourceSql, right.target.name, right.target.name); }
  catch { return false; }
}

/** 仅重绑实际引用的主库关系。来源和目标底表都从本次已核验的视图目录取证。 */
export function bindSqliteComparedView(left: SqliteObjectsInspectOutput, right: SqliteObjectsInspectOutput,
  tables: readonly SqliteTableCopyParentPair[], views: readonly SqliteTableCopyParentPair[] = []) {
  const view = left.target.name;
  if (!left.sourceSql || !left.viewColumns?.length) throw Error(text.unavailable(view));
  const tableBindings = new Map(tables.map(pair => [fold(pair.source), pair]));
  const bindings = new Map([...tables, ...views].map(pair => [fold(pair.source), pair.target]));
  const claimed = new Set([...tables, ...views].filter(pair => fold(pair.source) !== fold(pair.target)).map(pair => fold(pair.target)));
  return bindSqliteViewDefinition(left.sourceSql, view, right.target.name, claimed.size ? query => remapSqliteViewQuery(query, relation => {
    if (fold(relation.database) !== 'main') throw Error(text.unsupportedSchema(relation.database));
    const key = fold(relation.table), pairedTable = tableBindings.get(key), binding = bindings.get(key);
    if (pairedTable) {
      if (!left.eligibleRelations.some(item => item.kind === 'table' && item.name === pairedTable.source))
        throw Error(text.missingTable('左侧', pairedTable.source));
      if (!right.eligibleRelations.some(item => item.kind === 'table' && item.name === pairedTable.target))
        throw Error(text.missingTable('右侧', pairedTable.target));
    }
    if (binding !== undefined) return fold(binding) === key ? relation.table : binding;
    if (claimed.has(key)) throw Error(text.dependencyConflict(view, relation.table));
    return relation.table;
  }) : undefined);
}
