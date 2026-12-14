import { createHash } from 'node:crypto';
import { postgresDdlLiteral } from '../../shared/postgresCreateTable';
import { postgresIdentifier as quote, postgresRelationName } from '../../shared/postgresSql';
import type { PostgresStructureTablePair } from '../../shared/postgresStructureCompare';
import type { PostgresConnection } from './connection';
import { readPostgresRelationSecurity } from './relationStructure';
import { containsPostgresSequenceCall, postgresIndexDefinitionPrefix, postgresStructureTableName } from './structureDefinitions';
import { preparePostgresPartitionTriggerCopy } from './structurePartitionTriggers';
import { preparePostgresPartitionPolicies } from './structurePolicies';

const limit = 1024;
const qualified = (schema: string, name: string) => quote(schema) + '.' + quote(name);
type Comments = [name: string, comment: string][];
type DefaultChange = [column: string, expression: string | null];
type PartitionCheck = [name: string, definition: string, validated: boolean, comment: string | null];
type PartitionIndex = [name: string, unique: boolean, definition: string, comment: string | null, usesDatabaseCollation: boolean];
export interface PostgresPartitionMember {
  oid: string; parent: string; schema: string; name: string; bound: string | null; key: string | null;
  keyFields: string[];
  heap: boolean; comment: string | null; columns: Comments;
  defaults: DefaultChange[]; checks: PartitionCheck[]; indexes: PartitionIndex[];
  owned: boolean; issue?: string; localTriggerOnly?: true; localRowSecurity?: true;
}

