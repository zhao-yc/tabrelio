import type { ResultSetHeader } from 'mysql2';
import { mysqlDataTransferLimits, type MysqlDataTransferEndpoint } from '../shared/mysqlDataTransfer';
import type { TableDefinitionContext } from '../shared/tableColumnPatches';
import { completionQuery } from './completionQuery';
import type { TransferTable } from './mysqlDataTransfer';
import { relocateMysqlTriggerBody } from './mysqlTransferTriggerBody';
import { resultInsertTriggerVisibility } from './resultInsert';
import { identifier, qualified } from './sql';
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
  sql: string; mode: string; collation: string; databaseCollation: string; event: string; timing: string; position: number; }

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

export async function readTransferTriggers(context: StructureTaskContext, source: MysqlDataTransferEndpoint, target: MysqlDataTransferEndpoint,
  tables: readonly TransferTable[], names: ReadonlyMap<string, string>): Promise<TransferTrigger[]> {
  const dialect = tables[0].dialect, tableNames = tables.map(table => table.name);
  // 名称证明只覆盖同时传输的普通表。视图或其它命名映射不能被触发器当作写入表重定位。
  const renames = new Map(tableNames.map(name => [name, names.get(name)!]));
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
    const actual = relocateMysqlTriggerBody(row.body, definition, source.database, target.database, renames);
    if (relocateMysqlTriggerBody(shownBody, definition, source.database, target.database, renames).signature !== actual.signature)
      throw Error('触发器「' + row.name + '」的 SHOW 正文与目录不一致');
    const table = renames.get(row.tableName)!;
    const sql = 'CREATE TRIGGER ' + qualified(target.database, row.name) + ' ' + row.timing + ' ' + row.event + ' ON ' +
      qualified(target.database, table) + ' FOR EACH ROW\n' + actual.body.trim().replace(/;\s*$/, '');
    bytes += Buffer.byteLength(sql);
    if (bytes > mysqlDataTransferLimits.definitionBytes) throw Error('触发器定义超过传输预算');
    definitions.push({ name: row.name, sourceTable: row.tableName, table, signature: actual.signature, sourceDefiner: row.definer,
      sql, mode: row.sqlMode, collation: row.collation, databaseCollation: row.databaseCollation, position, timing: row.timing, event: row.event });
  }
  if (JSON.stringify(rows) !== JSON.stringify(await triggerRows(context, source.database, tableNames))) throw Error('读取期间源触发器目录已变化，请重新预览');
  return definitions;
}

/** 授权及全批占名核对在建表前完成。数据库默认排序规则影响新触发器的保存上下文。 */
export async function preflightTransferTriggers(context: StructureTaskContext, target: MysqlDataTransferEndpoint,
  tables: readonly TransferTable[], triggers: readonly TransferTrigger[]): Promise<string> {
  const { grants, mode } = await assertTriggerGrants(context, target, tables.map(table => table.name), tables[0].dialect);
  const { rows: session } = await structureTaskQuery<{ charset: string; account: string; binaryLog: string | number; trust: string | number }[]>(context,
    'SELECT @@SESSION.character_set_client AS charset,CURRENT_USER() AS account,@@GLOBAL.log_bin AS binaryLog,@@GLOBAL.log_bin_trust_function_creators AS trust');
  if (session.length !== 1 || session[0].charset !== 'utf8mb4' || !session[0].account) throw Error('无法确认目标触发器账号或连接编码');
  if (!triggers.length) return session[0].account;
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
  return session[0].account;
}

/** 全部新表持有事务内元数据锁时检查，触发器不能在检查与批量导入之间被并发安装。 */
export async function assertTransferTriggerTargetsEmpty(context: StructureTaskContext, database: string, tables: readonly string[]): Promise<void> {
  if ((await triggerRows(context, database, tables)).length) throw Error('目标表已存在触发器，请重新核对，未导入记录或安装触发器');
}

/** 目标在数据提交后按事件顺序装配。返回前逐个确认正文、会话参数、所属表和顺序。 */
export async function writeTransferTrigger(context: StructureTaskContext, target: MysqlDataTransferEndpoint, trigger: TransferTrigger,
  tables: readonly TransferTable[], definer: string, submitting: () => void, returned: () => void): Promise<void> {
  const { rows: session } = await structureTaskQuery<{ mode: string; collation: string }[]>(context,
    'SELECT @@SESSION.sql_mode AS mode, @@SESSION.collation_connection AS collation');
  if (session.length !== 1 || !sqlMode.test(session[0].mode) || !collation.test(session[0].collation)) throw Error('无法确认触发器执行连接设置');
  try {
    await structureTaskQuery(context, "SET SESSION sql_mode = '" + trigger.mode + "', SESSION collation_connection = '" + trigger.collation + "'");
    const { rows } = await structureTaskQuery<ResultSetHeader>(context, trigger.sql, submitting);
    returned();
    if (rows.warningStatus !== 0) throw Error('创建触发器返回警告');
    const read = (await triggerRows(context, target.database, [trigger.table])).find(row => row.name === trigger.name);
    if (!read || read.definer !== definer || read.sqlMode !== trigger.mode || read.charset !== 'utf8mb4' || read.databaseCollation !== trigger.databaseCollation ||
        read.collation !== trigger.collation || read.tableName !== trigger.table || read.event !== trigger.event || read.timing !== trigger.timing ||
        Number(read.position) !== trigger.position || typeof read.body !== 'string') throw Error('目标触发器目录与预览不一致');
    const definition = definitionMode(tables[0].dialect, trigger.mode);
    const names = new Map(tables.map(table => [table.name, table.name]));
    const shown = await triggerBodyFromShow(context, target.database, read, definition);
    if ([read.body, shown].some(body => relocateMysqlTriggerBody(body, definition, target.database, target.database, names).signature !== trigger.signature))
      throw Error('目标触发器正文与预览不一致');
  } finally {
    await structureTaskQuery(context, "SET SESSION sql_mode = '" + session[0].mode + "', SESSION collation_connection = '" + session[0].collation + "'");
  }
}
