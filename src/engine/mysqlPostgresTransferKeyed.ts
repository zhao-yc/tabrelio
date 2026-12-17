import type { FileImportConflictCounts } from '../shared/fileImportConflict';
import type { DataSyncSqlReviewStatement } from '../shared/dataSyncSqlReviewText';
import { isPostgresImportUpdateColumn, type PostgresTableColumn } from '../shared/postgresTable';
import type { MysqlPostgresKeyMode } from '../shared/postgresMysqlTransfer';
import { postgresIdentifier as quote } from '../shared/postgresSql';
import type { CrossSyncUpdate } from './crossEngineCompareSync';
import type { TransferValues } from './mysqlDataTransfer';
import { mysqlPostgresCopyLine, mysqlPostgresProof, mysqlPostgresVerifyRowsSql, stageMysqlPostgresInput, verifyMysqlPostgresRows,
  type MysqlPostgresField } from './mysqlPostgresTransferRows';
import type { PostgresConnection } from './postgres/connection';
import { createPostgresImportStage, indexPostgresImportStage, readPostgresImportKeyDetails } from './postgres/importConflict';
import type { readPostgresTransferRelation } from './postgres/tableTransfer';

const budget = () => ({ rows: 1, bytes: 4096 });
const nativeDeleteKeyCasts = new Set(['pg_catalog.text', 'pg_catalog.bytea', 'pg_catalog.uuid', 'pg_catalog.int2', 'pg_catalog.int4', 'pg_catalog.int8',
  'pg_catalog.numeric', 'pg_catalog.bool', 'pg_catalog.date', 'pg_catalog.timestamp', 'pg_catalog.timestamptz', 'pg_catalog.time', 'pg_catalog.interval']);

export interface MysqlPostgresKeyPlan {
  id: string; name: string; keys: string[]; mode: MysqlPostgresKeyMode; range: string;
  columns: PostgresTableColumn[]; updates: string[]; required?: string; collations: ReadonlyMap<string, string>;
}

export interface MysqlPostgresKeyEvidence {
  stamp: string;
  counts: FileImportConflictCounts;
}

/** 使用目标目录确认键的比较规则，并沿用 PostgreSQL 导入对可更新列的约束。 */
export async function prepareMysqlPostgresKey(connection: PostgresConnection,
  relation: Awaited<ReturnType<typeof readPostgresTransferRelation>>, columns: PostgresTableColumn[], mode: MysqlPostgresKeyMode,
  selection: { name: string; columns: string[] } | undefined, required: string | undefined,
  compareKey?: string[], deleteOnly = false, enumOids: readonly string[] = []): Promise<MysqlPostgresKeyPlan> {
  const keys = compareKey ?? selection?.columns ?? relation.keys;
  if (!keys.length || keys.some(name => !columns.some(column => column.name === name)))
    throw Error('请选择目标的完整匹配键，并映射键的全部字段');
  const selected = new Set(columns.filter(column => keys.includes(column.name)).map(column => column.key));
  const allowed = await readPostgresImportKeyDetails(connection, relation,
    deleteOnly ? 'DELETE' : mode === 'skip-existing' ? 'INSERT' : 'UPDATE', enumOids);
  const key = allowed.find(candidate => (!selection || candidate.name === selection.name) &&
    candidate.columns.length === selected.size && candidate.columns.every(column => selected.has(column)));
  if (!key) throw Error('按键传输需要当前写入方式允许的完整、非空、立即生效的唯一键');
  const updates = mode === 'skip-existing' ? [] : columns.filter(column => isPostgresImportUpdateColumn(column, key)).map(column => column.name);
  if (mode === 'update-existing' && !updates.length) throw Error('仅更新需要至少一个可更新的已映射非键字段');
  return { id: key.id, name: key.name, keys, columns, mode, updates, required, collations: key.collations,
    range: (relation.kind === 'p' ? '' : 'ONLY ') + relation.sql };
}

const selectedKeys = 'pg_catalog.jsonb_array_elements($1::pg_catalog.jsonb) AS selected(encoded)';

/** 匹配目标比较流中的原值。原生条件负责定位，字节相等负责认定记录身份。 */
export function postgresSyncKeyPredicate(fields: readonly MysqlPostgresField[], collations?: ReadonlyMap<string, string>) {
  return fields.flatMap((field, slot) => {
    const raw = `pg_catalog.decode(selected.encoded ->> ${slot}, 'hex')`;
    const proof = `pg_catalog.convert_to((${field.actual('destination')}), 'UTF8') = ${raw}`;
    // 原生等值条件允许规划器使用目标唯一索引。原字节条件仍负责最终认定记录身份。
    // 只为能从比较输出无损读回的类型添加原生候选条件。
    if (!field.enumType && !nativeDeleteKeyCasts.has(field.cast)) return [proof];
    const collation = collations?.get(field.target);
    const typed = `pg_catalog.convert_from(${raw}, 'UTF8')::${field.cast}` + (collation ? ' COLLATE ' + collation : '');
    return [`destination.${quote(field.target)} OPERATOR(pg_catalog.=) (${typed})`, proof];
  }).join(' AND ');
}

