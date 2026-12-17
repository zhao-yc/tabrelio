import type { PostgresConnection } from './connection';

type Dependency = { category: 'column' | 'constraint' | 'index'; name: string; oid: string };
export type PostgresColumnDropEffects = {
  required: Dependency[];
  implicit: string[];
  blocked: string[];
  sequences: string[];
  identities: string[];
};

/** RESTRICT 也会自动删除部分依赖。按目录区分需要勾选的本表对象、字段附属对象和范围外依赖。 */
export async function readPostgresColumnDropEffects(connection: PostgresConnection, oid: string, columns: readonly string[]) {
  const effects = new Map<string, PostgresColumnDropEffects>(columns.map(name => [name, {
    required: [], implicit: [], blocked: [], sequences: [], identities: [],
  }]));
  if (!effects.size) return effects;
  const result = await connection.query(`
    WITH fields AS (
      SELECT a.attname::text AS field, a.attnum AS num, own.oid AS default_id
      FROM pg_catalog.pg_attribute a
      LEFT JOIN pg_catalog.pg_attrdef own ON own.adrelid=a.attrelid AND own.adnum=a.attnum
      WHERE a.attrelid=$1::oid AND a.attnum>0 AND NOT a.attisdropped AND a.attname::text=ANY($2::text[])
    ), links(field,num,default_id,classid,objid,objsubid) AS (
      SELECT s.field,s.num,s.default_id,d.classid,d.objid,d.objsubid
      FROM fields s JOIN pg_catalog.pg_depend d ON d.refclassid='pg_catalog.pg_class'::regclass
        AND d.refobjid=$1::oid AND d.refobjsubid=s.num
      UNION
      SELECT s.field,s.num,s.default_id,'pg_catalog.pg_constraint'::regclass::oid,c.oid,0
      FROM fields s JOIN pg_catalog.pg_constraint c ON (c.conrelid=$1::oid AND s.num=ANY(c.conkey))
        OR (c.contype='f' AND c.confrelid=$1::oid AND s.num=ANY(c.confkey))
      UNION
      SELECT s.field,s.num,s.default_id,'pg_catalog.pg_class'::regclass::oid,x.indexrelid,0
      FROM fields s JOIN pg_catalog.pg_index x ON x.indrelid=$1::oid AND s.num=ANY(x.indkey::smallint[])
    )
    SELECT d.field,
      CASE WHEN attrdef.oid=d.default_id THEN 'default'
        WHEN generated.attgenerated<>'' THEN 'column'
        WHEN c.conrelid=$1::oid AND c.contype='n' AND c.conkey=ARRAY[d.num] THEN 'not-null'
        WHEN c.conrelid=$1::oid OR backing.oid IS NOT NULL THEN 'constraint'
        WHEN x.indrelid=$1::oid THEN 'index'
        WHEN owned.objid IS NOT NULL AND NOT EXISTS (
          SELECT FROM pg_catalog.pg_depend r WHERE r.refclassid='pg_catalog.pg_class'::regclass AND r.refobjid=rel.oid
            AND NOT (r.classid='pg_catalog.pg_attrdef'::regclass AND r.objid IS NOT DISTINCT FROM d.default_id)
        ) THEN 'sequence'
        ELSE 'blocked' END,
      CASE WHEN generated.attgenerated<>'' AND attrdef.oid IS DISTINCT FROM d.default_id THEN generated.attname::text
        WHEN c.conrelid=$1::oid THEN c.conname::text
        WHEN backing.oid IS NOT NULL THEN backing.conname::text
        WHEN x.indrelid=$1::oid THEN rel.relname::text
        WHEN owned.objid IS NOT NULL THEN pg_catalog.format('%I.%I', ns.nspname, rel.relname)
        ELSE pg_catalog.pg_describe_object(d.classid,d.objid,d.objsubid) END,
      pg_catalog.format('%s/%s/%s',d.classid,d.objid,d.objsubid), COALESCE(backing.oid,d.objid)::text
    FROM links d
    LEFT JOIN pg_catalog.pg_attrdef attrdef ON d.classid='pg_catalog.pg_attrdef'::regclass AND attrdef.oid=d.objid
    LEFT JOIN pg_catalog.pg_attribute generated ON generated.attrelid=$1::oid AND generated.attrelid=attrdef.adrelid AND generated.attnum=attrdef.adnum
    LEFT JOIN pg_catalog.pg_constraint c ON d.classid='pg_catalog.pg_constraint'::regclass AND c.oid=d.objid
    LEFT JOIN pg_catalog.pg_class rel ON d.classid='pg_catalog.pg_class'::regclass AND rel.oid=d.objid AND d.objsubid=0
    LEFT JOIN pg_catalog.pg_index x ON x.indexrelid=rel.oid
    LEFT JOIN pg_catalog.pg_constraint backing ON backing.conindid=x.indexrelid AND backing.conrelid=x.indrelid AND backing.contype IN ('p','u','x')
    LEFT JOIN pg_catalog.pg_depend owned ON rel.relkind='S' AND owned.classid=d.classid AND owned.objid=d.objid AND owned.objsubid=0
      AND owned.refclassid='pg_catalog.pg_class'::regclass AND owned.refobjid=$1::oid AND owned.refobjsubid=d.num AND owned.deptype IN ('a','i')
    LEFT JOIN pg_catalog.pg_namespace ns ON ns.oid=rel.relnamespace
    ORDER BY d.field,d.classid,d.objid,d.objsubid
  `, [oid, columns], { rows: 8192, bytes: 4 * 1024 * 1024 });
  if (result.truncated) throw Error('PostgreSQL 删除字段依赖目录超过预算');
  for (const row of result.rows) {
    const { c0: field, c1: kind, c2: name, c3: identity, c4: objectOid } = row;
    const fieldEffects = typeof field === 'string' ? effects.get(field) : undefined;
    if (!fieldEffects || typeof name !== 'string' || typeof identity !== 'string' || typeof objectOid !== 'string')
      throw Error('PostgreSQL 删除字段依赖目录未完整返回');
    fieldEffects.identities.push(identity);
    if (kind === 'column' || kind === 'constraint' || kind === 'index') {
      if (!fieldEffects.required.some(item => item.category === kind && item.oid === objectOid))
        fieldEffects.required.push({ category: kind, name, oid: objectOid });
    } else if (kind === 'sequence') {
      fieldEffects.sequences.push(objectOid);
      fieldEffects.implicit.push('所属序列 ' + name);
    } else if (kind === 'not-null') fieldEffects.implicit.push('非空约束 ' + name);
    else if (kind === 'default') fieldEffects.implicit.push('默认值或生成表达式');
    else fieldEffects.blocked.push(name);
  }
  return effects;
}
