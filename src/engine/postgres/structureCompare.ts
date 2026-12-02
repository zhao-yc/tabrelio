import { createHash } from 'node:crypto';
import { postgresDdlLiteral } from '../../shared/postgresCreateTable';
import { postgresIdentifier as quote, postgresRelationName } from '../../shared/postgresSql';
import type { PostgresTableOutcome } from '../../shared/postgresTable';
import type { PostgresStructureCompareInput, PostgresStructureComparison, PostgresStructureDifference,
  PostgresStructureDifferenceCategory, PostgresStructureTablePair } from '../../shared/postgresStructureCompare';
import type { PostgresConnection } from './connection';
import { startPostgresDdl } from './createTable';
import { readPostgresForeignTarget } from './foreignKeyEdit';
import { readPostgresStructureFacts } from './relationStructure';
import { readPostgresColumnDropEffects, type PostgresColumnDropEffects } from './structureColumnDrop';
import { readPostgresStructureDefinitions } from './structureDefinitions';
import { assertDistinctPostgresRelations } from './tableTransfer';
import { containsPostgresSequenceCall, readPostgresDatabaseCollation } from './tableTransferCreate';
import { isPostgresStructureConstant, postgresStructureTypeChange, validatePostgresStructureConversions,
  verifyPostgresStructureConvertedDefault, type PostgresStructureConversionCheck } from './structureTypeChange';
import { postgresGenerationFormula, postgresStructureGenerationChange, readPostgresGenerationInputs,
  verifyPostgresGenerationValues } from './structureGeneration';
import type { PostgresStructureGenerationEdit } from '../../shared/postgresStructureCompare';

const budget = () => ({ rows: 8192, bytes: 4 * 1024 * 1024 });
const small = () => ({ rows: 2, bytes: 8192 });
const id = (category: PostgresStructureDifferenceCategory, name: string) => JSON.stringify([category, name]);
const qualified = (schema: string, name: string) => quote(schema) + '.' + quote(name);
const tableName = (table: string) => {
  const { schema, name } = postgresRelationName(table);
  return qualified(schema, name);
};
export { tableName as postgresStructureTableName };
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const browseOnly = '此差异可查看定义';
const dependencyError = '来源定义依赖目标库尚未核对的自定义对象';
const columnCategories = new Set(['default', 'nullability', 'column-comment']);
const phase = { dropForeignKey: 0, dropDependency: 1, prepareGeneration: 2, baseColumn: 3, addColumn: 4, generation: 5,
  dropGenerated: 6, dropColumn: 7, columnAttribute: 8, addConstraint: 9, addIndex: 10, addForeignKey: 11, comment: 12 };

type Facts = Awaited<ReturnType<typeof readPostgresStructureFacts>>;
type Column = Facts['output']['columns'][number];
type Definitions = Awaited<ReturnType<typeof readPostgresStructureDefinitions>>;
type Constraint = Definitions['constraints'][number];
type Entry = { category: PostgresStructureDifferenceCategory; name: string; value: string; signature: string };
type RedirectedParent = { source: string; target: string; original: string; blocked?: string };

const constraintDefinition = (constraint: Constraint) => {
  if (constraint.self) return constraint.self.prefix + '当前表' + constraint.self.tail;
  const reference = constraint.reference;
  return reference ? reference.prefix + qualified(reference.schema, reference.name) + reference.tail : constraint.definition;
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
    (column.identity ? ` GENERATED ${column.identity === 'a' ? 'ALWAYS' : 'BY DEFAULT'} AS IDENTITY` : '') +
    (column.generation ? ` GENERATED ALWAYS AS (${column.generationExpression}) ${column.generation === 's' ? 'STORED' : 'VIRTUAL'}` : '');
}

