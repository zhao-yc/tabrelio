import type { CellValue } from '../shared/contracts';
import { mappedKeyNames, type DataCompareMapping } from '../shared/dataCompareMapping';
import { sqliteDataCompareLimits, type SqliteDataCompareOutput } from '../shared/sqliteDataCompare';
import { sqliteNetworkSyncRowsSchema, type SqliteNetworkCompareKey } from '../shared/sqliteNetworkCompare';
import { convertSqliteImportValue, type SqliteTableImportSourceKind } from '../shared/sqliteTableImport';
import type { SqliteValue } from '../shared/sqliteInsertLiteral';
import { compareTypedRows } from './sqliteDataDifferences';
import { tableDataKey, type TableDataSnapshot } from './tableDataDifferences';

type CompareValueCodec = {
  project(value: CellValue): SqliteValue | undefined;
  bind(value: SqliteValue): CellValue | undefined;
};
type NativeDifference = { position?: number; after?: CellValue[] };
type ReturnSourceRows = (keys: SqliteNetworkCompareKey[]) => Promise<SqliteValue[][]>;

/** 主进程只用内部编号往返一次。两侧保持原只读快照，取消或到期会释放等待读取。 */
export class SqliteNetworkMatch {
  private publishScope!: (keys?: SqliteNetworkCompareKey[]) => void;
  private provideSource!: (rows?: SqliteValue[][]) => void;
  private readonly scope = new Promise<SqliteNetworkCompareKey[] | undefined>(resolve => { this.publishScope = resolve; });
  private readonly source = new Promise<SqliteValue[][] | undefined>(resolve => { this.provideSource = resolve; });
  private readonly timer = setTimeout(() => this.close(), sqliteDataCompareLimits.timeoutMs).unref();
  private state: 'preparing' | 'waiting' | 'received' | 'closed' = 'preparing';

  constructor(readonly taskId: string, private readonly width: number) {}

  readScope() { return this.scope; }

  receive(raw: unknown) {
    if (this.state !== 'waiting') throw Error('SQLite 筛选同步的原读取已结束');
    const rows = sqliteNetworkSyncRowsSchema.parse(raw);
    if (rows.some(row => row.length !== this.width)) throw Error('SQLite 筛选回查的字段数不符');
    this.state = 'received';
    this.provideSource(rows);
  }

  async readSource(keys: SqliteNetworkCompareKey[]) {
    if (this.state !== 'preparing') throw Error('SQLite 筛选同步的原读取已结束');
    this.state = 'waiting';
    this.publishScope(keys);
    const rows = await this.source;
    if (!rows || this.isClosed()) throw Error('SQLite 筛选同步已取消或超时');
    return rows;
  }

  private isClosed() { return this.state === 'closed'; }

  close() {
    clearTimeout(this.timer);
    this.state = 'closed';
    this.publishScope();
    this.provideSource();
  }
}

function scalar(kind: SqliteTableImportSourceKind, bind: CompareValueCodec['bind']): CompareValueCodec {
  return {
    project(value) {
      if (value === null) return null;
      if (kind === 'blob-base64') return convertSqliteImportValue(value, kind);
      if (typeof value === 'object') return undefined;
      return convertSqliteImportValue(Object.is(value, -0) ? '-0' : String(value), kind);
    },
    bind: value => value === null ? null : bind(value),
  };
}
const text = scalar('text', value => typeof value === 'string' ? value : undefined);
const postgresText = scalar('text', value => typeof value === 'string' && !value.includes('\0') ? value : undefined);
const bytes = scalar('blob-base64', value => value && typeof value === 'object' && value.type === 'binary' ? value : undefined);
const integerText = scalar('integer', value => value && typeof value === 'object' && value.type === 'integer' ? value.value : undefined);
const integerNumber = scalar('integer', value => value && typeof value === 'object' && value.type === 'integer' && Number.isSafeInteger(Number(value.value))
  ? Number(value.value) : undefined);

