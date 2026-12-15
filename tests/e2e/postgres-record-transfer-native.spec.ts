import { writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, test as base } from '@playwright/test';
import { Client } from 'pg';
import { zh } from '../../src/renderer/locales/zh-CN';
import { postgresZh } from '../../src/renderer/locales/postgres.zh-CN';
import { postgresTableZh as tableText } from '../../src/renderer/locales/postgresTable.zh-CN';
import { postgresRecordTransferZh as transferText } from '../../src/renderer/locales/postgresRecordTransfer.zh-CN';
import { importMappingZh as mappingText } from '../../src/renderer/locales/importMapping.zh-CN';
import { resultInsertZh } from '../../src/renderer/locales/resultInsert.zh-CN';
import { sqliteZh } from '../../src/renderer/locales/sqlite.zh-CN';
import { sqliteRecordTransferZh as sqliteTransferText } from '../../src/renderer/locales/sqliteRecordTransfer.zh-CN';
import { sqliteTableClipboardZh as clipboardText } from '../../src/renderer/locales/sqliteTableClipboard.zh-CN';
import { sqliteTableEditZh as sqliteEditText } from '../../src/renderer/locales/sqliteTableEdit.zh-CN';
import { postgresTableCopyZh as copyText } from '../../src/renderer/locales/postgresTableCopy.zh-CN';
import { navigationMenuItem } from './navigation-menu';
import { sidebarMenuItem } from './sidebar-menu';

type Runtime = typeof import('./desktop-fixture');
const enabled = !process.argv.includes('--list') && process.env.DBARK_POSTGRES_RECORD_TRANSFER_NATIVE === '1';
const test: typeof base = enabled ? (require('./desktop-fixture') as Runtime).test : base;
test.skip(!enabled, '仅使用本轮隔离的 PostgreSQL 源库和目标库');
test.use({ trace: 'off', video: 'off', screenshot: 'off', ...(enabled ? { preserveOnUnconfirmedExit: true } : {}) });
test.describe.configure({ timeout: 120000, retries: 0 });

