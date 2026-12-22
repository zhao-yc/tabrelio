import { mappedColumns, mappedKeyNames } from '../shared/dataCompareMapping';
import type { SqliteSyncEvidence } from './sqliteDataSync';
import type { SqliteDriverSession } from '../engine/sqlite/session';
import type { SqliteColumn, SqliteValue } from '../engine/sqlite/protocol';
import { sqliteDataCompareLimits as limits, type SqliteDataCompareInput, type SqliteDataCompareOutput, type SqliteDataCompareEndpoint } from '../shared/sqliteDataCompare';
import { sqliteTableBrowseLimits } from '../shared/sqliteTableBrowse';
import { sqliteNetworkResultRange, sqliteNetworkUsesLookup, type SqliteNetworkCompareInput, type SqliteNetworkCompareKey } from '../shared/sqliteNetworkCompare';
import { compareTypedRows } from '../engine/sqliteDataDifferences';
import { sqliteQueryRecordKey } from './sqliteQueryRecord';
import { buildSqliteTableSelect, readSqliteTableCatalogue, readSqliteTableRows, sqliteExactTextProjection, type SqliteTableBrowseControl } from './sqliteTableBrowse';

type KeyScope = ReadonlyMap<string, SqliteValue[]>;
type IndexedRows = Map<string, { key: SqliteNetworkCompareKey; values: SqliteValue[] }>;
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

