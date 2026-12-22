import { test as base, expect } from '@playwright/test';
import { DatabaseSync } from 'node:sqlite';
import { dataCompareBatchZh as batch } from '../../src/renderer/locales/dataCompareBatch.zh-CN';
import { reviewKeyedTransfer } from './sqlite-network-receipt-review-fixture';
import { join } from 'node:path';
import { createConnection } from 'mysql2/promise';
import { mysqlSqliteImportZh as sourceText, sqliteTableImportZh as text } from '../../src/renderer/locales/sqliteTableImport.zh-CN';
import { fileImportConflictZh as conflict } from '../../src/renderer/locales/fileImportConflict.zh-CN';
import { zh } from '../../src/renderer/locales/zh-CN';
import { navigationMenuItem } from './navigation-menu';
import { reopenSqliteNetworkImportProfile } from './sqlite-network-import-profile-fixture';

type Runtime = typeof import('./desktop-fixture');
const enabled = !process.argv.includes('--list') && process.env.DBARK_MYSQL_SQLITE_TRANSFER_NATIVE === '1';
const test: typeof base = enabled ? (require('./desktop-fixture') as Runtime).test : base;
test.skip(!enabled, '需要本轮独占 MySQL／MariaDB 和 SQLite 临时目标文件');
test.use({ trace: 'off', video: 'off', screenshot: 'off', ...(enabled ? { preserveOnUnconfirmedExit: true } : {}) });
test.describe.configure({ timeout: 120000, retries: 0 });

