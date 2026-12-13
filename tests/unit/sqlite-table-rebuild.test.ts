import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { fork, type ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { SqliteRuntime } from '../../src/main/sqliteRuntime';
import { SqliteTableRebuildMain } from '../../src/main/sqliteTableRebuildMain';
import type { ColumnsInvocation } from '../../src/main/columnsMainCapabilities';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { buildSqliteWorker as build } from '../helpers/buildSqliteWorker';
import { SqliteDriverSession } from '../../src/engine/sqlite/session';
import type { SqliteProcessExit, SqliteProcessTransport, SqliteWorkerRequest, SqliteWorkerResponse } from '../../src/engine/sqlite/protocol';
import type { SqliteConnectionProfile, TaskEvent, TaskRecord } from '../../src/shared/contracts';
import { assertSqliteTableRebuildFactTransition, sqliteTableRebuildFactSchema, sqliteTableRebuildOutcomeSchema, sqliteTableRebuildLimits, sqliteTableRebuildMessages, type SqliteTableRebuildAddition, type SqliteTableRebuildChange, type SqliteTableRebuildFact } from '../../src/shared/sqliteTableRebuild';
import { inspectSqliteTableForeignKeys } from '../../src/shared/sqliteTableRebuildPlan';
import { inspectSqliteTablePrimaryKey } from '../../src/shared/sqliteTableRebuildPlan';
import type { SqliteTablePrimaryKeyEdit, SqliteTablePrimaryKeyDefinition } from '../../src/shared/sqliteTablePrimaryKey';
import type { SqliteTableUniqueEdit, SqliteTableUniqueDefinition } from '../../src/shared/sqliteTableUnique';
import type { SqliteTableCreateColumn } from '../../src/shared/sqliteTableCreate';
import type { SqliteIndexesAction } from '../../src/shared/sqliteIndexes';
import type { SqliteTableCheckEdit, SqliteTableCheckDefinition } from '../../src/shared/sqliteTableChecks';
import { inspectSqliteTableUniques } from '../../src/shared/sqliteTableRebuildPlan';
import { inspectSqliteTableChecks } from '../../src/shared/sqliteTableRebuildPlan';
import type { SqliteTableForeignKeyDefinition, SqliteTableForeignKeyEdit } from '../../src/shared/sqliteTableForeignKeys';
import { buildSqliteTableRebuildPlan, type SqliteTableRebuildNames } from '../../src/shared/sqliteTableRebuildExecutionPlan';
import { SqliteTableRebuild, inspectSqliteTableRebuild, verifySqliteTableRebuild, applySqliteTableRebuild, type SqliteTableRebuildClaim, type SqliteTableRebuildControl, type SqliteTableRebuildSnapshot } from '../../src/main/sqliteTableRebuild';

interface ProcessRecord { child: ChildProcess; sent: SqliteWorkerRequest[]; received: SqliteWorkerResponse[]; kills: number; exited: Promise<SqliteProcessExit>; }
const directories: string[] = [], processes: ProcessRecord[] = [], sessions = new Set<SqliteDriverSession>();
let worker: string, bundleDirectory: string, retained = false;
/** 测试只使用本例独占合成文件；失败保留真实原件，退出后才清理准确目录。 */
function remove(directory: string): void { expect(dirname(resolve(directory))).toBe(resolve(tmpdir())); expect(basename(directory).startsWith('dbark-sqlite-table-rebuild-')).toBe(true); rmSync(directory, { recursive: true, force: true }); }
beforeAll(async () => { bundleDirectory = mkdtempSync(join(tmpdir(), 'dbark-sqlite-table-rebuild-build-')); worker = join(bundleDirectory, 'worker.cjs'); await build({ entryPoints: ['src/engine/sqlite/worker.ts'], outfile: worker, bundle: true, packages: 'external', platform: 'node', format: 'cjs', target: 'node22' }); });
afterEach(async context => { const failed = context.task.result?.state === 'fail'; retained ||= failed; vi.useRealTimers(); for (const session of sessions) { if (session.isBusy) await session.cancel(); if (session.isUsable && session.transaction === true) await session.execute('ROLLBACK'); try { await session.close(); } catch { await session.close(); } } sessions.clear(); for (const process of processes.splice(0)) { if (process.child.exitCode === null && process.child.signalCode === null) process.child.kill(); await process.exited; } for (const directory of directories.splice(0)) if (!failed) remove(directory); });
afterAll(() => { if (!retained) remove(bundleDirectory); });
function names(): SqliteTableRebuildNames { const nonce = () => randomUUID().replaceAll('-', ''); return { candidate: '__dbark_rebuild_' + nonce(), ordinal: '__dbark_rebuild_order_' + nonce(), verificationCandidate: '__dbark_rebuild_' + nonce(), verificationOrdinal: '__dbark_rebuild_order_' + nonce() }; }
function fixture(sql = "CREATE TABLE target(id INTEGER PRIMARY KEY AUTOINCREMENT,note TEXT DEFAULT '旧默认',amount BLOB,gen TEXT GENERATED ALWAYS AS(note||':'||id) STORED,UNIQUE(note,id)); CREATE INDEX kept_index ON target(note); CREATE TABLE audit(value TEXT); CREATE VIEW kept_view AS SELECT note,amount FROM target; CREATE TRIGGER kept_trigger AFTER UPDATE ON TARGET BEGIN INSERT INTO audit VALUES('不应触发'); END; CREATE TABLE outside(id INTEGER PRIMARY KEY AUTOINCREMENT,note TEXT); INSERT INTO outside VALUES(88,'外部'); INSERT INTO target(id,note,amount) VALUES(1,'中文🚢',9223372036854775807),(2,NULL,X'00ff'),(9000,'高水位',NULL); DELETE FROM target WHERE id=9000"): SqliteConnectionProfile {
  const directory = mkdtempSync(join(tmpdir(), 'dbark-sqlite-table-rebuild-')); directories.push(directory); const path = join(directory, '原表中文🚢.sqlite'), db = new DatabaseSync(path); try { db.exec(sql); } finally { db.close(); } return { id: '重建连接', name: '合成重建库', group: '', color: '#123456', dialect: 'sqlite', sqlite: { filePath: path, readOnly: false, busyTimeoutMs: 0 } };
}
function disk<T>(profile: SqliteConnectionProfile, action: (db: DatabaseSync) => T): T { const db = new DatabaseSync(profile.sqlite.filePath!); try { return action(db); } finally { db.close(); } }
function schema(profile: SqliteConnectionProfile) { return disk(profile, db => db.prepare('SELECT type,name,tbl_name,rootpage,sql FROM main.sqlite_schema ORDER BY type,name').all()); }
function typed(profile: SqliteConnectionProfile, sql = 'SELECT _rowid_,id,note,typeof(amount),amount,gen FROM main.target ORDER BY _rowid_') { return disk(profile, db => { const statement = db.prepare(sql); statement.setReadBigInts(true); statement.setReturnArrays(true); return statement.all(); }); }
function transport(observe?: (message: SqliteWorkerResponse, forward: () => void, record: ProcessRecord) => void): SqliteProcessTransport {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key, value]) => value !== undefined && !/^DBARK_/i.test(key) && !['NODE_OPTIONS', 'NODE_PATH', 'ELECTRON_RUN_AS_NODE'].includes(key))), child = fork(worker, [], { env, execArgv: [], serialization: 'advanced', stdio: ['ignore', 'pipe', 'pipe', 'ipc'], windowsHide: true }); child.stdout!.resume(); child.stderr!.resume(); const record: ProcessRecord = { child, sent: [], received: [], kills: 0, exited: new Promise<SqliteProcessExit>(yes => child.once('exit', (code, signal) => yes({ code, signal }))) }; processes.push(record);
  return { send: message => { record.sent.push(message); child.send(message, error => { if (error) child.kill(); }); }, onMessage: listener => { const receive = (message: SqliteWorkerResponse) => { record.received.push(message); if (observe) observe(message, () => listener(message), record); else listener(message); }; child.on('message', receive); return () => child.off('message', receive); }, terminate: () => { record.kills++; return child.kill(); }, exited: record.exited };
}
function control(check: () => void = () => {}): SqliteTableRebuildControl { return { check, beginCleanup: () => {}, cleanupFailed: () => {}, beginCommit: () => {} }; }
async function open(profile: SqliteConnectionProfile, rebuild = false, create: () => SqliteProcessTransport = transport) { const options = { path: profile.sqlite.filePath!, readOnly: !rebuild, busyTimeoutMs: profile.sqlite.busyTimeoutMs }, session = await (rebuild ? SqliteDriverSession.openRebuild(create, options) : SqliteDriverSession.open(create, options)); sessions.add(session); return session; }
async function inspect(profile: SqliteConnectionProfile, table = 'target'): Promise<SqliteTableRebuildSnapshot> { const driver = await open(profile), snapshot = await inspectSqliteTableRebuild(driver, profile, table, control()); await driver.close(); return snapshot; }
async function prepare(profile: SqliteConnectionProfile, changes: SqliteTableRebuildChange[] = [{ column: 'note', default: { kind: 'text', value: '新默认' } }], options: { order?: string[]; foreignKeyEdits?: SqliteTableForeignKeyEdit[]; primaryKeyEdit?: SqliteTablePrimaryKeyEdit; uniqueEdits?: SqliteTableUniqueEdit[]; checkEdits?: SqliteTableCheckEdit[]; additions?: SqliteTableRebuildAddition[] } = {}) {
  const snapshot = await inspect(profile), store = new SqliteTableRebuild(), inspection = store.publish(snapshot), catalogue = store.catalogue(inspection.catalogueId), rebuildNames = names(), plan = store.preview(catalogue, changes, rebuildNames, options.order, options.foreignKeyEdits, options.primaryKeyEdit, options.uniqueEdits, options.checkEdits, options.additions), claim = store.claim({ previewId: plan.previewId, confirmation: plan.confirmation, taskId: '重建提交' }); expect(plan.sql).toEqual(buildSqliteTableRebuildPlan(inspection, changes, rebuildNames, options.order, options.foreignKeyEdits, options.primaryKeyEdit, options.uniqueEdits, options.checkEdits, options.additions).sql); return { snapshot, store, inspection, catalogue, plan, claim };
}
async function apply(profile: SqliteConnectionProfile, claim: SqliteTableRebuildClaim, options: { control?: SqliteTableRebuildControl; create?: () => SqliteProcessTransport; record?(fact: SqliteTableRebuildFact): void } = {}) {
  const writer = await open(profile, true, options.create), facts: SqliteTableRebuildFact[] = [], result = await applySqliteTableRebuild(writer, claim, { previewId: claim.id, confirmation: claim.additional ? 'main' : 'main.target', taskId: '重建提交', operationId: randomUUID(), assertCurrent: () => {}, recordRebuildFact: fact => { sqliteTableRebuildFactSchema.parse(fact); if (facts.length) assertSqliteTableRebuildFactTransition(facts.at(-1)!, fact); options.record?.(fact); facts.push(structuredClone(fact)); } }, options.control ?? control()); const parsed = sqliteTableRebuildOutcomeSchema.parse(result); if (writer.isUsable && writer.transaction === false) await writer.close(); return { result: parsed, facts, writer };
}
function noPrivateObjects(profile: SqliteConnectionProfile) { expect(disk(profile, db => db.prepare("SELECT name FROM main.sqlite_schema WHERE name LIKE '__dbark_rebuild_%'").all())).toEqual([]); }

it('多表字段重建同锁预检、整批回滚及单次提交，回执包含实际两表', async () => {
  const profile = fixture(`CREATE TABLE target(id INTEGER PRIMARY KEY AUTOINCREMENT, quantity TEXT DEFAULT '1');
    INSERT INTO target VALUES(91,'2');
    CREATE TABLE detail(id INTEGER PRIMARY KEY, parent_id INTEGER REFERENCES target(id), amount TEXT DEFAULT '0.1');
    INSERT INTO detail VALUES(7,91,'0.1'); CREATE INDEX detail_parent ON detail(parent_id)`);
  async function plan() {
    const store = new SqliteTableRebuild();
    const parent = store.publish(await inspect(profile)), child = store.publish(await inspect(profile, 'detail'));
    const preview = store.previewGroup([{
      catalogue: store.catalogue(parent.catalogueId), names: names(), changes: [{ column: 'quantity', declaredType: 'INTEGER' }],
      additions: [{ name: 'label', declaredType: 'TEXT', nullable: false, default: { kind: 'text', value: '加入' } }],
    }, {
      catalogue: store.catalogue(child.catalogueId), names: names(),
      changes: [{ column: 'amount', declaredType: 'REAL', default: { kind: 'real', value: '0.5' } }],
    }]);
    expect(preview).toMatchObject({ tables: ['target', 'detail'], confirmation: 'main', changedTypes: 2, changedDefaults: 1, addedColumns: 1 });
    return store.claim({ previewId: preview.previewId, confirmation: 'main', taskId: '多表提交' });
  }
  const stale = await plan();
  disk(profile, db => db.exec('CREATE INDEX detail_drift ON detail(amount)'));
  const preflight = await apply(profile, stale);
  expect(preflight.result).toMatchObject({ outcome: 'rolled-back', fact: { tables: ['target', 'detail'], completedStatements: 0 } });
  const before = schema(profile), beforeParent = typed(profile, 'SELECT * FROM target'), beforeChild = typed(profile, 'SELECT * FROM detail');
  const willRollBack = await plan();
  const failed = await apply(profile, willRollBack);
  expect(failed.result).toMatchObject({ outcome: 'rolled-back', fact: { sourceRows: '2', copiedRows: '2', verifiedRows: '1' } });
  expect(failed.result.fact.completedStatements).toBeGreaterThan(willRollBack.compiled.sql.length);
  expect(schema(profile)).toEqual(before);
  expect(typed(profile, 'SELECT * FROM target')).toEqual(beforeParent);
  expect(typed(profile, 'SELECT * FROM detail')).toEqual(beforeChild);
  noPrivateObjects(profile);
  disk(profile, db => db.exec("UPDATE detail SET amount='0.5'"));
  const result = await apply(profile, await plan());
  expect(result.result).toMatchObject({ outcome: 'committed', definitionVerified: true,
    fact: { tables: ['target', 'detail'], sourceRows: '2', copiedRows: '2', verifiedRows: '2' } });
  const tx = processes.at(-1)!.sent.flatMap(message => message.kind === 'execute' && ['BEGIN IMMEDIATE', 'COMMIT', 'ROLLBACK'].includes(message.sql) ? [message.sql] : []);
  expect(tx).toEqual(['BEGIN IMMEDIATE', 'COMMIT']);
  expect(typed(profile, 'SELECT * FROM target')).toEqual([[91n, 2n, '加入']]);
  expect(typed(profile, 'SELECT * FROM detail')).toEqual([[7n, 91n, 0.5]]);
  expect(disk(profile, db => db.prepare('PRAGMA foreign_key_check').all())).toEqual([]);
  noPrivateObjects(profile);
});

it('多表约束重建按定义追踪既有违规，拒绝原编号对应的新增违规', async () => {
  const profile = fixture(`PRAGMA foreign_keys=OFF;
    CREATE TABLE parent(id INTEGER PRIMARY KEY); INSERT INTO parent VALUES(1);
    CREATE TABLE target(id INTEGER PRIMARY KEY); INSERT INTO target VALUES(8);
    CREATE TABLE detail(id TEXT PRIMARY KEY, broken INTEGER, good INTEGER, spare INTEGER,
      CONSTRAINT existing FOREIGN KEY(broken) REFERENCES parent(id), CONSTRAINT removable FOREIGN KEY(good) REFERENCES parent(id)) WITHOUT ROWID;
    INSERT INTO detail VALUES('同一行',99,1,99);`);
  const violations = () => disk(profile, db => db.prepare('PRAGMA foreign_key_check').all());
  expect(violations()).toEqual([{ table: 'detail', rowid: null, parent: 'parent', fkid: 1 }]);
  async function plan(replace: boolean) {
    const store = new SqliteTableRebuild();
    const target = store.publish(await inspect(profile)), detail = store.publish(await inspect(profile, 'detail'));
    const [original, removable] = inspectSqliteTableForeignKeys({ table: 'detail', tableSql: detail.tableSql, columns: detail.columns });
    const edit: SqliteTableForeignKeyEdit = replace ? {
      kind: 'replace', ordinal: original.ordinal, expectedSql: original.sql,
      definition: { name: 'existing', columns: ['spare'], referencedTable: 'parent', referencedColumns: ['id'], onDelete: 'NO ACTION', onUpdate: 'NO ACTION', deferral: 'not-deferrable' },
    } : { kind: 'remove', ordinal: removable.ordinal, expectedSql: removable.sql };
    const preview = store.previewGroup([{
      catalogue: store.catalogue(target.catalogueId), names: names(), changes: [],
      checkEdits: [{ kind: 'add', definition: { location: 'table', name: 'positive', expression: 'id > 0' } }],
    }, {
      catalogue: store.catalogue(detail.catalogueId), names: names(), changes: [], foreignKeyEdits: [edit],
    }]);
    expect(preview).toMatchObject({ tables: ['target', 'detail'], changedChecks: 1, changedForeignKeys: 1 });
    return store.claim({ previewId: preview.previewId, confirmation: 'main', taskId: '联合约束提交' });
  }
  const before = schema(profile);
  const failed = await apply(profile, await plan(true));
  expect(failed.result).toMatchObject({ outcome: 'rolled-back', fact: { verifiedRows: '2', rollbackAcknowledged: true } });
  expect(failed.result.message).toContain(sqliteTableRebuildMessages.foreignRows);
  expect(schema(profile)).toEqual(before);

  const committed = await apply(profile, await plan(false));
  expect(committed.result).toMatchObject({ outcome: 'committed', fact: { verifiedRows: '2', commitAcknowledged: true } });
  expect(violations()).toEqual([{ table: 'detail', rowid: null, parent: 'parent', fkid: 0 }]);
  expect(typed(profile, 'SELECT * FROM detail')).toEqual([['同一行', 99n, 1n, 99n]]);
  noPrivateObjects(profile);
});

it('同步字段排序规则使空子表失去父键时回滚，可同批改为继承字段规则的唯一索引', async () => {
  const profile = fixture(`CREATE TABLE target(id INTEGER PRIMARY KEY, code TEXT);
    CREATE UNIQUE INDEX parent_code ON target(code COLLATE BINARY);
    INSERT INTO target VALUES(1,'Alpha');
    CREATE TABLE child(code TEXT REFERENCES target(code));`);
  const before = schema(profile), changes: SqliteTableRebuildChange[] = [{ column: 'code', collation: 'NOCASE' }];
  const { plan, claim } = await prepare(profile, changes);
  expect(plan.changedCollations).toBe(1);
  const failed = await apply(profile, claim);
  expect(failed.result).toMatchObject({ outcome: 'rolled-back', fact: { verifiedRows: '1', rollbackAcknowledged: true } });
  expect(failed.result.message).toContain(sqliteTableRebuildMessages.foreignUnavailable);
  expect(schema(profile)).toEqual(before);

  const store = new SqliteTableRebuild();
  const inspection = store.publish(await inspect(profile));
  const preview = store.previewGroup([{
    catalogue: store.catalogue(inspection.catalogueId), names: names(), changes,
    indexActions: [{ kind: 'drop', name: 'parent_code' }, { kind: 'create', design: {
      name: 'parent_code', unique: true, keys: [{ kind: 'column', name: 'code', order: 'asc' }],
    } }],
  }]);
  expect(preview).toMatchObject({ changedCollations: 1, indexes: { removed: 1, added: 1 } });
  const committed = await apply(profile, store.claim({
    previewId: preview.previewId, confirmation: preview.confirmation, taskId: '字段排序规则与索引',
  }));
  expect(committed.result).toMatchObject({ outcome: 'committed', definitionVerified: true });
  disk(profile, db => {
    expect(db.prepare('SELECT * FROM target').get()).toEqual({ id: 1, code: 'Alpha' });
    db.exec("INSERT INTO child VALUES('aLpHa')");
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });
  noPrivateObjects(profile);
});

it('WITHOUT ROWID 表同批新增复合主键字段，按真实新键核对列目录和原值', async () => {
  const profile = fixture(`CREATE TABLE target(id INTEGER PRIMARY KEY,note TEXT) WITHOUT ROWID;
    INSERT INTO target VALUES(7,'保留'),(9007199254740993,'大整数');`);
  const snapshot = await inspect(profile), old = inspectSqliteTablePrimaryKey({
    table: 'target', tableSql: snapshot.facts.catalogue.schemaSql, columns: snapshot.facts.columns,
  }).primaryKey!;
  const { claim } = await prepare(profile, [], {
    additions: [{ name: 'tenant', declaredType: 'TEXT', nullable: true, default: { kind: 'text', value: '本地' } }],
    primaryKeyEdit: { kind: 'replace', expectedSql: old.sql, definition: {
      name: 'scoped_pk', location: 'table', autoIncrement: false, conflict: null,
      columns: [{ column: 'tenant', collation: null, order: null }, { column: 'id', collation: null, order: null }],
    } },
  });
  expect((await apply(profile, claim)).result).toMatchObject({ outcome: 'committed', definitionVerified: true, fact: { verifiedRows: '2' } });
  expect(typed(profile, 'SELECT tenant,id,note FROM target ORDER BY id')).toEqual([['本地', 7n, '保留'], ['本地', 9007199254740993n, '大整数']]);
  expect(disk(profile, db => db.prepare('SELECT name,"notnull" AS required,pk FROM pragma_table_xinfo(\'target\') WHERE pk>0 ORDER BY pk').all()))
    .toEqual([{ name: 'tenant', required: 1, pk: 1 }, { name: 'id', required: 1, pk: 2 }]);
  noPrivateObjects(profile);
});

