import { mysqlDataTransferLimits, mysqlDataTransferTableKey } from '../shared/mysqlDataTransfer';
import type { ResultSetHeader } from 'mysql2';
import { schemaCompareTriggerChange, type SchemaCompareApplyResult, type SchemaCompareResult, type SchemaCompareTarget } from '../shared/schemaCompare';
import type { MysqlDataTransferTableReference } from '../shared/mysqlDataTransfer';
import { assertNewTriggerNames, assertTransferTriggerCompilations, assertTransferTriggerWritten, checkTransferTriggerDependencies, checkTransferTriggerSession,
  readTriggerDependency, transferTriggerSql, writeTransferTrigger, type TransferTrigger, type TriggerDependency } from './mysqlDataTransferTriggers';
import { definitionMode, triggerRows } from './mysqlTriggerCatalogue';
import { relocateMysqlTriggerBody } from './mysqlTransferTriggerBody';
import { hasDirectMysqlTablePrivilege } from './resultInsert';
import { readSchemaComparisonTarget, type SchemaComparisonSnapshot } from './schemaCompare';
import { schemaCompareDmlSignature, schemaComparePortableDmlProof } from './schemaCompareProjection';
import { schemaTableOptionsSignature } from './schemaCompareTableOptions';
import { readSchemaCompareTriggers, type SchemaTriggerDefinition } from './schemaCompareTriggers';
import { qualified } from './sql';
import { assertStructureDefinitionUnchanged, structureDocumentOf, structureTaskQuery, type StructureTaskContext } from './structureDefinition';

export type SchemaTriggerStep =
  | { name: string; action: 'add'; install: TransferTrigger }
  | { name: string; action: 'drop'; dropSql: string }
  | { name: string; action: 'replace'; install: TransferTrigger; restore: TransferTrigger; dropSql?: string };

export interface SchemaTriggerPlan {
  steps: SchemaTriggerStep[];
  dependencies: TriggerDependency[];
  recoveryDependencies: TriggerDependency[];
  finalOrder: Map<string, string[]>;
  setsNew: boolean;
}

const group = ({ event, timing }: { event: string; timing: string }) => timing + ' ' + event;
const versions = /^(?:8\.[04]\.|10\.11\.|11\.4\.)/;
const dropTriggerSql = (database: string, name: string) => 'DROP TRIGGER ' + qualified(database, name);

function triggerGroups(definitions: readonly SchemaTriggerDefinition[]) {
  const groups = new Map<string, string[]>();
  for (const entry of definitions) {
    const names = groups.get(group(entry)) ?? [];
    names.push(entry.name);
    groups.set(group(entry), names);
  }
  return groups;
}

