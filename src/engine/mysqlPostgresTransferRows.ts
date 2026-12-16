import { Readable } from 'node:stream';
import type { PostgresTableColumn } from '../shared/postgresTable';
import { postgresIdentifier as quote } from '../shared/postgresSql';
import { crossSyncCivilKey, crossSyncKeyCandidates } from './crossEngineCompareSync';
import { canonicalCrossEngineTime, postgresClockOrInterval } from './crossEngineTime';
import { canonicalTransferUuid } from './crossEngineTransferUuid';
import { crossEngineJsonProof, readCrossEngineJsonText } from './crossEngineJson';
import type { TransferRowTable, TransferValues } from './mysqlDataTransfer';
import type { PostgresConnection } from './postgres/connection';
import { identifier } from './sql';

type MysqlColumn = TransferRowTable['columns'][number];
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const textTypes = new Set(['CHAR', 'VARCHAR', 'TINYTEXT', 'TEXT', 'MEDIUMTEXT', 'LONGTEXT']);
const integerTypes = new Set(['TINYINT', 'SMALLINT', 'MEDIUMINT', 'INT', 'INTEGER', 'BIGINT', 'YEAR']);
const postgresIntegers = new Map([['21', 'int2'], ['23', 'int4'], ['20', 'int8']]);
const c = ' COLLATE pg_catalog."C"';
const budget = () => ({ rows: 1, bytes: 4096 });
const trimFraction = (value: string) => value.includes('.') ? value.replace(/0+$/, '').replace(/\.$/, '') : value;

/** 读取实际标签，避免 MySQL 目录对补充平面字符的替换。前导标志区分错误序号 0 与合法空标签。 */
export function mysqlPostgresSourceColumn(column: MysqlColumn): MysqlColumn {
  if (column.typeName !== 'ENUM') return column;
  const name = identifier(column.name);
  return { ...column, expression: `HEX(CONCAT(IF(CAST(${name} AS UNSIGNED) = 0, '0', '1'), CONVERT(${name} USING utf8mb4)))` };
}

/** 目标键使用 PostgreSQL 回读表示。条件选出所有可能匹配的 MySQL 原值，再由正常转换逐键确认。 */
export function mysqlPostgresSourceKeyWhere(columns: MysqlColumn[], fields: MysqlPostgresField[], keys: TransferValues[]) {
  const predicate = crossSyncKeyCandidates(keys, (hex, index) => {
    const { name, typeName, binary, typeSignature, expression } = columns[index], field = fields[index];
    const column = identifier(name), decoded = utf8.decode(Buffer.from(hex, 'hex'));
    if (typeName === 'ENUM') return `HEX(CONVERT(${column} USING utf8mb4)) = '${hex.toUpperCase()}'`;
    if (binary && field.cast === 'pg_catalog.bytea' && /^\\x(?:[0-9a-f]{2})*$/i.test(decoded))
      return column + " = UNHEX('" + decoded.slice(2) + "')";
    if (field.cast === 'pg_catalog.uuid') {
      if (canonicalTransferUuid(decoded) !== decoded) return;
      if (typeName === 'UUID') return `${column} = CAST('${decoded}' AS UUID)`;
      // 文本键可能带括号、连字符或大写。候选允许多取，再沿原转换逐个核对。
      const text = `CONVERT(${column} USING utf8mb4)`;
      return `LOWER(REPLACE(REPLACE(REPLACE(${text}, '-', ''), '{', ''), '}', '')) = '${decoded.replaceAll('-', '')}'`;
    }
    if (textTypes.has(typeName) && field.cast === 'pg_catalog.text') {
      const [, charset, collation] = JSON.parse(typeSignature) as unknown[];
      if (charset === 'utf8mb4' && typeof collation === 'string' && /^[a-z0-9_]+$/i.test(collation))
        return column + " = CONVERT(UNHEX('" + hex + "') USING utf8mb4) COLLATE " + collation;
      return expression + " = '" + hex.toUpperCase() + "'";
    }
    if (typeName === 'JSON' && field.cast === 'pg_catalog.text') return expression + " = '" + hex.toUpperCase() + "'";
    if (field.cast === 'pg_catalog.bool' && (decoded === 'true' || decoded === 'false'))
      return column + ' = ' + (decoded === 'true' ? '1' : '0');
    if (typeName === 'BIT' && field.cast.startsWith('pg_catalog.bit(') && /^[01]{1,64}$/.test(decoded))
      return column + ' = ' + BigInt('0b' + decoded);
    if (integerTypes.has(typeName) || typeName === 'DECIMAL' || typeName === 'NUMERIC') {
      if (/^-?\d+(?:\.\d+)?$/.test(decoded) && decoded.replace(/[-.]/g, '').length <= 65) return column + ' = ' + decoded;
    }
    if (typeName === 'TIME' && (field.cast === 'pg_catalog.time' || field.cast === 'pg_catalog.interval')) {
      const candidate = canonicalCrossEngineTime(decoded, field.cast === 'pg_catalog.time' ? 'clock' : 'duration');
      return candidate ? column + " = CAST(CONVERT(UNHEX('" + Buffer.from(candidate, 'ascii').toString('hex') + "') USING ascii) AS TIME(6))" : 'FALSE';
    }
    if (typeName === 'DATE' || typeName === 'DATETIME' || typeName === 'TIMESTAMP') {
      const dateOnly = typeName === 'DATE';
      const candidate = crossSyncCivilKey(typeName === 'TIMESTAMP' ? decoded.replace(/\+00(?::00)?$/, '') : decoded, dateOnly);
      if (candidate) {
        const literal = Buffer.from(candidate, 'ascii').toString('hex');
        return column + " = CAST(CONVERT(UNHEX('" + literal + "') USING ascii) AS " + (dateOnly ? 'DATE)' : 'DATETIME(6))');
      }
    }
    if (field.floating && /^[0-9a-f]{16}$/i.test(decoded)) {
      const value = Buffer.from(decoded, 'hex').readDoubleBE();
      if (Number.isFinite(value)) return column + ' = ' + value.toExponential(17);
    }
    return undefined;
  });
  return predicate ? ' WHERE ' + predicate : undefined;
}