test('PostgreSQL 从只读视图跨库映射并追加两条记录', async ({}, info) => {
  const runtime = require('./desktop-fixture') as Runtime;
  const { page, application } = runtime.ownedDesktopResources(info);
  const directory = runtime.dataDir, observations: string[] = [];
  const mark = async (step: string) => {
    observations.push(step);
    await writeFile(info.outputPath('原生验收.json'), JSON.stringify({ platform: process.platform, directory, observations }, null, 2));
  };
  const check = () => {
    const owner = runtime.ownedDesktopResources(info);
    if (owner.page !== page || owner.application !== application || owner.closed ||
        info.config.workers !== 1 || info.timeout !== 120000 || info.retry !== 0) throw Error('原生测试归属或门槛已变化');
  };
  const database = process.env.DBARK_POSTGRES_TEST_DATABASE ?? '', targetDatabase = process.env.DBARK_POSTGRES_TRANSFER_DATABASE;
  const user = process.env.DBARK_POSTGRES_TEST_USER, password = process.env.DBARK_POSTGRES_TEST_PASSWORD ?? '';
  const port = Number(process.env.DBARK_POSTGRES_TEST_PORT);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || !/^tabrelio_pg_[a-f0-9]{12}$/.test(database) ||
      targetDatabase !== database + '_target' || user !== database || !/^[a-f0-9]{64}$/.test(password) ||
      !Number.isInteger(port) || port <= 1024 || port > 65535) throw Error('只允许本轮独占双库和 SSH 回环入口');
  const connect = (name: string) => new Client({ host: '127.0.0.1', port, database: name, user, password, ssl: false, connectionTimeoutMillis: 1500 });
  const source = connect(database), target = connect(targetDatabase);
  try {
    check();
    await source.connect(); await target.connect();
    await source.query(`CREATE SCHEMA "迁移回归"; CREATE SEQUENCE "迁移回归"."执行标记";
      CREATE VIEW "迁移回归"."源视图" AS SELECT * FROM (VALUES
        ('第一行'::text, 9007199254740993.000000000000000001::numeric(40,18), decode('00ff','hex'), NULL::text),
        ('第二行', 0.000000000000000001::numeric(40,18), decode('','hex'), ''),
        ('不勾选', 3::numeric(40,18), NULL::bytea, '保留')
      ) AS rows(source_note, amount, raw, missing) ORDER BY amount DESC`);
    await target.query(`CREATE SCHEMA "迁移回归";
      CREATE TABLE "迁移回归"."目标表" (
        id bigint GENERATED ALWAYS AS IDENTITY (START WITH 9007199254740993) PRIMARY KEY,
        memo text NOT NULL, amount numeric(40,18), raw bytea, missing text DEFAULT '数据库默认', exact_integer bigint,
        derived text GENERATED ALWAYS AS (memo || '-生成') STORED
      )`);
    const readTarget = async () => (await target.query(`SELECT id::text, memo, amount::text, encode(raw,'hex') AS raw,
      missing, derived FROM "迁移回归"."目标表" ORDER BY id`)).rows;
    const title = '跨库复制隔离连接';
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: zh.common.newConnection, exact: true }, check)).click();
    const form = page.getByRole('dialog', { name: zh.common.newConnection, exact: true });
    await form.getByLabel(zh.connections.text006, { exact: true }).fill(title);
    await form.getByRole('combobox').selectOption('postgresql');
    await form.getByLabel(zh.connections.text010, { exact: true }).fill(String(port));
    await form.getByLabel(zh.common.user, { exact: true }).fill(user);
    await form.getByLabel(zh.connections.text011, { exact: true }).fill(password);
    await form.getByLabel(zh.connections.text012, { exact: true }).fill(database);
    await form.getByLabel(zh.connections.text016, { exact: true }).uncheck();
    await form.getByRole('button', { name: zh.connections.text036, exact: true }).click();
    await expect(form).toBeHidden();
    await page.locator('.connection-row').filter({ hasText: title }).locator('.tree-label').click();
    const databases = page.locator('.database-row');
    const open = async (name: string, table: string) => {
      await databases.getByRole('button', { name, exact: true }).click();
      await page.locator('.object-row .tree-label').getByText(table, { exact: true }).click();
    };
    await open(database, '"迁移回归"."源视图"');
    const tab = page.locator('.postgres-table-tab:visible');
    const button = (name: string) => tab.getByRole('button', { name, exact: true });
    for (const name of ['第二行', '第一行']) {
      await tab.getByRole('row').filter({ has: page.getByRole('gridcell', { name, exact: true }) }).getByRole('checkbox').check();
    }
    await button(transferText.capture).click();
    await expect(tab.getByRole('status')).toContainText(transferText.captured(2));
    await expect(button(transferText.open)).toBeDisabled();
    await mark('从只读视图逆序勾选两条记录，当前源表无法作为目标');

    await open(targetDatabase, '"迁移回归"."目标表"');
    await expect(tab).toBeVisible();
    const targetTabId = await page.locator('[data-active-workspace-tab="true"]').getAttribute('data-workspace-tab-id');
    expect(targetTabId).toBeTruthy();
    await button(transferText.open).click();
    const dialog = page.getByRole('dialog', { name: transferText.title, exact: true });
    await expect(dialog).toContainText(`${title} / ${database} / "迁移回归"."源视图"`);
    await expect(dialog).toContainText(`${title} / ${targetDatabase} / "迁移回归"."目标表"`);
    await dialog.getByRole('button', { name: tableText.cancel, exact: true }).click();
    expect(await readTarget()).toEqual([]);
    await button(transferText.open).click();
    const stage = dialog.getByRole('button', { name: tableText.stage, exact: true });
    await stage.click();
    await expect(dialog.getByRole('alert')).toContainText(transferText.required('memo'));
    await dialog.getByLabel(transferText.targetColumn, { exact: true }).selectOption({ label: 'memo (text)' });
    await dialog.getByLabel(transferText.sourceColumn, { exact: true }).selectOption({ label: 'source_note (text)' });
    await dialog.getByRole('button', { name: transferText.add, exact: true }).click();
    await page.screenshot({ path: info.outputPath('PostgreSQL跨库复制字段映射.png') });
    await stage.click();
    await expect(dialog).toHaveCount(0);
    await expect(button(transferText.open)).toBeDisabled();
    await expect(tab.getByRole('status')).toContainText(transferText.staged(2));
    expect(await readTarget()).toEqual([]);
    await mark('核对双库、取消零写入、缺少必填映射拒绝，手动映射后仅生成目标草稿');

    await button(tableText.preview).click();
    const review = page.getByRole('dialog', { name: tableText.preview, exact: true });
    await expect(review).toContainText('9007199254740993.000000000000000001');
    expect(await readTarget()).toEqual([]);
    await review.getByRole('button', { name: tableText.apply, exact: true }).click();
    await expect(tab.getByRole('status')).toContainText('已确认整批提交');
    expect(await readTarget()).toEqual([
      { id: '9007199254740993', memo: '第一行', amount: '9007199254740993.000000000000000001', raw: '00ff', missing: null, derived: '第一行-生成' },
      { id: '9007199254740994', memo: '第二行', amount: '0.000000000000000001', raw: '', missing: '', derived: '第二行-生成' },
    ]);
    expect((await source.query('SELECT count(*)::text AS count FROM "迁移回归"."源视图"')).rows).toEqual([{ count: '3' }]);
    expect(runtime.pageErrors).toEqual([]);
    await mark('显式提交后独立读回两条记录及精确字段，源视图三条记录仍在');

    await page.locator('.tab-select').getByText('"迁移回归"."源视图"', { exact: true }).click();
    await button(tableText.query).click();
    const query = page.locator('.postgres-query:visible');
    await query.locator('.monaco-editor').getByRole('textbox').focus();
    await page.keyboard.press((process.platform === 'darwin' ? 'Meta' : 'Control') + '+A');
    await page.keyboard.insertText(`SELECT source_note || '-查询' AS memo, '错误列'::text AS memo, amount, raw, missing,
      nextval('"迁移回归"."执行标记"') AS execution_id FROM "迁移回归"."源视图" ORDER BY amount DESC`);
    const run = query.getByRole('button', { name: postgresZh.execute, exact: true });
    await run.click();
    const captureQuery = query.getByRole('button', { name: transferText.queryCapture, exact: true });
    await expect(captureQuery).toBeDisabled();
    for (const name of ['第二行-查询', '第一行-查询']) {
      await query.getByRole('row').filter({ has: page.getByRole('gridcell', { name, exact: true }) }).getByRole('checkbox').check();
    }
    const readSequence = async () => (await source.query('SELECT last_value::text AS value FROM "迁移回归"."执行标记"')).rows;
    expect(await readSequence()).toEqual([{ value: '3' }]);
    await captureQuery.click();
    await page.locator('.tab-select').getByText('"迁移回归"."目标表"', { exact: true }).click();
    await button(transferText.openQuery).click();
    await expect(dialog).toContainText('结果集 1');
    await expect(dialog.getByRole('button', { name: transferText.remove('memo'), exact: true })).toHaveCount(0);
    const addMapping = async (targetLabel: string, sourceLabel: string) => {
      await dialog.getByLabel(transferText.targetColumn, { exact: true }).selectOption({ label: targetLabel });
      await dialog.getByLabel(transferText.sourceColumn, { exact: true }).selectOption({ label: sourceLabel });
      await dialog.getByRole('button', { name: transferText.add, exact: true }).click();
    };
    await expect(dialog.getByLabel(transferText.sourceColumn, { exact: true })).toContainText('memo (text) · 第 2 列');
    await addMapping('memo (text)', 'memo (text) · 第 1 列');
    await addMapping('amount (numeric(40,18))', 'amount (numeric) · 第 3 列');
    await page.screenshot({ path: info.outputPath('PostgreSQL查询结果跨库映射.png') });
    await stage.click();
    await expect(dialog).toHaveCount(0);
    await button(tableText.preview).click();
    await expect(review).toContainText('第一行-查询');
    await expect(review).not.toContainText('错误列');
    expect(await readTarget()).toHaveLength(2);
    await review.getByRole('button', { name: tableText.apply, exact: true }).click();
    await expect(tab.getByRole('status')).toContainText('已确认整批提交');
    expect((await readTarget()).slice(2)).toEqual([
      { id: '9007199254740995', memo: '第一行-查询', amount: '9007199254740993.000000000000000001', raw: '00ff', missing: null, derived: '第一行-查询-生成' },
      { id: '9007199254740996', memo: '第二行-查询', amount: '0.000000000000000001', raw: '', missing: '', derived: '第二行-查询-生成' },
    ]);
    expect(await readSequence()).toEqual([{ value: '3' }]);
    expect(runtime.pageErrors).toEqual([]);
    await mark('暂存查询勾选行，重复别名按列位置手动映射，确认后准确新增两行且原 SQL 未重跑');
    await expect(tab.getByRole('gridcell', { name: '第二行-查询', exact: true })).toBeVisible();
    await expect(button(tableText.refresh)).toBeEnabled();

    const sqlitePath = join(directory, 'transfer-source.sqlite');
    const sqliteFile = new DatabaseSync(sqlitePath);
    try {
      sqliteFile.exec(`CREATE TABLE transfer_source(memo TEXT, exact_integer INTEGER, precise TEXT, raw BLOB, missing TEXT, mixed);
        INSERT INTO transfer_source VALUES
        ('SQLite甲', 9223372036854775807, '9007199254740993.000000000000000001', X'00FF', NULL, X'AA'),
        ('SQLite乙', -9223372036854775808, '0.000000000000000001', X'', '', 7),
        ('SQLite不选', 0, '0', NULL, '保留', 8)`);
    } finally { sqliteFile.close(); }
    await application.evaluate(({ dialog }, file) => {
      const original = dialog.showOpenDialog;
      dialog.showOpenDialog = (async (...args: unknown[]) => {
        dialog.showOpenDialog = original;
        const options = args.at(-1) as Electron.OpenDialogOptions;
        if (!options.properties?.includes('openFile')) throw Error('拒绝与本例无关的文件对话框');
        return { canceled: false, filePaths: [file] };
      }) as typeof dialog.showOpenDialog;
    }, sqlitePath);
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: zh.common.newConnection, exact: true }, check)).click();
    await form.getByLabel(zh.connections.text006, { exact: true }).fill('跨引擎 SQLite 只读源');
    await form.getByRole('combobox').selectOption('sqlite');
    await expect(form.getByRole('checkbox', { name: sqliteZh.readOnly, exact: true })).toBeChecked();
    await form.getByRole('button', { name: sqliteZh.choose, exact: true }).click();
    await expect(form.locator('input[readonly]')).toHaveValue('transfer-source.sqlite');
    await form.getByRole('button', { name: zh.connections.text036, exact: true }).click();
    await expect(form).toBeHidden();
    const sqliteNode = page.locator('.connection-node').filter({ hasText: '跨引擎 SQLite 只读源' });
    await sqliteNode.locator('.connection-row .tree-label').click();
    await sqliteNode.locator('.database-row .tree-label').getByText('main', { exact: true }).click();
    const object = sqliteNode.locator('.object-row').filter({ hasText: 'transfer_source' });
    await object.locator('.tree-label').click();
    await (await sidebarMenuItem(object, { name: sqliteZh.selectQuery + ' transfer_source', exact: true }, check)).click();
    const sqliteQuery = page.locator('.query-tab:not(.postgres-query):visible');
    await sqliteQuery.locator('.monaco-editor').getByRole('textbox').focus();
    await page.keyboard.press((process.platform === 'darwin' ? 'Meta' : 'Control') + '+A');
    await page.keyboard.insertText('SELECT memo, exact_integer, precise, raw, missing, mixed FROM transfer_source ORDER BY rowid');
    await (await navigationMenuItem(sqliteQuery, { name: zh.query.text011, exact: true }, check)).click();
    for (const name of ['SQLite乙', 'SQLite甲']) {
      await sqliteQuery.getByRole('row').filter({ has: page.getByRole('gridcell', { name, exact: true }) }).getByRole('checkbox').check();
    }
    await (await navigationMenuItem(sqliteQuery, { name: transferText.queryCapture, exact: true }, check)).click();
    await page.locator('.tab-select').getByText('"迁移回归"."目标表"', { exact: true }).click();
    await button(transferText.openQuery).click();
    await expect(tab.getByRole('alert')).toContainText(transferText.refreshTarget);
    await button(tableText.refresh).click();
    await expect(button(transferText.openQuery)).toBeEnabled();
    await button(transferText.openQuery).click();
    await expect(dialog).toContainText(transferText.sqliteSource);
    await expect(dialog).toContainText('mixed (BLOB / INTEGER)');
    await expect(dialog.getByRole('button', { name: transferText.remove('exact_integer'), exact: true })).toBeVisible();
    await addMapping('amount (numeric(40,18))', 'precise (TEXT) · 第 3 列');
    await page.screenshot({ path: info.outputPath('SQLite到PostgreSQL字段映射.png') });
    await stage.click();
    await expect(dialog).toHaveCount(0);
    await button(tableText.preview).click();
    await expect(review).toContainText('9223372036854775807');
    expect(await readTarget()).toHaveLength(4);
    await review.getByRole('button', { name: tableText.apply, exact: true }).click();
    await expect(tab.getByRole('status')).toContainText('已确认整批提交');
    expect((await readTarget()).slice(4)).toEqual([
      { id: '9007199254740997', memo: 'SQLite甲', amount: '9007199254740993.000000000000000001', raw: '00ff', missing: null, derived: 'SQLite甲-生成' },
      { id: '9007199254740998', memo: 'SQLite乙', amount: '0.000000000000000001', raw: '', missing: '', derived: 'SQLite乙-生成' },
    ]);
    expect((await target.query('SELECT exact_integer::text AS value FROM "迁移回归"."目标表" WHERE exact_integer IS NOT NULL ORDER BY id')).rows)
      .toEqual([{ value: '9223372036854775807' }, { value: '-9223372036854775808' }]);
    const sqliteCheck = new DatabaseSync(sqlitePath, { readOnly: true });
    try { expect(sqliteCheck.prepare('SELECT count(*) AS total FROM transfer_source').get()?.total).toBe(3); }
    finally { sqliteCheck.close(); }
    expect(runtime.pageErrors).toEqual([]);
    await mark('SQLite 只读查询按逐格类型跨引擎映射，确认后精确写入两条且源库保持');

    await expect(tab.getByRole('gridcell', { name: 'SQLite乙', exact: true })).toBeVisible();
    await button(tableText.query).click();
    await query.locator('.monaco-editor').getByRole('textbox').focus();
    await page.keyboard.press((process.platform === 'darwin' ? 'Meta' : 'Control') + '+A');
    await page.keyboard.insertText(`SELECT memo, exact_integer, amount AS precise, raw, missing
      FROM "迁移回归"."目标表" WHERE exact_integer IS NOT NULL ORDER BY id`);
    await run.click();
    for (const name of ['SQLite乙', 'SQLite甲']) {
      await query.getByRole('row').filter({ has: page.getByRole('gridcell', { name, exact: true }) }).getByRole('checkbox').check();
    }
    await captureQuery.click();
    const targetPath = join(directory, 'transfer-target.sqlite');
    const sqliteTarget = new DatabaseSync(targetPath);
    try {
      sqliteTarget.exec(`CREATE TABLE transfer_target(id INTEGER PRIMARY KEY, memo TEXT, exact_integer INTEGER,
        precise ANY, raw BLOB, missing TEXT, lossy REAL) STRICT`);
    } finally { sqliteTarget.close(); }
    await application.evaluate(({ dialog }, file) => {
      const original = dialog.showOpenDialog;
      dialog.showOpenDialog = (async (...args: unknown[]) => {
        dialog.showOpenDialog = original;
        if (!(args.at(-1) as Electron.OpenDialogOptions).properties?.includes('openFile')) throw Error('拒绝与本例无关的文件对话框');
        return { canceled: false, filePaths: [file] };
      }) as typeof dialog.showOpenDialog;
    }, targetPath);
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: zh.common.newConnection, exact: true }, check)).click();
    await form.getByLabel(zh.connections.text006, { exact: true }).fill('跨引擎 SQLite 写入目标');
    await form.getByRole('combobox').selectOption('sqlite');
    await form.getByRole('checkbox', { name: sqliteZh.readOnly, exact: true }).uncheck();
    await form.getByRole('button', { name: sqliteZh.choose, exact: true }).click();
    await expect(form.locator('input[readonly]')).toHaveValue('transfer-target.sqlite');
    await form.getByRole('button', { name: zh.connections.text036, exact: true }).click();
    await expect(form).toBeHidden();
    const sqliteTargetNode = page.locator('.connection-node').filter({ hasText: '跨引擎 SQLite 写入目标' });
    await sqliteTargetNode.locator('.connection-row .tree-label').click();
    await sqliteTargetNode.locator('.database-row .tree-label').getByText('main', { exact: true }).click();
    await sqliteTargetNode.locator('.object-row .tree-label').getByText('transfer_target', { exact: true }).dblclick();
    const sqliteTab = page.locator('.sqlite-table-tab:visible');
    await expect(sqliteTab.getByRole('grid', { name: sqliteEditText.grid, exact: true })).toBeVisible();
    const readSqliteTarget = () => {
      const db = new DatabaseSync(targetPath, { readOnly: true });
      try { return db.prepare(`SELECT memo, CAST(exact_integer AS TEXT) AS exact_integer, typeof(exact_integer) AS integer_type,
        precise, typeof(precise) AS precise_type, hex(raw) AS raw, typeof(raw) AS raw_type, missing FROM transfer_target ORDER BY id`).all(); }
      finally { db.close(); }
    };
    await (await navigationMenuItem(sqliteTab, { name: sqliteTransferText.entry('PostgreSQL'), exact: true }, check)).click();
    const sqliteMapping = page.getByRole('dialog', { name: sqliteTransferText.title('PostgreSQL'), exact: true });
    await expect(sqliteMapping).toContainText('跨引擎 SQLite 写入目标');
    await sqliteMapping.getByLabel(sqliteTransferText.sourceColumn, { exact: true }).selectOption('2');
    await expect(sqliteMapping.getByLabel(sqliteTransferText.targetColumn, { exact: true })).toHaveValue('precise');
    await expect(sqliteMapping.getByRole('option', { name: 'lossy (REAL)', exact: true })).toHaveCount(0);
    await page.screenshot({ path: info.outputPath('PostgreSQL到SQLite字段映射.png') });
    await sqliteMapping.getByRole('button', { name: clipboardText.stage, exact: true }).click();
    await expect(sqliteMapping).toHaveCount(0);
    expect(readSqliteTarget()).toEqual([]);
    await sqliteTab.getByRole('button', { name: sqliteEditText.preview, exact: true }).click();
    const sqliteReview = page.getByRole('dialog', { name: sqliteEditText.previewTitle, exact: true });
    const confirm = sqliteReview.getByRole('checkbox', { name: sqliteEditText.confirmation, exact: true });
    await expect(confirm).toBeEnabled();
    expect(readSqliteTarget()).toEqual([]);
    await confirm.check();
    await sqliteReview.getByRole('button', { name: sqliteEditText.submit, exact: true }).click();
    const expected = [
      { memo: 'SQLite甲', exact_integer: '9223372036854775807', integer_type: 'integer', precise: '9007199254740993.000000000000000001', precise_type: 'text', raw: '00FF', raw_type: 'blob', missing: null },
      { memo: 'SQLite乙', exact_integer: '-9223372036854775808', integer_type: 'integer', precise: '0.000000000000000001', precise_type: 'text', raw: '', raw_type: 'blob', missing: '' },
    ];
    await expect.poll(readSqliteTarget).toEqual(expected);
    expect(await readTarget()).toHaveLength(6);
    expect(runtime.pageErrors).toEqual([]);
    await writeFile(info.outputPath('SQLite独立读回.json'), JSON.stringify(readSqliteTarget(), null, 2));
    await mark('PostgreSQL 勾选结果到 STRICT SQLite，排除会丢精度的 REAL 目标，确认后独立读回原类型');
    await expect(sqliteReview).toBeHidden();
    await page.locator(`[data-workspace-tab-id="${targetTabId}"] .tab-select`).click();
    await button(tableText.refresh).click();
    await expect(button(copyText.open)).toBeEnabled();
    await button(copyText.open).click();
    const copyDialog = page.getByRole('dialog', { name: copyText.title, exact: true });
    await copyDialog.getByLabel(copyText.schema, { exact: true }).selectOption('public');
    await copyDialog.getByLabel(copyText.name, { exact: true }).fill('整表副本');
    await copyDialog.getByLabel(copyText.mode, { exact: true }).selectOption('data');
    await copyDialog.getByRole('button', { name: copyText.preview, exact: true }).click();
    await expect(copyDialog).toContainText('CREATE TABLE "public"."整表副本"');
    await expect(copyDialog).toContainText('OVERRIDING SYSTEM VALUE');
    expect((await target.query('SELECT to_regclass($1)::text AS value', ['"public"."整表副本"'])).rows).toEqual([{ value: null }]);
    await expect(page.locator('.toast')).toBeHidden({ timeout: 10000 });
    await page.screenshot({ path: info.outputPath('PostgreSQL整表复制预览.png') });
    await copyDialog.getByRole('checkbox', { name: copyText.confirm, exact: true }).check();
    await copyDialog.getByRole('button', { name: copyText.apply, exact: true }).click();
    await expect(copyDialog).toBeHidden();
    await expect(page.locator('.tab-select').getByText('"public"."整表副本"', { exact: true })).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: copyText.copied('6') })).toBeVisible();
    const rows = (await target.query(`SELECT id::text, memo, amount::text, encode(raw,'hex') AS raw,
      missing, derived FROM "public"."整表副本" ORDER BY id`)).rows;
    expect(rows).toEqual(await readTarget());
    expect((await target.query(`SELECT exact_integer::text AS value FROM "public"."整表副本" WHERE exact_integer IS NOT NULL ORDER BY id`)).rows)
      .toEqual([{ value: '9223372036854775807' }, { value: '-9223372036854775808' }]);
    expect((await target.query('INSERT INTO "public"."整表副本"(memo) VALUES (\'副本新行\') RETURNING id::text')).rows)
      .toEqual([{ id: '9007199254740999' }]);
    expect(await readTarget()).toHaveLength(6);
    await writeFile(info.outputPath('PostgreSQL整表独立读回.json'), JSON.stringify(rows, null, 2));
    await mark('PostgreSQL 跨 schema 创建独立表，预览零写入，确认复制六行及独立标识序列');
    await runtime.confirmOwnedDesktopExit(info);
    await mark('窗口正常退出');
  } catch (error) {
    runtime.retainOwnedDesktopResources(info);
    await mark('专项未完成，保留原窗口和工作区');
    throw error;
  } finally { await Promise.all([source.end(), target.end()]); }
});

