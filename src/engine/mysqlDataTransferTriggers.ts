import type { ResultSetHeader } from 'mysql2';
import { mysqlDataTransferLimits, mysqlDataTransferTableKey, type MysqlDataTransferConfiguration, type MysqlDataTransferEndpoint,
  type MysqlDataTransferTableReference } from '../shared/mysqlDataTransfer';
import type { TableDefinitionContext } from '../shared/tableColumnPatches';
import { completionQuery } from './completionQuery';
import type { TransferTable } from './mysqlDataTransfer';
import { relocateMysqlTriggerBody, type TriggerBodyCompilation, type TriggerReference } from './mysqlTransferTriggerBody';
import { hasDirectMysqlTablePrivilege, resultInsertTriggerVisibility } from './resultInsert';
import { readTransferTableId } from './mysqlDataTransferParents';
import { readSchemaComparisonTarget } from './schemaCompare';
import { schemaCompareDmlSignature } from './schemaCompareProjection';
import { identifier, qualified, stringLiteral } from './sql';
import { structureTaskQuery, type StructureTaskContext } from './structureDefinition';
import { tableDefinitionTokens, type TableDefinitionToken as Token } from './tableColumnDefinition';

const limit = 128;
const enumWord = (token: Token | undefined) => token?.kind === 'word' ? token.value.toUpperCase() : '';
const sqlMode = /^[A-Z0-9_,]{0,1024}$/;
const collation = /^utf8mb4_[A-Za-z0-9_]{1,240}$/;
const query = <T>(context: StructureTaskContext, sql: string, values: string[]) => completionQuery<T[]>(context.managed, context, sql, values);
interface TriggerRow { name: string; tableName: string; event: string; timing: string; position: number | string; body: string; sqlMode: string;
  definer: string; charset: string; collation: string; databaseCollation: string; }
export interface TransferTrigger { name: string; sourceTable: string; table: string; signature: string; sourceDefiner: string;
  sql: string; mode: string; collation: string; databaseCollation: string; event: string; timing: string; position: number;
  references: MysqlDataTransferTableReference[]; compilations?: TriggerBodyCompilation[]; }
interface TriggerDependency extends TriggerReference { target?: MysqlDataTransferTableReference; signature?: string; }
export interface TransferTriggerSource { definitions: TransferTrigger[]; dependencies: TriggerDependency[]; }
export class TriggerCompilationError extends Error {}

async function triggerRows(context: StructureTaskContext, database: string, tables: readonly string[]) {
  if (!tables.length) return [];
  const { rows } = await query<TriggerRow>(context, 'SELECT TRIGGER_NAME AS name, EVENT_OBJECT_TABLE AS tableName, EVENT_MANIPULATION AS event, ' +
    'ACTION_TIMING AS timing, ACTION_ORDER AS position, CASE WHEN OCTET_LENGTH(ACTION_STATEMENT) <= 65536 THEN ACTION_STATEMENT END AS body, ' +
    'SQL_MODE AS sqlMode, DEFINER AS definer, CHARACTER_SET_CLIENT AS charset, COLLATION_CONNECTION AS collation, DATABASE_COLLATION AS databaseCollation ' +
    'FROM information_schema.TRIGGERS WHERE BINARY EVENT_OBJECT_SCHEMA = BINARY ? AND BINARY EVENT_OBJECT_TABLE IN (' +
    tables.map(() => 'BINARY ?').join(', ') + ') ORDER BY BINARY EVENT_OBJECT_TABLE,EVENT_MANIPULATION,ACTION_TIMING,ACTION_ORDER LIMIT ' + (limit + 1),
  [database, ...tables]);
  if (rows.length > limit || new Set(rows.map(row => row.name.toLowerCase())).size !== rows.length) throw Error('触发器目录超过 128 项或名称冲突');
  return rows;
}

