import { readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { confirmOwnedDesktopExit, dataDir, desktop, expect, page, pageErrors, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';
import { saveSqliteStructureScript } from './structure-script-fixture';
import { sqliteStructureBatchZh as tables, sqliteStructureCompareZh as text, sqliteViewBatchZh as batch,
  sqliteViewBatchProfilesZh as profiles } from '../../src/renderer/locales/sqliteStructureCompare.zh-CN';
import { sqliteObjectsZh } from '../../src/renderer/locales/sqliteObjects.zh-CN';
import { sqliteObjectsMessages } from '../../src/shared/sqliteObjects';

test.use({ trace: 'off', screenshot: 'off', video: 'off', preserveOnUnconfirmedExit: true });
test.skip(process.env.DBARK_SQLITE_VIEW_SYNC_NATIVE_TEST !== '1', '需要显式启用离线 SQLite 视图结构同步专项');

/** 限定选择到本例文件，连接保存和文件授权仍走实际 Electron 入口。 */
async function openViewCompare(sourcePath: string, targetPath: string, sourceReadOnly = true) {
  await desktop.evaluate(({ dialog, BrowserWindow }, paths) => {
    const original = dialog.showOpenDialog;
    dialog.showOpenDialog = (async (...args: unknown[]) => {
      if (args[0] !== BrowserWindow.getAllWindows()[0] || !paths.length || !(args.at(-1) as Electron.OpenDialogOptions).filters?.[0]?.extensions.includes('sqlite'))
        throw Error('只允许选择本例两个合成 SQLite 文件');
      const path = paths.shift()!;
      if (!paths.length) dialog.showOpenDialog = original;
      return { canceled: false, filePaths: [path] };
    }) as typeof original;
  }, [sourcePath, targetPath]);
  await page.evaluate(async sourceReadOnly => {
    for (const [id, readOnly] of [['view-source', sourceReadOnly], ['view-target', false]] as const) {
      const file = await window.dbark.invoke('files.choose', { purpose: 'sqlite-database', sqliteConnectionId: id });
      if (!file) throw Error('本例文件未获授权');
      await window.dbark.invoke('connections.save', { id, name: id, dialect: 'sqlite', group: '', color: '#123456',
        sqlite: { fileToken: file.token, readOnly, busyTimeoutMs: 1000 } });
    }
  }, sourceReadOnly);
  await page.reload();
  await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: text.title, exact: true })).click();
  const dialog = page.getByRole('dialog', { name: text.title, exact: true });
  await dialog.getByRole('button', { name: text.compareViews, exact: true }).click();
  await dialog.getByLabel(text.source + text.connection, { exact: true }).selectOption('view-source');
  await dialog.getByLabel(text.target + text.connection, { exact: true }).selectOption('view-target');
  return dialog;
}

