import { createHash } from 'node:crypto';
import type { SqliteDriverSession } from '../engine/sqlite/session';
import { sqliteCopyScopeDigestExpression } from '../engine/sqlite/copyScopeDigest';
import { sqliteCopySourceSchema, type SqliteValue } from '../engine/sqlite/protocol';
import { bindSqliteTriggerDefinition } from '../shared/sqliteObjects';
import { sqliteTableCopyBatchStatements, sqliteTableCopySingleStatements, sqliteTableCopyTriggerLimit, sqliteTableCreateLimits as limits, type SqliteTableCopyBatchDraft, type SqliteTableCopyDraft, type SqliteTransferSourceFilter } from '../shared/sqliteTableCreate';
import { readSqliteSchemaRows as read, rewriteSqliteCopyDefinition, sqliteSchemaExportLimits } from './sqliteSchemaExport';
import { buildSqliteTransferPredicate, quoteSqliteIdentifier as quote, readSqliteTableCatalogue, sqliteExactTextProjection, type SqliteTableBrowseControl } from './sqliteTableBrowse';
import { verifySqliteCopyParents } from './sqliteTableCopyParents';

type SqliteCopyDraft = SqliteTableCopyDraft & { sourceFilter?: SqliteTransferSourceFilter };
type SourceScope = ReturnType<typeof buildSqliteTransferPredicate>;
type CopyScope = { fields: string[]; rows: string; digest: string };
export class SqliteTableCopyDataError extends Error {}
export type SqliteCopyBatch = SqliteTableCopyBatchDraft;
const fold = (name: string) => name.replace(/[A-Z]/g, letter => letter.toLowerCase());
const sourceSchema = (copy: SqliteCopyDraft) => copy.sourceConnectionId ? sqliteCopySourceSchema : 'main';
const qualified = (name: string, schema = 'main') => schema + '.' + quote(name);
const sourceFrom = (copy: SqliteCopyDraft, predicate?: SourceScope) => qualified(copy.source, sourceSchema(copy)) +
  (predicate ? ' AS s WHERE ' + predicate.sql : '');

/** 只取单个摘要，避免传输原始记录或限制可复制范围的累计返回字节。 */
async function readCopyScope(driver: SqliteDriverSession, from: string, fields: string[], parameters: SqliteValue[], control: SqliteTableBrowseControl): Promise<CopyScope> {
  const [[summary] = []] = await read(driver, 'SELECT ' + sqliteCopyScopeDigestExpression(fields) + ' FROM ' + from, parameters, 1, control);
  const match = typeof summary === 'string' && /^(0|[1-9][0-9]{0,18}):([0-9a-f]{64})$/.exec(summary);
  if (!match) throw new SqliteTableCopyDataError('SQLite 复制范围的行数与摘要无法确认');
  return { fields, rows: match[1], digest: match[2] };
}

