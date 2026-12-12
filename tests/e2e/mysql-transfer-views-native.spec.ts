import mysql, { type RowDataPacket } from 'mysql2/promise';
import type { NetworkConnectionProfile } from '../../src/shared/contracts';
import { mysqlDataTransferTitle } from '../../src/shared/mysqlDataTransfer';
import { uiCommandLabels } from '../../src/shared/uiCommands.zh-CN';
import { mysqlDataTransferZh as transfer } from '../../src/renderer/locales/mysqlDataTransfer.zh-CN';
import { schemaCompareZh as compare } from '../../src/renderer/locales/schemaCompare.zh-CN';
import { mysqlSchemaCompareBatchProfilesZh as profileText, schemaCompareBatchZh as batchText } from '../../src/renderer/locales/schemaCompareBatch.zh-CN';
import { confirmOwnedDesktopExit, expect, page, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';

test.use({ trace: 'off', screenshot: 'off', video: 'off', preserveOnUnconfirmedExit: true });
const dialect = process.env.DBARK_TRANSFER_DIALECT;
test.skip(!dialect, '需要两套独占回环数据库');

test('跨库传输和同步视图，并复用多表结构比较方案', async ({}, info) => {
  test.setTimeout(115000);
  const sourceDb = process.env.DBARK_TRANSFER_DATABASE ?? '', targetDb = process.env.DBARK_TRANSFER_FK_TARGET_DATABASE ?? '';
  const password = process.env.DBARK_TRANSFER_PASSWORD ?? '';
  const ports = [process.env.DBARK_TRANSFER_SOURCE_PORT, process.env.DBARK_TRANSFER_TARGET_PORT].map(Number);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL ||
      dialect !== 'mysql' && dialect !== 'mariadb' || !/^tabrelio_js_[a-f0-9]{12}$/.test(sourceDb) || targetDb !== sourceDb + '_copy' ||
      !/^[a-f0-9]{64}$/.test(password) || ports[0] === ports[1] || ports.some(port => !Number.isInteger(port) || port <= 1024 || port > 65535))
    throw Error('本例只允许两套独占回环数据库');
  const connect = (port: number, database: string) => mysql.createConnection({ host: '127.0.0.1', port, user: sourceDb, database, password, charset: 'utf8mb4_bin' });
  const source = await connect(ports[0], sourceDb);
  let target: Awaited<ReturnType<typeof connect>> | undefined;
  try {
    target = await connect(ports[1], targetDb);
    const base = '(id INT PRIMARY KEY, label VARCHAR(60)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin';
    await source.query('CREATE TABLE ledger ' + base);
    await source.query("INSERT INTO ledger VALUES (1,'甲🚢 '),(2,'乙'),(-1,'隐藏')");
    await source.query('CREATE ALGORITHM=MERGE SQL SECURITY INVOKER VIEW detail AS SELECT ledger.id, ledger.label FROM ledger WHERE id > 0 WITH LOCAL CHECK OPTION');
    const label = `${sourceDb}.ledger 是原文字面量`;
    await source.query('CREATE VIEW overview AS SELECT q.id, q.label, ? AS marker FROM detail AS q WHERE q.id = 1', [label]);
    for (const connection of [source, target]) await connection.query('CREATE TABLE compatible ' + base);
    await target.query("INSERT INTO compatible VALUES (1,'目标原有记录')");
    await source.query('CREATE VIEW only_structure AS SELECT id, label FROM compatible');
    await source.query('CREATE ALGORITHM=MERGE SQL SECURITY INVOKER VIEW shared_feed AS SELECT id,label,CHAR_LENGTH(label) AS label_length FROM compatible WHERE id = 1');
    await target.query('CREATE VIEW shared_feed AS SELECT id,label FROM compatible WHERE id = 2');
    for (const connection of [source, target]) await connection.query('CREATE VIEW consumer AS SELECT id,label FROM shared_feed');
    await source.query('CREATE VIEW incompatible AS SELECT id FROM compatible');
    await target.query('CREATE VIEW incompatible AS SELECT id,label FROM compatible');
    await source.query('CREATE VIEW base_publish AS SELECT id,label FROM compatible WHERE id=1');
    await source.query('CREATE VIEW report_publish AS SELECT base_publish.id,base_publish.label FROM base_publish');
    for (const name of ['base_archive', 'report_archive'])
      await target.query('CREATE VIEW ?? AS SELECT id,label FROM compatible WHERE id=8', [name]);
    await target.query('CREATE TABLE base_publish (marker INT PRIMARY KEY) ENGINE=InnoDB');
    await target.query('INSERT INTO base_publish VALUES (47)');

    const profile = (port: number, database: string, name: string): NetworkConnectionProfile => ({ id: '', dialect, name, group: '', color: '#123456',
      host: '127.0.0.1', port, database, user: sourceDb, password, rememberPassword: false });
    const ids = await page.evaluate(async profiles => {
      const result: string[] = [];
      for (const item of profiles) result.push((await window.dbark.invoke('connections.save', item)).id);
      return result;
    }, [profile(ports[0], sourceDb, '传输来源'), profile(ports[1], targetDb, '传输目标')]);
    await page.reload();
    const command = (name: string) => navigationMenuItem(page.locator('.navigation-toolbar'), { name, exact: true });
    await (await command(mysqlDataTransferTitle)).click();
    const dialog = page.getByRole('dialog', { name: mysqlDataTransferTitle, exact: true });
    await dialog.getByLabel('源端 连接', { exact: true }).selectOption(ids[0]);
    await dialog.getByLabel('目标端 连接', { exact: true }).selectOption(ids[1]);
    await dialog.getByRole('button', { name: transfer.load, exact: true }).click();
    await dialog.getByRole('checkbox', { name: 'ledger', exact: true }).check();
    await dialog.getByRole('button', { name: transfer.loadViews, exact: true }).click();
    for (const name of ['overview', 'detail']) await dialog.getByRole('checkbox', { name: '视图 ' + name, exact: true }).check();
    for (const [name, alias] of [['ledger', 'copied_ledger'], ['detail', 'copied_detail']]) {
      await dialog.getByRole('combobox', { name: transfer.mappingTable, exact: true }).selectOption(name);
      await dialog.getByLabel(transfer.targetTable, { exact: true }).fill(alias);
    }
    const preview = async (window: typeof dialog) => {
      await window.getByRole('button', { name: transfer.preview, exact: true }).click();
      const confirmation = window.getByLabel(transfer.targetHint, { exact: true });
      await expect.poll(async () => await confirmation.isVisible() ? '预览可确认' : (await window.getByRole('alert').allTextContents()).join('；'),
        { timeout: 8000 }).toBe('预览可确认');
      await confirmation.fill(targetDb);
      await window.getByRole('checkbox', { name: transfer.viewAcknowledge, exact: true }).check();
      await expect(window.getByText(transfer.viewDefiner, { exact: true })).toBeVisible();
    };
    const apply = (window: typeof dialog) => window.getByRole('button', { name: transfer.apply, exact: true }).click();
    await preview(dialog);
    await target.query('CREATE VIEW overview AS SELECT 9 AS occupied');
    await apply(dialog);
    await expect(dialog.getByRole('alert')).toContainText('目标库已有同名表或视图');
    expect((await target.query("SHOW TABLES LIKE 'copied_ledger'"))[0]).toEqual([]);
    await target.query('DROP VIEW overview');
    await preview(dialog);
    await dialog.getByText(transfer.sql, { exact: true }).click();
    const sql = await dialog.locator('pre').innerText();
    expect(sql).toContain(`VIEW \`${targetDb}\`.\`copied_detail\``);
    expect(sql.toLowerCase()).toContain(`from \`${targetDb}\`.\`copied_ledger\``);
    expect(sql.indexOf('copied_detail')).toBeLessThan(sql.indexOf('overview'));
    expect(sql).toContain(label);
    expect(sql).not.toContain('DEFINER=');
    await apply(dialog);
    const receipt = dialog.getByRole('status');
    await expect.poll(async () => await receipt.isVisible() ? await receipt.textContent() : (await dialog.getByRole('alert').allTextContents()).join('；'),
      { timeout: 5000 }).toContain(transfer.completed);
    expect((await target.query('SELECT id,label,marker FROM overview'))[0]).toEqual([{ id: 1, label: '甲🚢 ', marker: label }]);
    expect((await target.query('SELECT id,label FROM copied_detail ORDER BY id'))[0]).toEqual([{ id: 1, label: '甲🚢 ' }, { id: 2, label: '乙' }]);
    expect((await target.query("SELECT CHECK_OPTION AS ck, SECURITY_TYPE AS sec,DEFINER=CURRENT_USER() AS owner FROM information_schema.VIEWS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='copied_detail'"))[0])
      .toEqual([{ ck: 'LOCAL', sec: 'INVOKER', owner: 1 }]);
    await expect(target.query("INSERT INTO copied_detail VALUES (-2,'被检查选项拒绝')")).rejects.toMatchObject({ code: 'ER_VIEW_CHECK_FAILED' });
    await dialog.getByRole('button', { name: transfer.close, exact: true }).click();

    await (await command(uiCommandLabels['schema-compare'])).click();
    const comparison = page.getByRole('dialog', { name: compare.title, exact: true });
    for (const [index, side] of [compare.source, compare.target].entries()) {
      await comparison.getByLabel(side + ' ' + compare.connection, { exact: true }).selectOption(ids[index]);
      await comparison.getByRole('button', { name: side + ' ' + compare.readDatabases, exact: true }).click();
      await comparison.getByLabel(side + ' ' + compare.chooseDatabase, { exact: true }).selectOption(index ? targetDb : sourceDb);
    }
    await comparison.getByRole('button', { name: batchText.open, exact: true }).click();
    const batch = page.getByRole('dialog', { name: batchText.title, exact: true });
    await batch.getByRole('button', { name: batchText.load, exact: true }).click();
    const differences = batch.locator('.schema-compare-catalogue-differences');
    const category = differences.getByLabel(batchText.catalogueCategory);
    const openCatalogue = async () => {
      if (!await category.isVisible()) await differences.locator('summary').click();
    };
    const clearViewSelection = async () => {
      const checked = differences.getByRole('checkbox', { checked: true });
      for (let remaining = await checked.count(); remaining > 0; remaining--) await checked.first().uncheck();
    };
    const pairView = (name: string) => differences.getByRole('button', { name: batchText.pairView(name), exact: true });
    const profiles = batch.locator('details').filter({ has: page.getByText(profileText.title, { exact: true }) });
    const chooseProfile = profiles.getByLabel(profileText.select, { exact: true });
    const profileNameInput = profiles.getByLabel(profileText.name, { exact: true });
    const saveProfile = profiles.getByRole('button', { name: profileText.add, exact: true });
    const openProfiles = async () => {
      if (!await chooseProfile.isVisible()) await profiles.locator('summary').click();
    };
    const applyProfile = () => profiles.getByRole('button', { name: profileText.apply, exact: true }).click();
    await differences.locator('summary').click();
    await differences.getByRole('checkbox', { name: /only_structure/ }).check();
    await differences.getByRole('button', { name: batchText.createObjects, exact: true }).click();
    const creation = page.getByRole('dialog', { name: batchText.createObjectsTitle, exact: true });
    await preview(creation);
    await target.query('ALTER TABLE compatible MODIFY label VARCHAR(80)');
    await apply(creation);
    await expect(creation.getByRole('alert')).toContainText('目标视图依赖「compatible」的类型或字段与来源不一致');
    expect((await target.query("SHOW TABLES LIKE 'only_structure'"))[0]).toEqual([]);
    await target.query('ALTER TABLE compatible MODIFY label VARCHAR(60)');
    await preview(creation);
    await apply(creation);
    await expect(creation.getByRole('status')).toContainText(transfer.completed);
    expect((await target.query('SELECT id,label FROM only_structure'))[0]).toEqual([{ id: 1, label: '目标原有记录' }]);
    await creation.getByRole('button', { name: batchText.back, exact: true }).click();

    const openViewComparison = async (names: string[]) => {
      await batch.getByRole('button', { name: batchText.load, exact: true }).click();
      await openCatalogue();
      await category.selectOption('viewPairs');
      await clearViewSelection();
      for (const name of names) await differences.getByRole('checkbox', { name: name + ' · 视图', exact: true }).check();
      await differences.getByRole('button', { name: batchText.compareViews, exact: true }).click();
      return page.getByRole('dialog', { name: batchText.viewComparisonTitle, exact: true });
    };
    const actualDefiner = async () => (await target!.query("SELECT DEFINER AS owner FROM information_schema.VIEWS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='shared_feed'"))[0];
    const originalDefiner = await actualDefiner();
    const blocked = await openViewComparison(['incompatible']);
    await blocked.getByRole('button', { name: transfer.compareViews, exact: true }).click();
    await blocked.getByText('incompatible · ' + transfer.blockedView, { exact: true }).click();
    await expect(blocked.getByText(/会删除、调整或改型已有输出列/)).toBeVisible();
    await expect(blocked.getByRole('button', { name: transfer.applyViews, exact: true })).toBeDisabled();
    expect((await target.query('SELECT id,label FROM incompatible'))[0]).toEqual([{ id: 1, label: '目标原有记录' }]);
    await blocked.getByRole('button', { name: batchText.back, exact: true }).click();

    const sync = await openViewComparison(['consumer', 'shared_feed']);
    const readySync = async () => {
      await sync.getByRole('button', { name: transfer.compareViews, exact: true }).click();
      await expect(sync.getByText('consumer · ' + transfer.sameView, { exact: true })).toBeVisible();
      await sync.getByLabel(transfer.targetHint, { exact: true }).fill(targetDb);
      await sync.getByRole('checkbox', { name: transfer.viewSyncAcknowledge, exact: true }).check();
    };
    const syncButton = sync.getByRole('button', { name: transfer.applyViews, exact: true });
    await readySync();
    await sync.getByText('shared_feed · ' + transfer.changedView, { exact: true }).click();
    const comparisonSql = await sync.getByRole('region', { name: transfer.comparedViews }).locator('pre:visible').allTextContents();
    expect(comparisonSql).toHaveLength(2);
    expect(comparisonSql[1]).toMatch(/^ALTER ALGORITHM=MERGE DEFINER=.*SQL SECURITY INVOKER VIEW/s);
    expect(comparisonSql[1]).toContain('label_length');
    await target.query('ALTER VIEW shared_feed AS SELECT id,label FROM compatible WHERE id = 3');
    await syncButton.click();
    await expect(sync.getByRole('alert')).toContainText('目标视图计划已变化');
    expect((await target.query('SELECT id,label FROM shared_feed'))[0]).toEqual([]);
    await readySync();
    await syncButton.click();
    await expect(sync.getByRole('status')).toContainText(transfer.viewsUpdated);
    expect(await actualDefiner()).toEqual(originalDefiner);
    expect((await target.query('SELECT id,label,label_length FROM shared_feed'))[0]).toEqual([{ id: 1, label: '目标原有记录', label_length: 6 }]);
    expect((await target.query('SELECT * FROM consumer'))[0]).toEqual([{ id: 1, label: '目标原有记录' }]);
    await sync.getByRole('button', { name: transfer.compareViews, exact: true }).click();
    await expect(sync.getByText('shared_feed · ' + transfer.sameView, { exact: true })).toBeVisible();
    await expect(syncButton).toBeDisabled();
    await sync.getByRole('button', { name: batchText.back, exact: true }).click();

    await batch.getByRole('button', { name: batchText.load, exact: true }).click();
    await openCatalogue();
    await category.selectOption('viewPairs');
    await clearViewSelection();
    const openAliases = differences.getByRole('button', { name: batchText.compareViews, exact: true });
    for (const name of ['report_publish', 'base_publish'])
      await differences.getByRole('checkbox', { name: name + ' · 视图', exact: true }).check();
    await expect(openAliases).toBeDisabled();
    const viewTarget = (name: string) => differences.getByLabel(batchText.viewTarget(name), { exact: true });
    await pairView('base_publish').click();
    await viewTarget('base_publish').selectOption('base_archive');
    await pairView('report_publish').click();
    await viewTarget('report_publish').selectOption('base_archive');
    await expect(differences.getByText(batchText.duplicateViewTarget, { exact: true })).toBeVisible();
    await expect(openAliases).toBeDisabled();
    const viewProfileName = '报表视图核对';
    await openProfiles();
    await profileNameInput.fill(viewProfileName);
    await expect(saveProfile).toBeDisabled();
    await viewTarget('report_publish').selectOption('report_archive');
    await saveProfile.click();
    await expect(profiles.getByText(profileText.saved, { exact: true })).toBeVisible();
    const aliasDefiners = () => target!.query("SELECT TABLE_NAME AS name,DEFINER AS owner FROM information_schema.VIEWS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN ('base_archive','report_archive') ORDER BY TABLE_NAME");
    const [beforeAliases] = await aliasDefiners();
    const [beforeSource] = await source.query('SHOW CREATE VIEW report_publish');
    await openAliases.click();
    const aliased = page.getByRole('dialog', { name: batchText.viewComparisonTitle, exact: true });
    const reviewAliases = aliased.getByRole('button', { name: transfer.compareViews, exact: true });
    const aliasSummary = transfer.tablePair('report_publish', 'report_archive');
    await reviewAliases.click();
    await aliased.getByText(aliasSummary + ' · ' + transfer.changedView, { exact: true }).click();
    const viewReview = aliased.getByRole('region', { name: transfer.comparedViews, exact: true });
    const summaries = viewReview.locator('summary');
    await expect(summaries).toHaveText([
      transfer.tablePair('base_publish', 'base_archive') + ' · ' + transfer.changedView,
      aliasSummary + ' · ' + transfer.changedView,
    ]);
    const changedSql = (await viewReview.locator('pre:visible').allTextContents())[1];
    expect(changedSql).toContain(`VIEW \`${targetDb}\`.\`report_archive\``);
    expect(changedSql).toContain(`\`${targetDb}\`.\`base_archive\``);
    expect((await target.query('SELECT * FROM report_archive'))[0]).toEqual([]);
    await aliased.getByLabel(transfer.targetHint, { exact: true }).fill(targetDb);
    await aliased.getByRole('checkbox', { name: transfer.viewSyncAcknowledge, exact: true }).check();
    await aliased.getByRole('button', { name: transfer.applyViews, exact: true }).click();
    await expect(aliased.getByRole('status')).toContainText(transfer.viewsUpdated);
    expect((await target.query('SELECT * FROM report_archive'))[0]).toEqual([{ id: 1, label: '目标原有记录' }]);
    expect((await target.query('SELECT * FROM base_publish'))[0]).toEqual([{ marker: 47 }]);
    expect((await aliasDefiners())[0]).toEqual(beforeAliases);
    expect((await source.query('SHOW CREATE VIEW report_publish'))[0]).toEqual(beforeSource);
    await reviewAliases.click();
    await expect(aliased.getByText(aliasSummary + ' · ' + transfer.sameView, { exact: true })).toBeVisible();
    await aliased.getByRole('button', { name: batchText.back, exact: true }).click();

    await source.query('CREATE TABLE current_ledger (id INT PRIMARY KEY, added INT DEFAULT 17) ENGINE=InnoDB');
    await target.query('CREATE TABLE archived_ledger (id INT PRIMARY KEY) ENGINE=InnoDB');
    await target.query('INSERT INTO archived_ledger VALUES (71)');
    await batch.getByRole('button', { name: batchText.load, exact: true }).click();
    for (const [left, right] of [['compatible', 'compatible'], ['current_ledger', 'archived_ledger']]) {
      await batch.getByLabel(batchText.sourceTable, { exact: true }).selectOption(left);
      await batch.getByLabel(batchText.targetTable, { exact: true }).selectOption(right);
      await batch.getByRole('button', { name: batchText.add, exact: true }).click();
    }
    const pairRows = batch.getByRole('table', { name: batchText.title, exact: true }).locator('tbody tr');
    const runPairs = () => batch.getByRole('button', { name: batchText.run, exact: true }).click();
    const labels = (index: number) => pairRows.nth(index).getByRole('cell').allTextContents();
    const profileName = '月末结构核对';
    await openProfiles();
    await profileNameInput.fill(profileName);
    await saveProfile.click();
    await expect(profiles.getByText(profileText.saved, { exact: true })).toBeVisible();
    await runPairs();
    await expect(pairRows.nth(1)).toContainText('新增 1，删除 0');
    await pairRows.nth(1).getByRole('button', { name: batchText.inspect, exact: true }).click();
    await comparison.getByRole('button', { name: compare.start, exact: true }).click();
    await comparison.getByRole('checkbox', { name: '选择 字段 added', exact: true }).check();
    await comparison.getByRole('button', { name: compare.preview, exact: true }).click();
    await comparison.getByRole('button', { name: batchText.stage, exact: true }).click();
    await expect(batch.getByRole('group', { name: batchText.batchTitle, exact: true })).toBeVisible();
    await batch.getByRole('button', { name: batchText.swap, exact: true }).click();
    await expect(batch.getByRole('group', { name: batchText.batchTitle, exact: true })).toHaveCount(0);
    await expect(pairRows.nth(1)).toContainText(batchText.pending);
    expect((await labels(1)).slice(0, 2)).toEqual(['archived_ledger', 'current_ledger']);
    await openCatalogue();
    await expect(category).toHaveValue('viewPairs');
    await expect(pairView('report_archive')).toHaveText('report_publish');
    await expect(pairView('base_archive')).toHaveText('base_publish');
    await runPairs();
    await expect(pairRows.nth(1)).toContainText('新增 0，删除 1');

    await target.query('RENAME TABLE archived_ledger TO archived_ledger_hidden');
    await openProfiles();
    await chooseProfile.selectOption(profileName);
    await applyProfile();
    await expect(profiles.getByRole('alert')).toContainText(batchText.unavailableProfile('current_ledger', 'archived_ledger'));
    await expect(pairRows.nth(1)).toContainText('新增 0，删除 1');
    await expect(batch.getByLabel(batchText.source + ' ' + compare.connection, { exact: true })).toHaveValue(ids[1]);
    await target.query('RENAME TABLE archived_ledger_hidden TO archived_ledger');

    const [definitions] = await target.query<RowDataPacket[]>('SHOW CREATE VIEW report_archive');
    await target.query('DROP VIEW report_archive');
    await target.query('CREATE TABLE report_archive (id INT PRIMARY KEY) ENGINE=InnoDB');
    await applyProfile();
    await expect(profiles.getByRole('alert')).toContainText(batchText.unavailableProfileView('report_publish', 'report_archive'));
    await expect(pairRows.nth(1)).toContainText('新增 0，删除 1');
    await expect(pairView('report_archive')).toHaveText('report_publish');
    await target.query('DROP TABLE report_archive');
    await target.query(String(definitions[0]['Create View']));

    await page.reload();
    await (await command(uiCommandLabels['schema-compare'])).click();
    await comparison.getByRole('button', { name: batchText.open, exact: true }).click();
    await openProfiles();
    await chooseProfile.selectOption(profileName);
    await applyProfile();
    await expect(profiles.getByText(profileText.applied, { exact: true })).toBeVisible();
    await expect(batch.getByLabel(batchText.source + ' ' + compare.connection, { exact: true })).toHaveValue(ids[0]);
    await expect(batch.getByLabel(batchText.target + ' ' + compare.connection, { exact: true })).toHaveValue(ids[1]);
    expect((await labels(0)).slice(0, 2)).toEqual(['compatible', 'compatible']);
    expect((await labels(1)).slice(0, 2)).toEqual(['current_ledger', 'archived_ledger']);
    await openCatalogue();
    await expect(pairView('report_publish')).toHaveText('report_archive');
    await expect(pairView('base_publish')).toHaveText('base_archive');
    await expect(pairRows.nth(1)).toContainText(batchText.pending);
    await runPairs();
    await expect(pairRows.nth(1)).toContainText('新增 1，删除 0');
    expect((await target.query('SELECT * FROM archived_ledger'))[0]).toEqual([{ id: 71 }]);
    await batch.screenshot({ path: info.outputPath('载入结构比较方案.png') });

    await source.query('CREATE TABLE invoice_snapshot (id INT AUTO_INCREMENT PRIMARY KEY, extra INT DEFAULT 23) ENGINE=InnoDB');
    await target.query('CREATE TABLE invoice_archive (id INT AUTO_INCREMENT PRIMARY KEY, kept INT) ENGINE=InnoDB');
    await target.query('INSERT INTO invoice_archive VALUES (82, 991)');
    await batch.getByRole('button', { name: batchText.load, exact: true }).click();
    await batch.getByLabel(batchText.sourceTable, { exact: true }).selectOption('invoice_snapshot');
    await batch.getByLabel(batchText.targetTable, { exact: true }).selectOption('invoice_archive');
    await batch.getByRole('button', { name: batchText.add, exact: true }).click();
    const review = (left: string, right: string) => batch.getByRole('region', { name: batchText.reviewLabel(left, right), exact: true });
    const ledgerReview = review('current_ledger', 'archived_ledger'), invoiceReview = review('invoice_snapshot', 'invoice_archive');
    const selectLedger = ledgerReview.getByRole('checkbox', { name: '选择 字段 added', exact: true });
    const selectInvoice = invoiceReview.getByRole('checkbox', { name: '选择 字段 extra', exact: true });
    const prepareBatch = batch.getByRole('button', { name: batchText.batchPlan, exact: true });
    await runPairs();
    await ledgerReview.getByRole('button').click();
    await selectLedger.check();
    await expect(prepareBatch).toBeDisabled();
    await invoiceReview.getByRole('button').click();
    await selectInvoice.check();
    await target.query("ALTER TABLE invoice_archive COMMENT = '需要复核的新注释'");
    await prepareBatch.click();
    await expect(batch.getByRole('alert')).toContainText(batchText.reviewChanged('invoice_snapshot', 'invoice_archive'));
    await expect(batch.getByRole('button', { name: batchText.batchApply, exact: true })).toHaveCount(0);
    expect((await target.query('SELECT * FROM archived_ledger'))[0]).toEqual([{ id: 71 }]);
    expect((await target.query('SELECT * FROM invoice_archive'))[0]).toEqual([{ id: 82, kept: 991 }]);

    await runPairs();
    await ledgerReview.getByRole('button').click();
    await expect(selectLedger).toBeChecked();
    await invoiceReview.getByRole('button').click();
    await expect(selectInvoice).not.toBeChecked();
    await selectInvoice.check();
    // 来源增量写入推进自增计数，结构选择仍可用于新预览，来源记录不随结构同步复制。
    await source.query('INSERT INTO invoice_snapshot (extra) VALUES (42)');
    await prepareBatch.click();
    const syncList = batch.getByRole('group', { name: batchText.batchTitle, exact: true });
    await expect(syncList.locator('pre')).toHaveText([/ADD COLUMN `added`/, /ADD COLUMN `extra`/]);
    await expect(selectLedger).toBeChecked();
    await expect(selectInvoice).toBeChecked();
    await batch.screenshot({ path: info.outputPath('多表差异与同步预览.png') });
    await syncList.getByLabel(batchText.batchConfirm, { exact: true }).fill(targetDb);
    await syncList.getByRole('checkbox', { name: batchText.batchRisk, exact: true }).check();
    await syncList.getByRole('button', { name: batchText.batchApply, exact: true }).click();
    await expect(batch.getByRole('region', { name: batchText.batchReceipt, exact: true })).toContainText(batchText.batchDone);
    expect((await target.query('SELECT * FROM archived_ledger'))[0]).toEqual([{ id: 71, added: 17 }]);
    expect((await target.query('SELECT * FROM invoice_archive'))[0]).toEqual([{ id: 82, extra: 23, kept: 991 }]);
    expect((await source.query('SELECT * FROM invoice_snapshot'))[0]).toEqual([{ id: 1, extra: 42 }]);
    expect((await target.query('SELECT TABLE_COMMENT AS comment FROM information_schema.TABLES WHERE TABLE_SCHEMA=? AND TABLE_NAME=?', [targetDb, 'invoice_archive']))[0])
      .toEqual([{ comment: '需要复核的新注释' }]);

    await chooseProfile.selectOption(viewProfileName);
    await applyProfile();
    await expect(profiles.getByText(profileText.applied, { exact: true })).toBeVisible();
    await expect(pairRows).toHaveCount(0);
    await openCatalogue();
    await openAliases.click();
    await expect(aliased.getByRole('group', { name: transfer.viewSelection, exact: true }).getByRole('listitem')).toHaveText([
      transfer.view + ' ' + aliasSummary, transfer.view + ' ' + transfer.tablePair('base_publish', 'base_archive'),
    ]);
    await reviewAliases.click();
    await expect(aliased.getByText(aliasSummary + ' · ' + transfer.sameView, { exact: true })).toBeVisible();
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) { retainOwnedDesktopResources(info); throw error; }
  finally { await target?.end(); await source.end(); }
});
