import { randomUUID } from 'node:crypto';
import type { ResultSetHeader } from 'mysql2';
import { mysqlDataTransferApplySchema, mysqlDataTransferLimits as limits, mysqlDataTransferPreviewSchema,
  type MysqlDataTransferEndpoint, type MysqlDataTransferPreviewInput,
  type MysqlDataTransferPreview, type MysqlDataTransferResult } from '../shared/mysqlDataTransfer';
import { matchesTransferDefinition, orderTransferTables, readTransferRows, readTransferTable, transferAddForeignKeysSql, transferCreateSql, transferDestination,
  transferInsertSql, writeTransferRows,
  type TransferContext, type TransferRows, type TransferTable } from './mysqlDataTransfer';
import { appendTransferSummary, readAppendTransferTargets } from './mysqlDataTransferAppend';
import { planTransferForeignKeyChecks, setTransferForeignKeyChecks } from './mysqlDataTransferIntegrity';
import { readExistingTransferParents, readTransferTableId } from './mysqlDataTransferParents';
import { MysqlDataTransferStaging } from './mysqlDataTransferStaging';
import { qualified } from './sql';
import { structureTaskQuery, type StructureTaskContext } from './structureDefinition';

interface Plan {
  request: MysqlDataTransferPreviewInput; definitions: TransferTable[]; stamp: string;
  deferred: Map<string, Set<string>>;
  checks: ReturnType<typeof planTransferForeignKeyChecks>;
  appendIds?: string[];
  expires: number; revision: number; owner: string;
}
interface Ports {
  source<T>(endpoint: MysqlDataTransferEndpoint, signal: AbortSignal | undefined, action: (context: TransferContext) => Promise<T>): Promise<T>;
  target<T>(endpoint: MysqlDataTransferEndpoint, taskId: string, action: (context: TransferContext) => Promise<T>,
    write?: { tables: string[]; protected(): boolean }): Promise<T>;
}
const endpointMatches = (left: MysqlDataTransferEndpoint, right: MysqlDataTransferEndpoint) =>
  left.connectionId === right.connectionId && left.database === right.database;
const status = (plan: Plan): MysqlDataTransferResult => ({
  status: 'incomplete', tables: plan.definitions.map(table => ({ name: table.name, structure: plan.appendIds ? 'existing' : 'pending', rows: null,
    ...(plan.deferred.has(table.name) ? { foreignKeys: 'pending' as const } : {}) })),
});

/** 一次性预览只存目录和定义，数据只在执行时流入加密暂存。 */
export class MysqlDataTransferTasks {
  private readonly previews = new Map<string, Plan>();
  private running = false;
  constructor(private readonly ports: Ports, private readonly now = Date.now) {}

  private prune() { for (const [id, plan] of this.previews) if (plan.expires <= this.now()) this.previews.delete(id); }
  release(id: string, owner: string) { if (this.previews.get(id)?.owner === owner) this.previews.delete(id); }

