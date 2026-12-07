import { z } from 'zod';
import { postgresIdentifier } from '../../shared/postgresSql';
import { postgresSequenceInteger } from '../../shared/postgresSequence';
import type { PostgresStructureResult } from '../../shared/postgresStructure';
import type { PostgresConnection } from './connection';
import { readPostgresSequenceAllocation } from './sequence';

const oid = z.string().regex(/^\d+$/);
const mode = z.enum(['a', 'd']);
const settings = z.object({
  type: z.enum(['20', '21', '23']), start: postgresSequenceInteger, increment: postgresSequenceInteger,
  minimum: postgresSequenceInteger, maximum: postgresSequenceInteger, cache: postgresSequenceInteger, cycle: z.boolean(),
}).strict();
const sequence = z.object({
  oid, schema: z.string(), name: z.string(), owner: oid, acl: z.string().nullable(),
}).strict();
const catalogue = z.object({ column: z.string(), fieldType: oid, mode, settings, sequence }).strict();
export type StructureIdentity = z.infer<typeof catalogue>;
const budget = { rows: 2001, bytes: 4 * 1024 * 1024 };

/** 只使用字段自身拥有的内部序列，独立序列和 serial 默认表达式不能被当成标识属性。 */
export async function readPostgresStructureIdentities(connection: PostgresConnection, tableOid: string,
  definitions: PostgresStructureResult['columns']): Promise<Map<string, StructureIdentity>> {
  const fields = definitions.filter(column => column.identity);
  if (!fields.length) return new Map();
  const result = await connection.query(`
    SELECT pg_catalog.jsonb_build_object('column', a.attname, 'fieldType', a.atttypid::text, 'mode', a.attidentity,
      'settings', pg_catalog.jsonb_build_object('type', q.seqtypid::text, 'start', q.seqstart::text,
        'increment', q.seqincrement::text, 'minimum', q.seqmin::text, 'maximum', q.seqmax::text,
        'cache', q.seqcache::text, 'cycle', q.seqcycle),
      'sequence', pg_catalog.jsonb_build_object('oid', s.oid::text, 'schema', n.nspname,
        'name', s.relname, 'owner', s.relowner::text, 'acl', s.relacl::text))::text
    FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_depend d
      ON d.refclassid='pg_catalog.pg_class'::regclass AND d.refobjid=a.attrelid AND d.refobjsubid=a.attnum
      AND d.classid='pg_catalog.pg_class'::regclass AND d.objsubid=0 AND d.deptype='i'
    JOIN pg_catalog.pg_class s ON s.oid=d.objid AND s.relkind='S'
    JOIN pg_catalog.pg_namespace n ON n.oid=s.relnamespace
    JOIN pg_catalog.pg_sequence q ON q.seqrelid=s.oid
    WHERE a.attrelid=$1::oid AND a.attnum>0 AND NOT a.attisdropped AND a.attidentity<>''
    ORDER BY a.attnum
  `, [tableOid], budget);
  if (result.truncated || result.rows.length > fields.length) throw Error('PostgreSQL 标识列或关联序列目录未完整返回');
  const identities = new Map<string, StructureIdentity>();
  for (const row of result.rows) {
    if (typeof row.c0 !== 'string') throw Error('PostgreSQL 标识序列目录无效');
    const item = catalogue.parse(JSON.parse(row.c0));
    if (identities.has(item.column)) throw Error('标识列关联了多个内部序列');
    identities.set(item.column, item);
  }
  for (const identity of identities.values())
    if (!fields.some(field => field.name === identity.column && field.identity === identity.mode)) throw Error('PostgreSQL 标识列与序列目录不符');
  return identities;
}

export function postgresIdentityMode(identity: StructureIdentity): string {
  return identity.mode === 'a' ? 'ALWAYS' : 'BY DEFAULT';
}

export function postgresIdentityOptions({ settings }: StructureIdentity): string {
  return `INCREMENT BY ${settings.increment} MINVALUE ${settings.minimum} MAXVALUE ${settings.maximum} START WITH ${settings.start} CACHE ${settings.cache} ${settings.cycle ? 'CYCLE' : 'NO CYCLE'}`;
}

export function postgresStructureIdentitySql(identity: StructureIdentity): string {
  return `GENERATED ${postgresIdentityMode(identity)} AS IDENTITY (${postgresIdentityOptions(identity)})`;
}

/** 补列会替已有行分配新值，必须确认原生序列在首轮分配中不会耗尽或循环。 */
export async function validatePostgresIdentityBackfill(target: PostgresConnection, table: string,
  identities: readonly StructureIdentity[]): Promise<void> {
  if (!identities.length) return;
  await target.query('SET LOCAL row_security = off', undefined, budget);
  const result = await target.query('SELECT count(*)::text FROM ONLY ' + table, undefined, budget);
  const rows = result.rows[0]?.c0;
  if (result.truncated || result.rows.length !== 1 || typeof rows !== 'string' || !/^\d+$/.test(rows))
    throw Error('未核对目标表待补编号的行数');
  for (const { column, settings } of identities) {
    const increment = BigInt(settings.increment), start = BigInt(settings.start);
    const capacity = increment > 0n ? (BigInt(settings.maximum) - start) / increment + 1n
      : (start - BigInt(settings.minimum)) / -increment + 1n;
    if (BigInt(rows) > capacity) throw Error('标识序列可分配的编号不足以补齐目标已有行：' + column);
  }
}

/** ALTER SEQUENCE 不重启编号。预览与执行各读取最新分配值，执行回读确认锁前没有竞态或隐式重置。 */
export async function preparePostgresIdentityOptions(target: PostgresConnection, source: StructureIdentity, current: StructureIdentity) {
  const sequenceName = postgresIdentifier(current.sequence.schema) + '.' + postgresIdentifier(current.sequence.name);
  const allocation = await readPostgresSequenceAllocation(target, sequenceName);
  const last = BigInt(allocation.value);
  if (last < BigInt(source.settings.minimum) || last > BigInt(source.settings.maximum))
    throw Error('目标当前编号超出来源序列范围：' + current.column);
  return {
    sql: 'ALTER SEQUENCE ' + sequenceName + ' ' + postgresIdentityOptions(source),
    async verify() {
      const next = await readPostgresSequenceAllocation(target, sequenceName);
      if (next.value !== allocation.value || next.called !== allocation.called)
        throw Error('目标标识序列的分配状态已变化，事务未提交：' + current.column);
    },
  };
}
