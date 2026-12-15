import { isSqliteRelatedTabId } from '../shared/sqliteRelatedTab';
import { isPostgresRelatedTabId } from '../shared/postgresRelatedTab';
import { isTablePresetTabId, tablePresetIdFromTab, tablePresetTabKinds } from '../shared/tablePresetTab';
import { assertSqliteTableRebuildFactTransition, sqliteTableRebuildFactSchema } from '../shared/sqliteTableRebuild';
import { sqliteTableRebuildFactMessage, sqliteTableRebuildTaskMessage } from '../shared/sqliteTableRebuildFact';
import { assertSqliteObjectsFactTransition, sqliteObjectsFactSchema } from '../shared/sqliteObjects';
import { sqliteObjectsFactMessage, sqliteObjectsTaskMessage } from '../shared/sqliteObjectsFact';
import { assertSqliteTableMaintenanceFactTransition, sqliteTableMaintenanceFactSchema } from '../shared/sqliteTableMaintenance';
import { sqliteTableMaintenanceFactMessage, sqliteTableMaintenanceTaskMessage } from '../shared/sqliteTableMaintenanceFact';
import { assertSqliteTableRenameFactTransition, sqliteTableRenameFactSchema } from '../shared/sqliteTableRename';
import { sqliteTableRenameFactMessage, sqliteTableRenameTaskMessage } from '../shared/sqliteTableRenameFact';
import { assertSqliteColumnsFactTransition, sqliteColumnsFactSchema } from '../shared/sqliteColumns';
import { sqliteColumnsFactMessage, sqliteColumnsTaskMessage } from '../shared/sqliteColumnsFact';
import { readSqlKeywordCase } from '../shared/sqlKeywordCase';
import { readSqlExpressionWidth } from '../shared/sqlExpressionWidth';
import { assertQueryTabPinWrite } from '../shared/queryTabPin';
import { assertObjectBrowserTabs } from '../shared/objectBrowser';
import { editorIndentationLimits, readEditorInsertSpaces, readEditorTabSize } from '../shared/editorIndentation';
import { defaultEditorWordWrap, readEditorWordWrap } from '../shared/editorWordWrap';
import { editorFontLimits, readEditorFontSize } from '../shared/editorFont';
import { zh } from './locales/zh-CN';
import { queryDuplicateZh } from './locales/queryDuplicate.zh-CN';
import { savedQueryPagesZh } from './locales/savedQueryPages.zh-CN';
import { sqliteWriteFactMessage, sqliteWriteFactSchema } from '../shared/sqliteWriteFact';
import { dataSyncReceiptSchema, dataSyncReceiptStatus, dataSyncReceiptTaskKind, dataSyncReceiptMessage } from '../shared/dataSyncReceipt';
import { dataTransferReceiptSchema, dataTransferReceiptTaskKind, dataTransferReceiptZh, dataTransferTaskStatus } from '../shared/dataTransferReceipt';
import { resultInsertReceiptSchema, resultInsertReceiptMessage, resultInsertReceiptTaskKind } from '../shared/resultInsertReceipt';
import { structureSyncReceiptSchema, structureSyncReceiptZh, structureSyncTaskKind, structureSyncTaskStatus } from '../shared/structureSyncReceipt';
import { sqliteImportWriteFactSchema, assertSqliteImportWriteFactTransition } from '../shared/sqliteTableImport';
import { sqliteImportFactMessage, sqliteImportTaskMessage } from '../shared/sqliteTableImportFact';
import { assertSqliteTableCreateFactTransition, sqliteTableCreateFactSchema, sqliteTableCreateMessages } from '../shared/sqliteTableCreate';
import { sqliteCreateFactMessage } from '../shared/sqliteTableCreateFact';
import { assertSqliteIndexesFactTransition, sqliteIndexesFactSchema } from '../shared/sqliteIndexes';
import { sqliteIndexesFactMessage, sqliteIndexesTaskMessage } from '../shared/sqliteIndexesFact';
import { sqliteTableCreateZh } from './locales/sqliteTableCreate.zh-CN';
import { create } from 'zustand';
import type { AppSettings, ConnectionProfile, TaskEvent, TaskRecord } from '../shared/contracts';
import { errorMessage, invoke, uid } from './lib';
import type { ConnectionSelection } from './connectionChanges';
import { completionServerFacts } from './completionServerFacts';
import { assertQueryFileSourceSettings, assertQueryFileSourceSql, sameQueryFileSource, type QueryFileSourceView } from '../shared/queryFileSources';
import type { QueryFileTaskState } from './queryFileTasks';
import { queryFilesZh } from './locales/queryFiles.zh-CN';
import { TabOrderRegistry, type TabOrderRef, type TabOrderMove } from './tabOrder';
import { rememberWorkspaceTab } from './recentWorkspaceTabs';
import type { OpenTabSearchOrder } from './openTabSearch';

export type WorkspaceTab = AppSettings['tabs'][number];
const defaults: AppSettings = { theme: 'dark', sidebarWidth: 260, resultLimit: 1000, pageSize: 100, dataTypeColors: false, editorFontSize: editorFontLimits.defaultSize, editorWordWrap: defaultEditorWordWrap, editorTabSize: editorIndentationLimits.defaultTabSize, editorInsertSpaces: editorIndentationLimits.defaultInsertSpaces, tabs: [] };
let busySequence = 0;
const busyOwners = new Map<string, number>();
const queryFileOpenTargets = new WeakSet<WorkspaceTab>();
let saveTimer: ReturnType<typeof setTimeout> | undefined;
const tabOrder = new TabOrderRegistry();

interface WorkspaceState {
  ready: boolean; settings: AppSettings; connections: ConnectionProfile[]; tasks: TaskRecord[];
  recentTabRefs: readonly TabOrderRef[];
  tabSearchOrder: OpenTabSearchOrder; setTabSearchOrder(order: OpenTabSearchOrder): void;
  notice?: { text: string; error: boolean }; selection?: ConnectionSelection; activeJobs: Record<string, boolean>; dirtyTabs: Record<string, boolean>; connectionVersions: Record<string, number>;
  tableLayoutDrafts: Record<string, boolean>; setTableLayoutDraft(id: string, dirty: boolean): void;
  queryFileDirty: Record<string, boolean>; setQueryFileDirty(id: string, dirty: boolean, snapshot: WorkspaceTab): void;
  queryFileTasks: Record<string, QueryFileTaskState>; setQueryFileTask(task: QueryFileTaskState): void;
  queryFileOpenings: Record<string, QueryFileOpening>;
  initialize: () => Promise<void>; setConnections: (connections: ConnectionProfile[]) => void;
  invalidateConnection: (connectionId: string) => void;
  updateSettings: (update: Partial<AppSettings>) => void; openTab: (tab: Omit<WorkspaceTab, 'id'> & { id?: string }) => void;
  updateTab: (id: string, update: Partial<WorkspaceTab>) => void; closeTab: (id: string) => void;
  tabOrderSnapshot(): readonly TabOrderRef[]; resolveTabOrder(ref: TabOrderRef): WorkspaceTab | undefined; moveTab(ref: TabOrderRef, move: TabOrderMove): boolean;
  select: (selection: WorkspaceState['selection']) => void; notify: (text: string, error?: boolean) => void;
  setBusy: (id: string, busy: boolean) => void; setDirty: (id: string, dirty: boolean) => void;
  onTask: (event: TaskEvent) => void;
}

