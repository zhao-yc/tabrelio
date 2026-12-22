import { test as base, expect, type TestInfo } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { compareSqliteNetworkReceipt, openSqliteNetworkReceipt, reviewCreatedTable } from './sqlite-network-receipt-review-fixture';
import { setDataCompareReportPath } from './data-compare-report-file-fixture';
import { dataCompareReportSchema, dataCompareReportZh as reportText } from '../../src/shared/dataCompareReport';
import { structureCompareReportSchema, structureCompareReportZh as structureReport } from '../../src/shared/structureCompareReport';
import { sqliteDataCompareZh as compareText } from '../../src/shared/sqliteDataCompare';
import { sqliteDataSyncZh } from '../../src/shared/sqliteDataCompare';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { createConnection, type RowDataPacket } from 'mysql2/promise';
import { Client } from 'pg';
import { mysqlSqliteImportZh, postgresSqliteImportZh, sqliteTableImportZh as sqliteImport } from '../../src/renderer/locales/sqliteTableImport.zh-CN';
import { sqliteTableCreateZh as text } from '../../src/renderer/locales/sqliteTableCreate.zh-CN';
import { sqliteColumnsZh as columnText } from '../../src/renderer/locales/sqliteColumns.zh-CN';
import { sqliteTableRebuildZh as rebuildText } from '../../src/renderer/locales/sqliteTableRebuild.zh-CN';
import { sqliteTableRebuildFactZh as rebuildFactText } from '../../src/renderer/locales/sqliteTableRebuildFact.zh-CN';
import { sqliteNetworkIndexesZh as indexCompareText, sqliteNetworkStructureZh as structureText } from '../../src/renderer/locales/sqliteNetworkStructure.zh-CN';
import { sqliteIndexesZh as indexText } from '../../src/renderer/locales/sqliteIndexes.zh-CN';
import { dataCompareBatchZh as batch } from '../../src/renderer/locales/dataCompareBatch.zh-CN';
import { tablePairRulesZh as rules } from '../../src/renderer/locales/tablePairRules.zh-CN';
import { batchKeysZh as keys, dataCompareMappingZh as mapping } from '../../src/renderer/locales/dataCompareMapping.zh-CN';
import { dataCompareResultZh as resultText } from '../../src/renderer/locales/dataCompareResult.zh-CN';
import { sqliteNetworkCompareProfilesZh as profileText } from '../../src/renderer/locales/dataCompareProfiles.zh-CN';
import { sqliteMysqlTransferZh as mysqlTransfer } from '../../src/renderer/locales/sqliteMysqlTransfer.zh-CN';
import { postgresTableImportZh as pgImport, sqlitePostgresImportZh as pgTransfer } from '../../src/renderer/locales/postgresTableImport.zh-CN';
import { tableFilterGroupsZh as groups } from '../../src/renderer/locales/tableFilterGroups.zh-CN';
import { tableFilterEnabledZh as enabledText } from '../../src/renderer/locales/tableFilterEnabled.zh-CN';
import { sqliteTableBrowseZh as sqliteFilters } from '../../src/renderer/locales/sqliteTableBrowse.zh-CN';
import { zh } from '../../src/renderer/locales/zh-CN';
import { navigationMenuItem } from './navigation-menu';
import { sidebarMenuItem } from './sidebar-menu';
import { tableMenu } from './sidebar-table-tools-fixture';
import { postgresDataCompareZh } from '../../src/shared/postgresDataCompare';
import { postgresTableTransferZh as postgresTransfer } from '../../src/shared/postgresTableTransfer';
import { mysqlDataCompareZh } from '../../src/shared/mysqlDataCompare';

type Runtime = typeof import('./desktop-fixture');
const enabled = !process.argv.includes('--list') && process.env.DBARK_NETWORK_SQLITE_CREATE_NATIVE === '1';
const test: typeof base = enabled ? (require('./desktop-fixture') as Runtime).test : base;
test.skip(!enabled, '需要本轮独占网络数据库与 SQLite 临时目标文件');
test.use({ trace: 'off', video: 'off', screenshot: 'off', ...(enabled ? { preserveOnUnconfirmedExit: true } : {}) });
test.describe.configure({ timeout: 150000, retries: 0 });

/** 各场景只允许本轮独占的网络库与源码窗口，使用各自的临时 SQLite 文件。 */
function networkCase(info: TestInfo) {
  const dialect = process.env.DBARK_NETWORK_SQLITE_CREATE_DIALECT ?? '', pg = dialect === 'postgresql';
  const database = (pg ? process.env.DBARK_POSTGRES_TEST_DATABASE : process.env.DBARK_TRANSFER_DATABASE) ?? '';
  const user = pg ? process.env.DBARK_POSTGRES_TEST_USER ?? '' : database;
  const password = (pg ? process.env.DBARK_POSTGRES_TEST_PASSWORD : process.env.DBARK_TRANSFER_PASSWORD) ?? '';
  const port = Number(pg ? process.env.DBARK_POSTGRES_TEST_PORT : process.env.DBARK_TRANSFER_TARGET_PORT);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL ||
      !['darwin', 'win32'].includes(process.platform) || !['mysql', 'mariadb', 'postgresql'].includes(dialect) ||
      info.config.workers !== 1 || info.retry || database !== user ||
      !/^tabrelio_js_[a-f0-9]{12}$/.test(database) || !/^[a-f0-9]{64}$/.test(password) ||
      !Number.isInteger(port) || port <= 1024 || port > 65535) throw Error('仅允许本轮独占网络数据库与原生源码窗口');
  const host = '127.0.0.1', config = { host, database, user, password, port };
  return { dialect, pg, database, config };
}

async function bindNetworkCase(info: TestInfo, file: string) {
  const { page, application } = (require('./desktop-fixture') as Runtime).ownedDesktopResources(info);
  const { config, dialect } = networkCase(info);
  await application.evaluate(({ dialog }, path) => {
    const original = dialog.showOpenDialog;
    dialog.showOpenDialog = (async (...args: unknown[]) => {
      dialog.showOpenDialog = original;
      const options = args.at(-1) as Electron.OpenDialogOptions;
      if (!options.filters?.[0]?.extensions.includes('sqlite')) throw Error('只允许授权本轮 SQLite 目标');
      return { canceled: false, filePaths: [path] };
    }) as typeof original;
  }, file);
  const targetName = 'SQLite 独占新表目标';
  const sourceId = await page.evaluate(async ({ config, targetName, dialect }) => {
    const id = 'network-sqlite-create-target';
    const selected = await window.dbark.invoke('files.choose', { purpose: 'sqlite-database', sqliteConnectionId: id });
    if (!selected) throw Error('SQLite 临时文件未授权');
    await window.dbark.invoke('connections.save', { id, name: targetName, group: '', color: '#123456', dialect: 'sqlite',
      sqlite: { fileToken: selected.token, readOnly: false, busyTimeoutMs: 1000 } });
    const source = await window.dbark.invoke('connections.save', { id: '', ...config, name: '独占网络来源',
      group: '', color: '#123456', dialect, rememberPassword: false });
    return source.id;
  }, { config, targetName, dialect: dialect as 'mysql' | 'mariadb' | 'postgresql' });
  await page.reload();
  return { targetName, sourceId };
}

