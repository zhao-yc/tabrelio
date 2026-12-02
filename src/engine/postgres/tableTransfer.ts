import { randomUUID } from 'node:crypto';
import { PassThrough } from 'node:stream';
import { postgresIdentifier as quote } from '../../shared/postgresSql';
import type { PostgresTableOutcome } from '../../shared/postgresTable';
import { postgresTableTransferLimits as limits, type PostgresTableTransferInput } from '../../shared/postgresTableTransfer';
import type { PostgresConnection } from './connection';
import { configurePostgresCompare } from './dataCompare';
import { readRelation } from './tableWorkspace';

const budget = () => ({ rows: 1, bytes: 4096 });
const stage = 'pg_temp."dbark_transfer_rows"';

async function start(connection: PostgresConnection, sql: string, check: () => void) {
  await connection.query(sql, undefined, budget());
  await configurePostgresCompare(connection, check);
  for (const setting of ["lock_timeout = '5s'", "statement_timeout = '120s'", "bytea_output = 'hex'"]) {
    await connection.query('SET LOCAL ' + setting, undefined, budget());
    check();
  }
}

async function relation(connection: PostgresConnection, table: string, target: boolean, lock: boolean) {
  const current = await readRelation(connection, table);
  if (current.kind !== 'r' || (target && !current.syncCapabilities.insert)) throw Error('数据传输需要可读取的普通表和可写入的右侧普通表');
  if (lock) await connection.query('LOCK TABLE ONLY ' + current.sql + (target ? ' IN ROW EXCLUSIVE MODE' : ' IN ACCESS SHARE MODE'), undefined, budget());
  const locked = lock ? await readRelation(connection, table) : current;
  if (locked.oid !== current.oid || locked.fingerprint !== current.fingerprint) throw Error('读取期间表结构已变化，请重新预览');
  const guard = await connection.query(`
    SELECT c.xmin::text, pg_catalog.md5(pg_catalog.jsonb_build_array(
      ARRAY(SELECT pg_catalog.jsonb_build_array(k.oid, k.xmin::text) FROM pg_catalog.pg_constraint k WHERE k.conrelid=c.oid ORDER BY k.oid),
      ARRAY(SELECT pg_catalog.jsonb_build_array(i.indexrelid, i.xmin::text) FROM pg_catalog.pg_index i WHERE i.indrelid=c.oid ORDER BY i.indexrelid)
    )::text)
    FROM pg_catalog.pg_class c
    WHERE c.oid=$1::oid AND c.relpersistence='p' AND NOT c.relispartition AND NOT c.relhasrules AND NOT c.relrowsecurity
      AND NOT EXISTS (SELECT FROM pg_catalog.pg_inherits i WHERE i.inhparent=c.oid OR i.inhrelid=c.oid)
      AND (NOT $2::boolean OR NOT EXISTS (SELECT FROM pg_catalog.pg_trigger t WHERE t.tgrelid=c.oid AND NOT t.tgisinternal AND t.tgenabled<>'D'))
  `, [locked.oid, target], budget());
  if (guard.truncated || guard.rows.length !== 1) throw Error(target
    ? '右侧须为可写普通持久表，启用的用户触发器和行级安全策略会阻止传输'
    : '来源须为可读取且未启用行级安全策略的普通持久表');
  return { ...locked, stamp: JSON.stringify([locked.fingerprint, guard.rows[0]]) };
}

/** 两个保存连接可能指向同一实例。只有同名数据库和同名表需要核对原读取会话。 */
async function rejectSelfTransfer(source: PostgresConnection, target: PostgresConnection) {
  const marker = 'tabrelio-transfer-' + randomUUID();
  const marked = await source.query("SELECT pg_catalog.pg_backend_pid()::text, pg_catalog.set_config('application_name', $1, true)", [marker], budget());
  const pid = marked.rows[0]?.c0;
  if (typeof pid !== 'string' || marked.rows[0]?.c1 !== marker) throw Error('无法核对当前来源会话');
  const match = await target.query(`
    SELECT EXISTS(SELECT FROM pg_catalog.pg_stat_activity
      WHERE pid=$1::int AND datname=pg_catalog.current_database() AND application_name=$2)
  `, [pid, marker], budget());
  if (match.rows[0]?.c0 !== 'f') throw Error('来源和目标指向同一张 PostgreSQL 表');
}

