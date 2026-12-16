import { postgresDdlLiteral } from '../shared/postgresCreateTable';
import { postgresIdentifier as quote, postgresRelationName } from '../shared/postgresSql';
import { postgresTableCondition } from '../shared/postgresTableReadSql';
import type { PostgresConnectionProfile } from '../shared/contracts';
import type { MysqlDataTransferEndpoint } from '../shared/mysqlDataTransfer';
import { mysqlDataTransferLimits as limits } from '../shared/mysqlDataTransfer';
import type { PostgresMysqlTransferTable } from '../shared/postgresMysqlTransfer';
import { crossSyncCivilKey, crossSyncKeyCandidates } from './crossEngineCompareSync';
import { canonicalCrossEngineTime, mysqlCrossEngineTime, mysqlTimePrecision } from './crossEngineTime';
import { canonicalTransferUuid } from './crossEngineTransferUuid';
import { addTransferRowDigest, assertTransferJsonVersion, type TransferContext, type TransferRows, type TransferRowTable, type TransferValues } from './mysqlDataTransfer';
import { mysqlJsonTransferNormalizer } from './crossEngineJson';
import { PostgresConnection } from './postgres/connection';
import { inPostgresCompareSnapshot } from './postgres/dataCompare';
import { readPostgresScalarTransferEnums } from './postgres/tableTransferEnums';
import { readRelation } from './postgres/tableWorkspace';

type Column = TransferRowTable['columns'][number];
const integers = new Map([['TINYINT', 8], ['SMALLINT', 16], ['MEDIUMINT', 24], ['INT', 32], ['INTEGER', 32], ['BIGINT', 64]]);
const textTypes = new Set(['VARCHAR', 'TINYTEXT', 'TEXT', 'MEDIUMTEXT', 'LONGTEXT']);
const binaryTypes = new Set(['VARBINARY', 'TINYBLOB', 'BLOB', 'MEDIUMBLOB', 'LONGBLOB']);
const characterOids = new Set(['25', '1042', '1043']);
const textOids = new Set([...characterOids, '2950', '114', '3802']);
const integerOids = new Set(['20', '21', '23']);
const hex = (value: string) => Buffer.from(value, 'utf8').toString('hex').toUpperCase();
const noRows = () => ({ rows: 0, bytes: 0 });

