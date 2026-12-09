import { postgresDdlLiteral } from '../../shared/postgresCreateTable';
import { postgresIdentifier, postgresRelationName } from '../../shared/postgresSql';
import type { PostgresTableCopyInput } from '../../shared/postgresTableCopy';
import type { PostgresConnection } from './connection';
import { readPostgresStructureFacts } from './relationStructure';
import { postgresOwnedSequenceName, readPostgresSequenceAllocation } from './sequence';
import { postgresForeignDefinitionPrefix, postgresForeignReferenceSql } from './structureDefinitions';
import { readPostgresStructurePolicies } from './structurePolicies';
import { readPostgresStructureTriggers } from './structureTriggers';
import { readPostgresOwnedSequences, type PostgresOwnedSequence } from './tableBackup';

interface CopyColumn {
  name: string; signature: string; generated: boolean; identity: boolean; cycle: boolean;
  sequenceDefault: boolean; defaultExpression: string | null; defaultDependencies?: string;
}

interface CopyForeignKey {
  name: string; oid: string; parentOid: string; indexOid: string; self: boolean;
  reference: Parameters<typeof postgresForeignReferenceSql>[0];
  comment: string | null; semantics: string;
}

/** 只读取来源表声明的外键。保留服务器反编译的列、动作和验证状态，改写准确的表名位置。 */
async function readPostgresCopyForeignKeys(connection: PostgresConnection, oid: string): Promise<CopyForeignKey[]> {
  const result = await connection.query(`
    SELECT c.conname::text, c.oid::text, c.confrelid::text, c.conindid::text,
      n.nspname::text, r.relname::text, pg_catalog.pg_get_constraintdef(c.oid, false),
      ${postgresForeignDefinitionPrefix}, pg_catalog.format('%I.%I', n.nspname, r.relname),
      pg_catalog.obj_description(c.oid, 'pg_constraint'),
      pg_catalog.jsonb_build_array(c.conpfeqop::text, c.conppeqop::text, c.conffeqop::text,
        c.convalidated, c.condeferrable, c.condeferred, COALESCE((pg_catalog.to_jsonb(c)->>'conenforced')::boolean, true))::text,
      c.conislocal AND c.conparentid = 0 AND NOT COALESCE((pg_catalog.to_jsonb(c)->>'conperiod')::boolean, false)
        AND NOT EXISTS (SELECT FROM pg_catalog.pg_trigger t WHERE t.tgconstraint = c.oid AND t.tgenabled <> 'O'),
      c.confrelid = c.conrelid OR (pg_catalog.has_schema_privilege(n.oid, 'USAGE') AND NOT EXISTS (
        SELECT FROM pg_catalog.unnest(c.confkey) AS a(attnum)
        WHERE NOT pg_catalog.has_column_privilege(c.confrelid, a.attnum, 'REFERENCES')))
    FROM pg_catalog.pg_constraint c
    JOIN pg_catalog.pg_class r ON r.oid = c.confrelid
    JOIN pg_catalog.pg_namespace n ON n.oid = r.relnamespace
    WHERE c.conrelid = $1::oid AND c.contype = 'f'
    ORDER BY c.conname::text COLLATE "C", c.oid LIMIT 2001
  `, [oid], { rows: 2001, bytes: 2 * 1024 * 1024 });
  if (result.truncated || result.rows.length > 2000) throw Error('外键目录不完整或超过复制预算');
  return result.rows.map(row => {
    const { c0: name, c1: constraintOid, c2: parentOid, c3: indexOid, c4: schema, c5: parent,
      c6: declaration, c7: prefix, c8: deparsedParent, c9: comment, c10: semantics, c11: ordinary, c12: permitted } = row;
    if (typeof name !== 'string' || typeof constraintOid !== 'string' || typeof parentOid !== 'string' || typeof indexOid !== 'string' ||
        typeof schema !== 'string' || typeof parent !== 'string' || typeof declaration !== 'string' || typeof prefix !== 'string' ||
        typeof deparsedParent !== 'string' || (comment !== null && typeof comment !== 'string') || typeof semantics !== 'string')
      throw Error('外键目录不完整，无法复制');
    const head = prefix + deparsedParent;
    if (ordinary !== 't' || !declaration.startsWith(head + '(')) throw Error('无法按原定义复制特殊外键 ' + name);
    if (permitted !== 't') throw Error('缺少复制外键所需的父表引用权限：' + schema + '.' + parent);
    return { name, oid: constraintOid, parentOid, indexOid, self: parentOid === oid,
      reference: { prefix, schema, name: parent, tail: declaration.slice(head.length) }, comment, semantics };
  });
}