it('同批重建与索引迁移最后核对索引及父键，末步失败撤销所有改动', async () => {
  const profile = fixture(`CREATE TABLE target(id INTEGER PRIMARY KEY, code TEXT, amount TEXT);
    CREATE UNIQUE INDEX parent_key ON target(code);
    INSERT INTO target VALUES(19,'A','0.5'),(20,'B','0.5');
    CREATE TABLE detail(id INTEGER PRIMARY KEY, parent TEXT REFERENCES target(code));
    CREATE INDEX move_index ON detail(parent);
    INSERT INTO detail VALUES(23,'A')`);
  const createIndex = (name: string, column: string, unique = false): SqliteIndexesAction =>
    ({ kind: 'create', design: { name, unique, keys: [{ kind: 'column', name: column, order: 'desc' }] } });
  async function plan(restoreParentKey = true) {
    const store = new SqliteTableRebuild();
    const parent = store.publish(await inspect(profile)), detail = store.publish(await inspect(profile, 'detail'));
    const preview = store.previewGroup([{
      catalogue: store.catalogue(parent.catalogueId), names: names(), changes: [{ column: 'amount', declaredType: 'REAL' }],
      additions: [{ name: 'loaded_at', declaredType: 'TEXT', nullable: false, default: { kind: 'current-timestamp' } }],
      indexActions: [{ kind: 'drop', name: 'parent_key' }, createIndex('parent_key', 'code', restoreParentKey),
        createIndex('move_index', 'loaded_at'), createIndex('amount_unique', 'amount', true)],
    }, {
      catalogue: store.catalogue(detail.catalogueId), names: names(), changes: [], indexActions: [{ kind: 'drop', name: 'move_index' }],
    }]);
    expect(preview).toMatchObject({ tables: ['target', 'detail'], confirmation: 'main', indexes: { added: 3, removed: 2 } });
    expect(preview.sql.slice(0, 2)).toEqual(['DROP INDEX main."parent_key"', 'DROP INDEX main."move_index"']);
    expect(preview.sql.at(-2)).toBe('CREATE INDEX main."move_index" ON "target" ("loaded_at" DESC)');
    return store.claim({ previewId: preview.previewId, confirmation: 'main', taskId: '联合重建' });
  }
  const before = schema(profile);
  const lateConflict = await apply(profile, await plan());
  expect(lateConflict.result).toMatchObject({ outcome: 'rolled-back', fact: { sourceRows: '2', copiedRows: '2', verifiedRows: '2' } });
  expect(lateConflict.result.fact.completedStatements).toBe(lateConflict.result.fact.requestedStatements - 1);
  expect(schema(profile)).toEqual(before);
  expect(typed(profile, 'SELECT amount,typeof(amount) FROM target ORDER BY id')).toEqual([['0.5','text'],['0.5','text']]);
  disk(profile, db => db.exec("UPDATE target SET amount='1.5' WHERE id=20"));
  const brokenParent = await apply(profile, await plan(false));
  expect(brokenParent.result).toMatchObject({ outcome: 'rolled-back', message: expect.stringContaining('无法确认完整外键安全') });
  expect(brokenParent.result.fact.completedStatements).toBe(brokenParent.result.fact.requestedStatements);
  expect(schema(profile)).toEqual(before);
  const committed = await apply(profile, await plan());
  expect(committed.result).toMatchObject({ outcome: 'committed', definitionVerified: true, fact: { tables: ['target', 'detail'] } });
  expect(typed(profile, 'SELECT amount,typeof(amount),length(loaded_at) FROM target ORDER BY id')).toEqual([[0.5,'real',19n],[1.5,'real',19n]]);
  expect(disk(profile, db => db.prepare("SELECT name,tbl_name FROM sqlite_schema WHERE type='index' ORDER BY name").all())).toEqual([
    { name: 'amount_unique', tbl_name: 'target' }, { name: 'move_index', tbl_name: 'target' }, { name: 'parent_key', tbl_name: 'target' },
  ]);
  expect(disk(profile, db => db.prepare('PRAGMA foreign_key_check').all())).toEqual([]);
  expect(typed(profile, 'SELECT id,parent FROM detail')).toEqual([[23n,'A']]);
  noPrivateObjects(profile);
});

it('补建两种生成列会计算目标原行，缺失依赖或存量约束失败时整批撤销', async () => {
  const profile = fixture(`CREATE TABLE target(id INTEGER PRIMARY KEY, qty INTEGER, note TEXT, previous INTEGER AS (qty + 1) STORED,
    CHECK(target.qty IS NULL OR target.qty >= 0)); INSERT INTO target(id,qty,note) VALUES(41,2,'甲'),(42,NULL,'乙')`);
  const generated: SqliteTableRebuildAddition[] = [
    { name: 'extended', declaredType: 'INTEGER', nullable: false, generation: { storage: 'stored', expression: 'qty * pack' } },
    { name: 'label', declaredType: '', nullable: true, generation: { storage: 'virtual', expression: "printf('%s;(%04d)', note, extended)" } },
  ];
  const base: SqliteTableRebuildAddition = { name: 'pack', declaredType: 'INTEGER', nullable: false, default: { kind: 'integer', value: '3' } };
  const changes = [{ column: 'note', notNull: true }], original = schema(profile), select = 'SELECT id,qty,note,previous FROM target ORDER BY id';
  const rows = typed(profile, select);
  await expect(prepare(profile, changes, { additions: [{ name: 'bad', declaredType: 'TEXT', nullable: true,
    generation: { storage: 'stored', expression: 'qty) STORED, extra TEXT AS (note' } }] })).rejects.toThrow();
  const missing = await prepare(profile, changes, { additions: generated });
  expect((await apply(profile, missing.claim)).result).toMatchObject({ outcome: 'rolled-back', fact: { copiedRows: '0' } });
  expect(schema(profile)).toEqual(original);
  const cannotCalculate = await prepare(profile, changes, { additions: [base, ...generated] });
  expect((await apply(profile, cannotCalculate.claim)).result).toMatchObject({ outcome: 'rolled-back', fact: { copiedRows: '0' } });
  expect(schema(profile)).toEqual(original);
  expect(typed(profile, select)).toEqual(rows);
  disk(profile, db => db.exec('UPDATE target SET qty=8 WHERE id=42'));
  const valid = await prepare(profile, changes, { additions: [base, ...generated] });
  expect(valid.plan).toMatchObject({ addedColumns: 3, changedNotNull: 1 });
  expect(valid.plan.sql[0]).toContain('GENERATED ALWAYS AS');
  const result = await apply(profile, valid.claim);
  expect(result.result).toMatchObject({ outcome: 'committed', definitionVerified: true, fact: { sourceRows: '2', verifiedRows: '2' } });
  expect(typed(profile, 'SELECT id,qty,note,previous,pack,extended,label FROM target ORDER BY id')).toEqual([
    [41n, 2n, '甲', 3n, 3n, 6n, '甲;(0006)'], [42n, 8n, '乙', 9n, 3n, 24n, '乙;(0024)'],
  ]);
  expect(disk(profile, db => db.prepare("SELECT name,type,hidden FROM pragma_table_xinfo('target') WHERE hidden > 0 ORDER BY cid").all()))
    .toEqual([{ name: 'previous', type: 'INTEGER', hidden: 3 }, { name: 'extended', type: 'INTEGER', hidden: 3 }, { name: 'label', type: '', hidden: 2 }]);
  disk(profile, db => db.exec('UPDATE target SET qty=7 WHERE id=41'));
  expect(typed(profile, 'SELECT id,extended,label FROM target WHERE id=41')).toEqual([[41n, 21n, '甲;(0021)']]);
  noPrivateObjects(profile);
});

it('已有生成列可在重建事务内修改公式和虚拟/存储方式并重新计算存量数据', async () => {
  const profile = fixture(`CREATE TABLE target(id INTEGER PRIMARY KEY, qty INTEGER, computed INTEGER GENERATED ALWAYS AS (qty * 2) VIRTUAL);
    INSERT INTO target VALUES(1,3),(2,5)`);
  const changes: SqliteTableRebuildChange[] = [{ column: 'computed', generation: {
    declaredType: 'INTEGER', nullable: true, generation: { storage: 'stored', expression: 'qty * 3' },
  } }];
  const before = schema(profile), planned = await prepare(profile, changes);
  expect(planned.plan).toMatchObject({ changedTypes: 0, changedDefaults: 0, changedGenerated: 1 });
  expect(planned.plan.sql.join('\n')).toContain('GENERATED ALWAYS AS');
  expect(planned.plan.sql.join('\n')).toContain('qty * 3');
  expect(planned.plan.sql.join('\n')).toContain('STORED');
  const applied = await apply(profile, planned.claim);
  expect(applied.result).toMatchObject({ outcome: 'committed', definitionVerified: true });
  expect(typed(profile, 'SELECT id,qty,computed FROM target ORDER BY id')).toEqual([[1n, 3n, 9n], [2n, 5n, 15n]]);
  expect(disk(profile, db => db.prepare("SELECT type,hidden FROM pragma_table_xinfo('target') WHERE name='computed'").get())).toEqual({ type: 'INTEGER', hidden: 3 });
  disk(profile, db => db.exec('UPDATE target SET qty=7 WHERE id=1'));
  expect(typed(profile, 'SELECT id,computed FROM target WHERE id=1')).toEqual([[1n, 21n]]);
  expect(schema(profile)).not.toEqual(before);
  noPrivateObjects(profile);
});

it('来源生成列可把目标普通列转换为存储生成列并舍弃旧计算值', async () => {
  const profile = fixture(`CREATE TABLE target(id INTEGER PRIMARY KEY, qty INTEGER, computed INTEGER);
    INSERT INTO target VALUES(1,3,900),(2,5,901)`);
  const changes: SqliteTableRebuildChange[] = [{ column: 'computed', generation: {
    declaredType: 'INTEGER', nullable: true, generation: { storage: 'stored', expression: 'qty * 3' },
  } }];
  const planned = await prepare(profile, changes);
  expect(planned.plan).toMatchObject({ changedGenerated: 1 });
  expect((await apply(profile, planned.claim)).result).toMatchObject({ outcome: 'committed', definitionVerified: true });
  expect(typed(profile, 'SELECT id,qty,computed FROM target ORDER BY id')).toEqual([[1n, 3n, 9n], [2n, 5n, 15n]]);
  expect(disk(profile, db => db.prepare("SELECT hidden FROM pragma_table_xinfo('target') WHERE name='computed'").get())).toEqual({ hidden: 3 });
  noPrivateObjects(profile);
});

it('来源普通列可把目标生成列转换为普通列并保留目标原计算值', async () => {
  const profile = fixture(`CREATE TABLE target(id INTEGER PRIMARY KEY, qty INTEGER, computed INTEGER GENERATED ALWAYS AS (qty * 2) STORED);
    INSERT INTO target(id,qty) VALUES(1,3),(2,5)`);
  const changes: SqliteTableRebuildChange[] = [{ column: 'computed', ordinary: {
    declaredType: 'INTEGER', nullable: true, default: { kind: 'none' },
  } }];
  const planned = await prepare(profile, changes);
  expect(planned.plan).toMatchObject({ changedGenerated: 1 });
  expect(planned.plan.sql.join('\n')).not.toContain('GENERATED ALWAYS AS');
  expect((await apply(profile, planned.claim)).result).toMatchObject({ outcome: 'committed', definitionVerified: true });
  expect(typed(profile, 'SELECT id,qty,computed FROM target ORDER BY id')).toEqual([[1n, 3n, 6n], [2n, 5n, 10n]]);
  expect(disk(profile, db => db.prepare("SELECT type,hidden FROM pragma_table_xinfo('target') WHERE name='computed'").get())).toEqual({ type: 'INTEGER', hidden: 0 });
  disk(profile, db => db.exec('UPDATE target SET qty=7 WHERE id=1'));
  expect(typed(profile, 'SELECT id,computed FROM target WHERE id=1')).toEqual([[1n, 6n]]);
  noPrivateObjects(profile);
});

it('联合删列使用明确的删除确认，通配符视图变化回滚，移除依赖后保留原主键和其余数据', async () => {
  const profile = fixture(`CREATE TABLE target(id TEXT PRIMARY KEY, surplus TEXT, count TEXT, payload BLOB) WITHOUT ROWID;
    CREATE INDEX keep_payload ON target(payload);
    CREATE VIEW exposed AS SELECT * FROM target;
    INSERT INTO target VALUES('A','应保留到提交','2',X'00FF'),('B','不提前删除','99',X'01')`);
  async function prepareDrop(confirm = true) {
    const store = new SqliteTableRebuild();
    const inspection = store.publish(await inspect(profile));
    const preview = store.previewGroup([{ catalogue: store.catalogue(inspection.catalogueId), names: names(),
      changes: [{ column: 'count', declaredType: 'INTEGER' }], dropColumns: ['surplus'] }]);
    expect(preview).toMatchObject({ confirmation: '删除 main.target', removedColumns: 1, changedTypes: 1 });
    expect(preview.sql.at(-1)).toBe('ALTER TABLE main."target" DROP COLUMN "surplus"');
    return { preview, claim: store.claim({ previewId: preview.previewId, taskId: randomUUID(),
      confirmation: confirm ? preview.confirmation : 'main.target' }) };
  }
  const before = schema(profile), values = typed(profile, 'SELECT * FROM target ORDER BY id');
  const unconfirmed = await apply(profile, (await prepareDrop(false)).claim);
  expect(unconfirmed.result).toMatchObject({ outcome: 'not-sent', fact: { removedColumns: 1, completedStatements: 0 } });
  expect(processes.at(-1)!.sent.some(frame => frame.kind === 'execute' && frame.sql === 'BEGIN IMMEDIATE')).toBe(false);
  const withView = await prepareDrop(), failed = await apply(profile, withView.claim);
  expect(failed.result).toMatchObject({ outcome: 'rolled-back', message: expect.stringContaining('原视图的输出列'),
    fact: { removedColumns: 1, completedStatements: withView.preview.sql.length, verifiedRows: '2' } });
  expect(schema(profile)).toEqual(before);
  expect(typed(profile, 'SELECT * FROM target ORDER BY id')).toEqual(values);
  disk(profile, db => db.exec('DROP VIEW exposed; CREATE VIEW exposed AS SELECT id,payload FROM target'));
  const ready = await prepareDrop(), saved = await apply(profile, ready.claim);
  expect(saved.result).toMatchObject({ outcome: 'committed', definitionVerified: true,
    fact: { removedColumns: 1, completedStatements: ready.preview.sql.length, verifiedRows: '2' } });
  expect(typed(profile, 'SELECT id,count,hex(payload) FROM target ORDER BY id')).toEqual([['A', 2n, '00FF'], ['B', 99n, '01']]);
  expect(disk(profile, db => db.prepare('SELECT name FROM pragma_table_xinfo(\'target\') ORDER BY cid').all()))
    .toEqual([{ name: 'id' }, { name: 'count' }, { name: 'payload' }]);
  expect(schema(profile).find(object => object.name === 'keep_payload')?.sql).toBe('CREATE INDEX keep_payload ON target(payload)');
  noPrivateObjects(profile);
});

it('字段重建联合补建空表会复核只读来源及最终父键，失败后保持原结构和数据', async () => {
  const target = fixture("CREATE TABLE target(id INTEGER PRIMARY KEY, code TEXT); INSERT INTO target VALUES(19,'2')");
  const source = { ...fixture(`CREATE TABLE source_parent(id INTEGER PRIMARY KEY, code INTEGER UNIQUE);
    CREATE TABLE source_child(id INTEGER PRIMARY KEY, code INTEGER REFERENCES source_parent(code));
    INSERT INTO source_parent VALUES(77,2); INSERT INTO source_child VALUES(88,2)`), id: '补建来源' };
  const profiles = new Map([target, source].map(profile => [profile.id, profile]));
  const resolveProfile = (id: string) => profiles.get(id);
  const tasks = new Map<string, TaskRecord>(), epoch = {};
  const runtime = new SqliteRuntime({ resolveProfile, createTransport: transport, emit: () => {} });
  const owner = { owner: { document: {}, contents: new EventEmitter() } } as ColumnsInvocation;
  const main = new SqliteTableRebuildMain({
    assert(value) { if (value !== owner) throw Error('其他文档'); }, same: (left, right) => left === right,
    revision: () => 1, epoch: () => epoch, available: () => {}, closing: () => false, profile: resolveProfile,
    request: (command, input) => runtime.request(command, input), task: id => tasks.get(id), replace: task => tasks.set(task.id, task),
    save: () => {}, event: () => {},
  });
  const before = schema(target);
  try {
    const inspected = await main.request(owner, 'sqlite.tableRebuild.inspect', { connectionId: target.id, database: 'main',
      table: 'target', taskId: randomUUID() }) as Awaited<ReturnType<typeof prepare>>['inspection'];
    const preview = async (unique: boolean) => await main.request(owner, 'sqlite.tableRebuild.preview', {
      catalogueId: inspected.catalogueId, taskId: randomUUID(), changes: [{ column: 'code', declaredType: 'INTEGER' }],
      create: { sourceConnectionId: source.id, source: 'source_child', name: 'target_child', mode: 'structure',
        parentTables: [{ source: 'source_parent', target: 'target' }] },
      ...(unique ? { indexActions: [{ kind: 'create', design: { name: 'key_code', unique: true, keys: [{ kind: 'column', name: 'code', order: 'asc' }] } }] } : {}),
    }) as Awaited<ReturnType<typeof prepare>>['plan'];
    const commit = async (plan: Awaited<ReturnType<typeof preview>>) => await main.request(owner, 'sqlite.tableRebuild.apply', {
      previewId: plan.previewId, confirmation: 'main', taskId: randomUUID(),
    }) as Awaited<ReturnType<typeof apply>>['result'];
    const stale = await preview(true);
    expect(stale).toMatchObject({ confirmation: 'main', createdTables: ['target_child'], createdStatements: 1 });
    expect(stale.sql.at(-1)).toContain('REFERENCES "target"(code)');
    disk(source, db => db.exec('CREATE INDEX source_drift ON source_child(code)'));
    expect(await commit(stale)).toMatchObject({ outcome: 'rolled-back', fact: { completedStatements: 0 } });
    expect(schema(target)).toEqual(before);
    const missingKey = await preview(false), rejected = await commit(missingKey);
    expect(rejected).toMatchObject({ outcome: 'rolled-back', fact: { createdTables: ['target_child'],
      completedStatements: missingKey.sql.length, rollbackAcknowledged: true } });
    expect(schema(target)).toEqual(before);
    expect(typed(target, 'SELECT * FROM target')).toEqual([[19n, '2']]);
    const ready = await preview(true), saved = await commit(ready);
    expect(saved).toMatchObject({ outcome: 'committed', definitionVerified: true, fact: { createdTables: ['target_child'],
      createdStatements: 2, completedStatements: ready.sql.length, sourceRows: '1', verifiedRows: '1' } });
    const frames = processes.at(-1)!.sent;
    expect(frames.filter(frame => frame.kind === 'execute' && ['BEGIN IMMEDIATE', 'COMMIT', 'ROLLBACK'].includes(frame.sql)))
      .toMatchObject([{ sql: 'BEGIN IMMEDIATE' }, { sql: 'COMMIT' }]);
    expect(typed(target, 'SELECT * FROM target')).toEqual([[19n, 2n]]);
    expect(typed(target, 'SELECT * FROM target_child')).toEqual([]);
    disk(target, db => {
      db.exec('INSERT INTO target_child VALUES(1,2)');
      expect(() => db.exec('INSERT INTO target_child VALUES(2,3)')).toThrow(/FOREIGN KEY/);
    });
    expect(typed(source, 'SELECT * FROM source_child')).toEqual([[88n, 2n]]);
    noPrivateObjects(target);
  } finally { await main.drain(); await runtime.close(); }
});

