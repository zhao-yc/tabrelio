import { useEffect, useRef, useState } from 'react';
import { postgresIdentifier, postgresRelationName } from '../../shared/postgresSql';
import { postgresViewCompareSchema, type PostgresViewCompareInput, type PostgresViewPair,
  type PostgresViewComparison, type PostgresViewStaged, type PostgresViewSyncAction, type PostgresViewSyncPreview } from '../../shared/postgresViewCompare';
import { errorMessage, invoke, uid } from '../lib';
import { postgresViewBatchZh as batchText, postgresViewCompareZh as text } from '../locales/postgresViewCompare.zh-CN';
import { PostgresViewBatchDialog } from './PostgresViewBatchDialog';
import { PostgresViewStructureDifferences } from './PostgresStructureDifferences';
import { CompareEndpoint } from './ServerDataCompareDialog';
import { ErrorBox, Field, Modal } from './ui';
import { StructureScriptExport } from './StructureScriptExport';

type Endpoint = PostgresViewCompareInput['source'];
type Sides = Pick<PostgresViewCompareInput, 'source' | 'target'>;

/** 选择和确认跟随比较快照。提交回执不明时保留现场供核对。 */
export function PostgresViewCompareDialog({ connections, initial, onBack, onClose, onDirtyChange, onRefresh, onStage, onRemember, initialPair, staged }: {
  connections: readonly { id: string; name: string }[]; initial: Sides;
  onBack(): void; onClose(): void; onDirtyChange(value: boolean): void; onRefresh(connectionId: string): void;
  onStage?(view: PostgresViewStaged): string | undefined; onRemember?(view: PostgresViewPair): string | undefined;
  initialPair?: PostgresViewPair; staged?: PostgresViewStaged;
}) {
  const pair = staged ?? initialPair;
  const initialName = pair?.create ? postgresRelationName(pair.target) : undefined;
  const [source, setSource] = useState<Endpoint>({ ...initial.source, table: pair?.source ?? '' });
  const [target, setTarget] = useState<Endpoint>({ ...initial.target, table: pair && !pair.create ? pair.target : '' });
  const [create, setCreate] = useState(pair?.create ?? false), [schema, setSchema] = useState(initialName?.schema ?? ''), [name, setName] = useState(initialName?.name ?? '');
  const [schemas, setSchemas] = useState<string[]>(), [schemaError, setSchemaError] = useState('');
  const [report, setReport] = useState<PostgresViewComparison>(), [selected, setSelected] = useState<PostgresViewSyncAction[]>([]);
  const [preview, setPreview] = useState<PostgresViewSyncPreview>(), [confirmation, setConfirmation] = useState('');
  const [running, setRunning] = useState<'read' | 'preview' | 'apply'>(), [cancelling, setCancelling] = useState(false);
  const [unknown, setUnknown] = useState(false), [error, setError] = useState(''), [message, setMessage] = useState('');
  const [batch, setBatch] = useState(false);
  const active = useRef<string | undefined>(undefined);
  const busy = !!running, disabled = busy || unknown;
  useEffect(() => { onDirtyChange(busy); return () => onDirtyChange(false); }, [busy, onDirtyChange]);
  const { connectionId, database } = target;
  useEffect(() => {
    setSchemas(undefined); setSchemaError('');
    if (!create || !connectionId || !database) return;
    let current = true;
    void invoke('postgres.createTable.schemas', { connectionId, database }).then(items => {
      if (current) { setSchemas(items); setSchema(previous => items.includes(previous) ? previous : items[0] ?? ''); }
    }).catch(reason => { if (current) setSchemaError(errorMessage(reason)); });
    return () => { current = false; };
  }, [create, connectionId, database]);
  const relation = create && schemas?.includes(schema) && name && !name.includes('\0') ? postgresIdentifier(schema) + '.' + postgresIdentifier(name) : '';
  const destination = create ? { ...target, table: relation } : target;
  const ready = !!(source.table && destination.table && destination.database && source.database);

  function clearPreview() { setPreview(undefined); setConfirmation(''); setError(''); setMessage(''); }
  function edit(change: () => void) {
    if (active.current || unknown) return;
    change(); setReport(undefined); setSelected([]); clearPreview();
  }

  function remember() {
    if (active.current || unknown || !ready || !onRemember) return;
    const request = postgresViewCompareSchema.safeParse({ source, target: destination, taskId: uid(), create });
    if (!request.success) { setError(request.error.issues[0]?.message ?? text.stale); return; }
    setError(onRemember({ source: source.table, target: destination.table, create }) ?? '');
  }

  async function run(operation: 'read' | 'preview' | 'apply') {
    if (active.current || unknown || !ready || operation !== 'read' && (!report || !selected.length) ||
        operation === 'apply' && (!preview || preview.confirmation !== confirmation)) return;
    const taskId = uid();
    const request = postgresViewCompareSchema.safeParse({ source, target: destination, taskId, create });
    if (!request.success) { setError(request.error.issues[0]?.message ?? text.stale); return; }
    active.current = taskId; setRunning(operation); clearPreview();
    try {
      if (operation === 'read') {
        setReport(undefined); setSelected([]);
        const next = await invoke('postgres.structureCompare.view.read', request.data);
        setReport(next);
        if (staged?.comparison === next.stamp) setSelected(staged.selected);
      } else {
        const input = { ...request.data, comparison: report!.stamp, selected };
        if (operation === 'preview') setPreview(await invoke('postgres.structureCompare.view.preview', input));
        else {
          const receipt = await invoke('postgres.structureCompare.view.apply', { ...input, confirmation, token: preview!.token });
          if (receipt.outcome === 'committed') {
            setMessage(receipt.message); setReport(undefined); setSelected([]); onRefresh(target.connectionId);
          } else { setUnknown(receipt.outcome === 'unknown'); setError(receipt.message); }
        }
      }
    } catch (reason) { setError(errorMessage(reason)); if (operation === 'apply') setUnknown(true); }
    finally { active.current = undefined; setRunning(undefined); setCancelling(false); }
  }

  async function cancel() {
    const taskId = active.current;
    if (!taskId || cancelling) return;
    setCancelling(true);
    try { await invoke('query.cancel', { taskId }); }
    catch (reason) { if (active.current === taskId) { setError(errorMessage(reason)); setCancelling(false); } }
  }

  if (batch) return <PostgresViewBatchDialog connections={connections} initial={{ source, target }} onDirtyChange={onDirtyChange}
    onBack={() => setBatch(false)} onClose={onClose} onRefresh={onRefresh}/>;
  return <Modal title={text.title} wide onClose={() => { if (!active.current) onClose(); }}>
    <div className="modal-content" aria-busy={busy}>
      <p>{onStage ? text.stagedDirection : text.direction}</p>
      <Field label={text.mode}><select aria-label={text.mode} value={create ? 'create' : 'existing'} disabled={disabled} onChange={event => edit(() => {
        const creating = event.target.value === 'create';
        setCreate(creating);
        if (creating && !name && source.table) setName(postgresRelationName(source.table).name);
      })}><option value="existing">{text.existing}</option><option value="create">{text.create}</option></select></Field>
      <div className="form-grid">
        <CompareEndpoint label={text.source} connections={connections} disabled={disabled} value={source} dialect="postgres" viewLabel={text.view} fixedScope={!!onStage}
          change={value => edit(() => setSource(value))}/>
        <CompareEndpoint label={text.target} connections={connections} disabled={disabled} value={target} dialect="postgres" viewLabel={text.view} fixedScope={!!onStage}
          showTable={!create} change={value => edit(() => setTarget(value))}/>
      </div>
      {create && <div className="form-grid">
        <Field label={text.schema}><select aria-label={text.schema} value={schema} disabled={disabled || !schemas?.length}
          onChange={event => edit(() => setSchema(event.target.value))}>
          <option value="">—</option>{schemas?.map(item => <option key={item}>{item}</option>)}
        </select></Field>
        <Field label={text.viewName}><input aria-label={text.viewName} value={name} maxLength={63} disabled={disabled}
          onChange={event => edit(() => setName(event.target.value))}/></Field>
        {schemas?.length === 0 && <p>{text.noSchemas}</p>}
        <ErrorBox message={schemaError}/>
      </div>}
      {report && <PostgresViewStructureDifferences report={report} selected={selected} disabled={disabled} pick={(action, checked) => {
        if (active.current) return;
        clearPreview();
        setSelected(current => checked ? [...current, action] : current.filter(item => item !== action));
      }}/>}
      {preview && <fieldset><legend>{text.statements}</legend>
        <p>{connections.find(connection => connection.id === target.connectionId)?.name} / <strong>{preview.confirmation}</strong></p>
        <pre className="pg-create-sql">{preview.sql.join(';\n\n') + ';'}</pre>
        <StructureScriptExport key={preview.token} disabled={disabled}
          save={() => invoke('postgres.structureCompare.exportSql', { token: preview.token })}/>
        <Field label={text.confirmation}><input aria-label={text.confirmation} value={confirmation} onChange={event => setConfirmation(event.target.value)}/></Field>
      </fieldset>}
      {busy && <p role="status">{running === 'apply' ? text.applying : text.comparing}</p>}
      {message && <p role="status">{message}</p>}
      <ErrorBox message={error}/>
    </div>
    <footer className="modal-footer">
      {onStage ? <button disabled={busy} onClick={onBack}>{text.backToQueue}</button> : <>
        <button disabled={busy} onClick={onClose}>{text.close}</button>
        <button disabled={busy} onClick={onBack}>{text.back}</button>
        <button disabled={disabled} onClick={() => edit(() => setBatch(true))}>{batchText.open}</button>
      </>}
      {busy && <button disabled={cancelling} onClick={() => void cancel()}>{text.cancel}</button>}
      <button disabled={disabled || !ready} onClick={() => void run('read')}>{text.run}</button>
      {onRemember && <button disabled={disabled || !ready} onClick={remember}>{text.remember}</button>}
      {onStage ? <button className="primary" disabled={disabled || !report || !selected.length} onClick={() => {
        if (!active.current && report) setError(onStage({ source: source.table, target: destination.table, create, selected, comparison: report.stamp }) ?? '');
      }}>{text.stage}</button> : <>
        <button disabled={disabled || !report || !selected.length} onClick={() => void run('preview')}>{text.preview}</button>
        <button className="primary" disabled={disabled || !preview || confirmation !== preview.confirmation} onClick={() => void run('apply')}>{text.apply}</button>
      </>}
    </footer>
  </Modal>;
}