test('从对象树双向打开 SQLite 与网络表的比较、结构和传输，只有确认后才写入', async ({}, info) => {
  const runtime = require('./desktop-fixture') as Runtime;
  const { page } = runtime.ownedDesktopResources(info);
  const { pg, database, config } = networkCase(info);
  const file = join(runtime.dataDir, '对象树双向传输.sqlite');
  const local = new DatabaseSync(file);
  const postgres = pg ? new Client({ ...config, connectionTimeoutMillis: 5000 }) : undefined;
  const mysql = pg ? undefined : await createConnection({ ...config, connectTimeout: 5000 });
  const query = (sql: string) => postgres ? postgres.query(sql) : mysql!.query(sql);
  const table = (name: string) => pg ? '"public"."' + name + '"' : name;
  const remoteRows = async () => {
    const sql = 'SELECT memo FROM tree_remote ORDER BY id';
    return postgres ? (await postgres.query(sql)).rows : (await mysql!.query<RowDataPacket[]>(sql))[0];
  };
  const copied = () => local.prepare('SELECT memo FROM tree_copy ORDER BY id').all();
  try {
    await postgres?.connect();
    local.exec(`CREATE TABLE tree_local(id INTEGER PRIMARY KEY, memo TEXT NOT NULL);
      CREATE TABLE tree_copy(id INTEGER PRIMARY KEY, memo TEXT NOT NULL);
      INSERT INTO tree_local VALUES(1,'本地')`);
    for (const name of ['tree_remote', 'tree_second']) {
      await query('CREATE TABLE ' + name + '(id BIGINT PRIMARY KEY, memo VARCHAR(64) NOT NULL)' +
        (pg ? '' : ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4'));
    }
    await query('CREATE UNIQUE INDEX remote_memo ON tree_remote(memo)');
    for (const [name, columns] of [['left', 'sku,shop'], ['right', 'shop,sku']]) {
      await query('CREATE TABLE stock_' + name + '(shop INTEGER NOT NULL, sku INTEGER NOT NULL, amount INTEGER NOT NULL)' +
        (pg ? '' : ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4'));
      await query('CREATE UNIQUE INDEX stock_key_' + name + ' ON stock_' + name + '(' + columns + ')');
      await query('INSERT INTO stock_' + name + ' VALUES(7, 23, 2),(7, 24, ' + (name === 'left' ? 5 : 6) + ')');
    }
    if (pg) {
      await query('CREATE SCHEMA "档案.区"');
      await query('CREATE TABLE "档案.区".stock_right (id INTEGER PRIMARY KEY)');
    }
    await query("INSERT INTO tree_remote VALUES(2,'远程')");
    await query("INSERT INTO tree_second VALUES(2,'另一侧')");
    const { sourceId } = await bindNetworkCase(info, file);
    const sqliteId = 'network-sqlite-create-target';
    const left = await tableMenu(page, sqliteId, 'main', 'tree_local');
    const right = await tableMenu(page, sourceId, database, table('tree_remote'));
    await left.action('setSource');
    await right.action('compareData');
    const data = page.getByRole('dialog', { name: batch.sqliteNetworkTitle, exact: true });
    const scope = async (side: 'source' | 'target') => {
      await expect(data.getByLabel(batch.sqliteNetworkDirection, { exact: true })).toHaveValue(side);
      await expect(data.getByLabel((side === 'source' ? compareText.target : compareText.source) + compareText.table,
        { exact: true })).toHaveValue(table('tree_remote'));
      await page.keyboard.press('Escape');
      await expect(data).toBeHidden();
    };
    // 异构数据库必须由用户明确选择匹配键，菜单不根据字段名替用户选键。
    const run = data.getByRole('button', { name: compareText.run, exact: true });
    await expect(run).toBeDisabled();
    const readKeys = data.getByRole('button', { name: mapping.readKeys, exact: true });
    await readKeys.click();
    const primary = data.getByLabel(mapping.targetKey, { exact: true });
    await expect(primary).toHaveValue('0');
    await expect(primary.locator('option')).toHaveText([mapping.automatic, mapping.keyName(true, '', ['id']),
      mapping.keyName(false, 'remote_memo', ['memo'])]);
    await expect(data.getByText(mapping.plan('id → id', 2), { exact: true })).toBeVisible();
    await expect(run).toBeDisabled();
    await data.getByRole('button', { name: mapping.useKey, exact: true }).click();
    await expect(data.getByRole('checkbox', { name: mapping.key + ' id', exact: true })).toBeChecked();
    await run.click();
    const summary = data.getByRole('status').filter({ hasText: mapping.keyLabel });
    await expect(summary).toContainText('仅左侧 1 · 仅右侧 1');
    await readKeys.click();
    await primary.selectOption({ label: mapping.keyName(false, 'remote_memo', ['memo']) });
    await expect(summary).toBeVisible();
    await data.getByRole('button', { name: mapping.useKey, exact: true }).click();
    await expect(summary).toHaveCount(0);
    await expect(data.getByRole('checkbox', { name: mapping.key + ' id', exact: true })).not.toBeChecked();
    await expect(data.getByRole('checkbox', { name: mapping.key + ' memo', exact: true })).toBeChecked();
    await run.click();
    await expect(summary).toContainText('仅左侧 1 · 仅右侧 1');
    await data.getByRole('button', { name: mapping.clear, exact: true }).click();
    await expect(run).toBeDisabled();
    for (const name of ['id', 'memo']) {
      await data.getByLabel(mapping.source, { exact: true }).selectOption(name);
      await data.getByLabel(mapping.target, { exact: true }).selectOption(name);
      await data.getByRole('button', { name: mapping.add, exact: true }).click();
    }
    await data.getByRole('checkbox', { name: mapping.key + ' id', exact: true }).check();
    await run.click();
    await expect(data.getByRole('status').filter({ hasText: mapping.keyLabel })).toContainText('仅左侧 1 · 仅右侧 1');
    await data.getByRole('button', { name: batch.returnToNetworkTables, exact: true }).click();
    await scope('source');

    await right.action('transferData');
    const draft = page.getByRole('dialog', { name: mysqlTransfer.entry, exact: true });
    await expect(draft.getByLabel(pg ? pgTransfer.table : mysqlTransfer.sourceTable, { exact: true })).toHaveValue('tree_local');
    if (!pg) await expect(draft.getByLabel(mysqlTransfer.field('memo'), { exact: true })).toHaveValue('memo');
    await draft.getByRole('button', { name: pg ? pgTransfer.preview : mysqlTransfer.preview, exact: true }).click();
    await expect(draft.getByText(pg ? pgImport.records(1) : mysqlTransfer.previewed(1))).toBeVisible();
    expect(await remoteRows()).toEqual([{ memo: '远程' }]);
    await draft.getByRole('button', { name: pg ? pgImport.confirm : mysqlTransfer.apply, exact: true }).click();
    const expected = [{ memo: '本地' }, { memo: '远程' }];
    await expect.poll(remoteRows).toEqual(expected);
    if (!pg) await draft.getByRole('button', { name: mysqlTransfer.close, exact: true }).click();
    await expect(draft).toBeHidden();

    // 提交可能刷新对象目录，必须重新从原始库、表定位，并显式切换来源。
    const server = await tableMenu(page, sourceId, database, table('tree_remote'));
    await server.action('changeSource');
    const other = await tableMenu(page, sourceId, database, table('tree_second'));
    await other.action('compareData');
    const labels = pg ? postgresDataCompareZh : mysqlDataCompareZh;
    const same = page.getByRole('dialog', { name: labels.title, exact: true });
    await expect(same.getByLabel(labels.source + labels.table, { exact: true })).toHaveValue(table('tree_remote'));
    await expect(same.getByLabel(labels.target + labels.table, { exact: true })).toHaveValue(table('tree_second'));
    await same.getByRole('button', { name: labels.run, exact: true }).click();
    await expect(same.getByRole('status').filter({ hasText: labels.sourceRows })).toContainText('字段值不同 1');
    await same.getByText(mapping.title, { exact: true }).click();
    await same.getByRole('button', { name: mapping.readKeys, exact: true }).click();
    await same.getByLabel(mapping.targetKey, { exact: true }).selectOption('');
    await same.getByLabel(mapping.sourceKey, { exact: true }).selectOption({ label: mapping.keyName(false, 'remote_memo', ['memo']) });
    await same.getByRole('button', { name: mapping.useKey, exact: true }).click();
    await same.getByRole('button', { name: labels.run, exact: true }).click();
    await expect(same.getByRole('status').filter({ hasText: labels.sourceRows })).toContainText('仅左侧 2 · 仅右侧 1 · 字段值不同 0');
    await same.getByRole('button', { name: batch.open, exact: true }).click();
    const overview = page.getByRole('dialog', { name: batch.title, exact: true });
    await overview.getByRole('button', { name: rules.open, exact: true }).click();
    const directory = overview.getByRole('region', { name: rules.title, exact: true });
    await expect(directory.getByLabel(rules.choose(table('stock_left'), table('stock_left')), { exact: true })).toBeDisabled();
    await directory.getByLabel(rules.sourceSuffix, { exact: true }).fill('_left');
    await directory.getByLabel(rules.targetSuffix, { exact: true }).fill('_right');
    const add = directory.getByRole('button', { name: rules.apply, exact: true });
    const match = directory.getByLabel(rules.choose(table('stock_left'), table('stock_right')), { exact: true });
    if (pg) {
      // 未限定时优先同一 schema。带点号的 schema 与表名分开匹配，换范围不得保留旧勾选。
      await expect(match).toBeEnabled();
      await directory.getByLabel(rules.sourceSchema, { exact: true }).selectOption('public');
      const targetSchema = directory.getByLabel(rules.targetSchema, { exact: true });
      await targetSchema.selectOption('档案.区');
      await directory.getByLabel(rules.choose(table('stock_left'), '"档案.区"."stock_right"'), { exact: true }).check();
      await expect(add).toBeEnabled();
      await targetSchema.selectOption('public');
      await expect(add).toBeDisabled();
    }
    await match.check();
    await add.click();
    await overview.getByRole('button', { name: keys.open, exact: true }).click();
    const panel = overview.getByRole('region', { name: keys.open, exact: true });
    await expect(panel.getByRole('status')).toHaveText(keys.summary(1, 1, 1));
    await expect(panel).toContainText(mapping.plan('shop → shop，sku → sku', 3));
    await panel.getByRole('button', { name: keys.apply, exact: true }).click();
    await overview.getByRole('button', { name: batch.run, exact: true }).click();
    const stock = overview.getByRole('row').filter({ hasText: 'stock_left' });
    await expect(stock).toContainText('相同 1 · 仅左侧 0 · 仅右侧 0 · 字段值不同 1');
    await expect(overview.getByRole('row').filter({ hasText: 'tree_remote' })).toContainText('仅左侧 2 · 仅右侧 1 · 字段值不同 0');
    await stock.getByRole('button', { name: batch.review, exact: true }).click();
    await expect(same.getByRole('button', { name: batch.open, exact: true })).toHaveCount(0);
    await same.getByRole('button', { name: labels.close, exact: true }).click();
    await overview.getByRole('button', { name: batch.return, exact: true }).click();
    await page.keyboard.press('Escape');
    await expect(same).toBeHidden();

    if (pg) {
      await other.action('transferData');
      const transfer = page.getByRole('dialog', { name: postgresTransfer.title, exact: true });
      await transfer.getByLabel(postgresTransfer.mode, { exact: true }).selectOption('merge');
      await transfer.getByText(postgresTransfer.mapping, { exact: true }).click();
      await transfer.getByRole('button', { name: mapping.readKeys, exact: true }).click();
      await expect(transfer.getByLabel(mapping.sourceKey, { exact: true })).toHaveCount(0);
      await transfer.getByRole('button', { name: mapping.useKey, exact: true }).click();
      await transfer.getByRole('button', { name: postgresTransfer.preview, exact: true }).click();
      await expect(transfer.getByText(postgresTransfer.matchKey + ' tree_second_pkey（id）', { exact: true })).toBeVisible();
      await transfer.locator('footer').getByRole('button', { name: postgresTransfer.close, exact: true }).click();
      expect((await postgres!.query('SELECT memo FROM tree_second')).rows).toEqual([{ memo: '另一侧' }]);
    }
    const copy = await tableMenu(page, sqliteId, 'main', 'tree_copy');
    await copy.action('compareStructure');
    const fields = page.getByRole('dialog', { name: structureText.title, exact: true });
    await fields.getByRole('button', { name: structureText.read, exact: true }).click();
    await expect(fields.getByRole('table', { name: structureText.fields, exact: true })).toContainText('memo');
    await fields.getByRole('button', { name: structureText.choose, exact: true }).click();
    await scope('target');
    await copy.action('transferData');
    const fromNetwork = pg ? postgresSqliteImportZh : mysqlSqliteImportZh;
    const inbound = page.getByRole('dialog', { name: fromNetwork.title, exact: true });
    await expect(inbound.getByLabel(fromNetwork.table, { exact: true })).toHaveValue(table('tree_remote'));
    await inbound.getByRole('button', { name: fromNetwork.inspect, exact: true }).click();
    await expect(inbound.getByText(fromNetwork.records(2))).toBeVisible();
    await inbound.getByRole('button', { name: sqliteImport.preview, exact: true }).click();
    await inbound.getByLabel(sqliteImport.confirmation, { exact: true }).fill('main.tree_copy');
    expect(copied()).toEqual([]);
    await inbound.getByRole('button', { name: sqliteImport.apply, exact: true }).click();
    await expect(inbound.getByText(sqliteImport.committed(2), { exact: true })).toBeVisible();
    expect(copied()).toEqual(expected);
    await inbound.getByRole('button', { name: sqliteImport.close, exact: true }).click();
    await expect(inbound).toBeHidden();
  } finally {
    local.close();
    await postgres?.end();
    await mysql?.end();
  }
});

test('仅按一侧匹配键核对大表，保留原表范围并双向同步所选差异', async ({}, info) => {
  const runtime = require('./desktop-fixture') as Runtime;
  const { page, application } = runtime.ownedDesktopResources(info);
  const { pg, database, config } = networkCase(info);
  const file = join(runtime.dataDir, '单侧匹配键.sqlite');
  const local = new DatabaseSync(file);
  const postgres = pg ? new Client({ ...config, connectionTimeoutMillis: 5000 }) : undefined;
  const mysql = pg ? undefined : await createConnection({ ...config, connectTimeout: 5000 });
  const query = (sql: string) => postgres ? postgres.query(sql) : mysql!.query(sql);
  const a = '9007199254740993', b = '9007199254740994', c = '9007199254740995';
  try {
    await postgres?.connect();
    local.exec(`CREATE TABLE key_local(id INTEGER PRIMARY KEY, caption TEXT NOT NULL);
      INSERT INTO key_local VALUES (${a},'本地'),(${b},'新增')`);
    await query('CREATE TABLE key_remote(ref BIGINT PRIMARY KEY, label VARCHAR(64) NOT NULL)' +
      (pg ? '' : ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4'));
    await query(`INSERT INTO key_remote VALUES (${a},'远程'),(${c},'仅远程')`);
    for (let start = 1; start <= 10001; start += 1000) {
      const values = Array.from({ length: Math.min(1000, 10002 - start) }, (_, i) => `(${start + i},'原记录')`);
      await query('INSERT INTO key_remote VALUES ' + values.join(','));
    }
    const { sourceId } = await bindNetworkCase(info, file);
    const table = pg ? '"public"."key_remote"' : 'key_remote';
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: batch.sqliteNetworkTitle, exact: true })).click();
    const data = page.getByRole('dialog', { name: batch.sqliteNetworkTitle, exact: true });
    const button = (name: string) => data.getByRole('button', { name, exact: true });
    const range = data.getByLabel(batch.networkKeyRange, { exact: true });
    const run = button(compareText.run);
    const summary = data.getByRole('status').filter({ hasText: mapping.keyLabel });
    const row = (id: string) => data.getByRole('checkbox', { name: sqliteDataSyncZh.select + ' INTEGER ' + id, exact: true });
    const compare = async (expected: string) => {
      await run.click();
      await expect(summary.or(data.getByRole('alert')).first()).toBeVisible({ timeout: 15000 });
      await expect(data.getByRole('alert')).toHaveCount(0);
      await expect(summary).toContainText(expected);
    };
    async function sync(id: string, confirmation: string) {
      await row(id).check();
      await button(sqliteDataSyncZh.preview).click();
      await data.getByLabel(sqliteDataSyncZh.confirm, { exact: true }).fill(confirmation);
      await button(sqliteDataSyncZh.apply).click();
      await expect(data.getByRole('status').filter({ hasText: /已确认.*提交/ }).first()).toBeVisible();
    }
    await data.getByLabel(compareText.source + compareText.connection, { exact: true }).selectOption('network-sqlite-create-target');
    await data.getByLabel(compareText.source + compareText.table, { exact: true }).selectOption('key_local');
    await data.getByLabel(compareText.target + compareText.connection, { exact: true }).selectOption(sourceId);
    await data.getByLabel(compareText.target + '数据库', { exact: true }).selectOption(database);
    await data.getByLabel(compareText.target + compareText.table, { exact: true }).selectOption(table);
    await button(batch.openNetworkComparison).click();
    for (const [source, target] of [['id', 'ref'], ['caption', 'label']]) {
      await data.getByLabel(mapping.source, { exact: true }).selectOption(source);
      await data.getByLabel(mapping.target, { exact: true }).selectOption(target);
      await button(mapping.add).click();
    }
    await data.getByRole('checkbox', { name: mapping.key + ' id', exact: true }).check();
    await expect(range).toHaveValue('');
    await run.click();
    await expect(data.getByRole('alert')).toContainText(/10000|10,000|预算|上限/);
    await range.selectOption({ label: batch.sourceKeys });
    await compare('左侧行数 2 · 右侧行数 1 · 相同 0 · 仅左侧 1 · 仅右侧 0 · 字段值不同 1');
    await expect(data.getByText(batch.sourceKeysResult, { exact: true })).toBeVisible();
    const path = await setDataCompareReportPath(application, info, '左侧取键.json', reportText.defaultName);
    await button(reportText.save).click();
    await expect(data.getByText(reportText.saved(2), { exact: true })).toBeVisible();
    const report = dataCompareReportSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
    expect(report.sqliteNetworkKeyRange).toEqual({ sqliteSide: 'source', side: 'source' });
    expect(report.sqliteNetworkFilters).toBeUndefined();
    await sync(b, pg ? database + '.' + table : '`' + database + '`.`key_remote`');
    const counts = `SELECT count(*) AS n FROM key_remote WHERE (ref BETWEEN 1 AND 10001 AND label='原记录')
      OR (ref=${a} AND label='远程') OR (ref=${b} AND label='新增') OR (ref=${c} AND label='仅远程')`;
    expect(Number(postgres ? (await postgres.query(counts)).rows[0].n : (await mysql!.query<RowDataPacket[]>(counts))[0][0].n)).toBe(10004);

    // 换向仍从原 SQLite 表取键，保存后重新打开也不能将网络库整表作为来源传输。
    await button(profileText.swap).click();
    await expect(range.locator('option:checked')).toHaveText(batch.targetKeys);
    await expect(summary).toHaveCount(0);
    await data.getByText(profileText.title, { exact: true }).click();
    await data.getByLabel(profileText.name, { exact: true }).fill('本地键');
    await button(profileText.add).click();
    await expect(data.getByText(profileText.saved, { exact: true })).toBeVisible();
    await button(batch.returnToNetworkTables).click();
    await data.getByText(profileText.title, { exact: true }).click();
    await data.getByLabel(profileText.select, { exact: true }).selectOption('本地键');
    await button(profileText.apply).click();
    await expect(range).toHaveValue('sqlite');
    await expect(button(batch.openTransferDraft)).toBeDisabled();
    await compare('左侧行数 2 · 右侧行数 2 · 相同 1 · 仅左侧 0 · 仅右侧 0 · 字段值不同 1');

    // 切换大表一端，在自己的测试表中保留另一组范围外记录。
    await query('DELETE FROM key_remote WHERE ref BETWEEN 1 AND 10001');
    local.exec(`WITH RECURSIVE ids(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM ids WHERE n < 10001)
      INSERT INTO key_local SELECT n,'原记录' FROM ids`);
    await range.selectOption({ label: batch.sourceKeys });
    await expect(summary).toHaveCount(0);
    await compare('左侧行数 3 · 右侧行数 2 · 相同 1 · 仅左侧 1 · 仅右侧 0 · 字段值不同 1');
    await sync(a, 'main.key_local');
    expect(local.prepare('SELECT caption FROM key_local WHERE id > 10001 ORDER BY id').all()).toEqual([{ caption: '远程' }, { caption: '新增' }]);
    expect(local.prepare("SELECT count(*) AS n FROM key_local WHERE caption='原记录'").get()).toEqual({ n: 10001 });
    await button(profileText.swap).click();
    await expect(range).toHaveValue('network');
    await compare('左侧行数 2 · 右侧行数 3 · 相同 2 · 仅左侧 0 · 仅右侧 1 · 字段值不同 0');
    await expect(data.getByText(batch.targetKeysResult, { exact: true })).toBeVisible();
    await row(c).check();
    await button(sqliteDataSyncZh.preview).click();
    await expect(data.getByRole('group', { name: sqliteDataSyncZh.preview, exact: true })).toContainText(sqliteDataSyncZh.delete + ' 1');
    await expect(range).toBeDisabled();
    await button(sqliteDataSyncZh.back).click();
    const server = data.locator('summary').filter({ hasText: batch.serverCompareFilter });
    await server.click();
    const editor = server.locator('..');
    await editor.getByLabel(zh.table.text009).selectOption('ref');
    await editor.getByLabel(zh.table.filterOperatorLabel).selectOption('=');
    await editor.getByLabel(zh.table.text011).fill('0');
    await editor.getByRole('button', { name: zh.table.text013, exact: true }).click();
    // 单独检查 option 的原生状态，父 select 仍然可用，允许返回双侧范围。
    const blocked = range.locator('option[value="sqlite"]');
    await expect(blocked).toHaveJSProperty('disabled', true);
    expect(await blocked.evaluate(element => element.matches(':disabled'))).toBe(true);
    await expect(range).toBeEnabled();
    await compare('左侧行数 0 · 右侧行数 0 · 相同 0 · 仅左侧 0 · 仅右侧 0 · 字段值不同 0');
  } finally {
    local.close();
    await postgres?.end();
    await mysql?.end();
  }
});

test('跨库数据、字段和索引换向后保留配对，清空旧选择并核验新的写入目标', async ({}, info) => {
  const runtime = require('./desktop-fixture') as Runtime;
  const { page, application } = runtime.ownedDesktopResources(info);
  const { pg, database, config } = networkCase(info);
  const file = join(runtime.dataDir, '换向.sqlite');
  const local = new DatabaseSync(file);
  const postgres = pg ? new Client({ ...config, connectionTimeoutMillis: 5000 }) : undefined;
  const mysql = pg ? undefined : await createConnection({ ...config, connectTimeout: 5000 });
  const query = (sql: string) => postgres ? postgres.query(sql) : mysql!.query(sql);
  try {
    await postgres?.connect();
    local.exec(`CREATE TABLE swap_local(id INTEGER PRIMARY KEY, caption TEXT NOT NULL, local_flag INTEGER);
      INSERT INTO swap_local VALUES(1,'本地',1),(3,'仅本地',1);
      CREATE INDEX local_order ON swap_local(caption)`);
    await query('CREATE TABLE swap_remote(ref BIGINT PRIMARY KEY, label VARCHAR(64) NOT NULL, remote_flag INTEGER)' +
      (pg ? '' : ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4'));
    // 键 1 只有 SQLite 一侧命中筛选，恢复后须按键找到网络库原行。
    await query("INSERT INTO swap_remote VALUES(1,'远程',0),(2,'仅远程',1)");
    await query('CREATE INDEX remote_order ON swap_remote(label)');
    const { sourceId } = await bindNetworkCase(info, file);
    const remoteTable = pg ? '"public"."swap_remote"' : 'swap_remote';
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: batch.sqliteNetworkTitle, exact: true })).click();
    const data = page.getByRole('dialog', { name: batch.sqliteNetworkTitle, exact: true });
    const swap = page.getByRole('button', { name: profileText.swap, exact: true });
    const run = data.getByRole('button', { name: compareText.run, exact: true });
    const preview = data.getByRole('button', { name: sqliteDataSyncZh.preview, exact: true });
    const row = data.getByRole('checkbox', { name: sqliteDataSyncZh.select + ' INTEGER 1', exact: true });
    const match = data.getByRole('checkbox', { name: batch.matchNetworkFilteredKeys, exact: true });
    await data.getByLabel(compareText.source + compareText.connection, { exact: true }).selectOption('network-sqlite-create-target');
    await data.getByLabel(compareText.source + compareText.table, { exact: true }).selectOption('swap_local');
    await data.getByLabel(compareText.target + compareText.connection, { exact: true }).selectOption(sourceId);
    await data.getByLabel(compareText.target + '数据库', { exact: true }).selectOption(database);
    await data.getByLabel(compareText.target + compareText.table, { exact: true }).selectOption(remoteTable);
    await data.getByRole('button', { name: batch.openNetworkComparison, exact: true }).click();
    for (const [source, target] of [['id', 'ref'], ['caption', 'label']]) {
      await data.getByLabel(mapping.source, { exact: true }).selectOption(source);
      await data.getByLabel(mapping.target, { exact: true }).selectOption(target);
      await data.getByRole('button', { name: mapping.add, exact: true }).click();
    }
    await expect(run).toBeDisabled();
    await swap.click();
    const remoteKey = data.getByRole('checkbox', { name: mapping.key + ' ref', exact: true });
    await remoteKey.check();
    await data.locator('summary').filter({ hasText: batch.sqliteCompareFilter }).click();
    const sqlite = data.getByRole('group', { name: batch.sqliteCompareFilter, exact: true });
    await sqlite.getByRole('button', { name: sqliteFilters.addFilter, exact: true }).click();
    await sqlite.getByLabel(sqliteFilters.filterColumn(1), { exact: true }).selectOption('local_flag');
    await sqlite.getByLabel(sqliteFilters.filterKind(1), { exact: true }).selectOption('integer');
    await sqlite.getByLabel(sqliteFilters.filterValue(1), { exact: true }).fill('1');
    await sqlite.getByRole('button', { name: sqliteFilters.addFilter, exact: true }).click();
    await sqlite.getByLabel(sqliteFilters.filterColumn(2), { exact: true }).selectOption('id');
    await sqlite.getByLabel(sqliteFilters.filterKind(2), { exact: true }).selectOption('integer');
    await sqlite.getByLabel(sqliteFilters.filterValue(2), { exact: true }).fill('9223372036854775807');
    await sqlite.getByLabel(sqliteFilters.filterEnabled(2), { exact: true }).uncheck();
    const summary = data.locator('summary').filter({ hasText: batch.serverCompareFilter });
    await summary.click();
    const server = summary.locator('..');
    await server.getByLabel(zh.table.text009).selectOption('remote_flag');
    await server.getByLabel(zh.table.filterOperatorLabel).selectOption('=');
    await server.getByLabel(zh.table.text011).fill('1');
    await server.getByRole('button', { name: zh.table.text013, exact: true }).click();
    await match.check();
    async function saveAndReopen(name: string) {
      await data.getByText(profileText.title, { exact: true }).click();
      await data.getByLabel(profileText.name, { exact: true }).fill(name);
      await data.getByRole('button', { name: profileText.add, exact: true }).click();
      await expect(data.getByText(profileText.saved, { exact: true })).toBeVisible();
      await data.getByRole('button', { name: batch.returnToNetworkTables, exact: true }).click();
      await data.getByText(profileText.title, { exact: true }).click();
      await data.getByLabel(profileText.select, { exact: true }).selectOption(name);
      await data.getByRole('button', { name: profileText.apply, exact: true }).click();
      await expect(match).toBeChecked();
      await data.locator('summary').filter({ hasText: batch.sqliteCompareFilter }).click();
      await summary.click();
      await expect(sqlite.getByLabel(sqliteFilters.filterEnabled(2), { exact: true })).not.toBeChecked();
      await expect(sqlite.getByLabel(sqliteFilters.filterValue(2), { exact: true })).toHaveValue('9223372036854775807');
    }
    await saveAndReopen('两侧命中键');
    const localEnabled = sqlite.getByLabel(sqliteFilters.filterEnabled(1), { exact: true });
    const remoteEnabled = server.getByLabel(enabledText.enabled(1), { exact: true });
    await localEnabled.uncheck();
    await remoteEnabled.uncheck();
    await saveAndReopen('暂停全部条件');
    await expect(match).toBeDisabled();
    await expect(data.getByText(batch.networkFiltersDisabled, { exact: true })).toBeVisible();
    await run.click();
    await expect(data.getByRole('status').filter({ hasText: mapping.keyLabel })).toContainText('左侧行数 2 · 右侧行数 2');
    await expect(data.getByText(compareText.matchedScope, { exact: true })).toHaveCount(0);
    await localEnabled.check();
    await remoteEnabled.check();
    await run.click();
    await expect(data.getByRole('status').filter({ hasText: mapping.keyLabel })).toContainText('相同 0 · 仅左侧 1 · 仅右侧 1 · 字段值不同 1');
    await expect(data.getByText(compareText.matchedScope, { exact: true })).toBeVisible();
    await row.check();
    await preview.click();
    await expect(data.getByRole('group', { name: sqliteDataSyncZh.preview, exact: true })).toContainText('main.swap_local');
    await expect(swap).toBeDisabled();
    await data.getByRole('button', { name: sqliteDataSyncZh.back, exact: true }).click();
    await swap.click();
    await expect(row).toHaveCount(0);
    await expect(preview).toHaveCount(0);
    await expect(match).toBeChecked();
    await expect(data.getByRole('checkbox', { name: mapping.key + ' id', exact: true })).toBeChecked();
    await expect(sqlite.getByLabel(sqliteFilters.filterColumn(1), { exact: true })).toHaveValue('local_flag');
    await expect(server.getByLabel(zh.table.text011)).toBeVisible();
    await run.click();
    await expect(row).toBeVisible();
    await expect(row).not.toBeChecked();
    await expect(preview).toBeDisabled();
    const report = await setDataCompareReportPath(application, info, '换向报告.json', reportText.defaultName);
    await data.getByRole('button', { name: reportText.save, exact: true }).click();
    await expect(data.getByText(reportText.saved(3), { exact: true })).toBeVisible();
    expect(dataCompareReportSchema.parse(JSON.parse(readFileSync(report, 'utf8')))).toMatchObject({
      source: { database: 'main', table: 'swap_local' }, target: { database, table: remoteTable },
      keyColumns: [{ source: 'id', target: 'ref' }], columns: [{ source: 'id', target: 'ref' }, { source: 'caption', target: 'label' }],
      filterScope: 'either-side', sqliteNetworkFilters: { sqliteSide: 'source', sqlite: { filters: [{ column: 'local_flag' }] },
        network: { rules: [{ column: 'remote_flag' }] } },
    });
    await row.check();
    await preview.click();
    const confirmation = pg ? database + '.' + remoteTable : '`' + database + '`.`swap_remote`';
    await data.getByLabel(sqliteDataSyncZh.confirm, { exact: true }).fill(confirmation);
    await data.getByRole('button', { name: sqliteDataSyncZh.apply, exact: true }).click();
    await expect(data.getByRole('status').filter({ hasText: /已确认.*提交/ }).first()).toBeVisible();
    const sql = 'SELECT label FROM swap_remote ORDER BY ref';
    expect(postgres ? (await postgres.query(sql)).rows : (await mysql!.query<RowDataPacket[]>(sql))[0])
      .toEqual([{ label: '本地' }, { label: '仅远程' }]);
    expect(local.prepare('SELECT caption FROM swap_local ORDER BY id').all()).toEqual([{ caption: '本地' }, { caption: '仅本地' }]);

    await data.getByRole('button', { name: batch.compareTableStructure, exact: true }).click();
    const fields = page.getByRole('dialog', { name: structureText.title, exact: true });
    const addition = fields.getByRole('checkbox', { name: structureText.addField('local_flag'), exact: true });
    await addition.check();
    await swap.click();
    await expect(fields.getByText('主键顺序 · ref → id', { exact: true })).toBeVisible();
    await expect(fields.getByRole('button', { name: structureText.openDraft, exact: true })).toBeDisabled();
    await fields.getByRole('button', { name: indexCompareText.open, exact: true }).click();
    const indexes = page.getByRole('dialog', { name: indexCompareText.title, exact: true });
    await indexes.getByRole('checkbox', { name: indexCompareText.selected('remote_order'), exact: true }).check();
    await swap.click();
    await expect(indexes.getByRole('row').filter({ hasText: 'remote_order' })).toContainText(indexCompareText.targetOnly);
    await expect(indexes.getByRole('checkbox', { name: indexCompareText.removal('remote_order'), exact: true })).not.toBeChecked();
    await expect(indexes.getByRole('button', { name: indexCompareText.preview, exact: true })).toBeDisabled();
    await indexes.getByRole('button', { name: indexCompareText.back, exact: true }).click();
    await expect(fields.getByText('主键顺序 · id → ref', { exact: true })).toBeVisible();
    await expect(addition).not.toBeChecked();
    await swap.click();
    await expect(fields.getByText('主键顺序 · ref → id', { exact: true })).toBeVisible();
    await fields.getByRole('button', { name: structureText.close, exact: true }).click();
    await expect(remoteKey).toBeChecked();
    await expect(match).toBeChecked();
    await run.click();
    await expect(data.getByRole('status').filter({ hasText: mapping.keyLabel })).toContainText('相同 1 · 仅左侧 1 · 仅右侧 1 · 字段值不同 0');
    await data.getByRole('button', { name: batch.returnToNetworkTables, exact: true }).click();
    await expect(data.getByLabel(batch.sqliteNetworkDirection, { exact: true })).toHaveValue('target');
    await data.getByRole('button', { name: batch.compareTableStructure, exact: true }).click();
    await swap.click();
    await fields.getByRole('button', { name: structureText.choose, exact: true }).click();
    await expect(data.getByLabel(batch.sqliteNetworkDirection, { exact: true })).toHaveValue('source');
    await expect(data.getByLabel(compareText.target + compareText.table, { exact: true })).toHaveValue(remoteTable);
  } finally {
    local.close();
    await postgres?.end();
    await mysql?.end();
  }
});

test('从网络普通表新建 SQLite 表，核对筛选、字段映射、来源复核与原子回滚', async ({}, info) => {
  const runtime = require('./desktop-fixture') as Runtime;
  const { page, application } = runtime.ownedDesktopResources(info);
  const { dialect, pg, database, config } = networkCase(info);
  const postgres = pg ? new Client({ ...config, connectionTimeoutMillis: 5000 }) : undefined;
  const mysql = pg ? undefined : await createConnection({ ...config, connectTimeout: 5000 });
  const query = (sql: string) => postgres ? postgres.query(sql) : mysql!.query(sql);
  const file = join(runtime.dataDir, '独占网络新表.sqlite');
  const target = new DatabaseSync(file);
  try { target.exec('CREATE TABLE seed(id INTEGER PRIMARY KEY); INSERT INTO seed VALUES(1)'); } finally { target.close(); }
  function read(sql: string) {
    const db = new DatabaseSync(file, { readOnly: true });
    try { return db.prepare(sql).all(); } finally { db.close(); }
  }
  const names = () => read("SELECT name FROM sqlite_schema WHERE type='table' ORDER BY name").map(row => row.name);
  try {
    await postgres?.connect();
    const shape = `(id BIGINT NOT NULL, memo VARCHAR(64), amount DECIMAL(30,12), payload ${pg ? 'BYTEA' : 'VARBINARY(16)'},
      measure DOUBLE PRECISION,picked INTEGER,doc JSON,doc_text VARCHAR(96))${pg ? '' : ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4'}`;
    await query('CREATE TABLE payloads' + shape);
    await query('CREATE TABLE duplicates' + shape);
    await query('CREATE TABLE empty_source' + shape);
    const seeds = Array.from({ length: 133 }, (_, index) => `(${9007199254740993n + BigInt(index)}, '来源 ${index + 1}',
      ${index === 0 ? '1234567890123456.123456789012' : 'NULL'},
      ${index === 0 ? pg ? "decode('00ff','hex')" : "X'00ff'" : 'NULL'}, ${(index + 1) / 2}, 1,
      ${index === 0 ? `'{"n":9007199254740993,"s":"😀"}'` : index === 1 ? "'null'" : 'NULL'},
      ${index === 0 ? "'null'" : 'NULL'})`);
    await query('INSERT INTO payloads VALUES ' + seeds.join(', ') + ", (1,'应排除',NULL,NULL,NULL,0,NULL,NULL)");
    await query("INSERT INTO duplicates VALUES (1,'第一行',NULL,NULL,1.5,1,NULL,NULL), (1,'第二行',NULL,NULL,2.5,1,NULL,NULL)");

    const { sourceId, targetName } = await bindNetworkCase(info, file);
    const connection = page.locator('.connection-node').filter({ has: page.locator('.connection-row .tree-label').filter({ hasText: targetName }) });
    await connection.locator('.connection-row .tree-label').filter({ hasText: targetName }).click();
    const main = connection.locator('.database-row').filter({ has: page.getByRole('button', { name: 'main', exact: true }) });
    const dialog = page.getByRole('dialog', { name: text.title, exact: true }), sourceText = pg ? postgresSqliteImportZh : mysqlSqliteImportZh;
    async function requestPreview(name: string, table: string, mode: 'data' | 'structure', jsonbColumn: string) {
      await (await sidebarMenuItem(main, { name: zh.sidebar.text017, exact: true })).click();
      await dialog.getByLabel(text.newTableSource, { exact: true }).selectOption(pg ? 'postgresql' : 'mysql');
      await dialog.getByLabel(text.copyMode, { exact: true }).selectOption(mode);
      await dialog.getByLabel(sourceText.source, { exact: true }).selectOption(sourceId);
      await dialog.getByLabel(sourceText.database, { exact: true }).selectOption(database);
      await dialog.getByLabel(sourceText.table, { exact: true }).selectOption(pg ? '"public"."' + table + '"' : table);
      await dialog.getByLabel(text.name, { exact: true }).fill(name);
      await dialog.getByLabel(text.databaseColumn('memo'), { exact: true }).fill('备注');
      await dialog.getByLabel(text.databasePrimary('id'), { exact: true }).check();
      await dialog.getByRole('checkbox', { name: 'picked', exact: true }).uncheck();
      await expect(dialog.getByLabel(text.databaseStorage('doc_text'), { exact: true })).toHaveValue('');
      await dialog.getByLabel(text.databaseStorage(jsonbColumn), { exact: true }).selectOption('jsonb');
      await expect(dialog.getByLabel(text.databaseStorage('payload'), { exact: true })).toHaveCount(0);
      if (mode === 'data') {
        await dialog.getByText(sourceText.filter, { exact: true }).click();
        await dialog.getByLabel(zh.table.text009, { exact: true }).selectOption('picked');
        await dialog.getByLabel(zh.table.filterOperatorLabel, { exact: true }).selectOption('=');
        await dialog.getByLabel(zh.table.text011, { exact: true }).fill('1');
        await dialog.getByRole('button', { name: zh.table.text013, exact: true }).click();
      }
      await dialog.getByRole('button', { name: text.preview, exact: true }).click();
    }
    async function preview(name: string, table: string, mode: 'data' | 'structure' = 'data') {
      await requestPreview(name, table, mode, 'doc');
      const expected = dialog.getByLabel(text.confirmation, { exact: true });
      const sql = dialog.getByLabel(text.sql, { exact: true }).locator('pre');
      const alert = dialog.getByRole('alert');
      await expect(sql.or(alert).first()).toBeVisible({ timeout: 20000 });
      if (!(await sql.isVisible())) throw Error(await alert.first().innerText());
      await expect(sql).toContainText('STRICT');
      await expect(sql).toContainText('"doc" "BLOB"');
      await expect(sql).toContainText('"doc_text" "TEXT"');
      if (mode === 'data') await expect(sql).toContainText('INSERT INTO');
      else await expect(sql).not.toContainText('INSERT INTO');
      await expected.fill('main.' + name);
    }
    async function apply() { await dialog.getByRole('button', { name: text.apply, exact: true }).click(); }
    async function expectCreated(name: string) {
      await expect.poll(async () => {
        const actual = names();
        const failure = dialog.getByRole('alert').or(dialog.getByRole('status').filter({ hasText: /未发送|未提交|回滚|未知/ })).first();
        if (!actual.includes(name) && await failure.isVisible()) throw Error(await failure.innerText());
        return actual;
      }, { timeout: 25000 }).toContain(name);
    }
    async function close(discard = false) {
      if (!await dialog.isVisible()) return;
      await dialog.getByRole('button', { name: text.close, exact: true }).click();
      if (discard) await dialog.getByRole('button', { name: text.discardClose, exact: true }).click();
      await expect(dialog).toBeHidden();
    }

    await requestPreview('invalid_json_copy', 'payloads', 'data', 'memo');
    await expect(dialog.getByRole('alert')).toContainText('字段「memo」，源值须为标准 JSON 文档', { timeout: 20000 });
    expect(names()).toEqual(['seed']);
    await close(true);

    await preview('complete_copy', 'payloads');
    const reviewAfter = dialog.getByRole('checkbox', { name: batch.reviewAfterCreation, exact: true });
    await expect(reviewAfter).not.toBeChecked();
    expect(names()).toEqual(['seed']);
    await apply();
    await expectCreated('complete_copy');
    const rows = read(`SELECT CAST(id AS TEXT) AS id, "备注" AS memo, amount, hex(payload) AS payload, typeof(measure) AS storage, measure,
      typeof(doc) AS doc_storage, json(doc) AS doc, typeof(doc_text) AS text_storage, doc_text FROM complete_copy ORDER BY id`);
    expect(rows).toHaveLength(133);
    expect(rows[0]).toEqual({ id: '9007199254740993', memo: '来源 1', amount: '1234567890123456.123456789012', payload: '00FF', storage: 'real', measure: 0.5,
      doc_storage: 'blob', doc: '{"n":9007199254740993,"s":"😀"}', text_storage: 'text', doc_text: 'null' });
    expect(rows[1]).toMatchObject({ id: '9007199254740994', storage: 'real', measure: 1, doc_storage: 'blob', doc: 'null' });
    expect(rows[2]).toMatchObject({ doc_storage: 'null', doc: null });
    expect(read("SELECT name FROM pragma_table_info('complete_copy')").map(row => row.name)).toEqual(['id', '备注', 'amount', 'payload', 'measure', 'doc', 'doc_text']);
    await dialog.getByRole('button', { name: batch.reviewCreated, exact: true }).click();
    await reviewCreatedTable(page, 'inbound', 133);
    await expect(dialog).toBeHidden();

    await preview('structure_copy', 'empty_source', 'structure');
    await expect(reviewAfter).toHaveCount(0);
    await apply();
    await expectCreated('structure_copy');
    expect(read('SELECT * FROM structure_copy')).toEqual([]);
    await close();

    await preview('empty_copy', 'empty_source');
    await reviewAfter.check();
    await apply();
    await expectCreated('empty_copy');
    expect(read('SELECT * FROM empty_copy')).toEqual([]);
    await reviewCreatedTable(page, 'inbound', 0);

    await preview('changed_copy', 'payloads');
    await query("UPDATE payloads SET memo='预览后变化' WHERE id=9007199254740993");
    await apply();
    await expect(dialog.getByText(/来源结构或记录已变化/)).toBeVisible({ timeout: 25000 });
    expect(names()).not.toContain('changed_copy');
    await close(true);

    await preview('duplicate_copy', 'duplicates');
    await reviewAfter.check();
    await apply();
    await expect(dialog.getByText(/整批事务已确认回滚/)).toBeVisible({ timeout: 25000 });
    await expect(page.getByRole('dialog', { name: batch.sqliteNetworkTitle, exact: true })).toHaveCount(0);
    expect(names()).not.toContain('duplicate_copy');
    await close(true);
    const comparison = await compareSqliteNetworkReceipt(page, 'complete_copy', [
      ['id', 'id'], ['memo', '备注'], ['amount', 'amount'], ['payload', 'payload'], ['measure', 'measure'],
    ], 'id');
    const report = await setDataCompareReportPath(application, info, '网络库迁入SQLite核对.json', reportText.defaultName);
    await comparison.getByRole('button', { name: reportText.save, exact: true }).click();
    await expect(comparison.getByRole('status').filter({ hasText: reportText.saved(2) })).toBeVisible();
    const audit = dataCompareReportSchema.parse(JSON.parse(readFileSync(report, 'utf8')));
    expect(audit).toMatchObject({ engine: 'sqlite-network', source: { database }, target: { database: 'main', table: 'complete_copy' },
      totals: { sourceRows: 134, targetRows: 133, equal: 132, differences: { 'source-only': 1, 'target-only': 0, different: 1 } },
      differences: expect.arrayContaining([{ kind: 'different', key: [{ type: 'integer', value: '9007199254740993' }],
        cells: [{ column: 1, source: '预览后变化', target: '来源 1' }] }]),
    });

    // 历史回执也可限制范围，按右侧键核对时不列出传输前被筛掉的来源记录。
    const receiptRange = comparison.getByLabel(batch.networkKeyRange, { exact: true });
    await receiptRange.selectOption({ label: batch.targetKeys });
    await comparison.getByRole('button', { name: compareText.run, exact: true }).click();
    await expect(comparison.getByRole('status').filter({ hasText: mapping.keyLabel }))
      .toContainText('左侧行数 133 · 右侧行数 133 · 相同 132 · 仅左侧 0 · 仅右侧 0 · 字段值不同 1');
    await expect(comparison.getByRole('button', { name: sqliteDataSyncZh.preview, exact: true })).toHaveCount(0);
    await receiptRange.selectOption('');

    // 两侧整表均超过读取门槛。按原生条件缩小范围后，同一字段配对可直接再用。
    for (let start = 1; start <= 10_001; start += 1000) {
      const rows = Array.from({ length: Math.min(1000, 10_002 - start) }, (_, index) => `(${-start - index},0)`);
      await query('INSERT INTO payloads (id,picked) VALUES ' + rows.join(','));
    }
    const more = new DatabaseSync(file);
    try {
      more.exec(`WITH RECURSIVE ids(value) AS (SELECT -1 UNION ALL SELECT value-1 FROM ids WHERE value > -10001)
        INSERT INTO complete_copy(id) SELECT value FROM ids`);
    } finally { more.close(); }

    // 从回执只筛 SQLite 一条大整数键，网络库须按键回查，不能整表读取或生成同步选择。
    await comparison.locator('summary').filter({ hasText: batch.sqliteCompareFilter }).click();
    const reviewFilter = comparison.getByRole('group', { name: batch.sqliteCompareFilter, exact: true });
    await reviewFilter.getByRole('button', { name: sqliteFilters.addFilter, exact: true }).click();
    await reviewFilter.getByLabel(sqliteFilters.filterColumn(1), { exact: true }).selectOption('id');
    await reviewFilter.getByLabel(sqliteFilters.filterKind(1), { exact: true }).selectOption('integer');
    await reviewFilter.getByLabel(sqliteFilters.filterValue(1), { exact: true }).fill('9007199254740993');
    await comparison.getByRole('checkbox', { name: batch.matchNetworkFilteredKeysReadOnly, exact: true }).check();
    await comparison.getByRole('button', { name: compareText.run, exact: true }).click();
    await expect(comparison.getByRole('status').filter({ hasText: mapping.keyLabel }))
      .toContainText('左侧行数 1 · 右侧行数 1 · 相同 0 · 仅左侧 0 · 仅右侧 0 · 字段值不同 1');
    await expect(comparison.getByText(compareText.matchedScope, { exact: true })).toBeVisible();
    await expect(comparison.getByRole('checkbox', { name: reportText.selection + ' INTEGER 9007199254740993', exact: true })).toBeVisible();
    await expect(comparison.getByRole('button', { name: sqliteDataSyncZh.preview, exact: true })).toHaveCount(0);
    await comparison.getByText(profileText.title, { exact: true }).click();
    await expect(comparison.getByText(profileText.receiptHint, { exact: true })).toBeVisible();
    await comparison.getByLabel(profileText.name, { exact: true }).fill('回执按键抽查');
    await comparison.getByRole('button', { name: profileText.add, exact: true }).click();
    await expect(comparison.getByText(profileText.saved, { exact: true })).toBeVisible();
    for (const name of [profileText.delete, profileText.update, profileText.swap, batch.openTransferDraft]) {
      await expect(comparison.getByRole('button', { name, exact: true })).toHaveCount(0);
    }

    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: batch.sqliteNetworkTitle, exact: true })).click();
    const direct = page.getByRole('dialog', { name: batch.sqliteNetworkTitle, exact: true });
    await direct.getByLabel(batch.sqliteNetworkDirection, { exact: true }).selectOption('target');
    await direct.getByLabel(compareText.source + compareText.connection, { exact: true }).selectOption(sourceId);
    await direct.getByLabel(compareText.source + '数据库', { exact: true }).selectOption(database);
    await direct.getByLabel(compareText.source + compareText.table, { exact: true }).selectOption(pg ? '"public"."payloads"' : 'payloads');
    await direct.getByLabel(compareText.target + compareText.connection, { exact: true }).selectOption('network-sqlite-create-target');
    await direct.getByLabel(compareText.target + compareText.table, { exact: true }).selectOption('complete_copy');
    await direct.getByLabel(batch.sqliteNetworkDirection, { exact: true }).selectOption('source');
    await expect(direct.getByLabel(compareText.source + compareText.table, { exact: true })).toHaveValue('complete_copy');
    await expect(direct.getByLabel(compareText.target + compareText.table, { exact: true })).toHaveValue(pg ? '"public"."payloads"' : 'payloads');
    await direct.getByRole('button', { name: batch.openNetworkComparison, exact: true }).click();
    for (const [source, target] of [['id', 'id'], ['备注', 'memo']]) {
      await direct.getByLabel(mapping.source, { exact: true }).selectOption(source);
      await direct.getByLabel(mapping.target, { exact: true }).selectOption(target);
      await direct.getByRole('button', { name: mapping.add, exact: true }).click();
    }
    const key = direct.getByRole('checkbox', { name: mapping.key + ' id', exact: true });
    await key.check();
    const run = direct.getByRole('button', { name: compareText.run, exact: true });
    await run.click();
    await expect(direct.getByRole('alert')).toContainText(/10000|10,000|预算|上限/);

    await direct.locator('summary').filter({ hasText: batch.sqliteCompareFilter }).click();
    const sqliteScope = direct.getByRole('group', { name: batch.sqliteCompareFilter, exact: true });
    await sqliteScope.getByRole('button', { name: sqliteFilters.addFilter, exact: true }).click();
    await sqliteScope.getByLabel(sqliteFilters.filterColumn(1), { exact: true }).selectOption('id');
    await sqliteScope.getByLabel(sqliteFilters.filterKind(1), { exact: true }).selectOption('integer');
    await sqliteScope.getByLabel(sqliteFilters.filterValue(1), { exact: true }).fill('9007199254740993');
    const remoteSummary = direct.locator('summary').filter({ hasText: batch.serverCompareFilter });
    await remoteSummary.click();
    const serverScope = remoteSummary.locator('..');
    for (const [column, operator, value] of [['picked', '=', '1'], ['id', '<=', '9007199254740994']]) {
      await serverScope.getByLabel(zh.table.text009).selectOption(column);
      await serverScope.getByLabel(zh.table.filterOperatorLabel).selectOption(operator);
      await serverScope.getByLabel(zh.table.text011).fill(value);
      await serverScope.getByRole('button', { name: zh.table.text013, exact: true }).click();
    }
    await expect(key).toBeChecked();
    await run.click();
    await expect(direct.getByRole('status').filter({ hasText: mapping.keyLabel })).toContainText('相同 0 · 仅左侧 0 · 仅右侧 1 · 字段值不同 1');
    await expect(direct.getByText(batch.networkCompareIndependent, { exact: true })).toBeVisible();
    await expect(direct.getByRole('button', { name: sqliteDataSyncZh.preview, exact: true })).toHaveCount(0);
    const filteredReport = await setDataCompareReportPath(application, info, '跨引擎筛选核对.json', reportText.defaultName);
    await direct.getByRole('button', { name: reportText.save, exact: true }).click();
    await expect(direct.getByRole('status').filter({ hasText: reportText.saved(2) })).toBeVisible();
    expect(dataCompareReportSchema.parse(JSON.parse(readFileSync(filteredReport, 'utf8')))).toMatchObject({
      engine: 'sqlite-network', filterScope: 'independent',
      source: { database: 'main', table: 'complete_copy' }, target: { database },
      sqliteNetworkFilters: { sqliteSide: 'source', sqlite: { mode: 'and', filters: [{ column: 'id', value: { kind: 'integer', value: '9007199254740993' } }] },
        network: { mode: 'all', rules: [{ column: 'picked', operator: '=', value: '1' }, { column: 'id', operator: '<=', value: '9007199254740994' }] } },
      totals: { sourceRows: 1, targetRows: 2, equal: 0, differences: { 'target-only': 1, different: 1 } },
    });

    await direct.getByText(profileText.title, { exact: true }).click();
    await direct.getByLabel(profileText.name, { exact: true }).fill('大整数记录抽查');
    await direct.getByRole('button', { name: profileText.add, exact: true }).click();
    await expect(direct.getByText(profileText.saved, { exact: true })).toBeVisible();
    await direct.getByRole('button', { name: batch.returnToNetworkTables, exact: true }).click();

    // 同一回执依次载入同向和反向方案，反向方案须翻转异名映射，原回执方向不可变。
    const history = await openSqliteNetworkReceipt(page, 'complete_copy');
    const historyStatus = history.getByRole('status').filter({ hasText: mapping.keyLabel });
    const historyRun = history.getByRole('button', { name: compareText.run, exact: true });
    async function applyReview(name: string) {
      await history.getByText(profileText.title, { exact: true }).click();
      await history.getByLabel(profileText.select, { exact: true }).selectOption(name);
      await history.getByRole('button', { name: profileText.apply, exact: true }).click();
    }
    await applyReview('回执按键抽查');
    await expect(history.getByRole('checkbox', { name: batch.matchNetworkFilteredKeysReadOnly, exact: true })).toBeChecked();
    await historyRun.click();
    await expect(historyStatus).toContainText('左侧行数 1 · 右侧行数 1');
    await history.getByRole('checkbox', { name: reportText.selection + ' INTEGER 9007199254740993', exact: true }).check();
    await query('ALTER TABLE payloads RENAME COLUMN picked TO receipt_pick');
    await applyReview('大整数记录抽查');
    await expect(history.getByRole('alert')).toContainText(profileText.staleFilter('网络库侧', 'picked'));
    await expect(historyStatus).toContainText('左侧行数 1 · 右侧行数 1');
    await history.getByLabel(profileText.replacement('网络库侧', 'picked'), { exact: true }).selectOption('receipt_pick');
    await history.getByRole('button', { name: profileText.applyRepair, exact: true }).click();
    await expect(historyStatus).toHaveCount(0);
    await expect(history.getByRole('checkbox', { name: batch.matchNetworkFilteredKeysReadOnly, exact: true })).not.toBeChecked();
    await historyRun.click();
    await expect(historyStatus).toContainText('左侧行数 2 · 右侧行数 1 · 相同 0 · 仅左侧 1 · 仅右侧 0 · 字段值不同 1');
    await expect(history.getByRole('checkbox', { name: reportText.selection + ' INTEGER 9007199254740993', exact: true })).not.toBeChecked();
    for (const name of [sqliteDataSyncZh.preview, profileText.swap, batch.openTransferDraft]) {
      await expect(history.getByRole('button', { name, exact: true })).toHaveCount(0);
    }
    const historyReport = await setDataCompareReportPath(application, info, '回执反向方案.json', reportText.defaultName);
    await history.getByRole('button', { name: reportText.save, exact: true }).click();
    await expect(history.getByRole('status').filter({ hasText: reportText.saved(2) })).toBeVisible();
    expect(dataCompareReportSchema.parse(JSON.parse(readFileSync(historyReport, 'utf8')))).toMatchObject({
      source: { database }, target: { database: 'main', table: 'complete_copy' },
      columns: [{ source: 'id', target: 'id' }, { source: 'memo', target: '备注' }],
      filterScope: 'independent', sqliteNetworkFilters: { sqliteSide: 'target',
        network: { rules: [{ column: 'receipt_pick' }, { column: 'id' }] } },
    });
    await query('ALTER TABLE payloads RENAME COLUMN receipt_pick TO picked');
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: batch.sqliteNetworkTitle, exact: true })).click();
    await direct.getByLabel(batch.sqliteNetworkDirection, { exact: true }).selectOption('target');
    await direct.getByText(profileText.title, { exact: true }).click();
    await direct.getByLabel(profileText.select, { exact: true }).selectOption('大整数记录抽查');
    await direct.getByRole('button', { name: profileText.apply, exact: true }).click();
    await expect(key).toBeChecked();
    await expect(direct.getByRole('status').filter({ hasText: mapping.keyLabel })).toHaveCount(0);

    await run.click();
    await expect(direct.getByRole('status').filter({ hasText: mapping.keyLabel })).toContainText('相同 0 · 仅左侧 0 · 仅右侧 1 · 字段值不同 1');

    // 筛选列虽未参与比较，消失后也不能载入旧方案并改变当前结果。
    await query('ALTER TABLE payloads RENAME COLUMN picked TO previous_pick');
    await direct.getByText(profileText.title, { exact: true }).click();
    await direct.getByLabel(profileText.select, { exact: true }).selectOption('大整数记录抽查');
    await direct.getByRole('button', { name: profileText.apply, exact: true }).click();
    await expect(direct.getByRole('alert')).toContainText(profileText.staleFilter('网络库侧', 'picked'));
    await expect(direct.getByRole('status').filter({ hasText: mapping.keyLabel })).toContainText('相同 0 · 仅左侧 0 · 仅右侧 1 · 字段值不同 1');
    const repair = direct.getByRole('button', { name: profileText.applyRepair, exact: true });
    const cancelRepair = direct.getByRole('button', { name: profileText.cancelRepair, exact: true });
    const pickField = direct.getByLabel(profileText.replacement('网络库侧', 'picked'), { exact: true });
    await expect(repair).toBeDisabled();
    await pickField.selectOption('previous_pick');
    await query('ALTER TABLE payloads RENAME COLUMN previous_pick TO current_pick');
    await repair.click();
    await expect(direct.getByRole('alert')).toContainText(profileText.columnsChanged);
    await cancelRepair.click();
    await expect(direct.getByRole('status').filter({ hasText: mapping.keyLabel })).toContainText('相同 0 · 仅左侧 0 · 仅右侧 1 · 字段值不同 1');
    await direct.getByRole('button', { name: profileText.apply, exact: true }).click();
    await pickField.selectOption('current_pick');
    await repair.click();
    await expect(repair).toHaveCount(0);
    await expect(key).toBeChecked();
    await expect(direct.getByRole('status').filter({ hasText: mapping.keyLabel })).toHaveCount(0);
    await run.click();
    await expect(direct.getByRole('status').filter({ hasText: mapping.keyLabel })).toContainText('相同 0 · 仅左侧 0 · 仅右侧 1 · 字段值不同 1');
    // 配对只改本次比较。再次应用原方案仍须选择，期间更改匹配键会使草稿过期。
    await direct.getByText(profileText.title, { exact: true }).click();
    await direct.getByLabel(profileText.select, { exact: true }).selectOption('大整数记录抽查');
    await direct.getByRole('button', { name: profileText.apply, exact: true }).click();
    await pickField.selectOption('current_pick');
    await key.uncheck();
    await expect(repair).toBeDisabled();
    await expect(direct.getByRole('alert')).toContainText(profileText.configurationChanged);
    await cancelRepair.click();
    await expect(key).not.toBeChecked();

    // 比较可打开另一个现有目标的传输草稿，只携带左侧条件和显式配对。
    await query(`CREATE TABLE draft_target(ref BIGINT PRIMARY KEY, label VARCHAR(64) NOT NULL,
      amount INTEGER NOT NULL DEFAULT 42, flag INTEGER NOT NULL DEFAULT 0)${pg ? '' : ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4'}`);
    const sql = `SELECT ${pg ? 'ref::text' : 'CAST(ref AS CHAR)'} AS ref,label,amount FROM draft_target ORDER BY ref`;
    const transferred = async () => postgres ? (await postgres.query(sql)).rows : (await mysql!.query<RowDataPacket[]>(sql))[0];
    await direct.getByRole('button', { name: batch.returnToNetworkTables, exact: true }).click();
    await direct.getByLabel(compareText.target + compareText.table, { exact: true }).selectOption(pg ? '"public"."draft_target"' : 'draft_target');
    await direct.getByRole('button', { name: batch.openNetworkComparison, exact: true }).click();
    for (const [source, target] of [['id', 'ref'], ['备注', 'label']]) {
      await direct.getByLabel(mapping.source, { exact: true }).selectOption(source);
      await direct.getByLabel(mapping.target, { exact: true }).selectOption(target);
      await direct.getByRole('button', { name: mapping.add, exact: true }).click();
    }
    await expect(direct.getByRole('button', { name: batch.openTransferDraft, exact: true })).toBeEnabled();
    await key.check();
    await direct.locator('summary').filter({ hasText: batch.sqliteCompareFilter }).click();
    await sqliteScope.getByRole('button', { name: sqliteFilters.addFilter, exact: true }).click();
    await sqliteScope.getByLabel(sqliteFilters.filterColumn(1), { exact: true }).selectOption('id');
    await sqliteScope.getByLabel(sqliteFilters.filterKind(1), { exact: true }).selectOption('integer');
    await sqliteScope.getByLabel(sqliteFilters.filterValue(1), { exact: true }).fill('9007199254740993');
    await direct.locator('summary').filter({ hasText: batch.serverCompareFilter }).click();
    await serverScope.getByLabel(zh.table.text009).selectOption('flag');
    await serverScope.getByLabel(zh.table.filterOperatorLabel).selectOption('=');
    await serverScope.getByLabel(zh.table.text011).fill('123');
    await serverScope.getByRole('button', { name: zh.table.text013, exact: true }).click();
    await direct.getByRole('button', { name: batch.openTransferDraft, exact: true }).click();
    // 已有表按传输方向取来源键。只读核对不继承父比较页另一侧的筛选，也不开放写入。
    async function verifyExisting(rows: number, side: 'network' | 'sqlite') {
      await expect(direct.getByText(batch.existingSummary(rows, rows, 2), { exact: true })).toBeVisible();
      await expect(direct.getByLabel(batch.networkKeyRange, { exact: true })).toHaveValue(side);
      await expect(direct.getByRole('checkbox', { name: mapping.key + (side === 'sqlite' ? ' id' : ' ref'), exact: true })).toBeChecked();
      await direct.getByRole('button', { name: compareText.run, exact: true }).click();
      await expect(direct.getByRole('status').filter({ hasText: mapping.keyLabel }))
        .toContainText(`左侧行数 ${rows} · 右侧行数 ${rows} · 相同 ${rows} · 仅左侧 0 · 仅右侧 0 · 字段值不同 0`);
      for (const name of [sqliteDataSyncZh.preview, profileText.swap, batch.openTransferDraft]) {
        await expect(direct.getByRole('button', { name, exact: true })).toHaveCount(0);
      }
      await direct.getByRole('button', { name: batch.finishCreationReview, exact: true }).click();
      await expect(direct.getByRole('button', { name: batch.openTransferDraft, exact: true })).toBeEnabled();
    }
    const draft = page.getByRole('dialog', { name: mysqlTransfer.entry, exact: true });
    await expect(draft.getByLabel(pg ? pgTransfer.table : mysqlTransfer.sourceTable, { exact: true })).toHaveValue('complete_copy');
    if (!pg) {
      await expect(draft.getByLabel(mysqlTransfer.field('label'), { exact: true })).toHaveValue('备注');
      await expect(draft.getByLabel(mysqlTransfer.field('amount'), { exact: true })).toHaveValue('');
    }
    expect(await transferred()).toEqual([]);
    await draft.getByRole('button', { name: pg ? pgTransfer.preview : mysqlTransfer.preview, exact: true }).click();
    if (pg) await expect(draft.getByText(pgImport.records(1), { exact: false })).toBeVisible();
    else await expect(draft.getByText(mysqlTransfer.previewed(1), { exact: true })).toBeVisible();
    expect(await transferred()).toEqual([]);
    const reviewChoice = draft.getByRole('checkbox', { name: batch.reviewAfterCreation, exact: true });
    await expect(reviewChoice).not.toBeChecked();
    await reviewChoice.check();
    await draft.getByRole('button', { name: pg ? pgImport.confirm : mysqlTransfer.apply, exact: true }).click();
    await expect.poll(transferred).toEqual([{ ref: '9007199254740993', label: '来源 1', amount: 42 }]);
    await verifyExisting(1, 'sqlite');
    await expect(key).toBeChecked();
    await expect(direct.getByRole('status').filter({ hasText: mapping.keyLabel })).toHaveCount(0);

    // 反向草稿沿用左侧 AND/OR 树，未配对的同名字段使用目标默认值。
    await query('UPDATE draft_target SET flag=1');
    await query(`INSERT INTO draft_target (ref,label,amount,flag) VALUES
      (${9007199254740994n}, '另一条组内记录', 17, 1), (${9007199254740995n}, '组外记录', 18, 1), (1, '停用范围', 19, 0)`);
    const reverseTarget = new DatabaseSync(file);
    try {
      reverseTarget.exec(`CREATE TABLE reverse_target(id INTEGER PRIMARY KEY, "备注" TEXT NOT NULL,
        amount INTEGER NOT NULL DEFAULT 73); INSERT INTO reverse_target(id,"备注") VALUES (-1,'目标原记录')`);
    } finally { reverseTarget.close(); }
    const imported = () => read('SELECT CAST(id AS TEXT) AS id, "备注" AS label, amount FROM reverse_target ORDER BY id');
    const sentinel = { id: '-1', label: '目标原记录', amount: 73 };
    await direct.getByRole('button', { name: batch.returnToNetworkTables, exact: true }).click();
    await direct.getByLabel(batch.sqliteNetworkDirection, { exact: true }).selectOption('target');
    await direct.getByLabel(compareText.target + compareText.table, { exact: true }).selectOption('reverse_target');
    await direct.getByRole('button', { name: batch.openNetworkComparison, exact: true }).click();
    for (const [source, target] of [['ref', 'id'], ['label', '备注']]) {
      await direct.getByLabel(mapping.source, { exact: true }).selectOption(source);
      await direct.getByLabel(mapping.target, { exact: true }).selectOption(target);
      await direct.getByRole('button', { name: mapping.add, exact: true }).click();
    }
    await direct.locator('summary').filter({ hasText: batch.sqliteCompareFilter }).click();
    await sqliteScope.getByRole('button', { name: sqliteFilters.addFilter, exact: true }).click();
    await sqliteScope.getByLabel(sqliteFilters.filterColumn(1), { exact: true }).selectOption('备注');
    await sqliteScope.getByLabel(sqliteFilters.filterKind(1), { exact: true }).selectOption('text');
    await sqliteScope.getByLabel(sqliteFilters.filterValue(1), { exact: true }).fill('目标原记录');
    await direct.locator('summary').filter({ hasText: batch.serverCompareFilter }).click();
    for (const [column, value] of [['flag', '1'], ['ref', '9007199254740993'], ['ref', '9007199254740994']]) {
      await serverScope.getByLabel(zh.table.text009).selectOption(column);
      await serverScope.getByLabel(zh.table.filterOperatorLabel).selectOption('=');
      await serverScope.getByLabel(zh.table.text011).fill(value);
      await serverScope.getByRole('button', { name: zh.table.text013, exact: true }).click();
    }
    await serverScope.getByRole('button', { name: groups.open, exact: true }).click();
    const grouping = serverScope.getByRole('region', { name: groups.title, exact: true });
    await grouping.getByRole('button', { name: groups.addGroup(), exact: true }).click();
    for (const index of [2, 3]) await grouping.getByLabel(groups.destination(index), { exact: true }).selectOption({ label: groups.group('1') });
    await grouping.getByRole('button', { name: groups.apply, exact: true }).click();
    await direct.getByRole('button', { name: batch.openTransferDraft, exact: true }).click();
    const fromNetwork = pg ? postgresSqliteImportZh : mysqlSqliteImportZh;
    const intoSqlite = page.getByRole('dialog', { name: fromNetwork.title, exact: true });
    await expect(intoSqlite.getByLabel(fromNetwork.table, { exact: true })).toHaveValue(pg ? '"public"."draft_target"' : 'draft_target');
    await intoSqlite.getByText(fromNetwork.filter, { exact: true }).click();
    await expect(intoSqlite.getByLabel(groups.structure, { exact: true })).toContainText('条件1 且 (条件2 或 条件3)');
    await intoSqlite.getByRole('button', { name: fromNetwork.inspect, exact: true }).click();
    await expect(intoSqlite.getByText(fromNetwork.records(2))).toBeVisible();
    expect(imported()).toEqual([sentinel]);
    await intoSqlite.getByRole('button', { name: sqliteImport.preview, exact: true }).click();
    await intoSqlite.getByLabel(sqliteImport.confirmation, { exact: true }).fill('main.reverse_target');
    expect(imported()).toEqual([sentinel]);
    const reviewIncoming = intoSqlite.getByRole('checkbox', { name: batch.reviewAfterCreation, exact: true });
    await expect(reviewIncoming).not.toBeChecked();
    if (pg) await reviewIncoming.check();
    await intoSqlite.getByRole('button', { name: sqliteImport.apply, exact: true }).click();
    if (!pg) {
      await expect(intoSqlite.getByText(sqliteImport.committed(2), { exact: true })).toBeVisible();
      await intoSqlite.getByRole('button', { name: batch.reviewExisting, exact: true }).click();
    }
    await verifyExisting(2, 'network');
    expect(imported()).toEqual([sentinel, { id: '9007199254740993', label: '来源 1', amount: 73 },
      { id: '9007199254740994', label: '另一条组内记录', amount: 73 }]);
    const refKey = direct.getByRole('checkbox', { name: mapping.key + ' ref', exact: true });
    await expect(refKey).not.toBeChecked();
    await refKey.check();
    await direct.getByText(profileText.title, { exact: true }).click();
    await direct.getByLabel(profileText.name, { exact: true }).fill('改名前核对');
    await direct.getByRole('button', { name: profileText.add, exact: true }).click();
    await expect(direct.getByText(profileText.saved, { exact: true })).toBeVisible();

    // 从同一表对带入异名字段，补列预览与来源复核均不改写目标文件。
    await query('ALTER TABLE draft_target ADD COLUMN spare VARCHAR(40)');
    const hexDefault = pg ? "'\\x00ff80'::bytea" : dialect === 'mysql' ? "(X'00FF80')" : "X'00FF80'";
    const stringDefault = dialect === 'mysql' ? "('预设''文字')" : "'预设''文字'";
    await query(`ALTER TABLE draft_target
      ADD COLUMN preset_count BIGINT NOT NULL DEFAULT -9223372036854775808,
      ADD COLUMN preset_decimal DECIMAL(30,12) DEFAULT 1234567890123456.123456789012,
      ADD COLUMN preset_real ${pg ? 'REAL' : 'FLOAT'} DEFAULT 0.1,
      ADD COLUMN preset_whole ${pg ? 'REAL' : 'FLOAT'} DEFAULT 2,
      ADD COLUMN preset_bytes ${pg ? 'BYTEA' : 'BLOB'} DEFAULT ${hexDefault},
      ADD COLUMN preset_text TEXT NOT NULL DEFAULT ${stringDefault},
      ADD COLUMN dynamic_default TIMESTAMP DEFAULT CURRENT_TIMESTAMP`);
    await direct.getByRole('button', { name: batch.compareTableStructure, exact: true }).click();
    const structure = page.getByRole('dialog', { name: structureText.title, exact: true });
    await expect(structure.getByText('主键顺序 · ref → id', { exact: true })).toBeVisible();
    await expect(structure.getByRole('row').filter({ hasText: 'label ·' })).toContainText('备注 · TEXT');
    const reportPath = await setDataCompareReportPath(application, info, '跨库结构报告.json', structureReport.defaultName, structureReport.save);
    await structure.getByRole('button', { name: structureReport.save, exact: true }).click();
    await expect.poll(() => {
      try { return structureCompareReportSchema.parse(JSON.parse(readFileSync(reportPath, 'utf8'))); } catch { return undefined; }
    }).toMatchObject({ engine: 'sqlite-network', sqliteNetwork: { sqliteSide: 'target', networkDialect: dialect },
      differences: expect.arrayContaining([expect.objectContaining({ name: 'spare', status: 'added' })]) });
    const addToSqlite = (name: string) => structure.getByRole('checkbox', { name: structureText.addField(name), exact: true });
    const columns = page.getByRole('dialog', { name: columnText.title, exact: true });
    const carrier = () => read("SELECT type, [notnull] AS required FROM pragma_table_info('reverse_target') WHERE name = 'spare'");
    const prior = imported();
    async function previewSpare() {
      for (const name of ['spare', 'preset_count', 'preset_decimal', 'preset_real', 'preset_whole', 'preset_bytes', 'preset_text'])
        await addToSqlite(name).check();
      await expect(addToSqlite('dynamic_default')).toHaveCount(0);
      await structure.getByRole('button', { name: structureText.openDraft, exact: true }).click();
      await columns.getByRole('button', { name: columnText.preview, exact: true }).click();
      await expect(columns.getByText(/ADD COLUMN .*spare.*TEXT/)).toBeVisible();
      await expect(columns.getByText(/ADD COLUMN .*preset_count.*NOT NULL DEFAULT -9223372036854775808/)).toBeVisible();
      await columns.getByLabel(columnText.confirmation, { exact: true }).fill('main.reverse_target');
      expect(carrier()).toEqual([]);
    }
    await previewSpare();
    await query('ALTER TABLE draft_target ALTER COLUMN preset_decimal SET DEFAULT 0.500000000000');
    const applyColumns = columns.getByRole('button', { name: columnText.apply, exact: true });
    await applyColumns.click();
    await expect(columns.getByText(structureText.sourceChanged, { exact: false })).toBeVisible();
    expect(carrier()).toEqual([]);
    await columns.getByRole('button', { name: columnText.close, exact: true }).click();
    await columns.getByRole('button', { name: columnText.discardClose, exact: true }).click();
    await previewSpare();
    await applyColumns.click();
    await expect(columns.getByText(columnText.committed, { exact: true })).toBeVisible();
    expect(carrier()).toEqual([{ type: 'TEXT', required: 0 }]);
    expect(imported()).toEqual(prior);
    expect(read('SELECT COUNT(*) AS count FROM reverse_target WHERE spare IS NOT NULL')).toEqual([{ count: 0 }]);
    const defaultProjection = `SELECT DISTINCT CAST(preset_count AS TEXT) AS count_text, preset_decimal AS decimal_text,
      preset_real AS amount, typeof(preset_real) AS storage, preset_whole AS whole_amount, typeof(preset_whole) AS whole_storage,
      hex(preset_bytes) AS bytes, preset_text AS label FROM reverse_target`;
    const sqliteDefaults = [{ count_text: '-9223372036854775808', decimal_text: '0.500000000000',
      amount: Math.fround(0.1), storage: 'real', whole_amount: 2, whole_storage: 'real', bytes: '00FF80', label: "预设'文字" }];
    expect(read(defaultProjection)).toEqual(sqliteDefaults);
    // 验证后续省略字段的记录也取得相同默认值，再删除验证用的临时行。
    writeLocal(`INSERT INTO reverse_target(id,"备注",amount) VALUES (10,'新增默认值核对',0)`);
    expect(read(defaultProjection + ' WHERE id=10')).toEqual(sqliteDefaults);
    writeLocal('DELETE FROM reverse_target WHERE id=10');

    if (pg) {
      await query("ALTER TABLE draft_target ALTER COLUMN label DROP NOT NULL, ALTER COLUMN label SET DEFAULT '同步备注'");
    } else {
      await query("ALTER TABLE draft_target MODIFY COLUMN label VARCHAR(64) NULL DEFAULT '同步备注'");
    }
    await query("UPDATE draft_target SET spare='来源已填'");
    await query(pg ? 'ALTER TABLE draft_target ALTER COLUMN spare SET NOT NULL' : 'ALTER TABLE draft_target MODIFY COLUMN spare VARCHAR(40) NOT NULL');
    await query('ALTER TABLE draft_target ALTER COLUMN preset_decimal DROP DEFAULT');
    await query('ALTER TABLE draft_target ADD COLUMN sync_added INTEGER NOT NULL DEFAULT 91');
    await query(`ALTER TABLE draft_target ADD COLUMN exact_number BIGINT NOT NULL DEFAULT 9007199254740993,
      ADD COLUMN unsafe_number INTEGER, ADD COLUMN type_only INTEGER NOT NULL DEFAULT 200,
      ADD COLUMN nullable_only INTEGER NOT NULL DEFAULT 31`);
    writeLocal(`CREATE INDEX reverse_target_amount ON reverse_target(amount);
      ALTER TABLE reverse_target ADD COLUMN exact_number TEXT DEFAULT '9007199254740995';
      ALTER TABLE reverse_target ADD COLUMN unsafe_number TEXT DEFAULT '0012';
      ALTER TABLE reverse_target ADD COLUMN legacy_number INT DEFAULT 19;
      ALTER TABLE reverse_target ADD COLUMN nullable_only INTEGER DEFAULT 12`);
    const keptIndexes = () => read("SELECT name, sql FROM sqlite_schema WHERE type='index' AND tbl_name='reverse_target'");
    const previousIndexes = keptIndexes();
    await columns.getByRole('button', { name: columnText.close, exact: true }).click();
    const rebuild = page.getByRole('dialog', { name: rebuildText.title, exact: true });
    const rebuildSql = rebuild.getByLabel(rebuildText.previewTitle, { exact: true });
    const rebuildApply = rebuild.getByRole('button', { name: rebuildText.apply, exact: true });
    const change = (name: string, kind: 'type' | 'nullable' | 'default' | 'rename') =>
      structure.getByRole('checkbox', { name: structureText.changeField(name, kind), exact: true });
    await structure.locator('summary').filter({ hasText: mapping.title }).click();
    await structure.getByLabel(mapping.source, { exact: true }).selectOption('type_only');
    await structure.getByLabel(mapping.target, { exact: true }).selectOption('legacy_number');
    await structure.getByRole('button', { name: mapping.add, exact: true }).click();
    async function previewRebuild(defaultAmount: number, failure?: 'null' | 'loss') {
      await expect(structure.getByRole('row').filter({ hasText: 'amount ·' })).toContainText(structureText.defaultValue);
      await expect(structure.getByRole('row').filter({ hasText: 'preset_bytes ·' })).toContainText(structureText.same);
      for (const name of ['amount', '备注', 'preset_decimal']) await change(name, 'default').check();
      await change('备注', 'nullable').check();
      if (failure === 'null') await change('spare', 'nullable').check();
      if (failure === 'loss') await change('unsafe_number', 'type').check();
      await expect(change('exact_number', 'default')).toBeDisabled();
      await change('exact_number', 'type').check();
      await change('exact_number', 'default').check();
      await change('legacy_number', 'type').check();
      await expect(change('legacy_number', 'rename')).not.toBeChecked();
      await change('legacy_number', 'rename').check();
      await change('nullable_only', 'nullable').check();
      await addToSqlite('sync_added').check();
      await structure.getByRole('button', { name: structureText.openRebuildDraft, exact: true }).click();
      await rebuild.getByRole('button', { name: rebuildText.preview, exact: true }).click();
      await expect(rebuildSql).toContainText('DEFAULT ' + defaultAmount);
      await expect(rebuildSql).toContainText("DEFAULT '同步备注'");
      await expect(rebuildSql).toContainText('DEFAULT 91');
      await expect(rebuildSql).toContainText('DEFAULT 9007199254740993');
      await expect(rebuildSql).toContainText('RENAME COLUMN "legacy_number" TO "type_only"');
      for (const label of [...Object.values(rebuildText.riskLabels), rebuildText.notNullRisk])
        await rebuild.getByRole('checkbox', { name: label, exact: true }).check();
      await rebuild.getByLabel(rebuildText.confirmation, { exact: true }).fill('main.reverse_target');
      await expect(rebuildApply).toBeDisabled();
      await rebuild.getByRole('checkbox', { name: structureText.confirmRename, exact: true }).check();
    }
    await previewRebuild(42);
    await query('ALTER TABLE draft_target ALTER COLUMN amount SET DEFAULT 84');
    await rebuildApply.click();
    await expect(rebuild.getByRole('alert')).toContainText(structureText.sourceChanged);
    expect(read("SELECT name FROM pragma_table_info('reverse_target') WHERE name='sync_added'")).toEqual([]);
    expect(imported()).toEqual(prior);
    await rebuild.getByRole('button', { name: rebuildText.close, exact: true }).click();
    await rebuild.getByRole('button', { name: rebuildText.discardClose, exact: true }).click();

    // 来源要求非空而旧 SQLite 行实际为 NULL 时，补列及其它属性应一起回滚。
    await previewRebuild(84, 'null');
    await rebuildApply.click();
    await expect(rebuild.getByText(rebuildFactText.phases['rolled-back'], { exact: true })).toBeVisible();
    expect(read("SELECT name FROM pragma_table_info('reverse_target') WHERE name='sync_added'")).toEqual([]);
    expect(read('SELECT COUNT(*) AS count FROM reverse_target WHERE spare IS NOT NULL')).toEqual([{ count: 0 }]);
    expect(imported()).toEqual(prior);
    await rebuild.getByRole('button', { name: rebuildText.close, exact: true }).click();
    await rebuild.getByRole('button', { name: rebuildText.discardClose, exact: true }).click();

    // TEXT 的前导零不能在改为 INTEGER 时被吞掉，连同补列及其他字段变更整批回滚。
    await previewRebuild(84, 'loss');
    await rebuildApply.click();
    await expect(rebuild.getByText(rebuildFactText.phases['rolled-back'], { exact: true })).toBeVisible();
    expect(read("SELECT name FROM pragma_table_info('reverse_target') WHERE name='sync_added'")).toEqual([]);
    expect(read('SELECT DISTINCT unsafe_number, exact_number FROM reverse_target'))
      .toEqual([{ unsafe_number: '0012', exact_number: '9007199254740995' }]);
    expect(read('SELECT DISTINCT legacy_number FROM reverse_target')).toEqual([{ legacy_number: 19 }]);
    await rebuild.getByRole('button', { name: rebuildText.close, exact: true }).click();
    await rebuild.getByRole('button', { name: rebuildText.discardClose, exact: true }).click();

    await previewRebuild(84);
    await rebuildApply.click();
    await expect(rebuild.getByRole('status').filter({ hasText: rebuildText.committed })).toBeVisible();
    expect(imported()).toEqual(prior);
    expect(read(defaultProjection)).toEqual(sqliteDefaults);
    expect(read('SELECT DISTINCT sync_added FROM reverse_target')).toEqual([{ sync_added: 91 }]);
    expect(keptIndexes()).toEqual(previousIndexes);
    expect(read(`SELECT name, type, [notnull] AS required, dflt_value FROM pragma_table_info('reverse_target')
      WHERE name IN ('exact_number','type_only','nullable_only') ORDER BY cid`)).toEqual([
      { name: 'exact_number', type: 'INTEGER', required: 0, dflt_value: '9007199254740993' },
      { name: 'type_only', type: 'INTEGER', required: 0, dflt_value: '19' },
      { name: 'nullable_only', type: 'INTEGER', required: 1, dflt_value: '12' },
    ]);
    expect(read('SELECT DISTINCT typeof(exact_number) AS storage, CAST(exact_number AS TEXT) AS n FROM reverse_target'))
      .toEqual([{ storage: 'integer', n: '9007199254740995' }]);
    expect(read(`SELECT [notnull] AS required FROM pragma_table_info('reverse_target') WHERE name='备注'`)).toEqual([{ required: 0 }]);
    writeLocal('INSERT INTO reverse_target(id) VALUES (10)');
    expect(read('SELECT CAST(exact_number AS TEXT) AS n FROM reverse_target WHERE id=10')).toEqual([{ n: '9007199254740993' }]);
    expect(read(`SELECT "备注" AS label, amount, preset_decimal AS decimal_text, sync_added FROM reverse_target WHERE id=10`))
      .toEqual([{ label: '同步备注', amount: 84, decimal_text: null, sync_added: 91 }]);
    writeLocal('DELETE FROM reverse_target WHERE id=10');
    await rebuild.getByRole('button', { name: rebuildText.close, exact: true }).click();
    await expect(change('amount', 'default')).toHaveCount(0);
    await expect(change('exact_number', 'type')).toHaveCount(0);
    await expect(change('exact_number', 'nullable')).toBeEnabled();
    await expect(change('type_only', 'default')).toBeEnabled();

    // 同批同步普通索引和显式唯一索引，保留唯一性不同及带专有语义的目标定义。
    await query('CREATE INDEX compare_order ON draft_target(label, amount DESC)');
    await query('CREATE INDEX compare_replace ON draft_target(label)');
    await query('CREATE INDEX compare_protected ON draft_target(amount)');
    await query(pg ? 'CREATE INDEX compare_special ON draft_target(label) WHERE amount > 0'
      : 'CREATE INDEX compare_special ON draft_target(label(4))');
    await query('CREATE UNIQUE INDEX compare_unique_add ON draft_target(label DESC)');
    await query('CREATE UNIQUE INDEX compare_unique_replace ON draft_target(label, amount DESC)');
    await query(pg ? 'CREATE UNIQUE INDEX compare_unique_special ON draft_target(ref,label) NULLS NOT DISTINCT'
      : 'CREATE UNIQUE INDEX compare_unique_special ON draft_target(ref,label(4))');
    const primaryIndexName = pg ? 'draft_target_pkey' : 'PRIMARY';
    writeLocal(`CREATE INDEX compare_replace ON reverse_target(amount);
      CREATE UNIQUE INDEX compare_protected ON reverse_target(id);
      CREATE UNIQUE INDEX compare_unique_replace ON reverse_target(id, amount);
      CREATE UNIQUE INDEX reverse_target_unique ON reverse_target(id DESC);
      CREATE INDEX reverse_target_keep ON reverse_target("备注", id);
      CREATE INDEX "${primaryIndexName}" ON reverse_target(amount DESC)`);
    const originalIndexes = keptIndexes();
    await structure.getByRole('button', { name: indexCompareText.open, exact: true }).click();
    const indexCompare = page.getByRole('dialog', { name: indexCompareText.title, exact: true });
    const indexDraft = page.getByRole('dialog', { name: indexText.title, exact: true });
    const indexApply = indexDraft.getByRole('button', { name: indexText.apply, exact: true });
    const chooseIndex = (name: string) => indexCompare.getByRole('checkbox', { name: indexCompareText.selected(name), exact: true });
    const removeIndex = (name: string) => indexCompare.getByRole('checkbox', { name: indexCompareText.removal(name), exact: true });
    const indexReport = await setDataCompareReportPath(application, info, '跨库索引报告.json', structureReport.defaultName, structureReport.save);
    await indexCompare.getByRole('button', { name: structureReport.save, exact: true }).click();
    await expect.poll(() => {
      try { return structureCompareReportSchema.parse(JSON.parse(readFileSync(indexReport, 'utf8'))); } catch { return undefined; }
    }).toMatchObject({ engine: 'sqlite-network', scope: 'indexes', sqliteNetwork: { sqliteSide: 'target', networkDialect: dialect },
      differences: expect.arrayContaining([expect.objectContaining({ name: 'compare_replace', status: 'changed' }),
        expect.objectContaining({ name: 'compare_protected', status: 'unknown' })]) });
    async function previewIndexes() {
      await expect(indexCompare.getByRole('row').filter({ hasText: 'compare_special' })).toContainText(indexCompareText.manual);
      await expect(indexCompare.getByRole('row').filter({ hasText: 'compare_protected' })).toContainText(indexCompareText.manual);
      for (const name of ['compare_special', 'compare_unique_special', 'compare_protected']) await expect(chooseIndex(name)).toHaveCount(0);
      for (const name of [primaryIndexName, 'reverse_target_unique']) await expect(removeIndex(name)).toHaveCount(0);
      for (const name of ['compare_order', 'compare_replace', 'compare_unique_add', 'compare_unique_replace']) await chooseIndex(name).check();
      await removeIndex('reverse_target_amount').check();
      await indexCompare.getByRole('button', { name: indexCompareText.preview, exact: true }).click();
      await indexDraft.getByRole('button', { name: indexText.preview, exact: true }).click();
      const sql = indexDraft.getByLabel(indexText.previewTitle, { exact: true });
      await expect(sql).toContainText('DROP INDEX main."compare_replace"');
      await expect(sql).toContainText('DROP INDEX main."reverse_target_amount"');
      await expect(sql).not.toContainText('reverse_target_keep');
      await expect(sql).toContainText(/"备注"(?: ASC)?, "amount" DESC/);
      await expect(sql).toContainText('CREATE UNIQUE INDEX main."compare_unique_add"');
      await indexDraft.getByLabel(indexText.confirmation, { exact: true }).fill('main.reverse_target');
      await expect(indexApply).toBeDisabled();
      await indexDraft.getByRole('checkbox', { name: indexCompareText.confirmUnique, exact: true }).check();
      await expect(indexApply).toBeDisabled();
      await indexDraft.getByRole('checkbox', { name: indexCompareText.confirmRemoval, exact: true }).check();
      expect(keptIndexes()).toEqual(originalIndexes);
    }
    await previewIndexes();
    await query('CREATE INDEX reverse_target_amount ON draft_target(amount)');
    await indexApply.click();
    await expect(indexDraft.getByRole('alert')).toContainText(indexCompareText.sourceChanged);
    expect(keptIndexes()).toEqual(originalIndexes);
    await query(pg ? 'DROP INDEX reverse_target_amount' : 'DROP INDEX reverse_target_amount ON draft_target');
    await indexDraft.getByRole('button', { name: indexText.close, exact: true }).click();
    await indexDraft.getByRole('button', { name: indexText.discardClose, exact: true }).click();
    writeLocal(`INSERT INTO reverse_target(id,"备注") VALUES (77,'来源 1')`);
    await previewIndexes();
    await indexApply.click();
    await expect(indexDraft.getByText(/SQLite原生索引约束拒绝本批修改.*已确认回滚/).first()).toBeVisible();
    expect(keptIndexes()).toEqual(originalIndexes);
    expect(imported().find(row => row.id === '77')?.label).toBe('来源 1');
    await indexDraft.getByRole('button', { name: indexText.close, exact: true }).click();
    await indexDraft.getByRole('button', { name: indexText.discardClose, exact: true }).click();
    writeLocal('DELETE FROM reverse_target WHERE id=77');
    await previewIndexes();
    await indexApply.click();
    await expect(indexDraft.getByText(indexText.committed, { exact: true })).toBeVisible();
    expect(read("SELECT name, [desc] AS descending FROM pragma_index_xinfo('compare_order') WHERE [key] = 1 ORDER BY seqno"))
      .toEqual([{ name: '备注', descending: 0 }, { name: 'amount', descending: 1 }]);
    expect(read("SELECT name FROM pragma_index_xinfo('compare_replace') WHERE [key] = 1")).toEqual([{ name: '备注' }]);
    expect(read(`SELECT name, [unique] AS unique_index FROM pragma_index_list('reverse_target')
      WHERE name IN ('compare_unique_add','compare_unique_replace') ORDER BY name`))
      .toEqual([{ name: 'compare_unique_add', unique_index: 1 }, { name: 'compare_unique_replace', unique_index: 1 }]);
    expect(read("SELECT name FROM pragma_index_xinfo('compare_unique_replace') WHERE [key] = 1 ORDER BY seqno"))
      .toEqual([{ name: '备注' }, { name: 'amount' }]);
    expect(keptIndexes().filter(row => !['compare_replace', 'compare_order', 'compare_unique_add', 'compare_unique_replace'].includes(String(row.name))))
      .toEqual(originalIndexes.filter(row => !['compare_replace', 'compare_unique_replace', 'reverse_target_amount'].includes(String(row.name))));
    expect(imported()).toEqual(prior);
    await indexDraft.getByRole('button', { name: indexText.close, exact: true }).click();
    await expect(indexCompare.getByRole('row').filter({ hasText: 'compare_order' })).toContainText(indexCompareText.same);
    await indexCompare.getByRole('button', { name: indexCompareText.back, exact: true }).click();
    // 单独改名走原生 ALTER，保留索引、原行，返回数据比较后沿用新列名及原筛选值。
    await change('备注', 'rename').check();
    await structure.getByRole('button', { name: structureText.openRebuildDraft, exact: true }).click();
    await expect(columns.getByRole('button', { name: columnText.preview, exact: true, disabled: false })
      .or(columns.getByRole('alert')).first()).toBeVisible();
    await expect(columns.getByRole('alert')).toHaveCount(0);
    await columns.getByRole('button', { name: columnText.preview, exact: true }).click();
    await expect(columns.getByLabel(columnText.previewTitle)).toContainText('RENAME COLUMN "备注" TO "label"');
    await columns.getByLabel(columnText.confirmation, { exact: true }).fill('main.reverse_target');
    await expect(applyColumns).toBeDisabled();
    await columns.getByRole('checkbox', { name: structureText.confirmRename, exact: true }).check();
    await applyColumns.click();
    await expect(columns.getByText(columnText.committed, { exact: true })).toBeVisible();
    expect(read('SELECT CAST(id AS TEXT) AS id, label, amount FROM reverse_target ORDER BY id')).toEqual(prior);
    expect(read("SELECT name FROM pragma_index_info('reverse_target_keep') ORDER BY seqno")).toEqual([{ name: 'label' }, { name: 'id' }]);
    await columns.getByRole('button', { name: columnText.close, exact: true }).click();
    await structure.getByRole('button', { name: structureText.close, exact: true }).click();
    await expect(direct.getByRole('cell', { name: 'label', exact: true })).toHaveCount(2);
    await direct.locator('summary').filter({ hasText: batch.sqliteCompareFilter }).click();
    await expect(sqliteScope.getByLabel(sqliteFilters.filterColumn(1), { exact: true })).toHaveValue('label');
    await expect(sqliteScope.getByLabel(sqliteFilters.filterValue(1), { exact: true })).toHaveValue('目标原记录');
    await expect(refKey).toBeChecked();
    // 从选表页修复旧方案，同一列的筛选和映射只配对一次，已映射的 id 不得重复使用。
    await direct.getByRole('button', { name: batch.returnToNetworkTables, exact: true }).click();
    await direct.getByText(profileText.title, { exact: true }).click();
    await direct.getByLabel(profileText.select, { exact: true }).selectOption('改名前核对');
    await direct.getByRole('button', { name: profileText.apply, exact: true }).click();
    const renamed = direct.getByLabel(profileText.replacement('SQLite 侧', '备注'), { exact: true });
    await expect(renamed).toBeVisible();
    await expect(renamed.locator('option[value="id"]')).toHaveCount(0);
    await renamed.selectOption('label');
    await repair.click();
    await expect(refKey).toBeChecked();
    await expect(direct.getByRole('cell', { name: 'label', exact: true })).toHaveCount(2);
    await direct.locator('summary').filter({ hasText: batch.sqliteCompareFilter }).click();
    await expect(sqliteScope.getByLabel(sqliteFilters.filterColumn(1), { exact: true })).toHaveValue('label');
    await expect(sqliteScope.getByLabel(sqliteFilters.filterValue(1), { exact: true })).toHaveValue('目标原记录');
    await remoteSummary.click();
    await expect(serverScope.getByLabel(groups.structure, { exact: true })).toContainText('条件1 且 (条件2 或 条件3)');
    await direct.getByText(profileText.title, { exact: true }).click();
    await direct.getByLabel(profileText.select, { exact: true }).selectOption('改名前核对');
    await direct.getByRole('button', { name: profileText.update, exact: true }).click();
    await expect(direct.getByText(profileText.saved, { exact: true })).toBeVisible();
    await direct.getByRole('button', { name: profileText.apply, exact: true }).click();
    await expect(direct.getByLabel(profileText.select, { exact: true })).toBeHidden();
    await expect(repair).toHaveCount(0);
    await run.click();
    await expect(direct.getByText(batch.networkCompareIndependent, { exact: true })).toBeVisible();
    const previewSync = direct.getByRole('button', { name: sqliteDataSyncZh.preview, exact: true });
    await expect(previewSync).toHaveCount(0);

    // 整表比较可只同步所选差异。并发改动未映射字段也会拦截同批的写入。
    await query("CREATE TABLE sync_source(ref BIGINT PRIMARY KEY, label VARCHAR(64) NOT NULL, amount INT NOT NULL, tag VARCHAR(40) NOT NULL DEFAULT '键''甲')" +
      (pg ? '' : ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4'));
    await query("INSERT INTO sync_source(ref,label,amount) VALUES (9007199254740993, '更新后', 55), (9007199254740995, '新增行', 66), (9007199254740996, '未选新增', 77)");
    function writeLocal(sql: string) {
      const local = new DatabaseSync(file);
      // 已确认提交后，应用可能仍在回读。测试连接允许正常的短暂锁等待，持续占用仍会失败。
      try { local.exec('PRAGMA busy_timeout=5000'); local.exec(sql); } finally { local.close(); }
    }
    writeLocal(`CREATE TABLE sync_target(id INTEGER PRIMARY KEY, "备注" TEXT, amount INTEGER, local_note TEXT DEFAULT '本地默认', tag TEXT DEFAULT '键''甲');
      INSERT INTO sync_target(id,"备注",amount,local_note) VALUES (-1, '待删除', 1, '原备注'), (9007199254740993, '更新前', 11, '原备注'),
      (9007199254740994, '未选删除', 22, '保留记录');`);
    await direct.getByRole('button', { name: batch.returnToNetworkTables, exact: true }).click();
    await direct.getByLabel(compareText.source + compareText.table, { exact: true }).selectOption(pg ? '"public"."sync_source"' : 'sync_source');
    await direct.getByLabel(compareText.target + compareText.table, { exact: true }).selectOption('sync_target');
    await direct.getByRole('button', { name: batch.openNetworkComparison, exact: true }).click();
    for (const [source, target] of [['ref', 'id'], ['label', '备注'], ['amount', 'amount']]) {
      await direct.getByLabel(mapping.source, { exact: true }).selectOption(source);
      await direct.getByLabel(mapping.target, { exact: true }).selectOption(target);
      await direct.getByRole('button', { name: mapping.add, exact: true }).click();
    }
    await direct.getByRole('checkbox', { name: mapping.key + ' ref', exact: true }).check();
    const readSyncTarget = () => read('SELECT CAST(id AS TEXT) AS id, "备注" AS label, amount, local_note FROM sync_target WHERE id NOT BETWEEN 20000 AND 30000 ORDER BY id');
    const applySync = direct.getByRole('button', { name: sqliteDataSyncZh.apply, exact: true });
    const rowChoice = (id: string) => direct.getByRole('checkbox', { name: sqliteDataSyncZh.select + ' INTEGER ' + id, exact: true });
    async function prepareSync(checkRestoration = false) {
      await run.click();
      await expect(direct.getByRole('status').filter({ hasText: mapping.keyLabel })).toContainText('仅左侧 2 · 仅右侧 2 · 字段值不同 1');
      for (const id of ['-1', '9007199254740993', '9007199254740995']) await rowChoice(id).check();
      await direct.getByRole('row').filter({ has: page.getByRole('checkbox', {
        name: sqliteDataSyncZh.select + ' INTEGER 9007199254740993', exact: true,
      }) }).getByRole('button', { name: compareText.detail, exact: true }).click();
      await direct.getByRole('checkbox', { name: resultText.updateField('amount'), exact: true }).uncheck();
      if (checkRestoration) {
        await run.click();
        await expect(direct.getByRole('status').filter({ hasText: resultText.refreshedSelection(3, 0) })).toBeVisible();
      }
      await previewSync.click();
      const review = direct.getByRole('group', { name: sqliteDataSyncZh.preview, exact: true });
      await expect(review.getByText('插入 1 · 更新 1 · 删除 1', { exact: true })).toBeVisible();
      await expect(review.getByText(resultText.updateFieldSummary(['备注']), { exact: true })).toBeVisible();
      await review.getByLabel(sqliteDataSyncZh.confirm, { exact: true }).fill('main.sync_target');
    }
    const beforeSync = readSyncTarget();
    await prepareSync(true);
    expect(readSyncTarget()).toEqual(beforeSync);
    writeLocal("UPDATE sync_target SET local_note='预览后修改' WHERE id=9007199254740993");
    const afterConcurrentEdit = readSyncTarget();
    await applySync.click();
    await expect(direct.getByRole('alert')).toContainText('已确认整批回滚');
    expect(readSyncTarget()).toEqual(afterConcurrentEdit);
    await prepareSync();
    await applySync.click();
    await expect(direct.getByRole('status').filter({ hasText: 'SQLite修改事务已确认提交' })).toBeVisible();
    expect(readSyncTarget()).toEqual([
      { id: '9007199254740993', label: '更新后', amount: 11, local_note: '预览后修改' },
      { id: '9007199254740994', label: '未选删除', amount: 22, local_note: '保留记录' },
      { id: '9007199254740995', label: '新增行', amount: 66, local_note: '本地默认' },
    ]);

    // 单侧启用筛选只读同键。两侧启用时，范围外的同键行不能被当成新增或删除。
    writeLocal(`WITH RECURSIVE sequence(n) AS (VALUES(20000) UNION ALL SELECT n+1 FROM sequence WHERE n<30000)
      INSERT INTO sync_target(id,amount) SELECT n,40 FROM sequence;`);
    await direct.getByLabel(mapping.source, { exact: true }).selectOption('tag');
    await direct.getByLabel(mapping.target, { exact: true }).selectOption('tag');
    await direct.getByRole('button', { name: mapping.add, exact: true }).click();
    await direct.getByRole('checkbox', { name: mapping.key + ' tag', exact: true }).check();
    await remoteSummary.click();
    await serverScope.getByLabel(zh.table.text009).selectOption('amount');
    await serverScope.getByLabel(zh.table.filterOperatorLabel).selectOption('>=');
    await serverScope.getByLabel(zh.table.text011).fill('66');
    await serverScope.getByRole('button', { name: zh.table.text013, exact: true }).click();
    await direct.getByRole('checkbox', { name: batch.matchNetworkFilteredKeys, exact: true }).check();
    await run.click();
    const scopedStatus = direct.getByRole('status').filter({ hasText: mapping.keyLabel });
    await expect(scopedStatus).toContainText('左侧行数 2 · 右侧行数 1 · 相同 1 · 仅左侧 1 · 仅右侧 0 · 字段值不同 0');
    await expect(direct.getByText(compareText.matchedScope, { exact: true })).toBeVisible();

    await direct.locator('summary').filter({ hasText: batch.sqliteCompareFilter }).click();
    await sqliteScope.getByRole('button', { name: sqliteFilters.addFilter, exact: true }).click();
    await sqliteScope.getByLabel(sqliteFilters.filterColumn(1), { exact: true }).selectOption('amount');
    await sqliteScope.getByLabel(sqliteFilters.filterOperator(1), { exact: true }).selectOption('lte');
    await sqliteScope.getByLabel(sqliteFilters.filterKind(1), { exact: true }).selectOption('integer');
    await sqliteScope.getByLabel(sqliteFilters.filterValue(1), { exact: true }).fill('22');
    await run.click();
    await expect(scopedStatus).toContainText('左侧行数 3 · 右侧行数 3 · 相同 1 · 仅左侧 1 · 仅右侧 1 · 字段值不同 1');
    const scopedReport = await setDataCompareReportPath(application, info, '匹配键筛选报告.json', reportText.defaultName);
    await direct.getByRole('button', { name: reportText.save, exact: true }).click();
    await expect(direct.getByText(reportText.saved(3), { exact: true })).toBeVisible();
    expect(dataCompareReportSchema.parse(JSON.parse(readFileSync(scopedReport, 'utf8')))).toMatchObject({
      filterScope: 'either-side', sqliteNetworkFilters: { sqliteSide: 'target' },
      totals: { differences: { 'target-only': 1, different: 1, 'source-only': 1 } },
    });
    for (const id of ['9007199254740993', '9007199254740994', '9007199254740996']) await rowChoice(id + ` / TEXT ${JSON.stringify("键'甲")}`).check();
    await previewSync.click();
    await direct.getByLabel(sqliteDataSyncZh.confirm, { exact: true }).fill('main.sync_target');
    await applySync.click();
    await expect(direct.getByRole('status').filter({ hasText: 'SQLite修改事务已确认提交' })).toBeVisible();
    expect(readSyncTarget()).toEqual([
      { id: '9007199254740993', label: '更新后', amount: 55, local_note: '预览后修改' },
      { id: '9007199254740995', label: '新增行', amount: 66, local_note: '本地默认' },
      { id: '9007199254740996', label: '未选新增', amount: 77, local_note: '本地默认' },
    ]);
    expect(read('SELECT count(*) AS count FROM sync_target WHERE id BETWEEN 20000 AND 30000 AND amount=40')).toEqual([{ count: 10001 }]);

    await query(pg ? 'ALTER TABLE sync_source DROP CONSTRAINT sync_source_pkey' : 'ALTER TABLE sync_source DROP PRIMARY KEY');
    await query("INSERT INTO sync_source(ref,label,amount) VALUES (9007199254740995, '筛选外重键', 0)");
    await run.click();
    await expect(direct.getByRole('alert')).toContainText('网络库匹配键有重复值');
    await expect(previewSync).toHaveCount(0);

    // 反向同步使用网络库原行凭据。修改未映射字段会阻止整个批次提交。
    await query(`CREATE TABLE push_target(ref BIGINT PRIMARY KEY, label VARCHAR(40) NOT NULL, qty ${pg ? 'REAL' : 'INT'},
      payload ${pg ? 'BYTEA' : 'VARBINARY(16)'}, note VARCHAR(40) DEFAULT '目标默认')${pg ? '' : ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4'}`);
    const blob = (hex: string) => pg ? `decode('${hex}','hex')` : `X'${hex}'`;
    await query(`INSERT INTO push_target VALUES (-2, '删除', 20, ${blob('ff')}, '原值'),
      (9007199254740993, '更新前', 30, ${blob('0011')}, '原值'), (9007199254740997, '未选', 70, NULL, '保留')`);
    // PostgreSQL REAL 的最短文本为 0.1，SQLite 保留同一单精度值展开后的双精度表示。
    writeLocal(`CREATE TABLE push_source(id INTEGER PRIMARY KEY, "备注" TEXT NOT NULL, amount ${pg ? 'REAL' : 'INTEGER'}, bytes BLOB);
      INSERT INTO push_source VALUES (9007199254740993, '更新后', 31, X'0022'),
        (9007199254740994, '新增', ${pg ? '0.10000000149011612' : '40'}, X'00FF80'), (9007199254740996, '未选', 60, NULL)`);
    async function readPushTarget() {
      const sql = `SELECT CAST(ref AS ${pg ? 'TEXT' : 'CHAR'}) AS id, label, qty, ${pg ? "encode(payload,'hex')" : 'LOWER(HEX(payload))'} AS payload, note
        FROM push_target ORDER BY ref`;
      return pg ? (await postgres!.query(sql)).rows : (await mysql!.query<RowDataPacket[]>(sql))[0];
    }
    await direct.getByRole('button', { name: batch.returnToNetworkTables, exact: true }).click();
    await direct.getByLabel(batch.sqliteNetworkDirection, { exact: true }).selectOption('source');
    await direct.getByLabel(compareText.source + compareText.table, { exact: true }).selectOption('push_source');
    await direct.getByLabel(compareText.target + compareText.table, { exact: true }).selectOption(pg ? '"public"."push_target"' : 'push_target');
    await direct.getByRole('button', { name: batch.openNetworkComparison, exact: true }).click();
    for (const [source, target] of [['id', 'ref'], ['备注', 'label'], ['amount', 'qty'], ['bytes', 'payload']]) {
      await direct.getByLabel(mapping.source, { exact: true }).selectOption(source);
      await direct.getByLabel(mapping.target, { exact: true }).selectOption(target);
      await direct.getByRole('button', { name: mapping.add, exact: true }).click();
    }
    await direct.getByRole('checkbox', { name: mapping.key + ' id', exact: true }).check();
    async function previewPush() {
      await run.click();
      await expect(scopedStatus.or(direct.getByRole('alert')).first()).toBeVisible();
      await expect(direct.getByRole('alert')).toHaveCount(0);
      await expect(scopedStatus).toContainText('仅左侧 2 · 仅右侧 2 · 字段值不同 1');
      for (const id of ['-2', '9007199254740993', '9007199254740994']) await rowChoice(id).check();
      await direct.getByRole('row').filter({ hasText: compareText.different }).getByRole('button', { name: compareText.detail }).click();
      await direct.getByRole('checkbox', { name: resultText.updateField('qty'), exact: true }).uncheck();
      await direct.getByRole('checkbox', { name: resultText.updateField('payload'), exact: true }).uncheck();
      await previewSync.click();
      const review = direct.getByRole('group', { name: sqliteDataSyncZh.preview, exact: true });
      await expect(review.getByText('插入 1 · 更新 1 · 删除 1', { exact: true })).toBeVisible();
      await expect(review.getByText(resultText.updateFieldSummary(['label']), { exact: true })).toBeVisible();
      const confirmation = pg ? `${database}."public"."push_target"` : `\`${database}\`.\`push_target\``;
      await review.getByLabel(sqliteDataSyncZh.confirm, { exact: true }).fill(confirmation);
    }
    const beforePush = await readPushTarget();
    await previewPush();
    expect(await readPushTarget()).toEqual(beforePush);
    await query("UPDATE push_target SET note='预览后编辑' WHERE ref=9007199254740993");
    const changedPush = await readPushTarget();
    await applySync.click();
    await expect(direct.getByRole('alert')).toContainText(pg ? '原记录已被修改、删除或替换，整批未写入' : /原值已变化|原行已变化/);
    expect(await readPushTarget()).toEqual(changedPush);
    await previewPush();
    await applySync.click();
    await expect(direct.getByRole('status').filter({ hasText: /已确认.*提交/ }).first()).toBeVisible();
    expect(await readPushTarget()).toEqual([
      { id: '9007199254740993', label: '更新后', qty: 30, payload: '0011', note: '预览后编辑' },
      { id: '9007199254740994', label: '新增', qty: pg ? 0.1 : 40, payload: '00ff80', note: '目标默认' },
      { id: '9007199254740997', label: '未选', qty: 70, payload: null, note: '保留' },
    ]);

    // 两侧整表都超预算。网络侧命中 993、997，SQLite 侧命中 994、996。
    writeLocal(`WITH RECURSIVE keys(n) AS (VALUES(20000) UNION ALL SELECT n+1 FROM keys WHERE n<30000)
      INSERT INTO push_source(id,"备注",amount) SELECT n,'SQLite 范围外',40 FROM keys;
      UPDATE push_source SET "备注"='筛选命中' WHERE id IN (9007199254740994,9007199254740996);`);
    for (let start = 20000; start <= 30000; start += 500) {
      const values = Array.from({ length: Math.min(500, 30001 - start) }, (_, index) => `(${start + index},'网络范围外',40)`);
      await query('INSERT INTO push_target(ref,label,qty) VALUES ' + values.join(','));
    }
    await query("UPDATE push_target SET note='筛选命中' WHERE ref IN (9007199254740993,9007199254740997)");
    await remoteSummary.click();
    await serverScope.getByLabel(zh.table.text009).selectOption('note');
    await serverScope.getByLabel(zh.table.filterOperatorLabel).selectOption('=');
    await serverScope.getByLabel(zh.table.text011).fill('筛选命中');
    await serverScope.getByRole('button', { name: zh.table.text013, exact: true }).click();
    await direct.getByRole('checkbox', { name: batch.matchNetworkFilteredKeys, exact: true }).check();
    await run.click();
    await expect(scopedStatus).toContainText('左侧行数 1 · 右侧行数 2 · 相同 0 · 仅左侧 0 · 仅右侧 1 · 字段值不同 1');
    await expect(direct.getByText(compareText.matchedScope, { exact: true })).toBeVisible();

    await direct.locator('summary').filter({ hasText: batch.sqliteCompareFilter }).click();
    await sqliteScope.getByRole('button', { name: sqliteFilters.addFilter, exact: true }).click();
    await sqliteScope.getByLabel(sqliteFilters.filterColumn(1), { exact: true }).selectOption('备注');
    await sqliteScope.getByLabel(sqliteFilters.filterOperator(1), { exact: true }).selectOption('eq');
    await sqliteScope.getByLabel(sqliteFilters.filterKind(1), { exact: true }).selectOption('text');
    await sqliteScope.getByLabel(sqliteFilters.filterValue(1), { exact: true }).fill('筛选命中');
    await run.click();
    await expect(scopedStatus).toContainText('左侧行数 3 · 右侧行数 3 · 相同 0 · 仅左侧 1 · 仅右侧 1 · 字段值不同 2');
    for (const id of ['9007199254740994', '9007199254740996', '9007199254740997']) await rowChoice(id).check();
    await previewSync.click();
    const filteredReview = direct.getByRole('group', { name: sqliteDataSyncZh.preview, exact: true });
    await expect(filteredReview.getByText('插入 1 · 更新 1 · 删除 1', { exact: true })).toBeVisible();
    await filteredReview.getByLabel(sqliteDataSyncZh.confirm, { exact: true })
      .fill(pg ? `${database}."public"."push_target"` : `\`${database}\`.\`push_target\``);
    await applySync.click();
    await expect(direct.getByRole('status').filter({ hasText: /已确认.*提交/ }).first()).toBeVisible();
    const originalShape = await readPushTarget();
    expect(originalShape.filter(row => BigInt(row.id) > 30000n)).toEqual([
      { id: '9007199254740993', label: '更新后', qty: 30, payload: '0011', note: '筛选命中' },
      { id: '9007199254740994', label: '筛选命中', qty: pg ? 0.1 : 40, payload: '00ff80', note: '目标默认' },
      { id: '9007199254740996', label: '筛选命中', qty: 60, payload: null, note: '目标默认' },
    ]);
    expect(originalShape.filter(row => BigInt(row.id) <= 30000n && row.label === '网络范围外' && row.qty === 40)).toHaveLength(10001);

    // 反向补列沿用表对的异名配对，普通字段类型单独映射，来源改表使旧预览失效。
    writeLocal(`ALTER TABLE push_source ADD COLUMN "补建说明" TEXT;
      ALTER TABLE push_source ADD COLUMN extra_bytes BLOB;
      ALTER TABLE push_source ADD COLUMN extra_value REAL;
      ALTER TABLE push_source ADD COLUMN extra_count INTEGER;
      ALTER TABLE push_source ADD COLUMN required_value TEXT NOT NULL DEFAULT '默认''文字';
      ALTER TABLE push_source ADD COLUMN default_count INTEGER NOT NULL DEFAULT -9223372036854775808;
      ALTER TABLE push_source ADD COLUMN default_value REAL DEFAULT 0.125;
      ALTER TABLE push_source ADD COLUMN default_bytes BLOB DEFAULT X'00FF80';
      ALTER TABLE push_source ADD COLUMN mixed_default INTEGER DEFAULT '不转换';
      ALTER TABLE push_source ADD COLUMN mixed_value ANY;
      ALTER TABLE push_source ADD COLUMN QTY INT;`);
    await direct.getByRole('button', { name: batch.compareTableStructure, exact: true }).click();
    const outboundStructure = page.getByRole('dialog', { name: structureText.networkDraftTitle, exact: true });
    const additions = ['补建说明', 'extra_bytes', 'extra_value', 'extra_count', 'required_value', 'default_count', 'default_value', 'default_bytes'];
    const addField = (name: string) => structure.getByRole('checkbox', { name: structureText.addField(name), exact: true });
    async function addedFields() {
      const predicate = pg ? "table_schema='public'" : 'table_schema=DATABASE()';
      const sql = `SELECT column_name AS name, data_type AS type, is_nullable AS nullable
        FROM information_schema.columns WHERE ${predicate} AND table_name='push_target'
        AND column_name IN (${additions.map(name => "'" + name + "'").join(',')}) ORDER BY ordinal_position`;
      return pg ? (await postgres!.query(sql)).rows : (await mysql!.query<RowDataPacket[]>(sql))[0];
    }
    async function openNetworkColumns() {
      for (const name of additions) await addField(name).check();
      for (const name of ['QTY', 'mixed_default', 'mixed_value']) await expect(addField(name)).toHaveCount(0);
      await structure.getByRole('button', { name: structureText.openNetworkDraft, exact: true }).click();
    }
    async function previewNetworkColumns() {
      await openNetworkColumns();
      const sql = outboundStructure.getByLabel(structureText.networkSql, { exact: true });
      const alert = outboundStructure.getByRole('alert');
      await expect(sql.or(alert).first()).toBeVisible();
      if (await alert.isVisible()) throw Error(await alert.innerText());
      await expect(sql).toContainText(/ADD COLUMN.*补建说明/i);
      await expect(sql).toContainText('-9223372036854775808');
      await expect(outboundStructure.getByText(structureText.networkBackfill, { exact: true })).toBeVisible();
      for (const acknowledgement of await outboundStructure.getByRole('checkbox').all()) await acknowledgement.check();
      await outboundStructure.getByRole('textbox', { name: structureText.networkConfirm, exact: true })
        .fill(database + (pg ? '."public"."push_target"' : '.push_target'));
      expect(await addedFields()).toEqual([]);
    }
    const applyNetworkColumns = outboundStructure.getByRole('button', { name: structureText.networkApply, exact: true });
    if (!pg) {
      // 在补列之前设置不兼容的目标编码，避免测试准备改写已有文本默认值。
      await query('ALTER TABLE push_target DEFAULT CHARACTER SET latin1');
      await structure.getByRole('button', { name: structureText.read, exact: true }).click();
      await openNetworkColumns();
      await expect(outboundStructure.getByRole('alert')).toContainText('字段默认值无法无损写入目标表字符集');
      expect(await addedFields()).toEqual([]);
      await query('ALTER TABLE push_target DEFAULT CHARACTER SET utf8mb4');
      await outboundStructure.getByRole('button', { name: structureText.networkBack, exact: true }).click();
    }
    await previewNetworkColumns();
    writeLocal('ALTER TABLE push_source ADD COLUMN after_preview TEXT');
    await applyNetworkColumns.click();
    await expect(outboundStructure.getByRole('alert')).toContainText(structureText.sqliteSourceChanged);
    expect(await addedFields()).toEqual([]);
    await outboundStructure.getByRole('button', { name: structureText.networkBack, exact: true }).click();
    await previewNetworkColumns();
    await applyNetworkColumns.click();
    await expect(outboundStructure.getByRole('status').filter({ hasText: structureText.networkCommitted })).toHaveText(structureText.networkCommitted);
    const types = pg ? ['text', 'bytea', 'double precision', 'bigint', 'text', 'bigint', 'double precision', 'bytea']
      : ['longtext', 'longblob', 'double', 'bigint', 'longtext', 'bigint', 'double', 'longblob'];
    expect(await addedFields()).toEqual(additions.map((name, index) => ({ name, type: types[index], nullable: [4, 5].includes(index) ? 'NO' : 'YES' })));
    const nonNull = `SELECT 1 FROM push_target WHERE ${pg ? '"补建说明"' : '`补建说明`'} IS NOT NULL
      OR extra_bytes IS NOT NULL OR extra_value IS NOT NULL OR extra_count IS NOT NULL LIMIT 1`;
    expect(pg ? (await postgres!.query(nonNull)).rows : (await mysql!.query<RowDataPacket[]>(nonNull))[0]).toEqual([]);
    expect(await readPushTarget()).toEqual(originalShape);
    const readDefaults = async (range: string) => {
      const sql = `SELECT DISTINCT required_value AS label, CAST(default_count AS ${pg ? 'TEXT' : 'CHAR'}) AS count_text,
        default_value AS amount, ${pg ? "encode(default_bytes,'hex')" : 'LOWER(HEX(default_bytes))'} AS bytes FROM push_target ${range}`;
      return pg ? (await postgres!.query(sql)).rows : (await mysql!.query<RowDataPacket[]>(sql))[0];
    };
    const defaults = [{ label: "默认'文字", count_text: '-9223372036854775808', amount: 0.125, bytes: '00ff80' }];
    expect(await readDefaults('')).toEqual(defaults);
    await query("INSERT INTO push_target(ref,label) VALUES (10, '补列后新增')");
    expect(await readDefaults('WHERE ref=10')).toEqual(defaults);

    await outboundStructure.getByRole('button', { name: structureText.networkBack, exact: true }).click();
    await structure.getByRole('button', { name: structureText.close, exact: true }).click();
    writeLocal(`CREATE TABLE existing_source(id INTEGER PRIMARY KEY, "本地标签" TEXT NOT NULL DEFAULT '同步''备注',
      qty INTEGER DEFAULT 18, clear_value TEXT, lob_clear TEXT, ratio REAL DEFAULT 0.125, payload BLOB DEFAULT X'0011FF',
      must_fill TEXT NOT NULL, too_short TEXT DEFAULT 'abcd', too_wide INTEGER DEFAULT 2147483648,
      wide_qty INTEGER DEFAULT 9007199254740993, wide_ratio REAL DEFAULT 0.1,
      wide_bytes BLOB DEFAULT X'00FFAA', keep_label TEXT DEFAULT '新值', keep_number INTEGER DEFAULT 30, keep_ratio REAL DEFAULT 0.2,
      added_note TEXT NOT NULL DEFAULT '同批补列');
      INSERT INTO existing_source(id,must_fill) VALUES (1,'来源已填');`);
    await query(`CREATE TABLE existing_target(ref BIGINT PRIMARY KEY, remote_label VARCHAR(40) ${pg ? '' : 'CHARACTER SET latin1 '}
      NULL DEFAULT 'before', qty INTEGER NOT NULL DEFAULT 10, clear_value VARCHAR(40) DEFAULT 'old',
      lob_clear ${pg ? "TEXT DEFAULT 'lob-old'" : dialect === 'mysql' ? "LONGTEXT DEFAULT ('lob-old')" : "LONGTEXT DEFAULT 'lob-old'"},
      ratio ${pg ? 'REAL' : 'DOUBLE'} DEFAULT 0.5, payload ${pg ? 'BYTEA' : 'LONGBLOB'},
      must_fill VARCHAR(40), too_short VARCHAR(3), too_wide INTEGER,
      wide_qty SMALLINT NOT NULL DEFAULT 9, wide_ratio ${pg ? 'REAL' : 'FLOAT'} DEFAULT 0.5,
      wide_bytes ${pg ? 'BYTEA' : 'VARBINARY(2)'}, keep_label VARCHAR(12) DEFAULT '旧值', legacy_number INTEGER NOT NULL DEFAULT -21,
      keep_ratio ${pg ? 'REAL' : 'FLOAT'} DEFAULT 0.1
    )${pg ? '' : ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4'}`);
    await query("INSERT INTO existing_target(ref,remote_label,qty,clear_value,lob_clear) VALUES (1,'keep',7,'untouched','untouched lob')");
    const readExisting = async () => {
      const sql = `SELECT remote_label AS label, qty, clear_value, lob_clear, ratio, ${pg ? "encode(payload,'hex')" : 'LOWER(HEX(payload))'} AS payload, must_fill
        FROM existing_target ORDER BY ref`;
      return pg ? (await postgres!.query(sql)).rows : (await mysql!.query<RowDataPacket[]>(sql))[0];
    };
    const beforeExisting = await readExisting();
    const targetColumn = async () => {
      const sql = `SELECT column_name AS name, is_nullable AS nullable FROM information_schema.columns WHERE table_schema=${pg ? "'public'" : 'DATABASE()'}
        AND table_name='existing_target' AND column_name IN ('remote_label','qty','added_note') ORDER BY ordinal_position`;
      return pg ? (await postgres!.query(sql)).rows : (await mysql!.query<RowDataPacket[]>(sql))[0];
    };
    const beforeColumns = await targetColumn();
    await direct.getByRole('button', { name: batch.returnToNetworkTables, exact: true }).click();
    await direct.getByLabel(compareText.source + compareText.table, { exact: true }).selectOption('existing_source');
    await direct.getByLabel(compareText.target + compareText.table, { exact: true }).selectOption(pg ? '"public"."existing_target"' : 'existing_target');
    await direct.getByRole('button', { name: batch.openNetworkComparison, exact: true }).click();
    await direct.getByRole('button', { name: batch.compareTableStructure, exact: true }).click();
    await structure.locator('summary').filter({ hasText: mapping.title }).click();
    await structure.getByLabel(mapping.source, { exact: true }).selectOption('本地标签');
    await structure.getByLabel(mapping.target, { exact: true }).selectOption('remote_label');
    await structure.getByRole('button', { name: mapping.add, exact: true }).click();
    await structure.getByLabel(mapping.source, { exact: true }).selectOption('keep_number');
    await structure.getByLabel(mapping.target, { exact: true }).selectOption('legacy_number');
    await structure.getByRole('button', { name: mapping.add, exact: true }).click();
    const changed = page.getByRole('dialog', { name: structureText.networkSyncTitle, exact: true });
    const changesButton = structure.getByRole('button', { name: structureText.openNetworkSyncDraft, exact: true });
    const changePreview = changed.getByLabel(structureText.networkSql, { exact: true });
    const applyChanges = changed.getByRole('button', { name: structureText.networkSyncApply, exact: true });
    const closeChanges = changed.getByRole('button', { name: structureText.networkBack, exact: true });
    if (!pg) {
      // 已有字段使用自身编码，不能以 utf8mb4 表默认编码替代 latin1 列编码。
      await change('remote_label', 'default').check();
      await change('remote_label', 'nullable').check();
      await changesButton.click();
      await expect(changed.getByRole('alert')).toContainText('字段默认值无法无损写入目标表字符集');
      expect(await readExisting()).toEqual(beforeExisting);
      await query("ALTER TABLE existing_target MODIFY COLUMN remote_label VARCHAR(40) CHARACTER SET utf8mb4 NULL DEFAULT 'before'");
      await closeChanges.click();
    }

    async function previewExistingChanges(withNull = false) {
      for (const name of ['remote_label', 'qty', 'clear_value', 'lob_clear', 'ratio', 'payload']) await change(name, 'default').check();
      for (const name of ['remote_label', 'qty']) await change(name, 'nullable').check();
      if (withNull) await change('must_fill', 'nullable').check();
      await addField('added_note').check();
      for (const name of ['too_short', 'too_wide']) await expect(change(name, 'default')).toBeDisabled();
      await changesButton.click();
      const alert = changed.getByRole('alert');
      await expect(changePreview.or(alert).first()).toBeVisible();
      if (await alert.isVisible()) throw Error(await alert.innerText());
      await expect(changePreview).toContainText('remote_label');
      await expect(changePreview).toContainText("同步''备注");
      await expect(changePreview).toContainText('added_note');
      for (const acknowledgement of await changed.getByRole('checkbox').all()) await acknowledgement.check();
      await changed.getByRole('textbox', { name: structureText.networkConfirm, exact: true })
        .fill(database + (pg ? '."public"."existing_target"' : '.existing_target'));
    }
    await previewExistingChanges();
    writeLocal('ALTER TABLE existing_source ADD COLUMN source_changed_after_preview TEXT');
    await applyChanges.click();
    await expect(changed.getByRole('alert')).toContainText(structureText.sqliteSourceChanged);
    expect(await targetColumn()).toEqual(beforeColumns);
    await closeChanges.click();

    await previewExistingChanges(true);
    await applyChanges.click();
    await expect(changed.getByRole('alert')).toContainText(/NULL/i);
    expect(await targetColumn()).toEqual(beforeColumns);
    expect(await readExisting()).toEqual(beforeExisting);
    await closeChanges.click();

    await previewExistingChanges();
    await applyChanges.click();
    const synced = changed.getByRole('status').filter({ hasText: structureText.networkSyncCommitted });
    const applyError = changed.getByRole('alert');
    await expect(synced.or(applyError).first()).toBeVisible();
    if (await applyError.isVisible()) {
      const actual = await query(pg ? "SELECT column_name, column_default, is_nullable FROM information_schema.columns WHERE table_schema='public' AND table_name='existing_target'"
        : 'SHOW CREATE TABLE existing_target');
      throw Error(`${await applyError.innerText()}\n目标定义\n${JSON.stringify(pg ? (actual as { rows: unknown }).rows : (actual as unknown[])[0])}`);
    }
    expect(await targetColumn()).toEqual([{ name: 'remote_label', nullable: 'NO' }, { name: 'qty', nullable: 'YES' },
      { name: 'added_note', nullable: 'NO' }]);
    expect(await readExisting()).toEqual(beforeExisting);
    await query('INSERT INTO existing_target(ref) VALUES (2)');
    expect((await readExisting()).at(-1)).toEqual({ label: "同步'备注", qty: 18, clear_value: null, lob_clear: null,
      ratio: 0.125, payload: '0011ff', must_fill: null });
    await closeChanges.click();
    const syncedLabel = structure.getByRole('row').filter({ hasText: 'remote_label ·' });
    await expect(syncedLabel).toBeVisible();
    await expect(syncedLabel).not.toContainText(structureText.defaultValue);

    // 先核对超出原有容量的默认值必须依赖扩容，再分别核验旧行和省略这些字段的新行。
    const wideFields = async (column: 'legacy_number' | 'keep_number' = 'keep_number') => {
      const sql = `SELECT ${pg ? 'wide_qty::text' : 'CAST(wide_qty AS CHAR)'} AS qty_text,
        wide_ratio, too_short, keep_label, ${pg ? column + '::text' : 'CAST(' + column + ' AS CHAR)'} AS retained,
        ${pg ? 'keep_ratio::double precision' : 'keep_ratio'} AS actual_ratio,
        ${pg ? "encode(wide_bytes,'hex')" : 'LOWER(HEX(wide_bytes))'} AS raw_bytes FROM existing_target ORDER BY ref`;
      // MySQL 用二进制协议核对实际 FLOAT，避免文本协议将单精度原值显示成 0.1。
      return pg ? (await postgres!.query(sql)).rows : (await mysql!.execute<RowDataPacket[]>(sql))[0];
    };
    const oldWide = await wideFields('legacy_number');
    expect(oldWide[0].actual_ratio).toBe(Math.fround(0.1));
    for (const name of ['too_short', 'wide_qty', 'wide_ratio', ...(pg ? [] : ['wide_bytes'])]) {
      await expect(change(name, 'default')).toBeDisabled();
      await change(name, 'type').check();
      await change(name, 'default').check();
      await change(name, 'type').uncheck();
      await expect(change(name, 'default')).not.toBeChecked();
      await change(name, 'type').check();
      await change(name, 'default').check();
    }
    if (pg) await change('wide_bytes', 'default').check();
    await change('keep_label', 'type').check();
    await change('legacy_number', 'type').check();
    await change('legacy_number', 'rename').check();
    await change('keep_ratio', 'type').check();
    await changesButton.click();
    await expect(changePreview.or(applyError).first()).toBeVisible();
    if (await applyError.isVisible()) throw Error(await applyError.innerText());
    await expect(changePreview).toContainText('9007199254740993');
    await expect(changePreview).toContainText(pg ? 'double precision' : 'DOUBLE');
    await expect(changePreview).toContainText(pg ? 'RENAME COLUMN "legacy_number" TO "keep_number"' : 'CHANGE COLUMN `legacy_number` `keep_number`');
    await expect(changePreview).not.toContainText('新值');
    await changed.getByRole('textbox', { name: structureText.networkConfirm, exact: true })
      .fill(database + (pg ? '."public"."existing_target"' : '.existing_target'));
    await expect(applyChanges).toBeDisabled();
    for (const acknowledgement of await changed.getByRole('checkbox').all()) await acknowledgement.check();
    await applyChanges.click();
    await expect(synced.or(applyError).first()).toBeVisible();
    if (await applyError.isVisible()) throw Error(await applyError.innerText());
    expect(await wideFields()).toEqual(oldWide);
    await query('INSERT INTO existing_target(ref,qty) VALUES (3,99)');
    expect((await wideFields()).at(-1)).toEqual({ qty_text: '9007199254740993', wide_ratio: 0.1, too_short: 'abcd',
      keep_label: '旧值', retained: '-21', raw_bytes: '00ffaa', actual_ratio: Math.fround(0.1) });
    await query('DELETE FROM existing_target WHERE ref=3');
    await closeChanges.click();
    await expect(change('wide_qty', 'nullable')).toBeEnabled();
    for (const name of ['too_short', 'wide_qty', 'wide_ratio', 'wide_bytes', 'keep_label', 'keep_number', 'keep_ratio'])
      await expect(change(name, 'type')).toHaveCount(0);
    await expect(change('keep_label', 'default')).toBeEnabled();
    await expect(change('keep_number', 'default')).toBeEnabled();
    await expect(change('keep_ratio', 'default')).toBeEnabled();
    writeLocal(`CREATE INDEX compare_direction ON existing_source("本地标签" DESC);
      CREATE INDEX compare_out_order ON existing_source("本地标签", qty DESC);
      CREATE INDEX compare_out_replace ON existing_source("本地标签" DESC, qty);
      CREATE INDEX compare_out_protected ON existing_source("本地标签");
      CREATE INDEX compare_out_partial ON existing_source(qty) WHERE qty > 0;
      CREATE UNIQUE INDEX compare_out_unique_add ON existing_source(qty DESC);
      CREATE UNIQUE INDEX compare_out_unique_replace ON existing_source(qty, "本地标签");`);
    await query('CREATE INDEX compare_direction ON existing_target(remote_label DESC)');
    await query('CREATE INDEX compare_out_replace ON existing_target(qty)' + (pg ? '' : " COMMENT '保留说明'"));
    await query('CREATE INDEX compare_out_keep ON existing_target(qty DESC)');
    await query('CREATE INDEX compare_out_unselected ON existing_target(qty,ref)');
    await query('CREATE UNIQUE INDEX compare_out_unique_keep ON existing_target(ref,qty)');
    await query('CREATE UNIQUE INDEX compare_out_unique_replace ON existing_target(remote_label)' + (pg ? '' : " COMMENT '唯一索引原注释'"));
    await query(pg ? 'CREATE INDEX compare_out_protected ON existing_target(qty)' : 'CREATE UNIQUE INDEX compare_out_protected ON existing_target(ref)');
    if (pg) {
      await query("COMMENT ON INDEX compare_out_protected IS '专有属性'");
      await query('CREATE UNIQUE INDEX compare_out_unique_fk ON existing_target(remote_label, qty)');
      await query('CREATE TABLE existing_child(label VARCHAR(40), qty INTEGER, FOREIGN KEY(label, qty) REFERENCES existing_target(remote_label, qty))');
      writeLocal('CREATE UNIQUE INDEX compare_out_unique_fk ON existing_source("本地标签" DESC, qty)');
    } else {
      // 子表普通索引可支撑外键，删除候选必须由原生依赖计划拦截。
      await query('CREATE TABLE index_parent(code INT PRIMARY KEY) ENGINE=InnoDB');
      await query('CREATE INDEX compare_out_required ON existing_target(too_wide)');
      await query('ALTER TABLE existing_target ADD CONSTRAINT compare_out_parent FOREIGN KEY(too_wide) REFERENCES index_parent(code)');
    }
    const readOutboundIndexes = async () => pg ? (await postgres!.query(`SELECT i.relname AS name, a.attname AS field,
      CASE WHEN (x.indoption[(k.pos - 1)::int] & 1) = 1 THEN 'D' ELSE 'A' END AS direction,
      COALESCE(pg_catalog.obj_description(i.oid, 'pg_class'), '') AS comment, x.indisunique::integer AS unique_index
      FROM pg_catalog.pg_index x JOIN pg_catalog.pg_class i ON i.oid = x.indexrelid
      JOIN pg_catalog.unnest(x.indkey) WITH ORDINALITY AS k(attnum, pos) ON true
      JOIN pg_catalog.pg_attribute a ON a.attrelid = x.indrelid AND a.attnum = k.attnum
      WHERE x.indrelid = 'public.existing_target'::pg_catalog.regclass AND i.relname LIKE 'compare_out_%'
      ORDER BY i.relname, k.pos`)).rows : (await mysql!.query<RowDataPacket[]>(`SELECT INDEX_NAME AS name,
      COLUMN_NAME AS field, COLLATION AS direction, INDEX_COMMENT AS comment, 1 - NON_UNIQUE AS unique_index FROM information_schema.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'existing_target' AND INDEX_NAME LIKE 'compare_out_%'
      ORDER BY INDEX_NAME, SEQ_IN_INDEX`))[0];
    const originalOutbound = await readOutboundIndexes();
    const originalRows = await readExisting();
    await structure.getByRole('button', { name: indexCompareText.open, exact: true }).click();
    await expect(indexCompare.getByRole('row').filter({ hasText: 'compare_direction' })).toContainText(indexCompareText.same);
    const networkIndexDraft = page.getByRole('dialog', { name: indexCompareText.networkPreviewTitle, exact: true });
    const networkIndexApply = networkIndexDraft.getByRole('button', { name: indexCompareText.networkApply, exact: true });
    if (!pg) {
      await removeIndex('compare_out_required').check();
      await indexCompare.getByRole('button', { name: indexCompareText.preview, exact: true }).click();
      await expect(networkIndexDraft.getByRole('alert')).toContainText(/外键|foreign key/i);
      expect(await readOutboundIndexes()).toEqual(originalOutbound);
      await networkIndexDraft.getByRole('button', { name: structureText.networkBack, exact: true }).click();
    }
    async function previewNetworkIndexes() {
      await expect(indexCompare.getByRole('row').filter({ hasText: 'compare_out_protected' })).toContainText(indexCompareText.manual);
      if (pg) {
        await expect(indexCompare.getByRole('row').filter({ hasText: 'compare_out_unique_fk' })).toContainText(indexCompareText.manual);
        await expect(chooseIndex('compare_out_unique_fk')).toHaveCount(0);
      }
      for (const name of ['compare_out_partial', 'compare_out_protected']) await expect(chooseIndex(name)).toHaveCount(0);
      await expect(removeIndex('compare_out_unique_keep')).toHaveCount(0);
      for (const name of ['compare_out_order', 'compare_out_replace', 'compare_out_unique_add', 'compare_out_unique_replace']) await chooseIndex(name).check();
      await removeIndex('compare_out_keep').check();
      await indexCompare.getByRole('button', { name: indexCompareText.preview, exact: true }).click();
      const sql = networkIndexDraft.getByLabel(indexCompareText.networkSql, { exact: true });
      const previewError = networkIndexDraft.getByRole('alert');
      await expect(sql.or(previewError).first()).toBeVisible();
      if (await previewError.isVisible()) throw Error(await previewError.innerText());
      await expect(sql).toContainText(/remote_label["`](?: ASC)?, ["`]qty["`] DESC/);
      await expect(sql).toContainText('DROP INDEX');
      await expect(sql).toContainText(/UNIQUE INDEX ["`]compare_out_unique_add/);
      await expect(sql).toContainText('compare_out_keep');
      await expect(sql).not.toContainText('compare_out_protected');
      await expect(sql).not.toContainText('compare_out_unselected');
      const confirmation = networkIndexDraft.getByRole('checkbox', { name: indexCompareText.confirmRemoval, exact: true });
      for (const ack of await networkIndexDraft.getByRole('checkbox').all()) await ack.check();
      await confirmation.uncheck();
      await networkIndexDraft.getByLabel(indexCompareText.networkConfirm, { exact: true })
        .fill(database + (pg ? '."public"."existing_target"' : '.existing_target'));
      await expect(networkIndexApply).toBeDisabled();
      await confirmation.check();
    }
    await previewNetworkIndexes();
    writeLocal('CREATE INDEX compare_out_keep ON existing_source(qty DESC)');
    await networkIndexApply.click();
    await expect(networkIndexDraft.getByRole('alert')).toContainText(indexCompareText.sqliteSourceChanged);
    expect(await readOutboundIndexes()).toEqual(originalOutbound);
    writeLocal('DROP INDEX compare_out_keep');
    await networkIndexDraft.getByRole('button', { name: structureText.networkBack, exact: true }).click();
    await previewNetworkIndexes();
    await query('CREATE INDEX compare_out_target_edit ON existing_target(ref, remote_label)');
    await networkIndexApply.click();
    await expect(networkIndexDraft.getByRole('alert')).toContainText(indexCompareText.networkTargetChanged);
    expect((await readOutboundIndexes()).filter(row => row.name !== 'compare_out_target_edit')).toEqual(originalOutbound);
    await networkIndexDraft.getByRole('button', { name: structureText.networkBack, exact: true }).click();
    await query('UPDATE existing_target SET qty=7 WHERE ref=2');
    await previewNetworkIndexes();
    await networkIndexApply.click();
    await expect(networkIndexDraft.getByRole('alert')).toContainText(/duplicate|unique index/i);
    expect((await readOutboundIndexes()).filter(row => row.name !== 'compare_out_target_edit')).toEqual(originalOutbound);
    await networkIndexDraft.getByRole('button', { name: structureText.networkBack, exact: true }).click();
    await query('UPDATE existing_target SET qty=18 WHERE ref=2');
    await previewNetworkIndexes();
    await networkIndexApply.click();
    const indexSuccess = networkIndexDraft.getByText(indexCompareText.networkCommitted, { exact: true });
    const indexError = networkIndexDraft.getByRole('alert');
    await expect(indexSuccess.or(indexError).first()).toBeVisible();
    if (await indexError.isVisible()) throw Error(await indexError.innerText());
    const appliedIndexes = await readOutboundIndexes();
    expect(appliedIndexes.filter(row => row.name === 'compare_out_order')).toEqual([
      { name: 'compare_out_order', field: 'remote_label', direction: 'A', comment: '', unique_index: 0 },
      { name: 'compare_out_order', field: 'qty', direction: 'D', comment: '', unique_index: 0 },
    ]);
    expect(appliedIndexes.filter(row => row.name === 'compare_out_replace')).toEqual([
      { name: 'compare_out_replace', field: 'remote_label', direction: 'D', comment: pg ? '' : '保留说明', unique_index: 0 },
      { name: 'compare_out_replace', field: 'qty', direction: 'A', comment: pg ? '' : '保留说明', unique_index: 0 },
    ]);
    expect(appliedIndexes.filter(row => row.name === 'compare_out_unique_add')).toEqual([
      { name: 'compare_out_unique_add', field: 'qty', direction: 'D', comment: '', unique_index: 1 },
    ]);
    expect(appliedIndexes.filter(row => row.name === 'compare_out_unique_replace')).toEqual([
      { name: 'compare_out_unique_replace', field: 'qty', direction: 'A', comment: pg ? '' : '唯一索引原注释', unique_index: 1 },
      { name: 'compare_out_unique_replace', field: 'remote_label', direction: 'A', comment: pg ? '' : '唯一索引原注释', unique_index: 1 },
    ]);
    expect(appliedIndexes.filter(row => !['compare_out_order', 'compare_out_replace', 'compare_out_unique_add', 'compare_out_unique_replace', 'compare_out_target_edit'].includes(row.name)))
      .toEqual(originalOutbound.filter(row => !['compare_out_replace', 'compare_out_unique_replace', 'compare_out_keep'].includes(row.name)));
    expect(await readExisting()).toEqual(originalRows);
    await networkIndexDraft.getByRole('button', { name: structureText.networkBack, exact: true }).click();
    await expect(indexCompare.getByRole('row').filter({ hasText: 'compare_out_order' })).toContainText(indexCompareText.same);
  } finally {
    await postgres?.end();
    await mysql?.end();
  }
});