test('MySQL／MariaDB 向 SQLite 直传筛选的整批记录并核对实际存储值', async ({}, info) => {
  const runtime = require('./desktop-fixture') as Runtime;
  const { page, application } = runtime.ownedDesktopResources(info);
  const database = process.env.DBARK_TRANSFER_DATABASE ?? '', user = database;
  const dialect = process.env.DBARK_TRANSFER_TARGET_DIALECT ?? '';
  const password = process.env.DBARK_TRANSFER_PASSWORD ?? '', port = Number(process.env.DBARK_TRANSFER_TARGET_PORT);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL ||
      !['darwin', 'win32'].includes(process.platform) || !['mysql', 'mariadb'].includes(dialect) || info.config.workers !== 1 || info.retry || database !== user ||
      !/^tabrelio_js_[a-f0-9]{12}$/.test(database) || !/^[a-f0-9]{64}$/.test(password) ||
      !Number.isInteger(port) || port <= 1024 || port > 65535) throw Error('仅允许本轮独占 MySQL／MariaDB 和原生源码窗口');
  const host = '127.0.0.1', mysql = await createConnection({ host, database, user, password, port, connectTimeout: 5000 });
  const filePath = join(runtime.dataDir, '反向直传目标.sqlite');
  function targetSql(sql: string) {
    const db = new DatabaseSync(filePath);
    try { db.exec(sql); } finally { db.close(); }
  }
  function readTarget() {
    const db = new DatabaseSync(filePath, { readOnly: true });
    try {
      return db.prepare(`SELECT CAST(id AS TEXT) AS id, memo, note, amount, CASE WHEN payload IS NULL THEN NULL ELSE hex(payload) END AS payload,
        measure, flag, tags, exact_unsigned, typeof(doc) AS doc_type, json(doc) AS doc FROM target_rows ORDER BY target_rows.id`).all();
    } finally { db.close(); }
  }
  targetSql(`CREATE TABLE target_rows(id INTEGER PRIMARY KEY,memo TEXT NOT NULL,note TEXT,amount TEXT,payload BLOB,measure REAL,flag TEXT,tags TEXT,exact_unsigned TEXT,doc BLOB) STRICT;
    CREATE UNIQUE INDEX target_memo ON target_rows(memo COLLATE NOCASE);
    INSERT INTO target_rows(id,memo) VALUES (-1,'原目标');`);
  try {
    await mysql.query(`CREATE TABLE payloads(id BIGINT NOT NULL,memo VARCHAR(64) NOT NULL,note VARCHAR(32),amount DECIMAL(30,12),
      payload VARBINARY(16),measure DOUBLE,flag ENUM('蓝','绿'),tags SET('甲','乙'),exact_unsigned BIGINT UNSIGNED,picked INT,doc JSON) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    const seeds = Array.from({ length: 133 }, (_, index) => [(9007199254740993n + BigInt(index)).toString(), '来源 ' + (index + 1),
      index === 0 ? '' : null, index === 0 ? '1234567890123456.123456789012' : null,
      index === 0 ? Buffer.from('00ff', 'hex') : index === 1 ? Buffer.alloc(0) : null, (index + 1) / 2,
      index === 0 ? '蓝' : '绿', index === 0 ? '甲,乙' : '', index === 0 ? '18446744073709551615' : null, 1,
      index === 0 ? '{"n":9007199254740993,"s":"😀"}' : index === 1 ? 'null' : null]);
    await mysql.query('INSERT INTO payloads VALUES ?', [seeds]);
    await mysql.query("INSERT INTO payloads(id,memo,picked) VALUES(1,'应排除',0)");
    // 每次测试只让原生选择器返回本轮创建的 SQLite 文件。
    await application.evaluate(({ dialog }, path) => {
      const original = dialog.showOpenDialog;
      dialog.showOpenDialog = (async (...args: unknown[]) => {
        dialog.showOpenDialog = original;
        const options = args.at(-1) as Electron.OpenDialogOptions;
        if (!options.filters?.[0]?.extensions.includes('sqlite')) throw Error('只允许授权本轮 SQLite 目标文件');
        return { canceled: false, filePaths: [path] };
      }) as typeof original;
    }, filePath);
    const sourceId = await page.evaluate(async connection => {
      const targetId = 'mysql-sqlite-transfer-target';
      const selected = await window.dbark.invoke('files.choose', { purpose: 'sqlite-database', sqliteConnectionId: targetId });
      if (!selected) throw Error('SQLite 临时文件未授权');
      await window.dbark.invoke('connections.save', { id: targetId, name: 'SQLite 独占目标', group: '', color: '#123456',
        dialect: 'sqlite', sqlite: { fileToken: selected.token, readOnly: false, busyTimeoutMs: 1000 } });
      const profile = await window.dbark.invoke('connections.save', { id: '', ...connection, name: 'MySQL／MariaDB 独占来源',
        group: '', color: '#123456', dialect: connection.dialect, rememberPassword: false });
      const settings = await window.dbark.invoke('settings.get', {});
      await window.dbark.invoke('settings.save', { ...settings, pageSize: 10, activeTabId: 'mysql-sqlite-target', tabs: [
        { id: 'mysql-sqlite-target', kind: 'table', title: 'SQLite 直传目标', connectionId: targetId, database: 'main', table: 'target_rows' },
      ] });
      return profile.id;
    }, { host, database, user, password, port, dialect: dialect as 'mysql' | 'mariadb' });
    await page.reload();
    const table = page.locator('.sqlite-table-tab:visible'), dialog = page.getByRole('dialog', { name: sourceText.title, exact: true });
    await expect(table.getByRole('gridcell', { name: /原目标/ })).toBeVisible();
    const openTransfer = async () => (await navigationMenuItem(table.locator('.toolbar'), { name: sourceText.title, exact: true })).click();
    async function configure(rows: number, sourceTable = 'payloads', mode?: string, match = '(id)') {
      await openTransfer();
      await dialog.getByLabel(sourceText.source, { exact: true }).selectOption(sourceId);
      await dialog.getByLabel(sourceText.database, { exact: true }).selectOption(database);
      await dialog.getByLabel(sourceText.table, { exact: true }).selectOption(sourceTable);
      await dialog.getByText(sourceText.filter, { exact: true }).click();
      await dialog.getByLabel(zh.table.text009, { exact: true }).selectOption('picked');
      await dialog.getByLabel(zh.table.filterOperatorLabel, { exact: true }).selectOption('=');
      await dialog.getByLabel(zh.table.text011, { exact: true }).fill('1');
      await dialog.getByRole('button', { name: zh.table.text013, exact: true }).click();
      await dialog.getByRole('button', { name: sourceText.inspect, exact: true }).click();
      const mapping = dialog.getByRole('heading', { name: text.mapping, exact: true });
      const alert = dialog.getByRole('alert');
      await expect(mapping.or(alert).first()).toBeVisible({ timeout: 15000 });
      if (!(await mapping.isVisible())) throw Error(await alert.first().innerText());
      const jsonKind = dialog.getByLabel(text.kind('doc'), { exact: true });
      await expect(jsonKind).toHaveValue('text');
      await expect(dialog.getByLabel(text.kind('payload'), { exact: true })).toBeDisabled();
      await jsonKind.selectOption('jsonb');
      if (mode) {
        await dialog.getByLabel(conflict.mode, { exact: true }).selectOption(mode);
        const key = dialog.getByLabel(conflict.key, { exact: true });
        const id = await key.locator('option').filter({ hasText: match }).first().getAttribute('value');
        if (!id) throw Error('本例目标主键不可用');
        await key.selectOption(id);
      }
      if (mode === 'update-existing') {
        await reopenSqliteNetworkImportProfile(dialog, openTransfer, sourceText.inspect, mode);
        await expect(dialog.getByLabel(sourceText.table, { exact: true })).toHaveValue(sourceTable);
      }
      await dialog.getByRole('button', { name: text.preview, exact: true }).click();
      const report = dialog.getByText(text.reportSummary(rows, rows, 0, 0), { exact: true });
      await expect(report.or(alert).first()).toBeVisible({ timeout: 20000 });
      if (!(await report.isVisible())) throw Error(await alert.first().innerText());
      await dialog.getByLabel(text.confirmation, { exact: true }).fill('main.target_rows');
    }
    async function submit() { await dialog.getByRole('button', { name: text.apply, exact: true }).click(); }
    async function close(discard = false) {
      await dialog.getByRole('button', { name: text.close, exact: true }).click();
      if (discard) await dialog.getByRole('button', { name: text.discardClose, exact: true }).click();
      await expect(dialog).toBeHidden();
    }

    await configure(133);
    expect(readTarget()).toHaveLength(1);
    // 无主键来源把一行删后原值回插。顺序变化后仍须用新文件的实际字节校验同一批原值。
    await mysql.query('DELETE FROM payloads WHERE id=?', [seeds[0][0]]);
    await mysql.query('INSERT INTO payloads VALUES ?', [[seeds[0]]]);
    await submit();
    await expect(dialog.getByText(text.committed(133), { exact: true })).toBeVisible({ timeout: 25000 });
    const first = readTarget();
    expect(first).toHaveLength(134);
    expect(first[1]).toEqual({ id: '9007199254740993', memo: '来源 1', note: '', amount: '1234567890123456.123456789012', payload: '00FF', measure: 0.5, flag: '蓝', tags: '甲,乙', exact_unsigned: '18446744073709551615',
      doc_type: 'blob', doc: '{"n":9007199254740993,"s":"😀"}' });
    expect(first[2]).toEqual({ id: '9007199254740994', memo: '来源 2', note: null, amount: null, payload: '', measure: 1, flag: '绿', tags: '', exact_unsigned: null, doc_type: 'blob', doc: 'null' });
    expect(first[3]).toMatchObject({ doc_type: 'null', doc: null });
    await close();

    await mysql.query("UPDATE payloads SET memo='按键更新', doc='[9007199254740993]' WHERE id=9007199254740993");
    await mysql.query("INSERT INTO payloads(id,memo,picked) VALUES(9007199254741126,'缺失目标',1)");
    await configure(134, 'payloads', 'update-existing');
    await submit();
    await expect(dialog.getByText(/新增 0 行，匹配更新 133 行，跳过已有 0 行，跳过未匹配 1 行/)).toBeVisible({ timeout: 25000 });
    expect(readTarget()).toHaveLength(134);
    expect(readTarget()[1]).toMatchObject({ memo: '按键更新', doc_type: 'blob', doc: '[9007199254740993]' });
    await close();

    await mysql.query("UPDATE payloads SET memo='补入时保留原目标' WHERE id=9007199254740993");
    await configure(134, 'payloads', 'skip-existing');
    await submit();
    await expect(dialog.getByText(/新增 1 行，匹配更新 0 行，跳过已有 133 行/)).toBeVisible({ timeout: 25000 });
    expect(readTarget()).toHaveLength(135);
    expect(readTarget()[1]?.memo).toBe('按键更新');
    await dialog.getByRole('button', { name: batch.reviewExisting, exact: true }).click();
    await reviewKeyedTransfer(page, 'network', 10, 1);

    await mysql.query("UPDATE payloads SET memo='合并更新' WHERE id=9007199254740993");
    await mysql.query("INSERT INTO payloads(id,memo,picked) VALUES(9007199254741127,'合并新增',1)");
    await configure(135, 'payloads', 'upsert');
    await submit();
    await expect(dialog.getByText(/新增 1 行，匹配更新 134 行/)).toBeVisible({ timeout: 25000 });
    const merged = readTarget();
    expect(merged).toHaveLength(136);
    expect(merged[1]?.memo).toBe('合并更新');
    expect(merged.at(-1)?.memo).toBe('合并新增');
    await close();

    await configure(135);
    await mysql.query("UPDATE payloads SET memo='预检后变化' WHERE id=9007199254740993");
    await submit();
    await expect(dialog.getByText(/MySQL／MariaDB 来源结构或记录已变化/)).toBeVisible({ timeout: 25000 });
    expect(readTarget()).toEqual(merged);
    await close(true);

    // 大小写不同的 MySQL／MariaDB 来源，在目标 NOCASE 匹配键下必须按重复记录回滚。
    await mysql.query('CREATE TABLE duplicate_keys LIKE payloads');
    await mysql.query("INSERT INTO duplicate_keys(id,memo,picked) VALUES(9007199254741128,'Dupe',1),(9007199254741129,'dupe',1)");
    await configure(2, 'duplicate_keys', 'upsert', '(memo)');
    await dialog.getByRole('checkbox', { name: batch.reviewAfterCreation, exact: true }).check();
    await submit();
    await expect(dialog.getByText(text.phases['rolled-back'], { exact: true })).toBeVisible({ timeout: 25000 });
    await expect(dialog.getByRole('button', { name: batch.reviewExisting, exact: true })).toHaveCount(0);
    expect(readTarget()).toEqual(merged);
    await close(true);

    // 第二条记录触发的更新会改写已经通过逐行检查的第一条，仍须在提交前拦截。
    targetSql(`CREATE TRIGGER copy_mutation AFTER INSERT ON target_rows WHEN NEW.id=9007199254741131 BEGIN
      UPDATE target_rows SET note='触发器改写' WHERE id=9007199254741130; END;`);
    await mysql.query('CREATE TABLE only_new LIKE payloads');
    await mysql.query("INSERT INTO only_new(id,memo,picked) VALUES(9007199254741130,'新值',1),(9007199254741131,'另一行',1)");
    await configure(2, 'only_new');
    await submit();
    await expect(dialog.getByText(text.phases['rolled-back'], { exact: true })).toBeVisible({ timeout: 25000 });
    await expect(dialog.getByRole('button', { name: batch.reviewExisting, exact: true })).toHaveCount(0);
    expect(readTarget()).toEqual(merged);
  } finally { await mysql.end(); }
});