/** 仅编译已核对的原定义，恢复稿沿用目标旧正文而保留精确的字面量和会话设置。 */
function compileTrigger(entry: SchemaTriggerDefinition, from: SchemaComparisonSnapshot, to: SchemaComparisonSnapshot,
  position: number, before: string | undefined, resolve: (ref: MysqlDataTransferTableReference) => MysqlDataTransferTableReference,
  dependencies: Map<string, TriggerDependency>, options: { replace?: true; restore?: true } = {}) {
  if (!entry.body || entry.reason || entry.charset !== 'utf8mb4' || !/^utf8mb4_[A-Za-z0-9_]+$/.test(entry.collation))
    throw Error('触发器「' + entry.name + '」的正文或保存编码超出同步范围。');
  const mode = entry.sqlMode.split(',').filter(flag => to.context.dialect !== 'mysql' || flag !== 'NO_AUTO_CREATE_USER').join(',');
  const original = relocateMysqlTriggerBody(entry.body, definitionMode(from.context.dialect, entry.sqlMode), from.target.database);
  for (const { source, privileges } of original.references) {
    const key = mysqlDataTransferTableKey(source), known = dependencies.get(key);
    dependencies.set(key, { source, target: resolve(source), privileges: [...new Set([...(known?.privileges ?? []), ...privileges])].sort() });
  }
  const rowCharsets = new Map(to.encodings.map(column => [column.name.toLowerCase(), column.charset]));
  const actual = relocateMysqlTriggerBody(original.body, definitionMode(to.context.dialect, mode), from.target.database,
    ref => dependencies.get(mysqlDataTransferTableKey(ref))!.target!, true,
    { collations: new Map(original.collationNames.map(name => [name, name])), rowCharsets });
  const body = (options.restore ? entry.body : actual.body).replace(/;\s*$/, '');
  const trigger: TransferTrigger = { name: entry.name, sourceTable: from.target.table, table: to.target.table, signature: actual.signature,
    sourceDefiner: entry.definer, sql: transferTriggerSql(to.target.database, entry.name, to.target.table, entry.timing, entry.event, body,
      { before, replace: options.replace }), mode, collation: entry.collation, databaseCollation: entry.databaseCollation, event: entry.event,
    timing: entry.timing, position, references: original.references.map(({ source }) => dependencies.get(mysqlDataTransferTableKey(source))!.target!),
    compilations: actual.compilations };
  return { trigger, setsNew: actual.setsNew, bytes: Buffer.byteLength(trigger.sql) + Buffer.byteLength(JSON.stringify(actual.compilations)) };
}

