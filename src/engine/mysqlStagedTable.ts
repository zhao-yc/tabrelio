import { randomUUID } from 'node:crypto';
import type { ResultSetHeader } from 'mysql2';
import { mysqlStagedDecimal, mysqlStagedTableApplySchema, mysqlStagedTableLimits, mysqlStagedTablePreviewSchema,
  type MysqlStagedTableInput, type MysqlStagedTablePreview, type MysqlStagedTableResult, type MysqlStagedTableTarget } from '../shared/mysqlStagedTable';
import { tableCreateConfirmation } from '../shared/tableCreate';
import { identifier, qualified } from './sql';
import { structureTaskQuery as query, type StructureTaskContext } from './structureDefinition';
import { requireInnoDbStrictMode } from './schemaCompareRowFormat';

interface Ports {
  run<T>(target: MysqlStagedTableTarget, taskId: string, action: (context: StructureTaskContext) => Promise<T>, protect?: () => boolean): Promise<T>;
}
interface Plan { draft: MysqlStagedTableInput; stamp: string; expires: number; revision: number; owner: string; }
const destinationExists = '目标库已有同名表或视图';
const encoding = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin';
const typeSql = { bigint: 'BIGINT', double: 'DOUBLE', text: 'LONGTEXT', binary: 'LONGBLOB', 'typed-json': 'LONGTEXT' } as const;
const hexTypes = new Set(['text', 'binary', 'typed-json']);

/** 预览只读取服务器事实。确认时重新比对所选库和会话条件。 */
async function preflight(context: StructureTaskContext, target: MysqlStagedTableTarget) {
  const { version, dialect } = context.managed.status;
  const parts = version.replace(/^5\.5\.5-/, '').match(/^(\d+)\.(\d+)\.(\d+)/)?.slice(1).map(Number);
  const number = parts ? parts[0] * 10000 + parts[1] * 100 + parts[2] : 0;
  if (number < (dialect === 'mysql' ? 80021 : 100601)) throw Error('暂存新表需要 MySQL 8.0.21 或 MariaDB 10.6.1 及以上');
  const read = await query<{ host: string; server: string; port: string; account: string; binaryLogging: string; logSession: string;
    format: string; identifierCase: string; mode: string; connectionId: string }[]>(context, `SELECT @@hostname AS host, @@server_id AS server,
      @@port AS port, CURRENT_USER() AS account, @@global.log_bin AS binaryLogging, @@session.sql_log_bin AS logSession,
      @@session.binlog_format AS format, @@lower_case_table_names AS identifierCase, @@session.sql_mode AS mode, CONNECTION_ID() AS connectionId`);
  const server = read.rows[0];
  if (!server || Number(server.connectionId) !== context.managed.connection.threadId || !/^[A-Z0-9_,]*$/.test(server.mode) ||
      ![0, 1, 2].includes(Number(server.identifierCase))) throw Error('无法核对目标服务器和 SQL 模式');
  if (dialect === 'mysql' && Number(server.binaryLogging) && Number(server.logSession) && server.format !== 'ROW')
    throw Error('MySQL 启用二进制日志时，暂存新表需要 ROW 日志格式');
  const primary = await query<{ Value: string }[]>(context, "SHOW SESSION VARIABLES WHERE Variable_name IN ('sql_require_primary_key','sql_generate_invisible_primary_key')");
  if (primary.rows.some(row => /^(ON|1)$/i.test(row.Value))) throw Error('目标启用了强制主键或自动隐形主键，请使用带主键的建表设计器');
  const fold = Number(server.identifierCase) !== 0;
  const predicate = (field: string) => fold ? `BINARY LOWER(${field}) = BINARY LOWER(?)` : `BINARY ${field} = BINARY ?`;
  const schemas = await query<{ name: string; collation: string }[]>(context, `SELECT SCHEMA_NAME AS name, DEFAULT_COLLATION_NAME AS collation
    FROM information_schema.SCHEMATA WHERE ${predicate('SCHEMA_NAME')}`, undefined, [target.database]);
  if (schemas.rows.length !== 1 || /^(mysql|sys|performance_schema|information_schema)$/i.test(schemas.rows[0].name))
    throw Error('无法核对原目标用户数据库');
  const objects = await query<unknown[]>(context, `SELECT 1 FROM information_schema.TABLES WHERE ${predicate('TABLE_SCHEMA')}
    AND ${predicate('TABLE_NAME')} LIMIT 1`, undefined, [target.database, target.table]);
  if (objects.rows.length) throw Error(destinationExists);
  const { connectionId: _session, ...facts } = server;
  return { stamp: JSON.stringify([dialect, version, facts, schemas.rows[0]]), mode: server.mode };
}