/** 依赖校验按单个字段、约束或索引处理，表中其它对象的依赖不影响本次所选差异。 */
async function readDependencies(connection: PostgresConnection, oid: string) {
  const result = await connection.query(`
    WITH objects(kind, name, classid, objid, objsubid, parent, parent_index) AS (
      SELECT 'column', a.attname, 'pg_catalog.pg_class'::regclass::oid, a.attrelid, a.attnum::int, 0::oid, 0::oid
      FROM pg_catalog.pg_attribute a WHERE a.attrelid=$1::oid AND a.attnum>0 AND NOT a.attisdropped
      UNION ALL SELECT 'column', a.attname, 'pg_catalog.pg_attrdef'::regclass::oid, d.oid, 0, 0, 0
      FROM pg_catalog.pg_attrdef d JOIN pg_catalog.pg_attribute a ON a.attrelid=d.adrelid AND a.attnum=d.adnum WHERE d.adrelid=$1::oid
      UNION ALL SELECT 'constraint', conname, 'pg_catalog.pg_constraint'::regclass::oid, oid, 0, confrelid, conindid
      FROM pg_catalog.pg_constraint WHERE conrelid=$1::oid
      UNION ALL SELECT 'index', c.relname, 'pg_catalog.pg_class'::regclass::oid, c.oid, 0, 0, 0
      FROM pg_catalog.pg_index x JOIN pg_catalog.pg_class c ON c.oid=x.indexrelid WHERE x.indrelid=$1::oid
    )
    SELECT o.kind, o.name, pg_catalog.bool_and(NOT EXISTS (
      SELECT FROM pg_catalog.pg_depend d WHERE d.classid=o.classid AND d.objid=o.objid AND d.objsubid=o.objsubid
        AND d.refobjid>=16384
        AND NOT (d.refclassid='pg_catalog.pg_class'::regclass AND (
          (d.refobjid=$1::oid AND (d.refobjsubid>0 OR d.deptype IN ('a','i'))) OR d.refobjid IN (o.parent,o.parent_index)))
        AND NOT EXISTS (SELECT FROM objects local WHERE local.classid=d.refclassid AND local.objid=d.refobjid
          AND local.objsubid=d.refobjsubid AND local.objid<>$1::oid)
    ))
    FROM objects o GROUP BY o.kind,o.name
  `, [oid], budget());
  if (result.truncated) throw Error('PostgreSQL 结构依赖目录超过预算');
  return new Set(result.rows.flatMap(row => row.c2 === 't' ? [JSON.stringify([row.c0, row.c1])] : []));
}

function policyShape(policy: NonNullable<Facts['output']['policies']>[number]) {
  const { oid: _oid, roles, rebuildBlocked: _blocked, ...shape } = policy;
  return { ...shape, roles: roles.map(role => role.name).sort() };
}

