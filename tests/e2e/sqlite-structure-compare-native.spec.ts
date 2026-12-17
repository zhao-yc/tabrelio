import { readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Locator } from '@playwright/test';
import { confirmOwnedDesktopExit, dataDir, desktop, expect, page, pageErrors, restartOwnedDesktop, retainOwnedDesktopResources, test } from './desktop-fixture';
import { navigationMenuItem } from './navigation-menu';
import { saveSqliteStructureScript, setStructureScriptPath } from './structure-script-fixture';
import { saveStructureBatchReport, saveStructureReport } from './structure-report-fixture';
import { roundTripCompareProfile } from './compare-profile-file-fixture';
import { sqliteStructureBatchProfilesZh as profiles, sqliteStructureBatchZh as batch, sqliteStructureCompareZh as text } from '../../src/renderer/locales/sqliteStructureCompare.zh-CN';
import { sqliteTableBrowseZh as filters } from '../../src/renderer/locales/sqliteTableBrowse.zh-CN';
import { sqliteObjectsZh } from '../../src/renderer/locales/sqliteObjects.zh-CN';
import { structureDifferenceSearchZh as searchText } from '../../src/renderer/locales/structureDifferenceSearch.zh-CN';
import { structureScriptExportZh } from '../../src/shared/structureScriptExport';
import { sqliteTableRebuildMessages as rebuild } from '../../src/shared/sqliteTableRebuild';
import { sqliteColumnsMessages as columnMessages } from '../../src/shared/sqliteColumns';
import { structureSyncReceiptZh as receiptText } from '../../src/shared/structureSyncReceipt';
import { dataCompareBatchZh as dataText } from '../../src/renderer/locales/dataCompareBatch.zh-CN';
import { zh } from '../../src/renderer/locales/zh-CN';

test.use({ trace: 'off', screenshot: 'off', video: 'off', preserveOnUnconfirmedExit: true });
test.skip(process.env.DBARK_SQLITE_STRUCTURE_COMPARE_NATIVE_TEST !== '1', '需要显式启用离线 SQLite 结构比较专项');

/** 只返回本例的两份独占文件，正常执行文件授权、保存连接和结构比较入口。 */
async function openBatchFromFiles(sourcePath: string, targetPath: string, sourceReadOnly = true) {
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
    for (const [id, readOnly] of [['batch-source', sourceReadOnly], ['batch-target', false]] as const) {
      const file = await window.dbark.invoke('files.choose', { purpose: 'sqlite-database', sqliteConnectionId: id });
      if (!file) throw Error('本例文件未获授权');
      await window.dbark.invoke('connections.save', { id, name: id, dialect: 'sqlite', group: '', color: '#123456',
        sqlite: { fileToken: file.token, readOnly, busyTimeoutMs: 1000 } });
    }
  }, sourceReadOnly);
  await page.reload();
  await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: text.title, exact: true })).click();
  await page.getByRole('dialog', { name: text.title, exact: true }).getByRole('button', { name: batch.open, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: batch.title, exact: true });
  await dialog.getByLabel(text.source + text.connection, { exact: true }).selectOption('batch-source');
  await dialog.getByLabel(text.target + text.connection, { exact: true }).selectOption('batch-target');
  await dialog.getByRole('button', { name: batch.read, exact: true }).click();
  return dialog;
}

/** 经实际筛选编辑器配置整数条件，保留超出 JavaScript 安全整数范围的原值。 */
async function filterMissingTable(dialog: Locator, table: string, operator: 'eq' | 'gt', value: string, preview: Locator) {
  await dialog.getByLabel(batch.copyDataScope(table), { exact: true }).selectOption('filtered');
  await expect(preview).toBeDisabled();
  const title = batch.copyDataFilter(table);
  await dialog.getByText(title, { exact: true }).click();
  const group = dialog.getByRole('group', { name: title, exact: true });
  await group.getByRole('button', { name: filters.addFilter, exact: true }).click();
  await group.getByLabel(filters.filterColumn(1), { exact: true }).selectOption('id');
  await group.getByLabel(filters.filterOperator(1), { exact: true }).selectOption(operator);
  await group.getByLabel(filters.filterKind(1), { exact: true }).selectOption('integer');
  await group.getByLabel(filters.filterValue(1), { exact: true }).fill(value);
  await expect(preview).toBeEnabled();
}

test('SQLite 单表和多表同步字段顺序，保留存量数据与整批回滚', async ({}, info) => {
  if (process.env.DBARK_INTEGRATION_ENABLED !== '0' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL)
    throw Error('只允许离线 SQLite 源码验收');
  const sourcePath = join(realpathSync(dataDir), '字段顺序来源.sqlite'), targetPath = join(realpathSync(dataDir), '字段顺序目标.sqlite');
  const source = new DatabaseSync(sourcePath), target = new DatabaseSync(targetPath);
  try {
    source.exec(`CREATE TABLE single(note TEXT, id INTEGER PRIMARY KEY, added TEXT NOT NULL DEFAULT '新增', payload BLOB, stamp INTEGER AS (length(note)) STORED);
      CREATE TABLE alpha(note TEXT, computed INTEGER AS (length(note)) STORED, id INTEGER PRIMARY KEY);
      CREATE TABLE beta(exact REAL, id INTEGER PRIMARY KEY, raw BLOB, FOREIGN KEY(id) REFERENCES alpha(id)) WITHOUT ROWID;`);
    target.exec(`CREATE TABLE single(id INTEGER PRIMARY KEY AUTOINCREMENT, local TEXT, payload BLOB, note TEXT, stamp INTEGER AS (length(note)) STORED);
      INSERT INTO single(id,local,payload,note) VALUES(9007199254740993,'保留',X'00FF80','原值');
      UPDATE sqlite_sequence SET seq=9007199254741000 WHERE name='single';
      CREATE INDEX single_note ON single(note);
      CREATE VIEW single_view AS SELECT id,note FROM single;
      CREATE TABLE alpha(id INTEGER PRIMARY KEY, local TEXT, note TEXT, unused TEXT);
      INSERT INTO alpha VALUES(7,'本地','目标文本','选择删除');
      CREATE INDEX alpha_note ON alpha(note);
      CREATE TABLE beta(id INTEGER PRIMARY KEY, raw BLOB, exact INTEGER, FOREIGN KEY(id) REFERENCES alpha(id)) WITHOUT ROWID;
      INSERT INTO beta VALUES(7,X'80FF00',9007199254740993);`);
  } finally { source.close(); target.close(); }
  const sourceBytes = readFileSync(sourcePath);
  const read = (plan: (db: DatabaseSync) => void) => {
    const db = new DatabaseSync(targetPath, { readOnly: true });
    try { plan(db); } finally { db.close(); }
  };
  const names = (db: DatabaseSync, table: string) => db.prepare('SELECT name FROM pragma_table_xinfo(?) ORDER BY cid').all(table).map(row => row.name);
  try {
    const overview = await openBatchFromFiles(sourcePath, targetPath);
    const row = (table: string) => overview.getByRole('row').filter({ has: page.getByRole('checkbox', { name: batch.select(table), exact: true }) });
    await row('single').getByRole('button', { name: batch.detail, exact: true }).click();
    const single = page.getByRole('dialog', { name: text.title, exact: true });
    await single.getByLabel(text.scope, { exact: true }).selectOption('columns');
    await single.getByRole('button', { name: text.compare, exact: true }).click();
    const targetBeforeReport = readFileSync(targetPath);
    const report = await saveStructureReport(single, info, true);
    expect(report).toMatchObject({ engine: 'sqlite', scope: 'columns',
      source: { connection: 'batch-source', database: 'main', table: 'single' },
      target: { connection: 'batch-target', database: 'main', table: 'single' } });
    expect(report.differences).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'added', status: 'added', source: { definition: expect.stringContaining('新增') } }),
      expect.objectContaining({ name: 'local', status: 'removed' }),
    ]));
    expect(report.tableDefinitions?.target.tableSql).toContain('AUTOINCREMENT');
    expect(readFileSync(targetPath)).toEqual(targetBeforeReport);
    await single.getByRole('checkbox', { name: text.selectColumn('added'), exact: true }).check();
    await single.getByRole('checkbox', { name: text.alignColumnOrder, exact: true }).check();
    await expect(single.getByLabel(text.plannedColumnOrder, { exact: true })).toHaveText('note → local → id → added → payload → stamp');
    await single.getByRole('button', { name: text.previewColumns, exact: true }).click();
    await expect(single.getByText(/实际列顺序改变会影响 SELECT \*/)).toBeVisible();
    read(db => expect(names(db, 'single')).toEqual(['id', 'local', 'payload', 'note', 'stamp']));
    await single.getByLabel(text.confirmation, { exact: true }).fill('main.single');
    await single.getByRole('button', { name: text.applyColumns, exact: true }).click();
    await expect(single.getByText(rebuild.committed, { exact: true })).toBeVisible();
    const committed = await page.evaluate(async () => (await window.dbark.invoke('tasks.list', {}))
      .find(task => task.kind === 'sqlite.tableRebuild.apply'));
    expect(committed).toMatchObject({ status: 'completed', sqliteTableRebuild: { commitAcknowledged: true },
      structureSyncReceipt: { mode: 'single', outcome: 'verified',
        target: { dialect: 'sqlite', connection: 'batch-target', database: 'main', table: 'single' },
        tables: [{ table: 'single', stage: 'verified', source: { connection: 'batch-source', table: 'single' } }] } });
    read(db => {
      expect(names(db, 'single')).toEqual(['note', 'local', 'id', 'added', 'payload', 'stamp']);
      expect(db.prepare('SELECT CAST(id AS TEXT) AS id,local,note,added,hex(payload) AS raw,stamp FROM single').get())
        .toEqual({ id: '9007199254740993', local: '保留', note: '原值', added: '新增', raw: '00FF80', stamp: 2 });
      expect(db.prepare("SELECT CAST(seq AS TEXT) AS seq FROM sqlite_sequence WHERE name='single'").get()).toEqual({ seq: '9007199254741000' });
      expect(db.prepare('SELECT note FROM single_view').get()).toEqual({ note: '原值' });
    });
    await single.getByRole('button', { name: batch.back, exact: true }).click();
    for (const table of ['alpha', 'beta']) await row(table).getByRole('checkbox', { name: batch.select(table), exact: true }).check();
    await overview.getByRole('button', { name: batch.compare, exact: true }).click();
    for (const table of ['alpha', 'beta']) {
      await row(table).getByText(batch.columnChanges, { exact: true }).click();
      await row(table).getByRole('checkbox', { name: batch.alignColumnOrder(table), exact: true }).check();
    }
    const batchTargetBytes = readFileSync(targetPath);
    const batchReport = await saveStructureBatchReport(overview, info);
    expect(batchReport.comparisons).toMatchObject([
      { status: 'compared', report: { source: { table: 'alpha' }, target: { table: 'alpha' },
        columnOrder: { source: ['note', 'computed', 'id'], target: ['id', 'local', 'note', 'unused'] }, tableDefinitionTextDiffers: true } },
      { status: 'compared', report: { source: { table: 'beta' },
        differences: expect.arrayContaining([expect.objectContaining({ category: 'columns', name: 'exact', status: 'changed' })]) } },
    ]);
    expect(readFileSync(targetPath)).toEqual(batchTargetBytes);
    for (const field of ['computed', 'unused'])
      await row('alpha').getByRole('checkbox', { name: batch.selectColumn('alpha', field), exact: true }).check();
    const exact = row('beta').getByRole('checkbox', { name: batch.selectColumn('beta', 'exact'), exact: true });
    await exact.check();
    await expect(row('alpha').getByLabel(text.plannedColumnOrder)).toHaveText('note → local → computed → id');
    await expect(row('beta').getByLabel(text.plannedColumnOrder)).toHaveText('exact → id → raw');
    const confirm = async () => {
      await overview.getByRole('button', { name: batch.previewColumns, exact: true }).click();
      const field = overview.getByLabel(batch.columnConfirmation, { exact: true });
      await expect(field).toBeVisible();
      await field.fill('删除 main');
      await overview.getByRole('button', { name: batch.applyColumns, exact: true }).click();
    };
    const before = readFileSync(targetPath);
    await confirm();
    await expect(overview.getByText(/已确认.*回滚/)).toBeVisible();
    expect(readFileSync(targetPath)).toEqual(before);
    await expect(overview.getByRole('button', { name: dataText.openFromStructure, exact: true })).toHaveCount(0);
    const rolledBack = await page.evaluate(async () => (await window.dbark.invoke('tasks.list', {}))
      .find(task => task.sqliteTableRebuild?.phase === 'rolled-back'));
    expect(rolledBack).toMatchObject({ sqliteTableRebuild: { tables: ['alpha', 'beta'], verifiedRows: '1', rollbackAcknowledged: true },
      structureSyncReceipt: { outcome: 'rolled-back', tables: [
        { table: 'alpha', stage: 'rolled-back', verified: 0 }, { table: 'beta', stage: 'rolled-back', verified: 0 },
      ] } });

    await exact.uncheck();
    await confirm();
    await expect(overview.getByText(rebuild.committed, { exact: true })).toBeVisible();
    read(db => {
      expect(names(db, 'alpha')).toEqual(['note', 'local', 'computed', 'id']);
      expect(names(db, 'beta')).toEqual(['exact', 'id', 'raw']);
      expect(db.prepare('SELECT * FROM alpha').get()).toEqual({ id: 7, local: '本地', note: '目标文本', computed: 4 });
      expect(db.prepare('SELECT CAST(exact AS TEXT) AS exact,hex(raw) AS raw FROM beta').get()).toEqual({ exact: '9007199254740993', raw: '80FF00' });
      expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
      expect(db.prepare("SELECT name FROM pragma_index_info('alpha_note')").get()).toEqual({ name: 'note' });
    });
    await overview.getByRole('button', { name: dataText.openFromStructure, exact: true }).click();
    const data = page.getByRole('dialog', { name: dataText.title, exact: true });
    const results = data.getByRole('table', { name: dataText.result, exact: true });
    await expect(results.getByRole('row')).toHaveCount(3);
    await expect(results.getByRole('cell', { name: 'single', exact: true })).toHaveCount(0);
    await data.getByRole('button', { name: dataText.run, exact: true }).click();
    await expect(results.getByRole('row').filter({ has: page.getByRole('cell', { name: 'beta', exact: true }) }))
      .toContainText(dataText.rightOnly + ' 1');
    await data.getByRole('button', { name: dataText.returnToStructure, exact: true }).click();
    await expect(overview.getByText(rebuild.committed, { exact: true })).toBeVisible();
    expect(readFileSync(sourcePath)).toEqual(sourceBytes);
    expect(pageErrors).toEqual([]);
    await overview.getByRole('button', { name: text.close, exact: true }).click();
    await confirmOwnedDesktopExit(info);
    const taskPage = (await restartOwnedDesktop(info)).page;
    const durable = await taskPage.evaluate(() => window.dbark.invoke('tasks.list', {}));
    for (const task of [committed, rolledBack])
      expect(durable.find(item => item.id === task?.id)?.structureSyncReceipt).toEqual(task?.structureSyncReceipt);
    await (await navigationMenuItem(taskPage.locator('.navigation-toolbar'), { name: zh.common.taskCenter, exact: true })).click();
    const center = taskPage.getByRole('dialog', { name: zh.common.taskCenter, exact: true });
    const entry = center.locator('article').filter({ hasText: receiptText['rolled-back'] });
    await entry.getByText(receiptText.detail, { exact: true }).click();
    await expect(entry.getByRole('row', { name: /alpha/ })).toContainText(receiptText.stages['rolled-back']);
    await expect(entry.getByRole('columnheader', { name: receiptText.changes, exact: true })).toHaveCount(0);
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  }
});

test('SQLite 异名表的 CHECK 按目标限定名同步并复比', async ({}, info) => {
  if (process.env.DBARK_INTEGRATION_ENABLED !== '0' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL)
    throw Error('只允许离线 SQLite 源码验收');
  const sourcePath = join(realpathSync(dataDir), '限定检查来源.sqlite'), targetPath = join(realpathSync(dataDir), '限定检查目标.sqlite');
  const source = new DatabaseSync(sourcePath), target = new DatabaseSync(targetPath);
  try {
    source.exec(`CREATE TABLE inventory_src(id INTEGER PRIMARY KEY, qty INTEGER, priority INTEGER DEFAULT 1,
      CONSTRAINT check_available CHECK (main.inventory_src /*绑定注释*/ .qty >= 0
        AND inventory_src.'priority' > 0 AND 'inventory_src.qty' <> ''));`);
    target.exec('CREATE TABLE inventory_target(id INTEGER PRIMARY KEY, QTY INTEGER); INSERT INTO inventory_target VALUES (1,-1);');
  } finally { source.close(); target.close(); }
  const sourceBytes = readFileSync(sourcePath), targetBytes = readFileSync(targetPath);
  try {
    const dialog = await openBatchFromFiles(sourcePath, targetPath);
    const selectName = batch.select('inventory_src');
    const selection = dialog.getByRole('checkbox', { name: selectName, exact: true });
    const row = dialog.getByRole('row').filter({ has: page.getByRole('checkbox', { name: selectName, exact: true }) });
    await row.getByRole('button', { name: batch.pair('inventory_src'), exact: true }).click();
    await row.getByLabel(batch.targetChoice, { exact: true }).selectOption('inventory_target');
    await selection.check();
    const compare = dialog.getByRole('button', { name: batch.compare, exact: true });
    await compare.click();
    await row.getByText(batch.checkChanges, { exact: true }).click();
    await row.getByRole('checkbox', { name: batch.selectCheck('inventory_src', 'check_available'), exact: true }).check();
    const preview = dialog.getByRole('button', { name: batch.previewColumns, exact: true });
    await expect(preview).toBeDisabled();
    await row.getByText(batch.columnChanges, { exact: true }).click();
    await row.getByRole('checkbox', { name: batch.selectColumn('inventory_src', 'priority'), exact: true }).check();
    const qualifier = 'main."inventory_target" /*绑定注释*/ ."QTY"';
    const apply = async () => {
      await preview.click();
      const sql = dialog.locator('.pg-create-sql');
      await expect(sql).toContainText(qualifier);
      await expect(sql).toContainText("'inventory_src.qty'");
      const confirmation = dialog.getByLabel(batch.columnConfirmation, { exact: true });
      await expect(confirmation).toHaveAttribute('placeholder', 'main.inventory_target');
      await confirmation.fill('main.inventory_target');
      await dialog.getByRole('button', { name: batch.applyColumns, exact: true }).click();
    };
    await apply();
    await expect(dialog.getByText(/已确认整批回滚/)).toBeVisible();
    expect(readFileSync(targetPath)).toEqual(targetBytes);

    const repair = new DatabaseSync(targetPath);
    try { repair.exec('UPDATE inventory_target SET QTY=2 WHERE id=1'); } finally { repair.close(); }
    await apply();
    await expect(dialog.getByText(rebuild.committed, { exact: true })).toBeVisible();
    const db = new DatabaseSync(targetPath);
    try {
      expect(db.prepare("SELECT sql FROM sqlite_schema WHERE name='inventory_target'").get()?.sql).toContain(qualifier);
      expect(db.prepare('SELECT * FROM inventory_target').get()).toEqual({ id: 1, QTY: 2, priority: 1 });
      expect(() => db.exec('UPDATE inventory_target SET QTY=-1 WHERE id=1')).toThrow(/CHECK constraint failed/);
      expect(() => db.exec('UPDATE inventory_target SET priority=0 WHERE id=1')).toThrow(/CHECK constraint failed/);
    } finally { db.close(); }
    await selection.check();
    await compare.click();
    await expect(row.getByText(batch.different, { exact: true })).toBeVisible();
    await expect(row.getByText(batch.checkChanges, { exact: true })).toHaveCount(0);
    await row.getByRole('button', { name: batch.detail, exact: true }).click();
    const single = page.getByRole('dialog', { name: text.title, exact: true });
    await single.getByLabel(text.scope, { exact: true }).selectOption('checks');
    await single.getByRole('button', { name: text.compare, exact: true }).click();
    await expect(single.getByText(text.checksSame, { exact: true })).toBeVisible();
    expect(readFileSync(sourcePath)).toEqual(sourceBytes);
    expect(pageErrors).toEqual([]);
    await single.getByRole('button', { name: text.close, exact: true }).click();
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  }
});

test('SQLite 同步普通列排序规则，索引与存量唯一性按最终规则核对', async ({}, info) => {
  if (process.env.DBARK_INTEGRATION_ENABLED !== '0' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL)
    throw Error('只允许离线 SQLite 源码验收');
  const sourcePath = join(realpathSync(dataDir), '字段排序规则来源.sqlite'), targetPath = join(realpathSync(dataDir), '字段排序规则目标.sqlite');
  const source = new DatabaseSync(sourcePath), target = new DatabaseSync(targetPath);
  const indexes = 'CREATE INDEX by_code ON inventory((code)); CREATE INDEX by_binary ON inventory(code COLLATE BINARY);';
  try {
    source.exec('CREATE TABLE inventory(id INTEGER PRIMARY KEY, code TEXT COLLATE NOCASE CONSTRAINT uq UNIQUE, note TEXT NOT NULL COLLATE RTRIM);' + indexes);
    target.exec('CREATE TABLE inventory(id INTEGER PRIMARY KEY, code TEXT CONSTRAINT uq UNIQUE, note TEXT);' + indexes);
    target.exec("INSERT INTO inventory VALUES(1,'Alpha','文本 '),(2,'alpha','保留')");
    source.exec("CREATE TABLE display_label(id INTEGER PRIMARY KEY, label TEXT DEFAULT 'x', amount REAL DEFAULT '0.5')");
    target.exec("CREATE TABLE display_label(id INTEGER PRIMARY KEY, old_label TEXT COLLATE RTRIM DEFAULT 'x', old_amount TEXT DEFAULT '0.5'); INSERT INTO display_label VALUES(1,'x ','0.5');");
  } finally { source.close(); target.close(); }
  const sourceBytes = readFileSync(sourcePath), targetBytes = readFileSync(targetPath);
  try {
    const dialog = await openBatchFromFiles(sourcePath, targetPath);
    const selectName = batch.select('inventory');
    const selection = dialog.getByRole('checkbox', { name: selectName, exact: true });
    const row = dialog.getByRole('row').filter({ has: page.getByRole('checkbox', { name: selectName, exact: true }) });
    await selection.check();
    const compare = dialog.getByRole('button', { name: batch.compare, exact: true });
    await compare.click();
    await row.getByText(batch.columnChanges, { exact: true }).click();
    for (const field of ['code', 'note']) await row.getByRole('checkbox', {
      name: batch.selectColumn('inventory', field), exact: true,
    }).check();
    const apply = async () => {
      await dialog.getByRole('button', { name: batch.previewColumns, exact: true }).click();
      const sql = dialog.locator('.pg-create-sql');
      await expect(sql).toContainText('COLLATE "NOCASE"');
      await expect(sql).toContainText('COLLATE "RTRIM"');
      await dialog.getByLabel(batch.columnConfirmation, { exact: true }).fill('main.inventory');
      await dialog.getByRole('button', { name: batch.applyColumns, exact: true }).click();
    };
    await apply();
    await expect(dialog.getByText(rebuild.rolledBack, { exact: true })).toBeVisible();
    expect(readFileSync(targetPath)).toEqual(targetBytes);
    const repair = new DatabaseSync(targetPath);
    try { repair.exec("UPDATE inventory SET code='Beta' WHERE id=2"); } finally { repair.close(); }
    await apply();
    await expect(dialog.getByText(rebuild.committed, { exact: true })).toBeVisible();
    const db = new DatabaseSync(targetPath);
    try {
      expect(db.prepare("SELECT id,code,note FROM inventory WHERE code='ALPHA' AND note='文本'").all())
        .toEqual([{ id: 1, code: 'Alpha', note: '文本 ' }]);
      const key = db.prepare('SELECT coll FROM pragma_index_xinfo(?) WHERE "key"=1');
      expect(key.get('by_code')).toEqual({ coll: 'NOCASE' });
      expect(key.get('by_binary')).toEqual({ coll: 'BINARY' });
      expect(() => db.exec("INSERT INTO inventory VALUES(3,'aLpHa','新行')")).toThrow(/UNIQUE constraint failed/);
      expect(() => db.exec("INSERT INTO inventory VALUES(3,'Gamma',NULL)")).toThrow(/NOT NULL constraint failed/);
    } finally { db.close(); }
    await selection.check();
    await compare.click();
    await expect(row.getByText(batch.different, { exact: true })).toBeVisible();
    await expect(row.getByText(batch.columnChanges, { exact: true })).toHaveCount(0);
    await expect(row.getByText(batch.indexChanges, { exact: true })).toHaveCount(0);
    const displayRow = dialog.getByRole('row').filter({ has: page.getByRole('checkbox', { name: batch.select('display_label'), exact: true }) });
    await displayRow.getByRole('button', { name: batch.detail, exact: true }).click();
    const single = page.getByRole('dialog', { name: text.title, exact: true });
    await single.getByLabel(text.scope, { exact: true }).selectOption('columns');
    await single.getByRole('button', { name: text.compare, exact: true }).click();
    for (const [name, old, attribute] of [['label', 'old_label', 'collation'], ['amount', 'old_amount', 'declaredType']] as const) {
      await single.getByRole('button', { name: text.openColumnPair(name), exact: true }).click();
      await single.getByLabel(text.pairColumn(name), { exact: true }).selectOption(old);
      await single.getByRole('checkbox', { name: text.selectColumn(name), exact: true }).check();
      await single.getByRole('checkbox', { name: text.pairedAttributeName(attribute, name), exact: true }).check();
    }
    await single.getByRole('button', { name: text.previewColumns, exact: true }).click();
    await expect(single.locator('.pg-create-sql')).toContainText('COLLATE "BINARY"');
    await expect(single.locator('.pg-create-sql')).toContainText(/old_amount\s+"REAL"\s+DEFAULT '0\.5'/);
    await single.getByLabel(text.confirmation, { exact: true }).fill('main.display_label');
    await single.getByRole('button', { name: text.applyColumns, exact: true }).click();
    await expect(single.getByText(rebuild.committed, { exact: true })).toBeVisible();
    const readback = new DatabaseSync(targetPath, { readOnly: true });
    try {
      expect(readback.prepare("SELECT label, label='x' AS matches FROM display_label").get())
        .toEqual({ label: 'x ', matches: 0 });
      expect(readback.prepare('SELECT amount, typeof(amount) AS storage FROM display_label').get()).toEqual({ amount: 0.5, storage: 'real' });
    } finally { readback.close(); }
    await single.getByRole('button', { name: text.compare, exact: true }).click();
    await expect(single.getByText(text.columnsSame, { exact: true })).toBeVisible();
    expect(readFileSync(sourcePath)).toEqual(sourceBytes);
    expect(pageErrors).toEqual([]);
    await single.getByRole('button', { name: text.close, exact: true }).click();
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  }
});

