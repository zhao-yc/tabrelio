import type { ResultSetHeader } from 'mysql2';
import { mysqlDataTransferLimits, mysqlDataTransferTableKey, type MysqlDataTransferConfiguration, type MysqlDataTransferEndpoint,
  type MysqlDataTransferTableReference } from '../shared/mysqlDataTransfer';
import type { TableDefinitionContext } from '../shared/tableColumnPatches';
import { validateTableEncodingPair, type TableEncodingPair } from '../shared/tableDefaultEncoding';
import { completionQuery } from './completionQuery';
import type { TransferTable } from './mysqlDataTransfer';
import { relocateMysqlTriggerBody, type TriggerBodyCompilation, type TriggerReference } from './mysqlTransferTriggerBody';
import { hasDirectMysqlTablePrivilege, resultInsertTriggerVisibility } from './resultInsert';
import { readTransferTableId } from './mysqlDataTransferParents';
import { readSchemaComparisonTarget } from './schemaCompare';
import { schemaCompareDmlSignature, schemaComparePortableDmlProof, type PortableDmlProof } from './schemaCompareProjection';
import { identifier, qualified, stringLiteral } from './sql';
import { structureTaskQuery, type StructureTaskContext } from './structureDefinition';
import { tableDefinitionTokens, type TableDefinitionToken as Token } from './tableColumnDefinition';
import { readTableDefaultEncodingCatalog } from './tableDefaultEncodingCatalog';
import { transferEncodingKey } from './mysqlDataTransferCollations';

const limit = 128;
const enumWord = (token: Token | undefined) => token?.kind === 'word' ? token.value.toUpperCase() : '';
const sqlMode = /^[A-Z0-9_,]{0,1024}$/;
const collation = /^utf8mb4_[A-Za-z0-9_]{1,240}$/;
const query = <T>(context: StructureTaskContext, sql: string, values: string[]) => completionQuery<T[]>(context.managed, context, sql, values);
interface TriggerRow { name: string; tableName: string; event: string; timing: string; position: number | string; body: string; sqlMode: string;
  definer: string; charset: string; collation: string; databaseCollation: string; }
export interface TransferTrigger { name: string; sourceTable: string; table: string; signature: string; sourceDefiner: string;
  sql: string; mode: string; collation: string; databaseCollation: string; event: string; timing: string; position: number;
  references: MysqlDataTransferTableReference[]; compilations?: TriggerBodyCompilation[];
  portable?: { body: string; databaseEncoding: TableEncodingPair; explicitCollations: TableEncodingPair[] }; }
interface TriggerDependency extends TriggerReference { target?: MysqlDataTransferTableReference; signature?: string; portable?: PortableDmlProof; }
export interface TransferTriggerSource { definitions: TransferTrigger[]; dependencies: TriggerDependency[]; encodings?: TableEncodingPair[]; }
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

/** 补选和预览采用同一份已核对的原始正文，防止目录变化或不支持的语句漏报依赖。 */
async function* verifiedTriggerBodies(context: StructureTaskContext, source: MysqlDataTransferEndpoint,
  tableNames: readonly string[], dialect: TableDefinitionContext['dialect']) {
  await assertTriggerGrants(context, source, tableNames, dialect);
  const rows = await triggerRows(context, source.database, tableNames);
  const ordering = new Map<string, number>();
  for (const row of rows) {
    const scope = JSON.stringify([row.tableName, row.timing, row.event]), position = Number(row.position);
    if (!['INSERT', 'UPDATE', 'DELETE'].includes(row.event) || !['BEFORE', 'AFTER'].includes(row.timing) || row.charset !== 'utf8mb4' ||
        !tableNames.includes(row.tableName) || typeof row.body !== 'string' || !row.body || !sqlMode.test(row.sqlMode) ||
        !collation.test(row.collation) || !/^[a-zA-Z0-9_]{1,255}$/.test(row.databaseCollation) || position !== (ordering.get(scope) ?? 0) + 1)
      throw Error('触发器「' + row.name + '」的编码、事件、执行顺序或定义无法核对');
    ordering.set(scope, position);
    const definition = definitionMode(dialect, row.sqlMode);
    const shownBody = await triggerBodyFromShow(context, source.database, row, definition);
    const original = relocateMysqlTriggerBody(row.body, definition, source.database);
    if (relocateMysqlTriggerBody(shownBody, definition, source.database).signature !== original.signature)
      throw Error('触发器「' + row.name + '」的 SHOW 正文与目录不一致');
    yield { row, position, definition, original };
  }
  if (JSON.stringify(rows) !== JSON.stringify(await triggerRows(context, source.database, tableNames)))
    throw Error('读取期间源触发器目录已变化，请重新预览');
}

