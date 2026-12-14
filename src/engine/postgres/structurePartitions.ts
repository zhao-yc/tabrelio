import { createHash } from 'node:crypto';
import { postgresIdentifier as quote, postgresRelationName } from '../../shared/postgresSql';
import { postgresStructureCompareZh, type PostgresStructureDifference, type PostgresStructureTablePair } from '../../shared/postgresStructureCompare';
import type { PostgresConnection } from './connection';
import { preflightPostgresNewRelation } from './relationPreflight';
import { containsPostgresSequenceCall, postgresStructureTableName } from './structureDefinitions';
import { checkPostgresAttachedTriggerNames, preparePostgresPartitionTriggerCopy,
  type readPostgresPartitionTriggers } from './structurePartitionTriggers';
import { preparePostgresPartitionPolicies } from './structurePolicies';
import { postgresPartitionCreation, postgresPartitionSignature, readPostgresPartitionRoots, readPostgresPartitionTree,
  type PostgresPartitionMember } from './tableTransferPartitions';
import { isPostgresStructureConstant, verifyPostgresStructureConvertedDefault,
  type PostgresStructureConversionCheck, type PostgresStructureDefaultConversion } from './structureTypeChange';

const hash = (text: string) => createHash('sha256').update(text).digest('hex');
const tableName = (part: PostgresPartitionMember) => quote(part.schema) + '.' + quote(part.name);
const addedPartitionName = (root: string, source: string) => quote(postgresRelationName(root).schema) + '.' +
  quote('tabrelio_part_' + hash(root + '\0' + source).slice(0, 24));
const differenceId = (key: string) => JSON.stringify(['partition', key]);
const treeIssue = (part: PostgresPartitionMember) => part.localTriggerOnly ? undefined : part.issue;
// 行级安全和本地触发器按关系单独核对。同批修改它们时，分区结构投影应保持稳定。
const memberState = ({ localRowSecurity: _security, localTriggerOnly, issue, ...part }: PostgresPartitionMember) => ({
  ...part, ...(part.parent === '0' ? { comment: null, columns: [] } : {}),
  issue: localTriggerOnly ? undefined : issue,
});

/** 按上一级路径和 PostgreSQL 的边界定义配对，分区短名可以不同。 */
function byBound(tree: readonly PostgresPartitionMember[] | undefined) {
  const members = new Map<string, { part: PostgresPartitionMember; parent: string }>();
  const keys = new Map<string, string>();
  for (const part of tree ?? []) {
    const parent = keys.get(part.parent) ?? '';
    const key = part.parent === '0' ? '' : hash(JSON.stringify([parent, part.bound]));
    if (part.parent !== '0' && !keys.has(part.parent) || members.has(key)) throw Error('无法唯一识别分区边界');
    keys.set(part.oid, key);
    members.set(key, { part, parent });
  }
  return members;
}

/** 从已配对的两棵树核对边界路径。缺失路径先投影出名称，只有选中对应分区差异才会实际补建。 */
export async function readPostgresPairedPartitions(source: PostgresConnection, target: PostgresConnection,
  bindings: ReadonlyMap<string, string>, creating: readonly PostgresStructureTablePair[], check: () => void, references?: readonly string[]) {
  const creatingSources = new Set(creating.map(pair => postgresStructureTableName(pair.source)));
  const leftRoots = await readPostgresPartitionRoots(source, [...bindings.keys()].filter(name => !creatingSources.has(name)), check, references);
  const rightRoots = await readPostgresPartitionRoots(target, [...leftRoots.keys()].map(name => bindings.get(name)!), check);
  const reserved = new Set(bindings.values()), existing = new Map<string, string>(), pending = new Map<string, string>();
  for (const [name, leftOid] of leftRoots) {
    const targetRoot = bindings.get(name)!;
    const rightOid = rightRoots.get(targetRoot);
    if (!rightOid) continue;
    const left = byBound(await readPostgresPartitionTree(source, leftOid));
    const right = byBound(await readPostgresPartitionTree(target, rightOid));
    check();
    const compatible = new Set<string>();
    for (const [key, { part, parent }] of left) {
      const corresponding = right.get(key)?.part;
      if (treeIssue(part) || corresponding && (treeIssue(corresponding) || part.key !== corresponding.key) ||
          key && !compatible.has(parent)) continue;
      if (!key && !corresponding) continue;
      const from = tableName(part), to = corresponding ? tableName(corresponding) : addedPartitionName(targetRoot, from);
      const occupied = bindings.has(from) || reserved.has(to);
      if (!corresponding && occupied) continue;
      compatible.add(key);
      if (!key || occupied) continue;
      (corresponding ? existing : pending).set(from, to);
      reserved.add(to);
    }
  }
  return { existing, pending };
}

