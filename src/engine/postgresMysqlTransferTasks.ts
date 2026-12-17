import { randomBytes, randomUUID } from 'node:crypto';
import type { ResultSetHeader } from 'mysql2';
import type { PostgresConnectionProfile } from '../shared/contracts';
import { crossEngineSyncPreviewExpired } from '../shared/dataSyncSqlReview';
import type { DataSyncSqlReviewGroup } from '../shared/dataSyncSqlReviewText';
import type { MysqlDataTransferCheckpoint, MysqlTransferDataOutcome } from '../shared/dataTransferReceipt';
import { mysqlDataTransferLimits as limits, type MysqlDataTransferEndpoint } from '../shared/mysqlDataTransfer';
import { crossTransferCreatesTable, crossTransferReadsRows, crossTransferUsesKey, postgresMysqlTransferApplySchema, postgresMysqlTransferPreviewSchema,
  sqliteMysqlTransferApplySchema, sqliteMysqlTransferPreviewSchema, type PostgresMysqlTransferPreview,
  type PostgresMysqlTransferApplyInput, type PostgresMysqlTransferPreviewInput, type PostgresMysqlTransferResult } from '../shared/postgresMysqlTransfer';
import { assertCrossSyncCounts, assertCrossSyncSourceAbsence, assertCrossSyncTarget, crossSyncDeleteCount, crossSyncReviewGroups, crossSyncUpdateIndexes,
  findMysqlCrossSyncKey, mysqlCompareTableStamp, stageCrossSyncRows, verifyFilteredCrossSyncResult,
  type CrossSyncReviewTable, type CrossSyncSelection } from './crossEngineCompareSync';
import { crossEngineMysqlWhere, orderTransferTables, readTransferRows, writeTransferRows, type TransferContext, type TransferRows, type TransferRowTable,
  type TransferTable } from './mysqlDataTransfer';
import { appendTransferSummary, readTransferReferenceTarget, readTransferTargetGrants, readTransferWriteTarget } from './mysqlDataTransferExisting';
import { setTransferForeignKeyChecks } from './mysqlDataTransferIntegrity';
import { bindTransferBatchParentAliases } from './mysqlDataTransferParents';
import { assertTransferReplacementActions, readReplacementTargetRows, transferDeleteSql } from './mysqlDataTransferReplace';
import { assertTransferMergeBoundary, deleteTransferMergeRows, planTransferMergeTarget, transferMergeDeleteStatement, transferMergeFacts, transferMergeKey,
  transferMergeReviewBatch, verifyTransferMergeDeleteKeys,
  verifyTransferMergeTarget, writeTransferMergeRows,
  type MergeColumns, type MergeSelectedUpdate } from './mysqlDataTransferMerge';
import { MysqlDataTransferStaging } from './mysqlDataTransferStaging';
import type { MysqlTransferTargetPort } from './mysqlDataTransferTasks';
import { postgresMysqlMatchCounts, readPostgresMysqlMatches } from './postgresMysqlTransferKeyed';
import { openPostgresMysqlRows, readLockedPostgresTransferRelation, withPostgresMysqlSource } from './postgresMysqlTransferRows';
import { PostgresMysqlCreateTasks } from './postgresMysqlCreateTasks';
import { postgresMysqlExistingParent, preparePostgresMysqlCreations, type PostgresMysqlCreateTarget } from './postgresMysqlTransferCreate';
import { assertVacant, mysqlTransferCreationSql, publishMysqlTransferCreations, targetFacts } from './mysqlTransferNewTable';
import { structureTaskQuery } from './structureDefinition';
import { readSqliteMysqlRows, type SqliteMysqlSnapshot } from './sqliteMysqlTransferRows';

interface Evidence { stamp: string; rows: TransferRows; }
type TransferSource = PostgresConnectionProfile | SqliteMysqlSnapshot;
type CreationTarget = Awaited<ReturnType<typeof targetFacts>>;
type MixedCreation = { environment: CreationTarget; blueprints: PostgresMysqlCreateTarget[]; stamp: string };
interface Plan {
  input: PostgresMysqlTransferPreviewInput; evidence: Evidence[]; targetStamps: string[];
  matches: (ReturnType<typeof transferMergeFacts> | undefined)[];
  replacements: (TransferRows | undefined)[];
  creation?: MixedCreation;
  sync?: CrossSyncSelection;
  review?: DataSyncSqlReviewGroup[];
  key: Buffer; expires: number; revision: number; owner: string; sqlite: boolean;
}
interface TargetEntry {
  table: TransferTable; write: TransferRowTable; stamp: string; defaults: string[];
  id: string; referenceOnly: boolean;
  syncWhere?: string;
  syncComparison?: TransferRowTable;
  keyed?: { columns: MergeColumns; name: string; required?: string };
  replacement?: { where?: string };
}
const sameEndpoint = (a: MysqlDataTransferEndpoint, b: MysqlDataTransferEndpoint) => a.connectionId === b.connectionId && a.database === b.database;
const sameRows = (a: TransferRows, b: TransferRows) => a.records === b.records && a.bytes === b.bytes && a.digest === b.digest;
const emptyRows: TransferRows = { records: 0, bytes: 0, digest: '0' };

/** 新表放在内部清单末尾，使已有表预检、加密暂存槽和回读顺序始终使用同一套编号。 */
function existingInput(input: PostgresMysqlTransferPreviewInput) {
  return { ...input, tables: input.tables.filter(entry => !crossTransferCreatesTable(entry.mode)) };
}

