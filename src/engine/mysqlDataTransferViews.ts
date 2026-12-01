import type { ResultSetHeader } from 'mysql2';
import { mysqlCanonicalViewHeader } from '../shared/mysqlViewFile';
import { readViewReferences, type ViewRelation } from '../shared/viewReferences';
import { mysqlDataTransferLimits, type MysqlDataTransferEndpoint } from '../shared/mysqlDataTransfer';
import type { TableDefinitionContext } from '../shared/tableColumnPatches';
import { completionQuery } from './completionQuery';
import { identifier, qualified } from './sql';
import { structureTaskQuery, type StructureTaskContext } from './structureDefinition';
import { tableDefinitionTokens } from './tableColumnDefinition';
import { renameViewLimits, tableRenameShowViewBody } from './tableRenameViewDependencies';

const mode = { ansiQuotes: false, noBackslashEscapes: false };
const nameToken = (token: ReturnType<typeof tableDefinitionTokens>[number] | undefined) => token?.kind === 'identifier' || token?.kind === 'word';
const collationName = /^utf8mb4_[A-Za-z0-9_]{1,240}$/;
type ViewColumn = { name: string; type: string; collation: string | null; nullable: string };
type Relation = { kind: 'BASE TABLE' | 'VIEW'; columns: ViewColumn[] };
type CanonicalHeader = ReturnType<typeof mysqlCanonicalViewHeader>;
type ViewHeader = Omit<CanonicalHeader, 'account'>;
interface ViewDefinition { name: string; body: string; header: ViewHeader; collation: string; definer: string;
  account: NonNullable<CanonicalHeader['account']>; columns: ViewColumn[]; }
interface ViewPlan extends ViewDefinition { sourceName: string; sql: string; before?: ViewDefinition; currentSql?: string; same?: true; blocked?: string; }
export interface TransferViewSource { definitions: ViewDefinition[]; dependencies: [string, Relation][]; }

const query = <T>(context: StructureTaskContext, sql: string, values: string[]) => completionQuery<T[]>(context.managed, context, sql, values);

/** 名称和列必须来自同一目标库；仅返回定义元数据，预览不会运行视图查询。 */
async function readRelation(context: StructureTaskContext, database: string, name: string): Promise<Relation> {
  const values = [database, name];
  const { rows: objects } = await query<{ kind: string }>(context,
    'SELECT TABLE_TYPE AS kind FROM information_schema.TABLES WHERE BINARY TABLE_SCHEMA = BINARY ? AND BINARY TABLE_NAME = BINARY ? LIMIT 2', values);
  const kind = objects[0]?.kind;
  if (objects.length !== 1 || !(kind === 'BASE TABLE' || kind === 'VIEW')) throw Error('未找到可读取的依赖对象「' + name + '」');
  const { rows: columns } = await query<ViewColumn>(context, 'SELECT COLUMN_NAME AS name, COLUMN_TYPE AS type, COLLATION_NAME AS collation, ' +
    'IS_NULLABLE AS nullable FROM information_schema.COLUMNS WHERE BINARY TABLE_SCHEMA = BINARY ? AND BINARY TABLE_NAME = BINARY ? ' +
    'ORDER BY ORDINAL_POSITION LIMIT 1025', values);
  if (!columns.length || columns.length > 1024 || new Set(columns.map(column => column.name)).size !== columns.length) throw Error('对象「' + name + '」的列目录不完整');
  return { kind, columns: columns.map(({ name, type, collation, nullable }) => ({ name, type, collation, nullable })) };
}

