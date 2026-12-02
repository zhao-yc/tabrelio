import { assertSqliteStorageTypes, sqliteLastPagePosition, sqliteTableBrowseLimits, sqliteTablePageSchema, type SqliteTableColumn, type SqliteTableFilter, type SqliteTablePage, type SqliteTablePageInput } from '../shared/sqliteTableBrowse';
import { validateResultExportData } from '../shared/resultExport';
import { resultExportData } from './resultExport';
import { sqliteTableBrowseZh as text } from './locales/sqliteTableBrowse.zh-CN';
import type { ReceiveTableReadFailure } from '../shared/tableReadStatements';

export type SqliteTableQuery = Pick<SqliteTablePageInput, 'limit' | 'mode' | 'filters' | 'sort'>;
export interface SqliteFilterDraft { id: string; column: string; operator: SqliteTableFilter['operator']; kind: NonNullable<SqliteTableFilter['value']>['kind']; value: string; secondValue?: string; values?: string[]; selectedValues?: import('../shared/sqliteTableBrowse').SqliteFilterSelection[]; enabled?: boolean; }
export interface SqliteSortDraft { id: string; column: string; direction: 'asc' | 'desc'; }
export interface SqliteTableScope { tab: unknown; profile: unknown; connectionId: string; database?: string; table?: string; version: number; schemaRevision?: number; present: boolean; active: boolean; sqlite: boolean; editing?: boolean; relation?: import('../shared/sqliteTableBrowse').SqliteTableRelation; }
interface BusyLease { owns(): boolean; release(): boolean; }
export interface SqliteTableView { busy: boolean; stopping: boolean; error: string; page?: SqliteTablePage; columns: SqliteTableColumn[]; }
interface Ports { scope(): SqliteTableScope; acquire(): BusyLease; read(input: SqliteTablePageInput, receiveFailure?: ReceiveTableReadFailure): Promise<SqliteTablePage>; received?(page: SqliteTablePage): void; receiveFailure?: ReceiveTableReadFailure; release?(snapshotId: string): Promise<unknown>; cancel(taskId: string): Promise<unknown>; id(): string; changed(view: SqliteTableView): void; subscribe(changed: () => void): () => void; }
interface Operation { generation: number; scope: SqliteTableScope; input: SqliteTablePageInput; done: Promise<void>; finish(): void; cancelled: boolean; sent: boolean; terminal: boolean; acquiring: boolean; lease?: BusyLease; cancel?: Promise<void>; }
/** 从已校验的持久方案恢复条件草稿，保留原始类型、原文及启停标记。 */
export function sqliteFilterDrafts(filters: readonly SqliteTableFilter[], id: () => string): SqliteFilterDraft[] {
  return filters.map(filter => ({ id: id(), column: filter.column, operator: filter.operator,
    kind: filter.value?.kind ?? filter.values?.[0].kind ?? 'text', value: filter.value?.value ?? filter.values?.[0].value ?? '',
    ...(filter.enabled === undefined ? {} : { enabled: filter.enabled }),
    ...(filter.secondValue ? { secondValue: filter.secondValue.value } : {}),
    ...(filter.values ? { values: filter.values.map(value => value.value) } : {}),
    ...(filter.selectedValues ? { selectedValues: filter.selectedValues.map(value => ({ ...value })) } : {}),
  }));
}
/** 条件编辑只生成严格合同，NULL 不带值；不猜测列亲和性，也不执行 SQL。 */
export function sqliteTableDraft(scope: Pick<SqliteTableScope, 'connectionId' | 'database' | 'table'>, limit: number, mode: 'and' | 'or', filters: readonly SqliteFilterDraft[], sort: readonly SqliteSortDraft[], schema = sqliteTablePageSchema): SqliteTableQuery {
  const input = schema.parse({ ...scope, taskId: 'sqlite-form-validation', offset: 0, limit, mode,
    filters: filters.map(filter => ({ column: filter.column, operator: filter.operator, ...(filter.enabled === undefined ? {} : { enabled: filter.enabled }), ...(['oneOf', 'notOneOf'].includes(filter.operator) ? { selectedValues: filter.selectedValues } : ['in', 'notIn'].includes(filter.operator) ? { values: (filter.values ?? [filter.value]).map(value => ({ kind: filter.kind, value })) } : ['isNull', 'notNull'].includes(filter.operator) ? {} : { value: { kind: filter.kind, value: filter.value } }), ...(['between', 'notBetween'].includes(filter.operator) ? { secondValue: { kind: filter.kind, value: filter.secondValue ?? '' } } : {}) })), sort: sort.map(({ column, direction }) => ({ column, direction })) });
  return { limit: input.limit, mode: input.mode, filters: input.filters, sort: input.sort };
}

