import { utilityProcess, type UtilityProcess } from 'electron';
import { TableReadFailure } from '../shared/tableReadStatements';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import type { ConnectionProfile, TaskEvent } from '../shared/contracts';
import { SqliteRuntime } from './sqliteRuntime';
import { objectDefinitionTaskPrefix } from '../shared/objectDefinition';
import { ExcelReadTasks } from '../engine/excelReadTasks';
import type { ExcelSheetReadOptions } from '../engine/excelFiles';

type ConnectionRoute = 'sqlite' | 'network';
type OpenedConnection = { route: ConnectionRoute; pending: number; opened: boolean };

/** 数据库执行与界面生命周期分离；进程故障时拒绝所有等待请求，绝不自动重试。 */
export class EngineBroker {
  private child?: UtilityProcess;
  private stopping = false;
  private closePending?: Promise<void>;
  private pending = new Map<string, { resolve(value: unknown): void; reject(error: Error): void }>();
  private readonly sqlite: SqliteRuntime;
  private readonly workbookReads: ExcelReadTasks;
  private readonly opened = new Map<string, OpenedConnection>();
  private readonly closingConnections = new Map<string, number>();
  /** 仅对象定义使用跨方言编号；保留方言墓碑，迟到取消不能落到另一驱动。 */
  private readonly objectDefinitionRoutes = new Map<string, 'sqlite' | 'network'>();
  /** 接收任务事件和进程故障出口，不向渲染进程暴露底层消息通道。 */
  constructor(private emit: (event: TaskEvent) => void, private failed: () => void,
    private readonly profile: (id: string) => ConnectionProfile | undefined = () => undefined,
    private readonly openedChanged: (ids: string[]) => void = () => {}) {
    this.sqlite = new SqliteRuntime({ emit, resolveProfile: id => { const profile = this.profile(id); return profile?.dialect === 'sqlite' ? profile : undefined; } });
    this.workbookReads = new ExcelReadTasks(emit);
  }

  /** 归属判断只读Main已存概要，不建立连接；网络进程故障不能误清SQLite会话或任务。 */
  isSqliteConnection(id: string): boolean { return this.profile(id)?.dialect === 'sqlite' || this.sqlite.ownsConnection(id); }
  isSqliteSession(id: string): boolean { return this.sqlite.ownsSession(id); }
  isSqliteTask(id: string): boolean { return this.sqlite.ownsTask(id); }

  /** 返回本应用确认打开的连接 ID；读取目录状态时无需发起数据库请求。 */
  openedConnections(): string[] {
    return [...this.opened].filter(([, state]) => state.opened).map(([id]) => id);
  }

  private publishOpened(): void {
    try { this.openedChanged(this.openedConnections()); }
    catch { /* 窗口已销毁时，状态仍可由后续渲染进程读取，不能使数据库操作失败。 */ }
  }

  private forgetOpened(id: string): void {
    const state = this.opened.get(id);
    this.opened.delete(id);
    if (state?.opened) this.publishOpened();
  }

  private forgetOpenedRoute(route: ConnectionRoute): void {
    let changed = false;
    for (const [id, state] of this.opened) if (state.route === route) {
      this.opened.delete(id);
      changed ||= state.opened;
    }
    if (changed) this.publishOpened();
  }

  /** 同代的重复打开可以共享状态；断开、换目标或网络引擎退出后，旧响应失去发布资格。 */
  private async observeOpen(id: string, route: ConnectionRoute, command: string, input: unknown): Promise<unknown> {
    const state = this.opened.get(id) ?? { route, pending: 0, opened: false };
    this.opened.set(id, state);
    state.pending++;
    try {
      const result = await this.dispatch(command, input);
      if (this.opened.get(id) === state && !state.opened) {
        state.opened = true;
        this.publishOpened();
      }
      return result;
    } finally {
      if (--state.pending === 0 && !state.opened && this.opened.get(id) === state) this.opened.delete(id);
    }
  }

