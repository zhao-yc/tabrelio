import { randomUUID } from 'node:crypto';
import { PassThrough } from 'node:stream';
import { postgresIdentifier as quote } from '../../shared/postgresSql';
import { postgresDdlLiteral } from '../../shared/postgresCreateTable';
import { postgresTableCondition } from '../../shared/postgresTableReadSql';
import { isPostgresImportUpdateColumn, type PostgresTableOutcome } from '../../shared/postgresTable';
import { postgresTableTransferCreatesTable, postgresTableTransferLimits as limits, postgresTableTransferUsesKey, postgresTableTransferZh as text,
  type PostgresTableTransferInput, type PostgresTableTransferMode } from '../../shared/postgresTableTransfer';
import type { FileImportConflictCounts } from '../../shared/fileImportConflict';
import { mappedColumns, mappedKeyNames } from '../../shared/dataCompareMapping';
import type { PostgresConnection } from './connection';
import { configurePostgresCompare } from './dataCompare';
import { readRelation } from './tableWorkspace';
import { indexPostgresImportStage, readPostgresImportKeys } from './importConflict';
import { preparePostgresTransferCreate } from './tableTransferCreate';

const budget = () => ({ rows: 1, bytes: 4096 });
const stage = 'pg_temp."dbark_transfer_rows"';
type TransferWrites = { insert: boolean; update: boolean; delete: boolean };

async function start(connection: PostgresConnection, sql: string, check: () => void) {
  await connection.query(sql, undefined, budget());
  await configurePostgresCompare(connection, check);
  for (const setting of ["lock_timeout = '5s'", "statement_timeout = '120s'", "bytea_output = 'hex'",
    'standard_conforming_strings = on', 'quote_all_identifiers = off']) {
    await connection.query('SET LOCAL ' + setting, undefined, budget());
    check();
  }
}

