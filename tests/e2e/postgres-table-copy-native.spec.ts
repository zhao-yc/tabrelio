import { expect, test as base, type TestInfo } from '@playwright/test';
import { Client } from 'pg';
import type { PostgresConnectionProfile } from '../../src/shared/contracts';
import { postgresTableCopyZh as text } from '../../src/renderer/locales/postgresTableCopy.zh-CN';

type Runtime = typeof import('./desktop-fixture');
const enabled = !process.argv.includes('--list') && process.env.DBARK_POSTGRES_TABLE_COPY_NATIVE === '1';
const test: typeof base = enabled ? (require('./desktop-fixture') as Runtime).test : base;
test.skip(!enabled, '仅使用本轮独占 PostgreSQL 表复制实例');
test.use({ trace: 'off', screenshot: 'off', video: 'off', ...(enabled ? { preserveOnUnconfirmedExit: true } : {}) });
test.describe.configure({ timeout: 120000, retries: 0 });

function isolatedCopyDatabase(info: TestInfo) {
  const database = process.env.DBARK_POSTGRES_TEST_DATABASE ?? '', user = process.env.DBARK_POSTGRES_TEST_USER ?? '';
  const password = process.env.DBARK_POSTGRES_TEST_PASSWORD ?? '', port = Number(process.env.DBARK_POSTGRES_TEST_PORT);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || !['darwin','win32'].includes(process.platform) ||
      info.retry || info.config.workers !== 1 || user !== database || !/^tabrelio_pg_[a-f0-9]{12}$/.test(database) ||
      !/^[a-f0-9]{64}$/.test(password) || !Number.isInteger(port) || port <= 1024 || port > 65535 ||
      ['DBARK_EXECUTABLE_PATH', 'DBARK_DEV_URL', 'DBARK_USER_DATA'].some(key => process.env[key]))
    throw Error('仅允许本轮独占的回环 PostgreSQL 和源码 Electron');
  return { host: '127.0.0.1', port, database, user, password, connectionTimeoutMillis: 4000 };
}