async function assertTriggerGrants(context: StructureTaskContext, endpoint: MysqlDataTransferEndpoint, tables: readonly string[], dialect: TableDefinitionContext['dialect']) {
  const { rows: raw } = await structureTaskQuery<Record<string, unknown>[]>(context, 'SHOW GRANTS');
  const { rows: modes } = await structureTaskQuery<{ mode: string }[]>(context, 'SELECT @@SESSION.sql_mode AS mode');
  if (raw.length > 256 || Buffer.byteLength(JSON.stringify(raw)) > 512 * 1024 || modes.length !== 1 || !sqlMode.test(modes[0].mode))
    throw Error('无法核对触发器目录权限');
  const mode = definitionMode(dialect, modes[0].mode);
  const grants = raw.map(row => {
    const values = Object.values(row);
    if (values.length !== 1 || typeof values[0] !== 'string') throw Error('无法核对触发器目录权限');
    return values[0];
  });
  const missing = tables.find(table => !resultInsertTriggerVisibility(grants, { ...endpoint, table }, mode));
  if (missing) throw Error('无法完整读取表「' + missing + '」的触发器目录，需要直接 TRIGGER 权限');
  return { grants, mode };
}

function definitionMode(dialect: TableDefinitionContext['dialect'], mode: string): TableDefinitionContext {
  const modes = mode.split(',');
  return { dialect, mode: { ansiQuotes: modes.includes('ANSI_QUOTES'), noBackslashEscapes: modes.includes('NO_BACKSLASH_ESCAPES') } };
}

/** 目录与 SHOW 必须独立给出同一触发器、附着表、定义者及正文。原顺序取目录 ACTION_ORDER。 */
async function triggerBodyFromShow(context: StructureTaskContext, database: string, row: TriggerRow, definition: TableDefinitionContext): Promise<string> {
  const { rows } = await structureTaskQuery<Record<string, unknown>[]>(context, 'SHOW CREATE TRIGGER ' + qualified(database, row.name));
  const shown = rows[0], raw = shown?.['SQL Original Statement'];
  if (rows.length !== 1 || shown.Trigger !== row.name || typeof raw !== 'string' || Buffer.byteLength(raw) > 73728 ||
      shown.sql_mode !== row.sqlMode || shown.character_set_client !== row.charset || shown.collation_connection !== row.collation || shown['Database Collation'] !== row.databaseCollation)
    throw Error('无法核对触发器「' + row.name + '」的 SHOW 定义与目录');
  const tokens = tableDefinitionTokens(raw, definition);
  if (tokens.some(token => token.kind === 'executable')) throw Error('触发器定义含可执行注释');
  let at = 0;
  const expect = (value: string) => { if (enumWord(tokens[at++]) !== value) throw Error('无法核对触发器定义边界'); };
  const symbol = (value: string) => tokens[at]?.kind === 'symbol' && tokens[at].value === value;
  const name = () => {
    const token = tokens[at++];
    if (!token || !['word', 'identifier', 'string'].includes(token.kind)) throw Error('无法核对触发器身份');
    return token.value;
  };
  const object = (expected: string) => {
    let value = name();
    if (symbol('.')) {
      if (value !== database) throw Error('触发器定义指向其它数据库');
      at++; value = name();
    }
    if (value !== expected) throw Error('触发器的 SHOW 名称与目录不一致');
  };
  expect('CREATE'); expect('DEFINER');
  if (!symbol('=')) throw Error('无法核对触发器定义者');
  at++; const user = name();
  if (!symbol('@')) throw Error('无法核对触发器定义者');
  at++; const host = name();
  if (user + '@' + host !== row.definer) throw Error('触发器定义者与目录不一致');
  expect('TRIGGER'); object(row.name); expect(row.timing); expect(row.event); expect('ON'); object(row.tableName);
  expect('FOR'); expect('EACH'); expect('ROW');
  if (['PRECEDES', 'FOLLOWS'].includes(enumWord(tokens[at]))) { at++; name(); }
  if (!tokens[at]) throw Error('触发器定义缺少执行正文');
  return raw.slice(tokens[at].start).trim();
}

