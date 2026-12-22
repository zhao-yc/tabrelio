import { postgresDdlLiteral } from '../../shared/postgresCreateTable';
import { postgresIdentifier as quote, postgresRelationName } from '../../shared/postgresSql';
import { postgresSqliteTransferLimits as limits, type PostgresSqliteSource } from '../../shared/postgresSqliteTransfer';
import { postgresTableCondition } from '../../shared/postgresTableReadSql';
import type { DataRow } from '../../shared/contracts';
import { sqliteDataCompareLimits } from '../../shared/sqliteDataCompare';
import type { SqliteNetworkCompareProjection } from '../../shared/sqliteNetworkCompare';
import { sqliteNetworkStorageType, type SqliteNetworkIndex } from '../../shared/sqliteNetworkStructure';
import { readSqliteNetworkKeyScope, sqliteNetworkKeyPart } from '../sqliteNetworkCompareKeys';
import { postgresSqliteColumnDefault } from '../sqliteNetworkColumnDefaults';
import type { PostgresConnection } from './connection';
import { readRelation } from './tableWorkspace';
import { readPostgresStructureFacts } from './relationStructure';
import { collectSqliteComparisonValues, emptySqliteTransferRows, openSqliteTransferSnapshot, sqliteTransferProjection,
  type SqliteTransferDestination, type SqliteTransferReadMode,
  type SqliteTransferSnapshot } from '../sqliteTransferSnapshot';

const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
// 连接按返回行扣减传入预算，每次查询必须取得自己的预算。
const budget = () => ({ rows: 1, bytes: 4096 });

/** 数值和字节从真实 PostgreSQL 类型导出。任意精度 NUMERIC 使用精确文字进入 SQLite TEXT。 */
function sourceColumn(name: string, oid: string) {
  const column = quote(name);
  if (oid === '17') return { sql: `pg_catalog.encode(${column}, 'hex')`, kind: 'blob-hex' as const, convert: (hex: string) => hex };
  if (oid === '700' || oid === '701') return {
    sql: `pg_catalog.encode(pg_catalog.float8send(${column}::pg_catalog.float8), 'hex')`, kind: 'real' as const,
    convert(hex: string) {
      const value = Buffer.from(hex, 'hex').readDoubleBE();
      return Object.is(value, -0) ? '-0' : String(value);
    },
  };
  const kind = ['20', '21', '23'].includes(oid) ? 'integer' : oid === '16' ? 'boolean' : 'text';
  const text = oid === '1042' ? `pg_catalog.convert_from(pg_catalog.bpcharsend(${column}), pg_catalog.getdatabaseencoding())`
    : `${column}::pg_catalog.text`;
  const content = `pg_catalog.convert_to(${text}, 'UTF8')`;
  return { sql: `pg_catalog.encode(${content}, 'hex')`, kind, convert: (hex: string) => decoder.decode(Buffer.from(hex, 'hex')) } as const;
}