/** 只把精确可表示的值转换为目标原生读出的形态。范围溢出、舍入及特殊值在写入前拦截。 */
export function postgresMysqlColumn(oid: string, name: string, target: Column, creating = false,
  sourceEnum?: readonly string[], dialect: TransferRowTable['dialect'] = 'mysql'): { sql: string; convert(raw: string): string } {
  const field = quote(name), kind = target.typeName, unsigned = /\bunsigned\b/i.test(target.type);
  const asText = 'pg_catalog.convert_to(' + field + '::pg_catalog.text, \'UTF8\')';
  const output = (expression: string, convert: (raw: string) => string) => ({
    sql: 'pg_catalog.encode(' + expression + ', \'hex\')', convert,
  });
  const exact = (raw: string) => raw.toUpperCase();
  const incompatible = () => Error('来源字段「' + name + '」的值无法完整写入目标字段「' + target.name + '」');
  const text = (convert: (value: string) => string) => output(asText, raw => hex(convert(Buffer.from(raw, 'hex').toString('utf8'))));
  if (sourceEnum && kind === 'ENUM') {
    if (!target.enumLabels) throw Error('无法从目标目录完整核对 ENUM「' + target.name + '」的成员');
    // 目标可能改过成员顺序。每个标签按目标目录找序号，始终用数字参数写入原生 ENUM。
    const positions = new Map(target.enumLabels.map((label, index) => [label, String(index + 1)]));
    return text(value => {
      const position = positions.get(value);
      if (position === undefined) throw Error('来源字段「' + name + '」含目标 ENUM「' + target.name + '」未声明的成员');
      return position;
    });
  }
  if (sourceEnum && textTypes.has(kind)) return output(asText, exact);
  if (kind === 'JSON' && (characterOids.has(oid) || oid === '114' || oid === '3802')) return output(asText, exact);
  if (textOids.has(oid) && textTypes.has(kind) || oid === '17' && binaryTypes.has(kind) || creating && oid === '1700' && kind === 'LONGTEXT')
    return output(oid === '17' ? field : asText, exact);
  if (oid === '2950' && kind === 'UUID') return output(asText, exact);
  const bits = integers.get(kind);
  if (oid === '16' && bits) return text(value => {
    if (value !== 'true' && value !== 'false') throw incompatible();
    return value === 'true' ? '1' : '0';
  });
  if (integerOids.has(oid) && bits) {
    const upper = 1n << BigInt(unsigned ? bits : bits - 1), lower = unsigned ? 0n : -upper;
    return text(value => {
      const numeric = BigInt(value);
      if (numeric < lower || numeric >= upper) throw incompatible();
      return value;
    });
  }
  if (integerOids.has(oid) || oid === '1700') {
    const decimal = /^(?:decimal|numeric)\s*\(\s*(\d+)\s*(?:,\s*(\d+)\s*)?\)/i.exec(target.type);
    if (decimal) return text(value => {
      const scale = Number(decimal[2] ?? 0);
      const pieces = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value);
      if (!pieces) throw incompatible();
      const [, sign, whole, fraction = ''] = pieces;
      if (sign && unsigned || whole !== '0' && whole.length > Number(decimal[1]) - scale || /[1-9]/.test(fraction.slice(scale)))
        throw incompatible();
      return sign + whole + (scale ? '.' + fraction.slice(0, scale).padEnd(scale, '0') : '');
    });
  }
  if ((oid === '1083' || oid === '1186') && kind === 'TIME') {
    const precision = mysqlTimePrecision(target.type);
    if (precision !== undefined) return text(value => {
      const clock = mysqlCrossEngineTime(value, oid === '1083' ? 'clock' : 'duration', precision, dialect);
      if (clock === undefined) throw incompatible();
      return clock;
    });
  }
  if (oid === '1082' && kind === 'DATE' || (oid === '1114' || creating && oid === '1184') && kind === 'DATETIME') {
    const scale = Number(/\(\s*(\d+)\s*\)/.exec(target.type)?.[1] ?? 0);
    return text(value => {
      const original = oid === '1184' ? value.replace(/\+00$/, '') : value;
      const pieces = /^([1-9]\d{3}-\d{2}-\d{2})( \d{2}:\d{2}:\d{2})?(?:\.(\d{1,6}))?$/.exec(original);
      if (!pieces || (kind === 'DATETIME') !== !!pieces[2] || /[1-9]/.test(pieces[3]?.slice(scale) ?? '')) throw incompatible();
      return pieces[1] + (pieces[2] ?? '') + (scale ? '.' + (pieces[3] ?? '').slice(0, scale).padEnd(scale, '0') : '');
    });
  }
  if (oid === '1560' && kind === 'BIT') return text(value => BigInt('0b' + value).toString());
  if ((oid === '700' || oid === '701') && (kind === 'DOUBLE' || oid === '700' && kind === 'FLOAT')) {
    return output('pg_catalog.float8send(' + field + '::pg_catalog.float8)', raw => {
      if (raw.length !== 16 || !Number.isFinite(Buffer.from(raw, 'hex').readDoubleBE())) throw incompatible();
      return exact(raw);
    });
  }
  throw Error('来源字段「' + name + '」与目标字段「' + target.name + '」的类型组合不支持无损追加');
}

/** PostgreSQL 目录和数据共用短连接的同一只读快照；取消跟随 MySQL 目标任务。 */
export async function withPostgresMysqlSource<T>(context: TransferContext, source: MysqlDataTransferEndpoint, profile: PostgresConnectionProfile,
  action: (connection: PostgresConnection) => Promise<T>): Promise<T> {
  context.checkCancelled();
  const connection = new PostgresConnection(profile, source.database);
  const signal = context.managed.signal, abort = () => connection.abort();
  signal?.addEventListener('abort', abort, { once: true });
  try {
    await connection.open();
    if (!connection.serverIdentity || connection.database !== source.database) throw Error('无法核对实际 PostgreSQL 来源库');
    return await inPostgresCompareSnapshot(connection, async () => {
      await connection.query("SET LOCAL lock_timeout = '5s'", undefined, noRows());
      return action(connection);
    }, context.checkCancelled);
  } finally {
    signal?.removeEventListener('abort', abort);
    await connection.close();
  }
}

/** 固定本地表及分区目录。跨库快照不得通过外部分区读取另一套事务中的记录。 */
export async function readLockedPostgresTransferRelation(connection: PostgresConnection, table: string) {
  const { schema, name } = postgresRelationName(table);
  await connection.query('LOCK TABLE ' + quote(schema) + '.' + quote(name) + ' IN ACCESS SHARE MODE', undefined, noRows());
  const relation = await readRelation(connection, table);
  if (!['r', 'p'].includes(relation.kind)) throw Error('跨库读取需要 PostgreSQL 本地表');
  if (relation.kind === 'p') {
    const partitions = await connection.query(`SELECT c.oid, c.relkind, p.parentrelid FROM pg_catalog.pg_partition_tree($1::pg_catalog.oid::pg_catalog.regclass) p
      JOIN pg_catalog.pg_class c ON c.oid = p.relid ORDER BY c.oid`, [relation.oid], { rows: 1024, bytes: 128 * 1024 });
    if (partitions.truncated || !partitions.rows.length || partitions.rows.some(row => row.c1 !== 'r' && row.c1 !== 'p'))
      throw Error('分区来源含外部表或超过分区目录上限');
    // 在复用行摘要前也核对分区树身份，防止同名对象重建后沿用旧预览。
    relation.fingerprint += JSON.stringify(partitions.rows);
  }
  return relation;
}

