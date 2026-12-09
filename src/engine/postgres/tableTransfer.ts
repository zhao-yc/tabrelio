import { PassThrough } from 'node:stream';
import { postgresIdentifier as quote } from '../../shared/postgresSql';
import { postgresDdlLiteral } from '../../shared/postgresCreateTable';
import { postgresTableCondition } from '../../shared/postgresTableReadSql';
import { isPostgresImportUpdateColumn, type PostgresTableOutcome } from '../../shared/postgresTable';
import type { PostgresStructureTablePair } from '../../shared/postgresStructureCompare';
import { postgresTableTransferBatchLimits, postgresTableTransferCreatesTable, postgresTableTransferLimits as limits,
  postgresTableTransferUsesKey, postgresTableTransferZh as text, type PostgresTableTransferBatchInput,
  type PostgresTableTransferBatchPreview, type PostgresTableTransferInput, type PostgresTableTransferMode } from '../../shared/postgresTableTransfer';
import type { FileImportConflictCounts } from '../../shared/fileImportConflict';
import { mappedColumns, mappedKeyNames } from '../../shared/dataCompareMapping';
import type { PostgresConnection } from './connection';
import { configurePostgresCompare } from './dataCompare';
import { readRelation } from './tableWorkspace';
import { indexPostgresImportStage, readPostgresImportKeys } from './importConflict';
import { assertDistinctPostgresRelations } from './pairIdentity';
import { postgresStructurePairBindings, postgresStructureTableName } from './structureDefinitions';
import { preparePostgresStructureViews } from './structureViews';
import { collectPostgresTransferPartitions, preparePostgresTransferCreate } from './tableTransferCreate';
import { compatiblePostgresTransferEnums, postgresTransferEnumSql, readPostgresTransferEnumColumns } from './tableTransferEnums';

const budget = () => ({ rows: 1, bytes: 4096 });
const stage = 'pg_temp."dbark_transfer_rows"';
type TransferWrites = { insert: boolean; update: boolean; delete: boolean };
const partitionLimit = 1024;
const relationRange = (table: { kind: string; sql: string }) => (table.kind === 'p' ? '' : 'ONLY ') + table.sql;

async function start(connection: PostgresConnection, sql: string, check: () => void) {
  await connection.query(sql, undefined, budget());
  await configurePostgresCompare(connection, check);
  for (const setting of ["lock_timeout = '5s'", "statement_timeout = '120s'", "bytea_output = 'hex'",
    'standard_conforming_strings = on', 'quote_all_identifiers = off']) {
    await connection.query('SET LOCAL ' + setting, undefined, budget());
    check();
  }
}

/** 只接受本地持久分区树，同时为预览冻结边界、叶分区、约束和索引的目录版本。 */
async function readTransferPartitions(connection: PostgresConnection, root: string, writing: boolean, allowRowSecurity: boolean) {
  const result = await connection.query(`
    WITH RECURSIVE tree(oid, parent, pending) AS (
      SELECT $1::oid, 0::oid, false
      UNION ALL
      SELECT i.inhrelid, i.inhparent, COALESCE((pg_catalog.to_jsonb(i)->>'inhdetachpending')::boolean, false)
      FROM pg_catalog.pg_inherits i JOIN tree p ON i.inhparent = p.oid
    ), bounded AS MATERIALIZED (SELECT * FROM tree LIMIT ${partitionLimit + 1})
    SELECT c.oid::text, c.relkind::text,
      c.relpersistence='p' AND c.relkind IN ('r','p') AND NOT c.relhasrules AND (NOT c.relrowsecurity OR $3::boolean AND p.parent=0)
        AND NOT p.pending AND c.relispartition=(p.parent<>0)
        AND (NOT $2::boolean OR NOT EXISTS (
          SELECT FROM pg_catalog.pg_trigger t WHERE t.tgrelid=c.oid AND NOT t.tgisinternal AND t.tgenabled<>'D'
        )),
      pg_catalog.md5(pg_catalog.jsonb_build_array(p.parent, c.xmin::text, pg_catalog.pg_relation_filenode(c.oid),
        pg_catalog.pg_get_expr(c.relpartbound,c.oid), pg_catalog.pg_get_partkeydef(c.oid),
        ARRAY(SELECT pg_catalog.jsonb_build_array(k.oid, k.xmin::text) FROM pg_catalog.pg_constraint k
          WHERE k.conrelid=c.oid ORDER BY k.oid),
        ARRAY(SELECT pg_catalog.jsonb_build_array(i.indexrelid, i.xmin::text) FROM pg_catalog.pg_index i
          WHERE i.indrelid=c.oid ORDER BY i.indexrelid))::text), pg_catalog.row_security_active(c.oid)
    FROM bounded p LEFT JOIN pg_catalog.pg_class c ON c.oid=p.oid ORDER BY p.oid
  `, [root, writing, allowRowSecurity], { rows: partitionLimit + 1, bytes: 128 * 1024 });
  if (result.truncated || result.rows.length > partitionLimit) throw Error('分区树超过单表传输的目录预算');
  const parent = result.rows.find(row => row.c0 === root && row.c1 === 'p');
  const valid = (parent?.c4 === 't' || parent?.c4 === 'f') && result.rows.every(row =>
    typeof row.c0 === 'string' && /^\d+$/.test(row.c0) && row.c2 === 't' && typeof row.c3 === 'string');
  if (!valid) throw Error('传输需要完整的本地持久分区树；外部分区、待分离分区、规则、行级安全及有效目标触发器须先处理');
  return { members: result.rows.map(row => String(row.c0)), leaves: result.rows.filter(row => row.c1 === 'r').map(row => String(row.c0)),
    stamp: JSON.stringify(result.rows), rowSecurityActive: parent?.c4 === 't' };
}

