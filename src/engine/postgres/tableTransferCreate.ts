import { createHash } from 'node:crypto';
import { postgresDdlLiteral } from '../../shared/postgresCreateTable';
import { postgresIdentifier as quote, postgresRelationName, scanPostgresEditorTokens } from '../../shared/postgresSql';
import type { PostgresStructureResult } from '../../shared/postgresStructure';
import type { PostgresConnection } from './connection';
import { preflightPostgresNewRelation } from './createTable';
import { readPostgresForeignTarget } from './foreignKeyEdit';
import { readPostgresStructureFacts } from './relationStructure';
import type { PostgresStructureBatchParents } from './structureCompare';
import { postgresForeignReferenceSql, postgresStructurePairBindings, readPostgresStructureDefinitions } from './structureDefinitions';
import { postgresStructurePolicyBlocked, readPostgresStructurePolicies, type StructurePolicy } from './structurePolicies';
import { bindPostgresStructureTrigger, postgresStructureTriggerBlocked, readPostgresStructureTriggers, type StructureTrigger } from './structureTriggers';
import type { PostgresStructureTablePair } from '../../shared/postgresStructureCompare';
import { readPostgresOwnedSequences } from './tableBackup';
import { advancePostgresCopySequence } from './tableCopy';
import { bindPostgresPolicyRoles, postgresCreatePolicySql, postgresRowSecuritySql } from './tablePolicies';
import { preparePostgresTransferEnums, readPostgresTransferEnumColumns, verifyPostgresCreatedEnums } from './tableTransferEnums';
import { postgresTriggerDefinitionSql, postgresTriggerModeSql } from './tableTriggers';

const budget = () => ({ rows: 2001, bytes: 2 * 1024 * 1024 });
const qualified = (schema: string, name: string) => quote(schema) + '.' + quote(name);
const byName = (a: { name: string }, b: { name: string }) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0;

export function containsPostgresSequenceCall(expression: string) {
  const tokens = scanPostgresEditorTokens(expression, 16384, true);
  if (!tokens) throw Error('默认表达式超过新建传输的解析预算');
  return tokens.some((token, index) => (token.kind === 'word' || token.kind === 'identifier') &&
    /^(nextval|setval|currval|lastval)$/i.test(token.text) && tokens[index + 1]?.text === '(');
}

