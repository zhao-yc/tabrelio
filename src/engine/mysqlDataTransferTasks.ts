import { randomBytes, randomUUID } from 'node:crypto';
import type { ResultSetHeader } from 'mysql2';
import type { MysqlDataTransferCheckpoint, MysqlTransferDataOutcome } from '../shared/dataTransferReceipt';
import { createsMysqlDataTransferTable, isMysqlDataTransferExistingTableMode, isMysqlDataTransferPrimaryMode, isMysqlDataTransferReplacement,
  mysqlDataTransferApplySchema, mysqlDataTransferLimits as limits, mysqlDataTransferPreviewSchema, mysqlDataTransferTableContents, mysqlDataTransferTargetNames,
  type MysqlDataTransferEndpoint, type MysqlDataTransferPreviewInput,
  type MysqlDataTransferPreview, type MysqlDataTransferResult } from '../shared/mysqlDataTransfer';
import { assertTransferJsonVersion, matchesTransferDefinition, mysqlDataTransferServerSeries, orderTransferTables, readTransferAutoIncrement, readTransferRows, readTransferTable, relocateTransferTables, transferAddForeignKeysSql, transferCreateSql, transferDestination,
  transferInsertSql, transferRowsWhere, writeTransferRows,
  type TransferContext, type TransferRows, type TransferTable } from './mysqlDataTransfer';
import { appendTransferSummary, readExistingTransferTargets, selectTransferSourceColumns, transferWriteOperation,
  type ExistingTransferTarget } from './mysqlDataTransferExisting';
import { planTransferForeignKeyChecks, setTransferForeignKeyChecks } from './mysqlDataTransferIntegrity';
import { bindTransferBatchParentAliases, readExistingTransferParents, readTransferTableId } from './mysqlDataTransferParents';
import { assertTransferReplacementBoundary, readReplacementTargetRows, transferDeleteSql } from './mysqlDataTransferReplace';
import { MysqlDataTransferStaging } from './mysqlDataTransferStaging';
import { assertTransferMergeBoundary, newTransferMergeBudget, planTransferMerge, readTransferMergeTarget, transferMergeFacts, transferMergeKey,
  transferMergeSourceKey, transferMergeUpdateSql, verifyTransferMergeTarget, writeTransferMergeRows } from './mysqlDataTransferMerge';
import { qualified } from './sql';
import { structureTaskQuery, type StructureTaskContext } from './structureDefinition';
import { requireInnoDbStrictMode } from './schemaCompareRowFormat';
import { lockTransferViews, planTransferViews, readTransferViews, ViewProjectionError, writeTransferView, type TransferViewSource } from './mysqlDataTransferViews';
import { assertTransferTriggerCompilations, assertTransferTriggerTargetsEmpty, preflightTransferTriggers, readTransferTriggers,
  TriggerCompilationError, writeTransferTrigger, type TransferTriggerSource } from './mysqlDataTransferTriggers';

interface Plan {
  request: MysqlDataTransferPreviewInput; definitions: TransferTable[]; destinations: TransferTable[]; stamp: string;
  deferred: Map<string, Set<string>>;
  checks: ReturnType<typeof planTransferForeignKeyChecks>;
  viewSource: TransferViewSource;
  views: Awaited<ReturnType<typeof planTransferViews>>['views'];
  viewDependencies: Awaited<ReturnType<typeof planTransferViews>>['dependencies'];
  triggers: TransferTriggerSource;
  triggerDestination?: Awaited<ReturnType<typeof preflightTransferTriggers>>;
  existing: (ExistingTransferTarget | undefined)[];
  sourceSnapshot?: { key: Buffer; rows: (TransferRows | undefined)[] };
  replacement: { index: number; table: TransferTable; where?: string; before: TransferRows }[];
  merge: Map<number, ReturnType<typeof transferMergeFacts>>;
  deferForeignKeyWrites: boolean;
  expires: number; revision: number; owner: string;
}
export interface MysqlTransferTargetPort {
  target<T>(endpoint: MysqlDataTransferEndpoint, taskId: string, action: (context: TransferContext) => Promise<T>,
    write?: { tables: string[]; protected(): boolean }): Promise<T>;
}
interface Ports extends MysqlTransferTargetPort {
  source<T>(endpoint: MysqlDataTransferEndpoint, signal: AbortSignal | undefined, action: (context: TransferContext) => Promise<T>): Promise<T>;
  checkpoint?(taskId: string, snapshot: MysqlDataTransferCheckpoint): void;
}
const endpointMatches = (left: MysqlDataTransferEndpoint, right: MysqlDataTransferEndpoint) =>
  left.connectionId === right.connectionId && left.database === right.database;
const tableLabel = (sourceName: string, name: string) => ({ name, ...(sourceName === name ? {} : { sourceName }) });
type Contents = ReturnType<typeof mysqlDataTransferTableContents>;
const writeLabel = (request: MysqlDataTransferPreviewInput, contents: Contents, sourceName: string, name: string) => {
  const content = contents.get(sourceName);
  return { ...tableLabel(sourceName, name), ...(request.tableContents && content && content !== 'syncViews' ? { content } : {}) };
};
/** 目标按外键排序后，按源表名重新查找各自的键策略。 */
function transferMergePlans(definitions: readonly TransferTable[], targets: readonly (ExistingTransferTarget | undefined)[], contents: Contents) {
  return definitions.flatMap((table, index) => {
    const mode = contents.get(table.name);
    const target = targets[index];
    return target && isMysqlDataTransferPrimaryMode(mode) ? [{ index, columns: planTransferMerge(table, target, mode) }] : [];
  });
}
function status(plan: Plan): MysqlDataTransferResult {
  const contents = mysqlDataTransferTableContents(plan.request);
  return { status: 'incomplete', tables: [...plan.destinations.map((table, i): MysqlDataTransferResult['tables'][number] => ({ ...writeLabel(plan.request, contents, plan.definitions[i].name, table.name),
    structure: plan.existing[i] ? 'existing' : 'pending', rows: null,
    ...(plan.deferred.has(table.name) ? { foreignKeys: 'pending' as const } : {}) })), ...plan.views.map(view => ({
      ...tableLabel(view.sourceName, view.name), kind: 'view' as const, structure: view.same ? 'existing' as const : 'pending' as const, rows: null,
    }))],
    ...(plan.triggers.definitions.length ? { triggers: plan.triggers.definitions.map(({ name, table }) => ({ name, table, status: 'pending' as const })) } : {}),
  };
}

/** 一次性预览保留目录、定义及待传输记录摘要，原始记录只在执行时写入加密暂存。 */
export class MysqlDataTransferTasks {
  private readonly previews = new Map<string, Plan>();
  private running = false;
  constructor(private readonly ports: Ports, private readonly now = Date.now) {}

  private prune() { for (const [id, plan] of this.previews) if (plan.expires <= this.now()) this.release(id, plan.owner); }
  release(id: string, owner: string) {
    const plan = this.previews.get(id);
    if (plan?.owner !== owner) return;
    plan.sourceSnapshot?.key.fill(0);
    this.previews.delete(id);
  }

