import { scanPostgresFormattingTokens } from '../../shared/postgresSql';
import type { PostgresStructureResult } from '../../shared/postgresStructure';
import type { PostgresConnection } from './connection';

type ColumnType = Pick<PostgresStructureResult['columns'][number], 'type' | 'collation' | 'generation' | 'identity'>;
const integerLimits = {
  smallint: ['-32768', '32767'],
  integer: ['-2147483648', '2147483647'],
  bigint: ['-9223372036854775808', '9223372036854775807'],
} as const;
type Integer = keyof typeof integerLimits;
type Shape = { kind: 'text'; sql: string; length?: number } |
  { kind: 'integer'; sql: string; range: readonly [string, string] } |
  { kind: 'numeric'; sql: string; limits?: { precision: number; scale: number } };

function shape(type: string): Shape | undefined {
  if (type === 'text') return { kind: 'text', sql: 'pg_catalog.text' };
  const char = /^character varying(?:\(([1-9]\d{0,7})\))?$/.exec(type);
  if (char) {
    const length = char[1] ? Number(char[1]) : undefined;
    if (length !== undefined && length > 10_485_760) return;
    return { kind: 'text', sql: 'pg_catalog.varchar' + (length === undefined ? '' : `(${length})`), length };
  }
  if (Object.hasOwn(integerLimits, type)) {
    const size = type as Integer;
    return { kind: 'integer', sql: size, range: integerLimits[size] };
  }
  const numeric = /^numeric(?:\(([1-9]\d{0,3}),(-?\d{1,4})\))?$/.exec(type);
  if (!numeric) return;
  if (numeric[1] === undefined) return { kind: 'numeric', sql: 'pg_catalog.numeric' };
  const precision = Number(numeric[1]), scale = Number(numeric[2]);
  if (precision > 1000 || Math.abs(scale) > 1000) return;
  return { kind: 'numeric', sql: `pg_catalog.numeric(${precision},${scale})`, limits: { precision, scale } };
}

/** 在转换前核对原值，避免 varchar 显式转换截断空格，也避免 numeric 缩放和转整数时舍入。 */
export function postgresStructureTypeChange(source: ColumnType, target: ColumnType) {
  if (source.generation || target.generation || source.identity || target.identity || source.collation !== target.collation) return;
  const desired = shape(source.type), current = shape(target.type);
  if (!desired || !current) return;
  let invalid: ((expression: string) => string) | undefined;
  if (desired.kind === 'text' || current.kind === 'text') {
    if (desired.kind !== 'text' || current.kind !== 'text') return;
    const length = desired.length;
    if (length !== undefined && length < (current.length ?? Infinity))
      invalid = expression => `pg_catalog.char_length((${expression})::pg_catalog.text) > ${length}`;
  } else if (desired.kind === 'integer') {
    const [min, max] = desired.range;
    if (current.kind === 'numeric' || BigInt(current.range[0]) < BigInt(min) || BigInt(current.range[1]) > BigInt(max)) {
      invalid = expression => {
        const value = `((${expression})::pg_catalog.numeric)`;
        return `${value} < (${min})::pg_catalog.numeric OR ${value} > ${max}::pg_catalog.numeric OR ${value} <> pg_catalog.trunc(${value})`;
      };
    }
  } else if (desired.limits) {
    const { precision, scale } = desired.limits;
    const digits = precision - scale;
    // 有限 numeric 的 NaN 可继续保存，Infinity 只允许出现在不限精度的 numeric。
    const wider = current.kind === 'numeric' && current.limits
      ? scale >= current.limits.scale && digits >= current.limits.precision - current.limits.scale
      : current.kind === 'integer' && scale >= 0 && digits >= current.range[1].length;
    if (!wider) invalid = expression => {
      const value = `((${expression})::pg_catalog.numeric)`;
      return `${value} <> 'NaN'::pg_catalog.numeric AND (pg_catalog.abs(${value}) >= 1e${digits}::pg_catalog.numeric OR ${value} <> pg_catalog.trunc(${value}, ${scale}))`;
    };
  }
  return { current: current.sql, desired: desired.sql, invalid, family: desired.kind === 'text' ? 'text' as const : 'numeric' as const };
}

