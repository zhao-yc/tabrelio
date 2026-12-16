import { randomBytes } from 'node:crypto';
import type { PostgresConnectionProfile } from '../shared/contracts';
import { mysqlDataTransferLimits as limits, type MysqlDataTransferEndpoint } from '../shared/mysqlDataTransfer';
import { postgresDdlLiteral } from '../shared/postgresCreateTable';
import { postgresIdentifier as quote } from '../shared/postgresSql';
import type { PostgresAdvancedTableFilter } from '../shared/postgresTable';
import { postgresTableCondition } from '../shared/postgresTableReadSql';
import type { CrossEngineTransferCompareInput, CrossEngineTransferCompareTable } from '../shared/postgresMysqlTransfer';
import { countComparedRow, packCompareRow, unpackCompareHex, type CompareValueFormat, type CompletedCrossEngineCompare,
  type PackedChangedRow, type PackedCompareRow } from './crossEngineCompareSnapshots';
import { findMysqlCrossSyncKey, mysqlCompareTableStamp, type CrossSyncProof } from './crossEngineCompareSync';
import { crossEngineJsonProof } from './crossEngineJson';
import { assertTransferJsonVersion, beginMysqlTransferSource, readTransferRows, readTransferTable, transferRowsWhere,
  type TransferContext, type TransferTable, type TransferValues } from './mysqlDataTransfer';
import { readTransferTableId } from './mysqlDataTransferParents';
import { mysqlPostgresColumn, mysqlPostgresSourceColumn, type MysqlPostgresField } from './mysqlPostgresTransferRows';
import { readPostgresScalarTransferEnums, type TransferEnumColumn } from './postgres/tableTransferEnums';
import { readPostgresCompareKeys } from './postgres/importConflict';
import type { PostgresConnection } from './postgres/connection';
import { openPostgresMysqlRows, readLockedPostgresTransferRelation, streamPostgresTransferRows, withPostgresMysqlSource } from './postgresMysqlTransferRows';
import { qualified } from './sql';
import { structureTaskQuery } from './structureDefinition';
import { transferRowFingerprint } from './transferRowDigest';

type Reader = ReturnType<typeof streamPostgresTransferRows>;
type Pair = CrossEngineTransferCompareInput['tables'][number];
type SyncUnavailable = CrossEngineTransferCompareTable['syncUnavailable'];
type CompareRow = (compare: TransferValues, view: TransferValues) => void;
type CompareReader = (budget: Parameters<Reader>[0], key: Buffer, accept: CompareRow) => ReturnType<Reader>;
interface CompareSide { read: CompareReader; formats: CompareValueFormat[]; normalize(raw: TransferValues): TransferValues; }
interface MatchRows {
  source: CompareRow; target: CompareRow;
  finish(): { equal: number; source: PackedCompareRow[]; target: PackedCompareRow[]; changed?: PackedChangedRow[] };
}
const hex = (value: string) => Buffer.from(value, 'utf8').toString('hex');
const sameValues = (reader: Reader, formats: CompareValueFormat[]): CompareSide => ({
  formats, normalize: values => values, read: (budget, key, accept) => reader(budget, key, async values => accept(values, values)),
});

async function lockedMysqlTable(context: TransferContext, endpoint: MysqlDataTransferEndpoint, table: string) {
  // 固定 InnoDB 表的元数据后，再按同一只读事务读取定义和原始值。
  await structureTaskQuery(context, 'SELECT 1 FROM ' + qualified(endpoint.database, table) + ' LIMIT 0');
  const definition = await readTransferTable(context, endpoint, table, { lockedForeignKeys: true });
  if (!definition.serverIdentity) throw Error('无法核对 MySQL／MariaDB 比较表所在的实例');
  return definition;
}