export function postgresPartitionDifferences(source: readonly PostgresPartitionMember[] | undefined,
  target: readonly PostgresPartitionMember[] | undefined, rootIssue?: string): PostgresStructureDifference[] {
  const left = byBound(source), right = byBound(target);
  if (!left.size || !right.size) return [];
  const parentIssue = (key: string): string | undefined => {
    const origin = left.get(key)!;
    const destination = right.get(key);
    const issue = treeIssue(origin.part) ?? (destination && treeIssue(destination.part));
    if (issue) return issue;
    if (destination) {
      if (!destination.part.owned) return '需要有修改目标父分区的权限';
      if (origin.part.key !== destination.part.key) return '对应父分区的分区键不同';
    }
    return key ? parentIssue(origin.parent) : undefined;
  };
  const describe = (part?: PostgresPartitionMember) => part && [tableName(part), part.bound, part.key && 'PARTITION BY ' + part.key,
    part.localTriggerOnly && postgresStructureCompareZh.partitionLocalTriggers,
    part.localRowSecurity && postgresStructureCompareZh.partitionLocalSecurity]
    .filter(Boolean).join('\n');
  const differences: PostgresStructureDifference[] = [];
  for (const key of new Set([...left.keys(), ...right.keys()])) {
    if (!key) continue;
    const origin = left.get(key)?.part, destination = right.get(key)?.part;
    if (origin && destination && origin.key === destination.key) continue;
    const blocked = !origin ? '目标独有分区需单独核对' : destination ? '已存在的分区策略需单独调整'
      : rootIssue ?? parentIssue(key);
    differences.push({ id: differenceId(key), category: 'partition', name: tableName((origin ?? destination)!),
      source: describe(origin), target: describe(destination), blocked,
      ...(origin && !origin.key && !blocked ? { copyPartition: true } : {}) });
  }
  return differences;
}

interface PartitionDefaultProjection {
  source: ReadonlyMap<string, string | null>;
  target: ReadonlyMap<string, string | null>;
  inherited: ReadonlySet<string>;
  converted: ReadonlySet<string>;
  portable: ReadonlySet<string>;
  edits?: ReadonlyMap<string, PostgresPartitionAttributeEdits>;
  changesParentFields: boolean;
}

