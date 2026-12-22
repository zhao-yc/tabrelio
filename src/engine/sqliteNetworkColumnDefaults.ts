import { sqliteTableCreateDefaultSchema, type SqliteTableCreateDefault } from '../shared/sqliteTableCreate';
import type { ReadColumnDefault, TableDefinitionContext } from '../shared/tableColumnPatches';
import { tableDefinitionTokens } from './tableColumnDefinition';

const numeric = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
const integer = /^[+-]?\d{1,20}$/;
const hex = /^(?:[0-9a-f]{2})*$/i;
const textTypes = /^(?:VARCHAR|TINYTEXT|TEXT|MEDIUMTEXT|LONGTEXT)$/;
const postgresIntegerCasts: Record<string, string> = { '20': 'bigint', '21': 'smallint', '23': 'integer' };

function literal(kind: 'text' | 'integer' | 'real' | 'blob', value: string): SqliteTableCreateDefault | undefined {
  if (kind === 'text' && value.includes('\0')) return;
  const parsed = sqliteTableCreateDefaultSchema.safeParse({ kind, value });
  return parsed.success ? parsed.data : undefined;
}

function integerValue(value: string, asText = false): SqliteTableCreateDefault | undefined {
  if (!integer.test(value)) return;
  return literal(asText ? 'text' : 'integer', BigInt(value).toString());
}

function realValue(value: string, single: boolean): SqliteTableCreateDefault | undefined {
  if (!numeric.test(value)) return;
  const number = single ? Math.fround(Number(value)) : Number(value);
  if (!Number.isFinite(number) || Object.is(number, -0)) return;
  return literal('real', number.toExponential());
}

/** 定点数沿用传输的 TEXT 表示。固定尺度补足零，不用 JavaScript Number 重写。 */
function decimalValue(value: string, scale?: number): SqliteTableCreateDefault | undefined {
  const match = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(value);
  if (!match) return;
  const whole = match[2].replace(/^0+(?=\d)/, '');
  let fraction = match[3] ?? '';
  if (scale !== undefined) {
    if (!Number.isInteger(scale) || scale < 0 || scale > 1000 || /[^0]/.test(fraction.slice(scale))) return;
    fraction = fraction.slice(0, scale).padEnd(scale, '0');
  }
  const sign = match[1] === '-' && /[1-9]/.test(whole + fraction) ? '-' : '';
  return literal('text', sign + whole + (fraction ? '.' + fraction : ''));
}

/** 只接收由服务器反编译的单个常量和已知类型转换，不运行默认表达式。 */
export function postgresSqliteColumnDefault(expression: string | null, oid: string, type: string): SqliteTableCreateDefault | undefined {
  if (expression === null) return { kind: 'none' };
  if (/^NULL(?:::[a-z_ ]+(?:\(\d+(?:,\s*\d+)?\))?)?$/i.test(expression)) return { kind: 'null' };
  if (oid === '16' && /^(?:true|false)$/.test(expression)) return literal('integer', expression === 'true' ? '1' : '0');
  const quoted = /^(E)?'((?:[^']|'')*)'::([a-z ]+)$/i.exec(expression);
  const cast = quoted?.[3].toLowerCase();
  let value = quoted ? quoted[2].replaceAll("''", "'") : expression;
  if (quoted?.[1]) {
    if (value.replaceAll('\\\\', '').includes('\\')) return;
    value = value.replaceAll('\\\\', '\\');
  }
  if (postgresIntegerCasts[oid]) {
    if (!cast || cast === postgresIntegerCasts[oid]) return integerValue(value);
    // PostgreSQL 扩容后可能保留旧常量的显式整数类型。仅识别能按原宽度精确表达的单个常量。
    const bits = cast === 'smallint' && (oid === '20' || oid === '23') ? 16 : cast === 'integer' && oid === '20' ? 32 : 0;
    if (bits && integer.test(value) && BigInt.asIntN(bits, BigInt(value)) === BigInt(value)) return integerValue(value);
  }
  if ((oid === '700' || oid === '701') && (!cast || cast === (oid === '700' ? 'real' : 'double precision')))
    return realValue(value, oid === '700');
  if (['25', '1043'].includes(oid) && cast && ['text', 'character varying'].includes(cast)) return literal('text', value);
  if (oid === '17' && cast === 'bytea' && value.startsWith('\\x') && hex.test(value.slice(2))) return literal('blob', value.slice(2));
  if (oid === '1700' && (!cast || cast === 'numeric')) {
    const scale = /^numeric\(\d+,\s*(\d+)\)$/i.exec(type)?.[1];
    if (type === 'numeric' || scale !== undefined) return decimalValue(value, scale === undefined ? undefined : Number(scale));
  }
}

