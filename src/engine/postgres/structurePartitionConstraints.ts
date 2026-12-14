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

type Check = PostgresPartitionMember['checks'][number];
type CheckTree = readonly Pick<PostgresPartitionMember, 'oid'>[];

/** CHECK 按直属父表和名称继承。混合了本地和继承定义的同名约束不能作为独立修改。 */
async function readCheckFamily(connection: PostgresConnection, name: string, tree: CheckTree, wanted: Check | null) {
  const result = await connection.query(`
    SELECT conrelid::text, oid::text, pg_catalog.pg_get_constraintdef(oid, false), convalidated,
      pg_catalog.obj_description(oid,'pg_constraint'),
      contype='c' AND conparentid=0 AND NOT connoinherit AND
        COALESCE((pg_catalog.to_jsonb(c)->>'conenforced')::boolean, true) AND
        (CASE WHEN conrelid=$3::oid THEN conislocal AND coninhcount=0 ELSE NOT conislocal AND coninhcount=1 END)
    FROM pg_catalog.pg_constraint c WHERE conrelid=ANY($1::oid[]) AND conname=$2
    ORDER BY conrelid
  `, [tree.map(part => part.oid), name, tree[0].oid], { rows: tree.length + 1, bytes: 4 * 1024 * 1024 });
  const ids = new Map<string, string>();
  for (const { c0, c1, c2, c3, c4, c5 } of result.rows) {
    if (!wanted || typeof c0 !== 'string' || typeof c1 !== 'string' || c2 !== wanted[1] ||
        c3 !== (wanted[2] ? 't' : 'f') || c4 !== (c0 === tree[0].oid ? wanted[3] : null) || c5 !== 't')
      throw Error('分区 CHECK 的定义、状态或继承关系不同：' + name);
    ids.set(c0, c1);
  }
  if (result.truncated || result.rows.length !== (wanted ? tree.length : 0) || ids.size !== result.rows.length)
    throw Error('分区 CHECK 目录不完整：' + name);
  return ids;
}

/** 提交前逐级确认分支范围；验证和仅修改备注时保留原约束身份。 */
export async function preparePostgresPartitionCheck(connection: PostgresConnection, name: string, tree: CheckTree,
  before: Check | null, after: Check | null, preserveIdentity: boolean) {
  const original = await readCheckFamily(connection, name, tree, before);
  return async (actual: CheckTree) => {
    const verified = await readCheckFamily(connection, name, actual, after);
    if (preserveIdentity && [...original].some(([table, oid]) => verified.get(table) !== oid))
      throw Error('分区 CHECK 身份发生变化：' + name);
  };
}
