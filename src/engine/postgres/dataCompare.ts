import { mappedColumns, mappedKeyNames, type CompareSide, type DataCompareMapping } from '../../shared/dataCompareMapping';
import { compareFilterColumn } from '../../shared/dataComparePairFilter';
import type { CellValue, DataRow } from '../../shared/contracts';
import { postgresDataCompareLimits as limits, type PostgresDataCompareEndpoint, type PostgresDataCompareInput, type PostgresDataCompareOutput } from '../../shared/postgresDataCompare';
import { postgresIdentifier } from '../../shared/postgresSql';
import { postgresTableCondition } from '../../shared/postgresTableReadSql';
import type { NetworkTransferCompareScope } from '../../shared/transferCompareScope';
import type { PostgresConnection } from './connection';
import { readPostgresCompareKeys, type PostgresCompareKeyScope } from './compareKeys';
import { readRelation } from './tableWorkspace';
import { readPostgresPartitionSyncScope, type PostgresPartitionSyncScope } from './partitionRows';
import { compareMappedTableData, compareTableData, matchedTablePositions, tableDataKey, type TableDataRead, type TableDataSnapshot } from '../tableDataDifferences';

export interface PostgresCompareVersion { tid: string; version: string; tableOid: string; }
export interface PostgresSyncRow { before?: CellValue[]; after?: CellValue[]; version?: PostgresCompareVersion; updateFields?: number[]; }
export interface PostgresSyncEvidence {
  relation: Awaited<ReturnType<typeof readRelation>>;
  partition?: PostgresPartitionSyncScope;
  columns: string[];
  mappedKeys?: string[];
  rows: PostgresSyncRow[];
}

export function postgresSyncFieldLayout({ columns, relation, mappedKeys }: PostgresSyncEvidence) {
  const keys = mappedKeys ?? relation.keys;
  return { columns, writableFields: relation.syncCapabilities.update
    ? columns.flatMap((name, index) => !keys.includes(name) && relation.columns.some(column => column.name === name && !column.generated) ? [index] : [])
    : [] };
}

/** 预先取右侧浮点类型的标准输出，SQL 审阅和写后核对使用同一文本表示。 */
export async function canonicalizePostgresSqliteFloats(connection: PostgresConnection, rows: CellValue[][], typeOids: string[], check: () => void) {
  for (const oid of ['700', '701']) {
    const positions = typeOids.flatMap((type, position) => type === oid ? [position] : []);
    if (!positions.length) continue;
    const keys = new Set<string>();
    for (const row of rows) for (const position of positions) {
      const value = row[position];
      if (typeof value === 'string') keys.add(value);
    }
    const values = [...keys], canonical = new Map<string, string>();
    for (let offset = 0; offset < values.length; offset += 512) {
      check();
      const batch = values.slice(offset, offset + 512), type = oid === '700' ? 'float4' : 'float8';
      const result = await connection.query(`SELECT value::pg_catalog.${type}::pg_catalog.text
        FROM pg_catalog.unnest($1::pg_catalog.text[]) WITH ORDINALITY AS input(value, position) ORDER BY position`,
      [batch], { rows: batch.length, bytes: 64 * 1024 });
      if (result.truncated || result.rows.length !== batch.length) throw Error('未确认 SQLite 来源浮点值在 PostgreSQL 的表示');
      result.rows.forEach((row, index) => {
        if (typeof row.c0 !== 'string') throw Error('PostgreSQL 浮点表示回包无效');
        canonical.set(batch[index], row.c0);
      });
    }
    for (const row of rows) for (const position of positions) {
      const value = row[position];
      if (typeof value === 'string' && canonical.has(value)) row[position] = canonical.get(value)!;
    }
  }
}
interface Snapshot extends TableDataSnapshot {
  sync?: Pick<PostgresSyncEvidence, 'relation' | 'partition'> & { versions: PostgresCompareVersion[] };
}
export interface PostgresCompareRead extends TableDataRead<Snapshot> {
  typeOids: string[];
  readKeys(scope: PostgresCompareKeyScope, keys: readonly string[]): Promise<Snapshot | undefined>;
}
const rowVersionSql = 'pg_catalog.json_build_array(ctid::text, xmin::text, tableoid::oid::text)::text';

