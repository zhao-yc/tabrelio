import { test as base, expect } from '@playwright/test';
import { reloadSqliteOutboundProfile } from './sqlite-outbound-profile-fixture';
import { DatabaseSync } from 'node:sqlite';
import { dataCompareBatchZh as batch } from '../../src/renderer/locales/dataCompareBatch.zh-CN';
import { reviewKeyedTransfer } from './sqlite-network-receipt-review-fixture';
import { join } from 'node:path';
import { Client } from 'pg';
import { postgresTableImportZh as importText, sqlitePostgresImportZh as text } from '../../src/renderer/locales/postgresTableImport.zh-CN';
import { postgresTableZh } from '../../src/renderer/locales/postgresTable.zh-CN';
import { sqliteTableBrowseZh as filterText } from '../../src/renderer/locales/sqliteTableBrowse.zh-CN';
import { fileImportConflictZh as conflictText } from '../../src/renderer/locales/fileImportConflict.zh-CN';

type Runtime = typeof import('./desktop-fixture');
const enabled = !process.argv.includes('--list') && process.env.DBARK_SQLITE_POSTGRES_IMPORT_NATIVE === '1';
const test: typeof base = enabled ? (require('./desktop-fixture') as Runtime).test : base;
test.skip(!enabled, '需要本轮独占的回环 PostgreSQL 数据库');
test.use({ trace: 'off', video: 'off', screenshot: 'off', ...(enabled ? { preserveOnUnconfirmedExit: true } : {}) });
test.describe.configure({ timeout: 120000, retries: 0 });

