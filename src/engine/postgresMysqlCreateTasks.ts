import { randomBytes, randomUUID } from 'node:crypto';
import type { ResultSetHeader } from 'mysql2';
import type { PostgresConnectionProfile } from '../shared/contracts';
import { mysqlDataTransferLimits as limits, type MysqlDataTransferEndpoint } from '../shared/mysqlDataTransfer';
import { postgresMysqlTransferApplySchema, type PostgresMysqlTransferPreviewInput, type PostgresMysqlTransferPreview,
  type PostgresMysqlTransferResult } from '../shared/postgresMysqlTransfer';
import { readTransferAutoIncrement, readTransferRows, writeTransferRows, type TransferContext, type TransferRows } from './mysqlDataTransfer';
import { readTransferTargetGrants, readTransferWriteTarget } from './mysqlDataTransferExisting';
import { setTransferForeignKeyChecks } from './mysqlDataTransferIntegrity';
import { readTransferTableId } from './mysqlDataTransferParents';
import { MysqlDataTransferStaging } from './mysqlDataTransferStaging';
import type { MysqlTransferTargetPort } from './mysqlDataTransferTasks';
import { postgresMysqlCreationSql, preparePostgresMysqlCreations, type CreateTargetFacts, type PostgresMysqlCreateTarget } from './postgresMysqlTransferCreate';
import { openPostgresMysqlRows, withPostgresMysqlSource } from './postgresMysqlTransferRows';
import { requireInnoDbStrictMode } from './schemaCompareRowFormat';
import { identifier, qualified, stringLiteral } from './sql';
import { structureTaskQuery as query } from './structureDefinition';

type Evidence = { stamp: string; rows: TransferRows };
type Preview = { owner: string; revision: number; expires: number; input: PostgresMysqlTransferPreviewInput; key: Buffer; evidence: Evidence[]; targetStamp: string };
type Staged = { name: string; marker: string; plan: PostgresMysqlCreateTarget; id?: string; installed: Set<string> };
const sameRows = (a: TransferRows, b: TransferRows) => a.records === b.records && a.bytes === b.bytes && a.digest === b.digest;
const sameEndpoint = (a: MysqlDataTransferEndpoint, b: MysqlDataTransferEndpoint) => a.connectionId === b.connectionId && a.database === b.database;
const normalizeType = (type: string) => type.toLowerCase().replace(/\b(tinyint|smallint|int|bigint)\(\d+\)/g, '$1')
  .replace(/\b(datetime)\(0\)/g, '$1').replace(/\s+/g, '');
const action = (value: string) => value === 'NO ACTION' ? 'RESTRICT' : value;

async function targetFacts(context: TransferContext, target: MysqlDataTransferEndpoint) {
  const { version, dialect } = context.managed.status;
  const parts = version.replace(/^5\.5\.5-/, '').match(/^(\d+)\.(\d+)\.(\d+)/)?.slice(1).map(Number);
  const code = parts ? parts[0] * 10000 + parts[1] * 100 + parts[2] : 0;
  if ((dialect !== 'mysql' && dialect !== 'mariadb') || code < (dialect === 'mysql' ? 80021 : 100601))
    throw Error('批量发布需要支持原子 InnoDB 重命名的 MySQL／MariaDB 版本');
  const { rows } = await query<{ host: string; server: string; port: string; account: string; mode: string; pageSize: string;
    identifierCase: string; step: string; offset: string; schemaName: string; schemaCollation: string }[]>(context,
    `SELECT @@hostname AS host, @@server_id AS server, @@port AS port, CURRENT_USER() AS account,
      @@SESSION.sql_mode AS mode, @@innodb_page_size AS pageSize, @@lower_case_table_names AS identifierCase,
      @@SESSION.auto_increment_increment AS step, @@SESSION.auto_increment_offset AS \`offset\`,
      SCHEMA_NAME AS schemaName, DEFAULT_COLLATION_NAME AS schemaCollation FROM information_schema.SCHEMATA
      WHERE BINARY SCHEMA_NAME=BINARY ? LIMIT 2`, undefined, [target.database]);
  const current = rows[0], pageSize = Number(current?.pageSize);
  if (rows.length !== 1 || current.schemaName !== target.database || !/^[A-Z0-9_,]*$/.test(current.mode) ||
    ![4096, 8192, 16384, 32768, 65536].includes(pageSize) || ![0, 1, 2].includes(Number(current.identifierCase)))
    throw Error('无法核对目标数据库及 InnoDB 配置');
  const facts: CreateTargetFacts = { dialect, pageSize, noBackslashEscapes: current.mode.split(',').includes('NO_BACKSLASH_ESCAPES') };
  return { facts, mode: current.mode, identityStep: Number(current.step) === 1 && Number(current.offset) === 1,
    stamp: JSON.stringify([dialect, version, current]), fold: Number(current.identifierCase) !== 0 };
}