// 引用父表没有写入，其出向外键不参加本批记录的执行排序。
const targetOrderTable = ({ table, referenceOnly }: TargetEntry) => referenceOnly ? { ...table, foreignKeys: [] } : table;

function mixedOrder(input: PostgresMysqlTransferPreviewInput, entries: TargetEntry[], creation: MixedCreation) {
  const { database } = input.target;
  const replacing = new Set(input.tables.flatMap(entry => entry.replacement ? [entry.target] : []));
  const projected = creation.blueprints.map(plan => ({ name: plan.target, foreignKeys: plan.foreign.map(key => {
    if (replacing.has(key.parent) && key.onDelete !== 'NO ACTION' && key.onDelete !== 'RESTRICT')
      throw Error('新表「' + plan.target + '」可能随替换目标的删除动作发生级联变化');
    return { name: key.name, parent: { database, table: key.parent } };
  }) }));
  const ordered = orderTransferTables([...entries.map(targetOrderTable), ...projected], database);
  if (ordered.deferred.size) throw Error('本批目标表之间有循环外键，无法按父表先写入');
  return ordered.definitions.map(table => input.tables.findIndex(entry => entry.target === table.name));
}

async function beginTarget(context: TransferContext, writable: boolean, keyed: boolean) {
  await structureTaskQuery(context, 'SET SESSION lock_wait_timeout = 10');
  await structureTaskQuery(context, 'SET SESSION innodb_lock_wait_timeout = 10');
  await structureTaskQuery(context, "SET SESSION time_zone = '+00:00'");
  await structureTaskQuery(context, context.managed.status.dialect === 'mysql' ?
    'SET SESSION max_execution_time = 120000' : 'SET SESSION max_statement_time = 120');
  if (writable || keyed) {
    await setTransferForeignKeyChecks(context, true);
    await structureTaskQuery(context, 'SET SESSION unique_checks = 1');
    if (context.managed.status.dialect === 'mariadb') await structureTaskQuery(context, 'SET SESSION check_constraint_checks = 1');
    await structureTaskQuery(context, "SET SESSION sql_mode = IF(FIND_IN_SET('NO_AUTO_VALUE_ON_ZERO', @@SESSION.sql_mode), @@SESSION.sql_mode, CONCAT_WS(',', NULLIF(@@SESSION.sql_mode, ''), 'NO_AUTO_VALUE_ON_ZERO'))");
  }
  await structureTaskQuery(context, 'SET SESSION TRANSACTION ISOLATION LEVEL REPEATABLE READ');
  // 按键预览只填充连接私有的临时键表，目标持久表仍不写入。
  await structureTaskQuery(context, 'START TRANSACTION ' + (writable || keyed ? 'READ WRITE' : 'READ ONLY'));
}

async function readTargets(context: TransferContext, input: PostgresMysqlTransferPreviewInput, sync?: CrossSyncSelection) {
  const grants = input.tables.some(entry => entry.mode !== 'reference') ? await readTransferTargetGrants(context, '传输') : [];
  const output: TargetEntry[] = [];
  let definitionBytes = 0;
  for (const [slot, { source, target, fields, mode, key, replacement }] of input.tables.entries()) {
    const byKey = crossTransferUsesKey(mode), referenceOnly = mode === 'reference';
    const { id, table } = referenceOnly ? await readTransferReferenceTarget(context, input.target, target) :
      await readTransferWriteTarget(context, input.target, target, byKey ? '按键传输' : replacement ? '替换' : '追加', grants, true, true);
    if (!table.serverIdentity || !referenceOnly && !table.safeDefaults) throw Error('无法核对目标表「' + target + '」的原生身份或默认值');
    definitionBytes += Buffer.byteLength(JSON.stringify([table.items, table.options]));
    if (definitionBytes > limits.definitionBytes) throw Error('本批目标表定义超过传输上限');
    const available = new Map(table.columns.map(column => [column.name, column]));
    const columns = fields.map(field => {
      const column = available.get(field.target);
      if (!column || !referenceOnly && column.generated) throw Error('目标字段「' + field.target + '」不存在或由服务器生成');
      available.delete(field.target);
      return column;
    });
    const omitted = [...available.values()];
    const required = omitted.find(column => !column.allowsOmission);
    if (required && !byKey && !referenceOnly) throw Error('目标字段「' + target + '.' + required.name + '」没有默认值，必须映射');
    // 自增计数可随着其他追加正常增长，结构、约束及物理表编号必须保持一致。
    const stamp = JSON.stringify([id, table.serverIdentity, table.definitionKey, table.dialect, table.version,
      table.mode.split(',').filter(mode => mode !== 'NO_AUTO_VALUE_ON_ZERO'), table.checks, table.foreignKeys]);
    const write = { name: target, dialect: table.dialect, columns };
    const result: TargetEntry = { table, write, stamp, id, referenceOnly, defaults: referenceOnly ? [] : omitted.map(column => column.name) };
    if (replacement) {
      const where = replacement.scope === 'filtered' ? crossEngineMysqlWhere(table, replacement.filter) : undefined;
      result.replacement = { where };
    }
    if (byKey) {
      const selection = sync?.tables[slot];
      if (selection?.targetFilter) result.syncWhere = crossEngineMysqlWhere(table, selection.targetFilter);
      if (selection?.comparison) {
        const byName = new Map(table.columns.map(column => [column.name, column]));
        result.syncComparison = { ...write, columns: selection.comparison.fields.map(({ target: name }) => {
          const column = byName.get(name);
          if (!column) throw Error('目标核对字段「' + name + '」已不存在');
          return column;
        }) };
      }
      const unique = selection && findMysqlCrossSyncKey(table, selection.keys);
      if (selection && !unique) throw Error('目标表「' + target + '」的核对键须对应完整主键或唯一索引');
      const selectedKey = unique ? { name: unique.name, columns: unique.parts.map(part => part.columnName!) } : key;
      const columns = planTransferMergeTarget({ id, table, write, mapping: { table: source, fields, defaultFields: result.defaults } },
        mode === 'merge' ? 'merge' : mode === 'update-existing' ? 'updateExisting' : 'insertMissing', selectedKey);
      if (selection) {
        const changed = crossSyncUpdateIndexes(selection);
        if ([...changed].some(index => !columns.update.includes(index))) throw Error('目标表「' + target + '」的差异含受保护的主键或自增字段');
        columns.update = columns.update.filter(index => changed.has(index));
      }
      result.keyed = { columns, name: selectedKey?.name ?? 'PRIMARY', required: required?.name };
    }
    output.push(result);
  }
  const tables = await bindTransferBatchParentAliases(context, input.target, output.map(targetOrderTable));
  const ordered = orderTransferTables(tables, input.target.database);
  if (ordered.deferred.size) throw Error('本批目标表之间有循环外键，无法按父表先写入');
  return { entries: output, order: ordered.definitions.map(table => input.tables.findIndex(entry => entry.target === table.name)) };
}

