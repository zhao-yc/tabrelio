import { postgresDdlText } from '../shared/postgresCreateTable';
import { readControlledEmptyJsonDefault, readControlledUtf8HexDefault, type ReadColumnDefault, type TableDefinitionContext } from '../shared/tableColumnPatches';
import { mysqlJsonTransferNormalizer, readCrossEngineJsonText } from './crossEngineJson';
import { readPostgresCastText } from './crossEngineStructureDefaults';
import type { StructureTaskContext } from './structureDefinition';
import { tableDefinitionTokens } from './tableColumnDefinition';

function jsonDefaultText(value: string | undefined) {
  if (value === undefined || !postgresDdlText.safeParse(value).success) return;
  try { readCrossEngineJsonText(value); return value; }
  catch { return undefined; }
}

/** 只读目录中有明确类型的常量，函数和运算表达式仍留在预览备注中。 */
export function readPostgresJsonDefault(expression: string | null | undefined, type: string) {
  if (type === 'json' || type === 'jsonb')
    return jsonDefaultText(readPostgresCastText(expression, type) ?? readPostgresCastText(expression, 'pg_catalog.' + type));
}

/** 使用 UTF-8 十六进制常量，规避 SQL 模式和 SHOW CREATE 对补充平面字符的转码。 */
export function mysqlJsonDefaultSql(value: string) {
  return '(CONVERT(0x' + Buffer.from(value, 'utf8').toString('hex') + ' USING utf8mb4))';
}

/** 回读本应用生成的常量表达式，只接受可逐字节往返的 UTF-8。 */
export function readMysqlHexJsonDefault(sql: string) {
  return jsonDefaultText(readControlledUtf8HexDefault(sql));
}

/** 只识别内置空容器和可核对的字面量，不把来源表达式作为 SQL 执行。 */
export function readMysqlJsonDefault(value: ReadColumnDefault, context: TableDefinitionContext) {
  if (value.kind === 'expression') {
    const constant = readMysqlHexJsonDefault(value.sql) ?? readControlledEmptyJsonDefault(value.sql);
    if (constant !== undefined) return constant;
    const raw = value.sql.trim(), body = raw.startsWith('(') && raw.endsWith(')') ? raw.slice(1, -1).trim() : raw;
    const tokens = tableDefinitionTokens(body, context);
    const introduced = tokens.length === 2 && tokens[0].kind === 'word' && tokens[0].value.toLowerCase() === '_utf8mb4';
    const literal = tokens.length === 1 ? tokens[0] : introduced ? tokens[1] : undefined;
    // MySQL 会把原生 JSON 默认表达式中的部分字符在 SHOW CREATE 中显示为问号。
    if (literal?.kind === 'string' && !/[?\uFFFD]/u.test(literal.value)) return jsonDefaultText(literal.value);
  }
  if (value.kind === 'literal' && value.valueType === 'text' && (!value.introducer || value.introducer.toLowerCase() === '_utf8mb4') &&
      !/[?\uFFFD]/u.test(value.value)) return jsonDefaultText(value.value);
}

/** 使用服务器实际存储的序列化结果。读源端时也先核对常量，避免搬运会改变的字面值。 */
export async function nativeMysqlJsonDefaults(context: StructureTaskContext, dialect: 'mysql' | 'mariadb',
  defaults: readonly { name: string; value: string }[]) {
  const normalize = mysqlJsonTransferNormalizer(context, { dialect, columns: defaults.map(({ name }) => ({ name, typeName: 'JSON' })) });
  const row = defaults.map(({ value }) => Buffer.from(value, 'utf8').toString('hex'));
  await normalize?.([row]);
  return row.map(value => Buffer.from(value, 'hex').toString('utf8'));
}
