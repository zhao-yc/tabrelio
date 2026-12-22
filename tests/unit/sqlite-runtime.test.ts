import { buildSqliteSyncClaim, selectSqliteBatchSyncClaim, type SqliteSyncEvidence } from '../../src/main/sqliteDataSync';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { fork, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { buildSqliteWorker as build } from '../helpers/buildSqliteWorker';
import type { SqliteProcessExit, SqliteProcessTransport, SqliteWorkerRequest, SqliteWorkerResponse } from '../../src/engine/sqlite/protocol';
import type { QueryOutcome, SqliteConnectionProfile, TaskEvent } from '../../src/shared/contracts';

// 单测必须注入真实Node子进程；意外走默认Electron工厂立即失败，不能以mock成功代替数据库。
vi.mock('electron', () => ({ utilityProcess: { fork: () => { throw Error('SQLite运行时测试必须使用真实隔离Node进程'); } } }));
import { SqliteRuntime } from '../../src/main/sqliteRuntime';
import { requireBatchSyncSelection } from '../../src/shared/dataCompareBatchSync';
import { reverseDataCompareMapping } from '../../src/shared/dataCompareMapping';

interface ProcessRecord { child: ChildProcess; kills: number; sent: SqliteWorkerRequest[]; exited: Promise<SqliteProcessExit>; }
const directories: string[] = [], processes: ProcessRecord[] = [], runtimes = new Set<SqliteRuntime>();
let bundleDirectory: string, worker: string, retained = false;

/** 只同步真实进程/结果消息的观察时刻，不伪造SQLite执行事实。 */
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(yes => { resolve = yes; }); return { promise, resolve }; }
beforeAll(async () => {
  bundleDirectory = mkdtempSync(join(tmpdir(), 'dbark-sqlite-runtime-build-')); worker = join(bundleDirectory, 'worker.cjs');
  await build({ entryPoints: ['src/engine/sqlite/worker.ts'], outfile: worker, bundle: true, packages: 'external', platform: 'node', format: 'cjs', target: 'node22' });
});
/** 只删除本测试独占且已确认退出的临时目录，失败保留原库与worker。 */
function removeDirectory(directory: string): void {
  expect(dirname(resolve(directory))).toBe(resolve(tmpdir())); expect(basename(directory).startsWith('dbark-sqlite-runtime-')).toBe(true);
  rmSync(directory, { recursive: true, force: true });
}
afterEach(async context => {
  const failed = context.task.result?.state === 'fail'; retained ||= failed;
  for (const runtime of runtimes) await runtime.forceClose(); runtimes.clear();
  for (const process of processes.splice(0)) { if (process.child.exitCode === null && process.child.signalCode === null) process.child.kill(); await process.exited; }
  for (const directory of directories.splice(0)) if (!failed) removeDirectory(directory);
});
afterAll(() => { if (!retained) removeDirectory(bundleDirectory); });

/** 用独立磁盘库验证真实Schema、事务隔离及写入结果，不读用户配置。 */
function fixture(id = '磁盘连接'): SqliteConnectionProfile {
  const directory = mkdtempSync(join(tmpdir(), 'dbark-sqlite-runtime-')); directories.push(directory);
  const path = join(directory, 'sample.sqlite'), db = new DatabaseSync(path);
  try { db.exec("PRAGMA journal_mode=WAL; CREATE TABLE subject(id INTEGER PRIMARY KEY,note TEXT); CREATE VIEW subject_view AS SELECT id,note FROM subject; CREATE TRIGGER subject_trigger AFTER INSERT ON subject BEGIN SELECT 1; END"); } finally { db.close(); }
  return { id, name: '真实磁盘库', group: '', color: '#789abc', dialect: 'sqlite', sqlite: { filePath: path, fileName: 'sample.sqlite', readOnly: false, busyTimeoutMs: 100 } };
}
/** 每次工厂调用都启动一个准确子进程，记录请求和kill次数验证取消边界。 */
function transport(observe?: (message: SqliteWorkerResponse, forward: () => void) => void): SqliteProcessTransport {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key, value]) => value !== undefined && !/^DBARK_/i.test(key) && !['NODE_OPTIONS', 'NODE_PATH', 'ELECTRON_RUN_AS_NODE'].includes(key)));
  const child = fork(worker, [], { env, execArgv: [], serialization: 'advanced', stdio: ['ignore', 'pipe', 'pipe', 'ipc'], windowsHide: true });
  child.stdout!.resume(); child.stderr!.resume();
  const record: ProcessRecord = { child, kills: 0, sent: [], exited: new Promise<SqliteProcessExit>(yes => child.once('exit', (code, signal) => yes({ code, signal }))) }; processes.push(record);
  return {
    send: message => { record.sent.push(message); child.send(message, error => { if (error) child.kill(); }); },
    onMessage(listener) { const receive = (message: SqliteWorkerResponse) => observe ? observe(message, () => listener(message)) : listener(message); child.on('message', receive); return () => child.off('message', receive); },
    terminate: () => { record.kills++; return child.kill(); }, exited: record.exited,
  };
}
/** 除Main已授权路径及真实transport工厂外，不给运行时其它数据库能力。 */
function runtime(profiles: SqliteConnectionProfile[], options: { create?: () => SqliteProcessTransport; emit?: (event: TaskEvent) => void } = {}) {
  const events: TaskEvent[] = [];
  const runtime = new SqliteRuntime({ resolveProfile: id => profiles.find(profile => profile.id === id), createTransport: options.create ?? transport, emit: event => { events.push(structuredClone(event)); options.emit?.(event); } });
  runtimes.add(runtime); return { runtime, events };
}
/** 从原合同发起完整脚本；任务编号由各例明确指定以检查历史取消路由。 */
function execute(runtime: SqliteRuntime, sessionId: string, taskId: string, sql: string): Promise<QueryOutcome> {
  return runtime.request('query.execute', { sessionId, taskId, sql, maxRows: 1000 });
}
/** 使用另一个独立原生连接检查已提交磁盘值。 */
function diskValue(profile: SqliteConnectionProfile, sql: string): unknown {
  const db = new DatabaseSync(profile.sqlite.filePath!); try { return Object.values(db.prepare(sql).get()!)[0]; } finally { db.close(); }
}

