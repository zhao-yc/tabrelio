import type { ColumnTypePatch } from './tableColumnPatches';
import type { PostgresColumnType } from './postgresCreateTable';

export type SqliteNetworkStorage = 'integer' | 'real' | 'text' | 'blob';
export const postgresStorageTypes = {
  integer: 'bigint', real: 'double precision', text: 'text', blob: 'bytea',
} as const satisfies Record<SqliteNetworkStorage, PostgresColumnType['type']>;
export const mysqlStorageTypes = {
  integer: { kind: 'integer', type: 'BIGINT', unsigned: false }, real: { kind: 'float', type: 'DOUBLE', unsigned: false },
  text: { kind: 'large', type: 'LONGTEXT' }, blob: { kind: 'large', type: 'LONGBLOB' },
} as const satisfies Record<SqliteNetworkStorage, ColumnTypePatch>;

/** 补列和扩容使用同一目标。只接纳同族且能容纳全部旧值的普通类型，保留无符号、定长及特殊精度声明。 */
export function sqliteNetworkWidening(type: string, family: 'mysql' | 'postgresql'): SqliteNetworkStorage | undefined {
  const current = type.trim().toLowerCase();
  if (family === 'postgresql') {
    if (current === 'smallint' || current === 'integer') return 'integer';
    if (current === 'real') return 'real';
    if (/^character varying\(\d+\)$/.test(current)) return 'text';
    return;
  }
  if (/^(?:tinyint|smallint|mediumint|int|integer)(?:\(\d+\))?$/.test(current) && current !== 'tinyint(1)') return 'integer';
  if (current === 'float') return 'real';
  if (/^(?:varchar\(\d+\)|(?:tiny|medium)?text)$/.test(current)) return 'text';
  if (/^(?:varbinary\(\d+\)|(?:tiny|medium)?blob)$/.test(current)) return 'blob';
}
