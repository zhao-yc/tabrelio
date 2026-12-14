import { clickSidebarAction } from './sidebar-menu';
import ExcelJS from 'exceljs';
import { join } from 'node:path';
import { copyFile } from 'node:fs/promises';
import type { RowDataPacket } from 'mysql2/promise';
import { test, expect, desktop, page, dataDir } from './desktop-fixture';
import { enabled, isolatedDatabase, type LiveContext } from './live-helpers';
import { excelImportZh } from '../../src/shared/excelTransfer';
import { importMappingZh } from '../../src/renderer/locales/importMapping.zh-CN';
import { importPresetsZh } from '../../src/renderer/locales/importPresets.zh-CN';
import { fileImportConflictZh as conflictText } from '../../src/renderer/locales/fileImportConflict.zh-CN';
import { excelTransferZh as excelText } from '../../src/renderer/locales/excelTransfer.zh-CN';

test.use({ trace: 'off' });

/** 主对话只在已核对的 200 隔离实例显式启用；本任务默认不访问网络或业务库。 */
async function openTable(context: LiveContext, table: string) {
  const connection = page.locator('.connection-node').filter({ has: page.locator('.connection-row').getByText(context.connectionName, { exact: true }) });
  const row = connection.locator('.connection-row'); await row.getByRole('button', { name: context.connectionName, exact: true }).focus();
  await clickSidebarAction(row, { name: '刷新连接', exact: true });
  const database = connection.locator('.database-row').getByRole('button', { name: context.database, exact: true }); await expect(database).toBeVisible();
  if (!(await connection.locator('.object-row').getByText(table, { exact: true }).isVisible())) await database.click();
  await connection.locator('.object-row').getByText(table, { exact: true }).click();
  await expect(page.locator('.table-tab:visible .loading-overlay')).toHaveCount(0);
}

/** 只替换原生对话框返回的文件路径。 */
async function answerExcelFile(mode: 'import' | 'export', path: string) {
  await desktop.evaluate(({ dialog }, input) => {
    if (input.mode === 'export') dialog.showSaveDialog = (async () => ({ canceled: false, filePath: input.path })) as typeof dialog.showSaveDialog;
    else dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [input.path] })) as typeof dialog.showOpenDialog;
  }, { mode, path });
}

/** 范围、协议、映射和提交全部通过实际界面操作。 */
async function excelDialog(mode: 'import' | 'export', path: string, chooseImmediately = true) {
  await answerExcelFile(mode, path);
  await (await (await import('./navigation-menu')).navigationMenuItem(page.locator('.table-tab:visible'), { name: mode === 'import' ? '导入' : '导出', exact: true })).click();
  await page.getByRole('dialog').getByRole('combobox').first().selectOption('xlsx');
  const modal = page.getByRole('dialog'); await expect(modal).toContainText(mode === 'import' ? '导入 Excel' : '导出 Excel');
  if (chooseImmediately) await modal.locator('.file-picker').click();
  return modal;
}