/** 用服务器目录比较真实定义。全表字段顺序同时用于提交前的目标回读。 */
async function readSnapshot(connection: PostgresConnection, table: string) {
  const facts = await readPostgresStructureFacts(connection, table);
  const output = facts.output;
  if (output.kind !== 'r' && output.kind !== 'p') throw Error('PostgreSQL 结构比较需要表');
  const definitions = await readPostgresStructureDefinitions(connection, facts.oid, output);
  const dependencies = await readDependencies(connection, facts.oid);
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

  const entries = new Map<string, Entry>();
  const columns = new Map(output.columns.map(column => [column.name, column]));
  const indexes = new Map(definitions.indexes.map(index => [index.name, index]));
  const constraints = new Map(definitions.constraints.map(constraint => [constraint.name, constraint]));
  for (const column of columns.values()) {
    addEntry(entries, 'column', column.name, declaration(column));
    if (column.defaultExpression !== null) addEntry(entries, 'default', column.name, column.defaultExpression);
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
  const options = [output.kind, output.partitionKey, output.partitionBound, output.rowSecurity, output.forceRowSecurity, state.c2];
  addEntry(entries, 'table-options', '', JSON.stringify(options));
  for (const trigger of output.triggers?.filter(item => !item.internal) ?? []) {
    const definition = trigger.definition.replace(' ON ' + state.c1 + ' ', ' ON 当前表 ');
    addEntry(entries, 'trigger', trigger.name, definition, [definition, trigger.mode, trigger.comment]);
  }
  for (const policy of output.policies ?? []) {
    const normalized = policyShape(policy);
    addEntry(entries, 'policy', policy.name, JSON.stringify(normalized, null, 2));
  }
  const order = [...columns.keys()];
  const stamp = digest([facts.oid, state.c0, output.editStamp, order, [...entries], [...dependencies].sort(), databaseCollation,
    expressions.map(column => generationInputs.get(column.name)),
    [...facts.indexIds], [...facts.keyIds], [...facts.checkIds], [...facts.foreignIds]]);
  return { facts, sql: tableName(table), entries, columns, indexes, constraints, dependencies, generationInputs, order, stamp, databaseCollation };
}

type Snapshot = Awaited<ReturnType<typeof readSnapshot>>;

export function postgresStructurePairBindings(pairs: readonly PostgresStructureTablePair[]) {
  const bindings = new Map(pairs.map(pair => [tableName(pair.source), tableName(pair.target)]));
  if (bindings.size !== pairs.length || new Set(bindings.values()).size !== pairs.length) throw Error('结构同步含重复表配对');
  return bindings;
}

/** 以来源外键的目录身份选择目标父表。只替换目录确认的引用位置，保留字段列表、动作和验证状态。 */
function projectForeignTargets(snapshot: Snapshot, bindings?: ReadonlyMap<string, string>) {
  const redirected = new Map<string, RedirectedParent>();
  if (!bindings?.size) return { snapshot, redirected };
  const constraints = new Map(snapshot.constraints), entries = new Map(snapshot.entries);
  for (const item of snapshot.facts.output.constraints) {
    const constraint = constraints.get(item.name);
    if (!item.foreign || !constraint || constraint.self) continue;
    const source = qualified(item.foreign.schema, item.foreign.table), target = bindings.get(source);
    if (!target || target === source) continue;
    redirected.set(item.name, { source, target, original: entries.get(id('constraint', item.name))!.value,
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

function blocked(entry: Entry, source: Snapshot, target: Snapshot, removal?: PostgresColumnDropEffects) {
  const { category, name } = entry;
  if (!target.facts.output.editStamp || target.facts.output.kind !== 'r') return '目标需要有结构修改权限的普通表';
  const left = source.columns.get(name), right = target.columns.get(name);
  if (category === 'column') {
    if (!left) {
      if (!removal) return '删除字段及其依赖需单独核对';
      if (removal.blocked.length) return '删除字段依赖范围外对象：' + removal.blocked.join('、');
      // 用户触发器可以在函数体动态读取 NEW 或 OLD，依赖目录无法证明删列后仍能运行。
      if (target.facts.output.triggers?.some(trigger => !trigger.internal)) return '删除字段前需核对目标用户触发器';
      return undefined;
    }
    if (left.generation || right?.generation) {
      const generation = postgresStructureGenerationChange(left, right);
      if (!generation) return '此生成方式、类型或排序规则变更需单独核对';
      if ((target.facts.output.serverVersion ?? 0) < generation.minVersion)
        return '此生成列操作需要目标 PostgreSQL ' + generation.minVersion / 10000 + ' 或更新版本';
    } else if (right && !postgresStructureTypeChange(left, right)) return '此字段类型或排序规则变更需单独核对';
    if (left.identity || (left.defaultExpression && containsPostgresSequenceCall(left.defaultExpression)))
      return '源字段依赖独立序列';
    if (!source.dependencies.has(id('column', name))) return dependencyError;
  }
  if (category === 'default' || category === 'nullability') {
    if (!left || !right) return browseOnly;
    if (left.identity || right.identity ||
        [left.defaultExpression, right.defaultExpression].some(expression => !!expression && containsPostgresSequenceCall(expression)))
      return '字段由生成表达式或序列管理';
    if (category === 'default') {
      if (left.generation || (right.generation && (
          postgresStructureGenerationChange(left, right)?.operation !== 'detach' || (target.facts.output.serverVersion ?? 0) < 130000)))
        return '字段由生成表达式管理';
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

function comparison(source: Snapshot, target: Snapshot, drops: ReadonlyMap<string, PostgresColumnDropEffects>,
  redirected: ReadonlyMap<string, RedirectedParent>): PostgresStructureComparison {
  const differences: PostgresStructureDifference[] = [];
  for (const key of new Set([...source.entries.keys(), ...target.entries.keys()])) {
    const left = source.entries.get(key), right = target.entries.get(key), entry = (left ?? right)!;
    const reference = entry.category === 'constraint' ? redirected.get(entry.name) : undefined;
    if (left?.signature === right?.signature && !reference?.blocked) continue;
    if (columnCategories.has(entry.category) && (!source.columns.has(entry.name) || !target.columns.has(entry.name))) continue;
    const drop = entry.category === 'column' && !left ? drops.get(entry.name) : undefined;
    const detail = (side: Snapshot, item?: Entry) => item && entry.category === 'column' && (!left || !right)
      ? [item.value, ...[...columnCategories].flatMap(category => {
        const property = side.entries.get(JSON.stringify([category, entry.name]));
        return property ? [property.category === 'default' ? 'DEFAULT ' + property.value : property.value] : [];
      })].join('\n') : item?.value;
    differences.push({ id: key, category: entry.category, name: entry.name, source: reference?.original ?? detail(source, left), target: detail(target, right),
      foreignBinding: reference && { source: reference.source, target: reference.target },
      blocked: reference?.blocked ?? blocked(entry, source, target, drop), removal: drop && {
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
  return { stamp: digest([source.stamp, target.stamp, [...drops]]), differences };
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
    await target.query('LOCK TABLE ONLY ' + tableName(input.target.table) + ' IN ACCESS EXCLUSIVE MODE', undefined, small());
    await target.query("SET LOCAL statement_timeout = '120s'", undefined, small());
  }
  return readPostgresStructureSnapshots(source, target, input.source.table, input.target.table, check, bindings);
}

export async function startPostgresStructureTransactions(source: PostgresConnection, target: PostgresConnection, writing: boolean) {
  await startPostgresDdl(source, true);
  await source.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ', undefined, small());
  await startPostgresDdl(target, !writing);
  await target.query('SET TRANSACTION ISOLATION LEVEL ' + (writing ? 'READ COMMITTED' : 'REPEATABLE READ'), undefined, small());
  for (const connection of [source, target]) await connection.query('SET LOCAL quote_all_identifiers = off', undefined, small());
}

export async function readPostgresStructureSnapshots(source: PostgresConnection, target: PostgresConnection,
  leftTable: string, rightTable: string, check: () => void, bindings?: ReadonlyMap<string, string>) {
  const { snapshot: left, redirected } = projectForeignTargets(await readSnapshot(source, leftTable), bindings);
  check();
  const right = await readSnapshot(target, rightTable);
  const drops = await readPostgresColumnDropEffects(target, right.facts.oid,
    right.facts.output.editStamp ? right.order.filter(name => !left.columns.has(name)) : []);
  check();
  return { left, right, drops, report: comparison(left, right, drops, redirected) };
}

const comment = (object: string, value: string | null) => 'COMMENT ON ' + object + ' IS ' + (value === null ? 'NULL' : postgresDdlLiteral(value));
type ForeignSignature = { schema: string; name: string; fields: string[] };
type ForeignParent = { oid: string; indexes: string[]; stamp?: string; afterKeys?: ForeignSignature };
export type PostgresStructureBatchParents = {
  keys(table: string): Promise<{ oid: string; keys: string[][] } | undefined>;
};
const matchesForeignFields = (key: string[], fields: string[]) => key.length === fields.length && key.every(name => fields.includes(name));

/** 目标投影只改变所选差异，未选定义也在提交前核对。解除依赖、字段变更、键与外键按顺序执行。 */
export async function preparePostgresStructureSync(target: PostgresConnection, pair: Awaited<ReturnType<typeof readPostgresStructurePair>>,
  selected: readonly string[], check: () => void, batch?: PostgresStructureBatchParents) {
  const { left, right, drops, report } = pair;
  const diffs = new Map(report.differences.map(item => [item.id, item]));
  const entries = selected.map(key => {
    const diff = diffs.get(key);
    if (!diff || diff.blocked) throw Error('所选差异不可同步 ' + (diff?.name ?? ''));
    return diff;
  });
  const expected = new Map(right.entries), order = [...right.order];
  const updates: { phase: number; sql: string; foreign?: string }[] = [];
  const add = (phase: number, sql: string, foreign?: string) => updates.push({ phase, sql, foreign });
  const desired = (key: string) => {
    const value = left.entries.get(key);
    if (value) expected.set(key, value);
    else expected.delete(key);
  };
  const alter = 'ALTER TABLE ONLY ' + right.sql + ' ';
  const newColumns = new Set(entries.filter(entry => entry.category === 'column' && !right.columns.has(entry.name)).map(entry => entry.name));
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
        add(phase.addColumn, alter + 'ADD COLUMN ' + identifier + ' ' + declaration(source) +
          (source.defaultExpression === null ? '' : ' DEFAULT (' + source.defaultExpression + ')') + (source.nullable ? '' : ' NOT NULL'));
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
        if (destination.defaultExpression !== null) {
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
      if (source.type !== destination.type && !selected.includes(id('column', name))) throw Error('同步默认值前请同步兼容的字段定义 ' + name);
      if (destination.generation && !selected.includes(id('column', name))) throw Error('请一并选择转为普通字段的生成列 ' + name);
      if (source.defaultExpression !== null || !droppedDefaults.has(name))
        add(phase.columnAttribute, alter + 'ALTER COLUMN ' + identifier + (source.defaultExpression === null ? ' DROP DEFAULT' : ' SET DEFAULT (' + source.defaultExpression + ')'));
    } else if (category === 'nullability' && source) {
      const relaxingFormula = source.nullable && destination?.generation && selected.includes(id('column', name));
      add(relaxingFormula ? phase.prepareGeneration : phase.columnAttribute,
        alter + 'ALTER COLUMN ' + identifier + (source.nullable ? ' DROP NOT NULL' : ' SET NOT NULL'));
    } else if (category === 'column-comment' && source) {
      add(phase.comment, comment('COLUMN ' + right.sql + '.' + identifier, source.comment));
    } else if (category === 'table-comment') {
      add(phase.comment, comment('TABLE ' + right.sql, left.facts.output.comment));
    } else if (category === 'constraint') {
      const before = right.constraints.get(name), after = left.constraints.get(name);
      const backing = [...left.indexes.values()].find(index => index.constraint === name);
      const oldBacking = [...right.indexes.values()].find(index => index.constraint === name);
      if (before && after && constraintDefinition(before) === constraintDefinition(after) && before.validated === after.validated &&
          before.foreignTypes === after.foreignTypes && backing?.definition === oldBacking?.definition) {
        if (before.comment !== after.comment) add(phase.comment, comment('CONSTRAINT ' + identifier + ' ON ' + right.sql, after.comment));
        if (backing && backing.comment !== oldBacking?.comment)
          add(phase.comment, comment('INDEX ' + qualified(right.facts.output.schema, backing.name), backing.comment));
        continue;
      }
      if (before) add(before.kind === 'f' ? phase.dropForeignKey : phase.dropDependency, alter + 'DROP CONSTRAINT ' + identifier + ' RESTRICT');
      if (!after) continue;
      const details = left.facts.output.constraints.find(item => item.name === name)!;
      if (after.kind === 'p' && details.keyColumns?.some(column => expected.get(id('nullability', column))?.value !== 'NOT NULL'))
        throw Error('请一并选择主键所用字段及非空设置 ' + name);
      if (details.foreign && !after.self) {
        const { schema, name: table } = after.reference ?? { schema: details.foreign.schema, name: details.foreign.table };
        const qualifier = qualified(schema, table), { pairs } = details.foreign;
        const fields = [...new Set(pairs.map(pair => pair.remote))];
        const projected = await batch?.keys(qualifier);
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
      add(after.kind === 'f' ? phase.addForeignKey : phase.addConstraint, alter + 'ADD CONSTRAINT ' + identifier + ' ' +
        (after.self ? after.self.prefix + right.sql + after.self.tail : constraintDefinition(after)), after.kind === 'f' ? name : undefined);
      if (typeof after.comment === 'string') add(phase.comment, comment('CONSTRAINT ' + identifier + ' ON ' + right.sql, after.comment));
      if (typeof backing?.comment === 'string') add(phase.comment, comment('INDEX ' + qualified(right.facts.output.schema, backing.name), backing.comment));
    } else if (category === 'index') {
      const before = right.indexes.get(name), after = left.indexes.get(name);
      const schemaIndex = qualified(right.facts.output.schema, name);
      if (before && after && before.unique === after.unique && before.definition === after.definition) {
        add(phase.comment, comment('INDEX ' + schemaIndex, after.comment));
        continue;
      }
      if (before) add(phase.dropDependency, 'DROP INDEX ' + schemaIndex + ' RESTRICT');
      if (after) {
        add(phase.addIndex, 'CREATE ' + (after.unique ? 'UNIQUE ' : '') + 'INDEX ' + identifier + ' ON ' + right.sql + ' ' + after.definition);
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
  const statements = updates.sort((a, b) => a.phase - b.phase).map(item => item.sql);
  if (!statements.length) throw Error('没有可执行的结构变更');
  await validatePostgresStructureConversions(target, right.sql, conversions, check);
  const firstDrop = updates.findIndex(item => item.phase === phase.dropGenerated || item.phase === phase.dropColumn);
  return { statements, generationEdits, columnDrops, steps: updates, checkedColumns: conversions.filter(item => item.change.invalid).map(item => item.name),
    stamp: digest([report.stamp, statements, [...foreignParents]]),
    async execute(index: number) {
      const step = updates[index];
      if (index === firstDrop) await verifyDropDependencies();
      const binding = step.foreign ? foreignParents.get(step.foreign) : undefined;
      if (binding?.afterKeys) {
        const native = await readPostgresForeignTarget(target, binding.afterKeys);
        if (!native || native.oid !== binding.oid || native.keys.length > 128) throw Error('目标外键父表身份已变化，事务未提交');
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
      if (final.facts.oid !== right.facts.oid || JSON.stringify(final.order) !== JSON.stringify(order) ||
          final.entries.size !== expected.size)
        throw Error('目标实际结构与所选变更不一致，事务未提交');
      for (const [key, value] of expected) {
        const actual = final.entries.get(key);
        const conversion = retainedDefaults.get(key);
        const matches = conversion && actual
          ? await verifyPostgresStructureConvertedDefault(target, conversion, actual.value)
          : !conversion && actual?.signature === value.signature;
        if (!matches) throw Error('目标实际结构与所选变更不一致，事务未提交：' + value.name);
        if (conversion) check();
      }
      for (const [name, parent] of foreignParents) {
        const actual = final.facts.foreignIds.get(name);
        if (actual?.reference !== parent.oid || !parent.indexes.includes(actual.index))
          throw Error('目标外键父表身份已变化，事务未提交');
      }
      if (releasedSequences.size) {
        const result = await target.query('SELECT NOT EXISTS (SELECT FROM pg_catalog.pg_class WHERE oid=ANY($1::oid[]))',
          [[...releasedSequences]], small());
        if (result.truncated || result.rows[0]?.c0 !== 't') throw Error('字段所属序列仍存在，事务未提交');
      }
      await verifyPostgresGenerationValues(target, right.sql, recomputed);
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
