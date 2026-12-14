import mysql from 'mysql2/promise';
import type { NetworkConnectionProfile } from '../../src/shared/contracts';
import { mysqlDataTransferTitle } from '../../src/shared/mysqlDataTransfer';
import { mysqlDataTransferZh as text } from '../../src/renderer/locales/mysqlDataTransfer.zh-CN';
import { confirmOwnedDesktopExit, expect, page, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';

test.use({ trace: 'off', screenshot: 'off', video: 'off', preserveOnUnconfirmedExit: true });
test.skip(process.env.DBARK_TRANSFER_DEPENDENCIES !== '1', '需要独占 MySQL 与 MariaDB 回环实例');

test('补选多层视图和外键依赖，保留已有父表与失败时的原选择', async ({}, info) => {
  test.setTimeout(90000);
  const sourceDb = process.env.DBARK_TRANSFER_DATABASE ?? '', targetDb = process.env.DBARK_TRANSFER_FK_TARGET_DATABASE ?? '';
  const ports = [process.env.DBARK_TRANSFER_SOURCE_PORT, process.env.DBARK_TRANSFER_TARGET_PORT].map(Number);
  const sourceDialect = process.env.DBARK_TRANSFER_DIALECT, password = process.env.DBARK_TRANSFER_PASSWORD ?? '';
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || process.env.DBARK_DEV_URL || !/^tabrelio_js_[a-f0-9]{12}$/.test(sourceDb) ||
      targetDb !== sourceDb + '_copy' || !/^[a-f0-9]{64}$/.test(password) || ports[0] === ports[1] ||
      ports.some(value => !Number.isInteger(value) || value <= 1024 || value > 65535) || sourceDialect !== 'mysql' && sourceDialect !== 'mariadb')
    throw Error('本例只允许两套独占回环数据库');
  const targetDialect = sourceDialect === 'mysql' ? 'mariadb' : 'mysql';
  const connect = (port: number, database: string) => mysql.createConnection({ host: '127.0.0.1', port, database, user: sourceDb, password, charset: 'utf8mb4_bin' });
  const source = await connect(ports[0], sourceDb);
  let target: Awaited<ReturnType<typeof connect>> | undefined;
  try {
    target = await connect(ports[1], targetDb);
    for (const connection of [source, target]) await connection.query('CREATE TABLE division_dep (id INT PRIMARY KEY) ENGINE=InnoDB');
    await source.query('INSERT INTO division_dep VALUES (7)');
    await target.query('INSERT INTO division_dep VALUES (7),(99)');
    await source.query('CREATE TABLE group_dep (id INT PRIMARY KEY, division_id INT NOT NULL, ' +
      'CONSTRAINT group_fk FOREIGN KEY (division_id) REFERENCES division_dep(id)) ENGINE=InnoDB');
    await source.query('CREATE TABLE item_dep (id INT PRIMARY KEY, group_id INT NOT NULL, ' +
      'CONSTRAINT item_fk FOREIGN KEY (group_id) REFERENCES group_dep(id)) ENGINE=InnoDB');
    await source.query('INSERT INTO group_dep VALUES (42,7)');
    await source.query('INSERT INTO item_dep VALUES (5,42)');
    await source.query('CREATE VIEW detail_dep AS SELECT id, group_id FROM item_dep');
    await source.query('CREATE VIEW report_dep AS SELECT id, group_id FROM detail_dep');
    await target.query('CREATE VIEW group_dep AS SELECT 777 AS id');

    const makeProfile = (port: number, database: string, dialect: 'mysql' | 'mariadb', name: string): NetworkConnectionProfile => ({
      id: '', dialect, name, group: '', color: '#123456', host: '127.0.0.1', port, database, user: sourceDb, password, rememberPassword: false,
    });
    const ids = await page.evaluate(async profiles => {
      const result: string[] = [];
      for (const profile of profiles) result.push((await window.dbark.invoke('connections.save', profile)).id);
      return result;
    }, [makeProfile(ports[0], sourceDb, sourceDialect, '依赖补选来源'), makeProfile(ports[1], targetDb, targetDialect, '依赖补选目标')]);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: mysqlDataTransferTitle, exact: true })).click();
    const dialog = page.getByRole('dialog', { name: mysqlDataTransferTitle, exact: true });
    await dialog.getByLabel(text.source + ' ' + text.connection, { exact: true }).selectOption(ids[0]);
    await dialog.getByLabel(text.target + ' ' + text.connection, { exact: true }).selectOption(ids[1]);
    const button = (name: string) => dialog.getByRole('button', { name, exact: true });
    const check = (name: string) => dialog.getByRole('checkbox', { name, exact: true });
    await button(text.load).click();
    await button(text.loadViews).click();
    await check('视图 report_dep').check();
    await dialog.getByLabel(text.targetTable, { exact: true }).fill('report_archive');
    await button(text.selectDependencies).click();
    await expect(dialog.getByRole('alert')).toContainText(text.dependencyConflict(sourceDb + '.group_dep'));
    await expect(check('视图 report_dep')).toBeChecked();
    for (const name of ['视图 detail_dep', 'group_dep', 'item_dep']) await expect(check(name)).not.toBeChecked();
    expect((await target.query('SELECT id FROM group_dep'))[0]).toEqual([{ id: 777 }]);

    await target.query('DROP VIEW group_dep');
    await button(text.selectDependencies).click();
    const scanned = dialog.getByText(text.dependenciesSelected(2, 1), { exact: true });
    await expect.poll(async () => await scanned.isVisible() ? '已补选' : (await dialog.getByRole('alert').allTextContents()).join('；')).toBe('已补选');
    for (const name of ['视图 detail_dep', '视图 report_dep', 'group_dep', 'item_dep']) await expect(check(name)).toBeChecked();
    await expect(check('division_dep')).not.toBeChecked();
    await button(text.preview).click();
    const confirmation = dialog.getByLabel(text.targetHint, { exact: true });
    await expect.poll(async () => await confirmation.isVisible() ? '预览可确认' : (await dialog.getByRole('alert').allTextContents()).join('；'),
      { timeout: 15000 }).toBe('预览可确认');
    await confirmation.fill(targetDb);
    await check(text.viewAcknowledge).check();
    await button(text.apply).click();
    await expect(dialog.getByRole('status')).toContainText(text.completed, { timeout: 15000 });
    expect((await target.query('SELECT id, group_id FROM report_archive'))[0]).toEqual([{ id: 5, group_id: 42 }]);
    expect((await target.query('SELECT id FROM division_dep ORDER BY id'))[0]).toEqual([{ id: 7 }, { id: 99 }]);
    expect((await target.query("SELECT REFERENCED_TABLE_NAME AS parent FROM information_schema.KEY_COLUMN_USAGE " +
      "WHERE TABLE_SCHEMA = ? AND CONSTRAINT_NAME IN ('group_fk','item_fk') ORDER BY CONSTRAINT_NAME", [targetDb]))[0])
      .toEqual([{ parent: 'division_dep' }, { parent: 'group_dep' }]);
    expect(pageErrors).toEqual([]);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  } finally {
    await target?.end();
    await source.end();
    await confirmOwnedDesktopExit(info);
  }
});
