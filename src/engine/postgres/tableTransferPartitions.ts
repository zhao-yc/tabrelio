import { createHash } from 'node:crypto';
import { postgresDdlLiteral } from '../../shared/postgresCreateTable';
import { postgresIdentifier as quote, postgresRelationName } from '../../shared/postgresSql';
import type { PostgresConnection } from './connection';

const limit = 1024;
const qualified = (schema: string, name: string) => quote(schema) + '.' + quote(name);
type Comments = [name: string, comment: string][];
interface Partition {
  oid: string; parent: string; schema: string; name: string; bound: string | null; key: string | null;
  heap: boolean; comment: string | null; columns: Comments;
}

/** 逐层核对分区定义。子分区的列、约束和索引由父级生成，遇到独立定义必须显式阻止迁移。 */
async function readTree(connection: PostgresConnection, oid: string): Promise<Partition[]> {
  const result = await connection.query(`
    WITH RECURSIVE tree(oid, parent, depth, pending) AS (
      SELECT $1::oid, 0::oid, 0, false
      UNION ALL
      SELECT h.inhrelid, h.inhparent, t.depth + 1, COALESCE((pg_catalog.to_jsonb(h)->>'inhdetachpending')::boolean, false)
      FROM pg_catalog.pg_inherits h JOIN tree t ON t.oid=h.inhparent
    ), bounded AS MATERIALIZED (SELECT * FROM tree LIMIT ${limit + 1}), columns AS MATERIALIZED (
      SELECT t.oid, pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(a.attname::text, a.atttypid, a.atttypmod,
        a.attcollation, a.attnotnull, a.attidentity, a.attgenerated, pg_catalog.pg_get_expr(d.adbin,d.adrelid),
        a.attstorage, a.attoptions, a.attstattarget, pg_catalog.to_jsonb(a)->>'attcompression') ORDER BY a.attnum) AS shape,
        pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(a.attname::text, pg_catalog.col_description(t.oid,a.attnum)) ORDER BY a.attnum)
          FILTER (WHERE pg_catalog.col_description(t.oid,a.attnum) IS NOT NULL) AS notes
      FROM bounded t JOIN pg_catalog.pg_attribute a ON a.attrelid=t.oid AND a.attnum>0 AND NOT a.attisdropped
      LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
      GROUP BY t.oid
    )
    SELECT pg_catalog.jsonb_build_object('oid', c.oid::text, 'parent', t.parent::text,
      'schema', n.nspname, 'name', c.relname, 'bound', pg_catalog.pg_get_expr(c.relpartbound,c.oid),
      'key', pg_catalog.pg_get_partkeydef(c.oid), 'heap', COALESCE(am.amname = 'heap', false),
      'comment', pg_catalog.obj_description(c.oid, 'pg_class'), 'columns', COALESCE(a.notes, '[]'::jsonb))::text,
      c.relpersistence='p' AND NOT t.pending AND NOT c.relhasrules AND c.relispartition=(t.depth>0)
        AND c.reloptions IS NULL AND c.reltablespace=0 AND c.relreplident='d'
        AND (c.relkind='p' AND (c.relam=0 OR am.amname='heap') OR t.depth>0 AND c.relkind='r' AND am.amname='heap')
        AND NOT EXISTS (SELECT FROM pg_catalog.pg_statistic_ext s WHERE s.stxrelid=c.oid)
        AND (t.depth=0 OR (
          NOT c.relrowsecurity AND NOT c.relforcerowsecurity AND a.shape IS NOT DISTINCT FROM parent.shape
          AND NOT EXISTS (SELECT FROM pg_catalog.pg_trigger g WHERE g.tgrelid=c.oid AND NOT g.tgisinternal
            AND COALESCE((pg_catalog.to_jsonb(g)->>'tgparentid')::oid,0)=0)
          AND NOT EXISTS (SELECT FROM pg_catalog.pg_constraint k WHERE k.conrelid=c.oid
            AND (k.conislocal OR k.coninhcount=0 OR pg_catalog.obj_description(k.oid,'pg_constraint') IS NOT NULL))
          AND NOT EXISTS (
            SELECT FROM pg_catalog.pg_index i JOIN pg_catalog.pg_class idx ON idx.oid=i.indexrelid
            LEFT JOIN pg_catalog.pg_inherits h ON h.inhrelid=i.indexrelid
            LEFT JOIN pg_catalog.pg_index p ON p.indexrelid=h.inhparent
            WHERE i.indrelid=c.oid AND (p.indrelid IS DISTINCT FROM t.parent OR NOT i.indisvalid OR NOT i.indisready
              OR NOT i.indislive OR i.indisclustered OR idx.reloptions IS NOT NULL OR idx.reltablespace<>0
              OR pg_catalog.obj_description(idx.oid,'pg_class') IS NOT NULL))
          AND NOT EXISTS (
            SELECT FROM pg_catalog.pg_depend d WHERE d.classid='pg_catalog.pg_class'::regclass AND d.objid=c.oid
              AND d.refobjid>=16384
              AND NOT (d.refclassid='pg_catalog.pg_class'::regclass AND d.refobjid IN (c.oid,t.parent))
              AND NOT (d.refclassid='pg_catalog.pg_namespace'::regclass AND d.refobjid=n.oid))
        ))
    FROM bounded t JOIN pg_catalog.pg_class c ON c.oid=t.oid JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
    LEFT JOIN pg_catalog.pg_am am ON am.oid=c.relam LEFT JOIN columns a ON a.oid=c.oid LEFT JOIN columns parent ON parent.oid=t.parent
    ORDER BY t.depth, pg_catalog.pg_get_expr(c.relpartbound,c.oid)='DEFAULT', n.nspname COLLATE pg_catalog."C", c.relname COLLATE pg_catalog."C"
  `, [oid], { rows: limit + 1, bytes: 2 * 1024 * 1024 });
  if (result.truncated || !result.rows.length || result.rows.length > limit)
    throw Error('分区树目录不完整或超过新建传输预算');
  return result.rows.map(row => {
    if (typeof row.c0 !== 'string') throw Error('无法读取分区目录');
    const part = JSON.parse(row.c0) as Partition;
    if (row.c1 !== 't') throw Error('分区包含不兼容的本地定义、外部关系或自定义依赖：' + qualified(part.schema, part.name));
    if (part.parent === '0' && (!part.key || part.bound) ||
        part.parent !== '0' && (!part.bound || !/^(?:DEFAULT$|FOR VALUES )/.test(part.bound)) ||
        part.key && !/^(?:RANGE|LIST|HASH) \(/.test(part.key)) throw Error('无法核对分区策略或边界');
    return part;
  });
}

const storage = (part: Partition) => part.heap ? ' USING heap' : '';
const comment = (kind: 'TABLE' | 'COLUMN', sql: string, value: string) =>
  'COMMENT ON ' + kind + ' ' + sql + ' IS ' + postgresDdlLiteral(value);

/** 目标子分区跟随选定的 schema。异名根表使用稳定名称，避免同库占名和批内歧义。 */
export async function preparePostgresTransferPartitions(source: PostgresConnection, target: PostgresConnection,
  sourceOid: string, sourceTable: string, targetTable: string, check: () => void) {
  await source.query('LOCK TABLE ' + sourceTable + ' IN ACCESS SHARE MODE', undefined, { rows: 1, bytes: 4096 });
  check();
  const [root, ...children] = await readTree(source, sourceOid);
  if (root.oid !== sourceOid || qualified(root.schema, root.name) !== sourceTable) throw Error('来源分区父表已变化');
  const { schema, name } = postgresRelationName(targetTable);
  const byOid = new Map([[root.oid, targetTable]]);
  const uses = new Map<string, number>();
  for (const part of children) uses.set(part.name, (uses.get(part.name) ?? 0) + 1);
  const parts = children.map(part => {
    const from = qualified(part.schema, part.name);
    const childName = root.name === name && part.name !== name && uses.get(part.name) === 1 ? part.name :
      'tabrelio_part_' + createHash('sha256').update(targetTable + '\0' + from).digest('hex').slice(0, 24);
    const to = qualified(schema, childName), parent = byOid.get(part.parent);
    if (!parent) throw Error('分区树缺少上级关系');
    byOid.set(part.oid, to);
    return { part, from, to, parent, childName };
  });
  const signature = (part: Partition, table: string, parent: string | undefined) =>
    JSON.stringify([table, parent ?? null, part.key, part.bound, part.heap, part.comment, part.columns]);
  const expected = parts.map(({ part, to, parent }) => signature(part, to, parent)).sort();
  return {
    clause: ' PARTITION BY ' + root.key + storage(root),
    names: parts.map(({ childName }) => childName),
    bindings: parts.map(({ part, from, to }) => ({ sourceOid: part.oid, source: from, target: to })),
    beforeData: parts.map(({ part, to, parent }) => `CREATE TABLE ${to} PARTITION OF ${parent} ${part.bound}` +
      (part.key ? ' PARTITION BY ' + part.key : '') + storage(part)),
    afterData: parts.flatMap(({ part, to }) => [
      ...(part.comment === null ? [] : [comment('TABLE', to, part.comment)]),
      ...part.columns.map(([column, note]) => comment('COLUMN', to + '.' + quote(column), note)),
    ]),
    stamp: JSON.stringify([root, children, expected]),
    async verify(oid: string) {
      const [actualRoot, ...children] = await readTree(target, oid);
      const names = new Map([[actualRoot.oid, targetTable], ...children.map(part => [part.oid, qualified(part.schema, part.name)] as const)]);
      const verified = children.map(part => signature(part, names.get(part.oid)!, names.get(part.parent))).sort();
      if (actualRoot.key !== root.key || actualRoot.heap !== root.heap || JSON.stringify(verified) !== JSON.stringify(expected))
        throw Error('目标分区树回读与预览不同，整批未提交');
    },
  };
}
