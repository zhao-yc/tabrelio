import { postgresIdentifier } from '../../shared/postgresSql';
import type { SqliteValue } from '../../shared/sqliteInsertLiteral';
import { isPostgresImportUpdateColumn, type PostgresImportConflict, type PostgresImportKey, type PostgresTableColumn } from '../../shared/postgresTable';
import { crossEngineJsonProof, readCrossEngineJsonText } from '../crossEngineJson';
import { mysqlPostgresProof, stageMysqlPostgresInput, verifyMysqlPostgresRows, type MysqlPostgresField } from '../mysqlPostgresTransferRows';
import { readVerifiedImportRecords } from '../importNewTableSource';
import { SqliteJsonTransferReader } from '../sqlite/jsonTransfer';
import type { PostgresRecordImportSource } from './recordImportFile';
import type { PostgresConnection } from './connection';

export interface PostgresSqliteImportSource extends PostgresRecordImportSource {
  sqliteSnapshot: true;
}

export const sqlitePostgresImportOptions = { format: 'json', encoding: 'utf8' } as const;
export const sqlitePostgresSnapshotColumn = (index: number) => 'c' + index;
const sqliteSnapshotKinds = { i: 'integer', r: 'real', t: 'text', b: 'binary' } as const;

/** 动态列使用明确类型与精确原文，避免目标 JSON 数字范围或转义改变原值。 */
export function sqliteSnapshotTypedJson(raw: string): string {
  const type = sqliteSnapshotKinds[raw[0] as keyof typeof sqliteSnapshotKinds];
  if (!type) throw Error('SQLite 快照含有未知的存储类别');
  const value = raw.slice(1);
  return JSON.stringify(type === 'binary' ? { type, base64: value } : { type, value });
}

/** 原样区分 SQLite 的五种存储类别，尤其是大整数、BLOB 与形似数字的 TEXT。 */
export function sqlitePostgresCell(value: SqliteValue): string | null {
  if (value === null) return null;
  if (typeof value === 'string') return 't' + value;
  if (value.type === 'binary') return 'b' + value.base64;
  return (value.type === 'integer' ? 'i' : 'r') + value.value;
}

/** 仅接收能在 PostgreSQL 写入后逐值核对的转换，域和自定义类型须另行支持。 */
export function sqlitePostgresField(source: string, target: string, oid: string): MysqlPostgresField {
  const identifier = postgresIdentifier(target);
  const invalid = () => Error(`SQLite 字段「${source}」的存储值无法完整写入 PostgreSQL 字段「${target}」`);
  const column = (qualifier?: string) => qualifier ? qualifier + '.' + identifier : identifier;
  const field = (cast: string, storage: string, convert: (value: string) => string,
    actual = (qualifier?: string) => column(qualifier) + '::pg_catalog.text'): MysqlPostgresField => ({
    target, cast: 'pg_catalog.' + cast, actual, floating: false,
    convert: raw => {
      if (raw[0] !== storage) throw invalid();
      return { input: convert(raw.slice(1)) };
    },
  });
  if (oid === '25' || oid === '1043') return field('text', 't', value => {
    if (value.includes('\0')) throw invalid();
    return value;
  });
  if (oid === '114' || oid === '3802') {
    const jsonInput = oid === '114' ? 'json' : 'jsonb';
    return { ...field(jsonInput, 't', value => {
      try {
        if (jsonInput === 'jsonb') crossEngineJsonProof(value, true);
        else readCrossEngineJsonText(value);
      } catch (reason) {
        throw Error(`SQLite 字段「${source}」写入「${target}」时无法保留 JSON。${(reason as Error).message}`);
      }
      return value;
    }), jsonInput };
  }
  if (oid === '17') return field('bytea', 'b', value => {
    const bytes = Buffer.from(value, 'base64');
    if (bytes.toString('base64') !== value) throw invalid();
    return '\\x' + bytes.toString('hex');
  }, qualifier => `(pg_catalog.chr(92) || 'x' || pg_catalog.encode(${column(qualifier)}, 'hex'))`);
  if (oid === '16') return field('bool', 'i', value => {
    if (value === '0') return 'false';
    if (value === '1') return 'true';
    throw invalid();
  });
  const integer = oid === '20' ? 'int8' : oid === '21' ? 'int2' : oid === '23' ? 'int4' : undefined;
  if (integer) return field(integer, 'i', value => value);
  if (oid === '1700') return field('numeric', 'i', value => value, qualifier => {
    const literal = column(qualifier) + '::pg_catalog.text';
    return `CASE WHEN pg_catalog.strpos(${literal}, '.') > 0
      THEN pg_catalog.rtrim(pg_catalog.rtrim(${literal}, '0'), '.') ELSE ${literal} END`;
  });
  if (oid === '700' || oid === '701') return {
    ...field(oid === '700' ? 'float4' : 'float8', 'r', value => value,
      qualifier => `pg_catalog.encode(pg_catalog.float8send(${column(qualifier)}::pg_catalog.float8), 'hex')`),
    floating: true,
    convert: raw => {
      if (raw[0] !== 'r') throw invalid();
      const input = raw.slice(1), value = Number(input), bytes = Buffer.alloc(8);
      if (Number.isNaN(value)) throw invalid();
      bytes.writeDoubleBE(value);
      return { input, proof: bytes.toString('hex') };
    },
  };
  throw invalid();
}

