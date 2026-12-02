import { useEffect, useRef, useState } from 'react';
import { isSchemaPrimaryKeyChange, schemaCompareDefaultEncoding, schemaCompareInputSchema, type SchemaCompareApplyInput, type SchemaCompareApplyResult, type SchemaCompareBatchApplyInput, type SchemaCompareBatchApplyResult, type SchemaCompareBatchPlan, type SchemaCompareBatchPlanInput, type SchemaCompareCatalogueObject, type SchemaCompareInput, type SchemaCompareResult, type SchemaComparePreview, type SchemaComparePreviewInput, type SchemaCompareScope, type SchemaCompareTarget } from '../../shared/schemaCompare';
import { schemaCompareZh as text } from '../locales/schemaCompare.zh-CN';
import { schemaCompareBatchZh as batchText } from '../locales/schemaCompareBatch.zh-CN';
import { ErrorBox, Field, Modal, UsageHelp } from './ui';
import { SchemaCompareResults } from './SchemaCompareResults';
import { SchemaCompareEndpoint } from './SchemaCompareEndpoint';
import { StructureScriptExport } from './StructureScriptExport';
import type { SchemaCompareExportSqlInput } from '../../shared/schemaCompare';
import type { StructureScriptExportResult } from '../../shared/structureScriptExport';
import { applySchemaCompareResultsSelection } from '../schemaCompareResults';
import '../schemaCompare.css';

