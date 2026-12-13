import mysql, { type RowDataPacket } from 'mysql2/promise';
import type { NetworkConnectionProfile } from '../../src/shared/contracts';
import { uiCommandLabels } from '../../src/shared/uiCommands.zh-CN';
import { schemaCompareZh as text } from '../../src/renderer/locales/schemaCompare.zh-CN';
import { schemaCompareBatchZh as batchText } from '../../src/renderer/locales/schemaCompareBatch.zh-CN';
import { confirmOwnedDesktopExit, expect, page, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';

test.use({ trace: 'off', screenshot: 'off', video: 'off', preserveOnUnconfirmedExit: true });
test.skip(!process.env.DBARK_TRANSFER_DIALECT, '需要两套独占回环数据库');

test('跨库结构同步按显式名称配对重绑外键，先核对实际父键再提交', async ({}, info) => {
  test.setTimeout(90000);
  const sourceDb = process.env.DBARK_TRANSFER_DATABASE ?? '', targetDb = process.env.DBARK_TRANSFER_FK_TARGET_DATABASE ?? '';
  const password = process.env.DBARK_TRANSFER_PASSWORD ?? '';
  const sourceDialect = process.env.DBARK_TRANSFER_DIALECT, targetDialect = process.env.DBARK_TRANSFER_TARGET_DIALECT ?? sourceDialect;
  const [sourcePort, targetPort] = [process.env.DBARK_TRANSFER_SOURCE_PORT, process.env.DBARK_TRANSFER_TARGET_PORT].map(Number);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL ||
      sourceDialect !== 'mysql' && sourceDialect !== 'mariadb' || targetDialect !== 'mysql' && targetDialect !== 'mariadb' ||
      !/^tabrelio_js_[a-f0-9]{12}$/.test(sourceDb) || targetDb !== sourceDb + '_copy' || !/^[a-f0-9]{64}$/.test(password) ||
      sourcePort === targetPort || [sourcePort, targetPort].some(port => !Number.isInteger(port) || port <= 1024 || port > 65535))
    throw Error('本例只允许两套独占回环数据库');
  const connect = (port: number, database: string) => mysql.createConnection({ host: '127.0.0.1', port, database, user: sourceDb, password, charset: 'utf8mb4_bin' });
  const source = await connect(sourcePort, sourceDb);
  let target: Awaited<ReturnType<typeof connect>> | undefined;
  try {
    target = await connect(targetPort, targetDb);
    await source.query('CREATE TABLE inventory_live (id INT PRIMARY KEY, code INT NOT NULL, UNIQUE KEY uq_ref (code)) ENGINE=InnoDB');
    await source.query('INSERT INTO inventory_live VALUES (1,7)');
    await source.query('CREATE TABLE invoices_live (id INT PRIMARY KEY, pid INT, KEY ix_pid (pid), CONSTRAINT fk_invoices_ref ' +
      'FOREIGN KEY (pid) REFERENCES inventory_live(code) ON UPDATE CASCADE ON DELETE SET NULL) ENGINE=InnoDB');
    await source.query('CREATE TABLE marker (id INT PRIMARY KEY, ready INT DEFAULT 31) ENGINE=InnoDB');
    const extraFields = Array.from({ length: 28 }, (_, index) => `flag_${String(index).padStart(2, '0')} INT`).join(', ');
    await source.query(`CREATE TABLE mark_many (id INT PRIMARY KEY, ${extraFields}) ENGINE=InnoDB`);
    await source.query('INSERT INTO invoices_live VALUES (1,7)');
    await target.query('CREATE TABLE inventory_archive (id INT PRIMARY KEY, code INT NOT NULL) ENGINE=InnoDB');
    for (const table of ['prior_parent', 'inventory_live'])
      await target.query('CREATE TABLE ?? (id INT PRIMARY KEY, code INT NOT NULL, UNIQUE KEY uq_ref (code)) ENGINE=InnoDB', [table]);
    await target.query('INSERT INTO inventory_archive VALUES (1,7)');
    await target.query('INSERT INTO prior_parent VALUES (1,7)');
    await target.query('INSERT INTO inventory_live VALUES (1,99)');
    await target.query('CREATE TABLE invoices_copy (id INT PRIMARY KEY, pid INT, KEY ix_pid (pid), CONSTRAINT fk_invoices_ref ' +
      'FOREIGN KEY (pid) REFERENCES prior_parent(code)) ENGINE=InnoDB');
    await target.query('INSERT INTO invoices_copy VALUES (2,7)');
    await target.query('CREATE TABLE marker (id INT PRIMARY KEY, kept VARCHAR(20)) ENGINE=InnoDB');
    await target.query("INSERT INTO marker VALUES (8,'目标原值')");
    await target.query('CREATE TABLE mark_many (id INT PRIMARY KEY) ENGINE=InnoDB');
    await target.query('INSERT INTO mark_many VALUES (12)');

    const profile = (port: number, database: string, dialect: 'mysql' | 'mariadb', name: string): NetworkConnectionProfile => ({
      id: '', dialect, name, group: '', color: '#123456', host: '127.0.0.1', port, database, user: sourceDb, password, rememberPassword: false,
    });
    const ids = await page.evaluate(async profiles => {
      const saved: string[] = [];
      for (const item of profiles) saved.push((await window.dbark.invoke('connections.save', item)).id);
      return saved;
    }, [profile(sourcePort, sourceDb, sourceDialect, '外键配对来源'), profile(targetPort, targetDb, targetDialect, '外键配对目标')]);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: uiCommandLabels['schema-compare'], exact: true })).click();
    await page.getByRole('dialog', { name: text.title, exact: true }).getByRole('button', { name: batchText.open, exact: true }).click();
    const batch = page.getByRole('dialog', { name: batchText.title, exact: true });
    await batch.getByLabel(batchText.source + ' ' + text.connection, { exact: true }).selectOption(ids[0]);
    await batch.getByLabel(batchText.target + ' ' + text.connection, { exact: true }).selectOption(ids[1]);
    await batch.getByRole('button', { name: batchText.load, exact: true }).click();
    for (const [left, right] of [['marker', 'marker'], ['invoices_live', 'invoices_copy'], ['inventory_live', 'inventory_archive'], ['mark_many', 'mark_many']]) {
      await batch.getByLabel(batchText.sourceTable, { exact: true }).selectOption(left);
      await batch.getByLabel(batchText.targetTable, { exact: true }).selectOption(right);
      await batch.getByRole('button', { name: batchText.add, exact: true }).click();
    }
    const rows = batch.getByRole('table', { name: batchText.title, exact: true }).locator('tbody tr');
    await rows.nth(1).getByRole('button', { name: batchText.inspect, exact: true }).click();
    const single = page.getByRole('dialog', { name: text.title, exact: true });
    await single.getByRole('button', { name: text.start, exact: true }).click();
    await single.getByRole('checkbox', { name: '选择 外键 fk_invoices_ref', exact: true }).check();
    await single.getByRole('button', { name: text.preview, exact: true }).click();
    await expect(single.getByRole('textbox', { name: text.sql, exact: true })).toHaveValue(new RegExp('REFERENCES `' + targetDb + '`.`inventory_archive`'));
    await single.getByRole('button', { name: batchText.back, exact: true }).click();

    const run = () => batch.getByRole('button', { name: batchText.run, exact: true }).click();
    const select = async (left: string, right: string, category: keyof typeof text.categories, name: string) => {
      const review = batch.getByRole('region', { name: batchText.reviewLabel(left, right), exact: true });
      await review.getByRole('button', { name: batchText.reviewLabel(left, right) + ' · ' + batchText.reviewSelected(0), exact: true }).click();
      await review.getByRole('checkbox', { name: '选择 ' + text.categories[category] + ' ' + name, exact: true }).check();
    };
    const list = batch.getByRole('group', { name: batchText.batchTitle, exact: true });
    const preview = () => list.getByRole('button', { name: batchText.batchPlan, exact: true }).click();
    const apply = async () => {
      await list.getByLabel(batchText.batchConfirm, { exact: true }).fill(targetDb);
      await list.getByRole('checkbox', { name: batchText.batchRisk, exact: true }).check();
      await list.getByRole('button', { name: batchText.batchApply, exact: true }).click();
    };
    const receipt = batch.getByRole('region', { name: batchText.batchReceipt, exact: true });
    const foreignParent = async () => (await target!.query<RowDataPacket[]>(
      'SELECT REFERENCED_TABLE_SCHEMA AS db, REFERENCED_TABLE_NAME AS parent FROM information_schema.KEY_COLUMN_USAGE ' +
      'WHERE TABLE_SCHEMA=? AND TABLE_NAME=? AND CONSTRAINT_NAME=?', [targetDb, 'invoices_copy', 'fk_invoices_ref']))[0];
    const reviews = batch.getByRole('region', { name: batchText.reviewTitle, exact: true });
    const search = reviews.getByLabel(batchText.reviewSearch, { exact: true });
    const category = reviews.getByLabel(batchText.reviewCategory, { exact: true });
    const choose = reviews.getByRole('button', { name: batchText.selectFilteredReviews, exact: true });
    const clear = reviews.getByRole('button', { name: batchText.clearFilteredReviews, exact: true });
    const include = reviews.getByRole('checkbox', { name: batchText.reviewIncludeTargetOnly, exact: true });
    const tableReview = (name: string) => reviews.getByRole('region', { name: batchText.reviewLabel(name, name), exact: true });

    await run();
    await expect(batch.getByRole('status')).toContainText(batchText.finished);
    await search.fill('MARK');
    await category.selectOption('columns');
    await choose.click();
    await expect(reviews.getByText(batchText.filteredReviewSelected(29), { exact: true })).toBeVisible();
    const more = tableReview('mark_many'), marker = tableReview('marker');
    await more.getByRole('button', { name: batchText.reviewLabel('mark_many', 'mark_many') + ' · ' + batchText.reviewSelected(28), exact: true }).click();
    await expect(more.getByRole('checkbox', { name: '选择 字段 flag_27', exact: true })).toBeChecked();
    await search.fill('mark_many');
    await clear.click();
    await expect(more.getByRole('checkbox', { name: '选择 字段 flag_27', exact: true })).not.toBeChecked();
    await expect(marker).toHaveCount(0);
    await search.fill('marker');
    await marker.getByRole('button', { name: batchText.reviewLabel('marker', 'marker') + ' · ' + batchText.reviewSelected(1), exact: true }).click();
    const kept = marker.getByRole('checkbox', { name: '选择 字段 kept', exact: true });
    await expect(marker.getByRole('checkbox', { name: '选择 字段 ready', exact: true })).toBeChecked();
    await expect(kept).not.toBeChecked();
    await include.check();
    await choose.click();
    await expect(kept).toBeChecked();
    await clear.click();
    await include.uncheck();
    await choose.click();
    await expect(kept).not.toBeChecked();
    await search.fill('');
    await select('invoices_live', 'invoices_copy', 'foreignKeys', 'fk_invoices_ref');
    await preview();
    await expect(list.locator('pre').nth(1)).toContainText('REFERENCES `' + targetDb + '`.`inventory_archive`');
    await apply();
    await expect(receipt).toContainText('缺少完整支持索引');
    await expect(receipt.getByText(batchText['not-sent'], { exact: false })).toHaveCount(2);
    expect((await target.query('SELECT * FROM marker'))[0]).toEqual([{ id: 8, kept: '目标原值' }]);
    expect(await foreignParent()).toEqual([{ db: targetDb, parent: 'prior_parent' }]);

    await run();
    await expect(batch.getByRole('status')).toContainText(batchText.finished);
    await search.fill('invoices_copy');
    await category.selectOption('foreignKeys');
    await choose.click();
    await search.fill('inventory_archive');
    await category.selectOption('indexes');
    await choose.click();
    await preview();
    await expect(list).toContainText(batchText.dependency('inventory_archive', 'invoices_copy', 'fk_invoices_ref'));
    await expect(list.locator('pre')).toHaveText([/ADD UNIQUE KEY `uq_ref`/, /REFERENCES .*`inventory_archive`/]);
    await apply();
    await expect(receipt).toContainText(batchText.batchDone);
    expect(await foreignParent()).toEqual([{ db: targetDb, parent: 'inventory_archive' }]);
    await target.query('UPDATE inventory_archive SET code=14 WHERE id=1');
    expect((await target.query('SELECT * FROM invoices_copy'))[0]).toEqual([{ id: 2, pid: 14 }]);
    expect((await target.query('SELECT * FROM inventory_live'))[0]).toEqual([{ id: 1, code: 99 }]);
    expect((await target.query('SELECT * FROM prior_parent'))[0]).toEqual([{ id: 1, code: 7 }]);
    expect((await target.query('SELECT * FROM mark_many'))[0]).toEqual([{ id: 12 }]);
    expect((await source.query('SELECT * FROM invoices_live'))[0]).toEqual([{ id: 1, pid: 7 }]);

    await run();
    await expect(rows.nth(1)).toContainText(batchText.same);
    await expect(rows.nth(2)).toContainText(batchText.same);
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) { retainOwnedDesktopResources(info); throw error; }
  finally { await target?.end(); await source.end(); }
});
