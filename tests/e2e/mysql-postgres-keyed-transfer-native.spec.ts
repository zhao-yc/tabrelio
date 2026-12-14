import { Client } from 'pg';
import mysql from 'mysql2/promise';
import type { ConnectionProfile } from '../../src/shared/contracts';
import { postgresDataCompareZh as endpoint } from '../../src/shared/postgresDataCompare';
import { mysqlPostgresTransferTitle, postgresMysqlTransferMenu, postgresMysqlTransferTitle } from '../../src/shared/postgresMysqlTransfer';
import { postgresMysqlTransferZh as text } from '../../src/renderer/locales/postgresMysqlTransfer.zh-CN';
import { confirmOwnedDesktopExit, expect, ownedDesktopResources, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';

test.skip(process.env.DBARK_POSTGRES_MYSQL_TRANSFER !== '1', '需要 MySQL／MariaDB 和 PostgreSQL 隔离回环实例');
test.use({ preserveOnUnconfirmedExit: true, trace: 'off', screenshot: 'off', video: 'off' });

test('跨库按唯一键合并、按主键更新和补入，核对失效预览与批次回滚', async ({}, info) => {
  test.setTimeout(120000);
  const name = process.env.DBARK_TRANSFER_DATABASE ?? '', mysqlDb = name + '_target';
  const password = process.env.DBARK_TRANSFER_PASSWORD ?? '', dialect = process.env.DBARK_TRANSFER_TARGET_DIALECT;
  const pgPort = Number(process.env.DBARK_TRANSFER_SOURCE_PORT), mysqlPort = Number(process.env.DBARK_TRANSFER_TARGET_PORT);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL || process.env.DBARK_USER_DATA ||
    info.config.workers !== 1 || info.retry || !/^tabrelio_xfer_[a-f0-9]{12}$/.test(name) || !/^[a-f0-9]{64}$/.test(password) ||
    (dialect !== 'mysql' && dialect !== 'mariadb') || pgPort === mysqlPort ||
    [pgPort, mysqlPort].some(port => !Number.isInteger(port) || port < 1025 || port > 65535)) throw Error('需要本轮独占回环数据库');
  const { page } = ownedDesktopResources(info);
  const login = { host: '127.0.0.1', user: name, password };
  const target = new Client({ ...login, database: name, port: pgPort });
  let source: Awaited<ReturnType<typeof mysql.createConnection>> | undefined;
  try {
    await target.connect();
    source = await mysql.createConnection({ ...login, database: mysqlDb, port: mysqlPort, charset: 'utf8mb4_bin' });
    await source.query(`CREATE TABLE keyed_merge_src (id int PRIMARY KEY, area varchar(12) NOT NULL, item int, amount decimal(24,6)) ENGINE=InnoDB`);
    await source.query("INSERT INTO keyed_merge_src VALUES (11,'North',2,9007199254740993.012345),(12,'South',2,2.123456)");
    for (const table of ['keyed_update_src', 'keyed_skip_src']) {
      await source.query('CREATE TABLE ?? (id int PRIMARY KEY, note varchar(30)) ENGINE=InnoDB', [table]);
      await source.query("INSERT INTO ?? VALUES (1,'新值'),(2,'新增')", [table]);
    }
    await target.query(`CREATE COLLATION public.keyed_ci (provider=icu, locale='und-u-ks-level2', deterministic=false);
      CREATE TABLE public.keyed_merge_dst (id int PRIMARY KEY, area text COLLATE public.keyed_ci NOT NULL, item int NOT NULL, amount numeric(24,6));
      CREATE UNIQUE INDEX keyed_business ON public.keyed_merge_dst (area,item);
      INSERT INTO public.keyed_merge_dst VALUES (100,'NORTH',2,1);
      CREATE TABLE public.keyed_update_dst (id int PRIMARY KEY, note text CHECK (note <> '拒绝'), local_note text NOT NULL) PARTITION BY RANGE(id);
      CREATE TABLE public.keyed_update_leaf PARTITION OF public.keyed_update_dst FOR VALUES FROM (0) TO (50);
      INSERT INTO public.keyed_update_dst VALUES (1,'原值','保留');
      CREATE TABLE public.keyed_skip_dst (id int PRIMARY KEY, note text);
      INSERT INTO public.keyed_skip_dst VALUES (1,'原值');`);
    const insertUser = name + '_' + dialect + '_insert';
    await target.query(`CREATE ROLE "${insertUser}" LOGIN PASSWORD '${password}';
      GRANT USAGE ON SCHEMA public TO "${insertUser}";
      GRANT SELECT, INSERT ON public.keyed_skip_dst TO "${insertUser}";`);
    const profiles: ConnectionProfile[] = [
      { ...login, database: mysqlDb, port: mysqlPort, id: '', dialect, name: '隔离 ' + dialect, group: '', color: '#123456', rememberPassword: false },
      { ...login, database: name, port: pgPort, id: '', dialect: 'postgresql', name: '隔离 PostgreSQL', group: '', color: '#123456', rememberPassword: false },
      { ...login, user: insertUser, database: name, port: pgPort, id: '', dialect: 'postgresql', name: '隔离 PostgreSQL 仅补入', group: '', color: '#123456', rememberPassword: false },
    ];
    const ids = await page.evaluate(async profiles => {
      const saved: string[] = [];
      for (const profile of profiles) saved.push((await window.dbark.invoke('connections.save', profile)).id);
      return saved;
    }, profiles);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: postgresMysqlTransferMenu, exact: true })).click();
    await page.getByRole('dialog', { name: postgresMysqlTransferTitle, exact: true }).getByLabel(text.direction).selectOption('reverse');
    const dialog = page.getByRole('dialog', { name: mysqlPostgresTransferTitle, exact: true });
    await dialog.getByLabel(text.mysqlSource + endpoint.connection, { exact: true }).selectOption(ids[0]);
    await dialog.getByLabel(text.postgresTarget + endpoint.connection, { exact: true }).selectOption(ids[1]);
    await dialog.getByLabel(text.mysqlSource + endpoint.database, { exact: true }).selectOption(mysqlDb);
    await dialog.getByLabel(text.postgresTarget + endpoint.database, { exact: true }).selectOption(name);
    for (const [name, mode] of [['merge', 'merge'], ['update', 'update-existing'], ['skip', 'skip-existing']]) {
      const table = `"public"."keyed_${name}_dst"`;
      await dialog.getByLabel(text.targetMode, { exact: true }).selectOption(mode);
      await dialog.getByLabel(text.mysqlSource + endpoint.table, { exact: true }).selectOption(`keyed_${name}_src`);
      await dialog.getByLabel(text.postgresTarget + endpoint.table, { exact: true }).selectOption(table);
      await dialog.getByRole('button', { name: text.add, exact: true }).click();
      await expect(dialog.getByRole('button', { name: `${text.remove} ${table}`, exact: true })).toBeVisible();
    }
    await dialog.getByLabel('"public"."keyed_merge_dst" ' + text.key, { exact: true }).selectOption('keyed_business');
    const review = dialog.getByRole('button', { name: text.previewTransfer, exact: true });
    const submit = dialog.getByRole('button', { name: text.applyTransfer, exact: true });
    const outcome = dialog.getByRole('alert');
    const preview = async () => {
      await review.click();
      await expect.poll(async () => await submit.isVisible() ? '已预览' : (await outcome.allTextContents()).join('；'), { timeout: 15000 }).toBe('已预览');
      const plan = dialog.getByRole('region', { name: text.previewTransfer, exact: true });
      await expect(plan.getByRole('row').filter({ hasText: 'keyed_merge_src' })).toContainText('keyed_business · 新增 1 · 更新 1');
      await expect(plan.getByRole('row').filter({ hasText: 'keyed_update_src' })).toContainText('更新 1 · 跳过已存在 0 · 跳过未匹配 1');
      await expect(plan.getByRole('row').filter({ hasText: 'keyed_skip_src' })).toContainText('新增 1 · 更新 0 · 跳过已存在 1');
    };
    const merged = async () => (await target.query('SELECT id,amount::text FROM public.keyed_merge_dst ORDER BY id')).rows;
    await preview();
    await target.query('UPDATE public.keyed_merge_dst SET amount=7 WHERE id=100');
    await submit.click();
    await expect(outcome).toContainText('匹配记录已变化');
    expect(await merged()).toEqual([{ id: 100, amount: '7.000000' }]);

    await source.query("UPDATE keyed_update_src SET note='拒绝' WHERE id=1");
    await preview();
    await submit.click();
    await expect(outcome).toContainText('本批记录均已回滚');
    expect(await page.evaluate(() => window.dbark.invoke('tasks.list', {}))).toContainEqual(expect.objectContaining({
      status: 'failed', dataTransferReceipt: expect.objectContaining({ kind: 'cross-engine', outcome: 'rolled-back', tables: [] }),
    }));
    expect(await merged()).toEqual([{ id: 100, amount: '7.000000' }]);
    expect((await target.query('SELECT id,note FROM public.keyed_skip_dst')).rows).toEqual([{ id: 1, note: '原值' }]);

    await source.query("UPDATE keyed_update_src SET note='更新' WHERE id=1");
    await preview();
    await submit.click();
    await expect(dialog.getByRole('status').filter({ hasText: text.committed })).toContainText(text.written(4));
    const committed = (await page.evaluate(() => window.dbark.invoke('tasks.list', {}))).find(task =>
      task.dataTransferReceipt?.outcome === 'completed');
    expect(committed).toMatchObject({ status: 'completed', dataTransferReceipt: {
      source: { dialect, database: mysqlDb, connection: '隔离 ' + dialect },
      target: { dialect: 'postgresql', database: name, connection: '隔离 PostgreSQL' },
      tables: expect.arrayContaining([
        expect.objectContaining({ name: expect.stringContaining('keyed_merge_dst'), rows: 2, matchedRows: 1, insertedRows: 1, skippedSourceRows: 0 }),
        expect.objectContaining({ name: expect.stringContaining('keyed_skip_dst'), rows: 1, matchedRows: 0, insertedRows: 1, skippedSourceRows: 1 }),
      ]),
    } });
    expect(await merged()).toEqual([{ id: 12, amount: '2.123456' }, { id: 100, amount: '9007199254740993.012345' }]);
    expect((await target.query('SELECT area FROM public.keyed_merge_dst WHERE id=100')).rows).toEqual([{ area: 'NORTH' }]);
    expect((await target.query('SELECT id,note,local_note FROM public.keyed_update_dst')).rows).toEqual([{ id: 1, note: '更新', local_note: '保留' }]);
    expect((await target.query('SELECT id,note FROM public.keyed_skip_dst ORDER BY id')).rows).toEqual([{ id: 1, note: '原值' }, { id: 2, note: '新增' }]);

    await source.query("INSERT INTO keyed_merge_src VALUES (13,'north',2,3)");
    await review.click();
    await expect(outcome).toContainText('来源匹配键不能包含空值或按目标规则等价的重复值');
    await source.query('UPDATE keyed_merge_src SET item=NULL WHERE id=13');
    await review.click();
    await expect(review).toBeEnabled();
    await expect(outcome).toContainText('来源匹配键不能包含空值或按目标规则等价的重复值');
    expect(await merged()).toHaveLength(2);

    await source.query("INSERT INTO keyed_skip_src VALUES (3,'仅插入账号')");
    await dialog.getByLabel(text.postgresTarget + endpoint.connection, { exact: true }).selectOption(ids[2]);
    await dialog.getByLabel(text.postgresTarget + endpoint.database, { exact: true }).selectOption(name);
    await dialog.getByLabel(text.mysqlSource + endpoint.table, { exact: true }).selectOption('keyed_skip_src');
    await dialog.getByLabel(text.postgresTarget + endpoint.table, { exact: true }).selectOption('"public"."keyed_skip_dst"');
    await dialog.getByRole('button', { name: text.add, exact: true }).click();
    await review.click();
    await expect(dialog.getByRole('region', { name: text.previewTransfer, exact: true })).toContainText('新增 1 · 更新 0 · 跳过已存在 2');
    await submit.click();
    await expect(dialog.getByRole('status').filter({ hasText: text.committed })).toContainText(text.written(1));
    expect((await target.query('SELECT note FROM public.keyed_skip_dst WHERE id=3')).rows).toEqual([{ note: '仅插入账号' }]);
    expect(pageErrors).toEqual([]);
  } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
  finally { await source?.end(); await target.end(); }
  await confirmOwnedDesktopExit(info);
});
