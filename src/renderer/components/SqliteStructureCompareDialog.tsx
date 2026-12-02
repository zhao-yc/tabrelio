import { useEffect, useMemo, useRef, useState } from 'react';
import type { SqliteConnectionProfile } from '../../shared/contracts';
import type { SqliteIndexesInspectOutput, SqliteIndexesOutcome, SqliteIndexesPreviewOutput, SqliteIndexesTarget } from '../../shared/sqliteIndexes';
import { compareSqliteIndexes } from '../sqliteStructureCompare';
import { sqliteStructureCompareZh as text } from '../locales/sqliteStructureCompare.zh-CN';
import { errorMessage, invoke, uid } from '../lib';
import { ErrorBox, Field, Modal } from './ui';
import '../schemaCompare.css';

type Selection = Pick<SqliteIndexesTarget, 'connectionId' | 'table'>;
type Catalogue = SqliteIndexesInspectOutput;
type Comparison = { source: Catalogue; target: Catalogue; sourceVersion: number; targetVersion: number };
type Operation = { taskId: string; cancelled: boolean };
const release = (input: { catalogueId?: string; previewId?: string }) => invoke('sqlite.indexes.release', input).catch(() => {});

function Endpoint({ label, selection, connections, version, disabled, change }: {
  label: string; selection: Selection; connections: readonly SqliteConnectionProfile[];
  version: number; disabled: boolean; change(value: Selection): void;
}) {
  const [catalogue, setCatalogue] = useState<{ connectionId: string; version: number; names: string[]; error?: string }>();
  const { connectionId, table } = selection;
  useEffect(() => {
    if (!connectionId) return;
    let live = true;
    void invoke('metadata.objects', { connectionId, database: 'main', tableDetails: true }).then(items => {
      if (live) setCatalogue({ connectionId, version, names: items.filter(item => item.kind === 'table' &&
        (item.details?.relation === 'rowid' || item.details?.relation === 'withoutRowid')).map(item => item.name) });
    }).catch(reason => { if (live) setCatalogue({ connectionId, version, names: [], error: errorMessage(reason) }); });
    return () => { live = false; };
  }, [connectionId, version]);
  const current = catalogue?.connectionId === connectionId && catalogue.version === version ? catalogue : undefined;
  return <fieldset disabled={disabled}>
    <legend>{label}</legend>
    <Field label={text.connection}><select aria-label={label + text.connection} value={connectionId} onChange={event => {
      setCatalogue(undefined); change({ connectionId: event.target.value, table: '' });
    }}><option value="">—</option>{connections.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>
    <Field label={text.table}><select aria-label={label + text.table} value={table} disabled={!current} onChange={event => change({ connectionId, table: event.target.value })}>
      <option value="">—</option>{table && !current?.names.includes(table) && <option value={table}>{table}</option>}
      {current?.names.map(name => <option key={name} value={name}>{name}</option>)}
    </select></Field>
    <ErrorBox message={current?.error}/>
  </fieldset>;
}

export function SqliteStructureCompareDialog({ connections, versions, onApplied, onClose }: {
  connections: readonly SqliteConnectionProfile[]; versions: Readonly<Record<string, number>>;
  onApplied(target: SqliteIndexesTarget, version: number, confirmed: boolean): void; onClose(): void;
}) {
  const initial = { connectionId: connections.length === 1 ? connections[0].id : '', table: '' };
  const [source, setSource] = useState(initial), [target, setTarget] = useState(initial);
  const [comparison, setComparison] = useState<Comparison>(), [preview, setPreview] = useState<SqliteIndexesPreviewOutput>();
  const [selected, setSelected] = useState<Set<string>>(() => new Set()), [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false), [stopping, setStopping] = useState(false), [unknown, setUnknown] = useState(false);
  const [error, setError] = useState(''), [receipt, setReceipt] = useState('');
  const owned = useRef<{ catalogueId?: string; previewId?: string }>({}), running = useRef<Operation | undefined>(undefined);
  const live = useRef(true);

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      if (running.current) {
        running.current.cancelled = true;
        void invoke('query.cancel', { taskId: running.current.taskId }).catch(() => {});
      }
      if (owned.current.catalogueId || owned.current.previewId) void release(owned.current);
      owned.current = {};
    };
  }, []);

  const sourceVersion = versions[source.connectionId] ?? 0, targetVersion = versions[target.connectionId] ?? 0;
  const targetProfile = connections.find(item => item.id === target.connectionId);
  const available = !!(source.table && target.table && targetProfile && connections.some(item => item.id === source.connectionId) &&
    (source.connectionId !== target.connectionId || source.table !== target.table));
  const report = available && comparison?.sourceVersion === sourceVersion && comparison.targetVersion === targetVersion ? comparison : undefined;
  const differences = useMemo(() => report ? compareSqliteIndexes(report.source, report.target) : [], [report]);
  const actions = differences.filter(item => selected.has(item.name)).flatMap(item => item.actions);
  const inspected = report?.source.structure && report.target.structure ? [report.source.structure, report.target.structure] as const : undefined;
  const locked = busy || unknown;
  const plan = report ? preview : undefined;

  function clearPlan() {
    const previewId = owned.current.previewId;
    delete owned.current.previewId;
    setPreview(undefined); setConfirmation('');
    if (previewId) void release({ previewId });
  }
  function clearReport() {
    const previous = owned.current;
    owned.current = {};
    setComparison(undefined); setSelected(new Set()); setPreview(undefined); setConfirmation('');
    if (previous.catalogueId || previous.previewId) void release(previous);
  }
  function change(action: () => void) {
    if (running.current || unknown) return;
    clearReport(); setError(''); setReceipt(''); action();
  }
  function committed(result: SqliteIndexesOutcome, version: number) {
    setReceipt(result.message);
    setUnknown(result.outcome === 'unknown');
    if (result.outcome === 'committed' || result.outcome === 'unknown')
      onApplied(result.target, version, result.fact.commitAcknowledged && result.definitionVerified === true);
  }

  /** 预览由目标的原生目录令牌编译。逐个读取两端，切换范围后不交付迟到结果。 */
  async function run(kind: 'compare' | 'preview' | 'apply') {
    if (running.current || !available || unknown || kind === 'preview' && (!report || !actions.length || targetProfile?.sqlite.readOnly) ||
      kind === 'apply' && (!plan || plan.confirmation !== confirmation || plan.previewId !== owned.current.previewId)) return;
    const job: Operation = { taskId: uid(), cancelled: false };
    const current = () => live.current && !job.cancelled;
    running.current = job;
    setBusy(true); setError(''); setReceipt('');
    try {
      if (kind === 'compare') {
        clearReport();
        const left = await invoke('sqlite.indexes.inspect', { ...source, database: 'main', includeStructure: true, taskId: job.taskId });
        await release({ catalogueId: left.catalogueId });
        if (!current()) return;
        job.taskId = uid();
        const right = await invoke('sqlite.indexes.inspect', { ...target, database: 'main', includeStructure: true, taskId: job.taskId });
        if (!current()) { await release({ catalogueId: right.catalogueId }); return; }
        owned.current.catalogueId = right.catalogueId;
        setComparison({ source: left, target: right, sourceVersion, targetVersion });
      } else if (kind === 'preview' && report) {
        clearPlan();
        const result = await invoke('sqlite.indexes.preview', { catalogueId: report.target.catalogueId, actions, taskId: job.taskId });
        if (!current()) { await release({ previewId: result.previewId }); return; }
        owned.current.previewId = result.previewId;
        setPreview(result);
      } else if (plan) {
        delete owned.current.previewId;
        setPreview(undefined); setConfirmation('');
        const result = await invoke('sqlite.indexes.apply', { previewId: plan.previewId, confirmation, taskId: job.taskId });
        if (live.current) { clearReport(); committed(result, targetVersion); }
      }
    } catch (reason) {
      if (live.current && (kind === 'apply' || current())) setError(errorMessage(reason));
      if (live.current && kind === 'apply' && plan) {
        clearReport();
        setUnknown(true);
        onApplied(plan.target, targetVersion, false);
      }
    } finally {
      if (kind === 'apply' && plan) await release({ previewId: plan.previewId });
      running.current = undefined;
      if (live.current) { setBusy(false); setStopping(false); }
    }
  }

  function stop() {
    const job = running.current;
    if (!job || stopping) return;
    job.cancelled = true; setStopping(true);
    void invoke('query.cancel', { taskId: job.taskId }).catch(reason => {
      if (live.current && running.current === job) setError(errorMessage(reason));
    });
  }
  const close = () => { if (!running.current) onClose(); };
  return <Modal title={text.title} wide onClose={close}>
    <div className="modal-content schema-compare-content">
      <div className="schema-compare-endpoints">
        <Endpoint label={text.source} selection={source} connections={connections} version={sourceVersion} disabled={locked} change={value => change(() => setSource(value))}/>
        <Endpoint label={text.target} selection={target} connections={connections} version={targetVersion} disabled={locked} change={value => change(() => setTarget(value))}/>
      </div>
      <div className="schema-compare-pair-actions">
        <button disabled={locked || !available} onClick={() => void run('compare')}>{text.compare}</button>
        <button disabled={locked || !available} onClick={() => change(() => { setSource(target); setTarget(source); })}>{text.swap}</button>
      </div>
      {comparison && !report && <p role="alert">{text.changed}</p>}
      {inspected && <div className="schema-compare-results"><table><thead><tr><th>{text.table}</th><th>{text.source}</th><th>{text.target}</th></tr></thead><tbody>
        <tr><th scope="row">{inspected[0].tableSql === inspected[1].tableSql ? text.tableSame : text.tableChanged}</th>{inspected.map((item, index) => <td key={index}><pre>{item.tableSql}</pre></td>)}</tr>
        <tr><th scope="row">{JSON.stringify(inspected[0].triggers) === JSON.stringify(inspected[1].triggers) ? text.triggersSame : text.triggersChanged}</th>
          {inspected.map((item, index) => <td key={index}>{item.triggers.map(trigger => <details key={trigger.name}><summary>{trigger.name}</summary><pre>{trigger.sql}</pre></details>)}</td>)}</tr>
      </tbody></table></div>}
      {report && <div className="schema-compare-results"><table><thead><tr><th>{text.indexes}</th><th>{text.source}</th><th>{text.target}</th></tr></thead><tbody>
        {differences.map(item => <tr key={item.name}><th scope="row"><label><input type="checkbox" aria-label={text.select(item.name)} disabled={locked || !item.actions.length}
          checked={selected.has(item.name)} onChange={event => {
            clearPlan();
            const next = new Set(selected); if (event.target.checked) next.add(item.name); else next.delete(item.name); setSelected(next);
          }}/>{item.name}</label><p>{!item.actions.length ? text.unavailable : item.source && item.target ? text.replace : item.source ? text.create : text.drop}</p></th>
          <td>{item.source?.sql ? <pre>{item.source.sql}</pre> : '—'}</td><td>{item.target?.sql ? <pre>{item.target.sql}</pre> : '—'}</td></tr>)}
        {!differences.length && <tr><td colSpan={3}>{text.indexesSame}</td></tr>}
      </tbody></table></div>}
      {plan && <fieldset disabled={locked}>
        <p>{text.sourceSnapshot}</p><pre className="pg-create-sql">{plan.sql.join(';\n\n') + ';'}</pre>
        <Field label={text.confirmation}><input value={confirmation} placeholder={plan.confirmation} onChange={event => setConfirmation(event.target.value)}/></Field>
      </fieldset>}
      {busy && <p role="status">{stopping ? text.stopping : text.pending}</p>}
      {receipt && <p role="status">{receipt}</p>}
      <ErrorBox message={unknown ? [text.unknown, error].filter(Boolean).join(' ') : error}/>
    </div>
    <footer className="modal-footer">
      <button disabled={busy} onClick={close}>{text.close}</button>
      {busy && <button disabled={stopping} onClick={stop}>{text.stop}</button>}
      <button disabled={locked || !actions.length} onClick={() => void run('preview')}>{text.preview}</button>
      <button className="primary" disabled={locked || !plan || confirmation !== plan.confirmation} onClick={() => void run('apply')}>{text.apply}</button>
    </footer>
  </Modal>;
}
