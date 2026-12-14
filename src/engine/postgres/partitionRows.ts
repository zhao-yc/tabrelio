import { postgresIdentifier } from '../../shared/postgresSql';
import type { PostgresConnection } from './connection';

const limit = 1024;

/** 核对本地持久分区树，冻结边界、目录版本和实际行所在的叶分区。 */
export async function readPostgresPartitionRows(connection: PostgresConnection, root: string, writing = false, allowRowSecurity = false) {
  const result = await connection.query(`
    WITH RECURSIVE tree(oid, parent, pending, depth) AS (
      SELECT $1::oid, 0::oid, false, 0
      UNION ALL
      SELECT i.inhrelid, i.inhparent, COALESCE((pg_catalog.to_jsonb(i)->>'inhdetachpending')::boolean, false), p.depth+1
      FROM pg_catalog.pg_inherits i JOIN tree p ON i.inhparent = p.oid
    ), bounded AS MATERIALIZED (SELECT * FROM tree LIMIT ${limit + 1})
    SELECT c.oid::text, c.relkind::text,
      c.relpersistence='p' AND c.relkind IN ('r','p') AND NOT c.relhasrules AND (NOT c.relrowsecurity OR $3::boolean)
        AND NOT p.pending AND c.relispartition=(p.parent<>0)
        AND (NOT $2::boolean OR NOT EXISTS (
          SELECT FROM pg_catalog.pg_trigger t WHERE t.tgrelid=c.oid AND NOT t.tgisinternal AND t.tgenabled<>'D'
        )),
      pg_catalog.md5(pg_catalog.jsonb_build_array(p.parent, c.xmin::text, c.relname, c.relnamespace, pg_catalog.pg_relation_filenode(c.oid),
        pg_catalog.pg_get_expr(c.relpartbound,c.oid), pg_catalog.pg_get_partkeydef(c.oid),
        ARRAY(SELECT pg_catalog.jsonb_build_array(a.attnum, a.xmin::text, d.oid, d.xmin::text) FROM pg_catalog.pg_attribute a
          LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
          WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped ORDER BY a.attnum),
        ARRAY(SELECT pg_catalog.jsonb_build_array(k.oid, k.xmin::text) FROM pg_catalog.pg_constraint k
          WHERE k.conrelid=c.oid ORDER BY k.oid),
        ARRAY(SELECT pg_catalog.jsonb_build_array(i.indexrelid, i.xmin::text) FROM pg_catalog.pg_index i
          WHERE i.indrelid=c.oid ORDER BY i.indexrelid))::text), pg_catalog.row_security_active(c.oid), p.parent::text
    FROM bounded p LEFT JOIN pg_catalog.pg_class c ON c.oid=p.oid ORDER BY p.depth,p.oid
  `, [root, writing, allowRowSecurity], { rows: limit + 1, bytes: 128 * 1024 });
  const overflow = result.truncated || result.rows.length > limit;
  const parent = result.rows.find(row => row.c0 === root && row.c1 === 'p');
  const valid = (parent?.c4 === 't' || parent?.c4 === 'f') && result.rows.every(row =>
    typeof row.c0 === 'string' && /^\d+$/.test(row.c0) && row.c2 === 't' && typeof row.c3 === 'string' && typeof row.c5 === 'string');
  const tree = !overflow && valid ? { members: result.rows.map(row => String(row.c0)),
    leaves: result.rows.filter(row => row.c1 === 'r').map(row => String(row.c0)),
    parents: new Map(result.rows.map(row => [String(row.c0), String(row.c5)])),
    stamp: JSON.stringify(result.rows), rowSecurityActive: parent.c4 === 't' } : undefined;
  return { overflow, tree };
}

export interface PostgresPartitionSyncScope {
  lockTable: string;
  stamp: string;
  members: string[];
  leaves: ReadonlySet<string>;
  ancestors: string[];
}

/** 直接选择子分区时仍锁住整棵树，写入及重叠检查按所选子树划定。 */
export async function readPostgresPartitionSyncScope(connection: PostgresConnection,
  relation: { oid: string; sql: string; isPartition: boolean }): Promise<PostgresPartitionSyncScope | undefined> {
  let root = relation.oid, lockTable = relation.sql;
  if (relation.isPartition) {
    const head = await connection.query(`
      WITH RECURSIVE parents(oid, depth) AS (
        SELECT $1::oid, 0 UNION ALL
        SELECT h.inhparent, a.depth+1 FROM parents a JOIN pg_catalog.pg_inherits h ON h.inhrelid=a.oid
        WHERE a.depth<${limit}
      )
      SELECT c.oid::text, n.nspname::text, c.relname::text
      FROM parents p JOIN pg_catalog.pg_class c ON c.oid=p.oid JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
      WHERE c.relkind='p' AND NOT c.relispartition LIMIT 2
    `, [relation.oid], { rows: 2, bytes: 1024 });
    const match = head.rows[0];
    if (head.truncated || head.rows.length !== 1 || typeof match?.c0 !== 'string' ||
        typeof match.c1 !== 'string' || typeof match.c2 !== 'string') return;
    root = match.c0;
    lockTable = postgresIdentifier(match.c1) + '.' + postgresIdentifier(match.c2);
  }
  const { tree } = await readPostgresPartitionRows(connection, root);
  if (!tree || !tree.parents.has(relation.oid)) return;
  const members = new Set<string>();
  for (const [oid, parent] of tree.parents) if (oid === relation.oid || members.has(parent)) members.add(oid);
  const ancestors: string[] = [];
  for (let parent = tree.parents.get(relation.oid); parent && parent !== '0'; parent = tree.parents.get(parent)) ancestors.push(parent);
  return { lockTable, stamp: tree.stamp, members: [...members], leaves: new Set(tree.leaves.filter(oid => members.has(oid))), ancestors };
}
