import { Client } from 'pg';
import type { PostgresConnectionProfile } from '../../src/shared/contracts';
import { postgresDataCompareZh as endpoint } from '../../src/shared/postgresDataCompare';
import { postgresStructureCompareZh as structure } from '../../src/shared/postgresStructureCompare';
import { postgresViewBatchZh as text, postgresViewCompareZh as single } from '../../src/renderer/locales/postgresViewCompare.zh-CN';
import { confirmOwnedDesktopExit, expect, ownedDesktopResources, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';
import { saveStructureScript } from './structure-script-fixture';

test.skip(process.env.DBARK_POSTGRES_STRUCTURE_COMPARE_NATIVE !== '1', '仅运行隔离 PostgreSQL 批量视图');
test.use({ preserveOnUnconfirmedExit: true, trace: 'off', screenshot: 'off', video: 'off' });
test.describe.configure({ timeout: 120000, retries: 0 });

test('按依赖批量新建并迁移视图，外部依赖漂移和回读失败时保留原目标', async ({}, info) => {
  const database = process.env.DBARK_POSTGRES_TEST_DATABASE ?? '', destination = process.env.DBARK_POSTGRES_COMPARE_TARGET ?? '';
  const user = process.env.DBARK_POSTGRES_TEST_USER ?? '', password = process.env.DBARK_POSTGRES_TEST_PASSWORD ?? '';
  const port = Number(process.env.DBARK_POSTGRES_TEST_PORT), targetPort = Number(process.env.DBARK_POSTGRES_TARGET_PORT ?? port);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || !['darwin', 'win32'].includes(process.platform) || info.retry || info.config.workers !== 1 ||
      !/^tabrelio_pg_[a-f0-9]{12}$/.test(database) || (destination !== database + '_target' && (targetPort === port || destination !== database)) ||
      user !== database || !/^[a-f0-9]{64}$/.test(password) || [port, targetPort].some(value => !Number.isInteger(value) || value <= 1024 || value > 65535) ||
      ['DBARK_EXECUTABLE_PATH', 'DBARK_DEV_URL', 'DBARK_USER_DATA'].some(key => process.env[key])) throw Error('需要本轮独占源码和 PostgreSQL 回环连接');
  const { page } = ownedDesktopResources(info);
  const options = { host: '127.0.0.1', user, password, connectionTimeoutMillis: 2000 };
  const left = new Client({ ...options, port, database });
  const right = new Client({ ...options, port: targetPort, database: destination });
  const base = '"public"."批量视图底表"', external = '"public"."批次外部"';
  const parent = '"来源 区"."最底层"', middle = '"来源 区"."中间层"', child = '"其余 区"."顶层"';
  const parentCopy = '"发布 区"."父新名"', middleCopy = '"发布 区"."中新名"', childCopy = '"发布 区"."顶新名"';
  const reader = user + '_writer';
  try {
    await left.connect(); await right.connect();
    await left.query('CREATE SCHEMA "来源 区"; CREATE SCHEMA "其余 区"; CREATE TABLE ' + base + '(id int PRIMARY KEY);' +
      'CREATE TABLE ' + external + '(amount int); CREATE VIEW ' + parent + ' WITH (security_barrier=true) AS SELECT id FROM ' + base + ';' +
      'CREATE VIEW ' + middle + ' AS SELECT p.id FROM ' + parent + ' AS p WHERE p.id>0;' +
      'CREATE VIEW ' + child + ' AS SELECT m.id,e.amount FROM ' + middle + ' AS m CROSS JOIN ' + external + ' AS e;' +
      'COMMENT ON VIEW ' + parent + " IS '源底层说明'; GRANT USAGE ON SCHEMA \"来源 区\", \"其余 区\" TO " + reader +
      '; GRANT SELECT ON ' + [parent, middle, child].join(', ') + ' TO ' + reader);
    await right.query('CREATE SCHEMA "来源 区"; CREATE SCHEMA "发布 区"; CREATE TABLE ' + base + '(id int PRIMARY KEY);' +
      'INSERT INTO ' + base + ' VALUES (4); CREATE TABLE ' + external + '(amount int); INSERT INTO ' + external + ' VALUES (42)');
    const targetViews = async () => (await right.query('SELECT n.nspname,c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace ' +
      "WHERE c.relkind='v' AND n.nspname IN ('来源 区','发布 区') ORDER BY 1,2")).rows;
    const profile = (name: string, db: string, dbPort: number, login: string): PostgresConnectionProfile => ({
      id: '', dialect: 'postgresql', name, group: '', color: '#123456', host: '127.0.0.1', port: dbPort,
      database: db, user: login, password, rememberPassword: false,
    });
    await page.evaluate(async profiles => {
      for (const item of profiles) await window.dbark.invoke('connections.save', item);
    }, [profile('只读批量视图源', database, port, reader), profile('批量视图目标', destination, targetPort, user)]);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: structure.title, exact: true },
      () => { if (ownedDesktopResources(info).page !== page) throw Error('视图窗口归属已变化'); })).click();
    await page.getByRole('dialog', { name: structure.title, exact: true }).getByRole('button', { name: single.open, exact: true }).click();
    await page.getByRole('dialog', { name: single.title, exact: true }).getByRole('button', { name: text.open, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: text.title, exact: true });
    for (const [side, connection, db] of [[text.source, '只读批量视图源', database], [text.target, '批量视图目标', destination]]) {
      await dialog.getByLabel(side + endpoint.connection, { exact: true }).selectOption({ label: connection });
      await dialog.getByLabel(side + endpoint.database, { exact: true }).selectOption(db);
    }
    await dialog.getByRole('button', { name: text.load, exact: true }).click();
    const available = dialog.getByLabel(text.available, { exact: true });
    const alert = dialog.getByRole('alert');
    await expect(available.or(alert).first()).toBeVisible();
    await expect(alert).toHaveCount(0);
    for (const [view, name] of [[child, '顶新名'], [middle, '中新名'], [parent, '父新名']]) {
      await available.selectOption(view);
      await dialog.getByRole('button', { name: text.add, exact: true }).click();
      await dialog.getByLabel(text.schemaFor(view), { exact: true }).selectOption('发布 区');
      await dialog.getByLabel(text.nameFor(view), { exact: true }).fill(name);
    }
    const preview = dialog.getByRole('button', { name: text.preview, exact: true });
    const apply = dialog.getByRole('button', { name: text.apply, exact: true });
    const plan = async () => {
      await preview.click();
      const review = dialog.getByRole('group', { name: text.statements, exact: true });
      await expect(review.or(alert).first()).toBeVisible();
      await expect(alert).toHaveCount(0);
      const order = review.getByRole('listitem');
      await expect(order.nth(0)).toContainText(parent + ' → ' + parentCopy);
      await expect(order.nth(1)).toContainText(middle + ' → ' + middleCopy);
      await expect(order.nth(2)).toContainText(child + ' → ' + childCopy);
      const sql = review.locator('pre');
      await expect(sql).toContainText('CREATE VIEW ' + parent);
      await expect(sql).toContainText('SET SCHEMA "发布 区"');
      await expect(sql).toContainText('RENAME TO "父新名"');
      await expect(apply).toBeDisabled();
      await review.getByLabel(text.confirmation, { exact: true }).fill(destination);
      await expect(apply).toBeEnabled();
    };

    await plan();
    await saveStructureScript(dialog.getByRole('group', { name: text.statements, exact: true }), info, '批量视图补建.sql');
    expect(await targetViews()).toEqual([]);
    await right.query('DROP TABLE ' + external + '; CREATE TABLE ' + external + '(amount bigint); INSERT INTO ' + external + ' VALUES(42)');
    await apply.click();
    await expect(alert).toContainText('视图、目标 schema 或依赖已变化');
    expect(await targetViews()).toEqual([]);
    await plan();
    await apply.click();
    await expect(alert).toContainText('目标视图定义、属性或依赖与来源不同');
    expect(await targetViews()).toEqual([]);
    expect((await page.evaluate(() => window.dbark.invoke('tasks.list', {}))).find(task =>
      task.kind === 'postgres.structureCompare.view.batch.apply')).toMatchObject({ status: 'failed', structureSyncReceipt: {
      viewSync: true, outcome: 'not-committed', tables: Array.from({ length: 3 }, () => ({
        kind: 'view', create: true, stage: 'not-committed', verified: 0,
      })),
    } });
    expect((await right.query('SELECT amount::text FROM ' + external)).rows).toEqual([{ amount: '42' }]);

    await right.query('ALTER TABLE ' + external + ' ALTER COLUMN amount TYPE integer');
    await plan();
    await apply.click();
    await expect(dialog.getByRole('status').filter({ hasText: '已同步并核对 3 项' })).toBeVisible();
    const receipt = (await page.evaluate(() => window.dbark.invoke('tasks.list', {}))).find(task =>
      task.kind === 'postgres.structureCompare.view.batch.apply');
    expect(receipt).toMatchObject({ status: 'completed', structureSyncReceipt: { outcome: 'verified', viewSync: true, tables:
      expect.arrayContaining([parentCopy, middleCopy, childCopy].map(table =>
        expect.objectContaining({ table, kind: 'view', create: true, selected: 1, verified: 1, stage: 'verified' }))),
    } });
    expect(await targetViews()).toEqual(['中新名', '父新名', '顶新名'].map(relname => ({ nspname: '发布 区', relname })));
    expect((await right.query('SELECT * FROM ' + childCopy)).rows).toEqual([{ id: 4, amount: 42 }]);
    const rules = 'SELECT EXISTS (SELECT FROM pg_rewrite r JOIN pg_depend d ON d.classid=\'pg_rewrite\'::regclass AND d.objid=r.oid ' +
      "WHERE r.ev_class=$1::regclass AND d.refclassid='pg_class'::regclass AND d.refobjid=$2::regclass) AS bound";
    expect((await right.query(rules, [childCopy, middleCopy])).rows).toEqual([{ bound: true }]);
    expect((await right.query(rules, [middleCopy, parentCopy])).rows).toEqual([{ bound: true }]);
    expect((await right.query("SELECT reloptions,obj_description(oid,'pg_class') AS comment FROM pg_class WHERE oid=$1::regclass", [parentCopy])).rows)
      .toEqual([{ reloptions: ['security_barrier=true'], comment: '源底层说明' }]);
    expect((await left.query('SELECT to_regclass($1) IS NOT NULL AS intact', [parent])).rows).toEqual([{ intact: true }]);
    expect(pageErrors).toEqual([]);
    await dialog.getByRole('button', { name: text.close, exact: true }).click();
    await confirmOwnedDesktopExit(info);
  } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
  finally { await Promise.allSettled([left.end(), right.end()]); }
});