/** 含专有属性或支撑外键的索引保持可比较，标记为需要保留的目标定义。 */
export async function readPostgresFullColumnIndexFacts(connection: PostgresConnection, oid: string) {
  const plain = await connection.query(`SELECT x.indexrelid, CASE WHEN x.indisclustered OR i.reltablespace <> 0 OR i.reloptions IS NOT NULL
    OR pg_catalog.obj_description(i.oid, 'pg_class') IS NOT NULL OR EXISTS (
      SELECT 1 FROM pg_catalog.pg_constraint c WHERE c.contype = 'f' AND c.conindid = i.oid
    ) THEN 'protected' ELSE 'replaceable' END
    FROM pg_catalog.pg_index x JOIN pg_catalog.pg_class i ON i.oid = x.indexrelid
    JOIN pg_catalog.pg_am m ON m.oid = i.relam AND m.amname = 'btree'
    WHERE x.indrelid = $1::pg_catalog.oid AND x.indislive AND x.indisvalid AND x.indisready
      AND NOT x.indisprimary AND NOT x.indisexclusion AND NOT x.indisreplident AND x.indpred IS NULL AND x.indexprs IS NULL AND x.indnatts = x.indnkeyatts
      AND NOT COALESCE((pg_catalog.to_jsonb(x)->>'indnullsnotdistinct')::boolean, false)
      AND NOT EXISTS (SELECT 1 FROM pg_catalog.unnest(x.indkey) WITH ORDINALITY AS k(attnum, pos)
        LEFT JOIN pg_catalog.pg_attribute a ON a.attrelid = x.indrelid AND a.attnum = k.attnum AND NOT a.attisdropped
        LEFT JOIN pg_catalog.pg_opclass o ON o.oid = x.indclass[(k.pos - 1)::int]
        LEFT JOIN pg_catalog.pg_namespace n ON n.oid = o.opcnamespace
        WHERE a.attnum IS NULL OR n.nspname IS DISTINCT FROM 'pg_catalog' OR o.opcdefault IS DISTINCT FROM true
          OR a.attcollation IS DISTINCT FROM x.indcollation[(k.pos - 1)::int]
          OR x.indoption[(k.pos - 1)::int] NOT IN (0, 3))
    ORDER BY x.indexrelid`, [oid], { rows: 512, bytes: 64 * 1024 });
  if (plain.truncated || plain.rows.some(row => !/^\d+$/.test(String(row.c0)) ||
    (row.c1 !== 'protected' && row.c1 !== 'replaceable'))) throw Error('PostgreSQL 索引目录超限或回包不完整');
  return new Map(plain.rows.map(row => [String(row.c0), row.c1 === 'replaceable']));
}

/** 通过 pg_index 核对全列键、默认排序和空值唯一性语义。原始 DDL 仅供审阅。 */
async function readPostgresSqliteIndexes(connection: PostgresConnection, table: string, check: () => void): Promise<SqliteTransferSnapshot> {
  const { output, oid, indexIds } = await readPostgresStructureFacts(connection, table);
  if (output.kind !== 'r' && output.kind !== 'p') throw Error('请选择 PostgreSQL 普通表或分区表');
  check();
  const supported = await readPostgresFullColumnIndexFacts(connection, oid);
  const indexes: SqliteNetworkIndex[] = output.indexes.filter(index => !index.primary).map(index => ({
    name: index.name, unique: index.unique, method: index.method, definition: index.definition,
    plain: index.method === 'btree' && !index.constraint && !index.nullsNotDistinct && supported.has(indexIds.get(index.name)!) &&
      !!index.parts?.length && index.parts.every(part => part.key && !!part.column && part.nullsFirst === part.descending),
    ...(supported.get(indexIds.get(index.name)!) === false ? { replacementProtected: true as const } : {}),
    parts: (index.parts ?? []).filter(part => part.key).map(part => ({ name: part.column ?? null, order: part.descending ? 'desc' : 'asc' })),
  }));
  await connection.query('ROLLBACK', undefined, budget());
  check();
  return { ...emptySqliteTransferRows, sourceColumns: output.columns.map(column => column.name), kinds: [], indexes,
    primaryIndexNames: output.indexes.filter(index => index.primary).map(index => index.name),
    ...(output.kind === 'r' && output.editStamp ? { indexEditStamp: output.editStamp } : {}),
    schema: JSON.stringify([connection.serverIdentity, oid, [...indexIds], output.columns, indexes]) };
}

