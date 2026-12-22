import { mkdirSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { confirmOwnedDesktopExit, dataDir, desktop, expect, page, pageErrors, restartOwnedDesktop, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';
import { setDataCompareReportPath } from './data-compare-report-file-fixture';
import { sqliteDataTransferProfilesZh as profileText, sqliteTableTransferZh as text } from '../../src/renderer/locales/sqliteTableTransfer.zh-CN';
import { dataCompareBatchZh as comparison } from '../../src/renderer/locales/dataCompareBatch.zh-CN';
import { dataCompareMappingZh as mapping } from '../../src/renderer/locales/dataCompareMapping.zh-CN';
import { sqliteDataCompareZh as compareText, sqliteDataSyncZh } from '../../src/shared/sqliteDataCompare';
import { dataCompareResultZh as resultText } from '../../src/renderer/locales/dataCompareResult.zh-CN';
import { dataCompareBatchReportSchema, dataCompareExtractSchema, dataCompareReportSchema, dataCompareReportZh as reportText } from '../../src/shared/dataCompareReport';
import { batchDifferencesZh as browse } from '../../src/renderer/locales/dataCompareBatchDifferences.zh-CN';
import { sqliteTableBrowseZh as filters } from '../../src/renderer/locales/sqliteTableBrowse.zh-CN';
import { zh } from '../../src/renderer/locales/zh-CN';
import { dataTransferReceiptZh as receiptText } from '../../src/shared/dataTransferReceipt';
import { transferProfileFileSchema, transferProfileFileZh as fileText } from '../../src/shared/dataTransferProfileFile';
import { profileFileSlots } from '../../src/shared/profileFile';

test.use({ trace: 'off', screenshot: 'off', video: 'off', preserveOnUnconfirmedExit: true });
test.skip(process.env.DBARK_SQLITE_TABLE_TRANSFER_NATIVE_TEST !== '1', '需要显式启用离线 SQLite 批量传输专项');

/** 只为本用例的文件选择提供路径，使用真实的授权和连接保存 IPC。 */
async function openTransferConnections(sourcePath: string, targetPath: string, alternatePath?: string) {
  await desktop.evaluate(({ dialog, BrowserWindow }, paths) => {
    const original = dialog.showOpenDialog;
    // 只为本窗口的指定 SQLite 选择提供合成文件，原文件能力和 IPC 正常执行。
    dialog.showOpenDialog = (async (...args: unknown[]) => {
      const options = args.at(-1) as Electron.OpenDialogOptions;
      if (args[0] !== BrowserWindow.getAllWindows()[0] || !options.filters?.[0]?.extensions.includes('sqlite') || !paths.length)
        throw Error('只允许选择本例的合成 SQLite 文件');
      const path = paths.shift()!;
      if (!paths.length) dialog.showOpenDialog = original;
      return { canceled: false, filePaths: [path] };
    }) as typeof original;
  }, [sourcePath, targetPath, ...(alternatePath ? [alternatePath] : [])]);
  await page.evaluate(async ids => {
    for (const id of ids) {
      const file = await window.dbark.invoke('files.choose', { purpose: 'sqlite-database', sqliteConnectionId: id });
      if (!file) throw Error('本例文件未获授权');
      await window.dbark.invoke('connections.save', { id, name: id, dialect: 'sqlite', group: '', color: '#123456',
        sqlite: { fileToken: file.token, readOnly: id === 'transfer-source', busyTimeoutMs: 1000 } });
    }
  }, ['transfer-source', 'transfer-target', ...(alternatePath ? ['transfer-alternate'] : [])]);
  await page.reload();
}

test('从同文件数据比较传输异名字段，并在批量传输只补入缺失记录', async ({}, info) => {
  if (process.env.DBARK_INTEGRATION_ENABLED !== '0' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL)
    throw Error('只允许离线 SQLite 源码验收');
  const directory = realpathSync(dataDir), spare = join(directory, '空来源.sqlite'), path = join(directory, '同文件传输.sqlite');
  new DatabaseSync(spare).close();
  const setup = new DatabaseSync(path);
  try {
    setup.exec("CREATE TABLE incoming(id INTEGER PRIMARY KEY,note TEXT); INSERT INTO incoming VALUES(1,'选中'),(2,'未选');" +
      "CREATE TABLE archive(ref INTEGER PRIMARY KEY,label TEXT); CREATE TABLE retained(id INTEGER PRIMARY KEY,note TEXT);" +
      "INSERT INTO retained VALUES(1,'旧值')");
  } finally { setup.close(); }
  const rows = (sql: string) => {
    const check = new DatabaseSync(path, { readOnly: true });
    try { return check.prepare(sql).all(); } finally { check.close(); }
  };
  try {
    await openTransferConnections(spare, path);
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: compareText.title, exact: true })).click();
    const compare = page.getByRole('dialog', { name: compareText.title, exact: true });
    for (const [side, table] of [[compareText.source, 'incoming'], [compareText.target, 'archive']]) {
      await compare.getByLabel(side + compareText.connection, { exact: true }).selectOption('transfer-target');
      await compare.getByLabel(side + compareText.table, { exact: true }).selectOption(table);
    }
    await compare.getByLabel(compareText.filterColumn, { exact: true }).fill('id');
    await compare.getByLabel(compareText.filterType, { exact: true }).selectOption('integer');
    await compare.getByLabel(compareText.filterValue, { exact: true }).fill('1');
    await compare.getByText(mapping.title, { exact: true }).click();
    for (const [source, target] of [['id', 'ref'], ['note', 'label']]) {
      await compare.getByLabel(mapping.source, { exact: true }).selectOption(source);
      await compare.getByLabel(mapping.target, { exact: true }).selectOption(target);
      await compare.getByRole('button', { name: mapping.add, exact: true }).click();
    }
    await compare.getByRole('checkbox', { name: mapping.key + ' id', exact: true }).check();
    await compare.getByRole('button', { name: comparison.openTransferDraft, exact: true }).click();
    const transfer = page.getByRole('dialog', { name: text.title, exact: true });
    await expect(transfer.getByText(text.sameFileTransfer, { exact: true })).toBeVisible();
    await expect(transfer.getByLabel(text.name('incoming'), { exact: true })).toHaveValue('archive');
    const preview = transfer.getByRole('button', { name: text.preview, exact: true });
    const apply = transfer.getByRole('button', { name: text.apply, exact: true });
    await preview.click();
    const confirmation = transfer.getByLabel(text.confirmTable, { exact: true });
    await expect(confirmation).toHaveAttribute('placeholder', 'main.archive');
    expect(rows('SELECT * FROM archive')).toEqual([]);
    await confirmation.fill('main.archive');
    await apply.click();
    await expect(transfer.getByText('已向 1 张 SQLite 表追加 1 行', { exact: true })).toBeVisible();
    expect(rows('SELECT * FROM archive')).toEqual([{ ref: 1, label: '选中' }]);
    expect(rows('SELECT * FROM incoming ORDER BY id')).toEqual([{ id: 1, note: '选中' }, { id: 2, note: '未选' }]);
    await transfer.getByRole('button', { name: comparison.backToDataComparison, exact: true }).click();
    await expect(compare.getByLabel(compareText.filterValue, { exact: true })).toHaveValue('1');
    await compare.getByRole('button', { name: compareText.close, exact: true }).click();

    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: text.title, exact: true })).click();
    await transfer.getByLabel(text.source, { exact: true }).selectOption('transfer-target');
    await transfer.getByLabel(text.target, { exact: true }).selectOption('transfer-target');
    await transfer.getByLabel(text.scope, { exact: true }).selectOption('skip-existing');
    await transfer.getByLabel(text.tables, { exact: true }).selectOption('incoming');
    await transfer.getByRole('button', { name: text.add, exact: true }).click();
    const target = transfer.getByLabel(text.name('incoming'), { exact: true });
    await expect(target.getByRole('option', { name: 'incoming', exact: true })).toHaveCount(0);
    await target.selectOption('retained');
    await preview.click();
    await confirmation.fill('main.retained');
    await apply.click();
    await expect(transfer.getByText('已处理 1 张 SQLite 表，插入 1 行，跳过 1 行', { exact: true })).toBeVisible();
    expect(rows('SELECT * FROM retained ORDER BY id')).toEqual([{ id: 1, note: '旧值' }, { id: 2, note: '未选' }]);
    const tasks = await page.evaluate(() => window.dbark.invoke('tasks.list', {}));
    expect(tasks.find(task => task.dataTransferReceipt?.tables.some(table => table.name === 'retained'))?.dataTransferReceipt)
      .toMatchObject({ outcome: 'completed', source: { connection: 'transfer-target' }, target: { connection: 'transfer-target' } });
    await transfer.getByRole('button', { name: comparison.openTransferScope, exact: true }).click();
    const verification = page.getByRole('dialog', { name: comparison.title, exact: true });
    await verification.getByRole('button', { name: comparison.run, exact: true }).click();
    const pair = verification.getByRole('row').filter({ has: page.getByRole('cell', { name: 'retained', exact: true }) });
    await expect(pair).toContainText(comparison.equal + ' 1');
    await expect(pair).toContainText(comparison.different + ' 1');
    await verification.getByRole('button', { name: comparison.returnToTransfer, exact: true }).click();
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
});

