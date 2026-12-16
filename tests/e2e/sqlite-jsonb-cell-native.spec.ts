import { expect, test as base } from '@playwright/test';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { binaryCellZh } from '../../src/renderer/locales/binaryCell.zh-CN';
import { sqliteJsonbZh as jsonb } from '../../src/renderer/locales/sqliteJsonb.zh-CN';
import { sqliteTableEditZh as edit } from '../../src/renderer/locales/sqliteTableEdit.zh-CN';

type Runtime = typeof import('./desktop-fixture');
const enabled = !process.argv.includes('--list') && process.env.DBARK_SQLITE_JSONB_CELL_NATIVE_TEST === '1';
const test: typeof base = enabled ? (require('./desktop-fixture') as Runtime).test : base;
test.skip(!enabled, '需要原生 Electron 和独占 SQLite 文件');
test.use({ trace: 'off', video: 'off', screenshot: 'off', ...(enabled ? { preserveOnUnconfirmedExit: true } : {}) });
test.describe.configure({ timeout: 120000, retries: 0 });

test('SQLite 单元格查看原生 JSONB，编辑经字段草稿和集中事务写入', async ({}, info) => {
  if (process.env.DBARK_INTEGRATION_ENABLED !== '0' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL ||
      !['darwin', 'win32'].includes(process.platform) || info.config.workers !== 1 || info.retry)
    throw Error('仅允许本轮离线原生源码窗口');
  const runtime = require('./desktop-fixture') as Runtime;
  const { page, application } = runtime.ownedDesktopResources(info);
  const file = join(runtime.dataDir, 'jsonb-cell.sqlite');
  const initial = '{"n":1,"n":9007199254740993}', updated = '{"n":9223372036854775808,"n":null,"s":"😀"}';
  const db = new DatabaseSync(file);
  try {
    db.exec('CREATE TABLE docs(id INTEGER PRIMARY KEY,payload BLOB,ordinary BLOB) STRICT; CREATE VIEW readonly_docs AS SELECT payload FROM docs');
    db.prepare("INSERT INTO docs VALUES (1,jsonb(?),X'00ff'),(2,jsonb('456'),NULL)").run(initial);
  } finally { db.close(); }
  function readStored() {
    const reader = new DatabaseSync(file, { readOnly: true });
    try {
      return reader.prepare('SELECT typeof(payload) AS storage, json_valid(payload,8) AS native, json(payload) AS text, hex(ordinary) AS ordinary FROM docs ORDER BY id').all();
    } finally { reader.close(); }
  }
  const baseline = readStored();
  try {
    await application.evaluate(({ dialog }, path) => {
      const original = dialog.showOpenDialog;
      dialog.showOpenDialog = (async (...args: unknown[]) => {
        dialog.showOpenDialog = original;
        if (!(args.at(-1) as Electron.OpenDialogOptions).filters?.[0]?.extensions.includes('sqlite')) throw Error('只允许本例 SQLite 文件');
        return { canceled: false, filePaths: [path] };
      }) as typeof original;
    }, file);
    await page.evaluate(async () => {
      const connectionId = 'native-sqlite-jsonb-cell';
      const selected = await window.dbark.invoke('files.choose', { purpose: 'sqlite-database', sqliteConnectionId: connectionId });
      if (!selected) throw Error('原生 JSONB 测试文件未授权');
      await window.dbark.invoke('connections.save', { id: connectionId, name: 'SQLite JSONB 独占来源', dialect: 'sqlite',
        color: '#123456', group: '', sqlite: { fileToken: selected.token, readOnly: false, busyTimeoutMs: 1000 } });
      const settings = await window.dbark.invoke('settings.get', {});
      await window.dbark.invoke('settings.save', { ...settings, activeTabId: 'native-jsonb-table',
        tabs: [{ id: 'native-jsonb-table', kind: 'table', title: 'JSONB 表', connectionId, database: 'main', table: 'docs' }] });
    });
    await page.reload();
    const table = page.locator('.sqlite-table-tab:visible');
    async function openCell(column: string, row: number) {
      const grid = table.getByRole('grid');
      const header = grid.getByRole('columnheader').filter({ hasText: new RegExp('^' + column + '$') });
      await expect(header).toBeVisible();
      const index = await header.getAttribute('aria-colindex');
      expect(index).not.toBeNull();
      await grid.locator(`[role="row"][aria-rowindex="${row + 1}"] [role="gridcell"][aria-colindex="${index}"]`).dblclick();
    }
    const field = page.getByRole('dialog', { name: edit.editCell, exact: true });
    const document = field.getByRole('textbox', { name: jsonb.document, exact: true });
    const save = field.getByRole('button', { name: edit.saveInput, exact: true });
    const apply = field.getByRole('button', { name: jsonb.apply, exact: true });

    await openCell('ordinary', 1);
    await field.getByRole('button', { name: jsonb.mode, exact: true }).click();
    await expect(field.getByRole('alert')).toContainText('BLOB 不是有效的 SQLite JSONB');
    await field.getByRole('button', { name: edit.cancelInput, exact: true }).click();
    expect(readStored()).toEqual(baseline);

    await openCell('payload', 1);
    await field.getByRole('button', { name: jsonb.mode, exact: true }).click();
    await expect(document).toHaveValue(initial);
    await document.fill('{');
    await expect(save).toBeDisabled();
    await apply.click();
    await expect(field.getByRole('alert')).toContainText('标准 JSON');
    await expect(document).toHaveValue('{');
    await field.getByRole('button', { name: jsonb.discard, exact: true }).click();
    await expect(document).toHaveValue(initial);
    await expect(save).toBeEnabled();
    await document.fill(updated);
    await apply.click();
    await expect(document).toHaveValue(updated);
    await expect(save).toBeEnabled();
    expect(readStored()).toEqual(baseline);
    await save.click();
    await expect(field).toBeHidden();
    expect(readStored()).toEqual(baseline);
    await table.getByRole('button', { name: edit.preview, exact: true }).click();
    const preview = page.getByRole('dialog', { name: edit.previewTitle, exact: true });
    await expect(preview).toBeVisible();
    expect(readStored()).toEqual(baseline);
    await preview.getByRole('checkbox', { name: edit.confirmation, exact: true }).check();
    await preview.getByRole('button', { name: edit.submit, exact: true }).click();
    await expect(preview).toBeHidden();
    expect(readStored()).toEqual([{ storage: 'blob', native: 1, text: updated, ordinary: '00FF' }, baseline[1]]);

    await page.evaluate(async () => {
      const settings = await window.dbark.invoke('settings.get', {});
      await window.dbark.invoke('settings.save', { ...settings, activeTabId: 'native-jsonb-readonly',
        tabs: [{ id: 'native-jsonb-readonly', kind: 'table', title: 'JSONB 只读视图', connectionId: 'native-sqlite-jsonb-cell',
          database: 'main', table: 'readonly_docs' }] });
    });
    await page.reload();
    await openCell('payload', 2);
    const viewer = page.getByRole('dialog', { name: binaryCellZh.title + '：payload', exact: true });
    await viewer.getByRole('button', { name: jsonb.mode, exact: true }).click();
    await expect(viewer.getByRole('textbox', { name: jsonb.document, exact: true })).toHaveValue('456');
    await expect(viewer.getByRole('button', { name: jsonb.apply, exact: true })).toHaveCount(0);
    await runtime.confirmOwnedDesktopExit(info);
  } catch (reason) {
    runtime.retainOwnedDesktopResources(info);
    throw reason;
  }
});