test('在同库复制 PostgreSQL 分区父表，保留路由和选定的关联对象', async ({}, info) => {
  const runtime = require('./desktop-fixture') as Runtime;
  const { page } = runtime.ownedDesktopResources(info);
  const options = isolatedCopyDatabase(info), { database, user, password, port } = options;
  const client = new Client(options);
  const source = '"复制 源"."分区原表"', shape = '"复制 目标"."结构 副本"', copy = '"复制 目标"."数据 副本"';
  const dialog = page.getByRole('dialog', { name: text.title, exact: true });
  const alert = dialog.getByRole('alert');
  const action = (name: string) => dialog.getByRole('button', { name, exact: true });
  const open = async (name: string, mode: 'structure' | 'data') => {
    await page.locator('.object-row .tree-label').getByText(source, { exact: true }).click();
    await page.locator('.postgres-table-tab:visible').getByRole('button', { name: text.open, exact: true }).click();
    await dialog.getByLabel(text.schema, { exact: true }).selectOption('复制 目标');
    await dialog.getByLabel(text.name, { exact: true }).fill(name);
    await dialog.getByLabel(text.mode, { exact: true }).selectOption(mode);
  };
  const preview = async () => {
    await action(text.preview).click();
    const sql = dialog.locator('pre');
    await expect(sql.or(alert).first()).toBeVisible();
    expect(await alert.allTextContents()).toEqual([]);
    return sql.innerText();
  };
  const apply = async () => {
    await dialog.getByRole('checkbox', { name: text.confirm, exact: true }).check();
    await action(text.apply).click();
  };
  try {
    await client.connect();
    await client.query(`CREATE SCHEMA "复制 源"; CREATE SCHEMA "复制 目标";
      CREATE TABLE ${source} (bucket int, id bigint GENERATED ALWAYS AS IDENTITY (START WITH 10 INCREMENT BY 2),
        parent_id bigint, note text DEFAULT '父默认', PRIMARY KEY (bucket,id)) PARTITION BY RANGE(bucket);
      CREATE TABLE "复制 源".copy_cold PARTITION OF ${source} FOR VALUES FROM (0) TO (10) PARTITION BY LIST(id);
      CREATE TABLE "复制 源".copy_leaf PARTITION OF "复制 源".copy_cold DEFAULT;
      CREATE TABLE "复制 源".copy_hot PARTITION OF ${source} DEFAULT;
      ALTER TABLE ONLY "复制 源".copy_hot ALTER COLUMN note SET DEFAULT '热默认';
      CREATE INDEX copy_leaf_note ON "复制 源".copy_leaf (note);
      COMMENT ON INDEX "复制 源".copy_leaf_note IS '叶索引';
      ALTER TABLE ${source} ADD CONSTRAINT "自引用" FOREIGN KEY (bucket,parent_id) REFERENCES ${source} (bucket,id);
      INSERT INTO ${source}(bucket,id,parent_id,note) OVERRIDING SYSTEM VALUE
        VALUES (1,40,NULL,'已有冷行'),(1,42,40,'已有子行'),(20,44,NULL,'已有热行');
      CREATE FUNCTION "复制 源".stamp_note() RETURNS trigger LANGUAGE plpgsql
        AS $$BEGIN NEW.note := NEW.note || '·触发'; RETURN NEW; END$$;
      CREATE TRIGGER stamp_note BEFORE INSERT ON ${source} FOR EACH ROW EXECUTE FUNCTION "复制 源".stamp_note();
      CREATE FUNCTION "复制 源".stamp_leaf() RETURNS trigger LANGUAGE plpgsql
        AS $$BEGIN NEW.note := NEW.note || '·叶'; RETURN NEW; END$$;
      CREATE TRIGGER local_stamp BEFORE INSERT ON "复制 源".copy_leaf FOR EACH ROW EXECUTE FUNCTION "复制 源".stamp_leaf();
      CREATE POLICY "租户条件" ON ${source} USING (bucket > 0);
      ALTER TABLE ${source} ENABLE ROW LEVEL SECURITY;
      CREATE POLICY "叶分区保留规则" ON "复制 源".copy_leaf USING (id >= 42);
      ALTER TABLE ONLY "复制 源".copy_leaf ENABLE ROW LEVEL SECURITY;
      ALTER TABLE ONLY "复制 源".copy_leaf FORCE ROW LEVEL SECURITY;`);
    const profile = { dialect: 'postgresql', id: '', name: '同库分区复制隔离库', host: '127.0.0.1', port, database, user, password,
      group: '', color: '#426381', rememberPassword: false } satisfies PostgresConnectionProfile;
    await page.evaluate(input => window.dbark.invoke('connections.save', input), profile);
    await page.reload();
    await page.locator('.connection-row').filter({ hasText: profile.name }).locator('.tree-label').click();
    await page.locator('.database-row').getByRole('button', { name: database, exact: true }).click();
    await open('结构 副本', 'structure');
    const structure = await preview();
    expect(structure).toContain('PARTITION BY RANGE (bucket)');
    expect(structure).toContain('PARTITION BY LIST (id)');
    expect(structure).toContain('叶索引');
    expect(structure).not.toMatch(/INSERT INTO|ADD CONSTRAINT "自引用"|CREATE TRIGGER|CREATE POLICY/);
    await apply();
    await expect(dialog).toBeHidden();
    expect((await client.query(`SELECT count(*)::int AS rows FROM ${shape}`)).rows).toEqual([{ rows: 0 }]);
    expect((await client.query('SELECT count(*)::int AS nodes FROM pg_partition_tree($1::regclass)', [shape])).rows).toEqual([{ nodes: 4 }]);
    expect((await client.query(`SELECT t.tgname FROM pg_partition_tree($1::regclass) p
      JOIN pg_trigger t ON t.tgrelid=p.relid WHERE NOT t.tgisinternal`, [shape])).rows).toEqual([]);

    await open('数据 副本', 'data');
    await action(text.preview).click();
    await expect(alert).toContainText('需要勾选复制行级安全策略');
    for (const label of [text.foreignKeys, text.triggers, text.policies]) await dialog.getByRole('checkbox', { name: label }).check();
    const sql = await preview();
    expect(sql).toContain('OVERRIDING SYSTEM VALUE');
    expect(sql).toContain('REFERENCES ' + copy);
    expect(sql).toContain('CREATE TRIGGER "local_stamp"');
    expect(sql.indexOf('CREATE TRIGGER')).toBeGreaterThan(sql.indexOf('INSERT INTO'));
    await client.query(`ALTER TABLE ONLY "复制 源".copy_hot ALTER COLUMN note SET DEFAULT '新热默认'`);
    await apply();
    await expect(alert).toContainText('来源分区或目标目录已变化');
    expect((await client.query('SELECT to_regclass($1) AS created', [copy])).rows).toEqual([{ created: null }]);
    expect(await preview()).toContain('新热默认');
    await apply();
    await expect(dialog).toBeHidden();
    expect((await client.query(`SELECT bucket,id::text,parent_id::text,note FROM ${copy} ORDER BY id`)).rows).toEqual([
      { bucket: 1, id: '40', parent_id: null, note: '已有冷行' },
      { bucket: 1, id: '42', parent_id: '40', note: '已有子行' },
      { bucket: 20, id: '44', parent_id: null, note: '已有热行' },
    ]);
    const flags = await client.query(`SELECT c.relrowsecurity AS enabled,
      EXISTS(SELECT FROM pg_constraint k WHERE k.conrelid=c.oid AND k.confrelid=c.oid AND k.conname='自引用') AS self,
      EXISTS(SELECT FROM pg_policy p WHERE p.polrelid=c.oid AND p.polname='租户条件') AS policy
      FROM pg_class c WHERE c.oid=$1::regclass`, [copy]);
    expect(flags.rows).toEqual([{ enabled: true, self: true, policy: true }]);
    expect((await client.query(`SELECT c.relrowsecurity AS enabled, c.relforcerowsecurity AS forced,
      pg_get_expr(p.polqual,c.oid) AS condition
      FROM pg_partition_tree($1::regclass) t JOIN pg_class c ON c.oid=t.relid
      JOIN pg_policy p ON p.polrelid=c.oid WHERE t.level=2 AND p.polname='叶分区保留规则'`, [copy])).rows)
      .toEqual([{ enabled: true, forced: true, condition: '(id >= 42)' }]);
    expect((await client.query(`INSERT INTO ${copy}(bucket,parent_id) VALUES (1,40) RETURNING id::text,note`)).rows)
      .toEqual([{ id: '46', note: '父默认·叶·触发' }]);
    const hot = (await client.query(`SELECT format('%I.%I',n.nspname,c.relname) AS leaf
      FROM pg_partition_tree($1::regclass) t JOIN pg_class c ON c.oid=t.relid JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE t.level=1 AND pg_get_expr(c.relpartbound,c.oid)='DEFAULT'`, [copy])).rows[0].leaf;
    expect((await client.query(`INSERT INTO ${hot}(bucket) VALUES (20) RETURNING id::text,note`)).rows)
      .toEqual([{ id: '48', note: '新热默认·触发' }]);
    expect((await client.query(`SELECT count(*)::int AS rows FROM ${source}`)).rows).toEqual([{ rows: 3 }]);
    expect(runtime.pageErrors).toEqual([]);
    await runtime.confirmOwnedDesktopExit(info);
  } catch (reason) {
    runtime.retainOwnedDesktopResources(info);
    throw reason;
  } finally { await client.end(); }
});

