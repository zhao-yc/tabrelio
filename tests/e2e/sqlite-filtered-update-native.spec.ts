import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { sqliteFilteredUpdateZh as labels } from '../../src/renderer/locales/sqliteFilteredUpdate.zh-CN';
import { sqliteTableBrowseZh as browse } from '../../src/renderer/locales/sqliteTableBrowse.zh-CN';
import { sqliteTableFillZh as fill } from '../../src/renderer/locales/sqliteTableFill.zh-CN';
import { confirmOwnedDesktopExit, dataDir, desktop, expect, page, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';

test.use({ trace: 'off', screenshot: 'off', video: 'off', preserveOnUnconfirmedExit: true });
test.skip(process.env.DBARK_SQLITE_FILTERED_UPDATE_NATIVE !== '1', '默认关闭 SQLite 筛选更新独占文件验收');

test('SQLite 筛选更新精确预览所有原行，回滚同值行冲突并保留预览后新增记录', async ({}, info) => {
  if (process.env.DBARK_INTEGRATION_ENABLED !== '0' || info.config.workers !== 1 || info.retry ||
      ['DBARK_EXECUTABLE_PATH', 'DBARK_DEV_URL', 'DBARK_USER_DATA'].some(key => process.env[key])) throw Error('需要独占 SQLite 文件和源码窗口');
  const file = join(dataDir, 'filtered-update.sqlite');
  const exactAmount = '9223372036854775807';
  const fixture = new DatabaseSync(file);
  try {
    fixture.exec(`CREATE TABLE subject(id INTEGER PRIMARY KEY, bucket TEXT NOT NULL, status TEXT NOT NULL, amount INTEGER NOT NULL, note TEXT) STRICT;
      CREATE TABLE audit(subject_id INTEGER);
      CREATE TRIGGER audit_update AFTER UPDATE OF status,amount ON subject BEGIN INSERT INTO audit VALUES (OLD.id); END;
      INSERT INTO subject VALUES (1,'keep','保留一',1,NULL),(2,'apply','旧值二',2,NULL),(3,'keep','保留三',3,NULL),
        (4,'apply','已处理',9223372036854775807,NULL),(6,'apply','旧值六',6,NULL);`);
  } finally { fixture.close(); }
  const audit = () => {
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      return {
        rows: db.prepare('SELECT id,status,CAST(amount AS TEXT) AS amount,note FROM subject ORDER BY id').all(),
        writes: db.prepare('SELECT subject_id AS id FROM audit ORDER BY id').all(),
      };
    } finally { db.close(); }
  };
  const outside = (sql: string) => {
    const db = new DatabaseSync(file);
    try { db.exec(sql); } finally { db.close(); }
  };

  try {
    await desktop.evaluate(({ dialog }, path) => {
      const original = dialog.showOpenDialog;
      dialog.showOpenDialog = (async (...args: unknown[]) => {
        dialog.showOpenDialog = original;
        if (!(args.at(-1) as Electron.OpenDialogOptions).filters?.[0]?.extensions.includes('sqlite')) throw Error('仅允许选择本例 SQLite 文件');
        return { canceled: false, filePaths: [path] };
      }) as typeof original;
    }, file);
    await page.evaluate(async () => {
      const id = 'sqlite-filtered-update-fixture';
      const chosen = await window.dbark.invoke('files.choose', { purpose: 'sqlite-database', sqliteConnectionId: id });
      if (!chosen) throw Error('没有测试文件能力');
      const connection = await window.dbark.invoke('connections.save', { id, dialect: 'sqlite', name: '筛选更新专项', group: '', color: '#123456',
        sqlite: { fileToken: chosen.token, readOnly: false, busyTimeoutMs: 1000 } });
      const settings = await window.dbark.invoke('settings.get', {});
      await window.dbark.invoke('settings.save', { ...settings, activeTabId: 'filtered-table', tabs: [{ id: 'filtered-table', kind: 'table', title: 'subject',
        connectionId: connection.id, database: 'main', table: 'subject' }] });
    });
    await page.reload();
    const tab = page.locator('.sqlite-table-tab:visible');
    const action = () => navigationMenuItem(tab, { name: labels.entry, exact: true });
    const fields = page.getByRole('dialog', { name: labels.fieldsTitle, exact: true });
    const review = page.getByRole('dialog', { name: labels.title, exact: true });
    const sql = review.getByLabel('SQLite 修改 SQL 预览', { exact: true });
    const initial = audit();
    await expect(await action()).toBeDisabled();
    await tab.getByRole('button', { name: browse.conditions, exact: true }).click();
    await tab.getByLabel(browse.limit, { exact: true }).fill('2');
    await tab.getByRole('button', { name: browse.addFilter, exact: true }).click();
    await tab.getByLabel(browse.filterColumn(1), { exact: true }).selectOption('bucket');
    await tab.getByLabel(browse.filterOperator(1), { exact: true }).selectOption('eq');
    const draftFilter = tab.getByLabel(browse.filterValue(1), { exact: true });
    await draftFilter.fill('apply');
    await tab.getByRole('button', { name: browse.apply, exact: true }).click();
    await expect(tab.getByText(browse.page(0, 2, true), { exact: true })).toBeVisible();
    await tab.getByRole('button', { name: browse.next, exact: true }).click();
    await expect(tab.getByText(browse.page(2, 1, false), { exact: true })).toBeVisible();
    await draftFilter.fill('keep');

    const setup = async () => {
      await (await action()).click();
      await expect(fields.getByText(labels.fieldsCount(3), { exact: true })).toBeVisible();
      await expect(fields.getByLabel(fill.include('id'), { exact: true })).toHaveCount(0);
      await fields.getByLabel(fill.include('status'), { exact: true }).check();
      await fields.getByLabel(fill.value('status'), { exact: true }).fill('已处理');
      await fields.getByLabel(fill.include('amount'), { exact: true }).check();
      await fields.getByLabel(fill.type('amount'), { exact: true }).selectOption('integer');
      await fields.getByLabel(fill.value('amount'), { exact: true }).fill(exactAmount);
    };
    const preview = async () => {
      await fields.getByRole('button', { name: labels.preview, exact: true }).click();
      await expect(sql).toBeVisible();
      expect((await sql.textContent())!.match(/\bUPDATE "main"\."subject" SET "status"='已处理',"amount"=9223372036854775807/g)).toHaveLength(3);
    };
    const confirmation = review.getByLabel(labels.count, { exact: true });
    const submit = review.getByRole('button', { name: labels.apply, exact: true });
    await setup();
    await preview();
    await confirmation.fill('2');
    await expect(submit).toBeDisabled();
    expect(audit()).toEqual(initial);
    await review.getByRole('button', { name: labels.editFields, exact: true }).click();
    await expect(fields.getByLabel(fill.value('status'), { exact: true })).toHaveValue('已处理');
    await expect(fields.getByLabel(fill.value('amount'), { exact: true })).toHaveValue(exactAmount);
    await preview();
    await expect(confirmation).toHaveValue('');
    outside("UPDATE subject SET note='外部改动' WHERE id=4");
    const changed = audit();
    await confirmation.fill('3');
    await submit.click();
    await expect(review.getByRole('alert')).toContainText(/回滚|变化|修改/);
    expect(audit()).toEqual(changed);
    await review.getByRole('button', { name: labels.cancel, exact: true }).click();
    await expect(review).toBeHidden();

    await setup();
    await preview();
    outside("INSERT INTO subject VALUES (9,'apply','预览后新增',9,NULL)");
    await confirmation.fill('3');
    await submit.click();
    await expect(review).toBeHidden();
    await expect(tab.getByText(browse.page(0, 2, true), { exact: true })).toBeVisible();
    expect(audit()).toEqual({ rows: [
      { id: 1, status: '保留一', amount: '1', note: null }, { id: 2, status: '已处理', amount: exactAmount, note: null },
      { id: 3, status: '保留三', amount: '3', note: null }, { id: 4, status: '已处理', amount: exactAmount, note: '外部改动' },
      { id: 6, status: '已处理', amount: exactAmount, note: null }, { id: 9, status: '预览后新增', amount: '9', note: null },
    ], writes: [{ id: 2 }, { id: 4 }, { id: 6 }] });
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
});
