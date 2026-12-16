import type { CrossEngineStructureDefault } from '../shared/crossEngineStructureCompare';
import { isCivilDate, readCivilClock, splitCivilDatetime } from '../shared/civilDate';
import { postgresDdlLiteral, postgresDdlText } from '../shared/postgresCreateTable';
import { readControlledTimestampDefault, readControlledUtcTimestampDefault, type ReadColumnDefault } from '../shared/tableColumnPatches';
import { canonicalTransferUuid } from './crossEngineTransferUuid';
import { crossEngineJsonProof } from './crossEngineJson';
import { canonicalCrossEngineTime, mysqlCrossEngineTime, mysqlTimePrecision, postgresClockOrInterval } from './crossEngineTime';
import { stringLiteral } from './sql';

type Default = CrossEngineStructureDefault | undefined;
type TemporalLiteral = Extract<CrossEngineStructureDefault, { kind: 'temporal' }>;
const manual = { kind: 'manual' } as const;
const numberType = /^(?:bigint|integer|int|smallint|tinyint|mediumint|decimal|numeric)(?:\b|\()/i;
const textType = /^(?:varchar|character varying|text|tinytext|mediumtext|longtext)(?:\b|\()/i;
const exactNumber = /^([+-]?)(\d+)(?:\.(\d+))?$/;
const standardText = /^'((?:[^']|'')*)'::(?:text|character varying)(?:\(\d+\))?$/i;
const escapedText = /^E'((?:[^'\\]|''|\\\\)*)'::(?:text|character varying)(?:\(\d+\))?$/i;
const postgresTimeType = /^timestamp(?:\(([0-6])\))? (with(?:out)?) time zone$/i;
const mysqlTimeType = /^(datetime|timestamp)(?:\s*\(\s*([0-6])\s*\))?$/i;
const intLimits = new Map<string, readonly [bigint, bigint]>([
  ['TINYINT UNSIGNED', [0n, 255n]], ['SMALLINT', [-32768n, 32767n]],
  ['INTEGER', [-2147483648n, 2147483647n]], ['INT', [-2147483648n, 2147483647n]],
  ['BIGINT', [-9223372036854775808n, 9223372036854775807n]],
]);

/** PostgreSQL 缺省保留六位小数秒，InnoDB 缺省为零。简写类型与目录中的完整类型归为同一类。 */
export function crossEngineTimestampType(type: string, postgres?: boolean) {
  const pg = postgres === false ? null : postgresTimeType.exec(type);
  const alias = postgres === false ? null : /^timestamp(tz)?(?:\(([0-6])\))?$/i.exec(type);
  if (pg || alias && (postgres || alias[1])) return { kind: 'timestamp', engine: 'postgresql',
    zone: (pg ? pg[2].toLowerCase() === 'with' : !!alias?.[1]) ? 'instant' : 'local',
    precision: Number(pg?.[1] ?? alias?.[2] ?? 6) } as const;
  const mysql = postgres === true ? null : mysqlTimeType.exec(type);
  if (mysql) return { kind: 'timestamp', engine: 'mysql', zone: mysql[1].toLowerCase() === 'timestamp' ? 'instant' : 'local',
    precision: Number(mysql[2] ?? 0) } as const;
}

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

function uuid(value: string): CrossEngineStructureDefault {
  const canonical = canonicalTransferUuid(value);
  return canonical === undefined ? manual : { kind: 'text', value: canonical };
}

/** 目录须以 ISO 和 UTC 反编译。按日历及小数位校验，保留完整微秒。 */
function temporalLiteral(value: string, type: TemporalLiteral['type'], precision: number, utcSuffix = false): CrossEngineStructureDefault {
  if (type === 'clock' || type === 'duration') {
    const normalized = canonicalCrossEngineTime(value, type, precision);
    return normalized === undefined ? manual : { kind: 'temporal', type, value: normalized };
  }
  if (type === 'date') return isCivilDate(value) ? { kind: 'temporal', type, value } : manual;
  const parts = splitCivilDatetime(value, 1);
  const clock = parts && readCivilClock(parts.time, utcSuffix);
  if (!parts || !clock || clock.clock.length !== 8 || clock.clock.startsWith('24:') ||
      utcSuffix && !['+00', '+00:00'].includes(clock.offset)) return manual;
  const fraction = clock.fraction.replace(/0+$/, '');
  if (fraction.length > precision) return manual;
  return { kind: 'temporal', type, value: parts.date + ' ' + clock.clock + (fraction ? '.' + fraction : '') };
}

