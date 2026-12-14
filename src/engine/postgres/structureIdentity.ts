import { z } from 'zod';
import { postgresDdlLiteral } from '../../shared/postgresCreateTable';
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
type SequenceBounds = Pick<StructureIdentity['settings'], 'start' | 'increment' | 'minimum' | 'maximum'>;
type SequenceBackfill = { column: string; settings: SequenceBounds; label?: string };
export type PostgresSequenceReplacementBound = { oid: string; bound: bigint };
const budget = () => ({ rows: 2001, bytes: 4 * 1024 * 1024 });
const sequenceName = (identity: StructureIdentity) =>
  postgresIdentifier(identity.sequence.schema) + '.' + postgresIdentifier(identity.sequence.name);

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
  `, [tableOid], budget());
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

/** 启用标识属性时沿来源的等差序列越过目标存量编号，始终使用精确整数。 */
export function postgresIdentityStartAfter(settings: SequenceBounds, extreme: string | null): string {
  const start = BigInt(settings.start), increment = BigInt(settings.increment);
  const distance = extreme === null ? -1n : increment > 0n ? BigInt(extreme) - start : start - BigInt(extreme);
  const next = distance < 0n ? start : start + (distance / (increment > 0n ? increment : -increment) + 1n) * increment;
  if (next < BigInt(settings.minimum) || next > BigInt(settings.maximum))
    throw Error('来源序列范围内没有可避开目标已有编号的起点');
  return String(next);
}

/** 普通列必须没有原属序列，读出准确的全表边界后才能安全初始化新序列。 */
export async function preparePostgresIdentityAttachment(target: PostgresConnection, table: string, tableOid: string,
  position: number, source: StructureIdentity, previous?: PostgresSequenceReplacementBound, partitioned = false): Promise<string> {
  return preparePostgresSequenceAttachment(target, table, tableOid, position, source, true, previous, partitioned);
}

/** 已有列加默认值时保留 NULL 和编号，新序列从越过现有编号的位置起步。 */
export async function preparePostgresSequenceAttachment(target: PostgresConnection, table: string, tableOid: string,
  position: number, source: SequenceBackfill, requireNotNull: boolean, previous?: PostgresSequenceReplacementBound, partitioned = false): Promise<string> {
  const owned = await target.query(`
    SELECT EXISTS (SELECT FROM pg_catalog.pg_depend d JOIN pg_catalog.pg_class c ON c.oid=d.objid AND c.relkind='S'
      WHERE d.refclassid='pg_catalog.pg_class'::regclass AND d.refobjid=$1::oid AND d.refobjsubid=$2::int
        AND d.classid='pg_catalog.pg_class'::regclass AND d.objsubid=0 AND d.deptype IN ('a','i')
        AND ($3::oid IS NULL OR d.objid<>$3::oid))
  `, [tableOid, position, previous?.oid ?? null], budget());
  if (owned.truncated || owned.rows.length !== 1 || owned.rows[0]?.c0 !== 'f')
    throw Error('目标普通列仍有关联序列或其目录未能核对：' + source.column);
  await target.query('SET LOCAL row_security = off', undefined, budget());
  const field = postgresIdentifier(source.column);
  const extremum = BigInt(source.settings.increment) > 0n ? 'max' : 'min';
  // 分区父表没有物理记录，所有叶分区共用新序列，需要检查整棵树的编号及 NULL。
  const relation = (partitioned ? '' : 'ONLY ') + table;
  const result = await target.query(`SELECT pg_catalog.${extremum}(${field})::text,
    ${requireNotNull ? `EXISTS (SELECT 1 FROM ${relation} WHERE ${field} IS NULL)` : 'false'} FROM ${relation}`, undefined, budget());
  const row = result.rows[0];
  if (result.truncated || result.rows.length !== 1 || (row.c0 !== null && !postgresSequenceInteger.safeParse(row.c0).success) ||
      (row.c1 !== 't' && row.c1 !== 'f')) throw Error('目标已有编号的范围未完整返回');
  if (requireNotNull && row.c1 === 't') throw Error('目标标识字段仍有 NULL，需先补齐：' + source.column);
  let boundary = row.c0 as string | null;
  if (previous && (boundary === null || (extremum === 'max' ? previous.bound > BigInt(boundary) : previous.bound < BigInt(boundary))))
    boundary = String(previous.bound);
  return postgresIdentityStartAfter(source.settings, boundary);
}

/** 回读新序列初次分配值，确认建列和显式起点在同一事务内生效。 */
export async function verifyPostgresIdentityAttachment(target: PostgresConnection, identity: StructureIdentity, next: string) {
  const allocation = await readPostgresSequenceAllocation(target, sequenceName(identity));
  if (allocation.called || allocation.value !== next)
    throw Error('目标新标识序列的首次分配值与预览不同：' + identity.column);
}

/** DROP IDENTITY 会连同原属序列移除。禁止影响仍引用该序列的其它目录对象。 */
export async function validatePostgresIdentityDetachment(target: PostgresConnection, identity: StructureIdentity): Promise<void> {
  const result = await target.query(`
    SELECT EXISTS (SELECT FROM pg_catalog.pg_depend WHERE refclassid='pg_catalog.pg_class'::regclass AND refobjid=$1::oid)
  `, [identity.sequence.oid], budget());
  if (result.truncated || result.rows.length !== 1 || result.rows[0]?.c0 !== 'f')
    throw Error('原标识序列仍被其它对象引用或依赖未能核对：' + identity.column);
}

/** 补列会替已有行分配新值，必须确认原生序列在首轮分配中不会耗尽或循环。 */
export async function validatePostgresSequenceBackfill(target: PostgresConnection, table: string,
  sequences: readonly SequenceBackfill[], partitioned = false): Promise<void> {
  if (!sequences.length) return;
  await target.query('SET LOCAL row_security = off', undefined, budget());
  const result = await target.query('SELECT count(*)::text FROM ' + (partitioned ? '' : 'ONLY ') + table, undefined, budget());
  const rows = result.rows[0]?.c0;
  if (result.truncated || result.rows.length !== 1 || typeof rows !== 'string' || !/^\d+$/.test(rows))
    throw Error('未核对目标表待补编号的行数');
  for (const { column, settings, label = '标识序列' } of sequences)
    if (BigInt(rows) > sequenceBackfillCapacity(settings)) throw Error(label + '可分配的编号不足以补齐目标已有行：' + column);
}

function sequenceBackfillCapacity(settings: SequenceBounds): bigint {
  const increment = BigInt(settings.increment), start = BigInt(settings.start);
  return increment > 0n ? (BigInt(settings.maximum) - start) / increment + 1n
    : (start - BigInt(settings.minimum)) / -increment + 1n;
}

/** 另存的 SQL 也在分区树写锁内复核编号边界，防止旧脚本重用编号或循环补号。 */
export function postgresPartitionIdentityGuardSql(table: string, attached: readonly { column: string; first: string; increment: string }[],
  backfilled: readonly SequenceBackfill[]) {
  if (!attached.length && !backfilled.length) return;
  const outside = attached.map(({ column, first, increment }) => {
    const field = postgresIdentifier(column);
    return `${field} IS NULL OR ${field} ${BigInt(increment) > 0n ? '>=' : '<='} ${BigInt(first)}`;
  }).join(' OR ');
  const capacities = backfilled.map(({ settings }) => sequenceBackfillCapacity(settings));
  const capacity = capacities.reduce<bigint | undefined>((minimum, value) =>
    minimum === undefined || minimum > value ? value : minimum, undefined);
  return 'DO ' + postgresDdlLiteral(`BEGIN
  LOCK TABLE ${table} IN ACCESS EXCLUSIVE MODE;
  PERFORM pg_catalog.set_config('row_security', 'off', true);
  ${outside ? `IF EXISTS (SELECT FROM ${table} WHERE ${outside}) THEN
    RAISE EXCEPTION '目标分区存量编号已变化，请重新比较';
  END IF;` : ''}
  ${capacity !== undefined ? `IF (SELECT pg_catalog.count(*) FROM ${table}) > ${capacity} THEN
    RAISE EXCEPTION '标识序列可分配的编号不足以补齐目标分区已有行';
  END IF;` : ''}
END`);
}

/** ALTER SEQUENCE 不重启编号。预览与执行各读取最新分配值，执行回读确认锁前没有竞态或隐式重置。 */
export async function preparePostgresIdentityOptions(target: PostgresConnection, source: StructureIdentity, current: StructureIdentity) {
  const qualified = sequenceName(current);
  const allocation = await readPostgresSequenceAllocation(target, qualified);
  const last = BigInt(allocation.value);
  if (last < BigInt(source.settings.minimum) || last > BigInt(source.settings.maximum))
    throw Error('目标当前编号超出来源序列范围：' + current.column);
  return {
    sql: 'ALTER SEQUENCE ' + qualified + ' ' + postgresIdentityOptions(source),
    async verify() {
      const next = await readPostgresSequenceAllocation(target, qualified);
      if (next.value !== allocation.value || next.called !== allocation.called)
        throw Error('目标标识序列的分配状态已变化，事务未提交：' + current.column);
    },
  };
}