test('用方案文件绑定另一 SQLite 目标，载入后重新预览并提交所选数据', async ({}, info) => {
  if (process.env.DBARK_INTEGRATION_ENABLED !== '0' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL)
    throw Error('只允许离线 SQLite 源码验收');
  const directory = realpathSync(dataDir);
  const sourcePath = join(directory, '独占来源.sqlite');
  const targetPath = join(directory, '原目标.sqlite');
  const alternatePath = join(directory, '新目标.sqlite');
  const source = new DatabaseSync(sourcePath);
  try { source.exec("CREATE TABLE orders(id INTEGER PRIMARY KEY, note TEXT); INSERT INTO orders VALUES(1,'选中'),(2,'排除')"); }
  finally { source.close(); }
  for (const path of [targetPath, alternatePath]) {
    const db = new DatabaseSync(path);
    try { db.exec("CREATE TABLE orders_archive(id INTEGER PRIMARY KEY, note TEXT); INSERT INTO orders_archive VALUES(3,'原有')"); }
    finally { db.close(); }
  }
  const oldBytes = readFileSync(targetPath), alternateBytes = readFileSync(alternatePath);
  try {
    await openTransferConnections(sourcePath, targetPath, alternatePath);
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: text.title, exact: true })).click();
    const dialog = page.getByRole('dialog', { name: text.title, exact: true });
    await dialog.getByLabel(text.source, { exact: true }).selectOption('transfer-source');
    await dialog.getByLabel(text.target, { exact: true }).selectOption('transfer-target');
    await dialog.getByLabel(text.tables, { exact: true }).selectOption('orders');
    await dialog.getByRole('button', { name: text.add, exact: true }).click();
    await dialog.getByLabel(text.scope, { exact: true }).selectOption('append');
    await dialog.getByLabel(text.name('orders'), { exact: true }).selectOption('orders_archive');
    await dialog.getByText(text.sourceFilter('orders'), { exact: true }).click();
    const filter = dialog.getByRole('group', { name: text.sourceFilter('orders'), exact: true });
    await filter.getByRole('button', { name: filters.addFilter, exact: true }).click();
    await filter.getByLabel(filters.filterColumn(1), { exact: true }).selectOption('id');
    await filter.getByLabel(filters.filterKind(1), { exact: true }).selectOption('integer');
    await filter.getByLabel(filters.filterValue(1), { exact: true }).fill('1');
    await dialog.getByText(profileText.title, { exact: true }).click();
    await dialog.getByLabel(profileText.name, { exact: true }).fill('筛选订单归档');
    await dialog.getByRole('button', { name: profileText.add, exact: true }).click();
    await expect(dialog.getByText(profileText.saved, { exact: true })).toBeVisible();

    mkdirSync(info.outputDir, { recursive: true });
    const filePath = info.outputPath('orders-transfer.json');
    await desktop.evaluate(({ BrowserWindow, dialog: native }, input) => {
      const { showSaveDialog, showOpenDialog } = native;
      native.showSaveDialog = (async (...args: unknown[]) => {
        native.showSaveDialog = showSaveDialog;
        const options = args[1] as Electron.SaveDialogOptions;
        if (args[0] !== BrowserWindow.getAllWindows()[0] || options.title !== input.export || options.defaultPath !== input.defaultName)
          throw Error('非本例方案另存对话框');
        return { canceled: false, filePath: input.filePath };
      }) as typeof showSaveDialog;
      native.showOpenDialog = (async (...args: unknown[]) => {
        native.showOpenDialog = showOpenDialog;
        if (args[0] !== BrowserWindow.getAllWindows()[0] || (args[1] as Electron.OpenDialogOptions).title !== input.import)
          throw Error('非本例方案导入对话框');
        return { canceled: false, filePaths: [input.filePath] };
      }) as typeof showOpenDialog;
    }, { filePath, export: fileText.export, import: fileText.import, defaultName: fileText.defaultName });
    await dialog.getByRole('button', { name: fileText.export, exact: true }).click();
    await expect(dialog.getByText(fileText.exported('筛选订单归档'), { exact: true })).toBeVisible();
    const contents = readFileSync(filePath, 'utf8'), exported = transferProfileFileSchema.parse(JSON.parse(contents));
    expect(exported).toMatchObject({ kind: 'sqlite', profile: { configuration: { targetConnectionId: profileFileSlots[1],
      copy: { sourceConnectionId: profileFileSlots[0], mode: 'append', tables: [{ source: 'orders', name: 'orders_archive' }] },
    } } });
    expect(contents).not.toContain(directory);

    await dialog.getByRole('button', { name: fileText.import, exact: true }).click();
    const review = dialog.getByRole('group', { name: fileText.review, exact: true });
    const save = review.getByRole('button', { name: fileText.save, exact: true });
    await expect(save).toBeDisabled();
    await review.getByLabel(fileText.source, { exact: true }).selectOption('transfer-source');
    await review.getByLabel(fileText.target, { exact: true }).selectOption('transfer-alternate');
    await save.click();
    await expect(dialog.getByRole('alert')).toContainText('同名传输方案');
    await review.getByLabel(fileText.name, { exact: true }).fill('新目标订单归档');
    await save.click();
    await expect(dialog.getByText(fileText.imported('新目标订单归档'), { exact: true })).toBeVisible();
    await expect(dialog.getByLabel(text.target, { exact: true })).toHaveValue('transfer-target');
    expect(readFileSync(alternatePath)).toEqual(alternateBytes);

    await expect(dialog.getByLabel(profileText.select, { exact: true })).toHaveValue('新目标订单归档');
    await dialog.getByRole('button', { name: profileText.apply, exact: true }).click();
    await expect(dialog.getByLabel(text.target, { exact: true })).toHaveValue('transfer-alternate');
    await dialog.getByRole('button', { name: text.preview, exact: true }).click();
    await dialog.getByLabel(text.confirmTable, { exact: true }).fill('main.orders_archive');
    await dialog.getByRole('button', { name: text.apply, exact: true }).click();
    await expect(dialog.getByText('已向 1 张 SQLite 表追加 1 行', { exact: true })).toBeVisible();
    expect(readFileSync(targetPath)).toEqual(oldBytes);
    const verified = new DatabaseSync(alternatePath, { readOnly: true });
    try { expect(verified.prepare('SELECT id, note FROM orders_archive ORDER BY id').all()).toEqual([{ id: 1, note: '选中' }, { id: 3, note: '原有' }]); }
    finally { verified.close(); }
    await dialog.getByRole('button', { name: comparison.openFromTransfer, exact: true }).click();
    const compare = page.getByRole('dialog', { name: comparison.title, exact: true });
    await expect(compare.getByText(comparison.fromTransfer, { exact: false })).toBeVisible();
    const pair = compare.getByRole('row').filter({ has: page.getByRole('cell', { name: 'orders_archive', exact: true }) });
    await expect(pair).toContainText('orders');
    await compare.getByRole('button', { name: comparison.run, exact: true }).click();
    await expect(pair).toContainText(comparison.leftOnly + ' 1');
    await expect(pair).toContainText(comparison.rightOnly + ' 1');
    await compare.getByRole('button', { name: comparison.returnToTransfer, exact: true }).click();
    await expect(dialog.getByText('已向 1 张 SQLite 表追加 1 行', { exact: true })).toBeVisible();
    await dialog.getByRole('button', { name: comparison.openTransferScope, exact: true }).click();
    await expect(compare.getByText(comparison.fromTransferScope, { exact: false })).toBeVisible();
    await compare.getByRole('button', { name: comparison.run, exact: true }).click();
    await expect(pair).toContainText(comparison.equal + ' 1');
    await expect(pair).toContainText(comparison.leftOnly + ' 0');
    await expect(pair).toContainText(comparison.rightOnly + ' 0');
    const transferScope = { family: 'sqlite', range: { sourceFilter: { filters: [{ column: 'id', operator: 'eq', value: { kind: 'integer', value: '1' } }] }, targetRange: 'keys' } };
    const batchPath = await setDataCompareReportPath(desktop, info, '原范围核对.json', reportText.transferBatchName);
    await compare.getByRole('button', { name: comparison.runAndExport, exact: true }).click();
    await expect(compare.getByText(reportText.batchSaved(1, 0), { exact: true })).toBeVisible();
    expect(dataCompareBatchReportSchema.parse(JSON.parse(readFileSync(batchPath, 'utf8')))).toMatchObject({ version: 2, comparisons: [
      { status: 'compared', report: { version: 2, transferScope, target: { table: 'orders_archive' }, differences: [], totals: { equal: 1 } } },
    ] });
    await pair.getByRole('button', { name: comparison.review, exact: true }).click();
    const detail = page.getByRole('dialog', { name: '比较 SQLite 表数据', exact: true });
    await detail.getByRole('button', { name: '比较数据', exact: true }).click();
    await expect(detail.getByText('没有符合当前筛选的差异', { exact: true })).toBeVisible();
    const changed = new DatabaseSync(alternatePath);
    try { changed.exec("UPDATE orders_archive SET note='目标改动' WHERE id=1"); } finally { changed.close(); }
    await detail.getByRole('button', { name: '比较数据', exact: true }).click();
    await detail.getByRole('checkbox', { name: new RegExp(reportText.selection) }).check();
    await detail.getByRole('button', { name: resultText.review, exact: true }).click();
    const singlePath = await setDataCompareReportPath(desktop, info, '单条传输差异.json', reportText.transferName);
    await detail.getByRole('button', { name: reportText.saveSelected, exact: true }).click();
    await expect(detail.getByText(reportText.saved(1), { exact: true })).toBeVisible();
    expect(dataCompareReportSchema.parse(JSON.parse(readFileSync(singlePath, 'utf8')))).toMatchObject({ version: 2, transferScope,
      scope: { mode: 'selected' }, differences: [{ kind: 'different', cells: [{ source: '选中', target: '目标改动' }] }] });
    await detail.getByRole('button', { name: '关闭', exact: true }).click();
    // 仅原筛选中的同键行发生变化。表外另两条记录不得经明细浏览或导出带入回执核对。
    await compare.getByRole('button', { name: browse.open, exact: true }).click();
    const differences = page.getByRole('dialog', { name: browse.title, exact: true });
    await expect(differences).toContainText(browse.transfer);
    await expect(differences).toContainText(browse.summary(1, 1));
    await expect(differences.getByRole('button', { name: browse.preview, exact: true })).toHaveCount(0);
    await differences.getByRole('button', { name: resultText.selectMatches, exact: true }).click();
    await differences.getByRole('button', { name: browse.refresh, exact: true }).click();
    await expect(differences).toContainText(browse.retained(1, 1));
    await expect(differences).toContainText(browse.summary(1, 1));
    await expect(differences.getByRole('button', { name: browse.preview, exact: true })).toHaveCount(0);
    const extractPath = await setDataCompareReportPath(desktop, info, '按传输范围选摘.json', reportText.transferExtractName);
    await differences.getByRole('button', { name: browse.exportSelected, exact: true }).click();
    await expect(differences.getByText(reportText.extractSaved(1, 1), { exact: true })).toBeVisible();
    expect(dataCompareExtractSchema.parse(JSON.parse(readFileSync(extractPath, 'utf8')))).toMatchObject({
      version: 2, mode: 'selected', reports: [{ version: 2, transferScope, target: { table: 'orders_archive' },
        totals: { sourceRows: 1, targetRows: 1 }, differences: [{ kind: 'different', cells: [{ source: '选中', target: '目标改动' }] }] }],
    });
    // 回执核对期间目标表失效时，旧差异须标为无法复核，不能计作已消失或沿用旧勾选。
    const renamed = new DatabaseSync(alternatePath);
    try { renamed.exec('ALTER TABLE orders_archive RENAME TO orders_renamed'); } finally { renamed.close(); }
    await differences.getByRole('button', { name: browse.refresh, exact: true }).click();
    await expect(differences).toContainText(browse.retained(0, 1));
    await expect(differences).toContainText(browse.changeSummary(0, 0, 0));
    await expect(differences).toContainText(browse.failed(1));
    await differences.getByLabel(browse.group, { exact: true }).selectOption('unavailable');
    await expect(differences.getByRole('table', { name: browse.rows })).toContainText('orders_archive');
    await expect(differences.getByRole('button', { name: browse.exportSelected, exact: true })).toHaveCount(0);
    await differences.getByRole('button', { name: browse.back, exact: true }).click();
    await compare.getByRole('button', { name: comparison.returnToTransfer, exact: true }).click();
    await dialog.getByRole('button', { name: comparison.openTransferScope, exact: true }).click();
    await expect(pair).toContainText('orders_archive');
    const failedPath = await setDataCompareReportPath(desktop, info, '失效表对核对.json', reportText.transferBatchName);
    await compare.getByRole('button', { name: comparison.runAndExport, exact: true }).click();
    await expect(compare.getByText(reportText.batchSaved(1, 1), { exact: true })).toBeVisible();
    expect(dataCompareBatchReportSchema.parse(JSON.parse(readFileSync(failedPath, 'utf8')))).toMatchObject({ version: 2, comparisons: [
      { status: 'failed', engine: 'sqlite', source: { table: 'orders' }, target: { table: 'orders_archive' }, transferScope },
    ] });
    await confirmOwnedDesktopExit(info);
  } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
});