/** 仅本次打开持有的内存身份；不会进入settings、SQLite或文件来源合同。 */
interface QueryFileOpening { readonly target: WorkspaceTab; readonly origin?: WorkspaceTab; readonly connection: ConnectionProfile; readonly version: number; }
export interface QueryFileOpenLease { current(): boolean; apply(sql: string, binding: QueryFileSourceView): boolean; dispose(removeUnchanged?: boolean): void; }

/** 精确识别曾由文件操作登记的原占位对象；弱引用不持有文档，也不凭标题或空正文推断。 */
export function wasQueryFileOpenTarget(tab: WorkspaceTab): boolean { return queryFileOpenTargets.has(tab); }

/** 统一配置提交与原持久化顺序，允许文件打开阶段与标签在同一store通知中切换。 */
function commitWorkspaceSettings(update: Partial<AppSettings>, openings = useWorkspace.getState().queryFileOpenings): void {
  const state = useWorkspace.getState(), previous = state.settings, settings = { ...previous, ...update }, queryFileDirty = { ...state.queryFileDirty };
  try { tabOrder.observe(previous.tabs); } catch { /* 旧坏状态只撤销重排权限，仍允许原设置入口修复。 */ }
  assertObjectBrowserTabs(settings);
  assertQueryTabPinWrite(settings);
  assertQueryFileSourceSettings(settings);
  // SQL或修订变化先同步标dirty，再等待摘要确认；关闭/退出不能借用上一次正文的clean缓存。
  for (const tab of settings.tabs) {
    const before = previous.tabs.find(item => item.id === tab.id);
    if (tab.fileSourceBinding && (!before || (before.sql ?? '') !== (tab.sql ?? '') || !sameQueryFileSource(before.fileSourceBinding, tab.fileSourceBinding))) queryFileDirty[tab.id] = true;
    if (!tab.fileSourceBinding) delete queryFileDirty[tab.id];
  }
  for (const id of Object.keys(queryFileDirty)) if (!settings.tabs.some(tab => tab.id === id)) delete queryFileDirty[id];
  const fileDirtyUnchanged = Object.keys(queryFileDirty).length === Object.keys(state.queryFileDirty).length && Object.keys(queryFileDirty).every(id => queryFileDirty[id] === state.queryFileDirty[id]);
  const recentTabRefs = workspaceTabHistory(settings, state.recentTabRefs);
  useWorkspace.setState({ settings, recentTabRefs, queryFileDirty: fileDirtyUnchanged ? state.queryFileDirty : queryFileDirty, queryFileOpenings: openings });
  // 标签身份立即投递；正文仍防抖，保持原settings.save通道及400毫秒合并规则。
  const identities = (value: AppSettings) => JSON.stringify(value.tabs.map(tab => [tab.id, tab.connectionId, tab.kind]));
  if (identities(previous) !== identities(settings)) { clearTimeout(saveTimer); saveTimer = undefined; void invoke('settings.save', settings).catch(error => useWorkspace.getState().notify(errorMessage(error), true)); }
  else persist(settings);
}

/** 活动页和访问记录随同一设置快照发布，坏标签组撤销历史且不阻止恢复配置。 */
function workspaceTabHistory(settings: AppSettings, previous: readonly TabOrderRef[] = []): readonly TabOrderRef[] {
  try { return rememberWorkspaceTab(previous, tabOrder.snapshot(settings.tabs), settings.activeTabId); }
  catch { return previous.length ? [] : previous; }
}