/** 只识别开启标准字符串后目录反编译的常量和确切的内置时钟。 */
export function readPostgresStructureDefault(expression: string | null | undefined, type: string): Default {
  if (!expression) return;
  const raw = expression.trim();
  if (/^NULL(?:::[a-z_ ]+(?:\(\d+(?:,\s*\d+)?\))?)?$/i.test(raw)) return;
  const time = postgresClockOrInterval(type);
  if (time) {
    const constant = /^'([^']+)'::(.+)$/.exec(raw);
    return constant && postgresClockOrInterval(constant[2])?.kind === time.kind ?
      temporalLiteral(constant[1], time.kind, time.precision) : manual;
  }
  const temporal = postgresTimeType.exec(type);
  if (type === 'date') {
    const constant = /^'([^']+)'::(?:pg_catalog\.)?date$/i.exec(raw);
    return constant ? temporalLiteral(constant[1], 'date', 0) : manual;
  }
  if (temporal) {
    const precision = Number(temporal[1] ?? 6), value = temporal[2].toLowerCase() === 'with' ? 'instant' : 'local';
    const current = /^(CURRENT_TIMESTAMP|LOCALTIMESTAMP)(?:\(([0-6])\))?$/i.exec(raw);
    if (/^now\(\)$/i.test(raw) || current && (current[2] === undefined || Number(current[2]) === precision) &&
      (current[1].toUpperCase() === 'CURRENT_TIMESTAMP' || value === 'local'))
      return { kind: 'timestamp', value, clock: 'transaction', precision };
    if (/^statement_timestamp\(\)$/i.test(raw)) return { kind: 'timestamp', value, clock: 'statement', precision };
    if (value === 'local' && /^timezone\('UTC'(?:::text)?, statement_timestamp\(\)\)$/i.test(raw))
      return { kind: 'timestamp', value: 'utc', clock: 'statement', precision };
    const constant = /^'([^']+)'::timestamp(?:\([0-6]\))? (with(?:out)?) time zone$/i.exec(raw);
    if (constant?.[2].toLowerCase() === temporal[2].toLowerCase())
      return temporalLiteral(constant[1], value, precision, value === 'instant');
  }
  if (type === 'boolean' && /^(?:true|false)$/i.test(raw)) return { kind: 'boolean', value: raw.toLowerCase() };
  if (type === 'uuid') {
    const value = /^E?'([0-9a-f-]+)'::(?:pg_catalog\.)?uuid$/i.exec(raw);
    return value ? uuid(value[1]) : manual;
  }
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

/** 已核对目标类型后，只解析目录中的同类型文本常量。 */
export function readPostgresCastText(expression: string | null | undefined, type: string): string | undefined {
  const cast = '::' + type;
  if (!expression?.endsWith(cast)) return;
  const value = readPostgresStructureDefault(expression.slice(0, -cast.length) + '::text', 'text');
  if (value?.kind === 'text') return value.value;
}

/** MySQL 可把数值 DEFAULT 放在引号中，仍按目录报告的列类型解析。 */
export function readMysqlStructureDefault(value: ReadColumnDefault, type: string, charset?: string | null): Default {
  if (value.kind === 'none' || value.kind === 'null') return;
  if (value.kind === 'expression') {
    const temporal = mysqlTimeType.exec(type);
    const instant = readControlledTimestampDefault(value.sql);
    if (temporal && instant?.precision === Number(temporal[2] ?? 0))
      return { kind: 'timestamp', value: temporal[1].toLowerCase() === 'timestamp' ? 'instant' : 'local',
        clock: 'statement', precision: instant.precision };
    const utc = readControlledUtcTimestampDefault(value.sql, type);
    if (utc) return { kind: 'timestamp', value: 'utc', clock: 'statement', precision: utc.precision };
  }
  if (value.kind !== 'literal') return manual;
  const precision = mysqlTimePrecision(type);
  if (precision !== undefined) return value.valueType === 'text' && !value.introducer ?
    temporalLiteral(value.value, 'duration', precision) : manual;
  const temporal = mysqlTimeType.exec(type);
  if (/^date$/i.test(type) || temporal) {
    if (value.valueType !== 'text' || value.introducer) return manual;
    const kind = temporal ? temporal[1].toLowerCase() === 'timestamp' ? 'instant' : 'local' : 'date';
    return temporalLiteral(value.value, kind, Number(temporal?.[2] ?? 0));
  }
  // SHOW CREATE 可将文本默认值写成十六进制。只有目标列字符集和逐字节往返都已确认时才解释为文本。
  if (textType.test(type) && charset === 'utf8mb4' && value.valueType === 'binary' && value.encoding === 'hex') {
    const decoded = Buffer.from(value.value, 'hex').toString('utf8');
    return Buffer.from(decoded, 'utf8').toString('hex') === value.value.toLowerCase() ? text(decoded) : manual;
  }
  if (value.introducer && (!textType.test(type) || value.valueType !== 'text' || value.introducer.toLowerCase() !== '_utf8mb4')) return manual;
  if (/^uuid$/i.test(type) && value.valueType === 'text') return uuid(value.value);
  if (numberType.test(type) && (value.valueType === 'number' || value.valueType === 'text')) return numeric(value.value);
  if (numberType.test(type) && value.valueType === 'boolean') return numeric(value.value === 'true' ? '1' : '0');
  if (textType.test(type) && value.valueType === 'text') return text(value.value);
  return manual;
}

