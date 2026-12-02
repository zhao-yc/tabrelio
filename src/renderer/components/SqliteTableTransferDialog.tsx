import { useEffect, useRef, useState } from 'react';
import type { SqliteConnectionProfile } from '../../shared/contracts';
import { sqliteTableCopyBatchLimit, sqliteTableCreatePreviewSchema, type SqliteTableCreateOutcome, type SqliteTableCreatePreviewInput, type SqliteTableCreatePreviewOutput } from '../../shared/sqliteTableCreate';
import { errorMessage, invoke, uid } from '../lib';
import { sqliteTableTransferZh as text } from '../locales/sqliteTableTransfer.zh-CN';
import { sqliteTableDraft } from '../sqliteTableBrowser';
import { ErrorBox, Field, Modal } from './ui';
import { SqliteTransferMapping, type SqliteTransferColumns } from './SqliteTransferMapping';
import { SqliteTransferSourceFilter, type SqliteTransferFilterDraft } from './SqliteTransferSourceFilter';

type Pair = { source: string; name: string; columns?: SqliteTransferColumns; filter?: SqliteTransferFilterDraft };
type Preview = { plan: SqliteTableCreatePreviewOutput; sourceVersion: number; targetVersion: number };
const release = (previewId: string) => invoke('sqlite.tableCreate.release', { previewId }).catch(() => {});

