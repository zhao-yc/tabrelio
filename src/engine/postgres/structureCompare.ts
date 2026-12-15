import { createHash } from 'node:crypto';
import { postgresDdlLiteral } from '../../shared/postgresCreateTable';
import { postgresRenameColumnSql } from '../../shared/postgresColumnEdit';
import { postgresIdentifier as quote, postgresRelationName } from '../../shared/postgresSql';
import type { PostgresTableOutcome } from '../../shared/postgresTable';
import { postgresStructureColumnDifferenceId, postgresStructureColumnPairAvailable, postgresStructureCompareZh, postgresStructureRenameDifferences, type PostgresRenameColumnAttributes, type PostgresStructureColumnPair,
  type PostgresStructureCompareInput, type PostgresStructureComparison, type PostgresStructureDifference,
  type PostgresStructureDifferenceCategory, type PostgresStructureTablePair } from '../../shared/postgresStructureCompare';
import type { PostgresConnection } from './connection';
import { startPostgresDdl } from './createTable';
import { readPostgresForeignTarget } from './foreignKeyEdit';
import { readPostgresStructureFacts } from './relationStructure';
import { postgresPartitionAttributeState, postgresPartitionDefaults, postgresPartitionDifferences,
  preparePostgresPartitionAdditions, preparePostgresPartitionDefaultConversion, readPostgresPairedPartitions,
  type PostgresPartitionAdditionPlan, type PostgresPartitionAttributeEdits } from './structurePartitions';
import { preparePostgresPartitionIndex } from './structurePartitionIndexes';
import { preparePostgresPartitionCheck, readPostgresPartitionConstraintFamily, type PostgresPartitionConstraintKind } from './structurePartitionConstraints';
import type { PostgresPartitionMember } from './tableTransferPartitions';
import { postgresPartitionTriggerBlocked, preparePostgresPartitionTrigger, readPostgresPartitionTriggers,
  type PostgresPartitionTriggerOverride } from './structurePartitionTriggers';
import { preparePostgresTransferPartitionBatch, readPostgresPartitionTree } from './tableTransferPartitions';
import { readPostgresColumnDropEffects, type PostgresColumnDropEffects } from './structureColumnDrop';
import { containsPostgresSequenceCall, postgresForeignReferenceSql, postgresStructurePairBindings, postgresStructureTableName as tableName,
  readPostgresStructureDefinitions } from './structureDefinitions';
import { assertDistinctPostgresRelations } from './pairIdentity';
import { readPostgresDatabaseCollation } from './tableTransferCreate';
import { compatiblePostgresTransferEnums, postgresTransferEnumSql, preparePostgresTransferEnums,
  readPostgresTransferEnumColumns, verifyPostgresCreatedEnums, type TransferEnumColumn } from './tableTransferEnums';
import { isPostgresStructureConstant, postgresStructureTypeChange, validatePostgresStructureConversions,
  verifyPostgresStructureConvertedDefault, type PostgresStructureConversionCheck } from './structureTypeChange';
import { postgresGenerationFormula, postgresStructureGenerationChange, readPostgresGenerationInputs,
  verifyPostgresGenerationValues } from './structureGeneration';
import type { PostgresStructureGenerationEdit } from '../../shared/postgresStructureCompare';
import { bindPostgresStructureTrigger, postgresStructureTriggerBlocked, postgresTriggerCloneDefinitionMatches,
  readPostgresStructureTriggers } from './structureTriggers';
import { postgresTriggerDefinitionSql, postgresTriggerModeSql } from './tableTriggers';
import { postgresPolicyRequiresReplacement } from '../../shared/postgresPolicy';
import { postgresStructurePolicyBlocked, readPostgresStructurePolicies } from './structurePolicies';
import { bindPostgresPolicyRoles, postgresAlterPolicySql, postgresCreatePolicySql, postgresRowSecuritySql } from './tablePolicies';
import { postgresIdentityMode, postgresPartitionIdentityGuardSql, postgresStructureIdentitySql, preparePostgresIdentityAttachment, preparePostgresIdentityOptions,
  readPostgresStructureIdentities, validatePostgresSequenceBackfill, validatePostgresIdentityDetachment,
  verifyPostgresIdentityAttachment, type StructureIdentity } from './structureIdentity';
import { postgresStructureSerialShape, preparePostgresSerialOptions, preparePostgresStructureSerial,
  readPostgresStructureSerials, verifyPostgresDetachedSerial } from './structureSerial';
import { preparePostgresSequenceTransition, validatePostgresSequenceReplacement } from './structureSequenceTransition';
import type { PostgresOwnedSequence } from './tableBackup';

const budget = () => ({ rows: 8192, bytes: 4 * 1024 * 1024 });
const small = () => ({ rows: 2, bytes: 8192 });
const id = (category: PostgresStructureDifferenceCategory, name: string) => JSON.stringify([category, name]);
const qualified = (schema: string, name: string) => quote(schema) + '.' + quote(name);
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const browseOnly = '此差异可查看定义';
const dependencyError = '来源定义依赖目标库尚未核对的自定义对象';
const columnCategories = new Set(['default', 'nullability', 'column-comment', 'identity']);
const isRowSecurity = (category: PostgresStructureDifferenceCategory) => category === 'policy' || category === 'row-security';
const isLocalAttribute = (category: PostgresStructureDifferenceCategory) =>
  category === 'default' || category === 'column-comment' || category === 'table-comment';
const phase = { sequenceGuard: -2, enumType: -1, dropForeignKey: 0, dropDependency: 1, prepareGeneration: 2, baseColumn: 3, renameType: 4,
  addColumn: 5, generation: 6, dropGenerated: 7, dropColumn: 8, columnAttribute: 9, attachIdentity: 10, localDefault: 11,
  addConstraint: 12, addIndex: 13, addForeignKey: 14, trigger: 15, policy: 16, comment: 17, rowSecurity: 18, partition: 19, partitionFinalize: 20 };
export const postgresStructureForeignPhase = phase.addForeignKey;
export const postgresStructurePartitionPhase = phase.partition;
export const postgresStructurePartitionFinalizePhase = phase.partitionFinalize;

type Facts = Awaited<ReturnType<typeof readPostgresStructureFacts>>;
type Column = Facts['output']['columns'][number];
type Definitions = Awaited<ReturnType<typeof readPostgresStructureDefinitions>>;
type Constraint = Definitions['constraints'][number];
type Entry = { category: PostgresStructureDifferenceCategory; name: string; value: string; signature: string };
type RedirectedParent = NonNullable<PostgresStructureDifference['foreignBinding']> & { original: string; blocked?: string };

const constraintDefinition = (constraint: Constraint) => {
  if (constraint.self) return constraint.self.prefix + '当前表' + constraint.self.tail;
  const reference = constraint.reference;
  return reference ? postgresForeignReferenceSql(reference) : constraint.definition;
};

function addEntry(items: Map<string, Entry>, category: PostgresStructureDifferenceCategory, name: string, value: string, shape: unknown = value) {
  items.set(id(category, name), { category, name, value, signature: JSON.stringify(shape) });
}

function addConstraintEntry(entries: Map<string, Entry>, constraint: Constraint, indexes: Iterable<Definitions['indexes'][number]>) {
  const definition = constraintDefinition(constraint);
  const backing = [...indexes].find(index => index.constraint === constraint.name);
  const value = [definition, backing?.definition, constraint.comment, backing?.comment].filter(value => value !== null && value !== undefined).join('\n');
  addEntry(entries, 'constraint', constraint.name, value, [definition, constraint.validated, constraint.foreignTypes,
    constraint.comment, backing?.definition, backing?.comment]);
}

function declaration(column: Column) {
  return column.type + (column.collation ? ' COLLATE ' + column.collation : '') +
    (column.generation ? ` GENERATED ALWAYS AS (${column.generationExpression}) ${column.generation === 's' ? 'STORED' : 'VIRTUAL'}` : '');
}

/** 依赖校验按单个字段、约束或索引处理，表中其它对象的依赖不影响本次所选差异。 */
async function readDependencies(connection: PostgresConnection, oid: string, enums: ReadonlyMap<string, TransferEnumColumn>) {
  // 普通表比较沿用原依赖查询。只有表确实含枚举时才解析额外目录和枚举 OID。
  const hasEnums = enums.size > 0;
  // 列键数组覆盖普通键和包含列，目录依赖补齐检查表达式、索引表达式及部分索引的谓词。
  const enumCatalogs = `, enum_fields(attnum, attname, plain, types) AS (
      SELECT a.attnum, a.attname, a.attgenerated='', $2::jsonb -> a.attname::text
      FROM pg_catalog.pg_attribute a
      WHERE a.attrelid=$1::oid AND a.attnum>0 AND NOT a.attisdropped AND $2::jsonb ? a.attname::text
    ), referenced_enums AS (
      SELECT o.kind, o.name, e.attname AS field, e.types
      FROM objects o
      CROSS JOIN LATERAL (
        SELECT pg_catalog.unnest(o.fields)::int AS attnum
        UNION
        SELECT d.refobjsubid FROM pg_catalog.pg_depend d
        WHERE d.classid=o.classid AND d.objid=o.objid AND d.objsubid=o.objsubid
          AND d.refclassid='pg_catalog.pg_class'::regclass AND d.refobjid=$1::oid AND d.refobjsubid>0
      ) field
      JOIN enum_fields e ON e.attnum=field.attnum
      WHERE o.kind IN ('constraint','index')
    )`;
  const enumAllowed = `AND NOT (d.refclassid='pg_catalog.pg_type'::regclass AND (
          (o.kind='column' AND EXISTS (SELECT FROM enum_fields e
            WHERE e.attname=o.name AND e.plain AND e.types ? d.refobjid::text))
          OR EXISTS (SELECT FROM referenced_enums e WHERE e.kind=o.kind AND e.name=o.name AND e.types ? d.refobjid::text)))`;
  const enumColumns = `, pg_catalog.to_json(ARRAY(SELECT DISTINCT e.field FROM referenced_enums e
      WHERE e.kind=o.kind AND e.name=o.name ORDER BY e.field))::text`;
  const parameters = [oid];
  if (hasEnums) {
    const types = Object.fromEntries([...enums].map(([name, { type }]) => [name, [type.oid, type.arrayOid]]));
    parameters.push(JSON.stringify(types));
  }
  const result = await connection.query(`
    WITH objects(kind, name, classid, objid, objsubid, parent, parent_index, fields) AS (
      SELECT 'column', a.attname, 'pg_catalog.pg_class'::regclass::oid, a.attrelid, a.attnum::int, 0::oid, 0::oid, NULL::smallint[]
      FROM pg_catalog.pg_attribute a WHERE a.attrelid=$1::oid AND a.attnum>0 AND NOT a.attisdropped
      UNION ALL SELECT 'column', a.attname, 'pg_catalog.pg_attrdef'::regclass::oid, d.oid, 0, 0, 0, NULL
      FROM pg_catalog.pg_attrdef d JOIN pg_catalog.pg_attribute a ON a.attrelid=d.adrelid AND a.attnum=d.adnum WHERE d.adrelid=$1::oid
      UNION ALL SELECT 'constraint', conname, 'pg_catalog.pg_constraint'::regclass::oid, oid, 0, confrelid, conindid, conkey
      FROM pg_catalog.pg_constraint WHERE conrelid=$1::oid
      UNION ALL SELECT 'index', c.relname, 'pg_catalog.pg_class'::regclass::oid, c.oid, 0, 0, 0, x.indkey::smallint[]
      FROM pg_catalog.pg_index x JOIN pg_catalog.pg_class c ON c.oid=x.indexrelid WHERE x.indrelid=$1::oid
    )${hasEnums ? enumCatalogs : ''}
    SELECT o.kind, o.name, pg_catalog.bool_and(NOT EXISTS (
      SELECT FROM pg_catalog.pg_depend d WHERE d.classid=o.classid AND d.objid=o.objid AND d.objsubid=o.objsubid
        AND d.refobjid>=16384
        AND NOT (d.refclassid='pg_catalog.pg_class'::regclass AND (
          (d.refobjid=$1::oid AND (d.refobjsubid>0 OR d.deptype IN ('a','i'))) OR d.refobjid IN (o.parent,o.parent_index)))
        ${hasEnums ? enumAllowed : ''}
        AND NOT EXISTS (SELECT FROM objects local WHERE local.classid=d.refclassid AND local.objid=d.refobjid
          AND local.objsubid=d.refobjsubid AND local.objid<>$1::oid)
    ))${hasEnums ? enumColumns : ', NULL::text'},
      CASE WHEN o.kind IN ('constraint','index') THEN (SELECT pg_catalog.jsonb_agg(a.attname ORDER BY a.attnum)::text
        FROM pg_catalog.pg_attribute a WHERE a.attrelid=$1::oid AND a.attnum>0 AND NOT a.attisdropped
          AND EXISTS (SELECT FROM objects b WHERE b.kind=o.kind AND b.name=o.name AND
            (a.attnum=ANY(b.fields) OR b.kind='index' AND EXISTS (SELECT FROM pg_catalog.pg_depend d
              WHERE d.classid=b.classid AND d.objid=b.objid AND d.objsubid=b.objsubid
                AND d.refclassid='pg_catalog.pg_class'::regclass AND d.refobjid=$1::oid AND d.refobjsubid=a.attnum)))) END,
      CASE WHEN o.kind='index' THEN (SELECT pg_catalog.jsonb_build_array(
        i.reltablespace=0 AND i.reloptions IS NULL AND x.indislive AND x.indimmediate AND NOT x.indisclustered AND NOT x.indisexclusion
          AND NOT EXISTS (SELECT FROM pg_catalog.pg_depend d WHERE d.classid='pg_catalog.pg_class'::regclass AND d.objid=i.oid AND d.deptype='e'),
        x.indexprs IS NOT NULL OR x.indpred IS NOT NULL OR 'pg_catalog."default"'::regcollation::oid=ANY(x.indcollation),
        EXISTS (SELECT FROM pg_catalog.pg_inherits h WHERE h.inhrelid=i.oid)
      )::text FROM pg_catalog.pg_index x JOIN pg_catalog.pg_class i ON i.oid=x.indexrelid
        WHERE x.indrelid=$1::oid AND i.relname=o.name) END
    FROM objects o GROUP BY o.kind,o.name
    ORDER BY o.kind COLLATE pg_catalog."C", o.name COLLATE pg_catalog."C"
  `, parameters, budget());
  if (result.truncated) throw Error('PostgreSQL 结构依赖目录超过预算');
  const allowed = new Set<string>(), enumReferences = new Map<string, string[]>(), references = new Map<string, string[]>();
  const indexTraits = new Map<string, { portable: boolean; usesDatabaseCollation: boolean; attached: boolean }>();
  for (const row of result.rows) {
    const key = JSON.stringify([row.c0, row.c1]);
    if (row.c2 === 't') allowed.add(key);
    if (typeof row.c1 === 'string' && typeof row.c4 === 'string') {
      const fields: unknown = JSON.parse(row.c4);
      if (!Array.isArray(fields) || fields.some(name => typeof name !== 'string')) throw Error('PostgreSQL 表达式引用目录未完整返回');
      references.set(key, fields);
    }
    if (typeof row.c1 === 'string' && typeof row.c5 === 'string') {
      const traits: unknown = JSON.parse(row.c5);
      if (!Array.isArray(traits) || traits.length !== 3 || traits.some(value => typeof value !== 'boolean'))
        throw Error('PostgreSQL 索引属性未完整返回');
      indexTraits.set(row.c1, { portable: traits[0], usesDatabaseCollation: traits[1], attached: traits[2] });
    }
    if (!hasEnums) continue;
    const fields: unknown = JSON.parse(String(row.c3));
    if (!Array.isArray(fields) || fields.some(name => typeof name !== 'string' || !enums.has(name)))
      throw Error('PostgreSQL 枚举引用目录未完整返回');
    if (fields.length) enumReferences.set(key, fields);
  }
  return { allowed, enumReferences, references, indexTraits };
}