function compile(draft: MysqlStagedTableInput) {
  const columns = draft.columns.map((field, index) => {
    let type: string;
    if (field.type === 'decimal') {
      const size = mysqlStagedDecimal(draft.rows.map(row => row[index]))!;
      type = `DECIMAL(${size.precision},${size.scale})`;
    } else type = typeSql[field.type];
    return { ...field, sql: identifier(field.name), sqlType: type };
  });
  const names = columns.map(field => field.sql).join(', ');
  const definitions = columns.map(field => field.sql + ' ' + field.sqlType + ' NULL').join(', ');
  const slots = '(' + columns.map(() => '?').join(', ') + ')';
  const insert = (table: string) => `INSERT INTO ${table} (${names}) VALUES\n  ${draft.rows.map(() => slots).join(',\n  ')}`;
  const publish = (target: string, temporary: string) => `CREATE TABLE ${target} (${definitions}) ${encoding}\nAS SELECT ${names} FROM ${temporary}`;
  return { columns, definitions, insert, publish };
}
type Compiled = ReturnType<typeof compile>;

const canonicalDecimal = (value: string) => {
  const parts = value.replace(/^[-+]/, '').split('.');
  const whole = parts[0].replace(/^0+(?=\d)/, ''), fraction = parts[1]?.replace(/0+$/, '');
  return (value.startsWith('-') && (whole !== '0' || fraction) ? '-' : '') + whole + (fraction ? '.' + fraction : '');
};

function expectedCell(value: string | null, type: MysqlStagedTableInput['columns'][number]['type']) {
  if (value === null) return null;
  if (type === 'double') return Number(value);
  if (type === 'bigint' || type === 'decimal') return canonicalDecimal(value);
  return Buffer.from(value, type === 'binary' ? 'base64' : 'utf8').toString('hex').toUpperCase();
}

/** 字段及有界记录多重集合在同一快照核对。保留重复行、空文本、SQL NULL 和字节差异。 */
async function verify(context: StructureTaskContext, table: string, compiled: Compiled, draft: MysqlStagedTableInput) {
  const definition = await query<{ Field: string; Type: string; Null: string; Collation: string | null }[]>(context, `SHOW FULL COLUMNS FROM ${table}`);
  if (definition.rows.length !== compiled.columns.length || compiled.columns.some((field, index) => {
    const actual = definition.rows[index], type = actual.Type.toLowerCase().replace(/^bigint\(\d+\)$/, 'bigint');
    return actual.Field !== field.name || type !== field.sqlType.toLowerCase() || actual.Null !== 'YES' ||
      actual.Collation !== (field.sqlType === 'LONGTEXT' ? 'utf8mb4_bin' : null);
  })) throw Error('新表字段定义读回不一致');
  const sizes = compiled.columns.map(field => `COALESCE(OCTET_LENGTH(${field.sql}),0)`).join(' + ');
  const size = await query<{ n: string; bytes: string }[]>(context, `SELECT COUNT(*) AS n, SUM(r.bytes) AS bytes
    FROM (SELECT ${sizes} AS bytes FROM ${table} LIMIT ${mysqlStagedTableLimits.rows + 1}) r`);
  if (Number(size.rows[0]?.n) !== draft.rows.length || !Number.isFinite(Number(size.rows[0]?.bytes)) ||
    Number(size.rows[0]?.bytes) > mysqlStagedTableLimits.bytes) throw Error('新表记录数量或读回预算不同');
  const expressions = compiled.columns.map((field, index) => {
    const sql = hexTypes.has(field.type) ? `HEX(${field.sql})` : field.type === 'double' ? field.sql : `CAST(${field.sql} AS CHAR CHARACTER SET ascii)`;
    return `${sql} AS c${index}`;
  });
  // 预处理二进制协议保留 DOUBLE 原始有效位。
  const read = await query<Record<string, string | number | null>[]>(context,
    `SELECT ${expressions.join(', ')} FROM ${table} WHERE ?=1 LIMIT ${draft.rows.length + 1}`, undefined, [1]);
  const expected = draft.rows.map(row => JSON.stringify(row.map((value, index) => expectedCell(value, compiled.columns[index].type)))).sort();
  const actual = read.rows.map(row => JSON.stringify(compiled.columns.map((field, index) => {
    const value = row['c' + index];
    return (field.type === 'bigint' || field.type === 'decimal') && typeof value === 'string' ? canonicalDecimal(value) : value;
  }))).sort();
  if (actual.length !== expected.length || actual.some((row, index) => row !== expected[index])) throw Error('新表记录读回不一致');
}

/** 一次性预览绑定原文档、连接修订和有界冻结值。每次确认只向指定目标发布一次。 */
export class MysqlStagedTableTasks {
  private readonly plans = new Map<string, Plan>();
  private pending = 0;
  constructor(private readonly ports: Ports) {}

  release(connectionId: string, token: string, owner: string, revision: number) {
    const plan = this.plans.get(token);
    if (plan?.owner === owner && plan.draft.connectionId === connectionId && plan.revision === revision) this.plans.delete(token);
  }

