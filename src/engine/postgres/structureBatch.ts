import { createHash } from 'node:crypto';
import { postgresStructureCompareZh, type PostgresStructureBatchPreviewInput } from '../../shared/postgresStructureCompare';
import { postgresTableTransferLimits } from '../../shared/postgresTableTransfer';
import { postgresRelationName } from '../../shared/postgresSql';
import type { PostgresConnection } from './connection';
import { readPostgresForeignTarget } from './foreignKeyEdit';
import { readPostgresStructureFacts } from './relationStructure';
import { commitPostgresStructureSync, postgresStructureCheck, postgresStructureForeignPhase, postgresStructureIndex, postgresStructurePartitionPhase,
  postgresStructurePartitionFinalizePhase, preparePostgresStructurePartitionSync,
  preparePostgresStructureSync, readPostgresStructureSnapshots, startPostgresStructureTransactions, type PostgresStructureBatchParents } from './structureCompare';
import { postgresStructurePairBindings, postgresStructureTableName } from './structureDefinitions';
import { postgresPartitionTriggerOwnsClone, type PostgresPartitionTriggerOverride } from './structurePartitionTriggers';
import { preparePostgresStructureViews } from './structureViews';
import { assertDistinctPostgresRelations } from './pairIdentity';
import { preparePostgresTransferCreate } from './tableTransferCreate';
import { preparePostgresPartitionRowCopies, preparePostgresStructureTransfer } from './tableTransfer';
import { postgresTransferEnumSql } from './tableTransferEnums';
import { readPostgresTransferOrder } from './tableTransferOrder';
import { preparePostgresTransferPartitionBatch } from './tableTransferPartitions';
import { readPostgresPairedPartitions, type PostgresPartitionAdditionPlan, type PostgresPartitionAttributeEdits } from './structurePartitions';

type Snapshots = Awaited<ReturnType<typeof readPostgresStructureSnapshots>>;
const small = { rows: 2, bytes: 8192 };
const reference = ({ facts }: Snapshots['left']) => ({ schema: facts.output.schema, name: facts.output.name });

/** 候选键来自两端目录。保留未选目标键，只加入用户明确选中的来源键。 */
async function projectedKeys(source: PostgresConnection, target: PostgresConnection, snapshot: Snapshots, selected: readonly string[],
  columnPairs: PostgresStructureBatchPreviewInput['tables'][number]['columnPairs']) {
  const { left, right } = snapshot;
  const [before, origin] = await Promise.all([
    readPostgresForeignTarget(target, reference(right)), readPostgresForeignTarget(source, reference(left), true),
  ]);
  if ((before?.keys.length ?? 0) > 128 || (origin?.keys.length ?? 0) > 128) throw Error('外键父表的唯一键超过核对范围');
  const active = new Set(selected);
  const keys = (side: Snapshots['left'], eligible: typeof before, copied: boolean) => {
    const names = new Map([...side.facts.indexIds].map(([name, oid]) => [oid, name]));
    return (eligible?.keys ?? []).flatMap(key => {
      const name = names.get(key.oid), definition = name && side.indexes.get(name);
      if (!definition) throw Error('无法核对外键支持索引的目录身份');
      const selection = JSON.stringify(definition.constraint ? ['constraint', definition.constraint] : ['index', definition.name]);
      return active.has(selection) === copied ? [key.columns.map(column => column.name)] : [];
    });
  };
  const names = new Map(columnPairs?.map(({ target, source }) => [target, source]));
  return { oid: right.facts.oid, keys: [...keys(right, before, false).map(fields => fields.map(name => names.get(name) ?? name)),
    ...keys(left, origin, true)] };
}

