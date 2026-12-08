import { postgresDdlLiteral } from '../../shared/postgresCreateTable';
import { postgresIdentifier } from '../../shared/postgresSql';
import type { PostgresConnection } from './connection';
import { readPostgresStructureFacts } from './relationStructure';
import type { PostgresTableBackupSql } from './sqlExport';

const budget = () => ({ rows: 2048, bytes: 2 * 1024 * 1024 });
const integer = /^-?\d{1,19}$/;
const qualify = (schema: string, name: string) => postgresIdentifier(schema) + '.' + postgresIdentifier(name);
const eligibleTable = `c.relkind = 'r' AND c.relpersistence = 'p'
  AND NOT c.relispartition AND NOT c.relrowsecurity AND NOT c.relhasrules
  AND NOT EXISTS (SELECT FROM pg_catalog.pg_inherits i WHERE i.inhrelid = c.oid OR i.inhparent = c.oid)
  AND pg_catalog.has_table_privilege(c.oid, 'SELECT')`;

/** 目录只列出可备份的普通表，包括没有主键的表。执行仍在真实锁和事务下复核。 */
export async function readPostgresBackupCatalogue(connection: PostgresConnection): Promise<string[]> {
  const result = await connection.query(`
    SELECT n.nspname, c.relname FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
      AND pg_catalog.has_schema_privilege(n.oid, 'USAGE') AND ${eligibleTable}
    ORDER BY n.nspname, c.relname LIMIT 10001
  `, undefined, { rows: 10001, bytes: 4 * 1024 * 1024 });
  if (result.truncated || result.rows.length > 10000) throw Error('PostgreSQL 备份目录超出显示预算');
  return result.rows.map(row => qualify(String(row.c0), String(row.c1)));
}

export type PostgresOwnedSequence = { name: string; relationName: string; identity: boolean; type: string; options: string;
  oid: string; cycle: boolean; defaultExpression: string; persistence: string; owner: string; acl: string | null; canManage: boolean; comment: string | null;
  settings: { start: string; increment: string; maximum: string; minimum: string } };

/** 读取表自身序列的声明。单列同步只接受本字段独占的直接 nextval 默认值。 */
export async function readPostgresOwnedSequences(connection: PostgresConnection, oid: string, serialOnly = false) {
  const result = await connection.query(`
    SELECT a.attname, n.nspname, c.relname, pg_catalog.format_type(s.seqtypid, NULL),
      s.seqstart::text, s.seqincrement::text, s.seqmax::text, s.seqmin::text, s.seqcache::text, s.seqcycle, d.deptype,
      c.oid::text, pg_catalog.format('nextval(%L::regclass)', c.oid::regclass::text), c.relpersistence,
      c.relowner::text, c.relacl::text, pg_catalog.pg_has_role(c.relowner, 'USAGE'), pg_catalog.obj_description(c.oid, 'pg_class')
    FROM pg_catalog.pg_depend d
    JOIN pg_catalog.pg_attribute a ON a.attrelid = d.refobjid AND a.attnum = d.refobjsubid
    JOIN pg_catalog.pg_sequence s ON s.seqrelid = d.objid
    JOIN pg_catalog.pg_class c ON c.oid = s.seqrelid
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE d.refobjid = $1::oid AND d.classid = 'pg_catalog.pg_class'::regclass
      AND d.refclassid = 'pg_catalog.pg_class'::regclass AND d.deptype IN ('a', 'i')
      ${serialOnly ? `AND d.deptype='a' AND a.attidentity='' AND a.attgenerated='' AND NOT a.attisdropped
        AND s.seqtypid=a.atttypid AND c.relpersistence IN ('p','u')
        AND NOT EXISTS (SELECT FROM pg_catalog.pg_depend other JOIN pg_catalog.pg_sequence seq ON seq.seqrelid=other.objid
          WHERE other.classid=d.classid AND other.refclassid=d.refclassid AND other.refobjid=d.refobjid
            AND other.refobjsubid=d.refobjsubid AND other.deptype IN ('a','i') AND other.objid<>d.objid)
        AND NOT EXISTS (SELECT FROM pg_catalog.pg_depend ext WHERE ext.classid=d.classid
          AND ext.objid=c.oid AND ext.deptype IN ('e','x'))
        AND EXISTS (SELECT FROM pg_catalog.pg_attrdef ad JOIN pg_catalog.pg_depend ref
          ON ref.classid='pg_catalog.pg_attrdef'::regclass AND ref.objid=ad.oid AND ref.objsubid=0
            AND ref.refclassid=d.classid AND ref.refobjid=c.oid AND ref.refobjsubid=0
          WHERE ad.adrelid=a.attrelid AND ad.adnum=a.attnum
            AND pg_catalog.pg_get_expr(ad.adbin,ad.adrelid)=pg_catalog.format('nextval(%L::regclass)', c.oid::regclass::text)
            AND NOT EXISTS (SELECT FROM pg_catalog.pg_depend other WHERE other.refclassid=d.classid AND other.refobjid=c.oid
              AND NOT (other.classid=ref.classid AND other.objid=ad.oid AND other.objsubid=0)))` : ''}
    ORDER BY a.attnum, s.seqrelid
  `, [oid], budget());
  if (result.truncated) throw Error('PostgreSQL 备份序列目录超出预算');
  const sequences = new Map<string, PostgresOwnedSequence>();
  for (const row of result.rows) {
    const { c0: column, c1: schema, c2: sequence, c3: type, c4: start, c5: increment, c6: max, c7: min, c8: cache,
      c9: cycle, c10: dependency, c11: sequenceOid, c12: defaultExpression, c13: persistence,
      c14: owner, c15: acl, c16: canManage, c17: comment } = row;
    if (typeof column !== 'string' || typeof schema !== 'string' || typeof sequence !== 'string' ||
      typeof type !== 'string' || !['smallint', 'integer', 'bigint'].includes(type) || !['t', 'f'].includes(String(cycle)) ||
      ![start, increment, max, min, cache].every(value => typeof value === 'string' && integer.test(value)) ||
      typeof sequenceOid !== 'string' || !/^\d+$/.test(sequenceOid) || typeof defaultExpression !== 'string' ||
      typeof persistence !== 'string' || typeof owner !== 'string' || (acl !== null && typeof acl !== 'string') ||
      (canManage !== 't' && canManage !== 'f') || (comment !== null && typeof comment !== 'string') || sequences.has(column))
      throw Error('PostgreSQL 备份无法完整辨认字段所属序列');
    const name = qualify(schema, sequence);
    const options = `START WITH ${start} INCREMENT BY ${increment} MINVALUE ${min} MAXVALUE ${max} CACHE ${cache} ${cycle === 't' ? 'CYCLE' : 'NO CYCLE'}`;
    sequences.set(column, { name, relationName: sequence, identity: dependency === 'i', type, options, oid: sequenceOid,
      cycle: cycle === 't', defaultExpression, persistence, owner, acl, canManage: canManage === 't', comment,
      settings: { start: String(start), increment: String(increment), maximum: String(max), minimum: String(min) } });
  }
  return sequences;
}

