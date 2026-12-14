import { mysqlDataTransferLimits, mysqlDataTransferTableKey } from '../shared/mysqlDataTransfer';
import type { SchemaCompareApplyResult, SchemaCompareResult } from '../shared/schemaCompare';
import { assertNewTriggerNames, assertTransferTriggerCompilations, checkTransferTriggerDependencies, checkTransferTriggerSession,
  readTriggerDependency, transferTriggerSql, writeTransferTrigger, type TransferTrigger, type TriggerDependency } from './mysqlDataTransferTriggers';
import { definitionMode } from './mysqlTriggerCatalogue';
import { relocateMysqlTriggerBody } from './mysqlTransferTriggerBody';
import { hasDirectMysqlTablePrivilege } from './resultInsert';
import { readSchemaComparisonTarget, type SchemaComparisonSnapshot } from './schemaCompare';
import { schemaCompareDmlSignature, schemaComparePortableDmlProof } from './schemaCompareProjection';
import { schemaTableOptionsSignature } from './schemaCompareTableOptions';
import { readSchemaCompareTriggers } from './schemaCompareTriggers';
import { qualified } from './sql';
import { assertStructureDefinitionUnchanged, structureDocumentOf, structureTaskQuery, type StructureTaskContext } from './structureDefinition';

export interface SchemaTriggerPlan {
  definitions: TransferTrigger[];
  dependencies: TriggerDependency[];
  finalOrder: Map<string, string[]>;
  setsNew: boolean;
}

const group = ({ event, timing }: { event: string; timing: string }) => timing + ' ' + event;
const versions = /^(?:8\.[04]\.|10\.11\.|11\.4\.)/;