test('复制 PostgreSQL 表时重建独占串联序列，保留普通默认值并按实际副本继续取号', async ({}, info) => {
  const runtime = require('./desktop-fixture') as Runtime;
  const { page } = runtime.ownedDesktopResources(info);
  const options = isolatedCopyDatabase(info), { database, user, password, port } = options;
  const client = new Client(options);
  const source = '"整表 源"."订单""原"', serial = '"整表 源"."票号"', reverse = '"整表 源"."倒号"';
  const target = '"整表 目标"."数据副本"', structure = '"整表 目标"."空副本"';
  const dialog = page.getByRole('dialog', { name: text.title, exact: true });
  const alert = dialog.getByRole('alert');
  const action = (name: string) => dialog.getByRole('button', { name, exact: true });
  const openCopy = () => page.locator('.postgres-table-tab:visible').getByRole('button', { name: text.open, exact: true }).click();
  const loadCopy = async (name: string, mode: 'structure' | 'data') => {
    await openCopy();
    await dialog.getByLabel(text.schema, { exact: true }).selectOption('整表 目标');
    await dialog.getByLabel(text.name, { exact: true }).fill(name);
    await dialog.getByLabel(text.mode, { exact: true }).selectOption(mode);
  };
  const preview = async () => {
    await action(text.preview).click();
    const sql = dialog.locator('pre');
    await expect(sql.or(alert).first()).toBeVisible();
    expect(await alert.allTextContents()).toEqual([]);
    return sql.innerText();
  };
  const apply = async () => {
    await dialog.getByRole('checkbox', { name: text.confirm, exact: true }).check();
    await action(text.apply).click();
  };
  const serialsOf = async (table: string) => (await client.query(`
    SELECT a.attname AS field, q.seqrelid::text AS oid, n.nspname AS schema, q.seqincrement::text AS step,
      q.seqcache::text AS cache, obj_description(q.seqrelid,'pg_class') AS note
    FROM pg_attribute a
    JOIN pg_sequence q ON q.seqrelid=pg_get_serial_sequence($1::text,a.attname)::regclass
    JOIN pg_class c ON c.oid=q.seqrelid JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE a.attrelid=$1::text::regclass AND a.attnum>0 AND NOT a.attisdropped ORDER BY a.attnum`, [table])).rows;
  const emptyTarget = async () => {
    expect((await client.query("SELECT to_regclass($1) AS target", [target])).rows).toEqual([{ target: null }]);
    expect((await client.query(`SELECT count(*)::int AS n FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='整表 目标' AND c.relkind='S' AND c.relname LIKE 'tabrelio_%'`)).rows).toEqual([{ n: 2 }]);
  };
  const sourceState = async () => (await client.query(`SELECT (SELECT last_value::text FROM ${serial}) AS ticket,
    (SELECT last_value::text FROM ${reverse}) AS backward`)).rows[0];
  try {
    await client.connect();
    await client.query(`CREATE SCHEMA "整表 源"; CREATE SCHEMA "整表 目标";
      CREATE SEQUENCE ${serial} AS bigint START WITH 9007199254740993 INCREMENT BY 7;
      CREATE SEQUENCE ${reverse} AS integer START WITH -3 INCREMENT BY -3 MINVALUE -999 MAXVALUE -1;
      CREATE FUNCTION "整表 源".memo_default() RETURNS text LANGUAGE sql AS 'SELECT ''保留''''默认值''';
      CREATE TABLE ${source}(
        id bigint GENERATED ALWAYS AS IDENTITY (START WITH 500) PRIMARY KEY,
        ticket bigint NOT NULL UNIQUE DEFAULT nextval('${serial}'),
        backward integer NOT NULL DEFAULT nextval('${reverse}'),
        memo text DEFAULT "整表 源".memo_default(),
        generated text GENERATED ALWAYS AS (memo || '·生成') STORED
      );
      ALTER SEQUENCE ${serial} OWNED BY ${source}.ticket;
      ALTER SEQUENCE ${reverse} OWNED BY ${source}.backward;
      COMMENT ON SEQUENCE ${serial} IS '原序列备注';
      COMMENT ON TABLE ${source} IS '复制表备注';
      INSERT INTO ${source} DEFAULT VALUES;
      CREATE TABLE "整表 源"."共享默认"(ticket bigint DEFAULT nextval('${serial}'));`);
    const profile = { dialect: 'postgresql', id: '', name: '整表复制隔离库', host: '127.0.0.1',
      port, database, user, password, group: '', color: '#426381', rememberPassword: false } satisfies PostgresConnectionProfile;
    await page.evaluate(input => window.dbark.invoke('connections.save', input), profile);
    await page.reload();
    const connection = page.locator('.connection-row').filter({ hasText: profile.name });
    await connection.locator('.tree-label').click();
    await page.locator('.database-row').getByRole('button', { name: database, exact: true }).click();
    const sourceItem = page.locator('.object-row .tree-label').getByText(source, { exact: true });
    await sourceItem.click();
    await loadCopy('空副本', 'structure');
    await action(text.preview).click();
    await expect(alert).toContainText('来源字段引用外部、共享或无法独立复制的序列');
    await client.query(`DROP TABLE "整表 源"."共享默认"; ALTER SEQUENCE ${reverse} CYCLE;`);
    await dialog.getByLabel(text.mode, { exact: true }).selectOption('data');
    await action(text.preview).click();
    await expect(alert).toContainText('循环序列仅支持复制结构');
    await dialog.getByLabel(text.mode, { exact: true }).selectOption('structure');
    const structureSql = await preview();
    expect(structureSql).toContain('INCLUDING ALL EXCLUDING DEFAULTS');
    expect(structureSql).toContain('ALTER COLUMN "memo" SET DEFAULT');
    expect(structureSql).not.toContain('INSERT INTO');
    expect(structureSql).not.toContain(serial);
    await apply();
    await expect(dialog).toBeHidden();
    const sourceSerials = await serialsOf(source), structureSerials = await serialsOf(structure);
    expect(structureSerials).toHaveLength(3);
    expect(structureSerials.map(({ oid, schema }) => ({ independent: sourceSerials.every(item => item.oid !== oid), schema })))
      .toEqual(Array.from({ length: 3 }, () => ({ independent: true, schema: '整表 目标' })));
    expect(structureSerials.find(item => item.field === 'ticket')?.note).toBe('原序列备注');
    expect((await client.query(`SELECT count(*)::int AS n FROM ${structure}`)).rows).toEqual([{ n: 0 }]);
    expect((await client.query(`INSERT INTO ${structure} DEFAULT VALUES RETURNING id::text,ticket::text,backward,memo,generated`)).rows)
      .toEqual([{ id: '500', ticket: '9007199254740993', backward: -3, memo: "保留'默认值", generated: "保留'默认值·生成" }]);
    expect(await sourceState()).toEqual({ ticket: '9007199254740993', backward: '-3' });
    await sourceItem.click();
    await client.query(`ALTER SEQUENCE ${reverse} NO CYCLE`);
    await loadCopy('数据副本', 'data');
    await preview();
    await client.query(`ALTER SEQUENCE ${reverse} CACHE 2`);
    await apply();
    await expect(alert).toContainText('来源表结构已变化');
    await emptyTarget();
    await preview();
    await client.query(`ALTER FUNCTION "整表 源".memo_default() RENAME TO renamed_default;
      CREATE FUNCTION "整表 源".memo_default() RETURNS text LANGUAGE sql AS 'SELECT ''同名替换''';`);
    await apply();
    await expect(alert).toContainText('来源表结构已变化');
    await emptyTarget();
    const dataSql = await preview();
    const collision = dataSql.match(/CREATE SEQUENCE ("整表 目标"\."tabrelio_[a-f0-9]{24}")/)?.[1];
    expect(collision).toBeTruthy();
    await client.query(`CREATE SEQUENCE ${collision}`);
    await apply();
    await expect(alert).toContainText('目标 schema 已存在同名关系');
    await client.query(`DROP SEQUENCE ${collision}`);
    await emptyTarget();
    await client.query(`INSERT INTO ${source}(id,ticket,backward,memo) OVERRIDING SYSTEM VALUE VALUES (599,42,-42,'拒绝副本');
      ALTER TABLE ${source} ADD CONSTRAINT copy_block CHECK (memo <> '拒绝副本') NOT VALID;`);
    const beforeFailure = await sourceState();
    await preview();
    await apply();
    await expect(alert).toContainText('copy_block');
    await emptyTarget();
    expect(await sourceState()).toEqual(beforeFailure);
    await client.query(`DELETE FROM ${source} WHERE id=599; ALTER TABLE ${source} DROP CONSTRAINT copy_block;`);
    await preview();
    await client.query(`INSERT INTO ${source}(memo) VALUES ('预览后写入')`);
    const savedAllocation = await sourceState();
    await apply();
    await expect(dialog).toBeHidden();
    const rows = (table: string) => client.query(`SELECT id::text,ticket::text,backward,memo,generated FROM ${table} ORDER BY id`);
    expect((await rows(target)).rows).toEqual((await rows(source)).rows);
    expect((await serialsOf(target)).find(item => item.field === 'backward')).toMatchObject({ step: '-3', cache: '2' });
    expect((await client.query(`INSERT INTO ${target} DEFAULT VALUES RETURNING id::text,ticket::text,backward,memo,generated`)).rows)
      .toEqual([{ id: '502', ticket: '9007199254741007', backward: -9, memo: "保留'默认值", generated: "保留'默认值·生成" }]);
    expect(await sourceState()).toEqual(savedAllocation);
    expect((await rows(source)).rows).toHaveLength(2);
    expect(runtime.pageErrors).toEqual([]);
    await runtime.confirmOwnedDesktopExit(info);
  } catch (reason) {
    runtime.retainOwnedDesktopResources(info);
    throw reason;
  } finally { await client.end(); }
});

