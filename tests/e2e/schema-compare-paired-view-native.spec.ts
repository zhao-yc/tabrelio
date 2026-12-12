import mysql, { type RowDataPacket } from 'mysql2/promise';
import type { NetworkConnectionProfile } from '../../src/shared/contracts';
import { uiCommandLabels } from '../../src/shared/uiCommands.zh-CN';
import { mysqlDataTransferZh as transfer } from '../../src/renderer/locales/mysqlDataTransfer.zh-CN';
import { schemaCompareZh as compare } from '../../src/renderer/locales/schemaCompare.zh-CN';
import { mysqlSchemaCompareBatchProfilesZh as profileText, schemaCompareBatchZh as batchText } from '../../src/renderer/locales/schemaCompareBatch.zh-CN';
import { confirmOwnedDesktopExit, expect, page, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';

test.use({ trace: 'off', screenshot: 'off', video: 'off', preserveOnUnconfirmedExit: true });
test.skip(!process.env.DBARK_TRANSFER_DIALECT, '需要两套独占回环数据库');

test('视图同步与补建使用结构方案中的异名底表配对', async ({}, info) => {
  test.setTimeout(85000);
  const sourceDb = process.env.DBARK_TRANSFER_DATABASE ?? '', targetDb = process.env.DBARK_TRANSFER_FK_TARGET_DATABASE ?? '';
  const password = process.env.DBARK_TRANSFER_PASSWORD ?? '';
  const sourceDialect = process.env.DBARK_TRANSFER_DIALECT, targetDialect = process.env.DBARK_TRANSFER_TARGET_DIALECT ?? sourceDialect;
  const [sourcePort, targetPort] = [process.env.DBARK_TRANSFER_SOURCE_PORT, process.env.DBARK_TRANSFER_TARGET_PORT].map(Number);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL ||
      sourceDialect !== 'mysql' && sourceDialect !== 'mariadb' || targetDialect !== 'mysql' && targetDialect !== 'mariadb' ||
      !/^tabrelio_js_[a-f0-9]{12}$/.test(sourceDb) || targetDb !== sourceDb + '_copy' || !/^[a-f0-9]{64}$/.test(password) ||
      sourcePort === targetPort || [sourcePort, targetPort].some(port => !Number.isInteger(port) || port <= 1024 || port > 65535))
    throw Error('本例只允许两套独占回环数据库');
  const connect = (port: number, database: string) => mysql.createConnection({ host: '127.0.0.1', port, database, user: sourceDb, password, charset: 'utf8mb4_bin' });
  const source = await connect(sourcePort, sourceDb);
  let target: Awaited<ReturnType<typeof connect>> | undefined;
  try {
    target = await connect(targetPort, targetDb);
    const columns = '(id INT PRIMARY KEY, label VARCHAR(32)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin';
    await source.query('CREATE TABLE live_inventory ' + columns);
    await source.query("INSERT INTO live_inventory VALUES (1,'来源记录')");
    await source.query('CREATE VIEW live_summary AS SELECT ??.live_inventory.id, live_inventory.label FROM live_inventory WHERE live_inventory.id > 0', [sourceDb]);
    await source.query('CREATE VIEW live_report AS SELECT id,label FROM live_summary WHERE id=1');
    await source.query('CREATE VIEW live_snapshot AS SELECT id,label FROM live_inventory WHERE id=1');
    await source.query('CREATE TABLE unused_source (source_only INT PRIMARY KEY) ENGINE=InnoDB');
    await target.query('CREATE TABLE unused_target (target_only INT PRIMARY KEY) ENGINE=InnoDB');
    await target.query('CREATE TABLE live_inventory ' + columns);
    await target.query('CREATE TABLE inventory_archive ' + columns);
    await target.query("INSERT INTO live_inventory VALUES (1,'同名表记录')");
    await target.query("INSERT INTO inventory_archive VALUES (1,'归档记录')");
    await target.query('CREATE VIEW archive_summary AS SELECT id,label FROM live_inventory WHERE id > 0');
    await target.query('CREATE VIEW archive_report AS SELECT id,label FROM archive_summary WHERE id=99');
    const [sourceView] = await source.query('SHOW CREATE VIEW live_summary');
    const viewDefinitions = async () => (await target!.query<RowDataPacket[]>(
      "SELECT TABLE_NAME AS name, VIEW_DEFINITION AS definition, DEFINER AS owner FROM information_schema.VIEWS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN ('archive_summary','archive_report') ORDER BY TABLE_NAME"))[0];
    const original = await viewDefinitions();

    const profile = (port: number, database: string, dialect: 'mysql' | 'mariadb', name: string): NetworkConnectionProfile => ({
      id: '', dialect, name, group: '', color: '#123456', host: '127.0.0.1', port, database, user: sourceDb, password, rememberPassword: false,
    });
    const ids = await page.evaluate(async profiles => {
      const saved: string[] = [];
      for (const item of profiles) saved.push((await window.dbark.invoke('connections.save', item)).id);
      return saved;
    }, [profile(sourcePort, sourceDb, sourceDialect, '视图配对来源'), profile(targetPort, targetDb, targetDialect, '视图配对目标')]);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: uiCommandLabels['schema-compare'], exact: true })).click();
    await page.getByRole('dialog', { name: compare.title, exact: true }).getByRole('button', { name: batchText.open, exact: true }).click();
    const batch = page.getByRole('dialog', { name: batchText.title, exact: true });
    await batch.getByLabel(batchText.source + ' ' + compare.connection, { exact: true }).selectOption(ids[0]);
    await batch.getByLabel(batchText.target + ' ' + compare.connection, { exact: true }).selectOption(ids[1]);
    const load = () => batch.getByRole('button', { name: batchText.load, exact: true }).click();
    await load();
    for (const [left, right] of [['live_inventory', 'inventory_archive'], ['unused_source', 'unused_target']]) {
      await batch.getByLabel(batchText.sourceTable, { exact: true }).selectOption(left);
      await batch.getByLabel(batchText.targetTable, { exact: true }).selectOption(right);
      await batch.getByRole('button', { name: batchText.add, exact: true }).click();
    }
    const catalogue = batch.locator('.schema-compare-catalogue-differences');
    const category = catalogue.getByLabel(batchText.catalogueCategory);
    const openCatalogue = async () => { if (!await category.isVisible()) await catalogue.locator('summary').click(); };
    await openCatalogue();
    await category.selectOption('viewPairs');
    for (const [left, right] of [['live_report', 'archive_report'], ['live_summary', 'archive_summary']]) {
      await catalogue.getByRole('checkbox', { name: left + ' · 视图', exact: true }).check();
      await catalogue.getByRole('button', { name: batchText.pairView(left), exact: true }).click();
      await catalogue.getByLabel(batchText.viewTarget(left), { exact: true }).selectOption(right);
    }
    const profiles = batch.locator('details').filter({ has: page.getByText(profileText.title, { exact: true }) });
    await profiles.locator('summary').click();
    await profiles.getByLabel(profileText.name, { exact: true }).fill('库存报表归档');
    await profiles.getByRole('button', { name: profileText.add, exact: true }).click();
    await expect(profiles.getByText(profileText.saved, { exact: true })).toBeVisible();
    await profiles.getByLabel(profileText.select, { exact: true }).selectOption('库存报表归档');
    await profiles.getByRole('button', { name: profileText.apply, exact: true }).click();
    await expect(profiles.getByText(profileText.applied, { exact: true })).toBeVisible();
    await openCatalogue();
    await catalogue.getByRole('button', { name: batchText.compareViews, exact: true }).click();
    const sync = page.getByRole('dialog', { name: batchText.viewComparisonTitle, exact: true });
    const review = sync.getByRole('button', { name: transfer.compareViews, exact: true });
    const apply = sync.getByRole('button', { name: transfer.applyViews, exact: true });
    const confirmSync = async () => {
      await review.click();
      await expect(sync.getByRole('region', { name: transfer.pairedViewTables }).getByRole('listitem')).toHaveText(['live_inventory → inventory_archive']);
      await sync.getByLabel(transfer.targetHint, { exact: true }).fill(targetDb);
      await sync.getByRole('checkbox', { name: transfer.viewSyncAcknowledge, exact: true }).check();
    };
    await confirmSync();
    const prepared = sync.getByRole('region', { name: transfer.comparedViews, exact: true });
    await expect(prepared.locator('summary')).toHaveText(['live_summary → archive_summary · ' + transfer.changedView, 'live_report → archive_report · ' + transfer.changedView]);
    await prepared.locator('summary').first().click();
    await expect(prepared.locator('pre:visible').last()).toContainText(new RegExp('from `' + targetDb + '`.`inventory_archive`', 'i'));
    await target.query('RENAME TABLE inventory_archive TO inventory_held');
    await target.query('CREATE VIEW inventory_archive AS SELECT id,label FROM inventory_held');
    await apply.click();
    await expect(sync.getByRole('alert')).toContainText('目标视图依赖「inventory_archive」的类型或字段与来源不一致');
    expect(await viewDefinitions()).toEqual(original);
    await target.query('DROP VIEW inventory_archive');
    await target.query('RENAME TABLE inventory_held TO inventory_archive');
    await confirmSync();
    await apply.click();
    await expect(sync.getByRole('status')).toContainText(transfer.viewsUpdated);
    const [expected] = await target.query('SELECT id,label FROM archive_report');
    expect(expected).toEqual([{ id: 1, label: '归档记录' }]);
    expect((await viewDefinitions()).map(({ name, owner }) => ({ name, owner }))).toEqual(original.map(({ name, owner }) => ({ name, owner })));
    await review.click();
    await expect(prepared.locator('summary')).toHaveText(['live_summary → archive_summary · ' + transfer.sameView, 'live_report → archive_report · ' + transfer.sameView]);
    await expect(apply).toBeDisabled();
    await sync.getByRole('button', { name: batchText.back, exact: true }).click();

    await load();
    await openCatalogue();
    await category.selectOption('sourceOnly');
    await catalogue.getByRole('checkbox', { name: 'live_snapshot · 视图', exact: true }).check();
    await catalogue.getByRole('button', { name: batchText.createObjects, exact: true }).click();
    const create = page.getByRole('dialog', { name: batchText.createObjectsTitle, exact: true });
    await create.getByRole('button', { name: transfer.preview, exact: true }).click();
    await expect(create.getByRole('region', { name: transfer.pairedViewTables }).getByRole('listitem')).toHaveText(['live_inventory → inventory_archive']);
    await create.getByLabel(transfer.targetHint, { exact: true }).fill(targetDb);
    await create.getByRole('checkbox', { name: transfer.viewAcknowledge, exact: true }).check();
    await create.getByRole('button', { name: transfer.apply, exact: true }).click();
    await expect(create.getByRole('status')).toContainText(transfer.completed);
    expect((await target.query('SELECT * FROM live_snapshot'))[0]).toEqual(expected);
    expect((await target.query('SELECT * FROM live_inventory'))[0]).toEqual([{ id: 1, label: '同名表记录' }]);
    expect((await source.query('SHOW CREATE VIEW live_summary'))[0]).toEqual(sourceView);
    expect((await source.query('SELECT * FROM live_snapshot'))[0]).toEqual([{ id: 1, label: '来源记录' }]);
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) { retainOwnedDesktopResources(info); throw error; }
  finally { await target?.end(); await source.end(); }
});