async function relation(connection: PostgresConnection, table: string, writes: TransferWrites | undefined,
  lock?: 'ACCESS SHARE' | 'ROW EXCLUSIVE' | 'SHARE ROW EXCLUSIVE') {
  const current = await readRelation(connection, table);
  if (current.kind !== 'r') throw Error('数据传输需要可读取的 PostgreSQL 普通表');
  if (writes && ((writes.insert && !current.syncCapabilities.insert) || (writes.update && !current.syncCapabilities.update) ||
      (writes.delete && !current.syncCapabilities.delete)))
    throw Error('目标表需要当前传输方式对应的读取和写入权限');
  if (lock) await connection.query('LOCK TABLE ONLY ' + current.sql + ' IN ' + lock + ' MODE', undefined, budget());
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
  `, [locked.oid, !!writes], budget());
  if (guard.truncated || guard.rows.length !== 1) throw Error(writes
    ? '右侧须为可写普通持久表，启用的用户触发器和行级安全策略会阻止传输'
    : '来源须为可读取且未启用行级安全策略的普通持久表');
  return { ...locked, stamp: JSON.stringify([locked.fingerprint, guard.rows[0]]) };
}

/** 两个保存连接可能指向同一实例。只有同名数据库和同名表需要核对原读取会话。 */
export async function assertDistinctPostgresRelations(source: PostgresConnection, target: PostgresConnection) {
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

const exactText = (name: string) => name + '::pg_catalog.text COLLATE pg_catalog."C"';

/** 各按键策略都使用目标的完整非空唯一键。更新保留原主键、序列字段和业务键。 */
async function prepareKeyed(connection: PostgresConnection, target: Awaited<ReturnType<typeof readRelation>>,
  columns: Awaited<ReturnType<typeof readRelation>>['columns'], desired: string[], mode: PostgresTableTransferMode, writes: TransferWrites) {
  const keys = desired.length ? desired : target.keys;
  if (!keys.length || keys.some(name => !columns.some(column => column.name === name)))
    throw Error('匹配键的全部字段都须参与映射');
  const fields = new Map(target.columns.map(column => [column.key, column.name]));
  const allowed = await readPostgresImportKeys(connection, target, writes.update ? 'UPDATE' : 'INSERT');
  const key = allowed.find(candidate => candidate.columns.length === keys.length && candidate.columns.every(id => keys.includes(fields.get(id)!)));
  if (!key) throw Error('按键传输需要当前方式允许的完整、非空、立即生效的唯一键');
  const match = keys.map(name => 'destination.' + quote(name) + ' OPERATOR(pg_catalog.=) source.' + quote(name)).join(' AND ');
  const writable = writes.update ? columns.filter(column => isPostgresImportUpdateColumn(column, key)) : [];
  if (mode === 'update-existing' && !writable.length) throw Error('仅更新需要至少一个可更新的已映射非键字段');
  const assignments = writable.map(column => quote(column.name) + ' = source.' + quote(column.name)).join(', ');
  const verifiedColumns = [...writable, ...columns.filter(column => column.generated && !column.identityAlways)];
  const verified = verifiedColumns.map(column => {
    const name = quote(column.name);
    return '(' + exactText('destination.' + name) + ' IS NOT DISTINCT FROM ' + exactText('source.' + name) + ')';
  }).join(' AND ');
  const update = writable.length
    ? `UPDATE ONLY ${target.sql} AS destination SET ${assignments} FROM ${stage} AS source WHERE ${match} RETURNING (${verified}) AS verified`
    : undefined;
  return { id: key.id, name: key.name, keys, match, update };
}

function transferCondition(table: Awaited<ReturnType<typeof relation>>, filter: PostgresTableTransferInput['sourceFilter'], side: '来源' | '目标') {
  const fields = new Set(table.columns.map(column => column.name));
  for (const rule of filter?.rules ?? []) {
    if (!fields.has(rule.column)) throw Error(side + '筛选字段不存在：' + rule.column);
  }
  // COPY 无法绑定参数，计数、读取和写入共用经过标识符检查和字面量转义的条件。
  return postgresTableCondition(filter, quote, postgresDdlLiteral);
}

function transferRowCount(value: unknown, side: '来源' | '目标') {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) throw Error('无法核对' + side + '行数');
  const rows = Number(value);
  if (!Number.isSafeInteger(rows) || rows > limits.rows) throw Error(side + '范围每批最多 100,000 行');
  return rows;
}

/** 替换绑定范围内每条可见记录的版本。排序后计算摘要，物理读取顺序变化不会使预览失效。 */
async function readTransferScopeVersion(connection: PostgresConnection, scope: string, side: '来源' | '目标') {
  const result = await connection.query(`
    SELECT pg_catalog.count(*)::text,
      pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(COALESCE(
        pg_catalog.string_agg(ctid::text || '/' || xmin::text, ',' ORDER BY ctid), ''), 'UTF8')), 'hex')
    FROM (SELECT ctid, xmin ${scope} LIMIT ${limits.rows + 1}) AS scoped
  `, undefined, budget());
  const row = result.rows[0];
  if (result.truncated || typeof row?.c1 !== 'string' || !/^[a-f0-9]{64}$/.test(row.c1)) throw Error('无法复核' + side + '记录版本');
  return { rows: transferRowCount(row.c0, side), stamp: row.c1 };
}

/** 删除前拦截会改写其它记录的外键动作，普通约束仍由目标数据库验证。 */
async function prepareReplacement(connection: PostgresConnection, target: Awaited<ReturnType<typeof relation>>,
  replacement: NonNullable<PostgresTableTransferInput['replacement']>) {
  const guard = await connection.query(`SELECT EXISTS (
    SELECT FROM pg_catalog.pg_constraint WHERE contype = 'f' AND confrelid = $1::oid AND confdeltype IN ('c', 'n', 'd')
  )`, [target.oid], budget());
  if (guard.truncated || guard.rows[0]?.c0 !== 'f') throw Error('目标存在可能级联删除、清空或重设引用列的外键');
  const condition = transferCondition(target, replacement.scope === 'filtered' ? replacement.filter : undefined, '目标');
  const scope = `FROM ONLY ${target.sql}` + (condition ? ' WHERE ' + condition : '');
  const snapshot = await readTransferScopeVersion(connection, scope, '目标');
  return { deleted: snapshot.rows, stamp: snapshot.stamp, deleteSql: 'DELETE ' + scope, condition };
}

/** 检查两端声明后按映射顺序投影。目标可有额外字段，由目标默认规则和约束处理。 */
export async function preparePostgresTransfer(source: PostgresConnection, target: PostgresConnection, input: PostgresTableTransferInput, check: () => void, writing: boolean) {
  const mode = input.mode ?? 'append', keyed = postgresTableTransferUsesKey(mode);
  const copiesData = mode !== 'create-structure';
  const writes = { insert: copiesData && mode !== 'update-existing', update: mode === 'merge' || mode === 'update-existing', delete: mode === 'replace' };
  await start(source, 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY', check);
  // 仅补入账号可以只有 INSERT。固定目标快照，普通写锁配合唯一约束保护并发插入。
  const targetBegin = !writing || mode === 'skip-existing' ? 'BEGIN ISOLATION LEVEL REPEATABLE READ' : 'BEGIN';
  await start(target, !writing && !keyed ? targetBegin + ' READ ONLY' : targetBegin, check);
  const left = await relation(source, input.source.table, undefined, 'ACCESS SHARE');
  check();
  let destination: Awaited<ReturnType<typeof relation>> | undefined;
  const creation = postgresTableTransferCreatesTable(mode)
    ? await preparePostgresTransferCreate(source, target, left.sql, left.oid, input.target.table, copiesData, check, input.tablePairs) : undefined;
  if (!creation) {
    const right = await relation(target, input.target.table, writes);
    if (source.database === target.database && left.sql === right.sql) await assertDistinctPostgresRelations(source, target);
    destination = writing ? await relation(target, input.target.table, writes,
      writes.update || writes.delete ? 'SHARE ROW EXCLUSIVE' : 'ROW EXCLUSIVE') : right;
  }
  check();
  const targetSql = destination?.sql ?? input.target.table;
  const mapping = input.mapping ?? left.columns.map(({ name }) => ({ source: name, target: name, key: false }));
  const sourceColumns = mappedColumns(left.columns, mapping, 'source');
  const targetColumns = destination ? mappedColumns(destination.columns, mapping, 'target') : sourceColumns;
  const leftTypes = new Set(left.syncColumns), rightTypes = destination ? new Set(destination.syncColumns) : leftTypes;
  const columns = sourceColumns.map((column, index) => {
    const match = targetColumns[index];
    if (copiesData && (match.type !== column.type || !leftTypes.has(column.name) || !rightTypes.has(match.name)))
      throw Error('映射字段需要同声明类型的内置字段：' + column.name + ' → ' + match.name);
    return { name: match.name, source: column.name, type: match.type, generated: match.generated && !match.identityAlways };
  });
  const names = columns.map(column => quote(column.name)).join(', ');
  const sourceNames = columns.map(column => quote(column.source)).join(', ');
  const writable = columns.filter(column => !column.generated).map(column => quote(column.name)).join(', ');
  if (writes.insert && !writable) throw Error('目标表没有可写入的对应字段');
  const merge = keyed && destination ? await prepareKeyed(target, destination, targetColumns, mappedKeyNames(mapping, 'target'), mode, writes) : undefined;
  const condition = transferCondition(left, input.sourceFilter, '来源');
  const sourceScope = `FROM ONLY ${left.sql}` + (condition ? ' WHERE ' + condition : '');
  const replacement = input.replacement && destination ? await prepareReplacement(target, destination, input.replacement) : undefined;
  check();
  const sourceVersion = replacement ? await readTransferScopeVersion(source, sourceScope, '来源') : undefined;
  const count = sourceVersion || !copiesData ? undefined : await source.query(`
    SELECT pg_catalog.count(*)::text FROM (SELECT 1 ${sourceScope} LIMIT ${limits.rows + 1}) AS bounded
  `, undefined, budget());
  check();
  if (count?.truncated) throw Error('无法核对来源行数');
  const rows = !copiesData ? 0 : sourceVersion?.rows ?? transferRowCount(count?.rows[0]?.c0, '来源');
  const incoming = writes.insert && merge ? `SELECT source.* FROM ${stage} AS source
  WHERE NOT EXISTS (SELECT 1 FROM ONLY ${targetSql} AS destination WHERE ${merge.match})` : undefined;
  const insert = writes.insert ? `INSERT INTO ${targetSql} (${writable}) OVERRIDING SYSTEM VALUE SELECT ${writable} FROM ${incoming ? 'incoming' : stage}` : undefined;
  const sql = [...(creation?.beforeData ?? []), merge?.update, replacement?.deleteSql,
    insert && (incoming ? `WITH incoming AS MATERIALIZED (${incoming})\n` : '') + insert,
    ...(creation?.afterData ?? []), ...(rows ? creation?.advance ?? [] : [])]
    .filter(Boolean).join(';\n\n');
  return { columns, rows, names, sourceNames, sourceScope, target: targetSql, confirmation: input.target.database + '.' + targetSql,
    stamp: JSON.stringify([left.stamp, destination?.stamp, merge?.id, creation?.stamp]), sourceVersion: sourceVersion?.stamp,
    sql, insert, incoming, merge, mode, replacement, creation };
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
  const send = track(source.copyOut(`COPY (SELECT ${plan.sourceNames} ${plan.sourceScope}) TO STDOUT WITH (FORMAT text, ENCODING 'UTF8')`, async chunk => {
    check();
    bytes += chunk.length;
    if (bytes > limits.bytes) throw Error('数据传输超过 256 MiB 编码预算');
    await new Promise<void>((resolve, reject) => pipe.write(chunk, error => error ? reject(error) : resolve()));
  }).then(rows => { pipe.end(); return rows; }));
  const [read, written] = await Promise.allSettled([send, receive]);
  if (read.status !== 'fulfilled' || written.status !== 'fulfilled') throw failure ?? Error('PostgreSQL COPY 数据流未完成');
  if (read.value !== plan.rows || written.value !== plan.rows) throw Error('两端 COPY 行数与来源快照不一致');
}

/** 按键预览也使用目标临时表，按目标存储类型、排序规则和唯一性核对实际匹配数。 */
export async function stagePostgresTransfer(source: PostgresConnection, target: PostgresConnection,
  plan: Awaited<ReturnType<typeof preparePostgresTransfer>>, check: () => void): Promise<FileImportConflictCounts | undefined> {
  await target.query(`CREATE TEMP TABLE "dbark_transfer_rows" ON COMMIT DROP AS SELECT ${plan.names} FROM ONLY ${plan.target} WITH NO DATA`, undefined, budget());
  check();
  await relay(source, target, plan, check);
  check();
  if (!plan.merge) return;
  await indexPostgresImportStage(target, stage, plan.merge.keys);
  check();
  const result = await target.query(`SELECT pg_catalog.count(*)::text FROM ${stage} AS source
    JOIN ONLY ${plan.target} AS destination ON ${plan.merge.match}`, undefined, budget());
  check();
  const value = result.rows[0]?.c0;
  const matched = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
  if (result.truncated || !Number.isSafeInteger(matched) || matched > plan.rows) throw Error('按键传输的匹配行数未完整返回');
  return { inserted: plan.insert ? plan.rows - matched : 0, matchedUpdates: plan.merge.update ? matched : 0,
    skippedExisting: plan.merge.update ? 0 : matched, skippedMissing: plan.insert ? 0 : plan.rows - matched };
}

/** 在目标事务核对实际写入的多重集合，保留重复行、NULL、文本原值和生成列差异。 */
async function verifyInsert(target: PostgresConnection, plan: Awaited<ReturnType<typeof preparePostgresTransfer>>, rows: number) {
  if (!rows) return;
  if (!plan.insert) throw Error('传输方式不允许新增行');
  const fields = plan.columns.map(column => exactText(quote(column.name))).join(', ');
  const expected = plan.incoming ? 'incoming' : stage;
  const condition = plan.replacement?.condition;
  const matchedScope = condition ? `, NOT EXISTS (SELECT 1 FROM written WHERE (${condition}) IS NOT TRUE)` : '';
  const actual = await target.query(`
    WITH ${plan.incoming ? 'incoming AS MATERIALIZED (' + plan.incoming + '), ' : ''}
      written AS (${plan.insert} RETURNING ${condition ? '*' : plan.names})
    SELECT (SELECT pg_catalog.count(*)::text FROM written), NOT EXISTS (
      (SELECT ${fields} FROM written EXCEPT ALL SELECT ${fields} FROM ${expected})
      UNION ALL
      (SELECT ${fields} FROM ${expected} EXCEPT ALL SELECT ${fields} FROM written)
    )${matchedScope}
  `, undefined, budget());
  if (actual.rows[0]?.c0 !== String(rows) || actual.rows[0]?.c1 !== 't') throw Error('目标回读的字段值或行数与来源不同，整批未提交');
  if (condition && actual.rows[0]?.c2 !== 't') throw Error('有写入记录不满足目标筛选条件，整批未提交');
}

export async function applyPostgresTransfer(source: PostgresConnection, target: PostgresConnection,
  plan: Awaited<ReturnType<typeof preparePostgresTransfer>>, expected: FileImportConflictCounts | undefined, check: () => void, committing: () => void): Promise<PostgresTableOutcome> {
  if (plan.creation) {
    await target.query("SET LOCAL default_tablespace = ''", undefined, budget());
    for (const sql of plan.creation.beforeData) {
      await target.query(sql, undefined, budget(), undefined, 'extended');
      check();
    }
  }
  const counts = plan.mode === 'create-structure' || (plan.creation && !plan.rows)
    ? undefined : await stagePostgresTransfer(source, target, plan, check);
  if (JSON.stringify(counts) !== JSON.stringify(expected)) throw Error('预计新增或匹配行数已变化，请重新预览');
  if (plan.replacement) {
    const removed = await target.query(`WITH deleted AS (${plan.replacement.deleteSql} RETURNING 1)
      SELECT pg_catalog.count(*)::text FROM deleted`, undefined, budget());
    if (removed.truncated || removed.rows[0]?.c0 !== String(plan.replacement.deleted)) throw Error('实际删除量与预览不同，整批未提交');
    check();
  }
  if (counts?.matchedUpdates && plan.merge?.update) {
    const updated = await target.query(`
      WITH written AS (${plan.merge.update})
      SELECT pg_catalog.count(*)::text, pg_catalog.bool_and(verified) FROM written
    `, undefined, budget());
    if (updated.rows[0]?.c0 !== String(counts.matchedUpdates) || updated.rows[0]?.c1 !== 't') throw Error('更新后的目标字段值或行数与来源不同，整批未提交');
    check();
  }
  await verifyInsert(target, plan, counts?.inserted ?? plan.rows);
  check();
  if (plan.creation) {
    for (const sql of plan.creation.afterData) {
      await target.query(sql, undefined, budget(), undefined, 'extended');
      check();
    }
    await plan.creation.verify();
    check();
    for (const sql of plan.rows ? plan.creation.advance : []) {
      const advanced = await target.query(sql, undefined, budget(), undefined, 'extended');
      if (advanced.truncated || typeof advanced.rows[0]?.c0 !== 'string') throw Error('未能推进新表的独立序列');
      check();
    }
  }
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
      if (committed.postgresCommand === 'COMMIT') {
        if (plan.creation) return { outcome: 'committed', affected: plan.rows,
          message: plan.mode === 'create-structure' ? '已确认新建目标空表' : '已确认新建目标表并核对 ' + plan.rows + ' 行' };
        if (plan.replacement) return { outcome: 'committed', affected: plan.replacement.deleted + plan.rows,
          message: '已确认替换。' + text.replacementRows(plan.replacement.deleted, plan.rows) };
        if (counts) return { outcome: 'committed', affected: counts.inserted + counts.matchedUpdates, conflictCounts: counts,
          message: (plan.mode === 'merge' ? '已确认合并。' : '已确认传输。') + text.counts(counts) };
        return { outcome: 'committed', affected: plan.rows, message: '已确认追加并核对 ' + plan.rows + ' 行' };
      }
      if (committed.postgresCommand === 'ROLLBACK') return { outcome: 'rolledBack', affected: 0, message: '目标事务已回滚' };
    }
  } catch { /* COMMIT 已发送。连接异常时由目标回读确定最终状态。 */ }
  return { outcome: 'unknown', affected: 0, message: '未取得完整提交回执，请先核对目标数据' };
}