function mysqlProjection(table: TransferTable, columns: string[]) {
  const byName = new Map(table.columns.map(column => [column.name, column]));
  return { name: table.name, dialect: table.dialect, columns: columns.map(name => {
    const column = byName.get(name);
    if (!column) throw Error('MySQL／MariaDB 字段「' + name + '」已不存在');
    return column;
  }) };
}

function mysqlReader(context: TransferContext, endpoint: MysqlDataTransferEndpoint, table: TransferTable,
  projection: ReturnType<typeof mysqlProjection>, filter?: PostgresAdvancedTableFilter, reverse = false) {
  assertTransferJsonVersion(table.version, [projection]);
  const where = filter && transferRowsWhere(table, { table: table.name, filterMode: filter.mode, filters: filter.rules });
  const read: Reader = (budget, key, accept) => readTransferRows(context, endpoint, projection, budget, key, { where, accept });
  const formats = projection.columns.map<CompareValueFormat>(column =>
    reverse && column.typeName === 'ENUM' ? 'mysql-enum-label' : column.enumLabels ? { enumLabels: column.enumLabels } :
      column.binary ? 'mysql-binary' : column.typeName === 'FLOAT' || column.typeName === 'DOUBLE' ? 'mysql-float' : 'text');
  return { read, formats };
}

type PostgresCompareRelation = Awaited<ReturnType<typeof readLockedPostgresTransferRelation>>;

export function postgresCompareStamp(connection: PostgresConnection, relation: PostgresCompareRelation, enums: ReadonlyMap<string, TransferEnumColumn>) {
  return JSON.stringify([connection.serverIdentity, connection.version, relation.fingerprint, ...(enums.size ? [[...enums]] : [])]);
}

/** 反向核对和删除前来源查验使用相同的 PostgreSQL 键值表示。 */
export function mysqlPostgresCompareValues(fields: MysqlPostgresField[], values: TransferValues) {
  return values.map((value, index) => {
    if (value === null) return null;
    const converted = fields[index].convert(value);
    return hex(converted.proof ?? converted.input);
  });
}

export function openPostgresCompareTarget(connection: PostgresConnection, relation: PostgresCompareRelation,
  fields: MysqlPostgresField[], check: () => void, filter?: PostgresAdvancedTableFilter) {
  const names = new Set(relation.columns.map(column => column.name));
  const where = postgresTableCondition(filter, name => {
    if (!names.has(name)) throw Error('PostgreSQL 筛选字段「' + name + '」已不存在');
    return quote(name);
  }, postgresDdlLiteral);
  const from = ' FROM ' + (relation.kind === 'r' ? 'ONLY ' : '') + relation.sql + (where ? ' WHERE ' + where : '');
  // 浮点保留位模式，时间和 bytea 使用连接固定的输出格式。
  return streamPostgresTransferRows(connection, fields.map(field => ({
    sql: `pg_catalog.encode(pg_catalog.convert_to((${field.actual()}), 'UTF8'), 'hex')`,
    convert: value => field.jsonInput === 'jsonb' ? hex(crossEngineJsonProof(Buffer.from(value, 'hex').toString('utf8'), true)) : value,
  })), from, check);
}

