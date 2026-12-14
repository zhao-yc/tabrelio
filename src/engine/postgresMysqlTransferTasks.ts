import { randomBytes, randomUUID } from 'node:crypto';
import type { PostgresConnectionProfile } from '../shared/contracts';
import { mysqlDataTransferLimits as limits, type MysqlDataTransferEndpoint } from '../shared/mysqlDataTransfer';
import { postgresMysqlTransferApplySchema, postgresMysqlTransferPreviewSchema, type PostgresMysqlTransferPreview,
  type PostgresMysqlTransferPreviewInput, type PostgresMysqlTransferResult } from '../shared/postgresMysqlTransfer';
import { orderTransferTables, readTransferRows, writeTransferRows, type TransferContext, type TransferRows, type TransferRowTable,
  type TransferTable } from './mysqlDataTransfer';
import { appendTransferSummary, readTransferTargetGrants, readTransferWriteTarget } from './mysqlDataTransferExisting';
import { setTransferForeignKeyChecks } from './mysqlDataTransferIntegrity';
import { MysqlDataTransferStaging } from './mysqlDataTransferStaging';
import type { MysqlTransferTargetPort } from './mysqlDataTransferTasks';
import { PostgresConnection } from './postgres/connection';
import { inPostgresCompareSnapshot } from './postgres/dataCompare';
import { openPostgresMysqlRows } from './postgresMysqlTransferRows';
import { structureTaskQuery } from './structureDefinition';

interface Evidence { stamp: string; rows: TransferRows; }
interface Plan {
  input: PostgresMysqlTransferPreviewInput; evidence: Evidence[]; targetStamps: string[];
  key: Buffer; expires: number; revision: number; owner: string;
}
const sameEndpoint = (a: MysqlDataTransferEndpoint, b: MysqlDataTransferEndpoint) => a.connectionId === b.connectionId && a.database === b.database;
const sameRows = (a: TransferRows, b: TransferRows) => a.records === b.records && a.bytes === b.bytes && a.digest === b.digest;

async function beginTarget(context: TransferContext, writable: boolean) {
  await structureTaskQuery(context, 'SET SESSION lock_wait_timeout = 10');
  await structureTaskQuery(context, 'SET SESSION innodb_lock_wait_timeout = 10');
  await structureTaskQuery(context, "SET SESSION time_zone = '+00:00'");
  await structureTaskQuery(context, context.managed.status.dialect === 'mysql' ?
    'SET SESSION max_execution_time = 120000' : 'SET SESSION max_statement_time = 120');
  if (writable) {
    await setTransferForeignKeyChecks(context, true);
    await structureTaskQuery(context, 'SET SESSION unique_checks = 1');
    if (context.managed.status.dialect === 'mariadb') await structureTaskQuery(context, 'SET SESSION check_constraint_checks = 1');
    await structureTaskQuery(context, "SET SESSION sql_mode = IF(FIND_IN_SET('NO_AUTO_VALUE_ON_ZERO', @@SESSION.sql_mode), @@SESSION.sql_mode, CONCAT_WS(',', NULLIF(@@SESSION.sql_mode, ''), 'NO_AUTO_VALUE_ON_ZERO'))");
  }
  await structureTaskQuery(context, 'SET SESSION TRANSACTION ISOLATION LEVEL REPEATABLE READ');
  await structureTaskQuery(context, 'START TRANSACTION ' + (writable ? 'READ WRITE' : 'READ ONLY'));
}

async function readTargets(context: TransferContext, input: PostgresMysqlTransferPreviewInput) {
  const grants = await readTransferTargetGrants(context, '追加');
  const output: { table: TransferTable; write: TransferRowTable; stamp: string; defaults: string[] }[] = [];
  let definitionBytes = 0;
  for (const { target, fields } of input.tables) {
    const { id, table } = await readTransferWriteTarget(context, input.target, target, '追加', grants, true, true);
    if (!table.safeDefaults || !table.serverIdentity) throw Error('无法核对目标表「' + target + '」的原生身份或默认值');
    definitionBytes += Buffer.byteLength(JSON.stringify([table.items, table.options]));
    if (definitionBytes > limits.definitionBytes) throw Error('本批目标表定义超过传输上限');
    const available = new Map(table.columns.map(column => [column.name, column]));
    const columns = fields.map(field => {
      const column = available.get(field.target);
      if (!column || column.generated) throw Error('目标字段「' + field.target + '」不存在或由服务器生成');
      available.delete(field.target);
      return column;
    });
    const omitted = [...available.values()];
    const required = omitted.find(column => !column.allowsOmission);
    if (required) throw Error('目标字段「' + target + '.' + required.name + '」没有默认值，必须映射');
    // 自增计数可随着其他追加正常增长，结构、约束及物理表编号必须保持一致。
    const stamp = JSON.stringify([id, table.serverIdentity, table.definitionKey, table.dialect, table.version,
      table.mode.split(',').filter(mode => mode !== 'NO_AUTO_VALUE_ON_ZERO'), table.checks, table.foreignKeys]);
    output.push({ table, write: { name: target, dialect: table.dialect, columns }, stamp, defaults: omitted.map(column => column.name) });
  }
  const ordered = orderTransferTables(output.map(entry => entry.table), input.target.database);
  if (ordered.deferred.size) throw Error('本批目标表之间有循环外键，无法按父表先写入');
  return { entries: output, order: ordered.definitions.map(table => input.tables.findIndex(entry => entry.target === table.name)) };
}