async function relation(connection: PostgresConnection, table: string, writes: TransferWrites | undefined,
  lock?: 'ACCESS SHARE' | 'ROW EXCLUSIVE' | 'SHARE ROW EXCLUSIVE', allowRowSecurity = false) {
  const current = await readRelation(connection, table, { partitionTransfer: true });
  if (current.kind !== 'r' && current.kind !== 'p') throw Error('数据传输需要可读取的 PostgreSQL 普通表或分区父表');
  if (writes && ((writes.insert && !current.syncCapabilities.insert) || (writes.update && !current.syncCapabilities.update) ||
      (writes.delete && !current.syncCapabilities.delete)))
    throw Error('目标表需要当前传输方式对应的读取和写入权限');
  const partitions = current.kind === 'p' ? await readTransferPartitions(connection, current.oid, !!writes, allowRowSecurity) : undefined;
  if (lock) {
    // 目标锁与 ATTACH/DETACH 冲突，防止新接入的叶分区跳过数据、触发器和约束门槛。
    if (partitions && writes) {
      const isolation = await connection.query('SHOW transaction_isolation', undefined, budget());
      if (isolation.rows[0]?.c0 !== 'read committed') throw Error('目标分区类型已变化，请重新预览');
    }
    const mode = partitions && writes ? 'SHARE ROW EXCLUSIVE' : lock;
    await connection.query('LOCK TABLE ' + relationRange(current) + ' IN ' + mode + ' MODE', undefined, budget());
  }
  const locked = lock ? await readRelation(connection, table, { partitionTransfer: true }) : current;
  if (locked.oid !== current.oid || locked.fingerprint !== current.fingerprint) throw Error('读取期间表结构已变化，请重新预览');
  if (partitions) {
    if (lock && (await readTransferPartitions(connection, locked.oid, !!writes, allowRowSecurity)).stamp !== partitions.stamp)
      throw Error('读取期间分区树已变化，请重新预览');
    return { ...locked, partitions, rowSecurityActive: partitions.rowSecurityActive, stamp: JSON.stringify([locked.fingerprint, partitions.stamp]) };
  }
  const guard = await connection.query(`
    SELECT c.xmin::text, pg_catalog.md5(pg_catalog.jsonb_build_array(
      ARRAY(SELECT pg_catalog.jsonb_build_array(k.oid, k.xmin::text) FROM pg_catalog.pg_constraint k WHERE k.conrelid=c.oid ORDER BY k.oid),
      ARRAY(SELECT pg_catalog.jsonb_build_array(i.indexrelid, i.xmin::text) FROM pg_catalog.pg_index i WHERE i.indrelid=c.oid ORDER BY i.indexrelid)
    )::text), pg_catalog.row_security_active(c.oid)
    FROM pg_catalog.pg_class c
    WHERE c.oid=$1::oid AND c.relpersistence='p' AND NOT c.relispartition AND NOT c.relhasrules
      AND ($3::boolean OR NOT c.relrowsecurity)
      AND NOT EXISTS (SELECT FROM pg_catalog.pg_inherits i WHERE i.inhparent=c.oid OR i.inhrelid=c.oid)
      AND (NOT $2::boolean OR NOT EXISTS (SELECT FROM pg_catalog.pg_trigger t WHERE t.tgrelid=c.oid AND NOT t.tgisinternal AND t.tgenabled<>'D'))
  `, [locked.oid, !!writes, allowRowSecurity], budget());
  if (guard.truncated || guard.rows.length !== 1) throw Error(writes
    ? '右侧须为可写普通持久表，启用的用户触发器和行级安全策略会阻止传输'
    : '来源须为可读取的普通持久表。带行级安全的来源须使用新建传输');
  const rowSecurity = guard.rows[0].c2;
  if (rowSecurity !== 't' && rowSecurity !== 'f') throw Error('无法核对当前账号的行级安全状态');
  return { ...locked, partitions: undefined, rowSecurityActive: rowSecurity === 't', stamp: JSON.stringify([locked.fingerprint, guard.rows[0]]) };
}

const exactText = (name: string) => name + '::pg_catalog.text COLLATE pg_catalog."C"';