async function triggerDependencySignature(context: StructureTaskContext, endpoint: MysqlDataTransferEndpoint, ref: MysqlDataTransferTableReference): Promise<string> {
  const { rows } = await query<{ kind: string; engine: string; partition: string | null }>(context,
    'SELECT t.TABLE_TYPE AS kind, t.ENGINE AS engine, p.PARTITION_NAME AS `partition` FROM information_schema.TABLES t ' +
    'JOIN information_schema.PARTITIONS p ON BINARY p.TABLE_SCHEMA = BINARY t.TABLE_SCHEMA AND BINARY p.TABLE_NAME = BINARY t.TABLE_NAME ' +
    'WHERE BINARY t.TABLE_SCHEMA = BINARY ? AND BINARY t.TABLE_NAME = BINARY ? LIMIT 2', [ref.database, ref.table]);
  if (rows.length !== 1 || rows[0].kind !== 'BASE TABLE' || rows[0].engine !== 'InnoDB' || rows[0].partition !== null)
    throw Error('未找到可核对的普通 InnoDB 触发器依赖表「' + ref.database + '.' + ref.table + '」');
  // 读源快照时持有事务内元数据锁；目标安装前会再次复核定义及原生编号。
  await structureTaskQuery(context, 'SELECT 1 FROM ' + qualified(ref.database, ref.table) + ' LIMIT 0');
  return schemaCompareDmlSignature(await readSchemaComparisonTarget(context, { ...endpoint, ...ref }));
}

export async function readTransferTriggers(context: StructureTaskContext,
  request: Pick<MysqlDataTransferConfiguration, 'source' | 'target' | 'triggerMappings'>,
  tables: readonly TransferTable[], names: ReadonlyMap<string, string>, crossVersion = false): Promise<TransferTriggerSource> {
  const { source, target, triggerMappings } = request;
  const dialect = tables[0].dialect, tableNames = tables.map(table => table.name);
  const renames = new Map(tableNames.map(name => [name, names.get(name)!]));
  const explicit = new Map(triggerMappings?.map(item => [mysqlDataTransferTableKey(item.source), item.target]));
  const destinationNames = new Set([...names.values()].map(name => name.toLowerCase()));
  const depends = new Map<string, TriggerDependency>();
  const selected = (ref: MysqlDataTransferTableReference) => ref.database === source.database && renames.has(ref.table);
  const targetOf = (ref: MysqlDataTransferTableReference) => selected(ref) ? { database: target.database, table: renames.get(ref.table)! } :
    explicit.get(mysqlDataTransferTableKey(ref));
  await assertTriggerGrants(context, source, tableNames, dialect);
  const rows = await triggerRows(context, source.database, tableNames);
  const ordering = new Map<string, number>();
  const definitions: TransferTrigger[] = [];
  let bytes = 0;
  for (const row of rows) {
    const scope = JSON.stringify([row.tableName, row.timing, row.event]), position = Number(row.position);
    if (!['INSERT', 'UPDATE', 'DELETE'].includes(row.event) || !['BEFORE', 'AFTER'].includes(row.timing) || row.charset !== 'utf8mb4' ||
        !renames.has(row.tableName) || typeof row.body !== 'string' || !row.body || !sqlMode.test(row.sqlMode) ||
        !collation.test(row.collation) || !/^[a-zA-Z0-9_]{1,255}$/.test(row.databaseCollation) || position !== (ordering.get(scope) ?? 0) + 1)
      throw Error('触发器「' + row.name + '」的编码、事件、执行顺序或定义无法核对');
    ordering.set(scope, position);
    const definition = definitionMode(dialect, row.sqlMode);
    const shownBody = await triggerBodyFromShow(context, source.database, row, definition);
    const original = relocateMysqlTriggerBody(row.body, definition, source.database);
    if (relocateMysqlTriggerBody(shownBody, definition, source.database).signature !== original.signature)
      throw Error('触发器「' + row.name + '」的 SHOW 正文与目录不一致');
    for (const reference of original.references) {
      if (selected(reference.source)) continue;
      const key = mysqlDataTransferTableKey(reference.source), before = depends.get(key), mapped = targetOf(reference.source);
      if (mapped && mapped.database.toLowerCase() === target.database.toLowerCase() && destinationNames.has(mapped.table.toLowerCase()))
        throw Error('触发器依赖必须映射到已有表，不能占用本批要创建的名称');
      depends.set(key, { ...reference, privileges: [...new Set([...(before?.privileges ?? []), ...reference.privileges])].sort(), ...(mapped ? { target: mapped } : {}) });
    }
    if (depends.size > mysqlDataTransferLimits.tables) throw Error('批次外触发器依赖超过 32 张表，请缩小选择范围');
    // 未配对时只保留发现结果。引擎不会授权预览中的任何 DDL。
    const actual = relocateMysqlTriggerBody(row.body, definition, source.database, ref => targetOf(ref) ?? ref, crossVersion);
    const table = renames.get(row.tableName)!;
    const sql = 'CREATE TRIGGER ' + qualified(target.database, row.name) + ' ' + row.timing + ' ' + row.event + ' ON ' +
      qualified(target.database, table) + ' FOR EACH ROW\n' + actual.body.trim().replace(/;\s*$/, '');
    bytes += Buffer.byteLength(sql) + (crossVersion ? Buffer.byteLength(JSON.stringify(actual.compilations)) : 0);
    if (bytes > mysqlDataTransferLimits.definitionBytes) throw Error('触发器定义超过传输预算');
    definitions.push({ name: row.name, sourceTable: row.tableName, table, signature: actual.signature, sourceDefiner: row.definer,
      sql, mode: row.sqlMode, collation: row.collation, databaseCollation: row.databaseCollation, position, timing: row.timing, event: row.event,
      references: original.references.map(reference => targetOf(reference.source) ?? reference.source),
      ...(crossVersion ? { compilations: actual.compilations } : {}) });
  }
  if (JSON.stringify(rows) !== JSON.stringify(await triggerRows(context, source.database, tableNames))) throw Error('读取期间源触发器目录已变化，请重新预览');
  const dependencies = [...depends.values()];
  if (dependencies.some(item => !item.target)) return { definitions: [], dependencies };
  for (const dependency of dependencies)
    dependency.signature = await triggerDependencySignature(context, source, dependency.source);
  return { definitions, dependencies };
}