test('SQLite 比较视图时核对输出列、保留目标触发器并原子提交', async ({}, info) => {
  if (process.env.DBARK_INTEGRATION_ENABLED !== '0' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL)
    throw Error('只允许离线 SQLite 源码验收');
  const sourcePath = join(realpathSync(dataDir), '视图来源.sqlite'), targetPath = join(realpathSync(dataDir), '视图目标.sqlite');
  const source = new DatabaseSync(sourcePath);
  try {
    source.exec(`CREATE TABLE items(id INTEGER PRIMARY KEY, note TEXT);
      CREATE VIEW incompatible(id,value) AS SELECT id,upper(note) FROM items;
      CREATE VIEW formatted(id,note) AS SELECT id,upper(note) FROM items;
      CREATE VIEW wildcard AS SELECT * FROM items;
      CREATE VIEW a_summary AS SELECT note FROM z_detail;
      CREATE VIEW z_detail AS SELECT upper(note) AS note FROM items;
      CREATE VIEW Batch_Base AS SELECT id, '批次-' || note AS note FROM items;
      CREATE VIEW EXISTING(id,note) AS SELECT Batch_Base.id,Batch_Base.note FROM main.Batch_Base;
      CREATE VIEW Archive_Source AS SELECT upper(note) AS note FROM items;
      CREATE TABLE inventory_old(id INTEGER PRIMARY KEY, note TEXT);
      CREATE TABLE inventory_live(id INTEGER PRIMARY KEY, note TEXT);
      CREATE VIEW stock_single AS SELECT p.id, upper(p.note) AS note FROM main.inventory_old AS p;
      CREATE VIEW stock_detail AS SELECT inventory_old.id, inventory_old.note FROM inventory_old;
      CREATE VIEW stock_rollup AS SELECT stock_detail.note FROM stock_detail;
      CREATE VIEW stock_conflict AS SELECT old.id FROM inventory_old old JOIN inventory_live live ON live.id=old.id;`);
  } finally { source.close(); }
  const target = new DatabaseSync(targetPath);
  try {
    target.exec(`CREATE TABLE items(id INTEGER PRIMARY KEY, note TEXT, additional TEXT);
      CREATE TABLE audit(message TEXT);
      INSERT INTO items VALUES(7,'alpha','target only');
      CREATE VIEW existing(id,note) AS SELECT id,note FROM items;
      CREATE TRIGGER existing_insert INSTEAD OF INSERT ON existing BEGIN INSERT INTO audit VALUES(NEW.note); END;
      CREATE VIEW archived_report(id,note) AS SELECT id,'旧定义' FROM items;
      CREATE TRIGGER archive_insert INSTEAD OF INSERT ON archived_report BEGIN INSERT INTO audit VALUES('归档-' || NEW.note); END;
      CREATE TABLE Archive_Source(flag TEXT);
      INSERT INTO Archive_Source VALUES('目标现有表');
      CREATE TABLE inventory_old(id INTEGER PRIMARY KEY, note TEXT);
      INSERT INTO inventory_old VALUES(90,'decoy');
      CREATE TABLE inventory_live(id INTEGER PRIMARY KEY, note TEXT);
      INSERT INTO inventory_live VALUES(19,'paired');
      CREATE VIEW stock_report AS SELECT id,note FROM inventory_old;
      CREATE TRIGGER stock_insert INSTEAD OF INSERT ON stock_report BEGIN INSERT INTO audit VALUES(NEW.note); END;`);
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
    const dialog = await openViewCompare(sourcePath, targetPath);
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
    expect(await page.evaluate(async () => (await window.dbark.invoke('tasks.list', {}))
      .find(task => task.kind === 'sqlite.objects.apply')?.structureSyncReceipt)).toMatchObject({
      outcome: 'verified', tables: [{ table: 'existing', kind: 'view', source: { table: 'formatted' }, stage: 'verified' }],
    });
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
    await dialog.getByRole('button', { name: batch.open, exact: true }).click();
    const batchDialog = page.getByRole('dialog', { name: batch.title, exact: true });
    await batchDialog.getByLabel(text.source + text.connection, { exact: true }).selectOption('view-source');
    await batchDialog.getByLabel(text.target + text.connection, { exact: true }).selectOption('view-target');
    await batchDialog.getByRole('button', { name: batch.read, exact: true }).click();
    await expect(batchDialog.getByRole('button', { name: text.swap, exact: true })).toBeEnabled();
    const previewBatch = batchDialog.getByRole('button', { name: batch.preview, exact: true });
    const applyBatch = batchDialog.getByRole('button', { name: batch.apply, exact: true });
    const diskBeforeBatch = inspect();
    async function submitBatch(before = diskBeforeBatch, replaces = false) {
      await batchDialog.getByLabel(batch.confirmation, { exact: true }).fill('main');
      await expect(applyBatch).toBeDisabled();
      for (const item of ['definition-effects', 'native-validation'] as const)
        await batchDialog.getByRole('checkbox', { name: sqliteObjectsZh.acknowledgementLabels[item], exact: true }).check();
      if (replaces) {
        await expect(applyBatch).toBeDisabled();
        for (const item of ['dependent-objects', 'attached-view-triggers'] as const)
          await batchDialog.getByRole('checkbox', { name: sqliteObjectsZh.acknowledgementLabels[item], exact: true }).check();
      }
      expect(inspect()).toEqual(before);
      await applyBatch.click();
    }
    await batchDialog.getByRole('checkbox', { name: 'a_summary', exact: true }).check();
    const wildcard = batchDialog.getByRole('checkbox', { name: 'wildcard', exact: true });
    await wildcard.check();
    await previewBatch.click();
    await submitBatch();
    await expect(batchDialog.getByText(/目标视图「a_summary」的依赖无法解析.*已确认整批回滚/)).toBeVisible();
    expect(inspect()).toEqual(diskBeforeBatch);

    await wildcard.uncheck();
    await batchDialog.getByRole('checkbox', { name: 'z_detail', exact: true }).check();
    await previewBatch.click();
    await expect(batchDialog.locator('.pg-create-sql')).toContainText('CREATE VIEW main."z_detail"');
    const review = await saveSqliteStructureScript(batchDialog, info, '批量补建视图审阅稿.sql');
    expect(review).toContain('SQLite 结构同步 SQL 审阅稿');
    expect(review).toContain('CREATE VIEW main."a_summary"');
    const reviewDb = new DatabaseSync(':memory:');
    try {
      reviewDb.exec(review);
      expect(reviewDb.prepare("SELECT name FROM sqlite_schema WHERE type='view'").all()).toEqual([]);
    } finally { reviewDb.close(); }
    await submitBatch();
    await expect(batchDialog.getByText('已补建 2 个视图，并核对其依赖与输出列。', { exact: true })).toBeVisible();
    const batchDb = new DatabaseSync(targetPath, { readOnly: true });
    try {
      expect(batchDb.prepare('SELECT * FROM a_summary').all()).toEqual([{ note: 'ALPHA' }]);
      expect(batchDb.prepare('SELECT * FROM z_detail').all()).toEqual([{ note: 'ALPHA' }]);
    } finally { batchDb.close(); }
    const beforeMix = inspect();
    await batchDialog.getByRole('button', { name: batch.read, exact: true }).click();
    await batchDialog.getByRole('checkbox', { name: 'Batch_Base', exact: true }).check();
    await batchDialog.getByRole('checkbox', { name: 'EXISTING', exact: true }).check();
    await previewBatch.click();
    await expect(batchDialog.locator('.pg-create-sql')).toContainText('DROP VIEW main."existing"');
    await expect(batchDialog.getByText(text.viewTriggerCount(1), { exact: true })).toBeVisible();
    const mix = await saveSqliteStructureScript(batchDialog, info, '混合同步视图审阅稿.sql');
    expect(mix).toContain('SQLite 结构同步 SQL 审阅稿');
    expect(mix).toContain('CREATE VIEW main."Batch_Base"');
    expect(mix).toContain('CREATE TRIGGER existing_insert');
    expect(mix.indexOf('CREATE VIEW main."Batch_Base"')).toBeLessThan(mix.indexOf('CREATE TRIGGER existing_insert'));
    await submitBatch(beforeMix, true);
    await expect(batchDialog.getByText('已同步 2 个视图，并核对其依赖与输出列。', { exact: true })).toBeVisible();
    expect(inspect().rows).toEqual([{ id: 7, note: '批次-alpha' }]);
    expect(inspect().schema.filter(item => item.type === 'trigger')).toEqual(beforeMix.schema.filter(item => item.type === 'trigger'));
    const mixedDb = new DatabaseSync(targetPath);
    try { mixedDb.exec("INSERT INTO existing(id,note) VALUES(9,'mixed')"); }
    finally { mixedDb.close(); }
    expect(inspect().audit).toEqual([{ message: 'checked' }, { message: 'mixed' }]);

    const beforeAliases = inspect();
    const select = (name: string) => batchDialog.getByRole('checkbox', { name, exact: true });
    const pair = (name: string) => batchDialog.getByRole('button', { name: batch.pair(name), exact: true });
    const choice = (name: string) => batchDialog.getByLabel(batch.targetChoice(name), { exact: true });
    const newName = (name: string) => batchDialog.getByLabel(batch.newTargetName(name), { exact: true });
    const statements = batchDialog.locator('pre');
    await batchDialog.getByRole('button', { name: batch.read, exact: true }).click();
    await select('a_summary').check();
    await select('Batch_Base').check();
    await pair('Batch_Base').click();
    await choice('Batch_Base').selectOption({ label: 'z_detail' });
    await previewBatch.click();
    await expect(batchDialog.getByText(batch.dependencyConflict('a_summary', 'z_detail'), { exact: true })).toBeVisible();
    await expect(applyBatch).toBeDisabled();
    expect(inspect()).toEqual(beforeAliases);

    await select('a_summary').uncheck();
    await select('EXISTING').check();
    await select('Archive_Source').check();
    await expect(batchDialog.getByText(batch.blocked, { exact: true })).toBeVisible();
    await expect(previewBatch).toBeDisabled();
    await choice('Batch_Base').selectOption('new');
    await newName('Batch_Base').fill('archive_base');
    await pair('EXISTING').click();
    await choice('EXISTING').selectOption({ label: 'archived_report' });
    await pair('Archive_Source').click();
    await choice('Archive_Source').selectOption('new');
    await newName('Archive_Source').fill('ITEMS');
    await expect(batchDialog.getByText(batch.invalidTarget('Archive_Source'), { exact: true })).toBeVisible();
    await newName('Archive_Source').fill('ARCHIVE_BASE');
    await expect(batchDialog.getByText(batch.duplicateTargets, { exact: true })).toBeVisible();
    await expect(previewBatch).toBeDisabled();
    await newName('Archive_Source').fill('archive_extra');
    await previewBatch.click();
    await expect(statements).toContainText('DROP VIEW main."archived_report"');
    await expect(statements).toContainText('FROM "archive_base" AS "Batch_Base"');
    await pair('Batch_Base').click();
    await newName('Batch_Base').fill('archive_history');
    await expect(statements).toHaveCount(0);
    await expect(applyBatch).toBeDisabled();
    await previewBatch.click();
    await expect(statements).toContainText('FROM "archive_history" AS "Batch_Base"');
    expect(inspect()).toEqual(beforeAliases);
    await submitBatch(beforeAliases, true);
    await expect(batchDialog.getByText('已同步 3 个视图，并核对其依赖与输出列。', { exact: true })).toBeVisible();
    const aliasDb = new DatabaseSync(targetPath);
    try {
      expect(aliasDb.prepare('SELECT * FROM archived_report').all()).toEqual([{ id: 7, note: '批次-alpha' }]);
      expect(aliasDb.prepare('SELECT * FROM archive_extra').all()).toEqual([{ note: 'ALPHA' }]);
      expect(aliasDb.prepare('SELECT * FROM Archive_Source').all()).toEqual([{ flag: '目标现有表' }]);
      expect(aliasDb.prepare("SELECT sql FROM sqlite_schema WHERE name='existing'").get()?.sql).toBe(beforeAliases.schema.find(item => item.name === 'existing')?.sql);
      expect(aliasDb.prepare("SELECT sql FROM sqlite_schema WHERE name='archive_insert'").get()?.sql).toBe(beforeAliases.schema.find(item => item.name === 'archive_insert')?.sql);
      aliasDb.exec("INSERT INTO archived_report(id,note) VALUES(10,'映射')");
    } finally { aliasDb.close(); }
    expect(inspect().audit).toEqual([{ message: 'checked' }, { message: 'mixed' }, { message: '归档-映射' }]);
    const fact = await page.evaluate(async () => (await window.dbark.invoke('tasks.list', {}))
      .find(task => task.kind === 'sqlite.objects.apply')?.sqliteObjects);
    expect(fact).toMatchObject({ views: ['archive_history', 'archived_report', 'archive_extra'], commitAcknowledged: true });
    expect(await page.evaluate(async () => (await window.dbark.invoke('tasks.list', {}))
      .find(task => task.kind === 'sqlite.objects.apply')?.structureSyncReceipt)).toMatchObject({
      outcome: 'verified', tables: [
        { table: 'archive_history', kind: 'view', create: true, stage: 'verified' },
        { table: 'archived_report', kind: 'view', stage: 'verified' },
        { table: 'archive_extra', kind: 'view', create: true, stage: 'verified' },
      ],
    });

    await batchDialog.getByRole('button', { name: batch.back, exact: true }).click();
    await action.selectOption('replace');
    await sourceView.selectOption('stock_single');
    await targetView.selectOption('stock_report');
    await dialog.getByText(batch.tableBindings, { exact: true }).click();
    await dialog.getByRole('button', { name: batch.readTables, exact: true }).click();
    await dialog.getByLabel(batch.sourceTable, { exact: true }).selectOption('inventory_old');
    await dialog.getByLabel(batch.targetTable, { exact: true }).selectOption('inventory_live');
    await dialog.getByRole('button', { name: batch.addTable, exact: true }).click();
    await submit('stock_report', 'FROM "inventory_live" AS p', 'replace');
    await expect(dialog.getByText(committed, { exact: true })).toBeVisible();
    await compare.click();
    await expect(dialog.getByText(text.viewSame, { exact: true })).toBeVisible();
    const singleDb = new DatabaseSync(targetPath, { readOnly: true });
    try { expect(singleDb.prepare('SELECT * FROM stock_report').all()).toEqual([{ id: 19, note: 'PAIRED' }]); }
    finally { singleDb.close(); }

    await dialog.getByRole('button', { name: text.compareTables, exact: true }).click();
    await dialog.getByLabel(text.source + text.connection, { exact: true }).selectOption('view-source');
    await dialog.getByLabel(text.target + text.connection, { exact: true }).selectOption('view-target');
    await dialog.getByLabel(text.source + text.table, { exact: true }).selectOption('inventory_old');
    await dialog.getByLabel(text.target + text.table, { exact: true }).selectOption('inventory_live');
    await dialog.getByRole('button', { name: tables.open, exact: true }).click();
    const tableDialog = page.getByRole('dialog', { name: tables.title, exact: true });
    await tableDialog.getByRole('button', { name: tables.read, exact: true }).click();
    const openPairedViews = tableDialog.getByRole('button', { name: tables.syncPairedViews, exact: true });
    await openPairedViews.click();
    await expect(batchDialog.getByLabel(text.source + text.connection, { exact: true })).toHaveValue('view-source');
    await expect(batchDialog.getByLabel(text.target + text.connection, { exact: true })).toHaveValue('view-target');
    await batchDialog.getByRole('button', { name: batch.read, exact: true }).click();
    await expect(batchDialog.getByRole('button', { name: batch.removeTable('inventory_old'), exact: true })).toBeVisible();
    await select('stock_conflict').check();
    await select('stock_rollup').check();
    await previewBatch.click();
    await expect(batchDialog.getByText(batch.dependencyConflict('stock_conflict', 'inventory_live'), { exact: true })).toBeVisible();
    await select('stock_conflict').uncheck();
    await select('stock_detail').check();
    await pair('stock_detail').click();
    await choice('stock_detail').selectOption({ label: 'stock_report' });
    await pair('stock_rollup').click();
    await choice('stock_rollup').selectOption('new');
    await newName('stock_rollup').fill('inventory_rollup_live');
    const replaced = new DatabaseSync(targetPath);
    try { replaced.exec('DROP TABLE inventory_live; CREATE VIEW inventory_live AS SELECT id,note FROM inventory_old'); }
    finally { replaced.close(); }
    await previewBatch.click();
    await expect(batchDialog.getByText(batch.missingTable('右侧', 'inventory_live'), { exact: true })).toBeVisible();
    await expect(applyBatch).toBeDisabled();
    const restored = new DatabaseSync(targetPath);
    try { restored.exec("DROP VIEW inventory_live; CREATE TABLE inventory_live(id INTEGER PRIMARY KEY,note TEXT); INSERT INTO inventory_live VALUES(19,'paired')"); }
    finally { restored.close(); }
    await batchDialog.getByText(profiles.title, { exact: true }).click();
    await batchDialog.getByLabel(profiles.name, { exact: true }).fill('库存视图配对');
    await batchDialog.getByRole('button', { name: profiles.add, exact: true }).click();
    await expect(batchDialog.getByText(profiles.saved, { exact: true })).toBeVisible();
    await batchDialog.getByLabel(text.target + text.connection, { exact: true }).selectOption('');
    await batchDialog.getByLabel(text.source + text.connection, { exact: true }).selectOption('');
    const load = batchDialog.getByRole('button', { name: profiles.apply, exact: true });
    await load.click();
    await expect(batchDialog.getByText(profiles.applied, { exact: true })).toBeVisible();
    await expect(batchDialog.getByLabel(text.source + text.connection, { exact: true })).toHaveValue('view-source');
    await expect(batchDialog.getByLabel(text.target + text.connection, { exact: true })).toHaveValue('view-target');
    await expect(batchDialog.getByRole('button', { name: batch.removeTable('inventory_old'), exact: true })).toBeVisible();
    await expect(pair('stock_rollup')).toContainText('inventory_rollup_live');
    await expect(pair('stock_detail')).toContainText('stock_report');
    await expect(statements).toHaveCount(0);
    await previewBatch.click();
    await expect(statements).toContainText('FROM "inventory_live" AS "inventory_old"');
    await expect(statements).toContainText('FROM "stock_report" AS "stock_detail"');
    const conflict = new DatabaseSync(targetPath);
    try { conflict.exec('CREATE TABLE Inventory_Rollup_Live(id INTEGER)'); } finally { conflict.close(); }
    const beforeConflictRead = inspect();
    await load.click();
    await expect(batchDialog.getByText(profiles.occupied('inventory_rollup_live'), { exact: true })).toBeVisible();
    await expect(statements).toContainText('CREATE VIEW main."inventory_rollup_live"');
    expect(inspect()).toEqual(beforeConflictRead);
    const removeConflict = new DatabaseSync(targetPath);
    try { removeConflict.exec('DROP TABLE Inventory_Rollup_Live'); } finally { removeConflict.close(); }
    await load.click();
    await expect(batchDialog.getByText(profiles.applied, { exact: true })).toBeVisible();
    await expect(statements).toHaveCount(0);
    const beforeBindings = inspect();
    await previewBatch.click();
    await submitBatch(beforeBindings, true);
    await expect(batchDialog.getByText('已同步 2 个视图，并核对其依赖与输出列。', { exact: true })).toBeVisible();
    const mappedDb = new DatabaseSync(targetPath);
    try {
      expect(mappedDb.prepare('SELECT * FROM inventory_rollup_live').all()).toEqual([{ note: 'paired' }]);
      expect(mappedDb.prepare('SELECT * FROM inventory_old').all()).toEqual([{ id: 90, note: 'decoy' }]);
      mappedDb.exec("INSERT INTO stock_report(id,note) VALUES(20,'仍可触发')");
    } finally { mappedDb.close(); }
    expect(inspect().audit.at(-1)).toEqual({ message: '仍可触发' });
    await batchDialog.getByRole('button', { name: tables.back, exact: true }).click();
    await expect(tableDialog.getByRole('button', { name: tables.pair('inventory_old'), exact: true })).toHaveText('inventory_live');
    expect(readFileSync(sourcePath)).toEqual(originalSource);
    expect(pageErrors).toEqual([]);
    await tableDialog.getByRole('button', { name: text.close, exact: true }).click();
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  }
});