export function SqliteTableTransferDialog({ connections, versions, onCommitted, onClose }: {
  connections: readonly SqliteConnectionProfile[]; versions: Readonly<Record<string, number>>;
  onCommitted(result: SqliteTableCreateOutcome, version: number, writtenTables?: readonly string[]): void; onClose(): void;
}) {
  const [source, setSource] = useState(''), [target, setTarget] = useState('');
  const [objects, setObjects] = useState<{ id: string; names: string[] }>();
  const [loading, setLoading] = useState(false), [filter, setFilter] = useState(''), [selected, setSelected] = useState<string[]>([]);
  const [tables, setTables] = useState<Pair[]>([]), [mode, setMode] = useState<'structure' | 'data' | 'append' | 'merge'>('data');
  const writesExisting = mode === 'append' || mode === 'merge';
  const [targets, setTargets] = useState<{ id: string; version: number; names: string[] }>();
  const [preview, setPreview] = useState<Preview>();
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false), [stopping, setStopping] = useState(false), [unknown, setUnknown] = useState(false);
  const [error, setError] = useState(''), [receipt, setReceipt] = useState('');
  const active = useRef<string | undefined>(undefined), ownedPreview = useRef<Preview | undefined>(undefined), alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (active.current) void invoke('query.cancel', { taskId: active.current }).catch(() => {});
      if (ownedPreview.current) void release(ownedPreview.current.plan.previewId);
      ownedPreview.current = undefined;
    };
  }, []);
  useEffect(() => {
    if (!source) { setLoading(false); return; }
    let current = true;
    setLoading(true);
    void invoke('metadata.objects', { connectionId: source, database: 'main', tableDetails: true }).then(result => {
      if (current) setObjects({ id: source, names: result.filter(item => item.kind === 'table' &&
        (item.details?.relation === 'rowid' || item.details?.relation === 'withoutRowid')).map(item => item.name) });
    }).catch(reason => { if (current) setError(errorMessage(reason)); }).finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [source, versions[source]]);

  useEffect(() => {
    if (!writesExisting || !target) return;
    let current = true;
    void invoke('metadata.objects', { connectionId: target, database: 'main', tableDetails: true }).then(result => {
      if (current) setTargets({ id: target, version: versions[target] ?? 0, names: result.filter(item => item.kind === 'table' &&
        (item.details?.relation === 'rowid' || item.details?.relation === 'withoutRowid')).map(item => item.name) });
    }).catch(reason => { if (current) setError(errorMessage(reason)); });
    return () => { current = false; };
  }, [target, writesExisting, versions[target]]);

  const validEndpoints = source && target && source !== target && connections.some(item => item.id === source) &&
    connections.some(item => item.id === target && !item.sqlite.readOnly);
  const matches = (value: Preview) => validEndpoints && value.sourceVersion === (versions[source] ?? 0) &&
    value.targetVersion === (versions[target] ?? 0) && value.plan.target.connectionId === target;
  const currentPreview = preview && matches(preview) ? preview : undefined;
  const names = objects?.id === source ? objects.names : [];
  const available = names.filter(name => name.toLowerCase().includes(filter.trim().toLowerCase()) && !tables.some(pair => pair.source === name));
  const disabled = busy || unknown;
  const targetNames = targets?.id === target && targets.version === (versions[target] ?? 0) ? targets.names : undefined;
  const tableReady = writesExisting ? tables.length > 0 && !!targetNames &&
    tables.every(pair => targetNames.includes(pair.name) && pair.columns?.length !== 0) : tables.length >= 2;

  function clearPreview() {
    const previous = ownedPreview.current;
    ownedPreview.current = undefined;
    setPreview(undefined); setConfirmation('');
    if (previous) void release(previous.plan.previewId);
  }
  function edit(action: () => void) {
    if (active.current || unknown) return;
    clearPreview(); setError(''); setReceipt(''); action();
  }

  /** 所有文件写入仍通过原建表应用令牌，迟到的只读预览必须释放。 */
  async function run(apply: boolean) {
    if (active.current || !validEndpoints || unknown || !apply && !tableReady) return;
    const reviewed = currentPreview, taskId = uid();
    if (apply && (!reviewed || reviewed !== ownedPreview.current || confirmation !== reviewed.plan.confirmation)) return;
    if (apply && Date.parse(reviewed!.plan.expiresAt) <= Date.now()) { clearPreview(); setError(text.changed); return; }
    let request: SqliteTableCreatePreviewInput | undefined;
    if (!apply) {
      try {
        const pairs = tables.map(({ source: table, name, columns, filter }) => {
          const selected = mode !== 'structure' && filter?.filters.some(rule => rule.enabled !== false)
            ? sqliteTableDraft({ connectionId: source, database: 'main', table }, 1, filter.mode, filter.filters, []) : undefined;
          return { source: table, name, ...(writesExisting && columns ? { columns } : {}),
            ...(selected ? { sourceFilter: { mode: selected.mode, filters: selected.filters } } : {}) };
        });
        const parsed = sqliteTableCreatePreviewSchema.safeParse({ connectionId: target, database: 'main', taskId,
          copy: { sourceConnectionId: source, mode, tables: pairs } });
        if (!parsed.success) { setError(parsed.error.issues[0]?.message ?? text.hint); return; }
        request = parsed.data;
      } catch (reason) { setError(errorMessage(reason)); return; }
    }
    active.current = taskId;
    if (apply) { ownedPreview.current = undefined; setPreview(undefined); setConfirmation(''); }
    else clearPreview();
    setBusy(true); setError(''); setReceipt('');
    try {
      if (apply && reviewed) {
        const result = await invoke('sqlite.tableCreate.apply', { previewId: reviewed.plan.previewId, confirmation, taskId });
        if (!alive.current) return;
        setUnknown(result.outcome === 'unknown');
        setReceipt(result.message);
        if (result.outcome === 'committed' && result.fact.commitAcknowledged) onCommitted(result, reviewed.targetVersion,
          writesExisting ? reviewed.plan.tables ?? [reviewed.plan.target.table] : undefined);
      } else if (request) {
        const plan = await invoke('sqlite.tableCreate.preview', request);
        if (!alive.current) { await release(plan.previewId); return; }
        const value = { plan, sourceVersion: versions[source] ?? 0, targetVersion: versions[target] ?? 0 };
        ownedPreview.current = value; setPreview(value);
      }
    } catch (reason) {
      if (alive.current) setError(errorMessage(reason));
    } finally {
      if (apply && reviewed) await release(reviewed.plan.previewId);
      active.current = undefined;
      if (alive.current) { setBusy(false); setStopping(false); }
    }
  }

  function stop() {
    const taskId = active.current;
    if (!taskId || stopping) return;
    setStopping(true);
    void invoke('query.cancel', { taskId }).catch(reason => {
      if (alive.current && active.current === taskId) { setError(errorMessage(reason)); setStopping(false); }
    });
  }

  const close = () => { if (!active.current) onClose(); };
  return <Modal title={text.title} wide onClose={close}>
    <div className="modal-content">
      <fieldset disabled={disabled}>
        <div className="form-grid">
          <Field label={text.source}><select aria-label={text.source} value={source} onChange={event => edit(() => {
            const id = event.target.value;
            setSource(id); setObjects(undefined); setSelected([]); setTables([]); setFilter('');
            if (target === id) setTarget('');
          })}><option value="">—</option>{connections.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>
          <Field label={text.target}><select aria-label={text.target} value={target} onChange={event => edit(() => {
            setTarget(event.target.value); setTables(tables.map(({ source, name, filter }) => ({ source, name, filter })));
          })}>
            <option value="">—</option>{connections.filter(item => item.id !== source && !item.sqlite.readOnly)
              .map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select></Field>
        </div>
        <Field label={text.scope}><select aria-label={text.scope} value={mode}
          onChange={event => edit(() => {
            const value = event.target.value;
            setMode(value === 'structure' || value === 'append' || value === 'merge' ? value : 'data');
            if (!writesExisting || value === 'data' || value === 'structure') setTables(tables.map(({ source, name, filter }) => ({ source, name, filter })));
          })}>
          <option value="structure">{text.schema}</option><option value="data">{text.data}</option><option value="append">{text.append}</option><option value="merge">{text.merge}</option>
        </select></Field>
        <p>{mode === 'merge' ? text.mergeHint : mode === 'append' ? text.appendHint : text.hint}</p>
        <Field label={text.filter}><input disabled={!source || loading} value={filter} onChange={event => { setFilter(event.target.value); setSelected([]); }}/></Field>
        <Field label={text.tables}><select aria-label={text.tables} multiple size={6} value={selected} disabled={loading || !available.length}
          onChange={event => setSelected(Array.from(event.target.selectedOptions, option => option.value))}>
          {available.map(name => <option key={name} value={name}>{name}</option>)}
        </select></Field>
        {loading ? <p role="status">{text.catalogue}</p> : !!source && !available.length && <p>{text.noTables}</p>}
        <button type="button" disabled={!selected.length || tables.length + selected.length > sqliteTableCopyBatchLimit} onClick={() => edit(() => {
          setTables([...tables, ...selected.filter(name => available.includes(name)).map(name => ({ source: name, name }))]); setSelected([]);
        })}>{text.add}</button>
        {tables.map(pair => <div key={pair.source}>
          <div className="inline-field">
            <Field label={text.name(pair.source)}>{writesExisting ? <select aria-label={text.name(pair.source)}
              value={targetNames?.includes(pair.name) ? pair.name : ''} disabled={!targetNames?.length} onChange={event => edit(() =>
                setTables(tables.map(item => item === pair ? { source: item.source, name: event.target.value, filter: item.filter } : item)))}>
              <option value="">—</option>{targetNames?.map(name => <option key={name} value={name}>{name}</option>)}
            </select> : <input aria-label={text.name(pair.source)} value={pair.name} maxLength={510}
              onChange={event => edit(() => setTables(tables.map(item => item === pair ? { ...item, name: event.target.value } : item)))}/>}</Field>
            <button type="button" onClick={() => edit(() => setTables(tables.filter(item => item !== pair)))}>{text.remove(pair.source)}</button>
          </div>
          {mode !== 'structure' && <SqliteTransferSourceFilter key={JSON.stringify([source, versions[source]])} source={source}
            table={pair.source} draft={pair.filter} disabled={disabled} onChange={update => edit(() => setTables(previous => previous.map(item =>
              item.source === pair.source ? { ...item, filter: update(item.filter ?? { mode: 'and', filters: [] }) } : item)))}/>}
          {writesExisting && targetNames?.includes(pair.name) && <SqliteTransferMapping key={JSON.stringify([source, target, pair.name, versions[source], versions[target]])}
            source={source} target={target} sourceTable={pair.source} targetTable={pair.name} columns={pair.columns}
            onChange={columns => edit(() => setTables(tables.map(item => item === pair ? { ...item, columns } : item)))}/>}
        </div>)}
      </fieldset>
      {currentPreview && <fieldset disabled={disabled}>
        <legend>{text.preview}</legend>
        <p>{connections.find(item => item.id === target)?.name} / main</p>
        <ol>{(currentPreview.plan.tables ?? [currentPreview.plan.target.table]).map(name => <li key={name}>{name}</li>)}</ol>
        {currentPreview.plan.warnings.map(warning => <p key={warning}>{warning}</p>)}
        <pre className="pg-create-sql">{currentPreview.plan.sql.join(';\n\n') + ';'}</pre>
        <Field label={currentPreview.plan.tables ? text.confirm : text.confirmTable}><input
          aria-label={currentPreview.plan.tables ? text.confirm : text.confirmTable} value={confirmation} placeholder={currentPreview.plan.confirmation}
          onChange={event => setConfirmation(event.target.value)}/></Field>
      </fieldset>}
      {preview && !currentPreview && <p role="alert">{text.changed}</p>}
      {busy && <p role="status">{stopping ? text.stopping : text.busy}</p>}
      {receipt && <p role="status">{receipt}</p>}
      <ErrorBox message={unknown ? text.unknown : error}/>
    </div>
    <footer className="modal-footer">
      <button disabled={busy} onClick={close}>{text.close}</button>
      {busy && <button disabled={stopping} onClick={stop}>{text.stop}</button>}
      <button disabled={disabled || loading || !validEndpoints || !tableReady} onClick={() => void run(false)}>{text.preview}</button>
      <button className="primary" disabled={disabled || !currentPreview || confirmation !== currentPreview.plan.confirmation}
        onClick={() => void run(true)}>{text.apply}</button>
    </footer>
  </Modal>;
}
