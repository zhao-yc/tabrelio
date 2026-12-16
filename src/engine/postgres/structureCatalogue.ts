import { postgresIdentifier, postgresRelationName } from '../../shared/postgresSql';
import { postgresStructureCatalogueLimit as objectLimit, postgresStructureSchemaPairSchema, type PostgresStructureCatalogueObject, type PostgresStructureSchema,
  type PostgresStructureDependencies, type PostgresStructureDependenciesInput, type PostgresStructureDependency } from '../../shared/postgresStructureCompare';
import type { PostgresConnection } from './connection';

/** 只查对端实际候选中的名称占用，避免大型库的无关索引耗尽比较目录预算。 */
export async function readPostgresStructureOccupants(connection: PostgresConnection, names: string[]): Promise<PostgresStructureCatalogueObject[]> {
  const targets = [...new Set(names)].map(label => {
    const { schema, name } = postgresRelationName(label);
    return { label, schema_name: schema, relation_name: name };
  });
  const result = await connection.query(`
    SELECT item.label FROM pg_catalog.jsonb_to_recordset($1::jsonb) AS item(label text, schema_name text, relation_name text)
    JOIN pg_catalog.pg_namespace n ON n.nspname = item.schema_name::pg_catalog.name AND n.nspname::text = item.schema_name
    JOIN pg_catalog.pg_class c ON c.relnamespace = n.oid AND c.relname = item.relation_name::pg_catalog.name AND c.relname::text = item.relation_name
    WHERE pg_catalog.has_schema_privilege(n.oid,'USAGE')
  `, [JSON.stringify(targets)], { rows: targets.length, bytes: 8 * 1024 * 1024 });
  if (result.truncated) throw Error('PostgreSQL 对象名称占用查询超过读取预算');
  return result.rows.map(({ c0: name }) => {
    if (typeof name !== 'string') throw Error('PostgreSQL 对象名称占用回包不完整');
    return { name, kind: 'occupied' };
  });
}

/** 独立读取可访问的 schema，大库也能在扫描对象之前先限定比较范围。 */
export async function readPostgresStructureSchemas(connection: PostgresConnection): Promise<PostgresStructureSchema[]> {
  const result = await connection.query(`
    SELECT nspname, pg_catalog.has_schema_privilege(oid,'CREATE')
    FROM pg_catalog.pg_namespace
    WHERE nspname !~ '^pg_' AND nspname <> 'information_schema' AND pg_catalog.has_schema_privilege(oid,'USAGE')
    ORDER BY nspname LIMIT ${objectLimit + 1}
  `, undefined, { rows: objectLimit + 1, bytes: 8 * 1024 * 1024 });
  if (result.truncated || result.rows.length > objectLimit) throw Error('PostgreSQL schema 目录超过读取预算');
  return result.rows.flatMap(({ c0: name, c1: canCreate }) => {
    if (typeof name !== 'string' || canCreate !== 't' && canCreate !== 'f') throw Error('PostgreSQL schema 目录回包不完整');
    return postgresStructureSchemaPairSchema.shape.source.safeParse(name).success ? [{ name, canCreate: canCreate === 't' }] : [];
  });
}

/** schema 限定在数据库目录查询中应用，再使用原有的可比较对象权限及读取预算。 */
export async function readPostgresStructureCatalogue(connection: PostgresConnection, schema?: string): Promise<PostgresStructureCatalogueObject[]> {
  const result = await connection.query(`
    SELECT n.nspname, c.relname, CASE WHEN c.relkind = 'v' THEN 'view' ELSE 'table' END, c.relispartition
    FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema' AND pg_catalog.has_schema_privilege(n.oid,'USAGE')
      AND ($1::text IS NULL OR n.nspname = $1::pg_catalog.name AND n.nspname::text = $1::text)
      AND CASE WHEN c.relkind IN ('r','p') THEN pg_catalog.has_table_privilege(c.oid,'SELECT')
        WHEN c.relkind = 'v' AND c.relpersistence = 'p' THEN
          pg_catalog.has_table_privilege(c.oid,'SELECT') OR pg_catalog.pg_has_role(c.relowner,'USAGE')
        ELSE FALSE END
    ORDER BY n.nspname, c.relname LIMIT ${objectLimit + 1}
  `, [schema ?? null], { rows: objectLimit, bytes: 8 * 1024 * 1024 });
  if (result.truncated || result.rows.length > objectLimit) throw Error('PostgreSQL 结构比较目录超过读取预算');
  return result.rows.map(({ c0: schema, c1: relation, c2: kind, c3: partition }) => {
    if (typeof schema !== 'string' || typeof relation !== 'string' || kind !== 'table' && kind !== 'view')
      throw Error('PostgreSQL 结构比较目录回包不完整');
    return { name: postgresIdentifier(schema) + '.' + postgresIdentifier(relation), kind, ...(partition === 't' ? { partition: true as const } : {}) };
  });
}