/** 预检和删除使用相同的键条件及原始字节参数。 */
export async function prepareMysqlPostgresSyncDelete(connection: PostgresConnection, plan: MysqlPostgresKeyPlan,
  fields: MysqlPostgresField[], rows: TransferValues[], check: () => void) {
  const indexes = plan.keys.map(name => fields.findIndex(field => field.target === name));
  const keys = rows.map(row => indexes.map(index => row[index]));
  const predicate = postgresSyncKeyPredicate(indexes.map(index => fields[index]), plan.collations);
  const params = [JSON.stringify(keys)];
  const target = plan.range + ' AS destination';
  check();
  const found = await connection.query(`SELECT pg_catalog.count(*) FROM ${target} JOIN ${selectedKeys} ON ${predicate}`, params, budget());
  if (found.truncated || found.rows[0]?.c0 !== String(rows.length)) throw Error('待删除记录的原始匹配键已变化，请重新核对');
  const sql = `WITH deleted AS (
      DELETE FROM ${target} USING ${selectedKeys} WHERE ${predicate} RETURNING 1
    ) SELECT pg_catalog.count(*) FROM deleted`;
  return { statement: { sql, parameters: params }, async write() {
    check();
    const deleted = await connection.query(sql, params, budget());
    if (deleted.truncated || deleted.rows[0]?.c0 !== String(rows.length)) throw Error('实际删除记录数与同步预览不一致');
  } };
}