test('取消等待来源锁和正在插入的 PostgreSQL 复制，确认目标回滚后可重新复制', async ({}, info) => {
  const runtime = require('./desktop-fixture') as Runtime;
  const { page } = runtime.ownedDesktopResources(info);
  const options = isolatedCopyDatabase(info), { database, user, password, port } = options;
  const observe = new Client(options), blocker = new Client(options);
  const source = '"public"."copy_cancel_source"', target = '"copy_cancel_target"."copy_cancel_result"';
  const dialog = page.getByRole('dialog', { name: text.title, exact: true });
  const action = (name: string) => dialog.getByRole('button', { name, exact: true });
  const prepare = async () => {
    await action(text.preview).click();
    await expect(dialog.locator('pre')).toContainText('INSERT INTO');
    await dialog.getByRole('checkbox', { name: text.confirm, exact: true }).check();
  };
  const assertRolledBack = async () => {
    await expect(dialog.getByRole('status')).toHaveText('已取消 PostgreSQL 表复制，目标事务已回滚');
    await expect(action(text.preview)).toBeEnabled();
    await expect(action(text.apply)).toBeDisabled();
    expect((await observe.query(`SELECT relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='copy_cancel_target'`)).rows).toEqual([]);
    expect((await observe.query(`SELECT id, note FROM ${source}`)).rows).toEqual([{ id: 1, note: '来源数据' }]);
    expect((await observe.query('SELECT last_value, is_called FROM public.copy_cancel_source_id_seq')).rows)
      .toEqual([{ last_value: '1', is_called: true }]);
  };
  const lockWait = async (condition: string) => (await observe.query(`SELECT count(*)::int AS waiting
    FROM pg_locks l JOIN pg_stat_activity a ON a.pid=l.pid WHERE a.datname=current_database()
      AND NOT l.granted AND ${condition}`)).rows[0].waiting;

  try {
    await observe.connect();
    await blocker.connect();
    // 检查约束随表复制。目标插入时会等测试会话的专用事务锁。
    await observe.query(`CREATE SCHEMA copy_cancel_target;
      CREATE FUNCTION public.copy_cancel_gate(value text) RETURNS boolean LANGUAGE plpgsql AS $$
      BEGIN PERFORM pg_advisory_xact_lock(892314, 5); RETURN value <> ''; END; $$;
      CREATE TABLE ${source}(id serial PRIMARY KEY, note text CHECK (public.copy_cancel_gate(note)));
      INSERT INTO ${source}(note) VALUES ('来源数据');`);
    const profile = { dialect: 'postgresql', id: '', name: '复制取消隔离库', host: '127.0.0.1',
      port, database, user, password, group: '', color: '#426381', rememberPassword: false } satisfies PostgresConnectionProfile;
    await page.evaluate(input => window.dbark.invoke('connections.save', input), profile);
    await page.reload();
    await page.locator('.connection-row').filter({ hasText: profile.name }).locator('.tree-label').click();
    await page.locator('.database-row').getByRole('button', { name: database, exact: true }).click();
    await page.locator('.object-row .tree-label').getByText(source, { exact: true }).click();
    await page.locator('.postgres-table-tab:visible').getByRole('button', { name: text.open, exact: true }).click();
    await dialog.getByLabel(text.schema, { exact: true }).selectOption('copy_cancel_target');
    await dialog.getByLabel(text.name, { exact: true }).fill('copy_cancel_result');
    await dialog.getByLabel(text.mode, { exact: true }).selectOption('data');

    await prepare();
    await blocker.query(`BEGIN; LOCK TABLE ${source} IN ACCESS EXCLUSIVE MODE`);
    await action(text.apply).click();
    const sourceLock = `l.relation='public.copy_cancel_source'::regclass AND l.mode='AccessShareLock' AND a.query LIKE 'LOCK TABLE%'`;
    await expect.poll(() => lockWait(sourceLock), { timeout: 3500 }).toBe(1);
    await action(text.cancel).click();
    await expect(dialog.getByRole('status')).toContainText('目标事务已回滚');
    expect(await lockWait(sourceLock)).toBe(0);
    await blocker.query('ROLLBACK');
    await assertRolledBack();

    await prepare();
    await blocker.query('BEGIN; SELECT pg_advisory_xact_lock(892314, 5)');
    await action(text.apply).click();
    const insertLock = `l.locktype='advisory' AND l.classid=892314 AND l.objid=5 AND a.query LIKE 'INSERT INTO %copy_cancel_result%'`;
    await expect.poll(() => lockWait(insertLock), { timeout: 3500 }).toBe(1);
    await action(text.cancel).click();
    await assertRolledBack();
    expect(await lockWait(insertLock)).toBe(0);
    await blocker.query('ROLLBACK');

    await prepare();
    await action(text.apply).click();
    await expect(dialog).toBeHidden();
    expect((await observe.query(`SELECT id, note FROM ${target}`)).rows).toEqual([{ id: 1, note: '来源数据' }]);
    expect(runtime.pageErrors).toEqual([]);
    await runtime.confirmOwnedDesktopExit(info);
  } catch (reason) {
    runtime.retainOwnedDesktopResources(info);
    throw reason;
  } finally { await Promise.all([blocker.end(), observe.end()]); }
});

