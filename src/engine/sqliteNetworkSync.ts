import type { CellValue } from '../shared/contracts';
import { mappedKeyNames, type DataCompareMapping } from '../shared/dataCompareMapping';
import { sqliteDataCompareLimits, type SqliteDataCompareOutput } from '../shared/sqliteDataCompare';
import type { SqliteNetworkCompareKey } from '../shared/sqliteNetworkCompare';
import { convertSqliteImportValue, type SqliteTableImportSourceKind } from '../shared/sqliteTableImport';
import type { SqliteValue } from '../shared/sqliteInsertLiteral';
import { compareTypedRows } from './sqliteDataDifferences';
import { tableDataKey, type TableDataSnapshot } from './tableDataDifferences';

type CompareValueCodec = {
  project(value: CellValue): SqliteValue | undefined;
  bind(value: SqliteValue): CellValue | undefined;
};
type NativeDifference = { position?: number; after?: CellValue[] };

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
