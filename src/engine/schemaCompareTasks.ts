import { createHash, randomUUID } from 'node:crypto';
import type { TaskEvent } from '../shared/contracts';
import type { StructureSyncProgress } from '../shared/structureSyncReceipt';
import { schemaCompareApplySchema, schemaCompareBatchApplySchema, schemaCompareBatchPlanSchema, schemaCompareInputSchema, schemaCompareLimits, schemaComparePreviewSchema, type SchemaCompareBatchApplyResult, type SchemaCompareBatchPlan, type SchemaCompareBatchPlanInput, type SchemaCompareInput, type SchemaComparePreview, type SchemaCompareResult, type SchemaCompareTarget } from '../shared/schemaCompare';
import { compareSchemaSnapshots } from './schemaCompareProjection';
import { readSchemaCompareForeignKeys, readSchemaComparisonTarget, type SchemaComparisonSnapshot, type SchemaEncodingSource } from './schemaCompare';
import { buildSchemaComparePreview } from './schemaComparePreview';
import { previewSchemaColumnRenames, schemaCanRenameColumns, schemaRenameFacts, schemaRenameRequiresForeignKeyCheck } from './schemaCompareColumnRenames';
import { applySchemaSynchronization, checkSchemaSynchronizationTarget, schemaSynchronizationSql } from './schemaCompareApply';
import { assertStructureDefinitionUnchanged, structureDocumentOf, structureTaskQuery, type StructureTaskContext } from './structureDefinition';
import { orderSchemaCompareBatch, projectSchemaParentRename } from './schemaCompareBatchOrder';
import { addsSchemaForeignKey, schemaForeignKeyRelationKey, schemaForeignKeyTableNameKey } from './schemaCompareForeignKeys';
import { schemaCollationChoices, schemaTableOptionsSignature } from './schemaCompareTableOptions';
import { schemaColumnCollationChoices } from './schemaCompareColumnCollation';
import { schemaCompareExportSqlSchema, type SchemaCompareApplyResult, type SchemaCompareScript } from '../shared/schemaCompare';
import { mysqlStructureScript } from './schemaCompareScript';
import { usesPortableSchemaDefinitions } from './schemaComparePortable';
import { isSchemaRowFormat } from './schemaCompareRowFormat';
import { applySchemaTriggerChanges, executeSchemaTriggerChanges, planSchemaTriggerChanges, prepareSchemaTriggerChanges, readSchemaTriggerSource,
  schemaTriggerLockTargets, withSchemaTriggerLocks, type SchemaTriggerPlan } from './schemaCompareTriggerSync';

interface Host {
  read(target: SchemaCompareTarget, taskId: string, foreignKeyCandidates?: readonly string[], encodingSource?: SchemaEncodingSource): Promise<SchemaComparisonSnapshot>;
  cancel(taskId: string): Promise<void>;
  readTriggers?<T>(target: SchemaCompareTarget, taskId: string, action: (context: StructureTaskContext) => Promise<T>): Promise<T>;
  write?<T>(target: SchemaCompareTarget, taskId: string, action: (context: StructureTaskContext) => Promise<T>, submitted: () => boolean): Promise<T>;
  writeBatch?(targets: SchemaCompareTarget[], taskId: string, action: (context: StructureTaskContext) => Promise<void>, submitted: () => boolean): Promise<void>;
}
interface Work { input: SchemaCompareInput; childId?: string; cancelled: boolean; cancellation?: Promise<void>; done: Promise<void>; }
interface Snapshot {
  source: SchemaComparisonSnapshot; target: SchemaComparisonSnapshot; report: SchemaCompareResult; revision: number; bytes: number;
  owner?: string; plan?: { id: string; preview: SchemaComparePreview; sql: string; triggers?: SchemaTriggerPlan };
}

/** 批量重读沿用结构选项的签名规则，写入记录引起的自增计数变化不影响差异勾选。 */
function schemaCompareStampInput(snapshot: SchemaComparisonSnapshot) {
  const { source, ...metadata } = snapshot;
  const { tail } = structureDocumentOf(snapshot);
  return { ...metadata, definition: source.slice(0, tail.range.start), options: schemaTableOptionsSignature(tail.raw, snapshot.context).signature };
}