test('跨文件同批新建表、写入已有表并迁移依赖视图', async ({}, info) => {
  if (process.env.DBARK_INTEGRATION_ENABLED !== '0' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL)
    throw Error('只允许离线 SQLite 源码验收');
  const sourcePath = join(realpathSync(dataDir), '视图传输来源.sqlite');
  const targetPath = join(realpathSync(dataDir), '视图传输目标.sqlite');
  const source = new DatabaseSync(sourcePath);
  try {
    source.exec(`CREATE TABLE carrier(id INTEGER PRIMARY KEY, label TEXT);
      INSERT INTO carrier VALUES(7,'源记录');
      CREATE TABLE detail(id INTEGER PRIMARY KEY, parent INTEGER REFERENCES carrier(id));
      INSERT INTO detail VALUES(15,7);
      CREATE TABLE common(value TEXT);
      CREATE VIEW z_parent("记录", "标签") AS SELECT carrier.id, carrier.label FROM [carrier];
      CREATE VIEW a_child AS WITH carrier(id) AS (VALUES(99))
        SELECT p."记录" AS parent_id, d.id, p."标签" AS label, (SELECT id FROM carrier) AS marker
        FROM z_parent p JOIN detail AS d ON p."记录"=d.parent;
      CREATE VIEW b_wrong_shape AS SELECT * FROM common;
      CREATE VIEW static_view(value) AS VALUES(42);`);
  } finally { source.close(); }
  const target = new DatabaseSync(targetPath);
  try {
    target.exec(`CREATE TABLE carrier_archive(id INTEGER PRIMARY KEY, label TEXT);
      INSERT INTO carrier_archive VALUES(1,'旧记录');
      CREATE TABLE common(value TEXT, extra TEXT);`);
  } finally { target.close(); }
  const sourceBytes = readFileSync(sourcePath);
  const targetBytes = readFileSync(targetPath);
  try {
    await openTransferConnections(sourcePath, targetPath);
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: text.title, exact: true })).click();
    const dialog = page.getByRole('dialog', { name: text.title, exact: true });
    await dialog.getByLabel(text.source, { exact: true }).selectOption('transfer-source');
    await dialog.getByLabel(text.target, { exact: true }).selectOption('transfer-target');
    await dialog.getByLabel(text.tables, { exact: true }).selectOption(['carrier', 'detail']);
    await dialog.getByRole('button', { name: text.add, exact: true }).click();
    await dialog.getByLabel(text.tableMode('carrier'), { exact: true }).selectOption('append');
    await dialog.getByLabel(text.name('carrier'), { exact: true }).selectOption('carrier_archive');
    await dialog.getByLabel(text.name('detail'), { exact: true }).fill('detail_archive');
    const viewList = dialog.getByLabel(text.views, { exact: true });
    const addViews = dialog.getByRole('button', { name: text.addViews, exact: true });
    await viewList.selectOption(['a_child', 'b_wrong_shape', 'z_parent']);
    await addViews.click();
    await dialog.getByLabel(text.viewName('a_child'), { exact: true }).fill('归档汇总');
    await dialog.getByLabel(text.viewName('z_parent'), { exact: true }).fill('归档父视图');
    await dialog.getByText(profileText.title, { exact: true }).click();
    await dialog.getByLabel(profileText.name, { exact: true }).fill('归档表和视图');
    await dialog.getByRole('button', { name: profileText.add, exact: true }).click();
    await expect(dialog.getByText(profileText.saved, { exact: true })).toBeVisible();
    await dialog.getByLabel(text.viewName('z_parent'), { exact: true }).fill('临时名称');
    await dialog.getByLabel(profileText.select, { exact: true }).selectOption('归档表和视图');
    await dialog.getByRole('button', { name: profileText.apply, exact: true }).click();
    await expect(dialog.getByLabel(text.viewName('z_parent'), { exact: true })).toHaveValue('归档父视图');
    const preview = dialog.getByRole('button', { name: text.preview, exact: true });
    const apply = dialog.getByRole('button', { name: text.apply, exact: true });
    await preview.click();
    await expect(dialog.locator('pre')).toContainText('FROM "归档父视图" p JOIN "detail_archive" AS d');
    await expect(dialog.locator('pre')).toContainText('FROM "carrier_archive" AS "carrier"');
    expect(readFileSync(targetPath)).toEqual(targetBytes);
    await dialog.getByLabel(text.confirm, { exact: true }).fill('main');
    await apply.click();
    await expect(dialog.getByRole('status').filter({ hasText: '输出列与来源不一致' })).toContainText('整批已回滚');
    await expect(dialog.getByRole('button', { name: comparison.openFromTransfer, exact: true })).toHaveCount(0);
    expect(readFileSync(targetPath)).toEqual(targetBytes);
    const rolledBack = (await page.evaluate(() => window.dbark.invoke('tasks.list', {}))).find(task =>
      task.dataTransferReceipt?.outcome === 'rolled-back');
    expect(rolledBack).toMatchObject({ status: 'failed', sqliteCreate: { rollbackAcknowledged: true }, dataTransferReceipt: {
      kind: 'sqlite', outcome: 'rolled-back', tables: [],
      source: { connection: 'transfer-source', database: 'main' }, target: { connection: 'transfer-target', database: 'main' },
    } });

    await dialog.getByRole('button', { name: text.remove('b_wrong_shape'), exact: true }).click();
    await preview.click();
    await expect(dialog.getByText('a_child → 归档汇总 · 新建视图，核对 4 个输出列', { exact: true })).toBeVisible();
    await dialog.getByLabel(text.confirm, { exact: true }).fill('main');
    await apply.click();
    await expect(dialog.getByRole('status').filter({ hasText: '已确认创建 2 个 SQLite 视图' })).toBeVisible();
    await dialog.getByRole('button', { name: comparison.openFromTransfer, exact: true }).click();
    const compare = page.getByRole('dialog', { name: comparison.title, exact: true });
    const compared = compare.getByRole('table', { name: comparison.result, exact: true });
    await expect(compared.getByRole('row')).toHaveCount(3);
    await expect(compared).toContainText('carrier_archive');
    await expect(compared).toContainText('detail_archive');
    await expect(compared.getByRole('cell', { name: '归档汇总', exact: true })).toHaveCount(0);
    await compare.getByRole('button', { name: comparison.returnToTransfer, exact: true }).click();
    const committed = (await page.evaluate(() => window.dbark.invoke('tasks.list', {}))).find(task =>
      task.dataTransferReceipt?.outcome === 'completed');
    expect(committed).toMatchObject({ status: 'completed', sqliteCreate: { commitAcknowledged: true }, dataTransferReceipt: {
      kind: 'sqlite', tables: expect.arrayContaining([
        { name: 'carrier_archive', sourceName: 'carrier', structure: 'existing', rows: 1 },
        { name: 'detail_archive', sourceName: 'detail', structure: 'created', rows: 1 },
        { name: '归档汇总', sourceName: 'a_child', kind: 'view', structure: 'created', rows: null },
      ]),
    } });
    expect(JSON.stringify(committed)).not.toContain(sourcePath);
    expect(JSON.stringify(committed)).not.toContain(targetPath);
    const readback = new DatabaseSync(':memory:');
    try {
      // 再次作为附件打开目标文件，证明持久视图仍然可跨文件读取，并且没有绑定到错误库。
      readback.prepare('ATTACH ? AS dst').run(targetPath);
      expect(readback.prepare('SELECT * FROM dst."归档汇总"').all()).toEqual([{ parent_id: 7, id: 15, label: '源记录', marker: 99 }]);
      expect(readback.prepare('SELECT id FROM dst.carrier_archive ORDER BY id').all()).toEqual([{ id: 1 }, { id: 7 }]);
      expect(readback.prepare('PRAGMA dst.foreign_key_check').all()).toEqual([]);
    } finally { readback.close(); }

    for (const name of ['carrier', 'detail', 'a_child', 'z_parent'])
      await dialog.getByRole('button', { name: text.remove(name), exact: true }).click();
    await viewList.selectOption('static_view');
    await addViews.click();
    await preview.click();
    await dialog.getByLabel(text.confirmView, { exact: true }).fill('main.static_view');
    await apply.click();
    await expect(dialog.getByRole('status').filter({ hasText: '已确认创建 1 个 SQLite 视图' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: comparison.openFromTransfer, exact: true })).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: comparison.openTransferScope, exact: true })).toHaveCount(0);
    const final = new DatabaseSync(targetPath, { readOnly: true });
    try { expect(final.prepare('SELECT * FROM static_view').all()).toEqual([{ value: 42 }]); }
    finally { final.close(); }
    expect(readFileSync(sourcePath)).toEqual(sourceBytes);
    expect(pageErrors).toEqual([]);
    await dialog.getByRole('button', { name: text.close, exact: true }).click();
    await confirmOwnedDesktopExit(info);
    const taskPage = (await restartOwnedDesktop(info)).page;
    const durable = await taskPage.evaluate(() => window.dbark.invoke('tasks.list', {}));
    for (const task of [committed, rolledBack])
      expect(durable.find(item => item.id === task?.id)?.dataTransferReceipt).toEqual(task?.dataTransferReceipt);
    await (await navigationMenuItem(taskPage.locator('.navigation-toolbar'), { name: zh.common.taskCenter, exact: true })).click();
    const center = taskPage.getByRole('dialog', { name: zh.common.taskCenter, exact: true });
    const mixed = center.locator('article').filter({ hasText: receiptText.completed }).filter({ hasText: '归档汇总' });
    await mixed.getByText(receiptText.detail, { exact: true }).click();
    await expect(mixed.getByRole('row').filter({ hasText: '归档汇总' })).toContainText(receiptText.structures.created);
    await expect(center.locator('article').filter({ hasText: 'static_view' }).getByRole('button', { name: receiptText.review })).toHaveCount(0);
    await mixed.getByRole('button', { name: receiptText.review, exact: true }).click();
    const bind = taskPage.getByRole('dialog', { name: receiptText.review, exact: true });
    const connect = bind.getByRole('button', { name: receiptText.openReview, exact: true });
    await expect(connect).toBeDisabled();
    await expect(bind.getByText('来源 · transfer-source / main', { exact: true })).toBeVisible();
    await bind.getByLabel(receiptText.reviewSource, { exact: true }).selectOption('transfer-source');
    await bind.getByLabel(receiptText.reviewTarget, { exact: true }).selectOption('transfer-target');
    await connect.click();

    const history = taskPage.getByRole('dialog', { name: comparison.title, exact: true });
    const historyTable = history.getByRole('table', { name: comparison.result, exact: true });
    await expect(historyTable.getByRole('row')).toHaveCount(3);
    const archived = historyTable.getByRole('row').filter({ hasText: 'carrier_archive' });
    await expect(historyTable.getByRole('columnheader', { name: comparison.syncActions })).toHaveCount(0);
    await history.getByRole('button', { name: comparison.run, exact: true }).click();
    await expect(archived).toContainText('相同 1 · 仅左侧 0 · 仅右侧 1');
    await archived.getByRole('button', { name: comparison.review, exact: true }).click();
    const single = taskPage.getByRole('dialog', { name: compareText.title, exact: true });
    await expect(single.getByLabel(compareText.source + compareText.connection, { exact: true })).toBeDisabled();
    await single.getByRole('button', { name: compareText.run, exact: true }).click();
    await expect(single.getByRole('status').filter({ hasText: '仅右侧 1' })).toBeVisible();
    await expect(single.getByRole('button', { name: sqliteDataSyncZh.preview, exact: true })).toHaveCount(0);
    const historyReport = await setDataCompareReportPath(desktop, info, '历史核对.json', reportText.defaultName);
    await single.getByRole('button', { name: reportText.save, exact: true }).click();
    await expect(single.getByRole('status').filter({ hasText: reportText.saved(1) })).toBeVisible();
    expect(dataCompareReportSchema.parse(JSON.parse(readFileSync(historyReport, 'utf8')))).toMatchObject({ version: 1,
      source: { table: 'carrier' }, target: { table: 'carrier_archive' }, differences: [{ kind: 'target-only' }],
    });
    await single.getByRole('button', { name: compareText.close, exact: true }).click();
    await history.getByRole('button', { name: comparison.returnToReceiptBinding, exact: true }).click();
    await bind.getByRole('button', { name: receiptText.returnToTasks, exact: true }).click();
    await expect(mixed.getByRole('row').filter({ hasText: '归档汇总' })).toBeVisible();
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  }
});