/** 从当前事务的原生目录生成复制计划，普通列及可访问的隐式 rowid 始终在 SQLite 内传递。 */
export async function prepareSqliteTableCopy(driver: SqliteDriverSession, copy: SqliteCopyDraft, control: SqliteTableBrowseControl, bindings?: ReadonlyMap<string, string>) {
  const { source, name, mode } = copy, schema = sourceSchema(copy);
  if (copy.sourceConnectionId && !driver.copySourceIdentity) throw Error('SQLite 复制缺少已核验的只读来源');
  const info = await read(driver, `SELECT type,CAST(wr AS TEXT) FROM pragma_table_list WHERE schema='${schema}' AND name=? COLLATE BINARY LIMIT 2`, [source], 2, control);
  if (info.length !== 1 || info[0][0] !== 'table' || !['0', '1'].includes(String(info[0][1]))) throw Error('SQLite复制仅支持主库普通表');
  const catalogue = await readSqliteTableCatalogue(driver, source, control, schema);
  const indexes = await read(driver, `SELECT ${sqliteExactTextProjection('name')},${sqliteExactTextProjection('sql')}
    FROM ${schema}.sqlite_schema WHERE tbl_name=? COLLATE BINARY AND type='index' AND sql IS NOT NULL ORDER BY name LIMIT ${limits.indexes + 1}`, [source], limits.indexes + 1, control);
  const [detail] = await read(driver, `SELECT ${sqliteExactTextProjection('sql')},CAST(rootpage AS TEXT),
    CAST((SELECT COUNT(DISTINCT id) FROM pragma_foreign_key_list(?,'${schema}') WHERE "table"=? COLLATE NOCASE) AS TEXT),
    CAST(EXISTS(SELECT 1 FROM pragma_index_list(?,'${schema}') WHERE origin='pk') AS TEXT),
    CAST(EXISTS(SELECT 1 FROM pragma_foreign_key_list(?,'${schema}') WHERE "table"<>? COLLATE NOCASE) AS TEXT)
    FROM ${schema}.sqlite_schema WHERE name=? COLLATE BINARY AND type='table' LIMIT 2`, [source, source, source, source, source, source], 2, control);
  if (catalogue.kind !== 'table' || !detail || detail[0] !== catalogue.schemaSql || typeof detail[1] !== 'string' ||
      !['0', '1'].includes(String(detail[3])) || indexes.length > limits.indexes) throw Error('SQLite表和索引定义不完整或超过复制预算');
  const table = rewriteSqliteCopyDefinition(catalogue.schemaSql, 'table', source, source, name, name, bindings);
  if (String(table.selfReferences) !== detail[2]) throw Error('SQLite自引用外键无法准确改写');
  if (bindings) {
    const keys = await read(driver, 'SELECT "table" FROM pragma_foreign_key_list(?, ?) GROUP BY id, "table"',
      [source, schema], sqliteSchemaExportLimits.objects, control);
    const names = keys.map(([key]) => {
      if (typeof key !== 'string' || !bindings.has(fold(key))) throw Error('请将外键引用的来源表加入本批 SQLite 传输，或配对已有目标父表');
      return fold(key);
    });
    if (JSON.stringify(names.sort()) !== JSON.stringify([...table.references].sort())) throw Error('无法核对 SQLite 批内全部外键引用');
  } else if (copy.sourceConnectionId && detail[4] !== '0') throw Error('SQLite 跨文件单表复制不能自动重新绑定外部表的外键');
  let bytes = Buffer.byteLength(catalogue.schemaSql);
  const definitions = [table, ...indexes.map(([original, sql], index) => {
    if (typeof original !== 'string' || typeof sql !== 'string') throw Error('SQLite索引目录无效');
    bytes += Buffer.byteLength(sql);
    if (bytes > sqliteSchemaExportLimits.definitionBytes) throw Error('SQLite表和索引定义超过复制预算');
    const suffix = createHash('sha256').update(fold(name)).digest('hex').slice(0, 20) + '_' + (index + 1);
    return rewriteSqliteCopyDefinition(sql, 'index', original, source, name, 'idx_copy_' + suffix);
  })];
  const sql = definitions.map(definition => definition.sql);
  const predicate = copy.sourceFilter && buildSqliteTransferPredicate(copy.sourceFilter, catalogue.columns);
  let scope: CopyScope | undefined;
  if (mode === 'data') {
    const columns = catalogue.columns.filter(column => !column.generated).map(column => column.name);
    const primary = catalogue.xinfo.filter(column => typeof column[5] === 'object' && column[5]?.type === 'integer' && column[5].value !== '0');
    const alias = primary.length === 1 && typeof primary[0][2] === 'string' && fold(primary[0][2]) === 'integer' && detail[3] === '0';
    if (info[0][1] === '0' && !alias) {
      const occupied = new Set(catalogue.columns.map(column => fold(column.name)));
      const rowid = ['rowid', '_rowid_', 'oid'].find(candidate => !occupied.has(candidate));
      if (!rowid) throw Error('SQLite来源的全部 rowid 别名已被字段覆盖，仅可复制结构');
      columns.unshift(rowid);
    }
    const fields = columns.map(quote), selected = fields.join(', '), from = sourceFrom(copy, predicate);
    sql.push(`INSERT OR ABORT INTO ${qualified(name)} (${selected}) SELECT ${selected} FROM ${from}`);
    if (predicate) scope = await readCopyScope(driver, from, fields, predicate.parameters, control);
  }
  return {
    sql, storedSql: definitions.map(definition => definition.stored), predicate, scope,
    sourceKey: createHash('sha256').update(JSON.stringify([catalogue.schemaKey, detail[1], info[0][1], indexes,
      scope && [scope.rows, scope.digest],
      ...(copy.sourceConnectionId ? await read(driver, `PRAGMA ${schema}.schema_version`, [], 1, control) : [])])).digest('hex'),
  };
}

