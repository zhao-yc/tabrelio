import { Client } from 'pg';
import type { PostgresConnectionProfile } from '../../src/shared/contracts';
import { postgresDataCompareZh as endpoint } from '../../src/shared/postgresDataCompare';
import { postgresStructureCompareZh as structure } from '../../src/shared/postgresStructureCompare';
import { postgresStructureBatchZh as compare } from '../../src/renderer/locales/postgresStructureBatch.zh-CN';
import { postgresTableTransferBatchZh as create } from '../../src/renderer/locales/postgresTableTransferBatch.zh-CN';
import { zh } from '../../src/renderer/locales/zh-CN';
import { confirmOwnedDesktopExit, expect, ownedDesktopResources, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';

test.skip(process.env.DBARK_POSTGRES_STRUCTURE_COMPARE_NATIVE !== '1', '仅运行隔离 PostgreSQL 缺表批量补建');
test.use({ preserveOnUnconfirmedExit: true, trace: 'off', screenshot: 'off', video: 'off' });
test.describe.configure({ timeout: 120000, retries: 0 });

test('从多表比较批量补建，既有父表和同批父表按各自配对绑定', async ({}, info) => {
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
  const catalogue = '"public"."原目录"', pairedCatalogue = '"部署 区"."异名目录"';
  const order = '"public"."批建订单"', detail = '"public"."批建明细"';
  const orderCopy = '"部署 区"."订单归档"', detailCopy = '"部署 区"."批建明细"';
  const readMissing = async () => (await right.query('SELECT to_regclass($1) IS NULL AS orders, to_regclass($2) IS NULL AS details',
    [orderCopy, detailCopy])).rows[0];
  try {
    await left.connect(); await right.connect();
    await left.query(`CREATE TABLE ${catalogue}(id int PRIMARY KEY);
      INSERT INTO ${catalogue} VALUES (1),(2);
      CREATE TABLE ${order}(id int PRIMARY KEY, reference int CONSTRAINT "部署目录引用" REFERENCES ${catalogue}(id));
      INSERT INTO ${order} VALUES (10,1),(20,2);
      CREATE TABLE ${detail}(id int PRIMARY KEY, order_id int CONSTRAINT "部署订单引用" REFERENCES ${order}(id), note text);
      INSERT INTO ${detail} VALUES (100,10,'保留'),(200,20,'排除');`);
    await right.query(`CREATE SCHEMA "部署 区"; CREATE TABLE ${catalogue}(id int PRIMARY KEY);
      INSERT INTO ${catalogue} VALUES (1),(2);
      CREATE TABLE ${pairedCatalogue}(id int PRIMARY KEY); INSERT INTO ${pairedCatalogue} VALUES (1);`);
    const profile = (name: string, db: string, dbPort: number): PostgresConnectionProfile => ({
      id: '', dialect: 'postgresql', name, group: '', color: '#123456', host: '127.0.0.1', port: dbPort,
      database: db, user, password, rememberPassword: false,
    });
    await page.evaluate(async profiles => {
      for (const item of profiles) await window.dbark.invoke('connections.save', item);
    }, [profile('补建来源', database, port), profile('补建目标', destination, targetPort)]);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: structure.title, exact: true },
      () => { if (ownedDesktopResources(info).page !== page) throw Error('补建窗口归属已变化'); })).click();
    await page.getByRole('dialog', { name: structure.title, exact: true }).getByRole('button', { name: compare.open, exact: true }).click();
    const comparison = page.getByRole('dialog', { name: compare.title, exact: true });
    for (const [side, connection, db] of [[compare.source, '补建来源', database], [compare.target, '补建目标', destination]]) {
      await comparison.getByLabel(side + endpoint.connection, { exact: true }).selectOption({ label: connection });
      await comparison.getByLabel(side + endpoint.database, { exact: true }).selectOption(db);
    }
    await comparison.getByRole('button', { name: compare.load, exact: true }).click();
    await comparison.getByLabel(compare.sourceTable, { exact: true }).selectOption(catalogue);
    await comparison.getByLabel(compare.targetTable, { exact: true }).selectOption(pairedCatalogue);
    await comparison.getByRole('button', { name: compare.add, exact: true }).click();
    await comparison.getByLabel(compare.filter, { exact: true }).fill('批建');
    await comparison.getByText(compare.sourceOnly(2), { exact: true }).click();
    await comparison.getByRole('button', { name: compare.createMissingBatch, exact: true }).click();
    const batch = page.getByRole('dialog', { name: create.createFromComparison, exact: true });
    const mode = batch.getByLabel(create.mode, { exact: true });
    await expect(mode).toHaveValue('create-structure');
    await expect(mode.locator('option')).toHaveCount(2);
    await batch.getByRole('button', { name: create.load, exact: true }).click();
    await expect(batch.getByLabel(create.tables, { exact: true }).locator('option')).toHaveCount(2);
    await batch.getByRole('button', { name: create.addMatches, exact: true }).click();
    for (const table of [order, detail]) await batch.getByLabel(create.schemaFor(table), { exact: true }).selectOption('部署 区');
    await batch.getByLabel(create.nameFor(order), { exact: true }).fill('订单归档');
    await mode.selectOption('create-data');
    const review = batch.getByRole('group', { name: create.preview, exact: true });
    const alert = batch.getByRole('alert');
    const apply = review.getByRole('button', { name: create.apply, exact: true });
    const plan = async (rows: number) => {
      await batch.getByRole('button', { name: create.preview, exact: true }).click();
      await expect(review.or(alert).first()).toBeVisible();
      await expect(alert).toHaveCount(0);
      await expect(review.getByText(detail + ' → ' + detailCopy + ' · ' + create.rows(rows), { exact: true })).toBeVisible();
      await expect(apply).toBeDisabled();
      await review.getByLabel(create.confirm, { exact: true }).fill(destination);
    };
    await plan(2);
    await review.getByText(create.sql, { exact: true }).click();
    await expect(review.locator('pre')).toContainText('REFERENCES ' + pairedCatalogue);
    await expect(review.locator('pre')).toContainText('REFERENCES ' + orderCopy);
    expect(await readMissing()).toEqual({ orders: true, details: true });
    await right.query(`DROP TABLE ${pairedCatalogue}; CREATE TABLE ${pairedCatalogue}(id int PRIMARY KEY);
      INSERT INTO ${pairedCatalogue} VALUES (1);`);
    await apply.click();
    await expect(alert).toContainText('两端定义或记录范围已变化');
    expect(await readMissing()).toEqual({ orders: true, details: true });
    await plan(2);
    await apply.click();
    await expect(alert).toContainText(/foreign key constraint/i);
    expect(await readMissing()).toEqual({ orders: true, details: true });
    expect((await right.query('SELECT id FROM ' + catalogue + ' ORDER BY id')).rows).toEqual([{ id: 1 }, { id: 2 }]);

    for (const [table, id] of [[order, '10'], [detail, '100']]) {
      const entry = batch.getByRole('group', { name: table, exact: true });
      await entry.getByText(create.sourceFilter, { exact: true }).click();
      const form = entry.locator('form.filter-rule-form');
      await form.getByLabel(zh.table.text009).selectOption('id');
      await form.getByLabel(zh.table.filterOperatorLabel).selectOption('=');
      await form.getByLabel(zh.table.text011).fill(id);
      await form.locator('button[type="submit"]').click();
    }
    await plan(1);
    await apply.click();
    await expect(batch.getByRole('status').filter({ hasText: '已确认新建 2 张目标表并核对 2 行' })).toBeVisible();
    expect((await right.query('SELECT id, reference FROM ' + orderCopy)).rows).toEqual([{ id: 10, reference: 1 }]);
    expect((await right.query('SELECT * FROM ' + detailCopy)).rows).toEqual([{ id: 100, order_id: 10, note: '保留' }]);
    const binding = 'SELECT confrelid=$2::regclass AS matched FROM pg_constraint WHERE conrelid=$1::regclass AND conname=$3';
    expect((await right.query(binding, [orderCopy, pairedCatalogue, '部署目录引用'])).rows).toEqual([{ matched: true }]);
    expect((await right.query(binding, [detailCopy, orderCopy, '部署订单引用'])).rows).toEqual([{ matched: true }]);
    await batch.getByRole('button', { name: create.backToComparison, exact: true }).click();
    await expect(comparison.getByRole('status').filter({ hasText: compare.createdBatch(2, 2) })).toBeVisible();
    const pairRow = (source: string) => comparison.getByRole('row').filter({ has: page.getByRole('cell', { name: source, exact: true }) });
    for (const [source, target] of [[catalogue, pairedCatalogue], [order, orderCopy], [detail, detailCopy]]) {
      await expect(pairRow(source).getByRole('cell', { name: target, exact: true })).toBeVisible();
    }
    await comparison.getByRole('button', { name: compare.run, exact: true }).click();
    await expect(comparison.getByRole('status')).toHaveText(compare.finished);
    await expect(pairRow(detail)).toContainText(compare.same);
    expect(pageErrors).toEqual([]);
    await comparison.getByRole('button', { name: structure.close, exact: true }).click();
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  } finally { await Promise.allSettled([left.end(), right.end()]); }
});