/** 目录任务只返回依赖库表名。目标表的定义、权限及正文编译由传输预览核对。 */
export async function readMysqlTriggerReferences(context: StructureTaskContext, source: MysqlDataTransferEndpoint, tableNames: readonly string[]) {
  const tables = new Map<string, Map<string, MysqlDataTransferTableReference>>();
  if (!tableNames.length) return tables;
  const dialect = context.managed.status.dialect;
  if (dialect !== 'mysql' && dialect !== 'mariadb') throw Error('触发器传输需要 MySQL 或 MariaDB');
  const keys = new Set<string>();
  for await (const { row, original } of verifiedTriggerBodies(context, source, tableNames, dialect)) {
    const references = tables.get(row.tableName) ?? new Map<string, MysqlDataTransferTableReference>();
    for (const { source: ref } of original.references) {
      const key = mysqlDataTransferTableKey(ref);
      references.set(key, ref); keys.add(key);
    }
    if (keys.size > mysqlDataTransferLimits.viewDependencies) throw Error('所选触发器直接引用的表超过 128 张');
    tables.set(row.tableName, references);
  }
  return tables;
}

async function readTriggerDependency(context: StructureTaskContext, endpoint: MysqlDataTransferEndpoint,
  ref: MysqlDataTransferTableReference, portable = false) {
  const { rows } = await query<{ kind: string; engine: string; partition: string | null }>(context,
    'SELECT t.TABLE_TYPE AS kind, t.ENGINE AS engine, p.PARTITION_NAME AS `partition` FROM information_schema.TABLES t ' +
    'JOIN information_schema.PARTITIONS p ON BINARY p.TABLE_SCHEMA = BINARY t.TABLE_SCHEMA AND BINARY p.TABLE_NAME = BINARY t.TABLE_NAME ' +
    'WHERE BINARY t.TABLE_SCHEMA = BINARY ? AND BINARY t.TABLE_NAME = BINARY ? LIMIT 2', [ref.database, ref.table]);
  if (rows.length !== 1 || rows[0].kind !== 'BASE TABLE' || rows[0].engine !== 'InnoDB' || rows[0].partition !== null)
    throw Error('未找到可核对的普通 InnoDB 触发器依赖表「' + ref.database + '.' + ref.table + '」');
  // 读源快照时持有事务内元数据锁；目标安装前会再次复核定义及原生编号。
  await structureTaskQuery(context, 'SELECT 1 FROM ' + qualified(ref.database, ref.table) + ' LIMIT 0');
  return readSchemaComparisonTarget(context, { ...endpoint, ...ref }, { generated: portable });
}

