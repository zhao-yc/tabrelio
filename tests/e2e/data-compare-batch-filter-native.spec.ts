import { mkdir, readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Locator, TestInfo } from '@playwright/test';
import mysql, { type RowDataPacket } from 'mysql2/promise';
import { Client } from 'pg';
import type { NetworkConnectionProfile, PostgresConnectionProfile } from '../../src/shared/contracts';
import { dataSyncReceiptZh as receiptText } from '../../src/shared/dataSyncReceipt';
import { dataSyncSqlReviewZh as reviewText } from '../../src/shared/dataSyncSqlReview';
import { dataCompareBatchReportSchema, dataCompareExtractSchema, dataCompareReportSchema, dataCompareReportZh as reportText } from '../../src/shared/dataCompareReport';
import { batchDifferencesZh as browse } from '../../src/renderer/locales/dataCompareBatchDifferences.zh-CN';
import { differenceSelectionZh as exact } from '../../src/shared/batchDifferenceSelection';
import { batchFiltersZh as filters } from '../../src/renderer/locales/dataCompareBatchFilters.zh-CN';
import { transferBatchFiltersZh as transferFilters, transferBatchRangesZh as transferRanges } from '../../src/renderer/locales/transferBatchFilters.zh-CN';
import { transferColumnsZh as transferColumns } from '../../src/renderer/locales/transferBatchColumns.zh-CN';
import { transferKeysZh as transferKeys } from '../../src/renderer/locales/transferBatchKeys.zh-CN';
import { transferModesZh as transferModes } from '../../src/renderer/locales/transferBatchModes.zh-CN';
import { transferNamesZh as naming } from '../../src/renderer/locales/transferBatchNames.zh-CN';
import { transferImpactZh as impact } from '../../src/renderer/locales/transferBatchImpact.zh-CN';
import { transferSplitZh as split } from '../../src/renderer/locales/transferBatchSplit.zh-CN';
import { transferProfileTablesZh as profileTables } from '../../src/renderer/locales/transferProfileTables.zh-CN';
import { transferRenamesZh as transferRenames, transferStructureZh as transferStructure } from '../../src/renderer/locales/transferStructure.zh-CN';
import { sqliteTableBrowseZh as sqliteBrowse } from '../../src/renderer/locales/sqliteTableBrowse.zh-CN';
import { batchColumnsZh as columns } from '../../src/renderer/locales/dataCompareBatchColumns.zh-CN';
import { subsetZh as subset } from '../../src/renderer/locales/dataCompareBatchSubset.zh-CN';
import { syncPolicyZh as policy } from '../../src/renderer/locales/dataCompareBatchPolicy.zh-CN';
import { mysqlDataCompareZh } from '../../src/shared/mysqlDataCompare';
import { postgresDataCompareZh, postgresDataSyncZh } from '../../src/shared/postgresDataCompare';
import { sqliteDataCompareZh, sqliteDataSyncZh } from '../../src/shared/sqliteDataCompare';
import { sqliteColumnsMessages } from '../../src/shared/sqliteColumns';
import { postgresTableTransferZh as postgresTransfer } from '../../src/shared/postgresTableTransfer';
import { mysqlDataTransferTitle } from '../../src/shared/mysqlDataTransfer';
import { dataCompareBatchZh as batch, keyedTransferZh as keyed, transferFieldsZh as fields } from '../../src/renderer/locales/dataCompareBatch.zh-CN';
import { tablePairRulesZh as rules } from '../../src/renderer/locales/tablePairRules.zh-CN';
import { batchKeysZh as keys, dataCompareMappingZh as mapping } from '../../src/renderer/locales/dataCompareMapping.zh-CN';
import { batchUpdateFieldsZh, dataCompareResultZh as resultText } from '../../src/renderer/locales/dataCompareResult.zh-CN';
import { dataCompareBatchProfilesZh as profileText } from '../../src/renderer/locales/dataCompareProfiles.zh-CN';
import { mysqlBatchSyncZh, postgresBatchSyncZh, sqliteBatchSyncZh } from '../../src/renderer/locales/sqliteBatchSync.zh-CN';
import { sqliteZh } from '../../src/renderer/locales/sqlite.zh-CN';
import { sqliteTableTransferZh as sqliteTransfer, sqliteDataTransferProfilesZh as sqliteProfiles } from '../../src/renderer/locales/sqliteTableTransfer.zh-CN';
import { postgresBatchDataTransferProfilesZh as postgresBatchProfiles, postgresDataTransferProfilesZh as postgresProfiles } from '../../src/renderer/locales/postgresDataTransferProfiles.zh-CN';
import { postgresTableTransferBatchZh as postgresBatchTransfer } from '../../src/renderer/locales/postgresTableTransferBatch.zh-CN';
import { mysqlDataTransferZh as mysqlTransfer, mysqlDataTransferProfilesZh as mysqlProfiles } from '../../src/renderer/locales/mysqlDataTransfer.zh-CN';
import { sqliteStructureBatchZh as sqliteStructure, sqliteStructureCompareZh } from '../../src/renderer/locales/sqliteStructureCompare.zh-CN';
import { postgresStructureBatchZh as postgresStructure } from '../../src/renderer/locales/postgresStructureBatch.zh-CN';
import { schemaCompareBatchZh as mysqlStructure } from '../../src/renderer/locales/schemaCompareBatch.zh-CN';
import { batchRenamesZh as renames } from '../../src/renderer/locales/structureBatchRenames.zh-CN';
import { compareRenamesZh as linked } from '../../src/renderer/locales/compareStructureRenames.zh-CN';
import { postgresStructureCompareZh as pgPair } from '../../src/shared/postgresStructureCompare';
import { schemaCompareZh as mysqlPair } from '../../src/renderer/locales/schemaCompare.zh-CN';
import { zh } from '../../src/renderer/locales/zh-CN';
import { confirmOwnedDesktopExit, dataDir, expect, ownedDesktopResources, pageErrors, restartOwnedDesktop, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';
import { roundTripCompareProfile } from './compare-profile-file-fixture';
import { setDataCompareReportPath } from './data-compare-report-file-fixture';
import { loadStructureFile, saveStructureBatchReport, saveStructureExtract } from './structure-report-fixture';
import { structureCompareReportZh as reportFiles } from '../../src/shared/structureCompareReport';
import { structureBrowserZh as browser, structureFileZh as saved, structurePairsZh as recover,
  structureRecheckZh as recheck } from '../../src/renderer/locales/structureReportBrowser.zh-CN';

const dialect = process.env.DBARK_BATCH_FILTER_DIALECT;
test.skip(!dialect, '需要显式启用隔离的多表筛选实库专项');
test.use({ trace: 'off', screenshot: 'off', video: 'off', preserveOnUnconfirmedExit: true });

type FixtureConnection = { exec(sql: string): Promise<void>; read(sql: string): Promise<unknown>; close(): Promise<void> };

// 多表验收共用同一组回环地址、临时文件与进程所有权检查，分别启动独立的客户端。
async function comparisonFixture(info: TestInfo, writableSource = false) {
  const sqlite = dialect === 'sqlite', postgres = dialect === 'postgresql';
  const mysqlFamily = !sqlite && !postgres;
  const targetDialect = process.env.DBARK_BATCH_FILTER_TARGET_DIALECT ?? dialect;
  const user = process.env.DBARK_TRANSFER_DATABASE ?? '', targetDb = process.env.DBARK_TRANSFER_FK_TARGET_DATABASE ?? '';
  const password = process.env.DBARK_TRANSFER_PASSWORD ?? '';
  const ports = [process.env.DBARK_TRANSFER_SOURCE_PORT, process.env.DBARK_TRANSFER_TARGET_PORT].map(Number);
  if (!['darwin', 'win32'].includes(process.platform) || info.config.workers !== 1 || info.retry ||
      ['DBARK_EXECUTABLE_PATH', 'DBARK_DEV_URL', 'DBARK_USER_DATA'].some(key => process.env[key]) ||
      process.env.DBARK_INTEGRATION_ENABLED !== (sqlite ? '0' : '1') ||
      !(sqlite && targetDialect === 'sqlite' || postgres && targetDialect === 'postgresql' ||
        (dialect === 'mysql' || dialect === 'mariadb') && (targetDialect === 'mysql' || targetDialect === 'mariadb')) ||
      !sqlite && (!/^tabrelio_js_[a-f0-9]{12}$/.test(user) || targetDb !== user + '_copy' || !/^[a-f0-9]{64}$/.test(password) ||
        ports[0] === ports[1] || ports.some(port => !Number.isInteger(port) || port <= 1024 || port > 65535)))
    throw Error('只允许隔离的源码 Electron 与临时文件或 SSH 回环实例');
  const text = sqlite ? sqliteDataCompareZh : postgres ? postgresDataCompareZh : mysqlDataCompareZh;
  const sync = sqlite ? sqliteBatchSyncZh : postgres ? postgresBatchSyncZh : mysqlBatchSyncZh;
  const { page, application } = ownedDesktopResources(info);
  const own = () => { if (ownedDesktopResources(info).page !== page) throw Error('本例窗口归属已变化'); };
  const command = (name: string) => navigationMenuItem(page.locator('.navigation-toolbar'), { name, exact: true }, own);
  const directory = join(dataDir, 'batch-filter'), names = ['筛选来源', '筛选目标'];
  const files = [join(directory, 'left.sqlite'), join(directory, 'right.sqlite')];
  const databases = [user, targetDb];
  async function open(index: number): Promise<FixtureConnection> {
    if (sqlite) {
      const run = <T>(operation: (db: DatabaseSync) => T) => {
        const db = new DatabaseSync(files[index]);
        try { return operation(db); } finally { db.close(); }
      };
      return { async exec(sql) { run(db => db.exec(sql)); }, async read(sql) { return run(db => db.prepare(sql).all()); }, async close() {} };
    }
    const options = { host: '127.0.0.1', port: ports[index], database: databases[index], user, password };
    if (postgres) {
      const client = new Client({ ...options, ssl: false, connectionTimeoutMillis: 2000 }); await client.connect();
      return { async exec(sql) { await client.query(sql); }, async read(sql) { return (await client.query(sql)).rows; }, async close() { await client.end(); } };
    }
    const client = await mysql.createConnection({ ...options, charset: 'utf8mb4_bin', connectTimeout: 2000 });
    return { async exec(sql) { await client.query(sql); }, async read(sql) { return (await client.query<RowDataPacket[]>(sql))[0]; }, async close() { await client.end(); } };
  }
  if (sqlite) await mkdir(directory);
  async function connect() {
    if (sqlite) {
      await application.evaluate(({ dialog }, paths) => {
        const original = dialog.showOpenDialog;
        dialog.showOpenDialog = (async (...args: unknown[]) => {
          const options = args.at(-1) as Electron.OpenDialogOptions;
          if (options.title !== '选择SQLite数据库文件' || !paths.length) throw Error('非本例 SQLite 文件选择');
          const path = paths.shift()!;
          if (!paths.length) dialog.showOpenDialog = original;
          return { canceled: false, filePaths: [path] };
        }) as typeof original;
      }, files);
      for (const [index, file] of files.entries()) {
        await (await command(zh.common.newConnection)).click();
        const form = page.getByRole('dialog', { name: zh.common.newConnection, exact: true });
        await form.getByLabel(zh.connections.text006, { exact: true }).fill(names[index]);
        await form.locator('select').selectOption('sqlite');
        await form.getByRole('button', { name: sqliteZh.choose, exact: true }).click();
        await expect(form.locator('input[readonly]')).toHaveValue(basename(file));
        // 只有同文件换库用例需在临时来源文件中写入另一张表，其他用例保持来源只读。
        if (index === 1 || writableSource) await form.getByRole('checkbox', { name: sqliteZh.readOnly, exact: true }).uncheck();
        await form.getByRole('button', { name: zh.connections.text036, exact: true }).click();
        await expect(form).toBeHidden();
      }
    } else {
      const profiles = [dialect, targetDialect].map((value, index): NetworkConnectionProfile | PostgresConnectionProfile => ({
        id: '', dialect: value as 'mysql' | 'mariadb' | 'postgresql', name: names[index], group: '', color: '#123456',
        host: '127.0.0.1', port: ports[index], database: databases[index], user, password, rememberPassword: false,
      }));
      await page.evaluate(async profiles => { for (const profile of profiles) await window.dbark.invoke('connections.save', profile); }, profiles);
      await page.reload();
    }

  }
  return { sqlite, postgres, mysqlFamily, user, targetDb, text, sync, page, application, command, names, databases, open, connect };
}

/** 通过多表数据比较带入两侧配对，不修改结构工具的默认同步选项。 */
async function compareStructurePairs(fixture: Awaited<ReturnType<typeof comparisonFixture>>, first: string, view?: string, directoryOnly = false) {
  const { sqlite, postgres, text, page, command, names, databases, connect } = fixture;
  await connect();
  await (await command(text.title)).click();
  const single = page.getByRole('dialog', { name: text.title, exact: true });
  for (const [index, side] of [text.source, text.target].entries()) {
    await single.getByLabel(side + text.connection, { exact: true }).selectOption({ label: names[index] });
    if (!sqlite) await single.getByLabel(side + postgresDataCompareZh.database, { exact: true }).selectOption(databases[index]);
    await single.getByLabel(side + text.table, { exact: true }).selectOption(first);
  }
  await single.getByRole('button', { name: batch.open, exact: true }).click();
  const overview = page.getByRole('dialog', { name: batch.title, exact: true });
  await overview.getByRole('button', { name: batch.match, exact: true }).click();
  await overview.getByRole('button', { name: batch.comparePairedStructures, exact: true }).click();
  const structure = page.getByRole('dialog', {
    name: sqlite ? sqliteStructure.title : postgres ? postgresStructure.title : mysqlStructure.title, exact: true,
  });
  if (directoryOnly) {
    await expect(structure.getByRole('button', { name: recover.open, exact: true })).toBeEnabled();
    return structure;
  }
  if (view) {
    await structure.locator('summary').filter({ hasText: postgresStructure.objectCatalogue }).click();
    await structure.getByRole('checkbox', { name: view + ' · ' + postgresStructure.objectKind.view, exact: true }).check();
    await structure.getByRole('button', { name: postgresStructure.addCatalogueObjects, exact: true }).click();
    await expect(structure.getByText(postgresStructure.catalogueObjectsAdded(1), { exact: true })).toBeVisible();
  }
  await structure.getByRole('button', { name: sqlite ? sqliteStructure.compare : postgres ? postgresStructure.run : mysqlStructure.run, exact: true }).click();
  if (!sqlite) await expect(structure.getByText(postgres ? postgresStructure.finished : mysqlStructure.finished, { exact: true })).toBeVisible();
  await expect(structure.getByRole('button', { name: browser.open, exact: true })).toBeEnabled();
  return structure;
}

test('批量命名新表和视图，检查占用并修正例外，重新预览后按新名称传输和绑定依赖', async ({}, info) =>
  transferNamedObjects(info, false));
test('批量命名新表和视图时保留同批已有表的异名追加目标和已有记录', async ({}, info) =>
  transferNamedObjects(info, true));

async function transferNamedObjects(info: TestInfo, mixed: boolean) {
  const fixture = await comparisonFixture(info);
  const { sqlite, postgres, mysqlFamily, page, open, names, databases, connect, command } = fixture;
  const left = await open(0);
  let right: FixtureConnection | undefined;
  const existing = 'dev_events_old', destination = 'past_events';
  const tables = ['dev_orders_old', 'dev_items_old', ...mixed ? [existing] : []], view = 'dev_report_old';
  const full = (name: string) => postgres ? '"public"."' + name + '"' : name;
  const schema = postgres ? 'name_archive.' : '';
  try {
    right = await open(1);
    for (const [i, table] of tables.entries()) {
      await left.exec('CREATE TABLE ' + table + ' (id INTEGER PRIMARY KEY, amount INTEGER)' + (mysqlFamily ? ' ENGINE=InnoDB' : ''));
      await left.exec('INSERT INTO ' + table + ' VALUES (1,' + (40 + i) + ')');
    }
    await left.exec('CREATE VIEW ' + view + ' AS SELECT a.id, a.amount AS total, b.amount AS item_value ' +
      'FROM dev_orders_old a JOIN dev_items_old b ON a.id = b.id');
    if (postgres) await right.exec('CREATE SCHEMA name_archive');
    await right.exec('CREATE VIEW ' + schema + 'copy_items AS SELECT 777 AS id');
    if (mixed) {
      await right.exec('CREATE TABLE past_events (id INTEGER PRIMARY KEY, amount INTEGER)' + (mysqlFamily ? ' ENGINE=InnoDB' : ''));
      await right.exec('INSERT INTO past_events VALUES (2,91)');
    }
    await connect();
    const title = sqlite ? sqliteTransfer.title : postgres ? postgresBatchTransfer.title : mysqlDataTransferTitle;
    await (await command(postgres ? postgresTransfer.title : title)).click();
    if (postgres) await page.getByRole('button', { name: postgresBatchTransfer.open, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: title, exact: true });
    const button = (name: string) => dialog.getByRole('button', { name, exact: true });
    const field = (name: string) => dialog.getByLabel(name, { exact: true });
    if (sqlite) {
      await field(sqliteTransfer.source).selectOption({ label: names[0] });
      await field(sqliteTransfer.target).selectOption({ label: names[1] });
      await field(sqliteTransfer.tables).selectOption(tables);
      await button(sqliteTransfer.add).click();
      await field(sqliteTransfer.views).selectOption(view);
      await button(sqliteTransfer.addViews).click();
    } else if (postgres) {
      for (const [i, side] of [postgresBatchTransfer.source, postgresBatchTransfer.target].entries()) {
        await field(side + postgresDataCompareZh.connection).selectOption({ label: names[i] });
        await field(side + postgresDataCompareZh.database).selectOption(databases[i]);
      }
      await button(postgresBatchTransfer.load).click();
      await field(postgresBatchTransfer.tables).selectOption(tables.map(full));
      await button(postgresBatchTransfer.add).click();
      const views = postgresBatchTransfer.views;
      await dialog.locator('summary').filter({ hasText: views.title }).click();
      await button(views.load).click();
      await field(views.available).selectOption(full(view));
      await button(views.add).click();
    } else {
      for (const [i, side] of [mysqlTransfer.source, mysqlTransfer.target].entries()) {
        await field(side + ' ' + mysqlTransfer.connection).selectOption({ label: names[i] });
        await expect(field(side + ' ' + mysqlTransfer.database)).toHaveValue(databases[i]);
      }
      await button(mysqlTransfer.load).click();
      await button(mysqlTransfer.loadViews).click();
      for (const name of [...tables, mysqlTransfer.view + ' ' + view]) await field(name).check();
    }
    if (mixed) {
      if (sqlite) {
        await field(sqliteTransfer.tableMode(existing)).selectOption('append');
        await field(sqliteTransfer.name(existing)).selectOption(destination);
      } else if (postgres) {
        await field(postgresBatchTransfer.modeFor(full(existing))).selectOption('append');
        await field(postgresBatchTransfer.targetFor(full(existing))).selectOption(full(destination));
      } else {
        await dialog.getByRole('combobox', { name: mysqlTransfer.mappingTable, exact: true }).selectOption(existing);
        await field(mysqlTransfer.tableModeFor(existing)).selectOption('append');
        await field(mysqlTransfer.targetTable).fill(destination);
      }
    }
    const tool = sqlite ? sqliteTransfer : postgres ? postgresBatchTransfer : mysqlTransfer;
    const write = button(postgres && mixed ? postgresBatchTransfer.applyMixed : tool.apply);
    const confirm = field(sqlite ? sqliteTransfer.confirm : postgres ? postgresBatchTransfer.confirm : mysqlTransfer.targetHint);
    async function approve() {
      await confirm.fill(sqlite ? 'main' : databases[1]);
      if (mysqlFamily) await field(mixed ? mysqlTransfer.mixedCreationAcknowledge : mysqlTransfer.viewAcknowledge).check();
      await expect(write).toBeEnabled();
    }
    await button(tool.preview).click();
    await approve();
    const picker = page.getByRole('dialog', { name: naming.title, exact: true });
    const pick = (name: string) => picker.getByRole('button', { name, exact: true });
    const input = (name: string) => picker.getByLabel(name, { exact: true });
    const draft = input(naming.nameFor(full(tables[1])));
    await button(naming.open).click();
    await pick(naming.check).click();
    await expect(picker.getByText(naming.free, { exact: true })).toHaveCount(3);
    await expect(pick(naming.apply)).toBeDisabled();
    await draft.fill('discarded');
    await pick(naming.cancel).click();
    await expect(write).toBeEnabled();
    await button(naming.open).click();
    await expect(draft).not.toHaveValue('discarded');
    await input(rules.sourcePrefix).fill('dev_');
    await input(rules.sourceSuffix).fill('_old');
    await input(rules.targetPrefix).fill('copy_');
    if (postgres) await input(naming.schema).selectOption('name_archive');
    await pick(naming.matches(3)).click();
    await expect(draft).toHaveValue('copy_items');
    await expect(pick(naming.apply)).toBeDisabled();
    await pick(naming.check).click();
    await expect(picker.getByText(naming.errors.occupied, { exact: true })).toBeVisible();
    await expect(pick(naming.check)).toBeEnabled();
    await expect(pick(naming.apply)).toBeDisabled();
    await draft.fill('copy_orders');
    await expect(picker.getByText(naming.errors.duplicate, { exact: true })).toHaveCount(2);
    await expect(pick(naming.check)).toBeDisabled();
    if (mixed) {
      await expect(input(naming.nameFor(full(existing)))).toHaveCount(0);
      if (postgres) await input(naming.schemaFor(full(tables[1]))).selectOption('public');
      await draft.fill(destination);
      await expect(picker.getByText(naming.errors.reserved, { exact: true })).toBeVisible();
      await expect(pick(naming.check)).toBeDisabled();
      if (postgres) await input(naming.schemaFor(full(tables[1]))).selectOption('name_archive');
    }
    await draft.fill('copy_lines');
    await input(naming.kind).selectOption('view');
    await expect(picker.getByText(naming.hidden(2), { exact: true })).toBeVisible();
    await expect(pick(naming.check)).toBeDisabled();
    await pick(naming.show).click();
    await pick(naming.check).click();
    await expect(pick(naming.apply)).toBeEnabled();
    await draft.fill('copy_details');
    await expect(pick(naming.apply)).toBeDisabled();
    await pick(naming.check).click();
    await expect(pick(naming.apply)).toBeEnabled();
    if (!mixed && (sqlite || postgres)) await picker.screenshot({ path: info.outputPath('批量设置新对象名称.png') });
    await pick(naming.apply).click();
    await expect(confirm).toHaveCount(0);
    await button(tool.preview).click();
    await expect(confirm).toHaveValue('');
    await expect(write).toBeDisabled();
    const sql = (await dialog.locator('pre').allTextContents()).join('\n');
    for (const name of ['copy_orders', 'copy_details', 'copy_report']) expect(sql).toContain(name);
    expect(sql).not.toContain('copy_lines');
    expect(await right.read('SELECT id FROM ' + schema + 'copy_items')).toEqual([{ id: 777 }]);
    if (mixed) {
      expect(await right.read('SELECT * FROM past_events')).toEqual([{ id: 2, amount: 91 }]);
      await button(transferStructure.open).click();
      const picker = page.getByRole('dialog', { name: transferStructure.open, exact: true });
      await expect(picker.getByRole('checkbox')).toHaveCount(1);
      await expect(picker).toContainText(destination);
      await expect(picker).not.toContainText('copy_orders');
      await expect(picker).not.toContainText('copy_report');
      await picker.getByRole('button', { name: transferStructure.cancel, exact: true }).click();
      await button(impact.inspectAll).click();
      const check = page.getByRole('dialog', { name: batch.title, exact: true });
      await expect(check.getByRole('row').filter({ hasText: 'past_events' })).toHaveCount(1);
      await expect(check.getByRole('row').filter({ hasText: 'copy_orders' })).toHaveCount(0);
      await check.getByRole('button', { name: batch.run, exact: true }).click();
      await expect(check).toContainText(batch.leftOnly + ' 1');
      await expect(check.getByRole('button', { name: split.byComparison, exact: true })).toHaveCount(0);
      await check.getByRole('button', { name: impact.back, exact: true }).click();
    } else {
      await expect(button(impact.inspectAll)).toHaveCount(0);
      await expect(button(transferStructure.open)).toHaveCount(0);
    }
    await approve();
    if (mixed) {
      // 部分载入应只剩已有表。再整份载入时，原待建表、视图及别名仍须可执行。
      const profile = sqlite ? sqliteProfiles : postgres ? postgresBatchProfiles : mysqlProfiles;
      const profiles = dialog.locator('details').filter({ has: page.getByText(profile.title, { exact: true }) });
      await profiles.getByText(profile.title, { exact: true }).click();
      await profiles.getByLabel(profile.name, { exact: true }).fill('完整混合方案');
      await profiles.getByRole('button', { name: profile.add, exact: true }).click();
      await expect(profiles).toContainText(profile.saved);
      await button(profileTables.open).click();
      const selection = page.getByRole('dialog', { name: profileTables.open, exact: true });
      await expect(selection).toContainText(profileTables.omitted(3));
      await expect(selection.getByRole('checkbox')).toHaveCount(1);
      await selection.getByLabel(profileTables.choose(full(existing), full(destination)), { exact: true }).check();
      await selection.getByRole('button', { name: profileTables.apply, exact: true }).click();
      await expect(selection).toHaveCount(0);
      await expect(confirm).toHaveCount(0);
      await expect(button(naming.open)).toHaveCount(0);
      await button(tool.preview).click();
      await expect(dialog.getByRole('region', { name: impact.title, exact: true })).toContainText(
        impact.total(1, { inserted: 1, updated: 0, deleted: 0, skipped: 0 }));
      await profiles.getByLabel(profile.select, { exact: true }).selectOption('完整混合方案');
      await profiles.getByRole('button', { name: profile.apply, exact: true }).click();
      await expect(profiles).toContainText(profile.applied);
      await button(tool.preview).click();
      await expect(confirm).toHaveValue('');
      await approve();
    }
    await write.click();
    await expect(button(batch.openTransferScope)).toBeEnabled();
    expect(await right.read('SELECT * FROM ' + schema + 'copy_orders')).toEqual([{ id: 1, amount: 40 }]);
    expect(await right.read('SELECT * FROM ' + schema + 'copy_details')).toEqual([{ id: 1, amount: 41 }]);
    expect(await right.read('SELECT * FROM ' + schema + 'copy_report')).toEqual([{ id: 1, total: 40, item_value: 41 }]);
    if (mixed) expect(await right.read('SELECT * FROM past_events ORDER BY id')).toEqual([{ id: 1, amount: 42 }, { id: 2, amount: 91 }]);
    expect(await right.read('SELECT id FROM ' + schema + 'copy_items')).toEqual([{ id: 777 }]);
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
    if (!sqlite) {
      await left.exec('DROP VIEW ' + view);
      await left.exec('DROP TABLE ' + tables.join(', '));
      await right.exec('DROP VIEW ' + schema + 'copy_report, ' + schema + 'copy_items');
      await right.exec('DROP TABLE ' + schema + 'copy_orders, ' + schema + 'copy_details');
      if (mixed) await right.exec('DROP TABLE past_events');
      if (postgres) await right.exec('DROP SCHEMA name_archive');
    }
  } catch (error) { retainOwnedDesktopResources(info); throw error; }
  finally { await right?.close(); await left.close(); }
}

for (const operation of ['append', 'merge'] as const) {
  test('直接传输按规则和清单配对已有表，重新预览后只对勾选的异名目标' + (operation === 'append' ? '追加' : '按键合并'),
    async ({}, info) => transferPairedTables(info, operation));
}

test('写入前比较自动映射和异主键表时按各自的目标键匹配，返回后按原配置合并', async ({}, info) =>
  transferPairedTables(info, 'merge', 'primary'));
test('传输复用异名字段改名，复核联合唯一键并按原索引顺序合并', async ({}, info) =>
  transferPairedTables(info, 'keys', 'renames'));
test('传输复用异名字段改名，保留目标条件值和来源筛选后按新列替换', async ({}, info) =>
  transferPairedTables(info, 'ranges', 'renames'));
test('从传输草稿核对异名表结构，补齐缺列后返回重新预览并写入', async ({}, info) =>
  transferPairedTables(info, 'merge', 'structure'));
test('按比较结果分批保留部分核对进度，筛选预选的差异表，逐批确认并回读暂缓的目标', async ({}, info) =>
  transferPairedTables(info, 'merge', 'split'));
test('按表载入传输方案跳过缺失表并按原业务键更新两张异名表', async ({}, info) =>
  transferPairedTables(info, 'keys', 'profile'));
test('按表载入传输方案切换到窗口当前目标，重新勾选后只写一张异名表', async ({}, info) =>
  transferPairedTables(info, 'merge', 'redirect'));
test('传输草稿追加表对后仍按原比较的异名字段和来源筛选写入', async ({}, info) => transferPairedTables(info, 'draft'));
test('批量传输来源筛选复用异名字段，覆盖和清除分别限制在所选表内', async ({}, info) => transferPairedTables(info, 'filtered'));
test('批量传输字段复用异名映射，保留各表主键和更新时未传输的字段，新增行使用默认值', async ({}, info) =>
  transferPairedTables(info, 'columns'));
test('批量传输匹配键按不同索引顺序复用异名联合键，恢复默认后重新确认并按业务键写入', async ({}, info) =>
  transferPairedTables(info, 'keys'));
test('批量传输写入方式保留业务键和来源筛选，同批仅更新、仅补入和按键合并分别写入', async ({}, info) =>
  transferPairedTables(info, 'modes'));
test('批量目标替换范围按异名字段复用，目标变化拒绝整批，重新预览仅替换命中行', async ({}, info) =>
  transferPairedTables(info, 'ranges'));
test('多表写入影响核对整表和条件替换，筛选不缩小执行范围，目标变化拒绝整批', async ({}, info) =>
  transferPairedTables(info, 'whole'));
test('分批传输暂缓整表替换，先执行条件替换和追加，再单独预览暂缓表', async ({}, info) =>
  transferPairedTables(info, 'split'));
test('分批传输先执行单表合并，再按原业务键和筛选更新与补入剩余表', async ({}, info) =>
  transferPairedTables(info, 'split-keys'));
test('暂缓方案在首批提交后仅保存整表替换，重开后需要重新预览单表和确认', async ({}, info) =>
  transferPairedTables(info, 'save-split'));
test('暂缓方案在首批提交前保存两张表，重开后仅按原业务键和筛选更新与补入', async ({}, info) =>
  transferPairedTables(info, 'save-keys'));

/** 先把异名列配给第一个目标索引，再按键列集合复用。第二个目标索引反序，不能直接复制第一个索引的列序。 */
async function exerciseTransferKeys(info: TestInfo, fixture: Awaited<ReturnType<typeof comparisonFixture>>,
  dialog: Locator, actual: (name: string) => string, confirm?: Locator, omitId = false) {
  const { page, sqlite } = fixture;
  const t = transferKeys;
  const picker = page.getByRole('dialog', { name: t.open, exact: true });
  const button = (name: string) => picker.getByRole('button', { name, exact: true });
  const field = (name: string) => picker.getByLabel(name, { exact: true });
  const row = (name: string) => picker.getByRole('row').filter({ hasText: actual(name) });
  const first = field(t.select(actual('route_a'))), second = field(t.select(actual('route_b')));
  const apply = button(t.apply);
  async function open(count: number) {
    await dialog.getByRole('button', { name: t.open, exact: true }).click();
    await expect(picker.getByText(transferColumns.read(count, count), { exact: true })).toBeVisible();
    await expect(apply).toBeDisabled();
  }
  if (!confirm) {
    await open(2);
    await expect(first).toBeDisabled();
    await expect(row('route_a')).toContainText(t.missing('sku'));
    await row('route_a').getByText(t.changed, { exact: true }).click();
    const binding = field(t.fieldFor(actual('route_a'), 'sku'));
    await binding.selectOption('note');
    await expect(row('route_a')).toContainText(t.conflict('note'));
    await expect(first).toBeDisabled();
    await binding.selectOption('code');
    await first.check();
    await button(t.copyFor(actual('route_a'))).click();
    await expect(first).not.toBeChecked();
    await expect(picker).toContainText(t.copied(actual('route_a')));
    await expect(row('route_a')).toContainText('stock_a (shop、sku)');
    await expect(row('route_b')).toContainText('stock_b (sku、shop)');
    await expect(row('route_b')).toContainText('code → sku');
    await button(t.selectDefaults).click();
    await expect(first).toBeChecked();
    await expect(second).toBeChecked();
    await field(transferFilters.search).fill('out_a');
    await expect(picker).toContainText(transferFilters.hidden(1));
    await expect(apply).toBeDisabled();
    await button(transferFilters.show).click();
    await field(t.keepLocal).check();
    await expect(first).not.toBeChecked();
    await expect(row('route_a')).toContainText(t.dropped(['id', 'code']));
    if (!omitId) await field(t.keepLocal).uncheck();
    await button(t.selectDefaults).click();
    await apply.click();
    return;
  }
  await open(3);
  await expect(row('client_card')).toContainText(t.noUnique);
  await field(t.rule).selectOption('reset');
  await first.check();
  await button(t.cancel).click();
  await expect(confirm).toHaveValue(sqlite ? 'main' : fixture.databases[1]);
  await open(3);
  await field(t.rule).selectOption('reset');
  await button(transferFilters.select).click();
  await expect(first).toBeChecked();
  await expect(second).toBeChecked();
  await expect(field(t.select(actual('client_card')))).not.toBeChecked();
  await apply.click();
  await expect(confirm).toHaveCount(0);
  await open(3);
  await field(t.rule).selectOption('columns');
  await field(t.signature).selectOption({ label: t.signatureCount(['shop', 'sku'], 2) });
  await expect(row('route_a')).toContainText('code → sku');
  await expect(row('route_b')).toContainText('code → sku');
  await expect(field(t.select(actual('client_card')))).toBeDisabled();
  await button(transferFilters.select).click();
  await expect(first).toBeChecked();
  await expect(second).toBeChecked();
  if (sqlite) await picker.screenshot({ path: info.outputPath('批量设置传输匹配键.png') });
  await apply.click();
}

/** 第二张表只传入匹配行与指定新行，以读回结果证明批量设置方式没有扩大来源范围。 */
async function filterTransferInsert(fixture: Awaited<ReturnType<typeof comparisonFixture>>,
  dialog: Locator, actual: (name: string) => string) {
  const { page, sqlite } = fixture;
  const t = transferFilters;
  await dialog.getByRole('button', { name: t.open, exact: true }).click();
  const picker = page.getByRole('dialog', { name: t.open, exact: true });
  const button = (name: string) => picker.getByRole('button', { name, exact: true });
  const field = (name: string) => picker.getByLabel(name, { exact: true });
  await expect(picker.getByText(t.loading(3, 3), { exact: true })).toBeVisible();
  if (sqlite) {
    await button(sqliteBrowse.addFilter).click();
    await field(sqliteBrowse.filterColumn(1)).selectOption('note');
    await field(sqliteBrowse.filterValue(1)).fill('source1');
  } else {
    await field(zh.table.text009).selectOption('note');
    await field(zh.table.text011).fill('source1');
    await button(zh.table.text013).click();
  }
  await field(t.choose(actual('route_b'))).check();
  await button(t.apply).click();
}

/** 检查整表替换提示后取消，再按表组调整两张表并保留第三张表的批次默认值。 */
async function exerciseTransferModes(info: TestInfo, fixture: Awaited<ReturnType<typeof comparisonFixture>>,
  dialog: Locator, actual: (name: string) => string, confirm: Locator) {
  const { page, sqlite, postgres, mysqlFamily } = fixture;
  const t = transferModes, f = transferFilters;
  const picker = page.getByRole('dialog', { name: t.open, exact: true });
  const open = () => dialog.getByRole('button', { name: t.open, exact: true }).click();
  const button = (name: string) => picker.getByRole('button', { name, exact: true });
  const field = (name: string) => picker.getByLabel(name, { exact: true });
  const row = (name: string) => picker.getByRole('row').filter({ hasText: actual(name) });
  const first = field(t.row(actual('route_a'))), second = field(t.row(actual('route_b'))), third = field(t.row(actual('client_card')));
  const apply = button(t.apply), update = mysqlFamily ? 'updateExisting' : 'update-existing';
  const insert = mysqlFamily ? 'insertMissing' : 'skip-existing';
  await open();
  await expect(apply).toBeDisabled();
  await first.selectOption('replace');
  if (postgres) await expect(row('route_a')).toContainText(t.required);
  else {
    await expect(apply).toBeDisabled();
    await field(t.full(1)).check();
    await expect(apply).toBeEnabled();
    await second.selectOption('replace');
    await expect(field(t.full(2))).not.toBeChecked();
    await expect(apply).toBeDisabled();
  }
  await button(t.cancel).click();
  await expect(confirm).toHaveValue(sqlite ? 'main' : fixture.databases[1]);
  await open();
  await expect(first).toHaveValue('inherit');
  await expect(row('route_b')).toContainText(t.filtered);
  await field(f.search).fill('out_');
  await button(t.pick).click();
  await field(f.search).fill('out_a');
  await expect(field(t.set)).toBeDisabled();
  await expect(picker).toContainText(t.hidden(1, 0));
  await button(f.show).click();
  await field(t.set).selectOption(update);
  await expect(first).toHaveValue(update);
  await expect(second).toHaveValue(update);
  await expect(third).toHaveValue('inherit');
  await second.selectOption(insert);
  await third.selectOption('merge');
  await expect(picker).toContainText(t.summary(0, 3, 3));
  await button(t.undo(actual('client_card'))).click();
  await field(f.search).fill('out_b');
  await expect(apply).toBeDisabled();
  await expect(picker).toContainText(t.hidden(0, 1));
  await button(f.show).click();
  await expect(picker).toContainText(t.summary(0, 2, 3));
  await expect(row('route_a')).toContainText(t.update);
  await expect(row('route_b')).toContainText(t.insert);
  await expect(row('client_card')).toContainText(t.merge);
  if (sqlite) await picker.screenshot({ path: info.outputPath('批量设置表写入方式.png') });
  await apply.click();
  await expect(confirm).toHaveCount(0);
  await open();
  await field(t.filter).selectOption('fixed');
  await expect(third).toHaveCount(0);
  await button(t.pick).click();
  await field(t.set).selectOption('inherit');
  await expect(first).toHaveValue('inherit');
  await expect(second).toHaveValue('inherit');
  await apply.click();
  await open();
  await expect(first).toHaveValue('inherit');
  await expect(second).toHaveValue('inherit');
  await field(t.select(actual('route_a'))).check();
  await field(t.select(actual('route_b'))).check();
  await field(t.set).selectOption(update);
  await second.selectOption(insert);
  await apply.click();
}

/** 筛选时仍显示全批计数。保留筛选直接确认，另用独立连接核对隐藏表也按原计划写入。 */
async function reviewTransferImpact(dialog: Locator, whole: boolean, screenshot?: string) {
  const region = dialog.getByRole('region', { name: impact.title, exact: true });
  const total = impact.total(3, whole ? { inserted: 3, updated: 0, deleted: 3, skipped: 0 }
    : { inserted: 1, updated: 2, deleted: 0, skipped: 2 });
  await expect(region).toContainText(total);
  await region.getByText(impact.tables, { exact: true }).click();
  await region.scrollIntoViewIfNeeded();
  await expect(region).toBeInViewport({ ratio: 0.5 });
  expect(await region.evaluate(node => node.clientWidth <= node.closest('.modal-content')!.clientWidth)).toBe(true);
  const table = region.getByRole('table'), rows = table.locator('tbody tr');
  const filter = region.getByLabel(impact.filter, { exact: true });
  await expect(rows).toHaveCount(3);
  await expect(rows.filter({ hasText: 'route_b' })).toContainText(impact.filtered);
  await expect(rows.filter({ hasText: 'hold_dst' })).toHaveCount(0);
  if (whole) {
    await expect(region).toContainText(impact.caution(1, 0));
    await region.getByLabel(impact.order, { exact: true }).selectOption('deletes');
    await expect(rows.first()).toContainText('out_a');
    await expect(rows.first().getByRole('cell').nth(4)).toHaveText('2');
    if (screenshot) await region.screenshot({ path: screenshot });
    await filter.selectOption('range');
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText(['out_b']);
  }
  await filter.selectOption(whole ? 'deleted' : 'skipped');
  await expect(rows).toHaveCount(2);
  await region.getByLabel(impact.search, { exact: true }).fill('OUT_A');
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText(['route_a']);
  await expect(region).toContainText(impact.showing(1, 3));
  await expect(region).toContainText(total);
}

test('SQLite 写入前比较沿用隐式字段和业务唯一键，保留目标独立主键', async ({}, info) => {
  test.skip(dialect !== 'sqlite', 'SQLite 传输可只选择唯一键并使用默认字段');
  const { page, open, names, connect, command } = await comparisonFixture(info);
  const left = await open(0), right = await open(1);
  try {
    const definition = '(id INTEGER PRIMARY KEY, code TEXT NOT NULL, note TEXT)';
    await left.exec("CREATE TABLE inventory " + definition + "; INSERT INTO inventory VALUES (11,'A','相同'),(12,'B','新值')");
    await right.exec("CREATE TABLE archive " + definition + "; CREATE UNIQUE INDEX archive_code ON archive(code);" +
      "INSERT INTO archive VALUES (41,'A','相同'),(42,'B','旧值'),(43,'C','保留')");
    await connect();
    const t = sqliteTransfer;
    await (await command(t.title)).click();
    const dialog = page.getByRole('dialog', { name: t.title, exact: true });
    const button = (name: string) => dialog.getByRole('button', { name, exact: true });
    const field = (name: string) => dialog.getByLabel(name, { exact: true });
    await field(t.source).selectOption({ label: names[0] });
    await field(t.target).selectOption({ label: names[1] });
    await field(t.scope).selectOption('merge');
    await field(t.tables).selectOption('inventory');
    await button(t.add).click();
    await field(t.name('inventory')).selectOption('archive');
    await dialog.getByText(t.mapping('inventory'), { exact: true }).click();
    await field(t.matchKey('inventory')).selectOption('key:archive_code');
    await expect(field(t.mapColumn('inventory', 'id'))).toHaveValue('');
    await button(t.preview).click();
    await field(t.confirmTable).fill('main.archive');
    await button(impact.inspect).click();
    const check = page.getByRole('dialog', { name: batch.title, exact: true });
    await expect(check).toContainText(batch.customFields(2));
    await check.getByRole('button', { name: batch.run, exact: true }).click();
    await expect(check).toContainText(batch.equal + ' 1');
    await expect(check).toContainText(batch.different + ' 1');
    await expect(check).toContainText(batch.rightOnly + ' 0');
    await check.getByRole('button', { name: impact.back, exact: true }).click();
    await expect(field(t.confirmTable)).toHaveValue('');
    await expect(button(t.apply)).toBeDisabled();
    expect(await right.read('SELECT note FROM archive WHERE id=42')).toEqual([{ note: '旧值' }]);
    await field(t.confirmTable).fill('main.archive');
    await button(t.apply).click();
    await expect(button(batch.openTransferScope)).toBeEnabled();
    expect(await right.read('SELECT id, note FROM archive ORDER BY id')).toEqual([
      { id: 41, note: '相同' }, { id: 42, note: '新值' }, { id: 43, note: '保留' },
    ]);
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) { retainOwnedDesktopResources(info); throw error; }
  finally { await right.close(); await left.close(); }
});

/** 从已填好确认的预览查看指定表，再比较筛选命中的表。两次查看都不得改变原配置或写入任何记录。 */
async function inspectBeforeWrite(info: TestInfo, fixture: Awaited<ReturnType<typeof comparisonFixture>>,
  dialog: Locator, actual: (name: string) => string, whole: boolean, confirm: Locator, write: Locator) {
  const { page, text, sync, mysqlFamily } = fixture;
  const region = dialog.getByRole('region', { name: impact.title, exact: true });
  const overview = page.getByRole('dialog', { name: batch.title, exact: true });
  const button = (name: string) => overview.getByRole('button', { name, exact: true });
  const row = (name: string) => overview.getByRole('row').filter({ hasText: actual(name) });
  const first = row('route_a'), second = row('route_b');
  const search = region.getByLabel(impact.search, { exact: true });
  await expect(write).toBeEnabled();
  await region.getByRole('button', { name: impact.inspectOne(actual('route_a')), exact: true }).click();
  await expect(overview).toContainText(impact.inspecting);
  await expect(first).toContainText(impact.modes[whole ? 'whole' : 'update-existing']);
  await expect(second).toHaveCount(0);
  await expect(button(sync.preview)).toHaveCount(0);
  await expect(button(batch.remove)).toHaveCount(0);
  await first.getByRole('button', { name: batch.review, exact: true }).click();
  const single = page.getByRole('dialog', { name: text.title, exact: true });
  await expect(single).toContainText(batch.beforeTransfer);
  await expect(single.getByLabel(text.filterColumn, { exact: true })).toHaveCount(0);
  await single.getByRole('button', { name: text.run, exact: true }).click();
  await expect(single.getByRole('status').filter({ hasText: text.sourceRows + ' ' + (whole ? 1 : 2) }))
    .toContainText(text.targetRows + ' ' + (whole ? 2 : 1));
  await single.getByRole('button', { name: text.close, exact: true }).click();
  await button(impact.back).click();
  await expect(confirm).toHaveValue('');
  await expect(write).toBeDisabled();
  if (mysqlFamily) await expect(dialog.getByLabel(whole ? mysqlTransfer.mixedReplaceAcknowledge :
    mysqlTransfer.mixedAcknowledge, { exact: true })).not.toBeChecked();
  await expect(search).toHaveValue('OUT_A');
  await search.fill('');
  await expect(region).toContainText(impact.showing(2, 3));
  await region.screenshot({ path: info.outputPath('写入前筛选表.png') });
  await region.getByRole('button', { name: impact.inspectVisible(2), exact: true }).click();
  await expect(second).toContainText(impact.modes[whole ? 'range' : 'skip-existing']);
  await expect(row('client_card')).toHaveCount(0);
  if (whole) {
    // 替换的异名字段清单没有传输键，仅为这次只读核对补选 id。
    await expect(second).toContainText(batch.needsKey);
    await second.getByRole('button', { name: batch.customFields(2), exact: true }).click();
    await overview.getByLabel(mapping.key + ' id', { exact: true }).check();
    await second.getByRole('button', { name: batch.finishFields, exact: true }).click();
  }
  await button(batch.run).click();
  for (const item of [first, second]) {
    await expect(item).toContainText(batch.leftOnly + ' 1');
    await expect(item).toContainText(batch.different + ' ' + (whole ? 0 : 1));
  }
  await expect(first).toContainText(batch.rightOnly + ' ' + (whole ? 2 : 0));
  await expect(second).toContainText(batch.rightOnly + ' ' + (whole ? 1 : 0));
  await expect(second).toContainText(impact.planned({ inserted: 1, updated: 0, deleted: whole ? 1 : 0, skipped: whole ? 0 : 1 }));
  await expect(button(sync.preview)).toHaveCount(0);
  // 预览行数与实际差异须分行，警示色的行内布局不能连成一串计数。
  for (const item of [first, second]) {
    const cell = item.getByRole('cell').nth(2);
    const planned = (await cell.locator('span').first().innerText()).trim();
    expect((await cell.innerText()).trim()).toContain(planned + '\n' + batch.equal);
  }
  await overview.screenshot({ path: info.outputPath('写入前比较差异.png') });
  await button(split.byComparison).click();
  const grouping = page.getByRole('dialog', { name: split.byComparison, exact: true });
  await expect(grouping).toContainText(split.summary(2, 1));
  await expect(grouping.getByRole('row').filter({ hasText: actual('client_card') })).toContainText(split.comparisonFilters.outside);
  await expect(grouping.getByLabel(split.selected(actual('client_card')), { exact: true })).not.toBeChecked();
  if (whole) {
    await grouping.getByLabel(split.filterComparison, { exact: true }).selectOption('adjusted');
    await expect(grouping.getByRole('row')).toHaveCount(2);
    await expect(grouping.getByRole('row').filter({ hasText: actual('route_b') })).toContainText(split.comparisonFilters.adjusted);
    await grouping.screenshot({ path: info.outputPath('筛选已调整比较字段或键的表.png') });
  }
  await grouping.getByLabel(split.filterComparison, { exact: true }).selectOption(whole ? 'target-only' : 'changed');
  await expect(grouping.getByLabel(split.confirm, { exact: true })).toBeDisabled();
  await expect(grouping.getByRole('row')).toHaveCount(3);
  await grouping.getByRole('button', { name: split.cancel, exact: true }).click();
  await expect(second).toContainText(batch.leftOnly + ' 1');
  await button(impact.back).click();
  await expect(region.getByLabel(impact.filter, { exact: true })).toHaveValue(whole ? 'deleted' : 'skipped');
  await expect(confirm).toHaveValue('');
  await expect(write).toBeDisabled();
}

/** 在原批次中区分相同、仅来源和值变化三张表。取消保留只读结果，分批后逐次确认并独立读回。 */
async function splitAfterComparison(info: TestInfo, fixture: Awaited<ReturnType<typeof comparisonFixture>>,
  dialog: Locator, actual: (name: string) => string, right: FixtureConnection) {
  const { page, databases, sqlite, postgres, mysqlFamily } = fixture;
  const action = (name: string) => dialog.getByRole('button', { name, exact: true });
  const overview = page.getByRole('dialog', { name: batch.title, exact: true });
  const compare = (name: string) => overview.getByRole('button', { name, exact: true });
  const row = (name: string) => overview.getByRole('row').filter({ hasText: actual(name) });
  const picker = page.getByRole('dialog', { name: split.byComparison, exact: true });
  const field = (name: string) => picker.getByLabel(name, { exact: true });
  const button = (name: string) => picker.getByRole('button', { name, exact: true });
  const selected = (name: string) => field(split.selected(actual(name)));
  const open = compare(split.byComparison);
  const next = action(split.next);
  await action(impact.inspectAll).click();
  await expect(open).toBeDisabled();
  await compare(subset.open).click();
  await overview.getByLabel(subset.choose(actual('route_b'), actual('out_b')), { exact: true }).check();
  await compare(subset.compare).click();
  await expect(row('route_b')).toContainText(batch.leftOnly + ' 1');
  await open.click();
  await expect(picker).toContainText(split.summary(1, 2));
  await expect(picker.getByRole('cell', { name: split.comparisonFilters.pending, exact: true })).toHaveCount(2);
  await selected('client_card').check();
  await expect(picker).toContainText(split.unchecked(1));
  await button(split.cancel).click();
  await expect(row('route_b')).toContainText(batch.leftOnly + ' 1');
  await expect(row('client_card')).toContainText(batch.pending);
  await compare(batch.run).click();
  await expect(row('route_a')).toContainText(batch.equal + ' 1');
  await expect(row('client_card')).toContainText(batch.different + ' 1');
  await open.click();
  await expect(picker).toContainText(split.summary(2, 1));
  await expect(selected('route_a')).not.toBeChecked();
  await expect(selected('route_b')).toBeChecked();
  await expect(selected('client_card')).toBeChecked();
  await expect(picker).toContainText(split.comparisonFilters.same);
  await expect(picker).toContainText(split.differences(1, 0, 0));
  await expect(picker).toContainText(split.differences(0, 0, 1));
  await picker.screenshot({ path: info.outputPath('按比较结果分批.png') });
  await field(split.confirm).check();
  await field(split.filterComparison).selectOption('changed');
  await expect(field(split.confirm)).not.toBeChecked();
  await expect(field(split.confirm)).toBeDisabled();
  await expect(button(split.restoreDifferences)).toBeDisabled();
  await expect(selected('route_b')).toHaveCount(0);
  await field(impact.filter).selectOption('inserted');
  await expect(picker).toContainText(impact.none);
  await field(impact.filter).selectOption('updated');
  await field(impact.search).fill('MEMBER');
  await expect(selected('client_card')).toBeChecked();
  await button(split.defer).click();
  await button(impact.reset).click();
  await expect(picker).toContainText(split.summary(1, 2));
  await button(split.restoreDifferences).click();
  await expect(picker).toContainText(split.summary(2, 1));
  await selected('client_card').uncheck();
  await field(split.confirm).check();
  await button(split.apply).click();
  await expect(overview).toHaveCount(0);
  await expect(dialog.getByRole('region', { name: split.plan, exact: true })).toContainText('members');
  await expect(dialog.getByRole('region', { name: impact.title, exact: true })).toHaveCount(0);
  const read = (table: string) => right.read('SELECT id, note FROM ' + table + ' ORDER BY id');
  const kept = { id: 2, note: 'kept' };
  expect(await read('out_b')).toEqual([kept]);
  const execute = async (single: boolean) => {
    await action(sqlite ? sqliteTransfer.preview : postgres ? postgresBatchTransfer.preview : mysqlTransfer.preview).click();
    const confirm = dialog.getByLabel(sqlite ? single ? sqliteTransfer.confirmTable : sqliteTransfer.confirm :
      postgres ? single ? postgresTransfer.confirm : postgresBatchTransfer.confirm : mysqlTransfer.targetHint, { exact: true });
    const write = action(sqlite ? sqliteTransfer.apply : postgres ? single ? postgresTransfer.applyMerge :
      postgresBatchTransfer.applyBatchWrite : mysqlTransfer.apply);
    await expect(confirm).toHaveValue('');
    await expect(write).toBeDisabled();
    await expect(dialog.getByRole('region', { name: impact.title, exact: true })).toContainText(impact.total(single ? 1 : 2, {
      inserted: single ? 1 : 0, updated: single ? 0 : 2, deleted: 0, skipped: 0,
    }));
    await confirm.fill(sqlite ? single ? 'main.out_b' : 'main' : databases[1] + (postgres && single ? '.' + actual('out_b') : ''));
    if (mysqlFamily) {
      const check = dialog.getByLabel(mysqlTransfer.mergeAcknowledge, { exact: true });
      await expect(check).not.toBeChecked();
      await check.check();
    }
    await write.click();
  };
  await execute(true);
  await expect(next).toBeEnabled();
  expect(await read('out_b')).toEqual([{ id: 1, note: 'source1' }, kept]);
  expect(await read('members')).toEqual([{ id: 1, note: 'old' }, kept]);
  expect(await read('out_a')).toEqual([{ id: 1, note: 'source0' }, kept]);
  await next.click();
  await execute(false);
}

/** 选择、取消、恢复后旧确认不能跨批生效。每批独立确认并在两次写入之间读回目标。 */
async function exerciseTransferSplit(info: TestInfo, fixture: Awaited<ReturnType<typeof comparisonFixture>>, dialog: Locator,
  actual: (name: string) => string, right: FixtureConnection, keyed: boolean, persist: boolean) {
  const { page, databases, sqlite, postgres, mysqlFamily } = fixture;
  const action = (name: string) => dialog.getByRole('button', { name, exact: true });
  const picker = page.getByRole('dialog', { name: split.open, exact: true });
  const field = (name: string) => picker.getByLabel(name, { exact: true });
  const button = (name: string) => picker.getByRole('button', { name, exact: true });
  const preview = action(sqlite ? sqliteTransfer.preview : postgres ? postgresBatchTransfer.preview : mysqlTransfer.preview);
  const totals = dialog.getByRole('region', { name: impact.title, exact: true });
  const plan = dialog.getByRole('region', { name: split.plan, exact: true });
  const original = dialog.getByLabel(sqlite ? keyed ? sqliteTransfer.confirm : sqliteTransfer.confirmReplace :
    postgres ? postgresBatchTransfer.confirm : mysqlTransfer.targetHint, { exact: true });
  const choose = async () => {
    await action(split.open).click();
    await expect(button(split.apply)).toBeDisabled();
    await field(impact.filter).selectOption(keyed ? 'skipped' : 'whole');
    await button(split.defer).click();
    await expect(field(split.confirm)).toBeDisabled();
    await button(impact.reset).click();
    await expect(picker).toContainText(keyed ? split.summary(1, 2) : split.summary(2, 1));
    await expect(field(split.selected(actual('route_a')))).not.toBeChecked();
    await field(split.confirm).check();
    await field(split.selected(actual('client_card'))).uncheck();
    await expect(field(split.confirm)).not.toBeChecked();
    await field(split.selected(actual('client_card'))).check();
    await field(split.confirm).check();
  };
  await choose();
  await button(split.cancel).click();
  await expect(original).toHaveValue(sqlite ? keyed ? 'main' : '替换 main' : databases[1]);
  await choose();
  await button(split.apply).click();
  await expect(original).toHaveCount(0);
  await expect(plan).toContainText('out_a');
  await expect(action(split.next)).toHaveCount(0);
  await action(split.restore).click();
  await expect(plan).toHaveCount(0);
  await preview.click();
  await expect(original).toHaveValue('');
  await choose();
  if (sqlite && !keyed) await picker.screenshot({ path: info.outputPath('分批传输.png') });
  await button(split.apply).click();
  const profile = sqlite ? sqliteProfiles : postgres ? keyed ? postgresBatchProfiles : postgresProfiles : mysqlProfiles;
  const name = keyed ? '按业务键继续传输' : '稍后替换库存表';
  async function savePending() {
    const save = page.getByRole('dialog', { name: split.save, exact: true });
    const input = save.getByLabel(profile.name, { exact: true });
    const add = save.getByRole('button', { name: profile.add, exact: true });
    const cancel = save.getByRole('button', { name: split.cancel, exact: true });
    await action(split.save).click();
    await expect(add).toBeDisabled();
    await expect(save).toContainText('out_a');
    await expect(save).not.toContainText('members');
    if (keyed) await expect(save).toContainText('out_b');
    else await expect(save).not.toContainText('out_b');
    await input.fill(name);
    await cancel.click();
    await expect(plan).not.toContainText(split.saved(name));
    await action(split.save).click();
    await input.fill(name);
    if (sqlite && !keyed) await save.screenshot({ path: info.outputPath('暂缓方案.png') });
    await add.click();
    await expect(plan).toContainText(split.saved(name));
    await action(split.save).click();
    await input.fill(' ' + name + ' ');
    await add.click();
    await expect(save.getByRole('alert')).toContainText('已存在同名传输方案');
    await cancel.click();
  }
  if (persist && keyed) await savePending();
  async function execute(single: boolean) {
    await preview.click();
    const target = keyed ? 'members' : 'out_a';
    const confirm = dialog.getByLabel(sqlite ? keyed ? single ? sqliteTransfer.confirmTable : sqliteTransfer.confirm :
      sqliteTransfer.confirmReplace : postgres ? single ? postgresTransfer.confirm : postgresBatchTransfer.confirm : mysqlTransfer.targetHint,
    { exact: true });
    await expect(confirm).toHaveValue('');
    const counts = keyed ? single ? [0, 1, 0, 0] : [1, 1, 0, 2] : single ? [1, 0, 2, 0] : [2, 0, 1, 0];
    await expect(totals).toContainText(impact.total(single ? 1 : 2, {
      inserted: counts[0], updated: counts[1], deleted: counts[2], skipped: counts[3],
    }));
    const write = action(sqlite ? keyed ? sqliteTransfer.apply : single ? sqliteTransfer.applyReplace : sqliteTransfer.applyMixedReplace :
      postgres ? single ? keyed ? postgresTransfer.applyMerge : postgresTransfer.applyReplace :
        keyed ? postgresBatchTransfer.applyBatchWrite : postgresBatchTransfer.applyBatchMixedReplace : mysqlTransfer.apply);
    await expect(write).toBeDisabled();
    await confirm.fill(sqlite ? (keyed ? '' : '替换 ') + (single ? 'main.' + target : 'main') :
      databases[1] + (postgres && single ? '.' + actual(target) : ''));
    if (mysqlFamily) {
      const check = dialog.getByRole('checkbox', { name: keyed ? single ? mysqlTransfer.mergeAcknowledge :
        mysqlTransfer.mixedAcknowledge : mysqlTransfer.mixedReplaceAcknowledge, exact: true });
      await expect(check).not.toBeChecked();
      await check.check();
    }
    await write.click();
  }
  await execute(keyed);
  await expect(action(split.next)).toBeEnabled();
  await expect(action(split.restore)).toHaveCount(0);
  await expect(preview).toBeDisabled();
  expect(await right.read('SELECT id, note FROM out_a ORDER BY id')).toEqual(keyed ?
    [{ id: 1, note: 'old' }, { id: 2, note: 'kept' }] : [{ id: 2, note: 'kept' }, { id: 4, note: 'source1' }]);
  expect(await right.read('SELECT id, ' + (keyed ? 'note' : 'label') + ' AS note FROM out_b ORDER BY id')).toEqual([
    { id: 1, note: keyed ? 'old' : 'source1' }, { id: 2, note: 'kept' },
  ]);
  expect(await right.read('SELECT id, note FROM members ORDER BY id')).toEqual([{ id: 1, note: 'source2' }, { id: 2, note: 'kept' }]);
  if (persist) {
    if (!keyed) await savePending();
    await action(sqlite ? sqliteTransfer.close : postgres ? postgresBatchTransfer.close : mysqlTransfer.close).click();
    await expect(dialog).toHaveCount(0);
    // 丢弃整个渲染进程的表单状态，再从传输菜单读取本地保存的方案。
    await page.reload();
    await (await fixture.command(sqlite ? sqliteTransfer.title : postgres ? postgresTransfer.title : mysqlDataTransferTitle)).click();
    if (postgres && keyed) await page.getByRole('button', { name: postgresBatchTransfer.open, exact: true }).click();
    const restored = postgres && !keyed ? page.getByRole('dialog', { name: postgresTransfer.title, exact: true }) : dialog;
    const profiles = restored.locator('details').filter({ has: page.getByText(profile.title, { exact: true }) });
    await profiles.getByText(profile.title, { exact: true }).click();
    await profiles.getByLabel(profile.select, { exact: true }).selectOption(name);
    await profiles.getByRole('button', { name: profile.apply, exact: true }).click();
    await expect(profiles).toContainText(profile.applied);
    if (postgres && !keyed) {
      await restored.getByRole('button', { name: transferStructure.open, exact: true }).click();
      const picker = page.getByRole('dialog', { name: transferStructure.open, exact: true });
      await expect(picker).toContainText(actual('out_a'));
      await picker.getByRole('button', { name: transferStructure.start, exact: true }).click();
      const structure = page.getByRole('dialog', { name: postgresStructure.title, exact: true });
      await structure.getByRole('button', { name: postgresStructure.run, exact: true }).click();
      await expect(structure.getByText(postgresStructure.finished, { exact: true })).toBeVisible();
      await structure.getByRole('button', { name: transferStructure.back, exact: true }).click();
      await expect(restored).toContainText(transferStructure.returned);
      await restored.getByRole('button', { name: postgresTransfer.preview, exact: true }).click();
      await expect(restored).toContainText(postgresTransfer.replacementRows(2, 1));
      const confirm = restored.getByLabel(postgresTransfer.confirm, { exact: true });
      const apply = restored.getByRole('button', { name: postgresTransfer.applyReplace, exact: true });
      await expect(confirm).toHaveValue('');
      await expect(apply).toBeDisabled();
      await confirm.fill(databases[1] + '.' + actual('out_a'));
      await restored.getByRole('button', { name: impact.inspect, exact: true }).click();
      const check = page.getByRole('dialog', { name: batch.title, exact: true });
      await check.getByRole('button', { name: batch.run, exact: true }).click();
      await expect(check).toContainText(batch.rightOnly + ' 2');
      await check.getByRole('button', { name: impact.back, exact: true }).click();
      await expect(confirm).toHaveValue('');
      await expect(apply).toBeDisabled();
      await confirm.fill(databases[1] + '.' + actual('out_a'));
      await apply.click();
      return;
    }
  } else await action(split.next).click();
  await expect(plan).toHaveCount(0);
  await expect(totals).toHaveCount(0);
  await execute(!keyed);
}

/** 中途改一次目标行，第三张追加表也必须保持未写，直到整批重新预览。 */
async function exerciseTransferRanges(info: TestInfo, fixture: Awaited<ReturnType<typeof comparisonFixture>>, dialog: Locator,
  actual: (name: string) => string, right: FixtureConnection, whole: boolean, separate: false | 'split' | 'save-split', verifyRejected: () => Promise<void>,
  beforeFinalPreview?: () => Promise<void>) {
  const { page, sqlite, postgres, mysqlFamily, databases } = fixture;
  const t = transferRanges, m = transferModes;
  const button = (name: string) => dialog.getByRole('button', { name, exact: true });
  await filterTransferInsert(fixture, dialog, actual);
  await button(m.open).click();
  const modes = page.getByRole('dialog', { name: m.open, exact: true });
  for (const source of ['route_a', 'route_b']) await modes.getByLabel(m.select(actual(source)), { exact: true }).check();
  await modes.getByLabel(m.set, { exact: true }).selectOption('replace');
  if (!postgres) await modes.getByLabel(m.full(2), { exact: true }).check();
  await modes.getByRole('button', { name: m.apply, exact: true }).click();

  const picker = page.getByRole('dialog', { name: t.open, exact: true });
  const action = (name: string) => picker.getByRole('button', { name, exact: true });
  const field = (name: string) => picker.getByLabel(name, { exact: true });
  const row = (name: string) => picker.getByRole('row').filter({ hasText: actual(name) });
  const first = field(t.choose(actual('route_a'))), second = field(t.choose(actual('route_b')));
  const apply = action(t.apply);
  async function open() {
    await button(t.open).click();
    await expect(picker.getByText(t.loading(2, 2), { exact: true })).toBeVisible();
    await expect(row('client_card')).toHaveCount(0);
    await expect(apply).toBeDisabled();
  }
  await open();
  await field(t.action).selectOption('source');
  await expect(row('route_a')).toContainText(t.noOrigin);
  await expect(first).toBeDisabled();
  await expect(row('route_b').getByRole('cell').last()).toContainText('label');
  await second.check();
  await expect(apply).toBeDisabled();
  await field(t.approve(1)).check();
  await apply.click();

  async function reuse() {
    await open();
    await action(t.copyFrom(actual('route_b'))).click();
    await expect(first).toBeDisabled();
    await expect(row('route_a')).toContainText(t.missing('label'));
    await expect(second).toBeDisabled();
    await row('route_a').getByText(t.columns, { exact: true }).click();
    await field(t.change(actual('route_a'), 'label')).selectOption('note');
    await first.check();
    await expect(row('route_a').getByRole('cell').last()).toContainText('source1');
    await field(t.search).fill('out_b');
    await expect(picker).toContainText(t.hidden(1));
    await expect(apply).toBeDisabled();
    await action(t.show).click();
    await field(t.approve(1)).check();
    await expect(apply).toBeEnabled();
    if (sqlite) await picker.screenshot({ path: info.outputPath('批量设置目标替换范围.png') });
    await apply.click();
  }
  await reuse();
  const confirm = dialog.getByRole('textbox', { name: sqlite ? sqliteTransfer.confirmReplace :
    postgres ? postgresBatchTransfer.confirm : mysqlTransfer.targetHint, exact: true });
  const write = button(sqlite ? sqliteTransfer.applyMixedReplace : postgres ? postgresBatchTransfer.applyBatchMixedReplace : mysqlTransfer.apply);
  const phrase = sqlite ? '替换 main' : databases[1];
  async function preview() {
    await button(sqlite ? sqliteTransfer.preview : postgres ? postgresBatchTransfer.preview : mysqlTransfer.preview).click();
    await expect(confirm).toHaveValue('');
    await expect(write).toBeDisabled();
    await confirm.fill(phrase);
    if (mysqlFamily) await dialog.getByRole('checkbox', { name: mysqlTransfer.mixedReplaceAcknowledge, exact: true }).check();
    await expect(write).toBeEnabled();
  }
  await preview();
  await open();
  await field(t.action).selectOption('whole');
  await action(t.select).click();
  await field(t.approveWhole(2)).check();
  await second.uncheck();
  await expect(field(t.approveWhole(1))).not.toBeChecked();
  await expect(apply).toBeDisabled();
  await action(t.cancel).click();
  await expect(confirm).toHaveValue(phrase);
  await expect(write).toBeEnabled();
  await open();
  await field(t.action).selectOption('whole');
  await first.check();
  await field(t.approveWhole(1)).check();
  await apply.click();
  await expect(confirm).toHaveCount(0);
  // 原用例恢复条件，新用例让第一对执行整表替换，第二对仍按目标条件删除。
  if (!whole) await reuse();
  await beforeFinalPreview?.();
  await preview();
  if (separate) return exerciseTransferSplit(info, fixture, dialog, actual, right, false, separate === 'save-split');
  if (whole) await reviewTransferImpact(dialog, true, sqlite ? info.outputPath('传输写入影响.png') : undefined);
  await expect(confirm).toHaveValue(phrase);
  if (whole) {
    await inspectBeforeWrite(info, fixture, dialog, actual, true, confirm, write);
    expect(await right.read('SELECT id FROM out_a ORDER BY id')).toEqual([{ id: 2 }, { id: 4 }]);
    await confirm.fill(phrase);
    if (mysqlFamily) await dialog.getByLabel(mysqlTransfer.mixedReplaceAcknowledge, { exact: true }).check();
    await expect(write).toBeEnabled();
  }
  await right.exec('UPDATE out_b SET id=6 WHERE id=4');
  await write.click();
  if (sqlite) await expect(dialog.getByText(/目标原记录或两端定义已变化.*整批已回滚/)).toBeVisible();
  else await expect(dialog.getByRole('alert')).toContainText(postgres ? '记录范围已变化' : '目标原有数据已变化');
  await verifyRejected();
  await preview();
  if (whole) await reviewTransferImpact(dialog, true);
  await write.click();
}

/** 先让两对表使用不同的主键，再复用普通字段。每次应用都回到真实传输清单，不能让取消或旧确认跨越修改。 */
async function exerciseTransferColumns(info: TestInfo, fixture: Awaited<ReturnType<typeof comparisonFixture>>,
  dialog: Locator, actual: (name: string) => string, confirm: Locator) {
  const { page, sqlite } = fixture;
  const labels = transferColumns;
  const picker = page.getByRole('dialog', { name: labels.open, exact: true });
  const button = (name: string) => picker.getByRole('button', { name, exact: true });
  const field = (name: string) => picker.getByLabel(name, { exact: true });
  const first = field(labels.pick(actual('route_a'))), second = field(labels.pick(actual('route_b')));
  const third = field(labels.pick(actual('client_card')));
  const apply = button(labels.apply);
  async function open(mode: keyof typeof labels.modes) {
    await dialog.getByRole('button', { name: labels.open, exact: true }).click();
    await expect(picker.getByText(labels.read(3, 3), { exact: true })).toBeVisible();
    await field(labels.action).selectOption(mode);
    await expect(apply).toBeDisabled();
  }
  await open('exclude');
  await expect(field(columns.choose('route_key'))).toHaveCount(0);
  await expect(field(columns.choose('id'))).toHaveCount(0);
  await field(columns.choose('audit_tag')).check();
  await first.check();
  await field(columns.choose('note')).check();
  await expect(first).not.toBeChecked();
  await expect(apply).toBeDisabled();
  await button(labels.cancel).click();
  await expect(confirm).toHaveValue(sqlite ? 'main' : fixture.databases[1]);
  await open('pair');
  await field(labels.source).selectOption('note');
  await field(labels.target).selectOption('audit_tag');
  await expect(first).toBeDisabled();
  await expect(picker).toContainText(labels.used('audit_tag'));
  await field(labels.target).selectOption('label');
  await first.check();
  await apply.click();
  await expect(confirm).toHaveCount(0);
  await open('copy');
  await field(columns.template).selectOption(actual('route_a'));
  await expect(first).toBeDisabled();
  await second.check();
  await expect(picker.getByRole('row').filter({ hasText: actual('route_b') })).toContainText('route_key → route_key');
  await apply.click();
  await open('common');
  await first.check();
  await expect(picker.getByRole('row').filter({ hasText: actual('route_a') })).toContainText('− note → label');
  await expect(picker.getByRole('row').filter({ hasText: actual('route_a') })).toContainText('+ note → note');
  await button(labels.cancel).click();
  await open('exclude');
  await field(labels.search).fill('audit');
  await field(columns.choose('audit_tag')).check();
  await first.check();
  await second.check();
  await expect(third).not.toBeChecked();
  await field(transferFilters.search).fill('out_b');
  await expect(picker).toContainText(transferFilters.hidden(1));
  await expect(apply).toBeDisabled();
  await button(transferFilters.show).click();
  await expect(apply).toBeEnabled();
  await apply.click();
  await open('fill');
  await expect(third).toBeDisabled();
  await second.check();
  await apply.click();
  await open('keep');
  await field(columns.choose('note')).check();
  await expect(first).toBeDisabled();
  await second.check();
  await expect(third).not.toBeChecked();
  if (sqlite) await picker.screenshot({ path: info.outputPath('批量设置传输字段.png') });
  await apply.click();
}

/** 一份清单最终有覆盖、完整读取、按异名列筛选三种范围。原有预览和未选表都须单独验证。 */
async function exerciseTransferFilters(info: TestInfo, fixture: Awaited<ReturnType<typeof comparisonFixture>>,
  dialog: Locator, actual: (name: string) => string, confirm: Locator) {
  const { page, sqlite } = fixture;
  const labels = transferFilters;
  const picker = page.getByRole('dialog', { name: labels.open, exact: true });
  const button = (name: string) => picker.getByRole('button', { name, exact: true });
  const field = (name: string) => picker.getByLabel(name, { exact: true });
  const choose = (name: string) => field(labels.choose(actual(name)));
  const first = choose('route_a'), second = choose('route_b'), third = choose('client_card');
  const apply = button(labels.apply);
  async function open() {
    await dialog.getByRole('button', { name: labels.open, exact: true }).click();
    await expect(picker.getByText(labels.loading(3, 3), { exact: true })).toBeVisible();
  }
  async function addCondition(value: string) {
    if (sqlite) {
      await button(sqliteBrowse.addFilter).click();
      await field(sqliteBrowse.filterColumn(1)).selectOption('note');
      await field(sqliteBrowse.filterValue(1)).fill(value);
    } else {
      await field(zh.table.text009).selectOption('note');
      await field(zh.table.text011).fill(value);
      await expect(apply).toBeDisabled();
      await button(zh.table.text013).click();
    }
  }
  await open();
  await addCondition('scope');
  await first.check();
  await button(labels.cancel).click();
  await expect(confirm).toHaveValue(sqlite ? 'main' : fixture.databases[1]);
  await open();
  await expect(button(labels.copyFrom(actual('route_a')))).toHaveCount(0);
  await addCondition('scope');
  await first.check();
  if (!sqlite) {
    await field(zh.table.text011).fill('pending');
    await expect(picker.getByText(labels.pending, { exact: true })).toBeVisible();
    await expect(first).not.toBeChecked();
    await expect(apply).toBeDisabled();
    await button(labels.reset).click();
    await addCondition('scope');
    await first.check();
  }
  await apply.click();
  await expect(confirm).toHaveCount(0);
  await open();
  await button(labels.copyFrom(actual('route_a'))).click();
  await expect(first).toBeDisabled();
  await expect(third).toBeDisabled();
  const row = picker.getByRole('row').filter({ hasText: actual('client_card') });
  await expect(row).toContainText(labels.missing('note'));
  await row.getByText(labels.columns, { exact: true }).click();
  await field(labels.change(actual('client_card'), 'note')).selectOption('description');
  await button(labels.select).click();
  await expect(second).toBeChecked();
  await expect(third).toBeChecked();
  await field(labels.search).fill('client_card');
  await expect(picker).toContainText(labels.hidden(1));
  await expect(apply).toBeDisabled();
  await button(labels.show).click();
  await expect(apply).toBeEnabled();
  if (sqlite) await picker.screenshot({ path: info.outputPath('批量设置来源筛选.png') });
  await apply.click();
  await open();
  await field(labels.action).selectOption('replace');
  await addCondition('excluded');
  await first.check();
  await apply.click();
  await open();
  await field(labels.action).selectOption('clear');
  await expect(picker).toContainText(labels.clearWarning);
  await second.check();
  await apply.click();
}

/** 第一对带有异名列和来源条件，第二对使用默认映射。通过真实比较入口建立可继续编辑的传输草稿。 */
async function openMappedDraft(fixture: Awaited<ReturnType<typeof comparisonFixture>>, actual: (name: string) => string) {
  const { command, page, text, names, databases, sqlite } = fixture;
  await (await command(text.title)).click();
  const single = page.getByRole('dialog', { name: text.title, exact: true });
  for (const [i, side] of [text.source, text.target].entries()) {
    await single.getByLabel(side + text.connection, { exact: true }).selectOption({ label: names[i] });
    if (!sqlite) await single.getByLabel(side + postgresDataCompareZh.database, { exact: true }).selectOption(databases[i]);
    await single.getByLabel(side + text.table, { exact: true }).selectOption(actual(i ? 'out_a' : 'route_a'));
  }
  await single.getByLabel(text.filterColumn, { exact: true }).fill('note');
  await single.getByLabel(text.filterTargetColumn, { exact: true }).fill('label');
  await single.getByLabel(text.filterValue, { exact: true }).fill('source0');
  await single.getByText(mapping.title, { exact: true }).click();
  for (const [source, target] of [['id', 'id'], ['note', 'label']]) {
    await single.getByLabel(mapping.source, { exact: true }).selectOption(source);
    await single.getByLabel(mapping.target, { exact: true }).selectOption(target);
    await single.getByRole('button', { name: mapping.add, exact: true }).click();
  }
  await single.getByRole('checkbox', { name: mapping.key + ' id', exact: true }).check();
  await single.getByRole('button', { name: batch.open, exact: true }).click();
  const multi = page.getByRole('dialog', { name: batch.title, exact: true });
  await multi.getByLabel(batch.source, { exact: true }).selectOption(actual('route_b'));
  await multi.getByLabel(batch.target, { exact: true }).selectOption(actual('out_b'));
  await multi.getByRole('button', { name: batch.add, exact: true }).click();
  await multi.getByRole('button', { name: batch.openTransferDraft, exact: true }).click();
}

/** 在传输中复用两对异名映射。核对 SQL、回执及返回时的目录变动，执行传输后再独立读取目标值。 */
async function renameTransferColumns(info: TestInfo, fixture: Awaited<ReturnType<typeof comparisonFixture>>,
  dialog: Locator, actual: (name: string) => string, right: FixtureConnection, keyed: boolean) {
  const { page, sqlite, postgres, mysqlFamily, targetDb } = fixture;
  const network = postgres ? postgresStructure : mysqlStructure;
  const oldName = keyed ? 'sku' : 'label', newName = keyed ? 'code' : 'note';
  const targets = keyed ? ['out_a', 'out_b'] : ['out_b', 'members'];
  await dialog.getByRole('button', { name: transferStructure.open, exact: true }).click();
  const pairs = page.getByRole('dialog', { name: transferStructure.open, exact: true });
  await pairs.getByRole('button', { name: transferStructure.start, exact: true }).click();
  const structure = page.getByRole('dialog', { name: sqlite ? sqliteStructure.title : network.title, exact: true });
  const parent = (name: string) => structure.getByRole('button', { name, exact: true });
  await parent(sqlite ? sqliteStructure.compare : network.run).click();
  await parent(renames.title).click();
  const picker = page.getByRole('dialog', { name: renames.title, exact: true });
  await expect(picker.getByLabel(renames.mode, { exact: true })).toHaveValue('comparison');
  await expect(picker.getByRole('option', { name: transferRenames.mode, exact: true })).toHaveCount(1);
  const action = (name: string) => picker.getByRole('button', { name, exact: true });
  await action(renames.fill(2)).click();
  await expect(picker).toContainText(renames.summary(2, 2));
  const apply = action(renames.apply);
  if (keyed) {
    await expect(apply).toBeDisabled();
    await expect(picker).toContainText('sku → code · ' + linked.key);
    await picker.getByLabel(transferRenames.acknowledge, { exact: true }).check();
    await picker.screenshot({ path: info.outputPath('复用传输字段映射.png') });
  }
  await apply.click();
  await parent(sqlite ? sqliteStructure.previewColumns : network.batchPlan).click();
  const confirmation = structure.getByLabel(sqlite ? sqliteStructure.columnConfirmation : network.batchConfirm, { exact: true });
  await expect(confirmation).toHaveValue('');
  const sql = (await structure.locator(mysqlFamily ? '.schema-compare-preview pre' : '.pg-create-sql').allTextContents()).join('\n');
  expect(sql.match(/RENAME COLUMN/gi)).toHaveLength(2);
  expect(sql).not.toMatch(/DROP |ADD COLUMN|source1/i);
  for (const name of targets) expect(sql).toContain(name);
  await confirmation.fill(sqlite ? 'main' : targetDb);
  if (mysqlFamily) await structure.getByRole('checkbox', { name: mysqlStructure.batchRisk, exact: true }).check();
  await parent(sqlite ? sqliteStructure.applyColumns : network.batchApply).click();
  await expect(parent(recheck.run)).toBeEnabled();
  await parent(transferStructure.back).click();
  const review = page.getByRole('dialog', { name: transferRenames.title, exact: true });
  await expect(review).toContainText(linked.summary(2));
  await expect(review.getByText(oldName + ' → ' + newName + (keyed ? ' · ' + linked.key : ''), { exact: true })).toHaveCount(keyed ? 2 : 3);
  if (!keyed) {
    await expect(review.getByRole('row').filter({ hasText: 'out_b' }).getByRole('cell').last()).toContainText('label → note');
    await expect(review).not.toContainText('source1');
    await review.screenshot({ path: info.outputPath('更新传输目标条件.png') });
  }
  const accept = review.getByRole('button', { name: transferRenames.apply, exact: true });
  // 只在独占库模拟旧列重现。保持选中一张可用表也不能绕过另一张的核对。
  if (keyed) {
    await right.exec('ALTER TABLE out_b ADD COLUMN sku INTEGER');
    await accept.click();
    await expect(review).toContainText(transferRenames.changed(actual('out_b')));
    const second = review.getByLabel(transferRenames.select(actual('route_b')), { exact: true });
    await second.uncheck();
    await expect(review).toContainText(linked.summary(1));
    await right.exec('ALTER TABLE out_b DROP COLUMN sku');
    await second.check();
  }
  await accept.click();
  await expect(dialog).toContainText(transferRenames.updated(2));
  await expect(dialog.getByRole('region', { name: impact.title, exact: true })).toHaveCount(0);
  expect(await right.read('SELECT ' + newName + ' FROM out_b ORDER BY id')).toEqual(keyed
    ? [{ code: 801 }, { code: 802 }] : [{ note: 'kept' }, { note: 'source1' }]);
}

/** 修改来源模拟预览后两端结构出现差异。先只同步勾选的列，回读目标确认没有提前传输记录。 */
async function repairTransferStructure(info: TestInfo, fixture: Awaited<ReturnType<typeof comparisonFixture>>,
  dialog: Locator, left: FixtureConnection, right: FixtureConnection, confirm: Locator, write: Locator) {
  const { sqlite, postgres, mysqlFamily, page, targetDb } = fixture;
  const network = postgres ? postgresStructure : mysqlStructure;
  const picker = page.getByRole('dialog', { name: transferStructure.open, exact: true });
  const choose = (name: string) => picker.getByRole('button', { name, exact: true });
  const open = dialog.getByRole('button', { name: transferStructure.open, exact: true });
  await open.click();
  await expect(picker).toContainText(transferStructure.summary(3, 3));
  await choose(transferStructure.cancel).click();
  await expect(confirm).toHaveValue(sqlite ? 'main' : targetDb);
  await expect(write).toBeEnabled();
  for (const [i, table] of ['route_a', 'route_b'].entries()) {
    await left.exec('ALTER TABLE ' + table + ' ADD COLUMN shared_added INTEGER');
    await left.exec('UPDATE ' + table + ' SET shared_added = ' + (87 + i));
  }
  await open.click();
  await picker.getByLabel(transferStructure.search, { exact: true }).fill('out_');
  await expect(picker).toContainText(transferStructure.hidden(1));
  await expect(choose(transferStructure.start)).toBeDisabled();
  await choose(transferStructure.only).click();
  await choose(transferStructure.reset).click();
  await expect(picker).toContainText(transferStructure.summary(2, 3));
  await picker.screenshot({ path: info.outputPath('从传输核对表结构.png') });
  await choose(transferStructure.start).click();
  const structure = page.getByRole('dialog', { name: sqlite ? sqliteStructure.title : network.title, exact: true });
  const parent = (name: string) => structure.getByRole('button', { name, exact: true });
  await expect(parent(batch.backToDataComparison)).toHaveCount(0);
  await parent(sqlite ? sqliteStructure.compare : network.run).click();
  if (!sqlite) await expect(structure.getByText(network.finished, { exact: true })).toBeVisible();
  await parent(browser.open).click();
  const report = page.getByRole('dialog', { name: browser.title, exact: true });
  const action = (name: string) => report.getByRole('button', { name, exact: true });
  await report.getByLabel(browser.search, { exact: true }).fill('shared_added');
  const rows = report.getByRole('table', { name: browser.rows }).locator('tbody tr');
  await expect(rows).toHaveCount(2);
  for (const name of ['out_a', 'out_b']) await expect(rows.filter({ hasText: name })).toHaveCount(1);
  await action(browser.selectAll).click();
  await action(browser.review).click();
  await action(browser.addSync).click();
  await parent(sqlite ? sqliteStructure.previewColumns : network.batchPlan).click();
  const approval = structure.getByLabel(sqlite ? sqliteStructure.columnConfirmation : network.batchConfirm, { exact: true });
  await expect(approval).toHaveValue('');
  const sql = (await structure.locator(mysqlFamily ? '.schema-compare-preview pre' : '.pg-create-sql').allTextContents()).join('\n');
  expect(sql.match(/shared_added/g)).toHaveLength(2);
  for (const name of ['out_a', 'out_b']) expect(sql).toContain(name);
  expect(sql).not.toMatch(/DROP|members|client_card/i);
  const apply = parent(sqlite ? sqliteStructure.applyColumns : network.batchApply);
  await expect(apply).toBeDisabled();
  await approval.fill(sqlite ? 'main' : targetDb);
  if (mysqlFamily) await structure.getByRole('checkbox', { name: mysqlStructure.batchRisk, exact: true }).check();
  await apply.click();
  if (mysqlFamily) await expect(structure.getByRole('region', { name: mysqlStructure.batchReceipt })).toContainText(mysqlStructure.batchDone);
  else await expect(structure.getByRole('status').filter({ hasText: sqlite ? sqliteColumnsMessages.committed : '已同步并核对 2 项' })).toBeVisible();
  await parent(transferStructure.back).click();
  await expect(dialog).toContainText(transferStructure.returned);
  await expect(confirm).toHaveCount(0);
  if (postgres) await expect(write).toHaveCount(0);
  else await expect(write).toBeDisabled();
  expect(await right.read('SELECT * FROM out_a ORDER BY id')).toEqual([
    { id: 1, note: 'old', shared_added: null }, { id: 2, note: 'kept', shared_added: null },
  ]);
  expect(await right.read('SELECT * FROM out_b')).toEqual([{ id: 2, note: 'kept', shared_added: null }]);
  expect(await right.read('SELECT * FROM members ORDER BY id')).toEqual([{ id: 1, note: 'old' }, { id: 2, note: 'kept' }]);
}

/** 每例独享两端目录，保留原记录并逐表回读，核对未勾选项和上一轮确认都不会多写。 */
async function transferPairedTables(info: TestInfo, operation: 'append' | 'merge' | 'draft' | 'filtered' | 'columns' | 'keys' | 'modes' | 'ranges' | 'whole' | 'split' | 'split-keys' | 'save-split' | 'save-keys', inspection?: 'primary' | 'split' | 'structure' | 'renames' | 'profile' | 'redirect') {
  const differentPrimary = inspection === 'primary';
  const originalNote = (index: number) => inspection === 'split' && index === 0 ? 'source0' : 'old';
  const fixture = await comparisonFixture(info, inspection === 'redirect');
  const { sqlite, postgres, mysqlFamily, page, open, names, databases, connect, command } = fixture;
  const pairs = [['route_a', 'out_a'], ['route_b', 'out_b'], ['client_card', 'members'], ['hold_src', 'hold_dst']];
  const previous = { id: 2, note: 'kept' };
  const splitKeys = operation === 'split-keys' || operation === 'save-keys';
  const modes = operation === 'modes' || splitKeys, byBusinessKey = operation === 'keys' || modes;
  const merging = operation === 'merge' || operation === 'columns' || byBusinessKey;
  const matches = (i: number) => byBusinessKey ? i < 3 : merging && i !== 1 && (operation === 'merge' || i !== 3);
  const separate = (operation === 'split' || operation === 'save-split') && operation;
  const whole = operation === 'whole' || !!separate, ranges = operation === 'ranges' || whole;
  const before = (i: number) => ranges && i < 2 ? [previous, { id: 4, note: 'source1' }]
    : matches(i) ? [{ id: 1, note: originalNote(i) }, previous] : [previous];
  const actual = (name: string) => postgres ? '"public"."' + name + '"' : name;
  let renamed = false;
  const column = (table: string) => (operation === 'draft' && table === 'out_a' ||
    ranges && !renamed && (table === 'out_b' || inspection === 'renames' && table === 'members')) ? 'label'
    : operation === 'filtered' && ['client_card', 'members'].includes(table) ? 'description' : 'note';
  const primary = (table: string) => operation === 'columns' && ['route_b', 'out_b'].includes(table) ? 'route_key' : 'id';
  const selectRows = (table: string) => 'SELECT ' + primary(table) + ' AS id, ' + column(table) + ' AS note FROM ' + table + ' ORDER BY id';
  const left = await open(0);
  let right: FixtureConnection | undefined;
  try {
    right = await open(1);
    for (const [i, [source, target]] of pairs.entries()) {
      if (byBusinessKey && i < 2) {
        const identity = mysqlFamily ? ' AUTO_INCREMENT' : postgres ? ' GENERATED BY DEFAULT AS IDENTITY (START WITH 30)' : '';
        const create = (table: string, key: string) => 'CREATE TABLE ' + table +
          ' (id INTEGER' + (modes && table === target ? identity : '') + ' PRIMARY KEY, shop INTEGER NOT NULL, ' +
          key + ' INTEGER NOT NULL, note VARCHAR(32))' +
          (mysqlFamily ? ' ENGINE=InnoDB' : '');
        await left.exec(create(source, 'code'));
        await right.exec(create(target, 'sku'));
        await right.exec('CREATE UNIQUE INDEX stock_' + (i ? 'b' : 'a') + ' ON ' + target + (i ? '(sku, shop)' : '(shop, sku)'));
        await left.exec("INSERT INTO " + source + " VALUES (8,41,801,'source" + i + "')," +
          (modes ? i ? "(9,42,801,'source1'),(10,43,801,'excluded')" : "(9,42,801,'new')" : "(3,42,801,'new')"));
        await right.exec("INSERT INTO " + target + " VALUES (1,41,801,'old'),(2,41,802,'kept')");
        continue;
      }
      if (operation === 'columns') {
        const create = (table: string) => 'CREATE TABLE ' + table + ' (' + primary(table) +
          " INTEGER PRIMARY KEY, note VARCHAR(32) DEFAULT 'default-note', audit_tag VARCHAR(32) DEFAULT 'new-audit'" +
          (table === target ? ", label VARCHAR(32) DEFAULT 'default-label'" : '') + ')' + (mysqlFamily ? ' ENGINE=InnoDB' : '');
        await left.exec(create(source));
        await right.exec(create(target));
        await left.exec("INSERT INTO " + source + " VALUES (1,'source" + i + "','source-audit')");
        await right.exec("INSERT INTO " + target + " VALUES (2,'kept','untouched','prior')");
        if (matches(i)) await right.exec("INSERT INTO " + target + " VALUES (1,'old','existing-audit','old-label')");
        continue;
      }
      const create = (table: string) => 'CREATE TABLE ' + table + ' (id INTEGER PRIMARY KEY, ' + column(table) + ' VARCHAR(32))' +
        (mysqlFamily ? ' ENGINE=InnoDB' : '');
      // 异主键表按 note 定位来源、按 id 定位目标。MySQL 系列只让首表异键，其余表同时验证默认配对。
      await left.exec(differentPrimary && (!mysqlFamily || i === 0) ? 'CREATE TABLE ' + source + ' (id INTEGER NOT NULL, note VARCHAR(32) PRIMARY KEY)' +
        (mysqlFamily ? ' ENGINE=InnoDB' : '') : create(source));
      await right.exec(create(target));
      if (ranges && i < 2) {
        await left.exec("INSERT INTO " + source + " VALUES (1,'source1')" + (i ? ",(3,'excluded')" : ''));
        await right.exec("INSERT INTO " + target + " VALUES (4,'source1')");
      }
      else if (operation === 'filtered') await left.exec("INSERT INTO " + source + " VALUES (1,'scope'),(3,'excluded')");
      else await left.exec("INSERT INTO " + source + " VALUES (1,'source" + i + "')");
      await right.exec("INSERT INTO " + target + " VALUES (2,'kept')");
      if (matches(i)) await right.exec("INSERT INTO " + target + " VALUES (1,'" + originalNote(i) + "')");
    }
    if (operation === 'draft') await left.exec("INSERT INTO route_a VALUES (3,'excluded')");
    await connect();
    const title = sqlite ? sqliteTransfer.title : postgres ? postgresBatchTransfer.title : mysqlDataTransferTitle;
    const dialog = page.getByRole('dialog', { name: title, exact: true });
    const button = (name: string) => dialog.getByRole('button', { name, exact: true });
    const field = (name: string) => dialog.getByLabel(name, { exact: true });
    const region = dialog.getByRole('region', { name: rules.transfer, exact: true });
    const mode = dialog.getByRole('combobox', {
      name: sqlite ? sqliteTransfer.scope : postgres ? postgresBatchTransfer.mode : mysqlTransfer.mode, exact: true,
    });
    const select = region.getByRole('button', { name: rules.select, exact: true });
    const add = region.getByRole('button', { name: rules.apply, exact: true });
    const paste = region.getByRole('button', { name: rules.paste, exact: true });
    const list = region.getByLabel(rules.listInput, { exact: true });
    async function openDirect(writeMode: 'append' | 'merge') {
      await (await command(postgres ? postgresTransfer.title : title)).click();
      if (postgres) await page.getByRole('button', { name: postgresBatchTransfer.open, exact: true }).click();
      if (sqlite) {
        // 同文件两行分别可选，合在一起会改写另一行的来源。搜索隐藏其中一行后仍须拒绝加入。
        await field(sqliteTransfer.source).selectOption({ label: names[1] });
        await field(sqliteTransfer.target).selectOption({ label: names[1] });
        await paste.click();
        await list.fill('out_a\tout_b\nout_b\tmembers');
        await select.click();
        await field(rules.search).fill('members');
        await expect(region.getByRole('alert')).toHaveText(rules.overlap('out_b'));
        await expect(add).toBeDisabled();
        await field(sqliteTransfer.source).selectOption({ label: names[0] });
        await expect(list).toHaveCount(0);
      } else if (postgres) {
        for (const [i, side] of [postgresBatchTransfer.source, postgresBatchTransfer.target].entries()) {
          await field(side + postgresDataCompareZh.connection).selectOption({ label: names[i] });
          await field(side + postgresDataCompareZh.database).selectOption(databases[i]);
        }
        await button(postgresBatchTransfer.load).click();
      } else {
        for (const [i, side] of [mysqlTransfer.source, mysqlTransfer.target].entries()) {
          await field(side + ' ' + mysqlTransfer.connection).selectOption({ label: names[i] });
          await expect(field(side + ' ' + mysqlTransfer.database)).toHaveValue(databases[i]);
        }
        await button(mysqlTransfer.load).click();
      }
      await mode.selectOption(writeMode === 'append' ? 'merge' : 'append');
      if (mysqlFamily) await button(mysqlTransfer.loadTargets).click();
      await paste.click();
      await list.fill('hold_src\thold_dst');
      await select.click();
      await expect(add).toBeEnabled();
      await mode.selectOption(writeMode);
      await expect(list).toHaveCount(0);
      await button(rules.open).click();
      await field(rules.sourcePrefix).fill('route_');
      await field(rules.targetPrefix).fill('out_');
      await select.click();
      for (const [source, target] of pairs.slice(0, 2)) await expect(field(rules.choose(actual(source), actual(target)))).toBeChecked();
      await add.click();
    }
    if (operation === 'draft') {
      await openMappedDraft(fixture, actual);
      // 预览前进入结构比较，只选异名表。返回后仍按原有 note → label 映射与来源条件写入。
      await button(transferStructure.open).click();
      const picker = page.getByRole('dialog', { name: transferStructure.open, exact: true });
      await picker.getByRole('checkbox', { name: transferStructure.choose(actual('route_b'), actual('out_b')), exact: true }).uncheck();
      await picker.getByRole('button', { name: transferStructure.start, exact: true }).click();
      const network = postgres ? postgresStructure : mysqlStructure;
      const comparison = page.getByRole('dialog', { name: sqlite ? sqliteStructure.title : network.title, exact: true });
      await expect(comparison.getByRole('button', { name: sqlite ? sqliteStructure.compare : network.run, exact: true })).toBeEnabled();
      await comparison.getByRole('button', { name: transferStructure.back, exact: true }).click();
      await expect(dialog).toContainText(transferStructure.returned);
    } else await openDirect(merging ? 'merge' : 'append');
    if (byBusinessKey) await exerciseTransferKeys(info, fixture, dialog, actual, undefined, modes);
    async function pairLabel(source: string) {
      const t = transferColumns;
      await button(t.open).click();
      const picker = page.getByRole('dialog', { name: t.open, exact: true });
      await picker.getByLabel(t.action, { exact: true }).selectOption('pair');
      await picker.getByLabel(t.source, { exact: true }).selectOption('note');
      await picker.getByLabel(t.target, { exact: true }).selectOption('label');
      await picker.getByLabel(t.pick(actual(source)), { exact: true }).check();
      await picker.getByRole('button', { name: t.apply, exact: true }).click();
    }
    if (ranges) await pairLabel('route_b');
    const review = button(sqlite ? sqliteTransfer.preview : postgres ? postgresBatchTransfer.preview : mysqlTransfer.preview);
    const confirm = dialog.getByRole('textbox', {
      name: sqlite ? sqliteTransfer.confirm : postgres ? postgresBatchTransfer.confirm : mysqlTransfer.targetHint, exact: true,
    });
    const write = button(sqlite ? sqliteTransfer.apply : postgres ? postgresBatchTransfer.applyBatchWrite : mysqlTransfer.apply);
    const acknowledge = async (mixed = false) => {
      await confirm.fill(sqlite ? 'main' : databases[1]);
      if (mysqlFamily) await dialog.getByRole('checkbox', {
        name: mixed ? mysqlTransfer.mixedAcknowledge : merging ? mysqlTransfer.mergeAcknowledge : mysqlTransfer.appendAcknowledge, exact: true,
      }).check();
      await expect(write).toBeEnabled();
    };
    if (differentPrimary && mysqlFamily) {
      // 默认合并须完整配对两端主键。先核对拦截，再明确选择目标主键，其余表保持自动映射。
      await review.click();
      await expect(dialog.getByRole('alert')).toContainText('主键须与源主键完整配对');
      await expect(confirm).toHaveCount(0);
      await dialog.getByRole('combobox', { name: mysqlTransfer.mappingTable, exact: true }).selectOption('route_a');
      await button(mysqlTransfer.loadFields).click();
      await dialog.getByRole('combobox', { name: mysqlTransfer.matchKey, exact: true }).selectOption('key:PRIMARY');
      await button(mysqlTransfer.saveMapping).click();
    }
    await review.click();
    await acknowledge();
    await paste.click();
    await field(rules.format).selectOption('csv');
    await list.fill('route_a,members\nhold_src,out_a\nclient_card,members\nhold_src,hold_dst');
    await expect(region.getByText(rules.unavailableSource, { exact: true })).toBeVisible();
    await expect(region.getByText(rules.unavailableTarget, { exact: true })).toBeVisible();
    await field(rules.choose(actual('client_card'), actual('members'))).check();
    if (operation === 'append') await region.screenshot({ path: info.outputPath('传输清单配对.png') });
    await add.click();
    // 原预览及确认必须同时失效，新加入的映射不能沿用先前已确认的两表写入。
    await expect(confirm).toHaveCount(0);
    if (ranges && inspection === 'renames') await pairLabel('client_card');
    for (const [i, [, target]] of pairs.entries()) expect(await right.read(selectRows(target))).toEqual(before(i));
    await review.click();
    await expect(confirm).toHaveValue('');
    await expect(write).toBeDisabled();
    await acknowledge();
    if (inspection === 'structure') {
      await repairTransferStructure(info, fixture, dialog, left, right, confirm, write);
      await review.click();
      await expect(confirm).toHaveValue('');
      await expect(write).toBeDisabled();
      await acknowledge();
    }
    if (differentPrimary) {
      await button(impact.inspectAll).click();
      const check = page.getByRole('dialog', { name: batch.title, exact: true });
      const row = (name: string) => check.getByRole('row').filter({ hasText: actual(name) });
      await expect(row('route_a')).toContainText(batch.customFields(2));
      await expect(row('client_card')).toContainText(batch.customFields(2));
      await check.getByRole('button', { name: batch.run, exact: true }).click();
      await expect(row('route_a')).toContainText(batch.different + ' 1');
      await expect(row('route_b')).toContainText(batch.leftOnly + ' 1');
      await expect(row('client_card')).toContainText(batch.different + ' 1');
      await check.getByRole('button', { name: impact.back, exact: true }).click();
      await expect(confirm).toHaveValue('');
      await expect(write).toBeDisabled();
      await acknowledge();
    }
    if (operation === 'filtered' || operation === 'columns' || byBusinessKey) {
      if (operation === 'filtered') await exerciseTransferFilters(info, fixture, dialog, actual, confirm);
      else if (modes) {
        await filterTransferInsert(fixture, dialog, actual);
        await expect(confirm).toHaveCount(0);
        await review.click();
        await acknowledge();
        await exerciseTransferModes(info, fixture, dialog, actual, confirm);
      }
      else if (operation === 'keys') {
        await exerciseTransferKeys(info, fixture, dialog, actual, confirm);
        if (inspection === 'renames') {
          await renameTransferColumns(info, fixture, dialog, actual, right, true);
          renamed = true;
        }
      }
      else await exerciseTransferColumns(info, fixture, dialog, actual, confirm);
      await review.click();
      await expect(confirm).toHaveValue('');
      await expect(write).toBeDisabled();
      await acknowledge(modes);
      if (modes) await reviewTransferImpact(dialog, false);
      if (operation === 'modes') {
        await inspectBeforeWrite(info, fixture, dialog, actual, false, confirm, write);
        for (const [i, [, target]] of pairs.entries()) expect(await right.read(selectRows(target))).toEqual(before(i));
        await acknowledge(true);
      }
    }
    if (inspection === 'profile' || inspection === 'redirect') {
      const t = profileTables, profile = sqlite ? sqliteProfiles : postgres ? postgresBatchProfiles : mysqlProfiles;
      const profiles = dialog.locator('details').filter({ has: page.getByText(profile.title, { exact: true }) });
      const title = '按表载入测试';
      await profiles.getByText(profile.title, { exact: true }).click();
      const name = profiles.getByLabel(profile.name, { exact: true });
      await name.fill(title);
      await profiles.getByRole('button', { name: profile.add, exact: true }).click();
      await expect(profiles).toContainText(profile.saved);
      const openPicker = profiles.getByRole('button', { name: t.open, exact: true });
      const picker = page.getByRole('dialog', { name: t.open, exact: true });
      const action = (name: string) => picker.getByRole('button', { name, exact: true });
      const row = (i: number) => picker.getByLabel(t.choose(actual(pairs[i][0]), actual(pairs[i][1])), { exact: true });
      await openPicker.click();
      await row(0).check();
      await action(transferStructure.cancel).click();
      await expect(write).toBeEnabled();
      if (inspection === 'profile') {
        // 核对时有三张表，载入时少了一张。拒绝整次修改，原预览和勾选的方案均保留。
        await openPicker.click();
        await row(2).check();
        await right.exec('ALTER TABLE members RENAME TO unavailable');
        await action(t.apply).click();
        await expect(picker.getByRole('alert')).toContainText('members');
        await action(transferStructure.cancel).click();
        await expect(write).toBeEnabled();
        await openPicker.click();
        await expect(row(2)).toBeDisabled();
        await expect(picker).toContainText(t.missingTarget);
        await action(t.pick).click();
        await expect(row(2)).not.toBeChecked();
        await picker.getByLabel(transferStructure.search, { exact: true }).fill('out_b');
        await expect(action(t.apply)).toBeDisabled();
        await action(transferStructure.reset).click();
        await expect(row(0)).toBeChecked();
        await expect(row(1)).toBeChecked();
        await picker.screenshot({ path: info.outputPath('按表载入传输方案.png') });
      } else {
        await left.exec('CREATE TABLE out_b (id INTEGER PRIMARY KEY, note VARCHAR(32))' + (mysqlFamily ? ' ENGINE=InnoDB' : ''));
        if (sqlite) await field(sqliteTransfer.target).selectOption({ label: names[0] });
        else if (postgres) {
          await field(postgresBatchTransfer.target + postgresDataCompareZh.connection).selectOption({ label: names[0] });
          await field(postgresBatchTransfer.target + postgresDataCompareZh.database).selectOption(databases[0]);
        } else await field(mysqlTransfer.target + ' ' + mysqlTransfer.connection).selectOption({ label: names[0] });
        await openPicker.click();
        await row(1).check();
        await picker.getByLabel(t.destination, { exact: true }).selectOption('current');
        await expect(row(0)).toBeDisabled();
        await expect(row(1)).not.toBeChecked();
        await expect(action(t.apply)).toBeDisabled();
        await row(1).check();
        await picker.screenshot({ path: info.outputPath('换库载入单表.png') });
      }
      await action(t.apply).click();
      await expect(picker).toHaveCount(0);
      await expect(name).toHaveValue('');
      await expect(openPicker).toBeDisabled();
      await expect(profiles.getByRole('button', { name: profile.update, exact: true })).toBeDisabled();
      await expect(confirm).toHaveCount(0);
      await review.click();
      if (inspection === 'profile') {
        await expect(confirm).toHaveValue('');
        await expect(write).toBeDisabled();
        await acknowledge();
        await write.click();
      } else {
        const singleConfirm = field(sqlite ? sqliteTransfer.confirmTable : postgres ? postgresTransfer.confirm : mysqlTransfer.targetHint);
        const singleWrite = postgres ? button(postgresTransfer.applyMerge) : write;
        await expect(singleConfirm).toHaveValue('');
        await expect(singleWrite).toBeDisabled();
        await singleConfirm.fill(sqlite ? 'main.out_b' : databases[0] + (postgres ? '.' + actual('out_b') : ''));
        if (mysqlFamily) await field(mysqlTransfer.mergeAcknowledge).check();
        await singleWrite.click();
      }
    } else if (ranges) {
      await exerciseTransferRanges(info, fixture, dialog, actual, right, whole, separate, async () => {
        for (const [i, [, target]] of pairs.entries()) {
          const expected = i === 1 ? [previous, { id: 6, note: 'source1' }] : before(i);
          expect(await right!.read(selectRows(target))).toEqual(expected);
        }
      }, inspection === 'renames' ? async () => {
        await renameTransferColumns(info, fixture, dialog, actual, right!, false);
        renamed = true;
      } : undefined);
    } else if (inspection === 'split') await splitAfterComparison(info, fixture, dialog, actual, right);
    else if (splitKeys) await exerciseTransferSplit(info, fixture, dialog, actual, right, true, operation === 'save-keys');
    else await write.click();
    const finished = postgres && operation === 'save-split' ? page.getByRole('dialog', { name: postgresTransfer.title, exact: true }) : dialog;
    await expect(finished.getByRole('button', { name: batch.openTransferScope, exact: true })).toBeEnabled();
    if (inspection === 'profile') await right.exec('ALTER TABLE unavailable RENAME TO members');
    if (inspection === 'redirect') expect(await left.read(selectRows('out_b'))).toEqual([{ id: 1, note: 'source1' }]);
    for (const [i, [, target]] of pairs.entries()) {
      if (inspection === 'redirect' || inspection === 'profile' && i === 2) {
        expect(await right.read(selectRows(target))).toEqual(before(i));
        continue;
      }
      if (ranges && i < 2) {
        expect(await right.read(selectRows(target))).toEqual([{ id: 1, note: 'source1' }, ...whole && !i ? [] : [previous]]);
        continue;
      }
      if (modes && i < 2) {
        // 更新不补入，补入不覆盖。新行由目标分配主键，第三条来源记录必须被筛选掉。
        expect(await right.read('SELECT id, shop, sku, note FROM ' + target + ' ORDER BY id')).toEqual([
          { id: 1, shop: 41, sku: 801, note: i ? 'old' : 'source0' },
          { id: 2, shop: 41, sku: 802, note: 'kept' },
          ...i ? [{ id: postgres ? 30 : 3, shop: 42, sku: 801, note: 'source1' }] : [],
        ]);
        continue;
      }
      if (operation === 'keys' && i < 2) {
        expect(await right.read('SELECT id, shop, ' + (renamed ? 'code AS sku' : 'sku') + ', note FROM ' + target + ' ORDER BY id')).toEqual([
          { id: 1, shop: 41, sku: 801, note: 'source' + i },
          { id: 2, shop: 41, sku: 802, note: 'kept' },
          { id: 3, shop: 42, sku: 801, note: 'new' },
        ]);
        continue;
      }
      if (operation === 'columns') {
        const changed = [
          { id: 1, note: 'old', audit_tag: 'existing-audit', label: 'source0' },
          { id: 1, note: 'default-note', audit_tag: 'new-audit', label: 'source1' },
          { id: 1, note: 'source2', audit_tag: 'source-audit', label: 'old-label' },
        ];
        const untouched = { id: 2, note: 'kept', audit_tag: 'untouched', label: 'prior' };
        const query = 'SELECT ' + primary(target) + ' AS id, note, audit_tag, label FROM ' + target + ' ORDER BY id';
        expect(await right.read(query)).toEqual(i === 3 ? [untouched] : [changed[i], untouched]);
        continue;
      }
      if (inspection === 'structure' && i < 2) {
        expect(await right.read('SELECT id, shared_added FROM ' + target + ' ORDER BY id')).toEqual([
          { id: 1, shared_added: 87 + i }, { id: 2, shared_added: null },
        ]);
      }
      const kept = { id: 1, note: 'scope' }, excluded = { id: 3, note: 'excluded' };
      const expected = operation === 'filtered' ? [[previous, excluded], [kept, previous, excluded], [kept, previous], [previous]][i]
        : i === 3 ? before(i) : [{ id: 1, note: 'source' + i }, previous];
      expect(await right.read(selectRows(target))).toEqual(expected);
    }
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
    if (!sqlite) {
      if (inspection === 'redirect') await left.exec('DROP TABLE out_b');
      await left.exec('DROP TABLE ' + pairs.map(pair => pair[0]).join(', '));
      await right.exec('DROP TABLE ' + pairs.map(pair => pair[1]).join(', '));
    }
  } catch (error) { retainOwnedDesktopResources(info); throw error; }
  finally { await right?.close(); await left.close(); }
}

test('粘贴表对清单核对冲突，按清单顺序比较异名表并带入结构比较追加表对', async ({}, info) => {
  const { sqlite, postgres, mysqlFamily, page, open, names, databases, connect, text, command } = await comparisonFixture(info);
  const actual = (name: string) => postgres ? '"public"."' + name + '"' : name;
  const pairs = [['list_seed', 'list_seed'], ['purchases', 'ledger_2026'], ['clients', 'accounts'], ['archive_note', 'note_index']];
  const left = await open(0);
  let right: FixtureConnection | undefined;
  try {
    right = await open(1);
    for (const [source, target] of pairs) {
      const suffix = mysqlFamily ? ' ENGINE=InnoDB' : '';
      const create = (table: string, extra = '') => 'CREATE TABLE ' + table + ' (id INTEGER PRIMARY KEY, note VARCHAR(32)' + extra + ')' + suffix;
      await left.exec(create(source, source === 'archive_note' ? ', extra_value INTEGER' : ''));
      await right.exec(create(target));
      await left.exec("INSERT INTO " + source + " (id, note) VALUES (1,'source')");
      await right.exec("INSERT INTO " + target + " VALUES (1,'original')");
    }
    if (postgres) {
      // public 下的同名表已配对，仍须阻止短名误选另一个 schema。
      await left.exec('CREATE SCHEMA pair_shadow');
      await left.exec('CREATE TABLE pair_shadow.list_seed (id INTEGER PRIMARY KEY)');
    }
    await connect();
    await (await command(text.title)).click();
    const single = page.getByRole('dialog', { name: text.title, exact: true });
    for (const [i, side] of [text.source, text.target].entries()) {
      await single.getByLabel(side + text.connection, { exact: true }).selectOption({ label: names[i] });
      if (!sqlite) await single.getByLabel(side + postgresDataCompareZh.database, { exact: true }).selectOption(databases[i]);
      await single.getByLabel(side + text.table, { exact: true }).selectOption(actual('list_seed'));
    }
    await single.getByRole('button', { name: batch.open, exact: true }).click();
    const overview = page.getByRole('dialog', { name: batch.title, exact: true });
    const button = (scope: Locator, name: string) => scope.getByRole('button', { name, exact: true });
    const table = overview.getByRole('table', { name: batch.result, exact: true }).locator('tbody tr');
    await expect(table).toHaveCount(1);
    await button(overview, rules.paste).click();
    const preview = page.getByRole('region', { name: rules.listTitle, exact: true });
    const field = (name: string) => preview.getByLabel(name, { exact: true });
    const input = field(rules.listInput), apply = button(preview, rules.apply);
    await expect(input).toBeFocused();
    await input.fill('list_seed');
    await field(rules.sameName).check();
    await expect(preview.getByText(postgres ? rules.ambiguousSource : rules.unavailableSource, { exact: true })).toBeVisible();
    await field(rules.sameName).uncheck();
    await input.fill('archive_note\tlist_seed');
    await expect(preview.getByText(rules.unavailableTarget, { exact: true })).toBeVisible();
    await input.fill('purchases\taccounts\nclients\taccounts');
    await field(rules.search).fill('clients');
    await expect(preview.getByText(rules.duplicate, { exact: true })).toBeVisible();
    await expect(button(preview, rules.select)).toBeDisabled();
    await input.fill('purchases\tledger_2026\n"未闭合');
    await expect(preview.getByRole('alert')).toHaveText(rules.badQuotes);
    await expect(apply).toBeDisabled();
    const source = postgres ? 'public.purchases' : 'purchases';
    const list = ['来源\t目标', source + '\tledger_2026', 'clients\tACCOUNTS', (postgres ? 'public.list_seed' : 'list_seed') + '\taccounts',
      'archive_note\tmissing_table', 'missing_src\taccounts', '拼错列数'].join('\n');
    await input.fill(list);
    await field(rules.header).check();
    await button(preview, rules.select).click();
    await expect(apply).toBeEnabled();
    await field(rules.ignoreCase).check();
    await expect(apply).toBeDisabled();
    await expect(preview.getByText(rules.listCount(6, 4), { exact: true })).toBeVisible();
    await expect(preview.getByText(rules.unavailableSource, { exact: true })).toBeVisible();
    await expect(preview.getByText(rules.missingSource, { exact: true })).toBeVisible();
    await expect(preview.getByText(rules.missing, { exact: true })).toBeVisible();
    await expect(preview.getByText(rules.invalidPair, { exact: true })).toBeVisible();
    await button(preview, rules.select).click();
    await expect(field(rules.choose(actual('purchases'), actual('ledger_2026')))).toBeChecked();
    await expect(field(rules.choose(actual('clients'), actual('accounts')))).toBeChecked();
    await field(rules.search).fill('accounts');
    await expect(preview.getByRole('status')).toHaveText(rules.summary(2, 31, 1));
    await preview.screenshot({ path: info.outputPath('粘贴表对清单.png') });
    await apply.click();
    await expect(table).toHaveCount(3);
    for (const [i, [a, b]] of pairs.slice(0, 3).entries()) {
      await expect(table.nth(i).getByRole('cell').nth(1)).toHaveText(actual(a));
      await expect(table.nth(i).getByRole('cell').nth(2)).toHaveText(actual(b));
    }
    await button(overview, batch.run).click();
    await expect(table.filter({ hasText: batch.different + ' 1' })).toHaveCount(3);
    await button(overview, batch.comparePairedStructures).click();
    const structure = page.getByRole('dialog', {
      name: sqlite ? sqliteStructure.title : postgres ? postgresStructure.title : mysqlStructure.title, exact: true,
    });
    await button(structure, rules.paste).click();
    await field(rules.format).selectOption('csv');
    await input.fill('"archive_note","note_index"');
    await field(rules.choose(actual('archive_note'), actual('note_index'))).check();
    await apply.click();
    await button(structure, sqlite ? sqliteStructure.compare : postgres ? postgresStructure.run : mysqlStructure.run).click();
    await button(structure, browser.open).click();
    const detail = page.getByRole('dialog', { name: browser.title, exact: true });
    const full = await saveStructureBatchReport(detail, info);
    expect(full.comparisons.map(entry => {
      if (entry.status !== 'compared' && !(entry.status === 'summary' && entry.reason === 'same')) throw Error('未读取所选表对');
      const pair = entry.status === 'compared' ? entry.report : entry;
      return [pair.source.table, pair.target.table];
    }).sort()).toEqual(pairs.map(pair => pair.map(actual)).sort());
    const extra = detail.getByRole('table', { name: browser.rows }).getByRole('row').filter({ hasText: 'extra_value' });
    await expect(extra).toContainText('archive_note');
    await expect(extra).toContainText('note_index');
    for (const [, target] of pairs) expect(await right.read('SELECT * FROM ' + target)).toEqual([{ id: 1, note: 'original' }]);
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
    if (!sqlite) {
      if (postgres) {
        await left.exec('DROP TABLE pair_shadow.list_seed');
        await left.exec('DROP SCHEMA pair_shadow');
      }
      await left.exec('DROP TABLE ' + pairs.map(pair => pair[0]).join(', '));
      await right.exec('DROP TABLE ' + pairs.map(pair => pair[1]).join(', '));
    }
  } catch (error) { retainOwnedDesktopResources(info); throw error; }
  finally { await right?.close(); await left.close(); }
});

test('浏览多对象结构差异，按定义筛选并跨表选摘，同名字段互不干扰且保留同步勾选', async ({}, info) => {
  const fixture = await comparisonFixture(info);
  const { sqlite, postgres, mysqlFamily, page, open } = fixture;
  const table = (suffix: string) => postgres ? '"public"."report_' + suffix + '"' : 'report_' + suffix;
  const left = await open(0);
  let right: FixtureConnection | undefined;
  try {
    right = await open(1);
    for (const suffix of ['a', 'b']) {
      const prefix = 'CREATE TABLE report_' + suffix + ' (id INTEGER PRIMARY KEY, note VARCHAR(';
      const extra = suffix === 'a' ? Array.from({ length: 26 }, (_, i) => ', field_' + i + ' INTEGER').join('') : '';
      const engine = mysqlFamily ? ' ENGINE=InnoDB' : '';
      await left.exec(prefix + "60) DEFAULT 'new_label', shared_added INTEGER" + extra + ')' + engine);
      await right.exec(prefix + "30) DEFAULT 'old_label', local_only INTEGER)" + engine);
    }
    await right.exec('INSERT INTO report_a (id,local_only) VALUES (1,42)');
    const structure = await compareStructurePairs(fixture, table('a'));
    const syncChoice = structure.getByRole('checkbox', { name: sqliteStructure.selectColumn('report_a', 'shared_added'), exact: true });
    if (sqlite) {
      await structure.getByText(sqliteStructure.columnChanges, { exact: true }).first().click();
      await syncChoice.check();
    }
    await structure.getByRole('button', { name: browser.open, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: browser.title, exact: true });
    const field = (name: string) => dialog.getByLabel(name, { exact: true });
    const button = (name: string) => dialog.getByRole('button', { name, exact: true });
    const rows = dialog.getByRole('table', { name: browser.rows }).locator('tbody tr');
    await expect(rows).toHaveCount(25);
    await field(browser.jump).fill('2');
    await button(browser.go).click();
    await expect(dialog.getByText(browser.page(2, 2), { exact: true })).toBeVisible();
    await field(browser.search).fill('SHARED_ADDED');
    await field(browser.category).selectOption(postgres ? 'column' : 'columns');
    await field(browser.status).selectOption('added');
    await field(browser.definition).fill('int');
    await field(browser.side).selectOption('target');
    await expect(dialog.getByText(browser.noRows)).toBeVisible();
    await expect(button(browser.exportMatches)).toBeDisabled();
    await field(browser.side).selectOption('source');
    await expect(rows).toHaveCount(2);
    await rows.first().getByRole('checkbox').check();
    await rows.first().getByRole('button').click();
    await expect(dialog.getByRole('region', { name: browser.source })).toContainText(/int/i);
    await expect(dialog.getByRole('region', { name: browser.target })).toContainText(browser.absent);
    await button(browser.next).click();
    await expect(dialog.getByRole('region', { name: browser.source })).toContainText('report_b');
    await page.screenshot({ path: info.outputPath('多对象结构差异.png') });
    await field(browser.object).selectOption('2');
    await expect(rows).toHaveCount(1);
    await expect(rows.getByRole('checkbox')).not.toBeChecked();
    await expect(dialog.getByText(browser.hidden(1))).toBeVisible();
    await expect(button(browser.exportChecked)).toBeDisabled();
    const filtered = await saveStructureExtract(dialog, info, browser.exportMatches, true);
    expect(filtered).toMatchObject({ mode: 'filtered', pairCount: 2, detailPairs: 2,
      objects: [{ position: 2, source: { table: table('b') }, differences: [{ name: 'shared_added' }] }] });
    expect(JSON.stringify(filtered)).not.toMatch(/report_a|local_only|new_label|old_label/);
    await button(browser.selectAll).click();
    await expect(button(browser.exportChecked)).toBeDisabled();
    await button(browser.review).click();
    await expect(rows).toHaveCount(2);
    const picked = await saveStructureExtract(dialog, info, browser.exportChecked);
    expect(picked.mode).toBe('selected');
    expect(picked.objects.map(item => item.position)).toEqual([1, 2]);
    const full = await saveStructureBatchReport(dialog, info);
    for (const item of picked.objects) {
      const entry = full.comparisons[item.position - 1];
      if (entry.status !== 'compared') throw Error('选摘对应的原始比较结果丢失');
      expect(item.total).toBe(entry.report.differences.length);
      expect(item.differences).toHaveLength(1);
      const { position, ...row } = item.differences[0];
      expect(row).toEqual(entry.report.differences[position - 1]);
      expect(row.name).toBe('shared_added');
    }
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(structure).toBeVisible();
    await expect(structure.getByRole('button', { name: browser.open, exact: true })).toBeFocused();
    // 跨页选择后按当前顺序补入核对页。退出核对页不改变原同步清单。
    await structure.getByRole('button', { name: browser.open, exact: true }).click();
    await loadStructureFile(dialog, info, reportFiles.batchName);
    const fileReview = page.getByRole('dialog', { name: saved.title, exact: true });
    const fileButton = (name: string) => fileReview.getByRole('button', { name, exact: true });
    const matches = fileReview.getByRole('table', { name: saved.rows }).locator('tbody tr');
    await expect(matches).toHaveCount(25);
    await matches.filter({ hasText: 'field_' }).first().getByRole('checkbox').check();
    await fileButton(browser.nextPage).click();
    await matches.filter({ hasText: 'report_b' }).filter({ hasText: 'shared_added' }).getByRole('checkbox').check();
    await fileButton(browser.previousPage).click();
    await expect(matches.getByRole('checkbox', { checked: true })).toHaveCount(1);
    await fileButton(saved.picked(2)).click();
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText('field_');
    await expect(rows.last()).toContainText('report_b');
    await button(browser.back).click();
    if (sqlite) {
      await expect(syncChoice).toBeVisible();
      await expect(syncChoice).toBeChecked();
      await expect(structure.getByRole('checkbox', { name: sqliteStructure.selectColumn('report_a', 'field_0'), exact: true })).not.toBeChecked();
      const parent = (name: string) => structure.getByRole('button', { name, exact: true });
      // 原来源连接为只读，换向后所有差异都只能浏览。再次换回后核对一次异名字段配对。
      await parent(sqliteStructureCompareZh.swap).click();
      await parent(sqliteStructure.compare).click();
      await parent(browser.open).click();
      await loadStructureFile(dialog, info, reportFiles.batchName);
      await expect(fileButton(saved.choose)).toBeDisabled();
      await expect(fileButton(saved.picked(0))).toBeDisabled();
      await fileButton(saved.back).click();
      await field(browser.search).fill('shared_added');
      await expect(rows).toHaveCount(2);
      await rows.first().getByRole('button').click();
      await expect(dialog.getByText(browser.readOnly, { exact: true })).toBeVisible();
      await button(browser.selectAll).click();
      await button(browser.review).click();
      await expect(button(browser.addSync)).toBeDisabled();
      await expect(button(browser.exportChecked)).toBeEnabled();
      await button(browser.back).click();
      await parent(sqliteStructureCompareZh.swap).click();
      await parent(sqliteStructure.compare).click();
      const pair = parent(sqliteStructure.openColumnPair('report_a', 'shared_added'));
      if (!await pair.isVisible()) await structure.getByText(sqliteStructure.columnChanges, { exact: true }).first().click();
      await pair.click();
      await structure.getByLabel(sqliteStructure.pairColumn('report_a', 'shared_added'), { exact: true }).selectOption('local_only');
      await parent(browser.open).click();
      await field(browser.search).fill('shared_added');
      await button(browser.selectAll).click();
      await button(browser.review).click();
      await expect(dialog.getByText(browser.blockedSync(1))).toBeVisible();
      await expect(button(browser.addSync)).toBeDisabled();
      await rows.first().getByRole('button').click();
      await expect(dialog.getByText(browser.paired)).toBeVisible();
      await button(browser.uncheckBlocked).click();
      await expect(rows).toHaveCount(1);
      await expect(rows.first()).toContainText('report_b');
      await expect(button(browser.addSync)).toBeEnabled();
      await button(browser.back).click();
    }
    expect(await right.read('SELECT * FROM report_a')).toEqual([{ id: 1, note: 'old_label', local_only: 42 }]);
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
    // 后续场景按同名表自动配对，只在确认退出后清理本例的临时表。
    if (!sqlite) {
      await left.exec('DROP TABLE report_a, report_b');
      await right.exec('DROP TABLE report_a, report_b');
    }
  } catch (error) { retainOwnedDesktopResources(info); throw error; }
  finally { await right?.close(); await left.close(); }
});

test('从结构报告找回配对，排除缺失对象并按选摘重新比较后只同步选中的列', async ({}, info) => {
  const fixture = await comparisonFixture(info);
  const { sqlite, postgres, mysqlFamily, targetDb, page, open } = fixture;
  const tables = ['recover_a', 'recover_b', 'recover_c'];
  const left = await open(0);
  let right: FixtureConnection | undefined;
  try {
    right = await open(1);
    for (const table of tables) {
      const prefix = 'CREATE TABLE ' + table + ' (id INTEGER PRIMARY KEY, ';
      const suffix = ' INTEGER)' + (mysqlFamily ? ' ENGINE=InnoDB' : '');
      await left.exec(prefix + 'shared_added' + suffix);
      await right.exec(prefix + 'local_only' + suffix);
      await right.exec('INSERT INTO ' + table + ' VALUES (1,42)');
    }
    const first = postgres ? '"public"."recover_a"' : 'recover_a', view = '"public"."recover_view"';
    if (postgres) {
      for (const side of [left, right]) await side.exec('CREATE VIEW ' + view + ' AS SELECT id FROM recover_a');
      await right.exec('COMMENT ON VIEW ' + view + " IS '保留备注'");
    }
    const structure = await compareStructurePairs(fixture, first, postgres ? view : undefined);
    const parent = (name: string) => structure.getByRole('button', { name, exact: true });
    const dialog = page.getByRole('dialog', { name: browser.title, exact: true });
    const button = (name: string) => dialog.getByRole('button', { name, exact: true });
    await parent(browser.open).click();
    await saveStructureBatchReport(dialog, info);
    await dialog.getByLabel(browser.search, { exact: true }).fill('shared_added');
    await button(browser.selectAll).click();
    await saveStructureExtract(dialog, info, browser.exportChecked);
    await button(browser.back).click();
    // 模拟下次打开。目标少一张表，来源新增一个字段，比较前还没有本次差异。
    await right.exec('DROP TABLE recover_c');
    await left.exec('ALTER TABLE recover_a ADD COLUMN fresh_only INTEGER');
    await compareStructurePairs({ ...fixture, connect: async () => { await page.reload(); } }, first, undefined, true);
    await loadStructureFile(structure, info, undefined, recover.open);
    const picker = page.getByRole('dialog', { name: recover.title, exact: true });
    const pick = (name: string) => picker.getByRole('button', { name, exact: true });
    const candidates = picker.getByRole('table', { name: recover.rows }).locator('tbody tr');
    const approved = picker.getByLabel(recover.replace, { exact: true });
    await loadStructureFile(structure, info, reportFiles.batchName, recover.open);
    await expect(candidates).toHaveCount(postgres ? 4 : 3);
    const missing = candidates.filter({ hasText: 'recover_c' });
    await expect(missing).toContainText(recover.reasons.target);
    await expect(missing.getByRole('checkbox')).toBeDisabled();
    await pick(recover.choose).click();
    await expect(pick(recover.run)).toBeDisabled();
    if (sqlite) await picker.screenshot({ path: info.outputPath('从报告找回配对.png') });
    await pick(recover.cancel).click();
    await expect(parent(browser.open)).toHaveCount(0);
    await loadStructureFile(structure, info, reportFiles.batchName, recover.open);
    await pick(recover.choose).click();
    await approved.check();
    await candidates.filter({ hasText: 'recover_b' }).getByRole('checkbox').uncheck();
    await expect(approved).not.toBeChecked();
    await approved.check();
    await pick(recover.run).click();
    const check = page.getByRole('dialog', { name: saved.title, exact: true });
    const action = (name: string) => check.getByRole('button', { name, exact: true });
    const results = check.getByRole('table', { name: saved.rows }).locator('tbody tr');
    await expect(results.filter({ hasText: 'fresh_only' })).toContainText(recheck.states.fresh);
    await expect(results.filter({ hasText: /recover_[bc]/ })).toHaveCount(0);
    if (postgres) await expect(results.filter({ hasText: 'recover_view' })).toContainText(recheck.states.remaining);
    await action(saved.back).click();
    await button(browser.back).click();
    await loadStructureFile(structure, info, browser.exportChecked + '.json', recover.open);
    await pick(recover.choose).click();
    const search = picker.getByLabel(recover.search, { exact: true });
    await search.fill('recover_a');
    await expect(picker.getByText(recover.hidden(1), { exact: true })).toBeVisible();
    await expect(approved).toBeDisabled();
    await search.clear();
    await approved.check();
    await pick(recover.run).click();
    await expect(results).toHaveCount(2);
    await expect(results.filter({ hasText: 'shared_added' })).toHaveCount(2);
    await action(saved.choose).click();
    await action(saved.picked(2)).click();
    await button(browser.addSync).click();
    const network = postgres ? postgresStructure : mysqlStructure;
    await parent(sqlite ? sqliteStructure.previewColumns : network.batchPlan).click();
    const confirm = structure.getByLabel(sqlite ? sqliteStructure.columnConfirmation : network.batchConfirm, { exact: true });
    await expect(confirm).toHaveValue('');
    const apply = parent(sqlite ? sqliteStructure.applyColumns : network.batchApply);
    await expect(apply).toBeDisabled();
    for (const table of tables.slice(0, 2)) expect(await right.read('SELECT * FROM ' + table)).toEqual([{ id: 1, local_only: 42 }]);
    await confirm.fill(sqlite ? 'main' : targetDb);
    if (mysqlFamily) await structure.getByRole('checkbox', { name: mysqlStructure.batchRisk, exact: true }).check();
    await apply.click();
    await expect(parent(recheck.run)).toBeEnabled();
    for (const table of tables.slice(0, 2)) expect(await right.read('SELECT * FROM ' + table)).toEqual([{ id: 1, local_only: 42, shared_added: null }]);
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
    if (!sqlite) for (const side of [left, right]) {
      if (postgres) await side.exec('DROP VIEW ' + view);
      await side.exec('DROP TABLE recover_a, recover_b' + (side === left ? ', recover_c' : ''));
    }
  } catch (error) { retainOwnedDesktopResources(info); throw error; }
  finally { await right?.close(); await left.close(); }
});

test('单表数据比较复用列配对，提交一张表的改名后带回筛选并复查记录', async ({}, info) => renameSingleField(info, false));
test('单表传输草稿复用异名映射，更新目标字段后仍只追加原筛选命中的行', async ({}, info) => renameSingleField(info, true));

async function renameSingleField(info: TestInfo, transfer: boolean) {
  const { sqlite, postgres, mysqlFamily, targetDb, text, page, command, names, databases, open, connect } = await comparisonFixture(info);
  const name = postgres ? '"public"."linked_one"' : 'linked_one';
  const left = await open(0);
  let right: FixtureConnection | undefined;
  try {
    right = await open(1);
    const tail = ' VARCHAR(32))' + (mysqlFamily ? ' ENGINE=InnoDB' : '');
    for (const side of [left, right]) {
      await side.exec('CREATE TABLE linked_one (id INTEGER PRIMARY KEY, ' + (side === left ? 'note' : 'label') + tail);
      if (transfer && side === right) await side.exec("INSERT INTO linked_one VALUES (2,'other')");
      else await side.exec("INSERT INTO linked_one VALUES (1,'sample'),(2,'other')");
    }
    await connect();
    await (await command(text.title)).click();
    const single = page.getByRole('dialog', { name: text.title, exact: true });
    for (const [i, side] of [text.source, text.target].entries()) {
      await single.getByLabel(side + text.connection, { exact: true }).selectOption({ label: names[i] });
      if (!sqlite) await single.getByLabel(side + postgresDataCompareZh.database, { exact: true }).selectOption(databases[i]);
      await single.getByLabel(side + text.table, { exact: true }).selectOption(name);
    }
    await single.getByLabel(text.filterColumn, { exact: true }).fill('note');
    await single.getByLabel(text.filterTargetColumn, { exact: true }).fill('label');
    await single.getByLabel(text.filterValue, { exact: true }).fill('sample');
    await single.getByText(mapping.title, { exact: true }).click();
    for (const [source, target] of [['id', 'id'], ['note', 'label']]) {
      await single.getByLabel(mapping.source, { exact: true }).selectOption(source);
      await single.getByLabel(mapping.target, { exact: true }).selectOption(target);
      await single.getByRole('button', { name: mapping.add, exact: true }).click();
    }
    await single.getByLabel(mapping.key + ' id', { exact: true }).check();
    const draft = page.getByRole('dialog', { name: sqlite ? sqliteTransfer.title : postgres ? postgresTransfer.title : mysqlDataTransferTitle, exact: true });
    if (transfer) {
      await single.getByRole('button', { name: batch.openTransferDraft, exact: true }).click();
      await draft.getByRole('button', { name: transferStructure.open, exact: true }).click();
      const pairs = page.getByRole('dialog', { name: transferStructure.open, exact: true });
      await pairs.getByRole('button', { name: transferStructure.start, exact: true }).click();
    } else await single.getByRole('button', { name: batch.compareTableStructure, exact: true }).click();
    const network = postgres ? postgresStructure : mysqlStructure;
    const structure = page.getByRole('dialog', { name: sqlite ? sqliteStructure.title : network.title, exact: true });
    const parent = (name: string) => structure.getByRole('button', { name, exact: true });
    await parent(sqlite ? sqliteStructure.compare : network.run).click();
    await parent(renames.title).click();
    const picker = page.getByRole('dialog', { name: renames.title, exact: true });
    await expect(picker.getByRole('combobox', { name: renames.mode, exact: true })).toHaveValue('comparison');
    await expect(picker.getByRole('button', { name: renames.apply, exact: true })).toBeDisabled();
    await picker.getByRole('button', { name: renames.fill(1), exact: true }).click();
    await expect(picker.getByText(renames.summary(1, 1))).toBeVisible();
    await expect(picker.getByLabel(linked.acknowledge, { exact: true })).toHaveCount(0);
    await picker.getByRole('button', { name: renames.apply, exact: true }).click();
    if (sqlite) {
      await parent(sqliteStructure.previewColumns).click();
      await structure.getByLabel(sqliteStructure.columnConfirmation, { exact: true }).fill('main.linked_one');
      await parent(sqliteStructure.applyColumns).click();
      await expect(parent(recheck.run)).toBeEnabled();
    } else {
      // 网络库的批量提交需要两张表，单表走原来的独立预览和确认。
      await parent(network.inspect).click();
      const detail = page.getByRole('dialog', { name: postgres ? pgPair.title : mysqlPair.title, exact: true });
      const button = (name: string) => detail.getByRole('button', { name, exact: true });
      await button(postgres ? pgPair.run : mysqlPair.start).click();
      await button(postgres ? pgPair.preview : mysqlPair.preview).click();
      await detail.getByLabel(postgres ? pgPair.confirmation : mysqlPair.syncTarget, { exact: true }).fill(targetDb + '.' + name);
      if (mysqlFamily) await detail.getByLabel(mysqlPair.syncRisk, { exact: true }).check();
      await button(postgres ? pgPair.apply : mysqlPair.sync).click();
      await button(network.back).click();
    }
    if (transfer) {
      await parent(transferStructure.back).click();
      const review = page.getByRole('dialog', { name: transferRenames.title, exact: true });
      await expect(review.getByText(linked.summary(1))).toBeVisible();
      await review.getByRole('button', { name: transferRenames.apply, exact: true }).click();
      await expect(draft).toContainText(transferRenames.updated(1));
      const tool = sqlite ? sqliteTransfer : postgres ? postgresTransfer : mysqlTransfer;
      await draft.getByRole('button', { name: tool.preview, exact: true }).click();
      const confirm = draft.getByLabel(sqlite ? sqliteTransfer.confirmTable : postgres ? postgresTransfer.confirm : mysqlTransfer.targetHint, { exact: true });
      await expect(confirm).toHaveValue('');
      await confirm.fill(sqlite ? 'main.linked_one' : postgres ? targetDb + '.' + name : targetDb);
      if (mysqlFamily) await draft.getByLabel(mysqlTransfer.appendAcknowledge, { exact: true }).check();
      await draft.getByRole('button', { name: tool.apply, exact: true }).click();
      await expect(draft.getByRole('button', { name: batch.openTransferScope, exact: true })).toBeEnabled();
    } else {
      await parent(batch.backToDataComparison).click();
      const review = page.getByRole('dialog', { name: linked.title, exact: true });
      await expect(review.getByText(linked.summary(1))).toBeVisible();
      await review.getByRole('button', { name: linked.apply, exact: true }).click();
      await expect(single.getByText(linked.updated(1), { exact: true })).toBeVisible();
      await expect(single.getByLabel(text.filterTargetColumn, { exact: true })).toHaveValue('');
      await expect(single.getByLabel(text.filterValue, { exact: true })).toHaveValue('sample');
      await single.getByRole('button', { name: text.run, exact: true }).click();
      await expect(single.getByRole('status').filter({ hasText: text.equal + ' 1' })).toBeVisible();
    }
    expect(await right.read('SELECT * FROM linked_one ORDER BY id')).toEqual([{ id: 1, note: 'sample' }, { id: 2, note: 'other' }]);
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
    if (!sqlite) for (const side of [left, right]) await side.exec('DROP TABLE linked_one');
  } catch (error) { retainOwnedDesktopResources(info); throw error; }
  finally { await right?.close(); await left.close(); }
}

test('从数据比较复用异名配对，核对改名回执后更新键和筛选并重新比较，拒绝已复现的旧列', async ({}, info) => {
  const { sqlite, postgres, mysqlFamily, targetDb, text, page, command, names, databases, open, connect } = await comparisonFixture(info);
  const table = (name: string) => postgres ? '"public"."' + name + '"' : name;
  const left = await open(0);
  let right: FixtureConnection | undefined;
  try {
    right = await open(1);
    for (const [suffix, key, note] of [['a', 'legacy_key', 'label'], ['b', 'old_code', 'memo']]) {
      const end = ' VARCHAR(32), untouched INTEGER)' + (mysqlFamily ? ' ENGINE=InnoDB' : '');
      await left.exec('CREATE TABLE linked_' + suffix + ' (id INTEGER PRIMARY KEY, code INTEGER NOT NULL, note' + end);
      await right.exec('CREATE TABLE linked_' + suffix + ' (id INTEGER PRIMARY KEY, ' + key + ' INTEGER NOT NULL, ' + note + end);
      await left.exec("INSERT INTO linked_" + suffix + " VALUES (1,7,'sample',5),(2,9,'other',6)");
      await right.exec("INSERT INTO linked_" + suffix + " VALUES (1,7,'sample',88),(2,9,'other',99)");
    }
    await connect();
    await (await command(text.title)).click();
    const single = page.getByRole('dialog', { name: text.title, exact: true });
    const a = table('linked_a'), b = table('linked_b');
    for (const [i, side] of [text.source, text.target].entries()) {
      await single.getByLabel(side + text.connection, { exact: true }).selectOption({ label: names[i] });
      if (!sqlite) await single.getByLabel(side + postgresDataCompareZh.database, { exact: true }).selectOption(databases[i]);
      await single.getByLabel(side + text.table, { exact: true }).selectOption(a);
    }
    async function map(editor: Locator, key: string, note: string) {
      for (const [source, target] of [['code', key], ['note', note]]) {
        await editor.getByLabel(mapping.source, { exact: true }).selectOption(source);
        await editor.getByLabel(mapping.target, { exact: true }).selectOption(target);
        await editor.getByRole('button', { name: mapping.add, exact: true }).click();
      }
      await editor.getByLabel(mapping.key + ' code', { exact: true }).check();
    }
    await single.getByLabel(text.filterColumn, { exact: true }).fill('note');
    await single.getByLabel(text.filterTargetColumn, { exact: true }).fill('label');
    await single.getByLabel(text.filterValue, { exact: true }).fill('sample');
    await single.getByText(mapping.title, { exact: true }).click();
    await map(single, 'legacy_key', 'label');
    await single.getByRole('button', { name: batch.open, exact: true }).click();
    const overview = page.getByRole('dialog', { name: batch.title, exact: true });
    const button = (name: string) => overview.getByRole('button', { name, exact: true });
    const row = (name: string) => overview.getByRole('table', { name: batch.result, exact: true }).getByRole('row').filter({ hasText: name });
    await button(batch.match).click();
    await row(b).getByRole('button', { name: batch.editFields, exact: true }).click();
    await map(overview.getByRole('region', { name: batch.fieldEditor(b, b), exact: true }), 'old_code', 'memo');
    await row(b).getByRole('button', { name: batch.finishFields, exact: true }).click();
    const actions = row(b).getByLabel(batch.syncActionsForPair(b, b), { exact: true });
    await actions.selectOption('update');
    const compare = async () => {
      await button(batch.run).click();
      await expect(row(a)).toContainText(batch.equal + ' 1');
      await expect(row(b)).toContainText(batch.equal + ' 2');
    };
    await compare();
    await button(batch.comparePairedStructures).click();
    const network = postgres ? postgresStructure : mysqlStructure;
    const structure = page.getByRole('dialog', { name: sqlite ? sqliteStructure.title : network.title, exact: true });
    const parent = (name: string) => structure.getByRole('button', { name, exact: true });
    await parent(sqlite ? sqliteStructure.compare : network.run).click();
    await parent(renames.title).click();
    const picker = page.getByRole('dialog', { name: renames.title, exact: true });
    await expect(picker.getByRole('combobox', { name: renames.mode, exact: true })).toHaveValue('comparison');
    await expect(picker.getByText('legacy_key → code · ' + linked.key, { exact: true })).toBeVisible();
    await expect(picker.getByText(renames.summary(0, 0))).toBeVisible();
    await picker.getByRole('button', { name: renames.fill(2), exact: true }).click();
    await expect(picker.getByText(renames.summary(2, 4))).toBeVisible();
    const add = picker.getByRole('button', { name: renames.apply, exact: true });
    await expect(add).toBeDisabled();
    await picker.getByLabel(linked.acknowledge, { exact: true }).check();
    await picker.getByRole('button', { name: renames.remove(b, 'note'), exact: true }).click();
    await expect(add).toBeDisabled();
    await picker.getByRole('button', { name: renames.fill(1), exact: true }).click();
    await picker.getByLabel(linked.acknowledge, { exact: true }).check();
    await picker.screenshot({ path: info.outputPath('复用数据比较配对.png') });
    await add.click();
    await parent(sqlite ? sqliteStructure.previewColumns : network.batchPlan).click();
    const confirmation = structure.getByLabel(sqlite ? sqliteStructure.columnConfirmation : network.batchConfirm, { exact: true });
    await expect(confirmation).toHaveValue('');
    const sql = (await structure.locator(mysqlFamily ? '.schema-compare-preview pre' : '.pg-create-sql').allTextContents()).join('\n');
    expect(sql.match(/RENAME COLUMN/gi)).toHaveLength(4);
    expect(sql).not.toMatch(/DROP |ADD COLUMN|untouched|sample/i);
    await confirmation.fill(sqlite ? 'main' : targetDb);
    if (mysqlFamily) await structure.getByRole('checkbox', { name: mysqlStructure.batchRisk, exact: true }).check();
    await parent(sqlite ? sqliteStructure.applyColumns : network.batchApply).click();
    await expect(parent(recheck.run)).toBeEnabled();
    await parent(batch.backToDataComparison).click();
    const review = page.getByRole('dialog', { name: linked.title, exact: true });
    const update = review.getByRole('button', { name: linked.apply, exact: true });
    await expect(review.getByText(linked.summary(2))).toBeVisible();
    await expect(review.getByText('label → note', { exact: true })).toHaveCount(2);
    await review.screenshot({ path: info.outputPath('核对数据比较改名.png') });
    // 用本例新建表模拟另一窗口在回执后重新添加旧列。整批必须保持在待核对状态。
    await right.exec('ALTER TABLE linked_b ADD COLUMN old_code INTEGER');
    await update.click();
    await expect(review.getByText(linked.changed(b), { exact: true })).toBeVisible();
    await review.getByLabel(linked.select(b), { exact: true }).uncheck();
    await expect(review.getByText(linked.summary(1))).toBeVisible();
    await right.exec('ALTER TABLE linked_b DROP COLUMN old_code');
    await review.getByLabel(linked.select(b), { exact: true }).check();
    await update.click();
    await expect(overview.getByText(linked.updated(2), { exact: true })).toBeVisible();
    await expect(row(a)).toContainText(batch.configuredFilter('note'));
    await expect(row(a)).not.toContainText('label');
    await expect(actions).toHaveValue('update');
    await compare();
    for (const name of ['linked_a', 'linked_b']) expect(await right.read('SELECT * FROM ' + name + ' ORDER BY id')).toEqual([
      { id: 1, code: 7, note: 'sample', untouched: 88 }, { id: 2, code: 9, note: 'other', untouched: 99 },
    ]);
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
    if (!sqlite) for (const side of [left, right]) await side.exec('DROP TABLE linked_a, linked_b');
  } catch (error) { retainOwnedDesktopResources(info); throw error; }
  finally { await right?.close(); await left.close(); }
});

test('跨表批量配对异名字段，保留多列和逐表例外，再次预览只改列名并核对原值', async ({}, info) => {
  const fixture = await comparisonFixture(info);
  const { sqlite, postgres, mysqlFamily, targetDb, page, open } = fixture;
  const tables = ['codes_a', 'codes_b', 'codes_c'];
  const tableName = (table: string) => postgres ? '"public"."' + table + '"' : table;
  const left = await open(0);
  let right: FixtureConnection | undefined;
  try {
    right = await open(1);
    for (const [index, table] of tables.entries()) {
      const prefix = 'CREATE TABLE ' + table + ' (id INTEGER PRIMARY KEY, ';
      const suffix = ')' + (mysqlFamily ? ' ENGINE=InnoDB' : '');
      await left.exec(prefix + 'code INTEGER, marker INTEGER, extra_source INTEGER' + suffix);
      await right.exec(prefix + (index === 2 ? 'legacy_code' : 'old_code') + ' INTEGER, old_marker INTEGER, local_flag INTEGER' + suffix);
      await right.exec('INSERT INTO ' + table + ' VALUES (1,' + (10 + index) + ',42,99)');
    }
    const structure = await compareStructurePairs(fixture, tableName(tables[0]));
    const parent = (name: string) => structure.getByRole('button', { name, exact: true });
    const dialog = page.getByRole('dialog', { name: renames.title, exact: true });
    const button = (name: string) => dialog.getByRole('button', { name, exact: true });
    const select = (name: string) => dialog.getByRole('combobox', { name, exact: true });
    const search = dialog.getByLabel(renames.search, { exact: true });
    const addColumn = async (source: string, target: string, count: number) => {
      await select(renames.source).selectOption(source);
      await select(renames.target).selectOption(target);
      await button(renames.fill(count)).click();
    };
    await parent(renames.title).click();
    await expect(button(renames.apply)).toBeDisabled();
    await addColumn('code', 'old_code', 2);
    await search.fill('codes_b');
    await expect(button(renames.apply)).toBeDisabled();
    await expect(dialog.getByText(renames.hidden(1))).toBeVisible();
    await button(renames.show).click();
    await addColumn('marker', 'old_marker', 3);
    await button(renames.remove(tableName('codes_c'), 'marker')).click();
    await expect(dialog.getByText(renames.summary(2, 4))).toBeVisible();
    await expect(select(renames.before(tableName('codes_a'))).locator('option[value="old_code"]')).toHaveCount(0);
    await button(renames.remove(tableName('codes_b'), 'marker')).click();
    await button(renames.remove(tableName('codes_b'), 'code')).click();
    await select(renames.mode).selectOption('table');
    await select(renames.example).selectOption(tableName('codes_a'));
    await expect(dialog.getByText(renames.reasons.incomplete, { exact: true })).toBeVisible();
    await expect(dialog.getByText(renames.summary(1, 2))).toBeVisible();
    await dialog.screenshot({ path: info.outputPath('复用范例表.png') });
    await button(renames.fill(1)).click();
    await expect(dialog.getByText(renames.summary(2, 4))).toBeVisible();
    await select(renames.mode).selectOption('column');
    await dialog.screenshot({ path: info.outputPath('批量配对异名字段.png') });
    await button(renames.apply).click();
    const network = postgres ? postgresStructure : mysqlStructure;
    const plan = parent(sqlite ? sqliteStructure.previewColumns : network.batchPlan);
    const confirm = structure.getByLabel(sqlite ? sqliteStructure.columnConfirmation : network.batchConfirm, { exact: true });
    const submit = parent(sqlite ? sqliteStructure.applyColumns : network.batchApply);
    const checkSql = async (count: number) => {
      await plan.click();
      await expect(confirm).toHaveValue('');
      const sql = (await structure.locator(mysqlFamily ? '.schema-compare-preview pre' : '.pg-create-sql').allTextContents()).join('\n');
      expect(sql.match(/RENAME COLUMN/gi)).toHaveLength(count);
      expect(sql.match(/old_marker/g)).toHaveLength(2);
      expect(sql.match(/old_code/g)).toHaveLength(2);
      expect(sql.includes('legacy_code')).toBe(count === 5);
      expect(sql).not.toMatch(/DROP |ADD COLUMN|local_flag|extra_source/i);
      await expect(submit).toBeDisabled();
      await confirm.fill(sqlite ? 'main' : targetDb);
      if (mysqlFamily) await structure.getByRole('checkbox', { name: mysqlStructure.batchRisk, exact: true }).check();
      await expect(submit).toBeEnabled();
    };
    await checkSql(4);
    for (const accept of [false, true]) {
      await parent(renames.title).click();
      await select(renames.source).selectOption('code');
      await select(renames.before(tableName('codes_c'))).selectOption('legacy_code');
      await expect(dialog.getByText(renames.summary(1, 1))).toBeVisible();
      await button(accept ? renames.apply : renames.cancel).click();
      if (!accept) await expect(submit).toBeEnabled();
    }
    await expect(confirm).toHaveCount(0);
    await checkSql(5);
    for (const [index, table] of tables.entries()) expect(await right.read('SELECT * FROM ' + table)).toEqual([
      { id: 1, [index === 2 ? 'legacy_code' : 'old_code']: 10 + index, old_marker: 42, local_flag: 99 },
    ]);
    await submit.click();
    await expect(parent(recheck.run)).toBeEnabled();
    for (const [index, table] of tables.entries()) expect(await right.read('SELECT * FROM ' + table)).toEqual([
      { id: 1, code: 10 + index, [index === 2 ? 'old_marker' : 'marker']: 42, local_flag: 99 },
    ]);
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
    if (!sqlite) for (const side of [left, right]) await side.exec('DROP TABLE ' + tables.join(', '));
  } catch (error) { retainOwnedDesktopResources(info); throw error; }
  finally { await right?.close(); await left.close(); }
});

test('载入结构差异文件后只补选未变字段，重新预览并执行两张表，保留本地列与原值', async ({}, info) => {
  const fixture = await comparisonFixture(info);
  const { sqlite, postgres, mysqlFamily, targetDb, page, open } = fixture;
  const tables = ['resume_a', 'resume_b'];
  const left = await open(0);
  let right: FixtureConnection | undefined;
  try {
    right = await open(1);
    for (const table of tables) {
      const prefix = 'CREATE TABLE ' + table + ' (id INTEGER PRIMARY KEY, ';
      const suffix = ')' + (mysqlFamily ? ' ENGINE=InnoDB' : '');
      await left.exec(prefix + 'shared_added INTEGER' + (table === 'resume_a' ? ', prior_col INTEGER' : '') + suffix);
      await right.exec(prefix + 'local_only INTEGER' + suffix);
      await right.exec('INSERT INTO ' + table + ' VALUES (1,42)');
    }
    const first = postgres ? '"public"."resume_a"' : 'resume_a';
    const structure = await compareStructurePairs(fixture, first);
    const parent = (name: string) => structure.getByRole('button', { name, exact: true });
    const dialog = page.getByRole('dialog', { name: browser.title, exact: true });
    const button = (name: string) => dialog.getByRole('button', { name, exact: true });
    const rows = dialog.getByRole('table', { name: browser.rows }).locator('tbody tr');
    await parent(browser.open).click();
    await button(browser.selectAll).click();
    await saveStructureExtract(dialog, info, browser.exportChecked);
    await saveStructureBatchReport(dialog, info);
    await button(browser.back).click();
    // 外部处理掉一项差异、改变一项定义，再增加一项。重载页面丢弃全部浏览及同步勾选。
    // MySQL 系列还核对共有列的相对顺序。让 prior_col 和来源一样排在 local_only 之前。
    await right.exec('ALTER TABLE resume_a ADD COLUMN prior_col INTEGER' + (mysqlFamily ? ' AFTER id' : ''));
    await left.exec('ALTER TABLE resume_a ADD COLUMN local_only TEXT');
    await left.exec('ALTER TABLE resume_b ADD COLUMN new_only INTEGER');
    await compareStructurePairs({ ...fixture, connect: async () => { await page.reload(); } }, first);
    await parent(browser.open).click();
    await rows.filter({ hasText: 'resume_a' }).filter({ hasText: 'shared_added' }).getByRole('checkbox').check();
    await loadStructureFile(dialog, info);
    await expect(rows.getByRole('checkbox', { checked: true })).toHaveCount(1);
    const check = page.getByRole('dialog', { name: saved.title, exact: true });
    const action = (name: string) => check.getByRole('button', { name, exact: true });
    const results = check.getByRole('table', { name: saved.rows }).locator('tbody tr');
    const changed = results.filter({ hasText: 'resume_a' }).filter({ hasText: 'local_only' });
    const added = results.filter({ hasText: 'shared_added' });
    await loadStructureFile(dialog, info, reportFiles.batchName);
    await expect(results.filter({ hasText: 'new_only' })).toContainText(recheck.states.fresh);
    await expect(results.filter({ hasText: 'new_only' }).getByRole('checkbox')).toBeDisabled();
    await expect(results.filter({ hasText: 'prior_col' })).toContainText(recheck.states.gone);
    await expect(changed).toContainText(recheck.states.changed);
    await expect(changed.getByRole('checkbox')).toBeDisabled();
    await expect(added.filter({ hasText: recheck.states.remaining })).toHaveCount(2);
    await changed.getByRole('button').click();
    await expect(check.locator('.structure-browse-panel')).toContainText(/text/i);
    if (sqlite) await check.screenshot({ path: info.outputPath('核对结构差异文件.png') });
    await action(saved.choose).click();
    await action(saved.back).click();
    await expect(rows.getByRole('checkbox', { checked: true })).toHaveCount(1);
    await loadStructureFile(dialog, info, browser.exportChecked + '.json');
    await expect(results.filter({ hasText: 'new_only' })).toHaveCount(0);
    await expect(results.filter({ hasText: 'prior_col' })).toContainText(recheck.states.gone);
    await expect(changed.getByRole('checkbox')).toBeDisabled();
    await expect(added.filter({ hasText: 'resume_a' })).toContainText(saved.already);
    await expect(added.filter({ hasText: 'resume_a' }).getByRole('checkbox')).toBeDisabled();
    await check.getByLabel(recheck.filter, { exact: true }).selectOption('remaining');
    await action(saved.choose).click();
    await check.getByLabel(browser.search, { exact: true }).fill('shared_added');
    await expect(action(saved.picked(2))).toBeDisabled();
    await action(browser.reset).click();
    await action(saved.picked(2)).click();
    // 文件仅补入明细勾选。删除风险仍要另行确认，取消该项后预览中只能出现两个 ADD。
    await expect(rows).toHaveCount(3);
    await expect(dialog.getByLabel(browser.removalConfirm(1), { exact: true })).not.toBeChecked();
    await expect(button(browser.addSync)).toBeDisabled();
    await rows.filter({ hasText: 'local_only' }).getByRole('checkbox').click();
    await expect(rows).toHaveCount(2);
    await button(browser.addSync).click();
    const network = postgres ? postgresStructure : mysqlStructure;
    await parent(sqlite ? sqliteStructure.previewColumns : network.batchPlan).click();
    const confirm = structure.getByLabel(sqlite ? sqliteStructure.columnConfirmation : network.batchConfirm, { exact: true });
    await expect(confirm).toHaveValue('');
    const sql = (await structure.locator(mysqlFamily ? '.schema-compare-preview pre' : '.pg-create-sql').allTextContents()).join('\n');
    expect(sql.match(/shared_added/g)).toHaveLength(2);
    expect(sql).not.toMatch(/DROP|local_only|prior_col|new_only/i);
    const apply = parent(sqlite ? sqliteStructure.applyColumns : network.batchApply);
    await expect(apply).toBeDisabled();
    for (const table of tables) expect(await right.read('SELECT * FROM ' + table)).toEqual([
      { id: 1, local_only: 42, ...table === 'resume_a' ? { prior_col: null } : {} },
    ]);
    await confirm.fill(sqlite ? 'main' : targetDb);
    if (mysqlFamily) await structure.getByRole('checkbox', { name: mysqlStructure.batchRisk, exact: true }).check();
    await apply.click();
    await expect(parent(recheck.run)).toBeEnabled();
    for (const table of tables) expect(await right.read('SELECT * FROM ' + table)).toEqual([
      { id: 1, local_only: 42, ...table === 'resume_a' ? { prior_col: null } : {}, shared_added: null },
    ]);
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
    if (!sqlite) for (const side of [left, right]) await side.exec('DROP TABLE resume_a, resume_b');
  } catch (error) { retainOwnedDesktopResources(info); throw error; }
  finally { await right?.close(); await left.close(); }
});

test('从结构差异明细加入和移出同步勾选，重新确认删除风险，预览并提交两张表的同名新增字段', async ({}, info) => {
  const fixture = await comparisonFixture(info);
  const { sqlite, postgres, mysqlFamily, targetDb, page, open } = fixture;
  const tables = ['stage_a', 'stage_b'];
  const left = await open(0);
  let right: FixtureConnection | undefined;
  try {
    right = await open(1);
    for (const table of tables) {
      const prefix = 'CREATE TABLE ' + table + ' (id INTEGER PRIMARY KEY, ';
      const suffix = ' INTEGER)' + (mysqlFamily ? ' ENGINE=InnoDB' : '');
      await left.exec(prefix + 'shared_added' + suffix);
      await right.exec(prefix + 'local_only' + suffix);
      await left.exec('INSERT INTO ' + table + ' VALUES (1,87)');
      await right.exec('INSERT INTO ' + table + ' VALUES (1,42)');
    }
    const view = '"public"."stage_view"';
    if (postgres) {
      for (const side of [left, right]) await side.exec('CREATE VIEW ' + view + ' AS SELECT id FROM stage_a');
      await right.exec('COMMENT ON VIEW ' + view + " IS '待清空的备注'");
    }
    const structure = await compareStructurePairs(fixture, postgres ? '"public"."stage_a"' : 'stage_a', postgres ? view : undefined);
    const parent = (name: string) => structure.getByRole('button', { name, exact: true });
    const dialog = page.getByRole('dialog', { name: browser.title, exact: true });
    const button = (name: string) => dialog.getByRole('button', { name, exact: true });
    const field = (name: string) => dialog.getByLabel(name, { exact: true });
    const rows = dialog.getByRole('table', { name: browser.rows }).locator('tbody tr');
    const review = async () => {
      await button(browser.selectAll).click();
      await button(browser.review).click();
    };
    // 只变更勾选。删除确认在选择变动时失效，且不会开启原工具的批量删除开关。
    await parent(browser.open).click();
    await field(browser.sync).selectOption('removal');
    await field(browser.search).fill('local_only');
    await expect(rows).toHaveCount(2);
    await review();
    await expect(button(browser.addSync)).toBeDisabled();
    await field(browser.removalConfirm(2)).check();
    await expect(button(browser.addSync)).toBeEnabled();
    // 取消后该行立即离开核对清单，不能让 uncheck 重试时重新定位到剩下的最后一行。
    await rows.filter({ hasText: 'stage_b' }).getByRole('checkbox').click();
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText('stage_a');
    await expect(field(browser.removalConfirm(1))).not.toBeChecked();
    await expect(button(browser.addSync)).toBeDisabled();
    await field(browser.removalConfirm(1)).check();
    await button(browser.addSync).click();
    await expect(structure.getByRole('checkbox', { name: sqlite ? sqliteStructure.includeRemoval :
      postgres ? postgresStructure.includeTargetOnly : mysqlStructure.reviewIncludeTargetOnly, exact: true })).not.toBeChecked();
    await parent(browser.open).click();
    await field(browser.sync).selectOption('selected');
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText('local_only');
    await review();
    await expect(button(browser.addSync)).toBeDisabled();
    await button(browser.removeSync).click();
    // 先选第一张表，再补入第二张。SQLite 先产生旧预览，后续选择必须使其失效。
    await parent(browser.open).click();
    await field(browser.sync).selectOption('selected');
    await expect(dialog.getByText(browser.noRows)).toBeVisible();
    await button(browser.reset).click();
    await field(browser.search).fill('shared_added');
    await field(browser.object).selectOption('1');
    await review();
    await button(browser.addSync).click();
    if (sqlite) {
      await parent(sqliteStructure.previewColumns).click();
      await structure.getByLabel(sqliteStructure.columnConfirmation, { exact: true }).fill('main.stage_a');
      await expect(parent(sqliteStructure.applyColumns)).toBeEnabled();
    }
    await parent(browser.open).click();
    await field(browser.search).fill('shared_added');
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText(browser.syncStates.selected);
    await expect(rows.last()).toContainText(browser.syncStates.available);
    await review();
    await expect(dialog.getByText(browser.syncSummary(2, 1, 1))).toBeVisible();
    await rows.last().getByRole('button').click();
    await page.screenshot({ path: info.outputPath('结构差异同步勾选.png') });
    await button(browser.addSync).click();
    if (sqlite) await expect(parent(sqliteStructure.applyColumns)).toHaveCount(0);
    if (postgres) {
      // 视图备注在两侧都存在对象，清空仍是破坏性操作，不能只按差异状态判断。
      await parent(browser.open).click();
      await field(browser.category).selectOption('view');
      await expect(rows).toHaveCount(1);
      await expect(rows.first()).toContainText(browser.views.comment);
      await expect(rows.first()).toContainText(browser.syncStates.removal);
      await review();
      await expect(button(browser.addSync)).toBeDisabled();
      await field(browser.removalConfirm(1)).check();
      await button(browser.addSync).click();
    }
    const network = postgres ? postgresStructure : mysqlStructure;
    await parent(sqlite ? sqliteStructure.previewColumns : network.batchPlan).click();
    const confirm = structure.getByLabel(sqlite ? sqliteStructure.columnConfirmation : network.batchConfirm, { exact: true });
    await expect(confirm).toHaveValue('');
    const sql = structure.locator(mysqlFamily ? '.schema-compare-preview pre' : '.pg-create-sql');
    const statements = (await sql.allTextContents()).join('\n');
    for (const table of tables) {
      expect(statements).toContain(table);
      expect(await right.read('SELECT * FROM ' + table)).toEqual([{ id: 1, local_only: 42 }]);
    }
    expect(statements.match(/shared_added/g)).toHaveLength(2);
    expect(statements).not.toMatch(/DROP|local_only/i);
    const viewComment = "SELECT obj_description('public.stage_view'::regclass) AS note";
    if (postgres) {
      expect(statements).toContain('COMMENT ON VIEW ' + view + ' IS NULL');
      expect(await right.read(viewComment)).toEqual([{ note: '待清空的备注' }]);
    }
    if (mysqlFamily) {
      // 暂存的 SQL 和目标表已绑定，浏览窗口不能穿透到原始选择或使已核对的预览失效。
      await parent(browser.open).click();
      await field(browser.search).fill('shared_added');
      await expect(rows).toHaveCount(2);
      await review();
      await expect(dialog.getByText(browser.blockedSync(2))).toBeVisible();
      await expect(button(browser.addSync)).toBeDisabled();
      await expect(button(browser.removeSync)).toBeDisabled();
      await button(browser.uncheckBlocked).click();
      await expect(button(browser.review)).toBeDisabled();
      await button(browser.back).click();
      expect((await sql.allTextContents()).join('\n')).toBe(statements);
    }
    const apply = parent(sqlite ? sqliteStructure.applyColumns : network.batchApply);
    await expect(apply).toBeDisabled();
    await confirm.fill(sqlite ? 'main' : targetDb);
    if (mysqlFamily) {
      await expect(apply).toBeDisabled();
      await structure.getByRole('checkbox', { name: mysqlStructure.batchRisk, exact: true }).check();
    }
    await expect(parent(recheck.run)).toHaveCount(0);
    await apply.click();
    if (mysqlFamily) await expect(structure.getByRole('region', { name: mysqlStructure.batchReceipt })).toContainText(mysqlStructure.batchDone);
    else await expect(structure.getByRole('status').filter({ hasText: sqlite ? sqliteColumnsMessages.committed : '已同步并核对 3 项' })).toBeVisible();
    if (postgres) {
      expect(await right.read(viewComment)).toEqual([{ note: null }]);
      expect(await right.read('SELECT * FROM ' + view)).toEqual([{ id: 1 }]);
    }
    for (const table of tables) {
      expect(await right.read('SELECT * FROM ' + table)).toEqual([{ id: 1, local_only: 42, shared_added: null }]);
      expect(await left.read('SELECT * FROM ' + table)).toEqual([{ id: 1, shared_added: 87 }]);
    }
    // 在提交后另外修改两端，复查必须重新读取结构，不能依据执行回执推算或重放 SQL。
    await left.exec('ALTER TABLE stage_a ADD COLUMN local_only TEXT');
    await right.exec('ALTER TABLE stage_b ADD COLUMN other_field INTEGER');
    for (const table of tables) await left.exec('ALTER TABLE ' + table + ' ADD COLUMN next_added INTEGER');
    await parent(recheck.run).click();
    const check = page.getByRole('dialog', { name: recheck.title, exact: true });
    const items = check.getByRole('table', { name: recheck.rows }).locator('tbody tr');
    const state = check.getByLabel(recheck.filter, { exact: true });
    await expect(items.filter({ hasText: 'shared_added' }).filter({ hasText: recheck.states.gone })).toHaveCount(2);
    const scope = check.getByText(recheck.scope, { exact: true });
    await scope.click();
    await expect(check.getByText(sqlite ? sqliteColumnsMessages.committed : postgres ? '已同步并核对 3 项' : mysqlStructure.batchDone)).toBeVisible();
    await scope.click();
    if (postgres) await expect(items.filter({ hasText: browser.views.comment })).toContainText(recheck.states.gone);
    await expect(items.filter({ hasText: 'local_only' })).toHaveCount(2);
    const changed = items.filter({ hasText: 'stage_a' }).filter({ hasText: 'local_only' });
    await expect(changed).toContainText(recheck.states.changed);
    await expect(items.filter({ hasText: 'other_field' })).toContainText(recheck.states.fresh);
    await changed.getByRole('button').click();
    const panel = check.locator('.structure-browse-panel');
    await expect(panel).toContainText(recheck.before);
    await expect(panel).toContainText(recheck.after);
    await expect(panel).toContainText(/text/i);
    await page.screenshot({ path: info.outputPath('结构同步复查.png') });
    await state.selectOption('gone');
    await expect(panel).toHaveCount(0);
    const checkButton = (name: string) => check.getByRole('button', { name, exact: true });
    await expect(items.getByRole('checkbox')).toHaveCount(0);
    await expect(checkButton(browser.selectAll)).toBeDisabled();
    await check.getByLabel(browser.search, { exact: true }).fill('stage_b');
    await expect(items).toHaveCount(1);
    await expect(items).toContainText('shared_added');
    await page.keyboard.press('Escape');
    await expect(check).toHaveCount(0);
    await parent(recheck.open).click();
    await expect(items.filter({ hasText: 'other_field' })).toHaveCount(1);
    await check.getByRole('button', { name: browser.back, exact: true }).click();
    await parent(browser.open).click();
    await expect(rows.filter({ hasText: 'shared_added' })).toHaveCount(0);
    await expect(rows.filter({ hasText: 'other_field' })).toHaveCount(1);
    await field(browser.sync).selectOption('selected');
    await expect(dialog.getByText(browser.noRows)).toBeVisible();
    await button(browser.back).click();
    expect(await right.read('SELECT * FROM stage_a')).toEqual([{ id: 1, local_only: 42, shared_added: null }]);
    expect(await right.read('SELECT * FROM stage_b')).toEqual([{ id: 1, local_only: 42, shared_added: null, other_field: null }]);

    // 从复查中选两张表新增的同名字段，再临时选入目标端独有字段。隐藏项必须参加核对，删除确认不可复用。
    await parent(recheck.open).click();
    const find = check.getByLabel(browser.search, { exact: true });
    await state.selectOption('fresh');
    await find.fill('next_added');
    await expect(items).toHaveCount(2);
    await checkButton(browser.selectAll).click();
    await find.fill('other_field');
    await expect(check.getByText(recheck.hidden(2))).toBeVisible();
    await expect(checkButton(recheck.export)).toBeDisabled();
    await items.getByRole('checkbox').check();
    await checkButton(browser.review).click();
    await expect(items).toHaveCount(3);
    await expect(checkButton(browser.addSync)).toBeDisabled();
    const approve = check.getByLabel(browser.removalConfirm(1), { exact: true });
    await approve.check();
    await expect(checkButton(browser.addSync)).toBeEnabled();
    await checkButton(browser.return).click();
    await checkButton(browser.review).click();
    await expect(approve).not.toBeChecked();
    await items.filter({ hasText: 'other_field' }).getByRole('checkbox').click();
    await expect(check.getByText(browser.syncSummary(2, 2, 0))).toBeVisible();
    await expect(approve).toHaveCount(0);
    const extract = await saveStructureExtract(check, info, recheck.export, true);
    expect(extract.mode).toBe('selected');
    expect(extract.objects.map(entry => entry.position)).toEqual([1, 2]);
    for (const entry of extract.objects) {
      expect(entry.differences).toHaveLength(1);
      expect(entry.differences[0]).toMatchObject({ name: 'next_added', status: 'added' });
    }
    expect(JSON.stringify(extract)).not.toMatch(/other_field|local_only|shared_added|stage_view|snapshotId|previewId/);
    await items.filter({ hasText: 'stage_a' }).getByRole('button').click();
    await page.screenshot({ path: info.outputPath('复查勾选剩余差异.png') });
    await checkButton(browser.addSync).click();
    await expect(check).toBeHidden();
    await parent(recheck.open).click();
    await find.fill('next_added');
    await expect(items.filter({ hasText: browser.syncStates.selected })).toHaveCount(2);
    await items.filter({ hasText: 'stage_b' }).getByRole('checkbox').check();
    await checkButton(browser.review).click();
    await checkButton(browser.removeSync).click();
    await parent(recheck.open).click();
    await find.fill('next_added');
    await expect(items.filter({ hasText: 'stage_a' })).toContainText(browser.syncStates.selected);
    await expect(items.filter({ hasText: 'stage_b' })).toContainText(browser.syncStates.available);
    await checkButton(browser.selectPage).click();
    await checkButton(browser.review).click();
    await expect(check.getByText(browser.syncSummary(2, 1, 1))).toBeVisible();
    await checkButton(browser.addSync).click();
    // 勾选只更新清单。第二批仍需预览和全新的目标确认，回读验证首批结果、用户数据与未勾选字段都保留。
    await parent(sqlite ? sqliteStructure.previewColumns : network.batchPlan).click();
    await expect(confirm).toHaveValue('');
    await expect(apply).toBeDisabled();
    const nextSql = (await sql.allTextContents()).join('\n');
    expect(nextSql.match(/next_added/g)).toHaveLength(2);
    expect(nextSql).not.toMatch(/DROP|other_field|MODIFY COLUMN/i);
    for (const table of tables)
      expect(await right.read('SELECT * FROM ' + table)).not.toMatchObject([{ next_added: null }]);
    await confirm.fill(sqlite ? 'main' : targetDb);
    if (mysqlFamily) {
      await expect(apply).toBeDisabled();
      await structure.getByRole('checkbox', { name: mysqlStructure.batchRisk, exact: true }).check();
    }
    await apply.click();
    await expect(parent(recheck.run)).toBeEnabled();
    expect(await right.read('SELECT * FROM stage_a')).toEqual([{ id: 1, local_only: 42, shared_added: null, next_added: null }]);
    expect(await right.read('SELECT * FROM stage_b')).toEqual([{ id: 1, local_only: 42, shared_added: null, next_added: null, other_field: null }]);
    await parent(recheck.run).click();
    await expect(items.filter({ hasText: 'next_added' }).filter({ hasText: recheck.states.gone })).toHaveCount(2);
    await expect(items.filter({ hasText: 'shared_added' })).toHaveCount(0);
    await expect(items.filter({ hasText: 'other_field' })).toHaveCount(1);
    await checkButton(browser.back).click();
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
    if (postgres) {
      await left.exec('DROP VIEW ' + view);
      await right.exec('DROP VIEW ' + view);
    }
    if (!sqlite) {
      await left.exec('DROP TABLE stage_a, stage_b');
      await right.exec('DROP TABLE stage_a, stage_b');
    }
  } catch (error) { retainOwnedDesktopResources(info); throw error; }
  finally { await right?.close(); await left.close(); }
});

test('从跨表明细同步勾选记录，拒绝原值漂移并分批提交同键的两张表', async ({}, info) => {
  const { sqlite, postgres, mysqlFamily, text, sync, page, command, names, databases, targetDb, open, connect } = await comparisonFixture(info);
  const table = (suffix: string) => postgres ? '"public"."picked_' + suffix + '"' : 'picked_' + suffix;
  const qualified = (suffix: string) => sqlite ? 'main.' + table(suffix) : postgres ? targetDb + '.' + table(suffix) : '`' + targetDb + '`.`' + table(suffix) + '`';
  const left = await open(0);
  let right: FixtureConnection | undefined;
  try {
    right = await open(1);
    for (const suffix of ['a', 'b']) {
      const sql = 'CREATE TABLE picked_' + suffix + ' (id INTEGER PRIMARY KEY, note VARCHAR(40))' + (mysqlFamily ? ' ENGINE=InnoDB' : '');
      await left.exec(sql); await right.exec(sql);
    }
    await left.exec("INSERT INTO picked_a VALUES (4242,'仅更新这一条'),(42420,'不选的更新')");
    await right.exec("INSERT INTO picked_a VALUES (4242,'原值'),(42420,'未选原值'),(8888,'不允许删除')");
    await left.exec("INSERT INTO picked_b VALUES (4242,'另一张表同键'),(42420,'不选的插入')");
    // 让目标键落在普通预览第一段以外，验证只冻结重读后实际命中的行。
    for (let start = 1; start <= 2000; start += 500) {
      await left.exec('INSERT INTO picked_b VALUES ' + Array.from({ length: 500 }, (_, i) => '(' + (start + i) + ",'段内记录')").join(','));
    }
    await connect();
    await (await command(text.title)).click();
    const single = page.getByRole('dialog', { name: text.title, exact: true });
    for (const [index, side] of [text.source, text.target].entries()) {
      await single.getByLabel(side + text.connection, { exact: true }).selectOption({ label: names[index] });
      if (!sqlite) await single.getByLabel(side + postgresDataCompareZh.database, { exact: true }).selectOption(databases[index]);
      await single.getByLabel(side + text.table, { exact: true }).selectOption(table('a'));
    }
    await single.getByRole('button', { name: batch.open, exact: true }).click();
    const overview = page.getByRole('dialog', { name: batch.title, exact: true });
    const button = (name: string) => overview.getByRole('button', { name, exact: true });
    const detail = page.getByRole('dialog', { name: browse.title, exact: true });
    const choose = (name: string) => detail.getByRole('button', { name, exact: true });
    const search = detail.getByLabel(resultText.key, { exact: true });
    const rows = detail.getByRole('table', { name: browse.rows, exact: true }).locator('tbody tr');
    const preview = overview.getByRole('group', { name: sync.previewTitle, exact: true });
    const confirm = overview.getByLabel(sqliteDataSyncZh.confirm, { exact: true });
    const apply = async (suffix: string) => {
      await expect(confirm).toHaveValue('');
      await expect(button(sync.apply)).toBeDisabled();
      await confirm.fill(qualified(suffix));
      await button(sync.apply).click();
      await expect(overview.getByRole('status').filter({ hasText: sync.confirmed })).toBeVisible();
    };
    await button(batch.match).click();
    await overview.getByLabel(batch.syncActionsForPair(table('a'), table('a')), { exact: true }).selectOption('update,delete');
    await button(browse.open).click();
    await expect(detail).toContainText(browse.summary(2, 2005));
    await choose(resultText.selectMatches).click();
    await expect(detail).toContainText(browse.rejected(1));
    await expect(rows.filter({ hasText: '8888' })).toContainText(browse.reason.batchAction);
    await expect(choose(browse.preview)).toBeDisabled();
    await choose(browse.removeRejected).click();
    await expect(detail).toContainText(browse.limit(2000));
    await expect(choose(browse.preview)).toBeDisabled();
    await choose(browse.keepFirst(2000)).click();
    await expect(detail).toContainText(resultText.reviewCount(2000));
    await expect(choose(browse.preview)).toBeEnabled();
    await choose(resultText.clearSelection).click();
    await search.fill('4242');
    await expect(rows).toHaveCount(4);
    const chosen = rows.filter({ hasText: /4242(?!0)/ });
    await expect(chosen).toHaveCount(2);
    for (const entry of await chosen.all()) await entry.getByRole('checkbox').check();
    await detail.getByLabel(browse.pair, { exact: true }).selectOption(table('a'));
    await expect(choose(browse.preview)).toBeDisabled();
    await choose(resultText.review).click();
    await expect(rows).toHaveCount(2);
    if (sqlite) await detail.screenshot({ path: info.outputPath('勾选差异同步.png') });
    // 变更一条目标原值时，另一张表即使有效也不能进入预览。恢复原值后仍须重新签发。
    await right.exec("UPDATE picked_a SET note='外部更改' WHERE id=4242");
    await choose(browse.preview).click();
    await expect(detail.getByRole('alert')).toContainText(exact.stale);
    await expect(rows.getByRole('checkbox', { checked: true })).toHaveCount(2);
    expect(await right.read('SELECT id FROM picked_b')).toEqual([]);
    await right.exec("UPDATE picked_a SET note='原值' WHERE id=4242");
    await choose(browse.refresh).click();
    await expect(detail).toContainText(browse.retained(2, 2));
    await expect(detail.getByRole('alert')).toHaveCount(0);
    await choose(resultText.review).click();
    await expect(rows).toHaveCount(2);
    await choose(browse.preview).click();
    await expect(preview).toContainText(browse.previewScope(2));
    await expect(preview).toContainText(sync.selectionCount(2, 2));
    await expect(preview).toContainText('插入 1 · 更新 1 · 删除 0');
    await expect(preview.getByRole('listitem')).toHaveCount(2);
    await expect(preview).not.toContainText('42420');
    await button(browse.backToDetails).click();
    await expect(rows.getByRole('checkbox', { checked: true })).toHaveCount(2);
    await choose(browse.preview).click();
    await preview.getByRole('listitem').filter({ hasText: sqliteDataSyncZh.insert }).getByRole('checkbox').uncheck();
    await apply('a');
    expect(await right.read('SELECT id,note FROM picked_a ORDER BY id')).toEqual([
      { id: 4242, note: '仅更新这一条' }, { id: 8888, note: '不允许删除' }, { id: 42420, note: '未选原值' },
    ]);
    expect(await right.read('SELECT id FROM picked_b')).toEqual([]);
    await button(browse.verify(1)).click();
    await expect(detail).toContainText(browse.verified(1, 1, 0));
    await expect(detail).toContainText(browse.retained(1, 1));
    await choose(resultText.review).click();
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText('picked_b');
    await choose(resultText.returnToMatches).click();
    await detail.getByLabel(browse.group, { exact: true }).selectOption('gone');
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText('picked_a');
    await expect(rows).toContainText(browse.submitted);
    await choose(browse.back).click();
    // 分批继续时只允许原来尚未提交的差异，源值变化不能改走普通全表预览。
    await left.exec("UPDATE picked_b SET note='源值变化' WHERE id=4242");
    await button(browse.resume(1)).click();
    await expect(overview.getByRole('alert')).toContainText(exact.stale);
    await expect(preview).toHaveCount(0);
    expect(await right.read('SELECT id FROM picked_b')).toEqual([]);
    await left.exec("UPDATE picked_b SET note='另一张表同键' WHERE id=4242");
    await button(browse.resume(1)).click();
    await expect(preview).toContainText(browse.previewScope(1));
    await expect(preview).toContainText(sync.selectionCount(1, 1));
    await expect(preview).toContainText('插入 1 · 更新 0 · 删除 0');
    await apply('b');
    await expect(button(browse.resume(1))).toHaveCount(0);
    expect(await right.read('SELECT id,note FROM picked_b')).toEqual([{ id: 4242, note: '另一张表同键' }]);
    // 重读前再次改动刚提交的目标行，只将最后一批列为仍有差异，绝不能自动选中。
    await right.exec("UPDATE picked_b SET note='提交后另改' WHERE id=4242");
    await button(browse.verify(1)).click();
    await expect(detail).toContainText(browse.verified(1, 0, 1));
    await choose(browse.views.submitted).click();
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText('picked_b');
    await expect(rows.getByRole('checkbox')).not.toBeChecked();
    await expect(choose(browse.preview)).toBeDisabled();
    await rows.getByRole('button').click();
    await expect(detail.getByRole('table', { name: browse.currentValues })).toContainText('提交后另改');
    await choose(browse.back).click();
    expect(await right.read('SELECT id,note FROM picked_b')).toEqual([{ id: 4242, note: '提交后另改' }]);
    await expect(overview.getByLabel(batch.syncActionsForPair(table('a'), table('a')), { exact: true })).toHaveValue('update,delete');
    await expect(overview.getByRole('checkbox', { name: sqliteDataSyncZh.delete, exact: true })).not.toBeChecked();
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
    // 同一临时网络库的后续场景会自动配对所有同名表。仅在本例建表、验收和退出均成功后清理本例的表。
    if (!sqlite) {
      await left.exec('DROP TABLE picked_a, picked_b');
      await right.exec('DROP TABLE picked_a, picked_b');
    }
  } catch (error) { retainOwnedDesktopResources(info); throw error; }
  finally { await right?.close(); await left.close(); }
});

test('跨表差异明细按同键、原值和表对筛选，分页勾选后导出原快照，重读只刷新指定表', async ({}, info) => {
  const { sqlite, postgres, mysqlFamily, text, page, application, command, names, databases, open, connect } = await comparisonFixture(info);
  const table = (suffix: string) => postgres ? '"public"."browse_' + suffix + '"' : 'browse_' + suffix;
  const left = await open(0);
  let right: FixtureConnection | undefined;
  try {
    right = await open(1);
    for (const suffix of ['a', 'b', 'c']) {
      const sql = 'CREATE TABLE browse_' + suffix + ' (id INTEGER PRIMARY KEY, note VARCHAR(40))' + (mysqlFamily ? ' ENGINE=InnoDB' : '');
      await left.exec(sql); await right.exec(sql);
    }
    await left.exec('INSERT INTO browse_a VALUES ' + Array.from({ length: 25 }, (_, id) => '(' + (id + 1) + ",'仅在来源')").join(','));
    await left.exec('INSERT INTO browse_a VALUES (424242,NULL)');
    await right.exec("INSERT INTO browse_a VALUES (424242,'')");
    await left.exec("INSERT INTO browse_b VALUES (424242,'订单已出库')");
    await right.exec("INSERT INTO browse_b VALUES (424242,'正在备货'),(88888,'仅在目标')");
    await connect();
    await (await command(text.title)).click();
    const single = page.getByRole('dialog', { name: text.title, exact: true });
    for (const [index, side] of [text.source, text.target].entries()) {
      await single.getByLabel(side + text.connection, { exact: true }).selectOption({ label: names[index] });
      if (!sqlite) await single.getByLabel(side + postgresDataCompareZh.database, { exact: true }).selectOption(databases[index]);
      await single.getByLabel(side + text.table, { exact: true }).selectOption(table('a'));
    }
    await single.getByRole('button', { name: batch.open, exact: true }).click();
    const overview = page.getByRole('dialog', { name: batch.title, exact: true });
    const start = (name: string) => overview.getByRole('button', { name, exact: true });
    const view = page.getByRole('dialog', { name: browse.title, exact: true });
    const button = (name: string) => view.getByRole('button', { name, exact: true });
    const rows = view.getByRole('table', { name: browse.rows, exact: true }).locator('tbody tr');
    const row = (suffix: string) => rows.filter({ hasText: 'browse_' + suffix });
    const values = view.getByRole('table', { name: browse.values, exact: true });
    const field = (name: string) => view.getByLabel(name, { exact: true });
    async function save(action: string, fileName: string, status: string, defaultPath: string = reportText.extractName) {
      const filePath = await setDataCompareReportPath(application, info, fileName, defaultPath);
      await button(action).click();
      await expect(view.getByText(status, { exact: true })).toBeVisible();
      return JSON.parse(await readFile(filePath, 'utf8')) as unknown;
    }
    await start(batch.match).click();
    await expect(overview.getByRole('table', { name: batch.result, exact: true })).toContainText('browse_c');
    // 目录读取后删除独占测试库的一张空表，验证失败项在整批与选摘中的表示。
    await right.exec('DROP TABLE browse_c');
    await start(browse.open).click();
    await expect(view).toContainText(browse.summary(2, 28));
    await expect(view).toContainText(browse.failed(1));
    await expect(rows).toHaveCount(25);
    await rows.first().getByRole('checkbox').check();
    await field(browse.jump).fill('2'); await button(browse.go).click();
    await expect(rows).toHaveCount(3);
    await rows.last().getByRole('checkbox').check();
    await button(resultText.review).click();
    await expect(rows).toHaveCount(2);
    await expect(row('a')).toHaveCount(1); await expect(row('b')).toHaveCount(1);
    await button(resultText.clearSelection).click();
    await field(resultText.key).fill('424242');
    await field(batch.changedTargetField).fill('note');
    await expect(rows).toHaveCount(2);
    await button(resultText.selectMatches).click();
    await row('a').getByRole('button').click();
    await expect(values).toContainText('NULL');
    await expect(values).toContainText('""');
    await button(browse.nextRow).click();
    await expect(values).toContainText('订单已出库');
    await expect(values).toContainText('正在备货');
    if (sqlite) await view.screenshot({ path: info.outputPath('跨表差异明细.png') });
    await right.exec("UPDATE browse_b SET note='已变更' WHERE id=424242");
    await field(browse.pair).selectOption(table('b'));
    await expect(rows).toHaveCount(1);
    await expect(view).toContainText(resultText.hidden(1));
    await expect(button(browse.exportSelected)).toBeDisabled();
    const filtered = dataCompareExtractSchema.parse(await save(browse.exportMatches, 'filtered-batch.json', reportText.extractSaved(1, 1)));
    expect(filtered).toMatchObject({ mode: 'filtered', failedPairs: 1, comparedPairs: 2, reports: [{
      source: { table: table('b') }, scope: { mode: 'filtered', key: '424242', kind: 'different', changedColumn: 1 },
      differences: [{ cells: [{ source: '订单已出库', target: '正在备货' }] }],
    }] });
    await button(resultText.review).click();
    const checked = dataCompareExtractSchema.parse(await save(browse.exportSelected, 'selected-batch.json', reportText.extractSaved(2, 2)));
    expect(checked.mode).toBe('selected');
    expect(checked.reports.map(item => item.target.table)).toEqual([table('a'), table('b')]);
    expect(checked.reports[0].differences[0].cells).toEqual([{ column: 1, source: null, target: '' }]);
    expect(checked.reports[1].differences).toEqual(filtered.reports[0].differences);
    const full = dataCompareBatchReportSchema.parse(await save(browse.exportAll, 'full-batch.json', reportText.batchSaved(3, 1), reportText.batchName));
    expect(full.comparisons.map(entry => entry.status === 'compared' ? entry.report.differences.length : entry.status)).toEqual([26, 2, 'failed']);
    await button(resultText.returnToMatches).click();
    await button(resultText.clearFilter).click();
    await view.locator('summary').filter({ hasText: resultText.valueFilter }).click();
    await field(batch.valueTargetField).fill('note');
    await expect(button(browse.exportMatches)).toBeDisabled();
    await field(resultText.valueSide).selectOption('source');
    await field(resultText.valueMode).selectOption('null');
    await expect(rows).toHaveCount(1);
    await expect(row('a')).toHaveCount(1);
    await field(resultText.valueMode).selectOption('empty');
    await expect(rows).toHaveCount(0);
    await field(resultText.valueSide).selectOption('target');
    await expect(row('a')).toHaveCount(1);
    await view.locator('summary').filter({ hasText: resultText.valueFilter }).click();
    // 选中一条将不再有差异的行。刷新后保留 A 的原勾选，B 的同键新值须单独确认。
    await button(resultText.clearFilter).click();
    await field(resultText.key).fill('88888');
    await row('b').getByRole('checkbox').check();
    await field(resultText.key).fill('424242');
    await left.exec("INSERT INTO browse_b VALUES (88888,'仅在目标'),(90001,'新差异')");
    const waiters = async () => {
      await left.exec('SELECT pg_stat_clear_snapshot()');
      return (await left.read("SELECT count(*)::integer AS total FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() AND wait_event_type = 'Lock'") as { total: number }[])[0].total;
    };
    if (postgres) {
      // 第一对完成后停止，原快照、筛选和隐藏勾选仍可核对，且第二对不能继续占锁。
      await left.exec('BEGIN; LOCK TABLE browse_b IN ACCESS EXCLUSIVE MODE');
      try {
        await button(browse.refresh).click();
        await expect(view).toContainText(batch.progress(1, 3));
        await expect.poll(waiters).toBe(1);
        await button(batch.cancel).click();
        await expect(view).toContainText(browse.cancelled);
        await expect.poll(waiters).toBe(0);
        await expect(view).toContainText(browse.checked(3));
        await expect(field(resultText.key)).toHaveValue('424242');
        await row('b').getByRole('button').click();
        await expect(values).toContainText('正在备货');
      } finally { await left.exec('ROLLBACK'); }
    }
    await button(browse.refresh).click();
    await expect(view).toContainText(browse.changeSummary(1, 1, 1));
    await expect(view).toContainText(browse.retained(1, 3));
    await expect(field(resultText.key)).toHaveValue('424242');
    await expect(rows).toHaveCount(2);
    await expect(row('a').getByRole('checkbox')).toBeChecked();
    await expect(row('b').getByRole('checkbox')).not.toBeChecked();
    await button(browse.recheck(1)).click();
    await expect(rows).toHaveCount(1);
    await row('b').getByRole('button').click();
    await expect(view.getByRole('table', { name: browse.previousValues })).toContainText('正在备货');
    await expect(view.getByRole('table', { name: browse.currentValues })).toContainText('已变更');
    if (sqlite) await view.screenshot({ path: info.outputPath('刷新跨表差异.png') });
    const refreshed = dataCompareExtractSchema.parse(await save(browse.exportGroup, 'changed-batch.json', reportText.extractSaved(1, 1)));
    expect(refreshed).toMatchObject({ mode: 'selected', failedPairs: 1,
      reports: [{ source: { table: table('b') }, differences: [{ cells: [{ target: '已变更' }] }] }] });
    await row('b').getByRole('checkbox').check();
    await expect(button(browse.preview)).toBeDisabled();
    await button(resultText.review).click();
    await expect(rows.getByRole('checkbox', { checked: true })).toHaveCount(2);
    await button(resultText.returnToMatches).click();
    await field(browse.group).selectOption('added');
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText('90001');
    await expect(row('b').getByRole('checkbox')).not.toBeChecked();
    await field(browse.group).selectOption('gone');
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText('88888');
    await expect(rows).toContainText(browse.previouslyChecked);
    await expect(rows.getByRole('checkbox')).toHaveCount(0);
    for (const action of [browse.exportAll, browse.exportGroup, browse.exportSelected, browse.preview]) await expect(button(action)).toHaveCount(0);
    await button(browse.views.all).click();
    await button(resultText.review).click();
    await expect(rows.getByRole('checkbox', { checked: true })).toHaveCount(2);
    await button(browse.back).click();
    const browseSecond = async () => {
      await start(subset.open).click();
      await overview.getByLabel(subset.choose(table('b'), table('b')), { exact: true }).check();
      await start(browse.subset).click();
    };
    if (postgres) {
      // 明确等到本例独占库内的读取被锁阻塞。停止后须释放等待者，且不得打开空明细。
      await left.exec('BEGIN; LOCK TABLE browse_b IN ACCESS EXCLUSIVE MODE');
      try {
        await browseSecond();
        await expect(overview.getByText(batch.progress(0, 1), { exact: true })).toBeVisible();
        await expect.poll(waiters).toBe(1);
        await start(batch.cancel).click();
        await expect(overview.getByText(batch.cancelled, { exact: true })).toBeVisible();
        await expect.poll(waiters).toBe(0);
        await expect(view).toHaveCount(0);
      } finally { await left.exec('ROLLBACK'); }
    }
    await browseSecond();
    await expect(view).toContainText(browse.summary(1, 2));
    await expect(row('a')).toHaveCount(0);
    await row('b').filter({ hasText: '424242' }).getByRole('button').click();
    await expect(values).toContainText('已变更');
    await left.exec("INSERT INTO browse_a VALUES (70000,'选区外'),(70001,'选区外')");
    await left.exec("INSERT INTO browse_b VALUES (70000,'仅选中表刷新')");
    await button(browse.refresh).click();
    await expect(view).toContainText(browse.summary(1, 3));
    await expect(view).toContainText(browse.changeSummary(1, 0, 0));
    await expect(row('a')).toHaveCount(0);
    await button(browse.back).click();
    const list = overview.getByRole('table', { name: batch.result, exact: true });
    await expect(list.getByRole('row').filter({ hasText: 'browse_a' })).toContainText(batch.leftOnly + ' 25');
    await expect(list.getByRole('row').filter({ hasText: 'browse_c' })).toContainText(batch.failed);
    expect(await right.read('SELECT note FROM browse_b WHERE id=424242')).toEqual([{ note: '已变更' }]);
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
    // 目标端的 browse_c 已在测试中移除，保留建表及读取失败时的原始现场。
    if (!sqlite) {
      await left.exec('DROP TABLE browse_a, browse_b, browse_c');
      await right.exec('DROP TABLE browse_a, browse_b');
    }
  } catch (error) { retainOwnedDesktopResources(info); throw error; }
  finally { await right?.close(); await left.close(); }
});

test('批量调整同步操作保留结果，临时选区只处理勾选表并沿用到剩余预览及跨段查找', async ({}, info) => {
  const { sqlite, postgres, mysqlFamily, targetDb, text, sync, page, command, names, databases, open, connect } = await comparisonFixture(info);
  const table = (suffix: string) => postgres ? '"public"."scope_' + suffix + '"' : 'scope_' + suffix;
  const first = sqlite ? 'main.scope_a' : postgres ? targetDb + '."public"."scope_a"' : '`' + targetDb + '`.`scope_a`';
  const left = await open(0);
  let right: FixtureConnection | undefined;
  try {
    right = await open(1);
    for (const name of ['a', 'b', 'c', 'd']) {
      const sql = 'CREATE TABLE scope_' + name + ' (id INTEGER PRIMARY KEY, note VARCHAR(32))' + (mysqlFamily ? ' ENGINE=InnoDB' : '');
      await left.exec(sql); await right.exec(sql);
    }
    await left.exec("INSERT INTO scope_a VALUES (1,'新甲'),(2,'新乙'),(3,'多余插入')");
    await right.exec("INSERT INTO scope_a VALUES (1,'旧甲'),(2,'旧乙'),(4,'禁止删除')");
    await left.exec("INSERT INTO scope_b VALUES (22000,'另一张表')");
    await right.exec("INSERT INTO scope_b VALUES (22000,'保持原值')");
    await left.exec("INSERT INTO scope_c VALUES (1,'未选项')");
    await connect();
    await (await command(text.title)).click();
    const single = page.getByRole('dialog', { name: text.title, exact: true });
    for (const [index, side] of [text.source, text.target].entries()) {
      await single.getByLabel(side + text.connection, { exact: true }).selectOption({ label: names[index] });
      if (!sqlite) await single.getByLabel(side + postgresDataCompareZh.database, { exact: true }).selectOption(databases[index]);
      await single.getByLabel(side + text.table, { exact: true }).selectOption(table('a'));
    }
    await single.getByRole('button', { name: batch.open, exact: true }).click();
    const overview = page.getByRole('dialog', { name: batch.title, exact: true });
    const button = (name: string) => overview.getByRole('button', { name, exact: true });
    await button(batch.match).click();
    const pair = (suffix: string) => overview.getByRole('table', { name: batch.result, exact: true })
      .getByRole('row').filter({ hasText: 'scope_' + suffix });
    const include = (suffix: string) => pair(suffix).getByLabel(sync.includePair(table(suffix), table(suffix)), { exact: true });
    const allowed = (suffix: string) => pair(suffix).getByLabel(batch.syncActionsForPair(table(suffix), table(suffix)), { exact: true });
    const picker = overview.getByRole('region', { name: subset.open, exact: true });
    const check = (suffix: string) => picker.getByLabel(subset.choose(table(suffix), table(suffix)), { exact: true });
    const panel = overview.getByRole('region', { name: policy.open, exact: true });
    const mode = panel.getByLabel(policy.mode, { exact: true }), scope = panel.getByLabel(policy.scope, { exact: true });
    const action = (name: string) => panel.getByRole('checkbox', { name, exact: true });
    const choose = async (...items: string[]) => {
      await button(subset.open).click();
      for (const name of items) await check(name).check();
    };
    await button(batch.run).click();
    await expect(pair('d')).toContainText(batch.different + ' 0');
    await choose('a', 'b');
    const query = picker.getByLabel(subset.search, { exact: true });
    await query.fill('scope_a');
    await expect(button(policy.open)).toBeDisabled();
    await expect(button(policy.preview)).toBeDisabled();
    await button(subset.show).click();
    await button(policy.open).click();
    await scope.selectOption('only');
    await mode.selectOption('replace');
    await expect(panel).toContainText(policy.choose);
    await action(sqliteDataSyncZh.update).check();
    await action(sqliteDataSyncZh.delete).check();
    await expect(panel).toContainText(policy.deleteOff);
    await expect(panel).toContainText(policy.summary(2, 4, 2, 4));
    await expect(panel).toContainText('插入 0 · 更新 3 · 删除 0');
    if (sqlite) await panel.screenshot({ path: info.outputPath('批量设置同步操作.png') });
    await button(policy.apply).click();
    await expect(pair('a')).toContainText(batch.different + ' 2');
    await expect(pair('b')).toContainText(batch.different + ' 1');
    await expect(allowed('a')).toHaveValue('update,delete');
    await expect(include('c')).not.toBeChecked();
    await expect(include('d')).not.toBeChecked();
    await choose('d');
    await expect(button(policy.preview)).toBeDisabled();
    await expect(picker).toContainText(policy.blocked);
    await button(policy.open).click();
    await scope.selectOption('include');
    await mode.selectOption('replace');
    await action(sqliteDataSyncZh.insert).check();
    await button(policy.apply).click();
    await expect(include('d')).toBeChecked();
    await choose('d');
    await button(policy.open).click();
    await mode.selectOption('forbid');
    await action(sqliteDataSyncZh.insert).check();
    await expect(panel).toContainText(policy.empty(table('d')));
    await expect(button(policy.apply)).toHaveCount(0);
    await button(policy.back).click();
    await expect(check('d')).toBeChecked();
    await button(subset.cancel).click();

    const profiles = overview.locator('details').filter({ has: page.getByText(profileText.title, { exact: true }) });
    await profiles.locator('summary').click();
    await profiles.getByLabel(profileText.name, { exact: true }).fill('保留操作限制');
    await profiles.getByRole('button', { name: profileText.add, exact: true }).click();
    await expect(profiles.getByText(profileText.saved, { exact: true })).toBeVisible();
    await allowed('a').selectOption('insert');
    await include('c').check();
    await profiles.getByLabel(profileText.select, { exact: true }).selectOption('保留操作限制');
    await profiles.getByRole('button', { name: profileText.apply, exact: true }).click();
    await expect(profiles.getByText(profileText.applied, { exact: true })).toBeVisible();
    await expect(allowed('a')).toHaveValue('update,delete');
    await expect(allowed('d')).toHaveValue('insert');
    await expect(include('c')).not.toBeChecked();
    await expect(overview.getByRole('checkbox', { name: sqliteDataSyncZh.delete, exact: true })).not.toBeChecked();
    await profiles.locator('summary').click();

    // 保存在方案中的删除权限不能绕过当前批次关闭的删除开关。
    await choose();
    const view = picker.getByLabel(subset.view, { exact: true });
    await view.selectOption('delete');
    await expect(picker).toContainText(subset.empty);
    await view.selectOption('update');
    await expect(check('a')).toBeVisible();
    await expect(check('b')).toBeVisible();
    await expect(check('c')).toHaveCount(0);
    await expect(check('d')).toHaveCount(0);
    await view.selectOption('insert');
    await expect(check('d')).toBeVisible();
    await expect(check('a')).toHaveCount(0);
    await button(subset.cancel).click();

    // 只处理甲表的一条更新，再从剩余预览继续，乙表一直是已纳入同步的有效表。
    await choose('a');
    await button(policy.preview).click();
    const preview = overview.getByRole('group', { name: sync.previewTitle, exact: true });
    const confirmation = overview.getByLabel(sqliteDataSyncZh.confirm, { exact: true });
    await expect(preview).toContainText(policy.temporary(1));
    await expect(preview).toContainText('插入 0 · 更新 2 · 删除 0');
    const scopeDetails = preview.locator('details').filter({ hasText: policy.temporary(1) });
    await scopeDetails.locator('summary').click();
    await expect(scopeDetails).toContainText(table('a') + ' → ' + table('a'));
    await expect(scopeDetails).not.toContainText(table('b'));
    await expect(include('b')).toBeChecked();
    await preview.getByRole('listitem').getByRole('checkbox').last().uncheck();
    await confirmation.fill(first);
    await button(sync.apply).click();
    await expect(overview.getByRole('status').filter({ hasText: sync.confirmed })).toBeVisible();
    await button(policy.resume(1)).click();
    await expect(preview).toContainText(policy.temporary(1));
    await expect(preview).toContainText(sync.selectionCount(0, 1));
    await expect(confirmation).toHaveValue('');
    await preview.getByRole('button', { name: sync.selectAll, exact: true }).click();
    await confirmation.fill(first);
    await button(sync.apply).click();
    await expect(overview.getByRole('status').filter({ hasText: sync.confirmed })).toBeVisible();
    expect(await right.read('SELECT id,note FROM scope_a ORDER BY id')).toEqual([
      { id: 1, note: '新甲' }, { id: 2, note: '新乙' }, { id: 4, note: '禁止删除' },
    ]);
    expect(await right.read('SELECT note FROM scope_b')).toEqual([{ note: '保持原值' }]);
    expect(await right.read('SELECT id FROM scope_c')).toEqual([]);

    // 乙表有同键更新，跨段和全量检索都不能把它带入丁表临时预览。
    for (let start = 20000; start <= 22000; start += 500) {
      const values = Array.from({ length: Math.min(500, 22001 - start) }, (_, i) => '(' + (start + i) + ",'候选记录')");
      await left.exec('INSERT INTO scope_d VALUES ' + values.join(','));
    }
    await choose('d');
    await button(policy.preview).click();
    await expect(preview).toContainText(sync.candidateRange(1, 2000, 2001));
    await preview.getByRole('button', { name: sync.nextCandidates, exact: true }).click();
    await expect(preview).toContainText(sync.candidateRange(2001, 2001, 2001));
    await preview.getByLabel(sync.filterKey, { exact: true }).fill('22000');
    await preview.getByRole('button', { name: sync.searchAllCandidates, exact: true }).click();
    await expect(preview).toContainText('全部候选匹配 1 条');
    await expect(preview.getByRole('listitem')).toContainText('22000');
    await expect(preview).toContainText(policy.temporary(1));
    await preview.getByRole('button', { name: sync.resetCandidateSearch, exact: true }).click();
    await expect(preview).toContainText(sync.candidateRange(1, 2000, 2001));
    await button(sync.back).click();
    await expect(include('b')).toBeChecked();
    await expect(include('c')).not.toBeChecked();
    await expect(allowed('d')).toHaveValue('insert');
    await button(sync.preview).click();
    await expect(preview).toContainText(sync.candidateRange(1, 2000, 2002));
    await expect(preview).not.toContainText(policy.temporary(1));
    expect(await right.read('SELECT id FROM scope_d')).toEqual([]);
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) { retainOwnedDesktopResources(info); throw error; }
  finally { await right?.close(); await left.close(); }
});

test('批量设置比较字段保留异名列和各表主键，保存后重载，同步不更新排除列', async ({}, info) => {
  const { sqlite, postgres, mysqlFamily, targetDb, text, sync, page, command, names, databases, open, connect } = await comparisonFixture(info);
  const table = (suffix: string) => postgres ? '"public"."col_' + suffix + '"' : 'col_' + suffix;
  const left = await open(0);
  let right: FixtureConnection | undefined;
  try {
    right = await open(1);
    for (const suffix of ['a', 'b', 'c', 'd']) {
      const create = 'CREATE TABLE col_' + suffix + ' (' + (suffix === 'b' ? 'code' : 'id') + ' INTEGER PRIMARY KEY, ';
      const tail = ' VARCHAR(32), stamp VARCHAR(32))' + (mysqlFamily ? ' ENGINE=InnoDB' : '');
      await left.exec(create + 'note' + tail);
      await right.exec(create + (suffix === 'c' ? 'note' : 'label') + tail);
      await left.exec("INSERT INTO col_" + suffix + " VALUES (1,'新值','来源时间')");
      await right.exec("INSERT INTO col_" + suffix + " VALUES (1,'" + (suffix === 'c' ? '新值' : '旧值') + "','本地时间')");
    }
    await connect();
    await (await command(text.title)).click();
    const single = page.getByRole('dialog', { name: text.title, exact: true });
    for (const [index, side] of [text.source, text.target].entries()) {
      await single.getByLabel(side + text.connection, { exact: true }).selectOption({ label: names[index] });
      if (!sqlite) await single.getByLabel(side + postgresDataCompareZh.database, { exact: true }).selectOption(databases[index]);
      await single.getByLabel(side + text.table, { exact: true }).selectOption(table('a'));
    }
    await single.getByRole('button', { name: batch.open, exact: true }).click();
    const overview = page.getByRole('dialog', { name: batch.title, exact: true });
    const button = (name: string) => overview.getByRole('button', { name, exact: true });
    await button(batch.match).click();
    const row = (suffix: string) => overview.getByRole('table', { name: batch.result, exact: true })
      .getByRole('row').filter({ hasText: 'col_' + suffix });
    const include = (suffix: string) => row(suffix).getByLabel(sync.includePair(table(suffix), table(suffix)), { exact: true });
    await include('c').uncheck();
    await include('d').uncheck();
    const actions = row('b').getByLabel(batch.syncActionsForPair(table('b'), table('b')), { exact: true });
    await actions.selectOption('update');
    await row('a').getByRole('button', { name: batch.editFields, exact: true }).click();
    const editor = overview.getByRole('region', { name: batch.fieldEditor(table('a'), table('a')), exact: true });
    await editor.getByRole('button', { name: mapping.matchSameName, exact: true }).click();
    await editor.getByLabel(mapping.key + ' id', { exact: true }).check();
    await editor.getByLabel(mapping.source, { exact: true }).selectOption('note');
    await editor.getByLabel(mapping.target, { exact: true }).selectOption('label');
    await editor.getByRole('button', { name: mapping.add, exact: true }).click();
    await row('a').getByRole('button', { name: batch.finishFields, exact: true }).click();
    const panel = overview.getByRole('region', { name: columns.open, exact: true });
    const mode = panel.getByLabel(columns.action, { exact: true });
    const pick = (suffix: string) => panel.getByLabel(columns.choosePair(table(suffix), table(suffix)), { exact: true });
    const choose = (name: string) => panel.getByLabel(columns.choose(name), { exact: true });
    const click = (name: string) => panel.getByRole('button', { name, exact: true }).click();
    const openPanel = async () => { await button(columns.open).click(); await expect(mode).toBeVisible(); };
    await openPanel();
    await mode.selectOption('copy');
    await panel.getByLabel(columns.template, { exact: true }).selectOption({ label: table('a') + ' → ' + table('a') });
    await expect(pick('a')).toBeDisabled();
    await expect(pick('b')).toBeDisabled();
    await expect(pick('c')).toBeDisabled();
    await pick('d').check();
    await panel.getByLabel(columns.keepKeys, { exact: true }).check();
    await expect(pick('d')).not.toBeChecked();
    await expect(panel).toContainText('code → code');
    await click(columns.selectAll);
    await expect(panel.getByRole('status')).toHaveText(columns.summary(2, 2, 4));
    await click(columns.apply);
    await button(batch.run).click();
    for (const name of ['a', 'b', 'c', 'd']) await expect(row(name)).toContainText(batch.different + ' 1');

    await openPanel();
    await panel.getByLabel(columns.search, { exact: true }).fill('STA');
    await choose('stamp').check();
    await click(columns.selectNew);
    await expect(panel.getByRole('status')).toHaveText(columns.summary(1, 4, 4));
    await expect(pick('c')).toBeChecked();
    await click(columns.apply);
    await expect(row('c')).toContainText(batch.pending);
    await expect(row('a')).toContainText(batch.different + ' 1');
    await openPanel();
    await choose('stamp').check();
    await click(columns.selectAll);
    await expect(panel.getByRole('status')).toHaveText(columns.summary(3, 3, 4));
    await panel.getByRole('row').filter({ hasText: 'col_b' }).getByText(columns.mapping(2), { exact: true }).click();
    await expect(panel.getByRole('row').filter({ hasText: 'col_b' })).toContainText('note → label');
    if (sqlite) await panel.screenshot({ path: info.outputPath('批量设置比较字段.png') });
    await click(columns.apply);
    await expect(actions).toHaveValue('update');
    await expect(include('d')).not.toBeChecked();
    const profiles = overview.locator('details').filter({ has: page.getByText(profileText.title, { exact: true }) });
    await profiles.locator('summary').click();
    await profiles.getByLabel(profileText.name, { exact: true }).fill('排除本地字段');
    await profiles.getByRole('button', { name: profileText.add, exact: true }).click();
    await expect(profiles.getByText(profileText.saved, { exact: true })).toBeVisible();
    await openPanel();
    await mode.selectOption('fill');
    await click(columns.selectAll);
    await click(columns.apply);
    await expect(row('b')).toContainText(batch.customFields(3));
    await openPanel();
    await mode.selectOption('reset');
    await expect(pick('a')).toBeDisabled();
    await pick('c').check();
    await click(columns.apply);
    await expect(row('c')).toContainText(batch.editFields);
    await openPanel();
    await mode.selectOption('keep');
    await choose('note').check();
    await pick('a').check();
    await choose('stamp').check();
    await expect(pick('a')).not.toBeChecked();
    await choose('stamp').uncheck();
    await pick('a').check();
    await click(columns.apply);
    await expect(row('a')).toContainText(batch.customFields(2));
    await expect(row('b')).toContainText(batch.customFields(3));
    await profiles.getByLabel(profileText.select, { exact: true }).selectOption('排除本地字段');
    await profiles.getByRole('button', { name: profileText.apply, exact: true }).click();
    await expect(profiles.getByText(profileText.applied, { exact: true })).toBeVisible();
    await expect(row('b')).toContainText(batch.customFields(2));
    await expect(row('c')).toContainText(batch.customFields(2));
    await button(batch.run).click();
    await expect(row('c')).toContainText(batch.equal + ' 1');
    await expect(row('d')).toContainText(batch.different + ' 1');
    await button(sync.preview).click();
    const preview = overview.getByRole('group', { name: sync.previewTitle, exact: true });
    await expect(preview).toContainText('插入 0 · 更新 2 · 删除 0');
    await expect(button(columns.open)).toBeDisabled();
    const values = (name: string) => right!.read('SELECT label,stamp FROM col_' + name);
    expect(await values('a')).toEqual([{ label: '旧值', stamp: '本地时间' }]);
    const first = sqlite ? 'main.col_a' : postgres ? targetDb + '."public"."col_a"' : '`' + targetDb + '`.`col_a`';
    await overview.getByLabel(sqliteDataSyncZh.confirm, { exact: true }).fill(first + ' 等 2 张表');
    await button(sync.apply).click();
    await expect(overview.getByRole('status').filter({ hasText: sync.confirmed })).toBeVisible();
    for (const name of ['a', 'b']) expect(await values(name)).toEqual([{ label: '新值', stamp: '本地时间' }]);
    expect(await values('d')).toEqual([{ label: '旧值', stamp: '本地时间' }]);
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) { retainOwnedDesktopResources(info); throw error; }
  finally { await right?.close(); await left.close(); }
});

test('多表同步使用各表筛选，既核对同键行也拒绝不完整范围', async ({}, info) => {
  test.setTimeout(135000);
  const { sqlite, postgres, mysqlFamily, user, targetDb, text, sync, page, application, command, names, databases, open, connect } =
    await comparisonFixture(info);
  const left = await open(0);
  let right: FixtureConnection | undefined;
  try {
    right = await open(1);
    for (const db of [left, right]) for (const table of ['alpha', 'beta', 'gamma', 'delta']) {
      const mappedTarget = db === right && table === 'alpha';
      const constraint = !mysqlFamily && db === right && table === 'beta' ? ", CHECK (note <> '回滚验证值')" : '';
      await db.exec('CREATE TABLE ' + table + ' (id INTEGER' + (mysqlFamily && mappedTarget ? ' NOT NULL' : ' PRIMARY KEY') +
        ', ' + (mappedTarget ? 'district' : 'region') + ' INTEGER NOT NULL, note VARCHAR(32)' + constraint + ')' + (mysqlFamily ? ' ENGINE=InnoDB' : ''));
    }
    const tableEngine = mysqlFamily ? ' ENGINE=InnoDB' : '';
    await left.exec("CREATE TABLE handoff_left (id INTEGER PRIMARY KEY, label VARCHAR(32) DEFAULT '缺省')" + tableEngine);
    await right.exec('CREATE TABLE handoff_right (id INTEGER PRIMARY KEY)' + tableEngine);
    await left.exec("INSERT INTO handoff_left VALUES (7, '来源')");
    await right.exec('INSERT INTO handoff_right VALUES (7)');
    // 比较只选 id 与 note，额外来源列在追加和按键传输中都必须显式跳过。
    await left.exec('CREATE TABLE draft_source (id INTEGER PRIMARY KEY, note VARCHAR(32), source_extra VARCHAR(32))' + tableEngine);
    await right.exec('CREATE TABLE draft_target (id INTEGER PRIMARY KEY, label VARCHAR(32))' + tableEngine);
    await left.exec('CREATE TABLE draft_aux (id INTEGER PRIMARY KEY, note VARCHAR(32))' + tableEngine);
    await right.exec('CREATE TABLE draft_aux_target (id INTEGER NOT NULL UNIQUE, note VARCHAR(32))' + tableEngine);
    await left.exec("INSERT INTO draft_source VALUES (81,'选中','不传输'),(82,'范围外','不传输')");
    await left.exec("INSERT INTO draft_aux VALUES (91,'第二对'),(92,'不得传输')");
    await left.exec('CREATE TABLE hold_left (id INTEGER PRIMARY KEY)' + tableEngine);
    await right.exec('CREATE TABLE hold_right (id INTEGER PRIMARY KEY)' + tableEngine);
    await left.exec('INSERT INTO hold_left VALUES (93)');
    await left.exec("INSERT INTO alpha VALUES(1,41,'左更新'),(2,0,'范围外左'),(3,41,'左新增'),(5,0,'外侧左独有')");
    await right.exec("INSERT INTO alpha VALUES(1,0,'右原值'),(2,0,'范围外右'),(4,41,'右删除'),(6,0,'外侧右独有')");
    await left.exec("INSERT INTO beta VALUES(11,0,'左更新二'),(12,73,'左新增二'),(15,41,'另一个范围')");
    await right.exec("INSERT INTO beta VALUES(11,73,'右原值二'),(13,73,'右删除二'),(16,41,'另一范围保留')");
    const fill = async (db: FixtureConnection, table: string, first: number, last: number, region: (id: number) => number, note: string) => {
      for (let start = first; start <= last; start += 500) {
        const rows = Array.from({ length: Math.min(500, last + 1 - start) }, (_, index) => {
          const id = start + index;
          return '(' + id + ',' + region(id) + ", '" + note + "')";
        });
        await db.exec('INSERT INTO ' + table + ' VALUES ' + rows.join(','));
      }
    };
    for (const db of [left, right]) {
      await fill(db, 'alpha', 1000, 11000, () => 0, '批次外');
      await fill(db, 'beta', 1000, 1129, () => 73, '相同');
      await fill(db, 'gamma', 1, 10001, id => (db === left ? id <= 5000 : id > 5000) ? 99 : 0, '预算样本');
    }
    await fill(left, 'delta', 1, 10001, () => 0, '未命中');
    if (mysqlFamily) await right.exec("ALTER TABLE alpha ADD COLUMN local_only VARCHAR(32) NOT NULL DEFAULT '保留'");
    const data = async (db: FixtureConnection) => Promise.all([
      db.read('SELECT id,' + (db === right ? 'district AS region' : 'region') + ',note FROM alpha WHERE id<1000 ORDER BY id'),
      db.read('SELECT id,region,note FROM beta WHERE id<1000 ORDER BY id'),
    ]);
    const sourceSnapshot = await data(left), targetSnapshot = await data(right);
    await connect();
    await (await command(text.title)).click();
    const single = page.getByRole('dialog', { name: text.title, exact: true });
    async function chooseReportFile(filePath?: string, defaultPath: string = reportText.defaultName) {
      await application.evaluate(({ dialog }, { filePath, title, defaultPath }) => {
        const original = dialog.showSaveDialog;
        dialog.showSaveDialog = (async (...args: unknown[]) => {
          dialog.showSaveDialog = original;
          const options = args.at(-1) as Electron.SaveDialogOptions;
          if (options.title !== title || options.defaultPath !== defaultPath) throw Error('非本例差异报告文件选择');
          return filePath ? { canceled: false, filePath } : { canceled: true, filePath: '' };
        }) as typeof original;
      }, { filePath, title: reportText.save, defaultPath });
    }
    async function exportReport(label: string, fileName: string, count: number) {
      const filePath = info.outputPath(fileName);
      await chooseReportFile(filePath);
      await single.getByRole('button', { name: label, exact: true }).click();
      await expect(single.getByText(reportText.saved(count), { exact: true })).toBeVisible();
      return dataCompareReportSchema.parse(JSON.parse(await readFile(filePath, 'utf8')));
    }
    async function exportSqlReview(owner: Locator, fileName: string, cancelFirst = false) {
      const filePath = info.outputPath(fileName);
      await application.evaluate(({ dialog, BrowserWindow }, input) => {
        const original = dialog.showSaveDialog;
        let cancel = input.cancelFirst;
        dialog.showSaveDialog = (async (...args: unknown[]) => {
          if (args[0] !== BrowserWindow.getAllWindows()[0] ||
              (args[1] as Electron.SaveDialogOptions).defaultPath !== '数据同步审阅.sql') throw Error('非本例数据同步 SQL 文件选择');
          if (cancel) { cancel = false; return { canceled: true, filePath: '' }; }
          dialog.showSaveDialog = original;
          return { canceled: false, filePath: input.filePath };
        }) as typeof original;
      }, { filePath, cancelFirst });
      const save = owner.getByRole('button', { name: reviewText.exportSql, exact: true });
      if (cancelFirst) {
        await save.click();
        await expect(save).toBeEnabled();
        await expect(readFile(filePath)).rejects.toMatchObject({ code: 'ENOENT' });
      }
      await save.click();
      await expect(owner.getByText(reviewText.exportedSql(fileName), { exact: true })).toBeVisible();
      const script = await readFile(filePath, 'utf8');
      expect(script.split('\n').filter(Boolean).every(line => line.startsWith('-- '))).toBe(true);
      expect(script).toContain('-- 右侧数据库 ' + (sqlite ? 'main' : targetDb));
      return script;
    }
    const relation = (name: string) => postgres ? '"public"."' + name + '"' : name;
    for (const [index, side] of [text.source, text.target].entries()) {
      await single.getByLabel(side + text.connection, { exact: true }).selectOption({ label: names[index] });
      if (!sqlite) await single.getByLabel(side + postgresDataCompareZh.database, { exact: true }).selectOption(databases[index]);
      await single.getByLabel(side + text.table, { exact: true }).selectOption(relation(index === 0 ? 'draft_source' : 'draft_target'));
    }
    // 单表打开预览后返回，批量再带入同一过滤表对和第二组异名表，由原入口明确确认传输。
    await single.getByLabel(text.filterColumn, { exact: true }).fill('note');
    await single.getByLabel(text.filterTargetColumn, { exact: true }).fill('label');
    await single.getByLabel(text.filterValue, { exact: true }).fill('选中');
    await single.getByText(mapping.title, { exact: true }).click();
    for (const [sourceField, targetField] of [['id', 'id'], ['note', 'label']]) {
      await single.getByLabel(mapping.source, { exact: true }).selectOption(sourceField);
      await single.getByLabel(mapping.target, { exact: true }).selectOption(targetField);
      await single.getByRole('button', { name: mapping.add, exact: true }).click();
    }
    await single.getByRole('checkbox', { name: mapping.key + ' id', exact: true }).check();
    // 模拟较窄的操作区，核对新增入口及原有操作均能完整显示。
    expect(await single.locator('footer.modal-footer').evaluate(footer => {
      const width = footer.style.width;
      try {
        footer.style.width = '560px';
        return footer.scrollWidth <= footer.clientWidth && footer.scrollHeight <= footer.clientHeight;
      } finally { footer.style.width = width; }
    })).toBe(true);
    // 比较可以按非唯一字段匹配，传输不得擅自退回主键或追加。
    const checkKeys = page.getByRole('dialog', { name: keyed.open, exact: true });
    const createDraft = checkKeys.getByRole('button', { name: keyed.create, exact: true });
    await single.getByRole('checkbox', { name: mapping.key + ' note', exact: true }).check();
    await single.getByRole('button', { name: keyed.open, exact: true }).click();
    await expect(checkKeys).toContainText(keyed.noIndex(['id', 'label']));
    await expect(createDraft).toBeDisabled();
    const editKey = page.getByRole('dialog', { name: keyed.change, exact: true });
    const choosePrimary = async () => {
      await checkKeys.getByRole('button', { name: keyed.change, exact: true }).click();
      await editKey.getByLabel(keyed.index, { exact: true }).selectOption('0');
      await expect(editKey.getByRole('row').filter({ hasText: 'note' })).toContainText(keyed.data);
      await expect(editKey.getByRole('row').filter({ hasText: 'id' })).toContainText(keyed.match);
      await editKey.getByRole('button', { name: keyed.apply, exact: true }).click();
    };
    await choosePrimary();
    await expect(createDraft).toBeEnabled();
    await checkKeys.getByRole('button', { name: keyed.reset, exact: true }).click();
    await expect(createDraft).toBeDisabled();
    await choosePrimary();
    await createDraft.click();
    const singleTransfer = page.getByRole('dialog', { name: sqlite ? sqliteTransfer.title : postgres ? postgresTransfer.title : mysqlDataTransferTitle, exact: true });
    await singleTransfer.getByRole('button', { name: sqlite ? sqliteTransfer.preview : postgres ? postgresTransfer.preview : mysqlTransfer.preview, exact: true }).click();
    await expect(singleTransfer.getByLabel(sqlite ? sqliteTransfer.confirmTable : postgres ? postgresTransfer.confirm : mysqlTransfer.targetHint, { exact: true })).toBeVisible();
    await singleTransfer.getByRole('button', { name: batch.backToDataComparison, exact: true }).click();
    await single.getByText(mapping.title, { exact: true }).click();
    await expect(single.getByRole('checkbox', { name: mapping.key + ' note', exact: true })).toBeChecked();
    await single.getByRole('checkbox', { name: mapping.key + ' note', exact: true }).uncheck();
    await single.getByRole('button', { name: batch.openTransferDraft, exact: true }).click();
    await expect(singleTransfer.getByText(batch.transferDraftFromComparison, { exact: true })).toBeVisible();
    await singleTransfer.getByRole('button', { name: sqlite ? sqliteTransfer.preview : postgres ? postgresTransfer.preview : mysqlTransfer.preview, exact: true }).click();
    await expect(singleTransfer.getByLabel(sqlite ? sqliteTransfer.confirmTable : postgres ? postgresTransfer.confirm : mysqlTransfer.targetHint, { exact: true })).toBeVisible();
    expect(await right.read('SELECT id FROM draft_target')).toEqual([]);
    await singleTransfer.getByRole('button', { name: batch.backToDataComparison, exact: true }).click();
    await expect(single.getByLabel(text.filterTargetColumn, { exact: true })).toHaveValue('label');
    await single.getByRole('button', { name: keyed.open, exact: true }).click();
    await expect(checkKeys).toContainText(keyed.progress(1, 1, 1));
    await checkKeys.getByLabel(keyed.mode, { exact: true }).selectOption('update-existing');
    await createDraft.click();
    await expect(singleTransfer.getByText(batch.keyedTransferDraft, { exact: true })).toBeVisible();
    await expect(singleTransfer.locator('select').filter({ has: page.locator('option[value="merge"]') }).first())
      .toHaveValue(mysqlFamily ? 'updateExisting' : 'update-existing');
    await singleTransfer.getByRole('button', { name: batch.backToDataComparison, exact: true }).click();
    await single.getByRole('button', { name: batch.open, exact: true }).click();
    const draftBatch = page.getByRole('dialog', { name: batch.title, exact: true });
    // 规则只应绑定现有目标，随后在传输与结构目录中分别核对真实名称和提交范围。
    async function pairAuxiliary(dialog: Locator) {
      await dialog.getByRole('button', { name: rules.open, exact: true }).click();
      const preview = dialog.getByRole('region', { name: rules.title, exact: true });
      if (postgres) {
        await preview.getByLabel(rules.sourceSchema, { exact: true }).selectOption('public');
        await preview.getByLabel(rules.targetSchema, { exact: true }).selectOption('public');
      }
      await preview.getByLabel(rules.sourcePrefix, { exact: true }).fill('draft_');
      await preview.getByLabel(rules.targetPrefix, { exact: true }).fill('draft_');
      await preview.getByLabel(rules.targetSuffix, { exact: true }).fill('_target');
      await preview.getByLabel(rules.choose(relation('draft_aux'), relation('draft_aux_target')), { exact: true }).check();
      await preview.getByRole('button', { name: rules.apply, exact: true }).click();
      await expect(preview).toHaveCount(0);
    }
    await pairAuxiliary(draftBatch);
    // 第一对已带入自定义键和异名字段，批量选键只补第二对；传输草稿须沿用两种映射和原筛选。
    await draftBatch.getByRole('button', { name: keys.open, exact: true }).click();
    const picker = draftBatch.getByRole('region', { name: keys.open, exact: true });
    await expect(picker.getByRole('status')).toHaveText(keys.summary(1, 1, 1));
    await expect(picker.getByLabel(keys.choosePair(relation('draft_aux'), relation('draft_aux_target')), { exact: true })).toBeChecked();
    await expect(picker).toContainText(mapping.plan('id → id', 2));
    await picker.getByRole('button', { name: keys.apply, exact: true }).click();
    await expect(draftBatch.getByRole('button', { name: batch.customFields(2), exact: true })).toHaveCount(2);
    await expect(draftBatch.getByRole('button', { name: keys.open, exact: true })).toBeDisabled();
    const openFilters = (dialog: Locator) => dialog.getByRole('button', { name: filters.open, exact: true }).click();
    const filterPanel = page.getByRole('region', { name: filters.open, exact: true });
    const chooseFilter = (source: string, target = source) =>
      filterPanel.getByLabel(filters.choosePair(relation(source), relation(target)), { exact: true });
    const editFilters = (name: string) => filterPanel.getByRole('button', { name, exact: true }).click();
    const filterMode = filterPanel.getByLabel(filters.mode, { exact: true });
    const filterColumn = filterPanel.getByLabel(text.filterColumn, { exact: true });
    const filterValue = filterPanel.getByLabel(text.filterValue, { exact: true });
    // 目标 label 只在第一对存在。自动配对沿用第一对映射，第二对按同名列筛选后传输。
    await openFilters(draftBatch);
    await editFilters(filters.copyFrom(relation('draft_source')));
    await expect(filterColumn).toHaveValue('note');
    await expect(filterValue).toHaveValue('选中');
    await expect(chooseFilter('draft_source', 'draft_target')).toBeDisabled();
    await expect(chooseFilter('draft_aux', 'draft_aux_target')).toBeEnabled();
    await filterValue.fill('第二对');
    const filterTarget = filterPanel.getByLabel(text.filterTargetColumn, { exact: true });
    await filterTarget.selectOption('label');
    await expect(chooseFilter('draft_aux', 'draft_aux_target')).toBeDisabled();
    await expect(filterPanel).toContainText(filters.missingRight);
    await filterTarget.selectOption('');
    await expect(chooseFilter('draft_source', 'draft_target')).toBeEnabled();
    await editFilters(filters.selectNew);
    await expect(chooseFilter('draft_source', 'draft_target')).not.toBeChecked();
    await expect(chooseFilter('draft_aux', 'draft_aux_target')).toBeChecked();
    await editFilters(filters.apply);
    await expect(draftBatch.getByText(filters.applied(1), { exact: true })).toBeVisible();
    const batchTransfer = page.getByRole('dialog', { name: sqlite ? sqliteTransfer.title : postgres ? postgresBatchTransfer.title : mysqlDataTransferTitle, exact: true });
    await draftBatch.getByRole('button', { name: batch.openTransferDraft, exact: true }).click();
    await expect(batchTransfer.getByText(batch.transferDraftFromComparison, { exact: true })).toBeVisible();
    await batchTransfer.getByRole('button', { name: batch.backToDataComparison, exact: true }).click();
    await draftBatch.getByRole('button', { name: batch.run, exact: true }).click();
    await expect(draftBatch.getByRole('row').filter({ hasText: 'draft_aux_target' })).toContainText('仅左侧 1 · 仅右侧 0 · 字段值不同 0');
    expect(await right.read('SELECT id FROM draft_aux_target')).toEqual([]);
    // 增加一张能正常写入的表，但不把它带入传输。搜索隐藏的选择必须先核对，草稿才可打开。
    await draftBatch.getByLabel(batch.source, { exact: true }).selectOption(relation('hold_left'));
    await draftBatch.getByLabel(batch.target, { exact: true }).selectOption(relation('hold_right'));
    await draftBatch.getByRole('button', { name: batch.add, exact: true }).click();
    const chooseSome = (dialog: Locator) => dialog.getByRole('button', { name: subset.open, exact: true }).click();
    const partial = page.getByRole('region', { name: subset.open, exact: true });
    const partialButton = (name: string) => partial.getByRole('button', { name, exact: true });
    const partialView = partial.getByLabel(subset.view, { exact: true });
    const partialSearch = partial.getByLabel(subset.search, { exact: true });
    const selectPair = (source: string, target = source) => partial.getByLabel(subset.choose(relation(source), relation(target)), { exact: true });
    await chooseSome(draftBatch);
    await partialView.selectOption('source-only');
    await partialButton(subset.select).click();
    await expect(partial.getByRole('status')).toHaveText(subset.summary(2, 3));
    await partialSearch.fill('draft_target');
    await expect(partial).toContainText(subset.hidden(1));
    await expect(partialButton(subset.transfer)).toBeDisabled();
    await expect(partialButton(keyed.subset)).toBeDisabled();
    await partialButton(subset.show).click();
    await expect(selectPair('draft_source', 'draft_target')).toBeChecked();
    await expect(selectPair('draft_aux', 'draft_aux_target')).toBeChecked();
    await partialButton(subset.transfer).click();
    await batchTransfer.getByRole('button', { name: sqlite ? sqliteTransfer.preview : postgres ? postgresBatchTransfer.preview : mysqlTransfer.preview, exact: true }).click();
    const applyDraft = batchTransfer.getByRole('button', { name: sqlite ? sqliteTransfer.apply : postgres ? postgresBatchTransfer.applyBatchWrite : mysqlTransfer.apply, exact: true });
    await batchTransfer.getByLabel(sqlite ? sqliteTransfer.confirm : postgres ? postgresBatchTransfer.confirm : mysqlTransfer.targetHint, { exact: true }).fill(sqlite ? 'main' : targetDb);
    if (mysqlFamily) await batchTransfer.getByRole('checkbox', { name: mysqlTransfer.appendAcknowledge, exact: true }).check();
    await applyDraft.click();
    await expect(batchTransfer.getByRole('button', { name: batch.openTransferScope, exact: true })).toBeEnabled();
    expect(await right.read('SELECT id,label FROM draft_target ORDER BY id')).toEqual([{ id: 81, label: '选中' }]);
    expect(await right.read('SELECT id,note FROM draft_aux_target')).toEqual([{ id: 91, note: '第二对' }]);
    expect(await right.read('SELECT id FROM hold_right')).toEqual([]);
    await batchTransfer.getByRole('button', { name: batch.backToDataComparison, exact: true }).click();
    await expect(draftBatch.getByText(batch.returnedFromTransfer, { exact: true })).toBeVisible();
    await expect(draftBatch.getByRole('row').filter({ hasText: 'hold_right' })).toContainText(batch.pending);
    // 目标一张表有待更新的主键行，另一张只有唯一索引且缺行。复用两种键，保留来源筛选和未选表。
    await right.exec("UPDATE draft_target SET label='旧值' WHERE id=81");
    await right.exec('DELETE FROM draft_aux_target WHERE id=91');
    await draftBatch.getByRole('button', { name: keyed.open, exact: true }).click();
    await expect(checkKeys).toContainText(keyed.progress(3, 3, 3));
    await checkKeys.getByRole('button', { name: batch.backToDataComparison, exact: true }).click();
    await chooseSome(draftBatch);
    await selectPair('draft_source', 'draft_target').check();
    await selectPair('draft_aux', 'draft_aux_target').check();
    await partialButton(keyed.subset).click();
    await expect(checkKeys).toContainText(keyed.progress(2, 2, 2));
    await expect(checkKeys.getByRole('row').filter({ hasText: 'draft_aux_target' })).toContainText(keyed.unique(''));
    await expect(checkKeys.getByRole('row').filter({ hasText: 'draft_source' })).toContainText(keyed.primary);
    await expect(checkKeys).not.toContainText('hold_right');
    if (sqlite) await checkKeys.screenshot({ path: info.outputPath('按匹配键传输.png') });
    await createDraft.click();
    await expect(batchTransfer.getByText(batch.keyedTransferDraft, { exact: true })).toBeVisible();
    await batchTransfer.getByRole('button', { name: sqlite ? sqliteTransfer.preview : postgres ? postgresBatchTransfer.preview : mysqlTransfer.preview, exact: true }).click();
    await batchTransfer.getByLabel(sqlite ? sqliteTransfer.confirm : postgres ? postgresBatchTransfer.confirm : mysqlTransfer.targetHint, { exact: true }).fill(sqlite ? 'main' : targetDb);
    if (mysqlFamily) await batchTransfer.getByRole('checkbox', { name: mysqlTransfer.mergeAcknowledge, exact: true }).check();
    expect(await right.read('SELECT id,label FROM draft_target')).toEqual([{ id: 81, label: '旧值' }]);
    expect(await right.read('SELECT id FROM draft_aux_target')).toEqual([]);
    await applyDraft.click();
    await expect(batchTransfer.getByRole('button', { name: batch.openTransferScope, exact: true })).toBeEnabled();
    expect(await right.read('SELECT id,label FROM draft_target')).toEqual([{ id: 81, label: '选中' }]);
    expect(await right.read('SELECT id,note FROM draft_aux_target')).toEqual([{ id: 91, note: '第二对' }]);
    expect(await right.read('SELECT id FROM hold_right')).toEqual([]);
    await batchTransfer.getByRole('button', { name: batch.backToDataComparison, exact: true }).click();
    // 同批按表覆盖写入方式。两张表各有一个已存在键和一个缺失键，能检出任一种方式退化为合并。
    await left.exec("INSERT INTO draft_source VALUES (83,'选中','不传输')");
    await left.exec("INSERT INTO draft_aux VALUES (94,'第二对')");
    await right.exec("UPDATE draft_target SET label='待更新' WHERE id=81");
    await right.exec("UPDATE draft_aux_target SET note='目标保留' WHERE id=91");
    await draftBatch.getByRole('button', { name: keyed.open, exact: true }).click();
    await expect(checkKeys).toContainText(keyed.progress(3, 3, 3));
    await checkKeys.getByLabel(keyed.include(relation('hold_left'), relation('hold_right')), { exact: true }).uncheck();
    await checkKeys.getByLabel(keyed.override(relation('draft_source')), { exact: true }).selectOption('update-existing');
    await checkKeys.getByLabel(keyed.override(relation('draft_aux')), { exact: true }).selectOption('skip-existing');
    await expect(checkKeys).toContainText(keyed.inclusion(2, 3));
    if (sqlite) await checkKeys.screenshot({ path: info.outputPath('逐表设置按键传输.png') });
    await createDraft.click();
    await batchTransfer.getByRole('button', { name: sqlite ? sqliteTransfer.preview : postgres ? postgresBatchTransfer.preview : mysqlTransfer.preview, exact: true }).click();
    await batchTransfer.getByLabel(sqlite ? sqliteTransfer.confirm : postgres ? postgresBatchTransfer.confirm : mysqlTransfer.targetHint, { exact: true }).fill(sqlite ? 'main' : targetDb);
    if (mysqlFamily) await batchTransfer.getByRole('checkbox', { name: mysqlTransfer.mixedAcknowledge, exact: true }).check();
    expect(await right.read('SELECT id,label FROM draft_target')).toEqual([{ id: 81, label: '待更新' }]);
    expect(await right.read('SELECT id,note FROM draft_aux_target')).toEqual([{ id: 91, note: '目标保留' }]);
    await applyDraft.click();
    await expect(batchTransfer.getByRole('button', { name: batch.openTransferScope, exact: true })).toBeEnabled();
    expect(await right.read('SELECT id,label FROM draft_target')).toEqual([{ id: 81, label: '选中' }]);
    expect(await right.read('SELECT id,note FROM draft_aux_target ORDER BY id')).toEqual([{ id: 91, note: '目标保留' }, { id: 94, note: '第二对' }]);
    expect(await right.read('SELECT id FROM hold_right')).toEqual([]);
    await batchTransfer.getByRole('button', { name: batch.backToDataComparison, exact: true }).click();
    await expect(draftBatch.getByRole('row').filter({ hasText: 'hold_right' })).toContainText(batch.pending);
    await chooseSome(draftBatch);
    await selectPair('hold_left', 'hold_right').check();
    await partialButton(subset.structure).click();
    const subsetStructure = page.getByRole('dialog', {
      name: sqlite ? sqliteStructure.title : postgres ? postgresStructure.title : mysqlStructure.title, exact: true,
    });
    if (sqlite) {
      await expect(subsetStructure).toContainText(sqliteStructure.selected(1));
      await expect(subsetStructure.getByLabel(sqliteStructure.select('hold_left'), { exact: true })).toBeChecked();
    } else {
      await expect(subsetStructure.getByRole('cell', { name: relation('hold_right'), exact: true })).toBeVisible();
      await expect(subsetStructure.getByRole('cell', { name: relation('draft_target'), exact: true })).toHaveCount(0);
    }
    await subsetStructure.getByRole('button', { name: batch.backToDataComparison, exact: true }).click();
    await expect(draftBatch.getByRole('table', { name: batch.result, exact: true }).locator('tbody>tr')).toHaveCount(3);
    await draftBatch.getByRole('button', { name: batch.return, exact: true }).click();
    await single.getByLabel(text.source + text.table, { exact: true }).selectOption(relation('alpha'));
    await single.getByLabel(text.target + text.table, { exact: true }).selectOption(relation('alpha'));
    await single.getByLabel(text.filterValue, { exact: true }).fill('');
    await single.getByLabel(text.filterColumn, { exact: true }).fill('region');
    await single.getByLabel(text.filterTargetColumn, { exact: true }).fill('district');
    if (sqlite) {
      await single.getByLabel(sqliteDataCompareZh.filterType, { exact: true }).selectOption('integer');
      await single.getByLabel(text.filterValue, { exact: true }).fill('无效整数');
    }
    const openBatch = single.getByRole('button', { name: batch.open, exact: true });
    await openBatch.click();
    await expect(single.getByRole('alert')).toContainText(batch.invalidFilter);
    await single.getByLabel(text.filterValue, { exact: true }).fill('41');
    await single.getByText(mapping.title, { exact: true }).click();
    for (const [source, target] of [['id', 'id'], ['region', 'district'], ['note', 'note']]) {
      await single.getByLabel(mapping.source, { exact: true }).selectOption(source);
      await single.getByLabel(mapping.target, { exact: true }).selectOption(target);
      await single.getByRole('button', { name: mapping.add, exact: true }).click();
    }
    await single.getByRole('checkbox', { name: mapping.key + ' id', exact: true }).check();
    const singleSwap = single.getByRole('button', { name: profileText.swap, exact: true });
    await singleSwap.click();
    await expect(single.getByLabel(text.filterColumn, { exact: true })).toHaveValue('district');
    await expect(single.getByLabel(text.filterTargetColumn, { exact: true })).toHaveValue('region');
    await singleSwap.click();
    await single.getByRole('button', { name: text.run, exact: true }).click();
    await expect(single.getByText(text.matchedScope, { exact: true })).toBeVisible();
    const mappedReport = await exportReport(reportText.save, 'mapped.json', 3);
    expect(mappedReport.source).toEqual({ connection: names[0], database: sqlite ? 'main' : user, table: relation('alpha') });
    expect(mappedReport.columns[1]).toMatchObject({ source: 'region', target: 'district' });
    expect(mappedReport.comparisonFilter).toMatchObject({ column: 'region', targetColumn: 'district' });
    expect(mappedReport.filterScope).toBe('either-side');
    expect(mappedReport.differences.find(row => row.kind === 'different')?.cells).toContainEqual({ column: 2, source: '左更新', target: '右原值' });
    expect(mappedReport.differences.find(row => row.kind === 'source-only')?.cells[2]).toEqual({ column: 2, source: '左新增' });
    await chooseReportFile();
    await single.getByRole('button', { name: reportText.save, exact: true }).click();
    await expect(single.getByRole('button', { name: reportText.save, exact: true })).toBeEnabled();
    await expect(single.getByText(reportText.saved(3), { exact: true })).toHaveCount(0);
    await openBatch.click();
    const overview = page.getByRole('dialog', { name: batch.title, exact: true });
    await overview.getByRole('button', { name: batch.match, exact: true }).click();
    const rows = overview.getByRole('table', { name: batch.result, exact: true }).locator('tbody>tr');
    const pair = (name: string) => rows.filter({ has: page.getByRole('cell', { name: relation(name), exact: true }) });
    const includePair = (name: string) => pair(name).getByRole('checkbox', { name: sync.includePair(relation(name), relation(name)), exact: true });
    const pairActions = (name: string) => pair(name).getByLabel(batch.syncActionsForPair(relation(name), relation(name)), { exact: true });
    const includeAll = overview.getByRole('button', { name: sync.includeAllTables, exact: true });
    const excludeAll = overview.getByRole('button', { name: sync.excludeAllTables, exact: true });
    await expect(pair('alpha').getByRole('button', { name: batch.configuredFilter('region', 'district'), exact: true })).toBeVisible();
    {
      await pair('beta').getByRole('button', { name: batch.editFilter, exact: true }).click();
      const editor = overview.getByRole('region', { name: batch.filterEditor(relation('beta'), relation('beta')), exact: true });
      await editor.getByLabel(text.filterColumn, { exact: true }).fill('region');
      if (sqlite) await editor.getByLabel(sqliteDataCompareZh.filterType, { exact: true }).selectOption('integer');
      await editor.getByLabel(text.filterValue, { exact: true }).fill('73');
      await editor.getByRole('button', { name: batch.applyPairFilter, exact: true }).click();
    }
    await openFilters(overview);
    await filterColumn.selectOption('region');
    if (sqlite) await filterPanel.getByLabel(sqliteDataCompareZh.filterType, { exact: true }).selectOption('integer');
    await filterValue.fill('97');
    await editFilters(filters.selectNew);
    await expect(filterPanel.getByRole('status')).toHaveText(filters.summary(2, 4, 4));
    await expect(chooseFilter('gamma')).toBeChecked();
    await expect(chooseFilter('delta')).toBeChecked();
    await expect(chooseFilter('alpha')).not.toBeChecked();
    if (sqlite) await filterPanel.screenshot({ path: info.outputPath('多表筛选预览.png') });
    await editFilters(filters.apply);
    await openFilters(overview);
    await filterMode.selectOption('replace');
    await filterValue.fill('98');
    await editFilters(filters.selectAll);
    await filterValue.fill('99');
    await expect(filterPanel.getByRole('status')).toHaveText(filters.summary(0, 4, 4));
    await chooseFilter('gamma').check();
    await chooseFilter('delta').check();
    await editFilters(filters.apply);
    const run = overview.getByRole('button', { name: batch.run, exact: true });
    const prepare = overview.getByRole('button', { name: sync.preview, exact: true });
    await run.click();
    for (const table of ['alpha', 'beta']) {
      await expect(pair(table)).toContainText(text.matchedScope);
      await expect(pair(table)).toContainText('仅左侧 1 · 仅右侧 1 · 字段值不同 1');
    }
    await expect(pair('gamma')).toContainText(text.independentScope);
    await expect(pair('gamma')).toContainText('仅左侧 5000 · 仅右侧 5001 · 字段值不同 0');
    await expect(pair('beta')).toContainText('相同 130');
    await expect(pair('delta')).toContainText(text.matchedScope);
    await expect(pair('delta')).toContainText('仅左侧 0 · 仅右侧 0 · 字段值不同 0');
    // 取消不能修改旧结果，清除只撤销选中表对。随后补回原条件，沿用后续真实同步和报告校验。
    await openFilters(overview);
    await filterMode.selectOption('clear');
    await editFilters(filters.selectAll);
    await editFilters(filters.cancel);
    await expect(pair('delta')).toContainText(text.matchedScope);
    await openFilters(overview);
    await filterMode.selectOption('clear');
    await chooseFilter('delta').check();
    await editFilters(filters.remove);
    await expect(pair('delta')).toContainText(batch.pending);
    await expect(pair('delta').getByRole('button', { name: batch.editFilter, exact: true })).toBeVisible();
    await expect(pair('beta')).toContainText('相同 130');
    await expect(pair('gamma')).toContainText(text.independentScope);
    await openFilters(overview);
    await editFilters(filters.copyFrom(relation('gamma')));
    await expect(filterValue).toHaveValue('99');
    if (sqlite) await expect(filterPanel.getByLabel(sqliteDataCompareZh.filterType, { exact: true })).toHaveValue('integer');
    await editFilters(filters.selectNew);
    await expect(filterPanel.getByRole('status')).toHaveText(filters.summary(1, 3, 4));
    await editFilters(filters.apply);
    await prepare.click();
    await expect(overview.getByRole('alert')).toContainText('筛选范围无法完整核对，不能生成批量同步预览');
    expect(await data(right)).toEqual(targetSnapshot);
    await excludeAll.click();
    await expect(prepare).toBeDisabled();
    await expect(run).toBeEnabled();
    await includeAll.click();
    await chooseSome(overview);
    await partialView.selectOption('incomplete');
    await expect(selectPair('gamma')).toBeVisible();
    await partialView.selectOption('changed');
    await partialButton(subset.select).click();
    await expect(partial.getByRole('status')).toHaveText(subset.summary(2, 4));
    await partialView.selectOption('all');
    await expect(selectPair('gamma')).not.toBeChecked();
    await expect(selectPair('delta')).not.toBeChecked();
    if (sqlite) await partial.screenshot({ path: info.outputPath('选择部分表对.png') });
    await selectPair('delta').check();
    await partialButton(subset.sync).click();
    await expect(includePair('gamma')).not.toBeChecked();
    await expect(includePair('delta')).toBeChecked();
    await expect(overview.getByText(sync.tableSelectionCount(3, 4), { exact: true })).toBeVisible();
    await expect(pair('gamma')).toContainText(text.independentScope);

    // 批次报告包含未勾选同步的表对和独立筛选原值。失败的表对仍保留在原位置。
    const batchPath = info.outputPath('all-table-pairs.json');
    await right.exec('ALTER TABLE delta RENAME COLUMN region TO removed_filter');
    try {
      await chooseReportFile(batchPath, reportText.batchName);
      await overview.getByRole('button', { name: batch.runAndExport, exact: true }).click();
      await expect(overview.getByText(reportText.batchSaved(4, 1), { exact: true })).toBeVisible();
      const exported = dataCompareBatchReportSchema.parse(JSON.parse(await readFile(batchPath, 'utf8')));
      const tableNames = await rows.locator('td:nth-child(2)').allTextContents();
      expect(exported.comparisons.map(entry => entry.status === 'compared' ? entry.report.source.table : entry.source.table)).toEqual(tableNames);
      const compared = exported.comparisons.flatMap(entry => entry.status === 'compared' ? [entry.report] : []);
      const alpha = compared.find(report => report.source.table === relation('alpha'));
      expect(alpha?.differences).toEqual(mappedReport.differences);
      expect(compared.find(report => report.source.table === relation('beta'))?.differences).toHaveLength(3);
      const gamma = compared.find(report => report.source.table === relation('gamma'));
      expect(gamma?.filterScope).toBe('independent');
      expect(gamma?.differences).toHaveLength(10_001);
      expect(exported.comparisons.find(entry => entry.status === 'failed')).toMatchObject({ source: { table: relation('delta') }, comparisonFilter: { column: 'region' } });
      await expect(pair('delta')).toContainText(batch.failed);
    } finally {
      await right.exec('ALTER TABLE delta RENAME COLUMN removed_filter TO region');
    }
    // 比较报告保留失败项。修复列后只重试这一对，再逆序勾选两张表生成原清单顺序的新报告。
    await chooseSome(overview);
    await partialView.selectOption('failed');
    await partialButton(subset.select).click();
    await expect(selectPair('delta')).toBeChecked();
    await partialButton(subset.compare).click();
    await expect(overview.getByText(subset.refreshed(1, 3), { exact: true })).toBeVisible();
    await expect(pair('delta')).toContainText(text.matchedScope);
    await expect(pair('gamma')).toContainText(text.independentScope);
    await expect(pair('beta')).toContainText('相同 130');
    const partialPath = info.outputPath('selected-pairs.json');
    await chooseSome(overview);
    await selectPair('beta').check();
    await selectPair('alpha').check();
    await chooseReportFile(partialPath, reportText.batchName);
    await partialButton(subset.export).click();
    await expect(overview.getByText(reportText.batchSaved(2, 0), { exact: true })).toBeVisible();
    const partialReport = dataCompareBatchReportSchema.parse(JSON.parse(await readFile(partialPath, 'utf8')));
    expect(partialReport.comparisons.map(entry => entry.status === 'compared' && entry.report.source.table))
      .toEqual([relation('alpha'), relation('beta')]);
    await expect(includePair('gamma')).not.toBeChecked();
    await expect(pair('gamma')).toContainText(text.independentScope);
    await expect(pair('delta')).toContainText(text.matchedScope);
    expect(await data(right)).toEqual(targetSnapshot);
    expect(await data(left)).toEqual(sourceSnapshot);

    const detailed = await page.evaluate(async ({ names, databases, sqlite, postgres, table }) => {
      const profiles = await window.dbark.invoke('connections.list', {});
      const [source, target] = names.map((name, index) => ({ connectionId: profiles.find(profile => profile.name === name)!.id,
        database: databases[index], table }));
      const input = { source, target, taskId: crypto.randomUUID(), readOnly: true as const };
      return sqlite ? window.dbark.invoke('sqlite.compareData', {
        ...input, source: { ...source, database: 'main' }, target: { ...target, database: 'main' }, mode: 'and', filters: [],
      }) :
        window.dbark.invoke(postgres ? 'postgres.compareData' : 'mysql.compareData', input);
    }, { names, databases, sqlite, postgres, table: relation('beta') });
    expect(detailed.differences.length).toBeGreaterThan(0);
    expect(detailed.syncSnapshotId).toBeUndefined();

    if (postgres) {
      const stoppedPath = info.outputPath('stopped-batch.json');
      await left.exec('BEGIN; LOCK TABLE alpha IN ACCESS EXCLUSIVE MODE');
      try {
        await chooseReportFile(stoppedPath, reportText.batchName);
        await overview.getByRole('button', { name: batch.runAndExport, exact: true }).click();
        await expect(overview.getByText(batch.progress(0, 4), { exact: true })).toBeVisible();
        const waiters = async () => {
          await left.exec('SELECT pg_stat_clear_snapshot()');
          return (await left.read(`SELECT count(*)::integer AS total FROM pg_stat_activity
            WHERE datname = current_database() AND pid <> pg_backend_pid() AND wait_event_type = 'Lock'`) as { total: number }[])[0].total;
        };
        await expect.poll(waiters).toBe(1);
        await overview.getByRole('button', { name: batch.cancel, exact: true }).click();
        await expect(overview.getByText(batch.cancelled, { exact: true })).toBeVisible();
        await expect.poll(waiters).toBe(0);
        await expect(readFile(stoppedPath)).rejects.toMatchObject({ code: 'ENOENT' });
      } finally {
        await left.exec('ROLLBACK');
      }
    }

    const profiles = overview.locator('details').filter({ has: page.getByText(profileText.title, { exact: true }) });
    await pairActions('alpha').selectOption('update,delete');
    await pairActions('beta').selectOption('insert');
    await pairActions('gamma').selectOption('delete');
    await profiles.locator('summary').click();
    await profiles.getByLabel(profileText.name, { exact: true }).fill('按表核对范围');
    await profiles.getByRole('button', { name: profileText.add, exact: true }).click();
    await expect(profiles.getByText(profileText.saved, { exact: true })).toBeVisible();
    const [sourceId, targetId] = await page.evaluate(async names => {
      const connections = await window.dbark.invoke('connections.list', {});
      return names.map(name => connections.find(connection => connection.name === name)!.id);
    }, names);
    const imported = '导入的逐表范围';
    const archive = await roundTripCompareProfile(profiles, application, info, { filename: 'data-compare-profile.json',
      savedName: '按表核对范围', importedName: imported, sourceId, targetId });
    expect(archive.scope).toEqual({ family: sqlite ? 'sqlite' : postgres ? 'postgresql' : 'mysql', area: 'batch' });
    expect(archive.profile.configuration).toMatchObject({ pairs: expect.arrayContaining([
      expect.objectContaining({ source: relation('alpha'), syncActions: ['update', 'delete'] }),
      expect.objectContaining({ source: relation('beta'), syncActions: ['insert'] }),
    ]), excludedSyncSources: [relation('gamma')] });
    await overview.getByRole('button', { name: profileText.swap, exact: true }).click();
    await expect(includePair('gamma')).not.toBeChecked();
    await expect(pairActions('alpha')).toHaveValue('update,delete');
    await includePair('beta').uncheck();
    await expect(pair('alpha').getByRole('button', { name: batch.configuredFilter('district', 'region'), exact: true })).toBeVisible();
    await expect(pair('beta').getByRole('button', { name: batch.configuredFilter('region'), exact: true })).toBeVisible();
    await profiles.getByLabel(profileText.select, { exact: true }).selectOption(imported);
    const applyProfile = profiles.getByRole('button', { name: profileText.apply, exact: true });
    if (sqlite) {
      await right.exec('ALTER TABLE delta RENAME COLUMN region TO removed_filter');
      await applyProfile.click();
      await expect(profiles.getByRole('alert')).toHaveText(batch.filterColumnMissing('右侧', 'region'));
      await expect(pair('alpha').getByRole('button', { name: batch.configuredFilter('district', 'region'), exact: true })).toBeVisible();
      await expect(includePair('beta')).not.toBeChecked();
      await right.exec('ALTER TABLE delta RENAME COLUMN removed_filter TO region');
    }
    await applyProfile.click();
    await expect(profiles.getByText(profileText.applied, { exact: true })).toBeVisible();
    await expect(includePair('gamma')).not.toBeChecked();
    await expect(includePair('beta')).toBeChecked();
    await expect(pairActions('alpha')).toHaveValue('update,delete');
    await expect(pairActions('beta')).toHaveValue('insert');
    await expect(overview.getByRole('checkbox', { name: sqliteDataSyncZh.delete, exact: true })).not.toBeChecked();
    await expect(overview.getByText(sync.tableSelectionCount(3, 4), { exact: true })).toBeVisible();
    await pair('alpha').getByRole('button', { name: batch.review, exact: true }).click();
    await expect(single.getByLabel(text.filterColumn, { exact: true })).toHaveValue('region');
    await expect(single.getByLabel(text.filterTargetColumn, { exact: true })).toHaveValue('district');
    await expect(single.getByLabel(text.filterValue, { exact: true })).toHaveValue('41');
    if (sqlite) await expect(single.getByLabel(sqliteDataCompareZh.filterType, { exact: true })).toHaveValue('integer');
    await single.getByRole('button', { name: text.close, exact: true }).click();

    const preview = overview.getByRole('group', { name: sync.previewTitle, exact: true });
    const first = sqlite ? 'main.alpha' : postgres ? targetDb + '."public"."alpha"' : '`' + targetDb + '`.`alpha`';
    const apply = async () => {
      await overview.getByLabel(sqliteDataSyncZh.confirm, { exact: true }).fill(first + ' 等 2 张表');
      await overview.getByRole('button', { name: sync.apply, exact: true }).click();
    };
    await includePair('gamma').check();
    await expect(overview.getByText(batch.eligibleSyncPairs(3), { exact: true })).toBeVisible();
    await prepare.click();
    // gamma 的筛选不支持写入。其删除动作未在批次启用，因此本次不读取该表的写入证据。
    await expect(preview).toContainText('插入 1 · 更新 1 · 删除 0');
    const reviewTable = preview.getByLabel(sync.filterTable, { exact: true });
    await reviewTable.selectOption({ label: sqlite ? first : postgres ? relation('alpha') : first });
    await preview.getByRole('listitem').getByRole('checkbox').uncheck();
    await expect(overview.getByRole('button', { name: sync.apply, exact: true })).toBeDisabled();
    const subsetScript = await exportSqlReview(overview, 'selected-data-sync.sql', true);
    expect(subsetScript.match(/^-- INSERT (?:OR ABORT )?INTO /gm)).toHaveLength(1);
    expect(subsetScript).toContain('左新增二');
    expect(subsetScript).not.toContain('左更新');
    expect(subsetScript).not.toMatch(/^-- (UPDATE|DELETE) /m);
    expect(await data(right)).toEqual(targetSnapshot);
    await preview.getByRole('listitem').getByRole('checkbox').check();
    await reviewTable.selectOption('');
    await apply();
    await expect(overview.getByRole('status')).toContainText(sync.confirmed);
    expect(await data(right)).toEqual([
      [{ id: 1, region: 41, note: '左更新' }, { id: 2, region: 0, note: '范围外右' },
        { id: 4, region: 41, note: '右删除' }, { id: 6, region: 0, note: '外侧右独有' }],
      [{ id: 11, region: 73, note: '右原值二' }, { id: 12, region: 73, note: '左新增二' },
        { id: 13, region: 73, note: '右删除二' }, { id: 16, region: 41, note: '另一范围保留' }],
    ]);
    await right.exec("UPDATE alpha SET district=0,note='右原值' WHERE id=1");
    await right.exec('DELETE FROM beta WHERE id=12');
    expect(await data(right)).toEqual(targetSnapshot);
    await includePair('gamma').uncheck();
    await pairActions('alpha').selectOption('');
    await pairActions('beta').selectOption('');
    await overview.getByRole('checkbox', { name: sqliteDataSyncZh.delete, exact: true }).check();
    await prepare.click();
    await expect(preview).toContainText('插入 2 · 更新 2 · 删除 2');
    const fullScript = await exportSqlReview(overview, 'all-selected-data-sync.sql');
    for (const action of ['INSERT', 'UPDATE', 'DELETE']) expect(fullScript.match(new RegExp('^-- ' + action + ' ', 'gm'))).toHaveLength(2);
    if (postgres) expect(fullScript).toMatch(/ctid = \$\d+::tid AND xmin = \$\d+::xid/);
    expect(await data(right)).toEqual(targetSnapshot);
    if (mysqlFamily) {
      await right.exec("INSERT INTO alpha(id,district,note) VALUES(1,0,'新增重复键')");
      const withDuplicate = await data(right);
      await apply();
      await expect(overview.getByRole('alert')).toContainText('右侧映射键重复或原值已变化');
      expect(await data(right)).toEqual(withDuplicate);
      await right.exec("DELETE FROM alpha WHERE id=1 AND note='新增重复键'");
      await prepare.click();
      await expect(preview).toContainText('插入 2 · 更新 2 · 删除 2');
      await right.exec("UPDATE alpha SET local_only='并发原值' WHERE id=1");
      await apply();
      await expect(overview.getByRole('alert')).toContainText('右侧映射键重复或原值已变化');
      expect(await data(right)).toEqual(targetSnapshot);
      await prepare.click();
      await expect(preview).toContainText('插入 2 · 更新 2 · 删除 2');
    }
    await apply();
    await expect(overview.getByRole('status')).toContainText(sync.confirmed);
    const submitted = (await page.evaluate(() => window.dbark.invoke('tasks.list', {}))).find(task =>
      task.dataSyncReceipt?.mode === 'batch' && task.dataSyncReceipt.outcome === 'committed' && task.dataSyncReceipt.tables.length === 2 &&
      task.dataSyncReceipt.tables.every(table => table.counts.delete === 1));
    expect(submitted?.dataSyncReceipt?.target).toEqual({ connection: names[1], database: sqlite ? 'main' : targetDb });
    expect(submitted?.dataSyncReceipt?.tables.map(item => item.counts)).toEqual(Array.from({ length: 2 }, () => ({ insert: 1, update: 1, delete: 1 })));
    await overview.getByText(receiptText.detail, { exact: true }).click();
    await expect(overview.getByRole('table', { name: receiptText.committedScope })).toContainText('alpha');
    expect(await data(right)).toEqual([
      [{ id: 1, region: 41, note: '左更新' }, { id: 2, region: 0, note: '范围外右' }, { id: 3, region: 41, note: '左新增' }, { id: 6, region: 0, note: '外侧右独有' }],
      [{ id: 11, region: 0, note: '左更新二' }, { id: 12, region: 73, note: '左新增二' }, { id: 16, region: 41, note: '另一范围保留' }],
    ]);
    expect(await data(left)).toEqual(sourceSnapshot);
    const integer = mysqlFamily ? 'SIGNED' : 'INTEGER';
    expect(await right.read(`SELECT CAST(count(*) AS ${integer}) AS total FROM alpha WHERE id>=1000 AND district=0 AND note='批次外'`)).toEqual([{ total: 10001 }]);
    expect(await right.read(`SELECT CAST(count(*) AS ${integer}) AS total FROM beta WHERE id>=1000 AND region=73 AND note='相同'`)).toEqual([{ total: 130 }]);
    if (mysqlFamily) expect(await right.read('SELECT local_only FROM alpha WHERE id=1')).toEqual([{ local_only: '并发原值' }]);

    await left.exec("UPDATE alpha SET note='只同步此表' WHERE id=1");
    await left.exec("UPDATE beta SET note='留给下一批' WHERE id=12");
    await excludeAll.click();
    await includePair('alpha').check();
    await expect(overview.getByText(sync.tableSelectionCount(1, 4), { exact: true })).toBeVisible();
    await prepare.click();
    await expect(preview).toContainText('插入 0 · 更新 1 · 删除 0');
    const confirmation = overview.getByLabel(sqliteDataSyncZh.confirm, { exact: true });
    await confirmation.fill(first + ' 等 2 张表');
    await expect(overview.getByRole('button', { name: sync.apply, exact: true })).toBeDisabled();
    await confirmation.fill(first);
    await overview.getByRole('button', { name: sync.apply, exact: true }).click();
    await expect(overview.getByRole('status')).toContainText(sync.confirmed);
    expect(await right.read('SELECT note FROM alpha WHERE id=1')).toEqual([{ note: '只同步此表' }]);
    expect(await right.read('SELECT note FROM beta WHERE id=12')).toEqual([{ note: '左新增二' }]);

    await left.exec("UPDATE beta SET note='本轮批选' WHERE id>=1000");
    await excludeAll.click();
    await includePair('beta').check();
    await prepare.click();
    await expect(preview).toContainText(sync.selectionCount(0, 131));
    const betaTarget = sqlite ? 'main.beta' : postgres ? targetDb + '."public"."beta"' : '`' + targetDb + '`.`beta`';
    const targetFilter = preview.getByLabel(sync.filterTable, { exact: true });
    await targetFilter.selectOption({ label: sqlite ? betaTarget : postgres ? relation('beta') : betaTarget });
    await preview.getByLabel(sync.filterAction, { exact: true }).selectOption('update');
    await preview.getByRole('button', { name: sync.fillBudget, exact: true }).click();
    await expect(preview).toContainText(sync.selectionCount(100, 131));
    await confirmation.fill(betaTarget);
    await overview.getByRole('button', { name: sync.apply, exact: true }).click();
    await expect(overview.getByRole('status')).toContainText(sync.confirmed);

    await overview.getByRole('button', { name: sync.previewRemaining, exact: true }).click();
    await expect(preview).toContainText(sync.selectionCount(0, 31));
    await expect(preview.getByLabel(sync.filterAction, { exact: true })).toHaveValue('update');
    await expect(confirmation).toHaveValue('');
    await preview.getByRole('button', { name: sync.selectMatches, exact: true }).click();
    await confirmation.fill(betaTarget);
    await overview.getByRole('button', { name: sync.apply, exact: true }).click();
    await expect(overview.getByRole('status')).toContainText(sync.confirmed);
    expect(await right.read(`SELECT CAST(count(*) AS ${integer}) AS total FROM beta WHERE id>=1000 AND note='本轮批选'`)).toEqual([{ total: 130 }]);
    expect(await right.read('SELECT note FROM beta WHERE id=12')).toEqual([{ note: '留给下一批' }]);

    // 跨段重新读取，旧序号及确认文字失效。可直接处理后段记录，并在提交后回到第一段。
    await fill(left, 'beta', 20000, 22000, () => 73, '分段读取');
    await prepare.click();
    await expect(preview).toContainText(sync.candidateRange(1, 2000, 2001));
    await preview.getByRole('listitem').getByRole('checkbox').first().check();
    await confirmation.fill(betaTarget);
    await preview.getByLabel(sync.filterKey, { exact: true }).fill('22000');
    await expect(preview).toContainText(sync.hiddenSelected(1));
    await left.exec("UPDATE beta SET note='换段前新值' WHERE id=22000");
    await preview.getByRole('button', { name: sync.nextCandidates, exact: true }).click();
    await expect(preview).toContainText(sync.candidateRange(2001, 2001, 2001));
    await expect(preview).toContainText(sync.selectionCount(0, 1));
    await expect(confirmation).toHaveValue('');
    await expect(preview.getByLabel(sync.filterKey, { exact: true })).toHaveValue('22000');
    await preview.getByRole('listitem').getByRole('button').click();
    await expect(preview.getByRole('group', { name: sync.detailHeading, exact: true })).toContainText('换段前新值');
    await preview.getByRole('button', { name: sync.previousCandidates, exact: true }).click();
    await expect(preview).toContainText(sync.candidateRange(1, 2000, 2001));
    await preview.getByRole('button', { name: sync.nextCandidates, exact: true }).click();
    await expect(preview).toContainText(sync.candidateRange(2001, 2001, 2001));
    await preview.getByRole('listitem').getByRole('checkbox').check();
    await confirmation.fill(betaTarget);
    await overview.getByRole('button', { name: sync.apply, exact: true }).click();
    await expect(overview.getByRole('status').filter({ hasText: sync.confirmed })).toBeVisible();
    expect(await right.read('SELECT id,note FROM beta WHERE id>=20000')).toEqual([{ id: 22000, note: '换段前新值' }]);
    await overview.getByRole('button', { name: sync.previewRemaining, exact: true }).click();
    await expect(preview).toContainText(sync.selectionCount(0, 2000));
    await expect(preview.getByLabel(sync.filterKey, { exact: true })).toHaveValue('22000');
    await expect(preview).toContainText(sync.noMatches);
    await overview.getByRole('button', { name: sync.back, exact: true }).click();

    // 已载入的第一段里没有这两个键。全范围查找仍须按表和操作收窄并签发新的选择。
    await left.exec("UPDATE beta SET note='跨段更新原值' WHERE id=22000");
    await left.exec("INSERT INTO beta VALUES(23000,73,'全批查找零'),(23001,73,'全批查找一')");
    await prepare.click();
    await expect(preview).toContainText(sync.candidateRange(1, 2000, 2003));
    await preview.getByRole('listitem').getByRole('checkbox').first().check();
    await confirmation.fill(betaTarget);
    await preview.getByLabel(sync.filterTable, { exact: true }).selectOption({ label: sqlite ? betaTarget : postgres ? relation('beta') : betaTarget });
    await preview.getByLabel(sync.filterAction, { exact: true }).selectOption('update');
    await preview.getByLabel(batch.changedTargetField, { exact: true }).fill('note');
    await preview.getByText(resultText.valueFilter, { exact: true }).click();
    await preview.getByLabel(batch.valueTargetField, { exact: true }).fill('note');
    await preview.getByLabel(resultText.valueSide, { exact: true }).selectOption('source');
    await preview.getByLabel(resultText.valueQuery, { exact: true }).fill('换段前新值');
    await expect(preview).toContainText(sync.noMatches);
    await preview.getByRole('button', { name: sync.searchAllCandidates, exact: true }).click();
    await expect(preview).toContainText('全部候选匹配 0 条');
    await expect(confirmation).toHaveValue('');
    await expect(overview.getByRole('button', { name: sync.apply, exact: true })).toBeDisabled();
    await expect(preview.getByLabel(batch.changedTargetField, { exact: true })).toHaveValue('note');
    await preview.getByText(resultText.valueFilter, { exact: true }).click();
    await expect(preview.getByLabel(batch.valueTargetField, { exact: true })).toHaveValue('note');
    await preview.getByLabel(resultText.valueSide, { exact: true }).selectOption('target');
    await preview.getByRole('button', { name: sync.searchAllCandidates, exact: true }).click();
    await expect(preview).toContainText('全部候选匹配 1 条');
    await expect(preview.getByRole('listitem')).toContainText('22000');
    await expect(preview).toContainText(sync.selectionCount(0, 1));

    await preview.getByRole('button', { name: sync.clearFilter, exact: true }).click();
    await preview.getByLabel(sync.filterTable, { exact: true }).selectOption({ label: sqlite ? betaTarget : postgres ? relation('beta') : betaTarget });
    await preview.getByLabel(sync.filterKey, { exact: true }).fill('2300');
    await preview.getByLabel(sync.filterAction, { exact: true }).selectOption('insert');
    await preview.getByRole('button', { name: sync.searchAllCandidates, exact: true }).click();
    await expect(preview).toContainText('全部候选匹配 2 条');
    await expect(preview).toContainText(sync.selectionCount(0, 2));

    await preview.getByRole('listitem').filter({ hasText: '23001' }).getByRole('checkbox').check();
    await confirmation.fill(betaTarget);
    await overview.getByRole('button', { name: sync.apply, exact: true }).click();
    await expect(overview.getByRole('status').filter({ hasText: sync.confirmed })).toBeVisible();
    expect(await right.read('SELECT id,note FROM beta WHERE id>=23000')).toEqual([{ id: 23001, note: '全批查找一' }]);
    await overview.getByRole('button', { name: sync.previewRemaining, exact: true }).click();
    await expect(preview).toContainText('全部候选匹配 1 条');
    await expect(preview).toContainText(sync.selectionCount(0, 1));
    await expect(preview.getByRole('listitem')).toContainText('23000');
    await left.exec("UPDATE beta SET note='换段前新值' WHERE id=22000");
    await preview.getByRole('button', { name: sync.resetCandidateSearch, exact: true }).click();
    await expect(preview).toContainText(sync.candidateRange(1, 2000, 2001));
    await expect(preview.getByLabel(sync.filterKey, { exact: true })).toHaveValue('');
    await overview.getByRole('button', { name: sync.back, exact: true }).click();

    // 单表中先试超额与本页勾选，再直接定位末页。返回筛选后同步预览仍须使用原结果序号。
    await pair('beta').getByRole('button', { name: batch.review, exact: true }).click();
    const singleSync = sqlite ? sqliteDataSyncZh : postgresDataSyncZh;
    await single.getByRole('button', { name: text.run, exact: true }).click();
    const keySearch = single.getByRole('searchbox', { name: resultText.key, exact: true });
    await expect(keySearch).toBeVisible();
    const reportedIds = (report: NonNullable<Awaited<ReturnType<typeof exportReport>>>) => report.differences.map(row => {
      const key = row.key[0];
      return Number(key && typeof key === 'object' && 'value' in key ? key.value : key);
    }).sort((a, b) => a - b);
    await keySearch.fill('200');
    const matches = Array.from({ length: 2000 }, (_, index) => 20000 + index).filter(id => String(id).includes('200'));
    await expect(single.getByText(resultText.matches(matches.length), { exact: true })).toBeVisible();
    const filteredReport = await exportReport(reportText.save, 'filtered.json', matches.length);
    expect(filteredReport.scope).toEqual({ mode: 'filtered', kind: 'all', key: '200' });
    expect(reportedIds(filteredReport)).toEqual(matches);
    await keySearch.fill('');
    const selectMatches = single.getByRole('button', { name: resultText.selectMatches, exact: true });
    const checked = single.getByRole('checkbox', { name: new RegExp('^' + singleSync.select), checked: true });
    await expect(selectMatches).toBeDisabled();
    await single.getByRole('button', { name: resultText.selectPage, exact: true }).click();
    await expect(checked).toHaveCount(25);
    await single.getByRole('button', { name: resultText.clearSelection, exact: true }).click();
    await expect(checked).toHaveCount(0);

    await keySearch.fill('23000');
    await single.getByLabel(text.kind, { exact: true }).selectOption('different');
    await expect(single.getByText(resultText.matches(0), { exact: true })).toBeVisible();
    await single.getByLabel(text.kind, { exact: true }).selectOption('source-only');
    await selectMatches.click();
    const review = single.getByRole('button', { name: resultText.review, exact: true });
    const backToMatches = single.getByRole('button', { name: resultText.returnToMatches, exact: true });
    await review.click();
    await expect(checked).toHaveCount(1);
    // 取消后这行立即从核对列表移除，用列表状态验证点击结果。
    await checked.click();
    await expect(checked).toHaveCount(0);
    await backToMatches.click();
    await expect(keySearch).toHaveValue('23000');
    await selectMatches.click();
    await keySearch.fill('2199');
    await expect(single.getByText(resultText.matches(10) + ' · ' + resultText.hidden(1), { exact: true })).toBeVisible();
    await selectMatches.click();
    await review.click();
    await expect(checked).toHaveCount(11);
    const selectedReport = await exportReport(reportText.saveSelected, 'selected.json', 11);
    expect(selectedReport.scope).toEqual({ mode: 'selected' });
    expect(reportedIds(selectedReport)).toEqual([...Array.from({ length: 10 }, (_, index) => 21990 + index), 23000]);
    await single.getByRole('row').filter({ hasText: '23000' }).getByRole('checkbox').click();
    await expect(checked).toHaveCount(10);
    await backToMatches.click();
    await expect(keySearch).toHaveValue('2199');
    await keySearch.fill('23000');
    await expect(single.getByText(resultText.matches(1) + ' · ' + resultText.hidden(10), { exact: true })).toBeVisible();
    await expect(checked).toHaveCount(0);
    // 添加更靠前的差异会改变预览行号，改动一条原选记录只应解除该条勾选。
    await left.exec("INSERT INTO beta VALUES(19999,73,'刷新后新增候选')");
    await left.exec("UPDATE beta SET note='刷新后变化' WHERE id=21999");
    await single.getByRole('button', { name: text.run, exact: true }).click();
    await expect(single.getByRole('status').filter({ hasText: resultText.refreshedSelection(9, 1) })).toBeVisible();
    await expect(keySearch).toHaveValue('23000');
    await keySearch.fill('21999');
    await expect(checked).toHaveCount(0);
    await selectMatches.click();
    await keySearch.fill('23000');
    await single.getByRole('button', { name: singleSync.preview, exact: true }).click();
    const singlePreview = single.getByRole('group', { name: singleSync.preview, exact: true });
    await expect(singlePreview.getByRole('listitem')).toHaveCount(10);
    await expect(singlePreview.getByRole('listitem').filter({ hasText: '23000' })).toHaveCount(0);
    const singleScript = await exportSqlReview(single, 'single-data-sync.sql');
    expect(singleScript.match(/^-- INSERT (?:OR ABORT )?INTO /gm)).toHaveLength(10);
    const insertKeys = [...singleScript.matchAll(/^-- 绑定参数 (.+)$/gm)].map(([, json]) => {
      const [key] = JSON.parse(json);
      return Number(sqlite ? key.value : key);
    });
    expect(insertKeys.sort((left, right) => left - right)).toEqual(Array.from({ length: 10 }, (_, index) => 21990 + index));
    expect(await right.read('SELECT id FROM beta WHERE id BETWEEN 21990 AND 21999')).toEqual([]);
    await singlePreview.getByLabel(singleSync.confirm, { exact: true }).fill(betaTarget);
    await single.getByRole('button', { name: singleSync.apply, exact: true }).click();
    await expect(singlePreview).toBeHidden();
    await expect(single.getByRole('alert')).toHaveCount(0);
    expect(await right.read('SELECT id FROM beta WHERE id>=21990 ORDER BY id')).toEqual([
      ...Array.from({ length: 10 }, (_, index) => ({ id: 21990 + index })), { id: 22000 }, { id: 23001 },
    ]);
    const singleCommitted = (await page.evaluate(() => window.dbark.invoke('tasks.list', {}))).find(task =>
      task.dataSyncReceipt?.mode === 'single' && task.dataSyncReceipt.outcome === 'committed');
    expect(singleCommitted?.dataSyncReceipt).toMatchObject({ target: { connection: names[1], database: sqlite ? 'main' : targetDb },
      tables: [{ table: relation('beta'), counts: { insert: 10, update: 0, delete: 0 } }] });
    await single.getByText(receiptText.singleDetail, { exact: true }).click();
    await expect(single.getByRole('table', { name: receiptText.committedScope })).toContainText('beta');

    await left.exec("UPDATE beta SET region=74,note='刷新后只更新备注' WHERE id=22000");
    await single.getByRole('button', { name: text.run, exact: true }).click();
    await expect(keySearch).toBeVisible();
    await keySearch.fill('22000');
    await single.getByLabel(resultText.changedField, { exact: true }).selectOption({ label: 'note' });
    await single.getByRole('button', { name: resultText.selectOnlyChangedField('note'), exact: true }).click();
    await single.getByRole('button', { name: text.run, exact: true }).click();
    await expect(single.getByRole('status').filter({ hasText: resultText.refreshedSelection(1, 0) })).toBeVisible();
    await expect(keySearch).toHaveValue('22000');
    await single.getByRole('button', { name: singleSync.preview, exact: true }).click();
    await expect(singlePreview.getByRole('listitem')).toContainText(resultText.updateFieldSummary(['note']));
    await singlePreview.getByLabel(singleSync.confirm, { exact: true }).fill(betaTarget);
    await single.getByRole('button', { name: singleSync.apply, exact: true }).click();
    await expect(singlePreview).toBeHidden();
    expect(await right.read('SELECT region,note FROM beta WHERE id=22000')).toEqual([{ region: 73, note: '刷新后只更新备注' }]);
    await left.exec('UPDATE beta SET region=73 WHERE id=22000');
    await left.exec('DELETE FROM beta WHERE id=19999');
    await single.getByRole('button', { name: text.close, exact: true }).click();

    // 前段和全量查找的记录进入同一份新预览，前段已变原值不能混入。
    await fill(left, 'beta', 19000, 19025, () => 73, '新段候选');
    await left.exec("UPDATE beta SET region=74,note='跨段只更新备注' WHERE id=22000");
    await prepare.click();
    await preview.getByRole('checkbox', { name: sync.keepCandidateSelection, exact: true }).check();
    const candidateKey = preview.getByLabel(sync.filterKey, { exact: true });
    for (const id of ['20000', '20001']) {
      await candidateKey.fill(id);
      await preview.getByRole('listitem').getByRole('checkbox').check();
    }
    await confirmation.fill(betaTarget);
    await left.exec("UPDATE beta SET note='跨段前已变化' WHERE id=20001");
    await candidateKey.fill('22000');
    await preview.getByRole('button', { name: sync.searchAllCandidates, exact: true }).click();
    await expect(preview.getByRole('status').filter({ hasText: sync.restoredCandidateSelection(1, 1) })).toBeVisible();
    await expect(preview).toContainText('全部候选匹配 1 条');
    await expect(confirmation).toHaveValue('');
    await preview.getByText(batchUpdateFieldsZh.batchCompareChooseUpdateFields, { exact: true }).click();
    await preview.getByLabel(batchUpdateFieldsZh.batchCompareAddUpdateField, { exact: true }).selectOption('note');
    await preview.getByRole('button', { name: batchUpdateFieldsZh.batchCompareApplyUpdateFields(1), exact: true }).click();
    await preview.getByRole('button', { name: sync.resetCandidateSearch, exact: true }).click();
    await expect(preview.getByRole('status').filter({ hasText: sync.restoredCandidateSelection(2, 0) })).toBeVisible();
    await expect(preview).toContainText(sync.selectedOutsideCandidates(1));
    await preview.getByRole('button', { name: sync.reviewSelection, exact: true }).click();
    await expect(preview.getByRole('listitem')).toHaveCount(2);
    await expect(preview.getByRole('listitem').filter({ hasText: '22000' })).toContainText(resultText.updateFieldSummary(['note']));
    await expect(preview.getByRole('listitem').filter({ hasText: '20001' })).toHaveCount(0);
    await confirmation.fill(betaTarget);
    await overview.getByRole('button', { name: sync.apply, exact: true }).click();
    await expect(preview).toBeHidden();
    expect(await right.read('SELECT id,region,note FROM beta WHERE id IN (20000,20001,22000) ORDER BY id')).toEqual([
      { id: 20000, region: 73, note: '分段读取' }, { id: 22000, region: 73, note: '跨段只更新备注' },
    ]);
    await left.exec('UPDATE beta SET region=73 WHERE id=22000');
    await left.exec('DELETE FROM beta WHERE id BETWEEN 19000 AND 19025');

    if (mysqlFamily) {
      // 网络同步已支持对外键表写入，使用缺失父键触发第二条写入失败。
      await right.exec('CREATE TABLE receipt_parent (region INTEGER PRIMARY KEY) ENGINE=InnoDB');
      await right.exec('INSERT INTO receipt_parent VALUES (0),(41),(73)');
      await right.exec('ALTER TABLE beta ADD CONSTRAINT receipt_parent_fk FOREIGN KEY (region) REFERENCES receipt_parent (region)');
      await pair('beta').getByRole('button', { name: batch.configuredFilter('region'), exact: true }).click();
      await overview.getByRole('region', { name: batch.filterEditor(relation('beta'), relation('beta')), exact: true })
        .getByRole('button', { name: batch.clearPairFilter, exact: true }).click();
    }
    await left.exec(`INSERT INTO beta VALUES(24000,73,'同批应回滚'),(24001,${mysqlFamily ? 777 : 73},'回滚验证值')`);
    await prepare.click();
    await expect(preview).toBeVisible();
    await preview.getByLabel(sync.filterKey, { exact: true }).fill('2400');
    await expect(preview.getByText(sync.matches(2), { exact: true })).toBeVisible();
    await preview.getByRole('button', { name: sync.selectMatches, exact: true }).click();
    await confirmation.fill(betaTarget);
    await overview.getByRole('button', { name: sync.apply, exact: true }).click();
    await expect(preview).toBeHidden();
    expect(await right.read('SELECT id FROM beta WHERE id>=24000')).toEqual([]);
    const rolledBack = (await page.evaluate(() => window.dbark.invoke('tasks.list', {}))).find(task =>
      task.dataSyncReceipt?.mode === 'batch' && task.dataSyncReceipt.outcome === 'rolled-back' && task.dataSyncReceipt.tables[0].counts.insert === 2);
    expect(rolledBack?.dataSyncReceipt?.tables).toHaveLength(1);
    expect(rolledBack?.dataSyncReceipt?.tables[0].counts).toEqual({ insert: 2, update: 0, delete: 0 });
    expect(JSON.stringify(rolledBack)).not.toContain('回滚验证值');

    await pair('beta').getByRole('button', { name: batch.review, exact: true }).click();
    await single.getByRole('button', { name: text.run, exact: true }).click();
    await keySearch.fill('2400');
    await expect(single.getByText(resultText.matches(2), { exact: true })).toBeVisible();
    await selectMatches.click();
    await single.getByRole('button', { name: singleSync.preview, exact: true }).click();
    await expect(singlePreview.getByRole('listitem')).toHaveCount(2);
    await singlePreview.getByLabel(singleSync.confirm, { exact: true }).fill(betaTarget);
    await single.getByRole('button', { name: singleSync.apply, exact: true }).click();
    await expect(singlePreview).toBeHidden();
    expect(await right.read('SELECT id FROM beta WHERE id>=24000')).toEqual([]);
    const singleRolledBack = (await page.evaluate(() => window.dbark.invoke('tasks.list', {}))).find(task =>
      task.dataSyncReceipt?.mode === 'single' && task.dataSyncReceipt.outcome === 'rolled-back');
    expect(singleRolledBack?.dataSyncReceipt?.tables).toEqual([{ table: relation('beta'), counts: { insert: 2, update: 0, delete: 0 } }]);
    expect(JSON.stringify(singleRolledBack)).not.toContain('回滚验证值');
    await single.getByText(receiptText.singleDetail, { exact: true }).click();
    await expect(single.getByRole('table', { name: receiptText.selectedScope })).toContainText('beta');
    await single.getByRole('button', { name: text.close, exact: true }).click();

    // 只把既有表对交给结构比较，失败行也可单独核对。返回数据比较时沿用原筛选和映射。
    for (const name of ['gamma', 'delta']) {
      if (await pair(name).count()) await pair(name).getByRole('button', { name: batch.remove, exact: true }).click();
    }
    await overview.getByLabel(batch.source, { exact: true }).selectOption(relation('handoff_left'));
    await overview.getByLabel(batch.target, { exact: true }).selectOption(relation('handoff_right'));
    await overview.getByRole('button', { name: batch.add, exact: true }).click();
    const structure = page.getByRole('dialog', {
      name: sqlite ? sqliteStructure.title : postgres ? postgresStructure.title : mysqlStructure.title, exact: true,
    });
    const structureRow = (name: string) => structure.getByRole('row').filter({ has: sqlite
      ? page.getByRole('checkbox', { name: sqliteStructure.select(name), exact: true })
      : page.getByRole('cell', { name: relation(name), exact: true }) });
    const goBackFromStructure = structure.getByRole('button', { name: batch.backToDataComparison, exact: true });
    await overview.getByRole('button', { name: batch.comparePairedStructures, exact: true }).click();
    await expect(structureRow('handoff_left')).toContainText(relation('handoff_right'));
    await expect(structureRow('alpha')).toBeVisible();
    await expect(structureRow('beta')).toBeVisible();
    await pairAuxiliary(structure);
    await expect(structureRow('draft_aux')).toContainText(relation('draft_aux_target'));
    await expect(structureRow('handoff_left')).toContainText(relation('handoff_right'));
    if (sqlite) {
      await expect(structureRow('draft_aux').getByRole('checkbox', { name: sqliteStructure.select('draft_aux'), exact: true })).toBeChecked();
      await expect(structureRow('alpha').getByRole('checkbox', { name: sqliteStructure.select('alpha'), exact: true })).toBeChecked();
      await expect(structureRow('handoff_left').getByRole('checkbox', { name: sqliteStructure.select('handoff_left'), exact: true })).toBeChecked();
    }
    await goBackFromStructure.click();
    await expect(overview.getByText(batch.returnedFromStructure, { exact: true })).toBeVisible();
    await expect(pair('alpha').getByRole('button', { name: batch.configuredFilter('region', 'district'), exact: true })).toBeVisible();
    await expect(pair('alpha').getByRole('button', { name: batch.customFields(3), exact: true })).toBeVisible();

    await run.click();
    await expect(pair('handoff_left')).toContainText(batch.failed);
    await pair('handoff_left').getByRole('button', { name: batch.comparePairStructure(relation('handoff_left'), relation('handoff_right')), exact: true }).click();
    await expect(structureRow('handoff_left')).toContainText(relation('handoff_right'));
    if (sqlite) {
      await expect(structureRow('alpha').getByRole('checkbox', { name: sqliteStructure.select('alpha'), exact: true })).not.toBeChecked();
      await structure.getByRole('button', { name: sqliteStructure.compare, exact: true }).click();
      await structureRow('handoff_left').getByText(sqliteStructure.columnChanges, { exact: true }).click();
      await structureRow('handoff_left').getByRole('checkbox', { name: sqliteStructure.selectColumn('handoff_left', 'label'), exact: true }).check();
      await structure.getByRole('button', { name: sqliteStructure.previewColumns, exact: true }).click();
      const confirmTarget = structure.getByLabel(sqliteStructure.columnConfirmation, { exact: true });
      await expect(confirmTarget).toHaveAttribute('placeholder', 'main.handoff_right');
      await confirmTarget.fill('main.handoff_right');
      await structure.getByRole('button', { name: sqliteStructure.applyColumns, exact: true }).click();
      await expect(structure.getByRole('status').getByText(sqliteColumnsMessages.committed, { exact: true })).toBeVisible();
      expect(await right.read('SELECT label FROM handoff_right WHERE id=7')).toEqual([{ label: '缺省' }]);
    } else {
      await expect(structureRow('alpha')).toHaveCount(0);
      await structure.getByRole('button', { name: postgres ? postgresStructure.run : mysqlStructure.run, exact: true }).click();
      await expect(structure.getByText(postgres ? postgresStructure.finished : mysqlStructure.finished, { exact: true })).toBeVisible();
    }
    await goBackFromStructure.click();
    await expect(pair('handoff_left')).toContainText(batch.pending);
    if (sqlite) {
      await run.click();
      await expect(pair('handoff_left')).toContainText(batch.different + ' 1');
    }

    await overview.getByRole('button', { name: batch.return, exact: true }).click();
    await single.getByRole('button', { name: text.close, exact: true }).click();
    let taskPage = page;
    if (sqlite) {
      await confirmOwnedDesktopExit(info);
      taskPage = (await restartOwnedDesktop(info)).page;
    } else await taskPage.reload();
    const durable = await taskPage.evaluate(() => window.dbark.invoke('tasks.list', {}));
    for (const recorded of [submitted, rolledBack, singleCommitted, singleRolledBack])
      expect(durable.find(task => task.id === recorded?.id)?.dataSyncReceipt).toEqual(recorded?.dataSyncReceipt);
    await (await navigationMenuItem(taskPage.locator('.navigation-toolbar'), { name: zh.common.taskCenter, exact: true })).click();
    const taskCenter = taskPage.getByRole('dialog', { name: zh.common.taskCenter, exact: true });
    const failedTask = taskCenter.locator('article').filter({ hasText: receiptText['rolled-back'] });
    await failedTask.getByText(receiptText.detail, { exact: true }).click();
    await expect(failedTask.getByRole('table', { name: receiptText.selectedScope })).toContainText('beta');
    await expect(failedTask.getByText(receiptText.total(2, receiptText.selectedScope), { exact: false })).toBeVisible();
    const singleTask = taskCenter.locator('article').filter({ hasText: '单表同步事务已确认回滚' });
    await singleTask.getByText(receiptText.singleDetail, { exact: true }).click();
    await expect(singleTask.getByRole('table', { name: receiptText.selectedScope })).toContainText('beta');
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) { retainOwnedDesktopResources(info); throw error; }
  finally { await right?.close(); await left.close(); }
});

test('异名键与普通列配对可跨表复用，排除缺列项并保留目标本地值', async ({}, info) => {
  const { sqlite, postgres, mysqlFamily, targetDb, text, page, command, names, databases, open, connect } = await comparisonFixture(info);
  const table = (name: string) => postgres ? '"public"."' + name + '"' : name;
  const left = await open(0);
  let right: FixtureConnection | undefined;
  try {
    right = await open(1);
    const engine = mysqlFamily ? ' ENGINE=InnoDB' : '';
    for (const suffix of ['a', 'b', 'c']) {
      const columns = suffix === 'c' ? '' : ',note VARCHAR(32)';
      const key = suffix === 'b' ? 'NOT NULL UNIQUE' : 'PRIMARY KEY';
      await left.exec('CREATE TABLE bind_src_' + suffix + ' (id INTEGER PRIMARY KEY, local_tag VARCHAR(32)' + columns + ')' + engine);
      await right.exec('CREATE TABLE bind_dst_' + suffix + ' (ref INTEGER ' + key + ", label VARCHAR(32), local_tag VARCHAR(32) DEFAULT '本地默认')" + engine);
    }
    await left.exec("INSERT INTO bind_src_a VALUES (101,'不得覆盖','甲'),(102,'不得写入','筛选之外')");
    await left.exec("INSERT INTO bind_src_b VALUES (201,'不得传输','乙')");
    await left.exec("INSERT INTO bind_src_c VALUES (301,'不得传输')");
    await right.exec("INSERT INTO bind_dst_a VALUES (101,'待更新','本地保留')");
    await connect();
    await (await command(text.title)).click();
    const single = page.getByRole('dialog', { name: text.title, exact: true });
    for (const [index, side] of [text.source, text.target].entries()) {
      await single.getByLabel(side + text.connection, { exact: true }).selectOption({ label: names[index] });
      if (!sqlite) await single.getByLabel(side + postgresDataCompareZh.database, { exact: true }).selectOption(databases[index]);
      await single.getByLabel(side + text.table, { exact: true }).selectOption(table(index ? 'bind_dst_a' : 'bind_src_a'));
    }
    await single.getByLabel(text.filterColumn, { exact: true }).fill('note');
    await single.getByLabel(text.filterTargetColumn, { exact: true }).fill('label');
    await single.getByLabel(text.filterValue, { exact: true }).fill('甲');
    await single.getByRole('button', { name: batch.open, exact: true }).click();
    const overview = page.getByRole('dialog', { name: batch.title, exact: true });
    for (const suffix of ['b', 'c']) {
      await overview.getByLabel(batch.source, { exact: true }).selectOption(table('bind_src_' + suffix));
      await overview.getByLabel(batch.target, { exact: true }).selectOption(table('bind_dst_' + suffix));
      await overview.getByRole('button', { name: batch.add, exact: true }).click();
    }
    const openCheck = overview.getByRole('button', { name: keyed.open, exact: true });
    await openCheck.click();
    const check = page.getByRole('dialog', { name: keyed.open, exact: true });
    const draft = check.getByRole('button', { name: keyed.create, exact: true });
    const item = (suffix: string) => check.getByRole('row').filter({ hasText: 'bind_src_' + suffix });
    await expect(check).toContainText(keyed.progress(3, 3, 0));
    await item('a').getByRole('button', { name: keyed.change, exact: true }).click();
    const editor = page.getByRole('dialog', { name: keyed.change, exact: true });
    const applyFields = editor.getByRole('button', { name: keyed.apply, exact: true });
    const assign = async (name: string, source: string) => {
      await editor.getByRole('button', { name: fields.bind(name), exact: true }).click();
      await editor.getByLabel(fields.sourceFor(name), { exact: true }).selectOption(source);
    };
    await editor.getByLabel(keyed.index, { exact: true }).selectOption('0');
    await expect(editor).toContainText(fields.required(['ref']));
    await expect(applyFields).toBeDisabled();
    await assign('ref', 'id');
    await assign('local_tag', '');
    await editor.getByLabel(fields.search, { exact: true }).fill('label');
    await assign('label', 'note');
    await editor.getByLabel(fields.search, { exact: true }).fill('');
    await expect(editor).toContainText(fields.count(2, 3));
    await applyFields.click();
    await expect(item('a')).toContainText('id → ref');
    // 第三对已有自己的配对，但缺少范例的普通列。预览要保留现值，不能允许部分覆盖。
    await item('c').getByRole('button', { name: keyed.change, exact: true }).click();
    await editor.getByLabel(keyed.index, { exact: true }).selectOption('0');
    await assign('ref', 'id');
    await editor.getByRole('button', { name: fields.keysOnly, exact: true }).click();
    await applyFields.click();
    await item('a').getByRole('button', { name: fields.copy, exact: true }).click();
    const copy = page.getByRole('dialog', { name: fields.copyTitle, exact: true });
    const copyButton = copy.getByRole('button', { name: fields.copyApply, exact: true });
    await expect(copyButton).toBeDisabled();
    await expect(copy.getByLabel(fields.copyTo(table('bind_src_c')), { exact: true })).toBeDisabled();
    await expect(copy.getByRole('row').filter({ hasText: 'bind_src_c' })).toContainText(fields.pairSummary(1));
    await expect(copy).toContainText(fields.missing(['note'], []));
    await copy.getByRole('button', { name: fields.copyAll, exact: true }).click();
    await expect(copy.getByRole('status')).toHaveText(fields.selected(1, 1));
    await copy.locator('summary').first().click();
    if (sqlite) await copy.screenshot({ path: info.outputPath('复用传输字段配对.png') });
    await copyButton.click();
    await expect(item('b')).toContainText('id → ref');
    await expect(item('b')).toContainText(keyed.unique(''));
    await expect(item('c')).toContainText('id → ref');
    await item('c').getByRole('button', { name: keyed.reset, exact: true }).click();
    await expect(draft).toBeDisabled();
    await check.getByRole('button', { name: keyed.excludeUnmatched, exact: true }).click();
    await expect(check).toContainText(keyed.inclusion(2, 3));
    await draft.click();
    const transfer = page.getByRole('dialog', { name: sqlite ? sqliteTransfer.title : postgres ? postgresBatchTransfer.title : mysqlDataTransferTitle, exact: true });
    await transfer.getByRole('button', { name: sqlite ? sqliteTransfer.preview : postgres ? postgresBatchTransfer.preview : mysqlTransfer.preview, exact: true }).click();
    await transfer.getByLabel(sqlite ? sqliteTransfer.confirm : postgres ? postgresBatchTransfer.confirm : mysqlTransfer.targetHint, { exact: true }).fill(sqlite ? 'main' : targetDb);
    if (mysqlFamily) await transfer.getByRole('checkbox', { name: mysqlTransfer.mergeAcknowledge, exact: true }).check();
    expect(await right.read('SELECT label FROM bind_dst_a')).toEqual([{ label: '待更新' }]);
    expect(await right.read('SELECT ref FROM bind_dst_b')).toEqual([]);
    await transfer.getByRole('button', { name: sqlite ? sqliteTransfer.apply : postgres ? postgresBatchTransfer.applyBatchWrite : mysqlTransfer.apply, exact: true }).click();
    await expect(transfer.getByRole('button', { name: batch.openTransferScope, exact: true })).toBeEnabled();
    expect(await right.read('SELECT ref,label,local_tag FROM bind_dst_a')).toEqual([{ ref: 101, label: '甲', local_tag: '本地保留' }]);
    expect(await right.read('SELECT ref,label,local_tag FROM bind_dst_b')).toEqual([{ ref: 201, label: '乙', local_tag: '本地默认' }]);
    expect(await right.read('SELECT ref FROM bind_dst_c')).toEqual([]);
    await transfer.getByRole('button', { name: batch.backToDataComparison, exact: true }).click();
    await openCheck.click();
    await expect(check).toContainText(keyed.progress(3, 3, 0));
    await expect(draft).toBeDisabled();
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) { retainOwnedDesktopResources(info); throw error; }
  finally { await right?.close(); await left.close(); }
});
