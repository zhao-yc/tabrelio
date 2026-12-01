import mysql, { type RowDataPacket } from 'mysql2/promise';
import type { NetworkConnectionProfile } from '../../src/shared/contracts';
import { mysqlDataTransferTitle } from '../../src/shared/mysqlDataTransfer';
import { mysqlDataTransferZh as transfer } from '../../src/renderer/locales/mysqlDataTransfer.zh-CN';
import { confirmOwnedDesktopExit, expect, page, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';

test.use({ trace: 'off', screenshot: 'off', video: 'off', preserveOnUnconfirmedExit: true });
const dialect = process.env.DBARK_TRANSFER_DIALECT;
test.skip(!dialect, '需要两套独占回环数据库');

test('迁移 CHECK 约束并保留启用状态，追加和替换违反约束时回滚', async ({}, info) => {
  test.setTimeout(105000);
  const database = process.env.DBARK_TRANSFER_DATABASE ?? '', password = process.env.DBARK_TRANSFER_PASSWORD ?? '';
  const ports = [process.env.DBARK_TRANSFER_SOURCE_PORT, process.env.DBARK_TRANSFER_TARGET_PORT].map(Number);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL ||
      dialect !== 'mysql' && dialect !== 'mariadb' || !/^tabrelio_js_[a-f0-9]{12}$/.test(database) || !/^[a-f0-9]{64}$/.test(password) ||
      ports[0] === ports[1] || ports.some(port => !Number.isInteger(port) || port <= 1024 || port > 65535))
    throw Error('本例只允许两套独占测试实例');

  const profile = (port: number, name: string): NetworkConnectionProfile => ({
    id: '', dialect, name, group: '', color: '#123456', host: '127.0.0.1', port, database, user: database, password, rememberPassword: false,
  });
  const connect = (port: number) => mysql.createConnection({ host: '127.0.0.1', port, user: database, database, password, charset: 'utf8mb4_bin' });
  const source = await connect(ports[0]);
  let target: Awaited<ReturnType<typeof connect>> | undefined;
  try {
    target = await connect(ports[1]);
    const data = async (connection: typeof source, table: string) => (await connection.query<RowDataPacket[]>(
      'SELECT id, amount, label FROM ?? ORDER BY id', [table]))[0];
    const names = async (connection: typeof source, table: string) => (await connection.execute<RowDataPacket[]>(
      'SELECT CONSTRAINT_NAME AS name, ' + (dialect === 'mysql' ? 'ENFORCED' : "'YES'") + ' AS enforced' +
      " FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND CONSTRAINT_TYPE='CHECK' ORDER BY name",
      [database, table]))[0];
    const ddl = async (connection: typeof source, table: string) =>
      String((await connection.query<RowDataPacket[]>('SHOW CREATE TABLE ??', [table]))[0][0]['Create Table'])
        .replaceAll(' CHARACTER SET utf8mb4 COLLATE utf8mb4_bin', ' COLLATE utf8mb4_bin');
    const label = dialect === 'mariadb' ? '未通过🚢' : "未通过'a";
    const mysqlChecks = dialect === 'mysql' ? ", CONSTRAINT ck_rows_disabled CHECK (amount < 0) NOT ENFORCED" +
      ", CONSTRAINT ck_rows_emoji CHECK (label <> '🚢')" : '';
    await source.query('CREATE TABLE checked_rows (id INT PRIMARY KEY, amount INT CHECK (amount >= 0), label VARCHAR(40), ' +
      'CONSTRAINT ck_rows_max CHECK (amount < 100), CONSTRAINT ck_rows_label CHECK (label <> ?)' + mysqlChecks + ') ENGINE=InnoDB', [label]);
    await source.query('CREATE TABLE checked_schema (id INT PRIMARY KEY, amount INT, label VARCHAR(40), CHECK (amount >= 0)) ENGINE=InnoDB');
    await source.query("INSERT INTO checked_rows VALUES (1,10,'通过'),(2,1,NULL)");
    await source.query("INSERT INTO checked_schema VALUES (1,42,'留在源端')");
    for (const connection of [source, target])
      await connection.query('CREATE TABLE checked_aux (id INT PRIMARY KEY, amount INT, label VARCHAR(40)) ENGINE=InnoDB');
    await source.query("INSERT INTO checked_aux VALUES (1,30,'来源')");
    await target.query("INSERT INTO checked_aux VALUES (9,20,'原有')");
    if (dialect === 'mysql') {
      await target.query('CREATE TABLE check_collision (id INT, CONSTRAINT CK_ROWS_MAX CHECK (id < 100)) ENGINE=InnoDB');
    } else if (process.env.DBARK_TRANSFER_EXPECT_MARIA_CHECKS_OFF === '1') {
      // 专用传输连接继承目标实例关闭的默认值，必须主动重新开启检查。
      const [[state]] = await target.query<RowDataPacket[]>('SELECT @@GLOBAL.check_constraint_checks AS enabled');
      expect(Number(state.enabled)).toBe(0);
    }
    const ids = await page.evaluate(async profiles => {
      const result: string[] = [];
      for (const entry of profiles) result.push((await window.dbark.invoke('connections.save', entry)).id);
      return result;
    }, [profile(ports[0], '检查约束来源'), profile(ports[1], '检查约束目标')]);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: mysqlDataTransferTitle, exact: true })).click();
    const dialog = page.getByRole('dialog', { name: mysqlDataTransferTitle, exact: true });
    await dialog.getByLabel('源端 连接', { exact: true }).selectOption(ids[0]);
    const targetConnection = dialog.getByLabel('目标端 连接', { exact: true });
    await targetConnection.selectOption(ids[1]);
    await dialog.getByRole('button', { name: transfer.load, exact: true }).click();
    const select = async (tableName: string) => {
      const table = dialog.getByRole('checkbox', { name: tableName, exact: true });
      await expect(table).toBeVisible();
      const clear = dialog.getByRole('button', { name: transfer.clearSelection, exact: true });
      if (await clear.isEnabled()) await clear.click();
      await table.check();
    };
    const mode = dialog.getByRole('combobox', { name: transfer.mode, exact: true });
    const preview = dialog.getByRole('button', { name: transfer.preview, exact: true });
    const receipt = dialog.getByRole('status');
    const confirm = async (acknowledgement: string) => {
      await dialog.getByLabel(transfer.targetHint, { exact: true }).fill(database);
      await dialog.getByRole('checkbox', { name: acknowledgement, exact: true }).check();
      await dialog.getByRole('button', { name: transfer.apply, exact: true }).click();
    };
    const submit = async (acknowledgement: string) => { await preview.click(); await confirm(acknowledgement); };

    await mode.selectOption('schema');
    await select('checked_schema');
    await submit(transfer.acknowledge);
    await expect(receipt).toContainText(transfer.completed);
    expect(await ddl(target, 'checked_schema')).toBe(await ddl(source, 'checked_schema'));
    expect(await data(target, 'checked_schema')).toEqual([]);

    await mode.selectOption('all');
    await select('checked_rows');
    if (dialect === 'mysql') {
      await preview.click();
      await expect(dialog.getByRole('alert')).toContainText('目标库已有同名 CHECK 约束');
      expect((await target.query("SHOW TABLES LIKE 'checked_rows'"))[0]).toEqual([]);
      await target.query('DROP TABLE check_collision');
      await preview.click();
      await expect(dialog.getByLabel(transfer.targetHint, { exact: true })).toBeVisible();
      await target.query('CREATE TABLE check_collision (id INT, CONSTRAINT CK_ROWS_MAX CHECK (id < 100)) ENGINE=InnoDB');
      await confirm(transfer.acknowledge);
      await expect(dialog.getByRole('alert')).toContainText('目标库已有同名 CHECK 约束');
      expect((await target.query("SHOW TABLES LIKE 'checked_rows'"))[0]).toEqual([]);
      await target.query('DROP TABLE check_collision');
    }
    await submit(transfer.acknowledge);
    await expect(receipt).toContainText(transfer.completed);
    expect(await names(target, 'checked_rows')).toEqual(await names(source, 'checked_rows'));
    expect(await ddl(target, 'checked_rows')).toContain(label.replace("'", "\\'"));
    expect(await data(target, 'checked_rows')).toEqual(await data(source, 'checked_rows'));
    if (dialect === 'mariadb') await target.query('SET SESSION check_constraint_checks=ON');
    await expect(target.query("INSERT INTO checked_rows VALUES (3,10,?)", [label])).rejects.toThrow();
    await expect(target.query("INSERT INTO checked_rows VALUES (3,-1,NULL)")).rejects.toThrow();
    if (dialect === 'mysql') {
      expect(await names(target, 'checked_rows')).toContainEqual({ name: 'ck_rows_disabled', enforced: 'NO' });
      await expect(target.query("INSERT INTO checked_rows VALUES (3,10,'🚢')")).rejects.toThrow();
      await target.query("INSERT INTO checked_rows VALUES (3,10,'????')");
    }

    await target.query('DELETE FROM checked_rows');
    await target.query("INSERT INTO checked_rows VALUES (9,20,'原有')");
    await target.query('ALTER TABLE checked_rows ADD CONSTRAINT ck_rows_min CHECK (amount >= 5)');
    const original = await data(target, 'checked_rows');
    const originalAux = await data(target, 'checked_aux');
    await select('checked_aux');
    await dialog.getByRole('checkbox', { name: 'checked_rows', exact: true }).check();
    await mode.selectOption('append');
    await submit(transfer.appendAcknowledge);
    await expect(receipt).toContainText('整批追加已回滚');
    expect(await data(target, 'checked_rows')).toEqual(original);
    expect(await data(target, 'checked_aux')).toEqual(originalAux);
    await mode.selectOption('replace');
    await submit(transfer.replaceAcknowledge);
    await expect(receipt).toContainText('整批替换已回滚');
    expect(await data(target, 'checked_rows')).toEqual(original);
    expect(await data(target, 'checked_aux')).toEqual(originalAux);

    await mode.selectOption('all');
    await targetConnection.selectOption(ids[0]);
    await dialog.getByRole('button', { name: transfer.load, exact: true }).click();
    await select('checked_rows');
    await dialog.getByLabel(transfer.targetTable, { exact: true }).fill('checked_copy');
    await preview.click();
    await dialog.getByText(transfer.sql, { exact: true }).click();
    await expect(dialog.locator('pre')).toContainText(dialect === 'mysql' ? 'tabrelio_chk_' : 'ck_rows_max');
    await confirm(transfer.acknowledge);
    await expect(receipt).toContainText(transfer.completed);
    const expectedNames = await names(source, 'checked_rows'), copyNames = await names(source, 'checked_copy');
    if (dialect === 'mysql') {
      expect(copyNames).toHaveLength(expectedNames.length);
      expect(copyNames.every(row => /^tabrelio_chk_[a-f0-9]{48}$/.test(row.name))).toBe(true);
      expect(copyNames.map(row => row.enforced).sort()).toEqual(expectedNames.map(row => row.enforced).sort());
    } else expect(copyNames).toEqual(expectedNames);
    expect(await data(source, 'checked_copy')).toEqual(await data(source, 'checked_rows'));
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) { retainOwnedDesktopResources(info); throw error; }
  finally { await target?.end(); await source.end(); }
});