test('复制 PostgreSQL 外键时重绑自引用，保留原父表、动作和未验证状态', async ({}, info) => {
  const runtime = require('./desktop-fixture') as Runtime;
  const { page } = runtime.ownedDesktopResources(info);
  const options = isolatedCopyDatabase(info), { database, user, password, port } = options;
  const client = new Client(options), blocker = new Client(options);
  const source = '"public"."copy_fk_source"', parent = '"public"."copy_fk_parent"';
  const schema = '副本 外键', targetName = '结构"数据', target = '"副本 外键"."结构""数据"';
  const dialog = page.getByRole('dialog', { name: text.title, exact: true });
  const action = (name: string) => dialog.getByRole('button', { name, exact: true });
  const checked = () => dialog.getByRole('checkbox', { name: text.foreignKeys, exact: true });
  const preview = async () => {
    await action(text.preview).click();
    const sql = dialog.locator('pre');
    await expect(sql.or(dialog.getByRole('alert')).first()).toBeVisible();
    expect(await dialog.getByRole('alert').allTextContents()).toEqual([]);
    return sql.innerText();
  };
  const apply = async () => {
    await dialog.getByRole('checkbox', { name: text.confirm, exact: true }).check();
    await action(text.apply).click();
  };
  const load = async (name: string, mode: 'structure' | 'data') => {
    await page.locator('.object-row .tree-label').getByText(source, { exact: true }).click();
    await page.locator('.postgres-table-tab:visible').getByRole('button', { name: text.open, exact: true }).click();
    await dialog.getByLabel(text.schema, { exact: true }).selectOption(schema);
    await dialog.getByLabel(text.name, { exact: true }).fill(name);
    await dialog.getByLabel(text.mode, { exact: true }).selectOption(mode);
  };
  const copiedKeys = async (relation: string) => (await client.query(`SELECT conname, confrelid=$2::regclass AS self,
    confrelid=$3::regclass AS "originalParent", convalidated, condeferrable, condeferred, confmatchtype::text,
    confupdtype::text, confdeltype::text, obj_description(oid,'pg_constraint') AS note
    FROM pg_constraint WHERE conrelid=$1::regclass AND contype='f' ORDER BY conname`, [relation, target, parent])).rows;
  const targetAbsent = async () => {
    expect((await client.query('SELECT to_regclass($1) AS target', [target])).rows).toEqual([{ target: null }]);
    expect((await client.query(`SELECT relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname=$1 AND c.relkind='S'`, [schema])).rows).toEqual([]);
  };

  try {
    await client.connect();
    await blocker.connect();
    await client.query(`CREATE SCHEMA "副本 外键";
      CREATE TABLE ${parent}(tenant int, id int, PRIMARY KEY(tenant,id));
      INSERT INTO ${parent} VALUES (3,7);
      CREATE TABLE ${source}(id serial PRIMARY KEY, manager int, tenant int, parent_id int, legacy int,
        CONSTRAINT "self key" FOREIGN KEY(manager) REFERENCES ${source}(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
        CONSTRAINT "parent key" FOREIGN KEY(tenant,parent_id) REFERENCES ${parent}(tenant,id)
          MATCH FULL ON UPDATE CASCADE ON DELETE RESTRICT);
      INSERT INTO ${source}(manager,tenant,parent_id,legacy) VALUES (2,3,7,404),(NULL,3,7,7);`);
    await client.query(`ALTER TABLE ${source} ADD CONSTRAINT "legacy key" FOREIGN KEY(tenant,legacy) REFERENCES ${parent}(tenant,id) NOT VALID;
      COMMENT ON CONSTRAINT "parent key" ON ${source} IS '引用原''父表';
      CREATE TABLE public.copy_fk_incoming(child int REFERENCES ${source}(id));
      INSERT INTO public.copy_fk_incoming VALUES(2);`);
    const profile = { dialect: 'postgresql', id: '', name: '外键复制隔离库', host: '127.0.0.1',
      port, database, user, password, group: '', color: '#426381', rememberPassword: false } satisfies PostgresConnectionProfile;
    await page.evaluate(input => window.dbark.invoke('connections.save', input), profile);
    await page.reload();
    await page.locator('.connection-row').filter({ hasText: profile.name }).locator('.tree-label').click();
    await page.locator('.database-row').getByRole('button', { name: database, exact: true }).click();

    await load('无外键', 'structure');
    expect(await preview()).not.toContain('FOREIGN KEY');
    await checked().check();
    await expect(dialog.locator('pre')).toBeHidden();
    expect(await preview()).toContain('FOREIGN KEY');
    await checked().uncheck();
    await expect(action(text.apply)).toBeDisabled();
    expect(await preview()).not.toContain('FOREIGN KEY');
    await apply();
    await expect(dialog).toBeHidden();
    expect((await client.query(`SELECT count(*)::int AS n FROM pg_constraint WHERE conrelid='"副本 外键"."无外键"'::regclass AND contype='f'`)).rows)
      .toEqual([{ n: 0 }]);
    // 前一步仅验证默认范围，移除它的独立序列后再核对取消回滚的目标命名空间。
    await client.query('DROP TABLE "副本 外键"."无外键"');

    await load(targetName, 'data');
    await checked().check();
    const sql = await preview();
    expect(sql).toContain('REFERENCES ' + target + '(id)');
    expect(sql).toContain('REFERENCES ' + parent + '(tenant, id) MATCH FULL ON UPDATE CASCADE ON DELETE RESTRICT');
    expect(sql).toContain('NOT VALID');
    expect(sql.indexOf('INSERT INTO')).toBeLessThan(sql.indexOf('ADD CONSTRAINT'));
    await client.query(`ALTER TABLE ${parent} RENAME TO copy_fk_moved; CREATE TABLE ${parent} (tenant int, id int, PRIMARY KEY(tenant,id));`);
    await apply();
    await expect(dialog.getByRole('alert')).toContainText('来源表结构已变化');
    await targetAbsent();
    await client.query(`DROP TABLE ${parent}; ALTER TABLE public.copy_fk_moved RENAME TO copy_fk_parent`);

    await preview();
    await blocker.query(`BEGIN; LOCK TABLE ${parent} IN SHARE ROW EXCLUSIVE MODE`);
    await apply();
    await expect.poll(async () => (await client.query(`SELECT count(*)::int AS n FROM pg_locks l
      JOIN pg_stat_activity a ON a.pid=l.pid WHERE l.relation=$1::regclass AND l.mode='ShareRowExclusiveLock'
        AND NOT l.granted AND a.query LIKE 'ALTER TABLE ONLY %ADD CONSTRAINT%'`, [parent])).rows[0].n,
    { timeout: 3500 }).toBe(1);
    await action(text.cancel).click();
    await expect(dialog.getByRole('status')).toContainText('目标事务已回滚');
    await targetAbsent();
    await blocker.query('ROLLBACK');

    await preview();
    await apply();
    await expect(dialog).toBeHidden();
    expect(await copiedKeys(target)).toEqual([
      { conname: 'legacy key', self: false, originalParent: true, convalidated: false, condeferrable: false, condeferred: false,
        confmatchtype: 's', confupdtype: 'a', confdeltype: 'a', note: null },
      { conname: 'parent key', self: false, originalParent: true, convalidated: true, condeferrable: false, condeferred: false,
        confmatchtype: 'f', confupdtype: 'c', confdeltype: 'r', note: "引用原'父表" },
      { conname: 'self key', self: true, originalParent: false, convalidated: true, condeferrable: true, condeferred: true,
        confmatchtype: 's', confupdtype: 'a', confdeltype: 'n', note: null },
    ]);
    const rows = await client.query(`SELECT * FROM ${source} ORDER BY id`);
    expect((await client.query(`SELECT * FROM ${target} ORDER BY id`)).rows).toEqual(rows.rows);
    await client.query(`DELETE FROM ${target} WHERE id=2`);
    expect((await client.query(`SELECT id, manager FROM ${target}`)).rows).toEqual([{ id: 1, manager: null }]);
    await expect(client.query(`INSERT INTO ${target}(manager,tenant,parent_id) VALUES (2,3,7)`)).rejects.toMatchObject({ code: '23503' });
    expect((await client.query(`SELECT * FROM ${source} ORDER BY id`)).rows).toEqual(rows.rows);
    expect((await client.query('SELECT child FROM public.copy_fk_incoming')).rows).toEqual([{ child: 2 }]);

    await load('仅结构', 'structure');
    await checked().check();
    expect(await preview()).not.toContain('INSERT INTO');
    await apply();
    await expect(dialog).toBeHidden();
    expect((await client.query('SELECT * FROM "副本 外键"."仅结构"')).rows).toEqual([]);
    expect((await client.query(`SELECT count(*)::int AS n FROM pg_constraint
      WHERE conrelid='"副本 外键"."仅结构"'::regclass AND contype='f'`)).rows).toEqual([{ n: 3 }]);
    expect(runtime.pageErrors).toEqual([]);
    await runtime.confirmOwnedDesktopExit(info);
  } catch (reason) {
    runtime.retainOwnedDesktopResources(info);
    throw reason;
  } finally { await Promise.all([blocker.end(), client.end()]); }
});