/** 各按键策略都使用目标的完整非空唯一键。更新保留原主键、序列字段和业务键。 */
async function prepareKeyed(connection: PostgresConnection, target: Awaited<ReturnType<typeof readRelation>>,
  columns: Awaited<ReturnType<typeof readRelation>>['columns'], desired: string[], mode: PostgresTableTransferMode, writes: TransferWrites,
  verifiedEnumTypes: readonly string[]) {
  const keys = desired.length ? desired : target.keys;
  if (!keys.length || keys.some(name => !columns.some(column => column.name === name)))
    throw Error('匹配键的全部字段都须参与映射');
  const fields = new Map(target.columns.map(column => [column.key, column.name]));
  const allowed = await readPostgresImportKeys(connection, target, writes.update ? 'UPDATE' : 'INSERT', verifiedEnumTypes);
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
    ? `UPDATE ${relationRange(target)} AS destination SET ${assignments} FROM ${stage} AS source WHERE ${match} RETURNING (${verified}) AS verified`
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
        pg_catalog.string_agg(tableoid::text || '/' || ctid::text || '/' || xmin::text, ',' ORDER BY tableoid, ctid), ''), 'UTF8')), 'hex')
    FROM (SELECT tableoid, ctid, xmin ${scope} LIMIT ${limits.rows + 1}) AS scoped
  `, undefined, budget());
  const row = result.rows[0];
  if (result.truncated || typeof row?.c1 !== 'string' || !/^[a-f0-9]{64}$/.test(row.c1)) throw Error('无法复核' + side + '记录版本');
  return { rows: transferRowCount(row.c0, side), stamp: row.c1 };
}

/** 删除前拦截会改写其它记录的外键动作，普通约束仍由目标数据库验证。 */
async function prepareReplacement(connection: PostgresConnection, target: Awaited<ReturnType<typeof relation>>,
  replacement: NonNullable<PostgresTableTransferInput['replacement']>) {
  const guard = await connection.query(`SELECT EXISTS (
    SELECT FROM pg_catalog.pg_constraint WHERE contype = 'f' AND confrelid = ANY($1::oid[]) AND confdeltype IN ('c', 'n', 'd')
  )`, [target.partitions?.members ?? [target.oid]], budget());
  if (guard.truncated || guard.rows[0]?.c0 !== 'f') throw Error('目标存在可能级联删除、清空或重设引用列的外键');
  const condition = transferCondition(target, replacement.scope === 'filtered' ? replacement.filter : undefined, '目标');
  const scope = `FROM ${relationRange(target)}` + (condition ? ' WHERE ' + condition : '');
  const snapshot = await readTransferScopeVersion(connection, scope, '目标');
  return { deleted: snapshot.rows, stamp: snapshot.stamp, deleteSql: 'DELETE ' + scope, condition };
}

async function beginTransfer(source: PostgresConnection, target: PostgresConnection,
  targets: readonly { table: string; mode: PostgresTableTransferMode }[], check: () => void, writing: boolean) {
  await start(source, 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY', check);
  const skipExisting = targets.some(({ mode }) => mode === 'skip-existing');
  const keyed = targets.some(({ mode }) => postgresTableTransferUsesKey(mode));
  let partitioned = false;
  if (writing && targets.some(({ mode }) => !postgresTableTransferCreatesTable(mode))) {
    const names = targets.map(({ table }) => postgresStructureTableName(table));
    const scope = await target.query(`SELECT EXISTS (SELECT 1 FROM pg_catalog.unnest($1::text[]) AS name
      JOIN pg_catalog.pg_class c ON c.oid=pg_catalog.to_regclass(name) WHERE c.relkind='p')`, [names], budget());
    check();
    if (scope.rows[0]?.c0 !== 't' && scope.rows[0]?.c0 !== 'f') throw Error('无法核对目标分区类型');
    partitioned = scope.rows[0].c0 === 't';
  }
  // 替换须在锁内看到新提交的范围记录。分区目标也须在锁内读最新目录，二者均用 READ COMMITTED。
  const lockLatest = writing && (partitioned || targets.some(({ mode }) => mode === 'replace'));
  // 任一按键预览都要写目标临时表。
  const targetBegin = lockLatest ? 'BEGIN ISOLATION LEVEL READ COMMITTED'
    : !writing || skipExisting ? 'BEGIN ISOLATION LEVEL REPEATABLE READ' : 'BEGIN';
  await start(target, !writing && !keyed ? targetBegin + ' READ ONLY' : targetBegin, check);
  return lockLatest && skipExisting;
}

/** 检查两端声明后按映射顺序投影。目标可有额外字段，由目标默认规则和约束处理。 */
async function planTransfer(source: PostgresConnection, target: PostgresConnection, input: PostgresTableTransferInput,
  check: () => void, writing: boolean, batchTargets?: ReadonlySet<string>, lockSkipRange = false) {
  const mode = input.mode ?? 'append', keyed = postgresTableTransferUsesKey(mode);
  const copiesData = mode !== 'create-structure';
  const creating = postgresTableTransferCreatesTable(mode);
  const writes = { insert: copiesData && mode !== 'update-existing', update: mode === 'merge' || mode === 'update-existing', delete: mode === 'replace' };
  const left = await relation(source, input.source.table, undefined, 'ACCESS SHARE', creating);
  // 保持 row_security=off 的完整性检查语义。受策略限制的账号只能在新建方式复制结构。
  if (copiesData && left.rowSecurityActive) throw Error('当前来源账号受行级安全策略限制，无法读取完整传输范围');
  check();
  let destination: Awaited<ReturnType<typeof relation>> | undefined;
  const creation = creating
    ? await preparePostgresTransferCreate(source, target, left.sql, left.oid, input.target.table, copiesData, check,
      { tablePairs: input.tablePairs, batchTargets }) : undefined;
  if (!creation) {
    const right = await relation(target, input.target.table, writes);
    if (source.database === target.database && left.sql === right.sql) await assertDistinctPostgresRelations(source, target);
    // 使用 READ COMMITTED 的批次里，仅补入的表也须通过写锁冻结匹配范围。
    destination = writing ? await relation(target, input.target.table, writes,
      writes.update || writes.delete || (mode === 'skip-existing' && lockSkipRange) ? 'SHARE ROW EXCLUSIVE' : 'ROW EXCLUSIVE') : right;
  }
  check();
  const targetSql = destination?.sql ?? input.target.table;
  const targetRange = destination ? relationRange(destination) : 'ONLY ' + targetSql;
  const mapping = input.mapping ?? left.columns.map(({ name }) => ({ source: name, target: name, key: false }));
  const sourceColumns = mappedColumns(left.columns, mapping, 'source');
  const targetColumns = destination ? mappedColumns(destination.columns, mapping, 'target') : sourceColumns;
  const leftTypes = new Set(left.syncColumns), rightTypes = destination ? new Set(destination.syncColumns) : leftTypes;
  const [leftEnums, rightEnums] = await Promise.all([
    creation?.enumColumns ?? readPostgresTransferEnumColumns(source, left.oid),
    destination ? readPostgresTransferEnumColumns(target, destination.oid) : undefined,
  ]);
  check();
  const verifiedEnumTypes = new Set<string>();
  const columns = sourceColumns.map((column, index) => {
    const match = targetColumns[index];
    const sourceEnum = leftEnums.get(column.name), targetEnum = rightEnums?.get(match.name);
    if (copiesData && (sourceEnum || targetEnum)) {
      if (destination && !compatiblePostgresTransferEnums(sourceEnum, targetEnum))
        throw Error('映射字段的枚举名称、成员顺序或数组类型不兼容：' + column.name + ' → ' + match.name);
      if (targetEnum) verifiedEnumTypes.add(targetEnum.typeOid);
    } else if (copiesData && (match.type !== column.type || !leftTypes.has(column.name) || !rightTypes.has(match.name))) {
      throw Error('映射字段需要同声明类型的内置字段或兼容枚举：' + column.name + ' → ' + match.name);
    }
    return { name: match.name, source: column.name, type: match.type, generated: match.generated && !match.identityAlways };
  });
  const names = columns.map(column => quote(column.name)).join(', ');
  const sourceNames = columns.map(column => quote(column.source)).join(', ');
  const writable = columns.filter(column => !column.generated).map(column => quote(column.name)).join(', ');
  if (writes.insert && !writable) throw Error('目标表没有可写入的对应字段');
  const merge = keyed && destination
    ? await prepareKeyed(target, destination, targetColumns, mappedKeyNames(mapping, 'target'), mode, writes, [...verifiedEnumTypes]) : undefined;
  const condition = transferCondition(left, input.sourceFilter, '来源');
  // 原读事务可保留快照式权限。并发接入的新分区不进入已核对的叶分区集合。
  const leafCondition = left.partitions && (left.partitions.leaves.length
    ? `tableoid IN (${left.partitions.leaves.map(oid => oid + '::oid').join(', ')})` : 'false');
  const sourceCondition = leafCondition ? [condition && '(' + condition + ')', leafCondition].filter(Boolean).join(' AND ') : condition;
  const sourceScope = `FROM ${relationRange(left)}` + (sourceCondition ? ' WHERE ' + sourceCondition : '');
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
  WHERE NOT EXISTS (SELECT 1 FROM ${targetRange} AS destination WHERE ${merge.match})` : undefined;
  const insert = writes.insert ? `INSERT INTO ${targetSql} (${writable}) OVERRIDING SYSTEM VALUE SELECT ${writable} FROM ${incoming ? 'incoming' : stage}` : undefined;
  const enumSql = creation ? postgresTransferEnumSql(creation.enumPlans, [targetSql, ...creation.partitionBindings.map(part => part.target)]) : [];
  const sql = [...enumSql, ...(creation?.beforeData ?? []), merge?.update, replacement?.deleteSql,
    insert && (incoming ? `WITH incoming AS MATERIALIZED (${incoming})\n` : '') + insert,
    ...(creation?.afterData ?? []), ...(creation?.foreignSql ?? []), ...(creation?.triggerSql ?? []), ...(rows ? creation?.advance ?? [] : []),
    ...(creation?.policySql ?? [])]
    .filter(Boolean).join(';\n\n');
  const targetEnumStamp = JSON.stringify([...(rightEnums ?? [])]);
  return { columns, rows, names, sourceNames, sourceScope, sourceOid: left.oid, target: targetSql, targetRange, confirmation: input.target.database + '.' + targetSql,
    stamp: JSON.stringify([left.stamp, destination?.stamp, merge?.id, creation?.stamp, [...leftEnums], targetEnumStamp]), sourceVersion: sourceVersion?.stamp,
    sql, insert, incoming, merge, mode, replacement, creation, enumSql, async verifyExistingEnums() {
      if (!destination || !rightEnums?.size) return;
      const current = await readPostgresTransferEnumColumns(target, destination.oid);
      if (JSON.stringify([...current]) !== targetEnumStamp) throw Error('目标枚举定义或身份已变化，整批未提交');
    } };
}