test('SQLite 递归补选依赖，绕开索引占名并沿用已有父表配对', async ({}, info) => {
  if (process.env.DBARK_INTEGRATION_ENABLED !== '0' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL)
    throw Error('只允许离线 SQLite 源码验收');
  const sourcePath = join(realpathSync(dataDir), '依赖补选来源.sqlite');
  const targetPath = join(realpathSync(dataDir), '依赖补选目标.sqlite');
  const source = new DatabaseSync(sourcePath);
  try {
    source.exec(`CREATE TABLE owners(id INTEGER PRIMARY KEY);
      INSERT INTO owners VALUES(7),(99);
      CREATE TABLE orders(id INTEGER PRIMARY KEY, owner INTEGER REFERENCES OWNERS(id));
      INSERT INTO orders VALUES(42,7);
      CREATE TABLE parts(id INTEGER PRIMARY KEY, order_id INTEGER REFERENCES orders(id));
      INSERT INTO parts VALUES(18,42);
      CREATE VIEW report_detail AS SELECT id, order_id FROM parts;
      CREATE VIEW report_top AS SELECT id, order_id FROM report_detail;`);
  } finally { source.close(); }
  const target = new DatabaseSync(targetPath);
  try {
    target.exec(`CREATE TABLE "Owners"(id INTEGER PRIMARY KEY);
      INSERT INTO "Owners" VALUES(99);
      CREATE TABLE owners_alias(id INTEGER PRIMARY KEY);
      INSERT INTO owners_alias VALUES(7);
      CREATE INDEX "ORDERS" ON owners_alias(id);`);
  } finally { target.close(); }
  const sourceBytes = readFileSync(sourcePath), targetBytes = readFileSync(targetPath);
  try {
    await openTransferConnections(sourcePath, targetPath);
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: text.title, exact: true })).click();
    const dialog = page.getByRole('dialog', { name: text.title, exact: true });
    await dialog.getByLabel(text.source, { exact: true }).selectOption('transfer-source');
    await dialog.getByLabel(text.target, { exact: true }).selectOption('transfer-target');
    await dialog.getByLabel(text.views, { exact: true }).selectOption('report_top');
    await dialog.getByRole('button', { name: text.addViews, exact: true }).click();
    await dialog.getByRole('button', { name: text.includeDependencies, exact: true }).click();
    const scanned = dialog.getByText(text.dependenciesAdded(2, 1), { exact: false });
    await expect.poll(async () => await scanned.isVisible() ? '已补选' : (await dialog.getByRole('alert').allTextContents()).join('；')).toBe('已补选');
    await expect(dialog.getByLabel(text.name('orders'), { exact: true })).toHaveValue('');
    await expect(dialog.getByLabel(text.name('parts'), { exact: true })).toHaveValue('parts');
    await expect(dialog.getByLabel(text.viewName('report_detail'), { exact: true })).toHaveValue('report_detail');
    await expect(dialog.getByLabel(text.name('owners'), { exact: true })).toHaveCount(0);
    const parent = dialog.getByLabel(text.parentTarget('owners'), { exact: true });
    await expect(parent).toHaveValue('Owners');
    await parent.selectOption('owners_alias');
    await dialog.getByLabel(text.name('orders'), { exact: true }).fill('orders_copy');
    await dialog.getByLabel(text.viewName('report_top'), { exact: true }).fill('report_copy');
    await dialog.getByText(profileText.title, { exact: true }).click();
    await dialog.getByLabel(profileText.name, { exact: true }).fill('按依赖补选订单');
    await dialog.getByRole('button', { name: profileText.add, exact: true }).click();
    await expect(dialog.getByText(profileText.saved, { exact: true })).toBeVisible();
    await parent.selectOption('Owners');
    await dialog.getByRole('button', { name: profileText.apply, exact: true }).click();
    await expect(parent).toHaveValue('owners_alias');

    await dialog.getByRole('button', { name: text.preview, exact: true }).click();
    await expect(dialog.locator('pre')).toContainText('REFERENCES "owners_alias"');
    await expect(dialog.locator('pre')).toContainText('REFERENCES "orders_copy"');
    expect(readFileSync(targetPath)).toEqual(targetBytes);
    await dialog.getByLabel(text.confirm, { exact: true }).fill('main');
    await dialog.getByRole('button', { name: text.apply, exact: true }).click();
    await expect(dialog.getByRole('status').filter({ hasText: '已确认创建 2 个 SQLite 视图' })).toBeVisible();
    const final = new DatabaseSync(targetPath, { readOnly: true });
    try {
      expect(final.prepare('SELECT * FROM report_copy').all()).toEqual([{ id: 18, order_id: 42 }]);
      expect(final.prepare('SELECT id FROM Owners').all()).toEqual([{ id: 99 }]);
      expect(final.prepare('SELECT id FROM owners_alias').all()).toEqual([{ id: 7 }]);
      expect(final.prepare("SELECT type FROM sqlite_schema WHERE name = 'ORDERS'").all()).toEqual([{ type: 'index' }]);
      expect(final.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    } finally { final.close(); }
    expect(readFileSync(sourcePath)).toEqual(sourceBytes);
    expect(pageErrors).toEqual([]);
    await dialog.getByRole('button', { name: text.close, exact: true }).click();
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  }
});

