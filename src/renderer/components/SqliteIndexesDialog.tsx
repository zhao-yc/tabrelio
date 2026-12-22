import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useStructureElementFocus } from '../structureElementFocus';
import { tableElementsZh } from '../locales/tableElements.zh-CN';
import type { TaskEvent } from '../../shared/contracts';
import { sqliteIndexesFactMessage } from '../../shared/sqliteIndexesFact';
import { sqliteIndexDesignSchema, sqliteIndexesActionsSchema, sqliteIndexesInspectSchema, sqliteIndexesInspectionSchema, sqliteIndexesPreviewOutputSchema, sqliteIndexesOutcomeSchema, sqliteIndexesFactSchema, assertSqliteIndexesFactTransition, parseSqliteIndexDesign, sqliteIndexesLimits, type SqliteIndexesTarget, type SqliteIndexesDesign, type SqliteIndexesAction, type SqliteIndexesInspectInput, type SqliteIndexesInspectOutput, type SqliteIndexesPreviewInput, type SqliteIndexesPreviewOutput, type SqliteIndexesApplyInput, type SqliteIndexesOutcome, type SqliteIndexesReleaseInput, type SqliteIndexesFact } from '../../shared/sqliteIndexes';
import { acquireWorkspaceBusy, useWorkspace, type WorkspaceBusyLease } from '../store';
import { errorMessage, invoke, uid } from '../lib';
import { sqliteIndexesZh as text } from '../locales/sqliteIndexes.zh-CN';
import { sqliteNetworkIndexesZh } from '../locales/sqliteNetworkStructure.zh-CN';
import { ErrorBox, Field, Modal, Spinner, UsageHelp } from './ui';
import '../sqliteIndexes.css';

export interface SqliteIndexesServices {
  inspect(input: SqliteIndexesInspectInput): Promise<SqliteIndexesInspectOutput>;
  preview(input: SqliteIndexesPreviewInput): Promise<SqliteIndexesPreviewOutput>;
  apply(input: SqliteIndexesApplyInput): Promise<SqliteIndexesOutcome>;
  release(input: SqliteIndexesReleaseInput): Promise<void>; cancel(taskId: string): Promise<unknown>;
  subscribe(listener: (event: TaskEvent) => void): () => void;
}
export const sqliteIndexesServices: SqliteIndexesServices = {
  inspect: input => invoke('sqlite.indexes.inspect', input), preview: input => invoke('sqlite.indexes.preview', input), apply: input => invoke('sqlite.indexes.apply', input), release: input => invoke('sqlite.indexes.release', input), cancel: taskId => invoke('query.cancel', { taskId }), subscribe: listener => window.dbark.onTask(listener),
};
export type SqliteIndexesSelection = { label: string; actions: SqliteIndexesAction[] }[];
interface Props { focusName?: string; target: SqliteIndexesTarget; targetVersion: number; services?: SqliteIndexesServices;
  selection?: SqliteIndexesSelection; beforeWriteCheck?(taskId: string): Promise<void>;
  onClose(): void; onDirtyChange?(dirty: boolean): void; onApplied?(outcome: SqliteIndexesOutcome, version: number): void; onExecutionUncertain?(): void; }
type Group = { id: string; label: string; actions: SqliteIndexesAction[] };
type Editor = { id: string; design: SqliteIndexesDesign; original?: string; manual: boolean; confirmed: boolean };
type Draft = { catalogue?: SqliteIndexesInspectOutput; groups: Group[]; editor?: Editor; preview?: SqliteIndexesPreviewOutput; confirmation: string; outcome?: SqliteIndexesOutcome; fact?: SqliteIndexesFact; locked: boolean };
type Operation = { kind: 'inspect' | 'preview' | 'apply'; id: string; draft: Draft; lifetime: object; expectedStatements?: number; lease?: WorkspaceBusyLease; acquiring: boolean; sent: boolean; cancelled: boolean; commitBoundary: boolean; resultReceived?: boolean; fact?: SqliteIndexesFact; promise?: Promise<void>; cancel?: Promise<void>; committed?: SqliteIndexesOutcome; uncertain?: boolean };
const fold = (name: string) => name.replace(/[A-Z]/g, value => value.toLowerCase());
/** 每个键按对象身份移动，旧行事件不能借相同数组下标修改另一索引键。 */
function moved<T>(values: T[], index: number, delta: -1 | 1): T[] { const next = [...values], to = index + delta; if (to >= 0 && to < next.length) [next[index], next[to]] = [next[to], next[index]]; return next; }