/** 用服务器目录比较真实定义。全表字段顺序同时用于提交前的目标回读。 */
async function readSnapshot(connection: PostgresConnection, table: string) {
  const facts = await readPostgresStructureFacts(connection, table);
  const output = facts.output;
  if (output.kind !== 'r' && output.kind !== 'p') throw Error('PostgreSQL 结构比较需要表');
  const partitions = output.kind === 'p' && !output.partitionBound
    ? await readPostgresPartitionTree(connection, facts.oid) : undefined;
  const triggerTree = output.kind === 'p' && output.partitionBound
    ? await readPostgresPartitionTree(connection, facts.oid, true) : partitions;
  const partitionTriggers = triggerTree && await readPostgresPartitionTriggers(connection, triggerTree);
  // 普通表引用分区父表也会生成派生外键。根表按逻辑定义比较，派生项随其所属约束一同修改。
  const definitions = await readPostgresStructureDefinitions(connection, facts.oid, output.kind === 'p' || !output.partitionBound
    ? { ...output, constraints: output.constraints.filter(item => item.kind !== 'f' || !item.inherited) } : output);
  const enumColumns = await readPostgresTransferEnumColumns(connection, facts.oid);
  const { allowed: dependencies, enumReferences, references, indexTraits } = await readDependencies(connection, facts.oid, enumColumns);
  const enumTypes = new Map([...enumColumns.values()].map(({ type }) => [type.oid, type]));
  const enumLabels = new Map([...enumTypes].map(([oid, type]) => [oid, digest(type.labels)]));
  const expressions = output.columns.filter(column => column.generation);
  const generationInputs = expressions.length ? await readPostgresGenerationInputs(connection, facts.oid) : new Map<string, string[]>();
  if (expressions.some(column => !generationInputs.has(column.name))) throw Error('生成列的表达式依赖未完整返回');
  const databaseCollation = await readPostgresDatabaseCollation(connection);
  const info = await connection.query(`SELECT c.xmin::text, pg_catalog.format('%I.%I', n.nspname, c.relname),
    pg_catalog.jsonb_build_array(c.relpersistence, c.relreplident, c.reloptions, am.amname, sp.spcname)::text
    FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
    LEFT JOIN pg_catalog.pg_am am ON am.oid=c.relam LEFT JOIN pg_catalog.pg_tablespace sp ON sp.oid=c.reltablespace
    WHERE c.oid=$1::oid`, [facts.oid], small());
  const state = info.rows[0];
  if (info.truncated || typeof state?.c0 !== 'string' || typeof state.c1 !== 'string') throw Error('PostgreSQL 表身份未完整返回');

  const triggers = await readPostgresStructureTriggers(connection, facts.oid, output, state.c1);
  const policies = await readPostgresStructurePolicies(connection, facts.oid, output.policies ?? []);
  const identities = await readPostgresStructureIdentities(connection, facts.oid, output.columns);
  const serials = await readPostgresStructureSerials(connection, facts.oid, output.columns);
  const entries = new Map<string, Entry>();
  const columns = new Map(output.columns.map(column => [column.name, column]));
  const indexes = new Map(definitions.indexes.map(index => [index.name, index]));
  const constraints = new Map(definitions.constraints.map(constraint => [constraint.name, constraint]));
  for (const column of columns.values()) {
    const definition = declaration(column), field = enumColumns.get(column.name);
    addEntry(entries, 'column', column.name, definition, field ? [definition, enumLabels.get(field.type.oid)] : definition);
    if (column.identity) {
      const identity = identities.get(column.name);
      addEntry(entries, 'identity', column.name, identity ? postgresStructureIdentitySql(identity) :
        `GENERATED ${column.identity === 'a' ? 'ALWAYS' : 'BY DEFAULT'} AS IDENTITY · 序列由上级关系管理`,
      [column.identity, identity?.settings]);
    }
    if (column.defaultExpression !== null) {
      const serial = serials.get(column.name);
      if (serial) addEntry(entries, 'default', column.name, column.defaultExpression + '\n' + serial.options +
        (serial.persistence === 'u' ? ' · UNLOGGED' : ' · LOGGED'), postgresStructureSerialShape(serial));
      else addEntry(entries, 'default', column.name, column.defaultExpression);
    }
    addEntry(entries, 'nullability', column.name, column.nullable ? '允许 NULL' : 'NOT NULL');
    if (column.comment !== null) addEntry(entries, 'column-comment', column.name, column.comment);
  }
  for (const constraint of constraints.values()) addConstraintEntry(entries, constraint, definitions.indexes);
  for (const index of output.indexes) {
    const definition = indexes.get(index.name)!;
    if (!definition.constraint) addEntry(entries, 'index', index.name, [definition.definition, definition.comment].filter(value => value !== null).join('\n'),
      [definition.definition, index.unique, index.valid, index.ready, index.replicaIdentity, definition.comment]);
  }
  if (output.comment !== null) addEntry(entries, 'table-comment', '', output.comment);
  const options = [output.kind, output.partitionKey, output.partitionBound, state.c2];
  addEntry(entries, 'table-options', '', JSON.stringify(options));
  addEntry(entries, 'row-security', '', `行级安全 ${output.rowSecurity ? '已启用' : '已停用'}\n所有者 ${output.forceRowSecurity ? '强制应用策略' : '沿用默认规则'}`,
    [output.rowSecurity, output.forceRowSecurity]);
  for (const [name, trigger] of triggers)
    addEntry(entries, 'trigger', name, trigger.value, [trigger.definitionKey, trigger.native.mode, trigger.native.comment]);
  for (const [name, { shape }] of policies) addEntry(entries, 'policy', name, JSON.stringify(shape, null, 2), shape);
  const order = [...columns.keys()];
  const stamp = digest([facts.oid, state.c0, output.editStamp, order, [...entries], [...dependencies].sort(), databaseCollation, partitions,
    triggerTree !== partitions && triggerTree, partitionTriggers && [...partitionTriggers],
    expressions.map(column => generationInputs.get(column.name)),
    [...facts.indexIds], [...facts.keyIds], [...facts.checkIds], [...facts.foreignIds], [...triggers].map(([name, { native, meta }]) => [name, native.oid, meta]),
    [...policies].map(([name, policy]) => [name, policy.native, policy.columns, policy.external]), [...identities],
    [...enumTypes], [...enumColumns].map(([name, field]) => [name, field.typeOid]), [...enumReferences], [...references], [...indexTraits], [...serials]]);
  return { facts, sql: tableName(table), entries, columns, enumColumns, enumReferences, references, indexTraits, identities, serials, indexes, constraints, triggers, policies,
    dependencies, generationInputs, order, stamp, databaseCollation, partitions, triggerTree, partitionTriggers };
}

type Snapshot = Awaited<ReturnType<typeof readSnapshot>>;
const rootDefaults = (snapshot: Snapshot, names: Iterable<string>) =>
  new Map([...names].map(name => [name, snapshot.columns.get(name)?.defaultExpression ?? null]));

export function postgresStructureCheck(snapshot: Snapshot, name: string): PostgresPartitionMember['checks'][number] | null {
  const constraint = snapshot.facts.output.constraints.find(item => item.name === name && item.kind === 'c');
  return constraint?.check ? [name, constraint.definition, constraint.validated, constraint.check.comment ?? null] : null;
}

export function postgresStructureIndex(snapshot: Snapshot, name: string): PostgresPartitionMember['indexes'][number] | null {
  const index = snapshot.indexes.get(name);
  return index ? [name, index.unique, index.definition, index.comment, snapshot.indexTraits.get(name)!.usesDatabaseCollation] : null;
}

const partitionIndexScope = ({ facts, triggerTree }: Snapshot) => triggerTree ??
  [{ oid: facts.oid, parent: '0', key: null, schema: facts.output.schema, name: facts.output.name }];

/** 以来源外键的目录身份选择目标父表。只替换目录确认的引用位置，保留字段列表、动作和验证状态。 */
function projectForeignTargets(snapshot: Snapshot, bindings?: ReadonlyMap<string, string>, pending?: ReadonlyMap<string, string>) {
  const redirected = new Map<string, RedirectedParent>();
  if (!bindings?.size) return { snapshot, redirected };
  const constraints = new Map(snapshot.constraints), entries = new Map(snapshot.entries);
  for (const item of snapshot.facts.output.constraints) {
    const constraint = constraints.get(item.name);
    if (!item.foreign || !constraint || constraint.self) continue;
    const source = qualified(item.foreign.schema, item.foreign.table), target = bindings.get(source);
    const requiresPartition = pending?.has(source);
    if (!target || target === source && !requiresPartition) continue;
    redirected.set(item.name, { source, target, original: entries.get(id('constraint', item.name))!.value,
      ...(requiresPartition ? { requiresPartition: true } : {}),
      blocked: constraint.reference ? undefined : '无法核对外键父表在来源定义中的引用位置' });
    if (!constraint.reference) continue;
    const projected = { ...constraint, reference: { ...constraint.reference, ...postgresRelationName(target) } };
    constraints.set(item.name, projected);
    addConstraintEntry(entries, projected, snapshot.indexes.values());
  }
  return { snapshot: redirected.size ? { ...snapshot, constraints, entries, stamp: digest([snapshot.stamp, [...redirected]]) } : snapshot, redirected };
}

const dropDependencyLabel = ({ category, name }: PostgresColumnDropEffects['required'][number]) =>
  ({ column: '生成列', constraint: '约束', index: '索引' })[category] + ' ' + name;
const isPartitionKeyConstraint = (kind: string | undefined): kind is PostgresPartitionConstraintKind =>
  kind === 'p' || kind === 'u' || kind === 'f';

function partitionIndexBlocked(name: string, source: Snapshot, target: Snapshot) {
  const before = target.indexTraits.get(name), after = source.indexTraits.get(name);
  if (before?.attached || after?.attached) return '附属索引需从所属父索引同步';
  if ((target.indexes.has(name) && !before?.portable) || (source.indexes.has(name) && !after?.portable))
    return '分区索引包含扩展依赖或特殊存储设置';
  const current = target.indexes.get(name), desired = source.indexes.get(name);
  if (after?.usesDatabaseCollation && source.databaseCollation !== target.databaseCollation &&
      (current?.definition !== desired?.definition || current?.unique !== desired?.unique)) return '两端数据库默认排序规则不同';
}