it('联合触发器同步需原风险确认，最后编译失败会恢复字段、索引及旧触发器', async () => {
  const profile = fixture(`CREATE TABLE target(id INTEGER PRIMARY KEY, qty TEXT);
    INSERT INTO target VALUES(19,'2');
    CREATE INDEX qty_old ON target(qty);
    CREATE TABLE audit(message TEXT);
    CREATE TABLE peer(id INTEGER PRIMARY KEY);
    CREATE TRIGGER trace AFTER UPDATE OF qty ON target BEGIN INSERT INTO audit VALUES('旧:' || NEW.qty); END;
    CREATE TRIGGER remove_trace AFTER DELETE ON peer BEGIN INSERT INTO audit VALUES('待移除'); END`);
  async function plan(dependency: string, acknowledge = true) {
    const store = new SqliteTableRebuild();
    const target = store.publish(await inspect(profile)), peer = store.publish(await inspect(profile, 'peer'));
    const preview = store.previewGroup([{
      catalogue: store.catalogue(target.catalogueId), names: names(), changes: [{ column: 'qty', declaredType: 'INTEGER' }],
      additions: [{ name: 'loaded_at', declaredType: 'TEXT', nullable: false, default: { kind: 'current-timestamp' } }],
      indexActions: [{ kind: 'drop', name: 'qty_old' }, { kind: 'create', design: {
        name: 'loaded_index', unique: false, keys: [{ kind: 'column', name: 'loaded_at', order: 'desc' }],
      } }],
      triggerActions: [{ name: 'trace', action: 'replace',
        sql: `CREATE TRIGGER trace AFTER UPDATE OF loaded_at ON target WHEN NEW.loaded_at IS NOT NULL
          BEGIN INSERT INTO ${dependency} VALUES(NEW.loaded_at || ':' || NEW.qty); END` }],
    }, {
      catalogue: store.catalogue(peer.catalogueId), names: names(), changes: [],
      triggerActions: [{ name: 'remove_trace', action: 'drop' }],
    }]);
    expect(preview.tables).toEqual(['target', 'peer']);
    expect(preview.requiredAcknowledgements).toEqual(['definition-effects', 'native-validation', 'dependent-objects', 'drop-object']);
    expect(preview.sql.slice(0, 3)).toEqual(['DROP TRIGGER main."trace"', 'DROP TRIGGER main."remove_trace"', 'DROP INDEX main."qty_old"']);
    expect(preview.sql.at(-2)).toBe('CREATE INDEX main."loaded_index" ON "target" ("loaded_at" DESC)');
    expect(preview.sql.at(-1)).toContain('AFTER UPDATE OF loaded_at ON target');
    return store.claim({ previewId: preview.previewId, confirmation: 'main', taskId: '重建提交',
      ...(acknowledge ? { acknowledgements: preview.requiredAcknowledgements } : {}) });
  }
  const before = schema(profile);
  const incomplete = await apply(profile, await plan('audit', false));
  expect(incomplete.result).toMatchObject({ outcome: 'not-sent', fact: { completedStatements: 0 } });
  expect(processes.at(-1)!.sent.some(message => message.kind === 'execute' && message.sql === 'BEGIN IMMEDIATE')).toBe(false);
  const failed = await apply(profile, await plan('missing_audit'));
  expect(failed.result).toMatchObject({ outcome: 'rolled-back', message: expect.stringContaining('触发器无法按最终结构编译') });
  expect(failed.result.fact.completedStatements).toBe(failed.result.fact.requestedStatements);
  expect(schema(profile)).toEqual(before);
  expect(typed(profile, 'SELECT id,qty FROM target')).toEqual([[19n,'2']]);
  expect(typed(profile, 'SELECT message FROM audit')).toEqual([]);
  const success = await apply(profile, await plan('audit'));
  expect(success.result).toMatchObject({ outcome: 'committed', definitionVerified: true, fact: { triggers: [
    { name: 'trace', table: 'target', action: 'replace' }, { name: 'remove_trace', table: 'peer', action: 'drop' },
  ] } });
  expect(typed(profile, 'SELECT id,qty,length(loaded_at) FROM target')).toEqual([[19n,2n,19n]]);
  expect(typed(profile, 'SELECT message FROM audit')).toEqual([]);
  disk(profile, db => db.exec("UPDATE target SET loaded_at='实际触发' WHERE id=19"));
  expect(typed(profile, 'SELECT message FROM audit')).toEqual([['实际触发:2']]);
  expect(schema(profile).some(object => object.name === 'remove_trace')).toBe(false);
  noPrivateObjects(profile);
});

it('新增字段与类型和默认值同步共用重建事务，保留原行身份及限定检查', async () => {
  const profile = fixture(`CREATE TABLE target(note TEXT DEFAULT '0.1', payload BLOB,
    CONSTRAINT kept_check CHECK(target.note IS NOT NULL));
    CREATE INDEX kept_index ON target(note);
    INSERT INTO target(_rowid_,note,payload) VALUES(91,'0.1',X'00ff')`);
  const changes: SqliteTableRebuildChange[] = [
    { column: 'note', declaredType: 'REAL', default: { kind: 'real', value: '0.5' } },
    { column: 'payload', notNull: true },
  ];
  const additions: SqliteTableCreateColumn[] = [
    { name: '_rowid_', declaredType: 'INTEGER', nullable: false, default: { kind: 'integer', value: '9223372036854775807' } },
    { name: 'installed_at', declaredType: 'TEXT', nullable: false, default: { kind: 'current-timestamp' } },
  ];
  const before = schema(profile), original = typed(profile, 'SELECT rowid,note,payload FROM target');
  const failed = await prepare(profile, changes, { additions });
  expect(failed.plan).toMatchObject({ addedColumns: 2, changedTypes: 1, changedDefaults: 1, changedNotNull: 1 });
  expect(schema(profile)).toEqual(before);
  expect((await apply(profile, failed.claim)).result.outcome).toBe('rolled-back');
  expect(schema(profile)).toEqual(before);
  expect(typed(profile, 'SELECT rowid,note,payload FROM target')).toEqual(original);
  disk(profile, db => db.exec("UPDATE target SET note='0.5'"));
  const valid = await prepare(profile, changes, { additions });
  expect((await apply(profile, valid.claim)).result).toMatchObject({ outcome: 'committed', definitionVerified: true });
  expect(typed(profile, 'SELECT rowid,note,hex(payload),_rowid_,installed_at FROM target')).toEqual([
    [91n, 0.5, '00FF', 9223372036854775807n, expect.stringMatching(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/)],
  ]);
  expect(schema(profile).find(object => object.name === 'kept_index')?.sql).toBe(before.find(object => object.name === 'kept_index')?.sql);
  expect(schema(profile).find(object => object.name === 'target')?.sql).toContain('CONSTRAINT kept_check CHECK(target.note IS NOT NULL)');
  expect(disk(profile, db => db.prepare("SELECT \"notnull\" AS required FROM pragma_table_xinfo('target') WHERE name='payload'").get()))
    .toEqual({ required: 1 });
  noPrivateObjects(profile);
});

describe('SQLite显式NOT NULL独立事务与原值保护', () => {
  /** 正常收尾必须来自原worker退出回执，不能依赖通用夹具的强制清理。 */
  afterEach(async () => { for (const process of processes) { expect(await process.exited).toEqual({ code: 0, signal: null }); expect(process.kills).toBe(0); } });
  it.each([true, false])('真实Main→Runtime→worker能力链，旧值全部非空=%s且任务不保存原值', async valid => {
    const profile = fixture(`CREATE TABLE target(id INTEGER PRIMARY KEY,note TEXT DEFAULT 'PRIVATE_NN_DEFAULT');INSERT INTO target VALUES(1,'PRIVATE_NN_ROW'),(2,${valid ? "'另一行'" : 'NULL'})`), before = typed(profile, 'SELECT rowid,* FROM target'), oldSchema = schema(profile), tasks = new Map<string, TaskRecord>(), saved: TaskRecord[] = [], epoch = {};
    const emit = (event: TaskEvent) => { const task = tasks.get(event.taskId); if (task) { const next = { ...task, status: event.status, progress: event.progress, message: event.message }; tasks.set(next.id, next); saved.push(structuredClone(next)); } };
    const runtime = new SqliteRuntime({ resolveProfile: id => id === profile.id ? profile : undefined, createTransport: transport, emit }), owner = { owner: { document: {}, contents: new EventEmitter() } } as ColumnsInvocation;
    const main = new SqliteTableRebuildMain({ assert(value) { if (value !== owner) throw Error('其他文档'); }, same: (left, right) => left === right, revision: () => 1, epoch: () => epoch, available: () => {}, closing: () => false, profile: id => id === profile.id ? profile : undefined, request: (command, input) => runtime.request(command, input), task: id => tasks.get(id), replace: task => tasks.set(task.id, task), save: task => { saved.push(structuredClone(task)); }, event: emit });
    try {
      const inspection = await main.request(owner, 'sqlite.tableRebuild.inspect', { connectionId: profile.id, database: 'main', table: 'target', taskId: 'nn-inspect' }) as Awaited<ReturnType<typeof prepare>>['inspection'];
      const preview = await main.request(owner, 'sqlite.tableRebuild.preview', { catalogueId: inspection.catalogueId, changes: [{ column: 'note', notNull: true }], taskId: 'nn-preview' }) as Awaited<ReturnType<typeof prepare>>['plan'];
      expect(preview).toMatchObject({ changedNotNull: 1, changedTypes: 0, changedDefaults: 0 }); expect(schema(profile)).toEqual(oldSchema);
      expect(processes.flatMap(process => process.sent).some(message => message.kind === 'execute' && /^(CREATE|DROP|ALTER|INSERT|UPDATE|DELETE|COMMIT)\b/i.test(message.sql))).toBe(false);
      const result = await main.request(owner, 'sqlite.tableRebuild.apply', { previewId: preview.previewId, confirmation: preview.confirmation, taskId: 'nn-apply' }) as Awaited<ReturnType<typeof apply>>['result'];
      expect(result).toMatchObject({ outcome: valid ? 'committed' : 'rolled-back', fact: { commitAcknowledged: valid, rollbackAcknowledged: !valid, sourceRows: '2', copiedRows: valid ? '2' : '0', verifiedRows: valid ? '2' : '0' } });
      expect(typed(profile, 'SELECT rowid,* FROM target')).toEqual(before); if (!valid) expect(schema(profile)).toEqual(oldSchema);
      if (valid) disk(profile, db => { expect(() => db.exec('INSERT INTO target VALUES(3,NULL)')).toThrow(/NOT NULL/); expect(db.prepare('PRAGMA table_xinfo(target)').all()[1].notnull).toBe(1); });
      for (const secret of ['PRIVATE_NN_ROW', 'PRIVATE_NN_DEFAULT', 'CREATE TABLE', profile.sqlite.filePath!]) expect(JSON.stringify(saved)).not.toContain(secret);
      noPrivateObjects(profile);
    } finally { await main.drain(); await runtime.close(); }
  });
  it('同批移除重复具名NOT NULL、给另一字段添加，保留NULL声明、默认值、生成列、索引和序列', async () => {
    const profile = fixture("CREATE TABLE target(id INTEGER PRIMARY KEY AUTOINCREMENT,note TEXT CONSTRAINT keep_null NULL ON CONFLICT IGNORE CONSTRAINT nn1 NOT NULL ON CONFLICT FAIL CONSTRAINT nn2 NOT NULL,amount BLOB DEFAULT X'01',gen TEXT GENERATED ALWAYS AS(note||':'||id) STORED,UNIQUE(note,id));CREATE INDEX kept_index ON target(note);CREATE TABLE audit(value TEXT);CREATE VIEW kept_view AS SELECT note,amount FROM target;CREATE TRIGGER kept_trigger AFTER UPDATE ON target BEGIN INSERT INTO audit VALUES('不应触发');END;INSERT INTO target(id,note,amount) VALUES(1,'中文🚢',9223372036854775807),(2,'另一行',X'00ff'),(9000,'水位',X'01');DELETE FROM target WHERE id=9000"), before = typed(profile), { claim, plan } = await prepare(profile, [{ column: 'note', notNull: false }, { column: 'amount', notNull: true }]);
    expect(plan.changedNotNull).toBe(2); expect((await apply(profile, claim)).result).toMatchObject({ outcome: 'committed', definitionVerified: true }); expect(typed(profile)).toEqual(before); expect(processes.flatMap(process => process.sent).filter(message => message.kind === 'rebuildCompare')).toHaveLength(4);
    disk(profile, db => { const sql = String(db.prepare("SELECT sql FROM sqlite_schema WHERE name='target'").get()!.sql); expect(sql).toContain('CONSTRAINT keep_null NULL ON CONFLICT IGNORE'); expect(sql).not.toContain('nn1'); expect(sql).not.toContain('nn2'); expect(db.prepare('SELECT * FROM audit').all()).toEqual([]); const view = db.prepare('SELECT * FROM kept_view'); view.setReadBigInts(true); expect(view.all()).toHaveLength(2); expect(db.prepare("SELECT seq FROM sqlite_sequence WHERE name='target'").get()!.seq).toBe(9000); db.exec('BEGIN;INSERT INTO target(note,amount) VALUES(NULL,5)'); expect(() => db.exec("INSERT INTO target(note,amount) VALUES('x',NULL)")).toThrow(/NOT NULL/); db.exec('ROLLBACK'); }); noPrivateObjects(profile);
  });
  it('添加NOT NULL不能用DEFAULT代填旧NULL，必须由OR ABORT整批拒绝', async () => {
    const profile = fixture(`CREATE TABLE target(id INTEGER PRIMARY KEY,note TEXT DEFAULT '代填');INSERT INTO target VALUES(1,'原'),(2,NULL)`), before = typed(profile, 'SELECT rowid,* FROM target'), oldSchema = schema(profile), { claim } = await prepare(profile, [{ column: 'note', notNull: true }]);
    expect(claim.compiled.candidate.candidateSql).toContain('NOT NULL'); const result = (await apply(profile, claim)).result;
    expect(result).toMatchObject({ outcome: 'rolled-back', fact: { completedStatements: 2, copiedRows: '0', verifiedRows: '0', rollbackAcknowledged: true } }); expect(schema(profile)).toEqual(oldSchema); expect(typed(profile, 'SELECT rowid,* FROM target')).toEqual(before); noPrivateObjects(profile);
  });
  it.each(['IGNORE', 'REPLACE'])('已有显式NOT NULL ON CONFLICT %s及默认值完整保留，未来写入仍遵循原策略', async policy => {
    const profile = fixture(`CREATE TABLE target(id INTEGER PRIMARY KEY,note TEXT CONSTRAINT nn NOT NULL ON CONFLICT ${policy} DEFAULT '代填');INSERT INTO target VALUES(1,'原'),(2,'另一行')`), before = typed(profile, 'SELECT rowid,* FROM target'), { claim } = await prepare(profile, [{ column: 'note', notNull: true }]);
    expect((await apply(profile, claim)).result.outcome).toBe('committed'); expect(typed(profile, 'SELECT rowid,* FROM target')).toEqual(before);
    disk(profile, db => { expect(String(db.prepare("SELECT sql FROM sqlite_schema WHERE name='target'").get()!.sql)).toContain('CONSTRAINT nn NOT NULL ON CONFLICT ' + policy + " DEFAULT '代填'"); db.exec('BEGIN;INSERT INTO target VALUES(3,NULL)'); expect(db.prepare('SELECT note FROM target WHERE id=3').all()).toEqual(policy === 'IGNORE' ? [] : [{ note: '代填' }]); db.exec('ROLLBACK'); }); noPrivateObjects(profile);
  });
  it.each(['VIRTUAL', 'STORED'])('生成列%s含旧NULL时添加NOT NULL真实拒绝并恢复原目录', async kind => {
    const profile = fixture(`CREATE TABLE target(id INTEGER PRIMARY KEY,note TEXT,gen TEXT GENERATED ALWAYS AS(note) ${kind});INSERT INTO target(id,note) VALUES(1,'原'),(2,NULL)`), oldSchema = schema(profile), before = typed(profile, 'SELECT rowid,* FROM target'), { claim } = await prepare(profile, [{ column: 'gen', notNull: true }]);
    expect((await apply(profile, claim)).result.outcome).toBe('rolled-back'); expect(schema(profile)).toEqual(oldSchema); expect(typed(profile, 'SELECT rowid,* FROM target')).toEqual(before); noPrivateObjects(profile);
  });
  it.each(['', ' STRICT', ' WITHOUT ROWID'])('移除显式声明保留%s主键隐含规则，最终native元数据准确', async suffix => {
    const profile = fixture(`CREATE TABLE target(id TEXT NOT NULL PRIMARY KEY,note TEXT);`.replace(');', ')' + suffix + ';') + "INSERT INTO target VALUES('a','原'),('b',NULL)"), before = typed(profile, 'SELECT * FROM target ORDER BY id'), { claim } = await prepare(profile, [{ column: 'id', notNull: false }]);
    expect((await apply(profile, claim)).result.outcome).toBe('committed'); expect(typed(profile, 'SELECT * FROM target ORDER BY id')).toEqual(before);
    disk(profile, db => { expect(db.prepare('PRAGMA table_xinfo(target)').all()[0].notnull).toBe(suffix ? 1 : 0); db.exec('BEGIN'); if (suffix) expect(() => db.exec("INSERT INTO target VALUES(NULL,'新')")).toThrow(/NOT NULL/); else db.exec("INSERT INTO target VALUES(NULL,'新')"); db.exec('ROLLBACK'); }); noPrivateObjects(profile);
  });
  it.each([true, false])('INTEGER主键显式NOT NULL=%s不改变NULL输入生成ROWID的原生行为', async notNull => {
    const profile = fixture(`CREATE TABLE target(id INTEGER PRIMARY KEY${notNull ? '' : ' NOT NULL'},note TEXT);INSERT INTO target VALUES(1,'原'),(2,NULL)`), before = typed(profile, 'SELECT rowid,* FROM target'), { claim } = await prepare(profile, [{ column: 'id', notNull }]);
    expect((await apply(profile, claim)).result.outcome).toBe('committed'); expect(typed(profile, 'SELECT rowid,* FROM target')).toEqual(before); disk(profile, db => { expect(db.prepare('PRAGMA table_xinfo(target)').all()[0].notnull).toBe(notNull ? 1 : 0); db.exec('BEGIN;INSERT INTO target VALUES(NULL,\'新\')'); expect(db.prepare("SELECT id FROM target WHERE note='新'").get()!.id).toBe(3); db.exec('ROLLBACK'); }); noPrivateObjects(profile);
  });
  it.each(['patch', 'count', 'sql'] as const)('领取后篡改NOT NULL %s在BEGIN前拒绝，不自动重放', async kind => {
    const profile = fixture(), oldSchema = schema(profile), before = typed(profile), { claim } = await prepare(profile, [{ column: 'note', notNull: false }]);
    if (kind === 'patch') claim.changes[0].notNull = true; else if (kind === 'count') claim.compiled.changedNotNull = 2; else claim.compiled.sql[0] += ' ';
    expect((await apply(profile, claim)).result.outcome).toBe('not-sent'); expect(processes.flatMap(process => process.sent).some(message => message.kind === 'execute' && message.sql === 'BEGIN IMMEDIATE')).toBe(false); expect(schema(profile)).toEqual(oldSchema); expect(typed(profile)).toEqual(before); noPrivateObjects(profile);
  });
  it('只读连接允许显式NOT NULL设计预览但拒绝写入', async () => {
    const profile = fixture(); profile.sqlite.readOnly = true; const oldSchema = schema(profile), { claim, plan } = await prepare(profile, [{ column: 'note', notNull: true }]); expect(plan.changedNotNull).toBe(1); expect((await apply(profile, claim)).result.outcome).toBe('not-sent'); expect(schema(profile)).toEqual(oldSchema); noPrivateObjects(profile);
  });
});

