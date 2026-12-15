import { randomBytes } from 'node:crypto';
import type { PostgresConnectionProfile } from '../shared/contracts';
import { mysqlDataTransferLimits as limits, type MysqlDataTransferEndpoint } from '../shared/mysqlDataTransfer';
import { postgresDdlLiteral } from '../shared/postgresCreateTable';
import { postgresIdentifier as quote } from '../shared/postgresSql';
import type { PostgresAdvancedTableFilter } from '../shared/postgresTable';
import { postgresTableCondition } from '../shared/postgresTableReadSql';
import type { CrossEngineTransferCompareInput } from '../shared/postgresMysqlTransfer';
import { countComparedRow, packCompareRow, unpackCompareHex, type CompareValueFormat, type CompletedCrossEngineCompare,
  type PackedChangedRow, type PackedCompareRow } from './crossEngineCompareSnapshots';
import { assertTransferJsonVersion, beginMysqlTransferSource, readTransferRows, readTransferTable, transferRowsWhere,
  type TransferContext, type TransferTable, type TransferValues } from './mysqlDataTransfer';
import { mysqlPostgresColumn } from './mysqlPostgresTransferRows';
import type { PostgresConnection } from './postgres/connection';
import { openPostgresMysqlRows, readLockedPostgresTransferRelation, streamPostgresTransferRows, withPostgresMysqlSource } from './postgresMysqlTransferRows';
import { qualified } from './sql';
import { structureTaskQuery } from './structureDefinition';
import { transferRowFingerprint } from './transferRowDigest';

type Reader = ReturnType<typeof streamPostgresTransferRows>;
type Pair = CrossEngineTransferCompareInput['tables'][number];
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
  projection: ReturnType<typeof mysqlProjection>, filter?: PostgresAdvancedTableFilter) {
  assertTransferJsonVersion(table.version, [projection]);
  const where = filter && transferRowsWhere(table, { table: table.name, filterMode: filter.mode, filters: filter.rules });
  const read: Reader = (budget, key, accept) => readTransferRows(context, endpoint, projection, budget, key, { where, accept });
  const formats = projection.columns.map<CompareValueFormat>(column =>
    column.binary ? 'mysql-binary' : column.typeName === 'FLOAT' || column.typeName === 'DOUBLE' ? 'mysql-float' : 'text');
  return { read, formats };
}

async function postgresTargetReaders(connection: PostgresConnection, context: TransferContext, pair: Pair,
  mysql: ReturnType<typeof mysqlReader>, mysqlColumns: ReturnType<typeof mysqlProjection>['columns']): Promise<[CompareSide, CompareSide]> {
  const relation = await readLockedPostgresTransferRelation(connection, pair.target);
  const indexes = new Map(relation.columns.map((column, index) => [column.name, index]));
  const pgField = (name: string) => {
    const index = indexes.get(name);
    if (index === undefined) throw Error('PostgreSQL 字段「' + name + '」已不存在');
    return index;
  };
  const fields = pair.fields.map(({ target }, index) => mysqlPostgresColumn(mysqlColumns[index], { name: target }, relation.typeOids[pgField(target)]));
  const where = postgresTableCondition(pair.targetFilter, name => { pgField(name); return quote(name); }, postgresDdlLiteral);
  const from = ' FROM ' + (relation.kind === 'r' ? 'ONLY ' : '') + relation.sql + (where ? ' WHERE ' + where : '');
  // 复用实际存储值的表示。浮点保留位模式，时间和 bytea 使用只读连接固定的输出格式。
  const target = streamPostgresTransferRows(connection, fields.map(field => ({
    sql: `pg_catalog.encode(pg_catalog.convert_to((${field.actual()}), 'UTF8'), 'hex')`, convert: value => value,
  })), from, context.checkCancelled);
  const normalize = (values: TransferValues) => values.map((value, index) => {
    if (value === null) return null;
    const converted = fields[index].convert(value);
    return hex(converted.proof ?? converted.input);
  });
  const source: CompareReader = (budget, key, accept) => mysql.read(budget, key, async values => accept(normalize(values), values));
  return [{ read: source, formats: mysql.formats, normalize }, sameValues(target, fields.map(field => field.floating ? 'postgres-float' : 'text'))];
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
      const result: CompletedCrossEngineCompare = { tables: [], details: [] };
      for (const pair of input.tables) {
        context.checkCancelled();
        const table = await lockedMysqlTable(context, my, reverse ? pair.source : pair.target);
        const projection = mysqlProjection(table, pair.fields.map(field => reverse ? field.source : field.target));
        const mysql = mysqlReader(context, my, table, projection, reverse ? pair.filter : pair.targetFilter);
        const [from, to] = reverse ? await postgresTargetReaders(connection, context, pair, mysql, projection.columns) : [
          sameValues((await openPostgresMysqlRows(connection, pair, projection, context.checkCancelled)).read, mysql.formats),
          sameValues(mysql.read, mysql.formats),
        ];
        const matching = pair.compareKey ? matchKeyedRows(pair, pair.compareKey, from, key) : matchWholeRows(key);
        const source = await from.read(remaining, key, matching.source);
        remaining.rows -= source.records;
        remaining.bytes -= source.bytes;
        const target = await to.read(remaining, key, matching.target);
        remaining.rows -= target.records;
        remaining.bytes -= target.bytes;
        const { equal, source: sourceRows, target: targetRows, changed } = matching.finish();
        const paired = equal + (changed?.length ?? 0);
        result.tables.push({ source: pair.source, target: pair.target, fields: pair.fields, equal,
          sourceOnly: source.records - paired, targetOnly: target.records - paired,
          ...(pair.compareKey ? { compareKey: pair.compareKey, changed: changed?.length ?? 0 } : {}) });
        result.details.push({ source: { formats: from.formats, rows: sourceRows }, target: { formats: to.formats, rows: targetRows }, changed });
      }
      return result;
    });
    await structureTaskQuery(context, 'COMMIT');
    return results;
  } finally { key.fill(0); }
}