/** 一个公共任务串行读取两侧，独立短会话逐侧释放；取消必须等待真实终态。 */
export class SchemaCompareTasks {
  private readonly active = new Map<string, Work>();
  private readonly snapshots = new Map<string, Snapshot>();
  private batchBytes = 0;
  constructor(private readonly host: Host, private readonly emit: (event: TaskEvent) => void, private readonly now = Date.now) {}
  /** 公共编号在全部私有读取及关闭完成之前始终保持占用。 */
  has(taskId: string): boolean { return this.active.has(taskId); }
  /** 逐侧读取并保存有界快照，任意失败都不交付半成品报告。 */
  async compare(input: SchemaCompareInput, revision: number, owner?: string): Promise<SchemaCompareResult> {
    input = schemaCompareInputSchema.parse(input);
    if (this.active.has(input.taskId) || this.active.size >= schemaCompareLimits.active) throw new Error('结构比较任务繁忙或编号重复');
    this.prune();
    if (this.snapshots.size >= schemaCompareLimits.snapshots) throw new Error('结构比较快照已达上限，请关闭旧比较后重试');
    let finish!: () => void;
    const work: Work = { input, cancelled: false, done: new Promise<void>(resolve => { finish = resolve; }) };
    this.active.set(input.taskId, work);
    const check = () => { if (work.cancelled) throw new Error('结构比较已取消'); };
    const read = async (target: SchemaCompareTarget, foreignKeyCandidates?: readonly string[], encodingSource?: SchemaEncodingSource) => {
      check(); work.childId = randomUUID();
      try { const result = await this.host.read(target, work.childId, foreignKeyCandidates, encodingSource); check(); return result; }
      finally { work.childId = undefined; }
    };
    try {
      this.emit({ taskId: input.taskId, status: 'running', progress: 0, message: '只读比较结构：读取源表' });
      const sourceRead = await read(input.source);
      const source = input.parentPairs ? { ...sourceRead, parentPairs: input.parentPairs } : sourceRead;
      this.emit({ taskId: input.taskId, status: 'running', progress: 50, message: '只读比较结构：读取目标表' });
      const foreignKeyCandidates = readSchemaCompareForeignKeys(source)
        .foreignKeys.flatMap(key => key.name && !key.opaqueReasons.length ? [key.name] : []);
      const target = await read(input.target, foreignKeyCandidates, source); check();
      if (source.parentPairs && (new Set(source.parentPairs.map(pair => schemaForeignKeyTableNameKey(source, pair.source))).size !== source.parentPairs.length ||
          new Set(source.parentPairs.map(pair => schemaForeignKeyTableNameKey(target, pair.target))).size !== source.parentPairs.length))
        throw Error('表配对在服务器名称规则下重复，请调整配对');
      const comparison = compareSchemaSnapshots(source, target);
      const canRenameColumns = schemaCanRenameColumns(target);
      const renameFacts = canRenameColumns ? schemaRenameFacts(source, target, comparison.rows) : undefined;
      const defaultCollationChoices = schemaCollationChoices(source.tableEncoding, target.defaultCollations, source.context.dialect !== target.context.dialect);
      const columnCollationChoices = schemaColumnCollationChoices(source, target, comparison);
      // 摘要绑定定义、目录和连接修订，保留引擎内的原始身份和执行期核对范围。
      const comparisonStamp = createHash('sha256')
        .update(JSON.stringify([schemaCompareStampInput(source), schemaCompareStampInput(target), revision])).digest('hex');
      const report: SchemaCompareResult = { ...comparison, snapshotId: randomUUID(), expiresAt: new Date(this.now() + schemaCompareLimits.snapshotMs).toISOString(),
        comparisonStamp,
        ...(canRenameColumns ? { canRenameColumns: true } : {}), ...(renameFacts ? { renameFacts } : {}),
        ...(defaultCollationChoices ? { defaultCollationChoices } : {}), ...(columnCollationChoices ? { columnCollationChoices } : {}) };
      const bytes = Buffer.byteLength(JSON.stringify({ source, target, report }));
      if (Buffer.byteLength(JSON.stringify(report)) > schemaCompareLimits.reportBytes || [...this.snapshots.values()].reduce((sum, item) => sum + item.bytes, this.batchBytes + bytes) > schemaCompareLimits.cacheBytes || this.snapshots.size >= schemaCompareLimits.snapshots) throw new Error('结构比较结果超过内存预算，请缩小表结构');
      this.snapshots.set(report.snapshotId, { source, target, report, revision, bytes, owner });
      this.emit({ taskId: input.taskId, status: 'completed', progress: 100, message: '只读结构比较完成，尚未同步' });
      return report;
    } catch (error) {
      let cancelFailed = false;
      try { await work.cancellation; } catch { cancelFailed = true; }
      this.emit({ taskId: input.taskId, status: work.cancelled && !cancelFailed ? 'cancelled' : 'failed', progress: 0, message: work.cancelled && !cancelFailed ? '结构比较已取消' : '结构比较失败，请在比较窗口核对' });
      throw error;
    } finally { this.active.delete(input.taskId); finish(); }
  }
  /** 预览只消费引擎保存的原定义，不接受渲染侧回传 SQL 或差异投影。 */
  preview(raw: unknown, revision: number, owner?: string) {
    const input = schemaComparePreviewSchema.parse(raw); this.prune();
    const snapshot = this.snapshots.get(input.snapshotId);
    if (!snapshot || snapshot.revision !== revision || snapshot.owner !== owner) throw new Error('比较快照已过期或连接配置已变化，请重新比较');
    snapshot.plan = undefined;
    if (input.selections.some(item => item.category === 'triggers')) {
      const preview: SchemaComparePreview = { direction: 'source-to-target', target: snapshot.target.target, expiresAt: snapshot.report.expiresAt,
        sql: '', statements: [], blocked: [], warnings: [], executable: false };
      try {
        if (input.selections.some(item => item.category !== 'triggers')) throw Error('触发器同步需单独生成预览。');
        const triggers = planSchemaTriggerChanges(snapshot.source, snapshot.target, snapshot.report, input.selections.map(item => item.name));
        preview.statements = triggers.steps.map(step => ({ category: 'triggers', name: step.name, triggerChange: step.action,
          sql: step.action === 'drop' ? step.dropSql : step.action === 'replace' && step.dropSql ? step.dropSql + ';\n' + step.install.sql : step.install.sql,
          destructive: step.action !== 'add' }));
        preview.sql = preview.statements.map(item => item.sql + ';').join('\n\n');
        if (triggers.steps.some(step => step.action !== 'drop')) preview.warnings.push('同步后的触发器由目标连接账号定义。后续写入将按目标触发器顺序执行。');
        if (triggers.steps.some(step => step.action === 'drop')) preview.warnings.push('移除触发器后，后续写入会跳过已移除的规则。');
        if (triggers.steps.some(step => step.action === 'replace' && step.dropSql))
          preview.warnings.push('MySQL 同名替换会分别提交删除和创建。创建失败后，仅在原连接与锁有效且名称确认空缺时尝试恢复旧定义。');
        if (!owner || !this.host.write || !this.host.readTriggers) return preview;
        const id = randomUUID();
        snapshot.plan = { id, preview, sql: preview.sql, triggers };
        return { ...preview, synchronization: { previewId: id, sql: preview.sql } };
      } catch (reason) {
        return { ...preview, blocked: input.selections.map(item => ({ ...item, reasons: [reason instanceof Error ? reason.message : '无法核对触发器补建计划。'] })) };
      }
    }
    const preview = input.columnPairs ? previewSchemaColumnRenames(snapshot.source, snapshot.target, snapshot.report, input.columnPairs, input.renameAttributes) :
      buildSchemaComparePreview(snapshot.source, snapshot.target, snapshot.report, input.selections, input.targetDefaultCollation, input.targetColumnCollations);
    const sql = owner && this.host.write ? schemaSynchronizationSql(snapshot.target, snapshot.report, preview) : undefined;
    if (!sql) return preview;
    const id = randomUUID();
    snapshot.plan = { id, preview, sql };
    const requiresLiveForeignKeyCheck = schemaRenameRequiresForeignKeyCheck(snapshot.target, preview.statements);
    return { ...preview, synchronization: { previewId: id, sql, ...(requiresLiveForeignKeyCheck ? { requiresLiveForeignKeyCheck: true as const } : {}) } };
  }
  private resolvePreview(checked: { snapshotId: string; previewId: string }, revision: number, owner: string) {
    this.prune();
    const snapshot = this.snapshots.get(checked.snapshotId), plan = snapshot?.plan;
    if (!owner || !snapshot || !plan || plan.id !== checked.previewId || snapshot.owner !== owner ||
        snapshot.revision !== revision) throw Error('同步预览已失效，请重新比较');
    return { snapshot, plan };
  }