describe('SQLite已有CHECK独立事务与限定引用保护', () => {
  const check = (expression = 'main.target.id>0', patch: { name?: string; location?: 'table' } | { name?: string; location: 'column'; column: string } = {}): SqliteTableCheckDefinition => patch.location === 'column' ? { location: 'column', column: patch.column, name: patch.name ?? 'changed_check', expression } : { location: 'table', name: patch.name ?? 'changed_check', expression };
  /** 每轮只从真实worker读取原声明；编辑必须绑定准确序号和原SQL。 */
  async function originals(profile: SqliteConnectionProfile) { const snapshot = await inspect(profile); return inspectSqliteTableChecks({ table: 'target', tableSql: snapshot.facts.catalogue.schemaSql, columns: snapshot.facts.columns }); }
  /** 新专项清理前必须观察全部原worker正常退出，不能以旧夹具terminate兜底计作通过。 */
  afterEach(async () => { for (const process of processes) { expect(await process.exited).toEqual({ code: 0, signal: null }); expect(process.kills).toBe(0); } });
  it.each([true, false])('真实Main→Runtime→worker检查约束能力链，全部行有效=%s且任务不保存表达式', async valid => {
    const profile = fixture(`CREATE TABLE target(id INTEGER PRIMARY KEY,note TEXT); INSERT INTO target VALUES(1,'PRIVATE_CHECK_ROW'),(2,${valid ? 'NULL' : "'x'"})`), before = typed(profile, 'SELECT rowid,* FROM target'), oldSchema = schema(profile), tasks = new Map<string, TaskRecord>(), saved: TaskRecord[] = [], epoch = {};
    const emit = (event: TaskEvent) => { const task = tasks.get(event.taskId); if (task) { const next = { ...task, status: event.status, progress: event.progress, message: event.message }; tasks.set(next.id, next); saved.push(structuredClone(next)); } };
    const runtime = new SqliteRuntime({ resolveProfile: id => id === profile.id ? profile : undefined, createTransport: transport, emit }), owner = { owner: { document: {}, contents: new EventEmitter() } } as ColumnsInvocation;
    const main = new SqliteTableRebuildMain({ assert(value) { if (value !== owner) throw Error('其他文档'); }, same: (left, right) => left === right, revision: () => 1, epoch: () => epoch, available: () => {}, closing: () => false, profile: id => id === profile.id ? profile : undefined, request: (command, input) => runtime.request(command, input), task: id => tasks.get(id), replace: task => tasks.set(task.id, task), save: task => { saved.push(structuredClone(task)); }, event: emit });
    try {
      const inspected = await main.request(owner, 'sqlite.tableRebuild.inspect', { connectionId: profile.id, database: 'main', table: 'target', taskId: 'c-inspect' }) as Awaited<ReturnType<typeof prepare>>['inspection'];
      const expression = 'length(target.note)>5', preview = await main.request(owner, 'sqlite.tableRebuild.preview', { catalogueId: inspected.catalogueId, changes: [], checkEdits: [{ kind: 'add', definition: check(expression, { name: 'PRIVATE_CHECK_NAME' }) }], taskId: 'c-preview' }) as Awaited<ReturnType<typeof prepare>>['plan'];
      expect(preview).toMatchObject({ changedChecks: 1, changedTypes: 0, changedDefaults: 0 }); expect(schema(profile)).toEqual(oldSchema); expect(preview.sql.some(sql => sql.startsWith('ALTER TABLE main.'))).toBe(false);
      expect(processes.flatMap(process => process.sent).some(message => message.kind === 'execute' && /^(?:CREATE|DROP|ALTER|INSERT|UPDATE|DELETE|COMMIT)\b/i.test(message.sql))).toBe(false);
      const result = await main.request(owner, 'sqlite.tableRebuild.apply', { previewId: preview.previewId, confirmation: preview.confirmation, taskId: 'c-apply' }) as Awaited<ReturnType<typeof apply>>['result'];
      expect(result).toMatchObject({ outcome: valid ? 'committed' : 'rolled-back', fact: { commitAcknowledged: valid, rollbackAcknowledged: !valid } }); expect(typed(profile, 'SELECT rowid,* FROM target')).toEqual(before); if (!valid) expect(schema(profile)).toEqual(oldSchema);
      const summaries = JSON.stringify(saved); for (const literal of ['PRIVATE_CHECK_NAME', 'PRIVATE_CHECK_ROW', expression, 'CONSTRAINT', profile.sqlite.filePath!]) expect(summaries).not.toContain(literal); expect(tasks.get('c-apply')?.status).toBe(valid ? 'completed' : 'failed'); noPrivateObjects(profile);
    } finally { await main.drain(); await runtime.close(); }
  });
  it.each(['autoincrement', 'rowid', 'without-rowid', 'strict'] as const)('%s CHECK提交核四次真实比较、完整值、依赖和原序列', async kind => {
    const wr = kind === 'without-rowid', profile = kind === 'autoincrement' ? fixture() : fixture('CREATE TABLE target(id INTEGER' + (kind === 'strict' ? ' PRIMARY KEY' : '') + ',note TEXT NOT NULL,amount BLOB,gen TEXT AS(note||\':\'||id) STORED,CHECK(target.id>0)' + (wr ? ',PRIMARY KEY(id,note)' : '') + ')' + (wr ? ' WITHOUT ROWID' : kind === 'strict' ? ' STRICT' : '') + "; CREATE INDEX kept_index ON target(note); CREATE TABLE audit(value TEXT); CREATE TRIGGER kept_trigger AFTER INSERT ON target BEGIN INSERT INTO audit VALUES('不应触发'); END; CREATE VIEW kept_view AS SELECT note,gen FROM target; INSERT INTO target(id,note,amount) VALUES(9007199254740993,'中文',X'00FF80'),(9007199254740995,'另一行',NULL);DELETE FROM audit");
    const query = wr ? 'SELECT id,note,typeof(amount),amount,gen FROM target ORDER BY id,note' : 'SELECT _rowid_,id,note,typeof(amount),amount,gen FROM target ORDER BY _rowid_', before = typed(profile, query), sequence = kind === 'autoincrement' ? typed(profile, 'SELECT rowid,name,seq FROM sqlite_sequence ORDER BY rowid') : undefined;
    const { claim, plan } = await prepare(profile, [], { checkEdits: [{ kind: 'add', definition: check('main.target.id>0 AND (target.note IS NULL OR length(target.gen)>0)') }] }); expect(plan.changedChecks).toBe(1); expect(claim.compiled.checkCopy).toBeDefined();
    const { result } = await apply(profile, claim); expect(result).toMatchObject({ outcome: 'committed', definitionVerified: true }); expect(typed(profile, query)).toEqual(before); if (sequence) expect(typed(profile, 'SELECT rowid,name,seq FROM sqlite_sequence ORDER BY rowid')).toEqual(sequence); expect(processes.flatMap(process => process.sent).filter(message => message.kind === 'rebuildCompare')).toHaveLength(4);
    disk(profile, db => { expect(db.prepare('SELECT * FROM audit').all()).toEqual([]); const view = db.prepare('SELECT * FROM kept_view'); view.setReadBigInts(true); expect(view.all()).toHaveLength(2); expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]); expect(db.prepare('PRAGMA integrity_check').all()).toEqual([{ integrity_check: 'ok' }]); expect(String(db.prepare("SELECT sql FROM sqlite_schema WHERE name='target'").get()!.sql)).toContain('main.target.id>0'); }); noPrivateObjects(profile);
  });
  it('原限定CHECK仅修改默认值也用原名路线，保留NULL检查语义且不伪造检查编辑数', async () => {
    const profile = fixture('CREATE TABLE target(id INTEGER PRIMARY KEY,note TEXT CHECK(target.note IS NULL OR length(target.note)>0));INSERT INTO target VALUES(1,NULL),(2,\'原\')'), before = typed(profile, 'SELECT rowid,* FROM target'), { claim, plan } = await prepare(profile);
    expect(plan.changedChecks).toBeUndefined(); expect(claim.compiled.checkCopy).toBeDefined(); expect((await apply(profile, claim)).result.outcome).toBe('committed'); expect(typed(profile, 'SELECT rowid,* FROM target')).toEqual(before); expect((await originals(profile))[0].expression).toBe('target.note IS NULL OR length(target.note)>0'); noPrivateObjects(profile);
  });
  it('准确增改删保留未选CHECK，原文绑定和未来写入均由native验证', async () => {
    const profile = fixture('CREATE TABLE target(id INTEGER PRIMARY KEY CONSTRAINT positive CHECK(target.id>0),note TEXT,CONSTRAINT must_note CHECK(note IS NOT NULL),CHECK(id<10));INSERT INTO target VALUES(1,\'原\'),(2,\'另一行\')'), source = await originals(profile), before = typed(profile, 'SELECT * FROM target');
    const { claim, plan } = await prepare(profile, [], { checkEdits: [{ kind: 'replace', ordinal: source[0].ordinal, expectedSql: source[0].sql, definition: check('main.target.id>=0', { location: 'column', column: 'id' }) }, { kind: 'remove', ordinal: source[1].ordinal, expectedSql: source[1].sql }, { kind: 'add', definition: check('target.note IS NULL OR length(target.note)>0', { name: 'note_nonempty' }) }] });
    expect(plan.changedChecks).toBe(3); expect((await apply(profile, claim)).result.outcome).toBe('committed'); expect(typed(profile, 'SELECT * FROM target')).toEqual(before); expect((await originals(profile)).some(value => value.sql === source[2].sql)).toBe(true);
    disk(profile, db => { db.exec('INSERT INTO target VALUES(0,NULL)'); expect(() => db.exec('INSERT INTO target VALUES(11,NULL)')).toThrow(/CHECK/); expect(() => db.exec('INSERT INTO target VALUES(3,\'\')')).toThrow(/CHECK/); }); noPrivateObjects(profile);
  });
  it.each([false, true])('历史坏行只有明确删除旧CHECK才可保留，删除=%s', async remove => {
    const profile = fixture('PRAGMA ignore_check_constraints=ON;CREATE TABLE target(id INTEGER PRIMARY KEY CHECK(main.target.id>0),note TEXT);INSERT INTO target VALUES(-1,\'原坏行\');PRAGMA ignore_check_constraints=OFF'), source = await originals(profile), before = typed(profile, 'SELECT * FROM target'), oldSchema = schema(profile), { claim } = await prepare(profile, remove ? [] : [{ column: 'note', default: { kind: 'none' } }], remove ? { checkEdits: [{ kind: 'remove', ordinal: 0, expectedSql: source[0].sql }] } : {});
    expect((await apply(profile, claim)).result.outcome).toBe(remove ? 'committed' : 'rolled-back'); expect(typed(profile, 'SELECT * FROM target')).toEqual(before); if (!remove) expect(schema(profile)).toEqual(oldSchema); noPrivateObjects(profile);
  });
  it('最终原名CHECK在原表已删除后真实拒绝，完整ROLLBACK恢复原schema与行', async () => {
    const profile = fixture('CREATE TABLE target(id INTEGER PRIMARY KEY,note TEXT);INSERT INTO target VALUES(1,\'原\'),(2,\'另一行\')'), before = typed(profile, 'SELECT * FROM target'), oldSchema = schema(profile), { claim } = await prepare(profile, [], { checkEdits: [{ kind: 'add', definition: check('main.target.id>0 AND total_changes()<4') }] });
    const { result } = await apply(profile, claim); expect(result).toMatchObject({ outcome: 'rolled-back', definitionVerified: false, fact: { sourceRows: '2', copiedRows: '2', verifiedRows: '2', rollbackAcknowledged: true, completedStatements: claim.compiled.steps.findIndex(step => step.role === 'final-copy') } }); expect(typed(profile, 'SELECT * FROM target')).toEqual(before); expect(schema(profile)).toEqual(oldSchema); expect(processes.flatMap(process => process.sent).filter(message => message.kind === 'rebuildCompare')).toHaveLength(3); noPrivateObjects(profile);
  });
  it.each(['unknown_check_function(note)', '(SELECT 1)'])('native拒绝不支持表达式%s后整批回滚，不把词法通过当语义通过', async expression => {
    const profile = fixture(), oldSchema = schema(profile), before = typed(profile), { claim } = await prepare(profile, [], { checkEdits: [{ kind: 'add', definition: check(expression) }] }); expect((await apply(profile, claim)).result.outcome).toBe('rolled-back'); expect(schema(profile)).toEqual(oldSchema); expect(typed(profile)).toEqual(before); noPrivateObjects(profile);
  });
  it.each(['patch', 'private-sql', 'final-sql', 'count'] as const)('领取后篡改%s不能发送BEGIN或任何写入', async kind => {
    const profile = fixture(), oldSchema = schema(profile), before = typed(profile), { claim } = await prepare(profile, [], { checkEdits: [{ kind: 'add', definition: check() }] });
    if (kind === 'patch' && claim.checkEdits![0].kind === 'add') claim.checkEdits![0].definition.expression = '1'; else if (kind === 'private-sql') claim.compiled.checkCopy!.privateSql += ' '; else if (kind === 'final-sql') claim.compiled.checkCopy!.finalSql += ' '; else claim.compiled.changedChecks = 2;
    expect((await apply(profile, claim)).result.outcome).toBe('not-sent'); expect(processes.flatMap(process => process.sent).some(message => message.kind === 'execute' && message.sql === 'BEGIN IMMEDIATE')).toBe(false); expect(schema(profile)).toEqual(oldSchema); expect(typed(profile)).toEqual(before); noPrivateObjects(profile);
  });
  it('只读源可预览CHECK但不能写入', async () => {
    const profile = fixture(); profile.sqlite.readOnly = true; const oldSchema = schema(profile), { claim, plan } = await prepare(profile, [], { checkEdits: [{ kind: 'add', definition: check() }] }); expect(plan.changedChecks).toBe(1); expect((await apply(profile, claim)).result.outcome).toBe('not-sent'); expect(schema(profile)).toEqual(oldSchema); noPrivateObjects(profile);
  });
  it('最终原名CREATE真实ACK后取消仍回滚，不发送最终复制或COMMIT', async () => {
    const profile = fixture(), oldSchema = schema(profile), before = typed(profile), { claim } = await prepare(profile, [], { checkEdits: [{ kind: 'add', definition: check() }] }), finalCreate = claim.compiled.steps.find(step => step.role === 'final-create')!;
    const cancel = control(() => { for (const process of processes) { const request = process.sent.find(message => message.kind === 'execute' && message.sql === finalCreate.sql); if (request && process.received.some(message => message.kind === 'statementEnd' && message.id === request.id)) throw Error('用户取消最终复制'); } });
    const { result } = await apply(profile, claim, { control: cancel }); expect(result).toMatchObject({ outcome: 'rolled-back', fact: { rollbackAcknowledged: true, commitMayHaveBeenSent: false } }); expect(processes.flatMap(process => process.sent).some(message => message.kind === 'execute' && message.sql === claim.compiled.steps.find(step => step.role === 'final-copy')!.sql)).toBe(false); expect(schema(profile)).toEqual(oldSchema); expect(typed(profile)).toEqual(before); noPrivateObjects(profile);
  });
  it('native最终CREATE被替换为弱检查时，在最终复制前按完整SQL拒绝并回滚', async () => {
    const profile = fixture(), oldSchema = schema(profile), before = typed(profile), { claim } = await prepare(profile, [], { checkEdits: [{ kind: 'add', definition: check() }] }), finalCreate = claim.compiled.steps.find(step => step.role === 'final-create')!; let changed = 0;
    const create = () => { const base = transport(); return { ...base, send: (message: SqliteWorkerRequest) => { if (message.kind === 'execute' && message.sql === finalCreate.sql) { changed++; const sql = message.sql.replace('CHECK (\nmain.target.id>0\n)', 'CHECK (\n1\n)'); expect(sql).not.toBe(message.sql); base.send({ ...message, sql }); } else base.send(message); } }; };
    expect((await apply(profile, claim, { create })).result.outcome).toBe('rolled-back'); expect(changed).toBe(1); expect(processes.flatMap(process => process.sent).some(message => message.kind === 'execute' && message.sql === claim.compiled.steps.find(step => step.role === 'final-copy')!.sql)).toBe(false); expect(schema(profile)).toEqual(oldSchema); expect(typed(profile)).toEqual(before); noPrivateObjects(profile);
  });
  it('writer实际检查开启状态不是0时在任何计划语句前回滚，不相信普通连接的预检', async () => {
    const profile = fixture(), oldSchema = schema(profile), { claim } = await prepare(profile, [], { checkEdits: [{ kind: 'add', definition: check() }] }); let changed = 0;
    const create = () => transport((message, forward, record) => { if (message.kind === 'batch' && record.sent.some(request => request.kind === 'execute' && request.id === message.id && request.sql === 'PRAGMA main.ignore_check_constraints')) { message.rows = [[{ type: 'integer', value: '1' }]]; changed++; } forward(); });
    expect((await apply(profile, claim, { create })).result).toMatchObject({ outcome: 'rolled-back', fact: { completedStatements: 0, rollbackAcknowledged: true } }); expect(changed).toBe(1); expect(schema(profile)).toEqual(oldSchema); noPrivateObjects(profile);
  });
  it('私有writer也只有CHECK状态读取权限，所有setter零statement拒绝', async () => {
    const profile = fixture(), writer = await open(profile, true); await writer.execute('PRAGMA main.ignore_check_constraints');
    for (const sql of ['PRAGMA ignore_check_constraints=ON', 'PRAGMA ignore_check_constraints(OFF)', 'EXPLAIN PRAGMA main.ignore_check_constraints=1']) await expect(writer.execute(sql)).rejects.toMatchObject({ completedStatements: 0, sessionClosed: false });
    const request = processes.at(-1)!.sent.find(message => message.kind === 'execute' && message.sql === 'PRAGMA main.ignore_check_constraints')!, values = processes.at(-1)!.received.filter(message => message.kind === 'batch' && message.id === request.id); expect(values).toHaveLength(1); expect(values[0]).toMatchObject({ rows: [[{ type: 'integer', value: '0' }]] }); await writer.close(); noPrivateObjects(profile);
  });
  it('原名重建保留selfFK、入出外键、视图及触发器，复制和DROP不触发级联或审计', async () => {
    const profile = fixture("PRAGMA foreign_keys=ON;CREATE TABLE parent(id INTEGER PRIMARY KEY);INSERT INTO parent VALUES(7);CREATE TABLE target(id INTEGER PRIMARY KEY,pid INTEGER REFERENCES parent(id),self_id INTEGER REFERENCES target(id) ON DELETE CASCADE,note TEXT CHECK(target.id>0));INSERT INTO target VALUES(1,7,NULL,'父'),(2,7,1,'子');CREATE TABLE incoming(id REFERENCES target(id) ON DELETE CASCADE);INSERT INTO incoming VALUES(1);CREATE VIEW kept_view AS SELECT t.id,p.id AS pid FROM target t JOIN parent p ON p.id=t.pid;CREATE TABLE audit(value TEXT);CREATE TRIGGER kept_insert AFTER INSERT ON target BEGIN INSERT INTO audit VALUES('新增');END;CREATE TRIGGER kept_delete AFTER DELETE ON target BEGIN INSERT INTO audit VALUES('删除');END;CREATE INDEX kept_index ON target(note)"), before = typed(profile, 'SELECT * FROM target ORDER BY id'), incoming = typed(profile, 'SELECT * FROM incoming'), { claim } = await prepare(profile, [], { checkEdits: [{ kind: 'add', definition: check('main.target.pid=7') }] });
    expect((await apply(profile, claim)).result.outcome).toBe('committed'); expect(typed(profile, 'SELECT * FROM target ORDER BY id')).toEqual(before); expect(typed(profile, 'SELECT * FROM incoming')).toEqual(incoming);
    disk(profile, db => { db.exec('PRAGMA foreign_keys=ON'); expect(db.prepare('SELECT * FROM audit').all()).toEqual([]); expect(db.prepare('SELECT * FROM kept_view').all()).toHaveLength(2); db.exec('BEGIN;DELETE FROM target WHERE id=1'); expect(db.prepare('SELECT * FROM target').all()).toEqual([]); expect(db.prepare('SELECT * FROM incoming').all()).toEqual([]); expect(db.prepare('SELECT * FROM audit').all()).toHaveLength(2); db.exec('ROLLBACK'); expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]); }); noPrivateObjects(profile);
  });
  it('四类约束循环换名、实际重排和启用自增共同提交，完整父键和新序列均核验', async () => {
    const profile = fixture("PRAGMA foreign_keys=ON;CREATE TABLE parent(id INTEGER PRIMARY KEY);INSERT INTO parent VALUES(7);CREATE TABLE target(id INTEGER CONSTRAINT old_p PRIMARY KEY CONSTRAINT old_c CHECK(main.target.id>0),pid INTEGER CONSTRAINT old_f REFERENCES parent(id),note TEXT CONSTRAINT old_u UNIQUE);INSERT INTO target VALUES(1,7,'原'),(2,7,'另一行');CREATE TABLE incoming(id REFERENCES target(id));INSERT INTO incoming VALUES(1)"), snapshot = await inspect(profile), source = { table: 'target', tableSql: snapshot.facts.catalogue.schemaSql, columns: snapshot.facts.columns }, pk = inspectSqliteTablePrimaryKey(source).primaryKey!, fk = inspectSqliteTableForeignKeys(source)[0], unique = inspectSqliteTableUniques(source)[0], oldCheck = inspectSqliteTableChecks(source)[0], before = typed(profile, 'SELECT id,pid,note FROM target ORDER BY id');
    const { claim } = await prepare(profile, [{ column: 'pid', default: { kind: 'integer', value: '7' } }], { order: ['note', 'pid', 'id'], primaryKeyEdit: { kind: 'replace', expectedSql: pk.sql, definition: { name: 'old_f', location: 'column', columns: [{ column: 'id', collation: null, order: null }], conflict: null, autoIncrement: true } }, foreignKeyEdits: [{ kind: 'replace', ordinal: 0, expectedSql: fk.sql, definition: { name: 'old_u', columns: ['pid'], referencedTable: 'parent', referencedColumns: ['id'], onUpdate: 'CASCADE', onDelete: 'RESTRICT', deferral: 'deferred' } }], uniqueEdits: [{ kind: 'replace', ordinal: 0, expectedSql: unique.sql, definition: { name: 'old_c', location: 'table', columns: [{ column: 'note', collation: null, order: 'DESC' }], conflict: null } }], checkEdits: [{ kind: 'replace', ordinal: 0, expectedSql: oldCheck.sql, definition: check('main.target.id>=0', { name: 'old_p' }) }] });
    expect((await apply(profile, claim)).result).toMatchObject({ outcome: 'committed', definitionVerified: true }); expect(typed(profile, 'SELECT id,pid,note FROM target ORDER BY id')).toEqual(before); expect(typed(profile, "SELECT name,seq FROM sqlite_sequence WHERE name='target'")).toEqual([['target', 2n]]); disk(profile, db => { expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]); expect(db.prepare('PRAGMA integrity_check').all()).toEqual([{ integrity_check: 'ok' }]); expect(db.prepare('PRAGMA table_xinfo(target)').all().map(column => column.name)).toEqual(['note', 'pid', 'id']); }); noPrivateObjects(profile);
  });
});

