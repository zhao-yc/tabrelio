import type { PostgresColumnChange } from '../../shared/postgresColumnEdit';
import type { PostgresStructureResult } from '../../shared/postgresStructure';
import { readPostgresCastText, readPostgresStructureDefault } from '../crossEngineStructureDefaults';
import { postgresSqliteColumnDefault } from '../sqliteNetworkColumnDefaults';

type Added = Extract<PostgresColumnChange, { kind: 'add' }>['field'];
const comparableTypes = new Set(['bigint', 'double precision', 'text', 'bytea']);
const real = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
const hexBytea = /^\\x(?:[0-9a-f]{2})*$/i;

/** 按最终计划核对直接补建的常量。同批已有列改动不影响这些新列的核验。 */
export function postgresAddedLiteralColumns(changes: readonly PostgresColumnChange[]) {
  const edited = new Set(changes.flatMap(change => change.kind !== 'add' ? [change.from] : []));
  return changes.flatMap(change => change.kind === 'add' && !edited.has(change.field.name) ? [change.field] : []).filter(field => {
    if (!comparableTypes.has(field.type) || field.generation || field.identity !== 'none') return false;
    if (field.default.mode === 'none') return true;
    if (field.default.mode !== 'literal') return false;
    const value = field.default.value;
    if (field.type === 'double precision') return real.test(value.trim()) && Number.isFinite(Number(value));
    if (field.type === 'bigint') return /^[+-]?\d+$/.test(value.trim());
    if (field.type === 'bytea') return hexBytea.test(value);
    return true;
  });
}

const literalTypeOids: Readonly<Record<string, string>> = {
  smallint: '21', integer: '23', bigint: '20', real: '700', 'double precision': '701', text: '25', bytea: '17',
};

/** 只允许内置标量类型进入参数化的默认值检查，限定的 varchar 长度也来自目录。 */
export function postgresExistingLiteralCheck(type: string, value: string) {
  const varchar = /^character varying(?:\((\d+)\))?$/.exec(type);
  if (varchar) return { type, value, ...(varchar[1] ? { length: Number(varchar[1]) } : {}) };
  if (!Object.hasOwn(literalTypeOids, type)) throw Error('现有字段类型无法核对 SQLite 常量默认值');
  return { type, value };
}

/** 核对事务内实际服务器常量，防止新增定义或后续插入使用被转码、截断的值。 */
export function matchesPostgresExistingLiteral(expected: { type: string; value: string | null }, actual: PostgresStructureResult['columns'][number] | undefined) {
  if (!actual || actual.type !== expected.type || actual.generation || actual.identity) return false;
  if (expected.value === null) return actual.defaultExpression === null;
  const oid = Object.hasOwn(literalTypeOids, expected.type) ? literalTypeOids[expected.type] : '1043';
  const value = postgresSqliteColumnDefault(actual.defaultExpression, oid, expected.type);
  switch (value?.kind) {
    case 'blob': return '\\x' + value.value.toLowerCase() === expected.value.toLowerCase();
    case 'real': return Number.isFinite(Number(expected.value)) && Object.is(Number(value.value), Number(expected.value));
    case 'integer': return /^[+-]?\d+$/.test(expected.value) && value.value === BigInt(expected.value).toString();
    case 'text': return value.value === expected.value;
    default: return false;
  }
}

/** 只读取目录反编译的同类型常量。来自目录的默认表达式不进入可执行 SQL。 */
export function matchesPostgresAddedLiteral(field: Added, actual: PostgresStructureResult['columns'][number] | undefined) {
  if (!actual || actual.type !== field.type || actual.nullable !== field.nullable || actual.generation || actual.identity) return false;
  if (field.default.mode === 'none') return actual.defaultExpression === null;
  if (field.default.mode !== 'literal') return false;
  const expected = field.default.value;
  const expression = actual.defaultExpression;
  if (field.type === 'bigint') {
    const value = readPostgresStructureDefault(expression, 'bigint');
    return value?.kind === 'number' && /^[+-]?\d+$/.test(expected.trim()) && value.value === BigInt(expected).toString();
  }
  if (field.type === 'double precision') {
    const value = readPostgresCastText(expression, 'double precision') ?? expression;
    return typeof value === 'string' && real.test(value) &&
      Number.isFinite(Number(value)) && Object.is(Number(value), Number(expected));
  }
  if (field.type === 'bytea') {
    const value = readPostgresCastText(expression, 'bytea');
    return value !== undefined && hexBytea.test(value) && value.toLowerCase() === expected.toLowerCase();
  }
  return readPostgresCastText(expression, 'text') === expected;
}
