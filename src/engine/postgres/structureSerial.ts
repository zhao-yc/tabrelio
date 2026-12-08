import { createHash } from 'node:crypto';
import { postgresDdlLiteral } from '../../shared/postgresCreateTable';
import { postgresIdentifier as quote, postgresRelationName } from '../../shared/postgresSql';
import type { PostgresStructureResult } from '../../shared/postgresStructure';
import type { PostgresConnection } from './connection';
import { preflightPostgresNewRelation } from './createTable';
import { readPostgresSequence, readPostgresSequenceAllocation } from './sequence';
import { preparePostgresSequenceAttachment } from './structureIdentity';
import type { preparePostgresSequenceTransition } from './structureSequenceTransition';
import { readPostgresOwnedSequences, type PostgresOwnedSequence } from './tableBackup';

type Column = PostgresStructureResult['columns'][number];

/** 只读取本列独占且默认值直接调用 nextval 的原生序列。 */
export async function readPostgresStructureSerials(connection: PostgresConnection, oid: string, columns: readonly Column[]) {
  if (!columns.some(column => column.defaultExpression?.startsWith('nextval('))) return new Map<string, PostgresOwnedSequence>();
  return readPostgresOwnedSequences(connection, oid, true);
}

export function postgresStructureSerialShape(serial: PostgresOwnedSequence) {
  return [serial.type, serial.options, serial.persistence];
}

/** 按 PostgreSQL 的分配规则计算未预取会话的下一编号，不调用 nextval。 */
function nextSerialValue(serial: PostgresOwnedSequence, last: bigint, called: boolean) {
  if (!called) return last;
  const step = BigInt(serial.settings.increment);
  const candidate = last + step;
  if (candidate >= BigInt(serial.settings.minimum) && candidate <= BigInt(serial.settings.maximum)) return candidate;
  if (serial.cycle) return BigInt(step > 0n ? serial.settings.minimum : serial.settings.maximum);
}

/** 原位更新已有序列。保留其身份、权限及实际分配值，并核对因变更产生的下一编号。 */
export async function preparePostgresSerialOptions(target: PostgresConnection, table: string, column: string,
  source: PostgresOwnedSequence, current: PostgresOwnedSequence) {
  if (!current.canManage) throw Error('当前角色没有目标自增序列的管理权限：' + column);
  const allocation = await readPostgresSequenceAllocation(target, current.name);
  const last = BigInt(allocation.value);
  if (last < BigInt(source.settings.minimum) || last > BigInt(source.settings.maximum))
    throw Error('目标当前编号超出来源序列范围：' + column);
  const candidate = nextSerialValue(source, last, allocation.called);
  if (candidate !== nextSerialValue(current, last, allocation.called)) {
    if (candidate === undefined) throw Error('变更后目标自增序列没有可分配的下一编号：' + column);
    await target.query('SET LOCAL row_security = off', undefined, { rows: 2, bytes: 8192 });
    const duplicate = await target.query(`SELECT EXISTS (SELECT FROM ONLY ${table} WHERE ${quote(column)}=$1::${source.type})`,
      [String(candidate)], { rows: 2, bytes: 8192 });
    if (duplicate.truncated || duplicate.rows.length !== 1 || (duplicate.rows[0]?.c0 !== 't' && duplicate.rows[0]?.c0 !== 'f'))
      throw Error('未能核对目标自增序列的下一编号：' + column);
    if (duplicate.rows[0].c0 === 't') throw Error('变更后的下一自增编号已被目标记录使用：' + column);
  }
  const sql: string[] = [];
  if (source.options !== current.options) sql.push(`ALTER SEQUENCE ${current.name} ${source.options}`);
  if (source.persistence !== current.persistence)
    sql.push(`ALTER SEQUENCE ${current.name} SET ${source.persistence === 'u' ? 'UNLOGGED' : 'LOGGED'}`);
  return {
    sql,
    async verify(actual: PostgresOwnedSequence | undefined) {
      if (!actual || actual.oid !== current.oid || actual.name !== current.name || actual.owner !== current.owner ||
          actual.acl !== current.acl || actual.defaultExpression !== current.defaultExpression ||
          JSON.stringify(postgresStructureSerialShape(actual)) !== JSON.stringify(postgresStructureSerialShape(source)))
        throw Error('目标自增序列定义、所属字段或权限与预览不同：' + column);
      const value = await readPostgresSequenceAllocation(target, current.name);
      if (value.value !== allocation.value || value.called !== allocation.called)
        throw Error('目标自增序列分配状态已变化，事务未提交：' + column);
    },
  };
}

