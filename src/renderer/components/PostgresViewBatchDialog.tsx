import { useEffect, useRef, useState } from 'react';
import { postgresIdentifier, postgresRelationName } from '../../shared/postgresSql';
import { postgresViewBatchConfigurationSchema, postgresViewBatchLimits, type PostgresViewBatchPreview, type PostgresViewCompareInput } from '../../shared/postgresViewCompare';
import { errorMessage, invoke, uid } from '../lib';
import { postgresViewBatchZh as text } from '../locales/postgresViewCompare.zh-CN';
import { CompareEndpoint } from './ServerDataCompareDialog';
import { ErrorBox, Field, Modal } from './ui';
import { StructureScriptExport } from './StructureScriptExport';

type Sides = Pick<PostgresViewCompareInput, 'source' | 'target'>;
type Entry = { source: string; schema: string; name: string };
const scope = ({ connectionId, database }: Sides['source']) => ({ connectionId, database });
const limit = postgresViewBatchLimits.views;

/** 目录与清单只用于编辑，真正的目标身份和依赖在预览及提交时由 PostgreSQL 复核。 */
export function PostgresViewBatchDialog({ connections, initial, onBack, onClose, onDirtyChange, onRefresh }: {
  connections: readonly { id: string; name: string }[]; initial: Sides;
  onBack(): void; onClose(): void; onDirtyChange(value: boolean): void; onRefresh(id: string): void;
}) {
  const [{ source, target }, setSides] = useState(initial);
  const [directory, setDirectory] = useState<{ views: string[]; schemas: string[] }>();
  const [entries, setEntries] = useState<Entry[]>([]), [selection, setSelection] = useState<string[]>([]), [query, setQuery] = useState('');
  const [preview, setPreview] = useState<PostgresViewBatchPreview>(), [confirmation, setConfirmation] = useState('');
  const [running, setRunning] = useState<'catalogue' | 'preview' | 'apply'>(), [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState(''), [message, setMessage] = useState(''), [unknown, setUnknown] = useState(false);
  const active = useRef<string | undefined>(undefined);
  const busy = !!running, disabled = busy || unknown || !!message;
  useEffect(() => { onDirtyChange(busy); return () => onDirtyChange(false); }, [busy, onDirtyChange]);
  const selectedNames = new Set(entries.map(entry => entry.source));
  const available = directory?.views.filter(view => !selectedNames.has(view) && view.toLowerCase().includes(query.trim().toLowerCase())) ?? [];
  const hasScopes = !!(source.connectionId && source.database && target.connectionId && target.database);
  const configuration = postgresViewBatchConfigurationSchema.safeParse({ source: scope(source), target: scope(target), views: entries.map(entry => ({
    source: entry.source,
    target: entry.schema && entry.name && !entry.name.includes('\0') ? postgresIdentifier(entry.schema) + '.' + postgresIdentifier(entry.name) : '',
  })) });
  const ready = !!directory && entries.every(entry => directory.schemas.includes(entry.schema)) && configuration.success;

  function clearPreview() { setPreview(undefined); setConfirmation(''); setError(''); }
  function edit(change: () => void) {
    if (active.current || disabled) return;
    change(); clearPreview();
  }
  function changeScope(side: keyof Sides, value: Sides[typeof side]) {
    edit(() => {
      setSides(current => ({ ...current, [side]: value }));
      setDirectory(undefined); setSelection([]); setQuery('');
      if (side === 'source') setEntries([]);
    });
  }
  function update(view: string, change: Partial<Pick<Entry, 'name' | 'schema'>>) {
    edit(() => setEntries(current => current.map(entry => entry.source === view ? { ...entry, ...change } : entry)));
  }
  function add() {
    if (!directory || !selection.length || entries.length + selection.length > limit) return;
    edit(() => {
      const added = selection.map(view => {
        const name = postgresRelationName(view);
        return { source: view, name: name.name, schema: directory.schemas.includes(name.schema) ? name.schema : directory.schemas[0] ?? '' };
      });
      setEntries([...entries, ...added]); setSelection([]);
    });
  }
  async function load() {
    if (active.current || disabled || !hasScopes) return;
    active.current = uid(); setRunning('catalogue'); clearPreview();
    try {
      const [views, schemas] = await Promise.all([
        invoke('postgres.compareData.catalogue', { ...scope(source), views: true }), invoke('postgres.createTable.schemas', scope(target)),
      ]);
      setDirectory({ views, schemas }); setEntries(current => current.filter(entry => views.includes(entry.source))); setSelection([]);
    } catch (reason) { setError(errorMessage(reason)); }
    finally { active.current = undefined; setRunning(undefined); }
  }
  async function run(write: boolean) {
    const approval = preview;
    if (active.current || disabled || !ready || !configuration.success || write && (!approval || approval.confirmation !== confirmation)) return;
    const taskId = uid(), request = { ...configuration.data, taskId };
    active.current = taskId; setRunning(write ? 'apply' : 'preview'); clearPreview();
    try {
      if (write && approval) {
        const result = await invoke('postgres.structureCompare.view.batch.apply', { ...request, confirmation, token: approval.token });
        if (result.outcome === 'committed') { setMessage(result.message); onRefresh(target.connectionId); }
        else { setUnknown(result.outcome === 'unknown'); setError(result.message); }
      } else setPreview(await invoke('postgres.structureCompare.view.batch.preview', request));
    } catch (reason) { setError(errorMessage(reason)); if (write) setUnknown(true); }
    finally { active.current = undefined; setRunning(undefined); setCancelling(false); }
  }
  async function cancel() {
    const taskId = active.current;
    if (!taskId || running === 'catalogue' || cancelling) return;
    setCancelling(true);
    try { await invoke('query.cancel', { taskId }); }
    catch (reason) { if (active.current === taskId) { setError(errorMessage(reason)); setCancelling(false); } }
  }
  return <Modal title={text.title} wide onClose={() => { if (!active.current) onClose(); }}>
    <div className="modal-content" aria-busy={busy}>
      <p>{text.direction}</p>
      <div className="form-grid">
        <CompareEndpoint label={text.source} connections={connections} disabled={disabled} value={source} dialect="postgres" showTable={false}
          change={value => changeScope('source', value)}/>
        <CompareEndpoint label={text.target} connections={connections} disabled={disabled} value={target} dialect="postgres" showTable={false}
          change={value => changeScope('target', value)}/>
      </div>
      <button disabled={disabled || !hasScopes} onClick={() => void load()}>{text.load}</button>
      {directory && <>
        <Field label={text.search}><input value={query} disabled={disabled} onChange={event => { setQuery(event.target.value); setSelection([]); }}/></Field>
        <Field label={text.available}><select aria-label={text.available} multiple size={5} value={selection} disabled={disabled}
          onChange={event => setSelection(Array.from(event.target.selectedOptions, item => item.value))}>
          {available.map(view => <option key={view}>{view}</option>)}
        </select></Field>
        <div className="inline-field"><button disabled={disabled || !selection.length || entries.length + selection.length > limit}
          onClick={add}>{text.add}</button><span>{text.selectedCount(entries.length, limit)}</span></div>
        {!directory.schemas.length && <p>{text.noSchemas}</p>}
      </>}
      {entries.map(entry => <fieldset key={entry.source}><legend>{entry.source}</legend>
        <div className="form-grid">
          <Field label={text.schema}><select aria-label={text.schemaFor(entry.source)} disabled={disabled || !directory} value={entry.schema}
            onChange={event => update(entry.source, { schema: event.target.value })}>
            <option value="">—</option>{entry.schema && !directory?.schemas.includes(entry.schema) && <option disabled>{entry.schema}</option>}
            {directory?.schemas.map(schema => <option key={schema}>{schema}</option>)}
          </select></Field>
          <Field label={text.viewName}><input aria-label={text.nameFor(entry.source)} disabled={disabled} value={entry.name}
            maxLength={63} onChange={event => update(entry.source, { name: event.target.value })}/></Field>
        </div>
        <button disabled={disabled} onClick={() => edit(() => setEntries(current => current.filter(item => item !== entry)))}>{text.remove}</button>
      </fieldset>)}
      {directory && !ready && <p>{text.invalid}</p>}
      {preview && <fieldset><legend>{text.statements}</legend>
        <p>{connections.find(item => item.id === target.connectionId)?.name} / <strong>{preview.confirmation}</strong></p>
        <ol>{preview.views.map(view => <li key={view.source}>{view.source} → {view.target}
          {!!view.dependencies.length && <p>{text.dependencies} · {view.dependencies.join('、')}</p>}</li>)}</ol>
        <pre className="pg-create-sql">{preview.sql.join(';\n\n') + ';'}</pre>
        <StructureScriptExport key={preview.token} disabled={disabled}
          save={() => invoke('postgres.structureCompare.exportSql', { token: preview.token })}/>
        <Field label={text.confirmation}><input aria-label={text.confirmation} value={confirmation} onChange={event => setConfirmation(event.target.value)}/></Field>
      </fieldset>}
      {busy && <p role="status">{running === 'catalogue' ? text.loading : running === 'apply' ? text.applying : text.comparing}</p>}
      {message && <p role="status">{message}</p>}
      <ErrorBox message={error}/>
    </div>
    <footer className="modal-footer">
      <button disabled={busy} onClick={onClose}>{text.close}</button>
      <button disabled={busy} onClick={onBack}>{text.back}</button>
      {busy && running !== 'catalogue' && <button disabled={cancelling} onClick={() => void cancel()}>{text.cancel}</button>}
      <button disabled={disabled || !ready} onClick={() => void run(false)}>{text.preview}</button>
      <button className="primary" disabled={disabled || !preview || confirmation !== preview.confirmation} onClick={() => void run(true)}>{text.apply}</button>
    </footer>
  </Modal>;
}
