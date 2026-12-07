import { test as base, expect } from '@playwright/test';
import { DatabaseSync } from 'node:sqlite';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Client } from 'pg';
import { createConnection } from 'mysql2/promise';
import type { ConnectionProfile } from '../../src/shared/contracts';
import { tableCheckedExportZh as checkedText } from '../../src/renderer/locales/tableCheckedExport.zh-CN';
import { postgresRecordTransferZh as transferText } from '../../src/renderer/locales/postgresRecordTransfer.zh-CN';
import { postgresTableZh as postgresText } from '../../src/renderer/locales/postgresTable.zh-CN';
import { sqliteTableBrowseZh as sqliteBrowseText } from '../../src/renderer/locales/sqliteTableBrowse.zh-CN';
import { sqliteZh } from '../../src/renderer/locales/sqlite.zh-CN';
import { zh } from '../../src/renderer/locales/zh-CN';
import { navigationMenuItem } from './navigation-menu';

type Runtime = typeof import('./desktop-fixture');
const enabled = !process.argv.includes('--list') && process.env.DBARK_PG_COLLECTED_TRANSFER_NATIVE === '1';
const test: typeof base = enabled ? (require('./desktop-fixture') as Runtime).test : base;
test.skip(!enabled, '需要本轮独占的回环 PostgreSQL 目标库');
test.use({ trace: 'off', video: 'off', screenshot: 'off', ...(enabled ? { preserveOnUnconfirmedExit: true } : {}) });
test.describe.configure({ timeout: 120000, retries: 0 });

