import { createHash } from 'node:crypto';
import { z } from 'zod';
import { postgresIdentifier } from '../../shared/postgresSql';
import type { PostgresConnection } from './connection';

// 读取结构和事务复核使用同一目录表达式，包含定义版本及需保留的原属性。
export const postgresViewFactsSql = `pg_catalog.jsonb_build_object(
  'oid', c.oid::text, 'namespace', c.relnamespace::text, 'owner', c.relowner::text,
  'acl', c.relacl::text, 'comment', pg_catalog.obj_description(c.oid, 'pg_class'),
  'options', COALESCE(c.reloptions, ARRAY[]::text[]),
  'columns', ARRAY(SELECT a.attname::text FROM pg_catalog.pg_attribute a
    WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped ORDER BY a.attnum),
  'definition', pg_catalog.pg_get_viewdef(c.oid, false),
  'revision', (SELECT r.xmin::text FROM pg_catalog.pg_rewrite r WHERE r.ev_class = c.oid AND r.rulename = '_RETURN'),
  'catalogRevision', CASE WHEN c.relkind = 'm' THEN c.xmin::text END,
  'materialized', CASE WHEN c.relkind = 'm' THEN pg_catalog.jsonb_build_array(
    c.relispopulated, c.relfilenode::text, c.reltablespace::text, c.relam::text,
    COALESCE((SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(i.indexrelid::text, idx.relname, i.xmin::text) ORDER BY i.indexrelid)
      FROM pg_catalog.pg_index i JOIN pg_catalog.pg_class idx ON idx.oid = i.indexrelid
      WHERE i.indrelid = c.oid), '[]'::jsonb))
    END
)`;
const postgresViewOwnerSql = `c.relpersistence = 'p' AND pg_catalog.pg_has_role(c.relowner, 'USAGE')
  AND pg_catalog.has_schema_privilege(n.oid, 'CREATE')`;
export const postgresEditableViewSql = `c.relkind = 'v' AND ${postgresViewOwnerSql}`;
export const postgresManageableMaterializedSql = `c.relkind = 'm' AND ${postgresViewOwnerSql}`;

const oid = z.string().regex(/^\d+$/);
const factsSchema = z.object({
  oid, namespace: oid, owner: oid, acl: z.string().nullable(), comment: z.string().nullable(),
  options: z.array(z.string().regex(/^[a-z_][a-z_0-9]*=.+$/)).max(32), definition: z.string().min(1), revision: oid,
  catalogRevision: oid.nullable(), columns: z.array(z.string().min(1)).max(1600),
  materialized: z.tuple([z.boolean(), oid, oid, oid, z.array(z.tuple([oid, z.string().min(1), oid])).max(2000)]).nullable(),
}).strict();

/** 摘要绑定原视图的 OID、规则版本、定义和属性。 */
export function postgresViewStamp(raw: string): string {
  return createHash('sha256').update(raw).digest('hex');
}

/** 读取指定类别的永久视图的真实身份、定义及必须保留的属性。 */
export async function readPostgresViewFacts(connection: PostgresConnection, schema: string, name: string, kind: 'v' | 'm' = 'v', readable = false) {
  const editable = kind === 'm' ? postgresManageableMaterializedSql : postgresEditableViewSql;
  const available = readable ? `c.relkind = 'v' AND c.relpersistence = 'p'
    AND (pg_catalog.pg_has_role(c.relowner, 'USAGE') OR pg_catalog.has_table_privilege(c.oid, 'SELECT'))` : editable;
  const result = await connection.query(`SELECT (${postgresViewFactsSql})::text, (${editable})
    FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname::text = $1 AND c.relname::text = $2
      AND n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
      AND pg_catalog.has_schema_privilege(n.oid, 'USAGE') AND ${available}`,
  [schema, name], { rows: 2, bytes: 1024 * 1024 });
  const raw = result.rows[0]?.c0;
  if (result.truncated || result.rows.length !== 1 || typeof raw !== 'string')
    throw Error('视图不存在、权限已变化或目录超出预算');
  const { definition, revision, options, catalogRevision, columns, ...identity } = factsSchema.parse(JSON.parse(raw));
  return { ...identity, revision, definition, columns, stamp: postgresViewStamp(raw), editable: result.rows[0]?.c1 === 't',
    preserved: JSON.stringify({ ...identity, options: [...options].sort() }), options };
}

/** 同 schema 的 ALTER 只锁视图，避免 LOCK TABLE 连带锁住底层表。 */
export const postgresViewLockSql = (table: string, schema: string, kind: 'v' | 'm' = 'v') =>
  'ALTER ' + (kind === 'm' ? 'MATERIALIZED VIEW ' : 'VIEW ') + table + ' SET SCHEMA ' + postgresIdentifier(schema);

/** 先释放冲突名称，再分配最终名称，交换列名也不会改变列号或依赖。 */
export function postgresViewColumnRenames(table: string, original: readonly string[], names: readonly string[], kind: 'v' | 'm' = 'v'): string[] {
  const final = original.map((name, index) => names[index] ?? name);
  if (new Set(final).size !== final.length) throw Error('输出列名与现有列重复，请检查未覆盖的列名');
  const reserved = new Set([...original, ...names]);
  const release: string[] = [], assign: string[] = [];
  let serial = 0;
  const prefix = 'ALTER ' + (kind === 'm' ? 'MATERIALIZED VIEW ' : 'VIEW ') + table + ' RENAME COLUMN ';
  const rename = (from: string, to: string) => prefix + postgresIdentifier(from) + ' TO ' + postgresIdentifier(to);
  for (const [index, name] of original.entries()) {
    if (name === final[index]) continue;
    let temporary: string;
    do { temporary = '_tabrelio_' + ++serial; } while (reserved.has(temporary));
    release.push(rename(name, temporary));
    assign.push(rename(temporary, final[index]));
  }
  return [...release, ...assign];
}
