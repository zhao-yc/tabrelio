import { createHash } from 'node:crypto';
import { postgresRelationName } from '../../shared/postgresSql';
import { postgresStructureResultSchema, type PostgresStructureResult } from '../../shared/postgresStructure';
import type { PostgresConnection } from './connection';
import { postgresEditableViewSql, postgresManageableMaterializedSql, postgresViewFactsSql, postgresViewStamp } from './viewDefinition';
import { parsePostgresMaterializedFacts, postgresMaterializedCanRefreshSql, postgresMaterializedFactsSql } from './materializedView';
import { startPostgresDdl } from './createTable';
import { parsePostgresTableManageFacts, postgresTableCanDropSql, postgresTableCanTruncateSql, postgresTableManageFactsSql } from './tableManage';
import { postgresCommentIdentitySql, postgresCommentStamp } from './tableComments';
import { postgresIdentityStamp, postgresTableIdentityFactsSql } from './tableIdentity';
import { readPostgresCompareKeys } from './importConflict';
import { readPostgresScalarTransferEnums } from './tableTransferEnums';
import { readRelation } from './tableWorkspace';

// 依赖与结构使用相同的关系可见性；物化视图维护者也可核对依赖。
export const postgresStructureVisibleSql = `(pg_catalog.has_table_privilege(c.oid, 'SELECT') OR pg_catalog.pg_has_role(c.relowner, 'USAGE')
  OR (c.relkind = 'm' AND ${postgresMaterializedCanRefreshSql}))`;

// 结构和依赖定义入口共享 schema 与关系权限条件，目录读取仍不访问业务数据。
export const postgresReadableStructureSql = `n.nspname <> 'information_schema' AND n.nspname !~ '^pg_'
  AND pg_catalog.has_schema_privilege(n.oid, 'USAGE')
  AND (${postgresStructureVisibleSql} OR ${postgresTableCanDropSql} OR ${postgresTableCanTruncateSql})`;

const policyCatalogueSql = (relationOid: string) => `COALESCE((SELECT pg_catalog.jsonb_agg(entry.item ORDER BY entry.name, entry.oid) FROM (
    SELECT p.polname AS name, p.oid, pg_catalog.jsonb_build_object(
      'oid', p.oid::text, 'name', p.polname,
      'command', CASE p.polcmd WHEN '*' THEN 'ALL' WHEN 'r' THEN 'SELECT'
        WHEN 'a' THEN 'INSERT' WHEN 'w' THEN 'UPDATE' WHEN 'd' THEN 'DELETE' END,
      'permissive', p.polpermissive,
      'roles', (SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'oid', item.oid::text, 'name', CASE WHEN item.oid = 0 THEN 'PUBLIC' ELSE r.rolname::text END) ORDER BY item.pos)
        FROM pg_catalog.unnest(p.polroles) WITH ORDINALITY AS item(oid, pos)
        LEFT JOIN pg_catalog.pg_roles r ON r.oid = item.oid),
      'using', pg_catalog.pg_get_expr(p.polqual, p.polrelid),
      'check', pg_catalog.pg_get_expr(p.polwithcheck, p.polrelid),
      'comment', pg_catalog.obj_description(p.oid, 'pg_policy'),
      'rebuildBlocked', EXISTS (SELECT FROM pg_catalog.pg_depend d
        WHERE d.classid = 'pg_catalog.pg_policy'::regclass AND d.objid = p.oid AND d.deptype IN ('e', 'x'))
        OR EXISTS (SELECT FROM pg_catalog.pg_seclabel sl WHERE sl.classoid = 'pg_catalog.pg_policy'::regclass AND sl.objoid = p.oid)
    ) AS item FROM pg_catalog.pg_policy p WHERE p.polrelid = ${relationOid} ORDER BY p.polname, p.oid LIMIT 2001
  ) entry), '[]'::jsonb)`;
const rowSecuritySchema = postgresStructureResultSchema.pick({ rowSecurity: true, forceRowSecurity: true, policies: true });