export interface SchemaCompareServices {
  catalogue?(scope: { connectionId: string; database?: string }): Promise<string[]>;
  objectCatalogue?(scope: SchemaCompareScope): Promise<SchemaCompareCatalogueObject[]>;
  compare(input: SchemaCompareInput): Promise<SchemaCompareResult>;
  cancel(taskId: string): Promise<unknown>;
  preview(input: SchemaComparePreviewInput): Promise<SchemaComparePreview>;
  apply?(input: SchemaCompareApplyInput): Promise<SchemaCompareApplyResult>;
  planBatch?(input: SchemaCompareBatchPlanInput): Promise<SchemaCompareBatchPlan>;
  exportSql?(input: SchemaCompareExportSqlInput): Promise<StructureScriptExportResult>;
  applyBatch?(input: SchemaCompareBatchApplyInput): Promise<SchemaCompareBatchApplyResult>;
  release(snapshotId: string): Promise<unknown>;
  save(sql: string): Promise<boolean>;
}
export interface SchemaCompareDialogProps {
  connections: readonly { id: string; name: string; database?: string }[]; services: SchemaCompareServices;
  initialSource?: SchemaCompareTarget; initialTarget?: SchemaCompareTarget; fixedPair?: boolean; closeLabel?: string;
  onClose(): void; onRefresh?(connectionId: string): void; onBatch?(sides: SchemaCompareSides): void;
  onStage?(plan: SchemaCompareStagedPlan): boolean;
}
export interface SchemaCompareSides { source: SchemaCompareTarget; target: SchemaCompareTarget; }
export interface SchemaCompareStagedPlan {
  snapshotId: string; previewId: string; target: SchemaCompareTarget; sql: string; expiresAt: string; warnings: string[];
}
/** 单表和批量确认显示对应的风险，暂存后也保留本表的具体提示。 */
function synchronizationWarnings(statements: SchemaComparePreview['statements']): string[] {
  const warnings: string[] = [];
  if (statements.some(item => item.category === 'foreignKeys' && item.destructive && !item.foreignKeyReplacement)) warnings.push(text.syncDropForeignKeyRisk);
  if (statements.some(item => item.foreignKeyReplacement)) warnings.push(text.syncReplaceForeignKeyRisk);
  if (statements.some(item => item.category === 'columns' && item.destructive)) warnings.push(text.syncDropColumnRisk);
  if (statements.some(isSchemaPrimaryKeyChange)) warnings.push(text.syncPrimaryKeyRisk);
  if (statements.some(item => item.indexChange && !isSchemaPrimaryKeyChange(item))) warnings.push(text.syncIndexChangeRisk);
  if (statements.some(item => item.reducesCapacity)) warnings.push(text.syncReduceCapacityRisk);
  if (statements.some(item => item.numericConversion)) warnings.push(text.syncNumericConversionRisk);
  if (statements.some(item => item.columnMembers)) warnings.push(text.syncColumnMembersRisk);
  if (statements.some(item => item.checkChange)) warnings.push(text.syncCheckChangeRisk);
  return warnings;
}
/** 已接纳选择以同步引用为权威；React state 只负责投影，不能作为请求范围的同步屏障。 */
interface AcceptedSelection {
  report: SchemaCompareResult; ids: string[]; revision: number; targetDefaultCollation?: string;
  targetColumnCollations?: ReadonlyMap<string, string>;
}
const defaultEncodingSelection = JSON.stringify(['tableOptions', schemaCompareDefaultEncoding]);
/** 通过注入服务接线，渲染侧只提交连接引用和表名，不能持有凭据或自行借用查询会话。 */
export function SchemaCompareDialog({ connections, services, initialSource, initialTarget, onClose, onRefresh, onBatch, onStage, fixedPair, closeLabel = text.close }: SchemaCompareDialogProps) {
  const fallback = { connectionId: '', database: '', table: '' };
  const [source, setSource] = useState<SchemaCompareTarget>(initialSource ?? fallback), [target, setTarget] = useState<SchemaCompareTarget>(initialTarget ?? fallback);
  const [report, setReport] = useState<SchemaCompareResult | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false), [closing, setClosing] = useState(false);
  const [selected, setSelected] = useState<string[]>([]), [preview, setPreview] = useState<SchemaComparePreview | null>(null), [previewBusy, setPreviewBusy] = useState(false), [saved, setSaved] = useState(false);
  const [confirmation, setConfirmation] = useState(''), [acknowledge, setAcknowledge] = useState(false), [syncMessage, setSyncMessage] = useState('');
  const [defaultCollation, setDefaultCollation] = useState('');
  const [columnCollations, setColumnCollations] = useState<ReadonlyMap<string, string>>(() => new Map());
  const snapshot = useRef<string | null>(null), previewWork = useRef<Promise<unknown> | null>(null);
  const active = useRef<string | null>(null), work = useRef<Promise<void> | null>(null), cancellation = useRef<{ taskId: string; promise: Promise<unknown> } | null>(null), stopRequested = useRef(false), alive = useRef(true), closeRequested = useRef(false), service = useRef(services);
  const activeService = useRef(services), cancelFailure = useRef<string | null>(null);
  const previewOwner = useRef<object | null>(null), currentEpoch = useRef<object | null>(null), epoch = {};
  const acceptedSelection = useRef<AcceptedSelection | null>(null), acceptedPreview = useRef<{ selection: AcceptedSelection; value: SchemaComparePreview } | null>(null);
  currentEpoch.current = epoch;
  const selectionBlocked = useRef(false); selectionBlocked.current = !!previewOwner.current || busy || closing || previewBusy;
  service.current = services;
  useEffect(() => { alive.current = true; return () => { alive.current = false; if (snapshot.current) void service.current.release(snapshot.current).catch(() => undefined); if (active.current) void activeService.current.cancel(active.current).catch(() => undefined); }; }, []);
  /** 同一轮固定输入和服务；取消后即使读取晚到成功，也不能把结果重新显示为已完成。 */
  function compare(): void {
    if (active.current || closeRequested.current) return;
    const parsed = schemaCompareInputSchema.safeParse({ source, target, taskId: crypto.randomUUID() });
    if (!parsed.success) { setError(text.invalid); return; }
    const taskId = parsed.data.taskId, current = service.current;
    if (snapshot.current) void current.release(snapshot.current).catch(() => undefined);
    snapshot.current = null; acceptedSelection.current = null; acceptedPreview.current = null; setSelected([]); setDefaultCollation(''); setColumnCollations(new Map()); setPreview(null); setSaved(false); setSyncMessage('');
    activeService.current = current;
    active.current = taskId; stopRequested.current = false; cancelFailure.current = null; setBusy(true); setReport(null); setError('');
    const operation = (async () => {
      try { const result = await current.compare(parsed.data); if (alive.current && !stopRequested.current) { snapshot.current = result.snapshotId; acceptedSelection.current = { report: result, ids: [], revision: 0 }; setReport(result); } else await current.release(result.snapshotId); }
      catch (reason) { if (alive.current) setError(stopRequested.current ? cancelFailure.current ?? text.stopped : reason instanceof Error ? reason.message : text.failed); }
      finally { if (alive.current) { setBusy(false); if (stopRequested.current) setError(cancelFailure.current ?? text.stopped); } active.current = null; }
    })();
    work.current = operation; void operation.finally(() => { if (work.current === operation) work.current = null; });
  }
  /** 取消等待后端真实释放；取消请求本身不会清除 busy 或解除关闭等待。 */
  async function cancel(): Promise<void> {
    if (!active.current) return;
    stopRequested.current = true;
    const taskId = active.current;
    if (cancellation.current?.taskId !== taskId) {
      const promise = activeService.current.cancel(taskId).catch(reason => { cancelFailure.current = reason instanceof Error ? reason.message : text.failed; throw reason; }).finally(() => { if (cancellation.current?.promise === promise) cancellation.current = null; });
      cancellation.current = { taskId, promise };
    }
    await cancellation.current.promise;
  }
  /** 关闭先取消再等待读取终态；取消失败时保留窗口和错误供核对。 */
  async function close(next = onClose): Promise<void> {
    if (!alive.current || currentEpoch.current !== epoch || closeRequested.current) return;
    closeRequested.current = true; setClosing(true);
    try { await cancel(); await work.current; await previewWork.current; if (snapshot.current) await service.current.release(snapshot.current); snapshot.current = null; acceptedSelection.current = null; acceptedPreview.current = null; next(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : text.failed); closeRequested.current = false; setClosing(false); }
  }
  /** 输入一旦变化就撤销旧预览，避免将旧方向或旧目标显示为当前结果。 */
  function changeEndpoint(side: 'source' | 'target', value: SchemaCompareTarget): void {
    if (fixedPair || !alive.current || currentEpoch.current !== epoch || active.current || selectionBlocked.current || closeRequested.current) return;
    const previous = side === 'source' ? source : target;
    if (value.connectionId === previous.connectionId && value.database === previous.database && value.table === previous.table) return;
    if (snapshot.current) void service.current.release(snapshot.current).catch(() => undefined);
    snapshot.current = null; acceptedSelection.current = null; acceptedPreview.current = null; setReport(null); setPreview(null); setSelected([]); setDefaultCollation(''); setColumnCollations(new Map()); setSaved(false); setSyncMessage(''); setError('');
    if (side === 'source') setSource(value); else setTarget(value);
  }
  /** 替代规则与差异选择共用原快照的同步屏障，换规则立即撤销旧 SQL 和确认。 */
  function changeDefaultCollation(report: SchemaCompareResult, value: string): void {
    const current = acceptedSelection.current;
    if (!current || current.report !== report || snapshot.current !== report.snapshotId || !alive.current ||
        currentEpoch.current !== epoch || selectionBlocked.current || closeRequested.current ||
        !current.ids.includes(defaultEncodingSelection) || value && !report.defaultCollationChoices?.targets.includes(value)) return;
    acceptedSelection.current = { ...current, targetDefaultCollation: value || undefined, revision: current.revision + 1 };
    acceptedPreview.current = null;
    setDefaultCollation(value); setPreview(null); setSaved(false);
  }
  /** 字段候选也绑定原快照及所选字段，任何变动立即废弃旧预览。 */
  function changeColumnCollation(report: SchemaCompareResult, name: string, value: string): void {
    const current = acceptedSelection.current;
    const options = report.columnCollationChoices;
    const choice = options?.columns.find(item => item.name === name);
    if (!current || current.report !== report || snapshot.current !== report.snapshotId || !alive.current ||
        currentEpoch.current !== epoch || selectionBlocked.current || closeRequested.current ||
        !current.ids.includes(JSON.stringify(['columns', name])) || !choice ||
        value && (!options?.targetsByCharset[choice.source.charset]?.includes(value) ||
          choice.source.charset === choice.current.charset && value === choice.current.collation)) return;
    const next = new Map(current.targetColumnCollations);
    if (value) next.set(name, value); else next.delete(name);
    acceptedSelection.current = { ...current, targetColumnCollations: next, revision: current.revision + 1 };
    acceptedPreview.current = null;
    setColumnCollations(next); setPreview(null); setSaved(false);
  }
  /** 只把稳定差异的类别、名称及已选候选传给引擎；SQL 及原定义不回传。 */
  function generatePreview(): void {
    const selection = acceptedSelection.current;
    if (!report || !selection || selection.report !== report || !selection.ids.length || selection.ids.length > 100 || !alive.current || currentEpoch.current !== epoch || snapshot.current !== report.snapshotId || selectionBlocked.current || active.current || closeRequested.current) return;
    // 服务可以在首个 await 前同步回调；先登记 owner 并封锁选择，重绘不能清掉进行中的封锁。
    const owner = {}; previewOwner.current = owner; selectionBlocked.current = true;
    setPreviewBusy(true); setError(''); setSaved(false);
    const selectedRows = report.rows.filter(row => selection.ids.includes(JSON.stringify([row.category, row.name])));
    const targetColumnCollations = selectedRows.flatMap(({ category, name }) => {
      const collation = category === 'columns' ? selection.targetColumnCollations?.get(name) : undefined;
      return collation ? [{ name, collation }] : [];
    });
    const id = report.snapshotId, input: SchemaComparePreviewInput = { snapshotId: id,
      selections: selectedRows.map(({ category, name }) => ({ category, name })),
      ...(targetColumnCollations.length ? { targetColumnCollations } : {}),
      ...(selection.targetDefaultCollation && selection.ids.includes(defaultEncodingSelection) ?
        { targetDefaultCollation: selection.targetDefaultCollation } : {}) };
    const operation = (async () => {
      try {
        const result = await service.current.preview(input);
        if (previewOwner.current === owner && acceptedSelection.current === selection && alive.current && !closeRequested.current && snapshot.current === id) { acceptedPreview.current = { selection, value: result }; setConfirmation(''); setAcknowledge(false); setPreview(result); }
      } catch (reason) { if (previewOwner.current === owner && alive.current && snapshot.current === id) setError(reason instanceof Error ? reason.message : text.failed); }
      finally {
        // 只释放本操作；旧异步尾部不能解除后续操作、比较或关闭持有的门。
        if (previewOwner.current === owner) { previewOwner.current = null; selectionBlocked.current = !!active.current || closeRequested.current; if (alive.current) setPreviewBusy(false); }
      }
    })();
    previewWork.current = operation;
    void operation.finally(() => { if (previewWork.current === operation) previewWork.current = null; });
  }
  /** 审查稿和执行脚本共用保存门，关闭等待文件选择与写入结束。 */
  async function savePreview(kind: 'review' | 'script' = 'review'): Promise<StructureScriptExportResult> {
    const draft = acceptedPreview.current;
    if (!preview || !report || !draft || draft.value !== preview || draft.selection !== acceptedSelection.current || draft.selection.report !== report || !alive.current || currentEpoch.current !== epoch || snapshot.current !== report.snapshotId || selectionBlocked.current || active.current || closeRequested.current) return { status: 'cancelled' };
    // 保存同样先同步封锁，固定本次 SQL 与快照，防止原生文件对话框返回前选择改变。
    const owner = {}, id = report.snapshotId, sql = draft.value.sql; previewOwner.current = owner; selectionBlocked.current = true;
    setPreviewBusy(true); setError('');
    const operation = (async (): Promise<StructureScriptExportResult> => {
      try {
        if (kind === 'script') {
          const exportSql = service.current.exportSql, plan = draft.value.synchronization;
          if (exportSql && plan) return await exportSql({ snapshotId: id, previewId: plan.previewId });
        } else {
          const saved = await service.current.save(sql);
          if (saved && previewOwner.current === owner && acceptedPreview.current === draft && acceptedSelection.current === draft.selection && alive.current && !closeRequested.current && snapshot.current === id) setSaved(true);
        }
      }
      catch (reason) { if (previewOwner.current === owner && alive.current && snapshot.current === id) setError(reason instanceof Error ? reason.message : text.failed); }
      finally { if (previewOwner.current === owner) { previewOwner.current = null; selectionBlocked.current = !!active.current || closeRequested.current; if (alive.current) setPreviewBusy(false); } }
      return { status: 'cancelled' };
    })();
    previewWork.current = operation;
    try { return await operation; } finally { if (previewWork.current === operation) previewWork.current = null; }
  }
  /** 同步固定已预览的选择，关闭窗口时等待 ALTER 的真实回执。 */
  function synchronize(): void {
    const draft = acceptedPreview.current, apply = service.current.apply;
    if (!draft?.value.synchronization || !apply || !report || draft.selection !== acceptedSelection.current ||
        draft.selection.report !== report || snapshot.current !== report.snapshotId || selectionBlocked.current ||
        !alive.current || currentEpoch.current !== epoch || closeRequested.current || !acknowledge ||
        confirmation !== draft.value.target.database + '.' + draft.value.target.table) return;
    const owner = {}, id = report.snapshotId;
    previewOwner.current = owner; selectionBlocked.current = true; setPreviewBusy(true); setError(''); setSyncMessage('');
    const operation = (async () => {
      try {
        const result = await apply({ taskId: crypto.randomUUID(), snapshotId: id, previewId: draft.value.synchronization!.previewId,
          target: draft.value.target, confirmation, acknowledge: true });
        if (alive.current) setSyncMessage(result.status === 'verified' ? text.syncSuccess(result.changed) : result.message ?? text.syncUnverified);
      } catch (reason) { if (alive.current) setError(reason instanceof Error ? reason.message : text.failed); }
      finally {
        onRefresh?.(draft.value.target.connectionId);
        snapshot.current = null; acceptedSelection.current = null; acceptedPreview.current = null;
        previewOwner.current = null; selectionBlocked.current = closeRequested.current;
        if (alive.current) { setPreviewBusy(false); setReport(null); setPreview(null); setSelected([]); }
        await service.current.release(id).catch(() => undefined);
      }
    })();
    previewWork.current = operation;
    void operation.finally(() => { if (previewWork.current === operation) previewWork.current = null; });
  }
  /** 单表窗口把已核准的快照交给批次，再关闭；关闭清理不能同时撤销该快照。 */
  function stage(): void {
    const draft = acceptedPreview.current, plan = draft?.value.synchronization;
    if (!onStage || !draft || !plan || !report || draft.selection !== acceptedSelection.current ||
        draft.selection.report !== report || snapshot.current !== report.snapshotId || selectionBlocked.current ||
        !alive.current || currentEpoch.current !== epoch || closeRequested.current) return;
    if (!onStage({ snapshotId: report.snapshotId, previewId: plan.previewId, target: draft.value.target, sql: plan.sql,
        expiresAt: draft.value.expiresAt, warnings: synchronizationWarnings(draft.value.statements) })) return;
    snapshot.current = null;
    acceptedSelection.current = null; acceptedPreview.current = null;
    closeRequested.current = true;
    onClose();
  }
  const endpointsDisabled = busy || closing || previewBusy;
  const endpointName = (value: SchemaCompareTarget) => `${connections.find(connection => connection.id === value.connectionId)?.name ?? value.connectionId} · ${JSON.stringify(value.database)}.${JSON.stringify(value.table)}`;
  return <Modal title={text.title} wide onClose={() => void close()}><div className="modal-content schema-compare-content">
    <p>{text.direction}</p><UsageHelp><p>{services.apply ? text.syncScope : text.scope}</p><p>{text.exactNames}</p></UsageHelp>
    <div className="schema-compare-endpoints">
      <SchemaCompareEndpoint label={text.source} connections={connections} value={source} disabled={endpointsDisabled || !!fixedPair} catalogue={fixedPair ? undefined : services.catalogue} onChange={value => changeEndpoint('source', value)}/>
      <SchemaCompareEndpoint label={text.target} connections={connections} value={target} disabled={endpointsDisabled || !!fixedPair} catalogue={fixedPair ? undefined : services.catalogue} onChange={value => changeEndpoint('target', value)}/>
    </div>
    {!fixedPair && <div className="schema-compare-pair-actions">
      <button disabled={endpointsDisabled} onClick={() => { changeEndpoint('source', target); changeEndpoint('target', source); }}>{text.swap}</button>
      {onBatch && <button disabled={endpointsDisabled} onClick={() => void close(() => onBatch({ source, target }))}>{batchText.open}</button>}
    </div>}<ErrorBox message={error}/>
    <div role="status">{closing ? text.closing : busy ? text.reading : report ? <>{Object.entries(report.counts).map(([status, count]) => <span className="schema-compare-count" key={status}>{text.statuses[status as keyof typeof text.statuses]}：{count}</span>)}{report.counts.unknown > 0 ? text.unknown : report.counts.added + report.counts.removed + report.counts.changed === 0 ? text.allSame : ''}</> : syncMessage || text.empty}</div>
    {report && <><p className="schema-compare-direction">{endpointName(report.source)}（{text.version} {report.sourceVersion}） → {endpointName(report.target)}（{text.version} {report.targetVersion}）</p>
      <SchemaCompareResults report={report} selectedIds={selected} disabled={busy || closing || previewBusy} onSelectionChange={event => {
        // 回调捕获原快照，接纳前活读父级归属和忙碌状态，旧报告不能借新报告改选择或撤销预览。
        if (!alive.current || event.snapshotId !== report.snapshotId || snapshot.current !== report.snapshotId || selectionBlocked.current || active.current || closeRequested.current) return;
        const current = acceptedSelection.current;
        if (!current || current.report !== report) return;
        const next = applySchemaCompareResultsSelection(report, current.ids, event);
        if (next.length === current.ids.length && next.every((id, index) => id === current.ids[index])) return;
        // 在同一个同步段先发布权威选择代次并撤销旧稿，再排队显示状态；预览不再读取旧闭包。
        acceptedSelection.current = { ...current, ids: next, revision: current.revision + 1 }; acceptedPreview.current = null;
        setSelected(next);
        setPreview(null); setSaved(false);
      }}/>
      {report.defaultCollationChoices && selected.includes(defaultEncodingSelection) && <Field label={text.targetDefaultCollation}>
        <select aria-label={text.targetDefaultCollation} disabled={endpointsDisabled} value={defaultCollation}
          onChange={event => changeDefaultCollation(report, event.target.value)}>
          <option value="">{text.chooseDefaultCollation(report.defaultCollationChoices.source.collation)}</option>
          {report.defaultCollationChoices.targets.map(collation => <option key={collation} value={collation}>{collation}</option>)}
        </select>
      </Field>}
      {report.columnCollationChoices?.columns.filter(({ name }) => selected.includes(JSON.stringify(['columns', name])))
        .map(({ name, source, current }) => <Field key={name} label={text.targetColumnCollation(name)}>
          <select aria-label={text.targetColumnCollation(name)} disabled={endpointsDisabled} value={columnCollations.get(name) ?? ''}
            onChange={event => changeColumnCollation(report, name, event.target.value)}>
            <option value="">{text.chooseDefaultCollation(source.collation)}</option>
            {report.columnCollationChoices?.targetsByCharset[source.charset]
              ?.filter(collation => source.charset !== current.charset || collation !== current.collation)
              .map(collation => <option key={collation} value={collation}>{collation}</option>)}
          </select>
        </Field>)}
      <p>{text.previewScope} {text.selected}：{selected.length}</p>
      {preview && <section className="schema-compare-preview"><h3>{text.sql}</h3><ul>{preview.warnings.map(warning => <li key={warning}>{warning}</li>)}</ul><textarea aria-label={text.sql} readOnly value={preview.sql}/>
        {preview.columnOrder && <details><summary>{text.columnOrder}</summary><p>{preview.columnOrder.map(name => JSON.stringify(name)).join(' → ')}</p></details>}
        {preview.blocked.length > 0 && <div><strong>{text.blocked}</strong><ul>{preview.blocked.map(item => <li key={JSON.stringify([item.category, item.name])}>{text.categories[item.category]} {JSON.stringify(item.name)}：{item.reasons.join('；')}</li>)}</ul></div>}{saved && <p role="status">{text.saved}</p>}</section>}
      {preview?.synchronization && services.apply && <fieldset disabled={closing || previewBusy} className="schema-compare-preview">
        <legend>{text.sync}</legend><Field label={text.syncSql}><textarea readOnly value={preview.synchronization.sql}/></Field>
        {services.exportSql && <StructureScriptExport key={preview.synchronization.previewId} disabled={closing || previewBusy}
          save={() => savePreview('script')}/>}
        {synchronizationWarnings(preview.statements).map(warning => <p key={warning} className="warning-text">{warning}</p>)}
        <Field label={text.syncTarget}><input type="text" aria-label={text.syncTarget} value={confirmation} onChange={event => setConfirmation(event.target.value)} placeholder={preview.target.database + '.' + preview.target.table}/></Field>
        <label><input type="checkbox" aria-label={text.syncRisk} checked={acknowledge} onChange={event => setAcknowledge(event.target.checked)}/> {text.syncRisk}</label>
        <button onClick={synchronize} disabled={!acknowledge || confirmation !== preview.target.database + '.' + preview.target.table}>{text.sync}</button>
        {onStage && <button onClick={stage}>{batchText.stage}</button>}
      </fieldset>}
      <details className="schema-compare-limits"><summary>{text.limits}</summary><ul>{report.ignored.map(reason => <li key={reason}>{reason}</li>)}</ul><details><summary>{text.rawTail}</summary>{report.ignoredFragments.map(fragment => <div key={fragment.side}><strong>{fragment.side === 'source' ? text.source : text.target}</strong><pre>{fragment.rawSql}</pre></div>)}</details></details></>}
  </div><footer className="modal-footer"><button className="primary" disabled={busy || closing || previewBusy} onClick={compare}>{text.start}</button><button disabled={!busy || closing} onClick={() => void cancel().catch(reason => setError(reason instanceof Error ? reason.message : text.failed))}>{text.cancel}</button><button disabled={!report || !selected.length || selected.length > 100 || busy || closing || previewBusy} onClick={generatePreview}>{text.preview}</button><button disabled={!preview?.statements.length || busy || closing || previewBusy} onClick={() => void savePreview()}>{text.save}</button><span className="grow"/><button disabled={closing} onClick={() => void close()}>{closeLabel}</button></footer></Modal>;
}