export interface MysqlPostgresField {
  target: string; cast: string; actual(qualifier?: string): string; floating: boolean;
  enumType?: true;
  jsonInput?: 'json' | 'jsonb';
  convert(raw: string): { input: string; proof?: string };
}

export interface MysqlPostgresEnumTarget { schema: string; name: string; labels: readonly string[]; }

/** 转换读取到的原生值，同时构造与 PostgreSQL 实际存储值比较的标量表示。 */
export function mysqlPostgresColumn(source: MysqlColumn, target: Pick<PostgresTableColumn, 'name'> & Partial<Pick<PostgresTableColumn, 'type'>>, oid: string,
  enumeration?: MysqlPostgresEnumTarget): MysqlPostgresField {
  const name = quote(target.name), kind = source.typeName;
  const incompatible = () => Error('来源字段「' + source.name + '」的值无法完整写入目标字段「' + target.name + '」');
  const field = (cast: string, convert: (value: string) => string, representation = (value: string) => value + '::pg_catalog.text'): MysqlPostgresField => ({
    target: target.name, cast: 'pg_catalog.' + cast, floating: false,
    actual: qualifier => representation(qualifier ? qualifier + '.' + name : name),
    convert: raw => ({ input: convert(utf8.decode(Buffer.from(raw, 'hex'))) }),
  });
  if (kind === 'ENUM' && (enumeration || oid === '25' || oid === '1043')) {
    const labels = enumeration && new Set(enumeration.labels);
    const result = field('text', value => {
      if (value[0] === '0') throw Error('来源 ENUM「' + source.name + '」包含错误序号 0，请先修正来源记录');
      if (value[0] !== '1') throw incompatible();
      const label = value.slice(1);
      if (label.includes('\0')) throw incompatible();
      if (labels && !labels.has(label)) throw Error('来源 ENUM「' + source.name + '」含目标枚举未声明的成员');
      return label;
    });
    return enumeration ? { ...result, cast: quote(enumeration.schema) + '.' + quote(enumeration.name), enumType: true } : result;
  }
  if ((textTypes.has(kind) || kind === 'UUID') && oid === '2950') return field('uuid', value => {
    const uuid = canonicalTransferUuid(value);
    if (uuid === undefined) throw incompatible();
    return uuid;
  });
  if ((textTypes.has(kind) || kind === 'UUID' || kind === 'JSON') && (oid === '25' || oid === '1043')) return field('text', value => {
    if (value.includes('\0')) throw incompatible();
    return value;
  });
  if (source.binary && oid === '17') return {
    ...field('bytea', value => value), convert: raw => ({ input: '\\x' + raw.toLowerCase() }),
  };
  const canReadJson = kind === 'JSON' || textTypes.has(kind);
  if (canReadJson && oid === '114') return { ...field('json', value => {
    if (value.includes('\0')) throw incompatible();
    if (kind !== 'JSON') {
      try { readCrossEngineJsonText(value); }
      catch (error) { throw Error('目标字段「' + target.name + '」的' + (error as Error).message); }
    }
    return value;
  }), ...(kind !== 'JSON' ? { jsonInput: 'json' as const } : {}) };
  if (canReadJson && oid === '3802') return {
    ...field('jsonb', value => value), jsonInput: 'jsonb',
    convert: raw => {
      const input = utf8.decode(Buffer.from(raw, 'hex'));
      try { return { input, proof: crossEngineJsonProof(input, true) }; }
      catch (error) { throw Error('目标字段「' + target.name + '」的' + (error as Error).message); }
    },
  };
  if (kind === 'BIT' && oid === '1560') {
    const width = Number(/^bit\s*\(\s*(\d+)\s*\)$/i.exec(source.type)?.[1] ?? 1);
    if (!Number.isInteger(width) || width < 1 || width > 64) throw incompatible();
    return field('bit(' + width + ')', value => {
      const bits = BigInt(value).toString(2);
      if (bits.length > width || bits.startsWith('-')) throw incompatible();
      return bits.padStart(width, '0');
    });
  }
  const integer = postgresIntegers.get(oid);
  if (integerTypes.has(kind) && integer) return field(integer, value => {
    const normalized = BigInt(value);
    const bits = integer === 'int2' ? 16n : integer === 'int4' ? 32n : 64n;
    const upper = 1n << (bits - 1n);
    if (normalized < -upper || normalized >= upper) throw incompatible();
    return normalized.toString();
  });
  if ((integerTypes.has(kind) || kind === 'DECIMAL' || kind === 'NUMERIC') && oid === '1700') {
    return field('numeric', value => trimFraction(value).replace(/^-0$/, '0').replace(/^0+(?=\d)/, ''), column => {
      const representation = column + '::pg_catalog.text';
      return `CASE WHEN pg_catalog.strpos(${representation}, '.') > 0 THEN pg_catalog.rtrim(pg_catalog.rtrim(${representation}, '0'), '.') ELSE ${representation} END`;
    });
  }
  if (oid === '16' && (kind === 'TINYINT' || kind === 'BIT' && /^bit\s*\(1\)$/i.test(source.type)))
    return field('bool', value => {
      if (value === '1') return 'true';
      if (value === '0') return 'false';
      throw incompatible();
    });
  if (kind === 'TIME' && (oid === '1083' || oid === '1186')) {
    const spec = target.type && postgresClockOrInterval(target.type);
    if (spec && spec.kind === (oid === '1083' ? 'clock' : 'duration')) return field(oid === '1083' ? 'time' : 'interval', value => {
      const normalized = canonicalCrossEngineTime(value, spec.kind, spec.precision);
      if (normalized === undefined) throw incompatible();
      return normalized;
    });
  }
  const temporal = kind === 'DATE' && oid === '1082' ? 'date' : kind === 'DATETIME' && oid === '1114' ? 'timestamp' :
    kind === 'TIMESTAMP' && oid === '1184' ? 'timestamptz' : undefined;
  if (temporal) return field(temporal, value => {
    if (/^0000-|^\d{4}-00-|^\d{4}-\d{2}-00/.test(value)) throw incompatible();
    return trimFraction(value) + (temporal === 'timestamptz' ? '+00' : '');
  });
  if (kind === 'FLOAT' && (oid === '700' || oid === '701') || kind === 'DOUBLE' && oid === '701') return {
    ...field(oid === '700' ? 'float4' : 'float8', value => value,
      column => 'pg_catalog.encode(pg_catalog.float8send(' + column + '::pg_catalog.float8), \'hex\')'),
    floating: true,
    convert: raw => {
      const bytes = Buffer.from(raw, 'hex');
      if (bytes.length !== 8) throw incompatible();
      const value = bytes.readDoubleBE();
      if (!Number.isFinite(value)) throw incompatible();
      return { input: Object.is(value, -0) ? '-0' : String(value), proof: raw.toLowerCase() };
    },
  };
  throw Error('来源字段「' + source.name + '」与目标字段「' + target.name + '」的类型组合不支持无损传输');
}

