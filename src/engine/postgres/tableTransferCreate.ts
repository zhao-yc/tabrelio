import { createHash } from 'node:crypto';
import { postgresDdlLiteral } from '../../shared/postgresCreateTable';
import { postgresIdentifier as quote, postgresRelationName } from '../../shared/postgresSql';
import type { PostgresStructureResult } from '../../shared/postgresStructure';
import type { PostgresTableCopyInput } from '../../shared/postgresTableCopy';
import type { PostgresConnection } from './connection';
import { preflightPostgresNewRelation } from './relationPreflight';
import { readPostgresForeignTarget } from './foreignKeyEdit';
import { readPostgresStructureFacts } from './relationStructure';
import type { PostgresStructureBatchParents } from './structureCompare';
import { containsPostgresSequenceCall, postgresForeignReferenceSql, postgresStructurePairBindings, readPostgresStructureDefinitions } from './structureDefinitions';
import { preparePostgresCopiedPolicies, readPostgresStructurePolicies } from './structurePolicies';
import { preparePostgresCopiedTriggers, readPostgresStructureTriggers } from './structureTriggers';
import type { PostgresStructureTablePair } from '../../shared/postgresStructureCompare';
import { readPostgresOwnedSequences } from './tableBackup';
import { advancePostgresCopySequence } from './tableCopy';
import { preparePostgresTransferEnums, readPostgresTransferEnumColumns, verifyPostgresCreatedEnums } from './tableTransferEnums';
import { preparePostgresTransferPartitions, type PostgresTransferPartitionPlan } from './tableTransferPartitions';

const budget = () => ({ rows: 2001, bytes: 2 * 1024 * 1024 });
const qualified = (schema: string, name: string) => quote(schema) + '.' + quote(name);
const byName = (a: { name: string }, b: { name: string }) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0;

