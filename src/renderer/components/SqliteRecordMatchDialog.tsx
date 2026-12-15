import { useEffect, useRef, useState } from 'react';
import { fileImportConflictModes } from '../../shared/fileImportConflict';
import {
  sqliteImportOutcomeCounts, sqliteImportWriteFactSchema, sqliteTableImportInspectionSchema, sqliteTableImportInspectRecordsSchema,
  sqliteTableImportOutcomeSchema, sqliteTableImportPreviewOutputSchema, type SqliteImportConflictSelection,
  type SqliteTableImportInspectOutput, type SqliteTableImportInspectRecordsInput, type SqliteTableImportOutcome,
  type SqliteTableImportPreviewOutput, type SqliteTableImportReleaseInput,
} from '../../shared/sqliteTableImport';
import { sqliteImportFactMessage } from '../../shared/sqliteTableImportFact';
import { errorMessage, invoke, uid } from '../lib';
import { sqliteRecordTransferZh as text } from '../locales/sqliteRecordTransfer.zh-CN';
import { sqliteTableImportZh as importText } from '../locales/sqliteTableImport.zh-CN';
import { useWorkspace, type WorkspaceBusyLease } from '../store';
import { ErrorBox, Field, Modal, Spinner } from './ui';

export type SqliteMappedRecords = Omit<SqliteTableImportInspectRecordsInput, 'taskId'>;
type Phase = 'inspect' | 'preview' | 'apply';
interface Operation { id: string; phase: Phase; sent: boolean; cancelled: boolean; cancel?: Promise<void>; done?: Promise<void>; }
interface Props {
  records: SqliteMappedRecords;
  current(): boolean;
  acquire(): WorkspaceBusyLease;
  onBack(): void;
  onClose(): void;
  onOutcome(outcome: SqliteTableImportOutcome | undefined): void;
}