test('Excel 按主键跳过和合并，工作簿变化或其他唯一键冲突时保留原记录', async ({}, info) => {
  test.skip(!enabled || process.env.DBARK_XLSX_CONFLICT_NATIVE !== '1', '需要本轮隔离实例');
  const dialect = process.env.DBARK_SEARCH_EDIT_DIALECT, port = Number(process.env.DBARK_TEST_PORT);
  if (process.env.DBARK_TEST_HOST !== '127.0.0.1' || (dialect !== 'mysql' && dialect !== 'mariadb') ||
      !Number.isInteger(port) || port <= 1024 || port > 65535 || !/^[a-f0-9]{64}$/.test(process.env.DBARK_TEST_PASSWORD ?? '') ||
      !/^tabrelio-search-[a-f0-9]{12}$/.test(process.env.DBARK_MYSQL_SEARCH_CONTAINER ?? '')) throw Error('需要本轮回环隔离库');
  test.setTimeout(90000);
  await isolatedDatabase(async context => {
    const { observer } = context;
    const table = 'excel_conflicts', id = '18446744073709551615', amount = '123456789012345678.123456789012';
    await observer.query('USE ??', [context.database]);
    await observer.query(`CREATE TABLE ${table} (id BIGINT UNSIGNED PRIMARY KEY, sku VARCHAR(20) NOT NULL UNIQUE,
      amount DECIMAL(30,12), note VARCHAR(40), payload VARBINARY(8)) ENGINE=InnoDB`);
    await observer.query(`INSERT INTO ${table} VALUES (3,'reserved',3,'范围外',X'0300'),(?, 'existing',1,'原记录',X'01')`, [id]);
    const path = join(dataDir, '合成 Excel 匹配.xlsx');
    const makeWorkbook = async (sku: string) => {
      const book = new ExcelJS.Workbook();
      book.addWorksheet('数据').addRows([['id', 'sku', 'amount', 'note', 'payload'],
        [id, 'existing', amount, '\\N', '\\B:AP8='], ['2', sku, '2.500000000000', '新增行', '\\B:EA==']]);
      await book.xlsx.writeFile(path);
    };
    const read = async () => (await observer.query<RowDataPacket[]>(`SELECT CAST(id AS CHAR) AS id, sku,
      CAST(amount AS CHAR) AS amount, note, HEX(payload) AS payload FROM ${table} ORDER BY ${table}.id`))[0];
    const original = await read();
    await openTable(context, table);
    const prepare = async () => {
      const modal = await excelDialog('import', path);
      await modal.getByRole('combobox', { name: excelText.protocol, exact: true }).selectOption('dbark-v1');
      await expect(modal.getByRole('combobox', { name: '字段“id”的目标列', exact: true })).toHaveValue('id');
      return modal;
    };
    const strategy = (modal: Awaited<ReturnType<typeof prepare>>) => modal.getByLabel(conflictText.mode, { exact: true });
    const apply = (modal: Awaited<ReturnType<typeof prepare>>) => modal.getByRole('button', { name: excelText.startImport, exact: true });
    const selectKey = async (modal: Awaited<ReturnType<typeof prepare>>, mode: string) => {
      await strategy(modal).selectOption(mode);
      await expect(apply(modal)).toBeDisabled();
      await modal.getByLabel(conflictText.key, { exact: true }).selectOption('PRIMARY');
    };
    const receipt = (modal: Awaited<ReturnType<typeof prepare>>) => modal.getByRole('status', { name: conflictText.report, exact: true });
    const counts = async (modal: Awaited<ReturnType<typeof prepare>>, kind: string, values: string[]) => {
      await expect(receipt(modal).getByRole('row').filter({ has: page.getByRole('rowheader', { name: kind, exact: true }) })
        .getByRole('cell')).toHaveText(values);
    };
    const close = (modal: Awaited<ReturnType<typeof prepare>>) => modal.getByRole('button', { name: excelText.done, exact: true }).click();

    await makeWorkbook('new-row');
    const stale = await prepare();
    await selectKey(stale, 'upsert');
    await makeWorkbook('workbook-changed');
    await apply(stale).click();
    await expect(receipt(stale)).toContainText('自预览后已变化');
    await counts(stale, conflictText.committed, ['0', '0', '0', '0']);
    expect(await read()).toEqual(original);
    await close(stale);

    await makeWorkbook('reserved');
    const blocked = await prepare();
    await selectKey(blocked, 'upsert');
    await apply(blocked).click();
    await expect(receipt(blocked)).toContainText(conflictText.batches['rolled-back']);
    await counts(blocked, conflictText.acknowledged, ['0', '1', '0', '0']);
    await counts(blocked, conflictText.committed, ['0', '0', '0', '0']);
    expect(await read()).toEqual(original);
    await close(blocked);

    await makeWorkbook('new-row');
    const skipped = await prepare();
    await selectKey(skipped, 'skip-existing');
    await apply(skipped).click();
    await expect(receipt(skipped)).toContainText(conflictText.completed);
    await counts(skipped, conflictText.committed, ['1', '0', '1', '0']);
    expect(await read()).toEqual([{ id: '2', sku: 'new-row', amount: '2.500000000000', note: '新增行', payload: '10' }, ...original]);
    await close(skipped);

    await observer.query(`DELETE FROM ${table} WHERE id=2`);
    const updated = await prepare();
    await selectKey(updated, 'update-existing');
    await apply(updated).click();
    await expect(receipt(updated)).toContainText(conflictText.completed);
    await counts(updated, conflictText.committed, ['0', '1', '0', '1']);
    expect(await read()).toEqual([original[0], { id, sku: 'existing', amount, note: null, payload: '00FF' }]);
    await close(updated);
    await observer.query(`UPDATE ${table} SET amount=1,note='原记录',payload=X'01' WHERE id=?`, [id]);

    const merged = await prepare();
    await selectKey(merged, 'upsert');
    const mappedNote = merged.getByRole('combobox', { name: '字段“note”的目标列', exact: true });
    await mappedNote.fill('');
    await expect(strategy(merged)).toHaveValue('insert');
    await mappedNote.fill('note');
    await selectKey(merged, 'upsert');
    await apply(merged).click();
    await expect(receipt(merged)).toContainText(conflictText.completed);
    await counts(merged, conflictText.committed, ['1', '1', '0', '0']);
    expect(await read()).toEqual([
      { id: '2', sku: 'new-row', amount: '2.500000000000', note: '新增行', payload: '10' }, original[0],
      { id, sku: 'existing', amount, note: null, payload: '00FF' },
    ]);
    await close(merged);
  }, info, { dialect, captureFailureScreenshot: false });
});

