import type { PostgresColumnChange } from '../../shared/postgresColumnEdit';
import type { PostgresStructureResult } from '../../shared/postgresStructure';
import { readPostgresCastText, readPostgresStructureDefault } from '../crossEngineStructureDefaults';

type Added = Extract<PostgresColumnChange, { kind: 'add' }>['field'];
const comparableTypes = new Set(['bigint', 'double precision', 'text', 'bytea']);
const real = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
const hexBytea = /^\\x(?:[0-9a-f]{2})*$/i;

/** 纯新增计划可按最终计划核对常量。若同批还有后续改列，仍由原字段计划解释。 */
export function postgresAddedLiteralColumns(changes: readonly PostgresColumnChange[]) {
  if (!changes.every(change => change.kind === 'add')) return [];
  return changes.map(change => change.field).filter(field => {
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
