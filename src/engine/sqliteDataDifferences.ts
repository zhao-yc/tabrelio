import type { SqliteDataCompareRow } from '../shared/sqliteDataCompare';
import { sqliteDataCompareLimits as limits } from '../shared/sqliteDataCompare';
import type { SqliteNetworkCompareKey } from '../shared/sqliteNetworkCompare';
import type { SqliteValue } from '../shared/sqliteInsertLiteral';

export type IndexedSqliteRows = ReadonlyMap<string, { key: SqliteNetworkCompareKey; values: SqliteValue[] }>;

/** 主键和值按原生存储类型比较。文本、二进制和64位整数不经隐式数值转换。 */
function sameValue(left: SqliteValue, right: SqliteValue): boolean {
  if (left === null || right === null || typeof left !== 'object' || typeof right !== 'object') return left === right;
  if (left.type === 'binary') return right.type === 'binary' && left.base64 === right.base64;
  return right.type !== 'binary' && left.type === right.type && left.value === right.value;
}

export function compareTypedRows(a: IndexedSqliteRows, b: IndexedSqliteRows, onDifference?: (row: SqliteDataCompareRow, before?: SqliteValue[], after?: SqliteValue[]) => void) {
  const differences: SqliteDataCompareRow[] = [], counts = { 'source-only': 0, 'target-only': 0, different: 0 };
  let equal = 0, bytes = 0;
  function add(row: SqliteDataCompareRow, before?: SqliteValue[], after?: SqliteValue[]) {
    bytes += Buffer.byteLength(JSON.stringify(row));
    if (bytes > limits.bytes) throw Error('SQLite 比较差异超过 8 MiB，请缩小筛选范围');
    differences.push(row); counts[row.kind]++;
    onDifference?.(row, before, after);
  }
  for (const id of [...new Set([...a.keys(), ...b.keys()])].sort()) {
    const before = a.get(id), after = b.get(id);
    if (!before && after) add({ kind: 'target-only', key: after.key, cells: after.values.map((target, column) => ({ column, target })) }, undefined, after.values);
    else if (before && !after) add({ kind: 'source-only', key: before.key, cells: before.values.map((source, column) => ({ column, source })) }, before.values);
    else if (before && after) {
      const cells = before.values.flatMap((source, column) => sameValue(source, after.values[column]) ? [] : [{ column, source, target: after.values[column] }]);
      if (cells.length) add({ kind: 'different', key: before.key, cells }, before.values, after.values);
      else equal++;
    }
  }
  return { sourceRows: a.size, targetRows: b.size, equal, counts, differences };
}
