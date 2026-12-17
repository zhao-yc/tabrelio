import { mappedColumns, mappedKeyNames } from '../shared/dataCompareMapping';
import type { SqliteSyncEvidence } from './sqliteDataSync';
import type { SqliteDriverSession } from '../engine/sqlite/session';
import type { SqliteColumn, SqliteValue } from '../engine/sqlite/protocol';
import { sqliteDataCompareLimits as limits, type SqliteDataCompareInput, type SqliteDataCompareOutput, type SqliteDataCompareRow, type SqliteDataCompareEndpoint } from '../shared/sqliteDataCompare';
import { sqliteTableBrowseLimits } from '../shared/sqliteTableBrowse';
import { sqliteQueryRecordKey } from './sqliteQueryRecord';
import { buildSqliteTableSelect, readSqliteTableCatalogue, readSqliteTableRows, sqliteExactTextProjection, type SqliteTableBrowseControl } from './sqliteTableBrowse';

type KeyScope = ReadonlyMap<string, SqliteValue[]>;
const rowLimitError = 'SQLite 比较每侧最多 10,000 行，请缩小筛选范围';

function integer(value: SqliteValue): number {
  if (!value || typeof value !== 'object' || value.type !== 'integer') throw Error('SQLite 主键目录无效');
  return Number(value.value);
}

/** 普通表与主键身份由同一个读事务中的真实目录证明。 */
async function describe(driver: SqliteDriverSession, table: string, control: SqliteTableBrowseControl, custom: boolean) {
  const type = await readSqliteTableRows(driver, "SELECT type FROM pragma_table_list WHERE schema='main' AND name=? COLLATE BINARY LIMIT 2", [table], 2, control);
  if (type.length !== 1 || type[0][0] !== 'table' || /^sqlite_/i.test(table)) throw Error('数据比较仅支持主库普通表');
  const catalogue = await readSqliteTableCatalogue(driver, table, control);
  const key = catalogue.xinfo.map(row => ({ name: row[1] as string, order: integer(row[5]) }))
    .filter(column => column.order > 0).sort((left, right) => left.order - right.order);
  if (!custom && (!key.length || key.some((column, index) => column.order !== index + 1))) throw Error('两侧普通表均须有完整的显式主键');
  return { ...catalogue, key: key.map(column => column.name) };
}

/** 主键和值按原生存储类型比较。文本、二进制和64位整数不经隐式数值转换。 */
function sameValue(left: SqliteValue, right: SqliteValue): boolean {
  if (left === null || right === null || typeof left !== 'object' || typeof right !== 'object') return left === right;
  if (left.type === 'binary') return right.type === 'binary' && left.base64 === right.base64;
  return right.type !== 'binary' && left.type === right.type && left.value === right.value;
}

