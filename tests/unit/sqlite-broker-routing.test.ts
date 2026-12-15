import { EventEmitter } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, expect, it, vi } from 'vitest';
import type { ConnectionProfile, SqliteConnectionProfile } from '../../src/shared/contracts';
import { writeXlsxImportFixture } from '../helpers/xlsxImportFixture';

const ports = vi.hoisted(() => ({ fork: vi.fn(), sqlite: vi.fn(), close: vi.fn(), force: vi.fn() }));
vi.mock('electron', () => ({ utilityProcess: { fork: ports.fork } }));
// 这里只隔离两个运行时边界，真实Broker负责路由及网络消息；磁盘执行由runtime专项另验。
vi.mock('../../src/main/sqliteRuntime', () => ({ SqliteRuntime: class {
  ownsSession(id: string) { return id.startsWith('sqlite:'); }
  ownsTask(id: string) { return id === 'sqlite-task'; }
  ownsConnection(id: string) { return id === 'closed-sqlite'; }
  request = ports.sqlite; close = ports.close; forceClose = ports.force;
} }));
import { EngineBroker } from '../../src/main/broker';

const profile: SqliteConnectionProfile = { id: 'file', name: '文件库', group: '', color: '#123456', dialect: 'sqlite', sqlite: { filePath: '/Main授权/sample.sqlite', readOnly: true, busyTimeoutMs: 1000 } };
/** 网络端只回真实Broker所发消息，不包含数据库执行或文件访问。 */
function fixture() {
  const child = Object.assign(new EventEmitter(), { postMessage: vi.fn(), kill: vi.fn(() => true) });
  ports.fork.mockReturnValue(child);
  const profiles: ConnectionProfile[] = [profile], failed = vi.fn(), opened = vi.fn();
  const broker = new EngineBroker(vi.fn(), failed, id => profiles.find(value => value.id === id), opened);
  const reply = (error?: string) => child.emit('message', { id: child.postMessage.mock.calls.at(-1)![0].id, result: 'network', ...(error ? { error } : {}) });
  return { child, broker, profiles, failed, opened, reply };
}
beforeEach(() => { vi.clearAllMocks(); ports.sqlite.mockReset().mockResolvedValue('sqlite'); ports.close.mockReset().mockResolvedValue(undefined); ports.force.mockReset().mockResolvedValue(undefined); });

it('已打开快照只收录成功的已保存连接和工作区操作，网络退出保留 SQLite', async () => {
  const { broker, profiles, child, reply, opened } = fixture();
  const mysql: ConnectionProfile = { id: 'network', name: '网络', group: '', color: '', dialect: 'mysql', host: 'never.invalid', port: 1, user: '仅RAM' };
  profiles.push(mysql);
  expect(broker.openedConnections()).toEqual([]);
  expect(ports.fork).not.toHaveBeenCalled();
  await broker.request('connections.test', profile);
  expect(opened).not.toHaveBeenCalled();
  await broker.request('sqlite.tablePage', { connectionId: profile.id });
  expect(opened).toHaveBeenLastCalledWith([profile.id]);
  const rejected = broker.request('connections.open', { id: mysql.id, profile: mysql });
  reply('预设连接失败');
  await expect(rejected).rejects.toThrow('预设连接失败');
  expect(broker.openedConnections()).toEqual([profile.id]);
  const query = broker.request('sessions.open', { connectionId: mysql.id });
  reply();
  await query;
  expect(opened).toHaveBeenLastCalledWith([profile.id, mysql.id]);
  child.emit('exit', 1);
  expect(broker.openedConnections()).toEqual([profile.id]);
  expect(opened).toHaveBeenLastCalledWith([profile.id]);
});