/** 开启单一只读快照，先核验普通表和分区树，再按背压流式写入 Main 的私有临时文件。 */
export async function readPostgresSqliteSnapshot(connection: PostgresConnection, source: PostgresSqliteSource,
  check: () => void, destination?: SqliteTransferDestination, mode?: SqliteTransferReadMode, comparison?: SqliteNetworkCompareProjection): Promise<SqliteTransferSnapshot> {
  let writer: Awaited<ReturnType<typeof openSqliteTransferSnapshot>> | undefined;
  try {
    check();
    await connection.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY', undefined, budget());
    // 固定目录反编译使用的会话参数，让字节和浮点常量可以按单一格式核对。
    if (mode === 'structure') for (const setting of ['search_path = pg_catalog', 'standard_conforming_strings = on',
      "bytea_output = 'hex'", 'extra_float_digits = 3']) await connection.query('SET LOCAL ' + setting, undefined, budget());
    const { schema, name } = postgresRelationName(source.table);
    await connection.query(`LOCK TABLE ${quote(schema)}.${quote(name)} IN ACCESS SHARE MODE`, undefined, budget());
    if (mode === 'indexes') {
      await connection.query('SET LOCAL search_path = pg_catalog', undefined, budget());
      await connection.query('SET LOCAL standard_conforming_strings = on', undefined, budget());
      return await readPostgresSqliteIndexes(connection, source.table, check);
    }
    const relation = await readRelation(connection, source.table, { readDefaults: mode === 'structure' });
    if (!['r', 'p'].includes(relation.kind) || !relation.canReadSystemColumns) throw Error('来源须为可读取全部列的 PostgreSQL 本地表');
    let partitions: unknown;
    if (relation.kind === 'p') {
      const tree = await connection.query(`SELECT c.oid, c.relkind, p.parentrelid
        FROM pg_catalog.pg_partition_tree($1::pg_catalog.oid::pg_catalog.regclass) p
        JOIN pg_catalog.pg_class c ON c.oid = p.relid ORDER BY c.oid`, [relation.oid], { rows: 1024, bytes: 128 * 1024 });
      if (tree.truncated || !tree.rows.length || tree.rows.some(row => row.c1 !== 'r' && row.c1 !== 'p'))
        throw Error('PostgreSQL 来源含外部分区或超过分区目录上限');
      partitions = tree.rows;
    }
    const columns = sqliteTransferProjection(relation.columns.map(({ name }, index) => ({ name, oid: relation.typeOids[index] })), comparison?.columns);
    const names = columns.map(column => column.name);
    const fields = columns.map(column => sourceColumn(column.name, column.oid));
    const definition = { sourceColumns: names, kinds: fields.map(field => field.kind),
      schema: JSON.stringify([connection.serverIdentity, relation.fingerprint, partitions]) };
    if (mode === 'structure') {
      const defaults = relation.defaultExpressions;
      if (!defaults || defaults.length !== relation.columns.length) throw Error('网络库字段默认值目录不完整');
      await connection.query('ROLLBACK', undefined, budget());
      check();
      return { ...emptySqliteTransferRows, ...definition, structure: relation.columns.map((column, index) => {
        const sqliteDefault = postgresSqliteColumnDefault(defaults[index], relation.typeOids[index], column.type);
        const primaryOrder = relation.keys.indexOf(column.name) + 1;
        const canAlter = !column.generated && !column.sequenceDefault && !primaryOrder;
        const canAdd = canAlter && !!sqliteDefault && (column.nullable || !['none', 'null'].includes(sqliteDefault.kind));
        return { name: column.name, declaredType: column.type, nullable: column.nullable, generated: column.generated,
          hasDefault: column.defaultValue, primaryOrder, sqliteType: sqliteNetworkStorageType[definition.kinds[index]],
          canAlter, canAdd, ...(canAlter && sqliteDefault ? { sqliteDefault } : {}) };
      }) };
    }
    // 筛选按原表的完整目录解析，允许使用未参与比较的列。
    const namesSet = new Set(relation.columns.map(column => column.name));
    const where = postgresTableCondition(comparison?.filter ?? source.filter, name => {
      if (!namesSet.has(name)) throw Error('PostgreSQL 来源筛选列已不存在');
      return quote(name);
    }, postgresDdlLiteral);
    const range = where ? ' WHERE ' + where : undefined;
    const width = fields.map(field => `COALESCE(pg_catalog.octet_length(${field.sql}), 0)::bigint + 2`).join(' + ');
    const base = ' FROM ' + (relation.kind === 'r' ? 'ONLY ' : '') + relation.sql;
    const read = async (conditions: string | undefined, readBudget: { rows: number; bytes: number },
      accept: (row: DataRow) => void | Promise<void>) => {
      const from = base + (conditions ?? '');
      const sized = await connection.query(`SELECT count(*), COALESCE(sum(width), 0), COALESCE(max(width), 0)
        FROM (SELECT ${width} AS width ${from} LIMIT ${readBudget.rows + 1}) AS input`, undefined, budget());
      const expected = Number(sized.rows[0]?.c0), wireBytes = Number(sized.rows[0]?.c1), largest = Number(sized.rows[0]?.c2);
      if (sized.truncated || sized.rows.length !== 1 || ![expected, wireBytes, largest].every(value => Number.isSafeInteger(value) && value >= 0))
        throw Error('PostgreSQL 来源行数及大小的读取回执不完整');
      if (!expected && mode !== 'data') throw Error('PostgreSQL 来源没有命中所选条件的记录');
      if (comparison && (expected > readBudget.rows || wireBytes > readBudget.bytes * 2))
        throw Error('数据核对每侧最多读取 10,000 行及 8 MiB');
      if (expected > limits.rows || largest > limits.wireRowBytes || wireBytes > limits.bytes * 2)
        throw Error('PostgreSQL 来源超过 10 万行或本次传输的单行或字节预算');
      let records = 0, pending = '';
      const select = 'SELECT ' + fields.map(field => field.sql).join(', ') + from + ' ORDER BY tableoid, ctid';
      const copied = await connection.copyOut(`COPY (${select}) TO STDOUT WITH (FORMAT text, ENCODING 'UTF8', NULL '-')`, async chunk => {
        check();
        const data = pending + chunk.toString('latin1');
        let position = 0;
        for (let end = data.indexOf('\n'); end !== -1; end = data.indexOf('\n', position)) {
          if (end - position > limits.wireRowBytes || records >= expected) throw Error('PostgreSQL 来源超出已核对的行界限');
          const cells = data.slice(position, end).split('\t');
          position = end + 1;
          if (cells.length !== fields.length) throw Error('PostgreSQL 来源字段数已变化');
          const row: DataRow = Object.fromEntries(names.map((name, index) => {
            const cell = cells[index];
            if (cell === '-') return [name, null];
            if (cell.length % 2 || !/^[0-9a-f]*$/.test(cell)) throw Error('PostgreSQL 来源返回未经核对的字段编码');
            return [name, fields[index].convert(cell)];
          }));
          await accept(row);
          records++;
        }
        pending = data.slice(position);
        if (pending.length > limits.wireRowBytes) throw Error('PostgreSQL COPY 单行超过预算');
      });
      if (pending || copied !== expected || records !== expected) throw Error('PostgreSQL 来源读取回执不完整');
      return { rows: records, bytes: Math.ceil(wireBytes / 2) };
    };
    if (comparison?.lookup) {
      const parts = comparison.lookup.columns.map(name => {
        const index = names.indexOf(name), field = fields[index];
        const expression = field.kind === 'integer' || field.kind === 'boolean' ? quote(name) : field.sql + ' COLLATE pg_catalog."C"';
        return sqliteNetworkKeyPart(field.kind, expression, 'postgresql');
      });
      const values = await readSqliteNetworkKeyScope(comparison.lookup, definition, parts, range, read, check);
      await connection.query('ROLLBACK', undefined, budget());
      check();
      return { ...emptySqliteTransferRows, ...definition, records: values.length, comparisonValues: values, comparisonKeyScopeVerified: true };
    }
    const snapshot = writer = await openSqliteTransferSnapshot(check, destination,
      comparison ? collectSqliteComparisonValues(names, definition.kinds) : undefined);
    await read(range, comparison ? sqliteDataCompareLimits : limits, snapshot.append);
    const result = await snapshot.finish();
    check();
    await connection.query('ROLLBACK', undefined, budget());
    check();
    return { ...result, ...definition };
  } finally {
    await writer?.close();
    if (connection.state().transactionOpen) await connection.query('ROLLBACK', undefined, budget());
  }
}
