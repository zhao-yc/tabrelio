import { useEffect, useRef, useState } from 'react';
import {
  postgresTableTransferPreviewSchema, postgresTableTransferZh as text,
  type PostgresTableTransferEndpoint, type PostgresTableTransferPreview,
} from '../../shared/postgresTableTransfer';
import { errorMessage, invoke, uid } from '../lib';
import { CompareEndpoint } from './ServerDataCompareDialog';
import { ErrorBox, Field, Modal } from './ui';

/** 预览跟随两端选择。执行过程中保留原任务并等待目标的提交回执。 */
export function PostgresTableTransferDialog({ connections, onDirtyChange, onClose }: {
  connections: readonly { id: string; name: string }[];
  onDirtyChange(busy: boolean): void;
  onClose(): void;
}) {
  const initial = { connectionId: connections.length === 1 ? connections[0].id : '', database: '', table: '' };
  const [source, setSource] = useState<PostgresTableTransferEndpoint>(initial);
  const [target, setTarget] = useState<PostgresTableTransferEndpoint>(initial);
  const [preview, setPreview] = useState<PostgresTableTransferPreview>();
  const [busy, setBusy] = useState(false), [cancelling, setCancelling] = useState(false);
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState(''), [message, setMessage] = useState('');
  const [unknown, setUnknown] = useState(false);
  const active = useRef<string | undefined>(undefined);
  useEffect(() => { onDirtyChange(busy); return () => onDirtyChange(false); }, [busy, onDirtyChange]);

  const edit = (change: (endpoint: PostgresTableTransferEndpoint) => void, endpoint: PostgresTableTransferEndpoint) => {
    if (active.current || unknown) return;
    change(endpoint); setPreview(undefined); setConfirmation(''); setError(''); setMessage('');
  };
  async function run(write: boolean) {
    if (active.current || unknown || (write && (!preview || preview.confirmation !== confirmation))) return;
    const parsed = postgresTableTransferPreviewSchema.safeParse({ source, target, taskId: uid() });
    if (!parsed.success) { setError(parsed.error.issues[0].message); return; }
    const request = parsed.data;
    active.current = request.taskId;
    setBusy(true); setError(''); setMessage(''); setPreview(undefined);
    try {
      if (!write) setPreview(await invoke('postgres.tableTransfer.preview', request));
      else {
        const result = await invoke('postgres.tableTransfer.apply', { ...request, token: preview!.token, confirmation });
        if (result.outcome === 'committed') setMessage(result.message);
        else { setUnknown(result.outcome === 'unknown'); setError(result.message); }
      }
    } catch (reason) {
      setUnknown(write);
      setError((write ? text.unknown + ' ' : '') + errorMessage(reason));
    } finally {
      active.current = undefined;
      setBusy(false); setCancelling(false); setConfirmation('');
    }
  }
  async function cancel() {
    const taskId = active.current;
    if (!taskId || cancelling) return;
    setCancelling(true);
    try { await invoke('postgres.tableTransfer.cancel', { taskId }); }
    catch (reason) { if (active.current === taskId) { setError(errorMessage(reason)); setCancelling(false); } }
  }
  const close = () => { if (!active.current) onClose(); };
  return <Modal title={text.title} wide onClose={close}>
    <div className="modal-content" aria-busy={busy}>
      <p>{text.scope}</p>
      <div className="form-grid">
        <CompareEndpoint label={text.source} connections={connections} disabled={busy || unknown} dialect="postgres" value={source} change={value => edit(setSource, value)}/>
        <CompareEndpoint label={text.target} connections={connections} disabled={busy || unknown} dialect="postgres" value={target} change={value => edit(setTarget, value)}/>
      </div>
      {preview && <fieldset><legend>{text.preview}</legend>
        <p>{text.rows(preview.rows)} · <strong>{preview.confirmation}</strong></p>
        <details><summary>{text.sql}</summary><pre className="pg-create-sql">{preview.sql}</pre>
          <table><thead><tr><th>{text.field}</th><th>{text.type}</th></tr></thead>
            <tbody>{preview.columns.map(column => <tr key={column.name}><td>{column.name}</td><td>{column.type}{column.generated ? ' · ' + text.readback : ''}</td></tr>)}</tbody>
          </table>
        </details>
        <Field label={text.confirm}><input aria-label={text.confirm} value={confirmation} onChange={event => setConfirmation(event.target.value)}/></Field>
      </fieldset>}
      {busy && <p role="status">{text.busy}</p>}
      {message && <p role="status">{message}</p>}
      <ErrorBox message={error}/>
    </div>
    <footer className="modal-footer">
      <button disabled={busy} onClick={close}>{text.close}</button>
      {busy && <button disabled={cancelling} onClick={() => void cancel()}>{text.cancel}</button>}
      <button disabled={busy || unknown || !source.table || !target.table} onClick={() => void run(false)}>{text.preview}</button>
      <button className="primary" disabled={busy || !preview || !preview.rows || confirmation !== preview.confirmation || unknown} onClick={() => void run(true)}>{text.apply}</button>
    </footer>
  </Modal>;
}
