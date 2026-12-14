import type { SqliteDriverSession } from '../engine/sqlite/session';
import { foldSqliteCompletionName as fold } from '../shared/sqliteCompletion';
import { sqliteViewDraftQuery } from '../shared/sqliteObjects';
import type { SqliteTransferDependenciesInput, SqliteTransferDependenciesOutput } from '../shared/sqliteTableCreate';
import { sqliteViewReferences } from '../shared/viewReferences';
import { readSqliteRelationshipTable } from './sqliteRelationships';
import { readSqliteSchemaRows as read, sqliteSchemaExportLimits as limits } from './sqliteSchemaExport';
import { sqliteExactTextProjection, withSqliteReadSnapshot, type SqliteTableBrowseControl } from './sqliteTableBrowse';

/** 核对表、视图和索引共享的名称空间。虚拟表及影子表只能占名，不能自动补建。 */
export async function readSqliteTransferDependencies(driver: SqliteDriverSession, input: SqliteTransferDependenciesInput,
  control: SqliteTableBrowseControl): Promise<SqliteTransferDependenciesOutput> {
  if (!driver.readOnly) throw Error('SQLite 传输依赖需要独立只读连接');
  if (input.purpose === 'catalogue') {
    const rows = await read(driver, `SELECT ${sqliteExactTextProjection('s.name')},
      CASE WHEN s.type='table' AND p.type='table' THEN 'table' WHEN s.type='view' THEN 'view' ELSE 'occupied' END
      FROM main.sqlite_schema s LEFT JOIN pragma_table_list p ON p.schema='main' AND p.name=s.name COLLATE BINARY
      WHERE s.type IN ('table','view','index') AND substr(s.name,1,7) <> 'sqlite_' COLLATE NOCASE
      ORDER BY s.name COLLATE BINARY LIMIT 10001`, [], 10001, control);
    if (rows.length > 10000) throw Error('SQLite 传输对象目录超过 10000 项');
    return { purpose: input.purpose, entries: rows.map(([name, kind]) => {
      if (typeof name !== 'string' || (kind !== 'table' && kind !== 'view' && kind !== 'occupied')) throw Error('SQLite 传输对象目录无效');
      return { name, kind };
    }) };
  }
  return withSqliteReadSnapshot(driver, control, async () => {
    const entries: Extract<SqliteTransferDependenciesOutput, { purpose: 'references' }>['entries'] = [];
    let bytes = 0;
    for (const object of input.objects) {
      const { name, kind } = object;
      if (kind === 'table') {
        const metadata = await readSqliteRelationshipTable(driver, name, control);
        entries.push({ ...object, references: [...new Set(metadata.foreignKeys.map(key => key.referencedTable))] });
        continue;
      }
      const rows = await read(driver, `SELECT CASE WHEN length(CAST(sql AS BLOB)) <= ${limits.definitionBytes}
        THEN ${sqliteExactTextProjection('sql')} END FROM main.sqlite_schema WHERE type='view' AND name=? COLLATE BINARY LIMIT 2`, [name], 2, control);
      const definition = rows[0]?.[0];
      if (rows.length !== 1 || typeof definition !== 'string') throw Error(`SQLite 视图「${name}」缺少可读取的定义`);
      bytes += Buffer.byteLength(definition);
      if (bytes > limits.definitionBytes) throw Error('SQLite 批量视图定义超出依赖读取预算');
      const references = sqliteViewReferences(sqliteViewDraftQuery(definition, name).query);
      if (references.some(ref => fold(ref.database) !== 'main')) throw Error(`SQLite 视图「${name}」的依赖须位于来源主库`);
      const names = [...new Set(references.map(ref => ref.table))];
      if (names.length > limits.objects) throw Error(`SQLite 视图「${name}」的依赖超过读取预算`);
      entries.push({ ...object, references: names });
    }
    return { purpose: input.purpose, entries };
  });
}
