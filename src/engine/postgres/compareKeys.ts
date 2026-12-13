import type { CellValue, DataRow } from '../../shared/contracts';
import { postgresDataCompareLimits as limits } from '../../shared/postgresDataCompare';
import { postgresIdentifier } from '../../shared/postgresSql';
import { tableDataKey, type TableDataSnapshot } from '../tableDataDifferences';
import type { PostgresConnection } from './connection';

type KeyColumn = TableDataSnapshot['columns'][number] & { index: number };
export type PostgresCompareKeyScope = ReadonlyMap<string, CellValue[]>;

function keyColumns(columns: TableDataSnapshot['columns'], keys: readonly string[]): KeyColumn[] {
  return keys.map(name => {
    const index = columns.findIndex(column => column.name === name);
    if (index < 0) throw Error('PostgreSQL 比较键不在已核验的投影中');
    return { ...columns[index], index };
  });
}

export function postgresCompareKeyScope(left: TableDataSnapshot, right: TableDataSnapshot, mapped: boolean) {
  const rightKeys = mapped ? right.keys : left.keys;
  if (left.keys.length !== right.keys.length || rightKeys.some(name => !right.keys.includes(name))) return;
  const a = keyColumns(left.columns, left.keys), b = keyColumns(right.columns, rightKeys);
  if (a.some((column, index) => column.type !== b[index].type)) return;
  const types = a.map(column => column.type);
  const values = new Map<string, CellValue[]>();
  for (const [snapshot, columns] of [[left, a], [right, b]] as const) {
    const seen = new Set<string>();
    for (const row of snapshot.rows) {
      const key = columns.map(column => row[column.index]);
      if (key.some(value => value == null)) throw Error('PostgreSQL 比较发现空主键');
      const id = tableDataKey(key, types);
      if (seen.has(id)) throw Error('PostgreSQL 比较发现重复的主键表示');
      seen.add(id);
      values.set(id, key);
    }
  }
  return { values, rightKeys };
}

/** 常用索引类型沿用原生等值查询。其它文本协议类型用原输出函数，以免 CAST 改写原值。 */
function keyCondition(column: KeyColumn, value: CellValue, parameters: unknown[], utf8: boolean) {
  const field = postgresIdentifier(column.name);
  if (value && typeof value === 'object')
    return field + ' = $' + parameters.push(Buffer.from(value.base64, 'base64'));
  const output = "pg_catalog.format('%s', " + field + ')';
  // 另一侧的键可能含有本库编码无法表示的字符。以字节绑定，避免在匹配前转换参数时出错。
  if (!utf8 && typeof value === 'string' && /[^\x00-\x7f]/u.test(value))
    return field + " IS NOT NULL AND pg_catalog.convert_to(" + output + ", 'UTF8') = $" + parameters.push(Buffer.from(value, 'utf8'));
  const parameter = '$' + parameters.push(value);
  if (/^(?:smallint|integer|bigint|real|double precision|boolean|uuid|text)$|^(?:numeric|decimal|character(?: varying)?)(?:\(|$)/i.test(column.type))
    return field + ' = ' + parameter;
  return field + ' IS NOT NULL AND ' + output + ' COLLATE pg_catalog."C" = ' + parameter;
}

/** 调用方持有原快照或写事务表锁。所有分批回读共享读取预算，SQL 命中再用客户端的精确键核对。 */
export async function readPostgresCompareKeys(connection: PostgresConnection, {
  relation, columns, keys, scope, rowVersionSql,
}: {
  relation: string;
  columns: TableDataSnapshot['columns'];
  keys: readonly string[];
  scope: PostgresCompareKeyScope;
  rowVersionSql?: string;
}, check: () => void = () => {}) {
  const fields = keyColumns(columns, keys), types = fields.map(column => column.type);
  if (!fields.length) throw Error('PostgreSQL 同键回读需要至少一个匹配键');
  const projection = columns.map(column => postgresIdentifier(column.name)).join(', ') + (rowVersionSql ? ', ' + rowVersionSql : '');
  const budget = { rows: limits.rows, bytes: limits.bytes };
  const select = 'SELECT ' + projection + ' FROM ' + relation;
  const rows: DataRow[] = [];
  const collect = async (where: string, parameters: unknown[], batch: PostgresCompareKeyScope) => {
    check();
    const result = await connection.query(select + where + ' LIMIT $1', parameters, budget);
    check();
    if (result.truncated) return false;
    if (result.columns.length !== columns.length + Number(!!rowVersionSql) || columns.some((column, index) => result.columns[index].name !== column.name))
      throw Error('PostgreSQL 同键回读的字段与目录不一致');
    for (const row of result.rows) {
      if (batch.has(tableDataKey(fields.map(column => row['c' + column.index]), types))) rows.push(row);
    }
    return true;
  };
  // SQL_ASCII 可能含有任意原始字节，保留原来的有界扫描和客户端解码语义。
  if (scope.size && connection.serverEncoding === 'SQL_ASCII')
    return await collect('', [budget.rows + 1], scope) ? rows : undefined;
  const batches = [...scope], batchSize = Math.min(128, Math.floor(1024 / fields.length));
  const utf8 = connection.serverEncoding === 'UTF8';
  for (let offset = 0; offset < batches.length; offset += batchSize) {
    const batch = new Map(batches.slice(offset, offset + batchSize));
    const parameters: unknown[] = [budget.rows + 1];
    const where = [...batch.values()].map(key =>
      '(' + fields.map((column, index) => keyCondition(column, key[index], parameters, utf8)).join(' AND ') + ')').join(' OR ');
    if (!(await collect(' WHERE ' + where, parameters, batch))) return;
  }
  return rows;
}