async function readView(context: StructureTaskContext, database: string, name: string, definitionContext: TableDefinitionContext): Promise<ViewDefinition> {
  const { rows: definitions } = await query<{ body: string; charset: string; collation: string; definer: string; security: string; checkOption: string }>(context,
    'SELECT CASE WHEN OCTET_LENGTH(VIEW_DEFINITION) <= ' + renameViewLimits.definitionBytes + ' THEN VIEW_DEFINITION END AS body, ' +
    'CHARACTER_SET_CLIENT AS charset, COLLATION_CONNECTION AS collation, DEFINER AS definer, SECURITY_TYPE AS security, CHECK_OPTION AS checkOption ' +
    'FROM information_schema.VIEWS WHERE BINARY TABLE_SCHEMA = BINARY ? AND BINARY TABLE_NAME = BINARY ? LIMIT 2', [database, name]);
  const fact = definitions[0];
  if (definitions.length !== 1 || typeof fact.body !== 'string' || !fact.body || fact.charset !== 'utf8mb4' || !collationName.test(fact.collation) ||
      typeof fact.definer !== 'string' || !fact.definer)
    throw Error('视图「' + name + '」需要完整的 UTF-8 原生定义');
  const { rows } = await structureTaskQuery<Record<string, unknown>[]>(context, 'SHOW CREATE VIEW ' + qualified(database, name));
  const raw = rows[0]?.['Create View'];
  if (rows.length !== 1 || rows[0].View !== name || typeof raw !== 'string' || rows[0].character_set_client !== fact.charset ||
      rows[0].collation_connection !== fact.collation)
    throw Error('视图「' + name + '」的 SHOW 定义与目录不一致');
  const { account, ...header } = mysqlCanonicalViewHeader(raw, database, name, definitionContext.mode.ansiQuotes);
  if (!account || account.user + '@' + account.host !== fact.definer || header.security !== fact.security || header.check !== fact.checkOption)
    throw Error('视图「' + name + '」的定义者、安全或检查选项无法核对');
  const relation = await readRelation(context, database, name);
  if (relation.kind !== 'VIEW') throw Error('视图「' + name + '」已变化');
  const result = { name, body: fact.body.trim(), header, collation: fact.collation, definer: fact.definer, account, columns: relation.columns };
  const shown = tableRenameShowViewBody(raw, { database, table: name }, definitionContext);
  if (shown !== result.body && viewSignature({ ...result, body: shown }, database, definitionContext) !== viewSignature(result, database, definitionContext))
    throw Error('视图「' + name + '」的 SHOW 正文与目录不一致');
  return result;
}

async function readViewContext(context: StructureTaskContext): Promise<TableDefinitionContext> {
  const dialect = context.managed.status.dialect;
  if (dialect !== 'mysql' && dialect !== 'mariadb') throw Error('视图迁移需要 MySQL 或 MariaDB');
  await structureTaskQuery(context, 'SET SESSION sql_quote_show_create = 1');
  const { rows } = await structureTaskQuery<{ sqlMode: string }[]>(context, 'SELECT @@SESSION.sql_mode AS sqlMode');
  if (rows.length !== 1 || typeof rows[0].sqlMode !== 'string') throw Error('无法核对视图读取会话的 SQL 模式');
  return { dialect, mode: { ...mode, ansiQuotes: rows[0].sqlMode.split(',').includes('ANSI_QUOTES') } };
}

export async function readTransferViews(context: StructureTaskContext, database: string, views: readonly string[], tables: readonly string[]): Promise<TransferViewSource> {
  const definitions: ViewDefinition[] = [], dependencies = new Map<string, Relation>();
  if (!views.length) return { definitions, dependencies: [] };
  const dialect = await readViewContext(context);
  const selected = new Set([...tables, ...views]);
  const related = new Set<string>();
  let bytes = 0;
  const enforceBytes = (value: unknown) => {
    bytes += Buffer.byteLength(JSON.stringify(value));
    if (bytes > mysqlDataTransferLimits.definitionBytes) throw Error('视图及其依赖定义超过 2 MiB');
  };
  for (const name of views) {
    const view = await readView(context, database, name, dialect);
    enforceBytes(view);
    definitions.push(view);
    const { references } = viewBody(view.body, database, dialect);
    for (const reference of references) {
      if (reference.database !== database) throw Error('视图「' + name + '」引用其它库，需先迁移其库外依赖');
      if (!selected.has(reference.table)) related.add(reference.table);
    }
    if (related.size > 128) throw Error('本批视图的已有依赖超过 128 个');
  }
  for (const name of [...related].sort()) {
    const relation = await readRelation(context, database, name);
    enforceBytes(relation);
    dependencies.set(name, relation);
  }
  for (const view of definitions) {
    if (JSON.stringify(view) !== JSON.stringify(await readView(context, database, view.name, dialect))) throw Error('读取期间来源视图已变化');
  }
  return { definitions, dependencies: [...dependencies] };
}

function viewBody(body: string, database: string, context: TableDefinitionContext) {
  const tokens = tableDefinitionTokens(body, { ...context, mode }), relations: ViewRelation[] = [];
  const references = readViewReferences(tokens, database, relation => relations.push(relation));
  // 迁移表和视图，遇到存储函数或无法安全归属的代码限定名时停止，避免绑定到源库程序。
  if (tokens.some((token, i) => nameToken(token) && tokens[i + 1]?.value === '(' &&
      (tokens[i - 1]?.value === '.' || token.kind === 'identifier') && !relations.some(relation => relation.end === i + 1)))
    throw Error('视图包含无法迁移的存储函数或调用');
  return { tokens, relations, references };
}