/** 保留目录中的安装顺序。只重绑 ON，正文引用交给目标库在事务中编译。 */
async function prepareSqliteCopyTriggers(driver: SqliteDriverSession, tables: readonly SqliteCopyDraft[], control: SqliteTableBrowseControl) {
  // sqlite_schema.tbl_name 保留 CREATE TRIGGER 的 ON 拼写，SQLite 匹配表名时折叠 ASCII。
  const schema = sourceSchema(tables[0]);
  const targets = new Map(tables.map(({ source, name }) => [fold(source), name]));
  const sources = [...targets.keys()];
  const maximum = sqliteTableCopyTriggerLimit + 1;
  const rows = await read(driver, `SELECT ${sqliteExactTextProjection('name')},${sqliteExactTextProjection('tbl_name')},${sqliteExactTextProjection('sql')}
    FROM ${schema}.sqlite_schema WHERE type='trigger' AND tbl_name COLLATE NOCASE IN (${sources.map(() => '?').join(',')})
    ORDER BY rowid LIMIT ${maximum}`, sources, maximum, control);
  if (rows.length >= maximum) throw Error(`SQLite 一次复制最多支持 ${sqliteTableCopyTriggerLimit} 个触发器`);
  return rows.map(([name, source, definition]) => {
    const table = typeof source === 'string' ? targets.get(fold(source)) : undefined;
    if (typeof name !== 'string' || typeof source !== 'string' || typeof definition !== 'string' || table === undefined)
      throw Error('SQLite 来源触发器目录不完整');
    // 同文件的触发器共享命名空间，按目标表和原触发器名称生成稳定的新名称。
    const target = schema === 'main'
      ? 'trg_copy_' + createHash('sha256').update(JSON.stringify([fold(table), fold(name)])).digest('hex').slice(0, 20) : name;
    const sql = bindSqliteTriggerDefinition(definition, { name, table: source }, { name: target, table }).trimEnd().replace(/;$/, '');
    return { type: 'trigger' as const, name: target, table, sql };
  });
}

