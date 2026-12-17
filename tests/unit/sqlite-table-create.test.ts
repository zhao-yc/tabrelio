import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { fork, type ChildProcess } from 'node:child_process';
import { mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { buildSqliteWorker as build } from '../helpers/buildSqliteWorker';
import type { SqliteConnectionProfile, TaskEvent } from '../../src/shared/contracts';
import type { SqliteTableCreateDesign, SqliteTableCreatePreviewOutput, SqliteTableCreateOutcome, SqliteTableCreateFact } from '../../src/shared/sqliteTableCreate';
import type { SqliteTableExistingTransferDraft, SqliteTransferSourceFilter } from '../../src/shared/sqliteTableCreate';
import type { SqliteProcessExit, SqliteProcessTransport, SqliteWorkerRequest, SqliteWorkerResponse } from '../../src/engine/sqlite/protocol';
import type { SqliteTableCreateApplyRequest } from '../../src/main/sqliteTableCreate';

vi.mock('electron', () => ({ utilityProcess: { fork: () => { throw Error('SQLite建表测试只能启动本例准确Node进程，不能误启网络引擎'); } } }));
import { SqliteRuntime } from '../../src/main/sqliteRuntime';
import { EngineBroker } from '../../src/main/broker';
import { planSqliteDatabaseCreate } from '../../src/main/sqliteDatabaseTableCreate';

interface ProcessRecord { child: ChildProcess; sent: SqliteWorkerRequest[]; kills: number; exited: Promise<SqliteProcessExit>; }
const directories: string[] = [], processes: ProcessRecord[] = [], applications = new Set<SqliteRuntime>();
let worker: string, bundleDirectory: string, retained = false, serial = 0;
/** 只同步准确消息/磁盘边界，不伪造DDL、COMMIT或取消终态。 */
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(yes => { resolve = yes; }); return { promise, resolve }; }
beforeAll(async () => { bundleDirectory = mkdtempSync(join(tmpdir(), 'dbark-sqlite-table-create-build-')); worker = join(bundleDirectory, 'worker.cjs'); await build({ entryPoints: ['src/engine/sqlite/worker.ts'], outfile: worker, bundle: true, packages: 'external', platform: 'node', format: 'cjs', target: 'node22' }); });
/** 只清准确进程退出后的独占目录，失败保留原磁盘现场。 */
function remove(directory: string): void { expect(dirname(resolve(directory))).toBe(resolve(tmpdir())); expect(basename(directory).startsWith('dbark-sqlite-table-create-')).toBe(true); rmSync(directory, { recursive: true, force: true }); }
afterEach(async context => { const failed = context.task.result?.state === 'fail'; retained ||= failed; vi.useRealTimers(); for (const app of applications) await app.forceClose(); applications.clear(); for (const record of processes.splice(0)) { if (record.child.exitCode === null && record.child.signalCode === null) record.child.kill(); await record.exited; } for (const directory of directories.splice(0)) if (!failed) remove(directory); });
afterAll(() => { if (!retained) remove(bundleDirectory); });
function fixture(): SqliteConnectionProfile { const directory = mkdtempSync(join(tmpdir(), 'dbark-sqlite-table-create-')); directories.push(directory); const path = join(directory, 'source.sqlite'), db = new DatabaseSync(path); try { db.exec('CREATE TABLE base(id INTEGER PRIMARY KEY,note TEXT)'); } finally { db.close(); } return { id: '建表真实连接', name: '建表真实磁盘', group: '', color: '#123456', dialect: 'sqlite', sqlite: { filePath: path, readOnly: false, busyTimeoutMs: 100 } }; }
function disk<T>(profile: SqliteConnectionProfile, action: (db: InstanceType<typeof DatabaseSync>) => T): T { const db = new DatabaseSync(profile.sqlite.filePath!); try { return action(db); } finally { db.close(); } }
/** 原请求与响应真实透传，可暂停原native header或丢末回执证明准确边界。 */
function transport(observe?: (message: SqliteWorkerResponse, forward: () => void, record: ProcessRecord) => void, intercept?: (message: SqliteWorkerRequest) => boolean): SqliteProcessTransport {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key, value]) => value !== undefined && !/^DBARK_/i.test(key) && !['NODE_OPTIONS', 'NODE_PATH', 'ELECTRON_RUN_AS_NODE'].includes(key)));
  const child = fork(worker, [], { env, execArgv: [], serialization: 'advanced', stdio: ['ignore', 'pipe', 'pipe', 'ipc'], windowsHide: true }); child.stdout!.resume(); child.stderr!.resume();
  const record: ProcessRecord = { child, sent: [], kills: 0, exited: new Promise<SqliteProcessExit>(yes => child.once('exit', (code, signal) => yes({ code, signal }))) }; processes.push(record);
  return { send: message => { record.sent.push(message); if (!intercept?.(message)) child.send(message, error => { if (error) child.kill(); }); }, onMessage(listener) { const receive = (message: SqliteWorkerResponse) => observe ? observe(message, () => listener(message), record) : listener(message); child.on('message', receive); return () => child.off('message', receive); }, terminate: () => { record.kills++; return child.kill(); }, exited: record.exited };
}
function runtime(profile: SqliteConnectionProfile, createTransport: () => SqliteProcessTransport = transport, sources: SqliteConnectionProfile[] = []) { const events: TaskEvent[] = [], app = new SqliteRuntime({ resolveProfile: id => [profile, ...sources].find(value => value.id === id), createTransport, emit: event => events.push(structuredClone(event)) }); applications.add(app); return { app, events }; }
function design(name = '新"表中文'): SqliteTableCreateDesign { return { name, columns: [{ name: 'id', declaredType: 'INTEGER', nullable: false, default: { kind: 'none' } }, { name: 'note', declaredType: 'TEXT', nullable: true, default: { kind: 'text', value: "默认'中文\0🚢" } }, { name: 'payload', declaredType: 'BLOB', nullable: true, default: { kind: 'blob', value: '00ff' } }], primaryKey: ['id'], autoIncrement: true, indexes: [{ name: '索引_' + name, unique: false, columns: [{ name: 'note', order: 'asc' }] }], foreignKeys: [], strict: true, withoutRowid: false }; }
function preview(app: SqliteRuntime, profile: SqliteConnectionProfile, value = design(), assertCurrent = () => {}): Promise<SqliteTableCreatePreviewOutput> { return app.request('sqlite.tableCreate.preview', { connectionId: profile.id, database: 'main', taskId: '建表预览' + ++serial, design: value, assertCurrent }); }
function copyPreview(app: SqliteRuntime, profile: SqliteConnectionProfile, source: string, name: string, mode: 'structure' | 'data' = 'data', sourceConnectionId?: string): Promise<SqliteTableCreatePreviewOutput> {
  return app.request('sqlite.tableCreate.preview', { connectionId: profile.id, database: 'main', taskId: '复制预览' + ++serial, copy: { source, name, mode, ...(sourceConnectionId ? { sourceConnectionId } : {}) }, assertCurrent: () => {} });
}
function apply(app: SqliteRuntime, value: SqliteTableCreatePreviewOutput, record?: (fact: SqliteTableCreateFact) => void) { const facts: SqliteTableCreateFact[] = [], input: SqliteTableCreateApplyRequest = { previewId: value.previewId, taskId: '建表提交' + ++serial, confirmation: value.confirmation, operationId: '操作' + serial, assertCurrent: () => {}, recordCreateFact: fact => { record?.(fact); facts.push(structuredClone(fact)); } }; return { input, facts, result: app.request('sqlite.tableCreate.apply', input) as Promise<SqliteTableCreateOutcome> }; }
function exists(profile: SqliteConnectionProfile, name: string): number { return disk(profile, db => Number(db.prepare('SELECT count(*) AS n FROM sqlite_schema WHERE name=?').get(name)!.n)); }

function appendPreview(app: SqliteRuntime, target: SqliteConnectionProfile, source: SqliteConnectionProfile, tables: SqliteTableExistingTransferDraft['tables'], mode: SqliteTableExistingTransferDraft['mode'] = 'append') {
  return app.request('sqlite.tableCreate.preview', { connectionId: target.id, database: 'main', taskId: '追加预览' + ++serial, assertCurrent: () => {},
    copy: { sourceConnectionId: source.id, mode, tables } }) as Promise<SqliteTableCreatePreviewOutput>;
}

