import { randomBytes, randomUUID } from 'node:crypto';
import type { ResultSetHeader } from 'mysql2';
import { isMysqlDataTransferPrimaryMode, mysqlDataTransferApplySchema, mysqlDataTransferLimits as limits, mysqlDataTransferPreviewSchema, mysqlDataTransferTargetNames,
  type MysqlDataTransferEndpoint, type MysqlDataTransferPreviewInput,
  type MysqlDataTransferPreview, type MysqlDataTransferResult } from '../shared/mysqlDataTransfer';
import { assertTransferJsonVersion, matchesTransferDefinition, mysqlDataTransferServerSeries, orderTransferTables, readTransferAutoIncrement, readTransferRows, readTransferTable, relocateTransferTables, transferAddForeignKeysSql, transferCreateSql, transferDestination,
  transferInsertSql, transferRowsWhere, writeTransferRows,
  type TransferContext, type TransferRows, type TransferTable } from './mysqlDataTransfer';
import { appendTransferSummary, readExistingTransferTargets, selectTransferSourceColumns, type ExistingTransferTarget } from './mysqlDataTransferExisting';
import { planTransferForeignKeyChecks, setTransferForeignKeyChecks } from './mysqlDataTransferIntegrity';
import { readExistingTransferParents, readTransferTableId } from './mysqlDataTransferParents';
import { assertTransferReplacementBoundary, readReplacementTargetRows, transferDeleteSql } from './mysqlDataTransferReplace';
import { MysqlDataTransferStaging } from './mysqlDataTransferStaging';
import { assertTransferMergeBoundary, newTransferMergeBudget, planTransferMerge, readTransferMergeTarget, transferMergeFacts, transferMergeKey,
  transferMergeSourceKey, transferMergeUpdateSql, verifyTransferMergeTarget, writeTransferMergeRows } from './mysqlDataTransferMerge';
import { qualified } from './sql';
import { structureTaskQuery, type StructureTaskContext } from './structureDefinition';
import { requireInnoDbStrictMode } from './schemaCompareRowFormat';
import { planTransferViews, readTransferViews, ViewProjectionError, writeTransferView, type TransferViewSource } from './mysqlDataTransferViews';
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
  existing?: ExistingTransferTarget[];
  sourceSnapshot?: { key: Buffer; rows: TransferRows[] };
  replacement?: { target: TransferRows[]; ranges?: string[] };
  merge?: ReturnType<typeof transferMergeFacts>[];
  expires: number; revision: number; owner: string;
}
interface Ports {
  source<T>(endpoint: MysqlDataTransferEndpoint, signal: AbortSignal | undefined, action: (context: TransferContext) => Promise<T>): Promise<T>;
  target<T>(endpoint: MysqlDataTransferEndpoint, taskId: string, action: (context: TransferContext) => Promise<T>,
    write?: { tables: string[]; protected(): boolean }): Promise<T>;
}
const endpointMatches = (left: MysqlDataTransferEndpoint, right: MysqlDataTransferEndpoint) =>
  left.connectionId === right.connectionId && left.database === right.database;
