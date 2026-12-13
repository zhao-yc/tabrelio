import type { DataCompareMapping } from '../shared/dataCompareMapping';
import type { CellValue } from '../shared/contracts';
import { postgresDataCompareLimits as limits, type PostgresDataCompareOutput } from '../shared/postgresDataCompare';

export interface TableDataSnapshot {
  keys: string[];
  columns: PostgresDataCompareOutput['columns'];
  rows: CellValue[][];
}

export interface TableDataRead<T extends TableDataSnapshot> {
  filtered: T;
  complete?: T;
}

const valueEqual = (a: CellValue, b: CellValue) => a === b || (
  a !== null && b !== null && typeof a === 'object' && typeof b === 'object' && a.base64 === b.base64
);

/** 数值主键消除无意义的小数尾零用于匹配。字段对照仍保留各侧原始精度和显示形式。 */
function keyValue(value: CellValue, type: string): CellValue {
  if (typeof value !== 'string') return value;
  if (/^(?:numeric|decimal)(?:\(|$)/i.test(type) && value.includes('.')) return value.replace(/0+$/, '').replace(/\.$/, '');
  if ((type === 'real' || type === 'double precision') && value === '-0') return '0';
  return value;
}

/** 写入事务内的键复核与比较必须使用同一种规范化表示。 */
export function tableDataKey(values: CellValue[], types: string[]): string {
  return JSON.stringify(values.map((value, index) => keyValue(value, types[index])));
}

export type TableCompareKeyScope = ReadonlyMap<string, CellValue[]>;

/** 汇集两侧命中的键并按同一列序对齐。重复键检查限定在各侧，不能把跨侧匹配误判为重复。 */
export function tableCompareKeyScope(left: TableDataSnapshot, right: TableDataSnapshot, mapped: boolean, dialect: string) {
  const rightKeys = mapped ? right.keys : left.keys;
  if (left.keys.length !== right.keys.length || rightKeys.some(name => !right.keys.includes(name))) return;
  const indexes = (snapshot: TableDataSnapshot, keys: string[]) => keys.map(name => {
    const index = snapshot.columns.findIndex(column => column.name === name);
    if (index < 0) throw Error(dialect + ' 比较键不在已核验的投影中');
    return index;
  });
  const a = indexes(left, left.keys), b = indexes(right, rightKeys);
  const types = a.map(index => left.columns[index].type);
  if (b.some((index, position) => right.columns[index].type !== types[position])) return;
  const values = new Map<string, CellValue[]>();
  for (const [snapshot, positions] of [[left, a], [right, b]] as const) {
    const seen = new Set<string>();
    for (const row of snapshot.rows) {
      const key = positions.map(index => row[index]);
      if (key.some(value => value == null)) throw Error(dialect + ' 比较发现空主键');
      const id = tableDataKey(key, types);
      if (seen.has(id)) throw Error(dialect + ' 比较发现重复的主键表示');
      seen.add(id);
      values.set(id, key);
    }
  }
  return { values, rightKeys };
}

/** 任一侧命中的键纳入比较。保留原快照行号，让写入凭据与每条匹配记录一一对应。 */
export function matchedTablePositions(source: TableDataRead<TableDataSnapshot>, target: TableDataRead<TableDataSnapshot>, mapped: boolean) {
  if (!source.complete || !target.complete) return;
  const sourceKeys = source.filtered.keys;
  const identify = (snapshot: TableDataSnapshot, keys: string[]) => {
    const indexes = keys.map(name => snapshot.columns.findIndex(column => column.name === name));
    if (indexes.some(index => index < 0)) return;
    const types = indexes.map(index => snapshot.columns[index].type);
    return (row: CellValue[]) => tableDataKey(indexes.map(index => row[index]), types);
  };
  const sourceKey = identify(source.filtered, sourceKeys);
  const targetKey = identify(target.filtered, mapped ? target.filtered.keys : sourceKeys);
  if (!sourceKey || !targetKey) return;
  const scope = new Set([...source.filtered.rows.map(sourceKey), ...target.filtered.rows.map(targetKey)]);
  const positions = (snapshot: TableDataSnapshot, key: (row: CellValue[]) => string) =>
    snapshot.rows.flatMap((row, index) => scope.has(key(row)) ? [index] : []);
  return { source: positions(source.complete, sourceKey), target: positions(target.complete, targetKey) };
}

/** 按确定的完整键比较，同一方言的驱动类型和值保持到字段详情。 */
export function compareTableData(left: TableDataSnapshot, right: TableDataSnapshot, sharedSnapshot: boolean, dialect: string,
  capture?: (source: CellValue[] | undefined, target: CellValue[] | undefined, targetPosition: number | undefined) => void,
  matchKeysOnly = false): PostgresDataCompareOutput {
  if (JSON.stringify(left.columns) !== JSON.stringify(right.columns)) throw Error('两侧字段名及 ' + dialect + ' 声明类型须一致');
  if (JSON.stringify([...left.keys].sort()) !== JSON.stringify([...right.keys].sort())) throw Error('两侧主键字段须一致');
  const keyColumns = left.keys.map(name => left.columns.findIndex(column => column.name === name));
  const matchingColumns = new Set(keyColumns);
  const keyTypes = keyColumns.map(column => left.columns[column].type);
  const index = (rows: CellValue[][]) => {
    const result = new Map<string, { key: CellValue[]; values: CellValue[]; position: number }>();
    for (const [position, values] of rows.entries()) {
      const key = keyColumns.map(column => values[column]);
      if (key.some(value => value == null)) throw Error(dialect + ' 比较发现空主键');
      const id = tableDataKey(key, keyTypes);
      if (result.has(id)) throw Error(dialect + ' 比较发现重复的主键表示');
      result.set(id, { key, values, position });
    }
    return result;
  };
  const a = index(left.rows), b = index(right.rows);
  const counts = { 'source-only': 0, 'target-only': 0, different: 0 };
  const differences: PostgresDataCompareOutput['differences'] = [];
  let equal = 0;
  for (const id of [...new Set([...a.keys(), ...b.keys()])].sort()) {
    const source = a.get(id), target = b.get(id);
    if (!source && !target) continue;
    const kind = !target ? 'source-only' : !source ? 'target-only' : 'different';
    const cells = left.columns.flatMap((_, column) => {
      // 已匹配的映射键仅用于定位，小数尾零等表示差异不会反复请求更新键。
      if (matchKeysOnly && source && target && matchingColumns.has(column)) return [];
      const before = source?.values[column], after = target?.values[column];
      if (before !== undefined && after !== undefined && valueEqual(before, after)) return [];
      return [{ column, ...(source ? { source: before } : {}), ...(target ? { target: after } : {}) }];
    });
    if (!cells.length) { equal++; continue; }
    counts[kind]++;
    differences.push({ kind, key: (source ?? target)!.key, cells });
    capture?.(source?.values, target?.values, target?.position);
  }
  if (Buffer.byteLength(JSON.stringify(differences)) > limits.bytes * 2) throw Error(dialect + ' 差异结果超过显示预算，请缩小筛选范围');
  return { sharedSnapshot, columns: left.columns, keyColumns: left.keys, sourceRows: a.size, targetRows: b.size, equal, counts, differences };
}

/** 两侧已按映射顺序读取。右侧临时使用左侧列名对齐，原声明类型与行值继续参与原比较。 */
export function compareMappedTableData(left: TableDataSnapshot, right: TableDataSnapshot, shared: boolean, dialect: string,
  mapping: DataCompareMapping, capture?: Parameters<typeof compareTableData>[4]): PostgresDataCompareOutput {
  const aligned = { ...right, keys: left.keys, columns: right.columns.map((column, index) => ({ ...column, name: mapping[index].source })) };
  return compareTableData(left, aligned, shared, dialect, capture, true);
}
