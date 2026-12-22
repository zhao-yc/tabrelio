import { test as base, expect } from '@playwright/test';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { Client } from 'pg';
import { postgresCreateTableZh as pg } from '../../src/renderer/locales/postgresCreateTable.zh-CN';
import { sqlitePostgresCreateZh as text } from '../../src/renderer/locales/sqlitePostgresCreate.zh-CN';
import { sqliteTableBrowseZh as filters } from '../../src/renderer/locales/sqliteTableBrowse.zh-CN';
import { zh } from '../../src/renderer/locales/zh-CN';
import { clickSidebarAction } from './sidebar-menu';
import { dataCompareBatchZh as batch } from '../../src/renderer/locales/dataCompareBatch.zh-CN';
import { compareSqliteNetworkReceipt, reopenSqliteSourceReceiptProfile, reviewCreatedTable } from './sqlite-network-receipt-review-fixture';

type Runtime = typeof import('./desktop-fixture');
const enabled = !process.argv.includes('--list') && process.env.DBARK_SQLITE_POSTGRES_CREATE_NATIVE === '1';
const test: typeof base = enabled ? (require('./desktop-fixture') as Runtime).test : base;
test.skip(!enabled, '需要本轮独占的回环 PostgreSQL 数据库');
test.use({ trace: 'off', video: 'off', screenshot: 'off', ...(enabled ? { preserveOnUnconfirmedExit: true } : {}) });
test.describe.configure({ timeout: 120000, retries: 0 });

