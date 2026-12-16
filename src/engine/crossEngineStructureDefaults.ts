import type { CrossEngineStructureDefault } from '../shared/crossEngineStructureCompare';
import { postgresDdlLiteral, postgresDdlText } from '../shared/postgresCreateTable';
import type { ReadColumnDefault } from '../shared/tableColumnPatches';
import { stringLiteral } from './sql';

type Default = CrossEngineStructureDefault | undefined;
const manual = { kind: 'manual' } as const;
const numberType = /^(?:bigint|integer|int|smallint|tinyint|mediumint|decimal|numeric)(?:\b|\()/i;
const textType = /^(?:varchar|character varying|text|tinytext|mediumtext|longtext)(?:\b|\()/i;
const exactNumber = /^([+-]?)(\d+)(?:\.(\d+))?$/;
const standardText = /^'((?:[^']|'')*)'::(?:text|character varying)(?:\(\d+\))?$/i;
const escapedText = /^E'((?:[^'\\]|''|\\\\)*)'::(?:text|character varying)(?:\(\d+\))?$/i;
const intLimits = new Map<string, readonly [bigint, bigint]>([
  ['TINYINT UNSIGNED', [0n, 255n]], ['SMALLINT', [-32768n, 32767n]],
  ['INTEGER', [-2147483648n, 2147483647n]], ['INT', [-2147483648n, 2147483647n]],
  ['BIGINT', [-9223372036854775808n, 9223372036854775807n]],
]);

function numeric(value: string): CrossEngineStructureDefault {
  if (value.length > 128) return manual;
  const match = exactNumber.exec(value);
  if (!match) return manual;
  const integer = match[2].replace(/^0+(?=\d)/, ''), fraction = (match[3] ?? '').replace(/0+$/, '');
  const negative = match[1] === '-' && (integer !== '0' || fraction !== '') ? '-' : '';
  return { kind: 'number', value: negative + integer + (fraction ? '.' + fraction : '') };
}

function text(value: string): CrossEngineStructureDefault {
  return postgresDdlText.safeParse(value).success ? { kind: 'text', value } : manual;
}

/** 仅识别开启标准字符串后，原生目录反编译出的内置类型常量。表达式不参与执行。 */
export function readPostgresStructureDefault(expression: string | null | undefined, type: string): Default {
  if (!expression) return;
  const raw = expression.trim();
  if (/^NULL(?:::[a-z_ ]+(?:\(\d+(?:,\s*\d+)?\))?)?$/i.test(raw)) return;
  if (type === 'boolean' && /^(?:true|false)$/i.test(raw)) return { kind: 'boolean', value: raw.toLowerCase() };
  if (numberType.test(type)) {
    const value = /^'([+\-0-9.]+)'::(?:smallint|integer|bigint|numeric)(?:\(\d+(?:,\s*\d+)?\))?$/i.exec(raw);
    return numeric(value?.[1] ?? raw);
  }
  if (textType.test(type)) {
    const standard = standardText.exec(raw);
    if (standard) return text(standard[1].replaceAll("''", "'"));
    const escaped = escapedText.exec(raw);
    if (escaped) return text(escaped[1].replace(/''|\\\\/g, pair => pair[0]));
  }
  return manual;
}

/** MySQL 可把数值 DEFAULT 放在引号中，仍按目录报告的列类型解析。 */
export function readMysqlStructureDefault(value: ReadColumnDefault, type: string): Default {
  if (value.kind === 'none' || value.kind === 'null') return;
  if (value.kind !== 'literal' || value.introducer) return manual;
  if (numberType.test(type) && (value.valueType === 'number' || value.valueType === 'text')) return numeric(value.value);
  if (numberType.test(type) && value.valueType === 'boolean') return numeric(value.value === 'true' ? '1' : '0');
  if (textType.test(type) && value.valueType === 'text') return text(value.value);
  return manual;
}

export function projectStructureDefault(value: Default, postgresTarget: boolean): Default {
  return !postgresTarget && value?.kind === 'boolean' ? { kind: 'number', value: value.value === 'true' ? '1' : '0' } : value;
}

/** 目标声明必须精确容纳常量，避免服务端截断或舍入后才发现与预览不同。 */
export function structureAdditionDefaultSql(value: CrossEngineStructureDefault, type: string, postgresTarget: boolean,
  noBackslashEscapes = false, emptyStringIsNull = false): string | undefined {
  if (value.kind === 'text') {
    const capacity = /^(?:varchar|character varying)\((\d+)\)$/i.exec(type)?.[1];
    if (capacity === undefined ? !postgresTarget || type !== 'text' : [...value.value].length > Number(capacity)) return;
    if (!postgresTarget && emptyStringIsNull && value.value === '') return;
    return postgresTarget ? postgresDdlLiteral(value.value) : stringLiteral(value.value, noBackslashEscapes);
  }
  if (value.kind !== 'number') return;
  const match = exactNumber.exec(value.value);
  if (!match) return;
  const integer = intLimits.get(type.toUpperCase());
  if (integer && !match[3]) {
    const number = BigInt(value.value);
    if (number >= integer[0] && number <= integer[1]) return value.value;
  }
  const fixed = /^(?:numeric|decimal)\((\d+),\s*(\d+)\)$/i.exec(type);
  if (fixed && (match[2] === '0' ? 0 : match[2].length) <= Number(fixed[1]) - Number(fixed[2]) &&
      (match[3]?.length ?? 0) <= Number(fixed[2])) return value.value;
}
