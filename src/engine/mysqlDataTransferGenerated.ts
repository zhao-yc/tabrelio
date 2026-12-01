import { mysqlDataTransferLimits as limits, type MysqlDataTransferEndpoint } from '../shared/mysqlDataTransfer';
import type { TableColumnDefinitionDocument, TableDefinitionContext } from '../shared/tableColumnPatches';
import { completionQuery } from './completionQuery';
import { assertTableCheckExpression } from './tableCheckDefinition';
import { tableDefinitionTokens, type TableDefinitionToken } from './tableColumnDefinition';
import type { StructureTaskContext } from './structureDefinition';

const word = (token: TableDefinitionToken | undefined) => token?.kind === 'word' ? token.value.toUpperCase() : '';
const symbol = (token: TableDefinitionToken | undefined, value: string) => token?.kind === 'symbol' && token.value === value;
const columnKind = (extra: string) => /^(VIRTUAL|STORED|PERSISTENT) GENERATED$/i.exec(extra)?.[1]?.toUpperCase().replace('PERSISTENT', 'STORED');
const mariaScalarCalls = new Set(['ABS', 'ASCII', 'BIN', 'BIT_COUNT', 'CAST', 'CEIL', 'CEILING', 'CHAR', 'CHAR_LENGTH', 'CHARACTER_LENGTH',
  'COALESCE', 'CONCAT', 'CONCAT_WS', 'CONV', 'CONVERT', 'DATE', 'DATE_ADD', 'DATE_FORMAT', 'DATE_SUB', 'DATEDIFF', 'DAY', 'DAYOFMONTH',
  'EXTRACT', 'FLOOR', 'GREATEST', 'HEX', 'IF', 'IFNULL', 'INSTR', 'ISNULL', 'JSON_ARRAY', 'JSON_CONTAINS', 'JSON_EXTRACT', 'JSON_LENGTH',
  'JSON_OBJECT', 'JSON_TYPE', 'JSON_UNQUOTE', 'JSON_VALID', 'JSON_VALUE', 'LCASE', 'LEAST', 'LEFT', 'LENGTH', 'LOCATE', 'LOWER', 'LPAD',
  'LTRIM', 'MOD', 'MONTH', 'NULLIF', 'OCTET_LENGTH', 'REGEXP_REPLACE', 'REPLACE', 'REVERSE', 'RIGHT', 'ROUND', 'RPAD', 'RTRIM',
  'SIGN', 'SUBSTR', 'SUBSTRING', 'SUBSTRING_INDEX', 'TIME', 'TRIM', 'TRUNCATE', 'UCASE', 'UNHEX', 'UPPER', 'YEAR']);
const mariaSessionWords = new Set(['CURRENT_DATE', 'CURRENT_TIME', 'CURRENT_TIMESTAMP', 'CURRENT_USER', 'CURRENT_ROLE',
  'LOCALTIME', 'LOCALTIMESTAMP', 'SESSION_USER', 'SYSTEM_USER', 'USER', 'NEXT', 'PREVIOUS']);
const groupWords = new Set(['AND', 'OR', 'XOR', 'NOT', 'IN', 'WHEN', 'THEN', 'ELSE', 'BETWEEN', 'CASE']);
const castTypes = new Set(['BINARY', 'CHAR', 'DATE', 'DATETIME', 'DECIMAL', 'DOUBLE', 'FLOAT', 'TIME']);

/** MariaDB 表达式可能使用非确定函数或 UDF，可迁移表达式只允许已核对的内置函数。 */
export function isPortableMariaExpression(tokens: TableDefinitionToken[]): boolean {
  return tokens.every((token, index) => {
    if (symbol(token, '@') || symbol(token, '.') || mariaSessionWords.has(word(token))) return false;
    if (!['word', 'identifier'].includes(token.kind) || !symbol(tokens[index + 1], '(')) return true;
    return mariaScalarCalls.has(word(token)) || groupWords.has(word(token)) ||
      word(tokens[index - 1]) === 'AS' && castTypes.has(word(token));
  });
}