describe('SQLite原工作区运行时与真实磁盘utility路由', () => {
  it('连接探测真实打开关闭，元数据只读独立utility且DDL按名称/种类参数化', async () => {
    const profile = fixture(), { runtime: app } = runtime([profile]);
    const status = await app.request('connections.test', profile);
    expect(status).toMatchObject({ dialect: 'sqlite' }); expect(status.version).toMatch(/^\d+\.\d+/);
    expect(await processes[0].exited).toEqual({ code: 0, signal: null }); expect(processes[0].kills).toBe(0);
    expect(await app.request('connections.open', { id: profile.id })).toEqual(status);
    expect(await app.request('metadata.databases', { connectionId: profile.id })).toEqual(['main']);
    expect(await app.request('metadata.objects', { connectionId: profile.id, database: 'main' })).toEqual([
      { name: 'subject', kind: 'table' }, { name: 'subject_trigger', kind: 'trigger' }, { name: 'subject_view', kind: 'view' },
    ]);
    const ddl = await app.request('metadata.ddl', { connectionId: profile.id, database: 'main', name: 'subject', kind: 'table' }); expect(ddl).toContain('CREATE TABLE subject');
    await expect(app.request('metadata.ddl', { connectionId: profile.id, database: 'main', name: "subject' OR 1=1 --", kind: 'table' })).rejects.toThrow('对象不存在');
    await expect(app.request('metadata.ddl', { connectionId: profile.id, database: 'main', name: 'subject', kind: 'view' })).rejects.toThrow('对象不存在');
    const metadataProcesses = processes.slice(2);
    for (const process of metadataProcesses) {
      expect(process.sent.find(message => message.kind === 'open')).toMatchObject({ options: { readOnly: true } });
      expect(await process.exited).toEqual({ code: 0, signal: null }); expect(process.kills).toBe(0);
    }
    expect(diskValue(profile, 'SELECT count(*) FROM subject')).toBe(0);
    await app.request('connections.close', { id: profile.id }); expect(app.ownsConnection(profile.id)).toBe(false);
  });

  it('每标签真实物理连接隔离事务，独立元数据不借用户事务，提交才改变另一标签结果', async () => {
    const profile = fixture(), { runtime: app } = runtime([profile]);
    const first = await app.request('sessions.open', { connectionId: profile.id, database: null });
    const second = await app.request('sessions.open', { connectionId: profile.id, database: 'main' });
    expect(first.sessionId).toMatch(/^sqlite:/); expect(second.sessionId).not.toBe(first.sessionId); expect(processes[0].child.pid).not.toBe(processes[1].child.pid);
    await execute(app, first.sessionId, '未提交写入', "BEGIN; INSERT INTO subject VALUES(1,'未提交'); CREATE TABLE pending_schema(n)");
    expect(await app.request('query.sessionState', first)).toEqual({ transactionOpen: true, transactionKnown: true, broken: false });
    expect((await execute(app, second.sessionId, '其它标签读取', 'SELECT count(*) FROM subject')).results[0].rows).toEqual([{ c0: '0' }]);
    expect((await app.request('metadata.objects', { connectionId: profile.id, database: 'main' })).some((object: { name: string }) => object.name === 'pending_schema')).toBe(false);
    expect(diskValue(profile, 'SELECT count(*) FROM subject')).toBe(0);
    await app.request('query.transaction', { ...first, action: 'commit' });
    expect((await execute(app, second.sessionId, '提交后读取', 'SELECT note FROM subject')).results[0].rows).toEqual([{ c0: '未提交' }]);
    expect(await app.request('query.completionState', first)).toMatchObject({ dialect: 'sqlite', database: 'main', databaseKnown: true, busy: false });
    await app.close(); expect(processes.every(process => process.child.exitCode === 0)).toBe(true);
  });

  it('活动标签和打开中均拒绝换配置，不取消不回滚；关闭后才准许换目标', async () => {
    const profile = fixture(), changed = { ...profile, sqlite: { ...profile.sqlite, readOnly: true } }, opened = deferred<void>(); let release!: () => void;
    const { runtime: app } = runtime([profile], { create: () => transport((message, forward) => { if (message.kind === 'opened') { release = forward; opened.resolve(); } else forward(); }) });
    const opening = app.request('sessions.open', { connectionId: profile.id }); await opened.promise;
    await expect(app.request('__connections.prepareSave', { id: profile.id, profile: changed })).rejects.toThrow('仍有打开');
    expect(processes[0].kills).toBe(0); expect(processes[0].sent.some(message => message.kind === 'close')).toBe(false);
    release(); const session = await opening;
    await execute(app, session.sessionId, '原事务', "BEGIN; INSERT INTO subject VALUES(1,'保留事务')");
    await expect(app.request('__connections.prepareSave', { id: profile.id, profile: changed })).rejects.toThrow('仍有打开');
    expect(await app.request('query.sessionState', session)).toMatchObject({ transactionOpen: true, transactionKnown: true });
    expect(processes[0].sent.some(message => message.kind === 'execute' && message.sql === 'ROLLBACK')).toBe(false);
    await app.request('sessions.close', session); expect(diskValue(profile, 'SELECT count(*) FROM subject')).toBe(0);
    await app.request('__connections.prepareSave', { id: profile.id, profile: changed }); expect(app.ownsConnection(profile.id)).toBe(false);
  });

  it('关闭屏障覆盖迟到open，原driver先正常退出，不能发布新session或被新请求复活', async () => {
    const profile = fixture(), opened = deferred<void>(); let release!: () => void;
    const { runtime: app } = runtime([profile], { create: () => transport((message, forward) => { if (message.kind === 'opened') { release = forward; opened.resolve(); } else forward(); }) });
    const opening = app.request('sessions.open', { connectionId: profile.id }).catch(reason => reason); await opened.promise;
    const closing = app.request('connections.close', { id: profile.id });
    expect(app.ownsConnection(profile.id)).toBe(true);
    await expect(app.request('sessions.open', { connectionId: profile.id })).rejects.toThrow('正在关闭');
    release(); expect(await opening).toBeInstanceOf(Error); await closing;
    expect(await processes[0].exited).toEqual({ code: 0, signal: null }); expect(processes[0].kills).toBe(0); expect(app.ownsConnection(profile.id)).toBe(false);
    expect(app.ownsSession('sqlite:未知历史编号')).toBe(true); expect(app.ownsSession('mysql-session')).toBe(false);
    await expect(app.request('query.sessionState', { sessionId: 'sqlite:未知历史编号' })).rejects.toThrow('不会自动重连');
  });

  it('旧task取消不干扰当前任务，连接关闭取消准确任务并等终态，另一连接继续可用', async () => {
    const profile = fixture(), otherProfile = fixture('另一连接'), started = deferred<void>();
    const { runtime: app, events } = runtime([profile, otherProfile], { emit: event => { if (event.taskId === '长查询' && event.executionSql?.includes('sum(x)')) started.resolve(); } });
    const session = await app.request('sessions.open', { connectionId: profile.id }), other = await app.request('sessions.open', { connectionId: otherProfile.id });
    await execute(app, session.sessionId, '旧任务', 'SELECT 1');
    const query = execute(app, session.sessionId, '长查询', "BEGIN; INSERT INTO subject VALUES(1,'未提交'); WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM n WHERE x<1000000000) SELECT sum(x) FROM n").catch(reason => reason);
    await started.promise; await delay(50);
    const count = processes[0].sent.length; await app.request('query.cancel', { taskId: '旧任务' }); expect(processes[0].sent).toHaveLength(count); expect(processes[0].kills).toBe(0);
    expect(app.ownsTask('旧任务')).toBe(true); expect(app.ownsTask('未登记任务')).toBe(false);
    await expect(execute(app, session.sessionId, '忙态请求', 'SELECT 3')).rejects.toThrow('已有运行操作');
    await app.request('connections.close', { id: profile.id }); expect(await query).toBeInstanceOf(Error);
    expect(events.filter(event => event.taskId === '长查询' && event.status !== 'running').map(event => event.status)).toEqual(['cancelled']);
    await processes[0].exited; expect(diskValue(profile, 'SELECT count(*) FROM subject')).toBe(0);
    expect((await execute(app, other.sessionId, '另一连接可用', 'SELECT 42')).results[0].rows).toEqual([{ c0: '42' }]); expect(processes[1].kills).toBe(0);
    await expect(app.request('serverMonitor.read', { connectionId: otherProfile.id, taskId: '未接入' })).rejects.toThrow('SQLite尚未接入此功能');
    await expect(app.request('sessions.open', { connectionId: otherProfile.id, database: 'attached' })).rejects.toThrow('只支持main');
  });

  it('取消原task的确认不关闭其它标签，强退只终止已登记transport并等待退出', async () => {
    const profile = fixture(), started = deferred<void>();
    const { runtime: app } = runtime([profile], { emit: event => { if (event.taskId === '明确取消' && event.executionSql?.includes('sum(x)')) started.resolve(); } });
    const first = await app.request('sessions.open', { connectionId: profile.id }), second = await app.request('sessions.open', { connectionId: profile.id });
    const query = execute(app, first.sessionId, '明确取消', 'WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM n WHERE x<1000000000) SELECT sum(x) FROM n').catch(reason => reason);
    await started.promise; await delay(50); await app.request('query.cancel', { taskId: '明确取消' }); expect(await query).toBeInstanceOf(Error);
    expect((await execute(app, second.sessionId, '同连接另一标签', 'SELECT 5')).results[0].rows).toEqual([{ c0: '5' }]); expect(processes[1].kills).toBe(0);
    await app.forceClose(); await Promise.all(processes.map(process => process.exited));
    expect(app.ownsConnection(profile.id)).toBe(false); await expect(app.request('sessions.open', { connectionId: profile.id })).rejects.toThrow('正在退出');
  });

  it.each(['connections.open', 'connections.test'])('%s打开失败但exit未确认时直接拒绝新session/元数据，强退也必须等待真实exit事实', async command => {
    // RAM协议仅证明未确认资源的异常分支，不伪造任何打开成功、查询或数据库结果。
    vi.useFakeTimers();
    const profile = fixture(), exited = deferred<SqliteProcessExit>(); let listener: ((message: SqliteWorkerResponse) => void) | undefined, kills = 0;
    const { runtime: app } = runtime([profile], { create: () => ({
      send: message => { if (message.kind === 'open') queueMicrotask(() => listener?.({ kind: 'failed', id: message.id, code: 'SQLITE_NATIVE_CANTOPEN', message: '本例打开失败', transaction: false, completedStatements: 0 })); },
      onMessage: receive => { listener = receive; queueMicrotask(() => receive({ kind: 'ready' })); return () => { listener = undefined; }; },
      terminate: () => { kills++; return false; }, exited: exited.promise,
    }) });
    try {
      const opening = app.request(command, command === 'connections.test' ? profile : { id: profile.id }).catch(reason => reason);
      await vi.advanceTimersByTimeAsync(5001); const openingFailure = await opening; expect(openingFailure).toBeInstanceOf(Error); expect(kills).toBe(1);
      expect(app.ownsConnection(profile.id)).toBe(true);
      // 不先调用connections.close，原失败本身就必须封锁所有新建与元数据读取。
      await expect(app.request('sessions.open', { connectionId: profile.id })).rejects.toThrow('资源尚未确认');
      await expect(app.request('metadata.objects', { connectionId: profile.id, database: 'main' })).rejects.toThrow('资源尚未确认');
      await expect(app.request('connections.test', profile)).rejects.toThrow('资源尚未确认'); expect(kills).toBe(1);
      const closeFailure = await app.request('connections.close', { id: profile.id }).catch(reason => reason);
      expect(closeFailure).toBeInstanceOf(Error); expect(closeFailure.message).toContain('未确认退出'); expect(closeFailure.cause).toBe(openingFailure);
      await expect(app.request('sessions.open', { connectionId: profile.id })).rejects.toThrow('资源尚未确认');
      await expect(app.request('__connections.prepareSave', { id: profile.id, transportChanged: true, profile: { ...profile, sqlite: { ...profile.sqlite, readOnly: true } } })).rejects.toThrow('未确认资源');
      let closed = false; const forced = app.forceClose().then(() => { closed = true; });
      await vi.advanceTimersByTimeAsync(1); expect(closed).toBe(false); expect(kills).toBe(2); expect(app.ownsConnection(profile.id)).toBe(true);
      exited.resolve({ code: null, signal: 'SIGTERM' }); await forced; expect(closed).toBe(true); expect(app.ownsConnection(profile.id)).toBe(false);
    } finally { exited.resolve({ code: null, signal: 'SIGTERM' }); vi.useRealTimers(); }
  });

  it('未确认句柄迟到退出仍保留隔离，只有显式连接close解锁，正常SQL错误不会封死有效driver', async () => {
    vi.useFakeTimers();
    const profile = fixture(), exited = deferred<SqliteProcessExit>(); let listener: ((message: SqliteWorkerResponse) => void) | undefined, created = 0;
    const { runtime: app } = runtime([profile], { create: () => {
      if (++created > 1) return transport();
      // 只伪造打开失败，不提供成功打开或SQL结果；解除隔离后转入真实Node磁盘driver。
      return {
        send: message => { if (message.kind === 'open') queueMicrotask(() => listener?.({ kind: 'failed', id: message.id, code: 'SQLITE_NATIVE_CANTOPEN', message: '本例未确认句柄', transaction: false, completedStatements: 0 })); },
        onMessage: receive => { listener = receive; queueMicrotask(() => receive({ kind: 'ready' })); return () => { listener = undefined; }; },
        terminate: () => false, exited: exited.promise,
      };
    } });
    try {
      const opening = app.request('connections.test', profile).catch(reason => reason); await vi.advanceTimersByTimeAsync(5001); expect(await opening).toBeInstanceOf(Error);
      exited.resolve({ code: null, signal: 'SIGTERM' }); await vi.advanceTimersByTimeAsync(0);
      await expect(app.request('sessions.open', { connectionId: profile.id })).rejects.toThrow('资源尚未确认');
      await expect(app.request('metadata.databases', { connectionId: profile.id })).rejects.toThrow('资源尚未确认'); expect(created).toBe(1);
      await expect(app.request('__connections.prepareSave', { id: profile.id, transportChanged: true, profile })).rejects.toThrow('未确认资源');
      await app.request('connections.close', { id: profile.id }); expect(app.ownsConnection(profile.id)).toBe(false);
    } finally { exited.resolve({ code: null, signal: 'SIGTERM' }); vi.useRealTimers(); }
    const first = await app.request('sessions.open', { connectionId: profile.id });
    await app.request('query.transaction', { ...first, action: 'begin' });
    await expect(app.request('query.transaction', { ...first, action: 'begin' })).rejects.toThrow();
    const second = await app.request('sessions.open', { connectionId: profile.id });
    expect((await execute(app, second.sessionId, '正常错误后仍可新建', 'SELECT 6')).results[0].rows).toEqual([{ c0: '6' }]);
    await app.request('query.transaction', { ...first, action: 'rollback' }); await app.close();
  });

  it('真实长查询取消未确认exit即封锁连接，原生句柄退出后仍须显式连接close', async () => {
    const profile = fixture(), started = deferred<void>(); let allowKill = false, attempts = 0;
    const { runtime: app } = runtime([profile], {
      create: () => { const original = transport(); return { ...original, terminate: () => { attempts++; return allowKill ? original.terminate() : false; } }; },
      emit: event => { if (event.taskId === '取消未确认' && event.executionSql?.includes('sum(x)')) started.resolve(); },
    });
    const first = await app.request('sessions.open', { connectionId: profile.id });
    const query = execute(app, first.sessionId, '取消未确认', 'WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM n WHERE x<1000000000) SELECT sum(x) FROM n').catch(reason => reason);
    await started.promise; await delay(50); vi.useFakeTimers();
    try {
      const cancel = app.request('query.cancel', { taskId: '取消未确认' }).catch(reason => reason);
      await vi.advanceTimersByTimeAsync(5251); expect(await cancel).toBeInstanceOf(Error); expect(await query).toMatchObject({ code: 'SQLITE_EXIT_UNCONFIRMED', sessionClosed: false }); expect(attempts).toBe(1);
      await expect(app.request('sessions.open', { connectionId: profile.id })).rejects.toThrow('资源尚未确认');
      await expect(app.request('metadata.objects', { connectionId: profile.id, database: 'main' })).rejects.toThrow('资源尚未确认');
      expect(processes).toHaveLength(1); expect(processes[0].child.exitCode).toBeNull();
    } finally { allowKill = true; vi.useRealTimers(); }
    // 首次收尾即使准确driver随后退出，也保留本轮原取消失败，不能把它改写成取消成功。
    await expect(app.request('connections.close', { id: profile.id })).rejects.toThrow('收尾未全部确认'); await processes[0].exited;
    expect(app.ownsConnection(profile.id)).toBe(true); await expect(app.request('sessions.open', { connectionId: profile.id })).rejects.toThrow('资源尚未确认');
    await app.request('connections.close', { id: profile.id }); expect(app.ownsConnection(profile.id)).toBe(false);
    const recovered = await app.request('sessions.open', { connectionId: profile.id }); expect((await execute(app, recovered.sessionId, '显式解锁后查询', 'SELECT 7')).results[0].rows).toEqual([{ c0: '7' }]); await app.close();
  });

  it('真实标签close握手失败封锁新建，显式连接close重试只回收原准确driver', async () => {
    const profile = fixture(); let withheld = 0;
    const { runtime: app } = runtime([profile], { create: () => {
      const original = transport(); return { ...original, send: message => { if (message.kind === 'close') { withheld++; return; } original.send(message); } };
    } });
    const first = await app.request('sessions.open', { connectionId: profile.id });
    await execute(app, first.sessionId, '关闭前真实查询', 'SELECT 8'); vi.useFakeTimers();
    try {
      const closing = app.request('sessions.close', first).catch(reason => reason); await vi.advanceTimersByTimeAsync(5001);
      expect(await closing).toBeInstanceOf(Error); expect(withheld).toBe(1);
      await expect(app.request('sessions.open', { connectionId: profile.id })).rejects.toThrow('资源尚未确认');
      await expect(app.request('metadata.databases', { connectionId: profile.id })).rejects.toThrow('资源尚未确认'); expect(processes).toHaveLength(1);
    } finally { vi.useRealTimers(); }
    await app.request('connections.close', { id: profile.id }); await processes[0].exited; expect(processes[0].kills).toBe(1); expect(app.ownsConnection(profile.id)).toBe(false);
  });
});