/** 区分各级可重放的本地定义和附属对象。附属索引必须挂在直接父分区的索引下。 */
export async function readPostgresPartitionTree(connection: PostgresConnection, oid: string,
  subtree = false): Promise<PostgresPartitionMember[] | undefined> {
  const result = await connection.query(`
    WITH RECURSIVE tree(oid, parent, depth, pending) AS (
      SELECT $1::oid, 0::oid, 0, $2::boolean AND EXISTS (
        SELECT FROM pg_catalog.pg_inherits h WHERE h.inhrelid=$1::oid
          AND COALESCE((pg_catalog.to_jsonb(h)->>'inhdetachpending')::boolean, false)
      )
      UNION ALL
      SELECT h.inhrelid, h.inhparent, t.depth + 1, COALESCE((pg_catalog.to_jsonb(h)->>'inhdetachpending')::boolean, false)
      FROM pg_catalog.pg_inherits h JOIN tree t ON t.oid=h.inhparent
    ), bounded AS MATERIALIZED (SELECT * FROM tree LIMIT ${limit + 1}), columns AS MATERIALIZED (
      SELECT t.oid, t.parent, a.attnum, a.attname::text AS name, a.atttypid, a.atttypmod,
        a.attcollation, a.attnotnull, a.attidentity, a.attgenerated, a.attstorage, a.attoptions, a.attstattarget,
        pg_catalog.to_jsonb(a)->>'attcompression' AS compression, pg_catalog.col_description(t.oid,a.attnum) AS note,
        d.oid AS default_oid, pg_catalog.pg_get_expr(d.adbin,d.adrelid) AS expression
      FROM bounded t JOIN pg_catalog.pg_attribute a ON a.attrelid=t.oid AND a.attnum>0 AND NOT a.attisdropped
      LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
    ), shapes AS (
      SELECT oid, pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(name, atttypid, atttypmod, attcollation, attnotnull,
        attidentity, attgenerated, CASE WHEN attidentity<>'' OR attgenerated<>'' THEN expression END,
        attstorage, attoptions, attstattarget, compression) ORDER BY attnum) AS shape,
        pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(name, note) ORDER BY attnum) FILTER (WHERE note IS NOT NULL) AS notes
      FROM columns GROUP BY oid
    ), defaults AS (
      SELECT a.oid, pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(a.name,a.expression) ORDER BY a.attnum) AS definitions,
        pg_catalog.bool_and(NOT EXISTS (
          SELECT FROM pg_catalog.pg_depend d WHERE d.classid='pg_catalog.pg_attrdef'::regclass AND d.objid=a.default_oid
            AND d.refobjid>=16384
            AND NOT (d.refclassid='pg_catalog.pg_class'::regclass AND d.refobjid=a.oid AND d.refobjsubid=a.attnum AND d.deptype='a')
        )) AS portable
      FROM columns a JOIN columns p ON p.oid=a.parent AND p.name=a.name
      WHERE a.attidentity='' AND a.attgenerated='' AND a.expression IS DISTINCT FROM p.expression
      GROUP BY a.oid
    ), checks AS (
      SELECT k.conrelid, pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(k.conname, pg_catalog.pg_get_constraintdef(k.oid),
        k.convalidated, pg_catalog.obj_description(k.oid,'pg_constraint')) ORDER BY k.conname COLLATE pg_catalog."C")
        FILTER (WHERE k.conislocal) AS definitions,
        pg_catalog.bool_and(
          k.conislocal AND k.coninhcount=0 AND COALESCE((pg_catalog.to_jsonb(k)->>'conenforced')::boolean,true) AND NOT EXISTS (
            SELECT FROM pg_catalog.pg_depend d WHERE d.classid='pg_catalog.pg_constraint'::regclass AND d.objid=k.oid
              AND d.refobjid>=16384
              AND NOT (d.refclassid='pg_catalog.pg_class'::regclass AND d.refobjid=k.conrelid
                AND (d.deptype='a' OR d.deptype='n' AND d.refobjsubid>0))
          ) OR NOT k.conislocal AND k.coninhcount=1 AND p.oid IS NOT NULL AND pg_catalog.obj_description(k.oid,'pg_constraint') IS NULL
            AND k.convalidated=p.convalidated
            AND pg_catalog.pg_get_constraintdef(k.oid)=pg_catalog.pg_get_constraintdef(p.oid)
        ) AS portable
      FROM bounded t JOIN pg_catalog.pg_constraint k ON k.conrelid=t.oid AND k.contype='c'
      LEFT JOIN pg_catalog.pg_constraint p ON p.conrelid=t.parent AND p.contype='c' AND p.conname=k.conname
      WHERE t.depth>0 GROUP BY k.conrelid
    ), indexes AS (
      SELECT tree.oid, pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(i.relname, x.indisunique,
        pg_catalog.substring(d.definition, pg_catalog.length(d.prefix)+1), d.note,
        x.indexprs IS NOT NULL OR x.indpred IS NOT NULL OR 'pg_catalog."default"'::regcollation::oid=ANY(x.indcollation))
        ORDER BY i.relname COLLATE pg_catalog."C") FILTER (WHERE h.inhparent IS NULL) AS definitions,
        pg_catalog.bool_and(x.indisvalid AND x.indisready AND x.indislive AND NOT x.indisclustered
          AND i.reloptions IS NULL AND i.reltablespace=0 AND CASE
          WHEN h.inhparent IS NOT NULL THEN p.indrelid IS NOT DISTINCT FROM tree.parent AND d.note IS NULL
          ELSE NOT x.indisprimary AND NOT x.indisexclusion AND x.indimmediate AND NOT x.indisreplident
            AND i.relam<16384 AND pg_catalog.starts_with(d.definition, d.prefix)
            AND NOT EXISTS (SELECT FROM pg_catalog.pg_attribute a WHERE a.attrelid=i.oid AND a.attstattarget>=0)
            AND NOT EXISTS (SELECT FROM pg_catalog.pg_depend dep
              WHERE dep.classid='pg_catalog.pg_class'::regclass AND dep.objid=i.oid
                AND (dep.deptype='e' OR dep.refobjid>=16384
                  AND NOT (dep.refclassid='pg_catalog.pg_class'::regclass AND dep.refobjid=tree.oid
                    AND (dep.deptype='a' OR dep.deptype='n' AND dep.refobjsubid>0))))
          END) AS portable
      FROM bounded tree JOIN pg_catalog.pg_index x ON x.indrelid=tree.oid
      JOIN pg_catalog.pg_class i ON i.oid=x.indexrelid JOIN pg_catalog.pg_class t ON t.oid=tree.oid
      JOIN pg_catalog.pg_namespace n ON n.oid=t.relnamespace
      LEFT JOIN pg_catalog.pg_inherits h ON h.inhrelid=i.oid
      LEFT JOIN pg_catalog.pg_index p ON p.indexrelid=h.inhparent
      CROSS JOIN LATERAL (SELECT ${postgresIndexDefinitionPrefix} AS prefix,
        pg_catalog.pg_get_indexdef(i.oid) AS definition, pg_catalog.obj_description(i.oid,'pg_class') AS note) d
      WHERE tree.depth>0 GROUP BY tree.oid
    )
    SELECT pg_catalog.jsonb_build_object('oid', c.oid::text, 'parent', t.parent::text,
      'schema', n.nspname, 'name', c.relname, 'bound', pg_catalog.pg_get_expr(c.relpartbound,c.oid),
      'key', pg_catalog.pg_get_partkeydef(c.oid), 'heap', COALESCE(am.amname = 'heap', false),
      'keyFields', ARRAY(SELECT a.attname::text FROM pg_catalog.pg_attribute a
        WHERE pt.partrelid IS NOT NULL AND a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
          AND (a.attnum=ANY(pt.partattrs) OR pt.partexprs IS NOT NULL AND EXISTS (
            SELECT FROM pg_catalog.pg_depend d WHERE d.classid='pg_catalog.pg_class'::regclass AND d.objid=c.oid
              AND d.objsubid=a.attnum AND d.refclassid=d.classid AND d.refobjid=c.oid AND d.refobjsubid=0 AND d.deptype='i'))
        ORDER BY a.attnum),
      'owned', pg_catalog.pg_has_role(c.relowner, 'USAGE'),
      'comment', pg_catalog.obj_description(c.oid, 'pg_class'), 'columns', COALESCE(a.notes, '[]'::jsonb),
      'defaults', COALESCE(df.definitions, '[]'::jsonb), 'checks', COALESCE(ck.definitions, '[]'::jsonb),
      'indexes', COALESCE(ix.definitions, '[]'::jsonb))::text,
      c.relpersistence='p' AND NOT t.pending AND NOT c.relhasrules AND c.relispartition=(t.depth>0 OR $2::boolean)
        AND c.reloptions IS NULL AND c.reltablespace=0 AND c.relreplident='d'
        AND (c.relkind='p' AND (c.relam=0 OR am.amname='heap') OR t.depth>0 AND c.relkind='r' AND am.amname='heap')
        AND NOT EXISTS (SELECT FROM pg_catalog.pg_statistic_ext s WHERE s.stxrelid=c.oid)
        AND (t.depth=0 OR (
          a.shape IS NOT DISTINCT FROM parent.shape
          AND COALESCE(df.portable,true) AND COALESCE(ck.portable,true) AND COALESCE(ix.portable,true)
          AND NOT EXISTS (SELECT FROM pg_catalog.pg_constraint k WHERE k.conrelid=c.oid AND k.contype<>'c'
            AND (k.conislocal OR k.coninhcount=0 OR pg_catalog.obj_description(k.oid,'pg_constraint') IS NOT NULL))
          AND NOT EXISTS (
            SELECT FROM pg_catalog.pg_depend d WHERE d.classid='pg_catalog.pg_class'::regclass AND d.objid=c.oid
              AND d.refobjid>=16384
              AND NOT (d.refclassid='pg_catalog.pg_class'::regclass AND d.refobjid IN (c.oid,t.parent))
              AND NOT (d.refclassid='pg_catalog.pg_namespace'::regclass AND d.refobjid=n.oid))
        )),
      t.depth>0 AND EXISTS (SELECT FROM pg_catalog.pg_trigger g WHERE g.tgrelid=c.oid AND NOT g.tgisinternal
        AND COALESCE((pg_catalog.to_jsonb(g)->>'tgparentid')::oid,0)=0),
      t.depth>0 AND (c.relrowsecurity OR c.relforcerowsecurity OR EXISTS (
        SELECT FROM pg_catalog.pg_policy policy WHERE policy.polrelid=c.oid))
    FROM bounded t JOIN pg_catalog.pg_class c ON c.oid=t.oid JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
    LEFT JOIN pg_catalog.pg_partitioned_table pt ON pt.partrelid=c.oid
    LEFT JOIN pg_catalog.pg_am am ON am.oid=c.relam LEFT JOIN shapes a ON a.oid=c.oid LEFT JOIN shapes parent ON parent.oid=t.parent
    LEFT JOIN defaults df ON df.oid=c.oid LEFT JOIN checks ck ON ck.conrelid=c.oid LEFT JOIN indexes ix ON ix.oid=c.oid
    ORDER BY t.depth, pg_catalog.pg_get_expr(c.relpartbound,c.oid)='DEFAULT', n.nspname COLLATE pg_catalog."C", c.relname COLLATE pg_catalog."C"
  `, [oid, subtree], { rows: limit + 1, bytes: 2 * 1024 * 1024 });
  if (result.truncated || !result.rows.length || result.rows.length > limit) return;
  return result.rows.map(row => {
    if (typeof row.c0 !== 'string') throw Error('无法读取分区目录');
    const part = JSON.parse(row.c0) as PostgresPartitionMember;
    if (row.c3 === 't') part.localRowSecurity = true;
    if (row.c1 !== 't') part.issue = '分区包含不兼容的本地定义、外部关系或自定义依赖';
    else if (part.defaults.some(([, expression]) => expression !== null && containsPostgresSequenceCall(expression)) ||
        part.checks.some(([, definition]) => containsPostgresSequenceCall(definition)) ||
        part.indexes.some(([, , definition]) => containsPostgresSequenceCall(definition)))
      part.issue = '子分区定义依赖无法重建的序列';
    else if (part.parent === '0' && (!part.key || !subtree && !!part.bound) ||
        (subtree || part.parent !== '0') && (!part.bound || !/^(?:DEFAULT$|FOR VALUES )/.test(part.bound)) ||
        part.key && !/^(?:RANGE|LIST|HASH) \(/.test(part.key)) part.issue = '无法核对分区策略或边界';
    else if (row.c2 === 't') {
      part.issue = '子分区包含独立定义的触发器';
      part.localTriggerOnly = true;
    }
    return part;
  });
}

async function readTree(connection: PostgresConnection, oid: string) {
  const parts = await readPostgresPartitionTree(connection, oid);
  if (!parts) throw Error('分区树目录不完整或超过新建传输预算');
  for (const part of parts)
    if (part.issue && !part.localTriggerOnly) throw Error(part.issue + '：' + qualified(part.schema, part.name));
  return parts;
}

const storage = (part: PostgresPartitionMember) => part.heap ? ' USING heap' : '';
const comment = (kind: 'TABLE' | 'COLUMN' | 'CONSTRAINT' | 'INDEX', sql: string, value: string) =>
  'COMMENT ON ' + kind + ' ' + sql + ' IS ' + postgresDdlLiteral(value);

export function postgresPartitionSignature(part: PostgresPartitionMember, table: string, parent: string | undefined, relativeDefaults = true) {
  return JSON.stringify([table, parent ?? null, part.key, part.bound, part.heap, part.comment, part.columns,
    relativeDefaults ? part.defaults : [], part.checks, part.indexes]);
}

/** 默认值先于下一级分区设置，约束和索引在历史数据就绪后再建。 */
export function postgresPartitionCreation(part: PostgresPartitionMember, to: string, parent: string, relativeDefaults = true) {
  const { schema, name } = postgresRelationName(to);
  const indexes = part.indexes.map(([original, ...shape]): PartitionIndex => [
    'tabrelio_part_idx_' + createHash('sha256').update(to + '\0' + qualified(part.schema, original)).digest('hex').slice(0, 24), ...shape,
  ]).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  return {
    names: [name, ...indexes.map(([index]) => index)],
    expected: postgresPartitionSignature({ ...part, indexes }, to, parent, relativeDefaults),
    beforeData: [
      `CREATE TABLE ${to} PARTITION OF ${parent} ${part.bound}` + (part.key ? ' PARTITION BY ' + part.key : '') + storage(part),
      ...part.defaults.map(([column, expression]) => 'ALTER TABLE ONLY ' + to + ' ALTER COLUMN ' + quote(column) +
        (expression === null ? ' DROP DEFAULT' : ' SET DEFAULT (' + expression + ')')),
    ],
    afterData: [
      ...part.checks.flatMap(([constraint, definition, , note]) => [
        `ALTER TABLE ${to} ADD CONSTRAINT ${quote(constraint)} ${definition}`,
        ...(note === null ? [] : [comment('CONSTRAINT', quote(constraint) + ' ON ' + to, note)]),
      ]),
      ...(part.comment === null ? [] : [comment('TABLE', to, part.comment)]),
      ...part.columns.map(([column, note]) => comment('COLUMN', to + '.' + quote(column), note)),
      // 上级索引先创建。即使本地索引定义相同，也保持独立的挂接身份。
      ...indexes.flatMap(([index, unique, definition, note]) => [
        `CREATE ${unique ? 'UNIQUE ' : ''}INDEX ${quote(index)} ON ${to} ${definition}`,
        ...(note === null ? [] : [comment('INDEX', qualified(schema, index), note)]),
      ]),
    ],
  };
}

/** 目标子分区跟随选定的 schema。异名根表使用稳定名称，避免同库占名和批内歧义。 */
export async function preparePostgresTransferPartitions(source: PostgresConnection, target: PostgresConnection,
  sourceOid: string, sourceTable: string, targetTable: string, check: () => void,
  copy?: { includePolicies?: boolean; includeTriggers?: boolean; withData: boolean }) {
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
    return { part, from, to, ...postgresPartitionCreation(part, to, parent) };
  });
  const expected = parts.map(part => part.expected).sort();
  const triggers = await preparePostgresPartitionTriggerCopy(source, target, [root, ...children], byOid, check,
    { include: !copy || !!copy.includeTriggers });
  // 直读分区使用该分区的策略。连同停用的策略一起重放，避免日后启用时丢失原规则。
  const security = new Map<string, Awaited<ReturnType<typeof preparePostgresPartitionPolicies>>>();
  for (const { part, from, to } of parts) {
    if (!part.localRowSecurity) continue;
    if (copy && !copy.includePolicies) {
      const state = await readPostgresRelationSecurity(source, part.oid);
      if (copy.withData && state.rowSecurity) throw Error('复制受行级安全保护的子分区及数据需要勾选复制行级安全策略：' + from);
      continue;
    }
    security.set(to, await preparePostgresPartitionPolicies(source, target, part.oid, to, check, !!copy));
  }
  return {
    sourceOid,
    clause: ' PARTITION BY ' + root.key + storage(root),
    names: parts.flatMap(part => part.names),
    usesDatabaseCollation: children.some(part => part.indexes.some(index => index[4])),
    bindings: parts.map(({ part, from, to }) => ({ sourceOid: part.oid, source: from, target: to })),
    beforeData: parts.flatMap(part => part.beforeData),
    afterData: parts.flatMap(part => part.afterData),
    triggerSql: triggers.statements,
    policySql: [...security.values()].flatMap(plan => plan.statements),
    stamp: JSON.stringify([root, children, expected, triggers.stamp, [...security].map(([name, plan]) => [name, plan.stamp])]),
    async verifySource() {
      if (JSON.stringify(await readTree(source, sourceOid)) !== JSON.stringify([root, ...children]))
        throw Error('来源分区树在复制期间变化，未提交');
      await triggers.verifySource();
      for (const plan of security.values()) await plan.verifySource();
    },
    async verify(oid: string) {
      const [actualRoot, ...children] = await readTree(target, oid);
      const names = new Map([[actualRoot.oid, targetTable], ...children.map(part => [part.oid, qualified(part.schema, part.name)] as const)]);
      const verified = children.map(part => postgresPartitionSignature(part, names.get(part.oid)!, names.get(part.parent))).sort();
      if (actualRoot.key !== root.key || actualRoot.heap !== root.heap || JSON.stringify(verified) !== JSON.stringify(expected) ||
          children.some(part => part.localRowSecurity && !security.has(names.get(part.oid)!)))
        throw Error('目标分区树回读与预览不同，整批未提交');
      await triggers.verify([actualRoot, ...children]);
    },
    async verifyPolicies(oid: string) {
      if (!security.size) return;
      const parts = await readTree(target, oid);
      const children = new Map(parts.slice(1).map(part => [qualified(part.schema, part.name), part]));
      for (const [name, plan] of security) {
        const part = children.get(name);
        if (!part?.localRowSecurity) throw Error('目标分区行级安全设置缺失：' + name);
        await plan.verify(part.oid);
      }
    },
  };
}

