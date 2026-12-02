import { readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { confirmOwnedDesktopExit, dataDir, desktop, expect, page, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';
import { sqliteTableTransferZh as text } from '../../src/renderer/locales/sqliteTableTransfer.zh-CN';

test.use({ trace: 'off', screenshot: 'off', video: 'off', preserveOnUnconfirmedExit: true });
test.skip(process.env.DBARK_SQLITE_TABLE_TRANSFER_NATIVE_TEST !== '1', '需要显式启用离线 SQLite 批量传输专项');

test('从数据库工具跨文件批量复制 SQLite 表并回读目标外键和原始数据', async ({}, info) => {
  if (process.env.DBARK_INTEGRATION_ENABLED !== '0' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL)
    throw Error('只允许离线 SQLite 源码验收');
  const sourcePath = join(realpathSync(dataDir), '批量传输来源.sqlite');
  const targetPath = join(realpathSync(dataDir), '批量传输目标.sqlite');
  const source = new DatabaseSync(sourcePath);
  try {
    source.exec(`CREATE TABLE parent(id INTEGER PRIMARY KEY);
      CREATE TABLE child(id INTEGER PRIMARY KEY, parent INTEGER REFERENCES parent(id), value BLOB);
      CREATE VIEW child_view AS SELECT * FROM child;
      INSERT INTO parent VALUES(7); INSERT INTO child VALUES(9223372036854775807,7,X'00FF');`);
  } finally { source.close(); }
  new DatabaseSync(targetPath).close();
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
    await desktop.evaluate(({ dialog, BrowserWindow }, paths) => {
      const original = dialog.showOpenDialog;
      // 只为本窗口的前两次 SQLite 选择提供合成文件，原文件能力和 IPC 正常执行。
      dialog.showOpenDialog = (async (...args: unknown[]) => {
        const options = args.at(-1) as Electron.OpenDialogOptions;
        if (args[0] !== BrowserWindow.getAllWindows()[0] || !options.filters?.[0]?.extensions.includes('sqlite') || !paths.length)
          throw Error('只允许选择本例两个合成 SQLite 文件');
        const path = paths.shift()!;
        if (!paths.length) dialog.showOpenDialog = original;
        return { canceled: false, filePaths: [path] };
      }) as typeof original;
    }, [sourcePath, targetPath]);
    await page.evaluate(async () => {
      for (const [id, readOnly] of [['transfer-source', true], ['transfer-target', false]] as const) {
        const file = await window.dbark.invoke('files.choose', { purpose: 'sqlite-database', sqliteConnectionId: id });
        if (!file) throw Error('本例文件未获授权');
        await window.dbark.invoke('connections.save', { id, name: id, dialect: 'sqlite', group: '', color: '#123456',
          sqlite: { fileToken: file.token, readOnly, busyTimeoutMs: 1000 } });
      }
    });
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: text.title, exact: true })).click();
    const dialog = page.getByRole('dialog', { name: text.title, exact: true });
    await dialog.getByLabel(text.source, { exact: true }).selectOption('transfer-source');
    await dialog.getByLabel(text.target, { exact: true }).selectOption('transfer-target');
    const list = dialog.getByLabel(text.tables, { exact: true });
    await expect(list.locator('option')).toHaveText(['child', 'parent']);
    await list.selectOption(['child', 'parent']);
    await dialog.getByRole('button', { name: text.add, exact: true }).click();
    await dialog.getByLabel(text.name('child'), { exact: true }).fill('child_copy');
    await dialog.getByLabel(text.name('parent'), { exact: true }).fill('parent_copy');
    await dialog.getByRole('button', { name: text.preview, exact: true }).click();
    await expect(dialog.locator('pre')).toContainText('REFERENCES "parent_copy"');
    expect(inspect().names).toEqual([]);
    const apply = dialog.getByRole('button', { name: text.apply, exact: true });
    await expect(apply).toBeDisabled();
    await dialog.getByLabel(text.confirm, { exact: true }).fill('main');
    await apply.click();
    await expect(dialog.getByText('已确认创建 2 张 SQLite 表，已复制 2 行', { exact: true })).toBeVisible();
    expect(inspect()).toEqual({ names: ['child_copy', 'parent_copy'], rows: [{ id: '9223372036854775807', parent: 7, value: '00FF' }],
      references: [{ table: 'parent_copy' }], violations: [] });
    expect(readFileSync(sourcePath)).toEqual(sourceBytes);
    expect(pageErrors).toEqual([]);
    await dialog.getByRole('button', { name: text.close, exact: true }).click();
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  }
});
