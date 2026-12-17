import { readFile } from 'node:fs/promises';
import mysql from 'mysql2/promise';
import type { NetworkConnectionProfile } from '../../src/shared/contracts';
import { mysqlDataTransferTitle, type MysqlDataTransferPreviewInput } from '../../src/shared/mysqlDataTransfer';
import { mysqlDataTransferZh as transfer } from '../../src/renderer/locales/mysqlDataTransfer.zh-CN';
import { dataCompareBatchZh as comparison } from '../../src/renderer/locales/dataCompareBatch.zh-CN';
import { dataCompareMappingZh as mapping } from '../../src/renderer/locales/dataCompareMapping.zh-CN';
import { dataCompareBatchReportSchema, dataCompareReportZh as reportText } from '../../src/shared/dataCompareReport';
import { zh } from '../../src/renderer/locales/zh-CN';
import { confirmOwnedDesktopExit, desktop, expect, page, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';
import { setDataCompareReportPath } from './data-compare-report-file-fixture';

test.use({ trace: 'off', screenshot: 'off', video: 'off', preserveOnUnconfirmedExit: true });
const dialect = process.env.DBARK_TRANSFER_DIALECT;
test.skip(!dialect, '需要两套独占回环数据库');

test('同批新建并写入已有 InnoDB 表，外键失败后保留已建结构', async ({}, info) => {
  test.setTimeout(115000);
  const targetDialect = process.env.DBARK_TRANSFER_TARGET_DIALECT ?? dialect;
  const sourceDb = process.env.DBARK_TRANSFER_DATABASE ?? '', targetDb = process.env.DBARK_TRANSFER_FK_TARGET_DATABASE ?? '';
  const password = process.env.DBARK_TRANSFER_PASSWORD ?? '';
  const ports = [process.env.DBARK_TRANSFER_SOURCE_PORT, process.env.DBARK_TRANSFER_TARGET_PORT].map(Number);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL ||
      dialect !== 'mysql' && dialect !== 'mariadb' || targetDialect !== 'mysql' && targetDialect !== 'mariadb' ||
      !/^tabrelio_js_[a-f0-9]{12}$/.test(sourceDb) || targetDb !== sourceDb + '_copy' ||
      !/^[a-f0-9]{64}$/.test(password) || ports[0] === ports[1] || ports.some(port => !Number.isInteger(port) || port <= 1024 || port > 65535))
    throw Error('本例只允许两套独占回环数据库');
  const connect = (port: number, database: string) => mysql.createConnection({ host: '127.0.0.1', port, user: sourceDb, database, password, charset: 'utf8mb4_bin' });
  const source = await connect(ports[0], sourceDb);
  let target: Awaited<ReturnType<typeof connect>> | undefined;
  const parent = 'a_build_parent', child = 'b_build_child', empty = 'c_build_empty';
  const targetParent = 'p_build_archive';
  try {
    target = await connect(ports[1], targetDb);
    await source.query(`CREATE TABLE ${parent}(id INT NOT NULL PRIMARY KEY, note INT NOT NULL)
      ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin`);
    await source.query(`CREATE TABLE ${child}(id INT NOT NULL PRIMARY KEY, parent_id INT NOT NULL,
      CONSTRAINT mixed_build_parent_fk FOREIGN KEY(parent_id) REFERENCES ${parent}(id))
      ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin`);
    await source.query(`CREATE TABLE ${empty}(id INT NOT NULL PRIMARY KEY) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin`);
    await source.query(`INSERT INTO ${parent} VALUES (1,11),(2,22)`);
    await source.query(`INSERT INTO ${child} VALUES (20,2)`);
    await source.query(`INSERT INTO ${empty} VALUES (30)`);
    for (const name of [parent, targetParent]) await target.query(`CREATE TABLE ${name}(id INT NOT NULL PRIMARY KEY, note INT NOT NULL)
      ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin`);
    await target.query(`INSERT INTO ${parent} VALUES (2,99)`);
    await target.query(`INSERT INTO ${targetParent} VALUES (1,1)`);
    const profile = (port: number, database: string, name: string, family: typeof dialect): NetworkConnectionProfile => ({
      id: '', dialect: family, name, group: '', color: '#123456',
      host: '127.0.0.1', port, database, user: sourceDb, password, rememberPassword: false });
    const ids = await page.evaluate(async profiles => {
      const result: string[] = [];
      for (const item of profiles) result.push((await window.dbark.invoke('connections.save', item)).id);
      return result;
    }, [profile(ports[0], sourceDb, '同批建表来源', dialect), profile(ports[1], targetDb, '同批建表目标', targetDialect)]);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: mysqlDataTransferTitle, exact: true })).click();
    const dialog = page.getByRole('dialog', { name: mysqlDataTransferTitle, exact: true });
    const button = (name: string) => dialog.getByRole('button', { name, exact: true });
    const defaultMode = dialog.getByRole('combobox', { name: transfer.mode, exact: true });
    const table = dialog.getByRole('combobox', { name: transfer.mappingTable, exact: true });
    const modeFor = (name: string) => dialog.getByLabel(transfer.tableModeFor(name), { exact: true });
    await dialog.getByLabel('源端 连接', { exact: true }).selectOption(ids[0]);
    await dialog.getByLabel('目标端 连接', { exact: true }).selectOption(ids[1]);
    await button(transfer.load).click();
    for (const name of [child, empty, parent]) await dialog.getByRole('checkbox', { name, exact: true }).check();
    await defaultMode.selectOption('updateExisting');
    await table.selectOption(parent);
    await dialog.getByLabel(transfer.targetTable, { exact: true }).fill(targetParent);
    await table.selectOption(child);
    await modeFor(child).selectOption('all');
    await table.selectOption(empty);
    await modeFor(empty).selectOption('schema');
    await button(transfer.preview).click();
    await expect(dialog.getByText(child + ' · ' + transfer.all, { exact: true })).toBeVisible();
    await expect(dialog.getByText(empty + ' · ' + transfer.structure, { exact: true })).toBeVisible();
    await dialog.getByLabel(transfer.targetHint, { exact: true }).fill(targetDb);
    await dialog.getByRole('checkbox', { name: transfer.mixedCreationAcknowledge, exact: true }).check();
    const [createdBeforeApproval] = await target.query(
      'SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA=? AND TABLE_NAME IN (?,?)', [targetDb, child, empty]);
    expect(createdBeforeApproval).toEqual([]);
    await button(transfer.apply).click();
    const receipt = dialog.getByRole('status').filter({ hasText: '整批数据已回滚' });
    await expect(receipt).toContainText('已建表和外键保留');
    const rows = async (name: string) => (await target!.query(`SELECT * FROM ${name} ORDER BY id`))[0];
    expect(await rows(targetParent)).toEqual([{ id: 1, note: 1 }]);
    expect(await rows(child)).toEqual([]);
    expect(await rows(empty)).toEqual([]);
    const [keys] = await target.query(
      'SELECT REFERENCED_TABLE_NAME AS parent FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA=? AND TABLE_NAME=? AND REFERENCED_TABLE_NAME IS NOT NULL', [targetDb, child]);
    expect(keys).toEqual([{ parent: targetParent }]);

    // 首轮 DDL 已提交。第二轮继续补建另一张空表，并把已创建的明细改为追加目标。
    await defaultMode.selectOption('merge');
    await table.selectOption(child);
    await modeFor(child).selectOption('append');
    await table.selectOption(empty);
    await dialog.getByLabel(transfer.targetTable, { exact: true }).fill('c_build_next');
    await button(transfer.preview).click();
    await expect(dialog.getByText(child + ' · ' + transfer.append, { exact: true })).toBeVisible();
    await dialog.getByLabel(transfer.targetHint, { exact: true }).fill(targetDb);
    await dialog.getByRole('checkbox', { name: transfer.mixedCreationAcknowledge, exact: true }).check();
    await button(transfer.apply).click();
    await expect(dialog.getByRole('status').filter({ hasText: transfer.completed })).toContainText('c_build_next');
    expect(await rows(targetParent)).toEqual([{ id: 1, note: 11 }, { id: 2, note: 22 }]);
    expect(await rows(child)).toEqual([{ id: 20, parent_id: 2 }]);
    expect(await rows(parent)).toEqual([{ id: 2, note: 99 }]);
    expect(await rows('c_build_next')).toEqual([]);
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) {
    retainOwnedDesktopResources(info);
    throw error;
  } finally { await source.end(); await target?.end(); }
});

