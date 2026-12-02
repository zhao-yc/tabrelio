import { createHash } from 'node:crypto';
import type { SqliteDriverSession } from '../engine/sqlite/session';
import { sqliteCopySourceSchema, type SqliteValue } from '../engine/sqlite/protocol';
import { sqliteTableAppendLimits as limits, type SqliteTableAppendDraft } from '../shared/sqliteTableCreate';
import { readSqliteSchemaRows as read } from './sqliteSchemaExport';
import { quoteSqliteIdentifier as quote, readSqliteTableCatalogue, type SqliteTableBrowseControl } from './sqliteTableBrowse';

export class SqliteAppendMismatch extends Error {}
const fold = (value: string) => value.replace(/[A-Z]/g, letter => letter.toLowerCase());
const qualify = (schema: string, table: string) => schema + '.' + quote(table);
/** 文本按数据库编码字节比较，显式类型用于区分相同字节的TEXT与BLOB。 */
const project = (names: string[]) => names.map(quote).flatMap(column => [
  `typeof(${column})`, `CASE WHEN typeof(${column})='text' THEN CAST(${column} AS BLOB) ELSE ${column} END`,
]).join(', ');

interface AppendTable {
  source: string;
  target: string;
  select: string;
  sql: string;
  insertAt: number;
  rows: number;
}

/** 编译已有普通表的列配对。触发器会改变RETURNING之外的状态，带触发器的目标不能进入此流程。 */
export async function prepareSqliteAppend(driver: SqliteDriverSession, input: SqliteTableAppendDraft, control: SqliteTableBrowseControl) {
  if (!driver.copySourceIdentity) throw Error('SQLite 追加缺少已核验的只读来源');
  const sql = ['PRAGMA defer_foreign_keys = ON'];
  const tables: AppendTable[] = [];
  const fingerprints: unknown[] = [await read(driver, 'PRAGMA ' + sqliteCopySourceSchema + '.schema_version', [], 1, control)];
  let total = 0;
  for (const pair of input.tables) {
    const from = qualify(sqliteCopySourceSchema, pair.source), into = qualify('main', pair.name);
    const relation = await read(driver, `SELECT schema,name FROM pragma_table_list WHERE type='table' AND
      (schema='${sqliteCopySourceSchema}' AND name=? COLLATE BINARY OR schema='main' AND name=? COLLATE BINARY)`, [pair.source, pair.name], 2, control);
    if (relation.length !== 2) throw Error('SQLite 追加的来源和目标必须是普通表');
    if ((await read(driver, "SELECT 1 FROM main.sqlite_schema WHERE type='trigger' AND tbl_name=? COLLATE NOCASE LIMIT 1", [pair.name], 1, control)).length)
      throw Error('目标表存在触发器，无法核对仅追加所选记录的结果');
    const source = await readSqliteTableCatalogue(driver, pair.source, control, sqliteCopySourceSchema);
    const target = await readSqliteTableCatalogue(driver, pair.name, control);
    const sourceNames = new Map(source.columns.map(column => [fold(column.name), column.name]));
    const targetNames = new Map(target.columns.filter(column => !column.generated).map(column => [fold(column.name), column.name]));
    const mapping = pair.columns ?? source.columns.filter(column => !column.generated).map(column => ({ source: column.name, name: column.name }));
    if (!mapping.length || mapping.length > limits.columns) throw Error(`每张 SQLite 表须映射 1 至 ${limits.columns} 个字段`);
    const mapped = mapping.map(({ source, name }) => {
      const left = sourceNames.get(fold(source)), right = targetNames.get(fold(name));
      if (!left || !right) throw Error(`字段映射不可用：${source} → ${name}。请核对来源字段和可写目标字段`);
      return { left, right };
    });
    const count = (await read(driver, 'SELECT CAST(count(*) AS TEXT) FROM (SELECT 1 FROM ' + from + ' LIMIT ' + (limits.rows + 1) + ')', [], 1, control))[0]?.[0];
    if (typeof count !== 'string' || !/^\d+$/.test(count) || (total += Number(count)) > limits.rows)
      throw Error(`单批 SQLite 追加最多 ${limits.rows} 行`);
    const left = mapped.map(column => column.left), right = mapped.map(column => column.right);
    const insert = `INSERT OR ABORT INTO ${into} (${right.map(quote).join(', ')}) SELECT ${left.map(quote).join(', ')} FROM ${from} RETURNING ${project(right)}`;
    tables.push({ source: pair.source, target: pair.name, select: `SELECT ${project(left)} FROM ${from}`, sql: insert, insertAt: sql.length, rows: Number(count) });
    sql.push(insert);
    fingerprints.push([source.schemaKey, target.schemaKey, mapped, count]);
  }
  return { compiled: { sql, storedSql: [] }, sourceKey: createHash('sha256').update(JSON.stringify(fingerprints)).digest('hex'), tables };
}

/** RETURNING顺序无约定，按精确原生值以多重集合核对全部行。只核当前批次，不扫描目标旧记录。 */
export async function runSqliteVerifiedAppend(driver: SqliteDriverSession, table: AppendTable, control: SqliteTableBrowseControl) {
  const rows = new Map<string, number>();
  const key = (values: SqliteValue[]) => JSON.stringify(values);
  const capture = (values: SqliteValue[]) => { const identity = key(values); rows.set(identity, (rows.get(identity) ?? 0) + 1); };
  const options = { parameters: [], maxRows: Math.max(1, table.rows), maxBytes: limits.resultBytes };
  const source = await driver.execute(table.select, { ...options, onBatch: ({ rows }) => { control.check(); rows.forEach(capture); } });
  if (source.statements.length !== 1 || source.statements[0].truncated || source.statements[0].rows !== table.rows)
    throw new SqliteAppendMismatch('SQLite 来源记录已变化或超过追加校验预算');
  control.check();
  let matches = true;
  const result = await driver.execute(table.sql, { ...options, onBatch: batch => {
    control.check();
    for (const row of batch.rows) {
      const identity = key(row), count = rows.get(identity);
      if (!count) matches = false;
      else if (count === 1) rows.delete(identity);
      else rows.set(identity, count - 1);
    }
  } });
  const facts = result.statements[0];
  return { result, matches: matches && rows.size === 0 && facts?.rows === table.rows && facts.changes === String(table.rows) };
}
