import { postgresStagedColumnName, postgresStagedTableLimits, type PostgresStagedTableInput, type PostgresStagedTableType } from '../shared/postgresStagedTable';
import type { SqliteValue } from '../shared/sqliteInsertLiteral';
import { postgresTableCopyZh as text } from './locales/postgresTableCopy.zh-CN';
import type { PostgresRecordTransfer } from './postgresRecordTransfer';
import { queryToSqliteParameters, sqliteTransferEngine } from './sqliteRecordTransfer';

// PostgreSQL 表目录包含精度和标度，查询结果与 MySQL 协议通常只提供基础类型名。
const numericSource = /^(?:(?:numeric|decimal)(?:\(\d+,\s*-?\d+\))?|newdecimal|tiny|short|int24|long|longlong)$/i;
const numericValue = /^(?:[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?|[+-]?Infinity|NaN)$/i;

function columnType(values: SqliteValue[], networkType?: string): PostgresStagedTableType {
  const types = new Set(values.flatMap(value => value === null ? [] : [typeof value === 'string' ? 'text' : value.type]));
  if (types.size > 1 || values.some(value => typeof value === 'string' && value.includes('\0'))) return 'json';
  if (types.has('integer')) return 'bigint';
  if (types.has('binary')) return 'bytea';
  if (types.has('real')) return 'double precision';
  if (networkType && numericSource.test(networkType) &&
    values.every(value => value === null || typeof value === 'string' && numericValue.test(value))) return 'numeric';
  return 'text';
}

/** SQLite 混合存储类用带类型的 JSON。保留 SQL NULL、二进制、负零和无法直接写入 PostgreSQL 文本的 NUL。 */
export function preparePostgresStagedTable(snapshot: PostgresRecordTransfer): Pick<PostgresStagedTableInput, 'columns' | 'rows'> {
  if (snapshot.columns.length > postgresStagedTableLimits.columns) throw Error(text.stagedColumnLimit(postgresStagedTableLimits.columns));
  const values = queryToSqliteParameters(snapshot), network = sqliteTransferEngine(snapshot) !== 'SQLite';
  const used = new Set<string>();
  const columns = snapshot.columns.map((column, index) => {
    const fallback = `字段_${index + 1}`;
    const base = postgresStagedColumnName.safeParse(column.name).success ? column.name : fallback;
    let name = base, suffix = 1;
    while (used.has(name)) {
      ++suffix;
      const candidate = `${base}_${suffix}`;
      name = postgresStagedColumnName.safeParse(candidate).success ? candidate : `${fallback}_${suffix}`;
    }
    used.add(name);
    return { name, type: columnType(values.map(row => row[index]), network ? column.type : undefined) };
  });
  const rows = values.map(row => row.map((value, index) => {
    if (value === null) return null;
    if (columns[index].type === 'json') return JSON.stringify(typeof value === 'string' ? { type: 'text', value } : value);
    if (typeof value === 'string') return value;
    return value.type === 'binary' ? value.base64 : value.value;
  }));
  return { columns, rows };
}
