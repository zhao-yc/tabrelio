import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { fork, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { buildSqliteWorker as build } from '../helpers/buildSqliteWorker';
import type { SqliteConnectionProfile, TaskEvent } from '../../src/shared/contracts';
import type { SqliteProcessExit, SqliteProcessTransport, SqliteWorkerRequest, SqliteWorkerResponse } from '../../src/engine/sqlite/protocol';
import { assertSqliteColumnsFactTransition, sqliteColumnsFactSchema, sqliteColumnsInspectionSchema, sqliteColumnsPreviewOutputSchema, sqliteColumnsOutcomeSchema, type SqliteColumnsInspectOutput, type SqliteColumnsAction, type SqliteColumnsPreviewOutput, type SqliteColumnsFact, type SqliteColumnsOutcome } from '../../src/shared/sqliteColumns';

vi.mock('electron', () => ({ utilityProcess: { fork: () => { throw Error('字段测试不能误启网络引擎或未登记的utility'); } } }));
import { SqliteRuntime } from '../../src/main/sqliteRuntime';
import { EngineBroker } from '../../src/main/broker';
import { sqliteColumnsCapabilities } from '../../src/main/sqliteColumns';
import type { SqliteTableCreateDefault } from '../../src/shared/sqliteTableCreate';

interface ProcessRecord { child: ChildProcess; sent: SqliteWorkerRequest[]; kills: number; exited: Promise<SqliteProcessExit>; }
const directories: string[] = [], processes: ProcessRecord[] = [], applications = new Set<SqliteRuntime>();
let worker: string, bundleDirectory: string, retained = false, serial = 0;
/** 只暂停或丢弃真实native回执，不补造DDL、提交或资源退出事实。 */
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(yes => { resolve = yes; }); return { promise, resolve }; }
beforeAll(async () => { bundleDirectory = mkdtempSync(join(tmpdir(), 'dbark-sqlite-columns-build-')); worker = join(bundleDirectory, 'worker.cjs'); await build({ entryPoints: ['src/engine/sqlite/worker.ts'], outfile: worker, bundle: true, packages: 'external', platform: 'node', format: 'cjs', target: 'node22' }); });
/** 失败保留原实库，只有准确进程exit后才清理本例独占目录。 */
function remove(directory: string): void { expect(dirname(resolve(directory))).toBe(resolve(tmpdir())); expect(basename(directory).startsWith('dbark-sqlite-columns-')).toBe(true); rmSync(directory, { recursive: true, force: true }); }
afterEach(async context => { const failed = context.task.result?.state === 'fail'; retained ||= failed; vi.useRealTimers(); for (const app of applications) await app.forceClose(); applications.clear(); for (const record of processes.splice(0)) { if (record.child.exitCode === null && record.child.signalCode === null) record.child.kill(); await record.exited; } for (const directory of directories.splice(0)) if (!failed) remove(directory); });
afterAll(() => { if (!retained) remove(bundleDirectory); });
function fixture(sql = "CREATE TABLE target(id INTEGER PRIMARY KEY,code TEXT COLLATE NOCASE,note TEXT,flag TEXT NOT NULL DEFAULT 'ok',obsolete TEXT,amount BLOB,gen TEXT GENERATED ALWAYS AS(code||':'||id) STORED,UNIQUE(code,id)); CREATE INDEX old_index ON target(code); CREATE TABLE child(c TEXT,pid INTEGER,FOREIGN KEY(c,pid) REFERENCES target(code,id)); CREATE TABLE audit(value TEXT); CREATE VIEW viewed AS SELECT code,note FROM target; CREATE TRIGGER tracked AFTER UPDATE OF code ON target BEGIN INSERT INTO audit VALUES(new.code); END; INSERT INTO target(id,code,note,obsolete,amount) VALUES(1,'a',NULL,'原旧列',9223372036854775807),(2,'b','中文','原旧列',X'00ff'); INSERT INTO child VALUES('a',1)"): SqliteConnectionProfile { const directory = mkdtempSync(join(tmpdir(), 'dbark-sqlite-columns-')); directories.push(directory); const path = join(directory, '原库中文🚢.sqlite'), db = new DatabaseSync(path); try { db.exec(sql); } finally { db.close(); } return { id: '字段连接', name: '合成字段库', group: '', color: '#123456', dialect: 'sqlite', sqlite: { filePath: path, readOnly: false, busyTimeoutMs: 0 } }; }
function disk<T>(profile: SqliteConnectionProfile, action: (db: InstanceType<typeof DatabaseSync>) => T): T { const db = new DatabaseSync(profile.sqlite.filePath!); try { return action(db); } finally { db.close(); } }
function exists(profile: SqliteConnectionProfile, name: string): number { return disk(profile, db => Number(db.prepare('SELECT count(*) AS n FROM sqlite_schema WHERE name=?').get(name)!.n)); }
function data(profile: SqliteConnectionProfile) { return disk(profile, db => db.prepare('SELECT id,note,typeof(amount) AS type,CASE typeof(amount) WHEN \'integer\' THEN CAST(amount AS TEXT) ELSE hex(amount) END AS amount FROM target ORDER BY id').all()); }
function transport(observe?: (message: SqliteWorkerResponse, forward: () => void, record: ProcessRecord) => void, intercept?: (message: SqliteWorkerRequest) => boolean): SqliteProcessTransport {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key, value]) => value !== undefined && !/^DBARK_/i.test(key) && !['NODE_OPTIONS', 'NODE_PATH', 'ELECTRON_RUN_AS_NODE'].includes(key)));
  const child = fork(worker, [], { env, execArgv: [], serialization: 'advanced', stdio: ['ignore', 'pipe', 'pipe', 'ipc'], windowsHide: true }); child.stdout!.resume(); child.stderr!.resume(); const record: ProcessRecord = { child, sent: [], kills: 0, exited: new Promise<SqliteProcessExit>(yes => child.once('exit', (code, signal) => yes({ code, signal }))) }; processes.push(record);
  return { send: message => { record.sent.push(message); if (!intercept?.(message)) child.send(message, error => { if (error) child.kill(); }); }, onMessage(listener) { const receive = (message: SqliteWorkerResponse) => observe ? observe(message, () => listener(message), record) : listener(message); child.on('message', receive); return () => child.off('message', receive); }, terminate: () => { record.kills++; return child.kill(); }, exited: record.exited };
}
function runtime(profile: SqliteConnectionProfile, createTransport: () => SqliteProcessTransport = transport, sources: SqliteConnectionProfile[] = []) { const events: TaskEvent[] = [], app = new SqliteRuntime({ resolveProfile: id => [profile, ...sources].find(value => value.id === id), createTransport, emit: event => events.push(structuredClone(event)) }); applications.add(app); return { app, events }; }
async function inspect(app: SqliteRuntime, profile: SqliteConnectionProfile, table = 'target'): Promise<SqliteColumnsInspectOutput> { return sqliteColumnsInspectionSchema.parse(await app.request('sqlite.columns.inspect', { connectionId: profile.id, database: 'main', table, taskId: '字段目录' + ++serial, assertCurrent: () => {} })); }
function create(name = '新增字段中文"🚢', declaredType = 'TEXT', value: SqliteTableCreateDefault = { kind: 'none' }): SqliteColumnsAction { return { kind: 'add', column: { name, declaredType, nullable: true, default: value } }; }
async function preview(app: SqliteRuntime, catalogue: SqliteColumnsInspectOutput, actions: SqliteColumnsAction[] = [create()], confirmDrop?: true): Promise<SqliteColumnsPreviewOutput> { return sqliteColumnsPreviewOutputSchema.parse(await app.request('sqlite.columns.preview', { catalogueId: catalogue.catalogueId, actions, ...(confirmDrop ? { confirmDrop } : {}), taskId: '字段预览' + ++serial, assertCurrent: () => {} })); }
function apply(app: SqliteRuntime, value: SqliteColumnsPreviewOutput, record?: (fact: SqliteColumnsFact) => void) { const facts: SqliteColumnsFact[] = [], input = { previewId: value.previewId, confirmation: value.confirmation, taskId: '字段提交' + ++serial, operationId: randomUUID(), ...(value.requiredAcknowledgements ? { acknowledgements: value.requiredAcknowledgements } : {}), assertCurrent: () => {}, recordColumnsFact: (fact: SqliteColumnsFact) => { sqliteColumnsFactSchema.parse(fact); if (facts.length) assertSqliteColumnsFactTransition(facts.at(-1)!, fact); record?.(fact); facts.push(structuredClone(fact)); } }; return { input, facts, result: (app.request('sqlite.columns.apply', input) as Promise<SqliteColumnsOutcome>).then(value => sqliteColumnsOutcomeSchema.parse(value)) }; }