export function projectStructureDefault(value: Default, postgresTarget: boolean, targetType?: string): Default {
  if (!postgresTarget && value?.kind === 'timestamp')
    return { ...value, value: value.value === 'instant' ? 'utc' : value.value, clock: 'statement' };
  if (!postgresTarget && value?.kind === 'temporal' && value.type === 'instant') return { ...value, type: 'local' };
  if (!postgresTarget && value?.kind === 'temporal' && value.type === 'clock') return { ...value, type: 'duration' };
  if (postgresTarget && value?.kind === 'temporal' && value.type === 'duration' && targetType) {
    const clock = postgresClockOrInterval(targetType);
    if (clock?.kind === 'clock') return temporalLiteral(value.value, 'clock', clock.precision);
  }
  return !postgresTarget && value?.kind === 'boolean' ? { kind: 'number', value: value.value === 'true' ? '1' : '0' } : value;
}

export function sameStructureDefault(left: Default, right: Default) {
  if (left?.kind === 'json' && right?.kind === 'json') {
    if (left.value === right.value) return true;
    if (!left.binary || !right.binary) return false;
    try { return crossEngineJsonProof(left.value) === crossEngineJsonProof(right.value); }
    catch { return false; }
  }
  if (left?.kind === 'json' && right?.kind === 'text') return !left.binary && left.value === right.value;
  if (left?.kind === 'timestamp' && right?.kind === 'timestamp')
    return left.value === right.value && left.clock === right.clock && left.precision === right.precision;
  if (left?.kind === 'temporal' && right?.kind === 'temporal') return left.type === right.type && left.value === right.value;
  return left?.kind === right?.kind && (left?.kind === 'manual' || right?.kind === 'manual' || left?.value === right?.value);
}

/** 本地时间用目标会话时区，UTC 的 DATETIME 不受会话时区影响。 */
export function timestampStructureDefaultSql(value: Extract<CrossEngineStructureDefault, { kind: 'timestamp' }>,
  type: string, postgres: boolean): string | undefined {
  const temporal = crossEngineTimestampType(type, postgres);
  if (!temporal || temporal.precision !== value.precision || (value.value === 'instant') !== (temporal.zone === 'instant')) return;
  if (postgres) {
    if (value.value === 'utc') return "pg_catalog.timezone('UTC', pg_catalog.statement_timestamp())";
    return value.clock === 'transaction' ? 'CURRENT_TIMESTAMP' : 'pg_catalog.statement_timestamp()';
  }
  const precision = value.precision ? '(' + value.precision + ')' : '';
  if (value.value === 'utc') return '(UTC_TIMESTAMP(' + (value.precision || '') + '))';
  return 'CURRENT_TIMESTAMP' + precision;
}

/** 目标声明必须精确容纳常量，避免服务端截断或舍入后才发现与预览不同。 */
export function structureDefaultSql(value: CrossEngineStructureDefault, type: string, postgresTarget: boolean,
  noBackslashEscapes = false, emptyStringIsNull = false, enumLabels?: readonly string[], mysqlDialect: 'mysql' | 'mariadb' = 'mysql'): string | undefined {
  if (value.kind === 'temporal') {
    if (enumLabels) return;
    if (value.type === 'clock' || value.type === 'duration') {
      if (postgresTarget) {
        const spec = postgresClockOrInterval(type);
        if (spec?.kind !== value.type) return;
        const normalized = canonicalCrossEngineTime(value.value, spec.kind, spec.precision);
        return normalized && postgresDdlLiteral(normalized) + (spec.kind === 'clock' ? '::pg_catalog.time' : '::pg_catalog.interval');
      }
      const precision = mysqlTimePrecision(type);
      const normalized = precision === undefined ? undefined : mysqlCrossEngineTime(value.value, value.type, precision, mysqlDialect);
      return normalized && stringLiteral(normalized, noBackslashEscapes);
    }
    const date = /^date$/i.test(type);
    const timestamp = crossEngineTimestampType(type, postgresTarget);
    const kind = date ? 'date' : timestamp?.zone;
    if (kind !== value.type || !postgresTarget && (kind === 'instant' || !isCivilDate(value.value.slice(0, 10), 1000))) return;
    const precision = timestamp?.precision ?? 0;
    if (temporalLiteral(value.value, value.type, precision).kind !== 'temporal') return;
    if (!postgresTarget) return stringLiteral(value.value, noBackslashEscapes);
    const cast = date ? 'date' : value.type === 'instant' ? 'timestamp with time zone' : 'timestamp without time zone';
    return postgresDdlLiteral(value.value + (value.type === 'instant' ? '+00' : '')) + '::' + cast;
  }
  if (value.kind === 'text') {
    if (enumLabels) {
      if (!enumLabels.includes(value.value) || !postgresTarget && emptyStringIsNull && !value.value) return;
      return postgresTarget ? postgresDdlLiteral(value.value) + '::' + type : stringLiteral(value.value, noBackslashEscapes);
    }
    if (/^uuid$/i.test(type)) {
      const canonical = canonicalTransferUuid(value.value);
      if (canonical === undefined) return;
      return postgresTarget ? postgresDdlLiteral(canonical) + '::pg_catalog.uuid' : stringLiteral(canonical, noBackslashEscapes);
    }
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