/** MySQL 的大对象常量常加外括号和字符集引导。保持受控字面量的完整边界。 */
function mysqlLiteral(value: ReadColumnDefault, context: TableDefinitionContext): ReadColumnDefault {
  if (value.kind !== 'expression') return value;
  let tokens = tableDefinitionTokens(value.sql, context);
  while (tokens[0]?.kind === 'symbol' && tokens[0].value === '(' && tokens.at(-1)?.kind === 'symbol' && tokens.at(-1)?.value === ')')
    tokens = tokens.slice(1, -1);
  const [first, second] = tokens;
  if (tokens.length === 1 && first.kind === 'string') return { kind: 'literal', valueType: 'text', value: first.value };
  if (tokens.length === 1 && first.kind === 'number' && /^0x/i.test(first.value))
    return { kind: 'literal', valueType: 'binary', value: first.value.slice(2), encoding: 'hex' };
  if (tokens.length === 2 && first.kind === 'word' && second.kind === 'string') {
    if (/^X$/i.test(first.value)) return { kind: 'literal', valueType: 'binary', value: second.value, encoding: 'hex' };
    if (/^_utf8mb4$/i.test(first.value)) return { kind: 'literal', valueType: 'text', value: second.value, introducer: first.value };
  }
  return value;
}

/** 与比较数据的 SQLite 投影一致。未知引导器、运算和非字面量不参与补列。 */
export function mysqlSqliteColumnDefault(raw: ReadColumnDefault, column: { type: string; typeName: string; binary: boolean;
  characterEncoding?: { charset: string } }, context: TableDefinitionContext): SqliteTableCreateDefault | undefined {
  const value = mysqlLiteral(raw, context), { type, typeName } = column;
  if (value.kind === 'none' || value.kind === 'null') return { kind: value.kind };
  if (value.kind !== 'literal') return;
  if (typeName === 'BIT') {
    const n = value.valueType === 'binary' && value.encoding === 'bits' && /^[01]{1,64}$/.test(value.value) ? BigInt('0b' + value.value)
      : value.valueType === 'binary' && value.encoding === 'hex' && /^[0-9a-f]{1,16}$/i.test(value.value) ? BigInt('0x' + value.value)
      : integer.test(value.value) ? BigInt(value.value) : undefined;
    if (n !== undefined) return integerValue(n.toString(), /^bit\s*\(\s*64\s*\)/i.test(type));
    return;
  }
  if (column.binary && value.valueType === 'binary' && value.encoding === 'hex') {
    const size = Number(/^binary\((\d+)\)$/i.exec(type)?.[1]);
    const bytes = value.value.length % 2 ? '0' + value.value : value.value;
    if (!hex.test(bytes) || (!Number.isNaN(size) && (size > 255 || bytes.length > size * 2))) return;
    return literal('blob', size ? bytes.padEnd(size * 2, '0') : bytes);
  }
  if (value.introducer && !(value.introducer.toLowerCase() === '_utf8mb4' && column.characterEncoding?.charset === 'utf8mb4')) return;
  if (textTypes.test(typeName) && value.valueType === 'text') return literal('text', value.value);
  const number = value.valueType === 'boolean' ? value.value === 'true' ? '1' : '0' : value.value;
  if (value.valueType === 'binary') return;
  if (/^(?:TINYINT|SMALLINT|MEDIUMINT|INT|INTEGER|BIGINT|YEAR)$/.test(typeName))
    return integerValue(number, typeName === 'BIGINT' && /\bunsigned\b/i.test(type));
  if (/^(?:FLOAT|DOUBLE)(?:\s+UNSIGNED)?$/i.test(type)) return realValue(number, typeName === 'FLOAT');
  if (typeName === 'DECIMAL' || typeName === 'NUMERIC') {
    const scale = /^(?:decimal|numeric)\(\d+,\s*(\d+)\)/i.exec(type)?.[1];
    if (scale !== undefined) return decimalValue(number, Number(scale));
  }
}
