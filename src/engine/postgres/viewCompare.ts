import { createHash } from 'node:crypto';
import { z } from 'zod';
import { postgresDdlLiteral } from '../../shared/postgresCreateTable';
import { postgresViewColumnsSql, postgresViewOptionsSql, postgresViewQuery } from '../../shared/postgresCreateView';
import { postgresRelationName } from '../../shared/postgresSql';
import type { PostgresViewCompareInput, PostgresViewComparison, PostgresViewSyncAction } from '../../shared/postgresViewCompare';
import type { PostgresConnection } from './connection';
import { preflightPostgresNewRelation } from './createTable';
import { startPostgresStructureTransactions } from './structureCompare';
import { assertDistinctPostgresRelations } from './pairIdentity';
import { postgresViewLockSql, readPostgresViewFacts } from './viewDefinition';
import { postgresViewQueryShape, remapPostgresViewRelations } from './viewRelationRemap';

const budget = () => ({ rows: 2001, bytes: 2 * 1024 * 1024 });
const text = z.string();
const address = z.object({ kind: text, names: z.array(text), args: z.array(text) }).strict();
type Address = z.infer<typeof address>;
const column = z.object({ name: text, type: text, collation: text.nullable(), acl: text.nullable(), comment: text.nullable(),
  typeId: text, typeModifier: text, collationId: text }).strict();
const objectId = z.string().regex(/^\d+$/);
const binding = z.tuple([objectId, objectId, objectId]);
const json = (value: unknown) => JSON.stringify(value);
const stamp = (value: unknown) => createHash('sha256').update(json(value)).digest('hex');
const order = (key: unknown) => json(key);

/** 同一目录快照读取视图、输出列及重写规则的真实对象地址。 */
export async function readPostgresViewSnapshot(connection: PostgresConnection, relation: string) {
  const { schema, name } = postgresRelationName(relation);
  const facts = await readPostgresViewFacts(connection, schema, name, 'v', true);
  const attributes = await connection.query(`
    SELECT pg_catalog.jsonb_build_object(
      'name', a.attname::text, 'type', pg_catalog.format_type(a.atttypid, a.atttypmod),
      'collation', CASE WHEN c.oid IS NOT NULL THEN pg_catalog.format('%I.%I', ns.nspname, c.collname) END,
      'acl', a.attacl::text, 'comment', pg_catalog.col_description(a.attrelid, a.attnum),
      'typeId', a.atttypid::text, 'typeModifier', a.atttypmod::text, 'collationId', a.attcollation::text)::text
    FROM pg_catalog.pg_attribute a
    LEFT JOIN pg_catalog.pg_collation c ON c.oid = a.attcollation
    LEFT JOIN pg_catalog.pg_namespace ns ON ns.oid = c.collnamespace
    WHERE a.attrelid = $1::oid AND a.attnum > 0 AND NOT a.attisdropped ORDER BY a.attnum`, [facts.oid], budget());
  const refs = await connection.query(`
    SELECT pg_catalog.jsonb_build_object('kind', identified.type, 'names', identified.object_names,
      'args', COALESCE(identified.object_args, ARRAY[]::text[]))::text,
      d.refclassid::text, d.refobjid::text, d.refobjsubid::text,
      CASE WHEN d.refclassid = 'pg_catalog.pg_class'::regclass THEN d.refobjid::text
        WHEN d.refclassid = 'pg_catalog.pg_type'::regclass THEN (SELECT NULLIF(t.typrelid, 0)::text FROM pg_catalog.pg_type t WHERE t.oid = d.refobjid) END
    FROM pg_catalog.pg_rewrite r JOIN pg_catalog.pg_depend d
      ON d.classid = 'pg_catalog.pg_rewrite'::regclass AND d.objid = r.oid
    CROSS JOIN LATERAL pg_catalog.pg_identify_object_as_address(d.refclassid, d.refobjid, d.refobjsubid) identified
    WHERE r.ev_class = $1::oid AND r.rulename = '_RETURN' AND d.deptype = 'n'
      AND (d.refclassid <> 'pg_catalog.pg_class'::regclass OR d.refobjid <> r.ev_class)`, [facts.oid], budget());
  if (attributes.truncated || refs.truncated || attributes.rows.length !== facts.columns.length) throw Error('视图输出列或依赖目录超出预算');
  const columns = attributes.rows.map(row => column.parse(JSON.parse(String(row.c0))));
  const shape = columns.map(({ name, type, collation }) => ({ name, type, collation }));
  const deps = refs.rows.map(row => ({ address: address.parse(JSON.parse(String(row.c0))), binding: binding.parse([row.c1, row.c2, row.c3]),
    relation: objectId.nullable().parse(row.c4) }))
    .sort((a, b) => order(a.address) < order(b.address) ? -1 : order(a.address) > order(b.address) ? 1 : 0);
  return { facts, columns, shape, deps, detail: { definition: facts.definition.trim(), columns: shape,
    options: [...facts.options].sort(), comment: facts.comment } };
}