/** 精确整数、小数与二进制延续目标驱动已有的绑定表示，避免统一经 JS Number 转换。 */
export function mysqlSqliteSyncCodec(type: string): CompareValueCodec | undefined {
  if (/^bigint\b/i.test(type)) return /\b(?:unsigned|zerofill)\b/i.test(type) ? text : integerText;
  if (/^(?:tinyint|smallint|mediumint|int|integer|year)\b/i.test(type)) return integerNumber;
  if (/^(?:float|double|real)\b/i.test(type)) return scalar('real', value => {
    if (!value || typeof value !== 'object' || value.type !== 'real') return undefined;
    const number = Number(value.value);
    if (!Number.isFinite(number) || Object.is(number, -0) || /^float\b/i.test(type) && Math.fround(number) !== number) return undefined;
    return number;
  });
  if (/^(?:binary|varbinary|tinyblob|blob|mediumblob|longblob)\b/i.test(type)) return bytes;
  if (/^(?:decimal|numeric|char|varchar|tinytext|text|mediumtext|longtext|enum|set|json)\b/i.test(type)) return text;
}

export function postgresSqliteSyncCodec(oid: string): CompareValueCodec | undefined {
  if (oid === '17') return bytes;
  if (['20', '21', '23'].includes(oid)) return integerText;
  if (oid === '16') return {
    project: value => value === null ? null : value === 't' ? { type: 'integer', value: '1' }
      : value === 'f' ? { type: 'integer', value: '0' } : undefined,
    bind: value => value === null ? null : value && typeof value === 'object' && value.type === 'integer'
      ? value.value === '1' ? 't' : value.value === '0' ? 'f' : undefined : undefined,
  };
  if (oid === '700' || oid === '701') return {
    project: value => {
      if (value === null) return null;
      const number = oid === '700' ? Math.fround(Number(value)) : Number(value);
      return Number.isFinite(number) ? { type: 'real', value: Object.is(number, -0) ? '-0' : String(number) } : undefined;
    },
    bind: value => value === null ? null : value && typeof value === 'object' && value.type === 'real' ? value.value : undefined,
  };
  if (['25', '1042', '1043', '1700', '1082', '1083', '1114', '1184', '114', '3802'].includes(oid)) return postgresText;
}

/** 候选键用 SQLite 存储类型判定，再使用目标原生键回查并核对筛选外的同键行。 */
export async function matchSqliteNetworkRows<T extends TableDataSnapshot>(source: SqliteValue[][], filtered: T,
  mapping: DataCompareMapping, codecs: (CompareValueCodec | undefined)[], check: () => void,
  readKeys: (scope: ReadonlyMap<string, CellValue[]>, keys: readonly string[]) => Promise<T | undefined>,
  readSource: ReturnSourceRows, normalize?: (rows: CellValue[][], positions: number[]) => Promise<void>,
) {
  const positions = mapping.flatMap((field, index) => field.key ? [index] : []);
  const types = positions.map(index => filtered.columns[index].type);
  const fields = positions.map(index => codecs[index]);
  if (!fields.every(field => field !== undefined)) return;
  const typed = (key: (SqliteValue | undefined)[]): SqliteNetworkCompareKey => {
    if (!key.every(value => value != null)) throw Error('网络库匹配键为空或无法无损转换，请重新选择匹配键');
    return key;
  };
  const union = new Map<string, SqliteNetworkCompareKey>();
  const natives = new Map<string, CellValue[]>();
  const aliases = new Map<string, string>();
  function add(key: SqliteNetworkCompareKey, native: CellValue[]) {
    const id = JSON.stringify(key), identity = tableDataKey(native, types), previous = aliases.get(identity);
    if (previous !== undefined && previous !== id) return false;
    union.set(id, key);
    aliases.set(identity, id);
    natives.set(identity, native);
    return true;
  }
  const nativeOf = (row: CellValue[]) => positions.map(index => row[index]);
  const project = (key: CellValue[]) => typed(key.map((value, index) => fields[index].project(value)));
  const requested = source.map(row => typed(positions.map(index => row[index])));
  const bound: CellValue[][] = [];
  for (const key of requested) {
    check();
    const native = key.map((value, index) => fields[index].bind(value));
    if (!native.every(value => value !== undefined)) return;
    bound.push(native);
  }
  // 浮点键在 PostgreSQL 的文字协议中可能比 SQLite 的存储显示更短。
  await normalize?.(bound, positions);
  for (const [index, native] of bound.entries()) {
    check();
    if (JSON.stringify(project(native)) !== JSON.stringify(requested[index]) || !add(requested[index], native)) return;
  }
  const seen = new Set<string>();
  for (const row of filtered.rows) {
    check();
    const native = nativeOf(row), key = project(native), id = JSON.stringify(key);
    if (seen.has(id)) throw Error('网络库匹配键有重复值，请重新选择匹配键');
    seen.add(id);
    if (!add(key, native)) return;
  }
  if (union.size > sqliteDataCompareLimits.rows || Buffer.byteLength(JSON.stringify([...union.values()])) > sqliteDataCompareLimits.bytes)
    throw Error('筛选命中的匹配键超过 10,000 个或 8 MiB，请缩小筛选范围');
  const target = await readKeys(natives, filtered.keys);
  if (!target || target.rows.some(row => !union.has(JSON.stringify(project(nativeOf(row)))))) return;
  const rows = await readSource([...union.values()]);
  check();
  return { source: rows, target };
}