export async function preparePostgresTransfer(source: PostgresConnection, target: PostgresConnection, input: PostgresTableTransferInput, check: () => void, writing: boolean) {
  const lockSkipRange = await beginTransfer(source, target, [{ table: input.target.table, mode: input.mode ?? 'append' }], check, writing);
  const plan = await planTransfer(source, target, input.parentPairs
    ? { ...input, tablePairs: [...(input.tablePairs ?? []), ...input.parentPairs] } : input, check, writing, undefined, lockSkipRange);
  if (plan.creation) validateTransferParents(input.parentPairs, [plan.creation.referencedParents]);
  return plan;
}

/** 复用方案时目录可能已变化，所有显式配对仍须是当前所选来源表的外键依赖。 */
function validateTransferParents(pairs: readonly PostgresStructureTablePair[] | undefined, references: readonly ReadonlySet<string>[]) {
  for (const pair of pairs ?? []) {
    const source = postgresStructureTableName(pair.source);
    if (!references.some(parents => parents.has(source))) throw Error('所选来源表已没有此外键父表：' + source);
  }
}

type TransferPlan = Awaited<ReturnType<typeof planTransfer>>;
type StreamBudget = { remaining: number };
const createStageSql = (plan: TransferPlan) => `CREATE TEMP TABLE "dbark_transfer_rows" ON COMMIT DROP AS SELECT ${plan.names} FROM ONLY ${plan.target} WITH NO DATA`;
const receiveStageSql = (plan: TransferPlan) => `COPY ${stage} (${plan.names}) FROM STDIN WITH (FORMAT text, ENCODING 'UTF8')`;
const sendStageSql = (plan: TransferPlan) => `COPY (SELECT ${plan.sourceNames} ${plan.sourceScope}) TO STDOUT WITH (FORMAT text, ENCODING 'UTF8')`;
const dropStageSql = `DROP TABLE ${stage}`;
const stagedTransferSql = (plan: TransferPlan) => [createStageSql(plan), '-- 来源会话读取\n' + sendStageSql(plan),
  '-- 目标会话接收\n' + receiveStageSql(plan), plan.merge?.update,
  plan.insert && (plan.incoming ? `WITH incoming AS MATERIALIZED (${plan.incoming})\n` : '') + plan.insert, dropStageSql,
].filter((sql): sql is string => sql !== undefined);