/** MySQL 目录可能按原字节转义引号和反斜杠。只用已核对的 SHOW 表达式生成 DDL。 */
export function matchesTransferCatalogExpression(sql: string, key: string, catalog: string, context: TableDefinitionContext): boolean {
  if (context.dialect === 'mysql') {
    const escaped = sql.trim().replace(/[\\']/g, char => '\\' + char);
    if (catalog === escaped || catalog === Buffer.from(escaped, 'utf8').toString('latin1')) return true;
  }
  try { return assertTableCheckExpression(catalog, context).key === key; }
  catch { return false; }
}

/** SHOW 和独立列目录共同确定哪些字段由服务器计算，并核对实际表达式及存储方式。 */
export async function readTransferGeneratedColumns(context: StructureTaskContext, target: MysqlDataTransferEndpoint & { table: string },
  doc: TableColumnDefinitionDocument, extras: [string, string][] | undefined): Promise<Set<string>> {
  const declared = doc.columns.filter(column => column.attributes.some(attribute => attribute.kind === 'generated'));
  const reported = extras?.filter(([, extra]) => /\b(?:VIRTUAL|STORED|PERSISTENT)\s+GENERATED\b/i.test(extra)) ?? [];
  const unreadable = '表 ' + target.table + ' 的生成列目录与完整定义不一致';
  if (declared.length !== reported.length || declared.length && declared.length === doc.columns.length) throw Error(unreadable);
  if (!declared.length) return new Set();
  const { rows } = await completionQuery<{ name: string; extra: string; expression: string }[]>(context.managed, context,
    'SELECT COLUMN_NAME AS name, EXTRA AS extra, GENERATION_EXPRESSION AS expression FROM information_schema.COLUMNS ' +
    'WHERE BINARY TABLE_SCHEMA = BINARY ? AND BINARY TABLE_NAME = BINARY ? AND GENERATION_EXPRESSION IS NOT NULL ' +
    'AND GENERATION_EXPRESSION <> \'\' ORDER BY ORDINAL_POSITION LIMIT ' + (limits.columns + 1), [target.database, target.table]);
  if (rows.length !== declared.length || Buffer.byteLength(JSON.stringify(rows)) > limits.definitionBytes) throw Error(unreadable);
  for (const [i, column] of declared.entries()) {
    const attribute = column.attributes.find(item => item.kind === 'generated')!;
    const tokens = tableDefinitionTokens(attribute.raw, doc.context);
    const opening = tokens.find(token => symbol(token, '(')), explicitStorage = !symbol(tokens.at(-1), ')');
    const storage = explicitStorage ? word(tokens.at(-1)).replace('PERSISTENT', 'STORED') : 'VIRTUAL';
    const closing = tokens.at(explicitStorage ? -2 : -1);
    const row = rows[i], [name, extra] = reported[i];
    if (!opening || !closing || !symbol(closing, ')') || !['VIRTUAL', 'STORED'].includes(storage) ||
        row.name !== column.name || name !== column.name || row.extra !== extra || columnKind(extra) !== storage ||
        typeof row.expression !== 'string' || column.default.kind !== 'none' ||
        column.attributes.some(item => item.kind === 'auto-increment' || item.kind === 'on-update')) throw Error(unreadable);
    const sql = attribute.raw.slice(opening.end, closing.start), key = assertTableCheckExpression(sql, doc.context).key;
    if (!matchesTransferCatalogExpression(sql, key, row.expression, doc.context)) throw Error(unreadable + '，字段「' + column.name + '」');
    if (doc.context.dialect === 'mariadb' && !isPortableMariaExpression(tableDefinitionTokens(sql, doc.context)))
      throw Error('生成列「' + column.name + '」依赖无法验证可重复计算的表达式');
  }
  return new Set(declared.map(column => column.name));
}