async function postgresTargetReaders(connection: PostgresConnection, context: TransferContext, pair: Pair,
  mysql: ReturnType<typeof mysqlReader>, mysqlColumns: ReturnType<typeof mysqlProjection>['columns']) {
  const relation = await readLockedPostgresTransferRelation(connection, pair.target);
  const enums = await readPostgresScalarTransferEnums(connection, relation.oid);
  const indexes = new Map(relation.columns.map((column, index) => [column.name, index]));
  const pgField = (name: string) => {
    const index = indexes.get(name);
    if (index === undefined) throw Error('PostgreSQL 字段「' + name + '」已不存在');
    return index;
  };
  const fields = pair.fields.map(({ target }, index) => {
    const position = pgField(target);
    return mysqlPostgresColumn(mysqlColumns[index], relation.columns[position], relation.typeOids[position], enums.get(target)?.type);
  });
  const target = openPostgresCompareTarget(connection, relation, fields, context.checkCancelled, pair.targetFilter);
  let syncUnavailable: SyncUnavailable;
  if (pair.compareKey) {
    const keys = new Set(pair.compareKey);
    const candidates = await readPostgresCompareKeys(connection, relation, [...enums.values()].map(field => field.typeOid));
    if (!candidates.some(candidate => candidate.columns.length === keys.size && candidate.columns.every(column => keys.has(column))))
      syncUnavailable = 'target-key';
    else if (pair.fields.some(({ target }) => {
      const column = relation.columns[pgField(target)];
      return column.generated && !column.identityAlways;
    })) syncUnavailable = 'target-fields';
  }
  const normalize = (values: TransferValues) => mysqlPostgresCompareValues(fields, values);
  const source: CompareReader = (budget, key, accept) => mysql.read(budget, key, async values => accept(normalize(values), values));
  const from: CompareSide = { read: source, formats: mysql.formats, normalize };
  return { from, to: sameValues(target, fields.map(field => field.floating ? 'postgres-float' : 'text')),
    stamp: postgresCompareStamp(connection, relation, enums), mysqlId: undefined, sourceStamp: undefined, syncUnavailable };
}

async function mysqlTargetReaders(connection: PostgresConnection, context: TransferContext, pair: Pair, endpoint: MysqlDataTransferEndpoint,
  table: TransferTable, projection: ReturnType<typeof mysqlProjection>, mysql: ReturnType<typeof mysqlReader>) {
  let mysqlId: string | undefined;
  let syncUnavailable: SyncUnavailable;
  if (pair.compareKey) {
    if (!findMysqlCrossSyncKey(table, pair.compareKey)) syncUnavailable = 'target-key';
    else if (projection.columns.some(column => column.generated)) syncUnavailable = 'target-fields';
    else {
      // InnoDB 物理目录权限只用于同步。权限不足时仍可取得只读核对结果。
      try { mysqlId = await readTransferTableId(context, endpoint, table.name); }
      catch { context.checkCancelled(); syncUnavailable = 'target-identity'; }
    }
  }
  const source = await openPostgresMysqlRows(connection, pair, projection, context);
  return { from: sameValues(source.read, mysql.formats), to: sameValues(mysql.read, mysql.formats),
    stamp: mysqlCompareTableStamp(table), mysqlId, sourceStamp: source.stamp, syncUnavailable };
}

function matchWholeRows(key: Buffer): MatchRows {
  const source = new Map<string, PackedCompareRow>(), target = new Map<string, PackedCompareRow>();
  let equal = 0;
  return {
    source: (values, view) => countComparedRow(source, transferRowFingerprint(key, values), view),
    target: (values, view) => {
      const id = transferRowFingerprint(key, values), row = source.get(id);
      if (!row) { countComparedRow(target, id, view); return; }
      if (--row.copies === 0) source.delete(id);
      equal++;
    },
    finish: () => ({ equal, source: [...source.values()], target: [...target.values()] }),
  };
}

/** 每侧在所选范围内验证键的唯一性。键使用转换后的精确字节，与整行核对的字段语义一致。 */
function matchKeyedRows(pair: Pair, columns: string[], from: CompareSide, key: Buffer): MatchRows {
  const indexes = columns.map(name => pair.fields.findIndex(field => field.target === name));
  const source = new Map<string, PackedCompareRow>(), target: PackedCompareRow[] = [], seen = new Set<string>();
  const changed: PackedChangedRow[] = [];
  let equal = 0;
  const identity = (values: TransferValues, label: string) => {
    const fields = indexes.map(index => values[index]?.toLowerCase());
    if (fields.some(value => value === undefined)) throw Error(`${label}的核对键含 NULL`);
    return transferRowFingerprint(key, fields);
  };
  return {
    source: (values, view) => {
      const label = `来源表「${pair.source}」`, id = identity(values, label);
      if (source.has(id)) throw Error(`${label}的核对键有重复值`);
      source.set(id, packCompareRow(view));
    },
    target: (values, view) => {
      const label = `目标表「${pair.target}」`, id = identity(values, label);
      if (seen.has(id)) throw Error(`${label}的核对键有重复值`);
      seen.add(id);
      const left = source.get(id);
      if (!left) { target.push(packCompareRow(view)); return; }
      source.delete(id);
      const normalized = from.normalize(unpackCompareHex(left, pair.fields.length));
      const differing = values.flatMap((value, index) => normalized[index]?.toLowerCase() === value?.toLowerCase() ? [] : [index]);
      if (differing.length) changed.push({ source: left, target: packCompareRow(view), fieldIndexes: Uint8Array.from(differing) });
      else equal++;
    },
    finish: () => ({ equal, source: [...source.values()], target, changed }),
  };
}