/** 流按目标接收速度加背压，先确认两条 COPY 命令退出，再决定目标事务是否提交。 */
async function relay(source: PostgresConnection, target: PostgresConnection, plan: TransferPlan, check: () => void, bytes: StreamBudget) {
  const pipe = new PassThrough({ highWaterMark: 128 * 1024 });
  let failure: unknown;
  const track = (command: Promise<number>) => command.catch(reason => {
    failure ??= reason;
    pipe.destroy();
    throw reason;
  });
  const receive = track(target.copyIn(receiveStageSql(plan), pipe));
  const send = track(source.copyOut(sendStageSql(plan), async chunk => {
    check();
    bytes.remaining -= chunk.length;
    if (bytes.remaining < 0) throw Error('数据传输超过 256 MiB 编码预算');
    await new Promise<void>((resolve, reject) => pipe.write(chunk, error => error ? reject(error) : resolve()));
  }).then(rows => { pipe.end(); return rows; }));
  const [read, written] = await Promise.allSettled([send, receive]);
  if (read.status !== 'fulfilled' || written.status !== 'fulfilled') throw failure ?? Error('PostgreSQL COPY 数据流未完成');
  if (read.value !== plan.rows || written.value !== plan.rows) throw Error('两端 COPY 行数与来源快照不一致');
}

