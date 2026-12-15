import mysql from 'mysql2/promise';
import type { NetworkConnectionProfile } from '../../src/shared/contracts';
import { uiCommandLabels } from '../../src/shared/uiCommands.zh-CN';
import { mysqlDataTransferZh as transfer } from '../../src/renderer/locales/mysqlDataTransfer.zh-CN';
import { schemaCompareZh as structure } from '../../src/renderer/locales/schemaCompare.zh-CN';
import { mysqlSchemaCompareBatchProfilesZh as profileText, schemaCompareBatchZh as batchText } from '../../src/renderer/locales/schemaCompareBatch.zh-CN';
import { zh } from '../../src/renderer/locales/zh-CN';
import { confirmOwnedDesktopExit, expect, page, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';

test.use({ trace: 'off', screenshot: 'off', video: 'off', preserveOnUnconfirmedExit: true });
test.skip(!process.env.DBARK_TRANSFER_DIALECT, '需要两套独占回环数据库');

test('结构比较递归补选缺表、视图和触发器依赖，保留异名配对与数据筛选', async ({}, info) => {
  test.setTimeout(90000);
  const [sourcePort, targetPort] = [process.env.DBARK_TRANSFER_SOURCE_PORT, process.env.DBARK_TRANSFER_TARGET_PORT].map(Number);
  const sourceDb = process.env.DBARK_TRANSFER_DATABASE ?? '', targetDb = process.env.DBARK_TRANSFER_FK_TARGET_DATABASE ?? '';
  const sourceDialect = process.env.DBARK_TRANSFER_DIALECT, targetDialect = process.env.DBARK_TRANSFER_TARGET_DIALECT;
  const password = process.env.DBARK_TRANSFER_PASSWORD ?? '';
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL || process.env.DBARK_USER_DATA ||
      sourceDialect !== 'mysql' && sourceDialect !== 'mariadb' || targetDialect !== 'mysql' && targetDialect !== 'mariadb' ||
      !/^tabrelio_js_[a-f0-9]{12}$/.test(sourceDb) || targetDb !== sourceDb + '_copy' || !/^[a-f0-9]{64}$/.test(password) ||
      sourcePort === targetPort || [sourcePort, targetPort].some(port => !Number.isInteger(port) || port <= 1024 || port > 65535))
    throw Error('本例只允许两套独占回环数据库');
  const connect = (port: number, database: string) => mysql.createConnection({ host: '127.0.0.1', port, database, user: sourceDb, password, charset: 'utf8mb4_bin' });
  const source = await connect(sourcePort, sourceDb);
  let target: Awaited<ReturnType<typeof connect>> | undefined;
  try {
    target = await connect(targetPort, targetDb);
    // 统一触发器保存的库排序规则，避免同批跨系列排序规则用例留下的库默认值影响本例。
    await source.query('ALTER DATABASE ?? DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin', [sourceDb]);
    await target.query('ALTER DATABASE ?? DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin', [targetDb]);
    await source.query('CREATE TABLE owners_live (id INT PRIMARY KEY) ENGINE=InnoDB');
    await source.query('INSERT INTO owners_live VALUES (7),(99)');
    await source.query('CREATE TABLE orders_missing (id INT PRIMARY KEY, owner_id INT NOT NULL, payload VARBINARY(8), ' +
      'CONSTRAINT fk_orders_owner FOREIGN KEY (owner_id) REFERENCES owners_live(id)) ENGINE=InnoDB');
    await source.query("INSERT INTO orders_missing VALUES (1,7,X'00FF'),(2,99,X'20')");
    await source.query('CREATE TABLE orders_audit (id INT PRIMARY KEY) ENGINE=InnoDB');
    await source.query('INSERT INTO orders_audit VALUES (42)');
    await source.query('CREATE TABLE audit_totals (id INT PRIMARY KEY) ENGINE=InnoDB');
    await source.query('CREATE TRIGGER capture_order AFTER INSERT ON orders_missing FOR EACH ROW INSERT INTO orders_audit VALUES (NEW.id)');
    await source.query('CREATE TRIGGER count_audit AFTER INSERT ON orders_audit FOR EACH ROW INSERT INTO audit_totals VALUES (NEW.id)');
    await source.query('CREATE VIEW orders_report AS SELECT id, owner_id FROM orders_missing');
    await source.query('CREATE VIEW owners_report AS SELECT id FROM owners_live');
    await source.query('CREATE VIEW orders_feed AS SELECT r.id, r.owner_id FROM orders_report r JOIN owners_report o ON o.id = r.owner_id');
    await target.query('CREATE TABLE owners_archive (id INT PRIMARY KEY) ENGINE=InnoDB');
    await target.query('INSERT INTO owners_archive VALUES (7)');
    await target.query('CREATE VIEW owners_report_archive AS SELECT id FROM owners_archive');
    // 同名表故意保留不同的父键，误用同名表时会造成写入失败。
    await target.query('CREATE TABLE owners_live (id INT PRIMARY KEY) ENGINE=InnoDB');
    await target.query('INSERT INTO owners_live VALUES (99)');
    await target.query('CREATE TABLE audit_totals_archive (id INT PRIMARY KEY) ENGINE=InnoDB');
    await target.query('CREATE TABLE audit_totals (id INT PRIMARY KEY) ENGINE=InnoDB');
    await target.query('INSERT INTO audit_totals VALUES (99)');
    await target.query('CREATE VIEW orders_missing AS SELECT 123 AS id');
    for (const name of ['bulk_probe_first', 'bulk_probe_second']) {
      await source.query(`CREATE VIEW ${name} AS SELECT 1 AS id`);
      await target.query(`CREATE VIEW ${name} AS SELECT 1 AS id`);
    }

    const profile = (port: number, database: string, dialect: 'mysql' | 'mariadb', name: string): NetworkConnectionProfile => ({
      id: '', dialect, name, group: '', color: '#123456', host: '127.0.0.1', port, database, user: sourceDb, password, rememberPassword: false,
    });
    const ids = await page.evaluate(async profiles => {
      const saved: string[] = [];
      for (const item of profiles) saved.push((await window.dbark.invoke('connections.save', item)).id);
      return saved;
    }, [profile(sourcePort, sourceDb, sourceDialect, '补建来源'), profile(targetPort, targetDb, targetDialect, '补建目标')]);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: uiCommandLabels['schema-compare'], exact: true })).click();
    await page.getByRole('dialog', { name: structure.title, exact: true }).getByRole('button', { name: batchText.open, exact: true }).click();
    const batch = page.getByRole('dialog', { name: batchText.title, exact: true });
    await batch.getByLabel(batchText.source + ' ' + structure.connection, { exact: true }).selectOption(ids[0]);
    await batch.getByLabel(batchText.target + ' ' + structure.connection, { exact: true }).selectOption(ids[1]);
    await batch.getByRole('button', { name: batchText.load, exact: true }).click();
    await batch.getByLabel(batchText.sourceTable, { exact: true }).selectOption('owners_live');
    await batch.getByLabel(batchText.targetTable, { exact: true }).selectOption('owners_archive');
    await batch.getByRole('button', { name: batchText.add, exact: true }).click();
    await batch.getByLabel(batchText.sourceTable, { exact: true }).selectOption('audit_totals');
    await batch.getByLabel(batchText.targetTable, { exact: true }).selectOption('audit_totals_archive');
    await batch.getByRole('button', { name: batchText.add, exact: true }).click();
    const catalogue = batch.locator('.schema-compare-catalogue-differences');
    await catalogue.locator('summary').click();
    await catalogue.getByLabel(batchText.catalogueCategory).selectOption('viewPairs');
    await catalogue.getByRole('checkbox', { name: 'owners_report · 视图', exact: true }).check();
    await catalogue.getByRole('button', { name: batchText.pairView('owners_report'), exact: true }).click();
    await catalogue.getByLabel(batchText.viewTarget('owners_report'), { exact: true }).selectOption('owners_report_archive');
    const filter = catalogue.getByLabel(batchText.filterDifferences, { exact: true });
    await filter.fill('bulk_probe_');
    await catalogue.getByRole('button', { name: batchText.pairFilteredViews, exact: true }).click();
    for (const name of ['bulk_probe_first', 'bulk_probe_second']) {
      await expect(catalogue.getByRole('checkbox', { name: name + ' · 视图', exact: true })).toBeChecked();
      await expect(catalogue.getByRole('button', { name: batchText.pairView(name), exact: true })).toHaveText(name);
    }
    await catalogue.getByRole('button', { name: batchText.clearFilteredObjects, exact: true }).click();
    await filter.fill('');
    await expect(catalogue.getByRole('button', { name: batchText.pairView('owners_report'), exact: true })).toHaveText('owners_report_archive');
    await catalogue.getByLabel(batchText.catalogueCategory).selectOption('sourceOnly');
    await filter.fill('orders_');
    await catalogue.getByRole('button', { name: batchText.selectFilteredCreations, exact: true }).click();
    for (const name of ['orders_audit', 'orders_report', 'orders_feed'])
      await expect(catalogue.getByLabel(batchText.creationTarget(name), { exact: true })).toHaveValue(name);
    await expect(catalogue.getByLabel(batchText.creationTarget('orders_missing'), { exact: true })).toHaveCount(0);
    for (const name of ['orders_audit', 'orders_report'])
      await catalogue.getByRole('button', { name: batchText.removeCreation(name), exact: true }).click();
    await filter.fill('');
    const includeTriggers = catalogue.getByRole('checkbox', { name: transfer.includeTriggers, exact: true });
    await includeTriggers.check();
    await catalogue.getByRole('button', { name: batchText.includeDependencies, exact: true }).click();
    await expect(batch.getByRole('status')).toContainText(batchText.dependenciesAdded(3));
    await expect(batch.getByRole('status')).toContainText(batchText.dependencyTargetsRequired(1));
    await expect(catalogue.getByLabel(batchText.creationTarget('owners_report'), { exact: true })).toHaveCount(0);
    await expect(catalogue.getByLabel(batchText.creationTarget('orders_missing'), { exact: true })).toHaveValue('');
    await expect(catalogue.getByRole('button', { name: batchText.createObjects, exact: true })).toBeDisabled();
    await catalogue.getByLabel(batchText.creationTarget('orders_missing'), { exact: true }).fill('orders_archive');
    await catalogue.getByLabel(batchText.creationTarget('orders_report'), { exact: true }).fill('orders_report_archive');
    await catalogue.getByLabel(batchText.creationTarget('orders_audit'), { exact: true }).fill('orders_audit_archive');

    const profiles = batch.locator('details').filter({ has: page.locator('summary').filter({ hasText: profileText.title }) });
    await profiles.locator('summary').click();
    await profiles.getByLabel(profileText.name, { exact: true }).fill('异名补建订单');
    await profiles.getByRole('button', { name: profileText.add, exact: true }).click();
    await expect(profiles.getByLabel(profileText.select, { exact: true })).toHaveValue('异名补建订单');
    await catalogue.getByRole('button', { name: batchText.removeCreation('orders_missing'), exact: true }).click();
    const loadProfile = profiles.getByRole('button', { name: profileText.apply, exact: true });
    await target.query('CREATE VIEW orders_archive AS SELECT 456 AS id');
    await loadProfile.click();
    await expect(profiles.getByRole('alert')).toContainText(batchText.creationTargetUnavailable('orders_archive'));
    await expect(catalogue.getByLabel(batchText.creationTarget('orders_missing'), { exact: true })).toHaveCount(0);
    await expect(catalogue.getByLabel(batchText.creationTarget('orders_report'), { exact: true })).toHaveValue('orders_report_archive');
    await target.query('DROP VIEW orders_archive');
    await loadProfile.click();
    await expect(profiles).toContainText(profileText.applied);
    await catalogue.locator('summary').click();
    await catalogue.getByLabel(batchText.catalogueCategory).selectOption('sourceOnly');
    await expect(catalogue.getByLabel(batchText.creationTarget('orders_missing'), { exact: true })).toHaveValue('orders_archive');
    await expect(includeTriggers).toBeChecked();
    await catalogue.getByRole('button', { name: batchText.createObjects, exact: true }).click();

    const dialog = page.getByRole('dialog', { name: batchText.createObjectsTitle, exact: true });
    await expect(dialog.or(batch.getByRole('alert')).first()).toBeVisible();
    await expect(batch.getByRole('alert')).toHaveCount(0);
    const mode = dialog.getByRole('combobox', { name: transfer.mode, exact: true });
    const preview = dialog.getByRole('button', { name: transfer.preview, exact: true });
    const previewError = dialog.getByRole('alert');
    const migrationSql = dialog.getByText(transfer.sql, { exact: true });
    const confirm = dialog.getByRole('textbox', { name: transfer.targetHint, exact: true });
    const acknowledge = dialog.getByRole('checkbox', { name: transfer.viewAcknowledge, exact: true });
    const apply = dialog.getByRole('button', { name: transfer.apply, exact: true });
    await expect(dialog.getByLabel('源端 连接', { exact: true })).toHaveCount(0);
    await expect(dialog.getByLabel('目标端 连接', { exact: true })).toHaveCount(0);
    await expect(mode).toHaveValue('schema');
    await expect(dialog.getByLabel(transfer.tableModeFor('orders_missing'), { exact: true })).toHaveValue('');
    await expect(dialog.getByRole('checkbox', { name: transfer.includeTriggers, exact: true })).toBeChecked();
    await expect(dialog.getByLabel(transfer.parentTargetLabel(transfer.triggerTargetTable, sourceDb + '.audit_totals'), { exact: true }))
      .toHaveValue('audit_totals_archive');
    await dialog.getByRole('button', { name: transfer.loadParents, exact: true }).click();
    await expect(dialog.getByLabel(transfer.parentTargetLabel(transfer.targetParentTable, sourceDb + '.owners_live'), { exact: true }))
      .toHaveAttribute('placeholder', 'owners_archive');
    await preview.click();
    await expect(migrationSql.or(previewError).first()).toBeVisible();
    if (await previewError.count()) throw Error(await previewError.innerText());
    await migrationSql.click();
    await expect(dialog.locator('details').filter({ has: page.getByText(transfer.sql, { exact: true }) }).locator('pre'))
      .toContainText(/REFERENCES .*`owners_archive`/);
    const triggerSql = dialog.getByText(transfer.triggerSteps, { exact: true });
    await triggerSql.click();
    const triggerStatements = dialog.locator('details').filter({ has: page.getByText(transfer.triggerSteps, { exact: true }) }).locator('pre');
    await expect(triggerStatements.filter({ hasText: 'count_audit' })).toContainText(/INSERT INTO .*`audit_totals_archive`/);
    await expect(triggerStatements.filter({ hasText: 'capture_order' })).toContainText(/INSERT INTO .*`orders_audit_archive`/);
    await expect(dialog.getByRole('region', { name: transfer.pairedViewDependencies, exact: true }))
      .toContainText(transfer.tablePair('owners_report', 'owners_report_archive'));
    await confirm.fill(targetDb);
    await acknowledge.check();
    await expect(apply).toBeEnabled();
    await mode.selectOption('all');
    await expect(confirm).toHaveCount(0);
    await expect(apply).toBeDisabled();
    const auditMode = dialog.getByLabel(transfer.tableModeFor('orders_audit'), { exact: true });
    await expect(auditMode.getByRole('option')).toHaveCount(3);
    await auditMode.selectOption('schema');

    const filters = dialog.locator('details').filter({ has: page.getByText(transfer.sourceFilters, { exact: true }) });
    await filters.locator('summary').click();
    await filters.getByRole('button', { name: transfer.readFilterFields, exact: true }).click();
    await filters.getByLabel(zh.table.text009, { exact: true }).selectOption('id');
    await filters.getByLabel(zh.table.filterOperatorLabel, { exact: true }).selectOption('=');
    await filters.getByLabel(zh.table.text011, { exact: true }).fill('1');
    await filters.getByRole('button', { name: zh.table.text013, exact: true }).click();
    await preview.click();
    const sourceScope = dialog.getByRole('region', { name: transfer.sourceSelection, exact: true });
    await expect(sourceScope).toContainText(transfer.sourceRowCount(transfer.tablePair('orders_missing', 'orders_archive'), 1));
    await expect(sourceScope).not.toContainText('orders_audit');
    await expect(confirm).toHaveValue('');
    await expect(acknowledge).not.toBeChecked();
    expect((await target.query("SHOW TABLES LIKE 'orders_archive'"))[0]).toEqual([]);
    await confirm.fill(targetDb);
    await acknowledge.check();
    await target.query('DROP VIEW owners_report_archive');
    await target.query('CREATE TABLE owners_report_archive (id INT PRIMARY KEY) ENGINE=InnoDB');
    await apply.click();
    await expect(previewError).toContainText('目标视图依赖「owners_report_archive」的类型或字段与来源不一致');
    expect((await target.query("SHOW TABLES LIKE 'orders_archive'"))[0]).toEqual([]);
    await target.query('DROP TABLE owners_report_archive');
    await target.query('CREATE VIEW owners_report_archive AS SELECT id FROM owners_archive');
    await preview.click();
    await confirm.fill(targetDb);
    await acknowledge.check();
    await apply.click();
    const completed = dialog.getByText(transfer.completed, { exact: true });
    await expect.poll(async () => await completed.isVisible() ? transfer.completed : (await previewError.allTextContents()).join('；'),
      { timeout: 15000 }).toBe(transfer.completed);

    expect((await target.query('SELECT id, owner_id AS owner, HEX(payload) AS payload FROM orders_archive'))[0])
      .toEqual([{ id: 1, owner: 7, payload: '00FF' }]);
    expect((await target.query('SELECT REFERENCED_TABLE_SCHEMA AS db, REFERENCED_TABLE_NAME AS parent ' +
      'FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA=? AND TABLE_NAME=? AND CONSTRAINT_NAME=?',
    [targetDb, 'orders_archive', 'fk_orders_owner']))[0]).toEqual([{ db: targetDb, parent: 'owners_archive' }]);
    expect((await target.query('SELECT * FROM orders_report_archive'))[0]).toEqual([{ id: 1, owner_id: 7 }]);
    expect((await target.query('SELECT * FROM orders_feed'))[0]).toEqual([{ id: 1, owner_id: 7 }]);
    expect((await target.query('SELECT id FROM orders_missing'))[0]).toEqual([{ id: 123 }]);
    expect((await target.query('SELECT id FROM owners_live'))[0]).toEqual([{ id: 99 }]);
    expect((await target.query('SELECT id FROM owners_archive'))[0]).toEqual([{ id: 7 }]);
    expect((await source.query('SELECT id FROM orders_missing ORDER BY id'))[0]).toEqual([{ id: 1 }, { id: 2 }]);
    expect((await source.query('SELECT id FROM orders_audit'))[0]).toEqual([{ id: 42 }]);
    expect((await target.query('SELECT id FROM orders_audit_archive'))[0]).toEqual([]);
    expect((await target.query('SELECT id FROM audit_totals_archive'))[0]).toEqual([]);
    await target.query("INSERT INTO orders_archive VALUES (3,7,X'22')");
    expect((await target.query('SELECT id FROM orders_audit_archive'))[0]).toEqual([{ id: 3 }]);
    expect((await target.query('SELECT id FROM audit_totals_archive'))[0]).toEqual([{ id: 3 }]);
    expect((await target.query('SELECT id FROM audit_totals'))[0]).toEqual([{ id: 99 }]);
    await dialog.getByRole('button', { name: batchText.back, exact: true }).click();
    await expect(batch.getByRole('status')).toHaveText(batchText.creationsPaired);
    await batch.getByRole('button', { name: batchText.load, exact: true }).click();
    await expect(batch.getByRole('row').filter({ hasText: 'orders_missing' })).toContainText('orders_archive');
    await catalogue.locator('summary').click();
    await expect(catalogue.getByRole('button', { name: batchText.pairView('orders_report'), exact: true })).toHaveText('orders_report_archive');
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) { retainOwnedDesktopResources(info); throw error; }
  finally { await target?.end(); await source.end(); }
});