/** 目标独有项先移除。按来源顺序装配新增和换位项，保留未选触发器的相对位置。 */
export function planSchemaTriggerChanges(source: SchemaComparisonSnapshot, target: SchemaComparisonSnapshot,
  report: SchemaCompareResult, names: readonly string[]): SchemaTriggerPlan {
  const selected = new Map(report.rows.filter(row => names.includes(row.name) && schemaCompareTriggerChange(row))
    .map(row => [row.name, { row, action: schemaCompareTriggerChange(row)! }]));
  if (names.some(name => !selected.has(name))) throw Error('请选择定义已核对且可同步的触发器差异。');
  if (source.triggers?.unavailable || target.triggers?.unavailable || !source.triggers || !target.triggers ||
      !versions.test(source.serverVersion) || !versions.test(target.serverVersion)) throw Error('两侧触发器目录或服务器版本超出同步范围。');
  if ([...selected.values()].some(item => item.action !== 'drop') &&
      report.rows.some(row => row.category === 'columns' && !['same', 'removed'].includes(row.status)))
    throw Error('同步前请先使来源字段在目标中具有相同的定义。');
  const steps: SchemaTriggerStep[] = [];
  const pairs = new Map(source.parentPairs?.map(pair => [pair.source, pair.target]));
  const aliasTargets = new Set([...pairs.values()].map(name => name.toLowerCase()));
  const dependencies = new Map<string, TriggerDependency>(), recoveryDependencies = new Map<string, TriggerDependency>();
  const sourceOrders = triggerGroups(source.triggers.definitions), finalOrder = triggerGroups(target.triggers.definitions);
  const prior = new Map(target.triggers.definitions.map(entry => [entry.name, entry]));
  const moving = new Set([...selected].filter(([, { row, action }]) => action === 'replace' &&
    row.changedProperties.some(property => ['trigger.order', 'trigger.event', 'trigger.timing'].includes(property))).map(([name]) => name));
  const { database } = target.target;
  let setsNew = false, bytes = 0;
  function accountFor(compiled: ReturnType<typeof compileTrigger>) {
    setsNew ||= compiled.setsNew;
    bytes += compiled.bytes;
    if (bytes > mysqlDataTransferLimits.definitionBytes || dependencies.size + recoveryDependencies.size > mysqlDataTransferLimits.tables)
      throw Error('触发器同步超出定义或依赖表预算。');
  }
  for (const entry of target.triggers.definitions) {
    if (selected.get(entry.name)?.action !== 'drop') continue;
    steps.push({ name: entry.name, action: 'drop', dropSql: dropTriggerSql(database, entry.name) });
    const current = finalOrder.get(group(entry))!;
    current.splice(current.indexOf(entry.name), 1);
  }
  for (const entry of source.triggers.definitions) {
    const selection = selected.get(entry.name);
    if (!selection || selection.action === 'drop') continue;
    const key = group(entry), order = sourceOrders.get(key)!, current = finalOrder.get(key) ?? [];
    const old = prior.get(entry.name);
    let restore: TransferTrigger | undefined, oldIndex: number | undefined;
    if (old) {
      const oldGroup = finalOrder.get(group(old))!;
      oldIndex = oldGroup.indexOf(entry.name);
      const compiled = compileTrigger(old, target, target, oldIndex + 1, oldGroup[oldIndex + 1], ref => ref, recoveryDependencies, { restore: true });
      accountFor(compiled);
      restore = compiled.trigger;
      oldGroup.splice(oldIndex, 1);
    }
    let before: string | undefined;
    if (oldIndex !== undefined && !moving.has(entry.name)) before = current[oldIndex];
    else {
      const fixed = current.filter(name => !moving.has(name));
      if (fixed.join('\0') !== order.filter(name => fixed.includes(name)).join('\0'))
        throw Error('目标的「' + key + '」触发器顺序不能沿用，请先核对同组触发器。');
      before = order.slice(order.indexOf(entry.name) + 1).find(name => fixed.includes(name));
    }
    const index = before ? current.indexOf(before) : current.length;
    const atomicReplace = !!restore && target.context.dialect === 'mariadb';
    const compiled = compileTrigger(entry, source, target, index + 1, before, ref => {
      if (ref.database !== source.target.database || !pairs.has(ref.table) && aliasTargets.has(ref.table.toLowerCase()))
        throw Error('触发器引用「' + ref.database + '.' + ref.table + '」缺少可核对的目标配对。');
      const table = pairs.get(ref.table) ?? ref.table;
      if (ref.table.toLowerCase() === source.target.table.toLowerCase() || table.toLowerCase() === target.target.table.toLowerCase())
        throw Error('触发器正文会写入触发表自身。');
      return { database, table };
    }, dependencies, atomicReplace ? { replace: true } : {});
    accountFor(compiled);
    steps.push(restore ? { name: entry.name, action: 'replace', install: compiled.trigger, restore,
      ...(atomicReplace ? {} : { dropSql: dropTriggerSql(database, entry.name) }) } : { name: entry.name, action: 'add', install: compiled.trigger });
    current.splice(index, 0, entry.name);
    finalOrder.set(key, current);
  }
  return { steps, dependencies: [...dependencies.values()], recoveryDependencies: [...recoveryDependencies.values()], finalOrder, setsNew };
}

async function verifyTriggerSnapshot(context: StructureTaskContext, expected: SchemaComparisonSnapshot) {
  const current = await readSchemaComparisonTarget(context, expected.target, { triggers: true });
  // 已有表的普通写入会推进自增计数。沿用比较快照的表尾签名，只忽略这个数据状态。
  const definition = (snapshot: SchemaComparisonSnapshot) => {
    const { tail } = structureDocumentOf(snapshot);
    return { ...snapshot, source: snapshot.source.slice(0, tail.range.start) + '\n' + schemaTableOptionsSignature(tail.raw, snapshot.context).signature };
  };
  assertStructureDefinitionUnchanged(definition(expected), definition(current));
  if (JSON.stringify(current.namespace) !== JSON.stringify(expected.namespace) ||
      JSON.stringify(current.triggers) !== JSON.stringify(expected.triggers)) throw Error('表或触发器目录已变化，请重新比较。');
}