describe('SQLite字段原生ALTER真实目录、依赖重写及准确事务生命周期', () => {
  it('补建子表可依赖同批新增的父表唯一键，最后的触发器检查失败会撤销双方全部DDL', async () => {
    const profile = fixture("CREATE TABLE target(code TEXT); INSERT INTO target VALUES ('existing');");
    const source = fixture(`CREATE TABLE stock(code TEXT UNIQUE);
      CREATE TABLE child(id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT REFERENCES stock(code));
      CREATE TABLE child_log(code TEXT);
      CREATE TRIGGER child_trace AFTER UPDATE OF code ON child BEGIN INSERT INTO child_log VALUES(NEW.code); END;`);
    source.id = '联合补建来源'; source.sqlite.readOnly = true;
    const sourceBytes = readFileSync(source.sqlite.filePath!);
    const { app } = runtime(profile, transport, [source]);
    const prepare = async () => sqliteColumnsPreviewOutputSchema.parse(await app.request('sqlite.columns.preview', {
      catalogueId: (await inspect(app, profile)).catalogueId, taskId: '补建联合预览' + ++serial, assertCurrent: () => {},
      actions: [create('memo')], indexActions: [{ kind: 'create', design: { name: 'code_key', unique: true,
        keys: [{ kind: 'column', name: 'code', order: 'asc' }] } }],
      triggerActions: [{ name: 'target_trace', action: 'create',
        sql: 'CREATE TRIGGER target_trace AFTER UPDATE OF memo ON target BEGIN INSERT INTO child_new(code) VALUES(NEW.code); END' }],
      create: { mode: 'structure', sourceConnectionId: source.id, source: 'child', name: 'child_new',
        parentTables: [{ source: 'stock', target: 'target' }], includeTriggers: true },
    }));
    const definitions = () => disk(profile, db => db.prepare('SELECT name,sql FROM sqlite_schema ORDER BY name').all());
    const before = definitions(), plan = await prepare();
    expect(plan).toMatchObject({ createdTables: ['child_new'], createdStatements: 2, confirmation: 'main' });
    expect(plan.sql.map(sql => sql.split(' ').slice(0, 2).join(' ')))
      .toEqual(['ALTER TABLE', 'CREATE UNIQUE', 'CREATE TABLE', 'CREATE TRIGGER', 'CREATE TRIGGER']);
    expect(definitions()).toEqual(before);
    expect(await apply(app, plan).result).toMatchObject({ outcome: 'rolled-back', fact: {
      createdTables: ['child_new'], completedStatements: 5, rollbackAcknowledged: true,
    } });
    expect(definitions()).toEqual(before);
    disk(profile, db => db.exec('CREATE TABLE child_log(code TEXT)'));
    expect(await apply(app, await prepare()).result).toMatchObject({ outcome: 'committed', definitionVerified: true,
      fact: { createdTables: ['child_new'], createdStatements: 2, completedStatements: 5 } });
    disk(profile, db => {
      expect(db.prepare('SELECT * FROM target').all()).toEqual([{ code: 'existing', memo: null }]);
      expect(db.prepare('SELECT * FROM child_new').all()).toEqual([]);
      expect(db.prepare("SELECT \"table\" AS parent FROM pragma_foreign_key_list('child_new')").get()?.parent).toBe('target');
      db.exec("UPDATE target SET memo='调用触发器'; UPDATE child_new SET code='existing'");
      expect(db.prepare('SELECT * FROM child_log').all()).toEqual([{ code: 'existing' }]);
      expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    });
    expect(readFileSync(source.sqlite.filePath!)).toEqual(sourceBytes);
  });

  it('真实版本能力只按SQLite版本判断，新旧及未知边界不依赖OS或伪造driver', () => {
    for (const version of ['3.52.9', '3.35.0', '', 'unknown', '3.53.0-custom']) expect(sqliteColumnsCapabilities(version).alterNullability).toBe(false);
    for (const version of ['3.53.0', '3.53.4', '3.54.0']) expect(sqliteColumnsCapabilities(version).alterNullability).toBe(true);
  });

  it('独立只读inspect完整xinfo及全main依赖，预览零ALTER，typed默认/rename/nullable/drop全批保精度', async () => {
    const profile = fixture(), before = data(profile), { app, events } = runtime(profile), catalogue = await inspect(app, profile), version = disk(profile, db => db.prepare('SELECT sqlite_version() AS version').get()!.version as string); expect(catalogue.capabilities).toEqual(sqliteColumnsCapabilities(version)); expect(catalogue.columns.find(column => column.name === 'gen')).toMatchObject({ hidden: 3 }); expect(catalogue.relatedObjects).toEqual(expect.arrayContaining([expect.objectContaining({ type: 'view', name: 'viewed' }), expect.objectContaining({ type: 'trigger', name: 'tracked' }), expect.objectContaining({ type: 'table', name: 'child' })])); expect(await processes[0].exited).toEqual({ code: 0, signal: null });
    const actions: SqliteColumnsAction[] = [create('精确整数', 'INTEGER', { kind: 'integer', value: '9223372036854775807' }), create('二进制', 'BLOB', { kind: 'blob', value: '00ff' }), create('文本', 'TEXT', { kind: 'text', value: "默认'中文🚢" }), { kind: 'rename', name: 'code', newName: 'code_new' }, ...(catalogue.capabilities.alterNullability ? [{ kind: 'nullable' as const, name: 'flag', nullable: true }] : []), { kind: 'drop', name: 'obsolete' }], plan = await preview(app, catalogue, actions); expect(plan).toMatchObject({ added: 3, renamed: 1, removed: 1, nullabilityChanged: catalogue.capabilities.alterNullability ? 1 : 0 }); expect(processes.every(record => !record.sent.some(message => message.kind === 'execute' && /^ALTER/i.test(message.sql)))).toBe(true); expect(data(profile)).toEqual(before);
    const operation = apply(app, plan); expect(await operation.result).toMatchObject({ outcome: 'committed', definitionVerified: true, fact: { requestedStatements: actions.length, completedStatements: actions.length, commitAcknowledged: true } }); expect(data(profile)).toEqual(before); const current = await inspect(app, profile); expect(current.columns.map(column => column.name)).not.toContain('obsolete'); expect(current.columns.find(column => column.name === 'code_new')).toMatchObject({ hidden: 0 }); expect(current.columns.find(column => column.name === 'gen')).toMatchObject({ hidden: 3 }); expect(current.columns.find(column => column.name === 'flag')?.notNull).toBe(!catalogue.capabilities.alterNullability);
    disk(profile, db => { expect(db.prepare('SELECT CAST("精确整数" AS TEXT) AS n,typeof("精确整数") AS t,hex("二进制") AS b,"文本" AS s FROM target ORDER BY id').all()).toEqual([{ n: '9223372036854775807', t: 'integer', b: '00FF', s: "默认'中文🚢" }, { n: '9223372036854775807', t: 'integer', b: '00FF', s: "默认'中文🚢" }]); expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]); expect(db.prepare("SELECT sql FROM sqlite_schema WHERE name='old_index'").get()!.sql).toContain('code_new'); expect(db.prepare("SELECT sql FROM sqlite_schema WHERE name='viewed'").get()!.sql).toContain('code_new'); expect(db.prepare("SELECT sql FROM sqlite_schema WHERE name='tracked'").get()!.sql).toContain('code_new'); expect(db.prepare("PRAGMA foreign_key_list('child')").all().some(row => row.to === 'code_new')).toBe(true); db.exec("UPDATE target SET code_new='c' WHERE id=2"); expect(db.prepare('SELECT value FROM audit').all()).toEqual([{ value: 'c' }]); expect(db.prepare('SELECT * FROM viewed').all().map(row => Object.values(row)[0])).toEqual(['a', 'c']); });
    const own = events.filter(event => event.taskId === operation.input.taskId); expect(own.at(-1)?.sqliteColumns).toMatchObject({ commitAcknowledged: true, completedStatements: actions.length }); expect(own.at(-1)?.status).toBe('completed'); expect(own.every(event => !event.executionSql && !event.message.includes('9223372036854775807') && !event.message.includes(profile.sqlite.filePath!))).toBe(true);
  });

  it('依赖列DROP可签纯预览，真实第二条拒绝后连第一条ADD都原批回滚', async () => {
    const profile = fixture(), before = data(profile), definitions = disk(profile, db => db.prepare('SELECT type,name,sql FROM sqlite_schema ORDER BY type,name').all()), { app } = runtime(profile), catalogue = await inspect(app, profile), plan = await preview(app, catalogue, [create('prefix_added'), { kind: 'drop', name: 'code' }]); expect(plan.sql).toHaveLength(2); expect(await apply(app, plan).result).toMatchObject({ outcome: 'rolled-back', fact: { requestedStatements: 2, completedStatements: 1, rollbackAcknowledged: true, commitMayHaveBeenSent: false } }); expect(data(profile)).toEqual(before); expect(disk(profile, db => db.prepare('SELECT type,name,sql FROM sqlite_schema ORDER BY type,name').all())).toEqual(definitions); expect((await inspect(app, profile)).columns.some(column => column.name === 'prefix_added')).toBe(false);
  });

  it('实际新语法SET NOT NULL遇原NULL拒绝整批，DROP NOT NULL后可写NULL；旧cap只拒新动作', async () => {
    const profile = fixture(), { app } = runtime(profile), catalogue = await inspect(app, profile); if (!catalogue.capabilities.alterNullability) { await expect(preview(app, catalogue, [{ kind: 'nullable', name: 'note', nullable: false }])).rejects.toThrow('版本'); expect((await preview(app, catalogue, [create('old_version_add')])).sql).toHaveLength(1); return; }
    const rejected = await preview(app, catalogue, [{ kind: 'nullable', name: 'note', nullable: false }]); expect(await apply(app, rejected).result).toMatchObject({ outcome: 'rolled-back', fact: { requestedStatements: 1, completedStatements: 0, rollbackAcknowledged: true } }); expect(disk(profile, db => db.prepare('SELECT note FROM target WHERE id=1').get()!.note)).toBeNull();
    expect((await apply(app, await preview(app, catalogue, [{ kind: 'nullable', name: 'flag', nullable: true }])).result).outcome).toBe('committed'); disk(profile, db => { db.exec('UPDATE target SET flag=NULL WHERE id=1'); expect(db.prepare('SELECT flag FROM target WHERE id=1').get()!.flag).toBeNull(); });
  });

  it('名称/类型注入只作为quoted标识符，NUL或时钟表达式默认在发ALTER前明确拒绝', async () => {
    const profile = fixture(), { app } = runtime(profile), catalogue = await inspect(app, profile), count = processes.length;
    for (const value of [{ kind: 'text', value: '前\0后' }, { kind: 'current-timestamp' }]) await expect(preview(app, catalogue, [create('unsupported_default', 'TEXT', value as SqliteTableCreateDefault)])).rejects.toThrow(); expect(processes).toHaveLength(count);
    const name = '列"; DROP TABLE child;--', type = 'TEXT" DEFAULT 7, evil'; const plan = await preview(app, catalogue, [create(name, type)]); expect((await apply(app, plan).result).outcome).toBe('committed'); const current = await inspect(app, profile); expect(current.columns.find(column => column.name === name)?.declaredType).toBe(type); expect(exists(profile, 'child')).toBe(1); expect(current.columns.some(column => column.name === 'evil')).toBe(false);
  });

  it.each([
    'CREATE TRIGGER observe AFTER UPDATE OF obsolete ON target BEGIN SELECT NEW.id; END',
    "CREATE TRIGGER observe AFTER INSERT ON incoming BEGIN INSERT INTO target VALUES(7,'旧格式'); END",
  ])('结构同步删除重新编译原触发器，不执行触发器正文', async definition => {
    const profile = fixture("CREATE TABLE target(id INTEGER PRIMARY KEY,obsolete TEXT); INSERT INTO target VALUES(1,'留底'); CREATE TABLE incoming(id); " + definition);
    const { app } = runtime(profile);
    const catalogue = await inspect(app, profile);
    const actions: SqliteColumnsAction[] = [{ kind: 'drop', name: 'obsolete' }];
    const plan = await preview(app, catalogue, actions, true);
    expect(plan).toMatchObject({ confirmDrop: true, confirmation: '删除 main.target', removed: 1 });
    expect(await apply(app, { ...plan, confirmation: 'main.target' }).result).toMatchObject({ outcome: 'not-sent' });
    const result = await apply(app, await preview(app, catalogue, actions, true)).result;
    expect(result).toMatchObject({ outcome: 'rolled-back', fact: { completedStatements: 1, rollbackAcknowledged: true },
      message: expect.stringContaining('依赖对象') });
    expect(disk(profile, db => db.prepare('SELECT * FROM target').all())).toEqual([{ id: 1, obsolete: '留底' }]);
    expect(exists(profile, 'observe')).toBe(1);
  });

  it('旧索引移除、字段变化和跨表索引创建在一个事务中提交或全部回滚', async () => {
    const profile = fixture(`CREATE TABLE target(id INTEGER PRIMARY KEY,obsolete TEXT,note BLOB);
      CREATE INDEX obsolete_key ON target(obsolete); CREATE VIEW listing AS SELECT id,note FROM target;
      INSERT INTO target VALUES(1,'旧数据',X'00FF');
      CREATE TABLE archive(id INTEGER PRIMARY KEY,code TEXT); CREATE INDEX archive_keep ON archive(code);
      INSERT INTO archive VALUES(1,'重复'),(2,'重复');`);
    const { app } = runtime(profile);
    const readback = () => disk(profile, db => ({
      objects: db.prepare('SELECT name,sql FROM sqlite_schema ORDER BY name').all(),
      rows: db.prepare('SELECT * FROM target').all(),
    }));
    const prepare = async () => {
      const target = await inspect(app, profile), archive = await inspect(app, profile, 'archive');
      return sqliteColumnsPreviewOutputSchema.parse(await app.request('sqlite.columns.preview', {
        catalogueId: target.catalogueId, taskId: '联合字段预览' + ++serial, assertCurrent: () => {}, confirmDrop: true,
        actions: [create('added', 'TEXT', { kind: 'text', value: '新数据' }), { kind: 'drop', name: 'obsolete' }],
        indexActions: [{ kind: 'drop', name: 'obsolete_key' }, { kind: 'create', design: { name: 'added_key', unique: false,
          keys: [{ kind: 'column', name: 'added', order: 'desc' }] } }],
        additional: [{ catalogueId: archive.catalogueId, actions: [], indexActions: [{ kind: 'create', design: { name: 'archive_unique', unique: true,
          keys: [{ kind: 'column', name: 'code', order: 'asc' }] } }] }],
      }));
    };
    const before = readback(), first = await prepare();
    expect(first).toMatchObject({ tables: ['target', 'archive'], confirmation: '删除 main', added: 1, removed: 1, indexes: { added: 2, removed: 1 } });
    expect(first.sql.map(sql => sql.split(' ').slice(0, 2).join(' '))).toEqual(['DROP INDEX', 'ALTER TABLE', 'ALTER TABLE', 'CREATE INDEX', 'CREATE UNIQUE']);
    expect(readback()).toEqual(before);
    disk(profile, db => db.exec('DROP INDEX obsolete_key; CREATE INDEX obsolete_key ON target(obsolete DESC)'));
    const changedIndex = readback();
    expect(await apply(app, first).result).toMatchObject({ outcome: 'rolled-back', fact: { completedStatements: 0, rollbackAcknowledged: true } });
    expect(readback()).toEqual(changedIndex);
    disk(profile, db => db.exec('DROP INDEX obsolete_key; CREATE INDEX obsolete_key ON target(obsolete)'));
    expect(await apply(app, await prepare()).result).toMatchObject({ outcome: 'rolled-back', fact: { completedStatements: 4, rollbackAcknowledged: true } });
    expect(readback()).toEqual(before);
    disk(profile, db => db.exec("UPDATE archive SET code='可区分' WHERE id=2"));
    expect(await apply(app, await prepare()).result).toMatchObject({ outcome: 'committed',
      fact: { commitAcknowledged: true, completedStatements: 5, indexes: { added: 2, removed: 1 } } });
    expect(disk(profile, db => db.prepare('SELECT id,hex(note) AS note,added FROM target').get())).toEqual({ id: 1, note: '00FF', added: '新数据' });
    expect(disk(profile, db => db.prepare('SELECT name FROM pragma_index_xinfo(\'added_key\') WHERE "key"=1').get()?.name)).toBe('added');
    expect(exists(profile, 'archive_unique')).toBe(1);
    expect(exists(profile, 'archive_keep')).toBe(1);
    expect(exists(profile, 'obsolete_key')).toBe(0);
  });

  it('联合同步先移除依赖触发器，安装后在同一事务编译，失败恢复所有旧定义', async () => {
    const profile = fixture(`CREATE TABLE target(id INTEGER PRIMARY KEY, obsolete TEXT, payload BLOB);
      CREATE INDEX last_key ON target(obsolete);
      CREATE TRIGGER record_flag AFTER UPDATE OF obsolete ON target BEGIN SELECT NEW.obsolete; END;
      CREATE TABLE extra(id INTEGER PRIMARY KEY);
      CREATE TRIGGER discard AFTER INSERT ON extra BEGIN SELECT NEW.id; END;
      INSERT INTO target VALUES(1,'旧数据',X'00FF');`);
    const { app } = runtime(profile);
    const readback = () => disk(profile, db => ({
      objects: db.prepare('SELECT name,sql FROM sqlite_schema ORDER BY name').all(),
      rows: db.prepare('SELECT * FROM target').all(),
    }));
    const prepare = async () => {
      const target = await inspect(app, profile), extra = await inspect(app, profile, 'extra');
      return sqliteColumnsPreviewOutputSchema.parse(await app.request('sqlite.columns.preview', {
        catalogueId: target.catalogueId, taskId: '联合触发器预览' + ++serial, assertCurrent: () => {}, confirmDrop: true,
        actions: [create('flag', 'TEXT', { kind: 'text', value: '新值' }), { kind: 'drop', name: 'obsolete' }],
        indexActions: [{ kind: 'drop', name: 'last_key' }, { kind: 'create', design: { name: 'flag_key', unique: false,
          keys: [{ kind: 'column', name: 'flag', order: 'asc' }] } }],
        triggerActions: [{ name: 'record_flag', action: 'replace', sql: 'CREATE TRIGGER record_flag AFTER UPDATE OF flag ON target BEGIN INSERT INTO trace VALUES(NEW.flag); END' }],
        additional: [{ catalogueId: extra.catalogueId, actions: [], triggerActions: [{ name: 'discard', action: 'drop' }] }],
      }));
    };
    const before = readback(), plan = await prepare();
    expect(plan).toMatchObject({ tables: ['target', 'extra'], confirmation: '删除 main',
      triggers: [{ name: 'record_flag', table: 'target', action: 'replace' }, { name: 'discard', table: 'extra', action: 'drop' }] });
    expect(plan.sql.map(sql => sql.split(' ').slice(0, 2).join(' ')))
      .toEqual(['DROP TRIGGER', 'DROP TRIGGER', 'DROP INDEX', 'ALTER TABLE', 'ALTER TABLE', 'CREATE INDEX', 'CREATE TRIGGER']);
    expect(await apply(app, { ...plan, requiredAcknowledgements: undefined }).result).toMatchObject({ outcome: 'not-sent', fact: { completedStatements: 0 } });
    expect(readback()).toEqual(before);
    expect(await apply(app, await prepare()).result).toMatchObject({ outcome: 'rolled-back',
      fact: { completedStatements: 7, rollbackAcknowledged: true }, message: expect.stringContaining('触发器定义或引用') });
    expect(readback()).toEqual(before);
    disk(profile, db => db.exec('CREATE TABLE trace(value TEXT)'));
    expect(await apply(app, await prepare()).result).toMatchObject({ outcome: 'committed',
      fact: { completedStatements: 7, commitAcknowledged: true, triggers: plan.triggers } });
    expect(exists(profile, 'discard')).toBe(0);
    disk(profile, db => {
      expect(db.prepare('SELECT id,flag,hex(payload) AS payload FROM target').get()).toEqual({ id: 1, flag: '新值', payload: '00FF' });
      expect(db.prepare('SELECT value FROM trace').all()).toEqual([]);
      db.exec("UPDATE target SET flag='后续业务更新'");
      expect(db.prepare('SELECT value FROM trace').all()).toEqual([{ value: '后续业务更新' }]);
    });

    const withoutFields = sqliteColumnsPreviewOutputSchema.parse(await app.request('sqlite.columns.preview', {
      catalogueId: (await inspect(app, profile)).catalogueId, taskId: '联合索引与触发器' + ++serial, assertCurrent: () => {},
      actions: [], indexActions: [{ kind: 'drop', name: 'flag_key' }], triggerActions: [{ name: 'record_flag', action: 'replace',
        sql: "CREATE TRIGGER record_flag AFTER UPDATE OF flag ON target BEGIN INSERT INTO trace VALUES('更新:' || NEW.flag); END" }],
    }));
    expect(await apply(app, withoutFields).result).toMatchObject({ outcome: 'committed', fact: { completedStatements: 3 } });
    expect(exists(profile, 'flag_key')).toBe(0);

    const withoutIndexes = sqliteColumnsPreviewOutputSchema.parse(await app.request('sqlite.columns.preview', {
      catalogueId: (await inspect(app, profile)).catalogueId, taskId: '联合字段与触发器' + ++serial, assertCurrent: () => {},
      actions: [{ kind: 'drop', name: 'flag' }], triggerActions: [{ name: 'record_flag', action: 'drop' }], confirmDrop: true,
    }));
    expect(await apply(app, withoutIndexes).result).toMatchObject({ outcome: 'committed', fact: { completedStatements: 2 } });
    expect(exists(profile, 'record_flag')).toBe(0);
    expect(disk(profile, db => db.prepare('SELECT id,hex(payload) AS payload FROM target').get())).toEqual({ id: 1, payload: '00FF' });
  });

  it('STRICT WITHOUT ROWID与复合PK、生成列flags在原生ADD/rename后保持，非法STRICT类型只读预检拒绝', async () => {
    const profile = fixture("CREATE TABLE target(a TEXT,b INTEGER,note TEXT,gen TEXT GENERATED ALWAYS AS(a||b),PRIMARY KEY(a,b)) STRICT, WITHOUT ROWID; INSERT INTO target(a,b,note) VALUES('中文',7,'原值')"), { app } = runtime(profile), catalogue = await inspect(app, profile); expect(catalogue).toMatchObject({ strict: true, withoutRowid: true }); await expect(preview(app, catalogue, [create('bad', 'VARCHAR(20)')])).rejects.toThrow('STRICT'); const plan = await preview(app, catalogue, [create('added', 'BLOB', { kind: 'blob', value: 'ff00' }), { kind: 'rename', name: 'a', newName: 'new_a' }]); expect((await apply(app, plan).result).outcome).toBe('committed'); const current = await inspect(app, profile); expect(current).toMatchObject({ strict: true, withoutRowid: true }); expect(current.columns.find(column => column.name === 'new_a')).toMatchObject({ primaryKey: 1, notNull: true }); expect(current.columns.find(column => column.name === 'gen')).toMatchObject({ hidden: 2 }); expect(disk(profile, db => db.prepare('SELECT new_a,b,note,gen,hex(added) AS added FROM target').all())).toEqual([{ new_a: '中文', b: 7, note: '原值', gen: '中文7', added: 'FF00' }]);
  });

  it('目录变化在锁内拒绝零DDL，同路径文件替换not-sent，view/virtual/system不可借原表入口写', async () => {
    const profile = fixture(), { app } = runtime(profile), catalogue = await inspect(app, profile), first = await preview(app, catalogue); disk(profile, db => db.exec('CREATE INDEX external_change ON target(note)')); expect(await apply(app, first).result).toMatchObject({ outcome: 'rolled-back', fact: { completedStatements: 0 } }); const next = await preview(app, await inspect(app, profile)); renameSync(profile.sqlite.filePath!, profile.sqlite.filePath! + '.原件'); const db = new DatabaseSync(profile.sqlite.filePath!); try { db.exec('CREATE TABLE target(id INTEGER PRIMARY KEY); CREATE VIEW viewed AS SELECT * FROM target; CREATE VIRTUAL TABLE fts USING fts5(value)'); } finally { db.close(); } expect((await apply(app, next).result).outcome).toBe('not-sent'); for (const table of ['viewed', 'fts', 'sqlite_schema']) await expect(inspect(app, profile, table)).rejects.toThrow(); expect(disk(profile, db => db.prepare('PRAGMA table_xinfo(target)').all())).toHaveLength(1);
  });

  it('readonly可以检查/预览而apply零RW；错误确认、显式release及task墓碑禁止重放', async () => {
    const profile = fixture(); profile.sqlite.readOnly = true; const { app } = runtime(profile), catalogue = await inspect(app, profile), plan = await preview(app, catalogue), count = processes.length; expect(catalogue.readOnly).toBe(true); const operation = apply(app, plan); expect((await operation.result).outcome).toBe('not-sent'); expect(processes).toHaveLength(count); expect(app.ownsTask(operation.input.taskId)).toBe(true); await expect(app.request('sqlite.columns.apply', { ...operation.input, taskId: '旧能力不重放' })).rejects.toThrow('失效');
    const released = await preview(app, catalogue); await app.request('sqlite.columns.release', { previewId: released.previewId }); await expect(apply(app, released).result).rejects.toThrow('失效'); await app.request('connections.close', { id: profile.id }); profile.sqlite.readOnly = false; const writer = await preview(app, await inspect(app, profile)), before = processes.length; expect((await apply(app, { ...writer, confirmation: 'main.其它表' }).result).outcome).toBe('not-sent'); expect(processes).toHaveLength(before);
  });

  it('独立BEGIN IMMEDIATE busy0不借原用户事务/TEMP，明确rollback原事务后新预览可执行', async () => {
    const profile = fixture(), { app } = runtime(profile), { sessionId } = await app.request('sessions.open', { connectionId: profile.id, database: 'main' }); await app.request('query.execute', { sessionId, taskId: '原用户事务', sql: "CREATE TEMP TABLE marker(n); INSERT INTO marker VALUES(9); BEGIN; INSERT INTO target(id,code,note) VALUES(3,'用户','未提交')", maxRows: 100 }); const catalogue = await inspect(app, profile), plan = await preview(app, catalogue); expect((await apply(app, plan).result).outcome).toBe('not-sent'); expect(await app.request('query.sessionState', { sessionId })).toMatchObject({ transactionOpen: true }); expect((await app.request('query.execute', { sessionId, taskId: '原TEMP仍在', sql: 'SELECT n FROM marker', maxRows: 100 })).results[0].rows).toEqual([{ c0: '9' }]); expect((await app.request('query.execute', { sessionId, taskId: '原用户行仍在', sql: 'SELECT note FROM target WHERE id=3', maxRows: 100 })).results[0].rows).toEqual([{ c0: '未提交' }]); expect(data(profile)).toHaveLength(2); await app.request('query.transaction', { sessionId, action: 'rollback' }); expect((await apply(app, await preview(app, catalogue)).result).outcome).toBe('committed'); expect(data(profile)).toHaveLength(2);
  });

  it('原ALTER header准确取消不step原DDL，整批rollback且旧task不能取消下一项', async () => {
    const profile = fixture(), reached = deferred<void>(); let armed = false; const { app, events } = runtime(profile, () => transport((message, forward) => { if (armed && message.kind === 'statement' && message.sql.startsWith('ALTER TABLE')) { armed = false; reached.resolve(); } else forward(); })); const catalogue = await inspect(app, profile), plan = await preview(app, catalogue); armed = true; const operation = apply(app, plan); await reached.promise; await app.request('query.cancel', { taskId: operation.input.taskId }); expect(await operation.result).toMatchObject({ outcome: 'rolled-back', fact: { completedStatements: 0, rollbackAcknowledged: true } }); expect(events.filter(event => event.taskId === operation.input.taskId).at(-1)?.status).toBe('cancelled'); expect(processes.at(-1)!.kills).toBe(0); const next = await preview(app, catalogue, [create('after_cancel')]); await app.request('query.cancel', { taskId: operation.input.taskId }); expect((await apply(app, next).result).outcome).toBe('committed');
  });

  it('COMMIT边界cancel/close/forceClose及metadata release都不能杀已发送写批，等原ACK', async () => {
    const profile = fixture(), reached = deferred<void>(); let armed = false, release!: () => void; const { app } = runtime(profile, () => transport((message, forward) => { if (armed && message.kind === 'statement' && message.sql === 'COMMIT') { release = forward; reached.resolve(); } else forward(); })); const catalogue = await inspect(app, profile), plan = await preview(app, catalogue); armed = true; const operation = apply(app, plan); await reached.promise; const record = processes.at(-1)!, count = record.sent.length; let cancelled = false; const cancel = app.request('query.cancel', { taskId: operation.input.taskId }).then(() => { cancelled = true; }); await app.request('sqlite.columns.release', { catalogueId: catalogue.catalogueId }); const close = app.request('connections.close', { id: profile.id }), force = app.forceClose(); await delay(20); expect(cancelled).toBe(false); expect(record.kills).toBe(0); expect(record.sent).toHaveLength(count); release(); expect((await operation.result).outcome).toBe('committed'); await Promise.all([cancel, close, force]); expect(record.kills).toBe(0); expect(disk(profile, db => db.prepare('PRAGMA table_xinfo(target)').all().some(column => column.name === '新增字段中文"🚢'))).toBe(true);
  });

  it.each([true, false])('原COMMIT落盘后丢completed，statementEnd=%s保ACK/unknown并撤兄弟能力', async acknowledged => {
    const profile = fixture(); let armed = false; const { app } = runtime(profile, () => transport((message, forward, record) => { const last = record.sent.filter(value => value.kind === 'execute').at(-1); if (armed && last?.kind === 'execute' && last.sql === 'COMMIT') { if (message.kind === 'statementEnd') { if (acknowledged) forward(); record.child.kill(); return; } if (message.kind === 'completed') return; } forward(); })); const catalogue = await inspect(app, profile), plan = await preview(app, catalogue), sibling = await preview(app, catalogue, [create('sibling')]); armed = true; expect(await apply(app, plan).result).toMatchObject({ outcome: acknowledged ? 'committed' : 'unknown', cleanupWarning: true, fact: { completedStatements: 1, commitMayHaveBeenSent: true, commitAcknowledged: acknowledged } }); expect(disk(profile, db => db.prepare('PRAGMA table_xinfo(target)').all().some(column => column.name === '新增字段中文"🚢'))).toBe(true); await expect(apply(app, sibling).result).rejects.toThrow('失效');
  });

  it.each([false, true])('在途RO pin跨父TTL后自然回收不杀原预检，显式release=%s撤迟到能力', async revoked => {
    const profile = fixture(), reached = deferred<void>(); let hold = false, release!: () => void; const { app } = runtime(profile, () => transport((message, forward) => { if (hold && message.kind === 'statement' && message.sql === 'BEGIN') { hold = false; release = forward; reached.resolve(); } else forward(); })); const catalogue = await inspect(app, profile); hold = true; const pending = preview(app, catalogue), observed = pending.then(value => ({ value }), reason => ({ reason })); await reached.promise; vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(Date.now() + 5 * 60 * 1000 + 1); try { await expect(preview(app, catalogue, [create('expired_claim')])).rejects.toThrow('失效'); if (revoked) await app.request('sqlite.columns.release', { catalogueId: catalogue.catalogueId }); release(); const result = await observed; if (revoked) expect('reason' in result).toBe(true); else { expect('value' in result).toBe(true); if ('value' in result) expect((await apply(app, result.value).result).outcome).toBe('committed'); } } finally { vi.useRealTimers(); }
  });

  it('同步持久失败阻写/COMMIT前回滚，已ACK后存储/close未知保事实且阻新建直到显式close', async () => {
    const profile = fixture(), reached = deferred<void>(); let holdClose = false; const { app } = runtime(profile, () => transport(undefined, message => { if (holdClose && message.kind === 'close') { vi.useFakeTimers(); reached.resolve(); return true; } return false; })), catalogue = await inspect(app, profile); expect((await apply(app, await preview(app, catalogue), fact => { if (fact.phase === 'not-sent') throw Error('同步持久拒绝'); }).result).outcome).toBe('not-sent'); expect(await apply(app, await preview(app, catalogue), fact => { if (fact.phase === 'commit-pending') throw Error('COMMIT前持久拒绝'); }).result).toMatchObject({ outcome: 'rolled-back', fact: { completedStatements: 1, commitMayHaveBeenSent: false } }); const next = await preview(app, catalogue); holdClose = true; const operation = apply(app, next, fact => { if (fact.phase === 'committed') throw Error('ACK后持久拒绝'); }); await reached.promise; try { await vi.advanceTimersByTimeAsync(5001); expect(await operation.result).toMatchObject({ outcome: 'committed', cleanupWarning: true, fact: { commitAcknowledged: true } }); } finally { vi.useRealTimers(); } const count = processes.length; await expect(inspect(app, profile)).rejects.toThrow('资源尚未确认'); expect(processes).toHaveLength(count); await app.request('connections.close', { id: profile.id }); expect(disk(profile, db => db.prepare('PRAGMA table_xinfo(target)').all().some(column => column.name === '新增字段中文"🚢'))).toBe(true);
  });

  it('broker四命令固定SQLite ledger，不误启网络引擎，release越退出屏障', async () => {
    const broker = new EngineBroker(() => {}, () => {}, () => undefined); await expect(broker.request('sqlite.columns.inspect', { connectionId: 'network', database: 'main', table: 'target', taskId: 'wrong-engine', assertCurrent: () => {} })).rejects.toThrow('SQLite缺少'); const close = broker.close(); await expect(broker.request('sqlite.columns.release', { catalogueId: 'unknown' })).resolves.toBeUndefined(); await close; expect(processes).toHaveLength(0);
  });
});
