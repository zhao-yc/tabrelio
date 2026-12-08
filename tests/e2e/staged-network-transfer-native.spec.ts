import { expect, test as base } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Client } from 'pg';
import { createConnection } from 'mysql2/promise';
import type { RowDataPacket } from 'mysql2';
import type { ConnectionProfile } from '../../src/shared/contracts';
import { uiCommandLabels } from '../../src/shared/uiCommands.zh-CN';
import { mysqlDataCompareZh as endpointText } from '../../src/shared/mysqlDataCompare';
import { tableCheckedExportZh as checked } from '../../src/renderer/locales/tableCheckedExport.zh-CN';
import { postgresTableZh as postgres } from '../../src/renderer/locales/postgresTable.zh-CN';
import { sqliteTableBrowseZh as sqlite } from '../../src/renderer/locales/sqliteTableBrowse.zh-CN';
import { resultInsertZh as insert } from '../../src/renderer/locales/resultInsert.zh-CN';
import { postgresRecordTransferZh } from '../../src/renderer/locales/postgresRecordTransfer.zh-CN';
import { sqliteZh } from '../../src/renderer/locales/sqlite.zh-CN';
import { zh } from '../../src/renderer/locales/zh-CN';
import { navigationMenuItem } from './navigation-menu';

type Runtime = typeof import('./desktop-fixture');
const enabled = !process.argv.includes('--list') && process.env.DBARK_STAGED_NETWORK_NATIVE === '1';
const test: typeof base = enabled ? (require('./desktop-fixture') as Runtime).test : base;
test.skip(!enabled, '需要本轮独占的 MySQL 或 MariaDB 回环目标');
test.use({ trace: 'off', screenshot: 'off', video: 'off', ...(enabled ? { preserveOnUnconfirmedExit: true } : {}) });
test.describe.configure({ timeout: 120000, retries: 0 });