const escapes: Record<string, string> = { '\\': '\\\\', '\t': '\\t', '\r': '\\r', '\n': '\\n' };
function copyCell(value: string | null) { return value === null ? '\\N' : value.replace(/[\\\t\r\n]/g, character => escapes[character]); }

/** 将加密暂存逐行转为 COPY 文本并单独携带浮点位证明；NULL、空串和反斜线保留区别。 */
export function mysqlPostgresCopyLine(fields: readonly MysqlPostgresField[], values: TransferValues): string {
  const proof: (string | null)[] = [];
  const inputs = fields.map((field, index) => {
    const value = values[index];
    const converted = value === null ? { input: null, proof: null } : field.convert(value);
    if (field.floating) proof.push(converted.proof ?? null);
    return converted.input;
  });
  return [...inputs, ...proof].map(copyCell).join('\t') + '\n';
}

/** 暂存列保持文本形态，保留 PostgreSQL 转换前的原值证明。 */
export async function stageMysqlPostgresInput(connection: PostgresConnection, slot: number, fields: readonly MysqlPostgresField[],
  batches: AsyncIterable<TransferValues[]>, expected: number, check: () => void) {
  const name = quote('tabrelio_cross_transfer_' + slot), stage = 'pg_temp.' + name;
  const inputs = fields.map((_, index) => 'v' + index);
  const proofs = fields.filter(field => field.floating).map((_, index) => 'p' + index);
  const columns = [...inputs, ...proofs];
  const create = 'CREATE TEMP TABLE ' + name + ' (' + columns.map(column => column + ' pg_catalog.text').join(', ') + ') ON COMMIT DROP';
  const copy = 'COPY ' + stage + ' (' + columns.join(', ') + ") FROM STDIN WITH (FORMAT text, ENCODING 'UTF8')";
  await connection.query(create, undefined, budget());
  const stream = Readable.from((async function* () {
    for await (const batch of batches) for (const row of batch) {
      check();
      yield Buffer.from(mysqlPostgresCopyLine(fields, row), 'utf8');
    }
  })(), { objectMode: false });
  try {
    const copies = await connection.copyIn(copy, stream);
    if (copies !== expected) throw Error('目标暂存行数与来源快照不一致');
  } finally { stream.destroy(); }
  let proofIndex = 0;
  return { stage, create, copy, values: fields.map((field, index) => inputs[index] + '::' + field.cast).join(', '),
    wanted: 'SELECT ' + fields.map((field, index) => (field.floating ? proofs[proofIndex++] :
      field.jsonInput === 'jsonb' ? '(' + inputs[index] + '::pg_catalog.jsonb::pg_catalog.text)' : inputs[index]) + c).join(', ') + ' FROM ' + stage };
}