async function data(driver: SqliteDriverSession, target: SqliteDataCompareEndpoint, catalogue: Awaited<ReturnType<typeof describe>>,
  columns: string[], keyColumns: string[], input: Pick<SqliteDataCompareInput, 'taskId' | 'filters' | 'mode'>, control: SqliteTableBrowseControl, scope?: KeyScope) {
  const indexed: IndexedRows = new Map();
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
      if (!key.every(value => value !== null && value !== undefined)) throw Error('匹配范围含 NULL 主键，无法逐行匹配');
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

/** 供网络库比对和同步使用。SQLite 普通表的真实存储值在独立快照内完整读取。 */
export async function readSqliteNetworkSourceRows(driver: SqliteDriverSession, input: SqliteNetworkCompareInput,
  check: () => void, readScope: (rows: SqliteValue[][]) => Promise<SqliteNetworkCompareKey[] | undefined>) {
  if (input.sqliteSide !== 'source' || !input.sync) throw Error('无效的 SQLite 来源同步比较');
  const control = { check, beginCleanup() {}, cleanupFailed() {} };
  const table = await describe(driver, input.sqlite.table, control, true);
  const columns = mappedColumns(table.columns, input.mapping, 'source').map(column => column.name);
  const keys = mappedKeyNames(input.mapping, 'source');
  const filter = { taskId: input.taskId, filters: [], mode: 'and' as const, ...input.filters?.sqlite };
  const lookup = sqliteNetworkUsesLookup(input);
  const candidates: IndexedRows = lookup && input.keysFrom !== 'sqlite' && !input.filters?.sqlite ? new Map()
    : await data(driver, input.sqlite, table, columns, keys, filter, control);
  const rows = [...candidates.values()].map(row => row.values);
  if (!lookup) return rows;
  const scope = await readScope(rows);
  check();
  if (!scope) return;
  const requested = new Map(scope.map(key => [JSON.stringify(key), key]));
  if (input.keysFrom === 'sqlite' && [...requested.keys()].some(id => !candidates.has(id)))
    throw Error('网络库请求的键超出 SQLite 核对范围');
  const complete = await data(driver, input.sqlite, table, columns, keys, filter, control, requested);
  if ([...candidates.keys()].some(id => !complete.has(id))) throw Error('SQLite 筛选范围内的已知记录未能按原键回读');
  return [...complete.values()].map(row => row.values);
}

/** 同步领取映射列的来源值及全部可写目标列的原值，原值复查沿用已打开的目标读事务。 */
async function compareForSqliteTarget(left: IndexedRows, right: IndexedRows, target: {
  driver: SqliteDriverSession; endpoint: SqliteDataCompareEndpoint; catalogue: Awaited<ReturnType<typeof describe>>;
  columns: string[]; keys: string[]; input: Pick<SqliteDataCompareInput, 'taskId' | 'filters' | 'mode'>; scope?: KeyScope;
}, control: SqliteTableBrowseControl, capture?: (value: SqliteSyncEvidence) => void) {
  const { driver, endpoint, catalogue, columns, keys, input, scope } = target;
  const identity = driver.identity;
  if (!identity || !capture) return compareTypedRows(left, right);
  const writable = catalogue.columns.filter(column => !column.generated).map(column => column.name);
  if (columns.some(name => !writable.includes(name))) return compareTypedRows(left, right);
  const syncRows: SqliteSyncEvidence['rows'] = [];
  const compared = compareTypedRows(left, right, (row, source, current) => syncRows.push({ key: row.key, before: current, after: source }));
  if (!syncRows.length) return compared;
  const originalColumns = [...columns, ...writable.filter(name => !columns.includes(name))];
  let originals = right;
  if (originalColumns.length !== columns.length && syncRows.some(row => row.before)) {
    try { originals = await data(driver, endpoint, catalogue, originalColumns, keys, input, control, scope); }
    catch { control.check(); return compared; }
  }
  if (syncRows.some(row => row.before && !originals.has(JSON.stringify(row.key)))) return compared;
  for (const row of syncRows) if (row.before) row.before = originals.get(JSON.stringify(row.key))!.values;
  const version = await readSqliteTableRows(driver, 'PRAGMA main.schema_version', [], 1, control);
  if (!version[0]?.[0] || typeof version[0][0] !== 'object' || version[0][0].type !== 'integer') throw Error('SQLite 同步目录版本无效');
  capture({ target: endpoint, identity, catalogue, schemaVersion: version[0][0].value,
    columns, originalColumns, keyColumns: keys, rows: syncRows });
  return compared;
}

/** 两侧列按用户确认的映射顺序排列。网络值沿用迁移时的 SQLite 类型投影，键必须在两侧唯一。 */
export async function compareSqliteNetworkRows(driver: SqliteDriverSession, input: SqliteNetworkCompareInput,
  readNetwork: (keys?: SqliteNetworkCompareKey[]) => Promise<SqliteValue[][]>,
  check: () => void, capture?: (value: SqliteSyncEvidence) => void): Promise<SqliteDataCompareOutput> {
  const { sqlite, sqliteSide, mapping } = input;
  const control = { check, beginCleanup() {}, cleanupFailed() {} };
  // 只读回执也能按键回查。同步比较仍须回查完整原行，只有显式请求同步才会留存写入证据。
  const matched = sqliteNetworkUsesLookup(input);
  // 网络库独自提供全部键时，先读其有界快照。SQLite 另一端不能提前读整张表。
  const initialNetwork = !matched || input.keysFrom === 'network' && !input.filters?.network ? await readNetwork() : undefined;
  const table = await describe(driver, sqlite.table, control, true);
  const columns = mappedColumns(table.columns, mapping, sqliteSide).map(column => column.name);
  const keys = mappedKeyNames(mapping, sqliteSide);
  const localInput = { taskId: input.taskId, filters: [], mode: 'and' as const, ...input.filters?.sqlite };
  // 有筛选时只在已设置条件的一侧取得候选；另一侧随后按这些匹配键回查。
  let local: IndexedRows = matched && input.keysFrom !== 'sqlite' && !input.filters?.sqlite ? new Map() : await data(driver, sqlite, table, columns, keys, localInput, control);
  const values = initialNetwork ?? await readNetwork([...local.values()].map(row => row.key));
  const network: IndexedRows = new Map();
  const keyIndexes = keys.map(key => columns.indexOf(key));
  if (values.length > limits.rows) throw Error(rowLimitError);
  for (const row of values) {
    check();
    if (row.length !== columns.length) throw Error('网络库比较结果的字段数与映射不同');
    const key = keyIndexes.map(index => row[index]);
    if (!key.every(value => value !== null && value !== undefined)) throw Error('网络库匹配键包含 NULL，请重新选择匹配键');
    const id = JSON.stringify(key);
    if (input.keysFrom === 'sqlite' && !local.has(id)) throw Error('网络库返回的键超出 SQLite 核对范围');
    if (network.has(id)) throw Error('网络库匹配键有重复值，请重新选择匹配键');
    network.set(id, { key, values: row });
  }
  let scope: KeyScope | undefined;
  if (matched) {
    const union = new Map<string, SqliteValue[]>();
    for (const side of [network, local]) for (const [id, row] of side) union.set(id, row.key);
    if (union.size > limits.rows) throw Error(rowLimitError);
    const originals = await data(driver, sqlite, table, columns, keys, localInput, control, union);
    if ([...local.keys()].some(id => !originals.has(id))) throw Error('SQLite 筛选范围内的已知记录未能按原键回读');
    local = originals;
    scope = union;
  }
  const compared = sqliteSide === 'source' ? compareTypedRows(local, network) : await compareForSqliteTarget(network, local,
    { driver, endpoint: sqlite, catalogue: table, columns, keys, input: localInput, scope }, control, input.sync ? capture : undefined);
  return { snapshot: 'separate-engines', columns: mapping.map(pair => pair.source), keyColumns: mappedKeyNames(mapping, 'source'),
    ...sqliteNetworkResultRange(input, compared.counts), ...compared };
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
  const compared = await compareForSqliteTarget(a, b, { driver: right, endpoint: input.target, catalogue: target,
    columns: targetColumns, keys: targetKeys, input, scope: matched }, control, !transferScope && (!filtered || matched) ? capture : undefined);
  return { ...compared, snapshot: oneFile ? 'one-file' : 'two-files', columns, keyColumns: sourceKeys,
    ...(filtered ? { filterScope: matched ? 'either-side' : 'independent' } : {}), differences: input.summaryOnly ? [] : compared.differences };
}
