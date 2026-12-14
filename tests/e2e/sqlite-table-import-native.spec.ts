import { importRecordRangeZh as rangeText } from '../../src/shared/importRecordRange';
import { excelImportZh } from '../../src/shared/excelTransfer';
import { importMappingZh } from '../../src/renderer/locales/importMapping.zh-CN';
import { importPresetsZh } from '../../src/renderer/locales/importPresets.zh-CN';
import { writeXlsxImportFixture } from '../helpers/xlsxImportFixture';
import { xmlImportZh } from '../../src/shared/xmlImport';
import { navigationMenuItem } from './navigation-menu';
import { positionalXmlFixture } from './positional-xml-fixture';
import { test as baseTest, expect, type TestInfo } from '@playwright/test';
import { zh } from '../../src/renderer/locales/zh-CN';
import { sqliteZh } from '../../src/renderer/locales/sqlite.zh-CN';
import { sqliteTableImportZh as text } from '../../src/renderer/locales/sqliteTableImport.zh-CN';
import { sqliteImportTaskTitles, sqliteWriteFactZh } from '../../src/renderer/locales/sqliteWriteFact.zh-CN';
import { uiCommandLabels } from '../../src/shared/uiCommands.zh-CN';
import { sqliteTableImportIssue, type SqliteTableImportInspectOutput, type SqliteTableImportPreviewOutput, type SqliteTableImportOutcome } from '../../src/shared/sqliteTableImport';

// 默认与--list不加载桌面夹具、NodeSQLite、文件观察或原生模块。
const listing = process.argv.some(value => value === '--list' || value.startsWith('--list='));
const active = !listing && process.env.DBARK_SQLITE_TABLE_IMPORT_NATIVE_TEST === '1';
if (active) {
  const forbidden = Object.keys(process.env).filter(key => /^DBARK_(?:TEST_|C02_|SSH_|MTLS_)/.test(key) || /^DBARK_.*(?:PASSWORD|PASSPHRASE|PRIVATE_KEY|CREDENTIAL|DATABASE_URL)$/.test(key) || /^(?:MYSQL_|MARIADB_|POSTGRES_|PGHOST$|PGPORT$|PGUSER$|PGPASSWORD$|PGDATABASE$|DATABASE_URL$|SSH_AUTH_SOCK$|SSH_AGENT_PID$|NODE_OPTIONS$|NODE_PATH$|ELECTRON_RUN_AS_NODE$)/.test(key) || ['DBARK_EXECUTABLE_PATH', 'DBARK_DEV_URL', 'DBARK_USER_DATA'].includes(key));
  if (process.env.DBARK_INTEGRATION_ENABLED !== '0' || forbidden.length || !['win32', 'darwin'].includes(process.platform)) throw Error('SQLite导入仅允许Windows/macOS源码、integration=0和无外库认证环境；拒绝字段：' + forbidden.join(','));
  for (const [index, value] of process.argv.entries()) if (value === '--trace' && process.argv[index + 1] !== 'off' || value.startsWith('--trace=') && value !== '--trace=off') throw Error('SQLite导入禁止自动trace');
}
type Desktop = typeof import('./desktop-fixture');
type Fact = { command: string; request: Record<string, unknown>; reply?: unknown; failure?: string };
type ForkFact = { worker: number; modulePath: string; taskId?: string; exitCode?: number };
interface Audit { pending: number; denied: string[]; forks: ForkFact[]; profiles: Record<string, boolean>; pickerIds: string[]; choices: { purpose: string; name: string; format?: string }[]; commands: string[]; operations: Fact[]; events: unknown[]; frames: { worker: number; direction: 'send' | 'receive'; message: unknown }[]; driverSql: { worker: number; sql: string }[]; }
const test: typeof baseTest = active ? (require('./desktop-fixture') as Desktop).test : baseTest;
test.skip(!active, '默认关闭：须DBARK_SQLITE_TABLE_IMPORT_NATIVE_TEST=1、integration=0，仅使用独占合成SQLite和CSV/JSON/XML');
test.use({ trace: 'off', screenshot: 'off', video: 'off', ...(active ? { preserveOnUnconfirmedExit: true } : {}) });
test.describe.configure({ timeout: 120000, retries: 0 });
const connectionName = 'SQLite导入本例读写', tableName = '导入"帆船🚢', privatePrefix = 'E2E_IMPORT_PRIVATE_';
const csvNote = privatePrefix + '中文🚢,引号"与\n换行', jsonNote = privatePrefix + 'JSON非BMP🚢\0保真', defaultValue = privatePrefix + '数据库默认';
let completed: { directory: string; database: string; platform: string; firstPid?: number; secondPid?: number } | undefined;
/** 首因后停链并保留原owner/profile/源文件，禁止重试、强停和失败清理。 */
test.afterEach(({}, info) => { if (active && info.status !== 'skipped' && !completed) { (require('./desktop-fixture') as Desktop).retainOwnedDesktopResources(info); throw Error('SQLite导入未完成两次正常退出，原现场已保留'); } });