test('复制 PostgreSQL 普通触发器时保留函数、模式和备注，历史数据不触发业务动作', async ({}, info) => {
  const runtime = require('./desktop-fixture') as Runtime;
  const { page } = runtime.ownedDesktopResources(info);
  const options = isolatedCopyDatabase(info), { database, user, password, port } = options;
  const client = new Client(options);
  const source = '"public"."copy_trigger_source"', target = '"触发器 副本"."数据副本"';
  const dialog = page.getByRole('dialog', { name: text.title, exact: true });
  const action = (name: string) => dialog.getByRole('button', { name, exact: true });
  const triggers = dialog.getByRole('checkbox', { name: text.triggers, exact: true });
  const alert = dialog.getByRole('alert');
  const audit = () => client.query('SELECT relation, event, detail FROM public.copy_trigger_audit ORDER BY detail COLLATE "C"');
  const markFunction = (version: '原版' | '更新') => `CREATE OR REPLACE FUNCTION public.copy_trigger_mark() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      NEW.note := TG_ARGV[0] || '${version}:' || NEW.note;
      INSERT INTO public.copy_trigger_audit VALUES (TG_TABLE_NAME, TG_OP, NEW.note);
      RETURN NEW;
    END; $$`;
  const preview = async () => {
    await action(text.preview).click();
    const sql = dialog.locator('pre');
    await expect(sql.or(alert).first()).toBeVisible();
    expect(await alert.allTextContents()).toEqual([]);
    return sql.innerText();
  };
  const apply = async () => {
    await dialog.getByRole('checkbox', { name: text.confirm, exact: true }).check();
    await action(text.apply).click();
  };
  const open = async (name: string, range: 'structure' | 'data') => {
    await page.locator('.object-row .tree-label').getByText(source, { exact: true }).click();
    await page.locator('.postgres-table-tab:visible').getByRole('button', { name: text.open, exact: true }).click();
    await dialog.getByLabel(text.schema, { exact: true }).selectOption('触发器 副本');
    await dialog.getByLabel(text.name, { exact: true }).fill(name);
    await dialog.getByLabel(text.mode, { exact: true }).selectOption(range);
  };
  const definitions = async (relation: string) => (await client.query(`SELECT tgname, tgenabled::text, tgfoid::text,
    encode(tgargs,'hex') AS args, tgtype::int, tgnewtable, obj_description(oid,'pg_trigger') AS note
    FROM pg_trigger WHERE tgrelid=$1::regclass AND NOT tgisinternal ORDER BY tgname COLLATE "C"`, [relation])).rows;

  try {
    await client.connect();
    await client.query(`CREATE SCHEMA "触发器 副本";
      CREATE TABLE public.copy_trigger_audit(relation text, event text, detail text);
      CREATE TABLE public.copy_trigger_flag(flag boolean PRIMARY KEY);
      INSERT INTO public.copy_trigger_flag VALUES (true), (false);
      CREATE TABLE ${source}(id serial PRIMARY KEY, note text, flag boolean DEFAULT false REFERENCES public.copy_trigger_flag(flag));
      INSERT INTO ${source}(note,flag) VALUES ('历史原值',true);
      ${markFunction('原版')};
      CREATE FUNCTION public.copy_trigger_batch() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        INSERT INTO public.copy_trigger_audit SELECT TG_TABLE_NAME, TG_OP, '计数:' || count(*) FROM copied_rows;
        RETURN NULL;
      END; $$;
      CREATE TRIGGER mark BEFORE INSERT ON ${source} FOR EACH ROW WHEN (NEW.flag)
        EXECUTE FUNCTION public.copy_trigger_mark('进''新：');
      COMMENT ON TRIGGER mark ON ${source} IS '有条件的业务触发器';
      CREATE TRIGGER disabled BEFORE INSERT ON ${source} FOR EACH ROW EXECUTE FUNCTION public.copy_trigger_mark('已停用');
      ALTER TABLE ${source} DISABLE TRIGGER disabled;
      CREATE TRIGGER replica BEFORE UPDATE OF note ON ${source} FOR EACH ROW EXECUTE FUNCTION public.copy_trigger_mark('仅复制');
      ALTER TABLE ${source} ENABLE REPLICA TRIGGER replica;
      CREATE TRIGGER summary AFTER INSERT ON ${source} REFERENCING NEW TABLE AS copied_rows
        FOR EACH STATEMENT EXECUTE FUNCTION public.copy_trigger_batch();
      ALTER TABLE ${source} ENABLE ALWAYS TRIGGER summary;`);
    const profile = { dialect: 'postgresql', id: '', name: '触发器复制隔离库', host: '127.0.0.1',
      port, database, user, password, group: '', color: '#426381', rememberPassword: false } satisfies PostgresConnectionProfile;
    await page.evaluate(input => window.dbark.invoke('connections.save', input), profile);
    await page.reload();
    await page.locator('.connection-row').filter({ hasText: profile.name }).locator('.tree-label').click();
    await page.locator('.database-row').getByRole('button', { name: database, exact: true }).click();

    await open('数据副本', 'data');
    await expect(triggers).not.toBeChecked();
    expect(await preview()).not.toContain('CREATE TRIGGER');
    await triggers.check();
    await expect(action(text.apply)).toBeDisabled();
    await dialog.getByRole('checkbox', { name: text.foreignKeys, exact: true }).check();
    const triggerSql = await preview();
    expect(triggerSql.indexOf('INSERT INTO')).toBeLessThan(triggerSql.indexOf('CREATE TRIGGER'));
    expect(triggerSql.indexOf('ADD CONSTRAINT')).toBeGreaterThan(triggerSql.indexOf('INSERT INTO'));
    expect(triggerSql.indexOf('ADD CONSTRAINT')).toBeLessThan(triggerSql.indexOf('CREATE TRIGGER'));
    expect(triggerSql).toContain('ENABLE REPLICA TRIGGER "replica"');
    expect(triggerSql).toContain('ENABLE ALWAYS TRIGGER "summary"');
    expect(triggerSql).toContain('COMMENT ON TRIGGER "mark" ON ' + target);
    await client.query(markFunction('更新'));
    await apply();
    await expect(alert).toContainText('来源表结构已变化');
    expect((await client.query('SELECT to_regclass($1) AS target', [target])).rows).toEqual([{ target: null }]);
    expect((await audit()).rows).toEqual([]);

    await preview();
    await apply();
    await expect(dialog).toBeHidden();
    expect((await client.query(`SELECT * FROM ${target}`)).rows).toEqual([{ id: 1, note: '历史原值', flag: true }]);
    expect((await audit()).rows).toEqual([]);
    expect(await definitions(target)).toEqual(await definitions(source));
    const write = await client.query(`INSERT INTO ${target}(note,flag) VALUES ('新行',true) RETURNING id, note`);
    expect(write.rows).toEqual([{ id: 2, note: "进'新：更新:新行" }]);
    expect((await audit()).rows).toEqual([
      { relation: '数据副本', event: 'INSERT', detail: '计数:1' },
      { relation: '数据副本', event: 'INSERT', detail: "进'新：更新:新行" },
    ]);
    expect((await client.query(`SELECT * FROM ${source}`)).rows).toEqual([{ id: 1, note: '历史原值', flag: true }]);

    await open('结构副本', 'structure');
    await triggers.check();
    const structureTarget = '"触发器 副本"."结构副本"';
    expect(await preview()).not.toContain('INSERT INTO');
    await apply();
    await expect(dialog).toBeHidden();
    expect(await definitions(structureTarget)).toEqual(await definitions(source));
    expect((await client.query(`SELECT * FROM ${structureTarget}`)).rows).toEqual([]);

    await client.query(`CREATE CONSTRAINT TRIGGER special AFTER INSERT ON ${source} DEFERRABLE INITIALLY DEFERRED
      FOR EACH ROW EXECUTE FUNCTION public.copy_trigger_mark('特殊')`);
    await open('普通结构', 'structure');
    await triggers.check();
    await action(text.preview).click();
    await expect(alert).toContainText('无法随表迁移触发器 special');
    await triggers.uncheck();
    expect(await preview()).not.toContain('CREATE TRIGGER');
    await apply();
    await expect(dialog).toBeHidden();
    expect(await definitions('"触发器 副本"."普通结构"')).toEqual([]);
    expect(runtime.pageErrors).toEqual([]);
    await runtime.confirmOwnedDesktopExit(info);
  } catch (reason) {
    runtime.retainOwnedDesktopResources(info);
    throw reason;
  } finally { await client.end(); }
});

