import mysql, { type RowDataPacket } from 'mysql2/promise';
import type { NetworkConnectionProfile } from '../../src/shared/contracts';
import { mysqlDataTransferTitle } from '../../src/shared/mysqlDataTransfer';
import { mysqlDataTransferZh as transfer } from '../../src/renderer/locales/mysqlDataTransfer.zh-CN';
import { confirmOwnedDesktopExit, expect, page, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';

test.use({ trace: 'off', screenshot: 'off', video: 'off', preserveOnUnconfirmedExit: true });
const dialect = process.env.DBARK_TRANSFER_DIALECT;
test.skip(!dialect, '需要两套独占回环数据库');

test('保留新表行格式和压缩块，目标较小的页容量在整批建表前核对', async ({}, info) => {
  test.setTimeout(95000);
  const database = process.env.DBARK_TRANSFER_DATABASE ?? '', password = process.env.DBARK_TRANSFER_PASSWORD ?? '';
  const ports = [process.env.DBARK_TRANSFER_SOURCE_PORT, process.env.DBARK_TRANSFER_TARGET_PORT].map(Number);
  const smallPage = process.env.DBARK_TRANSFER_SMALL_INNODB_PAGE === '1';
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL ||
      dialect !== 'mysql' && dialect !== 'mariadb' || !/^tabrelio_js_[a-f0-9]{12}$/.test(database) || !/^[a-f0-9]{64}$/.test(password) ||
      ports[0] === ports[1] || ports.some(port => !Number.isInteger(port) || port <= 1024 || port > 65535))
    throw Error('本例只允许两套独占回环数据库');
  const connect = (port: number) => mysql.createConnection({ host: '127.0.0.1', port, user: database, database, password, charset: 'utf8mb4_bin' });
  const source = await connect(ports[0]);
  let target: Awaited<ReturnType<typeof connect>> | undefined;
  try {
    target = await connect(ports[1]);
    const [[targetSettings]] = await target.query<RowDataPacket[]>('SELECT @@GLOBAL.innodb_default_row_format AS format, @@innodb_page_size AS pageSize');
    const targetDefault = String(targetSettings.format).toUpperCase();
    if (process.env.DBARK_TRANSFER_EXPECT_COMPACT_DEFAULT === '1') expect(targetDefault).toBe('COMPACT');
    expect(Number(targetSettings.pageSize)).toBe(smallPage ? 4096 : 16384);
    await source.query('CREATE TABLE rf_implicit_dynamic (id INT PRIMARY KEY, content VARCHAR(40)) ENGINE=InnoDB');
    await source.query("INSERT INTO rf_implicit_dynamic VALUES (1,'原始🚢  ')");
    await source.query('CREATE TABLE rf_wide_key (id INT PRIMARY KEY, content VARCHAR(300), KEY ix_wide(content)) ENGINE=InnoDB');
    await source.query('CREATE TABLE rf_default_zip (id INT PRIMARY KEY) ENGINE=InnoDB ROW_FORMAT=COMPRESSED');
    await source.query('INSERT INTO rf_default_zip VALUES (1)');
    await source.query('CREATE TABLE rf_redundant (id INT PRIMARY KEY) ENGINE=InnoDB ROW_FORMAT=REDUNDANT');
    await source.query('INSERT INTO rf_redundant VALUES (1)');
    const sourceName = '源-压缩', targetName = '归档-四K';
    await source.query('CREATE TABLE ?? (id INT AUTO_INCREMENT PRIMARY KEY, content VARCHAR(48), raw_value VARBINARY(12), ' +
      'KEY ix_content(content), CONSTRAINT ck_content CHECK (CHAR_LENGTH(content) <= 48)) ' +
      'ENGINE=InnoDB ROW_FORMAT=COMPRESSED KEY_BLOCK_SIZE=8 AUTO_INCREMENT=900', [sourceName]);
    await source.query('INSERT INTO ?? VALUES (1,?,?),(2,NULL,NULL)', [sourceName, '带尾空格🚢  ', Buffer.from('00AAFF21', 'hex')]);
    // 变更块大小的 COPY 可能留下旧的索引 KEY_BLOCK_SIZE 提示。迁移依据表的实测块大小。
    await source.query('ALTER TABLE ?? ROW_FORMAT=COMPRESSED, KEY_BLOCK_SIZE=4, ALGORITHM=COPY, LOCK=SHARED', [sourceName]);

    const profile = (port: number, name: string): NetworkConnectionProfile => ({
      id: '', dialect, name, group: '', color: '#123456', host: '127.0.0.1', port, database, user: database, password, rememberPassword: false,
    });
    const ids = await page.evaluate(async profiles => {
      const result: string[] = [];
      for (const entry of profiles) result.push((await window.dbark.invoke('connections.save', entry)).id);
      return result;
    }, [profile(ports[0], '行格式来源'), profile(ports[1], '行格式目标')]);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: mysqlDataTransferTitle, exact: true })).click();
    const dialog = page.getByRole('dialog', { name: mysqlDataTransferTitle, exact: true });
    await dialog.getByLabel('源端 连接', { exact: true }).selectOption(ids[0]);
    await dialog.getByLabel('目标端 连接', { exact: true }).selectOption(ids[1]);
    await dialog.getByRole('button', { name: transfer.load, exact: true }).click();
    const select = async (...names: string[]) => {
      const clear = dialog.getByRole('button', { name: transfer.clearSelection, exact: true });
      if (await clear.isEnabled()) await clear.click();
      for (const name of names) await dialog.getByRole('checkbox', { name, exact: true }).check();
    };
    const mode = dialog.getByRole('combobox', { name: transfer.mode, exact: true });
    const preview = dialog.getByRole('button', { name: transfer.preview, exact: true });
    const receipt = dialog.getByRole('status');
    const alert = dialog.getByRole('alert');
    const confirm = async (acknowledgement: string) => {
      await dialog.getByLabel(transfer.targetHint, { exact: true }).fill(database);
      await dialog.getByRole('checkbox', { name: acknowledgement, exact: true }).check();
      await dialog.getByRole('button', { name: transfer.apply, exact: true }).click();
      await expect(receipt).toContainText(transfer.completed);
    };
    const physical = async (name: string) => (await target!.query(
      'SELECT ROW_FORMAT AS format, ZIP_PAGE_SIZE AS bytes FROM information_schema.' +
      (dialect === 'mysql' ? 'INNODB_TABLES' : 'INNODB_SYS_TABLES') + ' WHERE BINARY NAME = BINARY ?', [database + '/' + name]))[0];

    if (smallPage) {
      await select('rf_implicit_dynamic', 'rf_wide_key');
      await preview.click();
      await expect(alert).toContainText('ix_wide」超过目标页大小及行格式的键长度上限');
      expect((await target.query("SHOW TABLES LIKE 'rf_%'"))[0]).toEqual([]);
      await select('rf_implicit_dynamic', 'rf_default_zip');
      await preview.click();
      await expect(alert).toContainText('页大小不支持所选 COMPRESSED 压缩块');
      expect((await target.query("SHOW TABLES LIKE 'rf_%'"))[0]).toEqual([]);
    } else {
      await select('rf_default_zip', 'rf_redundant');
      await mode.selectOption('schema');
      await preview.click();
      await dialog.getByText(transfer.sql, { exact: true }).click();
      await expect(dialog.locator('pre')).toContainText('ROW_FORMAT = COMPRESSED KEY_BLOCK_SIZE = 8');
      await confirm(transfer.acknowledge);
      expect(await physical('rf_default_zip')).toEqual([{ format: 'Compressed', bytes: 8192 }]);
      expect(await physical('rf_redundant')).toEqual([{ format: 'Redundant', bytes: 0 }]);
      expect((await target.query('SELECT id FROM rf_default_zip'))[0]).toEqual([]);
    }

    await mode.selectOption('all');
    await select('rf_implicit_dynamic', ...(smallPage ? [] : [sourceName]));
    if (!smallPage) {
      await dialog.getByRole('combobox', { name: transfer.mappingTable, exact: true }).selectOption(sourceName);
      await dialog.getByLabel(transfer.targetTable, { exact: true }).fill(targetName);
    }
    await preview.click();
    const sqlDetails = dialog.getByText(transfer.sql, { exact: true });
    if (!await dialog.locator('pre').isVisible()) await sqlDetails.click();
    if (targetDefault !== 'DYNAMIC') await expect(dialog.locator('pre')).toContainText('ROW_FORMAT = DYNAMIC');
    if (!smallPage) {
      await expect(dialog.locator('pre')).toContainText('ROW_FORMAT = COMPRESSED KEY_BLOCK_SIZE = 4');
      await expect(dialog.locator('pre')).not.toContainText('KEY_BLOCK_SIZE=8');
    }
    await confirm(transfer.acknowledge);
    expect(await physical('rf_implicit_dynamic')).toEqual([{ format: 'Dynamic', bytes: 0 }]);
    expect((await target.query('SELECT content FROM rf_implicit_dynamic'))[0]).toEqual([{ content: '原始🚢  ' }]);
    if (!smallPage) {
      const encodedName = '@5f52@6863@002d@56dbK';
      const rows = async (connection: typeof source, table: string) =>
        (await connection.query('SELECT id, HEX(content) AS content, HEX(raw_value) AS raw FROM ?? ORDER BY id', [table]))[0];
      expect(await physical(encodedName)).toEqual([{ format: 'Compressed', bytes: 4096 }]);
      expect(await rows(target, targetName)).toEqual(await rows(source, sourceName));
      await target.query('DELETE FROM ??', [targetName]);
      await target.query('INSERT INTO ?? VALUES (9,NULL,NULL)', [targetName]);
      await select(sourceName);
      await dialog.getByLabel(transfer.targetTable, { exact: true }).fill(targetName);
      await mode.selectOption('append');
      await preview.click();
      await confirm(transfer.appendAcknowledge);
      expect((await target.query('SELECT id FROM ?? ORDER BY id', [targetName]))[0]).toEqual([{ id: 1 }, { id: 2 }, { id: 9 }]);
      await mode.selectOption('replace');
      await preview.click();
      await confirm(transfer.replaceAcknowledge);
      expect(await rows(target, targetName)).toEqual(await rows(source, sourceName));
      expect(await physical(encodedName)).toEqual([{ format: 'Compressed', bytes: 4096 }]);
    }
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) { retainOwnedDesktopResources(info); throw error; }
  finally { await target?.end(); await source.end(); }
});