/** 每轮只查已解析的目录身份及其直接依赖，不执行视图定义，也不读取表数据。 */
export async function readPostgresStructureDependencies(connection: PostgresConnection,
  objects: PostgresStructureDependenciesInput['objects']): Promise<PostgresStructureDependencies> {
  const requests = objects.map(({ name: label, kind }) => {
    const { schema, name } = postgresRelationName(label);
    return { label, schema_name: schema, relation_name: name, kind };
  });
  const limit = 1024;
  const result = await connection.query(`
    WITH chosen AS MATERIALIZED (
      SELECT c.oid, c.relkind, item.label
      FROM pg_catalog.jsonb_to_recordset($1::jsonb) item(label text, schema_name text, relation_name text, kind text)
      JOIN pg_catalog.pg_namespace n ON n.nspname=item.schema_name::pg_catalog.name AND n.nspname::text=item.schema_name
      JOIN pg_catalog.pg_class c ON c.relnamespace=n.oid AND c.relname=item.relation_name::pg_catalog.name AND c.relname::text=item.relation_name
      WHERE pg_catalog.has_schema_privilege(n.oid,'USAGE')
        AND (item.kind='table' AND c.relkind IN ('r','p') AND pg_catalog.has_table_privilege(c.oid,'SELECT')
          OR item.kind='view' AND c.relkind='v' AND c.relpersistence='p'
            AND (pg_catalog.has_table_privilege(c.oid,'SELECT') OR pg_catalog.pg_has_role(c.relowner,'USAGE')))
    )
    SELECT chosen.label, refs.schema_name, refs.relation_name, refs.kind, refs.root_schema, refs.root_name
    FROM chosen
    LEFT JOIN LATERAL (
      SELECT n.nspname::text AS schema_name, c.relname::text AS relation_name, CASE WHEN c.relkind='v' THEN 'view' ELSE 'table' END AS kind,
        rn.nspname AS root_schema, root.relname AS root_name
      FROM (
        SELECT k.confrelid AS oid FROM pg_catalog.pg_constraint k
        WHERE chosen.relkind IN ('r','p') AND k.conrelid=chosen.oid AND k.contype='f' AND k.conparentid=0
        UNION
        SELECT d.refobjid AS oid FROM pg_catalog.pg_rewrite r JOIN pg_catalog.pg_depend d
          ON d.classid='pg_catalog.pg_rewrite'::regclass AND d.objid=r.oid
          AND d.refclassid='pg_catalog.pg_class'::regclass AND d.deptype='n'
        WHERE chosen.relkind='v' AND r.ev_class=chosen.oid AND r.rulename='_RETURN'
      ) dependency JOIN pg_catalog.pg_class c ON c.oid=dependency.oid
      JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
      LEFT JOIN pg_catalog.pg_class root ON c.relispartition AND root.oid=pg_catalog.pg_partition_root(c.oid)::oid
      LEFT JOIN pg_catalog.pg_namespace rn ON rn.oid=root.relnamespace
      WHERE c.oid<>chosen.oid AND c.relkind IN ('r','p','v') AND n.nspname !~ '^pg_' AND n.nspname<>'information_schema'
    ) refs ON true
    ORDER BY chosen.label, refs.schema_name, refs.relation_name LIMIT ${limit + 1}
  `, [JSON.stringify(requests)], { rows: limit + 1, bytes: 1024 * 1024 });
  if (result.truncated || result.rows.length > limit) throw Error('PostgreSQL 依赖目录超过读取预算，请减少勾选对象');
  const dependencies = new Map(objects.map(({ name }) => [name, [] as PostgresStructureDependency[]]));
  const seen = new Set<string>();
  for (const { c0, c1, c2, c3, c4, c5 } of result.rows) {
    const entries = typeof c0 === 'string' ? dependencies.get(c0) : undefined;
    if (!entries || typeof c0 !== 'string') throw Error('PostgreSQL 依赖目录回包不完整');
    seen.add(c0);
    if (c1 === null && c2 === null && c3 === null) continue;
    if (typeof c1 !== 'string' || typeof c2 !== 'string' || c3 !== 'table' && c3 !== 'view') throw Error('PostgreSQL 依赖目录回包不完整');
    if (c4 !== null && typeof c4 !== 'string' || c5 !== null && typeof c5 !== 'string' || (c4 === null) !== (c5 === null))
      throw Error('PostgreSQL 分区依赖回包不完整');
    entries.push({ name: postgresIdentifier(c1) + '.' + postgresIdentifier(c2), kind: c3,
      ...(typeof c4 === 'string' && typeof c5 === 'string' ? { partitionRoot: postgresIdentifier(c4) + '.' + postgresIdentifier(c5) } : {}) });
  }
  const missing = objects.find(({ name }) => !seen.has(name));
  if (missing) throw Error('来源对象不存在、已改变类型或无法读取，请刷新目录：' + missing.name);
  return [...dependencies].map(([name, dependencies]) => ({ name, dependencies }));
}
