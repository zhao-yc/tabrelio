import { batchKeysZh as keys, dataCompareMappingZh as mapping } from '../../src/renderer/locales/dataCompareMapping.zh-CN';
import { batchUpdateFieldsZh, dataCompareResultZh as resultText } from '../../src/renderer/locales/dataCompareResult.zh-CN';
import { dataCompareBatchZh as batch } from '../../src/renderer/locales/dataCompareBatch.zh-CN';
import { subsetZh as subset } from '../../src/renderer/locales/dataCompareBatchSubset.zh-CN';
import { tablePairRulesZh as rules } from '../../src/renderer/locales/tablePairRules.zh-CN';
import { dataCompareBatchProfilesZh as batchProfiles, dataCompareProfilesZh as profiles } from '../../src/renderer/locales/dataCompareProfiles.zh-CN';
import { mkdir, readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { confirmOwnedDesktopExit, dataDir, expect, ownedDesktopResources, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';
import { tableMenu } from './sidebar-table-tools-fixture';
import { sidebarMenuItem } from './sidebar-menu';
import { sidebarContextMenuZh as menu } from '../../src/renderer/locales/sidebarContextMenu.zh-CN';
import { sqliteStructureCompareZh as structure, sqliteStructureBatchZh as structureBatch } from '../../src/renderer/locales/sqliteStructureCompare.zh-CN';
import { sqliteTableTransferZh as transfer } from '../../src/renderer/locales/sqliteTableTransfer.zh-CN';
import { sqliteZh } from '../../src/renderer/locales/sqlite.zh-CN';
import { sqliteBatchSyncZh as batchSync } from '../../src/renderer/locales/sqliteBatchSync.zh-CN';
import { zh } from '../../src/renderer/locales/zh-CN';
import { sqliteDataCompareZh as text, sqliteDataSyncZh as sync } from '../../src/shared/sqliteDataCompare';
import { dataCompareReportSchema, dataCompareReportZh as reportText } from '../../src/shared/dataCompareReport';

test.skip(process.env.DBARK_SQLITE_DATA_COMPARE_NATIVE !== '1', '须显式启用 SQLite 数据比较专项');
test.use({ preserveOnUnconfirmedExit: true, trace: 'off', screenshot: 'off', video: 'off' });

test('对象树标记来源表，中央列表打开比较和传输，关闭不写入且重新加载不保留标记', async ({}, info) => {
  if (!['darwin', 'win32'].includes(process.platform) || info.config.workers !== 1 || info.retry ||
      process.env.DBARK_INTEGRATION_ENABLED !== '0' || ['DBARK_EXECUTABLE_PATH', 'DBARK_DEV_URL', 'DBARK_USER_DATA'].some(key => process.env[key]))
    throw Error('只允许隔离的源码 Electron SQLite 比较专项');
  const { page, application } = ownedDesktopResources(info);
  const paths = ['左', '右'].map(name => join(dataDir, name + '.sqlite'));
  const left = '订单.明细', right = '对照表';
  for (const [index, path] of paths.entries()) {
    const database = new DatabaseSync(path);
    try {
      database.exec(`CREATE TABLE "${left}"(id INTEGER PRIMARY KEY, memo TEXT);
        INSERT INTO "${left}" VALUES (1, '相同'),(2,'${index}');
        CREATE TABLE inventory(shop INTEGER, sku INTEGER, qty INTEGER);
        CREATE UNIQUE INDEX "${index ? '仓库商品' : '商品库存'}" ON inventory(${index ? 'sku,shop' : 'shop,sku'});
        INSERT INTO inventory VALUES (1, 21, ${index}),(1, 22, 5);
        CREATE TABLE "${right}"(id INTEGER PRIMARY KEY, memo TEXT);
        INSERT INTO "${right}" VALUES (3,'保留')`);
      if (!index) database.exec(`CREATE TABLE orders(shop INTEGER, sku INTEGER, note TEXT, PRIMARY KEY(sku, shop));
        INSERT INTO orders VALUES (1, 21, '来源');
        CREATE UNIQUE INDEX partial_key ON orders(shop) WHERE sku > 0;
        CREATE UNIQUE INDEX computed_key ON orders(shop, lower(note))`);
      else database.exec(`CREATE TABLE records(product INTEGER, shop INTEGER, note TEXT);
        CREATE UNIQUE INDEX "分店和产品" ON records(shop, product);
        INSERT INTO records VALUES (21, 1, '目标')`);
      for (let i = 10; i < 50; i++) database.exec('CREATE TABLE ledger_' + i + '(id INTEGER PRIMARY KEY)');
    } finally { database.close(); }
  }
  try {
    await application.evaluate(({ dialog }, paths) => {
      const original = dialog.showOpenDialog;
      dialog.showOpenDialog = (async (...args: unknown[]) => {
        const path = paths.shift(), options = args.at(-1) as Electron.OpenDialogOptions;
        if (!path || !options.filters?.[0]?.extensions.includes('sqlite')) throw Error('未授权的文件选择');
        if (!paths.length) dialog.showOpenDialog = original;
        return { canceled: false, filePaths: [path] };
      }) as typeof original;
    }, paths);
    await page.evaluate(async () => {
      for (const id of ['left', 'right']) {
        const picked = await window.dbark.invoke('files.choose', { purpose: 'sqlite-database', sqliteConnectionId: id });
        if (!picked) throw Error('未选择测试文件');
        await window.dbark.invoke('connections.save', { id, dialect: 'sqlite', name: id, group: '', color: '#123456',
          sqlite: { fileToken: picked.token, readOnly: id === 'left', busyTimeoutMs: 1000 } });
      }
      const settings = await window.dbark.invoke('settings.get', {});
      await window.dbark.invoke('settings.save', { ...settings, activeTabId: 'objects', tabs: [
        { id: 'objects', title: '目标对象', kind: 'objects', connectionId: 'right', database: 'main', objectCategory: 'table' },
      ] });
    });
    await page.reload();
    const source = await tableMenu(page, 'left', 'main', left);
    const target = await tableMenu(page, 'right', 'main', left, true);
    const other = await tableMenu(page, 'right', 'main', right, true);
    const strip = page.getByRole('group', { name: menu.source, exact: true });
    await source.element.locator(':scope > .tree-label').press('Shift+F10');
    await page.getByRole('menuitem', { name: menu.setSource, exact: true }).click();
    await expect(strip).toContainText(menu.sourceLabel('left', 'main', left));
    await source.action('clearSource');
    await expect(strip).toHaveCount(0);
    await source.action('setSource');
    await page.locator('.sidebar .connection-row > .tree-label').filter({ hasText: 'left' }).click();
    await target.action('compareData');
    const data = page.getByRole('dialog', { name: text.title, exact: true });
    await expect(data.getByLabel(text.source + text.connection, { exact: true })).toHaveValue('left');
    await expect(data.getByLabel(text.target + text.connection, { exact: true })).toHaveValue('right');
    await data.getByRole('button', { name: text.run, exact: true }).click();
    await expect(data.getByRole('status')).toContainText('相同 1 · 仅左侧 0 · 仅右侧 0 · 字段值不同 1');
    await data.getByRole('button', { name: batch.open, exact: true }).click();
    const overview = page.getByRole('dialog', { name: batch.title, exact: true });
    const row = (name: string) => overview.getByRole('table', { name: batch.result, exact: true })
      .getByRole('row').filter({ has: page.getByRole('cell', { name, exact: true }) });
    // 42 对候选超过剩余的 31 个名额。只有明确加入的表对才进入比较，翻页、搜索及取消都不能暗中加表。
    const directory = overview.getByRole('region', { name: rules.title, exact: true });
    const match = overview.getByRole('button', { name: batch.match, exact: true });
    const search = directory.getByLabel(rules.search, { exact: true });
    await match.click();
    await expect(directory).toContainText(rules.overflow(42, 31));
    await directory.getByRole('button', { name: rules.fill, exact: true }).click();
    await expect(directory.getByRole('status')).toHaveText(rules.summary(31, 31, 21));
    await directory.getByRole('button', { name: rules.cancel, exact: true }).click();
    await expect(overview.getByRole('table', { name: batch.result }).locator('tbody tr')).toHaveCount(1);
    await match.click();
    await search.fill('ledger_');
    const choice = (name: string) => directory.getByLabel(rules.choose(name, name), { exact: true });
    await choice('ledger_10').check();
    await directory.getByRole('button', { name: rules.next, exact: true }).click();
    await choice('ledger_21').check();
    await search.fill('ledger_21');
    await expect(directory.getByRole('status')).toHaveText(rules.summary(2, 31, 1));
    await directory.getByRole('button', { name: rules.apply, exact: true }).click();
    for (const name of ['ledger_10', 'ledger_21']) await row(name).getByRole('button', { name: batch.remove, exact: true }).click();
    await overview.getByRole('button', { name: rules.open, exact: true }).click();
    await directory.getByLabel(rules.sourcePrefix, { exact: true }).fill('ledger_1');
    await directory.getByLabel(rules.targetPrefix, { exact: true }).fill('ledger_4');
    await directory.getByLabel(rules.choose('ledger_10', 'ledger_40'), { exact: true }).check();
    await directory.getByLabel(rules.targetPrefix, { exact: true }).fill('ledger_3');
    await expect(directory.getByRole('button', { name: rules.apply, exact: true })).toBeDisabled();
    await search.fill('ledger_3');
    await directory.getByRole('button', { name: rules.select, exact: true }).click();
    await expect(directory.getByRole('status')).toHaveText(rules.summary(10, 31, 0));
    await directory.screenshot({ path: info.outputPath('按表名规则配对.png') });
    await directory.getByRole('button', { name: rules.cancel, exact: true }).click();
    await expect(overview.getByRole('table', { name: batch.result }).locator('tbody tr')).toHaveCount(1);
    for (const [a, b] of [['inventory', 'inventory'], ['orders', 'records']]) {
      await overview.getByLabel(batch.source, { exact: true }).selectOption(a);
      await overview.getByLabel(batch.target, { exact: true }).selectOption(b);
      await overview.getByRole('button', { name: batch.add, exact: true }).click();
    }
    const compareAll = overview.getByRole('button', { name: batch.run, exact: true });
    const openKeys = overview.getByRole('button', { name: keys.open, exact: true });
    const picker = overview.getByRole('region', { name: keys.open, exact: true });
    const inventory = picker.getByRole('region', { name: 'inventory → inventory', exact: true });
    const custom = picker.getByRole('region', { name: 'orders → records', exact: true });
    const include = row('inventory').getByRole('checkbox', { name: batchSync.includePair('inventory', 'inventory'), exact: true });
    await include.uncheck();
    await compareAll.click();
    await expect(row('inventory')).toContainText(batch.failed);
    await expect(row('orders')).toContainText(batch.failed);
    await openKeys.click();
    await expect(picker.getByRole('status')).toHaveText(keys.summary(2, 3, 0));
    await page.keyboard.press('Escape');
    await expect(row('inventory')).toContainText(batch.failed);
    await expect(row('inventory').getByRole('button', { name: batch.editFields, exact: true })).toBeVisible();
    await openKeys.click();
    await expect(inventory).toContainText(mapping.plan('sku → sku，shop → shop', 3));
    await expect(custom).toContainText(keys.choose);
    await picker.getByRole('button', { name: keys.deselect, exact: true }).click();
    const applyKeys = picker.getByRole('button', { name: keys.apply, exact: true });
    await expect(applyKeys).toBeDisabled();
    await picker.getByRole('button', { name: keys.selectRecommended, exact: true }).click();
    await picker.getByLabel(keys.choosePair(left, left), { exact: true }).uncheck();
    await custom.getByLabel(mapping.sourceKey, { exact: true }).selectOption('0');
    await expect(custom).toContainText(mapping.missing);
    await custom.getByLabel(mapping.targetKey, { exact: true }).selectOption('0');
    await expect(custom).toContainText(mapping.ordered);
    await expect(custom.getByLabel(keys.choosePair('orders', 'records'), { exact: true })).not.toBeChecked();
    await custom.getByLabel(keys.choosePair('orders', 'records'), { exact: true }).check();
    await expect(picker.getByRole('status')).toHaveText(keys.summary(2, 3, 0));
    await picker.screenshot({ path: info.outputPath('多表匹配键预览.png') });
    await applyKeys.click();
    await expect(row(left)).toContainText('相同 1 · 仅左侧 0 · 仅右侧 0 · 字段值不同 1');
    await expect(row('inventory')).toContainText(batch.pending);
    await expect(row('orders')).toContainText(batch.pending);
    await expect(include).not.toBeChecked();
    await compareAll.click();
    await expect(row('inventory')).toContainText('相同 1 · 仅左侧 0 · 仅右侧 0 · 字段值不同 1');
    await expect(row('orders')).toContainText('相同 0 · 仅左侧 0 · 仅右侧 0 · 字段值不同 1');
    await openKeys.click();
    await expect(picker.getByRole('status')).toHaveText(keys.summary(1, 1, 2));
    await expect(custom).toHaveCount(0);
    await picker.getByRole('button', { name: keys.cancel, exact: true }).click();
    // 数据比较容纳 32 对，SQLite 两个目的窗口只允许 16 对。核对两个分组的真实窗口，不能静默丢表。
    await match.click();
    await search.fill('ledger_');
    await directory.getByRole('button', { name: rules.fill, exact: true }).click();
    await directory.getByRole('button', { name: rules.apply, exact: true }).click();
    const list = overview.getByRole('table', { name: batch.result, exact: true }).locator('tbody tr>td:nth-child(2)');
    await expect(list).toHaveCount(32);
    const original = await list.allTextContents();
    const partial = overview.getByRole('region', { name: subset.open, exact: true });
    const action = (name: string) => partial.getByRole('button', { name, exact: true });
    await overview.getByRole('button', { name: batch.openTransferDraft, exact: true }).click();
    await expect(partial).toContainText(subset.transferLimit(16));
    await action(subset.select).click();
    await expect(action(subset.transfer)).toBeDisabled();
    await expect(action(subset.structure)).toBeDisabled();
    await expect(action(subset.compare)).toBeEnabled();
    await action(subset.group(17, 32)).click();
    await expect(partial.getByRole('status')).toHaveText(subset.summary(16, 32));
    await action(subset.transfer).click();
    const selectedDraft = page.getByRole('dialog', { name: transfer.title, exact: true });
    for (const [i, table] of original.entries()) {
      await expect(selectedDraft.getByLabel(transfer.name(table), { exact: true })).toHaveCount(i < 16 ? 0 : 1);
    }
    await selectedDraft.getByRole('button', { name: batch.backToDataComparison, exact: true }).click();
    await expect(list).toHaveText(original);
    await expect(include).not.toBeChecked();
    await overview.getByRole('button', { name: batch.comparePairedStructures, exact: true }).click();
    await expect(partial).toContainText(subset.structureLimit(16));
    await action(subset.group(1, 16)).click();
    await action(subset.structure).click();
    const selectedStructure = page.getByRole('dialog', { name: structureBatch.title, exact: true });
    await expect(selectedStructure).toContainText(structureBatch.selected(16));
    await expect(selectedStructure.getByLabel(structureBatch.select('inventory'), { exact: true })).toBeChecked();
    await selectedStructure.getByRole('button', { name: batch.backToDataComparison, exact: true }).click();
    await expect(list).toHaveText(original);
    await expect(include).not.toBeChecked();
    await overview.getByRole('button', { name: batch.return, exact: true }).click();
    await data.getByRole('button', { name: text.close, exact: true }).click();
    await other.action('compareStructure');
    const schema = page.getByRole('dialog', { name: structure.title, exact: true });
    await expect(schema.getByLabel(structure.source + structure.table, { exact: true })).toHaveValue(left);
    await expect(schema.getByLabel(structure.target + structure.table, { exact: true })).toHaveValue(right);
    await schema.getByRole('button', { name: structure.compare, exact: true }).click();
    await expect(schema.getByRole('row').filter({ hasText: structure.tableChanged }).locator('pre'))
      .toHaveText([left, right].map(name => `CREATE TABLE "${name}"(id INTEGER PRIMARY KEY, memo TEXT)`));
    await schema.getByRole('button', { name: structure.close, exact: true }).click();
    await other.action('transferData');
    const draft = page.getByRole('dialog', { name: transfer.title, exact: true });
    await expect(draft.getByLabel(transfer.name(left), { exact: true })).toHaveValue(right);
    await expect(draft.getByLabel(transfer.source, { exact: true })).toHaveValue('left');
    await expect(draft.getByLabel(transfer.target, { exact: true })).toHaveValue('right');
    await draft.getByRole('button', { name: transfer.close, exact: true }).click();
    await other.action('changeSource');
    await expect(strip).toContainText(menu.sourceLabel('right', 'main', right));
    const readonly = await tableMenu(page, 'left', 'main', left);
    await expect(await sidebarMenuItem(readonly.element, { name: menu.transferData, exact: true })).toBeDisabled();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await strip.getByRole('button', { name: menu.clearSource }).click();
    await expect(strip).toHaveCount(0);
    const orders = await tableMenu(page, 'left', 'main', 'orders');
    const records = await tableMenu(page, 'right', 'main', 'records');
    await orders.action('setSource');
    await records.action('compareData');
    await data.getByText(mapping.title, { exact: true }).click();
    await data.getByRole('button', { name: mapping.readKeys, exact: true }).click();
    const leftKey = data.getByLabel(mapping.sourceKey, { exact: true });
    const rightKey = data.getByLabel(mapping.targetKey, { exact: true });
    const useKey = data.getByRole('button', { name: mapping.useKey, exact: true });
    await expect(leftKey.locator('option')).toHaveText([mapping.automatic, mapping.keyName(true, '', ['sku', 'shop'])]);
    await expect(rightKey.locator('option')).toHaveText([mapping.automatic, mapping.keyName(false, '分店和产品', ['shop', 'product'])]);
    await expect(useKey).toBeDisabled();
    await expect(data.getByText(mapping.missing, { exact: true })).toBeVisible();
    await rightKey.selectOption('0');
    await expect(data.getByText(mapping.ordered, { exact: true })).toBeVisible();
    await expect(useKey).toBeInViewport({ ratio: 1 });
    await expect(page.getByText(menu.sourceHint, { exact: true })).toHaveCount(0);
    await data.screenshot({ path: info.outputPath('SQLite联合键配对.png') });
    await expect(data.getByText(mapping.plan('shop → shop，sku → product', 3), { exact: true })).toBeVisible();
    await expect(data.getByRole('checkbox', { name: mapping.key + ' shop', exact: true })).toHaveCount(0);
    await useKey.click();
    for (const name of ['shop', 'sku']) await expect(data.getByRole('checkbox', { name: mapping.key + ' ' + name, exact: true })).toBeChecked();
    await expect(data.getByRole('checkbox', { name: mapping.key + ' note', exact: true })).not.toBeChecked();
    await data.getByRole('button', { name: text.run, exact: true }).click();
    await expect(data.getByRole('status').filter({ hasText: mapping.keyLabel })).toContainText('仅左侧 0 · 仅右侧 0 · 字段值不同 1');
    await data.getByRole('button', { name: text.close, exact: true }).click();
    await orders.action('clearSource');
    await readonly.action('setSource');
    await page.reload();
    await expect(page.locator('.object-browser:visible')).toBeVisible();
    await expect(strip).toHaveCount(0);
    const actual = new DatabaseSync(paths[1], { readOnly: true });
    try {
      expect(actual.prepare('SELECT * FROM "对照表"').all()).toEqual([{ id: 3, memo: '保留' }]);
      expect(actual.prepare('SELECT qty FROM inventory ORDER BY sku').all()).toEqual([{ qty: 1 }, { qty: 5 }]);
      expect(actual.prepare('SELECT note FROM records').all()).toEqual([{ note: '目标' }]);
    }
    finally { actual.close(); }
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
});

test('在真实窗口比较同库及跨文件表，并按差异类型翻页、预览及同步所选行', async ({}, info) => {
  if (!['darwin', 'win32'].includes(process.platform) || info.config.workers !== 1 || info.retry ||
      process.env.DBARK_INTEGRATION_ENABLED !== '0' || ['DBARK_EXECUTABLE_PATH', 'DBARK_DEV_URL', 'DBARK_USER_DATA'].some(key => process.env[key]))
    throw Error('只允许隔离的源码 Electron SQLite 比较专项');
  const { page, application } = ownedDesktopResources(info);
  const own = () => { if (ownedDesktopResources(info).page !== page) throw Error('本例窗口归属已变化'); };
  const directory = join(dataDir, 'compare-fixture'), left = join(directory, '左侧.sqlite'), right = join(directory, '右侧.sqlite');
  await mkdir(directory);
  const create = 'CREATE TABLE ledger(id INTEGER PRIMARY KEY, value, note TEXT);';
  const insert = (text: string) => `WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<26) INSERT INTO ledger SELECT i,i,'${text}' FROM n;`;
  function seed(path: string, sql: string) {
    const db = new DatabaseSync(path);
    try { db.exec(sql); } finally { db.close(); }
  }
  seed(left, create + insert('来源') + "INSERT INTO ledger VALUES(9223372036854775807,X'00FF80',NULL),(101,NULL,'仅左'); CREATE TABLE mirror(id INTEGER PRIMARY KEY, value, note TEXT); INSERT INTO mirror SELECT * FROM ledger; CREATE TABLE without_key(id); CREATE TABLE mapped_source(code, raw, ignored); INSERT INTO mapped_source VALUES(9223372036854775807,X'00FF80','仅左字段');");
  seed(right, create + insert('目标') + "INSERT INTO ledger VALUES(9223372036854775807,X'00FF81',NULL),(102,NULL,'仅右'); CREATE TABLE without_key(id); CREATE TABLE renamed(id INTEGER PRIMARY KEY, value, note TEXT); CREATE TABLE mapped_target(identifier, payload, local_note TEXT DEFAULT '保留'); INSERT INTO mapped_target(identifier,payload) VALUES(9223372036854775807,X'00FF81');");
  seed(left, "ALTER TABLE mapped_source ADD COLUMN scope TEXT; UPDATE mapped_source SET scope='命中';");
  seed(right, "ALTER TABLE mapped_target ADD COLUMN scope TEXT; UPDATE mapped_target SET scope='未命中'; CREATE TABLE overflow(id INTEGER PRIMARY KEY,value,note TEXT); WITH RECURSIVE seq(id) AS (VALUES(1) UNION ALL SELECT id+1 FROM seq WHERE id<10001) INSERT INTO overflow(id) SELECT id FROM seq;");
  seed(left, "CREATE TABLE batch_pick_left_a(id INTEGER PRIMARY KEY,qty INTEGER,memo TEXT); INSERT INTO batch_pick_left_a VALUES(1,20,'左');" +
    "CREATE TABLE batch_pick_left_b(code INTEGER PRIMARY KEY,raw TEXT,note TEXT); INSERT INTO batch_pick_left_b VALUES(2,'新载荷','新备注');");
  seed(right, "CREATE TABLE batch_pick_right_a(id INTEGER PRIMARY KEY,qty INTEGER,memo TEXT); INSERT INTO batch_pick_right_a VALUES(1,10,'右');" +
    "CREATE TABLE batch_pick_right_b(identifier INTEGER PRIMARY KEY,payload TEXT,label TEXT); INSERT INTO batch_pick_right_b VALUES(2,'旧载荷','旧备注');");
  try {
    // 仅代填系统文件选择，两条保存连接及比较操作经过真实 IPC 和 SQLite utility。
    await application.evaluate(({ dialog }, files) => {
      const original = dialog.showOpenDialog, paths = [files.left, files.right];
      dialog.showOpenDialog = (async (...args: unknown[]) => {
        const options = args.at(-1) as Electron.OpenDialogOptions;
        if (options.title !== '选择SQLite数据库文件' || !paths.length) throw Error('非本例 SQLite 文件选择');
        const path = paths.shift()!;
        if (!paths.length) dialog.showOpenDialog = original;
        return { canceled: false, filePaths: [path] };
      }) as typeof original;
    }, { left, right });
    const connect = async (name: string, path: string) => {
      await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: zh.common.newConnection, exact: true }, own)).click();
      const form = page.getByRole('dialog', { name: zh.common.newConnection, exact: true });
      await form.getByLabel(zh.connections.text006, { exact: true }).fill(name);
      await expect(form.locator('select')).toHaveCount(1);
      await form.locator('select').selectOption('sqlite');
      await form.getByRole('button', { name: sqliteZh.choose, exact: true }).click();
      await expect(form.locator('input[readonly]')).toHaveValue(basename(path));
      if (path === right) await form.getByRole('checkbox', { name: sqliteZh.readOnly, exact: true }).uncheck();
      await form.getByRole('button', { name: zh.connections.text036, exact: true }).click();
      await expect(form).toBeHidden();
    };
    await connect('比较左库', left);
    await connect('比较右库', right);
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: text.title, exact: true }, own)).click();
    const modal = page.getByRole('dialog', { name: text.title, exact: true });
    const choose = async (label: string, profile: string, table: string) => {
      await modal.getByLabel(label + text.connection, { exact: true }).selectOption({ label: profile });
      await modal.getByLabel(label + text.table, { exact: true }).selectOption({ label: table });
    };
    await choose(text.source, '比较左库', 'ledger');
    await choose(text.target, '比较左库', 'mirror');
    const run = modal.getByRole('button', { name: text.run, exact: true });
    await run.click();
    await expect(modal.getByText(text.singleSnapshot, { exact: true })).toBeVisible();
    await expect(modal.getByRole('status')).toContainText('相同 28');

    await choose(text.source, '比较左库', 'mapped_source');
    await choose(text.target, '比较右库', 'mapped_target');
    if (!await modal.getByLabel(mapping.source, { exact: true }).isVisible()) await modal.getByText(mapping.title, { exact: true }).click();
    const mapField = async (source: string, target: string, key: boolean) => {
      await modal.getByLabel(mapping.source, { exact: true }).selectOption(source);
      await modal.getByLabel(mapping.target, { exact: true }).selectOption(target);
      await modal.getByRole('button', { name: mapping.add, exact: true }).click();
      if (key) await modal.getByRole('checkbox', { name: mapping.key + ' ' + source, exact: true }).check();
    };
    await mapField('code', 'identifier', true);
    await mapField('raw', 'payload', false);
    await run.click();
    await expect(modal.getByRole('status')).toContainText('字段值不同 1');
    await expect(modal.getByRole('button', { name: sync.preview, exact: true })).toBeDisabled();
    await modal.getByRole('button', { name: text.detail, exact: true }).click();
    const mappedDetails = modal.getByRole('table', { name: text.detail, exact: true });
    await expect(mappedDetails).toContainText('raw → payload');
    await expect(mappedDetails).toContainText('AP+A');
    await expect(mappedDetails).toContainText('AP+B');
    await page.screenshot({ path: info.outputPath('SQLite字段映射.png') });
    await modal.getByText(profiles.title, { exact: true }).click();
    await modal.getByLabel(profiles.name, { exact: true }).fill('异名字段');
    await modal.getByRole('button', { name: profiles.add, exact: true }).click();
    await expect(modal.getByText(profiles.saved, { exact: true })).toBeVisible();
    await modal.getByRole('button', { name: mapping.reset, exact: true }).click();
    await modal.getByRole('button', { name: profiles.apply, exact: true }).click();
    await expect(modal.getByText(profiles.applied, { exact: true })).toBeVisible();
    await expect(modal.getByRole('checkbox', { name: mapping.key + ' code', exact: true })).toBeChecked();
    await modal.getByRole('button', { name: profiles.swap, exact: true }).click();
    await run.click();
    await expect(modal.getByRole('status')).toContainText('字段值不同 1');
    await modal.getByRole('button', { name: text.detail, exact: true }).click();
    const swapped = mappedDetails.getByRole('row').filter({ hasText: 'payload → raw' });
    await expect(swapped.getByRole('cell').first()).toContainText('AP+B');
    await expect(swapped.getByRole('cell').last()).toContainText('AP+A');
    await modal.getByRole('button', { name: profiles.swap, exact: true }).click();
    await modal.getByText(profiles.title, { exact: true }).click();
    seed(right, 'INSERT INTO mapped_target SELECT * FROM mapped_target');
    await run.click();
    await expect(modal.getByRole('alert')).toContainText('重复主键');
    seed(right, 'DELETE FROM mapped_target WHERE rowid=2; INSERT INTO mapped_target(identifier,payload) VALUES(NULL,NULL)');
    await run.click();
    await expect(modal.getByRole('alert')).toContainText('NULL 主键');
    seed(right, 'DELETE FROM mapped_target WHERE identifier IS NULL');
    await choose(text.source, '比较左库', 'ledger');
    await choose(text.target, '比较右库', 'ledger');
    await modal.getByRole('button', { name: batch.open, exact: true }).click();
    const overview = page.getByRole('dialog', { name: batch.title, exact: true });
    const result = overview.getByRole('table', { name: batch.result, exact: true });
    const pairRow = (name: string) => result.getByRole('row').filter({ has: page.getByRole('cell', { name, exact: true }) });
    await overview.getByRole('button', { name: batch.match, exact: true }).click();
    await overview.getByLabel(batch.source, { exact: true }).selectOption('mirror');
    await overview.getByLabel(batch.target, { exact: true }).selectOption('renamed');
    await overview.getByRole('button', { name: batch.add, exact: true }).click();
    await overview.getByLabel(batch.source, { exact: true }).selectOption('mapped_source');
    await overview.getByLabel(batch.target, { exact: true }).selectOption('mapped_target');
    await overview.getByRole('button', { name: batch.add, exact: true }).click();
    const ledger = pairRow('ledger');
    await ledger.getByRole('button', { name: batch.editFields, exact: true }).click();
    const ledgerFields = overview.getByRole('region', { name: batch.fieldEditor('ledger', 'ledger'), exact: true });
    await ledgerFields.getByRole('button', { name: mapping.readKeys, exact: true }).click();
    await expect(ledgerFields.getByText(mapping.plan('id → id', 3), { exact: true })).toBeVisible();
    await ledgerFields.getByRole('button', { name: mapping.useKey, exact: true }).click();
    await expect(ledgerFields.getByRole('checkbox', { name: mapping.key + ' id', exact: true })).toBeChecked();
    await ledgerFields.getByRole('button', { name: mapping.reset, exact: true }).click();
    await ledger.getByRole('button', { name: batch.finishFields, exact: true }).click();
    const mappedRow = pairRow('mapped_source');
    await mappedRow.getByRole('button', { name: batch.editFields, exact: true }).click();
    const editor = overview.getByRole('region', { name: batch.fieldEditor('mapped_source', 'mapped_target'), exact: true });
    const batchRun = overview.getByRole('button', { name: batch.run, exact: true });
    for (const [source, target] of [['code', 'identifier'], ['raw', 'payload']]) {
      await editor.getByLabel(mapping.source, { exact: true }).selectOption(source);
      await editor.getByLabel(mapping.target, { exact: true }).selectOption(target);
      await editor.getByRole('button', { name: mapping.add, exact: true }).click();
    }
    await expect(mappedRow).toContainText(batch.needsKey);
    await expect(batchRun).toBeDisabled();
    await editor.getByRole('checkbox', { name: mapping.key + ' code', exact: true }).check();
    await mappedRow.getByRole('button', { name: batch.finishFields, exact: true }).click();
    const profilePanel = overview.locator('details').filter({ hasText: batchProfiles.title });
    const applyBatch = profilePanel.getByRole('button', { name: batchProfiles.apply, exact: true });
    await mappedRow.getByRole('checkbox', { name: batchSync.includePair('mapped_source', 'mapped_target'), exact: true }).uncheck();
    await overview.getByText(batchProfiles.title, { exact: true }).click();
    await profilePanel.getByLabel(batchProfiles.name, { exact: true }).fill('盘点');
    await profilePanel.getByRole('button', { name: batchProfiles.add, exact: true }).click();
    await expect(profilePanel.getByText(batchProfiles.saved, { exact: true })).toBeVisible();
    await overview.getByRole('button', { name: batch.run, exact: true }).click();
    await expect(pairRow('ledger')).toContainText('仅左侧 1 · 仅右侧 1 · 字段值不同 27');
    await expect(pairRow('without_key')).toContainText('显式主键');
    await expect(pairRow('mirror')).toContainText('仅左侧 28 · 仅右侧 0 · 字段值不同 0');
    await expect(mappedRow).toContainText('相同 0 · 仅左侧 0 · 仅右侧 0 · 字段值不同 1');
    await mappedRow.getByRole('button', { name: batch.customFields(2), exact: true }).click();
    await expect(editor.getByRole('checkbox', { name: mapping.key + ' code', exact: true })).toBeChecked();
    await editor.scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath('SQLite多表字段映射.png') });
    await mappedRow.getByRole('button', { name: batch.finishFields, exact: true }).click();
    await mappedRow.getByRole('button', { name: batch.review, exact: true }).click();
    await run.click();
    await expect(modal.getByRole('status')).toContainText('字段值不同 1');
    await expect(modal.getByRole('button', { name: sync.preview, exact: true })).toBeDisabled();
    await modal.getByRole('button', { name: text.detail, exact: true }).click();
    await expect(mappedDetails).toContainText('raw → payload');
    await modal.getByRole('button', { name: text.close, exact: true }).click();
    await expect(mappedRow).toContainText(batch.pending);
    await pairRow('ledger').getByRole('button', { name: batch.review, exact: true }).click();
    await expect(modal.getByLabel(text.source + text.table, { exact: true })).toHaveValue('ledger');
    await expect(modal.getByLabel(text.target + text.table, { exact: true })).toHaveValue('ledger');
    await expect(modal.getByRole('status')).toHaveCount(0);
    await run.click();
    await expect(modal.getByRole('status')).toContainText('字段值不同 27');
    await modal.getByRole('button', { name: text.close, exact: true }).click();
    await expect(pairRow('ledger')).toContainText(batch.pending);
    await expect(pairRow('mirror')).toContainText('仅左侧 28');
    await overview.getByRole('button', { name: profiles.swap, exact: true }).click();
    await expect(pairRow('mirror')).toContainText(batch.pending);
    await overview.getByRole('button', { name: batch.run, exact: true }).click();
    await expect(pairRow('mirror')).toContainText('仅左侧 0 · 仅右侧 28');
    await overview.getByText(batchProfiles.title, { exact: true }).click();
    await profilePanel.getByLabel(batchProfiles.select, { exact: true }).selectOption('盘点');
    await expect(mappedRow.getByRole('checkbox', { name: batchSync.includePair('mapped_target', 'mapped_source'), exact: true })).not.toBeChecked();
    await expect(mappedRow).toContainText('字段值不同 1');
    seed(right, 'ALTER TABLE mapped_target RENAME COLUMN payload TO moved_payload');
    await applyBatch.click();
    await expect(profilePanel.getByRole('alert')).toContainText('字段映射已失效');
    await expect(mappedRow).toContainText('字段值不同 1');
    seed(right, 'ALTER TABLE mapped_target RENAME COLUMN moved_payload TO payload');
    seed(right, 'ALTER TABLE renamed RENAME TO moved');
    await applyBatch.click();
    await expect(profilePanel.getByRole('alert')).toContainText('表映射已失效');
    await expect(pairRow('mirror')).toContainText('仅左侧 0 · 仅右侧 28');
    seed(right, 'ALTER TABLE moved RENAME TO renamed');
    await overview.getByRole('button', { name: batch.return, exact: true }).click();
    await modal.getByRole('button', { name: text.close, exact: true }).click();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: text.title, exact: true }, own)).click();
    await modal.getByRole('button', { name: batch.open, exact: true }).click();
    await expect(overview.getByText(batch.chooseScope, { exact: true })).toBeVisible();
    await overview.getByText(batchProfiles.title, { exact: true }).click();
    await profilePanel.getByLabel(batchProfiles.select, { exact: true }).selectOption('盘点');
    await applyBatch.click();
    await expect(profilePanel.getByText(batchProfiles.applied, { exact: true })).toBeVisible();
    await expect(overview.getByText(batch.pending, { exact: true })).toHaveCount(4);
    await expect(mappedRow.getByRole('button', { name: batch.customFields(2), exact: true })).toBeVisible();
    await expect(mappedRow.getByRole('checkbox', { name: batchSync.includePair('mapped_source', 'mapped_target'), exact: true })).not.toBeChecked();
    await expect(pairRow('mirror').getByRole('checkbox', { name: batchSync.includePair('mirror', 'renamed'), exact: true })).toBeChecked();
    await page.screenshot({ path: info.outputPath('SQLite多表方案.png') });
    await overview.getByRole('button', { name: batch.run, exact: true }).click();
    await expect(pairRow('mirror')).toContainText('仅左侧 28 · 仅右侧 0');
    await expect(mappedRow).toContainText('字段值不同 1');
    await overview.getByRole('button', { name: batch.return, exact: true }).click();
    await choose(text.source, '比较左库', 'ledger');
    await choose(text.target, '比较右库', 'ledger');
    await run.click();
    await expect(modal.getByText(text.splitSnapshot, { exact: true })).toBeVisible();
    await expect(modal.getByRole('status')).toContainText('仅左侧 1 · 仅右侧 1 · 字段值不同 27');
    await modal.getByLabel(text.kind, { exact: true }).selectOption('different');
    await expect(modal.getByText('1 / 2', { exact: true })).toBeVisible();
    await modal.getByRole('button', { name: text.next, exact: true }).click();
    await expect(modal.getByText('2 / 2', { exact: true })).toBeVisible();
    const precise = modal.getByRole('row').filter({ hasText: 'INTEGER 9223372036854775807' });
    await precise.getByRole('button', { name: text.detail, exact: true }).click();
    const detail = modal.getByRole('table', { name: text.detail, exact: true });
    await expect(detail).toBeInViewport();
    await expect(detail).toContainText('BLOB Base64 AP+A');
    await expect(detail).toContainText('BLOB Base64 AP+B');
    await page.screenshot({ path: info.outputPath('SQLite数据比较.png') });

    await modal.getByLabel(text.filterColumn, { exact: true }).fill('id');
    await modal.getByLabel(text.filterType, { exact: true }).selectOption('integer');
    await modal.getByLabel(text.filterValue, { exact: true }).fill('9223372036854775807');
    await modal.getByText(profiles.title, { exact: true }).click();
    await modal.getByLabel(profiles.name, { exact: true }).fill('精确整数');
    await modal.getByRole('button', { name: profiles.add, exact: true }).click();
    await expect(modal.getByText(profiles.saved, { exact: true })).toBeVisible();
    await modal.getByRole('button', { name: text.close, exact: true }).click();
    await expect(modal).toBeHidden();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: text.title, exact: true }, own)).click();
    await modal.getByText(profiles.title, { exact: true }).click();
    await modal.getByLabel(profiles.select, { exact: true }).selectOption('精确整数');
    await modal.getByRole('button', { name: profiles.apply, exact: true }).click();
    await expect(modal.getByText(profiles.applied, { exact: true })).toBeVisible();
    await expect(modal.getByLabel(text.filterValue, { exact: true })).toHaveValue('9223372036854775807');
    await expect(modal.getByLabel(text.filterType, { exact: true })).toHaveValue('integer');
    await expect(modal.getByRole('status')).toHaveCount(0);
    await page.screenshot({ path: info.outputPath('SQLite比较方案.png') });
    const swap = modal.getByRole('button', { name: profiles.swap, exact: true });
    await run.click();
    await expect(modal.getByRole('status')).toContainText('字段值不同 1');
    await swap.click();
    await expect(modal.getByRole('status')).toHaveCount(0);
    await run.click();
    await modal.getByRole('button', { name: text.detail, exact: true }).click();
    const reversed = modal.getByRole('table', { name: text.detail, exact: true }).getByRole('row').filter({ hasText: 'BLOB' });
    await expect(reversed.getByRole('cell').first()).toHaveText('BLOB Base64 AP+B');
    await expect(reversed.getByRole('cell').last()).toHaveText('BLOB Base64 AP+A');
    await swap.click();
    await run.click();
    await expect(modal.getByRole('status')).toContainText('左侧行数 1 · 右侧行数 1 · 相同 0 · 仅左侧 0 · 仅右侧 0 · 字段值不同 1');
    for (const [path, expected] of [[left, '00FF80'], [right, '00FF81']]) {
      const db = new DatabaseSync(path, { readOnly: true });
      try { expect(db.prepare('SELECT hex(value) AS value FROM ledger WHERE id=9223372036854775807').get()?.value).toBe(expected); }
      finally { db.close(); }
    }
    await expect(modal.getByText(text.matchedScope, { exact: true })).toBeVisible();
    await expect(modal.getByRole('button', { name: sync.preview, exact: true })).toBeDisabled();
    await modal.getByLabel(text.filterColumn, { exact: true }).clear();
    await run.click();
    await expect(modal.getByRole('status')).toContainText('字段值不同 27');
    for (const type of ['source-only', 'target-only']) {
      await modal.getByLabel(text.kind, { exact: true }).selectOption(type);
      await modal.getByRole('checkbox').check();
    }
    await modal.getByLabel(text.kind, { exact: true }).selectOption('different');
    await modal.getByRole('button', { name: text.next, exact: true }).click();
    await precise.getByRole('checkbox').check();
    await modal.getByRole('button', { name: sync.preview, exact: true }).click();
    await expect(modal.getByText('插入 1 · 更新 1 · 删除 1', { exact: true })).toBeVisible();
    const review = modal.getByRole('group', { name: sync.preview, exact: true });
    await expect(review.getByRole('listitem')).toHaveText(['插入　INTEGER 101', '删除　INTEGER 102', '更新　INTEGER 9223372036854775807']);
    const apply = modal.getByRole('button', { name: sync.apply, exact: true });
    await modal.getByLabel(sync.confirm, { exact: true }).fill('main.mirror');
    await expect(apply).toBeDisabled();
    await modal.getByLabel(sync.confirm, { exact: true }).fill('main.ledger');
    await expect(apply).toBeEnabled();
    await modal.getByLabel(sync.confirm, { exact: true }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath('SQLite差异同步预览.png') });
    await apply.click();
    await expect(modal.getByRole('status').filter({ hasText: '已确认提交' })).toBeVisible();
    const targetDb = new DatabaseSync(right, { readOnly: true });
    try {
      expect(targetDb.prepare('SELECT note FROM ledger WHERE id=101').get()?.note).toBe('仅左');
      expect(targetDb.prepare('SELECT note FROM ledger WHERE id=102').get()).toBeUndefined();
      expect(targetDb.prepare('SELECT hex(value) AS value FROM ledger WHERE id=9223372036854775807').get()?.value).toBe('00FF80');
      expect(targetDb.prepare('SELECT note FROM ledger WHERE id=1').get()?.note).toBe('目标');
    } finally { targetDb.close(); }
    await run.click();
    await expect(modal.getByRole('status')).toContainText('相同 2 · 仅左侧 0 · 仅右侧 0 · 字段值不同 26');

    await choose(text.target, '比较右库', 'overflow');
    await modal.getByLabel(text.filterColumn, { exact: true }).fill('id');
    await modal.getByLabel(text.filterType, { exact: true }).selectOption('integer');
    await modal.getByLabel(text.filterValue, { exact: true }).fill('10001');
    await run.click();
    await expect(modal.getByText(text.matchedScope, { exact: true })).toBeVisible();
    await expect(modal.getByRole('status')).toContainText('仅右侧 1');
    await expect(modal.getByRole('button', { name: sync.preview, exact: true })).toBeDisabled();

    const series = 'WITH RECURSIVE seq(id) AS (VALUES(1) UNION ALL SELECT id+1 FROM seq WHERE id<10001) ';
    seed(left, series + "INSERT INTO mapped_source SELECT id,X'AB','范围外','未命中' FROM seq");
    seed(right, series + "INSERT INTO mapped_target SELECT id,X'CD','范围外','未命中' FROM seq");
    await choose(text.source, '比较左库', 'mapped_source');
    await choose(text.target, '比较右库', 'mapped_target');
    await modal.getByLabel(text.filterColumn, { exact: true }).fill('scope');
    await modal.getByLabel(text.filterType, { exact: true }).selectOption('text');
    await modal.getByLabel(text.filterValue, { exact: true }).fill('命中');
    if (!await modal.getByLabel(mapping.source, { exact: true }).isVisible()) await modal.getByText(mapping.title, { exact: true }).click();
    await mapField('code', 'identifier', true);
    await mapField('raw', 'payload', false);
    await mapField('scope', 'scope', false);
    const readMapped = () => {
      const db = new DatabaseSync(right, { readOnly: true });
      try { return db.prepare('SELECT CAST(identifier AS TEXT) AS id, hex(payload) AS value, local_note, scope FROM mapped_target WHERE identifier=9223372036854775807').get(); }
      finally { db.close(); }
    };
    const prepareMapped = async (filtered = false) => {
      await run.click();
      await expect(modal.getByText(text.matchedScope, { exact: true })).toBeVisible();
      await expect(modal.getByRole('status')).toContainText('字段值不同 1');
      if (filtered) {
        await modal.getByLabel(resultText.changedField, { exact: true }).selectOption({ label: 'raw → payload' });
        await modal.getByText(resultText.valueFilter, { exact: true }).click();
        await modal.getByLabel(resultText.valueField, { exact: true }).selectOption({ label: 'raw → payload' });
        await modal.getByLabel(resultText.valueSide, { exact: true }).selectOption('target');
        await modal.getByLabel(resultText.valueQuery, { exact: true }).fill('ap+b');
        await expect(modal.getByText(resultText.matches(0), { exact: true })).toBeVisible();
        await modal.getByLabel(resultText.valueQuery, { exact: true }).fill('AP+B');
        await expect(modal.getByText(resultText.matches(1), { exact: true })).toBeVisible();
        const reportFile = info.outputPath('SQLite筛选差异.json');
        await application.evaluate(({ dialog, BrowserWindow }, input) => {
          const original = dialog.showSaveDialog;
          dialog.showSaveDialog = (async (...args: unknown[]) => {
            const options = args.at(-1) as Electron.SaveDialogOptions;
            if (!(args[0] instanceof BrowserWindow) || options.title !== input.title || options.defaultPath !== input.defaultPath)
              throw Error('非本例 SQLite 差异报告保存对话框');
            dialog.showSaveDialog = original;
            return { canceled: false, filePath: input.filePath };
          }) as typeof original;
        }, { filePath: reportFile, title: reportText.save, defaultPath: reportText.defaultName });
        await modal.getByRole('button', { name: reportText.save, exact: true }).click();
        await expect(modal.getByText(reportText.saved(1), { exact: true })).toBeVisible();
        const report = dataCompareReportSchema.parse(JSON.parse(await readFile(reportFile, 'utf8')));
        expect(report.scope).toEqual({ mode: 'filtered', kind: 'different', key: '', changedColumn: 1,
          valueSearch: { mode: 'contains', side: 'target', column: 1, query: 'AP+B' } });
        expect(report.columns[1]).toMatchObject({ source: 'raw', target: 'payload' });
        expect(report.differences).toHaveLength(1);
        await modal.getByRole('button', { name: resultText.selectOnlyChangedField('payload'), exact: true }).click();
      } else {
        await modal.getByRole('checkbox', { name: sync.select + ' INTEGER 9223372036854775807', exact: true }).check();
        await modal.getByRole('button', { name: text.detail, exact: true }).click();
        await modal.getByRole('checkbox', { name: resultText.updateField('scope'), exact: true }).uncheck();
        await expect(modal.getByRole('checkbox', { name: resultText.updateField('payload'), exact: true })).toBeDisabled();
      }
      await modal.getByRole('button', { name: sync.preview, exact: true }).click();
      await expect(review.getByRole('listitem')).toContainText(resultText.updateFieldSummary(['payload']));
      await modal.getByLabel(sync.confirm, { exact: true }).fill('main.mapped_target');
    };
    await prepareMapped();
    seed(right, "UPDATE mapped_target SET local_note='预览后编辑' WHERE identifier=9223372036854775807");
    await apply.click();
    await expect(modal.getByRole('alert')).toContainText('原记录已被其他操作修改');
    expect(readMapped()).toEqual({ id: '9223372036854775807', value: '00FF81', local_note: '预览后编辑', scope: '未命中' });
    await prepareMapped(true);
    await page.screenshot({ path: info.outputPath('SQLite自定义字段单表同步.png') });
    await apply.click();
    await expect(modal.getByRole('status').filter({ hasText: '已确认提交' })).toBeVisible();
    expect(readMapped()).toEqual({ id: '9223372036854775807', value: '00FF80', local_note: '预览后编辑', scope: '未命中' });
    const outside = new DatabaseSync(right, { readOnly: true });
    try {
      expect(outside.prepare("SELECT count(*) AS total FROM mapped_target WHERE local_note='范围外' AND payload=X'CD'").get()?.total).toBe(10001);
    } finally { outside.close(); }

    await choose(text.source, '比较左库', 'batch_pick_left_a');
    await choose(text.target, '比较右库', 'batch_pick_right_a');
    await modal.getByLabel(text.filterColumn, { exact: true }).clear();
    await modal.getByRole('button', { name: batch.open, exact: true }).click();
    await overview.getByLabel(batch.source, { exact: true }).selectOption('batch_pick_left_b');
    await overview.getByLabel(batch.target, { exact: true }).selectOption('batch_pick_right_b');
    await overview.getByRole('button', { name: batch.add, exact: true }).click();
    const mappedBatch = pairRow('batch_pick_left_b');
    await mappedBatch.getByRole('button', { name: batch.editFields, exact: true }).click();
    const batchEditor = overview.getByRole('region', { name: batch.fieldEditor('batch_pick_left_b', 'batch_pick_right_b') });
    for (const [source, target] of [['code', 'identifier'], ['raw', 'payload'], ['note', 'label']]) {
      await batchEditor.getByLabel(mapping.source, { exact: true }).selectOption(source);
      await batchEditor.getByLabel(mapping.target, { exact: true }).selectOption(target);
      await batchEditor.getByRole('button', { name: mapping.add, exact: true }).click();
    }
    await batchEditor.getByRole('checkbox', { name: mapping.key + ' code', exact: true }).check();
    await mappedBatch.getByRole('button', { name: batch.finishFields, exact: true }).click();
    await overview.getByRole('button', { name: batchSync.preview, exact: true }).click();
    const batchReview = overview.getByRole('group', { name: batchSync.previewTitle, exact: true });
    const batchError = overview.getByRole('alert');
    await expect(batchReview.or(batchError).first()).toBeVisible();
    expect(await batchError.allTextContents()).toEqual([]);
    await expect(batchReview).toContainText('更新 2');
    await batchReview.getByRole('button', { name: batchSync.clearAll, exact: true }).click();
    await batchReview.getByText(batchUpdateFieldsZh.batchCompareChooseUpdateFields, { exact: true }).click();
    const picker = batchReview.getByLabel(batchUpdateFieldsZh.batchCompareAddUpdateField, { exact: true });
    await picker.selectOption('qty');
    await picker.selectOption('label');
    await batchReview.getByRole('button', { name: batchUpdateFieldsZh.batchCompareApplyUpdateFields(2), exact: true }).click();
    await expect(batchReview.getByText(batchUpdateFieldsZh.batchCompareRestrictedAdded(2, 0, 0), { exact: true })).toBeVisible();
    for (const [id, unchanged, written] of [[1, 'memo', 'qty'], [2, 'payload', 'label']] as const) {
      await batchReview.getByRole('button', { name: batchSync.details + ' INTEGER ' + id, exact: true }).click();
      const detail = batchReview.getByRole('group', { name: batchSync.detailHeading, exact: true });
      await expect(detail.getByRole('checkbox', { name: resultText.updateField(unchanged), exact: true })).not.toBeChecked();
      await expect(detail.getByRole('checkbox', { name: resultText.updateField(written), exact: true })).toBeDisabled();
    }
    await overview.getByLabel(sync.confirm, { exact: true }).fill('main.batch_pick_right_a 等 2 张表');
    await overview.getByRole('button', { name: batchSync.apply, exact: true }).click();
    await expect(overview.getByRole('status').filter({ hasText: batchSync.confirmed })).toBeVisible();
    const batchTarget = new DatabaseSync(right, { readOnly: true });
    try {
      expect(batchTarget.prepare('SELECT qty,memo FROM batch_pick_right_a').get()).toEqual({ qty: 20, memo: '右' });
      expect(batchTarget.prepare('SELECT payload,label FROM batch_pick_right_b').get()).toEqual({ payload: '旧载荷', label: '新备注' });
    } finally { batchTarget.close(); }
    await overview.getByRole('button', { name: batch.return, exact: true }).click();
    expect(pageErrors).toEqual([]);
    await modal.getByRole('button', { name: text.close, exact: true }).click();
    await confirmOwnedDesktopExit(info);
  } catch (error) {
    retainOwnedDesktopResources(info);
    throw error;
  }
});