test('从数据库工具跨文件批量复制、追加和按主键传输 SQLite 记录', async ({}, info) => {
  if (process.env.DBARK_INTEGRATION_ENABLED !== '0' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL)
    throw Error('只允许离线 SQLite 源码验收');
  const sourcePath = join(realpathSync(dataDir), '批量传输来源.sqlite');
  const targetPath = join(realpathSync(dataDir), '批量传输目标.sqlite');
  const alternatePath = join(realpathSync(dataDir), '批量传输另一目标.sqlite');
  const source = new DatabaseSync(sourcePath);
  try {
    source.exec(`CREATE TABLE parent(id INTEGER PRIMARY KEY);
      CREATE TABLE child(id INTEGER PRIMARY KEY, parent INTEGER REFERENCES parent(id), value BLOB);
      CREATE VIEW child_view AS SELECT * FROM child;
      INSERT INTO parent VALUES(7),(12); INSERT INTO child VALUES(9223372036854775807,7,X'00FF'),(12,12,X'12');
      CREATE TRIGGER child_value_guard BEFORE INSERT ON CHILD WHEN length(NEW.value) > 1
        BEGIN SELECT RAISE(ABORT, '只接受一字节值'); END;`);
  } finally { source.close(); }
  new DatabaseSync(targetPath).close();
  const changeAlternate = (sql: string) => {
    const db = new DatabaseSync(alternatePath);
    try { db.exec(sql); } finally { db.close(); }
  };
  changeAlternate(`CREATE TABLE parent_ready(id INTEGER PRIMARY KEY);
    INSERT INTO parent_ready VALUES(7),(12);
    CREATE TABLE child(id INTEGER PRIMARY KEY);
    INSERT INTO child VALUES(99);`);
  const sourceBytes = readFileSync(sourcePath);
  /** 用独立只读连接核实预览和确认的磁盘边界。 */
  function inspect() {
    const db = new DatabaseSync(targetPath, { readOnly: true });
    try {
      const names = db.prepare("SELECT name FROM sqlite_schema WHERE type='table' ORDER BY name").all().map(row => row.name);
      return { names, rows: names.includes('child_copy') ? db.prepare('SELECT CAST(id AS TEXT) AS id,parent,hex(value) AS value FROM child_copy').all() : [],
        references: db.prepare('SELECT "table" FROM pragma_foreign_key_list(\'child_copy\')').all(), violations: db.prepare('PRAGMA foreign_key_check').all() };
    } finally { db.close(); }
  }
  try {
    await openTransferConnections(sourcePath, targetPath, alternatePath);
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: text.title, exact: true })).click();
    const dialog = page.getByRole('dialog', { name: text.title, exact: true });
    await dialog.getByLabel(text.source, { exact: true }).selectOption('transfer-source');
    await dialog.getByLabel(text.target, { exact: true }).selectOption('transfer-target');
    const list = dialog.getByLabel(text.tables, { exact: true });
    await expect(list.locator('option')).toHaveText(['child', 'parent']);
    await list.selectOption(['child', 'parent']);
    await dialog.getByRole('button', { name: text.add, exact: true }).click();
    for (const [table, value] of [['child', '9223372036854775807'], ['parent', '7']]) {
      await dialog.getByText(text.sourceFilter(table), { exact: true }).click();
      const editor = dialog.getByRole('group', { name: text.sourceFilter(table), exact: true });
      await editor.getByRole('button', { name: filters.addFilter, exact: true }).click();
      await editor.getByLabel(filters.filterColumn(1), { exact: true }).selectOption('id');
      await editor.getByLabel(filters.filterKind(1), { exact: true }).selectOption('integer');
      await editor.getByLabel(filters.filterValue(1), { exact: true }).fill(value);
    }
    await dialog.getByLabel(text.name('child'), { exact: true }).fill('child_copy');
    await dialog.getByLabel(text.name('parent'), { exact: true }).fill('parent_copy');
    const copyTriggers = dialog.getByRole('checkbox', { name: text.includeTriggers, exact: true });
    await expect(copyTriggers).not.toBeChecked();
    await copyTriggers.check();
    await dialog.getByText(profileText.title, { exact: true }).click();
    await dialog.getByLabel(profileText.name, { exact: true }).fill('带触发器的副本');
    await dialog.getByRole('button', { name: profileText.add, exact: true }).click();
    await expect(dialog.getByText(profileText.saved, { exact: true })).toBeVisible();
    await copyTriggers.uncheck();
    await dialog.getByLabel(profileText.select, { exact: true }).selectOption('带触发器的副本');
    await dialog.getByRole('button', { name: profileText.apply, exact: true }).click();
    await expect(copyTriggers).toBeChecked();
    await dialog.getByText(profileText.title, { exact: true }).click();
    await dialog.getByRole('button', { name: text.preview, exact: true }).click();
    await expect(dialog.locator('pre')).toContainText('REFERENCES "parent_copy"');
    await expect(dialog.locator('pre')).toContainText('CREATE TRIGGER "child_value_guard" BEFORE INSERT ON "child_copy"');
    await expect(dialog.getByText('child → child_copy · 筛选后 1 行', { exact: true })).toBeVisible();
    await expect(dialog.locator('pre')).not.toContainText('9223372036854775807');
    expect(inspect().names).toEqual([]);
    const apply = dialog.getByRole('button', { name: text.apply, exact: true });
    await expect(apply).toBeDisabled();
    await dialog.getByLabel(text.confirm, { exact: true }).fill('main');
    await apply.click();
    await expect(dialog.getByText('已确认创建 2 张 SQLite 表，已复制 2 行，已复制 1 个触发器', { exact: true })).toBeVisible();
    expect(inspect()).toEqual({ names: ['child_copy', 'parent_copy'], rows: [{ id: '9223372036854775807', parent: 7, value: '00FF' }],
      references: [{ table: 'parent_copy' }], violations: [] });
    const copy = new DatabaseSync(targetPath);
    try {
      expect(copy.prepare("SELECT tbl_name FROM sqlite_schema WHERE type='trigger' AND name='child_value_guard'").get()?.tbl_name).toBe('child_copy');
      expect(() => copy.exec("INSERT INTO child_copy VALUES(8,7,X'AABB')")).toThrow('只接受一字节值');
    } finally { copy.close(); }

    const existing = new DatabaseSync(targetPath);
    try {
      existing.exec("CREATE TABLE parent_ready(id INTEGER PRIMARY KEY); INSERT INTO parent_ready VALUES(1);" +
        "CREATE TABLE child_ready(id INTEGER PRIMARY KEY,parent INTEGER REFERENCES parent_ready(id),payload BLOB,tag TEXT DEFAULT 'new');" +
        "INSERT INTO child_ready VALUES(1,1,X'AB','old')");
    } finally { existing.close(); }
    function readAppend() {
      const db = new DatabaseSync(targetPath, { readOnly: true });
      try { return { rows: db.prepare('SELECT CAST(id AS TEXT) AS id,parent,hex(payload) AS payload,tag FROM child_ready ORDER BY id').all(),
        parents: db.prepare('SELECT id FROM parent_ready ORDER BY id').all(), violations: db.prepare('PRAGMA foreign_key_check').all() }; }
      finally { db.close(); }
    }
    await dialog.getByLabel(text.scope, { exact: true }).selectOption('append');
    await expect(copyTriggers).toHaveCount(0);
    await dialog.getByLabel(text.name('child'), { exact: true }).selectOption('child_ready');
    await dialog.getByLabel(text.name('parent'), { exact: true }).selectOption('parent_ready');
    await dialog.getByText(text.mapping('child'), { exact: true }).click();
    await dialog.getByLabel(text.mapColumn('child', 'payload'), { exact: true }).selectOption('value');
    const beforeAppend = readAppend();
    await dialog.getByRole('button', { name: text.preview, exact: true }).click();
    await expect(dialog.locator('pre')).toContainText('INSERT OR ABORT INTO main."child_ready" ("id", "parent", "payload")');
    await expect(dialog.getByText('child → child_ready · 1 行', { exact: true })).toBeVisible();
    expect(readAppend()).toEqual(beforeAppend);
    await expect(apply).toBeDisabled();
    await dialog.getByLabel(text.confirm, { exact: true }).fill('main');
    await apply.click();
    await expect(dialog.getByText('已向 2 张 SQLite 表追加 2 行', { exact: true })).toBeVisible();
    expect(readAppend()).toEqual({ rows: [{ id: '1', parent: 1, payload: 'AB', tag: 'old' },
      { id: '9223372036854775807', parent: 7, payload: '00FF', tag: 'new' }], parents: [{ id: 1 }, { id: 7 }], violations: [] });

    const changed = new DatabaseSync(targetPath);
    try {
      changed.exec("UPDATE child_ready SET parent=1,payload=X'FF',tag='keep' WHERE id=9223372036854775807; DELETE FROM parent_ready WHERE id=7");
    } finally { changed.close(); }
    await dialog.getByLabel(text.scope, { exact: true }).selectOption('merge');
    const beforeMerge = readAppend();
    await dialog.getByText(profileText.title, { exact: true }).click();
    await dialog.getByLabel(profileText.name, { exact: true }).fill('日终合并');
    await dialog.getByRole('button', { name: profileText.add, exact: true }).click();
    await expect(dialog.getByText(profileText.saved, { exact: true })).toBeVisible();
    await dialog.getByRole('button', { name: text.close, exact: true }).click();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: text.title, exact: true })).click();
    await expect(dialog.getByLabel(text.source, { exact: true })).toHaveValue('');
    await dialog.getByText(profileText.title, { exact: true }).click();
    await dialog.getByLabel(profileText.select, { exact: true }).selectOption('日终合并');
    await dialog.getByRole('button', { name: profileText.apply, exact: true }).click();
    await expect(dialog.getByText(profileText.applied, { exact: true })).toBeVisible();
    await expect(dialog.getByLabel(text.source, { exact: true })).toHaveValue('transfer-source');
    await expect(dialog.getByLabel(text.target, { exact: true })).toHaveValue('transfer-target');
    await expect(dialog.getByLabel(text.scope, { exact: true })).toHaveValue('merge');
    await expect(apply).toBeDisabled();
    expect(readAppend()).toEqual(beforeMerge);
    await dialog.getByRole('button', { name: text.preview, exact: true }).click();
    await expect(dialog.locator('pre')).toContainText('UPDATE OR ABORT main."child_ready" AS d');
    await expect(dialog.getByText('child → child_ready · 匹配 1 行，更新 1 行，插入 0 行', { exact: true })).toBeVisible();
    await expect(dialog.getByText('parent → parent_ready · 匹配 0 行，更新 0 行，插入 1 行', { exact: true })).toBeVisible();
    expect(readAppend()).toEqual(beforeMerge);
    await dialog.getByLabel(text.confirm, { exact: true }).fill('main');
    await apply.click();
    await expect(dialog.getByText('已合并 2 张 SQLite 表，更新 1 行，插入 1 行', { exact: true })).toBeVisible();
    expect(readAppend()).toEqual({ rows: [{ id: '1', parent: 1, payload: 'AB', tag: 'old' },
      { id: '9223372036854775807', parent: 7, payload: '00FF', tag: 'keep' }], parents: [{ id: 1 }, { id: 7 }], violations: [] });
    const afterMerge = readAppend(), missing = new DatabaseSync(targetPath);
    try { missing.exec('ALTER TABLE child_ready RENAME TO child_renamed'); } finally { missing.close(); }
    await dialog.getByRole('button', { name: profileText.apply, exact: true }).click();
    await expect(dialog.getByText(profileText.targetMissing('child_ready'), { exact: false })).toBeVisible();
    await expect(apply).toBeDisabled();
    const restore = new DatabaseSync(targetPath);
    try { restore.exec('ALTER TABLE child_renamed RENAME TO child_ready'); } finally { restore.close(); }
    expect(readAppend()).toEqual(afterMerge);

    await dialog.getByLabel(text.scope, { exact: true }).selectOption('replace');
    const preview = dialog.getByRole('button', { name: text.preview, exact: true });
    await preview.click();
    await expect(dialog.locator('pre')).toContainText('DELETE FROM main."child_ready"');
    await expect(dialog.getByText('child → child_ready · 删除 2 行，写入 1 行', { exact: true })).toBeVisible();
    await expect(dialog.getByText('parent → parent_ready · 删除 2 行，写入 1 行', { exact: true })).toBeVisible();
    expect(readAppend()).toEqual(afterMerge);
    const replace = dialog.getByRole('button', { name: text.applyReplace, exact: true });
    const replaceConfirmation = dialog.getByLabel(text.confirmReplace, { exact: true });
    await replaceConfirmation.fill('main');
    await expect(replace).toBeDisabled();
    const outside = new DatabaseSync(targetPath);
    try { outside.exec("UPDATE child_ready SET tag='外部编辑' WHERE id=1"); } finally { outside.close(); }
    const independentlyEdited = readAppend();
    await replaceConfirmation.fill('替换 main');
    await replace.click();
    await expect(dialog.getByText(/目标原记录或两端定义已变化.*整批已回滚/)).toBeVisible();
    expect(readAppend()).toEqual(independentlyEdited);
    await preview.click();
    await replaceConfirmation.fill('替换 main');
    await replace.click();
    await expect(dialog.getByText('已替换 2 张 SQLite 表的数据，删除 4 行，写入 2 行', { exact: true })).toBeVisible();
    expect(readAppend()).toEqual({ rows: [{ id: '9223372036854775807', parent: 7, payload: '00FF', tag: 'new' }],
      parents: [{ id: 7 }], violations: [] });
    for (const table of ['child', 'parent']) {
      const title = text.sourceFilter(table);
      const summary = dialog.getByText(title + ' · ' + text.filterCount(1), { exact: true });
      if (!await summary.evaluate(node => node.closest('details')?.open)) await summary.click();
      await dialog.getByRole('group', { name: title, exact: true }).getByRole('button', { name: filters.removeFilter(1), exact: true }).click();
    }
    const editPayload = (payload: 'AB' | 'CD') => {
      const db = new DatabaseSync(targetPath);
      try { db.exec(`UPDATE child_ready SET payload=X'${payload}',tag='保留' WHERE id=9223372036854775807`); }
      finally { db.close(); }
    };
    editPayload('AB');
    await dialog.getByLabel(text.scope, { exact: true }).selectOption('update-existing');
    const beforeUpdateOnly = readAppend();
    await preview.click();
    await expect(dialog.getByText('child → child_ready · 匹配 1 行，更新 1 行，跳过 1 行', { exact: true })).toBeVisible();
    await expect(dialog.locator('pre')).not.toContainText('INSERT OR ABORT INTO main.');
    expect(readAppend()).toEqual(beforeUpdateOnly);
    await dialog.getByLabel(text.confirm, { exact: true }).fill('main');
    await apply.click();
    await expect(dialog.getByText('已处理 2 张 SQLite 表，更新 1 行，跳过 3 行', { exact: true })).toBeVisible();
    expect(readAppend()).toEqual({ rows: [{ id: '9223372036854775807', parent: 7, payload: '00FF', tag: '保留' }],
      parents: [{ id: 7 }], violations: [] });

    editPayload('CD');
    await dialog.getByLabel(text.scope, { exact: true }).selectOption('skip-existing');
    const beforeInsertOnly = readAppend();
    await preview.click();
    await expect(dialog.getByText('child → child_ready · 匹配 1 行，插入 1 行，跳过 1 行', { exact: true })).toBeVisible();
    await expect(dialog.locator('pre')).not.toContainText('UPDATE OR ABORT main.');
    expect(readAppend()).toEqual(beforeInsertOnly);
    await dialog.getByLabel(text.confirm, { exact: true }).fill('main');
    await apply.click();
    await expect(dialog.getByText('已处理 2 张 SQLite 表，插入 2 行，跳过 2 行', { exact: true })).toBeVisible();
    expect(readAppend()).toEqual({ rows: [{ id: '12', parent: 12, payload: '12', tag: 'new' },
      { id: '9223372036854775807', parent: 7, payload: 'CD', tag: '保留' }], parents: [{ id: 7 }, { id: 12 }], violations: [] });
    const business = new DatabaseSync(targetPath);
    try {
      business.exec(`DELETE FROM child_ready;
        CREATE UNIQUE INDEX uq_payload ON child_ready(payload);
        CREATE UNIQUE INDEX uq_partial ON child_ready(parent) WHERE parent=7;
        INSERT INTO child_ready VALUES(5,12,X'00FF','保留');`);
    } finally { business.close(); }
    await dialog.getByRole('button', { name: text.remove('parent'), exact: true }).click();
    await dialog.getByLabel(text.scope, { exact: true }).selectOption('merge');
    const mapping = dialog.getByText(text.mapping('child'), { exact: true });
    if (await mapping.evaluate(node => node.closest('details')?.open)) await mapping.click();
    await mapping.click();
    const businessKey = dialog.getByLabel(text.matchKey('child'), { exact: true });
    await expect(businessKey.locator('option')).toHaveText([text.primaryKey, text.uniqueKey('uq_payload', ['payload'])]);
    await businessKey.selectOption('key:uq_payload');
    await dialog.getByLabel(text.mapColumn('child', 'id'), { exact: true }).selectOption('');
    await dialog.getByLabel(profileText.name, { exact: true }).fill('按业务键归档');
    await dialog.getByRole('button', { name: profileText.add, exact: true }).click();
    await expect(dialog.getByText(profileText.saved, { exact: true })).toBeVisible();
    await businessKey.selectOption('');
    await dialog.getByLabel(profileText.select, { exact: true }).selectOption('按业务键归档');
    await dialog.getByRole('button', { name: profileText.apply, exact: true }).click();
    await expect(dialog.getByText(profileText.applied, { exact: true })).toBeVisible();
    const beforeBusiness = readAppend();
    await preview.click();
    await expect(dialog.getByText('child_ready · 匹配键 uq_payload（payload）', { exact: true })).toBeVisible();
    await expect(dialog.getByText('child → child_ready · 匹配 1 行，更新 1 行，插入 1 行', { exact: true })).toBeVisible();
    expect(readAppend()).toEqual(beforeBusiness);
    await dialog.getByLabel(text.confirmTable, { exact: true }).fill('main.child_ready');
    await apply.click();
    await expect(dialog.getByText('已合并 1 张 SQLite 表，更新 1 行，插入 1 行', { exact: true })).toBeVisible();
    expect(readAppend()).toEqual({ rows: [{ id: '5', parent: 7, payload: '00FF', tag: '保留' }, { id: '6', parent: 12, payload: '12', tag: 'new' }],
      parents: [{ id: 7 }, { id: 12 }], violations: [] });
    await dialog.getByLabel(text.scope, { exact: true }).selectOption('replace');
    const targetScope = dialog.getByLabel(text.targetScope('child'), { exact: true });
    await targetScope.selectOption('filtered');
    await expect(preview).toBeDisabled();
    await expect(dialog.getByText(text.targetFilterRequired('child_ready'), { exact: true })).toBeVisible();
    const addParentFilter = async (title: string) => {
      const editor = dialog.getByRole('group', { name: title, exact: true });
      await editor.getByRole('button', { name: filters.addFilter, exact: true }).click();
      await editor.getByLabel(filters.filterColumn(1), { exact: true }).selectOption('parent');
      await editor.getByLabel(filters.filterKind(1), { exact: true }).selectOption('integer');
      await editor.getByLabel(filters.filterValue(1), { exact: true }).fill('7');
    };
    await addParentFilter(text.targetFilter('child'));
    const sourceSummary = dialog.locator('summary').filter({ hasText: text.sourceFilter('child') });
    if (!await sourceSummary.evaluate(node => node.closest('details')?.open)) await sourceSummary.click();
    await addParentFilter(text.sourceFilter('child'));
    await dialog.getByLabel(profileText.name, { exact: true }).fill('按父记录范围替换');
    await dialog.getByRole('button', { name: profileText.add, exact: true }).click();
    await expect(dialog.getByText(profileText.saved, { exact: true })).toBeVisible();
    await targetScope.selectOption('all');
    await dialog.getByLabel(profileText.select, { exact: true }).selectOption('按父记录范围替换');
    await dialog.getByRole('button', { name: profileText.apply, exact: true }).click();
    await expect(targetScope).toHaveValue('filtered');
    const beforeScoped = readAppend();
    await preview.click();
    await expect(dialog.getByText('child → child_ready · 条件内删除 1 行，写入 1 行', { exact: true })).toBeVisible();
    await expect(dialog.locator('pre')).toContainText('DELETE FROM main."child_ready" WHERE');
    expect(readAppend()).toEqual(beforeScoped);
    await replaceConfirmation.fill('替换 main.child_ready');
    await replace.click();
    await expect(dialog.getByText('已替换 1 张 SQLite 表的数据，删除 1 行，写入 1 行', { exact: true })).toBeVisible();
    expect(readAppend()).toEqual({ rows: [{ id: '6', parent: 12, payload: '12', tag: 'new' }, { id: '7', parent: 7, payload: '00FF', tag: 'new' }],
      parents: [{ id: 7 }, { id: 12 }], violations: [] });

    const savedTarget = readAppend();
    const targetFile = dialog.getByLabel(text.target, { exact: true });
    const targetTable = dialog.getByLabel(text.name('child'), { exact: true });
    await preview.click();
    await expect(dialog.getByText('child → child_ready · 条件内删除 1 行，写入 1 行', { exact: true })).toBeVisible();
    await replaceConfirmation.fill('替换 main.child_ready');
    await expect(replace).toBeEnabled();
    await targetFile.selectOption('transfer-alternate');
    await expect(targetTable.locator('option:checked')).toHaveText(text.unavailableTarget('child_ready'));
    await expect(preview).toBeDisabled();
    await expect(replaceConfirmation).toHaveCount(0);
    await expect(replace).toBeDisabled();
    changeAlternate(`CREATE TABLE child_ready(id INTEGER PRIMARY KEY, parent INTEGER REFERENCES parent_ready(id), raw BLOB, tag TEXT DEFAULT 'other');
      INSERT INTO child_ready VALUES(22,7,X'77','命中'),(23,12,X'99','保留');`);
    await targetFile.selectOption('transfer-target');
    await targetFile.selectOption('transfer-alternate');
    await expect(targetTable.locator('option:checked')).toHaveText('child_ready');
    await expect(targetScope).toHaveValue('filtered');
    await preview.click();
    await expect(dialog.getByRole('alert')).toContainText('字段映射不可用：value → payload');
    await expect(replace).toBeDisabled();
    changeAlternate('ALTER TABLE child_ready RENAME COLUMN raw TO payload');
    await preview.click();
    await expect(dialog.getByText('child → child_ready · 条件内删除 1 行，写入 1 行', { exact: true })).toBeVisible();
    await expect(replaceConfirmation).toHaveValue('');
    await expect(replace).toBeDisabled();
    await replaceConfirmation.fill('替换 main.child_ready');
    await replace.click();
    await expect(dialog.getByText('已替换 1 张 SQLite 表的数据，删除 1 行，写入 1 行', { exact: true })).toBeVisible();
    const alternate = new DatabaseSync(alternatePath, { readOnly: true });
    try {
      expect(alternate.prepare('SELECT id,parent,hex(payload) AS payload,tag FROM child_ready ORDER BY id').all()).toEqual([
        { id: 23, parent: 12, payload: '99', tag: '保留' }, { id: 24, parent: 7, payload: '00FF', tag: 'other' },
      ]);
      expect(alternate.prepare('SELECT * FROM child').all()).toEqual([{ id: 99 }]);
    } finally { alternate.close(); }
    expect(readAppend()).toEqual(savedTarget);
    expect(readFileSync(sourcePath)).toEqual(sourceBytes);
    expect(pageErrors).toEqual([]);
    await dialog.getByRole('button', { name: text.close, exact: true }).click();
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  }
});

