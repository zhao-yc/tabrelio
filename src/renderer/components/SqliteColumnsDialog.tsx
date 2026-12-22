import { sqliteNetworkStructureZh as networkText } from '../locales/sqliteNetworkStructure.zh-CN';
import type { SqliteColumnRenameAction } from '../../shared/sqliteColumns';
import { useDesignerFieldFind } from './DesignerFieldFind';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { findStructureElement, useStructureElementFocus } from '../structureElementFocus';
import { tableElementsZh } from '../locales/tableElements.zh-CN';
import type { TaskEvent } from '../../shared/contracts';
import type { SqliteTableCreateDefault } from '../../shared/sqliteTableCreate';
import { sqliteColumnsFactMessage } from '../../shared/sqliteColumnsFact';
import { sqliteColumnsActionsSchema, sqliteColumnsInspectSchema, sqliteColumnsInspectionSchema, sqliteColumnsPreviewOutputSchema, sqliteColumnsOutcomeSchema, sqliteColumnsFactSchema, assertSqliteColumnsFactTransition, sqliteColumnsLimits, type SqliteColumnsTarget, type SqliteColumnsAction, type SqliteColumnsInspectInput, type SqliteColumnsInspectOutput, type SqliteColumnsPreviewInput, type SqliteColumnsPreviewOutput, type SqliteColumnsApplyInput, type SqliteColumnsOutcome, type SqliteColumnsReleaseInput, type SqliteColumnsFact } from '../../shared/sqliteColumns';
import { acquireWorkspaceBusy, useWorkspace, type WorkspaceBusyLease } from '../store';
import { errorMessage, invoke, uid } from '../lib';
import { sqliteColumnsZh as text } from '../locales/sqliteColumns.zh-CN';
import { ErrorBox, Field, Modal, Spinner, UsageHelp } from './ui';
import '../sqliteColumns.css';

export interface SqliteColumnsServices {
  inspect(input: SqliteColumnsInspectInput): Promise<SqliteColumnsInspectOutput>;
  preview(input: SqliteColumnsPreviewInput): Promise<SqliteColumnsPreviewOutput>;
  apply(input: SqliteColumnsApplyInput): Promise<SqliteColumnsOutcome>;
  release(input: SqliteColumnsReleaseInput): Promise<void>; cancel(taskId: string): Promise<unknown>;
  subscribe(listener: (event: TaskEvent) => void): () => void;
}
export const sqliteColumnsServices: SqliteColumnsServices = {
  inspect: input => invoke('sqlite.columns.inspect', input), preview: input => invoke('sqlite.columns.preview', input), apply: input => invoke('sqlite.columns.apply', input), release: input => invoke('sqlite.columns.release', input), cancel: taskId => invoke('query.cancel', { taskId }), subscribe: listener => window.dbark.onTask(listener),
};
interface Props { focusName?: string; rename?: boolean; target: SqliteColumnsTarget; targetVersion: number; services?: SqliteColumnsServices;
  comparisonRenames?: SqliteColumnRenameAction[];
  initialAdditions?: Extract<SqliteColumnsAction, { kind: 'add' }>[]; beforeWriteCheck?(taskId: string): Promise<void>;
  onClose(): void; onDirtyChange?(dirty: boolean): void; onApplied?(outcome: SqliteColumnsOutcome, version: number): void; onExecutionUncertain?(): void; }