/** 在已有分区树中按层补建空分区。旧分区保持原身份，边界冲突由 PostgreSQL 在同一事务内拦截。 */
export async function preparePostgresPartitionAdditions(sourceConnection: PostgresConnection, targetConnection: PostgresConnection,
  table: string, source: readonly PostgresPartitionMember[], target: readonly PostgresPartitionMember[],
  selected: ReadonlySet<string>, check: () => void, targetTriggers: Awaited<ReturnType<typeof readPostgresPartitionTriggers>>,
  rootTriggerEdits: ReadonlyMap<string, boolean>, projection: PartitionDefaultProjection) {
  const { schema } = postgresRelationName(table);
  const left = byBound(source), right = byBound(target);
  const names = new Map([...right].map(([key, { part }]) => [key, tableName(part)]));
  const creations = new Map<string, ReturnType<typeof postgresPartitionCreation>>();
  const addedParts = new Map<string, PostgresPartitionMember>();
  const attachesTo = new Map([...right].map(([key, { part }]) => [key, part.oid]));
  const security = new Map<string, Awaited<ReturnType<typeof preparePostgresPartitionPolicies>>>();
  const sourceDefaults = postgresPartitionDefaults(source, projection.source);
  const targetDefaults = postgresPartitionDefaults(target, projection.target);
  const bindings: { sourceOid: string; source: string; target: string; difference: string; leaf: boolean; ancestorOid: string }[] = [];
  for (const [key, { part, parent }] of left) {
    if (!key || !selected.has(differenceId(key))) continue;
    const targetParent = names.get(parent);
    if (!targetParent) throw Error('请一并选择待建的上级分区 ' + tableName(left.get(parent)!.part));
    const from = tableName(part);
    const to = addedPartitionName(table, from);
    const desired = sourceDefaults.get(part.oid)!;
    const existingParent = right.get(parent)?.part;
    const oldParentDefaults = existingParent && targetDefaults.get(existingParent.oid);
    const parentEdits = existingParent && projection.edits?.get(existingParent.oid)?.defaults;
    const defaults: PostgresPartitionMember['defaults'] = [];
    // ADD COLUMN 的默认值会传给既有子分区，父表的 DEFAULT ONLY 则只改变该入口。
    for (const [name, value] of desired) {
      const usesSourceDefault = !parent || projection.inherited.has(name);
      const parentValue = !existingParent ? sourceDefaults.get(part.parent)!.get(name) : parentEdits?.has(name)
        ? parentEdits.get(name) : usesSourceDefault ? projection.source.get(name) : oldParentDefaults?.get(name);
      const converted = existingParent && projection.converted.has(name) && !parentEdits?.has(name) && oldParentDefaults?.get(name) != null;
      if (value === parentValue && !converted) continue;
      if (value !== null && (containsPostgresSequenceCall(value) ||
          value === projection.source.get(name) && !projection.portable.has(name)))
        throw Error('新分区需要单独核对依赖外部对象的默认值：' + from + ' · ' + name);
      defaults.push([name, value]);
    }
    creations.set(key, postgresPartitionCreation({ ...part, defaults }, to, targetParent, false));
    addedParts.set(key, part);
    const ancestor = attachesTo.get(parent)!;
    attachesTo.set(key, ancestor);
    names.set(key, to);
    bindings.push({ sourceOid: part.oid, source: from, target: to, difference: differenceId(key), leaf: !part.key, ancestorOid: ancestor });
    if (part.localRowSecurity)
      security.set(key, await preparePostgresPartitionPolicies(sourceConnection, targetConnection, part.oid, to, check));
  }
  const parts = [...creations.values()];
  const objects = parts.flatMap(part => part.names);
  if (objects.length === 0 || new Set(objects).size !== objects.length) throw Error('无法核对待建分区或索引名称');
  await preflightPostgresNewRelation(targetConnection, { database: targetConnection.database, schema }, objects[0], [], '分区', objects.slice(1));
  const triggers = [...addedParts.values()].some(part => part.localTriggerOnly) ?
    await preparePostgresPartitionTriggerCopy(sourceConnection, targetConnection, [...addedParts.values()],
      new Map(bindings.map(part => [part.sourceOid, part.target])), check, { attach: true }) : undefined;
  checkPostgresAttachedTriggerNames(target, targetTriggers, (triggers?.local ?? []).map(({ relation, name }) =>
    ({ parent: bindings.find(part => part.sourceOid === relation)!.ancestorOid, name })), rootTriggerEdits);
  const root = target[0];
  return {
    names: objects.map(name => quote(schema) + '.' + quote(name)),
    bindings,
    defaultFields: [...projection.source.keys()],
    changesParentFields: projection.changesParentFields,
    statements: ["SET LOCAL default_tablespace = ''", ...parts.flatMap(part => part.beforeData), ...parts.flatMap(part => part.afterData)],
    triggerSql: triggers?.statements ?? [],
    triggerStamp: triggers?.stamp,
    policySql: [...security.values()].flatMap(plan => plan.statements),
    policyStamp: [...security].map(([key, plan]) => [key, plan.stamp]),
    async verify(actual: readonly PostgresPartitionMember[] | undefined, rootDefaults: ReadonlyMap<string, string | null>) {
      if (!actual || actual.length !== target.length + creations.size || actual[0].oid !== root.oid)
        throw Error('目标分区树回读不一致，事务未提交');
      const members = byBound(actual);
      const actualDefaults = postgresPartitionDefaults(actual, rootDefaults);
      for (const [key, { part, parent }] of members) {
        const creation = creations.get(key);
        const desired = addedParts.get(key);
        const matches = creation
          ? !treeIssue(part) && part.localTriggerOnly === desired?.localTriggerOnly && !!part.localRowSecurity === security.has(key) &&
            postgresPartitionSignature(part, tableName(part), names.get(parent), false) === creation.expected &&
            [...sourceDefaults.get(desired!.oid)!].every(([name, value]) => actualDefaults.get(part.oid)?.get(name) === value)
          // 已有节点的属性由调用方统一核对，包含同批独立选择的默认值和备注。
          : right.get(key)?.part.oid === part.oid;
        if (!matches) throw Error('实际分区或本地定义与同步预览不同：' + tableName(part));
      }
      await triggers?.verify([...addedParts.keys()].map(key => members.get(key)!.part));
      for (const [key, plan] of security) await plan.verify(members.get(key)!.part.oid);
    },
  };
}

