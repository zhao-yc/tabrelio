import { randomBytes, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { mysqlDataTransferLimits } from '../shared/mysqlDataTransfer';
import { mysqlBackupTableName } from '../shared/mysqlDatabaseBackup';
import { sqliteMysqlCreateApplySchema, sqliteMysqlCreatePreviewSchema, type SqliteMysqlCreateInput,
  type SqliteMysqlCreateOutcome } from '../shared/sqliteMysqlTableCreate';
import { sqlitePostgresCreateType, type SqlitePostgresCreatePreview } from '../shared/sqlitePostgresTableCreate';
import { tableCreateConfirmation } from '../shared/tableCreate';
import { transferColumnExpression, type TransferContext } from './mysqlDataTransfer';
import type { MysqlTransferTargetPort } from './mysqlDataTransferTasks';
import { assertVacant, mysqlTransferCreationSql, publishMysqlTransferCreations, targetFacts,
  type CreateTargetFacts, type MysqlTransferCreation } from './mysqlTransferNewTable';
import { identifier } from './sql';
import { readSqliteMysqlRows, type SqliteMysqlSnapshot } from './sqliteMysqlTransferRows';
import { structureTaskQuery } from './structureDefinition';

const types = {
  bigint: { kind: 'BIGINT', bytes: 8 }, 'double precision': { kind: 'DOUBLE', bytes: 8 },
  text: { kind: 'LONGTEXT', bytes: Infinity }, bytea: { kind: 'LONGBLOB', bytes: Infinity },
  json: { kind: 'LONGTEXT', bytes: Infinity },
} as const;
type Facts = { records: unknown; types: unknown; widths: unknown };
interface Plan {
  request: SqliteMysqlCreateInput; blueprint: MysqlTransferCreation; tagged: boolean[]; records: number;
  owner: string; revision: number; expires: number; stamp: string;
}

/** 没有显式主键时检查服务器会否拒绝建表或自动添加未选择的列。 */
async function assertPrimaryPolicy(context: TransferContext, keys: readonly string[]) {
  if (keys.length || context.managed.status.dialect !== 'mysql') return;
  const { rows } = await structureTaskQuery<{ Value: string }[]>(context,
    "SHOW SESSION VARIABLES WHERE Variable_name IN ('sql_require_primary_key', 'sql_generate_invisible_primary_key')");
  if (rows.some(row => /^(ON|1)$/i.test(row.Value))) throw Error('目标服务器要求主键，请先为新表选择主键字段');
}

/** 索引列使用完整值的 VARCHAR／VARBINARY，键宽在目标实际 InnoDB 配置下核对。 */
function compile(request: SqliteMysqlCreateInput, metadata: Facts, target: CreateTargetFacts) {
  const size = request.columns.length;
  const inferred = z.array(sqlitePostgresCreateType).length(size).parse(metadata.types);
  const widths = z.array(z.number().int().min(0).max(3073)).length(size).parse(metadata.widths);
  const records = z.number().int().min(0).max(mysqlDataTransferLimits.rows).parse(metadata.records);
  if (records && request.mode === 'structure') throw Error('仅建表的预览不能包含来源记录');
  const primary = new Set(request.primaryKey);
  const fields = request.columns.map(({ source, name, jsonType }, index) => {
    // JSONB 已在快照读取时解码成文档文本，绑定方式以目标类型为准。
    const type = inferred[index], binary = !jsonType && type === 'bytea', nullable = !primary.has(name), quoted = identifier(name);
    let { kind, bytes }: { kind: string; bytes: number } = types[type];
    if (jsonType) kind = 'JSON';
    let declaration = kind;
    if (!nullable) {
      if (jsonType || type === 'json') throw Error('JSON 字段不能作为 InnoDB 主键');
      if (type === 'text' || binary) {
        const length = records ? Math.max(widths[index], 1) : binary ? 255 : 191;
        kind = binary ? 'VARBINARY' : 'VARCHAR';
        declaration = kind + '(' + length + ')';
        bytes = length * (binary ? 1 : 4);
      }
    }
    return { source, nullable, width: bytes, sql: quoted + ' ' + declaration + (nullable ? ' NULL' : ' NOT NULL'),
      column: { name, type: declaration, typeName: kind, binary, allowsOmission: nullable,
        expression: transferColumnExpression(quoted, kind, binary), typeSignature: declaration } };
  });
  if (fields.reduce((total, field) => total + (field.nullable ? 0 : field.width), 0) > Math.min(3072, target.pageSize * 3 / 16))
    throw Error('所选主键的完整值宽度超过目标 InnoDB 索引容量');
  const indexes: MysqlTransferCreation['indexes'] = primary.size ? [{ kind: 'primary', name: 'PRIMARY', columns: request.primaryKey,
    sql: 'PRIMARY KEY (' + request.primaryKey.map(identifier).join(', ') + ')' }] : [];
  const blueprint: MysqlTransferCreation = { target: request.table, fields, indexes, foreign: [],
    write: { name: request.table, columns: fields.map(field => field.column), dialect: target.dialect } };
  return { blueprint, tagged: inferred.map((type, index) => !request.columns[index].jsonType && type === 'json'), records };
}

function checkedSnapshot(snapshot: SqliteMysqlSnapshot | undefined, names: readonly string[], records: number): SqliteMysqlSnapshot {
  if (!snapshot?.sqliteSnapshot || snapshot.records !== records || snapshot.header.length !== names.length ||
      names.some((name, index) => name !== snapshot.header[index])) throw Error('SQLite 来源快照与原预览不同');
  return snapshot;
}

/** 一次性新表预览只保留结构，执行时从 Main 复核的来源快照写入并发布。 */
export class SqliteMysqlCreateTasks {
  private readonly plans = new Map<string, Plan>();
  private pending = 0;
  constructor(private readonly ports: MysqlTransferTargetPort) {}

  release(connectionId: string, database: string, token: string, owner: string, revision: number) {
    const plan = this.plans.get(token);
    if (plan?.owner === owner && plan.request.connectionId === connectionId && plan.request.database === database &&
        plan.revision === revision) this.plans.delete(token);
  }

  async preview(raw: unknown, metadata: Facts, owner: string, revision: number, snapshot?: SqliteMysqlSnapshot): Promise<SqlitePostgresCreatePreview> {
    const request = sqliteMysqlCreatePreviewSchema.parse(raw);
    for (const [token, plan] of this.plans) if (plan.expires <= Date.now()) this.plans.delete(token);
    if (!owner || this.plans.size + this.pending >= 8) throw Error('SQLite 新表传输预览已达上限');
    ++this.pending;
    try {
      const endpoint = { connectionId: request.connectionId, database: request.database };
      const { facts, stamp, compiled } = await this.ports.target(endpoint, request.taskId, async context => {
        const result = await targetFacts(context, endpoint);
        await assertPrimaryPolicy(context, request.primaryKey);
        const name = result.storesLowercase
          ? mysqlBackupTableName.parse((await structureTaskQuery<{ name: string }[]>(context,
            'SELECT LOWER(?) AS name', undefined, [request.table])).rows[0]?.name)
          : request.table;
        await assertVacant(context, endpoint, [name], result.fold);
        request.table = name;
        const compiled = compile(request, metadata, result.facts);
        if (compiled.records && request.columns.some(column => column.jsonType)) {
          const names = request.columns.map(column => column.source), key = randomBytes(32);
          try {
            // 与发布前使用同一转换，MySQL 保真比较和 MariaDB JSON_VALID 均在目标连接执行。
            await readSqliteMysqlRows(checkedSnapshot(snapshot, names, compiled.records), names, compiled.blueprint.write,
              key, context, undefined, compiled.tagged);
          } finally { key.fill(0); }
        }
        return { ...result, compiled };
      });
      const sql = mysqlTransferCreationSql(compiled.blueprint, request.database, facts, new Map([[request.table, request.table]]));
      const token = randomUUID();
      this.plans.set(token, { request, ...compiled, stamp, revision, owner, expires: Date.now() + 300_000 });
      return { token, statements: [sql.create], records: compiled.records, confirmation: tableCreateConfirmation(request) };
    } finally { --this.pending; }
  }

  async apply(raw: unknown, snapshot: SqliteMysqlSnapshot | undefined, owner: string, revision: number): Promise<SqliteMysqlCreateOutcome> {
    const input = sqliteMysqlCreateApplySchema.parse(raw), plan = this.plans.get(input.token);
    if (!plan || plan.owner !== owner || plan.revision !== revision || plan.expires <= Date.now() ||
        plan.request.connectionId !== input.connectionId || plan.request.database !== input.database)
      return { outcome: 'notSent', message: 'SQLite 新表传输预览已失效，请重新预览' };
    const { request, blueprint, tagged, records } = plan;
    if (tableCreateConfirmation(request) !== input.confirmation) return { outcome: 'notSent', message: '确认名称与预览不同' };
    this.plans.delete(input.token);
    try {
      const endpoint = { connectionId: request.connectionId, database: request.database };
      const result = await publishMysqlTransferCreations(this.ports, endpoint, input.taskId, plan.stamp, [request.table], undefined,
        async (context, _, staging) => {
          await assertPrimaryPolicy(context, request.primaryKey);
          const names = request.columns.map(field => field.source);
          if (!records && !snapshot) return { plans: [blueprint], evidence: [{ rows: { records: 0, bytes: 0, digest: '0' } }] };
          const source = checkedSnapshot(snapshot, names, records);
          const check = context.checkCancelled;
          const rows = await staging.stageRows(check, accept =>
            readSqliteMysqlRows(source, names, blueprint.write, staging.digestKey, context, accept, tagged));
          return { plans: [blueprint], evidence: [{ rows, slot: 0 }] };
        });
      return result.status === 'committed'
        ? { outcome: 'committed', table: request.table, ...(request.mode === 'data' ? { copiedRows: String(result.tables[0].records) } : {}),
          message: result.message ?? 'InnoDB 新表已发布并核对' }
        : { outcome: result.status, message: result.message };
    } catch (reason) {
      return { outcome: 'notSent', message: reason instanceof Error ? reason.message : String(reason) };
    }
  }
}