function remainingTargetBudget(evidence: readonly Evidence[]) {
  return evidence.reduce((budget, { rows }) => ({ rows: budget.rows - rows.records, bytes: budget.bytes - rows.bytes }),
    { rows: limits.rows as number, bytes: limits.bytes as number });
}

/** 预览和执行使用同一套目标键语义。执行先锁定所有目标并核对旧行，再开始任何写入。 */
async function observeTargets(context: TransferContext, endpoint: MysqlDataTransferEndpoint, entries: TargetEntry[], evidence: Evidence[],
  staging: MysqlDataTransferStaging, expected?: Plan['matches'], sync?: CrossSyncSelection) {
  const budget = remainingTargetBudget(evidence);
  const deleting = entries.filter((_, index) => crossSyncDeleteCount(sync, index));
  if (deleting.length) await assertTransferReplacementActions(context, endpoint, deleting.map(entry => entry.table));
  const observed = [];
  const plans: MergeColumns[] = [], facts: ReturnType<typeof transferMergeFacts>[] = [];
  for (const [index, { keyed, table, write, replacement, id, syncWhere, syncComparison, referenceOnly }] of entries.entries()) {
    if (keyed) {
      const rows = evidence[index].rows;
      const selection = sync?.tables[index];
      if (selection) await assertCrossSyncTarget(selection, mysqlCompareTableStamp(table), sync.targetKey,
        (budget, key) => readTransferRows(context, endpoint, syncComparison ?? write, budget, key, { lock: expected ? 'update' : undefined, where: syncWhere }), id);
      const matched = await readPostgresMysqlMatches(context, endpoint, keyed.columns,
        staging.read(index, write, rows, context.checkCancelled), rows.records, staging.digestKey, budget, !!expected,
        selection ? { index: keyed.name, deletions: selection.deletions } : undefined);
      const match = transferMergeFacts(matched.state);
      // 筛选同步已复核筛选内原值和完整目标键。筛选外未选记录使用本次锁内读取的状态做保留证据。
      if (expected && !selection?.targetFilter && JSON.stringify(match) !== JSON.stringify(expected[index]))
        throw Error('目标表「' + table.name + '」的匹配记录或目标原值已变化，请重新预览');
      if (match.insertedRows && keyed.required) throw Error('目标表「' + table.name + '」将新增记录，字段「' + keyed.required + '」没有默认值，必须映射');
      if (match.before.records + match.insertedRows > limits.rows) throw Error('按键传输后的目标记录超过本批上限');
      plans.push(keyed.columns);
      facts.push(match);
      const counts = postgresMysqlMatchCounts(keyed.columns, matched.state);
      let selectedUpdates: Map<string, MergeSelectedUpdate> | undefined;
      if (selection) {
        assertCrossSyncCounts(selection, counts);
        verifyTransferMergeDeleteKeys(keyed.columns, matched.state, selection.deletions, staging.digestKey);
        selectedUpdates = new Map();
        for (const { fields, records } of selection.updates) for (const { source, preserved } of records) {
          const id = transferMergeKey(staging.digestKey, matched.normalize(source), keyed.columns.keys);
          if (!id || !matched.state.rows.has(id) || selectedUpdates.has(id)) throw Error('所选记录的更新键与目标匹配结果不一致');
          selectedUpdates.set(id, { fields, before: preserved?.values });
        }
      }
      observed.push({ baseline: undefined, matched, facts: match, counts, selectedUpdates });
      continue;
    }
    let baseline: TransferRows | undefined;
    if (expected && !replacement && !referenceOnly) {
      // 字段子集可能走覆盖索引，再读全记录以锁住实际数据及插入范围。
      baseline = await readTransferRows(context, endpoint, write, budget, staging.digestKey, { lock: 'share' });
      const full = write.columns.length === table.columns.length ? baseline :
        await readTransferRows(context, endpoint, table, budget, staging.digestKey, { lock: 'share' });
      budget.rows -= full.records;
      budget.bytes -= full.bytes;
    }
    observed.push({ baseline, matched: undefined, facts: undefined, counts: undefined, selectedUpdates: undefined });
  }
  await assertTransferMergeBoundary(context, endpoint, plans, facts);
  return observed;
}

