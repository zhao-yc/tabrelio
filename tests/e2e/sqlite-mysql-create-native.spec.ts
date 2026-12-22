import { test as base, expect } from '@playwright/test';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { createConnection, type RowDataPacket } from 'mysql2/promise';
import { postgresCreateTableZh as keys } from '../../src/renderer/locales/postgresCreateTable.zh-CN';
import { sqlitePostgresCreateZh as text } from '../../src/renderer/locales/sqlitePostgresCreate.zh-CN';
import { sqliteTableBrowseZh as filters } from '../../src/renderer/locales/sqliteTableBrowse.zh-CN';
import { formatText, zh } from '../../src/renderer/locales/zh-CN';
import { clickSidebarAction } from './sidebar-menu';
import { dataCompareBatchZh as batch } from '../../src/renderer/locales/dataCompareBatch.zh-CN';
import { compareSqliteNetworkReceipt, reopenSqliteSourceReceiptProfile, reviewCreatedTable } from './sqlite-network-receipt-review-fixture';

type Runtime = typeof import('./desktop-fixture');
const enabled = !process.argv.includes('--list') && process.env.DBARK_SQLITE_MYSQL_CREATE_NATIVE === '1';
const test: typeof base = enabled ? (require('./desktop-fixture') as Runtime).test : base;
test.skip(!enabled, '需要本轮独占的回环 MySQL 或 MariaDB 数据库');
test.use({ trace: 'off', video: 'off', screenshot: 'off', ...(enabled ? { preserveOnUnconfirmedExit: true } : {}) });
test.describe.configure({ timeout: 150000, retries: 0 });