  /** 分别核对目标已存在的表和准备创建的表，再按实际外键排序统一数据计划。 */
  private async prepareDestination(context: TransferContext, request: MysqlDataTransferPreviewInput,
    source: Awaited<ReturnType<MysqlDataTransferTasks['readSource']>>, existing: ExistingTransferTarget[]) {
    const { target } = request, names = mysqlDataTransferTargetNames(request);
    const ranks = new Map(request.tables.map((name, index) => [names.get(name)!, index]));
    const bySelection = (left: TransferTable, right: TransferTable) => ranks.get(left.name)! - ranks.get(right.name)!;
    const viewNames = (request.views ?? []).map(name => names.get(name)!);
    const creation = orderTransferTables([...source.relocated].sort(bySelection), target.database);
    const viewSync = request.content === 'syncViews';
    const creating = creation.definitions.length > 0 || viewNames.length > 0 && !viewSync;
    const planned = creating ? await transferDestination(context, target, creation.definitions, source,
      'create', request.source.database, viewNames, creation.deferred, request.collationMappings) : undefined;
    if (planned?.collationSelectionRequired) return { pendingCollations: planned };
    const existingTables = await bindTransferBatchParentAliases(context, target, existing.map(item => item.table).sort(bySelection));
    const current = !creating || existing.length ? await transferDestination(context, target, existingTables, source,
      viewSync ? 'syncViews' : 'writeExisting', undefined, viewSync ? viewNames : [], undefined, viewSync ? request.collationMappings : undefined) : undefined;
    if (current?.collationSelectionRequired) return { pendingCollations: current };
    const phase = planned ?? current;
    if (!phase) throw Error('缺少数据传输目标');
    const creations = planned?.tables ?? [];
    const order = orderTransferTables([...creations, ...existingTables], target.database);
    const creationParents = planned?.parents ?? [], existingParents = existing.length ? current?.parents ?? [] : [];
    return { destination: { ...phase, tables: order.definitions,
      stamp: planned && current ? JSON.stringify([planned.stamp, current.stamp]) : phase.stamp,
      parents: [...creationParents, ...existingParents] },
      deferred: creation.deferred, creations, cycle: order.deferred.size > 0, creationParents, existingParents };
  }