test('SQLite 批量视图交换方向后反向绑定底表与视图，保留原方向方案', async ({}, info) => {
  if (process.env.DBARK_INTEGRATION_ENABLED !== '0' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL)
    throw Error('只允许离线 SQLite 源码验收');
  const sourcePath = join(realpathSync(dataDir), '视图换向来源.sqlite');
  const targetPath = join(realpathSync(dataDir), '视图换向目标.sqlite');
  const prepare = (path: string, sql: string) => {
    const db = new DatabaseSync(path);
    try { db.exec(sql); } finally { db.close(); }
  };
  prepare(sourcePath, `CREATE TABLE left_items(id INTEGER PRIMARY KEY, note TEXT);
    INSERT INTO left_items VALUES(1,'原来源');
    CREATE VIEW left_detail AS SELECT id,note FROM left_items;
    CREATE VIEW left_rollup AS SELECT note FROM left_detail;
    CREATE VIEW source_only AS SELECT note FROM left_detail;
    CREATE TABLE audit(note TEXT);
    CREATE TRIGGER left_insert INSTEAD OF INSERT ON left_detail BEGIN INSERT INTO audit VALUES(NEW.note); END;`);
  prepare(targetPath, `CREATE TABLE right_items(id INTEGER PRIMARY KEY, note TEXT);
    INSERT INTO right_items VALUES(2,'原目标');
    CREATE VIEW right_detail AS SELECT id,'反向-' || note AS note FROM right_items;
    CREATE VIEW right_rollup AS SELECT note FROM right_detail;`);
  const sourceBytes = readFileSync(sourcePath);
  try {
    const viewDialog = await openViewCompare(sourcePath, targetPath, false);
    await viewDialog.getByRole('button', { name: batch.open, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: batch.title, exact: true });
    await dialog.getByLabel(text.source + text.connection, { exact: true }).selectOption('view-source');
    await dialog.getByLabel(text.target + text.connection, { exact: true }).selectOption('view-target');
    await dialog.getByRole('button', { name: batch.read, exact: true }).click();
    const direction = dialog.getByRole('button', { name: text.swap, exact: true });
    const selected = (name: string) => dialog.getByRole('checkbox', { name, exact: true });
    const pair = (name: string) => dialog.getByRole('button', { name: batch.pair(name), exact: true });
    const preview = dialog.getByRole('button', { name: batch.preview, exact: true });
    const apply = dialog.getByRole('button', { name: batch.apply, exact: true });
    const confirmation = dialog.getByLabel(batch.confirmation, { exact: true });
    const sql = dialog.locator('.pg-create-sql');
    await selected('source_only').check();
    await expect(direction).toBeDisabled();
    await expect(dialog.getByText(batch.swapPending, { exact: true })).toBeVisible();
    await selected('source_only').uncheck();
    await dialog.getByLabel(batch.sourceTable, { exact: true }).selectOption('left_items');
    await dialog.getByLabel(batch.targetTable, { exact: true }).selectOption('right_items');
    await dialog.getByRole('button', { name: batch.addTable, exact: true }).click();
    for (const [left, right] of [['left_detail', 'right_detail'], ['left_rollup', 'right_rollup']]) {
      await selected(left).check();
      await pair(left).click();
      await dialog.getByLabel(batch.targetChoice(left), { exact: true }).selectOption({ label: right });
    }
    await dialog.getByText(profiles.title, { exact: true }).click();
    await dialog.getByLabel(profiles.name, { exact: true }).fill('原方向');
    await dialog.getByRole('button', { name: profiles.add, exact: true }).click();
    await expect(dialog.getByText(profiles.saved, { exact: true })).toBeVisible();
    await preview.click();
    await expect(sql).toContainText('DROP VIEW main."right_detail"');
    await confirmation.fill('main');

    prepare(targetPath, 'ALTER TABLE right_items RENAME TO moved_items');
    const changedTarget = readFileSync(targetPath);
    await direction.click();
    await expect(dialog.getByText(batch.missingTable('左侧', 'right_items'), { exact: true })).toBeVisible();
    await expect(confirmation).toHaveValue('main');
    await expect(sql).toContainText('DROP VIEW main."right_detail"');
    expect(readFileSync(targetPath)).toEqual(changedTarget);
    prepare(targetPath, 'ALTER TABLE moved_items RENAME TO right_items');
    const targetBytes = readFileSync(targetPath);

    await direction.click();
    await expect(dialog.getByLabel(text.source + text.connection, { exact: true })).toHaveValue('view-target');
    await expect(dialog.getByLabel(text.target + text.connection, { exact: true })).toHaveValue('view-source');
    await expect(selected('right_detail')).toBeChecked();
    await expect(selected('right_rollup')).toBeChecked();
    await expect(pair('right_detail')).toContainText('left_detail');
    await expect(pair('right_rollup')).toContainText('left_rollup');
    await expect(dialog.getByRole('button', { name: batch.removeTable('right_items'), exact: true })).toBeVisible();
    await expect(sql).toHaveCount(0);
    expect(readFileSync(sourcePath)).toEqual(sourceBytes);
    expect(readFileSync(targetPath)).toEqual(targetBytes);

    await preview.click();
    await expect(sql).toContainText('FROM "left_items" AS "right_items"');
    await expect(sql).toContainText('FROM "left_detail" AS "right_detail"');
    await expect(confirmation).toHaveValue('');
    await confirmation.fill('main');
    await expect(apply).toBeDisabled();
    for (const reason of ['definition-effects', 'native-validation', 'dependent-objects', 'attached-view-triggers'] as const)
      await dialog.getByRole('checkbox', { name: sqliteObjectsZh.acknowledgementLabels[reason], exact: true }).check();
    await apply.click();
    await expect(dialog.getByText('已同步 2 个视图，并核对其依赖与输出列。', { exact: true })).toBeVisible();
    const verify = new DatabaseSync(sourcePath);
    try {
      expect(verify.prepare('SELECT * FROM left_rollup').all()).toEqual([{ note: '反向-原来源' }]);
      verify.exec("INSERT INTO left_detail(id,note) VALUES(9,'保留触发器')");
      expect(verify.prepare('SELECT note FROM audit').all()).toEqual([{ note: '保留触发器' }]);
    } finally { verify.close(); }
    expect(readFileSync(targetPath)).toEqual(targetBytes);

    await dialog.getByRole('button', { name: profiles.apply, exact: true }).click();
    await expect(dialog.getByText(profiles.applied, { exact: true })).toBeVisible();
    await expect(dialog.getByLabel(text.source + text.connection, { exact: true })).toHaveValue('view-source');
    await expect(pair('left_detail')).toContainText('right_detail');
    expect(pageErrors).toEqual([]);
    await dialog.getByRole('button', { name: text.close, exact: true }).click();
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  }
});