/** 在来源短会话里复核预览定义，提取目标依赖核对所需的来源结构。 */
export async function readSchemaTriggerSource(context: StructureTaskContext, source: SchemaComparisonSnapshot,
  plan: SchemaTriggerPlan, crossFamily: boolean): Promise<TriggerDependency[]> {
  await verifyTriggerSnapshot(context, source);
  const proofs: TriggerDependency[] = [];
  for (const dependency of plan.dependencies) {
    const snapshot = await readTriggerDependency(context, source.target, dependency.source, crossFamily);
    proofs.push({ ...dependency, ...(crossFamily ? { portable: schemaComparePortableDmlProof(snapshot) } : { signature: schemaCompareDmlSignature(snapshot) }) });
  }
  await verifyTriggerSnapshot(context, source);
  return proofs;
}

/** 名称已空缺且仍持有目标锁时恢复旧定义；已有同名对象只核对，不继续写入。 */
async function verifyOrRestoreTrigger(context: StructureTaskContext, snapshot: SchemaComparisonSnapshot, trigger: TransferTrigger,
  account: string, submitting: () => void): Promise<string | undefined> {
  const target = snapshot.target, { dialect } = snapshot.context;
  if (context.managed.broken || context.managed.signal?.aborted) return;
  try {
    const rows = await triggerRows(context, target.database, [target.table]);
    if (rows.some(row => row.name === trigger.name)) {
      await assertTransferTriggerWritten(context, target, trigger, dialect, account);
      return '原定义仍在，已回读确认。';
    }
    await assertNewTriggerNames(context, target, [trigger.name]);
    await writeTransferTrigger(context, target, trigger, [{ dialect }], account, submitting, () => {});
    return '原定义已恢复并回读确认。';
  } catch { return undefined; }
}

/** 全部需要保护的表均来自可信计划，批量调用方合并后一次获取显式锁。 */
export function schemaTriggerLockTargets(target: SchemaCompareTarget, plan: SchemaTriggerPlan): SchemaCompareTarget[] {
  return [target, ...[...plan.dependencies, ...plan.recoveryDependencies].map(({ target: ref }) => ({ ...target, ...ref! }))];
}

export async function withSchemaTriggerLocks<T>(context: StructureTaskContext, targets: readonly SchemaCompareTarget[], action: () => Promise<T>): Promise<T> {
  const refs = new Set(targets.map(({ database, table }) => qualified(database, table)));
  await structureTaskQuery(context, 'SET SESSION lock_wait_timeout = 10');
  await structureTaskQuery(context, 'LOCK TABLES ' + [...refs].sort().map(ref => ref + ' WRITE').join(', '));
  try { return await action(); }
  finally { await structureTaskQuery(context, 'UNLOCK TABLES'); }
}

interface PreparedSchemaTriggerChanges {
  snapshot: SchemaComparisonSnapshot; plan: SchemaTriggerPlan; account: string; installs: number;
}

/** 已持锁时核对整张表的触发器变更，预检阶段没有 DDL。 */
export async function prepareSchemaTriggerChanges(context: StructureTaskContext, snapshot: SchemaComparisonSnapshot,
  plan: SchemaTriggerPlan, proofs: TriggerDependency[], crossFamily: boolean): Promise<PreparedSchemaTriggerChanges> {
  const target = snapshot.target, { table } = target, { dialect } = snapshot.context;
  const installs = plan.steps.flatMap(step => step.action === 'drop' ? [] : [step.install]);
  const recoveries = plan.steps.flatMap(step => step.action === 'replace' ? [step.restore] : []);
  await verifyTriggerSnapshot(context, snapshot);
  const { account, grants, mode } = await checkTransferTriggerSession(context, target, [table], dialect, [...installs, ...recoveries]);
  if (recoveries.some(trigger => trigger.sourceDefiner !== account)) throw Error('同名替换要求旧触发器的定义者与目标连接账号一致。');
  if (installs.length && (!hasDirectMysqlTablePrivilege(grants, target, mode, 'SELECT') ||
      plan.setsNew && !hasDirectMysqlTablePrivilege(grants, target, mode, 'UPDATE')))
    throw Error('目标触发器定义者缺少触发表所需的直接读取或更新权限。');
  for (const { target: ref, privileges } of plan.recoveryDependencies) {
    if (!ref || [...privileges, 'SELECT' as const].some(privilege => !hasDirectMysqlTablePrivilege(grants, { ...target, ...ref }, mode, privilege)))
      throw Error('目标连接缺少恢复旧触发器所需的依赖表权限。');
  }
  await assertNewTriggerNames(context, target, plan.steps.filter(step => step.action === 'add').map(step => step.name));
  await checkTransferTriggerDependencies(context, target, proofs, grants, mode, crossFamily ? new Map() : undefined);
  await assertTransferTriggerCompilations(context, target, [{ name: table }], [...installs, ...recoveries], true);
  return { snapshot, plan, account, installs: installs.length };
}

