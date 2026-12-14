import type { FieldPacket, ResultSetHeader } from 'mysql2';
import { mysqlCanonicalViewHeader } from '../shared/mysqlViewFile';
import { mysqlBackupDatabase, mysqlBackupTableName } from '../shared/mysqlDatabaseBackup';
import { readViewReferences, type ViewRelation } from '../shared/viewReferences';
import { mysqlDataTransferLimits, mysqlDataTransferTableKey, type MysqlDataTransferEndpoint,
  type MysqlDataTransferTableReference, type MysqlDataTransferViewMapping } from '../shared/mysqlDataTransfer';
import type { TableDefinitionContext } from '../shared/tableColumnPatches';
import type { SchemaCompareTablePair } from '../shared/schemaCompare';
import { validateTableEncodingPair, type TableEncodingPair } from '../shared/tableDefaultEncoding';
import { completionQuery } from './completionQuery';
import { identifier, qualified } from './sql';
import { structureTaskQuery, type StructureTaskContext } from './structureDefinition';
import { tableDefinitionTokens } from './tableColumnDefinition';
import { renameViewLimits, tableRenameShowViewBody } from './tableRenameViewDependencies';
import { portableTransferInteger } from './mysqlTransferPortableTable';
import { readTableDefaultEncodingCatalog } from './tableDefaultEncodingCatalog';
import { portableViewSignature } from './mysqlTransferViewSignature';
import type { ExistingTransferTarget } from './mysqlDataTransferExisting';
import { readTransferTableId } from './mysqlDataTransferParents';

const mode = { ansiQuotes: false, noBackslashEscapes: false };
const nameToken = (token: ReturnType<typeof tableDefinitionTokens>[number] | undefined) => token?.kind === 'identifier' || token?.kind === 'word';
const collationName = /^utf8mb4_[A-Za-z0-9_]{1,240}$/;
type ViewColumn = { name: string; type: string; charset: string | null; collation: string | null; nullable: string };
type Relation = { kind: 'BASE TABLE' | 'VIEW'; columns: ViewColumn[] };
type CanonicalHeader = ReturnType<typeof mysqlCanonicalViewHeader>;
type ViewHeader = Omit<CanonicalHeader, 'account'>;
type ViewProjection = [name: string, type: number, collation: number, length: number, decimals: number, flags: number][];
interface ViewDefinition { name: string; body: string; header: ViewHeader; collation: string; definer: string;
  account: NonNullable<CanonicalHeader['account']>; columns: ViewColumn[]; projection?: ViewProjection; explicitCollations?: TableEncodingPair[]; }
interface ViewPlan extends ViewDefinition { sourceName: string; sql: string; before?: ViewDefinition; currentSql?: string; same?: true; blocked?: string;
  requires: string[]; crossFamily?: true; }
type ViewDependency = { source: MysqlDataTransferTableReference; relation: Relation };
type ViewBinding = ViewDependency & { target?: MysqlDataTransferTableReference; tableId?: string; comparisonPair?: 'table' | 'view' };
export interface TransferViewSource { definitions: ViewDefinition[]; dependencies: ViewDependency[]; }
export class ViewProjectionError extends Error {}

const query = <T>(context: StructureTaskContext, sql: string, values: string[]) => completionQuery<T[]>(context.managed, context, sql, values);