/** 对分区父表开放 PostgreSQL 能递归重建且能完整回读的变更。 */
function partitionAttributeBlocked(entry: Entry, source: Snapshot, target: Snapshot) {
  const { category, name } = entry;
  if (!target.partitions?.[0].owned) return '目标需要有修改权限的声明式分区父表';
  const left = source.columns.get(name), right = target.columns.get(name);
  // 新增字段保留子分区的独立触发器。其它字段与约束变化沿用原门槛。
  const preservesLocalTriggers = category === 'column' && !!left && !right;
  if (target.partitions.some(part => !part.owned || part.issue && !(part.localTriggerOnly && preservesLocalTriggers)))
    return '目标分区树含需单独处理的关系或本地定义';
  if (category === 'table-comment' || category === 'column-comment') return;
  const identity = left?.identity || right?.identity;
  if ((category === 'identity' || identity && ['column', 'default', 'nullability'].includes(category)) &&
      !target.facts.output.identityStamp) return '分区父表的标识列同步需要目标 PostgreSQL 17 或更新版本和管理权限';
  if (category === 'identity') {
    if (source.serials.has(name) || target.serials.has(name)) return '分区表的传统自增与标识列转换需单独处理';
    if (left?.identity && !right?.identity && target.partitions.some(part => part.defaults.some(([column]) => column === name)))
      return '启用标识列前需要先处理子分区本地默认值';
    return;
  }
  if (category === 'column') {
    if (!left) return '删除已有分区字段需单独处理';
    if (source.serials.has(name) || target.serials.has(name)) return '分区表的传统自增字段需单独处理';
    if (right && identity) return '变更已存在的标识列类型需单独处理';
    if (right && target.partitions.some(part => part.keyFields.includes(name))) return '此字段参与目标分区键或子分区键';
    if (right && !postgresStructureTypeChange(left, right)) return '此分区字段类型或排序规则变更需单独处理';
    return;
  }
  if (category === 'default' || category === 'nullability') {
    if (source.serials.has(name) || target.serials.has(name)) return '分区表的传统自增字段需单独处理';
    return;
  }
  if (category === 'constraint') {
    const constraints = [source, target].flatMap(side => side.facts.output.constraints.filter(item => item.name === name && !item.inherited));
    if (constraints.some(item => item.kind === 'c' ? !item.check?.enforced || item.check.noInherit
      : !isPartitionKeyConstraint(item.kind) || item.kind === 'f' && !item.foreign?.enforced))
      return '分区父表支持生效的 CHECK、主键、唯一键和外键约束';
    const wanted = source.constraints.get(name);
    if (wanted?.kind === 'f' && !wanted.validated && (target.facts.output.serverVersion ?? 0) < 180000)
      return '分区父表的未验证外键需要目标 PostgreSQL 18 或更新版本';
    if (target.partitions.some(part => part.checks.some(([constraint]) => constraint === name)))
      return '目标子分区已有同名的本地 CHECK';
    return;
  }
  if (category === 'index') return partitionIndexBlocked(name, source, target);
  return browseOnly;
}

function blocked(entry: Entry, source: Snapshot, target: Snapshot, removal?: PostgresColumnDropEffects, withTriggerParent = false) {
  const { category, name } = entry;
  // PostgreSQL 以访问入口决定策略。父表、中间分区和叶分区都可独立同步自己的目录。
  if (isRowSecurity(category)) {
    if (!target.facts.output.policyStamp) return '目标需要有管理行级安全权限的表';
    return category === 'policy' ? postgresStructurePolicyBlocked(source.policies.get(name), target.policies.get(name)) : undefined;
  }
  if (category === 'trigger') {
    const output = target.facts.output;
    // 触发器增删改及启停沿用关系所有者检查，子分区无需有字段结构修改权限。
    if (!output.policyStamp || output.kind === 'r' && !output.editStamp && !output.partitionBound)
      return '目标需要有管理触发器权限的普通表或声明式分区';
    if ([source.facts.output, output].some(side => side.partitionBound && (side.serverVersion ?? 0) < 130000))
      return '子分区触发器同步需要 PostgreSQL 13 或更新版本的派生关系目录';
    if (output.triggers?.some(trigger => trigger.name === name && trigger.internal)) return '目标已有同名内部触发器';
    const sourceTrigger = source.triggers.get(name), targetTrigger = target.triggers.get(name);
    const problem = postgresStructureTriggerBlocked(sourceTrigger, targetTrigger, output.serverVersion ?? 0, withTriggerParent);
    if (problem || targetTrigger?.native.inherited || output.kind !== 'p') return problem;
    if (!target.triggerTree?.length || target.triggerTree.some(part => !part.owned || part.issue && !part.localTriggerOnly))
      return '目标分区树含需单独处理的关系或本地定义';
    return postgresPartitionTriggerBlocked(target.triggerTree, target.partitionTriggers, name, targetTrigger, sourceTrigger, output.serverVersion ?? 0);
  }
  const left = source.columns.get(name), right = target.columns.get(name);
  const leftEnum = source.enumColumns.get(name), rightEnum = target.enumColumns.get(name);
  const leftSerial = source.serials.get(name), rightSerial = target.serials.get(name);
  if (target.facts.output.partitionBound && category === 'constraint') {
    const checks = [source, target].flatMap(side => side.facts.output.constraints.filter(item => item.name === name));
    if (checks.some(item => item.inherited)) return '继承约束需从所属父表修改';
    if (checks.some(item => item.kind !== 'c' || !item.check?.enforced || item.check.noInherit))
      return '子分区支持独立且生效的 CHECK 约束';
    if (!target.facts.output.policyStamp) return '目标需要有修改子分区的权限';
    if (target.facts.output.kind === 'p' && (!target.triggerTree ||
        target.triggerTree.some(part => !part.owned || part.issue && !part.localTriggerOnly)))
      return '目标子分区树含需单独处理的关系或本地定义';
    if (target.triggerTree?.some(part => part.checks.some(([constraint]) => constraint === name)))
      return '目标下级分区已有同名的本地 CHECK';
  } else if (target.facts.output.partitionBound && category === 'index') {
    if (!target.facts.output.policyStamp) return '目标需要有修改子分区的权限';
    if (target.facts.output.kind === 'p' && (!target.triggerTree ||
        target.triggerTree.some(part => !part.owned || part.issue && !part.localTriggerOnly)))
      return '目标子分区树含需单独处理的关系或本地定义';
    const problem = partitionIndexBlocked(name, source, target);
    if (problem) return problem;
  } else if (target.facts.output.partitionBound && isLocalAttribute(category)) {
    if (!target.facts.output.policyStamp) return '目标需要有修改子分区的权限';
    if (target.facts.output.kind === 'p' && !target.triggerTree) return '目标子分区目录未能完整读取';
    if (category !== 'table-comment' && (!left || !right)) return '本地属性同步需要两侧已有对应字段';
    // 直接写入子分区使用自己的默认值。继承的标识、生成列和自增序列仍由父表结构管理。
    if (category === 'default' && (left?.identity || right?.identity || left?.generation || right?.generation ||
        leftSerial || rightSerial || left?.collation !== right?.collation))
      return '本地默认值需要排序规则兼容的普通字段';
  } else if (target.facts.output.kind === 'p') {
    const problem = partitionAttributeBlocked(entry, source, target);
    if (problem) return problem;
  } else if (!target.facts.output.editStamp || target.facts.output.kind !== 'r') return '目标需要有结构修改权限的普通表';
  const serialBlocked = leftSerial?.persistence === 'u' && (target.facts.output.serverVersion ?? 0) < 150000
    ? '非日志序列需要目标 PostgreSQL 15 或更新版本' : undefined;
  if (category === 'identity') {
    const from = source.identities.get(name), to = target.identities.get(name);
    if (!left || !right || left.type !== right.type || left.generation || right.generation)
      return '标识属性同步需要两侧同类型的非生成整数列';
    if ((left.identity && !from) || (right.identity && !to) || !target.facts.output.identityStamp)
      return '无法核对标识序列或目标管理权限';
    if ((from && from.fieldType !== from.settings.type) || (to && to.fieldType !== to.settings.type) ||
        (from && to && from.fieldType !== to.fieldType))
      return '标识列或序列的数据类型不同';
    if (from && !to && !rightSerial?.canManage && right.defaultExpression && containsPostgresSequenceCall(right.defaultExpression))
      return '目标字段由独立序列生成，需先核对原序列';
    return undefined;
  }
  if (category === 'column') {
    if (!left) {
      if (!removal) return '删除字段及其依赖需单独核对';
      if (removal.blocked.length) return '删除字段依赖范围外对象：' + removal.blocked.join('、');
      // 用户触发器可以在函数体动态读取 NEW 或 OLD，依赖目录无法证明删列后仍能运行。
      if (target.facts.output.triggers?.some(trigger => !trigger.internal)) return '删除字段前需核对目标用户触发器';
      return undefined;
    }
    if (right && (leftEnum || rightEnum) && !compatiblePostgresTransferEnums(leftEnum, rightEnum))
      return '两侧字段的枚举类型或成员顺序不兼容';
    if (left.generation || right?.generation) {
      const generation = postgresStructureGenerationChange(left, right);
      if (!generation) return '此生成方式、类型或排序规则变更需单独核对';
      if ((target.facts.output.serverVersion ?? 0) < generation.minVersion)
        return '此生成列操作需要目标 PostgreSQL ' + generation.minVersion / 10000 + ' 或更新版本';
    } else if (right && !postgresStructureTypeChange(left, right)) return '此字段类型或排序规则变更需单独核对';
    if (left.identity || right?.identity) {
      const sequence = source.identities.get(name);
      if (right || !sequence || sequence.settings.type !== sequence.fieldType || !target.facts.output.identityStamp)
        return '标识字段类型或关联序列需单独核对';
    }
    if (!right && leftSerial) return serialBlocked;
    if (left.defaultExpression && containsPostgresSequenceCall(left.defaultExpression))
      return '源字段依赖独立序列';
    if (!source.dependencies.has(id('column', name))) return dependencyError;
  }
  if (category === 'default' || category === 'nullability') {
    if (!left || !right) return browseOnly;
    if (category === 'default' && leftSerial && rightSerial) {
      if (left.type !== right.type) return '自增序列同步需要两侧相同的整数类型';
      if (!rightSerial.canManage) return '目标需要有自增序列管理权限';
      return serialBlocked;
    }
    if (category === 'default' && leftSerial && !rightSerial && left.type === right.type && !right.generation &&
        (!right.identity || target.identities.has(name)) &&
        !(right.defaultExpression && containsPostgresSequenceCall(right.defaultExpression)))
      return serialBlocked;
    const detachSerial = rightSerial && left.type === right.type && !left.generation;
    if (category === 'default' && detachSerial && !rightSerial.canManage) return '目标需要有自增序列管理权限';
    if ((category === 'default' || !leftSerial) && left.defaultExpression && containsPostgresSequenceCall(left.defaultExpression) ||
        !detachSerial && right.defaultExpression && containsPostgresSequenceCall(right.defaultExpression))
      return '字段由生成表达式或序列管理';
    if (category === 'default') {
      if (left.generation || (right.generation && (
          postgresStructureGenerationChange(left, right)?.operation !== 'detach' || (target.facts.output.serverVersion ?? 0) < 130000)))
        return '字段由生成表达式管理';
      if (left.defaultExpression !== null && (leftEnum || rightEnum) && !compatiblePostgresTransferEnums(leftEnum, rightEnum))
        return '两侧字段的枚举类型或成员顺序不兼容';
      if (left.defaultExpression !== null && !source.dependencies.has(id('column', name))) return dependencyError;
    }
  }
  if (category === 'column' || category === 'default') {
    if (left?.collation === 'pg_catalog."default"' && source.databaseCollation !== target.databaseCollation) return '两端数据库默认排序规则不同';
  }
  if (category === 'constraint' || category === 'index') {
    if (source.entries.has(id(category, name)) && !source.dependencies.has(id(category, name))) return dependencyError;
    if (category === 'index') {
      const indexes = [source, target].flatMap(snapshot => snapshot.facts.output.indexes.filter(index => index.name === name));
      if (indexes.some(index => index.constraint || !index.valid || !index.ready || index.replicaIdentity))
        return '索引属于约束、复制标识或尚未就绪';
    }
    if (category === 'constraint' && [source, target].some(snapshot => snapshot.facts.output.constraints.some(item => item.name === name && item.inherited)))
      return '继承约束需从所属父表修改';
    if (category === 'constraint') {
      if (source.facts.output.indexes.some(index => index.constraint === name && !source.dependencies.has(id('index', index.name))))
        return dependencyError;
      if ([source, target].some(snapshot => snapshot.facts.output.indexes.some(index =>
        index.constraint === name && (!index.valid || !index.ready || index.replicaIdentity)))) return '约束关联复制标识或尚未就绪的索引';
    }
  }
  return ['column', 'default', 'nullability', 'column-comment', 'constraint', 'index', 'table-comment'].includes(category) ? undefined : browseOnly;

}

/** 配对前按两端真实声明记录属性。执行预览时仍由当前目录重建全部候选。 */
function renameAttributes(side: Snapshot, name: string, primaryColumns?: ReadonlySet<string>): PostgresRenameColumnAttributes {
  const column = side.columns.get(name)!;
  const { defaultExpression, nullable, comment } = column;
  const sequence = side.serials.has(name) || defaultExpression !== null && containsPostgresSequenceCall(defaultExpression);
  const collation = column.collation === 'pg_catalog."default"' ? side.databaseCollation : null;
  const family = !sequence && postgresStructureTypeChange(column, column)?.family;
  const portableDefault = !column.identity && !column.generation && !sequence &&
    (defaultExpression === null || side.dependencies.has(id('column', name)));
  return { type: column.type, defaultExpression, nullable, comment,
    ...(family ? { typeBinding: digest([family, column.collation, collation]) } : {}),
    ...(portableDefault ? { defaultSignature: digest([side.entries.get(id('column', name))!.signature, collation]) } : {}),
    ...(column.identity || primaryColumns?.has(name) ? { requiresNotNull: true } : {}) };
}