export type PostgresTransferPartitionPlan = Awaited<ReturnType<typeof preparePostgresTransferPartitions>>;

/** 比较单表时可限定为实际引用的子分区所属根表，批量执行时则核对整个清单。 */
export async function readPostgresPartitionRoots(connection: PostgresConnection, names: readonly string[], check: () => void,
  references?: readonly string[]) {
  if (!names.length || references?.length === 0) return new Map<string, string>();
  const result = await connection.query(`
    WITH referenced_roots AS MATERIALIZED (
      SELECT DISTINCT pg_catalog.pg_partition_root(c.oid)::oid AS oid
      FROM pg_catalog.unnest($2::text[]) ref(name)
      JOIN pg_catalog.pg_class c ON c.oid=pg_catalog.to_regclass(ref.name)
      WHERE c.relispartition
    )
    SELECT item.name, c.oid::text FROM pg_catalog.unnest($1::text[]) item(name)
    JOIN pg_catalog.pg_class c ON c.oid=pg_catalog.to_regclass(item.name)
    WHERE c.relkind='p' AND NOT c.relispartition
      AND ($2::text[] IS NULL OR c.oid IN (SELECT oid FROM referenced_roots))
  `, [names, references ?? null], { rows: names.length, bytes: 64 * 1024 });
  check();
  if (result.truncated) throw Error('批量传输的分区父表目录超过读取预算');
  return new Map(result.rows.map(({ c0: name, c1: oid }) => {
    if (typeof name !== 'string' || typeof oid !== 'string' || !/^\d+$/.test(oid)) throw Error('分区父表目录回包不完整');
    return [name, oid];
  }));
}

/** 先冻结所有待建分区树的关系名，整批外键和视图才能引用同一个目标子分区。 */
export async function preparePostgresTransferPartitionBatch(source: PostgresConnection, target: PostgresConnection,
  creating: readonly PostgresStructureTablePair[], check: () => void, references?: readonly string[]) {
  const plans = new Map<string, PostgresTransferPartitionPlan>();
  const roots = await readPostgresPartitionRoots(source, creating.map(pair => postgresStructureTableName(pair.source)), check, references);
  for (const pair of creating) {
    const from = postgresStructureTableName(pair.source), oid = roots.get(from);
    if (!oid) continue;
    const to = postgresStructureTableName(pair.target);
    plans.set(to, await preparePostgresTransferPartitions(source, target, oid, from, to, check));
  }
  return plans;
}