/** 复用预览内的键匹配及加密暂存批次，导出时无需再访问数据库。 */
async function mysqlSyncReview(context: TransferContext, endpoint: MysqlDataTransferEndpoint, targets: Awaited<ReturnType<typeof readTargets>>,
  evidence: Evidence[], observed: Awaited<ReturnType<typeof observeTargets>>, staging: MysqlDataTransferStaging, sync: CrossSyncSelection) {
  const tables: CrossSyncReviewTable[] = [];
  for (const [index, { write, keyed }] of targets.entries.entries()) {
    const { matched, selectedUpdates } = observed[index];
    if (!keyed || !matched) throw Error(crossEngineSyncPreviewExpired);
    const { deletions } = sync.tables[index];
    const review: CrossSyncReviewTable = { table: write.name, writes: [],
      deletes: deletions.length ? [transferMergeDeleteStatement(endpoint, keyed.columns, deletions)] : [] };
    for await (const batch of staging.read(index, write, evidence[index].rows, context.checkCancelled)) {
      review.writes.push(...transferMergeReviewBatch(endpoint, keyed.columns, matched.state, batch.map(matched.normalize), staging.digestKey, selectedUpdates));
    }
    tables.push(review);
  }
  return crossSyncReviewGroups(tables, targets.order);
}

/** 复核选中范围的完整目标记录，执行时持有范围锁直到提交或回滚。 */
async function observeReplacements(context: TransferContext, endpoint: MysqlDataTransferEndpoint, entries: TargetEntry[],
  key: Buffer, expected?: Plan['replacements']) {
  const selected = entries.flatMap(({ table, replacement }, index) => replacement ? [{ table, ...replacement, index }] : []);
  const observed: Plan['replacements'] = Array(entries.length).fill(undefined);
  if (!selected.length) return observed;
  await assertTransferReplacementActions(context, endpoint, selected.map(entry => entry.table));
  const snapshots = await readReplacementTargetRows(context, endpoint, selected, key, expected ? 'update' : undefined);
  for (const [slot, { table, index }] of selected.entries()) {
    const previous = expected?.[index], snapshot = snapshots[slot];
    if (expected && (!previous || !sameRows(previous, snapshot)))
      throw Error('目标表「' + table.name + '」的待替换记录已变化，请重新预览');
    observed[index] = snapshot;
  }
  return observed;
}

async function streamSource(context: TransferContext, input: PostgresMysqlTransferPreviewInput, profile: TransferSource,
  tables: TransferRowTable[], key: Buffer, staging?: MysqlDataTransferStaging, expected?: Evidence[], sync?: CrossSyncSelection,
  mixed?: { environment: CreationTarget; existing: TargetEntry[] }): Promise<{ evidence: Evidence[]; creation?: MixedCreation }> {
  if (sync) {
    if (crossSyncDeleteCount(sync) && !('sqliteSnapshot' in profile)) await withPostgresMysqlSource(context, input.source, profile, async connection => {
      const budget = { rows: limits.rows as number, bytes: limits.bytes as number };
      for (const [index, table] of sync.tables.entries()) {
        if (!table.deletions.length) continue;
        const entry = input.tables[index], projection = tables[index];
        const indexes = table.keys.map(key => entry.fields.findIndex(field => field.target === key));
        const reader = await openPostgresMysqlRows(connection, { ...entry, fields: indexes.map(slot => entry.fields[slot]) },
          { ...projection, columns: indexes.map(slot => projection.columns[slot]) }, context, false,
          table.deletions.map(row => indexes.map(slot => row[slot])));
        await assertCrossSyncSourceAbsence(table, reader.stamp, key, indexes, budget, reader.read);
      }
    });
    const evidence: Evidence[] = [];
    for (const table of sync.tables) evidence.push({ stamp: '', rows: await stageCrossSyncRows(staging!, table, context.checkCancelled) });
    return { evidence };
  }
  if ('sqliteSnapshot' in profile) {
    const stamp = JSON.stringify([profile.schemaKey, profile.sha256]);
    if (expected && stamp !== expected[0].stamp) throw Error('SQLite 来源在预览后已变化，请重新预览');
    const names = input.tables[0].fields.map(field => field.source);
    const rows = staging ? await staging.stageRows(context.checkCancelled,
      accept => readSqliteMysqlRows(profile, names, tables[0], key, context, accept)) :
      await readSqliteMysqlRows(profile, names, tables[0], key, context);
    if (expected && !sameRows(rows, expected[0].rows)) throw Error('SQLite 来源记录已变化，请重新预览');
    return { evidence: [{ stamp, rows }] };
  }
  return withPostgresMysqlSource(context, input.source, profile, async connection => {
    const budget = { rows: limits.rows as number, bytes: limits.bytes as number };
    const evidence: Evidence[] = [];
    let creation: MixedCreation | undefined;
    if (mixed) {
      const blueprints = await preparePostgresMysqlCreations(context, connection, { tables: input.tables.slice(tables.length) }, mixed.environment.facts,
        true, mixed.existing.map((entry, index) => postgresMysqlExistingParent(input.tables[index], entry.table)));
      const parents = new Set(blueprints.flatMap(plan => plan.foreign.map(key => key.parent)));
      // 沿用已建结构的表只在被新表实际引用时参与对应的外键，显式指定的父表仍须匹配。
      const unused = mixed.existing.find((entry, index) => entry.referenceOnly && !input.tables[index].referenceWhenUsed && !parents.has(entry.table.name));
      if (unused) throw Error('父表「' + unused.table.name + '」没有可迁移的外键引用，请核对新建子表和键列映射');
      if (!mixed.environment.identityStep && blueprints.some(plan => plan.fields.some(field => field.identity)))
        throw Error('目标会话的自增步长及偏移须为 1，才能按来源定位下一编号');
      const stamp = JSON.stringify(blueprints.map(plan => [plan.sourceStamp, plan.foreign]));
      const bytes = Buffer.byteLength(JSON.stringify(blueprints.map(plan => [plan.fields, plan.indexes, plan.foreign, plan.notes])));
      if (bytes > limits.definitionBytes) throw Error('本批目标建表计划超过字节上限');
      creation = { environment: mixed.environment, blueprints, stamp };
      mixedOrder(input, mixed.existing, creation);
    }
    const projections = [...tables, ...creation?.blueprints.map(plan => plan.write) ?? []];
    for (const [index, entry] of input.tables.entries()) {
      if (entry.mode === 'create-structure' || entry.mode === 'reference') {
        let stamp: string;
        if (entry.mode === 'reference') {
          const relation = await readLockedPostgresTransferRelation(connection, entry.source);
          const columns = new Set(relation.columns.map(column => column.name));
          if (entry.fields.some(field => !columns.has(field.source))) throw Error('来源父表「' + entry.source + '」的映射字段已变化');
          stamp = JSON.stringify([connection.serverIdentity, connection.version, relation.oid, relation.fingerprint]);
        } else stamp = creation!.blueprints[index - tables.length].sourceStamp;
        if (expected && stamp !== expected[index].stamp) throw Error('来源表「' + entry.source + '」已变化，请重新预览');
        if (staging) await staging.stageRows(context.checkCancelled, async () => emptyRows);
        evidence.push({ stamp, rows: emptyRows });
        continue;
      }
      const source = await openPostgresMysqlRows(connection, entry, projections[index], context, index >= tables.length);
      if (expected && source.stamp !== expected[index].stamp) throw Error('来源表「' + entry.source + '」已变化，请重新预览');
      const rows = staging ? await staging.stageRows(context.checkCancelled, accept => source.read(budget, key, accept)) : await source.read(budget, key);
      if (expected && !sameRows(rows, expected[index].rows)) throw Error('来源表「' + entry.source + '」的记录已变化，请重新预览');
      budget.rows -= rows.records;
      budget.bytes -= rows.bytes;
      evidence.push({ stamp: source.stamp, rows });
    }
    return { evidence, creation };
  });
}

