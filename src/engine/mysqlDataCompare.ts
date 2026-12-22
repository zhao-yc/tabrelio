import { mappedColumns, mappedKeyNames, type CompareSide } from '../shared/dataCompareMapping';
import { compareFilterColumn } from '../shared/dataComparePairFilter';
import { locateBatchDifferences } from './batchDifferenceSelection';
import { assertDifferencePreview } from '../shared/batchDifferenceSelection';
import { selectDataSyncRows } from '../shared/dataCompareSyncSelection';
import { sqliteNetworkLookupRange, sqliteNetworkResultRange, type SqliteNetworkSyncSource } from '../shared/sqliteNetworkCompare';
import { compareSqliteSourceToNetwork, matchSqliteNetworkRows, mysqlSqliteSyncCodec, type SqliteNetworkMatch } from './sqliteNetworkSync';
import { buildTableFilterSql, tableReadTextLiteral } from '../shared/tableReadSql';
import type { NetworkTransferCompareScope } from '../shared/transferCompareScope';
import { captureDataCompareSelection, dataCompareSelectionStamp, restoreDataCompareSelection } from './dataCompareSelectionEvidence';
import { batchSyncRequestStamp, captureBatchSyncSelection, createBatchSyncCandidates } from './batchSyncRetainedSelection';
import { randomUUID } from 'node:crypto';
import type { CellValue, TaskEvent } from '../shared/contracts';
import { batchSyncActionsForPair, batchSyncApplySchema, batchSyncConfirmation, batchSyncPreviewRow, batchSyncTargetColumn, createBatchPreviewMatcher, requireBatchSyncFilterScope, requireBatchSyncSelection, selectBatchSyncGroups, type BatchSyncPreview } from '../shared/dataCompareBatchSync';
import type { DataSyncSqlReviewInput } from '../shared/dataSyncSqlReview';
import { dataSyncSqlReviewText } from '../shared/dataSyncSqlReviewText';
import { displayServerCompareValue } from '../shared/dataCompareValues';
import { mysqlBatchSyncPreviewSchema } from '../shared/mysqlBatchSync';
import { mysqlDataCompareSchema, mysqlDataCompareZh as text, mysqlDataSyncZh } from '../shared/mysqlDataCompare';
import { postgresDataCompareLimits as limits, postgresDataSyncLimits as syncLimits,
  postgresDataSyncPreviewSchema, postgresDataSyncApplySchema, type PostgresDataSyncPreview, type PostgresDataCompareEndpoint as Endpoint, type PostgresDataCompareInput as Input } from '../shared/postgresDataCompare';
import { execute, type ManagedConnection } from './connection';
import { identifier, qualified } from './sql';
import { compareMappedTableData, compareTableData, tableCompareKeyScope, tableDataKey, type TableCompareKeyScope, type TableDataSnapshot } from './tableDataDifferences';
import { MysqlCompareBudgetError, readMysqlCompareKeys, readMysqlCompareRows, type MysqlCompareContext } from './mysqlCompareRows';
import { applyMysqlDataSyncGroups, mysqlMappedSyncSupported, mysqlSyncSupported, mysqlSyncFieldLayout, readMysqlSyncTarget,
  reviewMysqlSyncGroup, type MysqlSyncEvidence, type MysqlSyncGroup, type MysqlSyncRow, type MysqlSyncTarget } from './mysqlDataSync';