describe('SQLite可视化建表真实只读预览、准确原子提交与一次性能力', () => {
  it('同文件追加绑定筛选原值及异名字段，来源同数量漂移时整批回滚', async () => {
    const target = fixture(), { app } = runtime(target);
    disk(target, db => db.exec(`INSERT INTO base VALUES(1,'已选'),(2,'其他'); CREATE TABLE archive(ref INTEGER PRIMARY KEY, label TEXT);
      CREATE TABLE extra(ref INTEGER PRIMARY KEY, label TEXT);`));
    const prepare = () => appendPreview(app, target, target, [{ source: 'base', name: 'archive',
      columns: [{ source: 'id', name: 'ref' }, { source: 'note', name: 'label' }], sourceFilter: {
        mode: 'and', filters: [{ column: 'id', operator: 'eq', value: { kind: 'integer', value: '1' } }],
      },
    }]);
    const stale = await prepare();
    expect(stale.sql.join('\n')).toContain('FROM main."base"');
    expect(stale.sql.join('\n')).not.toContain('dbark_copy_source');
    disk(target, db => db.exec("UPDATE base SET note='新内容' WHERE id=1"));
    expect(await apply(app, stale).result).toMatchObject({ outcome: 'rolled-back', message: expect.stringContaining('来源记录') });
    expect(disk(target, db => db.prepare('SELECT * FROM archive').all())).toEqual([]);
    expect(await apply(app, await prepare()).result).toMatchObject({ outcome: 'committed', definitionVerified: true });
    expect(disk(target, db => db.prepare('SELECT * FROM archive').all())).toEqual([{ ref: 1, label: '新内容' }]);
    expect(disk(target, db => db.prepare('SELECT * FROM base ORDER BY id').all())).toEqual([{ id: 1, note: '新内容' }, { id: 2, note: '其他' }]);
    await expect(appendPreview(app, target, target, [{ source: 'base', name: 'archive' }, { source: 'ARCHIVE', name: 'extra' }]))
      .rejects.toThrow('批内来源和目标不能重叠');
  });

  it('同文件替换遇到指向目标的来源外键级联时撤销源表和目标表的变化', async () => {
    const target = fixture(), { app } = runtime(target);
    disk(target, db => db.exec(`CREATE TABLE archive(id INTEGER PRIMARY KEY, note TEXT); INSERT INTO archive VALUES(1,'目标原值');
      CREATE TABLE incoming(id INTEGER PRIMARY KEY, note TEXT, parent INTEGER REFERENCES archive(id) ON DELETE CASCADE);
      INSERT INTO incoming VALUES(2,'来源记录',1);`));
    const plan = await appendPreview(app, target, target, [{ source: 'incoming', name: 'archive',
      columns: [{ source: 'id', name: 'id' }, { source: 'note', name: 'note' }],
    }], 'replace');
    expect(await apply(app, plan).result).toMatchObject({ outcome: 'rolled-back', message: expect.stringContaining('关联记录变更') });
    expect(disk(target, db => db.prepare('SELECT * FROM archive').all())).toEqual([{ id: 1, note: '目标原值' }]);
    expect(disk(target, db => db.prepare('SELECT * FROM incoming').all())).toEqual([{ id: 2, note: '来源记录', parent: 1 }]);
  });

  it('同文件的多个已有表共用一次提交，任一表冲突时回滚此前的写入', async () => {
    const target = fixture(), { app } = runtime(target);
    disk(target, db => db.exec("INSERT INTO base VALUES(1,'第一对'); CREATE TABLE first_target(id INTEGER PRIMARY KEY,note TEXT);" +
      "CREATE TABLE second_source(id INTEGER PRIMARY KEY,note TEXT); INSERT INTO second_source VALUES(2,'第二对');" +
      "CREATE TABLE second_target(id INTEGER PRIMARY KEY,note TEXT); INSERT INTO second_target VALUES(2,'已有重复键');"));
    const prepare = () => appendPreview(app, target, target, [
      { source: 'base', name: 'first_target' }, { source: 'second_source', name: 'second_target' },
    ]);
    const conflict = await prepare();
    expect(conflict.confirmation).toBe('main');
    expect(await apply(app, conflict).result).toMatchObject({ outcome: 'rolled-back', fact: { completedStatements: 2, commitAcknowledged: false } });
    expect(disk(target, db => db.prepare('SELECT * FROM first_target').all())).toEqual([]);
    expect(disk(target, db => db.prepare('SELECT * FROM second_target').all())).toEqual([{ id: 2, note: '已有重复键' }]);
    disk(target, db => db.exec('DELETE FROM second_target WHERE id=2'));
    expect(await apply(app, await prepare()).result).toMatchObject({ outcome: 'committed', fact: { commitAcknowledged: true } });
    expect(disk(target, db => db.prepare('SELECT * FROM first_target').all())).toEqual([{ id: 1, note: '第一对' }]);
    expect(disk(target, db => db.prepare('SELECT * FROM second_target').all())).toEqual([{ id: 2, note: '第二对' }]);
  });

  it('在同一文件按目标父表业务键转换外键，不重写来源关系', async () => {
    const target = fixture(), { app } = runtime(target);
    disk(target, db => db.exec(`CREATE TABLE depot(id INTEGER PRIMARY KEY, code TEXT);
      INSERT INTO depot VALUES(7,'A'); CREATE TABLE incoming(id INTEGER PRIMARY KEY, parent INTEGER REFERENCES depot(id));
      INSERT INTO incoming VALUES(42,7); CREATE TABLE warehouse(id INTEGER PRIMARY KEY, code TEXT UNIQUE);
      INSERT INTO warehouse VALUES(900,'A'); CREATE TABLE archive(id INTEGER PRIMARY KEY, parent INTEGER REFERENCES warehouse(id));`));
    const pair = { source: 'incoming', name: 'archive', foreignKeyRemaps: [{
      source: { table: 'depot', pairs: [{ local: 'parent', remote: 'id' }] },
      target: { table: 'warehouse', pairs: [{ local: 'parent', remote: 'id' }] },
      targetKey: { name: 'sqlite_autoindex_warehouse_1', columns: ['code'] }, sourceFields: ['code'],
    }] };
    const plan = await appendPreview(app, target, target, [pair]);
    expect(plan.warnings).toContain('archive · 按已有父记录转换 1 项外键');
    expect(await apply(app, plan).result).toMatchObject({ outcome: 'committed' });
    expect(disk(target, db => db.prepare('SELECT * FROM archive').all())).toEqual([{ id: 42, parent: 900 }]);
    expect(disk(target, db => db.prepare('SELECT * FROM incoming').all())).toEqual([{ id: 42, parent: 7 }]);
    await expect(appendPreview(app, target, target, [pair, { source: 'base', name: 'depot' }])).rejects.toThrow('来源父表');
  });

  it('跨引擎快照分页回读全部目标记录，并保留 SQLite 原生存储类别', async () => {
    const target = fixture(), { app } = runtime(target);
    const cells = Array.from({ length: 133 }, (_, index) => ({ id: String(9007199254740993n + BigInt(index)),
      memo: '来源 ' + (index + 1), amount: index === 0 ? '1234567890123456.123456789012' : null,
      payload: index === 0 ? '00FF' : null, measure: String((index + 1) / 2) }));
    const data = Buffer.from(JSON.stringify(cells)), path = join(dirname(target.sqlite.filePath!), 'snapshot.json');
    writeFileSync(path, data, { mode: 0o600 });
    const { dev, ino } = statSync(path, { bigint: true }), source = { sha256: createHash('sha256').update(data).digest('hex'), bytes: data.length };
    const { design: draft, transfer: databasePlan } = planSqliteDatabaseCreate({
      source: { connectionId: '远端', database: 'source_db', table: '"public"."payloads"' }, name: 'transfer_rows', mode: 'data',
      fields: ['id', 'memo', 'amount', 'payload', 'measure'].map(name => ({ source: name, target: name === 'memo' ? '备注' : name,
        ...(name === 'id' ? { primary: true as const } : {}) })),
    }, { sourceColumns: ['id', 'memo', 'amount', 'payload', 'measure'], kinds: ['integer', 'text', 'text', 'blob-hex', 'real'],
      schema: '独占合成目录', source, records: cells.length, sample: [], sampleOmitted: true });
    const preview = await app.request('sqlite.tableCreate.preview', { connectionId: target.id, database: 'main', taskId: '网络预览' + ++serial,
      design: draft, databasePlan, assertCurrent: () => {} }) as SqliteTableCreatePreviewOutput;
    const result = await app.request('sqlite.tableCreate.apply', { previewId: preview.previewId, taskId: '网络提交' + ++serial,
      confirmation: preview.confirmation, operationId: '操作' + serial, assertCurrent: () => {}, recordCreateFact() {},
      snapshotFile: { path, device: String(dev), inode: String(ino), source } }) as SqliteTableCreateOutcome;
    expect(result.outcome, result.message).toBe('committed');
    expect(disk(target, db => db.prepare('SELECT CAST(id AS TEXT) AS id, "备注" AS memo, amount, hex(payload) AS bytes, typeof(measure) AS storage FROM transfer_rows ORDER BY id').all()))
      .toEqual(cells.map(({ id, memo, amount, payload }) => ({ id, memo, amount, bytes: payload ?? '', storage: 'real' })));
  });

  it('批量复制保留有序外键，复用已有异名父表并验证孤儿数据整批回滚', async () => {
    const target = fixture(), source = fixture(); source.id = '父表配对来源';
    disk(source, db => db.exec(`CREATE TABLE parent(id INTEGER PRIMARY KEY, code TEXT COLLATE NOCASE, zone TEXT COLLATE RTRIM, UNIQUE(code,zone));
      CREATE TABLE bridge(id INTEGER PRIMARY KEY); CREATE TABLE detail(id INTEGER PRIMARY KEY, parent_id INTEGER REFERENCES parent,
        code TEXT, zone TEXT, bridge_id INTEGER REFERENCES bridge(id), FOREIGN KEY(code,zone) REFERENCES parent(code,zone));
      INSERT INTO parent VALUES (7,'Ab','north '); INSERT INTO bridge VALUES(4); INSERT INTO detail VALUES(3,7,'ab','north',4);`));
    disk(target, db => db.exec(`CREATE TABLE archive(id INTEGER PRIMARY KEY, code VARCHAR COLLATE NOCASE, zone TEXT COLLATE RTRIM, UNIQUE(zone,code));
      CREATE TABLE wrong_collation(id INTEGER PRIMARY KEY, code TEXT, zone TEXT COLLATE RTRIM, UNIQUE(zone,code));
      CREATE TABLE partial_key(id INTEGER PRIMARY KEY, code TEXT COLLATE NOCASE, zone TEXT COLLATE RTRIM);
      CREATE UNIQUE INDEX partial_only ON partial_key(zone,code) WHERE code IS NOT NULL;`));
    const before = readFileSync(source.sqlite.filePath!);
    const { app } = runtime(target, transport, [source]);
    const plan = (father: string) => app.request('sqlite.tableCreate.preview', {
      connectionId: target.id, database: 'main', taskId: '配对预览' + ++serial, assertCurrent: () => {},
      copy: { mode: 'data', sourceConnectionId: source.id, parentTables: [{ source: 'parent', target: father }], tables: [
        { source: 'detail', name: 'detail_copy' }, { source: 'bridge', name: 'bridge_copy' },
      ] },
    }) as Promise<SqliteTableCreatePreviewOutput>;
    for (const unsuitable of ['wrong_collation', 'partial_key'])
      await expect(plan(unsuitable)).rejects.toThrow('已有父表的引用列、唯一键、亲和性或排序规则不一致');
    const preview = await plan('archive');
    expect(preview.warnings).toContain('使用已有父表 parent → archive');
    expect(preview.sql.join()).toContain('REFERENCES "archive"(code,zone)');
    expect(preview.sql.join()).toContain('REFERENCES "bridge_copy"(id)');
    expect(await apply(app, preview).result).toMatchObject({ outcome: 'rolled-back' });
    expect(exists(target, 'bridge_copy')).toBe(0);
    expect(exists(target, 'detail_copy')).toBe(0);

    disk(target, db => db.exec("INSERT INTO archive VALUES (7,'AB','north ');"));
    const stale = await plan('archive');
    disk(target, db => db.exec('CREATE INDEX archive_search ON archive(code)'));
    expect(await apply(app, stale).result).toMatchObject({ outcome: 'rolled-back' });
    expect(exists(target, 'detail_copy')).toBe(0);
    expect(await apply(app, await plan('archive')).result).toMatchObject({ outcome: 'committed' });
    expect(disk(target, db => db.prepare('SELECT * FROM detail_copy').all())).toEqual([{ id: 3, parent_id: 7, code: 'ab', zone: 'north', bridge_id: 4 }]);
    expect(disk(target, db => db.prepare('SELECT * FROM archive').all())).toEqual([{ id: 7, code: 'AB', zone: 'north ' }]);
    expect(disk(target, db => db.prepare('PRAGMA foreign_key_check').all())).toEqual([]);
    expect(readFileSync(source.sqlite.filePath!)).toEqual(before);
  });

  it('补建引用隐式复合主键的表时，核对已有父表的主键顺序', async () => {
    const target = fixture(), source = fixture(); source.id = '复合父表来源';
    disk(source, db => db.exec(`CREATE TABLE parent(a TEXT, b INTEGER, PRIMARY KEY(a,b)) WITHOUT ROWID;
      CREATE TABLE detail(a TEXT,b INTEGER, FOREIGN KEY(a,b) REFERENCES parent);`));
    disk(target, db => db.exec(`CREATE TABLE reversed(a TEXT, b INTEGER, PRIMARY KEY(b,a)) WITHOUT ROWID;
      CREATE TABLE archive(b INTEGER, a TEXT, PRIMARY KEY(a,b)) WITHOUT ROWID;`));
    const { app } = runtime(target, transport, [source]);
    const plan = (father: string) => app.request('sqlite.tableCreate.preview', {
      connectionId: target.id, database: 'main', taskId: '复合主键预览' + ++serial, assertCurrent: () => {},
      copy: { source: 'detail', name: 'detail_copy', mode: 'structure', sourceConnectionId: source.id,
        parentTables: [{ source: 'parent', target: father }] },
    }) as Promise<SqliteTableCreatePreviewOutput>;
    await expect(plan('reversed')).rejects.toThrow('已有父表的引用列、唯一键、亲和性或排序规则不一致');
    expect(await apply(app, await plan('archive')).result).toMatchObject({ outcome: 'committed' });
    disk(target, db => db.exec("INSERT INTO archive VALUES (7,'zone'); INSERT INTO detail_copy VALUES('zone',7)"));
    expect(disk(target, db => db.prepare('PRAGMA foreign_key_check').all())).toEqual([]);
  });

  it('按原生文本和整数筛选复制，所选行数变化时拒绝整个计划', async () => {
    const target = fixture(), source = fixture(); source.id = '筛选复制来源';
    const value = "字面'\0文本";
    disk(source, db => {
      db.exec("CREATE TABLE extra(id INTEGER PRIMARY KEY, note TEXT); INSERT INTO extra VALUES (1,'留在来源'); INSERT INTO base VALUES (2,'按整数'),(3,'排除')");
      db.prepare('INSERT INTO base VALUES (?,?)').run(1, value);
    });
    const filter: SqliteTransferSourceFilter = { mode: 'or', filters: [
      { column: 'note', operator: 'textEquals', value: { kind: 'text', value } },
      { column: 'id', operator: 'eq', value: { kind: 'integer', value: '2' } },
    ] };
    const { app } = runtime(target, transport, [source]);
    const plan = () => app.request('sqlite.tableCreate.preview', {
      connectionId: target.id, database: 'main', taskId: '筛选复制' + ++serial, assertCurrent: () => {},
      copy: { sourceConnectionId: source.id, mode: 'data', tables: [
        { source: 'base', name: 'base_copy', sourceFilter: filter },
        { source: 'extra', name: 'extra_copy', sourceFilter: { mode: 'and', filters: [{ column: 'note', operator: 'isNull' }] } },
      ] },
    }) as Promise<SqliteTableCreatePreviewOutput>;
    const original = await plan();
    expect(original.warnings).toContain('base → base_copy · 筛选后 2 行');
    expect(original.warnings).toContain('extra → extra_copy · 筛选后 0 行');
    expect(original.sql.join()).not.toContain(value);
    expect(exists(target, 'base_copy')).toBe(0);
    disk(source, db => db.exec('DELETE FROM base WHERE id=2'));
    expect(await apply(app, original).result).toMatchObject({ outcome: 'rolled-back' });
    expect(exists(target, 'extra_copy')).toBe(0);
    expect(await apply(app, await plan()).result).toMatchObject({ outcome: 'committed', message: '已确认创建 2 张 SQLite 表，已复制 1 行' });
    expect(disk(target, db => db.prepare('SELECT id, hex(note) AS hex FROM base_copy').all())).toEqual([{ id: 1, hex: Buffer.from(value).toString('hex').toUpperCase() }]);
    expect(disk(target, db => db.prepare('SELECT id FROM extra_copy').all())).toEqual([]);
  });

  it('按 OR 条件合并时只在筛选范围内匹配、判重和写入', async () => {
    const target = fixture(), source = fixture(); source.id = '筛选合并来源';
    disk(source, db => db.exec("CREATE TABLE feed(id INTEGER, note TEXT, zone TEXT); INSERT INTO feed VALUES (1,'更新','a'),(2,'插入','b'),(1,'重复键','其他'),(NULL,'空键','其他'),(9,'不改目标','其他')"));
    disk(target, db => db.exec("INSERT INTO base VALUES (1,'原有'),(9,'保留')"));
    const sourceFilter: SqliteTransferSourceFilter = { mode: 'or', filters: ['a', 'b'].map(value =>
      ({ column: 'zone', operator: 'eq', value: { kind: 'text', value } })) };
    const { app } = runtime(target, transport, [source]);
    const plan = await appendPreview(app, target, source, [{ source: 'feed', name: 'base', sourceFilter, columns: [
      { source: 'id', name: 'id' }, { source: 'note', name: 'note' },
    ] }], 'merge');
    expect(plan.warnings).toContain('feed → base · 匹配 1 行，更新 1 行，插入 1 行');
    expect(await apply(app, plan).result).toMatchObject({ outcome: 'committed', message: '已合并 1 张 SQLite 表，更新 1 行，插入 1 行' });
    expect(disk(target, db => db.prepare('SELECT id,note FROM base ORDER BY id').all())).toEqual([
      { id: 1, note: '更新' }, { id: 2, note: '插入' }, { id: 9, note: '保留' },
    ]);
  });

  it('批量合并按目标复合主键的排序规则匹配，保留目标原键与未映射字段', async () => {
    const target = fixture(), source = fixture(); source.id = '原生合并只读源'; source.sqlite.readOnly = true;
    disk(source, db => db.exec(`CREATE TABLE incoming(region TEXT, code TEXT, value TEXT);
      INSERT INTO incoming VALUES('west','A','0007'),('East','B','新值');
      INSERT INTO base VALUES(7,'更新内容');`));
    disk(target, db => db.exec(`CREATE TABLE actual(zone TEXT, code TEXT, note TEXT, preserved TEXT NOT NULL DEFAULT '新默认',
        PRIMARY KEY(zone COLLATE NOCASE,code COLLATE RTRIM)) WITHOUT ROWID;
      INSERT INTO actual VALUES('West','A ','旧值','保留'),('North','C','独有','保留');
      CREATE TABLE matched(id INTEGER PRIMARY KEY,note TEXT,required TEXT NOT NULL); INSERT INTO matched VALUES(7,'旧记录','必须保留');`));
    const { app } = runtime(target, transport, [source]);
    const original = readFileSync(source.sqlite.filePath!);
    const tables = [
      { source: 'incoming', name: 'actual', columns: [{ source: 'region', name: 'zone' }, { source: 'code', name: 'code' }, { source: 'value', name: 'note' }] },
      { source: 'base', name: 'matched' },
    ];
    await expect(appendPreview(app, target, source, [{ ...tables[0], columns: tables[0].columns!.slice(1) }], 'merge')).rejects.toThrow('映射全部目标主键');
    const plan = await appendPreview(app, target, source, tables, 'merge');
    expect(plan.warnings).toContain('incoming → actual · 匹配 1 行，更新 1 行，插入 1 行');
    expect(plan.sql.join('\n')).toContain('COLLATE "NOCASE"');
    const outcome = await apply(app, plan).result;
    expect(outcome).toMatchObject({ outcome: 'committed', definitionVerified: true, fact: { action: 'merge' }, message: '已合并 2 张 SQLite 表，更新 2 行，插入 1 行' });
    expect(disk(target, db => db.prepare('SELECT * FROM actual ORDER BY zone COLLATE BINARY').all())).toEqual([
      { zone: 'East', code: 'B', note: '新值', preserved: '新默认' },
      { zone: 'North', code: 'C', note: '独有', preserved: '保留' },
      { zone: 'West', code: 'A ', note: '0007', preserved: '保留' },
    ]);
    expect(disk(target, db => db.prepare('SELECT * FROM matched').all())).toEqual([{ id: 7, note: '更新内容', required: '必须保留' }]);
    expect(readFileSync(source.sqlite.filePath!)).toEqual(original);
  });

  it.each(['update-existing', 'skip-existing'] as const)('按复合主键单向传输并保留未写入记录（%s）', async mode => {
    const target = fixture(), source = fixture();
    source.id = '单向主键来源'; source.sqlite.readOnly = true;
    disk(source, db => db.exec(`CREATE TABLE feed(zone TEXT, code TEXT, value TEXT, active INTEGER);
      INSERT INTO feed VALUES('west','A','新值',1),('East','B','缺失',1),('west','A','范围外重复键',0),('Other','X','范围外',0);
      INSERT INTO base VALUES(4,'更新或跳过'),(5,'插入或跳过');`));
    disk(target, db => db.exec(`CREATE TABLE archive(region TEXT, code TEXT, note TEXT, tag TEXT DEFAULT '默认',
        PRIMARY KEY(region COLLATE NOCASE,code COLLATE RTRIM)) WITHOUT ROWID;
      INSERT INTO archive VALUES('West','A ','原值','保留'),('North','C','仅目标','原标签');
      INSERT INTO base VALUES(4,'原记录');`));
    const { app } = runtime(target, transport, [source]);
    const sourceBytes = readFileSync(source.sqlite.filePath!);
    const tables: SqliteTableExistingTransferDraft['tables'] = [
      { source: 'feed', name: 'archive', columns: [{ source: 'zone', name: 'region' }, { source: 'code', name: 'code' }, { source: 'value', name: 'note' }],
        sourceFilter: { mode: 'and', filters: [{ column: 'active', operator: 'eq', value: { kind: 'integer', value: '1' } }] } },
      { source: 'base', name: 'base' },
    ];
    const update = mode === 'update-existing', action = update ? '更新' : '插入';
    const plan = await appendPreview(app, target, source, tables, mode);
    expect(plan.warnings).toContain(`feed → archive · 匹配 1 行，${action} 1 行，跳过 1 行`);
    const sql = plan.sql.join('\n');
    expect(sql).toContain(update ? 'UPDATE OR ABORT main.' : 'INSERT OR ABORT INTO main.');
    expect(sql).not.toContain(update ? 'INSERT OR ABORT INTO main.' : 'UPDATE OR ABORT main.');
    expect(await apply(app, plan).result).toMatchObject({
      outcome: 'committed', definitionVerified: true, fact: { action: mode }, message: `已处理 2 张 SQLite 表，${action} 2 行，跳过 2 行`,
    });
    expect(disk(target, db => db.prepare('SELECT * FROM archive ORDER BY region COLLATE BINARY').all())).toEqual([
      ...(!update ? [{ region: 'East', code: 'B', note: '缺失', tag: '默认' }] : []),
      { region: 'North', code: 'C', note: '仅目标', tag: '原标签' },
      { region: 'West', code: 'A ', note: update ? '新值' : '原值', tag: '保留' },
    ]);
    expect(disk(target, db => db.prepare('SELECT * FROM base ORDER BY id').all())).toEqual(update ?
      [{ id: 4, note: '更新或跳过' }] : [{ id: 4, note: '原记录' }, { id: 5, note: '插入或跳过' }]);
    expect(readFileSync(source.sqlite.filePath!)).toEqual(sourceBytes);
  });

  it.each(['update-existing', 'skip-existing'] as const)('匹配数量相同但主键集合变动时禁止原单向传输（%s）', async mode => {
    const target = fixture(), source = fixture(); source.id = '匹配范围来源';
    disk(source, db => db.exec("INSERT INTO base VALUES(1,'写入一'),(2,'写入二'),(3,'写入三')"));
    disk(target, db => db.exec("INSERT INTO base VALUES(1,'目标一'),(3,'目标三')"));
    const { app } = runtime(target, transport, [source]);
    const plan = await appendPreview(app, target, source, [{ source: 'base', name: 'base' }], mode);
    disk(target, db => db.exec("DELETE FROM base WHERE id=3; INSERT INTO base VALUES(2,'外部新增')"));
    expect(await apply(app, plan).result).toMatchObject({ outcome: 'rolled-back', fact: { action: mode, completedStatements: 0 },
      message: expect.stringContaining('主键匹配范围') });
    expect(disk(target, db => db.prepare('SELECT * FROM base ORDER BY id').all())).toEqual([{ id: 1, note: '目标一' }, { id: 2, note: '外部新增' }]);
  });

  it('仅更新模式会按主键复核待覆盖原值，交换两行内容后拒绝旧预览', async () => {
    const target = fixture(), source = fixture(); source.id = '并发更新来源';
    disk(source, db => db.exec("INSERT INTO base VALUES(1,'替换一'),(2,'替换二')"));
    disk(target, db => db.exec("INSERT INTO base VALUES(1,'目标一'),(2,'目标二')"));
    const { app } = runtime(target, transport, [source]);
    const plan = await appendPreview(app, target, source, [{ source: 'base', name: 'base' }], 'update-existing');
    disk(target, db => db.exec("UPDATE base SET note=CASE id WHEN 1 THEN '目标二' ELSE '目标一' END"));
    const result = await apply(app, plan).result;
    expect(result).toMatchObject({ outcome: 'rolled-back', fact: { completedStatements: 0 }, message: expect.stringContaining('将覆盖的目标字段') });
    expect(disk(target, db => db.prepare('SELECT * FROM base ORDER BY id').all())).toEqual([{ id: 1, note: '目标二' }, { id: 2, note: '目标一' }]);
  });

  it.each(['merge', 'update-existing', 'skip-existing'] as const)('复合业务键匹配可保留不同的目标主键（%s）', async mode => {
    const target = fixture(), source = fixture(); source.id = '业务键来源'; source.sqlite.readOnly = true;
    disk(source, db => db.exec(`CREATE TABLE feed(id INTEGER PRIMARY KEY,region TEXT,sku TEXT,note TEXT,source_only TEXT);
      INSERT INTO feed VALUES(1,'west','A','匹配','不传'),(2,'east','B','新增','不传');`));
    disk(target, db => db.exec(`CREATE TABLE archive(id INTEGER PRIMARY KEY AUTOINCREMENT,region TEXT,sku TEXT,note TEXT,tag TEXT DEFAULT '默认');
      CREATE UNIQUE INDEX uq_archive ON archive(region COLLATE NOCASE, sku COLLATE RTRIM);
      CREATE UNIQUE INDEX partial_archive ON archive(sku) WHERE region IS NULL;
      CREATE UNIQUE INDEX expression_archive ON archive(lower(note));
      CREATE INDEX nonunique_archive ON archive(note);
      INSERT INTO archive VALUES(2,'North','Z','仅目标','旧'),(10,'West','A ','原值','保留'),(11,NULL,'N','空键目标','旧');`));
    const { app } = runtime(target, transport, [source]);
    const bytes = readFileSync(source.sqlite.filePath!);
    const matchKey = { name: 'uq_archive', columns: ['region', 'sku'] };
    const metadata = await app.request('metadata.tableElements', { connectionId: target.id, database: 'main', table: 'archive', sqliteTransferKeys: true });
    expect(metadata).toMatchObject({ sqliteTransferKeys: [matchKey] });
    const readTarget = () => disk(target, db => db.prepare('SELECT * FROM archive ORDER BY id').all());
    const before = readTarget();
    const plan = await appendPreview(app, target, source, [{ source: 'feed', name: 'archive', matchKey }], mode);
    expect(plan.warnings).toContain('archive · 匹配键 uq_archive（region、sku）');
    if (mode !== 'update-existing') expect(plan.sql.find(sql => sql.startsWith('INSERT OR ABORT INTO main.')))
      .toContain('("region", "sku", "note")');
    expect(readTarget()).toEqual(before);
    expect(await apply(app, plan).result).toMatchObject({ outcome: 'committed', definitionVerified: true, fact: { action: mode } });
    expect(readTarget()).toEqual([
      before[0], { id: 10, region: 'West', sku: 'A ', note: mode === 'skip-existing' ? '原值' : '匹配', tag: '保留' }, before[2],
      ...(mode === 'update-existing' ? [] : [{ id: 12, region: 'east', sku: 'B', note: '新增', tag: '默认' }]),
    ]);
    expect(readFileSync(source.sqlite.filePath!)).toEqual(bytes);
  });

  it('宽复合唯一约束保留完整匹配字段，预览提示符合传输限额', async () => {
    const target = fixture(), source = fixture(); source.id = '宽业务键来源';
    const columns = Array.from({ length: 20 }, (_, index) => '字段' + index + 'A'.repeat(220));
    const quoted = columns.map(name => '"' + name + '"');
    const fields = quoted.map(name => name + ' TEXT').join(',');
    const values = columns.map(() => "'匹配'").join(',');
    disk(source, db => db.exec(`CREATE TABLE feed(id INTEGER PRIMARY KEY,${fields},note TEXT);
      INSERT INTO feed VALUES(55,${values},'新值')`));
    disk(target, db => db.exec(`CREATE TABLE archive(id INTEGER PRIMARY KEY,${fields},note TEXT,UNIQUE (${quoted.join(',')}))`));
    const { app } = runtime(target, transport, [source]);
    const matchKey = { name: 'sqlite_autoindex_archive_1', columns };
    const plan = await appendPreview(app, target, source, [{ source: 'feed', name: 'archive', matchKey }], 'merge');
    expect(plan.warnings).toContain('archive · 匹配键 sqlite_autoindex_archive_1（20 个字段）');
    expect(await apply(app, plan).result).toMatchObject({ outcome: 'committed' });
    expect(disk(target, db => db.prepare('SELECT id,note FROM archive').all())).toEqual([{ id: 1, note: '新值' }]);
  });

  it('业务键使用有序字段和目标原生比较规则。匹配字段失效、空键和重复键安全退出', async () => {
    const target = fixture(), source = fixture(); source.id = '业务键校验来源';
    disk(source, db => db.exec(`INSERT INTO base VALUES(1,'起初不提交');
      CREATE TABLE feed(id INTEGER,code TEXT,note TEXT); INSERT INTO feed VALUES(2,'sku','新值'),(3,'SKU','重复');`));
    disk(target, db => db.exec(`CREATE TABLE archive(id INTEGER PRIMARY KEY,code TEXT,note TEXT);
      CREATE UNIQUE INDEX uq_archive ON archive(code COLLATE NOCASE); INSERT INTO archive VALUES(90,'SKu','旧');`));
    const { app } = runtime(target, transport, [source]);
    const pair = { source: 'feed', name: 'archive', matchKey: { name: 'uq_archive', columns: ['code'] } };
    const batch = () => appendPreview(app, target, source, [{ source: 'base', name: 'base' }, pair], 'merge');
    await expect(appendPreview(app, target, source, [{ ...pair, matchKey: { ...pair.matchKey, columns: ['note'] } }], 'merge'))
      .rejects.toThrow('目标唯一匹配键已变化');
    for (const key of ['duplicate', 'null']) {
      if (key === 'null') disk(source, db => db.exec('UPDATE feed SET code=NULL WHERE id=3'));
      expect(await apply(app, await batch()).result).toMatchObject({ outcome: 'rolled-back',
        message: expect.stringContaining('来源匹配键含空值、重复值') });
      expect(disk(target, db => db.prepare('SELECT * FROM base').all())).toEqual([]);
    }
    disk(source, db => db.exec("UPDATE feed SET code='second' WHERE id=3"));
    const stale = await batch();
    disk(target, db => db.exec('UPDATE archive SET id=91'));
    expect(await apply(app, stale).result).toMatchObject({ outcome: 'rolled-back', fact: { completedStatements: 0 },
      message: expect.stringContaining('唯一键匹配范围') });
    const explicit = await appendPreview(app, target, source, [{ ...pair,
      columns: ['id', 'code', 'note'].map(name => ({ source: name, name })) }], 'merge');
    expect(await apply(app, explicit).result).toMatchObject({ outcome: 'committed' });
    expect(disk(target, db => db.prepare('SELECT * FROM archive ORDER BY id').all()))
      .toEqual([{ id: 3, code: 'second', note: '重复' }, { id: 91, code: 'SKu', note: '新值' }]);
  });

  it('主键合并拒绝重复键、空键和外键级联副作用，回滚同批已完成的写入', async () => {
    const target = fixture(), source = fixture(); source.id = '合并拒绝来源';
    disk(source, db => db.exec(`INSERT INTO base VALUES(1,'更新不应留下');
      CREATE TABLE data(id TEXT,token TEXT); INSERT INTO data VALUES('key','new'),('KEY ','duplicate');`));
    disk(target, db => db.exec(`INSERT INTO base VALUES(1,'初始');
      CREATE TABLE data(id TEXT PRIMARY KEY COLLATE NOCASE,token TEXT UNIQUE);
      INSERT INTO data VALUES('Key','old');
      CREATE TABLE child(token TEXT REFERENCES data(token) ON UPDATE CASCADE); INSERT INTO child VALUES('old');`));
    const { app } = runtime(target, transport, [source]);
    const plan = () => appendPreview(app, target, source, [{ source: 'base', name: 'base' }, { source: 'data', name: 'data' }], 'merge');
    const state = () => disk(target, db => ({ base: db.prepare('SELECT note FROM base').get()?.note,
      data: db.prepare('SELECT token FROM data').get()?.token, child: db.prepare('SELECT token FROM child').get()?.token }));
    const before = state();
    disk(source, db => db.exec("UPDATE data SET id='KEY' WHERE token='duplicate'"));
    expect(await apply(app, await plan()).result).toMatchObject({ outcome: 'rolled-back', message: expect.stringContaining('来源主键含空值、重复值') });
    expect(state()).toEqual(before);
    disk(source, db => db.exec("UPDATE data SET id=NULL WHERE token='duplicate'"));
    expect(await apply(app, await plan()).result).toMatchObject({ outcome: 'rolled-back', message: expect.stringContaining('来源主键含空值、重复值') });
    expect(state()).toEqual(before);
    disk(source, db => db.exec("DELETE FROM data WHERE token='duplicate'"));
    expect(await apply(app, await plan()).result).toMatchObject({ outcome: 'rolled-back', message: expect.stringContaining('引发了关联记录变更') });
    expect(state()).toEqual(before);
  });

  it.each(['append', 'merge'] as const)('按业务字段转换复合来源外键，保留未绑定记录（%s）', async mode => {
    const target = fixture(), source = fixture(); source.id = '外键转换来源'; source.sqlite.readOnly = true;
    disk(source, db => db.exec(`CREATE TABLE depot(region TEXT COLLATE NOCASE, slot INTEGER, original_code TEXT,
        PRIMARY KEY(region,slot)) WITHOUT ROWID;
      INSERT INTO depot VALUES('West',1,'alpha'),('East',2,'未选');
      CREATE TABLE incoming(id INTEGER PRIMARY KEY,region TEXT,slot INTEGER,note TEXT, FOREIGN KEY(region,slot) REFERENCES DEPOT);
      INSERT INTO incoming VALUES(10,'west',1,'导入'),(11,'West',NULL,'未绑定'),(12,'East',2,'筛掉')`));
    disk(target, db => db.exec(`CREATE TABLE warehouse(id INTEGER PRIMARY KEY,code TEXT COLLATE NOCASE UNIQUE);
      INSERT INTO warehouse VALUES(1,'其它业务'),(900,'ALPHA');
      CREATE TABLE archive(id INTEGER PRIMARY KEY,parent_id INTEGER REFERENCES warehouse(id),note TEXT);
      ${mode === 'merge' ? "INSERT INTO archive VALUES(10,1,'旧值')" : ''}`));
    const { app } = runtime(target, transport, [source]);
    const readTarget = () => disk(target, db => db.prepare('SELECT * FROM archive ORDER BY id').all());
    const original = readFileSync(source.sqlite.filePath!);
    const plan = await appendPreview(app, target, source, [{
      source: 'incoming', name: 'archive', foreignKeyRemaps: [{
        source: { table: 'DEPOT', pairs: [{ local: 'region', remote: null }, { local: 'slot', remote: null }] },
        target: { table: 'warehouse', pairs: [{ local: 'parent_id', remote: 'id' }] },
        targetKey: { name: 'sqlite_autoindex_warehouse_1', columns: ['code'] }, sourceFields: ['original_code'],
      }],
      sourceFilter: { mode: 'and', filters: [{ column: 'id', operator: 'lt', value: { kind: 'integer', value: '12' } }] },
    }], mode);
    expect(plan.warnings).toContain('archive · 按已有父记录转换 1 项外键');
    expect(readTarget()).toEqual(mode === 'merge' ? [{ id: 10, parent_id: 1, note: '旧值' }] : []);
    expect(await apply(app, plan).result).toMatchObject({ outcome: 'committed', definitionVerified: true });
    expect(readTarget()).toEqual([{ id: 10, parent_id: 900, note: '导入' }, { id: 11, parent_id: null, note: '未绑定' }]);
    expect(disk(target, db => db.prepare('SELECT * FROM warehouse ORDER BY id').all()))
      .toEqual([{ id: 1, code: '其它业务' }, { id: 900, code: 'ALPHA' }]);
    expect(readFileSync(source.sqlite.filePath!)).toEqual(original);
  });

  it.each(['merge', 'replace'] as const)('先写同批父表并用实际生成键写入子表（%s）', async mode => {
    const target = fixture(), source = fixture(); source.id = '同批父子表来源';
    disk(source, db => db.exec(`CREATE TABLE original(id INTEGER PRIMARY KEY, order_no TEXT, tag TEXT);
      INSERT INTO original VALUES(7,'order-7','选中'),(8,'order-8','选中');
      CREATE TABLE incoming(id INTEGER PRIMARY KEY,ref INTEGER REFERENCES original(id),note TEXT);
      INSERT INTO incoming VALUES(10,7,'新关联'),(11,8,'已有业务')`));
    disk(target, db => db.exec(`CREATE TABLE actual(id INTEGER PRIMARY KEY AUTOINCREMENT,code TEXT COLLATE NOCASE UNIQUE,tag TEXT);
      INSERT INTO actual VALUES(900,'ORDER-8','旧关联');
      CREATE TABLE archive(id INTEGER PRIMARY KEY,parent INTEGER REFERENCES actual(id) ON DELETE CASCADE,note TEXT);
      INSERT INTO archive VALUES(11,900,'原子记录')`));
    const { app } = runtime(target, transport, [source]);
    const businessKey = { name: 'sqlite_autoindex_actual_1', columns: ['code'] };
    const tables: SqliteTableExistingTransferDraft['tables'] = [{
      source: 'incoming', name: 'archive', foreignKeyRemaps: [{
        source: { table: 'original', pairs: [{ local: 'ref', remote: 'id' }] },
        target: { table: 'actual', pairs: [{ local: 'parent', remote: 'id' }] },
        targetKey: businessKey, sourceFields: ['order_no'],
      }],
      sourceFilter: { mode: 'and', filters: [{ column: 'id', operator: 'gte', value: { kind: 'integer', value: '10' } }] },
    }, {
      source: 'original', name: 'actual', columns: [{ source: 'order_no', name: 'code' }, { source: 'tag', name: 'tag' }],
      ...(mode === 'merge' ? { matchKey: businessKey } : {}),
      sourceFilter: { mode: 'and', filters: [{ column: 'tag', operator: 'eq', value: { kind: 'text', value: '选中' } }] },
    }];
    const preview = () => appendPreview(app, target, source, tables, mode);
    disk(source, db => db.exec("UPDATE original SET tag='排除' WHERE id=7"));
    await expect(preview()).rejects.toThrow('本批未选中所需父记录');
    disk(source, db => db.exec("UPDATE original SET tag='选中' WHERE id=7"));
    const readTarget = () => disk(target, db => db.prepare('SELECT c.id,c.parent,p.code,c.note FROM archive c JOIN actual p ON p.id=c.parent ORDER BY c.id').all());
    const before = readTarget();
    if (mode === 'replace') {
      disk(source, db => db.exec("UPDATE original SET tag='排除' WHERE id=8"));
      const invalid = await preview();
      expect(await apply(app, invalid).result).toMatchObject({
        outcome: 'rolled-back', message: expect.stringContaining('本批写入后仍缺少对应父记录'),
      });
      expect(readTarget()).toEqual(before);
      expect(disk(target, db => db.prepare('SELECT id,code,tag FROM actual').all()))
        .toEqual([{ id: 900, code: 'ORDER-8', tag: '旧关联' }]);
      disk(source, db => db.exec("UPDATE original SET tag='选中' WHERE id=8"));
    }
    const sourceBytes = readFileSync(source.sqlite.filePath!);
    const plan = await preview();
    expect(plan.tables).toEqual(['archive', 'actual']);
    expect(plan.warnings).toContain('archive · 按同批写入后的父记录转换 1 项外键');
    expect(plan.sql.findIndex(sql => sql.startsWith('INSERT OR ABORT INTO main."actual"'))).toBeLessThan(
      plan.sql.findIndex(sql => sql.startsWith('INSERT OR ABORT INTO main."archive"')));
    expect(readTarget()).toEqual(before);
    expect(await apply(app, plan).result).toMatchObject({ outcome: 'committed', definitionVerified: true });
    const actual = readTarget();
    expect(actual).toEqual([{ id: 10, parent: expect.any(Number), code: 'order-7', note: '新关联' },
      { id: 11, parent: expect.any(Number), code: mode === 'merge' ? 'ORDER-8' : 'order-8', note: '已有业务' }]);
    expect(Number(actual[0].parent)).toBeGreaterThan(900);
    if (mode === 'merge') expect(actual[1].parent).toBe(900);
    else expect(Number(actual[1].parent)).toBeGreaterThan(900);
    expect(disk(target, db => db.prepare('PRAGMA foreign_key_check').all())).toEqual([]);
    expect(readFileSync(source.sqlite.filePath!)).toEqual(sourceBytes);
  });

  it.each(['merge', 'skip-existing'] as const)('按转换后的复合业务键匹配子表，并继续转换下一级外键（%s）', async mode => {
    const target = fixture(), source = fixture(); source.id = '三级外键转换来源';
    disk(source, db => db.exec(`CREATE TABLE orders(id INTEGER PRIMARY KEY, site TEXT, code TEXT, UNIQUE(id,site));
      INSERT INTO orders VALUES(7,'west','known'),(8,'south','new');
      CREATE TABLE items(ref INTEGER, zone TEXT, line TEXT COLLATE NOCASE, note TEXT, PRIMARY KEY(ref,zone,line),
        FOREIGN KEY(ref,zone) REFERENCES orders(id,site)) WITHOUT ROWID;
      INSERT INTO items VALUES(7,'west','a','已知行'),(8,'south','a','新增行');
      CREATE TABLE serials(id INTEGER PRIMARY KEY, ref INTEGER, zone TEXT, line TEXT, FOREIGN KEY(ref,zone,line) REFERENCES items);
      INSERT INTO serials VALUES(1,7,'west','A'),(2,8,'south','a')`));
    disk(target, db => db.exec(`CREATE TABLE order_dst(id INTEGER PRIMARY KEY, region TEXT, code TEXT COLLATE NOCASE UNIQUE, UNIQUE(id,region));
      INSERT INTO order_dst VALUES(7,'west','其他订单'),(900,'west','KNOWN');
      CREATE TABLE item_dst(id INTEGER PRIMARY KEY, order_id INTEGER, region TEXT COLLATE NOCASE,
        slot TEXT COLLATE NOCASE, note TEXT, UNIQUE(order_id,region,slot), FOREIGN KEY(order_id,region) REFERENCES order_dst(id,region));
      INSERT INTO item_dst VALUES(100,7,'west','A','其他明细'),(400,900,'west','A','原值');
      CREATE TABLE serial_dst(id INTEGER PRIMARY KEY, item_id INTEGER REFERENCES item_dst(id));
      INSERT INTO serial_dst VALUES(1,400)`));
    const orderKey = { name: 'sqlite_autoindex_order_dst_1', columns: ['code'] };
    const itemKey = { name: 'sqlite_autoindex_item_dst_1', columns: ['order_id', 'region', 'slot'] };
    const tables: SqliteTableExistingTransferDraft['tables'] = [{
      source: 'serials', name: 'serial_dst', foreignKeyRemaps: [{
        source: { table: 'items', pairs: [{ local: 'ref', remote: null }, { local: 'zone', remote: null }, { local: 'line', remote: null }] },
        target: { table: 'item_dst', pairs: [{ local: 'item_id', remote: 'id' }] },
        targetKey: itemKey, sourceFields: ['ref', 'zone', 'line'],
      }],
    }, {
      source: 'items', name: 'item_dst', columns: [{ source: 'line', name: 'slot' }, { source: 'note', name: 'note' }],
      matchKey: itemKey, foreignKeyRemaps: [{
        source: { table: 'orders', pairs: [{ local: 'ref', remote: 'id' }, { local: 'zone', remote: 'site' }] },
        target: { table: 'order_dst', pairs: [{ local: 'order_id', remote: 'id' }, { local: 'region', remote: 'region' }] },
        targetKey: orderKey, sourceFields: ['code'],
      }],
    }, { source: 'orders', name: 'order_dst', matchKey: orderKey, columns: [{ source: 'site', name: 'region' }, { source: 'code', name: 'code' }] }];
    const { app } = runtime(target, transport, [source]);
    const inspect = () => disk(target, db => ({
      orders: db.prepare('SELECT * FROM order_dst ORDER BY id').all(),
      items: db.prepare('SELECT * FROM item_dst ORDER BY id').all(),
      serials: db.prepare('SELECT * FROM serial_dst ORDER BY id').all(),
      violations: db.prepare('PRAGMA foreign_key_check').all(),
    }));
    const before = inspect(), sourceBytes = readFileSync(source.sqlite.filePath!);
    const plan = await appendPreview(app, target, source, tables, mode);
    expect(plan.warnings).toContain(mode === 'merge'
      ? 'items → item_dst · 匹配 1 行，更新 1 行，插入 1 行'
      : 'items → item_dst · 匹配 1 行，插入 1 行，跳过 1 行');
    expect(inspect()).toEqual(before);
    expect(await apply(app, plan).result).toMatchObject({ outcome: 'committed', definitionVerified: true });
    expect(inspect()).toEqual({
      orders: [...before.orders, { id: 901, region: 'south', code: 'new' }],
      items: [before.items[0], { ...before.items[1], note: mode === 'merge' ? '已知行' : '原值' },
        { id: 401, order_id: 901, region: 'south', slot: 'a', note: '新增行' }],
      serials: [...before.serials, { id: 2, item_id: 401 }], violations: [],
    });
    expect(readFileSync(source.sqlite.filePath!)).toEqual(sourceBytes);
  });

  it('父记录失配、两条来源身份折叠及预览后目标实际键变化均阻止写入', async () => {
    const target = fixture(), source = fixture(); source.id = '外键转换校验来源';
    disk(source, db => db.exec(`CREATE TABLE original(id INTEGER PRIMARY KEY, code TEXT);
      INSERT INTO original VALUES(1,'sku'),(2,'SKU');
      CREATE TABLE incoming(id INTEGER PRIMARY KEY, parent INTEGER REFERENCES original(id));
      INSERT INTO incoming VALUES(10,1),(20,2)`));
    disk(target, db => db.exec(`CREATE TABLE actual(id INTEGER PRIMARY KEY,code TEXT COLLATE NOCASE UNIQUE);
      INSERT INTO actual VALUES(900,'Sku');
      CREATE TABLE archive(id INTEGER PRIMARY KEY,parent INTEGER REFERENCES actual(id))`));
    const { app } = runtime(target, transport, [source]);
    const tables: SqliteTableExistingTransferDraft['tables'] = [{
      source: 'incoming', name: 'archive', foreignKeyRemaps: [{
        source: { table: 'original', pairs: [{ local: 'parent', remote: 'id' }] },
        target: { table: 'actual', pairs: [{ local: 'parent', remote: 'id' }] },
        targetKey: { name: 'sqlite_autoindex_actual_1', columns: ['code'] }, sourceFields: ['code'],
      }],
    }];
    const preview = () => appendPreview(app, target, source, tables);
    await expect(preview()).rejects.toThrow('多条来源父记录匹配同一目标父记录');
    disk(source, db => db.exec('DELETE FROM incoming WHERE id=20'));
    const stale = await preview();
    disk(target, db => db.exec('UPDATE actual SET id=901'));
    expect(await apply(app, stale).result).toMatchObject({ outcome: 'rolled-back', fact: { completedStatements: 0 },
      message: expect.stringContaining('父键配对结果') });
    const missing = await preview();
    disk(target, db => db.exec('DELETE FROM actual'));
    expect(await apply(app, missing).result).toMatchObject({ outcome: 'rolled-back', fact: { completedStatements: 0 },
      message: expect.stringContaining('缺少对应父记录') });
    expect(disk(target, db => db.prepare('SELECT * FROM archive').all())).toEqual([]);
  });

  it('跨文件批量追加已有父子表，保留准确字节、类型、旧记录及目标默认值', async () => {
    const target = fixture(), source = fixture(); source.id = '原生追加只读源'; source.sqlite.readOnly = true;
    disk(source, db => db.exec(`CREATE TABLE original_parent(id INTEGER PRIMARY KEY);
      INSERT INTO original_parent VALUES(7);
      CREATE TABLE original_child(id INTEGER PRIMARY KEY, parent INTEGER, label TEXT, raw BLOB, amount ANY) STRICT;
      INSERT INTO original_child VALUES(9223372036854775807,7,CAST(X'610062' AS TEXT),X'00FF',-0.0);`));
    disk(target, db => db.exec(`CREATE TABLE parent(id INTEGER PRIMARY KEY);
      INSERT INTO parent VALUES(1);
      CREATE TABLE child(id INTEGER PRIMARY KEY,parent INTEGER REFERENCES parent(id),note TEXT,raw BLOB,amount ANY,tag TEXT DEFAULT '旧规则') STRICT;
      INSERT INTO child VALUES(1,1,'保留',X'',NULL,'旧记录');`));
    const { app } = runtime(target, transport, [source]);
    const sourceBytes = readFileSync(source.sqlite.filePath!);
    const plan = await appendPreview(app, target, source, [
      { source: 'original_child', name: 'child', columns: ['id', 'parent', 'label', 'raw', 'amount'].map(key => ({ source: key, name: key === 'label' ? 'note' : key })) },
      { source: 'original_parent', name: 'parent' },
    ]);
    expect(plan).toMatchObject({ confirmation: 'main', tables: ['child', 'parent'] });
    expect(plan.sql[1]).toContain('RETURNING');
    expect(disk(target, db => db.prepare('SELECT count(*) AS n FROM child').get()?.n)).toBe(1);
    const outcome = await apply(app, plan).result;
    expect(outcome).toMatchObject({ outcome: 'committed', definitionVerified: true, fact: { action: 'append' }, message: '已向 2 张 SQLite 表追加 2 行' });
    const result = disk(target, db => db.prepare('SELECT CAST(id AS TEXT) AS id,parent,hex(note) AS note,hex(raw) AS raw,amount,tag FROM child ORDER BY id').all());
    expect(result).toEqual([{ id: '1', parent: 1, note: 'E4BF9DE79599', raw: '', amount: null, tag: '旧记录' },
      { id: '9223372036854775807', parent: 7, note: '610062', raw: '00FF', amount: -0, tag: '旧规则' }]);
    expect(readFileSync(source.sqlite.filePath!)).toEqual(sourceBytes);
  });

  it('整批追加在主键冲突、类型转换或目标触发器时保护已有记录', async () => {
    const target = fixture(), source = fixture(); source.id = '原生追加校验源';
    disk(source, db => db.exec(`INSERT INTO base VALUES(3,'未提交'); CREATE TABLE data(id INTEGER PRIMARY KEY,value TEXT); INSERT INTO data VALUES(2,'0007');`));
    disk(target, db => db.exec(`CREATE TABLE data(id INTEGER PRIMARY KEY,value INTEGER); INSERT INTO data VALUES(2,42);`));
    const { app } = runtime(target, transport, [source]);
    const batch = () => appendPreview(app, target, source, [{ source: 'base', name: 'base' }, { source: 'data', name: 'data' }]);
    expect(await apply(app, await batch()).result).toMatchObject({ outcome: 'rolled-back', fact: { rollbackAcknowledged: true } });
    expect(disk(target, db => db.prepare('SELECT count(*) AS n FROM base').get()?.n)).toBe(0);
    disk(target, db => db.exec('UPDATE data SET id=4'));
    expect(await apply(app, await batch()).result).toMatchObject({ outcome: 'rolled-back', message: expect.stringContaining('目标写入值与来源不同') });
    expect(disk(target, db => db.prepare('SELECT * FROM data').all())).toEqual([{ id: 4, value: 42 }]);
    expect(disk(target, db => db.prepare('SELECT count(*) AS n FROM base').get()?.n)).toBe(0);
    const stale = await batch();
    disk(source, db => db.exec("INSERT INTO base VALUES(5,'预览后新增')"));
    expect(await apply(app, stale).result).toMatchObject({ outcome: 'rolled-back', fact: { completedStatements: 0 }, message: expect.stringContaining('来源记录数') });
    disk(target, db => db.exec('CREATE TRIGGER data_log AFTER INSERT ON data BEGIN SELECT NEW.value; END'));
    await expect(batch()).rejects.toThrow('目标表存在触发器');
  });

  it('替换先清空批内级联子表、保留表定义，来源筛选为零时清空旧记录', async () => {
    const target = fixture(), source = fixture(); source.id = '替换来源';
    disk(source, db => db.exec(`INSERT INTO base VALUES(2,'新父表'); CREATE TABLE feed(id INTEGER PRIMARY KEY,parent INTEGER,payload TEXT);
      INSERT INTO feed VALUES(9223372036854775807,2,CAST(X'610062' AS TEXT)); CREATE TABLE omitted(id INTEGER PRIMARY KEY); INSERT INTO omitted VALUES(5);`));
    disk(target, db => db.exec(`CREATE TABLE child(id INTEGER PRIMARY KEY,parent INTEGER REFERENCES base ON DELETE CASCADE,payload TEXT, tag TEXT DEFAULT '新默认');
      CREATE INDEX child_payload ON child(payload); CREATE TABLE archive(id INTEGER PRIMARY KEY);
      INSERT INTO base VALUES(1,'旧父表'); INSERT INTO child VALUES(1,1,'旧数据','旧默认'); INSERT INTO archive VALUES(99);`));
    const { app } = runtime(target, transport, [source]);
    const sourceBytes = readFileSync(source.sqlite.filePath!);
    const plan = await appendPreview(app, target, source, [
      { source: 'base', name: 'base' }, { source: 'feed', name: 'child' }, { source: 'omitted', name: 'archive',
        sourceFilter: { mode: 'and', filters: [{ column: 'id', operator: 'eq', value: { kind: 'integer', value: '6' } }] } },
    ], 'replace');
    expect(plan.confirmation).toBe('替换 main');
    expect(plan.sql.slice(1, 4)).toEqual(['DELETE FROM main."child" RETURNING 1', 'DELETE FROM main."archive" RETURNING 1', 'DELETE FROM main."base" RETURNING 1']);
    expect(plan.warnings).toContain('omitted → archive · 删除 1 行，写入 0 行（目标表将为空）');
    expect(disk(target, db => db.prepare('SELECT id,note FROM base').all())).toEqual([{ id: 1, note: '旧父表' }]);
    expect(await apply(app, plan).result).toMatchObject({ outcome: 'committed', fact: { action: 'replace', requestedStatements: 7, completedStatements: 7 },
      message: '已替换 3 张 SQLite 表的数据，删除 3 行，写入 2 行' });
    expect(disk(target, db => db.prepare('SELECT CAST(id AS TEXT) AS id,parent,hex(payload) AS payload,tag FROM child').all()))
      .toEqual([{ id: '9223372036854775807', parent: 2, payload: '610062', tag: '新默认' }]);
    expect(disk(target, db => db.prepare('SELECT id FROM archive').all())).toEqual([]);
    expect(disk(target, db => db.prepare('PRAGMA foreign_key_check').all())).toEqual([]);
    expect(exists(target, 'child_payload')).toBe(1);
    expect(readFileSync(source.sqlite.filePath!)).toEqual(sourceBytes);
  });

  it('条件替换混合整表替换，核对目标默认值、生成列并保留范围外编辑', async () => {
    const target = fixture(), source = fixture(); source.id = '条件替换来源';
    disk(source, db => db.exec(`INSERT INTO base VALUES(20,'整表替换');
      CREATE TABLE feed(id INTEGER PRIMARY KEY,note TEXT, selected INTEGER);
      INSERT INTO feed VALUES(10,'待写入',1),(11,'来源未选',0)`));
    disk(target, db => db.exec(`INSERT INTO base VALUES(3,'旧记录');
      CREATE TABLE archive(id INTEGER PRIMARY KEY,note TEXT,wave TEXT DEFAULT 'roll',
        bucket TEXT GENERATED ALWAYS AS (upper(wave)) STORED);
      INSERT INTO archive(id,note,wave) VALUES(1,'旧批次','roll'),(2,'历史记录','hold')`));
    const { app } = runtime(target, transport, [source]);
    const readArchive = () => disk(target, db => db.prepare('SELECT * FROM archive ORDER BY id').all());
    const before = readArchive();
    const plan = await appendPreview(app, target, source, [
      { source: 'base', name: 'base' },
      { source: 'feed', name: 'archive', columns: ['id', 'note'].map(name => ({ source: name, name })),
        sourceFilter: { mode: 'and', filters: [{ column: 'selected', operator: 'eq', value: { kind: 'integer', value: '1' } }] },
        targetFilter: { mode: 'and', filters: [{ column: 'bucket', operator: 'eq', value: { kind: 'text', value: 'ROLL' } }] } },
    ], 'replace');
    expect(plan.confirmation).toBe('替换 main');
    expect(plan.warnings).toContain('feed → archive · 条件内删除 1 行，写入 1 行');
    expect(plan.sql.some(sql => sql.startsWith('DELETE FROM main."archive" WHERE'))).toBe(true);
    expect(readArchive()).toEqual(before);
    disk(target, db => db.exec("UPDATE archive SET note='范围外并发编辑' WHERE id=2"));
    expect(await apply(app, plan).result).toMatchObject({ outcome: 'committed', definitionVerified: true });
    expect(readArchive()).toEqual([{ id: 2, note: '范围外并发编辑', wave: 'hold', bucket: 'HOLD' },
      { id: 10, note: '待写入', wave: 'roll', bucket: 'ROLL' }]);
    expect(disk(target, db => db.prepare('SELECT * FROM base').all())).toEqual([{ id: 20, note: '整表替换' }]);
  });

  it('条件替换拦截同计数目标范围漂移、越界新增，空来源只删除符合条件的行', async () => {
    const target = fixture(), source = fixture(); source.id = '条件替换回滚来源';
    disk(source, db => db.exec("INSERT INTO base VALUES(21,'另表新值'); CREATE TABLE feed(id INTEGER PRIMARY KEY,batch TEXT); INSERT INTO feed VALUES(3,NULL)"));
    disk(target, db => db.exec("INSERT INTO base VALUES(20,'另表原值'); CREATE TABLE archive(id INTEGER PRIMARY KEY,batch TEXT); INSERT INTO archive VALUES(1,'roll'),(2,'keep')"));
    const { app } = runtime(target, transport, [source]);
    const readTarget = () => disk(target, db => ['base', 'archive'].map(name => db.prepare('SELECT * FROM ' + name + ' ORDER BY id').all()));
    const tables: SqliteTableExistingTransferDraft['tables'] = [
      { source: 'base', name: 'base' },
      { source: 'feed', name: 'archive', targetFilter: { mode: 'and', filters: [{ column: 'batch', operator: 'eq', value: { kind: 'text', value: 'roll' } }] } },
    ];
    const preview = () => appendPreview(app, target, source, tables, 'replace');
    const stale = await preview();
    disk(target, db => db.exec("UPDATE archive SET batch=CASE id WHEN 1 THEN 'keep' ELSE 'roll' END"));
    const before = readTarget();
    expect(await apply(app, stale).result).toMatchObject({ outcome: 'rolled-back', fact: { completedStatements: 0 } });
    const unsafe = await preview();
    expect(await apply(app, unsafe).result).toMatchObject({ outcome: 'rolled-back', fact: { rollbackAcknowledged: true },
      message: expect.stringContaining('有新增记录不满足目标筛选条件') });
    expect(readTarget()).toEqual(before);
    disk(source, db => db.exec('DELETE FROM feed'));
    const empty = await preview();
    expect(empty.warnings).toContain('feed → archive · 条件内删除 1 行，写入 0 行（仅删除命中记录）');
    expect(await apply(app, empty).result).toMatchObject({ outcome: 'committed' });
    expect(readTarget()).toEqual([[{ id: 21, note: '另表新值' }], [{ id: 1, batch: 'keep' }]]);
  });

  it('条件替换保留批内未选中的子记录，阻止删除父记录引发的级联', async () => {
    const target = fixture(), source = fixture(); source.id = '条件替换级联来源';
    disk(source, db => db.exec("INSERT INTO base VALUES(1,'new'); CREATE TABLE feed(id INTEGER PRIMARY KEY,parent INTEGER)"));
    disk(target, db => db.exec(`INSERT INTO base VALUES(1,'old');
      CREATE TABLE child(id INTEGER PRIMARY KEY,parent INTEGER REFERENCES base(id) ON DELETE CASCADE);
      INSERT INTO child VALUES(1,1),(2,1)`));
    const { app } = runtime(target, transport, [source]);
    const onlyOne: SqliteTransferSourceFilter = { mode: 'and', filters: [{ column: 'id', operator: 'eq', value: { kind: 'integer', value: '1' } }] };
    const plan = await appendPreview(app, target, source, [
      { source: 'base', name: 'base', targetFilter: onlyOne },
      { source: 'feed', name: 'child', targetFilter: onlyOne },
    ], 'replace');
    expect(await apply(app, plan).result).toMatchObject({ outcome: 'rolled-back', message: expect.stringContaining('关联记录变更') });
    expect(disk(target, db => db.prepare('SELECT * FROM child ORDER BY id').all())).toEqual([{ id: 1, parent: 1 }, { id: 2, parent: 1 }]);
    expect(disk(target, db => db.prepare('SELECT * FROM base').all())).toEqual([{ id: 1, note: 'old' }]);
  });

  it('替换发现同数量的来源或目标内容变化时拒绝写入，额外级联使整批回滚', async () => {
    const target = fixture(), source = fixture(); source.id = '替换防覆盖来源';
    disk(source, db => db.exec("INSERT INTO base VALUES(2,'新值'); CREATE TABLE more(id INTEGER PRIMARY KEY); INSERT INTO more VALUES(2)"));
    disk(target, db => db.exec(`CREATE TABLE extra(id INTEGER PRIMARY KEY, tag TEXT DEFAULT '原值');
      CREATE TABLE outside(id INTEGER PRIMARY KEY, parent INTEGER REFERENCES base ON DELETE CASCADE);
      INSERT INTO base VALUES(1,'旧值'); INSERT INTO extra VALUES(1,'旧值'); INSERT INTO outside VALUES(5,1);`));
    const { app } = runtime(target, transport, [source]);
    const readTarget = () => disk(target, db => ['extra', 'base', 'outside'].map(table => db.prepare('SELECT * FROM ' + table).all()));
    const batch = () => appendPreview(app, target, source, [{ source: 'more', name: 'extra' }, { source: 'base', name: 'base' }], 'replace');
    const staleTarget = await batch();
    disk(target, db => db.exec("UPDATE extra SET tag='外部编辑'"));
    const edited = readTarget();
    expect(await apply(app, staleTarget).result).toMatchObject({ outcome: 'rolled-back', fact: { completedStatements: 0 },
      message: expect.stringContaining('目标原记录或两端定义已变化') });
    expect(readTarget()).toEqual(edited);
    const staleSource = await batch();
    disk(source, db => db.exec("UPDATE base SET note='同长'"));
    expect(await apply(app, staleSource).result).toMatchObject({ outcome: 'rolled-back', fact: { completedStatements: 0 },
      message: expect.stringContaining('来源选中记录') });
    const outcome = await apply(app, await batch()).result;
    expect(outcome).toMatchObject({ outcome: 'rolled-back', fact: { action: 'replace', completedStatements: 3, rollbackAcknowledged: true },
      message: expect.stringContaining('关联记录变更') });
    expect(readTarget()).toEqual(edited);

    disk(target, db => db.exec(`DROP TABLE outside; CREATE TABLE outside(id INTEGER PRIMARY KEY, parent INTEGER REFERENCES base);
      INSERT INTO outside VALUES(5,1)`));
    expect(await apply(app, await batch()).result).toMatchObject({ outcome: 'rolled-back',
      fact: { completedStatements: 5, commitMayHaveBeenSent: true, rollbackAcknowledged: true },
      message: expect.stringContaining('违反外键约束') });
    expect(readTarget()).toEqual(edited);
    disk(source, db => db.exec('UPDATE base SET id=1'));
    expect(await apply(app, await batch()).result).toMatchObject({ outcome: 'committed', fact: { commitAcknowledged: true } });
    expect(readTarget()[2]).toEqual([{ id: 5, parent: 1 }]);
  });

  it('跨文件批量复制互相引用的普通表，保留原生值并重绑父表', async () => {
    const target = fixture(), source = fixture(); source.id = '批量只读来源'; source.sqlite.readOnly = true;
    disk(source, db => db.exec(`CREATE TABLE parent(id INTEGER PRIMARY KEY, child INTEGER REFERENCES child(id));
      CREATE TABLE child(id INTEGER PRIMARY KEY, parent INTEGER REFERENCES parent(id), value ANY, generated TEXT AS (typeof(value))) STRICT;
      CREATE INDEX child_parent ON child(parent);
      BEGIN; PRAGMA defer_foreign_keys=ON;
      INSERT INTO child VALUES(9223372036854775807,1,X'00FF');
      INSERT INTO parent VALUES(1,9223372036854775807); COMMIT;`));
    const { app } = runtime(target, transport, [source]);
    const batch = (mode: 'structure' | 'data', suffix: string) => app.request('sqlite.tableCreate.preview', {
      connectionId: target.id, database: 'main', taskId: '批量预览' + ++serial, assertCurrent: () => {},
      copy: { sourceConnectionId: source.id, mode, tables: [{ source: 'child', name: '子表' + suffix }, { source: 'parent', name: '父表' + suffix }] },
    }) as Promise<SqliteTableCreatePreviewOutput>;
    const original = readFileSync(source.sqlite.filePath!);
    const schema = await batch('structure', '空');
    expect(schema.sql).toHaveLength(3);
    expect(await apply(app, schema).result).toMatchObject({ outcome: 'committed', definitionVerified: true });
    expect(disk(target, db => db.prepare('SELECT count(*) AS n FROM 子表空').get()?.n)).toBe(0);
    const plan = await batch('data', '副本');
    expect(plan).toMatchObject({ tables: ['子表副本', '父表副本'], confirmation: 'main' });
    expect(plan.sql[1]).toContain('REFERENCES "父表副本"(id)');
    expect(plan.sql[3]).toContain('REFERENCES "子表副本"(id)');
    expect(exists(target, '子表副本')).toBe(0);
    expect(await apply(app, plan).result).toMatchObject({ outcome: 'committed', definitionVerified: true, message: expect.stringContaining('已复制 2 行') });
    disk(target, db => {
      expect(db.prepare('SELECT CAST(id AS TEXT) AS id,parent,hex(value) AS data,generated FROM 子表副本').all()).toEqual([
        { id: '9223372036854775807', parent: 1, data: '00FF', generated: 'blob' },
      ]);
      expect(db.prepare('SELECT CAST(child AS TEXT) AS child FROM 父表副本').get()?.child).toBe('9223372036854775807');
      expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    });
    expect(readFileSync(source.sqlite.filePath!)).toEqual(original);
  });

  it('可选复制跨文件触发器，历史行不执行正文，无法编译时全批回滚', async () => {
    const target = fixture(), source = fixture(); source.id = '触发器只读来源'; source.sqlite.readOnly = true;
    disk(source, db => db.exec(`
      CREATE TABLE Entry(id INTEGER PRIMARY KEY, amount INTEGER);
      CREATE TABLE register(id INTEGER PRIMARY KEY, value INTEGER);
      CREATE TABLE history(note TEXT);
      INSERT INTO Entry VALUES(7,12); INSERT INTO register VALUES(3,2);
      CREATE TRIGGER z_archive AFTER INSERT ON ENTRY WHEN NEW.amount > 0 BEGIN
        INSERT INTO history VALUES('先安装');
      END;
      CREATE TRIGGER a_archive AFTER INSERT ON entry BEGIN SELECT 1; END;
      CREATE TRIGGER update_archive AFTER UPDATE OF value ON register BEGIN
        INSERT INTO history VALUES(NEW.value);
      END;
    `));
    const original = readFileSync(source.sqlite.filePath!);
    const { app } = runtime(target, transport, [source]);
    const batch = (includeTriggers = true, mode: 'data' | 'structure' = 'data') => app.request('sqlite.tableCreate.preview', {
      connectionId: target.id, database: 'main', taskId: '触发器复制预览' + ++serial, assertCurrent: () => {},
      copy: { mode, sourceConnectionId: source.id, tables: [
        { source: 'Entry', name: 'entry_copy' }, { source: 'register', name: 'z_archive' },
      ], ...(includeTriggers ? { includeTriggers: true } : {}) },
    }) as Promise<SqliteTableCreatePreviewOutput>;
    const unselected = await batch(false);
    expect(unselected.sql.some(sql => sql.startsWith('CREATE TRIGGER'))).toBe(false);
    const missing = await batch();
    expect(missing.sql.slice(-3)).toEqual([
      expect.stringContaining('CREATE TRIGGER "z_archive" AFTER INSERT ON "entry_copy" WHEN'),
      expect.stringContaining('CREATE TRIGGER "a_archive" AFTER INSERT ON "entry_copy"'),
      expect.stringContaining('CREATE TRIGGER "update_archive" AFTER UPDATE OF value ON "z_archive"'),
    ]);
    expect(exists(target, 'entry_copy')).toBe(0);
    expect(await apply(app, missing).result).toMatchObject({ outcome: 'rolled-back',
      message: expect.stringContaining('复制的触发器无法编译'),
      fact: { completedStatements: missing.sql.length, rollbackAcknowledged: true } });
    expect(exists(target, 'z_archive')).toBe(0);
    expect(readFileSync(source.sqlite.filePath!)).toEqual(original);

    disk(target, db => db.exec('CREATE TABLE history(note TEXT); CREATE TRIGGER Z_ARCHIVE AFTER INSERT ON base BEGIN SELECT 1; END;'));
    await expect(batch()).rejects.toThrow('目标触发器名称已被占用：Z_ARCHIVE');
    disk(target, db => db.exec('DROP TRIGGER Z_ARCHIVE'));
    const stale = await batch();
    disk(source, db => db.exec("DROP TRIGGER a_archive; CREATE TRIGGER a_archive AFTER INSERT ON entry BEGIN INSERT INTO history VALUES('后安装'); END"));
    const updatedSource = readFileSync(source.sqlite.filePath!);
    expect(await apply(app, stale).result).toMatchObject({ outcome: 'rolled-back', fact: { completedStatements: 0 } });
    expect(await apply(app, await batch()).result).toMatchObject({ outcome: 'committed', definitionVerified: true,
      message: expect.stringContaining('已复制 2 行') });
    disk(target, db => {
      expect(db.prepare('SELECT * FROM entry_copy').all()).toEqual([{ id: 7, amount: 12 }]);
      expect(db.prepare('SELECT * FROM z_archive').all()).toEqual([{ id: 3, value: 2 }]);
      expect(db.prepare('SELECT * FROM history').all()).toEqual([]);
      db.exec('INSERT INTO entry_copy VALUES(8,23); UPDATE z_archive SET value=5 WHERE id=3;');
      expect(db.prepare('SELECT note FROM history ORDER BY rowid').all()).toEqual([{ note: '后安装' }, { note: '先安装' }, { note: '5' }]);
      db.exec('DROP TABLE entry_copy; DROP TABLE z_archive;');
    });
    expect(await apply(app, await batch(true, 'structure')).result).toMatchObject({ outcome: 'committed', definitionVerified: true });
    disk(target, db => {
      expect(db.prepare('SELECT * FROM entry_copy').all()).toEqual([]);
      expect(db.prepare("SELECT tbl_name FROM sqlite_schema WHERE type='trigger' AND name='z_archive'").get()?.tbl_name).toBe('entry_copy');
    });
    expect(readFileSync(source.sqlite.filePath!)).toEqual(updatedSource);
  });

  it('同文件单表仅复制结构及触发器，为副本分配稳定名称并保留源触发器', async () => {
    const profile = fixture();
    disk(profile, db => db.exec(`
      INSERT INTO base VALUES(1,'历史值');
      CREATE TRIGGER base_guard BEFORE INSERT ON BASE WHEN NEW.note='历史值' BEGIN SELECT RAISE(ABORT,'拒绝重复'); END;
    `));
    const { app } = runtime(profile);
    const preview = () => app.request('sqlite.tableCreate.preview', { connectionId: profile.id, database: 'main', taskId: '单表复制' + ++serial,
      copy: { source: 'base', name: 'empty_copy', mode: 'structure', includeTriggers: true }, assertCurrent: () => {} }) as Promise<SqliteTableCreatePreviewOutput>;
    const [first, second] = [await preview(), await preview()];
    expect(second.sql).toEqual(first.sql);
    expect(second.sql).toEqual([
      expect.stringContaining('CREATE TABLE main."empty_copy"'),
      expect.stringMatching(/^CREATE TRIGGER "trg_copy_[0-9a-f]{20}" BEFORE INSERT ON "empty_copy"/),
    ]);
    expect(await apply(app, second).result).toMatchObject({ outcome: 'committed', definitionVerified: true, message: expect.stringContaining('已复制 1 个触发器') });
    disk(profile, db => {
      expect(db.prepare('SELECT * FROM empty_copy').all()).toEqual([]);
      expect(db.prepare('SELECT * FROM base').all()).toEqual([{ id: 1, note: '历史值' }]);
      expect(db.prepare("SELECT name FROM sqlite_schema WHERE type='trigger' AND tbl_name='BASE' COLLATE BINARY").get()?.name).toBe('base_guard');
      expect(() => db.exec("INSERT INTO empty_copy (note) VALUES ('历史值')")).toThrow('拒绝重复');
    });
  });

  it('拒绝未选择的外键依赖，原始孤儿数据使目标整批回滚', async () => {
    const target = fixture(), source = fixture(); source.id = '批量外键来源';
    disk(source, db => db.exec(`CREATE TABLE parent(id INTEGER PRIMARY KEY);
      CREATE TABLE child(id INTEGER REFERENCES parent(id));
      CREATE INDEX parent_index ON parent(id);
      PRAGMA foreign_keys=OFF; INSERT INTO parent VALUES(1); INSERT INTO child VALUES(2);`));
    const { app } = runtime(target, transport, [source]);
    const batch = (second: string) => app.request('sqlite.tableCreate.preview', {
      connectionId: target.id, database: 'main', taskId: '依赖预览' + ++serial, assertCurrent: () => {},
      copy: { sourceConnectionId: source.id, mode: 'data', tables: [{ source: 'child', name: '子目标' }, { source: second, name: '父目标' }] },
    }) as Promise<SqliteTableCreatePreviewOutput>;
    await expect(batch('base')).rejects.toThrow('请将外键引用的来源表加入本批');
    const before = disk(target, db => db.prepare('SELECT type,name,tbl_name FROM sqlite_schema').all());
    const plan = await batch('parent');
    expect(await apply(app, plan).result).toMatchObject({ outcome: 'rolled-back', fact: {
      completedStatements: plan.sql.length, commitMayHaveBeenSent: false, rollbackAcknowledged: true,
    } });
    expect(disk(target, db => db.prepare('SELECT type,name,tbl_name FROM sqlite_schema').all())).toEqual(before);
  });

  it('从只读源跨文件创建同名副本，保留精确类型并确认来源文件无写入', async () => {
    const target = fixture(), source = fixture(); source.id = '已保存只读来源'; source.sqlite.readOnly = true;
    const original = source.sqlite.filePath!, special = join(dirname(original), '带#和%来源.sqlite');
    renameSync(original, special); source.sqlite.filePath = special;
    disk(source, db => db.exec(`CREATE TABLE shared(id INTEGER PRIMARY KEY, parent INTEGER REFERENCES shared(id), value ANY,
      generated TEXT AS (typeof(value)) STORED) STRICT;
      CREATE INDEX original_index ON shared(id) WHERE parent IS NULL;
      INSERT INTO shared VALUES(9007199254740993,NULL,-0.0),(9223372036854775807,9007199254740993,X'00FF');`));
    const { app } = runtime(target, transport, [source]);
    const structure = await copyPreview(app, target, 'shared', 'empty_copy', 'structure', source.id);
    expect(exists(target, 'empty_copy')).toBe(0);
    expect(await apply(app, structure).result).toMatchObject({ outcome: 'committed' });
    expect(disk(target, db => db.prepare('SELECT count(*) AS n FROM empty_copy').get()?.n)).toBe(0);
    const plan = await copyPreview(app, target, 'shared', 'shared', 'data', source.id);
    expect(plan.sql.at(-1)).toContain('FROM dbark_copy_source."shared"');
    expect(plan.sql.join('\n')).not.toContain(special);
    expect(exists(target, 'shared')).toBe(0);
    disk(source, db => db.exec("INSERT INTO shared VALUES(-9223372036854775808,NULL,'0007')"));
    const sourceBytes = readFileSync(special);
    expect(await apply(app, plan).result).toMatchObject({ outcome: 'rolled-back', fact: { completedStatements: 0 } });
    expect(exists(target, 'shared')).toBe(0);
    const current = await copyPreview(app, target, 'shared', 'shared', 'data', source.id);
    expect(await apply(app, current).result).toMatchObject({ outcome: 'committed', definitionVerified: true, message: expect.stringContaining('已复制 3 行') });
    expect(readFileSync(special)).toEqual(sourceBytes);
    const read = (profile: SqliteConnectionProfile) => disk(profile, db => db.prepare('SELECT CAST(id AS TEXT) AS id, value, generated FROM shared ORDER BY shared.id').all());
    expect(read(target)).toEqual(read(source));
    expect(Object.is(read(target)[1].value, -0)).toBe(true);
    expect(disk(source, db => db.prepare('SELECT name FROM sqlite_schema WHERE type=\'index\'').all())).toEqual([{ name: 'original_index' }]);
    expect(processes.every(process => process.kills === 0)).toBe(true);
  });

  it('拒绝跨文件外键误绑、同物理文件别名和预览后更换原文件', async () => {
    const target = fixture(), source = fixture(); source.id = '迁移来源';
    const alias = { ...target, id: '目标别名' };
    disk(source, db => db.exec('CREATE TABLE external_ref(id INTEGER REFERENCES base(id))'));
    const { app } = runtime(target, transport, [source, alias]);
    await expect(copyPreview(app, target, 'external_ref', '误绑', 'structure', source.id)).rejects.toThrow('外部表');
    await expect(copyPreview(app, target, 'base', '别名副本', 'structure', alias.id)).rejects.toThrow('同一 SQLite 文件');
    const stale = await copyPreview(app, target, 'base', '陈旧目录', 'data', source.id);
    disk(source, db => db.exec('CREATE INDEX changed_source ON base(note)'));
    expect(await apply(app, stale).result).toMatchObject({ outcome: 'rolled-back', fact: { completedStatements: 0 } });
    const replaced = await copyPreview(app, target, 'base', '换文件', 'data', source.id);
    renameSync(source.sqlite.filePath!, join(dirname(source.sqlite.filePath!), 'original.sqlite'));
    disk(source, db => db.exec('CREATE TABLE base(id INTEGER PRIMARY KEY,note TEXT)'));
    expect(await apply(app, replaced).result).toMatchObject({ outcome: 'not-sent', fact: { completedStatements: 0 } });
    expect(exists(target, '换文件')).toBe(0);
  });

  it('关闭复制来源会等待原跨文件事务回滚并撤销旧预览', async () => {
    const target = fixture(), source = fixture(), reached = deferred<void>(); source.id = '关闭中的来源';
    disk(source, db => db.exec("INSERT INTO base VALUES(6,'保留')"));
    const { app } = runtime(target, () => transport((message, forward) => {
      if (message.kind === 'statement' && message.sql.startsWith('INSERT OR ABORT INTO')) reached.resolve();
      else forward();
    }), [source]);
    const stale = await copyPreview(app, target, 'base', '旧预览', 'structure', source.id);
    const plan = await copyPreview(app, target, 'base', '停止副本', 'data', source.id);
    const operation = apply(app, plan);
    await reached.promise;
    await app.request('connections.close', { id: source.id });
    expect(await operation.result).toMatchObject({ outcome: 'rolled-back', fact: { completedStatements: 1, rollbackAcknowledged: true } });
    await expect(apply(app, stale).result).rejects.toThrow('失效');
    expect(exists(target, '停止副本')).toBe(0);
    expect(disk(source, db => db.prepare('SELECT id,note FROM base').get())).toEqual({ id: 6, note: '保留' });
  });

  it('同文件复制先复核整表原值，重新绑定自引用且独立分配 AUTOINCREMENT', async () => {
    const profile = fixture(), { app } = runtime(profile);
    disk(profile, db => db.exec(`CREATE TABLE [原.表](id INTEGER PRIMARY KEY AUTOINCREMENT, parent INTEGER REFERENCES [原.表](id),
      value ANY, raw BLOB, memo TEXT DEFAULT 'REFERENCES 原.表', derived TEXT AS (memo || '副本') STORED) STRICT;
      CREATE UNIQUE INDEX [表达式索引] ON [原.表](lower(memo)) WHERE parent IS NOT NULL;
      CREATE TABLE log(value); CREATE TRIGGER 原触发 AFTER INSERT ON [原.表] BEGIN INSERT INTO log VALUES(new.id); END;
      INSERT INTO [原.表](id, value, raw) VALUES(9007199254740993,'0007',X'00FF');
      INSERT INTO [原.表](id, value, raw) VALUES(9007199254741000,NULL,X'');
      DELETE FROM [原.表] WHERE id=9007199254741000;`));
    const structure = await copyPreview(app, profile, '原.表', '仅结构', 'structure');
    expect(structure.sql).toHaveLength(2);
    expect(await apply(app, structure).result).toMatchObject({ outcome: 'committed', definitionVerified: true });
    expect(disk(profile, db => db.prepare('SELECT count(*) AS n FROM 仅结构').get()?.n)).toBe(0);
    const plan = await copyPreview(app, profile, '原.表', '副"表');
    expect(exists(profile, '副"表')).toBe(0);
    expect(plan.sql[0]).toContain('REFERENCES "副""表"(id)');
    expect(plan.sql[0]).toContain("DEFAULT 'REFERENCES 原.表'");
    expect(plan.sql[1]).toContain('ON "副""表" (lower(memo)) WHERE parent IS NOT NULL');
    disk(profile, db => db.exec("UPDATE [原.表] SET raw=X'01FF' WHERE id=9007199254740993"));
    expect(await apply(app, plan).result).toMatchObject({ outcome: 'rolled-back',
      message: expect.stringContaining('来源记录已变化'), fact: { completedStatements: 0, rollbackAcknowledged: true } });
    expect(exists(profile, '副"表')).toBe(0);
    const beforeInsert = await copyPreview(app, profile, '原.表', '副"表');
    disk(profile, db => db.exec("INSERT INTO [原.表](id,parent,value,raw,memo) VALUES(9007199254740994,9007199254740993,-0.0,X'','新增')"));
    expect(await apply(app, beforeInsert).result).toMatchObject({ outcome: 'rolled-back', fact: { completedStatements: 0 } });
    const current = await copyPreview(app, profile, '原.表', '副"表');
    expect(current.warnings).toContain('原.表 → 副"表 · 全部 2 行');
    expect(await apply(app, current).result).toMatchObject({ outcome: 'committed', definitionVerified: true, message: expect.stringContaining('已复制 2 行') });
    disk(profile, db => {
      const read = (table: string) => db.prepare(`SELECT CAST(id AS TEXT) AS id, typeof(value) AS storage, value, hex(raw) AS raw, derived FROM ${table} ORDER BY id`).all();
      expect(read('"副""表"')).toEqual(read('[原.表]'));
      expect(Object.is(read('"副""表"')[1].value, -0)).toBe(true);
      expect(db.prepare(`SELECT "table" FROM pragma_foreign_key_list('副"表')`).get()?.table).toBe('副"表');
      expect(db.prepare(`SELECT count(*) AS n FROM sqlite_schema WHERE tbl_name='副"表' AND type='trigger'`).get()?.n).toBe(0);
      expect(db.prepare('INSERT INTO "副""表" DEFAULT VALUES RETURNING CAST(id AS TEXT) AS id').get()?.id).toBe('9007199254740995');
      expect(db.prepare("SELECT CAST(seq AS TEXT) AS seq FROM sqlite_sequence WHERE name='原.表'").get()?.seq).toBe('9007199254741000');
    });
  });

  it('保留可访问的隐式 rowid 和 WITHOUT ROWID，失败整批回滚且同名目标无覆盖', async () => {
    const profile = fixture(), { app } = runtime(profile);
    disk(profile, db => db.exec(`CREATE TABLE implicit(rowid TEXT, note TEXT CHECK(note <> '禁止'));
      INSERT INTO implicit(_rowid_,rowid,note) VALUES(-7,'声明字段','原行');
      CREATE TABLE keyed(a INTEGER, b TEXT, PRIMARY KEY(a,b)) STRICT, WITHOUT ROWID;
      INSERT INTO keyed VALUES(9223372036854775807,'复合键');`));
    expect(await apply(app, await copyPreview(app, profile, 'implicit', '隐式副本')).result).toMatchObject({ outcome: 'committed' });
    expect(await apply(app, await copyPreview(app, profile, 'keyed', '复合副本')).result).toMatchObject({ outcome: 'committed' });
    disk(profile, db => {
      expect(db.prepare('SELECT _rowid_ AS id,rowid,note FROM 隐式副本').all()).toEqual([{ id: -7, rowid: '声明字段', note: '原行' }]);
      expect(db.prepare("SELECT wr,strict FROM pragma_table_list WHERE name='复合副本'").get()).toEqual({ wr: 1, strict: 1 });
      expect(db.prepare('SELECT CAST(a AS TEXT) AS a,b FROM 复合副本').all()).toEqual([{ a: '9223372036854775807', b: '复合键' }]);
      db.exec("PRAGMA ignore_check_constraints=ON; INSERT INTO implicit VALUES('坏原行','禁止')");
    });
    const invalid = await copyPreview(app, profile, 'implicit', '失败副本');
    expect(await apply(app, invalid).result).toMatchObject({ outcome: 'rolled-back', fact: { completedStatements: 1, commitAcknowledged: false } });
    expect(exists(profile, '失败副本')).toBe(0);
    const conflict = await copyPreview(app, profile, 'keyed', '竞争副本');
    disk(profile, db => db.exec("CREATE TABLE 竞争副本(marker TEXT); INSERT INTO 竞争副本 VALUES('保留')"));
    expect(await apply(app, conflict).result).toMatchObject({ outcome: 'rolled-back', fact: { completedStatements: 0 } });
    expect(disk(profile, db => db.prepare('SELECT marker FROM 竞争副本').get()?.marker)).toBe('保留');
  });

  it('表已创建但复制尚未执行时停止，回滚副本和索引并保留来源', async () => {
    const profile = fixture(), reached = deferred<void>();
    disk(profile, db => db.exec("CREATE INDEX 原索引 ON base(note); INSERT INTO base VALUES(3,'保留来源')"));
    const { app, events } = runtime(profile, () => transport((message, forward) => {
      if (message.kind === 'statement' && message.sql.startsWith('INSERT OR ABORT INTO')) reached.resolve();
      else forward();
    }));
    const plan = await copyPreview(app, profile, 'base', '取消副本');
    const operation = apply(app, plan);
    await reached.promise;
    await app.request('query.cancel', { taskId: operation.input.taskId });
    expect(await operation.result).toMatchObject({ outcome: 'rolled-back', fact: { completedStatements: 2, rollbackAcknowledged: true } });
    expect(events.at(-1)?.status).toBe('cancelled');
    expect(exists(profile, '取消副本')).toBe(0);
    expect(disk(profile, db => db.prepare("SELECT name FROM sqlite_schema WHERE type='index'").all())).toEqual([{ name: '原索引' }]);
    expect(disk(profile, db => db.prepare('SELECT id,note FROM base').all())).toEqual([{ id: 3, note: '保留来源' }]);
  });

  it('只读预览零DDL、准确exit后发布，独立RW建表/index/storedSql/EXPLAIN检查后提交且默认精度可用', async () => {
    const profile = fixture(), { app, events } = runtime(profile), value = design(), plan = await preview(app, profile, value); expect(exists(profile, value.name)).toBe(0); expect(await processes[0].exited).toEqual({ code: 0, signal: null }); expect(processes[0].sent.find(message => message.kind === 'open')).toMatchObject({ options: { readOnly: true } }); expect(processes[0].sent.some(message => message.kind === 'execute' && /CREATE|INSERT/.test(message.sql))).toBe(false);
    const operation = apply(app, plan), outcome = await operation.result; expect(outcome).toMatchObject({ outcome: 'committed', definitionVerified: true, fact: { requestedStatements: 2, completedStatements: 2, commitAcknowledged: true, commitMayHaveBeenSent: true, rollbackAcknowledged: false } }); expect(await processes[1].exited).toEqual({ code: 0, signal: null }); expect(processes[1].kills).toBe(0); expect(processes[1].sent.find(message => message.kind === 'open')).toMatchObject({ options: { readOnly: false } });
    const statements = processes[1].sent.filter(message => message.kind === 'execute').map(message => message.sql); expect(statements).toContain('EXPLAIN INSERT INTO "main"."新""表中文" DEFAULT VALUES'); expect(statements.filter(sql => sql.startsWith('CREATE'))).toEqual(plan.sql); expect(statements.filter(sql => sql === 'COMMIT')).toHaveLength(1);
    disk(profile, db => { expect(db.prepare('SELECT count(*) AS n FROM "新""表中文"').get()!.n).toBe(0); db.exec('INSERT INTO "新""表中文" DEFAULT VALUES'); expect(db.prepare('SELECT id,note,hex(payload) AS payload FROM "新""表中文"').get()).toEqual({ id: 1, note: "默认'中文\0🚢", payload: '00FF' }); });
    expect(operation.facts.findIndex(fact => fact.phase === 'commit-pending')).toBeLessThan(operation.facts.findIndex(fact => fact.phase === 'committed')); const own = events.filter(event => event.taskId === operation.input.taskId); expect(own.at(-1)?.status).toBe('completed'); expect(own.every(event => !event.executionSql && !event.rows && !event.message.includes('默认') && !event.message.includes(profile.sqlite.filePath!))).toBe(true); await expect(app.request('sqlite.tableCreate.apply', { ...operation.input, taskId: '不重放' })).rejects.toThrow('失效');
  });

  it('ASCII NOCASE共享table/view/index占用拒绝，trigger独立命名空间仍能创建同名表', async () => {
    const profile = fixture(); disk(profile, db => db.exec('CREATE VIEW occupied_view AS SELECT * FROM base; CREATE INDEX occupied_index ON base(note); CREATE TRIGGER same_trigger AFTER INSERT ON base BEGIN SELECT 1; END'));
    const { app } = runtime(profile); for (const name of ['BASE', 'Occupied_View', 'oCCupied_Index']) await expect(preview(app, profile, design(name))).rejects.toThrow('占用'); const value = design('same_trigger'); expect((await apply(app, await preview(app, profile, value)).result).outcome).toBe('committed'); expect(exists(profile, 'same_trigger')).toBe(2);
  });

  it('目录版本变化及准确文件替换分别整批回滚/零发送，原preview均一次消费', async () => {
    const profile = fixture(), { app } = runtime(profile), first = await preview(app, profile); disk(profile, db => db.exec('CREATE INDEX changed_version ON base(note)')); expect(await apply(app, first).result).toMatchObject({ outcome: 'rolled-back', fact: { completedStatements: 0, rollbackAcknowledged: true } }); expect(exists(profile, first.target.table)).toBe(0);
    const second = await preview(app, profile), path = profile.sqlite.filePath!, backup = join(dirname(path), 'preserved.sqlite'); renameSync(path, backup); const fresh = new DatabaseSync(path); try { fresh.exec('CREATE TABLE base(id INTEGER PRIMARY KEY,note TEXT)'); } finally { fresh.close(); } expect(await apply(app, second).result).toMatchObject({ outcome: 'not-sent', fact: { completedStatements: 0, commitAcknowledged: false } }); expect(exists(profile, second.target.table)).toBe(0);
  });

  it.each(['missing', 'not-unique', 'wrong-collation'] as const)('真实父外键%s在CREATE/index后EXPLAIN编译被拒，整批DDL回滚且无原INSERT', async mode => {
    const profile = fixture(); if (mode !== 'missing') disk(profile, db => db.exec(mode === 'wrong-collation' ? 'CREATE TABLE parent(k TEXT COLLATE NOCASE); CREATE UNIQUE INDEX parent_unique ON parent(k COLLATE BINARY)' : 'CREATE TABLE parent(k TEXT)'));
    const { app } = runtime(profile), value = design('child'); value.foreignKeys = [{ name: 'fk', columns: ['note'], referencedTable: 'parent', referencedColumns: ['k'], onDelete: 'NO ACTION', onUpdate: 'NO ACTION', deferred: false }]; const plan = await preview(app, profile, value), result = await apply(app, plan).result;
    expect(result).toMatchObject({ outcome: 'rolled-back', definitionVerified: false, fact: { requestedStatements: 2, completedStatements: 2, rollbackAcknowledged: true, commitMayHaveBeenSent: false } }); expect(exists(profile, 'child')).toBe(0); expect(exists(profile, value.indexes[0].name)).toBe(0); expect(processes.at(-1)!.sent.some(message => message.kind === 'execute' && message.sql.startsWith('INSERT '))).toBe(false);
  });

  it('独立create忙0失败不借原用户事务，其原行/临时表仍在；明确rollback后自引用unique可提交', async () => {
    const profile = fixture(); profile.sqlite.busyTimeoutMs = 0; const { app } = runtime(profile), { sessionId } = await app.request('sessions.open', { connectionId: profile.id, database: 'main' }); await app.request('query.execute', { sessionId, taskId: '用户原事务', sql: "CREATE TEMP TABLE marker(n); INSERT INTO marker VALUES(7); BEGIN; INSERT INTO base VALUES(1,'原事务')", maxRows: 100 });
    const value = design('self_reference'); value.indexes[0].unique = true; value.foreignKeys = [{ name: 'self_fk', columns: ['note'], referencedTable: value.name, referencedColumns: ['note'], onDelete: 'NO ACTION', onUpdate: 'NO ACTION', deferred: true }]; const plan = await preview(app, profile, value); expect(await apply(app, plan).result).toMatchObject({ outcome: 'not-sent', fact: { completedStatements: 0, commitMayHaveBeenSent: false } });
    expect(await app.request('query.sessionState', { sessionId })).toMatchObject({ transactionOpen: true, transactionKnown: true }); expect((await app.request('query.execute', { sessionId, taskId: '原未提交行仍在', sql: 'SELECT id,note FROM base', maxRows: 100 })).results[0].rows).toEqual([{ c0: '1', c1: '原事务' }]); expect((await app.request('query.execute', { sessionId, taskId: '原临时表仍在', sql: 'SELECT n FROM marker', maxRows: 100 })).results[0].rows).toEqual([{ c0: '7' }]); expect(disk(profile, db => db.prepare('SELECT count(*) AS n FROM base').get()!.n)).toBe(0);
    await app.request('query.transaction', { sessionId, action: 'rollback' }); expect(disk(profile, db => db.prepare('SELECT count(*) AS n FROM base').get()!.n)).toBe(0); expect((await apply(app, await preview(app, profile, value)).result).outcome).toBe('committed');
  });

  it('STRICT WITHOUT ROWID复合主键可提交空表，EXPLAIN默认INSERT不执行NOT NULL失败的原DML', async () => {
    const profile = fixture(), { app } = runtime(profile), value = design('composite'); value.autoIncrement = false; value.withoutRowid = true; value.primaryKey = ['id', 'note']; value.columns[1].nullable = false; value.columns[1].default = { kind: 'none' };
    expect(await apply(app, await preview(app, profile, value)).result).toMatchObject({ outcome: 'committed', definitionVerified: true, fact: { completedStatements: 2 } });
    disk(profile, db => { expect(db.prepare("SELECT wr,strict FROM pragma_table_list WHERE name='composite'").get()).toEqual({ wr: 1, strict: 1 }); expect(db.prepare('SELECT count(*) AS n FROM composite').get()!.n).toBe(0); expect(() => db.exec('INSERT INTO composite DEFAULT VALUES')).toThrow(); db.exec("INSERT INTO composite(id,note) VALUES(1,'明确值')"); expect(db.prepare('SELECT id,note FROM composite').all()).toEqual([{ id: 1, note: '明确值' }]); });
  });

  it('readonly可预览但apply零RW拒，确认错误/释放/过期都消费或撤销准确能力且task墓碑防跨query复用', async () => {
    const profile = fixture(), { app } = runtime(profile), first = await preview(app, profile), wrong = apply(app, { ...first, confirmation: '错误确认' }); await expect(wrong.result).rejects.toThrow('失效'); expect(app.ownsTask(wrong.input.taskId)).toBe(true); await expect(app.request('sqlite.tableCreate.apply', { ...wrong.input, confirmation: first.confirmation, taskId: '旧预览重试' })).rejects.toThrow('失效');
    const a = await preview(app, profile), b = await preview(app, profile); await app.request('sqlite.tableCreate.release', { previewId: a.previewId }); await expect(apply(app, a).result).rejects.toThrow('失效'); expect((await apply(app, b).result).outcome).toBe('committed');
    const expired = await preview(app, profile, design('expired')); vi.useFakeTimers({ toFake: ['Date'] }); try { vi.setSystemTime(Date.now() + 5 * 60 * 1000 + 1); await expect(apply(app, expired).result).rejects.toThrow('失效'); } finally { vi.useRealTimers(); }
    await app.request('connections.close', { id: profile.id }); profile.sqlite.readOnly = true; const ro = await preview(app, profile, design('readonly')), count = processes.length; expect(ro.warnings.length).toBeGreaterThan(0); expect((await apply(app, ro).result).outcome).toBe('not-sent'); expect(processes).toHaveLength(count); expect(exists(profile, 'readonly')).toBe(0);
  });

  it('同步not-sent/commit-pending持久失败阻写或整批回滚，COMMIT后回调失败仍保ACK', async () => {
    const profile = fixture(), { app } = runtime(profile), first = await preview(app, profile); expect((await apply(app, first, fact => { if (fact.phase === 'not-sent') throw Error('同步落盘失败'); }).result).outcome).toBe('not-sent'); expect(processes.at(-1)!.sent.some(message => message.kind === 'execute')).toBe(false);
    const second = await preview(app, profile), operation = apply(app, second, fact => { if (fact.phase === 'commit-pending') throw Error('commit前同步落盘失败'); }); expect(await operation.result).toMatchObject({ outcome: 'rolled-back', fact: { completedStatements: 2, commitMayHaveBeenSent: false, rollbackAcknowledged: true } }); expect(processes.at(-1)!.sent.some(message => message.kind === 'execute' && message.sql === 'COMMIT')).toBe(false); expect(exists(profile, second.target.table)).toBe(0);
    const third = await preview(app, profile); expect(await apply(app, third, fact => { if (fact.phase === 'committed') throw Error('ACK后保存失败'); }).result).toMatchObject({ outcome: 'committed', definitionVerified: true, cleanupWarning: true, fact: { commitAcknowledged: true } });
  });

  it('COMMIT前准确取消在原DDL step前收束为整批ROLLBACK，零表/index残留', async () => {
    const profile = fixture(), reached = deferred<void>(); let hold = false;
    const { app, events } = runtime(profile, () => transport((message, forward) => { if (hold && message.kind === 'statement' && message.sql.startsWith('CREATE TABLE')) { hold = false; reached.resolve(); } else forward(); })); const plan = await preview(app, profile); hold = true; const operation = apply(app, plan); await reached.promise; await app.request('query.cancel', { taskId: operation.input.taskId }); expect(await operation.result).toMatchObject({ outcome: 'rolled-back', fact: { completedStatements: 0, rollbackAcknowledged: true } }); expect(events.at(-1)?.status).toBe('cancelled'); expect(exists(profile, plan.target.table)).toBe(0); expect(processes.at(-1)!.kills).toBe(0);
  });

  it('COMMIT边界cancel/close/forceClose只等原ACK，不杀原准确进程', async () => {
    const profile = fixture(), reached = deferred<void>(); let hold = false, release!: () => void;
    const { app } = runtime(profile, () => transport((message, forward) => { if (hold && message.kind === 'statement' && message.sql === 'COMMIT') { release = forward; reached.resolve(); } else forward(); })); const plan = await preview(app, profile); hold = true; const operation = apply(app, plan); await reached.promise; const record = processes.at(-1)!, count = record.sent.length; let cancelled = false; const cancel = app.request('query.cancel', { taskId: operation.input.taskId }).then(() => { cancelled = true; }), close = app.request('connections.close', { id: profile.id }), force = app.forceClose(); await delay(20); expect(cancelled).toBe(false); expect(record.kills).toBe(0); expect(record.sent).toHaveLength(count); release(); expect((await operation.result).outcome).toBe('committed'); await Promise.all([cancel, close, force]); expect(record.kills).toBe(0); expect(exists(profile, plan.target.table)).toBe(1);
  });

  it.each([true, false])('真实COMMIT后丢completed，statementEnd=%s准确区分committed/unknown并禁止重放', async acknowledged => {
    const profile = fixture(); let armed = false; const { app } = runtime(profile, () => transport((message, forward, record) => { const sql = record.sent.filter(value => value.kind === 'execute').at(-1); if (armed && sql?.kind === 'execute' && sql.sql === 'COMMIT') { if (message.kind === 'statementEnd') { if (acknowledged) forward(); record.child.kill(); return; } if (message.kind === 'completed') return; } forward(); }));
    const plan = await preview(app, profile); armed = true; const operation = apply(app, plan); expect(await operation.result).toMatchObject({ outcome: acknowledged ? 'committed' : 'unknown', definitionVerified: acknowledged, fact: { completedStatements: 2, commitMayHaveBeenSent: true, commitAcknowledged: acknowledged, rollbackAcknowledged: false } }); expect(exists(profile, plan.target.table)).toBe(1); await expect(app.request('sqlite.tableCreate.apply', { ...operation.input, taskId: '未知不重放' })).rejects.toThrow('失效');
  });

  it('已提交但close未知仍返回ACK+warning并阻新建，显式close准确释放；broker release在shutdown可路由', async () => {
    const profile = fixture(), reached = deferred<void>(); let holdClose = false; const { app } = runtime(profile, () => transport(undefined, message => { if (holdClose && message.kind === 'close') { vi.useFakeTimers(); reached.resolve(); return true; } return false; })); const plan = await preview(app, profile); holdClose = true; const operation = apply(app, plan); await reached.promise; try { await vi.advanceTimersByTimeAsync(5001); expect(await operation.result).toMatchObject({ outcome: 'committed', cleanupWarning: true, fact: { commitAcknowledged: true } }); } finally { vi.useRealTimers(); }
    const count = processes.length; await expect(app.request('sessions.open', { connectionId: profile.id, database: 'main' })).rejects.toThrow('资源尚未确认'); expect(processes).toHaveLength(count); await app.request('connections.close', { id: profile.id }); expect(app.ownsConnection(profile.id)).toBe(false); expect(exists(profile, plan.target.table)).toBe(1);
    const broker = new EngineBroker(() => {}, () => {}, () => undefined); Object.defineProperty(broker, 'sqlite', { value: app }); const close = broker.close(); await expect(broker.request('sqlite.tableCreate.release', { previewId: plan.previewId })).resolves.toBeUndefined(); await close;
  });
});