/** 预览只保留计数和有密钥的摘要。应用时先复核整批来源，再在单个目标事务中写入和回读。 */
export class PostgresMysqlTransferTasks {
  private readonly previews = new Map<string, Plan>();
  private readonly creations: PostgresMysqlCreateTasks;
  private running = false;

  constructor(private readonly ports: MysqlTransferTargetPort, private readonly now = Date.now,
    private readonly checkpoint?: (taskId: string, checkpoint: MysqlDataTransferCheckpoint) => void) {
    this.creations = new PostgresMysqlCreateTasks(ports, now);
  }

  release(id: string, owner: string) {
    this.creations.release(id, owner);
    const plan = this.previews.get(id);
    if (plan?.owner !== owner) return;
    this.previews.delete(id);
    plan.key.fill(0);
  }

  reviewSql(id: string, owner: string, revision: number) {
    const plan = this.previews.get(id);
    if (!plan?.review || plan.owner !== owner || plan.revision !== revision || plan.expires <= this.now())
      throw Error(crossEngineSyncPreviewExpired);
    return plan.review;
  }

  async preview(value: unknown, source: PostgresConnectionProfile, revision: number, owner: string, sync?: CrossSyncSelection): Promise<PostgresMysqlTransferPreview> {
    const input = postgresMysqlTransferPreviewSchema.parse(value);
    const creating = input.tables.filter(entry => crossTransferCreatesTable(entry.mode));
    if (creating.length === input.tables.length) {
      if (this.running) throw Error('跨引擎数据传输正在运行');
      this.running = true;
      try { return await this.creations.preview(input, source, revision, owner); }
      finally { this.running = false; }
    }
    if (creating.length && sync) throw Error('核对快照只支持向已有表同步');
    return this.previewExisting({ ...input, tables: [...existingInput(input).tables, ...creating] }, source, revision, owner, sync);
  }

  previewSqlite(value: unknown, snapshot: SqliteMysqlSnapshot, revision: number, owner: string) {
    const { source, target, taskId, table, mode, key, fields } = sqliteMysqlTransferPreviewSchema.parse(value);
    return this.previewExisting({ source: { connectionId: source.connectionId, database: source.database }, target, taskId,
      tables: [{ source: source.table, target: table, mode, key, fields }] }, snapshot, revision, owner);
  }