test('SQLite 批量比较只提交视图差异，保留已匹配的依赖和只读比较入口', async ({}, info) => {
  if (process.env.DBARK_INTEGRATION_ENABLED !== '0' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL)
    throw Error('只允许离线 SQLite 源码验收');
  const sourcePath = join(realpathSync(dataDir), '视图比较来源.sqlite');
  const targetPath = join(realpathSync(dataDir), '视图比较目标.sqlite');
  const execute = (path: string, sql: string) => {
    const db = new DatabaseSync(path);
    try { db.exec(sql); } finally { db.close(); }
  };
  const targetBase = 'CREATE VIEW right_base AS SELECT id,note FROM "right_items" AS "left_items"';
  execute(sourcePath, `CREATE TABLE left_items(id INTEGER PRIMARY KEY,note TEXT);
    INSERT INTO left_items VALUES(1,'source');
    CREATE VIEW left_base AS SELECT id,note FROM left_items;
    CREATE VIEW left_rollup AS SELECT upper(note) AS note FROM left_base;
    CREATE VIEW new_detail AS SELECT note FROM left_base;`);
  execute(targetPath, `CREATE TABLE right_items(id INTEGER PRIMARY KEY,note TEXT);
    INSERT INTO right_items VALUES(2,'target');
    ${targetBase};
    CREATE VIEW right_rollup AS SELECT note FROM right_base;`);
  const sourceBytes = readFileSync(sourcePath), targetBytes = readFileSync(targetPath);
  try {
    const parent = await openViewCompare(sourcePath, targetPath);
    await parent.getByRole('button', { name: batch.open, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: batch.title, exact: true });
    const endpoint = (label: string) => dialog.getByLabel(label + text.connection, { exact: true });
    await endpoint(text.source).selectOption('view-source');
    await endpoint(text.target).selectOption('view-target');
    await dialog.getByRole('button', { name: batch.read, exact: true }).click();
    await dialog.getByLabel(batch.sourceTable, { exact: true }).selectOption('left_items');
    await dialog.getByLabel(batch.targetTable, { exact: true }).selectOption('right_items');
    await dialog.getByRole('button', { name: batch.addTable, exact: true }).click();
    const select = (name: string) => dialog.getByRole('checkbox', { name, exact: true });
    const row = (name: string) => dialog.getByRole('row').filter({ has: page.getByRole('checkbox', { name, exact: true }) });
    const compare = dialog.getByRole('button', { name: batch.compare, exact: true });
    const preview = dialog.getByRole('button', { name: batch.preview, exact: true });
    const apply = dialog.getByRole('button', { name: batch.apply, exact: true });
    const sql = dialog.locator('.pg-create-sql');
    for (const [left, right] of [['left_base', 'right_base'], ['left_rollup', 'right_rollup']]) {
      await select(left).check();
      await dialog.getByRole('button', { name: batch.pair(left), exact: true }).click();
      await dialog.getByLabel(batch.targetChoice(left), { exact: true }).selectOption({ label: right });
    }
    await select('new_detail').check();
    await compare.click();
    await expect(row('left_base').getByText(text.viewSame, { exact: true })).toBeVisible();
    await expect(row('left_rollup').getByText(text.viewDifferent, { exact: true })).toBeVisible();
    await expect(row('new_detail').getByText(batch.actions.create, { exact: true })).toBeVisible();
    await expect(sql).toHaveCount(0);
    expect(readFileSync(sourcePath)).toEqual(sourceBytes);
    expect(readFileSync(targetPath)).toEqual(targetBytes);

    await select('new_detail').uncheck();
    await expect(row('left_base').getByText(text.viewSame, { exact: true })).toHaveCount(0);
    await compare.click();
    await row('left_rollup').getByText(text.viewDifferent, { exact: true }).click();
    await expect(row('left_rollup').getByText(batch.plannedDefinition, { exact: true })).toBeVisible();
    await expect(row('left_rollup').locator('pre').first()).toContainText('FROM "right_base" AS "left_base"');
    await dialog.getByText(profiles.title, { exact: true }).click();
    await dialog.getByLabel(profiles.name, { exact: true }).fill('视图差异对照');
    await dialog.getByRole('button', { name: profiles.add, exact: true }).click();
    await expect(dialog.getByText(profiles.saved, { exact: true })).toBeVisible();

    execute(targetPath, 'DROP VIEW right_base; CREATE VIEW right_base AS SELECT id,lower(note) AS note FROM right_items');
    const changedBytes = readFileSync(targetPath);
    await preview.click();
    await expect(dialog.getByText(batch.comparisonChanged, { exact: true })).toBeVisible();
    await expect(sql).toHaveCount(0);
    expect(readFileSync(targetPath)).toEqual(changedBytes);
    execute(targetPath, `DROP VIEW right_base; ${targetBase}`);

    await compare.click();
    await expect(row('left_base').getByText(text.viewSame, { exact: true })).toBeVisible();
    await preview.click();
    await expect(sql).toContainText('DROP VIEW main."right_rollup"');
    await expect(sql).not.toContainText('DROP VIEW main."right_base"');
    const confirmation = dialog.getByLabel(batch.confirmation, { exact: true });
    await expect(confirmation).toHaveAttribute('placeholder', 'main.right_rollup');
    await confirmation.fill('main.right_rollup');
    await expect(dialog.getByRole('checkbox', { name: sqliteObjectsZh.acknowledgementLabels['attached-view-triggers'], exact: true })).toHaveCount(0);
    for (const reason of ['definition-effects', 'native-validation', 'dependent-objects'] as const)
      await dialog.getByRole('checkbox', { name: sqliteObjectsZh.acknowledgementLabels[reason], exact: true }).check();
    await apply.click();
    await expect(dialog.getByText(sqliteObjectsMessages.committed, { exact: true })).toBeVisible();
    const db = new DatabaseSync(targetPath, { readOnly: true });
    try {
      expect(db.prepare('SELECT note FROM right_rollup').all()).toEqual([{ note: 'TARGET' }]);
      expect(db.prepare("SELECT sql FROM sqlite_schema WHERE name='right_base'").get()?.sql).toBe(targetBase);
    } finally { db.close(); }

    await dialog.getByRole('button', { name: profiles.apply, exact: true }).click();
    await expect(dialog.getByText(profiles.applied, { exact: true })).toBeVisible();
    await compare.click();
    await expect(dialog.getByText(batch.allSame, { exact: true })).toBeVisible();
    await expect(preview).toBeDisabled();
    await dialog.getByRole('button', { name: text.swap, exact: true }).click();
    await expect(endpoint(text.target)).toHaveValue('view-source');
    await expect(dialog.getByText(batch.readOnlyTarget, { exact: true })).toBeVisible();
    await compare.click();
    await expect(row('right_base').locator('summary')).toBeVisible();
    await expect(preview).toBeDisabled();
    await expect(apply).toBeDisabled();
    expect(readFileSync(sourcePath)).toEqual(sourceBytes);
    expect(pageErrors).toEqual([]);
    await dialog.getByRole('button', { name: text.close, exact: true }).click();
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  }
});

