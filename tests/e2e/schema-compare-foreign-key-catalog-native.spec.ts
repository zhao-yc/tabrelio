import mysql, { type RowDataPacket } from 'mysql2/promise';
import type { NetworkConnectionProfile } from '../../src/shared/contracts';
import { uiCommandLabels } from '../../src/shared/uiCommands.zh-CN';
import { schemaCompareZh as text } from '../../src/renderer/locales/schemaCompare.zh-CN';
import { confirmOwnedDesktopExit, expect, page, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';

test.use({ trace: 'off', screenshot: 'off', video: 'off', preserveOnUnconfirmedExit: true });
test.skip(process.env.DBARK_TRANSFER_CROSS_FAMILY !== '1', '需要两套独占回环实例');

test('比较并移除目标独有外键，保留使用缺省动作的复合外键及存量记录', async ({}, info) => {
  const user = process.env.DBARK_TRANSFER_DATABASE ?? '', dest = process.env.DBARK_TRANSFER_FK_TARGET_DATABASE ?? '';
  const password = process.env.DBARK_TRANSFER_PASSWORD ?? '', dialect = process.env.DBARK_TRANSFER_SOURCE_DIALECT;
  const ports = [process.env.DBARK_TRANSFER_SOURCE_PORT, process.env.DBARK_TRANSFER_TARGET_PORT].map(Number);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL ||
      dialect !== 'mysql' && dialect !== 'mariadb' || !/^tabrelio_js_[a-f0-9]{12}$/.test(user) || dest !== user + '_copy' ||
      !/^[a-f0-9]{64}$/.test(password) || ports[0] === ports[1] || ports.some(port => !Number.isInteger(port) || port <= 1024 || port > 65535))
    throw Error('本例只允许两套独占回环数据库');
  const databases = [user, dest], dialects = [dialect, dialect === 'mysql' ? 'mariadb' : 'mysql'] as const;
  const profile = (index: number): NetworkConnectionProfile => ({
    id: '', dialect: dialects[index], name: '外键目录 ' + dialects[index], group: '', color: '#123456',
    host: '127.0.0.1', port: ports[index], database: databases[index], user, password, rememberPassword: false,
  });
  const connect = (index: number) => mysql.createConnection({ host: '127.0.0.1', port: ports[index], database: databases[index],
    user, password, charset: 'utf8mb4_bin' });
  const source = await connect(0);
  let target: Awaited<ReturnType<typeof connect>> | undefined;
  try {
    const observer = target = await connect(1);
    const create = 'CREATE TABLE fk_catalog_child (id INT PRIMARY KEY, region INT, item INT, obsolete INT, ' +
      'KEY ix_catalog_pair(region,item), KEY ix_catalog_obsolete(obsolete), ' +
      'CONSTRAINT fk_catalog_keep FOREIGN KEY(region,item) REFERENCES fk_catalog_parent(region,item) ON UPDATE CASCADE';
    for (const [index, connection] of [source, observer].entries()) {
      await connection.query('CREATE TABLE fk_catalog_parent (region INT NOT NULL, item INT NOT NULL, PRIMARY KEY(region,item)) ENGINE=InnoDB');
      await connection.query('CREATE TABLE fk_catalog_obsolete (id INT PRIMARY KEY) ENGINE=InnoDB');
      await connection.query('INSERT INTO fk_catalog_parent VALUES (7,10)');
      await connection.query('INSERT INTO fk_catalog_obsolete VALUES (9)');
      await connection.query(create + (index ? ', CONSTRAINT fk_catalog_drop FOREIGN KEY(obsolete) REFERENCES fk_catalog_obsolete(id)' : '') + ') ENGINE=InnoDB');
      await connection.query('INSERT INTO fk_catalog_child VALUES (1,7,10,9)');
    }
    const ids = await page.evaluate(async entries => {
      const saved: string[] = [];
      for (const item of entries) saved.push((await window.dbark.invoke('connections.save', item)).id);
      return saved;
    }, [profile(0), profile(1)]);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: uiCommandLabels['schema-compare'], exact: true })).click();
    const dialog = page.getByRole('dialog', { name: text.title, exact: true });
    for (const [index, side] of [text.source, text.target].entries()) {
      await dialog.getByLabel(side + ' ' + text.connection, { exact: true }).selectOption(ids[index]);
      await dialog.getByRole('button', { name: side + ' ' + text.readDatabases, exact: true }).click();
      await dialog.getByLabel(side + ' ' + text.chooseDatabase, { exact: true }).selectOption(databases[index]);
      await dialog.getByRole('button', { name: side + ' ' + text.readTables, exact: true }).click();
      await dialog.getByLabel(side + ' ' + text.chooseTable, { exact: true }).selectOption('fk_catalog_child');
    }
    await dialog.getByRole('button', { name: text.start, exact: true }).click();
    await dialog.getByRole('checkbox', { name: '选择 外键 fk_catalog_drop', exact: true }).check();
    await dialog.getByRole('button', { name: text.preview, exact: true }).click();
    await expect(dialog.getByRole('textbox', { name: text.syncSql, exact: true })).toHaveValue(/DROP FOREIGN KEY `fk_catalog_drop`/);
    await dialog.getByLabel(text.syncTarget, { exact: true }).fill(dest + '.fk_catalog_child');
    await dialog.getByRole('checkbox', { name: text.syncRisk, exact: true }).check();
    await dialog.getByRole('button', { name: text.sync, exact: true }).click();
    await expect(dialog.getByText(text.syncSuccess(1), { exact: true })).toBeVisible();

    const [rules] = await observer.query<RowDataPacket[]>('SELECT CONSTRAINT_NAME AS name, UPDATE_RULE AS updateRule, DELETE_RULE AS deleteRule ' +
      "FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA=DATABASE() AND TABLE_NAME='fk_catalog_child'");
    expect(rules).toEqual([{ name: 'fk_catalog_keep', updateRule: 'CASCADE', deleteRule: dialects[1] === 'mysql' ? 'NO ACTION' : 'RESTRICT' }]);
    await observer.query('UPDATE fk_catalog_parent SET item=11 WHERE region=7 AND item=10');
    await observer.query('DELETE FROM fk_catalog_obsolete WHERE id=9');
    expect((await observer.query('SELECT * FROM fk_catalog_child'))[0]).toEqual([{ id: 1, region: 7, item: 11, obsolete: 9 }]);
    await expect(observer.query('UPDATE fk_catalog_child SET item=999 WHERE id=1')).rejects.toMatchObject({ errno: 1452 });
    await expect.poll(async () => (await page.evaluate(() => window.dbark.invoke('tasks.list', {})))
      .find(task => task.kind === 'schema.compareApply')?.structureSyncReceipt?.outcome).toBe('verified');
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) { retainOwnedDesktopResources(info); throw error; }
  finally { await target?.end(); await source.end(); }
});
