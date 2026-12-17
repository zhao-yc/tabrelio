import { randomBytes, randomUUID } from 'node:crypto';
import type { PostgresConnectionProfile } from '../shared/contracts';
import { crossEngineSyncPreviewExpired } from '../shared/dataSyncSqlReview';
import type { DataSyncSqlReviewGroup } from '../shared/dataSyncSqlReviewText';
import { mysqlDataTransferLimits as limits, type MysqlDataTransferEndpoint } from '../shared/mysqlDataTransfer';
import { crossTransferCreatesTable, crossTransferReadsRows, crossTransferUsesKey, mysqlPostgresTransferApplySchema, mysqlPostgresTransferPreviewSchema, type MysqlPostgresTransferPreviewInput,
  type PostgresMysqlTransferPreview, type PostgresMysqlTransferResult } from '../shared/postgresMysqlTransfer';
import { assertCrossSyncCounts, assertCrossSyncSourceAbsence, assertCrossSyncTarget, crossSyncDeleteCount, crossSyncReviewGroups, crossSyncUpdateIndexes,
  mysqlCompareTableStamp, stageCrossSyncRows, verifyFilteredCrossSyncResult, type CrossSyncReviewTable, type CrossSyncSelection } from './crossEngineCompareSync';
import { mysqlPostgresCompareValues, openPostgresCompareTarget, postgresCompareStamp } from './crossEngineTransferCompare';
import { mysqlPostgresColumn, mysqlPostgresCopyLine, mysqlPostgresSourceColumn, mysqlPostgresSourceKeyWhere, MysqlPostgresTargetScopeError,
  stageMysqlPostgresRows, type MysqlPostgresEnumTarget } from './mysqlPostgresTransferRows';
import { assertTransferJsonVersion, beginMysqlTransferSource, crossEngineMysqlWhere, readTransferRows, readTransferTable, withMysqlTransferEnumCatalogue,
  type TransferContext, type TransferRows, type TransferTable } from './mysqlDataTransfer';
import { mysqlPostgresCreationTypes, prepareMysqlPostgresCreate, type MysqlPostgresCreation } from './mysqlPostgresTransferCreate';
import { prepareMysqlPostgresKey, prepareMysqlPostgresSyncDelete, stageMysqlPostgresKeyed, type MysqlPostgresKeyEvidence,
  type MysqlPostgresKeyPlan } from './mysqlPostgresTransferKeyed';
import { MysqlDataTransferStaging } from './mysqlDataTransferStaging';
import type { PostgresConnection } from './postgres/connection';
import { readPostgresScalarTransferEnums } from './postgres/tableTransferEnums';
import { assertPostgresTransferDeleteActions, beginPostgresTransferTransaction, deletePostgresTransferRows, preparePostgresTransferReplacement,
  readPostgresTransferRelation } from './postgres/tableTransfer';
import { orderPostgresTransferTables, readPostgresTransferOrder } from './postgres/tableTransferOrder';
import { readLockedPostgresTransferRelation } from './postgresMysqlTransferRows';
import { qualified } from './sql';
import { structureTaskQuery } from './structureDefinition';

interface Ports {
  source<T>(endpoint: MysqlDataTransferEndpoint, taskId: string, run: (context: TransferContext) => Promise<T>, protectedFromCancel: () => boolean): Promise<T>;
  target<T>(profile: PostgresConnectionProfile, database: string, signal: AbortSignal | undefined,
    run: (connection: PostgresConnection) => Promise<T>): Promise<T>;
}
interface Evidence { source: string; target: string; rows: TransferRows; matched?: MysqlPostgresKeyEvidence; replacementStamp?: string; }
interface Plan {
  input: MysqlPostgresTransferPreviewInput; evidence: Evidence[]; order: number[];
  sync?: CrossSyncSelection;
  review?: DataSyncSqlReviewGroup[];
  key: Buffer; expires: number; revision: number; owner: string;
}
const sameEndpoint = (a: MysqlDataTransferEndpoint, b: MysqlDataTransferEndpoint) => a.connectionId === b.connectionId && a.database === b.database;
const noRows = () => ({ rows: 0, bytes: 0 });