test('逐表混合写入并复核保留子行的外键', async ({}, info) => {
  test.setTimeout(115000);
  const targetDialect = process.env.DBARK_TRANSFER_TARGET_DIALECT ?? dialect;
  const sourceDb = process.env.DBARK_TRANSFER_DATABASE ?? '', targetDb = process.env.DBARK_TRANSFER_FK_TARGET_DATABASE ?? '';
  const password = process.env.DBARK_TRANSFER_PASSWORD ?? '';
  const ports = [process.env.DBARK_TRANSFER_SOURCE_PORT, process.env.DBARK_TRANSFER_TARGET_PORT].map(Number);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL ||
      dialect !== 'mysql' && dialect !== 'mariadb' || targetDialect !== 'mysql' && targetDialect !== 'mariadb' ||
      !/^tabrelio_js_[a-f0-9]{12}$/.test(sourceDb) || targetDb !== sourceDb + '_copy' ||
      !/^[a-f0-9]{64}$/.test(password) || ports[0] === ports[1] || ports.some(port => !Number.isInteger(port) || port <= 1024 || port > 65535))
    throw Error('本例只允许两套独占回环数据库');
  const connect = (port: number, database: string) => mysql.createConnection({ host: '127.0.0.1', port, user: sourceDb, database, password, charset: 'utf8mb4_bin' });
  const source = await connect(ports[0], sourceDb);
  let target: Awaited<ReturnType<typeof connect>> | undefined;
  try {
    target = await connect(ports[1], targetDb);
    for (const connection of [source, target]) {
      await connection.query('CREATE TABLE a_mix_parent (id INT PRIMARY KEY, note VARCHAR(80)) ENGINE=InnoDB');
      await connection.query('CREATE TABLE b_mix_append (id INT PRIMARY KEY, parent_id INT, FOREIGN KEY(parent_id) REFERENCES a_mix_parent(id)) ENGINE=InnoDB');
      await connection.query('CREATE TABLE c_mix_replace (id INT PRIMARY KEY, tenant INT, note VARCHAR(80)) ENGINE=InnoDB');
      await connection.query('CREATE TABLE d_mix_keep (id INT PRIMARY KEY, parent_id INT, FOREIGN KEY(parent_id) REFERENCES c_mix_replace(id) ON DELETE CASCADE) ENGINE=InnoDB');
    }
    await source.query("INSERT INTO a_mix_parent VALUES (1,'新值'),(2,'新增')");
    await source.query('INSERT INTO b_mix_append VALUES (20,2)');
    await source.query("INSERT INTO c_mix_replace VALUES (2,1,'新范围记录')");
    await source.query('INSERT INTO d_mix_keep VALUES (10,2),(11,2)');
    await target.query("INSERT INTO a_mix_parent VALUES (1,'原值')");
    await target.query('INSERT INTO b_mix_append VALUES (10,1)');
    await target.query("INSERT INTO c_mix_replace VALUES (1,1,'被引用的原记录'),(8,2,'范围外')");
    await target.query('INSERT INTO d_mix_keep VALUES (10,1)');
    await target.query('CREATE TABLE other_mix_parent_refs (id INT PRIMARY KEY, parent_id INT, FOREIGN KEY(parent_id) REFERENCES a_mix_parent(id)) ENGINE=InnoDB');
    await target.query('INSERT INTO other_mix_parent_refs VALUES (1,1)');
    const profile = (port: number, database: string, name: string, family: typeof dialect): NetworkConnectionProfile => ({
      id: '', dialect: family, name, group: '', color: '#123456',
      host: '127.0.0.1', port, database, user: sourceDb, password, rememberPassword: false });
    const ids = await page.evaluate(async profiles => {
      const result: string[] = [];
      for (const item of profiles) result.push((await window.dbark.invoke('connections.save', item)).id);
      return result;
    }, [profile(ports[0], sourceDb, '逐表方式来源', dialect), profile(ports[1], targetDb, '逐表方式目标', targetDialect)]);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: mysqlDataTransferTitle, exact: true })).click();
    const dialog = page.getByRole('dialog', { name: mysqlDataTransferTitle, exact: true });
    await dialog.getByLabel('源端 连接', { exact: true }).selectOption(ids[0]);
    await dialog.getByLabel('目标端 连接', { exact: true }).selectOption(ids[1]);
    await dialog.getByRole('button', { name: transfer.load, exact: true }).click();
    const tables = ['b_mix_append', 'd_mix_keep', 'c_mix_replace', 'a_mix_parent'];
    for (const table of tables) await dialog.getByRole('checkbox', { name: table, exact: true }).check();
    await dialog.getByRole('combobox', { name: transfer.mode, exact: true }).selectOption('append');
    const tableChoice = dialog.getByRole('combobox', { name: transfer.mappingTable, exact: true });
    for (const [table, content] of [['a_mix_parent', 'merge'], ['c_mix_replace', 'replaceRange'], ['d_mix_keep', 'insertMissing']]) {
      await tableChoice.selectOption(table);
      await dialog.getByLabel(transfer.tableModeFor(table), { exact: true }).selectOption(content);
    }
    const filters = dialog.locator('details').filter({ has: page.getByText(transfer.targetFilters, { exact: true }) });
    await filters.locator('summary').click();
    await expect(filters.getByRole('option')).toHaveCount(1);
    await filters.getByRole('button', { name: transfer.readTargetFilterFields, exact: true }).click();
    await filters.getByLabel(zh.table.text009, { exact: true }).selectOption('tenant');
    await filters.getByLabel(zh.table.filterOperatorLabel, { exact: true }).selectOption('=');
    await filters.getByLabel(zh.table.text011, { exact: true }).fill('1');
    await filters.getByRole('button', { name: zh.table.text013, exact: true }).click();
    const snapshot = async () => Promise.all(tables.map(async table => (await target!.query('SELECT * FROM ' + table + ' ORDER BY id'))[0]));
    const apply = dialog.getByRole('button', { name: transfer.apply, exact: true });
    const review = async (inserted: number) => {
      await dialog.getByRole('button', { name: transfer.preview, exact: true }).click();
      await expect(dialog.getByText(transfer.replaceRangeCount('c_mix_replace', 1, inserted), { exact: true })).toBeVisible();
      await expect(dialog.getByText('b_mix_append · ' + transfer.append, { exact: true })).toBeVisible();
      await expect(dialog.getByText(transfer.mergeCount('a_mix_parent', ['id'], 1, 1, 0), { exact: true })).toBeVisible();
      await dialog.getByLabel(transfer.targetHint, { exact: true }).fill(targetDb);
      await dialog.getByRole('checkbox', { name: transfer.mixedReplaceAcknowledge, exact: true }).check();
    };
    const original = await snapshot();
    await review(1);
    await apply.click();
    await expect(dialog.getByRole('status').filter({ hasText: '整批写入已回滚' })).toContainText('缺少父记录');
    expect(await snapshot()).toEqual(original);

    await source.query("INSERT INTO c_mix_replace VALUES (1,1,'保留引用')");
    await review(2);
    await apply.click();
    await expect(dialog.getByRole('status').filter({ hasText: transfer.completed })).toContainText(transfer.replacedRows(1));
    expect(await snapshot()).toEqual([
      [{ id: 10, parent_id: 1 }, { id: 20, parent_id: 2 }],
      [{ id: 10, parent_id: 1 }, { id: 11, parent_id: 2 }],
      [{ id: 1, tenant: 1, note: '保留引用' }, { id: 2, tenant: 1, note: '新范围记录' }, { id: 8, tenant: 2, note: '范围外' }],
      [{ id: 1, note: '新值' }, { id: 2, note: '新增' }],
    ]);
    expect((await target.query('SELECT * FROM other_mix_parent_refs'))[0]).toEqual([{ id: 1, parent_id: 1 }]);
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) {
    retainOwnedDesktopResources(info);
    throw error;
  } finally { await source.end(); await target?.end(); }
});