it('关闭和配置替换撤销上一代打开资格，迟到成功及失败准备不能复活或清除新状态', async () => {
  const { broker, opened } = fixture();
  let resolveOpen!: (value: string) => void;
  ports.sqlite.mockImplementationOnce(() => new Promise<string>(resolve => { resolveOpen = resolve; }));
  const late = broker.request('connections.open', { id: profile.id, profile });
  await broker.request('connections.close', { id: profile.id });
  resolveOpen('旧打开回包');
  await expect(late).resolves.toBe('旧打开回包');
  expect(opened).not.toHaveBeenCalled();
  await broker.request('connections.open', { id: profile.id, profile });
  expect(broker.openedConnections()).toEqual([profile.id]);
  ports.sqlite.mockRejectedValueOnce(Error('拒绝替换'));
  await expect(broker.request('__connections.prepareSave', { id: profile.id, profile, transportChanged: true })).rejects.toThrow('拒绝替换');
  expect(broker.openedConnections()).toEqual([profile.id]);
  await broker.request('__connections.prepareSave', { id: profile.id, profile, transportChanged: true });
  expect(opened).toHaveBeenLastCalledWith([]);
  expect(broker.openedConnections()).toEqual([]);
});

it('未知对象结构取消不启动任何驱动或物理文件', async () => {
  const { broker } = fixture(); await broker.request('query.cancel', { taskId: 'object-definition:unknown' });
  expect(ports.fork).not.toHaveBeenCalled(); expect(ports.sqlite).not.toHaveBeenCalled();
});
it('工作表目录和取消留在原文件任务，SQLite 单独使用时不启动网络引擎', async () => {
  const { broker } = fixture(), folder = await mkdtemp(join(tmpdir(), 'tabrelio-broker-xlsx-'));
  const filePath = join(folder, 'source.xlsx');
  try {
    await writeXlsxImportFixture(filePath, ['id'], [['1']]);
    const taskId = 'workbook-cancel';
    const stopped = expect(broker.request('excel.sheets', {filePath, taskId})).rejects.toThrow('取消');
    await broker.request('query.cancel', {taskId}); await stopped;
    expect(await broker.request('excel.sheets', {filePath, taskId: 'workbook-again'})).toHaveLength(2);
    expect(ports.fork).not.toHaveBeenCalled(); expect(ports.sqlite).not.toHaveBeenCalled();
    await broker.close();
  } finally { await rm(folder, {recursive: true, force: true}); }
});
it('对象结构完成后仍保留SQLite方言墓碑，改连接或删配置不把旧取消发往网络', async () => {
  const { broker, profiles } = fixture(), taskId = 'object-definition:file';
  await broker.request('query.objectDefinition', { connectionId: profile.id, table: 'subject', taskId }); profiles.length = 0;
  await broker.request('query.cancel', { taskId }); expect(ports.sqlite).toHaveBeenLastCalledWith('query.cancel', { taskId }); expect(ports.fork).not.toHaveBeenCalled();
  await expect(broker.request('query.objectDefinition', { connectionId: profile.id, table: 'subject', taskId })).rejects.toThrow();
});
it('网络对象结构旧编号不能被后继SQLite连接重用或借错取消通道', async () => {
  const { broker, profiles, child, reply } = fixture(); profiles.push({ id: 'network', name: '网络', group: '', color: '', dialect: 'mysql', host: 'never.invalid', port: 1, user: '仅RAM' });
  const input = { connectionId: 'network', table: 'subject', taskId: 'object-definition:network' };
  const reading = broker.request('query.objectDefinition', input); reply(); await reading;
  profiles.splice(1,1,{ ...profile, id: 'network' }); const cancel = broker.request('query.cancel', { taskId: input.taskId });
  expect(child.postMessage.mock.calls.at(-1)![0].command).toBe('query.cancel'); reply(); await cancel;
  expect(ports.sqlite).not.toHaveBeenCalled(); await expect(broker.request('query.objectDefinition', input)).rejects.toThrow('编号已使用');
});