interface TargetPlan {
  sql: string; stamp: string; members: string[]; defaults: string[];
  mapped: { column: { name: string; type: string }; oid: string; enumeration?: MysqlPostgresEnumTarget }[]; creation?: MysqlPostgresCreation; keyed?: MysqlPostgresKeyPlan;
  compared?: TargetPlan['mapped'];
  replacement?: Awaited<ReturnType<typeof preparePostgresTransferReplacement>>;
}


/** 核对 PostgreSQL 批次的持久表、分区树及外键状态，再把已选字段绑定到真实目录。 */
async function prepareTargets(context: TransferContext, connection: PostgresConnection, input: MysqlPostgresTransferPreviewInput, source: TransferTable[],
  writing: boolean, sync?: CrossSyncSelection) {
  const check = context.checkCancelled;
  if (!connection.serverIdentity || connection.database !== input.target.database) throw Error('无法核对实际 PostgreSQL 目标库');
  const hasKeys = input.tables.some(entry => crossTransferUsesKey(entry.mode));
  await beginPostgresTransferTransaction(connection, writing ? 'BEGIN ISOLATION LEVEL READ COMMITTED' :
    hasKeys ? 'BEGIN ISOLATION LEVEL REPEATABLE READ' : 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY', check);
  const role = await connection.query('SHOW session_replication_role', undefined, { rows: 1, bytes: 256 });
  if (role.rows[0]?.c0 !== 'origin') throw Error('目标 PostgreSQL 会话未启用正常的外键检查');
  const targets: TargetPlan[] = [];
  const reserved = new Set<string>();
  let ddlBytes = 0, deleted = 0;
  for (const [index, entry] of input.tables.entries()) {
    check();
    if (crossTransferCreatesTable(entry.mode)) {
      const creation = await prepareMysqlPostgresCreate(context, connection, input, entry, source[index]);
      ddlBytes += Buffer.byteLength(JSON.stringify([creation.enumPlans, creation.statements, creation.foreign, creation.notes]));
      if (ddlBytes > limits.definitionBytes) throw Error('目标建表计划超过数据传输上限');
      for (const name of creation.reserved) {
        if (reserved.has(name)) throw Error('目标表、索引或自增序列存在批内重名：' + name);
        reserved.add(name);
      }
      targets.push({ sql: creation.sql, members: [], mapped: creation.mapped, defaults: [], creation,
        stamp: JSON.stringify([connection.serverIdentity, connection.version, creation.schemaOid, creation.enumPlans,
          creation.statements, creation.foreign, creation.notes]) });
      continue;
    }
    const keyMode = crossTransferUsesKey(entry.mode) ? entry.mode : undefined, referenceOnly = entry.mode === 'reference';
    // 核对同步使用目标整表投影作为提交前证据，新增时也须锁住并发修改。
    const selection = sync?.tables[index];
    const deleteOnly = !!selection && !selection.rows.length;
    const exclusive = selection || entry.mode === 'replace' || keyMode === 'merge' || keyMode === 'update-existing';
    const relation = await readPostgresTransferRelation(connection, entry.target, referenceOnly ? undefined : {
      insert: keyMode !== 'update-existing' && (!selection || !!selection.inserted),
      update: keyMode === 'merge' || keyMode === 'update-existing', delete: entry.mode === 'replace' || !!selection?.deletions.length,
    }, writing ? referenceOnly ? 'ACCESS SHARE' : exclusive ? 'SHARE ROW EXCLUSIVE' : 'ROW EXCLUSIVE' : undefined);
    const members = relation.partitions?.members ?? [relation.oid];
    if (selection?.deletions.length) await assertPostgresTransferDeleteActions(connection, members);
    if (!referenceOnly) {
      const state = await connection.query(`SELECT NOT EXISTS (
        SELECT FROM pg_catalog.pg_trigger t JOIN pg_catalog.pg_constraint f ON f.oid=t.tgconstraint
        WHERE t.tgrelid=ANY($1::oid[]) AND f.contype='f' AND t.tgenabled NOT IN ('O','A')
      )`, [members], { rows: 1, bytes: 256 });
      if (state.rows[0]?.c0 !== 't') throw Error('目标表「' + entry.target + '」存在未启用的外键检查');
    }
    if (relation.columns.length > limits.columns) throw Error('目标字段目录超过数据传输上限');
    const enums = await readPostgresScalarTransferEnums(connection, relation.oid);
    const available = new Map(relation.columns.map((column, i) => [column.name, {
      column, oid: relation.typeOids[i], enumeration: enums.get(column.name)?.type,
    }]));
    const compared = selection?.comparison?.fields.map(({ target }) => {
      const field = available.get(target);
      if (!field) throw Error('目标核对字段「' + target + '」已不存在');
      return field;
    });
    const mapped = entry.fields.map(({ target }) => {
      const field = available.get(target);
      if (!field || !referenceOnly && field.column.generated && !field.column.identityAlways) throw Error('目标字段「' + target + '」不存在或由服务器生成');
      available.delete(target);
      return field;
    });
    const omitted = [...available.values()].map(({ column }) => column);
    const required = omitted.find(column => !column.nullable && !column.defaultValue && !column.generated);
    if (required && !keyMode && !referenceOnly) throw Error('目标字段「' + entry.target + '.' + required.name + '」没有默认值，必须映射');
    const enumKeys = mapped.flatMap((field, slot) => field.enumeration?.usable &&
      source[index].columns.some(column => column.name === entry.fields[slot].source && column.typeName === 'ENUM') ? [field.oid] : []);
    const keyed = keyMode ? await prepareMysqlPostgresKey(connection, relation, mapped.map(field => field.column), keyMode, entry.key, required?.name,
      selection?.keys, deleteOnly, enumKeys) : undefined;
    if (selection && keyed) {
      const changed = crossSyncUpdateIndexes(selection);
      if ([...changed].some(index => !keyed.updates.includes(mapped[index].column.name)))
        throw Error('目标表「' + entry.target + '」的差异含受保护的身份或键字段');
      keyed.updates = mapped.flatMap(({ column }, index) => changed.has(index) ? [column.name] : []);
    }
    const replacement = entry.replacement ? await preparePostgresTransferReplacement(connection, relation, entry.replacement) : undefined;
    deleted += replacement?.deleted ?? 0;
    if (deleted > limits.rows) throw Error('同一批次最多替换 100,000 条目标记录');
    targets.push({ sql: relation.sql, stamp: JSON.stringify([connection.serverIdentity, connection.version, relation.stamp, keyed?.id, [...enums]]),
      members, mapped, compared, keyed, replacement, defaults: referenceOnly ? [] : omitted.filter(column => column !== required).map(column => column.name) });
  }
  const referenced = new Set(targets.flatMap(target => target.creation?.parents ?? []));
  const unused = input.tables.find(entry => entry.mode === 'reference' && !entry.referenceWhenUsed && !referenced.has(entry.target));
  if (unused) throw Error('父表「' + unused.target + '」没有可迁移的外键引用，请核对新建子表和键列映射');
  const members = targets.flatMap(target => target.members);
  if (members.length !== new Set(members).size) throw Error('批内目标表或分区范围重叠');
  const current = await readPostgresTransferOrder(connection, targets.map((target, index) =>
    input.tables[index].mode === 'reference' ? [] : target.members), check);
  const creations = targets.flatMap(target => target.creation ? [target.creation] : []);
  const enumSql = mysqlPostgresCreationTypes(creations);
  if (!creations.length) return { targets, order: current.order, enumSql };
  const positions = new Map(input.tables.map((entry, index) => [entry.target, index]));
  const dependencies = targets.flatMap((target, child) => (target.creation?.parents ?? []).map(parent => ({ child, parent: positions.get(parent)! })));
  const pending = orderPostgresTransferTables(targets.length, dependencies).order.filter(index => !!targets[index].creation);
  return { targets, order: [...current.order.filter(index => !targets[index].creation), ...pending], enumSql };
}

/** 先固定全批来源目录，后续类型推导及记录读取共用这一只读快照。 */
async function readDefinitions(context: TransferContext, input: MysqlPostgresTransferPreviewInput, sync?: CrossSyncSelection) {
  await beginMysqlTransferSource(context);
  return withMysqlTransferEnumCatalogue(context, async probe => {
    let definitionsBytes = 0;
    const tables: TransferTable[] = [];
    for (const [index, entry] of input.tables.entries()) {
      const tableSql = qualified(input.source.database, entry.source);
      await structureTaskQuery(context, 'SELECT 1 FROM ' + tableSql + ' LIMIT 0');
      const table = await readTransferTable(context, input.source, entry.source, {
        lockedForeignKeys: true, creationSource: crossTransferCreatesTable(entry.mode),
        nativeEnumFields: (sync?.tables[index].comparison?.fields ?? entry.fields).map(field => field.source), probeEnums: probe,
      });
      if (!table.serverIdentity) throw Error('无法核对来源表「' + entry.source + '」所在的实例');
      definitionsBytes += Buffer.byteLength(JSON.stringify([table.items, table.options, table.creationSource,
        table.columns.flatMap(column => column.enumLabels ? [column.enumLabels] : [])]));
      if (definitionsBytes > limits.definitionBytes) throw Error('来源表定义超过批量传输上限');
      tables.push(table);
    }
    return tables;
  });
}

/** 从同一个 MySQL／MariaDB 只读快照取全批，摘要使用服务器读取的原生值。 */
async function readSource(context: TransferContext, connection: PostgresConnection, input: MysqlPostgresTransferPreviewInput, tables: TransferTable[],
  targets: TargetPlan[], key: Buffer, plan?: Plan, staging?: MysqlDataTransferStaging, sync?: CrossSyncSelection) {
  const budget = { rows: limits.rows as number, bytes: limits.bytes as number };
  let encodedBytes = 0;
  const result = [];
  for (const [index, entry] of input.tables.entries()) {
    const table = tables[index];
    const columns = new Map(table.columns.map(column => [column.name, column]));
    const sourceColumn = (name: string) => {
      const column = columns.get(name);
      if (!column) throw Error('来源字段「' + name + '」已不存在');
      return mysqlPostgresSourceColumn(column);
    };
    const selected = entry.fields.map(field => sourceColumn(field.source));
    const stamp = JSON.stringify([table.serverIdentity, table.definitionKey, table.version, table.mode, table.foreignKeys, table.checks, table.creationSource]);
    const target = targets[index];
    const selection = sync?.tables[index];
    const sourceStamp = selection && mysqlCompareTableStamp(table);
    if (selection && sourceStamp !== selection.sourceStamp)
      throw Error('来源字段目录已变化，无法继续使用核对快照');
    const previous = plan?.evidence[index];
    if (previous && (previous.source !== stamp || previous.target !== target.stamp)) throw Error('来源表或目标表定义已变化，请重新预览');
    if (previous && previous.replacementStamp !== target.replacement?.stamp)
      throw Error('目标表「' + entry.target + '」的待替换记录已变化，请重新预览');
    const fields = entry.mode === 'reference' ? [] : selected.map((column, i) =>
      mysqlPostgresColumn(column, target.mapped[i].column, target.mapped[i].oid, target.mapped[i].enumeration));
    const compared = target.compared;
    const compareFields = compared && selection?.comparison?.fields.map((field, index) => {
      const { column, oid, enumeration } = compared[index];
      return mysqlPostgresColumn(sourceColumn(field.source), column, oid, enumeration);
    });
    const sourceTable = { name: table.name, dialect: table.dialect, columns: selected };
    const readsRows = crossTransferReadsRows(entry.mode);
    if (readsRows) assertTransferJsonVersion(table.version, [sourceTable]);
    const where = entry.filter && crossEngineMysqlWhere(table, entry.filter);
    const jsonColumns = fields.flatMap((field, index) => field.jsonInput ? [{ index, type: field.jsonInput }] : []);
    const jsonBatches = { json: { documents: [] as string[], bytes: 0 }, jsonb: { documents: [] as string[], bytes: 0 } };
    // 预览期间让目标 PostgreSQL 解析其原生类型。分开验证 json 文本和 jsonb，保留文本允许的重复成员及数值写法。
    const verifyJson = async (type: keyof typeof jsonBatches) => {
      const batch = jsonBatches[type], { documents } = batch;
      if (!documents.length) return;
      context.checkCancelled();
      const reply = await connection.query(
        'SELECT pg_catalog.count(input.value::pg_catalog.' + type + ') FROM pg_catalog.json_array_elements_text($1::pg_catalog.json) AS input(value)',
        [JSON.stringify(documents)], { rows: 1, bytes: 256 }).catch(() => {
        context.checkCancelled();
        throw Error('目标 PostgreSQL 无法保存所选 ' + type + ' 文档');
      });
      if (reply.truncated || reply.rows[0]?.c0 !== String(documents.length)) throw Error('未确认全部目标 ' + type + ' 文档');
      documents.length = 0;
      batch.bytes = 0;
    };
    const observe = async (value: Parameters<typeof mysqlPostgresCopyLine>[1]) => {
      const bytes = Buffer.byteLength(mysqlPostgresCopyLine(fields, value));
      encodedBytes += bytes;
      if (bytes > limits.rowBytes || encodedBytes > limits.bytes) throw Error('转换后的来源记录超过数据传输字节上限');
      for (const { index, type } of jsonColumns) {
        const raw = value[index];
        if (raw === null) continue;
        const batch = jsonBatches[type];
        if (batch.documents.length >= 64 || batch.bytes + raw.length > 512 * 1024) await verifyJson(type);
        batch.documents.push(Buffer.from(raw, 'hex').toString('utf8'));
        batch.bytes += raw.length;
      }
    };
    if (selection?.deletions.length) {
      const indexes = selection.keys.map(name => entry.fields.findIndex(field => field.target === name));
      const keyFields = indexes.map(slot => fields[slot]), keyProjection = { ...sourceTable, columns: indexes.map(slot => selected[slot]) };
      const selectedWhere = mysqlPostgresSourceKeyWhere(keyProjection.columns, keyFields,
        selection.deletions.map(row => indexes.map(slot => row[slot])));
      await assertCrossSyncSourceAbsence(selection, sourceStamp!, key, indexes, budget, (remaining, digest, accept) =>
        readTransferRows(context, input.source, keyProjection, remaining, digest, {
          where: selectedWhere, accept: raw => accept(mysqlPostgresCompareValues(keyFields, raw)),
        }));
    }
    if (selection && jsonColumns.length) for (const row of selection.rows) await observe(row);
    const rows = selection ? await stageCrossSyncRows(staging!, selection, context.checkCancelled) :
      !readsRows ? { records: 0, bytes: 0, digest: '0' } :
      staging ? await staging.stage(context, input.source, sourceTable, budget, where, observe) :
      await readTransferRows(context, input.source, sourceTable, budget, key, { where, accept: observe });
    await verifyJson('json');
    await verifyJson('jsonb');
    if (previous && JSON.stringify(previous.rows) !== JSON.stringify(rows)) throw Error('来源表「' + entry.source + '」的记录已变化，请重新预览');
    budget.rows -= rows.records;
    budget.bytes -= rows.bytes;
    const evidence: Evidence = { source: stamp, target: target.stamp, rows, replacementStamp: target.replacement?.stamp };
    result.push({ evidence, fields, compareFields, sourceTable });
  }
  await structureTaskQuery(context, 'ROLLBACK');
  return result;
}

/** 先核对全批已暂存记录及匹配范围，再允许建表或写入任何持久目标。 */
async function prepareWrites(connection: PostgresConnection, input: MysqlPostgresTransferPreviewInput, targets: TargetPlan[],
  observed: Awaited<ReturnType<typeof readSource>>, staging: MysqlDataTransferStaging, check: () => void, plan?: Plan,
  sync?: CrossSyncSelection) {
  const commands: ((() => Promise<void>) | undefined)[] = [];
  const deletes: ((() => Promise<void>) | undefined)[] = [];
  const verifyScopes: ((() => Promise<void>) | undefined)[] = [];
  const review = sync && !plan ? input.tables.map(({ target }): CrossSyncReviewTable => ({ table: target, deletes: [], writes: [] })) : undefined;
  let slot = 0;
  for (const [index, entry] of observed.entries()) {
    if (!crossTransferReadsRows(input.tables[index].mode)) continue;
    const position = slot++;
    const { keyed, replacement, sql } = targets[index], rows = entry.evidence.rows;
    if (!keyed && !plan) continue;
    const batches = staging.read(position, entry.sourceTable, rows, check);
    if (keyed) {
      const selection = sync?.tables[index];
      if (selection) {
        const relation = await readLockedPostgresTransferRelation(connection, input.tables[index].target);
        const readScope = openPostgresCompareTarget(connection, relation, entry.fields, check, selection.targetFilter);
        const enums = await readPostgresScalarTransferEnums(connection, relation.oid);
        const compareScope = entry.compareFields ? openPostgresCompareTarget(connection, relation, entry.compareFields, check, selection.targetFilter) : readScope;
        await assertCrossSyncTarget(selection, postgresCompareStamp(connection, relation, enums), sync.targetKey, compareScope);
        if (plan && selection.targetFilter) verifyScopes[index] = () => verifyFilteredCrossSyncResult(selection, sync.targetKey, readScope,
          row => mysqlPostgresCompareValues(entry.fields, row));
        if (selection.deletions.length) {
          const deletion = await prepareMysqlPostgresSyncDelete(connection, keyed, entry.fields, selection.deletions, check);
          deletes[index] = deletion.write;
          review?.[index].deletes.push(deletion.statement);
        }
        if (!rows.records) continue;
      }
      const command = await stageMysqlPostgresKeyed(connection, index, sql, keyed, entry.fields, batches, rows.records, check,
        selection && { updates: selection.updates, reviewRows: review ? selection.rows : undefined });
      if (review) {
        review[index].preparation = command.preparation;
        review[index].writes.push(...command.review);
      }
      if (selection) assertCrossSyncCounts(selection, command.evidence.counts);
      entry.evidence.matched = command.evidence;
      if (plan && JSON.stringify(command.evidence) !== JSON.stringify(plan.evidence[index].matched))
        throw Error('目标表「' + input.tables[index].target + '」的匹配记录已变化，请重新预览');
      commands[index] = command.write;
    } else {
      commands[index] = await stageMysqlPostgresRows(connection, index, sql, entry.fields, batches, rows.records, check, replacement?.condition);
    }
  }
  return { commands, deletes, verifyScopes, review };
}

export class MysqlPostgresTransferTasks {
  private readonly previews = new Map<string, Plan>();
  private running = false;

  constructor(private readonly ports: Ports, private readonly now = Date.now) {}

  release(id: string, owner: string) {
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

  async preview(raw: unknown, profile: PostgresConnectionProfile, revision: number, owner: string, sync?: CrossSyncSelection): Promise<PostgresMysqlTransferPreview> {
    const input = mysqlPostgresTransferPreviewSchema.parse(raw);
    for (const [id, plan] of this.previews) if (plan.expires <= this.now()) this.release(id, plan.owner);
    if (!owner || this.running || this.previews.size >= 8) throw Error('跨引擎数据传输正在运行或预览已达上限');
    const key = randomBytes(32);
    this.running = true;
    try {
      const { targets, order, observed, review } = await this.ports.source(input.source, input.taskId, context =>
        this.ports.target(profile, input.target.database, context.managed.signal, async connection => {
          const source = await readDefinitions(context, input, sync);
          const { targets, order } = await prepareTargets(context, connection, input, source, false, sync);
          const staging = targets.some(target => target.keyed) ? new MysqlDataTransferStaging(key) : undefined;
          try {
            const observed = await readSource(context, connection, input, source, targets, key, undefined, staging, sync);
            const prepared = staging && await prepareWrites(connection, input, targets, observed, staging, context.checkCancelled, undefined, sync);
            await connection.query('ROLLBACK', undefined, noRows());
            return { targets, order, observed, review: prepared?.review };
          } finally { await staging?.dispose(); }
        }), () => false);
      const previewId = randomUUID(), expires = this.now() + limits.ttlMs;
      const evidence = observed.map(entry => entry.evidence);
      const tables = order.map(index => {
        const { creation, keyed, replacement } = targets[index], pair = input.tables[index], matched = evidence[index].matched;
        const deleted = crossSyncDeleteCount(sync, index);
        return { source: pair.source, target: pair.target, records: evidence[index].rows.records,
          defaultFields: (sync || matched) && !matched?.counts.inserted ? [] : targets[index].defaults,
          ...(pair.mode === 'reference' ? { referenceOnly: true as const } : {}),
          ...(keyed && matched ? { matching: { key: keyed.name, counts: matched.counts,
            ...(sync && matched.counts.matchedUpdates ? { updateFields: keyed.updates } : {}) } } : {}),
          ...(replacement ? { replacement: { deleted: replacement.deleted } } : {}), ...(deleted ? { deleted } : {}),
          ...(creation ? { creation: { statements: [...mysqlPostgresCreationTypes([creation]), ...creation.statements, ...creation.foreign], notes: creation.notes,
            structureOnly: pair.mode === 'create-structure' } } : {}) };
      });
      this.previews.set(previewId, { input, evidence, order, sync, review: review && crossSyncReviewGroups(review, order), key, expires, revision, owner });
      return { previewId, expiresAt: new Date(expires).toISOString(), tables, records: tables.reduce((sum, table) => sum + table.records, 0),
        ...(tables.some(table => table.replacement || table.deleted) ? { confirmation: input.target.database } : {}) };
    } catch (error) {
      key.fill(0);
      throw error;
    } finally { this.running = false; }
  }

  async apply(raw: unknown, profile: PostgresConnectionProfile, revision: number, owner: string, syncReceiptBound = false): Promise<PostgresMysqlTransferResult> {
    const input = mysqlPostgresTransferApplySchema.parse(raw);
    const plan = this.previews.get(input.previewId);
    if (this.running) throw Error('跨引擎数据传输正在运行');
    if (!plan || plan.owner !== owner || plan.expires <= this.now() || plan.revision !== revision ||
      !sameEndpoint(input.source, plan.input.source) || !sameEndpoint(input.target, plan.input.target)) throw Error('数据传输预览已失效，请重新预览');
    if (!!plan.sync !== syncReceiptBound) throw Error('跨库同步回执与预览未绑定，请重新预览');
    if (plan.input.tables.some(table => table.mode === 'replace') && input.confirmation !== plan.input.target.database)
      throw Error('请准确输入预览中的目标数据库名称以确认替换');
    if (crossSyncDeleteCount(plan.sync) && input.confirmation !== plan.input.target.database)
      throw Error('请准确输入预览中的目标数据库名称以确认删除所选记录');
    this.previews.delete(input.previewId);
    this.running = true;
    const staging = new MysqlDataTransferStaging(plan.key);
    plan.key.fill(0);
    let commitSubmitted = false, writeStarted = false, ddlStarted = false, disposed = false;
    let receipt: PostgresMysqlTransferResult | undefined;
    const finish = (result: PostgresMysqlTransferResult) => { receipt = result; return result; };
    try {
      return await this.ports.source(input.source, input.taskId, context =>
        this.ports.target(profile, input.target.database, context.managed.signal, async connection => {
          let stage = '准备目标事务';
          try {
            const source = await readDefinitions(context, plan.input, plan.sync);
            const { targets, order, enumSql } = await prepareTargets(context, connection, plan.input, source, true, plan.sync);
            if (order.some((index, position) => index !== plan.order[position])) throw Error('目标外键顺序已变化，请重新预览');
            const observed = await readSource(context, connection, plan.input, source, targets, staging.digestKey, plan, staging, plan.sync);
            const { commands, deletes, verifyScopes } = await prepareWrites(connection, plan.input, targets, observed, staging, context.checkCancelled, plan, plan.sync);
            await staging.dispose();
            disposed = true;
            // 先建全批表及索引，再绑定外键；新表校验、记录回读和最终提交位于同一事务。
            const creations = targets.flatMap(target => target.creation ? [target.creation] : []);
            for (const statement of enumSql) {
              stage = '创建目标 PostgreSQL 枚举类型失败';
              context.checkCancelled();
              writeStarted = ddlStarted = true;
              await connection.query(statement, undefined, noRows());
            }
            for (const creation of creations) {
              stage = '创建目标表 ' + creation.sql + ' 失败';
              for (const statement of creation.statements) {
                context.checkCancelled();
                writeStarted = ddlStarted = true;
                await connection.query(statement, undefined, noRows());
              }
            }
            for (const creation of creations) {
              stage = '核对新表 ' + creation.sql + ' 的结构或外键失败';
              for (const statement of creation.foreign) {
                context.checkCancelled();
                await connection.query(statement, undefined, noRows());
              }
              await creation.verify();
            }
            // 跨表循环依赖沿用 PostgreSQL 可延迟约束；提交前强制立即核对。
            await connection.query('SET CONSTRAINTS ALL DEFERRED', undefined, noRows());
            // 普通外键删除按子表先行，再反向按原父表顺序写入。
            for (const index of [...order].reverse()) {
              const replacement = targets[index].replacement, remove = deletes[index];
              if (remove) {
                stage = '删除目标表「' + plan.input.tables[index].target + '」的所选记录失败';
                writeStarted = true;
                await remove();
              }
              if (!replacement?.deleted) continue;
              stage = '删除目标表「' + plan.input.tables[index].target + '」的替换范围失败';
              context.checkCancelled();
              writeStarted = true;
              await deletePostgresTransferRows(connection, replacement, context.checkCancelled);
            }
            for (const index of order) {
              const write = commands[index];
              if (!write || !observed[index].evidence.rows.records) continue;
              stage = '写入及回读目标表「' + plan.input.tables[index].target + '」失败';
              writeStarted = true;
              await write();
            }
            stage = '核对目标约束失败';
            await connection.query('SET CONSTRAINTS ALL IMMEDIATE', undefined, noRows());
            for (const index of order) {
              const verify = verifyScopes[index];
              if (!verify) continue;
              stage = '核对目标表「' + plan.input.tables[index].target + '」的筛选范围失败';
              await verify();
            }
            context.checkCancelled();
            commitSubmitted = true;
            const reply = await connection.query('COMMIT', undefined, noRows());
            const state = connection.state();
            if (state.transactionKnown && !state.transactionOpen && reply.postgresCommand === 'COMMIT')
              return finish({ status: 'committed', tables: order.map(index => {
                const { rows, matched } = observed[index].evidence;
                const { replacement, creation } = targets[index];
                const deleted = replacement?.deleted ?? crossSyncDeleteCount(plan.sync, index);
                const pair = plan.input.tables[index];
                return { source: pair.source, target: pair.target, dataIncluded: crossTransferReadsRows(pair.mode),
                  records: matched ? matched.counts.inserted + matched.counts.matchedUpdates : rows.records,
                  ...(replacement || deleted ? { deleted } : {}),
                  ...(matched ? { counts: matched.counts } : {}), ...(creation ? { created: true } : {}) };
              }) });
            if (state.transactionKnown && !state.transactionOpen && reply.postgresCommand === 'ROLLBACK')
              return finish({ status: 'rolledBack', message: '目标事务已回滚' });
            return finish({ status: 'unknown', message: '目标提交结果未知，请核对目标记录后再操作' });
          } catch (error) {
            if (commitSubmitted) return finish({ status: 'unknown', message: '目标提交结果未知，请核对目标记录后再操作' });
            try {
              const rolledBack = await connection.query('ROLLBACK', undefined, noRows());
              if (rolledBack.postgresCommand !== 'ROLLBACK') throw Error('未确认回滚');
            } catch { if (writeStarted) return finish({ status: 'unknown', message: '目标事务回滚未获确认，请核对目标记录后再操作' }); }
            if (!writeStarted) throw error;
            const sqlState = (error as { postgresSqlState?: string })?.postgresSqlState;
            const reason = error instanceof MysqlPostgresTargetScopeError ? error.message :
              stage + (sqlState && /^[A-Z0-9]{5}$/.test(sqlState) ? '（' + sqlState + '）' : '');
            return finish({ status: 'rolledBack', message: reason +
              '，本批记录均已回滚' + (ddlStarted ? '，本次建表也已回滚' : '') });
          }
        }), () => commitSubmitted);
    } catch (error) {
      if (receipt) return { ...receipt, message: (receipt.message ?? '目标服务器已确认提交') + '，任务连接关闭尚需核对' };
      if (commitSubmitted) return { status: 'unknown', message: '目标提交结果未知，请核对目标记录后再操作' };
      throw error;
    } finally {
      try { if (!disposed) await staging.dispose(); }
      finally { this.running = false; }
    }
  }
}
