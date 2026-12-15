import mysql, { type RowDataPacket } from 'mysql2/promise';
import type { NetworkConnectionProfile } from '../../src/shared/contracts';
import { uiCommandLabels } from '../../src/shared/uiCommands.zh-CN';
import { schemaCompareZh as text } from '../../src/renderer/locales/schemaCompare.zh-CN';
import { confirmOwnedDesktopExit, expect, page, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';

test.use({ trace: 'off', screenshot: 'off', video: 'off', preserveOnUnconfirmedExit: true });
const crossFamily = process.env.DBARK_TRANSFER_CROSS_FAMILY === '1';
const dialect = crossFamily ? process.env.DBARK_TRANSFER_SOURCE_DIALECT : process.env.DBARK_TRANSFER_DIALECT;
test.skip(!dialect, '需要两套独占回环数据库');

test('新增、更换和移除主键，保护存量记录及键依赖', async ({}, info) => {
  test.setTimeout(115000);
  const database = process.env.DBARK_TRANSFER_DATABASE ?? '', password = process.env.DBARK_TRANSFER_PASSWORD ?? '';
  const childDatabase = process.env.DBARK_TRANSFER_FK_TARGET_DATABASE;
  const ports = [process.env.DBARK_TRANSFER_SOURCE_PORT, process.env.DBARK_TRANSFER_TARGET_PORT].map(Number);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL ||
      dialect !== 'mysql' && dialect !== 'mariadb' || !/^tabrelio_js_[a-f0-9]{12}$/.test(database) || !/^[a-f0-9]{64}$/.test(password) ||
      childDatabase !== database + '_copy' || ports[0] === ports[1] ||
      ports.some(port => !Number.isInteger(port) || port <= 1024 || port > 65535)) throw Error('本例只允许两套独占回环数据库');
  const connect = (port: number) => mysql.createConnection({ host: '127.0.0.1', port, user: database, database, password, charset: 'utf8mb4_bin' });
  const source = await connect(ports[0]);
  let target: Awaited<ReturnType<typeof connect>> | undefined;
  try {
    target = await connect(ports[1]);
    const dialects = [dialect, crossFamily ? dialect === 'mysql' ? 'mariadb' : 'mysql' : dialect] as const;
    const versions = await Promise.all([source, target].map(async connection =>
      (await connection.query<(RowDataPacket & { version: string })[]>('SELECT VERSION() AS version'))[0][0].version));
    for (const [index, version] of versions.entries())
      expect(version).toMatch(dialects[index] === 'mysql' ? /^8\.(?:0|4)\./ : /^(?:5\.5\.5-)?(?:10\.11|11\.4)\..*MariaDB/);
    console.log('实库版本', versions.join(' → '));
    const shape = 'region INT NOT NULL, code INT NOT NULL, ';
    await source.query('CREATE TABLE pk_switch (legacy INT DEFAULT NULL, ' + shape + 'PRIMARY KEY (region, code)) ENGINE=InnoDB');
    await target.query('CREATE TABLE pk_switch (legacy INT NOT NULL, ' + shape + 'PRIMARY KEY (legacy), KEY ix_code (code)) ENGINE=InnoDB');
    await target.query('INSERT INTO pk_switch VALUES (1,10,22),(2,10,22)');
    await source.query('CREATE TABLE pk_add (id INT NOT NULL, PRIMARY KEY (id)) ENGINE=InnoDB');
    await target.query('CREATE TABLE pk_add (id INT DEFAULT NULL) ENGINE=InnoDB');
    await target.query('INSERT INTO pk_add VALUES (7),(5)');
    await source.query('CREATE TABLE pk_drop (id INT NOT NULL, ref INT) ENGINE=InnoDB');
    await target.query('CREATE TABLE pk_drop_ref (id INT PRIMARY KEY) ENGINE=InnoDB');
    await target.query('CREATE TABLE pk_drop (id INT NOT NULL, ref INT, PRIMARY KEY (id), KEY ix_ref (ref), ' +
      'CONSTRAINT fk_drop_ref FOREIGN KEY (ref) REFERENCES pk_drop_ref (id)) ENGINE=InnoDB');
    await target.query('INSERT INTO pk_drop_ref VALUES (88)');
    await target.query('INSERT INTO pk_drop VALUES (9,88)');
    await source.query('CREATE TABLE pk_parent (id INT NOT NULL, code INT NOT NULL, PRIMARY KEY (code)) ENGINE=InnoDB');
    await target.query('CREATE TABLE pk_parent (id INT NOT NULL, code INT NOT NULL, PRIMARY KEY (id)) ENGINE=InnoDB');
    await source.query('CREATE TABLE pk_auto (id INT NOT NULL, code INT NOT NULL, PRIMARY KEY (code)) ENGINE=InnoDB');
    await target.query('CREATE TABLE pk_auto (id INT NOT NULL AUTO_INCREMENT, code INT NOT NULL, PRIMARY KEY (id)) ENGINE=InnoDB');

    const profile = (index: number, name: string): NetworkConnectionProfile => ({
      id: '', dialect: dialects[index], name, group: '', color: '#123456', host: '127.0.0.1', port: ports[index], database, user: database, password, rememberPassword: false,
    });
    const ids = await page.evaluate(async profiles => {
      const result: string[] = [];
      for (const profile of profiles) result.push((await window.dbark.invoke('connections.save', profile)).id);
      return result;
    }, [profile(0, '主键来源'), profile(1, '主键目标')]);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: uiCommandLabels['schema-compare'], exact: true })).click();
    const comparison = page.getByRole('dialog', { name: text.title, exact: true }), sides = [text.source, text.target];
    for (const [index, side] of sides.entries()) {
      await comparison.getByLabel(side + ' ' + text.connection, { exact: true }).selectOption(ids[index]);
      await comparison.getByRole('button', { name: side + ' ' + text.readDatabases, exact: true }).click();
      await comparison.getByLabel(side + ' ' + text.chooseDatabase, { exact: true }).selectOption(database);
      await comparison.getByRole('button', { name: side + ' ' + text.readTables, exact: true }).click();
    }
    const compare = comparison.getByRole('button', { name: text.start, exact: true });
    const choosePrimary = comparison.getByRole('checkbox', { name: '选择 ' + text.categories.indexes + ' PRIMARY', exact: true });
    const chooseField = (name: string) => comparison.getByRole('checkbox', { name: '选择 ' + text.categories.columns + ' ' + name, exact: true });
    const preview = comparison.getByRole('button', { name: text.preview, exact: true });
    const apply = comparison.getByRole('button', { name: text.sync, exact: true });
    const select = async (table: string) => {
      for (const side of sides) await comparison.getByLabel(side + ' ' + text.chooseTable, { exact: true }).selectOption(table);
      await compare.click();
      await choosePrimary.check();
    };
    const confirm = async (table: string) => {
      await preview.click();
      await comparison.getByLabel(text.syncTarget, { exact: true }).fill(database + '.' + table);
      await comparison.getByRole('checkbox', { name: text.syncRisk, exact: true }).check();
      await expect(comparison.getByText(text.syncPrimaryKeyRisk, { exact: true })).toBeVisible();
      return comparison.getByRole('textbox', { name: text.syncSql, exact: true }).inputValue();
    };
    const indexes = async (table: string, index = 'PRIMARY') => (await target!.query(
      'SELECT COLUMN_NAME AS name FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND INDEX_NAME=? ORDER BY SEQ_IN_INDEX',
      [table, index]))[0];
    const rows = async (sql: string) => (await target!.query(sql))[0];
    const success = (count: number) => expect(comparison.getByText(text.syncSuccess(count), { exact: true })).toBeVisible();

    await select('pk_switch');
    expect(await confirm('pk_switch')).toMatch(/DROP PRIMARY KEY,\n  ADD PRIMARY KEY \(`region`,\s*`code`\)/);
    await apply.click();
    await expect(comparison.getByText('目标数据有重复的键值，服务器已拒绝整条 ALTER。', { exact: true })).toBeVisible();
    expect(await indexes('pk_switch')).toEqual([{ name: 'legacy' }]);
    expect(await rows('SELECT * FROM pk_switch ORDER BY legacy')).toEqual([{ legacy: 1, region: 10, code: 22 }, { legacy: 2, region: 10, code: 22 }]);
    await target.query('UPDATE pk_switch SET code=23 WHERE legacy=2');
    const beforeSwitch = await rows('SELECT * FROM pk_switch ORDER BY legacy');
    await select('pk_switch');
    await chooseField('legacy').check();
    await confirm('pk_switch');
    await apply.click();
    await success(2);
    expect(await indexes('pk_switch')).toEqual([{ name: 'region' }, { name: 'code' }]);
    expect(await indexes('pk_switch', 'ix_code')).toEqual([{ name: 'code' }]);
    expect(await rows('SELECT * FROM pk_switch ORDER BY legacy')).toEqual(beforeSwitch);
    await target.query('UPDATE pk_switch SET legacy=NULL WHERE code=23');
    expect(await rows('SELECT legacy FROM pk_switch WHERE code=23')).toEqual([{ legacy: null }]);

    await select('pk_add');
    await preview.click();
    await expect(comparison.getByText(/须为完整普通 NOT NULL 字段/)).toBeVisible();
    const chooseId = chooseField('id');
    await chooseId.check();
    expect(await confirm('pk_add')).toContain('ADD PRIMARY KEY (`id`)');
    await target.query('UPDATE pk_add SET id=NULL WHERE id=7');
    await apply.click();
    await expect(comparison.getByRole('alert')).toContainText('存在 NULL');
    expect(await indexes('pk_add')).toEqual([]);
    expect(await rows('SELECT id FROM pk_add ORDER BY id')).toEqual([{ id: null }, { id: 5 }]);
    await target.query('UPDATE pk_add SET id=7 WHERE id IS NULL');
    await select('pk_add');
    await chooseId.check();
    await confirm('pk_add');
    await apply.click();
    await success(2);
    expect(await indexes('pk_add')).toEqual([{ name: 'id' }]);
    expect(await rows('SELECT id FROM pk_add ORDER BY id')).toEqual([{ id: 5 }, { id: 7 }]);

    await select('pk_drop');
    expect(await confirm('pk_drop')).toContain('DROP PRIMARY KEY,\n  ALGORITHM=COPY');
    await apply.click();
    await success(1);
    expect(await indexes('pk_drop')).toEqual([]);
    expect(await rows('SELECT id,ref FROM pk_drop')).toEqual([{ id: 9, ref: 88 }]);
    expect(await indexes('pk_drop', 'ix_ref')).toEqual([{ name: 'ref' }]);
    await expect(target.query('UPDATE pk_drop SET ref=99 WHERE id=9')).rejects.toMatchObject({ errno: 1452 });

    await target.query('INSERT INTO pk_parent VALUES (3,40)');
    await target.query('CREATE TABLE ??.pk_child (pid INT NOT NULL) ENGINE=InnoDB', [childDatabase]);
    await target.query('INSERT INTO ??.pk_child VALUES (3)', [childDatabase]);
    await select('pk_parent');
    await confirm('pk_parent');
    const [nameSettings] = await target.query<RowDataPacket[]>('SELECT @@lower_case_table_names AS nameMode');
    const nameMode = Number(nameSettings[0].nameMode), aliases = nameMode === 1 || nameMode === 2;
    const parent = { db: aliases ? database.toUpperCase() : database, table: aliases ? 'PK_PARENT' : 'pk_parent' };
    // 外库子表在预览之后添加约束，目标表本身的 SHOW CREATE 不会显示这条入向引用。
    await target.query('ALTER TABLE ??.pk_child ADD CONSTRAINT fk_pk_parent FOREIGN KEY (pid) REFERENCES ??.?? (id)',
      [childDatabase, parent.db, parent.table]);
    expect((await target.query('SELECT REFERENCED_TABLE_SCHEMA AS db, REFERENCED_TABLE_NAME AS `table` FROM information_schema.KEY_COLUMN_USAGE ' +
      "WHERE TABLE_SCHEMA=? AND TABLE_NAME='pk_child' AND CONSTRAINT_NAME='fk_pk_parent'", [childDatabase]))[0])
      .toEqual([nameMode === 1 ? { db: database, table: 'pk_parent' } : parent]);
    await apply.click();
    await expect(comparison.getByRole('alert')).toContainText('入向外键「fk_pk_parent」将失去完整父键索引');
    expect(await indexes('pk_parent')).toEqual([{ name: 'id' }]);
    expect((await target.query('SELECT pid FROM ??.pk_child', [childDatabase]))[0]).toEqual([{ pid: 3 }]);
    await target.query('ALTER TABLE ??.pk_child DROP FOREIGN KEY fk_pk_parent', [childDatabase]);
    await select('pk_parent');
    await confirm('pk_parent');
    await apply.click();
    await success(1);
    expect(await indexes('pk_parent')).toEqual([{ name: 'code' }]);
    expect(await rows('SELECT id,code FROM pk_parent')).toEqual([{ id: 3, code: 40 }]);

    await select('pk_auto');
    await confirm('pk_auto');
    await apply.click();
    await expect(comparison.getByRole('alert')).toContainText('将失去自增支持索引');
    expect(await indexes('pk_auto')).toEqual([{ name: 'id' }]);
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) { retainOwnedDesktopResources(info); throw error; }
  finally { await target?.end(); await source.end(); }
});