/** 读、写及写后核对使用相同的无损输出设置，防止会话默认值制造冲突。 */
export async function configurePostgresCompare(connection: PostgresConnection, check: () => void) {
  for (const sql of [
    'SET LOCAL search_path = pg_catalog', "SET LOCAL TIME ZONE 'UTC'", "SET LOCAL DateStyle = 'ISO, YMD'",
    "SET LOCAL IntervalStyle = 'postgres'", 'SET LOCAL extra_float_digits = 3', "SET LOCAL lc_monetary = 'C'",
    'SET LOCAL row_security = off',
  ]) {
    await connection.query(sql, undefined, { rows: 0, bytes: 0 });
    check();
  }
}

export async function inPostgresCompareSnapshot<T>(connection: PostgresConnection, read: () => Promise<T>, check: () => void): Promise<T> {
  const budget = { rows: 0, bytes: 0 };
  await connection.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY', undefined, budget);
  check();
  await connection.query('SET LOCAL statement_timeout = 60000', undefined, budget);
  await configurePostgresCompare(connection, check);
  const result = await read();
  check();
  const ended = await connection.query('COMMIT', undefined, budget);
  if (ended.postgresCommand !== 'COMMIT') throw Error('PostgreSQL 未确认只读快照正常结束');
  check();
  return result;
}

/** 列名和表名取自真实目录。调用方保持原读事务，先读筛选结果，再按两侧命中键回读。 */
export async function readPostgresCompareTable(connection: PostgresConnection, endpoint: PostgresDataCompareEndpoint, filter: PostgresDataCompareInput['filter'], check: () => void,
  { capture, mapping, side, range }: { capture: boolean; mapping?: DataCompareMapping; side: CompareSide; range?: NetworkTransferCompareScope['targetRange'] }): Promise<PostgresCompareRead> {
  check();
  const target = capture && side === 'target';
  const relation = await readRelation(connection, endpoint.table, { partitionSync: target });
  check();
  if (!['r', 'p'].includes(relation.kind) || (!mapping && !relation.keys.length)) throw Error('两侧须选择有主键的 PostgreSQL 普通表或分区表');
  if (relation.kind === 'p') {
    const remote = await connection.query(`
      WITH RECURSIVE members(oid) AS (
        SELECT $1::oid UNION ALL
        SELECT i.inhrelid FROM pg_catalog.pg_inherits i JOIN members m ON i.inhparent = m.oid
      )
      SELECT EXISTS (SELECT 1 FROM members m JOIN pg_catalog.pg_class c USING (oid) WHERE c.relkind = 'f')
    `, [relation.oid], { rows: 1, bytes: 1024 });
    check();
    if (remote.rows[0]?.c0 !== 'f') throw Error('含外部表的分区无法保证 PostgreSQL 本地比较快照');
  }
  const fullColumns = relation.columns.map(({ name, type }) => ({ name, type })).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  const columns = mapping ? mappedColumns(fullColumns, mapping, side) : fullColumns;
  const keys = mapping ? mappedKeyNames(mapping, side) : relation.keys;
  const args: unknown[] = [limits.rows + 1];
  const selectedFilter = typeof range === 'object' ? range : filter && { column: compareFilterColumn(filter, side), text: filter.text };
  const condition = range === 'keys' ? 'FALSE' : postgresTableCondition(selectedFilter, name => {
    if (!fullColumns.some(column => column.name === name)) throw Error((side === 'source' ? '左侧' : '右侧') + '表缺少筛选列「' + name + '」');
    return postgresIdentifier(name);
  }, value => '$' + args.push(value));
  const canCapture = target && (mapping
    ? Object.values(relation.syncCapabilities).some(Boolean) && mapping.every(({ target, key }) => {
      const column = relation.columns.find(column => column.name === target);
      return column && relation.syncColumns.includes(target) && (!column.generated || (key && column.identityAlways));
    })
    : relation.syncCompatible);
  const partitioned = relation.kind === 'p' || relation.isPartition;
  const partition = canCapture && partitioned ? await readPostgresPartitionSyncScope(connection, relation) : undefined;
  const withVersion = canCapture && (!partitioned || !!partition);
  check();
  const table = (relation.kind === 'r' ? 'ONLY ' : '') + relation.sql;
  const snapshot = (raw: DataRow[], includeVersion: boolean): Snapshot => {
    const rows = raw.map(row => columns.map((_, index) => row['c' + index]));
    if (!includeVersion) return { keys, columns, rows };
    const versions = raw.map(row => {
      const [tid, version, tableOid] = JSON.parse(String(row['c' + columns.length]));
      if (typeof tid !== 'string' || !/^\(\d+,\d+\)$/.test(tid) || typeof version !== 'string' || !/^\d+$/.test(version) ||
          typeof tableOid !== 'string' || (partition ? !partition.leaves.has(tableOid) : tableOid !== relation.oid))
        throw Error('PostgreSQL 比较无法确认右侧原行版本');
      return { tid, version, tableOid };
    });
    return { keys, columns, rows, sync: { relation, versions, partition } };
  };
  const read = async (includeVersion: boolean): Promise<Snapshot | undefined> => {
    const result = await connection.query(
      'SELECT ' + columns.map(column => postgresIdentifier(column.name)).join(', ') +
      (includeVersion ? ', ' + rowVersionSql : '') + ' FROM ' + table + (condition ? ' WHERE ' + condition : '') + ' LIMIT $1',
      args, { rows: limits.rows, bytes: limits.bytes });
    check();
    if (result.truncated || result.rows.length > limits.rows) return;
    if (result.columns.length !== columns.length + Number(includeVersion) || columns.some((column, index) => result.columns[index].name !== column.name))
      throw Error('PostgreSQL 比较读取的字段与目录不一致');
    return snapshot(result.rows, includeVersion);
  };
  let filtered = await read(!condition && withVersion);
  // 行版本也占字节。映射或分区比较的写入证据超过预算时仍可读取只读结果。
  if (!filtered && !condition && withVersion && (mapping || partition)) filtered = await read(false);
  if (!filtered) throw Error('PostgreSQL 比较超过每侧 10,000 行或 8 MiB，请缩小筛选范围');
  const original = filtered;
  const typeOids = columns.map(column => relation.typeOids[relation.columns.findIndex(field => field.name === column.name)]);
  return { filtered, typeOids, async readKeys(scope, lookupKeys) {
    // 仅成功结束但超限的查询可降级。SQL 错误会使当前事务失效，交给上层收尾。
    const raw = await readPostgresCompareKeys(connection, { relation: table, columns, keys: lookupKeys,
      scope, rowVersionSql: withVersion ? rowVersionSql : undefined }, check);
    if (!raw) return;
    const complete = snapshot(raw, withVersion);
    const indexes = lookupKeys.map(name => columns.findIndex(column => column.name === name));
    const types = indexes.map(index => columns[index].type);
    const identify = (row: CellValue[]) => tableDataKey(indexes.map(index => row[index]), types);
    const found = new Set(complete.rows.map(identify));
    if (original.rows.some(row => !found.has(identify(row)))) return;
    return complete;
  } };
}

