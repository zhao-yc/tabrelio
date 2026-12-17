import type { DataRow } from '../shared/contracts';
import { sqliteDataCompareLimits as limits } from '../shared/sqliteDataCompare';
import type { SqliteNetworkCompareProjection } from '../shared/sqliteNetworkCompare';
import type { SqliteTableImportSourceKind } from '../shared/sqliteTableImport';
import type { SqliteValue } from '../shared/sqliteInsertLiteral';
import { collectSqliteComparisonValues, sqliteComparisonValues } from './sqliteTransferSnapshot';

type Value = NonNullable<SqliteValue>;
type Budget = { rows: number; bytes: number };
type KeyPart = { expression: string; literal(value: Value): string | undefined };
type Read = (where: string, budget: Budget, accept: (row: DataRow) => void | Promise<void>) => Promise<Budget>;

/** SQL 候选采用与投影一致的存储类型。出现近似数值的重合时，后续仍按精确投影复核。 */
export function sqliteNetworkKeyPart(kind: SqliteTableImportSourceKind, expression: string, dialect: 'mysql' | 'postgresql'): KeyPart {
  if (kind === 'blob-base64') throw Error('网络库匹配键的存储投影不支持筛选回查');
  return { expression, literal(value) {
    if (kind === 'text') return typeof value === 'string' ? hexLiteral(Buffer.from(value).toString('hex'), dialect) : undefined;
    if (typeof value === 'string') return undefined;
    if (kind === 'blob-hex') return value.type === 'binary' ? hexLiteral(Buffer.from(value.base64, 'base64').toString('hex'), dialect) : undefined;
    if (kind === 'boolean') return value.type === 'integer' && (value.value === '0' || value.value === '1')
      ? (value.value === '1' ? 'TRUE' : 'FALSE') : undefined;
    if (kind === 'integer') return value.type === 'integer' ? BigInt(value.value).toString() : undefined;
    if (kind === 'real' && value.type === 'real') {
      const number = Number(value.value);
      if (!Number.isFinite(number)) throw Error('网络库筛选核对不能使用非有限实数作为匹配键');
      if (dialect === 'mysql') return number.toExponential();
      const bytes = Buffer.alloc(8);
      bytes.writeDoubleBE(number);
      return hexLiteral(bytes.toString('hex'), dialect);
    }
  } };
}

function hexLiteral(hex: string, dialect: 'mysql' | 'postgresql'): string {
  return "'" + (dialect === 'mysql' ? hex.toUpperCase() : hex) + "'";
}

/** 单列用 IN，多列用行值 IN；限制单条语句大小，同时保留本批可接收的准确键。 */
function* keyBatches(keys: Map<string, Value[]>, parts: KeyPart[]) {
  const columns = parts.map(part => part.expression);
  const tuple = (items: string[]) => items.length === 1 ? items[0] : '(' + items.join(',') + ')';
  const prefix = ' WHERE ' + tuple(columns) + ' IN (';
  let literals: string[] = [], selected = new Set<string>(), bytes = Buffer.byteLength(prefix);
  for (const [id, key] of keys) {
    const values = parts.map((part, index) => part.literal(key[index]));
    if (values.some(value => value === undefined)) continue;
    const sql = tuple(values as string[]), size = Buffer.byteLength(sql) + 1;
    if (literals.length && (literals.length >= 128 || bytes + size > 512 * 1024)) {
      yield { where: prefix + literals.join(',') + ')', selected };
      literals = []; selected = new Set(); bytes = Buffer.byteLength(prefix);
    }
    literals.push(sql); selected.add(id); bytes += size;
  }
  if (literals.length) yield { where: prefix + literals.join(',') + ')', selected };
}

/** 先收集网络筛选命中的键，再在同一事务按两侧命中键并集回查，连筛选外的重键也要发现。 */
export async function readSqliteNetworkKeyScope(lookup: NonNullable<SqliteNetworkCompareProjection['lookup']>, definition: {
  sourceColumns: string[]; kinds: SqliteTableImportSourceKind[];
}, parts: KeyPart[], where: string | undefined, read: Read, check: () => void) {
  const { sourceColumns, kinds } = definition;
  const positions = lookup.columns.map(column => sourceColumns.indexOf(column));
  const keyOf = (row: SqliteValue[]) => positions.map(index => row[index]);
  const keys = new Map(lookup.keys.map(key => [JSON.stringify(key), key]));
  const filtered = new Map<string, SqliteValue[]>();
  if (where) {
    const candidates = collectSqliteComparisonValues(sourceColumns, kinds);
    const rows: DataRow[] = [];
    await read(where, limits, row => { rows.push(row); });
    for (const row of rows) candidates.append(row);
    for (const row of candidates.values) {
      check();
      const key = keyOf(row);
      if (key.some(value => value === null || value === undefined)) throw Error('网络库匹配键包含 NULL，请重新选择匹配键');
      const id = JSON.stringify(key);
      if (filtered.has(id)) throw Error('网络库匹配键有重复值，请重新选择匹配键');
      filtered.set(id, row);
      keys.set(id, key as Value[]);
    }
  }
  if (keys.size > limits.rows) throw Error('筛选命中的匹配键超过 10,000 个，请缩小筛选范围');
  const selectedRows = collectSqliteComparisonValues(sourceColumns, kinds);
  const recovered = new Set<string>();
  const remaining = { rows: limits.rows, bytes: limits.bytes };
  for (const batch of keyBatches(keys, parts)) {
    check();
    // 先完整消费有界读流，再拒绝不一致的匹配键，避免把业务错误误报为 COPY 连接中断。
    const rows: DataRow[] = [];
    const used = await read(batch.where, remaining, row => { rows.push(row); });
    for (const row of rows) {
      check();
      const converted = sqliteComparisonValues(row, sourceColumns, kinds);
      const id = JSON.stringify(keyOf(converted));
      if (!batch.selected.has(id)) continue;
      if (recovered.has(id)) throw Error('网络库匹配键有重复值，请重新选择匹配键');
      const original = filtered.get(id);
      if (original && JSON.stringify(original) !== JSON.stringify(converted)) throw Error('网络库筛选记录按匹配键回查的原值不一致');
      recovered.add(id);
      selectedRows.appendValues(converted);
    }
    remaining.rows -= used.rows;
    remaining.bytes -= used.bytes;
  }
  if ([...filtered.keys()].some(key => !recovered.has(key))) throw Error('网络库筛选范围内的已知记录未能按原键回读');
  check();
  return selectedRows.values;
}