export async function openPostgresMysqlRows(connection: PostgresConnection, entry: Pick<PostgresMysqlTransferTable, 'source' | 'fields' | 'filter'>,
  target: TransferRowTable, context: TransferContext, creating = false, deletionKeys?: readonly TransferValues[]) {
  assertTransferJsonVersion(context.managed.status.version, [target]);
  const relation = await readLockedPostgresTransferRelation(connection, entry.source);
  const enumerations = await readPostgresScalarTransferEnums(connection, relation.oid);
  const columnIndexes = new Map(relation.columns.map((column, index) => [column.name, index]));
  const fields = entry.fields.map(({ source }, index) => {
    const position = columnIndexes.get(source);
    if (position === undefined) throw Error('来源字段「' + source + '」已不存在');
    return postgresMysqlColumn(relation.typeOids[position], source, target.columns[index], creating, enumerations.get(source)?.type.labels, target.dialect);
  });
  const filter = postgresTableCondition(entry.filter, name => {
    if (!columnIndexes.has(name)) throw Error('来源筛选字段「' + name + '」已不存在');
    return quote(name);
  }, postgresDdlLiteral);
  const candidate = deletionKeys && crossSyncKeyCandidates(deletionKeys, (raw, index) => {
    const name = entry.fields[index].source, position = columnIndexes.get(name)!;
    const oid = relation.typeOids[position], column = quote(name), decoded = Buffer.from(raw, 'hex').toString('utf8');
    // 原生 JSON 规范化可能调整空白、成员顺序和数字表示。不得用规范化后的键查找源端原文。
    if (target.dialect === 'mysql' && target.columns[index].typeName === 'JSON') return;
    const binary = `pg_catalog.decode('${raw}', 'hex')`;
    const enumeration = enumerations.get(name);
    if (enumeration) {
      const destination = target.columns[index];
      const label = destination.typeName === 'ENUM' ? destination.enumLabels?.[Number(decoded) - 1] : decoded;
      // 已知源类型中不存在的成员（包括目标枚举的错误序号 0）不会在来源重新出现。
      return label !== undefined && enumeration.type.labels.includes(label) ? column + ' = ' + postgresDdlLiteral(label) : 'FALSE';
    }
    if (oid === '17') return column + ' = ' + binary;
    if (oid === '2950' && canonicalTransferUuid(decoded) === decoded)
      return column + ' = ' + postgresDdlLiteral(decoded) + '::pg_catalog.uuid';
    if (textOids.has(oid)) {
      if (connection.serverEncoding === 'UTF8' && (oid === '25' || oid === '1043') && !decoded.includes('\0') &&
          Buffer.from(decoded, 'utf8').toString('hex') === raw.toLowerCase())
        return column + ` = pg_catalog.convert_from(${binary}, 'UTF8')`;
      // UUID、定长字符串及 JSON 的文本形态使用和比较流相同的原始编码。
      return fields[index].sql + " = '" + raw.toLowerCase() + "'";
    }
    if (oid === '16') return decoded === '0' || decoded === '1' ? column + ' = ' + (decoded === '1' ? 'TRUE' : 'FALSE') : 'FALSE';
    if (integerOids.has(oid) && /^-?\d+(?:\.0+)?$/.test(decoded)) {
      const candidate = BigInt(decoded.split('.')[0]);
      const max = oid === '21' ? 32767n : oid === '23' ? 2147483647n : 9223372036854775807n;
      return candidate < -max - 1n || candidate > max ? 'FALSE' : column + ' = ' + postgresDdlLiteral(candidate.toString()) + '::pg_catalog.int8';
    }
    if (oid === '1700' && /^-?\d+(?:\.\d+)?$/.test(decoded))
      return column + ' = ' + postgresDdlLiteral(decoded) + '::pg_catalog.numeric';
    if (oid === '1083' || oid === '1186') {
      const candidate = canonicalCrossEngineTime(decoded, oid === '1083' ? 'clock' : 'duration');
      if (candidate) return column + ' = ' + postgresDdlLiteral(candidate) + (oid === '1083' ? '::pg_catalog.time' : '::pg_catalog.interval');
      return 'FALSE';
    }
    if (oid === '1082' || oid === '1114') {
      const candidate = crossSyncCivilKey(decoded, oid === '1082');
      if (candidate) return column + ' = ' + postgresDdlLiteral(candidate) + (oid === '1082' ? '::pg_catalog.date' : '::pg_catalog.timestamp');
    }
    if (oid === '1560' && /^\d{1,20}$/.test(decoded))
      return `pg_catalog.ltrim(${column}::pg_catalog.text, '0') = ` +
        postgresDdlLiteral(BigInt(decoded).toString(2).replace(/^0+/, ''));
    if ((oid === '700' || oid === '701') && raw.length === 16) {
      const value = Buffer.from(raw, 'hex').readDoubleBE();
      if (Number.isFinite(value)) return column + ' = ' + postgresDdlLiteral(String(value)) + '::pg_catalog.float8';
    }
    return undefined;
  });
  const where = [filter, candidate].filter(Boolean).map(value => '(' + value + ')').join(' AND ');
  const from = ' FROM ' + (relation.kind === 'r' ? 'ONLY ' : '') + relation.sql + (where ? ' WHERE ' + where : '');
  const stamp = JSON.stringify([connection.serverIdentity, connection.version, relation.fingerprint,
    ...(enumerations.size ? [[...enumerations].map(([name, { type }]) => [name, type.oid, type.labels])] : [])]);
  return { stamp, read: streamPostgresTransferRows(connection, fields, from, context.checkCancelled, mysqlJsonTransferNormalizer(context, target)) };
}