/** 分区迁移按已核对的 OID 读取策略目录，无需对子分区单独授予数据读取权限。 */
export async function readPostgresRelationSecurity(connection: PostgresConnection, oid: string) {
  const result = await connection.query(`
    SELECT pg_catalog.jsonb_build_object('rowSecurity', c.relrowsecurity, 'forceRowSecurity', c.relforcerowsecurity,
      'policies', ${policyCatalogueSql('c.oid')})::text
    FROM pg_catalog.pg_class c WHERE c.oid=$1::oid AND c.relkind IN ('r','p')
  `, [oid], { rows: 1, bytes: 4 * 1024 * 1024 });
  if (result.truncated || typeof result.rows[0]?.c0 !== 'string') throw Error('分区行级安全目录未完整返回');
  return rowSecuritySchema.parse(JSON.parse(result.rows[0].c0));
}

// 单条目录查询提供一致的关系、字段、约束和索引快照；绝不读取目标关系的数据行。
const structureSql = (ownTemporary: boolean) => `
WITH target AS MATERIALIZED (
  SELECT c.oid, c.relkind, c.relname, c.relispartition, c.relpartbound, c.reloptions,
         c.relrowsecurity, c.relforcerowsecurity, n.nspname,
         CASE WHEN ${postgresEditableViewSql} THEN (${postgresViewFactsSql})::text END AS view_edit,
         CASE WHEN c.relkind = 'm' THEN (${postgresMaterializedFactsSql})::text END AS materialized,
         CASE WHEN ${postgresManageableMaterializedSql} THEN (${postgresViewFactsSql})::text END AS materialized_manage,
         ${postgresTableManageFactsSql} AS table_manage,
         ${postgresCommentIdentitySql} AS comment_identity,
         ${postgresTableIdentityFactsSql} AS identity_facts,
         c.relkind IN ('r', 'p') AND c.relpersistence IN ('p', 'u')
           AND pg_catalog.pg_has_role(c.relowner, 'USAGE') AS policy_editable,
         c.relkind = 'r' AND c.relpersistence IN ('p', 'u') AND NOT c.relispartition
           AND pg_catalog.pg_has_role(c.relowner, 'USAGE')
           AND NOT EXISTS (SELECT FROM pg_catalog.pg_inherits i WHERE i.inhrelid = c.oid OR i.inhparent = c.oid) AS editable
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname::text = $1 AND c.relname::text = $2
    AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
    AND ${ownTemporary ? `(n.oid = pg_catalog.pg_my_temp_schema() AND pg_catalog.has_schema_privilege(n.oid, 'USAGE')
      AND ${postgresStructureVisibleSql})` : postgresReadableStructureSql}
)
SELECT pg_catalog.jsonb_build_object(
  'database', pg_catalog.current_database(),
  'serverVersion', pg_catalog.current_setting('server_version_num')::int,
  'schema', t.nspname,
  'name', t.relname,
  'kind', t.relkind,
  'comment', pg_catalog.obj_description(t.oid, 'pg_class'),
  'partitionKey', CASE WHEN t.relkind = 'p' THEN pg_catalog.pg_get_partkeydef(t.oid) END,
  'partitionBound', CASE WHEN t.relispartition THEN pg_catalog.pg_get_expr(t.relpartbound, t.oid) END,
  'rowSecurity', t.relrowsecurity,
  'forceRowSecurity', t.relforcerowsecurity,
  'viewDefinition', CASE WHEN t.relkind IN ('v', 'm') THEN pg_catalog.pg_get_viewdef(t.oid, false) END,
  'viewOptions', CASE WHEN t.relkind = 'v' THEN COALESCE(t.reloptions, ARRAY[]::text[]) END,
  'columns', COALESCE((SELECT pg_catalog.jsonb_agg(field.item ORDER BY field.position) FROM (
    SELECT a.attnum AS position, pg_catalog.jsonb_build_object(
      'position', a.attnum,
      'name', a.attname,
      'type', pg_catalog.format_type(a.atttypid, a.atttypmod),
      'nullable', NOT a.attnotnull,
      'defaultExpression', CASE WHEN a.attgenerated = '' AND a.attidentity = '' THEN pg_catalog.pg_get_expr(d.adbin, d.adrelid) END,
      'generationExpression', CASE WHEN a.attgenerated <> '' THEN pg_catalog.pg_get_expr(d.adbin, d.adrelid) END,
      'generation', a.attgenerated,
      'identity', a.attidentity,
      'collation', CASE WHEN col.oid IS NOT NULL THEN pg_catalog.format('%I.%I', ns.nspname, col.collname) END,
      'comment', pg_catalog.col_description(t.oid, a.attnum)
    ) AS item
    FROM pg_catalog.pg_attribute a
    LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
    LEFT JOIN pg_catalog.pg_collation col ON col.oid = a.attcollation
    LEFT JOIN pg_catalog.pg_namespace ns ON ns.oid = col.collnamespace
    WHERE a.attrelid = t.oid AND a.attnum > 0 AND NOT a.attisdropped
    ORDER BY a.attnum LIMIT 2001
  ) field), '[]'::jsonb),
  'constraints', COALESCE((SELECT pg_catalog.jsonb_agg(cn.item ORDER BY cn.name, cn.oid) FROM (
    SELECT c.conname AS name, c.oid, pg_catalog.jsonb_build_object(
      'name', c.conname,
      'kind', c.contype,
      'definition', pg_catalog.pg_get_constraintdef(c.oid, false),
      'deferrable', c.condeferrable,
      'initiallyDeferred', c.condeferred,
      'validated', c.convalidated,
      'inherited', c.conparentid <> 0 OR NOT c.conislocal OR (c.contype = 'c' AND c.coninhcount <> 0),
      'keyColumns', CASE WHEN c.contype IN ('p', 'u') THEN (
        SELECT pg_catalog.jsonb_agg(a.attname ORDER BY k.pos)
        FROM pg_catalog.unnest(c.conkey) WITH ORDINALITY AS k(attnum, pos)
        JOIN pg_catalog.pg_attribute a ON a.attrelid = t.oid AND a.attnum = k.attnum
      ) ELSE '[]'::jsonb END,
      'check', CASE WHEN c.contype = 'c' THEN pg_catalog.jsonb_build_object(
        'expression', pg_catalog.pg_get_expr(c.conbin, c.conrelid), 'noInherit', c.connoinherit,
        'comment', pg_catalog.obj_description(c.oid, 'pg_constraint'),
        'enforced', COALESCE((pg_catalog.to_jsonb(c)->>'conenforced')::boolean, true)
      ) END,
      'foreign', CASE WHEN c.contype = 'f' THEN pg_catalog.jsonb_build_object(
        'schema', rns.nspname, 'table', ref.relname, 'match', c.confmatchtype,
        'onUpdate', c.confupdtype, 'onDelete', c.confdeltype,
        'enforced', COALESCE((pg_catalog.to_jsonb(c)->>'conenforced')::boolean, true),
        'temporal', COALESCE((pg_catalog.to_jsonb(c)->>'conperiod')::boolean, false),
        'comment', pg_catalog.obj_description(c.oid, 'pg_constraint'),
        'standardTriggers', t.relkind = 'r' AND ref.relkind = 'r' AND (
          SELECT count(*) = 4 AND bool_and(g.tgisinternal AND g.tgenabled = 'O')
          FROM pg_catalog.pg_trigger g WHERE g.tgconstraint = c.oid
        ),
        'pairs', (SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('local', a.attname, 'remote', b.attname) ORDER BY k.pos)
          FROM pg_catalog.unnest(c.conkey) WITH ORDINALITY AS k(attnum, pos)
          JOIN pg_catalog.pg_attribute a ON a.attrelid = t.oid AND a.attnum = k.attnum
          JOIN pg_catalog.pg_attribute b ON b.attrelid = c.confrelid AND b.attnum = c.confkey[k.pos::int])
      ) END
    ) AS item
    FROM pg_catalog.pg_constraint c
    LEFT JOIN pg_catalog.pg_class ref ON ref.oid = c.confrelid
    LEFT JOIN pg_catalog.pg_namespace rns ON rns.oid = ref.relnamespace
    WHERE c.conrelid = t.oid AND c.contype IN ('p', 'f', 'u', 'c', 'x', 'n')
    ORDER BY c.conname, c.oid LIMIT 2001
  ) cn), '[]'::jsonb),
  'indexes', COALESCE((SELECT pg_catalog.jsonb_agg(ix.item ORDER BY ix.name, ix.oid) FROM (
    SELECT i.relname AS name, i.oid, pg_catalog.jsonb_build_object(
      'name', i.relname,
      'method', am.amname,
      'definition', pg_catalog.pg_get_indexdef(i.oid),
      'unique', x.indisunique,
      'primary', x.indisprimary,
      'valid', x.indisvalid,
      'ready', x.indisready,
      'replicaIdentity', x.indisreplident,
      'nullsNotDistinct', COALESCE((pg_catalog.to_jsonb(x)->>'indnullsnotdistinct')::boolean, false),
      'parts', (SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'column', a.attname, 'key', k.pos <= x.indnkeyatts,
        'descending', (COALESCE(x.indoption[(k.pos - 1)::int], 0) & 1) <> 0,
        'nullsFirst', (COALESCE(x.indoption[(k.pos - 1)::int], 0) & 2) <> 0
      ) ORDER BY k.pos)
        FROM pg_catalog.unnest(x.indkey) WITH ORDINALITY AS k(attnum, pos)
        LEFT JOIN pg_catalog.pg_attribute a ON a.attrelid = t.oid AND a.attnum = k.attnum),
      'constraint', (SELECT c.conname FROM pg_catalog.pg_constraint c WHERE c.conrelid = t.oid
        AND c.conindid = i.oid AND c.contype IN ('p', 'u', 'x') ORDER BY c.oid LIMIT 1)
    ) AS item
    FROM pg_catalog.pg_index x JOIN pg_catalog.pg_class i ON i.oid = x.indexrelid
    JOIN pg_catalog.pg_am am ON am.oid = i.relam
    WHERE x.indrelid = t.oid
    ORDER BY i.relname, i.oid LIMIT 2001
  ) ix), '[]'::jsonb),
  'triggers', COALESCE((SELECT pg_catalog.jsonb_agg(entry.item ORDER BY entry.name, entry.oid) FROM (
    SELECT g.tgname::text AS name, g.oid, pg_catalog.jsonb_build_object(
      'oid', g.oid::text, 'name', g.tgname, 'mode', g.tgenabled,
      'definition', pg_catalog.pg_get_triggerdef(g.oid, false),
      'internal', g.tgisinternal, 'inherited', COALESCE((pg_catalog.to_jsonb(g)->>'tgparentid')::oid, 0::oid) <> 0,
      'constraint', g.tgconstraint <> 0, 'signature', pg_catalog.md5((pg_catalog.to_jsonb(g) - 'tgname' - 'tgenabled')::text),
      'functionOid', g.tgfoid::text, 'functionSchema', fn.nspname, 'functionName', p.proname,
      'eventBits', g.tgtype, 'updatePositions', g.tgattr::smallint[],
      'argumentCount', g.tgnargs, 'argsHex', pg_catalog.encode(g.tgargs, 'hex'), 'conditional', g.tgqual IS NOT NULL,
      'oldTable', g.tgoldtable, 'newTable', g.tgnewtable, 'comment', pg_catalog.obj_description(g.oid, 'pg_trigger'),
      'extensionBound', EXISTS (SELECT FROM pg_catalog.pg_depend d
        WHERE d.classid = 'pg_catalog.pg_trigger'::regclass AND d.objid = g.oid AND d.deptype IN ('e', 'x'))
    ) AS item
    FROM pg_catalog.pg_trigger g JOIN pg_catalog.pg_proc p ON p.oid = g.tgfoid
    JOIN pg_catalog.pg_namespace fn ON fn.oid = p.pronamespace
    WHERE g.tgrelid = t.oid ORDER BY g.tgname, g.oid LIMIT 2001
  ) entry), '[]'::jsonb),
  'policies', ${policyCatalogueSql('t.oid')}
), t.oid::text, t.editable,
  pg_catalog.jsonb_build_object('indexes', COALESCE((SELECT pg_catalog.jsonb_object_agg(index_name, index_oid) FROM (
    SELECT i.relname::text AS index_name, i.oid::text AS index_oid
    FROM pg_catalog.pg_index x JOIN pg_catalog.pg_class i ON i.oid = x.indexrelid
    WHERE x.indrelid = t.oid ORDER BY i.oid LIMIT 2001
  ) index_ids), '{}'::jsonb),
    'keys', COALESCE((SELECT pg_catalog.jsonb_object_agg(key_name, key_oid) FROM (
      SELECT c.conname::text AS key_name, c.oid::text AS key_oid FROM pg_catalog.pg_constraint c
      WHERE c.conrelid = t.oid AND c.contype IN ('p', 'u') ORDER BY c.oid LIMIT 2001
    ) key_ids), '{}'::jsonb),
    'checks', COALESCE((SELECT pg_catalog.jsonb_object_agg(check_name, check_oid) FROM (
      SELECT c.conname::text AS check_name, c.oid::text AS check_oid FROM pg_catalog.pg_constraint c
      WHERE c.conrelid = t.oid AND c.contype = 'c' ORDER BY c.oid LIMIT 2001
    ) check_ids), '{}'::jsonb),
    'foreign', COALESCE((SELECT pg_catalog.jsonb_object_agg(conname::text,
      pg_catalog.jsonb_build_object('oid', oid::text, 'reference', confrelid::text, 'index', conindid::text)) FROM (
      SELECT c.conname, c.oid, c.confrelid, c.conindid FROM pg_catalog.pg_constraint c
      WHERE c.conrelid = t.oid AND c.contype = 'f' ORDER BY c.oid LIMIT 2001
    ) foreign_ids), '{}'::jsonb)), t.view_edit, t.materialized, t.materialized_manage, t.table_manage, t.comment_identity, t.identity_facts, t.policy_editable
FROM target t
`;