describe('SQLite 数据比较真实快照', () => {
  const endpoint = (profile: SqliteConnectionProfile, table: string) => ({ connectionId: profile.id, table, database: 'main' as const });
  function seed(profile: SqliteConnectionProfile, sql: string) {
    const db = new DatabaseSync(profile.sqlite.filePath!);
    try { db.exec(sql); } finally { db.close(); }
  }
  function compare(app: SqliteRuntime, source: ReturnType<typeof endpoint>, target: ReturnType<typeof endpoint>,
    filters: import('../../src/shared/sqliteTableBrowse').SqliteTableFilter[] = [], controller = new AbortController()) {
    return app.request('sqlite.compareData', { source: { source, target, filters, mode: 'and', taskId: 'compare-fixture' }, signal: controller.signal, assertOwner() {} });
  }

  it('单侧取键用实际存储值回查复合键，不能把网络库的额外键带回比较或同步快照', async () => {
    const profile = fixture(), { runtime: app } = runtime([profile]);
    seed(profile, `CREATE TABLE keyed(id INTEGER, code TEXT, value TEXT);
      INSERT INTO keyed VALUES(9223372036854775807,'领用','原值'),(2,'未选','保留')`);
    const source = { taskId: 'limited', sqlite: endpoint(profile, 'keyed'), sqliteSide: 'source', keysFrom: 'sqlite',
      network: { connectionId: 'server', database: 'orders', table: 'inbound' },
      mapping: [{ source: 'code', target: 'name', key: true }, { source: 'value', target: 'note', key: false },
        { source: 'id', target: 'ref', key: true }],
      filters: { sqlite: { mode: 'and', filters: [{ column: 'code', operator: 'eq', value: { kind: 'text', value: '领用' } }] } } };
    const options = { source, signal: new AbortController().signal, assertOwner() {} };
    const id = { type: 'integer', value: '9223372036854775807' }, other = { type: 'integer', value: '2' };
    const readNetwork = vi.fn(async () => [['领用', '原值', id]]);
    const result = await app.request('sqlite.compareNetworkData', { ...options, readNetwork });
    expect(readNetwork).toHaveBeenCalledExactlyOnceWith([['领用', id]]);
    expect(result).toMatchObject({ equal: 1, sourceRows: 1, targetRows: 1, sqliteNetworkKeyRange: { sqliteSide: 'source', side: 'source' } });
    await expect(app.request('sqlite.compareNetworkData', { ...options, readNetwork: async () => [['未选', '保留', other]] }))
      .rejects.toThrow('超出 SQLite 核对范围');
    await expect(app.request('sqlite.compareNetworkSource', { ...options, source: { ...source, sync: true },
      readScope: async () => [['领用', id], ['未选', other]] })).rejects.toThrow('超出 SQLite 核对范围');
    seed(profile, "INSERT INTO keyed VALUES(9223372036854775807,'领用','重复')");
    await expect(app.request('sqlite.compareNetworkData', { ...options, readNetwork })).rejects.toThrow('重复主键');
    expect(readNetwork).toHaveBeenCalledOnce();
  });

  it('网络库单侧无筛选时仅回查给出的键，空范围不能触发读取 SQLite 整表', async () => {
    const profile = fixture(), { runtime: app } = runtime([profile]);
    seed(profile, `CREATE TABLE large_table(id INTEGER PRIMARY KEY, note TEXT);
      WITH RECURSIVE ids(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM ids WHERE n < 10001)
      INSERT INTO large_table SELECT n,'本地' FROM ids`);
    const source = { taskId: 'network-only', sqlite: endpoint(profile, 'large_table'), sqliteSide: 'target', keysFrom: 'network',
      network: { connectionId: 'server', database: 'orders', table: 'inbound' },
      mapping: [{ source: 'ref', target: 'id', key: true }, { source: 'label', target: 'note', key: false }] };
    const options = { source, signal: new AbortController().signal, assertOwner() {} };
    const id = { type: 'integer', value: '10001' };
    const readNetwork = vi.fn(async () => [[id, '远程']]);
    const output = await app.request('sqlite.compareNetworkData', { ...options, readNetwork });
    expect(readNetwork).toHaveBeenCalledExactlyOnceWith();
    expect(output).toMatchObject({ sourceRows: 1, targetRows: 1, counts: { different: 1, 'target-only': 0 },
      sqliteNetworkKeyRange: { sqliteSide: 'target', side: 'source' } });
    const empty = await app.request('sqlite.compareNetworkData', { ...options, readNetwork: async () => [] });
    expect(empty).toMatchObject({ sourceRows: 0, targetRows: 0, equal: 0, differences: [] });
    const readScope = vi.fn(async () => [[id]]);
    expect(await app.request('sqlite.compareNetworkSource', { ...options, source: { ...source, sqliteSide: 'source',
      mapping: reverseDataCompareMapping(source.mapping), sync: true },
      readScope })).toEqual([[id, '本地']]);
    expect(readScope).toHaveBeenCalledExactlyOnceWith([]);
  });

  it('跨文件复合主键比较全部真实差异，精确保留64位整数、BLOB、NULL及数值存储类型', async () => {
    const a = fixture('left'), b = fixture('right'), { runtime: app } = runtime([a, b]);
    seed(a, `CREATE TABLE ledger(tenant TEXT, id INTEGER, value, PRIMARY KEY(tenant,id)) WITHOUT ROWID;
      INSERT INTO ledger VALUES ('a',9223372036854775807,1),('b',2,X'00FF80'),('c',3,NULL),('q',9,'文本');`);
    seed(b, `CREATE TABLE ledger(value, id INTEGER, tenant TEXT, PRIMARY KEY(id,tenant)) WITHOUT ROWID;
      INSERT INTO ledger VALUES (1.0,9223372036854775807,'a'),(X'00FF81',2,'b'),(NULL,4,'d'),('文本',9,'q');`);
    const result = await compare(app, endpoint(a, 'ledger'), endpoint(b, 'ledger'));
    expect(result).toMatchObject({ snapshot: 'two-files', keyColumns: ['tenant','id'], sourceRows: 4, targetRows: 4, equal: 1,
      counts: { 'source-only': 1, 'target-only': 1, different: 2 } });
    expect(result.differences[0]).toEqual({ kind: 'different', key: ['a', { type: 'integer', value: '9223372036854775807' }],
      cells: [{ column: 2, source: { type: 'integer', value: '1' }, target: { type: 'real', value: '1' } }] });
    expect(result.differences[1].cells).toEqual([{ column: 2, source: { type: 'binary', base64: 'AP+A' }, target: { type: 'binary', base64: 'AP+B' } }]);
    expect(result.differences[2].cells[2]).toEqual({ column: 2, source: null });
    expect(result.differences[3].cells[0]).toEqual({ column: 0, target: 'd' });
    expect(await Promise.all(processes.map(item => item.exited))).toEqual([{ code: 0, signal: null }, { code: 0, signal: null }]);
    expect(processes.every(item => item.sent.some(message => message.kind === 'open' && message.options.readOnly))).toBe(true);
    expect(diskValue(a, 'SELECT count(*) FROM ledger')).toBe(4);
    expect(diskValue(b, 'SELECT count(*) FROM ledger')).toBe(4);
  });

  it('同文件同快照及同一有类型筛选，不把另一侧未匹配的数据纳入范围', async () => {
    const a = fixture(), { runtime: app } = runtime([a]);
    seed(a, `CREATE TABLE a(id INTEGER PRIMARY KEY, note); CREATE TABLE b(id INTEGER PRIMARY KEY, note);
      INSERT INTO a VALUES(1,'same'),(2,'left'); INSERT INTO b VALUES(1,'same'),(3,'right');`);
    const result = await compare(app, endpoint(a, 'a'), endpoint(a, 'b'), [{ column: 'note', operator: 'eq', value: { kind: 'text', value: 'same' } }]);
    expect(result).toMatchObject({ snapshot: 'one-file', sourceRows: 1, targetRows: 1, equal: 1, differences: [] });
    expect(processes).toHaveLength(1);
    expect(await processes[0].exited).toEqual({ code: 0, signal: null });
  });

  it('拒绝无主键、NULL 主键及 10,000 行之外的部分结果', async () => {
    const a = fixture(), { runtime: app } = runtime([a]);
    seed(a, `CREATE TABLE a(id INT PRIMARY KEY, note);
      CREATE TABLE no_key(id INT, note);
      CREATE TABLE b(id INT PRIMARY KEY, note);
      INSERT INTO b VALUES(NULL, '不可匹配');`);
    await expect(compare(app, endpoint(a, 'a'), endpoint(a, 'no_key'))).rejects.toThrow('显式主键');
    await expect(compare(app, endpoint(a, 'a'), endpoint(a, 'b'))).rejects.toThrow('NULL 主键');
    seed(a, 'WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<10001) INSERT INTO a SELECT i,NULL FROM n');
    await expect(compare(app, endpoint(a, 'a'), endpoint(a, 'b'))).rejects.toThrow('10,000 行');
    expect(await Promise.all(processes.map(item => item.exited))).toHaveLength(3);
  });

  it('读取开始后取消，只终止本次只读操作并收束原驱动', async () => {
    const a = fixture(), controller = new AbortController();
    seed(a, 'CREATE TABLE a(id INTEGER PRIMARY KEY, note); CREATE TABLE b(id INTEGER PRIMARY KEY, note);');
    const { runtime: app } = runtime([a], { create: () => transport((message, forward) => {
      if (message.kind === 'statement' && message.sql.includes('pragma_table_list')) controller.abort(Error('本例取消'));
      forward();
    }) });
    await expect(compare(app, endpoint(a, 'a'), endpoint(a, 'b'), [], controller)).rejects.toThrow();
    expect(processes).toHaveLength(1);
    expect(processes[0].sent.some(message => message.kind === 'cancel')).toBe(true);
    await processes[0].exited;
    expect(diskValue(a, 'SELECT count(*) FROM a')).toBe(0);
  });
});