export type PostgresPartitionAdditionPlan = Awaited<ReturnType<typeof preparePostgresPartitionAdditions>>;

/** 分区目录以相对父级的差异表示默认值，逐级还原直接写入时生效的定义。 */
export function postgresPartitionDefaults(tree: readonly PostgresPartitionMember[], rootDefaults: ReadonlyMap<string, string | null>) {
  const defaults = new Map<string, ReadonlyMap<string, string | null>>();
  for (const part of tree) {
    const parent = defaults.get(part.parent) ?? rootDefaults;
    const local = part.defaults.filter(([name, expression]) => parent.has(name) && parent.get(name) !== expression);
    defaults.set(part.oid, local.length ? new Map([...parent, ...local]) : parent);
  }
  return defaults;
}

export interface PostgresPartitionAttributeEdits {
  defaults: ReadonlyMap<string, string | null>;
  columnComments: ReadonlyMap<string, string | null>;
  checks?: ReadonlyMap<string, PostgresPartitionMember['checks'][number] | null>;
  indexes?: ReadonlyMap<string, PostgresPartitionMember['indexes'][number] | null>;
  comment?: string | null;
}

/** 父表默认值用 ONLY 修改。类型转换的默认值另按转换前后的实际值核对。 */
export function postgresPartitionAttributeState(tree: readonly PostgresPartitionMember[],
  rootDefaults: ReadonlyMap<string, string | null>, existing?: ReadonlySet<string>, converted: ReadonlySet<string> = new Set(),
  edits?: ReadonlyMap<string, PostgresPartitionAttributeEdits>) {
  const defaults = postgresPartitionDefaults(tree, rootDefaults);
  return JSON.stringify(tree.flatMap(part => {
    if (existing && !existing.has(part.oid)) return [];
    const state = { ...memberState(part), defaults: part.defaults.filter(([name]) => !rootDefaults.has(name) && !converted.has(name)) };
    if (part.parent === '0') return [[state, []]];
    const edit = edits?.get(part.oid);
    const notes = new Map<string, string | null>(part.columns);
    for (const [name, note] of edit?.columnComments ?? []) notes.set(name, note);
    const checks = new Map(part.checks.map(rule => [rule[0], rule]));
    for (const [name, rule] of edit?.checks ?? []) {
      if (rule) checks.set(name, rule);
      else checks.delete(name);
    }
    const indexes = new Map(part.indexes.map(index => [index[0], index]));
    for (const [name, index] of edit?.indexes ?? []) {
      if (index) indexes.set(name, index);
      else indexes.delete(name);
    }
    // 父级 DEFAULT ONLY 不会改写现有子分区。先还原旧绝对值，再只覆盖明确选择的关系。
    const ownDefaults = [...defaults.get(part.oid)!].map(([name, value]) =>
      [name, edit?.defaults.has(name) ? edit.defaults.get(name) : value]);
    return [[{ ...state, comment: edit?.comment === undefined ? part.comment : edit.comment,
      columns: [...notes].filter(([, note]) => note !== null).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0),
      checks: [...checks.values()].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0),
      indexes: [...indexes.values()].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0) }, ownDefaults]];
  }));
}