/** 比较实际查询设置，忽略表单行编号和默认启用标记；暂时无效的输入仍是未应用草稿。 */
export function sqliteTableDraftChanged(applied: SqliteTableQuery, scope: Parameters<typeof sqliteTableDraft>[0], limit: number, mode: SqliteTableQuery['mode'], filters: readonly SqliteFilterDraft[], sort: readonly SqliteSortDraft[]): boolean {
  if (limit !== applied.limit || mode !== applied.mode || filters.length !== applied.filters.length || sort.length !== applied.sort.length) return true;
  try {
    const draft = sqliteTableDraft(scope, limit, mode, filters, sort);
    const filterKey = (filter: SqliteTableFilter) => JSON.stringify({ ...filter, enabled: filter.enabled !== false });
    return draft.filters.some((filter, index) => filterKey(filter) !== filterKey(applied.filters[index]))
      || draft.sort.some((rule, index) => rule.column !== applied.sort[index].column || rule.direction !== applied.sort[index].direction);
  } catch { return true; }
}
/** 回包必须对应准确目标与窗口，原值按导出合同检查，不能把错页或超限行交给网格。 */
export function assertSqliteTablePage(page: SqliteTablePage, input: SqliteTablePageInput): void {
  if (typeof page?.schemaKey !== 'string' || !/^[a-f0-9]{64}$/.test(page.schemaKey) || page.columns?.some(column => column.generated !== undefined && typeof column.generated !== 'boolean')) throw Error(text.invalidPage);
  if (!page || page.target?.connectionId !== input.connectionId || page.target.database !== input.database || page.target.table !== input.table || !['table', 'view'].includes(page.target.kind) || page.limit !== input.limit || typeof page.hasMore !== 'boolean' || !Array.isArray(page.columns) || page.columns.length > sqliteTableBrowseLimits.columns || !page.result || !Array.isArray(page.result.columns) || page.columns.length !== page.result.columns.length || page.result.rows.length > input.limit || page.columns.some((column, index) => typeof column.name !== 'string' || typeof column.declaredType !== 'string' || page.result.columns[index]?.name !== column.name)) throw Error(text.invalidPage);
  if (input.lastPage) {
    if (typeof page.matchingRows !== 'string' || page.hasMore) throw Error(text.invalidPage);
    const last = sqliteLastPagePosition(page.matchingRows, input.limit);
    if (page.offset !== last.offset || page.result.rows.length !== last.rows) throw Error(text.invalidPage);
  } else if (page.offset !== input.offset || page.matchingRows !== undefined) throw Error(text.invalidPage);
  if (JSON.stringify(page.relation) !== JSON.stringify(input.relation)) throw Error(text.invalidPage);
  validateResultExportData(resultExportData(page.result));
  assertSqliteStorageTypes(page);
  if (page.rowIds !== undefined) {
    if (page.insertCopy !== true || page.target.kind !== 'table' || !Array.isArray(page.rowIds) || page.rowIds.length !== page.result.rows.length)
      throw Error(text.invalidPage);
    for (const id of page.rowIds) {
      if (typeof id !== 'string' || !/^(?:0|-?[1-9]\d{0,18})$/.test(id) || BigInt(id) < -9223372036854775808n || BigInt(id) > 9223372036854775807n)
        throw Error(text.invalidPage);
    }
  }
  if (page.insertCopy !== undefined && (page.insertCopy !== true || page.target.kind !== 'table' || !page.storageTypes)) throw Error(text.invalidPage);
  if (page.primaryKey !== undefined) {
    if (page.insertCopy !== true || !Array.isArray(page.primaryKey) || !page.primaryKey.length ||
        page.primaryKey.length > page.columns.length) throw Error(text.invalidPage);
    const names = new Set<string>();
    for (const key of page.primaryKey) {
      if (!key || names.has(key.name) || !page.columns.some(column => column.name === key.name && !column.generated) ||
          !['BINARY', 'NOCASE', 'RTRIM'].includes(key.collation)) throw Error(text.invalidPage);
      names.add(key.name);
    }
  }
}
/** 请求串行持有准确 busy 租约；替换先取消旧 task 并等原 Promise 终态，绝不借取消响应猜读取已结束。 */
export class SqliteTableBrowser {
  private generation = 0; private wanted?: number; private operation?: Operation; private pageScope?: SqliteTableScope; private disposed = true; private unsubscribe?: () => void;
  private unadopted?: SqliteTablePage; private readonly released = new WeakSet<SqliteTablePage>(); private readonly adopted = new WeakSet<SqliteTablePage>();
  private readonly retained = new Map<SqliteTablePage, { scope: SqliteTableScope; valid: boolean }>();
  private view: SqliteTableView = { busy: false, stopping: false, error: '', columns: [] };
  constructor(private readonly ports: Ports) {}
  /** 严格模式恢复只重新订阅；旧请求仍保持已取消墓碑，不能重新获得交付权。 */
  activate(): void { this.disposed = false; this.unsubscribe?.(); this.unsubscribe = this.ports.subscribe(() => this.observe()); }
  /** 对象身份和修订同时验证，不能用相同名称复活旧目标。 */
  private same(scope: SqliteTableScope): boolean { const now = this.ports.scope(); return !this.disposed && now.present && now.active && now.sqlite && now.database === 'main' && now.table === scope.table && now.connectionId === scope.connectionId && now.tab === scope.tab && now.profile === scope.profile && now.version === scope.version && now.schemaRevision === scope.schemaRevision && now.relation === scope.relation; }
  /** busy 按真实在途操作和等待意图投影，不依赖 React 上一帧。 */
  private emit(patch: Partial<SqliteTableView> = {}): void { this.view = { ...this.view, ...patch, busy: !!this.operation || this.wanted !== undefined }; if (!this.disposed) this.ports.changed(this.view); }
  /** 只允许当前准确页用于复制与导出；别的作业接管后原读取不能释放其占用。 */
  pageCurrent(page: SqliteTablePage): boolean { return this.view.page === page && !!this.pageScope && this.same(this.pageScope) && !this.view.busy; }
  /** 编辑器构造成功后同步接管准确当前页；接管前任何失活/替换均由浏览器收尾。 */
  adopt(page: SqliteTablePage): boolean { if (this.unadopted !== page || !this.pageCurrent(page) || page.edit?.kind !== 'editable' || this.adopted.has(page) || this.released.has(page)) return false; this.unadopted = undefined; this.adopted.add(page); this.retained.set(page, { scope: this.pageScope!, valid: true }); return true; }
  /** 只接纳Main完整核验后返回的新恢复页；仍须正常adopt交接，不把文件本身当编辑能力。 */
  publishRestored(page: SqliteTablePage): boolean {
    const scope = this.ports.scope();
    if (!scope.table || !this.same(scope) || this.view.busy || page.edit?.kind !== 'editable' || this.adopted.has(page) || this.released.has(page)) return false;
    assertSqliteTablePage(page, { connectionId: scope.connectionId, database: 'main', table: scope.table, taskId: 'sqlite-draft-restored', offset: 0, limit: page.limit, filters: [], sort: [], mode: 'and', editing: true, ...(scope.relation ? { relation: scope.relation } : {}) });
    this.releaseUnadopted(); this.unadopted = page; this.pageScope = scope; this.emit({ page, columns: page.columns, error: '' }); return true;
  }
  /** 完整恢复组先全量核验再一次交接；各组快照都属于本浏览器，原页号只作本地分组。 */
  publishRestoredBatch(pages: readonly SqliteTablePage[]): boolean {
    const scope = this.ports.scope();
    if (!scope.table || !this.same(scope) || this.view.busy || !pages.length || pages.length > 16) return false;
    const ids = new Set<string>(), offsets = new Set<number>();
    for (const page of pages) {
      if (page.edit?.kind !== 'editable' || this.adopted.has(page) || this.released.has(page) || ids.has(page.edit.snapshotId) || offsets.has(page.offset)) return false;
      assertSqliteTablePage(page, { connectionId: scope.connectionId, database: 'main', table: scope.table, taskId: 'sqlite-draft-restored', offset: page.offset, limit: page.limit, filters: [], sort: [], mode: 'and', editing: true, ...(scope.relation ? { relation: scope.relation } : {}) });
      if (page.limit !== pages[0].limit || page.schemaKey !== pages[0].schemaKey) return false;
      ids.add(page.edit.snapshotId); offsets.add(page.offset);
    }
    this.releaseUnadopted();
    for (const page of pages) { this.adopted.add(page); this.retained.set(page, { scope, valid: true }); }
    this.pageScope = scope; this.emit({ page: pages[0], columns: pages[0].columns, error: '' }); return true;
  }
  /** 只恢复由本浏览器交接过且仍属原目标的页；不重新读取，也不重新签发快照。 */
  restore(page: SqliteTablePage, preserveError = false): boolean {
    this.observe(); const retained = this.retained.get(page);
    if (!retained?.valid || this.view.busy || !this.same(retained.scope)) return false;
    this.releaseUnadopted(); this.pageScope = retained.scope;
    this.emit({ page, columns: page.columns, error: preserveError ? this.view.error : '' }); return true;
  }
  /** Editor才拥有snapshot释放；这里只移除缓存展示票据，避免浏览器长期持有已放弃原页。 */
  forget(page: SqliteTablePage): void { this.retained.delete(page); }
  /** 只释放仍由浏览器持有的页面，构造失败或旧 effect 不能撤销已交接的草稿。 */
  releaseUnadopted(page = this.unadopted): void { if (page && this.unadopted === page) { this.unadopted = undefined; this.releaseSnapshot(page); } }
  /** 迟到及未交接页都只释放一次准确 snapshot；没有编辑能力的只读页不发送释放请求。 */
  private releaseSnapshot(page: SqliteTablePage): void {
    if (page.edit?.kind !== 'editable' || this.released.has(page) || this.adopted.has(page)) return;
    this.released.add(page);
    const report = (reason: unknown) => { if (!this.disposed) this.emit({ error: String(reason instanceof Error ? reason.message : reason) }); };
    try { void this.ports.release?.(page.edit.snapshotId).catch(report); } catch (reason) { report(reason); }
  }
  /** store 的同步通知留下永久失效墓碑，连接/标签 ABA 不会复活旧回包。 */
  observe(): void {
    const now = this.ports.scope();
    for (const retained of this.retained.values()) { const old = retained.scope; if (!now.present || !now.sqlite || now.tab !== old.tab || now.profile !== old.profile || now.version !== old.version || now.schemaRevision !== old.schemaRevision || now.connectionId !== old.connectionId || now.database !== old.database || now.table !== old.table || now.relation !== old.relation) retained.valid = false; }
    const operation = this.operation;
    if (operation && (!this.same(operation.scope) || !operation.acquiring && !operation.terminal && operation.lease && !operation.lease.owns())) { this.wanted = undefined; this.generation++; void this.cancelOperation(operation); }
    if (this.pageScope && !this.same(this.pageScope)) { this.releaseUnadopted(); this.pageScope = undefined; this.emit({ page: undefined, columns: [] }); }
  }
  /** 取消仅投递准确原任务，取消失败仍保留原 Promise 的终态屏障。 */
  private async cancelOperation(operation: Operation): Promise<void> {
    // 标签切换后的渲染会重复观察原读取。停止状态只发布一次，避免触发同步重渲染循环。
    if (!operation.cancelled) {
      operation.cancelled = true;
      this.emit({ stopping: !operation.terminal });
    }
    if (!operation.sent || operation.terminal) return;
    operation.cancel ??= this.ports.cancel(operation.input.taskId).then(() => undefined, reason => { if (!this.disposed && this.operation === operation) this.emit({ error: String(reason instanceof Error ? reason.message : reason) }); });
    await operation.cancel;
  }
  /** 停止不清理其他查询会话或事务，只撤销本表原读取的交付权。 */
  async stop(): Promise<void> { this.generation++; this.wanted = undefined; const operation = this.operation; if (operation) { await this.cancelOperation(operation); await operation.done; } this.emit({ stopping: false }); }
  /** 配置先验证，准确旧任务真正结束后才取得下一次占用；读取成功后才发布当前页。 */
  async load(query: SqliteTableQuery, offset: number | 'last', acceptPage?: (page: SqliteTablePage) => void): Promise<void> {
    // 捕获各字段的本次值和引用；port 即使复用可变概要对象，也不能同时改写捕获侧。
    const scope = { ...this.ports.scope() };
    if (this.disposed || !scope.present || !scope.active || !scope.sqlite) return;
    let input: SqliteTablePageInput;
    try { input = sqliteTablePageSchema.parse({ connectionId: scope.connectionId, database: scope.database, table: scope.table, taskId: this.ports.id(), ...(offset === 'last' ? { offset: 0, lastPage: true } : { offset }), ...query, ...(this.ports.received || this.ports.receiveFailure ? { includeReadStatements: true } : {}), ...(scope.relation ? { relation: scope.relation } : {}), ...(scope.editing ? { editing: true } : {}) }); }
    catch (reason) { this.emit({ error: scope.database !== 'main' ? text.unsupported : String(reason instanceof Error ? reason.message : reason) }); return; }
    const generation = ++this.generation; this.wanted = generation; this.releaseUnadopted(); this.pageScope = undefined; this.emit({ page: undefined, error: '' });
    const previous = this.operation;
    if (previous) { await this.cancelOperation(previous); await previous.done; }
    if (generation !== this.generation || !this.same(scope)) { if (this.wanted === generation) this.wanted = undefined; this.emit(); return; }
    let finish!: () => void; const done = new Promise<void>(resolve => { finish = resolve; });
    const operation: Operation = { generation, scope, input, done, finish, cancelled: false, sent: false, terminal: false, acquiring: true }; this.operation = operation;
    try {
      operation.lease = this.ports.acquire(); operation.acquiring = false;
      if (operation.cancelled || generation !== this.generation || !this.same(scope) || !operation.lease.owns()) return;
      this.emit({ stopping: false }); operation.sent = true;
      const readCurrent = () => !operation.cancelled && generation === this.generation && this.same(scope) && operation.lease!.owns();
      const page = await (this.ports.receiveFailure ? this.ports.read(input, statements => {
        if (readCurrent()) this.ports.receiveFailure?.(statements);
      }) : this.ports.read(input));
      operation.terminal = true;
      if (readCurrent()) {
        try { assertSqliteTablePage(page, input); acceptPage?.(page); } catch (reason) { this.releaseSnapshot(page); throw reason; }
        this.pageScope = scope; if (page.edit?.kind === 'editable') this.unadopted = page;
        this.ports.received?.(page);
        this.emit({ page, columns: page.columns, error: '' });
      } else this.releaseSnapshot(page);
    } catch (reason) { if (!operation.cancelled && generation === this.generation && this.same(scope)) this.emit({ error: String(reason instanceof Error ? reason.message : reason) }); }
    finally {
      operation.terminal = true; operation.acquiring = false;
      if (this.operation === operation) this.operation = undefined;
      operation.lease?.release(); if (this.wanted === generation) this.wanted = undefined;
      this.emit({ stopping: false, ...(operation.cancelled && this.wanted === undefined && !this.view.error ? { error: text.cancelled } : {}) }); finish();
    }
  }
  /** 卸载只取消准确旧任务；busy 等真实终态再按原租约释放，不同步清他人的作业。 */
  dispose(): void { this.disposed = true; this.retained.clear(); this.unsubscribe?.(); this.unsubscribe = undefined; this.generation++; this.wanted = undefined; this.releaseUnadopted(); this.pageScope = undefined; const operation = this.operation; if (operation) void this.cancelOperation(operation); }
}