/** COPY 只发送目录列的十六进制及独立 NULL 标记，逐行核对预算与终包。 */
export function streamPostgresTransferRows(connection: PostgresConnection,
  fields: readonly { sql: string; convert(raw: string): string }[], from: string, check: () => void,
  normalize?: (rows: TransferValues[]) => Promise<void>) {
  return async (budget: { rows: number; bytes: number }, key: Buffer,
    accept?: (row: TransferValues, bytes: number) => Promise<void>): Promise<TransferRows> => {
    const width = fields.map(field => 'COALESCE(pg_catalog.octet_length(' + field.sql + '), 0)::bigint + 8').join(' + ');
    const { rows } = await connection.query('SELECT count(*), COALESCE(sum(width), 0), COALESCE(max(width), 0) FROM (SELECT ' +
      width + ' AS width' + from + ' LIMIT ' + (budget.rows + 1) + ') input', undefined, { rows: 1, bytes: 1024 });
    const expected = Number(rows[0]?.c0), rawBytes = Number(rows[0]?.c1), largest = Number(rows[0]?.c2);
    if (![expected, rawBytes, largest].every(size => Number.isSafeInteger(size) && size >= 0) || expected > budget.rows ||
        rawBytes > budget.bytes || largest > limits.rowBytes) throw Error('来源记录超过本批的行数或字节上限');
    let records = 0, bytes = 0, sum = 0n, pending = '';
    const batch: TransferValues[] = [];
    let batchBytes = 0;
    const rowSize = (row: TransferValues) => row.reduce((length, value) => length + (value?.length ?? 0) + 8, 0);
    const consume = async (values: TransferValues) => {
      const size = rowSize(values);
      bytes += size;
      if (size > limits.rowBytes || bytes > budget.bytes) throw Error('转换后的记录超过本批字节上限');
      sum = addTransferRowDigest(sum, key, values);
      if (accept) await accept(values, size);
    };
    const flush = async () => {
      if (!normalize || !batch.length) return;
      await normalize(batch);
      for (const values of batch) await consume(values);
      batch.length = 0;
      batchBytes = 0;
    };
    const select = 'SELECT ' + fields.map(field => field.sql).join(', ') + from;
    const copied = await connection.copyOut('COPY (' + select + ") TO STDOUT WITH (FORMAT text, ENCODING 'UTF8', NULL '-')", async chunk => {
      check();
      const data = pending + chunk.toString('latin1');
      let position = 0;
      for (let end = data.indexOf('\n'); end !== -1; end = data.indexOf('\n', position)) {
        if (end - position > limits.rowBytes || ++records > expected) throw Error('来源 COPY 超过已核对的记录范围');
        const raw = data.slice(position, end).split('\t');
        position = end + 1;
        if (raw.length !== fields.length) throw Error('来源 COPY 字段数与映射不一致');
        const values = raw.map((value, index) => {
          if (value === '-') return null;
          if (value.length % 2 || !/^[0-9a-f]*$/.test(value)) throw Error('来源 COPY 返回未经核对的字段编码');
          return fields[index].convert(value);
        });
        if (normalize) {
          const size = rowSize(values);
          if (batch.length >= 64 || batchBytes + size > 512 * 1024) await flush();
          batch.push(values);
          batchBytes += size;
        } else await consume(values);
      }
      pending = data.slice(position);
      if (pending.length > limits.rowBytes) throw Error('来源 COPY 单行超过字节上限');
    });
    if (pending || copied !== expected || records !== expected) throw Error('来源 COPY 未确认全部预期记录');
    await flush();
    return { records, bytes, digest: sum.toString(16) };
  };
}