describe('SQLite已有UNIQUE独立事务与父键保护', () => {
  const unique = (patch: Partial<SqliteTableUniqueDefinition> = {}): SqliteTableUniqueDefinition => ({ name: 'changed_unique', location: 'table', columns: [{ column: 'note', collation: null, order: null }], conflict: null, ...patch });
  /** 声明仍从真实只读worker目录定位，不能用测试硬编码自动索引编号。 */
  async function originals(profile: SqliteConnectionProfile) { const snapshot = await inspect(profile); return inspectSqliteTableUniques({ table: 'target', tableSql: snapshot.facts.catalogue.schemaSql, columns: snapshot.facts.columns }); }
  /** 每个原worker须在清理夹具前正常退出；不以terminate兜底冒充资源释放。 */
  afterEach(async () => { for (const process of processes) { expect(await process.exited).toEqual({ code: 0, signal: null }); expect(process.kills).toBe(0); } });
  it.each([true, false])('真实Main→Runtime→worker唯一约束能力链，重复值有效=%s并保持任务隐私', async valid => {
    const profile = fixture(`CREATE TABLE target(id INTEGER PRIMARY KEY,note TEXT); INSERT INTO target VALUES(1,'PRIVATE_UNIQUE_ROW'),(2,'${valid ? '另一行' : 'PRIVATE_UNIQUE_ROW'}')`), before = typed(profile, 'SELECT rowid,* FROM target'), oldSchema = schema(profile), tasks = new Map<string, TaskRecord>(), saved: TaskRecord[] = [], epoch = {};
    const emit = (event: TaskEvent) => { const task = tasks.get(event.taskId); if (task) { const next = { ...task, status: event.status, progress: event.progress, message: event.message }; tasks.set(next.id, next); saved.push(structuredClone(next)); } };
    const runtime = new SqliteRuntime({ resolveProfile: id => id === profile.id ? profile : undefined, createTransport: transport, emit }), owner = { owner: { document: {}, contents: new EventEmitter() } } as ColumnsInvocation;
    const main = new SqliteTableRebuildMain({ assert(value) { if (value !== owner) throw Error('其他文档'); }, same: (left, right) => left === right, revision: () => 1, epoch: () => epoch, available: () => {}, closing: () => false, profile: id => id === profile.id ? profile : undefined,
      request: (command, input) => runtime.request(command, input), task: id => tasks.get(id), replace: task => tasks.set(task.id, task), save: task => { saved.push(structuredClone(task)); }, event: emit });
    try {
      const inspected = await main.request(owner, 'sqlite.tableRebuild.inspect', { connectionId: profile.id, database: 'main', table: 'target', taskId: 'u-inspect' }) as Awaited<ReturnType<typeof prepare>>['inspection'];
      const preview = await main.request(owner, 'sqlite.tableRebuild.preview', { catalogueId: inspected.catalogueId, changes: [], uniqueEdits: [{ kind: 'add', definition: unique({ name: 'PRIVATE_UNIQUE_NAME' }) }], taskId: 'u-preview' }) as Awaited<ReturnType<typeof prepare>>['plan'];
      expect(preview.changedUniques).toBe(1); expect(schema(profile)).toEqual(oldSchema); expect(preview.warnings.join(' ')).toContain('INSERT OR ABORT');
      const result = await main.request(owner, 'sqlite.tableRebuild.apply', { previewId: preview.previewId, confirmation: preview.confirmation, taskId: 'u-apply' }) as Awaited<ReturnType<typeof apply>>['result'];
      expect(result).toMatchObject({ outcome: valid ? 'committed' : 'rolled-back', fact: { commitAcknowledged: valid, rollbackAcknowledged: !valid } }); expect(typed(profile, 'SELECT rowid,* FROM target')).toEqual(before); if (!valid) expect(schema(profile)).toEqual(oldSchema);
      const summaries = JSON.stringify(saved); for (const literal of ['PRIVATE_UNIQUE_NAME', 'PRIVATE_UNIQUE_ROW', 'CONSTRAINT', profile.sqlite.filePath!]) expect(summaries).not.toContain(literal); expect(tasks.get('u-apply')?.status).toBe(valid ? 'completed' : 'failed'); noPrivateObjects(profile);
    } finally { await main.drain(); await runtime.close(); }
  });
  it('只新增UNIQUE仍核全量原值、四次比较、生成列、显式索引及原自增水位', async () => {
    const profile = fixture(), before = typed(profile), sequences = typed(profile, 'SELECT rowid,name,seq FROM sqlite_sequence ORDER BY rowid'), { claim, plan } = await prepare(profile, [], { uniqueEdits: [{ kind: 'add', definition: unique({ columns: [{ column: 'note', collation: 'NOCASE', order: 'DESC' }] }) }] });
    expect(plan).toMatchObject({ changedTypes: 0, changedDefaults: 0, changedUniques: 1 }); const { result } = await apply(profile, claim); expect(result).toMatchObject({ outcome: 'committed', definitionVerified: true }); expect(typed(profile)).toEqual(before); expect(typed(profile, 'SELECT rowid,name,seq FROM sqlite_sequence ORDER BY rowid')).toEqual(sequences); expect(processes.flatMap(process => process.sent).filter(message => message.kind === 'rebuildCompare')).toHaveLength(4); noPrivateObjects(profile);
    disk(profile, db => { expect(db.prepare('SELECT * FROM audit').all()).toEqual([]); expect(db.prepare('SELECT sql FROM sqlite_schema WHERE name=\'kept_index\'').get()!.sql).toBe('CREATE INDEX kept_index ON target(note)'); });
  });
  it.each(['IGNORE', 'REPLACE'] as const)('UNIQUE ON CONFLICT %s不能让复制跳行或覆盖，完整原库回滚', async conflict => {
    const profile = fixture("CREATE TABLE target(id INTEGER PRIMARY KEY,note TEXT);INSERT INTO target VALUES(1,'相同'),(2,'相同')"), before = typed(profile, 'SELECT * FROM target'), oldSchema = schema(profile), { claim } = await prepare(profile, [], { uniqueEdits: [{ kind: 'add', definition: unique({ conflict }) }] });
    const { result } = await apply(profile, claim); expect(result).toMatchObject({ outcome: 'rolled-back', definitionVerified: false, fact: { completedStatements: 2, sourceRows: '2', copiedRows: '0', rollbackAcknowledged: true } }); expect(typed(profile, 'SELECT * FROM target')).toEqual(before); expect(schema(profile)).toEqual(oldSchema); noPrivateObjects(profile);
  });
  it.each(['VIRTUAL', 'STORED'])('已有%s生成字段可以新增UNIQUE，保持真实生成值与全部数据', async storage => {
    const profile = fixture(`CREATE TABLE target(id INTEGER PRIMARY KEY,note TEXT,gen TEXT AS(lower(note)) ${storage});INSERT INTO target VALUES(1,'A'),(2,'B')`), before = typed(profile, 'SELECT * FROM target'), { claim } = await prepare(profile, [], { uniqueEdits: [{ kind: 'add', definition: unique({ location: 'column', columns: [{ column: 'gen', collation: null, order: null }] }) }] });
    expect((await apply(profile, claim)).result.outcome).toBe('committed'); expect(typed(profile, 'SELECT * FROM target')).toEqual(before); disk(profile, db => { db.exec('BEGIN'); expect(() => db.exec("INSERT INTO target(id,note) VALUES(3,'a')")).toThrow(/UNIQUE/); db.exec('ROLLBACK'); }); noPrivateObjects(profile);
  });
  it.each([false, true])('重复UNIQUE合并自动索引后移除全部=%s，不依赖旧自动索引名称和条数', async all => {
    const profile = fixture("CREATE TABLE target(id INTEGER PRIMARY KEY,note TEXT CONSTRAINT same UNIQUE CONSTRAINT same UNIQUE);INSERT INTO target VALUES(1,'原')"), before = typed(profile, 'SELECT * FROM target'), keys = await originals(profile), uniqueEdits = (all ? keys : keys.slice(1)).map(key => ({ kind: 'remove' as const, ordinal: key.ordinal, expectedSql: key.sql })), { claim } = await prepare(profile, [], { uniqueEdits });
    expect((await apply(profile, claim)).result.outcome).toBe('committed'); expect(typed(profile, 'SELECT * FROM target')).toEqual(before); disk(profile, db => { const rows = db.prepare('PRAGMA index_list(target)').all(); expect(rows.filter(row => row.origin === 'u')).toHaveLength(all ? 0 : 1); db.exec('BEGIN'); if (all) db.exec("INSERT INTO target VALUES(2,'原')"); else expect(() => db.exec("INSERT INTO target VALUES(2,'原')")).toThrow(/UNIQUE/); db.exec('ROLLBACK'); }); noPrivateObjects(profile);
  });
  it('WR主键／复合UNIQUE及生成列真实重排可同批，原PK身份和精确值保持', async () => {
    const profile = fixture("CREATE TABLE target(id INTEGER,note TEXT,amount,gen TEXT AS(note||'🚢') STORED,PRIMARY KEY(note,id),UNIQUE(id)) WITHOUT ROWID;INSERT INTO target(id,note,amount) VALUES(1,'a',9223372036854775807),(2,'b',X'00ff');CREATE INDEX kept ON target(amount)"), before = typed(profile, 'SELECT id,note,amount,gen FROM target ORDER BY note,id'), key = (await originals(profile))[0];
    const { claim } = await prepare(profile, [{ column: 'amount', default: { kind: 'blob', value: '00ff' } }], { order: ['gen', 'amount', 'note', 'id'], uniqueEdits: [{ kind: 'replace', ordinal: key.ordinal, expectedSql: key.sql, definition: unique({ columns: [{ column: 'id', collation: null, order: 'DESC' }, { column: 'gen', collation: 'NOCASE', order: 'ASC' }] }) }] });
    expect((await apply(profile, claim)).result.outcome).toBe('committed'); expect(typed(profile, 'SELECT id,note,amount,gen FROM target ORDER BY note,id')).toEqual(before); expect(disk(profile, db => db.prepare('PRAGMA table_xinfo(target)').all().map(row => row.name))).toEqual(['gen', 'amount', 'note', 'id']); noPrivateObjects(profile);
  });
  it.each([false, true])('WR冗余UNIQUE在PK之前被native合并，移除=%s仍核对真实主键和显式索引', async removing => {
    const profile = fixture("CREATE TABLE target(id INTEGER,note TEXT,amount,UNIQUE(note DESC,id),PRIMARY KEY(note ASC,id)) WITHOUT ROWID;INSERT INTO target VALUES(1,'a',X'00ff'),(2,'b',9223372036854775807);CREATE INDEX kept ON target(amount)"), before = typed(profile, 'SELECT id,note,amount FROM target ORDER BY note,id'), key = (await originals(profile))[0];
    const edit: SqliteTableUniqueEdit = removing ? { kind: 'remove', ordinal: key.ordinal, expectedSql: key.sql } : { kind: 'replace', ordinal: key.ordinal, expectedSql: key.sql, definition: unique({ columns: [{ column: 'note', collation: null, order: 'DESC' }, { column: 'id', collation: null, order: null }] }) };
    const { claim } = await prepare(profile, [], { uniqueEdits: [edit] }), { result } = await apply(profile, claim); expect(result.outcome).toBe('committed'); expect(typed(profile, 'SELECT id,note,amount FROM target ORDER BY note,id')).toEqual(before); disk(profile, db => { expect(db.prepare('PRAGMA integrity_check').all()).toEqual([{ integrity_check: 'ok' }]); expect(db.prepare('SELECT sql FROM sqlite_schema WHERE name=\'kept\'').get()!.sql).toBe('CREATE INDEX kept ON target(amount)'); }); noPrivateObjects(profile);
  });
  it('主键／外键／唯一约束名称循环互换与字段默认值、实际重排共同核对最终定义', async () => {
    const profile = fixture("CREATE TABLE parent(id INTEGER PRIMARY KEY);INSERT INTO parent VALUES(7);CREATE TABLE target(id INTEGER CONSTRAINT old_pk PRIMARY KEY,pid INTEGER CONSTRAINT old_fk REFERENCES parent(id),note TEXT CONSTRAINT old_u UNIQUE);INSERT INTO target VALUES(1,7,'原');CREATE TABLE incoming(id REFERENCES target(id));INSERT INTO incoming VALUES(1)"), snapshot = await inspect(profile), source = { table: 'target', tableSql: snapshot.facts.catalogue.schemaSql, columns: snapshot.facts.columns }, pk = inspectSqliteTablePrimaryKey(source).primaryKey!, fk = inspectSqliteTableForeignKeys(source)[0], key = inspectSqliteTableUniques(source)[0], before = typed(profile, 'SELECT * FROM target');
    const { claim } = await prepare(profile, [{ column: 'pid', default: { kind: 'integer', value: '7' } }], { order: ['note', 'pid', 'id'], primaryKeyEdit: { kind: 'replace', expectedSql: pk.sql, definition: { name: 'old_fk', location: 'column', columns: [{ column: 'id', collation: null, order: null }], conflict: null, autoIncrement: false } }, foreignKeyEdits: [{ kind: 'replace', ordinal: fk.ordinal, expectedSql: fk.sql, definition: { name: 'old_u', columns: ['pid'], referencedTable: 'parent', referencedColumns: ['id'], onUpdate: 'CASCADE', onDelete: 'RESTRICT', deferral: 'deferred' } }], uniqueEdits: [{ kind: 'replace', ordinal: key.ordinal, expectedSql: key.sql, definition: unique({ name: 'old_pk' }) }] });
    expect((await apply(profile, claim)).result.outcome).toBe('committed'); expect(typed(profile, 'SELECT id,pid,note FROM target')).toEqual(before); disk(profile, db => { expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]); const sql = db.prepare('SELECT sql FROM sqlite_schema WHERE name=\'target\'').get()!.sql; expect(sql).toContain('CONSTRAINT "old_fk" PRIMARY KEY'); expect(sql).toContain('CONSTRAINT "old_u" FOREIGN KEY'); expect(sql).toContain('CONSTRAINT "old_pk" UNIQUE'); }); noPrivateObjects(profile);
  });
  it.each([true, false])('移除外键父唯一键时已有可靠替代索引=%s，空子表同样检查失效', async alternative => {
    const profile = fixture("CREATE TABLE target(id INTEGER PRIMARY KEY,note TEXT UNIQUE);INSERT INTO target VALUES(1,'原');CREATE TABLE child(note REFERENCES target(note));" + (alternative ? 'CREATE UNIQUE INDEX alternative_key ON target(note)' : '')), before = typed(profile, 'SELECT * FROM target'), oldSchema = schema(profile), key = (await originals(profile))[0], { claim } = await prepare(profile, [], { uniqueEdits: [{ kind: 'remove', ordinal: key.ordinal, expectedSql: key.sql }] });
    const { result } = await apply(profile, claim); expect(result).toMatchObject({ outcome: alternative ? 'committed' : 'rolled-back', fact: { commitAcknowledged: alternative, rollbackAcknowledged: !alternative } }); expect(typed(profile, 'SELECT * FROM target')).toEqual(before); if (!alternative) { expect(schema(profile)).toEqual(oldSchema); expect(result.message).toContain(sqliteTableRebuildMessages.foreignUnavailable); } noPrivateObjects(profile);
  });
  it('父UNIQUE的排序规则改变使空子表关系失效，完整原表和定义回滚', async () => {
    const profile = fixture("CREATE TABLE target(id INTEGER PRIMARY KEY,note TEXT UNIQUE);INSERT INTO target VALUES(1,'原');CREATE TABLE child(note REFERENCES target(note))"), oldSchema = schema(profile), before = typed(profile, 'SELECT * FROM target'), key = (await originals(profile))[0], { claim } = await prepare(profile, [], { uniqueEdits: [{ kind: 'replace', ordinal: key.ordinal, expectedSql: key.sql, definition: unique({ columns: [{ column: 'note', collation: 'NOCASE', order: null }] }) }] });
    expect((await apply(profile, claim)).result.outcome).toBe('rolled-back'); expect(schema(profile)).toEqual(oldSchema); expect(typed(profile, 'SELECT * FROM target')).toEqual(before); noPrivateObjects(profile);
  });
  it('原外键违规不能授权新的唯一性方案，即使原违规未新增也回滚', async () => {
    const profile = fixture("PRAGMA foreign_keys=OFF;CREATE TABLE parent(id INTEGER PRIMARY KEY);CREATE TABLE target(id INTEGER PRIMARY KEY,note TEXT,pid INTEGER REFERENCES parent(id));INSERT INTO target VALUES(1,'原',99)"), oldSchema = schema(profile), before = typed(profile, 'SELECT * FROM target'), { claim } = await prepare(profile, [], { uniqueEdits: [{ kind: 'add', definition: unique() }] });
    expect((await apply(profile, claim)).result.outcome).toBe('rolled-back'); expect(schema(profile)).toEqual(oldSchema); expect(typed(profile, 'SELECT * FROM target')).toEqual(before); noPrivateObjects(profile);
  });
  it('已领取UNIQUE补丁被改动时写事务未发送，不能沿旧编译计划写入', async () => {
    const profile = fixture("CREATE TABLE target(id INTEGER PRIMARY KEY,note TEXT);INSERT INTO target VALUES(1,'原')"), oldSchema = schema(profile), { claim } = await prepare(profile, [], { uniqueEdits: [{ kind: 'add', definition: unique() }] });
    (claim.uniqueEdits![0] as { kind: 'add'; definition: SqliteTableUniqueDefinition }).definition.name = 'changed_after_claim'; const { result } = await apply(profile, claim); expect(result).toMatchObject({ outcome: 'not-sent', fact: { completedStatements: 0, commitMayHaveBeenSent: false, rollbackAcknowledged: false } }); expect(schema(profile)).toEqual(oldSchema); expect(processes.flatMap(process => process.sent).some(message => message.kind === 'execute' && message.sql === 'BEGIN IMMEDIATE')).toBe(false); noPrivateObjects(profile);
  });
});