/** 同一个差异顺序既供界面展示，也索引真实目标原行；显示类型不能取代目标原值和行版本。 */
export function compareSqliteSourceToNetwork(source: SqliteValue[][], target: TableDataSnapshot, mapping: DataCompareMapping,
  codecs: (CompareValueCodec | undefined)[], check: () => void): { output: SqliteDataCompareOutput; rows?: NativeDifference[] } | undefined {
  if (!codecs.every(codec => codec !== undefined)) return;
  const fields = codecs;
  const projected: SqliteValue[][] = [];
  for (const row of target.rows) {
    check();
    const values = row.map((value, index) => fields[index].project(value));
    if (!values.every(value => value !== undefined)) return;
    projected.push(values);
  }
  if (Buffer.byteLength(JSON.stringify(projected)) > sqliteDataCompareLimits.bytes) throw Error('数据核对每侧最多读取 8 MiB');
  const keyFields = mapping.flatMap((field, index) => field.key ? [index] : []);
  const indexRows = (rows: SqliteValue[][]) => {
    const indexed = new Map<string, { key: SqliteNetworkCompareKey; values: SqliteValue[]; position: number }>();
    for (const [position, values] of rows.entries()) {
      check();
      const key = keyFields.map(index => values[index]);
      if (!key.every(value => value !== null && value !== undefined)) throw Error('比较范围含 NULL 匹配键');
      const id = JSON.stringify(key);
      if (indexed.has(id)) throw Error('比较范围含重复匹配键');
      indexed.set(id, { key, values, position });
    }
    return indexed;
  };
  const left = indexRows(source), right = indexRows(projected);
  const types = keyFields.map(index => target.columns[index].type);
  const nativeKeys = new Map<string, string>();
  const registerKey = (id: string, row: CellValue[]) => {
    const key = tableDataKey(keyFields.map(index => row[index]), types);
    const previous = nativeKeys.get(key);
    if (previous !== undefined && previous !== id) return false;
    nativeKeys.set(key, id);
    return true;
  };
  let writable = true;
  for (const [id, row] of right) writable = registerKey(id, target.rows[row.position]) && writable;
  const rows: NativeDifference[] = [];
  const result = compareTypedRows(left, right, (row, desired, before) => {
    const id = JSON.stringify(row.key);
    const position = right.get(id)?.position;
    const native = position === undefined ? undefined : target.rows[position];
    if (!desired) { rows.push({ position }); return; }
    const bound = desired.map((value, index) => native && JSON.stringify(value) === JSON.stringify(before?.[index])
      ? native[index] : fields[index].bind(value));
    if (!bound.every((value, index): value is CellValue => value !== undefined &&
      JSON.stringify(fields[index].project(value)) === JSON.stringify(desired[index])) || !registerKey(id, bound)) {
      writable = false; return;
    }
    rows.push({ position, after: bound });
  });
  return { output: { ...result, snapshot: 'separate-engines', columns: mapping.map(field => field.source), keyColumns: mappedKeyNames(mapping, 'source') },
    ...(writable && rows.length ? { rows } : {}) };
}