test('SQLite 到 PostgreSQL 新表传输核对全量类型、筛选、仅结构及原子回滚', async ({}, info) => {
  const runtime = require('./desktop-fixture') as Runtime;
  const { page, application } = runtime.ownedDesktopResources(info);
  const database = process.env.DBARK_POSTGRES_TEST_DATABASE ?? '', user = process.env.DBARK_POSTGRES_TEST_USER ?? '';
  const password = process.env.DBARK_POSTGRES_TEST_PASSWORD ?? '', port = Number(process.env.DBARK_POSTGRES_TEST_PORT);
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || process.env.DBARK_EXECUTABLE_PATH || process.env.DBARK_DEV_URL ||
      !['darwin', 'win32'].includes(process.platform) || info.config.workers !== 1 || info.retry ||
      database !== user || !/^tabrelio_js_[a-f0-9]{12}$/.test(database) || !/^[a-f0-9]{64}$/.test(password) ||
      !Number.isInteger(port) || port <= 1024 || port > 65535) throw Error('仅允许本轮独占 PostgreSQL 和原生源码窗口');
  const host = '127.0.0.1', observer = new Client({ host, database, user, password, port, connectionTimeoutMillis: 5000 });
  const sourcePath = join(runtime.dataDir, '建表直传来源.sqlite');
  function sourceSql(sql: string) {
    const db = new DatabaseSync(sourcePath);
    try { db.exec(sql); } finally { db.close(); }
  }
  sourceSql(`
    CREATE TABLE source_rows(id INTEGER PRIMARY KEY, memo TEXT, payload BLOB, reading REAL, mixed, picked INTEGER, ignored TEXT, doc_text TEXT, doc_blob BLOB);
    WITH RECURSIVE seq(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM seq WHERE n < 133)
    INSERT INTO source_rows SELECT 9007199254740992+n,
      CASE WHEN n=1 THEN 'a'||char(0)||'b' WHEN n=2 THEN '' END,
      CASE WHEN n=1 THEN X'00ff' WHEN n=2 THEN X'' END, n/2.0,
      CASE WHEN n=1 THEN 9007199254740993 WHEN n=2 THEN X'ff' WHEN n=4 THEN '001' END, 1, '不传输',
      CASE n WHEN 1 THEN '{ "n":1, "n":9007199254740993 }' WHEN 2 THEN 'null' END,
      CASE n WHEN 1 THEN jsonb('{"n":9007199254740993,"s":"😀"}') WHEN 2 THEN jsonb('null') END FROM seq;
    INSERT INTO source_rows VALUES(1, '筛选掉', X'01', 2.5, '其他', 0, NULL, NULL, NULL);
  `);
  await observer.connect();
  const exists = async (name: string) => (await observer.query('SELECT to_regclass($1) AS rel', ['public."' + name + '"'])).rows[0].rel !== null;
  try {
    await application.evaluate(({ dialog }, file) => {
      const original = dialog.showOpenDialog;
      dialog.showOpenDialog = (async (...args: unknown[]) => {
        dialog.showOpenDialog = original;
        if (!(args.at(-1) as Electron.OpenDialogOptions).filters?.[0]?.extensions.includes('sqlite')) throw Error('仅允许选择本例来源');
        return { canceled: false, filePaths: [file] };
      }) as typeof original;
    }, sourcePath);
    const sourceId = 'sqlite-postgres-create-source', targetName = 'PostgreSQL 独占新表目标';
    await page.evaluate(async ({ sourceId, targetName, ...target }) => {
      const file = await window.dbark.invoke('files.choose', { purpose: 'sqlite-database', sqliteConnectionId: sourceId });
      if (!file) throw Error('本例来源文件未获授权');
      await window.dbark.invoke('connections.save', { id: sourceId, name: 'SQLite 独占新表来源', group: '', color: '#123456',
        dialect: 'sqlite', sqlite: { fileToken: file.token, readOnly: true, busyTimeoutMs: 1000 } });
      await window.dbark.invoke('connections.save', { id: '', ...target, name: targetName, group: '', color: '#123456',
        dialect: 'postgresql', rememberPassword: false });
    }, { sourceId, targetName, host, database, user, password, port });
    await page.reload();
    await page.locator('.connection-row').filter({ hasText: targetName }).locator('.tree-label').click();
    const databaseLabel = page.getByRole('button', { name: database, exact: true });
    const databaseRow = page.locator('.database-row').filter({ has: databaseLabel });
    await databaseLabel.click();
    await expect(databaseLabel).toHaveAttribute('aria-expanded', 'true');
    await expect(databaseLabel).toHaveAttribute('aria-busy', 'false');
    const dialog = page.getByRole('dialog', { name: text.title, exact: true });
    const sql = dialog.locator('.pg-create-sql');
    const previewButton = dialog.getByRole('button', { name: text.preview, exact: true });
    const apply = dialog.getByRole('button', { name: text.apply, exact: true });
    const open = async (name: string) => {
      await clickSidebarAction(databaseRow, { name: zh.sidebar.text017, exact: true });
      const create = page.getByRole('dialog', { name: pg.title, exact: true });
      await create.getByRole('button', { name: text.entry, exact: true }).click();
      await dialog.getByLabel(pg.schema, { exact: true }).selectOption('public');
      await dialog.getByLabel(text.target, { exact: true }).fill(name);
      await dialog.getByLabel(text.connection, { exact: true }).selectOption(sourceId);
      await dialog.getByLabel(text.table, { exact: true }).selectOption('source_rows');
      await expect(dialog.getByLabel(text.enabled('id'), { exact: true })).toBeChecked();
    };
    const filter = async (value: string) => {
      await dialog.getByText(text.filter, { exact: true }).click();
      const field = dialog.getByRole('group', { name: text.filter, exact: true });
      await field.getByRole('button', { name: filters.addFilter, exact: true }).click();
      await field.getByLabel(filters.filterColumn(1), { exact: true }).selectOption('picked');
      await field.getByLabel(filters.filterKind(1), { exact: true }).selectOption('integer');
      await field.getByLabel(filters.filterValue(1), { exact: true }).fill(value);
    };
    const preview = async (name: string, message: string) => {
      await previewButton.click();
      await expect(dialog.getByText(message, { exact: true })).toBeVisible({ timeout: 18000 });
      expect(await exists(name)).toBe(false);
      await expect(apply).toBeDisabled();
    };
    const commit = async (confirmation: string) => {
      await dialog.getByLabel(text.key, { exact: true }).fill(confirmation);
      await apply.click();
    };
    const expectCreated = async (name: string) => {
      await expect(dialog).toBeHidden({ timeout: 25000 });
      // 先等待此次目录刷新显示新表，避免右键菜单在刷新完成时被原树节点收回。
      await expect(page.locator('.object-row').getByRole('button', { name: '"public"."' + name + '"', exact: true })).toBeVisible();
      await expect(databaseLabel).toHaveAttribute('aria-busy', 'false');
    };

    await open('selected_rows');
    await filter('1');
    await dialog.getByLabel(text.name('id'), { exact: true }).fill('source_id');
    await dialog.getByLabel(text.enabled('ignored'), { exact: true }).uncheck();
    await dialog.getByLabel(text.primary('id'), { exact: true }).check();
    await dialog.getByLabel(text.primary('picked'), { exact: true }).check();
    await dialog.getByRole('button', { name: pg.keyOrderUp(pg.primaryOrder, 2), exact: true }).click();
    const textType = dialog.getByLabel(text.storage('doc_text'), { exact: true });
    await textType.selectOption('jsonb');
    await previewButton.click();
    await expect(dialog.getByRole('alert')).toContainText('重复的对象成员名', { timeout: 20000 });
    expect(await exists('selected_rows')).toBe(false);
    await textType.selectOption('json');
    await dialog.getByLabel(text.storage('doc_blob'), { exact: true }).selectOption('jsonb');
    await preview('selected_rows', text.count(133));
    await expect(sql).toContainText('PRIMARY KEY ("picked", "source_id")');
    await expect(sql).toContainText('"memo" json');
    await expect(sql).toContainText('"doc_text" json');
    await expect(sql).toContainText('"doc_blob" jsonb');
    await expect(sql).not.toContainText('"ignored"');
    const reviewAfter = dialog.getByRole('checkbox', { name: batch.reviewAfterCreation, exact: true });
    await expect(reviewAfter).not.toBeChecked();
    await reviewAfter.check();
    await commit('public.selected_rows');
    await reviewCreatedTable(page, 'postgresql', 133);
    await expectCreated('selected_rows');
    const result = await observer.query(`SELECT source_id::text, memo::text, encode(payload, 'hex') AS bytes,
      reading, mixed::text, doc_text::text, doc_blob::text FROM public.selected_rows ORDER BY source_id`);
    expect(result.rows).toHaveLength(133);
    expect(result.rows[0]).toEqual({ source_id: '9007199254740993', memo: JSON.stringify({ type: 'text', value: 'a\0b' }),
      bytes: '00ff', reading: 0.5, mixed: JSON.stringify({ type: 'integer', value: '9007199254740993' }),
      doc_text: '{ "n":1, "n":9007199254740993 }', doc_blob: '{"n": 9007199254740993, "s": "😀"}' });
    expect(result.rows[1]).toMatchObject({ bytes: '', memo: JSON.stringify({ type: 'text', value: '' }), mixed: '{"type":"binary","base64":"/w=="}',
      doc_text: 'null', doc_blob: 'null' });
    expect(result.rows[2]).toMatchObject({ bytes: null, memo: null, mixed: null, doc_text: null, doc_blob: null });
    expect(result.rows[3].mixed).toBe('{"type":"text","value":"001"}');
    expect(result.rows.at(-1)).toMatchObject({ source_id: '9007199254741125', reading: 66.5 });
    expect((await observer.query(`SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint
      WHERE conrelid='public.selected_rows'::regclass AND contype='p'`)).rows).toEqual([{ definition: 'PRIMARY KEY (picked, source_id)' }]);

    await open('空.结构');
    await dialog.getByLabel(text.mode, { exact: true }).selectOption('structure');
    await dialog.getByLabel(text.storage('doc_blob'), { exact: true }).selectOption('jsonb');
    await preview('空.结构', text.schemaOnly);
    await expect(reviewAfter).toHaveCount(0);
    await expect(sql).toContainText('"memo" text');
    await expect(sql).toContainText('"payload" bytea');
    await expect(sql).toContainText('"doc_blob" jsonb');
    await commit('public."空.结构"');
    await expectCreated('空.结构');
    expect((await observer.query('SELECT count(*) FROM public."空.结构"')).rows[0].count).toBe('0');

    await open('empty_rows');
    await filter('9');
    await preview('empty_rows', text.empty);
    await reviewAfter.check();
    await commit('public.empty_rows');
    await reviewCreatedTable(page, 'postgresql', 0);
    await expectCreated('empty_rows');
    expect((await observer.query('SELECT count(*) FROM public.empty_rows')).rows[0].count).toBe('0');

    await open('reinspect_rows');
    await preview('reinspect_rows', text.count(134));
    await reviewAfter.check();
    sourceSql("UPDATE source_rows SET memo='预览后变化' WHERE id=1");
    await commit('public.reinspect_rows');
    await expect(dialog.getByText(/SQLite 来源在预览后已变化/)).toBeVisible({ timeout: 25000 });
    await expect(page.getByRole('dialog', { name: batch.sqliteNetworkTitle, exact: true })).toHaveCount(0);
    expect(await exists('reinspect_rows')).toBe(false);
    await dialog.getByLabel(text.primary('picked'), { exact: true }).check();
    await preview('reinspect_rows', text.count(134));
    await expect(reviewAfter).not.toBeChecked();
    await commit('public.reinspect_rows');
    await expect(dialog.getByText(/duplicate key/i)).toBeVisible({ timeout: 25000 });
    expect(await exists('reinspect_rows')).toBe(false);

    // 回滚后可由新预览重试，原预览的主键及写入计划不会复用。
    await dialog.getByLabel(text.primary('picked'), { exact: true }).uncheck();
    await preview('reinspect_rows', text.count(134));
    await commit('public.reinspect_rows');
    await expectCreated('reinspect_rows');
    expect((await observer.query('SELECT count(*) FROM public.reinspect_rows')).rows[0].count).toBe('134');
    await expect.poll(async () => {
      const saved = await page.evaluate(() => window.dbark.invoke('tasks.list', {}));
      return saved.filter(task => task.kind === 'postgres.createTable.sqlite.apply').map(task => task.dataTransferReceipt?.outcome).sort();
    }).toEqual(['completed', 'completed', 'completed', 'completed', 'not-sent', 'rolled-back']);
    const saved = await page.evaluate(() => window.dbark.invoke('tasks.list', {}));
    const transfer = saved.find(task => task.dataTransferReceipt?.tables.some(item => item.name === '"public"."selected_rows"'));
    expect(transfer?.dataTransferReceipt).toMatchObject({
      source: { dialect: 'sqlite', database: 'main' }, target: { dialect: 'postgresql', database },
      tables: [{ sourceName: 'source_rows', structure: 'created', rows: 133 }],
    });
    expect(JSON.stringify(transfer)).not.toContain('9007199254740993');

    await clickSidebarAction(databaseRow, { name: zh.sidebar.text017, exact: true });
    const manual = page.getByRole('dialog', { name: pg.title, exact: true });
    await manual.getByLabel(pg.schema, { exact: true }).selectOption('public');
    await manual.getByLabel(pg.table, { exact: true }).fill('manual_rows');
    await manual.getByRole('group', { name: pg.field(1), exact: true }).getByLabel(pg.name, { exact: true }).fill('memo');
    await manual.getByRole('button', { name: pg.preview, exact: true }).click();
    await expect(manual.locator('.pg-create-sql')).toContainText('CREATE TABLE "public"."manual_rows"');
    await manual.getByRole('button', { name: pg.apply, exact: true }).click();
    await expect(manual).toBeHidden();
    expect(await exists('manual_rows')).toBe(true);
    const history = await compareSqliteNetworkReceipt(page, '"public"."selected_rows"', [['id', 'source_id'], ['payload', 'payload'], ['reading', 'reading']], 'id');
    await expect(history.getByRole('status').filter({ hasText: '匹配键' })).toContainText('相同 133 · 仅左侧 1 · 仅右侧 0 · 字段值不同 0');
    await reopenSqliteSourceReceiptProfile(page, '"public"."selected_rows"', '"public"."empty_rows"');
  } finally { await observer.end(); }
});
