import { test as base, expect } from '@playwright/test';
import { reloadSqliteOutboundProfile } from './sqlite-outbound-profile-fixture';
import { DatabaseSync } from 'node:sqlite';
import { dataCompareBatchZh as batch } from '../../src/renderer/locales/dataCompareBatch.zh-CN';
import { reviewKeyedTransfer } from './sqlite-network-receipt-review-fixture';
import { join } from 'node:path';
import { createConnection, type RowDataPacket } from 'mysql2/promise';
import { sqliteMysqlTransferZh as text } from '../../src/renderer/locales/sqliteMysqlTransfer.zh-CN';
import { sqliteTableBrowseZh as filterText } from '../../src/renderer/locales/sqliteTableBrowse.zh-CN';

type Runtime = typeof import('./desktop-fixture');
const enabled = !process.argv.includes('--list') && process.env.DBARK_SQLITE_MYSQL_TRANSFER_NATIVE === '1';
const test: typeof base = enabled ? (require('./desktop-fixture') as Runtime).test : base;
test.skip(!enabled, '需要本轮独占的回环 MySQL 或 MariaDB 数据库');
test.use({ trace: 'off', video: 'off', screenshot: 'off', ...(enabled ? { preserveOnUnconfirmedExit: true } : {}) });
test.describe.configure({ timeout: 150000, retries: 0 });