/** 所有目标表共用一个写事务，先持有整批锁并复核目录，再跨表按 DDL 阶段排序。 */
export async function preparePostgresStructureBatch(source: PostgresConnection, target: PostgresConnection,
  input: PostgresStructureBatchPreviewInput, writing: boolean, check: () => void) {
  const normalize = <T extends { source: string; target: string }>(table: T) =>
    ({ ...table, source: postgresStructureTableName(table.source), target: postgresStructureTableName(table.target) });
  const tables = input.tables.map(normalize), createTables = (input.createTables ?? []).map(normalize);
  const tableOperations = [...tables, ...createTables], operations = [...tableOperations, ...(input.views ?? [])];
  const leftNames = new Set(operations.map(table => table.source)), rightNames = new Set(operations.map(table => table.target));
  if (leftNames.size !== operations.length || rightNames.size !== operations.length) throw Error('批量结构同步含重复表配对');
  await startPostgresStructureTransactions(source, target, writing);
  const copiesPartitions = tables.some(table => table.copyPartitions?.length);
  const copiesData = createTables.some(table => table.withData) || copiesPartitions;
  for (const connection of [source, target]) {
    // 批次的总时限仍由原双端任务管理，来源持锁时允许等待另一端完成目录核对和 DDL。
    await connection.query(`SET LOCAL idle_in_transaction_session_timeout = '${postgresTableTransferLimits.timeoutMs}ms'`, undefined, small);
    if (copiesData) {
      // COPY 两端使用相同的文本格式，继续沿用结构比较固定的日期、间隔和时区设置。
      for (const setting of ["bytea_output = 'hex'", 'extra_float_digits = 3', "lc_monetary = 'C'", "statement_timeout = '120s'"])
        await connection.query('SET LOCAL ' + setting, undefined, small);
    }
  }
  if (copiesPartitions) await source.query('SET LOCAL row_security = off', undefined, small);
  if (writing) {
    for (const table of tableOperations.map(pair => pair.source).sort()) {
      await source.query(`LOCK TABLE ONLY ${table} IN ACCESS SHARE MODE`, undefined, small);
      check();
    }
  }
  if (source.database === target.database && [...leftNames].some(name => rightNames.has(name)))
    await assertDistinctPostgresRelations(source, target);
  check();
  if (writing) {
    for (const table of tables.map(pair => pair.target).sort()) {
      await target.query(`LOCK TABLE ${table} IN ACCESS EXCLUSIVE MODE`, undefined, small);
      check();
    }
    await target.query("SET LOCAL statement_timeout = '120s'", undefined, small);
  }

  const partitionPlans = await preparePostgresTransferPartitionBatch(source, target, createTables, check);
  const createdPartitions = [...partitionPlans.values()].flatMap(plan => plan.bindings);
  const explicitPairs = [...(input.tablePairs ?? tables), ...createTables, ...createdPartitions];
  const explicitBindings = postgresStructurePairBindings(explicitPairs);
  const pairedPartitions = await readPostgresPairedPartitions(source, target, explicitBindings, createTables, check);
  const existingBindings = new Map([...explicitBindings, ...pairedPartitions.existing]);
  const bindings = new Map([...existingBindings, ...pairedPartitions.pending]);
  const allPairs = Array.from(bindings, ([source, target]) => ({ source, target }));
  if (tables.some(table => bindings.get(table.source) !== table.target)) throw Error('所选表与多表清单配对不一致');
  const snapshots = new Map<string, { snapshot: Snapshots; selected: string[]; columnPairs: PostgresStructureBatchPreviewInput['tables'][number]['columnPairs'] }>();
  for (const table of tables) {
    const snapshot = await readPostgresStructureSnapshots(source, target, table.source, table.target, check, bindings, { pending: pairedPartitions.pending });
    if (snapshot.report.stamp !== table.comparison) throw Error(postgresStructureCompareZh.stale + '：' + table.target);
    snapshots.set(table.target, { snapshot, selected: table.selected, columnPairs: table.columnPairs });
  }
  // 按目标 OID 追踪父表变更。各派生字段和触发器由所属父级计划负责回读。
  const selectedByOid = new Map(Array.from(snapshots.values(), ({ snapshot, selected }) => {
    const choices = new Set(selected);
    const diffs = snapshot.report.differences.filter(diff => !diff.blocked && choices.has(diff.id));
    return [snapshot.right.facts.oid, { snapshot, diffs }] as const;
  }));
  const inheritedFields = new Map<string, ReadonlySet<string>>();
  const inheritedTypes = new Map<string, ReadonlyMap<string, string>>();
  const partitionAttributes = new Map<string, PostgresPartitionAttributeEdits>();
  const inheritedChecks = new Map<string, Set<string>>();
  const inheritedTriggers = new Map<string, Set<string>>();
  const coordinated = new Map<string, Set<string>>();
  const cloneEdits = new Map<string, Map<string, Map<string, PostgresPartitionTriggerOverride>>>();
  for (const { snapshot: { left, right }, diffs } of selectedByOid.values()) {
    if (right.facts.output.partitionBound) {
      const defaults = new Map(diffs.flatMap(diff => diff.category === 'default' ?
        [[diff.name, left.columns.get(diff.name)!.defaultExpression] as const] : []));
      const columnComments = new Map(diffs.flatMap(diff => diff.category === 'column-comment' ?
        [[diff.name, left.columns.get(diff.name)!.comment] as const] : []));
      const checks = new Map(diffs.flatMap(diff => diff.category === 'constraint' ?
        [[diff.name, postgresStructureCheck(left, diff.name)] as const] : []));
      const indexes = new Map(diffs.flatMap(diff => diff.category === 'index' ?
        [[diff.name, postgresStructureIndex(left, diff.name)] as const] : []));
      const comment = diffs.some(diff => diff.category === 'table-comment') ? left.facts.output.comment : undefined;
      if (defaults.size || columnComments.size || checks.size || indexes.size || comment !== undefined)
        partitionAttributes.set(right.facts.oid, { defaults, columnComments, checks, indexes, comment });
    }
    const columns = new Set(diffs.flatMap(({ category, name }) =>
      category === 'column' || category === 'nullability' || category === 'identity' ? [name] : []));
    if (columns.size && right.partitions) {
      const types = new Map(diffs.flatMap(diff => {
        const source = diff.category === 'column' ? left.entries.get(diff.id) : undefined;
        return source ? [[diff.name, source.signature] as const] : [];
      }));
      for (const part of right.partitions.slice(1)) {
        if (!selectedByOid.has(part.oid)) continue;
        inheritedFields.set(part.oid, columns);
        inheritedTypes.set(part.oid, types);
      }
    }
    const checks = diffs.flatMap(({ category, name }) => {
      if (category !== 'constraint') return [];
      const kinds = [left.constraints.get(name)?.kind, right.constraints.get(name)?.kind].filter(Boolean);
      return kinds.length && kinds.every(kind => kind === 'c') ? [name] : [];
    });
    // 父级计划逐级核对派生 CHECK。两级都选择同名约束会改变继承关系，预览须拦截。
    if (checks.length) for (const part of right.triggerTree?.slice(1) ?? []) {
      const child = selectedByOid.get(part.oid);
      if (!child) continue;
      const names = inheritedChecks.get(part.oid) ?? new Set<string>();
      for (const name of checks) {
        if (child.diffs.some(diff => diff.category === 'constraint' && diff.name === name)) throw Error('同批父表和子分区选择了同名 CHECK：' + name);
        names.add(name);
      }
      inheritedChecks.set(part.oid, names);
    }
    const propagated = diffs.flatMap(({ category, name }) => category === 'trigger' &&
      [left.triggers.get(name), right.triggers.get(name)].some(trigger => trigger && !trigger.native.inherited && (trigger.native.eventBits & 1))
      ? [name] : []);
    if (!propagated.length) continue;
    for (const part of right.triggerTree?.slice(1) ?? []) {
      const selected = selectedByOid.get(part.oid);
      if (!selected) continue;
      const names = inheritedTriggers.get(part.oid) ?? new Set<string>();
      for (const name of propagated) {
        if (!selected.diffs.some(diff => diff.category === 'trigger' && diff.name === name)) {
          names.add(name);
          continue;
        }
        // 只有两端同属配对父表的既有克隆才能合并设置。独立同名定义或将被删除的克隆仍会阻断预览。
        const before = selected.snapshot.right.triggers.get(name)?.native;
        const after = selected.snapshot.left.triggers.get(name)?.native;
        const parentBefore = right.triggers.get(name), parentAfter = left.triggers.get(name);
        if (!before?.inherited || !after?.inherited ||
            !postgresPartitionTriggerOwnsClone(right.triggerTree, right.partitionTriggers, name, part.oid, before.oid) ||
            !postgresPartitionTriggerOwnsClone(left.triggerTree, left.partitionTriggers, name, selected.snapshot.left.facts.oid, after.oid))
          throw Error('无法将子分区属性与同批父表触发器配对：' + name);
        if (parentBefore?.definitionKey === parentAfter?.definitionKey && parentBefore?.meta?.fingerprint !== parentAfter?.meta?.fingerprint)
          throw Error('目标父表触发器函数定义与来源不同：' + name);
        const familyEdits = cloneEdits.get(right.facts.oid) ?? new Map<string, Map<string, PostgresPartitionTriggerOverride>>();
        const edits = familyEdits.get(name) ?? new Map<string, PostgresPartitionTriggerOverride>();
        edits.set(part.oid, { mode: after.mode, comment: after.comment });
        familyEdits.set(name, edits);
        cloneEdits.set(right.facts.oid, familyEdits);
        const child = coordinated.get(part.oid) ?? new Set<string>();
        child.add(name);
        coordinated.set(part.oid, child);
      }
      inheritedTriggers.set(part.oid, names);
    }
  }
  const additions = new Map<string, PostgresPartitionAdditionPlan>();
  for (const [name, { snapshot, selected }] of snapshots) {
    const plan = await preparePostgresStructurePartitionSync(source, target, snapshot, selected, check, partitionAttributes);
    if (plan) additions.set(name, plan);
    check();
  }
  const attachedPartitions = [...additions.values()].flatMap(plan => plan.bindings);
  const attachedTargets = new Map(attachedPartitions.map(part => [part.source, part.target]));
  const attachmentParents = new Set(attachedPartitions.map(part => part.ancestorOid));
  const viewBindings = postgresStructurePairBindings([
    ...Array.from(existingBindings, ([source, target]) => ({ source, target })), ...attachedPartitions, ...(input.viewPairs ?? []),
  ]);
  const partitionBindings = [...createdPartitions, ...attachedPartitions];
  const sources = new Map(partitionBindings.map(part => [part.target, { name: part.source, oid: part.sourceOid }]));
  for (const table of createTables) {
    const facts = await readPostgresStructureFacts(source, table.source);
    sources.set(table.target, { name: table.source, oid: facts.oid });
    check();
  }
  const projected = new Map<string, NonNullable<Awaited<ReturnType<PostgresStructureBatchParents['keys']>>>>();
  const parents: PostgresStructureBatchParents = {
    async keys(name, sourceName) {
      const entry = snapshots.get(name);
      const newSource = sources.get(name);
      const attached = attachedTargets.get(sourceName);
      if (attached && attached !== name) throw Error('无法核对待建外键父分区的目标配对 ' + sourceName);
      if (!newSource && pairedPartitions.pending.get(sourceName) === name)
        throw Error('请一并选择需要补建的外键父分区 ' + sourceName);
      if (!entry && !newSource) return;
      if (newSource && newSource.name !== sourceName) throw Error('待建目标名称与未配对的外键父表冲突 ' + name);
      const cached = projected.get(name);
      if (cached) return cached;
      const keys = entry ? await projectedKeys(source, target, entry.snapshot, entry.selected, entry.columnPairs) : await newKeys(newSource!);
      projected.set(name, keys);
      return keys;
    },
  };
  async function newKeys(newSource: { name: string; oid: string }) {
    const origin = await readPostgresForeignTarget(source, postgresRelationName(newSource.name), true);
    if (origin && (origin.oid !== newSource.oid || origin.keys.length > 128)) throw Error('无法核对待建外键父表的唯一键');
    return { keys: (origin?.keys ?? []).map(key => key.columns.map(column => column.name)) };
  }
  type CopyPlan = Awaited<ReturnType<typeof preparePostgresStructureTransfer>>;
  const newPlans: { name: string; source: string; sourceOid: string; plan: CopyPlan['creation']; copy?: CopyPlan }[] = [];
  const reservedNames = new Set<string>();
  let rows = 0;
  for (const table of createTables) {
    const name = table.target, origin = sources.get(name)!, plannedPartitions = partitionPlans.get(name);
    const copy = table.withData ? await preparePostgresStructureTransfer(source, target, {
      taskId: input.taskId, source: { ...input.source, table: origin.name }, target: { ...input.target, table: name },
      tablePairs: allPairs, sourceFilter: table.sourceFilter,
    }, parents, check, plannedPartitions) : undefined;
    if (copy && copy.sourceOid !== origin.oid) throw Error(postgresStructureCompareZh.stale);
    rows += copy?.rows ?? 0;
    if (rows > postgresTableTransferLimits.rows) throw Error('批量补建复制超过 100,000 行，请缩小来源范围');
    const plan = copy?.creation ?? await preparePostgresTransferCreate(source, target, origin.name, origin.oid, name, false, check,
      { tablePairs: allPairs, projectedParents: parents, plannedPartitions });
    for (const relation of plan.relations) {
      if (reservedNames.has(relation)) throw Error('待建目标表、索引或序列名称冲突 ' + relation);
      reservedNames.add(relation);
    }
    newPlans.push({ name, source: table.source, sourceOid: origin.oid, plan, copy });
    check();
  }
  type PartitionCopyPlans = Awaited<ReturnType<typeof preparePostgresPartitionRowCopies>>;
  const partitionGroups: { rootOid: string; copies: PartitionCopyPlans }[] = [];
  for (const table of tables) {
    if (!table.copyPartitions?.length) continue;
    const selected = new Set(table.copyPartitions);
    const addition = additions.get(table.target);
    const leaves = addition?.bindings.filter(part => part.leaf && selected.has(part.difference)) ?? [];
    if (leaves.length !== selected.size) throw Error('只能复制本批待建的叶分区：' + table.target);
    const copies = await preparePostgresPartitionRowCopies(source, target, table.target, leaves, postgresTableTransferLimits.rows - rows, check,
      addition?.changesParentFields);
    rows += copies.reduce((count, copy) => count + copy.rows, 0);
    partitionGroups.push({ rootOid: snapshots.get(table.target)!.snapshot.right.facts.oid, copies });
  }
  const partitionOrder = await readPostgresTransferOrder(target, partitionGroups.map(({ rootOid }) => [rootOid]), check);
  const partitionCopies = partitionOrder.order.flatMap(index => partitionGroups[index].copies);
  const plans: { name: string; plan: Awaited<ReturnType<typeof preparePostgresStructureSync>> }[] = [];
  const serialRelations = new Set<string>();
  const attachedIndexes = new Map([...selectedByOid.keys()].map(oid => [oid, new Set<string>()]));
  for (const [name, item] of snapshots) {
    const oid = item.snapshot.right.facts.oid;
    const plan = await preparePostgresStructureSync(source, target, { ...item.snapshot, columnPairs: item.columnPairs }, item.selected, check, parents, additions.get(name),
      { fields: inheritedFields.get(oid), fieldTypes: inheritedTypes.get(oid), checks: inheritedChecks.get(oid),
        partitionAttributes, triggers: inheritedTriggers.get(oid), attachedIndexes: attachedIndexes.get(oid),
        addsDescendants: item.snapshot.right.triggerTree?.some(part => attachmentParents.has(part.oid)),
        coordinated: coordinated.get(oid), cloneEdits: cloneEdits.get(oid) });
    // 同批父索引负责核对其附属索引。子分区仍独立回读其它索引和本地定义。
    for (const [table, indexes] of plan.attachedIndexNames) {
      const names = attachedIndexes.get(table);
      if (names) for (const index of indexes) names.add(index);
    }
    for (const relation of plan.partitionRelations) {
      if (reservedNames.has(relation)) throw Error('待建分区或索引名称冲突 ' + relation);
      reservedNames.add(relation);
    }
    for (const relation of plan.serialRelations) {
      if (reservedNames.has(relation)) throw Error('待建目标表、索引或序列名称冲突 ' + relation);
      reservedNames.add(relation);
      serialRelations.add(relation);
    }
    plans.push({ name, plan });
    check();
  }
  const enumPlans = [...plans, ...newPlans].flatMap(({ plan }) => plan.enumPlans);
  const enumSql = postgresTransferEnumSql(enumPlans, [...operations.map(item => item.target), ...partitionBindings.map(item => item.target), ...serialRelations]);
  const unselectedPartitions = new Set([...pairedPartitions.pending.keys()].filter(name => !attachedTargets.has(name)));
  const viewPlans = await preparePostgresStructureViews(source, target, { ...input, unselectedPartitions }, viewBindings, [
    ...Array.from(snapshots, ([target, { snapshot }]) => ({ sourceOid: snapshot.left.facts.oid, target, oid: snapshot.right.facts.oid })),
    ...Array.from(sources, ([target, origin]) => ({ sourceOid: origin.oid, target })),
  ], reservedNames, writing, check, enumPlans);
  const existingSteps = plans.flatMap(({ name, plan }) => plan.steps.map(({ sql, phase }, index) => ({ name, sql, phase, execute: () => plan.execute(index) })))
    .sort((a, b) => a.phase - b.phase);
  const createStep = (name: string, sql: string) => ({ name, sql, async execute() {
    check();
    if ((await target.query(sql, undefined, small, undefined, 'extended')).postgresCommand !== sql.split(' ', 1)[0])
      throw Error('待建对象结构修改回执不符 ' + name);
    check();
  } });
  const ddl = (stage: 'beforeData' | 'afterData' | 'foreignSql' | 'triggerSql' | 'policySql') =>
    newPlans.flatMap(({ name, plan }) => plan[stage].map(sql => createStep(name, sql)));
  // 已有表先建立新键，随后填充全部新表。补建分区在外键之前，以核对实际产生的子分区唯一键。
  const early = existingSteps.filter(step => step.phase < postgresStructureForeignPhase);
  const bytes = { remaining: postgresTableTransferLimits.bytes };
  const copies = newPlans.flatMap(({ name, copy }) => copy?.statements.length
    ? [{ name, sql: copy.statements.join(';\n\n'), execute: () => copy.copy(bytes) }] : []);
  const sequences = newPlans.flatMap(({ name, copy }) => copy?.advanceSql.length
    ? [{ name, sql: copy.advanceSql.join(';\n\n'), execute: copy.advance }] : []);
  const remaining = [...ddl('beforeData'), ...copies, ...ddl('afterData'),
    ...existingSteps.filter(step => step.phase === postgresStructurePartitionPhase),
    ...partitionCopies.filter(copy => copy.statements.length).map(copy =>
      ({ name: copy.target, sql: copy.statements.join(';\n\n'), execute: () => copy.copy(bytes) })),
    ...existingSteps.filter(step => step.phase >= postgresStructureForeignPhase && step.phase < postgresStructurePartitionPhase),
    ...ddl('foreignSql'), ...ddl('triggerSql'), ...sequences, ...ddl('policySql'),
    ...existingSteps.filter(step => step.phase === postgresStructurePartitionFinalizePhase)];
  // 显式重置建表所在表空间，并把这个会话设置纳入可单独执行的预览。
  const tablespaceSql = "SET LOCAL default_tablespace = ''";
  const tablespace = { name: input.target.database, sql: tablespaceSql, async execute() {
    check();
    await target.query(tablespaceSql, undefined, small);
  } };
  // 已有表的新增列、新表与后续视图可能共用同一个待建枚举类型。
  const steps = [...enumSql.map(sql => createStep(input.target.database, sql)), ...early, ...(newPlans.length ? [tablespace] : []), ...remaining];
  const statements = [...steps.map(({ name, sql }) => ({ target: name, sql })),
    ...viewPlans.flatMap(({ view, plan }) => plan.sql.map(sql => ({ target: view.target, sql })))];
  const effects = plans.map(({ name, plan }) => ({ target: name, checkedColumns: plan.checkedColumns,
    generationEdits: plan.generationEdits, columnDrops: plan.columnDrops }));
  if (Buffer.byteLength(JSON.stringify([statements, effects])) > 4 * 1024 * 1024) throw Error('批量结构同步预览超过 4 MiB，请减少所选差异');
  const stamp = createHash('sha256').update(JSON.stringify([plans.map(({ name, plan }) => [name, plan.stamp]),
    newPlans.map(({ name, sourceOid, plan, copy }) => [name, sourceOid, plan.stamp, copy?.stamp, copy?.rows]),
    partitionCopies.map(({ source, target, rows, stamp }) => [source, target, rows, stamp]),
    viewPlans.map(({ view, plan }) => [view.target, plan.stamp])])).digest('hex');
  return { stamp, statements, tables: effects, createTables: newPlans.map(({ name, source, copy }) =>
    ({ target: name, source, ...(copy ? { rows: copy.rows } : {}) })), partitionCopies: partitionCopies.map(({ source, target, rows }) => ({ source, target, rows })),
    views: viewPlans.map(({ view: { source, target, create }, plan }) =>
    ({ source, target, create, mappedRelations: plan.mappedRelations })),
    async apply(committing: () => void) {
      for (const step of steps) await step.execute();
      for (const { plan } of plans) { await plan.verify(); check(); }
      for (const { plan } of newPlans) { await plan.verify(); await plan.verifyPolicies(); check(); }
      for (const { plan } of viewPlans) await plan.apply();
      if (copiesData) await target.query('SET CONSTRAINTS ALL IMMEDIATE', undefined, small);
      const selected = [...tables, ...viewPlans.map(({ view }) => view)];
      const result = await commitPostgresStructureSync(source, target, selected.reduce((count, item) => count + item.selected.length, newPlans.length), check, committing);
      return copiesData && result.outcome === 'committed' ? { ...result, message: `${result.message}，已复制并核对 ${rows} 行` } : result;
    } };
}
