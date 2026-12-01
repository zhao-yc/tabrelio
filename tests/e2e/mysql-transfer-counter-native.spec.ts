import mysql, { type RowDataPacket } from 'mysql2/promise';
import type { NetworkConnectionProfile } from '../../src/shared/contracts';
import { mysqlDataTransferTitle } from '../../src/shared/mysqlDataTransfer';
import { mysqlDataTransferZh as transfer } from '../../src/renderer/locales/mysqlDataTransfer.zh-CN';
import { confirmOwnedDesktopExit, expect, page, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';

test.use({ trace: 'off', screenshot: 'off', video: 'off', preserveOnUnconfirmedExit: true });
const dialect = process.env.DBARK_TRANSFER_DIALECT;
test.skip(!dialect, '需要两套独占回环数据库');

test('保留仅结构和整表传输的精确自增计数，已有表沿用目标计数', async ({}, info) => {
  test.setTimeout(95000);
  const database = process.env.DBARK_TRANSFER_DATABASE ?? '', password = process.env.DBARK_TRANSFER_PASSWORD ?? '';
  const ports = [process.env.DBARK_TRANSFER_SOURCE_PORT, process.env.DBARK_TRANSFER_TARGET_PORT].map(Number);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL ||
      dialect !== 'mysql' && dialect !== 'mariadb' || !/^tabrelio_js_[a-f0-9]{12}$/.test(database) || !/^[a-f0-9]{64}$/.test(password) ||
      ports[0] === ports[1] || ports.some(port => !Number.isInteger(port) || port <= 1024 || port > 65535))
    throw Error('本例只允许两套独占测试实例');

  const connect = (port: number) => mysql.createConnection({ host: '127.0.0.1', port, user: database, database, password, charset: 'utf8mb4_bin' });
  const source = await connect(ports[0]);
  let target: Awaited<ReturnType<typeof connect>> | undefined;
  try {
    target = await connect(ports[1]);
    if (dialect === 'mysql') for (const connection of [source, target]) await connection.query('SET SESSION information_schema_stats_expiry = 0');
    const counter = async (connection: typeof source, table: string) => (await connection.execute<(RowDataPacket & { value: string })[]>(
      'SELECT CAST(AUTO_INCREMENT AS CHAR) AS value FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=?', [table]))[0][0].value;
    const data = async (connection: typeof source, table: string) => (await connection.query(
      'SELECT CAST(id AS CHAR) AS id, HEX(payload) AS bytes FROM ?? ORDER BY ??', [table, 'id']))[0];
    const columns = '(id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY, payload VARBINARY(12)) ENGINE=InnoDB';
    await source.query("SET SESSION sql_mode = CONCAT_WS(',', @@SESSION.sql_mode, 'NO_AUTO_VALUE_ON_ZERO')");
    await source.query('CREATE TABLE counter_rows ' + columns);
    await source.query("INSERT INTO counter_rows VALUES (0,X'00FF'),(9007199254740992999,X''),(9007199254740993122,X'AA')");
    await source.query('DELETE FROM counter_rows WHERE id = 9007199254740993122');
    const large = '9007199254740993123';
    expect(await counter(source, 'counter_rows')).toBe(large);
    await source.query('CREATE TABLE counter_exhausted (id TINYINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY, payload VARBINARY(12)) ENGINE=InnoDB');
    await source.query("INSERT INTO counter_exhausted VALUES (255,X'FF')");
    const exhausted = dialect === 'mysql' ? '255' : '256';
    expect(await counter(source, 'counter_exhausted')).toBe(exhausted);
    await source.query('CREATE TABLE counter_empty ' + columns + ' AUTO_INCREMENT=18446744073709551615');
    await source.query("INSERT INTO counter_empty VALUES (9,X'FFFF')");
    await source.query('CREATE TABLE counter_default ' + columns);
    await source.query('CREATE TABLE counter_changed ' + columns + ' AUTO_INCREMENT=600');
    await source.query('CREATE TABLE counter_existing ' + columns + ' AUTO_INCREMENT=900');
    await source.query("INSERT INTO counter_existing VALUES (2,X'25')");
    await target.query('CREATE TABLE counter_existing ' + columns + ' AUTO_INCREMENT=500');
    await target.query("INSERT INTO counter_existing VALUES (1,X'42')");

    const profile = (port: number, name: string): NetworkConnectionProfile => ({
      id: '', dialect, name, group: '', color: '#123456', host: '127.0.0.1', port, database, user: database, password, rememberPassword: false,
    });
    const ids = await page.evaluate(async profiles => {
      const result: string[] = [];
      for (const entry of profiles) result.push((await window.dbark.invoke('connections.save', entry)).id);
      return result;
    }, [profile(ports[0], '自增来源'), profile(ports[1], '自增目标')]);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: mysqlDataTransferTitle, exact: true })).click();
    const dialog = page.getByRole('dialog', { name: mysqlDataTransferTitle, exact: true });
    await dialog.getByLabel('源端 连接', { exact: true }).selectOption(ids[0]);
    await dialog.getByLabel('目标端 连接', { exact: true }).selectOption(ids[1]);
    await dialog.getByRole('button', { name: transfer.load, exact: true }).click();
    const select = async (name: string) => {
      const table = dialog.getByRole('checkbox', { name, exact: true });
      await expect(table).toBeVisible();
      const clear = dialog.getByRole('button', { name: transfer.clearSelection, exact: true });
      if (await clear.isEnabled()) await clear.click();
      await table.check();
    };
    const mode = dialog.getByRole('combobox', { name: transfer.mode, exact: true });
    const preview = dialog.getByRole('button', { name: transfer.preview, exact: true });
    const receipt = dialog.getByRole('status');
    const awaitPreview = () => expect(dialog.getByLabel(transfer.targetHint, { exact: true })).toBeVisible();
    const confirm = async (acknowledgement: string) => {
      await dialog.getByLabel(transfer.targetHint, { exact: true }).fill(database);
      await dialog.getByRole('checkbox', { name: acknowledgement, exact: true }).check();
      await dialog.getByRole('button', { name: transfer.apply, exact: true }).click();
    };
    const submit = async (acknowledgement: string) => { await preview.click(); await confirm(acknowledgement); };

    await mode.selectOption('schema');
    await select('counter_empty');
    await dialog.getByRole('checkbox', { name: 'counter_default', exact: true }).check();
    await preview.click();
    await dialog.getByText(transfer.sql, { exact: true }).click();
    await expect(dialog.locator('pre')).toContainText('AUTO_INCREMENT=18446744073709551615');
    await confirm(transfer.acknowledge);
    await expect(receipt).toContainText(transfer.completed);
    expect(await data(target, 'counter_empty')).toEqual([]);
    expect(await counter(target, 'counter_empty')).toBe('18446744073709551615');
    expect(await counter(target, 'counter_default')).toBe('1');

    await mode.selectOption('all');
    await select('counter_rows');
    await dialog.getByRole('checkbox', { name: 'counter_exhausted', exact: true }).check();
    await submit(transfer.acknowledge);
    await expect(receipt).toContainText(transfer.completed);
    expect(await data(target, 'counter_rows')).toEqual(await data(source, 'counter_rows'));
    expect(await counter(target, 'counter_rows')).toBe(large);
    expect(await data(target, 'counter_exhausted')).toEqual([{ id: '255', bytes: 'FF' }]);
    expect(await counter(target, 'counter_exhausted')).toBe(exhausted);
    await target.query("INSERT INTO counter_rows (payload) VALUES (X'5A')");
    expect((await data(target, 'counter_rows'))).toContainEqual({ id: large, bytes: '5A' });

    await select('counter_changed');
    await preview.click();
    await awaitPreview();
    await source.query("INSERT INTO counter_changed (payload) VALUES(X'01')");
    await source.query('DELETE FROM counter_changed WHERE id=600');
    expect(await data(source, 'counter_changed')).toEqual([]);
    await confirm(transfer.acknowledge);
    await expect(dialog.getByRole('alert')).toContainText('自增计数已变化');
    expect((await target.query("SHOW TABLES LIKE 'counter_changed'"))[0]).toEqual([]);
    await submit(transfer.acknowledge);
    await expect(receipt).toContainText(transfer.completed);
    expect(await counter(target, 'counter_changed')).toBe('601');

    await select('counter_existing');
    await mode.selectOption('append');
    await submit(transfer.appendAcknowledge);
    await expect(receipt).toContainText(transfer.completed);
    expect(await data(target, 'counter_existing')).toEqual([{ id: '1', bytes: '42' }, { id: '2', bytes: '25' }]);
    expect(await counter(target, 'counter_existing')).toBe('500');
    await mode.selectOption('replace');
    await submit(transfer.replaceAcknowledge);
    await expect(receipt).toContainText(transfer.completed);
    expect(await data(target, 'counter_existing')).toEqual([{ id: '2', bytes: '25' }]);
    expect(await counter(target, 'counter_existing')).toBe('500');
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) { retainOwnedDesktopResources(info); throw error; }
  finally { await target?.end(); await source.end(); }
});