/** 按准确库名和对象名读取定义元数据，预览不会运行视图查询。 */
async function readRelation(context: StructureTaskContext, database: string, name: string): Promise<Relation> {
  const values = [database, name];
  const { rows: objects } = await query<{ kind: string }>(context,
    'SELECT TABLE_TYPE AS kind FROM information_schema.TABLES WHERE BINARY TABLE_SCHEMA = BINARY ? AND BINARY TABLE_NAME = BINARY ? LIMIT 2', values);
  const kind = objects[0]?.kind;
  if (objects.length !== 1 || !(kind === 'BASE TABLE' || kind === 'VIEW')) throw Error('未找到可读取的依赖对象「' + name + '」');
  const { rows: columns } = await query<ViewColumn>(context, 'SELECT COLUMN_NAME AS name, COLUMN_TYPE AS type, COLLATION_NAME AS collation, ' +
    'CHARACTER_SET_NAME AS charset, IS_NULLABLE AS nullable FROM information_schema.COLUMNS WHERE BINARY TABLE_SCHEMA = BINARY ? AND BINARY TABLE_NAME = BINARY ? ' +
    'ORDER BY ORDINAL_POSITION LIMIT 1025', values);
  if (!columns.length || columns.length > 1024 || new Set(columns.map(column => column.name)).size !== columns.length) throw Error('对象「' + name + '」的列目录不完整');
  return { kind, columns: columns.map(({ name, type, charset, collation, nullable }) => ({ name, type, charset, collation, nullable })) };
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

/** 只读取当前批次的直接引用，使用与传输预览相同的定义和解析规则。 */
export async function readTransferViewReferences(context: StructureTaskContext, database: string, names: readonly string[]) {
  const references = new Map<string, MysqlDataTransferTableReference[]>();
  if (!names.length) return references;
  const dialect = await readViewContext(context);
  for (const name of names) {
    const view = await readView(context, database, name, dialect);
    const { references: related } = viewBody(view.body, database, dialect);
    if (related.length > mysqlDataTransferLimits.viewDependencies) throw Error('视图「' + name + '」引用的对象超过 128 个');
    references.set(name, related);
  }
  return references;
}

export async function readTransferViews(context: StructureTaskContext, database: string, views: readonly string[], tables: readonly string[],
  crossVersion = false, crossFamily = false): Promise<TransferViewSource> {
  const definitions: ViewDefinition[] = [], dependencies: ViewDependency[] = [];
  if (!views.length) return { definitions, dependencies: [] };
  const dialect = await readViewContext(context);
  const selected = new Set([...tables, ...views]);
  const related = new Map<string, MysqlDataTransferTableReference>();
  const explicit = new Map<string, string[]>();
  let bytes = 0;
  const enforceBytes = (value: unknown) => {
    bytes += Buffer.byteLength(JSON.stringify(value));
    if (bytes > mysqlDataTransferLimits.definitionBytes) throw Error('视图及其依赖定义超过 2 MiB');
  };
  for (const name of views) {
    const view = await readView(context, database, name, dialect);
    enforceBytes(view);
    definitions.push(view);
    const { tokens, references } = viewBody(view.body, database, dialect);
    if (crossFamily) {
      const collations = [...new Set(explicitCollationTokens(tokens).map(token => token.value))];
      if (collations.length) explicit.set(name, collations);
    }
    for (const reference of references) {
      if (reference.database !== database && (!mysqlBackupDatabase.safeParse(reference.database).success || !mysqlBackupTableName.safeParse(reference.table).success))
        throw Error('视图「' + name + '」含不支持配对的库外对象');
      if (reference.database !== database || !selected.has(reference.table)) related.set(mysqlDataTransferTableKey(reference), reference);
    }
    if (related.size > mysqlDataTransferLimits.viewDependencies) throw Error('本批视图的已有依赖超过 128 个');
  }
  for (const key of [...related.keys()].sort()) {
    const source = related.get(key)!;
    const dependency = { source, relation: await readRelation(context, source.database, source.table) };
    enforceBytes(dependency);
    dependencies.push(dependency);
  }
  const catalog = explicit.size ? new Map((await readTableDefaultEncodingCatalog(context)).candidates.map(pair => [pair.collation, pair])) : undefined;
  for (const view of definitions) {
    if (JSON.stringify(view) !== JSON.stringify(await readView(context, database, view.name, dialect))) throw Error('读取期间来源视图已变化');
    const collations = explicit.get(view.name);
    if (collations) {
      view.explicitCollations = collations.map(name => {
        const pair = catalog?.get(name);
        if (!pair) throw Error('视图「' + view.name + '」的显式排序规则「' + name + '」无法唯一核对字符集');
        return pair;
      });
      enforceBytes(view.explicitCollations);
    }
    if (crossVersion) {
      const { body } = relocateView(view, database, database, ref => ref, dialect);
      view.projection = await withViewSettings(context, view.collation, () => prepareViewProjection(context, view, body));
      enforceBytes(view.projection);
    }
  }
  return { definitions, dependencies };
}

function explicitCollationTokens(tokens: ReturnType<typeof tableDefinitionTokens>) {
  return tokens.flatMap((token, i) => token.kind === 'word' && token.value.toUpperCase() === 'COLLATE' && nameToken(tokens[i + 1]) ? [tokens[i + 1]] : []);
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

/** 按解析器报告的库表身份重定位，文字常量、CTE 与已有别名保持原语义。 */
function relocateView(view: ViewDefinition, source: string, target: string, resolve: (ref: MysqlDataTransferTableReference) => MysqlDataTransferTableReference,
  context: TableDefinitionContext, normalize = false, collations?: ReadonlyMap<string, string>) {
  const { tokens, relations, references } = viewBody(view.body, source, context);
  const bindings = relations.map(relation => ({ relation, destination: resolve(relation), name: relation.alias ?? relation.table }));
  const edits = bindings.map(({ relation, destination, name }) => {
    // 改名时保留未显式声明的旧限定名。同名跨库引用必须已有别名才能证明新绑定无歧义。
    const renamed = !relation.alias && destination.table !== relation.table;
    if (renamed && bindings.some(other => other.name.toLowerCase() === name.toLowerCase() &&
        mysqlDataTransferTableKey(other.relation) !== mysqlDataTransferTableKey(relation)))
      throw Error('视图「' + view.name + '」的同名跨库对象需要不同的表别名');
    return { start: tokens[relation.start].start, end: tokens[relation.end - 1].end,
      sql: qualified(destination.database, destination.table) + (renamed ? ' ' + identifier(name) : '') };
  });
  const relationStarts = new Set(relations.map(relation => relation.start));
  // 只改写 COLLATE 子句的名称，不触碰字符串、字段名或正文中同名对象。
  if (collations) for (const token of explicitCollationTokens(tokens)) {
    const targetCollation = collations.get(token.value);
    if (!targetCollation) throw Error('视图「' + view.name + '」缺少已核对的显式排序规则');
    if (targetCollation !== token.value) edits.push({ start: token.start, end: token.end, sql: targetCollation });
  }
  for (const [i, token] of tokens.entries()) {
    if (relationStarts.has(i) || !nameToken(token) || tokens[i + 1]?.kind !== 'symbol' || tokens[i + 1].value !== '.' ||
        !nameToken(tokens[i + 2]) || tokens[i + 3]?.kind !== 'symbol' || tokens[i + 3].value !== '.') continue;
    const name = tokens[i + 2].value;
    const candidates = bindings.filter(item => item.relation.database === token.value && item.name === name);
    const uniquelyNamed = !bindings.some(item => item.name === name && item.relation.database !== token.value);
    const qualifiers = new Set(candidates.map(({ relation, destination }) => relation.alias || destination.table !== relation.table || normalize && uniquelyNamed
      ? identifier(name) : qualified(destination.database, destination.table)));
    if (qualifiers.size !== 1)
      throw Error('视图「' + view.name + '」含无法重定位的限定列 ' + qualified(token.value, name));
    edits.push({ start: token.start, end: tokens[i + 2].end, sql: [...qualifiers][0] });
  }
  let body = view.body;
  for (const edit of edits.sort((a, b) => b.start - a.start)) body = body.slice(0, edit.start) + edit.sql + body.slice(edit.end);
  const expected = JSON.stringify([...new Set(references.map(reference => mysqlDataTransferTableKey(resolve(reference))))].sort());
  const actual = viewBody(body, target, context).references;
  if (JSON.stringify(actual.map(mysqlDataTransferTableKey).sort()) !== expected)
    throw Error('迁移后的视图依赖与原定义不一致');
  return { body, references };
}

/** MySQL 可省略无歧义列的库前缀；仍在关系标识中保留完整库表身份。 */
function viewSignature(view: ViewDefinition, database: string, context: TableDefinitionContext, crossFamily = false) {
  const canonical = relocateView(view, database, database, ref => ref, context, true).body;
  const tokens = tableDefinitionTokens(canonical, { ...context, mode });
  return crossFamily ? portableViewSignature(tokens) : JSON.stringify(tokens.map(token => [token.kind, token.value]));
}

function columnEncoding(column: ViewColumn): TableEncodingPair | undefined {
  if (column.charset === null && column.collation === null) return;
  return validateTableEncodingPair({ charset: column.charset ?? '', collation: column.collation ?? '' });
}

/** 视图保存的连接规则、输出和已有依赖都参与目标排序规则选择。 */
export function transferViewEncodings(source: TransferViewSource): TableEncodingPair[] {
  const output = source.definitions.flatMap(view => [{ charset: 'utf8mb4', collation: view.collation }, ...view.explicitCollations ?? []]);
  for (const column of [...source.definitions.flatMap(view => view.columns), ...source.dependencies.flatMap(item => item.relation.columns)]) {
    const pair = columnEncoding(column);
    if (pair) output.push(pair);
  }
  return output;
}

function viewColumnsMatch(left: ViewColumn[], right: ViewColumn[], crossFamily: boolean): boolean {
  const normalized = (columns: ViewColumn[]) => columns.map(column => ({
    ...column, type: portableTransferInteger(column.type) ?? column.type,
  }));
  return JSON.stringify(crossFamily ? normalized(left) : left) === JSON.stringify(crossFamily ? normalized(right) : right);
}

function sameView(left: ViewDefinition, right: ViewDefinition, database: string, context: TableDefinitionContext, crossFamily = false): boolean {
  return JSON.stringify([left.header, left.collation, left.definer]) === JSON.stringify([right.header, right.collation, right.definer]) &&
    viewColumnsMatch(left.columns, right.columns, crossFamily) &&
    viewSignature(left, database, context, crossFamily) === viewSignature(right, database, context, crossFamily);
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
  source: TransferViewSource, names: ReadonlyMap<string, string>, synchronize: boolean,
  { mappings = [], tablePairs = [], viewPairs = [], targetCollations, existingTargets = [] }: {
    mappings?: readonly MysqlDataTransferViewMapping[]; tablePairs?: readonly SchemaCompareTablePair[];
    viewPairs?: readonly SchemaCompareTablePair[];
    targetCollations?: ReadonlyMap<string, string>; existingTargets?: readonly ExistingTransferTarget[];
  } = {}):
  Promise<{ views: ViewPlan[]; dependencies: ViewBinding[] }> {
  if (!source.definitions.length) return { views: [], dependencies: [] };
  const explicit = new Map(mappings.map(item => [mysqlDataTransferTableKey(item.source), item.target]));
  const tablePairNames = new Map(tablePairs.map(pair => [pair.source, pair.target]));
  const viewPairNames = new Map(viewPairs.map(pair => [pair.source, pair.target]));
  const mapCollation = (pair: TableEncodingPair) => targetCollations?.get(pair.charset + '/' + pair.collation) ?? pair.collation;
  const mapColumns = (columns: ViewColumn[]) => columns.map(column => {
    const pair = columnEncoding(column);
    return pair ? { ...column, collation: mapCollation(pair) } : column;
  });
  const crossFamily = targetCollations !== undefined;
  const occupied = new Set([...names.values()].map(name => name.toLowerCase()));
  const pairedTables = new Map(existingTargets.map(entry => [entry.mapping.table, entry]));
  const dependencies = source.dependencies.map((dependency): ViewBinding => {
    const ref = dependency.source;
    const paired = ref.database === sourceDb ? pairedTables.get(ref.table) : undefined;
    const tablePair = ref.database === sourceDb ? tablePairNames.get(ref.table) : undefined;
    const viewPair = ref.database === sourceDb ? viewPairNames.get(ref.table) : undefined;
    // 此映射来自两侧基本表配对。目录出现同名视图时须返回清单重读，不能换用另一种依赖。
    if (tablePair && dependency.relation.kind !== 'BASE TABLE')
      throw Error('视图依赖「' + ref.table + '」已不再是配对的基本表，请重新读取目录');
    if (viewPair && dependency.relation.kind !== 'VIEW')
      throw Error('视图依赖「' + ref.table + '」已不再是配对的普通视图，请重新读取目录');
    // 视图只重绑关系名。写入字段异名时无法证明原视图仍读取所写入的对应字段。
    if (paired?.mapping.fields.some(field => field.target !== null && field.target !== field.source))
      throw Error('视图依赖「' + ref.table + '」的写入字段须保持同名');
    const binding = ref.database === sourceDb ? { database: target.database, table: paired?.table.name ?? tablePair ?? viewPair ?? ref.table }
      : explicit.get(mysqlDataTransferTableKey(ref));
    if (!paired && binding && binding.database.toLowerCase() === target.database.toLowerCase() && occupied.has(binding.table.toLowerCase()))
      throw Error('已有视图依赖不能映射到本批选中的目标表或视图');
    const relation = crossFamily ? { ...dependency.relation, columns: mapColumns(dependency.relation.columns) } : dependency.relation;
    return { ...dependency, relation, ...(binding ? { target: binding } : {}), ...(paired ? { tableId: paired.id } : {}),
      ...(tablePair ? { comparisonPair: 'table' as const } : viewPair ? { comparisonPair: 'view' as const } : {}) };
  });
  if (dependencies.some(dependency => !dependency.target)) return { views: [], dependencies };
  const existing = new Map(dependencies.map(dependency => [mysqlDataTransferTableKey(dependency.source), dependency.target!]));
  const resolve = (ref: MysqlDataTransferTableReference) => {
    const binding = existing.get(mysqlDataTransferTableKey(ref));
    if (binding) return binding;
    const table = ref.database === sourceDb ? names.get(ref.table) : undefined;
    if (!table) throw Error('视图包含未核对的依赖对象');
    return { database: target.database, table };
  };
  const viewContext = await readViewContext(context);
  const { rows: accounts } = await structureTaskQuery<{ charset: string; collation: string; account: string }[]>(context,
    'SELECT @@SESSION.character_set_client AS charset, @@SESSION.collation_connection AS collation, CURRENT_USER() AS account');
  const account = accounts[0];
  if (accounts.length !== 1 || account.charset !== 'utf8mb4' || !collationName.test(account.collation) || typeof account.account !== 'string' || !account.account)
    throw Error('无法确认目标视图的账号或连接编码');
  for (const dependency of dependencies) await assertViewBinding(context, target, dependency, crossFamily);
  // 跨系列规则已由同一结构会话的完整目录核对，含 MariaDB 多字符集规则的完整名称。
  for (const collation of new Set(crossFamily ? [] : source.definitions.map(view => view.collation))) {
    const { rows } = await query<{ charset: string }>(context,
      'SELECT CHARACTER_SET_NAME AS charset FROM information_schema.COLLATIONS WHERE BINARY COLLATION_NAME = BINARY ? LIMIT 2', [collation]);
    if (rows.length !== 1 || rows[0].charset !== 'utf8mb4') throw Error('目标实例不支持来源视图的排序规则');
  }
  const pending = new Map(source.definitions.map(view => {
    const collations = crossFamily ? new Map(view.explicitCollations?.map(pair => [pair.collation, mapCollation(pair)])) : undefined;
    return [view.name, { view, ...relocateView(view, sourceDb, target.database, resolve, viewContext, false, collations) }];
  }));
  const result: ViewPlan[] = [];
  while (pending.size) {
    const ready = [...pending.values()].filter(view => view.references.every(ref => ref.database !== sourceDb || !pending.has(ref.table)));
    if (!ready.length) throw Error('所选视图存在无法排序的循环依赖');
    for (const { view, body, references } of ready) {
      const name = names.get(view.name)!;
      const before = synchronize ? await readView(context, target.database, name, viewContext) : undefined;
      const expected = { ...view, name, body, definer: before?.definer ?? account.account, account: before?.account ?? view.account,
        ...(crossFamily ? { crossFamily: true as const, collation: mapCollation({ charset: 'utf8mb4', collation: view.collation }),
          columns: mapColumns(view.columns) } : {}) };
      const keepsOutput = !before || viewColumnsMatch(expected.columns.slice(0, before.columns.length), before.columns, crossFamily);
      const comparison: Pick<ViewPlan, 'before' | 'currentSql' | 'same' | 'blocked'> = before ? { before, currentSql: transferViewSql(target.database, before, true),
        ...(keepsOutput ? sameView(before, expected, target.database, viewContext, crossFamily) ? { same: true as const } : {} :
          { blocked: '所选变更会删除、调整或改型已有输出列，可能使依赖对象失效。' }) } : {};
      // 批内依赖要等目标建好或更新后才能编译。其余视图在预览时即可核对。
      if (view.projection && !comparison.blocked && !comparison.same && !references.some(ref =>
        ref.database === sourceDb && names.has(ref.table) && !existing.has(mysqlDataTransferTableKey(ref))))
        await withViewSettings(context, expected.collation, () => assertViewProjection(context, expected));
      result.push({ ...expected, ...comparison, sourceName: view.name, sql: transferViewSql(target.database, expected, synchronize),
        requires: references.map(mysqlDataTransferTableKey).filter(key => existing.has(key)) });
      pending.delete(view.name);
    }
  }
  return { views: result, dependencies };
}

async function assertViewBinding(context: StructureTaskContext, endpoint: MysqlDataTransferEndpoint, { target, relation, tableId }: ViewBinding, crossFamily: boolean): Promise<void> {
  if (!target) throw Error('请先配对全部库外视图依赖');
  const actual = await readRelation(context, target.database, target.table);
  if (actual.kind !== relation.kind || !viewColumnsMatch(actual.columns, relation.columns, crossFamily)) {
    const name = target.database === endpoint.database ? target.table : target.database + '.' + target.table;
    throw Error('目标视图依赖「' + name + '」的类型或字段与来源不一致');
  }
  if (tableId && await readTransferTableId(context, { ...endpoint, database: target.database }, target.table) !== tableId)
    throw Error('目标视图依赖「' + target.table + '」已重建，请重新预览');
}

/** 关闭结果转码后再读取字段包，比较原始排序规则而非客户端接收字符集的排序规则。 */
async function prepareViewProjection(context: StructureTaskContext, view: ViewDefinition, body = view.body, count = view.columns.length): Promise<ViewProjection> {
  const { rows } = await structureTaskQuery<{ charset: string | null }[]>(context, 'SELECT @@SESSION.character_set_results AS charset');
  const charset = rows[0]?.charset;
  if (rows.length !== 1 || charset !== null && (typeof charset !== 'string' || !/^[A-Za-z0-9_]+$/.test(charset)))
    throw Error('无法核对视图编译会话的结果字符集');
  if (charset === null) return compileViewProjection(context, count, body);
  await structureTaskQuery(context, 'SET SESSION character_set_results = NULL');
  try { return await compileViewProjection(context, count, body); }
  finally { await structureTaskQuery(context, "SET SESSION character_set_results = '" + charset + "'"); }
}

/** mysql2 返回 COM_STMT_PREPARE 的字段包。这里只编译 SELECT，随后释放语句。 */
function compileViewProjection(context: StructureTaskContext, count: number, body: string): Promise<ViewProjection> {
  context.checkCancelled();
  const { connection, signal, broken } = context.managed;
  if (broken || signal?.aborted) throw Error('视图编译连接已关闭');
  const sql = '/* tabrelio_view_projection */ ' + body;
  return new Promise((resolve, reject) => {
    const end = context.commandStarted();
    let settled = false;
    const finish = (failure?: unknown, projection?: ViewProjection) => {
      if (settled) return;
      settled = true;
      connection.removeListener('error', failed);
      connection.removeListener('end', ended);
      signal?.removeEventListener('abort', ended);
      end();
      if (failure) reject(failure);
      else resolve(projection!);
    };
    const failed = (error: Error) => finish(error);
    const ended = () => finish(Error('视图编译连接已终止'));
    connection.once('error', failed);
    connection.once('end', ended);
    signal?.addEventListener('abort', ended, { once: true });
    try {
      connection.prepare(sql, (error, statement) => {
        if (settled) return;
        if (error) return finish(error);
        try {
          // mysql2 的运行时语句对象含列和参数，声明文件只描述了执行与释放方法。
          const { columns, parameters } = statement as typeof statement & { columns?: FieldPacket[]; parameters?: unknown[] };
          connection.unprepare(sql);
          const mask = 1 | 32 | 64 | 128; // NOT_NULL、UNSIGNED、ZEROFILL、BINARY
          if (!Array.isArray(columns) || columns.length !== count || !Array.isArray(parameters) || parameters.length)
            throw Error('视图编译的列或参数目录不完整');
          const projection = columns.map(({ name, columnType, characterSet, columnLength, decimals, flags }): ViewProjection[number] => {
            if (typeof name !== 'string' || typeof columnType !== 'number' || typeof characterSet !== 'number' ||
              typeof columnLength !== 'number' || typeof flags !== 'number' ||
              [columnType, characterSet, columnLength, decimals, flags].some(value => !Number.isSafeInteger(value)))
              throw Error('视图编译的列类型元数据不完整');
            return [name, columnType, characterSet, columnLength, decimals, flags & mask];
          });
          finish(undefined, projection);
        } catch (failure) { finish(failure); }
      });
    } catch (failure) { finish(failure); }
  });
}

/** 整数显示宽度和排序规则编号是引擎元数据。目标规则的编号通过原生编译读取。 */
async function portableViewProjectionMatches(context: StructureTaskContext, view: ViewDefinition, actual: ViewProjection): Promise<boolean> {
  const encodings = view.columns.map(columnEncoding);
  const pairs = new Map(encodings.flatMap(pair => pair ? [[pair.charset + '/' + pair.collation, pair] as const] : []));
  const ids = new Map<string, number>();
  if (pairs.size) {
    const entries = [...pairs];
    const sql = 'SELECT ' + entries.map(([, pair], i) => "CONVERT('' USING " + pair.charset + ') COLLATE ' + pair.collation + ' AS c' + i).join(', ');
    const observed = await prepareViewProjection(context, view, sql, entries.length);
    for (const [i, [key]] of entries.entries()) ids.set(key, observed[i][2]);
  }
  const integer = new Set([1, 2, 3, 8, 9]); // TINY、SHORT、LONG、LONGLONG、INT24
  const mask = 1 | 32 | 64; // NULL、无符号与零填充仍须一致，BINARY 位可随文本规则变化。
  return view.projection!.every(([name, type, collation, length, scale, flags], i) => {
    const [targetName, targetType, targetCollation, targetLength, targetScale, targetFlags] = actual[i];
    const pair = encodings[i];
    const expectedCollation = pair ? ids.get(pair.charset + '/' + pair.collation) : collation;
    return name === targetName && type === targetType && expectedCollation === targetCollation && scale === targetScale &&
      (integer.has(type) || length === targetLength) && (flags & mask) === (targetFlags & mask);
  });
}

async function assertViewProjection(context: StructureTaskContext, view: ViewDefinition & { crossFamily?: true }): Promise<void> {
  let actual: ViewProjection;
  try { actual = await prepareViewProjection(context, view); }
  catch (cause) { context.checkCancelled(); throw new ViewProjectionError('目标服务器无法编译视图「' + view.name + '」的查询', { cause }); }
  const matches = view.crossFamily ? await portableViewProjectionMatches(context, view, actual) : JSON.stringify(actual) === JSON.stringify(view.projection);
  if (!matches) throw new ViewProjectionError('视图「' + view.name + '」的编译输出与来源不一致');
}

/** 按原视图的编码解析规范正文，预检与 DDL 使用相同的词法模式。 */
async function withViewSettings<T>(context: StructureTaskContext, collation: string, operation: () => Promise<T>): Promise<T> {
  const { rows: settings } = await structureTaskQuery<{ mode: string; collation: string; charset: string }[]>(context,
    'SELECT @@SESSION.sql_mode AS mode, @@SESSION.collation_connection AS collation, @@SESSION.character_set_client AS charset');
  const before = settings[0];
  if (settings.length !== 1 || before.charset !== 'utf8mb4' || !collationName.test(before.collation) || !collationName.test(collation) || !/^[A-Z0-9_,]*$/.test(before.mode))
    throw Error('无法确认目标视图的执行会话编码');
  const canonicalMode = before.mode.split(',').filter(value => value !== 'NO_BACKSLASH_ESCAPES').join(',');
  try {
    await structureTaskQuery(context, "SET SESSION sql_mode = '" + canonicalMode + "', SESSION collation_connection = '" + collation + "'");
    return await operation();
  } finally {
    await structureTaskQuery(context, "SET SESSION sql_mode = '" + before.mode + "', SESSION collation_connection = '" + before.collation + "'");
  }
}

/** 使用原生 CREATE 或 ALTER。ALTER 不能在显式表锁内执行，故在发送前立即复核既有定义。 */
export async function writeTransferView(context: StructureTaskContext, target: MysqlDataTransferEndpoint, view: ViewPlan,
  dependencies: readonly ViewBinding[], submitting: () => void, returned: () => void): Promise<void> {
  await withViewSettings(context, view.collation, async () => {
    const definition = await readViewContext(context);
    if (view.before && JSON.stringify(view.before) !== JSON.stringify(await readView(context, target.database, view.name, definition)))
      throw Error('目标视图「' + view.name + '」已变化，请重新比较');
    for (const dependency of dependencies) if (view.requires.includes(mysqlDataTransferTableKey(dependency.source)))
      await assertViewBinding(context, target, dependency, !!view.crossFamily);
    if (view.projection) await assertViewProjection(context, view);
    const { rows } = await structureTaskQuery<ResultSetHeader>(context, view.sql, submitting);
    returned();
    if (rows.warningStatus !== 0) throw Error('目标视图 DDL 返回警告');
    const actual = await readView(context, target.database, view.name, definition);
    if (!sameView(actual, view, target.database, definition, !!view.crossFamily))
      throw new ViewProjectionError('视图「' + view.name + '」的定义或输出回读与预览不一致');
  });
}

/** DDL 已独立提交。进入数据事务后取得视图的元数据锁，避免目标在写入期间被换成另一份定义。 */
export async function lockTransferViews(context: StructureTaskContext, target: MysqlDataTransferEndpoint, views: readonly ViewPlan[]): Promise<void> {
  if (!views.length) return;
  const definition = await readViewContext(context);
  for (const view of views) {
    await structureTaskQuery(context, 'SELECT 1 FROM ' + qualified(target.database, view.name) + ' LIMIT 0');
    const actual = await readView(context, target.database, view.name, definition);
    if (!sameView(actual, view, target.database, definition, !!view.crossFamily))
      throw new ViewProjectionError('视图「' + view.name + '」在数据事务开始前已变化。');
  }
}