export async function readTransferTriggers(context: StructureTaskContext,
  request: Pick<MysqlDataTransferConfiguration, 'source' | 'target' | 'triggerMappings'>,
  tables: readonly TransferTable[], names: ReadonlyMap<string, string>, crossVersion = false, crossFamily = false,
  existingSources: ReadonlySet<string> = new Set()): Promise<TransferTriggerSource> {
  const { source, target, triggerMappings } = request;
  const dialect = tables[0].dialect, tableNames = tables.map(table => table.name);
  const renames = new Map(tableNames.map(name => [name, names.get(name)!]));
  const explicit = new Map(triggerMappings?.map(item => [mysqlDataTransferTableKey(item.source), item.target]));
  const destinationNames = new Set([...names.values()].map(name => name.toLowerCase()));
  const depends = new Map<string, TriggerDependency>();
  const selected = (ref: MysqlDataTransferTableReference) => ref.database === source.database && renames.has(ref.table);
  const selectedExisting = (ref: MysqlDataTransferTableReference) => ref.database === source.database && existingSources.has(ref.table);
  const targetOf = (ref: MysqlDataTransferTableReference) => selected(ref) || selectedExisting(ref) ? { database: target.database, table: names.get(ref.table)! } :
    explicit.get(mysqlDataTransferTableKey(ref));
  let catalog: Map<string, TableEncodingPair> | undefined;
  const encodings = new Map<string, TableEncodingPair>();
  const noteEncoding = (pair: TableEncodingPair) => encodings.set(transferEncodingKey(pair), pair);
  const definitions: TransferTrigger[] = [];
  let bytes = 0;
  for await (const { row, position, definition, original } of verifiedTriggerBodies(context, source, tableNames, dialect)) {
    for (const reference of original.references) {
      if (selected(reference.source)) continue;
      const key = mysqlDataTransferTableKey(reference.source), before = depends.get(key), mapped = targetOf(reference.source);
      if (selectedExisting(reference.source) && explicit.has(key)) throw Error('批内触发器依赖使用表名配对，请移除重复的独立映射');
      if (mapped && !selectedExisting(reference.source) && mapped.database.toLowerCase() === target.database.toLowerCase() && destinationNames.has(mapped.table.toLowerCase()))
        throw Error('触发器依赖必须映射到已有表，不能占用本批要创建的名称');
      depends.set(key, { ...reference, privileges: [...new Set([...(before?.privileges ?? []), ...reference.privileges])].sort(), ...(mapped ? { target: mapped } : {}) });
    }
    if (depends.size > mysqlDataTransferLimits.tables) throw Error('批次外触发器依赖超过 32 张表，请缩小选择范围');
    // 未配对时只保留发现结果。引擎不会授权预览中的任何 DDL。
    const actual = relocateMysqlTriggerBody(row.body, definition, source.database, ref => targetOf(ref) ?? ref, crossVersion);
    const table = renames.get(row.tableName)!;
    const body = actual.body.trim().replace(/;\s*$/, '');
    const sql = transferTriggerSql(target.database, row.name, table, row.timing, row.event, body);
    let portable: TransferTrigger['portable'];
    if (crossFamily) {
      const encodingsByName = catalog ??= new Map((await readTableDefaultEncodingCatalog(context)).candidates.map(pair => [pair.collation, pair]));
      const pair = (name: string) => {
        const found = encodingsByName.get(name);
        if (!found) throw Error('无法核对触发器「' + row.name + '」的来源排序规则「' + name + '」');
        return found;
      };
      portable = { body, databaseEncoding: pair(row.databaseCollation), explicitCollations: actual.collationNames.map(pair) };
      for (const encoding of [{ charset: 'utf8mb4', collation: row.collation }, portable.databaseEncoding, ...portable.explicitCollations])
        noteEncoding(encoding);
    }
    bytes += Buffer.byteLength(sql) + (crossVersion ? Buffer.byteLength(JSON.stringify(actual.compilations)) : 0) +
      (portable ? Buffer.byteLength(JSON.stringify(portable)) : 0);
    if (bytes > mysqlDataTransferLimits.definitionBytes) throw Error('触发器定义超过传输预算');
    definitions.push({ name: row.name, sourceTable: row.tableName, table, signature: actual.signature, sourceDefiner: row.definer,
      sql, mode: row.sqlMode, collation: row.collation, databaseCollation: row.databaseCollation, position, timing: row.timing, event: row.event,
      references: original.references.map(reference => targetOf(reference.source) ?? reference.source),
      ...(portable ? { portable } : {}),
      ...(crossVersion ? { compilations: actual.compilations } : {}) });
  }
  const dependencies = [...depends.values()];
  if (dependencies.some(item => !item.target)) return { definitions: [], dependencies,
    ...(encodings.size ? { encodings: [...encodings.values()] } : {}) };
  for (const dependency of dependencies) {
    const snapshot = await readTriggerDependency(context, source, dependency.source, crossFamily);
    if (crossFamily) {
      dependency.portable = schemaComparePortableDmlProof(snapshot);
      bytes += Buffer.byteLength(JSON.stringify(dependency.portable));
      if (bytes > mysqlDataTransferLimits.definitionBytes) throw Error('触发器及其依赖定义超过传输预算');
      for (const column of dependency.portable.encodings) if (column.charset !== null || column.collation !== null)
        noteEncoding(validateTableEncodingPair({ charset: column.charset ?? '', collation: column.collation ?? '' }));
    } else dependency.signature = schemaCompareDmlSignature(snapshot);
  }
  return { definitions, dependencies, ...(encodings.size ? { encodings: [...encodings.values()] } : {}) };
}

