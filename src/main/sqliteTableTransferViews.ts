import { createHash } from 'node:crypto';
import { sqliteCopySourceSchema } from '../engine/sqlite/protocol';
import type { SqliteDriverSession } from '../engine/sqlite/session';
import { foldSqliteCompletionName as fold } from '../shared/sqliteCompletion';
import { bindSqliteViewDefinition } from '../shared/sqliteObjects';
import type { SqliteTableTransferBatchDraft } from '../shared/sqliteTableCreate';
import { remapSqliteViewQuery } from '../shared/viewReferences';
import { readViewColumns } from './sqliteObjects';
import { readSqliteSchemaRows as read, sqliteSchemaExportLimits as limits } from './sqliteSchemaExport';
import { quoteSqliteIdentifier as quote, sqliteExactTextProjection, type SqliteTableBrowseControl } from './sqliteTableBrowse';

export interface SqliteTransferView { source: string; name: string; sql: string; columns: string[]; }

/** 只通过已绑定的表和视图改写关系。清单外的依赖须在两端同名且同类型，避免异名配对占用依赖名。 */
export async function prepareSqliteTransferViews(driver: SqliteDriverSession, draft: SqliteTableTransferBatchDraft, control: SqliteTableBrowseControl) {
  if (!driver.copySourceIdentity) throw Error('SQLite 视图迁移缺少已核验的只读来源');
  const parents = new Map(draft.parentTables?.map(pair => [fold(pair.source), pair]));
  const pairs = [...draft.tables, ...(draft.views ?? []), ...[...parents.values()].map(({ source, target }) => ({ source, name: target }))];
  const bindings = new Map(pairs.map(({ source, name }) => [fold(source), name]));
  const destinations = new Set(pairs.map(({ name }) => fold(name)));
  const external = new Map<string, { source: string; target: string; pairedTable: boolean }>();
  const views: SqliteTransferView[] = [];
  const signature = createHash('sha256');
  let bytes = 0;
  for (const { source, name } of draft.views ?? []) {
    const rows = await read(driver, `SELECT ${sqliteExactTextProjection('sql')} FROM ${sqliteCopySourceSchema}.sqlite_schema
      WHERE type='view' AND name=? COLLATE BINARY LIMIT 2`, [source], 2, control);
    const definition = rows[0]?.[0];
    if (rows.length !== 1 || typeof definition !== 'string') throw Error(`SQLite 来源缺少普通视图「${source}」`);
    const sql = bindSqliteViewDefinition(definition, source, name, query => remapSqliteViewQuery(query, relation => {
      if (fold(relation.database) !== 'main') throw Error(`视图「${source}」的依赖须位于来源主库`);
      const key = fold(relation.table), bound = bindings.get(key);
      const parent = parents.get(key);
      if (bound !== undefined && !parent) return bound;
      if (bound === undefined && destinations.has(key)) throw Error(`视图「${source}」的依赖「${relation.table}」须加入本批配对`);
      external.set(key, { source: relation.table, target: bound ?? relation.table, pairedTable: !!parent });
      if (external.size > limits.objects) throw Error('SQLite 视图依赖超过批量迁移预算');
      return bound ?? relation.table;
    }));
    bytes += Buffer.byteLength(sql);
    if (bytes > limits.definitionBytes) throw Error('SQLite 批量视图定义超过复制预算');
    const columns = await readViewColumns(driver, source, control, sqliteCopySourceSchema);
    signature.update(JSON.stringify([source, definition, sql, columns]) + '\n');
    views.push({ source, name, sql, columns });
  }
  if (external.size) {
    const names = [...new Set([...external.values()].flatMap(({ source, target }) => [fold(source), fold(target)]))];
    const rows = await read(driver, `SELECT schema,type,name FROM pragma_table_list
      WHERE schema IN ('main',?) AND name COLLATE NOCASE IN (${names.map(() => '?').join(',')})`,
    [sqliteCopySourceSchema, ...names], names.length * 2, control);
    const kinds = new Map(rows.map(([schema, type, name]) => [`${schema}.${fold(String(name))}`, type]));
    for (const [key, pair] of external) {
      const source = kinds.get(`${sqliteCopySourceSchema}.${key}`), target = kinds.get(`main.${fold(pair.target)}`);
      if (pair.pairedTable && (source !== 'table' || target !== 'table'))
        throw Error(`视图依赖「${pair.source} → ${pair.target}」须配对为两端已有普通表`);
      if ((source !== 'table' && source !== 'view') || source !== target)
        throw Error(`请将视图依赖「${pair.source}」加入本批配对，或在目标库准备同名同类型对象`);
    }
  }
  return { views, sourceKey: signature.digest('hex') };
}

/** 视图可在依赖尚未就位时创建，全部就位后再编译并回读定义及原生输出列。 */
export async function verifySqliteTransferView(driver: SqliteDriverSession, view: SqliteTransferView, control: SqliteTableBrowseControl) {
  const rows = await read(driver, `SELECT ${sqliteExactTextProjection('sql')} FROM main.sqlite_schema
    WHERE type='view' AND name=? COLLATE BINARY AND tbl_name=name COLLATE BINARY LIMIT 2`, [view.name], 2, control);
  const definition = rows[0]?.[0];
  if (rows.length !== 1 || typeof definition !== 'string' || bindSqliteViewDefinition(definition, view.name, view.name) !== view.sql)
    throw Error(`SQLite 目标视图「${view.name}」定义与预览不一致`);
  const result = await read(driver, `SELECT * FROM main.${quote(view.name)} LIMIT 0`, [], 1, control);
  if (result.length || JSON.stringify(await readViewColumns(driver, view.name, control)) !== JSON.stringify(view.columns))
    throw Error(`SQLite 目标视图「${view.name}」的输出列与来源不一致`);
}