interface QueryContext {
  managed: ManagedConnection;
  checkCancelled(): void;
  commandStarted(): () => void;
}
type Context = MysqlCompareContext;
type SnapshotRead = <T>(read: (context: Context) => Promise<T>) => Promise<T>;
interface CompareSnapshot extends TableDataSnapshot {
  originals?: { columns: TableDataSnapshot['columns']; rows: TableDataSnapshot['rows'] };
}
interface ReadSnapshot {
  filtered: CompareSnapshot;
  readKeys(scope: TableCompareKeyScope, keys: readonly string[]): Promise<CompareSnapshot | undefined>;
}
type Scope = { owner: string; connectionRevision: number };
interface SyncRecord extends Scope {
  id: string; expires: number; source: Endpoint; target: Endpoint; evidence: MysqlSyncEvidence;
  selectionStamp: string;
  preview?: { report: PostgresDataSyncPreview; rows: MysqlSyncRow[] };
}
interface BatchRecord extends Scope {
  report: BatchSyncPreview<CellValue>; expires: number; sourceId: string; groups: MysqlSyncGroup[];
  requestStamp: string;
}
interface Work {
  input: { source: { connectionId: string }; target: { connectionId: string } }; childId?: string; stop?: Promise<void>; cancelled: boolean; timedOut: boolean; done: Promise<void>;
}
interface Host {
  run<T>(connectionId: string, taskId: string, action: (context: Context) => Promise<T>, write?: { targets: Endpoint[]; commitProtected(): boolean }): Promise<T>;
  cancel(taskId: string): Promise<void>;
}
const scope = ' WHERE BINARY TABLE_SCHEMA = BINARY ? AND BINARY TABLE_NAME = BINARY ?';

function mysqlBatchSyncSelectionStamp(evidence: MysqlSyncEvidence) {
  const { serverIdentity, definitionDigest } = evidence.metadata;
  return dataCompareSelectionStamp('', mysqlSyncFieldLayout(evidence), [serverIdentity, definitionDigest]);
}

async function query<T = Record<string, unknown>[]>(context: QueryContext, sql: string, params: string[] = []) {
  const end = context.commandStarted();
  try { const result = await execute<T>(context.managed, sql, params); context.checkCancelled(); return result.rows; }
  finally { end(); }
}

export async function mysqlCompareCatalogue(context: QueryContext, database?: string, table?: string): Promise<string[]> {
  if (database && table) return (await describe(context, { database, table }, true)).columns.map(column => column.name);
  const rows = database
    ? await query<{ name: string }[]>(context, `SELECT t.TABLE_NAME AS name FROM information_schema.TABLES t
      WHERE BINARY t.TABLE_SCHEMA = BINARY ? AND t.TABLE_TYPE = 'BASE TABLE' AND t.ENGINE = 'InnoDB'
      ORDER BY t.TABLE_NAME LIMIT 10001`, [database])
    : await query<{ name: string }[]>(context, `SELECT SCHEMA_NAME AS name FROM information_schema.SCHEMATA
      WHERE LOWER(SCHEMA_NAME) NOT IN ('mysql','information_schema','performance_schema','sys')
      ORDER BY SCHEMA_NAME LIMIT 10001`);
  if (rows.length > 10000) throw Error('比较目录超过显示预算');
  return rows.map(row => row.name);
}

/** 整数显示宽度不影响值的取值范围。ZEROFILL 仍保留原声明，枚举字面量不改写。 */
function declaration(value: string) {
  return /\bzerofill\b/i.test(value) ? value : value.replace(/^(tinyint|smallint|mediumint|int|bigint)\(\d+\)/i, '$1');
}

async function describe(context: QueryContext, target: Pick<Endpoint, 'database' | 'table'>, custom = false) {
  const params = [target.database, target.table];
  const tables = await query<{ engine: string; kind: string }[]>(context,
    'SELECT ENGINE AS engine, TABLE_TYPE AS kind FROM information_schema.TABLES' + scope, params);
  if (tables.length !== 1 || tables[0].kind !== 'BASE TABLE' || tables[0].engine?.toLowerCase() !== 'innodb')
    throw Error('比较需要两张可读取的 InnoDB 普通表');
  const columns = await query<{ name: string; type: string; dataType: string }[]>(context,
    'SELECT COLUMN_NAME AS name, COLUMN_TYPE AS type, DATA_TYPE AS dataType FROM information_schema.COLUMNS' +
    scope + ' ORDER BY BINARY COLUMN_NAME LIMIT 1025', params);
  const keys = custom ? [] : await query<{ name: string; prefix: string | null }[]>(context,
    'SELECT COLUMN_NAME AS name, SUB_PART AS prefix FROM information_schema.STATISTICS' + scope +
    " AND INDEX_NAME = 'PRIMARY' ORDER BY SEQ_IN_INDEX LIMIT 1025", params);
  if (!columns.length || columns.length > 1024 || (!custom && !keys.length) || keys.some(key => key.prefix !== null || !columns.some(col => col.name === key.name)))
    throw Error('两侧须有可完整读取的列和非前缀主键');
  return { columns, keys: keys.map(key => key.name) };
}