/** 跟随 COPY 背压并复核原字节。只解释明确映射到目标 JSON 类型的 BLOB。 */
export async function* readSqlitePostgresSnapshot(source: PostgresSqliteImportSource, indices: readonly number[], check: () => void,
  jsonColumns?: readonly boolean[]) {
  const fields = indices.map(sqlitePostgresSnapshotColumn);
  let jsonReader: SqliteJsonTransferReader | undefined;
  let count = 0;
  try {
    for await (const row of readVerifiedImportRecords({ ...source.options, filePath: source.path, strictEncoding: true,
      expectedSource: { sha256: source.sha256, bytes: source.bytes }, requiredColumns: fields }, check)) {
      if (++count > source.records) throw Error('SQLite 快照行数已变化');
      yield [fields.map((name, index) => {
        const value = row[name];
        if (value !== null && typeof value !== 'string') throw Error('SQLite 快照值或字段已变化');
        if (!jsonColumns?.[index] || value?.[0] !== 'b') return value;
        check();
        jsonReader ??= new SqliteJsonTransferReader();
        try { return 't' + jsonReader.read(value.slice(1)); }
        catch (reason) { throw Error(`SQLite 字段「${source.header[indices[index]]}」无法转换为 JSON。${(reason as Error).message}`); }
      })];
    }
    if (count !== source.records) throw Error('SQLite 快照行数已变化');
  } finally { jsonReader?.close(); }
}

/** 用本次 INSERT 生成的表和元组身份，在语句触发器结束后回读。整个过程仍在同一目标事务内。 */
export async function appendSqlitePostgresRows(connection: PostgresConnection, target: string, fields: readonly MysqlPostgresField[],
  batches: ReturnType<typeof readSqlitePostgresSnapshot>, count: number, check: () => void) {
  const { stage, values, wanted } = await stageMysqlPostgresInput(connection, 0, fields, batches, count, check);
  const budget = { rows: 1, bytes: 4096 };
  // 追加路径先在只含来源值的私有暂存中试转，避免未通过原生值域检查的记录触发目标表写入。
  const jsonChecks = fields.flatMap((field, index) => field.jsonInput ? [`pg_catalog.count(v${index}::pg_catalog.${field.jsonInput})`] : []);
  if (jsonChecks.length) {
    check();
    const validation = await connection.query('SELECT ' + jsonChecks.join(', ') + ' FROM ' + stage, undefined, budget);
    if (validation.truncated || validation.rows.length !== 1) throw Error('未确认 SQLite 来源的全部 JSON 文档');
  }
  const name = 'tabrelio_sqlite_inserted', identities = 'pg_temp.' + name;
  await connection.query(`CREATE TEMP TABLE ${name} (object_id pg_catalog.oid, tuple_id pg_catalog.tid) ON COMMIT DROP`, undefined, budget);
  check();
  const result = await connection.query(`
    WITH inserted AS (
      INSERT INTO ${target} (${fields.map(field => postgresIdentifier(field.target)).join(', ')}) OVERRIDING SYSTEM VALUE
      SELECT ${values} FROM ${stage} RETURNING tableoid, ctid
    )
    INSERT INTO ${identities} SELECT * FROM inserted`, undefined, budget);
  if (result.postgresCommand !== 'INSERT' || result.affectedRows !== count) throw Error('PostgreSQL 实际插入行数与 SQLite 来源不一致');
  check();
  // 约束触发器也在核对之前执行，避免 COMMIT 时才改写已经核对的数据。
  await connection.query('SET CONSTRAINTS ALL IMMEDIATE', undefined, budget);
  await verifyMysqlPostgresRows(connection, `
    SELECT ${mysqlPostgresProof(fields, 'destination')} FROM ${identities} AS inserted JOIN ${target} AS destination
      ON destination.tableoid = inserted.object_id AND destination.ctid = inserted.tuple_id`, wanted, count);
}

/** 在目标写锁内冻结实际要修改的键与列，提交前回读，触发器改值或漏写时整批回滚。 */
export async function captureSqlitePostgresWrites(connection: PostgresConnection, target: string, stage: string,
  columns: readonly PostgresTableColumn[], projection: readonly MysqlPostgresField[], key: PostgresImportKey,
  keys: readonly string[], mode: PostgresImportConflict['mode'], check: () => void) {
  const name = 'tabrelio_sqlite_transfer_expected', expected = 'pg_temp.' + name;
  const qualifiedKeys = keys.map(postgresIdentifier);
  const match = qualifiedKeys.map(column => `destination.${column} OPERATOR(pg_catalog.=) source.${column}`).join(' AND ');
  const matched = `destination.${qualifiedKeys[0]} IS NOT NULL`;
  const scope = mode === 'upsert' ? '' : ' WHERE ' + (mode === 'update-existing' ? matched : `NOT (${matched})`);
  const values = columns.map(column => {
    const identifier = postgresIdentifier(column.name), incoming = 'source.' + identifier;
    return mode !== 'skip-existing' && !key.columns.includes(column.key) && !isPostgresImportUpdateColumn(column, key)
      ? `CASE WHEN ${matched} THEN destination.${identifier} ELSE ${incoming} END AS ${identifier}`
      : incoming;
  });
  check();
  await connection.query(`CREATE TEMP TABLE ${name} ON COMMIT DROP AS SELECT ${values.join(', ')}
    FROM ${stage} AS source LEFT JOIN ${target} AS destination ON ${match}${scope}`, undefined, { rows: 1, bytes: 4096 });
  return async (count: number) => {
    check();
    await verifyMysqlPostgresRows(connection,
      `SELECT ${mysqlPostgresProof(projection, 'destination')} FROM ${expected} AS source JOIN ${target} AS destination ON ${match}`,
      `SELECT ${mysqlPostgresProof(projection, 'source')} FROM ${expected} AS source`, count);
  };
}
