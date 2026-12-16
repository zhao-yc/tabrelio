import type { CrossEngineStructureOperation } from '../shared/crossEngineStructureCompare';
import type { PostgresConnection } from './postgres/connection';

type Rename = Extract<CrossEngineStructureOperation, { kind: 'rename-column' }>;

/** 使用目录原始属性编号和表达式树，而非反编译 SQL，核对改名不改变依赖绑定或保存数据的文件。 */
async function readRenameState(connection: PostgresConnection, oid: string) {
  const result = await connection.query(`
    SELECT pg_catalog.pg_relation_filenode(t.oid)::text,
      (SELECT pg_catalog.jsonb_agg(a.attname ORDER BY a.attnum)::text FROM pg_catalog.pg_attribute a
        WHERE a.attrelid=t.oid AND a.attnum>0 AND NOT a.attisdropped),
      pg_catalog.jsonb_build_array(
        (SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(pg_catalog.to_jsonb(a)-'attname',
          pg_catalog.to_jsonb(d), pg_catalog.col_description(t.oid,a.attnum)) ORDER BY a.attnum)
          FROM pg_catalog.pg_attribute a LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
          WHERE a.attrelid=t.oid AND a.attnum>0),
        (SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(c) ORDER BY c.oid)
          FROM pg_catalog.pg_constraint c WHERE c.conrelid=t.oid OR c.confrelid=t.oid),
        (SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(i) ORDER BY i.indexrelid)
          FROM pg_catalog.pg_index i WHERE i.indrelid=t.oid),
        (SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(p) ORDER BY p.oid)
          FROM pg_catalog.pg_policy p WHERE p.polrelid=t.oid),
        (SELECT pg_catalog.jsonb_agg(pg_catalog.to_jsonb(d) ORDER BY d.classid,d.objid,d.objsubid,d.refobjsubid,d.deptype)
          FROM pg_catalog.pg_depend d WHERE d.refclassid='pg_catalog.pg_class'::pg_catalog.regclass AND d.refobjid=t.oid)
      )::text
    FROM pg_catalog.pg_class t
    WHERE t.oid=$1::oid AND t.relkind='r' AND NOT EXISTS
      (SELECT FROM pg_catalog.pg_trigger g WHERE g.tgrelid=t.oid AND NOT g.tgisinternal)
  `, [oid], { rows: 1, bytes: 8 * 1024 * 1024 });
  const row = result.rows[0];
  if (result.truncated || typeof row?.c0 !== 'string' || typeof row.c1 !== 'string' || typeof row.c2 !== 'string')
    throw Error('无法完整核对 PostgreSQL 改名涉及的字段和依赖目录');
  const names: unknown = JSON.parse(row.c1);
  if (!Array.isArray(names) || !names.length || !names.every(name => typeof name === 'string'))
    throw Error('PostgreSQL 改名前后的字段目录不完整');
  return { file: row.c0, names: names as string[], facts: row.c2 };
}

/** 调用方已持有目标写锁，并完成同批的其他 DDL；失败时由原目标事务整体回滚。 */
export async function applyCrossEnginePostgresRenames(connection: PostgresConnection, oid: string,
  renames: readonly Rename[], execute: (statements: readonly string[]) => Promise<void>) {
  const before = await readRenameState(connection, oid);
  const names = new Map(renames.map(rename => [rename.from, rename.target]));
  const expected = before.names.map(name => names.get(name) ?? name);
  if (names.size !== renames.length || [...names.keys()].some(name => !before.names.includes(name)) ||
      new Set(expected).size !== expected.length) throw Error('目标字段改名发生名称冲突，请重新比较');
  await execute(renames.map(rename => rename.statement));
  const after = await readRenameState(connection, oid);
  if (before.file !== after.file || before.facts !== after.facts || JSON.stringify(after.names) !== JSON.stringify(expected))
    throw Error('PostgreSQL 字段改名后的属性、依赖或存储文件与预览不一致');
}