test('SQLite 新建 InnoDB 表，核对筛选、完整主键、精确值及发布边界', async ({}, info) => {
  const runtime = require('./desktop-fixture') as Runtime;
  const { page, application } = runtime.ownedDesktopResources(info);
  const { DBARK_TRANSFER_DATABASE: database = '', DBARK_TRANSFER_PASSWORD: password = '', DBARK_TRANSFER_TARGET_DIALECT: dialect } = process.env;
  const port = Number(process.env.DBARK_TRANSFER_TARGET_PORT);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL ||
      !['darwin', 'win32'].includes(process.platform) || info.config.workers !== 1 || info.retry ||
      !/^tabrelio_js_[a-f0-9]{12}$/.test(database) || !/^[a-f0-9]{64}$/.test(password) ||
      dialect !== 'mysql' && dialect !== 'mariadb' || !Number.isInteger(port) || port <= 1024 || port > 65535)
    throw Error('仅允许本轮独占 MySQL／MariaDB 和原生源码窗口');
  const sourcePath = join(runtime.dataDir, '建表直传 SQLite.sqlite');
  function sourceSql(sql: string) {
    const db = new DatabaseSync(sourcePath);
    try { db.exec(sql); } finally { db.close(); }
  }
  sourceSql(`
    CREATE TABLE source_rows(id INTEGER PRIMARY KEY, label TEXT, memo TEXT, payload BLOB, reading REAL, mixed, special REAL, picked INTEGER, ignored TEXT, doc_text TEXT, doc_blob BLOB);
    WITH RECURSIVE seq(n) AS (VALUES(1) UNION ALL SELECT n + 1 FROM seq WHERE n < 133)
    INSERT INTO source_rows SELECT 9007199254740992+n, '组'||n,
      CASE WHEN n=1 THEN 'a'||char(0)||'b' WHEN n=2 THEN '' END,
      CASE WHEN n=1 THEN X'00ff' WHEN n=2 THEN X'' END, n/2.0,
      CASE WHEN n=1 THEN 9007199254740993 WHEN n=2 THEN X'ff' WHEN n=4 THEN '001' END,
      CASE WHEN n=1 THEN 1e999 WHEN n=2 THEN 2.25 END, 1, '不传输',
      CASE n WHEN 1 THEN '{ "n":9007199254740993 }' WHEN 2 THEN 'null' END,
      CASE n WHEN 1 THEN jsonb('{"n":9007199254740993,"s":"😀"}') WHEN 2 THEN jsonb('null') END FROM seq;
    INSERT INTO source_rows VALUES(1,'筛选掉','其他',X'01',2.5,NULL,NULL,0,NULL,NULL,NULL);
  `);
  const profile = { host: '127.0.0.1', port, database, user: database, password };
  const observer = await createConnection({ ...profile, supportBigNumbers: true, bigNumberStrings: true });
  const tables = async () => (await observer.execute<RowDataPacket[]>('SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA=?', [database]))[0].map(row => row.name);
  try {
    await application.evaluate(({ dialog }, file) => {
      const original = dialog.showOpenDialog;
      dialog.showOpenDialog = (async (...args: unknown[]) => {
        dialog.showOpenDialog = original;
        if (!(args.at(-1) as Electron.OpenDialogOptions).filters?.[0]?.extensions.includes('sqlite')) throw Error('仅允许本例来源');
        return { canceled: false, filePaths: [file] };
      }) as typeof original;
    }, sourcePath);
    const sourceId = 'sqlite-mysql-create-source', targetName = 'MySQL 系独占新表目标';
    await page.evaluate(async ({ sourceId, targetName, target, dialect }) => {
      const file = await window.dbark.invoke('files.choose', { purpose: 'sqlite-database', sqliteConnectionId: sourceId });
      if (!file) throw Error('本例来源文件未获授权');
      await window.dbark.invoke('connections.save', { id: sourceId, name: 'SQLite 独占新表来源', group: '', color: '#123456',
        dialect: 'sqlite', sqlite: { fileToken: file.token, readOnly: true, busyTimeoutMs: 1000 } });
      await window.dbark.invoke('connections.save', { id: '', ...target, name: targetName, group: '', color: '#123456',
        dialect: dialect as 'mysql' | 'mariadb', rememberPassword: false });
    }, { sourceId, targetName, target: profile, dialect });
    await page.reload();
    await page.locator('.connection-row').filter({ hasText: targetName }).locator('.tree-label').click();
    const databaseLabel = page.getByRole('button', { name: database, exact: true });
    const databaseRow = page.locator('.database-row').filter({ has: databaseLabel });
    await databaseLabel.click();
    await expect(databaseLabel).toHaveAttribute('aria-expanded', 'true');
    await expect(databaseLabel).toHaveAttribute('aria-busy', 'false');
    const dialog = page.getByRole('dialog', { name: text.mysqlTitle(dialect), exact: true });
    const sql = dialog.locator('.pg-create-sql'), apply = dialog.getByRole('button', { name: text.apply, exact: true });
    const open = async (name: string) => {
      await clickSidebarAction(databaseRow, { name: zh.sidebar.text017, exact: true });
      await page.getByRole('dialog', { name: formatText(zh.schema.text009, database), exact: true })
        .getByRole('button', { name: text.entry, exact: true }).click();
      await dialog.getByLabel(text.target, { exact: true }).fill(name);
      await dialog.getByLabel(text.connection, { exact: true }).selectOption(sourceId);
      await dialog.getByLabel(text.table, { exact: true }).selectOption('source_rows');
      await expect(dialog.getByLabel(text.enabled('id'), { exact: true })).toBeChecked();
    };
    const filter = async (value: string) => {
      await dialog.getByText(text.filter, { exact: true }).click();
      const group = dialog.getByRole('group', { name: text.filter, exact: true });
      await group.getByRole('button', { name: filters.addFilter, exact: true }).click();
      await group.getByLabel(filters.filterColumn(1), { exact: true }).selectOption('picked');
      await group.getByLabel(filters.filterKind(1), { exact: true }).selectOption('integer');
      await group.getByLabel(filters.filterValue(1), { exact: true }).fill(value);
    };
    const preview = async (name: string, description: string) => {
      await dialog.getByRole('button', { name: text.preview, exact: true }).click();
      await expect(dialog.getByText(description, { exact: true })).toBeVisible({ timeout: 20000 });
      expect(await tables()).not.toContain(name);
      await expect(apply).toBeDisabled();
    };
    const commit = async (name: string) => {
      await dialog.getByLabel(text.key, { exact: true }).fill(database + '.' + name);
      await apply.click();
    };
    const created = async (name: string) => {
      await expect(dialog).toBeHidden({ timeout: 25000 });
      await expect(page.locator('.object-row').getByRole('button', { name, exact: true })).toBeVisible();
      await expect(databaseLabel).toHaveAttribute('aria-busy', 'false');
      expect(await tables()).toContain(name);
      expect((await tables()).filter(name => name.startsWith('_tabrelio_stage_'))).toEqual([]);
    };

    const [settings] = await observer.query<RowDataPacket[]>('SELECT @@lower_case_table_names AS mode');
    await open(Number(settings[0].mode) === 1 ? 'Selected_Rows' : 'selected_rows');
    await filter('1');
    await dialog.getByLabel(text.enabled('ignored'), { exact: true }).uncheck();
    await dialog.getByLabel(text.name('id'), { exact: true }).fill('source_id');
    await dialog.getByLabel(text.primary('id'), { exact: true }).check();
    await dialog.getByLabel(text.primary('label'), { exact: true }).check();
    await dialog.getByRole('button', { name: keys.keyOrderUp(keys.primaryOrder, 2), exact: true }).click();
    const payloadType = dialog.getByLabel(text.storage('payload'), { exact: true });
    await payloadType.selectOption('json');
    await dialog.getByRole('button', { name: text.preview, exact: true }).click();
    await expect(dialog.getByRole('alert')).toContainText('BLOB 不是有效的 SQLite JSONB', { timeout: 20000 });
    expect(await tables()).toEqual([]);
    await payloadType.selectOption('');
    await dialog.getByLabel(text.storage('doc_text'), { exact: true }).selectOption('json');
    await dialog.getByLabel(text.storage('doc_blob'), { exact: true }).selectOption('json');
    await preview('selected_rows', text.count(133));
    await expect(sql).toContainText('PRIMARY KEY (`label`, `source_id`)');
    await expect(sql).toContainText('`label` VARCHAR(4) NOT NULL');
    await expect(sql).toContainText('`doc_text` JSON');
    await expect(sql).toContainText('`doc_blob` JSON');
    await expect(sql).not.toContainText('`ignored`');
    const reviewAfter = dialog.getByRole('checkbox', { name: batch.reviewAfterCreation, exact: true });
    await expect(reviewAfter).not.toBeChecked();
    await reviewAfter.check();
    await commit('selected_rows');
    await reviewCreatedTable(page, 'mysql', 133);
    await created('selected_rows');
    const [rows] = await observer.query<RowDataPacket[]>(`SELECT CAST(source_id AS CHAR) AS id, label, memo, HEX(payload) AS bytes,
      reading, mixed, special, CAST(doc_text AS CHAR) AS doc_text, CAST(doc_blob AS CHAR) AS doc_blob FROM selected_rows ORDER BY source_id`);
    expect(rows).toHaveLength(133);
    expect(rows[0]).toEqual({ id: '9007199254740993', label: '组1', memo: JSON.stringify({ type: 'text', value: 'a\0b' }),
      bytes: '00FF', reading: 0.5, mixed: JSON.stringify({ type: 'integer', value: '9007199254740993' }),
      special: JSON.stringify({ type: 'real', value: 'Infinity' }),
      doc_text: dialect === 'mysql' ? '{"n": 9007199254740993}' : '{ "n":9007199254740993 }',
      doc_blob: dialect === 'mysql' ? '{"n": 9007199254740993, "s": "😀"}' : '{"n":9007199254740993,"s":"😀"}' });
    expect(rows[1]).toMatchObject({ bytes: '', memo: JSON.stringify({ type: 'text', value: '' }),
      mixed: '{"type":"binary","base64":"/w=="}', doc_text: 'null', doc_blob: 'null' });
    expect(rows[2]).toMatchObject({ bytes: null, memo: null, mixed: null, doc_text: null, doc_blob: null });
    expect(rows[3].mixed).toBe('{"type":"text","value":"001"}');
    const [primary] = await observer.execute<RowDataPacket[]>(`SELECT COLUMN_NAME AS name FROM information_schema.STATISTICS
      WHERE TABLE_SCHEMA=? AND TABLE_NAME='selected_rows' AND INDEX_NAME='PRIMARY' ORDER BY SEQ_IN_INDEX`, [database]);
    expect(primary.map(row => row.name)).toEqual(['label', 'source_id']);

    await open('structure_rows');
    await dialog.getByLabel(text.mode, { exact: true }).selectOption('structure');
    await dialog.getByLabel(text.storage('doc_blob'), { exact: true }).selectOption('json');
    await preview('structure_rows', text.schemaOnly);
    await expect(reviewAfter).toHaveCount(0);
    await expect(sql).toContainText('`payload` LONGBLOB');
    await expect(sql).toContainText('`doc_blob` JSON');
    await commit('structure_rows');
    await created('structure_rows');
    expect((await observer.query<RowDataPacket[]>('SELECT COUNT(*) AS n FROM structure_rows'))[0][0].n).toBe('0');

    await open('empty_rows');
    await filter('9');
    await preview('empty_rows', text.empty);
    await reviewAfter.check();
    await commit('empty_rows');
    await reviewCreatedTable(page, 'mysql', 0);
    await created('empty_rows');
    expect((await observer.query<RowDataPacket[]>('SELECT COUNT(*) AS n FROM empty_rows'))[0][0].n).toBe('0');

    await open('retry_rows');
    await preview('retry_rows', text.count(134));
    await reviewAfter.check();
    sourceSql("UPDATE source_rows SET label='预览后变化' WHERE id=1");
    await commit('retry_rows');
    await expect(dialog.getByText(/SQLite 来源在预览后已变化/)).toBeVisible({ timeout: 25000 });
    await expect(page.getByRole('dialog', { name: batch.sqliteNetworkTitle, exact: true })).toHaveCount(0);
    expect(await tables()).not.toContain('retry_rows');
    await dialog.getByLabel(text.primary('picked'), { exact: true }).check();
    await preview('retry_rows', text.count(134));
    await expect(reviewAfter).not.toBeChecked();
    await commit('retry_rows');
    await expect(dialog.getByText(/ER_DUP_ENTRY/)).toBeVisible({ timeout: 25000 });
    expect(await tables()).not.toContain('retry_rows');
    expect((await tables()).filter(name => name.startsWith('_tabrelio_stage_'))).toEqual([]);

    await dialog.getByLabel(text.primary('picked'), { exact: true }).uncheck();
    await preview('retry_rows', text.count(134));
    await commit('retry_rows');
    await created('retry_rows');
    expect((await observer.query<RowDataPacket[]>('SELECT COUNT(*) AS n FROM retry_rows'))[0][0].n).toBe('134');
    const saved = await page.evaluate(() => window.dbark.invoke('tasks.list', {}));
    const receipts = saved.filter(task => task.kind === 'mysql.createTable.sqlite.apply').map(task => task.dataTransferReceipt);
    expect(receipts.map(receipt => receipt?.outcome).sort()).toEqual(['completed', 'completed', 'completed', 'completed', 'not-sent', 'rolled-back']);
    expect(receipts.find(receipt => receipt?.tables.some(table => table.name === 'selected_rows'))).toMatchObject({
      source: { database: 'main', dialect: 'sqlite' }, target: { database, dialect },
      tables: [{ structure: 'created', rows: 133 }],
    });
    expect(JSON.stringify(receipts)).not.toContain('9007199254740993');
    const history = await compareSqliteNetworkReceipt(page, 'selected_rows', [['id', 'source_id'], ['payload', 'payload'], ['reading', 'reading']], 'id');
    await expect(history.getByRole('status').filter({ hasText: '匹配键' })).toContainText('相同 133 · 仅左侧 1 · 仅右侧 0 · 字段值不同 0');
    await reopenSqliteSourceReceiptProfile(page, 'selected_rows', 'empty_rows');
  } finally { await observer.end(); }
});