function comparison(source: Snapshot, target: Snapshot, drops: ReadonlyMap<string, PostgresColumnDropEffects>,
  redirected: ReadonlyMap<string, RedirectedParent>, withTriggerParent: boolean): PostgresStructureComparison {
  const differences: PostgresStructureDifference[] = [];
  const primaryColumns = new Set(target.facts.output.constraints.flatMap(item => item.kind === 'p' ? item.keyColumns ?? [] : []));
  for (const key of new Set([...source.entries.keys(), ...target.entries.keys()])) {
    const left = source.entries.get(key), right = target.entries.get(key), entry = (left ?? right)!;
    const reference = entry.category === 'constraint' ? redirected.get(entry.name) : undefined;
    if (left?.signature === right?.signature && !reference?.blocked && !reference?.requiresPartition) continue;
    if (columnCategories.has(entry.category) && (!source.columns.has(entry.name) || !target.columns.has(entry.name))) continue;
    const drop = entry.category === 'column' && !left ? drops.get(entry.name) : undefined;
    const problem = reference?.blocked ?? blocked(entry, source, target, drop, withTriggerParent);
    const from = source.triggers.get(entry.name), to = target.triggers.get(entry.name);
    const requiresTriggerParent = !problem && entry.category === 'trigger' && from?.native.inherited && to?.native.inherited &&
      !postgresTriggerCloneDefinitionMatches(from, to);
    const detail = (side: Snapshot, item?: Entry) => item && entry.category === 'column' && (!left || !right)
      ? [item.value, ...[...columnCategories].flatMap(category => {
        const property = side.entries.get(JSON.stringify([category, entry.name]));
        return property ? [property.category === 'default' ? 'DEFAULT ' + property.value : property.value] : [];
      })].join('\n') : item?.value;
    differences.push({ id: key, category: entry.category, name: entry.name, source: reference?.original ?? detail(source, left), target: detail(target, right),
      ...(target.facts.output.editStamp && entry.category === 'column' && (!left || !right) ? {
        renameAttributes: renameAttributes(left ? source : target, entry.name, left ? undefined : primaryColumns),
      } : {}),
      foreignBinding: reference && { source: reference.source, target: reference.target,
        ...(reference.requiresPartition ? { requiresPartition: true } : {}) },
      ...(requiresTriggerParent ? { requiresTriggerParent: true as const } : {}),
      blocked: problem, removal: drop && {
        name: entry.name, required: drop.required.map(dropDependencyLabel), implicit: drop.implicit,
      } });
  }
  const byId = new Map(differences.map(diff => [diff.id, diff]));
  for (const difference of differences) {
    if (!difference.removal || difference.blocked) continue;
    const unavailable = drops.get(difference.name)!.required.filter(item => {
      const dependency = byId.get(id(item.category, item.name));
      return !dependency || dependency.blocked;
    });
    if (unavailable.length) difference.blocked = '删除字段依赖当前不可同步的对象：' + unavailable.map(dropDependencyLabel).join('、');
  }
  const shared = (a: Snapshot, b: Snapshot) => a.order.filter(name => b.columns.has(name));
  if (JSON.stringify(shared(source, target)) !== JSON.stringify(shared(target, source)))
    differences.push({ id: id('column-order', ''), category: 'column-order', name: '',
      source: source.order.join('、'), target: target.order.join('、'), blocked: '字段顺序需单独核对' });
  if (source.partitions && target.partitions) {
    const required = [...new Set([...source.order, ...target.order])].flatMap(name => {
      const categories = source.columns.has(name) && target.columns.has(name) ? ['column', 'default', 'nullability', 'identity'] as const : ['column'] as const;
      return categories.flatMap(category => {
        const key = id(category, name);
        return source.entries.get(key)?.signature === target.entries.get(key)?.signature ? [] : [{ id: key, category, name }];
      });
    });
    const issue = source.databaseCollation !== target.databaseCollation ? '两端数据库默认排序规则不同' :
      required.some(field => byId.get(field.id)?.blocked !== undefined || !byId.has(field.id)) ? '补建分区前需核对不可同步的父表字段差异' : undefined;
    for (const partition of postgresPartitionDifferences(source.partitions, target.partitions, issue)) {
      if (required.length && !partition.blocked) partition.partitionFields = required;
      differences.push(partition);
    }
  } else if (source.facts.output.kind === 'p' && !source.facts.output.partitionBound &&
      target.facts.output.kind === 'p' && !target.facts.output.partitionBound) {
    differences.push({ id: id('partition', ''), category: 'partition', name: '分区目录', blocked: '分区树目录不完整或超过同步预算' });
  }
  const partitionPolicyScope = (target.facts.output.kind === 'p' || !!target.facts.output.partitionBound) &&
    differences.some(item => isRowSecurity(item.category));
  return { stamp: digest([source.stamp, target.stamp, [...drops]]), differences,
    ...(target.facts.output.editStamp ? { canRenameColumns: true as const } : {}),
    ...(partitionPolicyScope ? { partitionPolicyScope: true as const } : {}) };
}

/** 同步执行在目标锁内重读目录。来源保持独立读快照，两个连接别名不能同步同一物理表。 */
export async function readPostgresStructurePair(source: PostgresConnection, target: PostgresConnection,
  input: PostgresStructureCompareInput, writing: boolean, check: () => void) {
  const bindings = input.tablePairs && postgresStructurePairBindings(input.tablePairs);
  if (bindings && bindings.get(tableName(input.source.table)) !== tableName(input.target.table))
    throw Error('当前表配对与多表清单不一致');
  await startPostgresStructureTransactions(source, target, writing);
  if (writing) await source.query('LOCK TABLE ONLY ' + tableName(input.source.table) + ' IN ACCESS SHARE MODE', undefined, small());
  if (source.database === target.database && tableName(input.source.table) === tableName(input.target.table))
    await assertDistinctPostgresRelations(source, target);
  check();
  if (writing) {
    await target.query('LOCK TABLE ' + tableName(input.target.table) + ' IN ACCESS EXCLUSIVE MODE', undefined, small());
    await target.query("SET LOCAL statement_timeout = '120s'", undefined, small());
  }
  return readPostgresStructureSnapshots(source, target, input.source.table, input.target.table, check, bindings,
    bindings && { creating: input.createTablePairs ?? [] });
}

export async function startPostgresStructureTransactions(source: PostgresConnection, target: PostgresConnection, writing: boolean) {
  await startPostgresDdl(source, true);
  await source.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ', undefined, small());
  await startPostgresDdl(target, !writing);
  await target.query('SET TRANSACTION ISOLATION LEVEL ' + (writing ? 'READ COMMITTED' : 'REPEATABLE READ'), undefined, small());
  for (const connection of [source, target]) {
    await connection.query('SET LOCAL quote_all_identifiers = off', undefined, small());
    // 分区边界反编译受会话时区、日期及间隔格式影响。两侧用相同格式比较目录。
    await connection.query(`SELECT pg_catalog.set_config('TimeZone', 'UTC', true),
      pg_catalog.set_config('DateStyle', 'ISO, YMD', true), pg_catalog.set_config('IntervalStyle', 'iso_8601', true)`, undefined, small());
  }
}

export async function readPostgresStructureSnapshots(source: PostgresConnection, target: PostgresConnection,
  leftTable: string, rightTable: string, check: () => void, bindings?: ReadonlyMap<string, string>,
  partitionContext?: { creating: readonly PostgresStructureTablePair[] } | { pending: ReadonlyMap<string, string> }) {
  // 两端连接独立。等目录读取都结束后再处理错误，避免回滚与另一端正在读取的查询交错。
  const [origin, destination] = await Promise.allSettled([readSnapshot(source, leftTable), readSnapshot(target, rightTable)]);
  if (origin.status === 'rejected') throw origin.reason;
  if (destination.status === 'rejected') throw destination.reason;
  check();
  let projected = bindings;
  let pending = partitionContext && 'pending' in partitionContext ? partitionContext.pending : undefined;
  if (bindings && partitionContext && 'creating' in partitionContext) {
    // 单表比较仅解析涉及的分区树；已有分区树按实际边界核对，待建树沿用批次的目标命名规则。
    const references = origin.value.facts.output.constraints.flatMap(({ foreign, inherited }) => foreign && !inherited
      ? [qualified(foreign.schema, foreign.table)] : []);
    const { creating } = partitionContext;
    const partitions = await preparePostgresTransferPartitionBatch(source, target, creating, check, references);
    const pendingParts = [...partitions.values()].flatMap(plan => plan.bindings);
    const explicit = pendingParts.length ? postgresStructurePairBindings([
      ...[...bindings].map(([source, target]) => ({ source, target })), ...pendingParts,
    ]) : bindings;
    const paired = await readPostgresPairedPartitions(source, target, explicit, creating, check, references);
    projected = new Map([...explicit, ...paired.existing, ...paired.pending]);
    pending = paired.pending;
  }
  const { snapshot: left, redirected } = projectForeignTargets(origin.value, projected, pending);
  const right = destination.value;
  const drops = await readPostgresColumnDropEffects(target, right.facts.oid,
    right.facts.output.editStamp ? right.order.filter(name => !left.columns.has(name)) : []);
  check();
  return { left, right, drops, report: comparison(left, right, drops, redirected, (bindings?.size ?? 0) > 1) };
}

const comment = (object: string, value: string | null) => 'COMMENT ON ' + object + ' IS ' + (value === null ? 'NULL' : postgresDdlLiteral(value));
type ForeignSignature = { schema: string; name: string; fields: string[] };
type ForeignParent = { oid?: string; indexes: string[]; stamp?: string; afterKeys?: ForeignSignature };
export type PostgresStructureBatchParents = {
  keys(table: string, sourceTable: string): Promise<{ oid?: string; keys: string[][] } | undefined>;
};
const matchesForeignFields = (key: string[], fields: string[]) => key.length === fields.length && key.every(name => fields.includes(name));

/** 先预规划明确勾选的分区差异，供整批外键核对实际将建立的子分区。 */
export function preparePostgresStructurePartitionSync(source: PostgresConnection, target: PostgresConnection,
  pair: Awaited<ReturnType<typeof readPostgresStructurePair>>, selected: readonly string[], check: () => void,
  edits?: ReadonlyMap<string, PostgresPartitionAttributeEdits>) {
  const { left, right, report } = pair;
  const choices = new Set(selected);
  const addition = report.differences.find(diff => diff.category === 'partition' && !diff.blocked && choices.has(diff.id));
  if (left.partitions && right.partitions && addition) {
    const required = addition.partitionFields ?? [];
    const missing = required.filter(field => !choices.has(field.id));
    if (missing.length) throw Error(postgresStructureCompareZh.partitionFields + '：' + missing.map(field =>
      postgresStructureCompareZh.categories[field.category] + ' ' + field.name).join('、'));
    const defaults = left.order.filter(name => {
      const field = left.columns.get(name)!;
      return !field.identity && !field.generation;
    });
    const inherited = new Set(defaults.filter(name => {
      const before = right.columns.get(name);
      return !before || !!before.identity;
    }));
    const converted = new Set(required.filter(field => field.category === 'column' && !inherited.has(field.name)).map(field => field.name));
    const rootTriggerEdits = new Map(report.differences.flatMap(diff =>
      diff.category === 'trigger' && !diff.blocked && choices.has(diff.id) ?
        [[diff.name, !!((left.triggers.get(diff.name)?.native.eventBits ?? 0) & 1)] as const] : []));
    return preparePostgresPartitionAdditions(source, target, right.sql, left.partitions, right.partitions, choices, check,
      right.partitionTriggers, rootTriggerEdits, { source: rootDefaults(left, defaults), target: rootDefaults(right, defaults),
        inherited, converted, portable: new Set(defaults.filter(name => left.dependencies.has(id('column', name)))), edits,
        changesParentFields: !!required.length });
  }
}