/** 授权及全批占名核对在建表前完成。数据库默认排序规则影响新触发器的保存上下文。 */
export async function preflightTransferTriggers(context: StructureTaskContext, target: MysqlDataTransferEndpoint,
  tables: readonly TransferTable[], source: TransferTriggerSource, tablesReady = false) {
  const { definitions: triggers, dependencies } = source;
  const { grants, mode } = await assertTriggerGrants(context, target, tables.map(table => table.name), tables[0].dialect);
  const { rows: session } = await structureTaskQuery<{ charset: string; account: string; binaryLog: string | number; trust: string | number }[]>(context,
    'SELECT @@SESSION.character_set_client AS charset,CURRENT_USER() AS account,@@GLOBAL.log_bin AS binaryLog,@@GLOBAL.log_bin_trust_function_creators AS trust');
  if (session.length !== 1 || session[0].charset !== 'utf8mb4' || !session[0].account) throw Error('无法确认目标触发器账号或连接编码');
  const existing: { ref: MysqlDataTransferTableReference; id: string }[] = [];
  if (!triggers.length) return { account: session[0].account, existing };
  if (Number(session[0].binaryLog) === 1 && Number(session[0].trust) !== 1) {
    const globalGrant = grants.some(grant => {
      const tokens = tableDefinitionTokens(grant, mode), on = tokens.findIndex(token => enumWord(token) === 'ON');
      const scope = tokens.slice(on + 1, on + 4);
      return enumWord(tokens[0]) === 'GRANT' && on > 1 && scope.every(token => token.kind === 'symbol') &&
        scope.map(token => token.value).join('') === '*.*' && enumWord(tokens[on + 4]) === 'TO' &&
        tokens.slice(1, on).some(token => ['SUPER', 'ALL'].includes(enumWord(token)));
    });
    if (!globalGrant) throw Error('目标启用了二进制日志，当前账号和服务器设置无法证明有权创建触发器');
  }
  const { rows: schemas } = await query<{ collation: string }>(context,
    'SELECT DEFAULT_COLLATION_NAME AS collation FROM information_schema.SCHEMATA WHERE BINARY SCHEMA_NAME = BINARY ? LIMIT 2', [target.database]);
  if (schemas.length !== 1 || triggers.some(trigger => trigger.databaseCollation !== schemas[0].collation))
    throw Error('目标库默认排序规则与源触发器保存环境不同');
  const { rows: collations } = await structureTaskQuery<{ name: string }[]>(context,
    "SELECT COLLATION_NAME AS name FROM information_schema.COLLATIONS WHERE CHARACTER_SET_NAME = 'utf8mb4'");
  if (triggers.some(trigger => !collations.some(item => item.name === trigger.collation))) throw Error('目标实例缺少源触发器所用排序规则');
  const { rows: occupied } = await query<{ name: string }>(context, 'SELECT TRIGGER_NAME AS name FROM information_schema.TRIGGERS ' +
    'WHERE BINARY TRIGGER_SCHEMA = BINARY ? AND LOWER(TRIGGER_NAME) IN (' + triggers.map(() => 'LOWER(?)').join(', ') + ') LIMIT 1',
  [target.database, ...triggers.map(trigger => trigger.name)]);
  if (occupied.length) throw Error('目标库已有同名触发器：' + occupied[0].name);
  for (const dependency of dependencies) {
    const ref = dependency.target;
    if (!ref) throw Error('请先配对全部批次外触发器依赖');
    const endpoint = { ...target, ...ref };
    const needed = [...dependency.privileges, 'SELECT' as const];
    if (needed.some(privilege => !hasDirectMysqlTablePrivilege(grants, endpoint, mode, privilege)))
      throw Error('目标连接缺少依赖表「' + ref.database + '.' + ref.table + '」所需的直接权限');
    const id = await readTransferTableId(context, endpoint, ref.table);
    if (await triggerDependencySignature(context, target, ref) !== dependency.signature)
      throw Error('目标触发器依赖表「' + ref.database + '.' + ref.table + '」的字段、索引或约束与来源不一致');
    if (id !== await readTransferTableId(context, endpoint, ref.table)) throw Error('读取期间目标触发器依赖表已重建');
    existing.push({ ref, id });
  }
  await assertTransferTriggerCompilations(context, target, tables, triggers, tablesReady);
  return { account: session[0].account, existing };
}