test('XLSX 无标题时按列位置映射，并仅提交首末行之间的数据', async ({}, info) => {
  test.skip(!enabled || process.env.DBARK_XLSX_ROW_RANGE_NATIVE !== '1', '需要本轮隔离实例');
  const port = Number(process.env.DBARK_TEST_PORT);
  if (process.env.DBARK_TEST_HOST !== '127.0.0.1' || !Number.isInteger(port) || port <= 1024 || port > 65535 ||
    !/^tabrelio-search-[a-f0-9]{12}$/.test(process.env.DBARK_MYSQL_SEARCH_CONTAINER ?? '')) throw Error('需要本轮回环隔离库');
  test.setTimeout(90_000);
  await isolatedDatabase(async context => {
    await context.observer.query('USE ??', [context.database]);
    await context.observer.query('CREATE TABLE excel_range (id INT PRIMARY KEY, note TEXT) ENGINE=InnoDB');
    const path = join(dataDir, '无标题行范围.xlsx');
    const book = new ExcelJS.Workbook();
    book.addWorksheet('目录').addRow(['说明']);
    const sheet = book.addWorksheet('数据');
    sheet.addRows([['说明'], ['2', '首条'], ['3', '末条'], [{ formula: '1+1', result: 2 }]]);
    await book.xlsx.writeFile(path);
    const incompatiblePath = join(dataDir, '增加一列.xlsx');
    sheet.getCell('C2').value = '字段增加';
    await book.xlsx.writeFile(incompatiblePath);
    await openTable(context, 'excel_range');
    const modal = await excelDialog('import', path);
    const workbookSheet = modal.getByRole('combobox', { name: '工作表', exact: true });
    await workbookSheet.selectOption({label: '数据'});
    await modal.getByRole('combobox', { name: '文本解释方式', exact: true }).selectOption('dbark-v1');
    await modal.getByRole('spinbutton', { name: excelImportZh.lastDataRow, exact: true }).fill('3');
    await modal.getByRole('spinbutton', { name: '表头所在行', exact: true }).fill('0');
    await modal.getByRole('spinbutton', { name: excelImportZh.firstDataRow, exact: true }).fill('4');
    const apply = modal.getByRole('button', { name: '开始导入', exact: true });
    await expect(apply).toBeDisabled();
    await expect(modal.locator('.error-box')).toContainText('末行不能早于首行');
    await modal.getByRole('spinbutton', { name: excelImportZh.firstDataRow, exact: true }).fill('2');
    const firstTarget = modal.getByRole('combobox', { name: '字段“第1列”的目标列', exact: true });
    await expect(firstTarget).toHaveValue('');
    await modal.getByRole('button', { name: importMappingZh.position, exact: true }).click();
    await expect(firstTarget).toHaveValue('id');
    await expect(modal.getByRole('combobox', { name: '字段“第2列”的目标列', exact: true })).toHaveValue('note');
    await modal.getByRole('button', { name: importMappingZh.clear, exact: true }).click();
    await expect(firstTarget).toHaveValue('');
    await expect(apply).toBeDisabled();
    await modal.getByRole('button', { name: importMappingZh.position, exact: true }).click();
    await expect(modal.locator('.excel-preview tbody tr')).toHaveCount(2);
    await expect(modal.locator('.excel-preview')).toContainText('首条');
    await expect(modal.locator('.excel-preview')).toContainText('末条');
    await modal.screenshot({ path: info.outputPath('无标题 XLSX 字段映射.png') });

    const name = '本例无标题 XLSX 配置', section = modal.getByRole('region', {name: importPresetsZh.title, exact: true});
    const showPresets = () => modal.locator('summary').filter({hasText: importPresetsZh.title}).click();
    const button = (label: string) => section.getByRole('button', {name: label, exact: true});
    const configurations = section.getByLabel(importPresetsZh.choose, {exact: true});
    await showPresets();
    await button(importPresetsZh.read).click();
    await section.getByLabel(importPresetsZh.name, {exact: true}).fill(name);
    await button(importPresetsZh.create).click();
    await expect(configurations.getByRole('option', {name, exact: true})).toHaveCount(1);
    const stored = await page.evaluate(async () => (await window.dbark.invoke('files.importPresets.list', {})).entries);
    expect(stored.map(entry => entry.configuration)).toEqual([{
      format: 'xlsx', encoding: 'utf8', excelOptions: {headerRow: 0, firstDataRow: 2, lastDataRow: 3, protocol: 'dbark-v1'},
      columns: ['第1列', '第2列'], mapping: {第1列: 'id', 第2列: 'note'},
    }]);
    await modal.getByRole('button', {name: '关闭', exact: true}).click();
    await expect(modal).toBeHidden();
    await excelDialog('import', incompatiblePath, false);
    await showPresets();
    await button(importPresetsZh.read).click();
    await configurations.selectOption({label: name});
    await button(importPresetsZh.apply).click();
    await expect(apply).toBeDisabled();
    await modal.locator('.file-picker').click();
    await expect(workbookSheet).toHaveValue('');
    await workbookSheet.selectOption({label: '数据'});
    await expect(modal.locator('.error-box')).toContainText(importPresetsZh.incompatible);
    await expect(apply).toBeDisabled();
    await answerExcelFile('import', path);
    await modal.locator('.file-picker').click();
    await expect(workbookSheet).toHaveValue('');
    await workbookSheet.selectOption({label: '数据'});
    await expect(modal.getByRole('spinbutton', {name: '表头所在行', exact: true})).toHaveValue('0');
    await expect(modal.getByRole('spinbutton', {name: excelImportZh.firstDataRow, exact: true})).toHaveValue('2');
    await expect(modal.getByRole('spinbutton', {name: excelImportZh.lastDataRow, exact: true})).toHaveValue('3');
    await expect(modal.getByRole('combobox', {name: '文本解释方式', exact: true})).toHaveValue('dbark-v1');
    await expect(firstTarget).toHaveValue('id');
    await expect(modal.getByRole('combobox', {name: '字段“第2列”的目标列', exact: true})).toHaveValue('note');
    const [before] = await context.observer.query<RowDataPacket[]>('SELECT id, note FROM excel_range');
    expect(before).toEqual([]);
    await showPresets();
    await firstTarget.scrollIntoViewIfNeeded();
    await modal.screenshot({path: info.outputPath('无标题 XLSX 配置恢复.png')});
    await copyFile(path, info.outputPath('无标题 XLSX 配置合成样例.xlsx'));
    await apply.click();
    await expect(modal.locator('.success-box')).toContainText('2 行', { timeout: 30_000 });
    const [rows] = await context.observer.query<RowDataPacket[]>('SELECT id, note FROM excel_range ORDER BY id');
    expect(rows).toEqual([{ id: 2, note: '首条' }, { id: 3, note: '末条' }]);
  }, info);
});

