import { expect, test as base } from '@playwright/test';
import { DatabaseSync } from 'node:sqlite';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Client } from 'pg';
import type { ConnectionProfile } from '../../src/shared/contracts';
import { uiCommandLabels } from '../../src/shared/uiCommands.zh-CN';
import { postgresDataCompareZh as pgEndpoint } from '../../src/shared/postgresDataCompare';
import { sqliteDataCompareZh as sqliteEndpoint } from '../../src/shared/sqliteDataCompare';
import { tableCheckedExportZh as checked } from '../../src/renderer/locales/tableCheckedExport.zh-CN';
import { postgresRecordTransferZh as transfer } from '../../src/renderer/locales/postgresRecordTransfer.zh-CN';
import { postgresTableCopyZh as pgCreate } from '../../src/renderer/locales/postgresTableCopy.zh-CN';
import { postgresTableZh as pg } from '../../src/renderer/locales/postgresTable.zh-CN';
import { sqliteTableBrowseZh as sqlite } from '../../src/renderer/locales/sqliteTableBrowse.zh-CN';
import { sqliteRecordTransferZh as sqliteTransfer } from '../../src/renderer/locales/sqliteRecordTransfer.zh-CN';
import { sqliteTableEditZh as edit } from '../../src/renderer/locales/sqliteTableEdit.zh-CN';
import { sqliteTableCreateZh as create } from '../../src/renderer/locales/sqliteTableCreate.zh-CN';
import { sqliteTableClipboardZh as clipboard } from '../../src/renderer/locales/sqliteTableClipboard.zh-CN';
import { sqliteZh } from '../../src/renderer/locales/sqlite.zh-CN';
import { zh } from '../../src/renderer/locales/zh-CN';
import { navigationMenuItem } from './navigation-menu';

type Runtime = typeof import('./desktop-fixture');
const enabled = !process.argv.includes('--list') && process.env.DBARK_STAGED_DRAFT_TRANSFER_NATIVE === '1';
const test: typeof base = enabled ? (require('./desktop-fixture') as Runtime).test : base;
test.skip(!enabled, '需要独占 PostgreSQL 连接和本轮 SQLite 文件');
test.use({ trace: 'off', video: 'off', screenshot: 'off', ...(enabled ? { preserveOnUnconfirmedExit: true } : {}) });
test.describe.configure({ timeout: 120000, retries: 0 });