/** 每个目标字段创建独立序列。已有字段保留原值，按目标数据计算下一次分配。 */
export async function preparePostgresStructureSerial(target: PostgresConnection, table: string, oid: string,
  column: string, serial: PostgresOwnedSequence, destination?: Column,
  replacement?: Awaited<ReturnType<typeof preparePostgresSequenceTransition>>) {
  const { schema } = postgresRelationName(table);
  const relationName = replacement?.original.info.name ??
    'tabrelio_' + createHash('sha256').update(table + '\0' + column).digest('hex').slice(0, 24);
  const name = quote(schema) + '.' + quote(relationName);
  const namespace = replacement?.original.schemaOid ??
    await preflightPostgresNewRelation(target, { database: target.database, schema }, relationName, [], '序列');
  const owner = await target.query(`
    SELECT c.relowner::text, pg_catalog.pg_get_userbyid(c.relowner), pg_catalog.pg_get_userbyid(c.relowner)=current_user,
      caller.rolsuper OR (pg_catalog.has_schema_privilege(c.relowner,c.relnamespace,'CREATE') AND
        pg_catalog.pg_has_role(c.relowner, CASE WHEN pg_catalog.current_setting('server_version_num')::int>=160000 THEN 'SET' ELSE 'MEMBER' END)),
      pg_catalog.has_schema_privilege(c.relnamespace,'CREATE')
    FROM pg_catalog.pg_class c CROSS JOIN pg_catalog.pg_roles caller
    WHERE c.oid=$1::oid AND c.relnamespace=$2::oid AND c.relkind='r' AND caller.rolname=current_user
  `, [oid, namespace], { rows: 2, bytes: 8192 });
  const row = owner.rows[0];
  if (owner.truncated || owner.rows.length !== 1 || typeof row.c0 !== 'string' || typeof row.c1 !== 'string' ||
      (row.c2 !== 't' && row.c3 !== 't') || row.c4 !== 't') throw Error('无法在目标 schema 创建并绑定新序列：' + column);
  const next = destination
    ? await preparePostgresSequenceAttachment(target, table, oid, destination.position, { column, settings: serial.settings }, false, replacement)
    : undefined;
  const before = [`CREATE ${serial.persistence === 'u' ? 'UNLOGGED ' : ''}SEQUENCE ${name} AS ${serial.type} ${serial.options}`];
  if (next !== undefined && next !== serial.settings.start) before.push(`ALTER SEQUENCE ${name} RESTART WITH ${next}`);
  const after = [];
  if (row.c2 !== 't') after.push(`ALTER SEQUENCE ${name} OWNER TO ${quote(row.c1)}`);
  after.push(`ALTER SEQUENCE ${name} OWNED BY ${table}.${quote(column)}`);
  const oldComment = replacement?.original.info.comment;
  if (typeof oldComment === 'string') after.push(`COMMENT ON SEQUENCE ${name} IS ${postgresDdlLiteral(oldComment)}`);
  return {
    name, before, after, stamp: [namespace, row.c0, next],
    expression: 'pg_catalog.nextval(' + postgresDdlLiteral(name) + '::pg_catalog.regclass)',
    async verify(actual: PostgresOwnedSequence | undefined) {
      if (actual?.name !== name || JSON.stringify(postgresStructureSerialShape(actual)) !== JSON.stringify(postgresStructureSerialShape(serial)))
        throw Error('目标字段所属序列或默认值与预览不同：' + column);
      if (replacement) {
        const created = await readPostgresSequence(target, name, actual.oid);
        if (created.oid === replacement.oid || created.ownerOid !== replacement.original.ownerOid ||
            actual.acl !== null || created.info.comment !== oldComment)
          throw Error('新自增序列的所有者、权限或备注与原序列不同：' + column);
      }
      if (next === undefined) return;
      const allocation = await readPostgresSequenceAllocation(target, name);
      if (allocation.called || allocation.value !== next) throw Error('目标新序列的首次分配值与预览不同：' + column);
    },
  };
}

/** 移除自增默认值时解除所属关系，保留原序列及其现有身份和授权。 */
export async function verifyPostgresDetachedSerial(target: PostgresConnection, serial: PostgresOwnedSequence) {
  const result = await target.query(`
    SELECT c.relowner::text,c.relacl::text,NOT EXISTS (
      SELECT FROM pg_catalog.pg_depend d WHERE d.classid='pg_catalog.pg_class'::regclass AND d.objid=c.oid AND d.objsubid=0
        AND d.refclassid='pg_catalog.pg_class'::regclass AND d.deptype IN ('a','i') AND d.refobjsubid>0
    ) FROM pg_catalog.pg_class c WHERE c.oid=$1::oid AND c.oid=pg_catalog.to_regclass($2) AND c.relkind='S'
  `, [serial.oid, serial.name], { rows: 2, bytes: 8192 });
  const row = result.rows[0];
  if (result.truncated || result.rows.length !== 1 || row.c0 !== serial.owner || row.c1 !== serial.acl || row.c2 !== 't')
    throw Error('原自增序列仍有关联字段或身份已变化：' + serial.name);
}