describe('SQLite已有主键独立事务与准确身份迁移', () => {
  const primary = (patch: Partial<SqliteTablePrimaryKeyDefinition> = {}): SqliteTablePrimaryKeyDefinition => ({ name: 'new_pk', location: 'table', columns: [{ column: 'id', collation: null, order: null }], conflict: null, autoIncrement: false, ...patch });
  const original = async (profile: SqliteConnectionProfile) => { const snapshot = await inspect(profile); return inspectSqliteTablePrimaryKey({ table: 'target', tableSql: snapshot.facts.catalogue.schemaSql, columns: snapshot.facts.columns }).primaryKey!; };
  /** 每个真实worker在精确临时目录清理之前必须确认正常exit，不能靠kill兜底。 */
  afterEach(async () => { for (const process of processes) { expect(await process.exited).toEqual({ code: 0, signal: null }); expect(process.kills).toBe(0); } });
  it.each([true, false])('真实Main→Runtime→worker主键完整能力链，NULL提升整数身份有效=%s，原任务隐私保持', async valid => {
    const profile = fixture(`CREATE TABLE target(id INTEGER,note TEXT); INSERT INTO target(rowid,id,note) VALUES(-7,${valid ? '42' : 'NULL'},'PRIVATE_PK_ROW')`), before = typed(profile, 'SELECT id,note FROM target'), originalSchema = schema(profile), tasks = new Map<string, TaskRecord>(), saved: TaskRecord[] = [], requests: string[] = [], epoch = {};
    const emit = (event: TaskEvent) => { const task = tasks.get(event.taskId); if (task) { const next = { ...task, status: event.status, progress: event.progress, message: event.message }; tasks.set(next.id, next); saved.push(structuredClone(next)); } };
    const runtime = new SqliteRuntime({ resolveProfile: id => id === profile.id ? profile : undefined, createTransport: transport, emit }), owner = { owner: { document: {}, contents: new EventEmitter() } } as ColumnsInvocation;
    const main = new SqliteTableRebuildMain({ assert(value) { if (value !== owner) throw Error('其他文档'); }, same: (left, right) => left === right, revision: () => 1, epoch: () => epoch, available: () => {}, closing: () => false, profile: id => id === profile.id ? profile : undefined,
      request: (command, input) => { requests.push(command); return runtime.request(command, input); }, task: id => tasks.get(id), replace: task => tasks.set(task.id, task), save: task => { saved.push(structuredClone(task)); }, event: emit });
    try {
      const inspected = await main.request(owner, 'sqlite.tableRebuild.inspect', { connectionId: profile.id, database: 'main', table: 'target', taskId: 'pk-inspect' }) as Awaited<ReturnType<typeof prepare>>['inspection'];
      const preview = await main.request(owner, 'sqlite.tableRebuild.preview', { catalogueId: inspected.catalogueId, changes: [], primaryKeyEdit: { kind: 'add', definition: primary({ name: 'PRIVATE_PK_NAME' }) }, taskId: 'pk-preview' }) as Awaited<ReturnType<typeof prepare>>['plan'];
      expect(preview.changedPrimaryKey).toBe(true); expect(schema(profile)).toEqual(originalSchema); expect(preview.warnings.join(' ')).toContain('物理行号可能变化');
      const result = await main.request(owner, 'sqlite.tableRebuild.apply', { previewId: preview.previewId, confirmation: preview.confirmation, taskId: 'pk-apply' }) as Awaited<ReturnType<typeof apply>>['result'];
      expect(result).toMatchObject({ outcome: valid ? 'committed' : 'rolled-back', fact: { commitAcknowledged: valid, rollbackAcknowledged: !valid } }); expect(typed(profile, 'SELECT id,note FROM target')).toEqual(before); if (!valid) expect(schema(profile)).toEqual(originalSchema);
      const summaries = JSON.stringify(saved); for (const literal of ['PRIVATE_PK_NAME', 'PRIVATE_PK_ROW', 'PRIMARY KEY', profile.sqlite.filePath!]) expect(summaries).not.toContain(literal);
      expect(requests.every(command => command.startsWith('sqlite.tableRebuild.'))).toBe(true); expect(tasks.get('pk-apply')?.status).toBe(valid ? 'completed' : 'failed'); noPrivateObjects(profile);
    } finally { await main.drain(); await runtime.close(); }
  });
  it('普通表新增复合PK保原物理rowid和全部精确值，生成列／索引／触发器仍保持', async () => {
    const profile = fixture("CREATE TABLE target(id INTEGER,note TEXT COLLATE NOCASE,amount,payload BLOB,gen TEXT AS(note||'🚢') STORED); INSERT INTO target(rowid,id,note,amount,payload) VALUES(-7,1,'a',9223372036854775807,X'00ff'),(99,2,'b',-9223372036854775808,X'80'); CREATE INDEX kept ON target(note); CREATE TABLE audit(n); CREATE TRIGGER kept_insert AFTER INSERT ON target BEGIN INSERT INTO audit VALUES(NEW.id); END"), before = typed(profile, 'SELECT rowid,* FROM target ORDER BY rowid');
    const { claim, plan } = await prepare(profile, [], { primaryKeyEdit: { kind: 'add', definition: primary({ columns: [{ column: 'note', collation: null, order: 'DESC' }, { column: 'id', collation: null, order: 'ASC' }] }) } }); expect(plan).toMatchObject({ changedPrimaryKey: true, changedTypes: 0, changedDefaults: 0 }); expect((await apply(profile, claim)).result).toMatchObject({ outcome: 'committed', definitionVerified: true }); expect(typed(profile, 'SELECT rowid,* FROM target ORDER BY rowid')).toEqual(before); expect(disk(profile, db => db.prepare('SELECT * FROM audit').all())).toEqual([]); noPrivateObjects(profile);
  });
  it('新增整数PK按原ordinal证明用户值，允许物理号按明确新整数键变化，后续三次仍核新ROWID', async () => {
    const profile = fixture("CREATE TABLE target(id INTEGER,note TEXT); INSERT INTO target(rowid,id,note) VALUES(-7,90,'原甲'),(100,2,'原乙')"), before = typed(profile, 'SELECT id,note FROM target ORDER BY id');
    const { claim } = await prepare(profile, [], { primaryKeyEdit: { kind: 'add', definition: primary() } }); expect(claim.compiled.rowidChanged).toBe(true); expect((await apply(profile, claim)).result.outcome).toBe('committed'); expect(typed(profile, 'SELECT id,note FROM target ORDER BY id')).toEqual(before); expect(typed(profile, 'SELECT rowid AS physical,id FROM target ORDER BY id')).toEqual([[2n, 2n], [90n, 90n]]); const requests = processes.flatMap(process => process.sent).filter(message => message.kind === 'rebuildCompare'); expect(requests).toHaveLength(4); expect(JSON.stringify(requests[0])).toContain('rowidTransition'); noPrivateObjects(profile);
  });
  it('NULL提升整数PK自动填号不能借身份迁移放过，完整值比较拒绝并整批回滚', async () => {
    const profile = fixture("CREATE TABLE target(id INTEGER,note TEXT); INSERT INTO target VALUES(NULL,'不能自动改值')"), before = schema(profile), rows = typed(profile, 'SELECT rowid,* FROM target'); const { claim } = await prepare(profile, [], { primaryKeyEdit: { kind: 'add', definition: primary() } }); expect((await apply(profile, claim)).result.outcome).toBe('rolled-back'); expect(schema(profile)).toEqual(before); expect(typed(profile, 'SELECT rowid,* FROM target')).toEqual(rows); noPrivateObjects(profile);
  });
  it.each(['IGNORE', 'REPLACE'] as const)('新PK冲突%s不能静默少行，固定复制OR ABORT整批回滚', async conflict => {
    const profile = fixture("CREATE TABLE target(id INTEGER,note TEXT); INSERT INTO target VALUES(1,'甲'),(1,'乙')"), before = schema(profile), rows = typed(profile, 'SELECT rowid,* FROM target'); const { claim } = await prepare(profile, [], { primaryKeyEdit: { kind: 'add', definition: primary({ conflict }) } }); expect((await apply(profile, claim)).result.outcome).toBe('rolled-back'); expect(schema(profile)).toEqual(before); expect(typed(profile, 'SELECT rowid,* FROM target')).toEqual(rows); noPrivateObjects(profile);
  });
  it('移除INTEGER PK保留准确用户列值和原负／最大物理ROWID，不改成按行重新编号', async () => {
    const profile = fixture("CREATE TABLE target(id INTEGER PRIMARY KEY,note TEXT); INSERT INTO target VALUES(-7,'负'),(9223372036854775807,'最大')"), before = typed(profile, 'SELECT rowid AS physical,* FROM target ORDER BY rowid'), old = await original(profile); const { claim } = await prepare(profile, [], { primaryKeyEdit: { kind: 'remove', expectedSql: old.sql } }); expect((await apply(profile, claim)).result.outcome).toBe('committed'); expect(typed(profile, 'SELECT rowid AS physical,* FROM target ORDER BY rowid')).toEqual(before); expect(disk(profile, db => db.prepare('PRAGMA table_xinfo(target)').all().map(row => row.pk))).toEqual([0, 0]); noPrivateObjects(profile);
  });
  it('WR主键换列／顺序可与类型、默认值和实际列顺序共同提交，用户值及原表达式索引保持', async () => {
    const profile = fixture("CREATE TABLE target(a TEXT COLLATE NOCASE,b INTEGER,note INTEGER,PRIMARY KEY(a,b)) WITHOUT ROWID,STRICT; INSERT INTO target VALUES('B',2,7),('a',10,8); CREATE INDEX kept ON target(length(a),note)"), old = await original(profile);
    const { claim } = await prepare(profile, [{ column: 'note', declaredType: 'TEXT', default: { kind: 'text', value: '新' } }], { order: ['note', 'b', 'a'], primaryKeyEdit: { kind: 'replace', expectedSql: old.sql, definition: primary({ columns: [{ column: 'b', collation: null, order: 'DESC' }, { column: 'a', collation: 'RTRIM', order: 'ASC' }] }) } }); expect((await apply(profile, claim)).result.outcome).toBe('committed'); expect(typed(profile, 'SELECT a,b,note FROM target ORDER BY b')).toEqual([['B', 2n, '7'], ['a', 10n, '8']]); expect(disk(profile, db => db.prepare('PRAGMA table_xinfo(target)').all().map(row => [row.name, row.pk, row.notnull]))).toEqual([['note', 0, 0], ['b', 1, 1], ['a', 2, 1]]); noPrivateObjects(profile);
  });
  it.each([false, true])('严格表PK可空性变化按真实声明核对，原显式NOT NULL保持=%s', async explicit => {
    const profile = fixture(`CREATE TABLE target(id TEXT${explicit ? ' NOT NULL' : ''} PRIMARY KEY,note TEXT) STRICT; INSERT INTO target VALUES('键','原')`), old = await original(profile); const { claim } = await prepare(profile, [], { primaryKeyEdit: { kind: 'remove', expectedSql: old.sql } }); expect((await apply(profile, claim)).result.outcome).toBe('committed'); expect(disk(profile, db => db.prepare('PRAGMA table_xinfo(target)').all()[0].notnull)).toBe(explicit ? 1 : 0); noPrivateObjects(profile);
  });
  it.each(['column', 'table'] as const)('新启用%s自增且序列表原不存在时初始化最大键，原用户值和其他对象保持', async location => {
    const profile = fixture("CREATE TABLE target(id INTEGER,note TEXT); INSERT INTO target VALUES(8,'甲'),(99,'乙')"), before = typed(profile, 'SELECT * FROM target ORDER BY id'); const { claim } = await prepare(profile, [], { primaryKeyEdit: { kind: 'add', definition: primary({ location, autoIncrement: true }) } }); expect((await apply(profile, claim)).result.outcome).toBe('committed'); expect(typed(profile, 'SELECT * FROM target ORDER BY id')).toEqual(before); expect(disk(profile, db => db.prepare('SELECT name,seq FROM sqlite_sequence').all())).toEqual([{ name: 'target', seq: 99 }]); disk(profile, db => { db.exec('BEGIN; DELETE FROM target WHERE id=99; INSERT INTO target(note) VALUES(\'未来\')'); expect(db.prepare('SELECT id FROM target WHERE note=\'未来\'').get()!.id).toBe(100); db.exec('ROLLBACK'); }); noPrivateObjects(profile);
  });
  it('停用自增移除目标序列，其他表准确rowid和负水位不受候选影响', async () => {
    const profile = fixture("CREATE TABLE outside(id INTEGER PRIMARY KEY AUTOINCREMENT); INSERT INTO outside VALUES(1); UPDATE sqlite_sequence SET rowid=-7,seq=-9 WHERE name='outside'; CREATE TABLE target(id INTEGER PRIMARY KEY AUTOINCREMENT,note TEXT); INSERT INTO target VALUES(3,'原'); UPDATE sqlite_sequence SET seq=9000 WHERE name='target'"), old = await original(profile), outside = disk(profile, db => db.prepare('SELECT rowid,name,seq FROM sqlite_sequence WHERE name=\'outside\'').all()); const { claim } = await prepare(profile, [], { primaryKeyEdit: { kind: 'replace', expectedSql: old.sql, definition: primary() } }); expect((await apply(profile, claim)).result.outcome).toBe('committed'); expect(disk(profile, db => db.prepare('SELECT rowid,name,seq FROM sqlite_sequence').all())).toEqual(outside); noPrivateObjects(profile);
  });
  it.each(['empty', 'negative', 'max', 'switch'] as const)('自增新身份%s按当前键完整初始化，不继承另一列旧高水位', async kind => {
    const sql = kind === 'switch' ? "CREATE TABLE target(old INTEGER PRIMARY KEY AUTOINCREMENT,id INTEGER,note TEXT); INSERT INTO target VALUES(1,7,'原'); UPDATE sqlite_sequence SET seq=9000 WHERE name='target'" : "CREATE TABLE target(id INTEGER,note TEXT);" + (kind === 'empty' ? '' : kind === 'negative' ? "INSERT INTO target VALUES(-7,'负')" : "INSERT INTO target VALUES(9223372036854775807,'最大')"), profile = fixture(sql), old = kind === 'switch' ? await original(profile) : undefined;
    const { claim } = await prepare(profile, [], { primaryKeyEdit: old ? { kind: 'replace', expectedSql: old.sql, definition: primary({ autoIncrement: true }) } : { kind: 'add', definition: primary({ autoIncrement: true }) } });
    expect((await apply(profile, claim)).result.outcome).toBe('committed'); expect(typed(profile, 'SELECT seq FROM sqlite_sequence WHERE name=\'target\'')).toEqual([[kind === 'max' ? 9223372036854775807n : kind === 'switch' ? 7n : 0n]]); noPrivateObjects(profile);
  });
  it('删除显式父PK但保留可靠UNIQUE允许原子提交，入向FK原文及完整数据保持', async () => {
    const profile = fixture("CREATE TABLE target(id INTEGER PRIMARY KEY UNIQUE,note TEXT); INSERT INTO target VALUES(1,'原'); CREATE TABLE child(pid INTEGER REFERENCES target(id)); INSERT INTO child VALUES(1)"), old = await original(profile), rows = typed(profile, 'SELECT rowid AS physical,* FROM target'); const { claim } = await prepare(profile, [], { primaryKeyEdit: { kind: 'remove', expectedSql: old.sql } }); expect((await apply(profile, claim)).result.outcome).toBe('committed'); expect(typed(profile, 'SELECT rowid AS physical,* FROM target')).toEqual(rows); expect(disk(profile, db => db.prepare('PRAGMA foreign_key_check').all())).toEqual([]); noPrivateObjects(profile);
  });
  it('原自增高水位缺失状态仅改名仍保持缺失，不凭复制自动新建目标序列', async () => {
    const profile = fixture("CREATE TABLE target(id INTEGER PRIMARY KEY AUTOINCREMENT,note TEXT); INSERT INTO target VALUES(3,'原'); DELETE FROM sqlite_sequence WHERE name='target'"), old = await original(profile); const { claim } = await prepare(profile, [], { primaryKeyEdit: { kind: 'replace', expectedSql: old.sql, definition: primary({ autoIncrement: true }) } }); expect((await apply(profile, claim)).result.outcome).toBe('committed'); expect(disk(profile, db => db.prepare('SELECT * FROM sqlite_sequence').all())).toEqual([]); noPrivateObjects(profile);
  });
  it('自增仅改主键名保持原序列rowid和高水位，不按复制MAX覆盖', async () => {
    const profile = fixture("CREATE TABLE target(id INTEGER PRIMARY KEY AUTOINCREMENT,note TEXT); INSERT INTO target VALUES(3,'原'); UPDATE sqlite_sequence SET rowid=-7,seq=9223372036854775807 WHERE name='target'"), old = await original(profile), sequence = typed(profile, 'SELECT rowid,name,seq FROM sqlite_sequence'); const { claim } = await prepare(profile, [], { primaryKeyEdit: { kind: 'replace', expectedSql: old.sql, definition: primary({ location: 'column', autoIncrement: true }) } }); expect((await apply(profile, claim)).result.outcome).toBe('committed'); expect(typed(profile, 'SELECT rowid,name,seq FROM sqlite_sequence')).toEqual(sequence); noPrivateObjects(profile);
  });
  it('同批INT改INTEGER并启用自增使用最终类型校验，不用原type拒绝合法组合', async () => {
    const profile = fixture("CREATE TABLE target(id INT,note TEXT); INSERT INTO target VALUES(12,'原')"); const { claim } = await prepare(profile, [{ column: 'id', declaredType: 'INTEGER' }], { primaryKeyEdit: { kind: 'add', definition: primary({ autoIncrement: true }) } }); expect((await apply(profile, claim)).result.outcome).toBe('committed'); expect(disk(profile, db => db.prepare('SELECT seq FROM sqlite_sequence WHERE name=\'target\'').get()!.seq)).toBe(12); noPrivateObjects(profile);
  });
  it('主键与外键原约束名互换，只核最终集合，两个准确源均不猜测且全量关系检查', async () => {
    const profile = fixture("CREATE TABLE parent(id INTEGER PRIMARY KEY); INSERT INTO parent VALUES(1); CREATE TABLE target(id INTEGER CONSTRAINT pk_old PRIMARY KEY,pid INTEGER CONSTRAINT fk_old REFERENCES parent(id),note TEXT); INSERT INTO target VALUES(7,1,'原')"), snapshot = await inspect(profile), input = { table: 'target', tableSql: snapshot.facts.catalogue.schemaSql, columns: snapshot.facts.columns }, pk = inspectSqliteTablePrimaryKey(input).primaryKey!, fk = inspectSqliteTableForeignKeys(input)[0];
    const { claim } = await prepare(profile, [], { primaryKeyEdit: { kind: 'replace', expectedSql: pk.sql, definition: primary({ name: 'fk_old' }) }, foreignKeyEdits: [{ kind: 'replace', ordinal: 0, expectedSql: fk.sql, definition: { name: 'pk_old', columns: ['pid'], referencedTable: 'parent', referencedColumns: ['id'], onDelete: 'NO ACTION', onUpdate: 'CASCADE', deferral: 'deferred' } }] }); expect((await apply(profile, claim)).result.outcome).toBe('committed'); expect(disk(profile, db => db.prepare('PRAGMA foreign_key_check').all())).toEqual([]); noPrivateObjects(profile);
  });
  it('移除隐式父主键即使子表为空也不能以零违规行冒充可靠父键，整批回滚', async () => {
    const profile = fixture("CREATE TABLE target(id INTEGER PRIMARY KEY,note TEXT); INSERT INTO target VALUES(1,'原'); CREATE TABLE child(pid INTEGER REFERENCES target)"), before = schema(profile), old = await original(profile); const { claim } = await prepare(profile, [], { primaryKeyEdit: { kind: 'remove', expectedSql: old.sql } }); expect((await apply(profile, claim)).result.outcome).toBe('rolled-back'); expect(schema(profile)).toEqual(before); noPrivateObjects(profile);
  });
  it('改父主键后出现同数新违规须回滚，旧编号和旧错误不能授权新关系', async () => {
    const profile = fixture("PRAGMA foreign_keys=OFF; CREATE TABLE target(id INTEGER PRIMARY KEY,pid INTEGER UNIQUE,note TEXT); INSERT INTO target VALUES(1,2,'原'); CREATE TABLE child(id INTEGER PRIMARY KEY,pid INTEGER REFERENCES target); INSERT INTO child VALUES(1,9)"), before = schema(profile), old = await original(profile); const { claim } = await prepare(profile, [], { primaryKeyEdit: { kind: 'replace', expectedSql: old.sql, definition: primary({ columns: [{ column: 'pid', collation: null, order: null }] }) } }); expect((await apply(profile, claim)).result.outcome).toBe('rolled-back'); expect(schema(profile)).toEqual(before); noPrivateObjects(profile);
  });
  it('领取后主键补丁篡改在BEGIN前拒绝，旧计划不可借新定义执行', async () => {
    const profile = fixture("CREATE TABLE target(id INTEGER,note TEXT); INSERT INTO target VALUES(1,'原')"), before = schema(profile), { claim } = await prepare(profile, [], { primaryKeyEdit: { kind: 'add', definition: primary() } }); (claim.primaryKeyEdit as { kind: 'add'; definition: SqliteTablePrimaryKeyDefinition }).definition.autoIncrement = true; expect((await apply(profile, claim)).result).toMatchObject({ outcome: 'not-sent', fact: { completedStatements: 0 } }); expect(schema(profile)).toEqual(before); noPrivateObjects(profile);
  });
});