  /** 改名取自来源真实字段名。提交前重新读取，只接受仍是来源独有的字段。 */
  private async checkRenameSource(snapshot: Snapshot, preview: SchemaComparePreview) {
    const renames = preview.statements.flatMap(({ name, renameColumnFrom }) => renameColumnFrom ? [{ name, from: renameColumnFrom.toLowerCase() }] : []);
    if (!renames.length) return;
    const current = await this.host.read(snapshot.source.target, randomUUID());
    const document = structureDocumentOf(current);
    const names = new Set(document.columnsByName.keys());
    const normalized = new Set([...names].map(name => name.toLowerCase()));
    if (current.identity !== snapshot.source.identity || renames.some(({ name, from }) => !names.has(name) || normalized.has(from)))
      throw Error('来源字段配对已变化，请重新比较。未发送 ALTER');
    const restated = preview.statements.filter(statement => statement.renameChanges);
    if (!restated.length) return;
    const original = structureDocumentOf(snapshot.source);
    if (current.normalizedMode !== snapshot.source.normalizedMode || restated.some(({ name }) => {
      const previous = original.columnsByName.get(name), column = document.columnsByName.get(name);
      const encoding = (value: SchemaComparisonSnapshot) => value.encodings.find(item => item.name === name);
      return previous?.raw !== column?.raw || previous?.nullable !== column?.nullable ||
        JSON.stringify(encoding(snapshot.source)) !== JSON.stringify(encoding(current));
    })) throw Error('来源字段属性已变化，请重新比较。未发送 ALTER');
  }

