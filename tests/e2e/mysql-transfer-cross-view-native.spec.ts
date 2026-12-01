import mysql from 'mysql2/promise';
import type { NetworkConnectionProfile } from '../../src/shared/contracts';
import { mysqlDataTransferTitle } from '../../src/shared/mysqlDataTransfer';
import { uiCommandLabels } from '../../src/shared/uiCommands.zh-CN';
import { mysqlDataTransferZh as transfer } from '../../src/renderer/locales/mysqlDataTransfer.zh-CN';
import { schemaCompareZh as compare } from '../../src/renderer/locales/schemaCompare.zh-CN';
import { schemaCompareBatchZh as batchText } from '../../src/renderer/locales/schemaCompareBatch.zh-CN';
import { confirmOwnedDesktopExit, expect, page, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';

test.use({ trace: 'off', screenshot: 'off', video: 'off', preserveOnUnconfirmedExit: true });
const dialect = process.env.DBARK_TRANSFER_DIALECT, sourceArchive = process.env.DBARK_TRANSFER_SOURCE_DEPENDENCY_DATABASE;
test.skip(!dialect || !sourceArchive, '需要带独占依赖库的两套回环数据库');

test('传输和同步跨库视图时按完整依赖标识配对到现有对象', async ({}, info) => {
  test.setTimeout(115000);
  const sourceDb = process.env.DBARK_TRANSFER_DATABASE ?? '', targetDb = process.env.DBARK_TRANSFER_FK_TARGET_DATABASE ?? '';
  const password = process.env.DBARK_TRANSFER_PASSWORD ?? '';
  const ports = [process.env.DBARK_TRANSFER_SOURCE_PORT, process.env.DBARK_TRANSFER_TARGET_PORT].map(Number);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL ||
      dialect !== 'mysql' && dialect !== 'mariadb' || !/^tabrelio_js_[a-f0-9]{12}$/.test(sourceDb) || targetDb !== sourceDb + '_copy' ||
      sourceArchive !== sourceDb + '_archive' || !/^[a-f0-9]{64}$/.test(password) || ports[0] === ports[1] ||
      ports.some(port => !Number.isInteger(port) || port <= 1024 || port > 65535)) throw Error('本例只允许两套独占回环数据库');
  const connect = (port: number, database: string) => mysql.createConnection({
    host: '127.0.0.1', port, user: sourceDb, database, password, charset: 'utf8mb4_bin',
  });
  const source = await connect(ports[0], sourceDb);
  let target: Awaited<ReturnType<typeof connect>> | undefined;
  try {
    target = await connect(ports[1], targetDb);
    const archived = '`' + sourceArchive + '`.`daily_events`', destination = '`' + sourceDb + '`.`event_history`';
    const definition = '(id INT PRIMARY KEY, label VARCHAR(20)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin';
    await source.query('CREATE TABLE daily_events ' + definition);
    await source.query('INSERT INTO daily_events VALUES (1,\'当天\')');
    await source.query('CREATE TABLE ' + archived + ' ' + definition);
    await source.query('INSERT INTO ' + archived + ' VALUES (1,\'来源归档\')');
    await target.query('CREATE TABLE ' + destination + ' ' + definition);
    await target.query('INSERT INTO ' + destination + ' VALUES (1,\'目标归档\')');
    await target.query('CREATE TABLE prior_feed ' + definition);
    await target.query('INSERT INTO prior_feed VALUES (1,\'原目标定义\')');
    const literal = sourceArchive + '.daily_events';
    await source.query('CREATE VIEW combined_feed AS SELECT live_row.id, live_row.label AS current_label, archive_row.label AS archive_label, ? AS marker ' +
      'FROM daily_events AS live_row JOIN ' + archived + ' AS archive_row ON archive_row.id=live_row.id', [literal]);
    await source.query('CREATE VIEW raw_feed AS SELECT ' + archived + '.id, ' + archived + '.label FROM ' + archived);
    const archivedView = '`' + sourceArchive + '`.`archived_event_view`', targetView = '`' + sourceDb + '`.`event_history_view`';
    await source.query('CREATE VIEW ' + archivedView + ' AS SELECT id,label FROM ' + archived);
    await target.query('CREATE VIEW ' + targetView + ' AS SELECT id,label FROM ' + destination);
    await source.query('CREATE VIEW current_feed AS SELECT id,label FROM ' + archivedView + ' WHERE id=1');
    await target.query('CREATE VIEW current_feed AS SELECT id,label FROM prior_feed');
    const profile = (port: number, database: string, name: string): NetworkConnectionProfile => ({ id: '', dialect, name, group: '',
      color: '#123456', host: '127.0.0.1', port, database, user: sourceDb, password, rememberPassword: false });
    const ids = await page.evaluate(async profiles => {
      const result: string[] = [];
      for (const item of profiles) result.push((await window.dbark.invoke('connections.save', item)).id);
      return result;
    }, [profile(ports[0], sourceDb, '跨库视图来源'), profile(ports[1], targetDb, '跨库视图目标')]);
    await page.reload();
    const command = (name: string) => navigationMenuItem(page.locator('.navigation-toolbar'), { name, exact: true });
    await (await command(mysqlDataTransferTitle)).click();
    const dialog = page.getByRole('dialog', { name: mysqlDataTransferTitle, exact: true });
    await dialog.getByLabel('源端 连接', { exact: true }).selectOption(ids[0]);
    await dialog.getByLabel('目标端 连接', { exact: true }).selectOption(ids[1]);
    await dialog.getByRole('button', { name: transfer.load, exact: true }).click();
    await dialog.getByRole('checkbox', { name: 'daily_events', exact: true }).check();
    await dialog.getByRole('button', { name: transfer.loadViews, exact: true }).click();
    for (const name of ['combined_feed', 'raw_feed']) await dialog.getByRole('checkbox', { name: '视图 ' + name, exact: true }).check();
    const review = dialog.getByRole('button', { name: transfer.preview, exact: true });
    const apply = dialog.getByRole('button', { name: transfer.apply, exact: true });
    const mapDependency = async (window: typeof dialog, ref = literal, name = 'event_history') => {
      const mappings = window.getByRole('group', { name: transfer.viewMappings, exact: true });
      await expect(mappings.getByText(ref, { exact: true })).toBeVisible();
      await mappings.getByRole('textbox', { name: transfer.parentTargetLabel(transfer.viewTargetDatabase, ref), exact: true }).fill(sourceDb);
      await mappings.getByRole('textbox', { name: transfer.parentTargetLabel(transfer.viewTargetObject, ref), exact: true }).fill(name);
    };
    await review.click();
    await expect(dialog.getByText(transfer.viewMappingMissing, { exact: true })).toBeVisible();
    await expect(apply).toBeDisabled();
    await expect(dialog.locator('pre')).toHaveCount(0);
    await mapDependency(dialog);
    const ready = async () => {
      await review.click();
      await dialog.getByLabel(transfer.targetHint, { exact: true }).fill(targetDb);
      await dialog.getByRole('checkbox', { name: transfer.viewAcknowledge, exact: true }).check();
    };
    await ready();
    await dialog.getByText(transfer.sql, { exact: true }).click();
    const expectedSql = await dialog.locator('pre').innerText();
    expect(expectedSql).toContain(destination);
    expect(expectedSql).toContain(literal);
    await target.query('ALTER TABLE ' + destination + ' MODIFY label VARCHAR(30)');
    await apply.click();
    await expect(dialog.getByRole('alert')).toContainText('目标视图依赖「' + sourceDb + '.event_history」的类型或字段与来源不一致');
    expect((await target.query("SHOW TABLES LIKE 'daily_events'"))[0]).toEqual([]);
    await target.query('ALTER TABLE ' + destination + ' MODIFY label VARCHAR(20)');
    await ready();
    await apply.click();
    await expect(dialog.getByRole('status')).toContainText(transfer.completed);
    expect((await target.query('SELECT * FROM combined_feed'))[0]).toEqual([{ id: 1, current_label: '当天', archive_label: '目标归档', marker: literal }]);
    expect((await target.query('SELECT * FROM raw_feed'))[0]).toEqual([{ id: 1, label: '目标归档' }]);
    await dialog.getByRole('button', { name: transfer.close, exact: true }).click();

    await (await command(uiCommandLabels['schema-compare'])).click();
    const comparison = page.getByRole('dialog', { name: compare.title, exact: true });
    for (const [index, side] of [compare.source, compare.target].entries()) {
      await comparison.getByLabel(side + ' ' + compare.connection, { exact: true }).selectOption(ids[index]);
      await expect(comparison.getByLabel(side + ' ' + compare.database, { exact: true })).toHaveValue(index ? targetDb : sourceDb);
    }
    await comparison.getByRole('button', { name: batchText.open, exact: true }).click();
    const batch = page.getByRole('dialog', { name: batchText.title, exact: true });
    await batch.getByRole('button', { name: batchText.load, exact: true }).click();
    const differences = batch.locator('.schema-compare-catalogue-differences');
    await differences.locator('summary').click();
    await differences.getByLabel(batchText.catalogueCategory).selectOption('commonViews');
    await differences.getByRole('checkbox', { name: 'current_feed · 视图', exact: true }).check();
    await differences.getByRole('button', { name: batchText.compareViews, exact: true }).click();
    const sync = page.getByRole('dialog', { name: batchText.viewComparisonTitle, exact: true });
    const compareDefinitions = sync.getByRole('button', { name: transfer.compareViews, exact: true });
    await compareDefinitions.click();
    await expect(sync.getByText(transfer.viewMappingMissing, { exact: true })).toBeVisible();
    const archiveViewName = sourceArchive + '.archived_event_view';
    await mapDependency(sync, archiveViewName);
    await compareDefinitions.click();
    await expect(sync.getByRole('alert')).toContainText('目标视图依赖「' + sourceDb + '.event_history」的类型或字段与来源不一致');
    expect((await target.query('SELECT * FROM current_feed'))[0]).toEqual([{ id: 1, label: '原目标定义' }]);
    await mapDependency(sync, archiveViewName, 'event_history_view');
    await compareDefinitions.click();
    await sync.getByText('current_feed · ' + transfer.changedView, { exact: true }).click();
    expect((await sync.locator('pre:visible').allTextContents())[1]).toContain(targetView);
    await sync.getByLabel(transfer.targetHint, { exact: true }).fill(targetDb);
    await sync.getByRole('checkbox', { name: transfer.viewSyncAcknowledge, exact: true }).check();
    await sync.getByRole('button', { name: transfer.applyViews, exact: true }).click();
    await expect(sync.getByRole('status')).toContainText(transfer.viewsUpdated);
    expect((await target.query('SELECT * FROM current_feed'))[0]).toEqual([{ id: 1, label: '目标归档' }]);
    expect((await source.query('SELECT * FROM ' + archived))[0]).toEqual([{ id: 1, label: '来源归档' }]);
    await compareDefinitions.click();
    await expect(sync.getByText('current_feed · ' + transfer.sameView, { exact: true })).toBeVisible();
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) { retainOwnedDesktopResources(info); throw error; }
  finally { await target?.end(); await source.end(); }
});