/** 只插入目标缺少的触发器。保留目标组内现有顺序，用已核对的后继触发器作为插入锚点。 */
export function planSchemaTriggerAdditions(source: SchemaComparisonSnapshot, target: SchemaComparisonSnapshot,
  report: SchemaCompareResult, names: readonly string[]): SchemaTriggerPlan {
  const available = new Set(report.rows.filter(row => row.category === 'triggers' && row.status === 'added').map(row => row.name));
  if (names.some(name => !available.has(name))) throw Error('请选择目标缺少且定义已核对的触发器。');
  if (source.triggers?.unavailable || target.triggers?.unavailable || !source.triggers || !target.triggers ||
      !versions.test(source.serverVersion) || !versions.test(target.serverVersion)) throw Error('两侧触发器目录或服务器版本超出补建范围。');
  if (report.rows.some(row => row.category === 'columns' && !['same', 'removed'].includes(row.status)))
    throw Error('补建前请先使来源字段在目标中具有相同的定义。');
  const selected = new Set(names), definitions: TransferTrigger[] = [];
  const pairs = new Map(source.parentPairs?.map(pair => [pair.source, pair.target]));
  const aliasTargets = new Set([...pairs.values()].map(name => name.toLowerCase()));
  const rowCharsets = new Map(target.encodings.map(column => [column.name.toLowerCase(), column.charset]));
  const dependencies = new Map<string, TriggerDependency>();
  const sourceOrders = new Map<string, string[]>(), finalOrder = new Map<string, string[]>();
  for (const entry of source.triggers.definitions) {
    const names = sourceOrders.get(group(entry)) ?? [];
    names.push(entry.name); sourceOrders.set(group(entry), names);
  }
  for (const entry of target.triggers.definitions) {
    const names = finalOrder.get(group(entry)) ?? [];
    names.push(entry.name); finalOrder.set(group(entry), names);
  }
  let setsNew = false, bytes = 0;
  for (const entry of source.triggers.definitions) {
    if (!selected.has(entry.name)) continue;
    if (!entry.body || entry.reason || entry.charset !== 'utf8mb4' || !/^utf8mb4_[A-Za-z0-9_]+$/.test(entry.collation))
      throw Error('触发器「' + entry.name + '」的正文或保存编码超出补建范围。');
    const key = group(entry), order = sourceOrders.get(key)!;
    const current = finalOrder.get(key) ?? [];
    if (current.join('\0') !== order.filter(name => current.includes(name)).join('\0'))
      throw Error('目标的「' + key + '」触发器顺序不能沿用，请先核对同组触发器。');
    const before = order.slice(order.indexOf(entry.name) + 1).find(name => current.includes(name));
    const at = before ? current.indexOf(before) : current.length;
    const mode = entry.sqlMode.split(',').filter(flag => target.context.dialect !== 'mysql' || flag !== 'NO_AUTO_CREATE_USER').join(',');
    const rewrites = new Map<string, string>();
    const original = relocateMysqlTriggerBody(entry.body, definitionMode(source.context.dialect, entry.sqlMode), source.target.database);
    for (const { source: ref, privileges } of original.references) {
      if (ref.database !== source.target.database || !pairs.has(ref.table) && aliasTargets.has(ref.table.toLowerCase()))
        throw Error('触发器引用「' + ref.database + '.' + ref.table + '」缺少可核对的目标配对。');
      const table = pairs.get(ref.table) ?? ref.table;
      if (ref.table.toLowerCase() === source.target.table.toLowerCase() || table.toLowerCase() === target.target.table.toLowerCase())
        throw Error('触发器正文会写入触发表自身。');
      const refKey = mysqlDataTransferTableKey(ref), known = dependencies.get(refKey);
      const destination = { database: target.target.database, table };
      rewrites.set(refKey, table);
      dependencies.set(refKey, { source: ref, target: destination, privileges: [...new Set([...(known?.privileges ?? []), ...privileges])].sort() });
    }
    const actual = relocateMysqlTriggerBody(original.body, definitionMode(target.context.dialect, mode), source.target.database,
      ref => ({ database: target.target.database, table: rewrites.get(mysqlDataTransferTableKey(ref))! }), true,
      { collations: new Map(original.collationNames.map(name => [name, name])), rowCharsets });
    const body = actual.body.replace(/;\s*$/, '');
    const sql = transferTriggerSql(target.target.database, entry.name, target.target.table, entry.timing, entry.event, body, before);
    bytes += Buffer.byteLength(sql) + Buffer.byteLength(JSON.stringify(actual.compilations));
    if (bytes > mysqlDataTransferLimits.definitionBytes || dependencies.size > mysqlDataTransferLimits.tables)
      throw Error('触发器补建超出定义或依赖表预算。');
    definitions.push({ name: entry.name, sourceTable: source.target.table, table: target.target.table, signature: actual.signature,
      sourceDefiner: entry.definer, sql, mode, collation: entry.collation, databaseCollation: entry.databaseCollation, event: entry.event,
      timing: entry.timing, position: at + 1, references: original.references.map(({ source: ref }) => dependencies.get(mysqlDataTransferTableKey(ref))!.target!),
      compilations: actual.compilations });
    setsNew ||= actual.setsNew;
    current.splice(at, 0, entry.name); finalOrder.set(key, current);
  }
  return { definitions, dependencies: [...dependencies.values()], finalOrder, setsNew };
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

/** 持有触发表和依赖表的锁核对并逐条安装，回执只统计读回确认的 DDL。 */
export async function applySchemaTriggerAdditions(context: StructureTaskContext, snapshot: SchemaComparisonSnapshot,
  plan: SchemaTriggerPlan, proofs: TriggerDependency[], crossFamily: boolean, submitting: () => void, check: () => void): Promise<SchemaCompareApplyResult> {
  const target = snapshot.target, { database, table } = target, { dialect } = snapshot.context;
  const refs = new Set([qualified(database, table), ...proofs.map(({ target }) => qualified(target!.database, target!.table))]);
  const result: SchemaCompareApplyResult = { target, status: 'unverified', changed: 0, warningCount: 0 };
  await structureTaskQuery(context, 'SET SESSION lock_wait_timeout = 10');
  await structureTaskQuery(context, 'LOCK TABLES ' + [...refs].sort().map(ref => ref + ' WRITE').join(', '));
  try {
    await verifyTriggerSnapshot(context, snapshot);
    const { account, grants, mode } = await checkTransferTriggerSession(context, target, [table], dialect, plan.definitions);
    if (!hasDirectMysqlTablePrivilege(grants, target, mode, 'SELECT') || plan.setsNew && !hasDirectMysqlTablePrivilege(grants, target, mode, 'UPDATE'))
      throw Error('目标触发器定义者缺少触发表所需的直接读取或更新权限。');
    await assertNewTriggerNames(context, target, plan.definitions.map(trigger => trigger.name));
    await checkTransferTriggerDependencies(context, target, proofs, grants, mode, crossFamily ? new Map() : undefined);
    await assertTransferTriggerCompilations(context, target, [{ name: table }], plan.definitions, true);
    for (const trigger of plan.definitions) {
      let sent = false;
      try {
        check();
        await writeTransferTrigger(context, target, trigger, [{ dialect }], account, () => { sent = true; submitting(); }, () => {});
        result.changed++;
      } catch (reason) {
        if (!sent && !result.changed) throw reason;
        result.warningCount = null;
        result.message = '已回读 ' + result.changed + ' 个触发器。「' + trigger.name + '」的安装未确认，后续安装已停止，请重新比较。';
        return result;
      }
    }
    const after = await readSchemaCompareTriggers(context, target, dialect);
    const existing = new Map(snapshot.triggers!.definitions.map(({ order: _order, ...entry }) => [entry.name, JSON.stringify(entry)]));
    const preserved = after.definitions.every(({ order: _order, ...entry }) =>
      existing.has(entry.name) ? existing.get(entry.name) === JSON.stringify(entry) : !entry.reason);
    if (after.unavailable || !preserved || after.definitions.length !== existing.size + result.changed ||
        [...plan.finalOrder].some(([key, names]) => names.join('\0') !== after.definitions.filter(entry => group(entry) === key).map(entry => entry.name).join('\0'))) {
      result.message = '已回读新增触发器，最终执行顺序尚未确认，请重新比较。';
      return result;
    }
    return { ...result, status: 'verified' };
  } finally { await structureTaskQuery(context, 'UNLOCK TABLES'); }
}
