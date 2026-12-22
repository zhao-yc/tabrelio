import { sqliteNetworkStructureZh as networkText } from '../locales/sqliteNetworkStructure.zh-CN';
import type { SqliteColumnRenameAction } from '../../shared/sqliteColumns';
import { useDesignerFieldFind } from './DesignerFieldFind';
import { SqliteForeignKeysEditor } from './SqliteForeignKeysEditor';
import { SqlitePrimaryKeyEditor } from './SqlitePrimaryKeyEditor';
import { SqliteUniqueEditor } from './SqliteUniqueEditor';
import { SqliteCheckEditor } from './SqliteCheckEditor';
import { openSqliteCheckForm, updateSqliteCheckForm, stageSqliteCheckForm, removeSqliteCheck, type SqliteCheckAction, type SqliteCheckForm } from '../sqliteCheckEditor';
import type { SqliteTableCheckEdit } from '../../shared/sqliteTableChecks';
import { sqliteCheckZh as checkText } from '../locales/sqliteCheck.zh-CN';
import { openSqliteUniqueForm, updateSqliteUniqueForm, stageSqliteUniqueForm, removeSqliteUnique, type SqliteUniqueAction, type SqliteUniqueForm } from '../sqliteUniqueEditor';
import type { SqliteTableUniqueEdit } from '../../shared/sqliteTableUnique';
import { sqliteUniqueZh as uniqueText } from '../locales/sqliteUnique.zh-CN';
import { openSqlitePrimaryKeyForm, updateSqlitePrimaryKeyForm, stageSqlitePrimaryKeyForm, removeSqlitePrimaryKey, type SqlitePrimaryKeyAction, type SqlitePrimaryKeyForm } from '../sqlitePrimaryKeyEditor';
import type { SqliteTablePrimaryKeyEdit } from '../../shared/sqliteTablePrimaryKey';
import { sqlitePrimaryKeyZh as primaryText } from '../locales/sqlitePrimaryKey.zh-CN';
import { openSqliteForeignKeyForm, updateSqliteForeignKeyForm, stageSqliteForeignKeyForm, removeSqliteForeignKey, type SqliteForeignKeyAction, type SqliteForeignKeyForm } from '../sqliteForeignKeyEditor';
import type { SqliteTableForeignKeyEdit } from '../../shared/sqliteTableForeignKeys';
import { sqliteForeignKeysZh as foreignText } from '../locales/sqliteForeignKeys.zh-CN';
import { inspectSqliteTableNotNull } from '../../shared/sqliteTableRebuildPlan';
import type { SqliteTableRebuildChange } from '../../shared/sqliteTableRebuild';
import type { SqliteTableCreateColumn, SqliteTableCreateDefault } from '../../shared/sqliteTableCreate';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ConnectionProfile, TaskEvent } from '../../shared/contracts';
import { sqliteTableRebuildFactMessage } from '../../shared/sqliteTableRebuildFact';
import { sqliteTableRebuildInspectSchema, sqliteTableRebuildPreviewSchema, sqliteTableRebuildInspectionSchema, sqliteTableRebuildPreviewOutputSchema, sqliteTableRebuildOutcomeSchema, sqliteTableRebuildFactSchema, assertSqliteTableRebuildFactTransition, type SqliteTableRebuildTarget, type SqliteTableRebuildInspectInput, type SqliteTableRebuildInspectOutput, type SqliteTableRebuildPreviewInput, type SqliteTableRebuildPreviewOutput, type SqliteTableRebuildApplyInput, type SqliteTableRebuildOutcome, type SqliteTableRebuildReleaseInput, type SqliteTableRebuildFact } from '../../shared/sqliteTableRebuild';
import { acquireWorkspaceBusy, useWorkspace, type WorkspaceBusyLease } from '../store';
import { assertSqliteTableRebuildTargetAvailable } from '../sqliteTableRebuildAvailability';
import { errorMessage, invoke, uid } from '../lib';
import { sqliteTableRebuildZh as text } from '../locales/sqliteTableRebuild.zh-CN';
import { SqliteTableRebuildFactSummary } from './SqliteTableRebuildFactSummary';
import { ErrorBox, Field, Modal, Spinner, UsageHelp } from './ui';
import '../sqliteTableRebuild.css';

export interface SqliteTableRebuildServices {
  inspect(input: SqliteTableRebuildInspectInput): Promise<SqliteTableRebuildInspectOutput>;
  preview(input: SqliteTableRebuildPreviewInput): Promise<SqliteTableRebuildPreviewOutput>;
  apply(input: SqliteTableRebuildApplyInput): Promise<SqliteTableRebuildOutcome>;
  release(input: SqliteTableRebuildReleaseInput): Promise<void>; cancel(taskId: string): Promise<unknown>;
  subscribe(listener: (event: TaskEvent) => void): () => void;
}
export const sqliteTableRebuildServices: SqliteTableRebuildServices = {
  inspect: input => invoke('sqlite.tableRebuild.inspect', input), preview: input => invoke('sqlite.tableRebuild.preview', input), apply: input => invoke('sqlite.tableRebuild.apply', input), release: input => invoke('sqlite.tableRebuild.release', input), cancel: taskId => invoke('query.cancel', { taskId }), subscribe: listener => window.dbark.onTask(listener),
};
export type SqliteTableRebuildSelection = { changes: SqliteTableRebuildChange[]; additions: SqliteTableCreateColumn[]; columnRenames?: SqliteColumnRenameAction[] };
interface Props { target: SqliteTableRebuildTarget; targetVersion: number; services?: SqliteTableRebuildServices;
  selection?: SqliteTableRebuildSelection; beforeWriteCheck?(taskId: string): Promise<void>;
  onClose(): void; onDirtyChange?(dirty: boolean): void; onApplied?(outcome: SqliteTableRebuildOutcome, version: number): void; onExecutionUncertain?(target: SqliteTableRebuildTarget): void; }