test('按目标范围替换数据，保留未命中记录并校验其外键', async ({}, info) => {
  const sourceDb = process.env.DBARK_TRANSFER_DATABASE ?? '', targetDb = process.env.DBARK_TRANSFER_FK_TARGET_DATABASE ?? '';
  const reuseDb = process.env.DBARK_TRANSFER_REUSE_TARGET_DATABASE;
  test.setTimeout(reuseDb ? 145000 : 115000);
  const password = process.env.DBARK_TRANSFER_PASSWORD ?? '';
  const ports = [process.env.DBARK_TRANSFER_SOURCE_PORT, process.env.DBARK_TRANSFER_TARGET_PORT].map(Number);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL ||
      dialect !== 'mysql' && dialect !== 'mariadb' || !/^tabrelio_js_[a-f0-9]{12}$/.test(sourceDb) || targetDb !== sourceDb + '_copy' ||
      (reuseDb && reuseDb !== sourceDb + '_next') ||
      !/^[a-f0-9]{64}$/.test(password) || ports[0] === ports[1] || ports.some(port => !Number.isInteger(port) || port <= 1024 || port > 65535))
    throw Error('本例只允许两套独占回环数据库');
  const connect = (port: number, database: string) => mysql.createConnection({ host: '127.0.0.1', port, user: sourceDb, database, password,
    charset: 'utf8mb4_bin' });
  const source = await connect(ports[0], sourceDb);
  let target: Awaited<ReturnType<typeof connect>> | undefined;
  try {
    target = await connect(ports[1], targetDb);
    await source.query('CREATE TABLE incoming_orders (id INT PRIMARY KEY, site INT, payload LONGBLOB) ENGINE=InnoDB');
    await source.query("INSERT INTO incoming_orders VALUES (1,1,X'1001'),(2,2,X'2002')");
    await target.query('CREATE TABLE live_orders (id INT PRIMARY KEY, tenant INT, payload LONGBLOB) ENGINE=InnoDB');
    await target.query("INSERT INTO live_orders VALUES (10,1,X'1A'),(11,1,X'1B'),(20,2,REPEAT('x',600000)),(30,NULL,X'3A')");
    const profile = (port: number, database: string, name: string): NetworkConnectionProfile => ({ id: '', dialect, name, group: '',
      color: '#123456', host: '127.0.0.1', port, database, user: sourceDb, password, rememberPassword: false });
    const ids = await page.evaluate(async profiles => {
      const result: string[] = [];
      for (const item of profiles) result.push((await window.dbark.invoke('connections.save', item)).id);
      return result;
    }, [profile(ports[0], sourceDb, '范围替换来源'), profile(ports[1], targetDb, '范围替换目标')]);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: mysqlDataTransferTitle, exact: true })).click();
    const dialog = page.getByRole('dialog', { name: mysqlDataTransferTitle, exact: true });
    await dialog.getByLabel('源端 连接', { exact: true }).selectOption(ids[0]);
    await dialog.getByLabel('目标端 连接', { exact: true }).selectOption(ids[1]);
    await dialog.getByRole('button', { name: transfer.load, exact: true }).click();
    await dialog.getByRole('checkbox', { name: 'incoming_orders', exact: true }).check();
    await dialog.getByRole('combobox', { name: transfer.mode, exact: true }).selectOption('replaceRange');
    await dialog.getByLabel(transfer.targetTable, { exact: true }).fill('live_orders');
    await dialog.getByRole('button', { name: transfer.loadFields, exact: true }).click();
    const siteMapping = dialog.getByRole('combobox', { name: transfer.mappingTarget('site'), exact: true });
    await expect.poll(async () => await siteMapping.isVisible() ? '已读取' : (await dialog.getByRole('alert').allTextContents()).join('；')).toBe('已读取');
    await siteMapping.selectOption('tenant');
    await dialog.getByRole('button', { name: transfer.saveMapping, exact: true }).click();
    await expect(dialog.getByText(transfer.mappingSaved, { exact: true })).toBeVisible();
    const review = dialog.getByRole('button', { name: transfer.preview, exact: true });
    const apply = dialog.getByRole('button', { name: transfer.apply, exact: true });
    await review.click();
    await expect(dialog.getByRole('alert')).toContainText('每个配对必须有一组目标条件');
    await expect(apply).toBeDisabled();

    const addFilter = async (title: string, load: string, column: string) => {
      const section = dialog.locator('details').filter({ has: page.getByText(title, { exact: true }) });
      await section.locator('summary').click();
      await section.getByRole('button', { name: load, exact: true }).click();
      await section.getByLabel(zh.table.text009, { exact: true }).selectOption(column);
      await section.getByLabel(zh.table.filterOperatorLabel, { exact: true }).selectOption('=');
      await section.getByLabel(zh.table.text011, { exact: true }).fill('1');
      await section.getByRole('button', { name: zh.table.text013, exact: true }).click();
    };
    await addFilter(transfer.targetFilters, transfer.readTargetFilterFields, 'tenant');
    const caption = transfer.tablePair('incoming_orders', 'live_orders');
    const ready = async (rows: number) => {
      await review.click();
      await expect(dialog.getByText(transfer.replaceRangeCount(caption, 2, rows), { exact: false })).toBeVisible();
      await dialog.getByLabel(transfer.targetHint, { exact: true }).fill(targetDb);
      await dialog.getByRole('checkbox', { name: transfer.replaceRangeAcknowledge, exact: true }).check();
    };
    const baseline = await target.query('SELECT id,tenant,SHA2(payload,256) AS content FROM live_orders ORDER BY id');
    await ready(2);
    await dialog.getByText(transfer.replaceSql, { exact: true }).click();
    expect(await dialog.locator('pre:visible').innerText()).toContain('DELETE FROM `' + targetDb + '`.`live_orders` WHERE ((`tenant` =');
    await apply.click();
    // 未筛选的来源有一行落在目标范围外。全批回滚，旧匹配行和未匹配行的原值都能读回。
    await expect(dialog.getByRole('status').filter({ hasText: '整批替换已回滚' })).toContainText('核对写入记录均命中目标条件');
    expect((await target.query('SELECT id,tenant,SHA2(payload,256) AS content FROM live_orders ORDER BY id'))[0]).toEqual(baseline[0]);

    await addFilter(transfer.sourceFilters, transfer.readFilterFields, 'site');
    await ready(1);
    await target.query("UPDATE live_orders SET payload=X'2A' WHERE id=10");
    await apply.click();
    await expect(dialog.getByRole('alert')).toContainText('目标原有数据已变化');
    expect((await target.query('SELECT HEX(payload) AS payload FROM live_orders WHERE id=10'))[0]).toEqual([{ payload: '2A' }]);
    await ready(1);
    await target.query("INSERT INTO live_orders VALUES (21,2,X'21')");
    await apply.click();
    await expect(dialog.getByRole('status').filter({ hasText: transfer.completed })).toContainText(transfer.replacedRows(2));
    expect((await target.query('SELECT id,tenant,OCTET_LENGTH(payload) AS bytes FROM live_orders ORDER BY id'))[0]).toEqual([
      { id: 1, tenant: 1, bytes: 2 }, { id: 20, tenant: 2, bytes: 600000 }, { id: 21, tenant: 2, bytes: 1 }, { id: 30, tenant: null, bytes: 1 },
    ]);
    expect((await target.query('SELECT id,tenant,SHA2(payload,256) AS content FROM live_orders WHERE id IN (20,30) ORDER BY id'))[0])
      .toEqual((baseline[0] as { id: number }[]).filter(row => row.id === 20 || row.id === 30));

    await target.query("UPDATE live_orders SET tenant=2 WHERE id=1");
    await target.query("INSERT INTO live_orders VALUES (12,1,X'12')");
    await dialog.getByRole('button', { name: comparison.openTransferScope, exact: true }).click();
    const compare = page.getByRole('dialog', { name: comparison.title, exact: true });
    const pair = compare.getByRole('row').filter({ has: page.getByRole('cell', { name: 'live_orders', exact: true }) });
    await pair.getByRole('button', { name: comparison.customFields(3), exact: true }).click();
    await compare.getByRole('checkbox', { name: mapping.key + ' id', exact: true }).check();
    await compare.getByRole('button', { name: comparison.run, exact: true }).click();
    await expect(pair).toContainText(comparison.different + ' 1');
    await expect(pair).toContainText(comparison.leftOnly + ' 0');
    await expect(pair).toContainText(comparison.rightOnly + ' 1');
    const rangeReport = await setDataCompareReportPath(desktop, info, '目标替换范围核对.json', reportText.transferBatchName);
    await compare.getByRole('button', { name: comparison.runAndExport, exact: true }).click();
    await expect(compare.getByText(reportText.batchSaved(1, 0), { exact: true })).toBeVisible();
    const stored = dataCompareBatchReportSchema.parse(JSON.parse(await readFile(rangeReport, 'utf8')));
    expect(stored).toMatchObject({ version: 2, comparisons: [{ status: 'compared', report: { engine: 'mysql-family',
      transferScope: { family: 'network', range: { sourceFilter: { rules: [{ column: 'site', operator: '=', value: '1' }] },
        targetRange: { rules: [{ column: 'tenant', operator: '=', value: '1' }] } } },
      source: { table: 'incoming_orders' }, target: { table: 'live_orders' }, totals: { differences: { different: 1, 'source-only': 0, 'target-only': 1 } },
    } }] });
    const entry = stored.comparisons[0];
    if (entry.status !== 'compared') throw Error('核对报告缺少比较结果');
    expect(entry.report.differences.map(row => [row.kind, String(row.key[0])])).toEqual(expect.arrayContaining([['target-only', '12'], ['different', '1']]));
    await compare.getByRole('button', { name: comparison.returnToTransfer, exact: true }).click();
    await target.query('DELETE FROM live_orders WHERE id=12');
    await target.query('UPDATE live_orders SET tenant=1 WHERE id=1');

    if (reuseDb) {
      const next = await connect(ports[1], reuseDb);
      try {
        // 同名来源表用来核对换目标后没有回落到默认表名。异名表先缺少已映射列。
        await next.query('CREATE TABLE incoming_orders (id INT PRIMARY KEY, site INT, payload LONGBLOB) ENGINE=InnoDB');
        await next.query("INSERT INTO incoming_orders VALUES(99,1,X'99')");
        await next.query('CREATE TABLE live_orders (id INT PRIMARY KEY, old_tenant INT, payload LONGBLOB) ENGINE=InnoDB');
        await next.query("INSERT INTO live_orders VALUES(70,1,X'70'),(79,2,X'79')");
        const previous = (await target.query('SELECT id,tenant,SHA2(payload,256) AS content FROM live_orders ORDER BY id'))[0];
        await review.click();
        await expect(dialog.getByText(transfer.replaceRangeCount(caption, 1, 1), { exact: false })).toBeVisible();
        await dialog.getByLabel(transfer.targetHint, { exact: true }).fill(targetDb);
        await dialog.getByRole('checkbox', { name: transfer.replaceRangeAcknowledge, exact: true }).check();
        await expect(apply).toBeEnabled();
        await dialog.getByLabel('目标端 数据库', { exact: true }).fill(reuseDb);
        await expect(dialog.getByLabel(transfer.targetTable, { exact: true })).toHaveValue('live_orders');
        await expect(dialog.getByText(transfer.mappingSaved, { exact: true })).toBeVisible();
        await expect(dialog.getByLabel(transfer.targetHint, { exact: true })).toHaveCount(0);
        await expect(apply).toBeDisabled();
        await review.click();
        await expect(dialog.getByRole('alert')).toContainText('找不到字段「site」对应的目标字段');
        expect((await next.query('SELECT id,old_tenant FROM live_orders ORDER BY id'))[0]).toEqual([
          { id: 70, old_tenant: 1 }, { id: 79, old_tenant: 2 },
        ]);
        await next.query('ALTER TABLE live_orders ADD COLUMN tenant INT');
        await next.query('UPDATE live_orders SET tenant=old_tenant');
        await review.click();
        await expect(dialog.getByText(transfer.replaceRangeCount(caption, 1, 1), { exact: false })).toBeVisible();
        await expect(dialog.getByLabel(transfer.targetHint, { exact: true })).toHaveValue('');
        await dialog.getByLabel(transfer.targetHint, { exact: true }).fill(targetDb);
        await dialog.getByRole('checkbox', { name: transfer.replaceRangeAcknowledge, exact: true }).check();
        await expect(apply).toBeDisabled();
        await dialog.getByLabel(transfer.targetHint, { exact: true }).fill(reuseDb);
        await apply.click();
        await expect(dialog.getByRole('status').filter({ hasText: transfer.completed })).toContainText(transfer.replacedRows(1));
        expect((await next.query('SELECT id,tenant,HEX(payload) AS payload FROM live_orders ORDER BY id'))[0]).toEqual([
          { id: 1, tenant: 1, payload: '1001' }, { id: 79, tenant: 2, payload: '79' },
        ]);
        expect((await next.query('SELECT id FROM incoming_orders'))[0]).toEqual([{ id: 99 }]);
        expect((await target.query('SELECT id,tenant,SHA2(payload,256) AS content FROM live_orders ORDER BY id'))[0]).toEqual(previous);
      } finally { await next.end(); }
    }
    await dialog.getByRole('button', { name: transfer.close, exact: true }).click();

    // 范围外子记录仍引用目标父表。禁止级联改变其值，并在提交前发现被筛选结果漏掉的父键。
    for (const connection of [source, target]) {
      await connection.query('CREATE TABLE range_parent (id INT PRIMARY KEY, tenant INT, note INT) ENGINE=InnoDB');
      await connection.query('CREATE TABLE range_child (id INT PRIMARY KEY, tenant INT, parent_id INT, ' +
        'CONSTRAINT fk_range_parent FOREIGN KEY(parent_id) REFERENCES range_parent(id) ON DELETE CASCADE) ENGINE=InnoDB');
    }
    await source.query('INSERT INTO range_parent VALUES (2,1,70)');
    await target.query('INSERT INTO range_parent VALUES (1,1,10),(8,2,20)');
    await target.query('INSERT INTO range_child VALUES (17,2,1)');
    const config: Omit<MysqlDataTransferPreviewInput, 'taskId'> = { content: 'replaceRange', tables: ['range_child', 'range_parent'],
      source: { connectionId: ids[0], database: sourceDb }, target: { connectionId: ids[1], database: targetDb },
      targetFilters: ['range_child', 'range_parent'].map(table => ({ table, filterMode: 'all' as const, filters: [{ column: 'tenant', operator: '=' as const, value: '1' }] })) };
    const runTransfer = () => page.evaluate(async input => {
      const preview = await window.dbark.invoke('mysql.dataTransfer.preview', { ...input, taskId: crypto.randomUUID() });
      try {
        const result = await window.dbark.invoke('mysql.dataTransfer.apply', { taskId: crypto.randomUUID(), previewId: preview.previewId,
          source: input.source, target: input.target, confirmation: input.target.database, acknowledge: true });
        return { verifyKeys: preview.verifyForeignKeysBeforeCommit, status: result.status, message: result.message };
      } finally { await window.dbark.invoke('mysql.dataTransfer.release', { previewId: preview.previewId }); }
    }, config);
    expect(await runTransfer()).toMatchObject({ verifyKeys: true, status: 'incomplete', message: expect.stringContaining('发现缺少父记录') });
    expect((await target.query('SELECT * FROM range_parent ORDER BY id'))[0]).toEqual([{ id: 1, tenant: 1, note: 10 }, { id: 8, tenant: 2, note: 20 }]);
    expect((await target.query('SELECT * FROM range_child'))[0]).toEqual([{ id: 17, tenant: 2, parent_id: 1 }]);
    await source.query('UPDATE range_parent SET id=1');
    expect(await runTransfer()).toMatchObject({ verifyKeys: true, status: 'completed' });
    expect((await target.query('SELECT * FROM range_parent ORDER BY id'))[0]).toEqual([{ id: 1, tenant: 1, note: 70 }, { id: 8, tenant: 2, note: 20 }]);
    expect((await target.query('SELECT * FROM range_child'))[0]).toEqual([{ id: 17, tenant: 2, parent_id: 1 }]);
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (error) { retainOwnedDesktopResources(info); throw error; }
  finally { await target?.end(); await source.end(); }
});