test('从两页暂存到 PostgreSQL，按原序追加并在第二行冲突时回滚', async ({}, info) => {
  const runtime = require('./desktop-fixture') as Runtime;
  const { page, application } = runtime.ownedDesktopResources(info);
  const dialect = process.env.DBARK_PG_COLLECTED_DIALECT;
  const endpoint = (prefix: string) => {
    const database = process.env[prefix + '_DATABASE'] ?? '', password = process.env[prefix + '_PASSWORD'] ?? '';
    const port = Number(process.env[prefix + '_PORT']);
    if (!/^[a-f0-9]{64}$/.test(password) || !Number.isInteger(port) || port <= 1024 || port > 65535)
      throw Error('仅允许独占数据库和本机回环端口');
    return { host: '127.0.0.1', port, database, user: database, password };
  };
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || !['darwin', 'win32'].includes(process.platform) ||
      (dialect !== 'sqlite' && dialect !== 'postgresql' && dialect !== 'mysql' && dialect !== 'mariadb')) throw Error('需要本轮独占实库和原生窗口');
  const sourceLabel = transferText.tableSource[dialect];
  const targetConfig = endpoint('DBARK_PG_COLLECTED_TARGET');
  const batch = /^tabrelio_pg_([a-f0-9]{12})_target$/.exec(targetConfig.database)?.[1];
  if (!batch) throw Error('目标库不属于 PostgreSQL 跨页验证');
  const sourceConfig = dialect === 'sqlite' ? undefined : endpoint('DBARK_PG_COLLECTED_SOURCE');
  if (sourceConfig && (sourceConfig.database !== (dialect === 'postgresql' ? 'tabrelio_pg_' : 'tabrelio_cmp_') + batch ||
      sourceConfig.port === targetConfig.port || sourceConfig.password === targetConfig.password)) throw Error('源和目标须属于同一轮独占实例');
  const pgReader = sourceConfig && dialect === 'postgresql' ? new Client({ ...sourceConfig, connectionTimeoutMillis: 5000 }) : undefined;
  const targetReader = new Client({ ...targetConfig, connectionTimeoutMillis: 5000 });
  let mysqlReader: Awaited<ReturnType<typeof createConnection>> | undefined;
  const sqlitePath = join(runtime.dataDir, '跨页来源.sqlite');
  const save = (profile: ConnectionProfile) => page.evaluate(async input => (await window.dbark.invoke('connections.save', input)).id, profile);
  const baseProfile = { id: '', group: '', color: '#123456', rememberPassword: false };
  const check = () => {
    const owner = runtime.ownedDesktopResources(info);
    if (owner.application !== application || owner.page !== page || owner.closed || info.config.workers !== 1 || info.retry !== 0) throw Error('原生窗口归属已变化');
  };
  try {
    await targetReader.connect();
    await targetReader.query(`CREATE TABLE public.target_rows (
      ordinal bigint GENERATED ALWAYS AS IDENTITY (START WITH 9007199254740993) PRIMARY KEY,
      transfer_id bigint NOT NULL UNIQUE, memo text NOT NULL, source_note text, exact_amount numeric(28,12), document bytea);
      INSERT INTO public.target_rows (transfer_id, memo) VALUES (5, '目标原记录')`);
    const readTarget = async () => (await targetReader.query(`SELECT transfer_id::text, memo, source_note,
      exact_amount::text, encode(document,'hex') AS payload FROM public.target_rows ORDER BY ordinal`)).rows;
    const targetId = await save({ ...baseProfile, ...targetConfig, name: 'PostgreSQL 隔离目标', dialect: 'postgresql' });
    let sourceId: string;
    if (dialect === 'sqlite') {
      const source = new DatabaseSync(sqlitePath);
      try {
        source.exec(`CREATE TABLE source_rows(id INTEGER PRIMARY KEY, label TEXT NOT NULL, note TEXT, amount TEXT, payload BLOB) STRICT;
          INSERT INTO source_rows VALUES (1,'来源 1',NULL,'1234567890123456.123456789012',X'00ff'),(2,'来源 2',NULL,NULL,NULL),
          (3,'来源 3','','0.000000000001',X''),(4,'来源 4',NULL,NULL,NULL),(5,'来源 5',NULL,NULL,NULL)`);
      } finally { source.close(); }
      // 只为本窗口返回独占文件路径，其余连接授权仍通过正式文件选择流程。
      await application.evaluate(({ dialog }, path) => {
        const original = dialog.showOpenDialog;
        dialog.showOpenDialog = (async (...args: unknown[]) => {
          dialog.showOpenDialog = original;
          if (!(args.at(-1) as Electron.OpenDialogOptions).properties?.includes('openFile')) throw Error('只允许选择本例来源文件');
          return { canceled: false, filePaths: [path] };
        }) as typeof original;
      }, sqlitePath);
      await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: zh.common.newConnection, exact: true }, check)).click();
      const form = page.getByRole('dialog', { name: zh.common.newConnection, exact: true });
      await form.getByLabel(zh.connections.text006, { exact: true }).fill('跨页隔离来源');
      await form.getByRole('combobox').selectOption('sqlite');
      await form.getByRole('checkbox', { name: sqliteZh.readOnly, exact: true }).check();
      await form.getByRole('button', { name: sqliteZh.choose, exact: true }).click();
      await expect(form.locator('input[readonly]')).toHaveValue('跨页来源.sqlite');
      await form.getByRole('button', { name: zh.connections.text036, exact: true }).click();
      await expect(form).toBeHidden();
      const id = await page.evaluate(async () => (await window.dbark.invoke('connections.list', {})).find(profile => profile.name === '跨页隔离来源')?.id);
      if (!id) throw Error('未找到本例 SQLite 来源');
      sourceId = id;
    } else {
      if (!sourceConfig) throw Error('需要本轮独占网络来源');
      if (pgReader) {
        await pgReader.connect();
        await pgReader.query(`CREATE TABLE public.source_rows(id bigint PRIMARY KEY, label text NOT NULL, note text, amount numeric(28,12), payload bytea);
          INSERT INTO public.source_rows VALUES (1,'来源 1',NULL,1234567890123456.123456789012,decode('00ff','hex')),(2,'来源 2',NULL,NULL,NULL),
          (3,'来源 3','',0.000000000001,decode('','hex')),(4,'来源 4',NULL,NULL,NULL),(5,'来源 5',NULL,NULL,NULL)`);
      } else mysqlReader = await createConnection({ ...sourceConfig, connectTimeout: 5000 });
      sourceId = await save({ ...baseProfile, ...sourceConfig, name: '跨页隔离来源', dialect });
    }
    const readSource = async () => {
      if (pgReader) return (await pgReader.query('SELECT * FROM public.source_rows ORDER BY id')).rows;
      if (mysqlReader) return (await mysqlReader.query('SELECT * FROM source_rows ORDER BY id'))[0];
      const source = new DatabaseSync(sqlitePath, { readOnly: true });
      try { return source.prepare('SELECT * FROM source_rows ORDER BY id').all(); }
      finally { source.close(); }
    };
    const originalSource = await readSource();
    expect(originalSource).toHaveLength(5);

    await page.evaluate(async ({ sourceId, sourceDb, sourceTable, targetId, targetDb }) => {
      const settings = await window.dbark.invoke('settings.get', {});
      await window.dbark.invoke('settings.save', { ...settings, pageSize: 2, activeTabId: 'source-collected', tabs: [
        { id: 'source-collected', title: '跨页来源', kind: 'table', connectionId: sourceId, database: sourceDb, table: sourceTable },
        { id: 'target-collected', title: '跨页目标', kind: 'table', connectionId: targetId, database: targetDb, table: '"public"."target_rows"' },
      ] });
    }, { sourceId, sourceDb: sourceConfig?.database ?? 'main', sourceTable: dialect === 'postgresql' ? '"public"."source_rows"' : 'source_rows', targetId, targetDb: targetConfig.database });
    await page.reload();
    const source = page.locator('.table-tab:visible, .postgres-table-tab:visible, .sqlite-table-tab:visible');
    const group = source.getByRole('group', { name: checkedText.region, exact: true });
    const collect = (name: string) => group.getByRole('button', { name, exact: true });
    const checkbox = (number: number) => source.getByRole('gridcell', { name: '来源 ' + number, exact: true }).locator('..').getByRole('checkbox');
    const sourceButton = (name: string) => source.getByRole('button', { name, exact: true });
    const nextPage = () => sourceButton(dialect === 'sqlite' ? sqliteBrowseText.next :
      dialect === 'postgresql' ? postgresText.next : zh.common.pageNext).click();
    if (dialect === 'sqlite') {
      await source.getByRole('textbox', { name: sqliteBrowseText.pageSizeLabel, exact: true }).fill('2');
      await source.getByRole('button', { name: sqliteBrowseText.pageSizeApply, exact: true }).click();
    }
    /** SQLite 和 PostgreSQL 从收集区暂存，MySQL 与 MariaDB 使用正式菜单入口。 */
    async function capture() {
      await expect(group.getByRole('status')).toHaveText(checkedText.summary(2, 2));
      if (dialect === 'mysql' || dialect === 'mariadb')
        await (await navigationMenuItem(source.locator('.table-command-toolbar'), { name: checkedText.stageTransfer, exact: true }, check)).click();
      else await collect(checkedText.stageTransfer).click();
    }
    const target = page.locator('.postgres-table-tab:visible');
    const targetButton = (name: string) => target.getByRole('button', { name, exact: true });
    const selectTab = (name: string) => page.getByRole('button', { name, exact: true }).click();
    const mapping = page.getByRole('dialog', { name: transferText.title, exact: true });
    const preview = page.getByRole('dialog', { name: postgresText.preview, exact: true });
    async function mapRows() {
      await selectTab('跨页目标');
      await targetButton(transferText.open).click();
      await expect(mapping).toContainText(sourceLabel);
      await expect(mapping).toContainText('跨页隔离来源');
      await expect(mapping).toContainText('PostgreSQL 隔离目标');
      for (const [to, from] of [['transfer_id', 'id'], ['memo', 'label'], ['source_note', 'note'], ['exact_amount', 'amount'], ['document', 'payload']]) {
        const targetSelect = mapping.getByLabel(transferText.targetColumn, { exact: true });
        const sourceSelect = mapping.getByLabel(transferText.sourceColumn, { exact: true });
        const label = (name: string) => new RegExp('^' + name + ' \\(');
        await targetSelect.selectOption({ label: (await targetSelect.getByRole('option', { name: label(to) }).textContent())! });
        await sourceSelect.selectOption({ label: (await sourceSelect.getByRole('option', { name: label(from) }).textContent())! });
        await mapping.getByRole('button', { name: transferText.add, exact: true }).click();
      }
      await mapping.getByRole('button', { name: postgresText.stage, exact: true }).click();
      await expect(mapping).toBeHidden();
      await expect(target.getByRole('status')).toContainText(transferText.staged(2));
    }

    await checkbox(1).check();
    await collect(checkedText.collect).click();
    await nextPage();
    await checkbox(3).check();
    await collect(checkedText.collect).click();
    await capture();
    await mapRows();
    const originalTarget = [{ transfer_id: '5', memo: '目标原记录', source_note: null, exact_amount: null, payload: null }];
    expect(await readTarget()).toEqual(originalTarget);
    await targetButton(postgresText.preview).click();
    await expect(preview).toContainText('1234567890123456.123456789012');
    expect(await readTarget()).toEqual(originalTarget);
    await preview.getByRole('button', { name: postgresText.apply, exact: true }).click();
    await expect(target.getByRole('status')).toContainText('已确认整批提交');
    const expected = [...originalTarget,
      { transfer_id: '1', memo: '来源 1', source_note: null, exact_amount: '1234567890123456.123456789012', payload: '00ff' },
      { transfer_id: '3', memo: '来源 3', source_note: '', exact_amount: '0.000000000001', payload: '' },
    ];
    expect(await readTarget()).toEqual(expected);

    // 前一页记录可插入，后一页唯一键冲突，独立读回核对整批均未追加。
    await selectTab('跨页来源');
    await collect(checkedText.clear).click();
    if (dialect === 'sqlite') {
      // 重新激活时 SQLite 可能已经位于首页，按页码定位以免点击禁用的首页按钮。
      await source.getByRole('textbox', { name: sqliteBrowseText.pageJumpLabel, exact: true }).fill('1');
      await sourceButton(sqliteBrowseText.pageJump).click();
    } else await sourceButton(dialect === 'postgresql' ? postgresText.first : zh.table.firstPage).click();
    await checkbox(1).uncheck();
    await checkbox(2).check();
    await collect(checkedText.collect).click();
    await nextPage();
    await nextPage();
    await checkbox(5).check();
    await collect(checkedText.collect).click();
    await capture();
    await mapRows();
    await targetButton(postgresText.preview).click();
    await expect(preview).toBeVisible();
    expect(await readTarget()).toEqual(expected);
    await preview.getByRole('button', { name: postgresText.apply, exact: true }).click();
    await expect(target.getByRole('status')).toContainText(postgresText.retryAfterRollback);
    await expect(targetButton(postgresText.discard)).toBeEnabled();
    expect(await readTarget()).toEqual(expected);
    expect(await readSource()).toEqual(originalSource);
    await writeFile(info.outputPath('PostgreSQL独立读回.json'), JSON.stringify(await readTarget(), null, 2));
    await targetButton(postgresText.discard).click();
    expect(runtime.pageErrors).toEqual([]);
    await runtime.confirmOwnedDesktopExit(info);
  } catch (reason) {
    runtime.retainOwnedDesktopResources(info);
    throw reason;
  } finally {
    await mysqlReader?.end();
    await pgReader?.end();
    await targetReader.end();
  }
});