type Conversion = NonNullable<ReturnType<typeof postgresStructureTypeChange>>;
export type PostgresStructureConversionCheck = { name: string; field: string; change: Conversion; retainedDefault?: string };
export type PostgresStructureDefaultConversion = { name: string; change: Conversion; retainedDefault: string };
const budget = () => ({ rows: 2, bytes: 8192 });
const constantValue = String.raw`(?:NULL|[+-]?\s*(?:¤|(?:\d+(?:\.\d*)?|\.\d+)(?:E[+-]?\d+)?))`;
const constantType = String.raw`(?:smallint|integer|bigint|int2|int4|int8|text|(?:numeric|varchar|character\s+varying)(?:\s*\(\s*\d+(?:\s*,\s*-?\s*\d+)?\s*\))?)`;
const constantCast = String.raw`::\s*(?:pg_catalog\s*\.\s*)?${constantType}`;
const constantExpression = new RegExp(String.raw`^(?:\(\s*)*${constantValue}(?:\s*\)|\s*${constantCast})*$`, 'i');

/** 只求值目录反编译出的标量常量及内置类型转换。默认函数需要用户明确选择同步。 */
export function isPostgresStructureConstant(expression: string) {
  const tokens = scanPostgresFormattingTokens(expression, 48, true);
  if (!tokens || tokens.some(token => token.kind === 'comment')) return false;
  const syntax = tokens.map(token => token.kind === 'literal' ? '¤' : expression.slice(token.start, token.end)).join(' ');
  return constantExpression.test(syntax);
}

/** 检查所选字段共用一次目标扫描。预览和持锁执行各自读取目标当前数据。 */
export async function validatePostgresStructureConversions(connection: PostgresConnection, table: string,
  conversions: readonly PostgresStructureConversionCheck[], check: () => void,
  { partitioned = false, partitionDefaults = [] }: { partitioned?: boolean; partitionDefaults?: readonly PostgresStructureDefaultConversion[] } = {}) {
  const guarded = conversions.filter(item => item.change.invalid);
  if (!guarded.length) return;
  // FORCE ROW LEVEL SECURITY 的表可能隐藏记录，不能以筛选后的数据通过无损检查。
  await connection.query('SET LOCAL row_security = off', undefined, budget());
  await connection.query("SET LOCAL statement_timeout = '120s'", undefined, budget());
  check();
  const predicates = guarded.map(item => item.change.invalid!(item.field));
  const cases = predicates.map((predicate, index) => `WHEN (${predicate}) THEN ${index}`).join(' ');
  const result = await connection.query(`SELECT (CASE ${cases} END)::text FROM ${partitioned ? '' : 'ONLY '}${table}
    WHERE ${predicates.map(predicate => '(' + predicate + ')').join(' OR ')} LIMIT 1`, undefined, budget());
  check();
  if (result.truncated) throw Error('目标数据无损检查回包不完整');
  if (result.rows.length) {
    const field = guarded[Number(result.rows[0]?.c0 ?? NaN)];
    if (!field) throw Error('无法核对目标数据的类型转换结果');
    throw Error(field.change.family === 'text'
      ? '目标存量文本超出新长度：' + field.name
      : '目标存量数值超出新范围或需要舍入：' + field.name);
  }
  const defaults = [...guarded, ...partitionDefaults].filter(item => item.change.invalid && item.retainedDefault !== undefined);
  for (let start = 0; start < defaults.length; start += 128) {
    const batch = defaults.slice(start, start + 128);
    const expressions = batch.map(({ change, retainedDefault }) => `(${change.invalid!(`(${retainedDefault})::${change.current}`)}) IS NOT TRUE`);
    const values = await connection.query('SELECT ' + expressions.join(', '), undefined, budget(), undefined, 'extended');
    check();
    if (values.truncated || values.rows.length !== 1) throw Error('目标默认值无损检查回包不完整');
    const incompatible = batch.findIndex((_, index) => values.rows[0]['c' + index] !== 't');
    if (incompatible >= 0) throw Error((partitioned ? '目标分区默认值无法无损转换：'
      : '目标原默认值无法无损转换，请同批同步默认值：') + batch[incompatible].name);
  }
}

/** ALTER TYPE 可能改写字面量的显式转换。只在原值和新值由服务器判定完全相等时接受这种改写。 */
export async function verifyPostgresStructureConvertedDefault(connection: PostgresConnection, item: PostgresStructureConversionCheck, actual: string) {
  if (item.retainedDefault === undefined || !isPostgresStructureConstant(actual)) return false;
  const { change, retainedDefault } = item;
  const canonical = (value: string, type: string) =>
    `((${value})::${type})::pg_catalog.${change.family}` + (change.family === 'text' ? ' COLLATE pg_catalog."C"' : '');
  const values = await connection.query(`SELECT ${canonical(retainedDefault, change.current)}
    IS NOT DISTINCT FROM ${canonical(actual, change.desired)}`, undefined, budget(), undefined, 'extended');
  return !values.truncated && values.rows[0]?.c0 === 't';
}