  /** 两侧均为专用连接；所有选中对象通过检查后才发布可确认的预览。 */
  async preview(input: unknown, revision: number, owner: string): Promise<MysqlDataTransferPreview> {
    const request = mysqlDataTransferPreviewSchema.parse(input);
    const append = request.content === 'append';
    this.prune();
    if (!owner || this.running || this.previews.size >= 8) throw Error('数据传输任务繁忙或预览已达上限');
    this.running = true;
    try {
      const result = await this.ports.target(request.target, request.taskId, async target => {
        const source = await this.readSource(request, target);
        const order = orderTransferTables(source.definitions), { definitions } = order;
        await structureTaskQuery(target, 'SET SESSION lock_wait_timeout = 10');
        const destination = await transferDestination(target, request.target, definitions, source.parents, append);
        const appendIds = append ? await readAppendTransferTargets(target, request.source, request.target, definitions, false) : undefined;
        const cycle = order.deferred.size > 0 || definitions.some(table => table.foreignKeys.some(key => key.parent === table.name));
        const checks = request.content !== 'schema' && cycle ? planTransferForeignKeyChecks(request.target, definitions, destination.parents) : [];
        return { definitions, deferred: append ? new Map<string, Set<string>>() : order.deferred, destination, checks, appendIds };
      });
      const { definitions, deferred, destination, checks, appendIds } = result;
      const tables = definitions.map(table => ({ name: table.name, sql: append ? transferInsertSql(request.target, table, 1)
        : transferCreateSql(request.target, table, deferred.get(table.name)) }));
      const foreignKeyStatements = definitions.flatMap(table => {
        const keys = deferred.get(table.name);
        return keys ? [{ name: table.name, sql: transferAddForeignKeysSql(request.target, table, keys) }] : [];
      });
      if ([...tables, ...foreignKeyStatements].reduce((bytes, step) => bytes + Buffer.byteLength(step.sql), 0) > limits.definitionBytes)
        throw Error('所选表定义超过传输上限');
      const previewId = randomUUID(), expires = this.now() + limits.ttlMs;
      this.previews.set(previewId, { request, definitions, deferred, checks, appendIds, stamp: destination.stamp, expires, owner, revision });
      return { previewId, expiresAt: new Date(expires).toISOString(), sourceVersion: definitions[0].version,
        targetVersion: destination.version, reusedParents: destination.parents.map(parent => parent.name), tables, foreignKeyStatements,
        verifyForeignKeysBeforeCommit: checks.length > 0 };
    } finally { this.running = false; }
  }

  private readSource(request: MysqlDataTransferPreviewInput, parent: StructureTaskContext,
    stage?: { rows: TransferRows[]; staging?: MysqlDataTransferStaging; expected: TransferTable[] }) {
    return this.ports.source(request.source, parent.managed.signal, async connection => {
      // 目标任务可取消；读取源端命令时也逐条核对父任务，禁止取消后转入建表。
      const context: TransferContext = { ...connection, checkCancelled: () => { parent.checkCancelled(); connection.checkCancelled(); } };
      const mysql = context.managed.status.dialect === 'mysql';
      const seconds = stage?.staging ? 120 : 15;
      await structureTaskQuery(context, mysql ? 'SET SESSION max_execution_time = ' + seconds * 1000 : 'SET SESSION max_statement_time = ' + seconds);
      await structureTaskQuery(context, 'SET SESSION lock_wait_timeout = 10');
      await structureTaskQuery(context, "SET SESSION time_zone = '+00:00'");
      await structureTaskQuery(context, 'SET SESSION TRANSACTION ISOLATION LEVEL REPEATABLE READ');
      await structureTaskQuery(context, 'START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY');
      const definitions: TransferTable[] = [];
      const budget = { rows: limits.rows as number, bytes: limits.bytes as number };
      let definitionsBytes = 0;
      for (const name of request.tables) {
        // 先获取读取元数据锁，防止 SHOW CREATE 与本快照中的 SELECT 观察到不同定义。
        const source = qualified(request.source.database, name);
        await structureTaskQuery(context, 'SELECT 1 FROM ' + source + ' LIMIT 0');
        const table = await readTransferTable(context, request.source, name);
        definitionsBytes += Buffer.byteLength(transferCreateSql(request.target, table));
        if (definitionsBytes > limits.definitionBytes) throw Error('所选表定义超过传输上限');
        if (stage && JSON.stringify(table) !== JSON.stringify(stage.expected[definitions.length]))
          throw Error('来源实例、表定义或会话模式已变化，请重新预览');
        definitions.push(table);
        if (stage?.staging) {
          const rows = await stage.staging.stage(context, request.source, table, budget);
          budget.rows -= rows.records; budget.bytes -= rows.bytes; stage.rows.push(rows);
        }
      }
      const parents = await readExistingTransferParents(context, request.source, definitions);
      await structureTaskQuery(context, 'ROLLBACK');
      return { definitions, parents };
    });
  }