  /** 每张表的发送与回读事实立即交给 Main，后续表失败或连接收尾不能抹掉已取得的结果。 */
  private synchronizationProgress(taskId: string, entries: readonly { snapshot: Snapshot; plan: NonNullable<Snapshot['plan']> }[]) {
    const { connectionId, database } = entries[0].snapshot.target.target;
    const tables: StructureSyncProgress['tables'] = entries.map(({ snapshot, plan }) => ({
      source: { ...snapshot.source.target }, table: snapshot.target.target.table, selected: plan.preview.statements.length,
      stage: 'not-sent', verified: 0, warnings: null,
    }));
    const notify = (finished = false) => {
      try { this.emit({ taskId, status: 'running', progress: 0, message: '正在核对结构同步回执',
        structureSyncProgress: { target: { connectionId, database }, tables: tables.map(table => ({ ...table })), finished },
      }); } catch { /* 通知失败不改变实际 DDL 回包。 */ }
    };
    notify();
    return {
      submitted(index: number) {
        if (tables[index].stage === 'submitted') return;
        tables[index].stage = 'submitted'; notify();
      },
      record(index: number, result: SchemaCompareApplyResult) {
        Object.assign(tables[index], { stage: result.status, verified: result.changed, warnings: result.warningCount });
        notify();
        return result;
      },
      finish() {
        for (const table of tables) if (table.stage === 'submitted') table.stage = 'unverified';
        notify(true);
      },
    };
  }

