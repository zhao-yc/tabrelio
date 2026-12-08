import { useEffect, useRef, useState } from 'react';
import type { PostgresCreateTablePreview, PostgresCreateTableTarget } from '../../shared/postgresCreateTable';
import { postgresTableCopyPreviewSchema, type PostgresTableCopyInput } from '../../shared/postgresTableCopy';
import { postgresStagedTablePreviewSchema, type PostgresStagedTableInput } from '../../shared/postgresStagedTable';
import { errorMessage, invoke, uid } from '../lib';
import { postgresTableCopyZh as text } from '../locales/postgresTableCopy.zh-CN';
import { usePostgresRecordTransfer } from '../postgresRecordTransfer';
import { useWorkspace } from '../store';
import { ErrorBox, Field, Modal, Spinner } from './ui';

/** 预览仅属于当前来源、目标输入和连接修订，真实提交回执优先于界面收尾。 */
export function PostgresTableCopyDialog({ target, source, staged, onDirtyChange, onCreated, onClose }: {
  target: PostgresCreateTableTarget;
  source: string;
  staged?: Pick<PostgresStagedTableInput, 'columns' | 'rows'> & { current(): boolean };
  onDirtyChange(dirty: boolean): void;
  onCreated(table: string, version: number, message: string): void;
  onClose(): void;
}) {
  const { connectionId, database } = target;
  const version = useWorkspace(state => state.connectionVersions[connectionId] ?? 0);
  const [schemas, setSchemas] = useState<string[]>([]), [schema, setSchema] = useState('');
  const [name, setName] = useState(''), [mode, setMode] = useState<PostgresTableCopyInput['mode']>('structure');
  const [includeForeignKeys, setIncludeForeignKeys] = useState(false);
  const [includeTriggers, setIncludeTriggers] = useState(false);
  const [includePolicies, setIncludePolicies] = useState(false);
  const [busy, setBusy] = useState(false), [loading, setLoading] = useState(true);
  const [preview, setPreview] = useState<PostgresCreateTablePreview>(), [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState(''), [unknown, setUnknown] = useState(false);
  const [copying, setCopying] = useState(false), [cancelling, setCancelling] = useState(false);
  const [message, setMessage] = useState('');
  const lifecycle = useRef<object | undefined>(undefined), operation = useRef(false);
  const activeCopy = useRef<{ id: string; cancelRequested: boolean } | undefined>(undefined);
  const stagedToken = useRef<string | undefined>(undefined);
  const stagedCurrent = usePostgresRecordTransfer(() => staged?.current() ?? true);

  // 预览持有记录参数，丢弃时立即通知引擎释放对应批次。
  function releaseStaged(token = stagedToken.current) {
    if (!token) return;
    if (stagedToken.current === token) stagedToken.current = undefined;
    void invoke('postgres.createTable.staged.release', { connectionId, database, token }).catch(() => undefined);
  }
  useEffect(() => {
    const owner = {};
    lifecycle.current = owner;
    setLoading(true); setPreview(undefined); setConfirmed(false); setSchemas([]);
    void invoke('postgres.createTable.schemas', { connectionId, database }).then(list => {
      if (lifecycle.current !== owner) return;
      setSchemas(list); setSchema(previous => list.includes(previous) ? previous : list[0] ?? '');
    }, reason => {
      if (lifecycle.current === owner) setError(errorMessage(reason));
    }).finally(() => { if (lifecycle.current === owner) setLoading(false); });
    return () => {
      if (lifecycle.current === owner) lifecycle.current = undefined;
      releaseStaged();
    };
  }, [connectionId, database, source, staged, version]);
  useEffect(() => { if (!stagedCurrent) releaseStaged(); }, [stagedCurrent]);
  useEffect(() => { onDirtyChange(busy); return () => onDirtyChange(false); }, [busy, onDirtyChange]);

  const current = () => !!lifecycle.current && (staged?.current() ?? true) && (useWorkspace.getState().connectionVersions[connectionId] ?? 0) === version;
  function edit(change: () => void) {
    if (operation.current || unknown || !current()) return;
    releaseStaged();
    setPreview(undefined); setConfirmed(false); setError(''); setMessage(''); change();
  }

  async function prepare() {
    if (operation.current || loading || unknown || !current()) return;
    const targetInput = { connectionId, database, schema, name };
    const stagedInput = staged && postgresStagedTablePreviewSchema.safeParse({ ...targetInput, columns: staged.columns, rows: staged.rows });
    const copyInput = !staged && postgresTableCopyPreviewSchema.safeParse({ ...targetInput, source, mode, includeForeignKeys, includeTriggers, includePolicies });
    const failure = stagedInput || copyInput;
    if (failure && !failure.success) { setError(failure.error.issues[0]?.message ?? text.changed); return; }
    const owner = lifecycle.current;
    releaseStaged();
    operation.current = true; setBusy(true); setError(''); setMessage(''); setPreview(undefined); setConfirmed(false);
    try {
      const result = stagedInput && stagedInput.success ? await invoke('postgres.createTable.staged.preview', stagedInput.data)
        : copyInput && copyInput.success ? await invoke('postgres.createTable.copy.preview', copyInput.data) : undefined;
      if (!result) return;
      if (lifecycle.current === owner && current()) {
        if (staged) stagedToken.current = result.token;
        setPreview(result);
      } else if (staged) releaseStaged(result.token);
    } catch (reason) { if (lifecycle.current === owner) setError(errorMessage(reason)); }
    finally { operation.current = false; setBusy(false); }
  }

  async function apply() {
    if (operation.current || !confirmed || !preview || !current()) return;
    stagedToken.current = undefined;
    const task = activeCopy.current = { id: uid(), cancelRequested: false };
    operation.current = true; setBusy(true); setCopying(true); setError(''); setMessage(''); setPreview(undefined); setConfirmed(false);
    try {
      const input = { connectionId, database, token: preview.token, confirmed: true as const, taskId: task.id };
      const result = await invoke(staged ? 'postgres.createTable.staged.apply' : 'postgres.createTable.copy.apply', input);
      if (result.outcome === 'committed' && result.table) {
        const message = result.copiedRows === undefined ? result.message : result.message + '。' + (staged ? text.stagedRows : text.copied)(result.copiedRows);
        onCreated(result.table, version, message); onClose();
      } else if (result.cancelled) {
        setError(''); setMessage(result.message);
      } else {
        setUnknown(result.outcome === 'unknown'); setError(result.outcome === 'unknown' ? text.unknown + ' ' + result.message : result.message);
      }
    } catch (reason) { setUnknown(true); setError(text.unknown + ' ' + errorMessage(reason)); }
    finally {
      activeCopy.current = undefined;
      operation.current = false; setBusy(false); setCopying(false); setCancelling(false);
    }
  }

  async function cancel() {
    const task = activeCopy.current;
    if (!task || task.cancelRequested) return;
    task.cancelRequested = true;
    setCancelling(true); setError('');
    try { await invoke('query.cancel', { taskId: task.id }); }
    catch (reason) {
      if (activeCopy.current !== task) return;
      task.cancelRequested = false;
      setCancelling(false); setError(errorMessage(reason));
    }
  }

  const close = () => { if (!operation.current) onClose(); };
  return <Modal title={staged ? text.stagedTitle : text.title} wide onClose={close}>
    <div className="modal-content">
      <p><strong>{source}</strong></p>
      {staged ? <p>{text.stagedScope}</p> : <><p>{text.scope}</p><p>{text.dataScope}</p></>}
      {loading ? <Spinner/> : <div className="form-grid">
        <Field label={text.schema}><select aria-label={text.schema} disabled={busy || unknown} value={schema} onChange={event => edit(() => setSchema(event.target.value))}>
          {schemas.map(value => <option key={value}>{value}</option>)}
        </select></Field>
        <Field label={text.name}><input aria-label={text.name} disabled={busy || unknown} maxLength={63} value={name} onChange={event => edit(() => setName(event.target.value))}/></Field>
        {!staged && <Field label={text.mode}><select aria-label={text.mode} disabled={busy || unknown} value={mode} onChange={event => edit(() => setMode(event.target.value === 'data' ? 'data' : 'structure'))}>
          <option value="structure">{text.structure}</option><option value="data">{text.data}</option>
        </select></Field>}
      </div>}
      {!loading && !staged && <label><input type="checkbox" aria-label={text.foreignKeys} disabled={busy || unknown}
        checked={includeForeignKeys} onChange={event => edit(() => setIncludeForeignKeys(event.target.checked))}/> {text.foreignKeys}</label>}
      {includeForeignKeys && <p>{text.foreignKeysScope}</p>}
      {!loading && !staged && <label><input type="checkbox" aria-label={text.triggers} disabled={busy || unknown}
        checked={includeTriggers} onChange={event => edit(() => setIncludeTriggers(event.target.checked))}/> {text.triggers}</label>}
      {includeTriggers && <p>{text.triggersScope}</p>}
      {!loading && !staged && <label><input type="checkbox" aria-label={text.policies} disabled={busy || unknown}
        checked={includePolicies} onChange={event => edit(() => setIncludePolicies(event.target.checked))}/> {text.policies}</label>}
      {includePolicies && <p>{text.policiesScope}</p>}
      {preview && stagedCurrent && <><pre className="pg-create-sql">{preview.statements.join(';\n\n')};</pre>
        <label><input type="checkbox" aria-label={text.confirm} checked={confirmed} onChange={event => setConfirmed(event.target.checked)}/> {text.confirm}</label></>}
      <ErrorBox message={error || (!stagedCurrent ? text.stagedChanged : '')}/>
      {(copying || message) && <p role="status">{copying ? (cancelling ? text.cancelling : staged ? text.stagedWriting : text.copying) : message}</p>}
    </div>
    <footer className="modal-footer"><button disabled={busy} onClick={close}>{text.close}</button>
      {copying && <button disabled={cancelling} onClick={() => void cancel()}>{staged ? text.stagedCancel : text.cancel}</button>}
      <button disabled={busy || loading || unknown || !name || !schema || !stagedCurrent} onClick={() => void prepare()}>{staged ? text.stagedPreview : text.preview}</button>
      <button className="primary" disabled={busy || !preview || !confirmed || unknown || !stagedCurrent} onClick={() => void apply()}>{staged ? text.stagedApply : text.apply}</button></footer>
  </Modal>;
}