  async preview(input: unknown, owner: string, revision: number): Promise<MysqlStagedTablePreview> {
    const draft = mysqlStagedTablePreviewSchema.parse(input);
    for (const [id, plan] of this.plans) if (plan.expires <= Date.now()) this.plans.delete(id);
    if (!owner || this.plans.size + this.pending >= 8) throw Error('暂存新表预览已达上限');
    ++this.pending;
    try {
      const { stamp } = await this.ports.run(draft, draft.taskId, context => preflight(context, draft));
      const token = randomUUID(), compiled = compile(draft);
      const { connectionId, database, table } = draft, temporary = qualified(database, '_tabrelio_staged_本次会话');
      this.plans.set(token, { draft, stamp, expires: Date.now() + 300_000, revision, owner });
      return { token, target: { connectionId, database, table }, count: draft.rows.length, statements: [
        `CREATE TEMPORARY TABLE ${temporary} (${compiled.definitions}) ${encoding}`, compiled.insert(temporary),
        compiled.publish(qualified(database, table), temporary),
      ] };
    } finally { --this.pending; }
  }

  async apply(input: unknown, owner: string, revision: number): Promise<MysqlStagedTableResult> {
    const request = mysqlStagedTableApplySchema.parse(input), plan = this.plans.get(request.token);
    if (!plan || plan.owner !== owner || plan.revision !== revision || plan.expires <= Date.now() ||
        plan.draft.connectionId !== request.connectionId) throw Error('暂存新表预览已失效，请重新预览');
    this.plans.delete(request.token);
    const draft = plan.draft, { connectionId, database, table } = draft, target = { connectionId, database, table };
    if (tableCreateConfirmation(target) !== request.confirmation) throw Error('目标库和表确认名称不一致');
    let submitted = false, accepted = false, verified = false, stage = '核对目标数据库失败';
    let message = '';
    try {
      await this.ports.run(target, request.taskId, async context => {
        const before = await preflight(context, target);
        if (before.stamp !== plan.stamp) throw Error('原目标数据库或会话条件已变化，请重新预览');
        const modes = [...new Set([...before.mode.split(',').filter(Boolean), 'STRICT_ALL_TABLES', 'NO_ENGINE_SUBSTITUTION'])].join(',');
        await query(context, 'SET SESSION lock_wait_timeout=10, SESSION sql_mode=?', undefined, [modes]);
        await requireInnoDbStrictMode(context);
        const compiled = compile(draft), tempName = '_tabrelio_stage_' + randomUUID().replaceAll('-', '');
        const temporary = qualified(database, tempName), destination = qualified(database, table);
        stage = '独占会话暂存写入或读回失败，目标未创建';
        const create = await query<ResultSetHeader>(context, `CREATE TEMPORARY TABLE ${temporary} (${compiled.definitions}) ${encoding}`);
        if (create.rows.warningStatus !== 0) throw Error(stage);
        const parameters = draft.rows.flatMap(row => row.map((value, index) => {
          if (value === null) return null;
          const type = draft.columns[index].type;
          return type === 'binary' ? Buffer.from(value, 'base64') : type === 'double' ? Number(value) : value;
        }));
        const insert = await query<ResultSetHeader>(context, compiled.insert(temporary), undefined, parameters);
        if (insert.rows.warningStatus !== 0 || insert.rows.affectedRows !== draft.rows.length) throw Error(stage);
        await verify(context, temporary, compiled, draft);
        // 正式名称只发布一次，取消和收尾都不能重发或删除现有对象。
        stage = '新表发布结果未知，请核对目标表';
        const publish = await query<ResultSetHeader>(context, compiled.publish(destination, temporary), () => { submitted = true; });
        accepted = true;
        if (publish.rows.warningStatus !== 0 || publish.rows.affectedRows !== draft.rows.length) return;
        await query(context, 'SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
        await query(context, 'START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY');
        const engine = await query<{ engine: string }[]>(context, `SELECT ENGINE AS engine FROM information_schema.TABLES
          WHERE TABLE_SCHEMA=? AND TABLE_NAME=? AND TABLE_TYPE='BASE TABLE'`, undefined, [database, table]);
        if (engine.rows.length !== 1 || engine.rows[0].engine !== 'InnoDB') return;
        await verify(context, destination, compiled, draft);
        await query(context, 'ROLLBACK');
        verified = true;
      }, () => submitted);
    } catch (reason) {
      if ((reason as { errno?: number })?.errno === 1050 && submitted && !accepted) { submitted = false; message = destinationExists; }
      else if (!submitted && reason instanceof Error && (reason.message === destinationExists ||
        reason.message === '原目标数据库或会话条件已变化，请重新预览')) message = reason.message;
      else if (verified) message = '已发布并核对新表，独占连接收尾待确认';
    }
    return { target, count: draft.rows.length, verified, outcome: accepted ? 'published' : submitted ? 'unknown' : 'notSent',
      message: message || (verified ? '新表已发布并核对记录' : accepted ? '新表已发布，完整读回待核对' : stage) };
  }
}