function transferTriggerSql(database: string, name: string, table: string, timing: string, event: string, body: string): string {
  return 'CREATE TRIGGER ' + qualified(database, name) + ' ' + timing + ' ' + event + ' ON ' + qualified(database, table) + ' FOR EACH ROW\n' + body;
}

/** NO_AUTO_CREATE_USER 只影响被正文语法排除的 GRANT。其余保存模式要求目标完整还原。 */
async function projectTrigger(context: StructureTaskContext, target: MysqlDataTransferEndpoint, trigger: TransferTrigger,
  table: TransferTable, mapped: ReadonlyMap<string, string>, modes: Map<string, string>): Promise<TransferTrigger> {
  const source = trigger.portable;
  const definition = table.portableDefinition;
  if (!source || !definition || !('key' in definition)) throw Error('缺少触发器「' + trigger.name + '」的跨系列定义');
  const dialect = table.dialect;
  const select = (pair: TableEncodingPair) => mapped.get(transferEncodingKey(pair)) ?? pair.collation;
  const collation = select({ charset: 'utf8mb4', collation: trigger.collation });
  const flags = trigger.mode.split(',').filter(flag => flag && !(dialect === 'mysql' && flag === 'NO_AUTO_CREATE_USER'));
  const intended = flags.join(',');
  let mode = modes.get(intended);
  if (mode === undefined) {
    try {
      mode = await withTriggerSession(context, { mode: intended, collation }, async () => {
        const { rows } = await structureTaskQuery<{ mode: string }[]>(context, 'SELECT @@SESSION.sql_mode AS mode');
        const observed = rows[0]?.mode;
        if (rows.length !== 1 || typeof observed !== 'string' || !sqlMode.test(observed) ||
            observed.split(',').filter(Boolean).sort().join(',') !== [...flags].sort().join(','))
          throw Error('目标改变了触发器保存的 SQL 模式');
        return observed;
      });
      modes.set(intended, mode);
    } catch (cause) {
      context.checkCancelled();
      throw new TriggerCompilationError('目标不能还原触发器「' + trigger.name + '」保存的 SQL 模式或连接排序规则', { cause });
    }
  }
  const explicit = new Map(source.explicitCollations.map(pair => [pair.collation, select(pair)]));
  const rowCharsets = new Map(definition.encodings.map(column => [column.name.toLowerCase(), column.charset]));
  const actual = relocateMysqlTriggerBody(source.body, definitionMode(dialect, mode), target.database, undefined, true, {
    collations: explicit, rowCharsets,
  });
  return { ...trigger, mode, collation, databaseCollation: select(source.databaseEncoding), signature: actual.signature,
    compilations: actual.compilations, sql: transferTriggerSql(target.database, trigger.name, trigger.table, trigger.timing, trigger.event, actual.body) };
}