test('SQLite 结构比较手动配对异名字段，原位重命名并保留依赖', async ({}, info) => {
  if (process.env.DBARK_INTEGRATION_ENABLED !== '0' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL)
    throw Error('只允许离线 SQLite 源码验收');
  const sourcePath = join(realpathSync(dataDir), '字段配对来源.sqlite'), targetPath = join(realpathSync(dataDir), '字段配对目标.sqlite');
  const source = new DatabaseSync(sourcePath), target = new DatabaseSync(targetPath);
  try {
    source.exec("CREATE TABLE inventory(id INTEGER PRIMARY KEY, sku TEXT UNIQUE, title TEXT NOT NULL DEFAULT '来源默认值', added TEXT DEFAULT '新增');");
    target.exec(`CREATE TABLE inventory(id INTEGER PRIMARY KEY, code TEXT UNIQUE, label TEXT DEFAULT '标题默认值', retired BLOB);
      CREATE INDEX inventory_lookup ON inventory(code,label);
      CREATE VIEW inventory_read AS SELECT code AS current_code,label AS current_label FROM inventory;
      CREATE TABLE label_lookup(title TEXT);
      CREATE VIEW inventory_ambiguous AS SELECT label FROM inventory CROSS JOIN label_lookup;
      CREATE TABLE child(ref TEXT REFERENCES inventory(code));
      CREATE TABLE audit(code TEXT, label TEXT);
      CREATE TRIGGER inventory_audit AFTER UPDATE OF label ON inventory
        BEGIN INSERT INTO audit VALUES(NEW.code,NEW.label); END;
      INSERT INTO inventory VALUES(9007199254740993,'商品一','原标题',X'00FF80');
      INSERT INTO child VALUES('商品一');`);
  } finally { source.close(); target.close(); }
  const targetBytes = readFileSync(targetPath);
  try {
    const overview = await openBatchFromFiles(sourcePath, targetPath);
    const row = overview.getByRole('row').filter({ has: page.getByRole('checkbox', { name: batch.select('inventory'), exact: true }) });
    await row.getByRole('button', { name: batch.detail, exact: true }).click();
    const single = page.getByRole('dialog', { name: text.title, exact: true });
    await single.getByLabel(text.scope, { exact: true }).selectOption('columns');
    const compare = single.getByRole('button', { name: text.compare, exact: true });
    const preview = single.getByRole('button', { name: text.previewColumns, exact: true });
    const field = (name: string) => single.getByRole('checkbox', { name: text.selectColumn(name), exact: true });
    const pair = async (name: string) => {
      const button = single.getByRole('button', { name: text.openColumnPair(name), exact: true });
      if (await button.getAttribute('aria-expanded') !== 'true') await button.click();
      return single.getByLabel(text.pairColumn(name), { exact: true });
    };
    const pickRenames = async () => {
      await (await pair('title')).selectOption('label');
      await (await pair('sku')).selectOption('code');
      await field('title').check();
      await field('sku').check();
    };
    await compare.click();
    await field('title').check();
    await field('label').check();
    await (await pair('title')).selectOption('label');
    await expect(field('title')).not.toBeChecked();
    await expect(field('label')).toHaveCount(0);
    await expect((await pair('sku')).locator('option[value="label"]')).toBeDisabled();
    await expect(single.getByLabel(text.pairColumn('title'), { exact: true })).toHaveCount(0);
    await pickRenames();
    await field('retired').check();
    await expect(preview).toBeDisabled();
    await expect(single.getByText(text.renameColumnConflict, { exact: true })).toBeVisible();
    await field('retired').uncheck();

    // 来源在第一次比较之后改变，旧配对应在申请预览之前失效。
    const changed = new DatabaseSync(sourcePath);
    try { changed.exec('ALTER TABLE inventory RENAME COLUMN sku TO interim_code'); } finally { changed.close(); }
    await preview.click();
    await expect(single.getByText(text.sourceChanged, { exact: true })).toBeVisible();
    expect(readFileSync(targetPath)).toEqual(targetBytes);
    const restored = new DatabaseSync(sourcePath);
    try { restored.exec('ALTER TABLE inventory RENAME COLUMN interim_code TO sku'); } finally { restored.close(); }
    const sourceBytes = readFileSync(sourcePath);
    const reviewRenames = async (syncNullable = false) => {
      await compare.click();
      await pickRenames();
      await field('added').check();
      const nullable = single.getByRole('checkbox', { name: text.pairedAttributeName('nullable', 'title'), exact: true });
      await expect(nullable).not.toBeChecked();
      if (syncNullable) await nullable.check();
      await preview.click();
      const sql = single.locator('.pg-create-sql');
      await expect(sql).toContainText('RENAME COLUMN "code" TO "sku"');
      await expect(sql).toContainText('RENAME COLUMN "label" TO "title"');
      await expect(sql).toContainText('ADD COLUMN "added"');
      if (syncNullable) await expect(sql).toContainText('RENAME COLUMN "label" TO "title";\n\nALTER TABLE main."inventory" ALTER COLUMN "title" SET NOT NULL');
      else await expect(sql).not.toContainText('SET NOT NULL');
    };
    const apply = async () => {
      await single.getByLabel(text.confirmation, { exact: true }).fill('main.inventory');
      await single.getByRole('button', { name: text.applyColumns, exact: true }).click();
    };
    await reviewRenames();
    expect(readFileSync(targetPath)).toEqual(targetBytes);
    await apply();
    await expect(single.getByText(columnMessages.rolledBack, { exact: true })).toBeVisible();
    await expect.poll(() => page.evaluate(async () => (await window.dbark.invoke('tasks.list', {}))
      .find(task => task.sqliteColumns?.phase === 'rolled-back')?.sqliteColumns)).toMatchObject({
      requestedStatements: 3, completedStatements: 1, rollbackAcknowledged: true,
    });
    expect(readFileSync(targetPath)).toEqual(targetBytes);
    const repair = new DatabaseSync(targetPath);
    try {
      repair.exec('DROP VIEW inventory_ambiguous; CREATE VIEW inventory_ambiguous AS SELECT inventory.label FROM inventory CROSS JOIN label_lookup;');
      repair.exec("INSERT INTO inventory(id,code,label) VALUES(2,'空标题',NULL)");
    } finally { repair.close(); }
    const beforeNullFailure = readFileSync(targetPath);
    await reviewRenames(true);
    await apply();
    await expect(single.getByText('SQLite原生字段约束拒绝本批修改，原整批事务已确认回滚。', { exact: true })).toBeVisible();
    await expect.poll(() => page.evaluate(async () => (await window.dbark.invoke('tasks.list', {}))
      .find(task => task.sqliteColumns?.requestedStatements === 4 && task.sqliteColumns.phase === 'rolled-back')?.sqliteColumns))
      .toMatchObject({ completedStatements: 2, rollbackAcknowledged: true });
    expect(readFileSync(targetPath)).toEqual(beforeNullFailure);
    const removeNull = new DatabaseSync(targetPath);
    try { removeNull.exec('DELETE FROM inventory WHERE id=2'); } finally { removeNull.close(); }
    await reviewRenames(true);
    const nullable = single.getByRole('checkbox', { name: text.pairedAttributeName('nullable', 'title'), exact: true });
    await nullable.uncheck();
    await expect(single.locator('.pg-create-sql')).toHaveCount(0);
    await nullable.check();
    await single.getByRole('checkbox', { name: text.pairedAttributeName('default', 'title'), exact: true }).check();
    await preview.click();
    await expect(single.locator('.pg-create-sql')).toContainText("DEFAULT '来源默认值'");
    await expect(single.locator('.pg-create-sql')).toContainText('RENAME COLUMN "label" TO "title"');
    await apply();
    await expect(single.getByText(rebuild.committed, { exact: true })).toBeVisible();
    const db = new DatabaseSync(targetPath);
    try {
      expect(db.prepare('SELECT CAST(id AS TEXT) AS id,sku,title,hex(retired) AS raw,added FROM inventory INDEXED BY inventory_lookup').all())
        .toEqual([{ id: '9007199254740993', sku: '商品一', title: '原标题', raw: '00FF80', added: '新增' }]);
      expect(db.prepare('SELECT * FROM inventory_read').get()).toEqual({ current_code: '商品一', current_label: '原标题' });
      expect(db.prepare("SELECT \"notnull\" AS required,dflt_value AS defaultSql FROM pragma_table_xinfo('inventory') WHERE name='title'").get())
        .toEqual({ required: 1, defaultSql: "'来源默认值'" });
      expect(() => db.exec("INSERT INTO inventory(id,sku,title) VALUES(2,'拒绝空标题',NULL)")).toThrow(/NOT NULL constraint failed/);
      expect(db.prepare("SELECT \"to\" FROM pragma_foreign_key_list('child')").get()).toEqual({ to: 'sku' });
      expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
      expect(db.prepare('SELECT COUNT(*) AS count FROM audit').get()).toEqual({ count: 0 });
      db.exec("UPDATE inventory SET title='新标题' WHERE sku='商品一'");
      expect(db.prepare('SELECT * FROM audit').get()).toEqual({ code: '商品一', label: '新标题' });
    } finally { db.close(); }
    await compare.click();
    await expect(field('retired')).toBeVisible();
    for (const name of ['sku', 'title', 'code', 'label', 'added']) await expect(field(name)).toHaveCount(0);
    expect(readFileSync(sourcePath)).toEqual(sourceBytes);
    expect(pageErrors).toEqual([]);
    await single.getByRole('button', { name: text.close, exact: true }).click();
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  }
});

test('SQLite 多表异名字段配对同批修改外键两端，依赖歧义时回滚', async ({}, info) => {
  if (process.env.DBARK_INTEGRATION_ENABLED !== '0' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL)
    throw Error('只允许离线 SQLite 源码验收');
  const sourcePath = join(realpathSync(dataDir), '多表字段配对来源.sqlite');
  const targetPath = join(realpathSync(dataDir), '多表字段配对目标.sqlite');
  const source = new DatabaseSync(sourcePath), target = new DatabaseSync(targetPath);
  try {
    source.exec(`CREATE TABLE a_parent(id INTEGER PRIMARY KEY, sku TEXT UNIQUE, memo TEXT DEFAULT '保留');
      CREATE TABLE z_child(id INTEGER PRIMARY KEY, parent_sku TEXT REFERENCES a_parent(sku), tag TEXT DEFAULT '原标记');`);
    target.exec(`CREATE TABLE a_parent(id INTEGER PRIMARY KEY, code TEXT UNIQUE);
      CREATE TABLE z_child(id INTEGER PRIMARY KEY, ref TEXT REFERENCES a_parent(code), marker TEXT NOT NULL DEFAULT '原标记');
      CREATE INDEX child_ref ON z_child(ref);
      CREATE TABLE lookup(parent_sku TEXT); INSERT INTO lookup VALUES('用于联接');
      CREATE VIEW child_lookup AS SELECT ref AS linked FROM z_child CROSS JOIN lookup;
      INSERT INTO a_parent VALUES(9007199254740993,'精确值'); INSERT INTO z_child(id,ref) VALUES(1,'精确值');`);
  } finally { source.close(); target.close(); }
  const sourceBytes = readFileSync(sourcePath), targetBytes = readFileSync(targetPath);
  try {
    const dialog = await openBatchFromFiles(sourcePath, targetPath);
    const selected = (name: string) => dialog.getByRole('checkbox', { name: batch.select(name), exact: true });
    const row = (name: string) => dialog.getByRole('row').filter({ has: page.getByRole('checkbox', { name: batch.select(name), exact: true }) });
    const field = (name: string, column: string) => row(name).getByRole('checkbox', { name: batch.selectColumn(name, column), exact: true });
    const compare = dialog.getByRole('button', { name: batch.compare, exact: true });
    const preview = dialog.getByRole('button', { name: batch.previewColumns, exact: true });
    await selected('a_parent').check();
    await selected('z_child').check();
    await compare.click();
    for (const [table, column, original] of [['a_parent', 'sku', 'code'], ['z_child', 'parent_sku', 'ref']]) {
      await row(table).getByText(batch.columnChanges, { exact: true }).click();
      await row(table).getByRole('button', { name: batch.openColumnPair(table, column), exact: true }).click();
      await row(table).getByLabel(batch.pairColumn(table, column), { exact: true }).selectOption(original);
      await expect(field(table, original)).toHaveCount(0);
      await field(table, column).check();
    }
    await row('z_child').getByRole('button', { name: batch.openColumnPair('z_child', 'tag'), exact: true }).click();
    await row('z_child').getByLabel(batch.pairColumn('z_child', 'tag'), { exact: true }).selectOption('marker');
    await field('z_child', 'tag').check();
    const nullable = row('z_child').getByRole('checkbox', { name: text.pairedAttributeName('nullable', 'tag', 'z_child'), exact: true });
    await expect(nullable).not.toBeChecked();
    await nullable.check();
    await field('a_parent', 'memo').check();
    const apply = async () => {
      await preview.click();
      const sql = dialog.locator('.pg-create-sql');
      await expect(sql).toContainText('ALTER TABLE main."a_parent" RENAME COLUMN "code" TO "sku"');
      await expect(sql).toContainText('ALTER TABLE main."z_child" RENAME COLUMN "ref" TO "parent_sku"');
      await expect(sql).toContainText('ALTER TABLE main."z_child" RENAME COLUMN "marker" TO "tag";\n\nALTER TABLE main."z_child" ALTER COLUMN "tag" DROP NOT NULL');
      await expect(sql).toContainText('ADD COLUMN "memo"');
      await expect(dialog.locator('ol > li')).toHaveText(['a_parent', 'z_child']);
      const confirmation = dialog.getByLabel(batch.columnConfirmation, { exact: true });
      await expect(confirmation).toHaveAttribute('placeholder', 'main');
      await confirmation.fill('main');
      await dialog.getByRole('button', { name: batch.applyColumns, exact: true }).click();
    };
    await apply();
    await expect(dialog.getByText(columnMessages.rolledBack, { exact: true })).toBeVisible();
    await expect.poll(() => page.evaluate(async () => (await window.dbark.invoke('tasks.list', {}))
      .find(task => task.sqliteColumns?.phase === 'rolled-back')?.sqliteColumns)).toMatchObject({
      tables: ['a_parent', 'z_child'], requestedStatements: 5, completedStatements: 2, rollbackAcknowledged: true,
    });
    expect(readFileSync(targetPath)).toEqual(targetBytes);

    const repair = new DatabaseSync(targetPath);
    try {
      repair.exec('DROP VIEW child_lookup; CREATE VIEW child_lookup AS SELECT z_child.ref AS linked FROM z_child CROSS JOIN lookup;');
    } finally { repair.close(); }
    await apply();
    await expect(dialog.getByText(columnMessages.committed, { exact: true })).toBeVisible();
    const db = new DatabaseSync(targetPath);
    try {
      expect(db.prepare('SELECT CAST(id AS TEXT) AS id,sku,memo FROM a_parent').get())
        .toEqual({ id: '9007199254740993', sku: '精确值', memo: '保留' });
      expect(db.prepare('SELECT parent_sku FROM z_child INDEXED BY child_ref').get()).toEqual({ parent_sku: '精确值' });
      expect(db.prepare('SELECT linked FROM child_lookup').get()).toEqual({ linked: '精确值' });
      expect(db.prepare('SELECT "from","to" FROM pragma_foreign_key_list(\'z_child\')').get())
        .toEqual({ from: 'parent_sku', to: 'sku' });
      expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
      expect(() => db.exec("INSERT INTO z_child(id,parent_sku) VALUES(2,'未知')")).toThrow(/FOREIGN KEY constraint failed/);
      db.exec("INSERT INTO z_child VALUES(2,'精确值',NULL)");
      expect(db.prepare('SELECT tag FROM z_child ORDER BY id').all()).toEqual([{ tag: '原标记' }, { tag: null }]);
    } finally { db.close(); }
    await compare.click();
    for (const table of ['a_parent', 'z_child']) {
      await expect(row(table).getByText(batch.different, { exact: true })).toBeVisible();
      await expect(row(table).getByText(batch.columnChanges, { exact: true })).toHaveCount(0);
      await expect(row(table).getByText(batch.foreignChanges, { exact: true })).toHaveCount(0);
    }
    expect(readFileSync(sourcePath)).toEqual(sourceBytes);
    expect(pageErrors).toEqual([]);
    await dialog.getByRole('button', { name: text.close, exact: true }).click();
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  }
});