/** 以带目标类型及排序规则的临时主键拒绝重复或 NULL，再绑定匹配目标的行版本。 */
export async function stageMysqlPostgresKeyed(connection: PostgresConnection, slot: number, target: string, plan: MysqlPostgresKeyPlan,
  fields: MysqlPostgresField[], batches: AsyncIterable<TransferValues[]>, rows: number, check: () => void,
  sync?: { updates: CrossSyncUpdate[]; reviewRows?: TransferValues[] }) {
  const reviewRows = sync?.reviewRows;
  const raw = await stageMysqlPostgresInput(connection, slot, fields, batches, rows, check);
  const preparation: DataSyncSqlReviewStatement[] = reviewRows ? [
    { sql: raw.create, parameters: [] }, { sql: raw.copy, parameters: [], copyText: reviewRows.map(row => mysqlPostgresCopyLine(fields, row)) },
  ] : [];
  const stage = await createPostgresImportStage(connection, plan.range, plan.columns,
    reviewRows && (sql => preparation.push({ sql, parameters: [] })));
  const names = fields.map(field => quote(field.target));
  const convertStage = `INSERT INTO ${stage} (${names.join(', ')}) SELECT ${raw.values} FROM ${raw.stage}`;
  await connection.query(convertStage, undefined, budget());
  if (reviewRows) preparation.push({ sql: convertStage, parameters: [] });
  await verifyMysqlPostgresRows(connection, `SELECT ${mysqlPostgresProof(fields)} FROM ${stage}`, raw.wanted, rows);
  await connection.query('DROP TABLE ' + raw.stage, undefined, budget());
  try { await indexPostgresImportStage(connection, stage, plan.keys); }
  catch (error) {
    const state = (error as { postgresSqlState?: string }).postgresSqlState;
    if (state === '23502' || state === '23505') throw Error('来源匹配键不能包含空值或按目标规则等价的重复值');
    throw error;
  }
  check();
  const match = plan.keys.map(name => `destination.${quote(name)} OPERATOR(pg_catalog.=) source.${quote(name)}`).join(' AND ');
  const scope = `SELECT pg_catalog.count(*) AS matched, pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(COALESCE(
      pg_catalog.string_agg(destination.tableoid::text || '/' || destination.ctid::text || '/' || destination.xmin::text,
        ',' ORDER BY destination.tableoid, destination.ctid), ''), 'UTF8')), 'hex') AS stamp
    FROM ${stage} AS source JOIN ${plan.range} AS destination ON ${match}`;
  const result = await connection.query(scope, undefined, budget());
  const row = result.rows[0], matched = Number(row?.c0);
  if (result.truncated || typeof row?.c0 !== 'string' || !/^\d+$/.test(row.c0) || !Number.isSafeInteger(matched) || matched > rows ||
    typeof row.c1 !== 'string' || !/^[a-f0-9]{64}$/.test(row.c1)) throw Error('无法核对 PostgreSQL 目标匹配记录');
  const counts: FileImportConflictCounts = {
    inserted: plan.mode === 'update-existing' ? 0 : rows - matched,
    matchedUpdates: plan.updates.length ? matched : 0,
    skippedExisting: plan.updates.length ? 0 : matched,
    skippedMissing: plan.mode === 'update-existing' ? rows - matched : 0,
  };
  if (counts.inserted && plan.required) throw Error('目标表需要新增记录，但字段「' + plan.required + '」没有默认值，请补充映射');
  const evidence: MysqlPostgresKeyEvidence = { stamp: row.c1, counts };
  // 普通表仅补入可使用只有 SELECT 和 INSERT 的账号。在真正插入的同一语句快照内再次核对匹配范围。
  const matchGate = plan.mode === 'skip-existing' ? `(SELECT matched = ${matched} AND stamp = '${evidence.stamp}' FROM (${scope}) AS current_scope)` : undefined;
  const selected = sync?.updates;
  const keyFields = selected?.length ? plan.keys.map(name => fields.find(field => field.target === name)!) : [];
  const update = (projection: MysqlPostgresField[], expected: number, keys?: TransferValues[], preserveRest = false) => {
    const assignments = projection.map(field => `${quote(field.target)} = source.${quote(field.target)}`).join(', ');
    // 先保存这批键的目标旧值，避免把未选字段按来源类型转换或在回读时误作需要覆盖。
    const retained = preserveRest ? fields.filter(field => !projection.includes(field)) : [];
    const oldColumns = retained.map((field, slot) => `${mysqlPostgresProof([field], 'destination')} AS v${slot}`);
    const predicate = keys ? postgresSyncKeyPredicate(keyFields, plan.collations) : undefined;
    const before = retained.length ? `preserved AS MATERIALIZED (SELECT selected.encoded, ${oldColumns.join(', ')}
        FROM ${plan.range} AS destination JOIN ${selectedKeys} ON ${predicate}), ` : '';
    const verified = keys ? fields : projection;
    const equal = verified.map(field => {
      const position = retained.indexOf(field);
      const value = position < 0 ? mysqlPostgresProof([field], 'source') : `selected.v${position}`;
      return `(${mysqlPostgresProof([field], 'destination')} IS NOT DISTINCT FROM ${value})`;
    }).join(' AND ');
    const bound = keys ? `, ${before ? 'preserved AS selected' : selectedKeys} WHERE ${match} AND ${predicate}` : ` WHERE ${match}`;
    return { sql: `WITH ${before}written AS (
        UPDATE ${plan.range} AS destination SET ${assignments} FROM ${stage} AS source${bound}
        RETURNING (${equal}) AS verified
      ) SELECT pg_catalog.count(*), pg_catalog.count(*) FILTER (WHERE verified) FROM written`, parameters: keys ? [JSON.stringify(keys)] : [], expected };
  };
  const updateStatements = !counts.matchedUpdates ? [] : selected
    ? selected.map(group => update(group.fields.map(index => fields[index]), group.records.length,
      group.records.map(record => record.targetKey), group.records.some(record => record.preserved)))
    : [update(fields.filter(field => plan.updates.includes(field.target)), counts.matchedUpdates)];
  // 同一语句的插入和期望投影读取同一目标快照。更新已匹配行时保留匹配键。
  const missing = `FROM ${stage} AS source WHERE NOT EXISTS (SELECT FROM ${plan.range} AS destination WHERE ${match})`;
  const insert = `INSERT INTO ${target} (${names.join(', ')}) OVERRIDING SYSTEM VALUE
        SELECT ${names.map(name => 'source.' + name).join(', ')} ${missing}${matchGate ? ' AND (TABLE match_gate)' : ''} RETURNING ${mysqlPostgresProof(fields)}`;
  const wanted = `SELECT ${mysqlPostgresProof(fields, 'source')} ${missing}`;
  const review: DataSyncSqlReviewStatement[] = [];
  if (reviewRows) review.push(...updateStatements.map(({ sql, parameters }) => ({ sql, parameters })));
  if (reviewRows && counts.inserted) review.push({ sql: mysqlPostgresVerifyRowsSql(insert, wanted, { matchGate }), parameters: [] });
  return { evidence, review, preparation, async write() {
    check();
    for (const { sql, parameters, expected } of updateStatements) {
      check();
      const updated = await connection.query(sql, parameters, budget());
      if (updated.truncated || updated.rows[0]?.c0 !== String(expected) || updated.rows[0]?.c1 !== String(expected))
        throw Error('目标实际更新的字段值或行数与来源不一致');
    }
    if (counts.inserted) {
      check();
      await verifyMysqlPostgresRows(connection, insert, wanted, counts.inserted, { matchGate });
    } else if (matchGate) {
      const current = await connection.query('SELECT ' + matchGate, undefined, budget());
      if (current.truncated || current.rows[0]?.c0 !== 't') throw Error('目标匹配记录已变化，请重新预览');
    }
    await connection.query('DROP TABLE ' + stage, undefined, budget());
  } };
}