/** 跨版本核对保存设置，并只 PREPARE 可独立解析的正文片段。批内写入表就绪前推迟对应检查。 */
export async function assertTransferTriggerCompilations(context: StructureTaskContext, target: MysqlDataTransferEndpoint,
  tables: readonly TransferTable[], triggers: readonly TransferTrigger[], tablesReady: boolean): Promise<void> {
  const planned = new Set(tables.map(item => mysqlDataTransferTableKey({ database: target.database, table: item.name })));
  for (const trigger of triggers) {
    const { compilations } = trigger;
    if (!compilations) continue;
    try {
      await withTriggerSession(context, trigger, async () => {
        const { rows } = await structureTaskQuery<{ sqlMode: string; collation: string }[]>(context,
          'SELECT @@SESSION.sql_mode AS sqlMode, @@SESSION.collation_connection AS collation');
        if (rows.length !== 1 || rows[0].sqlMode !== trigger.mode || rows[0].collation !== trigger.collation)
          throw Error('目标会话未保留触发器的保存设置');
        const noBackslashEscapes = trigger.mode.split(',').includes('NO_BACKSLASH_ESCAPES');
        for (const { sql, table } of compilations) {
          if (!tablesReady && table && planned.has(mysqlDataTransferTableKey(table))) continue;
          const { rows: prepared } = await structureTaskQuery<ResultSetHeader>(context,
            'PREPARE tabrelio_trigger_check FROM ' + stringLiteral(sql, noBackslashEscapes));
          try {
            if (prepared.warningStatus !== 0) throw Error('触发器正文预编译返回警告');
          } finally { await structureTaskQuery(context, 'DEALLOCATE PREPARE tabrelio_trigger_check'); }
        }
      });
    } catch (cause) {
      context.checkCancelled();
      throw new TriggerCompilationError('目标无法按来源会话设置编译触发器「' + trigger.name + '」的正文', { cause });
    }
  }
}