/** 用独立只读会话加载目录，服务端反编译文本保留实际表达式及必要的 schema 限定。 */
export async function readPostgresStructure(connection: PostgresConnection, table: string, includeCompareKeys?: true): Promise<PostgresStructureResult> {
  const small = { rows: 2, bytes: 8192 };
  await startPostgresDdl(connection, true);
  if (includeCompareKeys) await connection.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ', undefined, small);
  const { output, oid } = await readPostgresStructureFacts(connection, table);
  if (includeCompareKeys && (output.kind === 'r' || output.kind === 'p')) {
    const relation = await readRelation(connection, table);
    if (relation.oid !== oid) throw Error('核对键所属的 PostgreSQL 表已变化');
    const enums = await readPostgresScalarTransferEnums(connection, oid);
    output.compareKeys = await readPostgresCompareKeys(connection, relation, [...enums.values()].map(field => field.typeOid));
  }
  const committed = await connection.query('COMMIT', undefined, { ...small });
  if (committed.postgresCommand !== 'COMMIT') throw Error('PostgreSQL结构读取事务未完成');
  return output;
}

/** 在调用者的原事务读取完整目录和关系 OID，生成可复核的结构摘要。 */
export async function readPostgresStructureFacts(connection: PostgresConnection, table: string, ownTemporary = false) {
  const { schema, name } = postgresRelationName(table);
  const result = await connection.query(structureSql(ownTemporary), [schema, name], { rows: 2, bytes: 4 * 1024 * 1024 });
  if (result.truncated) throw Error('PostgreSQL结构超过显示预算，无法完整读取');
  if (result.rows.length !== 1 || typeof result.rows[0].c0 !== 'string' || typeof result.rows[0].c1 !== 'string') {
    throw Error('PostgreSQL关系不存在、已改名或没有读取结构的权限');
  }
  const parsed = postgresStructureResultSchema.safeParse(JSON.parse(result.rows[0].c0));
  if (!parsed.success || parsed.data.database !== connection.database || parsed.data.schema !== schema || parsed.data.name !== name) {
    throw Error('PostgreSQL结构回包不完整或目标已经变化');
  }
  const { c0: raw, c1: oid, c2: editable, c3: ids, c4: viewEdit, c5: materialized, c6: materializedManage } = result.rows[0] as { c0: string; c1: string; c2: string; c3: string; c4: string | null; c5: string | null; c6: string | null };
  const identity = JSON.parse(ids);
  const indexIds = catalogIds(identity.indexes, parsed.data.indexes);
  const keyIds = catalogIds(identity.keys, parsed.data.constraints.filter(key => key.kind === 'p' || key.kind === 'u'));
  const checkIds = catalogIds(identity.checks, parsed.data.constraints.filter(key => key.kind === 'c'));
  const foreignIds = new Map<string, { oid: string; reference: string; index: string }>(Object.entries(identity.foreign));
  const foreign = parsed.data.constraints.filter(key => key.kind === 'f');
  if (foreignIds.size !== foreign.length || foreign.some(key => {
    const value = foreignIds.get(key.name);
    return !value || ![value.oid, value.reference, value.index].every(oid => typeof oid === 'string' && /^\d+$/.test(oid));
  })) throw Error('PostgreSQL 外键身份回包不完整');
  const relationStamp = () => createHash('sha256').update(oid + '\0' + raw + '\0' + ids).digest('hex');
  const structureStamp = editable === 't' || result.rows[0].c10 === 't' ? relationStamp() : undefined;
  const output: PostgresStructureResult = { ...parsed.data, ...(editable === 't' ? { editStamp: structureStamp } : {}),
    ...(result.rows[0].c10 === 't' ? { policyStamp: structureStamp } : {}),
    ...(materializedManage && materialized ?
      { indexEditStamp: createHash('sha256').update(oid + '\0' + raw + '\0' + ids + '\0' + materialized).digest('hex'),
        materializedManageStamp: postgresViewStamp(materializedManage) } : {}),
    ...(viewEdit ? { viewEditStamp: postgresViewStamp(viewEdit) } : {}),
    ...(materialized ? { materialized: parsePostgresMaterializedFacts(materialized).state } : {}) };
  const tableManage = result.rows[0].c7;
  if (typeof tableManage === 'string') {
    const { stamp, rename, move, drop, truncate } = parsePostgresTableManageFacts(tableManage);
    output.tableManage = { stamp, rename, move, drop, truncate };
  }
  const commentIdentity = result.rows[0].c8;
  if (typeof commentIdentity === 'string')
    output.commentStamp = postgresCommentStamp(commentIdentity, output.comment, output.columns);
  const identityFacts = result.rows[0].c9;
  if (typeof identityFacts === 'string') output.identityStamp = postgresIdentityStamp(identityFacts);
  return { output, oid, indexIds, keyIds, foreignIds, checkIds };
}

/** 目录身份只接受与同一快照中的名称一一对应的 OID。 */
function catalogIds(raw: Record<string, string>, expected: { name: string }[]) {
  const ids = new Map(Object.entries(raw));
  if (ids.size !== expected.length || expected.some(entry => !/^\d+$/.test(ids.get(entry.name) ?? '')))
    throw Error('PostgreSQL 目录身份回包不完整');
  return ids;
}
