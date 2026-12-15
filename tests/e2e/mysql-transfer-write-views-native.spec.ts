import mysql from 'mysql2/promise';
import type { NetworkConnectionProfile } from '../../src/shared/contracts';
import { dataTransferReceiptZh as receiptText } from '../../src/shared/dataTransferReceipt';
import { mysqlDataTransferTitle } from '../../src/shared/mysqlDataTransfer';
import { mysqlDataTransferProfilesZh as profiles, mysqlDataTransferZh as transfer } from '../../src/renderer/locales/mysqlDataTransfer.zh-CN';
import { zh } from '../../src/renderer/locales/zh-CN';
import { confirmOwnedDesktopExit, expect, page, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';

test.use({ trace: 'off', screenshot: 'off', video: 'off', preserveOnUnconfirmedExit: true });
const dialect = process.env.DBARK_TRANSFER_DIALECT;
const targetDialect = process.env.DBARK_TRANSFER_TARGET_DIALECT ?? dialect;
test.skip(!dialect, '需要两套独占回环数据库');

test('写入已有 InnoDB 表时同批迁移依赖视图，并在记录冲突时回滚整个数据事务', async ({}, info) => {
  test.setTimeout(115000);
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
    const observer = target = await connect(ports[1], targetDb);
    const settings = ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin';
    const ddl = async (connection: typeof source, parent: string, child: string) => {
      await connection.query(`CREATE TABLE ${parent} (id INT PRIMARY KEY, label VARCHAR(40))${settings}`);
      await connection.query(`CREATE TABLE ${child} (id INT PRIMARY KEY, parent INT, FOREIGN KEY(parent) REFERENCES ${parent}(id))${settings}`);
    };
    await ddl(source, 'view_write_parent', 'view_write_child');
    await ddl(observer, 'view_write_archive', 'view_write_child_archive');
    await source.query("INSERT INTO view_write_parent VALUES (7,'迁移记录')");
    await source.query('INSERT INTO view_write_child VALUES (9,7)');
    await source.query('CREATE SQL SECURITY INVOKER VIEW view_write_rollup AS SELECT view_write_parent.id, view_write_parent.label FROM view_write_parent');
    await source.query('CREATE SQL SECURITY INVOKER VIEW view_write_summary AS SELECT p.id,p.label,c.id AS child FROM view_write_rollup p LEFT JOIN view_write_child c ON c.parent=p.id');
    await observer.query("INSERT INTO view_write_archive VALUES (1,'原记录')");
    await observer.query('INSERT INTO view_write_child_archive VALUES (9,1)');

    const profile = (port: number, database: string, name: string, driver: typeof dialect): NetworkConnectionProfile => ({ id: '', dialect: driver, name,
      group: '', color: '#123456', host: '127.0.0.1', port, database, user: sourceDb, password, rememberPassword: false });
    const ids = await page.evaluate(async entries => {
      const result: string[] = [];
      for (const item of entries) result.push((await window.dbark.invoke('connections.save', item)).id);
      return result;
    }, [profile(ports[0], sourceDb, '视图追加来源', dialect), profile(ports[1], targetDb, '视图追加目标', targetDialect)]);
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: mysqlDataTransferTitle, exact: true })).click();
    const dialog = page.getByRole('dialog', { name: mysqlDataTransferTitle, exact: true });
    await dialog.getByLabel('源端 连接', { exact: true }).selectOption(ids[0]);
    await dialog.getByLabel('目标端 连接', { exact: true }).selectOption(ids[1]);
    const mode = dialog.getByRole('combobox', { name: transfer.mode, exact: true });
    await mode.selectOption('append');
    await dialog.getByRole('button', { name: transfer.load, exact: true }).click();
    for (const table of ['view_write_parent', 'view_write_child']) await dialog.getByRole('checkbox', { name: table, exact: true }).check();
    await dialog.getByRole('button', { name: transfer.loadViews, exact: true }).click();
    for (const view of ['view_write_summary', 'view_write_rollup']) await dialog.getByRole('checkbox', { name: '视图 ' + view, exact: true }).check();
    const rename = async (name: string, targetName: string) => {
      await dialog.getByRole('combobox', { name: transfer.mappingTable, exact: true }).selectOption(name);
      await dialog.getByLabel(transfer.targetTable, { exact: true }).fill(targetName);
    };
    await rename('view_write_parent', 'view_write_archive');
    await rename('view_write_child', 'view_write_child_archive');
    await rename('view_write_rollup', 'view_archive_rollup');
    await rename('view_write_summary', 'view_archive_summary');

    await dialog.getByText(profiles.title, { exact: true }).click();
    await dialog.getByLabel(profiles.name, { exact: true }).fill('已有表和视图');
    await dialog.getByRole('button', { name: profiles.add, exact: true }).click();
    const saved = dialog.getByRole('combobox', { name: profiles.select, exact: true });
    await expect(saved).toHaveValue('已有表和视图');
    await dialog.getByRole('checkbox', { name: '视图 view_write_summary', exact: true }).uncheck();
    await mode.selectOption('merge');
    await dialog.getByRole('button', { name: profiles.apply, exact: true }).click();
    await expect(mode).toHaveValue('append');
    await expect(dialog.getByRole('checkbox', { name: '视图 view_write_summary', exact: true })).toBeChecked();

    const preview = dialog.getByRole('button', { name: transfer.preview, exact: true });
    const confirmation = dialog.getByLabel(transfer.targetHint, { exact: true });
    const confirmPlan = async () => {
      await expect.poll(async () => await confirmation.isVisible() ? '可确认' : await dialog.getByRole('alert').allTextContents(), { timeout: 8000 }).toBe('可确认');
      await confirmation.fill(targetDb);
      await dialog.getByRole('checkbox', { name: transfer.mixedCreationAcknowledge, exact: true }).check();
      await dialog.getByRole('button', { name: transfer.apply, exact: true }).click();
    };
    await observer.query('ALTER TABLE view_write_archive ADD COLUMN extra INT');
    await preview.click();
    await expect(dialog.getByRole('alert')).toContainText('目标视图依赖「view_write_archive」的类型或字段与来源不一致');
    expect((await observer.query('SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN (?,?)',
      ['view_archive_rollup', 'view_archive_summary']))[0]).toEqual([]);
    await observer.query('ALTER TABLE view_write_archive DROP COLUMN extra');
    await preview.click();
    await expect(confirmation).toBeVisible();
    await dialog.getByText(transfer.viewWriteSql, { exact: true }).click();
    const [parentView, childView, writeParent, writeChild] = (await dialog.locator('pre').innerText()).toLowerCase().split(';\n\n');
    expect(parentView).toContain(`view \`${targetDb}\`.\`view_archive_rollup\``);
    expect(parentView).toContain(`from \`${targetDb}\`.\`view_write_archive\``);
    expect(childView).toContain(`view \`${targetDb}\`.\`view_archive_summary\``);
    expect(childView).toContain(`\`${targetDb}\`.\`view_archive_rollup\``);
    expect(writeParent).toContain(`insert into \`${targetDb}\`.\`view_write_archive\``);
    expect(writeChild).toContain(`insert into \`${targetDb}\`.\`view_write_child_archive\``);
    // 保持冲突行的写锁，独立观察已生效的两个视图及仍在运行的任务回执。
    await observer.beginTransaction();
    try {
      await observer.query('SELECT id FROM view_write_child_archive WHERE id=9 FOR UPDATE');
      await confirmPlan();
      await expect.poll(async () => (await page.evaluate(() => window.dbark.invoke('tasks.list', {})))
        .find(task => task.kind === 'mysql.dataTransfer.apply'), { timeout: 10000 }).toMatchObject({
        status: 'running', dataTransferReceipt: {
          outcome: 'pending', tables: expect.arrayContaining([
            expect.objectContaining({ name: 'view_archive_rollup', kind: 'view', structure: 'created', rows: null }),
            expect.objectContaining({ name: 'view_archive_summary', kind: 'view', structure: 'created', rows: null }),
          ]),
        },
      });
    } finally { await observer.rollback(); }
    const receipt = dialog.getByRole('status');
    await expect(receipt.filter({ hasText: transfer.incomplete })).toContainText('整批追加已回滚。已核对创建的视图保留。');
    const rolledBack = (await page.evaluate(() => window.dbark.invoke('tasks.list', {}))).find(task =>
      task.dataTransferReceipt?.outcome === 'incomplete');
    expect(rolledBack).toMatchObject({ status: 'failed', dataTransferReceipt: {
      kind: 'mysql-family', dataOutcome: 'rolled-back',
      source: { database: sourceDb, dialect }, target: { database: targetDb, dialect: targetDialect },
      tables: expect.arrayContaining([
        { name: 'view_archive_rollup', sourceName: 'view_write_rollup', kind: 'view', structure: 'created', rows: null },
        { name: 'view_archive_summary', sourceName: 'view_write_summary', kind: 'view', structure: 'created', rows: null },
      ]),
    } });
    expect(rolledBack?.dataTransferReceipt?.tables.every(table => table.rows === null)).toBe(true);
    expect((await observer.query('SELECT * FROM view_write_archive ORDER BY id'))[0]).toEqual([{ id: 1, label: '原记录' }]);
    expect((await observer.query('SELECT * FROM view_archive_summary ORDER BY id'))[0]).toEqual([{ id: 1, label: '原记录', child: 9 }]);

    await observer.query('DELETE FROM view_write_child_archive WHERE id=9');
    await rename('view_write_rollup', 'view_complete_rollup');
    await rename('view_write_summary', 'view_complete_summary');
    await preview.click();
    await confirmPlan();
    await expect(receipt.filter({ hasText: transfer.completed })).toBeVisible();
    const committed = (await page.evaluate(() => window.dbark.invoke('tasks.list', {}))).find(task =>
      task.dataTransferReceipt?.outcome === 'completed');
    expect(committed).toMatchObject({ status: 'completed', progress: 100, dataTransferReceipt: {
      dataOutcome: 'committed', tables: expect.arrayContaining([
        expect.objectContaining({ name: 'view_write_archive', structure: 'existing', rows: 1 }),
        expect.objectContaining({ name: 'view_write_child_archive', structure: 'existing', rows: 1 }),
      ]),
    } });
    expect((await observer.query('SELECT * FROM view_complete_summary ORDER BY id'))[0])
      .toEqual([{ id: 1, label: '原记录', child: null }, { id: 7, label: '迁移记录', child: 9 }]);
    expect((await source.query('SELECT * FROM view_write_summary'))[0]).toEqual([{ id: 7, label: '迁移记录', child: 9 }]);
    expect(pageErrors).toEqual([]);
    await dialog.getByRole('button', { name: transfer.close, exact: true }).click();
    await page.reload();
    const durable = await page.evaluate(() => window.dbark.invoke('tasks.list', {}));
    for (const recorded of [rolledBack, committed])
      expect(durable.find(task => task.id === recorded?.id)?.dataTransferReceipt).toEqual(recorded?.dataTransferReceipt);
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: zh.common.taskCenter, exact: true })).click();
    const taskCenter = page.getByRole('dialog', { name: zh.common.taskCenter, exact: true });
    const failedTask = taskCenter.locator('article').filter({ hasText: receiptText.incomplete });
    await failedTask.getByText(receiptText.detail, { exact: true }).click();
    await expect(failedTask.getByText(receiptText.data['rolled-back'], { exact: true })).toBeVisible();
    await expect(failedTask.getByRole('row').filter({ hasText: 'view_archive_summary' })).toContainText(receiptText.structures.created);
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  } finally {
    await Promise.all([source.end(), target?.end()]);
  }
});