/** 只重建已完整辨认的普通堆表或分区父表。带未知用户依赖的表达式不能在目标实例重新解释。 */
async function readPortableStructure(connection: PostgresConnection, table: string, oid: string, includeTriggers = true) {
  const sequences = await readPostgresOwnedSequences(connection, oid);
  const enumColumns = await readPostgresTransferEnumColumns(connection, oid);
  const enumOids = [...new Set([...enumColumns.values()].flatMap(({ type }) => [type.oid, type.arrayOid]))];
  const guard = await connection.query(`
    WITH objects(classid, objid, parent, parent_index) AS (
      SELECT 'pg_catalog.pg_class'::regclass::oid, $1::oid, 0::oid, 0::oid
      UNION ALL SELECT 'pg_catalog.pg_attrdef'::regclass::oid, oid, 0, 0 FROM pg_catalog.pg_attrdef WHERE adrelid = $1::oid
      UNION ALL SELECT 'pg_catalog.pg_constraint'::regclass::oid, oid, confrelid, conindid FROM pg_catalog.pg_constraint
        WHERE conrelid = $1::oid AND conparentid=0
      UNION ALL SELECT 'pg_catalog.pg_class'::regclass::oid, indexrelid, 0, 0 FROM pg_catalog.pg_index WHERE indrelid = $1::oid
    )
    SELECT n.oid::text, NOT EXISTS (
      SELECT FROM pg_catalog.pg_depend d JOIN objects o ON d.classid = o.classid AND d.objid = o.objid
      WHERE d.refobjid >= 16384
        AND NOT (d.refclassid = 'pg_catalog.pg_class'::regclass
          AND (d.refobjid IN (o.parent, o.parent_index) OR d.refobjid = ANY($2::oid[])))
        AND NOT (d.refclassid = 'pg_catalog.pg_type'::regclass AND d.refobjid = ANY($3::oid[]))
        AND NOT EXISTS (SELECT FROM objects local WHERE local.classid = d.refclassid AND local.objid = d.refobjid)
        AND NOT (d.refclassid = 'pg_catalog.pg_namespace'::regclass AND d.refobjid = n.oid)
    ), pg_catalog.format('%I.%I', n.nspname, c.relname)
    FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    LEFT JOIN pg_catalog.pg_am am ON am.oid = c.relam
    WHERE c.oid = $1::oid AND c.relpersistence = 'p'
      AND (c.relkind = 'r' AND am.amname = 'heap' OR c.relkind = 'p' AND (c.relam = 0 OR am.amname = 'heap'))
      AND NOT c.relispartition AND NOT c.relhasrules
      AND c.relreplident = 'd' AND c.reloptions IS NULL AND c.reltablespace = 0
      AND (c.relkind='p' OR NOT EXISTS (SELECT FROM pg_catalog.pg_inherits h WHERE c.oid IN (h.inhrelid, h.inhparent)))
      AND NOT EXISTS (SELECT FROM pg_catalog.pg_statistic_ext s WHERE s.stxrelid = c.oid)
      AND NOT EXISTS (SELECT FROM pg_catalog.pg_index x JOIN pg_catalog.pg_class i ON i.oid = x.indexrelid
        WHERE x.indrelid = c.oid AND (i.reltablespace <> 0 OR x.indisclustered))
      AND NOT EXISTS (SELECT FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_type t ON t.oid = a.atttypid
        WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
          AND ((t.oid >= 16384 AND NOT t.oid=ANY($3::oid[])) OR a.attstorage <> t.typstorage OR a.attoptions IS NOT NULL OR a.attstattarget >= 0
            OR COALESCE(pg_catalog.to_jsonb(a)->>'attcompression', '') <> ''))
  `, [oid, [...sequences.values()].map(sequence => sequence.oid), enumOids], budget());
  const schemaOid = guard.rows[0]?.c0, deparsedTable = guard.rows[0]?.c2;
  if (guard.truncated || typeof schemaOid !== 'string' || typeof deparsedTable !== 'string')
    throw Error('新建传输需要普通堆表或声明式分区父表，且不含自定义存储、统计或复制标识设置');
  if (guard.rows[0]?.c1 !== 't') throw Error('来源定义依赖自定义类型、排序规则、函数或其他数据库对象');
  const { output: rawOutput, oid: relationOid } = await readPostgresStructureFacts(connection, table);
  // 普通表引用分区父表时也会产生派生外键。重建原外键后由 PostgreSQL 生成派生项。
  const output = { ...rawOutput, constraints: rawOutput.constraints.filter(item => item.kind !== 'f' || !item.inherited) };
  if (oid !== relationOid ||
      output.indexes.some(index => !index.ready || !index.valid) ||
      output.constraints.some(item => item.inherited || (item.kind === 'n' && (!item.validated || item.definition.endsWith('NO INHERIT')))))
    throw Error('新建传输遇到未就绪索引或特殊非空约束');

  const { indexes, constraints } = await readPostgresStructureDefinitions(connection, oid, output);
  const triggers = includeTriggers ? await readPostgresStructureTriggers(connection, oid, output, deparsedTable) : new Map();
  const columns = output.columns.map(column => {
    const sequence = sequences.get(column.name);
    if (sequence && (sequence.identity ? !column.identity || sequence.type !== column.type : column.defaultExpression !== sequence.defaultExpression) ||
        !sequence && (column.identity || (column.defaultExpression && containsPostgresSequenceCall(column.defaultExpression))))
      throw Error('无法重建字段的独立序列 ' + column.name);
    const { position: _position, ...shape } = column;
    return { ...shape, defaultExpression: sequence && !sequence.identity ? null : column.defaultExpression };
  });
  return { output, schemaOid, columns, sequences, indexes, constraints, triggers, enumColumns };
}