  private async previewExisting(input: PostgresMysqlTransferPreviewInput, source: TransferSource, revision: number,
    owner: string, sync?: CrossSyncSelection): Promise<PostgresMysqlTransferPreview> {
    for (const [id, plan] of this.previews) if (plan.expires <= this.now()) this.release(id, plan.owner);
    if (!owner || this.running || this.previews.size >= 8) throw Error('跨引擎数据传输正在运行或预览已达上限');
    this.running = true;
    const key = randomBytes(32);
    try {
      const result = await this.ports.target(input.target, input.taskId, async context => {
        const existing = existingInput(input), keyed = existing.tables.some(entry => crossTransferUsesKey(entry.mode));
        const newNames = input.tables.slice(existing.tables.length).map(entry => entry.target);
        const environment = newNames.length ? await targetFacts(context, input.target) : undefined;
        if (environment) {
          if (environment.storesLowercase && newNames.some(name => name !== name.toLowerCase())) throw Error('目标实例按小写保存新表，请使用小写目标名称');
          await assertVacant(context, input.target, newNames, environment.fold);
        }
        await beginTarget(context, false, keyed);
        const targets = await readTargets(context, existing, sync);
        const replacements = await observeReplacements(context, input.target, targets.entries, key);
        const staging = keyed ? new MysqlDataTransferStaging(key) : undefined;
        try {
          const { evidence, creation } = await streamSource(context, input, source, targets.entries.map(entry => entry.write), key, staging, undefined, sync,
            environment && { environment, existing: targets.entries });
          const observed = staging ? await observeTargets(context, input.target, targets.entries, evidence, staging, undefined, sync) : [];
          const review = sync && staging ? await mysqlSyncReview(context, input.target, targets, evidence, observed, staging, sync) : undefined;
          await structureTaskQuery(context, 'ROLLBACK');
          return { targets, evidence, observed, replacements, creation, review };
        } finally { await staging?.dispose(); }
      });
      const prepared = result.creation;
      const order = prepared ? mixedOrder(input, result.targets.entries, prepared) : result.targets.order;
      const names = new Map(input.tables.map(entry => [entry.target, entry.target]));
      const tables: PostgresMysqlTransferPreview['tables'] = order.map(index => {
        const blueprint = prepared?.blueprints[index - result.targets.entries.length];
        if (blueprint) {
          const { create, foreign } = mysqlTransferCreationSql(blueprint, input.target.database, prepared!.environment.facts, names);
          return { source: input.tables[index].source, target: blueprint.target, records: result.evidence[index].rows.records, defaultFields: [],
            creation: { statements: [create, ...foreign], notes: blueprint.notes, structureOnly: blueprint.entry.mode === 'create-structure' } };
        }
        const { write, keyed, defaults, referenceOnly } = result.targets.entries[index], counts = result.observed[index]?.counts, replacement = result.replacements[index];
        const deleted = crossSyncDeleteCount(sync, index);
        return { source: input.tables[index].source, target: input.tables[index].target, records: result.evidence[index].rows.records,
          defaultFields: counts && !counts.inserted ? [] : defaults, ...(referenceOnly ? { referenceOnly: true } : {}),
          ...(keyed && counts ? { matching: { key: keyed.name, counts,
            ...(sync && counts.matchedUpdates ? { updateFields: keyed.columns.update.map(column => write.columns[column].name) } : {}) } } : {}),
          ...(replacement ? { replacement: { deleted: replacement.records } } : {}), ...(deleted ? { deleted } : {}) };
      });
      const previewId = randomUUID(), expires = this.now() + limits.ttlMs;
      this.previews.set(previewId, { input, evidence: result.evidence, targetStamps: result.targets.entries.map(entry => entry.stamp),
        matches: result.observed.map(entry => entry.facts), replacements: result.replacements, creation: prepared, sync, review: result.review, key, expires, revision, owner,
        sqlite: 'sqliteSnapshot' in source });
      return { previewId, expiresAt: new Date(expires).toISOString(), tables, records: tables.reduce((count, table) => count + table.records, 0),
        ...(tables.some(table => table.replacement || table.deleted) ? { confirmation: input.target.database } : {}) };
    } catch (error) {
      key.fill(0);
      throw error;
    } finally { this.running = false; }
  }

  async apply(value: unknown, source: PostgresConnectionProfile, revision: number, owner: string, syncReceiptBound = false): Promise<PostgresMysqlTransferResult> {
    const input = postgresMysqlTransferApplySchema.parse(value);
    if (this.creations.has(input.previewId)) {
      if (syncReceiptBound) throw Error('新建表预览不能作为差异同步执行');
      if (this.running) throw Error('跨引擎数据传输正在运行');
      this.running = true;
      try { return await this.creations.apply(input, source, revision, owner); }
      finally { this.running = false; }
    }
    return this.applyExisting(input, source, revision, owner, syncReceiptBound);
  }

  applySqlite(value: unknown, snapshot: SqliteMysqlSnapshot, revision: number, owner: string) {
    return this.applyExisting(sqliteMysqlTransferApplySchema.parse(value), snapshot, revision, owner);
  }

