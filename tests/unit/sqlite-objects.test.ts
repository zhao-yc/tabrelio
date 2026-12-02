import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { fork, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { DatabaseSync } from 'node:sqlite';
import { buildSqliteWorker as build } from '../helpers/buildSqliteWorker';
import type { SqliteConnectionProfile, TaskEvent } from '../../src/shared/contracts';
import type { SqliteProcessExit, SqliteProcessTransport, SqliteWorkerRequest, SqliteWorkerResponse } from '../../src/engine/sqlite/protocol';
import { assertSqliteObjectsFactTransition, sqliteObjectsFactSchema, sqliteObjectsInspectionSchema, sqliteObjectsPreviewOutputSchema, sqliteObjectsOutcomeSchema, type SqliteObjectsInspectOutput, type SqliteObjectsPreviewOutput, type SqliteObjectsFact, type SqliteObjectsOutcome } from '../../src/shared/sqliteObjects';

vi.mock('electron', () => ({ utilityProcess: { fork: () => { throw Error('SQLite对象单元只允许本例登记的native子进程'); } } }));
import { SqliteRuntime } from '../../src/main/sqliteRuntime';
import { EngineBroker } from '../../src/main/broker';

interface ProcessRecord { child: ChildProcess; sent: SqliteWorkerRequest[]; kills: number; exited: Promise<SqliteProcessExit>; }
const directories: string[] = [], processes: ProcessRecord[] = [], applications = new Set<SqliteRuntime>();
let worker: string, bundleDirectory: string, retained = false, serial = 0;
/** 暂停准确真实回执，不模拟CREATE、事务或OS退出事实。 */
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(yes => { resolve = yes; }); return { promise, resolve }; }
beforeAll(async () => { bundleDirectory = mkdtempSync(join(tmpdir(), 'dbark-sqlite-objects-build-')); worker = join(bundleDirectory, 'worker.cjs'); await build({ entryPoints: ['src/engine/sqlite/worker.ts'], outfile: worker, bundle: true, packages: 'external', platform: 'node', format: 'cjs', target: 'node22' }); });
/** 只有本例准确退出的独占目录可删，失败库和原始数据保留。 */
function remove(directory: string): void { expect(dirname(resolve(directory))).toBe(resolve(tmpdir())); expect(basename(directory).startsWith('dbark-sqlite-objects-')).toBe(true); rmSync(directory, { recursive: true, force: true }); }
afterEach(async context => { const failed = context.task.result?.state === 'fail'; retained ||= failed; vi.useRealTimers(); for (const app of applications) await app.forceClose(); applications.clear(); for (const record of processes.splice(0)) { if (record.child.exitCode === null && record.child.signalCode === null) record.child.kill(); await record.exited; } for (const directory of directories.splice(0)) if (!failed) remove(directory); });
afterAll(() => { if (!retained) remove(bundleDirectory); });
/** 原值包含int64和BLOB；view有两条真实INSTEAD OF trigger，外部依赖不归本次编辑所有。 */
function fixture(sql = "CREATE TABLE subject(id INTEGER PRIMARY KEY,note TEXT,\"on\" TEXT,payload); CREATE INDEX subject_index ON subject(note); CREATE TABLE audit(kind TEXT,note TEXT); INSERT INTO subject(id,note,payload) VALUES(1,'甲',9223372036854775807),(2,'乙',X'00ff'); CREATE VIEW viewed AS SELECT id,note FROM subject; CREATE VIEW dependent AS SELECT * FROM viewed; CREATE TRIGGER view_insert INSTEAD OF INSERT ON viewed BEGIN INSERT INTO subject(id,note) VALUES(NEW.id,NEW.note); END; CREATE TRIGGER view_update INSTEAD OF UPDATE ON viewed BEGIN UPDATE subject SET note=NEW.note WHERE id=OLD.id; END; CREATE TRIGGER source_update AFTER UPDATE OF note ON subject BEGIN INSERT INTO audit VALUES('old',NEW.note); END"): SqliteConnectionProfile { const directory = mkdtempSync(join(tmpdir(), 'dbark-sqlite-objects-')); directories.push(directory); const path = join(directory, '原库中文🚢.sqlite'), db = new DatabaseSync(path); try { db.exec(sql); } finally { db.close(); } return { id: '对象连接', name: '合成对象库', group: '', color: '#123456', dialect: 'sqlite', sqlite: { filePath: path, readOnly: false, busyTimeoutMs: 0 } }; }
function disk<T>(profile: SqliteConnectionProfile, action: (db: InstanceType<typeof DatabaseSync>) => T): T { const db = new DatabaseSync(profile.sqlite.filePath!); try { return action(db); } finally { db.close(); } }
function definitions(profile: SqliteConnectionProfile) { return disk(profile, db => db.prepare('SELECT type,name,tbl_name,rootpage,sql FROM sqlite_schema ORDER BY type,name').all()); }
function data(profile: SqliteConnectionProfile) { return disk(profile, db => db.prepare("SELECT id,note,typeof(payload) AS t,CASE typeof(payload) WHEN 'integer' THEN CAST(payload AS TEXT) ELSE hex(payload) END AS payload FROM subject ORDER BY id").all()); }
function transport(observe?: (message: SqliteWorkerResponse, forward: () => void, record: ProcessRecord) => void, intercept?: (message: SqliteWorkerRequest) => boolean): SqliteProcessTransport {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key, value]) => value !== undefined && !/^DBARK_/i.test(key) && !['NODE_OPTIONS', 'NODE_PATH', 'ELECTRON_RUN_AS_NODE'].includes(key)));
  const child = fork(worker, [], { env, execArgv: [], serialization: 'advanced', stdio: ['ignore', 'pipe', 'pipe', 'ipc'], windowsHide: true }); child.stdout!.resume(); child.stderr!.resume(); const record: ProcessRecord = { child, sent: [], kills: 0, exited: new Promise<SqliteProcessExit>(yes => child.once('exit', (code, signal) => yes({ code, signal }))) }; processes.push(record);
  return { send: message => { record.sent.push(message); if (!intercept?.(message)) child.send(message, error => { if (error) child.kill(); }); }, onMessage(listener) { const receive = (message: SqliteWorkerResponse) => observe ? observe(message, () => listener(message), record) : listener(message); child.on('message', receive); return () => child.off('message', receive); }, terminate: () => { record.kills++; return child.kill(); }, exited: record.exited };
}
function runtime(profile: SqliteConnectionProfile, createTransport: () => SqliteProcessTransport = transport) { const events: TaskEvent[] = [], app = new SqliteRuntime({ resolveProfile: id => id === profile.id ? profile : undefined, createTransport, emit: event => events.push(structuredClone(event)) }); applications.add(app); return { app, events }; }
async function inspect(app: SqliteRuntime, profile: SqliteConnectionProfile, kind: 'view' | 'trigger' = 'view', name = 'viewed', action: 'create' | 'replace' | 'drop' = 'replace'): Promise<SqliteObjectsInspectOutput> { return sqliteObjectsInspectionSchema.parse(await app.request('sqlite.objects.inspect', { connectionId: profile.id, database: 'main', kind, name, action, taskId: '对象目录' + ++serial, assertCurrent: () => {} })); }
async function preview(app: SqliteRuntime, catalogue: SqliteObjectsInspectOutput, sql: string | undefined = catalogue.action === 'drop' ? undefined : 'CREATE VIEW viewed AS SELECT id,note FROM subject WHERE id>0'): Promise<SqliteObjectsPreviewOutput> { return sqliteObjectsPreviewOutputSchema.parse(await app.request('sqlite.objects.preview', { catalogueId: catalogue.catalogueId, sql, taskId: '对象预览' + ++serial, assertCurrent: () => {} })); }
function apply(app: SqliteRuntime, plan: SqliteObjectsPreviewOutput, record?: (fact: SqliteObjectsFact) => void, acknowledgements = plan.requiredAcknowledgements) { const facts: SqliteObjectsFact[] = [], input = { previewId: plan.previewId, confirmation: plan.confirmation, acknowledgements, taskId: '对象提交' + ++serial, operationId: randomUUID(), assertCurrent: () => {}, recordObjectsFact: (fact: SqliteObjectsFact) => { sqliteObjectsFactSchema.parse(fact); if (facts.length) assertSqliteObjectsFactTransition(facts.at(-1)!, fact); record?.(fact); facts.push(structuredClone(fact)); } }; return { input, facts, result: (app.request('sqlite.objects.apply', input) as Promise<SqliteObjectsOutcome>).then(value => sqliteObjectsOutcomeSchema.parse(value)) }; }