describe('SQLite已有外键经真实独立writer重建', () => {
  const foreign = (patch: Partial<SqliteTableForeignKeyDefinition> = {}): SqliteTableForeignKeyDefinition => ({ name: 'fk_new', columns: ['pid'], referencedTable: 'parent', referencedColumns: ['id'], onDelete: 'RESTRICT', onUpdate: 'CASCADE', deferral: 'deferred', ...patch });
  /** 本组在外层清理之前等待真实退出，明确证明没有依赖kill兜底来使测试通过。 */
  afterEach(async () => { for (const process of processes) { expect(await process.exited).toEqual({ code: 0, signal: null }); expect(process.kills).toBe(0); } });
  it.each([true, false])('实际Main→Runtime→worker完整外键能力链，WR父关系有效=%s，保任务隐私及正常退出', async valid => {
    const profile = fixture(`CREATE TABLE parent(id INTEGER PRIMARY KEY); INSERT INTO parent VALUES(1); CREATE TABLE target(id INTEGER PRIMARY KEY,pid INTEGER,note TEXT) WITHOUT ROWID; INSERT INTO target VALUES(7,${valid ? 1 : 99},'PRIVATE_FK_ROW')`), before = typed(profile, 'SELECT * FROM target'), originalSchema = schema(profile), tasks = new Map<string, TaskRecord>(), saved: TaskRecord[] = [], events: TaskEvent[] = [], requests: string[] = [], epoch = {};
    const emit = (event: TaskEvent) => { events.push(structuredClone(event)); const task = tasks.get(event.taskId); if (task) { const next = { ...task, status: event.status, progress: event.progress, message: event.message }; tasks.set(next.id, next); saved.push(structuredClone(next)); } };
    const runtime = new SqliteRuntime({ resolveProfile: id => id === profile.id ? profile : undefined, createTransport: transport, emit });
    const owner = { owner: { document: {}, contents: new EventEmitter() } } as ColumnsInvocation;
    const main = new SqliteTableRebuildMain({ assert(value) { if (value !== owner) throw Error('其他文档'); }, same: (left, right) => left === right, revision: () => 1, epoch: () => epoch, available: () => {}, closing: () => false, profile: id => id === profile.id ? profile : undefined,
      request: (command, input) => { requests.push(command); return runtime.request(command, input); }, task: id => tasks.get(id), replace: task => tasks.set(task.id, task), save: task => { saved.push(structuredClone(task)); }, event: emit });
    try {
      const inspected = await main.request(owner, 'sqlite.tableRebuild.inspect', { connectionId: profile.id, database: 'main', table: 'target', taskId: 'bridge-inspect' }) as Awaited<ReturnType<typeof prepare>>['inspection'];
      const preview = await main.request(owner, 'sqlite.tableRebuild.preview', { catalogueId: inspected.catalogueId, changes: [], foreignKeyEdits: [{ kind: 'add', definition: foreign({ name: 'PRIVATE_FK_NAME' }) }], taskId: 'bridge-preview' }) as Awaited<ReturnType<typeof prepare>>['plan'];
      expect(preview.changedForeignKeys).toBe(1); expect(schema(profile)).toEqual(originalSchema);
      const result = await main.request(owner, 'sqlite.tableRebuild.apply', { previewId: preview.previewId, confirmation: preview.confirmation, taskId: 'bridge-apply' }) as Awaited<ReturnType<typeof apply>>['result'];
      expect(result).toMatchObject({ outcome: valid ? 'committed' : 'rolled-back', fact: { commitAcknowledged: valid, rollbackAcknowledged: !valid } }); expect(typed(profile, 'SELECT * FROM target')).toEqual(before);
      expect(result.message).toBe(valid ? sqliteTableRebuildMessages.committed : sqliteTableRebuildMessages.rolledBack + ' ' + sqliteTableRebuildMessages.foreignRows);
      if (!valid) expect(schema(profile)).toEqual(originalSchema); else expect(disk(profile, db => db.prepare('PRAGMA foreign_key_check').all())).toEqual([]);
      const summaries = JSON.stringify(saved); for (const literal of ['PRIVATE_FK_NAME', 'PRIVATE_FK_ROW', 'FOREIGN KEY', profile.sqlite.filePath!]) expect(summaries).not.toContain(literal);
      expect(requests.every(command => command.startsWith('sqlite.tableRebuild.'))).toBe(true); expect(events.some(event => event.taskId === 'bridge-apply' && event.status === (valid ? 'completed' : 'failed'))).toBe(true); noPrivateObjects(profile);
    } finally { await main.drain(); await runtime.close(); }
  });
  it('仅新增FK也必须完整复制核验，保原rowid、精确值、索引、触发器、入向关系与序列', async () => {
    const profile = fixture("CREATE TABLE parent(id INTEGER PRIMARY KEY); INSERT INTO parent VALUES(10); CREATE TABLE target(id INTEGER PRIMARY KEY AUTOINCREMENT,pid INTEGER,note TEXT,amount,gen TEXT AS(coalesce(note,'空')) STORED); INSERT INTO target VALUES(1,10,'中文🚢',9223372036854775807),(2,NULL,NULL,X'00ff'),(9000,NULL,'高水位',NULL); DELETE FROM target WHERE id=9000; CREATE INDEX kept ON target(pid,note); CREATE TABLE incoming(pid INTEGER REFERENCES target(id) ON DELETE CASCADE); INSERT INTO incoming VALUES(1); CREATE TABLE audit(n TEXT); CREATE TRIGGER kept_delete AFTER DELETE ON target BEGIN INSERT INTO audit VALUES('不能执行'); END; CREATE VIEW kept_view AS SELECT * FROM target"), before = typed(profile), sequence = disk(profile, db => db.prepare('SELECT rowid,* FROM sqlite_sequence').all());
    const { claim, plan } = await prepare(profile, [], { foreignKeyEdits: [{ kind: 'add', definition: foreign() }] }); expect(plan).toMatchObject({ changedTypes: 0, changedDefaults: 0, changedForeignKeys: 1 });
    const outcome = await apply(profile, claim); expect(outcome.result).toMatchObject({ outcome: 'committed', definitionVerified: true, fact: { copiedRows: '2', verifiedRows: '2', commitAcknowledged: true } }); expect(typed(profile)).toEqual(before);
    disk(profile, db => { expect(db.prepare('PRAGMA foreign_key_list(target)').get()).toMatchObject({ table: 'parent', from: 'pid', to: 'id', on_update: 'CASCADE', on_delete: 'RESTRICT' }); expect(db.prepare('SELECT rowid,* FROM sqlite_sequence').all()).toEqual(sequence); expect(db.prepare('SELECT * FROM incoming').all()).toEqual([{ pid: 1 }]); expect(db.prepare('SELECT * FROM audit').all()).toEqual([]); const kept = db.prepare('SELECT * FROM kept_view'); kept.setReadBigInts(true); expect(kept.all()).toHaveLength(2); db.exec('PRAGMA foreign_keys=ON; BEGIN;'); expect(() => db.exec('DELETE FROM parent WHERE id=10')).toThrow(/FOREIGN KEY/); db.exec('UPDATE parent SET id=11 WHERE id=10'); expect(db.prepare('SELECT pid FROM target WHERE id=1').get()!.pid).toBe(11); db.exec('ROLLBACK'); }); expect(typed(profile)).toEqual(before); noPrivateObjects(profile);
  });
  it('新增FK遇到原孤儿行整批回滚，不能以复制成功或行数相等代替关系检查', async () => {
    const profile = fixture('CREATE TABLE parent(id INTEGER PRIMARY KEY); INSERT INTO parent VALUES(1); CREATE TABLE target(id INTEGER PRIMARY KEY,pid INTEGER,note TEXT); INSERT INTO target VALUES(1,99,\'原\')'), before = schema(profile), rows = typed(profile, 'SELECT * FROM target');
    const { claim } = await prepare(profile, [], { foreignKeyEdits: [{ kind: 'add', definition: foreign() }] }); expect((await apply(profile, claim)).result).toMatchObject({ outcome: 'rolled-back', fact: { rollbackAcknowledged: true, commitAcknowledged: false } }); expect(schema(profile)).toEqual(before); expect(typed(profile, 'SELECT * FROM target')).toEqual(rows); noPrivateObjects(profile);
  });
  it('子列全为NULL时仍核对真实父表，空外键检查结果不能放行悬空定义', async () => {
    const profile = fixture('CREATE TABLE target(id INTEGER PRIMARY KEY,pid INTEGER,note TEXT); INSERT INTO target VALUES(1,NULL,\'保留\')');
    const before = schema(profile);
    const { claim } = await prepare(profile, [], { foreignKeyEdits: [{ kind: 'add', definition: foreign({ referencedTable: 'missing_parent' }) }] });
    const { result } = await apply(profile, claim);
    expect(result).toMatchObject({ outcome: 'rolled-back', fact: { verifiedRows: '1', rollbackAcknowledged: true } });
    expect(result.message).toContain(sqliteTableRebuildMessages.foreignUnavailable);
    expect(schema(profile)).toEqual(before);
    noPrivateObjects(profile);
  });
  it('新增self FK在候选改回原名后仍指向准确原表，重建不触发CASCADE而未来删除生效', async () => {
    const profile = fixture('CREATE TABLE target(id INTEGER PRIMARY KEY,pid INTEGER,note TEXT); INSERT INTO target VALUES(1,NULL,\'父\'),(2,1,\'子\')'), before = typed(profile, 'SELECT * FROM target ORDER BY id');
    const { claim } = await prepare(profile, [], { foreignKeyEdits: [{ kind: 'add', definition: foreign({ referencedTable: 'TARGET', onDelete: 'CASCADE' }) }] }); expect((await apply(profile, claim)).result.outcome).toBe('committed'); expect(typed(profile, 'SELECT * FROM target ORDER BY id')).toEqual(before);
    disk(profile, db => { expect(db.prepare('PRAGMA foreign_key_list(target)').get()!.table).toBe('target'); db.exec('PRAGMA foreign_keys=ON; BEGIN; DELETE FROM target WHERE id=1'); expect(db.prepare('SELECT count(*) AS n FROM target').get()!.n).toBe(0); db.exec('ROLLBACK'); }); expect(typed(profile, 'SELECT * FROM target ORDER BY id')).toEqual(before); noPrivateObjects(profile);
  });
  it('替换inline FK为新动作并保留另一外键，native编号变化不当作未知约束漂移', async () => {
    const profile = fixture('CREATE TABLE parent(id INTEGER PRIMARY KEY); INSERT INTO parent VALUES(1); CREATE TABLE other(id INTEGER PRIMARY KEY); INSERT INTO other VALUES(2); CREATE TABLE target(id INTEGER PRIMARY KEY,pid INTEGER CONSTRAINT old_fk REFERENCES parent(id) ON DELETE CASCADE,otherid INTEGER REFERENCES other(id),note TEXT); INSERT INTO target VALUES(7,1,2,\'原\')'), snapshot = await inspect(profile), old = inspectSqliteTableForeignKeys({ table: 'target', tableSql: snapshot.facts.catalogue.schemaSql, columns: snapshot.facts.columns });
    const { claim } = await prepare(profile, [], { foreignKeyEdits: [{ kind: 'replace', ordinal: 0, expectedSql: old[0].sql, definition: foreign({ name: 'old_fk', onDelete: 'RESTRICT' }) }] }); expect((await apply(profile, claim)).result.outcome).toBe('committed');
    disk(profile, db => { const keys = db.prepare('PRAGMA foreign_key_list(target)').all(); expect(keys).toHaveLength(2); expect(keys.find(key => key.table === 'parent')!.on_delete).toBe('RESTRICT'); expect(keys.find(key => key.table === 'other')!.from).toBe('otherid'); }); noPrivateObjects(profile);
  });
  it('移除错误引用可修复原不可检查关系，保留原数据与未计划对象', async () => {
    const profile = fixture('PRAGMA foreign_keys=OFF; CREATE TABLE target(id INTEGER PRIMARY KEY,pid INTEGER REFERENCES missing(id),note TEXT); INSERT INTO target VALUES(1,99,\'保留\'); PRAGMA foreign_keys=ON'), snapshot = await inspect(profile), old = inspectSqliteTableForeignKeys({ table: 'target', tableSql: snapshot.facts.catalogue.schemaSql, columns: snapshot.facts.columns }), before = typed(profile, 'SELECT * FROM target');
    const { claim } = await prepare(profile, [], { foreignKeyEdits: [{ kind: 'remove', ordinal: 0, expectedSql: old[0].sql }] }); expect((await apply(profile, claim)).result.outcome).toBe('committed'); expect(disk(profile, db => db.prepare('PRAGMA foreign_key_check').all())).toEqual([]); expect(typed(profile, 'SELECT * FROM target')).toEqual(before); noPrivateObjects(profile);
  });
  it('移除一项可保留另一项原具体违规，按完整语义对应而非旧native编号', async () => {
    const profile = fixture('PRAGMA foreign_keys=OFF; CREATE TABLE parent(id INTEGER PRIMARY KEY); CREATE TABLE other(id INTEGER PRIMARY KEY); CREATE TABLE target(id INTEGER PRIMARY KEY,pid INTEGER REFERENCES parent(id),otherid INTEGER REFERENCES other(id),note TEXT); INSERT INTO target VALUES(1,98,99,\'原违规\')'), snapshot = await inspect(profile), old = inspectSqliteTableForeignKeys({ table: 'target', tableSql: snapshot.facts.catalogue.schemaSql, columns: snapshot.facts.columns });
    const { claim } = await prepare(profile, [], { foreignKeyEdits: [{ kind: 'remove', ordinal: 0, expectedSql: old[0].sql }] }); expect((await apply(profile, claim)).result.outcome).toBe('committed'); expect(disk(profile, db => db.prepare('PRAGMA foreign_key_check').all())).toMatchObject([{ table: 'target', rowid: 1, parent: 'other' }]); noPrivateObjects(profile);
  });
  it('改为另一父关系但违规条数相同仍回滚，不能把旧错误借给新约束', async () => {
    const profile = fixture('PRAGMA foreign_keys=OFF; CREATE TABLE parent(id INTEGER PRIMARY KEY); CREATE TABLE other(id INTEGER PRIMARY KEY); CREATE TABLE target(id INTEGER PRIMARY KEY,pid INTEGER REFERENCES parent(id),note TEXT); INSERT INTO target VALUES(1,99,\'原\')'), before = schema(profile), snapshot = await inspect(profile), old = inspectSqliteTableForeignKeys({ table: 'target', tableSql: snapshot.facts.catalogue.schemaSql, columns: snapshot.facts.columns });
    const { claim } = await prepare(profile, [], { foreignKeyEdits: [{ kind: 'replace', ordinal: 0, expectedSql: old[0].sql, definition: foreign({ referencedTable: 'other' }) }] }); expect((await apply(profile, claim)).result.outcome).toBe('rolled-back'); expect(schema(profile)).toEqual(before); noPrivateObjects(profile);
  });
  it('新增相同语义的重复坏FK仍增加违规多重性，不能借归一合并通过', async () => {
    const profile = fixture('PRAGMA foreign_keys=OFF; CREATE TABLE parent(id INTEGER PRIMARY KEY); CREATE TABLE target(id INTEGER PRIMARY KEY,pid INTEGER REFERENCES parent(id),note TEXT); INSERT INTO target VALUES(1,99,\'原\')'), before = schema(profile);
    const { claim } = await prepare(profile, [], { foreignKeyEdits: [{ kind: 'add', definition: foreign({ onDelete: 'NO ACTION', onUpdate: 'NO ACTION', deferral: 'not-deferrable' }) }] }); expect((await apply(profile, claim)).result.outcome).toBe('rolled-back'); expect(schema(profile)).toEqual(before); noPrivateObjects(profile);
  });
  it('外键与类型及列重排共同提交，WR复合主键和父亲和性／NOCASE语义保持', async () => {
    const profile = fixture("CREATE TABLE parent(a TEXT COLLATE NOCASE,b INTEGER,PRIMARY KEY(a,b)) WITHOUT ROWID; INSERT INTO parent VALUES('A',10); CREATE TABLE target(a TEXT,b INTEGER,note INTEGER,PRIMARY KEY(a,b)) WITHOUT ROWID; INSERT INTO target VALUES('a',10,7)");
    const { claim } = await prepare(profile, [{ column: 'note', declaredType: 'TEXT' }], { order: ['note', 'b', 'a'], foreignKeyEdits: [{ kind: 'add', definition: foreign({ columns: ['a', 'b'], referencedColumns: [] }) }] }); expect((await apply(profile, claim)).result.outcome).toBe('committed'); disk(profile, db => { expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]); expect(db.prepare('PRAGMA table_info(target)').all().map(column => column.name)).toEqual(['note', 'b', 'a']); expect(db.prepare('SELECT a,b,note,typeof(note) AS storage FROM target').get()).toEqual({ a: 'a', b: 10, note: '7', storage: 'text' }); }); noPrivateObjects(profile);
  });
  it('父字段不是可靠唯一候选时，即使两侧现有值相同也整批回滚', async () => {
    const profile = fixture('CREATE TABLE parent(id INTEGER); INSERT INTO parent VALUES(1); CREATE TABLE target(id INTEGER PRIMARY KEY,pid INTEGER,note TEXT); INSERT INTO target VALUES(1,1,\'原\')'), before = schema(profile);
    const { claim } = await prepare(profile, [], { foreignKeyEdits: [{ kind: 'add', definition: foreign() }] }); expect((await apply(profile, claim)).result).toMatchObject({ outcome: 'rolled-back', message: sqliteTableRebuildMessages.rolledBack + ' ' + sqliteTableRebuildMessages.foreignUnavailable }); expect(schema(profile)).toEqual(before); noPrivateObjects(profile);
  });
  it('预览后新增孤儿数据仍在写锁内全量检查，回滚保留外部新数据而非回放旧快照', async () => {
    const profile = fixture('CREATE TABLE parent(id INTEGER PRIMARY KEY); INSERT INTO parent VALUES(1); CREATE TABLE target(id INTEGER PRIMARY KEY,pid INTEGER,note TEXT); INSERT INTO target VALUES(1,1,\'原\')');
    const { claim } = await prepare(profile, [], { foreignKeyEdits: [{ kind: 'add', definition: foreign() }] }); disk(profile, db => db.exec('INSERT INTO target VALUES(2,99,\'预览后外部新增\')')); const before = typed(profile, 'SELECT * FROM target ORDER BY id');
    expect((await apply(profile, claim)).result).toMatchObject({ outcome: 'rolled-back', fact: { sourceRows: '2', copiedRows: '2', rollbackAcknowledged: true } }); expect(typed(profile, 'SELECT * FROM target ORDER BY id')).toEqual(before); expect(disk(profile, db => db.prepare('PRAGMA foreign_key_list(target)').all())).toEqual([]); noPrivateObjects(profile);
  });
  it('领取后篡改外键补丁在BEGIN前拒绝，原schema及数据不变', async () => {
    const profile = fixture('CREATE TABLE parent(id INTEGER PRIMARY KEY); CREATE TABLE target(id INTEGER PRIMARY KEY,pid INTEGER,note TEXT)'), before = schema(profile), { claim } = await prepare(profile, [], { foreignKeyEdits: [{ kind: 'add', definition: foreign() }] });
    (claim.foreignKeyEdits![0] as { kind: 'add'; definition: SqliteTableForeignKeyDefinition }).definition.onDelete = 'CASCADE'; expect((await apply(profile, claim)).result).toMatchObject({ outcome: 'not-sent', fact: { completedStatements: 0 } }); expect(schema(profile)).toEqual(before); noPrivateObjects(profile);
  });
});