test('SQLite 多表配对异名字段与默认值重建同批核验再提交', async ({}, info) => {
  if (process.env.DBARK_INTEGRATION_ENABLED !== '0' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL)
    throw Error('只允许离线 SQLite 源码验收');
  const sourcePath = join(realpathSync(dataDir), '默认值改名来源.sqlite');
  const targetPath = join(realpathSync(dataDir), '默认值改名目标.sqlite');
  const source = new DatabaseSync(sourcePath), target = new DatabaseSync(targetPath);
  try {
    source.exec(`CREATE TABLE a_catalog(id INTEGER PRIMARY KEY, sku TEXT UNIQUE, memo TEXT DEFAULT '来源默认值');
      CREATE TABLE z_items(id INTEGER PRIMARY KEY, parent_sku TEXT REFERENCES a_catalog(sku) ON DELETE CASCADE);`);
    target.exec(`CREATE TABLE a_catalog(id INTEGER PRIMARY KEY, code TEXT UNIQUE, marker TEXT DEFAULT '目标默认值');
      CREATE TABLE z_items(id INTEGER PRIMARY KEY, ref TEXT REFERENCES a_catalog(code) ON DELETE CASCADE);
      CREATE INDEX memo_lookup ON a_catalog(marker);
      CREATE TABLE lookup(parent_sku TEXT);
      CREATE VIEW ambiguous_ref AS SELECT ref FROM z_items CROSS JOIN lookup;
      CREATE TABLE audit(memo TEXT);
      CREATE TRIGGER mark_edit AFTER UPDATE OF marker ON a_catalog BEGIN INSERT INTO audit VALUES(NEW.marker); END;
      INSERT INTO lookup VALUES('联接');
      INSERT INTO a_catalog VALUES(9007199254740993,'唯一键','原有记录');
      INSERT INTO z_items VALUES(1,'唯一键');`);
  } finally { source.close(); target.close(); }
  const originalTarget = readFileSync(targetPath), originalSource = readFileSync(sourcePath);
  try {
    const dialog = await openBatchFromFiles(sourcePath, targetPath);
    const row = (name: string) => dialog.getByRole('row').filter({ has: page.getByRole('checkbox', { name: batch.select(name), exact: true }) });
    const button = (name: string) => dialog.getByRole('button', { name, exact: true });
    for (const name of ['a_catalog', 'z_items']) await dialog.getByRole('checkbox', { name: batch.select(name), exact: true }).check();
    await button(batch.compare).click();
    for (const name of ['a_catalog', 'z_items']) await row(name).getByText(batch.columnChanges, { exact: true }).click();
    for (const [table, column, old] of [['a_catalog', 'sku', 'code'], ['a_catalog', 'memo', 'marker'], ['z_items', 'parent_sku', 'ref']]) {
      await row(table).getByRole('button', { name: batch.openColumnPair(table, column), exact: true }).click();
      await row(table).getByLabel(batch.pairColumn(table, column), { exact: true }).selectOption(old);
      await row(table).getByRole('checkbox', { name: batch.selectColumn(table, column), exact: true }).check();
    }
    const attr = row('a_catalog').getByRole('checkbox', { name: text.pairedAttributeName('default', 'memo', 'a_catalog'), exact: true });
    await expect(attr).not.toBeChecked();
    await attr.check();
    const apply = async () => {
      await button(batch.previewColumns).click();
      const sql = dialog.locator('.pg-create-sql');
      await expect(sql).toContainText("marker TEXT DEFAULT '来源默认值'");
      await expect(sql).toContainText('RENAME COLUMN "marker" TO "memo"');
      await expect(sql).toContainText('RENAME COLUMN "ref" TO "parent_sku"');
      await dialog.getByLabel(batch.columnConfirmation, { exact: true }).fill('main');
      await button(batch.applyColumns).click();
    };
    await apply();
    await expect(dialog.getByText(/字段改名未能核验目标定义及依赖/)).toBeVisible();
    expect(readFileSync(targetPath)).toEqual(originalTarget);
    const repair = new DatabaseSync(targetPath);
    try { repair.exec('DROP VIEW ambiguous_ref; CREATE VIEW ambiguous_ref AS SELECT z_items.ref AS parent_ref FROM z_items CROSS JOIN lookup'); }
    finally { repair.close(); }
    await apply();
    await expect(dialog.getByText(rebuild.committed, { exact: true })).toBeVisible();
    const verify = new DatabaseSync(targetPath);
    try {
      expect(verify.prepare('SELECT CAST(id AS TEXT) AS id,memo FROM a_catalog INDEXED BY memo_lookup').all())
        .toEqual([{ id: '9007199254740993', memo: '原有记录' }]);
      expect(verify.prepare('SELECT parent_ref FROM ambiguous_ref').get()).toEqual({ parent_ref: '唯一键' });
      expect(verify.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
      expect(() => verify.exec("INSERT INTO z_items VALUES(2,'缺少父键')")).toThrow(/FOREIGN KEY constraint failed/);
      verify.exec("INSERT INTO a_catalog(id,sku) VALUES(2,'新键'); UPDATE a_catalog SET memo='修改记录' WHERE sku='唯一键';");
      expect(verify.prepare("SELECT memo FROM a_catalog WHERE sku='新键'").get()).toEqual({ memo: '来源默认值' });
      expect(verify.prepare('SELECT memo FROM audit').get()).toEqual({ memo: '修改记录' });
    } finally { verify.close(); }
    expect(readFileSync(sourcePath)).toEqual(originalSource);
    expect(pageErrors).toEqual([]);
    await button(text.close).click();
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  }
});

test('SQLite 多表配对异名字段同步类型和排序规则，拒绝有损转换及唯一键冲突', async ({}, info) => {
  if (process.env.DBARK_INTEGRATION_ENABLED !== '0' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL)
    throw Error('只允许离线 SQLite 源码验收');
  const sourcePath = join(realpathSync(dataDir), '配对字段属性来源.sqlite'), targetPath = join(realpathSync(dataDir), '配对字段属性目标.sqlite');
  const source = new DatabaseSync(sourcePath), target = new DatabaseSync(targetPath);
  try {
    source.exec(`CREATE TABLE a_amount(id INTEGER PRIMARY KEY, amount REAL);
      CREATE TABLE z_label(id INTEGER PRIMARY KEY, caption TEXT COLLATE NOCASE UNIQUE);`);
    target.exec(`CREATE TABLE a_amount(id INTEGER PRIMARY KEY, amount_text TEXT DEFAULT '0.125');
      CREATE TABLE z_label(id INTEGER PRIMARY KEY, caption_text TEXT UNIQUE);
      CREATE INDEX caption_binary ON z_label(caption_text COLLATE BINARY);
      INSERT INTO a_amount VALUES(9007199254740993,'0.1');
      INSERT INTO z_label VALUES(1,'Alpha'),(2,'alpha');`);
  } finally { source.close(); target.close(); }
  const sourceBytes = readFileSync(sourcePath);
  const repair = (sql: string) => {
    const db = new DatabaseSync(targetPath);
    try { db.exec(sql); } finally { db.close(); }
  };
  try {
    const dialog = await openBatchFromFiles(sourcePath, targetPath);
    const row = (table: string) => dialog.getByRole('row').filter({ has: page.getByRole('checkbox', { name: batch.select(table), exact: true }) });
    const button = (name: string) => dialog.getByRole('button', { name, exact: true });
    for (const table of ['a_amount', 'z_label']) await dialog.getByRole('checkbox', { name: batch.select(table), exact: true }).check();
    await button(batch.compare).click();
    for (const [table, column, old, attribute] of [['a_amount', 'amount', 'amount_text', 'declaredType'], ['z_label', 'caption', 'caption_text', 'collation']] as const) {
      await row(table).getByText(batch.columnChanges, { exact: true }).click();
      await row(table).getByRole('button', { name: batch.openColumnPair(table, column), exact: true }).click();
      await row(table).getByLabel(batch.pairColumn(table, column), { exact: true }).selectOption(old);
      const change = row(table).getByRole('checkbox', { name: text.pairedAttributeName(attribute, column, table), exact: true });
      await expect(change).toBeDisabled();
      await row(table).getByRole('checkbox', { name: batch.selectColumn(table, column), exact: true }).check();
      await change.check();
    }
    const apply = async () => {
      await button(batch.previewColumns).click();
      const sql = dialog.locator('.pg-create-sql');
      await expect(sql).toContainText(/amount_text\s+"REAL"\s+DEFAULT '0\.125'/);
      await expect(sql).toContainText('caption_text TEXT UNIQUE COLLATE "NOCASE"');
      await expect(sql).toContainText('RENAME COLUMN "amount_text" TO "amount"');
      await expect(sql).toContainText('RENAME COLUMN "caption_text" TO "caption"');
      await dialog.getByLabel(batch.columnConfirmation, { exact: true }).fill('main');
      await button(batch.applyColumns).click();
    };
    const initial = readFileSync(targetPath);
    await apply();
    await expect(dialog.getByText(rebuild.rolledBack, { exact: true })).toBeVisible();
    expect(readFileSync(targetPath)).toEqual(initial);
    repair("UPDATE a_amount SET amount_text='0.5'");
    const beforeConflict = readFileSync(targetPath);
    await apply();
    await expect(dialog.getByText(rebuild.rolledBack, { exact: true })).toBeVisible();
    expect(readFileSync(targetPath)).toEqual(beforeConflict);
    await expect.poll(() => page.evaluate(async () => (await window.dbark.invoke('tasks.list', {}))
      .some(task => task.sqliteTableRebuild?.phase === 'rolled-back' && task.sqliteTableRebuild.verifiedRows === '1'))).toBe(true);
    repair("UPDATE z_label SET caption_text='Beta' WHERE id=2");
    await apply();
    await expect(dialog.getByText(rebuild.committed, { exact: true })).toBeVisible();
    const db = new DatabaseSync(targetPath);
    try {
      expect(db.prepare('SELECT CAST(id AS TEXT) AS id,amount,typeof(amount) AS storage FROM a_amount').get())
        .toEqual({ id: '9007199254740993', amount: 0.5, storage: 'real' });
      db.exec('INSERT INTO a_amount(id) VALUES(1)');
      expect(db.prepare('SELECT amount FROM a_amount WHERE id=1').get()).toEqual({ amount: 0.125 });
      expect(db.prepare("SELECT id FROM z_label WHERE caption='ALPHA'").get()).toEqual({ id: 1 });
      expect(db.prepare("SELECT name,coll FROM pragma_index_xinfo('caption_binary') WHERE \"key\"=1").get()).toEqual({ name: 'caption', coll: 'BINARY' });
      expect(() => db.exec("INSERT INTO z_label VALUES(3,'ALPHA')")).toThrow(/UNIQUE constraint failed/);
    } finally { db.close(); }
    expect(readFileSync(sourcePath)).toEqual(sourceBytes);
    expect(pageErrors).toEqual([]);
    await button(text.close).click();
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  }
});

test('SQLite 结构方案恢复异名字段配对，字段变化时保留当前比较', async ({}, info) => {
  if (process.env.DBARK_INTEGRATION_ENABLED !== '0' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL)
    throw Error('只允许离线 SQLite 源码验收');
  const sourcePath = join(realpathSync(dataDir), '字段方案来源.sqlite');
  const targetPath = join(realpathSync(dataDir), '字段方案目标.sqlite');
  const source = new DatabaseSync(sourcePath), target = new DatabaseSync(targetPath);
  try {
    source.exec('CREATE TABLE ledger(id INTEGER PRIMARY KEY, sku TEXT NOT NULL, title TEXT);');
    target.exec("CREATE TABLE ledger(id INTEGER PRIMARY KEY, code TEXT, label TEXT); INSERT INTO ledger VALUES(1,'A','原值');");
  } finally { source.close(); target.close(); }
  const sourceBytes = readFileSync(sourcePath);
  try {
    const dialog = await openBatchFromFiles(sourcePath, targetPath);
    const row = dialog.getByRole('row').filter({ has: page.getByRole('checkbox', { name: batch.select('ledger'), exact: true }) });
    const check = (name: string) => row.getByRole('checkbox', { name: batch.selectColumn('ledger', name), exact: true });
    const nullable = row.getByRole('checkbox', { name: text.pairedAttributeName('nullable', 'sku', 'ledger'), exact: true });
    const pairing = (name: string) => row.getByLabel(batch.pairColumn('ledger', name), { exact: true });
    const showPair = async (name: string) => {
      const button = row.getByRole('button', { name: batch.openColumnPair('ledger', name), exact: true });
      if (await button.getAttribute('aria-expanded') !== 'true') await button.click();
      return pairing(name);
    };
    const compare = dialog.getByRole('button', { name: batch.compare, exact: true });
    const preview = dialog.getByRole('button', { name: batch.previewColumns, exact: true });
    const changes = row.getByText(batch.columnChanges, { exact: true });
    await row.getByRole('checkbox', { name: batch.select('ledger'), exact: true }).check();
    await compare.click();
    await changes.click();
    await (await showPair('sku')).selectOption('code');
    await check('sku').check();
    await nullable.check();
    await dialog.getByText(profiles.title, { exact: true }).click();
    await dialog.getByLabel(profiles.name, { exact: true }).fill('库存字段配对');
    await dialog.getByRole('button', { name: profiles.add, exact: true }).click();
    await expect(dialog.getByText(profiles.saved, { exact: true })).toBeVisible();
    const saved = await roundTripCompareProfile(dialog, desktop, info, { filename: 'structure-compare-profile.json',
      sourceId: 'batch-source', targetId: 'batch-target', savedName: '库存字段配对', importedName: '已导入字段配对' });
    expect(saved.scope).toEqual({ family: 'sqlite', area: 'structure' });
    expect(saved.profile.configuration).toMatchObject({ pairs: [{ source: 'ledger', target: 'ledger',
      columnPairs: [{ source: 'sku', target: 'code', attributes: ['nullable'] }] }] });
    const load = dialog.getByRole('button', { name: profiles.apply, exact: true });
    await dialog.getByLabel(profiles.select, { exact: true }).selectOption('已导入字段配对');
    await (await showPair('sku')).selectOption('');
    await expect(check('code')).toBeVisible();
    await load.click();
    await expect(dialog.getByText(profiles.applied, { exact: true })).toBeVisible();
    await expect(preview).toBeDisabled();
    await compare.click();
    await changes.click();
    await expect(await showPair('sku')).toHaveValue('code');
    await expect(check('sku')).not.toBeChecked();
    await expect(check('code')).toHaveCount(0);
    const restore = dialog.getByRole('button', { name: batch.restoreColumnAttributes, exact: true });
    await restore.click();
    await expect(check('sku')).toBeChecked();
    await expect(nullable).toBeChecked();
    await preview.click();
    const sql = dialog.locator('.pg-create-sql');
    await expect(sql).toContainText('RENAME COLUMN "code" TO "sku"');
    await expect(sql).toContainText('ALTER COLUMN "sku" SET NOT NULL');

    await compare.click();
    await expect(sql).toHaveCount(0);
    await changes.click();
    await expect(check('sku')).toBeChecked();
    await expect(await showPair('sku')).toHaveValue('code');
    await preview.click();
    await expect(sql).toContainText('RENAME COLUMN "code" TO "sku"');

    const changed = new DatabaseSync(targetPath);
    try { changed.exec('ALTER TABLE ledger RENAME COLUMN code TO barcode'); } finally { changed.close(); }
    const targetBytes = readFileSync(targetPath);
    await load.click();
    await expect(dialog.getByText(profiles.columnPairChanged('ledger', 'sku', 'code'), { exact: true })).toBeVisible();
    await expect(pairing('sku')).toHaveValue('code');
    await expect(check('sku')).toBeChecked();
    await expect(sql).toContainText('RENAME COLUMN "code" TO "sku"');
    expect(readFileSync(targetPath)).toEqual(targetBytes);

    await compare.click();
    await expect(dialog.getByText(batch.removedColumnPairs, { exact: true })).toBeVisible();
    await expect(preview).toBeDisabled();
    await changes.click();
    await expect(await showPair('sku')).toHaveValue('');
    await expect(check('sku')).not.toBeChecked();
    await expect(check('barcode')).toBeVisible();
    const repaired = new DatabaseSync(targetPath);
    try { repaired.exec('ALTER TABLE ledger RENAME COLUMN barcode TO code'); } finally { repaired.close(); }
    await load.click();
    await expect(dialog.getByText(profiles.applied, { exact: true })).toBeVisible();
    await compare.click();
    await restore.click();
    await preview.click();
    await expect(sql).toContainText('ALTER COLUMN "sku" SET NOT NULL');
    const confirmation = dialog.getByLabel(batch.columnConfirmation, { exact: true });
    await expect(confirmation).toHaveAttribute('placeholder', 'main.ledger');
    await confirmation.fill('main.ledger');
    await dialog.getByRole('button', { name: batch.applyColumns, exact: true }).click();
    await expect(dialog.getByText(columnMessages.committed, { exact: true })).toBeVisible();
    const confirmed = new DatabaseSync(targetPath, { readOnly: true });
    try {
      expect(confirmed.prepare('SELECT sku, label FROM ledger').get()).toEqual({ sku: 'A', label: '原值' });
      expect(confirmed.prepare(`SELECT "notnull" AS required FROM pragma_table_info('ledger') WHERE name='sku'`).get()).toEqual({ required: 1 });
    } finally { confirmed.close(); }
    expect(readFileSync(sourcePath)).toEqual(sourceBytes);
    expect(pageErrors).toEqual([]);
    await dialog.getByRole('button', { name: text.close, exact: true }).click();
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  }
});

test('SQLite 多表结构交换方向沿用表和字段配对，字段漂移时保留原预览', async ({}, info) => {
  if (process.env.DBARK_INTEGRATION_ENABLED !== '0' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL)
    throw Error('只允许离线 SQLite 源码验收');
  const sourcePath = join(realpathSync(dataDir), '反向结构来源.sqlite');
  const targetPath = join(realpathSync(dataDir), '反向结构目标.sqlite');
  const source = new DatabaseSync(sourcePath), target = new DatabaseSync(targetPath);
  try {
    source.exec(`CREATE TABLE left_ledger(id INTEGER PRIMARY KEY, sku TEXT);
      INSERT INTO left_ledger VALUES(1,'来源数据');
      CREATE TABLE left_parent(id INTEGER PRIMARY KEY);
      CREATE TABLE shared(id INTEGER PRIMARY KEY);
      CREATE TABLE source_only(id INTEGER PRIMARY KEY);
      CREATE VIEW source_view AS SELECT id FROM shared;`);
    target.exec(`CREATE TABLE right_ledger(id INTEGER PRIMARY KEY, code TEXT);
      INSERT INTO right_ledger VALUES(2,'目标数据');
      CREATE TABLE right_parent(id INTEGER PRIMARY KEY);
      CREATE TABLE shared(id INTEGER PRIMARY KEY);`);
  } finally { source.close(); target.close(); }
  const targetBytes = readFileSync(targetPath);
  const changeSource = (sql: string) => {
    const db = new DatabaseSync(sourcePath);
    try { db.exec(sql); } finally { db.close(); }
  };
  try {
    const dialog = await openBatchFromFiles(sourcePath, targetPath, false);
    const selectTable = (name: string) => dialog.getByRole('checkbox', { name: batch.select(name), exact: true });
    const row = (name: string) => dialog.getByRole('row').filter({
      has: page.getByRole('checkbox', { name: batch.select(name), exact: true }),
    });
    const tablePair = (name: string) => row(name).getByRole('button', { name: batch.pair(name), exact: true });
    const selectColumn = (table: string, name: string) => row(table).getByRole('checkbox', { name: batch.selectColumn(table, name), exact: true });
    const direction = dialog.getByRole('button', { name: text.swap, exact: true });
    const compare = dialog.getByRole('button', { name: batch.compare, exact: true });
    const preview = dialog.getByRole('button', { name: batch.previewColumns, exact: true });
    const sql = dialog.locator('.pg-create-sql');
    const confirmation = dialog.getByLabel(batch.columnConfirmation, { exact: true });
    for (const [from, to] of [['left_ledger', 'right_ledger'], ['left_parent', 'right_parent'], ['shared', '']]) {
      await tablePair(from).click();
      await row(from).getByLabel(batch.targetChoice, { exact: true }).selectOption(to);
    }
    await selectTable('source_only').check();
    await expect(direction).toBeDisabled();
    await expect(dialog.getByText(batch.swapBlocked, { exact: true })).toBeVisible();
    await selectTable('source_only').uncheck();
    await dialog.getByText(batch.missingViews, { exact: true }).click();
    const view = dialog.getByRole('checkbox', { name: batch.selectView('source_view'), exact: true });
    await view.check();
    await expect(direction).toBeDisabled();
    await view.uncheck();
    await selectTable('left_ledger').check();
    await compare.click();
    await row('left_ledger').getByText(batch.columnChanges, { exact: true }).click();
    await row('left_ledger').getByRole('button', { name: batch.openColumnPair('left_ledger', 'sku'), exact: true }).click();
    await row('left_ledger').getByLabel(batch.pairColumn('left_ledger', 'sku'), { exact: true }).selectOption('code');
    await selectColumn('left_ledger', 'sku').check();
    await preview.click();
    await expect(sql).toContainText('ALTER TABLE main."right_ledger" RENAME COLUMN "code" TO "sku"');
    await confirmation.fill('main.right_ledger');

    changeSource('ALTER TABLE left_ledger RENAME COLUMN sku TO barcode');
    const changedSource = readFileSync(sourcePath);
    await direction.click();
    await expect(dialog.getByText(batch.swapColumnPairChanged('right_ledger', 'code', 'sku'), { exact: true })).toBeVisible();
    await expect(confirmation).toHaveValue('main.right_ledger');
    await expect(sql).toContainText('ALTER TABLE main."right_ledger" RENAME COLUMN "code" TO "sku"');
    expect(readFileSync(sourcePath)).toEqual(changedSource);

    changeSource('ALTER TABLE left_ledger RENAME COLUMN barcode TO sku');
    const restoredSource = readFileSync(sourcePath);
    await direction.click();
    await expect(dialog.getByLabel(text.source + text.connection, { exact: true })).toHaveValue('batch-target');
    await expect(dialog.getByLabel(text.target + text.connection, { exact: true })).toHaveValue('batch-source');
    await expect(selectTable('right_ledger')).toBeChecked();
    await expect(tablePair('right_ledger')).toHaveText('left_ledger');
    await expect(tablePair('right_parent')).toHaveText('left_parent');
    await expect(selectTable('right_parent')).not.toBeChecked();
    await expect(tablePair('shared')).toHaveText(batch.unpaired);
    await expect(sql).toHaveCount(0);
    await expect(preview).toBeDisabled();
    expect(readFileSync(sourcePath)).toEqual(restoredSource);
    expect(readFileSync(targetPath)).toEqual(targetBytes);

    await compare.click();
    await row('right_ledger').getByText(batch.columnChanges, { exact: true }).click();
    const rename = selectColumn('right_ledger', 'code');
    await expect(rename).not.toBeChecked();
    await expect(selectColumn('right_ledger', 'sku')).toHaveCount(0);
    await rename.check();
    await preview.click();
    await expect(sql).toContainText('ALTER TABLE main."left_ledger" RENAME COLUMN "sku" TO "code"');
    await expect(confirmation).toHaveValue('');
    await confirmation.fill('main.left_ledger');
    await dialog.getByRole('button', { name: batch.applyColumns, exact: true }).click();
    await expect(dialog.getByText(columnMessages.committed, { exact: true })).toBeVisible();
    const verify = new DatabaseSync(sourcePath, { readOnly: true });
    try { expect(verify.prepare('SELECT * FROM left_ledger').get()).toEqual({ id: 1, code: '来源数据' }); }
    finally { verify.close(); }
    expect(readFileSync(targetPath)).toEqual(targetBytes);
    expect(pageErrors).toEqual([]);
    await dialog.getByRole('button', { name: text.close, exact: true }).click();
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  }
});

test('SQLite 多表同步 CHECK、UNIQUE、主外键及补建按最终外键整批提交', async ({}, info) => {
  if (process.env.DBARK_INTEGRATION_ENABLED !== '0' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL)
    throw Error('只允许离线 SQLite 源码验收');
  const sourcePath = join(realpathSync(dataDir), '联合约束来源.sqlite'), targetPath = join(realpathSync(dataDir), '联合约束目标.sqlite');
  const source = new DatabaseSync(sourcePath), target = new DatabaseSync(targetPath);
  try {
    source.exec(`CREATE TABLE z_parent(id INTEGER PRIMARY KEY, code TEXT, CONSTRAINT parent_code UNIQUE(code));
      CREATE TABLE a_child(id INTEGER PRIMARY KEY, ref TEXT, score INTEGER,
        CONSTRAINT child_score CHECK(score >= 0), CONSTRAINT child_parent FOREIGN KEY(ref) REFERENCES z_parent(code) ON UPDATE CASCADE);
      CREATE INDEX parent_lookup ON z_parent(code DESC);
      CREATE TABLE new_link(ref TEXT REFERENCES z_parent(code));`);
    target.exec(`CREATE TABLE z_parent(id INTEGER, code TEXT);
      INSERT INTO z_parent VALUES(1,'保留');
      CREATE TABLE a_child(id INTEGER PRIMARY KEY, ref TEXT, score INTEGER);
      INSERT INTO a_child VALUES(11,'缺父键',3);
      CREATE VIEW child_view AS SELECT id,ref FROM a_child;`);
  } finally { source.close(); target.close(); }
  const sourceBytes = readFileSync(sourcePath);
  try {
    const dialog = await openBatchFromFiles(sourcePath, targetPath);
    const row = (name: string) => dialog.getByRole('row').filter({ has: page.getByRole('checkbox', { name: batch.select(name), exact: true }) });
    for (const name of ['a_child', 'z_parent', 'new_link']) await row(name).getByRole('checkbox', { name: batch.select(name), exact: true }).check();
    await dialog.getByRole('button', { name: batch.compare, exact: true }).click();
    for (const [table, section, selection] of [
      ['a_child', batch.checkChanges, batch.selectCheck('a_child', 'child_score')],
      ['a_child', batch.foreignChanges, batch.selectForeign('a_child', 'child_parent')],
      ['z_parent', batch.uniqueChanges, batch.selectUnique('z_parent', 'parent_code')],
      ['z_parent', batch.primaryChanges, batch.selectPrimary('z_parent')],
      ['z_parent', batch.indexChanges, batch.selectIndex('z_parent', 'parent_lookup')],
    ]) {
      await row(table).getByText(section, { exact: true }).click();
      await row(table).getByRole('checkbox', { name: selection, exact: true }).check();
    }
    const apply = async () => {
      await dialog.getByRole('button', { name: batch.previewMixed, exact: true }).click();
      await expect(dialog.locator('ol > li')).toHaveText(['a_child', 'z_parent']);
      await expect(dialog.getByText(batch.mixedCreateNames(['new_link']), { exact: true })).toBeVisible();
      const sql = dialog.locator('.pg-create-sql');
      await expect(sql).toContainText('child_score');
      await expect(sql).toContainText('child_parent');
      await expect(sql).toContainText('parent_code');
      await expect(sql).toContainText('CREATE INDEX main."parent_lookup"');
      await dialog.getByLabel(batch.mixedConfirmation, { exact: true }).fill('main');
      await dialog.getByRole('button', { name: batch.applyMixed, exact: true }).click();
    };
    const before = readFileSync(targetPath);
    await apply();
    await expect(dialog.getByText(rebuild.rolledBack + ' ' + rebuild.foreignUnavailable, { exact: true })).toBeVisible();
    expect(readFileSync(targetPath)).toEqual(before);
    const fact = await page.evaluate(async () => (await window.dbark.invoke('tasks.list', {}))
      .find(task => task.sqliteTableRebuild?.phase === 'rolled-back')?.sqliteTableRebuild);
    expect(fact).toMatchObject({ tables: ['a_child', 'z_parent'], verifiedRows: '2', rollbackAcknowledged: true });

    const repair = new DatabaseSync(targetPath);
    try { repair.exec("UPDATE a_child SET ref='保留' WHERE id=11"); } finally { repair.close(); }
    await apply();
    await expect(dialog.getByText(rebuild.committed, { exact: true })).toBeVisible();
    const db = new DatabaseSync(targetPath);
    try {
      expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
      expect(db.prepare('SELECT id,ref FROM child_view').all()).toEqual([{ id: 11, ref: '保留' }]);
      expect(db.prepare('SELECT id,code FROM z_parent INDEXED BY parent_lookup').all()).toEqual([{ id: 1, code: '保留' }]);
      expect(db.prepare('SELECT ref FROM new_link').all()).toEqual([]);
      expect(() => db.exec("INSERT INTO z_parent VALUES(1,'另一个父键')")).toThrow(/UNIQUE constraint failed/);
      expect(() => db.exec("INSERT INTO z_parent VALUES(2,'保留')")).toThrow(/UNIQUE constraint failed/);
      expect(() => db.exec("INSERT INTO a_child VALUES(12,'保留',-1)")).toThrow(/CHECK constraint failed/);
      expect(() => db.exec("INSERT INTO new_link VALUES('未知')")).toThrow(/FOREIGN KEY constraint failed/);
      db.exec("UPDATE z_parent SET code='更新' WHERE id=1");
      expect(db.prepare('SELECT ref,score FROM a_child').get()).toEqual({ ref: '更新', score: 3 });
    } finally { db.close(); }
    expect(readFileSync(sourcePath)).toEqual(sourceBytes);
    expect(pageErrors).toEqual([]);
    await dialog.getByRole('button', { name: text.close, exact: true }).click();
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  }
});

test('SQLite 已有子表同批新增引用列并绑定补建的异名父表', async ({}, info) => {
  if (process.env.DBARK_INTEGRATION_ENABLED !== '0' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL)
    throw Error('只允许离线 SQLite 源码验收');
  const sourcePath = join(realpathSync(dataDir), '补建父表来源.sqlite'), targetPath = join(realpathSync(dataDir), '补建父表目标.sqlite');
  const source = new DatabaseSync(sourcePath), target = new DatabaseSync(targetPath);
  try {
    source.exec(`CREATE TABLE incoming_parent(id INTEGER PRIMARY KEY);
      CREATE TABLE child(id INTEGER PRIMARY KEY,
        current_parent INTEGER CONSTRAINT current_link REFERENCES incoming_parent(id) ON UPDATE CASCADE,
        payload BLOB, new_parent_id INTEGER CONSTRAINT new_link REFERENCES incoming_parent ON DELETE SET NULL);`);
    target.exec(`CREATE TABLE incoming_parent(id INTEGER PRIMARY KEY); INSERT INTO incoming_parent VALUES(9);
      CREATE TABLE child(id INTEGER PRIMARY KEY,
        current_parent INTEGER CONSTRAINT current_link REFERENCES incoming_parent(id) ON UPDATE CASCADE, payload BLOB);
      INSERT INTO child VALUES(7,9,X'00FF80');`);
  } finally { source.close(); target.close(); }
  const sourceBytes = readFileSync(sourcePath);
  try {
    const dialog = await openBatchFromFiles(sourcePath, targetPath);
    const row = (name: string) => dialog.getByRole('row').filter({ has: page.getByRole('checkbox', { name: batch.select(name), exact: true }) });
    const select = (name: string) => row(name).getByRole('checkbox', { name: batch.select(name), exact: true });
    const parentPair = row('incoming_parent').getByRole('button', { name: batch.pair('incoming_parent'), exact: true });
    await parentPair.click();
    await row('incoming_parent').getByLabel(batch.newTargetName, { exact: true }).fill('fresh_parent');
    await row('incoming_parent').getByRole('button', { name: batch.useNewTarget, exact: true }).click();
    await select('child').check();
    const compare = dialog.getByRole('button', { name: batch.compare, exact: true });
    await compare.click();
    const child = row('child');
    await child.getByText(batch.foreignChanges, { exact: true }).click();
    await child.getByRole('checkbox', { name: batch.selectForeign('child', 'current_link'), exact: true }).check();
    const newLink = child.getByRole('checkbox', { name: batch.selectForeign('child', 'new_link'), exact: true });
    await newLink.check();
    await expect(child.getByText(batch.foreignNeedsParent('fresh_parent'), { exact: true })).toHaveCount(2);
    await expect(dialog.getByText(batch.pickForeignParents, { exact: true })).toBeVisible();
    await expect(dialog.getByRole('button', { name: batch.previewColumns, exact: true })).toBeDisabled();
    await select('incoming_parent').check();
    const preview = dialog.getByRole('button', { name: batch.previewMixed, exact: true });
    await expect(preview).toBeDisabled();
    await expect(dialog.getByText(batch.pickConstraintParts, { exact: true })).toBeVisible();
    await child.getByText(batch.columnChanges, { exact: true }).click();
    await child.getByRole('checkbox', { name: batch.selectColumn('child', 'new_parent_id'), exact: true }).check();
    await newLink.uncheck();
    await expect(preview).toBeDisabled();
    await newLink.check();
    const apply = async () => {
      await preview.click();
      await expect(dialog.getByText(batch.mixedCreateNames(['fresh_parent']), { exact: true })).toBeVisible();
      const sql = dialog.locator('.pg-create-sql');
      await expect(sql).toContainText('"new_parent_id" "INTEGER"');
      await expect(sql).toContainText('REFERENCES "fresh_parent"');
      await expect(sql).toContainText('CREATE TABLE main."fresh_parent"');
      await dialog.getByLabel(batch.mixedConfirmation, { exact: true }).fill('main');
      await dialog.getByRole('button', { name: batch.applyMixed, exact: true }).click();
    };
    const before = readFileSync(targetPath);
    await apply();
    await expect(dialog.getByText(rebuild.rolledBack + ' ' + rebuild.foreignRows, { exact: true })).toBeVisible();
    expect(readFileSync(targetPath)).toEqual(before);
    const repair = new DatabaseSync(targetPath);
    try { repair.exec('UPDATE child SET current_parent=NULL WHERE id=7'); } finally { repair.close(); }

    await apply();
    await expect(dialog.getByText(rebuild.committed, { exact: true })).toBeVisible();
    await expect(parentPair).toHaveText('fresh_parent');
    const db = new DatabaseSync(targetPath);
    try {
      const references = db.prepare('SELECT "from" AS field, "table" AS parent, "to" AS parent_field FROM pragma_foreign_key_list(\'child\') ORDER BY "from"').all();
      expect(references).toEqual([{ field: 'current_parent', parent: 'fresh_parent', parent_field: 'id' },
        { field: 'new_parent_id', parent: 'fresh_parent', parent_field: null }]);
      expect(db.prepare('SELECT id,current_parent,new_parent_id,hex(payload) AS raw FROM child').get())
        .toEqual({ id: 7, current_parent: null, new_parent_id: null, raw: '00FF80' });
      expect(db.prepare('SELECT * FROM incoming_parent').all()).toEqual([{ id: 9 }]);
      expect(db.prepare('SELECT * FROM fresh_parent').all()).toEqual([]);
      expect(() => db.exec('UPDATE child SET current_parent=9 WHERE id=7')).toThrow(/FOREIGN KEY constraint failed/);
      db.exec(`INSERT INTO fresh_parent VALUES(42),(70); UPDATE child SET current_parent=42,new_parent_id=70 WHERE id=7;
        UPDATE fresh_parent SET id=43 WHERE id=42; DELETE FROM fresh_parent WHERE id=70;`);
      expect(db.prepare('SELECT current_parent,new_parent_id FROM child').get()).toEqual({ current_parent: 43, new_parent_id: null });
      expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    } finally { db.close(); }
    await select('child').check();
    await compare.click();
    await expect(child.getByText(batch.different, { exact: true })).toBeVisible();
    await expect(child.getByText(batch.foreignChanges, { exact: true })).toHaveCount(0);
    expect(readFileSync(sourcePath)).toEqual(sourceBytes);
    expect(pageErrors).toEqual([]);
    await dialog.getByRole('button', { name: text.close, exact: true }).click();
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  }
});

test('SQLite 同批新增字段和主键、UNIQUE、CHECK，已有子外键使用最终父键', async ({}, info) => {
  if (process.env.DBARK_INTEGRATION_ENABLED !== '0' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL)
    throw Error('只允许离线 SQLite 源码验收');
  const sourcePath = join(realpathSync(dataDir), '约束缺列来源.sqlite'), targetPath = join(realpathSync(dataDir), '约束缺列目标.sqlite');
  const source = new DatabaseSync(sourcePath), target = new DatabaseSync(targetPath);
  try {
    source.exec(`CREATE TABLE parent(key_id INTEGER CONSTRAINT parent_pk PRIMARY KEY AUTOINCREMENT, label TEXT,
        code TEXT CONSTRAINT uq_code UNIQUE, CONSTRAINT ck_code CHECK(code IS NULL OR length(code)>1));
      CREATE TABLE child(id INTEGER PRIMARY KEY, code_ref TEXT,
        CONSTRAINT child_code FOREIGN KEY(code_ref) REFERENCES parent(code) ON DELETE SET NULL);`);
    target.exec(`CREATE TABLE parent(label TEXT);
      INSERT INTO parent(rowid,label) VALUES(-7,'负行号'),(9007199254740993,'大行号');
      CREATE INDEX old_label ON parent(label);
      CREATE TABLE child(id INTEGER PRIMARY KEY, code_ref TEXT); INSERT INTO child VALUES(1,'未匹配');`);
  } finally { source.close(); target.close(); }
  const sourceBytes = readFileSync(sourcePath);
  try {
    const dialog = await openBatchFromFiles(sourcePath, targetPath);
    const row = (name: string) => dialog.getByRole('row').filter({ has: page.getByRole('checkbox', { name: batch.select(name), exact: true }) });
    for (const name of ['child', 'parent']) await row(name).getByRole('checkbox', { name: batch.select(name), exact: true }).check();
    await dialog.getByRole('button', { name: batch.compare, exact: true }).click();
    const parent = row('parent');
    await parent.getByText(batch.columnChanges, { exact: true }).click();
    const choose = (name: string) => parent.getByRole('checkbox', { name, exact: true });
    await choose(batch.selectColumn('parent', 'key_id')).check();
    await choose(batch.selectColumn('parent', 'code')).check();
    const preview = dialog.getByRole('button', { name: batch.previewColumns, exact: true });
    await expect(preview).toBeDisabled();
    await expect(dialog.getByText(batch.pickConstraintParts, { exact: true })).toBeVisible();
    for (const [section, constraint] of [
      [batch.primaryChanges, batch.selectPrimary('parent')], [batch.uniqueChanges, batch.selectUnique('parent', 'uq_code')],
      [batch.checkChanges, batch.selectCheck('parent', 'ck_code')],
    ]) {
      await parent.getByText(section, { exact: true }).click();
      await choose(constraint).check();
    }
    await row('child').getByText(batch.foreignChanges, { exact: true }).click();
    await row('child').getByRole('checkbox', { name: batch.selectForeign('child', 'child_code'), exact: true }).check();
    await choose(batch.selectColumn('parent', 'code')).uncheck();
    await expect(preview).toBeDisabled();
    await choose(batch.selectColumn('parent', 'code')).check();
    const apply = async () => {
      await preview.click();
      await expect(dialog.getByText('新增整数主键使用原物理行号填充目标存量记录。', { exact: true })).toBeVisible();
      await expect(dialog.locator('.pg-create-sql')).toContainText('"parent_pk" PRIMARY KEY AUTOINCREMENT');
      await dialog.getByLabel(batch.columnConfirmation, { exact: true }).fill('main');
      await dialog.getByRole('button', { name: batch.applyColumns, exact: true }).click();
    };
    const before = readFileSync(targetPath);
    await apply();
    await expect(dialog.getByText(rebuild.rolledBack + ' ' + rebuild.foreignUnavailable, { exact: true })).toBeVisible();
    expect(readFileSync(targetPath)).toEqual(before);
    const repair = new DatabaseSync(targetPath);
    try { repair.exec('UPDATE child SET code_ref=NULL WHERE id=1'); } finally { repair.close(); }
    await apply();
    await expect(dialog.getByText(rebuild.committed, { exact: true })).toBeVisible();

    const db = new DatabaseSync(targetPath);
    try {
      expect(db.prepare('SELECT CAST(key_id AS TEXT) AS id,label,code FROM parent ORDER BY key_id').all())
        .toEqual([{ id: '-7', label: '负行号', code: null }, { id: '9007199254740993', label: '大行号', code: null }]);
      expect(db.prepare('SELECT label FROM parent INDEXED BY old_label ORDER BY label').all()).toHaveLength(2);
      db.exec("UPDATE parent SET code='可引用' WHERE key_id=-7; UPDATE child SET code_ref='可引用' WHERE id=1");
      expect(() => db.exec("INSERT INTO parent(label,code) VALUES('短','x')")).toThrow(/CHECK constraint failed/);
      expect(() => db.exec("INSERT INTO parent(label,code) VALUES('重复','可引用')")).toThrow(/UNIQUE constraint failed/);
      db.exec("INSERT INTO parent(label) VALUES('新记录'); DELETE FROM parent WHERE key_id=-7");
      expect(db.prepare("SELECT CAST(key_id AS TEXT) AS id FROM parent WHERE label='新记录'").get()).toEqual({ id: '9007199254740994' });
      expect(db.prepare('SELECT code_ref FROM child').get()).toEqual({ code_ref: null });
      expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    } finally { db.close(); }
    expect(readFileSync(sourcePath)).toEqual(sourceBytes);
    expect(pageErrors).toEqual([]);
    await dialog.getByRole('button', { name: text.close, exact: true }).click();
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  }
});

test('SQLite 多表核对支持字段、索引与触发器原子同步及批量补建', async ({}, info) => {
  test.setTimeout(60_000);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '0' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL)
    throw Error('只允许离线 SQLite 源码验收');
  const sourcePath = join(realpathSync(dataDir), '多表结构来源.sqlite'), targetPath = join(realpathSync(dataDir), '多表结构目标.sqlite');
  const source = new DatabaseSync(sourcePath), target = new DatabaseSync(targetPath);
  try {
    source.exec(`CREATE TABLE sku(id INTEGER PRIMARY KEY, code TEXT NOT NULL, note TEXT);
      CREATE INDEX by_code ON sku(code DESC); CREATE TRIGGER sku_note AFTER UPDATE OF note ON sku BEGIN SELECT NEW.note; END;
      CREATE TRIGGER sku_existing AFTER DELETE ON sku BEGIN SELECT OLD.id; END;
      CREATE TABLE lookup(id INTEGER PRIMARY KEY, value TEXT, memo TEXT DEFAULT '批次');
      CREATE TABLE united(id INTEGER PRIMARY KEY,flag TEXT DEFAULT '共同');
      CREATE UNIQUE INDEX united_flag ON united(flag);
      CREATE TABLE united_details(id INTEGER PRIMARY KEY, flag TEXT REFERENCES united(flag));
      CREATE TRIGGER united_details_trace AFTER INSERT ON united_details BEGIN SELECT NEW.flag; END;
      CREATE TABLE united_log(value TEXT);
      CREATE TRIGGER united_trace AFTER UPDATE OF flag ON united BEGIN INSERT INTO united_log VALUES(NEW.flag); END;
      CREATE TABLE trigger_log(value TEXT);
      CREATE TRIGGER lookup_trace AFTER INSERT ON lookup BEGIN INSERT INTO trigger_log VALUES (NEW.value); END;
      CREATE INDEX moved_lookup ON lookup(value); CREATE UNIQUE INDEX required_unique ON lookup(value);
      CREATE TABLE parent(id INTEGER PRIMARY KEY);
      CREATE TABLE history(id INTEGER PRIMARY KEY, lookup_id INTEGER REFERENCES lookup(id));
      CREATE TABLE child(id INTEGER PRIMARY KEY, parent_id INTEGER REFERENCES parent(id));
      CREATE INDEX child_parent ON child(parent_id); INSERT INTO parent VALUES(7); INSERT INTO child VALUES(1,7);
      CREATE TRIGGER child_guard BEFORE INSERT ON CHILD WHEN NEW.id<0 BEGIN SELECT RAISE(ABORT,'拒绝负数'); END;
      CREATE TABLE history_log(value INTEGER);
      CREATE TRIGGER history_track AFTER INSERT ON history BEGIN INSERT INTO history_log VALUES(NEW.lookup_id); END;
      CREATE TABLE rebuild_a_parent(id INTEGER PRIMARY KEY, qty INTEGER, loaded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        computed INTEGER GENERATED ALWAYS AS (qty * 2) STORED);
      CREATE UNIQUE INDEX rebuild_loaded ON rebuild_a_parent(loaded_at DESC);
      CREATE INDEX rebuild_computed ON rebuild_a_parent(computed);
      CREATE TABLE rebuild_audit(message TEXT);
      CREATE TRIGGER rebuild_trace AFTER UPDATE OF loaded_at ON rebuild_a_parent WHEN NEW.loaded_at IS NOT NULL
        BEGIN INSERT INTO rebuild_audit VALUES(NEW.loaded_at || ':' || NEW.qty); END;
      CREATE TABLE rebuild_b_detail(id INTEGER PRIMARY KEY, parent INTEGER REFERENCES rebuild_a_parent(id), amount REAL DEFAULT 0.5);
      CREATE UNIQUE INDEX rebuild_amount ON rebuild_b_detail(amount);
      CREATE TABLE rebuild_link(id INTEGER PRIMARY KEY, parent_time TEXT REFERENCES rebuild_a_parent(loaded_at));
      CREATE TRIGGER rebuild_link_trace AFTER INSERT ON rebuild_link BEGIN SELECT NEW.parent_time; END;
      CREATE TABLE rebuild_c_aux(id INTEGER PRIMARY KEY);`);
    target.exec(`CREATE TABLE SKU(id INTEGER PRIMARY KEY, code TEXT); CREATE INDEX by_code ON SKU(code ASC);
      CREATE INDEX moved_lookup ON SKU(code);
      CREATE TRIGGER sku_existing AFTER DELETE ON SKU BEGIN SELECT OLD.id+1; END;
      CREATE TABLE lookup_ready(id INTEGER PRIMARY KEY, value TEXT);
      CREATE VIEW history AS SELECT id FROM lookup_ready;
      CREATE TABLE united(id INTEGER PRIMARY KEY);
      CREATE INDEX united_old ON united(id);
      INSERT INTO united VALUES(1),(2);
      CREATE TRIGGER lookup_old AFTER DELETE ON lookup_ready BEGIN SELECT OLD.id; END;
      INSERT INTO lookup_ready VALUES(9,'相同'),(10,'相同'); CREATE TABLE extra(id INTEGER PRIMARY KEY);
      INSERT INTO SKU VALUES(5,'保留');
      CREATE TABLE rebuild_a_parent(id INTEGER PRIMARY KEY, qty TEXT); INSERT INTO rebuild_a_parent VALUES(19,'2');
      CREATE TRIGGER rebuild_trace AFTER UPDATE OF qty ON rebuild_a_parent BEGIN SELECT OLD.qty; END;
      CREATE TABLE rebuild_b_detail(id INTEGER PRIMARY KEY, parent INTEGER REFERENCES rebuild_a_parent(id), amount TEXT DEFAULT '0.1');
      INSERT INTO rebuild_b_detail VALUES(23,19,'0.5'),(24,19,'1.5');
      CREATE TABLE rebuild_c_aux(id INTEGER PRIMARY KEY, obsolete BLOB); INSERT INTO rebuild_c_aux VALUES(50,X'00FF');
      CREATE INDEX rebuild_loaded ON rebuild_c_aux(obsolete);`);
  } finally { source.close(); target.close(); }
  const sourceBytes = readFileSync(sourcePath);
  const inspect = () => {
    const db = new DatabaseSync(targetPath, { readOnly: true });
    try {
      return { objects: db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_schema ORDER BY type,name").all(),
        rows: db.prepare('SELECT id,code FROM SKU').all() };
    } finally { db.close(); }
  };
  try {
    const dialog = await openBatchFromFiles(sourcePath, targetPath);
    const pair = (name: string) => dialog.getByRole('button', { name: batch.pair(name), exact: true });
    const select = (name: string) => dialog.getByRole('checkbox', { name: batch.select(name), exact: true });
    const newTarget = dialog.getByLabel(batch.newTargetName, { exact: true });
    const useNewTarget = dialog.getByRole('button', { name: batch.useNewTarget, exact: true });
    async function nameNewTable(source: string, target: string) {
      await pair(source).click();
      await newTarget.fill(target);
      await useNewTarget.click();
      await expect(pair(source)).toHaveText(batch.missingNamed(target));
    }
    await expect(pair('sku')).toHaveText('SKU');
    await expect(pair('parent')).toHaveText(batch.missing);
    await pair('lookup').click();
    await dialog.getByLabel(batch.targetChoice, { exact: true }).selectOption('lookup_ready');
    await expect(dialog.getByText(batch.targetOnly(1), { exact: true })).toBeVisible();
    await expect(pair('history')).toHaveText(batch.unpaired);
    await pair('history').click();
    await newTarget.fill('sku');
    await useNewTarget.click();
    await expect(dialog.getByText(batch.newTargetOccupied('sku'), { exact: true })).toBeVisible();
    await newTarget.fill('history_archive');
    await useNewTarget.click();
    await expect(pair('history')).toHaveText(batch.missingNamed('history_archive'));
    await select('sku').check(); await select('lookup').check(); await select('history').check();
    const beforeComparison = inspect();
    const compare = dialog.getByRole('button', { name: batch.compare, exact: true });
    await compare.click();
    await expect(dialog.getByText(batch.counts(2, 2, 2), { exact: true })).toBeVisible();
    await expect(dialog.getByText(batch.counts(1, 2, 2), { exact: true })).toBeVisible();
    expect(inspect()).toEqual(beforeComparison);
    const includeMissingTriggers = dialog.getByRole('checkbox', { name: batch.includeMissingTriggers, exact: true });
    await expect(includeMissingTriggers).not.toBeChecked();
    await includeMissingTriggers.check();
    await dialog.getByText(profiles.title, { exact: true }).click();
    await dialog.getByLabel(profiles.name, { exact: true }).fill('阶段结构核对');
    await dialog.getByRole('button', { name: profiles.add, exact: true }).click();
    await expect(dialog.getByText(profiles.saved, { exact: true })).toBeVisible();
    await includeMissingTriggers.uncheck();
    await pair('history').click();
    await dialog.getByRole('button', { name: batch.resetTarget, exact: true }).click();
    await expect(pair('history')).toHaveText(batch.unpaired);
    await nameNewTable('history', 'history_alternative');
    await compare.click();
    await expect(dialog.getByText(batch.counts(2, 2, 2), { exact: true })).toBeVisible();
    await select('sku').uncheck(); await select('history').uncheck();
    const occupied = new DatabaseSync(targetPath);
    try { occupied.exec('CREATE VIEW History_archive AS SELECT id FROM lookup_ready'); } finally { occupied.close(); }
    const loadProfile = dialog.getByRole('button', { name: profiles.apply, exact: true });
    await loadProfile.click();
    await expect(dialog.getByText(profiles.occupied('history_archive'), { exact: true })).toBeVisible();
    await expect(pair('history')).toHaveText(batch.missingNamed('history_alternative'));
    await expect(select('sku')).not.toBeChecked();
    await expect(select('history')).not.toBeChecked();
    await expect(includeMissingTriggers).not.toBeChecked();
    await expect(dialog.getByText(batch.counts(2, 2, 2), { exact: true })).toBeVisible();
    const free = new DatabaseSync(targetPath);
    try { free.exec('DROP VIEW History_archive'); } finally { free.close(); }
    await loadProfile.click();
    await expect(dialog.getByText(profiles.applied, { exact: true })).toBeVisible();
    await expect(select('sku')).toBeChecked();
    await expect(select('history')).toBeChecked();
    await expect(pair('history')).toHaveText(batch.missingNamed('history_archive'));
    await expect(includeMissingTriggers).toBeChecked();
    await expect(pair('lookup')).toHaveText('lookup_ready');
    await expect(dialog.getByText(batch.counts(2, 2, 2), { exact: true })).toHaveCount(0);
    await select('history').uncheck();
    await compare.click();
    await expect(dialog.getByText(batch.counts(1, 2, 2), { exact: true })).toBeVisible();
    expect(inspect()).toEqual(beforeComparison);
    const row = (name: string) => dialog.getByRole('row').filter({ has: page.getByRole('button', { name: batch.pair(name), exact: true }) });
    for (const [table, names] of [['sku', ['by_code', 'moved_lookup']], ['lookup', ['moved_lookup', 'required_unique']]] as const) {
      await row(table).getByText(batch.indexChanges, { exact: true }).click();
      for (const name of names) await row(table).getByRole('checkbox', { name: batch.selectIndex(table, name), exact: true }).check();
    }
    const previewIndexes = dialog.getByRole('button', { name: batch.previewIndexes, exact: true });
    const applyIndexes = dialog.getByRole('button', { name: batch.applyIndexes, exact: true });
    await previewIndexes.click();
    const sql = dialog.locator('pre');
    await expect(sql).toContainText('CREATE INDEX main."moved_lookup" ON "lookup_ready"');
    const plan = await sql.innerText();
    expect(plan.indexOf('DROP INDEX main."moved_lookup"')).toBeGreaterThanOrEqual(0);
    expect(plan.indexOf('DROP INDEX main."moved_lookup"')).toBeLessThan(plan.indexOf('CREATE INDEX main."moved_lookup"'));
    await setStructureScriptPath(info, targetPath);
    await dialog.getByRole('button', { name: structureScriptExportZh.exportSql, exact: true }).click();
    await expect(dialog.getByRole('alert')).toHaveText('导出目标属于已保存的SQLite数据库或日志文件，请选择其他文件');
    const indexScript = await saveSqliteStructureScript(dialog, info, '索引同步.sql', true);
    const replay = new DatabaseSync(':memory:');
    try {
      replay.exec('CREATE TABLE SKU(id INTEGER PRIMARY KEY, code TEXT); CREATE INDEX by_code ON SKU(code ASC);' +
        'CREATE INDEX moved_lookup ON SKU(code); CREATE TABLE lookup_ready(id INTEGER PRIMARY KEY, value TEXT)');
      replay.exec(indexScript);
      expect(replay.prepare("SELECT tbl_name FROM sqlite_schema WHERE name='moved_lookup'").get()?.tbl_name).toBe('lookup_ready');
      expect(replay.prepare("SELECT sql FROM sqlite_schema WHERE name='by_code'").get()?.sql).toContain('DESC');
    } finally { replay.close(); }
    expect(inspect()).toEqual(beforeComparison);
    await expect(applyIndexes).toBeDisabled();
    await dialog.getByLabel(batch.indexConfirmation, { exact: true }).fill('main');
    await applyIndexes.click();
    await expect(dialog.getByText('SQLite原生索引约束拒绝本批修改，原整批事务已确认回滚。', { exact: true })).toBeVisible();
    expect(inspect()).toEqual(beforeComparison);

    const repair = new DatabaseSync(targetPath);
    try { repair.exec("UPDATE lookup_ready SET value='不同' WHERE id=10"); } finally { repair.close(); }
    await previewIndexes.click();
    await dialog.getByLabel(batch.indexConfirmation, { exact: true }).fill('main');
    await applyIndexes.click();
    await expect(dialog.getByText('SQLite索引事务已确认提交。', { exact: true })).toBeVisible();
    expect(await page.evaluate(async () => (await window.dbark.invoke('tasks.list', {}))
      .find(task => task.kind === 'sqlite.indexes.apply')?.structureSyncReceipt)).toMatchObject({
      outcome: 'verified', tables: expect.arrayContaining([expect.objectContaining({ table: 'SKU', stage: 'verified' })]),
    });
    expect(inspect().objects.find(item => item.name === 'moved_lookup')?.tbl_name).toBe('lookup_ready');
    expect(inspect().objects.find(item => item.name === 'by_code')?.sql).toContain('DESC');
    await compare.click();
    await expect(dialog.getByText(batch.counts(2, 0, 2), { exact: true })).toBeVisible();
    await expect(dialog.getByText(batch.counts(1, 0, 2), { exact: true })).toBeVisible();

    const rejectedRow = new DatabaseSync(targetPath);
    try { rejectedRow.exec('UPDATE SKU SET code=NULL WHERE id=5'); } finally { rejectedRow.close(); }
    const beforeColumns = inspect();
    for (const [table, column] of [['lookup', 'memo'], ['sku', 'code']] as const) {
      await row(table).getByText(batch.columnChanges, { exact: true }).click();
      await row(table).getByRole('checkbox', { name: batch.selectColumn(table, column), exact: true }).check();
    }
    const previewColumns = dialog.getByRole('button', { name: batch.previewColumns, exact: true });
    const applyColumns = dialog.getByRole('button', { name: batch.applyColumns, exact: true });
    await previewColumns.click();
    await expect(sql).toContainText('ALTER TABLE main."SKU" ALTER COLUMN "code" SET NOT NULL');
    const columnPlan = await sql.innerText();
    expect(columnPlan.indexOf('ALTER TABLE main."lookup_ready" ADD COLUMN "memo"')).toBeGreaterThanOrEqual(0);
    expect(columnPlan.indexOf('ALTER TABLE main."lookup_ready" ADD COLUMN "memo"')).toBeLessThan(columnPlan.indexOf('ALTER TABLE main."SKU"'));
    const columnScript = await saveSqliteStructureScript(dialog, info, '字段同步.sql');
    expect(columnScript).toContain('ALTER TABLE main."lookup_ready" ADD COLUMN "memo"');
    expect(columnScript).toContain('ALTER TABLE main."SKU" ALTER COLUMN "code" SET NOT NULL');
    expect(inspect()).toEqual(beforeColumns);
    await expect(applyColumns).toBeDisabled();
    await dialog.getByLabel(batch.columnConfirmation, { exact: true }).fill('main');
    await applyColumns.click();
    await expect(dialog.getByText('SQLite原生字段约束拒绝本批修改，原整批事务已确认回滚。', { exact: true })).toBeVisible();
    const lastColumnTask = () => page.evaluate(async () => (await window.dbark.invoke('tasks.list', {}))
      .find(task => task.kind === 'sqlite.columns.apply')?.sqliteColumns);
    expect(await lastColumnTask()).toMatchObject({ tables: ['lookup_ready', 'SKU'], phase: 'rolled-back',
      requestedStatements: 2, completedStatements: 1, commitAcknowledged: false, rollbackAcknowledged: true });
    expect(inspect()).toEqual(beforeColumns);

    const repairNull = new DatabaseSync(targetPath);
    try { repairNull.exec("UPDATE SKU SET code='保留' WHERE id=5"); } finally { repairNull.close(); }
    await previewColumns.click();
    await dialog.getByLabel(batch.columnConfirmation, { exact: true }).fill('main');
    await applyColumns.click();
    await expect(dialog.getByText('SQLite字段事务已确认提交。', { exact: true })).toBeVisible();
    expect(await lastColumnTask()).toMatchObject({ tables: ['lookup_ready', 'SKU'], phase: 'committed',
      requestedStatements: 2, completedStatements: 2, commitAcknowledged: true });
    const storedColumns = new DatabaseSync(targetPath, { readOnly: true });
    try {
      expect(storedColumns.prepare('SELECT memo FROM lookup_ready ORDER BY id').all()).toEqual([{ memo: '批次' }, { memo: '批次' }]);
      expect(storedColumns.prepare(`SELECT "notnull" AS flag FROM pragma_table_xinfo('SKU') WHERE name='code'`).get()?.flag).toBe(1);
    } finally { storedColumns.close(); }
    await compare.click();
    await expect(dialog.getByText(batch.counts(1, 0, 2), { exact: true })).toBeVisible();
    await expect(dialog.getByText(batch.counts(0, 0, 2), { exact: true })).toBeVisible();
    await row('sku').getByRole('button', { name: batch.detail, exact: true }).click();
    const single = page.getByRole('dialog', { name: text.title, exact: true });
    await expect(single.getByLabel(text.source + text.table, { exact: true })).toHaveValue('sku');
    await expect(single.getByLabel(text.target + text.table, { exact: true })).toHaveValue('SKU');
    await single.getByLabel(text.scope, { exact: true }).selectOption('columns');
    await single.getByRole('button', { name: text.compare, exact: true }).click();
    await single.getByRole('checkbox', { name: text.selectColumn('note'), exact: true }).check();
    await single.getByRole('button', { name: text.previewColumns, exact: true }).click();
    await single.getByLabel(text.confirmation, { exact: true }).fill('main.SKU');
    await single.getByRole('button', { name: text.applyColumns, exact: true }).click();
    await expect(single.getByText('SQLite字段事务已确认提交。', { exact: true })).toBeVisible();
    await single.getByRole('button', { name: batch.back, exact: true }).click();
    await expect(pair('lookup')).toHaveText('lookup_ready');
    await expect(dialog.getByText(batch.counts(1, 0, 2), { exact: true })).toHaveCount(0);

    await compare.click();
    await expect(dialog.getByText(batch.counts(0, 0, 2), { exact: true })).toHaveCount(2);
    for (const [table, names] of [['lookup', ['lookup_trace', 'lookup_old']], ['sku', ['sku_note', 'sku_existing']]] as const) {
      await row(table).getByText(batch.triggerChanges, { exact: true }).click();
      for (const name of names) await row(table).getByRole('checkbox', { name: batch.selectTrigger(table, name), exact: true }).check();
    }
    const previewTriggers = dialog.getByRole('button', { name: batch.previewTriggers, exact: true });
    const applyTriggers = dialog.getByRole('button', { name: batch.applyTriggers, exact: true });
    async function acceptTriggerBatch() {
      await dialog.getByLabel(batch.triggerConfirmation, { exact: true }).fill('main');
      await expect(applyTriggers).toBeDisabled();
      for (const risk of ['definition-effects', 'native-validation', 'dependent-objects', 'drop-object'] as const)
        await dialog.getByRole('checkbox', { name: sqliteObjectsZh.acknowledgementLabels[risk], exact: true }).check();
      await applyTriggers.click();
    }
    const beforeTriggers = inspect();
    await previewTriggers.click();
    await expect(dialog.locator('pre')).toContainText('DROP TRIGGER main."lookup_old"');
    await expect(dialog.locator('pre')).toContainText('CREATE TRIGGER "sku_note"');
    await expect(dialog.locator('pre')).toContainText('ON "lookup_ready"');
    const triggerScript = await saveSqliteStructureScript(dialog, info, '触发器批次.sql');
    expect(triggerScript).toContain('DROP TRIGGER main."sku_existing"');
    expect(triggerScript).toContain('ON "lookup_ready"');
    expect(inspect()).toEqual(beforeTriggers);
    await acceptTriggerBatch();
    await expect(dialog.getByText(/目标触发器无法编译.*已确认整批回滚/)).toBeVisible();
    const lastTriggerTask = () => page.evaluate(async () => (await window.dbark.invoke('tasks.list', {}))
      .find(task => task.kind === 'sqlite.objects.apply')?.sqliteObjects);
    const triggerActions = [
      { name: 'lookup_trace', table: 'lookup_ready', action: 'create' }, { name: 'lookup_old', table: 'lookup_ready', action: 'drop' },
      { name: 'sku_existing', table: 'SKU', action: 'replace' }, { name: 'sku_note', table: 'SKU', action: 'create' },
    ];
    const rollback = await lastTriggerTask();
    expect(rollback).toMatchObject({ phase: 'rolled-back', requestedStatements: 5, completedStatements: 5, rollbackAcknowledged: true });
    expect(rollback?.triggers).toEqual(expect.arrayContaining(triggerActions));
    expect(inspect()).toEqual(beforeTriggers);

    const repairTrigger = new DatabaseSync(targetPath);
    try { repairTrigger.exec('CREATE TABLE trigger_log(value TEXT)'); } finally { repairTrigger.close(); }
    await previewTriggers.click();
    await acceptTriggerBatch();
    await expect(dialog.getByText(/SQLite对象事务已确认提交/)).toBeVisible();
    expect(await lastTriggerTask()).toMatchObject({ phase: 'committed', requestedStatements: 5, completedStatements: 5, commitAcknowledged: true });
    expect(await page.evaluate(async () => (await window.dbark.invoke('tasks.list', {}))
      .find(task => task.kind === 'sqlite.objects.apply')?.structureSyncReceipt)).toMatchObject({
      outcome: 'verified', tables: expect.arrayContaining([expect.objectContaining({ table: 'lookup_trace', kind: 'trigger', create: true })]),
    });
    const triggerCatalogue = inspect().objects;
    expect(triggerCatalogue.find(item => item.name === 'lookup_trace')?.tbl_name).toBe('lookup_ready');
    expect(triggerCatalogue.find(item => item.name === 'lookup_old')).toBeUndefined();
    expect(triggerCatalogue.find(item => item.name === 'sku_existing')?.sql).not.toContain('OLD.id+1');
    const log = new DatabaseSync(targetPath, { readOnly: true });
    try { expect(log.prepare('SELECT count(*) AS count FROM trigger_log').get()?.count).toBe(0); } finally { log.close(); }
    await compare.click();
    await expect(dialog.getByText(batch.counts(0, 0, 0), { exact: true })).toHaveCount(2);

    const addObsolete = new DatabaseSync(targetPath);
    try {
      addObsolete.exec(`ALTER TABLE lookup_ready ADD COLUMN old_lookup TEXT DEFAULT '旧值';
        ALTER TABLE SKU ADD COLUMN old_sku BLOB DEFAULT X'00FF';
        CREATE VIEW listing AS SELECT * FROM SKU;`);
    } finally { addObsolete.close(); }
    const beforeDrop = inspect();
    await compare.click();
    await expect(dialog.getByText(batch.counts(1, 0, 0), { exact: true })).toHaveCount(2);
    for (const [table, column] of [['lookup', 'old_lookup'], ['sku', 'old_sku']]) {
      await row(table).getByText(batch.columnChanges, { exact: true }).click();
      await row(table).getByRole('checkbox', { name: batch.selectColumn(table, column), exact: true }).check();
    }
    await previewColumns.click();
    await expect(dialog.getByText(text.dropColumnWarning(2), { exact: true })).toBeVisible();
    await expect(sql).toContainText('ALTER TABLE main."SKU" DROP COLUMN "old_sku"');
    const dropReview = await saveSqliteStructureScript(dialog, info, '删除字段审阅稿.sql');
    expect(dropReview).toContain('-- ALTER TABLE main."lookup_ready" DROP COLUMN "old_lookup"');
    expect(dropReview.trim().split('\n').every(line => !line || line.startsWith('-- '))).toBe(true);
    expect(inspect()).toEqual(beforeDrop);
    await dialog.getByLabel(batch.columnConfirmation, { exact: true }).fill('main');
    await expect(applyColumns).toBeDisabled();
    await dialog.getByLabel(batch.columnConfirmation, { exact: true }).fill('删除 main');
    await applyColumns.click();
    await expect(dialog.getByText(/删除字段会使视图输出.*原整批事务已确认回滚/)).toBeVisible();
    expect(await lastColumnTask()).toMatchObject({ phase: 'rolled-back', completedStatements: 2, rollbackAcknowledged: true });
    expect(inspect()).toEqual(beforeDrop);

    const settleView = new DatabaseSync(targetPath);
    try { settleView.exec('DROP VIEW listing; CREATE VIEW listing AS SELECT id,code,note FROM SKU'); } finally { settleView.close(); }
    await previewColumns.click();
    await dialog.getByLabel(batch.columnConfirmation, { exact: true }).fill('删除 main');
    await applyColumns.click();
    await expect(dialog.getByText('SQLite字段事务已确认提交。', { exact: true })).toBeVisible();
    const afterDrop = inspect();
    expect(afterDrop.objects.find(item => item.name === 'SKU')?.sql).not.toContain('old_sku');
    expect(afterDrop.objects.find(item => item.name === 'lookup_ready')?.sql).not.toContain('old_lookup');
    expect(afterDrop.rows).toEqual(beforeDrop.rows);
    expect(afterDrop.objects.filter(item => item.type === 'index' || item.type === 'trigger'))
      .toEqual(beforeDrop.objects.filter(item => item.type === 'index' || item.type === 'trigger'));
    await compare.click();
    await expect(dialog.getByText(batch.counts(0, 0, 0), { exact: true })).toHaveCount(2);

    await nameNewTable('child', 'child_new');
    await select('child').check();
    const preview = dialog.getByRole('button', { name: batch.preview, exact: true });
    const apply = dialog.getByRole('button', { name: batch.apply, exact: true });
    await preview.click();
    await expect(dialog.getByText('SQLite 跨文件单表复制不能自动重新绑定外部表的外键', { exact: false })).toBeVisible();
    await expect(apply).toBeDisabled();
    await pair('parent').click();
    await newTarget.fill('CHILD_NEW');
    await useNewTarget.click();
    await expect(dialog.getByText(batch.duplicateNewTargets, { exact: true })).toBeVisible();
    await newTarget.fill('parent_new');
    await useNewTarget.click();
    await expect(pair('parent')).toHaveText(batch.missingNamed('parent_new'));
    await select('parent').check();
    await preview.click();
    await expect(dialog.locator('pre')).toContainText('REFERENCES "parent_new"');
    await expect(dialog.locator('pre')).toContainText('CREATE TRIGGER "child_guard" BEFORE INSERT ON "child_new"');
    await includeMissingTriggers.uncheck();
    await expect(dialog.locator('pre')).toHaveCount(0);
    await expect(apply).toBeDisabled();
    await includeMissingTriggers.check();
    await preview.click();
    await expect(dialog.locator('pre')).toContainText('CREATE TRIGGER "child_guard" BEFORE INSERT ON "child_new"');
    expect(inspect().objects.some(item => item.name === 'child_new' || item.name === 'parent_new')).toBe(false);
    await dialog.getByLabel(batch.confirmation, { exact: true }).fill('main');
    await apply.click();
    await expect(dialog.getByText('已确认创建 2 张 SQLite 表，已复制 1 个触发器', { exact: true })).toBeVisible();
    await expect(pair('child')).toHaveText('child_new');
    await expect(pair('parent')).toHaveText('parent_new');
    await select('history').check();
    await preview.click();
    await expect(dialog.getByText('使用已有父表 lookup → lookup_ready', { exact: true })).toBeVisible();
    await expect(dialog.locator('pre')).toContainText('REFERENCES "lookup_ready"(id)');
    await expect(dialog.locator('pre')).toContainText('CREATE TRIGGER "history_track" AFTER INSERT ON "history_archive"');
    const createScript = await saveSqliteStructureScript(dialog, info, '补建缺表.sql');
    expect(createScript).toContain('REFERENCES "lookup_ready"(id)');
    expect(createScript).toContain('-- CREATE TRIGGER "history_track" AFTER INSERT ON "history_archive"');
    const reviewDb = new DatabaseSync(':memory:');
    try {
      reviewDb.exec(createScript);
      expect(reviewDb.prepare('SELECT name FROM sqlite_schema').all()).toEqual([]);
    } finally { reviewDb.close(); }
    const beforeHistory = inspect();
    expect(beforeHistory.objects.some(item => item.name === 'history_archive')).toBe(false);
    await dialog.getByLabel(batch.confirmation, { exact: true }).fill('main.history_archive');
    await apply.click();
    await expect(dialog.getByText(/复制的触发器无法编译.*整批事务已确认回滚/)).toBeVisible();
    expect(inspect()).toEqual(beforeHistory);
    const historyLog = new DatabaseSync(targetPath);
    try { historyLog.exec('CREATE TABLE history_log(value INTEGER)'); } finally { historyLog.close(); }
    await preview.click();
    await dialog.getByLabel(batch.confirmation, { exact: true }).fill('main.history_archive');
    await apply.click();
    await expect(dialog.getByText('SQLite表副本已确认创建，已复制 1 个触发器', { exact: true })).toBeVisible();
    await expect(pair('history')).toHaveText('history_archive');
    const verified = new DatabaseSync(targetPath, { readOnly: true });
    try {
      expect(verified.prepare('SELECT id FROM child_new').all()).toEqual([]);
      expect(verified.prepare('SELECT id FROM parent_new').all()).toEqual([]);
      expect(verified.prepare('SELECT "table" AS parent FROM pragma_foreign_key_list(\'child_new\')').get()?.parent).toBe('parent_new');
      expect(verified.prepare("SELECT count(*) AS n FROM pragma_index_list('child_new') WHERE origin='c'").get()?.n).toBe(1);
      expect(verified.prepare("SELECT tbl_name FROM sqlite_schema WHERE name='child_guard' AND type='trigger'").get()?.tbl_name).toBe('child_new');
      expect(verified.prepare("SELECT tbl_name FROM sqlite_schema WHERE name='history_track' AND type='trigger'").get()?.tbl_name).toBe('history_archive');
      expect(verified.prepare("SELECT count(*) AS n FROM pragma_table_info('SKU') WHERE name='note'").get()?.n).toBe(1);
      expect(verified.prepare('SELECT "table" AS parent FROM pragma_foreign_key_list(\'history_archive\')').get()?.parent).toBe('lookup_ready');
      expect(verified.prepare('SELECT id, value FROM lookup_ready ORDER BY id').all()).toEqual([{ id: 9, value: '相同' }, { id: 10, value: '不同' }]);
      expect(inspect().rows).toEqual(beforeComparison.rows);
    } finally { verified.close(); }
    const fireHistory = new DatabaseSync(targetPath);
    try {
      fireHistory.exec('INSERT INTO history_archive VALUES(1,9)');
      expect(fireHistory.prepare('SELECT * FROM history_log').all()).toEqual([{ value: 9 }]);
    } finally { fireHistory.close(); }
    await select('united').check();
    await compare.click();
    const united = row('united');
    await united.getByText(batch.indexChanges, { exact: true }).click();
    await expect(united.getByText(batch.indexNeedsColumns(['flag']), { exact: true })).toBeVisible();
    await united.getByRole('checkbox', { name: batch.selectIndex('united', 'united_flag'), exact: true }).check();
    await united.getByRole('checkbox', { name: batch.selectIndex('united', 'united_old'), exact: true }).check();
    await united.getByText(batch.triggerChanges, { exact: true }).click();
    await united.getByRole('checkbox', { name: batch.selectTrigger('united', 'united_trace'), exact: true }).check();
    const previewCombined = dialog.getByRole('button', { name: batch.previewStructure, exact: true });
    await expect(previewCombined).toBeDisabled();
    await expect(dialog.getByRole('button', { name: batch.previewIndexes, exact: true })).toBeDisabled();
    await united.getByText(batch.columnChanges, { exact: true }).click();
    await united.getByRole('checkbox', { name: batch.selectColumn('united', 'flag'), exact: true }).check();
    const beforeCombined = inspect();
    await previewCombined.click();
    await expect(dialog.getByText(batch.combinedCounts(1, 1), { exact: true })).toBeVisible();
    const combinedSql = await sql.innerText();
    expect(combinedSql.indexOf('DROP INDEX main."united_old"')).toBeLessThan(combinedSql.indexOf('ADD COLUMN "flag"'));
    expect(combinedSql.indexOf('ADD COLUMN "flag"')).toBeLessThan(combinedSql.indexOf('CREATE UNIQUE INDEX main."united_flag"'));
    expect(combinedSql.indexOf('CREATE TRIGGER "united_trace"')).toBeGreaterThan(combinedSql.indexOf('CREATE UNIQUE INDEX main."united_flag"'));
    const combinedReview = await saveSqliteStructureScript(dialog, info, '联合结构同步.sql');
    expect(combinedReview).toContain('-- CREATE TRIGGER "united_trace"');
    expect(combinedReview.trim().split('\n').every(line => !line || line.startsWith('-- '))).toBe(true);
    expect(inspect()).toEqual(beforeCombined);
    const applyCombined = dialog.getByRole('button', { name: batch.applyStructure, exact: true });
    async function confirmCombined() {
      await dialog.getByLabel(batch.structureConfirmation, { exact: true }).fill('main.united');
      await expect(applyCombined).toBeDisabled();
      for (const item of ['definition-effects', 'native-validation'] as const)
        await dialog.getByRole('checkbox', { name: sqliteObjectsZh.acknowledgementLabels[item], exact: true }).check();
      await applyCombined.click();
    }
    await confirmCombined();
    await expect(dialog.getByText('SQLite字段或索引约束拒绝本批修改，原整批事务已确认回滚。', { exact: true })).toBeVisible();
    expect(await lastColumnTask()).toMatchObject({ phase: 'rolled-back', completedStatements: 2, indexes: { added: 1, removed: 1 } });
    expect(inspect()).toEqual(beforeCombined);
    const supplyUniqueValue = new DatabaseSync(targetPath);
    try { supplyUniqueValue.exec('DELETE FROM united WHERE id=2'); } finally { supplyUniqueValue.close(); }
    await previewCombined.click();
    await confirmCombined();
    await expect(dialog.getByText(/SQLite触发器定义或引用.*整批结构变更已确认回滚/)).toBeVisible();
    expect(await lastColumnTask()).toMatchObject({ phase: 'rolled-back', completedStatements: 4, indexes: { added: 1, removed: 1 },
      triggers: [{ name: 'united_trace', table: 'united', action: 'create' }] });
    expect(inspect()).toEqual(beforeCombined);
    const logTable = new DatabaseSync(targetPath);
    try { logTable.exec('CREATE TABLE united_log(value TEXT)'); } finally { logTable.close(); }
    await select('united_details').check();
    await dialog.getByRole('button', { name: batch.previewMixed, exact: true }).click();
    await expect(dialog.getByText(batch.mixedCreateNames(['united_details']), { exact: true })).toBeVisible();
    const mixedSql = await sql.innerText();
    expect(mixedSql.indexOf('CREATE UNIQUE INDEX main."united_flag"')).toBeLessThan(mixedSql.indexOf('CREATE TABLE main."united_details"'));
    expect(mixedSql).toContain('REFERENCES "united"(flag)');
    expect(mixedSql).toContain('CREATE TRIGGER "united_details_trace"');
    const mixedReview = await saveSqliteStructureScript(dialog, info, '补建与已有表联合.sql');
    expect(mixedReview).toContain('-- CREATE TABLE main."united_details"');
    expect(inspect().objects.some(item => item.name === 'united_details')).toBe(false);
    await dialog.getByLabel(batch.mixedConfirmation, { exact: true }).fill('main');
    for (const item of ['definition-effects', 'native-validation'] as const)
      await dialog.getByRole('checkbox', { name: sqliteObjectsZh.acknowledgementLabels[item], exact: true }).check();
    await dialog.getByRole('button', { name: batch.applyMixed, exact: true }).click();
    await expect(dialog.getByText('SQLite结构同步事务已确认提交。', { exact: true })).toBeVisible();
    expect(await lastColumnTask()).toMatchObject({ phase: 'committed', createdTables: ['united_details'], createdStatements: 2,
      completedStatements: 6, indexes: { added: 1, removed: 1 },
      triggers: [{ name: 'united_trace', table: 'united', action: 'create' }] });
    await expect(pair('united_details')).toHaveText('united_details');
    const checkCombined = new DatabaseSync(targetPath, { readOnly: true });
    try {
      expect(checkCombined.prepare('SELECT id,flag FROM united').all()).toEqual([{ id: 1, flag: '共同' }]);
      expect(checkCombined.prepare('SELECT name FROM pragma_index_list(\'united\') WHERE origin=\'c\'').all()).toEqual([{ name: 'united_flag' }]);
      expect(checkCombined.prepare("SELECT tbl_name FROM sqlite_schema WHERE type='trigger' AND name='united_trace'").get()?.tbl_name).toBe('united');
      expect(checkCombined.prepare("SELECT tbl_name FROM sqlite_schema WHERE type='trigger' AND name='united_details_trace'").get()?.tbl_name).toBe('united_details');
      expect(checkCombined.prepare('SELECT "table" AS parent FROM pragma_foreign_key_list(\'united_details\')').get()?.parent).toBe('united');
      expect(checkCombined.prepare('SELECT value FROM united_log').all()).toEqual([]);
    } finally { checkCombined.close(); }

    await select('rebuild_a_parent').check();
    await select('rebuild_b_detail').check();
    await select('rebuild_c_aux').check();
    await select('rebuild_link').check();
    await includeMissingTriggers.check();
    const previewRebuiltCols = dialog.getByRole('button', { name: batch.previewMixed, exact: true });
    const applyRebuiltCols = dialog.getByRole('button', { name: batch.applyMixed, exact: true });
    async function previewBatchRebuild(expectRetainedFields = false) {
      await compare.click();
      for (const [table, index] of [
        ['rebuild_a_parent', 'rebuild_loaded'], ['rebuild_b_detail', 'rebuild_amount'], ['rebuild_c_aux', 'rebuild_loaded'],
      ] as const) {
        await row(table).getByText(batch.indexChanges, { exact: true }).click();
        await row(table).getByRole('checkbox', { name: batch.selectIndex(table, index), exact: true }).check();
      }
      await row('rebuild_a_parent').getByRole('checkbox', { name: batch.selectIndex('rebuild_a_parent', 'rebuild_computed'), exact: true }).check();
      await row('rebuild_a_parent').getByText(batch.triggerChanges, { exact: true }).click();
      await row('rebuild_a_parent').getByRole('checkbox', { name: batch.selectTrigger('rebuild_a_parent', 'rebuild_trace'), exact: true }).check();
      const rebuildFields = [
        ['rebuild_a_parent', ['qty', 'loaded_at', 'computed']], ['rebuild_b_detail', ['amount']], ['rebuild_c_aux', ['obsolete']],
      ] as const;
      for (const [table] of rebuildFields)
        await row(table).getByText(batch.columnChanges, { exact: true }).click();
      if (expectRetainedFields) {
        const required = row('rebuild_a_parent').getByRole('checkbox', { name: batch.selectColumn('rebuild_a_parent', 'loaded_at'), exact: true });
        await expect(required).toBeChecked();
        await required.uncheck();
      }
      await expect(previewRebuiltCols).toBeDisabled();
      for (const [table, fields] of rebuildFields) {
        for (const field of fields) await row(table).getByRole('checkbox', { name: batch.selectColumn(table, field), exact: true }).check();
      }
      const before = inspect();
      await previewRebuiltCols.click();
      await expect(row('rebuild_a_parent').getByText(/新增存储生成列/)).toBeVisible();
      await expect(dialog.getByText(batch.combinedCounts(3, 1), { exact: true })).toBeVisible();
      await expect(dialog.getByText(batch.mixedCreateNames(['rebuild_link']), { exact: true })).toBeVisible();
      await expect(dialog.getByText(text.dropColumnWarning(1), { exact: true })).toBeVisible();
      await expect(dialog.locator('ol > li')).toHaveText(['rebuild_a_parent', 'rebuild_b_detail', 'rebuild_c_aux']);
      await expect(dialog.locator('.pg-create-sql')).toContainText('CURRENT_TIMESTAMP');
      const sql = await dialog.locator('.pg-create-sql').innerText();
      expect(sql).toMatch(/^DROP TRIGGER main\."rebuild_trace";\s+DROP INDEX main\."rebuild_loaded"/);
      expect(sql.indexOf('CREATE UNIQUE INDEX main."rebuild_amount"')).toBeLessThan(sql.indexOf('AFTER UPDATE OF loaded_at ON "rebuild_a_parent"'));
      expect(sql.indexOf('CREATE UNIQUE INDEX main."rebuild_loaded"')).toBeLessThan(sql.indexOf('CREATE TABLE main."rebuild_link"'));
      expect(sql).toContain('ALTER TABLE main."rebuild_c_aux" DROP COLUMN "obsolete"');
      expect(sql).toContain('CREATE INDEX main."rebuild_computed" ON "rebuild_a_parent"');
      expect(sql).toContain('REFERENCES "rebuild_a_parent"(loaded_at)');
      expect(sql).toContain('CREATE TRIGGER "rebuild_link_trace"');
      expect(sql).toContain("INSERT INTO rebuild_audit VALUES(NEW.loaded_at || ':' || NEW.qty)");
      expect(inspect()).toEqual(before);
      await expect(applyRebuiltCols).toBeDisabled();
      await dialog.getByLabel(batch.mixedConfirmation, { exact: true }).fill('删除 main');
      await expect(applyRebuiltCols).toBeDisabled();
      for (const item of ['definition-effects', 'native-validation', 'dependent-objects'] as const)
        await dialog.getByRole('checkbox', { name: sqliteObjectsZh.acknowledgementLabels[item], exact: true }).check();
      await dialog.getByLabel(batch.mixedConfirmation, { exact: true }).fill('main');
      await expect(applyRebuiltCols).toBeDisabled();
      await dialog.getByLabel(batch.mixedConfirmation, { exact: true }).fill('删除 main');
      await applyRebuiltCols.click();
    }
    const beforeRebuild = inspect();
    await previewBatchRebuild();
    await expect(dialog.getByText(/SQLite重建事务已确认整批回滚.*触发器无法按最终结构编译/)).toBeVisible();
    expect(inspect()).toEqual(beforeRebuild);
    const installAudit = new DatabaseSync(targetPath);
    try {
      expect(installAudit.prepare('SELECT id,hex(obsolete) AS data FROM rebuild_c_aux').all()).toEqual([{ id: 50, data: '00FF' }]);
      installAudit.exec('CREATE TABLE rebuild_audit(message TEXT)');
    } finally { installAudit.close(); }
    await previewBatchRebuild(true);
    await expect(dialog.getByText('SQLite重建事务已确认提交。', { exact: true })).toBeVisible();
    await expect(pair('rebuild_link')).toHaveText('rebuild_link');
    const afterRebuild = new DatabaseSync(targetPath, { readOnly: true });
    try {
      expect(afterRebuild.prepare('SELECT id,qty,loaded_at FROM rebuild_a_parent').all()).toEqual([
        { id: 19, qty: 2, loaded_at: expect.stringMatching(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/) },
      ]);
      expect(afterRebuild.prepare('SELECT computed FROM rebuild_a_parent INDEXED BY rebuild_computed').all()).toEqual([{ computed: 4 }]);
      expect(afterRebuild.prepare("SELECT hidden FROM pragma_table_xinfo('rebuild_a_parent') WHERE name='computed'").get())
        .toEqual({ hidden: 3 });
      expect(afterRebuild.prepare('SELECT id,parent,amount,typeof(amount) AS storage FROM rebuild_b_detail ORDER BY id').all()).toEqual([
        { id: 23, parent: 19, amount: 0.5, storage: 'real' }, { id: 24, parent: 19, amount: 1.5, storage: 'real' },
      ]);
      expect(afterRebuild.prepare("SELECT name,tbl_name FROM sqlite_schema WHERE name IN ('rebuild_loaded','rebuild_amount') ORDER BY name").all())
        .toEqual([{ name: 'rebuild_amount', tbl_name: 'rebuild_b_detail' }, { name: 'rebuild_loaded', tbl_name: 'rebuild_a_parent' }]);
      expect(afterRebuild.prepare("SELECT name FROM pragma_index_xinfo('rebuild_loaded') WHERE \"key\"=1").all()).toEqual([{ name: 'loaded_at' }]);
      expect(afterRebuild.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
      expect(afterRebuild.prepare('SELECT id FROM rebuild_link').all()).toEqual([]);
      expect(afterRebuild.prepare('SELECT * FROM rebuild_c_aux').all()).toEqual([{ id: 50 }]);
      expect(afterRebuild.prepare("SELECT tbl_name FROM sqlite_schema WHERE name='rebuild_link_trace' AND type='trigger'").get())
        .toEqual({ tbl_name: 'rebuild_link' });
      expect(afterRebuild.prepare(`SELECT "table" AS parent, "to" AS parent_column FROM pragma_foreign_key_list('rebuild_link')`).all())
        .toEqual([{ parent: 'rebuild_a_parent', parent_column: 'loaded_at' }]);
      expect(afterRebuild.prepare('SELECT message FROM rebuild_audit').all()).toEqual([]);
    } finally { afterRebuild.close(); }
    const fireRebuildTrigger = new DatabaseSync(targetPath);
    try {
      fireRebuildTrigger.exec("UPDATE rebuild_a_parent SET loaded_at='回写' WHERE id=19");
      expect(fireRebuildTrigger.prepare('SELECT message FROM rebuild_audit').all()).toEqual([{ message: '回写:2' }]);
    } finally { fireRebuildTrigger.close(); }
    expect(readFileSync(sourcePath)).toEqual(sourceBytes);
    expect(pageErrors).toEqual([]);
    await dialog.getByRole('button', { name: text.close, exact: true }).click();
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  }
});

test('SQLite 多表结构比较递归补选并同批补建表和视图', async ({}, info) => {
  if (process.env.DBARK_INTEGRATION_ENABLED !== '0' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL)
    throw Error('只允许离线 SQLite 源码验收');
  const sourcePath = join(realpathSync(dataDir), '表和视图来源.sqlite'), targetPath = join(realpathSync(dataDir), '表和视图目标.sqlite');
  const source = new DatabaseSync(sourcePath), target = new DatabaseSync(targetPath);
  try {
    source.exec(`CREATE TABLE records(id INTEGER PRIMARY KEY, code_id INTEGER);
      INSERT INTO records VALUES(9,7);
      CREATE TABLE codes(id INTEGER PRIMARY KEY,label TEXT);
      INSERT INTO codes VALUES(7,'来源标签');
      CREATE TABLE shared(value TEXT);
      CREATE TABLE markers(id INTEGER PRIMARY KEY);
      CREATE VIEW detail("条目", "备注") AS SELECT r.id,codes.label FROM records r JOIN codes ON r.code_id=codes.id LEFT JOIN markers m ON m.id=r.id;
      CREATE VIEW overview AS SELECT "条目", "备注" FROM detail;
      CREATE VIEW wrong_shape AS SELECT * FROM shared;`);
    target.exec(`CREATE TABLE codes_archive(id INTEGER PRIMARY KEY,label TEXT);
      INSERT INTO codes_archive VALUES(7,'目标标签');
      CREATE TABLE shared(value TEXT,extra TEXT);
      CREATE INDEX detail ON codes_archive(label);
      CREATE INDEX markers ON codes_archive(id);
      CREATE VIEW overview AS SELECT 0 AS unrelated;`);
  } finally { source.close(); target.close(); }
  const sourceBytes = readFileSync(sourcePath), targetBytes = readFileSync(targetPath);
  try {
    const dialog = await openBatchFromFiles(sourcePath, targetPath);
    const pair = (name: string) => dialog.getByRole('button', { name: batch.pair(name), exact: true });
    await pair('codes').click();
    await dialog.getByLabel(batch.targetChoice, { exact: true }).selectOption('codes_archive');
    await pair('records').click();
    await dialog.getByLabel(batch.newTargetName, { exact: true }).fill('records_archive');
    await dialog.getByRole('button', { name: batch.useNewTarget, exact: true }).click();
    const selectRecords = dialog.getByRole('checkbox', { name: batch.select('records'), exact: true });
    await expect(selectRecords).not.toBeChecked();
    await dialog.getByText(batch.missingViews, { exact: true }).click();
    const view = (name: string) => dialog.getByRole('checkbox', { name: batch.selectView(name), exact: true });
    for (const name of ['overview', 'wrong_shape']) await view(name).check();
    const newView = (name: string) => dialog.getByLabel(batch.newViewName(name), { exact: true });
    await newView('overview').fill('overview_archive');
    await dialog.getByRole('button', { name: batch.includeDependencies, exact: true }).click();
    const added = dialog.getByRole('status').filter({ hasText: batch.dependenciesAdded(2, 1) });
    await expect.poll(async () => await added.isVisible() ? '已补选' : (await dialog.getByRole('alert').allTextContents()).join('；')).toBe('已补选');
    await expect(added).toContainText(batch.dependencyTargetsRequired(2));
    await expect(selectRecords).toBeChecked();
    await expect(pair('records')).toContainText('records_archive');
    await expect(view('detail')).toBeChecked();
    await expect(newView('detail')).toHaveValue('');
    await expect(pair('markers')).toHaveText(batch.dependencyTargetRequired);
    await pair('markers').click();
    await dialog.getByLabel(batch.newTargetName, { exact: true }).fill('markers_archive');
    await dialog.getByRole('button', { name: batch.useNewTarget, exact: true }).click();
    await newView('detail').fill('records_archive');
    const preview = dialog.getByRole('button', { name: batch.previewObjects, exact: true });
    await expect(preview).toBeDisabled();
    await expect(dialog.getByText(batch.duplicateObjectTargets, { exact: true })).toBeVisible();
    await newView('detail').fill('detail_archive');

    await dialog.getByText(profiles.title, { exact: true }).click();
    await dialog.getByLabel(profiles.name, { exact: true }).fill('归档表与视图');
    await dialog.getByRole('button', { name: profiles.add, exact: true }).click();
    await expect(dialog.getByText(profiles.saved, { exact: true })).toBeVisible();
    await view('detail').uncheck();
    await dialog.getByLabel(profiles.select, { exact: true }).selectOption('归档表与视图');
    await dialog.getByRole('button', { name: profiles.apply, exact: true }).click();
    await expect(newView('detail')).toHaveValue('detail_archive');
    await expect(pair('codes')).toHaveText('codes_archive');

    const apply = dialog.getByRole('button', { name: batch.applyObjects, exact: true });
    const confirmation = dialog.getByLabel(batch.objectConfirmation, { exact: true });
    await preview.click();
    await expect(dialog.locator('pre')).toContainText('JOIN "codes_archive" AS "codes"');
    await expect(dialog.locator('pre')).toContainText('FROM "detail_archive" AS "detail"');
    expect(readFileSync(targetPath)).toEqual(targetBytes);
    await confirmation.fill('main');
    await apply.click();
    await expect(dialog.getByRole('status').filter({ hasText: '输出列与来源不一致' })).toContainText('已确认回滚');
    expect(readFileSync(targetPath)).toEqual(targetBytes);

    await view('wrong_shape').uncheck();
    await preview.click();
    await expect(dialog.getByText(batch.createViewName('overview_archive'), { exact: true })).toBeVisible();
    const script = await saveSqliteStructureScript(dialog, info, '表和视图同步.sql');
    expect(script).toContain('-- CREATE VIEW main."overview_archive"');
    await confirmation.fill('main');
    await apply.click();
    await expect(dialog.getByRole('status').filter({ hasText: '已确认创建 2 个 SQLite 视图' })).toBeVisible();
    await expect(pair('records')).toHaveText('records_archive');
    const check = new DatabaseSync(targetPath);
    try {
      expect(check.prepare('SELECT * FROM records_archive').all()).toEqual([]);
      expect(check.prepare('SELECT * FROM markers_archive').all()).toEqual([]);
      check.exec('INSERT INTO records_archive VALUES(18,7)');
      expect(check.prepare('SELECT * FROM overview_archive').all()).toEqual([{ 条目: 18, 备注: '目标标签' }]);
      expect(check.prepare('SELECT * FROM overview').all()).toEqual([{ unrelated: 0 }]);
      expect(check.prepare("SELECT type FROM sqlite_schema WHERE name='detail'").all()).toEqual([{ type: 'index' }]);
    } finally { check.close(); }

    await dialog.getByText(batch.missingViews, { exact: true }).click();
    await view('detail').check();
    await newView('detail').fill('detail_extra');
    await preview.click();
    await confirmation.fill('main.detail_extra');
    await apply.click();
    await expect(dialog.getByRole('status').filter({ hasText: '已确认创建 1 个 SQLite 视图' })).toBeVisible();
    const readBack = new DatabaseSync(targetPath, { readOnly: true });
    try { expect(readBack.prepare('SELECT * FROM detail_extra').all()).toEqual([{ 条目: 18, 备注: '目标标签' }]); }
    finally { readBack.close(); }
    expect(readFileSync(sourcePath)).toEqual(sourceBytes);
    expect(pageErrors).toEqual([]);
    await dialog.getByRole('button', { name: text.close, exact: true }).click();
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  }
});

test('SQLite 从结构比较补建缺表并复制数据，按表配对核对依赖', async ({}, info) => {
  if (process.env.DBARK_INTEGRATION_ENABLED !== '0' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL)
    throw Error('只允许离线 SQLite 源码验收');
  const sourcePath = join(realpathSync(dataDir), '缺表数据来源.sqlite'), targetPath = join(realpathSync(dataDir), '缺表数据目标.sqlite');
  const source = new DatabaseSync(sourcePath), target = new DatabaseSync(targetPath);
  try {
    source.exec(`CREATE TABLE categories(id INTEGER PRIMARY KEY, label TEXT);
      INSERT INTO categories VALUES(7,'来源父表');
      CREATE TABLE records(id INTEGER PRIMARY KEY, code_id INTEGER REFERENCES categories(id), payload BLOB);
      INSERT INTO records VALUES(9,7,X'AA'),(9223372036854775807,7,X'00FF');
      CREATE TABLE tags(id INTEGER PRIMARY KEY, record_id INTEGER REFERENCES records(id));
      INSERT INTO tags VALUES(4,9223372036854775807);
      CREATE TRIGGER records_guard BEFORE INSERT ON records WHEN length(NEW.payload)>1
        BEGIN SELECT RAISE(ABORT,'拒绝新增长数据'); END;
      CREATE VIEW summary AS SELECT CAST(records.id AS TEXT) AS code, categories.label
        FROM records JOIN categories ON categories.id=records.code_id;`);
    target.exec(`CREATE TABLE categories_archive(id INTEGER PRIMARY KEY,label TEXT);
      INSERT INTO categories_archive VALUES(8,'目标已有记录');`);
  } finally { source.close(); target.close(); }
  const initialTarget = readFileSync(targetPath);
  const changePayload = (id: bigint, payload: Uint8Array) => {
    const db = new DatabaseSync(sourcePath);
    try { db.prepare('UPDATE records SET payload=? WHERE id=?').run(payload, id); }
    finally { db.close(); }
  };
  try {
    const dialog = await openBatchFromFiles(sourcePath, targetPath);
    const button = (name: string) => dialog.getByRole('button', { name, exact: true });
    const select = (table: string) => dialog.getByRole('checkbox', { name: batch.select(table), exact: true });
    const rename = async (table: string, name: string) => {
      await button(batch.pair(table)).click();
      await dialog.getByLabel(batch.newTargetName, { exact: true }).fill(name);
      await button(batch.useNewTarget).click();
    };
    await button(batch.pair('categories')).click();
    await dialog.getByLabel(batch.targetChoice, { exact: true }).selectOption('categories_archive');
    await rename('records', 'records_archive');
    await rename('tags', 'tags_archive');
    await select('records').check();
    await dialog.getByRole('checkbox', { name: batch.includeMissingTriggers, exact: true }).check();
    await filterMissingTable(dialog, 'records', 'eq', '9223372036854775807', button(batch.previewData));
    await button(batch.previewData).click();
    const confirmation = dialog.getByLabel(batch.copyConfirmation, { exact: true });
    const apply = button(batch.applyData);
    await expect(confirmation).toHaveAttribute('placeholder', 'main.records_archive');
    await expect(dialog.locator('pre')).toContainText('INSERT OR ABORT INTO main."records_archive"');
    await expect(dialog.getByRole('list', { name: batch.copyDataReview })).toContainText(batch.copyDataConditions(1));
    await expect(button(structureScriptExportZh.exportSql)).toHaveCount(0);
    expect(readFileSync(targetPath)).toEqual(initialTarget);

    changePayload(9223372036854775807n, Buffer.from([0xfe, 0xff]));
    const editedSource = readFileSync(sourcePath);
    await confirmation.fill('main.records_archive');
    await apply.click();
    await expect(dialog.getByRole('status').filter({ hasText: '待复制的来源记录已变化' })).toContainText('已确认回滚');
    expect(await page.evaluate(async () => (await window.dbark.invoke('tasks.list', {}))
      .find(task => task.kind === 'sqlite.tableCreate.apply')?.sqliteCreate))
      .toMatchObject({ completedStatements: 0, rollbackAcknowledged: true, commitMayHaveBeenSent: false });
    expect(readFileSync(targetPath)).toEqual(initialTarget);
    expect(readFileSync(sourcePath)).toEqual(editedSource);
    changePayload(9223372036854775807n, Buffer.from([0, 0xff]));

    await select('tags').check();
    await dialog.getByText(batch.missingViews, { exact: true }).click();
    await dialog.getByRole('checkbox', { name: batch.selectView('summary'), exact: true }).check();
    await dialog.getByText(profiles.title, { exact: true }).click();
    await dialog.getByLabel(profiles.name, { exact: true }).fill('筛选归档');
    await button(profiles.add).click();
    await expect(dialog.getByText(profiles.saved, { exact: true })).toBeVisible();
    const exported = await roundTripCompareProfile(dialog, desktop, info, { filename: 'structure-copy-filter.json',
      savedName: '筛选归档', importedName: '重载筛选归档', sourceId: 'batch-source', targetId: 'batch-target' });
    expect(exported.profile.configuration).toMatchObject({ pairs: expect.arrayContaining([
      expect.objectContaining({ source: 'records', copyData: { mode: 'data', sourceFilter: {
        mode: 'and', filters: [{ column: 'id', operator: 'eq', value: { kind: 'integer', value: '9223372036854775807' } }],
      } } }),
    ]) });
    await dialog.getByLabel(batch.copyDataScope('records'), { exact: true }).selectOption('all');
    await dialog.getByLabel(profiles.select, { exact: true }).selectOption('重载筛选归档');
    await button(profiles.apply).click();
    await expect(dialog.getByText(profiles.applied, { exact: true })).toBeVisible();
    await expect(dialog.getByLabel(batch.copyDataScope('records'), { exact: true })).toHaveValue('filtered');
    await button(batch.previewObjects).click();
    await expect(dialog.locator('pre')).toContainText('CREATE VIEW main."summary"');
    await expect(dialog.locator('pre')).not.toContainText('INSERT OR ABORT');
    await expect(button(structureScriptExportZh.exportSql)).toBeVisible();
    await dialog.getByLabel(batch.objectConfirmation, { exact: true }).fill('main');
    await button(batch.previewData).click();
    await expect(dialog.locator('pre')).toContainText('REFERENCES "categories_archive"');
    await expect(dialog.locator('pre')).toContainText('REFERENCES "records_archive"');
    await expect(dialog.locator('pre')).toContainText('JOIN "categories_archive" AS "categories"');
    await expect(confirmation).toHaveValue('');
    await expect(apply).toBeDisabled();
    await confirmation.fill('main');
    await apply.click();
    await expect(dialog.getByRole('status').filter({ hasText: '已确认回滚' })).toBeVisible();
    expect(readFileSync(targetPath)).toEqual(initialTarget);

    const seed = new DatabaseSync(targetPath);
    try { seed.exec("INSERT INTO categories_archive VALUES(7,'目标配对标签')"); } finally { seed.close(); }
    await button(batch.previewData).click();
    await expect(confirmation).toBeVisible();
    changePayload(9n, Buffer.from([0xde, 0xad]));
    const sourceBytes = readFileSync(sourcePath);
    await confirmation.fill('main');
    await apply.click();
    await expect(dialog.getByRole('status').filter({ hasText: '已复制 2 行' })).toContainText('已确认创建 1 个 SQLite 视图');
    expect(await page.evaluate(async () => (await window.dbark.invoke('tasks.list', {}))
      .find(task => task.kind === 'sqlite.tableCreate.apply'))).toMatchObject({
      dataTransferReceipt: { outcome: 'completed' }, structureSyncReceipt: { outcome: 'verified', tables: expect.arrayContaining([
        expect.objectContaining({ table: 'records_archive', create: true, source: expect.objectContaining({ table: 'records' }) }),
        expect.objectContaining({ table: 'summary', kind: 'view', create: true }),
      ]) },
    });
    await expect(button(batch.pair('records'))).toHaveText('records_archive');
    await expect(button(batch.pair('tags'))).toHaveText('tags_archive');
    const inspect = new DatabaseSync(targetPath);
    try {
      expect(inspect.prepare('SELECT code_id,hex(payload) AS payload FROM records_archive').all()).toEqual([{ code_id: 7, payload: '00FF' }]);
      expect(inspect.prepare('SELECT id,CAST(record_id AS TEXT) AS record FROM tags_archive').all())
        .toEqual([{ id: 4, record: '9223372036854775807' }]);
      expect(inspect.prepare('SELECT * FROM summary').all()).toEqual([{ code: '9223372036854775807', label: '目标配对标签' }]);
      expect(inspect.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
      expect(() => inspect.exec("INSERT INTO records_archive VALUES(10,7,X'AABB')")).toThrow('拒绝新增长数据');
    } finally { inspect.close(); }
    expect(readFileSync(sourcePath)).toEqual(sourceBytes);
    expect(pageErrors).toEqual([]);
    await button(text.close).click();
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  }
});

test('SQLite 同批修改已有表和补建表数据及视图，原生 ALTER 和重建均原子提交', async ({}, info) => {
  if (process.env.DBARK_INTEGRATION_ENABLED !== '0' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL)
    throw Error('只允许离线 SQLite 源码验收');
  const sourcePath = join(realpathSync(dataDir), '联合结构来源.sqlite');
  const targetPath = join(realpathSync(dataDir), '联合结构目标.sqlite');
  const source = new DatabaseSync(sourcePath), target = new DatabaseSync(targetPath);
  try {
    source.exec(`CREATE TABLE orders(id INTEGER PRIMARY KEY, memo TEXT DEFAULT '同步');
      INSERT INTO orders(id) VALUES(7);
      CREATE VIEW order_summary AS SELECT id, memo FROM orders;
      CREATE TABLE order_notes(id INTEGER PRIMARY KEY, order_id INTEGER REFERENCES orders(id), payload BLOB);
      INSERT INTO order_notes VALUES(9007199254740993,7,X'00FF'),(9007199254740995,7,NULL),(9,7,NULL);
      CREATE TABLE order_flags(id INTEGER PRIMARY KEY);
      INSERT INTO order_flags VALUES(1),(2);
      CREATE TABLE order_template(id INTEGER PRIMARY KEY);
      INSERT INTO order_template VALUES(1);
      CREATE TABLE order_note_log(id INTEGER);
      CREATE TRIGGER order_note_added AFTER INSERT ON order_notes BEGIN
        INSERT INTO order_note_log VALUES(new.id);
      END;
      CREATE TABLE totals(id INTEGER PRIMARY KEY, amount INTEGER DEFAULT 12);
      INSERT INTO totals(id) VALUES(1),(2);
      CREATE TABLE labels(id INTEGER PRIMARY KEY REFERENCES totals(id), label TEXT);
      INSERT INTO labels VALUES(1,'来自源表'),(2,'被筛除');
      CREATE VIEW total_summary AS SELECT t.amount, l.label FROM totals t JOIN labels l ON t.id=l.id;
      CREATE TABLE skew(value TEXT);
      CREATE VIEW wrong_shape AS SELECT * FROM skew;`);
    target.exec(`CREATE TABLE orders_target(id INTEGER PRIMARY KEY);
      INSERT INTO orders_target VALUES(7);
      CREATE TABLE order_note_log(id INTEGER);
      CREATE TABLE totals(id INTEGER PRIMARY KEY, amount INTEGER DEFAULT 6);
      INSERT INTO totals VALUES(1,5);
      CREATE VIEW stable_total AS SELECT amount FROM totals;
      CREATE TABLE skew(value TEXT, extra TEXT);`);
  } finally { source.close(); target.close(); }
  function inspect() {
    const db = new DatabaseSync(targetPath, { readOnly: true });
    try {
      return { objects: db.prepare('SELECT type,name,sql FROM sqlite_schema ORDER BY name').all(),
        orders: db.prepare('SELECT * FROM orders_target').all(), totals: db.prepare('SELECT * FROM totals').all() };
    } finally { db.close(); }
  }
  try {
    const dialog = await openBatchFromFiles(sourcePath, targetPath);
    const pair = (name: string) => dialog.getByRole('button', { name: batch.pair(name), exact: true });
    const table = (name: string) => dialog.getByRole('checkbox', { name: batch.select(name), exact: true });
    const view = (name: string) => dialog.getByRole('checkbox', { name: batch.selectView(name), exact: true });
    const preview = dialog.getByRole('button', { name: batch.previewMixedData, exact: true });
    const apply = dialog.getByRole('button', { name: batch.applyMixedData, exact: true });
    const confirmation = dialog.getByLabel(batch.mixedConfirmation, { exact: true });
    const sql = dialog.locator('pre');
    const status = dialog.getByRole('status');
    async function chooseColumn(name: string, field: string) {
      await dialog.getByRole('button', { name: batch.compare, exact: true }).click();
      const row = dialog.getByRole('row').filter({ has: page.getByRole('button', { name: batch.pair(name), exact: true }) });
      await row.getByText(batch.columnChanges, { exact: true }).click();
      await row.getByRole('checkbox', { name: batch.selectColumn(name, field), exact: true }).check();
    }
    async function commit() {
      await expect(apply).toBeDisabled();
      await confirmation.fill('main');
      await apply.click();
    }
    await pair('orders').click();
    await dialog.getByLabel(batch.targetChoice, { exact: true }).selectOption('orders_target');
    await table('orders').check();
    await chooseColumn('orders', 'memo');
    await table('order_notes').check();
    await table('order_flags').check();
    await table('order_template').check();
    await dialog.getByLabel(batch.copyDataScope('order_template'), { exact: true }).selectOption('structure');
    await filterMissingTable(dialog, 'order_notes', 'gt', '9007199254740992', preview);
    await dialog.getByRole('checkbox', { name: batch.includeMissingTriggers, exact: true }).check();
    await dialog.getByText(batch.missingViews, { exact: true }).click();
    await view('order_summary').check();
    await view('wrong_shape').check();
    const original = inspect();
    await preview.click();
    await expect(sql).toContainText('FROM "orders_target" AS "orders"');
    await expect(sql).toContainText('INSERT OR ABORT INTO main."order_notes"');
    await expect(dialog.getByRole('list', { name: batch.copyDataReview }).getByRole('listitem')).toHaveText([
      'order_flags · ' + batch.copyDataModes.all, 'order_notes · ' + batch.copyDataConditions(1),
      'order_template · ' + batch.copyDataModes.structure,
    ]);
    const nativeSql = await sql.innerText();
    expect(nativeSql.indexOf('INSERT OR ABORT INTO main."order_notes"')).toBeLessThan(nativeSql.indexOf('CREATE VIEW main."order_summary"'));
    expect(nativeSql.indexOf('CREATE VIEW main."order_summary"')).toBeLessThan(nativeSql.indexOf('CREATE TRIGGER "order_note_added"'));
    expect(inspect()).toEqual(original);
    const changeSource = (sql: string) => {
      const db = new DatabaseSync(sourcePath);
      try { db.exec(sql); } finally { db.close(); }
    };
    changeSource('UPDATE order_flags SET id=3 WHERE id=2');
    await commit();
    await expect(status.filter({ hasText: '来源目录或记录内容已变化' })).toContainText('已确认整批回滚');
    expect(await page.evaluate(async () => (await window.dbark.invoke('tasks.list', {}))
      .find(task => task.kind === 'sqlite.columns.apply')?.sqliteColumns))
      .toMatchObject({ completedStatements: 0, rollbackAcknowledged: true, commitMayHaveBeenSent: false });
    expect(inspect()).toEqual(original);
    changeSource('UPDATE order_flags SET id=2 WHERE id=3');

    await preview.click();
    await expect(sql).toContainText('INSERT OR ABORT INTO main."order_notes"');
    changeSource('UPDATE order_notes SET id=9007199254740996 WHERE id=9007199254740995');
    const sourceBytes = readFileSync(sourcePath);
    await commit();
    await expect(status.filter({ hasText: '来源目录或记录内容已变化' })).toContainText('已确认整批回滚');
    expect(await page.evaluate(async () => (await window.dbark.invoke('tasks.list', {}))
      .find(task => task.kind === 'sqlite.columns.apply')?.sqliteColumns))
      .toMatchObject({ completedStatements: 0, rollbackAcknowledged: true, commitMayHaveBeenSent: false });
    expect(inspect()).toEqual(original);

    await preview.click();
    await commit();
    await expect(status.filter({ hasText: 'wrong_shape' })).toContainText('已确认整批回滚');
    expect(inspect()).toEqual(original);

    await view('wrong_shape').uncheck();
    await preview.click();
    await expect(sql).toContainText('ALTER TABLE main."orders_target" ADD COLUMN "memo"');
    expect(await saveSqliteStructureScript(dialog, info, '更改字段并补建视图.sql')).toContain('-- CREATE VIEW main."order_summary"');
    await commit();
    await expect(status.filter({ hasText: 'SQLite结构同步事务已确认提交。' })).toBeVisible();
    const columnFact = await page.evaluate(async () => (await window.dbark.invoke('tasks.list', {}))
      .find(task => task.kind === 'sqlite.columns.apply')?.sqliteColumns);
    expect(columnFact).toMatchObject({ createdTables: ['order_flags', 'order_notes', 'order_template'],
      createdDataTables: ['order_flags', 'order_notes'], createdViews: ['order_summary'], copyCreatedTableData: true,
      createdStatements: 8, completedStatements: 9, commitAcknowledged: true });
    expect(await page.evaluate(async () => (await window.dbark.invoke('tasks.list', {}))
      .find(task => task.kind === 'sqlite.columns.apply')?.structureSyncReceipt)).toMatchObject({
      outcome: 'verified', tables: [
        { table: 'orders_target', stage: 'verified', source: { table: 'orders' } },
        { table: 'order_flags', stage: 'verified', create: true },
        { table: 'order_notes', stage: 'verified', create: true },
        { table: 'order_template', stage: 'verified', create: true },
        { table: 'order_summary', stage: 'verified', kind: 'view', create: true },
      ],
    });

    await dialog.getByRole('button', { name: dataText.openFromStructure, exact: true }).click();
    const data = page.getByRole('dialog', { name: dataText.title, exact: true });
    const pairs = data.getByRole('table', { name: dataText.result, exact: true });
    await expect(pairs.getByRole('row')).toHaveCount(5);
    await expect(pairs.getByRole('row').filter({ has: page.getByRole('cell', { name: 'orders', exact: true }) }))
      .toContainText('orders_target');
    await expect(pairs.getByRole('cell', { name: 'order_summary', exact: true })).toHaveCount(0);
    await data.getByRole('button', { name: dataText.run, exact: true }).click();
    await expect(pairs.getByRole('row').filter({ has: page.getByRole('cell', { name: 'order_notes', exact: true }) }))
      .toContainText(dataText.leftOnly + ' 1');
    await data.getByRole('button', { name: dataText.returnToStructure, exact: true }).click();

    await table('totals').check();
    await chooseColumn('totals', 'amount');
    await dialog.getByText(batch.missingViews, { exact: true }).click();
    await view('total_summary').check();
    await view('wrong_shape').check();
    await dialog.getByRole('button', { name: batch.includeDependencies, exact: true }).click();
    await expect(status.filter({ hasText: batch.dependenciesAdded(1, 0) })).toBeVisible();
    await expect(table('labels')).toBeChecked();
    await filterMissingTable(dialog, 'labels', 'eq', '1', preview);
    await expect(dialog.getByRole('checkbox', { name: batch.selectColumn('totals', 'amount'), exact: true })).toBeChecked();
    const beforeRebuild = inspect();
    await preview.click();
    await expect(sql).toContainText('CREATE TABLE main."labels"');
    await expect(sql).toContainText('INSERT OR ABORT INTO main."labels"');
    await expect(sql).toContainText('CREATE VIEW main."total_summary"');
    await commit();
    await expect(status.filter({ hasText: 'wrong_shape' })).toContainText('已确认整批回滚');
    expect(inspect()).toEqual(beforeRebuild);

    await view('wrong_shape').uncheck();
    const moveTotal = (id: number) => {
      const db = new DatabaseSync(targetPath);
      try { db.prepare('UPDATE totals SET id=?').run(id); }
      finally { db.close(); }
    };
    moveTotal(8);
    const invalidParent = inspect();
    await preview.click();
    await commit();
    await expect(status.filter({ hasText: '补建表「labels」的记录违反外键约束' })).toContainText(rebuild.rolledBack);
    expect(inspect()).toEqual(invalidParent);
    moveTotal(1);

    await preview.click();
    await expect(dialog.getByText(batch.createViewName('total_summary'), { exact: true })).toBeVisible();
    await commit();
    await expect(status.filter({ hasText: 'SQLite重建事务已确认提交。' })).toBeVisible();
    const rebuildFact = await page.evaluate(async () => (await window.dbark.invoke('tasks.list', {}))
      .find(task => task.kind === 'sqlite.tableRebuild.apply')?.sqliteTableRebuild);
    expect(rebuildFact).toMatchObject({ createdTables: ['labels'], createdDataTables: ['labels'], createdViews: ['total_summary'],
      createdStatements: 3, copyCreatedTableData: true, verifiedRows: '1', commitAcknowledged: true });
    const saved = new DatabaseSync(targetPath);
    try {
      expect(saved.prepare('SELECT * FROM order_summary').all()).toEqual([{ id: 7, memo: '同步' }]);
      expect(saved.prepare('SELECT * FROM stable_total').all()).toEqual([{ amount: 5 }]);
      expect(saved.prepare('SELECT * FROM total_summary').all()).toEqual([{ amount: 5, label: '来自源表' }]);
      expect(saved.prepare('SELECT id FROM order_flags ORDER BY id').all()).toEqual([{ id: 1 }, { id: 2 }]);
      expect(saved.prepare('SELECT id FROM order_template').all()).toEqual([]);
      expect(saved.prepare('SELECT CAST(id AS TEXT) AS id, typeof(payload) AS kind, hex(payload) AS bytes FROM order_notes ORDER BY id').all())
        .toEqual([{ id: '9007199254740993', kind: 'blob', bytes: '00FF' }, { id: '9007199254740996', kind: 'null', bytes: '' }]);
      expect(saved.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
      expect(saved.prepare('SELECT * FROM order_note_log').all()).toEqual([]);
      saved.exec('INSERT INTO order_notes VALUES(12,7,NULL); INSERT INTO totals(id) VALUES(2)');
      expect(saved.prepare('SELECT * FROM order_note_log').all()).toEqual([{ id: 12 }]);
      expect(saved.prepare('SELECT amount FROM totals WHERE id=2').get()?.amount).toBe(12);
    } finally { saved.close(); }
    expect(readFileSync(sourcePath)).toEqual(sourceBytes);
    expect(pageErrors).toEqual([]);
    await dialog.getByRole('button', { name: text.close, exact: true }).click();
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  }
});

test('SQLite 多表批量选择跨页生效，表和视图共享上限与补建目标名', async ({}, info) => {
  if (process.env.DBARK_INTEGRATION_ENABLED !== '0' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL)
    throw Error('只允许离线 SQLite 源码验收');
  const sourcePath = join(realpathSync(dataDir), '批选结构来源.sqlite');
  const targetPath = join(realpathSync(dataDir), '批选结构目标.sqlite');
  const tables = (prefix: string, count: number) => Array.from({ length: count }, (_, index) =>
    `CREATE TABLE ${prefix}_${String(index).padStart(2, '0')}(id INTEGER PRIMARY KEY);`).join('\n');
  const views = Array.from({ length: 43 }, (_, index) =>
    `CREATE VIEW aux_${String(index).padStart(2, '0')} AS SELECT id FROM a_00;`).join('\n');
  const source = new DatabaseSync(sourcePath), target = new DatabaseSync(targetPath);
  try {
    source.exec(`${tables('a', 45)} ${tables('over', 16)} ${views}
      CREATE TABLE stock_existing(id INTEGER PRIMARY KEY, memo TEXT DEFAULT '保留');
      CREATE TABLE stock_parent(id INTEGER PRIMARY KEY);
      CREATE TABLE stock_new(id INTEGER PRIMARY KEY, parent_id INTEGER REFERENCES stock_parent(id), note TEXT);
      CREATE TABLE stock_blocked(id INTEGER PRIMARY KEY);
      CREATE VIEW conflict_report AS SELECT id FROM a_00;
      CREATE VIEW keep_report AS SELECT id FROM a_00;
      CREATE VIEW stock_report AS SELECT note FROM stock_new;`);
    target.exec(`${tables('a', 1)}
      CREATE TABLE stock_existing(id INTEGER PRIMARY KEY);
      INSERT INTO stock_existing VALUES(9);
      CREATE TABLE warehouse_parent(id INTEGER PRIMARY KEY);
      INSERT INTO warehouse_parent VALUES(2);
      CREATE VIEW stock_parent AS SELECT id FROM warehouse_parent;
      CREATE VIEW stock_blocked AS SELECT id FROM warehouse_parent;`);
  } finally { source.close(); target.close(); }
  const sourceBytes = readFileSync(sourcePath), targetBytes = readFileSync(targetPath);
  try {
    const dialog = await openBatchFromFiles(sourcePath, targetPath);
    const table = (name: string) => dialog.getByRole('checkbox', { name: batch.select(name), exact: true });
    const view = (name: string) => dialog.getByRole('checkbox', { name: batch.selectView(name), exact: true });
    const pair = (name: string) => dialog.getByRole('button', { name: batch.pair(name), exact: true });
    const row = (name: string) => dialog.getByRole('row').filter({ has: page.getByRole('checkbox', { name: batch.select(name), exact: true }) });
    const tableCount = (count: number) => dialog.getByText(batch.selected(count), { exact: true });
    const sourceSearch = dialog.getByLabel(batch.search, { exact: true });
    const viewSearch = dialog.getByLabel(batch.searchViews, { exact: true });
    const choosePaired = dialog.getByRole('button', { name: batch.selectPairedTables, exact: true });
    const chooseMissing = dialog.getByRole('button', { name: batch.selectMissingTables, exact: true });
    const chooseViews = dialog.getByRole('button', { name: batch.selectMissingViews, exact: true });
    const clearViews = dialog.getByRole('button', { name: batch.deselectFilteredViews, exact: true });
    const sql = dialog.locator('.pg-create-sql');

    await choosePaired.click();
    await expect(table('a_00')).toBeChecked();
    await expect(table('stock_existing')).toHaveCount(0);
    await expect(tableCount(2)).toBeVisible();
    await dialog.getByRole('button', { name: batch.next, exact: true }).click();
    await expect(table('stock_existing')).toBeChecked();
    await sourceSearch.fill('stock_existing');
    await dialog.getByRole('button', { name: batch.deselectFilteredTables, exact: true }).click();
    await expect(tableCount(1)).toBeVisible();

    await dialog.getByText(batch.missingViews, { exact: true }).click();
    await expect(view('keep_report')).toHaveCount(0);
    await dialog.getByRole('button', { name: batch.nextViews, exact: true }).click();
    await expect(view('keep_report')).toBeVisible();
    await viewSearch.fill('KEEP_');
    await chooseViews.click();
    await expect(view('keep_report')).toBeChecked();
    await dialog.getByRole('button', { name: batch.previewObjects, exact: true }).click();
    await expect(sql).toContainText('CREATE VIEW main."keep_report"');

    await sourceSearch.fill('OVER_');
    await chooseMissing.click();
    await expect(dialog.getByText(batch.maximumObjects(16), { exact: true })).toBeVisible();
    await expect(table('over_00')).not.toBeChecked();
    await expect(tableCount(1)).toBeVisible();
    await expect(sql).toContainText('CREATE VIEW main."keep_report"');

    await sourceSearch.fill('STOCK_');
    await pair('stock_parent').click();
    const targetSearch = dialog.getByLabel(batch.searchTarget, { exact: true });
    const targetChoice = dialog.getByLabel(batch.targetChoice, { exact: true });
    await targetSearch.fill('WAREHOUSE');
    await expect(targetChoice.getByRole('option', { name: 'a_00', exact: true })).toHaveCount(0);
    await targetChoice.selectOption('warehouse_parent');
    await choosePaired.click();
    await expect(table('stock_existing')).toBeChecked();
    await expect(table('stock_parent')).toBeChecked();
    await table('stock_parent').uncheck();
    await expect(tableCount(2)).toBeVisible();

    await viewSearch.fill('conflict_report');
    await chooseViews.click();
    await dialog.getByLabel(batch.newViewName('conflict_report'), { exact: true }).fill('STOCK_NEW');
    await chooseMissing.click();
    await expect(dialog.getByText(batch.duplicateObjectTargets, { exact: true })).toBeVisible();
    await expect(table('stock_new')).not.toBeChecked();
    await expect(view('conflict_report')).toBeChecked();
    await clearViews.click();
    await expect(view('conflict_report')).not.toBeChecked();
    await chooseMissing.click();
    await expect(table('stock_new')).toBeChecked();
    await expect(table('stock_blocked')).not.toBeChecked();
    await expect(tableCount(3)).toBeVisible();
    await viewSearch.fill('STOCK_REPORT');
    await chooseViews.click();
    await expect(view('stock_report')).toBeChecked();

    await dialog.getByRole('button', { name: batch.compare, exact: true }).click();
    await row('stock_existing').getByText(batch.columnChanges, { exact: true }).click();
    await row('stock_existing').getByRole('checkbox', { name: batch.selectColumn('stock_existing', 'memo'), exact: true }).check();
    await dialog.getByRole('button', { name: batch.previewMixedObjects, exact: true }).click();
    await expect(sql).toContainText('ALTER TABLE main."stock_existing" ADD COLUMN "memo"');
    await expect(sql).toContainText('CREATE TABLE main."stock_new"');
    await expect(sql).toContainText('REFERENCES "warehouse_parent"');
    await expect(sql).toContainText('CREATE VIEW main."stock_report"');
    await expect(sql).toContainText('CREATE VIEW main."keep_report"');
    expect(readFileSync(sourcePath)).toEqual(sourceBytes);
    expect(readFileSync(targetPath)).toEqual(targetBytes);

    await dialog.getByLabel(batch.mixedConfirmation, { exact: true }).fill('main');
    await dialog.getByRole('button', { name: batch.applyMixedObjects, exact: true }).click();
    await expect(dialog.getByRole('status').filter({ hasText: 'SQLite结构同步事务已确认提交。' })).toBeVisible();
    const verify = new DatabaseSync(targetPath, { readOnly: true });
    try {
      expect(verify.prepare('SELECT * FROM stock_existing').all()).toEqual([{ id: 9, memo: '保留' }]);
      expect(verify.prepare("SELECT \"table\" FROM pragma_foreign_key_list('stock_new')").get()).toEqual({ table: 'warehouse_parent' });
      expect(verify.prepare('SELECT * FROM stock_report').all()).toEqual([]);
      expect(verify.prepare('SELECT * FROM keep_report').all()).toEqual([]);
    } finally { verify.close(); }
    expect(readFileSync(sourcePath)).toEqual(sourceBytes);
    expect(pageErrors).toEqual([]);
    await dialog.getByRole('button', { name: text.close, exact: true }).click();
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  }
});

test('SQLite 多表结构差异按类别跨页选择并联合提交，默认保留目标独有对象', async ({}, info) => {
  if (process.env.DBARK_INTEGRATION_ENABLED !== '0' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL)
    throw Error('只允许离线 SQLite 源码验收');
  const sourcePath = join(realpathSync(dataDir), '批选差异来源.sqlite');
  const targetPath = join(realpathSync(dataDir), '批选差异目标.sqlite');
  const filler = Array.from({ length: 43 }, (_, index) =>
    `CREATE TABLE bulk_${String(index + 1).padStart(2, '0')}(id INTEGER PRIMARY KEY);`).join('\n');
  const source = new DatabaseSync(sourcePath), target = new DatabaseSync(targetPath);
  try {
    source.exec(`${filler}
      CREATE TABLE bulk_00(id INTEGER PRIMARY KEY, added TEXT DEFAULT '首页');
      CREATE TABLE bulk_44(added TEXT DEFAULT '后页', id INTEGER PRIMARY KEY, CONSTRAINT valid_note CHECK (length(added) < 25));
      CREATE INDEX bulk_added_00 ON bulk_00(added);
      CREATE INDEX bulk_added_44 ON bulk_44(added);
      CREATE TABLE outside_main(id INTEGER PRIMARY KEY, outside_note TEXT DEFAULT '另选');`);
    target.exec(`CREATE TABLE bulk_00(id INTEGER PRIMARY KEY, obsolete TEXT);
      INSERT INTO bulk_00 VALUES(1,'原记录一');
      CREATE INDEX bulk_old_00 ON bulk_00(obsolete);
      CREATE TABLE bulk_44(id INTEGER PRIMARY KEY, obsolete TEXT);
      INSERT INTO bulk_44 VALUES(2,'原记录二');
      CREATE TABLE outside_main(id INTEGER PRIMARY KEY);
      INSERT INTO outside_main VALUES(3);`);
  } finally { source.close(); target.close(); }
  const sourceBytes = readFileSync(sourcePath), targetBytes = readFileSync(targetPath);
  try {
    const dialog = await openBatchFromFiles(sourcePath, targetPath);
    const search = dialog.getByLabel(batch.search, { exact: true });
    const differenceName = dialog.getByLabel(searchText.name, { exact: true });
    const category = dialog.getByLabel(batch.differenceCategory, { exact: true });
    const selectDifferences = dialog.getByRole('button', { name: batch.selectFilteredDifferences, exact: true });
    const clearDifferences = dialog.getByRole('button', { name: batch.deselectFilteredDifferences, exact: true });
    const includeRemoval = dialog.getByRole('checkbox', { name: batch.includeRemoval, exact: true });
    const selectTable = (name: string) => dialog.getByRole('checkbox', { name: batch.select(name), exact: true });
    const row = (name: string) => dialog.getByRole('row').filter({ has: page.getByRole('checkbox', { name: batch.select(name), exact: true }) });
    const field = (table: string, name: string) => row(table).getByRole('checkbox', { name: batch.selectColumn(table, name), exact: true });
    async function reveal(name: string, label: string) {
      const summary = row(name).getByText(label, { exact: true });
      if (!await summary.evaluate(element => element.parentElement instanceof HTMLDetailsElement && element.parentElement.open))
        await summary.click();
    }

    await search.fill('BULK_');
    await dialog.getByRole('button', { name: batch.selectPairedTables, exact: true }).click();
    await expect(dialog.getByText(batch.selected(2), { exact: true })).toBeVisible();
    await expect(selectTable('bulk_44')).toHaveCount(0);
    await search.fill('outside_main');
    await selectTable('outside_main').check();
    await dialog.getByRole('button', { name: batch.compare, exact: true }).click();
    await reveal('outside_main', batch.columnChanges);
    await field('outside_main', 'outside_note').check();

    await search.fill('bulk_');
    await category.selectOption('indexes');
    await selectDifferences.click();
    await expect(dialog.getByText(batch.differencesSelected(2), { exact: true })).toBeVisible();
    await expect(dialog.getByText(batch.pickIndexColumns, { exact: true })).toBeVisible();
    await reveal('bulk_00', batch.indexChanges);
    await expect(row('bulk_00').getByRole('checkbox', { name: batch.selectIndex('bulk_00', 'bulk_old_00'), exact: true })).not.toBeChecked();

    await category.selectOption('columns');
    await selectDifferences.click();
    await reveal('bulk_00', batch.columnChanges);
    await expect(field('bulk_00', 'added')).toBeChecked();
    await expect(field('bulk_00', 'obsolete')).not.toBeChecked();
    await dialog.getByRole('button', { name: batch.next, exact: true }).click();
    await reveal('bulk_44', batch.columnChanges);
    await expect(field('bulk_44', 'added')).toBeChecked();
    await expect(field('bulk_44', 'obsolete')).not.toBeChecked();
    await includeRemoval.check();
    await selectDifferences.click();
    await expect(field('bulk_44', 'obsolete')).toBeChecked();
    await expect(dialog.getByText(batch.differencesSelected(4), { exact: true })).toBeVisible();
    await differenceName.fill(' ADDED ');
    await expect(dialog.getByText(searchText.matches(2), { exact: false })).toBeVisible();
    await expect(field('bulk_44', 'obsolete')).toHaveCount(0);
    await clearDifferences.click();
    await expect(clearDifferences).toBeDisabled();
    await differenceName.fill('');
    await expect(field('bulk_44', 'obsolete')).toBeChecked();
    await clearDifferences.click();
    await expect(field('bulk_44', 'added')).not.toBeChecked();
    await expect(field('bulk_44', 'obsolete')).not.toBeChecked();
    await search.fill('outside_main');
    await reveal('outside_main', batch.columnChanges);
    await expect(field('outside_main', 'outside_note')).toBeChecked();

    await search.fill('bulk_');
    await includeRemoval.uncheck();
    await category.selectOption('all');
    await selectDifferences.click();
    await dialog.getByRole('button', { name: batch.next, exact: true }).click();
    await expect(row('bulk_44').getByLabel(text.plannedColumnOrder, { exact: true })).toHaveText('added → obsolete → id');
    await reveal('bulk_44', batch.checkChanges);
    await expect(row('bulk_44').getByRole('checkbox', { name: batch.selectCheck('bulk_44', 'valid_note'), exact: true })).toBeChecked();
    await dialog.getByRole('button', { name: batch.compare, exact: true }).click();
    await reveal('bulk_44', batch.checkChanges);
    await expect(row('bulk_44').getByRole('checkbox', { name: batch.selectCheck('bulk_44', 'valid_note'), exact: true })).toBeChecked();
    await expect(row('bulk_44').getByLabel(text.plannedColumnOrder, { exact: true })).toHaveText('added → obsolete → id');
    await dialog.getByRole('button', { name: batch.previewCombined, exact: true }).click();
    const sql = dialog.locator('.pg-create-sql');
    await expect(sql).toContainText('bulk_added_00');
    await expect(sql).toContainText('bulk_added_44');
    await expect(sql).toContainText('valid_note');
    await expect(sql).toContainText('outside_note');
    expect(readFileSync(targetPath)).toEqual(targetBytes);
    await dialog.getByLabel(batch.combinedConfirmation, { exact: true }).fill('main');
    await dialog.getByRole('button', { name: batch.applyCombined, exact: true }).click();
    await expect(dialog.getByText(rebuild.committed, { exact: true })).toBeVisible();

    const verify = new DatabaseSync(targetPath, { readOnly: true });
    try {
      expect(verify.prepare('SELECT * FROM bulk_00').get()).toEqual({ id: 1, obsolete: '原记录一', added: '首页' });
      expect(verify.prepare('SELECT * FROM bulk_44').get()).toEqual({ added: '后页', obsolete: '原记录二', id: 2 });
      expect(verify.prepare("SELECT name FROM pragma_table_xinfo('bulk_44') ORDER BY cid").all().map(item => item.name))
        .toEqual(['added', 'obsolete', 'id']);
      expect(verify.prepare("SELECT name FROM sqlite_schema WHERE type='index' ORDER BY name").all().map(item => item.name))
        .toEqual(['bulk_added_00', 'bulk_added_44', 'bulk_old_00']);
      expect(verify.prepare('SELECT * FROM outside_main').get()).toEqual({ id: 3, outside_note: '另选' });
    } finally { verify.close(); }
    expect(readFileSync(sourcePath)).toEqual(sourceBytes);
    expect(pageErrors).toEqual([]);
    await dialog.getByRole('button', { name: text.close, exact: true }).click();
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  }
});

test('SQLite 多表重新比较只保留仍然有效的勾选，并要求重新预览', async ({}, info) => {
  if (process.env.DBARK_INTEGRATION_ENABLED !== '0' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL)
    throw Error('只允许离线 SQLite 源码验收');
  const sourcePath = join(realpathSync(dataDir), '重新比较来源.sqlite');
  const targetPath = join(realpathSync(dataDir), '重新比较目标.sqlite');
  const source = new DatabaseSync(sourcePath), target = new DatabaseSync(targetPath);
  try {
    source.exec(`CREATE TABLE stable(id INTEGER PRIMARY KEY, note TEXT DEFAULT '原选择');
      CREATE INDEX stable_note ON stable(note);
      CREATE TABLE drifting(added TEXT DEFAULT '旧定义', id INTEGER PRIMARY KEY);`);
    target.exec(`CREATE TABLE stable(id INTEGER PRIMARY KEY);
      INSERT INTO stable VALUES(1);
      CREATE TABLE drifting(id INTEGER PRIMARY KEY, obsolete TEXT);
      INSERT INTO drifting VALUES(2, '目标原值');`);
  } finally { source.close(); target.close(); }
  const targetBytes = readFileSync(targetPath);
  try {
    const dialog = await openBatchFromFiles(sourcePath, targetPath);
    const compare = dialog.getByRole('button', { name: batch.compare, exact: true });
    const preview = dialog.getByRole('button', { name: batch.previewCombined, exact: true });
    const sql = dialog.locator('.pg-create-sql');
    const confirmation = dialog.getByLabel(batch.combinedConfirmation, { exact: true });
    const field = (table: string, name: string) => dialog.getByRole('checkbox', { name: batch.selectColumn(table, name), exact: true });
    const index = dialog.getByRole('checkbox', { name: batch.selectIndex('stable', 'stable_note'), exact: true });
    const order = dialog.getByRole('checkbox', { name: batch.alignColumnOrder('drifting'), exact: true });
    const shownOrder = dialog.getByLabel(text.plannedColumnOrder, { exact: true });
    const driftingRow = dialog.getByRole('row').filter({ hasText: 'drifting' });
    const stableRow = dialog.getByRole('row').filter({ hasText: 'stable' });
    async function compareAndReveal() {
      await compare.click();
      await expect(compare).toBeEnabled();
      await stableRow.getByText(batch.columnChanges, { exact: true }).click();
      await stableRow.getByText(batch.indexChanges, { exact: true }).click();
      await driftingRow.getByText(batch.columnChanges, { exact: true }).click();
    }
    for (const table of ['stable', 'drifting'])
      await dialog.getByRole('checkbox', { name: batch.select(table), exact: true }).check();
    await compareAndReveal();
    await field('stable', 'note').check();
    await index.check();
    await field('drifting', 'added').check();
    await order.check();
    await preview.click();
    await expect(sql).toContainText('旧定义');
    await confirmation.fill('main');

    await compareAndReveal();
    await expect(sql).toHaveCount(0);
    await expect(confirmation).toHaveCount(0);
    await expect(field('stable', 'note')).toBeChecked();
    await expect(index).toBeChecked();
    await expect(field('drifting', 'added')).toBeChecked();
    await expect(shownOrder).toHaveText('added → obsolete → id');

    const changed = new DatabaseSync(sourcePath);
    try {
      changed.exec("DROP TABLE drifting; CREATE TABLE drifting(added TEXT DEFAULT '新定义', id INTEGER PRIMARY KEY)");
    } finally { changed.close(); }
    const sourceBytes = readFileSync(sourcePath);
    await compareAndReveal();
    await expect(dialog.getByText(batch.removedSelections(2), { exact: true })).toBeVisible();
    await expect(field('stable', 'note')).toBeChecked();
    await expect(index).toBeChecked();
    await expect(field('drifting', 'added')).not.toBeChecked();
    await expect(shownOrder).toHaveCount(0);
    await field('drifting', 'added').check();
    await expect(order).not.toBeChecked();
    await field('drifting', 'added').uncheck();

    await preview.click();
    await expect(sql).toContainText('stable_note');
    await expect(sql).not.toContainText('drifting');
    await expect(confirmation).toHaveValue('');
    await expect(confirmation).toHaveAttribute('placeholder', 'main.stable');
    expect(readFileSync(targetPath)).toEqual(targetBytes);
    await confirmation.fill('main.stable');
    await dialog.getByRole('button', { name: batch.applyCombined, exact: true }).click();
    await expect(dialog.getByText(columnMessages.combinedCommitted, { exact: true })).toBeVisible();
    const verify = new DatabaseSync(targetPath, { readOnly: true });
    try {
      expect(verify.prepare('SELECT * FROM stable').get()).toEqual({ id: 1, note: '原选择' });
      expect(verify.prepare('SELECT * FROM drifting').get()).toEqual({ id: 2, obsolete: '目标原值' });
      expect(verify.prepare("SELECT name FROM sqlite_schema WHERE type='index'").all()).toEqual([{ name: 'stable_note' }]);
    } finally { verify.close(); }
    expect(readFileSync(sourcePath)).toEqual(sourceBytes);
    expect(pageErrors).toEqual([]);
    await dialog.getByRole('button', { name: text.close, exact: true }).click();
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  }
});

test('SQLite 对照普通表，事务同步所选索引、字段和触发器', async ({}, info) => {
  if (process.env.DBARK_INTEGRATION_ENABLED !== '0' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL)
    throw Error('只允许离线 SQLite 源码验收');
  const sourcePath = join(realpathSync(dataDir), '结构来源.sqlite');
  const targetPath = join(realpathSync(dataDir), '结构目标.sqlite');
  const source = new DatabaseSync(sourcePath);
  try {
    source.exec(`CREATE TABLE original(id INTEGER PRIMARY KEY, note TEXT COLLATE NOCASE,
      exact INTEGER DEFAULT 9223372036854775807, raw BLOB DEFAULT x'00ff',
      display TEXT COLLATE RTRIM DEFAULT 'O''Reilly', required TEXT NOT NULL,
      measured REAL DEFAULT 0.5, created_at TEXT DEFAULT CURRENT_TIMESTAMP, retired INTEGER,
      version_tag TEXT DEFAULT 'v2', migrated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      normalized_note TEXT GENERATED ALWAYS AS (trim(note) || ':' || version_tag) VIRTUAL,
      guarded TEXT CHECK(length(guarded) < 10), unique_text TEXT, UNIQUE(unique_text));
      CREATE INDEX idx_note ON original(note DESC);
      CREATE UNIQUE INDEX idx_partial ON original(trim(note) COLLATE NOCASE) WHERE note <> '';
      CREATE TABLE audit(message TEXT);
      CREATE TRIGGER original_trigger AFTER INSERT ON original BEGIN SELECT NEW.id; END;
      CREATE TRIGGER by_note AFTER UPDATE OF note ON original WHEN NEW.note <> ''
        BEGIN INSERT INTO audit VALUES('synced:' || NEW.note); END;`);
  } finally { source.close(); }
  const target = new DatabaseSync(targetPath);
  try {
    target.exec(`CREATE TABLE clone(id INTEGER PRIMARY KEY, note TEXT, required TEXT,
      measured TEXT DEFAULT '0.1', created_at TEXT DEFAULT 'old', retired INTEGER DEFAULT 3, legacy_note TEXT DEFAULT '旧值');
      CREATE INDEX idx_note ON clone(note);
      CREATE INDEX idx_old ON clone(id);
      CREATE TRIGGER by_note AFTER UPDATE OF note ON clone BEGIN SELECT OLD.note; END;
      CREATE TRIGGER only_target AFTER DELETE ON clone BEGIN SELECT OLD.id; END;
      INSERT INTO clone(id,note) VALUES(37,' sample '),(38,'sample');`);
  } finally { target.close(); }
  const sourceBytes = readFileSync(sourcePath);
  function inspect() {
    const db = new DatabaseSync(targetPath, { readOnly: true });
    try {
      const rows = db.prepare('SELECT * FROM clone');
      rows.setReadBigInts(true);
      return {
        schema: db.prepare("SELECT type,name,sql FROM sqlite_schema ORDER BY type,name").all(),
        note: db.prepare(`SELECT name, "desc" AS descending, coll FROM pragma_index_xinfo('idx_note') WHERE "key"=1`).all(),
        partial: db.prepare(`SELECT cid,coll FROM pragma_index_xinfo('idx_partial') WHERE "key"=1`).all(),
        rows: rows.all(),
      };
    } finally { db.close(); }
  }
  const before = inspect();
  try {
    await desktop.evaluate(({ dialog, BrowserWindow }, paths) => {
      const original = dialog.showOpenDialog;
      // 仅为本例两次选择指向独占文件，后续仍由真实文件能力和 Main 打开。
      dialog.showOpenDialog = (async (...args: unknown[]) => {
        if (args[0] !== BrowserWindow.getAllWindows()[0] || !paths.length || !(args.at(-1) as Electron.OpenDialogOptions).filters?.[0]?.extensions.includes('sqlite'))
          throw Error('只允许选择本例两个合成 SQLite 文件');
        const path = paths.shift()!;
        if (!paths.length) dialog.showOpenDialog = original;
        return { canceled: false, filePaths: [path] };
      }) as typeof original;
    }, [sourcePath, targetPath]);
    await page.evaluate(async () => {
      for (const [id, readOnly] of [['compare-source', true], ['compare-target', false]] as const) {
        const file = await window.dbark.invoke('files.choose', { purpose: 'sqlite-database', sqliteConnectionId: id });
        if (!file) throw Error('本例文件未获授权');
        await window.dbark.invoke('connections.save', { id, name: id, dialect: 'sqlite', group: '', color: '#123456',
          sqlite: { fileToken: file.token, readOnly, busyTimeoutMs: 1000 } });
      }
    });
    await page.reload();
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: text.title, exact: true })).click();
    const dialog = page.getByRole('dialog', { name: text.title, exact: true });
    await dialog.getByLabel(text.source + text.connection, { exact: true }).selectOption('compare-source');
    await dialog.getByLabel(text.target + text.connection, { exact: true }).selectOption('compare-target');
    await dialog.getByLabel(text.source + text.table, { exact: true }).selectOption('original');
    await dialog.getByLabel(text.target + text.table, { exact: true }).selectOption('clone');
    const compare = dialog.getByRole('button', { name: text.compare, exact: true });
    const apply = dialog.getByRole('button', { name: text.apply, exact: true });
    async function submitReviewedIndexes() {
      const diskBefore = inspect();
      await compare.click();
      await expect(dialog.getByText(text.tableChanged)).toBeVisible();
      await expect(dialog.getByText(text.triggersChanged)).toBeVisible();
      for (const name of ['idx_note', 'idx_partial', 'idx_old']) await dialog.getByRole('checkbox', { name: text.select(name), exact: true }).check();
      await dialog.getByRole('button', { name: text.preview, exact: true }).click();
      const sql = dialog.locator('.pg-create-sql');
      await expect(sql).toContainText('CREATE UNIQUE INDEX main."idx_partial" ON "clone"');
      await expect(sql).toContainText('DROP INDEX main."idx_old"');
      expect(inspect()).toEqual(diskBefore);
      await expect(apply).toBeDisabled();
      await dialog.getByLabel(text.confirmation, { exact: true }).fill('main.clone');
      await apply.click();
    }
    await submitReviewedIndexes();
    await expect(dialog.getByText('SQLite原生索引约束拒绝本批修改，原整批事务已确认回滚。', { exact: true })).toBeVisible();
    expect(inspect()).toEqual(before);
    const independent = new DatabaseSync(targetPath);
    try { independent.exec('DELETE FROM clone WHERE id=38'); } finally { independent.close(); }
    const validRows = inspect().rows;
    await submitReviewedIndexes();
    await expect(dialog.getByText('SQLite索引事务已确认提交。', { exact: true })).toBeVisible();
    const after = inspect();
    expect(after.schema.map(row => row.name)).toEqual(['idx_note', 'idx_partial', 'clone', 'by_note', 'only_target']);
    expect(after.schema.filter(row => row.type !== 'index')).toEqual(before.schema.filter(row => row.type !== 'index'));
    expect(after.note).toEqual([{ name: 'note', descending: 1, coll: 'NOCASE' }]);
    expect(after.partial).toEqual([{ cid: -2, coll: 'NOCASE' }]);
    expect(after.rows).toEqual(validRows);
    expect(readFileSync(sourcePath)).toEqual(sourceBytes);
    await compare.click();
    await expect(dialog.getByText(text.indexesSame, { exact: true })).toBeVisible();

    await dialog.getByLabel(text.scope, { exact: true }).selectOption('columns');
    const previewFields = dialog.getByRole('button', { name: text.previewColumns, exact: true });
    const syncFields = dialog.getByRole('button', { name: text.applyColumns, exact: true });
    const field = (name: string) => dialog.getByRole('checkbox', { name: text.selectColumn(name), exact: true });
    async function submitFields() {
      const diskBefore = inspect();
      await compare.click();
      await expect(field('guarded')).toBeDisabled();
      await expect(field('unique_text')).toBeDisabled();
      for (const name of ['exact', 'raw', 'display', 'required']) await field(name).check();
      await previewFields.click();
      const sql = dialog.locator('.pg-create-sql');
      await expect(sql).toContainText('DEFAULT 9223372036854775807');
      await expect(sql).toContainText("COLLATE RTRIM DEFAULT 'O''Reilly'");
      await expect(sql).toContainText('ALTER COLUMN "required" SET NOT NULL');
      expect(inspect()).toEqual(diskBefore);
      await expect(syncFields).toBeDisabled();
      await dialog.getByLabel(text.confirmation, { exact: true }).fill('main.clone');
      await syncFields.click();
    }
    await submitFields();
    await expect(dialog.getByText('SQLite原生字段约束拒绝本批修改，原整批事务已确认回滚。', { exact: true })).toBeVisible();
    expect(inspect()).toEqual(after);
    const fill = new DatabaseSync(targetPath);
    try { fill.exec("UPDATE clone SET required='source' WHERE id=37"); } finally { fill.close(); }
    await submitFields();
    await expect(dialog.getByText('SQLite字段事务已确认提交。', { exact: true })).toBeVisible();
    const final = new DatabaseSync(targetPath, { readOnly: true });
    try {
      expect(final.prepare('SELECT id,note,required,CAST(exact AS TEXT) AS exact,hex(raw) AS raw,display FROM clone').all()).toEqual([
        { id: 37, note: ' sample ', required: 'source', exact: '9223372036854775807', raw: '00FF', display: "O'Reilly" },
      ]);
      expect(final.prepare("SELECT \"notnull\" AS required FROM pragma_table_xinfo('clone') WHERE name='required'").get()?.required).toBe(1);
    } finally { final.close(); }
    await compare.click();
    await expect(field('guarded')).toBeDisabled();
    for (const name of ['exact', 'raw', 'display', 'required']) await expect(field(name)).toHaveCount(0);

    await field('measured').check();
    const drift = new DatabaseSync(targetPath);
    try { drift.exec('CREATE INDEX external_index ON clone(created_at)'); } finally { drift.close(); }
    await previewFields.click();
    await expect(dialog.getByRole('alert')).toHaveText(text.targetChanged);
    await expect(syncFields).toBeDisabled();

    async function submitRebuild(exportReview = false) {
      const diskBefore = inspect();
      await compare.click();
      for (const name of ['measured', 'created_at', 'retired', 'version_tag', 'migrated_at', 'legacy_note', 'normalized_note']) await field(name).check();
      await expect(dialog.getByText(text.addGenerated('virtual'), { exact: true })).toBeVisible();
      await previewFields.click();
      await expect(dialog.getByText(text.rebuildSnapshot, { exact: true })).toBeVisible();
      await expect(dialog.getByText(text.dropColumnWarning(1), { exact: true })).toBeVisible();
      const sql = dialog.locator('.pg-create-sql');
      await expect(sql).toContainText('CURRENT_TIMESTAMP');
      await expect(sql).toContainText('DEFAULT 0.5');
      await expect(sql).toContainText("trim(note) || ':' || version_tag");
      await expect(sql).toContainText('ALTER TABLE main."clone" DROP COLUMN "legacy_note"');
      await expect(sql).toContainText('"version_tag" "TEXT" COLLATE BINARY DEFAULT \'v2\'');
      await expect(sql).toContainText('"migrated_at" "TEXT" NOT NULL COLLATE BINARY DEFAULT CURRENT_TIMESTAMP');
      if (exportReview) {
        const review = await saveSqliteStructureScript(dialog, info, '重建审阅稿.sql');
        expect(review).toContain('SQLite 结构同步 SQL 审阅稿');
        expect(review).toContain('DEFAULT 0.5');
        expect(review).toContain('-- ALTER TABLE main."clone" DROP COLUMN "legacy_note"');
        expect(review.trim().split('\n').every(line => !line || line.startsWith('-- '))).toBe(true);
      }
      expect(inspect()).toEqual(diskBefore);
      await expect(syncFields).toBeDisabled();
      await dialog.getByLabel(text.confirmation, { exact: true }).fill('main.clone');
      await expect(syncFields).toBeDisabled();
      await dialog.getByLabel(text.confirmation, { exact: true }).fill('删除 main.clone');
      await syncFields.click();
    }
    const beforeRebuild = inspect();
    await submitRebuild(true);
    await expect(dialog.getByText('SQLite重建事务已确认整批回滚，草稿保留，未自动重试。', { exact: true })).toBeVisible();
    expect(inspect()).toEqual(beforeRebuild);
    const prepareExactRow = new DatabaseSync(targetPath);
    try { prepareExactRow.exec("UPDATE clone SET measured='0.5' WHERE id=37"); } finally { prepareExactRow.close(); }
    await submitRebuild();
    await expect(dialog.getByText('SQLite重建事务已确认提交。', { exact: true })).toBeVisible();
    const verifyRebuild = new DatabaseSync(targetPath, { readOnly: true });
    try {
      const definitions = verifyRebuild.prepare("SELECT name,type,dflt_value FROM pragma_table_xinfo('clone') WHERE name IN ('measured','created_at','retired') ORDER BY name").all();
      expect(definitions).toEqual([{ name: 'created_at', type: 'TEXT', dflt_value: 'CURRENT_TIMESTAMP' },
        { name: 'measured', type: 'REAL', dflt_value: '0.5' }, { name: 'retired', type: 'INTEGER', dflt_value: null }]);
      expect(verifyRebuild.prepare('SELECT id,measured,typeof(measured) AS storage,created_at,retired FROM clone').get()).toEqual(
        { id: 37, measured: 0.5, storage: 'real', created_at: 'old', retired: 3 });
      expect(verifyRebuild.prepare('SELECT version_tag,migrated_at FROM clone').get()).toEqual(
        { version_tag: 'v2', migrated_at: expect.stringMatching(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/) });
      expect(verifyRebuild.prepare('SELECT normalized_note FROM clone').get()).toEqual({ normalized_note: 'sample:v2' });
      expect(verifyRebuild.prepare("SELECT hidden FROM pragma_table_xinfo('clone') WHERE name='normalized_note'").get())
        .toEqual({ hidden: 2 });
    } finally { verifyRebuild.close(); }
    expect(inspect().schema.filter(row => row.type === 'index')).toEqual(beforeRebuild.schema.filter(row => row.type === 'index'));
    await compare.click();
    await expect(field('guarded')).toBeDisabled();
    for (const name of ['measured', 'created_at', 'retired', 'version_tag', 'migrated_at', 'legacy_note', 'normalized_note']) await expect(field(name)).toHaveCount(0);

    await dialog.getByLabel(text.scope, { exact: true }).selectOption('triggers');
    const previewTrigger = dialog.getByRole('button', { name: text.previewTrigger, exact: true });
    const applyTrigger = dialog.getByRole('button', { name: text.applyTrigger, exact: true });
    async function submitTrigger(name: string, expectedSql: string, action: 'create' | 'replace' | 'drop') {
      const diskBefore = inspect();
      await compare.click();
      await dialog.getByRole('radio', { name: text.selectTrigger(name), exact: true }).check();
      await previewTrigger.click();
      await expect(dialog.locator('.pg-create-sql')).toContainText(expectedSql);
      expect(inspect()).toEqual(diskBefore);
      await dialog.getByLabel(sqliteObjectsZh.confirmation, { exact: true }).fill('main.' + name);
      await expect(applyTrigger).toBeDisabled();
      await dialog.getByRole('checkbox', { name: sqliteObjectsZh.acknowledgementLabels['definition-effects'], exact: true }).check();
      if (action !== 'drop') await dialog.getByRole('checkbox', { name: sqliteObjectsZh.acknowledgementLabels['native-validation'], exact: true }).check();
      if (action !== 'create') await dialog.getByRole('checkbox', { name: sqliteObjectsZh.acknowledgementLabels['dependent-objects'], exact: true }).check();
      if (action === 'drop') await dialog.getByRole('checkbox', { name: sqliteObjectsZh.acknowledgementLabels['drop-object'], exact: true }).check();
      await applyTrigger.click();
    }
    const beforeTrigger = inspect();
    await submitTrigger('by_note', 'UPDATE OF note ON "clone"', 'replace');
    await expect(dialog.getByText(/目标触发器无法编译.*已确认整批回滚/)).toBeVisible();
    expect(inspect()).toEqual(beforeTrigger);

    const dependency = new DatabaseSync(targetPath);
    try { dependency.exec('CREATE TABLE audit(message TEXT)'); } finally { dependency.close(); }
    const committed = 'SQLite对象事务已确认提交；请核对保留依赖，不代表所有引用均有效。';
    await submitTrigger('by_note', 'UPDATE OF note ON "clone"', 'replace');
    await expect(dialog.getByText(committed, { exact: true })).toBeVisible();
    await submitTrigger('original_trigger', 'INSERT ON "clone"', 'create');
    await expect(dialog.getByText(committed, { exact: true })).toBeVisible();
    await submitTrigger('only_target', 'DROP TRIGGER main."only_target"', 'drop');
    await expect(dialog.getByText(committed, { exact: true })).toBeVisible();
    await compare.click();
    await expect(dialog.getByText(text.triggersMatched, { exact: true })).toBeVisible();
    const verifyTrigger = new DatabaseSync(targetPath);
    try {
      expect(verifyTrigger.prepare("SELECT name,tbl_name FROM sqlite_schema WHERE type='trigger' ORDER BY name").all())
        .toEqual([{ name: 'by_note', tbl_name: 'clone' }, { name: 'original_trigger', tbl_name: 'clone' }]);
      expect(verifyTrigger.prepare('SELECT message FROM audit').all()).toEqual([]);
      verifyTrigger.exec("UPDATE clone SET note='next' WHERE id=37");
      expect(verifyTrigger.prepare('SELECT message FROM audit').all()).toEqual([{ message: 'synced:next' }]);
    } finally { verifyTrigger.close(); }
    const withExtra = new DatabaseSync(targetPath);
    try { withExtra.exec("ALTER TABLE clone ADD COLUMN old_value TEXT DEFAULT '待清理'"); } finally { withExtra.close(); }
    await dialog.getByLabel(text.scope, { exact: true }).selectOption('columns');
    await compare.click();
    await field('old_value').check();
    await previewFields.click();
    await expect(dialog.getByText(text.dropColumnWarning(1), { exact: true })).toBeVisible();
    await dialog.getByLabel(text.confirmation, { exact: true }).fill('删除 main.clone');
    await syncFields.click();
    await expect(dialog.getByText('SQLite字段事务已确认提交。', { exact: true })).toBeVisible();
    expect(inspect().rows).toMatchObject([{ id: 37n, note: 'next', exact: 9223372036854775807n }]);
    expect(inspect().rows[0]).not.toHaveProperty('old_value');
    expect(readFileSync(sourcePath)).toEqual(sourceBytes);
    await dialog.getByRole('button', { name: text.close, exact: true }).click();
    expect(pageErrors).toEqual([]);
    await confirmOwnedDesktopExit(info);
  } catch (reason) {
    retainOwnedDesktopResources(info);
    throw reason;
  }
});
