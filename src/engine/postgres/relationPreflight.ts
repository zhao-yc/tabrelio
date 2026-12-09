import { postgresIdentifier } from '../../shared/postgresSql';
import type { PostgresConnection } from './connection';

/** 通过服务器真实目录验证 schema、权限及名称，保留 OID 识别同名替换。 */
export async function preflightPostgresNewRelation(connection: PostgresConnection, input: { database: string; schema: string },
  name: string, fields: string[], label: string, children: string[] = []): Promise<string> {
  if (connection.database !== input.database) throw Error('PostgreSQL 原数据库已变化');
  const result = await connection.query(`
    SELECT n.oid,
      (SELECT c.relname::text FROM pg_catalog.pg_class c WHERE c.relnamespace = n.oid
        AND c.relname::text COLLATE pg_catalog."C" = ANY($2::text[]) LIMIT 1),
      pg_catalog.current_setting('max_identifier_length')::int
    FROM pg_catalog.pg_namespace n
    WHERE n.nspname::text = $1 AND n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
      AND pg_catalog.has_schema_privilege(n.oid, 'USAGE') AND pg_catalog.has_schema_privilege(n.oid, 'CREATE')
  `, [input.schema, [name, ...children]], { rows: 2, bytes: 16 * 1024 });
  const schema = result.rows[0];
  if (typeof schema?.c0 !== 'string') throw Error('PostgreSQL schema 不存在或缺少建' + label + '权限');
  if (schema.c1 !== null) throw Error('目标 schema 已存在同名关系' +
    (children.length && typeof schema.c1 === 'string' ? ' ' + postgresIdentifier(schema.c1) : ''));
  const max = Number(schema.c2);
  if (!Number.isInteger(max) || [name, ...fields, ...children].some(identifier => Buffer.byteLength(identifier) > max)) {
    throw Error(label + '名或字段名超过目标服务器标识符长度');
  }
  return schema.c0;
}