/** 持有原预检锁时逐项执行，回执只统计读回确认的 DDL。 */
export async function executeSchemaTriggerChanges(context: StructureTaskContext, prepared: PreparedSchemaTriggerChanges,
  submitting: () => void, check: () => void): Promise<SchemaCompareApplyResult> {
  const { snapshot, plan, account, installs } = prepared;
  const target = snapshot.target, { database, table } = target, { dialect } = snapshot.context;
  const result: SchemaCompareApplyResult = { target, status: 'unverified', changed: 0, warningCount: 0 };
  for (const step of plan.steps) {
    let sent = false;
    const sending = () => { sent = true; submitting(); };
    try {
      check();
      if (step.action !== 'add' && step.dropSql) {
        const { rows } = await structureTaskQuery<ResultSetHeader>(context, step.dropSql, sending);
        if (rows.warningStatus !== 0 || (await triggerRows(context, database, [table])).some(row => row.name === step.name))
          throw Error('旧触发器移除未获确认。');
      }
      if (step.action !== 'drop') await writeTransferTrigger(context, target, step.install, [{ dialect }], account, sending, () => {});
      result.changed++;
    } catch (reason) {
      if (!sent && !result.changed) throw reason;
      const recovery = sent && step.action === 'replace' ? await verifyOrRestoreTrigger(context, snapshot, step.restore, account, submitting) : undefined;
      result.warningCount = null;
      result.message = '已回读 ' + result.changed + ' 项变更。「' + step.name + '」的变更未确认，后续操作已停止。' +
        (recovery ?? '请重新比较实际定义。');
      return result;
    }
  }
  const after = await readSchemaCompareTriggers(context, target, dialect);
  const modified = new Set(plan.steps.map(step => step.name));
  const retained = new Map(snapshot.triggers!.definitions.filter(entry => !modified.has(entry.name))
    .map(({ order: _order, ...entry }) => [entry.name, JSON.stringify(entry)]));
  const preserved = after.definitions.every(({ order: _order, ...entry }) =>
    retained.has(entry.name) ? retained.get(entry.name) === JSON.stringify(entry) : !entry.reason);
  if (after.unavailable || !preserved || after.definitions.length !== retained.size + installs ||
      [...plan.finalOrder].some(([key, names]) => names.join('\0') !== after.definitions.filter(entry => group(entry) === key).map(entry => entry.name).join('\0'))) {
    result.message = '触发器变更已回读，最终目录或执行顺序尚未确认，请重新比较。';
    return result;
  }
  return { ...result, status: 'verified' };
}

/** 单表入口复用批量执行的预检和回执，预检与执行之间持续持锁。 */
export async function applySchemaTriggerChanges(context: StructureTaskContext, snapshot: SchemaComparisonSnapshot,
  plan: SchemaTriggerPlan, proofs: TriggerDependency[], crossFamily: boolean, submitting: () => void, check: () => void): Promise<SchemaCompareApplyResult> {
  return withSchemaTriggerLocks(context, schemaTriggerLockTargets(snapshot.target, plan), async () =>
    executeSchemaTriggerChanges(context, await prepareSchemaTriggerChanges(context, snapshot, plan, proofs, crossFamily), submitting, check));
}