export async function readPostgresDatabaseCollation(connection: PostgresConnection) {
  const result = await connection.query(`
    SELECT pg_catalog.jsonb_build_array(d.datcollate, d.datctype, ctx->>'datlocprovider',
      COALESCE(ctx->>'datlocale', ctx->>'daticulocale'), ctx->>'daticurules', ctx->>'datcollversion')::text
    FROM pg_catalog.pg_database d CROSS JOIN LATERAL (SELECT pg_catalog.to_jsonb(d) AS ctx) info
    WHERE d.datname = pg_catalog.current_database()
  `, undefined, budget());
  if (result.truncated || typeof result.rows[0]?.c0 !== 'string') throw Error('无法核对数据库默认排序规则');
  return result.rows[0].c0;
}

function copiedObjectName(original: string, target: string, name: string) {
  // 同名目标沿用目录名称。异名复制使用目标限定名生成独立的索引和序列名。
  return original === target ? name : 'tabrelio_' + createHash('sha256').update(target + '\0' + name).digest('hex').slice(0, 24);
}

const commentSql = (kind: string, object: string, value: unknown) =>
  typeof value === 'string' ? ['COMMENT ON ' + kind + ' ' + object + ' IS ' + postgresDdlLiteral(value)] : [];

function constraintsSignature(constraints: Awaited<ReturnType<typeof readPortableStructure>>['constraints']) {
  return constraints.map(({ self, definition, ...item }) => ({ ...item,
    definition: self ? self.prefix + self.tail : item.reference ? postgresForeignReferenceSql(item.reference) : definition })).sort(byName);
}

type ForeignTarget = NonNullable<Awaited<ReturnType<typeof readPostgresForeignTarget>>>;
type ForeignReference = { schema: string; name: string };
interface TransferCreateOptions {
  tablePairs?: readonly PostgresStructureTablePair[];
  batchTargets?: ReadonlySet<string>;
  plannedPartitions?: PostgresTransferPartitionPlan;
  projectedParents?: PostgresStructureBatchParents;
  copy?: Pick<PostgresTableCopyInput, 'includeForeignKeys' | 'includeTriggers' | 'includePolicies'>;
}
function boundForeignKey(parent: ForeignTarget | undefined, key: string, fields: ReadonlySet<string>) {
  if (!parent || parent.keys.length > 128) throw Error('目标数据库缺少可引用的外键父表 ' + key);
  const indexes = parent.keys.filter(index => index.columns.length === fields.size && index.columns.every(column => fields.has(column.name)));
  if (!indexes.length) throw Error('目标外键父表缺少匹配的唯一键 ' + key);
  return { oid: parent.oid, indexes: indexes.map(index => index.oid) };
}