const tableLabel = (sourceName: string, name: string) => ({ name, ...(sourceName === name ? {} : { sourceName }) });
const status = (plan: Plan): MysqlDataTransferResult => ({
  status: 'incomplete', tables: [...plan.destinations.map((table, i): MysqlDataTransferResult['tables'][number] => ({ ...tableLabel(plan.definitions[i].name, table.name),
    structure: plan.existing ? 'existing' : 'pending', rows: null,
    ...(plan.deferred.has(table.name) ? { foreignKeys: 'pending' as const } : {}) })), ...plan.views.map(view => ({
      ...tableLabel(view.sourceName, view.name), kind: 'view' as const, structure: view.same ? 'existing' as const : 'pending' as const, rows: null,
    }))],
  ...(plan.triggers.definitions.length ? { triggers: plan.triggers.definitions.map(({ name, table }) => ({ name, table, status: 'pending' as const })) } : {}),
});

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

  /** 两侧均为专用连接；所有选中对象通过检查后才发布可确认的预览。 */
  async preview(input: unknown, revision: number, owner: string): Promise<MysqlDataTransferPreview> {
    const request = mysqlDataTransferPreviewSchema.parse(input);
    const rangeReplace = request.content === 'replaceRange';
    const primaryMode = isMysqlDataTransferPrimaryMode(request.content) ? request.content : undefined;
    const write = request.content === 'append' ? 'append' : request.content === 'replace' || rangeReplace ? 'replace' : primaryMode;
    const viewSync = request.content === 'syncViews';
    const names = mysqlDataTransferTargetNames(request);
    this.prune();
    if (!owner || this.running || this.previews.size >= 8) throw Error('数据传输任务繁忙或预览已达上限');
    const reviewingRows = write === 'replace' || !!primaryMode || !!request.sourceFilters?.length;
    const snapshotKey = reviewingRows ? randomBytes(32) : undefined;
    this.running = true;
    try {
      const result = await this.ports.target(request.target, request.taskId, async target => {
        const sourceRows: TransferRows[] = [];
        const source = await this.readSource(request, target, snapshotKey ? { rows: sourceRows, previewKey: snapshotKey } : undefined);
        await structureTaskQuery(target, 'SET SESSION lock_wait_timeout = 10');
        if (write === 'replace' || primaryMode) {
          await structureTaskQuery(target, "SET SESSION time_zone = '+00:00'");
          await structureTaskQuery(target, target.managed.status.dialect === 'mysql' ? 'SET SESSION max_execution_time = 120000' : 'SET SESSION max_statement_time = 120');
          await structureTaskQuery(target, 'SET SESSION TRANSACTION ISOLATION LEVEL REPEATABLE READ');
          await structureTaskQuery(target, 'START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY');
        }
        const existing = write ? await readExistingTransferTargets(target, request, source.definitions, names, write, reviewingRows && write !== 'append') : undefined;
        // 写现有表时由目标实际约束决定顺序。源端仅负责提供对应的记录和定义。
        const order = orderTransferTables(existing?.map(item => item.table) ?? source.relocated ?? [], request.target.database);
        const viewNames = (request.views ?? []).map(name => names.get(name)!);
        const destination = await transferDestination(target, request.target, order.definitions, source,
          write ? 'writeExisting' : viewSync ? 'syncViews' : 'create', request.source.database, viewNames, order.deferred, request.collationMappings);
        if (destination.collationSelectionRequired) return { pendingCollations: destination, sourceVersion: source.definitions[0]?.version ?? source.viewSession!.version };
        const { views, dependencies: viewDependencies } = await planTransferViews(target, request.source.database, request.target,
          source.viewSource, names, viewSync, request.viewMappings, destination.collationRules);
        const destinations = destination.tables;
        const triggerBlocked = source.triggers.dependencies.some(item => !item.target);
        const triggerDestination = request.includeTriggers && !triggerBlocked ?
          await preflightTransferTriggers(target, request.target, destinations, source.triggers, destination.collationRules) : undefined;
        const sources = new Map(source.definitions.map(table => [names.get(table.name)!, table]));
        const definitions = destinations.map(table => sources.get(table.name)!);
        const sourceSnapshot = snapshotKey ? { key: snapshotKey, rows: definitions.map(table => sourceRows[request.tables.indexOf(table.name)]) } : undefined;
        const existingByName = new Map(existing?.map(item => [item.table.name, item]));
        const targets = existing && destinations.map(table => existingByName.get(table.name)!);
        if (request.content !== 'schema') assertTransferJsonVersion(destination.version, write === 'append' ? targets!.map(item => item.write) : destinations);
        let replacement: Plan['replacement'];
        if (write === 'replace' && snapshotKey) {
          await assertTransferReplacementBoundary(target, request.target, destinations);
          const filters = new Map(request.targetFilters?.map(condition => [condition.table, condition]));
          const ranges = rangeReplace ? destinations.map((table, index) => {
            const condition = filters.get(definitions[index].name);
            if (!condition) throw Error('目标表「' + table.name + '」缺少替换范围');
            return transferRowsWhere(table, condition);
          }) : undefined;
          replacement = { target: await readReplacementTargetRows(target, request.target, destinations, snapshotKey, undefined, ranges), ranges };
        }
        const merged = primaryMode ? definitions.map((table, index) => planTransferMerge(table, targets![index], primaryMode)) : undefined;
        const mergeFacts: Plan['merge'] = merged && [];
        if (merged && mergeFacts) {
          const budget = newTransferMergeBudget();
          for (const [index, item] of merged.entries()) {
            const rows = await readTransferMergeTarget(target, request.target, item, source.mergeKeys.get(definitions[index].name)!, snapshotKey!, budget);
            if (rows.insertedRows && item.target.requiredForInsert)
              throw Error('合并将新增记录，表「' + item.target.table.name + '」的目标字段「' + item.target.requiredForInsert + '」没有默认值，必须映射');
            mergeFacts.push(transferMergeFacts(rows));
          }
          if (mergeFacts.reduce((count, item) => count + item.before.records + item.insertedRows, 0) > limits.rows)
            throw Error('主键合并后的目标记录超过本次数据传输的行数上限');
          await assertTransferMergeBoundary(target, request.target, merged, mergeFacts);
        }
        if (write === 'replace' || primaryMode) await structureTaskQuery(target, 'ROLLBACK');
        const cycle = order.deferred.size > 0 || destinations.some(table => table.foreignKeys.some(key =>
          key.parent.database === request.target.database && key.parent.table === table.name));
        // 条件替换会保留未命中的子表记录。即使没有循环，也要复核这些记录是否仍能找到父行。
        const checks = request.content !== 'schema' && !primaryMode && (cycle || rangeReplace)
          ? planTransferForeignKeyChecks(request.target, destinations, destination.parents) : [];
        return { definitions, destinations, sourceVersion: definitions[0]?.version ?? source.viewSession!.version, viewSource: source.viewSource, views, viewDependencies,
          triggers: source.triggers, triggerDestination, triggerBlocked,
          deferred: write ? new Map<string, Set<string>>() : order.deferred, destination, checks, existing: targets, sourceSnapshot, replacement, merged, mergeFacts };
      });
      if (result.pendingCollations) {
        snapshotKey?.fill(0);
        // 缺少映射时只返回目录候选，不签发任何可执行的预览。
        return { previewId: randomUUID(), expiresAt: new Date(this.now() + limits.ttlMs).toISOString(), sourceVersion: result.sourceVersion,
          targetVersion: result.pendingCollations.version, reusedParents: [], tables: [], foreignKeyStatements: [],
          verifyForeignKeysBeforeCommit: false, collationSelectionRequired: true, collationChoices: result.pendingCollations.collationChoices };
      }
      const { definitions, destinations, sourceVersion, views, viewSource, viewDependencies, triggers, triggerDestination, triggerBlocked, deferred, destination, checks, existing, sourceSnapshot, replacement, merged, mergeFacts } = result;
      const incompleteBindings = triggerBlocked || viewDependencies.some(dependency => !dependency.target);
      const tables: MysqlDataTransferPreview['tables'] = incompleteBindings ? [] : destinations.map((table, i) => {
        const sql = existing ? (mergeFacts && !mergeFacts[i].insertedRows ? '' : transferInsertSql(request.target, existing[i].write, 1))
          : transferCreateSql(request.target, table, deferred.get(table.name));
        return { ...tableLabel(definitions[i].name, table.name), sql };
      });
      if (!incompleteBindings && !views.some(view => view.blocked))
        tables.push(...views.filter(view => !view.same).map(view => ({ ...tableLabel(view.sourceName, view.name), kind: 'view' as const, sql: view.sql })));
      const comparedViews = viewSync && !incompleteBindings ? views.map(view => ({ name: view.name, currentSql: view.currentSql!, desiredSql: view.sql, same: !!view.same,
        ...(view.blocked ? { blocked: view.blocked } : {}) })) : undefined;
      const foreignKeyStatements = incompleteBindings ? [] : destinations.flatMap(table => {
        const keys = deferred.get(table.name);
        return keys ? [{ name: table.name, sql: transferAddForeignKeysSql(request.target, table, keys) }] : [];
      });
      const triggerStatements = incompleteBindings ? [] : (triggerDestination?.definitions ?? [])
        .map(({ name, table, sql, mode, collation, databaseCollation }) => ({ name, table, sql, mode, collation, databaseCollation }));
      const deletes = replacement ? destinations.flatMap((table, i) => replacement.target[i].records
        ? [{ name: table.name, sql: transferDeleteSql(request.target, table, replacement.ranges?.[i]) }] : []).reverse() : [];
      const mergePreview = merged?.map((item, index) => {
        const { matchedRows, insertedRows, retainedRows, skippedSourceRows } = mergeFacts![index];
        const updateSql = matchedRows ? transferMergeUpdateSql(request.target, item) : undefined;
        return { ...tableLabel(definitions[index].name, item.target.table.name), matchedRows, insertedRows, retainedRows,
          ...(skippedSourceRows !== undefined ? { skippedSourceRows } : {}),
          keys: item.targetKeys.map(slot => item.target.table.columns[slot].name),
          ...(item.target.mapping.matchKey ? { matchKeyName: item.target.mapping.matchKey.name } : {}), ...(updateSql ? { updateSql } : {}) };
      });
      const sqlBytes = [...tables, ...foreignKeyStatements, ...triggerStatements, ...deletes].reduce((bytes, step) => bytes + Buffer.byteLength(step.sql), 0) +
        (mergePreview?.reduce((bytes, table) => bytes + Buffer.byteLength(table.updateSql ?? ''), 0) ?? 0);
      const reviewBytes = comparedViews?.reduce((bytes, view) => bytes + Buffer.byteLength(view.currentSql) + Buffer.byteLength(view.desiredSql), 0) ?? 0;
      if (sqlBytes + reviewBytes > limits.definitionBytes) throw Error('所选对象定义超过传输上限');
      const previewId = randomUUID(), expires = this.now() + limits.ttlMs;
      this.previews.set(previewId, { request, definitions, destinations, views, viewSource, viewDependencies, triggers, triggerDestination, deferred, checks, existing, sourceSnapshot, replacement, merge: mergeFacts, stamp: destination.stamp, expires, owner, revision });
      const filteredTables = new Set(request.sourceFilters?.map(item => item.table));
      return { previewId, expiresAt: new Date(expires).toISOString(), sourceVersion,
        targetVersion: destination.version, reusedParents: destination.parents.map(parent =>
          parent.database === request.target.database ? parent.table : parent.database + '.' + parent.table), tables, foreignKeyStatements,
        ...(destination.collationChoices ? { collationChoices: destination.collationChoices } : {}),
        ...(request.collationMappings ? { collationMappings: request.collationMappings } : {}),
        ...(comparedViews ? { comparedViews } : {}),
        ...(request.views ? { viewDependencies: viewDependencies.filter(({ source }) => source.database !== request.source.database)
          .map(({ source, target }) => ({ source, ...(target ? { target } : {}) })) } : {}),
        ...(request.includeTriggers && !incompleteBindings ? { triggerStatements } : {}),
        ...(request.includeTriggers ? { triggerDependencies: triggers.dependencies.map(({ source, target }) => ({ source, ...(target ? { target } : {}) })) } : {}),
        ...(request.parentMappings ? { parentMappings: request.parentMappings } : {}),
        ...(existing ? { mappings: existing.map(item => item.mapping) } : {}),
        ...(mergePreview ? { merge: mergePreview } : {}),
        ...(sourceSnapshot && filteredTables.size && !incompleteBindings ? { sourceSelection: destinations.map((table, i) => ({
          ...tableLabel(definitions[i].name, table.name), rows: sourceSnapshot.rows[i].records, filtered: filteredTables.has(definitions[i].name),
        })) } : {}),
        verifyForeignKeysBeforeCommit: checks.length > 0, ...(replacement ? { replacement: {
          tables: destinations.map((table, i) => ({ ...tableLabel(definitions[i].name, table.name),
            sourceRows: sourceSnapshot!.rows[i].records, targetRows: replacement.target[i].records })),
          deletes,
        } } : {}) };
    } catch (error) {
      snapshotKey?.fill(0);
      throw error;
    } finally { this.running = false; }
  }

  private readSource(request: MysqlDataTransferPreviewInput, parent: StructureTaskContext,
    stage?: { rows: TransferRows[]; staging?: MysqlDataTransferStaging; expected?: TransferTable[]; previewKey?: Buffer }) {
    return this.ports.source(request.source, parent.managed.signal, async connection => {
      // 目标任务可取消；读取源端命令时也逐条核对父任务，禁止取消后转入建表。
      const context: TransferContext = { ...connection, checkCancelled: () => { parent.checkCancelled(); connection.checkCancelled(); } };
      const crossFamily = context.managed.status.dialect !== parent.managed.status.dialect;
      const mysql = context.managed.status.dialect === 'mysql';
      const creating = request.content === 'schema' || request.content === 'all';
      const crossVersion = mysqlDataTransferServerSeries(context.managed.status.version) !== mysqlDataTransferServerSeries(parent.managed.status.version);
      const seconds = stage?.staging || stage?.previewKey ? 120 : 15;
      await structureTaskQuery(context, mysql ? 'SET SESSION max_execution_time = ' + seconds * 1000 : 'SET SESSION max_statement_time = ' + seconds);
      await structureTaskQuery(context, 'SET SESSION lock_wait_timeout = 10');
      await structureTaskQuery(context, "SET SESSION time_zone = '+00:00'");
      await structureTaskQuery(context, 'SET SESSION TRANSACTION ISOLATION LEVEL REPEATABLE READ');
      await structureTaskQuery(context, 'START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY');
      const viewSource = await readTransferViews(context, request.source.database, request.views ?? [], request.tables, crossVersion, crossFamily);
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
        const condition = filters.get(table.name);
        const sourceWhere = condition ? transferRowsWhere(table, condition) : undefined;
        const mapping = mappings.get(table.name);
        const selected = selectTransferSourceColumns(table, mapping);
        const mergeKey = stage?.staging?.digestKey ?? stage?.previewKey;
        const primary = isMysqlDataTransferPrimaryMode(request.content) ? transferMergeSourceKey(table, selected, mapping) : undefined;
        const observed = new Set<string>();
        const observe = primary && mergeKey ? (row: Parameters<typeof transferMergeKey>[1]) => {
          const key = transferMergeKey(mergeKey, row, primary);
          if (key === undefined) throw Error('来源表「' + name + '」的匹配键含 NULL，请调整来源筛选');
          if (observed.has(key)) throw Error('来源表「' + name + '」含重复匹配键，未生成传输预览');
          observed.add(key);
        } : undefined;
        if (observe) mergeKeys.set(name, observed);
        if (request.content !== 'schema') assertTransferJsonVersion(table.version, [selected]);
        const rows = stage?.staging ? await stage.staging.stage(context, request.source, selected, budget, sourceWhere, observe)
          : stage?.previewKey ? await readTransferRows(context, request.source, selected, budget, stage.previewKey, {
            where: sourceWhere, ...(observe ? { async accept(row) { observe(row); } } : {}),
          }) : undefined;
        if (rows && stage) {
          budget.rows -= rows.records; budget.bytes -= rows.bytes;
          stage.rows.push(rows);
        }
      }
      const relocated = creating ? relocateTransferTables(definitions, mysqlDataTransferTargetNames(request), request) : undefined;
      const parents = creating ? await readExistingTransferParents(context, request.source, definitions, undefined, false, crossFamily) : [];
      const triggers = request.includeTriggers ? await readTransferTriggers(context, request, definitions, mysqlDataTransferTargetNames(request),
        crossVersion, crossFamily) : { definitions: [], dependencies: [] };
      // 自增计数不随 MVCC 快照冻结。暂存全部记录后仍须在源元数据锁内复核。
      if (stage?.staging) for (const table of definitions) {
        if (table.autoIncrement && await readTransferAutoIncrement(context, request.source, table.name) !== table.autoIncrement)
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
    const append = plan.request.content === 'append', { replacement, merge, sourceSnapshot } = plan;
    const primaryMode = isMysqlDataTransferPrimaryMode(plan.request.content) ? plan.request.content : undefined;
    const write = append ? 'append' : replacement ? 'replace' : primaryMode;
    const existingAction = replacement ? '替换' : primaryMode === 'merge' ? '合并' : primaryMode === 'updateExisting' ? '更新' :
      primaryMode === 'insertMissing' ? '补入' : '追加';
    const staging = plan.request.content !== 'schema' && plan.destinations.length ? new MysqlDataTransferStaging(sourceSnapshot?.key) : undefined;
    this.previews.delete(checked.previewId);
    this.running = true;
    const result = status(plan);
    const hasStructureProgress = () => result.tables.some(table => table.structure !== 'pending' && table.structure !== 'existing');
    let failure: unknown;
    let committing = false, protectedCommand = false, dataRolledBack = false, existingWritesStarted = false, stage = '重新核对源和目标';
    try {
      return await this.ports.target(checked.target, checked.taskId, async context => {
        const request = plan.request, { target } = request;
        const writable = plan.existing?.map(item => item.write) ?? plan.destinations;
        const staged: TransferRows[] = [];
        // 暂存序号与建表、写入顺序一致，不能再按窗口原始勾选顺序读取。
        const source = await this.readSource({ ...request, tables: plan.definitions.map(table => table.name) }, context,
          { rows: staged, staging, expected: plan.definitions });
        if (JSON.stringify(source.viewSource) !== JSON.stringify(plan.viewSource)) throw Error('来源视图或其依赖已变化，请重新预览');
        if (JSON.stringify(source.triggers) !== JSON.stringify(plan.triggers)) throw Error('来源触发器已变化或依赖表定义已变化，请重新预览');
        if (sourceSnapshot && JSON.stringify(staged) !== JSON.stringify(sourceSnapshot.rows))
          throw Error(request.sourceFilters?.length ? '来源待传输记录已变化，请重新预览筛选范围' : '来源数据已变化，请重新预览' + existingAction);
        await structureTaskQuery(context, 'SET SESSION lock_wait_timeout = 10');
        if (write) {
          // 触发器/定义核对和锁定原行都在实际写入事务中，MDL 保持至事务末尾。
          await structureTaskQuery(context, 'SET SESSION TRANSACTION ISOLATION LEVEL REPEATABLE READ');
          await structureTaskQuery(context, 'START TRANSACTION');
        }
        if (write) {
          const current = await readExistingTransferTargets(context, request, plan.definitions, mysqlDataTransferTargetNames(request), write, true);
          if (current.some((item, index) => item.id !== plan.existing?.[index].id)) throw Error(existingAction + '目标表已重建，请重新预览');
          if (JSON.stringify(current) !== JSON.stringify(plan.existing)) throw Error(existingAction + '目标表定义已变化，请重新预览');
        }
        // 跨系列目标必须从复核过的源定义重新投影，不能以已经改写的排序规则推导来源。
        const projected = plan.destinations[0]?.portableSql ? source.relocated! : plan.destinations;
        const destination = await transferDestination(context, target, projected, source,
          write ? 'writeExisting' : viewSync ? 'syncViews' : 'create', undefined, plan.views.map(view => view.name), plan.deferred, request.collationMappings);
        if (destination.collationSelectionRequired || plan.destinations[0]?.portableSql && JSON.stringify(destination.tables) !== JSON.stringify(plan.destinations))
          throw Error('目标排序规则映射或建表定义已变化，请重新预览');
        const { views, dependencies: viewDependencies } = await planTransferViews(context, request.source.database, target,
          source.viewSource, mysqlDataTransferTargetNames(request), viewSync, request.viewMappings, destination.collationRules);
        if (JSON.stringify(views) !== JSON.stringify(plan.views)) throw Error('目标视图计划已变化，请重新预览');
        if (request.includeTriggers && JSON.stringify(await preflightTransferTriggers(context, target, destination.tables,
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
        const creations = write ? [] : plan.destinations;
        if (creations.length) await requireInnoDbStrictMode(context);
        for (const [index, table] of creations.entries()) {
          stage = '创建和核对目标表 ' + table.name;
          const receipt = result.tables[index];
          const deferred = plan.deferred.get(table.name);
          const { rows } = await structureTaskQuery<ResultSetHeader>(context, transferCreateSql(target, table, deferred), () => {
            receipt.structure = 'submitted'; protectedCommand = true;
          });
          protectedCommand = false;
          receipt.structure = 'created';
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
        for (const [index, table] of creations.entries()) {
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
          const receipt = result.tables[index];
          const { rows } = await structureTaskQuery<ResultSetHeader>(context, transferAddForeignKeysSql(target, table, deferred), () => {
            receipt.foreignKeys = 'submitted'; protectedCommand = true;
          });
          protectedCommand = false;
          const actual = await readTransferTable(context, target, table.name, { preserveTableOptions: true });
          if (rows.warningStatus !== 0 || actual.mode !== table.mode || !matchesTransferDefinition(table, actual))
            throw Error('补齐外键后回读与来源不一致');
          // 在开启外键检查时，服务端可能重建当前表，后续步骤使用本条 ALTER 核验后的编号。
          cycleTables.set(table.name, { table, id: await readTransferTableId(context, target, table.name) });
          receipt.foreignKeys = 'verified';
        }
        const recheckParents = async () => {
          if (!destination.parents.length) return;
          stage = '重新核对现有父表';
          const current = await readExistingTransferParents(context, target, plan.destinations, destination.sourceParents, false, !!plan.destinations[0]?.portableSql);
          if (JSON.stringify(current) !== JSON.stringify(destination.parents)) throw Error('现有父表已变化');
        };
        for (const [index, view] of views.entries()) {
          if (view.same) continue;
          stage = (viewSync ? '同步和核对目标视图 ' : '创建和核对目标视图 ') + view.name;
          const receipt = result.tables[creations.length + index];
          await writeTransferView(context, target, view, viewDependencies, () => {
            receipt.structure = 'submitted'; protectedCommand = true;
          }, () => { protectedCommand = false; });
          receipt.structure = viewSync ? 'updated' : 'created';
        }
        if (staging) {
          stage = '准备目标事务';
          const verifyForeignKeys = plan.checks.length > 0;
          // MariaDB 的会话可能包含 MySQL 无法识别的模式，写入沿用已复核的目标配置。
          const modes = plan.destinations[0].mode.split(',').filter(Boolean);
          if (!modes.includes('NO_AUTO_VALUE_ON_ZERO')) modes.push('NO_AUTO_VALUE_ON_ZERO');
          await structureTaskQuery(context, "SET SESSION sql_mode = '" + modes.join(',') + "'");
          if (write || verifyForeignKeys) await structureTaskQuery(context, context.managed.status.dialect === 'mysql'
            ? 'SET SESSION max_execution_time = 120000' : 'SET SESSION max_statement_time = 120');
          if (!write) {
            await structureTaskQuery(context, 'SET SESSION TRANSACTION ISOLATION LEVEL REPEATABLE READ');
            await structureTaskQuery(context, 'START TRANSACTION');
            await recheckParents();
          }
          const baseline: TransferRows[] = [];
          const merged = primaryMode ? plan.definitions.map((table, index) => planTransferMerge(table, plan.existing![index], primaryMode)) : undefined;
          const merging: Awaited<ReturnType<typeof readTransferMergeTarget>>[] = [];
          const remaining = staged.reduce((budget, rows) => ({ rows: budget.rows - rows.records, bytes: budget.bytes - rows.bytes }),
            { rows: limits.rows as number, bytes: limits.bytes as number });
          // 已核对的目标数据范围和元数据锁保留到事务末尾；替换模式另按预览复核原行。
          for (const [index, table] of (replacement || merge ? [] : writable).entries()) {
            if (append) {
              stage = '核对追加前的目标记录 ' + table.name;
              const before = await readTransferRows(context, target, table, remaining, staging.digestKey, { lock: 'share' });
              const definition = plan.destinations[index];
              // 覆盖索引可能只锁住参与映射的字段。读完原行所有字段，保护未映射值并保留原行预算。
              const original = definition.columns.length === table.columns.length ? before :
                await readTransferRows(context, target, definition, remaining, staging.digestKey, { lock: 'share' });
              remaining.rows -= original.records; remaining.bytes -= original.bytes;
              baseline.push(before);
              continue;
            }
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
          if (replacement) {
            stage = '锁定并核对待替换的记录';
            const before = await readReplacementTargetRows(context, target, plan.destinations, staging.digestKey, 'update', replacement.ranges);
            if (JSON.stringify(before) !== JSON.stringify(replacement.target)) throw Error('目标原有数据已变化，请重新预览替换');
            await assertTransferReplacementBoundary(context, target, plan.destinations);
          }
          if (merge && merged) {
            stage = '锁定并核对待合并的目标记录';
            const budget = newTransferMergeBudget();
            await setTransferForeignKeyChecks(context, true);
            for (const [index, item] of merged.entries()) {
              const rows = await readTransferMergeTarget(context, target, item, source.mergeKeys.get(plan.definitions[index].name)!,
                staging.digestKey, budget, true);
              merging.push(rows);
            }
            if (JSON.stringify(merging.map(transferMergeFacts)) !== JSON.stringify(merge)) {
              const key = request.mappings?.some(mapping => mapping.matchKey) ? '匹配键' : '主键配对';
              throw Error('目标数据或' + key + '已变化，请重新预览' + existingAction);
            }
            await assertTransferMergeBoundary(context, target, merged, merge);
          }
          if (replacement || verifyForeignKeys) {
            stage = replacement ? '准备替换已核对的数据' : '准备写入循环引用数据';
            await setTransferForeignKeyChecks(context, false);
          }
          if (replacement) {
            for (let index = plan.destinations.length - 1; index >= 0; index--) {
              const table = plan.destinations[index];
              if (!replacement.target[index].records) continue;
              stage = '删除目标原有记录 ' + table.name;
              const { rows } = await structureTaskQuery<ResultSetHeader>(context, transferDeleteSql(target, table, replacement.ranges?.[index]),
                () => { existingWritesStarted = true; });
              if (rows.warningStatus !== 0 || rows.affectedRows !== replacement.target[index].records)
                throw Error('删除的记录数与替换预览不一致');
            }
            if (!verifyForeignKeys) await setTransferForeignKeyChecks(context, true);
          }
          for (const [index, table] of writable.entries()) {
            stage = '写入数据 ' + table.name;
            for await (const batch of staging.read(index, table, staged[index], context.checkCancelled)) {
              try {
                if (merged) await writeTransferMergeRows(context, target, merged[index], merging[index], batch, staging.digestKey, () => { existingWritesStarted = true; });
                else {
                  if (write) existingWritesStarted = true;
                  await writeTransferRows(context, target, table, batch);
                }
              }
              catch (error) {
                // 约束拒绝只终止当前 INSERT；先确认事务回滚，再报告之前的写入和删除均已撤销。
                try { await structureTaskQuery(context, 'ROLLBACK'); dataRolledBack = true; }
                catch { /* 连接或取消阻断了回滚确认，沿用未确认提交的回执。 */ }
                throw error;
              }
            }
          }
          if (verifyForeignKeys) {
            stage = '恢复传输会话的外键检查';
            await setTransferForeignKeyChecks(context, true);
          }
          const finalMergeBudget = newTransferMergeBudget();
          for (const [index, table] of writable.entries()) {
            const rows = append ? appendTransferSummary(baseline[index], staged[index]) : staged[index];
            stage = (table.columns.some(column => column.generated) ? '回读数据和生成值 ' : '回读数据 ') + table.name;
            const where = replacement?.ranges?.[index];
            if (where) stage = '核对写入记录均命中目标条件 ' + table.name;
            try {
              if (merged) {
                await verifyTransferMergeTarget(context, target, merged[index], merging[index], finalMergeBudget, staging.digestKey);
                continue;
              }
              const actual = await readTransferRows(context, target, table, { rows: rows.records, bytes: rows.bytes }, staging.digestKey,
                write ? { lock: 'share', where } : undefined);
              if (actual.digest !== rows.digest || actual.records !== rows.records || actual.bytes !== rows.bytes)
                throw Error('目标写入回读与来源快照不一致');
            } catch (error) {
              try { await structureTaskQuery(context, 'ROLLBACK'); dataRolledBack = true; }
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
              dataRolledBack = true;
              throw Error('存在未满足的外键约束');
            }
          }
          if (replacement) {
            stage = '提交前核对替换目标的入向外键';
            await assertTransferReplacementBoundary(context, target, plan.destinations);
          }
          if (merge && merged) {
            stage = '提交前核对合并目标的入向外键';
            await assertTransferMergeBoundary(context, target, merged, merge);
          }
          for (const table of creations) {
            if (!table.autoIncrement) continue;
            stage = '提交前核对目标自增计数 ' + table.name;
            if (await readTransferAutoIncrement(context, target, table.name) !== table.autoIncrement) {
              await structureTaskQuery(context, 'ROLLBACK');
              dataRolledBack = true;
              throw Error('写入后的目标自增计数与来源快照不一致');
            }
          }
          stage = '提交数据事务';
          await structureTaskQuery(context, 'COMMIT', () => { protectedCommand = true; committing = true; });
          committing = false; protectedCommand = false;
          staged.forEach((rows, index) => {
            const skippedSourceRows = merge?.[index].skippedSourceRows;
            result.tables[index].rows = rows.records - (skippedSourceRows ?? 0);
            if (replacement) result.tables[index].replacedRows = replacement.target[index].records;
            if (merge) {
              result.tables[index].matchedRows = merge[index].matchedRows;
              result.tables[index].insertedRows = merge[index].insertedRows;
              if (skippedSourceRows !== undefined) result.tables[index].skippedSourceRows = skippedSourceRows;
            }
          });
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
              protectedCommand = true; receipt.status = 'submitted';
            }, () => { protectedCommand = false; });
            receipt.status = 'verified';
          }
        }
        result.status = 'completed';
        stage = '等待目标连接收尾';
        return result;
      }, { tables: [...plan.destinations.map(table => table.name), ...plan.views.map(view => view.name)], protected: () => protectedCommand });
    } catch (error) {
      failure = error;
      if (write ? !existingWritesStarted : !hasStructureProgress()) throw error;
      const unconfirmed = committing || result.status === 'completed' || result.tables.some(table => table.structure === 'submitted' || table.foreignKeys === 'submitted') ||
        result.triggers?.some(trigger => trigger.status === 'submitted');
      result.status = unconfirmed ? 'unknown' : 'incomplete';
      const code = (error as { code?: unknown })?.code;
      const serverCode = typeof code === 'string' && /^(?:ER_[A-Z0-9_]{1,80}|ECONNRESET|ETIMEDOUT)$/.test(code) ? '（' + code + '）' : '';
      const detail = error instanceof ViewProjectionError || error instanceof TriggerCompilationError ? error.message + '。' : '';
      result.message = stage + serverCode + '。' + detail + (unconfirmed ? '部分操作或连接收尾尚未确认，请核对目标库及回执。' :
        dataRolledBack ? write ? '整批' + existingAction + '已回滚。' : '整批数据已回滚，已建表和外键保留。' :
          result.triggers?.length && result.tables.some(table => table.rows !== null) ? '已验证提交的数据保留，请核对未装配的触发器。' :
          write ? existingAction + '事务未确认提交。' : staging ? '已确认创建的表保留，数据事务未确认提交。' :
            viewSync ? '已核对的视图变更保留。' : '已确认建表及补齐的外键保留。');
      return result;
    } finally {
      try { await staging?.dispose(); }
      catch (error) {
        const message = '加密暂存文件清理未确认。';
        if (write ? !existingWritesStarted : !hasStructureProgress())
          throw new AggregateError([failure, error], (failure instanceof Error ? failure.message + '。' : '') + message);
        result.message = (result.message ?? '') + message;
      } finally { sourceSnapshot?.key.fill(0); this.running = false; }
    }
  }
}