  /** 消费一次性预览，SQL 与目标均来自引擎；从发送起保留真实回执，禁止重复执行。 */
  async apply(input: unknown, revision: number, owner: string) {
    const checked = schemaCompareApplySchema.parse(input);
    if (!this.host.write) throw Error('同步预览已失效，请重新比较');
    const { snapshot, plan } = this.resolvePreview(checked, revision, owner);
    const target = snapshot.target.target;
    if (target.connectionId !== checked.target.connectionId || target.database !== checked.target.database ||
        target.table !== checked.target.table || checked.confirmation !== target.database + '.' + target.table)
      throw Error('确认的目标与同步预览不一致');
    this.snapshots.delete(checked.snapshotId);
    let submitted = false;
    const progress = this.synchronizationProgress(checked.taskId, [{ snapshot, plan }]);
    const sending = () => { submitted = true; progress.submitted(0); };
    try {
      if (plan.triggers) {
        const { triggers } = plan;
        if (!this.host.readTriggers) throw Error('无法重新核对来源触发器。');
        const crossFamily = snapshot.source.context.dialect !== snapshot.target.context.dialect;
        const proofs = await this.host.readTriggers(snapshot.source.target, checked.taskId,
          context => readSchemaTriggerSource(context, snapshot.source, triggers, crossFamily));
        const check = () => { if (Date.parse(snapshot.report.expiresAt) <= this.now()) throw Error('触发器同步预览已过期。'); };
        check();
        return await this.host.write(target, checked.taskId, async context => progress.record(0,
          await applySchemaTriggerChanges(context, snapshot.target, triggers, proofs, crossFamily, sending, check)), () => submitted);
      }
      await this.checkRenameSource(snapshot, plan.preview);
      return await this.host.write(target, checked.taskId, async context => progress.record(0, await applySchemaSynchronization(context, snapshot.source,
        snapshot.target, plan.preview, plan.sql, sending, () => {
          if (Date.parse(snapshot.report.expiresAt) <= this.now()) throw Error('同步预览已过期，未发送 ALTER');
        })), () => submitted);
    } catch (error) {
      if (submitted) throw Error('已发送结构同步，执行或资源收尾未确认。请重新比较实际结构，避免重复执行。');
      throw error;
    } finally { progress.finish(); }
  }
  /** 预览与执行共同核对同一组可信快照，并按相同规则计算父键依赖。 */
  private resolveBatch(checked: SchemaCompareBatchPlanInput, revision: number, owner: string) {
    this.prune();
    if (!owner || !this.host.writeBatch) throw Error('批量结构同步不可用');
    const entries = checked.plans.map(item => {
      const snapshot = this.snapshots.get(item.snapshotId), plan = snapshot?.plan;
      if (!snapshot || !plan || plan.id !== item.previewId || snapshot.owner !== owner || snapshot.revision !== revision ||
          snapshot.target.target.connectionId !== checked.target.connectionId || snapshot.target.target.database !== checked.target.database)
        throw Error('有同步预览已失效或不属于确认的目标库，请重新比较');
      return { snapshot, plan };
    });
    const targets = entries.map(({ snapshot }) => snapshot.target.target);
    if (new Set(targets.map(target => target.table.toLowerCase())).size !== targets.length) throw Error('批量结构同步含同名目标表');
    const first = entries[0].snapshot.target;
    if (entries.some(({ snapshot: { target } }) => target.originalMode !== first.originalMode || target.normalizedMode !== first.normalizedMode ||
        JSON.stringify(target.namespace) !== JSON.stringify(first.namespace))) throw Error('批量预览的目标实例或 SQL 模式不同，请重新比较');
    const newKeys = entries.flatMap(({ plan }) => plan.preview.statements.filter(addsSchemaForeignKey)
      .flatMap(item => [item.name.toLowerCase(), ...(item.foreignKeyReplacement ? [item.foreignKeyReplacement.temporaryName.toLowerCase()] : [])]));
    if (new Set(newKeys).size !== newKeys.length) throw Error('批量预览中的新增外键名称冲突，请调整后重试');
    const triggerEntries = entries.flatMap(({ snapshot, plan }, index) => plan.triggers ? [{ snapshot, triggers: plan.triggers, index }] : []);
    const triggerNames = triggerEntries.flatMap(({ triggers }) => triggers.steps.map(step => step.name.toLowerCase()));
    if (new Set(triggerNames).size !== triggerNames.length) throw Error('批量预览中的触发器名称冲突，请拆开同步后重新比较。');
    if (triggerEntries.length && !this.host.readTriggers) throw Error('无法重新核对批次的来源触发器。');
    const triggerLocks = new Map(triggerEntries.flatMap(({ snapshot, triggers }) => schemaTriggerLockTargets(snapshot.target.target, triggers))
      .map(target => [schemaForeignKeyRelationKey(first, target), target]));
    for (const { snapshot, plan } of entries) {
      if (!plan.triggers && triggerLocks.has(schemaForeignKeyRelationKey(first, snapshot.target.target)) &&
          plan.preview.statements.some(statement => !isSchemaRowFormat(statement) && (statement.category !== 'tableOptions' || statement.name !== 'COMMENT')))
        throw Error(`触发器依赖的目标表 ${JSON.stringify(snapshot.target.target.table)} 同批还有影响定义的变更，请先同步该表结构，再重新比较触发器。`);
    }
    const { order, dependencies, expectedTargets, lateParentReadbacks } = orderSchemaCompareBatch(entries.map(({ snapshot, plan }) =>
      ({ source: snapshot.source, target: snapshot.target, preview: plan.preview })));
    return { entries, targets, first, order, dependencies, triggerEntries, triggerLocks, expectedTargets, lateParentReadbacks };
  }