/** 按键预览也使用目标临时表，按目标存储类型、排序规则和唯一性核对实际匹配数。 */
export async function stagePostgresTransfer(source: PostgresConnection, target: PostgresConnection,
  plan: TransferPlan, check: () => void, bytes: StreamBudget = { remaining: limits.bytes }): Promise<FileImportConflictCounts | undefined> {
  await target.query(createStageSql(plan), undefined, budget());
  check();
  await relay(source, target, plan, check, bytes);
  check();
  if (!plan.merge) return;
  await indexPostgresImportStage(target, stage, plan.merge.keys);
  check();
  const result = await target.query(`SELECT pg_catalog.count(*)::text FROM ${stage} AS source
    JOIN ${plan.targetRange} AS destination ON ${plan.merge.match}`, undefined, budget());
  check();
  const value = result.rows[0]?.c0;
  const matched = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
  if (result.truncated || !Number.isSafeInteger(matched) || matched > plan.rows) throw Error('按键传输的匹配行数未完整返回');
  return { inserted: plan.insert ? plan.rows - matched : 0, matchedUpdates: plan.merge.update ? matched : 0,
    skippedExisting: plan.merge.update ? 0 : matched, skippedMissing: plan.insert ? 0 : plan.rows - matched };
}

/** 在目标事务核对实际写入的多重集合，保留重复行、NULL、文本原值和生成列差异。 */
async function verifyInsert(target: PostgresConnection, plan: TransferPlan, rows: number) {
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

async function executeTransferDdl(target: PostgresConnection, statements: string[], check: () => void) {
  for (const sql of statements) {
    await target.query(sql, undefined, budget(), undefined, 'extended');
    check();
  }
}

async function advanceTransferSequences(target: PostgresConnection, plan: TransferPlan, check: () => void) {
  for (const sql of plan.rows ? plan.creation?.advance ?? [] : []) {
    const advanced = await target.query(sql, undefined, budget(), undefined, 'extended');
    if (advanced.truncated || typeof advanced.rows[0]?.c0 !== 'string') throw Error('未能推进新表的独立序列');
    check();
  }
}

async function stageExpectedTransfer(source: PostgresConnection, target: PostgresConnection, plan: TransferPlan,
  expected: FileImportConflictCounts | undefined, check: () => void, bytes?: StreamBudget) {
  const counts = plan.mode === 'create-structure' || (plan.creation && !plan.rows)
    ? undefined : await stagePostgresTransfer(source, target, plan, check, bytes);
  if (JSON.stringify(counts) !== JSON.stringify(expected)) throw Error('预计新增或匹配行数已变化，请重新预览');
  return counts;
}

async function deleteTransferRows(target: PostgresConnection, replacement: NonNullable<TransferPlan['replacement']>, check: () => void) {
  const removed = await target.query(`WITH deleted AS (${replacement.deleteSql} RETURNING 1)
    SELECT pg_catalog.count(*)::text FROM deleted`, undefined, budget());
  if (removed.truncated || removed.rows[0]?.c0 !== String(replacement.deleted)) throw Error('实际删除量与预览不同，整批未提交');
  check();
}

async function writeTransferRows(target: PostgresConnection, plan: TransferPlan, counts: FileImportConflictCounts | undefined, check: () => void) {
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
}

export async function applyPostgresTransfer(source: PostgresConnection, target: PostgresConnection,
  plan: TransferPlan, expected: FileImportConflictCounts | undefined, check: () => void, committing: () => void): Promise<PostgresTableOutcome> {
  if (plan.creation) {
    await target.query("SET LOCAL default_tablespace = ''", undefined, budget());
    await executeTransferDdl(target, plan.enumSql, check);
    await executeTransferDdl(target, plan.creation.beforeData, check);
  }
  const counts = await stageExpectedTransfer(source, target, plan, expected, check);
  if (plan.replacement) await deleteTransferRows(target, plan.replacement, check);
  await writeTransferRows(target, plan, counts, check);
  await plan.verifyExistingEnums();
  if (plan.creation) {
    await executeTransferDdl(target, [...plan.creation.afterData, ...plan.creation.foreignSql, ...plan.creation.triggerSql], check);
    await plan.creation.verify();
    check();
    await advanceTransferSequences(target, plan, check);
    await executeTransferDdl(target, plan.creation.policySql, check);
    await plan.creation.verifyPolicies();
  }
  const success: PostgresTableOutcome = plan.creation ? { outcome: 'committed', affected: plan.rows,
    message: plan.mode === 'create-structure' ? '已确认新建目标空表' : '已确认新建目标表并核对 ' + plan.rows + ' 行' }
    : plan.replacement ? { outcome: 'committed', affected: plan.replacement.deleted + plan.rows,
      message: '已确认替换。' + text.replacementRows(plan.replacement.deleted, plan.rows) }
    : counts ? { outcome: 'committed', affected: counts.inserted + counts.matchedUpdates, conflictCounts: counts,
      message: (plan.mode === 'merge' ? '已确认合并。' : '已确认传输。') + text.counts(counts) }
    : { outcome: 'committed', affected: plan.rows, message: '已确认追加并核对 ' + plan.rows + ' 行' };
  return commitTransfer(source, target, check, committing, success);
}

async function commitTransfer(source: PostgresConnection, target: PostgresConnection, check: () => void, committing: () => void,
  success: PostgresTableOutcome): Promise<PostgresTableOutcome> {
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
      if (committed.postgresCommand === 'COMMIT') return success;
      if (committed.postgresCommand === 'ROLLBACK') return { outcome: 'rolledBack', affected: 0, message: '目标事务已回滚' };
    }
  } catch { /* COMMIT 已发送。连接异常时由目标回读确定最终状态。 */ }
  return { outcome: 'unknown', affected: 0, message: '未取得完整提交回执，请先核对目标数据' };
}