test('复制 PostgreSQL 行级安全策略时保留依赖和权限范围，拒绝只读到部分记录的账号', async ({}, info) => {
  const runtime = require('./desktop-fixture') as Runtime;
  const { page } = runtime.ownedDesktopResources(info);
  const options = isolatedCopyDatabase(info), { database, user, password, port } = options;
  const migrationRole = user + '_rls_copy', readerRole = user + '_writer';
  const owner = new Client(options), migration = new Client({ ...options, user: migrationRole });
  const reader = new Client({ ...options, user: readerRole });
  const schema = '策略 副本', source = '"public"."copy_policy_source"';
  const empty = '"策略 副本"."空策略副本"', target = '"策略 副本"."完整策略副本"';
  const dialog = page.getByRole('dialog', { name: text.title, exact: true });
  const action = (name: string) => dialog.getByRole('button', { name, exact: true });
  const policyOption = dialog.getByRole('checkbox', { name: text.policies, exact: true });
  const mode = dialog.getByLabel(text.mode, { exact: true });
  const alert = dialog.getByRole('alert');
  const preview = async () => {
    await action(text.preview).click();
    const sql = dialog.locator('pre');
    await expect(sql.or(alert).first()).toBeVisible();
    expect(await alert.allTextContents()).toEqual([]);
    return sql.innerText();
  };
  const apply = async () => {
    await dialog.getByRole('checkbox', { name: text.confirm, exact: true }).check();
    await action(text.apply).click();
  };
  const open = async (profileName: string, table: string) => {
    const connection = page.locator('.connection-node').filter({ has: page.getByRole('button', { name: profileName, exact: true }) });
    const connectionLabel = connection.locator('.connection-row .tree-label');
    if (await connectionLabel.getAttribute('aria-expanded') !== 'true') await connectionLabel.click();
    const databaseLabel = connection.locator('.database-row').getByRole('button', { name: database, exact: true });
    if (await databaseLabel.getAttribute('aria-expanded') !== 'true') await databaseLabel.click();
    await connection.locator('.object-row .tree-label').getByText(source, { exact: true }).click();
    await page.locator('.postgres-table-tab:visible').getByRole('button', { name: text.open, exact: true }).click();
    await dialog.getByLabel(text.schema, { exact: true }).selectOption(schema);
    await dialog.getByLabel(text.name, { exact: true }).fill(table);
    await mode.selectOption('data');
  };
  const exists = async (relation: string) => (await owner.query('SELECT to_regclass($1) IS NOT NULL AS present', [relation])).rows[0].present;
  const rules = async (relation: string) => (await owner.query(`SELECT p.polname,
    ARRAY(SELECT role_oid FROM unnest(p.polroles) AS roles(role_oid) ORDER BY role_oid)::text AS polroles, p.polpermissive, p.polcmd::text,
    pg_get_expr(p.polqual,p.polrelid) AS predicate, pg_get_expr(p.polwithcheck,p.polrelid) AS "withCheck", obj_description(p.oid,'pg_policy') AS note,
    ARRAY(SELECT d.refobjid::text FROM pg_depend d WHERE d.classid='pg_policy'::regclass AND d.objid=p.oid
      AND d.refclassid='pg_proc'::regclass ORDER BY d.refobjid)::text AS functions
    FROM pg_policy p WHERE p.polrelid=$1::regclass ORDER BY p.polname COLLATE "C"`, [relation])).rows;
  const flags = async (relation: string) => (await owner.query(`SELECT relrowsecurity AS enabled, relforcerowsecurity AS forced
    FROM pg_class WHERE oid=$1::regclass`, [relation])).rows[0];

  try {
    await owner.connect();
    await migration.connect();
    await reader.connect();
    await owner.query(`CREATE SCHEMA "策略 副本";
      GRANT USAGE, CREATE ON SCHEMA "策略 副本" TO ${migrationRole};
      GRANT USAGE ON SCHEMA "策略 副本" TO ${readerRole};
      CREATE FUNCTION public.copy_policy_allowed(tenant integer) RETURNS boolean LANGUAGE sql IMMUTABLE AS 'SELECT tenant = 1';
      CREATE TABLE ${source}(id serial PRIMARY KEY, tenant integer NOT NULL, note text);
      INSERT INTO ${source}(tenant,note) VALUES (1,'甲租户'),(2,'乙租户');
      CREATE POLICY "基本规则" ON ${source} FOR ALL TO PUBLIC USING (tenant > 0) WITH CHECK (tenant > 0);
      CREATE POLICY "租户规则" ON ${source} AS RESTRICTIVE FOR ALL TO ${readerRole}, ${user}
        USING (public.copy_policy_allowed(tenant)) WITH CHECK (public.copy_policy_allowed(tenant));
      COMMENT ON POLICY "租户规则" ON ${source} IS '只允许甲租户';
      ALTER TABLE ${source} ENABLE ROW LEVEL SECURITY;
      ALTER TABLE ${source} FORCE ROW LEVEL SECURITY;
      GRANT SELECT ON ${source} TO ${migrationRole}, ${readerRole};`);
    expect((await reader.query(`SELECT tenant FROM ${source}`)).rows).toEqual([{ tenant: 1 }]);
    expect((await owner.query(`SELECT tenant FROM ${source}`)).rows).toEqual([{ tenant: 1 }]);
    const profile = (name: string, login: string): PostgresConnectionProfile => ({ dialect: 'postgresql', id: '', name,
      host: '127.0.0.1', port, database, user: login, password, group: '', color: '#426381', rememberPassword: false });
    await page.evaluate(async profiles => {
      for (const item of profiles) await window.dbark.invoke('connections.save', item);
    }, [profile('受强制策略的所有者', user), profile('准许全量的策略迁移', migrationRole)]);
    await page.reload();

    await open('受强制策略的所有者', '空策略副本');
    await policyOption.check();
    await action(text.preview).click();
    await expect(alert).toContainText('当前账号受行级安全策略限制');
    expect(await exists(empty)).toBe(false);
    await mode.selectOption('structure');
    expect(await preview()).not.toContain('INSERT INTO');
    await apply();
    await expect(dialog).toBeHidden();
    expect(await flags(empty)).toEqual({ enabled: true, forced: true });
    expect(await rules(empty)).toEqual(await rules(source));
    expect((await owner.query(`SELECT * FROM ${empty}`)).rows).toEqual([]);

    await open('准许全量的策略迁移', '完整策略副本');
    await expect(policyOption).not.toBeChecked();
    await action(text.preview).click();
    await expect(alert).toContainText('需要勾选复制行级安全策略');
    await policyOption.check();
    const sql = await preview();
    const steps = ['INSERT INTO', 'pg_catalog.setval(', 'CREATE POLICY', 'ENABLE ROW LEVEL SECURITY', 'FORCE ROW LEVEL SECURITY']
      .map(step => sql.indexOf(step));
    expect(steps[0]).toBeGreaterThanOrEqual(0);
    for (let index = 1; index < steps.length; index++) expect(steps[index]).toBeGreaterThan(steps[index - 1]);
    expect(sql).toContain('public.copy_policy_allowed(tenant)');
    await owner.query(`COMMENT ON POLICY "租户规则" ON ${source} IS '只允许甲租户新版'`);
    await apply();
    await expect(alert).toContainText('来源表结构已变化');
    expect(await exists(target)).toBe(false);

    await preview();
    await apply();
    await expect(dialog).toBeHidden();
    expect(await flags(target)).toEqual({ enabled: true, forced: true });
    expect(await rules(target)).toEqual(await rules(source));
    expect((await migration.query(`SELECT * FROM ${target} ORDER BY id`)).rows).toEqual([
      { id: 1, tenant: 1, note: '甲租户' }, { id: 2, tenant: 2, note: '乙租户' },
    ]);
    await expect(reader.query(`SELECT * FROM ${target}`)).rejects.toMatchObject({ code: '42501' });
    await migration.query(`GRANT SELECT, INSERT ON ${target} TO ${readerRole}`);
    expect((await reader.query(`SELECT tenant FROM ${target}`)).rows).toEqual([{ tenant: 1 }]);
    await expect(reader.query(`INSERT INTO ${target}(id,tenant,note) VALUES (11,2,'禁止新增')`)).rejects.toMatchObject({ code: '42501' });
    await reader.query(`INSERT INTO ${target}(id,tenant,note) VALUES (12,1,'允许新增')`);
    expect((await reader.query(`SELECT id FROM ${target} ORDER BY id`)).rows).toEqual([{ id: 1 }, { id: 12 }]);
    expect((await migration.query(`SELECT id FROM ${source} ORDER BY id`)).rows).toEqual([{ id: 1 }, { id: 2 }]);

    expect(await flags(source)).toEqual({ enabled: true, forced: true });
    await owner.query(`ALTER TABLE ${source} NO FORCE ROW LEVEL SECURITY`);
    await open('受强制策略的所有者', '表所有者副本');
    await policyOption.check();
    expect(await preview()).toContain('ENABLE ROW LEVEL SECURITY');
    await apply();
    await expect(dialog).toBeHidden();
    const ownerCopy = '"策略 副本"."表所有者副本"';
    expect(await flags(ownerCopy)).toEqual({ enabled: true, forced: false });
    expect((await owner.query(`SELECT id FROM ${ownerCopy} ORDER BY id`)).rows).toEqual([{ id: 1 }, { id: 2 }]);
    expect(runtime.pageErrors).toEqual([]);
    await runtime.confirmOwnedDesktopExit(info);
  } catch (reason) {
    runtime.retainOwnedDesktopResources(info);
    throw reason;
  } finally { await Promise.all([owner.end(), migration.end(), reader.end()]); }
});