async function data(driver: SqliteDriverSession, target: SqliteDataCompareEndpoint, catalogue: Awaited<ReturnType<typeof describe>>,
  columns: string[], keyColumns: string[], input: SqliteDataCompareInput, control: SqliteTableBrowseControl, scope?: KeyScope) {
  const indexed = new Map<string, { key: SqliteValue[]; values: SqliteValue[] }>();
  if (scope?.size === 0) return indexed;
  const query = buildSqliteTableSelect({ ...target, taskId: input.taskId, filters: scope ? [] : input.filters, mode: input.mode, sort: [], offset: 0, limit: 1 },
    catalogue.columns, columns, true, sqliteExactTextProjection);
  const header = (actual: SqliteColumn[]) => {
    if (actual.length !== columns.length || actual.some((column, index) => column.name !== columns[index])) throw Error('SQLite 比较结果与当前字段目录不同');
  };
  const indexes = keyColumns.map(name => columns.indexOf(name));
  let readCount = 0, readBytes = 0;
  async function append(where: string, parameters: SqliteValue[], keys?: KeyScope) {
    const limit = limits.rows + 1 - readCount;
    const rows = await readSqliteTableRows(driver, query.sql + where + ' LIMIT ' + limit, parameters, limit,
      control, header, Math.max(1, limits.bytes - readBytes));
    readCount += rows.length;
    if (readCount > limits.rows) throw Error(rowLimitError);
    for (const values of rows) {
      // 每批共享原有字节预算。计量与 SQLite utility 的逐行 JSON 加换行一致。
      if (keys) {
        readBytes += Buffer.byteLength(JSON.stringify(values)) + 1;
        if (readBytes > limits.bytes) throw Error('SQLite 比较结果超过 8 MiB，请缩小筛选范围');
      }
      if (values.length !== columns.length) throw Error('SQLite 比较结果行不完整');
      const key = indexes.map(index => values[index]);
      const id = JSON.stringify(key);
      if (keys && !keys.has(id)) continue;
      if (key.some(value => value === null || value === undefined)) throw Error('匹配范围含 NULL 主键，无法逐行匹配');
      if (indexed.has(id)) throw Error('匹配范围含重复主键，无法逐行匹配');
      indexed.set(id, { key, values });
    }
  }
  // 每个键字段绑定存储类型和原值，单批满足 utility 参数预算并限制 OR 表达式深度。
  const batchSize = Math.min(128, Math.floor(sqliteTableBrowseLimits.parameters / (keyColumns.length * 2)));
  if (!scope || !batchSize) {
    await append('', query.parameters, scope);
    return indexed;
  }
  const entries = [...scope];
  for (let offset = 0; offset < entries.length; offset += batchSize) {
    const batch = new Map(entries.slice(offset, offset + batchSize));
    const parameters: SqliteValue[] = [];
    const conditions = [...batch.values()].map(key => '(' + sqliteQueryRecordKey(
      new Map(keyColumns.map((name, index) => [name, key[index]])), keyColumns,
      value => { parameters.push(value); return '?'; },
    ) + ')');
    // 实际读回后按比较引擎的精确键再核一次，例如 SQL 认为相等的两个浮点零。
    await append(' WHERE ' + conditions.join(' OR '), parameters, batch);
  }
  return indexed;
}