/** 授权及全批占名核对在建表前完成。数据库默认排序规则影响新触发器的保存上下文。 */
export async function preflightTransferTriggers(context: StructureTaskContext, target: MysqlDataTransferEndpoint,
  tables: readonly TransferTable[], source: TransferTriggerSource, mapped?: ReadonlyMap<string, string>, tablesReady = false) {
  const { dependencies } = source;
  const dialect = tables[0].dialect;
  const { grants, mode } = await assertTriggerGrants(context, target, tables.map(table => table.name), dialect);
  const { rows: session } = await structureTaskQuery<{ charset: string; account: string; binaryLog: string | number; trust: string | number }[]>(context,
    'SELECT @@SESSION.character_set_client AS charset,CURRENT_USER() AS account,@@GLOBAL.log_bin AS binaryLog,@@GLOBAL.log_bin_trust_function_creators AS trust');
  if (session.length !== 1 || session[0].charset !== 'utf8mb4' || !session[0].account) throw Error('无法确认目标触发器账号或连接编码');
  const existing: { ref: MysqlDataTransferTableReference; id: string }[] = [];
  if (!source.definitions.length) return { account: session[0].account, existing, definitions: [] as TransferTrigger[] };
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
  if (schemas.length !== 1) throw Error('无法核对目标库的默认排序规则');
  if (mapped && source.definitions.some(trigger => {
    const pair = trigger.portable?.databaseEncoding;
    return !pair || (mapped.get(transferEncodingKey(pair)) ?? pair.collation) !== schemas[0].collation;
  })) throw Error('触发器保存的库排序规则须映射到目标库默认值「' + schemas[0].collation + '」');
  if (!mapped && source.definitions.some(trigger => trigger.databaseCollation !== schemas[0].collation))
    throw Error('目标库默认排序规则与源触发器保存环境不同');
  if (!mapped) {
    const { rows: collations } = await structureTaskQuery<{ name: string }[]>(context,
      "SELECT COLLATION_NAME AS name FROM information_schema.COLLATIONS WHERE CHARACTER_SET_NAME = 'utf8mb4'");
    if (source.definitions.some(trigger => !collations.some(item => item.name === trigger.collation))) throw Error('目标实例缺少源触发器所用排序规则');
  }
  const targetModes = new Map<string, string>(), triggers: TransferTrigger[] = [];
  const tablesByName = new Map(tables.map(table => [table.name, table]));
  for (const trigger of source.definitions) {
    const table = tablesByName.get(trigger.table);
    if (!table) throw Error('无法核对触发器「' + trigger.name + '」附着的目标表');
    triggers.push(mapped ? await projectTrigger(context, target, trigger, table, mapped, targetModes) : trigger);
  }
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
    const snapshot = await readTriggerDependency(context, target, ref, !!mapped);
    let matches: boolean;
    if (mapped && dependency.portable) {
      const actual = schemaComparePortableDmlProof(snapshot);
      const encodings = dependency.portable.encodings.map(column => !column.charset || !column.collation ? column : {
        ...column, collation: mapped.get(transferEncodingKey({ charset: column.charset, collation: column.collation })) ?? column.collation,
      });
      matches = actual.signature === dependency.portable.signature && JSON.stringify(actual.encodings) === JSON.stringify(encodings);
    } else matches = !mapped && schemaCompareDmlSignature(snapshot) === dependency.signature;
    if (!matches)
      throw Error('目标触发器依赖表「' + ref.database + '.' + ref.table + '」的字段、索引或约束与来源不一致');
    if (id !== await readTransferTableId(context, endpoint, ref.table)) throw Error('读取期间目标触发器依赖表已重建');
    existing.push({ ref, id });
  }
  await assertTransferTriggerCompilations(context, target, tables, triggers, tablesReady);
  return { account: session[0].account, existing, definitions: triggers };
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
async function withTriggerSession<T>(context: StructureTaskContext, trigger: Pick<TransferTrigger, 'mode' | 'collation'>, operation: () => Promise<T>): Promise<T> {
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