test('PostgreSQL 暂存记录按键写入普通表和分区表，支持单一写权限并在冲突时回滚', async ({}, info) => {
  const runtime = require('./desktop-fixture') as Runtime;
  const { page, application } = runtime.ownedDesktopResources(info);
  const database = process.env.DBARK_POSTGRES_TEST_DATABASE ?? '', password = process.env.DBARK_POSTGRES_TEST_PASSWORD ?? '';
  const port = Number(process.env.DBARK_POSTGRES_TEST_PORT), restricted = `${database}_update`, restrictedPassword = randomBytes(32).toString('hex');
  const insertUser = `${database}_insert`, insertPassword = randomBytes(32).toString('hex');
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || !/^tabrelio_pg_[a-f0-9]{12}$/.test(database) ||
      process.env.DBARK_POSTGRES_TEST_USER !== database || !/^[a-f0-9]{64}$/.test(password) || !Number.isInteger(port) || port <= 1024 || port > 65535)
    throw Error('只允许本轮独占回环 PostgreSQL');
  const check = () => {
    const owner = runtime.ownedDesktopResources(info);
    if (owner.page !== page || owner.application !== application || owner.closed || info.config.workers !== 1 || info.retry) throw Error('原生测试归属已变化');
  };
  const sql = new Client({ host: '127.0.0.1', port, database, user: database, password, connectionTimeoutMillis: 3000 });
  const cases = [
    { table: 'match_skip', mode: 'skip-existing', added: 1, updated: 0, existing: 1, missing: 0 },
    { table: 'match_skip_rollback', mode: 'skip-existing', rolledBack: true },
    { table: 'match_partition', mode: 'upsert', added: 1, updated: 1, existing: 0, missing: 0 },
    { table: 'match_update', mode: 'update-existing', added: 0, updated: 1, existing: 0, missing: 1 },
    { table: 'match_identity', mode: 'upsert', added: 1, updated: 1, existing: 0, missing: 0 },
    { table: 'match_rollback', mode: 'upsert', rolledBack: true },
    { table: 'match_duplicate', mode: 'upsert', rolledBack: true },
    { table: 'match_stale', mode: 'upsert', stale: true },
  ] as const;
  const amount = '9007199254740993.000000000000000001';
  const original = { id: '100', tenant: 'A', code: '9223372036854775807', payload: '原记录', amount: '1.000000000000000000', raw: '01', guard: '原键' };
  const updated = { ...original, payload: '来源甲', amount, raw: '00ff', guard: '来源键甲' };
  const reserved = { id: '200', tenant: 'A', code: '5', payload: '保留行', amount: null, raw: null, guard: '保留键' };
  const inserted = { id: '300', tenant: 'A', code: '-9223372036854775808', payload: '来源乙', amount: null, raw: '', guard: '来源键乙' };
  const tab = page.locator('.postgres-table-tab:visible'), switchTo = (id: string) => page.locator(`[data-workspace-tab-id="${id}"] .tab-select`).click();
  try {
    await sql.connect();
    await sql.query(`CREATE TABLE public.match_source(id bigint, tenant text, code bigint, payload text, amount numeric(40,18), raw bytea, guard text);
      INSERT INTO public.match_source VALUES (100,'A',9223372036854775807,'来源甲',${amount},decode('00ff','hex'),'来源键甲'),
        (102,'A',-9223372036854775808,'来源乙',NULL,decode('','hex'),'来源键乙');
      CREATE TABLE public.match_dupe_source AS SELECT * FROM public.match_source;
      UPDATE public.match_dupe_source SET code = 9223372036854775807;
      CREATE ROLE "${restricted}" LOGIN PASSWORD '${restrictedPassword}'; CREATE ROLE "${insertUser}" LOGIN PASSWORD '${insertPassword}';
      GRANT CONNECT, TEMP ON DATABASE "${database}" TO "${restricted}", "${insertUser}";
      GRANT USAGE ON SCHEMA public TO "${restricted}", "${insertUser}";`);
    for (const { table } of cases) {
      const partition = table === 'match_partition', updateOnly = table === 'match_update';
      await sql.query(`CREATE TABLE public."${table}" (id bigint ${updateOnly ? 'NOT NULL' : 'GENERATED ALWAYS AS IDENTITY (START WITH 300)'},
        tenant text NOT NULL, code bigint NOT NULL, payload text NOT NULL, amount numeric(40,18), raw bytea, guard text NOT NULL,
        ${updateOnly ? 'required_on_insert text NOT NULL,' : partition ? 'PRIMARY KEY (tenant,id),' : 'PRIMARY KEY(id),'}
        CONSTRAINT "${table}_key" UNIQUE(tenant,code), UNIQUE(tenant,guard)) ${partition ? 'PARTITION BY LIST (tenant)' : ''}`);
      if (partition) await sql.query(`CREATE TABLE public.match_partition_a PARTITION OF public.match_partition FOR VALUES IN ('A')`);
      await sql.query(`INSERT INTO public."${table}" (id,tenant,code,payload,amount,raw,guard${updateOnly ? ',required_on_insert' : ''})
        ${updateOnly ? '' : 'OVERRIDING SYSTEM VALUE'} VALUES
        (100,'A',9223372036854775807,'原记录',1,decode('01','hex'),'原键'${updateOnly ? ",'须保留'" : ''}),
        (200,'A',5,'保留行',NULL,NULL,$1${updateOnly ? ",'须保留'" : ''})`, [table.endsWith('rollback') ? '来源键乙' : '保留键']);
    }
    await sql.query(`GRANT SELECT, UPDATE ON public.match_update TO "${restricted}";
      GRANT SELECT, INSERT ON public.match_skip, public.match_skip_rollback TO "${insertUser}";
      GRANT USAGE ON SEQUENCE public.match_skip_id_seq, public.match_skip_rollback_id_seq TO "${insertUser}"`);
    await page.evaluate(async ({ database, password, port, restricted, restrictedPassword, insertUser, insertPassword, tables }) => {
      const save = (name: string, user: string, password: string) => window.dbark.invoke('connections.save', {
        id: '', name, group: '', color: '#123456', dialect: 'postgresql', user, database, host: '127.0.0.1', port, password, rememberPassword: false,
      });
      const writer = await save('按键传输隔离连接', database, password), update = await save('仅有更新权限', restricted, restrictedPassword);
      const insert = await save('仅有新增权限', insertUser, insertPassword);
      const tab = (table: string) => ({ id: table, title: table, kind: 'table' as const, connectionId: table === 'match_update' ? update.id : table.startsWith('match_skip') ? insert.id : writer.id,
        database, table: `"public"."${table}"` });
      const settings = await window.dbark.invoke('settings.get', {});
      await window.dbark.invoke('settings.save', { ...settings, activeTabId: 'match_source', tabs: ['match_source', 'match_dupe_source', ...tables].map(tab) });
    }, { database, password, port, restricted, restrictedPassword, insertUser, insertPassword, tables: cases.map(item => item.table) });
    await page.reload();
    const evidence: unknown[] = [];
    for (const item of cases) {
      const { table, mode } = item;
      await switchTo(table === 'match_duplicate' ? 'match_dupe_source' : 'match_source');
      for (const payload of ['来源甲', '来源乙']) await tab.getByRole('row').filter({ has: page.getByRole('gridcell', { name: payload, exact: true }) }).getByRole('checkbox').check();
      await tab.getByRole('button', { name: transferText.capture, exact: true }).click();
      await switchTo(table);
      await tab.getByRole('button', { name: transferText.open, exact: true }).click();
      const mapping = page.getByRole('dialog', { name: transferText.title, exact: true });
      await mapping.getByRole('button', { name: transferText.match, exact: true }).click();
      const modeInput = mapping.getByLabel(transferText.matchMode);
      await expect(modeInput).toBeVisible();
      if (table === 'match_update') await expect(modeInput.getByRole('option', { name: transferText.matchModes.upsert })).toHaveAttribute('disabled', '');
      if (table === 'match_skip') await expect(modeInput.getByRole('option', { name: transferText.matchModes['update-existing'] })).toHaveAttribute('disabled', '');
      await modeInput.selectOption(mode);
      if (table === 'match_update') {
        const actions = mapping.getByRole('group', { name: mappingText.actions, exact: true });
        await actions.getByRole('button', { name: mappingText.clear, exact: true }).click();
        await expect(mapping.getByRole('button', { name: transferText.matchPreview, exact: true })).toBeDisabled();
        await actions.getByRole('button', { name: mappingText.position, exact: true }).click();
        await expect(mapping.getByRole('button', { name: transferText.remove('payload'), exact: true })).toBeVisible();
      }
      if (table === 'match_identity') {
        await mapping.getByLabel(transferText.targetColumn, { exact: true }).selectOption({ label: 'id (bigint)' });
        await mapping.getByLabel(transferText.sourceColumn, { exact: true }).selectOption({ label: 'id (bigint)' });
        await mapping.getByRole('button', { name: transferText.add, exact: true }).click();
      }
      const key = table === 'match_identity' ? `${table}_pkey (id)` : `${table}_key (tenant, code)`;
      await mapping.getByLabel(transferText.matchKey).selectOption({ label: key });
      const read = async () => (await sql.query(`SELECT id::text, tenant, code::text, payload, amount::text, encode(raw,'hex') AS raw, guard FROM public."${table}" ORDER BY id`)).rows;
      const initial = [original, table.endsWith('rollback') ? { ...reserved, guard: '来源键乙' } : reserved];
      await mapping.getByRole('button', { name: transferText.matchPreview, exact: true }).click();
      const preview = page.getByRole('dialog', { name: transferText.matchTitle, exact: true });
      await expect(preview.locator('pre').first()).toContainText('OPERATOR(pg_catalog.=)');
      expect(await read()).toEqual(initial);
      const confirm = preview.getByRole('button', { name: transferText.matchApply, exact: true });
      await expect(confirm).toBeDisabled();
      await preview.getByLabel(transferText.matchConfirm, { exact: true }).fill(`${database}."public"."${table}"`);
      if ('stale' in item) await sql.query('ALTER TABLE public.match_stale DROP CONSTRAINT match_stale_key');
      await confirm.click(); await expect(preview).toBeHidden();
      if ('rolledBack' in item || 'stale' in item) {
        await expect(tab.getByRole('status')).toContainText('stale' in item ? '原匹配键或写入权限已变化' : '整批已回滚');
        expect(await read()).toEqual(initial);
      } else {
        await expect(tab.getByRole('status')).toContainText(`新增 ${item.added} 行，匹配更新 ${item.updated} 行，跳过已有 ${item.existing} 行，跳过未匹配 ${item.missing} 行`);
        expect(await read()).toEqual([item.updated ? updated : original, reserved, ...(item.added ? [{ ...inserted, id: table === 'match_identity' ? '102' : '300' }] : [])].sort((a, b) => Number(a.id) - Number(b.id)));
      }
      if (table === 'match_update') expect((await sql.query('SELECT DISTINCT required_on_insert FROM public.match_update')).rows).toEqual([{ required_on_insert: '须保留' }]);
      evidence.push({ table, mode, rows: await read() });
    }
    await page.reload();
    await (await navigationMenuItem(page, { name: zh.common.taskCenter, exact: true }, check)).click();
    const receipts = page.getByRole('dialog', { name: zh.common.taskCenter, exact: true }).locator('.task-card').filter({ hasText: resultInsertZh.receiptTitle });
    await expect(receipts).toHaveCount(cases.length);
    for (const item of cases) {
      const record = receipts.filter({ hasText: `${database}."public"."${item.table}"` });
      if ('stale' in item) await expect(record).toContainText('写入未发送');
      else if ('rolledBack' in item) await expect(record).toContainText('写入已回滚');
      else await expect(record).toContainText(`新增 ${item.added} 行，匹配更新 ${item.updated} 行，跳过已有 ${item.existing} 行，跳过未匹配 ${item.missing} 行`);
    }
    expect(runtime.pageErrors).toEqual([]);
    await writeFile(info.outputPath('PostgreSQL暂存记录按键写入.json'), JSON.stringify({ platform: process.platform, evidence }, null, 2));
    await runtime.confirmOwnedDesktopExit(info);
  } catch (error) { runtime.retainOwnedDesktopResources(info); throw error; }
  finally { await sql.end(); }
});