/** 自引用替换限定名，普通外键保留原父表。 */
function foreignKeyReference(key: CopyForeignKey, target: Pick<PostgresTableCopyInput, 'schema' | 'name'>) {
  return postgresForeignReferenceSql(key.self ? { ...key.reference, schema: target.schema, name: target.name } : key.reference);
}

export async function verifyPostgresCopyForeignKeys(connection: PostgresConnection, oid: string, input: PostgresTableCopyInput,
  expected: readonly CopyForeignKey[]) {
  const actual = await readPostgresCopyForeignKeys(connection, oid);
  if (actual.length !== expected.length) throw Error('副本外键数量与预览不同');
  for (const [index, key] of expected.entries()) {
    const copy = actual[index];
    if (copy.name !== key.name || copy.oid === key.oid || copy.parentOid !== (key.self ? oid : key.parentOid) ||
        copy.comment !== key.comment || copy.semantics !== key.semantics ||
        postgresForeignReferenceSql(copy.reference) !== foreignKeyReference(key, input))
      throw Error('副本外键定义或父表绑定与预览不同：' + key.name);
  }
}

/** 触发器和策略的目录快照属于同一张表。 */
export async function readPostgresCopyStructure(connection: PostgresConnection, table: string, oid: string) {
  const facts = await readPostgresStructureFacts(connection, table);
  if (facts.oid !== oid) throw Error('复制表的目录身份已变化');
  return facts.output;
}

/** 目录原文以 OID 和目录行版本共同签名。数据提交不参与结构代次。 */
export async function readPostgresCopyRelation(connection: PostgresConnection, input: PostgresTableCopyInput) {
  const { schema, name } = postgresRelationName(input.source);
  const result = await connection.query(`
    SELECT c.oid::text, pg_catalog.obj_description(c.oid, 'pg_class'),
      pg_catalog.md5(pg_catalog.jsonb_build_array(c.xmin::text, n.oid::text,
        ARRAY(SELECT pg_catalog.jsonb_build_array(a.attnum, a.xmin::text, pg_catalog.col_description(c.oid, a.attnum))
          FROM pg_catalog.pg_attribute a WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped ORDER BY a.attnum),
        ARRAY(SELECT pg_catalog.jsonb_build_array(d.oid::text, d.xmin::text) FROM pg_catalog.pg_attrdef d WHERE d.adrelid = c.oid ORDER BY d.oid),
        ARRAY(SELECT pg_catalog.jsonb_build_array(k.oid::text, k.xmin::text, pg_catalog.obj_description(k.oid, 'pg_constraint'))
          FROM pg_catalog.pg_constraint k WHERE k.conrelid = c.oid ORDER BY k.oid),
        ARRAY(SELECT pg_catalog.jsonb_build_array(i.indexrelid::text, i.xmin::text, ci.xmin::text, pg_catalog.obj_description(i.indexrelid, 'pg_class'))
          FROM pg_catalog.pg_index i JOIN pg_catalog.pg_class ci ON ci.oid = i.indexrelid WHERE i.indrelid = c.oid ORDER BY i.indexrelid),
        ARRAY(SELECT pg_catalog.jsonb_build_array(s.oid::text, s.xmin::text)
          FROM pg_catalog.pg_statistic_ext s WHERE s.stxrelid = c.oid ORDER BY s.oid),
        ARRAY(SELECT pg_catalog.jsonb_build_array(q.seqrelid::text, q.xmin::text)
          FROM pg_catalog.pg_depend d JOIN pg_catalog.pg_sequence q ON q.seqrelid = d.objid
          WHERE d.refclassid = 'pg_catalog.pg_class'::regclass AND d.refobjid = c.oid
            AND d.classid = 'pg_catalog.pg_class'::regclass AND d.deptype = 'i' ORDER BY q.seqrelid)
      )::text), c.relrowsecurity, pg_catalog.row_security_active(c.oid), c.relkind
    FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname::text = $1 AND c.relname::text = $2
      AND n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
      AND c.relpersistence = 'p' AND NOT c.relispartition
      AND (c.relkind = 'p' OR c.relkind = 'r'
        AND NOT EXISTS (SELECT FROM pg_catalog.pg_inherits i WHERE i.inhrelid = c.oid OR i.inhparent = c.oid))
      AND pg_catalog.has_schema_privilege(n.oid, 'USAGE')
      AND pg_catalog.has_table_privilege(c.oid, 'SELECT')
  `, [schema, name], { rows: 2, bytes: 16 * 1024 });
  const row = result.rows[0];
  if (connection.database !== input.database || result.truncated || result.rows.length !== 1 ||
      typeof row?.c0 !== 'string' || typeof row.c2 !== 'string' || (row.c5 !== 'r' && row.c5 !== 'p'))
    throw Error('来源必须是可读取的普通 PostgreSQL 持久表或声明式分区父表');
  if (input.mode === 'data' && row.c3 !== 'f') {
    if (!input.includePolicies) throw Error('复制受行级安全保护的表及数据需要勾选复制行级安全策略');
    if (row.c4 !== 'f') throw Error('当前账号受行级安全策略限制，无法完整复制数据');
  }
  return { oid: row.c0, comment: typeof row.c1 === 'string' ? row.c1 : null, kind: row.c5, stamp: row.c2 };
}