/** 递归改类型前解除旧默认值。重放时先恢复共享值，再按层恢复原本的覆盖与移除。 */
export function preparePostgresPartitionDefaultConversion(tree: readonly PostgresPartitionMember[],
  defaults: ReturnType<typeof postgresPartitionDefaults>, conversion: PostgresStructureConversionCheck, replaceRoot: boolean,
  localEdits?: ReadonlyMap<string, PostgresPartitionAttributeEdits>) {
  const [root, ...children] = tree;
  const { name, field, change } = conversion;
  const before = new Map(tree.map(part => [part.oid, defaults.get(part.oid)!.get(name) ?? null]));
  const rootDefault = before.get(root.oid)!;
  const baseline = replaceRoot && !children.some(part => before.get(part.oid) === rootDefault) ? null : rootDefault;
  const checks = new Map<string, PostgresStructureDefaultConversion>();
  for (const part of replaceRoot ? children : tree) {
    const expression = before.get(part.oid)!;
    if (expression === null || checks.has(expression)) continue;
    const location = tableName(part) + '.' + field;
    if (!isPostgresStructureConstant(expression)) throw Error('无法核对目标分区默认表达式的无损转换：' + location);
    checks.set(expression, { change, retainedDefault: expression, name: location });
  }
  const restore: string[] = [];
  const restored = new Map<string, string | null>();
  for (const part of tree) {
    const value = part.parent === '0' ? baseline : before.get(part.oid)!;
    restored.set(part.oid, value);
    if (value === (restored.get(part.parent) ?? null)) continue;
    restore.push('ALTER TABLE ' + tableName(part) + ' ALTER COLUMN ' + field +
      (value === null ? ' DROP DEFAULT' : ` SET DEFAULT ((${value})::${change.current})`));
  }
  return {
    checks: [...checks.values()],
    drop: [...before.values()].some(value => value !== null) ? 'ALTER TABLE ' + tableName(root) + ' ALTER COLUMN ' + field + ' DROP DEFAULT' : undefined,
    restore,
    async verify(connection: PostgresConnection, actual: ReturnType<typeof postgresPartitionDefaults>, check: () => void) {
      const verified = new Set<string>();
      for (const part of children) {
        if (localEdits?.get(part.oid)?.defaults.has(name)) continue;
        const old = before.get(part.oid)!;
        const value = actual.get(part.oid)?.get(name);
        const key = JSON.stringify([old, value]);
        if (verified.has(key)) continue;
        const matches = old === null ? value === null : typeof value === 'string' &&
          await verifyPostgresStructureConvertedDefault(connection, { ...conversion, retainedDefault: old }, value);
        if (!matches) throw Error('子分区默认值与原值不同，事务未提交：' + tableName(part) + '.' + field);
        verified.add(key);
        check();
      }
    },
  };
}
