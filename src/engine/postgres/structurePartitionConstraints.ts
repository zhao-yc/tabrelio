import type { PostgresConnection } from './connection';
import type { PostgresPartitionMember } from './tableTransferPartitions';

type Kind = 'p' | 'u' | 'f';
const limit = 8192;
type Member = { oid: string; table: string; parent: string; reference: string; index: string; indexParent: string | null;
  validated: boolean; deferrable: boolean; deferred: boolean };

/** 外键还派生指向被引用叶片的约束。沿 conparentid 检查全部派生项，再单独核对引用方的继承树。 */
export async function readPostgresPartitionConstraintFamily(connection: PostgresConnection, tableOid: string, name: string,
  kind: Kind, tree?: readonly PostgresPartitionMember[]) {
  const result = await connection.query(`
    WITH RECURSIVE family AS (
      SELECT c.* FROM pg_catalog.pg_constraint c
      WHERE c.conrelid=$1::oid AND c.conname::text=$2 AND c.contype::text=$3 AND c.conparentid=0 AND c.conislocal
      UNION ALL
      SELECT c.* FROM family f JOIN pg_catalog.pg_constraint c ON c.conparentid=f.oid
    ), bounded AS MATERIALIZED (SELECT * FROM family LIMIT ${limit + 1})
    SELECT pg_catalog.jsonb_build_object('oid', c.oid::text, 'table', c.conrelid::text, 'parent', c.conparentid::text,
      'reference', c.confrelid::text, 'index', c.conindid::text, 'indexParent', h.inhparent::text,
      'validated', c.convalidated, 'deferrable', c.condeferrable, 'deferred', c.condeferred)::text,
      c.contype::text=$3 AND COALESCE((pg_catalog.to_jsonb(c)->>'conenforced')::boolean, true)
        AND NOT COALESCE((pg_catalog.to_jsonb(c)->>'conperiod')::boolean, false)
        AND x.indisvalid AND x.indisready AND x.indislive
        AND CASE WHEN c.contype='f' THEN x.indrelid=c.confrelid AND NOT EXISTS (
          SELECT FROM pg_catalog.pg_trigger g WHERE g.tgconstraint=c.oid AND g.tgenabled<>'O'
        ) ELSE x.indrelid=c.conrelid AND NOT (x.indisreplident OR x.indisclustered)
          AND i.reltablespace=0 AND i.reloptions IS NULL END
    FROM bounded c LEFT JOIN pg_catalog.pg_index x ON x.indexrelid=c.conindid
    LEFT JOIN pg_catalog.pg_class i ON i.oid=x.indexrelid
    LEFT JOIN pg_catalog.pg_inherits h ON h.inhrelid=x.indexrelid
    ORDER BY c.oid
  `, [tableOid, name, kind], { rows: limit + 1, bytes: 4 * 1024 * 1024 });
  if (result.truncated || !result.rows.length || result.rows.length > limit ||
      result.rows.some(row => typeof row.c0 !== 'string' || row.c1 !== 't'))
    throw Error('约束分区含特殊定义、停用的外键触发器或目录不完整：' + name);
  const family: Member[] = result.rows.map(row => JSON.parse(String(row.c0)));
  const root = family.find(item => item.parent === '0' && item.table === tableOid);
  if (!root) throw Error('无法核对分区父表约束身份：' + name);
  const logical = family.filter(item => item.reference === root.reference);
  const members = new Map(logical.map(item => [item.table, item]));
  const relations = tree ?? [{ oid: tableOid, parent: '0' }];
  if (logical.length !== relations.length) throw Error('约束未在目标范围的全部分区生效：' + name);
  for (const part of relations) {
    const member = members.get(part.oid), parent = members.get(part.parent);
    if (!member || member.parent !== (parent?.oid ?? '0') || member.validated !== root.validated ||
        member.deferrable !== root.deferrable || member.deferred !== root.deferred ||
        (kind === 'f' ? member.index !== root.index : member.indexParent !== (parent?.index ?? null)))
      throw Error('约束继承关系、验证状态或索引绑定不同：' + name);
  }
  return { root, family };
}

export type PostgresPartitionConstraintKind = Kind;

/** CHECK 在各级分区按名称继承。验证时核对原对象身份和全树的验证状态。 */
export async function readPostgresPartitionCheckIds(connection: PostgresConnection, name: string,
  tree: readonly PostgresPartitionMember[], validated: boolean) {
  const result = await connection.query(`
    SELECT conrelid::text, oid::text, convalidated
    FROM pg_catalog.pg_constraint WHERE conrelid=ANY($1::oid[]) AND conname=$2 AND contype='c'
    ORDER BY conrelid
  `, [tree.map(part => part.oid), name], { rows: tree.length + 1, bytes: 128 * 1024 });
  const ids = new Map<string, string>();
  for (const { c0, c1, c2 } of result.rows) {
    if (typeof c0 !== 'string' || typeof c1 !== 'string' || c2 !== (validated ? 't' : 'f'))
      throw Error('分区 CHECK 的验证状态不同：' + name);
    ids.set(c0, c1);
  }
  if (result.truncated || result.rows.length !== tree.length || ids.size !== tree.length)
    throw Error('分区 CHECK 目录不完整：' + name);
  return ids;
}