test('SQLite 按筛选直传已有表，复核四种写入方式和来源漂移', async ({}, info) => {
  const runtime = require('./desktop-fixture') as Runtime;
  const { page, application } = runtime.ownedDesktopResources(info);
  const { DBARK_TRANSFER_DATABASE: database = '', DBARK_TRANSFER_PASSWORD: password = '', DBARK_TRANSFER_TARGET_DIALECT: dialect = '' } = process.env;
  const port = Number(process.env.DBARK_TRANSFER_TARGET_PORT), host = '127.0.0.1';
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL ||
      !['darwin', 'win32'].includes(process.platform) || info.config.workers !== 1 || info.retry ||
      !/^tabrelio_js_[a-f0-9]{12}$/.test(database) || !/^[a-f0-9]{64}$/.test(password) || !['mysql', 'mariadb'].includes(dialect) ||
      !Number.isInteger(port) || port <= 1024 || port > 65535) throw Error('仅允许本轮独占 MySQL／MariaDB 与原生源码窗口');
  const sourcePath = join(runtime.dataDir, '直传来源.sqlite');
  const firstJson = '{ "n":9007199254740993, "s":"😀" }';
  const fourthJson = dialect === 'mariadb' ? '{ "x":1, "x":2 }' : '{}';
  function sourceSql(sql: string) {
    const db = new DatabaseSync(sourcePath);
    try { db.exec(sql); } finally { db.close(); }
  }
  sourceSql(`
    CREATE TABLE payloads(id INTEGER PRIMARY KEY, source_label TEXT, note TEXT, payload BLOB, measure REAL, picked INTEGER, doc ANY) STRICT;
    WITH RECURSIVE rows(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM rows WHERE i<133)
    INSERT INTO payloads SELECT 9007199254740992+i, '来源 '||i, CASE WHEN i=1 THEN '' END,
      CASE WHEN i=1 THEN X'00ff' WHEN i=2 THEN X'' END, i/2.0, 1,
      CASE i WHEN 1 THEN '${firstJson}' WHEN 2 THEN NULL WHEN 3 THEN 'null' WHEN 4 THEN '${fourthJson}'
        WHEN 5 THEN jsonb('{"n":9007199254740995,"s":"😀"}') WHEN 6 THEN jsonb('null') ELSE '{}' END FROM rows;
    INSERT INTO payloads VALUES(1,'应排除',NULL,NULL,3.5,0,'这不是 JSON');
  `);
  const profile = { host, port, database, user: database, password };
  const reader = await createConnection({ ...profile, supportBigNumbers: true, bigNumberStrings: true });
  try {
    await reader.query(`CREATE TABLE sqlite_import_rows(id BIGINT PRIMARY KEY, memo VARCHAR(64) NOT NULL, note VARCHAR(64),
      payload VARBINARY(16), measure DOUBLE, marker INT NOT NULL DEFAULT 17, doc JSON) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin`);
    await reader.query("INSERT INTO sqlite_import_rows (id,memo) VALUES(-1,'原记录')");
    const [server] = await reader.query<RowDataPacket[]>('SELECT @@lower_case_table_names AS nameMode');
    const mysqlMode1 = dialect === 'mysql' && Number(server[0].nameMode) === 1;
    const sibling = database + '_copy', parentAlias = database.toUpperCase();
    if (mysqlMode1) {
      // 保留一个已存在的跨库外键。它引用匹配键，更新其它字段时仍应完成。
      await reader.query('ALTER TABLE sqlite_import_rows ADD UNIQUE KEY uq_import_memo (memo)');
      await reader.query(`CREATE TABLE ${sibling}.MiXeD_Id_Ref (ref BIGINT,
        CONSTRAINT Fk_Keep_Id FOREIGN KEY (ref) REFERENCES ${parentAlias}.SQLITE_IMPORT_ROWS (ID) ON UPDATE CASCADE) ENGINE=InnoDB`);
      await reader.query(`INSERT INTO ${sibling}.mixed_id_ref VALUES (-1)`);
    }
    await application.evaluate(({ dialog }, filePath) => {
      const original = dialog.showOpenDialog;
      dialog.showOpenDialog = (async (...args: unknown[]) => {
        dialog.showOpenDialog = original;
        const opts = args.at(-1) as Electron.OpenDialogOptions;
        if (!opts.filters?.[0]?.extensions.includes('sqlite')) throw Error('只允许选择本例 SQLite 来源');
        return { canceled: false, filePaths: [filePath] };
      }) as typeof original;
    }, sourcePath);
    const sourceId = 'sqlite-mysql-transfer-source';
    await page.evaluate(async ({ sourceId, profile, dialect }) => {
      const file = await window.dbark.invoke('files.choose', { purpose: 'sqlite-database', sqliteConnectionId: sourceId });
      if (!file) throw Error('本例来源文件未获授权');
      await window.dbark.invoke('connections.save', { id: sourceId, name: 'SQLite 独占来源', group: '', color: '#123456',
        dialect: 'sqlite', sqlite: { fileToken: file.token, readOnly: true, busyTimeoutMs: 1000 } });
      const target = await window.dbark.invoke('connections.save', { id: '', ...profile, name: 'MySQL 系独占目标', group: '',
        color: '#123456', dialect: dialect as 'mysql' | 'mariadb', rememberPassword: false });
      const settings = await window.dbark.invoke('settings.get', {});
      await window.dbark.invoke('settings.save', { ...settings, pageSize: 10, activeTabId: 'sqlite-mysql-target', tabs: [
        { id: 'sqlite-mysql-target', title: '直传目标', kind: 'table', connectionId: target.id, database: profile.database, table: 'sqlite_import_rows' },
      ] });
    }, { sourceId, profile, dialect });
    await page.reload();
    const toolbar = page.locator('.table-tab:visible .table-command-toolbar');
    const modal = page.getByRole('dialog', { name: text.entry, exact: true });
    const read = async () => (await reader.query<RowDataPacket[]>(
      'SELECT id,memo,note,LOWER(HEX(payload)) AS payload,measure,marker FROM sqlite_import_rows ORDER BY id'))[0];
    const readJson = async () => (await reader.query<RowDataPacket[]>(`SELECT id,CAST(doc AS CHAR) AS doc FROM sqlite_import_rows
      WHERE id > 0 ORDER BY id LIMIT 6`))[0];
    async function openTransfer() {
      const direct = toolbar.getByRole('button', { name: text.entry, exact: true });
      const overflow = toolbar.getByRole('button', { name: '更多', exact: true });
      await expect(direct.or(overflow).first()).toBeVisible();
      if (await direct.isVisible()) await direct.click();
      else {
        await overflow.click();
        await page.getByRole('menuitem', { name: text.entry, exact: true }).click();
      }
      await expect(modal).toBeVisible();
    }
    async function preview(mode: string, count: number, error?: string) {
      await openTransfer();
      await modal.getByLabel(text.sourceConnection, { exact: true }).selectOption(sourceId);
      await modal.getByLabel(text.sourceTable, { exact: true }).selectOption('payloads');
      await modal.getByLabel(text.field('memo'), { exact: true }).selectOption('source_label');
      await modal.getByText(text.sourceFilter, { exact: true }).click();
      const filter = modal.getByRole('group', { name: text.sourceFilter, exact: true });
      await filter.getByRole('button', { name: filterText.addFilter, exact: true }).click();
      await filter.getByLabel(filterText.filterColumn(1), { exact: true }).selectOption('picked');
      await filter.getByLabel(filterText.filterKind(1), { exact: true }).selectOption('integer');
      await filter.getByLabel(filterText.filterValue(1), { exact: true }).fill('1');
      await modal.getByLabel(text.mode, { exact: true }).selectOption(mode);
      if (mode === 'update-existing') {
        await reloadSqliteOutboundProfile(modal, () => modal.getByRole('button', { name: text.close, exact: true }).click(), openTransfer);
        await expect(modal.getByLabel(text.field('memo'), { exact: true })).toHaveValue('source_label');
        await expect(modal.getByLabel(text.mode, { exact: true })).toHaveValue(mode);
        await expect(modal.getByLabel(text.key, { exact: true })).toHaveValue('PRIMARY');
        await expect(modal.getByRole('button', { name: text.apply, exact: true })).toHaveCount(0);
      }
      await modal.getByRole('button', { name: text.preview, exact: true }).click();
      if (error) {
        await expect(modal.getByRole('alert')).toContainText(error, { timeout: 25000 });
        await expect(modal.getByRole('button', { name: text.apply, exact: true })).toHaveCount(0);
        await modal.getByRole('button', { name: text.close, exact: true }).click();
      } else await expect(modal.getByText(text.previewed(count), { exact: true })).toBeVisible({ timeout: 25000 });
    }
    async function apply(count: number, review = false) {
      await modal.getByRole('button', { name: text.apply, exact: true }).click();
      await expect(modal.getByText(text.committed(count), { exact: false })).toBeVisible({ timeout: 25000 });
      if (review) {
        await modal.getByRole('button', { name: batch.reviewExisting, exact: true }).click();
        await reviewKeyedTransfer(page, 'sqlite', 6, 133);
      } else await modal.getByRole('button', { name: text.close, exact: true }).click();
      await expect(modal).toBeHidden();
    }

    sourceSql("UPDATE payloads SET doc='{\"invalid\":' WHERE id=9007199254740993");
    await preview('append', 133, 'JSON');
    sourceSql("UPDATE payloads SET doc=X'7b7d' WHERE id=9007199254740993");
    await preview('append', 133, '不是有效的 SQLite JSONB');
    sourceSql("UPDATE payloads SET doc=X'33343536' WHERE id=9007199254740993");
    await preview('append', 133, '无法确认来源格式');
    if (dialect === 'mysql') {
      sourceSql("UPDATE payloads SET doc='{\"n\":0.123456789012345678901}' WHERE id=9007199254740993");
      await preview('append', 133, '丢失精度或改变');
    }
    sourceSql(`UPDATE payloads SET doc='${firstJson}' WHERE id=9007199254740993`);
    await preview('append', 133);
    expect(await read()).toHaveLength(1);
    await apply(133);
    const rows = await read();
    expect(rows).toHaveLength(134);
    expect(rows[1]).toEqual({ id: '9007199254740993', memo: '来源 1', note: '', payload: '00ff', measure: 0.5, marker: 17 });
    expect(rows[2]).toMatchObject({ id: '9007199254740994', note: null, payload: '' });
    const documents = await readJson();
    expect(documents[0].doc).toContain('9007199254740993');
    expect(documents[0].doc).toContain('😀');
    expect(documents.slice(1, 4).map(row => row.doc)).toEqual([null, 'null', fourthJson]);
    expect(documents[4].doc).toContain('9007199254740995');
    expect(documents[4].doc).toContain('😀');
    expect(documents[5].doc).toBe('null');
    if (dialect === 'mariadb') expect(documents[0].doc).toBe(firstJson);
    sourceSql(`UPDATE payloads SET source_label='更新', doc=jsonb('{"n":18446744073709551615}') WHERE id=9007199254740993;
      INSERT INTO payloads VALUES(9007199254741126,'补入',NULL,NULL,67.0,1,NULL)`);
    await preview('update-existing', 134);
    await apply(133, true);
    expect(await read()).toHaveLength(134);
    expect((await read())[1].memo).toBe('更新');
    expect((await readJson())[0].doc).toContain('18446744073709551615');
    sourceSql("UPDATE payloads SET source_label='跳过已有' WHERE id=9007199254740993");
    await preview('skip-existing', 134);
    await apply(1);
    expect((await read())[1].memo).toBe('更新');
    expect((await read()).at(-1)?.memo).toBe('补入');
    sourceSql(`UPDATE payloads SET source_label='合并' WHERE id=9007199254740993;
      INSERT INTO payloads VALUES(9007199254741127,'合并新增',NULL,NULL,67.5,1,'null')`);
    await preview('merge', 135);
    await apply(135);
    const merged = await read();
    expect(merged).toHaveLength(136);
    expect(merged[1].memo).toBe('合并');
    expect(merged.at(-1)?.memo).toBe('合并新增');

    await preview('merge', 135);
    sourceSql("UPDATE payloads SET source_label='来源漂移' WHERE id=9007199254740993");
    await modal.getByRole('button', { name: text.apply, exact: true }).click();
    await expect(modal.getByText(/来源在预览后已变化/)).toBeVisible({ timeout: 25000 });
    expect(await read()).toEqual(merged);
    await modal.getByRole('button', { name: text.close, exact: true }).click();

    await preview('merge', 135);
    await reader.query("UPDATE sqlite_import_rows SET memo='目标漂移' WHERE id=9007199254740993");
    const changedTarget = await read();
    await modal.getByRole('button', { name: text.apply, exact: true }).click();
    await expect(modal.getByText(/目标原值已变化/)).toBeVisible({ timeout: 25000 });
    expect(await read()).toEqual(changedTarget);
    await modal.getByRole('button', { name: text.close, exact: true }).click();

    // 唯一键拒绝发生在追加事务内，验证整个目标仍与原回执一致。
    await preview('append', 135);
    await modal.getByRole('checkbox', { name: batch.reviewAfterCreation, exact: true }).check();
    await modal.getByRole('button', { name: text.apply, exact: true }).click();
    await expect(modal.getByText(/本批记录均已回滚/)).toBeVisible({ timeout: 25000 });
    await expect(modal.getByRole('button', { name: batch.reviewExisting, exact: true })).toHaveCount(0);
    expect(await read()).toEqual(changedTarget);

    if (mysqlMode1) {
      await modal.getByRole('button', { name: text.close, exact: true }).click();
      await preview('merge', 135);
      // 在预览后创建跨库引用。执行必须识别同一小写父表并保住现有数据，不能触发级联更新。
      await reader.query(`CREATE TABLE ${sibling}.MiXeD_Memo_Ref (memo VARCHAR(64),
        CONSTRAINT Fk_Protect_Memo FOREIGN KEY (memo) REFERENCES ${parentAlias}.SQLITE_IMPORT_ROWS (MEMO) ON UPDATE CASCADE)
        ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin`);
      await reader.query(`INSERT INTO ${sibling}.mixed_memo_ref VALUES ('目标漂移')`);
      await modal.getByRole('button', { name: text.apply, exact: true }).click();
      await expect(modal.getByRole('alert')).toContainText('合并会更新外键「Fk_Protect_Memo」引用的目标字段', { timeout: 25000 });
      expect(await read()).toEqual(changedTarget);
      expect((await reader.query(`SELECT memo FROM ${sibling}.mixed_memo_ref`))[0]).toEqual([{ memo: '目标漂移' }]);
    }
  } finally {
    await reader.end();
  }
});