test('200 隔离库 Excel 样本与完整流式导出、字段映射导入及精度往返', async ({}, testInfo) => {
  test.skip(!enabled, '仅由主对话核对 200 实例和隔离资源后显式启用'); test.setTimeout(120000);
  await isolatedDatabase(async context => {
    const q = (table: string) => `\`${context.database}\`.\`${table}\``;
    // 观察连接只负责建立隔离夹具与断言，不替代应用的导入、导出和任务实现。
    const definition = '(id BIGINT UNSIGNED PRIMARY KEY, amount DECIMAL(30,12), happened DATETIME(6), payload TEXT NULL, bytes VARBINARY(8), flags BIT(64)) ENGINE=InnoDB';
    await context.observer.query(`CREATE TABLE ${q('excel_source')} ${definition}`);
    await context.observer.query(`CREATE TABLE ${q('excel_target')} ${definition}`);
    const parameters = Array.from({ length: 1201 }, (_, index) => [(18446744073709550000n + BigInt(index)).toString(), '123456789012345678.123456789012', '2026-10-15 10:20:30.123456', index === 0 ? null : index === 1 ? '' : index === 2 ? '\\N' : '=SUM(A1)', Buffer.from([0, 1, 255]), '18446744073709551615']).flat();
    // 夹具也显式按精确 DECIMAL 定型，不能在应用运行之前把 BIT64 最大值钳到有符号上限。
    await context.observer.execute(`INSERT INTO ${q('excel_source')} VALUES ${Array.from({ length: 1201 }, () => '(?,?,?,?,?,CAST(CAST(? AS DECIMAL(20,0)) AS UNSIGNED))').join(',')}`, parameters);
    await openTable(context, 'excel_source');
    const samplePath = join(dataDir, '样本.xlsx'), sample = await excelDialog('export', samplePath);
    await expect(sample.getByRole('combobox', { name: '导出范围', exact: true })).toHaveValue('sample');
    await (await (await import('./navigation-menu')).navigationMenuItem(sample, { name: '开始导出', exact: true })).click(); await expect(sample.locator('.success-box')).toContainText('1000 行', { timeout: 30000 }); await (await (await import('./navigation-menu')).navigationMenuItem(sample, { name: '完成', exact: true })).click();
    const sampleBook = new ExcelJS.Workbook(); await sampleBook.xlsx.readFile(samplePath); expect(sampleBook.worksheets[0].rowCount).toBe(1001);
    const fullPath = join(dataDir, '完整.xlsx'), full = await excelDialog('export', fullPath);
    await full.getByRole('combobox', { name: '导出范围', exact: true }).selectOption('all'); await (await (await import('./navigation-menu')).navigationMenuItem(full, { name: '开始导出', exact: true })).click();
    await expect(full.locator('.success-box')).toContainText('1201 行', { timeout: 30000 }); await (await (await import('./navigation-menu')).navigationMenuItem(full, { name: '完成', exact: true })).click();
    const fullBook = new ExcelJS.Workbook(); await fullBook.xlsx.readFile(fullPath); expect(fullBook.worksheets[0].rowCount).toBe(1202);
    expect(fullBook.worksheets[0].getCell('A2').text).toBe('18446744073709550000'); expect(fullBook.worksheets[0].getCell('B2').text).toBe('123456789012345678.123456789012');
    expect(fullBook.worksheets[0].getCell('D5').type).not.toBe(ExcelJS.ValueType.Formula);
    await openTable(context, 'excel_target'); const input = await excelDialog('import', fullPath);
    await input.getByRole('combobox', { name: '文本解释方式', exact: true }).selectOption('dbark-v1');
    // 带 datalist 的目标字段输入在可访问树中是 combobox，保留实际字段映射值断言。
    await expect(input.getByRole('combobox', { name: '字段“id”的目标列', exact: true })).toHaveValue('id');
    await expect(input.getByRole('button', { name: '开始导入', exact: true })).toBeEnabled();
    await page.screenshot({ path: testInfo.outputPath('excel-live-mapping.png') });
    await (await (await import('./navigation-menu')).navigationMenuItem(input, { name: '开始导入', exact: true })).click(); await expect(input.locator('.success-box')).toContainText('1201 行', { timeout: 45000 });
    await expect(input.locator('.error-box')).toHaveCount(0); await (await (await import('./navigation-menu')).navigationMenuItem(input, { name: '完成', exact: true })).click();
    const comparison = `SELECT CAST(id AS CHAR) AS id, CAST(amount AS CHAR) AS amount, DATE_FORMAT(happened, '%Y-%m-%d %H:%i:%s.%f') AS happened, payload, HEX(bytes) AS bytes, CAST(flags AS UNSIGNED) AS flags`;
    const [actual] = await context.observer.query<RowDataPacket[]>(`${comparison} FROM ${q('excel_target')} ORDER BY id`);
    const [expected] = await context.observer.query<RowDataPacket[]>(`${comparison} FROM ${q('excel_source')} ORDER BY id`);
    expect(actual).toEqual(expected); expect(actual).toHaveLength(1201);
  }, testInfo);
});