type Group = { id: string; label: string; actions: SqliteColumnsAction[] };
type Editor = { id: string; action: SqliteColumnsAction };
type PlannedColumn = Pick<SqliteColumnsInspectOutput['columns'][number], 'name' | 'notNull' | 'primaryKey' | 'hidden'>;
type Draft = { catalogue?: SqliteColumnsInspectOutput; groups: Group[]; editor?: Editor; preview?: SqliteColumnsPreviewOutput; confirmation: string; outcome?: SqliteColumnsOutcome; fact?: SqliteColumnsFact; locked: boolean };
type Operation = { kind: 'inspect' | 'preview' | 'apply'; id: string; draft: Draft; lifetime: object; expectedStatements?: number; lease?: WorkspaceBusyLease; acquiring: boolean; sent: boolean; cancelled: boolean; commitBoundary: boolean; resultReceived?: boolean; fact?: SqliteColumnsFact; promise?: Promise<void>; cancel?: Promise<void>; committed?: SqliteColumnsOutcome; uncertain?: boolean };
const fold = (name: string) => name.replace(/[A-Z]/g, value => value.toLowerCase());
/** 原目录→本地整组草稿→真实SQL预览→单次事务提交，始终保留DDL与ACK的独立事实。 */
export function SqliteColumnsDialog({ target, targetVersion, focusName, rename = false, initialAdditions, comparisonRenames, beforeWriteCheck, onClose, onDirtyChange, onApplied, onExecutionUncertain, services = sqliteColumnsServices }: Props) {
  const fixed = useRef({ target: Object.freeze({ ...target }), inputTarget: target, version: targetVersion, profile: useWorkspace.getState().connections.find(value => value.id === target.connectionId), services, onClose, onDirtyChange, onApplied, onExecutionUncertain, beforeWriteCheck, key: 'sqlite-columns:' + uid() }).current;
  const pendingAdditions = useRef(initialAdditions);
  // 跨库改名成功后要回填原配对。固定整批动作，避免在预览页改动已选名称或重读时丢失改名。
  const comparisonActions = useRef(comparisonRenames?.length ? [...(initialAdditions ?? []), ...comparisonRenames] : undefined).current;
  const [confirmedRename, setConfirmedRename] = useState('');
  const [draft, setDraft] = useState<Draft>({ groups: [], confirmation: '', locked: false }), live = useRef(draft); live.current = draft;
  const [busy, setBusy] = useState(false), [closing, setClosing] = useState(false), [discard, setDiscard] = useState(false), [reread, setReread] = useState(false), [error, setError] = useState(''), [message, setMessage] = useState(''), [progress, setProgress] = useState<TaskEvent>(), [timeRevision, tick] = useState(0);
  const lifetime = useRef<object | null>(null), invalid = useRef(false), closed = useRef(false), operation = useRef<Operation | undefined>(undefined), consumed = useRef(new Set<string>()), sourceEpoch = useRef(0);
  const propsNow = useRef({ target, targetVersion, services }); propsNow.current = { target, targetVersion, services };
  const observed = useRef({ target, targetKey: JSON.stringify([target.connectionId, target.database, target.table]), targetVersion, services, profile: fixed.profile, version: targetVersion });
  const catalogues = useRef(new Set<string>()), previews = useRef(new Set<string>()), releasing = useRef(new Map<string, Promise<void>>());
  const ticket = {}, rendered = useRef<object | undefined>(undefined);
  const sameTarget = (value: SqliteColumnsTarget) => value.connectionId === fixed.target.connectionId && value.database === fixed.target.database && value.table === fixed.target.table;
  /** 同步订阅留下永久墓碑；profile、版本、props引用或内容ABA都不能重新授权。 */
  function current(): boolean {
    const now = useWorkspace.getState(), profile = now.connections.find(value => value.id === fixed.target.connectionId), version = now.connectionVersions[fixed.target.connectionId] ?? 0, props = propsNow.current, before = observed.current, targetKey = JSON.stringify([props.target.connectionId, props.target.database, props.target.table]);
    if (before.target !== props.target || before.targetKey !== targetKey || before.targetVersion !== props.targetVersion || before.services !== props.services || before.profile !== profile || before.version !== version) { observed.current = { ...props, targetKey, profile, version }; sourceEpoch.current++; }
    if (props.target !== fixed.inputTarget || !sameTarget(props.target) || props.targetVersion !== fixed.version || props.services !== fixed.services || profile !== fixed.profile || version !== fixed.version || fixed.profile?.dialect !== 'sqlite' || fixed.target.database !== 'main') invalid.current = true;
    const op = operation.current; if (op?.lease && !op.acquiring && !op.lease.owns()) invalid.current = true;
    return !!lifetime.current && !closed.current && !invalid.current;
  }
  const local = () => !!lifetime.current && rendered.current === ticket && live.current === draft && !closed.current;
  const editable = () => local() && current() && !operation.current && !closing && !draft.locked;
  const catalogueUsable = () => !!draft.catalogue && Date.parse(draft.catalogue.expiresAt) > Date.now();
  function report(reason: unknown): void { if (lifetime.current) setError(errorMessage(reason)); else useWorkspace.getState().notify(errorMessage(reason), true); }
  function replace(value: Draft): void { live.current = value; fixed.onDirtyChange?.(!value.outcome?.fact.commitAcknowledged && (!!value.editor || !!value.groups.length || value.locked)); setDraft(value); }
  /** 准确cap在release成功前保留责任；并发/迟到收尾共用同一Promise。 */
  async function releaseOne(kind: 'catalogueId' | 'previewId', id: string): Promise<void> { const key = kind + ':' + id; let pending = releasing.current.get(key); if (!pending) { pending = Promise.resolve().then(() => fixed.services.release({ [kind]: id })).then(() => { (kind === 'catalogueId' ? catalogues.current : previews.current).delete(id); }); releasing.current.set(key, pending); } try { await pending; } finally { if (releasing.current.get(key) === pending) releasing.current.delete(key); } }
  async function releaseAll(): Promise<void> { for (const id of [...previews.current]) await releaseOne('previewId', id); for (const id of [...catalogues.current]) await releaseOne('catalogueId', id); }
  function revokePreview(): void { if (draft.preview) void releaseOne('previewId', draft.preview.previewId).catch(report); }
  function change(value: Partial<Draft>): void { if (!editable() || !catalogueUsable()) return; replace({ ...draft, ...value, preview: undefined, confirmation: '', outcome: undefined, fact: undefined }); revokePreview(); setError(''); setMessage(''); }
  function begin(kind: Operation['kind'], pending = draft): Operation | undefined {
    if (!editable()) return; const op: Operation = { kind, id: uid(), draft: pending, lifetime: lifetime.current!, ...(kind === 'apply' ? { expectedStatements: pending.preview?.sql.length } : {}), acquiring: true, sent: false, cancelled: false, commitBoundary: false }; operation.current = op;
    try { op.lease = acquireWorkspaceBusy(fixed.key); op.acquiring = false; if (!current()) throw Error(text.invalid); if (pending !== draft) replace(pending); setBusy(true); setError(''); setMessage(''); setProgress(undefined); return op; } catch (reason) { operation.current = undefined; op.lease?.release(); report(reason); }
  }
  const accepts = (op: Operation) => operation.current === op && lifetime.current === op.lifetime && live.current === op.draft && current() && !op.cancelled;
  /** 复核网络来源时仍允许取消，读取失败不属于已发送的 SQLite 写入。 */
  async function verifySource(op: Operation): Promise<boolean> {
    if (!accepts(op)) return false;
    op.sent = true;
    try { await fixed.beforeWriteCheck?.(op.id); }
    finally { op.sent = false; }
    return accepts(op);
  }
  /** COMMIT单向边界同步关闭所有旧stop、关闭和卸载的取消路径。 */
  function stop(op = operation.current): void { if (!op || operation.current !== op || op.cancelled || op.resultReceived || op.commitBoundary || op.fact?.commitAcknowledged || op.fact?.rollbackAcknowledged) return; op.cancelled = true; if (op.sent) op.cancel = Promise.resolve().then(() => fixed.services.cancel(op.id)).then(() => undefined).catch(report); if (lifetime.current) setMessage(text.cancelling); }
  /** 仅原请求已结束且Main强事实已通过原目标/计数/转换时兜底；错误回包本身不能提供ACK。 */
  function reconcileAcknowledged(op: Operation): boolean {
    if (op.kind !== 'apply' || !op.resultReceived) return false;
    const parsed = sqliteColumnsFactSchema.safeParse(op.fact);
    if (!parsed.success || !sameTarget(parsed.data.target) || parsed.data.requestedStatements !== op.expectedStatements || !parsed.data.commitAcknowledged && !parsed.data.rollbackAcknowledged) return false;
    const fact = parsed.data, existing = live.current.outcome;
    const result = op.committed ?? (existing && JSON.stringify(existing.fact) === JSON.stringify(fact) ? existing : sqliteColumnsOutcomeSchema.parse({ operationId: fact.operationId, target: fact.target, outcome: fact.commitAcknowledged ? 'committed' : 'rolled-back', fact, message: sqliteColumnsFactMessage(fact), definitionVerified: false }));
    op.uncertain = false; if (fact.commitAcknowledged) op.committed = result;
    if (lifetime.current === op.lifetime) { if (live.current.outcome !== result) replace({ ...live.current, preview: undefined, confirmation: '', outcome: result, fact: result.fact, locked: fact.commitAcknowledged }); setMessage(fact.commitAcknowledged ? text.committed : sqliteColumnsFactMessage(fact)); }
    return true;
  }
  async function finish(op: Operation): Promise<void> {
    let wait: Promise<void> | undefined; do { wait = op.cancel; if (wait) await wait; } while (wait !== op.cancel);
    reconcileAcknowledged(op);
    if (operation.current === op) operation.current = undefined; op.lease?.release(); if (lifetime.current === op.lifetime) setBusy(false);
    if (op.committed) { current(); if (lifetime.current && !invalid.current) { try { fixed.onApplied?.(op.committed, fixed.version); } catch (reason) { report(reason); } } else useWorkspace.getState().notify(text.committedStale, true); }
    if (op.uncertain) try { fixed.onExecutionUncertain?.(); } catch (reason) { report(reason); }
    if (!lifetime.current) void releaseAll().catch(report);
  }
  /** 刷新前明确放弃整组草稿；撤销旧cap与草稿是同步动作，取消不复活旧预览。 */
  function inspect(confirmed = false): void {
    if (!editable()) return; if (!confirmed && (draft.groups.length || draft.editor || draft.preview)) { setReread(true); return; }
    const parsed = sqliteColumnsInspectSchema.safeParse({ ...fixed.target, taskId: uid() }); if (!parsed.success) { setError(text.invalid); return; }
    const op = begin('inspect', { groups: [], confirmation: '', locked: false }); if (!op) return; setReread(false);
    op.promise = (async () => { try { await releaseAll(); if (!accepts(op)) return; op.sent = true; const raw = await fixed.services.inspect({ ...parsed.data, taskId: op.id }); if (typeof raw?.catalogueId === 'string') catalogues.current.add(raw.catalogueId); const value = sqliteColumnsInspectionSchema.parse(raw); if (!accepts(op)) { await releaseOne('catalogueId', value.catalogueId); return; } if (!sameTarget(value.target) || value.readOnly !== (fixed.profile?.dialect === 'sqlite' && fixed.profile.sqlite.readOnly) || Date.parse(value.expiresAt) <= Date.now()) { await releaseOne('catalogueId', value.catalogueId); throw Error(text.response); }
      const additions = pendingAdditions.current;
      pendingAdditions.current = undefined;
      const groups = comparisonActions ? sqliteColumnsActionsSchema.parse(comparisonActions).map(action => ({ id: uid(), label: label(action), actions: [action] }))
        : additions?.length ? [{ id: uid(), label: text.comparisonAdditions, actions: sqliteColumnsActionsSchema.parse(additions) }] : op.draft.groups;
      replace({ ...op.draft, catalogue: value, groups });
    } catch (reason) { if (lifetime.current === op.lifetime && !op.cancelled) report(reason); } finally { await finish(op); } })();
  }
  function preview(): void {
    if (!editable() || !draft.catalogue || !catalogueUsable() || draft.editor) return; const actions = sqliteColumnsActionsSchema.safeParse(draft.groups.flatMap(group => group.actions)); if (!actions.success) { setError(text.designInvalid); return; }
    const op = begin('preview', { ...draft, preview: undefined, confirmation: '', outcome: undefined, fact: undefined }); if (!op) return;
    op.promise = (async () => { try { for (const id of [...previews.current]) await releaseOne('previewId', id); if (!accepts(op)) return;
      if (fixed.beforeWriteCheck && !await verifySource(op)) return;
      op.sent = true; const raw = await fixed.services.preview({ catalogueId: op.draft.catalogue!.catalogueId, actions: actions.data, taskId: op.id }); if (typeof raw?.previewId === 'string') previews.current.add(raw.previewId); const value = sqliteColumnsPreviewOutputSchema.parse(raw); if (!accepts(op)) { await releaseOne('previewId', value.previewId); return; } if (!sameTarget(value.target) || value.catalogueId !== op.draft.catalogue!.catalogueId || value.added !== actions.data.filter(action => action.kind === 'add').length || value.renamed !== actions.data.filter(action => action.kind === 'rename').length || value.removed !== actions.data.filter(action => action.kind === 'drop').length || value.nullabilityChanged !== actions.data.filter(action => action.kind === 'nullable').length || Date.parse(value.expiresAt) <= Date.now()) { await releaseOne('previewId', value.previewId); throw Error(text.response); } replace({ ...op.draft, preview: value }); } catch (reason) { if (lifetime.current === op.lifetime && !op.cancelled) report(reason); } finally { await finish(op); } })();
  }
  /** 原预览仅消费一次，真实回执保留到关闭；失败可重新预览，unknown与ACK永久锁原批。 */
  function apply(): void {
    const chosen = draft.preview; if (!editable() || !chosen || fixed.profile?.dialect !== 'sqlite' || fixed.profile.sqlite.readOnly || draft.catalogue?.readOnly || draft.confirmation !== chosen.confirmation || comparisonActions && confirmedRename !== chosen.previewId || Date.parse(chosen.expiresAt) <= Date.now() || consumed.current.has(chosen.previewId)) return;
    const op = begin('apply'); if (!op) return; consumed.current.add(chosen.previewId);
    op.promise = (async () => {
      try {
        if (!accepts(op) || fixed.beforeWriteCheck && !await verifySource(op)) return; op.sent = true;
        const value = sqliteColumnsOutcomeSchema.parse(await fixed.services.apply({ previewId: chosen.previewId, taskId: op.id, confirmation: chosen.confirmation }));
        if (!sameTarget(value.target) || value.fact.requestedStatements !== op.expectedStatements) throw Error(text.response);
        if (op.fact) assertSqliteColumnsFactTransition(op.fact, value.fact);
        op.fact = value.fact; op.resultReceived = true;
        if (value.fact.commitMayHaveBeenSent || value.outcome === 'unknown') op.commitBoundary = true;
        if (value.fact.commitAcknowledged) op.committed = value; else if (value.outcome === 'unknown') op.uncertain = true;
        if (lifetime.current === op.lifetime) { replace({ ...op.draft, preview: undefined, confirmation: '', outcome: value, fact: value.fact, locked: value.fact.commitAcknowledged || value.outcome === 'unknown' }); setMessage(value.fact.commitAcknowledged ? text.committed : value.outcome === 'unknown' ? text.unknown : value.message); }
      } catch (reason) {
        if (op.sent) { op.resultReceived = true; if (!reconcileAcknowledged(op)) { op.uncertain = true; op.commitBoundary = true; } }
        if (lifetime.current === op.lifetime) {
          if (!op.fact?.commitAcknowledged && !op.fact?.rollbackAcknowledged) { replace({ ...op.draft, preview: undefined, confirmation: '', ...(op.fact ? { fact: op.fact } : {}), locked: op.sent }); setMessage(op.sent ? text.unknown : ''); }
          report(reason);
        }
      } finally { await releaseOne('previewId', chosen.previewId).catch(report); await finish(op); }
    })();
  }
  /** 仅为操作选择投影未执行的顺序草稿；原目录和SQL始终另外原样展示，不伪装成已落盘字段。 */
  function plannedColumns(): PlannedColumn[] {
    let columns: PlannedColumn[] = (draft.catalogue?.columns ?? []).map(({ name, notNull, primaryKey, hidden }) => ({ name, notNull, primaryKey, hidden }));
    for (const action of draft.groups.flatMap(group => group.actions)) {
      if (action.kind === 'add') columns = [...columns, { name: action.column.name, notNull: !action.column.nullable, primaryKey: 0, hidden: 0 }];
      else if (action.kind === 'rename') columns = columns.map(column => fold(column.name) === fold(action.name) ? { ...column, name: action.newName } : column);
      else if (action.kind === 'drop') columns = columns.filter(column => fold(column.name) !== fold(action.name));
      else columns = columns.map(column => fold(column.name) === fold(action.name) ? { ...column, notNull: !action.nullable } : column);
    }
    return columns;
  }
  function editAction(editor: Editor, action: SqliteColumnsAction): void { if (draft.editor !== editor || !editable()) return; change({ editor: { ...editor, action } }); }
  function openAdd(): void { if (!editable() || !catalogueUsable() || draft.editor) return; change({ editor: { id: uid(), action: { kind: 'add', column: { name: '', declaredType: 'TEXT', nullable: true, default: { kind: 'none' } } } } }); }
  function openRename(name: string): void { if (!editable() || !catalogueUsable() || draft.editor || !plannedColumns().some(column => column.name === name)) return; change({ editor: { id: uid(), action: { kind: 'rename', name, newName: name } } }); }
  function openNullable(name: string): void { if (!editable() || !catalogueUsable() || draft.editor || draft.catalogue?.capabilities.alterNullability !== true) return; const column = plannedColumns().find(column => column.name === name); if (!column || column.primaryKey > 0 || column.hidden !== 0) return; change({ editor: { id: uid(), action: { kind: 'nullable', name, nullable: column.notNull } } }); }
  function label(action: SqliteColumnsAction): string { switch (action.kind) { case 'add': return text.addAction(action.column.name); case 'rename': return text.renameAction(action.name, action.newName); case 'drop': return text.dropAction(action.name); case 'nullable': return text.nullAction(action.name, action.nullable); } }
  /** 所有字段/默认值保留原输入；严格共享合同拒绝非法常量与原生ADD不支持的表达式，不作替换。 */
  function saveAction(editor: Editor): void {
    if (!editable() || !catalogueUsable() || draft.editor !== editor || editor.action.kind === 'nullable' && draft.catalogue?.capabilities.alterNullability !== true) return;
    const parsed = sqliteColumnsActionsSchema.safeParse([...draft.groups.flatMap(group => group.actions), editor.action]); if (!parsed.success) { setError(text.designInvalid); return; }
    const action = parsed.data.at(-1)!; change({ editor: undefined, groups: [...draft.groups, { id: uid(), label: label(action), actions: [action] }] });
  }
  function drop(name: string): void { if (!editable() || !catalogueUsable() || draft.editor) return; const columns = plannedColumns(), column = columns.find(column => column.name === name); if (!column || column.primaryKey > 0 || columns.length <= 1) return; const action: SqliteColumnsAction = { kind: 'drop', name }; if (!sqliteColumnsActionsSchema.safeParse([...draft.groups.flatMap(group => group.actions), action]).success) { setError(text.designInvalid); return; } change({ groups: [...draft.groups, { id: uid(), label: label(action), actions: [action] }] }); }
  /** 关闭可取消只读/尚未提交阶段；COMMIT边界后仍等原Promise，绝不假报撤销。 */
  function close(confirmed = false): void { if (!local() || closing) return; if (!confirmed && (!draft.outcome?.fact.commitAcknowledged && (draft.groups.length || draft.editor || draft.locked || operation.current))) { setDiscard(true); return; } const token = lifetime.current, epoch = sourceEpoch.current, op = operation.current; closed.current = true; setClosing(true); stop(op); void (async () => { if (op?.promise) await op.promise; if (op?.cancel) await op.cancel; await releaseAll(); if (lifetime.current === token && sourceEpoch.current === epoch) { fixed.onDirtyChange?.(false); fixed.onClose(); } })().catch(reason => { closed.current = false; if (lifetime.current) setClosing(false); report(reason); }); }
  useLayoutEffect(() => { rendered.current = ticket; return () => { if (rendered.current === ticket) rendered.current = undefined; }; });
  useEffect(() => { const token = {}; lifetime.current = token; const observe = () => { if (!current()) { stop(); tick(value => value + 1); } }; const unsubscribe = useWorkspace.subscribe(observe), tasks = fixed.services.subscribe(event => { const op = operation.current; if (!op || event.taskId !== op.id) return; if (op.kind === 'apply' && event.sqliteColumns) { if (event.sqliteColumnsOperation !== 'apply') return; const parsed = sqliteColumnsFactSchema.safeParse(event.sqliteColumns); if (!parsed.success || !sameTarget(parsed.data.target) || parsed.data.requestedStatements !== op.expectedStatements) return; try { if (op.fact) assertSqliteColumnsFactTransition(op.fact, parsed.data); } catch { return; } op.fact = parsed.data; if (parsed.data.commitMayHaveBeenSent || parsed.data.phase === 'unknown') op.commitBoundary = true; if (lifetime.current) { const next = { ...live.current, fact: parsed.data }; live.current = next; op.draft = next; setDraft(next); } if (op.resultReceived) reconcileAcknowledged(op); } if (!current()) stop(op); if (lifetime.current) { setProgress(event); /* 原Promise回包或事件已验证的ACK高于任何迟到进度，release仍在途也不能降级。 */ if (op.fact?.commitAcknowledged) setMessage(text.committed); else if (op.fact?.rollbackAcknowledged) setMessage(sqliteColumnsFactMessage(op.fact)); else if (op.resultReceived && op.uncertain) setMessage(text.unknown); else if (op.commitBoundary) setMessage(text.commitBoundary); } }); observe(); tick(value => value + 1); return () => { unsubscribe(); tasks(); if (lifetime.current === token) lifetime.current = null; stop(); if (!operation.current) void releaseAll().catch(report); fixed.onDirtyChange?.(false); }; }, []);
  const valid = current(), disabled = busy || closing || !valid || draft.locked, catalogue = draft.catalogue, editor = draft.editor, previewed = draft.preview, catalogueExpired = !!catalogue && Date.parse(catalogue.expiresAt) <= Date.now(), previewExpired = !!previewed && Date.parse(previewed.expiresAt) <= Date.now(), renderedOperation = operation.current;
  useEffect(() => { if (!valid) stop(); }, [valid]);
  useEffect(() => { const now = Date.now(), times = [catalogue?.expiresAt, previewed?.expiresAt].filter((value): value is string => !!value).map(Date.parse).filter(value => value > now); if (!times.length) return; const timer = setTimeout(() => tick(value => value + 1), Math.max(1, Math.min(...times) - now + 1)); return () => clearTimeout(timer); }, [catalogue, previewed, timeRevision]);
  const draftDisabled = disabled || catalogueExpired, fact = draft.fact, isReadOnly = fixed.profile?.dialect === 'sqlite' && fixed.profile.sqlite.readOnly;
  const planned = plannedColumns(), addColumn = editor?.action.kind === 'add' ? editor.action.column : undefined;
  const inspectedFromTree = useRef(false);
  // 树节点和比较带入的补列都是明确的读取意图，沿用原目录生命周期。
  useEffect(() => {
    if (!valid || focusName === undefined && !pendingAdditions.current?.length && !comparisonActions || inspectedFromTree.current) return;
    inspectedFromTree.current = true;
    inspect();
  }, [valid, focusName]);
  const renameStarted = useRef(false);
  useEffect(() => {
    if (!rename || !valid || busy || closing || catalogueExpired || !catalogue || renameStarted.current || focusName === undefined) return;
    renameStarted.current = true;
    const column = findStructureElement(catalogue.columns, focusName);
    if (column) openRename(column.name);
  }, [rename, focusName, valid, busy, closing, catalogue, catalogueExpired]);
  const fieldFind = useDesignerFieldFind(catalogue?.columns ?? [], !!catalogue && !draftDisabled && !previewed);
  const elementFocus = useStructureElementFocus(focusName, valid && !catalogueExpired ? catalogue?.columns : undefined);
  return <Modal title={text.title} wide onClose={() => close()}><div className="modal-content sqlite-columns" aria-busy={busy || closing}><p>{fixed.target.connectionId} / {fixed.target.database} / {fixed.target.table}</p><UsageHelp><p>{text.scope}</p><p>{text.defaultsHint}</p><p>{text.affinityHint}</p></UsageHelp>{isReadOnly && <p className="warning-text">{text.readonly}</p>}<button type="button" disabled={disabled} onClick={() => inspect()}>{text.read}</button>
    {catalogue && <>{focusName !== undefined && elementFocus.missing && <ErrorBox message={tableElementsZh.missing(focusName)}/>}<p>{text.strict}：{catalogue.strict ? text.yes : text.no} · {text.withoutRowid}：{catalogue.withoutRowid ? text.yes : text.no}</p><section aria-label={text.catalogue}><h3>{text.catalogue}</h3>{fieldFind.controls}<div className="sqlite-columns-scroll"><table><thead><tr><th>{text.cid}</th><th>{text.name}</th><th>{text.declaredType}</th><th>{text.notNull}</th><th>{text.defaultSql}</th><th>{text.primaryKey}</th><th>{text.hidden}</th></tr></thead><tbody>{catalogue.columns.map((column, index) => <tr key={column.cid} {...fieldFind.rowProps(index)} {...elementFocus.rowProps(column)} data-column-name={column.name}><td>{column.cid}</td><td>{column.name}</td><td>{column.declaredType}</td><td>{column.notNull ? text.yes : text.no}</td><td>{column.defaultSql ?? text.noDefault}</td><td>{column.primaryKey}</td><td>{column.hidden}</td></tr>)}</tbody></table></div></section><details><summary>{text.tableSql}</summary><pre aria-label={text.tableSql}>{catalogue.tableSql}</pre></details><details><summary>{text.related}</summary><section aria-label={text.related}>{catalogue.relatedObjects.map(object => <details key={object.type + ':' + object.name}><summary>{text.objectKinds[object.type]} · {object.name} / {object.table}</summary><pre aria-label={text.relatedSql(object.type, object.name)}>{object.sql ?? text.noSql}</pre></details>)}</section></details><p className={catalogue.capabilities.alterNullability ? 'info-strip' : 'warning-text'}>{catalogue.capabilities.alterNullability ? text.nullableSupported : text.nullableUnsupported}</p>
      {!comparisonActions && <section aria-label={text.planned}><h3>{text.planned}</h3>{planned.map(column => <div key={column.name} className="sqlite-column-actions"><strong>{column.name}</strong><button type="button" aria-label={text.rename(column.name)} disabled={draftDisabled || !!editor} onClick={() => openRename(column.name)}>{text.rename(column.name)}</button><button type="button" aria-label={text.nullableAction(column.name)} title={!catalogue.capabilities.alterNullability ? text.nullableUnsupported : column.primaryKey > 0 ? text.primaryProtected : column.hidden !== 0 ? text.hiddenProtected : undefined} disabled={draftDisabled || !!editor || !catalogue.capabilities.alterNullability || column.primaryKey > 0 || column.hidden !== 0} onClick={() => openNullable(column.name)}>{text.nullableAction(column.name)}</button><button type="button" aria-label={text.drop(column.name)} title={column.primaryKey > 0 ? text.primaryProtected : planned.length <= 1 ? text.minimumColumn : undefined} disabled={draftDisabled || !!editor || column.primaryKey > 0 || planned.length <= 1} onClick={() => drop(column.name)}>{text.drop(column.name)}</button></div>)}<button type="button" disabled={draftDisabled || !!editor || draft.groups.length >= sqliteColumnsLimits.actions} onClick={openAdd}>{text.add}</button></section>}
    </>}
    {editor && <section aria-label={text.editor} className="sqlite-column-draft"><h3>{text.editor}</h3>{editor.action.kind === 'add' && addColumn ? <><div className="form-grid"><Field label={text.name}><input aria-label={text.editingName} value={addColumn.name} disabled={draftDisabled} onChange={event => editAction(editor, { kind: 'add', column: { ...addColumn, name: event.target.value } })}/></Field><Field label={text.declaredType}><input aria-label={text.editingType} value={addColumn.declaredType} disabled={draftDisabled} onChange={event => editAction(editor, { kind: 'add', column: { ...addColumn, declaredType: event.target.value } })}/></Field><label><input type="checkbox" aria-label={text.allowNull} checked={addColumn.nullable} disabled={draftDisabled} onChange={event => editAction(editor, { kind: 'add', column: { ...addColumn, nullable: event.target.checked } })}/>{text.allowNull}</label><Field label={text.defaultKind}><select aria-label={text.defaultKind} value={addColumn.default.kind} disabled={draftDisabled} onChange={event => { const kind = event.target.value; if (!Object.hasOwn(text.defaultKinds, kind)) { setError(text.designInvalid); return; } const original = 'value' in addColumn.default ? addColumn.default.value : ''; const value: SqliteTableCreateDefault = kind === 'none' || kind === 'null' ? { kind } : { kind: kind as 'text' | 'integer' | 'real' | 'blob', value: original }; editAction(editor, { kind: 'add', column: { ...addColumn, default: value } }); }}>{Object.entries(text.defaultKinds).map(([kind, name]) => <option value={kind} key={kind}>{name}</option>)}</select></Field>{'value' in addColumn.default && <Field label={text.defaultValue}><textarea aria-label={text.defaultValue} value={addColumn.default.value} disabled={draftDisabled} onChange={event => { if ('value' in addColumn.default) editAction(editor, { kind: 'add', column: { ...addColumn, default: { ...addColumn.default, value: event.target.value } } }); }}/></Field>}<Field label={text.collation}><select aria-label={text.collation} value={addColumn.collation ?? ''} disabled={draftDisabled} onChange={event => { if (!['', 'BINARY', 'NOCASE', 'RTRIM'].includes(event.target.value)) return; const { collation: _old, ...column } = addColumn; editAction(editor, { kind: 'add', column: { ...column, ...(event.target.value ? { collation: event.target.value as 'BINARY' | 'NOCASE' | 'RTRIM' } : {}) } }); }}><option value="">{text.inheritCollation}</option>{(['BINARY', 'NOCASE', 'RTRIM'] as const).map(name => <option key={name} value={name}>{name}</option>)}</select></Field></div><p>{text.defaultsHint}</p></> : editor.action.kind === 'rename' ? <Field label={text.renameTo}><input aria-label={text.renameTo}
      autoFocus={rename && editor.action.name === focusName}
      onFocus={event => { if (rename) event.currentTarget.select(); }} value={editor.action.newName} disabled={draftDisabled} onChange={event => { if (editor.action.kind === 'rename') editAction(editor, { ...editor.action, newName: event.target.value }); }}/></Field> : editor.action.kind === 'nullable' ? <label><input type="checkbox" aria-label={text.nullableValue} checked={editor.action.nullable} disabled={draftDisabled || !catalogue?.capabilities.alterNullability} onChange={event => { if (editor.action.kind === 'nullable' && catalogue?.capabilities.alterNullability) editAction(editor, { ...editor.action, nullable: event.target.checked }); }}/>{text.nullableValue}</label> : null}<div className="sqlite-column-actions"><button type="button" disabled={draftDisabled} onClick={() => saveAction(editor)}>{text.saveDesign}</button><button type="button" disabled={draftDisabled} onClick={() => { if (draft.editor === editor) change({ editor: undefined }); }}>{text.cancelDesign}</button></div></section>}
    {!!draft.groups.length && <section aria-label={text.actions}><h3>{text.actions}</h3><ol>{draft.groups.map((group, index) => <li key={group.id}>{group.label}{!comparisonActions && <button type="button" aria-label={text.removeAction(index + 1)} disabled={draftDisabled} onClick={() => { if (draft.groups.includes(group)) change({ groups: draft.groups.filter(value => value !== group) }); }}>×</button>}</li>)}</ol>{!comparisonActions && <p className="warning-text">{text.dangerous}</p>}</section>}
    {previewed && <section><p>{text.previewHint}</p><p>{text.previewCounts(previewed.added, previewed.renamed, previewed.removed, previewed.nullabilityChanged, previewed.sql.length)}</p><pre aria-label={text.previewTitle}>{previewed.sql.join('\n\n')}</pre>
      {comparisonActions && <label><input type="checkbox" checked={confirmedRename === previewed.previewId}
        disabled={disabled || previewExpired} onChange={event => setConfirmedRename(event.target.checked ? previewed.previewId : '')}/>{networkText.confirmRename}</label>}
      <Field label={text.confirmationHint(previewed.confirmation)}><input aria-label={text.confirmation} value={draft.confirmation} disabled={disabled || previewExpired} onChange={event => { if (editable() && draft.preview === previewed && Date.parse(previewed.expiresAt) > Date.now()) replace({ ...draft, confirmation: event.target.value }); }}/></Field></section>}
    {fact && <details aria-label={text.factTitle}><summary>{text.phases[fact.phase]}</summary><dl><dt>{text.factOperation}</dt><dd>{fact.operationId}</dd><dt>{text.factTarget}</dt><dd>{fact.target.connectionId} / {fact.target.database} / {fact.target.table}</dd><dt>{text.factRequested}</dt><dd>{fact.requestedStatements}</dd><dt>{text.factCompleted}</dt><dd>{fact.completedStatements}</dd></dl></details>}
    <ErrorBox message={!valid ? text.invalid : error}/>{catalogueExpired && <p className="warning-text">{previewed && !previewExpired ? text.catalogueExpiredPreview : text.catalogueExpired}</p>}{previewExpired && <ErrorBox message={text.previewExpired}/>} {message && <p role="status">{message}</p>}{progress && <p role="status">{progress.message}</p>}{busy && <Spinner text={text.loading}/>} {reread && <p>{text.reread}</p>}{discard && <p>{text.discard}</p>}
  </div><footer className="modal-footer">{discard ? <><button type="button" disabled={closing} onClick={() => { if (local()) setDiscard(false); }}>{text.keep}</button><button type="button" disabled={closing} onClick={() => close(true)}>{text.discardClose}</button></> : reread ? <><button type="button" disabled={disabled} onClick={() => { if (local()) setReread(false); }}>{text.keep}</button><button type="button" disabled={disabled} onClick={() => inspect(true)}>{text.discardRead}</button></> : <><button type="button" disabled={closing} onClick={() => close()}>{text.close}</button><span className="grow"/>{busy && renderedOperation && <button type="button" disabled={renderedOperation.resultReceived || renderedOperation.commitBoundary || renderedOperation.fact?.commitAcknowledged || renderedOperation.fact?.rollbackAcknowledged} title={renderedOperation.fact && (renderedOperation.resultReceived || renderedOperation.fact.commitAcknowledged || renderedOperation.fact.rollbackAcknowledged) ? sqliteColumnsFactMessage(renderedOperation.fact) : renderedOperation.commitBoundary ? text.commitBoundary : undefined} onClick={() => { if (local() && operation.current === renderedOperation) stop(renderedOperation); }}>{text.stop}</button>}<button type="button" disabled={draftDisabled || !draft.groups.length || !!editor} onClick={preview}>{text.preview}</button><button type="button" className="primary" disabled={disabled || !previewed || previewExpired || isReadOnly || catalogue?.readOnly || draft.confirmation !== previewed.confirmation || !!comparisonActions && confirmedRename !== previewed.previewId || consumed.current.has(previewed.previewId)} onClick={apply}>{text.apply}</button></>}</footer></Modal>;
}