/** 目标投影只改变所选差异，未选定义也在提交前核对。解除依赖、字段变更、键与外键按顺序执行。 */
export async function preparePostgresStructureSync(sourceConnection: PostgresConnection, target: PostgresConnection,
  pair: Awaited<ReturnType<typeof readPostgresStructurePair>> & { columnPairs?: readonly PostgresStructureColumnPair[] },
  selected: readonly string[], check: () => void, batch?: PostgresStructureBatchParents, plannedPartitions?: PostgresPartitionAdditionPlan,
  inherited: { fields?: ReadonlySet<string>; triggers?: ReadonlySet<string>; coordinated?: ReadonlySet<string>;
    cloneEdits?: ReadonlyMap<string, ReadonlyMap<string, PostgresPartitionTriggerOverride>>;
    fieldTypes?: ReadonlyMap<string, string>; checks?: ReadonlySet<string>; attachedIndexes?: ReadonlySet<string>;
    addsDescendants?: boolean; partitionAttributes?: ReadonlyMap<string, PostgresPartitionAttributeEdits> } = {}) {
  const { left, right, drops, report } = pair;
  if (pair.columnPairs?.length) {
    const pairs = pair.columnPairs;
    const selectedNames = new Set(selected);
    if (!right.facts.output.editStamp ||
        pairs.some(pair => !selectedNames.has(postgresStructureColumnDifferenceId(pair.source)) ||
          !postgresStructureColumnPairAvailable(pair, left.columns, right.columns)))
      throw Error('异名字段配对已失效，请重新比较');
    // 预检读目标旧列。写入阶段先改名，再用新标识符修改类型和其它属性。
    const attributes = new Map(postgresStructureRenameDifferences(report.differences, pairs).map(item => [item.id, item]));
    const renames = new Set(pairs.map(pair => postgresStructureColumnDifferenceId(pair.source)));
    const names = new Map(pairs.map(({ source, target }) => [target, source]));
    const originals = new Map(pairs.map(({ source, target }) => [source, target]));
    const finalColumns = new Map(right.facts.output.columns.map(column => {
      const name = names.get(column.name) ?? column.name;
      return [name, { ...column, name }];
    }));
    const steps: { sql: string; phase: number }[] = pairs.map(pair => ({ sql: postgresRenameColumnSql(right.sql, pair.target, pair.source), phase: phase.baseColumn }));
    const conversions: PostgresStructureConversionCheck[] = [];
    const convertedDefaults = new Map<string, PostgresStructureConversionCheck>();
    for (const key of selected) {
      if (renames.has(key)) continue;
      const attribute = attributes.get(key);
      if (!attribute || attribute.blocked) throw Error('所选改名属性不可同步' + (attribute?.blocked ? '：' + attribute.blocked : '，请重新比较'));
      if (attribute.requiresRenameType && !selectedNames.has(attribute.requiresRenameType))
        throw Error(postgresStructureCompareZh.renameDefaultRequiresType + ' ' + attribute.name);
      const { name, category } = attribute;
      const source = left.columns.get(name)!, column = finalColumns.get(name)!;
      const alter = 'ALTER TABLE ONLY ' + right.sql + ' ALTER COLUMN ' + quote(name);
      if (category === 'column-type') {
        const oldName = originals.get(name)!, before = right.columns.get(oldName)!;
        const change = postgresStructureTypeChange(source, before);
        if (!change) throw Error('字段类型无法同步：' + name);
        const conversion: PostgresStructureConversionCheck = { name, field: quote(oldName), change };
        const add = (sql: string) => steps.push({ phase: phase.renameType, sql: alter + sql });
        const replaceDefault = selectedNames.has(id('default', name));
        if (before.defaultExpression !== null) {
          if (replaceDefault) add(' DROP DEFAULT');
          else if (isPostgresStructureConstant(before.defaultExpression)) {
            conversion.retainedDefault = before.defaultExpression;
            convertedDefaults.set(name, conversion);
            add(' DROP DEFAULT');
          } else if (change.invalid) throw Error('目标原默认值为表达式，请同批同步默认值：' + name);
        }
        add(' TYPE ' + change.desired + (source.collation ? ' COLLATE ' + source.collation : '') + ` USING ${quote(name)}::${change.desired}`);
        if (conversion.retainedDefault !== undefined)
          add(` SET DEFAULT ((${conversion.retainedDefault})::${change.current})`);
        if (replaceDefault && source.defaultExpression !== null && isPostgresStructureConstant(source.defaultExpression))
          convertedDefaults.set(name, { ...conversion, change: { ...change, current: change.desired }, retainedDefault: source.defaultExpression });
        conversions.push(conversion);
        column.type = source.type;
      } else if (category === 'nullability') {
        column.nullable = source.nullable;
        steps.push({ phase: phase.columnAttribute, sql: alter + (source.nullable ? ' DROP NOT NULL' : ' SET NOT NULL') });
      } else if (category === 'default') {
        column.defaultExpression = source.defaultExpression;
        if (source.defaultExpression !== null || !selectedNames.has(id('column-type', name)))
          steps.push({ phase: phase.columnAttribute, sql: alter + (source.defaultExpression === null ? ' DROP DEFAULT' : ' SET DEFAULT (' + source.defaultExpression + ')') });
      } else {
        column.comment = source.comment;
        steps.push({ phase: phase.comment, sql: comment('COLUMN ' + right.sql + '.' + quote(name), source.comment) });
      }
    }
    await validatePostgresStructureConversions(target, right.sql, conversions, check);
    steps.sort((a, b) => a.phase - b.phase);
    const statements = steps.map(step => step.sql);
    const columnIdentity = (column: Column) => [column.name, column.position, column.type,
      column.nullable, column.collation, column.comment, column.identity, column.generation,
      ...(convertedDefaults.has(column.name) ? [] : [column.defaultExpression])];
    const expected = [...finalColumns.values()].map(columnIdentity);
    const ids = (facts: Facts) => [facts.indexIds, facts.checkIds, facts.keyIds, facts.foreignIds].map(values => [...values].sort());
    const dependencyShape = async (facts: Facts) => {
      const definitions = await readPostgresStructureDefinitions(target, facts.oid, facts.output);
      const incoming = await target.query(`SELECT c.conrelid::text, c.conname, pg_catalog.pg_get_constraintdef(c.oid), c.convalidated,
        i.relname, pg_catalog.obj_description(c.oid, 'pg_constraint')
        FROM pg_catalog.pg_constraint c LEFT JOIN pg_catalog.pg_class i ON i.oid = c.conindid
        WHERE c.contype = 'f' AND c.confrelid = $1::oid AND c.conrelid <> c.confrelid ORDER BY c.conrelid, c.conname, c.oid`,
      [facts.oid], budget());
      if (incoming.truncated) throw Error('引用目标表的外键目录超过核对范围');
      return digest([facts.output.indexes, facts.output.constraints, definitions.indexes, definitions.constraints, incoming.rows]);
    };
    const stepPhases = steps.map(step => step.phase);
    const firstConversion = stepPhases.indexOf(phase.renameType), lastConversion = stepPhases.lastIndexOf(phase.renameType);
    let beforeConversion: string | undefined, expectedIds = digest(ids(right.facts));
    return { statements, steps,
      stamp: digest([report.stamp, pairs, statements]), generationEdits: [], columnDrops: [], enumPlans: [],
      checkedColumns: conversions.filter(item => item.change.invalid).map(item => item.name),
      serialRelations: [], partitionRelations: [], attachedIndexNames: [],
      async execute(index: number) {
        check();
        if (index === firstConversion) beforeConversion = await dependencyShape(await readPostgresStructureFacts(target, right.sql));
        if ((await target.query(statements[index], undefined, small(), undefined, 'extended')).postgresCommand !==
          (steps[index].phase === phase.comment ? 'COMMENT' : 'ALTER')) throw Error('目标字段改名或属性修改未获确认');
        if (index === lastConversion) {
          // PostgreSQL 转换类型时可能重建目标索引及约束。改名后先留存定义，再确认改类型没有改写依赖语义。
          const converted = await readPostgresStructureFacts(target, right.sql);
          if (await dependencyShape(converted) !== beforeConversion) throw Error('字段类型转换后目标索引或约束定义发生变化');
          expectedIds = digest(ids(converted));
        }
        check();
      },
      async verify() {
        const final = await readPostgresStructureFacts(target, right.sql);
        if (final.oid !== right.facts.oid || final.output.kind !== right.facts.output.kind ||
            digest(final.output.columns.map(columnIdentity)) !== digest(expected) || digest(ids(final)) !== expectedIds)
          throw Error('目标字段位置、属性或依赖身份与重命名预览不一致');
        for (const { name, defaultExpression } of final.output.columns) {
          const conversion = convertedDefaults.get(name);
          if (conversion && (defaultExpression === null || !await verifyPostgresStructureConvertedDefault(target, conversion, defaultExpression)))
            throw Error('字段类型转换后目标默认值不一致：' + name);
        }
        check();
      },
    };
  }
  const inheritedFields = inherited.fields ?? new Set<string>();
  const diffs = new Map(report.differences.map(item => [item.id, item]));
  const entries = selected.map(key => {
    const diff = diffs.get(key);
    if (!diff || diff.blocked) throw Error('所选差异不可同步 ' + (diff?.name ?? ''));
    if (diff.requiresTriggerParent && !inherited.coordinated?.has(diff.name))
      throw Error(postgresStructureCompareZh.requiresTriggerParent + '：' + diff.name);
    return diff;
  });
  if (!batch && entries.some(entry => entry.foreignBinding?.requiresPartition)) throw Error('请将此外键与缺失分区加入同一批次同步');
  const partitions = plannedPartitions ?? await preparePostgresStructurePartitionSync(sourceConnection, target, pair, selected, check,
    inherited.partitionAttributes);
  const parentChanges = right.partitions && entries.some(entry => entry.category !== 'partition' && !isRowSecurity(entry.category))
    ? right.partitions : undefined;
  const attached = !!right.facts.output.partitionBound;
  const attributeTree = parentChanges ?? (partitions || attached && entries.some(entry => isLocalAttribute(entry.category) ||
    entry.category === 'constraint' || entry.category === 'index')
    ? right.triggerTree : undefined);
  // 补建计划核对新增节点，中间分区计划仍需回读既有节点和最终的附属对象。
  const existingPartitions = partitions || inherited.addsDescendants ? new Set(attributeTree?.map(part => part.oid)) : undefined;
  const changedFields = new Set(entries.filter(entry => entry.category === 'column' && right.columns.has(entry.name)).map(entry => entry.name));
  const convertedFields = parentChanges ? changedFields : new Set<string>();
  const convertedAttributes = new Set([...convertedFields, ...(inherited.fieldTypes?.keys() ?? [])]);
  // 启用标识时原默认值须从整棵树解除，移除标识后所选新默认值也由整棵树继承。
  const identityTransitions = new Set(parentChanges ? entries.flatMap(({ category, name }) =>
    category === 'identity' && !!left.identities.get(name) !== !!right.identities.get(name) ? [name] : []) : []);
  const defaultFields = new Set(entries.filter(entry => entry.category === 'default' && !convertedAttributes.has(entry.name) &&
    !identityTransitions.has(entry.name)).map(entry => entry.name));
  for (const part of attributeTree?.slice(1) ?? [])
    for (const name of inherited.partitionAttributes?.get(part.oid)?.defaults.keys() ?? [])
      if (!convertedAttributes.has(name)) defaultFields.add(name);
  const directDefaults = (snapshot: Snapshot) => rootDefaults(snapshot, defaultFields);
  const expectedPartitionState = attributeTree && postgresPartitionAttributeState(attributeTree, directDefaults(right), undefined,
    convertedAttributes, inherited.partitionAttributes);
  const originalTypeDefaults = parentChanges && convertedFields.size
    ? postgresPartitionDefaults(parentChanges, rootDefaults(right, convertedFields)) : undefined;
  const partitionDefaults: ReturnType<typeof preparePostgresPartitionDefaultConversion>[] = [];
  const partitionIndexes = new Map<string, Awaited<ReturnType<typeof preparePostgresPartitionIndex>>>();
  type ConstraintFamily = Awaited<ReturnType<typeof readPostgresPartitionConstraintFamily>>;
  const constraintFamilies = new Map<string, { before?: ConstraintFamily; after?: ConstraintFamily;
    kind?: PostgresPartitionConstraintKind; commentsOnly: boolean; validateInPlace: boolean }>();
  const validateChecks = new Map<string, string>();
  const partitionChecks: Awaited<ReturnType<typeof preparePostgresPartitionCheck>>[] = [];
  check();
  const expected = new Map(right.entries), order = [...right.order];
  const updates: { phase: number; sql: string; foreign?: string }[] = [];
  const add = (phase: number, sql: string, foreign?: string) => updates.push({ phase, sql, foreign });
  const desired = (key: string) => {
    const value = left.entries.get(key);
    if (value) expected.set(key, value);
    else expected.delete(key);
  };
  for (const sql of partitions?.statements ?? []) add(phase.partition, sql);
  // 同批复制叶分区记录时，在写入和外键核对完成后才安装新分区的触发器与策略。
  for (const sql of partitions?.triggerSql ?? []) add(phase.partitionFinalize, sql);
  for (const sql of partitions?.policySql ?? []) add(phase.partitionFinalize, sql);
  const alterOnly = 'ALTER TABLE ONLY ' + right.sql + ' ';
  const alter = parentChanges ? 'ALTER TABLE ' + right.sql + ' ' : alterOnly;
  const newColumns = new Set(entries.filter(entry => entry.category === 'column' && !right.columns.has(entry.name)).map(entry => entry.name));
  const syncedEnums = new Map<string, TransferEnumColumn>();
  for (const { category, name } of entries) {
    const field = left.enumColumns.get(name);
    if (field && (newColumns.has(name) || (category === 'default' && left.entries.has(id('default', name)))))
      syncedEnums.set(name, field);
  }
  const additionOrder = new Map<string, number>();
  // 按来源顺序追加字段。只有尚未新增的公式依赖需要提前。
  for (const name of left.order.filter(name => newColumns.has(name))) {
    for (const input of left.generationInputs.get(name) ?? []) {
      if (newColumns.has(input) && !additionOrder.has(input)) additionOrder.set(input, additionOrder.size);
    }
    if (!additionOrder.has(name)) additionOrder.set(name, additionOrder.size);
  }
  const rank = (entry: PostgresStructureDifference) => entry.category === 'column'
    ? (newColumns.has(entry.name) ? 1 : 0) : entry.category === 'nullability' ? 2 : 3;
  const position = (entry: PostgresStructureDifference) => additionOrder.get(entry.name) ?? left.order.indexOf(entry.name);
  entries.sort((a, b) => rank(a) - rank(b) || (a.category === 'column' && b.category === 'column'
    ? position(a) - position(b) : 0));
  const foreignParents = new Map<string, ForeignParent>();
  const conversions: PostgresStructureConversionCheck[] = [];
  const retainedDefaults = new Map<string, PostgresStructureConversionCheck>();
  const droppedDefaults = new Set<string>();
  const recomputed: Column[] = [];
  const generationEdits: PostgresStructureGenerationEdit[] = [];
  const columnDrops = entries.flatMap(entry => entry.removal ? [entry.removal] : []);
  const selectedIds = new Set(selected);
  const releasedSequences = new Set<string>();
  const expressionFields: { kind: string; name: string; fields: string[] }[] = [];
  const trackEnumFields = (category: 'constraint' | 'index', name: string, backingIndex?: string) => {
    const fields = [...new Set([...(left.enumReferences.get(id(category, name)) ?? []),
      ...(backingIndex ? left.enumReferences.get(id('index', backingIndex)) ?? [] : [])])];
    if (fields.length) expressionFields.push({ kind: category === 'constraint' ? '约束' : '索引', name, fields });
    for (const field of fields) syncedEnums.set(field, left.enumColumns.get(field)!);
  };
  const triggerBindings = new Map<string, { oid?: string; functionOid: string; argsHex: string; fingerprint: string; signature?: string }>();
  const partitionTriggerPlans: ReturnType<typeof preparePostgresPartitionTrigger>[] = [];
  const policyBindings = new Map<string, { oid?: string; roles: string[] }>();
  const newIdentities: StructureIdentity[] = [];
  const newSerials = new Map<string, Awaited<ReturnType<typeof preparePostgresStructureSerial>>>();
  const serialUpdates = new Map<string, Awaited<ReturnType<typeof preparePostgresSerialOptions>>>();
  const detachedSerials = new Map<string, PostgresOwnedSequence>();
  const serialBackfill: { column: string; settings: PostgresOwnedSequence['settings']; label: string }[] = [];
  const addSerial = async (name: string, destination?: Column, replacement?: Awaited<ReturnType<typeof preparePostgresSequenceTransition>>) => {
    const serial = left.serials.get(name)!;
    const plan = await preparePostgresStructureSerial(target, right.sql, right.facts.oid, name, serial, destination, replacement);
    check();
    newSerials.set(name, plan);
    for (const sql of plan.before) add(phase.prepareGeneration, sql);
    return plan;
  };
  const detachSerial = (name: string, serial: PostgresOwnedSequence) => {
    add(phase.sequenceGuard, 'ALTER SEQUENCE ' + serial.name + ' OWNED BY NONE');
    detachedSerials.set(name, serial);
  };
  const identityBindings = new Map<string, { sequence: StructureIdentity['sequence']; verifyAllocation?: () => Promise<void> }>();
  const attachedIdentities = new Map<string, string>();
  const partitionIdentityStarts: { column: string; first: string; increment: string }[] = [];
  const enableForcedSecurity = selectedIds.has(id('row-security', '')) &&
    left.facts.output.rowSecurity && left.facts.output.forceRowSecurity &&
    !(right.facts.output.rowSecurity && right.facts.output.forceRowSecurity);
  for (const { name } of columnDrops) {
    const removal = drops.get(name)!;
    const missing = removal.required.filter(item => !selectedIds.has(id(item.category, item.name)));
    if (missing.length) throw Error('删除字段 ' + name + ' 前请一并选择 ' + missing.map(dropDependencyLabel).join('、'));
    for (const sequence of removal.sequences) releasedSequences.add(sequence);
  }
  for (const { category, name, id: key } of entries) {
    const identifier = name ? quote(name) : '';
    const source = left.columns.get(name), destination = right.columns.get(name);
    desired(key);
    if (category === 'column' && !source) {
      add(destination?.generation ? phase.dropGenerated : phase.dropColumn, alter + 'DROP COLUMN ' + identifier + ' RESTRICT');
      order.splice(order.indexOf(name), 1);
      for (const property of columnCategories) expected.delete(JSON.stringify([property, name]));
    } else if (category === 'column' && source) {
      const generation = postgresStructureGenerationChange(source, destination);
      const formula = generation && generation.operation !== 'detach' ? postgresGenerationFormula(source) : undefined;
      if (generation) {
        generationEdits.push({ name, effect: generation.operation === 'detach' ? 'detach' : generation.mode === 's' ? 'stored' : 'virtual' });
        if (generation.operation === 'detach') add(phase.prepareGeneration, alter + 'ALTER COLUMN ' + identifier + ' DROP EXPRESSION');
        else recomputed.push(source);
      }
      if (!destination) {
        const identity = left.identities.get(name);
        const serial = left.serials.get(name);
        const sequence = serial ? await addSerial(name) : undefined;
        if (identity) newIdentities.push(identity);
        if (serial) serialBackfill.push({ column: name, settings: serial.settings, label: '自增序列' });
        const defaultExpression = sequence?.expression ?? source.defaultExpression;
        add(phase.addColumn, alter + 'ADD COLUMN ' + identifier + ' ' + declaration(source) +
          (identity ? ' ' + postgresStructureIdentitySql(identity) : '') +
          (defaultExpression === null ? '' : ' DEFAULT (' + defaultExpression + ')') + (source.nullable ? '' : ' NOT NULL'));
        for (const sql of sequence?.after ?? []) add(phase.columnAttribute, sql);
        for (const category of columnCategories) desired(JSON.stringify([category, name]));
        order.push(name);
        if (source.comment !== null) add(phase.comment, comment('COLUMN ' + right.sql + '.' + identifier, source.comment));
      } else if (generation?.operation === 'replace') {
        add(phase.generation, alter + 'ALTER COLUMN ' + identifier + ' SET EXPRESSION AS (\n' + formula + '\n)');
      } else if (generation?.operation !== 'detach') {
        const change = postgresStructureTypeChange(source, destination);
        if (!change) throw Error('字段类型无法同步：' + name);
        const conversion: PostgresStructureConversionCheck = { name, field: identifier, change };
        const defaultKey = id('default', name);
        if (parentChanges && originalTypeDefaults) {
          const replaceRoot = selectedIds.has(defaultKey);
          const partition = preparePostgresPartitionDefaultConversion(parentChanges, originalTypeDefaults, conversion, replaceRoot,
            inherited.partitionAttributes);
          if (partition.drop) add(phase.dropDependency, partition.drop);
          for (const sql of partition.restore) add(phase.columnAttribute, sql);
          partitionDefaults.push(partition);
          if (!replaceRoot && destination.defaultExpression !== null)
            retainedDefaults.set(defaultKey, { ...conversion, retainedDefault: destination.defaultExpression });
        } else if (destination.defaultExpression !== null) {
          if (selected.includes(defaultKey)) {
            // 当旧默认值与新声明不兼容时，同批选择的新默认值应直接使用新类型。
            add(phase.dropDependency, alter + 'ALTER COLUMN ' + identifier + ' DROP DEFAULT');
            droppedDefaults.add(name);
          } else if (isPostgresStructureConstant(destination.defaultExpression)) {
            conversion.retainedDefault = destination.defaultExpression;
            retainedDefaults.set(defaultKey, conversion);
            // ALTER TYPE 会重新转换默认表达式。先按原声明求值，保留原精度和长度所形成的值。
            add(phase.dropDependency, alter + 'ALTER COLUMN ' + identifier + ' DROP DEFAULT');
            add(phase.columnAttribute, alter + 'ALTER COLUMN ' + identifier + ` SET DEFAULT ((${destination.defaultExpression})::${change.current})`);
          } else if (change.invalid) throw Error('目标原默认值为表达式，请同批同步默认值：' + name);
        }
        conversions.push(conversion);
        add(phase.baseColumn, alter + 'ALTER COLUMN ' + identifier + ' TYPE ' + change.desired +
          (source.collation ? ' COLLATE ' + source.collation : '') + ` USING ${identifier}::${change.desired}`);
      }
    } else if (category === 'default' && source && destination) {
      const columnKey = id('column', name);
      if (source.type !== destination.type && !selectedIds.has(columnKey) &&
          inherited.fieldTypes?.get(name) !== left.entries.get(columnKey)!.signature)
        throw Error('同步默认值前请同步兼容的字段定义 ' + name);
      if (destination.generation && !selected.includes(id('column', name))) throw Error('请一并选择转为普通字段的生成列 ' + name);
      if (destination.identity && !selectedIds.has(id('identity', name))) throw Error('请一并选择移除标识属性 ' + name);
      if (parentChanges && source.identity && !destination.identity && !identityTransitions.has(name))
        throw Error('请同时选择启用标识属性：' + name);
      const sourceSerial = left.serials.get(name), targetSerial = right.serials.get(name);
      if (sourceSerial && targetSerial) {
        const plan = await preparePostgresSerialOptions(target, right.sql, name, sourceSerial, targetSerial);
        check();
        for (const sql of plan.sql) add(phase.columnAttribute, sql);
        serialUpdates.set(name, plan);
        continue;
      }
      if (targetSerial) {
        if (source.identity && !selectedIds.has(id('identity', name))) throw Error('请同时选择启用标识属性：' + name);
        if (!source.identity) detachSerial(name, targetSerial);
      }
      const oldIdentity = sourceSerial ? right.identities.get(name) : undefined;
      let replacement: Awaited<ReturnType<typeof preparePostgresSequenceTransition>> | undefined;
      if (oldIdentity && sourceSerial) {
        const oldName = qualified(oldIdentity.sequence.schema, oldIdentity.sequence.name);
        await validatePostgresSequenceReplacement(target, oldIdentity.sequence.oid);
        replacement = await preparePostgresSequenceTransition(target, oldName, oldIdentity.sequence.oid,
          right.facts.oid, destination.position, true, sourceSerial.settings.increment);
        add(phase.sequenceGuard, 'ALTER SEQUENCE ' + oldName + ' CACHE ' + oldIdentity.settings.cache);
        add(phase.sequenceGuard, replacement.guard);
      }
      const sequence = sourceSerial ? await addSerial(name, destination, replacement) : undefined;
      const defaultExpression = sequence?.expression ?? source.defaultExpression;
      if (defaultExpression !== null || !droppedDefaults.has(name))
        add(attached ? phase.localDefault : phase.columnAttribute, (identityTransitions.has(name) ? alter : alterOnly) + 'ALTER COLUMN ' + identifier +
          (defaultExpression === null ? ' DROP DEFAULT' : ' SET DEFAULT (' + defaultExpression + ')'));
      for (const sql of sequence?.after ?? []) add(phase.columnAttribute, sql);
    } else if (category === 'nullability' && source) {
      if (source.nullable && destination?.identity && !selectedIds.has(id('identity', name)))
        throw Error('请一并选择移除标识属性 ' + name);
      const relaxingFormula = source.nullable && destination?.generation && selected.includes(id('column', name));
      add(relaxingFormula ? phase.prepareGeneration : phase.columnAttribute,
        alter + 'ALTER COLUMN ' + identifier + (source.nullable ? ' DROP NOT NULL' : ' SET NOT NULL'));
    } else if (category === 'column-comment' && source) {
      add(phase.comment, comment('COLUMN ' + right.sql + '.' + identifier, source.comment));
    } else if (category === 'table-comment') {
      add(phase.comment, comment('TABLE ' + right.sql, left.facts.output.comment));
    } else if (category === 'identity') {
      const previous = right.identities.get(name), after = left.identities.get(name);
      const column = alter + 'ALTER COLUMN ' + identifier + ' ';
      if (!after && previous) {
        if (left.serials.has(name) && !selectedIds.has(id('default', name)))
          throw Error('转换为传统自增前请同时选择自增默认值：' + name);
        await validatePostgresIdentityDetachment(target, previous);
        check();
        add(phase.dropDependency, column + 'DROP IDENTITY');
        releasedSequences.add(previous.sequence.oid);
        continue;
      }
      if (!previous && after && destination) {
        if (destination.nullable && !selectedIds.has(id('nullability', name)))
          throw Error('启用标识列前请一并选择非空设置：' + name);
        if (destination.defaultExpression !== null && !selectedIds.has(id('default', name)))
          throw Error('启用标识列前请一并选择移除原默认值：' + name);
        const oldSerial = right.serials.get(name);
        const previousSerial = oldSerial ? await preparePostgresSequenceTransition(target, oldSerial.name, oldSerial.oid,
          right.facts.oid, destination.position, false, after.settings.increment) : undefined;
        const first = await preparePostgresIdentityAttachment(target, right.sql, right.facts.oid, destination.position, after, previousSerial, !!parentChanges);
        check();
        if (oldSerial && previousSerial) {
          detachSerial(name, oldSerial);
          add(phase.sequenceGuard, previousSerial.guard);
        }
        add(phase.attachIdentity, column + 'ADD ' + postgresStructureIdentitySql(after));
        if (first !== after.settings.start) add(phase.attachIdentity, column + 'RESTART WITH ' + first);
        attachedIdentities.set(name, first);
        if (parentChanges) partitionIdentityStarts.push({ column: name, first, increment: after.settings.increment });
        continue;
      }
      if (!previous || !after) throw Error('未找到原标识列与序列：' + name);
      const options = JSON.stringify(previous.settings) === JSON.stringify(after.settings)
        ? undefined : await preparePostgresIdentityOptions(target, after, previous);
      check();
      identityBindings.set(name, { sequence: previous.sequence, verifyAllocation: options?.verify });
      if (previous.mode !== after.mode)
        add(phase.columnAttribute, column + 'SET GENERATED ' + postgresIdentityMode(after));
      if (options) add(phase.columnAttribute, options.sql);
    } else if (category === 'trigger') {
      const before = right.triggers.get(name), after = left.triggers.get(name);
      if (before?.native.inherited) {
        if (inherited.coordinated?.has(name)) {
          // 父级已核对新定义和克隆身份。局部属性在父级变更后写入。
          add(phase.partitionFinalize, postgresTriggerModeSql(right.sql, name, after!.native.mode));
          add(phase.partitionFinalize, comment('TRIGGER ' + identifier + ' ON ' + right.sql, after!.native.comment));
          continue;
        }
        // 克隆只更新本分区的属性。使用原目录签名核对父触发器、定义和函数绑定。
        const { native, meta } = before;
        triggerBindings.set(name, { oid: native.oid, functionOid: native.functionOid, argsHex: native.argsHex,
          fingerprint: meta!.fingerprint, signature: native.signature });
        if (after!.native.mode !== native.mode) add(phase.trigger, postgresTriggerModeSql(right.sql, name, after!.native.mode));
        if (after!.native.comment !== native.comment)
          add(phase.comment, comment('TRIGGER ' + identifier + ' ON ' + right.sql, after!.native.comment));
        continue;
      }
      const definitionChanged = before?.definitionKey !== after?.definitionKey;
      const family = right.triggerTree && right.partitionTriggers
        ? preparePostgresPartitionTrigger(right.triggerTree, right.partitionTriggers, name, before, after, definitionChanged,
          partitions?.bindings, inherited.cloneEdits?.get(name)) : undefined;
      if (family) {
        partitionTriggerPlans.push(family);
        if (family.guard) add(phase.sequenceGuard, family.guard);
        for (const sql of family.attachedModeStatements) add(phase.partitionFinalize, sql);
      }
      if (!after || family?.rebuild) add(phase.dropDependency, 'DROP TRIGGER ' + identifier + ' ON ' + right.sql + ' RESTRICT');
      if (!after) continue;
      if (definitionChanged) {
        const binding = await bindPostgresStructureTrigger(target, after);
        check();
        triggerBindings.set(name, { oid: family?.rebuild ? undefined : before?.native.oid, functionOid: binding.oid,
          argsHex: binding.argsHex, fingerprint: binding.fingerprint });
        expressionFields.push({ kind: '触发器', name, fields: [...new Set([...binding.draft.updateOf, ...binding.columns])] });
        add(phase.trigger, postgresTriggerDefinitionSql(right.sql, name, binding.draft, !!before && !family?.rebuild));
      } else if (before?.meta) {
        triggerBindings.set(name, { oid: before.native.oid, functionOid: before.native.functionOid,
          argsHex: before.native.argsHex, fingerprint: before.meta.fingerprint });
      }
      // 新增或替换使用 PostgreSQL 原生默认模式，后续语句再恢复来源模式。
      if (family) for (const sql of family.modeStatements) add(phase.trigger, sql);
      else if (after.native.mode !== (definitionChanged ? 'O' : before?.native.mode))
        add(phase.trigger, postgresTriggerModeSql(right.sql, name, after.native.mode));
      if (after.native.comment !== (family?.rebuild ? null : before?.native.comment ?? null))
        add(phase.comment, comment('TRIGGER ' + identifier + ' ON ' + right.sql, after.native.comment));
    } else if (category === 'policy') {
      const before = right.policies.get(name), after = left.policies.get(name);
      const policy = identifier + ' ON ' + right.sql;
      if (!after) {
        add(phase.dropDependency, 'DROP POLICY ' + policy + ' RESTRICT');
        continue;
      }
      if (!after.definition || !target.standardStrings) throw Error('策略定义或字符串模式未核对：' + name);
      const { definition } = after;
      const roles = await bindPostgresPolicyRoles(target, definition.roles);
      check();
      const rebuild = !before || postgresPolicyRequiresReplacement(before.native, definition);
      policyBindings.set(name, { oid: rebuild ? undefined : before.native.oid, roles });
      if (rebuild || before.native.using !== definition.using || before.native.check !== definition.check)
        expressionFields.push({ kind: '策略', name, fields: after.columns });
      if (rebuild) {
        if (before) add(phase.dropDependency, 'DROP POLICY ' + policy + ' RESTRICT');
        add(phase.policy, postgresCreatePolicySql(policy, definition));
      } else {
        const sql = postgresAlterPolicySql(policy, before.native, definition, roles);
        if (sql) add(phase.policy, sql);
      }
      if (after.native.comment !== (rebuild ? null : before.native.comment))
        add(phase.comment, comment('POLICY ' + policy, after.native.comment));
    } else if (category === 'row-security') {
      for (const sql of postgresRowSecuritySql(right.sql, right.facts.output,
        { enabled: left.facts.output.rowSecurity, forced: left.facts.output.forceRowSecurity })) add(phase.rowSecurity, sql);
    } else if (category === 'constraint') {
      const before = right.constraints.get(name), after = left.constraints.get(name);
      const backing = [...left.indexes.values()].find(index => index.constraint === name);
      const oldBacking = [...right.indexes.values()].find(index => index.constraint === name);
      const commentsOnly = !!before && !!after && constraintDefinition(before) === constraintDefinition(after) && before.validated === after.validated &&
        before.foreignTypes === after.foreignTypes && backing?.definition === oldBacking?.definition;
      // 原位验证保留约束身份。字段定义变化时由普通重建流程重新绑定依赖。
      const validateInPlace = !!before && !!after && (after.kind === 'c' || after.kind === 'f') && before.kind === after.kind &&
        !before.validated && after.validated && before.foreignTypes === after.foreignTypes &&
        constraintDefinition(before) === constraintDefinition(after) + ' NOT VALID' &&
        !(right.references.get(key) ?? []).some(field => changedFields.has(field) || inherited.fieldTypes?.has(field));
      const checkTree = (before ?? after)?.kind === 'c' && (!before || before.kind === 'c') && (!after || after.kind === 'c')
        ? parentChanges ?? (attached ? right.triggerTree ?? [{ oid: right.facts.oid }] : undefined) : undefined;
      // 中间分区的独立 CHECK 由该分支向下继承。叶分区的 SQL 仍只作用于自身。
      const alterConstraint = checkTree && right.triggerTree ? 'ALTER TABLE ' + right.sql + ' ' : alter;
      if (checkTree) {
        const changedReferences = (right.references.get(key) ?? []).some(field => changedFields.has(field) || inherited.fieldTypes?.has(field));
        partitionChecks.push(await preparePostgresPartitionCheck(target, name, checkTree, postgresStructureCheck(right, name),
          postgresStructureCheck(left, name), validateInPlace || commentsOnly && !changedReferences));
        check();
      }
      if ((parentChanges && (isPartitionKeyConstraint(before?.kind) || isPartitionKeyConstraint(after?.kind))) ||
          (validateInPlace && after.kind === 'f')) {
        const original = before && isPartitionKeyConstraint(before.kind)
          ? await readPostgresPartitionConstraintFamily(target, right.facts.oid, name, before.kind, parentChanges) : undefined;
        check();
        const kind = after && isPartitionKeyConstraint(after.kind) ? after.kind : undefined;
        const desired = kind && await readPostgresPartitionConstraintFamily(sourceConnection, left.facts.oid, name, kind, left.partitions);
        check();
        constraintFamilies.set(name, { before: original, after: desired, kind, commentsOnly, validateInPlace });
      }
      if (commentsOnly) {
        if (before.comment !== after.comment) add(phase.comment, comment('CONSTRAINT ' + identifier + ' ON ' + right.sql, after.comment));
        if (backing && backing.comment !== oldBacking?.comment)
          add(phase.comment, comment('INDEX ' + qualified(right.facts.output.schema, backing.name), backing.comment));
        continue;
      }
      if (before && !validateInPlace)
        add(before.kind === 'f' ? phase.dropForeignKey : phase.dropDependency, alterConstraint + 'DROP CONSTRAINT ' + identifier + ' RESTRICT');
      if (!after) continue;
      trackEnumFields(category, name, backing?.name);
      const details = left.facts.output.constraints.find(item => item.name === name)!;
      if ((parentChanges || checkTree) && (left.references.get(key) ?? []).some(column =>
        left.entries.get(id('column', column))?.signature !== (inherited.fieldTypes?.get(column) ?? expected.get(id('column', column))?.signature) ||
        (left.columns.get(column)?.collation === 'pg_catalog."default"' && left.databaseCollation !== right.databaseCollation)))
        throw Error('请一并同步分区约束引用的兼容字段 ' + name);
      if (after.kind === 'p' && details.keyColumns?.some(column => expected.get(id('nullability', column))?.value !== 'NOT NULL'))
        throw Error('请一并选择主键所用字段及非空设置 ' + name);
      if (validateInPlace && after.kind === 'c' && !checkTree) {
        const oid = right.facts.checkIds.get(name);
        if (!oid) throw Error('无法核对待验证 CHECK 的身份：' + name);
        validateChecks.set(name, oid);
      }
      if (details.foreign && after.self && parentChanges) {
        const fields = [...new Set(details.foreign.pairs.map(pair => pair.remote))];
        if (fields.some(field => left.entries.get(id('column', field))?.signature !== expected.get(id('column', field))?.signature))
          throw Error('请一并同步自引用外键父字段 ' + name);
        foreignParents.set(name, { oid: right.facts.oid, indexes: [],
          afterKeys: { ...postgresRelationName(right.sql), fields } });
      } else if (details.foreign && !after.self) {
        const { schema, name: table } = after.reference ?? { schema: details.foreign.schema, name: details.foreign.table };
        const qualifier = qualified(schema, table), { pairs } = details.foreign;
        const fields = [...new Set(pairs.map(pair => pair.remote))];
        const projected = await batch?.keys(qualifier, qualified(details.foreign.schema, details.foreign.table));
        if (projected) {
          if (!projected.keys.some(key => matchesForeignFields(key, fields))) throw Error('请一并选择外键父表可引用的唯一键 ' + qualifier);
          foreignParents.set(name, { oid: projected.oid, indexes: [], afterKeys: { schema, name: table, fields } });
        } else {
          const parent = await readPostgresForeignTarget(target, { schema, name: table });
          const supporting = parent?.keys.filter(key => matchesForeignFields(key.columns.map(column => column.name), fields));
          if (!parent || parent.keys.length > 128 || !supporting?.length) throw Error('目标库缺少可引用的外键父表或唯一键 ' + qualifier);
          foreignParents.set(name, { oid: parent.oid, indexes: supporting.map(index => index.oid), stamp: parent.stamp });
        }
        check();
      }
      const action = validateInPlace ? 'VALIDATE CONSTRAINT ' + identifier : 'ADD CONSTRAINT ' + identifier + ' ' +
        (after.self ? after.self.prefix + right.sql + after.self.tail : constraintDefinition(after));
      add(after.kind === 'f' ? phase.addForeignKey : phase.addConstraint, alterConstraint + action, after.kind === 'f' ? name : undefined);
      if (after.comment !== (validateInPlace ? before.comment : null))
        add(phase.comment, comment('CONSTRAINT ' + identifier + ' ON ' + right.sql, after.comment));
      if (typeof backing?.comment === 'string') add(phase.comment, comment('INDEX ' + qualified(right.facts.output.schema, backing.name), backing.comment));
    } else if (category === 'index') {
      const before = right.indexes.get(name), after = left.indexes.get(name);
      const schemaIndex = qualified(right.facts.output.schema, name);
      const commentsOnly = !!before && !!after && before.unique === after.unique && before.definition === after.definition;
      let partitionIndex: Awaited<ReturnType<typeof preparePostgresPartitionIndex>> | undefined;
      if (parentChanges || attached) {
        if (after && !commentsOnly && (left.references.get(key) ?? []).some(column =>
          left.entries.get(id('column', column))?.signature !== (inherited.fieldTypes?.get(column) ?? expected.get(id('column', column))?.signature)))
          throw Error('请一并同步分区索引引用的兼容字段 ' + name);
        const beforeOid = right.facts.indexIds.get(name);
        if (before && !beforeOid) throw Error('无法核对目标分区索引身份 ' + name);
        partitionIndex = await preparePostgresPartitionIndex(target, partitionIndexScope(right), beforeOid, commentsOnly ? undefined : after, commentsOnly);
        partitionIndexes.set(name, partitionIndex);
        check();
      }
      if (commentsOnly) {
        add(phase.comment, comment('INDEX ' + schemaIndex, after.comment));
        continue;
      }
      if (before) add(phase.dropDependency, 'DROP INDEX ' + schemaIndex + ' RESTRICT');
      if (after) {
        trackEnumFields(category, name);
        if (partitionIndex) for (const sql of partitionIndex.statements) add(phase.addIndex, sql);
        else add(phase.addIndex, 'CREATE ' + (after.unique ? 'UNIQUE ' : '') + 'INDEX ' + identifier + ' ON ' + right.sql + ' ' + after.definition);
        if (typeof after.comment === 'string') add(phase.comment, comment('INDEX ' + schemaIndex, after.comment));
      }
    }
  }
  // 先投影本批全部字段，再核对原生表达式依赖。新增字段的选择顺序不影响依赖。
  for (const column of recomputed) {
    for (const field of left.generationInputs.get(column.name) ?? []) {
      const key = id('column', field), origin = left.entries.get(key);
      if (!origin || origin.signature !== expected.get(key)?.signature)
        throw Error('请一并选择生成列依赖字段 ' + field + '（' + column.name + '）');
      if (left.columns.get(field)?.collation === 'pg_catalog."default"' && left.databaseCollation !== right.databaseCollation)
        throw Error('生成列依赖字段的数据库默认排序规则不同：' + field);
    }
  }
  // 按整批变更后的字段定义核对表达式，避免绑定到类型不同的目标同名列。
  for (const { kind, name, fields } of expressionFields) {
    for (const field of fields) {
      const key = id('column', field);
      const source = left.entries.get(key);
      if (!source || !inheritedFields.has(field) && source.signature !== expected.get(key)?.signature ||
          (left.columns.get(field)?.collation === 'pg_catalog."default"' && left.databaseCollation !== right.databaseCollation))
        throw Error('请一并同步' + kind + '引用字段 ' + field + '（' + name + '）');
    }
  }
  const enumPlans = await preparePostgresTransferEnums(target, syncedEnums);
  if (!batch) for (const sql of postgresTransferEnumSql(enumPlans, [right.sql])) add(phase.enumType, sql);
  if (parentChanges) {
    const guard = postgresPartitionIdentityGuardSql(right.sql, partitionIdentityStarts, newIdentities);
    if (guard) add(phase.sequenceGuard, guard);
  }
  const statements = updates.sort((a, b) => a.phase - b.phase).map(item => item.sql);
  if (!statements.length) throw Error('没有可执行的结构变更');
  await validatePostgresStructureConversions(target, right.sql, conversions, check,
    { partitioned: !!parentChanges, partitionDefaults: partitionDefaults.flatMap(item => item.checks) });
  await validatePostgresSequenceBackfill(target, right.sql, [...newIdentities, ...serialBackfill], !!parentChanges);
  check();
  const firstDrop = updates.findIndex(item => item.phase === phase.dropGenerated || item.phase === phase.dropColumn);
  const firstSecuritySwitch = updates.findIndex(item => item.phase === phase.rowSecurity);
  return { statements, generationEdits, columnDrops, steps: updates, enumPlans, checkedColumns: conversions.filter(item => item.change.invalid).map(item => item.name),
    serialRelations: [...newSerials.values()].map(plan => plan.name),
    partitionRelations: [...(partitions?.names ?? []), ...[...partitionIndexes.values()].flatMap(item => item.names)],
    attachedIndexNames: [...partitionIndexes.values()].flatMap(plan => [...plan.attachedNames]),
    stamp: digest([report.stamp, statements, [...foreignParents], [...triggerBindings], [...policyBindings], enumPlans,
      [...newSerials.values()].map(plan => plan.stamp), [...partitionIndexes].map(([name, plan]) => [name, plan.stamp]),
      [...constraintFamilies], [...validateChecks], partitions?.policyStamp, partitions?.triggerStamp]),
    async execute(index: number) {
      const step = updates[index];
      if (index === firstDrop) await verifyDropDependencies();
      // 切换之前核对全部目标行，避免新强制策略隐藏正在审计的既有值。
      if (enableForcedSecurity && index === firstSecuritySwitch) await verifyPostgresGenerationValues(target, right.sql, recomputed, !!parentChanges);
      const binding = step.foreign ? foreignParents.get(step.foreign) : undefined;
      if (binding?.afterKeys) {
        const native = await readPostgresForeignTarget(target, binding.afterKeys);
        if (!native || (binding.oid !== undefined && native.oid !== binding.oid) || native.keys.length > 128)
          throw Error('目标外键父表身份已变化，事务未提交');
        // 同批新表没有预览 OID。在本事务实际建表后固定身份和支持索引。
        binding.oid = native.oid;
        const fields = binding.afterKeys.fields;
        binding.indexes = native.keys.filter(key => matchesForeignFields(key.columns.map(column => column.name), fields)).map(key => key.oid);
        if (!binding.indexes.length) throw Error('未找到批量同步后的可引用唯一键');
      }
      check();
      if ((await target.query(step.sql, undefined, small(), undefined, 'extended')).postgresCommand !== step.sql.split(' ', 1)[0])
        throw Error('目标结构修改回执不符');
      check();
    },
    async verify() {
      const final = await readSnapshot(target, right.sql);
      if (partitions) await partitions.verify(final.partitions, rootDefaults(final, partitions.defaultFields));
      if (attributeTree && (!final.triggerTree ||
          postgresPartitionAttributeState(final.triggerTree, directDefaults(final), existingPartitions,
            convertedAttributes) !== expectedPartitionState))
        throw Error('目标分区树或子分区本地定义与预览不同，事务未提交');
      if (final.partitions && partitionDefaults.length) {
        const actual = postgresPartitionDefaults(final.partitions, rootDefaults(final, convertedFields));
        for (const item of partitionDefaults) await item.verify(target, actual, check);
      }
      for (const [name, plan] of partitionIndexes) {
        if (right.triggerTree && !final.triggerTree) throw Error('目标分区索引目录未完整回读');
        await plan.verify(partitionIndexScope(final), final.facts.indexIds.get(name), !!convertedAttributes.size);
        check();
      }
      for (const [name, { before, after, kind, commentsOnly, validateInPlace }] of constraintFamilies) {
        if (after && kind) {
          const actual = await readPostgresPartitionConstraintFamily(target, final.facts.oid, name, kind, final.partitions);
          if (actual.root.validated !== after.root.validated || actual.root.deferrable !== after.root.deferrable ||
              actual.root.deferred !== after.root.deferred || commentsOnly && !convertedFields.size && actual.root.oid !== before?.root.oid)
            throw Error('分区约束回读状态与同步预览不同：' + name);
          if (validateInPlace) {
            const verified = new Map(actual.family.filter(member => member.validated).map(member => [member.oid, member.index]));
            if (verified.size !== actual.family.length || !before || before.family.some(member => verified.get(member.oid) !== member.index))
              throw Error('外键派生项未验证，或身份及支持索引发生变化：' + name);
          }
        }
        if (before && !commentsOnly && !validateInPlace) {
          const remaining = await target.query('SELECT NOT EXISTS (SELECT FROM pg_catalog.pg_constraint WHERE oid=ANY($1::oid[]))',
            [before.family.map(item => item.oid)], small());
          if (remaining.truncated || remaining.rows[0]?.c0 !== 't') throw Error('旧分区约束仍存在：' + name);
        }
        check();
      }
      for (const [name, oid] of validateChecks) {
        if (final.facts.checkIds.get(name) !== oid) throw Error('验证后 CHECK 身份发生变化：' + name);
      }
      for (const verify of partitionChecks) {
        if (right.triggerTree && !final.triggerTree) throw Error('目标分区 CHECK 目录未完整回读');
        await verify(final.triggerTree ?? [{ oid: final.facts.oid }]);
        check();
      }
      const appliedEnums = new Map([...final.enumColumns].filter(([name]) => syncedEnums.has(name)));
      verifyPostgresCreatedEnums(syncedEnums, appliedEnums, enumPlans);
      for (const [name, plan] of newSerials) { await plan.verify(final.serials.get(name)); check(); }
      for (const [name, plan] of serialUpdates) { await plan.verify(final.serials.get(name)); check(); }
      for (const serial of detachedSerials.values()) { await verifyPostgresDetachedSerial(target, serial); check(); }
      // 由同批父表计划核对递归字段；独立回读本分区的策略、引用字段与其它未选定义。
      const localEntry = (value: Entry, snapshot: Snapshot) => value.category === 'trigger' ? !inherited.triggers?.has(value.name)
        : value.category === 'constraint' ? !inherited.checks?.has(value.name)
        : value.category === 'index' && snapshot.indexTraits.get(value.name)?.attached ? !inherited.attachedIndexes?.has(value.name)
        : !inheritedFields.has(value.name) || value.category !== 'column' && !columnCategories.has(value.category) ||
          selectedIds.has(id(value.category, value.name));
      const localOrder = (names: readonly string[]) => JSON.stringify(names.filter(name => !inheritedFields.has(name)));
      const expectedLocal = [...expected].filter(([, value]) => localEntry(value, right));
      if (final.facts.oid !== right.facts.oid || localOrder(final.order) !== localOrder(order) ||
          [...final.entries.values()].filter(value => localEntry(value, final)).length !== expectedLocal.length)
        throw Error('目标实际结构与所选变更不一致，事务未提交');
      for (const [key, value] of expectedLocal) {
        const actual = final.entries.get(key);
        const conversion = retainedDefaults.get(key);
        const matches = conversion && actual
          ? await verifyPostgresStructureConvertedDefault(target, conversion, actual.value)
          : !conversion && actual?.signature === value.signature;
        if (!matches) throw Error('目标实际结构与所选变更不一致，事务未提交：' + value.name);
        if (conversion) check();
      }
      for (const { kind, name, fields } of expressionFields) {
        for (const field of fields) {
          const key = id('column', field);
          if (inheritedFields.has(field) && final.entries.get(key)?.signature !== left.entries.get(key)?.signature)
            throw Error('父表修改后的分区字段与' + kind + '引用不一致：' + field + '（' + name + '）');
        }
      }
      for (const [name, parent] of foreignParents) {
        const actual = final.facts.foreignIds.get(name);
        if (!actual || actual.reference !== parent.oid || !parent.indexes.includes(actual.index))
          throw Error('目标外键父表身份已变化，事务未提交');
      }
      for (const [name, binding] of triggerBindings) {
        const actual = final.triggers.get(name);
        if (!actual || (binding.oid && actual.native.oid !== binding.oid) || actual.native.functionOid !== binding.functionOid ||
            actual.native.argsHex !== binding.argsHex || actual.meta?.fingerprint !== binding.fingerprint ||
            binding.signature !== undefined && actual.native.signature !== binding.signature)
          throw Error('目标触发器函数或参数与预览不同，事务未提交：' + name);
      }
      for (const plan of partitionTriggerPlans) {
        if (!final.triggerTree || !final.partitionTriggers) throw Error('目标分区触发器目录未完整回读');
        plan.verify(final.triggerTree, final.partitionTriggers);
        check();
      }
      for (const [name, binding] of policyBindings) {
        const actual = final.policies.get(name)?.native;
        if (!actual || (binding.oid && actual.oid !== binding.oid) ||
            JSON.stringify(actual.roles.map(role => role.oid).sort()) !== JSON.stringify(binding.roles))
          throw Error('目标策略角色或身份与预览不同，事务未提交：' + name);
      }
      for (const [name, binding] of identityBindings) {
        const actual = final.identities.get(name);
        if (!actual || JSON.stringify(actual.sequence) !== JSON.stringify(binding.sequence))
          throw Error('目标标识列的序列身份或权限与预览不同，事务未提交：' + name);
        await binding.verifyAllocation?.();
        check();
      }
      for (const [name, first] of attachedIdentities) {
        const actual = final.identities.get(name);
        if (!actual) throw Error('未确认新标识序列：' + name);
        await verifyPostgresIdentityAttachment(target, actual, first);
        check();
      }
      if (releasedSequences.size) {
        const result = await target.query('SELECT NOT EXISTS (SELECT FROM pg_catalog.pg_class WHERE oid=ANY($1::oid[]))',
          [[...releasedSequences]], small());
        if (result.truncated || result.rows[0]?.c0 !== 't') throw Error('字段所属序列仍存在，事务未提交');
      }
      if (!enableForcedSecurity) await verifyPostgresGenerationValues(target, right.sql, recomputed, !!parentChanges);
    } };

  async function verifyDropDependencies() {
    // 先解除索引、约束及保留生成列的依赖，再检查 PostgreSQL 即将自动处理的对象。
    const current = await readPostgresColumnDropEffects(target, right.facts.oid, columnDrops.map(item => item.name));
    const selectedGenerated = new Set(columnDrops.filter(item => right.columns.get(item.name)?.generation).map(item => item.name));
    for (const [name, removal] of current) {
      if (removal.blocked.length || removal.required.some(item => item.category !== 'column' || !selectedGenerated.has(item.name)) ||
          JSON.stringify(removal.sequences) !== JSON.stringify(drops.get(name)!.sequences))
        throw Error('删除字段前仍有未解除的依赖，事务未提交：' + name);
    }
  }
}