/** 新文件占位尚未创建编辑器；完整原文与来源就位后才一次解除，旧回包不能接管新文档。 */
export function beginQueryFileOpen(origin: WorkspaceTab | undefined, target: WorkspaceTab, ownsView: () => boolean): QueryFileOpenLease {
  const initial = useWorkspace.getState(), connection = initial.connections.find(item => item.id === target.connectionId);
  if (!ownsView() || !connection || origin && (initial.settings.tabs.find(item => item.id === origin.id) !== origin || target.connectionId !== origin.connectionId) || initial.settings.tabs.some(item => item.id === target.id) || initial.queryFileOpenings[target.id] || target.kind !== 'query' || target.sql !== '' || target.sourceBinding || target.fileSourceBinding) throw Error(queryFilesZh.changed);
  const opening: QueryFileOpening = Object.freeze({ target, origin, connection, version: initial.connectionVersions[target.connectionId] ?? 0 });
  const activeTabId = initial.settings.activeTabId;
  // 完成后仍可识别迟到的原占位props；完整新标签是另一个对象，不继承此标记。
  queryFileOpenTargets.add(target);
  let valid = true, pristine = true, settled = false;
  const context = (tab: WorkspaceTab) => JSON.stringify([tab.database ?? null, tab.databaseContext ?? null]);
  /** 观察每次实际通知，正文/标题可继续变化；来源、连接或目标离开后永久失效，防止ABA。 */
  const inspect = (state: WorkspaceState): boolean => {
    if (state.queryFileOpenings[target.id] !== opening || state.settings.tabs.find(item => item.id === target.id) !== target || state.dirtyTabs[target.id]) pristine = false;
    const current = origin && state.settings.tabs.find(item => item.id === origin.id);
    const originCurrent = origin ? !!current && current.kind === 'query' && current.connectionId === origin.connectionId && current.sourceBinding === origin.sourceBinding && sameQueryFileSource(current.fileSourceBinding, origin.fileSourceBinding) && context(current) === context(origin)
      : state.settings.activeTabId === activeTabId;
    if (!pristine || !ownsView() || !originCurrent || state.connections.find(item => item.id === connection.id) !== connection || (state.connectionVersions[connection.id] ?? 0) !== opening.version) valid = false;
    return valid && !settled;
  };
  const off = useWorkspace.subscribe(state => { inspect(state); });
  try { commitWorkspaceSettings({ tabs: [...initial.settings.tabs, target] }, { ...initial.queryFileOpenings, [target.id]: opening }); }
  catch (reason) { settled = true; off(); const state = useWorkspace.getState(); if (state.queryFileOpenings[target.id] === opening) { const next = { ...state.queryFileOpenings }; delete next[target.id]; useWorkspace.setState({ queryFileOpenings: next }); } throw reason; }
  return {
    /** 每次读取复核并保留失效墓碑；恢复同值不能重新领取原权限。 */
    current: () => inspect(useWorkspace.getState()),
    /** 消费一次原文回包；正文、来源和首次模型阶段必须同一次提交。 */
    apply(sql, binding) {
      if (!inspect(useWorkspace.getState())) return false;
      assertQueryFileSourceSql(sql);
      const state = useWorkspace.getState(), openings = { ...state.queryFileOpenings }; delete openings[target.id];
      const loaded = { ...target, sql, title: binding.name, fileSourceBinding: binding.ref };
      assertQueryFileSourceSettings({ tabs: [loaded] });
      settled = true; off();
      commitWorkspaceSettings({ tabs: state.settings.tabs.map(item => item === target ? loaded : item), activeTabId: target.id }, openings);
      return true;
    },
    /** 仅解除本owner阶段，且只有从未改变的目标才保留删除资格。 */
    dispose(removeUnchanged = false) {
      inspect(useWorkspace.getState());
      // 来源失效仍可移除本操作从未改变的空占位；目标曾离开/改动则永久失去删除权。
      const remove = removeUnchanged && pristine && !settled; settled = true; off();
      const state = useWorkspace.getState(); if (state.queryFileOpenings[target.id] !== opening) return;
      const openings = { ...state.queryFileOpenings }; delete openings[target.id];
      if (remove) {
        const index = state.settings.tabs.indexOf(target), tabs = state.settings.tabs.filter(item => item !== target);
        commitWorkspaceSettings({ tabs, activeTabId: state.settings.activeTabId === target.id ? tabs[Math.max(0, index - 1)]?.id : state.settings.activeTabId }, openings);
      } else useWorkspace.setState({ queryFileOpenings: openings });
    }
  };
}

/** 合并连续编辑再保存，避免 SQL 输入每个字符都触发磁盘写入。 */
function persist(settings: AppSettings) {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => void invoke('settings.save', settings).catch(error => useWorkspace.getState().notify(errorMessage(error), true)), 400);
}

export interface WorkspaceBusyLease { owns(): boolean; release(): boolean; }
/** 标签作业采用内存世代；新占用使旧释放失效，布尔持久布局不增加字段。 */
export function acquireWorkspaceBusy(id: string): WorkspaceBusyLease {
  if (useWorkspace.getState().activeJobs[id]) throw Error('标签已有活动作业，未取得作业占用');
  useWorkspace.getState().setBusy(id, true);
  const owner = busyOwners.get(id); let active = true;
  const owns = () => active && busyOwners.get(id) === owner && useWorkspace.getState().activeJobs[id] === true;
  return { owns, release() { const current = owns(); active = false; if (current) useWorkspace.getState().setBusy(id, false); return current; } };
}

/** 退出握手先取消防抖写入，再保存当前快照；错误必须传回调用方，不重试也不吞掉。 */
export async function flushSettings(): Promise<void> {
  clearTimeout(saveTimer);
  saveTimer = undefined;
  await invoke('settings.save', useWorkspace.getState().settings);
}

/** 一次发布整批查询标签和焦点；超过工作区容量时不打开任何一个。 */
export function openQueryTabBatch(drafts: readonly Omit<WorkspaceTab, 'id'>[]): void {
  if (!drafts.length) return;
  const workspace = useWorkspace.getState(), original = workspace.settings.tabs;
  if (original.length + drafts.length > 100) throw Error(queryDuplicateZh.batchCapacity);
  const tabs = drafts.map(draft => ({ ...draft, id: uid() }));
  workspace.updateSettings({ tabs: [...original, ...tabs], activeTabId: tabs[0].id });
}

/** 标签发布后才记录打开顺序，记录写盘失败时提示用户并保留已经打开的标签。 */
export function rememberOpenedSavedQueries(ids: string[], request = invoke): void {
  void request('queries.rememberOpened', { ids }).catch(() => useWorkspace.getState().notify(savedQueryPagesZh.rememberOpenFailed, true));
}

/** 按查询库来源编号匹配，允许标签改名、编辑正文或切换当前默认库。 */
function matchesOpenedSavedQuery(tab: WorkspaceTab, queryId: string, connectionId: string): boolean {
  return tab.kind === 'query' && !tab.fileSourceBinding && tab.sourceBinding?.id === queryId &&
    (!connectionId || tab.connectionId === connectionId);
}

export function findOpenedSavedQuery(queryId: string, connectionId: string, tabs: readonly WorkspaceTab[],
  recentTabs: readonly TabOrderRef[], connections: readonly ConnectionProfile[]): WorkspaceTab | undefined {
  const candidates = tabs.filter(tab => matchesOpenedSavedQuery(tab, queryId, connectionId) &&
    connections.some(profile => profile.id === tab.connectionId));
  for (const ref of recentTabs) {
    const candidate = candidates.find(tab => tab.id === ref.id);
    if (candidate) return candidate;
  }
  return candidates[0];
}

/** 等待对话框清理后重新核对原令牌及连接。不会因候选变化而改选其它标签。 */
export function captureOpenedSavedQuery(queryId: string, opened: WorkspaceTab): () => void {
  const state = useWorkspace.getState();
  const ref = state.tabOrderSnapshot().find(ref => ref.id === opened.id);
  const profile = state.connections.find(connection => connection.id === opened.connectionId);
  if (!ref || !profile || state.resolveTabOrder(ref) !== opened ||
      !matchesOpenedSavedQuery(opened, queryId, profile.id)) throw Error(savedQueryPagesZh.openExistingStale);
  const version = state.connectionVersions[profile.id];
  return () => {
    const workspace = useWorkspace.getState(), live = workspace.resolveTabOrder(ref);
    if (!live || !matchesOpenedSavedQuery(live, queryId, profile.id) || !workspace.connections.includes(profile) ||
        workspace.connectionVersions[profile.id] !== version) throw Error(savedQueryPagesZh.openExistingStale);
    workspace.updateSettings({ activeTabId: live.id });
  };
}

