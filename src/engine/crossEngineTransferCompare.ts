import { randomBytes } from 'node:crypto';
import type { PostgresConnectionProfile } from '../shared/contracts';
import { mysqlDataTransferLimits as limits, type MysqlDataTransferEndpoint } from '../shared/mysqlDataTransfer';
import { postgresDdlLiteral } from '../shared/postgresCreateTable';
import { postgresIdentifier as quote } from '../shared/postgresSql';
import type { PostgresAdvancedTableFilter } from '../shared/postgresTable';
import { postgresTableCondition } from '../shared/postgresTableReadSql';
import type { CrossEngineTransferCompareInput, CrossEngineTransferCompareTable } from '../shared/postgresMysqlTransfer';
import { assertTransferJsonVersion, beginMysqlTransferSource, readTransferRows, readTransferTable, transferRowsWhere,
  type TransferContext, type TransferTable } from './mysqlDataTransfer';
import { mysqlPostgresColumn } from './mysqlPostgresTransferRows';
import type { PostgresConnection } from './postgres/connection';
import { openPostgresMysqlRows, readLockedPostgresTransferRelation, streamPostgresTransferRows, withPostgresMysqlSource } from './postgresMysqlTransferRows';
import { qualified } from './sql';
import { structureTaskQuery } from './structureDefinition';
import { transferRowFingerprint } from './transferRowDigest';

type Reader = ReturnType<typeof streamPostgresTransferRows>;
type Pair = CrossEngineTransferCompareInput['tables'][number];
const hex = (value: string) => Buffer.from(value, 'utf8').toString('hex');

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
  projection: ReturnType<typeof mysqlProjection>, filter?: PostgresAdvancedTableFilter): Reader {
  assertTransferJsonVersion(table.version, [projection]);
  const where = filter && transferRowsWhere(table, { table: table.name, filterMode: filter.mode, filters: filter.rules });
  return (budget, key, accept) => readTransferRows(context, endpoint, projection, budget, key, { where, accept });
}

async function postgresTargetReaders(connection: PostgresConnection, context: TransferContext, pair: Pair,
  mysql: Reader, mysqlColumns: ReturnType<typeof mysqlProjection>['columns']): Promise<[Reader, Reader]> {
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
  const source: Reader = (budget, key, accept) => mysql(budget, key, async (values, bytes) => {
    await accept?.(values.map((value, index) => {
      if (value === null) return null;
      const converted = fields[index].convert(value);
      return hex(converted.proof ?? converted.input);
    }), bytes);
  });
  return [source, target];
}

/** 两端各自固定只读快照。内存只保留逐行指纹的出现次数，比较不依赖主键或读取顺序。 */
export async function compareCrossEngineTransfer(context: TransferContext, input: CrossEngineTransferCompareInput,
  postgres: PostgresConnectionProfile): Promise<CrossEngineTransferCompareTable[]> {
  const reverse = 'direction' in input, pg = reverse ? input.target : input.source, my = reverse ? input.source : input.target;
  const remaining = { rows: Number(limits.rows), bytes: Number(limits.bytes) };
  const key = randomBytes(32);
  try {
    await beginMysqlTransferSource(context);
    const results = await withPostgresMysqlSource(context, pg, postgres, async connection => {
      if (reverse) await connection.query("SET LOCAL bytea_output = 'hex'", undefined, { rows: 0, bytes: 0 });
      const tables: CrossEngineTransferCompareTable[] = [];
      for (const pair of input.tables) {
        context.checkCancelled();
        const table = await lockedMysqlTable(context, my, reverse ? pair.source : pair.target);
        const projection = mysqlProjection(table, pair.fields.map(field => reverse ? field.source : field.target));
        const mysql = mysqlReader(context, my, table, projection, reverse ? pair.filter : pair.targetFilter);
        const [readSource, readTarget] = reverse ? await postgresTargetReaders(connection, context, pair, mysql, projection.columns) :
          [(await openPostgresMysqlRows(connection, pair, projection, context.checkCancelled)).read, mysql];
        const counts = new Map<string, number>();
        const source = await readSource(remaining, key, async values => {
          const id = transferRowFingerprint(key, values);
          counts.set(id, (counts.get(id) ?? 0) + 1);
        });
        remaining.rows -= source.records;
        remaining.bytes -= source.bytes;
        let equal = 0;
        const target = await readTarget(remaining, key, async values => {
          const id = transferRowFingerprint(key, values), count = counts.get(id);
          if (!count) return;
          if (count === 1) counts.delete(id);
          else counts.set(id, count - 1);
          equal++;
        });
        remaining.rows -= target.records;
        remaining.bytes -= target.bytes;
        tables.push({ source: pair.source, target: pair.target, equal, sourceOnly: source.records - equal, targetOnly: target.records - equal });
      }
      return tables;
    });
    await structureTaskQuery(context, 'COMMIT');
    return results;
  } finally { key.fill(0); }
}