export async function finishPostgresStructurePair(source: PostgresConnection, target: PostgresConnection) {
  for (const connection of [source, target]) {
    if ((await connection.query('COMMIT', undefined, small())).postgresCommand !== 'COMMIT')
      throw Error('PostgreSQL 结构读取事务未完成');
  }
}

export async function applyPostgresStructureSync(source: PostgresConnection, target: PostgresConnection,
  plan: Awaited<ReturnType<typeof preparePostgresStructureSync>>, changed: number, check: () => void, committing: () => void): Promise<PostgresTableOutcome> {
  for (const [index] of plan.steps.entries()) await plan.execute(index);
  await plan.verify();
  check();
  return commitPostgresStructureSync(source, target, changed, check, committing);
}

export async function commitPostgresStructureSync(source: PostgresConnection, target: PostgresConnection,
  changed: number, check: () => void, committing: () => void): Promise<PostgresTableOutcome> {
  if ((await source.query('COMMIT', undefined, small())).postgresCommand !== 'COMMIT') throw Error('来源结构读取未结束');
  check();
  committing();
  try {
    const reply = await target.query('COMMIT', undefined, small());
    if (target.state().transactionKnown && !target.state().transactionOpen) {
      if (reply.postgresCommand === 'COMMIT') return { outcome: 'committed', affected: changed, message: `已同步并核对 ${changed} 项结构差异` };
      if (reply.postgresCommand === 'ROLLBACK') return { outcome: 'rolledBack', affected: 0, message: '目标事务已回滚' };
    }
  } catch { /* COMMIT 已发送，原连接中断时必须先核对实际目标。 */ }
  return { outcome: 'unknown', affected: 0, message: '未取得完整提交回执，请先核对目标结构' };
}