test('SQLite 批量视图按筛选结果选择，跨页保留范围外的选择和依赖配对', async ({}, info) => {
  if (process.env.DBARK_INTEGRATION_ENABLED !== '0' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL)
    throw Error('只允许离线 SQLite 源码验收');
  const sourcePath = join(realpathSync(dataDir), '长目录视图来源.sqlite');
  const targetPath = join(realpathSync(dataDir), '长目录视图目标.sqlite');
  const views = (prefix: string, count: number) => Array.from({ length: count }, (_, index) =>
    `CREATE VIEW ${prefix}_${String(index).padStart(2, '0')} AS SELECT note FROM items;`).join('\n');
  const source = new DatabaseSync(sourcePath), target = new DatabaseSync(targetPath);
  try {
    source.exec(`CREATE TABLE items(note TEXT);
      ${views('a', 45)}
      ${views('over', 17)}
      CREATE VIEW report_existing AS SELECT note FROM items;
      CREATE VIEW report_alias AS SELECT note FROM items;
      CREATE VIEW report_create AS SELECT note FROM report_alias;
      CREATE VIEW report_blocked AS SELECT note FROM items;`);
    target.exec(`CREATE TABLE items(note TEXT);
      ${views('a', 1)}
      ${views('archive', 45)}
      CREATE VIEW report_existing AS SELECT upper(note) AS note FROM items;
      CREATE VIEW archive_actual AS SELECT lower(note) AS note FROM items;
      CREATE TABLE report_blocked(note TEXT);`);
  } finally { source.close(); target.close(); }
  const sourceBytes = readFileSync(sourcePath), targetBytes = readFileSync(targetPath);
  try {
    const parent = await openViewCompare(sourcePath, targetPath);
    await parent.getByRole('button', { name: batch.open, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: batch.title, exact: true });
    await expect(dialog.getByLabel(text.source + text.connection, { exact: true })).toHaveValue('view-source');
    await expect(dialog.getByLabel(text.target + text.connection, { exact: true })).toHaveValue('view-target');
    await dialog.getByRole('button', { name: batch.read, exact: true }).click();
    const select = (name: string) => dialog.getByRole('checkbox', { name, exact: true });
    const count = (selected: number) => dialog.getByText(batch.selectedCount(selected, 16), { exact: true });
    const sourceSearch = dialog.getByLabel(batch.searchSource, { exact: true });
    const selectMatched = dialog.getByRole('button', { name: batch.selectMatched, exact: true });
    const selectMissing = dialog.getByRole('button', { name: batch.selectMissing, exact: true });
    const pair = (name: string) => dialog.getByRole('button', { name: batch.pair(name), exact: true });
    const targetChoice = (name: string) => dialog.getByLabel(batch.targetChoice(name), { exact: true });
    const targetSearch = dialog.getByLabel(batch.searchTarget, { exact: true });
    await selectMatched.click();
    await expect(select('a_00')).toBeChecked();
    await expect(select('report_existing')).toHaveCount(0);
    await expect(count(2)).toBeVisible();
    await dialog.getByRole('button', { name: batch.next, exact: true }).click();
    await expect(select('report_existing')).toBeChecked();
    await sourceSearch.fill('report_existing');
    await dialog.getByRole('button', { name: batch.deselectFiltered, exact: true }).click();
    await expect(count(1)).toBeVisible();

    await sourceSearch.fill('OVER_');
    await selectMissing.click();
    await expect(dialog.getByText(batch.selectionLimit(16), { exact: true })).toBeVisible();
    await expect(count(1)).toBeVisible();
    await expect(select('over_00')).not.toBeChecked();

    await sourceSearch.fill('RePoRt_');
    await selectMatched.click();
    await expect(count(2)).toBeVisible();
    await selectMissing.click();
    await expect(count(4)).toBeVisible();
    await expect(select('report_existing')).toBeChecked();
    await expect(select('report_create')).toBeChecked();
    await expect(select('report_blocked')).not.toBeChecked();
    await pair('report_alias').click();
    await targetChoice('report_alias').selectOption({ label: 'report_existing' });
    await select('report_alias').uncheck();
    await selectMatched.click();
    await expect(dialog.getByText(batch.duplicateTargets, { exact: true })).toBeVisible();
    await expect(count(3)).toBeVisible();

    await select('report_alias').check();
    await pair('report_alias').click();
    await targetSearch.fill('ARCHIVE_ACTUAL');
    await expect(targetChoice('report_alias').getByRole('option', { name: 'archive_00', exact: true })).toHaveCount(0);
    await targetChoice('report_alias').selectOption({ label: 'archive_actual' });
    await targetSearch.fill('其它视图');
    await expect(targetChoice('report_alias')).toHaveValue('replace:archive_actual');

    await dialog.getByRole('button', { name: batch.compare, exact: true }).click();
    const sql = dialog.locator('.pg-create-sql');
    await dialog.getByRole('button', { name: batch.preview, exact: true }).click();
    await expect(sql).toContainText('DROP VIEW main."archive_actual"');
    await expect(sql).toContainText('FROM "archive_actual" AS "report_alias"');
    await expect(sql).not.toContainText('DROP VIEW main."a_00"');
    await sourceSearch.fill('a_00');
    await expect(select('a_00')).toBeChecked();
    await expect(sql).toContainText('CREATE VIEW main."report_create"');
    await sourceSearch.fill('report_');
    await dialog.getByRole('button', { name: batch.deselectFiltered, exact: true }).click();
    await expect(sql).toHaveCount(0);
    await expect(count(1)).toBeVisible();
    await expect(select('report_create')).not.toBeChecked();
    await sourceSearch.fill('a_00');
    await expect(select('a_00')).toBeChecked();
    expect(readFileSync(sourcePath)).toEqual(sourceBytes);
    expect(readFileSync(targetPath)).toEqual(targetBytes);
    expect(pageErrors).toEqual([]);
    await dialog.getByRole('button', { name: text.close, exact: true }).click();
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  }
});
