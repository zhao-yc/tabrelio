import { createHash } from 'node:crypto';
import { postgresIdentifier as quote } from '../../shared/postgresSql';
import type { PostgresConnection } from './connection';
import type { PostgresPartitionMember } from './tableTransferPartitions';

const qualified = (schema: string, name: string) => quote(schema) + '.' + quote(name);
const small = { rows: 2, bytes: 8192 };
type IndexDefinition = { name: string; unique: boolean; definition: string };
type IndexMember = { oid: string; table: string; parent: string; name: string; schema: string; kind: string };
type IndexTree = readonly Pick<PostgresPartitionMember, 'oid' | 'parent' | 'key' | 'schema' | 'name'>[];

/** 回读父索引及全部挂接索引，依据表和索引双重父级关系核对目录。 */
async function readIndexFamily(connection: PostgresConnection, root: string, tree: IndexTree) {
  const result = await connection.query(`
    WITH RECURSIVE family(oid,parent) AS (
      SELECT $1::oid, 0::oid
      UNION ALL
      SELECT h.inhrelid, h.inhparent FROM family f JOIN pg_catalog.pg_inherits h ON h.inhparent=f.oid
    )
    SELECT pg_catalog.jsonb_build_object('oid',i.oid::text,'table',x.indrelid::text,'parent',f.parent::text,
      'name',i.relname,'schema',n.nspname,'kind',i.relkind)::text,
      x.indisvalid AND x.indisready AND x.indislive AND x.indimmediate AND NOT x.indisreplident AND NOT x.indisclustered
        AND NOT x.indisexclusion AND NOT x.indisprimary AND i.reltablespace=0 AND i.reloptions IS NULL
        AND NOT EXISTS (SELECT FROM pg_catalog.pg_depend d WHERE d.classid='pg_catalog.pg_class'::regclass AND d.objid=i.oid AND d.deptype='e')
        AND (f.parent<>0 OR NOT EXISTS (SELECT FROM pg_catalog.pg_inherits h WHERE h.inhrelid=i.oid))
    FROM family f JOIN pg_catalog.pg_index x ON x.indexrelid=f.oid JOIN pg_catalog.pg_class i ON i.oid=f.oid
    JOIN pg_catalog.pg_namespace n ON n.oid=i.relnamespace ORDER BY i.oid LIMIT ${tree.length + 1}
  `, [root], { rows: tree.length + 1, bytes: 512 * 1024 });
  if (result.truncated || result.rows.length !== tree.length || result.rows.some(row => row.c1 !== 't' || typeof row.c0 !== 'string'))
    throw Error('索引分区的目录不完整，或包含尚未就绪、扩展管理或使用特殊存储设置的索引');
  const family = new Map<string, IndexMember>(result.rows.map(row => {
    const index = JSON.parse(String(row.c0)) as IndexMember;
    return [index.table, index];
  }));
  for (const part of tree) {
    const index = family.get(part.oid);
    const parent = part.parent === '0' ? '0' : family.get(part.parent)?.oid;
    if (!index || index.parent !== parent || index.kind !== (part.key ? 'I' : 'i') || index.schema !== part.schema)
      throw Error('索引实际挂接关系与分区目录不同');
  }
  return family;
}

/** 使用 ONLY 单独创建每一级索引，再从叶片向上挂接，保留等价的独立索引。 */
export async function preparePostgresPartitionIndex(connection: PostgresConnection, tree: IndexTree,
  beforeOid: string | undefined, create: IndexDefinition | undefined, commentsOnly: boolean) {
  const origin = beforeOid ? await readIndexFamily(connection, beforeOid, tree) : new Map<string, IndexMember>();
  const names = new Map<string, string>();
  const attachedNames = new Map<string, string[]>();
  if (!commentsOnly) for (const part of tree.slice(1)) {
    const before = origin.get(part.oid);
    attachedNames.set(part.oid, before ? [before.name] : []);
  }
  const statements: string[] = [];
  if (create) {
    const occupiedParents = new Set(tree.map(part => part.parent));
    for (const part of tree) {
      const table = qualified(part.schema, part.name);
      const name = part.parent === '0' ? create.name : 'tabrelio_sync_idx_' + createHash('sha256')
        .update(JSON.stringify([tree[0].oid, beforeOid, create.name, table])).digest('hex').slice(0, 24);
      names.set(part.oid, qualified(part.schema, name));
      attachedNames.get(part.oid)?.push(name);
      statements.push(`CREATE ${create.unique ? 'UNIQUE ' : ''}INDEX ${quote(name)} ON ` +
        (occupiedParents.has(part.oid) ? 'ONLY ' : '') + table + ' ' + create.definition);
    }
    const newNames = [...names.values()].slice(beforeOid ? 1 : 0);
    const occupied = await connection.query(`SELECT name FROM pg_catalog.unnest($1::text[]) item(name)
      WHERE pg_catalog.to_regclass(name) IS NOT NULL LIMIT 1`, [newNames], small);
    if (occupied.rows.length) throw Error('目标已存在将要创建的索引名称 ' + occupied.rows[0].c0);
    for (const part of tree.slice(1).reverse()) statements.push(
      `ALTER INDEX ${names.get(part.parent)} ATTACH PARTITION ${names.get(part.oid)}`);
  }
  return {
    statements, names: [...names.values()], stamp: [...origin], attachedNames,
    async verify(actual: IndexTree, root: string | undefined, converted: boolean) {
      if (!create && !commentsOnly) {
        const remaining = await connection.query('SELECT NOT EXISTS (SELECT FROM pg_catalog.pg_class WHERE oid=ANY($1::oid[]))',
          [[...origin.values()].map(index => index.oid)], small);
        if (root || remaining.rows[0]?.c0 !== 't') throw Error('目标原分区索引仍存在，事务未提交');
        return;
      }
      if (!root) throw Error('无法确认目标分区索引');
      const family = await readIndexFamily(connection, root, actual);
      for (const [oid, name] of names) {
        const member = family.get(oid);
        if (!member || qualified(member.schema, member.name) !== name || member.oid === origin.get(oid)?.oid)
          throw Error('新建分区索引身份与预览不同：' + name);
      }
      if (commentsOnly && !converted && [...origin].some(([oid, index]) => family.get(oid)?.oid !== index.oid))
        throw Error('更新备注时分区索引身份发生变化');
    },
  };
}