  /** 两侧均为专用连接；所有选中对象通过检查后才发布可确认的预览。 */
  async preview(input: unknown, revision: number, owner: string): Promise<MysqlDataTransferPreview> {
    const request = mysqlDataTransferPreviewSchema.parse(input);
    const contents = mysqlDataTransferTableContents(request), modes = [...contents.values()];
    const rangeReplace = modes.includes('replaceRange');
    const primaryMode = modes.some(isMysqlDataTransferPrimaryMode);
    const replacing = modes.some(isMysqlDataTransferReplacement);
    const viewSync = request.content === 'syncViews';
    const names = mysqlDataTransferTargetNames(request);
    this.prune();
    if (!owner || this.running || this.previews.size >= 8) throw Error('数据传输任务繁忙或预览已达上限');
    const reviewingTarget = replacing || primaryMode;
    const reviewingRows = reviewingTarget || !!request.sourceFilters?.length || !!request.tableContents;
    const snapshotKey = reviewingRows ? randomBytes(32) : undefined;
    this.running = true;
    try {
      const result = await this.ports.target(request.target, request.taskId, async target => {
        const sourceRows: (TransferRows | undefined)[] = [];
        const source = await this.readSource(request, target, snapshotKey ? { rows: sourceRows, previewKey: snapshotKey } : undefined);
        await structureTaskQuery(target, 'SET SESSION lock_wait_timeout = 10');
        if (reviewingTarget) {
          await structureTaskQuery(target, "SET SESSION time_zone = '+00:00'");
          await structureTaskQuery(target, target.managed.status.dialect === 'mysql' ? 'SET SESSION max_execution_time = 120000' : 'SET SESSION max_statement_time = 120');
          await structureTaskQuery(target, 'SET SESSION TRANSACTION ISOLATION LEVEL REPEATABLE READ');
          // MariaDB 在 READ ONLY 事务中拒绝 PREPARE CREATE TABLE，即使预览从不执行该语句。
          const compileDdl = modes.some(createsMysqlDataTransferTable) && source.definitions[0]?.dialect !== target.managed.status.dialect;
          await structureTaskQuery(target, 'START TRANSACTION WITH CONSISTENT SNAPSHOT, ' + (compileDdl ? 'READ WRITE' : 'READ ONLY'));
        }
        const writing = source.definitions.filter(table => isMysqlDataTransferExistingTableMode(contents.get(table.name)));
        const existing = writing.length ? await readExistingTransferTargets(target, request, writing, names, reviewingTarget) : [];
        const prepared = await this.prepareDestination(target, request, source, existing);
        if (prepared.pendingCollations) return { pendingCollations: prepared.pendingCollations, sourceVersion: source.definitions[0]?.version ?? source.viewSession!.version };
        const { destination, creations, deferred } = prepared;
        const { views, dependencies: viewDependencies } = await planTransferViews(target, request.source.database, request.target,
          source.viewSource, names, viewSync, { mappings: request.viewMappings, tablePairs: request.viewTablePairs, viewPairs: request.viewDependencyPairs,
            targetCollations: destination.collationRules, existingTargets: existing });
        const destinations = destination.tables;
        const triggerBlocked = source.triggers.dependencies.some(item => !item.target);
        const triggerDestination = request.includeTriggers && !triggerBlocked ?
          await preflightTransferTriggers(target, request.target, creations, source.triggers, destination.collationRules) : undefined;
        const sources = new Map(source.definitions.map(table => [names.get(table.name)!, table]));
        const definitions = destinations.map(table => sources.get(table.name)!);
        const sourceSnapshot = snapshotKey ? { key: snapshotKey, rows: definitions.map(table => sourceRows[request.tables.indexOf(table.name)]) } : undefined;
        const existingByName = new Map(existing.map(item => [item.table.name, item]));
        const targets = destinations.map(table => existingByName.get(table.name));
        assertTransferJsonVersion(destination.version, destinations.flatMap((table, index) => {
          const mode = contents.get(definitions[index].name);
          return mode === 'schema' ? [] : [mode === 'append' ? targets[index]!.write : table];
        }));
        let replacement: Plan['replacement'] = [];
        if (replacing && snapshotKey) {
          const filters = new Map(request.targetFilters?.map(condition => [condition.table, condition]));
          const entries = destinations.flatMap<{ index: number; table: TransferTable; where?: string }>((table, index) => {
            const mode = contents.get(definitions[index].name);
            if (!isMysqlDataTransferReplacement(mode)) return [];
            if (mode === 'replace') return [{ index, table, where: undefined }];
            const condition = filters.get(definitions[index].name);
            if (!condition) throw Error('目标表「' + table.name + '」缺少替换范围');
            return [{ index, table, where: transferRowsWhere(table, condition) }];
          });
          await assertTransferReplacementBoundary(target, request.target, entries.map(entry => entry.table), destinations);
          const before = await readReplacementTargetRows(target, request.target, entries, snapshotKey);
          replacement = entries.map((entry, index) => ({ ...entry, before: before[index] }));
        }
        const merged = transferMergePlans(definitions, targets, contents);
        const mergeFacts: Plan['merge'] = new Map();
        if (merged.length) {
          const budget = newTransferMergeBudget();
          for (const { index, columns: item } of merged) {
            const rows = await readTransferMergeTarget(target, request.target, item, source.mergeKeys.get(definitions[index].name)!, snapshotKey!, budget);
            if (rows.insertedRows && item.target.requiredForInsert)
              throw Error('合并将新增记录，表「' + item.target.table.name + '」的目标字段「' + item.target.requiredForInsert + '」没有默认值，必须映射');
            mergeFacts.set(index, transferMergeFacts(rows));
          }
          if ([...mergeFacts.values()].reduce((count, item) => count + item.before.records + item.insertedRows, 0) > limits.rows)
            throw Error('主键合并后的目标记录超过本次数据传输的行数上限');
          await assertTransferMergeBoundary(target, request.target, merged.map(item => item.columns), [...mergeFacts.values()]);
        }
        if (reviewingTarget) await structureTaskQuery(target, 'ROLLBACK');
        const cycle = prepared.cycle || destinations.some(table => table.foreignKeys.some(key =>
          key.parent.database === request.target.database && key.parent.table === table.name));
        // 条件替换和混合写入可能保留旧子行，必须回读其外键。循环写入也靠提交前的回读核对引用。
        const defer = modes.some(mode => mode !== 'schema') && (rangeReplace || cycle && (!primaryMode || new Set(modes).size > 1));
        const checks = defer || replacing && replacement.length !== destinations.length
          ? planTransferForeignKeyChecks(request.target, destinations, destination.parents) : [];
        return { definitions, destinations, sourceVersion: definitions[0]?.version ?? source.viewSession!.version, viewSource: source.viewSource, views, viewDependencies,
          triggers: source.triggers, triggerDestination, triggerBlocked,
          deferred, destination, checks, deferForeignKeyWrites: defer && checks.length > 0,
          existing: targets, sourceSnapshot, replacement, merged, mergeFacts };
      });
      if (result.pendingCollations) {
        snapshotKey?.fill(0);
        // 缺少映射时只返回目录候选，不签发任何可执行的预览。
        return { previewId: randomUUID(), expiresAt: new Date(this.now() + limits.ttlMs).toISOString(), sourceVersion: result.sourceVersion,
          targetVersion: result.pendingCollations.version, reusedParents: [], tables: [], foreignKeyStatements: [],
          verifyForeignKeysBeforeCommit: false, collationSelectionRequired: true, collationChoices: result.pendingCollations.collationChoices };
      }
      const { definitions, destinations, sourceVersion, views, viewSource, viewDependencies, triggers, triggerDestination, triggerBlocked, deferred, destination, checks,
        deferForeignKeyWrites, existing, sourceSnapshot, replacement, merged, mergeFacts } = result;
      const incompleteBindings = triggerBlocked || viewDependencies.some(dependency => !dependency.target);
      const comparedBindings = (kind: 'table' | 'view') => incompleteBindings ? [] : viewDependencies.flatMap(({ source, target, comparisonPair }) =>
        target && comparisonPair === kind ? [{ source: source.table, target: target.table }] : []);
      const pairedViewTables = comparedBindings('table'), pairedViewDependencies = comparedBindings('view');
      const tables: MysqlDataTransferPreview['tables'] = incompleteBindings ? [] : destinations.map((table, i) => {
        const facts = mergeFacts.get(i);
        const target = existing[i];
        const sql = target ? (facts && !facts.insertedRows ? '' : transferInsertSql(request.target, target.write, 1))
          : transferCreateSql(request.target, table, deferred.get(table.name));
        return { ...writeLabel(request, contents, definitions[i].name, table.name), sql };
      });
      if (!incompleteBindings && !views.some(view => view.blocked))
        tables.push(...views.filter(view => !view.same).map(view => ({ ...tableLabel(view.sourceName, view.name), kind: 'view' as const, sql: view.sql })));
      const comparedViews = viewSync && !incompleteBindings ? views.map(view => ({ ...tableLabel(view.sourceName, view.name), currentSql: view.currentSql!, desiredSql: view.sql, same: !!view.same,
        ...(view.blocked ? { blocked: view.blocked } : {}) })) : undefined;
      const foreignKeyStatements = incompleteBindings ? [] : destinations.flatMap(table => {
        const keys = deferred.get(table.name);
        return keys ? [{ name: table.name, sql: transferAddForeignKeysSql(request.target, table, keys) }] : [];
      });
      const triggerStatements = incompleteBindings ? [] : (triggerDestination?.definitions ?? [])
        .map(({ name, table, sql, mode, collation, databaseCollation }) => ({ name, table, sql, mode, collation, databaseCollation }));
      const deletes = replacement.flatMap(({ table, where, before }) => before.records
        ? [{ name: table.name, sql: transferDeleteSql(request.target, table, where) }] : []).reverse();
      const mergePreview = merged.map(({ index, columns: item }) => {
        const { matchedRows, insertedRows, retainedRows, skippedSourceRows } = mergeFacts.get(index)!;
        const updateSql = matchedRows ? transferMergeUpdateSql(request.target, item) : undefined;
        return { ...writeLabel(request, contents, definitions[index].name, item.target.table.name), matchedRows, insertedRows, retainedRows,
          ...(skippedSourceRows !== undefined ? { skippedSourceRows } : {}),
          keys: item.targetKeys.map(slot => item.target.table.columns[slot].name),
          ...(item.target.mapping.matchKey ? { matchKeyName: item.target.mapping.matchKey.name } : {}), ...(updateSql ? { updateSql } : {}) };
      });
      const sqlBytes = [...tables, ...foreignKeyStatements, ...triggerStatements, ...deletes].reduce((bytes, step) => bytes + Buffer.byteLength(step.sql), 0) +
        (mergePreview?.reduce((bytes, table) => bytes + Buffer.byteLength(table.updateSql ?? ''), 0) ?? 0);
      const reviewBytes = comparedViews?.reduce((bytes, view) => bytes + Buffer.byteLength(view.currentSql) + Buffer.byteLength(view.desiredSql), 0) ?? 0;
      if (sqlBytes + reviewBytes > limits.definitionBytes) throw Error('所选对象定义超过传输上限');
      const previewId = randomUUID(), expires = this.now() + limits.ttlMs;
      this.previews.set(previewId, { request, definitions, destinations, views, viewSource, viewDependencies, triggers, triggerDestination,
        deferred, checks, deferForeignKeyWrites, existing, sourceSnapshot, replacement, merge: mergeFacts, stamp: destination.stamp, expires, owner, revision });
      const filteredTables = new Set(request.sourceFilters?.map(item => item.table));
      return { previewId, expiresAt: new Date(expires).toISOString(), sourceVersion,
        targetVersion: destination.version, reusedParents: [...new Set(destination.parents.map(parent =>
          parent.database === request.target.database ? parent.table : parent.database + '.' + parent.table))], tables, foreignKeyStatements,
        ...(destination.collationChoices ? { collationChoices: destination.collationChoices } : {}),
        ...(request.collationMappings ? { collationMappings: request.collationMappings } : {}),
        ...(comparedViews ? { comparedViews } : {}),
        ...(pairedViewTables.length ? { pairedViewTables } : {}),
        ...(pairedViewDependencies.length ? { pairedViewDependencies } : {}),
        ...(request.views ? { viewDependencies: viewDependencies.filter(({ source }) => source.database !== request.source.database)
          .map(({ source, target }) => ({ source, ...(target ? { target } : {}) })) } : {}),
        ...(request.includeTriggers && !incompleteBindings ? { triggerStatements } : {}),
        ...(request.includeTriggers ? { triggerDependencies: triggers.dependencies.map(({ source, target }) => ({ source, ...(target ? { target } : {}) })) } : {}),
        ...(request.parentMappings ? { parentMappings: request.parentMappings } : {}),
        ...(existing.some(Boolean) ? { mappings: existing.flatMap(item => item ? [item.mapping] : []) } : {}),
        ...(mergePreview.length ? { merge: mergePreview } : {}),
        ...(sourceSnapshot && (filteredTables.size || request.tableContents) && !incompleteBindings ? {
          sourceSelection: destinations.flatMap((table, i) => {
            const summary = sourceSnapshot.rows[i];
            return summary ? [{ ...writeLabel(request, contents, definitions[i].name, table.name), rows: summary.records,
              filtered: filteredTables.has(definitions[i].name) }] : [];
          }),
        } : {}),
        verifyForeignKeysBeforeCommit: checks.length > 0, ...(replacement.length ? { replacement: {
          tables: replacement.map(({ index, table, before }) => ({ ...writeLabel(request, contents, definitions[index].name, table.name),
            sourceRows: sourceSnapshot!.rows[index]!.records, targetRows: before.records })),
          deletes,
        } } : {}) };
    } catch (error) {
      snapshotKey?.fill(0);
      throw error;
    } finally { this.running = false; }
  }