  planBatch(input: unknown, revision: number, owner: string): SchemaCompareBatchPlan {
    const checked = schemaCompareBatchPlanSchema.parse(input);
    const { order, dependencies } = this.resolveBatch(checked, revision, owner);
    return { plans: order.map(index => checked.plans[index]), dependencies };
  }

  /** 只读复用一次性计划，批量文件按当前已展示的父键依赖顺序保存。 */
  script(input: unknown, revision: number, owner: string): SchemaCompareScript {
    const checked = schemaCompareExportSqlSchema.parse(input);
    let entries;
    if ('plans' in checked) {
      const batch = this.resolveBatch(checked, revision, owner);
      if (batch.order.some((index, position) => index !== position)) throw Error('批量顺序与父键依赖不符，请重新生成批量预览');
      entries = batch.entries;
    } else entries = [this.resolvePreview(checked, revision, owner)];
    if (entries.some(({ plan }) => plan.triggers)) throw Error('触发器同步预览仅供审阅，请在比较窗口确认执行。');
    if (entries.some(({ snapshot, plan }) => schemaRenameRequiresForeignKeyCheck(snapshot.target, plan.preview.statements)))
      throw Error('字段改名并同步所选属性需在比较窗口执行，以便锁内复核外键依赖。');
    return {
      sql: mysqlStructureScript(entries[0].snapshot.target, entries.map(({ plan }) => plan.sql),
        entries.some(({ snapshot, plan }) => usesPortableSchemaDefinitions(snapshot.source, snapshot.target) ||
          plan.preview.statements.some(isSchemaRowFormat))),
      connectionIds: [...new Set(entries.flatMap(({ snapshot }) => [snapshot.source.target.connectionId, snapshot.target.target.connectionId]))],
      expires: Math.min(...entries.map(({ snapshot }) => Date.parse(snapshot.report.expiresAt))),
    };
  }