/** 检查两端声明后按来源顺序投影。目标可有额外字段，由目标默认规则和约束处理。 */
export async function preparePostgresTransfer(source: PostgresConnection, target: PostgresConnection, input: PostgresTableTransferInput, check: () => void, writing: boolean) {
  await start(source, 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY', check);
  await start(target, writing ? 'BEGIN' : 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY', check);
  const left = await relation(source, input.source.table, false, true);
  check();
  const right = await relation(target, input.target.table, true, false);
  if (source.database === target.database && left.sql === right.sql) await rejectSelfTransfer(source, target);
  const destination = writing ? await relation(target, input.target.table, true, true) : right;
  check();
  const targetColumns = new Map(destination.columns.map(column => [column.name, column]));
  const columns = left.columns.map(column => {
    const match = targetColumns.get(column.name);
    if (!match || match.type !== column.type || !left.syncColumns.includes(column.name) || !destination.syncColumns.includes(column.name))
      throw Error('两侧需要同名同声明类型的内置字段：' + column.name);
    return { name: column.name, type: column.type, generated: !!match.generated && !match.identityAlways };
  });
  const names = columns.map(column => quote(column.name)).join(', ');
  const writable = columns.filter(column => !column.generated).map(column => quote(column.name)).join(', ');
  if (!writable) throw Error('目标表没有可写入的对应字段');
  const count = await source.query(`SELECT pg_catalog.count(*)::text FROM (SELECT 1 FROM ONLY ${left.sql} LIMIT ${limits.rows + 1}) AS bounded`, undefined, budget());
  check();
  const value = count.rows[0]?.c0;
  if (count.truncated || typeof value !== 'string' || !/^\d+$/.test(value)) throw Error('无法核对来源行数');
  const rows = Number(value);
  if (!Number.isSafeInteger(rows) || rows < 0 || rows > limits.rows) throw Error('数据传输每批最多 100,000 行');
  return { columns, rows, names, source: left.sql, target: destination.sql, writable, confirmation: input.target.database + '.' + destination.sql,
    stamp: JSON.stringify([left.stamp, destination.stamp]),
    sql: `INSERT INTO ${destination.sql} (${writable}) OVERRIDING SYSTEM VALUE SELECT ${writable} FROM ${stage}` };
}

/** 流按目标接收速度加背压，先确认两条 COPY 命令退出，再决定目标事务是否提交。 */
async function relay(source: PostgresConnection, target: PostgresConnection,
  plan: Awaited<ReturnType<typeof preparePostgresTransfer>>, check: () => void) {
  const pipe = new PassThrough({ highWaterMark: 128 * 1024 });
  let bytes = 0, failure: unknown;
  const track = (command: Promise<number>) => command.catch(reason => {
    failure ??= reason;
    pipe.destroy();
    throw reason;
  });
  const receive = track(target.copyIn(`COPY ${stage} (${plan.names}) FROM STDIN WITH (FORMAT text, ENCODING 'UTF8')`, pipe));
  const send = track(source.copyOut(`COPY (SELECT ${plan.names} FROM ONLY ${plan.source}) TO STDOUT WITH (FORMAT text, ENCODING 'UTF8')`, async chunk => {
    check();
    bytes += chunk.length;
    if (bytes > limits.bytes) throw Error('数据传输超过 256 MiB 编码预算');
    await new Promise<void>((resolve, reject) => pipe.write(chunk, error => error ? reject(error) : resolve()));
  }).then(rows => { pipe.end(); return rows; }));
  const [read, written] = await Promise.allSettled([send, receive]);
  if (read.status !== 'fulfilled' || written.status !== 'fulfilled') throw failure ?? Error('PostgreSQL COPY 数据流未完成');
  if (read.value !== plan.rows || written.value !== plan.rows) throw Error('两端 COPY 行数与来源快照不一致');
}

/** 在目标事务核对实际写入的多重集合，保留重复行、NULL、文本原值和生成列差异。 */
export async function applyPostgresTransfer(source: PostgresConnection, target: PostgresConnection,
  plan: Awaited<ReturnType<typeof preparePostgresTransfer>>, check: () => void, committing: () => void): Promise<PostgresTableOutcome> {
  await target.query(`CREATE TEMP TABLE "dbark_transfer_rows" ON COMMIT DROP AS SELECT ${plan.names} FROM ONLY ${plan.target} WITH NO DATA`, undefined, budget());
  check();
  await relay(source, target, plan, check);
  check();
  const exact = plan.columns.map(column => quote(column.name) + '::pg_catalog.text COLLATE pg_catalog."C"').join(', ');
  const actual = await target.query(`
    WITH written AS (${plan.sql} RETURNING ${plan.names})
    SELECT (SELECT pg_catalog.count(*)::text FROM written), NOT EXISTS (
      (SELECT ${exact} FROM written EXCEPT ALL SELECT ${exact} FROM ${stage})
      UNION ALL
      (SELECT ${exact} FROM ${stage} EXCEPT ALL SELECT ${exact} FROM written)
    )
  `, undefined, budget());
  check();
  if (actual.rows[0]?.c0 !== String(plan.rows) || actual.rows[0]?.c1 !== 't') throw Error('目标回读的字段值或行数与来源不同，整批未提交');
  // 延迟外键等约束在提交前主动核对，避免把已知校验失败留到提交回执阶段。
  await target.query('SET CONSTRAINTS ALL IMMEDIATE', undefined, budget());
  check();
  const ended = await source.query('COMMIT', undefined, budget());
  if (ended.postgresCommand !== 'COMMIT') throw Error('无法确认来源只读事务已结束');
  check();
  committing();
  try {
    const committed = await target.query('COMMIT', undefined, budget());
    const status = target.state();
    if (status.transactionKnown && !status.transactionOpen) {
      if (committed.postgresCommand === 'COMMIT') return { outcome: 'committed', affected: plan.rows, message: '已确认追加并核对 ' + plan.rows + ' 行' };
      if (committed.postgresCommand === 'ROLLBACK') return { outcome: 'rolledBack', affected: 0, message: '目标事务已回滚' };
    }
  } catch { /* COMMIT 已发送。连接异常时由目标回读确定最终状态。 */ }
  return { outcome: 'unknown', affected: 0, message: '未取得完整提交回执，请先核对目标数据' };
}
