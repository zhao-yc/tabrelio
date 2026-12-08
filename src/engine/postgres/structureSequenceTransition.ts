import { postgresDdlLiteral } from '../../shared/postgresCreateTable';
import type { PostgresConnection } from './connection';
import { readPostgresSequence, readPostgresSequenceAllocation } from './sequence';

/** 核对正在转换的目标序列。加锁后用同一段 SQL 拦截编号变化，包括执行另存脚本的场景。 */
export async function preparePostgresSequenceTransition(target: PostgresConnection, name: string, oid: string,
  tableOid: string, position: number, identity: boolean, increment: string) {
  const original = await readPostgresSequence(target, name, oid);
  if (!original.info.canManage || original.associationKey !== tableOid + ':' + position || original.info.ownedBy?.identity !== identity)
    throw Error('目标序列的权限或字段归属已变化');
  const allocation = await readPostgresSequenceAllocation(target, name);
  const rising = BigInt(increment) > 0n, previouslyRising = BigInt(original.info.increment) > 0n;
  const value = BigInt(allocation.value);
  // 方向改变时越过序列旧范围，避免接手时重新分配已预取的值。
  const bound = !allocation.called ? value + (rising ? -1n : 1n)
    : rising === previouslyRising ? value : BigInt(rising ? original.info.maximum : original.info.minimum);
  const identityGuard = identity ? ` OR NOT EXISTS (
    SELECT FROM pg_catalog.pg_class c WHERE c.oid=${oid}::oid AND c.relacl IS NULL
      AND NOT EXISTS (SELECT FROM pg_catalog.pg_depend d WHERE d.refclassid='pg_catalog.pg_class'::regclass AND d.refobjid=c.oid)
      AND NOT EXISTS (SELECT FROM pg_catalog.pg_seclabel s WHERE s.classoid='pg_catalog.pg_class'::regclass AND s.objoid=c.oid)
  )` : '';
  const guard = 'DO ' + postgresDdlLiteral(`BEGIN
  IF pg_catalog.to_regclass(${postgresDdlLiteral(name)})::oid IS DISTINCT FROM ${oid}::oid OR
     NOT EXISTS (SELECT FROM ${name} WHERE last_value=${value} AND is_called=${allocation.called ? 'true' : 'false'})${identityGuard} THEN
    RAISE EXCEPTION '目标原序列的编号、身份或依赖已变化，请重新比较';
  END IF;
END`);
  return { oid, bound, name, guard, original };
}

/** 删除标识序列前核对不可随同原地带入的新对象元数据。 */
export async function validatePostgresSequenceReplacement(target: PostgresConnection, oid: string) {
  const result = await target.query(`
    SELECT c.relacl IS NULL AND NOT EXISTS (
      SELECT FROM pg_catalog.pg_seclabel s WHERE s.classoid='pg_catalog.pg_class'::regclass AND s.objoid=c.oid
    ) AND NOT EXISTS (
      SELECT FROM pg_catalog.pg_depend d WHERE d.classid='pg_catalog.pg_class'::regclass AND d.objid=c.oid AND d.deptype IN ('e','x')
    )
    FROM pg_catalog.pg_class c WHERE c.oid=$1::oid AND c.relkind='S'
  `, [oid], { rows: 2, bytes: 8192 });
  if (result.truncated || result.rows.length !== 1 || result.rows[0]?.c0 !== 't')
    throw Error('原序列含有显式授权、安全标签或扩展依赖，需单独处理');
}