/** 按解析器报告的关系范围重定位，文字常量、CTE 与表达式中的别名不做全局替换。 */
function relocateView(view: ViewDefinition, source: string, target: string, names: ReadonlyMap<string, string>, context: TableDefinitionContext, normalize = false) {
  const { tokens, relations, references } = viewBody(view.body, source, context);
  const edits = relations.map(relation => {
    const dest = names.get(relation.table) ?? relation.table;
    const alias = !relation.alias && dest !== relation.table ? ' ' + identifier(relation.table) : '';
    return { start: tokens[relation.start].start, end: tokens[relation.end - 1].end, sql: qualified(target, dest) + alias };
  });
  const relationStarts = new Set(relations.map(relation => relation.start));
  const referenced = new Set(references.map(reference => reference.table));
  const aliases = new Set(relations.flatMap(relation => relation.alias ? [relation.alias] : []));
  for (const [i, token] of tokens.entries()) {
    if (relationStarts.has(i) || !nameToken(token) || tokens[i + 1]?.kind !== 'symbol' || tokens[i + 1].value !== '.' ||
        !nameToken(tokens[i + 2]) || tokens[i + 3]?.kind !== 'symbol' || tokens[i + 3].value !== '.') continue;
    const name = tokens[i + 2].value;
    if (token.value !== source || !referenced.has(name) && !aliases.has(name))
      throw Error('视图「' + view.name + '」含无法重定位的限定列 ' + qualified(token.value, name));
    edits.push({ start: token.start, end: tokens[i + 2].end, sql: normalize ? identifier(name) : qualified(target, name) });
  }
  let body = view.body;
  for (const edit of edits.sort((a, b) => b.start - a.start)) body = body.slice(0, edit.start) + edit.sql + body.slice(edit.end);
  const expected = JSON.stringify([...new Set(references.map(reference => names.get(reference.table) ?? reference.table))].sort());
  const actual = viewBody(body, target, context).references;
  if (actual.some(reference => reference.database !== target) || JSON.stringify(actual.map(reference => reference.table).sort()) !== expected)
    throw Error('迁移后的视图依赖与原定义不一致');
  return { body, requires: references.map(reference => reference.table) };
}

/** MySQL 可按当前库省略列和关系的库前缀。只正规化已定位且同库的标识符。 */
function viewSignature(view: ViewDefinition, database: string, context: TableDefinitionContext) {
  const canonical = relocateView(view, database, database, new Map(), context, true).body;
  return JSON.stringify(tableDefinitionTokens(canonical, { ...context, mode }).map(token => [token.kind, token.value]));
}

function sameView(left: ViewDefinition, right: ViewDefinition, database: string, context: TableDefinitionContext): boolean {
  return JSON.stringify([left.header, left.columns, left.collation, left.definer]) === JSON.stringify([right.header, right.columns, right.collation, right.definer]) &&
    viewSignature(left, database, context) === viewSignature(right, database, context);
}

function transferViewSql(database: string, view: ViewDefinition, alter: boolean): string {
  const { algorithm, security, check, aliases } = view.header;
  const columns = aliases.length ? ' (' + aliases.map(identifier).join(', ') + ')' : '';
  // 同步现有对象时显式保留目标定义者，避免 ALTER 默认使用当前连接账号。
  const definer = alter ? ' DEFINER=' + identifier(view.account.user) + '@' + identifier(view.account.host) : '';
  return (alter ? 'ALTER' : 'CREATE') + ' ALGORITHM=' + algorithm + definer + ' SQL SECURITY ' + security + ' VIEW ' +
    qualified(database, view.name) + columns + ' AS\n' + view.body + (check === 'NONE' ? '' : '\nWITH ' + check + ' CHECK OPTION');
}