async function streamSource(context: TransferContext, input: PostgresMysqlTransferPreviewInput, profile: PostgresConnectionProfile,
  tables: TransferRowTable[], key: Buffer, staging?: MysqlDataTransferStaging, expected?: Evidence[]): Promise<Evidence[]> {
  context.checkCancelled();
  const connection = new PostgresConnection(profile, input.source.database);
  const signal = context.managed.signal, abort = () => connection.abort();
  signal?.addEventListener('abort', abort, { once: true });
  try {
    await connection.open();
    if (!connection.serverIdentity || connection.database !== input.source.database) throw Error('无法核对实际 PostgreSQL 来源库');
    return await inPostgresCompareSnapshot(connection, async () => {
      await connection.query("SET LOCAL lock_timeout = '5s'", undefined, { rows: 0, bytes: 0 });
      const budget = { rows: limits.rows as number, bytes: limits.bytes as number };
      const evidence: Evidence[] = [];
      for (const [index, entry] of input.tables.entries()) {
        const source = await openPostgresMysqlRows(connection, entry, tables[index], context.checkCancelled);
        if (expected && source.stamp !== expected[index].stamp) throw Error('来源表「' + entry.source + '」已变化，请重新预览');
        const rows = staging ? await staging.stageRows(context.checkCancelled, accept => source.read(budget, key, accept)) : await source.read(budget, key);
        if (expected && !sameRows(rows, expected[index].rows)) throw Error('来源表「' + entry.source + '」的记录已变化，请重新预览');
        budget.rows -= rows.records;
        budget.bytes -= rows.bytes;
        evidence.push({ stamp: source.stamp, rows });
      }
      return evidence;
    }, context.checkCancelled);
  } finally {
    signal?.removeEventListener('abort', abort);
    await connection.close();
  }
}

/** 预览只保留计数和有密钥的摘要。应用时先复核整批来源，再在单个目标事务中写入和回读。 */
export class PostgresMysqlTransferTasks {
  private readonly previews = new Map<string, Plan>();
  private running = false;

  constructor(private readonly ports: MysqlTransferTargetPort, private readonly now = Date.now) {}

  release(id: string, owner: string) {
    const plan = this.previews.get(id);
    if (plan?.owner !== owner) return;
    this.previews.delete(id);
    plan.key.fill(0);
  }

  async preview(value: unknown, source: PostgresConnectionProfile, revision: number, owner: string): Promise<PostgresMysqlTransferPreview> {
    const input = postgresMysqlTransferPreviewSchema.parse(value);
    for (const [id, plan] of this.previews) if (plan.expires <= this.now()) this.release(id, plan.owner);
    if (!owner || this.running || this.previews.size >= 8) throw Error('跨引擎数据传输正在运行或预览已达上限');
    this.running = true;
    const key = randomBytes(32);
    try {
      const result = await this.ports.target(input.target, input.taskId, async context => {
        await beginTarget(context, false);
        const targets = await readTargets(context, input);
        const evidence = await streamSource(context, input, source, targets.entries.map(entry => entry.write), key);
        await structureTaskQuery(context, 'ROLLBACK');
        return { targets, evidence };
      });
      const tables = result.targets.order.map(index => ({ source: input.tables[index].source, target: input.tables[index].target,
        records: result.evidence[index].rows.records, defaultFields: result.targets.entries[index].defaults }));
      const previewId = randomUUID(), expires = this.now() + limits.ttlMs;
      this.previews.set(previewId, { input, evidence: result.evidence, targetStamps: result.targets.entries.map(entry => entry.stamp), key, expires, revision, owner });
      return { previewId, expiresAt: new Date(expires).toISOString(), tables, records: tables.reduce((count, table) => count + table.records, 0) };
    } catch (error) {
      key.fill(0);
      throw error;
    } finally { this.running = false; }
  }

