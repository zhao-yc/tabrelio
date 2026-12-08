import { createHash } from 'node:crypto';
import { postgresDdlLiteral } from '../../shared/postgresCreateTable';
import { postgresIdentifier as quote, postgresRelationName } from '../../shared/postgresSql';
import type { PostgresStructureResult } from '../../shared/postgresStructure';
import type { PostgresConnection } from './connection';
import { preflightPostgresNewRelation } from './createTable';
import { readPostgresSequenceAllocation } from './sequence';
import { preparePostgresSequenceAttachment } from './structureIdentity';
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

/** 每个目标字段创建独立序列。已有字段保留原值，按目标数据计算下一次分配。 */
export async function preparePostgresStructureSerial(target: PostgresConnection, table: string, oid: string,
  column: string, serial: PostgresOwnedSequence, destination?: Column) {
  const { schema } = postgresRelationName(table);
  const relationName = 'tabrelio_' + createHash('sha256').update(table + '\0' + column).digest('hex').slice(0, 24);
  const name = quote(schema) + '.' + quote(relationName);
  const namespace = await preflightPostgresNewRelation(target, { database: target.database, schema }, relationName, [], '序列');
  const owner = await target.query(`
    SELECT c.relowner::text, pg_catalog.pg_get_userbyid(c.relowner), pg_catalog.pg_get_userbyid(c.relowner)=current_user,
      caller.rolsuper OR (pg_catalog.has_schema_privilege(c.relowner,c.relnamespace,'CREATE') AND
        pg_catalog.pg_has_role(c.relowner, CASE WHEN pg_catalog.current_setting('server_version_num')::int>=160000 THEN 'SET' ELSE 'MEMBER' END))
    FROM pg_catalog.pg_class c CROSS JOIN pg_catalog.pg_roles caller
    WHERE c.oid=$1::oid AND c.relnamespace=$2::oid AND c.relkind='r' AND caller.rolname=current_user
  `, [oid, namespace], { rows: 2, bytes: 8192 });
  const row = owner.rows[0];
  if (owner.truncated || owner.rows.length !== 1 || typeof row.c0 !== 'string' || typeof row.c1 !== 'string' ||
      (row.c2 !== 't' && row.c3 !== 't')) throw Error('无法将新序列绑定到目标表所有者：' + column);
  const next = destination
    ? await preparePostgresSequenceAttachment(target, table, oid, destination.position, { column, settings: serial.settings }, false)
    : undefined;
  const before = [`CREATE ${serial.persistence === 'u' ? 'UNLOGGED ' : ''}SEQUENCE ${name} AS ${serial.type} ${serial.options}`];
  if (next !== undefined && next !== serial.settings.start) before.push(`ALTER SEQUENCE ${name} RESTART WITH ${next}`);
  const after = [];
  if (row.c2 !== 't') after.push(`ALTER SEQUENCE ${name} OWNER TO ${quote(row.c1)}`);
  after.push(`ALTER SEQUENCE ${name} OWNED BY ${table}.${quote(column)}`);
  return {
    name, before, after, stamp: [namespace, row.c0, next],
    expression: 'pg_catalog.nextval(' + postgresDdlLiteral(name) + '::pg_catalog.regclass)',
    async verify(actual: PostgresOwnedSequence | undefined) {
      if (actual?.name !== name || JSON.stringify(postgresStructureSerialShape(actual)) !== JSON.stringify(postgresStructureSerialShape(serial)))
        throw Error('目标字段所属序列或默认值与预览不同：' + column);
      if (next === undefined) return;
      const allocation = await readPostgresSequenceAllocation(target, name);
      if (allocation.called || allocation.value !== next) throw Error('目标新序列的首次分配值与预览不同：' + column);
    },
  };
}