  /** 同库批量同步先同步消费所有令牌，再用占有全部目标的连接预检；逐表提交，未确认即停止。 */
  async applyBatch(input: unknown, revision: number, owner: string): Promise<SchemaCompareBatchApplyResult> {
    const checked = schemaCompareBatchApplySchema.parse(input);
    const write = this.host.writeBatch;
    if (!write) throw Error('批量结构同步不可用');
    if (this.batchBytes) throw Error('已有批量结构同步正在执行');
    const { entries, targets, first, order, triggerEntries, triggerLocks, expectedTargets, lateParentReadbacks } = this.resolveBatch(checked, revision, owner);
    if (order.some((index, position) => index !== position)) throw Error('批量执行顺序与父键依赖不符，请先重新生成批量预览并核对顺序');
    const result: SchemaCompareBatchApplyResult = { status: 'incomplete',
      tables: targets.map(target => ({ target, status: 'not-sent', changed: 0, warningCount: null })) };
    const expires = Math.min(...entries.map(({ snapshot }) => Date.parse(snapshot.report.expiresAt)));
    const plannedTables = new Set(targets.map(target => schemaForeignKeyRelationKey(first, target)));
    const check = () => { if (expires <= this.now()) throw Error('批量预览已过期，已停止后续同步。'); };
    let current: number | undefined, submitted = false;
    // 消费后执行闭包仍持有原定义，继续计入结构比较的全局内存预算。
    this.batchBytes = entries.reduce((sum, { snapshot }) => sum + snapshot.bytes, 0);
    for (const item of checked.plans) this.snapshots.delete(item.snapshotId);
    const progress = this.synchronizationProgress(checked.taskId, entries);
    const sending = (index: number) => { submitted = true; progress.submitted(index); };
    const earlyChildren = new Set([...lateParentReadbacks?.values() ?? []].flat());
    const verifiedChildren = new Map<number, SchemaComparisonSnapshot>();
    const markForeignKeyUnverified = (child: number) => {
      const previous = result.tables[child];
      if (previous.status !== 'verified') return;
      const receipt: SchemaCompareApplyResult = { ...previous, status: 'unverified', changed: 0,
        message: '本表变更已发送，后续父字段改名后的外键引用需重新核对。' };
      result.tables[child] = receipt;
      progress.record(child, receipt);
    };
    try {
      this.emit({ taskId: checked.taskId, status: 'running', progress: 0, message: triggerEntries.length ? '复核来源触发器和目标表' : '复核全部目标表' });
      const guards: (typeof triggerEntries[number] & { crossFamily: boolean; proofs: Awaited<ReturnType<typeof readSchemaTriggerSource>> })[] = [];
      for (const [index, { snapshot, plan }] of entries.entries()) {
        current = index;
        check();
        await this.checkRenameSource(snapshot, plan.preview);
      }
      for (const { snapshot, triggers, index } of triggerEntries) {
        current = index;
        check();
        const crossFamily = snapshot.source.context.dialect !== snapshot.target.context.dialect;
        const proofs = await this.host.readTriggers!(snapshot.source.target, checked.taskId,
          context => readSchemaTriggerSource(context, snapshot.source, triggers, crossFamily));
        guards.push({ index, snapshot, triggers, crossFamily, proofs });
      }
      const locks = [...triggerLocks.values()];
      const executionTargets = [...new Map([...targets, ...locks].map(target => [schemaForeignKeyRelationKey(first, target), target])).values()];
      const structuralEntries = entries.length - guards.length;
      const record = (index: number, receipt: SchemaCompareApplyResult) => {
        result.tables[index] = receipt;
        submitted = false;
        progress.record(index, receipt);
        if (receipt.status === 'verified') return true;
        result.message = receipt.status === 'rejected' ? '服务器已拒绝当前变更，已停止后续同步。' : '有表的执行结果需重新核对，已停止后续同步。';
        return false;
      };
      const triggerPhase = (context: StructureTaskContext, execute: boolean, normalized: boolean) => withSchemaTriggerLocks(context, locks, async () => {
        const prepared: { index: number; change: Awaited<ReturnType<typeof prepareSchemaTriggerChanges>> }[] = [];
        for (const { index, snapshot, triggers, crossFamily, proofs } of guards) {
          current = index;
          check();
          const definition = execute ? expectedTargets?.get(index) ?? snapshot.target : snapshot.target;
          const target: SchemaComparisonSnapshot = normalized || prepared.length ? { ...definition, originalMode: first.normalizedMode } : definition;
          prepared.push({ index, change: await prepareSchemaTriggerChanges(context, target, triggers, proofs, crossFamily) });
        }
        if (!execute) return;
        for (const { index, change } of prepared) {
          current = index;
          check();
          const receipt = await executeSchemaTriggerChanges(context, change, () => sending(index), check);
          if (!record(index, receipt)) return;
        }
        current = undefined;
      });
      await write(executionTargets, checked.taskId, async context => {
        await structureTaskQuery(context, 'SET SESSION lock_wait_timeout = 10');
        if (!structuralEntries) { await triggerPhase(context, true, false); return; }
        const structural = entries.slice(0, structuralEntries);
        for (const [index, { snapshot, plan }] of structural.entries()) {
          current = index;
          check();
          // 首次读取会规范执行连接的 SQL 模式，后续比较应核对这个已确认的模式。
          const target = index ? { ...snapshot.target, originalMode: first.normalizedMode } : snapshot.target;
          await checkSchemaSynchronizationTarget(context, snapshot.source, target, plan.preview, plannedTables);
        }
        // ALTER 可能改变表锁，混合批次先预检触发器，表结构完成后重新加锁并复核再安装。
        if (guards.length) await triggerPhase(context, false, true);
        for (const [index, { snapshot, plan }] of structural.entries()) {
          current = index;
          submitted = false;
          check();
          // 父表成功回读后，只接受预览已核对的原生外键引用变化，其余定义仍与预览严格一致。
          const target = { ...(expectedTargets?.get(index) ?? snapshot.target), originalMode: first.normalizedMode };
          const remember = earlyChildren.has(index) ? (after: SchemaComparisonSnapshot) => { verifiedChildren.set(index, after); } : undefined;
          const receipt = await applySchemaSynchronization(context, snapshot.source, target, plan.preview, plan.sql, () => sending(index), check, remember);
          if (!record(index, receipt)) {
            if (receipt.status === 'unverified') for (const child of lateParentReadbacks?.get(index) ?? []) markForeignKeyUnverified(child);
            return;
          }
          // 子表先于互引的父表提交时，从刚核验的子表实际定义出发，只接受预期的父列标识符更新。
          let dependenciesVerified = true;
          for (const child of lateParentReadbacks?.get(index) ?? []) {
            try {
              const previous = verifiedChildren.get(child);
              if (!previous) throw Error('缺少已执行子表的回读定义');
              const expected = projectSchemaParentRename(previous, target, plan.preview);
              const actual = await readSchemaComparisonTarget(context, expected.target, { requireForeignKeyCatalog: !!expected.provenForeignKeys });
              assertStructureDefinitionUnchanged(expected, actual);
              if (!readSchemaCompareForeignKeys(actual).complete || JSON.stringify(expected.namespace) !== JSON.stringify(actual.namespace) ||
                  JSON.stringify(expected.provenForeignKeys) !== JSON.stringify(actual.provenForeignKeys))
                throw Error('父字段改名后的外键目录与预期不符');
              verifiedChildren.set(child, actual);
            } catch {
              markForeignKeyUnverified(child);
              dependenciesVerified = false;
            }
          }
          if (!dependenciesVerified) {
            result.message = '父字段改名后的外键回读未确认，已停止后续同步。';
            return;
          }
        }
        if (guards.length) await triggerPhase(context, true, true);
        current = undefined;
      }, () => submitted);
      if (result.tables.every(table => table.status === 'verified')) result.status = 'verified';
    } catch (reason) {
      const table = current === undefined ? undefined : result.tables[current];
      if (submitted && table && current !== undefined) {
        table.status = 'unverified';
        for (const child of lateParentReadbacks?.get(current) ?? []) markForeignKeyUnverified(child);
        result.message = '有 DDL 已发送但结果未确认。请重新比较，避免重复执行。';
      } else if (table?.status === 'not-sent') {
        table.message = reason instanceof Error ? reason.message : String(reason);
        result.message = '已停止后续同步，请查看表级回执。';
      } else {
        result.message = reason instanceof Error ? reason.message : String(reason);
      }
    } finally { this.batchBytes = 0; progress.finish(); }
    this.emit({ taskId: checked.taskId, status: result.status === 'verified' ? 'completed' : 'failed', progress: 100,
      message: result.status === 'verified' ? '批量结构同步已回读验证' : '批量结构同步未全部核验，请查看逐表回执' });
    return result;
  }
  /** 只撤销比较自己的内存快照，不释放其它结构编辑器的能力。 */
  release(snapshotId: string, owner?: string): void { if (this.snapshots.get(snapshotId)?.owner === owner) this.snapshots.delete(snapshotId); }
  /** 标记后禁止启动下一侧；取消回执和整次真实释放都完成后才返回。 */
  async cancel(taskId: string): Promise<void> {
    const work = this.active.get(taskId); if (!work) return;
    work.cancelled = true;
    try { if (work.childId) { work.cancellation ??= this.host.cancel(work.childId); await work.cancellation; } }
    finally { await work.done; }
  }
  /** 断连/退出先取消关联的公共任务；所有私有连接关闭后才能删除配置。 */
  async close(connectionId?: string): Promise<void> {
    const results = await Promise.allSettled([...this.active].filter(([, work]) => !connectionId || [work.input.source.connectionId, work.input.target.connectionId].includes(connectionId)).map(([id]) => this.cancel(id)));
    for (const [id, value] of this.snapshots) if (!connectionId || [value.source.target.connectionId, value.target.target.connectionId].includes(connectionId)) this.snapshots.delete(id);
    const failed = results.find(result => result.status === 'rejected'); if (failed?.status === 'rejected') throw failed.reason;
  }
  /** 在产生或使用快照前按注入时钟清理，过期数据不会被继续预览。 */
  private prune(): void { for (const [id, value] of this.snapshots) if (Date.parse(value.report.expiresAt) <= this.now()) this.snapshots.delete(id); }
}