type Snapshot = Awaited<ReturnType<typeof readPostgresViewSnapshot>>;
const namedDependencies = (view: Snapshot) => view.deps.map(item => item.address);
export type PostgresViewDependency = Snapshot['deps'][number];
export type PostgresViewDependencyProjection = { source: string; target: string; oid?: string; pending: boolean; address?: Address };

/** 只解析目录地址，预览不会执行源视图的查询或 DDL。锁定后再核对实际重写规则绑定。 */
export async function resolvePostgresViewDependencies(target: PostgresConnection, deps: Address[], original?: string) {
  if (!deps.length) return [];
  const reply = await target.query(`
    WITH RECURSIVE resolved AS MATERIALIZED (
      SELECT d.ordinal, a.classid, a.objid, a.objsubid,
        (d.kind, d.names, d.args) = (identified.type, identified.object_names, COALESCE(identified.object_args, ARRAY[]::text[])) AS matches
      FROM pg_catalog.jsonb_to_recordset($1::jsonb) d(ordinal integer, kind text, names text[], args text[])
      CROSS JOIN LATERAL pg_catalog.pg_get_object_address(CASE WHEN d.kind LIKE '% column' THEN 'table column' ELSE d.kind END, d.names, d.args) a
      CROSS JOIN LATERAL pg_catalog.pg_identify_object_as_address(a.classid, a.objid, a.objsubid) identified
    ), reachable(oid) AS (
      SELECT objid FROM resolved WHERE classid = 'pg_catalog.pg_class'::regclass
      UNION
      SELECT d.refobjid FROM reachable p
      JOIN pg_catalog.pg_rewrite r ON r.ev_class = p.oid AND r.rulename = '_RETURN'
      JOIN pg_catalog.pg_depend d ON d.classid = 'pg_catalog.pg_rewrite'::regclass AND d.objid = r.oid
        AND d.refclassid = 'pg_catalog.pg_class'::regclass AND d.deptype = 'n' AND d.refobjid <> p.oid
      WHERE $2::oid IS NOT NULL
    )
    SELECT classid::text, objid::text, objsubid::text, EXISTS(SELECT FROM reachable WHERE oid = $2::oid), matches
    FROM resolved ORDER BY ordinal`, [json(deps.map((dep, ordinal) => ({ ...dep, ordinal }))), original ?? null], budget());
  if (reply.truncated || reply.rows.length !== deps.length) throw Error('目标视图依赖核对不完整');
  // PostgreSQL 统一用 table column 解析关系列，再反查实际类别，防止同名视图与表混用。
  if (reply.rows.some(row => row.c4 !== 't')) throw Error('目标视图依赖的对象类别或名称与来源不同');
  if (reply.rows.some(row => row.c3 === 't')) throw Error('同步会使目标视图直接或间接引用自身');
  return reply.rows.map(row => binding.parse([row.c0, row.c1, row.c2]));
}

export async function comparePostgresViews(source: PostgresConnection, target: PostgresConnection,
  input: PostgresViewCompareInput, writing: boolean, check: () => void) {
  await startPostgresStructureTransactions(source, target, writing);
  if (source.database === target.database && input.source.table === input.target.table) await assertDistinctPostgresRelations(source, target);
  const targetName = postgresRelationName(input.target.table);
  if (writing && !input.create) await target.query(postgresViewLockSql(input.target.table, targetName.schema), undefined, budget(), undefined, 'extended');
  check();
  return readPostgresViewComparison(source, target, input, check);
}

/** 批量计划沿用同一快照读取单个视图的比较结果。 */
export async function readPostgresViewComparison(source: PostgresConnection, target: PostgresConnection,
  input: Pick<PostgresViewCompareInput, 'source' | 'target' | 'create'>, check: () => void) {
  const targetName = postgresRelationName(input.target.table);
  const left = await readPostgresViewSnapshot(source, input.source.table);
  check();
  const right = input.create ? undefined : await readPostgresViewSnapshot(target, input.target.table);
  const differences: PostgresViewComparison['differences'] = [];
  const permission = right && !right.facts.editable ? '当前账号需要目标视图的所有者权限和 schema 建表权限' : undefined;
  if (!right) differences.push({ action: 'create' });
  else {
    if (left.detail.definition !== right.detail.definition || json(left.shape) !== json(right.shape) ||
      json(namedDependencies(left)) !== json(namedDependencies(right))) {
      const compatible = json(left.shape.slice(0, right.shape.length)) === json(right.shape);
      differences.push({ action: 'definition', blocked: permission ?? (compatible ? undefined : '目标已有输出列的名称、顺序、类型和排序规则须保持一致') });
    }
    if (json(left.detail.options) !== json(right.detail.options)) differences.push({ action: 'options', blocked: permission });
    if (left.detail.comment !== right.detail.comment) differences.push({ action: 'comment', blocked: permission });
  }
  const report = { stamp: stamp([left, right]), source: left.detail, target: right?.detail, differences };
  check();
  return { left, right, report, targetName };
}