/** 原目录→本地整组草稿→真实SQL预览→单次事务提交，始终保留DDL与ACK的独立事实。 */
export function SqliteIndexesDialog({ target, targetVersion, focusName, selection, beforeWriteCheck, onClose, onDirtyChange, onApplied, onExecutionUncertain, services = sqliteIndexesServices }: Props) {
  const fixed = useRef({ target: Object.freeze({ ...target }), inputTarget: target, version: targetVersion, profile: useWorkspace.getState().connections.find(value => value.id === target.connectionId), services, selection, beforeWriteCheck, onClose, onDirtyChange, onApplied, onExecutionUncertain, key: 'sqlite-indexes:' + uid() }).current;
  const [draft, setDraft] = useState<Draft>({ groups: [], confirmation: '', locked: false }), live = useRef(draft); live.current = draft;
  const [confirmedUniquePreview, setConfirmedUniquePreview] = useState<string>();
  const [confirmedRemovalPreview, setConfirmedRemovalPreview] = useState<string>();
  const confirmUnique = !!fixed.selection && draft.groups.some(group => group.actions.some(action => action.kind === 'create' && action.design.unique));
  const confirmRemoval = !!fixed.selection && draft.groups.some(group => group.actions.length === 1 && group.actions[0].kind === 'drop');
  const [busy, setBusy] = useState(false), [closing, setClosing] = useState(false), [discard, setDiscard] = useState(false), [reread, setReread] = useState(false), [error, setError] = useState(''), [message, setMessage] = useState(''), [progress, setProgress] = useState<TaskEvent>(), [timeRevision, tick] = useState(0);
  const lifetime = useRef<object | null>(null), invalid = useRef(false), closed = useRef(false), operation = useRef<Operation | undefined>(undefined), consumed = useRef(new Set<string>()), sourceEpoch = useRef(0);
  const propsNow = useRef({ target, targetVersion, services }); propsNow.current = { target, targetVersion, services };
  const observed = useRef({ target, targetKey: JSON.stringify([target.connectionId, target.database, target.table]), targetVersion, services, profile: fixed.profile, version: targetVersion });
  const catalogues = useRef(new Set<string>()), previews = useRef(new Set<string>()), releasing = useRef(new Map<string, Promise<void>>());
  const ticket = {}, rendered = useRef<object | undefined>(undefined);
  const sameTarget = (value: SqliteIndexesTarget) => value.connectionId === fixed.target.connectionId && value.database === fixed.target.database && value.table === fixed.target.table;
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
  /** COMMIT单向边界同步关闭所有旧stop、关闭和卸载的取消路径。 */
  function stop(op = operation.current): void { if (!op || operation.current !== op || op.cancelled || op.resultReceived || op.commitBoundary || op.fact?.commitAcknowledged || op.fact?.rollbackAcknowledged) return; op.cancelled = true; if (op.sent) op.cancel = Promise.resolve().then(() => fixed.services.cancel(op.id)).then(() => undefined).catch(report); if (lifetime.current) setMessage(text.cancelling); }
  /** 仅原请求已结束且Main强事实已通过原目标/计数/转换时兜底；错误回包本身不能提供ACK。 */
  function reconcileAcknowledged(op: Operation): boolean {
    if (op.kind !== 'apply' || !op.resultReceived) return false;
    const parsed = sqliteIndexesFactSchema.safeParse(op.fact);
    if (!parsed.success || !sameTarget(parsed.data.target) || parsed.data.requestedStatements !== op.expectedStatements || !parsed.data.commitAcknowledged && !parsed.data.rollbackAcknowledged) return false;
    const fact = parsed.data, existing = live.current.outcome;
    const result = op.committed ?? (existing && JSON.stringify(existing.fact) === JSON.stringify(fact) ? existing : sqliteIndexesOutcomeSchema.parse({ operationId: fact.operationId, target: fact.target, outcome: fact.commitAcknowledged ? 'committed' : 'rolled-back', fact, message: sqliteIndexesFactMessage(fact), definitionVerified: false }));
    op.uncertain = false; if (fact.commitAcknowledged) op.committed = result;
    if (lifetime.current === op.lifetime) {
      if (live.current.outcome !== result) replace({ ...live.current, preview: undefined, confirmation: '', outcome: result, fact: result.fact, locked: fact.commitAcknowledged });
      // 完整回包中的唯一性或外键诊断随已确认回滚保留，单独的事实事件才使用通用说明。
      setMessage(fact.commitAcknowledged ? text.committed : result.message);
    }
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
  /** 核对来源时任务仍可取消，只有随后发送的本地写入才可能进入提交状态。 */
  async function verifySource(op: Operation): Promise<boolean> {
    if (!accepts(op)) return false;
    op.sent = true;
    try { await fixed.beforeWriteCheck?.(op.id); }
    finally { op.sent = false; }
    return accepts(op);
  }
  /** 刷新前明确放弃整组草稿；撤销旧cap与草稿是同步动作，取消不复活旧预览。 */
  function inspect(confirmed = false): void {
    if (!editable()) return;
    if (!confirmed && (draft.groups.length || draft.editor || draft.preview)) { setReread(true); return; }
    const parsed = sqliteIndexesInspectSchema.safeParse({ ...fixed.target, taskId: uid() });
    if (!parsed.success) { setError(text.invalid); return; }
    const op = begin('inspect', { groups: [], confirmation: '', locked: false });
    if (!op) return;
    setReread(false);
    op.promise = (async () => {
      try {
        await releaseAll();
        if (!accepts(op)) return;
        op.sent = true;
        const raw = await fixed.services.inspect({ ...parsed.data, taskId: op.id });
        if (typeof raw?.catalogueId === 'string') catalogues.current.add(raw.catalogueId);
        const value = sqliteIndexesInspectionSchema.parse(raw);
        if (!accepts(op)) { await releaseOne('catalogueId', value.catalogueId); return; }
        const readOnly = fixed.profile?.dialect === 'sqlite' && fixed.profile.sqlite.readOnly;
        if (!sameTarget(value.target) || value.readOnly !== readOnly || Date.parse(value.expiresAt) <= Date.now()) {
          await releaseOne('catalogueId', value.catalogueId);
          throw Error(text.response);
        }
        const groups = fixed.selection?.map(group => ({ ...group, id: uid() })) ?? [];
        replace({ ...op.draft, catalogue: value, groups });
      } catch (reason) { if (lifetime.current === op.lifetime && !op.cancelled) report(reason); }
      finally { await finish(op); }
    })();
  }
  function preview(): void {
    if (!editable() || !draft.catalogue || !catalogueUsable() || draft.editor) return;
    const { catalogueId } = draft.catalogue;
    const actions = sqliteIndexesActionsSchema.safeParse(draft.groups.flatMap(group => group.actions));
    if (!actions.success) { setError(text.designInvalid); return; }
    const op = begin('preview', { ...draft, preview: undefined, confirmation: '', outcome: undefined, fact: undefined });
    if (!op) return;
    op.promise = (async () => {
      try {
        for (const id of [...previews.current]) await releaseOne('previewId', id);
        if (!accepts(op) || (fixed.beforeWriteCheck && !await verifySource(op))) return;
        op.sent = true;
        const raw = await fixed.services.preview({ catalogueId, actions: actions.data, taskId: op.id });
        if (typeof raw?.previewId === 'string') previews.current.add(raw.previewId);
        const value = sqliteIndexesPreviewOutputSchema.parse(raw);
        if (!accepts(op)) { await releaseOne('previewId', value.previewId); return; }
        const added = actions.data.filter(action => action.kind === 'create').length;
        if (!sameTarget(value.target) || value.catalogueId !== catalogueId || value.added !== added ||
          value.removed !== actions.data.length - added || Date.parse(value.expiresAt) <= Date.now()) {
          await releaseOne('previewId', value.previewId);
          throw Error(text.response);
        }
        replace({ ...op.draft, preview: value });
      } catch (reason) { if (lifetime.current === op.lifetime && !op.cancelled) report(reason); }
      finally { await finish(op); }
    })();
  }
  /** 原预览仅消费一次，真实回执保留到关闭；失败可重新预览，unknown与ACK永久锁原批。 */
  function apply(): void {
    const chosen = draft.preview; if (!editable() || !chosen || fixed.profile?.dialect !== 'sqlite' || fixed.profile.sqlite.readOnly || draft.catalogue?.readOnly || draft.confirmation !== chosen.confirmation ||
      (confirmUnique && confirmedUniquePreview !== chosen.previewId) || (confirmRemoval && confirmedRemovalPreview !== chosen.previewId) ||
      Date.parse(chosen.expiresAt) <= Date.now() || consumed.current.has(chosen.previewId)) return;
    const op = begin('apply'); if (!op) return; consumed.current.add(chosen.previewId);
    op.promise = (async () => {
      try {
        if (!accepts(op) || (fixed.beforeWriteCheck && !await verifySource(op))) return;
        op.sent = true;
        const value = sqliteIndexesOutcomeSchema.parse(await fixed.services.apply({ previewId: chosen.previewId, taskId: op.id, confirmation: chosen.confirmation }));
        if (!sameTarget(value.target) || value.fact.requestedStatements !== op.expectedStatements) throw Error(text.response);
        if (op.fact) assertSqliteIndexesFactTransition(op.fact, value.fact);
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
  const touches = (name: string) => draft.groups.some(group => group.actions.some(action => fold(action.kind === 'drop' ? action.name : action.design.name) === fold(name)));
  function openDesign(index?: SqliteIndexesInspectOutput['indexes'][number]): void { if (!editable() || !catalogueUsable() || !draft.catalogue || draft.editor || index && (!draft.catalogue.indexes.includes(index) || index.origin !== 'c')) return; if (index && touches(index.name)) { setError(text.duplicate); return; } const first = draft.catalogue.columns[0]; if (!first) { setError(text.noColumns); return; } const parsed = index?.sql ? parseSqliteIndexDesign(index.sql, draft.catalogue.columns) : undefined, design: SqliteIndexesDesign = parsed ?? { name: index?.name ?? '', unique: false, keys: [{ kind: 'column', name: first.name, order: 'asc' }] }; change({ editor: { id: uid(), design, ...(index ? { original: index.name } : {}), manual: !!index && !parsed, confirmed: false } }); }
  function editDesign(editor: Editor, design: SqliteIndexesDesign): void { if (draft.editor !== editor || !editable()) return; change({ editor: { ...editor, design } }); }
  function editKey(editor: Editor, key: SqliteIndexesDesign['keys'][number], next: SqliteIndexesDesign['keys'][number]): void { if (draft.editor !== editor || !editor.design.keys.includes(key)) return; editDesign(editor, { ...editor.design, keys: editor.design.keys.map(value => value === key ? next : value) }); }
  function saveDesign(editor: Editor): void { if (!editable() || !catalogueUsable() || draft.editor !== editor || editor.manual && !editor.confirmed) return; const design = sqliteIndexDesignSchema.safeParse(editor.design); if (!design.success) { setError(text.designInvalid); return; } if (touches(design.data.name)) { setError(text.duplicate); return; } const group: Group = { id: uid(), label: editor.original ? text.replaceAction(editor.original) : text.createAction(design.data.name), actions: [...(editor.original ? [{ kind: 'drop' as const, name: editor.original }] : []), { kind: 'create', design: design.data }] }, groups = [...draft.groups, group]; if (!sqliteIndexesActionsSchema.safeParse(groups.flatMap(value => value.actions)).success) { setError(text.designInvalid); return; } change({ editor: undefined, groups }); }
  function drop(index: SqliteIndexesInspectOutput['indexes'][number]): void { if (!editable() || !catalogueUsable() || !draft.catalogue?.indexes.includes(index) || index.origin !== 'c' || draft.editor) return; if (touches(index.name)) { setError(text.duplicate); return; } const groups = [...draft.groups, { id: uid(), label: text.dropAction(index.name), actions: [{ kind: 'drop' as const, name: index.name }] }]; if (groups.flatMap(group => group.actions).length > sqliteIndexesLimits.actions) { setError(text.designInvalid); return; } change({ groups }); }
  /** 关闭可取消只读/尚未提交阶段；COMMIT边界后仍等原Promise，绝不假报撤销。 */
  function close(confirmed = false): void { if (!local() || closing) return; if (!confirmed && (!draft.outcome?.fact.commitAcknowledged && (draft.groups.length || draft.editor || draft.locked || operation.current))) { setDiscard(true); return; } const token = lifetime.current, epoch = sourceEpoch.current, op = operation.current; closed.current = true; setClosing(true); stop(op); void (async () => { if (op?.promise) await op.promise; if (op?.cancel) await op.cancel; await releaseAll(); if (lifetime.current === token && sourceEpoch.current === epoch) { fixed.onDirtyChange?.(false); fixed.onClose(); } })().catch(reason => { closed.current = false; if (lifetime.current) setClosing(false); report(reason); }); }
  useLayoutEffect(() => { rendered.current = ticket; return () => { if (rendered.current === ticket) rendered.current = undefined; }; });
  useEffect(() => {
    const token = {};
    lifetime.current = token;
    const observe = () => { if (!current()) { stop(); tick(value => value + 1); } };
    const unsubscribe = useWorkspace.subscribe(observe);
    const tasks = fixed.services.subscribe(event => {
      const op = operation.current;
      if (!op || event.taskId !== op.id) return;
      if (op.kind === 'apply' && event.sqliteIndexes) {
        if (event.sqliteIndexesOperation !== 'apply') return;
        const parsed = sqliteIndexesFactSchema.safeParse(event.sqliteIndexes);
        if (!parsed.success || !sameTarget(parsed.data.target) || parsed.data.requestedStatements !== op.expectedStatements) return;
        try { if (op.fact) assertSqliteIndexesFactTransition(op.fact, parsed.data); } catch { return; }
        op.fact = parsed.data;
        if (parsed.data.commitMayHaveBeenSent || parsed.data.phase === 'unknown') op.commitBoundary = true;
        if (lifetime.current) {
          const next = { ...live.current, fact: parsed.data };
          live.current = next; op.draft = next; setDraft(next);
        }
        if (op.resultReceived) reconcileAcknowledged(op);
      }
      if (!current()) stop(op);
      if (!lifetime.current) return;
      setProgress(event);
      // 已收到的原始回包优先于迟到的进度和通用回滚提示。
      if (op.fact?.commitAcknowledged) setMessage(text.committed);
      else if (op.fact?.rollbackAcknowledged) {
        if (!op.resultReceived) setMessage(sqliteIndexesFactMessage(op.fact));
      } else if (op.resultReceived && op.uncertain) setMessage(text.unknown);
      else if (op.commitBoundary) setMessage(text.commitBoundary);
    });
    observe(); tick(value => value + 1);
    return () => {
      unsubscribe(); tasks();
      if (lifetime.current === token) lifetime.current = null;
      stop();
      if (!operation.current) void releaseAll().catch(report);
      fixed.onDirtyChange?.(false);
    };
  }, []);
  const valid = current(), disabled = busy || closing || !valid || draft.locked, catalogue = draft.catalogue, editor = draft.editor, previewed = draft.preview, catalogueExpired = !!catalogue && Date.parse(catalogue.expiresAt) <= Date.now(), previewExpired = !!previewed && Date.parse(previewed.expiresAt) <= Date.now(), renderedOperation = operation.current;
  useEffect(() => { if (!valid) stop(); }, [valid]);
  useEffect(() => { const now = Date.now(), times = [catalogue?.expiresAt, previewed?.expiresAt].filter((value): value is string => !!value).map(Date.parse).filter(value => value > now); if (!times.length) return; const timer = setTimeout(() => tick(value => value + 1), Math.max(1, Math.min(...times) - now + 1)); return () => clearTimeout(timer); }, [catalogue, previewed, timeRevision]);
  const draftDisabled = disabled || catalogueExpired, fact = draft.fact, isReadOnly = fixed.profile?.dialect === 'sqlite' && fixed.profile.sqlite.readOnly;
  const autoInspected = useRef(false);
  // 来自对象树或比较草稿的明确读取意图沿用原目录任务的取消和释放路径。
  useEffect(() => {
    if (!valid || (focusName === undefined && !fixed.selection) || autoInspected.current) return;
    autoInspected.current = true;
    inspect();
  }, [valid, focusName]);
  const elementFocus = useStructureElementFocus(focusName, valid && !catalogueExpired ? catalogue?.indexes : undefined);
  return <Modal title={text.title} wide onClose={() => close()}><div className="modal-content sqlite-indexes" aria-busy={busy || closing}><p>{fixed.target.connectionId} / {fixed.target.database} / {fixed.target.table}</p><UsageHelp><p>{text.scope}</p><p>{text.expressionHint}</p><p>{text.automatic}</p></UsageHelp>{isReadOnly && <p className="warning-text">{text.readonly}</p>}{!fixed.selection && <button type="button" disabled={disabled} onClick={() => inspect()}>{text.read}</button>}
    {catalogue && !fixed.selection && <>{focusName !== undefined && elementFocus.missing && <ErrorBox message={tableElementsZh.missing(focusName)}/>}<section aria-label={text.catalogue}><h3>{text.catalogue}</h3>{!catalogue.indexes.length && <p>{text.noIndexes}</p>}<div className="sqlite-index-catalogue">{catalogue.indexes.map(index => <article key={index.name} {...elementFocus.rowProps(index)} className="sqlite-index-entry" aria-label={index.name}><strong>{index.name}</strong><p>{text.origins[index.origin]} · {text.unique}：{index.unique ? text.yes : text.no} · {text.partial}：{index.partial ? text.yes : text.no}</p><pre aria-label={text.sql + ' ' + index.name}>{index.sql ?? text.noSql}</pre><ul>{index.keys.map(key => <li key={key.seqno}>{key.seqno} / {key.cid} / {key.name ?? text.expression} / {key.desc ? text.desc : text.asc} / {key.collation ?? ''} / {key.key ? text.key : text.auxiliary}</li>)}</ul><div className="sqlite-index-actions"><button type="button" aria-label={text.replace(index.name)} disabled={draftDisabled || !!editor || index.origin !== 'c'} onClick={() => openDesign(index)}>{text.replace(index.name)}</button><button type="button" aria-label={text.drop(index.name)} disabled={draftDisabled || !!editor || index.origin !== 'c'} onClick={() => drop(index)}>{text.drop(index.name)}</button></div></article>)}</div></section><button type="button" disabled={draftDisabled || !!editor} onClick={() => openDesign()}>{text.add}</button></>}
    {editor && catalogue && <section aria-label={text.editor}><h3>{text.editor}</h3>{editor.manual && <><p className="warning-text">{text.manual}</p><label><input type="checkbox" aria-label={text.manualConfirm} checked={editor.confirmed} disabled={draftDisabled} onChange={event => { if (draft.editor === editor) change({ editor: { ...editor, confirmed: event.target.checked } }); }}/>{text.manualConfirm}</label></>}<Field label={text.name}><input aria-label={text.editing} value={editor.design.name} disabled={draftDisabled || !!editor.original} onChange={event => editDesign(editor, { ...editor.design, name: event.target.value })}/></Field><label><input type="checkbox" aria-label={text.unique} checked={editor.design.unique} disabled={draftDisabled} onChange={event => editDesign(editor, { ...editor.design, unique: event.target.checked })}/>{text.unique}</label>
      {editor.design.keys.map((key, index) => <div className="sqlite-index-key" key={index}><select aria-label={text.keyKind(index + 1)} value={key.kind} disabled={draftDisabled} onChange={event => editKey(editor, key, event.target.value === 'expression' ? { kind: 'expression', expression: '', order: key.order, ...(key.collation ? { collation: key.collation } : {}) } : { kind: 'column', name: catalogue.columns[0].name, order: key.order, ...(key.collation ? { collation: key.collation } : {}) })}><option value="column">{text.column}</option><option value="expression">{text.expression}</option></select>{key.kind === 'column' ? <select aria-label={text.keyColumn(index + 1)} value={key.name} disabled={draftDisabled} onChange={event => { if (catalogue.columns.some(column => column.name === event.target.value)) editKey(editor, key, { ...key, name: event.target.value }); }}>{catalogue.columns.map(column => <option key={column.name} value={column.name}>{column.name}</option>)}</select> : <input aria-label={text.keyExpression(index + 1)} value={key.expression} disabled={draftDisabled} onChange={event => editKey(editor, key, { ...key, expression: event.target.value })}/>}<select aria-label={text.keyOrder(index + 1)} value={key.order} disabled={draftDisabled} onChange={event => editKey(editor, key, { ...key, order: event.target.value === 'desc' ? 'desc' : 'asc' })}><option value="asc">{text.asc}</option><option value="desc">{text.desc}</option></select><select aria-label={text.keyCollation(index + 1)} value={key.collation ?? ''} disabled={draftDisabled} onChange={event => { if (event.target.value && !catalogue.collations.includes(event.target.value)) return; const { collation: _old, ...rest } = key; editKey(editor, key, { ...rest, ...(event.target.value ? { collation: event.target.value } : {}) }); }}><option value="">{text.inheritCollation}</option>{key.collation && !catalogue.collations.includes(key.collation) && <option value={key.collation} disabled>{key.collation} · {text.unknownCollation}</option>}{catalogue.collations.map(name => <option key={name} value={name}>{name}</option>)}</select><button type="button" aria-label={text.upKey(index + 1)} disabled={draftDisabled || index === 0} onClick={() => editDesign(editor, { ...editor.design, keys: moved(editor.design.keys, index, -1) })}>↑</button><button type="button" aria-label={text.downKey(index + 1)} disabled={draftDisabled || index === editor.design.keys.length - 1} onClick={() => editDesign(editor, { ...editor.design, keys: moved(editor.design.keys, index, 1) })}>↓</button><button type="button" aria-label={text.removeKey(index + 1)} disabled={draftDisabled || editor.design.keys.length <= 1} onClick={() => editDesign(editor, { ...editor.design, keys: editor.design.keys.filter(value => value !== key) })}>×</button></div>)}
      <button type="button" disabled={draftDisabled || editor.design.keys.length >= sqliteIndexesLimits.keys} onClick={() => editDesign(editor, { ...editor.design, keys: [...editor.design.keys, { kind: 'column', name: catalogue.columns[0].name, order: 'asc' }] })}>{text.addKey}</button><Field label={text.where}><textarea aria-label={text.where} value={editor.design.where ?? ''} disabled={draftDisabled} onChange={event => { const { where: _old, ...rest } = editor.design; editDesign(editor, { ...rest, ...(event.target.value.trim() ? { where: event.target.value } : {}) }); }}/></Field><div className="sqlite-index-actions"><button type="button" disabled={draftDisabled || editor.manual && !editor.confirmed} onClick={() => saveDesign(editor)}>{text.saveDesign}</button><button type="button" disabled={draftDisabled} onClick={() => { if (draft.editor === editor) change({ editor: undefined }); }}>{text.cancelDesign}</button></div></section>}
    {!!draft.groups.length && <section aria-label={text.actions}><h3>{text.actions}</h3><ol>{draft.groups.map((group, index) => <li key={group.id}>{group.label}<button type="button" aria-label={text.removeAction(index + 1)} disabled={draftDisabled} onClick={() => { if (draft.groups.includes(group)) change({ groups: draft.groups.filter(value => value !== group) }); }}>×</button></li>)}</ol><p className="warning-text">{text.dangerous}</p></section>}
    {previewed && <section><p>{text.previewHint}</p><p>{text.previewCounts(previewed.added, previewed.removed, previewed.sql.length)}</p><pre aria-label={text.previewTitle}>{previewed.sql.join('\n\n')}</pre>
      {confirmUnique && <label><input type="checkbox" disabled={disabled || previewExpired}
        checked={confirmedUniquePreview === previewed.previewId}
        onChange={event => { if (editable() && draft.preview === previewed) setConfirmedUniquePreview(event.target.checked ? previewed.previewId : undefined); }}/>
        {sqliteNetworkIndexesZh.confirmUnique}</label>}
      {confirmRemoval && <label><input type="checkbox" disabled={disabled || previewExpired}
        checked={confirmedRemovalPreview === previewed.previewId}
        onChange={event => { if (editable() && draft.preview === previewed) setConfirmedRemovalPreview(event.target.checked ? previewed.previewId : undefined); }}/>
        {sqliteNetworkIndexesZh.confirmRemoval}</label>}
      <Field label={text.confirmationHint(previewed.confirmation)}><input aria-label={text.confirmation} value={draft.confirmation} disabled={disabled || previewExpired} onChange={event => { if (editable() && draft.preview === previewed && Date.parse(previewed.expiresAt) > Date.now()) replace({ ...draft, confirmation: event.target.value }); }}/></Field></section>}
    {fact && <details aria-label={text.factTitle}><summary>{text.phases[fact.phase]}</summary><dl><dt>{text.factOperation}</dt><dd>{fact.operationId}</dd><dt>{text.factTarget}</dt><dd>{fact.target.connectionId} / {fact.target.database} / {fact.target.table}</dd><dt>{text.factRequested}</dt><dd>{fact.requestedStatements}</dd><dt>{text.factCompleted}</dt><dd>{fact.completedStatements}</dd></dl></details>}
    <ErrorBox message={!valid ? text.invalid : error}/>{catalogueExpired && <p className="warning-text">{previewed && !previewExpired ? text.catalogueExpiredPreview : text.catalogueExpired}</p>}{previewExpired && <ErrorBox message={text.previewExpired}/>} {message && <p role="status">{message}</p>}{progress && <p role="status">{progress.message}</p>}{busy && <Spinner text={text.loading}/>} {reread && <p>{text.reread}</p>}{discard && <p>{text.discard}</p>}
  </div><footer className="modal-footer">{discard ? <><button type="button" disabled={closing} onClick={() => { if (local()) setDiscard(false); }}>{text.keep}</button><button type="button" disabled={closing} onClick={() => close(true)}>{text.discardClose}</button></> : reread ? <><button type="button" disabled={disabled} onClick={() => { if (local()) setReread(false); }}>{text.keep}</button><button type="button" disabled={disabled} onClick={() => inspect(true)}>{text.discardRead}</button></> : <><button type="button" disabled={closing} onClick={() => close()}>{text.close}</button><span className="grow"/>{busy && renderedOperation && <button type="button" disabled={renderedOperation.resultReceived || renderedOperation.commitBoundary || renderedOperation.fact?.commitAcknowledged || renderedOperation.fact?.rollbackAcknowledged} title={renderedOperation.fact && (renderedOperation.resultReceived || renderedOperation.fact.commitAcknowledged || renderedOperation.fact.rollbackAcknowledged) ? sqliteIndexesFactMessage(renderedOperation.fact) : renderedOperation.commitBoundary ? text.commitBoundary : undefined} onClick={() => { if (local() && operation.current === renderedOperation) stop(renderedOperation); }}>{text.stop}</button>}<button type="button" disabled={draftDisabled || !draft.groups.length || !!editor} onClick={preview}>{text.preview}</button><button type="button" className="primary" disabled={disabled || !previewed || previewExpired || isReadOnly || catalogue?.readOnly || draft.confirmation !== previewed.confirmation || (confirmUnique && confirmedUniquePreview !== previewed.previewId) || (confirmRemoval && confirmedRemovalPreview !== previewed.previewId) || consumed.current.has(previewed.previewId)} onClick={apply}>{text.apply}</button></>}</footer></Modal>;
}