/** 全部新表持有事务内元数据锁时检查，触发器不能在检查与批量导入之间被并发安装。 */
export async function assertTransferTriggerTargetsEmpty(context: StructureTaskContext, database: string, tables: readonly string[]): Promise<void> {
  if ((await triggerRows(context, database, tables)).length) throw Error('目标表已存在触发器，请重新核对，未导入记录或安装触发器');
}

/** 预编译和安装共用同一保存上下文，并在后续数据库命令前恢复原会话设置。 */
async function withTriggerSession<T>(context: StructureTaskContext, trigger: TransferTrigger, operation: () => Promise<T>): Promise<T> {
  const { rows: session } = await structureTaskQuery<{ mode: string; collation: string }[]>(context,
    'SELECT @@SESSION.sql_mode AS mode, @@SESSION.collation_connection AS collation');
  if (session.length !== 1 || !sqlMode.test(session[0].mode) || !collation.test(session[0].collation) ||
      !sqlMode.test(trigger.mode) || !collation.test(trigger.collation)) throw Error('无法确认触发器执行连接设置');
  try {
    await structureTaskQuery(context, "SET SESSION sql_mode = '" + trigger.mode + "', SESSION collation_connection = '" + trigger.collation + "'");
    return await operation();
  } finally {
    await structureTaskQuery(context, "SET SESSION sql_mode = '" + session[0].mode + "', SESSION collation_connection = '" + session[0].collation + "'");
  }
}

/** 目标在数据提交后按事件顺序装配。返回前逐个确认正文、会话参数、所属表和顺序。 */
export async function writeTransferTrigger(context: StructureTaskContext, target: MysqlDataTransferEndpoint, trigger: TransferTrigger,
  tables: readonly TransferTable[], definer: string, submitting: () => void, returned: () => void): Promise<void> {
  await withTriggerSession(context, trigger, async () => {
    const { rows } = await structureTaskQuery<ResultSetHeader>(context, trigger.sql, submitting);
    returned();
    if (rows.warningStatus !== 0) throw Error('创建触发器返回警告');
    const read = (await triggerRows(context, target.database, [trigger.table])).find(row => row.name === trigger.name);
    if (!read || read.definer !== definer || read.sqlMode !== trigger.mode || read.charset !== 'utf8mb4' || read.databaseCollation !== trigger.databaseCollation ||
        read.collation !== trigger.collation || read.tableName !== trigger.table || read.event !== trigger.event || read.timing !== trigger.timing ||
        Number(read.position) !== trigger.position || typeof read.body !== 'string') throw Error('目标触发器目录与预览不一致');
    const definition = definitionMode(tables[0].dialect, trigger.mode);
    const shown = await triggerBodyFromShow(context, target.database, read, definition);
    const allowed = new Set(trigger.references.map(mysqlDataTransferTableKey));
    if ([read.body, shown].some(body => {
      const parsed = relocateMysqlTriggerBody(body, definition, target.database);
      return parsed.signature !== trigger.signature || parsed.references.some(ref => !allowed.has(mysqlDataTransferTableKey(ref.source)));
    }))
      throw Error('目标触发器正文与预览不一致');
  });
}