/** 在调用者持有的只读快照中读取表对。筛选回查与候选差异使用同一份目录及数据。 */
export async function compareSqliteTables(left: SqliteDriverSession, right: SqliteDriverSession, input: SqliteDataCompareInput, check: () => void, capture?: (evidence: SqliteSyncEvidence) => void): Promise<SqliteDataCompareOutput> {
  const control = { check, beginCleanup() {}, cleanupFailed() {} };
  const oneFile = left === right;
  if (oneFile && input.source.table === input.target.table) throw Error('请选择两张不同的表');
  check();
  const { mapping } = input;
  const transferScope = input.transferScope;
  const source = await describe(left, input.source.table, control, !!mapping);
  const target = await describe(right, input.target.table, control, !!mapping);
  const columns = (mapping ? mappedColumns(source.columns, mapping, 'source') : source.columns).map(column => column.name);
  const targetColumns = mapping ? mappedColumns(target.columns, mapping, 'target').map(column => column.name) : columns;
  if (!mapping) {
    const targetNames = new Set(target.columns.map(column => column.name));
    if (columns.length !== targetNames.size || columns.some(name => !targetNames.has(name))) throw Error('两侧字段名集合不同，请先进行结构比较');
    if (source.key.length !== target.key.length || source.key.some(name => !target.key.includes(name))) throw Error('两侧主键字段不同，无法逐行匹配');
  }

  const sourceKeys = mapping ? mappedKeyNames(mapping, 'source') : source.key;
  const targetKeys = mapping ? mappedKeyNames(mapping, 'target') : source.key;
  // 右侧只替换列名，沿用相同原值、类型和运算符，完整键回查仍读取两侧未筛选的快照。
  const targetFilterColumns = input.targetFilterColumns;
  const targetInput = targetFilterColumns
    ? { ...input, filters: input.filters.map((filter, index) => ({ ...filter, column: targetFilterColumns[index] })) }
    : typeof transferScope?.targetRange === 'object' ? { ...input, ...transferScope.targetRange } : input;
  let a = await data(left, input.source, source, columns, sourceKeys, { ...input, ...transferScope?.sourceFilter }, control);
  let b = await data(right, input.target, target, targetColumns, targetKeys, targetInput, control,
    transferScope?.targetRange === 'keys' ? new Map() : undefined);
  if (transferScope && transferScope.targetRange !== 'all') {
    // 保留来源筛选，只回查目标同键行。替换条件在目标侧额外纳入原清理范围。
    const keys = new Map<string, SqliteValue[]>();
    for (const table of [a, b]) for (const [id, row] of table) keys.set(id, row.key);
    const complete = await data(right, input.target, target, targetColumns, targetKeys, input, control, keys);
    if ([...b.keys()].some(key => !complete.has(key))) throw Error('SQLite 无法完整核对本次传输的目标范围');
    b = complete;
  }
  const differences: SqliteDataCompareRow[] = [];
  const syncRows: SqliteSyncEvidence['rows'] = [];
  const identity = right.identity;
  const writable = target.columns.filter(column => !column.generated).map(column => column.name);
  const writableNames = new Set(writable);
  const writableTarget = !!capture && !transferScope && identity && targetColumns.every(name => writableNames.has(name));
  const filtered = input.filters.some(filter => filter.enabled !== false);
  let matched: KeyScope | undefined;
  if (filtered) {
    const scope = new Map<string, SqliteValue[]>();
    for (const table of [a, b]) for (const [id, row] of table) scope.set(id, row.key);
    try {
      // 两侧均保留原快照，只读取命中键并集。条件外同键行仍参与匹配，避免假增删。
      const sourceRows = await data(left, input.source, source, columns, sourceKeys, input, control, scope);
      const targetRows = await data(right, input.target, target, targetColumns, targetKeys, input, control, scope);
      if ([...a.keys()].some(key => !sourceRows.has(key)) || [...b.keys()].some(key => !targetRows.has(key)))
        throw Error('SQLite 筛选范围内的已知记录未能按原键回读');
      a = sourceRows;
      b = targetRows;
      matched = scope;
    } catch { check(); }
  }
  const sync = writableTarget && (!filtered || !!matched);

  const counts = { 'source-only': 0, 'target-only': 0, different: 0 };
  let equal = 0, bytes = 0;
  const add = (row: SqliteDataCompareRow) => {
    bytes += Buffer.byteLength(JSON.stringify(row));
    if (bytes > limits.bytes) throw Error('SQLite 比较差异超过 8 MiB，请缩小筛选范围');
    differences.push(row); counts[row.kind]++;
  };
  for (const id of [...new Set([...a.keys(), ...b.keys()])].sort()) {
    const count = differences.length;
    const before = a.get(id), after = b.get(id);
    if (!before && after) add({ kind: 'target-only', key: after.key, cells: after.values.map((target, column) => ({ column, target })) });
    else if (before && !after) add({ kind: 'source-only', key: before.key, cells: before.values.map((source, column) => ({ column, source })) });
    else if (before && after) {
      const cells = before.values.flatMap((source, column) => sameValue(source, after.values[column]) ? [] : [{ column, source, target: after.values[column] }]);
      if (cells.length) add({ kind: 'different', key: before.key, cells }); else equal++;
    }
    if (sync && differences.length > count) syncRows.push({ key: differences[count].key, before: after?.values, after: before?.values });
  }
  if (sync && syncRows.length) {
    // 映射可只显示部分字段。用于锁内冲突检查的右侧旧值仍包含全部普通列。
    const originalColumns = [...targetColumns, ...writable.filter(name => !targetColumns.includes(name))];
    let originals: typeof b | undefined = b;
    if (originalColumns.length !== targetColumns.length && syncRows.some(row => row.before)) {
      try { originals = await data(right, input.target, target, originalColumns, targetKeys, input, control, matched); }
      catch { check(); originals = undefined; }
    }
    const version = await readSqliteTableRows(right, 'PRAGMA main.schema_version', [], 1, control);
    if (!version[0]?.[0] || typeof version[0][0] !== 'object' || version[0][0].type !== 'integer') throw Error('SQLite 同步目录版本无效');
    const originalRows = originals;
    if (originalRows && syncRows.every(row => !row.before || originalRows.has(JSON.stringify(row.key)))) {
      for (const row of syncRows) if (row.before) row.before = originalRows.get(JSON.stringify(row.key))!.values;
      capture!({ target: input.target, identity, catalogue: target, schemaVersion: version[0][0].value,
        columns: targetColumns, originalColumns, keyColumns: targetKeys, rows: syncRows });
    }
  }
  return { snapshot: oneFile ? 'one-file' : 'two-files', columns, keyColumns: sourceKeys, sourceRows: a.size, targetRows: b.size, equal, counts,
    ...(filtered ? { filterScope: matched ? 'either-side' : 'independent' } : {}), differences: input.summaryOnly ? [] : differences };
}