test('SQLite 同批建表与写入已有表，双向绑定外键并在外键失败时回滚', async ({}, info) => {
  if (process.env.DBARK_INTEGRATION_ENABLED !== '0' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL)
    throw Error('只允许离线 SQLite 源码验收');
  const sourcePath = join(realpathSync(dataDir), '混合建表来源.sqlite');
  const targetPath = join(realpathSync(dataDir), '混合建表目标.sqlite');
  const source = new DatabaseSync(sourcePath), target = new DatabaseSync(targetPath);
  try {
    source.exec(`CREATE TABLE source_parent(id INTEGER PRIMARY KEY, note TEXT);
      INSERT INTO source_parent VALUES(1,'更新父项'),(2,'新父项');
      CREATE TABLE new_detail(id INTEGER PRIMARY KEY, parent_id INTEGER REFERENCES source_parent(id));
      INSERT INTO new_detail VALUES(20,2),(21,1);
      CREATE TRIGGER guard_detail BEFORE INSERT ON new_detail WHEN NEW.id>=20
        BEGIN SELECT RAISE(ABORT,'限制后续写入'); END;
      CREATE TABLE source_link(id INTEGER PRIMARY KEY, detail_id INTEGER REFERENCES new_detail(id));
      INSERT INTO source_link VALUES(4,20);
      CREATE TABLE scratch_old(id INTEGER PRIMARY KEY);
      INSERT INTO scratch_old VALUES(5);`);
    target.exec(`CREATE TABLE target_parent(id INTEGER PRIMARY KEY, note TEXT);
      INSERT INTO target_parent VALUES(1,'旧父项');
      CREATE TABLE source_parent(id INTEGER PRIMARY KEY, note TEXT);
      INSERT INTO source_parent VALUES(2,'未配对同名表');
      CREATE TABLE target_link(id INTEGER PRIMARY KEY, detail_id INTEGER REFERENCES detail_copy(id));`);
  } finally { source.close(); target.close(); }
  const sourceBytes = readFileSync(sourcePath);
  const inspect = () => {
    const db = new DatabaseSync(targetPath, { readOnly: true });
    try {
      const names = db.prepare("SELECT name FROM sqlite_schema WHERE type='table' ORDER BY name").all().map(row => row.name);
      return { names, parents: db.prepare('SELECT * FROM target_parent ORDER BY id').all(),
        unpaired: db.prepare('SELECT * FROM source_parent').all(), links: db.prepare('SELECT * FROM target_link').all(),
        details: names.includes('detail_copy') ? db.prepare('SELECT * FROM detail_copy').all() : [],
        emptyCopy: names.includes('scratch_copy') ? db.prepare('SELECT * FROM scratch_copy').all() : undefined,
        references: db.prepare("SELECT \"table\" FROM pragma_foreign_key_list('detail_copy')").all() };
    } finally { db.close(); }
  };
  const before = inspect();
  try {
    await openTransferConnections(sourcePath, targetPath);
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: text.title, exact: true })).click();
    const dialog = page.getByRole('dialog', { name: text.title, exact: true });
    const button = (name: string) => dialog.getByRole('button', { name, exact: true });
    const modeFor = (table: string) => dialog.getByLabel(text.tableMode(table), { exact: true });
    const defaultMode = dialog.getByLabel(text.scope, { exact: true });
    await dialog.getByLabel(text.source, { exact: true }).selectOption('transfer-source');
    await dialog.getByLabel(text.target, { exact: true }).selectOption('transfer-target');
    await defaultMode.selectOption('update-existing');
    await dialog.getByLabel(text.tables, { exact: true }).selectOption(['new_detail', 'scratch_old', 'source_link', 'source_parent']);
    await button(text.add).click();
    await modeFor('scratch_old').selectOption('structure');
    await modeFor('new_detail').selectOption('data');
    await modeFor('source_link').selectOption('append');
    await dialog.getByLabel(text.name('source_parent'), { exact: true }).selectOption('target_parent');
    await dialog.getByLabel(text.name('source_link'), { exact: true }).selectOption('target_link');
    await dialog.getByLabel(text.name('scratch_old'), { exact: true }).fill('scratch_copy');
    await dialog.getByLabel(text.name('new_detail'), { exact: true }).fill('detail_copy');
    await dialog.getByRole('checkbox', { name: text.includeTriggers, exact: true }).check();
    await dialog.getByText(text.sourceFilter('new_detail'), { exact: true }).click();
    const filter = dialog.getByRole('group', { name: text.sourceFilter('new_detail'), exact: true });
    await filter.getByRole('button', { name: filters.addFilter, exact: true }).click();
    await filter.getByLabel(filters.filterColumn(1), { exact: true }).selectOption('id');
    await filter.getByLabel(filters.filterKind(1), { exact: true }).selectOption('integer');
    await filter.getByLabel(filters.filterValue(1), { exact: true }).fill('20');
    await dialog.getByText(profileText.title, { exact: true }).click();
    await dialog.getByLabel(profileText.name, { exact: true }).fill('建表并写入已有表');
    await button(profileText.add).click();
    await expect(dialog.getByText(profileText.saved, { exact: true })).toBeVisible();
    await modeFor('scratch_old').selectOption('append');
    await dialog.getByLabel(profileText.select, { exact: true }).selectOption('建表并写入已有表');
    await button(profileText.apply).click();
    await expect(modeFor('scratch_old')).toHaveValue('structure');
    await expect(modeFor('new_detail')).toHaveValue('data');
    await expect(modeFor('source_link')).toHaveValue('append');

    const plan = async () => {
      await button(text.preview).click();
      const preview = dialog.getByRole('group', { name: text.preview, exact: true });
      await expect(preview.getByText('new_detail → detail_copy · 新建结构和数据', { exact: true })).toBeVisible();
      await expect(preview.getByText('scratch_old → scratch_copy · 新建空表', { exact: true })).toBeVisible();
      await expect(preview.getByText('使用已有父表 source_parent → target_parent', { exact: true })).toBeVisible();
      await expect(preview.locator('pre')).toContainText('REFERENCES "target_parent"(id)');
      await expect(preview.getByText('new_detail → detail_copy · 筛选后 1 行', { exact: true })).toBeVisible();
      await preview.getByLabel(text.confirm, { exact: true }).fill('main');
      expect(inspect()).toEqual(before);
    };
    await plan();
    await button(text.apply).click();
    await expect(dialog.getByText(/目标表 detail_copy 的记录违反外键约束.*整批已回滚/)).toBeVisible();
    expect(inspect()).toEqual(before);
    await defaultMode.selectOption('merge');
    await plan();
    await button(text.apply).click();
    await expect(dialog.getByText('已确认创建 2 张 SQLite 表，已复制 1 行，已复制 1 个触发器。已传输 2 张 SQLite 表，更新 1 行，写入 2 行',
      { exact: true })).toBeVisible();
    expect((await page.evaluate(() => window.dbark.invoke('tasks.list', {}))).find(task =>
      task.dataTransferReceipt?.outcome === 'completed')).toMatchObject({ dataTransferReceipt: {
      tables: expect.arrayContaining([{ name: 'scratch_copy', sourceName: 'scratch_old', structure: 'created', rows: null }]),
      triggers: [expect.objectContaining({ table: 'detail_copy', status: 'verified' })],
    } });
    expect(inspect()).toEqual({ names: ['detail_copy', 'scratch_copy', ...before.names], links: [{ id: 4, detail_id: 20 }],
      parents: [{ id: 1, note: '更新父项' }, { id: 2, note: '新父项' }], unpaired: before.unpaired,
      details: [{ id: 20, parent_id: 2 }], emptyCopy: [], references: [{ table: 'target_parent' }] });
    const db = new DatabaseSync(targetPath);
    try {
      expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
      expect(() => db.exec('INSERT INTO detail_copy VALUES(22,2)')).toThrow('限制后续写入');
    } finally { db.close(); }
    expect(readFileSync(sourcePath)).toEqual(sourceBytes);
    expect(pageErrors).toEqual([]);
    await modeFor('scratch_old').selectOption('append');
    await expect(dialog.getByLabel(text.name('scratch_old'), { exact: true })).toHaveValue('scratch_copy');
    await button(text.close).click();
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  }
});