/** 只重建已经完整辨认的普通堆表。带用户对象依赖的表达式不能在目标实例重新解释。 */
async function readPortableStructure(connection: PostgresConnection, table: string, oid: string) {
  const sequences = await readPostgresOwnedSequences(connection, oid);
  const enumColumns = await readPostgresTransferEnumColumns(connection, oid);
  const enumOids = [...new Set([...enumColumns.values()].flatMap(({ type }) => [type.oid, type.arrayOid]))];
  const guard = await connection.query(`
    WITH objects(classid, objid, parent, parent_index) AS (
      SELECT 'pg_catalog.pg_class'::regclass::oid, $1::oid, 0::oid, 0::oid
      UNION ALL SELECT 'pg_catalog.pg_attrdef'::regclass::oid, oid, 0, 0 FROM pg_catalog.pg_attrdef WHERE adrelid = $1::oid
      UNION ALL SELECT 'pg_catalog.pg_constraint'::regclass::oid, oid, confrelid, conindid FROM pg_catalog.pg_constraint WHERE conrelid = $1::oid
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
    JOIN pg_catalog.pg_am am ON am.oid = c.relam
    WHERE c.oid = $1::oid AND c.relkind = 'r' AND c.relpersistence = 'p' AND am.amname = 'heap'
      AND NOT c.relispartition AND NOT c.relhasrules
      AND c.relreplident = 'd' AND c.reloptions IS NULL AND c.reltablespace = 0
      AND NOT EXISTS (SELECT FROM pg_catalog.pg_inherits h WHERE c.oid IN (h.inhrelid, h.inhparent))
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
    throw Error('新建传输需要普通堆表，且不含自定义存储、统计或复制标识设置');
  if (guard.rows[0]?.c1 !== 't') throw Error('来源定义依赖自定义类型、排序规则、函数或其他数据库对象');
  const { output, oid: relationOid } = await readPostgresStructureFacts(connection, table);
  if (oid !== relationOid ||
      output.indexes.some(index => !index.ready || !index.valid) ||
      output.constraints.some(item => item.inherited || (item.kind === 'n' && (!item.validated || item.definition.endsWith('NO INHERIT')))))
    throw Error('新建传输遇到未就绪索引或特殊非空约束');

  const { indexes, constraints } = await readPostgresStructureDefinitions(connection, oid, output);
  const triggers = await readPostgresStructureTriggers(connection, oid, output, deparsedTable);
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
function boundForeignKey(parent: ForeignTarget | undefined, key: string, fields: ReadonlySet<string>) {
  if (!parent || parent.keys.length > 128) throw Error('目标数据库缺少可引用的外键父表 ' + key);
  const indexes = parent.keys.filter(index => index.columns.length === fields.size && index.columns.every(column => fields.has(column.name)));
  if (!indexes.length) throw Error('目标外键父表缺少匹配的唯一键 ' + key);
  return { oid: parent.oid, indexes: indexes.map(index => index.oid) };
}

/** 只复制可完整重建的普通触发器。安装放在历史记录写入之后，避免重新触发业务逻辑。 */
async function prepareTransferTriggers(target: PostgresConnection, table: string, triggers: ReadonlyMap<string, StructureTrigger>,
  check: () => void) {
  const statements: string[] = [];
  const expected: { source: StructureTrigger; binding: Awaited<ReturnType<typeof bindPostgresStructureTrigger>> }[] = [];
  for (const [name, trigger] of triggers) {
    const blocked = postgresStructureTriggerBlocked(trigger);
    if (blocked) throw Error('无法随表迁移触发器 ' + name + '：' + blocked);
    const binding = await bindPostgresStructureTrigger(target, trigger);
    check();
    const { native } = trigger;
    statements.push(postgresTriggerDefinitionSql(table, name, binding.draft, false));
    if (native.mode !== 'O') statements.push(postgresTriggerModeSql(table, name, native.mode));
    statements.push(...commentSql('TRIGGER', quote(name) + ' ON ' + table, native.comment));
    expected.push({ source: trigger, binding });
  }
  const stamp = expected.map(({ source, binding }) =>
    [source.native.oid, source.native.functionOid, binding.oid, binding.argsHex, binding.fingerprint, binding.columns]);
  return { statements, stamp, verify(actual: ReadonlyMap<string, StructureTrigger>) {
    if (actual.size !== expected.length) throw Error('目标触发器数量与预览不同，整批未提交');
    for (const { source, binding } of expected) {
      const { native } = source;
      const trigger = actual.get(native.name);
      if (!trigger?.meta || trigger.meta.labeled || trigger.meta.customDependency || trigger.definitionKey !== source.definitionKey ||
          trigger.native.mode !== native.mode || trigger.native.comment !== native.comment || trigger.native.functionOid !== binding.oid ||
          trigger.native.argsHex !== binding.argsHex || trigger.meta.fingerprint !== binding.fingerprint ||
          JSON.stringify(trigger.meta.columns) !== JSON.stringify(binding.columns))
        throw Error('目标触发器定义、模式、备注或函数绑定与预览不同：' + native.name);
    }
  } };
}

/** 在全量写入和序列推进后才启用策略。角色按目标库的真实目录身份绑定。 */
async function prepareTransferPolicies(source: PostgresConnection, target: PostgresConnection, sourceOid: string,
  output: PostgresStructureResult, table: string, check: () => void) {
  const policies = await readPostgresStructurePolicies(source, sourceOid, output.policies ?? []);
  const expected: { policy: StructurePolicy; roles: string[] }[] = [];
  const statements: string[] = [];
  for (const [name, policy] of policies) {
    const blocked = postgresStructurePolicyBlocked(policy, undefined);
    if (blocked) throw Error('无法随表迁移策略 ' + name + '：' + blocked);
    const definition = policy.definition;
    if (!definition || !target.standardStrings) throw Error('策略定义或字符串模式未核对：' + name);
    const roles = await bindPostgresPolicyRoles(target, definition.roles);
    check();
    const qualifiedPolicy = quote(name) + ' ON ' + table;
    statements.push(postgresCreatePolicySql(qualifiedPolicy, definition), ...commentSql('POLICY', qualifiedPolicy, policy.native.comment));
    expected.push({ policy, roles });
  }
  statements.push(...postgresRowSecuritySql(table, { rowSecurity: false, forceRowSecurity: false },
    { enabled: output.rowSecurity, forced: output.forceRowSecurity }));
  const stamp = expected.map(({ policy, roles }) => [policy.native.oid, policy.native.roles, policy.columns, roles]);
  return { statements, stamp, async verify(oid: string, actual: PostgresStructureResult) {
    if (actual.rowSecurity !== output.rowSecurity || actual.forceRowSecurity !== output.forceRowSecurity ||
        (actual.policies?.length ?? 0) !== expected.length)
      throw Error('目标行级安全状态或策略数量与预览不同，整批未提交');
    const current = await readPostgresStructurePolicies(target, oid, actual.policies ?? []);
    for (const { policy, roles } of expected) {
      const item = current.get(policy.native.name);
      if (!item?.definition || item.native.rebuildBlocked || item.external || JSON.stringify(item.shape) !== JSON.stringify(policy.shape) ||
          JSON.stringify(item.columns) !== JSON.stringify(policy.columns) ||
          JSON.stringify(item.native.roles.map(role => role.oid).sort()) !== JSON.stringify(roles))
        throw Error('目标行级策略定义或角色绑定与预览不同：' + policy.native.name);
    }
    check();
  } };
}

/** 建表计划按目标限定名重放。新增数据后再安装原约束，保留未验证约束和自引用键的语义。 */
export async function preparePostgresTransferCreate(source: PostgresConnection, target: PostgresConnection,
  sourceTable: string, sourceOid: string, targetTable: string, withData: boolean, check: () => void,
  tablePairs?: readonly PostgresStructureTablePair[], batchTargets?: ReadonlySet<string>, projectedParents?: PostgresStructureBatchParents) {
  const left = await readPortableStructure(source, sourceTable, sourceOid);
  check();
  const enumPlans = await preparePostgresTransferEnums(target, left.enumColumns);
  check();
  const name = postgresRelationName(targetTable);
  const sourceCollation = left.columns.some(column => column.collation === 'pg_catalog."default"') ? await readPostgresDatabaseCollation(source) : undefined;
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
  const bindings = tablePairs && postgresStructurePairBindings(tablePairs);
  const foreignDefinitions = new Map(left.output.constraints.flatMap(item => item.foreign ? [[item.name, item.foreign] as const] : []));
  // 缺表补建沿用多表配对。自引用永远指向即将创建的表。
  const constraints = left.constraints.map(item => {
    const copied = { ...item, name: constraintNames.get(item.name) ?? item.name };
    const foreign = foreignDefinitions.get(item.name);
    if (!foreign || item.self || !bindings) return copied;
    const original = qualified(foreign.schema, foreign.table), destination = bindings.get(original);
    if (!destination || destination === original) return copied;
    if (!item.reference) throw Error('无法核对外键父表在来源定义中的引用位置：' + item.name);
    return { ...copied, reference: { ...item.reference, ...postgresRelationName(destination) } };
  });
  const children = [...indexes.map(index => index.name), ...[...copySequences.values()].map(sequence => sequence.relationName)];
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
    if (batchTargets?.has(key)) {
      if (bindings?.get(sourceParent) !== key)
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
  beforeData.push(`CREATE TABLE ${targetTable} (\n  ${columnSql.join(',\n  ')}\n) USING heap`);
  afterData.push(...commentSql('TABLE', targetTable, left.output.comment));
  const addConstraint = (item: typeof constraints[number]) => {
    const identifier = quote(item.name);
    const definition = item.self ? item.self.prefix + targetTable + item.self.tail : item.reference ? postgresForeignReferenceSql(item.reference) : item.definition;
    return [`ALTER TABLE ONLY ${targetTable} ADD CONSTRAINT ${identifier} ${definition}`,
      ...commentSql('CONSTRAINT', identifier + ' ON ' + targetTable, item.comment)];
  };
  afterData.push(...constraints.filter(item => item.kind !== 'f').flatMap(addConstraint));
  for (const index of indexes) {
    if (!index.constraint) afterData.push(`CREATE ${index.unique ? 'UNIQUE ' : ''}INDEX ${quote(index.name)} ON ${targetTable} ${index.definition}`);
    afterData.push(...commentSql('INDEX', qualified(name.schema, index.name), index.comment));
  }
  const foreignSql = constraints.filter(item => item.kind === 'f').flatMap(addConstraint);
  const triggerPlan = await prepareTransferTriggers(target, targetTable, left.triggers, check);
  const policyPlan = await prepareTransferPolicies(source, target, sourceOid, left.output, targetTable, check);

  const advance = withData ? [...copySequences.keys()].map(column => advancePostgresCopySequence(targetTable, column)) : [];
  const sequenceSignature = (sequences: typeof copySequences) => [...sequences].map(([column, seq]) =>
    [column, seq.relationName, seq.type, seq.identity, seq.options]);
  const fingerprint = (facts: Pick<PostgresStructureResult, 'comment'>, columns: typeof left.columns,
    sequences: typeof copySequences, constraints: typeof left.constraints, indexes: typeof left.indexes) =>
    JSON.stringify([facts.comment, columns, sequenceSignature(sequences), constraintsSignature(constraints), [...indexes].sort(byName)]);
  const expected = fingerprint(left.output, left.columns, copySequences, constraints, indexes);
  return { beforeData, afterData, foreignSql, triggerSql: triggerPlan.statements, policySql: policyPlan.statements, advance, referencedParents,
    enumPlans, enumColumns: left.enumColumns,
    relations: [targetTable, ...children.map(child => qualified(name.schema, child))],
    stamp: createHash('sha256').update(JSON.stringify([schemaOid, sourceCollation,
    [...left.sequences.values()].map(sequence => sequence.oid), [...parents.values()].map(parent => parent.stamp),
    [...pendingParents].map(([name, parent]) => [name, parent.key, parent.oid, [...parent.fields]]),
    enumPlans, beforeData, afterData, foreignSql, triggerPlan.statements, triggerPlan.stamp, policyPlan.statements, policyPlan.stamp, expected])).digest('hex'),
  async verify() {
    const { oid, foreignIds } = await readPostgresStructureFacts(target, targetTable);
    const actual = await readPortableStructure(target, targetTable, oid);
    if (actual.schemaOid !== schemaOid || fingerprint(actual.output, actual.columns, actual.sequences, actual.constraints, actual.indexes) !== expected)
      throw Error('新建目标表结构回读与来源不同，整批未提交');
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
    if (!policyPlan.statements.length) await policyPlan.verify(oid, actual.output);
  },
  async verifyPolicies() {
    if (!policyPlan.statements.length) return;
    const { oid, output } = await readPostgresStructureFacts(target, targetTable);
    await policyPlan.verify(oid, output);
  } };
}