type BatchPlan = Pick<PostgresTableTransferBatchPreview, 'tables' | 'views' | 'sql'> & {
  rows: number; stamp: string;
  apply(committing: () => void, counts?: readonly (FileImportConflictCounts | undefined)[]): Promise<PostgresTableOutcome>;
};

/** 全批使用同一个来源快照和目标事务。已有表共用单表暂存、写入和核对逻辑。 */
export async function preparePostgresTransferBatch(source: PostgresConnection, target: PostgresConnection, input: PostgresTableTransferBatchInput,
  check: () => void, writing: boolean): Promise<BatchPlan> {
  const targets = input.tables.map(({ target: table, mode }) => ({ table, mode: mode ?? input.mode }));
  const lockSkipRange = await beginTransfer(source, target, targets, check, writing);
  if (!postgresTableTransferCreatesTable(input.mode)) return prepareExistingTransferBatch(source, target, input, check, writing, lockSkipRange);

  // 先核对目标关系命名空间，再按建表、数据、键和外键分段。
  const tablePairs = input.tables.map(({ source, target }) => ({ source, target }));
  const batchTargets = new Set(tablePairs.map(pair => pair.target));
  const foreignPairs = [...(input.tablePairs ?? []), ...(input.parentPairs ?? []), ...tablePairs];
  const occupied = new Set<string>();
  const plans: (TransferPlan & { creation: NonNullable<TransferPlan['creation']> })[] = [];
  let rows = 0;
  for (const entry of input.tables) {
    const plan = await planTransfer(source, target, { taskId: input.taskId, mode: input.mode,
      source: { ...input.source, table: entry.source }, target: { ...input.target, table: entry.target }, sourceFilter: entry.sourceFilter, tablePairs: foreignPairs,
    }, check, writing, batchTargets);
    if (!plan.creation) throw Error('批量传输缺少目标建表定义');
    for (const name of plan.creation.relations) {
      if (occupied.has(name)) throw Error('批内目标表、索引或序列名称冲突 ' + name);
      occupied.add(name);
    }
    rows += plan.rows;
    if (rows > limits.rows) throw Error('同一批次最多传输 100,000 行');
    plans.push({ ...plan, creation: plan.creation });
  }
  validateTransferParents(input.parentPairs, plans.map(plan => plan.creation.referencedParents));
  const enumPlans = plans.flatMap(plan => plan.creation.enumPlans);
  const partitionBindings = collectPostgresTransferPartitions(plans.map(plan => plan.creation));
  const enumSql = postgresTransferEnumSql(enumPlans, [...tablePairs, ...partitionBindings, ...(input.views ?? [])].map(pair => pair.target));
  // 视图沿用结构比较的依赖解析。待建表和父视图须在本事务可见后才创建并回读。
  const views = await preparePostgresStructureViews(source, target, {
    source: input.source, target: input.target,
    views: input.views?.map(view => ({ ...view, create: true, selected: ['create'] })),
  }, postgresStructurePairBindings([...foreignPairs, ...partitionBindings]),
  [...plans.map(({ sourceOid, target }) => ({ sourceOid, target })), ...partitionBindings], occupied, writing, check, enumPlans);
  const ddl = (phase: 'beforeData' | 'afterData' | 'foreignSql' | 'triggerSql' | 'policySql') => plans.flatMap(plan => plan.creation[phase]);
  const sql = [...enumSql, ...ddl('beforeData'), ...plans.flatMap(plan => plan.rows ? stagedTransferSql(plan) : []),
    ...ddl('afterData'), ...ddl('foreignSql'), ...ddl('triggerSql'), ...plans.flatMap(plan => plan.rows ? plan.creation.advance : []),
    ...ddl('policySql'), ...views.flatMap(({ plan }) => plan.sql)].join(';\n\n');
  if (Buffer.byteLength(sql) > postgresTableTransferBatchLimits.sqlBytes) throw Error('批量传输预览超过 2 MiB，请缩小批次');
  return { rows, stamp: JSON.stringify([plans.map(plan => [plan.stamp, plan.rows]), views.map(({ plan }) => plan.stamp)]), sql,
    tables: plans.map((plan, index) => ({ ...tablePairs[index], rows: plan.rows })),
    ...(views.length ? { views: views.map(({ view, plan }) => ({ source: view.source, target: view.target, mappedRelations: plan.mappedRelations })) } : {}),
    async apply(committing: () => void) {
      await target.query("SET LOCAL default_tablespace = ''", undefined, budget());
      await executeTransferDdl(target, enumSql, check);
      await executeTransferDdl(target, ddl('beforeData'), check);
      const bytes = { remaining: limits.bytes };
      for (const plan of plans) {
        if (!plan.rows) continue;
        await stagePostgresTransfer(source, target, plan, check, bytes);
        await verifyInsert(target, plan, plan.rows);
        check();
        await target.query(dropStageSql, undefined, budget());
      }
      await executeTransferDdl(target, ddl('afterData'), check);
      await executeTransferDdl(target, ddl('foreignSql'), check);
      await executeTransferDdl(target, ddl('triggerSql'), check);
      for (const plan of plans) {
        await plan.creation.verify();
        check();
        await advanceTransferSequences(target, plan, check);
      }
      await executeTransferDdl(target, ddl('policySql'), check);
      for (const { creation } of plans) await creation.verifyPolicies();
      for (const { plan } of views) await plan.apply();
      const objects = plans.length + (input.mode === 'create-structure' ? ' 张目标空表' : ' 张目标表') +
        (views.length ? `和 ${views.length} 个视图` : '');
      return commitTransfer(source, target, check, committing, { outcome: 'committed', affected: rows,
        message: '已确认新建 ' + objects + (input.mode === 'create-structure' ? '' : `并核对 ${rows} 行`) });
    },
  };
}