describe('SQLite完整表重建事务、依赖与物理数据保护', () => {
  it('default-only完整重建保留所有typed行/生成列/附属SQL/序列高水位，未来行才见新默认', async () => {
    const profile = fixture(), before = typed(profile), kept = schema(profile).filter(row => ['kept_index', 'kept_trigger', 'kept_view', 'audit', 'outside', 'sqlite_sequence'].includes(String(row.name))), sequence = disk(profile, db => db.prepare('SELECT rowid,name,seq FROM sqlite_sequence ORDER BY rowid').all()), prepared = await prepare(profile);
    expect((await apply(profile, prepared.claim)).result).toMatchObject({ outcome: 'committed', definitionVerified: true, fact: { sourceRows: '2', copiedRows: '2', verifiedRows: '2', commitAcknowledged: true, completedStatements: prepared.plan.sql.length } }); expect(typed(profile)).toEqual(before); expect(schema(profile).filter(row => kept.some(old => old.name === row.name)).map(({ rootpage: _root, ...row }) => row)).toEqual(kept.map(({ rootpage: _root, ...row }) => row));
    disk(profile, db => { expect(db.prepare('SELECT rowid,name,seq FROM sqlite_sequence ORDER BY rowid').all()).toEqual(sequence); expect(db.prepare('SELECT * FROM audit').all()).toEqual([]); db.exec('INSERT INTO target(amount) VALUES(NULL)'); expect(db.prepare('SELECT id,note FROM target WHERE id=9001').get()).toEqual({ id: 9001, note: '新默认' }); }); noPrivateObjects(profile); const record = processes.at(-1)!; expect(record.received.find(message => message.kind === 'closed')).toMatchObject({ rebuildRestored: true }); expect(await record.exited).toEqual({ code: 0, signal: null }); expect(record.kills).toBe(0);
  });

  it('INTEGER转TEXT仅授权实际type补丁，最大int64保持十进制精确，default-only列不转换', async () => {
    const profile = fixture("CREATE TABLE target(id INTEGER PRIMARY KEY,amount INTEGER,note TEXT DEFAULT '旧'); INSERT INTO target VALUES(-7,9223372036854775807,'原值'),(42,-9223372036854775808,NULL)"), { claim } = await prepare(profile, [{ column: 'amount', declaredType: 'TEXT' }]); expect((await apply(profile, claim)).result).toMatchObject({ outcome: 'committed', fact: { sourceRows: '2', verifiedRows: '2' } }); expect(disk(profile, db => db.prepare('SELECT id,typeof(amount) AS storage,amount,note FROM target ORDER BY id').all())).toEqual([{ id: -7, storage: 'text', amount: '9223372036854775807', note: '原值' }, { id: 42, storage: 'text', amount: '-9223372036854775808', note: null }]); noPrivateObjects(profile);
  });

  it('INTEGER到REAL损失精度时原所有DDL/数据整批回滚，不以确认取代无损证明', async () => {
    const profile = fixture("CREATE TABLE target(id INTEGER PRIMARY KEY,amount INTEGER,note TEXT DEFAULT '旧'); INSERT INTO target VALUES(1,9007199254740993,'精确')"), before = schema(profile), data = typed(profile, 'SELECT id,amount,note FROM target'), { claim } = await prepare(profile, [{ column: 'amount', declaredType: 'REAL' }, { column: 'note', default: { kind: 'text', value: '新' } }]); expect((await apply(profile, claim)).result).toMatchObject({ outcome: 'rolled-back', definitionVerified: false, fact: { sourceRows: '1', copiedRows: '1', verifiedRows: '0', rollbackAcknowledged: true, commitMayHaveBeenSent: false } }); expect(schema(profile)).toEqual(before); expect(typed(profile, 'SELECT id,amount,note FROM target')).toEqual(data); noPrivateObjects(profile);
  });

  it.each([['0.5', 'committed'], ['0.1', 'rolled-back']] as const)('TEXT %s到REAL按精确有理值核验而非Number近似', async (value, outcome) => {
    const profile = fixture("CREATE TABLE target(id INTEGER PRIMARY KEY,note TEXT); INSERT INTO target VALUES(1,'" + value + "')"), before = schema(profile), { claim } = await prepare(profile, [{ column: 'note', declaredType: 'REAL' }]); expect((await apply(profile, claim)).result.outcome).toBe(outcome); if (outcome === 'rolled-back') expect(schema(profile)).toEqual(before); noPrivateObjects(profile);
  });

  it('WITHOUT ROWID主键type改变导致2/10重排，双验证仍按新PK全序完整核对而非复用旧ordinal', async () => {
    const profile = fixture("CREATE TABLE target(a INTEGER,b TEXT,note TEXT,PRIMARY KEY(a,b)) WITHOUT ROWID; INSERT INTO target VALUES(2,'乙','二'),(10,'甲','十'); CREATE INDEX kept ON target(note)"), { inspection, claim } = await prepare(profile, [{ column: 'a', declaredType: 'TEXT' }]); expect(inspection.rowIdentity).toEqual({ kind: 'primary-key', columns: ['a', 'b'] }); expect((await apply(profile, claim)).result).toMatchObject({ outcome: 'committed', fact: { sourceRows: '2', verifiedRows: '2' } }); expect(disk(profile, db => db.prepare('SELECT a,b,note,typeof(a) AS storage FROM target ORDER BY a COLLATE BINARY,b COLLATE BINARY').all())).toEqual([{ a: '10', b: '甲', note: '十', storage: 'text' }, { a: '2', b: '乙', note: '二', storage: 'text' }]); expect(disk(profile, db => db.prepare("SELECT wr FROM pragma_table_list WHERE name='target'").get()!.wr)).toBe(1); noPrivateObjects(profile);
  });

  it('STRICT普通列type修改保持约束，stored/virtual生成列均参与严格值核验', async () => {
    const profile = fixture("CREATE TABLE target(id INTEGER PRIMARY KEY,note INTEGER,stored TEXT AS ('固定') STORED,virtual TEXT AS ('固定') VIRTUAL) STRICT; INSERT INTO target VALUES(1,7)"), { claim } = await prepare(profile, [{ column: 'note', declaredType: 'TEXT' }]); expect((await apply(profile, claim)).result.outcome).toBe('committed'); expect(disk(profile, db => db.prepare('SELECT note,stored,virtual FROM target').get())).toEqual({ note: '7', stored: '固定', virtual: '固定' }); noPrivateObjects(profile);
  });

  it('依赖type的生成值改变即使原列无损转换也拒绝，不把未修改生成列纳入白名单', async () => {
    const profile = fixture('CREATE TABLE target(id INTEGER PRIMARY KEY,note INTEGER,gen TEXT AS (typeof(note)) STORED); INSERT INTO target(id,note) VALUES(1,7)'), before = schema(profile), { claim } = await prepare(profile, [{ column: 'note', declaredType: 'TEXT' }]); expect((await apply(profile, claim)).result.outcome).toBe('rolled-back'); expect(schema(profile)).toEqual(before); expect(disk(profile, db => db.prepare('SELECT note,gen FROM target').get())).toEqual({ note: 7, gen: 'integer' }); noPrivateObjects(profile);
  });

  it('普通无IPK表复制真实负/最大rowid，不能依赖隐式重新编号', async () => {
    const profile = fixture("CREATE TABLE target(note TEXT DEFAULT '旧'); INSERT INTO target(_rowid_,note) VALUES(-7,'负'),(9223372036854775807,'大')"), before = typed(profile, 'SELECT _rowid_,note FROM target ORDER BY _rowid_'), { inspection, claim } = await prepare(profile); expect(inspection.rowIdentity).toEqual({ kind: 'rowid', source: '_rowid_' }); expect((await apply(profile, claim)).result.outcome).toBe('committed'); expect(typed(profile, 'SELECT _rowid_,note FROM target ORDER BY _rowid_')).toEqual(before); noPrivateObjects(profile);
  });

  it('selfFK、外部FK/view/trigger按原SQL保留，复制与DROP不会触发DELETE/cascade或审计', async () => {
    const profile = fixture("CREATE TABLE target(id INTEGER PRIMARY KEY,pid INTEGER REFERENCES target(id),note TEXT); CREATE TABLE child(pid INTEGER REFERENCES TARGET(id) ON DELETE CASCADE); CREATE TABLE audit(n TEXT); CREATE VIEW kept AS SELECT * FROM target; CREATE TRIGGER kept_delete AFTER DELETE ON TARGET BEGIN INSERT INTO audit VALUES('不能执行'); END; INSERT INTO target VALUES(1,NULL,'父'),(2,1,'子'); INSERT INTO child VALUES(2)"), kept = schema(profile).filter(row => ['child', 'audit', 'kept', 'kept_delete'].includes(String(row.name))), { claim } = await prepare(profile); expect((await apply(profile, claim)).result.outcome).toBe('committed'); disk(profile, db => { expect(db.prepare('SELECT * FROM child').all()).toEqual([{ pid: 2 }]); expect(db.prepare('SELECT * FROM audit').all()).toEqual([]); expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]); expect(db.prepare('SELECT * FROM kept ORDER BY id').all()).toHaveLength(2); }); expect(schema(profile).filter(row => kept.some(value => value.name === row.name)).map(({ rootpage: _root, ...row }) => row)).toEqual(kept.map(({ rootpage: _root, ...row }) => row)); noPrivateObjects(profile);
  });

  it('WR子表NULL-rowid重复tuple从一条增至两条时按完整具体PK识别新违规并回滚', async () => {
    const profile = fixture("PRAGMA foreign_keys=OFF; CREATE TABLE target(id INTEGER PRIMARY KEY,note TEXT) WITHOUT ROWID; CREATE TABLE child(pk INTEGER PRIMARY KEY,parentid TEXT REFERENCES target(id)) WITHOUT ROWID; INSERT INTO target VALUES(1,'原'); INSERT INTO child VALUES(1,'bad'),(2,'01'); PRAGMA foreign_keys=ON"), before = schema(profile), rows = typed(profile, 'SELECT id,note FROM target'); expect(disk(profile, db => db.prepare('PRAGMA foreign_key_check').all())).toHaveLength(1);
    const { claim } = await prepare(profile, [{ column: 'id', declaredType: 'TEXT' }]); expect((await apply(profile, claim)).result).toMatchObject({ outcome: 'rolled-back', fact: { rollbackAcknowledged: true, commitMayHaveBeenSent: false } }); expect(schema(profile)).toEqual(before); expect(typed(profile, 'SELECT id,note FROM target')).toEqual(rows); expect(disk(profile, db => db.prepare('PRAGMA foreign_key_check').all())).toHaveLength(1); noPrivateObjects(profile);
  });

  it('WR外键同数换行不能靠PRAGMA tuple multiset放行，REAL2.0父转TEXT使pk1修复但pk2新增违规须回滚', async () => {
    const profile = fixture("PRAGMA foreign_keys=OFF; CREATE TABLE target(id BLOB PRIMARY KEY,note TEXT) WITHOUT ROWID; CREATE TABLE child(pk INTEGER PRIMARY KEY,parentid BLOB REFERENCES target(id)) WITHOUT ROWID; INSERT INTO target VALUES(2.0,'原'); INSERT INTO child VALUES(1,'2.0'),(2,2); PRAGMA foreign_keys=ON"), before = schema(profile), data = typed(profile, 'SELECT typeof(id),id,note FROM target'); expect(disk(profile, db => db.prepare('SELECT typeof(id) AS storage FROM target').get()!.storage)).toBe('real'); expect(disk(profile, db => db.prepare('PRAGMA foreign_key_check').all())).toHaveLength(1);
    const { claim } = await prepare(profile, [{ column: 'id', declaredType: 'TEXT' }]); expect((await apply(profile, claim)).result).toMatchObject({ outcome: 'rolled-back', fact: { rollbackAcknowledged: true, commitMayHaveBeenSent: false } }); expect(schema(profile)).toEqual(before); expect(typed(profile, 'SELECT typeof(id),id,note FROM target')).toEqual(data); expect(disk(profile, db => db.prepare('SELECT pk,typeof(parentid) AS storage,parentid FROM child ORDER BY pk').all())).toEqual([{ pk: 1, storage: 'text', parentid: '2.0' }, { pk: 2, storage: 'integer', parentid: 2 }]); noPrivateObjects(profile);
  });

  it('既有WR违规具体行保持时允许默认值重建，不把所有既有违规一概禁用', async () => {
    const profile = fixture("PRAGMA foreign_keys=OFF; CREATE TABLE target(id INTEGER PRIMARY KEY,note TEXT) WITHOUT ROWID; CREATE TABLE child(pk TEXT PRIMARY KEY,parentid INTEGER REFERENCES target(id)) WITHOUT ROWID; INSERT INTO target VALUES(1,'原'); INSERT INTO child VALUES('同一违规',99); PRAGMA foreign_keys=ON"), before = disk(profile, db => db.prepare('PRAGMA foreign_key_check').all()), { claim } = await prepare(profile); expect(before).toHaveLength(1); expect((await apply(profile, claim)).result.outcome).toBe('committed'); expect(disk(profile, db => db.prepare('PRAGMA foreign_key_check').all())).toEqual(before); expect(disk(profile, db => db.prepare('SELECT * FROM child').all())).toEqual([{ pk: '同一违规', parentid: 99 }]); noPrivateObjects(profile);
  });

  it('目标本身为WR违规子表且PK实际获类型补丁时仅按已证明无损typed-key映射保原身份', async () => {
    const profile = fixture("PRAGMA foreign_keys=OFF; CREATE TABLE parent(id INTEGER PRIMARY KEY); CREATE TABLE target(pk INTEGER PRIMARY KEY,parentid INTEGER REFERENCES parent(id),note TEXT) WITHOUT ROWID; INSERT INTO parent VALUES(1); INSERT INTO target VALUES(2,99,'原'); PRAGMA foreign_keys=ON"), { claim } = await prepare(profile, [{ column: 'pk', declaredType: 'TEXT' }]); expect((await apply(profile, claim)).result.outcome).toBe('committed'); expect(disk(profile, db => db.prepare('SELECT typeof(pk) AS storage,pk,parentid,note FROM target').all())).toEqual([{ storage: 'text', pk: '2', parentid: 99, note: '原' }]); expect(disk(profile, db => db.prepare('PRAGMA foreign_key_check').all())).toHaveLength(1); noPrivateObjects(profile);
  });

  it('隐式复合父PK按原序映射，父NOCASE/INTEGER affinity与child大小写别名、NULL免检完整遵守', async () => {
    const profile = fixture("PRAGMA foreign_keys=OFF; CREATE TABLE target(id INTEGER PRIMARY KEY,note TEXT); INSERT INTO target VALUES(1,'原'); CREATE TABLE Parent(code TEXT COLLATE NOCASE,n INTEGER,PRIMARY KEY(code,n)) WITHOUT ROWID; CREATE TABLE Child(k TEXT COLLATE NOCASE,sub INTEGER,RefCode TEXT COLLATE BINARY,RefN TEXT,PRIMARY KEY(k,sub),FOREIGN KEY(REFCODE,REFN) REFERENCES PARENT) WITHOUT ROWID; INSERT INTO Parent VALUES('Ab',1); INSERT INTO Child VALUES('bad',9,'missing','1'),('good',1,'aB','01'),('null',2,NULL,'bad'); PRAGMA foreign_keys=ON"), before = disk(profile, db => db.prepare('PRAGMA foreign_key_check').all()), { claim } = await prepare(profile); expect(before).toHaveLength(1); expect((await apply(profile, claim)).result.outcome).toBe('committed'); expect(disk(profile, db => db.prepare('PRAGMA foreign_key_check').all())).toEqual(before); expect(disk(profile, db => db.prepare('SELECT * FROM Child ORDER BY k COLLATE BINARY').all())).toHaveLength(3); noPrivateObjects(profile);
  });

  it('原序列缺失状态和负高水位均精确恢复，不取候选复制后的MAX代替', async () => {
    for (const value of [undefined, -7]) { const profile = fixture(); disk(profile, db => { db.exec("DELETE FROM sqlite_sequence WHERE name='target'"); if (value !== undefined) db.prepare('INSERT INTO sqlite_sequence(name,seq) VALUES(?,?)').run('target', BigInt(value)); }); const before = disk(profile, db => db.prepare('SELECT rowid,name,seq FROM sqlite_sequence ORDER BY rowid').all()), { claim } = await prepare(profile); expect((await apply(profile, claim)).result.outcome).toBe('committed'); expect(disk(profile, db => db.prepare('SELECT rowid,name,seq FROM sqlite_sequence ORDER BY rowid').all())).toEqual(before); noPrivateObjects(profile); }
  });

  it.each([[-9223372036854775808n, -9223372036854775808n], [-7n, 9223372036854775807n]])('序列原负rowid %s与有符号边界水位%s均不经Number准确恢复', async (rowid, seq) => {
    const profile = fixture(); disk(profile, db => db.prepare("UPDATE main.sqlite_sequence SET rowid=?,seq=? WHERE name='target'").run(rowid, seq));
    const sequence = () => disk(profile, db => { const statement = db.prepare('SELECT rowid,name,typeof(seq),seq FROM main.sqlite_sequence ORDER BY rowid'); statement.setReadBigInts(true); statement.setReturnArrays(true); return statement.all(); }), before = sequence(), { inspection, claim } = await prepare(profile);
    expect(inspection.sequence).toEqual({ present: true, value: seq.toString() }); expect((await apply(profile, claim)).result).toMatchObject({ outcome: 'committed', definitionVerified: true }); expect(sequence()).toEqual(before); noPrivateObjects(profile);
  });

  it('inspect/preview之后合法数据变化允许，写锁COUNT与完整copy/verify记录实际全部行', async () => {
    const profile = fixture("CREATE TABLE target(id INTEGER PRIMARY KEY,note TEXT); INSERT INTO target VALUES(1,'原')"), { claim } = await prepare(profile); disk(profile, db => db.exec("INSERT INTO target VALUES(2,'后来')")); expect((await apply(profile, claim)).result).toMatchObject({ outcome: 'committed', fact: { sourceRows: '2', copiedRows: '2', verifiedRows: '2' } }); expect(disk(profile, db => db.prepare('SELECT note FROM target ORDER BY id').all())).toEqual([{ note: '原' }, { note: '后来' }]); noPrivateObjects(profile);
  });

  it('外部DDL/drop-create同名即使root复用也拒绝旧预览，写锁后0个计划语句并真实ROLLBACK', async () => {
    const profile = fixture("CREATE TABLE target(id INTEGER PRIMARY KEY,note TEXT); INSERT INTO target VALUES(1,'原')"), { claim } = await prepare(profile); disk(profile, db => db.exec("DROP TABLE target; CREATE TABLE target(id INTEGER PRIMARY KEY,note TEXT); INSERT INTO target VALUES(1,'新表')")); const before = schema(profile); expect((await apply(profile, claim)).result).toMatchObject({ outcome: 'rolled-back', fact: { completedStatements: 0, sourceRows: '0', rollbackAcknowledged: true } }); expect(schema(profile)).toEqual(before); expect(disk(profile, db => db.prepare('SELECT note FROM target').get()!.note)).toBe('新表'); noPrivateObjects(profile);
  });

  it('beforeCOMMIT事实持久化失败仍真实整批ROLLBACK，cleanup回调异常不能冒泡变not-sent', async () => {
    const profile = fixture(), before = schema(profile), rows = typed(profile), { claim } = await prepare(profile), ownControl = control(); ownControl.beginCleanup = () => { throw Error('准确cleanup回调异常'); }; const operation = await apply(profile, claim, { control: ownControl, record: fact => { if (fact.phase === 'commit-pending') throw Error('准确持久化异常'); } }); expect(operation.result).toMatchObject({ outcome: 'rolled-back', cleanupWarning: true, fact: { rollbackAcknowledged: true, completedStatements: claim.compiled.sql.length, commitAcknowledged: false } }); expect(schema(profile)).toEqual(before); expect(typed(profile)).toEqual(rows);
  });

  it('进度撤销经原native取消收束后真实ROLLBACK，不能复用原query事务或遗留验证表', async () => {
    const profile = fixture(), before = schema(profile), rows = typed(profile), { claim } = await prepare(profile); let revoked = false; const result = await apply(profile, claim, { control: control(() => { if (revoked) throw Error('本轮准确撤销'); }), create: () => transport((message, forward) => { if (message.kind === 'rebuildProgress') revoked = true; forward(); }) }); expect(result.result).toMatchObject({ outcome: 'rolled-back', fact: { rollbackAcknowledged: true, commitMayHaveBeenSent: false } }); expect(schema(profile)).toEqual(before); expect(typed(profile)).toEqual(rows); expect(processes.at(-1)!.kills).toBe(0); noPrivateObjects(profile);
  });

  it('RO预览只读取元数据不CREATE试写；verify在全schema变化后立即拒绝', async () => {
    const profile = fixture(), before = schema(profile), { snapshot, plan } = await prepare(profile); expect(plan.sql.length).toBeGreaterThan(10); expect(schema(profile)).toEqual(before); expect(processes.every(record => record.sent.every(message => message.kind !== 'execute' || !/^\s*(?:CREATE|INSERT|DROP|ALTER|DELETE)\b/i.test(message.sql)))).toBe(true); disk(profile, db => db.exec('CREATE TABLE outside_change(n TEXT)')); const driver = await open(profile); await expect(verifySqliteTableRebuild(driver, snapshot, control())).rejects.toThrow('失效'); expect(driver.transaction).toBe(false);
  });

  it('三个隐藏alias全遮蔽且无真实IPK时inspect拒绝；去掉最后IPK类型时preview拒绝不可证明身份', async () => {
    const profile = fixture('CREATE TABLE target(rowid TEXT,_rowid_ TEXT,oid TEXT,note TEXT)'), driver = await open(profile); await expect(inspectSqliteTableRebuild(driver, profile, 'target', control())).rejects.toThrow('rowid'); expect(driver.transaction).toBe(false);
    const other = fixture('CREATE TABLE target(id INTEGER PRIMARY KEY,rowid TEXT,_rowid_ TEXT,oid TEXT,note TEXT)'), snapshot = await inspect(other), store = new SqliteTableRebuild(), inspection = store.publish(snapshot); expect(inspection.rowIdentity).toEqual({ kind: 'rowid', source: 'id' }); expect(() => store.preview(store.catalogue(inspection.catalogueId), [{ column: 'id', declaredType: 'INT' }], names())).toThrow('rowid');
  });

  it('空WITHOUT ROWID表仍完整核验且记录真实零，不要求有数据才能重建默认值', async () => {
    const profile = fixture("CREATE TABLE target(key TEXT PRIMARY KEY,note TEXT DEFAULT '旧') WITHOUT ROWID"), { claim } = await prepare(profile); expect((await apply(profile, claim)).result).toMatchObject({ outcome: 'committed', fact: { sourceRows: '0', copiedRows: '0', verifiedRows: '0' } }); expect(disk(profile, db => db.prepare("SELECT dflt_value FROM pragma_table_xinfo('target') WHERE name='note'").get()!.dflt_value)).toBe("'新默认'"); noPrivateObjects(profile);
  });

  it('原文件写锁拒绝BEGIN时严格not-sent，释放后不自动重试或重放计划', async () => {
    const profile = fixture(), { claim } = await prepare(profile), before = schema(profile), blocker = new DatabaseSync(profile.sqlite.filePath!); blocker.exec('BEGIN IMMEDIATE');
    try { expect((await apply(profile, claim)).result).toMatchObject({ outcome: 'not-sent', fact: { completedStatements: 0, sourceRows: '0', commitMayHaveBeenSent: false, rollbackAcknowledged: false } }); } finally { blocker.exec('ROLLBACK'); blocker.close(); }
    expect(schema(profile)).toEqual(before); expect(processes.at(-1)!.sent.filter(message => message.kind === 'execute' && message.sql === 'BEGIN IMMEDIATE')).toHaveLength(1); noPrivateObjects(profile);
  });

  it('完整计划拒绝把被污染的index/trigger目录SQL当作数据删除语句恢复', async () => {
    const profile = fixture(), { inspection } = await prepare(profile), original = schema(profile);
    for (const kind of ['index', 'trigger'] as const) { const source = structuredClone(inspection), target = source.relatedObjects.find(object => object.type === kind && object.sql !== null)!; target.sql = 'DELETE FROM main.outside'; expect(() => buildSqliteTableRebuildPlan(source, [{ column: 'note', default: { kind: 'none' } }], names())).toThrow(); }
    expect(schema(profile)).toEqual(original); expect(disk(profile, db => db.prepare('SELECT * FROM outside').all())).toEqual([{ id: 88, note: '外部' }]);
  });

  it.each([-1, 0])('原signed32 schema cookie %s真实读回后inspect/preview/verify/apply仍保持准确签名', async cookie => {
    const profile = fixture("CREATE TABLE target(id INTEGER PRIMARY KEY,note TEXT DEFAULT '旧'); INSERT INTO target VALUES(-7,'原值')"), original = typed(profile, 'SELECT _rowid_,id,note FROM target ORDER BY _rowid_');
    // 只有本例独占合成文件的setter关闭defensive；产品RO和writer仍按正常defensive=true打开。
    const setter = new DatabaseSync(profile.sqlite.filePath!, { defensive: false }); try { setter.exec('PRAGMA main.schema_version=' + cookie); expect(setter.prepare('PRAGMA main.schema_version').get()!.schema_version).toBe(cookie); } finally { setter.close(); }
    const { snapshot, claim } = await prepare(profile); expect(snapshot.facts.schemaVersion).toBe(String(cookie)); const verifier = await open(profile); await expect(verifySqliteTableRebuild(verifier, snapshot, control())).resolves.toBeUndefined(); expect(verifier.transaction).toBe(false); await verifier.close();
    expect((await apply(profile, claim)).result).toMatchObject({ outcome: 'committed', definitionVerified: true, fact: { sourceRows: '1', copiedRows: '1', verifiedRows: '1' } }); expect(typed(profile, 'SELECT _rowid_,id,note FROM target ORDER BY _rowid_')).toEqual(original); expect(disk(profile, db => db.prepare("SELECT dflt_value FROM pragma_table_xinfo('target') WHERE name='note'").get()!.dflt_value)).toBe("'新默认'"); noPrivateObjects(profile);
  });

  it('schema cookie单独从零变负而目录/root原文不变也使旧预览失效，不能忽略负号签名', async () => {
    const profile = fixture("CREATE TABLE target(id INTEGER PRIMARY KEY,note TEXT); INSERT INTO target VALUES(1,'原')"), setter = new DatabaseSync(profile.sqlite.filePath!, { defensive: false }); try { setter.exec('PRAGMA main.schema_version=0'); } finally { setter.close(); }
    const { claim } = await prepare(profile), before = schema(profile), changed = new DatabaseSync(profile.sqlite.filePath!, { defensive: false }); try { changed.exec('PRAGMA main.schema_version=-1'); expect(changed.prepare('PRAGMA main.schema_version').get()!.schema_version).toBe(-1); } finally { changed.close(); }
    expect((await apply(profile, claim)).result).toMatchObject({ outcome: 'rolled-back', fact: { completedStatements: 0, sourceRows: '0', rollbackAcknowledged: true } }); expect(schema(profile)).toEqual(before); noPrivateObjects(profile);
  });

  it('TTL后的在途pin仍计预算，显式release命中过期原对象且阻止继续预览', async () => {
    const profile = fixture(), snapshot = await inspect(profile), store = new SqliteTableRebuild(), inspection = store.publish(snapshot), catalogue = store.catalogue(inspection.catalogueId), pin = store.pin(catalogue); vi.useFakeTimers(); vi.setSystemTime(Date.now() + 6 * 60 * 1000); expect(() => store.catalogue(inspection.catalogueId)).toThrow('失效'); expect(() => pin.check()).not.toThrow(); store.release({ catalogueId: inspection.catalogueId }); expect(() => pin.check()).toThrow('失效'); expect(() => store.preview(catalogue, [{ column: 'note', default: { kind: 'none' } }], names())).toThrow('失效'); pin.release(); pin.release();
  });

  it('299999ms签预览再等目录TTL后claim/pin重新预留真实字节，最后释放只扣一次且不能绕过64MiB', async () => {
    const profile = fixture("CREATE TABLE target(id INTEGER PRIMARY KEY,note TEXT DEFAULT '" + '界'.repeat(100000) + "')"), snapshot = await inspect(profile), store = new SqliteTableRebuild(); vi.useFakeTimers(); const started = Date.now(), inspection = store.publish(snapshot), catalogue = store.catalogue(inspection.catalogueId), bytes = catalogue.bytes, budget = () => (store as unknown as { catalogueBytes: number }).catalogueBytes;
    expect(bytes).toBeGreaterThan(1000000); vi.setSystemTime(started + 299999); const preview = store.preview(catalogue, [{ column: 'note', default: { kind: 'none' } }], names()); vi.setSystemTime(started + 300001); const claim = store.claim({ previewId: preview.previewId, taskId: '过期目录提交', confirmation: preview.confirmation }); expect(budget()).toBe(0); const first = store.pin(claim.catalogue); expect(budget()).toBe(bytes);
    let filled = 0; for (;;) { try { store.publish(snapshot); filled++; } catch (reason) { expect(String(reason)).toContain('预算'); break; } } expect(filled).toBeGreaterThan(0); expect(filled).toBeLessThan(63); const full = budget(); expect(full).toBeLessThanOrEqual(sqliteTableRebuildLimits.catalogueBytes); first.release(); first.release(); expect(budget()).toBe(full - bytes);
    const replacement = store.publish(snapshot); expect(budget()).toBe(full); expect(() => store.pin(claim.catalogue)).toThrow('预算'); expect(budget()).toBe(full); store.release({ catalogueId: replacement.catalogueId }); const second = store.pin(claim.catalogue); expect(budget()).toBe(full); store.release({ catalogueId: claim.catalogue.id }); expect(() => second.check()).toThrow('失效'); second.release(); second.release(); expect(budget()).toBe(full - bytes); expect(budget()).toBeGreaterThanOrEqual(0);
  });
});