describe('SQLite 差异同步事务', () => {
  function seed(profile: SqliteConnectionProfile, sql: string) {
    const db = new DatabaseSync(profile.sqlite.filePath!);
    try { db.exec(sql); } finally { db.close(); }
  }
  async function capture(app: SqliteRuntime, left: SqliteConnectionProfile, right: SqliteConnectionProfile, leftTable = 'ledger', rightTable = 'ledger') {
    let evidence: SqliteSyncEvidence | undefined;
    await app.request('sqlite.compareData', {
      source: { source: { connectionId: left.id, table: leftTable, database: 'main' }, target: { connectionId: right.id, table: rightTable, database: 'main' },
        filters: [], mode: 'and', taskId: 'sync-read' },
      signal: new AbortController().signal, assertOwner() {}, capture(value: SqliteSyncEvidence) { evidence = value; }
    });
    if (!evidence) throw Error('缺少比较快照');
    return evidence;
  }
  function apply(app: SqliteRuntime, claim: ReturnType<typeof buildSqliteSyncClaim>, taskId: string) {
    return app.request('sqlite.compareSync.apply', {
      claim, request: { taskId, previewId: 'sync-plan', confirmation: claim.confirmation, operationId: 'sync-operation',
        assertCurrent() {}, recordWriteFact() {} }
    });
  }

  async function batchClaim(app: SqliteRuntime, left: SqliteConnectionProfile, right: SqliteConnectionProfile,
    names: string[], actions = ['insert', 'update', 'delete']) {
    const prepared = await app.request('sqlite.compareSync.batchPreview', {
      source: { sourceConnectionId: left.id, targetConnectionId: right.id, actions, taskId: randomUUID(),
        pairs: names.map(target => ({ source: 'source_' + target, target })) },
      signal: new AbortController().signal, assertOwner() {},
    });
    return selectSqliteBatchSyncClaim(prepared.groups, requireBatchSyncSelection(prepared.tables), right);
  }

  it('先插入新父记录并改绑子表，再删除旧父记录，未选外部引用会阻止提交', async () => {
    const left = fixture('left'), right = fixture('right'), { runtime: app } = runtime([left, right]);
    seed(left, `CREATE TABLE source_Parent(id INTEGER PRIMARY KEY, note TEXT);
      CREATE TABLE source_child(id INTEGER PRIMARY KEY, parent INTEGER NOT NULL);
      INSERT INTO source_Parent VALUES (3,'新父'),(4,'保留父');
      INSERT INTO source_child VALUES (10,3),(30,3),(40,4);`);
    seed(right, `CREATE TABLE Parent(id INTEGER PRIMARY KEY, note TEXT);
      CREATE TABLE child(id INTEGER PRIMARY KEY, parent INTEGER NOT NULL REFERENCES PARENT ON DELETE RESTRICT);
      CREATE TABLE outside(parent INTEGER REFERENCES Parent(id));
      INSERT INTO Parent VALUES (1,'旧父'),(2,'待删父'),(4,'保留父');
      INSERT INTO child VALUES (10,1),(20,2),(40,4);`);
    const first = await batchClaim(app, left, right, ['child', 'Parent']);
    expect(first.counts).toEqual({ insert: 2, update: 1, delete: 3 });
    expect(await apply(app, first, 'sqlite-fk-sync'))
      .toMatchObject({ outcome: 'committed', fact: { batchTables: ['child', 'Parent'], appliedRows: 6 } });
    expect(diskValue(right, 'SELECT group_concat(id) FROM (SELECT id FROM Parent ORDER BY id)')).toBe('3,4');
    expect(diskValue(right, 'SELECT group_concat(id||\':\'||parent) FROM (SELECT * FROM child ORDER BY id)')).toBe('10:3,30:3,40:4');

    seed(right, 'INSERT INTO outside VALUES (3)');
    seed(left, "DELETE FROM source_child WHERE parent=3; DELETE FROM source_Parent WHERE id=3; UPDATE source_Parent SET note='本批修改' WHERE id=4");
    const second = await batchClaim(app, left, right, ['child', 'Parent']);
    expect(await apply(app, second, 'sqlite-fk-unselected'))
      .toMatchObject({ outcome: 'rolled-back', fact: { rollbackAcknowledged: true, appliedRows: 2 } });
    expect(diskValue(right, 'SELECT count(*) FROM child')).toBe(3);
    expect(diskValue(right, 'SELECT note FROM Parent WHERE id=4')).toBe('保留父');
    expect(diskValue(right, 'SELECT parent FROM outside')).toBe(3);
  });

  it('允许更新被引用父表的普通列，拦截会触发级联更新或删除的选中操作', async () => {
    const left = fixture('left'), right = fixture('right'), { runtime: app } = runtime([left, right]);
    seed(left, "CREATE TABLE source_parent(id INTEGER PRIMARY KEY, code TEXT, note TEXT); INSERT INTO source_parent VALUES(1,'A','新备注')");
    seed(right, `CREATE TABLE parent(id INTEGER PRIMARY KEY, code TEXT UNIQUE, note TEXT);
      CREATE TABLE outside(ref TEXT REFERENCES parent(code) ON UPDATE CASCADE ON DELETE SET NULL);
      INSERT INTO parent VALUES(1,'A','旧备注'); INSERT INTO outside VALUES('A');`);
    expect(await apply(app, await batchClaim(app, left, right, ['parent']), 'sqlite-fk-note'))
      .toMatchObject({ outcome: 'committed', fact: { appliedRows: 1 } });
    expect(diskValue(right, 'SELECT note FROM parent')).toBe('新备注');

    seed(left, "UPDATE source_parent SET code='B'");
    expect(await apply(app, await batchClaim(app, left, right, ['parent']), 'sqlite-fk-unsafe-update'))
      .toMatchObject({ outcome: 'rolled-back', message: expect.stringContaining('可能通过外键改写未选记录'), fact: { appliedRows: 0 } });
    seed(left, 'DELETE FROM source_parent');
    expect(await apply(app, await batchClaim(app, left, right, ['parent']), 'sqlite-fk-unsafe-delete'))
      .toMatchObject({ outcome: 'rolled-back', message: expect.stringContaining('可能通过外键改写未选记录'), fact: { appliedRows: 0 } });
    expect(diskValue(right, 'SELECT code FROM parent')).toBe('A');
    expect(diskValue(right, 'SELECT ref FROM outside')).toBe('A');
  });

  it('异名映射遗漏生成列时，仍拦截生成父键更新引起的级联写入', async () => {
    const a = fixture(), { runtime: app } = runtime([a]);
    seed(a, `CREATE TABLE source(row_key INTEGER PRIMARY KEY, raw TEXT);
      CREATE TABLE parent(id INTEGER PRIMARY KEY, code TEXT, derived TEXT AS(upper(code)) STORED UNIQUE);
      CREATE TABLE outside(ref TEXT REFERENCES parent(derived) ON UPDATE CASCADE);
      INSERT INTO source VALUES (1,'next'); INSERT INTO parent(id, code) VALUES(1,'original');
      INSERT INTO outside VALUES('ORIGINAL');`);
    const prepared = await app.request('sqlite.compareSync.batchPreview', {
      source: { sourceConnectionId: a.id, targetConnectionId: a.id, actions: ['update'], taskId: randomUUID(),
        pairs: [{ source: 'source', target: 'parent', mapping: [
          { source: 'row_key', target: 'id', key: true }, { source: 'raw', target: 'code', key: false },
        ] }] },
      signal: new AbortController().signal, assertOwner() {},
    });
    const claim = selectSqliteBatchSyncClaim(prepared.groups, requireBatchSyncSelection(prepared.tables), a);
    expect(await apply(app, claim, 'sqlite-fk-generated'))
      .toMatchObject({ outcome: 'rolled-back', message: expect.stringContaining('可能通过外键改写未选记录'), fact: { appliedRows: 0 } });
    expect(diskValue(a, 'SELECT derived FROM parent')).toBe('ORIGINAL');
    expect(diskValue(a, 'SELECT ref FROM outside')).toBe('ORIGINAL');
  });

  it('按 SQLite 原声明同步延迟检查的引用环，提交失败后确认原事务回滚', async () => {
    const a = fixture(), { runtime: app } = runtime([a]);
    seed(a, `CREATE TABLE source_a(id INTEGER PRIMARY KEY, other INTEGER);
      CREATE TABLE source_b(id INTEGER PRIMARY KEY, other INTEGER);
      CREATE TABLE a(id INTEGER PRIMARY KEY, other INTEGER REFERENCES b DEFERRABLE INITIALLY DEFERRED);
      CREATE TABLE b(id INTEGER PRIMARY KEY, other INTEGER REFERENCES a DEFERRABLE INITIALLY DEFERRED);
      INSERT INTO source_a VALUES(1,2); INSERT INTO source_b VALUES(2,1);`);
    expect(await apply(app, await batchClaim(app, a, a, ['b', 'a']), 'sqlite-fk-cycle'))
      .toMatchObject({ outcome: 'committed', fact: { appliedRows: 2 } });
    seed(a, 'INSERT INTO source_a VALUES(3,4); INSERT INTO source_b VALUES(4,99)');
    expect(await apply(app, await batchClaim(app, a, a, ['a', 'b']), 'sqlite-fk-cycle-fails'))
      .toMatchObject({ outcome: 'rolled-back', fact: { appliedRows: 2, rollbackAcknowledged: true } });
    expect(diskValue(a, 'SELECT group_concat(id) FROM a')).toBe('1');
    expect(diskValue(a, 'SELECT group_concat(id) FROM b')).toBe('2');
    seed(a, 'DELETE FROM source_a; DELETE FROM source_b');
    expect(await apply(app, await batchClaim(app, a, a, ['a', 'b']), 'sqlite-fk-cycle-delete'))
      .toMatchObject({ outcome: 'committed', fact: { appliedRows: 2 } });
    expect(diskValue(a, 'SELECT (SELECT count(*) FROM a) + (SELECT count(*) FROM b)')).toBe(0);
  });

  it.each([true, false])('多表预览在下一表读取前遇到外部提交仍保留初始视图（同文件 %s）', async shared => {
    const left = fixture('left'), right = shared ? left : fixture('right');
    for (const name of ['a', 'b']) {
      seed(left, `CREATE TABLE src_${name}(id INTEGER PRIMARY KEY, note TEXT); INSERT INTO src_${name} VALUES (1,'来源旧值')`);
      seed(right, `CREATE TABLE dst_${name}(id INTEGER PRIMARY KEY, note TEXT); INSERT INTO dst_${name} VALUES (1,'目标旧值')`);
    }
    let committed = false;
    const { runtime: app } = runtime(shared ? [left] : [left, right], { create: () => {
      const child = transport();
      return { ...child, send(message) {
        // 在真实 worker 收到第二表的首条读命令前，由独立 WAL 写连接提交新值。
        if (!committed && message.kind === 'execute' && message.sql.includes('pragma_table_list') && message.parameters?.[0] === 'src_b') {
          seed(left, "UPDATE src_b SET note='来源新值'");
          seed(right, "UPDATE dst_b SET note='目标新值'");
          committed = true;
        }
        child.send(message);
      } };
    } });
    const plan = await app.request('sqlite.compareSync.batchPreview', {
      source: { sourceConnectionId: left.id, targetConnectionId: right.id, actions: ['update'], taskId: randomUUID(),
        pairs: ['a', 'b'].map(name => ({ source: `src_${name}`, target: `dst_${name}` })) },
      signal: new AbortController().signal, assertOwner() {},
    });
    expect(committed).toBe(true);
    expect(plan?.counts).toEqual({ insert: 0, update: 2, delete: 0 });
    expect(plan?.tables[1].rows[0].cells).toEqual([
      { sourceColumn: 'note', targetColumn: 'note', source: '来源旧值', target: '目标旧值', updateField: 1 },
    ]);
    expect(diskValue(right, 'SELECT note FROM dst_b')).toBe('目标新值');
    expect(processes).toHaveLength(shared ? 1 : 2);
    expect(await Promise.all(processes.map(process => process.exited))).toEqual(
      Array.from({ length: shared ? 1 : 2 }, () => ({ code: 0, signal: null })),
    );
  });

  it('在真实 SQLite 读快照中按 8 MiB 分段，并在后段按原值同步选中行', async () => {
    const a = fixture(), { runtime: app } = runtime([a]);
    seed(a, `CREATE TABLE a(id INTEGER PRIMARY KEY, note TEXT); CREATE TABLE b(id INTEGER PRIMARY KEY, note TEXT);
      WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<48)
      INSERT INTO a SELECT i,'new-'||hex(zeroblob(25000)) FROM n;
      INSERT INTO b SELECT id,'old-'||hex(zeroblob(25000)) FROM a;`);
    const preview = (windowOffset?: number, key?: string) => app.request('sqlite.compareSync.batchPreview', {
      source: { sourceConnectionId: a.id, targetConnectionId: a.id, actions: ['update'], taskId: randomUUID(),
        pairs: [{ source: 'a', target: 'b' }], windowOffset, ...(key ? { candidateFilter: { table: 'b', action: 'update', key } } : {}) },
      signal: new AbortController().signal, assertOwner() {},
    });
    const first = await preview();
    const loaded = first.tables[0].rows.length;
    expect(loaded).toBeGreaterThan(0);
    expect(loaded).toBeLessThan(48);
    expect(first.window).toEqual({ total: 48, start: 0, end: loaded, oversized: 0, nextOffset: loaded });
    const next = await preview(first.window.nextOffset);
    expect(next.window).toEqual({ total: 48, start: loaded, end: 48, oversized: 0 });
    const row = next.tables[0].rows.at(-1);
    expect(next.counts.update).toBe(48 - loaded);
    const found = await preview(undefined, 'INTEGER ' + row.key[0].value);
    expect(found.window).toBeUndefined();
    expect(found.counts.update).toBe(1);
    expect(found.tables[0].rows[0].key).toEqual(row.key);
    const selection = requireBatchSyncSelection(found.tables, [0]);
    expect(await apply(app, selectSqliteBatchSyncClaim(found.groups, selection, a), 'sqlite-sync-window-bytes'))
      .toMatchObject({ outcome: 'committed', fact: { appliedRows: 1 } });
    expect(diskValue(a, "SELECT group_concat(id) FROM b WHERE substr(note,1,4)='new-'")).toBe(row.key[0].value);
  });

  it('跨文件在同一事务中提交所选插入、更新、删除，保留未选行与左侧原值', async () => {
    const a = fixture('left'), b = fixture('right'), { runtime: app } = runtime([a, b]);
    seed(a, "CREATE TABLE ledger(id INTEGER PRIMARY KEY, v); INSERT INTO ledger VALUES(1,X'00FF80'),(2,'新值'),(4,NULL);");
    seed(b, "CREATE TABLE ledger(id INTEGER PRIMARY KEY, v); INSERT INTO ledger VALUES(2,'旧值'),(3,'待删'),(4,'未选');");
    const evidence = await capture(app, a, b);
    const claim = buildSqliteSyncClaim(evidence, [0, 1, 2], b);
    expect(claim.counts).toEqual({ insert: 1, update: 1, delete: 1 });
    expect(diskValue(b, 'SELECT v FROM ledger WHERE id=2')).toBe('旧值');
    expect(await apply(app, claim, 'sync-apply')).toMatchObject({ outcome: 'committed', fact: { commitAcknowledged: true, appliedRows: 3 } });
    expect(diskValue(b, 'SELECT hex(v) FROM ledger WHERE id=1')).toBe('00FF80');
    expect(diskValue(b, 'SELECT v FROM ledger WHERE id=2')).toBe('新值');
    expect(diskValue(b, 'SELECT count(*) FROM ledger WHERE id=3')).toBe(0);
    expect(diskValue(b, 'SELECT v FROM ledger WHERE id=4')).toBe('未选');
    expect(diskValue(a, 'SELECT count(*) FROM ledger')).toBe(3);
  });

  it('目标旧值变化时回滚前面已经执行的修改', async () => {
    const a = fixture(), { runtime: app } = runtime([a]);
    seed(a, "CREATE TABLE a(id INTEGER PRIMARY KEY, v); CREATE TABLE b(id INTEGER PRIMARY KEY, v); INSERT INTO a VALUES(1,'待插'),(2,'新值'); INSERT INTO b VALUES(2,'旧值');");
    const claim = buildSqliteSyncClaim(await capture(app, a, a, 'a', 'b'), [0, 1], a);
    seed(a, "UPDATE b SET v='并发变更' WHERE id=2");
    expect(await apply(app, claim, 'stale-apply')).toMatchObject({ outcome: 'rolled-back', fact: { rollbackAcknowledged: true, appliedRows: 1 } });
    expect(diskValue(a, 'SELECT count(*) FROM b')).toBe(1);
    expect(diskValue(a, 'SELECT v FROM b WHERE id=2')).toBe('并发变更');
  });

  it('目标亲和性改变原值以及唯一约束的 REPLACE 冲突均整批回滚', async () => {
    const a = fixture(), { runtime: app } = runtime([a]);
    seed(a, "CREATE TABLE a(id INTEGER PRIMARY KEY, v); CREATE TABLE b(id INTEGER PRIMARY KEY, v TEXT UNIQUE ON CONFLICT REPLACE); INSERT INTO a VALUES(1,8),(2,'保留'); INSERT INTO b VALUES(3,'保留');");
    const evidence = await capture(app, a, a, 'a', 'b');
    const affinity = await apply(app, buildSqliteSyncClaim(evidence, [0], a), 'affinity');
    expect(affinity.outcome).toBe('rolled-back'); expect(affinity.message).toContain('原值复核不一致');
    const conflict = await apply(app, buildSqliteSyncClaim(evidence, [1], a), 'replace');
    expect(conflict.outcome).toBe('rolled-back');
    expect(diskValue(a, 'SELECT group_concat(id) FROM b')).toBe('3');
  });

  it('即使是空表，目标触发器也不能随同步执行', async () => {
    const a = fixture(), { runtime: app } = runtime([a]);
    seed(a, "CREATE TABLE a(id INTEGER PRIMARY KEY, v); CREATE TABLE b(id INTEGER PRIMARY KEY, v); CREATE TRIGGER bx AFTER INSERT ON b BEGIN DELETE FROM a; END; INSERT INTO a VALUES(1, '左侧');");
    const result = await apply(app, buildSqliteSyncClaim(await capture(app, a, a, 'a', 'b'), [0], a), 'trigger');
    expect(result.outcome).toBe('rolled-back'); expect(result.message).toContain('有触发器');
    expect(diskValue(a, 'SELECT count(*) FROM a')).toBe(1);
    expect(diskValue(a, 'SELECT count(*) FROM b')).toBe(0);
  });
});