export async function readPostgresCopySource(connection: PostgresConnection, input: PostgresTableCopyInput,
  relation?: Awaited<ReturnType<typeof readPostgresCopyRelation>>) {
  const { oid, kind, comment, stamp } = relation ?? await readPostgresCopyRelation(connection, input);
  if (kind !== 'r') throw Error('来源表类型已变化，请重新预览');
  const fields = await readPostgresCopyColumns(connection, oid);
  const serials = fields.some(column => column.sequenceDefault)
    ? await readPostgresOwnedSequences(connection, oid, true) : new Map<string, PostgresOwnedSequence>();
  const unsupported = fields.find(column => column.sequenceDefault && !serials.has(column.name));
  if (unsupported) throw Error('来源字段引用外部、共享或无法独立复制的序列：' + unsupported.name);
  if (input.mode === 'data' && (fields.some(column => column.cycle) || [...serials.values()].some(serial => serial.cycle)))
    throw Error('循环序列仅支持复制结构');
  const columns = serials.size ? await readPostgresCopyColumns(connection, oid, true) : fields;
  const defaults = serials.size ? columns.map(column => [column.defaultExpression, column.defaultDependencies]) : [];
  const foreignKeys = input.includeForeignKeys ? await readPostgresCopyForeignKeys(connection, oid) : [];
  const structure = input.includeTriggers || input.includePolicies ? await readPostgresCopyStructure(connection, input.source, oid) : undefined;
  const triggers = input.includeTriggers && structure ? await readPostgresStructureTriggers(connection, oid, structure, input.source) : undefined;
  const triggerStamp = triggers && [...triggers.values()].map(({ native, meta }) => [native, meta]);
  const policyState = input.includePolicies && structure ? { rowSecurity: structure.rowSecurity, forceRowSecurity: structure.forceRowSecurity,
    policies: await readPostgresStructurePolicies(connection, oid, structure.policies ?? [], true) } : undefined;
  const policyStamp = policyState && [policyState.rowSecurity, policyState.forceRowSecurity,
    [...policyState.policies.values()].map(({ native, columns, bindings }) => [native, columns, bindings])];
  return { oid, comment, stamp: JSON.stringify([oid, stamp, comment, [...serials], defaults, foreignKeys, triggerStamp, policyStamp]),
    columns, serials, foreignKeys, triggers, policyState };
}

