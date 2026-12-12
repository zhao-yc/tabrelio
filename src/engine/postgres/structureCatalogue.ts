import { postgresIdentifier, postgresRelationName } from '../../shared/postgresSql';
import { postgresStructureCatalogueLimit as objectLimit, type PostgresStructureCatalogueObject } from '../../shared/postgresStructureCompare';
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

/** 准确限定名沿用现有可比较对象的权限口径。 */
export async function readPostgresStructureCatalogue(connection: PostgresConnection): Promise<PostgresStructureCatalogueObject[]> {
  const result = await connection.query(`
    SELECT n.nspname, c.relname, CASE WHEN c.relkind = 'v' THEN 'view' ELSE 'table' END
    FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema' AND pg_catalog.has_schema_privilege(n.oid,'USAGE')
      AND CASE WHEN c.relkind IN ('r','p') THEN pg_catalog.has_table_privilege(c.oid,'SELECT')
        WHEN c.relkind = 'v' AND c.relpersistence = 'p' THEN
          pg_catalog.has_table_privilege(c.oid,'SELECT') OR pg_catalog.pg_has_role(c.relowner,'USAGE')
        ELSE FALSE END
    ORDER BY n.nspname, c.relname LIMIT ${objectLimit + 1}
  `, undefined, { rows: objectLimit, bytes: 8 * 1024 * 1024 });
  if (result.truncated || result.rows.length > objectLimit) throw Error('PostgreSQL 结构比较目录超过读取预算');
  return result.rows.map(({ c0: schema, c1: relation, c2: kind }) => {
    if (typeof schema !== 'string' || typeof relation !== 'string' || kind !== 'table' && kind !== 'view')
      throw Error('PostgreSQL 结构比较目录回包不完整');
    return { name: postgresIdentifier(schema) + '.' + postgresIdentifier(relation), kind };
  });
}