test('从数据库工具选择已有表，预览后追加并消费原暂存', async ({}, info) => {
  const runtime = require('./desktop-fixture') as Runtime;
  const { page, application } = runtime.ownedDesktopResources(info);
  const sourceDialect = process.env.DBARK_STAGED_NETWORK_SOURCE_DIALECT;
  const targetDialect = process.env.DBARK_STAGED_NETWORK_TARGET_DIALECT;
  if (process.env.DBARK_INTEGRATION_ENABLED !== '1' || !['darwin', 'win32'].includes(process.platform) ||
      (sourceDialect !== 'postgresql' && sourceDialect !== 'sqlite') ||
      (targetDialect !== 'mysql' && targetDialect !== 'mariadb')) throw Error('需要本轮独占实库和原生窗口');
  const endpoint = (kind: 'SOURCE' | 'TARGET') => {
    const database = process.env['DBARK_STAGED_NETWORK_' + kind + '_DATABASE'] ?? '';
    const password = process.env['DBARK_STAGED_NETWORK_' + kind + '_PASSWORD'] ?? '';
    const port = Number(process.env['DBARK_STAGED_NETWORK_' + kind + '_PORT']);
    if (!/^[a-f0-9]{64}$/.test(password) || !Number.isInteger(port) || port <= 1024 || port > 65535) throw Error('需要独占回环连接');
    return { database, password, port, host: '127.0.0.1', user: database };
  };
  const target = endpoint('TARGET'), batch = /^tabrelio_cmp_([a-f0-9]{12})_target$/.exec(target.database)?.[1];
  const source = sourceDialect === 'postgresql' ? endpoint('SOURCE') : undefined;
  if (!batch || (source && (source.database !== 'tabrelio_pg_' + batch || source.port === target.port || source.password === target.password)))
    throw Error('来源和目标须属于本轮独占实例');
  const baseProfile = { id: '', group: '', color: '#123456', rememberPassword: false };
  const save = (profile: ConnectionProfile) => page.evaluate(async input => (await window.dbark.invoke('connections.save', input)).id, profile);
  const check = () => {
    const owner = runtime.ownedDesktopResources(info);
    if (owner.application !== application || owner.page !== page || owner.closed || info.config.workers !== 1 || info.retry !== 0)
      throw Error('原生窗口归属已变化');
  };
  const targetName = '传输隔离目标', sourceName = '异构暂存来源';
  const operator = await createConnection({ ...target, connectTimeout: 5000 });
  const reader = source && new Client({ ...source, connectionTimeoutMillis: 5000 });
  try {
    const targetId = await save({ ...baseProfile, ...target, name: targetName, dialect: targetDialect });
    let sourceId: string;
    if (source && reader) {
      await reader.connect();
      await reader.query(`CREATE TABLE public.source_rows(id bigint PRIMARY KEY, note text, amount numeric(28,12), payload bytea);
        INSERT INTO public.source_rows VALUES (1,NULL,1234567890123456.123456789012,decode('00ff','hex')),
        (2,'跳过',NULL,NULL),(3,'',0.000000000001,decode('','hex'))`);
      sourceId = await save({ ...baseProfile, ...source, name: sourceName, dialect: 'postgresql' });
    } else {
      const path = join(runtime.dataDir, '异构暂存来源.sqlite');
      const file = new DatabaseSync(path);
      try { file.exec(`CREATE TABLE source_rows(id INTEGER PRIMARY KEY, note TEXT, amount TEXT, payload BLOB) STRICT;
        INSERT INTO source_rows VALUES (1,NULL,'1234567890123456.123456789012',X'00ff'),(2,'跳过',NULL,NULL),(3,'','0.000000000001',X'')`); }
      finally { file.close(); }
      // 只替换本轮的原生选文件结果，连接及表页仍使用正式流程。
      await application.evaluate(({ dialog }, filePath) => {
        const original = dialog.showOpenDialog;
        dialog.showOpenDialog = (async (...args: unknown[]) => {
          dialog.showOpenDialog = original;
          if (!(args.at(-1) as Electron.OpenDialogOptions).properties?.includes('openFile')) throw Error('仅允许选择本例 SQLite 文件');
          return { canceled: false, filePaths: [filePath] };
        }) as typeof original;
      }, path);
      await (await navigationMenuItem(page.locator('.navigation-toolbar'), { name: zh.common.newConnection, exact: true }, check)).click();
      const form = page.getByRole('dialog', { name: zh.common.newConnection, exact: true });
      await form.getByLabel(zh.connections.text006, { exact: true }).fill(sourceName);
      await form.getByRole('combobox').selectOption('sqlite');
      await form.getByRole('checkbox', { name: sqliteZh.readOnly, exact: true }).check();
      await form.getByRole('button', { name: sqliteZh.choose, exact: true }).click();
      await form.getByRole('button', { name: zh.connections.text036, exact: true }).click();
      await expect(form).toBeHidden();
      const id = await page.evaluate(async name => (await window.dbark.invoke('connections.list', {})).find(profile => profile.name === name)?.id, sourceName);
      if (!id) throw Error('没有保存本轮 SQLite 来源连接');
      sourceId = id;
    }
    await page.evaluate(async ({ id, database, table }) => {
      const settings = await window.dbark.invoke('settings.get', {});
      await window.dbark.invoke('settings.save', { ...settings, pageSize: 2, activeTabId: 'staged-source',
        tabs: [{ id: 'staged-source', kind: 'table', connectionId: id, database, table, title: '来源页' }] });
    }, { id: sourceId, database: source?.database ?? 'main', table: source ? '"public"."source_rows"' : 'source_rows' });
    await page.reload();
    const nav = page.locator('.navigation-toolbar');
    const open = () => navigationMenuItem(nav, { name: uiCommandLabels['staged-draft-transfer'], exact: true }, check);
    await expect(await open()).toBeDisabled();
    await page.keyboard.press('Escape');
    const tab = page.locator('.postgres-table-tab:visible, .sqlite-table-tab:visible');
    const sourceButton = (name: string) => tab.getByRole('button', { name, exact: true });
    if (sourceDialect === 'sqlite') {
      await tab.getByRole('textbox', { name: sqlite.pageSizeLabel, exact: true }).fill('2');
      await sourceButton(sqlite.pageSizeApply).click();
    }
    const group = tab.getByRole('group', { name: checked.region, exact: true });
    const checkbox = (id: string) => tab.getByRole('gridcell', { name: id, exact: true }).locator('..').getByRole('checkbox');
    await checkbox('1').check();
    await group.getByRole('button', { name: checked.collect, exact: true }).click();
    await sourceButton(sourceDialect === 'sqlite' ? sqlite.next : postgres.next).click();
    await checkbox('3').check();
    await group.getByRole('button', { name: checked.collect, exact: true }).click();
    await expect(group.getByRole('status')).toHaveText(checked.summary(2, 2));
    await group.getByRole('button', { name: checked.stageTransfer, exact: true }).click();

    const dialog = page.getByRole('dialog', { name: insert.stagedTitle, exact: true });
    const action = (name: string) => dialog.getByRole('button', { name, exact: true });
    const pickerText = postgresRecordTransferZh.targetPicker;
    const picker = page.getByRole('dialog', { name: pickerText.title, exact: true });
    async function preview() {
      await (await open()).click();
      await expect(picker).toContainText(sourceName);
      const dialect = picker.getByLabel(pickerText.dialect, { exact: true });
      if (sourceDialect === 'sqlite') await expect(dialect.getByRole('option', { name: 'SQLite', exact: true })).toHaveCount(0);
      await dialect.selectOption(targetDialect!);
      const select = (label: string) => picker.getByLabel(pickerText.target + label, { exact: true });
      await select(endpointText.connection).selectOption(targetId);
      await select(endpointText.database).selectOption(target.database);
      await select(endpointText.table).selectOption('receive_rows');
      await picker.getByRole('button', { name: pickerText.append, exact: true }).click();
      await expect(picker).toBeHidden();
      await expect(dialog).toContainText(sourceName);
      await expect(dialog).toContainText('source_rows');
      await expect(dialog).toContainText('receive_rows');
      await expect(dialog.getByLabel(insert.connection, { exact: true })).toHaveCount(0);
      await expect(dialog.getByLabel(insert.timeZone, { exact: true })).toHaveValue('');
      await action(insert.metadata).click();
      await dialog.getByLabel(insert.timeZone, { exact: true }).fill('+00:00');
      await action(insert.preview).click();
      await expect(dialog.getByLabel(insert.sql, { exact: true })).toContainText('INSERT');
      await expect(action(insert.apply)).toBeDisabled();
    }
    const readTarget = async () => (await operator.query<RowDataPacket[]>(`SELECT CAST(id AS CHAR) AS id, note,
      CAST(amount AS CHAR) AS amount, HEX(payload) AS payload FROM receive_rows ORDER BY ordinal`))[0];
    const original = [{ id: '9', note: '原目标', amount: null, payload: null }];
    await preview();
    expect(await readTarget()).toEqual(original);
    await action(insert.close).click();
    await expect(dialog).toBeHidden();
    expect(await readTarget()).toEqual(original);
    await preview();
    await dialog.getByLabel(insert.confirmation, { exact: true }).fill(target.database + '.receive_rows');
    await dialog.getByLabel(insert.acknowledge, { exact: true }).check();
    await action(insert.apply).click();
    await expect(dialog.getByRole('status')).toHaveText(insert.committed(2));
    expect(await readTarget()).toEqual([...original,
      { id: '1', note: null, amount: '1234567890123456.123456789012', payload: '00FF' },
      { id: '3', note: '', amount: '0.000000000001', payload: '' },
    ]);
    await writeFile(info.outputPath('已有表独立读回.json'), JSON.stringify(await readTarget(), null, 2));
    await action(insert.close).click();
    await expect(dialog).toBeHidden();
    await expect(checkbox('3')).toBeChecked();
    await expect(await open()).toBeDisabled();
    await page.keyboard.press('Escape');
    expect(await page.evaluate(async () => (await window.dbark.invoke('settings.get', {})).tabs.map(tab => tab.id))).toEqual(['staged-source']);
    expect(runtime.pageErrors).toEqual([]);
    await runtime.confirmOwnedDesktopExit(info);
  } catch (reason) {
    runtime.retainOwnedDesktopResources(info);
    throw reason;
  } finally {
    await reader?.end();
    await operator.end();
  }
});