export async function preparePostgresViewSync(target: PostgresConnection, table: string,
  snapshots: Awaited<ReturnType<typeof readPostgresViewComparison>>, selected: PostgresViewSyncAction[], check: () => void,
  project?: (dependency: PostgresViewDependency) => PostgresViewDependencyProjection | undefined,
  pendingType?: (dependency: PostgresViewDependency) => boolean) {
  const { left, right, report, targetName } = snapshots;
  if (selected.some(action => !report.differences.some(item => item.action === action && !item.blocked))) throw Error('所选视图差异已不可同步');
  const replaceDefinition = !right || selected.includes('definition');
  const definition = replaceDefinition ? left : right;
  const options = !right || selected.includes('options') ? left.detail.options : right.detail.options;
  const comment = !right || selected.includes('comment') ? left.detail.comment : right.detail.comment;
  const namespace = right?.facts.namespace ?? await preflightPostgresNewRelation(target, { database: target.database, schema: targetName.schema },
    targetName.name, left.facts.columns, '视图');
  const projected = definition.deps.map(dep => {
    const projection = replaceDefinition ? project?.(dep) : undefined;
    return { dep, projection, address: projection?.address ?? dep.address };
  }).sort((a, b) => order(a.address) < order(b.address) ? -1 : order(a.address) > order(b.address) ? 1 : 0);
  const dependencies = projected.map(item => item.address);
  const projections = projected.map(item => item.projection);
  const external = <T>(items: T[]) => items.filter((_item, index) =>
    !projections[index]?.pending && !(replaceDefinition && pendingType?.(projected[index].dep)));
  const bindings = replaceDefinition ? await resolvePostgresViewDependencies(target, external(dependencies), project ? undefined : right?.facts.oid)
    : projected.map(item => item.dep.binding);
  check();
  const mapping = new Map(projections.flatMap(item => item?.address ? [[item.source, item.target] as const] : []));
  const sql: string[] = [];
  let queryShape: string | undefined;
  if (replaceDefinition || selected.includes('options')) {
    const original = postgresViewQuery(definition.detail.definition);
    const query = mapping.size ? await remapPostgresViewRelations(original, mapping) : original;
    queryShape = mapping.size ? await postgresViewQueryShape(query) : undefined;
    check();
    sql.push((right ? 'CREATE OR REPLACE VIEW ' : 'CREATE VIEW ') + table + postgresViewColumnsSql(definition.facts.columns) +
      postgresViewOptionsSql(options) + ' AS\n' + query);
  }
  if (selected.includes('comment') || !right && comment !== null)
    sql.push('COMMENT ON VIEW ' + table + ' IS ' + (comment === null ? 'NULL' : postgresDdlLiteral(comment)));
  return { sql, mappedRelations: Array.from(mapping, ([source, target]) => ({ source, target })),
    stamp: stamp([report.stamp, sql, namespace, bindings, projections]), async apply() {
    // 同批关系就绪后解析完整地址，再核对预览时已有的依赖和目标实际绑定。
    const resolved = replaceDefinition && (project || pendingType)
      ? await resolvePostgresViewDependencies(target, dependencies, right?.facts.oid) : bindings;
    if (json(external(resolved)) !== json(bindings)) throw Error('目标视图依赖已变化，请重新预览');
    const planned = new Map<string, string>();
    for (const entry of projections) {
      if (!entry || planned.has(entry.target)) continue;
      const oid = entry.oid ?? (await target.query('SELECT pg_catalog.to_regclass($1)::oid::text', [entry.target], budget())).rows[0]?.c0;
      if (typeof oid !== 'string') throw Error('未能核对同批目标依赖 ' + entry.target);
      planned.set(entry.target, oid);
    }
    check();
    for (const statement of sql) {
      await target.query(statement, undefined, budget(), undefined, 'extended');
      check();
    }
    const actual = await readPostgresViewSnapshot(target, table);
    const matchesQuery = queryShape ? await postgresViewQueryShape(actual.detail.definition) === queryShape : actual.detail.definition === definition.detail.definition;
    if (actual.facts.namespace !== namespace || !matchesQuery ||
      json(actual.shape) !== json(definition.shape) || json(actual.detail.options) !== json(options) || actual.detail.comment !== comment ||
      json(namedDependencies(actual)) !== json(dependencies) || json(actual.deps.map(item => item.binding)) !== json(resolved) ||
      projections.some((entry, index) => entry && actual.deps[index]?.relation !== planned.get(entry.target)))
      throw Error('目标视图定义、属性或实际依赖与预览不同，未提交');
    const preserved = (view: Snapshot) => [view.facts.oid, view.facts.owner, view.facts.acl, view.columns.slice(0, right?.columns.length)];
    if (right && json(preserved(actual)) !== json(preserved(right))) throw Error('目标视图身份、授权或原列属性已变化，未提交');
    check();
  } };
}