async function prepareExistingTransferBatch(source: PostgresConnection, target: PostgresConnection, input: PostgresTableTransferBatchInput,
  check: () => void, writing: boolean, lockSkipRange: boolean): Promise<BatchPlan> {
  const plans: TransferPlan[] = [];
  let rows = 0, deleted = 0;
  // 按目标限定名固定锁顺序。数据仍按用户在预览中看到的表顺序写入。
  for (const [index, entry] of [...input.tables.entries()].sort(([, a], [, b]) => a.target < b.target ? -1 : 1)) {
    const plan = await planTransfer(source, target, { taskId: input.taskId, mode: entry.mode ?? input.mode,
      source: { ...input.source, table: entry.source }, target: { ...input.target, table: entry.target },
      sourceFilter: entry.sourceFilter, mapping: entry.mapping, replacement: entry.replacement,
    }, check, writing, undefined, lockSkipRange);
    rows += plan.rows;
    deleted += plan.replacement?.deleted ?? 0;
    if (rows > limits.rows || deleted > limits.rows) throw Error('同一批次最多读取 100,000 行、删除 100,000 行');
    plans[index] = plan;
  }
  const deletions = [...plans].reverse().flatMap(plan => plan.replacement ? [plan.replacement] : []);
  const sql = [...deletions.map(replacement => replacement.deleteSql), ...plans.flatMap(stagedTransferSql)].join(';\n\n');
  if (Buffer.byteLength(sql) > postgresTableTransferBatchLimits.sqlBytes) throw Error('批量传输预览超过 2 MiB，请缩小批次');
  const tables: BatchPlan['tables'] = [];
  const previewBytes = { remaining: limits.bytes };
  for (const [index, plan] of plans.entries()) {
    const counts = !writing && plan.merge ? await stagePostgresTransfer(source, target, plan, check, previewBytes) : undefined;
    if (counts) {
      await target.query(dropStageSql, undefined, budget());
      check();
    }
    const entry = input.tables[index];
    tables.push({ source: entry.source, target: plan.target, rows: plan.rows, ...(entry.mode ? { mode: entry.mode } : {}),
      ...(plan.merge && counts ? { merge: { key: plan.merge.name, columns: plan.merge.keys, counts } } : {}),
      ...(plan.replacement ? { replacement: { deleted: plan.replacement.deleted } } : {}),
    });
  }
  return { rows, stamp: JSON.stringify(plans.map(plan => [plan.mode, plan.stamp, plan.rows, plan.sourceVersion, plan.replacement?.stamp])), sql, tables,
    async apply(committing, expected) {
      // 先逆序移除子表范围，再按清单写入父表和子表。提交前由 PostgreSQL 核对延迟约束。
      for (const replacement of deletions) await deleteTransferRows(target, replacement, check);
      const bytes = { remaining: limits.bytes };
      let affected = deleted;
      for (const [index, plan] of plans.entries()) {
        const counts = await stageExpectedTransfer(source, target, plan, expected?.[index], check, bytes);
        await writeTransferRows(target, plan, counts, check);
        await target.query(dropStageSql, undefined, budget());
        check();
        affected += counts ? counts.inserted + counts.matchedUpdates : plan.rows;
      }
      for (const plan of plans) await plan.verifyExistingEnums();
      return commitTransfer(source, target, check, committing, { outcome: 'committed', affected,
        message: `已确认传输 ${plans.length} 张目标表，写入 ${affected - deleted} 行` + (deleted ? `，删除 ${deleted} 行` : '') });
    },
  };
}