it.each(['sqlite.tableImport.inspect', 'sqlite.tableImport.inspectRecords', 'sqlite.tableImport.preview', 'sqlite.tableImport.previewRecords', 'sqlite.tableImport.apply', 'sqlite.tableImport.release'])('%s沿SQLite原账本，缺连接或后端拒绝不能降级网络引擎', async command => {
  const { broker, profiles } = fixture(); profiles.length = 0; const input = { inspectionId: '原检查', previewId: '原预检', taskId: '原任务' }, failure = Error('原SQLite能力已撤销');
  ports.sqlite.mockRejectedValueOnce(failure); await expect(broker.request(command, input)).rejects.toBe(failure);
  expect(ports.sqlite).toHaveBeenCalledExactlyOnceWith(command, input); expect(ports.fork).not.toHaveBeenCalled();
});
it('收尾中的导入只能释放准确能力，文件检查/预检/提交不能跨关闭屏障', async () => {
  const { broker } = fixture(); let finish!: () => void; ports.close.mockReturnValueOnce(new Promise<void>(resolve => { finish = resolve; })); const closing = broker.close();
  await expect(broker.request('sqlite.tableImport.release', { inspectionId: '原检查' })).resolves.toBe('sqlite');
  for (const command of ['sqlite.tableImport.inspect', 'sqlite.tableImport.inspectRecords', 'sqlite.tableImport.preview', 'sqlite.tableImport.previewRecords', 'sqlite.tableImport.apply']) await expect(broker.request(command, { taskId: '不得启动' })).rejects.toThrow('正在收尾');
  expect(ports.sqlite).toHaveBeenCalledTimes(1); expect(ports.fork).not.toHaveBeenCalled(); finish(); await closing;
});

it.each(['sqlite.importSource.inspect', 'sqlite.importSource.release'])('%s始终交原SQLite来源账本，缺连接/拒绝不能回退网络', async command => {
  const { broker, profiles } = fixture(); profiles.length = 0; const input = { sourceId: '原无表来源', taskId: '原来源任务' }, failure = Error('原SQLite来源已撤销');
  ports.sqlite.mockRejectedValueOnce(failure); await expect(broker.request(command, input)).rejects.toBe(failure); expect(ports.sqlite).toHaveBeenCalledExactlyOnceWith(command, input); expect(ports.fork).not.toHaveBeenCalled();
});
it('无表来源release能越关闭屏障，inspect不能借释放路径启动新检查', async () => {
  const { broker } = fixture(); let finish!: () => void; ports.close.mockReturnValueOnce(new Promise<void>(resolve => { finish = resolve; })); const closing = broker.close();
  await expect(broker.request('sqlite.importSource.release', { sourceId: '原来源' })).resolves.toBe('sqlite'); await expect(broker.request('sqlite.importSource.inspect', { taskId: '不得启动' })).rejects.toThrow('正在收尾');
  expect(ports.sqlite).toHaveBeenCalledExactlyOnceWith('sqlite.importSource.release', { sourceId: '原来源' }); expect(ports.fork).not.toHaveBeenCalled(); finish(); await closing;
});

it.each(['sqlite.tableEdit.preview', 'sqlite.tableEdit.apply', 'sqlite.tableEdit.release'])('%s只有令牌也准确路由原SQLite账本，拒绝不加载网络驱动', async command => {
  const { broker, profiles } = fixture(); profiles.length = 0;
  const input = command.endsWith('preview') ? { snapshotId: '原页令牌', taskId: '新任务', changes: [] } : { previewId: '原预览令牌' };
  const failure = Error('原SQLite能力已失效'); ports.sqlite.mockRejectedValueOnce(failure);
  await expect(broker.request(command, input)).rejects.toBe(failure);
  expect(ports.sqlite).toHaveBeenCalledExactlyOnceWith(command, input); expect(ports.fork).not.toHaveBeenCalled();
});
it('收尾期间只允许准确SQLite能力释放，新预览和提交仍被屏障拒绝', async () => {
  const { broker } = fixture(); let finish!: () => void; ports.close.mockReturnValueOnce(new Promise<void>(resolve => { finish = resolve; }));
  const pending = broker.close(), input = { snapshotId: '待释放原页' };
  await expect(broker.request('sqlite.tableEdit.release', input)).resolves.toBe('sqlite');
  for (const command of ['sqlite.tableEdit.preview', 'sqlite.tableEdit.apply']) await expect(broker.request(command, { previewId: '旧预览' })).rejects.toThrow('正在收尾');
  expect(ports.sqlite).toHaveBeenCalledExactlyOnceWith('sqlite.tableEdit.release', input); expect(ports.fork).not.toHaveBeenCalled(); finish(); await pending;
});

