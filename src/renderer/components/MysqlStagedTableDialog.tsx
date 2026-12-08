import { useEffect, useRef, useState } from 'react';
import { mysqlStagedTablePreviewSchema, type MysqlStagedTableInput, type MysqlStagedTablePreview, type MysqlStagedTableResult } from '../../shared/mysqlStagedTable';
import { tableCreateConfirmation } from '../../shared/tableCreate';
import { errorMessage, invoke, uid } from '../lib';
import { mysqlStagedTableZh as text } from '../locales/mysqlStagedTable.zh-CN';
import { usePostgresRecordTransfer } from '../postgresRecordTransfer';
import { useWorkspace } from '../store';
import { ErrorBox, Field, Modal } from './ui';

type Draft = Pick<MysqlStagedTableInput, 'connectionId' | 'database' | 'columns' | 'rows'> & {
  label: string; dialect: 'mysql' | 'mariadb'; current(): boolean;
};

/** 确认只使用本窗口的一次性预览，已有发布回执总是交回工作区。 */
export function MysqlStagedTableDialog({ draft, onClose, onPublished, onBusy }: {
  draft: Draft; onClose(): void; onPublished(result: MysqlStagedTableResult): void; onBusy(value: boolean): void;
}) {
  const { connectionId, database } = draft;
  const version = useWorkspace(state => state.connectionVersions[connectionId] ?? 0);
  const sourceCurrent = usePostgresRecordTransfer(() => draft.current());
  const [table, setTable] = useState(''), [confirmation, setConfirmation] = useState('');
  const [preview, setPreview] = useState<MysqlStagedTablePreview>();
  const [error, setError] = useState(''), [busy, setBusy] = useState(false), [cancelled, setCancelled] = useState(false);
  const [receipt, setReceipt] = useState<MysqlStagedTableResult>(), [unknown, setUnknown] = useState(false);
  const lease = useRef<string | undefined>(undefined), task = useRef<{ id: string; cancelled: boolean } | undefined>(undefined);
  const owner = useRef<object | undefined>(undefined);
  const current = () => !!owner.current && draft.current() && (useWorkspace.getState().connectionVersions[connectionId] ?? 0) === version;

  function release(token = lease.current) {
    if (!token) return;
    if (lease.current === token) lease.current = undefined;
    void invoke('mysql.stagedTable.release', { connectionId, token }).catch(() => undefined);
  }
  useEffect(() => {
    owner.current = {};
    setPreview(undefined); setConfirmation('');
    return () => { owner.current = undefined; release(); };
  }, [draft, version]);
  useEffect(() => { if (!sourceCurrent) release(); }, [sourceCurrent]);

  async function run(action: (operation: { id: string; cancelled: boolean }) => Promise<void>, id: string = uid()) {
    if (task.current || !current() || unknown || receipt) return;
    const operation = task.current = { id, cancelled: false };
    setError(''); setBusy(true); setCancelled(false); onBusy(true);
    try { await action(operation); }
    finally { task.current = undefined; setBusy(false); onBusy(false); }
  }

  async function prepare() {
    if (task.current || !current()) return;
    const input = mysqlStagedTablePreviewSchema.safeParse({ connectionId, database, table, columns: draft.columns, rows: draft.rows, taskId: uid() });
    if (!input.success) { setError(input.error.issues[0]?.message ?? text.stale); return; }
    const tokenOwner = owner.current;
    release(); setPreview(undefined); setConfirmation('');
    await run(async operation => {
      try {
        const result = await invoke('mysql.stagedTable.preview', input.data);
        if (operation.cancelled || tokenOwner !== owner.current || !current()) { release(result.token); return; }
        lease.current = result.token;
        setPreview(result);
      } catch (reason) { setError(errorMessage(reason)); }
    }, input.data.taskId);
  }

  async function apply() {
    if (task.current || !preview || !current() || confirmation !== tableCreateConfirmation(preview.target)) return;
    const token = preview.token;
    lease.current = undefined;
    setPreview(undefined); setConfirmation('');
    await run(async operation => {
      try {
        const result = await invoke('mysql.stagedTable.apply', { connectionId, token, confirmation, taskId: operation.id });
        if (result.outcome === 'published') { setReceipt(result); onPublished(result); }
        else { setUnknown(result.outcome === 'unknown'); setError(result.message); }
      } catch (reason) { setUnknown(true); setError(text.unknown + ' ' + errorMessage(reason)); }
    });
  }

  function cancel() {
    const operation = task.current;
    if (!operation || operation.cancelled) return;
    operation.cancelled = true;
    setCancelled(true);
    void invoke('query.cancel', { taskId: operation.id }).catch(reason => {
      if (task.current !== operation) return;
      operation.cancelled = false; setCancelled(false); setError(errorMessage(reason));
    });
  }

  const disabled = busy || unknown || !!receipt || !sourceCurrent;
  const close = () => { if (!task.current) onClose(); };
  return <Modal title={text.title(draft.dialect)} wide onClose={close}>
    <div className="modal-content" aria-busy={busy}>
      <p>{draft.label} → {database}</p><p>{text.scope}</p>
      <Field label={text.table}><input aria-label={text.table} value={table} maxLength={64} disabled={disabled} onChange={event => {
        release(); setTable(event.target.value); setPreview(undefined); setConfirmation(''); setError('');
      }}/></Field>
      {preview && sourceCurrent && <><pre className="pg-create-sql" aria-label={text.sql}>{preview.statements.join(';\n\n')};</pre>
        <Field label={text.confirmation + ' · ' + tableCreateConfirmation(preview.target)}>
          <input aria-label={text.confirmation} value={confirmation} onChange={event => setConfirmation(event.target.value)}/>
        </Field></>}
      {busy && <p role="status">{cancelled ? text.stopping : text.waiting}</p>}
      {receipt && <p role="status">{receipt.message}{receipt.verified ? '。' + text.verified(receipt.count) : ''}</p>}
      <ErrorBox message={error || (!sourceCurrent && !receipt ? text.stale : '')}/>
    </div>
    <footer className="modal-footer">
      <button disabled={busy} onClick={close}>{text.close}</button>
      {busy && <button disabled={cancelled} onClick={cancel}>{text.cancel}</button>}
      <button disabled={disabled || !table} onClick={() => void prepare()}>{text.preview}</button>
      <button className="primary" disabled={disabled || !preview || confirmation !== tableCreateConfirmation(preview.target)}
        onClick={() => void apply()}>{text.apply}</button>
    </footer>
  </Modal>;
}