/** 先验目录，实际读取持有元数据锁，再复核原目录，防止混入并发 DDL。 */
async function readTable(context: Context, target: Endpoint, filter: Input['filter'], mapping: Input['mapping'], side: CompareSide,
  captureOriginals: boolean, range?: NetworkTransferCompareScope['targetRange']): Promise<ReadSnapshot> {
  const before = await describe(context, target, !!mapping);
  const columns = mapping ? mappedColumns(before.columns, mapping, side) : before.columns;
  const keys = mapping ? mappedKeyNames(mapping, side) : before.keys;
  const params: string[] = [];
  let where = '';
  if (range === 'keys') where = ' WHERE FALSE';
  else if (typeof range === 'object') {
    const condition = buildTableFilterSql(before, range.rules, range.mode, range.group, tableReadTextLiteral).where;
    if (!condition) throw Error('传输比较需要已启用的筛选条件');
    where = ' WHERE ' + condition;
  } else if (filter?.text) {
    const column = compareFilterColumn(filter, side);
    if (!before.columns.some(item => item.name === column)) throw Error((side === 'source' ? '左侧' : '右侧') + '表缺少筛选列「' + column + '」');
    where = ' WHERE LOCATE(CAST(? AS BINARY), CAST(CONVERT(' + identifier(column) + ' USING utf8mb4) AS BINARY)) > 0';
    params.push(filter.text);
  }
  const project = (rows: Awaited<ReturnType<typeof readMysqlCompareRows>>, originals: boolean): CompareSnapshot => ({ keys,
    columns: columns.map(({ name, type }) => ({ name, type: declaration(type) })),
    rows: rows.map(row => columns.map(column => row[column.name])),
    ...(originals ? { originals: { columns: before.columns.map(({ name, type }) => ({ name, type })),
      rows: rows.map(row => before.columns.map(column => row[column.name])) } } : {}) });
  // 未筛选的映射比较优先保留目标全行。只有预算不足才降级为原投影的只读结果。
  let originals = captureOriginals && !where;
  let values: Awaited<ReturnType<typeof readMysqlCompareRows>>;
  try { values = await readMysqlCompareRows(context, target, originals ? before.columns : columns, where, params); }
  catch (reason) {
    if (!originals || !(reason instanceof MysqlCompareBudgetError)) throw reason;
    originals = false;
    values = await readMysqlCompareRows(context, target, columns);
  }
  const after = await describe(context, target, !!mapping);
  if (JSON.stringify(before) !== JSON.stringify(after)) throw Error('读取期间表结构已变化，请重新比较');
  return { filtered: project(values, originals), async readKeys(scope, lookupKeys) {
    try {
      const rows = await readMysqlCompareKeys(context, target, captureOriginals ? before.columns : columns, lookupKeys, scope);
      const types = lookupKeys.map(name => columns.find(column => column.name === name)!.type);
      const identify = (row: typeof rows[number]) => tableDataKey(lookupKeys.map(name => row[name]), types);
      const found = new Set(rows.map(identify));
      if (values.every(row => found.has(identify(row)))) return project(rows, captureOriginals);
    } catch (reason) {
      if (!(reason instanceof MysqlCompareBudgetError)) throw reason;
      context.checkCancelled();
    }
  } };
}

/** 每个配置使用独占读连接。同一配置的两库可共享一个 InnoDB 读视图。 */
export class MysqlDataCompareTasks {
  private sync?: SyncRecord;
  private batch?: BatchRecord;
  private readonly active = new Map<string, Work>();
  constructor(private readonly host: Host, private readonly emit: (event: TaskEvent) => void) {}
  has(id: string) { return this.active.has(id); }

