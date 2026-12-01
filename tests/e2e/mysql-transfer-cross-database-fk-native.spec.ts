import mysql from 'mysql2/promise';
import type { NetworkConnectionProfile } from '../../src/shared/contracts';
import { mysqlDataTransferTitle } from '../../src/shared/mysqlDataTransfer';
import { mysqlDataTransferZh as transfer } from '../../src/renderer/locales/mysqlDataTransfer.zh-CN';
import { confirmOwnedDesktopExit, expect, page, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';

test.use({ trace: 'off', screenshot: 'off', video: 'off', preserveOnUnconfirmedExit: true });
const dialect = process.env.DBARK_TRANSFER_DIALECT;
const targetDatabase = process.env.DBARK_TRANSFER_FK_TARGET_DATABASE ?? '';
test.skip(!targetDatabase, '需要同一隔离实例上的两个专用数据库');

test('跨库外键映射、原生父表身份和循环数据提交前核验', async ({}, info) => {
  test.setTimeout(70000);
  const sourceDatabase = process.env.DBARK_TRANSFER_DATABASE ?? '', password = process.env.DBARK_TRANSFER_PASSWORD ?? '';
  const port = Number(process.env.DBARK_TRANSFER_TARGET_PORT);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL ||
      dialect !== 'mysql' && dialect !== 'mariadb' || !/^tabrelio_js_[a-f0-9]{12}$/.test(sourceDatabase) ||
      targetDatabase !== sourceDatabase + '_copy' || !/^[a-f0-9]{64}$/.test(password) || !Number.isInteger(port) || port <= 1024 || port > 65535)
    throw Error('本例只允许专用回环测试库');
  const observer = await mysql.createConnection({ host: '127.0.0.1', port, user: sourceDatabase, database: targetDatabase, password });
  const first = 'crossdb_child_a', second = 'crossdb_child_b', sourceParent = 'crossdb_parent_source', targetParent = 'crossdb_parent_target';
  const query = async (sql: string, values: (string | number)[] = []) => (await observer.query(sql, values))[0];
  try {
    await query('CREATE TABLE ?? (id INT PRIMARY KEY) ENGINE=InnoDB', [sourceParent]);
    await query('INSERT INTO ?? VALUES (87)', [sourceParent]);
    // 当前库的同名父表有数据，错误使用默认库时会漏报孤儿行。
    await query('CREATE TABLE ?? (id INT PRIMARY KEY) ENGINE=InnoDB', [targetParent]);
    await query('INSERT INTO ?? VALUES (87)', [targetParent]);
    await query('CREATE TABLE ??.?? (id BIGINT PRIMARY KEY) ENGINE=InnoDB', [sourceDatabase, targetParent]);
    await query('CREATE TABLE ??.?? (id INT PRIMARY KEY, peer INT NOT NULL, ext INT NOT NULL, KEY(peer), KEY(ext)) ENGINE=InnoDB', [sourceDatabase, first]);
    await query('CREATE TABLE ??.?? (id INT PRIMARY KEY, peer INT NOT NULL, KEY(peer)) ENGINE=InnoDB', [sourceDatabase, second]);
    await query('INSERT INTO ??.?? VALUES (1,2,87)', [sourceDatabase, first]);
    await query('INSERT INTO ??.?? VALUES (2,1)', [sourceDatabase, second]);
    await query('ALTER TABLE ??.?? ADD CONSTRAINT fk_crossdb_a FOREIGN KEY(peer) REFERENCES ??.??(id), ' +
      'ADD CONSTRAINT fk_crossdb_external FOREIGN KEY(ext) REFERENCES ??.??(id)',
    [sourceDatabase, first, sourceDatabase, second, targetDatabase, sourceParent]);
    await query('ALTER TABLE ??.?? ADD CONSTRAINT fk_crossdb_b FOREIGN KEY(peer) REFERENCES ??.??(id)', [sourceDatabase, second, sourceDatabase, first]);

    const profile = (database: string): NetworkConnectionProfile => ({
      id: '', name: database, dialect, host: '127.0.0.1', port, database, user: sourceDatabase,
      password, rememberPassword: false, group: '', color: '#123456',
    });
    const ids = await page.evaluate(async profiles => {
      const ids: string[] = [];
      for (const profile of profiles) ids.push((await window.dbark.invoke('connections.save', profile)).id);
      return ids;
    }, [profile(sourceDatabase), profile(targetDatabase)]);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: mysqlDataTransferTitle, exact: true })).click();
    const dialog = page.getByRole('dialog', { name: mysqlDataTransferTitle, exact: true });
    await dialog.getByLabel('源端 连接', { exact: true }).selectOption(ids[0]);
    await dialog.getByLabel('目标端 连接', { exact: true }).selectOption(ids[1]);
    await dialog.getByRole('button', { name: transfer.load, exact: true }).click();
    await dialog.getByRole('checkbox', { name: second, exact: true }).check();
    await dialog.getByRole('checkbox', { name: first, exact: true }).check();
    const review = dialog.getByRole('button', { name: transfer.preview, exact: true });
    const alert = dialog.getByRole('alert'), confirm = dialog.getByLabel(transfer.targetHint, { exact: true });
    const apply = dialog.getByRole('button', { name: transfer.apply, exact: true });
    const submit = async (acknowledgement: string) => {
      await confirm.fill(targetDatabase);
      await dialog.getByRole('checkbox', { name: acknowledgement, exact: true }).check();
      await apply.click();
    };
    const sourceCaption = targetDatabase + '.' + sourceParent, targetCaption = sourceDatabase + '.' + targetParent;
    await review.click();
    await expect(alert).toContainText('请指定跨库外键「fk_crossdb_external」的目标父表');
    await dialog.getByRole('button', { name: transfer.loadParents, exact: true }).click();
    await dialog.getByLabel(transfer.parentTargetLabel(transfer.targetParentDatabase, sourceCaption), { exact: true }).fill(sourceDatabase);
    await dialog.getByLabel(transfer.parentTargetLabel(transfer.targetParentTable, sourceCaption), { exact: true }).fill(targetParent);
    await review.click();
    await expect(alert).toContainText('目标父表 ' + targetCaption + ' 的引用字段类型或字符集与来源不一致');

    const dropParent = () => query('DROP TABLE ??.??', [sourceDatabase, targetParent]);
    const createParent = () => query('CREATE TABLE ??.?? (id INT PRIMARY KEY, note INT DEFAULT 12) ENGINE=InnoDB', [sourceDatabase, targetParent]);
    await dropParent();
    await createParent();
    await review.click();
    await expect(dialog.getByText(transfer.tablePair(sourceCaption, targetCaption), { exact: true })).toBeVisible();
    await expect(dialog.getByText(transfer.reusedParents([targetCaption]), { exact: true })).toBeVisible();
    await dropParent();
    await createParent();
    await submit(transfer.acknowledge);
    await expect(alert).toContainText('现有父表或传输预览已变化');
    expect(await query("SHOW TABLES LIKE 'crossdb_child_%'")).toEqual([]);

    await review.click();
    await dialog.getByText(transfer.sql, { exact: true }).click();
    expect(await dialog.locator('pre').innerText()).toContain('REFERENCES `' + sourceDatabase + '`.`' + targetParent + '`');
    await submit(transfer.acknowledge);
    const receipt = dialog.getByRole('status');
    await expect(receipt).toContainText('fk_crossdb_external 时发现缺少父记录');
    await expect(receipt).toContainText('整批数据已回滚');
    expect(await query('SELECT id FROM ??', [first])).toEqual([]);
    expect(await query('SELECT id FROM ??', [second])).toEqual([]);
    expect(await query('SELECT UNIQUE_CONSTRAINT_SCHEMA AS db, REFERENCED_TABLE_NAME AS name FROM information_schema.REFERENTIAL_CONSTRAINTS ' +
      'WHERE BINARY CONSTRAINT_SCHEMA = BINARY ? AND CONSTRAINT_NAME = ?', [targetDatabase, 'fk_crossdb_external']))
      .toEqual([{ db: sourceDatabase, name: targetParent }]);

    await query('INSERT INTO ??.?? (id) VALUES (87)', [sourceDatabase, targetParent]);
    await dialog.getByRole('combobox', { name: transfer.mode, exact: true }).selectOption('append');
    await review.click();
    await expect(dialog.getByText(transfer.reusedParents([targetCaption]), { exact: true })).toBeVisible();
    await submit(transfer.appendAcknowledge);
    await expect(receipt).toContainText(transfer.completed);
    expect(await query('SELECT id,peer,ext FROM ?? ORDER BY id', [first])).toEqual([{ id: 1, peer: 2, ext: 87 }]);

    await query('INSERT INTO ??.?? VALUES (3,2,87)', [sourceDatabase, first]);
    await dialog.getByRole('combobox', { name: transfer.mode, exact: true }).selectOption('replace');
    await review.click();
    await expect(dialog.getByText(transfer.replaceCount(first, 1, 2), { exact: true })).toBeVisible();
    await submit(transfer.replaceAcknowledge);
    await expect(receipt).toContainText(transfer.completed);
    expect(await query('SELECT id,peer,ext FROM ?? ORDER BY id', [first])).toEqual([{ id: 1, peer: 2, ext: 87 }, { id: 3, peer: 2, ext: 87 }]);
    expect(await query('SELECT id,note FROM ??.??', [sourceDatabase, targetParent])).toEqual([{ id: 87, note: 12 }]);
    await expect(query('INSERT INTO ?? VALUES (4,2,99)', [first])).rejects.toHaveProperty('code', 'ER_NO_REFERENCED_ROW_2');
    expect(pageErrors).toEqual([]);
    await receipt.screenshot({ path: info.outputPath('跨库外键数据传输回执.png') });
    await confirmOwnedDesktopExit(info);
  } catch (error) { retainOwnedDesktopResources(info); throw error; }
  finally { await observer.end(); }
});