  /** 断开开始即撤销旧确认；并行的结束请求各自收尾，期间不会接受新的打开确认。 */
  private async observeClose(id: string, command: string, input: unknown): Promise<unknown> {
    this.closingConnections.set(id, (this.closingConnections.get(id) ?? 0) + 1);
    this.forgetOpened(id);
    try { return await this.dispatch(command, input); }
    finally {
      const remaining = this.closingConnections.get(id)! - 1;
      if (remaining === 0) this.closingConnections.delete(id);
      else this.closingConnections.set(id, remaining);
    }
  }

  /** 按需启动唯一数据库进程，退出时拒绝全部等待请求。 */
  start(): void {
    if (this.child) return;
    const child = utilityProcess.fork(join(__dirname, 'worker.cjs'), [], { serviceName: 'DBArk 数据库引擎', stdio: 'pipe' });
    this.child = child;
    child.stdout?.resume(); child.stderr?.resume();
    child.on('message', message => {
      if (message.type === 'task') { this.emit(message.event); return; }
      const pending = this.pending.get(message.id);
      if (!pending) return;
      this.pending.delete(message.id);
      if (message.tableReadFailure) pending.reject(new TableReadFailure(new Error(message.error), message.tableReadFailure));
      else if (message.error) pending.reject(new Error(message.error)); else pending.resolve(message.result);
    });
    child.on('exit', () => {
      if (this.child !== child) return;
      this.child = undefined;
      this.forgetOpenedRoute('network');
      for (const pending of this.pending.values()) pending.reject(new Error('数据库执行进程已退出，请重新连接；正在执行的写操作请先核对结果'));
      this.pending.clear(); if (!this.stopping) this.failed();
    });
  }

  /** 以独立编号关联响应；发送失败立即清理等待记录。 */
  request(command: string, input: unknown): Promise<any> {
    const target = input as { id?: string; connectionId?: string; profile?: ConnectionProfile; transportChanged?: boolean } | null;
    if (command === 'connections.close' && target?.id) return this.observeClose(target.id, command, input);
    if (command === '__connections.prepareSave' && target?.id && target.transportChanged) {
      return this.dispatch(command, input).then(result => { this.forgetOpened(target.id!); return result; });
    }
    const openingId = command === 'connections.open' ? target?.id : ['sessions.open', 'table.page', 'postgres.table.page', 'sqlite.tablePage'].includes(command) ? target?.connectionId : undefined;
    if (openingId && !this.closingConnections.has(openingId)) {
      const sqlite = target?.profile?.dialect === 'sqlite' || this.isSqliteConnection(openingId);
      return this.observeOpen(openingId, sqlite ? 'sqlite' : 'network', command, input);
    }
    return this.dispatch(command, input);
  }

