import type { SchemaCompareScope } from '../shared/schemaCompare';
import type { TableDefinitionContext } from '../shared/tableColumnPatches';
import { completionQuery } from './completionQuery';
import { resultInsertTriggerVisibility } from './resultInsert';
import { qualified } from './sql';
import { structureTaskQuery, type StructureTaskContext } from './structureDefinition';
import { tableDefinitionTokens, type TableDefinitionToken as Token } from './tableColumnDefinition';

const limit = 128;
const enumWord = (token: Token | undefined) => token?.kind === 'word' ? token.value.toUpperCase() : '';
export const mysqlTriggerSqlMode = /^[A-Z0-9_,]{0,1024}$/;
interface TriggerRow { name: string; tableName: string; event: string; timing: string; position: number | string; body: string | null; sqlMode: string;
  definer: string; charset: string; collation: string; databaseCollation: string; }

export async function triggerRows(context: StructureTaskContext, database: string, tables: readonly string[]) {
  if (!tables.length) return [];
  const { rows } = await completionQuery<TriggerRow[]>(context.managed, context, 'SELECT TRIGGER_NAME AS name, EVENT_OBJECT_TABLE AS tableName, EVENT_MANIPULATION AS event, ' +
    'ACTION_TIMING AS timing, ACTION_ORDER AS position, CASE WHEN OCTET_LENGTH(ACTION_STATEMENT) <= 65536 THEN ACTION_STATEMENT END AS body, ' +
    'SQL_MODE AS sqlMode, DEFINER AS definer, CHARACTER_SET_CLIENT AS charset, COLLATION_CONNECTION AS collation, DATABASE_COLLATION AS databaseCollation ' +
    'FROM information_schema.TRIGGERS WHERE BINARY EVENT_OBJECT_SCHEMA = BINARY ? AND BINARY EVENT_OBJECT_TABLE IN (' +
    tables.map(() => 'BINARY ?').join(', ') + ') ORDER BY BINARY EVENT_OBJECT_TABLE,EVENT_MANIPULATION,ACTION_TIMING,ACTION_ORDER LIMIT ' + (limit + 1),
  [database, ...tables]);
  if (rows.length > limit || new Set(rows.map(row => row.name.toLowerCase())).size !== rows.length) throw Error('触发器目录超过 128 项或名称冲突');
  return rows;
}

export async function assertTriggerGrants(context: StructureTaskContext, endpoint: SchemaCompareScope, tables: readonly string[], dialect: TableDefinitionContext['dialect']) {
  const { rows: raw } = await structureTaskQuery<Record<string, unknown>[]>(context, 'SHOW GRANTS');
  const { rows: modes } = await structureTaskQuery<{ mode: string }[]>(context, 'SELECT @@SESSION.sql_mode AS mode');
  if (raw.length > 256 || Buffer.byteLength(JSON.stringify(raw)) > 512 * 1024 || modes.length !== 1 || !mysqlTriggerSqlMode.test(modes[0].mode))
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

export function definitionMode(dialect: TableDefinitionContext['dialect'], mode: string): TableDefinitionContext {
  const modes = mode.split(',');
  return { dialect, mode: { ansiQuotes: modes.includes('ANSI_QUOTES'), noBackslashEscapes: modes.includes('NO_BACKSLASH_ESCAPES') } };
}

/** 目录与 SHOW 必须独立给出同一触发器、附着表、定义者及正文。原顺序取目录 ACTION_ORDER。 */
export async function readTriggerShowDefinition(context: StructureTaskContext, database: string, row: TriggerRow, definition: TableDefinitionContext) {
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
  return { sql: raw, body: raw.slice(tokens[at].start).trim() };
}
