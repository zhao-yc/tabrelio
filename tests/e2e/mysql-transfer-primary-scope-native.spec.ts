import mysql from 'mysql2/promise';
import type { NetworkConnectionProfile } from '../../src/shared/contracts';
import { mysqlDataTransferTitle } from '../../src/shared/mysqlDataTransfer';
import { mysqlDataTransferZh as transfer } from '../../src/renderer/locales/mysqlDataTransfer.zh-CN';
import { confirmOwnedDesktopExit, expect, page, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';

test.use({ trace: 'off', screenshot: 'off', video: 'off', preserveOnUnconfirmedExit: true });
const dialect = process.env.DBARK_TRANSFER_DIALECT;
test.skip(!dialect, '需要两套独占回环数据库');

test('按主键仅更新匹配行或仅补入缺失行，跳过范围内的其他源记录', async ({}, info) => {
  test.setTimeout(115000);
  const sourceDb = process.env.DBARK_TRANSFER_DATABASE ?? '', targetDb = process.env.DBARK_TRANSFER_FK_TARGET_DATABASE ?? '';
  const password = process.env.DBARK_TRANSFER_PASSWORD ?? '';
  const ports = [process.env.DBARK_TRANSFER_SOURCE_PORT, process.env.DBARK_TRANSFER_TARGET_PORT].map(Number);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL ||
      dialect !== 'mysql' && dialect !== 'mariadb' || !/^tabrelio_js_[a-f0-9]{12}$/.test(sourceDb) || targetDb !== sourceDb + '_copy' ||
      !/^[a-f0-9]{64}$/.test(password) || ports[0] === ports[1] || ports.some(port => !Number.isInteger(port) || port <= 1024 || port > 65535))
    throw Error('本例只允许两套独占回环数据库');
  const connect = (port: number, database: string) => mysql.createConnection({ host: '127.0.0.1', port, user: sourceDb, database, password,
    charset: 'utf8mb4_bin' });
  const source = await connect(ports[0], sourceDb);
  let target: Awaited<ReturnType<typeof connect>> | undefined;
  try {
    target = await connect(ports[1], targetDb);
    const table = 'shipments';
    await source.query('CREATE TABLE shipments (site INT, id INT, label VARCHAR(30), PRIMARY KEY (site,id)) ENGINE=InnoDB');
    await target.query('CREATE TABLE shipments (site INT, id INT, label VARCHAR(30), note VARCHAR(30) NOT NULL, ' +
      'PRIMARY KEY (site,id), UNIQUE KEY uq_label(label)) ENGINE=InnoDB');
    await source.query("INSERT INTO shipments VALUES (7,1,'待更新'),(7,2,'待新增')");
    await target.query("INSERT INTO shipments VALUES (7,1,'原值','必填原值'),(8,1,'仅目标有','保留值')");
    const profile = (port: number, database: string, name: string): NetworkConnectionProfile => ({ id: '', dialect, name, group: '',
      color: '#123456', host: '127.0.0.1', port, database, user: sourceDb, password, rememberPassword: false });
    const ids = await page.evaluate(async profiles => {
      const saved: string[] = [];
      for (const item of profiles) saved.push((await window.dbark.invoke('connections.save', item)).id);
      return saved;
    }, [profile(ports[0], sourceDb, '主键范围来源'), profile(ports[1], targetDb, '主键范围目标')]);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: mysqlDataTransferTitle, exact: true })).click();
    const dialog = page.getByRole('dialog', { name: mysqlDataTransferTitle, exact: true });
    await dialog.getByLabel('源端 连接', { exact: true }).selectOption(ids[0]);
    await dialog.getByLabel('目标端 连接', { exact: true }).selectOption(ids[1]);
    await dialog.getByRole('button', { name: transfer.load, exact: true }).click();
    await dialog.getByRole('checkbox', { name: table, exact: true }).check();
    const content = dialog.getByRole('combobox', { name: transfer.mode, exact: true });
    const review = dialog.getByRole('button', { name: transfer.preview, exact: true });
    const apply = dialog.getByRole('button', { name: transfer.apply, exact: true });
    const scope = (caption: string, skipped: number) => expect(dialog.getByText(caption + ' · ' + transfer.skippedSourceRows(skipped), { exact: true })).toBeVisible();
    const confirm = async (acknowledgement: string) => {
      await dialog.getByLabel(transfer.targetHint, { exact: true }).fill(targetDb);
      await dialog.getByRole('checkbox', { name: acknowledgement, exact: true }).check();
    };
    const viewSql = async () => {
      await dialog.getByText(transfer.mergeSql, { exact: true }).click();
      return dialog.locator('pre:visible').innerText();
    };
    const values = async () => (await target!.query('SELECT * FROM shipments ORDER BY site,id'))[0];

    await content.selectOption('updateExisting');
    await review.click();
    await scope(transfer.updateExistingCount(table, ['site', 'id'], 1, 1), 1);
    const updateSql = await viewSql();
    expect(updateSql).toContain('UPDATE ');
    expect(updateSql).not.toContain('INSERT ');
    await confirm(transfer.updateExistingAcknowledge);
    await content.selectOption('insertMissing');
    await expect(apply).toBeDisabled();
    await review.click();
    await expect(dialog.getByRole('alert')).toContainText('目标字段「note」没有默认值');
    await expect(apply).toBeDisabled();

    await content.selectOption('updateExisting');
    await review.click();
    await scope(transfer.updateExistingCount(table, ['site', 'id'], 1, 1), 1);
    await confirm(transfer.updateExistingAcknowledge);
    await target.query("UPDATE shipments SET note='预览后修改' WHERE site=7 AND id=1");
    await apply.click();
    await expect(dialog.getByRole('alert')).toContainText('目标数据或主键配对已变化');
    await review.click();
    await scope(transfer.updateExistingCount(table, ['site', 'id'], 1, 1), 1);
    await confirm(transfer.updateExistingAcknowledge);
    await apply.click();
    await expect(dialog.getByRole('status').filter({ hasText: transfer.completed })).toContainText(transfer.updateExistingReceipt(1));
    const matched = { site: 7, id: 1, label: '待更新', note: '预览后修改' };
    const retained = { site: 8, id: 1, label: '仅目标有', note: '保留值' };
    expect(await values()).toEqual([matched, retained]);

    await target.query("ALTER TABLE shipments ALTER COLUMN note SET DEFAULT '新增默认值'");
    await source.query("UPDATE shipments SET label='不得覆盖旧行' WHERE site=7 AND id=1");
    await content.selectOption('insertMissing');
    await review.click();
    await scope(transfer.insertMissingCount(table, ['site', 'id'], 1, 2), 1);
    const insertSql = await viewSql();
    expect(insertSql).toContain('INSERT ');
    expect(insertSql).not.toContain('UPDATE ');
    await confirm(transfer.insertMissingAcknowledge);
    await apply.click();
    await expect(dialog.getByRole('status').filter({ hasText: transfer.completed })).toContainText(transfer.insertMissingReceipt(1));
    const final = [matched, { site: 7, id: 2, label: '待新增', note: '新增默认值' }, retained];
    expect(await values()).toEqual(final);

    await review.click();
    await scope(transfer.insertMissingCount(table, ['site', 'id'], 0, 3), 2);
    await expect(dialog.getByText(transfer.mergeSql, { exact: true })).toHaveCount(0);
    await confirm(transfer.insertMissingAcknowledge);
    await apply.click();
    await expect(dialog.getByRole('status').filter({ hasText: transfer.completed })).toContainText(transfer.insertMissingReceipt(0));
    expect(await values()).toEqual(final);
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) { retainOwnedDesktopResources(info); throw error; }
  finally { await target?.end(); await source.end(); }
});