  private readSource(request: MysqlDataTransferPreviewInput, parent: StructureTaskContext,
    stage?: { rows: (TransferRows | undefined)[]; staging?: MysqlDataTransferStaging; expected?: TransferTable[]; previewKey?: Buffer }) {
    return this.ports.source(request.source, parent.managed.signal, async connection => {
      // 目标任务可取消；读取源端命令时也逐条核对父任务，禁止取消后转入建表。
      const context: TransferContext = { ...connection, checkCancelled: () => { parent.checkCancelled(); connection.checkCancelled(); } };
      const crossFamily = context.managed.status.dialect !== parent.managed.status.dialect;
      const mysql = context.managed.status.dialect === 'mysql';
      const crossVersion = mysqlDataTransferServerSeries(context.managed.status.version) !== mysqlDataTransferServerSeries(parent.managed.status.version);
      const seconds = stage?.staging || stage?.previewKey ? 120 : 15;
      await structureTaskQuery(context, mysql ? 'SET SESSION max_execution_time = ' + seconds * 1000 : 'SET SESSION max_statement_time = ' + seconds);
      await structureTaskQuery(context, 'SET SESSION lock_wait_timeout = 10');
      await structureTaskQuery(context, "SET SESSION time_zone = '+00:00'");
      await structureTaskQuery(context, 'SET SESSION TRANSACTION ISOLATION LEVEL REPEATABLE READ');
      await structureTaskQuery(context, 'START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY');
      const contents = mysqlDataTransferTableContents(request);
      const newTables = request.tables.filter(name => createsMysqlDataTransferTable(contents.get(name)));
      const viewSource = await readTransferViews(context, request.source.database, request.views ?? [], newTables, crossVersion, crossFamily);
      const viewSession = viewSource.definitions.length ? {
        dialect: context.managed.status.dialect, version: context.managed.status.version,
        mode: (await structureTaskQuery<{ mode: string }[]>(context, 'SELECT @@SESSION.sql_mode AS mode')).rows[0]?.mode,
      } : undefined;
      const definitions: TransferTable[] = [];
      const mergeKeys = new Map<string, Set<string>>();
      const budget = { rows: limits.rows as number, bytes: limits.bytes as number };
      const mappings = new Map(request.mappings?.map(mapping => [mapping.table, mapping]));
      const filters = new Map(request.sourceFilters?.map(filter => [filter.table, filter]));
      let definitionsBytes = 0;
      for (const name of request.tables) {
        const mode = contents.get(name);
        const creating = createsMysqlDataTransferTable(mode);
        // 先获取读取元数据锁，防止 SHOW CREATE 与本快照中的 SELECT 观察到不同定义。
        const source = qualified(request.source.database, name);
        await structureTaskQuery(context, 'SELECT 1 FROM ' + source + ' LIMIT 0');
        const table = await readTransferTable(context, request.source, name, {
          preserveTableOptions: creating, explicitEncoding: creating && crossVersion, portableSql: creating && crossFamily,
        });
        definitionsBytes += Buffer.byteLength(transferCreateSql(request.target, table));
        if (definitionsBytes > limits.definitionBytes) throw Error('所选表定义超过传输上限');
        if (stage?.expected) {
          const expected = stage.expected[definitions.length];
          if (table.autoIncrement !== expected?.autoIncrement)
            throw Error('来源表「' + name + '」的自增计数已变化，请重新预览');
          if (JSON.stringify(table) !== JSON.stringify(expected))
            throw Error('来源实例、表定义或会话模式已变化，请重新预览');
        }
        definitions.push(table);
        if (mode === 'schema') {
          stage?.rows.push(undefined);
          continue;
        }
        const condition = filters.get(table.name);
        const sourceWhere = condition ? transferRowsWhere(table, condition) : undefined;
        const mapping = mappings.get(table.name);
        const selected = selectTransferSourceColumns(table, mapping);
        const mergeKey = stage?.staging?.digestKey ?? stage?.previewKey;
        const primary = isMysqlDataTransferPrimaryMode(mode) ? transferMergeSourceKey(table, selected, mapping) : undefined;
        const observed = new Set<string>();
        const observe = primary && mergeKey ? (row: Parameters<typeof transferMergeKey>[1]) => {
          const key = transferMergeKey(mergeKey, row, primary);
          if (key === undefined) throw Error('来源表「' + name + '」的匹配键含 NULL，请调整来源筛选');
          if (observed.has(key)) throw Error('来源表「' + name + '」含重复匹配键，未生成传输预览');
          observed.add(key);
        } : undefined;
        if (observe) mergeKeys.set(name, observed);
        assertTransferJsonVersion(table.version, [selected]);
        const rows = stage?.staging ? await stage.staging.stage(context, request.source, selected, budget, sourceWhere, observe)
          : stage?.previewKey ? await readTransferRows(context, request.source, selected, budget, stage.previewKey, {
            where: sourceWhere, ...(observe ? { async accept(row) { observe(row); } } : {}),
          }) : undefined;
        if (rows && stage) {
          budget.rows -= rows.records; budget.bytes -= rows.bytes;
          stage.rows.push(rows);
        }
      }
      const creations = definitions.filter(table => createsMysqlDataTransferTable(contents.get(table.name)));
      const names = mysqlDataTransferTargetNames(request);
      const existing = new Set(definitions.filter(table => isMysqlDataTransferExistingTableMode(contents.get(table.name))).map(table => table.name));
      const relocated = creations.length ? relocateTransferTables(creations, names, request, existing) : [];
      const parents = creations.length ? await readExistingTransferParents(context, request.source, creations, undefined, false, crossFamily) : [];
      const triggers = request.includeTriggers ? await readTransferTriggers(context, request, creations, names,
        crossVersion, crossFamily, existing) : { definitions: [], dependencies: [] };
      // 自增计数不随 MVCC 快照冻结。暂存全部记录后仍须在源元数据锁内复核。
      if (stage?.staging) for (const table of definitions) {
        if (contents.get(table.name) !== 'schema' && table.autoIncrement && await readTransferAutoIncrement(context, request.source, table.name) !== table.autoIncrement)
          throw Error('读取期间来源表「' + table.name + '」的自增计数已变化，请重新预览');
      }
      await structureTaskQuery(context, 'ROLLBACK');
      return { definitions, parents, relocated, viewSource, viewSession, triggers, mergeKeys };
    });
  }