/** 两端在各自的只读快照中比较映射字段，并保留差异明细。 */
export async function compareCrossEngineTransfer(context: TransferContext, input: CrossEngineTransferCompareInput,
  postgres: PostgresConnectionProfile): Promise<CompletedCrossEngineCompare> {
  const reverse = 'direction' in input, pg = reverse ? input.target : input.source, my = reverse ? input.source : input.target;
  const remaining = { rows: Number(limits.rows), bytes: Number(limits.bytes) };
  const key = randomBytes(32);
  try {
    await beginMysqlTransferSource(context);
    const results = await withPostgresMysqlSource(context, pg, postgres, async connection => {
      if (reverse) await connection.query("SET LOCAL bytea_output = 'hex'", undefined, { rows: 0, bytes: 0 });
      const result: CompletedCrossEngineCompare = { tables: [], details: [], sync: { input, targetKey: key.toString('hex') } };
      for (const pair of input.tables) {
        context.checkCancelled();
        const table = await lockedMysqlTable(context, my, reverse ? pair.source : pair.target);
        const projection = mysqlProjection(table, pair.fields.map(field => reverse ? field.source : field.target));
        if (reverse) projection.columns = projection.columns.map(mysqlPostgresSourceColumn);
        const mysql = mysqlReader(context, my, table, projection, reverse ? pair.filter : pair.targetFilter, reverse);
        const readers = reverse ? await postgresTargetReaders(connection, context, pair, mysql, projection.columns) :
          await mysqlTargetReaders(connection, context, pair, my, table, projection, mysql);
        const { from, to, stamp, mysqlId } = readers;
        const matching = pair.compareKey ? matchKeyedRows(pair, pair.compareKey, from, key) : matchWholeRows(key);
        const source = await from.read(remaining, key, matching.source);
        remaining.rows -= source.records;
        remaining.bytes -= source.bytes;
        const target = await to.read(remaining, key, matching.target);
        remaining.rows -= target.records;
        remaining.bytes -= target.bytes;
        const { equal, source: sourceRows, target: targetRows, changed } = matching.finish();
        const paired = equal + (changed?.length ?? 0);
        const sync: CrossSyncProof | undefined = pair.compareKey && !readers.syncUnavailable ? {
          stamp, mysqlId, target, targetFilter: pair.targetFilter, sourceStamp: readers.sourceStamp ?? mysqlCompareTableStamp(table),
        } : undefined;
        result.tables.push({ source: pair.source, target: pair.target, fields: pair.fields, equal,
          sourceOnly: source.records - paired, targetOnly: target.records - paired,
          ...(pair.compareKey ? { compareKey: pair.compareKey, changed: changed?.length ?? 0,
            ...(sync ? { canSync: true } : { syncUnavailable: readers.syncUnavailable }) } : {}) });
        result.details.push({ source: { formats: from.formats, rows: sourceRows }, target: { formats: to.formats, rows: targetRows }, changed, sync });
      }
      return result;
    });
    await structureTaskQuery(context, 'COMMIT');
    return results;
  } finally { key.fill(0); }
}