async function assertVacant(context: TransferContext, target: MysqlDataTransferEndpoint, names: string[], fold: boolean) {
  const markers = names.map(() => fold ? 'BINARY LOWER(?)' : 'BINARY ?').join(',');
  const { rows } = await query<{ name: string }[]>(context, `SELECT TABLE_NAME AS name FROM information_schema.TABLES
    WHERE BINARY TABLE_SCHEMA=BINARY ? AND ${fold ? 'BINARY LOWER(TABLE_NAME)' : 'BINARY TABLE_NAME'} IN (${markers}) LIMIT 1`,
  undefined, [target.database, ...names]);
  if (rows.length) throw Error('目标库已有同名关系「' + rows[0].name + '」');
}

async function tableComment(context: TransferContext, target: MysqlDataTransferEndpoint, name: string) {
  const { rows } = await query<{ comment: string }[]>(context, `SELECT TABLE_COMMENT AS comment FROM information_schema.TABLES
    WHERE BINARY TABLE_SCHEMA=BINARY ? AND BINARY TABLE_NAME=BINARY ? LIMIT 1`, undefined, [target.database, name]);
  return rows[0]?.comment;
}

async function prepare(context: TransferContext, input: PostgresMysqlTransferPreviewInput, source: PostgresConnectionProfile,
  target: Awaited<ReturnType<typeof targetFacts>>, key: Buffer, staging?: MysqlDataTransferStaging, previous?: Evidence[]) {
  return withPostgresMysqlSource(context, input.source, source, async connection => {
    const plans = await preparePostgresMysqlCreations(connection, input, target.facts);
    if (!target.identityStep && plans.some(plan => plan.fields.some(field => field.identity)))
      throw Error('目标会话的自增步长及偏移须为 1，才能按来源定位下一编号');
    const budget = { rows: limits.rows as number, bytes: limits.bytes as number };
    const names = new Map(plans.map(plan => [plan.target, plan.target]));
    let ddlBytes = 0;
    const evidence = [], tables: PostgresMysqlTransferPreview['tables'] = [];
    for (const [index, plan] of plans.entries()) {
      const definition = postgresMysqlCreationSql(plan, input.target.database, target.facts, names);
      const statements = [definition.create, ...definition.foreign];
      ddlBytes += Buffer.byteLength(JSON.stringify([statements, plan.notes]));
      if (ddlBytes > limits.definitionBytes) throw Error('本批目标建表计划超过字节上限');
      const prior = previous?.[index];
      if (prior && plan.sourceStamp !== prior.stamp) throw Error('来源表「' + plan.entry.source + '」的结构或序列已变化，请重新预览');
      let rows: TransferRows = { records: 0, bytes: 0, digest: '0' };
      if (plan.entry.mode !== 'create-structure') {
        const source = await openPostgresMysqlRows(connection, plan.entry, plan.write, context.checkCancelled, true);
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

async function configureWrites(context: TransferContext, mode: string) {
  const strict = [...new Set([...mode.split(',').filter(Boolean), 'STRICT_ALL_TABLES', 'NO_ENGINE_SUBSTITUTION', 'NO_AUTO_VALUE_ON_ZERO'])].join(',');
  await query(context, 'SET SESSION lock_wait_timeout=10, SESSION innodb_lock_wait_timeout=10, SESSION sql_mode=?, SESSION time_zone=\'+00:00\'', undefined, [strict]);
  await query(context, context.managed.status.dialect === 'mysql' ? 'SET SESSION max_execution_time=120000' : 'SET SESSION max_statement_time=120');
  await requireInnoDbStrictMode(context);
  await setTransferForeignKeyChecks(context, true);
  await query(context, 'SET SESSION unique_checks=1');
  if (context.managed.status.dialect === 'mariadb') await query(context, 'SET SESSION check_constraint_checks=1');
}

/** 同一物理表号、列、索引和外键目录都须与本次建表计划吻合。 */
async function verifyTable(context: TransferContext, endpoint: MysqlDataTransferEndpoint, staged: Staged,
  name: string, grants: string[], names: ReadonlyMap<string, string>, foreignInstalled: boolean, lock = false) {
  const { table, id } = await readTransferWriteTarget(context, endpoint, name, '迁移', grants, lock, true);
  const expected = staged.plan;
  if (id !== staged.id || table.columns.length !== expected.fields.length || table.columns.some((column, index) =>
    column.name !== expected.fields[index].column.name || normalizeType(column.type) !== normalizeType(expected.fields[index].column.type) || column.generated))
    throw Error('目标表「' + name + '」的物理身份或字段定义不一致');
  if (await tableComment(context, endpoint, name) !== (foreignInstalled ? expected.comment ?? '' : staged.marker))
    throw Error('目标表「' + name + '」的注释与建表计划不一致');
  const full = await query<{ Field: string; Null: string; Extra: string; Collation: string | null }[]>(context,
    'SHOW FULL COLUMNS FROM ' + qualified(endpoint.database, name));
  if (full.rows.length !== expected.fields.length || full.rows.some((row, index) => {
    const field = expected.fields[index];
    return row.Field !== field.column.name || (row.Null === 'YES') !== field.nullable || /\bauto_increment\b/i.test(row.Extra) !== !!field.identity ||
      (['VARCHAR', 'LONGTEXT'].includes(field.column.typeName) && row.Collation !== 'utf8mb4_bin');
  })) throw Error('目标表「' + name + '」的可空性、自增列或编码不一致');
  const indexes = new Map(table.indexes.map(index => [index.name, index]));
  if (expected.indexes.some(index => {
    const actual = indexes.get(index.name);
    return !actual || actual.kind !== index.kind || JSON.stringify(actual.parts.map(part => part.columnName)) !== JSON.stringify(index.columns);
  })) throw Error('目标表「' + name + '」的主键或索引不一致');
  const plannedKeys = foreignInstalled ? expected.foreign : [];
  const keys = new Map(table.foreignKeys.map(key => [key.name, key]));
  if (table.foreignKeys.length !== plannedKeys.length || plannedKeys.some(key => {
    const actual = keys.get(key.name);
    return !actual || actual.parent.database !== endpoint.database || actual.parent.table !== names.get(key.parent) ||
      JSON.stringify(actual.childColumns) !== JSON.stringify(key.columns) || JSON.stringify(actual.parentColumns) !== JSON.stringify(key.remote) ||
      action(actual.onDelete) !== action(key.onDelete) || action(actual.onUpdate) !== action(key.onUpdate);
  })) throw Error('目标表「' + name + '」的外键绑定不一致');
  const identity = expected.fields.find(field => field.identity)?.identity;
  if (identity && BigInt(await readTransferAutoIncrement(context, endpoint, name)) < BigInt(identity)) throw Error('目标自增编号小于来源预览');
  return table;
}

async function lockStages(context: TransferContext, target: MysqlDataTransferEndpoint, names: string[]) {
  await query(context, 'LOCK TABLES ' + names.map(name => qualified(target.database, name) + ' WRITE').sort().join(', '));
}

/** 只清理能够锁定并证明属于本次操作的中间表，保留外键检查以保护其他表的可能引用。 */
async function cleanup(port: MysqlTransferTargetPort, target: MysqlDataTransferEndpoint, stamp: string, stages: Staged[]) {
  const owned = stages.filter(stage => stage.id);
  if (!owned.length) return;
  await port.target(target, randomUUID(), async context => {
    const facts = await targetFacts(context, target);
    if (facts.stamp !== stamp) throw Error('目标服务器或会话已变化，无法清理中间表');
    await configureWrites(context, facts.mode);
    await lockStages(context, target, owned.map(stage => stage.name));
    try {
      for (const stage of owned) if (await readTransferTableId(context, target, stage.name) !== stage.id) throw Error('中间表身份已变化');
      for (const stage of owned) for (const key of stage.installed) {
        await query(context, 'ALTER TABLE ' + qualified(target.database, stage.name) + ' DROP FOREIGN KEY ' + identifier(key));
        stage.id = await readTransferTableId(context, target, stage.name);
      }
      for (const stage of owned) {
        await query(context, 'DROP TABLE ' + qualified(target.database, stage.name));
        stages.splice(stages.indexOf(stage), 1);
      }
    } finally { await query(context, 'UNLOCK TABLES'); }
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
    const staging = new MysqlDataTransferStaging(plan.key);
    plan.key.fill(0);
    const digestKey = Buffer.from(staging.digestKey);
    const stages: Staged[] = [];
    let renameSubmitted = false, renameAccepted = false, disposed = false;
    let receipt: Extract<PostgresMysqlTransferResult, { status: 'committed' }> | undefined;
    let phase = '核对数据传输预览';
    try {
      return await this.ports.target(input.target, input.taskId, async context => {
        const target = await targetFacts(context, input.target);
        if (target.stamp !== plan.targetStamp) throw Error('目标数据库或会话条件已变化，请重新预览');
        const finals = plan.input.tables.map(table => table.target);
        await assertVacant(context, input.target, finals, target.fold);
        const observed = await prepare(context, plan.input, source, target, staging.digestKey, staging, plan.evidence);
        await configureWrites(context, target.mode);
        const grants = await readTransferTargetGrants(context, '迁移');
        const middle = new Map(observed.plans.map(plan => [plan.target, '_tabrelio_stage_' + randomUUID().replaceAll('-', '')]));
        phase = '创建中间表';
        for (const blueprint of observed.plans) {
          const name = middle.get(blueprint.target)!;
          const created: Staged = { name, marker: 'tabrelio transfer ' + randomUUID(), plan: blueprint, installed: new Set() };
          await query(context, postgresMysqlCreationSql(blueprint, input.target.database, target.facts, middle, created.marker).create, () => { stages.push(created); });
          const id = await readTransferTableId(context, input.target, name);
          if (await tableComment(context, input.target, name) !== created.marker || await readTransferTableId(context, input.target, name) !== id)
            throw Error('无法确认新建中间表身份');
          created.id = id;
        }
        phase = '写入并核对中间表';
        await query(context, 'SET SESSION TRANSACTION ISOLATION LEVEL REPEATABLE READ');
        await query(context, 'START TRANSACTION');
        let slot = 0;
        for (const [index, stage] of stages.entries()) {
          const table = await verifyTable(context, input.target, stage, stage.name, grants, middle, false, true);
          if (stage.plan.entry.mode === 'create-structure') continue;
          const rows = observed.evidence[index].rows;
          const projection = { ...stage.plan.write, name: table.name };
          for await (const batch of staging.read(slot++, projection, rows, context.checkCancelled))
            await writeTransferRows(context, input.target, projection, batch);
        }
        await query(context, 'COMMIT');
        let locked = false;
        try {
          await lockStages(context, input.target, stages.map(stage => stage.name));
          locked = true;
          phase = '安装并核对中间表外键';
          for (const stage of stages) await verifyTable(context, input.target, stage, stage.name, grants, middle, false);
          for (const stage of stages) {
            const statements = postgresMysqlCreationSql(stage.plan, input.target.database, target.facts, middle).foreign;
            for (const [index, statement] of statements.entries()) {
              await query(context, statement);
              // InnoDB 重建可能改变表号，此处始终持有前一对象的排他锁。
              stage.id = await readTransferTableId(context, input.target, stage.name);
              stage.installed.add(stage.plan.foreign[index].name);
            }
            await query(context, 'ALTER TABLE ' + qualified(input.target.database, stage.name) +
              ' COMMENT=' + stringLiteral(stage.plan.comment ?? '', target.facts.noBackslashEscapes));
            stage.id = await readTransferTableId(context, input.target, stage.name);
          }
          const verifyAll = async (names: Map<string, string>) => {
            for (const [index, stage] of stages.entries()) {
              const name = names.get(stage.plan.target)!;
              await verifyTable(context, input.target, stage, name, grants, names, true);
              const expected = observed.evidence[index].rows;
              const actual = await readTransferRows(context, input.target, { ...stage.plan.write, name },
                { rows: expected.records, bytes: expected.bytes }, digestKey);
              if (!sameRows(expected, actual)) throw Error('表「' + name + '」回读与来源预览不一致');
            }
          };
          phase = '核对发布前的字段、外键和记录';
          await verifyAll(middle);
          await assertVacant(context, input.target, finals, target.fold);
          await staging.dispose();
          disposed = true;
          if (target.facts.dialect === 'mariadb') {
            // MariaDB 拒绝同会话在 LOCK TABLES 下重命名。释放后立刻执行原子重命名，再锁定正式表逐一复核。
            await query(context, 'UNLOCK TABLES');
            locked = false;
          }
          phase = '发布正式表名';
          const rename = 'RENAME TABLE ' + stages.map(stage => qualified(input.target.database, stage.name) + ' TO ' +
            qualified(input.target.database, stage.plan.target)).join(', ');
          await query(context, rename, () => { renameSubmitted = true; });
          renameAccepted = true;
          if (!locked) { await lockStages(context, input.target, finals); locked = true; }
          const published = new Map(finals.map(name => [name, name]));
          await verifyAll(published);
          receipt = { status: 'committed', tables: stages.map((stage, index) => ({ target: stage.plan.target, records: observed.evidence[index].rows.records, created: true })) };
          return receipt;
        } finally { if (locked) await query(context, 'UNLOCK TABLES'); }
      }, { tables: plan.input.tables.map(table => table.target), protected: () => renameSubmitted });
    } catch (reason) {
      if (receipt) return { ...receipt, message: '建表和记录已核对，独立连接收尾待确认' };
      const code = (reason as { code?: string })?.code;
      if (renameAccepted) return { status: 'publishedUnverified', message: '服务器已确认发布正式表名，发布后回读未获确认，请核对目标库' };
      if (renameSubmitted && code !== 'ER_TABLE_EXISTS_ERROR')
        return { status: 'unknown', message: '正式表名的发布回执未知，请核对目标库' };
      if (!stages.length) throw reason;
      try { await cleanup(this.ports, input.target, plan.targetStamp, stages); }
      catch { /* 保留无法证明安全清理的中间表，不按名称猜测归属。 */ }
      const detail = code && /^ER_[A-Z0-9_]{1,70}$/.test(code) ? '（' + code + '）' : '';
      return { status: stages.length ? 'notPublished' : 'rolledBack',
        message: (code === 'ER_TABLE_EXISTS_ERROR' ? '目标同名关系已存在' : phase + '失败' + detail) + '，正式表名未发布' +
          (stages.length ? '，待核对中间表 ' + stages.map(stage => stage.name).join('、') : '，中间表已清理') };
    } finally {
      try { if (!disposed) await staging.dispose(); }
      finally { digestKey.fill(0); this.running = false; }
    }
  }
}