/** 预检只读取原表。提交领取同一预览和工作区作业，占用保留到真实回执和清理结束。 */
export function SqliteRecordMatchDialog(props: Props) {
  const latest = useRef(props); latest.current = props;
  const [inspection, setInspection] = useState<SqliteTableImportInspectOutput>();
  const [preview, setPreview] = useState<SqliteTableImportPreviewOutput>();
  const [mode, setMode] = useState<SqliteImportConflictSelection['mode']>('skip-existing');
  const [keyId, setKeyId] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState<Phase>();
  const [error, setError] = useState('');
  const mounted = useRef(false), active = useRef<Operation | undefined>(undefined);
  const capabilities = useRef<SqliteTableImportReleaseInput>({});
  const { records } = props;
  const targetName = `${records.database}.${records.table}`;
  const sameTarget = ({ connectionId, database, table }: SqliteTableImportInspectOutput['target']) =>
    connectionId === records.connectionId && database === records.database && table === records.table;
  const mappedKeys = inspection?.matchKeys?.filter(key => key.parts.every(part => records.columns.includes(part.name))) ?? [];
  const keys = mode === 'skip-existing' ? mappedKeys : mappedKeys.filter(key => records.columns.some(column =>
    !key.parts.some(part => part.name === column) && !inspection?.columns.some(item => item.name === column && item.primary)));
  const key = keys.find(candidate => candidate.id === keyId) ?? keys[0];

  function report(reason: unknown) { if (mounted.current) setError(errorMessage(reason)); }
  function release(input: SqliteTableImportReleaseInput): Promise<void> {
    if (!input.inspectionId && !input.previewId) return Promise.resolve();
    return invoke('sqlite.tableImport.release', input).catch(reason => useWorkspace.getState().notify(errorMessage(reason), true));
  }
  function releaseAll(): Promise<void> {
    const input = capabilities.current; capabilities.current = {};
    return release(input);
  }
  function resetPreview(): Promise<void> {
    const previewId = capabilities.current.previewId; delete capabilities.current.previewId;
    if (mounted.current) { setPreview(undefined); setConfirmation(''); }
    return release({ previewId });
  }
  function stop(op = active.current): void {
    if (!op || op.phase === 'apply' || op.cancelled) return;
    op.cancelled = true;
    if (op.sent) op.cancel = invoke('query.cancel', { taskId: op.id }).then(() => {}, report);
  }
  function accepts(op: Operation): boolean { return mounted.current && active.current === op && !op.cancelled && latest.current.current(); }
  function run(phase: Phase, action: (op: Operation) => Promise<void>): void {
    if (active.current || !latest.current.current()) return;
    const op: Operation = { id: uid(), phase, sent: false, cancelled: false };
    active.current = op; setBusy(phase); setError('');
    op.done = (async () => {
      try { await action(op); } catch (reason) { if (!op.cancelled) report(reason); }
      finally {
        op.sent = false; await op.cancel;
        active.current = undefined;
        if (mounted.current) setBusy(undefined); else await releaseAll();
      }
    })();
  }
  function inspect(): void {
    run('inspect', async op => {
      setInspection(undefined); setPreview(undefined); setConfirmation(''); setKeyId('');
      await releaseAll(); if (!accepts(op)) return;
      const input = sqliteTableImportInspectRecordsSchema.parse({ ...records, taskId: op.id });
      op.sent = true;
      const result = sqliteTableImportInspectionSchema.parse(await invoke('sqlite.tableImport.inspectRecords', input));
      op.sent = false;
      if (!accepts(op) || !sameTarget(result.target) || result.records !== records.rows.length || result.readOnly) {
        await release({ inspectionId: result.inspectionId });
        if (accepts(op)) throw Error(text.matchInvalid);
        return;
      }
      capabilities.current = { inspectionId: result.inspectionId }; setInspection(result);
    });
  }
  function prepare(): void {
    if (!inspection || !key) return;
    if (Date.parse(inspection.expiresAt) <= Date.now()) { setError(text.matchExpired); return; }
    run('preview', async op => {
      await resetPreview(); if (!accepts(op)) return;
      op.sent = true;
      const result = sqliteTableImportPreviewOutputSchema.parse(await invoke('sqlite.tableImport.previewRecords', {
        inspectionId: inspection.inspectionId, taskId: op.id, conflict: { keyId: key.id, mode },
      }));
      op.sent = false;
      const valid = sameTarget(result.target) && result.inspectionId === inspection.inspectionId && result.records === inspection.records &&
        result.source.sha256 === inspection.source.sha256 && result.source.bytes === inspection.source.bytes && (!result.ok || result.confirmation === targetName);
      if (!accepts(op) || !valid) {
        if (result.ok) await release({ previewId: result.previewId });
        if (accepts(op)) throw Error(text.matchInvalid);
        return;
      }
      if (result.ok) capabilities.current.previewId = result.previewId;
      setPreview(result);
    });
  }
  function apply(): void {
    if (!preview?.ok || confirmation !== preview.confirmation || capabilities.current.previewId !== preview.previewId) return;
    if (Date.parse(preview.expiresAt) <= Date.now()) { setError(text.matchExpired); return; }
    run('apply', async op => {
      const lease = latest.current.acquire();
      let result: SqliteTableImportOutcome | undefined;
      try {
        if (!accepts(op) || !lease.owns()) return;
        op.sent = true;
        result = sqliteTableImportOutcomeSchema.parse(await invoke('sqlite.tableImport.apply', { previewId: preview.previewId, confirmation, taskId: op.id }));
        if (!sameTarget(result.target) || result.fact.requestedRows !== records.rows.length || result.fact.conflict?.mode !== mode) throw Error(text.matchInvalid);
      } catch (reason) {
        if (!op.sent) throw reason;
        // IPC 晚失效仍可从准确原任务恢复已确认的 COMMIT 或 ROLLBACK。
        result = undefined;
        const task = useWorkspace.getState().tasks.find(task => task.id === op.id && task.kind === 'sqlite.tableImport.apply');
        const saved = sqliteImportWriteFactSchema.safeParse(task?.sqliteWrite);
        if (saved.success && sameTarget(saved.data.target) && saved.data.requestedRows === records.rows.length && saved.data.conflict?.mode === mode &&
            (saved.data.commitAcknowledged || saved.data.rollbackAcknowledged)) {
          const fact = saved.data;
          result = { operationId: fact.operationId, target: fact.target, outcome: fact.commitAcknowledged ? 'committed' : 'rolled-back',
            fact, counts: sqliteImportOutcomeCounts(fact), message: sqliteImportFactMessage(fact), cleanupWarning: true };
        }
      } finally {
        await resetPreview(); lease.release();
      }
      if (!result || result.outcome === 'committed' || result.outcome === 'unknown') {
        await releaseAll(); latest.current.onOutcome(result);
      } else if (mounted.current) setError(result.failure ? text.matchFailed(result.failure.record, result.failure.message) : result.message);
    });
  }
  function leave(back: boolean): void {
    if (active.current) return;
    void releaseAll(); if (back) latest.current.onBack(); else latest.current.onClose();
  }
  useEffect(() => {
    let live = true; mounted.current = true;
    queueMicrotask(() => { if (live) inspect(); });
    return () => { live = false; mounted.current = false; const op = active.current; stop(op); if (!op) void releaseAll(); };
  }, []);

  const valid = props.current(), disabled = !valid || !!busy;
  return <Modal title={text.matchTitle} wide onClose={() => leave(false)}>
    <div className="modal-content">
      <p>{text.matchTarget(targetName, records.rows.length)}</p>
      <p>{text.matchHint}</p>
      {inspection && <div className="pg-table-controls">
        <Field label={text.matchMode}><select value={mode} disabled={disabled} onChange={event => { setMode(event.target.value as typeof mode); setError(''); void resetPreview(); }}>
          {fileImportConflictModes.map(value => <option key={value} value={value}>{text.matchModes[value]}</option>)}
        </select></Field>
        <Field label={text.matchKey}><select value={key?.id ?? ''} disabled={disabled || !keys.length} onChange={event => { setKeyId(event.target.value); setError(''); void resetPreview(); }}>
          {!keys.length && <option value="">{text.skip}</option>}
          {keys.map(value => <option key={value.id} value={value.id}>{value.name} ({value.parts.map(part => part.collation === 'BINARY' ? part.name : `${part.name} ${part.collation}`).join(', ')})</option>)}
        </select></Field>
      </div>}
      {inspection && !key && <p className="warning-text">{mappedKeys.length ? text.matchUpdateMissing : text.matchKeyMissing}</p>}
      {preview && <section>
        <p>{importText.reportSummary(preview.report.checkedRecords, preview.records, preview.report.invalidRecords, preview.report.issueCount)}</p>
        {!!preview.report.issues.length && <ul>{preview.report.issues.map((issue, index) => <li key={index}>{text.matchFailed(issue.record, [issue.target, issue.message].filter(Boolean).join(' · '))}</li>)}</ul>}
        {preview.ok && <><pre aria-label={text.matchSql}>{preview.sql}</pre>
          <Field label={importText.confirmationHint(preview.confirmation)}><input aria-label={importText.confirmation} value={confirmation} disabled={disabled} onChange={event => setConfirmation(event.target.value)}/></Field></>}
      </section>}
      {busy && <Spinner text={text.matchBusy}/>}
      <ErrorBox message={!valid && !busy ? importText.stale : error}/>
    </div>
    <footer className="modal-footer">
      <button type="button" disabled={!!busy} onClick={() => leave(false)}>{importText.close}</button>
      <button type="button" disabled={!!busy} onClick={() => leave(true)}>{text.matchBack}</button>
      {busy && busy !== 'apply' && <button type="button" onClick={() => stop()}>{text.matchStop}</button>}
      <button type="button" disabled={disabled} onClick={inspect}>{text.matchCheck}</button>
      <button type="button" disabled={disabled || !key} onClick={prepare}>{text.matchPreview}</button>
      <button type="button" className="primary" disabled={disabled || !preview?.ok || confirmation !== preview.confirmation} onClick={apply}>{text.matchApply}</button>
    </footer>
  </Modal>;
}