/** 先建表和索引，再传递原生行，最后安装触发器，避免历史数据触发目标端业务逻辑。 */
export async function prepareSqliteCopyGroup(driver: SqliteDriverSession, input: SqliteTableCopyDraft | SqliteCopyBatch,
  control: SqliteTableBrowseControl, options: { deferParents?: boolean; foreignKeysDisabled?: boolean } = {}) {
  const batch = 'tables' in input;
  const drafts: SqliteCopyDraft[] = batch ? input.tables.map(pair => ({ ...pair, sourceConnectionId: input.sourceConnectionId, mode: pair.mode ?? input.mode })) : [input];
  const bindings = batch || input.parentTables ? new Map(drafts.map(({ source, name }) => [fold(source), name])) : undefined;
  for (const pair of input.parentTables ?? []) bindings!.set(fold(pair.source), pair.target);
  const deferForeignKeys = !options.foreignKeysDisabled && batch && drafts.some(draft => draft.mode === 'data');
  const sql: string[] = deferForeignKeys ? ['PRAGMA defer_foreign_keys = ON'] : [];
  const storedSql: ({ type: 'table' | 'index'; name: string; sql: string; table?: string })[] = [];
  const inserts: string[] = [], fingerprints: [SqliteCopyDraft['mode'], string][] = [];
  const scopes: { predicate?: SourceScope; scope?: CopyScope; insertOffset?: number }[] = [];
  for (const draft of drafts) {
    const plan = await prepareSqliteTableCopy(driver, draft, control, bindings);
    const insertOffset = draft.mode === 'data' ? inserts.push(plan.sql.at(-1)!) - 1 : undefined;
    scopes.push({ predicate: plan.predicate, scope: plan.scope, insertOffset });
    sql.push(...plan.sql.slice(0, plan.storedSql.length));
    storedSql.push(...plan.storedSql.map(item => batch ? { ...item, table: draft.name } : item));
    fingerprints.push([draft.mode, plan.sourceKey]);
  }
  const firstInsert = sql.length;
  sql.push(...inserts);
  const triggers = input.includeTriggers ? await prepareSqliteCopyTriggers(driver, drafts, control) : [];
  sql.push(...triggers.map(trigger => trigger.sql));
  const definitions = [...storedSql, ...triggers];
  const maxStatements = batch ? sqliteTableCopyBatchStatements : sqliteTableCopySingleStatements;
  if ((batch || input.includeTriggers) && (sql.length > maxStatements || Buffer.byteLength(JSON.stringify(definitions)) > sqliteSchemaExportLimits.definitionBytes))
    throw Error('SQLite 复制定义超过预览预算');
  const parameters: Record<number, SqliteValue[]> = {};
  const tables = scopes.map(({ insertOffset, predicate, scope }, index) => {
    const insertAt = insertOffset === undefined ? undefined : firstInsert + insertOffset;
    if (insertAt !== undefined && predicate?.parameters.length) parameters[insertAt] = predicate.parameters;
    return { draft: drafts[index], scope, insertAt };
  });
  const parents = input.parentTables && !options.deferParents ? await verifySqliteCopyParents(driver, drafts.map(draft => draft.source), input.parentTables, control) : [];
  return { compiled: { sql, storedSql: definitions, parameters }, sourceKey: createHash('sha256').update(JSON.stringify([fingerprints, parents, triggers])).digest('hex'),
    parents, tables, firstInsert, deferForeignKeys };
}

/** 复核两端行数以及本批原生写入回执，避免约束策略或异常表定义留下部分副本。 */
export async function verifySqliteTableCopy(driver: SqliteDriverSession, copy: SqliteCopyDraft, copiedRows: string | undefined, control: SqliteTableBrowseControl, scope?: CopyScope): Promise<void> {
  if (scope) {
    const actual = await readCopyScope(driver, qualified(copy.name), scope.fields, [], control);
    if (copiedRows !== scope.rows || actual.rows !== scope.rows || actual.digest !== scope.digest)
      throw new SqliteTableCopyDataError('SQLite 副本的行数或内容与预览的筛选记录不一致');
    return;
  }
  const select = (from: string) => '(SELECT CAST(count(*) AS TEXT) FROM ' + from + ')';
  const rows = await read(driver, 'SELECT ' + select(qualified(copy.name)) + (copy.mode === 'data' ? ', ' + select(sourceFrom(copy)) : ''), [], 1, control);
  if (rows.length !== 1 || (copy.mode === 'data' ? copiedRows === undefined || rows[0][0] !== copiedRows || rows[0][1] !== copiedRows : rows[0][0] !== '0'))
    throw Error('SQLite实际副本行数与本次复制回执不同，未提交');
}