it.each([
  ['metadata.objects', { connectionId: 'file', database: 'main' }],
  ['sqlite.tableExport', { connectionId: 'file', taskId: 'export-all' }],
  ['query.execute', { sessionId: 'sqlite:old', taskId: 'new', sql: 'SELECT 1' }],
  ['query.cancel', { taskId: 'sqlite-task' }],
  ['connections.close', { id: 'closed-sqlite' }],
  ['table.copyData', { source: { connectionId: 'file' }, target: { connectionId: 'mysql' } }],
] as const)('%s命中SQLite后端拒绝也不转发网络进程', async (command, input) => {
  const { broker } = fixture(), failure = Error('SQLite尚未接入或原会话已失效'); ports.sqlite.mockRejectedValueOnce(failure);
  await expect(broker.request(command, input)).rejects.toBe(failure);
  expect(ports.sqlite).toHaveBeenCalledExactlyOnceWith(command, input); expect(ports.fork).not.toHaveBeenCalled();
});
it('已删配置的SQLite会话编号仍终结于原路由，同名网络请求不受影响', async () => {
  const { broker, profiles, child, reply } = fixture(); profiles.length = 0;
  await expect(broker.request('query.sessionState', { sessionId: 'sqlite:unknown' })).resolves.toBe('sqlite');
  expect(ports.fork).not.toHaveBeenCalled();
  const pending = broker.request('metadata.objects', { connectionId: 'mysql', database: 'app' }); reply(); await expect(pending).resolves.toBe('network');
  expect(child.postMessage).toHaveBeenCalledOnce(); expect(ports.sqlite).toHaveBeenCalledOnce();
});
it('SQLite准备期尚未提交任务的取消不加载冷网络引擎；热网络取消仍交给原进程', async () => {
  const { broker, child, reply } = fixture(), input = { taskId: '尚未投递的查询' };
  await broker.request('query.cancel', input); expect(ports.fork).not.toHaveBeenCalled(); expect(ports.sqlite).not.toHaveBeenCalled();
  broker.start(); const cancel = broker.request('query.cancel', input); reply(); await cancel;
  expect(child.postMessage).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ command: 'query.cancel', input }));
});
it.each(['sqlite.tablePage', 'sqlite.tableExport'])('%s对缺失或网络连接直接拒绝，不能加载或发送到网络引擎', async command => {
  const { broker } = fixture();
  for (const connectionId of ['不存在的连接', 'mysql']) await expect(broker.request(command, { connectionId })).rejects.toThrow('SQLite文件连接');
  expect(ports.fork).not.toHaveBeenCalled(); expect(ports.sqlite).not.toHaveBeenCalled();
  await expect(broker.request(command, { connectionId: 'file' })).resolves.toBe('sqlite');
  expect(ports.sqlite).toHaveBeenCalledOnce(); expect(ports.fork).not.toHaveBeenCalled();
});
it('冷网络保存SQLite不加载mysql2，热网络仍核验原ID占用并保留原错误', async () => {
  const { broker, child, reply } = fixture(), input = { id: profile.id, profile, transportChanged: true };
  await broker.request('__connections.prepareSave', input); expect(ports.fork).not.toHaveBeenCalled();
  broker.start(); const pending = broker.request('__connections.prepareSave', input);
  await vi.waitFor(() => expect(child.postMessage).toHaveBeenCalledOnce()); reply('网络原ID仍在测试中');
  await expect(pending).rejects.toThrow('网络原ID仍在测试中'); expect(child.kill).not.toHaveBeenCalled();
  expect(ports.sqlite).toHaveBeenCalledTimes(2);
});
it('SQLite退出失败时网络ACK不触发kill，重试保留准确资源后才能退出', async () => {
  const { broker, child, reply } = fixture(); broker.start(); ports.close.mockRejectedValueOnce(Error('SQLite准确句柄尚未退出'));
  const pending = broker.close(); reply(); await expect(pending).rejects.toThrow('准确句柄尚未退出'); expect(child.kill).not.toHaveBeenCalled();
  const retry = broker.close(); reply(); await retry; expect(child.kill).toHaveBeenCalledOnce(); expect(ports.close).toHaveBeenCalledTimes(2);
});