/** 比较字段类型、修饰、排序规则、空值约束、标识和生成方式。 */
export async function readPostgresCopyColumns(connection: PostgresConnection, oid: string, includeDefaults = false): Promise<CopyColumn[]> {
  const result = await connection.query(`
    SELECT a.attname,
      pg_catalog.jsonb_build_array(a.attname, a.atttypid::text, a.atttypmod, a.attcollation::text,
        a.attnotnull, a.attidentity, a.attgenerated)::text,
      a.attgenerated <> '', a.attidentity <> '',
      COALESCE(q.seqcycle, false),
      COALESCE(a.attgenerated = '' AND (pg_catalog.pg_get_expr(f.adbin, f.adrelid) ~* '\\mnextval\\M'
        OR EXISTS (SELECT FROM pg_catalog.pg_depend d JOIN pg_catalog.pg_class seq ON seq.oid = d.refobjid AND seq.relkind = 'S'
          WHERE d.classid = 'pg_catalog.pg_attrdef'::regclass AND d.objid = f.oid AND d.refclassid = 'pg_catalog.pg_class'::regclass)), false),
      CASE WHEN $2::boolean AND a.attidentity = '' AND a.attgenerated = '' THEN pg_catalog.pg_get_expr(f.adbin, f.adrelid) END,
      CASE WHEN $2::boolean AND a.attidentity = '' AND a.attgenerated = '' AND f.oid IS NOT NULL THEN
        (SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(d.refclassid::text,d.refobjid::text,d.refobjsubid)
          ORDER BY d.refclassid,d.refobjid,d.refobjsubid)::text FROM pg_catalog.pg_depend d
        WHERE d.classid='pg_catalog.pg_attrdef'::regclass AND d.objid=f.oid
          AND NOT (d.deptype='a' AND d.refclassid='pg_catalog.pg_class'::regclass AND d.refobjid=a.attrelid AND d.refobjsubid=a.attnum))
      END
    FROM pg_catalog.pg_attribute a
    LEFT JOIN pg_catalog.pg_attrdef f ON f.adrelid = a.attrelid AND f.adnum = a.attnum
    LEFT JOIN pg_catalog.pg_sequence q ON q.seqrelid = CASE WHEN a.attidentity <> '' THEN
      pg_catalog.pg_get_serial_sequence(a.attrelid::regclass::text, a.attname)::regclass END
    WHERE a.attrelid = $1::oid AND a.attnum > 0 AND NOT a.attisdropped
    ORDER BY a.attnum
  `, [oid, includeDefaults], { rows: 1601, bytes: (includeDefaults ? 4 : 0.5) * 1024 * 1024 });
  if (result.truncated || !result.rows.length || result.rows.length > 1600 ||
      result.rows.some(row => typeof row.c0 !== 'string' || typeof row.c1 !== 'string' ||
        (row.c6 !== null && typeof row.c6 !== 'string') || (row.c7 !== null && typeof row.c7 !== 'string')))
    throw Error('来源字段回包不完整或超过复制预算');
  return result.rows.map(row => ({
    name: String(row.c0), signature: String(row.c1), generated: row.c2 === 't', identity: row.c3 === 't',
    cycle: row.c4 === 't', sequenceDefault: row.c5 === 't',
    defaultExpression: typeof row.c6 === 'string' ? row.c6 : null,
    defaultDependencies: typeof row.c7 === 'string' ? row.c7 : undefined,
  }));
}

/** 新序列按实际副本极值推进，方向与步长不变，使用 numeric 避免 int64 中间运算溢出。 */
export function advancePostgresCopySequence(target: string, column: string, partitioned = false): string {
  const name = postgresIdentifier(column);
  return `WITH seq AS (SELECT pg_catalog.pg_get_serial_sequence(${postgresDdlLiteral(target)}, ${postgresDdlLiteral(column)})::regclass AS oid),
extreme AS (SELECT pg_catalog.max(${name})::numeric AS hi, pg_catalog.min(${name})::numeric AS lo FROM ${partitioned ? '' : 'ONLY '}${target}),
settings AS (
  SELECT seq.oid, pg_catalog.sign(q.seqincrement::numeric) AS dir, pg_catalog.abs(q.seqincrement::numeric) AS step,
    CASE WHEN q.seqincrement > 0 THEN extreme.hi ELSE -extreme.lo END AS edge,
    CASE WHEN q.seqincrement > 0 THEN q.seqstart::numeric ELSE -q.seqstart::numeric END AS first,
    CASE WHEN q.seqincrement > 0 THEN q.seqmax::numeric ELSE -q.seqmin::numeric END AS bound
  FROM seq JOIN pg_catalog.pg_sequence q ON q.seqrelid = seq.oid CROSS JOIN extreme
), next AS (
  SELECT *, CASE WHEN edge >= first THEN first + (pg_catalog.div(edge - first, step) + 1) * step ELSE first END AS candidate
  FROM settings
)
SELECT pg_catalog.setval(oid, (LEAST(candidate, bound) * dir)::bigint, candidate > bound) FROM next`;
}

