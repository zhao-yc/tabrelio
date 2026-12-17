import { randomBytes, randomUUID } from 'node:crypto';
import type { PostgresConnectionProfile } from '../shared/contracts';
import { mysqlDataTransferLimits as limits, type MysqlDataTransferEndpoint } from '../shared/mysqlDataTransfer';
import { postgresMysqlTransferApplySchema, type PostgresMysqlTransferPreviewInput, type PostgresMysqlTransferPreview,
  type PostgresMysqlTransferResult } from '../shared/postgresMysqlTransfer';
import type { TransferContext, TransferRows } from './mysqlDataTransfer';
import type { MysqlDataTransferStaging } from './mysqlDataTransferStaging';
import type { MysqlTransferTargetPort } from './mysqlDataTransferTasks';
import { assertVacant, mysqlTransferCreationSql, publishMysqlTransferCreations, targetFacts } from './mysqlTransferNewTable';
import { preparePostgresMysqlCreations } from './postgresMysqlTransferCreate';
import { openPostgresMysqlRows, withPostgresMysqlSource } from './postgresMysqlTransferRows';

type Evidence = { stamp: string; rows: TransferRows };
type Preview = { owner: string; revision: number; expires: number; input: PostgresMysqlTransferPreviewInput; key: Buffer; evidence: Evidence[]; targetStamp: string };
const sameRows = (a: TransferRows, b: TransferRows) => a.records === b.records && a.bytes === b.bytes && a.digest === b.digest;
const sameEndpoint = (a: MysqlDataTransferEndpoint, b: MysqlDataTransferEndpoint) => a.connectionId === b.connectionId && a.database === b.database;
async function prepare(context: TransferContext, input: PostgresMysqlTransferPreviewInput, source: PostgresConnectionProfile,
  target: Awaited<ReturnType<typeof targetFacts>>, key: Buffer, staging?: MysqlDataTransferStaging, previous?: Evidence[]) {
  return withPostgresMysqlSource(context, input.source, source, async connection => {
    const plans = await preparePostgresMysqlCreations(context, connection, input, target.facts);
    if (!target.identityStep && plans.some(plan => plan.fields.some(field => field.identity)))
      throw Error('目标会话的自增步长及偏移须为 1，才能按来源定位下一编号');
    const budget = { rows: limits.rows as number, bytes: limits.bytes as number };
    const names = new Map(plans.map(plan => [plan.target, plan.target]));
    let ddlBytes = 0;
    const evidence = [], tables: PostgresMysqlTransferPreview['tables'] = [];
    for (const [index, plan] of plans.entries()) {
      const definition = mysqlTransferCreationSql(plan, input.target.database, target.facts, names);
      const statements = [definition.create, ...definition.foreign];
      ddlBytes += Buffer.byteLength(JSON.stringify([statements, plan.notes]));
      if (ddlBytes > limits.definitionBytes) throw Error('本批目标建表计划超过字节上限');
      const prior = previous?.[index];
      if (prior && plan.sourceStamp !== prior.stamp) throw Error('来源表「' + plan.entry.source + '」的结构或序列已变化，请重新预览');
      let rows: TransferRows = { records: 0, bytes: 0, digest: '0' };
      if (plan.entry.mode !== 'create-structure') {
        const source = await openPostgresMysqlRows(connection, plan.entry, plan.write, context, true);
        rows = staging ? await staging.stageRows(context.checkCancelled, accept => source.read(budget, key, accept)) : await source.read(budget, key);
        if (prior && !sameRows(rows, prior.rows)) throw Error('来源表「' + plan.entry.source + '」的记录已变化，请重新预览');
        budget.rows -= rows.records;
        budget.bytes -= rows.bytes;
      }
      evidence.push({ stamp: plan.sourceStamp, rows });
      tables.push({ source: plan.entry.source, target: plan.target, records: rows.records, defaultFields: [],
        creation: { statements, notes: plan.notes, structureOnly: plan.entry.mode === 'create-structure' } });
    }
    return { plans, evidence, tables };
  });
}

/** 数据先写到核验过身份的中间表，正式表名仅用一条 InnoDB 原子重命名发布一次。 */
export class PostgresMysqlCreateTasks {
  private readonly previews = new Map<string, Preview>();
  private running = false;

  constructor(private readonly ports: MysqlTransferTargetPort, private readonly now = Date.now) {}

  has(previewId: string) { return this.previews.has(previewId); }
  release(previewId: string, owner: string) {
    const plan = this.previews.get(previewId);
    if (plan?.owner !== owner) return;
    plan.key.fill(0);
    this.previews.delete(previewId);
  }

  async preview(input: PostgresMysqlTransferPreviewInput, source: PostgresConnectionProfile, revision: number, owner: string): Promise<PostgresMysqlTransferPreview> {
    for (const [id, plan] of this.previews) if (plan.expires <= this.now()) this.release(id, plan.owner);
    if (!owner || this.running || this.previews.size >= 8) throw Error('跨引擎建表正在运行或预览已达上限');
    const key = randomBytes(32);
    this.running = true;
    try {
      const result = await this.ports.target(input.target, input.taskId, async context => {
        const facts = await targetFacts(context, input.target);
        await assertVacant(context, input.target, input.tables.map(table => table.target), facts.fold);
        return { targetStamp: facts.stamp, ...await prepare(context, input, source, facts, key) };
      });
      const previewId = randomUUID(), expires = this.now() + limits.ttlMs;
      this.previews.set(previewId, { input, key, targetStamp: result.targetStamp, evidence: result.evidence, expires, owner, revision });
      return { previewId, expiresAt: new Date(expires).toISOString(), tables: result.tables, records: result.tables.reduce((sum, table) => sum + table.records, 0) };
    } catch (reason) { key.fill(0); throw reason; }
    finally { this.running = false; }
  }

  async apply(raw: unknown, source: PostgresConnectionProfile, revision: number, owner: string): Promise<PostgresMysqlTransferResult> {
    const input = postgresMysqlTransferApplySchema.parse(raw), plan = this.previews.get(input.previewId);
    if (this.running) throw Error('跨引擎建表正在运行');
    if (!plan || plan.owner !== owner || plan.expires <= this.now() || plan.revision !== revision ||
      !sameEndpoint(input.source, plan.input.source) || !sameEndpoint(input.target, plan.input.target)) throw Error('数据传输预览已失效，请重新预览');
    this.previews.delete(input.previewId);
    this.running = true;
    try {
      return await publishMysqlTransferCreations(this.ports, input.target, input.taskId, plan.targetStamp,
        plan.input.tables.map(table => table.target), plan.key, async (context, target, staging) => {
          const observed = await prepare(context, plan.input, source, target, staging.digestKey, staging, plan.evidence);
          let slot = 0;
          return { plans: observed.plans, evidence: observed.evidence.map(({ rows }, index) => ({
            rows, source: observed.plans[index].entry.source,
            ...(observed.plans[index].entry.mode === 'create-structure' ? {} : { slot: slot++ }),
          })) };
        });
    } finally {
      plan.key.fill(0);
      this.running = false;
    }
  }
}
