import type { SqliteValue } from '../engine/sqlite/protocol';
import type { CellValue } from './contracts';
import { postgresDataCompareZh } from './postgresDataCompare';
import { sqliteDataCompareZh } from './sqliteDataCompare';

export const dataCompareKeySearchLimit = 4096;

/** 用完整显示值匹配联合键，避免截断长键或改变大整数、字节的精度。 */
export function createDataCompareKeyMatcher<Value>(search: string, display: (value: Value) => string) {
  const text = search.trim().toLowerCase();
  return (key: readonly Value[]): boolean => !text || key.map(display).join(' / ').toLowerCase().includes(text);
}

/** 不混淆空值、缺行、文本和原生数值。二进制显示为原始 Base64。 */
export function displaySqliteCompareValue(value: SqliteValue | undefined): string {
  if (value === undefined) return sqliteDataCompareZh.absent;
  if (value === null) return 'NULL';
  if (typeof value === 'string') return 'TEXT ' + JSON.stringify(value);
  if (value.type === 'binary') return 'BLOB Base64 ' + value.base64;
  return (value.type === 'integer' ? 'INTEGER ' : 'REAL ') + value.value;
}

export function sqliteCompareKeyLabel(key: SqliteValue[]): string {
  const value = key.map(displaySqliteCompareValue).join(' / ');
  return value.length <= 200 ? value : value.slice(0, 200) + '…';
}

export function displayServerCompareValue(value: CellValue | undefined, dialect: 'postgres' | 'mysql'): string {
  if (value === undefined) return postgresDataCompareZh.absent;
  if (value === null) return 'NULL';
  return typeof value === 'object' ? (dialect === 'postgres' ? 'BYTEA Base64 ' : '字节 Base64 ') + value.base64 : JSON.stringify(value);
}
