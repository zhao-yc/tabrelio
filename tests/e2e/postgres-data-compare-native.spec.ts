import { postgresBatchSyncZh as batchSync } from '../../src/renderer/locales/sqliteBatchSync.zh-CN';
import { randomUUID } from 'node:crypto';
import { dataCompareMappingZh as mapping } from '../../src/renderer/locales/dataCompareMapping.zh-CN';
import { dataCompareBatchZh as batch } from '../../src/renderer/locales/dataCompareBatch.zh-CN';
import { dataCompareBatchProfilesZh as batchProfiles, dataCompareProfilesZh as profiles } from '../../src/renderer/locales/dataCompareProfiles.zh-CN';
import { Client } from 'pg';
import { confirmOwnedDesktopExit, expect, ownedDesktopResources, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';
import { zh } from '../../src/renderer/locales/zh-CN';
import { postgresDataCompareZh as text, postgresDataSyncZh as sync } from '../../src/shared/postgresDataCompare';
import type { PostgresConnectionProfile } from '../../src/shared/contracts';
import type { PostgresBatchSyncPreviewInput } from '../../src/shared/postgresBatchSync';

test.skip(process.env.DBARK_POSTGRES_DATA_COMPARE_NATIVE !== '1', '仅运行本轮隔离 PostgreSQL 数据比较');
test.use({ preserveOnUnconfirmedExit: true, trace: 'off', screenshot: 'off', video: 'off' });
test.describe.configure({ timeout: 120000, retries: 0 });

test('PostgreSQL 多表同步在同库及跨库复用快照并取消下一表等待', async ({}, info) => {
  const database = process.env.DBARK_POSTGRES_TEST_DATABASE ?? '', targetDatabase = process.env.DBARK_POSTGRES_COMPARE_TARGET ?? '';
  const user = process.env.DBARK_POSTGRES_TEST_USER, password = process.env.DBARK_POSTGRES_TEST_PASSWORD ?? '';
  const port = Number(process.env.DBARK_POSTGRES_TEST_PORT);
  if (!['darwin', 'win32'].includes(process.platform) || info.config.workers !== 1 || info.retry ||
      process.env.DBARK_INTEGRATION_ENABLED !== '1' || !/^tabrelio_pg_[a-f0-9]{12}$/.test(database) || targetDatabase !== database + '_target' ||
      user !== database || !/^[a-f0-9]{64}$/.test(password) || !Number.isInteger(port) || port <= 1024 || port > 65535 ||
      ['DBARK_EXECUTABLE_PATH', 'DBARK_DEV_URL', 'DBARK_USER_DATA'].some(key => process.env[key]))
    throw Error('只允许隔离源码 Electron 和本轮 SSH 回环实库');
  const { page } = ownedDesktopResources(info);
  const connection = { host: '127.0.0.1', port, user, password, connectionTimeoutMillis: 1500 };
  const left = new Client({ ...connection, database }), right = new Client({ ...connection, database: targetDatabase });
  const profile = (name: string, db: string): PostgresConnectionProfile => ({
    id: '', dialect: 'postgresql', name, group: '', color: '#123456', host: '127.0.0.1', port, user, password,
    database: db, rememberPassword: false,
  });
  try {
    await left.connect(); await right.connect();
    const ids = await page.evaluate(async profiles => {
      const saved: string[] = [];
      for (const input of profiles) saved.push((await window.dbark.invoke('connections.save', input)).id);
      return saved;
    }, [profile('批量快照来源', database), profile('批量快照目标', targetDatabase)]);
    for (const shared of [true, false]) {
      const prefix = 'snapshot_pg_' + (shared ? 'local' : 'remote');
      const table = (side: string, name: string) => `"public"."${prefix}_${side}_${name}"`;
      const targetClient = shared ? left : right;
      for (const name of ['a', 'b']) {
        await left.query(`CREATE TABLE ${table('source', name)}(id int PRIMARY KEY, note text);
          INSERT INTO ${table('source', name)} VALUES (1,'来源旧值');`);
        await targetClient.query(`CREATE TABLE ${table('target', name)}(id int PRIMARY KEY, note text);
          INSERT INTO ${table('target', name)} VALUES (1,'目标旧值');`);
      }
      const input = { source: { connectionId: ids[0], database },
        target: { connectionId: ids[shared ? 0 : 1], database: shared ? database : targetDatabase },
        pairs: ['a', 'b'].map(name => ({ source: table('source', name), target: table('target', name) })),
        actions: ['update'], taskId: randomUUID() } satisfies PostgresBatchSyncPreviewInput;
      const preview = (taskId: string) => page.evaluate(value => window.dbark.invoke('postgres.compareData.batchPreview', value), { ...input, taskId });
      const waitForLock = () => expect.poll(async () => (await right.query(`SELECT EXISTS (
        SELECT FROM pg_stat_activity WHERE datname=$1 AND wait_event_type='Lock' AND query LIKE $2
      ) AS waiting`, [database, '%' + table('source', 'b') + '%'])).rows[0].waiting).toBe(true);
      const lock = () => left.query(`BEGIN; LOCK TABLE ${table('source', 'b')} IN ACCESS EXCLUSIVE MODE`);
      await lock();
      const pending = preview(input.taskId);
      void pending.catch(() => undefined);
      await waitForLock();
      await left.query(`UPDATE ${table('source', 'b')} SET note='来源新值'`);
      await targetClient.query(`UPDATE ${table('target', 'b')} SET note='目标新值'`);
      await left.query('COMMIT');
      const plan = await pending;
      expect(plan?.counts).toEqual({ insert: 0, update: 2, delete: 0 });
      expect(plan?.tables[1].rows[0].cells).toEqual([
        { sourceColumn: 'note', targetColumn: 'note', source: '来源旧值', target: '目标旧值' },
      ]);
      expect(await page.evaluate(value => window.dbark.invoke('postgres.compareData.batchApply', value),
        { taskId: randomUUID(), previewId: plan!.previewId, confirmation: plan!.confirmation }))
        .toMatchObject({ outcome: 'notSent', message: expect.stringContaining('原记录已被修改') });
      expect((await targetClient.query(`SELECT note FROM ${table('target', 'a')}`)).rows).toEqual([{ note: '目标旧值' }]);

      if (!shared) {
        const taskId = randomUUID();
        await lock();
        const cancelled = preview(taskId).then(() => '', reason => String(reason));
        await waitForLock();
        await page.evaluate(value => window.dbark.invoke('query.cancel', { taskId: value }), taskId);
        expect(await cancelled).toContain('已取消');
        await left.query('ROLLBACK');
        const latest = await preview(randomUUID());
        expect(latest?.tables[1].rows[0].cells).toEqual([
          { sourceColumn: 'note', targetColumn: 'note', source: '来源新值', target: '目标新值' },
        ]);
      }
    }
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) {
    retainOwnedDesktopResources(info);
    throw error;
  } finally { await Promise.allSettled([left.end(), right.end()]); }
});

test('PostgreSQL 多表差异同步按外键顺序处理父子记录及可延迟的引用环', async ({}, info) => {
  const database = process.env.DBARK_POSTGRES_TEST_DATABASE ?? '', targetDatabase = process.env.DBARK_POSTGRES_COMPARE_TARGET ?? '';
  const user = process.env.DBARK_POSTGRES_TEST_USER, password = process.env.DBARK_POSTGRES_TEST_PASSWORD ?? '';
  const port = Number(process.env.DBARK_POSTGRES_TEST_PORT);
  if (!['darwin', 'win32'].includes(process.platform) || info.config.workers !== 1 || info.retry ||
      process.env.DBARK_INTEGRATION_ENABLED !== '1' || !/^tabrelio_pg_[a-f0-9]{12}$/.test(database) || targetDatabase !== database + '_target' ||
      user !== database || !/^[a-f0-9]{64}$/.test(password) || !Number.isInteger(port) || port <= 1024 || port > 65535 ||
      ['DBARK_EXECUTABLE_PATH', 'DBARK_DEV_URL', 'DBARK_USER_DATA'].some(key => process.env[key]))
    throw Error('只允许隔离源码 Electron 和本轮 SSH 回环实库');
  const { page } = ownedDesktopResources(info);
  const connection = { host: '127.0.0.1', port, user, password, connectionTimeoutMillis: 1500 };
  const left = new Client({ ...connection, database }), right = new Client({ ...connection, database: targetDatabase });
  const table = (name: string) => `"public"."sync_fk_${name}"`;
  const profile = (name: string, db: string): PostgresConnectionProfile => ({
    id: '', dialect: 'postgresql', name, group: '', color: '#123456', host: '127.0.0.1', port, user, password,
    database: db, rememberPassword: false,
  });
  try {
    await left.connect(); await right.connect();
    await left.query(`
      CREATE TABLE ${table('src_parent')}(zone int, id int, note text, PRIMARY KEY(zone,id));
      CREATE TABLE ${table('src_child')}(id int PRIMARY KEY, zone int, parent_id int, note text);
      INSERT INTO ${table('src_parent')} VALUES (1,3,'新增父记录'),(1,9,'更新父记录');
      INSERT INTO ${table('src_child')} VALUES (100,1,3,'重绑'),(300,1,3,'新增'),(999,1,9,'保留');
      CREATE TABLE ${table('src_cycle_a')}(id int PRIMARY KEY, peer int);
      CREATE TABLE ${table('src_cycle_b')}(id int PRIMARY KEY, peer int);
      INSERT INTO ${table('src_cycle_a')} VALUES (1,1);
      INSERT INTO ${table('src_cycle_b')} VALUES (1,2);
      CREATE TABLE ${table('src_key')}(id int PRIMARY KEY, code text UNIQUE);
      INSERT INTO ${table('src_key')} VALUES (20,'固定业务键');
    `);
    await right.query(`
      CREATE TABLE ${table('parent')}(zone int, id int, note text, PRIMARY KEY(zone,id)) PARTITION BY RANGE(zone);
      CREATE TABLE ${table('z_parent_leaf')} PARTITION OF ${table('parent')} FOR VALUES FROM (0) TO (10);
      CREATE TABLE ${table('a_child')}(id int PRIMARY KEY, zone int, parent_id int, note text,
        CONSTRAINT child_parent FOREIGN KEY(zone,parent_id) REFERENCES ${table('parent')}(zone,id) ON DELETE RESTRICT);
      CREATE TABLE ${table('external')}(zone int, parent_id int,
        CONSTRAINT outside_parent FOREIGN KEY(zone,parent_id) REFERENCES ${table('parent')}(zone,id));
      INSERT INTO ${table('parent')} VALUES (1,1,'旧父记录'),(1,2,'依赖未选'),(1,9,'父记录');
      INSERT INTO ${table('a_child')} VALUES (100,1,1,'待重绑'),(200,1,2,'待删除'),(999,1,9,'保留');
      INSERT INTO ${table('external')} VALUES (1,2);
      CREATE TABLE ${table('cycle_a')}(id int PRIMARY KEY, peer int);
      CREATE TABLE ${table('cycle_b')}(id int PRIMARY KEY, peer int);
      ALTER TABLE ${table('cycle_a')} ADD CONSTRAINT a_depends FOREIGN KEY(peer) REFERENCES ${table('cycle_b')}(id) DEFERRABLE;
      ALTER TABLE ${table('cycle_b')} ADD CONSTRAINT b_depends FOREIGN KEY(peer) REFERENCES ${table('cycle_a')}(id) DEFERRABLE;
      CREATE TABLE ${table('key_parent')}(id int PRIMARY KEY, code text UNIQUE);
      CREATE TABLE ${table('key_child')}(parent_id int CONSTRAINT cascade_key REFERENCES ${table('key_parent')}(id) ON UPDATE CASCADE);
      INSERT INTO ${table('key_parent')} VALUES (10,'固定业务键');
      INSERT INTO ${table('key_child')} VALUES (10);
    `);
    const ids = await page.evaluate(async profiles => {
      const saved: string[] = [];
      for (const input of profiles) saved.push((await window.dbark.invoke('connections.save', input)).id);
      return saved;
    }, [profile('外键同步来源', database), profile('外键同步目标', targetDatabase)]);
    const source = { connectionId: ids[0], database }, target = { connectionId: ids[1], database: targetDatabase };
    const run = async (pairs: PostgresBatchSyncPreviewInput['pairs'], actions: PostgresBatchSyncPreviewInput['actions'],
      counts: { insert: number; update: number; delete: number }) => {
      const plan = await page.evaluate(input => window.dbark.invoke('postgres.compareData.batchPreview', input),
        { source, target, pairs, actions, taskId: randomUUID() });
      expect(plan?.counts).toEqual(counts);
      return page.evaluate(input => window.dbark.invoke('postgres.compareData.batchApply', input),
        { previewId: plan!.previewId, confirmation: plan!.confirmation, taskId: randomUUID() });
    };
    const selected = [{ source: table('src_child'), target: table('a_child') }, { source: table('src_parent'), target: table('z_parent_leaf') }];
    const contents = async () => [
      (await right.query(`SELECT id,note FROM ${table('parent')} ORDER BY id`)).rows,
      (await right.query(`SELECT id,parent_id,note FROM ${table('a_child')} ORDER BY id`)).rows,
    ];
    const original = await contents();
    const syncBoth = () => run(selected, ['insert', 'update', 'delete'], { insert: 2, update: 2, delete: 3 });
    expect(await syncBoth()).toMatchObject({ outcome: 'rolledBack', message: expect.stringContaining('outside_parent') });
    expect(await contents()).toEqual(original);
    expect((await right.query(`SELECT parent_id FROM ${table('external')}`)).rows).toEqual([{ parent_id: 2 }]);
    await right.query(`DELETE FROM ${table('external')} WHERE parent_id=2`);
    const applied = await syncBoth();
    expect(applied, applied.message).toMatchObject({ outcome: 'committed', affected: 7 });
    expect(await contents()).toEqual([
      [{ id: 3, note: '新增父记录' }, { id: 9, note: '更新父记录' }],
      [{ id: 100, parent_id: 3, note: '重绑' }, { id: 300, parent_id: 3, note: '新增' }, { id: 999, parent_id: 9, note: '保留' }],
    ]);

    const cycle = ['a', 'b'].map(name => ({ source: table('src_cycle_' + name), target: table('cycle_' + name) }));
    const add = () => run(cycle, ['insert'], { insert: 2, update: 0, delete: 0 });
    expect(await add()).toMatchObject({ outcome: 'rolledBack', message: expect.stringContaining('b_depends') });
    const cycleRows = async () => (await right.query(`SELECT * FROM ${table('cycle_a')} UNION ALL SELECT * FROM ${table('cycle_b')}`)).rows;
    expect(await cycleRows()).toEqual([]);
    await left.query(`UPDATE ${table('src_cycle_b')} SET peer=1`);
    const added = await add();
    expect(added, added.message).toMatchObject({ outcome: 'committed', affected: 2 });
    expect(await cycleRows()).toEqual([{ id: 1, peer: 1 }, { id: 1, peer: 1 }]);
    await left.query(`DELETE FROM ${table('src_cycle_a')}; DELETE FROM ${table('src_cycle_b')}`);
    expect(await run(cycle, ['delete'], { insert: 0, update: 0, delete: 2 })).toMatchObject({ outcome: 'committed', affected: 2 });
    expect(await cycleRows()).toEqual([]);

    expect(await run([{ source: table('src_key'), target: table('key_parent'), mapping: [
      { source: 'code', target: 'code', key: true }, { source: 'id', target: 'id', key: false },
    ] }], ['update'], { insert: 0, update: 1, delete: 0 })).toMatchObject({ outcome: 'notSent', message: expect.stringContaining('cascade_key') });
    expect((await right.query(`SELECT parent_id FROM ${table('key_child')}`)).rows).toEqual([{ parent_id: 10 }]);
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) {
    retainOwnedDesktopResources(info);
    throw error;
  } finally { await Promise.allSettled([left.end(), right.end()]); }
});

test('PostgreSQL 分区表比较后按物理叶分区同步差异并验证整批回滚', async ({}, info) => {
  const database = process.env.DBARK_POSTGRES_TEST_DATABASE ?? '', targetDatabase = process.env.DBARK_POSTGRES_COMPARE_TARGET ?? '';
  const user = process.env.DBARK_POSTGRES_TEST_USER, password = process.env.DBARK_POSTGRES_TEST_PASSWORD ?? '';
  const port = Number(process.env.DBARK_POSTGRES_TEST_PORT);
  if (!['darwin', 'win32'].includes(process.platform) || info.config.workers !== 1 || info.retry ||
      process.env.DBARK_INTEGRATION_ENABLED !== '1' || !/^tabrelio_pg_[a-f0-9]{12}$/.test(database) || targetDatabase !== database + '_target' ||
      user !== database || !/^[a-f0-9]{64}$/.test(password) || !Number.isInteger(port) || port <= 1024 || port > 65535 ||
      ['DBARK_EXECUTABLE_PATH', 'DBARK_DEV_URL', 'DBARK_USER_DATA'].some(key => process.env[key]))
    throw Error('只允许隔离源码 Electron 和本轮 SSH 回环实库');
  const { page } = ownedDesktopResources(info);
  const connection = { host: '127.0.0.1', port, user, password, connectionTimeoutMillis: 1500 };
  const left = new Client({ ...connection, database }), right = new Client({ ...connection, database: targetDatabase });
  const table = (name: string) => `"public"."sync_p_${name}"`;
  const profile = (name: string, db: string): PostgresConnectionProfile => ({
    id: '', dialect: 'postgresql', name, group: '', color: '#123456', host: '127.0.0.1', port, user, password,
    database: db, rememberPassword: false,
  });
  try {
    await left.connect(); await right.connect();
    await left.query(`
      CREATE TABLE ${table('src')} (zone int, id bigint, note text, PRIMARY KEY(zone,id));
      CREATE TABLE ${table('src_leaf')} (LIKE ${table('src')} INCLUDING ALL);
      INSERT INTO ${table('src')} VALUES (1,1,'选中更新'),(2,4,'选中新增'),(11,3,'保留');
      INSERT INTO ${table('src_leaf')} VALUES (1,1,'仅叶分区');
      CREATE TABLE ${table('src_move')} (code bigint, region int, content text);
      INSERT INTO ${table('src_move')} VALUES (9007199254740993,52,'移动');
      CREATE TABLE ${table('src_plain')} (id int PRIMARY KEY, note text);
      INSERT INTO ${table('src_plain')} VALUES (1,'拒绝');
    `);
    await right.query(`
      CREATE TABLE ${table('root')} (zone int, id bigint, note text, PRIMARY KEY(zone,id)) PARTITION BY RANGE(zone);
      CREATE TABLE ${table('branch')} PARTITION OF ${table('root')} FOR VALUES FROM (0) TO (10) PARTITION BY LIST(id);
      CREATE TABLE ${table('first')} PARTITION OF ${table('branch')} FOR VALUES IN (1);
      CREATE TABLE ${table('keep')} PARTITION OF ${table('branch')} DEFAULT;
      CREATE TABLE ${table('outside')} PARTITION OF ${table('root')} DEFAULT;
      INSERT INTO ${table('root')} VALUES (1,1,'旧'),(2,2,'选中删除'),(11,3,'保留');
      CREATE TABLE ${table('move')} (id bigint, zone int, note text, untouched text) PARTITION BY RANGE(zone);
      CREATE TABLE ${table('move_low')} PARTITION OF ${table('move')} FOR VALUES FROM (0) TO (40);
      CREATE TABLE ${table('move_high')} PARTITION OF ${table('move')} FOR VALUES FROM (40) TO (60);
      INSERT INTO ${table('move')} VALUES (9007199254740993,1,'旧值','保留原值');
      CREATE TABLE ${table('plain')} (id int PRIMARY KEY, note text CONSTRAINT local_guard CHECK (note <> '拒绝'));
      INSERT INTO ${table('plain')} VALUES (1,'原值');
    `);
    const ids = await page.evaluate(async profiles => {
      const saved: string[] = [];
      for (const input of profiles) saved.push((await window.dbark.invoke('connections.save', input)).id);
      return saved;
    }, [profile('分区比较来源', database), profile('分区比较目标', targetDatabase)]);
    const source = { connectionId: ids[0], database }, target = { connectionId: ids[1], database: targetDatabase };
    const read = async (from: string, into: string, filter?: { column: string; text: string }) => page.evaluate(input =>
      window.dbark.invoke('postgres.compareData', input),
      { source: { ...source, table: table(from) }, target: { ...target, table: table(into) }, ...(filter ? { filter } : {}), taskId: randomUUID() });
    const compare = async (from = 'src', into = 'root', filter: { column: string; text: string } | undefined = { column: 'note', text: '选中' }) => {
      const report = await read(from, into, filter);
      expect(report.syncSnapshotId).toBeTruthy();
      if (filter?.text) expect(report.filterScope).toBe('either-side');
      const snapshotId = report.syncSnapshotId!;
      const preview = await page.evaluate(input => window.dbark.invoke('postgres.compareData.syncPreview', input),
        { snapshotId, selected: report.differences.map((_, i) => i) });
      return { snapshotId, preview };
    };
    const apply = ({ snapshotId, preview }: Awaited<ReturnType<typeof compare>>) => page.evaluate(input =>
      window.dbark.invoke('postgres.compareData.syncApply', input),
      { snapshotId, previewId: preview.previewId, confirmation: preview.confirmation, taskId: randomUUID() });
    const contents = async () => (await right.query(`SELECT id::text, note, tableoid::regclass::text AS leaf FROM ${table('root')} ORDER BY id`)).rows;
    const physical = (await right.query(`SELECT ctid::text, xmin::text FROM ${table('root')} WHERE id IN (1,3)`)).rows;
    expect(physical).toEqual([physical[0], physical[0]]);
    const stale = await compare();
    expect(stale.preview.counts).toEqual({ insert: 1, update: 1, delete: 1 });
    await right.query(`UPDATE ${table('keep')} SET note='选中但已改' WHERE id=2`);
    const changed = await contents();
    expect(await apply(stale)).toMatchObject({ outcome: 'notSent', message: expect.stringContaining('原记录已被修改') });
    expect(await contents()).toEqual(changed);
    const oldTree = await compare();
    await right.query(`CREATE TABLE ${table('extra')} PARTITION OF ${table('root')} FOR VALUES FROM (20) TO (30)`);
    expect(await apply(oldTree)).toMatchObject({ outcome: 'notSent', message: expect.stringMatching(/分区树|结构或权限/) });
    expect(await contents()).toEqual(changed);
    const applied = await apply(await compare());
    expect(applied, applied.message).toMatchObject({ outcome: 'committed', affected: 3 });
    expect(await contents()).toEqual([
      { id: '1', note: '选中更新', leaf: 'sync_p_first' }, { id: '3', note: '保留', leaf: 'sync_p_outside' },
      { id: '4', note: '选中新增', leaf: 'sync_p_keep' },
    ]);

    const previewBatch = (pairs: PostgresBatchSyncPreviewInput['pairs'], actions: PostgresBatchSyncPreviewInput['actions']) =>
      page.evaluate(input => window.dbark.invoke('postgres.compareData.batchPreview', input), { source, target, pairs, actions, taskId: randomUUID() });
    await left.query(`UPDATE ${table('src')} SET note='需要再次同步' WHERE id=1`);
    await expect(previewBatch([{ source: table('src'), target: table('branch') }, { source: table('src_leaf'), target: table('first') }], ['update']))
      .rejects.toThrow('分区范围重叠');
    const direct = await apply(await compare('src_leaf', 'first', { column: 'note', text: '' }));
    expect(direct, direct.message).toMatchObject({ outcome: 'committed', affected: 1 });
    await right.query(`CREATE FUNCTION ${table('noop')}() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RETURN NEW; END$$;
      CREATE TRIGGER reject_sync BEFORE UPDATE ON ${table('first')} FOR EACH ROW EXECUTE FUNCTION ${table('noop')}()`);
    expect(await apply(await compare('src', 'branch', { column: 'note', text: '' })))
      .toMatchObject({ outcome: 'notSent', message: expect.stringContaining('启用的触发器') });
    await right.query(`DROP TRIGGER reject_sync ON ${table('first')};
      CREATE TABLE ${table('ref')} (zone int, id bigint, FOREIGN KEY(zone,id) REFERENCES ${table('root')}(zone,id) ON DELETE CASCADE);
      INSERT INTO ${table('ref')} VALUES (1,1);`);
    await left.query(`UPDATE ${table('src_leaf')} SET note='非引用列更新' WHERE id=1`);
    const safeUpdate = await apply(await compare('src_leaf', 'first', { column: 'note', text: '' }));
    expect(safeUpdate, safeUpdate.message).toMatchObject({ outcome: 'committed', affected: 1 });
    await left.query(`DELETE FROM ${table('src_leaf')} WHERE id=1`);
    expect(await apply(await compare('src_leaf', 'first', { column: 'note', text: '' })))
      .toMatchObject({ outcome: 'notSent', message: expect.stringContaining('通过外键改写未选记录') });
    expect((await right.query(`SELECT id::text FROM ${table('ref')}`)).rows).toEqual([{ id: '1' }]);

    const pairs = [{ source: table('src_move'), target: table('move'), mapping: [
      { source: 'code', target: 'id', key: true }, { source: 'region', target: 'zone', key: false }, { source: 'content', target: 'note', key: false },
    ] }, { source: table('src_plain'), target: table('plain') }];
    const runBatch = async () => {
      const preview = await previewBatch(pairs, ['update']);
      expect(preview?.counts).toEqual({ insert: 0, update: 2, delete: 0 });
      return page.evaluate(input => window.dbark.invoke('postgres.compareData.batchApply', input),
        { previewId: preview!.previewId, confirmation: preview!.confirmation, taskId: randomUUID() });
    };
    const routed = async () => (await right.query(`SELECT zone,note,untouched,tableoid::regclass::text AS leaf FROM ${table('move')}`)).rows;
    const beforeMove = await routed();
    expect(await runBatch()).toMatchObject({ outcome: 'rolledBack', message: expect.stringContaining('local_guard') });
    expect(await routed()).toEqual(beforeMove);
    await left.query(`UPDATE ${table('src_plain')} SET note='通过' WHERE id=1`);
    const moved = await runBatch();
    expect(moved, moved.message).toMatchObject({ outcome: 'committed', affected: 2 });
    expect(await routed()).toEqual([{ zone: 52, note: '移动', untouched: '保留原值', leaf: 'sync_p_move_high' }]);
    expect((await right.query(`SELECT note FROM ${table('plain')}`)).rows).toEqual([{ note: '通过' }]);
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) {
    retainOwnedDesktopResources(info);
    throw error;
  } finally { await Promise.allSettled([left.end(), right.end()]); }
});

test('PostgreSQL 同库与跨库比较、原值分页、预算及取消', async ({}, info) => {
  const database = process.env.DBARK_POSTGRES_TEST_DATABASE ?? '', targetDatabase = process.env.DBARK_POSTGRES_COMPARE_TARGET ?? '';
  const latinDatabase = process.env.DBARK_POSTGRES_COMPARE_LATIN1;
  const user = process.env.DBARK_POSTGRES_TEST_USER, password = process.env.DBARK_POSTGRES_TEST_PASSWORD ?? '';
  const port = Number(process.env.DBARK_POSTGRES_TEST_PORT);
  if (!['darwin', 'win32'].includes(process.platform) || info.config.workers !== 1 || info.retry ||
      process.env.DBARK_INTEGRATION_ENABLED !== '1' || !/^tabrelio_pg_[a-f0-9]{12}$/.test(database) ||
      targetDatabase !== database + '_target' || (latinDatabase && latinDatabase !== database + '_latin') ||
      user !== database || !/^[a-f0-9]{64}$/.test(password) ||
      !Number.isInteger(port) || port <= 1024 || port > 65535 ||
      ['DBARK_EXECUTABLE_PATH', 'DBARK_DEV_URL', 'DBARK_USER_DATA'].some(key => process.env[key]))
    throw Error('只允许隔离源码 Electron 和本轮 SSH 回环实库');
  const { page } = ownedDesktopResources(info);
  const own = () => { if (ownedDesktopResources(info).page !== page) throw Error('测试窗口归属已变化'); };
  const config = { host: '127.0.0.1', port, user, password, ssl: false, connectionTimeoutMillis: 1500 };
  const left = new Client({ ...config, database }), right = new Client({ ...config, database: targetDatabase });
  const reader = new Client({ ...config, database });
  try {
    await left.connect(); await right.connect(); await reader.connect();
    const schema = 'CREATE SCHEMA "对照"; ';
    await left.query(schema + `CREATE TABLE "对照"."明细" (id bigint PRIMARY KEY, amount numeric, raw bytea, note text, moment timestamptz);
      CREATE TABLE "对照"."副本" (LIKE "对照"."明细" INCLUDING ALL);
      CREATE TABLE "对照"."分区" (LIKE "对照"."明细" INCLUDING ALL) PARTITION BY RANGE (id);
      CREATE TABLE "对照"."分区一" PARTITION OF "对照"."分区" FOR VALUES FROM (1) TO (100);
      CREATE TABLE "对照"."分区余" PARTITION OF "对照"."分区" DEFAULT;
      CREATE TABLE "对照"."行级权限" (LIKE "对照"."明细" INCLUDING ALL);
      ALTER TABLE "对照"."行级权限" ENABLE ROW LEVEL SECURITY;
      ALTER TABLE "对照"."行级权限" FORCE ROW LEVEL SECURITY;
      CREATE TABLE "对照"."超限" (LIKE "对照"."明细" INCLUDING ALL);
      CREATE TABLE "对照"."不兼容" (id bigint PRIMARY KEY, amount text, raw bytea, note text, moment timestamptz);
      CREATE TABLE "对照"."映射左"(code bigint, raw bytea, ignored text, scope text);
      INSERT INTO "对照"."映射左" VALUES (9223372036854775807,decode('00ff80','hex'),'忽略','命中');
      CREATE TABLE "对照"."筛选左"(id integer PRIMARY KEY, note text);
      INSERT INTO "对照"."筛选左" VALUES (1,'命中左'),(2,'未中左'),(3,'命中仅左'),(5,'外侧左');
      CREATE VIEW "对照"."视图" AS SELECT * FROM "对照"."明细";
      INSERT INTO "对照"."明细" SELECT i, i, NULL, '左', '2026-04-08T10:11:12.123456+08' FROM generate_series(1,26) i;
      INSERT INTO "对照"."明细" VALUES (101,0,NULL,'仅左',NULL),
        (9223372036854775807,9007199254740993.000000000000000001,decode('00ff80','hex'),NULL,NULL);
      INSERT INTO "对照"."副本" SELECT * FROM "对照"."明细";
      INSERT INTO "对照"."分区" SELECT * FROM "对照"."明细";
      INSERT INTO "对照"."超限" (id) SELECT i FROM generate_series(1,10001) i;`);
    await right.query(schema + `CREATE TABLE "对照"."明细" (note text, moment timestamptz, raw bytea, amount numeric, id bigint PRIMARY KEY);
      INSERT INTO "对照"."明细" (id,amount,raw,note,moment) SELECT i, i, NULL, '右', '2026-04-08T02:11:12.123456Z' FROM generate_series(1,26) i;
      INSERT INTO "对照"."明细" (id,amount,raw,note,moment) VALUES (102,0,NULL,'仅右',NULL),
        (9223372036854775807,9007199254740993.000000000000000002,decode('00ff81','hex'),'',NULL);
      CREATE TABLE "对照"."筛选右"(id integer PRIMARY KEY, note text);
      INSERT INTO "对照"."筛选右" VALUES (0,'外侧仅右'),(1,'未中右'),(2,'命中右'),(4,'命中仅右'),(5,'外侧右');
      CREATE TABLE "对照"."映射右"(identifier bigint, payload bytea, local_note text DEFAULT '右侧保留', scope text DEFAULT '范围外');
      INSERT INTO "对照"."映射右"(identifier,payload) VALUES (9223372036854775807,decode('00ff81','hex'));`);
    await right.query("ALTER DATABASE " + targetDatabase + " SET timezone = 'Pacific/Auckland'");

    const profileName = '对照隔离连接', secondProfile = '对照另一连接';
    const saveConnection = async (name: string, db: string) => {
      await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: zh.common.newConnection, exact: true }, own)).click();
      const form = page.getByRole('dialog', { name: zh.common.newConnection, exact: true });
      await form.getByLabel(zh.connections.text006, { exact: true }).fill(name);
      await form.getByRole('combobox').selectOption('postgresql');
      await form.getByLabel(zh.connections.text010, { exact: true }).fill(String(port));
      await form.getByLabel(zh.common.user, { exact: true }).fill(user);
      await form.getByLabel(zh.connections.text011, { exact: true }).fill(password);
      await form.getByLabel(zh.connections.text012, { exact: true }).fill(db);
      await form.getByLabel(zh.connections.text016, { exact: true }).uncheck();
      await form.getByRole('button', { name: zh.connections.text036, exact: true }).click();
      await expect(form).toBeHidden();
    };
    await saveConnection(profileName, database);
    await saveConnection(secondProfile, targetDatabase);
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: text.title, exact: true }, own)).click();
    const modal = page.getByRole('dialog', { name: text.title, exact: true });
    const side = (label: string, key: string) => modal.getByLabel(label + key, { exact: true });
    const choose = async (label: string, db: string, table: string) => {
      await side(label, text.database).selectOption(db);
      await side(label, text.table).selectOption('"对照"."' + table + '"');
    };
    const run = modal.getByRole('button', { name: text.run, exact: true });
    const summary = modal.getByRole('status').filter({ hasText: text.key });
    await side(text.source, text.connection).selectOption({ label: profileName });
    await side(text.target, text.connection).selectOption({ label: profileName });
    await choose(text.source, database, '明细');
    await choose(text.target, database, '副本');
    await expect(side(text.source, text.table).getByRole('option', { name: '"对照"."视图"', exact: true })).toHaveCount(0);
    await run.click();
    await expect(modal.getByText(text.shared, { exact: true })).toBeVisible();
    await expect(summary).toContainText('相同 28');

    await choose(text.target, database, '分区');
    await run.click();
    await expect(summary).toContainText('相同 28');

    await choose(text.source, database, '映射左');
    await choose(text.target, targetDatabase, '映射右');
    await modal.getByText(mapping.title, { exact: true }).click();
    const mapField = async (source: string, target: string, key: boolean) => {
      await modal.getByLabel(mapping.source, { exact: true }).selectOption(source);
      await modal.getByLabel(mapping.target, { exact: true }).selectOption(target);
      await modal.getByRole('button', { name: mapping.add, exact: true }).click();
      if (key) await modal.getByRole('checkbox', { name: mapping.key + ' ' + source, exact: true }).check();
    };
    await mapField('code', 'identifier', true);
    await mapField('raw', 'payload', false);
    await run.click();
    await expect(modal.getByRole('status')).toContainText('字段值不同 1');
    await expect(modal.getByRole('button', { name: sync.preview, exact: true })).toBeDisabled();
    await modal.getByRole('button', { name: text.details, exact: true }).click();
    const mappedDetails = modal.getByRole('group', { name: text.details, exact: true });
    await expect(mappedDetails).toContainText('raw → payload');
    await expect(mappedDetails).toContainText('AP+A');
    await expect(mappedDetails).toContainText('AP+B');
    await page.screenshot({ path: info.outputPath('PostgreSQL字段映射.png') });
    await modal.getByRole('button', { name: batch.open, exact: true }).click();
    const mappedOverview = page.getByRole('dialog', { name: batch.title, exact: true });
    await expect(mappedOverview.getByRole('button', { name: batch.customFields(2), exact: true })).toBeVisible();
    await mappedOverview.getByRole('button', { name: batch.run, exact: true }).click();
    await expect(mappedOverview.getByRole('table', { name: batch.result, exact: true })).toContainText('相同 0 · 仅左侧 0 · 仅右侧 0 · 字段值不同 1');
    await page.screenshot({ path: info.outputPath('PostgreSQL多表字段映射.png') });
    await mappedOverview.getByRole('button', { name: batch.return, exact: true }).click();
    const mappedKey = '9223372036854775807';
    await left.query(`INSERT INTO "对照"."映射左" SELECT i, decode('ab','hex'), '范围外', '范围外' FROM generate_series(1,10001) i`);
    await right.query(`INSERT INTO "对照"."映射右" SELECT i, decode('cd','hex'), '范围外', '范围外' FROM generate_series(1,10001) i`);
    const readMapped = async () => (await right.query(`SELECT identifier::text AS id, encode(payload,'hex') AS raw, local_note
      FROM "对照"."映射右" WHERE identifier=9223372036854775807`)).rows;
    await modal.getByLabel(text.filterColumn, { exact: true }).fill('scope');
    await modal.getByLabel(text.filterValue, { exact: true }).fill('命中');
    const prepareMapped = async () => {
      await run.click();
      await expect(modal.getByText(text.matchedScope, { exact: true })).toBeVisible();
      await expect(modal.getByRole('status')).toContainText('字段值不同 1');
      await modal.getByRole('checkbox', { name: sync.select + ' "' + mappedKey + '"', exact: true }).check();
      await modal.getByRole('button', { name: sync.preview, exact: true }).click();
      await expect(modal.getByRole('group', { name: sync.preview, exact: true })).toContainText('更新　"' + mappedKey + '"');
      await modal.getByLabel(sync.confirm, { exact: true }).fill(targetDatabase + '."对照"."映射右"');
    };
    const mappedApply = modal.getByRole('button', { name: sync.apply, exact: true });
    await prepareMapped();
    await right.query(`UPDATE "对照"."映射右" SET local_note='并发修改' WHERE identifier=9223372036854775807`);
    await mappedApply.click();
    await expect(modal.getByRole('alert')).toContainText('原记录已被修改');
    expect(await readMapped()).toEqual([{ id: mappedKey, raw: '00ff81', local_note: '并发修改' }]);
    await prepareMapped();
    await page.screenshot({ path: info.outputPath('PostgreSQL自定义字段单表同步.png') });
    await mappedApply.click();
    await expect(modal.getByRole('status').filter({ hasText: '已确认整批提交' })).toBeVisible();
    expect(await readMapped()).toEqual([{ id: mappedKey, raw: '00ff80', local_note: '并发修改' }]);
    expect((await right.query(`SELECT count(*)::integer AS total FROM "对照"."映射右"
      WHERE local_note='范围外' AND payload=decode('cd','hex')`)).rows).toEqual([{ total: 10001 }]);
    await modal.getByLabel(text.filterValue, { exact: true }).clear();
    await choose(text.source, database, '明细');
    await choose(text.target, targetDatabase, '明细');
    await run.click();
    await expect(modal.getByText(text.split, { exact: true })).toBeVisible();
    await expect(summary).toContainText('仅左侧 1 · 仅右侧 1 · 字段值不同 27');
    await modal.getByLabel(text.kind, { exact: true }).selectOption('different');
    await expect(modal.getByText('1 / 2', { exact: true })).toBeVisible();
    await modal.getByRole('row').filter({ has: page.getByRole('cell', { name: '"1"', exact: true }) })
      .getByRole('button', { name: text.details, exact: true }).click();
    await expect(modal.getByRole('group', { name: text.details, exact: true }).getByText('moment', { exact: false })).toHaveCount(0);
    await modal.getByRole('button', { name: text.next, exact: true }).click();
    await modal.getByRole('row').filter({ hasText: '9223372036854775807' }).getByRole('button', { name: text.details, exact: true }).click();
    const details = modal.getByRole('group', { name: text.details, exact: true });
    await expect(details).toContainText('9007199254740993.000000000000000001');
    await expect(details).toContainText('9007199254740993.000000000000000002');
    await expect(details).toContainText('BYTEA Base64 AP+A');
    await expect(details).toContainText('BYTEA Base64 AP+B');
    const note = details.getByRole('row').filter({ hasText: 'note' });
    await expect(note.getByRole('cell').first()).toHaveText('NULL');
    await expect(note.getByRole('cell').last()).toHaveText('""');
    await page.screenshot({ path: info.outputPath('PostgreSQL数据比较.png') });

    await side(text.target, text.connection).selectOption({ label: secondProfile });
    await choose(text.target, targetDatabase, '明细');
    await modal.getByText(profiles.title, { exact: true }).click();
    await modal.getByLabel(profiles.name, { exact: true }).fill('跨数据库');
    await modal.getByRole('button', { name: profiles.add, exact: true }).click();
    await expect(modal.getByText(profiles.saved, { exact: true })).toBeVisible();
    const swap = modal.getByRole('button', { name: profiles.swap, exact: true });
    await swap.click();
    await expect(details).toHaveCount(0);
    await expect(summary).toHaveCount(0);
    await expect(side(text.source, text.database)).toHaveValue(targetDatabase);
    await expect(side(text.target, text.database)).toHaveValue(database);
    await modal.getByRole('button', { name: profiles.apply, exact: true }).click();
    await expect(modal.getByText(profiles.applied, { exact: true })).toBeVisible();
    await expect(side(text.source, text.database)).toHaveValue(database);
    await expect(side(text.target, text.database)).toHaveValue(targetDatabase);
    await page.screenshot({ path: info.outputPath('PostgreSQL比较方案.png') });
    await modal.getByRole('button', { name: batch.open, exact: true }).click();
    const overview = page.getByRole('dialog', { name: batch.title, exact: true });
    const profilePanel = overview.locator('details').filter({ hasText: batchProfiles.title });
    await overview.getByText(batchProfiles.title, { exact: true }).click();
    await profilePanel.getByLabel(batchProfiles.name, { exact: true }).fill('日常校验');
    await profilePanel.getByRole('button', { name: batchProfiles.add, exact: true }).click();
    await expect(profilePanel.getByText(batchProfiles.saved, { exact: true })).toBeVisible();
    await overview.getByRole('button', { name: profiles.swap, exact: true }).click();
    await profilePanel.getByRole('button', { name: batchProfiles.apply, exact: true }).click();
    await expect(profilePanel.getByText(batchProfiles.applied, { exact: true })).toBeVisible();
    await expect(overview.getByText(batch.pending, { exact: true })).toHaveCount(1);
    const batchRun = overview.getByRole('button', { name: batch.run, exact: true });
    await batchRun.click();
    await expect(overview.getByRole('row').filter({ hasText: '"对照"."明细"' })).toContainText('仅左侧 1 · 仅右侧 1 · 字段值不同 27');
    await page.screenshot({ path: info.outputPath('PostgreSQL多表方案.png') });
    await overview.getByRole('button', { name: batch.return, exact: true }).click();
    await run.click();
    await expect(modal.getByText(text.split, { exact: true })).toBeVisible();
    await expect(summary).toContainText('仅左侧 1 · 仅右侧 1 · 字段值不同 27');

    await modal.getByLabel(text.filterColumn, { exact: true }).fill('id');
    await modal.getByLabel(text.filterValue, { exact: true }).fill('9223372036854775807');
    await run.click();
    await expect(summary).toContainText('左侧行数 1 · 右侧行数 1 · 相同 0 · 仅左侧 0 · 仅右侧 0 · 字段值不同 1');
    await expect(modal.getByText(text.matchedScope, { exact: true })).toBeVisible();
    await expect(modal.getByRole('button', { name: sync.preview, exact: true })).toBeDisabled();

    await choose(text.source, database, '筛选左');
    await choose(text.target, targetDatabase, '筛选右');
    await modal.getByLabel(text.filterColumn, { exact: true }).fill('note');
    await modal.getByLabel(text.filterValue, { exact: true }).fill('命中');
    await left.query(`INSERT INTO "对照"."筛选左" SELECT i, '范围外' FROM generate_series(1000,11000) i`);
    await right.query(`INSERT INTO "对照"."筛选右" SELECT i, '范围外' FROM generate_series(1000,11000) i`);
    const snapshotSessions = async () => (await reader.query(
      `SELECT datname,state,coalesce(wait_event_type,'') AS wait FROM pg_catalog.pg_stat_activity
        WHERE application_name='tabrelio' AND ((datname=$1 AND query LIKE '%"筛选左"%') OR (datname=$2 AND query LIKE '%"筛选右"%'))`,
      [database, targetDatabase],
    )).rows;
    const bothHeld = async () => {
      const sessions = await snapshotSessions();
      return sessions.some(row => row.datname === database && row.state === 'idle in transaction') &&
        sessions.some(row => row.datname === targetDatabase && row.state === 'active' && row.wait === 'Lock');
    };
    for (const cancel of [true, false]) {
      await right.query('BEGIN; LOCK TABLE "对照"."筛选右" IN ACCESS EXCLUSIVE MODE');
      try {
        await run.click();
        await expect.poll(bothHeld).toBe(true);
        if (cancel) {
          await modal.getByRole('button', { name: text.cancel, exact: true }).click();
          await expect(modal.getByRole('alert')).toContainText(text.cancelled);
          await expect.poll(snapshotSessions).toEqual([]);
        } else {
          await left.query(`UPDATE "对照"."筛选左" SET note='原快照建立后修改' WHERE id=2`);
        }
      } finally { await right.query('ROLLBACK'); }
    }
    await expect(modal.getByText(text.matchedScope, { exact: true })).toBeVisible();
    await expect(summary).toContainText('左侧行数 3 · 右侧行数 3 · 相同 0 · 仅左侧 1 · 仅右侧 1 · 字段值不同 2');
    const scopedChoices = modal.getByRole('checkbox', { name: new RegExp('^' + sync.select) });
    await expect(scopedChoices).toHaveCount(4);
    for (const checkbox of await scopedChoices.all()) await checkbox.check();
    await modal.getByRole('button', { name: sync.preview, exact: true }).click();
    await expect(modal.getByRole('group', { name: sync.preview, exact: true })).toContainText('插入 1 · 更新 2 · 删除 1');
    await left.query('UPDATE "对照"."筛选左" SET note=$1 WHERE id=1', ['预览后修改']);
    await modal.getByLabel(sync.confirm, { exact: true }).fill(targetDatabase + '."对照"."筛选右"');
    await mappedApply.click();
    await expect(modal.getByRole('status').filter({ hasText: '已确认整批提交' })).toBeVisible();
    expect((await right.query('SELECT * FROM "对照"."筛选右" WHERE id<1000 ORDER BY id')).rows).toEqual([
      { id: 0, note: '外侧仅右' }, { id: 1, note: '命中左' }, { id: 2, note: '未中左' }, { id: 3, note: '命中仅左' }, { id: 5, note: '外侧右' },
    ]);
    expect((await right.query(`SELECT count(*)::integer AS total FROM "对照"."筛选右"
      WHERE id>=1000 AND note='范围外'`)).rows).toEqual([{ total: 10001 }]);

    await choose(text.source, database, '明细');
    await side(text.target, text.connection).selectOption({ label: profileName });
    await choose(text.target, database, '超限');
    await modal.getByLabel(text.filterColumn, { exact: true }).fill('id');
    await modal.getByLabel(text.filterValue, { exact: true }).fill('10001');
    await run.click();
    await expect(modal.getByText(text.matchedScope, { exact: true })).toBeVisible();
    await expect(summary).toContainText('仅右侧 1');
    await expect(modal.getByRole('button', { name: sync.preview, exact: true })).toBeDisabled();
    await modal.getByLabel(text.filterValue, { exact: true }).clear();
    await modal.getByLabel(text.filterColumn, { exact: true }).clear();
    await run.click();
    await expect(modal.getByRole('alert')).toContainText('比较超过每侧');
    await expect(summary).toHaveCount(0);
    await choose(text.target, database, '不兼容');
    await run.click();
    await expect(modal.getByRole('alert')).toContainText('字段名及 PostgreSQL 声明类型须一致');
    await expect(summary).toHaveCount(0);

    await choose(text.target, database, '行级权限');
    await run.click();
    await expect(modal.getByRole('alert')).toContainText(/row-level security/i);
    await expect(summary).toHaveCount(0);

    // 持有真实排他锁，观察比较后端阻塞后取消；取消必须释放该后端并保留其它会话。
    await choose(text.target, database, '副本');
    await left.query('BEGIN; LOCK TABLE "对照"."副本" IN ACCESS EXCLUSIVE MODE');
    const waiting = async () => Number((await reader.query(`SELECT count(*) FROM pg_catalog.pg_stat_activity
      WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%"对照"."副本"%'`)).rows[0].count);
    await modal.getByRole('button', { name: batch.open, exact: true }).click();
    await overview.getByLabel(batch.source, { exact: true }).selectOption('"对照"."分区"');
    await overview.getByLabel(batch.target, { exact: true }).selectOption('"对照"."超限"');
    await overview.getByRole('button', { name: batch.add, exact: true }).click();
    await batchRun.click();
    await expect.poll(waiting).toBe(1);
    await overview.getByRole('button', { name: batch.cancel, exact: true }).click();
    await expect(overview.getByRole('status')).toHaveText(batch.cancelled);
    await expect.poll(waiting).toBe(0);
    await expect(overview.getByText(batch.pending, { exact: true })).toHaveCount(2);
    await overview.getByRole('button', { name: batch.return, exact: true }).click();
    await run.click();
    await expect.poll(waiting).toBe(1);
    await modal.getByRole('button', { name: text.cancel, exact: true }).click();
    await expect(modal.getByRole('alert')).toContainText(text.cancelled);
    await expect.poll(waiting).toBe(0);
    await left.query('ROLLBACK');
    await run.click();
    await expect(summary).toContainText('相同 28');
    for (const [client, raw] of [[left, '00ff80'], [right, '00ff81']] as const) {
      const value = await client.query('SELECT encode(raw,\'hex\') AS value FROM "对照"."明细" WHERE id=9223372036854775807');
      expect(value.rows[0].value).toBe(raw);
    }
    // 先制造唯一约束冲突。UPDATE 已执行后 INSERT 失败，整批回滚。
    await right.query('CREATE UNIQUE INDEX sync_amount_guard ON "对照"."明细" (amount) WHERE id >= 100');
    await side(text.target, text.connection).selectOption({ label: secondProfile });
    await choose(text.target, targetDatabase, '明细');
    const mark = async (kind: string, key: string) => {
      await modal.getByLabel(text.kind, { exact: true }).selectOption(kind);
      if (kind === 'different') await modal.getByRole('button', { name: text.next, exact: true }).click();
      await modal.getByRole('checkbox', { name: sync.select + ' "' + key + '"', exact: true }).check();
    };
    const preview = modal.getByRole('button', { name: sync.preview, exact: true });
    const apply = modal.getByRole('button', { name: sync.apply, exact: true });
    const confirm = modal.getByLabel(sync.confirm, { exact: true });
    const exact = targetDatabase + '."对照"."明细"';
    const current = async () => (await right.query(`SELECT id::text, amount::text, encode(raw,'hex') AS raw, note
      FROM "对照"."明细" WHERE id IN (1,101,102,9223372036854775807) ORDER BY id`)).rows;
    const original = await current();
    await run.click();
    await expect(summary).toContainText('字段值不同 27');
    await mark('source-only', '101');
    await mark('different', '9223372036854775807');
    await preview.click();
    await confirm.fill(exact);
    await apply.click();
    await expect(modal.getByRole('alert')).toContainText('整批已回滚');
    expect(await current()).toEqual(original);

    // 同值更新也改变物理行版本，旧比较不得写入。
    await run.click();
    await expect(summary).toContainText('字段值不同 27');
    await mark('different', '9223372036854775807');
    await preview.click();
    await right.query('UPDATE "对照"."明细" SET note=note WHERE id=9223372036854775807');
    await confirm.fill(exact);
    await apply.click();
    await expect(modal.getByRole('alert')).toContainText('原记录已被修改');
    expect(await current()).toEqual(original);

    await run.click();
    await expect(summary).toContainText('字段值不同 27');
    await mark('source-only', '101');
    await mark('target-only', '102');
    await mark('different', '9223372036854775807');
    await preview.click();
    const review = modal.getByRole('group', { name: sync.preview, exact: true });
    await expect(review.getByRole('listitem')).toHaveText(['插入　"101"', '删除　"102"', '更新　"9223372036854775807"']);
    await confirm.fill(targetDatabase + '."对照"."副本"');
    await expect(apply).toBeDisabled();
    await confirm.fill(exact);
    await expect(apply).toBeEnabled();
    await confirm.scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath('PostgreSQL差异同步.png') });
    await apply.click();
    await expect(modal.getByRole('status').filter({ hasText: '已确认整批提交' })).toBeVisible();
    expect(await current()).toEqual([
      original[0],
      { id: '101', amount: '0', raw: null, note: '仅左' },
      { id: '9223372036854775807', amount: '9007199254740993.000000000000000001', raw: '00ff80', note: null },
    ]);
    expect((await left.query('SELECT count(*)::int AS count FROM "对照"."明细"')).rows[0].count).toBe(28);
    await run.click();
    await expect(summary).toContainText('相同 2 · 仅左侧 0 · 仅右侧 0 · 字段值不同 26');
    const markFirstChanged = async () => {
      await expect(summary).toContainText('字段值不同 26');
      await modal.getByRole('checkbox', { name: sync.select + ' "1"', exact: true }).check();
      await preview.click();
      await confirm.fill(exact);
    };
    const committedRows = await current();
    await markFirstChanged();
    // 预览完成后新建触发器。写事务必须按锁内实际目录拦截。
    await right.query(`CREATE FUNCTION "对照".sync_trigger() RETURNS trigger LANGUAGE plpgsql AS
      $$BEGIN RAISE EXCEPTION '意外触发'; END;$$;
      CREATE TRIGGER sync_trigger BEFORE UPDATE ON "对照"."明细" FOR EACH ROW EXECUTE FUNCTION "对照".sync_trigger()`);
    await apply.click();
    await expect(modal.getByRole('alert')).toContainText('启用的触发器');
    expect(await current()).toEqual(committedRows);
    await right.query(`DROP TRIGGER sync_trigger ON "对照"."明细";
      CREATE TABLE "对照"."引用" (id bigint REFERENCES "对照"."明细"(id) ON DELETE CASCADE);
      INSERT INTO "对照"."引用" VALUES (1);`);
    await run.click();
    await markFirstChanged();
    await apply.click();
    await expect(modal.getByRole('status').filter({ hasText: '已确认整批提交' })).toBeVisible();
    expect(await current()).toEqual(committedRows.map(row => row.id === '1' ? { ...row, note: '左' } : row));
    expect((await right.query('SELECT id::text FROM "对照"."引用"')).rows).toEqual([{ id: '1' }]);

    // 显式保留 identity 值，计算列在回读时一起核对，序列保持原位置。
    const identitySql = `CREATE TABLE "对照"."标识" (
      id bigint GENERATED ALWAYS AS IDENTITY (START WITH 42) PRIMARY KEY, val int,
      derived int GENERATED ALWAYS AS (val * 2) STORED)`;
    await left.query(identitySql + '; INSERT INTO "对照"."标识" (id,val) OVERRIDING SYSTEM VALUE VALUES (99,7)');
    await right.query(identitySql);
    // 切换数据库重新加载真实表目录。
    await choose(text.source, targetDatabase, '标识');
    await choose(text.source, database, '标识');
    await choose(text.target, database, '标识');
    await choose(text.target, targetDatabase, '标识');
    await run.click();
    await expect(summary).toContainText('仅左侧 1');
    await mark('source-only', '99');
    await preview.click();
    await confirm.fill(targetDatabase + '."对照"."标识"');
    await apply.click();
    await expect(modal.getByRole('status').filter({ hasText: '已确认整批提交' })).toBeVisible();
    expect((await right.query('SELECT id::text,val,derived FROM "对照"."标识"')).rows).toEqual([{ id: '99', val: 7, derived: 14 }]);
    expect((await right.query('SELECT last_value::text,is_called FROM "对照"."标识_id_seq"')).rows)
      .toEqual([{ last_value: '42', is_called: false }]);
    // 约束只存在于右侧第二张表，第一张表的 DML 已执行时也必须整批回滚。
    const batchDdl = 'CREATE TABLE "对照".batch_alpha(id bigint PRIMARY KEY, note text);';
    await left.query(batchDdl + `CREATE TABLE "对照".batch_beta(id bigint PRIMARY KEY, note text, raw bytea);
      INSERT INTO "对照".batch_alpha VALUES (1,'左'), (2,'新增');
      INSERT INTO "对照".batch_beta VALUES (9223372036854775807,'block',decode('00ff80','hex'));
      CREATE TABLE "对照".batch_gamma_left(code text, seq numeric, raw bytea);
      INSERT INTO "对照".batch_gamma_left VALUES ('Key',9223372036854775807.0,decode('00ff80','hex')),('new',2.000,decode('ff','hex'));`);
    await right.query(batchDdl + `CREATE TABLE "对照".batch_beta(id bigint PRIMARY KEY, note text CHECK (note <> 'block'), raw bytea);
      INSERT INTO "对照".batch_alpha VALUES (1,'右'), (3,'仅右');
      INSERT INTO "对照".batch_beta VALUES (9223372036854775807,'旧',decode('00ff81','hex'));
      CREATE TABLE "对照".batch_gamma_right(identifier text, serial numeric, payload bytea CHECK(payload <> decode('ff','hex')),
        local_note text NOT NULL DEFAULT '目标默认', derived integer GENERATED ALWAYS AS (length(payload)) STORED);
      INSERT INTO "对照".batch_gamma_right(identifier,serial,payload,local_note) VALUES
        ('Key',9223372036854775807.00,decode('00ff81','hex'),'右侧保留'),('key',9223372036854775807.0,decode('00ff82','hex'),'仅右');`);
    const readBatch = async (client: Client) => [
      (await client.query('SELECT id::text, note FROM "对照".batch_alpha ORDER BY id')).rows,
      (await client.query(`SELECT id::text, note, encode(raw,'hex') AS raw FROM "对照".batch_beta ORDER BY id`)).rows,
    ];
    const initialBatch = await readBatch(right);
    await modal.getByRole('button', { name: batch.open, exact: true }).click();
    await overview.getByRole('button', { name: batch.remove, exact: true }).click();
    for (const table of ['"对照"."batch_alpha"', '"对照"."batch_beta"']) {
      await overview.getByLabel(batch.source, { exact: true }).selectOption(table);
      await overview.getByLabel(batch.target, { exact: true }).selectOption(table);
      await overview.getByRole('button', { name: batch.add, exact: true }).click();
    }
    const prepareSync = overview.getByRole('button', { name: batchSync.preview, exact: true });
    const batchApply = overview.getByRole('button', { name: batchSync.apply, exact: true });
    const batchReview = overview.getByRole('group', { name: batchSync.previewTitle, exact: true });
    const batchConfirm = overview.getByLabel(sync.confirm, { exact: true });
    const batchExact = targetDatabase + '."对照"."batch_alpha" 等 2 张表';
    const confirmBatch = async () => { await batchConfirm.fill(batchExact); await batchApply.click(); };
    await expect(overview.getByRole('checkbox', { name: sync.delete, exact: true })).not.toBeChecked();
    await right.query('BEGIN; LOCK TABLE "对照".batch_beta IN ACCESS EXCLUSIVE MODE');
    try {
      const batchWaiting = async () => Number((await reader.query(
        "SELECT count(*) FROM pg_catalog.pg_stat_activity WHERE datname=$1 AND wait_event_type='Lock' AND query LIKE '%batch_beta%'",
        [targetDatabase],
      )).rows[0].count);
      await prepareSync.click();
      await expect.poll(batchWaiting).toBe(1);
      await overview.getByRole('button', { name: batch.cancel, exact: true }).click();
      await expect(overview.getByRole('alert')).toContainText(text.cancelled);
      await expect.poll(batchWaiting).toBe(0);
      await expect(batchReview).toHaveCount(0);
    } finally { await right.query('ROLLBACK'); }

    await prepareSync.click();
    await expect(batchReview).toContainText('插入 1 · 更新 2 · 删除 0');
    await expect(batchReview).toContainText('更新　"9223372036854775807"');
    expect(await readBatch(right)).toEqual(initialBatch);
    await batchConfirm.fill(targetDatabase + '."对照"."batch_alpha"');
    await expect(batchApply).toBeDisabled();
    await confirmBatch();
    await expect(overview.getByRole('alert')).toContainText('"对照"."batch_beta"：整批已回滚');
    expect(await readBatch(right)).toEqual(initialBatch);

    await left.query(`UPDATE "对照".batch_beta SET note='通过'`);
    await prepareSync.click();
    await expect(batchReview).toContainText('更新 2');
    await right.query('UPDATE "对照".batch_beta SET note=note');
    await confirmBatch();
    await expect(overview.getByRole('alert')).toContainText('原记录已被修改');
    expect(await readBatch(right)).toEqual(initialBatch);

    await overview.getByRole('checkbox', { name: sync.delete, exact: true }).check();
    await prepareSync.click();
    await expect(batchReview).toContainText('插入 1 · 更新 2 · 删除 1');
    await batchConfirm.fill(batchExact);
    await page.screenshot({ path: info.outputPath('PostgreSQL多表事务同步.png') });
    const wantedBatch = await readBatch(left);
    await batchApply.click();
    await expect(overview.getByRole('status')).toContainText(batchSync.confirmed);
    expect(await readBatch(right)).toEqual(wantedBatch);
    expect(await readBatch(left)).toEqual(wantedBatch);
    await prepareSync.click();
    await expect(overview.getByRole('status')).toHaveText(batchSync.noChanges);

    // 默认主键与无主键的异名联合键可在同一批中写入。
    await left.query(`UPDATE "对照".batch_alpha SET note='再次更新' WHERE id=1`);
    const gammaLeft = '"对照"."batch_gamma_left"', gammaRight = '"对照"."batch_gamma_right"';
    const readGamma = async () => (await right.query(`SELECT identifier,serial::text,encode(payload,'hex') AS payload,local_note,derived
      FROM ${gammaRight} ORDER BY identifier COLLATE "C"`)).rows;
    const initialGamma = await readGamma(), initialAlpha = (await readBatch(right))[0];
    await overview.getByRole('row').filter({ hasText: 'batch_beta' }).getByRole('button', { name: batch.remove, exact: true }).click();
    await overview.getByLabel(batch.source, { exact: true }).selectOption(gammaLeft);
    await overview.getByLabel(batch.target, { exact: true }).selectOption(gammaRight);
    await overview.getByRole('button', { name: batch.add, exact: true }).click();
    await overview.getByRole('row').filter({ hasText: 'batch_gamma_left' }).getByRole('button', { name: batch.editFields, exact: true }).click();
    const editor = overview.getByRole('region', { name: batch.fieldEditor(gammaLeft, gammaRight), exact: true });
    for (const [source, target, key] of [['code', 'identifier', true], ['seq', 'serial', true], ['raw', 'payload', false]] as const) {
      await editor.getByLabel(mapping.source, { exact: true }).selectOption(source);
      await editor.getByLabel(mapping.target, { exact: true }).selectOption(target);
      await editor.getByRole('button', { name: mapping.add, exact: true }).click();
      if (key) await editor.getByRole('checkbox', { name: mapping.key + ' ' + source, exact: true }).check();
    }
    await overview.getByRole('button', { name: batch.finishFields, exact: true }).click();
    await prepareSync.click();
    await expect(batchReview).toContainText('插入 1 · 更新 2 · 删除 1');
    await right.query(`INSERT INTO ${gammaRight}(identifier,serial,payload,local_note)
      VALUES ('Key',9223372036854775807.000,decode('00','hex'),'并发重复')`);
    const concurrentGamma = await readGamma();
    await confirmBatch();
    await expect(overview.getByRole('alert')).toContainText('右侧映射键的匹配行数已变化');
    expect((await readBatch(right))[0]).toEqual(initialAlpha);
    expect(await readGamma()).toEqual(concurrentGamma);
    await right.query(`DELETE FROM ${gammaRight} WHERE local_note='并发重复'`);

    await prepareSync.click();
    await expect(batchReview).toContainText('插入 1 · 更新 2 · 删除 1');
    await confirmBatch();
    await expect(overview.getByRole('alert')).toContainText(gammaRight + '：整批已回滚');
    expect((await readBatch(right))[0]).toEqual(initialAlpha);
    expect(await readGamma()).toEqual(initialGamma);

    await left.query(`UPDATE ${gammaLeft} SET raw=decode('00ff83','hex') WHERE code='new'`);
    await prepareSync.click();
    await expect(batchReview).toContainText('插入 1 · 更新 2 · 删除 1');
    await batchConfirm.fill(batchExact);
    await page.screenshot({ path: info.outputPath('PostgreSQL自定义字段多表同步.png') });
    await batchApply.click();
    await expect(overview.getByRole('status')).toContainText(batchSync.confirmed);
    expect(await readGamma()).toEqual([
      { identifier: 'Key', serial: '9223372036854775807.00', payload: '00ff80', local_note: '右侧保留', derived: 3 },
      { identifier: 'new', serial: '2.000', payload: '00ff83', local_note: '目标默认', derived: 3 },
    ]);
    expect((await readBatch(right))[0]).toEqual((await readBatch(left))[0]);
    expect((await left.query(`SELECT code,seq::text,encode(raw,'hex') AS raw FROM ${gammaLeft} ORDER BY code COLLATE "C"`)).rows).toEqual([
      { code: 'Key', seq: '9223372036854775807.0', raw: '00ff80' }, { code: 'new', seq: '2.000', raw: '00ff83' },
    ]);
    await prepareSync.click();
    await expect(overview.getByRole('status')).toHaveText(batchSync.noChanges);
    await left.query(`UPDATE "对照".batch_alpha SET note='跳过此表' WHERE id=1;
      UPDATE ${gammaLeft} SET raw=decode('77','hex') WHERE code='Key';
      UPDATE ${gammaLeft} SET raw=decode('88','hex') WHERE code='new'`);
    const partialAlpha = (await readBatch(right))[0];
    await prepareSync.click();
    await expect(batchReview).toContainText('插入 0 · 更新 3 · 删除 0');
    await batchReview.getByRole('button', { name: batchSync.clearTable + ' "对照"."batch_alpha"', exact: true }).click();
    await batchReview.getByRole('listitem').filter({ hasText: '"Key"' }).getByRole('checkbox').uncheck();
    const selectedGamma = batchReview.getByRole('listitem').filter({ hasText: '"new"' });
    await selectedGamma.getByText(batchSync.details, { exact: true }).click();
    const inspected = batchReview.getByRole('group', { name: batchSync.detailHeading, exact: true }).getByRole('row').filter({ hasText: 'raw → payload' });
    await expect(inspected).toContainText('BYTEA Base64 iA==');
    await expect(batchReview).toContainText('插入 0 · 更新 1 · 删除 0');
    await batchConfirm.fill(batchExact);
    await expect(batchApply).toBeDisabled();
    await batchConfirm.fill(targetDatabase + '.' + gammaRight);
    await expect(inspected).toBeInViewport();
    await page.screenshot({ path: info.outputPath('PostgreSQL多表同步逐行选择.png') });
    await batchApply.click();
    await expect(overview.getByRole('status')).toContainText(batchSync.confirmed);
    expect((await readBatch(right))[0]).toEqual(partialAlpha);
    expect((await readGamma()).map(row => row.payload)).toEqual(['00ff80', '88']);
    await left.query(`INSERT INTO "对照".batch_alpha SELECT id,'分页候选' FROM generate_series(1000,1124) AS series(id)`);
    await overview.getByRole('checkbox', { name: sync.update, exact: true }).uncheck();
    await overview.getByRole('checkbox', { name: sync.delete, exact: true }).uncheck();
    await prepareSync.click();
    await expect(batchReview).toContainText(batchSync.selectionCount(0, 125));
    await batchReview.getByRole('combobox', { name: batchSync.jumpPage, exact: true }).selectOption('4');
    await expect(batchReview.locator('[aria-live="polite"]')).toHaveText(batchSync.page(5, 5));
    await batchReview.getByLabel(batchSync.filterKey, { exact: true }).fill('1124');
    await expect(batchReview.getByRole('listitem')).toHaveCount(1);
    await batchReview.getByRole('button', { name: batchSync.selectMatches, exact: true }).click();
    await batchConfirm.fill(targetDatabase + '."对照"."batch_alpha"');
    await batchReview.getByRole('button', { name: batchSync.clearFilter, exact: true }).click();
    await expect(batchReview.locator('[aria-live="polite"]')).toHaveText(batchSync.page(1, 5));
    await expect(batchConfirm).toHaveValue(targetDatabase + '."对照"."batch_alpha"');
    await batchReview.getByLabel(batchSync.filterKey, { exact: true }).fill('1124');
    await page.screenshot({ path: info.outputPath('PostgreSQL多表同步预览筛选.png') });
    await batchReview.getByLabel(batchSync.filterKey, { exact: true }).fill('无匹配');
    await expect(batchReview).toContainText(batchSync.hiddenSelected(1));
    await batchReview.getByRole('button', { name: batchSync.reviewSelection, exact: true }).click();
    await expect(batchReview.getByRole('listitem')).toHaveCount(1);
    await expect(batchReview.getByRole('listitem')).toContainText('1124');
    await expect(batchReview.getByRole('table', { name: batchSync.reviewSummary, exact: true })
      .getByRole('row', { name: '"对照"."batch_alpha" 1 0 0', exact: true })).toBeVisible();
    await expect(batchApply).toBeEnabled();
    await page.screenshot({ path: info.outputPath('PostgreSQL多表同步核对已选差异.png') });
    await batchApply.click();
    await expect(overview.getByRole('status')).toContainText(batchSync.confirmed);
    expect((await right.query(`SELECT id::text, note FROM "对照".batch_alpha WHERE id>=1000`)).rows)
      .toEqual([{ id: '1124', note: '分页候选' }]);
    await overview.getByRole('button', { name: batch.return, exact: true }).click();
    if (latinDatabase) {
      const latin = new Client({ ...config, database: latinDatabase, client_encoding: 'UTF8' });
      try {
        await latin.connect();
        expect((await latin.query('SHOW server_encoding')).rows).toEqual([{ server_encoding: 'LATIN1' }]);
        const table = '"public"."mixed_encoding"';
        const create = 'CREATE TABLE ' + table + ' (id text PRIMARY KEY, note text); ' +
          `INSERT INTO ${table} SELECT id::text,'outside' FROM generate_series(1,10001) id; `;
        await left.query(create + `INSERT INTO ${table} VALUES ('café','match left'),('🙂','match left')`);
        await latin.query(create + `INSERT INTO ${table} VALUES ('café','outside right'),('résumé','match right')`);
        await modal.getByRole('button', { name: text.close, exact: true }).click();
        const latinProfile = '对照 LATIN1 连接';
        await saveConnection(latinProfile, latinDatabase);
        await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: text.title, exact: true }, own)).click();
        await side(text.source, text.connection).selectOption({ label: profileName });
        await side(text.source, text.database).selectOption(database);
        await side(text.source, text.table).selectOption(table);
        await side(text.target, text.connection).selectOption({ label: latinProfile });
        await side(text.target, text.database).selectOption(latinDatabase);
        await side(text.target, text.table).selectOption(table);
        await modal.getByLabel(text.filterColumn, { exact: true }).fill('note');
        await modal.getByLabel(text.filterValue, { exact: true }).fill('match');
        await run.click();
        await expect(modal.getByText(text.matchedScope, { exact: true })).toBeVisible();
        await expect(summary).toContainText('左侧行数 2 · 右侧行数 2 · 相同 0 · 仅左侧 1 · 仅右侧 1 · 字段值不同 1');
      } finally { await latin.end(); }
    }
    expect(pageErrors).toEqual([]);
    await modal.getByRole('button', { name: text.close, exact: true }).click();
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  } finally { await Promise.allSettled([left.end(), right.end(), reader.end()]); }
});