test('SQLite真实CSV/JSON/XML映射预检、原子导入、末行约束回滚和源变化拒绝，重启不重放', async ({ trace, screenshot, video }, info) => {
  const runtime = require('./desktop-fixture') as Desktop;
  const { join, resolve, dirname, basename } = require('node:path') as typeof import('node:path');
  const { DatabaseSync } = require('node:sqlite') as typeof import('node:sqlite');
  const { realpathSync, writeFileSync, readFileSync } = require('node:fs') as typeof import('node:fs');
  const { createHash } = require('node:crypto') as typeof import('node:crypto');
  let owner = runtime.ownedDesktopResources(info), application = owner.application, page = owner.page, originalProcess = application.process();
  const directory = runtime.dataDir, database = join(directory, '完整导入🚢.sqlite'), csv = join(directory, '中文源🚢.csv'), json = join(directory, '空值源🚢.json'), xml = join(directory, '记录布局.xml'), conflict = join(directory, '末行冲突.csv'), changed = join(directory, '变化源.xml');
  const xlsx = join(directory, '工作簿🚢.xlsx');
  const workbookA = join(directory, '工作簿甲.xlsx'), workbookB = join(directory, '工作簿乙.xlsx');
  const batchFirst = join(directory, '第一份.csv'), batchSecond = join(directory, '第二份.csv'), conflictSecond = join(directory, '末行冲突续.csv');
  const files = [{ path: csv, format: 'csv' }, { path: batchFirst, second: batchSecond, format: 'csv' }, { path: json, format: 'json' }, { path: xml, format: 'xml' }, { path: xlsx, format: 'xlsx' }, { path: workbookA, second: workbookB, format: 'xlsx' }, { path: conflict, second: conflictSecond, format: 'csv' }, { path: changed, format: 'xml' }];
  await info.attach('SQLite导入准确启动归属', { body: JSON.stringify({ directory, database, pid: originalProcess.pid, platform: process.platform }), contentType: 'application/json' });
  let closed = false, armed = false, stage = '准备owned数据库与合成文件', reportedStage = '';
  const check = () => { const now = runtime.ownedDesktopResources(info); if (now.application !== application || now.page !== page || now.closed !== closed || runtime.dataDir !== directory || info.timeout !== 120000 || info.retry !== 0 || info.repeatEachIndex !== 0 || info.config.workers !== 1) throw Error('SQLite导入owner/profile/120秒单次期限变化'); };
  const audit = () => application.evaluate(() => { const value = (globalThis as typeof globalThis & { __sqliteImportNative?: Audit & { check(): void } }).__sqliteImportNative; if (!value) throw Error('SQLite原导入观察器不存在'); value.check(); return { pending: value.pending, denied: value.denied, forks: value.forks, profiles: value.profiles, pickerIds: value.pickerIds, choices: value.choices, commands: value.commands, operations: value.operations, events: value.events, frames: value.frames, driverSql: value.driverSql }; });
  const step = async <T,>(action: () => Promise<T>, skipAfter = false): Promise<T> => { if (stage !== reportedStage) { reportedStage = stage; console.log('SQLite导入阶段：' + stage); } check(); if (armed && !closed) await audit(); const value = await action(); check(); if (armed && !closed && !skipAfter) await audit(); return value; };
  const dialog = () => page.getByRole('dialog', { name: text.title, exact: true }), table = () => page.locator('.table-tab:visible');
  const tasks = () => step(() => page.evaluate(() => window.dbark.invoke('tasks.list', {}))), history = () => step(() => page.evaluate(() => window.dbark.invoke('history.list', {}))), settings = () => step(() => page.evaluate(() => window.dbark.invoke('settings.get', {})));
  const operations = (facts: Audit, command: string) => facts.operations.filter(fact => fact.command === command);
  const result = (reply: unknown): Record<string, unknown> => { if (!reply || typeof reply !== 'object' || !('ok' in reply) || reply.ok !== true || !('result' in reply) || !reply.result || typeof reply.result !== 'object' || Array.isArray(reply.result)) throw Error('没有真实成功IPC封套'); return reply.result as Record<string, unknown>; };
  const quote = (name: string) => '"' + name.replaceAll('"', '""') + '"';
  /** 只读独立Node观察每个提交/回滚后的原盘；整数转TEXT同时核typeof。 */
  const disk = () => { check(); if (dirname(resolve(database)) !== resolve(directory)) throw Error('SQLite导入磁盘观察越界'); const db = new DatabaseSync(database, { readOnly: true }); try { return { rows: db.prepare('SELECT CAST(id AS TEXT) AS id,note,typeof(note) AS note_type,CAST(exact_int AS TEXT) AS exact_int,typeof(exact_int) AS exact_type,hex(payload) AS payload,typeof(payload) AS payload_type,CAST(flag AS TEXT) AS flag,typeof(flag) AS flag_type,defaulted FROM ' + quote(tableName) + ' ORDER BY ' + quote(tableName) + '.id').all(), control: db.prepare('SELECT * FROM control ORDER BY id').all(), integrity: db.prepare('PRAGMA integrity_check').all(), schema: db.prepare("SELECT type,name,sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name").all() }; } finally { db.close(); check(); } };
  /** 原Main文件chooser只回答本例数据库及五个确定源文件；所有IPC和utility真实透传。 */
  const arm = (savedProfiles: Record<string, boolean> = {}) => step(() => application.evaluate(({ ipcMain, BrowserWindow, dialog, utilityProcess }, input) => {
    type Handler = (event: Electron.IpcMainInvokeEvent, payload: unknown) => Promise<unknown>;
    type State = Audit & { check(): void; restore(): void };
    const root = globalThis as typeof globalThis & { __sqliteImportNative?: State }, handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })._invokeHandlers;
    const original = handlers?.get('dbark:request'), windows = BrowserWindow.getAllWindows(), window = windows[0], frame = window?.webContents.mainFrame, originalPicker = dialog.showOpenDialog, originalSave = dialog.showSaveDialog, originalFork = utilityProcess.fork, originalSend = window?.webContents.send;
    if (!original || windows.length !== 1 || !frame || !originalSend || root.__sqliteImportNative) throw Error('SQLite原Main/文档未知');
    const state: State = { pending: 0, denied: [], forks: [], profiles: { ...input.savedProfiles }, pickerIds: [], choices: [], commands: [], operations: [], events: [], frames: [], driverSql: [], check() {}, restore() {} };
    let choice: { purpose: string; connectionId?: string; format?: string } | undefined, fileIndex = 0;
    const batchTokens = new Set<string>(), fileTokens = new Set<string>(), inspections = new Set<string>(), previews = new Set<string>(), snapshots = new Set<string>();
    const ports: { child: Electron.UtilityProcess; original: Electron.UtilityProcess['postMessage']; wrapped: Electron.UtilityProcess['postMessage']; receive(message: unknown): void; exit(code: number): void }[] = [];
    const deny = (name: string): never => { state.denied.push(name); throw Error('SQLite导入专项拒绝越界：' + name); };
    const check = () => { if (root.__sqliteImportNative !== state || handlers.get('dbark:request') !== wrapped || dialog.showOpenDialog !== picker || dialog.showSaveDialog !== save || utilityProcess.fork !== fork || window.webContents.send !== send || ports.some(port => port.child.postMessage !== port.wrapped) || window.isDestroyed() || BrowserWindow.getAllWindows().length !== 1 || window.webContents.mainFrame !== frame || state.denied.length) throw Error('SQLite导入原观察器失效'); };
    const picker = (async (...args: unknown[]) => { check(); const options = args.at(-1) as Electron.OpenDialogOptions; if (!choice || Object.keys(input.savedProfiles).length || !options?.properties?.includes('openFile')) return deny('非本例chooser'); if (choice.purpose === 'sqlite-database') { if (!choice.connectionId || state.pickerIds.length) return deny('其它连接选择'); state.pickerIds.push(choice.connectionId); state.choices.push({ purpose: choice.purpose, name: input.database }); return { canceled: false, filePaths: [input.database] }; } const file = input.files[fileIndex++]; const batch = choice.purpose === 'import-batch';
      if (!file || file.format !== choice.format || (batch ? !file.second : choice.purpose !== 'import' || file.second) ||
          options.properties.includes('multiSelections') !== batch) return deny('其它源文件/格式');
      state.choices.push({ purpose: choice.purpose, name: file.path, format: file.format });
      return { canceled: false, filePaths: file.second ? [file.path, file.second] : [file.path] }; }) as typeof dialog.showOpenDialog;
    const save = (() => deny('未授权保存对话框')) as typeof dialog.showSaveDialog;
    const fork = ((modulePath: string, ...args: unknown[]) => { check(); if (!/(?:^|[\\/])sqliteWorker\.cjs$/.test(modulePath)) return deny('非SQLite utility'); const pending = state.operations.filter(fact => ['sqlite.tableImport.inspect', 'sqlite.tableImport.preview', 'sqlite.tableImport.apply'].includes(fact.command) && fact.reply === undefined && fact.failure === undefined); if (pending.length > 1) return deny('导入操作重叠'); const fact: ForkFact = { worker: state.forks.length + 1, modulePath, ...(pending.length ? { taskId: String(pending[0].request.taskId) } : {}) }; state.forks.push(fact); const child: Electron.UtilityProcess = Reflect.apply(originalFork, utilityProcess, [modulePath, ...args]), original = child.postMessage;
      const post = ((message: unknown, ...rest: unknown[]) => { state.frames.push({ worker: fact.worker, direction: 'send', message: structuredClone(message) }); if (message && typeof message === 'object' && 'kind' in message && message.kind === 'execute' && 'sql' in message && typeof message.sql === 'string') state.driverSql.push({ worker: fact.worker, sql: message.sql }); return Reflect.apply(original, child, [message, ...rest]); }) as typeof child.postMessage;
      const receive = (message: unknown) => state.frames.push({ worker: fact.worker, direction: 'receive', message: structuredClone(message) }), exit = (code: number) => { fact.exitCode = code; }; child.on('message', receive); child.once('exit', exit); child.postMessage = post; ports.push({ child, original, wrapped: post, receive, exit }); return child;
    }) as typeof utilityProcess.fork;
    const send = ((channel: string, ...args: unknown[]) => { if (channel === 'dbark:task') state.events.push(structuredClone(args[0])); return Reflect.apply(originalSend, window.webContents, [channel, ...args]); }) as typeof window.webContents.send;
    // 本机布局只读共用原表页的准确连接/数据库/对象范围，不放宽数据库操作。
    const wrapped: Handler = async (event, payload) => {
      check(); if (event.sender !== window.webContents || event.senderFrame !== frame) return deny('其它文档'); if (!payload || typeof payload !== 'object' || !('command' in payload) || typeof payload.command !== 'string' || !('input' in payload) || !payload.input || typeof payload.input !== 'object') return deny('非标准IPC'); const command = payload.command, value = payload.input as Record<string, unknown>;
      if (command === 'sqlite.tableLayout.get' && (Object.keys(value).length !== 3 || Object.keys(value).some(key => !['connectionId', 'database', 'table'].includes(key)))) return deny('其它SQLite本机列布局');

      if (/clipboard/i.test(command) || command.startsWith('sessions.') || command.startsWith('query.') && command !== 'query.cancel' || command.startsWith('schema.') || command.startsWith('table.') || command.startsWith('serverMonitor.') || command.startsWith('excel.') && command !== 'excel.sheets' || command.startsWith('files.') && !['files.choose', 'files.chooseImportBatch', 'files.releaseImportBatch', 'files.importPresets.list', 'files.importPresets.save'].includes(command)) return deny(command);
      if (command === 'files.importPresets.list' && Object.keys(value).length ||
          command === 'files.importPresets.save' && (value.name !== '本例 SQLite CSV 转换' || Object.hasOwn(value, 'id'))) return deny('其它本机导入配置');
      if (command.startsWith('sqlite.') && !['sqlite.tableLayout.get', 'sqlite.tablePage', 'sqlite.tableEdit.release', 'sqlite.tableImport.inspect', 'sqlite.tableImport.preview', 'sqlite.tableImport.apply', 'sqlite.tableImport.release'].includes(command)) return deny(command);
      if (command.startsWith('metadata.') && !['metadata.databases', 'metadata.objects'].includes(command)) return deny(command);
      if (command === 'files.choose') { if (choice || !['sqlite-database', 'import'].includes(String(value.purpose))) return deny('其它文件用途'); if (value.purpose === 'sqlite-database' && typeof value.sqliteConnectionId !== 'string' || value.purpose === 'import' && !['csv', 'json', 'xml', 'xlsx'].includes(String(value.format))) return deny('chooser输入'); choice = { purpose: String(value.purpose), ...(typeof value.sqliteConnectionId === 'string' ? { connectionId: value.sqliteConnectionId } : {}), ...(typeof value.format === 'string' ? { format: value.format } : {}) }; }
      if (command === 'files.chooseImportBatch') {
        if (choice || !Object.hasOwn(state.profiles, String(value.connectionId)) ||
            value.database !== 'main' || value.table !== input.tableName || !['csv', 'xlsx'].includes(String(value.format))) return deny('其它批次文件目标');
        choice = { purpose: 'import-batch', format: String(value.format) };
      }
      if (command === 'files.releaseImportBatch' && !batchTokens.has(String(value.token))) return deny('其它批次令牌');
      if (command === 'connections.save' || command === 'connections.test') { const config = value.sqlite; if (value.dialect !== 'sqlite' || value.name !== input.connectionName || typeof value.id !== 'string' || !state.pickerIds.includes(value.id) || !config || typeof config !== 'object' || !('readOnly' in config) || config.readOnly !== false || ['host', 'port', 'user', 'password', 'ssh', 'tls'].some(key => Object.hasOwn(value, key))) return deny('其它连接配置'); state.profiles[value.id] = false; }
      if (command === 'connections.open' && !Object.hasOwn(state.profiles, String(value.id)) || command.startsWith('metadata.') && !Object.hasOwn(state.profiles, String(value.connectionId))) return deny('其它连接');
      if (((command === 'sqlite.tablePage' || command === 'sqlite.tableLayout.get') || command === 'sqlite.tableImport.inspect') && (!Object.hasOwn(state.profiles, String(value.connectionId)) || value.database !== 'main' || value.table !== input.tableName)) return deny('其它表目标');
      if (['sqlite.tableImport.inspect', 'excel.sheets'].includes(command) && !fileTokens.has(String(value.fileToken))) return deny('其它文件token');
      if (command === 'sqlite.tableImport.preview' && !inspections.has(String(value.inspectionId)) || command === 'sqlite.tableImport.apply' && !previews.has(String(value.previewId)) || command === 'sqlite.tableImport.release' && !(inspections.has(String(value.inspectionId)) || previews.has(String(value.previewId)))) return deny('其它导入cap');
      if (command === 'sqlite.tableEdit.release' && !snapshots.has(String(value.snapshotId)) && !(Object.keys(input.savedProfiles).length === 1 && typeof value.snapshotId === 'string' && !!value.snapshotId && Object.keys(value).length === 1)) return deny('其它编辑快照');
      if ((command === 'query.cancel' || command === 'tasks.cancelState') && !(command === 'query.cancel' ? [value.taskId] : Array.isArray(value.taskIds) ? value.taskIds : [undefined]).every(id => typeof id === 'string' && state.operations.some(fact => ['sqlite.tablePage', 'sqlite.tableImport.inspect', 'sqlite.tableImport.preview', 'sqlite.tableImport.apply'].includes(fact.command) && fact.request.taskId === id))) return deny('其它任务取消');
      const fact: Fact | undefined = command.startsWith('sqlite.') || command.startsWith('connections.') || command.startsWith('metadata.') || ['files.choose', 'files.chooseImportBatch', 'query.cancel'].includes(command) ? { command, request: structuredClone(value) } : undefined; if (fact) state.operations.push(fact); state.commands.push(command); state.pending++;
      try { const reply = await original(event, payload); check(); if (fact) fact.reply = structuredClone(reply); if (reply && typeof reply === 'object' && 'ok' in reply && reply.ok === true && 'result' in reply && reply.result && typeof reply.result === 'object') { const output = reply.result; if ('token' in output && typeof output.token === 'string') {
        if (command === 'files.choose' && choice?.purpose === 'import') fileTokens.add(output.token);
        if (command === 'files.chooseImportBatch') { batchTokens.add(output.token); fileTokens.add(output.token); }
      } if (command === 'sqlite.tableImport.inspect' && 'inspectionId' in output && typeof output.inspectionId === 'string') inspections.add(output.inspectionId); if (command === 'sqlite.tableImport.preview' && 'ok' in output && output.ok === true && 'previewId' in output && typeof output.previewId === 'string') previews.add(output.previewId); if (command === 'sqlite.tablePage' && 'edit' in output && output.edit && typeof output.edit === 'object' && 'kind' in output.edit && output.edit.kind === 'editable' && 'snapshotId' in output.edit && typeof output.edit.snapshotId === 'string') snapshots.add(output.edit.snapshotId); } return reply; }
      catch (reason) { if (fact) fact.failure = reason instanceof Error ? reason.message : String(reason); throw reason; } finally { state.pending--; if (command === 'files.choose' || command === 'files.chooseImportBatch') choice = undefined; }
    };
    state.check = check; state.restore = () => { check(); if (state.pending) throw Error('原导入请求仍在途'); for (const port of ports) { port.child.postMessage = port.original; port.child.removeListener('message', port.receive); port.child.removeListener('exit', port.exit); } handlers.set('dbark:request', original); dialog.showOpenDialog = originalPicker; dialog.showSaveDialog = originalSave; utilityProcess.fork = originalFork; window.webContents.send = originalSend; delete root.__sqliteImportNative; };
    root.__sqliteImportNative = state; handlers.set('dbark:request', wrapped); dialog.showOpenDialog = picker; dialog.showSaveDialog = save; utilityProcess.fork = fork; window.webContents.send = send; check();
  }, { database, files, savedProfiles, connectionName, tableName }));
  const disarm = () => step(() => application.evaluate(() => { const state = (globalThis as typeof globalThis & { __sqliteImportNative?: { restore(): void } }).__sqliteImportNative; if (!state) throw Error('原导入观察器失效'); state.restore(); }), true);
  const createConnection = async () => { await step(async () => (await (require('./navigation-menu') as typeof import('./navigation-menu')).navigationMenuItem(page.locator('.navigation-toolbar'), { name: zh.common.newConnection, exact: true }, check)).click()); const form = page.getByRole('dialog', { name: zh.common.newConnection, exact: true }); await step(() => form.getByLabel(zh.connections.text006, { exact: true }).fill(connectionName)); await step(() => form.locator('select').selectOption('sqlite')); await step(() => form.getByRole('checkbox', { name: sqliteZh.readOnly, exact: true }).uncheck()); await step(() => form.getByRole('button', { name: sqliteZh.choose, exact: true }).click()); await step(() => expect(form.locator('input[readonly]')).toHaveValue(basename(database))); await step(() => form.getByRole('button', { name: zh.connections.text036, exact: true }).click()); await step(() => expect(form).toBeHidden()); };
  const fill = (label: string, value: string) => step(() => dialog().getByLabel(label, { exact: true }).fill(value));
  const select = (label: string, value: string) => step(() => dialog().getByLabel(label, { exact: true }).selectOption(value));
  const open = async (format: 'csv' | 'json' | 'xml' | 'xlsx', document = false, csvRange = false, batch = false) => { await step(async () => (await navigationMenuItem(table().locator('.toolbar'), { name: text.entry, exact: true }, check)).click()); await step(() => expect(dialog()).toBeVisible()); if (format !== 'csv') await select(text.format, format); if (format === 'xml') { if (document) { await select(xmlImportZh.layout, 'document'); await fill(xmlImportZh.result, '2'); } else await fill(xmlImportZh.rowTag, 'entry'); await step(() => expect(dialog().getByLabel(text.encoding, { exact: true })).toBeDisabled()); } if (csvRange) { await fill(rangeText.headerRow, '2'); await fill(rangeText.lastDataRow, '4'); } await step(() => dialog().getByRole('button', { name: batch ? text.chooseBatch : text.choose, exact: true }).click()); };
  const inspect = async () => { const count = operations(await step(audit), 'sqlite.tableImport.inspect').length; await step(() => dialog().getByRole('button', { name: text.inspect, exact: true }).click()); await step(() => expect.poll(async () => { const values = operations(await audit(), 'sqlite.tableImport.inspect'); return values.length === count + 1 && values.at(-1)?.reply !== undefined; }).toBe(true)); const fact = operations(await step(audit), 'sqlite.tableImport.inspect').at(-1)!; expect(fact.failure).toBeUndefined(); return { fact, output: result(fact.reply) as unknown as SqliteTableImportInspectOutput }; };
  const map = async (source: string, target: string, kind: string, index: number) => { await step(() => dialog().getByRole('button', { name: text.addMapping, exact: true }).click()); await step(() => dialog().getByLabel(text.sourceColumn(index), { exact: true }).selectOption({ label: source || text.emptySource })); await select(text.target(source), target); await select(text.kind(source), kind); };
  const mappings = async (format: 'csv' | 'json' | 'xml' | 'xlsx') => { for (const [index, [name, kind]] of ([['id', 'integer'], ['note', 'text'], ['exact_int', 'integer'], ['payload', format === 'csv' ? 'blob-hex' : 'blob-base64'], ['flag', 'boolean']] as const).entries()) await map(name, name, kind, index + 1); };
  const preview = async (template: string = text.previewTitle) => { const count = operations(await step(audit), 'sqlite.tableImport.preview').length; await step(() => dialog().getByRole('button', { name: text.preview, exact: true }).click()); await step(() => expect.poll(async () => { const values = operations(await audit(), 'sqlite.tableImport.preview'); return values.length === count + 1 && values.at(-1)?.reply !== undefined; }).toBe(true)); const fact = operations(await step(audit), 'sqlite.tableImport.preview').at(-1)!; expect(fact.failure).toBeUndefined(); const output = result(fact.reply) as unknown as SqliteTableImportPreviewOutput; if (output.ok) { await step(() => expect(dialog().locator('pre[aria-label="' + template + '"]')).toHaveText(output.sql)); expect(output.sql).toContain('INSERT OR ABORT'); expect(output.sql).not.toContain(privatePrefix); } const metadata = previewNative(await step(audit), fact.request.taskId); return { fact, output, metadata }; };
  const apply = async (chosen: Extract<SqliteTableImportPreviewOutput, { ok: true }>) => { const count = operations(await step(audit), 'sqlite.tableImport.apply').length; await fill(text.confirmation, 'main.错误目标'); await step(() => expect(dialog().getByRole('button', { name: text.apply, exact: true })).toBeDisabled()); await fill(text.confirmation, chosen.confirmation); await step(() => dialog().getByRole('button', { name: text.apply, exact: true }).click()); await step(() => expect.poll(async () => { const values = operations(await audit(), 'sqlite.tableImport.apply'); return values.length === count + 1 && values.at(-1)?.reply !== undefined; }).toBe(true)); const fact = operations(await step(audit), 'sqlite.tableImport.apply').at(-1)!; expect(fact.failure).toBeUndefined(); return { fact, output: result(fact.reply) as unknown as SqliteTableImportOutcome }; };
  const close = async (discard: boolean) => { await step(() => dialog().getByRole('button', { name: text.close, exact: true }).click()); if (discard) await step(() => dialog().getByRole('button', { name: text.discardClose, exact: true }).click()); await step(() => expect(dialog()).toBeHidden()); await step(() => expect(table().getByRole('grid')).toBeVisible()); await step(() => expect.poll(async () => (await audit()).pending).toBe(0)); };
  const native = (facts: Audit, taskId: unknown) => { const forks = facts.forks.filter(fork => fork.taskId === taskId); expect(forks).toHaveLength(1); expect(forks[0].exitCode).toBe(0); return { worker: forks[0].worker, sql: facts.driverSql.filter(row => row.worker === forks[0].worker).map(row => row.sql), frames: facts.frames.filter(row => row.worker === forks[0].worker) }; };
  /** 扫描前后分别核原目录，两个RO短快照都须正常关闭退出；不允许跨扫描的写事务或DML。 */
  const previewNative = (facts: Audit, taskId: unknown) => {
    const forks = facts.forks.filter(fork => fork.taskId === taskId); expect(forks).toHaveLength(2);
    const metadataSql = ['BEGIN', 'PRAGMA main.schema_version', "SELECT name,type,sql FROM main.sqlite_schema WHERE name = ? COLLATE BINARY AND type IN ('table','view') LIMIT 2", 'SELECT cid,name,type,"notnull",dflt_value,pk,hidden FROM pragma_table_xinfo(?, \'main\') ORDER BY cid LIMIT ?', "SELECT type,wr,strict FROM pragma_table_list WHERE schema='main' AND name=? COLLATE BINARY LIMIT 2", "SELECT part.name, part.coll FROM pragma_index_list(?, 'main') AS idx LEFT JOIN pragma_index_xinfo(idx.name, 'main') AS part ON part.key=1 WHERE idx.origin='pk' ORDER BY part.seqno LIMIT ?",
      `SELECT i.name, x.name, x.coll, CAST(x.cid AS TEXT), CAST(x.seqno AS TEXT)
    FROM pragma_index_list(?, 'main') AS i JOIN pragma_index_xinfo(i.name, 'main') AS x
    WHERE i."unique"=1 AND i.origin IN ('c','u') AND i.partial=0 AND x."key"=1
    ORDER BY i.name COLLATE BINARY, x.seqno LIMIT 4097`, 'ROLLBACK'];
    return forks.map(fork => {
      expect(fork.exitCode).toBe(0); const frames = facts.frames.filter(frame => frame.worker === fork.worker), sql = facts.driverSql.filter(row => row.worker === fork.worker).map(row => row.sql); expect(sql).toEqual(metadataSql); expect(sql.some(value => /^(?:INSERT|UPDATE|DELETE|REPLACE|CREATE|DROP|ALTER|COMMIT)\b/i.test(value))).toBe(false);
      const opened = frames.filter(frame => frame.direction === 'send' && frame.message && typeof frame.message === 'object' && 'kind' in frame.message && frame.message.kind === 'open'); expect(opened).toHaveLength(1); expect(opened[0].message).toMatchObject({ options: { readOnly: true } }); expect(frames.some(frame => frame.direction === 'receive' && frame.message && typeof frame.message === 'object' && 'kind' in frame.message && frame.message.kind === 'opened' && 'readOnly' in frame.message && frame.message.readOnly === true)).toBe(true);
      const close = frames.find(frame => frame.direction === 'send' && frame.message && typeof frame.message === 'object' && 'kind' in frame.message && frame.message.kind === 'close')?.message;
      if (!close || typeof close !== 'object' || !('id' in close) || typeof close.id !== 'string') throw Error('RO目录检查没有准确close编号');
      expect(frames.some(frame => frame.direction === 'receive' && frame.message && typeof frame.message === 'object' && 'kind' in frame.message && frame.message.kind === 'closed' && 'id' in frame.message && frame.message.id === close.id)).toBe(true); expect(frames.some(frame => frame.direction === 'send' && frame.message && typeof frame.message === 'object' && 'kind' in frame.message && frame.message.kind === 'closeAck' && 'id' in frame.message && frame.message.id === close.id)).toBe(true);
      return { worker: fork.worker, sql, frames, exitCode: fork.exitCode };
    });
  };
  /** 客户端本地记录/原盘禁止原导入值、文件路径、映射和参数化SQL。 */
  const privacy = async (sql: string[]) => { const publicRecords = { tasks: await tasks(), history: await history(), settings: await settings() }; check(); const db = new DatabaseSync(join(directory, 'dbark.sqlite'), { readOnly: true }); let records: { tasks: unknown[]; history: unknown[]; settings: unknown[] }; try { const rows = (table: string) => db.prepare('SELECT data FROM ' + table).all().map(row => { if (typeof row.data !== 'string') throw Error('客户端记录非JSON'); return JSON.parse(row.data) as unknown; }); records = { tasks: rows('tasks'), history: rows('history'), settings: rows('settings') }; } finally { db.close(); } const bytes = readFileSync(join(directory, 'dbark.sqlite')); for (const marker of [privatePrefix, '9223372036854775807', '-9223372036854775808', csv, json, xml, batchFirst, batchSecond, workbookA, workbookB, conflict, conflictSecond, changed, ...sql]) { expect(JSON.stringify(publicRecords)).not.toContain(marker); expect(JSON.stringify(records)).not.toContain(marker); expect(bytes.includes(Buffer.from(marker))).toBe(false); expect(bytes.includes(Buffer.from(marker, 'utf16le'))).toBe(false); } expect(publicRecords.history).toEqual([]); check(); return { publicRecords, records }; };
  try {
    check(); expect([trace, screenshot, video]).toEqual(['off', 'off', 'off']); expect(basename(directory)).toMatch(/^dbark-e2e-/); expect(await step(() => page.evaluate(() => window.dbark.invoke('connections.list', {})))).toEqual([]); expect((await settings()).tabs).toEqual([]); expect(await tasks()).toEqual([]); expect(await history()).toEqual([]);
    const db = new DatabaseSync(database); try { db.exec('PRAGMA journal_mode=WAL; CREATE TABLE ' + quote(tableName) + '(id INTEGER PRIMARY KEY,note TEXT UNIQUE,exact_int INTEGER,payload BLOB,flag INTEGER CHECK(flag IN(0,1)),defaulted TEXT NOT NULL DEFAULT ' + "'" + defaultValue.replaceAll("'", "''") + "') STRICT; CREATE TABLE control(id INTEGER PRIMARY KEY,note TEXT); INSERT INTO control VALUES(1,'原控制行禁止变化')"); } finally { db.close(); }
    const csvCell = (value: string) => '"' + value.replaceAll('"', '""') + '"', csvBody = (rows: string[][]) => 'id,note,exact_int,payload,flag\r\n' + rows.map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
    writeFileSync(csv, '报表说明\r\n' + csvBody([['1', '', '9223372036854775807', '00ff7a', 'true'], ['2', csvNote, '-9223372036854775808', 'ff00', 'false']]) + '汇总', 'utf8'); writeFileSync(json, '[{"id":3,"note":null,"exact_int":9223372036854775807,"payload":"AP8A","flag":true,"ignored":{"private":"' + privatePrefix + '嵌套🚢"}},{"id":4,"note":' + JSON.stringify(jsonNote) + ',"exact_int":-9223372036854775808,"payload":"//8=","flag":false}]', 'utf8'); writeFileSync(conflict, csvBody([['10', privatePrefix + '冲突前10', '10', '00', '1'], ['11', privatePrefix + '冲突前11', '11', '00', '0']]), 'utf8');
    writeFileSync(conflictSecond, csvBody([['12', '', '12', '00', '1']]), 'utf8');
    const batchFirstBody = '报表说明\r\n' + csvBody([['1', '', '9223372036854775807', '00ff7a', 'true']]);
    const batchSecondBody = '报表说明\r\nnote,id,exact_int,payload,flag\r\n' + [csvNote, '2', '-9223372036854775808', 'ff00', 'false'].map(csvCell).join(',') + '\r\n';
    writeFileSync(batchFirst, batchFirstBody, 'utf8'); writeFileSync(batchSecond, batchSecondBody, 'utf8'); writeFileSync(changed, '<root><entry id="20" note="' + privatePrefix + '变化前" exact_int="20" payload="AA==" flag="true"/></root>', 'utf8');
    const canonicalDatabase = realpathSync(database), baseline = disk(); expect(baseline.rows).toEqual([]); await arm(); armed = true; stage = '原连接表单与原Table页'; await createConnection(); const profiles = await step(() => page.evaluate(() => window.dbark.invoke('connections.list', {}))); expect(profiles).toHaveLength(1); const profile = profiles[0]; if (profile.dialect !== 'sqlite') throw Error('导入必须是SQLite'); expect(profile.sqlite).toMatchObject({ filePath: canonicalDatabase, readOnly: false }); expect(profile.sqlite.fileToken).toBeUndefined(); const connection = page.locator('.connection-node').filter({ has: page.locator('.connection-row .tree-label').filter({ hasText: connectionName }) }); await step(() => connection.locator('.connection-row .tree-label').filter({ hasText: connectionName }).click()); await step(() => connection.locator('.database-row .tree-label').filter({ hasText: /^main$/ }).click()); await step(() => connection.locator('.object-row .tree-label').filter({ hasText: tableName }).dblclick()); await step(() => expect(table().getByRole('grid')).toBeVisible()); await step(async () => expect((await navigationMenuItem(table().locator('.toolbar'), { name: text.entry, exact: true }, check))).toBeEnabled());
    stage = 'CSV完整预检后明确取消，零写入'; await open('csv', false, true); const cancelledInspection = await inspect(); expect(cancelledInspection.output.source.sha256).toBe(createHash('sha256').update(readFileSync(csv)).digest('hex')); expect(cancelledInspection.output.records).toBe(2); await mappings('csv');
    const presetName = '本例 SQLite CSV 转换';
    const showPresets = () => step(() => dialog().locator('summary').filter({hasText: importPresetsZh.title}).click());
    const presetButton = (name: string) => step(() => dialog().getByRole('button', {name, exact: true}).click());
    const presetSelect = () => dialog().getByLabel(importPresetsZh.choose, {exact: true});
    await showPresets();
    await presetButton(importPresetsZh.read);
    await fill(importPresetsZh.name, presetName);
    await presetButton(importPresetsZh.create);
    await step(() => expect(presetSelect().getByRole('option', {name: presetName, exact: true})).toHaveCount(1));
    const stored = await step(() => page.evaluate(async () => (await window.dbark.invoke('files.importPresets.list', {})).entries));
    const columns = ['id', 'note', 'exact_int', 'payload', 'flag'];
    expect(stored.map(entry => entry.configuration)).toEqual([{
      format: 'csv', encoding: 'utf8', csvDelimiter: ',', csvHasHeader: true, csvRowRange: {headerRow: 2, lastDataRow: 4}, columns,
      sqliteMapping: ['integer', 'text', 'integer', 'blob-hex', 'boolean'].map((kind, index) => ({
        source: columns[index], target: columns[index], kind,
      })),
    }]);
    const cancelled = await preview(); expect(cancelled.output.ok).toBe(true); expect(disk()).toEqual(baseline); expect(operations(await step(audit), 'sqlite.tableImport.apply')).toEqual([]); await close(true); expect(disk()).toEqual(baseline); const cancelledFacts = await step(audit), cancelledNative = native(cancelledFacts, cancelledInspection.fact.request.taskId); expect(cancelledNative.sql.some(sql => /^INSERT|^COMMIT/i.test(sql))).toBe(false); expect(cancelled.metadata).toHaveLength(2);
    stage = '从磁盘配置恢复 CSV 类型并合并两个文件原子提交';
    await step(async () => (await navigationMenuItem(table().locator('.toolbar'), {name: text.entry, exact: true}, check)).click());
    await showPresets();
    await presetButton(importPresetsZh.read);
    await step(() => presetSelect().selectOption({label: presetName}));
    await presetButton(importPresetsZh.apply);
    await step(() => expect(dialog().getByRole('button', {name: text.apply, exact: true})).toBeDisabled());
    await presetButton(text.chooseBatch);
    const csvInspection = await inspect();
    expect(csvInspection.fact.request.csvRowRange).toEqual({headerRow: 2, lastDataRow: 4});
    expect(csvInspection.output.files).toEqual([{ name: basename(batchFirst), records: 1 }, { name: basename(batchSecond), records: 1 }]);
    const signatures = [batchFirstBody, batchSecondBody].map(value => [createHash('sha256').update(value).digest('hex'), Buffer.byteLength(value), 1]);
    expect(csvInspection.output.source).toEqual({ sha256: createHash('sha256').update(JSON.stringify(signatures)).digest('hex'),
      bytes: Buffer.byteLength(batchFirstBody) + Buffer.byteLength(batchSecondBody) });
    await step(() => expect(dialog().getByRole('list', { name: text.batchFiles, exact: true }).getByRole('listitem')).toHaveCount(2));
    await step(() => expect(dialog().getByLabel(text.kind('payload'), {exact: true})).toHaveValue('blob-hex'));
    await step(() => expect(dialog().getByLabel(text.kind('flag'), {exact: true})).toHaveValue('boolean'));
    await step(() => expect(dialog().getByRole('status').filter({hasText: importPresetsZh.sqliteApplied})).toBeVisible());
    await step(() => expect(dialog().getByRole('button', {name: text.apply, exact: true})).toBeDisabled());
    expect(disk()).toEqual(baseline);
    await showPresets();
    await step(() => dialog().getByRole('list', { name: text.batchFiles, exact: true }).scrollIntoViewIfNeeded());
    await step(() => dialog().screenshot({path: info.outputPath('SQLite CSV 多文件配置恢复.png')}));
    writeFileSync(info.outputPath('第一份 SQLite 合成样例.csv'), batchFirstBody, 'utf8');
    writeFileSync(info.outputPath('第二份 SQLite 合成样例.csv'), batchSecondBody, 'utf8');
    const csvPreview = await preview(); if (!csvPreview.output.ok) throw Error('CSV必须通过完整预检'); const csvApplied = await apply(csvPreview.output); expect(csvApplied.output.outcome).toBe('committed'); expect(csvApplied.output.fact).toMatchObject({ requestedRows: 2, appliedRows: 2, commitAcknowledged: true, rollbackAcknowledged: false }); await step(() => expect(dialog().getByRole('status').filter({ hasText: text.committed(2) })).toBeVisible()); await close(false); const afterCsv = disk(); expect(afterCsv.rows).toEqual([{ id: '1', note: '', note_type: 'text', exact_int: '9223372036854775807', exact_type: 'integer', payload: '00FF7A', payload_type: 'blob', flag: '1', flag_type: 'integer', defaulted: defaultValue }, { id: '2', note: csvNote, note_type: 'text', exact_int: '-9223372036854775808', exact_type: 'integer', payload: 'FF00', payload_type: 'blob', flag: '0', flag_type: 'integer', defaulted: defaultValue }]); expect(afterCsv.control).toEqual(baseline.control);
    stage = 'JSON NULL/非BMP/NUL/int64与mapped missing全文件拒绝'; await open('json'); const jsonInspection = await inspect(); expect(jsonInspection.output.records).toBe(2); expect(jsonInspection.output.sample[0].exact_int).toBe('9223372036854775807'); expect(jsonInspection.output.sample[0].note).toBeNull(); expect(Object.hasOwn(jsonInspection.output.sample[1], 'ignored')).toBe(false); await step(() => dialog().locator('details > summary').filter({ hasText: new RegExp('^' + text.sample + '$') }).click()); await step(() => expect(dialog().getByRole('table', { name: text.sample, exact: true })).toContainText(text.null)); await step(() => expect(dialog().getByRole('table', { name: text.sample, exact: true })).toContainText(text.missing)); await mappings('json'); await map('ignored', 'defaulted', 'text', 6); const missing = await preview(); expect(missing.output.ok).toBe(false); expect(missing.output.report.issues).toContainEqual(sqliteTableImportIssue('missing-source', { record: 2, source: 'ignored', target: 'defaulted' })); await step(() => expect(dialog().getByRole('button', { name: text.apply, exact: true })).toBeDisabled()); expect(disk()).toEqual(afterCsv); await step(() => dialog().getByRole('button', { name: text.removeMapping(6), exact: true }).click()); const jsonPreview = await preview(); if (!jsonPreview.output.ok) throw Error('排除JSON缺失字段后应通过预检'); const jsonApplied = await apply(jsonPreview.output); expect(jsonApplied.output.outcome).toBe('committed'); await close(false); const afterJson = disk(); expect(afterJson.rows.slice(2)).toEqual([{ id: '3', note: null, note_type: 'null', exact_int: '9223372036854775807', exact_type: 'integer', payload: '00FF00', payload_type: 'blob', flag: '1', flag_type: 'integer', defaulted: defaultValue }, { id: '4', note: jsonNote, note_type: 'text', exact_int: '-9223372036854775808', exact_type: 'integer', payload: 'FFFF', payload_type: 'blob', flag: '0', flag_type: 'integer', defaulted: defaultValue }]); expect(afterJson.rows.slice(0, 2)).toEqual(afterCsv.rows); expect(afterJson.control).toEqual(baseline.control);
    stage = 'XML 文档按位置选第二组结果并保存原二进制、NULL 和 NUL';
    const documentNote = 'XML 🚢 & 精确\0保真';
    const xmlBody = positionalXmlFixture(['id', 'flag', 'exact_int', 'payload', 'note'], [
      ['5', true, '9223372036854775807', {type: 'binary', base64: 'AP8='}, null],
      ['6', false, '-9223372036854775808', {type: 'binary', base64: ''}, documentNote],
    ]);
    writeFileSync(xml, xmlBody, 'utf8');
    await open('xml', true);
    const xmlInspection = await inspect();
    expect(xmlInspection.output.source.sha256).toBe(createHash('sha256').update(xmlBody).digest('hex'));
    expect(xmlInspection.output.records).toBe(2);
    await step(() => expect(dialog()).toContainText(xmlImportZh.documentRecords(2)));
    expect(xmlInspection.fact.request.xmlOptions).toEqual({ rowTag: 'RECORD', attributes: true, binaryBase64: false, documentResult: 2 });
    expect(xmlInspection.output.sample[0].note).toBeNull();
    expect(xmlInspection.output.sample[0].payload).toEqual({type: 'binary', base64: 'AP8='});
    await mappings('xml');
    const xmlPreview = await preview();
    if (!xmlPreview.output.ok) throw Error('XML 必须通过整文件预检');
    expect(disk()).toEqual(afterJson);
    await step(() => dialog().screenshot({ path: info.outputPath('SQLite XML 导入预检.png') }));
    writeFileSync(info.outputPath('SQLite XML 文档样例.xml'), xmlBody, 'utf8');
    await info.attach('SQLite XML 合成源', { body: xmlBody, contentType: 'application/xml' });
    const xmlApplied = await apply(xmlPreview.output);
    expect(xmlApplied.output.outcome).toBe('committed');
    await close(false);
    const afterXml = disk();
    expect(afterXml.rows.slice(0, 4)).toEqual(afterJson.rows);
    expect(afterXml.rows.slice(4)).toEqual([
      { id: '5', note: null, note_type: 'null', exact_int: '9223372036854775807', exact_type: 'integer', payload: '00FF', payload_type: 'blob', flag: '1', flag_type: 'integer', defaulted: defaultValue },
      { id: '6', note: documentNote, note_type: 'text', exact_int: '-9223372036854775808', exact_type: 'integer', payload: '', payload_type: 'blob', flag: '0', flag_type: 'integer', defaulted: defaultValue },
    ]);
    expect(afterXml.control).toEqual(baseline.control);
    stage = 'XLSX 选择第二张工作表并导入现有严格表';
    const workbookNote = privatePrefix + '工作簿🚢';
    await writeXlsxImportFixture(xlsx, ['id', 'note', 'exact_int', 'payload', 'flag'], [
      ['7', workbookNote, '9223372036854775807', '\\B:AP8=', true],
      ['8', null, '-9223372036854775808', '\\B:', false],
    ], true);
    await open('xlsx');
    await step(() => dialog().getByLabel(excelImportZh.sheet, {exact: true}).selectOption({label: '导入🚢'}));
    await fill(excelImportZh.header, '2');
    await fill(excelImportZh.firstDataRow, '4');
    await fill(excelImportZh.lastDataRow, '5');
    await select(excelImportZh.protocol, 'dbark-v1');
    const xlsxInspection = await inspect();
    expect(xlsxInspection.fact.request.excelOptions).toEqual({sheetId: '2', headerRow: 2, firstDataRow: 4, lastDataRow: 5, protocol: 'dbark-v1'});
    expect(xlsxInspection.output.source.sha256).toBe(createHash('sha256').update(readFileSync(xlsx)).digest('hex'));
    await step(() => dialog().getByRole('button', {name: importMappingZh.name, exact: true}).click());
    await step(() => expect(dialog().getByLabel(text.kind('exact_int'), {exact: true})).toHaveValue('integer'));
    await step(() => expect(dialog().getByLabel(text.kind('payload'), {exact: true})).toHaveValue('blob-base64'));
    await select(text.kind('flag'), 'boolean');
    await step(() => dialog().getByRole('button', {name: importMappingZh.name, exact: true}).click());
    await step(() => expect(dialog().getByLabel(text.kind('flag'), {exact: true})).toHaveValue('boolean'));
    const xlsxPreview = await preview();
    if (!xlsxPreview.output.ok) throw Error('XLSX 必须通过整文件预检');
    expect(disk()).toEqual(afterXml);
    await step(() => dialog().screenshot({path: info.outputPath('SQLite XLSX 导入预检.png')}));
    writeFileSync(info.outputPath('SQLite 工作表样例.xlsx'), readFileSync(xlsx));
    const xlsxApplied = await apply(xlsxPreview.output);
    expect(xlsxApplied.output.outcome).toBe('committed');
    await close(false);
    const afterXlsx = disk();
    expect(afterXlsx.rows.slice(0, 6)).toEqual(afterXml.rows);
    expect(afterXlsx.rows.slice(6)).toEqual([
      { id: '7', note: workbookNote, note_type: 'text', exact_int: '9223372036854775807', exact_type: 'integer', payload: '00FF', payload_type: 'blob', flag: '1', flag_type: 'integer', defaulted: defaultValue },
      { id: '8', note: null, note_type: 'null', exact_int: '-9223372036854775808', exact_type: 'integer', payload: '', payload_type: 'blob', flag: '0', flag_type: 'integer', defaulted: defaultValue },
    ]);
    expect(afterXlsx.control).toEqual(baseline.control);
    stage = 'XLSX 批次分别选择工作表和主键，原事务更新已有行并新增缺失行';
    await writeXlsxImportFixture(workbookA, ['id', 'note', 'exact_int', 'payload', 'flag'], [
      ['8', null, '9223372036854775807', '\\B:AP8=', true],
    ], true);
    await writeXlsxImportFixture(workbookB, ['note', 'id', 'flag', 'exact_int', 'payload'], [
      ['多工作簿🚢', '31', false, '-9223372036854775808', '\\B:'],
    ], true, '第二本明细');
    await open('xlsx', false, false, true);
    await select(text.workbookSheet(0, basename(workbookA)), '2');
    await step(() => expect(dialog().getByRole('button', { name: text.inspect, exact: true })).toBeDisabled());
    await select(text.workbookSheet(1, basename(workbookB)), '3');
    await fill(excelImportZh.header, '2');
    await fill(excelImportZh.firstDataRow, '4');
    await fill(excelImportZh.lastDataRow, '4');
    await select(excelImportZh.protocol, 'dbark-v1');
    const workbookInspection = await inspect();
    expect(workbookInspection.output.files).toEqual([
      { name: basename(workbookA), sheet: '导入🚢', records: 1 },
      { name: basename(workbookB), sheet: '第二本明细', records: 1 },
    ]);
    await step(() => dialog().getByRole('button', { name: importMappingZh.name, exact: true }).click());
    await select(text.kind('flag'), 'boolean');
    const modeLabel = '冲突处理', keyLabel = '匹配键';
    await select(modeLabel, 'upsert');
    await step(() => expect(dialog().getByRole('button', { name: text.preview, exact: true })).toBeDisabled());
    await select(keyLabel, 'primary');
    const workbookPreview = await preview(text.conflictPreviewTitle);
    expect(workbookPreview.fact.request.conflict).toEqual({ mode: 'upsert', keyId: 'primary' });
    if (!workbookPreview.output.ok) throw Error('XLSX 批次必须通过预检');
    expect(disk()).toEqual(afterXlsx);
    await step(() => dialog().getByRole('list', { name: text.batchFiles, exact: true }).scrollIntoViewIfNeeded());
    await step(() => dialog().screenshot({ path: info.outputPath('SQLite 多工作簿导入预检.png') }));
    for (const path of [workbookA, workbookB]) writeFileSync(info.outputPath(basename(path)), readFileSync(path));
    const workbookApplied = await apply(workbookPreview.output);
    expect(workbookApplied.output).toMatchObject({ outcome: 'committed', counts: { insert: 1, update: 1, delete: 0 },
      fact: { commitAcknowledged: true, conflict: { mode: 'upsert', counts: { inserted: 1, matchedUpdates: 1, skippedExisting: 0, skippedMissing: 0 } } } });
    await step(() => expect(dialog().getByRole('status').filter({ hasText: 'SQLite 已确认提交，新增 1 行，匹配更新 1 行' })).toBeVisible());
    await close(false);
    const afterWorkbooks = disk();
    expect(afterWorkbooks.rows.slice(0, 7)).toEqual(afterXlsx.rows.slice(0, 7));
    expect(afterWorkbooks.rows.slice(7)).toEqual([
      { id: '8', note: null, note_type: 'null', exact_int: '9223372036854775807', exact_type: 'integer', payload: '00FF', payload_type: 'blob', flag: '1', flag_type: 'integer', defaulted: defaultValue },
      { id: '31', note: '多工作簿🚢', note_type: 'text', exact_int: '-9223372036854775808', exact_type: 'integer', payload: '', payload_type: 'blob', flag: '0', flag_type: 'integer', defaulted: defaultValue },
    ]);
    expect(afterWorkbooks.control).toEqual(baseline.control);
    stage = '第二份文件的unique约束冲突使原批整回滚，记录3的固定失败明细'; await open('csv', false, false, true); const conflictInspection = await inspect(); expect(conflictInspection.output.records).toBe(3); expect(conflictInspection.output.files?.map(file => file.records)).toEqual([2, 1]); await mappings('csv'); const conflictPreview = await preview(); if (!conflictPreview.output.ok) throw Error('类型预检不能伪装已校验目标unique冲突'); const rolledBack = await apply(conflictPreview.output); expect(rolledBack.output.outcome).toBe('rolled-back'); expect(rolledBack.output.fact).toMatchObject({ requestedRows: 3, appliedRows: 2, commitMayHaveBeenSent: false, commitAcknowledged: false, rollbackAcknowledged: true }); expect(rolledBack.output.failure).toEqual(sqliteTableImportIssue('native-rejected', { record: 3 })); await step(() => expect(dialog().getByRole('table', { name: text.failure, exact: true })).toContainText('3')); await step(() => expect(dialog().getByRole('table', { name: text.failure, exact: true })).toContainText(rolledBack.output.failure!.message)); expect(disk()).toEqual(afterWorkbooks); await close(true);
    stage = '预检后 XML 源文件变化，拒绝任何INSERT且不自动重试'; await open('xml'); const changedInspection = await inspect(); await mappings('xml'); const changedPreview = await preview(); if (!changedPreview.output.ok) throw Error('变化前应可预检'); writeFileSync(changed, '<root><entry id="21" note="' + privatePrefix + '变化后不得写" exact_int="21" payload="/w==" flag="false"/></root>', 'utf8'); const refused = await apply(changedPreview.output); expect(refused.output.outcome).toBe('not-sent'); expect(refused.output.fact).toMatchObject({ appliedRows: 0, commitMayHaveBeenSent: false, commitAcknowledged: false, rollbackAcknowledged: false }); expect(refused.output.failure?.code).toBe('source-changed'); expect(disk()).toEqual(afterWorkbooks); await close(true);
    const firstFacts = await step(audit), writes = [csvApplied, jsonApplied, xmlApplied, xlsxApplied, workbookApplied, rolledBack, refused];
    for (const applied of writes) { const actual = native(firstFacts, applied.fact.request.taskId); if (applied.output.fact.commitAcknowledged) { expect(actual.sql.filter(sql => sql === 'COMMIT')).toHaveLength(1); expect(actual.sql).toContain('BEGIN IMMEDIATE'); expect(actual.sql.filter(sql => /^INSERT/i.test(sql))).toHaveLength(applied === workbookApplied ? 1 : 2); if (applied === workbookApplied) { expect(actual.sql.filter(sql => /^SELECT 1 FROM .* WHERE .*COLLATE/.test(sql))).toHaveLength(2); expect(actual.sql.filter(sql => /^UPDATE OR ABORT/.test(sql))).toHaveLength(1); } const sent = actual.frames.find(frame => frame.direction === 'send' && frame.message && typeof frame.message === 'object' && 'sql' in frame.message && frame.message.sql === 'COMMIT')?.message; if (!sent || typeof sent !== 'object' || !('id' in sent)) throw Error('原COMMIT编号缺失'); expect(actual.frames.find(frame => frame.direction === 'receive' && frame.message && typeof frame.message === 'object' && 'kind' in frame.message && frame.message.kind === 'statementEnd' && 'id' in frame.message && frame.message.id === sent.id)?.message).toMatchObject({ result: { transaction: false, truncated: false } }); } else if (applied.output.fact.rollbackAcknowledged) { expect(actual.sql).toContain('BEGIN IMMEDIATE'); expect(actual.sql).toContain('ROLLBACK'); expect(actual.sql).not.toContain('COMMIT'); expect(actual.sql.filter(sql => /^INSERT/i.test(sql))).toHaveLength(3); } else { expect(actual.sql.some(sql => /^INSERT|^BEGIN|^COMMIT/i.test(sql))).toBe(false); } }
    const templates = [csvPreview.output.sql, jsonPreview.output.sql, xmlPreview.output.sql, xlsxPreview.output.sql, workbookPreview.output.sql, conflictPreview.output.sql, changedPreview.output.sql], privateEvidence = await privacy(templates), firstTasks = await tasks(), writeTasks = firstTasks.filter(task => task.kind === 'sqlite.tableImport.apply'); expect(writeTasks).toHaveLength(7);
    for (const applied of writes) { const record = writeTasks.find(task => task.id === applied.fact.request.taskId); expect(record).toHaveProperty('sqliteWrite', applied.output.fact); expect(privateEvidence.records.tasks.find(value => value && typeof value === 'object' && 'id' in value && value.id === record?.id)).toHaveProperty('sqliteWrite', applied.output.fact); expect(firstFacts.events.some(value => value && typeof value === 'object' && 'taskId' in value && value.taskId === record?.id && 'sqliteWrite' in value && JSON.stringify(value.sqliteWrite) === JSON.stringify(applied.output.fact))).toBe(true); }
    stage = '真实任务中心查看导入操作、回执行数和终态无取消'; await step(async () => (await (require('./navigation-menu') as typeof import('./navigation-menu')).navigationMenuItem(page.locator('.navigation-toolbar'), { name: uiCommandLabels['task-center'], exact: true }, check)).click()); const centre = page.getByRole('dialog', { name: zh.common.taskCenter, exact: true }); await step(() => expect(centre.locator('.task-card strong').filter({ hasText: new RegExp('^' + sqliteImportTaskTitles.apply + '$') })).toHaveCount(7)); for (const applied of [csvApplied, jsonApplied, xmlApplied, xlsxApplied, workbookApplied, rolledBack]) { const details = centre.locator('details[aria-label="' + sqliteWriteFactZh.title + '"]').filter({ hasText: applied.output.operationId }); await step(() => details.locator('summary').click()); await step(() => expect(details.locator('dd')).toHaveText([applied.output.operationId, profile.id + ' / main / ' + tableName, String(applied.output.fact.requestedRows), String(applied.output.fact.appliedRows)])); } await step(() => expect(centre.getByRole('button', { name: zh.activity.text018, exact: true })).toHaveCount(0)); await step(() => centre.getByRole('button', { name: zh.dialogs.text001, exact: true }).click()); await step(() => expect(centre).toBeHidden());
    expect(firstFacts.denied).toEqual([]); expect(firstFacts.choices).toHaveLength(9); expect(firstFacts.commands.some(command => command.startsWith('query.') || command.startsWith('sessions.') || command.startsWith('table.') || command.startsWith('schema.') || /clipboard/i.test(command))).toBe(false); expect(runtime.pageErrors).toEqual([]); expect(await history()).toEqual([]); const persisted = await settings(); expect(persisted.tabs.every(tab => tab.kind === 'table')).toBe(true); await step(() => expect.poll(async () => (await audit()).pending).toBe(0)); await disarm(); armed = false;
    stage = '第一owner正常退出'; check(); await runtime.confirmOwnedDesktopExit(info); closed = true; check(); expect(originalProcess.exitCode).toBe(0); const firstPid = originalProcess.pid;
    stage = '同profile正常重启原表页，不重放任何导入'; await runtime.restartOwnedDesktop(info); owner = runtime.ownedDesktopResources(info); application = owner.application; page = owner.page; originalProcess = application.process(); closed = false; check(); expect(originalProcess.pid).not.toBe(firstPid); await arm({ [profile.id]: false }); armed = true; await step(() => expect(table().getByRole('grid')).toBeVisible()); expect(await settings()).toEqual(persisted); expect(await step(() => page.evaluate(() => window.dbark.invoke('connections.list', {})))).toEqual(profiles); expect((await tasks()).filter(task => task.kind === 'sqlite.tableImport.apply')).toEqual(writeTasks); expect(disk()).toEqual(afterWorkbooks); expect(await history()).toEqual([]); await privacy(templates); const secondFacts = await step(audit); expect(secondFacts.choices).toEqual([]); expect(secondFacts.operations.some(fact => fact.command.startsWith('sqlite.tableImport.'))).toBe(false); expect(secondFacts.commands.some(command => command.startsWith('query.') || command.startsWith('sessions.'))).toBe(false); expect(runtime.pageErrors).toEqual([]); await step(() => expect.poll(async () => (await audit()).pending).toBe(0)); await disarm(); armed = false;
    stage = '第二owner正常退出'; check(); await runtime.confirmOwnedDesktopExit(info); closed = true; check(); expect(originalProcess.exitCode).toBe(0); expect(disk()).toEqual(afterWorkbooks);
    await info.attach('SQLite完整CSVJSONXML导入原生Mainutility回执与独立磁盘原件', { body: JSON.stringify({ platform: process.platform, directory, database, canonicalDatabaseBeforeChooser: canonicalDatabase, files, firstPid, secondPid: originalProcess.pid, baseline, cancelledInspection, cancelled, cancelledNative, csvInspection, csvPreview, csvApplied, afterCsv, jsonInspection, missing, jsonPreview, jsonApplied, afterJson, xmlInspection, xmlPreview, xmlApplied, afterXml, xlsxInspection, xlsxPreview, xlsxApplied, afterXlsx, workbookInspection, workbookPreview, workbookApplied, afterWorkbooks, conflictInspection, conflictPreview, rolledBack, changedInspection, changedPreview, refused, firstFacts, secondFacts, firstTasks, privateEvidence, finalDisk: disk(), firstExitCode: 0, secondExitCode: originalProcess.exitCode, sourceChangedFixtureWrite: '仅修改本例owned变化源，非用户源', userQueryExecutions: 0, userQuerySessions: 0, systemClipboardOperations: 0, automaticRetry: false, automaticTrace: false, pickerScope: '仅Main原chooser返回本例owned路径，未冒称OS picker键盘验收', observationScope: '窗口就绪后安装至退出前撤销；重启首读未观测的编辑快照释放仍由Main原文档owner门核验' }), contentType: 'application/json' }); completed = { directory, database, platform: process.platform, firstPid, secondPid: originalProcess.pid };
  } catch (reason) {
    runtime.retainOwnedDesktopResources(info); let partial: Audit | undefined; if (armed && !closed) try { partial = await application.evaluate(() => { const state = (globalThis as typeof globalThis & { __sqliteImportNative?: Audit }).__sqliteImportNative; return state ? { pending: state.pending, denied: state.denied, forks: state.forks, profiles: state.profiles, pickerIds: state.pickerIds, choices: state.choices, commands: state.commands, operations: state.operations, events: state.events, frames: state.frames, driverSql: state.driverSql } : undefined; }); } catch { /* 不重装失败观察器或补造事实。 */ } try { await info.attach('SQLite导入失败原件保留', { body: JSON.stringify({ stage, directory, database, files, pid: originalProcess.pid, exitCode: originalProcess.exitCode, closed, armed, partial, automaticRetry: false, automaticRestart: false, automaticForceStop: false, directoryRemoved: false, firstError: reason instanceof Error ? reason.message : String(reason) }), contentType: 'application/json' }); } catch { /* 不覆盖首因或解除保留。 */ } throw reason;
  }
});
/** 只核原owned夹具严格正常退出后的准确目录清理，本专项不执行递归删除。 */
test.afterAll(async ({}, info: TestInfo) => { if (!completed) return; const { stat } = require('node:fs/promises') as typeof import('node:fs/promises'); let missing = false; try { await stat(completed.directory); } catch (reason) { if ((reason as NodeJS.ErrnoException).code === 'ENOENT') missing = true; else throw reason; } expect(missing, '原ownedfixture必须正常清理本例profile/数据库/全部源文件').toBe(true); await info.attach('SQLite导入最终清理原件', { body: JSON.stringify({ ...completed, directoryRemoved: true, accepted: true, launches: 2, systemClipboardOperations: 0 }), contentType: 'application/json' }); });