test('SQLite 逐表替换、补入和追加，按替换后的父键写入并整批回滚', async ({}, info) => {
  if (process.env.DBARK_INTEGRATION_ENABLED !== '0' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL)
    throw Error('只允许离线 SQLite 源码验收');
  const sourcePath = join(realpathSync(dataDir), '逐表写入来源.sqlite');
  const targetPath = join(realpathSync(dataDir), '逐表写入目标.sqlite');
  const source = new DatabaseSync(sourcePath);
  const target = new DatabaseSync(targetPath);
  try {
    source.exec(`CREATE TABLE source_parent(id INTEGER PRIMARY KEY, code TEXT);
      INSERT INTO source_parent VALUES(7,'new-account');
      CREATE TABLE source_child(id INTEGER PRIMARY KEY, ref INTEGER REFERENCES source_parent(id), note TEXT);
      INSERT INTO source_child VALUES(20,7,'blocked');
      CREATE TABLE source_stock(id INTEGER PRIMARY KEY, note TEXT);
      INSERT INTO source_stock VALUES(1,'来源库存'),(2,'新库存');`);
    target.exec(`CREATE TABLE target_parent(id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL);
      CREATE UNIQUE INDEX parent_business ON target_parent(code);
      INSERT INTO target_parent VALUES(100,'old-account');
      CREATE TABLE target_child(id INTEGER PRIMARY KEY, parent_id INTEGER REFERENCES target_parent(id),
        note TEXT CHECK(note<>'blocked'));
      INSERT INTO target_child VALUES(10,NULL,'原有明细');
      CREATE TABLE target_stock(id INTEGER PRIMARY KEY, note TEXT);
      INSERT INTO target_stock VALUES(1,'原库存');`);
  } finally { source.close(); target.close(); }
  const inspect = () => {
    const db = new DatabaseSync(targetPath, { readOnly: true });
    try {
      return { parents: db.prepare('SELECT * FROM target_parent ORDER BY id').all(),
        children: db.prepare('SELECT * FROM target_child ORDER BY id').all(),
        stock: db.prepare('SELECT * FROM target_stock ORDER BY id').all(),
        sequence: db.prepare("SELECT seq FROM sqlite_sequence WHERE name='target_parent'").get()?.seq,
        violations: db.prepare('PRAGMA foreign_key_check').all() };
    } finally { db.close(); }
  };
  const before = inspect();
  try {
    await openTransferConnections(sourcePath, targetPath);
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: text.title, exact: true })).click();
    const dialog = page.getByRole('dialog', { name: text.title, exact: true });
    const button = (name: string) => dialog.getByRole('button', { name, exact: true });
    const defaultMode = dialog.getByLabel(text.scope, { exact: true });
    const modeFor = (table: string) => dialog.getByLabel(text.tableMode(table), { exact: true });
    await dialog.getByLabel(text.source, { exact: true }).selectOption('transfer-source');
    await dialog.getByLabel(text.target, { exact: true }).selectOption('transfer-target');
    await defaultMode.selectOption('append');
    await dialog.getByLabel(text.tables, { exact: true }).selectOption(['source_child', 'source_parent', 'source_stock']);
    await button(text.add).click();
    for (const name of ['child', 'parent', 'stock']) {
      await dialog.getByLabel(text.name('source_' + name), { exact: true }).selectOption('target_' + name);
    }
    await modeFor('source_parent').selectOption('replace');
    await modeFor('source_stock').selectOption('skip-existing');
    await dialog.getByText(text.mapping('source_parent'), { exact: true }).click();
    await dialog.getByLabel(text.mapColumn('source_parent', 'id'), { exact: true }).selectOption('');
    await dialog.getByText(text.mapping('source_child'), { exact: true }).click();
    await dialog.getByLabel(text.foreignKey('target_parent', ['parent_id']), { exact: true })
      .selectOption({ label: text.foreignKey('source_parent', ['ref']) });
    await dialog.getByLabel(text.parentMatchKey('target_parent'), { exact: true }).selectOption('key:parent_business');

    await dialog.getByText(profileText.title, { exact: true }).click();
    await dialog.getByLabel(profileText.name, { exact: true }).fill('逐表传输');
    await button(profileText.add).click();
    await expect(dialog.getByText(profileText.saved, { exact: true })).toBeVisible();
    await defaultMode.selectOption('merge');
    await expect(modeFor('source_parent')).toHaveValue('replace');
    await expect(modeFor('source_stock')).toHaveValue('skip-existing');
    await dialog.getByLabel(profileText.select, { exact: true }).selectOption('逐表传输');
    await button(profileText.apply).click();
    await expect(defaultMode).toHaveValue('append');
    await expect(modeFor('source_parent')).toHaveValue('replace');
    await expect(modeFor('source_stock')).toHaveValue('skip-existing');

    const plan = async () => {
      await button(text.preview).click();
      const preview = dialog.getByRole('group', { name: text.preview, exact: true });
      await expect(preview.getByText('source_parent → target_parent · 替换 · 删除 1 行，写入 1 行', { exact: true })).toBeVisible();
      await expect(preview.getByText('source_child → target_child · 追加 · 1 行', { exact: true })).toBeVisible();
      await expect(preview.getByText('source_stock → target_stock · 补入 · 匹配 1 行，插入 1 行，跳过 1 行', { exact: true })).toBeVisible();
      const sql = await preview.locator('pre').innerText();
      const indexes = ['DELETE FROM main."target_parent"', 'INSERT OR ABORT INTO main."target_parent"',
        'INSERT OR ABORT INTO main."target_child"'].map(fragment => sql.indexOf(fragment));
      expect(indexes[0]).toBeGreaterThanOrEqual(0);
      expect(indexes[1]).toBeGreaterThan(indexes[0]);
      expect(indexes[2]).toBeGreaterThan(indexes[1]);
      const input = preview.getByLabel(text.confirmReplace, { exact: true });
      await input.fill('main');
      await expect(button(text.applyMixedReplace)).toBeDisabled();
      await input.fill('替换 main');
      expect(inspect()).toEqual(before);
    };
    await plan();
    await button(text.applyMixedReplace).click();
    await expect(dialog.getByText(/SQLite 传输（含替换）未提交，整批已回滚/)).toBeVisible();
    expect(inspect()).toEqual(before);

    const corrected = new DatabaseSync(sourcePath);
    try { corrected.exec("UPDATE source_child SET note='新明细'"); }
    finally { corrected.close(); }
    const sourceBytes = readFileSync(sourcePath);
    await plan();
    await button(text.applyMixedReplace).click();
    await expect(dialog.getByText('已传输 3 张 SQLite 表，删除 1 行，更新 0 行，写入 3 行', { exact: true })).toBeVisible();
    expect((await page.evaluate(() => window.dbark.invoke('tasks.list', {}))).find(task =>
      task.dataTransferReceipt?.outcome === 'completed')).toMatchObject({ dataTransferReceipt: {
      tables: expect.arrayContaining([
        { name: 'target_parent', sourceName: 'source_parent', structure: 'existing', rows: 1, replacedRows: 1 },
        { name: 'target_stock', sourceName: 'source_stock', structure: 'existing', rows: 1, matchedRows: 0, insertedRows: 1, skippedSourceRows: 1 },
      ]),
    } });
    expect(inspect()).toEqual({ parents: [{ id: 101, code: 'new-account' }],
      children: [...before.children, { id: 20, parent_id: 101, note: '新明细' }],
      stock: [...before.stock, { id: 2, note: '新库存' }], sequence: 101, violations: [] });
    expect(readFileSync(sourcePath)).toEqual(sourceBytes);
    expect(pageErrors).toEqual([]);
    await dialog.getByRole('button', { name: text.close, exact: true }).click();
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  }
});