  /** 所有数据先完成读取；创建日志与数据提交分开记录，DDL 中断后保留已确认的副本。 */
  async apply(input: unknown, revision: number, owner: string): Promise<MysqlDataTransferResult> {
    const checked = mysqlDataTransferApplySchema.parse(input);
    this.prune();
    const plan = this.previews.get(checked.previewId);
    if (!plan || plan.owner !== owner || plan.revision !== revision || this.running ||
        !endpointMatches(plan.request.source, checked.source) || !endpointMatches(plan.request.target, checked.target) ||
        checked.confirmation !== plan.request.target.database) throw Error('传输预览、连接或目标库确认已失效，请重新预览');
    const append = plan.request.content === 'append';
    const staging = plan.request.content !== 'schema' ? new MysqlDataTransferStaging() : undefined;
    this.previews.delete(checked.previewId);
    this.running = true;
    const result = status(plan);
    let failure: unknown;
    let committing = false, protectedCommand = false, dataRolledBack = false, appendWritesStarted = false, stage = '重新核对源和目标';
    try {
      return await this.ports.target(checked.target, checked.taskId, async context => {
        const request = plan.request, { target } = request;
        const staged: TransferRows[] = [];
        // 暂存序号与建表、写入顺序一致，不能再按窗口原始勾选顺序读取。
        const source = await this.readSource({ ...request, tables: plan.definitions.map(table => table.name) }, context,
          { rows: staged, staging, expected: plan.definitions });
        await structureTaskQuery(context, 'SET SESSION lock_wait_timeout = 10');
        if (append) {
          // 触发器/定义核对和锁定原行都在实际追加事务中，MDL 保持至事务末尾。
          await structureTaskQuery(context, 'SET SESSION TRANSACTION ISOLATION LEVEL REPEATABLE READ');
          await structureTaskQuery(context, 'START TRANSACTION');
        }
        const destination = await transferDestination(context, target, plan.definitions, source.parents, append);
        if (append) {
          const current = await readAppendTransferTargets(context, request.source, target, plan.definitions, true);
          if (JSON.stringify(current) !== JSON.stringify(plan.appendIds)) throw Error('追加目标表已重建，请重新预览');
        }
        // 令牌已在启动前核对并消费。完整来源读取之后仍必须复核实际目标，但运行时长不重新计算为确认等待。
        if (destination.stamp !== plan.stamp || !staging && plan.expires <= this.now()) throw Error('目标目录、现有父表或传输预览已变化，未写入目标');
        await structureTaskQuery(context, "SET SESSION time_zone = '+00:00'");
        const cycleTables = new Map<string, { table: TransferTable; id: string; pending?: ReadonlySet<string> }>();
        const creations = append ? [] : plan.definitions;
        for (const [index, table] of creations.entries()) {
          stage = '创建和核对目标表 ' + table.name;
          const receipt = result.tables[index];
          const deferred = plan.deferred.get(table.name);
          const { rows } = await structureTaskQuery<ResultSetHeader>(context, transferCreateSql(target, table, deferred), () => {
            receipt.structure = 'submitted'; protectedCommand = true;
          });
          protectedCommand = false;
          receipt.structure = 'created';
          const actual = await readTransferTable(context, target, table.name);
          if (rows.warningStatus !== 0 || !matchesTransferDefinition(table, actual, deferred) || actual.mode !== table.mode)
            throw Error('目标返回警告或建表回读与来源不一致');
          if (deferred) cycleTables.set(table.name, { table, id: await readTransferTableId(context, target, table.name), pending: deferred });
        }
        for (const [index, table] of creations.entries()) {
          const deferred = plan.deferred.get(table.name);
          if (!deferred) continue;
          stage = '补齐并核对外键 ' + table.name;
          const related = new Set([table.name, ...table.foreignKeys.filter(key => deferred.has(key.name)).map(key => key.parent)]);
          // 每条 ALTER 前按上一次确认的物理身份及当前阶段定义复核父、子空表。
          for (const name of related) {
            const before = cycleTables.get(name);
            if (!before || before.id !== await readTransferTableId(context, target, name)) throw Error('待补外键的表已变化');
            const actual = await readTransferTable(context, target, name);
            const { rows } = await structureTaskQuery<unknown[]>(context, 'SELECT 1 FROM ' + qualified(target.database, name) + ' LIMIT 1');
            if (rows.length || actual.mode !== before.table.mode || !matchesTransferDefinition(before.table, actual, before.pending))
              throw Error('待补外键的表已改动或写入');
          }
          const receipt = result.tables[index];
          const { rows } = await structureTaskQuery<ResultSetHeader>(context, transferAddForeignKeysSql(target, table, deferred), () => {
            receipt.foreignKeys = 'submitted'; protectedCommand = true;
          });
          protectedCommand = false;
          const actual = await readTransferTable(context, target, table.name);
          if (rows.warningStatus !== 0 || actual.mode !== table.mode || !matchesTransferDefinition(table, actual))
            throw Error('补齐外键后回读与来源不一致');
          // 在开启外键检查时，服务端可能重建当前表，后续步骤使用本条 ALTER 核验后的编号。
          cycleTables.set(table.name, { table, id: await readTransferTableId(context, target, table.name) });
          receipt.foreignKeys = 'verified';
        }
        const recheckParents = async () => {
          if (!destination.parents.length) return;
          stage = '重新核对现有父表';
          const current = await readExistingTransferParents(context, target, plan.definitions, source.parents);
          if (JSON.stringify(current) !== JSON.stringify(destination.parents)) throw Error('现有父表已变化');
        };
        if (staging) {
          stage = '准备目标事务';
          const checkCycles = plan.checks.length > 0;
          const modes = plan.definitions[0].mode.split(',').filter(Boolean);
          if (!modes.includes('NO_AUTO_VALUE_ON_ZERO')) modes.push('NO_AUTO_VALUE_ON_ZERO');
          await structureTaskQuery(context, "SET SESSION sql_mode = '" + modes.join(',') + "'");
          if (append || checkCycles) await structureTaskQuery(context, context.managed.status.dialect === 'mysql'
            ? 'SET SESSION max_execution_time = 120000' : 'SET SESSION max_statement_time = 120');
          if (!append) {
            await structureTaskQuery(context, 'SET SESSION TRANSACTION ISOLATION LEVEL REPEATABLE READ');
            await structureTaskQuery(context, 'START TRANSACTION');
            await recheckParents();
          }
          const baseline: TransferRows[] = [];
          const remaining = staged.reduce((budget, rows) => ({ rows: budget.rows - rows.records, bytes: budget.bytes - rows.bytes }),
            { rows: limits.rows as number, bytes: limits.bytes as number });
          // 复核的空表范围和元数据锁保留到事务末尾，避免并发数据进入本轮副本。
          for (const table of plan.definitions) {
            if (append) {
              stage = '核对追加前的目标记录 ' + table.name;
              const before = await readTransferRows(context, target, table, remaining, staging.digestKey, { lock: true });
              remaining.rows -= before.records; remaining.bytes -= before.bytes;
              baseline.push(before);
              continue;
            }
            stage = '重新核对空表 ' + table.name;
            const lock = context.managed.status.dialect === 'mysql' ? ' FOR SHARE' : ' LOCK IN SHARE MODE';
            const { rows } = await structureTaskQuery<{ records: string | number }[]>(context,
              'SELECT COUNT(*) AS records FROM ' + qualified(target.database, table.name) + lock);
            const actual = await readTransferTable(context, target, table.name);
            const created = cycleTables.get(table.name);
            if (rows.length !== 1 || ![0, '0'].includes(rows[0].records) || !matchesTransferDefinition(table, actual) ||
                created && created.id !== await readTransferTableId(context, target, table.name))
              throw Error('目标表已被改动或写入，停止本次数据传输');
          }
          if (checkCycles) {
            stage = '准备写入循环引用数据';
            await setTransferForeignKeyChecks(context, false);
          }
          for (const [index, table] of plan.definitions.entries()) {
            stage = '写入数据 ' + table.name;
            for await (const batch of staging.read(index, table, staged[index], context.checkCancelled)) {
              if (append) appendWritesStarted = true;
              await writeTransferRows(context, target, table, batch);
            }
          }
          if (checkCycles) {
            stage = '恢复传输会话的外键检查';
            await setTransferForeignKeyChecks(context, true);
          }
          for (const [index, table] of plan.definitions.entries()) {
            const rows = append ? appendTransferSummary(baseline[index], staged[index]) : staged[index];
            stage = '回读数据 ' + table.name;
            const actual = await readTransferRows(context, target, table, { rows: rows.records, bytes: rows.bytes }, staging.digestKey,
              append ? { lock: true } : undefined);
            if (actual.digest !== rows.digest || actual.records !== rows.records || actual.bytes !== rows.bytes)
              throw Error('目标写入回读与来源快照不一致');
          }
          for (const check of plan.checks) {
            stage = '核对外键 ' + check.table + ' · ' + check.key;
            const { rows, fields } = await structureTaskQuery<{ orphan: unknown }[]>(context, check.sql);
            const warnings = (await structureTaskQuery<unknown[]>(context, 'SHOW WARNINGS LIMIT 1')).rows;
            if (fields.length !== 1 || fields[0].name !== 'orphan' || warnings.length || rows.length > 1 ||
                rows.some(row => row.orphan !== 1 && row.orphan !== '1')) throw Error('外键复核返回无法确认的结果');
            if (rows.length) {
              stage += ' 时发现缺少父记录';
              await structureTaskQuery(context, 'ROLLBACK');
              dataRolledBack = true;
              throw Error('存在未满足的外键约束');
            }
          }
          stage = '提交数据事务';
          await structureTaskQuery(context, 'COMMIT', () => { protectedCommand = true; committing = true; });
          committing = false; protectedCommand = false;
          staged.forEach((rows, index) => { result.tables[index].rows = rows.records; });
        } else await recheckParents();
        result.status = 'completed';
        stage = '等待目标连接收尾';
        return result;
      }, { tables: plan.request.tables, protected: () => protectedCommand });
    } catch (error) {
      failure = error;
      if (append ? !appendWritesStarted : result.tables.every(table => table.structure === 'pending')) throw error;
      const unconfirmed = committing || result.status === 'completed' || result.tables.some(table => table.structure === 'submitted' || table.foreignKeys === 'submitted');
      result.status = unconfirmed ? 'unknown' : 'incomplete';
      const code = (error as { code?: unknown })?.code;
      const serverCode = typeof code === 'string' && /^(?:ER_[A-Z0-9_]{1,80}|ECONNRESET|ETIMEDOUT)$/.test(code) ? '（' + code + '）' : '';
      result.message = stage + serverCode + '。' + (unconfirmed ? '部分操作或连接收尾尚未确认，请核对目标库及回执。' :
        dataRolledBack ? append ? '整批追加已回滚。' : '整批数据已回滚，已建表和外键保留。' :
          append ? '追加事务未确认提交。' : staging ? '已确认创建的表保留，数据事务未确认提交。' : '已确认建表及补齐的外键保留。');
      return result;
    } finally {
      try { await staging?.dispose(); }
      catch (error) {
        const message = '加密暂存文件清理未确认。';
        if (append ? !appendWritesStarted : result.tables.every(table => table.structure === 'pending'))
          throw new AggregateError([failure, error], (failure instanceof Error ? failure.message + '。' : '') + message);
        result.message = (result.message ?? '') + message;
      } finally { this.running = false; }
    }
  }
}