/** 所有已存在依赖在任何 DDL 前核对；本批依赖先建表，再按视图引用拓扑顺序创建。 */
export async function planTransferViews(context: StructureTaskContext, sourceDb: string, target: MysqlDataTransferEndpoint,
  source: TransferViewSource, names: ReadonlyMap<string, string>, synchronize = false): Promise<ViewPlan[]> {
  if (!source.definitions.length) return [];
  const viewContext = await readViewContext(context);
  const { rows: accounts } = await structureTaskQuery<{ charset: string; collation: string; account: string }[]>(context,
    'SELECT @@SESSION.character_set_client AS charset, @@SESSION.collation_connection AS collation, CURRENT_USER() AS account');
  const account = accounts[0];
  if (accounts.length !== 1 || account.charset !== 'utf8mb4' || !collationName.test(account.collation) || typeof account.account !== 'string' || !account.account)
    throw Error('无法确认目标视图的账号或连接编码');
  for (const [name, relation] of source.dependencies) {
    if (JSON.stringify(await readRelation(context, target.database, name)) !== JSON.stringify(relation))
      throw Error('目标视图依赖「' + name + '」的类型或字段与来源不一致');
  }
  for (const collation of new Set(source.definitions.map(view => view.collation))) {
    const { rows } = await query<{ charset: string }>(context,
      'SELECT CHARACTER_SET_NAME AS charset FROM information_schema.COLLATIONS WHERE BINARY COLLATION_NAME = BINARY ? LIMIT 2', [collation]);
    if (rows.length !== 1 || rows[0].charset !== 'utf8mb4') throw Error('目标实例不支持来源视图的排序规则');
  }
  const pending = new Map(source.definitions.map(view => [view.name, { view, ...relocateView(view, sourceDb, target.database, names, viewContext) }]));
  const result: ViewPlan[] = [];
  while (pending.size) {
    const ready = [...pending.values()].filter(view => view.requires.every(name => !pending.has(name)));
    if (!ready.length) throw Error('所选视图存在无法排序的循环依赖');
    for (const { view, body } of ready) {
      const name = names.get(view.name)!;
      const before = synchronize ? await readView(context, target.database, name, viewContext) : undefined;
      const expected = { ...view, name, body, definer: before?.definer ?? account.account, account: before?.account ?? view.account };
      const keepsOutput = !before || JSON.stringify(expected.columns.slice(0, before.columns.length)) === JSON.stringify(before.columns);
      const comparison = before ? { before, currentSql: transferViewSql(target.database, before, true),
        ...(keepsOutput ? sameView(before, expected, target.database, viewContext) ? { same: true as const } : {} :
          { blocked: '所选变更会删除、调整或改型已有输出列，可能使依赖对象失效。' }) } : {};
      result.push({ ...expected, ...comparison, sourceName: view.name, sql: transferViewSql(target.database, expected, synchronize) });
      pending.delete(view.name);
    }
  }
  return result;
}

/** 使用原生 CREATE 或 ALTER。ALTER 不能在显式表锁内执行，故在发送前立即复核既有定义。 */
export async function writeTransferView(context: StructureTaskContext, target: MysqlDataTransferEndpoint, view: ViewPlan,
  submitting: () => void, returned: () => void): Promise<void> {
  const { rows: settings } = await structureTaskQuery<{ mode: string; collation: string; charset: string }[]>(context,
    'SELECT @@SESSION.sql_mode AS mode, @@SESSION.collation_connection AS collation, @@SESSION.character_set_client AS charset');
  const before = settings[0];
  if (settings.length !== 1 || before.charset !== 'utf8mb4' || !collationName.test(before.collation) || !/^[A-Z0-9_,]*$/.test(before.mode))
    throw Error('无法确认目标视图的执行会话编码');
  const canonicalMode = before.mode.split(',').filter(value => value !== 'NO_BACKSLASH_ESCAPES').join(',');
  try {
    await structureTaskQuery(context, "SET SESSION sql_mode = '" + canonicalMode + "', SESSION collation_connection = '" + view.collation + "'");
    const definition = await readViewContext(context);
    if (view.before && JSON.stringify(view.before) !== JSON.stringify(await readView(context, target.database, view.name, definition)))
      throw Error('目标视图「' + view.name + '」已变化，请重新比较');
    const { rows } = await structureTaskQuery<ResultSetHeader>(context, view.sql, submitting);
    returned();
    if (rows.warningStatus !== 0) throw Error('目标视图 DDL 返回警告');
    const actual = await readView(context, target.database, view.name, definition);
    if (!sameView(actual, view, target.database, definition)) throw Error('目标视图回读与预览不一致');
  } finally {
    await structureTaskQuery(context, "SET SESSION sql_mode = '" + before.mode + "', SESSION collation_connection = '" + before.collation + "'");
  }
}