test('SQLite 传输按业务键转换已有父键，并沿订单、明细和序列号传递新键', async ({}, info) => {
  if (process.env.DBARK_INTEGRATION_ENABLED !== '0' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL)
    throw Error('只允许离线 SQLite 源码验收');
  const sourcePath = join(realpathSync(dataDir), '外键转换来源.sqlite');
  const targetPath = join(realpathSync(dataDir), '外键转换目标.sqlite');
  const alternatePath = join(realpathSync(dataDir), '外键转换另一目标.sqlite');
  const source = new DatabaseSync(sourcePath);
  try {
    source.exec(`CREATE TABLE source_parent(id INTEGER PRIMARY KEY, order_no TEXT);
      INSERT INTO source_parent VALUES(7,'ord-9');
      CREATE TABLE source_child(id INTEGER PRIMARY KEY, ref INTEGER REFERENCES SOURCE_PARENT(id), line TEXT, note TEXT);
      INSERT INTO source_child VALUES(15,7,'a','子记录');
      CREATE TABLE source_serial(id INTEGER PRIMARY KEY, child_ref INTEGER REFERENCES source_child(id))`);
  } finally { source.close(); }
  const target = new DatabaseSync(targetPath);
  try {
    target.exec(`CREATE TABLE target_parent(id INTEGER PRIMARY KEY, code TEXT NOT NULL);
      CREATE UNIQUE INDEX parent_business ON target_parent(code COLLATE NOCASE);
      INSERT INTO target_parent VALUES(7,'其它业务'),(900,'ORD-9');
      CREATE TABLE target_child(id INTEGER PRIMARY KEY,parent_id INTEGER REFERENCES target_parent(id),line TEXT,note TEXT);
      CREATE UNIQUE INDEX child_business ON target_child(parent_id,line COLLATE NOCASE);
      CREATE TABLE target_serial(id INTEGER PRIMARY KEY,item_id INTEGER REFERENCES target_child(id))`);
  } finally { target.close(); }
  const alternate = new DatabaseSync(alternatePath);
  try {
    alternate.exec(`CREATE TABLE target_parent(id INTEGER PRIMARY KEY, code TEXT NOT NULL);
      CREATE UNIQUE INDEX parent_business ON target_parent(code COLLATE NOCASE);
      INSERT INTO target_parent VALUES(7,'其它业务'),(990,'ORD-9');
      CREATE TABLE target_child(id INTEGER PRIMARY KEY,parent_id INTEGER REFERENCES target_parent(id),line TEXT,note TEXT);
      CREATE UNIQUE INDEX child_business ON target_child(parent_id,line COLLATE NOCASE);
      INSERT INTO target_child VALUES(501,990,'a','另一目标原值');
      CREATE TABLE target_serial(id INTEGER PRIMARY KEY,item_id INTEGER REFERENCES target_child(id))`);
  } finally { alternate.close(); }
  const sourceBytes = readFileSync(sourcePath);
  function inspect(path = targetPath) {
    const db = new DatabaseSync(path, { readOnly: true });
    try { return { children: db.prepare('SELECT * FROM target_child ORDER BY id').all(), parents: db.prepare('SELECT * FROM target_parent ORDER BY id').all(),
      serials: db.prepare('SELECT * FROM target_serial ORDER BY id').all(), violations: db.prepare('PRAGMA foreign_key_check').all() }; }
    finally { db.close(); }
  }
  const before = inspect();
  try {
    await openTransferConnections(sourcePath, targetPath, alternatePath);
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: text.title, exact: true })).click();
    const dialog = page.getByRole('dialog', { name: text.title, exact: true });
    await dialog.getByLabel(text.source, { exact: true }).selectOption('transfer-source');
    await dialog.getByLabel(text.target, { exact: true }).selectOption('transfer-target');
    await dialog.getByLabel(text.scope, { exact: true }).selectOption('append');
    await dialog.getByLabel(text.tables, { exact: true }).selectOption('source_child');
    await dialog.getByRole('button', { name: text.add, exact: true }).click();
    await dialog.getByLabel(text.name('source_child'), { exact: true }).selectOption('target_child');
    await dialog.getByText(text.mapping('source_child'), { exact: true }).click();
    const link = dialog.getByLabel(text.foreignKey('target_parent', ['parent_id']), { exact: true });
    await link.selectOption({ label: text.foreignKey('SOURCE_PARENT', ['ref']) });
    await dialog.getByLabel(text.parentMatchKey('target_parent'), { exact: true }).selectOption('key:parent_business');
    await dialog.getByLabel(text.parentKeyField('source_parent', 'code'), { exact: true }).selectOption('order_no');
    await expect(dialog.getByLabel(text.mapColumn('source_child', 'parent_id'), { exact: true })).toBeDisabled();
    await dialog.getByText(profileText.title, { exact: true }).click();
    await dialog.getByLabel(profileText.name, { exact: true }).fill('按订单号配对父表');
    await dialog.getByRole('button', { name: profileText.add, exact: true }).click();
    await expect(dialog.getByText(profileText.saved, { exact: true })).toBeVisible();
    await link.selectOption('');
    await dialog.getByLabel(profileText.select, { exact: true }).selectOption('按订单号配对父表');
    await dialog.getByRole('button', { name: profileText.apply, exact: true }).click();
    await expect(link).toHaveValue('0');
    await dialog.getByRole('button', { name: text.preview, exact: true }).click();
    await expect(dialog.getByText('target_child · 按已有父记录转换 1 项外键', { exact: true })).toBeVisible();
    expect(inspect()).toEqual(before);
    await dialog.getByLabel(text.confirmTable, { exact: true }).fill('main.target_child');
    await dialog.getByRole('button', { name: text.apply, exact: true }).click();
    await expect(dialog.getByText('已向 1 张 SQLite 表追加 1 行', { exact: true })).toBeVisible();
    expect(inspect()).toEqual({ ...before, children: [{ id: 15, parent_id: 900, line: 'a', note: '子记录' }] });
    expect(readFileSync(sourcePath)).toEqual(sourceBytes);
    const changedSource = new DatabaseSync(sourcePath);
    try { changedSource.exec(`UPDATE source_child SET line='A' WHERE id=15;
      INSERT INTO source_parent VALUES(8,'ord-10'); INSERT INTO source_child VALUES(66,8,'a','本批新增父记录');
      INSERT INTO source_serial VALUES(51,15),(52,66)`); }
    finally { changedSource.close(); }
    const sourceWithNewParent = readFileSync(sourcePath);
    await dialog.getByLabel(text.scope, { exact: true }).selectOption('merge');
    await dialog.getByLabel(text.matchKey('source_child'), { exact: true }).selectOption('key:child_business');
    await dialog.getByLabel(text.tables, { exact: true }).selectOption('source_parent');
    await dialog.getByRole('button', { name: text.add, exact: true }).click();
    await dialog.getByLabel(text.name('source_parent'), { exact: true }).selectOption('target_parent');
    await dialog.getByText(text.mapping('source_parent'), { exact: true }).click();
    await dialog.getByLabel(text.matchKey('source_parent'), { exact: true }).selectOption('key:parent_business');
    await dialog.getByLabel(text.mapColumn('source_parent', 'code'), { exact: true }).selectOption('order_no');
    await dialog.getByLabel(text.tables, { exact: true }).selectOption('source_serial');
    await dialog.getByRole('button', { name: text.add, exact: true }).click();
    await dialog.getByLabel(text.name('source_serial'), { exact: true }).selectOption('target_serial');
    await dialog.getByText(text.mapping('source_serial'), { exact: true }).click();
    await dialog.getByLabel(text.foreignKey('target_child', ['item_id']), { exact: true })
      .selectOption({ label: text.foreignKey('source_child', ['child_ref']) });
    await dialog.getByLabel(text.parentMatchKey('target_child'), { exact: true }).selectOption('key:child_business');
    await dialog.getByLabel(text.parentKeyField('source_child', 'parent_id'), { exact: true }).selectOption('ref');
    const beforeBatch = inspect();
    await dialog.getByRole('button', { name: text.preview, exact: true }).click();
    await expect(dialog.getByText('target_child · 按同批写入后的父记录转换 1 项外键', { exact: true })).toBeVisible();
    await expect(dialog.getByText('target_serial · 按同批写入后的父记录转换 1 项外键', { exact: true })).toBeVisible();
    const sql = await dialog.locator('pre').innerText();
    expect([...sql.matchAll(/INSERT OR ABORT INTO main\."(target_\w+)"/g)].map(match => match[1]))
      .toEqual(['target_parent', 'target_child', 'target_serial']);
    expect(inspect()).toEqual(beforeBatch);
    await dialog.getByLabel(text.confirm, { exact: true }).fill('main');
    await dialog.getByRole('button', { name: text.apply, exact: true }).click();
    await expect(dialog.getByText('已合并 3 张 SQLite 表，更新 1 行，插入 4 行', { exact: true })).toBeVisible();
    expect(inspect()).toEqual({
      children: [{ id: 15, parent_id: 900, line: 'a', note: '子记录' }, { id: 16, parent_id: 901, line: 'a', note: '本批新增父记录' }],
      parents: [...before.parents, { id: 901, code: 'ord-10' }], serials: [{ id: 51, item_id: 15 }, { id: 52, item_id: 16 }], violations: [],
    });

    const firstTarget = inspect();
    await dialog.getByLabel(text.target, { exact: true }).selectOption('transfer-alternate');
    await expect(dialog.getByLabel(text.name('source_child'), { exact: true }).locator('option:checked')).toHaveText('target_child');
    await dialog.getByRole('button', { name: text.preview, exact: true }).click();
    await expect(dialog.getByText('target_child · 按同批写入后的父记录转换 1 项外键', { exact: true })).toBeVisible();
    await expect(dialog.getByText('target_serial · 按同批写入后的父记录转换 1 项外键', { exact: true })).toBeVisible();
    await dialog.getByLabel(text.confirm, { exact: true }).fill('main');
    await dialog.getByRole('button', { name: text.apply, exact: true }).click();
    await expect(dialog.getByText('已合并 3 张 SQLite 表，更新 1 行，插入 4 行', { exact: true })).toBeVisible();
    expect(inspect(alternatePath)).toEqual({
      children: [{ id: 501, parent_id: 990, line: 'a', note: '子记录' }, { id: 502, parent_id: 991, line: 'a', note: '本批新增父记录' }],
      parents: [{ id: 7, code: '其它业务' }, { id: 990, code: 'ORD-9' }, { id: 991, code: 'ord-10' }],
      serials: [{ id: 51, item_id: 501 }, { id: 52, item_id: 502 }], violations: [],
    });
    expect(inspect()).toEqual(firstTarget);
    expect(readFileSync(sourcePath)).toEqual(sourceWithNewParent);
    expect(pageErrors).toEqual([]);
    await dialog.getByRole('button', { name: text.close, exact: true }).click();
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  }
});