/** 建表计划按目标限定名重放。新增数据后再安装原约束，保留未验证约束和自引用键的语义。 */
export async function preparePostgresTransferCreate(source: PostgresConnection, target: PostgresConnection,
  sourceTable: string, sourceOid: string, targetTable: string, withData: boolean, check: () => void,
  { tablePairs, batchTargets, plannedPartitions, projectedParents, copy }: TransferCreateOptions = {}) {
  const left = await readPortableStructure(source, sourceTable, sourceOid, !copy || !!copy.includeTriggers);
  check();
  const enumPlans = await preparePostgresTransferEnums(target, left.enumColumns);
  check();
  if (plannedPartitions && (plannedPartitions.sourceOid !== sourceOid || left.output.kind !== 'p'))
    throw Error('来源分区父表已变化，请重新预览');
  const partitionPlan = left.output.kind === 'p'
    ? plannedPartitions ?? await preparePostgresTransferPartitions(source, target, sourceOid, sourceTable, targetTable, check) : undefined;
  const name = postgresRelationName(targetTable);
  const usesDatabaseCollation = partitionPlan?.usesDatabaseCollation || left.columns.some(column => column.collation === 'pg_catalog."default"');
  const sourceCollation = usesDatabaseCollation ? await readPostgresDatabaseCollation(source) : undefined;
  if (sourceCollation && sourceCollation !== await readPostgresDatabaseCollation(target)) throw Error('两端数据库的默认排序规则不一致');
  if (withData && [...left.sequences.values()].some(sequence => sequence.cycle)) throw Error('循环序列仅支持新建结构');

  const copySequences = new Map([...left.sequences].map(([column, sequence]) => {
    const relationName = copiedObjectName(left.output.name, name.name, sequence.relationName);
    return [column, { ...sequence, relationName, name: qualified(name.schema, relationName) }] as const;
  }));
  const indexNames = new Map(left.indexes.map(index => [index.name, copiedObjectName(left.output.name, name.name, index.name)]));
  const constraintNames = new Map(left.indexes.flatMap(index => index.constraint ? [[index.constraint, indexNames.get(index.name)!] as const] : []));
  const indexes = left.indexes.map(index => ({ ...index, name: indexNames.get(index.name)!,
    constraint: index.constraint ? constraintNames.get(index.constraint)! : null }));
  // 单表也能引用本树的子分区。批次中的生成配对已经由总计划统一提供。
  const localPartitions = plannedPartitions ? [] : partitionPlan?.bindings ?? [];
  const bindings = postgresStructurePairBindings([...(tablePairs ?? []), ...localPartitions]);
  const pendingTargets = new Set([...(batchTargets ?? []), ...localPartitions.map(part => part.target)]);
  const foreignDefinitions = new Map(left.output.constraints.flatMap(item => item.foreign ? [[item.name, item.foreign] as const] : []));
  // 缺表补建沿用多表配对。自引用永远指向即将创建的表。
  const constraints = left.constraints.filter(item => item.kind !== 'f' || !copy || copy.includeForeignKeys).map(item => {
    const copied = { ...item, name: constraintNames.get(item.name) ?? item.name };
    const foreign = foreignDefinitions.get(item.name);
    if (!foreign || item.self) return copied;
    const original = qualified(foreign.schema, foreign.table), destination = bindings.get(original);
    if (!destination || destination === original) return copied;
    if (!item.reference) throw Error('无法核对外键父表在来源定义中的引用位置：' + item.name);
    return { ...copied, reference: { ...item.reference, ...postgresRelationName(destination) } };
  });
  const children = [...indexes.map(index => index.name), ...[...copySequences.values()].map(sequence => sequence.relationName),
    ...(partitionPlan?.names ?? [])];
  if (new Set([name.name, ...children]).size !== children.length + 1 || new Set(constraints.map(item => item.name)).size !== constraints.length)
    throw Error('目标表、索引、约束或序列的名称冲突');
  const schemaOid = await preflightPostgresNewRelation(target, { schema: name.schema, database: target.database },
    name.name, [...left.columns.map(column => column.name), ...constraints.map(item => item.name)], '表', children);
  check();
  const parents = new Map<string, ForeignTarget>();
  const foreignKeys = new Map<string, ReturnType<typeof boundForeignKey>>();
  const pendingParents = new Map<string, { reference: ForeignReference; key: string; fields: Set<string>; oid?: string }>();
  const referencedParents = new Set<string>();
  // 同批父表尚未创建。安装全部唯一键后再建立外键并在事务内核对实际绑定。
  for (const constraint of constraints) {
    const foreign = foreignDefinitions.get(constraint.name);
    if (!foreign || constraint.self) continue;
    const reference = constraint.reference ?? { schema: foreign.schema, name: foreign.table };
    const key = qualified(reference.schema, reference.name);
    const fields = new Set(foreign.pairs.map(pair => pair.remote));
    const sourceParent = qualified(foreign.schema, foreign.table);
    referencedParents.add(sourceParent);
    const projected = await projectedParents?.keys(key, sourceParent);
    check();
    if (projected) {
      if (!projected.keys.some(columns => columns.length === fields.size && columns.every(column => fields.has(column))))
        throw Error('请一并选择外键父表可引用的唯一键 ' + key);
      pendingParents.set(constraint.name, { reference, key, fields, oid: projected.oid });
      continue;
    }
    if (pendingTargets.has(key)) {
      if (bindings.get(sourceParent) !== key)
        throw Error('同批目标表占用了批次外外键父表的名称 ' + key);
      pendingParents.set(constraint.name, { reference, key, fields });
      continue;
    }
    const parent = parents.get(key) ?? await readPostgresForeignTarget(target, reference);
    foreignKeys.set(constraint.name, boundForeignKey(parent, key, fields));
    if (parent) parents.set(key, parent);
    check();
  }
  const beforeData: string[] = [];
  const afterData: string[] = [];
  const columnSql = left.columns.map(column => {
    const identifier = quote(column.name), sequence = copySequences.get(column.name);
    const declaration = [identifier, column.type];
    if (column.collation && column.collation !== 'pg_catalog."default"') declaration.push('COLLATE ' + column.collation);
    if (sequence?.identity) {
      declaration.push(`GENERATED ${column.identity === 'a' ? 'ALWAYS' : 'BY DEFAULT'} AS IDENTITY (SEQUENCE NAME ${sequence.name} ${sequence.options})`);
    } else if (sequence) {
      beforeData.push(`CREATE SEQUENCE ${sequence.name} AS ${sequence.type} ${sequence.options}`);
      declaration.push('DEFAULT pg_catalog.nextval(' + postgresDdlLiteral(sequence.name) + '::pg_catalog.regclass)');
      afterData.push(`ALTER SEQUENCE ${sequence.name} OWNED BY ${targetTable}.${identifier}`);
    } else if (column.generation) {
      declaration.push(`GENERATED ALWAYS AS (${column.generationExpression}) ${column.generation === 's' ? 'STORED' : 'VIRTUAL'}`);
    } else if (column.defaultExpression !== null) declaration.push('DEFAULT (' + column.defaultExpression + ')');
    if (!column.nullable) declaration.push('NOT NULL');
    afterData.push(...commentSql('COLUMN', targetTable + '.' + identifier, column.comment));
    return declaration.join(' ');
  });
  beforeData.push(`CREATE TABLE ${targetTable} (\n  ${columnSql.join(',\n  ')}\n)` + (partitionPlan?.clause ?? ' USING heap'));
  beforeData.push(...(partitionPlan?.beforeData ?? []));
  afterData.push(...commentSql('TABLE', targetTable, left.output.comment));
  const addConstraint = (item: typeof constraints[number]) => {
    const identifier = quote(item.name);
    const definition = item.self ? item.self.prefix + targetTable + item.self.tail : item.reference ? postgresForeignReferenceSql(item.reference) : item.definition;
    return [`ALTER TABLE ${partitionPlan ? '' : 'ONLY '}${targetTable} ADD CONSTRAINT ${identifier} ${definition}`,
      ...commentSql('CONSTRAINT', identifier + ' ON ' + targetTable, item.comment)];
  };
  afterData.push(...constraints.filter(item => item.kind !== 'f').flatMap(addConstraint));
  for (const index of indexes) {
    if (!index.constraint) afterData.push(`CREATE ${index.unique ? 'UNIQUE ' : ''}INDEX ${quote(index.name)} ON ${targetTable} ${index.definition}`);
    afterData.push(...commentSql('INDEX', qualified(name.schema, index.name), index.comment));
  }
  afterData.push(...(partitionPlan?.afterData ?? []));
  const foreignSql = constraints.filter(item => item.kind === 'f').flatMap(addConstraint);
  const triggerPlan = await preparePostgresCopiedTriggers(target, targetTable, left.triggers, check);
  const copyPolicies = !copy || copy.includePolicies;
  const policies = copyPolicies ? await readPostgresStructurePolicies(source, sourceOid, left.output.policies ?? [], !!copy) : new Map();
  const states = copyPolicies ? left.output : { rowSecurity: false, forceRowSecurity: false };
  const policyPlan = await preparePostgresCopiedPolicies(target, targetTable, states, policies, { check, sameDatabase: !!copy });

  const advance = withData ? [...copySequences.keys()].map(column => advancePostgresCopySequence(targetTable, column, !!partitionPlan)) : [];
  const sequenceSignature = (sequences: typeof copySequences) => [...sequences].map(([column, seq]) =>
    [column, seq.relationName, seq.type, seq.identity, seq.options]);
  const fingerprint = (facts: Pick<PostgresStructureResult, 'comment'>, columns: typeof left.columns,
    sequences: typeof copySequences, constraints: typeof left.constraints, indexes: typeof left.indexes) =>
    JSON.stringify([facts.comment, columns, sequenceSignature(sequences), constraintsSignature(constraints), [...indexes].sort(byName)]);
  const expected = fingerprint(left.output, left.columns, copySequences, constraints, indexes);
  return { beforeData, afterData, foreignSql, triggerSql: triggerPlan.statements, policySql: policyPlan.statements, advance, referencedParents,
    schemaOid, columns: left.columns, enumPlans, enumColumns: left.enumColumns, partitionBindings: partitionPlan?.bindings ?? [],
    verifySourcePartitions: partitionPlan?.verifySource,
    relations: [targetTable, ...children.map(child => qualified(name.schema, child))],
    stamp: createHash('sha256').update(JSON.stringify([schemaOid, sourceCollation,
    [...left.sequences.values()].map(sequence => sequence.oid), [...parents.values()].map(parent => parent.stamp),
    [...pendingParents].map(([name, parent]) => [name, parent.key, parent.oid, [...parent.fields]]),
    enumPlans, beforeData, afterData, foreignSql, triggerPlan.statements, triggerPlan.stamp, policyPlan.statements, policyPlan.stamp,
    partitionPlan?.stamp, expected])).digest('hex'),
  async verify() {
    const { oid, foreignIds } = await readPostgresStructureFacts(target, targetTable);
    const actual = await readPortableStructure(target, targetTable, oid);
    if (actual.schemaOid !== schemaOid || fingerprint(actual.output, actual.columns, actual.sequences, actual.constraints, actual.indexes) !== expected)
      throw Error('新建目标表结构回读与来源不同，整批未提交');
    await partitionPlan?.verify(oid);
    verifyPostgresCreatedEnums(left.enumColumns, actual.enumColumns, enumPlans);
    triggerPlan.verify(actual.triggers);
    for (const [name, parent] of foreignKeys) {
      const bound = foreignIds.get(name);
      if (!bound || bound.reference !== parent.oid || !parent.indexes.includes(bound.index))
        throw Error('目标外键父表身份或唯一键已变化，整批未提交');
    }
    for (const [name, parent] of pendingParents) {
      const expectedParent = boundForeignKey(await readPostgresForeignTarget(target, parent.reference), parent.key, parent.fields);
      const bound = foreignIds.get(name);
      if ((parent.oid !== undefined && parent.oid !== expectedParent.oid) || !bound || bound.reference !== expectedParent.oid ||
          !expectedParent.indexes.includes(bound.index)) throw Error('目标外键没有绑定批量计划中的父表或唯一键 ' + parent.key);
      check();
    }
    if (sourceCollation && sourceCollation !== await readPostgresDatabaseCollation(target)) throw Error('目标默认排序规则已变化');
    if (!policyPlan.statements.length) await policyPlan.verify(target, oid, actual.output);
  },
  async verifyPolicies() {
    if (!policyPlan.statements.length) return;
    const { oid, output } = await readPostgresStructureFacts(target, targetTable);
    await policyPlan.verify(target, oid, output);
  } };
}

/** 结构差异同步从原有快照规划外键，尚未生成的子分区只可用于视图绑定。 */
export function collectPostgresTransferPartitions(plans: readonly Pick<Awaited<ReturnType<typeof preparePostgresTransferCreate>>,
  'partitionBindings' | 'referencedParents'>[], otherReferences: readonly string[] = []) {
  const parts = plans.flatMap(plan => plan.partitionBindings);
  const references = new Set([...plans.flatMap(plan => [...plan.referencedParents]), ...otherReferences]);
  if (parts.some(part => references.has(part.source)))
    throw Error('外键直接引用同批待建的子分区，请改为引用分区父表后再迁移');
  return parts;
}
