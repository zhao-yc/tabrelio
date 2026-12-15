import mysql, { type RowDataPacket } from 'mysql2/promise';
import type { Locator } from '@playwright/test';
import type { NetworkConnectionProfile } from '../../src/shared/contracts';
import { uiCommandLabels } from '../../src/shared/uiCommands.zh-CN';
import { schemaCompareZh as text } from '../../src/renderer/locales/schemaCompare.zh-CN';
import { mysqlSchemaCompareBatchProfilesZh as profileText, schemaCompareBatchZh as batchText } from '../../src/renderer/locales/schemaCompareBatch.zh-CN';
import { confirmOwnedDesktopExit, expect, ownedDesktopResources, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';

test.use({ trace: 'off', screenshot: 'off', video: 'off', preserveOnUnconfirmedExit: true });
test.skip(process.env.DBARK_MYSQL_SCHEMA_RENAME_NATIVE !== '1', '仅使用本轮跨引擎独占实例');

test('MySQL 与 MariaDB 原位同步异名字段，保留记录和索引', async ({}, info) => {
  test.setTimeout(120000);
  const e = process.env;
  const user = e.DBARK_TRANSFER_DATABASE ?? '', destination = e.DBARK_TRANSFER_FK_TARGET_DATABASE ?? '';
  const password = e.DBARK_TRANSFER_PASSWORD ?? '';
  const ports = [e.DBARK_TRANSFER_SOURCE_PORT, e.DBARK_TRANSFER_TARGET_PORT].map(Number);
  const dialect = e.DBARK_TRANSFER_SOURCE_DIALECT;
  if (e.DBARK_INTEGRATION_ENABLED !== '1' || e.DBARK_EXECUTABLE_PATH || e.DBARK_DEV_URL || e.DBARK_USER_DATA ||
      info.retry || info.config.workers !== 1 || dialect !== 'mysql' && dialect !== 'mariadb' || !/^tabrelio_js_[a-f0-9]{12}$/.test(user) ||
      destination !== user + '_copy' || !/^[a-f0-9]{64}$/.test(password) || ports[0] === ports[1] ||
      ports.some(port => !Number.isInteger(port) || port <= 1024 || port > 65535)) throw Error('需要本轮隔离回环实例');
  const dialects = [dialect, dialect === 'mysql' ? 'mariadb' : 'mysql'] as const;
  const { page } = ownedDesktopResources(info);
  const connect = (port: number, database: string) => mysql.createConnection({ host: '127.0.0.1', port, database, user, password });
  const source = await connect(ports[0], user);
  let target: Awaited<ReturnType<typeof connect>> | undefined;
  try {
    const right = target = await connect(ports[1], destination);
    const versions = await Promise.all([source, right].map(async connection => (await connection.query<RowDataPacket[]>('SELECT VERSION() AS version'))[0][0].version));
    for (const [index, version] of versions.entries()) expect(version).toMatch(dialects[index] === 'mysql' ? /^8\.4\./ : /^11\.4\..*MariaDB/);
    console.log(versions.join(' → '));
    const tables = ['rename_single', 'rename_bulk_a', 'rename_bulk_b'];
    for (const table of tables) {
      await source.query('CREATE TABLE ?? (id INT PRIMARY KEY, new_code INT, UNIQUE KEY uq_code (new_code)) ENGINE=InnoDB', [table]);
      await right.query('CREATE TABLE ?? (id INT PRIMARY KEY, old_code INT NOT NULL DEFAULT 17 COMMENT ?, UNIQUE KEY uq_code (old_code)) ENGINE=InnoDB', [table, '保留原属性']);
      await right.query('INSERT INTO ?? VALUES (1, 23)', [table]);
    }
    await source.query('ALTER TABLE rename_bulk_a ADD CONSTRAINT fk_bulk_keep FOREIGN KEY (new_code) REFERENCES rename_bulk_b (new_code)');
    await right.query('ALTER TABLE rename_bulk_a ADD CONSTRAINT fk_bulk_keep FOREIGN KEY (old_code) REFERENCES rename_bulk_b (old_code)');
    for (const connection of [source, right]) await connection.query(
      'CREATE TABLE rename_bulk_link (id INT PRIMARY KEY, parent_code INT, KEY ix_parent (parent_code)) ENGINE=InnoDB');
    await source.query('ALTER TABLE rename_bulk_link ADD CONSTRAINT fk_bulk_add FOREIGN KEY (parent_code) REFERENCES rename_bulk_b (new_code)');
    await right.query('INSERT INTO rename_bulk_link VALUES (1,23)');
    await right.query('CREATE TABLE rename_child (id INT PRIMARY KEY, parent_code INT, CONSTRAINT fk_original FOREIGN KEY (parent_code) REFERENCES rename_single (old_code)) ENGINE=InnoDB');
    await right.query('INSERT INTO rename_child VALUES (1, 23)');
    const profile = (index: number, database: string): NetworkConnectionProfile => ({
      id: '', dialect: dialects[index], name: '改名 ' + dialects[index], group: '', color: '#123456', host: '127.0.0.1',
      port: ports[index], database, user, password, rememberPassword: false,
    });
    const ids = await page.evaluate(async profiles => {
      const ids: string[] = [];
      for (const entry of profiles) ids.push((await window.dbark.invoke('connections.save', entry)).id);
      return ids;
    }, [profile(0, user), profile(1, destination)]);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: uiCommandLabels['schema-compare'], exact: true })).click();
    const dialog = page.getByRole('dialog', { name: text.title, exact: true });
    const button = (scope: Locator, name: string) => scope.getByRole('button', { name, exact: true });
    for (const [side, index] of [[text.source, 0], [text.target, 1]] as const) {
      await dialog.getByLabel(side + ' ' + text.connection, { exact: true }).selectOption(ids[index]);
      await button(dialog, side + ' ' + text.readDatabases).click();
      await dialog.getByLabel(side + ' ' + text.chooseDatabase, { exact: true }).selectOption(index ? destination : user);
      await button(dialog, side + ' ' + text.readTables).click();
      await dialog.getByLabel(side + ' ' + text.chooseTable, { exact: true }).selectOption(tables[0]);
    }
    const pair = async (scope: Locator) => {
      await expect(scope.getByRole('group', { name: text.renameColumns, exact: true })).toBeVisible();
      await scope.getByLabel(text.renameSourceColumn, { exact: true }).selectOption('new_code');
      await scope.getByLabel(text.renameTargetColumn, { exact: true }).selectOption('old_code');
      await button(scope, text.addColumnPair).click();
    };
    const plan = async () => {
      await button(dialog, text.start).click();
      await pair(dialog);
      await button(dialog, text.preview).click();
      await expect(dialog.getByRole('textbox', { name: text.syncSql, exact: true })).toHaveValue(/RENAME COLUMN `old_code` TO `new_code`/);
      await dialog.getByLabel(text.syncTarget, { exact: true }).fill(destination + '.' + tables[0]);
      await dialog.getByRole('checkbox', { name: text.syncRisk, exact: true }).check();
    };
    await plan();
    await right.query("ALTER TABLE rename_single COMMENT='预览后变化'");
    await button(dialog, text.sync).click();
    await expect(dialog.getByRole('alert')).toContainText(/变化|重新比较/);
    expect((await right.query('SELECT old_code FROM rename_single'))[0]).toEqual([{ old_code: 23 }]);
    await plan();
    await button(dialog, text.sync).click();
    await expect(dialog.getByText(text.syncSuccess(1), { exact: true })).toBeVisible();
    expect((await right.query("SELECT REFERENCED_COLUMN_NAME AS parent FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA=DATABASE() AND CONSTRAINT_NAME='fk_original'"))[0])
      .toEqual([{ parent: 'new_code' }]);
    await expect(right.query('INSERT INTO rename_child VALUES (2,99)')).rejects.toMatchObject({ errno: 1452 });

    await button(dialog, batchText.open).click();
    const batch = page.getByRole('dialog', { name: batchText.title, exact: true });
    await button(batch, batchText.load).click();
    await batch.getByLabel(batchText.filter, { exact: true }).fill('rename_bulk_');
    await button(batch, batchText.pairSame).click();
    await button(batch, batchText.run).click();
    const label = batchText.reviewLabel(tables[1], tables[1]);
    const review = batch.getByRole('region', { name: label, exact: true });
    await review.getByRole('button', { name: new RegExp('^' + label) }).click();
    await pair(review);
    const row = (table: string) => batch.getByRole('row').filter({ has: page.getByRole('cell', { name: table, exact: true }) });
    await button(row(tables[2]), batchText.inspect).click();
    await button(dialog, text.start).click();
    await pair(dialog);
    await button(dialog, batchText.back).click();
    const profiles = batch.locator('details').filter({ has: page.getByText(profileText.title, { exact: true }) });
    await profiles.locator('summary').click();
    await profiles.getByLabel(profileText.name, { exact: true }).fill('月度重复改名');
    await button(profiles, profileText.add).click();
    await expect(profiles.getByLabel(profileText.select, { exact: true })).toHaveValue('月度重复改名');
    await button(batch, batchText.useSavedColumnPairs).click();
    await button(batch, batchText.batchPlan).click();
    const confirm = batch.getByLabel(batchText.batchConfirm, { exact: true });
    await confirm.fill(destination);
    await right.query('ALTER TABLE rename_bulk_b RENAME COLUMN old_code TO drifted_code');
    await button(profiles, profileText.apply).click();
    await expect(profiles.getByRole('alert')).toContainText(batchText.unavailableColumnPair(tables[2], 'new_code', 'old_code'));
    await expect(confirm).toHaveValue(destination);
    await right.query('ALTER TABLE rename_bulk_b RENAME COLUMN drifted_code TO old_code');
    await button(profiles, profileText.apply).click();
    await expect(profiles).toContainText(profileText.applied);
    await expect(confirm).toHaveCount(0);
    const sourceConnection = batch.getByLabel(batchText.source + ' ' + text.connection, { exact: true });
    await button(batch, batchText.swap).click();
    await expect(sourceConnection).toHaveValue(ids[1]);
    await button(batch, batchText.swap).click();
    await expect(sourceConnection).toHaveValue(ids[0]);
    await button(batch, batchText.run).click();
    const search = batch.getByLabel(batchText.reviewSearch, { exact: true });
    await search.fill(tables[1]);
    await button(batch, batchText.useSavedColumnPairs).click();
    await expect(button(batch, batchText.batchPlan)).toBeDisabled();
    await search.fill(tables[2]);
    await button(batch, batchText.useSavedColumnPairs).click();
    await search.fill('rename_bulk_link');
    const linkLabel = batchText.reviewLabel('rename_bulk_link', 'rename_bulk_link');
    const linkReview = batch.getByRole('region', { name: linkLabel, exact: true });
    await button(linkReview, linkLabel + ' · ' + batchText.reviewSelected(0)).click();
    await linkReview.getByRole('checkbox', { name: '选择 外键 fk_bulk_add', exact: true }).check();
    await button(batch, batchText.batchPlan).click();
    await expect(batch.getByText(batchText.renameDependency(tables[2], tables[1], 'fk_bulk_keep'), { exact: true })).toBeVisible();
    await expect(batch.getByText(batchText.renameDependency(tables[2], 'rename_bulk_link', 'fk_bulk_add'), { exact: true })).toBeVisible();
    await confirm.fill(destination);
    await batch.getByRole('checkbox', { name: batchText.batchRisk, exact: true }).check();
    await button(batch, batchText.batchApply).click();
    await expect(batch.getByText(batchText.batchDone, { exact: true })).toBeVisible();
    await expect(batch.getByText(batchText.savedColumnPairs(1), { exact: false })).toHaveCount(0);
    expect((await right.query("SELECT CONSTRAINT_NAME AS name,COLUMN_NAME AS localColumn,REFERENCED_COLUMN_NAME AS parentColumn FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA=DATABASE() AND CONSTRAINT_NAME IN ('fk_bulk_keep','fk_bulk_add') ORDER BY CONSTRAINT_NAME"))[0])
      .toEqual([{ name: 'fk_bulk_add', localColumn: 'parent_code', parentColumn: 'new_code' }, { name: 'fk_bulk_keep', localColumn: 'new_code', parentColumn: 'new_code' }]);
    await expect(right.query('INSERT INTO rename_bulk_link VALUES (2,99)')).rejects.toMatchObject({ errno: 1452 });
    await expect(right.query('INSERT INTO rename_bulk_a VALUES (3,99)')).rejects.toMatchObject({ errno: 1452 });
    for (const table of [tables[0], tables[2], tables[1]]) {
      expect((await right.query('SELECT id,new_code FROM ??', [table]))[0]).toEqual([{ id: 1, new_code: 23 }]);
      const [indexes] = await right.query<RowDataPacket[]>("SHOW INDEX FROM ?? WHERE Key_name='uq_code'", [table]);
      expect(indexes).toEqual([expect.objectContaining({ Column_name: 'new_code', Non_unique: 0 })]);
      await right.query('INSERT INTO ?? (id) VALUES (2)', [table]);
      expect((await right.query('SELECT new_code FROM ?? WHERE id=2', [table]))[0]).toEqual([{ new_code: 17 }]);
    }
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    const visible = await page.getByRole('dialog').first().ariaSnapshot({ timeout: 2000 }).catch(() => '窗口已关闭');
    await info.attach('结构同步窗口', { body: visible.replaceAll(password, '已省略'), contentType: 'text/plain' });
    throw reason;
  }
  finally { await Promise.allSettled([source.end(), target?.end()]); }
});