  private dispatch(command: string, input: unknown): Promise<any> {
    const definition = input as { taskId?: unknown; connectionId?: unknown } | null;
    if (command === 'query.cancel' && typeof definition?.taskId === 'string' && definition.taskId.startsWith(objectDefinitionTaskPrefix)) {
      const route = this.objectDefinitionRoutes.get(definition.taskId);
      return route === 'sqlite' ? this.sqlite.request(command, input) : route === 'network' ? this.networkRequest(command, input) : Promise.resolve();
    }
    if (command === 'query.objectDefinition') {
      if (this.closePending || this.stopping) return Promise.reject(Error('数据库执行进程正在收尾，不能读取对象结构'));
      if (typeof definition?.taskId !== 'string' || !definition.taskId.startsWith(objectDefinitionTaskPrefix) || typeof definition.connectionId !== 'string' || !this.profile(definition.connectionId)) return Promise.reject(Error('对象结构需要已保存连接和准确任务编号'));
      if (this.objectDefinitionRoutes.has(definition.taskId) || this.objectDefinitionRoutes.size >= 8192) return Promise.reject(Error('对象结构任务编号已使用或登记已满，请关闭后重新打开客户端'));
      const route = this.isSqliteConnection(definition.connectionId) ? 'sqlite' : 'network';
      this.objectDefinitionRoutes.set(definition.taskId, route);
      return route === 'sqlite' ? this.sqlite.request(command, input) : this.networkRequest(command, input);
    }
    // 编辑能力由原SQLite账本解析目标；公共输入没有连接ID，释放也必须能越过退出屏障。
    if (command === 'sqlite.tableEdit.release' || command === 'sqlite.tableCreate.release' || command === 'sqlite.tableImport.release' || command === 'sqlite.importSource.release' || command === 'sqlite.indexes.release' || command === 'sqlite.objects.release' || command === 'sqlite.tableMaintenance.release' || command === 'sqlite.tableRename.release' || command === 'sqlite.tableRebuild.release' || command === 'sqlite.columns.release') return this.sqlite.request(command, input);
    if (this.closePending && !['search.release', 'search.dataRelease', 'search.recordsRelease', 'query.cancel', 'sessions.close', 'connections.close', 'query.sessionState', 'query.completionState'].includes(command)) return Promise.reject(Error('数据库执行进程正在收尾，不能开始新操作'));
    // 工作表目录只读取已授权的本地工作簿，SQLite 独立使用时不加载网络数据库驱动。
    if (command === 'excel.sheets') return this.workbookReads.run(command, input as ExcelSheetReadOptions & { taskId: string });
    if (command === 'query.cancel' && typeof definition?.taskId === 'string' && this.workbookReads.has(definition.taskId))
      return this.workbookReads.cancel(definition.taskId);
    // 内存记录的预检凭原检查编号路由，公开输入无需再次携带连接编号。
    if (command === 'sqlite.tableImport.inspectRecords' || command === 'sqlite.tableImport.inspectDatabase' ||
        command === 'sqlite.tableImport.previewRecords') return this.sqlite.request(command, input);
    if (command === 'sqliteDraftFiles.restore' || command === 'sqlite.tableDraft.capture' || command === 'sqlite.tableDraft.restore' || command === 'sqlite.completion' || command === 'sqlite.tableEdit.preview' || command === 'sqlite.tableEdit.apply' || command === 'sqlite.tableCreate.preview' || command === 'sqlite.tableCreate.apply' || command === 'sqlite.tableImport.inspect' || command === 'sqlite.tableImport.preview' || command === 'sqlite.tableImport.apply' || command === 'sqlite.importSource.inspect' || command === 'sqlite.indexes.inspect' || command === 'sqlite.indexes.preview' || command === 'sqlite.indexes.apply' || command === 'sqlite.objects.inspect' || command === 'sqlite.objects.preview' || command === 'sqlite.objects.apply' || command === 'sqlite.tableMaintenance.inspect' || command === 'sqlite.tableMaintenance.preview' || command === 'sqlite.tableMaintenance.apply' || command === 'sqlite.tableRename.inspect' || command === 'sqlite.tableRename.preview' || command === 'sqlite.tableRename.apply' || command === 'sqlite.tableRebuild.inspect' || command === 'sqlite.tableRebuild.preview' || command === 'sqlite.tableRebuild.apply' || command === 'sqlite.columns.inspect' || command === 'sqlite.columns.preview' || command === 'sqlite.columns.apply') return this.sqlite.request(command === 'sqliteDraftFiles.restore' ? 'sqlite.tableDraft.restore' : command, input);
    if (command === 'sqlite.compareData' || command === 'sqlite.compareNetworkData' || command === 'sqlite.compareNetworkSource' || command === 'sqlite.compareSync.batchPreview' || command === 'sqlite.compareSync.apply' ||
        command === 'sqlite.tableTransfer.postgresSnapshot') return this.sqlite.request(command, input);
    // 本地源快照由 Main 建立，数据写入只能走网络目标。
    if (command === 'mysql.dataTransfer.sqlitePreview' || command === 'mysql.dataTransfer.sqliteApply' ||
        command.startsWith('postgres.createTable.sqlite.') || command.startsWith('mysql.createTable.sqlite.')) return this.networkRequest(command, input);
    const value = input as { id?: string; connectionId?: string; sessionId?: string; taskId?: string; dialect?: string; profile?: ConnectionProfile; sourceProfile?: ConnectionProfile; targetProfile?: ConnectionProfile; source?: { connectionId?: string }; target?: { connectionId?: string } } | null;
    const sqlite = value && (value.dialect === 'sqlite' || [value.profile, value.sourceProfile, value.targetProfile].some(profile => profile?.dialect === 'sqlite')
      || value.sessionId && this.isSqliteSession(value.sessionId) || value.taskId && this.isSqliteTask(value.taskId)
      || [value.connectionId, value.id, value.source?.connectionId, value.target?.connectionId].some(id => id && this.isSqliteConnection(id)));
    if (sqlite) {
      if (command === '__connections.prepareSave') return (async () => {
        await this.sqlite.request(command, input);
        // 已启动的网络引擎也需检查原ID是否仍在测试/使用中；冷引擎不为SQLite加载mysql2。
        if (this.child) await this.networkRequest(command, input);
      })();
      return this.sqlite.request(command, input);
    }
    // SQLite专属读接口不能因目标ID错误而加载网络驱动或套用MySQL实现。
    if (command.startsWith('sqlite.')) return Promise.reject(Error('SQLite表浏览需要当前已保存的SQLite文件连接'));
    return this.networkRequest(command, input);
  }