  /** 所有数据先完成读取；创建日志与数据提交分开记录，DDL 中断后保留已确认的副本。 */
  async apply(input: unknown, revision: number, owner: string): Promise<MysqlDataTransferResult> {
    const checked = mysqlDataTransferApplySchema.parse(input);
    this.prune();
    const plan = this.previews.get(checked.previewId);
    if (!plan || plan.owner !== owner || plan.revision !== revision || this.running ||
        !endpointMatches(plan.request.source, checked.source) || !endpointMatches(plan.request.target, checked.target) ||
        checked.confirmation !== plan.request.target.database) throw Error('传输预览、连接或目标库确认已失效，请重新预览');
    const viewSync = plan.request.content === 'syncViews';
    if (plan.triggers.dependencies.some(item => !item.target)) throw Error('请先配对全部批次外触发器依赖，再重新预览');
    if (plan.viewDependencies.some(item => !item.target)) throw Error('请先配对全部库外视图依赖，再重新预览');
    if (viewSync && (plan.views.some(view => view.blocked) || !plan.views.some(view => !view.same))) throw Error('所选视图没有可执行的同步计划');
    const { replacement, merge, sourceSnapshot } = plan;
    const contents = mysqlDataTransferTableContents(plan.request);
    const write = plan.existing.some(Boolean);
    const onlyExisting = write && plan.existing.every(Boolean);
    // CREATE VIEW 同样会隐式提交。只在本批没有 DDL 时提前开启写入事务。
    const locksBeforeStructure = onlyExisting && !plan.views.length;
    const existingAction = isMysqlDataTransferExistingTableMode(plan.request.content) && !plan.request.tableContents
      ? transferWriteOperation[plan.request.content] : '写入';
    const append = (index: number) => contents.get(plan.definitions[index].name) === 'append';
    const staging = [...contents.values()].some(mode => mode !== 'schema') ? new MysqlDataTransferStaging(sourceSnapshot?.key) : undefined;
    this.previews.delete(checked.previewId);
    this.running = true;
    const result = { ...status(plan), dataOutcome: (staging ? 'not-sent' : 'not-requested') as MysqlTransferDataOutcome };
    const checkpoint = () => {
      // 只发送已批准的对象名、结构状态及事务计数。通知故障不影响原事务。
      const { tables, triggers, dataOutcome } = result;
      try { this.ports.checkpoint?.(checked.taskId, { previewId: checked.previewId, source: checked.source, target: checked.target,
        facts: structuredClone({ tables, triggers, dataOutcome }) }); }
      catch { /* 原执行继续提供完整终态。 */ }
    };
    const recordDataOutcome = (outcome: MysqlTransferDataOutcome) => {
      if (result.dataOutcome === outcome) return;
      result.dataOutcome = outcome;
      checkpoint();
    };
    const hasStructureProgress = () => result.tables.some(table => table.structure !== 'pending' && table.structure !== 'existing');
    let failure: unknown;
    let committing = false, protectedCommand = false, existingWritesStarted = false, stage = '重新核对源和目标';
    // 数据事实只随实际写入和事务回包推进，建表与触发器仍各自保留原确认状态。
    const writeExisting = () => { existingWritesStarted = true; recordDataOutcome('unknown'); };
    checkpoint();
    try {
      return await this.ports.target(checked.target, checked.taskId, async context => {
        const request = plan.request, { target } = request;
        const writable = plan.destinations.map((table, index) => plan.existing[index]?.write ?? table);
        const staged: (TransferRows | undefined)[] = [];
        // 暂存采用实际写入顺序。仅结构的表保留清单位置，且不占用暂存文件。
        const source = await this.readSource({ ...request, tables: plan.definitions.map(table => table.name) }, context,
          { rows: staged, staging, expected: plan.definitions });
        if (JSON.stringify(source.viewSource) !== JSON.stringify(plan.viewSource)) throw Error('来源视图或其依赖已变化，请重新预览');
        if (JSON.stringify(source.triggers) !== JSON.stringify(plan.triggers)) throw Error('来源触发器已变化或依赖表定义已变化，请重新预览');
        if (sourceSnapshot && JSON.stringify(staged) !== JSON.stringify(sourceSnapshot.rows))
          throw Error(request.sourceFilters?.length ? '来源待传输记录已变化，请重新预览筛选范围' : '来源数据已变化，请重新预览' + existingAction);
        await structureTaskQuery(context, 'SET SESSION lock_wait_timeout = 10');
        if (locksBeforeStructure) {
          // 触发器/定义核对和锁定原行都在实际写入事务中，MDL 保持至事务末尾。
          await structureTaskQuery(context, 'SET SESSION TRANSACTION ISOLATION LEVEL REPEATABLE READ');
          await structureTaskQuery(context, 'START TRANSACTION');
        }
        const existing = plan.existing.flatMap(item => item ? [item] : []);
        const writing = plan.definitions.filter((_, index) => plan.existing[index]);
        const recheckExisting = async (lock: boolean) => {
          if (!write) return [];
          const current = await readExistingTransferTargets(context, request, writing, mysqlDataTransferTargetNames(request), lock);
          if (current.some((item, index) => item.id !== existing[index].id)) throw Error(existingAction + '目标表已重建，请重新预览');
          if (JSON.stringify(current) !== JSON.stringify(existing)) throw Error(existingAction + '目标表定义已变化，请重新预览');
          return current;
        };
        const current = await recheckExisting(locksBeforeStructure);
        const prepared = await this.prepareDestination(context, request, source, current);
        if (prepared.pendingCollations)
          throw Error('目标排序规则映射或建表定义已变化，请重新预览');
        const { destination, creations, creationParents, existingParents } = prepared;
        if (JSON.stringify(destination.tables) !== JSON.stringify(plan.destinations))
          throw Error('目标排序规则映射或建表定义已变化，请重新预览');
        const { views, dependencies: viewDependencies } = await planTransferViews(context, request.source.database, target,
          source.viewSource, mysqlDataTransferTargetNames(request), viewSync, { mappings: request.viewMappings, tablePairs: request.viewTablePairs,
            viewPairs: request.viewDependencyPairs,
            targetCollations: destination.collationRules, existingTargets: current });
        if (JSON.stringify([views, viewDependencies]) !== JSON.stringify([plan.views, plan.viewDependencies]))
          throw Error('目标视图计划已变化，请重新预览');
        if (request.includeTriggers && JSON.stringify(await preflightTransferTriggers(context, target, creations,
          source.triggers, destination.collationRules)) !== JSON.stringify(plan.triggerDestination))
          throw Error('目标触发器连接账号或依赖表已变化，请重新预览');
        // 令牌已在启动前核对并消费。完整来源读取之后仍必须复核实际目标，但运行时长不重新计算为确认等待。
        if (destination.stamp !== plan.stamp || !staging && plan.expires <= this.now()) throw Error('目标目录、现有父表或传输预览已变化，未写入目标');
        await structureTaskQuery(context, "SET SESSION time_zone = '+00:00'");
        if (context.managed.status.dialect === 'mariadb' && plan.destinations.some(table => table.checks.length)) {
          // 专用写入会话不能继承服务器关闭的检查开关，JSON 与普通 CHECK 都须按目标定义生效。
          await structureTaskQuery(context, 'SET SESSION check_constraint_checks = ON');
          const { rows } = await structureTaskQuery<{ enabled: unknown }[]>(context, 'SELECT @@SESSION.check_constraint_checks AS enabled');
          if (rows.length !== 1 || ![1, '1', 'ON'].some(value => value === rows[0].enabled))
            throw Error('无法确认目标会话的 CHECK 检查已开启');
        }
        const cycleTables = new Map<string, { table: TransferTable; id: string; pending?: ReadonlySet<string> }>();
        const receipts = new Map(result.tables.map(table => [table.name, table]));
        if (creations.length) await requireInnoDbStrictMode(context);
        for (const table of creations) {
          stage = '创建和核对目标表 ' + table.name;
          const receipt = receipts.get(table.name)!;
          const deferred = plan.deferred.get(table.name);
          const { rows } = await structureTaskQuery<ResultSetHeader>(context, transferCreateSql(target, table, deferred), () => {
            receipt.structure = 'submitted'; protectedCommand = true; checkpoint();
          });
          protectedCommand = false;
          receipt.structure = 'created';
          checkpoint();
          if (rows.warningStatus !== 0) {
            // MySQL 对原有精度/小数位、UNSIGNED 和 ZEROFILL 报 1681。先确认终包和完整诊断，再原样回读定义。
            const count = rows.warningStatus;
            if (table.dialect !== 'mysql' || !Number.isSafeInteger(count) || count < 1 || count > table.legacyFloatingWarnings)
              throw Error('目标创建表返回未识别的警告');
            const warnings = (await structureTaskQuery<{ Level: string; Code: number }[]>(context, 'SHOW WARNINGS LIMIT ' + (count + 1))).rows;
            if (warnings.length !== count || warnings.some(warning => warning.Level !== 'Warning' || warning.Code !== 1681))
              throw Error('目标创建表返回未识别的警告');
          }
          const actual = await readTransferTable(context, target, table.name, { preserveTableOptions: true });
          if (!matchesTransferDefinition(table, actual, deferred) || actual.mode !== table.mode)
            throw Error('目标建表回读与来源不一致');
          if (deferred) cycleTables.set(table.name, { table, id: await readTransferTableId(context, target, table.name), pending: deferred });
        }
        for (const table of creations) {
          const deferred = plan.deferred.get(table.name);
          if (!deferred) continue;
          stage = '补齐并核对外键 ' + table.name;
          const related = new Set([table.name, ...table.foreignKeys.filter(key => deferred.has(key.name)).map(key => key.parent.table)]);
          // 每条 ALTER 前按上一次确认的物理身份及当前阶段定义复核父、子空表。
          for (const name of related) {
            const before = cycleTables.get(name);
            if (!before || before.id !== await readTransferTableId(context, target, name)) throw Error('待补外键的表已变化');
            const actual = await readTransferTable(context, target, name, { preserveTableOptions: true });
            const { rows } = await structureTaskQuery<unknown[]>(context, 'SELECT 1 FROM ' + qualified(target.database, name) + ' LIMIT 1');
            if (rows.length || actual.mode !== before.table.mode || !matchesTransferDefinition(before.table, actual, before.pending))
              throw Error('待补外键的表已改动或写入');
          }
          const receipt = receipts.get(table.name)!;
          const { rows } = await structureTaskQuery<ResultSetHeader>(context, transferAddForeignKeysSql(target, table, deferred), () => {
            receipt.foreignKeys = 'submitted'; protectedCommand = true; checkpoint();
          });
          protectedCommand = false;
          const actual = await readTransferTable(context, target, table.name, { preserveTableOptions: true });
          if (rows.warningStatus !== 0 || actual.mode !== table.mode || !matchesTransferDefinition(table, actual))
            throw Error('补齐外键后回读与来源不一致');
          // 在开启外键检查时，服务端可能重建当前表，后续步骤使用本条 ALTER 核验后的编号。
          cycleTables.set(table.name, { table, id: await readTransferTableId(context, target, table.name) });
          receipt.foreignKeys = 'verified';
          checkpoint();
        }
        const recheckParents = async () => {
          if (creationParents.length) {
            stage = '重新核对新表引用的现有父表';
            const proof = await readExistingTransferParents(context, target, creations, destination.sourceParents, false, !!creations[0]?.portableSql);
            if (JSON.stringify(proof) !== JSON.stringify(creationParents)) throw Error('现有父表已变化');
          }
          if (!locksBeforeStructure && existingParents.length) {
            stage = '重新核对已有表的外部父表';
            const proof = await readExistingTransferParents(context, target, existing.map(item => item.table), undefined, true);
            if (JSON.stringify(proof) !== JSON.stringify(existingParents)) throw Error('现有父表已变化');
          }
        };
        for (const view of views) {
          if (view.same) continue;
          stage = (viewSync ? '同步和核对目标视图 ' : '创建和核对目标视图 ') + view.name;
          const receipt = receipts.get(view.name)!;
          await writeTransferView(context, target, view, viewDependencies, () => {
            receipt.structure = 'submitted'; protectedCommand = true; checkpoint();
          }, () => { protectedCommand = false; });
          receipt.structure = viewSync ? 'updated' : 'created';
          checkpoint();
        }
        if (staging) {
          stage = '准备目标事务';
          const verifyForeignKeys = plan.checks.length > 0;
          if (!locksBeforeStructure) {
            await structureTaskQuery(context, 'SET SESSION TRANSACTION ISOLATION LEVEL REPEATABLE READ');
            await structureTaskQuery(context, 'START TRANSACTION');
            await recheckExisting(true);
            await recheckParents();
          }
          if (write && views.length) {
            stage = '在数据事务内核对已创建的视图';
            await lockTransferViews(context, target, views);
          }
          // MariaDB 的会话可能包含 MySQL 无法识别的模式，写入沿用已复核的目标配置。
          const modes = plan.destinations[0].mode.split(',').filter(Boolean);
          if (!modes.includes('NO_AUTO_VALUE_ON_ZERO')) modes.push('NO_AUTO_VALUE_ON_ZERO');
          await structureTaskQuery(context, "SET SESSION sql_mode = '" + modes.join(',') + "'");
          if (write || verifyForeignKeys) await structureTaskQuery(context, context.managed.status.dialect === 'mysql'
            ? 'SET SESSION max_execution_time = 120000' : 'SET SESSION max_statement_time = 120');
          const baseline: TransferRows[] = [];
          const merged = transferMergePlans(plan.definitions, plan.existing, contents);
          const merging = new Map<number, { columns: ReturnType<typeof planTransferMerge>; state: Awaited<ReturnType<typeof readTransferMergeTarget>> }>();
          const replacementByIndex = new Map(replacement.map(entry => [entry.index, entry]));
          const remaining = staged.reduce((budget, rows) => rows ? { rows: budget.rows - rows.records, bytes: budget.bytes - rows.bytes } : budget,
            { rows: limits.rows as number, bytes: limits.bytes as number });
          // 已核对的目标数据范围和元数据锁保留到事务末尾；替换模式另按预览复核原行。
          for (const [index, table] of writable.entries()) {
            if (append(index)) {
              stage = '核对追加前的目标记录 ' + table.name;
              const before = await readTransferRows(context, target, table, remaining, staging.digestKey, { lock: 'share' });
              const definition = plan.destinations[index];
              // 覆盖索引可能只锁住参与映射的字段。读完原行所有字段，保护未映射值并保留原行预算。
              const original = definition.columns.length === table.columns.length ? before :
                await readTransferRows(context, target, definition, remaining, staging.digestKey, { lock: 'share' });
              remaining.rows -= original.records; remaining.bytes -= original.bytes;
              baseline[index] = before;
              continue;
            }
            if (plan.existing[index]) continue;
            stage = '重新核对空表 ' + table.name;
            const lock = context.managed.status.dialect === 'mysql' ? ' FOR SHARE' : ' LOCK IN SHARE MODE';
            const { rows } = await structureTaskQuery<{ records: string | number }[]>(context,
              'SELECT COUNT(*) AS records FROM ' + qualified(target.database, table.name) + lock);
            const actual = await readTransferTable(context, target, table.name, { preserveTableOptions: true });
            const created = cycleTables.get(table.name);
            if (rows.length !== 1 || ![0, '0'].includes(rows[0].records) || !matchesTransferDefinition(plan.destinations[index], actual) ||
                created && created.id !== await readTransferTableId(context, target, table.name))
              throw Error('目标表已被改动或写入，停止本次数据传输');
          }
          if (request.includeTriggers) {
            stage = '导入前核对目标触发器';
            await assertTransferTriggerTargetsEmpty(context, target.database, creations.map(table => table.name));
            await assertTransferTriggerCompilations(context, target, creations, plan.triggerDestination!.definitions, true);
          }
          if (replacement.length) {
            stage = '锁定并核对待替换的记录';
            const before = await readReplacementTargetRows(context, target, replacement, staging.digestKey, 'update');
            if (JSON.stringify(before) !== JSON.stringify(replacement.map(item => item.before))) throw Error('目标原有数据已变化，请重新预览替换');
            await assertTransferReplacementBoundary(context, target, replacement.map(item => item.table), plan.destinations);
          }
          if (merged.length) {
            stage = '锁定并核对待合并的目标记录';
            const budget = newTransferMergeBudget();
            await setTransferForeignKeyChecks(context, true);
            for (const { index, columns } of merged) {
              const state = await readTransferMergeTarget(context, target, columns, source.mergeKeys.get(plan.definitions[index].name)!,
                staging.digestKey, budget, true);
              if (JSON.stringify(transferMergeFacts(state)) !== JSON.stringify(merge.get(index))) {
                const key = columns.target.mapping.matchKey ? '匹配键' : '主键配对';
                throw Error('目标数据或' + key + '已变化，请重新预览' + existingAction);
              }
              merging.set(index, { columns, state });
            }
            await assertTransferMergeBoundary(context, target, merged.map(item => item.columns), [...merge.values()]);
          }
          if (replacement.length || plan.deferForeignKeyWrites) {
            stage = replacement.length ? '准备替换已核对的数据' : '准备写入循环引用数据';
            await setTransferForeignKeyChecks(context, false);
          }
          if (replacement.length) {
            for (const { table, where, before } of [...replacement].reverse()) {
              if (!before.records) continue;
              stage = '删除目标原有记录 ' + table.name;
              const { rows } = await structureTaskQuery<ResultSetHeader>(context, transferDeleteSql(target, table, where), writeExisting);
              if (rows.warningStatus !== 0 || rows.affectedRows !== before.records)
                throw Error('删除的记录数与替换预览不一致');
            }
            if (!plan.deferForeignKeyWrites) await setTransferForeignKeyChecks(context, true);
          }
          let stagedIndex = 0;
          for (const [index, table] of writable.entries()) {
            const summary = staged[index];
            if (!summary) continue;
            stage = '写入数据 ' + table.name;
            const matched = merging.get(index);
            for await (const batch of staging.read(stagedIndex++, table, summary, context.checkCancelled)) {
              try {
                if (matched) await writeTransferMergeRows(context, target, matched.columns, matched.state, batch, staging.digestKey, writeExisting);
                else {
                  if (plan.existing[index]) existingWritesStarted = true;
                  recordDataOutcome('unknown');
                  await writeTransferRows(context, target, table, batch);
                }
              }
              catch (error) {
                // 约束拒绝只终止当前 INSERT；先确认事务回滚，再报告之前的写入和删除均已撤销。
                try { await structureTaskQuery(context, 'ROLLBACK'); recordDataOutcome('rolled-back'); }
                catch { /* 连接或取消阻断了回滚确认，沿用未确认提交的回执。 */ }
                throw error;
              }
            }
          }
          if (plan.deferForeignKeyWrites) {
            stage = '恢复传输会话的外键检查';
            await setTransferForeignKeyChecks(context, true);
          }
          const finalMergeBudget = newTransferMergeBudget();
          for (const [index, table] of writable.entries()) {
            const summary = staged[index];
            if (!summary) continue;
            const rows = append(index) ? appendTransferSummary(baseline[index], summary) : summary;
            stage = (table.columns.some(column => column.generated) ? '回读数据和生成值 ' : '回读数据 ') + table.name;
            const where = replacementByIndex.get(index)?.where;
            if (where) stage = '核对写入记录均命中目标条件 ' + table.name;
            try {
              const matched = merging.get(index);
              if (matched) {
                await verifyTransferMergeTarget(context, target, matched.columns, matched.state, finalMergeBudget, staging.digestKey);
                continue;
              }
              const actual = await readTransferRows(context, target, table, { rows: rows.records, bytes: rows.bytes }, staging.digestKey,
                write ? { lock: 'share', where } : undefined);
              if (actual.digest !== rows.digest || actual.records !== rows.records || actual.bytes !== rows.bytes)
                throw Error('目标写入回读与来源快照不一致');
            } catch (error) {
              try { await structureTaskQuery(context, 'ROLLBACK'); recordDataOutcome('rolled-back'); }
              catch { /* 未收到回滚确认时保留未确认回执。 */ }
              throw error;
            }
          }
          for (const check of plan.checks) {
            stage = '核对外键 ' + check.table + ' · ' + check.key;
            const { rows, fields } = await structureTaskQuery<{ orphan: unknown }[]>(context, check.sql);
            const warnings = (await structureTaskQuery<unknown[]>(context, 'SHOW WARNINGS LIMIT 1')).rows;
            if (fields.length !== 1 || fields[0].name !== 'orphan' || warnings.length || rows.length > 1 ||
                rows.some(row => row.orphan !== 1 && row.orphan !== '1')) throw Error('外键复核返回无法确认的结果');
            if (rows.length) {
              stage += ' 时发现缺少父记录';
              await structureTaskQuery(context, 'ROLLBACK');
              recordDataOutcome('rolled-back');
              throw Error('存在未满足的外键约束');
            }
          }
          if (replacement.length) {
            stage = '提交前核对替换目标的入向外键';
            await assertTransferReplacementBoundary(context, target, replacement.map(item => item.table), plan.destinations);
          }
          if (merged.length) {
            stage = '提交前核对合并目标的入向外键';
            await assertTransferMergeBoundary(context, target, merged.map(item => item.columns), [...merge.values()]);
          }
          for (const table of creations) {
            if (!table.autoIncrement) continue;
            stage = '提交前核对目标自增计数 ' + table.name;
            if (await readTransferAutoIncrement(context, target, table.name) !== table.autoIncrement) {
              await structureTaskQuery(context, 'ROLLBACK');
              recordDataOutcome('rolled-back');
              throw Error('写入后的目标自增计数与来源快照不一致');
            }
          }
          stage = '提交数据事务';
          await structureTaskQuery(context, 'COMMIT', () => { protectedCommand = true; committing = true; recordDataOutcome('unknown'); });
          committing = false; protectedCommand = false;
          result.dataOutcome = 'committed';
          staged.forEach((rows, index) => {
            if (!rows) return;
            const matched = merge.get(index), replaced = replacementByIndex.get(index);
            const skippedSourceRows = matched?.skippedSourceRows;
            result.tables[index].rows = rows.records - (skippedSourceRows ?? 0);
            if (replaced) result.tables[index].replacedRows = replaced.before.records;
            if (matched) {
              result.tables[index].matchedRows = matched.matchedRows;
              result.tables[index].insertedRows = matched.insertedRows;
              if (skippedSourceRows !== undefined) result.tables[index].skippedSourceRows = skippedSourceRows;
            }
          });
          checkpoint();
        } else await recheckParents();
        const plannedTriggers = plan.triggerDestination?.definitions ?? [];
        if (plannedTriggers.length) {
          stage = '核对触发器的目标表和占名';
          await assertTransferTriggerTargetsEmpty(context, target.database, creations.map(table => table.name));
          if (JSON.stringify(await preflightTransferTriggers(context, target, creations, plan.triggers, destination.collationRules, true)) !== JSON.stringify(plan.triggerDestination))
            throw Error('目标触发器连接账号或依赖表已变化，停止安装触发器');
          for (const table of creations) {
            const actual = await readTransferTable(context, target, table.name, { preserveTableOptions: true });
            if (!matchesTransferDefinition(table, actual)) throw Error('目标表「' + table.name + '」已变化，停止安装触发器');
          }
          for (const [index, trigger] of plannedTriggers.entries()) {
            stage = '安装和核对触发器 ' + trigger.name;
            const receipt = result.triggers![index];
            await writeTransferTrigger(context, target, trigger, creations, plan.triggerDestination!.account, () => {
              protectedCommand = true; receipt.status = 'submitted'; checkpoint();
            }, () => { protectedCommand = false; });
            receipt.status = 'verified';
            checkpoint();
          }
        }
        result.status = 'completed';
        stage = '等待目标连接收尾';
        return result;
      }, { tables: [...plan.destinations.map(table => table.name), ...plan.views.map(view => view.name)], protected: () => protectedCommand });
    } catch (error) {
      failure = error;
      if (!existingWritesStarted && !hasStructureProgress() && result.dataOutcome !== 'committed') throw error;
      const unconfirmed = committing || result.status === 'completed' || result.tables.some(table => table.structure === 'submitted' || table.foreignKeys === 'submitted') ||
        result.triggers?.some(trigger => trigger.status === 'submitted');
      result.status = unconfirmed ? 'unknown' : 'incomplete';
      const code = (error as { code?: unknown })?.code;
      const serverCode = typeof code === 'string' && /^(?:ER_[A-Z0-9_]{1,80}|ECONNRESET|ETIMEDOUT)$/.test(code) ? '（' + code + '）' : '';
      const detail = error instanceof ViewProjectionError || error instanceof TriggerCompilationError ? error.message + '。' : '';
      const retainedViews = result.tables.some(table => table.kind === 'view' && table.structure === 'created') ? '已核对创建的视图保留。' : '';
      result.message = stage + serverCode + '。' + detail + (unconfirmed ? '部分操作或连接收尾尚未确认，请核对目标库及回执。' :
        result.dataOutcome === 'rolled-back' ? onlyExisting ? '整批' + existingAction + '已回滚。' : '整批数据已回滚，已建表和外键保留。' :
          result.triggers?.length && result.tables.some(table => table.rows !== null) ? '已验证提交的数据保留，请核对未装配的触发器。' :
          onlyExisting ? existingAction + '事务未确认提交。' : staging ? '已确认创建的表保留，数据事务未确认提交。' :
            viewSync ? '已核对的视图变更保留。' : !plan.destinations.length ? '' : '已确认建表及补齐的外键保留。') + retainedViews;
      return result;
    } finally {
      try { await staging?.dispose(); }
      catch (error) {
        const message = '加密暂存文件清理未确认。';
        if (!existingWritesStarted && !hasStructureProgress() && result.dataOutcome !== 'committed')
          throw new AggregateError([failure, error], (failure instanceof Error ? failure.message + '。' : '') + message);
        result.message = (result.message ?? '') + message;
      } finally { sourceSnapshot?.key.fill(0); this.running = false; }
    }
  }
}