export function comparePostgresSnapshots(source: TableDataRead<Snapshot>, target: TableDataRead<Snapshot>, sharedSnapshot: boolean,
  capture?: (evidence: PostgresSyncEvidence) => void, mapping?: DataCompareMapping, filtered = false): PostgresDataCompareOutput {
  const matched = filtered ? matchedTablePositions(source, target, !!mapping) : undefined;
  const narrow = ({ rows, sync, ...table }: Snapshot, positions: number[]): Snapshot => ({
    ...table, rows: positions.map(index => rows[index]),
    ...(sync ? { sync: { ...sync, versions: positions.map(index => sync.versions[index]) } } : {}),
  });
  const [left, right] = matched && source.complete && target.complete
    ? [narrow(source.complete, matched.source), narrow(target.complete, matched.target)]
    : [source.filtered, target.filtered];
  const sync = right.sync, rows: PostgresSyncRow[] = [];
  const collect: Parameters<typeof compareTableData>[4] = capture && sync ? (after, before, position) => {
    rows.push({ before, after, version: position === undefined ? undefined : sync.versions[position] });
  } : undefined;
  const result = mapping ? compareMappedTableData(left, right, sharedSnapshot, 'PostgreSQL', mapping, collect)
    : compareTableData(left, right, sharedSnapshot, 'PostgreSQL', collect);
  if (filtered) result.filterScope = matched ? 'either-side' : 'independent';
  if (sync && rows.length) capture?.({ relation: sync.relation, partition: sync.partition, columns: right.columns.map(column => column.name),
    ...(mapping ? { mappedKeys: right.keys } : {}), rows });
  return result;
}