type Risk = 'rename' | 'data' | 'dependencies' | 'space' | 'order' | 'foreign' | 'primary' | 'unique' | 'check' | 'notNull';
type Draft = { checkEdits?: SqliteTableCheckEdit[]; checkForm?: SqliteCheckForm; uniqueEdits?: SqliteTableUniqueEdit[]; uniqueForm?: SqliteUniqueForm; primaryKeyEdit?: SqliteTablePrimaryKeyEdit; primaryForm?: SqlitePrimaryKeyForm; foreignKeyEdits?: SqliteTableForeignKeyEdit[]; foreignForm?: SqliteForeignKeyForm; catalogue?: SqliteTableRebuildInspectOutput; selectedColumn: string; fieldEpoch: object; columnOrder: string[]; changes: SqliteTableRebuildChange[]; acknowledgements: Risk[]; preview?: SqliteTableRebuildPreviewOutput; confirmation: string; outcome?: SqliteTableRebuildOutcome; fact?: SqliteTableRebuildFact; locked: boolean };
type Operation = { kind: 'inspect' | 'preview' | 'apply'; id: string; draft: Draft; lifetime: object; expectedStatements?: number; lease?: WorkspaceBusyLease; tableLeases: { id: string; lease: WorkspaceBusyLease }[]; acquiring: boolean; sent: boolean; cancelled: boolean; commitBoundary: boolean; resultReceived?: boolean; fact?: SqliteTableRebuildFact; promise?: Promise<void>; cancel?: Promise<void>; committed?: SqliteTableRebuildOutcome; uncertain?: boolean };
/** 修改已有列类型、受限默认值与真实列顺序；COMMIT和全量后验均确认后才刷新。 */
export function SqliteTableRebuildDialog({ target, targetVersion, selection, beforeWriteCheck, onClose, onDirtyChange, onApplied, onExecutionUncertain, services = sqliteTableRebuildServices }: Props) {
  const fileKey = (profile: ConnectionProfile | undefined) => JSON.stringify(profile?.dialect === 'sqlite' ? [profile.sqlite.filePath, profile.sqlite.readOnly, profile.sqlite.busyTimeoutMs, profile.pendingFiles] : null);
  const fixed = useRef({ target: Object.freeze({ ...target }), inputTarget: target, version: targetVersion, profileKey: fileKey(useWorkspace.getState().connections.find(value => value.id === target.connectionId)), profile: useWorkspace.getState().connections.find(value => value.id === target.connectionId), services, selection, beforeWriteCheck, onClose, onDirtyChange, onApplied, onExecutionUncertain, key: 'sqlite-table-rebuild:' + uid() }).current;
  const [draft, setDraft] = useState<Draft>({ selectedColumn: '', fieldEpoch: {}, columnOrder: [], changes: [], acknowledgements: [], confirmation: '', locked: false }), live = useRef(draft); live.current = draft;
  const [busy, setBusy] = useState(false), [closing, setClosing] = useState(false), [discard, setDiscard] = useState(false), [reread, setReread] = useState(false), [error, setError] = useState(''), [message, setMessage] = useState(''), [progress, setProgress] = useState<TaskEvent>(), [timeRevision, tick] = useState(0);
  const lifetime = useRef<object | null>(null), invalid = useRef(false), closed = useRef(false), operation = useRef<Operation | undefined>(undefined), consumed = useRef(new Set<string>()), sourceEpoch = useRef(0);
  const propsNow = useRef({ target, targetVersion, services }); propsNow.current = { target, targetVersion, services };
  const observed = useRef({ target, targetKey: JSON.stringify([target.connectionId, target.database, target.table]), targetVersion, services, profile: fixed.profile, profileKey: fixed.profileKey, version: targetVersion });
  const catalogues = useRef(new Set<string>()), previews = useRef(new Set<string>()), releasing = useRef(new Map<string, Promise<void>>());
  const ticket = {}, rendered = useRef<object | undefined>(undefined);
  const sameTarget = (value: SqliteTableRebuildTarget) => value.connectionId === fixed.target.connectionId && value.database === fixed.target.database && value.table === fixed.target.table;
  /** 表重建改变原文件目录和快照，写请求期间同步保护全部main表页及布局草稿。 */
  function tableTabs() { return useWorkspace.getState().settings.tabs.filter(tab => tab.kind === 'table' && tab.connectionId === fixed.target.connectionId && tab.database === 'main'); }
  /** 同步订阅留下永久墓碑；profile、版本、props引用或内容ABA都不能重新授权。 */
  function current(): boolean {
    const now = useWorkspace.getState(), profile = now.connections.find(value => value.id === fixed.target.connectionId), version = now.connectionVersions[fixed.target.connectionId] ?? 0, props = propsNow.current, before = observed.current, targetKey = JSON.stringify([props.target.connectionId, props.target.database, props.target.table]);
    if (before.target !== props.target || before.targetKey !== targetKey || before.targetVersion !== props.targetVersion || before.services !== props.services || before.profile !== profile || before.profileKey !== fileKey(profile) || before.version !== version) { observed.current = { ...props, targetKey, profile, profileKey: fileKey(profile), version }; sourceEpoch.current++; }
    if (props.target !== fixed.inputTarget || !sameTarget(props.target) || props.targetVersion !== fixed.version || props.services !== fixed.services || profile !== fixed.profile || fileKey(profile) !== fixed.profileKey || version !== fixed.version || fixed.profile?.dialect !== 'sqlite' || fixed.target.database !== 'main') invalid.current = true;
    const op = operation.current;
    if (op?.lease && !op.acquiring && (!op.lease.owns() || op.tableLeases.some(item => !item.lease.owns()))) invalid.current = true;
    if (op?.kind === 'apply' && !op.acquiring) { const tabs = tableTabs(); if (tabs.length !== op.tableLeases.length || tabs.some(tab => !op.tableLeases.some(item => item.id === tab.id) || now.dirtyTabs[tab.id] || now.tableLayoutDrafts[tab.id])) invalid.current = true; }
    return !!lifetime.current && !closed.current && !invalid.current;
  }
  const local = () => !!lifetime.current && rendered.current === ticket && live.current === draft && !closed.current;
  const editable = () => local() && current() && !operation.current && !closing && !draft.locked;
  const catalogueUsable = () => !!draft.catalogue && Date.parse(draft.catalogue.expiresAt) > Date.now();
  function report(reason: unknown): void { if (lifetime.current) setError(errorMessage(reason)); else useWorkspace.getState().notify(errorMessage(reason), true); }
  /** 原顺序恢复后不发送冗余order；名称按真实目录逐项准确比较，包含生成字段。 */
  function orderChanged(value: Draft): boolean { return !!value.catalogue && (value.columnOrder.length !== value.catalogue.columns.length || value.columnOrder.some((name, index) => name !== value.catalogue!.columns[index]?.name)); }
  function requiredRisks(value?: SqliteTableRebuildPreviewOutput): Risk[] { return ['data', 'dependencies', 'space', ...(value?.renamedColumns ? ['rename' as const] : []), ...(value?.changedOrder ? ['order' as const] : []), ...(value?.changedForeignKeys ? ['foreign' as const] : []), ...(value?.changedPrimaryKey ? ['primary' as const] : []), ...(value?.changedUniques ? ['unique' as const] : []), ...(value?.changedChecks ? ['check' as const] : []), ...(value?.changedNotNull ? ['notNull' as const] : [])]; }
  const riskLabel = (item: Risk) => item === 'rename' ? networkText.confirmRename : item === 'notNull' ? text.notNullRisk : item === 'order' ? text.orderRisk : item === 'foreign' ? foreignText.risk : item === 'primary' ? primaryText.risk : item === 'unique' ? uniqueText.risk : item === 'check' ? checkText.risk : text.riskLabels[item];
  function replace(value: Draft): void { live.current = value; fixed.onDirtyChange?.(!value.outcome?.fact.commitAcknowledged && (!!value.preview || value.changes.length > 0 || !!value.foreignKeyEdits?.length || !!value.foreignForm || !!value.primaryKeyEdit || !!value.primaryForm || !!value.uniqueEdits?.length || !!value.uniqueForm || !!value.checkEdits?.length || !!value.checkForm || orderChanged(value) || !!value.acknowledgements.length || !!value.confirmation || value.locked)); setDraft(value); }
  /** 准确cap在release成功前保留责任；并发/迟到收尾共用同一Promise。 */
  async function releaseOne(kind: 'catalogueId' | 'previewId', id: string): Promise<void> { const key = kind + ':' + id; let pending = releasing.current.get(key); if (!pending) { pending = Promise.resolve().then(() => fixed.services.release({ [kind]: id })).then(() => { (kind === 'catalogueId' ? catalogues.current : previews.current).delete(id); }); releasing.current.set(key, pending); } try { await pending; } finally { if (releasing.current.get(key) === pending) releasing.current.delete(key); } }
  async function releaseAll(): Promise<void> { for (const id of [...previews.current]) await releaseOne('previewId', id); for (const id of [...catalogues.current]) await releaseOne('catalogueId', id); }
  /** 输入事件读取最新live草稿；连续两次原生input不依赖尚未提交的render票据。 */
  function inputCurrent(epoch?: object): boolean { const value = live.current; return current() && !closed.current && !operation.current && !closing && !value.locked && (!epoch || value.fieldEpoch === epoch); }
  function invalidatePreview(value: Draft): void { const old = live.current.preview; replace({ ...value, preview: undefined, confirmation: '', acknowledgements: [], outcome: undefined, fact: undefined }); if (old) void releaseOne('previewId', old.previewId).catch(report); setError(''); setMessage(''); }
  /** 本地外键表单随父草稿保护；连续输入按表单/映射身份更新，预览与原文始终由Main再核。 */
  function foreignAction(action: SqliteForeignKeyAction): void {
    const value = live.current, catalogue = value.catalogue; if (!catalogue || value.primaryForm || value.uniqueForm || value.checkForm || Date.parse(catalogue.expiresAt) <= Date.now()) return;
    try {
      const edits = value.foreignKeyEdits ?? [];
      if ('token' in action) {
        if (!inputCurrent() || !value.foreignForm || value.foreignForm.token !== action.token) return;
        if (action.kind === 'stage') { if (!editable()) return; const next = stageSqliteForeignKeyForm(catalogue, edits, value.foreignForm, value.primaryKeyEdit || value.uniqueEdits?.length || value.checkEdits?.length ? { primaryKeyEdit: value.primaryKeyEdit, uniqueEdits: value.uniqueEdits?.length ? value.uniqueEdits : undefined, checkEdits: value.checkEdits?.length ? value.checkEdits : undefined, changes: value.changes } : undefined); invalidatePreview({ ...value, foreignKeyEdits: next, foreignForm: undefined }); }
        else if (action.kind === 'cancel') invalidatePreview({ ...value, foreignForm: undefined });
        else invalidatePreview({ ...value, foreignForm: updateSqliteForeignKeyForm(value.foreignForm, action, uid) });
        return;
      }
      if (!editable() || value.foreignForm) return;
      if (action.kind === 'open') invalidatePreview({ ...value, foreignForm: openSqliteForeignKeyForm(catalogue, edits, action, uid) });
      else if (action.kind === 'remove') invalidatePreview({ ...value, foreignKeyEdits: removeSqliteForeignKey(catalogue, edits, action.ordinal, value.primaryKeyEdit || value.uniqueEdits?.length || value.checkEdits?.length ? { primaryKeyEdit: value.primaryKeyEdit, uniqueEdits: value.uniqueEdits?.length ? value.uniqueEdits : undefined, checkEdits: value.checkEdits?.length ? value.checkEdits : undefined, changes: value.changes } : undefined) });
      else { if (!edits.includes(action.edit)) return; invalidatePreview({ ...value, foreignKeyEdits: edits.filter(edit => edit !== action.edit) }); }
    } catch (reason) { report(reason); }
  }
  /** 主外键输入互斥，已暂存补丁可以共存；只在明确预览时向Main发送整批结构。 */
  function primaryAction(action: SqlitePrimaryKeyAction): void {
    const value = live.current, catalogue = value.catalogue; if (!catalogue || value.foreignForm || value.uniqueForm || value.checkForm || Date.parse(catalogue.expiresAt) <= Date.now()) return;
    try {
      if ('token' in action) {
        if (!inputCurrent() || value.primaryForm?.token !== action.token) return;
        if (action.kind === 'stage') { if (!editable()) return; invalidatePreview({ ...value, primaryKeyEdit: stageSqlitePrimaryKeyForm(catalogue, value.primaryKeyEdit, value.primaryForm), primaryForm: undefined }); }
        else if (action.kind === 'cancel') invalidatePreview({ ...value, primaryForm: undefined });
        else invalidatePreview({ ...value, primaryForm: updateSqlitePrimaryKeyForm(value.primaryForm, action, uid) });
        return;
      }
      if (!editable() || value.primaryForm || action.expected !== value.primaryKeyEdit) return;
      if (action.kind === 'open') invalidatePreview({ ...value, primaryForm: openSqlitePrimaryKeyForm(catalogue, value.primaryKeyEdit, uid) });
      else if (action.kind === 'remove') invalidatePreview({ ...value, primaryKeyEdit: removeSqlitePrimaryKey(catalogue) });
      else if (value.primaryKeyEdit) invalidatePreview({ ...value, primaryKeyEdit: undefined });
    } catch (reason) { report(reason); }
  }
  /** UNIQUE输入与主外键输入互斥，已暂存草稿共同预览；旧按钮或表单令牌不改后继草稿。 */
  function uniqueAction(action: SqliteUniqueAction): void {
    const value = live.current, catalogue = value.catalogue; if (!catalogue || value.primaryForm || value.foreignForm || value.checkForm || Date.parse(catalogue.expiresAt) <= Date.now()) return;
    try {
      const edits = value.uniqueEdits ?? [];
      if ('token' in action) {
        if (!inputCurrent() || value.uniqueForm?.token !== action.token) return;
        if (action.kind === 'stage') { if (!editable()) return; invalidatePreview({ ...value, uniqueEdits: stageSqliteUniqueForm(catalogue, edits, value.uniqueForm), uniqueForm: undefined }); }
        else if (action.kind === 'cancel') invalidatePreview({ ...value, uniqueForm: undefined });
        else invalidatePreview({ ...value, uniqueForm: updateSqliteUniqueForm(value.uniqueForm, action, uid) });
        return;
      }
      if (!editable() || value.uniqueForm) return;
      if (action.kind === 'open') invalidatePreview({ ...value, uniqueForm: openSqliteUniqueForm(catalogue, edits, action, uid) });
      else if (action.kind === 'remove') invalidatePreview({ ...value, uniqueEdits: removeSqliteUnique(catalogue, edits, action.ordinal) });
      else { if (!edits.includes(action.edit)) return; invalidatePreview({ ...value, uniqueEdits: edits.filter(edit => edit !== action.edit) }); }
    } catch (reason) { report(reason); }
  }
  /** CHECK表单同主外键/UNIQUE互斥；按live令牌连续输入，旧草稿事件不能落到后继输入。 */
  function checkAction(action: SqliteCheckAction): void {
    const value = live.current, catalogue = value.catalogue; if (!catalogue || value.primaryForm || value.foreignForm || value.uniqueForm || Date.parse(catalogue.expiresAt) <= Date.now()) return;
    try {
      const edits = value.checkEdits ?? [];
      if ('token' in action) {
        if (!inputCurrent() || value.checkForm?.token !== action.token) return;
        if (action.kind === 'stage') { if (!editable()) return; invalidatePreview({ ...value, checkEdits: stageSqliteCheckForm(catalogue, edits, value.checkForm), checkForm: undefined }); }
        else if (action.kind === 'cancel') invalidatePreview({ ...value, checkForm: undefined });
        else invalidatePreview({ ...value, checkForm: updateSqliteCheckForm(value.checkForm, action) });
        return;
      }
      if (!editable() || value.checkForm) return;
      if (action.kind === 'open') invalidatePreview({ ...value, checkForm: openSqliteCheckForm(catalogue, edits, action, uid) });
      else if (action.kind === 'remove') invalidatePreview({ ...value, checkEdits: removeSqliteCheck(catalogue, edits, action.ordinal) });
      else { if (!edits.includes(action.edit)) return; invalidatePreview({ ...value, checkEdits: edits.filter(edit => edit !== action.edit) }); }
    } catch (reason) { report(reason); }
  }
  function selectColumn(name: string): void { if (!editable() || !catalogueUsable() || !draft.catalogue?.columns.some(column => column.name === name)) return; replace({ ...draft, selectedColumn: name, fieldEpoch: {} }); }
  /** 只替换当前列指定属性；keep删除补丁，none移除DEFAULT，notNull=false必须保留为明确移除。 */
  function updateColumn(patch: Partial<Pick<SqliteTableRebuildChange, 'declaredType' | 'default' | 'notNull'>>, remove?: 'declaredType' | 'default' | 'notNull', epoch = draft.fieldEpoch): void {
    if (!inputCurrent(epoch)) return; const value = live.current, catalogue = value.catalogue; if (!catalogue || Date.parse(catalogue.expiresAt) <= Date.now()) return;
    const column = catalogue.columns.find(item => item.name === value.selectedColumn); if (!column || column.hidden !== 0 && (remove === 'default' || patch.default !== undefined)) return;
    const changed = { ...(value.changes.find(item => item.column === column.name) ?? { column: column.name }), ...patch }; if (remove) delete changed[remove];
    const remaining = value.changes.filter(item => item.column !== column.name); if (Object.hasOwn(changed, 'declaredType') || Object.hasOwn(changed, 'default') || Object.hasOwn(changed, 'notNull')) remaining.push(changed);
    remaining.sort((left, right) => catalogue.columns.findIndex(item => item.name === left.column) - catalogue.columns.findIndex(item => item.name === right.column));
    invalidatePreview({ ...value, changes: remaining });
  }
  /** 移动只累计本地完整排列，必须再次由Main生成真实重建计划；旧按钮不能修改后继草稿。 */
  function moveColumn(name: string, direction: -1 | 1): void {
    if (!editable() || !catalogueUsable()) return; const order = [...draft.columnOrder], index = order.indexOf(name), next = index + direction;
    if (index < 0 || next < 0 || next >= order.length) return; [order[index], order[next]] = [order[next]!, order[index]!];
    invalidatePreview({ ...draft, columnOrder: order, fieldEpoch: {} });
  }
  function resetOrder(): void { if (!editable() || !catalogueUsable() || !draft.catalogue || !orderChanged(draft)) return; invalidatePreview({ ...draft, columnOrder: draft.catalogue.columns.map(column => column.name), fieldEpoch: {} }); }
  function setDefaultKind(kind: string): void { if (!editable() || !Object.hasOwn(text.defaultKinds, kind)) return; const value: SqliteTableCreateDefault = ['text', 'integer', 'real', 'blob'].includes(kind) ? { kind: kind as 'text' | 'integer' | 'real' | 'blob', value: '' } : { kind: kind as 'none' | 'null' | 'current-date' | 'current-time' | 'current-timestamp' }; updateColumn({ default: value }); replace({ ...live.current, fieldEpoch: {} }); }
  function removeColumnChange(name: string): void { if (!editable() || !catalogueUsable()) return; invalidatePreview({ ...draft, fieldEpoch: {}, changes: draft.changes.filter(item => item.column !== name) }); }
  function begin(kind: Operation['kind'], pending = draft): Operation | undefined {
    if (!editable()) return; const op: Operation = { kind, id: uid(), draft: pending, lifetime: lifetime.current!, ...(kind === 'apply' ? { expectedStatements: pending.preview?.sql.length } : {}), tableLeases: [], acquiring: true, sent: false, cancelled: false, commitBoundary: false }; operation.current = op;
    try {
      assertSqliteTableRebuildTargetAvailable(fixed.target, useWorkspace.getState());
      op.lease = acquireWorkspaceBusy(fixed.key);
      // 所有页面占用同步取得后才允许发送写请求，途中失效不留下部分占用。
      if (kind === 'apply') for (const tab of tableTabs()) op.tableLeases.push({ id: tab.id, lease: acquireWorkspaceBusy(tab.id) });
      op.acquiring = false; if (!current()) throw Error(text.invalid); if (pending !== draft) replace(pending); setBusy(true); setError(''); setMessage(''); setProgress(undefined); return op;
    } catch (reason) { operation.current = undefined; for (const item of op.tableLeases) item.lease.release(); op.lease?.release(); report(reason); }
  }
  const accepts = (op: Operation) => operation.current === op && lifetime.current === op.lifetime && live.current === op.draft && current() && !op.cancelled;
  /** 来源复核可取消，失败时尚未向 SQLite 发送写入。 */
  async function verifySource(op: Operation): Promise<boolean> {
    if (!accepts(op)) return false;
    if (!fixed.beforeWriteCheck) return true;
    op.sent = true;
    try { await fixed.beforeWriteCheck(op.id); }
    finally { op.sent = false; }
    return accepts(op);
  }
  /** COMMIT单向边界同步关闭所有旧stop、关闭和卸载的取消路径。 */
  function stop(op = operation.current): void { if (!op || operation.current !== op || op.cancelled || op.resultReceived || op.commitBoundary || op.fact?.commitAcknowledged || op.fact?.rollbackAcknowledged) return; op.cancelled = true; if (op.sent) op.cancel = Promise.resolve().then(() => fixed.services.cancel(op.id)).then(() => undefined).catch(report); if (lifetime.current) setMessage(text.cancelling); }
  /** 仅原请求已结束且Main强事实已通过原目标/计数/转换时兜底；错误回包本身不能提供ACK。 */
  function reconcileAcknowledged(op: Operation): boolean {
    if (op.kind !== 'apply' || !op.resultReceived) return false;
    const parsed = sqliteTableRebuildFactSchema.safeParse(op.fact);
    if (!parsed.success || !sameTarget(parsed.data.target) || parsed.data.requestedStatements !== op.expectedStatements || !parsed.data.commitAcknowledged && !parsed.data.rollbackAcknowledged) return false;
    const fact = parsed.data, existing = live.current.outcome;
    const result = op.committed ?? (existing && JSON.stringify(existing.fact) === JSON.stringify(fact) ? existing : sqliteTableRebuildOutcomeSchema.parse({ operationId: fact.operationId, target: fact.target, outcome: fact.commitAcknowledged ? 'committed' : 'rolled-back', fact, message: sqliteTableRebuildFactMessage(fact), definitionVerified: false }));
    op.uncertain = fact.commitAcknowledged && !result.definitionVerified; if (fact.commitAcknowledged) op.committed = result;
    if (lifetime.current === op.lifetime) { if (live.current.outcome !== result) replace({ ...live.current, preview: undefined, confirmation: '', outcome: result, fact: result.fact, locked: fact.commitAcknowledged }); setMessage(fact.commitAcknowledged ? text.committed : result.message); }
    return true;
  }
  async function finish(op: Operation): Promise<void> {
    let wait: Promise<void> | undefined; do { wait = op.cancel; if (wait) await wait; } while (wait !== op.cancel);
    reconcileAcknowledged(op);
    if (operation.current === op) operation.current = undefined; for (const item of op.tableLeases) item.lease.release(); op.lease?.release(); if (lifetime.current === op.lifetime) setBusy(false);
    if (op.committed?.definitionVerified) { current(); if (lifetime.current && !invalid.current) { try { fixed.onApplied?.(op.committed, fixed.version); } catch (reason) { report(reason); } } else useWorkspace.getState().notify(text.committedStale, true); }
    if (op.uncertain) try { fixed.onExecutionUncertain?.(fixed.target); } catch (reason) { report(reason); }
    if (!lifetime.current) void releaseAll().catch(report);
  }
  /** 刷新前明确放弃整组草稿；撤销旧cap与草稿是同步动作，取消不复活旧预览。 */
  function inspect(confirmed = false): void {
    if (!editable()) return; if (!confirmed && (draft.changes.length || draft.foreignKeyEdits?.length || draft.foreignForm || draft.primaryKeyEdit || draft.primaryForm || draft.uniqueEdits?.length || draft.uniqueForm || draft.checkEdits?.length || draft.checkForm || orderChanged(draft) || draft.preview || draft.acknowledgements.length || draft.confirmation)) { setReread(true); return; }
    const parsed = sqliteTableRebuildInspectSchema.safeParse({ ...fixed.target, taskId: uid() }); if (!parsed.success) { setError(text.invalid); return; }
    const op = begin('inspect', { selectedColumn: '', fieldEpoch: {}, columnOrder: [], changes: [], acknowledgements: [], confirmation: '', locked: false }); if (!op) return; setReread(false);
    op.promise = (async () => { try { await releaseAll(); if (!accepts(op)) return; op.sent = true; const raw = await fixed.services.inspect({ ...parsed.data, taskId: op.id }); if (typeof raw?.catalogueId === 'string') catalogues.current.add(raw.catalogueId); const value = sqliteTableRebuildInspectionSchema.parse(raw); if (!accepts(op)) { await releaseOne('catalogueId', value.catalogueId); return; } if (!sameTarget(value.target) || value.readOnly !== (fixed.profile?.dialect === 'sqlite' && fixed.profile.sqlite.readOnly) || Date.parse(value.expiresAt) <= Date.now()) { await releaseOne('catalogueId', value.catalogueId); throw Error(text.response); } replace({ ...op.draft, catalogue: value, changes: fixed.selection?.changes ?? [], columnOrder: value.columns.map(column => column.name), selectedColumn: value.columns[0]?.name ?? '' }); } catch (reason) { if (lifetime.current === op.lifetime && !op.cancelled) report(reason); } finally { await finish(op); } })();
  }
  function preview(): void {
    if (!editable() || !draft.catalogue || !catalogueUsable() || draft.foreignForm || draft.primaryForm || draft.uniqueForm || draft.checkForm) return;
    const parsed = sqliteTableRebuildPreviewSchema.safeParse({
      catalogueId: draft.catalogue.catalogueId, changes: draft.changes, taskId: uid(),
      ...(fixed.selection?.columnRenames?.length ? { columnRenames: fixed.selection.columnRenames } : {}),
      ...(fixed.selection?.additions.length ? { additions: fixed.selection.additions } : {}),
      ...(draft.checkEdits?.length ? { checkEdits: draft.checkEdits } : {}),
      ...(draft.primaryKeyEdit ? { primaryKeyEdit: draft.primaryKeyEdit } : {}),
      ...(draft.uniqueEdits?.length ? { uniqueEdits: draft.uniqueEdits } : {}),
      ...(draft.foreignKeyEdits?.length ? { foreignKeyEdits: draft.foreignKeyEdits } : {}),
      ...(orderChanged(draft) ? { columnOrder: draft.columnOrder } : {}),
    });
    if (!parsed.success) { setError(text.designInvalid); return; }
    const op = begin('preview', { ...draft, preview: undefined, confirmation: '', acknowledgements: [], outcome: undefined, fact: undefined });
    if (!op) return;
    op.promise = (async () => {
      let received: string | undefined;
      try {
        for (const id of [...previews.current]) await releaseOne('previewId', id);
        if (!accepts(op) || (fixed.beforeWriteCheck && !await verifySource(op))) return;
        op.sent = true;
        const input = { ...parsed.data, taskId: op.id };
        const raw = await fixed.services.preview(input);
        if (typeof raw?.previewId === 'string') {
          received = raw.previewId;
          previews.current.add(raw.previewId);
        }
        const checked = sqliteTableRebuildPreviewOutputSchema.safeParse(raw);
        if (!checked.success) throw Error(text.response);
        const value = checked.data;
        if (!accepts(op)) { await releaseOne('previewId', value.previewId); return; }
        if (!sameTarget(value.target) || value.catalogueId !== input.catalogueId || Date.parse(value.expiresAt) <= Date.now() ||
          (value.changedOrder === true) !== !!input.columnOrder || value.changedForeignKeys !== input.foreignKeyEdits?.length ||
          (value.changedPrimaryKey === true) !== !!input.primaryKeyEdit || value.changedUniques !== input.uniqueEdits?.length ||
          value.renamedColumns !== input.columnRenames?.length ||
          value.changedChecks !== input.checkEdits?.length || value.addedColumns !== input.additions?.length ||
          value.changedNotNull !== (input.changes.filter(item => item.notNull !== undefined).length || undefined) ||
          value.changedTypes !== input.changes.filter(item => item.declaredType !== undefined).length ||
          value.changedDefaults !== input.changes.filter(item => item.default !== undefined).length) throw Error(text.response);
        replace({ ...op.draft, preview: value });
      } catch (reason) {
        if (received && previews.current.has(received)) await releaseOne('previewId', received).catch(report);
        if (lifetime.current === op.lifetime && !op.cancelled) report(reason);
      } finally { await finish(op); }
    })();
  }
  /** 原预览仅消费一次，真实回执保留到关闭；失败可重新预览，unknown与ACK永久锁原批。 */
  function apply(): void {
    const chosen = draft.preview; if (!editable() || draft.foreignForm || draft.primaryForm || draft.uniqueForm || draft.checkForm || !chosen || fixed.profile?.dialect !== 'sqlite' || fixed.profile.sqlite.readOnly || draft.catalogue?.readOnly || draft.confirmation !== chosen.confirmation || requiredRisks(chosen).some(item => !draft.acknowledgements.includes(item)) || Date.parse(chosen.expiresAt) <= Date.now() || consumed.current.has(chosen.previewId)) return;
    const op = begin('apply'); if (!op) return; consumed.current.add(chosen.previewId);
    op.promise = (async () => {
      try {
        if (!accepts(op) || (fixed.beforeWriteCheck && !await verifySource(op))) return;
        op.sent = true;
        const value = sqliteTableRebuildOutcomeSchema.parse(await fixed.services.apply({ previewId: chosen.previewId, taskId: op.id, confirmation: chosen.confirmation }));
        if (!sameTarget(value.target) || value.fact.requestedStatements !== op.expectedStatements) throw Error(text.response);
        if (op.fact) assertSqliteTableRebuildFactTransition(op.fact, value.fact);
        op.fact = value.fact; op.resultReceived = true;
        if (value.fact.commitMayHaveBeenSent || value.outcome === 'unknown') op.commitBoundary = true;
        if (value.fact.commitAcknowledged) { op.committed = value; op.uncertain = !value.definitionVerified; } else if (value.outcome === 'unknown') op.uncertain = true;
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
  /** 关闭可取消只读/尚未提交阶段；COMMIT边界后仍等原Promise，绝不假报撤销。 */
  function close(confirmed = false): void { if (!local() || closing) return; if (!confirmed && (!draft.outcome?.fact.commitAcknowledged && (draft.preview || draft.changes.length || draft.foreignKeyEdits?.length || draft.foreignForm || draft.primaryKeyEdit || draft.primaryForm || draft.uniqueEdits?.length || draft.uniqueForm || draft.checkEdits?.length || draft.checkForm || orderChanged(draft) || draft.acknowledgements.length || draft.confirmation || draft.locked || operation.current))) { setDiscard(true); return; } const token = lifetime.current, epoch = sourceEpoch.current, op = operation.current; closed.current = true; setClosing(true); stop(op); void (async () => { if (op?.promise) await op.promise; if (op?.cancel) await op.cancel; await releaseAll(); if (lifetime.current === token && sourceEpoch.current === epoch) { fixed.onDirtyChange?.(false); fixed.onClose(); } })().catch(reason => { closed.current = false; if (lifetime.current) setClosing(false); report(reason); }); }
  useLayoutEffect(() => { rendered.current = ticket; return () => { if (rendered.current === ticket) rendered.current = undefined; }; });
  useEffect(() => { const token = {}; lifetime.current = token; const observe = () => { if (!current()) { stop(); tick(value => value + 1); } }; const unsubscribe = useWorkspace.subscribe(observe), tasks = fixed.services.subscribe(event => { const op = operation.current; if (!op || event.taskId !== op.id) return; if (op.kind === 'apply' && event.sqliteTableRebuild) { if (event.sqliteTableRebuildOperation !== 'apply') return; const parsed = sqliteTableRebuildFactSchema.safeParse(event.sqliteTableRebuild); if (!parsed.success || !sameTarget(parsed.data.target) || parsed.data.requestedStatements !== op.expectedStatements) return; try { if (op.fact) assertSqliteTableRebuildFactTransition(op.fact, parsed.data); } catch { return; } op.fact = parsed.data; if (parsed.data.commitMayHaveBeenSent || parsed.data.phase === 'unknown') op.commitBoundary = true; if (lifetime.current) { const next = { ...live.current, fact: parsed.data }; live.current = next; op.draft = next; setDraft(next); } if (op.resultReceived) reconcileAcknowledged(op); } if (!current()) stop(op); if (lifetime.current) { setProgress(event); /* 原Promise回包或事件已验证的ACK高于任何迟到进度，release仍在途也不能降级。 */ if (op.fact?.commitAcknowledged) setMessage(text.committed); else if (op.fact?.rollbackAcknowledged) setMessage(live.current.outcome && JSON.stringify(live.current.outcome.fact) === JSON.stringify(op.fact) ? live.current.outcome.message : sqliteTableRebuildFactMessage(op.fact)); else if (op.resultReceived && op.uncertain) setMessage(text.unknown); else if (op.commitBoundary) setMessage(text.commitBoundary); } }); observe(); tick(value => value + 1); return () => { unsubscribe(); tasks(); if (lifetime.current === token) lifetime.current = null; stop(); if (!operation.current) void releaseAll().catch(report); fixed.onDirtyChange?.(false); }; }, []);
  const valid = current(), disabled = busy || closing || !valid || draft.locked, catalogue = draft.catalogue, previewed = draft.preview, catalogueExpired = !!catalogue && Date.parse(catalogue.expiresAt) <= Date.now(), previewExpired = !!previewed && Date.parse(previewed.expiresAt) <= Date.now(), renderedOperation = operation.current;
  useEffect(() => { if (!valid) stop(); }, [valid]);
  useEffect(() => { const now = Date.now(), times = [catalogue?.expiresAt, previewed?.expiresAt].filter((value): value is string => !!value).map(Date.parse).filter(value => value > now); if (!times.length) return; const timer = setTimeout(() => tick(value => value + 1), Math.max(1, Math.min(...times) - now + 1)); return () => clearTimeout(timer); }, [catalogue, previewed, timeRevision]);
  useEffect(() => {
    if (valid && fixed.selection) inspect();
  }, [valid]);
  const draftDisabled = disabled || catalogueExpired, fact = draft.fact, isReadOnly = fixed.profile?.dialect === 'sqlite' && fixed.profile.sqlite.readOnly;
  const selected = catalogue?.columns.find(column => column.name === draft.selectedColumn), selectedChange = draft.changes.find(item => item.column === draft.selectedColumn), fieldEpoch = draft.fieldEpoch;
  // 显式声明与native标记分别展示；解析失败不猜测NULL能力，也不丢失其他草稿。
  const notNullSource = useMemo(() => { if (!catalogue) return null; try { return inspectSqliteTableNotNull({ table: catalogue.target.table, tableSql: catalogue.tableSql, columns: catalogue.columns }); } catch { return null; } }, [catalogue]);
  const originalNotNull = notNullSource?.find(column => column.column === selected?.name);
  const risks = requiredRisks(previewed), reordered = orderChanged(draft);
  const orderedFields = useMemo(() => draft.columnOrder.map(name => ({ name })), [draft.columnOrder]);
  const fieldFind = useDesignerFieldFind(orderedFields, !!catalogue && !draftDisabled && !previewed);
  return <Modal title={text.title} wide onClose={() => close()}><div className="modal-content sqlite-table-rebuild" aria-busy={busy || closing}><p>{fixed.target.connectionId} / {fixed.target.database} / {fixed.target.table}</p><UsageHelp><p>{fixed.selection ? text.selectionScope : text.scope}</p><p>{text.risk}</p></UsageHelp>{isReadOnly && <p className="warning-text">{text.readonly}</p>}<button type="button" disabled={disabled} onClick={() => inspect()}>{text.read}</button>
    {catalogue && <><p>{text.strict}：{catalogue.strict ? text.yes : text.no} · {text.withoutRowid}：{catalogue.withoutRowid ? text.yes : text.no}</p><p>{text.rowIdentity}：{catalogue.rowIdentity.kind === 'rowid' ? catalogue.rowIdentity.source : catalogue.rowIdentity.columns.join(', ')}</p>{catalogue.sequence && <p>{text.sequence}：{catalogue.sequence.present ? catalogue.sequence.value : text.absentSequence}</p>}<details><summary>{text.catalogue}</summary><div className="sqlite-rebuild-scroll"><table aria-label={text.catalogue}><thead><tr><th>{text.cid}</th><th>{text.name}</th><th>{text.declaredType}</th><th>{text.defaultSql}</th><th>{text.notNull}</th><th>{text.primaryKey}</th><th>{text.hidden}</th></tr></thead><tbody>{catalogue.columns.map(column => <tr key={column.cid}><td>{column.cid}</td><td>{column.name}</td><td>{column.declaredType}</td><td>{column.defaultSql ?? text.noDefault}</td><td>{column.notNull ? text.yes : text.no}</td><td>{column.primaryKey}</td><td>{column.hidden}</td></tr>)}</tbody></table></div></details><details><summary>{text.tableSql}</summary><pre aria-label={text.tableSql}>{catalogue.tableSql}</pre></details><details><summary>{text.related}</summary><p>{text.relatedHint}</p><section aria-label={text.related}>{catalogue.relatedObjects.map(object => <details key={object.type + ':' + object.name}><summary>{object.type} · {object.name} / {object.table}</summary><pre>{object.sql ?? text.noSql}</pre></details>)}</section></details>
      {!fixed.selection && <><section className="sqlite-rebuild-order" aria-label={text.columnOrder}><h3>{text.columnOrder}</h3><p>{text.orderHint}</p>{fieldFind.controls}<ol>{draft.columnOrder.map((name, index) => <li key={name} {...fieldFind.rowProps(index)}><span className="sqlite-rebuild-order-position">{index + 1}</span><span className="sqlite-rebuild-order-name" title={name}>{name}</span>{catalogue.columns.find(column => column.name === name)?.hidden !== 0 && <span>{text.orderGenerated}</span>}<button type="button" disabled={draftDisabled || index === 0} aria-label={text.moveUp(name)} onClick={() => moveColumn(name, -1)}>{text.up}</button><button type="button" disabled={draftDisabled || index === draft.columnOrder.length - 1} aria-label={text.moveDown(name)} onClick={() => moveColumn(name, 1)}>{text.down}</button></li>)}</ol><button type="button" disabled={draftDisabled || !reordered} onClick={resetOrder}>{text.resetOrder}</button><p>{reordered ? text.orderChanged : text.orderKept}</p></section>
      <Field label={text.column}><select aria-label={text.column} value={draft.selectedColumn} disabled={draftDisabled} onChange={event => selectColumn(event.target.value)}>{catalogue.columns.map(column => <option key={column.cid} value={column.name}>{column.name}</option>)}</select></Field>
      {selected && <><p>{text.declaredType}：{selected.declaredType || text.removedType} · {text.defaultSql}：{selected.defaultSql ?? text.noDefault}</p><div className="sqlite-rebuild-fields"><div><Field label={text.typeMode}><select aria-label={text.typeMode} disabled={draftDisabled} value={selectedChange?.declaredType !== undefined ? 'modify' : 'keep'} onChange={event => { if (!editable()) return; if (event.target.value === 'keep') updateColumn({}, 'declaredType'); else if (event.target.value === 'modify') updateColumn({ declaredType: selected.declaredType }); replace({ ...live.current, fieldEpoch: {} }); }}><option value="keep">{text.keep}</option><option value="modify">{text.modify}</option></select></Field>{selectedChange?.declaredType !== undefined && <Field label={text.newType}><input aria-label={text.newType} value={selectedChange.declaredType} disabled={draftDisabled} onChange={event => updateColumn({ declaredType: event.target.value }, undefined, fieldEpoch)}/></Field>}<p>{text.emptyType}</p></div><div><Field label={text.defaultMode}><select aria-label={text.defaultMode} disabled={draftDisabled || selected.hidden !== 0} value={selectedChange?.default !== undefined ? 'modify' : 'keep'} onChange={event => { if (!editable()) return; if (event.target.value === 'keep') updateColumn({}, 'default'); else if (event.target.value === 'modify') updateColumn({ default: { kind: 'none' } }); replace({ ...live.current, fieldEpoch: {} }); }}><option value="keep">{text.keep}</option><option value="modify">{text.modify}</option></select></Field>{selected.hidden !== 0 && <p>{text.generatedHint}</p>}{selectedChange?.default && <><Field label={text.defaultKind}><select aria-label={text.defaultKind} value={selectedChange.default.kind} disabled={draftDisabled} onChange={event => setDefaultKind(event.target.value)}>{Object.entries(text.defaultKinds).map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}</select></Field>{'value' in selectedChange.default && <Field label={text.defaultValue}><textarea aria-label={text.defaultValue} value={selectedChange.default.value} disabled={draftDisabled} onChange={event => { const existing = live.current.changes.find(item => item.column === live.current.selectedColumn)?.default; if (existing && 'value' in existing) updateColumn({ default: { ...existing, value: event.target.value } }, undefined, fieldEpoch); }}/></Field>}</>}</div></div></>}
      {selected && <section className="sqlite-rebuild-not-null">
        <p>{text.notNullOriginal}：{originalNotNull ? originalNotNull.explicitNotNull ? text.yes : text.no : text.notNullUnavailable} · {text.notNullNative}：{selected.notNull ? text.yes : text.no}</p>
        <Field label={text.notNullMode}><select aria-label={text.notNullMode} disabled={draftDisabled || !originalNotNull} value={selectedChange?.notNull === undefined ? 'keep' : selectedChange.notNull ? 'set' : 'remove'} onChange={event => {
          if (!originalNotNull || !inputCurrent(fieldEpoch)) return;
          if (event.target.value === 'keep') updateColumn({}, 'notNull', fieldEpoch);
          else if (event.target.value === 'set' || event.target.value === 'remove') updateColumn({ notNull: event.target.value === 'set' }, undefined, fieldEpoch);
          else return;
          replace({ ...live.current, fieldEpoch: {} });
        }}><option value="keep">{text.keep}</option><option value="set">{text.notNullSet}</option><option value="remove">{text.notNullRemove}</option></select></Field><p>{text.notNullHint}</p>
      </section>}</>}
      {!!fixed.selection?.columnRenames?.length && <section aria-label={networkText.selectedRenames}>
        <p>{networkText.selectedRenames}</p><ul>{fixed.selection.columnRenames.map(column =>
          <li key={column.name}>{column.name} → {column.newName}</li>)}</ul></section>}
      {!!fixed.selection?.additions.length && <section aria-label={text.selectedAdditions}><p>{text.selectedAdditions}</p><ul>{fixed.selection.additions.map(column => <li key={column.name}>{column.name} · {column.declaredType}</li>)}</ul></section>}
      <section aria-label={text.changes}>{!draft.changes.length && !reordered && <p>{text.noChanges}</p>}{draft.changes.map(change => <div key={change.column}><strong>{change.column}</strong><p>{text.newType}：{change.declaredType === undefined ? text.kept : change.declaredType || text.removedType} · {text.defaultKind}：{change.default ? text.defaultKinds[change.default.kind] : text.kept} · {text.notNullMode}：{change.notNull === undefined ? text.kept : change.notNull ? text.notNullSet : text.notNullRemove}</p>{change.default && 'value' in change.default && <pre>{change.default.value}</pre>}{!fixed.selection && <button type="button" disabled={draftDisabled} aria-label={text.removeChange(change.column)} onClick={() => removeColumnChange(change.column)}>{text.removeChange(change.column)}</button>}</div>)}</section></>}
    {catalogue && !fixed.selection && <SqlitePrimaryKeyEditor catalogue={catalogue} edit={draft.primaryKeyEdit} form={draft.primaryForm} disabled={draftDisabled || !!draft.foreignForm || !!draft.uniqueForm || !!draft.checkForm} onAction={primaryAction}/>}
    {catalogue && !fixed.selection && <SqliteForeignKeysEditor catalogue={catalogue} edits={draft.foreignKeyEdits ?? []} form={draft.foreignForm} disabled={draftDisabled || !!draft.primaryForm || !!draft.uniqueForm || !!draft.checkForm} onAction={foreignAction}/>}
    {catalogue && !fixed.selection && <SqliteUniqueEditor catalogue={catalogue} edits={draft.uniqueEdits ?? []} form={draft.uniqueForm} disabled={draftDisabled || !!draft.primaryForm || !!draft.foreignForm || !!draft.checkForm} onAction={uniqueAction}/>}
    {catalogue && !fixed.selection && <SqliteCheckEditor catalogue={catalogue} edits={draft.checkEdits ?? []} form={draft.checkForm} disabled={draftDisabled || !!draft.primaryForm || !!draft.foreignForm || !!draft.uniqueForm} onAction={checkAction}/>}
    {previewed && <section><p>{text.previewHint}</p>{previewed.changedNotNull && <p className="warning-text">{text.notNullCount(previewed.changedNotNull)}</p>}{previewed.changedChecks && <p className="warning-text">{checkText.count(previewed.changedChecks)}</p>}{previewed.changedUniques && <p className="warning-text">{uniqueText.count(previewed.changedUniques)}</p>}{previewed.changedPrimaryKey && <p className="warning-text">{primaryText.changed}</p>}{previewed.changedForeignKeys && <p className="warning-text">{foreignText.count(previewed.changedForeignKeys)}</p>}{previewed.changedOrder && <p className="warning-text">{text.orderWarning}</p>}<pre aria-label={text.previewTitle}>{previewed.sql.join('\n\n')}</pre>{previewed.warnings.map((warning, index) => <p key={index} className="warning-text">{warning}</p>)}<details><summary>{text.mapping}</summary><table aria-label={text.mapping}><tbody>{catalogue?.columns.map(column => <tr key={column.cid}><td>{column.name}</td><td>→ {column.name}</td>{previewed.changedOrder && <td>{text.orderPosition(catalogue!.columns.indexOf(column) + 1, draft.columnOrder.indexOf(column.name) + 1)}</td>}<td>{column.hidden === 0 ? text.copyColumn : text.generatedColumn}</td></tr>)}</tbody></table></details><section className="sqlite-rebuild-acks" aria-label={text.acknowledgements}>{risks.map(item => <label key={item}><input type="checkbox" aria-label={riskLabel(item)} checked={draft.acknowledgements.includes(item)} disabled={disabled || previewExpired} onChange={event => { if (editable() && draft.preview === previewed && Date.parse(previewed.expiresAt) > Date.now()) replace({ ...draft, acknowledgements: event.target.checked ? [...draft.acknowledgements.filter(value => value !== item), item] : draft.acknowledgements.filter(value => value !== item) }); }}/>{riskLabel(item)}</label>)}</section><Field label={text.confirmationHint(previewed.confirmation)}><input aria-label={text.confirmation} value={draft.confirmation} disabled={disabled || previewExpired} onChange={event => { if (inputCurrent() && live.current.preview === previewed && Date.parse(previewed.expiresAt) > Date.now()) replace({ ...live.current, confirmation: event.target.value }); }}/></Field></section>}
    <SqliteTableRebuildFactSummary fact={draft.fact}/>{draft.outcome?.cleanupWarning === true && <p role="alert" className="warning-text">{text.cleanupWarning}</p>}
    <ErrorBox message={!valid ? text.invalid : error}/>{catalogueExpired && <p className="warning-text">{previewed && !previewExpired ? text.catalogueExpiredPreview : text.catalogueExpired}</p>}{previewExpired && <ErrorBox message={text.previewExpired}/>} {message && <p role="status">{message}</p>}{progress && <p role="status">{progress.message}</p>}{busy && <Spinner text={text.loading}/>} {reread && <p>{text.reread}</p>}{discard && <p>{text.discard}</p>}
  </div><footer className="modal-footer">{discard ? <><button type="button" disabled={closing} onClick={() => { if (local()) setDiscard(false); }}>{text.keepDraft}</button><button type="button" disabled={closing} onClick={() => close(true)}>{text.discardClose}</button></> : reread ? <><button type="button" disabled={disabled} onClick={() => { if (local()) setReread(false); }}>{text.keepDraft}</button><button type="button" disabled={disabled} onClick={() => inspect(true)}>{text.discardRead}</button></> : <><button type="button" disabled={closing} onClick={() => close()}>{text.close}</button><span className="grow"/>{busy && renderedOperation && <button type="button" disabled={renderedOperation.resultReceived || renderedOperation.commitBoundary || renderedOperation.fact?.commitAcknowledged || renderedOperation.fact?.rollbackAcknowledged} title={renderedOperation.commitBoundary ? text.commitBoundary : undefined} onClick={() => { if (local() && operation.current === renderedOperation) stop(renderedOperation); }}>{text.stop}</button>}<button type="button" disabled={draftDisabled || !catalogue || !!draft.foreignForm || !!draft.primaryForm || !!draft.uniqueForm || !!draft.checkForm || !draft.changes.length && !draft.foreignKeyEdits?.length && !draft.primaryKeyEdit && !draft.uniqueEdits?.length && !draft.checkEdits?.length && !reordered} onClick={preview}>{text.preview}</button><button type="button" className="primary" disabled={disabled || !previewed || previewExpired || isReadOnly || catalogue?.readOnly || draft.confirmation !== previewed.confirmation || risks.some(item => !draft.acknowledgements.includes(item)) || consumed.current.has(previewed.previewId)} onClick={apply}>{text.apply}</button></>}</footer></Modal>;
}
