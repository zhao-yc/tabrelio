import { readFile } from 'node:fs/promises';
import mysql, { type RowDataPacket } from 'mysql2/promise';
import type { NetworkConnectionProfile } from '../../src/shared/contracts';
import { uiCommandLabels } from '../../src/shared/uiCommands.zh-CN';
import { schemaCompareZh as text } from '../../src/renderer/locales/schemaCompare.zh-CN';
import { confirmOwnedDesktopExit, expect, page, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';
import { selectScriptPath } from './structure-script-fixture';
import { structureScriptExportZh as scriptText } from '../../src/shared/structureScriptExport';

test.use({ trace: 'off', screenshot: 'off', video: 'off', preserveOnUnconfirmedExit: true });
test.skip(process.env.DBARK_TRANSFER_CROSS_FAMILY !== '1', '需要 MySQL 和 MariaDB 的独占回环实例');

test('跨系列外键增删、同名替换和自引用配对，保留失败前的约束与记录', async ({}, info) => {
  test.setTimeout(90000);
  const user = process.env.DBARK_TRANSFER_DATABASE ?? '', dest = process.env.DBARK_TRANSFER_FK_TARGET_DATABASE ?? '';
  const password = process.env.DBARK_TRANSFER_PASSWORD ?? '', dialect = process.env.DBARK_TRANSFER_SOURCE_DIALECT;
  const ports = [process.env.DBARK_TRANSFER_SOURCE_PORT, process.env.DBARK_TRANSFER_TARGET_PORT].map(Number);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL ||
      dialect !== 'mysql' && dialect !== 'mariadb' || !/^tabrelio_js_[a-f0-9]{12}$/.test(user) || dest !== user + '_copy' ||
      !/^[a-f0-9]{64}$/.test(password) || ports[0] === ports[1] || ports.some(port => !Number.isInteger(port) || port <= 1024 || port > 65535))
    throw Error('本例只允许两套独占回环数据库');
  const databases = [user, dest], dialects = [dialect, dialect === 'mysql' ? 'mariadb' : 'mysql'] as const;
  const connect = (index: number, multipleStatements = false) => mysql.createConnection({ host: '127.0.0.1', port: ports[index], user,
    database: databases[index], password, charset: 'utf8mb4_bin', multipleStatements });
  const source = await connect(0);
  let target: Awaited<ReturnType<typeof connect>> | undefined;
  try {
    target = await connect(1);
    const versions = await Promise.all([source, target].map(async connection =>
      (await connection.query<(RowDataPacket & { version: string })[]>('SELECT VERSION() AS version'))[0][0].version));
    for (const [index, version] of versions.entries())
      expect(version).toMatch(dialects[index] === 'mysql' ? /^8\.(?:0|4)\./ : /^(?:5\.5\.5-)?(?:10\.11|11\.4)\..*MariaDB/);
    console.log('实库版本', versions.join(' → '));

    const link = 'CREATE TABLE fk_link_child (id INT PRIMARY KEY, legacy INT, linked INT, KEY ix_legacy (legacy), KEY ix_linked (linked), ';
    const swap = 'CREATE TABLE fk_swap_child (id INT PRIMARY KEY, legacy INT, region INT, sku INT, KEY ix_legacy (legacy), KEY ix_pair (region,sku), ';
    for (const connection of [source, target]) {
      await connection.query('CREATE TABLE legacy_parent (id INT PRIMARY KEY) ENGINE=InnoDB');
      await connection.query('CREATE TABLE modern_parent (region INT NOT NULL, sku INT NOT NULL, PRIMARY KEY (region,sku)) ENGINE=InnoDB');
      await connection.query('INSERT INTO legacy_parent VALUES (2),(3)');
      await connection.query('INSERT INTO modern_parent VALUES (7,1)');
    }
    await source.query(link + 'CONSTRAINT fk_link_new FOREIGN KEY (linked) REFERENCES legacy_parent (id) ON DELETE SET NULL) ENGINE=InnoDB');
    await target.query(link + 'CONSTRAINT fk_link_old FOREIGN KEY (legacy) REFERENCES legacy_parent (id)) ENGINE=InnoDB');
    await target.query('INSERT INTO fk_link_child VALUES (1,2,77)');
    await target.query('CREATE TABLE Name_Holder (id INT PRIMARY KEY, linked INT, CONSTRAINT FK_Link_New ' +
      'FOREIGN KEY (linked) REFERENCES legacy_parent(id)) ENGINE=InnoDB');
    await source.query(swap + 'stage_flag INT NOT NULL DEFAULT 7, CONSTRAINT fk_swap_ref FOREIGN KEY (region,sku) ' +
      'REFERENCES modern_parent (region,sku) ON UPDATE CASCADE ON DELETE SET NULL) ENGINE=InnoDB');
    await target.query(swap + 'CONSTRAINT fk_swap_ref FOREIGN KEY (legacy) REFERENCES legacy_parent(id)) ENGINE=InnoDB');
    await target.query('INSERT INTO fk_swap_child VALUES (1,2,7,1),(2,3,7,2)');
    await source.query('CREATE TABLE category (id INT PRIMARY KEY, parent_id INT, KEY ix_parent (parent_id), CONSTRAINT fk_category_parent ' +
      'FOREIGN KEY (parent_id) REFERENCES category(id) ON DELETE SET NULL) ENGINE=InnoDB');
    await target.query('CREATE TABLE category_copy (id INT PRIMARY KEY, parent_id INT, KEY ix_parent (parent_id)) ENGINE=InnoDB');
    await target.query('INSERT INTO category_copy VALUES (1,NULL),(2,1)');

    const profile = (index: number): NetworkConnectionProfile => ({
      id: '', dialect: dialects[index], name: '外键同步 ' + dialects[index], group: '', color: '#123456',
      host: '127.0.0.1', port: ports[index], database: databases[index], user, password, rememberPassword: false,
    });
    const ids = await page.evaluate(async profiles => {
      const saved: string[] = [];
      for (const item of profiles) saved.push((await window.dbark.invoke('connections.save', item)).id);
      return saved;
    }, [profile(0), profile(1)]);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: uiCommandLabels['schema-compare'], exact: true })).click();
    const comparison = page.getByRole('dialog', { name: text.title, exact: true });
    const sides = [text.source, text.target];
    for (const [index, side] of sides.entries()) {
      await comparison.getByLabel(side + ' ' + text.connection, { exact: true }).selectOption(ids[index]);
      await comparison.getByRole('button', { name: side + ' ' + text.readDatabases, exact: true }).click();
      await comparison.getByLabel(side + ' ' + text.chooseDatabase, { exact: true }).selectOption(databases[index]);
      await comparison.getByRole('button', { name: side + ' ' + text.readTables, exact: true }).click();
    }
    const compare = comparison.getByRole('button', { name: text.start, exact: true });
    const select = async (from: string, to = from) => {
      for (const [index, side] of sides.entries()) await comparison.getByLabel(side + ' ' + text.chooseTable, { exact: true }).selectOption(index ? to : from);
      await compare.click();
    };
    const choose = (category: keyof typeof text.categories, name: string) =>
      comparison.getByRole('checkbox', { name: '选择 ' + text.categories[category] + ' ' + name, exact: true }).check();
    const preview = comparison.getByRole('button', { name: text.preview, exact: true });
    const apply = comparison.getByRole('button', { name: text.sync, exact: true });
    const confirm = async (table: string) => {
      await preview.click();
      await comparison.getByLabel(text.syncTarget, { exact: true }).fill(dest + '.' + table);
      await comparison.getByRole('checkbox', { name: text.syncRisk, exact: true }).check();
      return comparison.getByRole('textbox', { name: text.syncSql, exact: true }).inputValue();
    };
    // MariaDB 在部分大小写模式下对规则目录返回空父表名。字段目录仍记录每列实际引用的库和表。
    const keys = async (table: string) => (await target!.query('SELECT DISTINCT CONSTRAINT_NAME AS name, REFERENCED_TABLE_SCHEMA AS db, ' +
      'REFERENCED_TABLE_NAME AS parent FROM information_schema.KEY_COLUMN_USAGE WHERE CONSTRAINT_SCHEMA=DATABASE() AND TABLE_NAME=? AND REFERENCED_TABLE_NAME IS NOT NULL ORDER BY name', [table]))[0];

    const chooseLink = async () => {
      await select('fk_link_child');
      await choose('foreignKeys', 'fk_link_new');
      await choose('foreignKeys', 'fk_link_old');
    };
    await chooseLink();
    await preview.click();
    await expect(comparison.getByText(/目标库已有外键占用该名称/)).toBeVisible();
    await expect(apply).toHaveCount(0);
    await target.query('ALTER TABLE Name_Holder DROP FOREIGN KEY FK_Link_New');
    await chooseLink();
    const linkSql = await confirm('fk_link_child');
    expect(linkSql).toContain('DROP FOREIGN KEY `fk_link_old`');
    expect(linkSql).toContain('REFERENCES `' + dest + '`.`legacy_parent`');
    const linkBefore = (await target.query('SHOW CREATE TABLE fk_link_child'))[0];
    await apply.click();
    await expect(comparison.getByText('目标数据未通过外键检查，服务器已拒绝整条 ALTER。', { exact: true })).toBeVisible();
    expect((await target.query('SHOW CREATE TABLE fk_link_child'))[0]).toEqual(linkBefore);
    await target.query('INSERT INTO legacy_parent VALUES (77)');
    await chooseLink();
    await confirm('fk_link_child');
    await apply.click();
    await expect(comparison.getByText(text.syncSuccess(2), { exact: true })).toBeVisible();
    expect(await keys('fk_link_child')).toEqual([{ name: 'fk_link_new', db: dest, parent: 'legacy_parent' }]);

    const chooseSwap = async () => {
      await select('fk_swap_child');
      await choose('columns', 'stage_flag');
      await choose('foreignKeys', 'fk_swap_ref');
      return confirm('fk_swap_child');
    };
    const swapSql = await chooseSwap();
    expect(swapSql.match(/^ALTER TABLE /gm)).toHaveLength(2);
    expect(swapSql).toContain('REFERENCES `' + dest + '`.`modern_parent`');
    const swapBefore = (await target.query('SHOW CREATE TABLE fk_swap_child'))[0];
    await apply.click();
    await expect(comparison.getByText('目标数据未通过外键检查，服务器已拒绝第一条 ALTER，原外键定义保留。', { exact: true })).toBeVisible();
    expect((await target.query('SHOW CREATE TABLE fk_swap_child'))[0]).toEqual(swapBefore);
    await target.query('INSERT INTO modern_parent VALUES (7,2)');
    const reviewedSwap = await chooseSwap();
    const group = comparison.getByRole('group', { name: text.sync, exact: true });
    const filename = '同名外键同步.sql', filePath = await selectScriptPath(info, filename);
    await group.getByRole('button', { name: scriptText.exportSql, exact: true }).click();
    await expect(group.getByRole('status')).toHaveText(scriptText.exportedSql(filename));
    const exported = await readFile(filePath, 'utf8');
    expect(exported).toContain(reviewedSwap);
    expect(exported).toContain('tabrelio_require_innodb_strict_mode');
    expect((await target.query('SHOW CREATE TABLE fk_swap_child'))[0]).toEqual(swapBefore);
    const scriptConnection = await connect(1, true);
    try {
      if (dialects[1] === 'mariadb') {
        await scriptConnection.query('SET SESSION innodb_strict_mode = OFF');
        await expect(scriptConnection.query(exported)).rejects.toMatchObject({ errno: 1242 });
        expect((await target.query('SHOW CREATE TABLE fk_swap_child'))[0]).toEqual(swapBefore);
        await scriptConnection.query('SET SESSION innodb_strict_mode = ON');
      }
      await scriptConnection.query(exported);
    } finally { await scriptConnection.end(); }
    expect(await keys('fk_swap_child')).toEqual([{ name: 'fk_swap_ref', db: dest, parent: 'modern_parent' }]);
    await target.query('ALTER TABLE fk_swap_child DROP FOREIGN KEY fk_swap_ref, DROP COLUMN stage_flag');
    await target.query('ALTER TABLE fk_swap_child ADD CONSTRAINT fk_swap_ref FOREIGN KEY (legacy) REFERENCES legacy_parent(id)');
    await chooseSwap();
    await apply.click();
    await expect(comparison.getByText(text.syncSuccess(2), { exact: true })).toBeVisible();
    expect(await keys('fk_swap_child')).toEqual([{ name: 'fk_swap_ref', db: dest, parent: 'modern_parent' }]);
    await target.query('UPDATE modern_parent SET sku=11 WHERE region=7 AND sku=1');
    await target.query('DELETE FROM modern_parent WHERE region=7 AND sku=2');
    expect((await target.query('SELECT id,legacy,region,sku,stage_flag FROM fk_swap_child ORDER BY id'))[0]).toEqual([
      { id: 1, legacy: 2, region: 7, sku: 11, stage_flag: 7 }, { id: 2, legacy: 3, region: null, sku: null, stage_flag: 7 },
    ]);
    await expect(target.query('UPDATE fk_swap_child SET sku=90 WHERE id=1')).rejects.toMatchObject({ errno: 1452 });

    await select('category', 'category_copy');
    await choose('foreignKeys', 'fk_category_parent');
    expect(await confirm('category_copy')).toContain('REFERENCES `' + dest + '`.`category_copy`');
    await apply.click();
    await expect(comparison.getByText(text.syncSuccess(1), { exact: true })).toBeVisible();
    expect(await keys('category_copy')).toEqual([{ name: 'fk_category_parent', db: dest, parent: 'category_copy' }]);
    await target.query('DELETE FROM category_copy WHERE id=1');
    expect((await target.query('SELECT * FROM category_copy'))[0]).toEqual([{ id: 2, parent_id: null }]);
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) { retainOwnedDesktopResources(info); throw error; }
  finally { await target?.end(); await source.end(); }
});