export function mysqlPostgresProof(fields: readonly MysqlPostgresField[], qualifier?: string) {
  return fields.map(field => `(${field.actual(qualifier)})${c}`).join(', ');
}

export class MysqlPostgresTargetScopeError extends Error {
  constructor() { super('有写入记录不满足目标筛选条件'); }
}

type VerifyOptions = { matchGate?: string; scope?: { condition: string; fields: readonly MysqlPostgresField[] } };

export function mysqlPostgresVerifyRowsSql(observed: string, wanted: string, options: VerifyOptions = {}) {
  const { matchGate, scope } = options;
  const projection = scope ? `SELECT ${mysqlPostgresProof(scope.fields)} FROM written` : 'TABLE written';
  const check = matchGate ? ', (TABLE match_gate)' : scope ? `, NOT EXISTS (SELECT FROM written WHERE (${scope.condition}) IS NOT TRUE)` : '';
  return `
    WITH ${matchGate ? `match_gate AS MATERIALIZED (SELECT ${matchGate}), ` : ''}written AS (${observed}), expected AS (${wanted})
    SELECT (SELECT pg_catalog.count(*) FROM written), NOT EXISTS (
      (${projection} EXCEPT ALL TABLE expected) UNION ALL (TABLE expected EXCEPT ALL ${projection})
    )${check}`;
}

/** 双向比较整个多重集合，避免先转换后核对掩盖舍入或重复数据。 */
export async function verifyMysqlPostgresRows(connection: PostgresConnection, observed: string, wanted: string, expected: number,
  options: VerifyOptions = {}) {
  const { matchGate, scope } = options;
  const actual = await connection.query(mysqlPostgresVerifyRowsSql(observed, wanted, options), undefined, budget());
  if (matchGate && actual.rows[0]?.c2 !== 't') throw Error('目标匹配记录已变化，请重新预览');
  if (actual.truncated || actual.rows[0]?.c0 !== String(expected) || actual.rows[0]?.c1 !== 't')
    throw Error('目标实际字段值或行数与来源不一致');
  if (scope && actual.rows[0]?.c2 !== 't') throw new MysqlPostgresTargetScopeError();
}

/** 追加以实际 INSERT RETURNING 为准，插入前的转换不能代替写入后的证明。 */
export async function stageMysqlPostgresRows(connection: PostgresConnection, slot: number, target: string, fields: readonly MysqlPostgresField[],
  batches: AsyncIterable<TransferValues[]>, expected: number, check: () => void, condition?: string) {
  const { stage, values, wanted } = await stageMysqlPostgresInput(connection, slot, fields, batches, expected, check);
  return async () => {
    if (!expected) return;
    check();
    // 目标条件可引用未映射的默认列或生成列，以插入后的完整行核对。
    await verifyMysqlPostgresRows(connection, `
      INSERT INTO ${target} (${fields.map(field => quote(field.target)).join(', ')}) OVERRIDING SYSTEM VALUE
      SELECT ${values} FROM ${stage} RETURNING ${condition ? '*' : mysqlPostgresProof(fields)}`, wanted, expected,
      condition ? { scope: { condition, fields } } : undefined);
    await connection.query('DROP TABLE ' + stage, undefined, budget());
  };
}