test('从数据库工具选择 PostgreSQL 和 SQLite 目标后打开原字段映射并确认写入', async ({}, info) => {
  const runtime = require('./desktop-fixture') as Runtime;
  const { page, application } = runtime.ownedDesktopResources(info);
  const database = process.env.DBARK_STAGED_DRAFT_DATABASE ?? '', password = process.env.DBARK_STAGED_DRAFT_PASSWORD ?? '';
  const port = Number(process.env.DBARK_STAGED_DRAFT_PORT);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || !['darwin', 'win32'].includes(process.platform) ||
      !/^tabrelio_pg_[a-f0-9]{12}$/.test(database) || !/^[a-f0-9]{64}$/.test(password) ||
      !Number.isInteger(port) || port <= 1024 || port > 65535 || info.retry || info.config.workers !== 1) throw Error('需要本轮独占回环库和原生窗口');
  const credentials = { database, user: database, password, host: '127.0.0.1', port };
  const remote = new Client({ ...credentials, connectionTimeoutMillis: 5000 });
  const fileName = '跨驱动选表.sqlite', sqlitePath = join(runtime.dataDir, fileName);
  const sourceTable = '"public"."source_rows"', targetTable = '"public"."目标 表"';
  const check = () => {
    const owner = runtime.ownedDesktopResources(info);
    if (owner.application !== application || owner.page !== page || owner.closed) throw Error('原生窗口归属已变化');
  };
  try {
    await remote.connect();
    await remote.query(`CREATE TABLE ${sourceTable}(id bigint PRIMARY KEY, label text, amount numeric(28,12), payload bytea, wide bigint);
      INSERT INTO ${sourceTable} VALUES (1,'来源 1',1234567890123456.123456789012,decode('00ff','hex'),9223372036854775807),
        (2,'来源 2',NULL,NULL,NULL),(3,'来源 3',0.000000000001,decode('','hex'),-9223372036854775808);
      CREATE TABLE ${targetTable}(copy_id bigint PRIMARY KEY, message text, amount_copy text, copy_payload bytea);
      INSERT INTO ${targetTable}(copy_id,message) VALUES (9,'原记录')`);
    const file = new DatabaseSync(sqlitePath);
    try {
      file.exec(`CREATE TABLE source_rows (id INTEGER PRIMARY KEY, label TEXT, amount TEXT, payload BLOB, mixed ANY) STRICT;
        INSERT INTO source_rows VALUES (1,'来源 1','1234567890123456.123456789012',X'00ff','001'),(2,'来源 2',NULL,NULL,NULL),(3,'来源 3','0.000000000001',X'',-0.0);
        CREATE TABLE "目标 表" (id INTEGER PRIMARY KEY, label TEXT, amount TEXT, payload BLOB) STRICT;
        INSERT INTO "目标 表"(id,label) VALUES (9,'原记录')`);
    } finally { file.close(); }
    const pgName = '跨驱动 PostgreSQL', sqliteName = '跨驱动 SQLite';
    const profile = { ...credentials, id: '', name: pgName, dialect: 'postgresql', group: '', color: '#123456', rememberPassword: false } satisfies ConnectionProfile;
    const pgId = await page.evaluate(async input => (await window.dbark.invoke('connections.save', input)).id, profile);
    await page.reload();
    // 仅提供本轮文件路径，保存连接和两端选表均使用原生界面的正式入口。
    await application.evaluate(({ dialog }, path) => {
      const original = dialog.showOpenDialog;
      dialog.showOpenDialog = (async (...args: unknown[]) => {
        dialog.showOpenDialog = original;
        if (!(args.at(-1) as Electron.OpenDialogOptions).properties?.includes('openFile')) throw Error('仅允许本轮 SQLite 文件');
        return { canceled: false, filePaths: [path] };
      }) as typeof original;
    }, sqlitePath);
    await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: zh.common.newConnection, exact: true }, check)).click();
    const connection = page.getByRole('dialog', { name: zh.common.newConnection, exact: true });
    await connection.getByLabel(zh.connections.text006, { exact: true }).fill(sqliteName);
    await connection.getByRole('combobox').selectOption('sqlite');
    await connection.getByRole('checkbox', { name: sqliteZh.readOnly, exact: true }).uncheck();
    await connection.getByRole('button', { name: sqliteZh.choose, exact: true }).click();
    await expect(connection.locator('input[readonly]')).toHaveValue(fileName);
    await connection.getByRole('button', { name: zh.connections.text036, exact: true }).click();
    await expect(connection).toBeHidden();
    await page.evaluate(async ({ pgId, database, sourceTable, sqliteName }) => {
      const sqlite = (await window.dbark.invoke('connections.list', {})).find(item => item.name === sqliteName);
      if (!sqlite) throw Error('未找到本轮保存的 SQLite 连接');
      const settings = await window.dbark.invoke('settings.get', {});
      await window.dbark.invoke('settings.save', { ...settings, pageSize: 2, activeTabId: 'pg-source', tabs: [
        { id: 'pg-source', title: 'PostgreSQL 来源页', kind: 'table', connectionId: pgId, database, table: sourceTable },
        { id: 'sqlite-source', title: 'SQLite 来源页', kind: 'table', connectionId: sqlite.id, database: 'main', table: 'source_rows' },
      ] });
    }, { pgId, database, sourceTable, sqliteName });
    await page.reload();
    const nav = page.locator('.navigation-toolbar');
    const picker = page.getByRole('dialog', { name: transfer.targetPicker.title, exact: true });
    const targetLabel = transfer.targetPicker.target;
    const open = async () => (await navigationMenuItem(nav, { name: uiCommandLabels['staged-draft-transfer'], exact: true }, check)).click();
    const destination = picker.getByRole('button', { name: transfer.targetPicker.open, exact: true });
    const newTable = page.getByRole('dialog', { name: create.stagedTitle, exact: true });
    const newAction = (name: string) => newTable.getByRole('button', { name, exact: true });
    const newSql = newTable.locator('pre').and(newTable.getByLabel(create.sql, { exact: true }));
    const openNew = async (name: string) => {
      await open();
      await picker.getByLabel(transfer.targetPicker.dialect, { exact: true }).selectOption('sqlite');
      await picker.getByLabel(targetLabel + sqliteEndpoint.connection, { exact: true }).selectOption({ label: sqliteName });
      await expect(destination).toBeDisabled();
      await picker.getByRole('button', { name: transfer.targetPicker.newSqlite, exact: true }).click();
      await newTable.getByLabel(create.name, { exact: true }).fill(name);
    };
    const localRead = (sql: string, ...parameters: string[]) => {
      const db = new DatabaseSync(sqlitePath, { readOnly: true });
      try { return db.prepare(sql).all(...parameters); }
      finally { db.close(); }
    };
    const countName = (name: string) => localRead('SELECT name FROM sqlite_schema WHERE name=?', name).length;
    const newPreview = async () => {
      await newAction(create.preview).click();
      await expect(newSql).toContainText('VALUES (?,');
    };
    const newApply = async (name: string) => {
      await newTable.getByLabel(create.confirmation, { exact: true }).fill('main.' + name);
      await newAction(create.apply).click();
    };
    const stageAgain = (isSqlite: boolean) => page.locator(isSqlite ? '.sqlite-table-tab:visible' : '.postgres-table-tab:visible')
      .getByRole('group', { name: checked.region, exact: true }).getByRole('button', { name: checked.stageTransfer, exact: true }).click();
    async function collect(isSqlite: boolean) {
      const tab = page.locator(isSqlite ? '.sqlite-table-tab:visible' : '.postgres-table-tab:visible');
      const group = tab.getByRole('group', { name: checked.region, exact: true });
      const checkbox = (row: number) => tab.getByRole('gridcell', { name: (isSqlite ? 'TEXT · 来源 ' : '来源 ') + row, exact: true })
        .locator('..').getByRole('checkbox');
      if (isSqlite) {
        await tab.getByRole('textbox', { name: sqlite.pageSizeLabel, exact: true }).fill('2');
        await tab.getByRole('button', { name: sqlite.pageSizeApply, exact: true }).click();
      }
      await checkbox(1).check();
      await group.getByRole('button', { name: checked.collect, exact: true }).click();
      await tab.getByRole('button', { name: isSqlite ? sqlite.next : pg.next, exact: true }).click();
      await checkbox(3).check();
      await group.getByRole('button', { name: checked.collect, exact: true }).click();
      await expect(group.getByRole('status')).toHaveText(checked.summary(2, 2));
      await group.getByRole('button', { name: checked.stageTransfer, exact: true }).click();
    }
    const readLocal = () => {
      const db = new DatabaseSync(sqlitePath, { readOnly: true });
      try { return db.prepare('SELECT id,label,amount,CASE WHEN payload IS NULL THEN NULL ELSE hex(payload) END AS payload FROM "目标 表" ORDER BY id').all(); }
      finally { db.close(); }
    };
    const readRemote = async () => (await remote.query(`SELECT copy_id AS id,message AS label,amount_copy AS amount,
      upper(encode(copy_payload,'hex')) AS payload FROM ${targetTable} ORDER BY copy_id`)).rows;
    const before = [{ id: 9, label: '原记录', amount: null, payload: null }];
    const after = [
      { id: 1, label: '来源 1', amount: '1234567890123456.123456789012', payload: '00FF' },
      { id: 3, label: '来源 3', amount: '0.000000000001', payload: '' }, ...before,
    ];
    await collect(false);
    await open();
    await expect(picker).toContainText(pgName);
    await picker.getByLabel(targetLabel + pgEndpoint.connection, { exact: true }).selectOption({ label: pgName });
    await picker.getByLabel(targetLabel + pgEndpoint.database, { exact: true }).selectOption(database);
    await picker.getByLabel(targetLabel + pgEndpoint.table, { exact: true }).selectOption(sourceTable);
    await expect(destination).toBeDisabled();
    await picker.getByRole('button', { name: transfer.targetPicker.close, exact: true }).click();

    await openNew('取消的新表');
    await newPreview();
    expect(countName('取消的新表')).toBe(0);
    await newAction(create.close).click();
    await newAction(create.discardClose).click();
    await expect(newTable).toBeHidden();
    expect(countName('取消的新表')).toBe(0);

    const copied = '暂存"新表';
    await openNew(copied);
    await newTable.getByLabel(create.columnName(3), { exact: true }).fill('定点数');
    await newPreview();
    expect(countName(copied)).toBe(0);
    expect(await newSql.innerText()).not.toContain('1234567890123456');
    const concurrent = new DatabaseSync(sqlitePath);
    try { concurrent.exec('CREATE TABLE concurrent_ddl (id INTEGER)'); }
    finally { concurrent.close(); }
    await newApply(copied);
    await expect(newTable.getByRole('status')).toContainText('已确认回滚');
    expect(countName(copied)).toBe(0);
    await newPreview();
    await newApply(copied);
    await expect(newTable.getByRole('status')).toContainText('已写入并核对 2 行');
    expect(localRead(`SELECT id,typeof(id) AS id_type,label,"定点数" AS amount,typeof("定点数") AS amount_type,
      hex(payload) AS payload,typeof(payload) AS payload_type,CAST(wide AS TEXT) AS wide,typeof(wide) AS wide_type
      FROM "暂存""新表" ORDER BY id`)).toEqual([
      { id: 1, id_type: 'integer', label: '来源 1', amount: '1234567890123456.123456789012', amount_type: 'text', payload: '00FF', payload_type: 'blob', wide: '9223372036854775807', wide_type: 'integer' },
      { id: 3, id_type: 'integer', label: '来源 3', amount: '0.000000000001', amount_type: 'text', payload: '', payload_type: 'blob', wide: '-9223372036854775808', wide_type: 'integer' },
    ]);
    await newAction(create.close).click();
    await expect(newTable).toBeHidden();
    await page.getByRole('button', { name: 'PostgreSQL 来源页', exact: true }).click();
    await stageAgain(false);

    await open();
    await picker.getByLabel(transfer.targetPicker.dialect, { exact: true }).selectOption('sqlite');
    await picker.getByLabel(targetLabel + sqliteEndpoint.connection, { exact: true }).selectOption({ label: sqliteName });
    await picker.getByLabel(targetLabel + sqliteEndpoint.table, { exact: true }).selectOption('目标 表');
    await destination.click();
    const sqliteMapping = page.getByRole('dialog', { name: sqliteTransfer.title('PostgreSQL'), exact: true });
    await expect(sqliteMapping).toBeVisible();
    expect(readLocal()).toEqual(before);
    await sqliteMapping.getByRole('button', { name: clipboard.stage, exact: true }).click();
    await page.locator('.sqlite-table-tab:visible').getByRole('button', { name: edit.preview, exact: true }).click();
    const review = page.getByRole('dialog', { name: edit.previewTitle, exact: true });
    await review.getByRole('checkbox', { name: edit.confirmation, exact: true }).check();
    expect(readLocal()).toEqual(before);
    await review.getByRole('button', { name: edit.submit, exact: true }).click();
    await expect.poll(readLocal).toEqual(after);
    await expect(review).toBeHidden();

    await page.getByRole('button', { name: 'SQLite 来源页', exact: true }).click();
    await collect(true);
    await open();
    await expect(picker).toContainText(sqliteName);
    await picker.getByLabel(targetLabel + pgEndpoint.connection, { exact: true }).selectOption({ label: pgName });
    await picker.getByLabel(targetLabel + pgEndpoint.database, { exact: true }).selectOption(database);
    await picker.getByLabel(targetLabel + pgEndpoint.table, { exact: true }).selectOption(targetTable);
    await destination.click();
    const pgMapping = page.getByRole('dialog', { name: transfer.title, exact: true });
    await expect(pgMapping).toContainText(transfer.tableSource.sqlite);
    const beforeRemote = before.map(row => ({ ...row, id: String(row.id) }));
    expect(await readRemote()).toEqual(beforeRemote);
    for (const [to, from] of [['copy_id', 'id'], ['message', 'label'], ['amount_copy', 'amount'], ['copy_payload', 'payload']]) {
      for (const [label, name] of [[transfer.targetColumn, to], [transfer.sourceColumn, from]]) {
        const select = pgMapping.getByLabel(label, { exact: true });
        const option = select.getByRole('option', { name: new RegExp('^' + name + ' \\(') });
        await select.selectOption({ label: (await option.textContent())! });
      }
      await pgMapping.getByRole('button', { name: transfer.add, exact: true }).click();
    }
    await pgMapping.getByRole('button', { name: pg.stage, exact: true }).click();
    await page.locator('.postgres-table-tab:visible').getByRole('button', { name: pg.preview, exact: true }).click();
    const pgReview = page.getByRole('dialog', { name: pg.preview, exact: true });
    await expect(pgReview).toBeVisible();
    expect(await readRemote()).toEqual(beforeRemote);
    await pgReview.getByRole('button', { name: pg.apply, exact: true }).click();
    await expect.poll(readRemote).toEqual(after.map(row => ({ ...row, id: String(row.id) })));

    await page.getByRole('button', { name: 'SQLite 来源页', exact: true }).click();
    await stageAgain(true);
    await openNew('保留类型');
    await newPreview();
    await expect(newSql).toContainText('"mixed" "ANY"');
    await newApply('保留类型');
    await expect(newTable.getByRole('status')).toContainText('已写入并核对 2 行');
    const mixed = localRead('SELECT mixed,typeof(mixed) AS storage FROM "保留类型" ORDER BY id');
    expect(mixed).toEqual([{ mixed: '001', storage: 'text' }, { mixed: -0, storage: 'real' }]);
    await newAction(create.close).click();
    await expect(newTable).toBeHidden();

    const pgNew = page.getByRole('dialog', { name: pgCreate.stagedTitle, exact: true });
    const pgNewAction = (name: string) => pgNew.getByRole('button', { name, exact: true });
    const pgNewSql = pgNew.locator('pre');
    const openPgNew = async (name: string) => {
      await open();
      await picker.getByLabel(targetLabel + pgEndpoint.connection, { exact: true }).selectOption({ label: pgName });
      await picker.getByLabel(targetLabel + pgEndpoint.database, { exact: true }).selectOption(database);
      await picker.getByRole('button', { name: transfer.targetPicker.newPostgres, exact: true }).click();
      await pgNew.getByLabel(pgCreate.schema, { exact: true }).selectOption('public');
      await pgNew.getByLabel(pgCreate.name, { exact: true }).fill(name);
    };
    const pgPreview = async () => {
      await pgNewAction(pgCreate.stagedPreview).click();
      await expect(pgNewSql).toContainText('VALUES');
      await expect(pgNewSql).toContainText('$1::bigint');
      await expect(pgNewSql).not.toContainText('1234567890123456');
    };
    const pgApply = async () => {
      await pgNew.getByRole('checkbox', { name: pgCreate.confirm, exact: true }).check();
      await pgNewAction(pgCreate.stagedApply).click();
    };
    const sqliteToPg = '"public"."暂存""PG副本"';
    await page.getByRole('button', { name: 'SQLite 来源页', exact: true }).click();
    await stageAgain(true);
    await openPgNew('暂存"PG副本');
    await pgPreview();
    await expect(pgNewSql).toContainText('"mixed" json');
    expect((await remote.query('SELECT to_regclass($1) AS name', [sqliteToPg])).rows).toEqual([{ name: null }]);
    await remote.query(`CREATE TABLE ${sqliteToPg}(sentinel text); INSERT INTO ${sqliteToPg} VALUES ('外部新表')`);
    await pgApply();
    await expect(pgNew.getByRole('alert')).toContainText('已存在同名关系');
    expect((await remote.query(`SELECT sentinel FROM ${sqliteToPg}`)).rows).toEqual([{ sentinel: '外部新表' }]);
    await remote.query(`DROP TABLE ${sqliteToPg}`);
    await pgPreview();
    await pgApply();
    await expect(pgNew).toBeHidden();
    const stagedFromSqlite = (await remote.query(`SELECT id::text, pg_typeof(id)::text AS id_type, amount, pg_typeof(amount)::text AS amount_type,
      encode(payload,'hex') AS payload, mixed::text FROM ${sqliteToPg} ORDER BY id`)).rows;
    expect(stagedFromSqlite).toEqual([
      { id: '1', id_type: 'bigint', amount: after[0].amount, amount_type: 'text', payload: '00ff', mixed: '{"type":"text","value":"001"}' },
      { id: '3', id_type: 'bigint', amount: after[1].amount, amount_type: 'text', payload: '', mixed: '{"type":"real","value":"-0"}' },
    ]);

    await page.getByRole('button', { name: 'PostgreSQL 来源页', exact: true }).click();
    await stageAgain(false);
    await openPgNew('精确小数副本');
    await pgPreview();
    await expect(pgNewSql).toContainText('"amount" numeric');
    await pgApply();
    await expect(pgNew).toBeHidden();
    const stagedFromPg = (await remote.query(`SELECT id::text, amount::text, pg_typeof(amount)::text AS amount_type, wide::text
      FROM "精确小数副本" ORDER BY id`)).rows;
    expect(stagedFromPg).toEqual([
      { id: '1', amount: after[0].amount, amount_type: 'numeric', wide: '9223372036854775807' },
      { id: '3', amount: after[1].amount, amount_type: 'numeric', wide: '-9223372036854775808' },
    ]);
    expect(runtime.pageErrors).toEqual([]);
    await writeFile(info.outputPath('两种目标独立读回.json'), JSON.stringify({
      sqlite: readLocal(), postgresql: await readRemote(), stagedFromSqlite, stagedFromPg,
    }, null, 2));
    await runtime.confirmOwnedDesktopExit(info);
  } catch (reason) {
    runtime.retainOwnedDesktopResources(info);
    throw reason;
  } finally { await remote.end(); }
});