/** SQL 只使用目录字段、受限标识符和固定运算，生成列由目标表计算。 */
export function postgresTableCopySql(input: PostgresTableCopyInput, columns: CopyColumn[], comment: string | null,
  serials: ReadonlyMap<string, PostgresOwnedSequence> = new Map(), foreignKeys: readonly CopyForeignKey[] = []) {
  const original = postgresRelationName(input.source);
  const source = postgresIdentifier(original.schema) + '.' + postgresIdentifier(original.name);
  const target = postgresIdentifier(input.schema) + '.' + postgresIdentifier(input.name);
  const lock = 'LOCK TABLE ONLY ' + source + ' IN ACCESS SHARE MODE';
  const statements = ['CREATE TABLE ' + target + ' (LIKE ' + source + (serials.size ? ' INCLUDING ALL EXCLUDING DEFAULTS)' : ' INCLUDING ALL)')];
  const sequences = new Map<string, { name: string; qualified: string }>();
  if (serials.size) {
    // 先排除默认值，随后恢复普通默认值并绑定副本序列，建表期间也不会引用来源序列。
    for (const column of columns) {
      const field = postgresIdentifier(column.name), sequence = serials.get(column.name);
      let expression = column.defaultExpression;
      if (sequence) {
        const name = postgresOwnedSequenceName(target, column.name);
        const qualified = postgresIdentifier(input.schema) + '.' + postgresIdentifier(name);
        sequences.set(column.name, { name, qualified });
        statements.push(`CREATE ${sequence.persistence === 'u' ? 'UNLOGGED ' : ''}SEQUENCE ${qualified} AS ${sequence.type} ${sequence.options}
  OWNED BY ${target}.${field}`);
        if (sequence.comment !== null) statements.push('COMMENT ON SEQUENCE ' + qualified + ' IS ' + postgresDdlLiteral(sequence.comment));
        expression = 'pg_catalog.nextval(' + postgresDdlLiteral(qualified) + '::pg_catalog.regclass)';
      }
      if (expression !== null) statements.push('ALTER TABLE ONLY ' + target + ' ALTER COLUMN ' + field + ' SET DEFAULT (' + expression + ')');
    }
  }
  if (comment !== null) statements.push('COMMENT ON TABLE ' + target + ' IS ' + postgresDdlLiteral(comment));
  if (input.mode === 'data') {
    const writable = columns.filter(column => !column.generated).map(column => postgresIdentifier(column.name));
    if (!writable.length) throw Error('来源没有可复制的基础字段');
    statements.push('SET LOCAL row_security = off',
      'INSERT INTO ' + target + ' (' + writable.join(', ') + ')' +
      (columns.some(column => column.identity) ? ' OVERRIDING SYSTEM VALUE' : '') +
      ' SELECT ' + writable.join(', ') + ' FROM ONLY ' + source);
    statements.push(...columns.filter(column => column.identity || sequences.has(column.name))
      .map(column => advancePostgresCopySequence(target, column.name)));
  }
  // 记录与唯一键就绪后再建立外键，把父表写入被阻塞的时间限制在验证及提交阶段。
  for (const key of foreignKeys) {
    const identifier = postgresIdentifier(key.name);
    statements.push('ALTER TABLE ONLY ' + target + ' ADD CONSTRAINT ' + identifier + ' ' + foreignKeyReference(key, input));
    if (key.comment !== null) statements.push('COMMENT ON CONSTRAINT ' + identifier + ' ON ' + target + ' IS ' + postgresDdlLiteral(key.comment));
  }
  return { table: target, lock, statements, sequences };
}

/** 当复制步骤重放默认值时，确认副本配置、序列身份和绑定均符合预览。 */
export async function verifyPostgresCopyDefaults(connection: PostgresConnection, oid: string, original: Awaited<ReturnType<typeof readPostgresCopySource>>,
  columns: CopyColumn[], sequences: ReturnType<typeof postgresTableCopySql>['sequences'], structureOnly: boolean) {
  if (!sequences.size) return;
  const bindings = await readPostgresOwnedSequences(connection, oid, true);
  for (const [index, source] of original.columns.entries()) {
    const planned = sequences.get(source.name);
    if (!planned) {
      const actual = columns[index];
      if (actual?.defaultExpression !== source.defaultExpression || actual?.defaultDependencies !== source.defaultDependencies)
        throw Error('副本默认值或其目录绑定与来源不同：' + source.name);
      continue;
    }
    const previous = original.serials.get(source.name)!, actual = bindings.get(source.name);
    if (!actual || actual.oid === previous.oid || actual.name !== planned.qualified ||
        actual.type !== previous.type || actual.options !== previous.options || actual.persistence !== previous.persistence || actual.comment !== previous.comment)
      throw Error('未确认副本独立序列的参数或字段绑定：' + source.name);
    if (structureOnly) {
      const allocation = await readPostgresSequenceAllocation(connection, planned.qualified);
      if (allocation.called || allocation.value !== previous.settings.start) throw Error('副本序列起始值与预览不同：' + source.name);
    }
  }
}