/** SQL 备份保留当前值。其它默认值依赖目标库现有对象，不由备份改写。 */
async function ownedSequences(connection: PostgresConnection, oid: string) {
  const definitions = await readPostgresOwnedSequences(connection, oid);
  const sequences = new Map<string, { name: string; identity: boolean; type: string; options: string; state: string }>();
  for (const [column, spec] of definitions) {
    const state = await connection.query('SELECT last_value::text, is_called FROM ' + spec.name, undefined, budget());
    const current = state.rows[0];
    if (state.truncated || state.rows.length !== 1 || typeof current?.c0 !== 'string' || !integer.test(current.c0) ||
      (current.c1 !== 't' && current.c1 !== 'f')) throw Error('PostgreSQL 序列当前值未完整返回');
    sequences.set(column, { ...spec,
      state: `SELECT pg_catalog.setval(${postgresDdlLiteral(spec.name)}::pg_catalog.regclass, ${current.c0}, ${current.c1 === 't' ? 'true' : 'false'})` });
  }
  return sequences;
}

/** 在持有原表读取锁的同一事务生成结构。数据导完再建约束、索引和用户触发器。 */
export async function readPostgresTableBackup(connection: PostgresConnection, table: string, expectedOid: string): Promise<PostgresTableBackupSql> {
  const guard = await connection.query(`
    SELECT am.amname
    FROM pg_catalog.pg_class c JOIN pg_catalog.pg_am am ON am.oid = c.relam
    WHERE c.oid = $1::oid AND ${eligibleTable}
  `, [expectedOid], budget());
  const method = guard.rows[0]?.c0;
  if (guard.truncated || guard.rows.length !== 1 || typeof method !== 'string')
    throw Error('整表 SQL 备份需要可读取的普通持久表，分区、继承表、行级安全和重写规则暂不支持');
  // 让服务器反编译时补齐用户 schema；回放采用同一搜索路径，避免在目标上解析成同名对象。
  await connection.query('SET LOCAL search_path = pg_catalog', undefined, budget());
  const { output, oid } = await readPostgresStructureFacts(connection, table);
  if (oid !== expectedOid || output.kind !== 'r' || output.rowSecurity || output.forceRowSecurity)
    throw Error('PostgreSQL 备份的原表结构已变化');
  if (output.indexes.some(index => !index.valid || !index.ready) || output.constraints.some(constraint => constraint.inherited))
    throw Error('PostgreSQL 备份遇到未完成的索引或继承约束');
  if (output.constraints.some(constraint => constraint.kind === 'n' && !constraint.validated))
    throw Error('PostgreSQL 备份暂不支持未验证的非空约束');

  const name = qualify(output.schema, output.name);
  const sequences = await ownedSequences(connection, oid);
  const sequenceDdl: string[] = [], defaults: string[] = [], afterData: string[] = [], foreignKeys: string[] = [], finalize: string[] = [];
  for (const sequence of sequences.values()) {
    if (!sequence.identity) sequenceDdl.push(`CREATE SEQUENCE ${sequence.name} AS ${sequence.type} ${sequence.options}`);
  }
  const definitions = output.columns.map(column => {
    const identifier = postgresIdentifier(column.name), sequence = sequences.get(column.name);
    let declaration = identifier + ' ' + column.type;
    if (column.collation && column.collation !== 'pg_catalog."default"') declaration += ' COLLATE ' + column.collation;
    if (column.identity) {
      if (!sequence?.identity || sequence.type !== column.type) throw Error('PostgreSQL 标识列的序列类型未完整核对');
      declaration += ` GENERATED ${column.identity === 'a' ? 'ALWAYS' : 'BY DEFAULT'} AS IDENTITY (SEQUENCE NAME ${sequence.name} ${sequence.options})`;
    } else if (column.generation) {
      if (!column.generationExpression) throw Error('PostgreSQL 生成列表达式未完整读取');
      declaration += ` GENERATED ALWAYS AS (${column.generationExpression}) ${column.generation === 's' ? 'STORED' : 'VIRTUAL'}`;
    } else if (column.defaultExpression !== null) {
      // 多表的默认值可能引用另一所选表的标识序列，所有建表完成后再装配默认值。
      defaults.push(`ALTER TABLE ONLY ${name} ALTER COLUMN ${identifier} SET DEFAULT ${column.defaultExpression}`);
    }
    if (!column.nullable) declaration += ' NOT NULL';
    if (sequence && !sequence.identity) afterData.push(`ALTER SEQUENCE ${sequence.name} OWNED BY ${name}.${identifier}`);
    if (column.comment !== null) afterData.push(`COMMENT ON COLUMN ${name}.${identifier} IS ${postgresDdlLiteral(column.comment)}`);
    return declaration;
  });
  const createTable = `CREATE TABLE ${name} (\n  ${definitions.join(',\n  ')}\n) USING ${postgresIdentifier(method)}`;
  if (output.comment !== null) afterData.push(`COMMENT ON TABLE ${name} IS ${postgresDdlLiteral(output.comment)}`);
  const constraints = output.constraints.filter(item => item.kind !== 'n');
  for (const item of constraints.filter(item => item.kind !== 'f')) {
    afterData.push(`ALTER TABLE ONLY ${name} ADD CONSTRAINT ${postgresIdentifier(item.name)} ${item.definition}`);
  }
  for (const index of output.indexes) {
    if (!index.constraint) afterData.push(index.definition);
  }
  // 自引用外键可以依赖本表单独创建的唯一索引，必须在索引之后恢复。
  for (const item of constraints.filter(item => item.kind === 'f')) {
    foreignKeys.push(`ALTER TABLE ONLY ${name} ADD CONSTRAINT ${postgresIdentifier(item.name)} ${item.definition}`);
  }
  const triggers = await connection.query(`
    SELECT tgname, pg_catalog.pg_get_triggerdef(oid, false), tgenabled
    FROM pg_catalog.pg_trigger WHERE tgrelid = $1::oid AND NOT tgisinternal ORDER BY tgname
  `, [oid], budget());
  if (triggers.truncated) throw Error('PostgreSQL 用户触发器目录超出备份预算');
  const states = new Map([['O', ''], ['D', 'DISABLE'], ['A', 'ENABLE ALWAYS'], ['R', 'ENABLE REPLICA']]);
  for (const row of triggers.rows) {
    if (typeof row.c0 !== 'string' || typeof row.c1 !== 'string' || !states.has(String(row.c2)))
      throw Error('PostgreSQL 用户触发器定义未完整返回');
    finalize.push(row.c1);
    const state = states.get(String(row.c2));
    if (state) finalize.push(`ALTER TABLE ONLY ${name} ${state} TRIGGER ${postgresIdentifier(row.c0)}`);
  }
  for (const sequence of sequences.values()) finalize.push(sequence.state);
  return { sequences: sequenceDdl, table: createTable, defaults, afterData, foreignKeys, finalize };
}