describe('SQLite视图触发器对象管理完整native目录与独立事务', () => {
  it('RO目录/预览零CREATE；替换VIEW原文恢复两条attached trigger，保留其它定义/root/精确数据', async () => {
    const profile = fixture(), before = data(profile), original = definitions(profile), { app, events } = runtime(profile), catalogue = await inspect(app, profile); expect(catalogue).toMatchObject({ action: 'replace', exists: true }); expect(catalogue.attachedTriggers.map(value => value.name)).toEqual(['view_insert', 'view_update']); expect(await processes[0].exited).toEqual({ code: 0, signal: null });
    const plan = await preview(app, catalogue); expect(plan.sql).toEqual(['DROP VIEW main."viewed"', 'CREATE VIEW viewed AS SELECT id,note FROM subject WHERE id>0', ...catalogue.attachedTriggers.map(value => value.sql)]); expect(plan.attachedTriggerCount).toBe(2); expect(plan.requiredAcknowledgements).toContain('attached-view-triggers'); expect(processes.every(record => !record.sent.some(message => message.kind === 'execute' && /^(?:DROP|CREATE)/i.test(message.sql)))).toBe(true);
    const operation = apply(app, plan); expect(await operation.result).toMatchObject({ outcome: 'committed', definitionVerified: true, fact: { requestedStatements: 4, completedStatements: 4, commitAcknowledged: true } }); expect(data(profile)).toEqual(before); const after = definitions(profile); expect(after.filter(value => value.name !== 'viewed')).toEqual(original.filter(value => value.name !== 'viewed'));
    const writer = processes.at(-1)!; expect(writer.sent.filter(message => message.kind === 'execute' && message.createGuard).map(message => message.kind === 'execute' ? message.createGuard?.name : '')).toEqual(['viewed', 'view_insert', 'view_update']); expect(writer.sent.some(message => message.kind === 'execute' && message.sql === 'SELECT * FROM main."viewed" LIMIT 0')).toBe(true);
    disk(profile, db => { db.exec('BEGIN'); try { db.exec("INSERT INTO viewed(id,note) VALUES(3,'未来'); UPDATE viewed SET note='更新' WHERE id=1"); expect(db.prepare('SELECT note FROM subject WHERE id=3').get()!.note).toBe('未来'); expect(db.prepare('SELECT note FROM audit').all()).toEqual([{ note: '更新' }]); } finally { db.exec('ROLLBACK'); } }); expect(data(profile)).toEqual(before);
    expect(events.filter(event => event.taskId === operation.input.taskId).at(-1)).toMatchObject({ status: 'completed', sqliteObjects: { commitAcknowledged: true } }); expect(events.every(event => !event.executionSql && !event.message.includes(profile.sqlite.filePath!) && !event.message.includes('WHERE id>0'))).toBe(true);
  });

  it('create新VIEW与带完整多语句body的TRIGGER不触发数据；quote/Unicode名称准确保存', async () => {
    const profile = fixture(), before = data(profile), { app } = runtime(profile), name = '新视图"🚢', quote = '"' + name.replaceAll('"', '""') + '"', catalogue = await inspect(app, profile, 'view', name, 'create'); expect(catalogue).toMatchObject({ exists: false, sourceSql: null, attachedTriggers: [] }); expect((await apply(app, await preview(app, catalogue, 'CREATE VIEW main.' + quote + ' AS SELECT id,note FROM subject')).result).outcome).toBe('committed');
    const trigger = await inspect(app, profile, 'trigger', 'new_trigger', 'create'); expect((await apply(app, await preview(app, trigger, "CREATE TRIGGER new_trigger AFTER UPDATE OF \"on\" ON subject BEGIN INSERT INTO audit VALUES('new','正文;一'); INSERT INTO audit VALUES('new','正文二'); END")).result).outcome).toBe('committed'); expect(data(profile)).toEqual(before); expect(disk(profile, db => db.prepare('SELECT * FROM audit').all())).toEqual([]);
    disk(profile, db => { db.exec('BEGIN'); try { db.exec('UPDATE subject SET "on"=\'未来触发\' WHERE id=1'); expect(db.prepare("SELECT note FROM audit WHERE kind='new'").all()).toEqual([{ note: '正文;一' }, { note: '正文二' }]); } finally { db.exec('ROLLBACK'); } }); expect(data(profile)).toEqual(before);
  });

  it.each([
    { description: '反序补建依赖', base: 'SELECT note FROM subject', outcome: 'committed' },
    { description: '缺少依赖整批回滚', base: 'SELECT note FROM missing', outcome: 'rolled-back' },
    { description: '输出列不匹配整批回滚', base: 'SELECT note, id FROM subject', outcome: 'rolled-back' },
  ])('$description，并在准确回执记录全部目标', async ({ base, outcome }) => {
    const profile = fixture(), { app } = runtime(profile);
    const snapshot = definitions(profile);
    const names = ['a_summary', 'z_detail'];
    const [summary, detail] = await Promise.all(names.map(async name => sqliteObjectsInspectionSchema.parse(
      await app.request('sqlite.objects.inspect', {
        connectionId: profile.id, database: 'main', kind: 'view', name, action: 'create', expectedViewColumns: ['note'],
        taskId: '视图目录' + ++serial, assertCurrent: () => {},
      }))));
    const plan = sqliteObjectsPreviewOutputSchema.parse(await app.request('sqlite.objects.preview', {
      catalogueId: summary.catalogueId, sql: 'CREATE VIEW a_summary AS SELECT * FROM z_detail',
      additional: [{ catalogueId: detail.catalogueId, sql: 'CREATE VIEW z_detail AS ' + base }],
      taskId: '批量视图预览' + ++serial, assertCurrent: () => {},
    }));
    expect(plan).toMatchObject({ views: names, confirmation: 'main' });
    expect(definitions(profile)).toEqual(snapshot);
    const submission = apply(app, plan);
    const result = await submission.result;
    expect(result).toMatchObject({ outcome, definitionVerified: outcome === 'committed',
      fact: { views: names, requestedStatements: 2, completedStatements: 2 } });
    expect(submission.facts.every(fact => fact.views?.join() === names.join())).toBe(true);
    if (outcome === 'rolled-back') {
      expect(result.fact.rollbackAcknowledged).toBe(true);
      expect(definitions(profile)).toEqual(snapshot);
    } else {
      expect(result.fact.commitAcknowledged).toBe(true);
      expect(disk(profile, db => db.prepare('SELECT note FROM a_summary ORDER BY note').all())).toEqual([{ note: '乙' }, { note: '甲' }]);
    }
  });

  it.each([false, true])('同批补建并替换两个视图，恢复所有触发器后再校验（列改名=%s）', async invalid => {
    const profile = fixture(), { app } = runtime(profile);
    disk(profile, db => db.exec(`CREATE TRIGGER dep_insert INSTEAD OF INSERT ON dependent
      BEGIN INSERT INTO audit VALUES('dependent', NEW.note); END`));
    const snapshot = definitions(profile);
    const selections = [
      { name: 'viewed', action: 'replace', body: 'SELECT id,note FROM foundation', columns: ['id', 'note'] },
      { name: 'foundation', action: 'create', body: 'SELECT id,upper(note) AS note FROM subject', columns: ['id', 'note'] },
      { name: 'dependent', action: 'replace', body: invalid ? 'SELECT id,note AS renamed FROM viewed' : 'SELECT id,note FROM viewed',
        columns: ['id', invalid ? 'renamed' : 'note'] },
    ];
    const entries = [];
    for (const { name, action, columns, body } of selections) {
      const catalogue = sqliteObjectsInspectionSchema.parse(await app.request('sqlite.objects.inspect', {
        connectionId: profile.id, database: 'main', kind: 'view', name, action, expectedViewColumns: columns,
        taskId: '混合视图目录' + ++serial, assertCurrent: () => {},
      }));
      entries.push({ catalogueId: catalogue.catalogueId, sql: `CREATE VIEW ${name} AS ${body}` });
    }
    const [first, ...additional] = entries;
    const plan = sqliteObjectsPreviewOutputSchema.parse(await app.request('sqlite.objects.preview', {
      ...first, additional, taskId: '视图混合同步预览' + ++serial, assertCurrent: () => {},
    }));
    const viewReplacements = [{ name: 'viewed', attachedTriggerCount: 2 }, { name: 'dependent', attachedTriggerCount: 1 }];
    expect(plan).toMatchObject({ confirmation: 'main', views: selections.map(item => item.name), viewReplacements, attachedTriggerCount: 3 });
    expect(plan.requiredAcknowledgements).toEqual(['definition-effects', 'native-validation', 'dependent-objects', 'attached-view-triggers']);
    expect(plan.sql.slice(5)).toEqual(['view_insert', 'view_update', 'dep_insert'].map(name => snapshot.find(row => row.name === name)?.sql));
    expect(definitions(profile)).toEqual(snapshot);
    const submission = apply(app, plan);
    const result = await submission.result;
    expect(result).toMatchObject({ outcome: invalid ? 'rolled-back' : 'committed', definitionVerified: !invalid,
      fact: { viewReplacements, requestedStatements: 8, completedStatements: 8 } });
    if (invalid) {
      expect(result.message).toContain('目标触发器无法编译');
      expect(result.fact.rollbackAcknowledged).toBe(true);
      expect(definitions(profile)).toEqual(snapshot);
    } else {
      expect(result.fact.commitAcknowledged).toBe(true);
      expect(definitions(profile).filter(row => row.type === 'trigger')).toEqual(snapshot.filter(row => row.type === 'trigger'));
      disk(profile, db => {
        expect(db.prepare('SELECT * FROM dependent ORDER BY id').all()).toEqual([{ id: 1, note: '甲' }, { id: 2, note: '乙' }]);
        expect(db.prepare('SELECT * FROM audit').all()).toEqual([]);
        db.exec("INSERT INTO dependent(id,note) VALUES(3,'写入')");
        expect(db.prepare('SELECT * FROM audit').all()).toEqual([{ kind: 'dependent', note: '写入' }]);
      });
    }
  });

  it('broken既有VIEW可读取修复，不SELECT旧定义；新VIEW必须通过native LIMIT0解析', async () => {
    const profile = fixture('CREATE TABLE subject(id INTEGER PRIMARY KEY,note TEXT,payload); INSERT INTO subject VALUES(1,\'修复原值\',NULL); CREATE VIEW viewed AS SELECT missing FROM nowhere'), { app } = runtime(profile), catalogue = await inspect(app, profile); expect(catalogue.sourceSql).toContain('nowhere'); const first = await preview(app, catalogue, 'CREATE VIEW viewed AS SELECT id,note FROM subject'); expect((await apply(app, first).result).outcome).toBe('committed'); expect(disk(profile, db => db.prepare('SELECT * FROM viewed').all())).toEqual([{ id: 1, note: '修复原值' }]);
    const current = await inspect(app, profile), before = definitions(profile), plan = await preview(app, current, 'CREATE VIEW viewed AS SELECT missing FROM nowhere'); expect(await apply(app, plan).result).toMatchObject({ outcome: 'rolled-back', fact: { completedStatements: 2, rollbackAcknowledged: true } }); expect(definitions(profile)).toEqual(before);
  });

  it('循环VIEW原生table_list行为必须实测，inspect/replace能修复而不执行旧循环定义', async () => {
    const profile = fixture('CREATE TABLE subject(id INTEGER PRIMARY KEY,note TEXT,payload); INSERT INTO subject VALUES(1,\'循环修复\',NULL); CREATE VIEW viewed AS SELECT * FROM loop; CREATE VIEW loop AS SELECT * FROM viewed'), { app } = runtime(profile), catalogue = await inspect(app, profile); expect(catalogue.sourceSql).toContain('loop'); expect(catalogue.eligibleRelations).toEqual(expect.arrayContaining([{ name: 'viewed', kind: 'view' }, { name: 'loop', kind: 'view' }]));
    const plan = await preview(app, catalogue, 'CREATE VIEW viewed AS SELECT id,note FROM subject'); expect((await apply(app, plan).result).outcome).toBe('committed'); expect(disk(profile, db => db.prepare('SELECT * FROM loop').all())).toEqual([{ id: 1, note: '循环修复' }]);
  });

  it('view附属trigger的ON大小写alias按真实tbl_name归属，原SQL逐字恢复且仍能处理未来DML', async () => {
    const profile = fixture('CREATE TABLE subject(id INTEGER PRIMARY KEY,note TEXT,payload); CREATE VIEW viewed AS SELECT id,note FROM subject; CREATE TRIGGER alias_insert INSTEAD OF INSERT ON VIEWED BEGIN INSERT INTO subject(id,note) VALUES(NEW.id,NEW.note); END'), { app } = runtime(profile), original = disk(profile, db => db.prepare("SELECT tbl_name,sql FROM sqlite_schema WHERE name='alias_insert'").get()!); expect(original.tbl_name).toBe('VIEWED');
    const catalogue = await inspect(app, profile); expect(catalogue.attachedTriggers).toEqual([{ name: 'alias_insert', sql: original.sql }]); expect((await apply(app, await preview(app, catalogue)).result).outcome).toBe('committed'); expect(disk(profile, db => db.prepare("SELECT tbl_name,sql FROM sqlite_schema WHERE name='alias_insert'").get())).toEqual(original); disk(profile, db => { db.exec('BEGIN'); try { db.exec("INSERT INTO viewed(id,note) VALUES(1,'alias未来')"); expect(db.prepare('SELECT note FROM subject').get()!.note).toBe('alias未来'); } finally { db.exec('ROLLBACK'); } });
    const drop = await inspect(app, profile, 'view', 'viewed', 'drop'); expect(drop.attachedTriggers).toEqual([{ name: 'alias_insert', sql: original.sql }]); expect((await apply(app, await preview(app, drop)).result).outcome).toBe('committed'); expect(definitions(profile).some(object => object.name === 'alias_insert' || object.name === 'viewed')).toBe(false);
  });

  it.each(['syntax', 'multi'] as const)('replace VIEW %s失败原DROP和attached trigger恢复为原样，源数据未动', async mode => {
    const profile = fixture(), before = data(profile), schema = definitions(profile), { app } = runtime(profile), sql = mode === 'syntax' ? 'CREATE VIEW viewed AS SELECT FROM subject' : "CREATE VIEW viewed AS SELECT id,note FROM subject; DELETE FROM subject", plan = await preview(app, await inspect(app, profile), sql); expect(plan.sql[1]).toBe(sql); expect(await apply(app, plan).result).toMatchObject({ outcome: 'rolled-back', fact: { requestedStatements: 4, completedStatements: 1, rollbackAcknowledged: true } }); expect(definitions(profile)).toEqual(schema); expect(data(profile)).toEqual(before);
  });

  it('create多句SQL第一条CREATE尚未step，DROP/TRIGGER同名空间和错误kind/名称不混淆', async () => {
    const profile = fixture(), before = definitions(profile), { app } = runtime(profile), create = await inspect(app, profile, 'view', 'new_view', 'create'), plan = await preview(app, create, 'CREATE VIEW new_view AS SELECT * FROM subject; DELETE FROM subject'); expect(await apply(app, plan).result).toMatchObject({ outcome: 'rolled-back', fact: { completedStatements: 0 } }); expect(definitions(profile)).toEqual(before);
    await expect(inspect(app, profile, 'view', 'subject', 'create')).rejects.toThrow('占用'); await expect(inspect(app, profile, 'view', 'VIEWED', 'create')).rejects.toThrow('占用'); await expect(inspect(app, profile, 'trigger', 'viewed', 'replace')).rejects.toThrow('不存在');
    const sameName = await inspect(app, profile, 'trigger', 'viewed', 'create'); expect((await apply(app, await preview(app, sameName, 'CREATE TRIGGER viewed AFTER INSERT ON subject BEGIN SELECT 1; END')).result).outcome).toBe('committed'); const dropTrigger = await inspect(app, profile, 'trigger', 'viewed', 'drop'); expect((await apply(app, await preview(app, dropTrigger)).result).outcome).toBe('committed'); expect((await inspect(app, profile)).target.kind).toBe('view');
  });

  it('table与trigger可同名，既有trigger名也不阻止新view，guard与后验均按kind区分', async () => {
    const profile = fixture(), { app } = runtime(profile), tableName = await inspect(app, profile, 'trigger', 'subject', 'create'); expect((await apply(app, await preview(app, tableName, 'CREATE TRIGGER subject AFTER INSERT ON subject BEGIN SELECT 1; END')).result).outcome).toBe('committed');
    const triggerName = await inspect(app, profile, 'view', 'source_update', 'create'); expect((await apply(app, await preview(app, triggerName, 'CREATE VIEW source_update AS SELECT id,note FROM subject')).result).outcome).toBe('committed'); const all = definitions(profile); expect(all.filter(value => value.name === 'subject').map(value => value.type).sort()).toEqual(['table', 'trigger']); expect(all.filter(value => value.name === 'source_update').map(value => value.type).sort()).toEqual(['trigger', 'view']);
  });

  it('trigger替换可换准确ON表，原生允许无效UPDATE OF列但不声称未来触发正确', async () => {
    const profile = fixture(), { app } = runtime(profile), catalogue = await inspect(app, profile, 'trigger', 'source_update'); expect((await apply(app, await preview(app, catalogue, "CREATE TRIGGER source_update AFTER UPDATE OF nonexistent ON SUBJECT BEGIN INSERT INTO audit VALUES('new',NEW.note); END")).result).outcome).toBe('committed');
    disk(profile, db => { db.exec('BEGIN'); try { db.exec("UPDATE subject SET note='未来' WHERE id=1"); expect(db.prepare('SELECT * FROM audit').all()).toEqual([]); } finally { db.exec('ROLLBACK'); } });
  });

  it('eligible关系不含virtual/shadow/sys，trigger ON其它非白名单目标不能借定义入口写入', async () => {
    const profile = fixture(); disk(profile, db => db.exec('CREATE VIRTUAL TABLE fts USING fts5(value)')); const { app } = runtime(profile), catalogue = await inspect(app, profile, 'trigger', 'new_trigger', 'create'); expect(catalogue.eligibleRelations.map(relation => relation.name)).toEqual(expect.arrayContaining(['subject', 'viewed'])); expect(catalogue.eligibleRelations.some(relation => /^(?:fts|sqlite_)/i.test(relation.name))).toBe(false);
    const original = definitions(profile), plan = await preview(app, catalogue, 'CREATE TRIGGER new_trigger AFTER INSERT ON fts_data BEGIN SELECT 1; END'); expect(await apply(app, plan).result).toMatchObject({ outcome: 'rolled-back', fact: { completedStatements: 0 } }); expect(definitions(profile)).toEqual(original);
  });

  it('drop VIEW原生删除附属trigger但保留外部引用定义，drop TRIGGER保留原表及数据', async () => {
    const profile = fixture(), original = definitions(profile), before = data(profile), { app } = runtime(profile), catalogue = await inspect(app, profile, 'view', 'viewed', 'drop'), plan = await preview(app, catalogue); expect(plan.requiredAcknowledgements).toContain('attached-view-triggers'); expect(plan.sql).toEqual(['DROP VIEW main."viewed"']); expect((await apply(app, plan).result).outcome).toBe('committed'); expect(definitions(profile)).toEqual(original.filter(value => !['viewed', 'view_insert', 'view_update'].includes(String(value.name)))); expect(data(profile)).toEqual(before);
    const trigger = await inspect(app, profile, 'trigger', 'source_update', 'drop'); expect((await apply(app, await preview(app, trigger)).result).outcome).toBe('committed'); expect(data(profile)).toEqual(before); expect(disk(profile, db => db.prepare("SELECT sql FROM sqlite_schema WHERE name='dependent'").get()!.sql)).toBe(original.find(value => value.name === 'dependent')!.sql);
  });

  it('preview后普通数据变化可保留，DDL及对象DROP/CREATE ABA拒绝旧能力，替换物理文件不写新文件', async () => {
    const profile = fixture(), { app } = runtime(profile), catalogue = await inspect(app, profile), plan = await preview(app, catalogue); disk(profile, db => db.exec("INSERT INTO subject(id,note) VALUES(3,'合法新增')")); expect((await apply(app, plan).result).outcome).toBe('committed'); expect(data(profile)).toHaveLength(3);
    const current = await inspect(app, profile), stale = await preview(app, current); disk(profile, db => db.exec('DROP VIEW viewed; CREATE VIEW viewed AS SELECT id,note FROM subject WHERE id>0')); expect(await apply(app, stale).result).toMatchObject({ outcome: 'rolled-back', fact: { completedStatements: 0 } }); const next = await preview(app, await inspect(app, profile)); renameSync(profile.sqlite.filePath!, profile.sqlite.filePath! + '.原件'); const db = new DatabaseSync(profile.sqlite.filePath!); try { db.exec('CREATE TABLE subject(id INTEGER PRIMARY KEY,note TEXT,payload); CREATE VIEW viewed AS SELECT id,note FROM subject'); } finally { db.close(); } expect((await apply(app, next).result).outcome).toBe('not-sent');
  });

  it('readonly/错误确认/缺少风险项均在RW前拒绝且消费准确编号，不以任务重用重放DDL', async () => {
    const profile = fixture(); profile.sqlite.readOnly = true; const { app } = runtime(profile), catalogue = await inspect(app, profile), plan = await preview(app, catalogue), count = processes.length; const operation = apply(app, plan); expect((await operation.result).outcome).toBe('not-sent'); expect(processes).toHaveLength(count); await expect(app.request('sqlite.objects.apply', { ...operation.input, taskId: '不重放' })).rejects.toThrow('失效'); await app.request('connections.close', { id: profile.id }); profile.sqlite.readOnly = false;
    const current = await inspect(app, profile), wrong = await preview(app, current), before = processes.length; expect((await apply(app, { ...wrong, confirmation: 'main.其它对象' }).result).outcome).toBe('not-sent'); expect(processes).toHaveLength(before); const incomplete = await preview(app, current); expect((await apply(app, incomplete, undefined, ['definition-effects']).result).outcome).toBe('not-sent'); await expect(apply(app, incomplete).result).rejects.toThrow('失效');
  });

  it('独立busy0不借用户事务或TEMP，明确rollback后新预览才执行', async () => {
    const profile = fixture(), { app } = runtime(profile), { sessionId } = await app.request('sessions.open', { connectionId: profile.id, database: 'main' }); await app.request('query.execute', { sessionId, taskId: '原用户事务', sql: "CREATE TEMP TABLE marker(n); INSERT INTO marker VALUES(9); BEGIN; INSERT INTO subject(id,note) VALUES(3,'未提交')", maxRows: 100 }); const catalogue = await inspect(app, profile), plan = await preview(app, catalogue); expect((await apply(app, plan).result).outcome).toBe('not-sent'); expect(await app.request('query.sessionState', { sessionId })).toMatchObject({ transactionOpen: true }); expect((await app.request('query.execute', { sessionId, taskId: '原TEMP', sql: 'SELECT n FROM marker', maxRows: 100 })).results[0].rows).toEqual([{ c0: '9' }]); await app.request('query.transaction', { sessionId, action: 'rollback' }); expect((await apply(app, await preview(app, catalogue)).result).outcome).toBe('committed'); expect(data(profile)).toHaveLength(2);
  });

  it('原DROP完成后CREATE header取消会恢复原view和全部trigger，旧任务不干扰后继', async () => {
    const profile = fixture(), before = definitions(profile), reached = deferred<void>(); let armed = false; const { app } = runtime(profile, () => transport((message, forward) => { if (armed && message.kind === 'statement' && message.sql.startsWith('CREATE VIEW')) { armed = false; reached.resolve(); } else forward(); })), catalogue = await inspect(app, profile), plan = await preview(app, catalogue); armed = true; const operation = apply(app, plan); await reached.promise; await app.request('query.cancel', { taskId: operation.input.taskId }); expect(await operation.result).toMatchObject({ outcome: 'rolled-back', fact: { completedStatements: 1, rollbackAcknowledged: true } }); expect(definitions(profile)).toEqual(before); expect(processes.at(-1)!.kills).toBe(0); const next = await preview(app, catalogue); await app.request('query.cancel', { taskId: operation.input.taskId }); expect((await apply(app, next).result).outcome).toBe('committed');
  });

  it('COMMIT已发送后cancel/close/forceClose/release只等待准确ACK，不强杀writer', async () => {
    const profile = fixture(), reached = deferred<void>(); let armed = false, release!: () => void; const { app } = runtime(profile, () => transport((message, forward) => { if (armed && message.kind === 'statement' && message.sql === 'COMMIT') { release = forward; reached.resolve(); } else forward(); })), catalogue = await inspect(app, profile), plan = await preview(app, catalogue); armed = true; const operation = apply(app, plan); await reached.promise; const record = processes.at(-1)!, count = record.sent.length; let cancelled = false; const cancel = app.request('query.cancel', { taskId: operation.input.taskId }).then(() => { cancelled = true; }); await app.request('sqlite.objects.release', { catalogueId: catalogue.catalogueId }); const close = app.request('connections.close', { id: profile.id }), force = app.forceClose(); await delay(20); expect(cancelled).toBe(false); expect(record.kills).toBe(0); expect(record.sent).toHaveLength(count); release(); expect((await operation.result).outcome).toBe('committed'); await Promise.all([cancel, close, force]); expect(record.kills).toBe(0);
  });

  it.each([true, false])('COMMIT落盘后丢completed，statementEnd=%s保持ACK/unknown，兄弟cap不能重放', async acknowledged => {
    const profile = fixture(); let armed = false; const { app } = runtime(profile, () => transport((message, forward, record) => { const last = record.sent.filter(value => value.kind === 'execute').at(-1); if (armed && last?.kind === 'execute' && last.sql === 'COMMIT') { if (message.kind === 'statementEnd') { if (acknowledged) forward(); record.child.kill(); return; } if (message.kind === 'completed') return; } forward(); })), catalogue = await inspect(app, profile), plan = await preview(app, catalogue), sibling = await preview(app, catalogue); armed = true; expect(await apply(app, plan).result).toMatchObject({ outcome: acknowledged ? 'committed' : 'unknown', cleanupWarning: true, fact: { completedStatements: 4, commitMayHaveBeenSent: true, commitAcknowledged: acknowledged } }); expect(disk(profile, db => db.prepare("SELECT sql FROM sqlite_schema WHERE name='viewed'").get()!.sql)).toContain('WHERE id>0'); await expect(apply(app, sibling).result).rejects.toThrow('失效');
  });

  it.each([false, true])('在途RO pin跨自然TTL不杀原任务，显式release=%s撤迟到预览', async revoked => {
    const profile = fixture(), reached = deferred<void>(); let hold = false, release!: () => void; const { app } = runtime(profile, () => transport((message, forward) => { if (hold && message.kind === 'statement' && message.sql === 'BEGIN') { hold = false; release = forward; reached.resolve(); } else forward(); })), catalogue = await inspect(app, profile); hold = true; const pending = preview(app, catalogue), observed = pending.then(value => ({ value }), reason => ({ reason })); await reached.promise; vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(Date.now() + 5 * 60 * 1000 + 1); try { await expect(preview(app, catalogue)).rejects.toThrow('失效'); if (revoked) await app.request('sqlite.objects.release', { catalogueId: catalogue.catalogueId }); release(); const result = await observed; if (revoked) expect('reason' in result).toBe(true); else { expect('value' in result).toBe(true); if ('value' in result) expect((await apply(app, result.value).result).outcome).toBe('committed'); } } finally { vi.useRealTimers(); }
  });

  it('同步持久拒绝阻写或COMMIT前回滚，已ACK后存储/close失败保真实提交并隔离连接', async () => {
    const profile = fixture(), reached = deferred<void>(); let holdClose = false; const { app } = runtime(profile, () => transport(undefined, message => { if (holdClose && message.kind === 'close') { vi.useFakeTimers(); reached.resolve(); return true; } return false; })), catalogue = await inspect(app, profile); expect((await apply(app, await preview(app, catalogue), fact => { if (fact.phase === 'not-sent') throw Error('同步持久拒绝'); }).result).outcome).toBe('not-sent'); expect(await apply(app, await preview(app, catalogue), fact => { if (fact.phase === 'commit-pending') throw Error('COMMIT前持久拒绝'); }).result).toMatchObject({ outcome: 'rolled-back', fact: { completedStatements: 4, commitMayHaveBeenSent: false } }); const next = await preview(app, catalogue); holdClose = true; const operation = apply(app, next, fact => { if (fact.phase === 'committed') throw Error('ACK后持久拒绝'); }); await reached.promise; try { await vi.advanceTimersByTimeAsync(5001); expect(await operation.result).toMatchObject({ outcome: 'committed', cleanupWarning: true, fact: { commitAcknowledged: true } }); } finally { vi.useRealTimers(); } const count = processes.length; await expect(inspect(app, profile)).rejects.toThrow('资源尚未确认'); expect(processes).toHaveLength(count); await app.request('connections.close', { id: profile.id });
  });

  it('broker四命令归SQLite账本，release跨退出屏障，不误启网络引擎', async () => {
    const broker = new EngineBroker(() => {}, () => {}, () => undefined); await expect(broker.request('sqlite.objects.inspect', { connectionId: 'network', database: 'main', kind: 'view', name: 'viewed', action: 'replace', taskId: 'wrong-engine', assertCurrent: () => {} })).rejects.toThrow('SQLite缺少'); const close = broker.close(); await expect(broker.request('sqlite.objects.release', { catalogueId: 'unknown' })).resolves.toBeUndefined(); await close; expect(processes).toHaveLength(0);
  });
});
