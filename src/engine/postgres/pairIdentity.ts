import { randomUUID } from 'node:crypto';
import type { PostgresConnection } from './connection';

/** 两个保存连接可能指向同一实例。只有同名数据库和同名表需要核对原读取会话。 */
export async function assertDistinctPostgresRelations(source: PostgresConnection, target: PostgresConnection) {
  const budget = { rows: 1, bytes: 4096 };
  const marker = 'tabrelio-transfer-' + randomUUID();
  const marked = await source.query("SELECT pg_catalog.pg_backend_pid()::text, pg_catalog.set_config('application_name', $1, true)", [marker], { ...budget });
  const pid = marked.rows[0]?.c0;
  if (typeof pid !== 'string' || marked.rows[0]?.c1 !== marker) throw Error('无法核对当前来源会话');
  const match = await target.query(`
    SELECT EXISTS(SELECT FROM pg_catalog.pg_stat_activity
      WHERE pid=$1::int AND datname=pg_catalog.current_database() AND application_name=$2)
  `, [pid, marker], { ...budget });
  if (match.rows[0]?.c0 !== 'f') throw Error('来源和目标指向同一张 PostgreSQL 表');
}