  private async applyExisting(input: PostgresMysqlTransferApplyInput, source: TransferSource, revision: number,
    owner: string, syncReceiptBound = false): Promise<PostgresMysqlTransferResult> {
    const plan = this.previews.get(input.previewId);
    if (this.running) throw Error('跨引擎数据传输正在运行');
    if (!plan || plan.sqlite !== ('sqliteSnapshot' in source) || plan.owner !== owner || plan.revision !== revision || plan.expires <= this.now() ||
      !sameEndpoint(input.source, plan.input.source) || !sameEndpoint(input.target, plan.input.target)) throw Error('数据传输预览已失效，请重新预览');
    if (!!plan.sync !== syncReceiptBound) throw Error('跨库同步回执与预览未绑定，请重新预览');
    if (plan.replacements.some(Boolean) && input.confirmation !== plan.input.target.database)
      throw Error('请准确输入预览中的目标数据库名称以确认替换');
    if (crossSyncDeleteCount(plan.sync) && input.confirmation !== plan.input.target.database)
      throw Error('请准确输入预览中的目标数据库名称以确认删除所选记录');
    this.previews.delete(input.previewId);
    this.running = true;
    const staging = new MysqlDataTransferStaging(plan.key);
    plan.key.fill(0);
    let commitSubmitted = false, renameSubmitted = false, writeStarted = false, disposed = false;
    let published = new Set<string>();
    let committed: Extract<PostgresMysqlTransferResult, { status: 'committed' }> | undefined;
    let settledPartial: Extract<PostgresMysqlTransferResult, { status: 'incomplete' }> | undefined;
    const partial = (dataOutcome: 'not-sent' | 'rolled-back' | 'unknown', message: string) => {
      settledPartial = { status: 'incomplete', dataOutcome, message, created: [...published] };
      return settledPartial;
    };
    const recordPhase = (structure: 'pending' | 'submitted' | 'created', dataOutcome: MysqlTransferDataOutcome) => this.checkpoint?.(input.taskId,
      { previewId: input.previewId, source: input.source, target: input.target, facts: { dataOutcome,
        tables: plan.input.tables.map(entry => ({ name: entry.target, sourceName: entry.source,
          content: crossTransferReadsRows(entry.mode) ? 'all' : 'schema',
          structure: crossTransferCreatesTable(entry.mode) ? structure : 'existing', rows: null })) } });
    try {
      return await this.ports.target(input.target, input.taskId, async context => {
        let stage = '准备目标事务';
        try {
          const existing = existingInput(plan.input), keyed = existing.tables.some(entry => crossTransferUsesKey(entry.mode));
          const environment = plan.creation && await targetFacts(context, input.target);
          if (environment && environment.stamp !== plan.creation?.environment.stamp) throw Error('目标数据库或会话条件已变化，请重新预览');
          if (environment) await assertVacant(context, input.target, plan.input.tables.slice(existing.tables.length).map(entry => entry.target), environment.fold);
          await beginTarget(context, true, keyed);
          const verifyExisting = async () => {
            const current = await readTargets(context, existing, plan.sync);
            if (current.entries.some((entry, index) => entry.stamp !== plan.targetStamps[index])) throw Error('目标表定义已变化，请重新预览');
            return current;
          };
          let targets = await verifyExisting();
          const { evidence: current, creation } = await streamSource(context, plan.input, source, targets.entries.map(entry => entry.write),
            staging.digestKey, staging, plan.evidence, plan.sync, environment && { environment, existing: targets.entries });
          let replacements = await observeReplacements(context, input.target, targets.entries, staging.digestKey, plan.replacements);
          let observed = await observeTargets(context, input.target, targets.entries, current, staging, plan.matches, plan.sync);
          if (creation) {
            if (creation.stamp !== plan.creation?.stamp) throw Error('新表结构、外键或自增起点已变化，请重新预览');
            for (const entry of observed) await entry.matched?.scope?.release();
            // 名称发布会隐式提交。先确认整批来源与旧记录，再只发布空表，最后用一个事务写入所有记录。
            recordPhase('pending', 'not-sent');
            await structureTaskQuery(context, 'ROLLBACK');
            await structureTaskQuery(context, 'SET SESSION sql_mode=?', undefined, [creation.environment.mode]);
            const ports: MysqlTransferTargetPort = { target: (endpoint, taskId, action, write) => taskId === input.taskId ?
              action(context) : this.ports.target(endpoint, taskId, action, write) };
            const newProof = new Map<string, string>();
            const result = await publishMysqlTransferCreations(ports, input.target, input.taskId, creation.environment.stamp,
              creation.blueprints.map(plan => plan.target), undefined, async () => ({ plans: creation.blueprints,
                evidence: creation.blueprints.map(() => ({ rows: emptyRows })) }), {
                existing: existing.tables.map(entry => entry.target),
                revalidate: async () => { await verifyExisting(); },
                submitted: () => { renameSubmitted = true; recordPhase('submitted', 'not-sent'); },
                published: async ids => {
                  const entries = (await readTargets(context, plan.input)).entries.slice(existing.tables.length);
                  for (const entry of entries) {
                    if (ids.get(entry.write.name) !== entry.id) throw Error('已发布新表的物理身份发生变化');
                    newProof.set(entry.write.name, entry.stamp);
                  }
                },
              });
            if (result.status !== 'committed') return result;
            published = new Set(result.tables.map(table => table.target));
            recordPhase('created', 'not-sent');
            renameSubmitted = false;
            await beginTarget(context, true, keyed);
            targets = await readTargets(context, plan.input);
            if (targets.entries.some((entry, index) => entry.stamp !== (index < existing.tables.length ? plan.targetStamps[index] : newProof.get(entry.write.name))))
              throw Error('发布后目标表定义已变化，请重新预览');
            replacements = await observeReplacements(context, input.target, targets.entries, staging.digestKey, plan.replacements);
            observed = await observeTargets(context, input.target, targets.entries, current, staging, plan.matches, plan.sync);
            if (observed.slice(existing.tables.length).some(entry => entry.baseline?.records !== 0))
              throw Error('新表已被其它会话写入，请重新预览');
          }
          // 保持数据库约束启用。先按子表优先删除，随后按父表优先写入。
          for (const index of [...targets.order].reverse()) {
            const { table, replacement, keyed } = targets.entries[index], before = replacements[index];
            const deletions = plan.sync?.tables[index].deletions, matched = observed[index].matched;
            if (deletions?.length && keyed && matched) {
              stage = '删除目标表「' + table.name + '」的所选记录失败';
              await deleteTransferMergeRows(context, input.target, keyed.columns, matched.state, deletions, staging.digestKey, () => { writeStarted = true; });
            }
            if (!before?.records) continue;
            stage = '删除目标表「' + table.name + '」的替换范围失败';
            const { rows } = await structureTaskQuery<ResultSetHeader>(context, transferDeleteSql(input.target, table, replacement?.where),
              () => { writeStarted = true; });
            if (rows.warningStatus !== 0 || rows.affectedRows !== before.records) throw Error('删除记录数与替换预览不一致');
          }
          for (const index of targets.order) {
            const { write, keyed, referenceOnly } = targets.entries[index], { matched, selectedUpdates } = observed[index];
            if (referenceOnly) continue;
            stage = '写入目标表「' + write.name + '」失败';
            for await (const batch of staging.read(index, write, current[index].rows, context.checkCancelled)) {
              if (keyed && matched) await writeTransferMergeRows(context, input.target, keyed.columns, matched.state,
                batch.map(matched.normalize), staging.digestKey, () => { writeStarted = true; }, selectedUpdates);
              else {
                writeStarted = true;
                await writeTransferRows(context, input.target, write, batch);
              }
            }
          }
          const verifyBudget = { rows: limits.rows as number, bytes: limits.bytes as number };
          for (const [index, { write, keyed, replacement, syncWhere, referenceOnly }] of targets.entries.entries()) {
            if (referenceOnly) continue;
            stage = replacement?.where ? '核对目标表「' + write.name + '」写入记录的目标筛选条件失败' : '回读目标表「' + write.name + '」失败';
            const { matched, baseline } = observed[index];
            if (keyed && matched) await verifyTransferMergeTarget(context, input.target, keyed.columns, matched.state, verifyBudget, staging.digestKey,
              crossSyncDeleteCount(plan.sync, index), matched.scope?.from);
            else {
              const expected = baseline ? appendTransferSummary(baseline, current[index].rows) : current[index].rows;
              const actual = await readTransferRows(context, input.target, write,
                { rows: expected.records, bytes: expected.bytes }, staging.digestKey, { lock: 'share', where: replacement?.where });
              if (!sameRows(expected, actual)) throw Error('目标表「' + write.name + '」的回读记录与预览不一致');
            }
            if (syncWhere && plan.sync) {
              stage = '核对目标表「' + write.name + '」的筛选范围失败';
              await verifyFilteredCrossSyncResult(plan.sync.tables[index], plan.sync.targetKey, (budget, key) =>
                readTransferRows(context, input.target, write, budget, key, { where: syncWhere, lock: 'share' }));
            }
            await matched?.scope?.release();
          }
          const deleting = targets.entries.filter((entry, index) => entry.replacement || crossSyncDeleteCount(plan.sync, index));
          if (deleting.length) {
            stage = '提交前核对删除目标的入向外键';
            await assertTransferReplacementActions(context, input.target, deleting.map(entry => entry.table));
          }
          // 在发送提交之前结束暂存资源；提交确认以前不能取消连接，也不重放未知提交。
          stage = '清理加密暂存失败';
          await staging.dispose();
          disposed = true;
          await structureTaskQuery(context, 'COMMIT', () => {
            commitSubmitted = true;
            if (published.size) recordPhase('created', 'unknown');
          });
          committed = { status: 'committed', tables: targets.order.map(index => {
            const { counts } = observed[index], replacement = replacements[index], deleted = replacement?.records ?? crossSyncDeleteCount(plan.sync, index);
            const pair = plan.input.tables[index];
            return { source: pair.source, target: targets.entries[index].write.name, dataIncluded: crossTransferReadsRows(pair.mode),
              records: counts ? counts.inserted + counts.matchedUpdates : current[index].rows.records,
              ...(published.has(targets.entries[index].write.name) ? { created: true as const } : {}),
              ...(counts ? { counts } : {}), ...(replacement || deleted ? { deleted } : {}) };
          }) };
          return committed;
        } catch (reason) {
          if (commitSubmitted) return published.size ? partial('unknown', '新表已发布，数据提交结果未知，请核对目标后再操作') :
            { status: 'unknown', message: '目标提交结果未知，请核对目标记录后再操作' };
          try { await structureTaskQuery(context, 'ROLLBACK'); }
          catch { if (writeStarted) return published.size ? partial('unknown', '新表已发布，数据事务回滚未获确认，请核对目标后再操作') :
            { status: 'unknown', message: '目标事务回滚未获确认，请核对目标记录后再操作' }; }
          if (!writeStarted) {
            if (published.size) return partial('not-sent', '新表已发布，数据写入尚未发送。' + (reason instanceof Error ? reason.message : stage));
            if (plan.sqlite) return { status: 'notSent', message: reason instanceof Error ? reason.message : stage };
            throw reason;
          }
          const code = (reason as { code?: unknown })?.code;
          const serverCode = typeof code === 'string' && /^ER_[A-Z0-9_]{1,80}$/.test(code) ? '（' + code + '）' : '';
          if (published.size) return partial('rolled-back', '新表已发布。' + stage + serverCode + '，本批记录均已回滚');
          return { status: 'rolledBack', message: stage + serverCode + '，本批记录均已回滚' };
        }
      }, { tables: plan.input.tables.map(entry => entry.target), protected: () => renameSubmitted || commitSubmitted });
    } catch (error) {
      if (committed) return { ...committed, message: '服务器已确认提交；任务连接关闭未获确认' };
      if (settledPartial) return settledPartial;
      if (published.size) return partial(commitSubmitted || writeStarted ? 'unknown' : 'not-sent', '新表已发布，连接关闭未获确认，请核对目标后再操作');
      if (commitSubmitted || renameSubmitted) return { status: 'unknown', message: '目标提交结果未知，请核对目标记录后再操作' };
      throw error;
    } finally {
      try { if (!disposed) await staging.dispose(); }
      finally { this.running = false; }
    }
  }
}
