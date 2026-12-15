import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { open, type FileHandle } from 'node:fs/promises';
import { postgresDdlLiteral } from '../../shared/postgresCreateTable';
import { postgresIdentifier as quote, postgresRelationName } from '../../shared/postgresSql';
import { postgresSqliteTransferLimits as limits, type PostgresSqliteSource,
  type PostgresSqliteTransferKind } from '../../shared/postgresSqliteTransfer';
import { postgresTableCondition } from '../../shared/postgresTableReadSql';
import { sqliteTableImportLimits as importLimits } from '../../shared/sqliteTableImport';
import type { DataRow } from '../../shared/contracts';
import type { PostgresConnection } from './connection';
import { readRelation } from './tableWorkspace';

export interface PostgresSqliteDestination { path: string; device: string; inode: string; }
export interface PostgresSqliteSnapshot {
  sourceColumns: string[]; kinds: PostgresSqliteTransferKind[]; schema: string; source: { bytes: number; sha256: string };
  records: number; sample: DataRow[]; sampleOmitted: boolean;
}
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

/** 开启单一只读快照，先核验普通表和分区树，再按背压流式写入 Main 的私有临时文件。 */
export async function readPostgresSqliteSnapshot(connection: PostgresConnection, source: PostgresSqliteSource,
  check: () => void, destination?: PostgresSqliteDestination): Promise<PostgresSqliteSnapshot> {
  let file: FileHandle | undefined;
  try {
    check();
    await connection.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY', undefined, budget());
    const { schema, name } = postgresRelationName(source.table);
    await connection.query(`LOCK TABLE ${quote(schema)}.${quote(name)} IN ACCESS SHARE MODE`, undefined, budget());
    const relation = await readRelation(connection, source.table);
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
    const names = relation.columns.map(column => column.name);
    const fields = relation.columns.map((column, index) => sourceColumn(column.name, relation.typeOids[index]));
    const namesSet = new Set(names);
    const where = postgresTableCondition(source.filter, name => {
      if (!namesSet.has(name)) throw Error('PostgreSQL 来源筛选列已不存在');
      return quote(name);
    }, postgresDdlLiteral);
    const from = ' FROM ' + (relation.kind === 'r' ? 'ONLY ' : '') + relation.sql + (where ? ' WHERE ' + where : '');
    const width = fields.map(field => `COALESCE(pg_catalog.octet_length(${field.sql}), 0)::bigint + 2`).join(' + ');
    const sized = await connection.query(`SELECT count(*), COALESCE(sum(width), 0), COALESCE(max(width), 0)
      FROM (SELECT ${width} AS width ${from} LIMIT ${limits.rows + 1}) AS input`, undefined, budget());
    const expected = Number(sized.rows[0]?.c0), wireBytes = Number(sized.rows[0]?.c1), largest = Number(sized.rows[0]?.c2);
    if (sized.truncated || sized.rows.length !== 1 || ![expected, wireBytes, largest].every(value => Number.isSafeInteger(value) && value >= 0))
      throw Error('PostgreSQL 来源行数及大小的读取回执不完整');
    if (!expected) throw Error('PostgreSQL 来源没有命中所选条件的记录');
    if (expected > limits.rows || largest > limits.wireRowBytes || wireBytes > limits.bytes * 2)
      throw Error('PostgreSQL 来源超过 10 万行或本次传输的单行或字节预算');
    if (destination) {
      file = await open(destination.path, constants.O_WRONLY | (process.platform === 'win32' ? 0 : constants.O_NOFOLLOW ?? 0));
      const object = await file.stat({ bigint: true });
      if (!object.isFile() || object.size !== 0n || String(object.dev) !== destination.device || String(object.ino) !== destination.inode)
        throw Error('PostgreSQL 转移暂存文件身份已变化');
    }
    const hash = createHash('sha256'), sample: DataRow[] = [];
    let records = 0, bytes = 0, sampleBytes = 0, sampleTruncated = false, pending = '';
    async function push(chunk: Buffer) {
      check();
      bytes += chunk.length;
      if (bytes > limits.bytes) throw Error('PostgreSQL 来源超过 256 MiB 编码预算');
      hash.update(chunk);
      if (file) for (let offset = 0; offset < chunk.length;) {
        const { bytesWritten } = await file.write(chunk, offset, chunk.length - offset);
        if (!bytesWritten) throw Error('PostgreSQL 暂存写入不完整');
        offset += bytesWritten;
      }
    }
    await push(Buffer.from('['));
    const select = 'SELECT ' + fields.map(field => field.sql).join(', ') + from + ' ORDER BY tableoid, ctid';
    const copied = await connection.copyOut(`COPY (${select}) TO STDOUT WITH (FORMAT text, ENCODING 'UTF8', NULL '-')`, async chunk => {
      check();
      const data = pending + chunk.toString('latin1');
      let position = 0;
      const encoded: string[] = [];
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
        const json = JSON.stringify(row);
        if (sample.length < importLimits.sampleRows && sampleBytes + Buffer.byteLength(json) < importLimits.sampleBytes / 2) {
          sampleTruncated ||= Object.values(row).some(value => typeof value === 'string' && value.length > 120);
          const limited = Object.fromEntries(Object.entries(row).map(([key, value]) => [key, typeof value === 'string' ? value.slice(0, 120).replace(/[\uD800-\uDBFF]$/, '') : null]));
          sampleBytes += Buffer.byteLength(JSON.stringify(limited)) + 1;
          sample.push(limited);
        }
        encoded.push((records++ ? ',' : '') + json);
      }
      pending = data.slice(position);
      if (pending.length > limits.wireRowBytes) throw Error('PostgreSQL COPY 单行超过预算');
      if (encoded.length) await push(Buffer.from(encoded.join('')));
    });
    if (pending || copied !== expected || records !== expected) throw Error('PostgreSQL 来源读取回执不完整');
    await push(Buffer.from(']'));
    await file?.close(); file = undefined;
    check();
    await connection.query('ROLLBACK', undefined, budget());
    check();
    return { sourceColumns: names, kinds: fields.map(field => field.kind), records, sample, sampleOmitted: sampleTruncated || records > sample.length,
      source: { bytes, sha256: hash.digest('hex') }, schema: JSON.stringify([connection.serverIdentity, relation.fingerprint, partitions]) };
  } finally {
    await file?.close();
    if (connection.state().transactionOpen) await connection.query('ROLLBACK', undefined, budget());
  }
}