  async apply(value: unknown, source: PostgresConnectionProfile, revision: number, owner: string): Promise<PostgresMysqlTransferResult> {
    const input = postgresMysqlTransferApplySchema.parse(value);
    const plan = this.previews.get(input.previewId);
    if (this.running) throw Error('跨引擎数据传输正在运行');
    if (!plan || plan.owner !== owner || plan.revision !== revision || plan.expires <= this.now() ||
      !sameEndpoint(input.source, plan.input.source) || !sameEndpoint(input.target, plan.input.target)) throw Error('数据传输预览已失效，请重新预览');
    this.previews.delete(input.previewId);
    this.running = true;
    const staging = new MysqlDataTransferStaging(plan.key);
    plan.key.fill(0);
    let commitSubmitted = false, writeStarted = false, disposed = false;
    let committed: Extract<PostgresMysqlTransferResult, { status: 'committed' }> | undefined;
    try {
      return await this.ports.target(input.target, input.taskId, async context => {
        let stage = '准备目标事务';
        try {
          await beginTarget(context, true);
          const targets = await readTargets(context, plan.input);
          if (targets.entries.some((entry, index) => entry.stamp !== plan.targetStamps[index])) throw Error('目标表定义已变化，请重新预览');
          const current = await streamSource(context, plan.input, source, targets.entries.map(entry => entry.write), staging.digestKey, staging, plan.evidence);
          const remaining = current.reduce((budget, entry) => ({ rows: budget.rows - entry.rows.records, bytes: budget.bytes - entry.rows.bytes }),
            { rows: limits.rows as number, bytes: limits.bytes as number });
          const baselines: TransferRows[] = [];
          // 锁定全部目标表的旧行及插入范围。字段子集可能走覆盖索引，需再读全记录以锁住原行。
          for (const [index, entry] of targets.entries.entries()) {
            baselines[index] = await readTransferRows(context, input.target, entry.write, remaining, staging.digestKey, { lock: 'share' });
            const full = entry.write.columns.length === entry.table.columns.length ? baselines[index] :
              await readTransferRows(context, input.target, entry.table, remaining, staging.digestKey, { lock: 'share' });
            remaining.rows -= full.records;
            remaining.bytes -= full.bytes;
          }
          for (const index of targets.order) {
            const { write } = targets.entries[index];
            stage = '写入目标表「' + write.name + '」失败';
            for await (const batch of staging.read(index, write, current[index].rows, context.checkCancelled)) {
              writeStarted = true;
              await writeTransferRows(context, input.target, write, batch);
            }
          }
          for (const [index, { write }] of targets.entries.entries()) {
            stage = '回读目标表「' + write.name + '」失败';
            const expected = appendTransferSummary(baselines[index], current[index].rows);
            const observed = await readTransferRows(context, input.target, write,
              { rows: expected.records, bytes: expected.bytes }, staging.digestKey, { lock: 'share' });
            if (!sameRows(expected, observed)) throw Error('目标表「' + write.name + '」的回读记录与预览不一致');
          }
          // 在发送提交之前结束暂存资源；提交确认以前不能取消连接，也不重放未知提交。
          stage = '清理加密暂存失败';
          await staging.dispose();
          disposed = true;
          await structureTaskQuery(context, 'COMMIT', () => { commitSubmitted = true; });
          committed = { status: 'committed', tables: targets.order.map(index => ({ target: targets.entries[index].write.name, records: current[index].rows.records })) };
          return committed;
        } catch (reason) {
          if (commitSubmitted) return { status: 'unknown', message: '目标提交结果未知，请核对目标记录后再操作' };
          try { await structureTaskQuery(context, 'ROLLBACK'); }
          catch { if (writeStarted) return { status: 'unknown', message: '目标事务回滚未获确认，请核对目标记录后再操作' }; }
          if (!writeStarted) throw reason;
          const code = (reason as { code?: unknown })?.code;
          const serverCode = typeof code === 'string' && /^ER_[A-Z0-9_]{1,80}$/.test(code) ? '（' + code + '）' : '';
          return { status: 'rolledBack', message: stage + serverCode + '，本批记录均已回滚' };
        }
      }, { tables: plan.input.tables.map(entry => entry.target), protected: () => commitSubmitted });
    } catch (error) {
      if (committed) return { ...committed, message: '服务器已确认提交；任务连接关闭未获确认' };
      if (commitSubmitted) return { status: 'unknown', message: '目标提交结果未知，请核对目标记录后再操作' };
      throw error;
    } finally {
      try { if (!disposed) await staging.dispose(); }
      finally { this.running = false; }
    }
  }
}
