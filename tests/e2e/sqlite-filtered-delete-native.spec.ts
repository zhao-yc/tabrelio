import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { sqliteFilteredDeleteZh as labels } from '../../src/renderer/locales/sqliteFilteredDelete.zh-CN';
import { sqliteTableBrowseZh as browse } from '../../src/renderer/locales/sqliteTableBrowse.zh-CN';
import { confirmOwnedDesktopExit, dataDir, desktop, expect, page, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';

test.use({ trace: 'off', screenshot: 'off', video: 'off', preserveOnUnconfirmedExit: true });
test.skip(process.env.DBARK_SQLITE_FILTERED_DELETE_NATIVE !== '1', '默认关闭 SQLite 筛选删除独占文件验收');

test('SQLite 按已应用筛选冻结全部匹配原行，回滚冲突并保留预览后新增记录', async ({}, info) => {
  if (process.env.DBARK_INTEGRATION_ENABLED !== '0' || info.config.workers !== 1 || info.retry ||
      ['DBARK_EXECUTABLE_PATH', 'DBARK_DEV_URL', 'DBARK_USER_DATA'].some(key => process.env[key])) throw Error('需要独占 SQLite 文件和源码窗口');
  const file = join(dataDir, 'filtered-delete.sqlite');
  const fixture = new DatabaseSync(file);
  try {
    fixture.exec(`CREATE TABLE subject(id INTEGER PRIMARY KEY, bucket TEXT NOT NULL, note TEXT NOT NULL);
      CREATE TABLE protected_row(subject_id INTEGER PRIMARY KEY REFERENCES subject(id) ON DELETE RESTRICT);
      INSERT INTO subject VALUES (1,'keep','保留一'),(2,'drop','待删除二'),(3,'keep','保留三'),(4,'drop','待删除四'),(6,'drop','待删除六');
      WITH RECURSIVE n(id) AS (SELECT 100 UNION ALL SELECT id+1 FROM n WHERE id<600)
      INSERT INTO subject SELECT id,'over','超限' FROM n;`);
  } finally { fixture.close(); }
  const audit = () => {
    const db = new DatabaseSync(file, { readOnly: true });
    try { return db.prepare('SELECT id,bucket,note FROM subject WHERE id < 100 ORDER BY id').all(); }
    finally { db.close(); }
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
      const id = 'sqlite-filtered-delete-fixture';
      const chosen = await window.dbark.invoke('files.choose', { purpose: 'sqlite-database', sqliteConnectionId: id });
      if (!chosen) throw Error('没有测试文件能力');
      const connection = await window.dbark.invoke('connections.save', { id, dialect: 'sqlite', name: '筛选删除专项', group: '', color: '#123456',
        sqlite: { fileToken: chosen.token, readOnly: false, busyTimeoutMs: 1000 } });
      const settings = await window.dbark.invoke('settings.get', {});
      await window.dbark.invoke('settings.save', { ...settings, activeTabId: 'filtered-table', tabs: [{ id: 'filtered-table', kind: 'table', title: 'subject',
        connectionId: connection.id, database: 'main', table: 'subject' }] });
    });
    await page.reload();
    const tab = page.locator('.sqlite-table-tab:visible');
    const action = () => navigationMenuItem(tab, { name: labels.entry, exact: true });
    const review = page.getByRole('dialog', { name: labels.title, exact: true });
    const sql = review.getByLabel('SQLite 修改 SQL 预览', { exact: true });
    const initial = audit();
    await expect(await action()).toBeDisabled();
    await tab.getByRole('button', { name: browse.conditions, exact: true }).click();
    await tab.getByLabel(browse.limit, { exact: true }).fill('2');
    await tab.getByRole('button', { name: browse.addFilter, exact: true }).click();
    await tab.getByLabel(browse.filterColumn(1), { exact: true }).selectOption('bucket');
    await tab.getByLabel(browse.filterOperator(1), { exact: true }).selectOption('eq');
    const value = tab.getByLabel(browse.filterValue(1), { exact: true });
    await value.fill('drop');
    await tab.getByRole('button', { name: browse.apply, exact: true }).click();
    await expect(tab.getByText(browse.page(0, 2, true), { exact: true })).toBeVisible();
    await tab.getByRole('button', { name: browse.next, exact: true }).click();
    await expect(tab.getByText(browse.page(2, 1, false), { exact: true })).toBeVisible();
    await value.fill('over');

    const preview = async () => {
      await (await action()).click();
      await expect(sql).toBeVisible();
      expect((await sql.textContent())!.match(/\bDELETE FROM\b/g)).toHaveLength(3);
    };
    const confirmation = review.getByLabel(labels.count, { exact: true });
    const submit = review.getByRole('button', { name: labels.apply, exact: true });
    const cancel = review.getByRole('button', { name: labels.cancel, exact: true });
    await preview();
    await confirmation.fill('1');
    await expect(submit).toBeDisabled();
    expect(audit()).toEqual(initial);
    await cancel.click();
    await expect(review).toBeHidden();
    expect(audit()).toEqual(initial);

    await preview();
    outside("UPDATE subject SET note='外部改行' WHERE id=6");
    const changed = audit();
    await confirmation.fill('3');
    await submit.click();
    await expect(review.getByRole('alert')).toContainText(/回滚|变化|修改/);
    expect(audit()).toEqual(changed);
    await cancel.click();
    await expect(review).toBeHidden();

    outside('PRAGMA foreign_keys=ON; INSERT INTO protected_row VALUES (4)');
    await preview();
    await confirmation.fill('3');
    await submit.click();
    await expect(review.getByRole('alert')).toContainText(/回滚|FOREIGN KEY/);
    expect(audit()).toEqual(changed);
    await cancel.click();
    await expect(review).toBeHidden();
    outside('DELETE FROM protected_row WHERE subject_id=4');

    await preview();
    outside("INSERT INTO subject VALUES (9,'drop','预览后新增')");
    await confirmation.fill('3');
    await submit.click();
    await expect(review).toBeHidden();
    await expect(tab.getByText(browse.page(0, 1, false), { exact: true })).toBeVisible();
    expect(audit()).toEqual([
      { id: 1, bucket: 'keep', note: '保留一' }, { id: 3, bucket: 'keep', note: '保留三' }, { id: 9, bucket: 'drop', note: '预览后新增' },
    ]);

    const unaffected = audit();
    await tab.getByRole('button', { name: browse.apply, exact: true }).click();
    await expect(tab.getByText(browse.page(0, 2, true), { exact: true })).toBeVisible();
    await (await action()).click();
    await expect(review.getByRole('alert')).toHaveText(labels.limit);
    await expect(sql).toHaveCount(0);
    expect(audit()).toEqual(unaffected);
    const reader = new DatabaseSync(file, { readOnly: true });
    try { expect(reader.prepare("SELECT COUNT(*) AS n FROM subject WHERE bucket='over'").get()?.n).toBe(501); }
    finally { reader.close(); }
    await cancel.click();
    await expect(review).toBeHidden();
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (reason) { retainOwnedDesktopResources(info); throw reason; }
});