  private async withCompareTask<T>(input: Work['input'] & { taskId: string }, read: (work: Work, check: () => void) => Promise<T>) {
    if (this.active.has(input.taskId) || this.active.size >= 4) throw Error('MySQL／MariaDB 比较任务繁忙或编号重复');
    let finish!: () => void;
    const work: Work = { input, cancelled: false, timedOut: false, done: new Promise<void>(resolve => { finish = resolve; }) };
    this.sync = undefined;
    this.batch = undefined;
    this.active.set(input.taskId, work);
    const check = () => { if (work.cancelled) throw Error(work.timedOut ? text.timeout : text.cancelled); };
    const timer = setTimeout(() => {
      work.timedOut = true;
      void this.cancel(input.taskId).catch(() => undefined);
    }, limits.timeoutMs);
    timer.unref();
    try {
      this.emit({ taskId: input.taskId, status: 'running', progress: 0, message: text.running });
      const result = await read(work, check);
      check();
      return result;
    } catch (reason) {
      await work.stop;
      check();
      throw reason;
    } finally { clearTimeout(timer); this.active.delete(input.taskId); finish(); }
  }

  /** 两侧各使用一次 InnoDB 一致读。同一连接的两个库也可以共享原快照。 */
  private withCompareSnapshots<T>(work: Work, check: () => void,
    run: (compare: (input: Input, capture: boolean) => ReturnType<MysqlDataCompareTasks['readPair']>, target: SnapshotRead) => Promise<T>) {
    const shared = work.input.source.connectionId === work.input.target.connectionId;
    const onChild = async <T>(childId: string, action: () => Promise<T>) => {
      check();
      const previous = work.childId;
      work.childId = childId;
      try { return await action(); }
      finally { work.childId = previous; }
    };
    const open = <T>(endpoint: { connectionId: string }, read: (snapshot: SnapshotRead) => Promise<T>) => {
      const childId = randomUUID();
      return onChild(childId, () => this.host.run(endpoint.connectionId, childId, async context => {
        await query(context, "SET SESSION time_zone = '+00:00'");
        await query(context, 'SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
        await query(context, 'START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY');
        const result = await read(action => onChild(childId, () => action(context)));
        check();
        await query(context, 'COMMIT');
        return result;
      }));
    };
    return open(work.input.source, source => {
      const read = (target: SnapshotRead) => run((input, capture) => this.readPair(input, check, capture, source, target, shared), target);
      return shared ? read(source) : open(work.input.target, read);
    });
  }

  /** 读取和按命中键回查均使用调用者持有的原快照。 */
  private async readPair(input: Input, check: () => void, capture: boolean, source: SnapshotRead, target: SnapshotRead, shared: boolean) {
    let metadata: MysqlSyncTarget | undefined;
    const filtered = !!input.filter?.text, captureRight = capture && !input.summaryOnly;
    const captureTarget = async (context: Context, snapshot: CompareSnapshot) => {
      if (!captureRight || input.mapping && !snapshot.originals) return;
      // 写权限或目标目录无法核验时仍保留只读比较。取消必须按原任务传播。
      try {
        const candidate = await readMysqlSyncTarget(context, input.target);
        const names = snapshot.columns.map(column => column.name);
        if (input.mapping ? mysqlMappedSyncSupported(candidate.source, names) : mysqlSyncSupported(candidate.source, names, snapshot.keys)) metadata = candidate;
      } catch { context.checkCancelled(); check(); }
    };
    const transferScope = input.transferScope;
    const a = await source(context => readTable(context, input.source, input.filter, input.mapping, 'source', false, transferScope?.sourceFilter));
    const b = await target(context => readTable(context, input.target, input.filter, input.mapping, 'target', captureRight && !!input.mapping, transferScope?.targetRange));
    let left = a.filtered, right = b.filtered;
    let matched = false;
    const keys = filtered || transferScope && transferScope.targetRange !== 'all'
      ? tableCompareKeyScope(left, right, !!input.mapping, 'MySQL／MariaDB') : undefined;
    if (transferScope && transferScope.targetRange !== 'all') {
      // 回查目标真实同键行，同时保留替换范围内没有来源的记录。
      const complete = keys && await target(() => b.readKeys(keys.values, keys.rightKeys));
      if (!complete) throw Error('MySQL／MariaDB 无法完整核对本次传输的目标范围');
      right = complete;
    } else if (keys) {
      const completeSource = await source(() => a.readKeys(keys.values, a.filtered.keys));
      const completeTarget = completeSource && await target(() => b.readKeys(keys.values, keys.rightKeys));
      if (completeSource && completeTarget) {
        left = completeSource; right = completeTarget; matched = true;
      }
    }
    if (!filtered || matched) await target(context => captureTarget(context, right));
    check();
    const rows: MysqlSyncRow[] = [];
    const collect: Parameters<typeof compareTableData>[4] = metadata ? (after, before, position) => {
      rows.push({ before: position === undefined ? undefined : right.originals?.rows[position] ?? before, after });
    } : undefined;
    const result = input.mapping ? compareMappedTableData(left, right, shared, 'MySQL／MariaDB', input.mapping, collect) :
      compareTableData(left, right, shared, 'MySQL／MariaDB', collect);
    if (filtered) result.filterScope = matched ? 'either-side' : 'independent';
    const evidence = metadata && rows.length ? { metadata, columns: right.columns.map(column => column.name), rows,
      ...(right.originals ? { mapped: { keys: right.keys, originals: right.originals.columns } } : {}) } : undefined;
    return { result, evidence };
  }

  async compare(raw: Input, scope?: Scope) {
    const input = mysqlDataCompareSchema.parse(raw);
    const { previousSelection } = input;
    const previous = this.previousSelection(previousSelection, scope);
    const { result, evidence } = await this.withCompareTask(input, (work, check) =>
      this.withCompareSnapshots(work, check, compare => compare(input, !!scope && !input.readOnly)));
    if (input.summaryOnly) return { ...result, differences: [] };
    return this.rememberSync(result, evidence, input, JSON.stringify([input.source, input.target, input.filter, input.mapping]), previous, scope);
  }

  /** 目标原行由 InnoDB 快照读取，SQLite 来源只提供冻结的存储值。 */
  async compareSqlite(input: SqliteNetworkSyncSource, scope: Scope, match?: SqliteNetworkMatch) {
    const { compare, rows } = input;
    const { connectionId, database, table } = compare.network;
    const target = { connectionId, database, table }, source = compare.sqlite;
    const previous = this.previousSelection(compare.previousSelection, scope);
    const prepared = await this.withCompareTask({ source: target, target, taskId: compare.taskId }, (work, check) =>
      this.withCompareSnapshots(work, check, (_, read) => read(async context => {
        const readRange = match ? sqliteNetworkLookupRange(compare) : undefined;
        const data = await readTable(context, target, undefined, compare.mapping, 'target', true, readRange);
        const codecs = data.filtered.columns.map(column => mysqlSqliteSyncCodec(column.type));
        const metadata = await readMysqlSyncTarget(context, target).catch(() => { context.checkCancelled(); check(); return undefined; });
        const columns = data.filtered.columns.map(column => column.name);
        if (!metadata || !mysqlMappedSyncSupported(metadata.source, columns)) return;
        const resolved = match ? await matchSqliteNetworkRows(rows, data.filtered, compare.mapping, codecs, check, data.readKeys,
          keys => match.readSource(keys)) : { source: rows, target: data.filtered };
        if (!resolved?.target.originals) return;
        const snapshot = resolved.target;
        const compared = compareSqliteSourceToNetwork(resolved.source, snapshot, compare.mapping, codecs, check);
        if (!compared) return;
        const original = resolved.target.originals;
        const evidence: MysqlSyncEvidence | undefined = compared.rows && { metadata, columns,
          mapped: { keys: snapshot.keys, originals: original.columns }, rows: compared.rows.map(({ position, after }) => ({
            before: position === undefined ? undefined : original.rows[position], after,
          })) };
        return { output: { ...compared.output, ...sqliteNetworkResultRange(compare, compared.output.counts) }, evidence };
      })));
    if (!prepared) return;
    return this.rememberSync(prepared.output, prepared.evidence, { source, target, previousSelection: compare.previousSelection },
      JSON.stringify([source, target, compare.mapping, compare.filters, compare.keysFrom]), previous, scope);
  }

  private previousSelection(previousSelection: Input['previousSelection'], scope?: Scope) {
    const prior = this.sync;
    return previousSelection && prior && scope && prior.id === previousSelection.snapshotId &&
      prior.owner === scope.owner && prior.connectionRevision === scope.connectionRevision && prior.expires > Date.now()
      ? captureDataCompareSelection(previousSelection, prior.selectionStamp, prior.evidence.rows, mysqlSyncFieldLayout(prior.evidence)) : undefined;
  }

  private rememberSync<T>(result: T, evidence: MysqlSyncEvidence | undefined, input: Pick<Input, 'source' | 'target' | 'previousSelection'>,
    configuration: string, previous: ReturnType<MysqlDataCompareTasks['previousSelection']>, scope?: Scope) {
    if (!scope || !evidence) return result;
    const id = randomUUID();
    const layout = mysqlSyncFieldLayout(evidence);
    const { metadata } = evidence;
    const selectionStamp = dataCompareSelectionStamp(configuration, layout,
      [metadata.serverIdentity, metadata.definitionDigest]);
    this.sync = { ...scope, id, expires: Date.now() + syncLimits.lifetimeMs, source: input.source, target: input.target, evidence, selectionStamp };
    setTimeout(() => { if (this.sync?.id === id) this.sync = undefined; }, syncLimits.lifetimeMs).unref();
    return { ...result, syncSnapshotId: id, syncUpdateFields: layout.writableFields,
      ...(input.previousSelection ? { restoredSelection: restoreDataCompareSelection(previous, selectionStamp, evidence.rows) } : {}) };
  }

  async previewBatch(raw: unknown, scope: Scope): Promise<BatchSyncPreview<CellValue> | null> {
    const input = mysqlBatchSyncPreviewSchema.parse(raw);
    const requestStamp = batchSyncRequestStamp(input.source, input.target, input.pairs, input.actions, input.differenceIds);
    const prior = this.batch, { previousSelection } = input;
    const previous = previousSelection && prior?.report.previewId === previousSelection.previewId && prior.requestStamp === requestStamp &&
      prior.owner === scope.owner && prior.connectionRevision === scope.connectionRevision && prior.expires > Date.now()
      ? captureBatchSyncSelection(previousSelection, prior.report.tables, index => {
        const group = prior.groups[index];
        return { stamp: mysqlBatchSyncSelectionStamp(group.evidence), rows: group.rows };
      }) : undefined;
    const prepared = await this.withCompareTask(input, (work, check) => this.withCompareSnapshots(work, check, async compare => {
      const groups: MysqlSyncGroup[] = [], tables: BatchSyncPreview<CellValue>['tables'] = [];
      const counts = { insert: 0, update: 0, delete: 0 };
      const actions = { 'source-only': 'insert', 'target-only': 'delete', different: 'update' } as const;
      const candidates = createBatchSyncCandidates(input.windowOffset, previous);
      const matches = createBatchPreviewMatcher<CellValue>(input.candidateFilter, value => displayServerCompareValue(value, 'mysql'));
      const candidateTables = new Set<string>();
      for (const [pairIndex, pair] of input.pairs.entries()) {
        const allowed = batchSyncActionsForPair(input.actions, pair.syncActions);
        if (!allowed.length) continue;
        const target = { ...input.target, table: pair.target };
        const { result, evidence } = await compare({
          source: { ...input.source, table: pair.source }, target, taskId: input.taskId, mapping: pair.mapping, filter: pair.filter,
        }, true);
        const table = qualified(target.database, target.table);
        if (pair.filter) requireBatchSyncFilterScope(table, result.filterScope);
        const exact = locateBatchDifferences(input.differenceIds?.[pairIndex], pair, result);
        const tableCounts = { insert: 0, update: 0, delete: 0 };
        const rows: MysqlSyncGroup['rows'] = [], details: BatchSyncPreview<CellValue>['tables'][number]['rows'] = [];
        const columns = result.columns.map(column => column.name);
        const fieldLayout = evidence && mysqlSyncFieldLayout(evidence);
        const include = candidates.forTable(table, evidence ? mysqlBatchSyncSelectionStamp(evidence) : '');
        for (const [index, difference] of result.differences.entries()) {
          const action = actions[difference.kind];
          if (!allowed.includes(action) || exact && !exact.has(index)) continue;
          const row = evidence?.rows[index];
          if (!row) throw Error('右侧表不能生成同步证据：' + table);
          candidateTables.add(table);
          const inSearch = matches(table, action, difference.key, difference.cells, cell => batchSyncTargetColumn(columns, cell.column, pair.mapping));
          const detail = include(row, inSearch, () => batchSyncPreviewRow(action, difference, columns, row, pair.mapping, fieldLayout, exact?.get(index)));
          if (!detail) continue;
          tableCounts[action]++; counts[action]++;
          rows.push(row); details.push(detail);
        }
        if (evidence && rows.length) {
          groups.push({ target, rows, evidence: { ...evidence, rows: [] } });
          tables.push({ table, confirmation: table, counts: tableCounts, rows: details });
        }
      }
      const window = candidates.range();
      assertDifferencePreview(input.differenceIds, tables, window);
      if (!groups.length && !window && !input.candidateFilter && !previousSelection) return null;
      const confirmation = batchSyncConfirmation(tables.map(table => table.confirmation));
      const report = { previewId: randomUUID(), confirmation, counts, tables, ...(window ? { window } : {}),
        ...(window || input.candidateFilter ? { candidateTables: [...candidateTables] } : {}),
        ...(previousSelection ? { restoredSelection: candidates.restoredSelection() } : {}) };
      return { groups, report };
    }));
    if (!prepared) return null;
    const { groups, report } = prepared;
    if (!groups.length) return report;
    this.batch = { ...scope, expires: Date.now() + syncLimits.lifetimeMs, sourceId: input.source.connectionId, groups, report, requestStamp };
    setTimeout(() => { if (this.batch?.report.previewId === report.previewId) this.batch = undefined; }, syncLimits.lifetimeMs).unref();
    return report;
  }

  private requireSync(scope: Scope, id: string) {
    const record = this.sync;
    if (!record || record.id !== id || record.owner !== scope.owner || record.connectionRevision !== scope.connectionRevision ||
        record.expires <= Date.now() || this.active.size) throw Error(mysqlDataSyncZh.stale);
    return record;
  }

  preview(raw: unknown, scope: Scope): PostgresDataSyncPreview {
    const input = postgresDataSyncPreviewSchema.parse(raw), record = this.requireSync(scope, input.snapshotId);
    record.preview = undefined;
    const { evidence } = record;
    const rows = selectDataSyncRows(evidence.rows, input.selected, input.updateFields, mysqlSyncFieldLayout(evidence), syncLimits.bytes);
    const counts = { insert: 0, update: 0, delete: 0 };
    for (const row of rows) counts[!row.before ? 'insert' : !row.after ? 'delete' : 'update']++;
    const report = { previewId: randomUUID(), confirmation: qualified(record.target.database, record.target.table), counts };
    record.preview = { report, rows };
    return report;
  }

  /** 只领取一次原预览。任务登记保护提交边界，连接断开等待实际事务终态。 */
  async apply(raw: unknown, scope: Scope, target: Endpoint) {
    const input = postgresDataSyncApplySchema.parse(raw), record = this.requireSync(scope, input.snapshotId);
    const preview = record.preview;
    if (!preview || preview.report.previewId !== input.previewId || preview.report.confirmation !== input.confirmation ||
        JSON.stringify(record.target) !== JSON.stringify(target)) throw Error(mysqlDataSyncZh.stale);
    this.sync = undefined;
    return this.write(input.taskId, [{ target, evidence: record.evidence, rows: preview.rows }]);
  }

  /** 批次预览只能由原窗口对原连接领取一次，数据库与目标表均来自冻结快照。 */
  async applyBatch(raw: unknown, scope: Scope, targetConnectionId: string) {
    const input = batchSyncApplySchema.parse(raw), record = this.requireBatch(scope, input.previewId);
    if (record.groups[0].target.connectionId !== targetConnectionId) throw Error(mysqlDataSyncZh.stale);
    const selection = requireBatchSyncSelection(record.report.tables, input.selected, input.updateFields);
    if (selection.confirmation !== input.confirmation) throw Error(mysqlDataSyncZh.stale);
    const groups = selectBatchSyncGroups(record.groups, selection, group => mysqlSyncFieldLayout(group.evidence));
    this.batch = undefined;
    return this.write(input.taskId, groups);
  }

  private requireBatch(scope: Scope, previewId: string) {
    const record = this.batch;
    if (!record || record.report.previewId !== previewId || record.owner !== scope.owner ||
        record.connectionRevision !== scope.connectionRevision || record.expires <= Date.now() || this.active.size)
      throw Error(mysqlDataSyncZh.stale);
    return record;
  }

  /** 只编译原窗口所选记录，预览仍可用于提交。 */
  reviewSql(input: DataSyncSqlReviewInput, scope: Scope, snapshotId: string) {
    if (input.mode === 'batch') {
      const record = this.requireBatch(scope, input.previewId);
      const selection = requireBatchSyncSelection(record.report.tables, input.selected, input.updateFields);
      const groups = selectBatchSyncGroups(record.groups, selection, group => mysqlSyncFieldLayout(group.evidence));
      return dataSyncSqlReviewText(groups[0].target.database, groups.map(reviewMysqlSyncGroup));
    }
    const { target, evidence, preview } = this.requireSync(scope, snapshotId);
    if (!preview || preview.report.previewId !== input.previewId) throw Error(mysqlDataSyncZh.stale);
    return dataSyncSqlReviewText(target.database, [reviewMysqlSyncGroup({ target, evidence, rows: preview.rows })]);
  }

  private async write(taskId: string, groups: MysqlSyncGroup[]) {
    let committing = false, receipt: Awaited<ReturnType<typeof applyMysqlDataSyncGroups>> | undefined;
    const targets = groups.map(group => group.target);
    try {
      await this.host.run(targets[0].connectionId, taskId, async context => {
        receipt = await applyMysqlDataSyncGroups(context, groups, () => { committing = true; });
      }, { targets, commitProtected: () => committing });
      return receipt!;
    } catch (reason) {
      if (receipt) return { ...receipt, message: receipt.message + '，连接收尾异常，请核对资源' };
      throw reason;
    }
  }

  async cancel(id: string) {
    const work = this.active.get(id);
    if (!work) return;
    work.cancelled = true;
    if (work.childId) work.stop ??= this.host.cancel(work.childId);
    try { await work.stop; }
    finally { await work.done; }
  }

  async close(connectionId?: string) {
    if (!connectionId || this.sync && [this.sync.source.connectionId, this.sync.target.connectionId].includes(connectionId)) this.sync = undefined;
    if (!connectionId || this.batch && [this.batch.sourceId, this.batch.groups[0].target.connectionId].includes(connectionId)) this.batch = undefined;
    const results = await Promise.allSettled([...this.active].filter(([, work]) => !connectionId ||
      [work.input.source.connectionId, work.input.target.connectionId].includes(connectionId)).map(([id]) => this.cancel(id)));
    const failed = results.find(result => result.status === 'rejected');
    if (failed?.status === 'rejected') throw failed.reason;
  }
}