/** 批量打开等待期间监视原连接配置与版本，变化后即使切回也不能发布旧草稿。 */
export function watchQueryBatchConnections(ids: readonly string[]) {
  const initial = useWorkspace.getState();
  const profiles = new Map(ids.map(id => [id, initial.connections.find(profile => profile.id === id)]));
  if ([...profiles.values()].some(profile => !profile)) throw Error('请为每条查询选择有效连接');
  let valid = true;
  const current = () => {
    const state = useWorkspace.getState();
    for (const [id, profile] of profiles) {
      if (state.connections.find(value => value.id === id) !== profile || state.connectionVersions[id] !== initial.connectionVersions[id]) valid = false;
    }
    return valid;
  };
  const dispose = useWorkspace.subscribe(current);
  return { current, dispose };
}

/** 界面状态仅保存连接概要和工作区配置，数据库密码不进入全局界面存储。 */
export const useWorkspace = create<WorkspaceState>((set, get) => ({
  ready: false, settings: defaults, recentTabRefs: [], connections: [], tasks: [], activeJobs: {}, dirtyTabs: {}, connectionVersions: {}, tableLayoutDrafts: {}, queryFileDirty: {}, queryFileTasks: {}, queryFileOpenings: {},
  // 搜索排序仅记在本次工作台中，不跟随配置写盘或覆盖条带顺序。
  tabSearchOrder: 'strip', setTabSearchOrder: order => set({ tabSearchOrder: order }),
  /** 文件任务保留进度合同与取消状态，不保存SQL或路径；终态由真实文件结果推进。 */
  setQueryFileTask: task => set(state => {
    const previous = state.tasks.find(item => item.id === task.taskId), record: TaskRecord = { id: task.taskId, kind: queryFilesZh.taskTitle, status: task.status, progress: task.progress, message: task.message, startedAt: previous?.startedAt ?? task.startedAt };
    const tasks = [record, ...state.tasks.filter(item => item.id !== task.taskId)].slice(0, 200), queryFileTasks = { ...state.queryFileTasks, [task.taskId]: task };
    for (const id of Object.keys(queryFileTasks)) if (!tasks.some(item => item.id === id) && !queryFileTasks[id].running) delete queryFileTasks[id];
    return { tasks, queryFileTasks };
  }),
  /** 文件正文dirty与事务dirty独立，未知摘要也保持dirty；该缓存不持久化。 */
  setQueryFileDirty: (id, dirty, snapshot) => {
    const current = get().settings.tabs.find(tab => tab.id === id);
    if (!current || (current.sql ?? '') !== (snapshot.sql ?? '') || !sameQueryFileSource(current.fileSourceBinding, snapshot.fileSourceBinding)) return;
    set(state => ({ queryFileDirty: { ...state.queryFileDirty, [id]: dirty } }));
  },
  /** 并行恢复本地配置、连接概要和任务记录；加载失败仍保留可显示错误的工作台。 */
  initialize: async () => {
    try {
      const [settings, connections, tasks] = await Promise.all([invoke('settings.get', {}), invoke('connections.list', {}), invoke('tasks.list', {})]);
      tabOrder.reset();
      set({ settings: { ...defaults, ...settings, editorFontSize: readEditorFontSize(settings.editorFontSize), editorWordWrap: readEditorWordWrap(settings.editorWordWrap), editorTabSize: readEditorTabSize(settings.editorTabSize), editorInsertSpaces: readEditorInsertSpaces(settings.editorInsertSpaces), ...(Object.hasOwn(settings, 'sqlKeywordCase') ? { sqlKeywordCase: readSqlKeywordCase(settings.sqlKeywordCase) } : {}), ...(Object.hasOwn(settings, 'sqlExpressionWidth') ? { sqlExpressionWidth: readSqlExpressionWidth(settings.sqlExpressionWidth) } : {}) }, recentTabRefs: workspaceTabHistory(settings), connections, tasks, ready: true });
    } catch (error) { set({ ready: true }); get().notify(errorMessage(error), true); }
  },
  /** 连接编辑成功后整体替换概要列表，不缓存表单中的明文秘密。 */
  setConnections: connections => {const ids=new Set(connections.map(connection=>connection.id));for(const previous of get().connections)if(!ids.has(previous.id))completionServerFacts.clear(previous.id);set({ connections });},
  /** 连接目标保存变更后只清理其对象树和数据库选择，不动其它连接、查询标签、任务或事务标记。 */
  invalidateConnection: connectionId => {completionServerFacts.clear(connectionId);set(state => ({
    connectionVersions: { ...state.connectionVersions, [connectionId]: (state.connectionVersions[connectionId] ?? 0) + 1 },
    selection: state.selection?.connectionId === connectionId ? { connectionId } : state.selection
  }));},
  /** 合并并立即展示配置修改，由持久化层合并连续写盘请求。 */
  updateSettings: update => commitWorkspaceSettings(update),
  /** 表页与每库对象目录各自复用；SQL查询始终保持独立标签和会话。 */
  openTab: candidate => {
    const current = get().settings;
    const presetKind = tablePresetTabKinds.find(kind => isTablePresetTabId(kind, candidate.id));
    const presetId = presetKind && tablePresetIdFromTab(presetKind, candidate.id);
    const existing = candidate.kind === 'table' ? current.tabs.find(tab => !isSqliteRelatedTabId(candidate.id) && !isSqliteRelatedTabId(tab.id) &&
      !isPostgresRelatedTabId(candidate.id) && !isPostgresRelatedTabId(tab.id) &&
      tab.kind === 'table' && tab.connectionId === candidate.connectionId && tab.database === candidate.database && tab.table === candidate.table &&
      (presetKind ? !!presetId && tablePresetIdFromTab(presetKind, tab.id) === presetId :
        !tablePresetTabKinds.some(kind => isTablePresetTabId(kind, tab.id))))
      : candidate.kind === 'objects' ? current.tabs.find(tab => tab.kind === 'objects' && tab.connectionId === candidate.connectionId && tab.database === candidate.database) : undefined;
    if (existing && candidate.kind === 'objects') { get().updateTab(existing.id, { objectCategory: candidate.objectCategory }); get().updateSettings({ activeTabId: existing.id }); return; }
    if (existing) { get().updateSettings({ activeTabId: existing.id }); return; }
    const tab = { ...candidate, id: candidate.id ?? uid() };
    get().updateSettings({ tabs: [...current.tabs, tab], activeTabId: tab.id });
  },
  /** 按标签标识更新查询正文或标签属性，并把草稿纳入布局恢复状态。 */
  updateTab: (id, update) => {
    const current = get().settings.tabs; try { tabOrder.observe(current); } catch { /* 泛设置仍能修复坏状态，但不能继承旧重排权限。 */ }
    const releases: Array<() => void> = [];
    const tabs = current.map(tab => { if (tab.id !== id) return tab; const next = { ...tab, ...update }; try { releases.push(tabOrder.continueUpdate(tab, next)); } catch { /* 换绑或无效目标不继承文档令牌。 */ } return next; });
    try { commitWorkspaceSettings({ tabs }); } finally { for (const release of releases) release(); }
  },
  /** 只投影内存身份，旧事件提交时仍须重新解析同一个live标签对象。 */
  tabOrderSnapshot: () => tabOrder.snapshot(get().settings.tabs),
  resolveTabOrder: ref => tabOrder.resolve(ref, get().settings.tabs),
  /** 顺序变化沿原400毫秒/标签身份持久化通道，绝不携带旧settings或改变活动标签。 */
  moveTab: (ref, move) => { const tabs = tabOrder.move(ref, move, get().settings.tabs); if (!tabs) return false; commitWorkspaceSettings({ tabs }); return true; },
  /** 调用方完成任务和草稿确认后删除标签，当前标签关闭时激活邻近标签。 */
  closeTab: id => {
    const settings = get().settings; const index = settings.tabs.findIndex(tab => tab.id === id); const tabs = settings.tabs.filter(tab => tab.id !== id);
    get().updateSettings({ tabs, activeTabId: settings.activeTabId === id ? tabs[Math.max(0, index - 1)]?.id : settings.activeTabId });
    get().setDirty(id, false);
  },
  /** 记录对象树当前上下文，供新建查询等操作使用。 */
  select: selection => set({ selection }),
  /** 成功与错误共用通知入口，错误通知由用户手动关闭。 */
  notify: (text, error = false) => set({ notice: { text, error } }),
  /** 标记标签是否有活动操作，防止运行期间关闭其会话。 */
  setBusy: (id, busy) => { if (busy) busyOwners.set(id, ++busySequence); else busyOwners.delete(id); set(state => ({ activeJobs: { ...state.activeJobs, [id]: busy } })); },
  /** 标记未提交数据或事务，供标签关闭及应用退出确认使用。 */
  setDirty: (id, dirty) => set(state => ({ dirtyTabs: { ...state.dirtyTabs, [id]: dirty } })),
  /** 列布局草稿独立于数据写入状态；重命名关闭旧标签前也必须检查隐藏页。 */
  setTableLayoutDraft: (id, dirty) => set(state => ({ tableLayoutDrafts: { ...state.tableLayoutDrafts, [id]: dirty } })),
  /** 仅保留任务概要，不把查询数据批次复制进全局任务历史。 */
  onTask: event => set(state => {
    // 已终态的文件任务不被迟到事件复活或改写；原RPC仍可通过专用收尾发布真实事实。
    if (state.queryFileTasks[event.taskId]?.running === false) return {};
    const previous = state.tasks.find(task => task.id === event.taskId);
    const receivedSyncReceipt = event.dataSyncReceipt && dataSyncReceiptSchema.safeParse(event.dataSyncReceipt);
    const syncReceipt = receivedSyncReceipt?.success ? receivedSyncReceipt.data : undefined;
    if (previous?.dataSyncReceipt && (!syncReceipt || previous.dataSyncReceipt.outcome !== 'pending' && previous.dataSyncReceipt.outcome !== syncReceipt.outcome)) return {};
    const parsedTransfer = event.dataTransferReceipt && dataTransferReceiptSchema.safeParse(event.dataTransferReceipt);
    const transferReceipt = parsedTransfer?.success ? parsedTransfer.data : undefined;
    if (previous?.dataTransferReceipt && (!transferReceipt || previous.dataTransferReceipt.outcome !== 'pending' && previous.dataTransferReceipt.outcome !== transferReceipt.outcome)) return {};
    const parsedInsert = event.resultInsertReceipt && resultInsertReceiptSchema.safeParse(event.resultInsertReceipt);
    const insertReceipt = parsedInsert?.success ? parsedInsert.data : undefined;
    if (previous?.resultInsertReceipt && (!insertReceipt ||
      previous.resultInsertReceipt.outcome === 'committed' && insertReceipt.outcome !== 'committed')) return {};
    const parsedStructureSync = event.structureSyncReceipt && structureSyncReceiptSchema.safeParse(event.structureSyncReceipt);
    const structureSyncReceipt = parsedStructureSync?.success ? parsedStructureSync.data : undefined;
    if (previous?.structureSyncReceipt && (!structureSyncReceipt ||
        previous.structureSyncReceipt.outcome !== 'pending' && previous.structureSyncReceipt.outcome !== structureSyncReceipt.outcome)) return {};
    const rebuildKind = event.sqliteTableRebuildOperation ? `sqlite.tableRebuild.${event.sqliteTableRebuildOperation}` : undefined;
    if (rebuildKind && (event.sqliteObjectsOperation || event.sqliteTableMaintenanceOperation || event.sqliteTableRenameOperation || event.sqliteColumnsOperation || event.sqliteIndexesOperation || event.sqliteImportOperation || event.sqliteCreateOperation)) return {};
    if (rebuildKind && previous && previous.kind !== rebuildKind && previous.kind !== zh.workspace.text001) return {};
    const objectsKind = event.sqliteObjectsOperation ? `sqlite.objects.${event.sqliteObjectsOperation}` : undefined;
    if (objectsKind && (event.sqliteTableMaintenanceOperation || event.sqliteTableRenameOperation || event.sqliteColumnsOperation || event.sqliteIndexesOperation || event.sqliteImportOperation || event.sqliteCreateOperation)) return {};
    if (objectsKind && previous && previous.kind !== objectsKind && previous.kind !== zh.workspace.text001) return {};
    const maintenanceKind = event.sqliteTableMaintenanceOperation ? `sqlite.tableMaintenance.${event.sqliteTableMaintenanceOperation}` : undefined;
    if (maintenanceKind && (event.sqliteObjectsOperation || event.sqliteTableRenameOperation || event.sqliteColumnsOperation || event.sqliteIndexesOperation || event.sqliteImportOperation || event.sqliteCreateOperation)) return {};
    if (maintenanceKind && previous && previous.kind !== maintenanceKind && previous.kind !== zh.workspace.text001) return {};
    const renameKind = event.sqliteTableRenameOperation ? `sqlite.tableRename.${event.sqliteTableRenameOperation}` : undefined;
    if (renameKind && (event.sqliteObjectsOperation || event.sqliteTableMaintenanceOperation || event.sqliteColumnsOperation || event.sqliteIndexesOperation || event.sqliteImportOperation || event.sqliteCreateOperation)) return {};
    if (renameKind && previous && previous.kind !== renameKind && previous.kind !== zh.workspace.text001) return {};
    const columnsKind = event.sqliteColumnsOperation ? `sqlite.columns.${event.sqliteColumnsOperation}` : undefined;
    if (columnsKind && (event.sqliteObjectsOperation || event.sqliteTableMaintenanceOperation || event.sqliteTableRenameOperation || event.sqliteIndexesOperation || event.sqliteImportOperation || event.sqliteCreateOperation)) return {};
    if (columnsKind && previous && previous.kind !== columnsKind && previous.kind !== zh.workspace.text001) return {};
    const indexesKind = event.sqliteIndexesOperation ? `sqlite.indexes.${event.sqliteIndexesOperation}` : undefined;
    if (indexesKind && previous && previous.kind !== indexesKind && previous.kind !== zh.workspace.text001) return {};
    const importKind = event.sqliteImportOperation === 'source' ? 'sqlite.importSource.inspect' : event.sqliteImportOperation ? `sqlite.tableImport.${event.sqliteImportOperation}` : undefined;
    if (importKind && previous && previous.kind !== importKind && previous.kind !== zh.workspace.text001) return {};
    const createKind = event.sqliteCreateOperation === 'apply' ? 'sqlite.tableCreate.apply' : event.sqliteCreateOperation === 'preview' ? 'sqlite.tableCreate.preview' : undefined;
    // Main固定类别不能让同一个任务编号从预览换成写入，也不能接管其它已知种类。
    if (createKind && previous && previous.kind !== createKind && previous.kind !== zh.workspace.text001) return {};
    let task: TaskRecord = { id: event.taskId, kind: previous?.kind ?? (event.queryFileSource ? queryFilesZh.taskTitle : zh.workspace.text001), startedAt: previous?.startedAt ?? new Date().toISOString(), ...previous, status: event.status, progress: event.progress, message: event.queryFileSource ? queryFilesZh.taskPhases[event.queryFileSource.phase] : event.message };
    if (createKind) task.kind = createKind;
    if (importKind) task.kind = importKind;
    if (indexesKind) task.kind = indexesKind;
    if (objectsKind) task.kind = objectsKind;
    if (maintenanceKind) task.kind = maintenanceKind;
    if (renameKind) task.kind = renameKind;
    if (columnsKind) task.kind = columnsKind;
    if (rebuildKind) task.kind = rebuildKind;
    const objectsTask = task.kind.startsWith('sqlite.objects.');
    if (objectsTask) {
      const previousFact = task.kind === 'sqlite.objects.apply' ? previous?.sqliteObjects : undefined;
      task = { id: task.id, kind: task.kind, startedAt: task.startedAt, status: task.status, progress: task.progress, ...(task.finishedAt === undefined ? {} : { finishedAt: task.finishedAt }), ...(previousFact ? { sqliteObjects: previousFact } : {}), message: '' };
      if (task.kind === 'sqlite.objects.apply' && event.sqliteObjects) {
        const parsed = sqliteObjectsFactSchema.safeParse(event.sqliteObjects);
        try { if (!parsed.success) throw Error('SQLite对象定义事实无效'); if (previousFact) assertSqliteObjectsFactTransition(previousFact, parsed.data); task.sqliteObjects = parsed.data; }
        catch { if (previous) return {}; task.status = 'failed'; task.progress = 0; }
      }
      const fact = task.sqliteObjects;
      task.message = fact ? sqliteObjectsFactMessage(fact) : sqliteObjectsTaskMessage(task.kind, task.status);
      if (fact?.commitAcknowledged) { task.status = 'completed'; task.progress = 100; }
      else if (fact?.rollbackAcknowledged) task.status = previous?.status === 'cancelled' || event.status === 'cancelled' ? 'cancelled' : 'failed';
      else if (task.kind === 'sqlite.objects.apply' && (fact?.phase === 'unknown' || task.status === 'completed')) { task.status = 'failed'; task.progress = Math.min(task.progress, 99); }
    }
    const maintenanceTask = task.kind.startsWith('sqlite.tableMaintenance.');
    if (maintenanceTask) {
      const previousFact = task.kind === 'sqlite.tableMaintenance.apply' ? previous?.sqliteTableMaintenance : undefined;
      task = { id: task.id, kind: task.kind, startedAt: task.startedAt, status: task.status, progress: task.progress, ...(task.finishedAt === undefined ? {} : { finishedAt: task.finishedAt }), ...(previousFact ? { sqliteTableMaintenance: previousFact } : {}), message: '' };
      if (task.kind === 'sqlite.tableMaintenance.apply' && event.sqliteTableMaintenance) {
        const parsed = sqliteTableMaintenanceFactSchema.safeParse(event.sqliteTableMaintenance);
        try { if (!parsed.success) throw Error('SQLite表维护事实无效'); if (previousFact) assertSqliteTableMaintenanceFactTransition(previousFact, parsed.data); task.sqliteTableMaintenance = parsed.data; }
        catch { if (previous) return {}; task.status = 'failed'; task.progress = 0; }
      }
      const fact = task.sqliteTableMaintenance;
      task.message = fact ? sqliteTableMaintenanceFactMessage(fact) : sqliteTableMaintenanceTaskMessage(task.kind, task.status);
      if (fact?.commitAcknowledged) { task.status = 'completed'; task.progress = 100; }
      else if (fact?.rollbackAcknowledged) task.status = previous?.status === 'cancelled' || event.status === 'cancelled' ? 'cancelled' : 'failed';
      else if (task.kind === 'sqlite.tableMaintenance.apply' && (fact?.phase === 'unknown' || task.status === 'completed')) { task.status = 'failed'; task.progress = Math.min(task.progress, 99); }
    }
    const renameTask = task.kind.startsWith('sqlite.tableRename.');
    if (renameTask) {
      const previousFact = task.kind === 'sqlite.tableRename.apply' ? previous?.sqliteTableRename : undefined;
      task = { id: task.id, kind: task.kind, startedAt: task.startedAt, status: task.status, progress: task.progress, ...(task.finishedAt === undefined ? {} : { finishedAt: task.finishedAt }), ...(previousFact ? { sqliteTableRename: previousFact } : {}), message: '' };
      if (task.kind === 'sqlite.tableRename.apply' && event.sqliteTableRename) {
        const parsed = sqliteTableRenameFactSchema.safeParse(event.sqliteTableRename);
        try { if (!parsed.success) throw Error('SQLite表重命名事实无效'); if (previousFact) assertSqliteTableRenameFactTransition(previousFact, parsed.data); task.sqliteTableRename = parsed.data; }
        catch { if (previous) return {}; task.status = 'failed'; task.progress = 0; }
      }
      const fact = task.sqliteTableRename;
      task.message = fact ? sqliteTableRenameFactMessage(fact) : sqliteTableRenameTaskMessage(task.kind, task.status);
      if (fact?.commitAcknowledged) { task.status = 'completed'; task.progress = 100; }
      else if (fact?.rollbackAcknowledged) task.status = previous?.status === 'cancelled' || event.status === 'cancelled' ? 'cancelled' : 'failed';
      else if (task.kind === 'sqlite.tableRename.apply' && (fact?.phase === 'unknown' || task.status === 'completed')) { task.status = 'failed'; task.progress = Math.min(task.progress, 99); }
    }
    const rebuildTask = task.kind.startsWith('sqlite.tableRebuild.');
    if (rebuildTask) {
      const previousFact = task.kind === 'sqlite.tableRebuild.apply' ? previous?.sqliteTableRebuild : undefined;
      task = { id: task.id, kind: task.kind, startedAt: task.startedAt, status: task.status, progress: task.progress, ...(task.finishedAt === undefined ? {} : { finishedAt: task.finishedAt }), ...(previousFact ? { sqliteTableRebuild: previousFact } : {}), message: '' };
      if (task.kind === 'sqlite.tableRebuild.apply' && event.sqliteTableRebuild) {
        const parsed = sqliteTableRebuildFactSchema.safeParse(event.sqliteTableRebuild);
        try { if (!parsed.success) throw Error('SQLite表重建事实无效'); if (previousFact) assertSqliteTableRebuildFactTransition(previousFact, parsed.data); task.sqliteTableRebuild = parsed.data; }
        catch { if (previous) return {}; task.status = 'failed'; task.progress = 0; }
      }
      const fact = task.sqliteTableRebuild;
      task.message = fact ? sqliteTableRebuildFactMessage(fact) : sqliteTableRebuildTaskMessage(task.kind, task.status);
      if (fact?.commitAcknowledged) { task.status = 'completed'; task.progress = 100; }
      else if (fact?.rollbackAcknowledged) task.status = previous?.status === 'cancelled' || event.status === 'cancelled' ? 'cancelled' : 'failed';
      else if (task.kind === 'sqlite.tableRebuild.apply' && (fact?.phase === 'unknown' || task.status === 'completed')) { task.status = 'failed'; task.progress = Math.min(task.progress, 99); }
    }
    const columnsTask = task.kind.startsWith('sqlite.columns.');
    if (columnsTask) {
      const previousFact = task.kind === 'sqlite.columns.apply' ? previous?.sqliteColumns : undefined;
      task = { id: task.id, kind: task.kind, startedAt: task.startedAt, status: task.status, progress: task.progress, ...(task.finishedAt === undefined ? {} : { finishedAt: task.finishedAt }), ...(previousFact ? { sqliteColumns: previousFact } : {}), message: '' };
      if (task.kind === 'sqlite.columns.apply' && event.sqliteColumns) {
        const parsed = sqliteColumnsFactSchema.safeParse(event.sqliteColumns);
        try { if (!parsed.success) throw Error('SQLite字段事实无效'); if (previousFact) assertSqliteColumnsFactTransition(previousFact, parsed.data); task.sqliteColumns = parsed.data; }
        catch { if (previous) return {}; task.status = 'failed'; task.progress = 0; }
      }
      const fact = task.sqliteColumns;
      task.message = fact ? sqliteColumnsFactMessage(fact) : sqliteColumnsTaskMessage(task.kind, task.status);
      if (fact?.commitAcknowledged) { task.status = 'completed'; task.progress = 100; }
      else if (fact?.rollbackAcknowledged) task.status = previous?.status === 'cancelled' || event.status === 'cancelled' ? 'cancelled' : 'failed';
      else if (task.kind === 'sqlite.columns.apply' && (fact?.phase === 'unknown' || task.status === 'completed')) { task.status = 'failed'; task.progress = Math.min(task.progress, 99); }
    }
    const indexesTask = task.kind.startsWith('sqlite.indexes.');
    if (indexesTask) {
      const previousFact = task.kind === 'sqlite.indexes.apply' ? previous?.sqliteIndexes : undefined;
      task = { id: task.id, kind: task.kind, startedAt: task.startedAt, status: task.status, progress: task.progress, ...(task.finishedAt === undefined ? {} : { finishedAt: task.finishedAt }), ...(previousFact ? { sqliteIndexes: previousFact } : {}), message: '' };
      if (task.kind === 'sqlite.indexes.apply' && event.sqliteIndexes) {
        const parsed = sqliteIndexesFactSchema.safeParse(event.sqliteIndexes);
        try { if (!parsed.success) throw Error('SQLite索引事实无效'); if (previousFact) assertSqliteIndexesFactTransition(previousFact, parsed.data); task.sqliteIndexes = parsed.data; }
        catch { if (previous) return {}; task.status = 'failed'; task.progress = 0; }
      }
      const fact = task.sqliteIndexes;
      task.message = fact ? sqliteIndexesFactMessage(fact) : sqliteIndexesTaskMessage(task.kind, task.status);
      if (fact?.commitAcknowledged) { task.status = 'completed'; task.progress = 100; }
      else if (fact?.rollbackAcknowledged) task.status = previous?.status === 'cancelled' || event.status === 'cancelled' ? 'cancelled' : 'failed';
      else if (task.kind === 'sqlite.indexes.apply' && (fact?.phase === 'unknown' || task.status === 'completed')) { task.status = 'failed'; task.progress = Math.min(task.progress, 99); }
    }
    const sourceTask = task.kind === 'sqlite.importSource.inspect';
    // 来源检查只保最小只读概要，不能借进度附加写ACK、原错误或复活文件能力。
    if (sourceTask) task = { id: task.id, kind: task.kind, startedAt: task.startedAt, status: task.status, progress: task.progress, ...(task.finishedAt === undefined ? {} : { finishedAt: task.finishedAt }), message: sqliteImportTaskMessage(task.kind, task.status) };
    if (task.kind.startsWith('sqlite.tableImport.')) {
      if (task.kind === 'sqlite.tableImport.apply' && event.sqliteWrite) {
        const parsed = sqliteImportWriteFactSchema.safeParse(event.sqliteWrite);
        try {
          if (!parsed.success) throw Error('SQLite导入事实无效');
          if (previous?.sqliteWrite) assertSqliteImportWriteFactTransition(previous.sqliteWrite, parsed.data);
          task.sqliteWrite = parsed.data;
        } catch { if (previous) return {}; task.status = 'failed'; task.progress = 0; }
      }
      task.message = task.sqliteWrite ? sqliteImportFactMessage(task.sqliteWrite) : sqliteImportTaskMessage(task.kind, task.status);
      if (task.sqliteWrite?.commitAcknowledged) { task.status = 'completed'; task.progress = 100; }
      else if (task.sqliteWrite?.rollbackAcknowledged) task.status = previous?.status === 'cancelled' || event.status === 'cancelled' ? 'cancelled' : 'failed';
      else if (task.kind === 'sqlite.tableImport.apply' && (task.sqliteWrite?.phase === 'unknown' || task.status === 'completed')) { task.status = 'failed'; task.progress = Math.min(task.progress, 99); }
    }
    if (!rebuildTask && !sourceTask && !indexesTask && !columnsTask && !renameTask && !maintenanceTask && !objectsTask && event.sqliteCreate && (createKind === 'sqlite.tableCreate.apply' || previous?.kind === 'sqlite.tableCreate.apply')) {
      const parsed = sqliteTableCreateFactSchema.safeParse(event.sqliteCreate);
      try {
        if (!parsed.success) throw Error('SQLite建表回执无效');
        if (previous?.sqliteCreate) assertSqliteTableCreateFactTransition(previous.sqliteCreate, parsed.data);
        task.sqliteCreate = parsed.data;
      } catch {
        // 错误身份、计数倒退或坏回执的整个事件都不能改写原任务状态及已确认事实。
        if (previous) return {};
        task.status = 'failed'; task.progress = 0;
      }
    }
    if (task.kind === 'sqlite.tableCreate.preview') task.message = sqliteTableCreateZh.previewTaskMessages[task.status];
    if (task.kind === 'sqlite.tableCreate.apply') {
      const fact = task.sqliteCreate;
      task.message = fact ? sqliteCreateFactMessage(fact) : task.status === 'running' ? sqliteTableCreateMessages.running : sqliteTableCreateMessages.unknown;
      if (fact?.commitAcknowledged) { task.status = 'completed'; task.progress = 100; }
      else if (fact?.rollbackAcknowledged) task.status = previous?.status === 'cancelled' || event.status === 'cancelled' ? 'cancelled' : 'failed';
      else if (fact?.phase === 'unknown' || task.status === 'completed') { task.status = 'failed'; task.progress = Math.min(task.progress, 99); }
    }
    if (event.sqliteWrite && !rebuildTask && !sourceTask && !indexesTask && !columnsTask && !renameTask && !maintenanceTask && !objectsTask && !task.kind.startsWith('sqlite.tableCreate.') && !task.kind.startsWith('sqlite.tableImport.')) {
      const fact = sqliteWriteFactSchema.safeParse(event.sqliteWrite);
      if (fact.success && (!previous?.sqliteWrite?.commitAcknowledged || fact.data.operationId === previous.sqliteWrite.operationId && fact.data.commitAcknowledged)) { task.sqliteWrite = fact.data; task.kind = 'sqlite.tableEdit.apply'; }
    }
    if (task.sqliteWrite?.commitAcknowledged) { task.status = 'completed'; task.progress = 100; task.message = task.kind === 'sqlite.tableImport.apply' ? sqliteImportFactMessage(task.sqliteWrite) : sqliteWriteFactMessage(task.sqliteWrite); }
    if (syncReceipt) {
      task.dataSyncReceipt = syncReceipt;
      task.kind = dataSyncReceiptTaskKind(syncReceipt);
      task.status = dataSyncReceiptStatus(syncReceipt);
      task.progress = syncReceipt.outcome === 'committed' ? 100 : 0;
      task.message = dataSyncReceiptMessage(syncReceipt);
    }
    if (transferReceipt) {
      task.dataTransferReceipt = transferReceipt;
      task.kind = dataTransferReceiptTaskKind(transferReceipt);
      task.status = dataTransferTaskStatus(transferReceipt, event.status);
      task.message = dataTransferReceiptZh[transferReceipt.outcome];
    }
    if (insertReceipt) {
      task.kind = resultInsertReceiptTaskKind(insertReceipt);
      task.resultInsertReceipt = insertReceipt;
      task.message = resultInsertReceiptMessage(insertReceipt);
    }
    if (structureSyncReceipt) {
      task.structureSyncReceipt = structureSyncReceipt;
      task.kind = structureSyncTaskKind(structureSyncReceipt);
      task.status = structureSyncTaskStatus(structureSyncReceipt, event.status);
      task.message = structureSyncReceiptZh[structureSyncReceipt.outcome];
    }
    const value = rebuildTask || sourceTask || indexesTask || columnsTask || renameTask || maintenanceTask || objectsTask ? undefined : event.queryFileSource, queryFileTasks = { ...state.queryFileTasks };
    // 未持有本窗口操作租约的文件事件也明确分类，但不能借普通SQL取消命令获取取消权。
    if (value) queryFileTasks[event.taskId] = { taskId: event.taskId, tabId: value.tabId, operation: value.operation, phase: value.phase, bytesProcessed: value.bytesProcessed, ...(value.totalBytes === undefined ? {} : { totalBytes: value.totalBytes }), wrote: value.wrote, cancellable: false, running: event.status === 'running', committed: value.wrote !== 'no' || ['replacing', 'verifying', 'recording'].includes(value.phase), cancelState: 'denied', status: event.status, progress: event.progress, message: task.message, startedAt: task.startedAt };
    return { tasks: [task, ...state.tasks.filter(item => item.id !== event.taskId)].slice(0, 200), queryFileTasks };
  })
}));

// 包括直接setState在内的每次真实通知都记录删除/换绑ABA；异常仅撤销重排权限，不影响其它store订阅。
useWorkspace.subscribe(state => { try { tabOrder.observe(state.settings.tabs); } catch { /* registry已清空旧令牌，下一次snapshot会报告整组错误。 */ } });

/** 主进程的退出握手负责保存；卸载时只清理定时器，禁止向已关闭的配置库再次写入。无DOM运行时不注册窗口监听。 */
if (typeof window !== 'undefined') window.addEventListener('beforeunload', () => { clearTimeout(saveTimer); saveTimer = undefined; });