test('SQLite 直接传输超过 100 行，按键回读并拒绝预览后的漂移', async ({}, info) => {
  const runtime = require('./desktop-fixture') as Runtime;
  const { page, application } = runtime.ownedDesktopResources(info);
  const database = process.env.DBARK_POSTGRES_TEST_DATABASE ?? '', user = process.env.DBARK_POSTGRES_TEST_USER ?? '';
  const password = process.env.DBARK_POSTGRES_TEST_PASSWORD ?? '', port = Number(process.env.DBARK_POSTGRES_TEST_PORT);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL ||
      !['darwin', 'win32'].includes(process.platform) || info.config.workers !== 1 || info.retry ||
      database !== user || !/^tabrelio_js_[a-f0-9]{12}$/.test(database) || !/^[a-f0-9]{64}$/.test(password) ||
      !Number.isInteger(port) || port <= 1024 || port > 65535) throw Error('仅允许本轮独占 PostgreSQL 和原生源码窗口');
  const host = '127.0.0.1', reader = new Client({ host, database, user, password, port, connectionTimeoutMillis: 5000 });
  const sourcePath = join(runtime.dataDir, '直传来源.sqlite');
  const firstJson = '{ "n":9007199254740993, "s":"😀" }';
  const exactText = '{ "n":1, "n":9007199254740993 }';
  function sourceSql(sql: string) {
    const db = new DatabaseSync(sourcePath);
    try { db.exec(sql); } finally { db.close(); }
  }
  sourceSql(`
    CREATE TABLE payloads(id INTEGER PRIMARY KEY,memo TEXT NOT NULL,note TEXT,payload BLOB,measure REAL,picked INTEGER,doc ANY,raw_doc ANY) STRICT;
    WITH RECURSIVE rows(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM rows WHERE i<133)
    INSERT INTO payloads SELECT 9007199254740992+i, '来源 '||i, CASE WHEN i=1 THEN '' END,
      CASE WHEN i=1 THEN X'00ff' WHEN i=2 THEN X'' END, i/2.0, 1,
      CASE i WHEN 1 THEN '${firstJson}' WHEN 2 THEN NULL WHEN 3 THEN 'null'
        WHEN 4 THEN jsonb('{"n":9007199254740995,"s":"😀"}') WHEN 5 THEN jsonb('null') ELSE '{}' END,
      CASE i WHEN 1 THEN '${exactText}' WHEN 3 THEN 'null' WHEN 4 THEN jsonb('${exactText}') END FROM rows;
    INSERT INTO payloads VALUES(1,'应排除','不可见',X'01',3.5,0,'无效 JSON',NULL);
  `);

  try {
    await reader.connect();
    await reader.query(`
      CREATE TABLE public.sqlite_import_rows(id bigint PRIMARY KEY, memo text NOT NULL,note text,payload bytea,measure double precision,doc jsonb,raw_doc json);
      INSERT INTO public.sqlite_import_rows(id,memo) VALUES(-1,'原记录');
    `);
    // 以本用例的合成文件应答一次原生选择，后续通过正式连接保存及表页入口。
    await application.evaluate(({ dialog }, filePath) => {
      const original = dialog.showOpenDialog;
      dialog.showOpenDialog = (async (...args: unknown[]) => {
        dialog.showOpenDialog = original;
        const opts = args.at(-1) as Electron.OpenDialogOptions;
        if (!opts.filters?.[0]?.extensions.includes('sqlite')) throw Error('只允许选择本例 SQLite 来源');
        return { canceled: false, filePaths: [filePath] };
      }) as typeof original;
    }, sourcePath);
    const ids = await page.evaluate(async target => {
      const sourceId = 'sqlite-postgres-transfer-source';
      const file = await window.dbark.invoke('files.choose', { purpose: 'sqlite-database', sqliteConnectionId: sourceId });
      if (!file) throw Error('本例来源文件未获授权');
      await window.dbark.invoke('connections.save', { id: sourceId, name: 'SQLite 独占来源', group: '', color: '#123456',
        dialect: 'sqlite', sqlite: { fileToken: file.token, readOnly: true, busyTimeoutMs: 1000 } });
      const profile = await window.dbark.invoke('connections.save', { id: '', ...target, name: 'PostgreSQL 独占目标',
        group: '', color: '#123456', dialect: 'postgresql', rememberPassword: false });
      const settings = await window.dbark.invoke('settings.get', {});
      await window.dbark.invoke('settings.save', { ...settings, pageSize: 10, activeTabId: 'sqlite-postgres-target', tabs: [
        { id: 'sqlite-postgres-target', title: '直传目标', kind: 'table', connectionId: profile.id,
          database: target.database, table: '"public"."sqlite_import_rows"' },
      ] });
      return { sourceId };
    }, { host, database, user, password, port });
    await page.reload();
    const table = page.locator('.postgres-table-tab:visible');
    const openTransfer = () => table.getByRole('button', { name: text.title, exact: true }).click();
    async function preview(count = 133, sourceTable = 'payloads') {
      await openTransfer();
      const dialog = page.getByRole('dialog', { name: text.title, exact: true });
      await dialog.getByLabel(text.source, { exact: true }).selectOption(ids.sourceId);
      await dialog.getByLabel(text.table, { exact: true }).selectOption(sourceTable);
      await dialog.getByText(text.filter, { exact: true }).click();
      const filter = dialog.getByRole('group', { name: text.filter, exact: true });
      await filter.getByRole('button', { name: filterText.addFilter, exact: true }).click();
      await filter.getByLabel(filterText.filterColumn(1), { exact: true }).selectOption('picked');
      await filter.getByLabel(filterText.filterKind(1), { exact: true }).selectOption('integer');
      await filter.getByLabel(filterText.filterValue(1), { exact: true }).fill('1');
      await dialog.getByRole('button', { name: text.preview, exact: true }).click();
      await expect(dialog.locator('p').filter({ hasText: importText.records(count) })).toBeVisible({ timeout: 15000 });
      return dialog;
    }
    async function confirmKeyed(dialog: Awaited<ReturnType<typeof preview>>, mode: string) {
      await dialog.getByLabel(conflictText.mode, { exact: true }).selectOption(mode);
      await dialog.getByLabel(conflictText.key, { exact: true }).selectOption({ label: 'sqlite_import_rows_pkey (id)' });
      await dialog.getByRole('button', { name: importText.confirmConflict, exact: true }).click();
      await expect(dialog).toBeHidden({ timeout: 25000 });
    }
    const readTarget = async () => (await reader.query(`SELECT id::text,memo,note,encode(payload,'hex') AS payload,measure
      FROM public.sqlite_import_rows ORDER BY id`)).rows;
    const readJson = async () => (await reader.query(`SELECT doc::text, raw_doc::text FROM public.sqlite_import_rows
      WHERE id>0 ORDER BY id LIMIT 5`)).rows;
    const rejectJson = async (expression: string, message: RegExp) => {
      sourceSql(`UPDATE payloads SET doc=${expression} WHERE id=9007199254740993`);
      const invalid = await preview();
      await invalid.getByRole('button', { name: importText.confirm, exact: true }).click();
      await expect(table.getByText(message)).toBeVisible({ timeout: 25000 });
      expect(await readTarget()).toHaveLength(1);
      await table.getByRole('button', { name: postgresTableZh.refresh, exact: true }).click();
    };
    await rejectJson("jsonb('{\"x\":1,\"x\":2}')", /重复/);
    await rejectJson("X'33343536'", /无法确认来源格式/);
    await rejectJson("'{\"n\":1e200000}'", /22003|numeric|数值/);
    sourceSql(`UPDATE payloads SET doc='${firstJson}' WHERE id=9007199254740993`);
    const afterAppend = await preview();
    expect(await readTarget()).toHaveLength(1);
    await afterAppend.getByRole('button', { name: importText.confirm, exact: true }).click();
    await expect(afterAppend).toBeHidden({ timeout: 25000 });
    const rows = await readTarget();
    expect(rows).toHaveLength(134);
    expect(rows[1]).toEqual({ id: '9007199254740993', memo: '来源 1', note: '', payload: '00ff', measure: 0.5 });
    expect(rows[2]).toEqual({ id: '9007199254740994', memo: '来源 2', note: null, payload: '', measure: 1 });
    expect(rows.at(-1)).toMatchObject({ id: '9007199254741125', measure: 66.5 });
    const documents = await readJson();
    expect(documents[0].doc).toContain('9007199254740993');
    expect(documents[0].doc).toContain('😀');
    expect(documents[0].raw_doc).toBe(exactText);
    expect(documents.slice(1, 3)).toEqual([{ doc: null, raw_doc: null }, { doc: 'null', raw_doc: 'null' }]);
    expect(documents[3].doc).toContain('9007199254740995');
    expect(documents[3].doc).toContain('😀');
    expect(documents[3].raw_doc).toBe('{"n":1,"n":9007199254740993}');
    expect(documents[4]).toEqual({ doc: 'null', raw_doc: null });

    sourceSql(`UPDATE payloads SET memo='按键更新', doc=jsonb('{"n":18446744073709551615}') WHERE id=9007199254740993;
      INSERT INTO payloads VALUES(9007199254741126,'后续补入',NULL,NULL,67.0,1,NULL,NULL)`);
    const update = await preview(134);
    await update.getByLabel(importText.target(2), { exact: true }).selectOption('');
    await update.getByLabel(conflictText.mode, { exact: true }).selectOption('update-existing');
    await update.getByLabel(conflictText.key, { exact: true }).selectOption({ label: 'sqlite_import_rows_pkey (id)' });
    await reloadSqliteOutboundProfile(update, () => update.getByRole('button', { name: importText.close, exact: true }).click(), openTransfer);
    await expect(update.getByRole('button', { name: importText.confirmConflict, exact: true })).toHaveCount(0);
    await update.getByRole('button', { name: text.preview, exact: true }).click();
    await expect(update.locator('p').filter({ hasText: importText.records(134) })).toBeVisible();
    await expect(update.getByLabel(importText.target(2), { exact: true })).toHaveValue('');
    await expect(update.getByLabel(conflictText.mode, { exact: true })).toHaveValue('update-existing');
    await expect(update.getByLabel(conflictText.key, { exact: true }).locator('option:checked')).toHaveText('sqlite_import_rows_pkey (id)');
    await update.getByRole('checkbox', { name: batch.reviewAfterCreation, exact: true }).check();
    await update.getByRole('button', { name: importText.confirmConflict, exact: true }).click();
    await expect(update).toBeHidden({ timeout: 25000 });
    await reviewKeyedTransfer(page, 'sqlite', 6, 133);
    const updated = await readTarget();
    expect(updated).toHaveLength(134);
    expect(updated[1].memo).toBe('按键更新');
    expect((await readJson())[0].doc).toContain('18446744073709551615');

    sourceSql("UPDATE payloads SET memo='仅补入时保留目标' WHERE id=9007199254740993");
    await confirmKeyed(await preview(134), 'skip-existing');
    const inserted = await readTarget();
    expect(inserted).toHaveLength(135);
    expect(inserted[1].memo).toBe('按键更新');
    expect(inserted.at(-1)?.memo).toBe('后续补入');

    sourceSql(`UPDATE payloads SET memo='合并目标行' WHERE id=9007199254740993;
      INSERT INTO payloads VALUES(9007199254741127,'合并新行',NULL,NULL,67.5,1,'null',NULL)`);
    await confirmKeyed(await preview(135), 'upsert');
    const merged = await readTarget();
    expect(merged).toHaveLength(136);
    expect(merged[1].memo).toBe('合并目标行');
    expect(merged.at(-1)?.memo).toBe('合并新行');

    const stale = await preview(135);
    await stale.getByRole('checkbox', { name: batch.reviewAfterCreation, exact: true }).check();
    sourceSql("UPDATE payloads SET memo='预览后变化' WHERE id=9007199254740993");
    await stale.getByRole('button', { name: importText.confirm, exact: true }).click();
    await expect(table.getByText(/SQLite 来源在预览后已变化/)).toBeVisible({ timeout: 25000 });
    await expect(page.getByRole('dialog', { name: batch.sqliteNetworkTitle, exact: true })).toHaveCount(0);
    expect(await readTarget()).toEqual(merged);

    // 目标约束拒绝其中一行时，整批须保留此前已提交的数据。
    await reader.query("ALTER TABLE public.sqlite_import_rows ADD CONSTRAINT reject_transfer CHECK (memo <> '预览后变化')");
    await table.getByRole('button', { name: postgresTableZh.refresh, exact: true }).click();
    await confirmKeyed(await preview(135), 'upsert');
    await expect(table.getByText(/reject_transfer/)).toBeVisible({ timeout: 25000 });
    expect(await readTarget()).toEqual(merged);

    await reader.query(`
      ALTER TABLE public.sqlite_import_rows DROP CONSTRAINT reject_transfer;
      CREATE FUNCTION public.rewrite_sqlite_import() RETURNS trigger LANGUAGE plpgsql AS
      $$ BEGIN UPDATE public.sqlite_import_rows SET note='触发器改写' WHERE id=NEW.id; RETURN NULL; END $$;
      CREATE CONSTRAINT TRIGGER rewrite_sqlite_import AFTER INSERT ON public.sqlite_import_rows
        DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.rewrite_sqlite_import();
    `);
    sourceSql(`CREATE TABLE trigger_payloads AS SELECT * FROM payloads WHERE 0;
      INSERT INTO trigger_payloads VALUES(9007199254741128,'新行',NULL,NULL,68.0,1,'{}',NULL)`);
    await table.getByRole('button', { name: postgresTableZh.refresh, exact: true }).click();
    const rewrite = await preview(1, 'trigger_payloads');
    await expect(rewrite.getByLabel(conflictText.mode, { exact: true })).toHaveCount(0);
    await rewrite.getByRole('button', { name: importText.confirm, exact: true }).click();
    await expect(table.getByText(/目标实际字段值或行数与来源不一致/)).toBeVisible({ timeout: 25000 });
    expect(await readTarget()).toEqual(merged);
  } finally { await reader.end(); }
});
