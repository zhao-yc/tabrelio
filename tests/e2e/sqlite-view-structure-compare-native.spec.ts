import { readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { confirmOwnedDesktopExit, dataDir, desktop, expect, page, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';
import { saveSqliteStructureScript } from './structure-script-fixture';
import { sqliteStructureCompareZh as text } from '../../src/renderer/locales/sqliteStructureCompare.zh-CN';
import { sqliteObjectsZh } from '../../src/renderer/locales/sqliteObjects.zh-CN';

test.use({ trace: 'off', screenshot: 'off', video: 'off', preserveOnUnconfirmedExit: true });
test.skip(process.env.DBARK_SQLITE_VIEW_SYNC_NATIVE_TEST !== '1', '需要显式启用离线 SQLite 视图结构同步专项');

test('SQLite 比较视图时核对输出列、保留目标触发器并原子提交', async ({}, info) => {
  if (process.env.DBARK_INTEGRATION_ENABLED !== '0' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL)
    throw Error('只允许离线 SQLite 源码验收');
  const sourcePath = join(realpathSync(dataDir), '视图来源.sqlite'), targetPath = join(realpathSync(dataDir), '视图目标.sqlite');
  const source = new DatabaseSync(sourcePath);
  try {
    source.exec(`CREATE TABLE items(id INTEGER PRIMARY KEY, note TEXT);
      CREATE VIEW incompatible(id,value) AS SELECT id,upper(note) FROM items;
      CREATE VIEW formatted(id,note) AS SELECT id,upper(note) FROM items;
      CREATE VIEW wildcard AS SELECT * FROM items;`);
  } finally { source.close(); }
  const target = new DatabaseSync(targetPath);
  try {
    target.exec(`CREATE TABLE items(id INTEGER PRIMARY KEY, note TEXT, additional TEXT);
      CREATE TABLE audit(message TEXT);
      INSERT INTO items VALUES(7,'alpha','target only');
      CREATE VIEW existing(id,note) AS SELECT id,note FROM items;
      CREATE TRIGGER existing_insert INSTEAD OF INSERT ON existing BEGIN INSERT INTO audit VALUES(NEW.note); END;`);
  } finally { target.close(); }
  const originalSource = readFileSync(sourcePath);
  function inspect() {
    const db = new DatabaseSync(targetPath, { readOnly: true });
    try {
      return { schema: db.prepare("SELECT type,name,sql FROM sqlite_schema WHERE type IN ('view','trigger') ORDER BY type,name").all(),
        rows: db.prepare('SELECT * FROM existing ORDER BY id').all(), audit: db.prepare('SELECT message FROM audit').all() };
    } finally { db.close(); }
  }
  const before = inspect();
  try {
    await desktop.evaluate(({ dialog, BrowserWindow }, paths) => {
      const original = dialog.showOpenDialog;
      // 两次选择仅定向本例文件，原文件授权和 Electron IPC 正常运行。
      dialog.showOpenDialog = (async (...args: unknown[]) => {
        if (args[0] !== BrowserWindow.getAllWindows()[0] || !paths.length || !(args.at(-1) as Electron.OpenDialogOptions).filters?.[0]?.extensions.includes('sqlite'))
          throw Error('只允许选择本例两个合成 SQLite 文件');
        const path = paths.shift()!;
        if (!paths.length) dialog.showOpenDialog = original;
        return { canceled: false, filePaths: [path] };
      }) as typeof original;
    }, [sourcePath, targetPath]);
    await page.evaluate(async () => {
      for (const [id, readOnly] of [['view-source', true], ['view-target', false]] as const) {
        const file = await window.dbark.invoke('files.choose', { purpose: 'sqlite-database', sqliteConnectionId: id });
        if (!file) throw Error('本例文件未获授权');
        await window.dbark.invoke('connections.save', { id, name: id, dialect: 'sqlite', group: '', color: '#123456',
          sqlite: { fileToken: file.token, readOnly, busyTimeoutMs: 1000 } });
      }
    });
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: text.title, exact: true })).click();
    const dialog = page.getByRole('dialog', { name: text.title, exact: true });
    await dialog.getByRole('button', { name: text.compareViews, exact: true }).click();
    await dialog.getByLabel(text.source + text.connection, { exact: true }).selectOption('view-source');
    await dialog.getByLabel(text.target + text.connection, { exact: true }).selectOption('view-target');
    const sourceView = dialog.getByLabel(text.source + text.view, { exact: true });
    const targetView = dialog.getByLabel(text.target + text.view, { exact: true });
    const action = dialog.getByLabel(text.viewAction, { exact: true });
    const compare = dialog.getByRole('button', { name: text.compare, exact: true });
    const preview = dialog.getByRole('button', { name: text.previewView, exact: true });
    const apply = dialog.getByRole('button', { name: text.applyView, exact: true });
    const committed = 'SQLite对象事务已确认提交；请核对保留依赖，不代表所有引用均有效。';
    async function submit(name: string, expectedSql: string, mode: 'replace' | 'create' | 'drop', exportSql = false) {
      const diskBefore = inspect();
      await compare.click();
      await preview.click();
      await expect(dialog.locator('.pg-create-sql')).toContainText(expectedSql);
      if (exportSql) {
        const script = await saveSqliteStructureScript(dialog, info, '视图同步.sql');
        expect(script).toContain(expectedSql);
        expect(script).toContain('CREATE TRIGGER');
        expect(script.indexOf('DROP VIEW')).toBeLessThan(script.indexOf('CREATE VIEW'));
      }
      expect(inspect()).toEqual(diskBefore);
      await dialog.getByLabel(sqliteObjectsZh.confirmation, { exact: true }).fill('main.' + name);
      await expect(apply).toBeDisabled();
      const items = ['definition-effects', ...(mode !== 'drop' ? ['native-validation'] as const : []),
        ...(mode !== 'create' ? ['dependent-objects'] as const : []), ...(mode === 'replace' ? ['attached-view-triggers'] as const : []),
        ...(mode === 'drop' ? ['drop-object'] as const : [])] as const;
      for (const item of items) await dialog.getByRole('checkbox', { name: sqliteObjectsZh.acknowledgementLabels[item], exact: true }).check();
      await apply.click();
    }
    await sourceView.selectOption('incompatible');
    await targetView.selectOption('existing');
    await submit('existing', 'CREATE VIEW main."existing"(id,value)', 'replace');
    await expect(dialog.getByText(/目标触发器无法编译.*已确认整批回滚/)).toBeVisible();
    expect(inspect()).toEqual(before);

    await sourceView.selectOption('formatted');
    await submit('existing', 'CREATE VIEW main."existing"(id,note)', 'replace', true);
    await expect(dialog.getByText(committed, { exact: true })).toBeVisible();
    const updated = inspect();
    expect(updated.rows).toEqual([{ id: 7, note: 'ALPHA' }]);
    expect(updated.schema.filter(item => item.type === 'trigger')).toEqual(before.schema.filter(item => item.type === 'trigger'));
    expect(updated.audit).toEqual([]);
    await compare.click();
    await expect(dialog.getByText(text.viewSame, { exact: true })).toBeVisible();
    await expect(preview).toBeDisabled();

    await action.selectOption('create');
    await sourceView.selectOption('wildcard');
    await submit('wildcard', 'CREATE VIEW main."wildcard" AS SELECT * FROM items', 'create');
    await expect(dialog.getByText(/目标视图输出列与来源不一致.*已确认整批回滚/)).toBeVisible();
    expect(inspect()).toEqual(updated);

    await sourceView.selectOption('formatted');
    await dialog.getByLabel(text.targetViewName, { exact: true }).fill('snapshot');
    await submit('snapshot', 'CREATE VIEW main."snapshot"(id,note)', 'create');
    await expect(dialog.getByText(committed, { exact: true })).toBeVisible();
    expect(inspect().schema.find(item => item.name === 'snapshot')).toBeDefined();
    await action.selectOption('drop');
    await targetView.selectOption('snapshot');
    await submit('snapshot', 'DROP VIEW main."snapshot"', 'drop');
    await expect(dialog.getByText(committed, { exact: true })).toBeVisible();
    expect(inspect()).toEqual(updated);

    const verify = new DatabaseSync(targetPath);
    try { verify.exec("INSERT INTO existing(id,note) VALUES(8,'checked')"); }
    finally { verify.close(); }
    expect(inspect().audit).toEqual([{ message: 'checked' }]);
    expect(readFileSync(sourcePath)).toEqual(originalSource);
    expect(pageErrors).toEqual([]);
    await dialog.getByRole('button', { name: text.close, exact: true }).click();
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  }
});