  /** 网络消息保持原通道与冷引擎屏障；SQLite路径在上层终结，不能降级成mysql2请求。 */
  private networkRequest(command: string, input: unknown): Promise<any> {
    // 冷网络进程不可能持有任务；SQLite建会话前的取消不能为了空编号启动mysql2。
    if ((command === 'query.cancel' || command === 'postgres.table.release') && !this.child) return Promise.resolve();
    // 冷引擎没有可失效的会话、缓存或任务；保存本地配置不应为检查空状态加载驱动进程。
    // 仅认可主进程提供的同一连接身份；已有进程、退出中或仍有等待请求时继续走真实引擎屏障。
    if (command === '__connections.prepareSave' && !this.child && !this.stopping && !this.closePending && !this.pending.size) {
      const candidate = input as { id?: unknown; profile?: { id?: unknown } } | null;
      if (candidate && typeof candidate.id === 'string' && candidate.id && candidate.profile?.id === candidate.id) return Promise.resolve();
    }
    this.start();
    const id = randomUUID();
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      try { this.child!.postMessage({ id, command, input }); }
      catch (error) { this.pending.delete(id); reject(error); }
    });
  }

  /** 普通退出必须收到真实收尾成功；拒绝或超时保留引擎及隔离账本，允许用户重试。 */
  close(): Promise<void> {
    if (this.closePending) return this.closePending;
    const child = this.child;
    const work = (async () => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        // 独立引擎同时开始收尾，保留网络shutdown的原即时投递与3000ms期限。
        const network = child ? Promise.race([this.networkRequest('__shutdown', {}), new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(Error('数据库任务收尾尚未确认，已保留执行进程；请核对资源后重试退出')), 3000); })]) : Promise.resolve();
        const sqlite = this.sqlite.close().then(() => this.forgetOpenedRoute('sqlite'));
        const results = await Promise.allSettled([network, sqlite, this.workbookReads.cancelAll()]);
        const failure = results.find((result): result is PromiseRejectedResult => result.status === 'rejected');
        if (failure) throw failure.reason;
        if (child && this.child === child) { this.stopping = true; if (child.kill() === false) throw Error('数据库执行进程未能终止，请重试退出'); }
      } catch (error) { this.stopping = false; throw error; }
      finally { if (timer) clearTimeout(timer); }
    })();
    this.closePending = work;
    void work.finally(() => { if (this.closePending === work) this.closePending = undefined; }).catch(() => undefined);
    return work;
  }

  /** 仅产品明确的强制退出选择可调用；不把它当作服务器任务或资源已经终态的证明。 */
  async forceClose(): Promise<void> {
    const sqlite = Promise.all([this.sqlite.forceClose().then(() => this.forgetOpenedRoute('sqlite')), this.workbookReads.cancelAll()]).then(() => undefined);
    void sqlite.catch(() => {}); // 网络强退失败时也继续观察已启动的准确SQLite收尾，避免未处理拒绝。
    if (!this.child) { await sqlite; return; }
    this.stopping = true;
    if (this.child.kill() === false) { this.stopping = false; throw Error('强制退出未能终止数据库执行进程，请重试'); }
    await sqlite;
  }
}
