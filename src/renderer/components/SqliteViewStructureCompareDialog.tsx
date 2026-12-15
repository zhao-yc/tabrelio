import { useEffect, useRef, useState } from 'react';
import type { SqliteConnectionProfile } from '../../shared/contracts';
import type { SqliteTableCopyParentPair } from '../../shared/sqliteTableCreate';
import { sqliteObjectsTargetSchema, type SqliteObjectsAcknowledgement, type SqliteObjectsAction,
  type SqliteObjectsInspectOutput, type SqliteObjectsOutcome, type SqliteObjectsPreviewOutput, type SqliteObjectsTarget } from '../../shared/sqliteObjects';
import { sqliteStructureCompareZh as text, sqliteViewBatchZh } from '../locales/sqliteStructureCompare.zh-CN';
import { sqliteObjectsZh } from '../locales/sqliteObjects.zh-CN';
import { assertSqliteObjectsTargetAvailable } from '../sqliteObjectsAvailability';
import { useWorkspace } from '../store';
import { bindSqliteComparedView, readSqliteViewRelations, sqliteViewDefinitionMatches, type SqliteViewSyncScope } from '../sqliteViewStructureBindings';
import { errorMessage, invoke, uid } from '../lib';
import { applySqliteStructureSync } from '../sqliteStructureSync';
import { SqliteStructureEndpoint, type SqliteStructureSelection } from './SqliteStructureEndpoint';
import { ErrorBox, Field, Modal } from './ui';
import { SqliteViewBatchSyncDialog } from './SqliteViewBatchSyncDialog';
import { SqliteViewTablePairs } from './SqliteViewTablePairs';
import { StructureScriptExport } from './StructureScriptExport';

type Endpoint = SqliteStructureSelection;
type Read = { source?: SqliteObjectsInspectOutput; target: SqliteObjectsInspectOutput; sourceVersion: number; targetVersion: number; sql?: string; equal: boolean };
type Operation = { id: string; cancelled: boolean };
type TableDirectory = { key: string; sourceTables: string[]; targetTables: string[] };
const release = (input: { catalogueId?: string; previewId?: string }) => invoke('sqlite.objects.release', input).catch(() => {});
const sqliteViewTarget = (connectionId: string, name: string): SqliteObjectsTarget => ({ connectionId, database: 'main', kind: 'view', name });

type Props = {
  connections: readonly SqliteConnectionProfile[]; versions: Readonly<Record<string, number>>;
  onApplied(result: SqliteObjectsOutcome, version: number): void;
  onUncertain(target: SqliteObjectsTarget, action: SqliteObjectsAction, version: number, views?: readonly string[]): void;
  onTables(): void; onClose(): void;
};

export function SqliteViewStructureCompareDialog(props: Props) {
  const [batch, setBatch] = useState<false | { scope?: SqliteViewSyncScope }>(false);
  return <>
    <SqliteSingleViewStructureCompareDialog {...props} visible={!batch} onBatch={scope => setBatch({ scope })}/>
    {batch && <SqliteViewBatchSyncDialog {...props} initial={batch.scope} onBack={() => setBatch(false)}/>}
  </>;
}

function SqliteSingleViewStructureCompareDialog({ connections, versions, onApplied, onUncertain, onTables, onClose, onBatch, visible }:
  Props & { visible: boolean; onBatch(scope?: SqliteViewSyncScope): void }) {
  const initial = { connectionId: connections.length === 1 ? connections[0].id : '', table: '' };
  const [source, setSource] = useState<Endpoint>(initial), [target, setTarget] = useState<Endpoint>(initial);
  const [action, setAction] = useState<SqliteObjectsAction>('replace'), [newName, setNewName] = useState<string>();
  const [comparison, setComparison] = useState<Read>(), [preview, setPreview] = useState<SqliteObjectsPreviewOutput>();
  const [tableDirectory, setTableDirectory] = useState<TableDirectory>(), [tablePairs, setTablePairs] = useState<SqliteTableCopyParentPair[]>([]);
  const [checks, setChecks] = useState<SqliteObjectsAcknowledgement[]>([]), [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false), [stopping, setStopping] = useState(false), [unknown, setUnknown] = useState(false);
  const [error, setError] = useState(''), [receipt, setReceipt] = useState('');
  const running = useRef<Operation | undefined>(undefined), owned = useRef<{ catalogueId?: string; previewId?: string }>({});
  const live = useRef(true);

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      if (running.current) { running.current.cancelled = true; void invoke('query.cancel', { taskId: running.current.id }).catch(() => {}); }
      if (owned.current.catalogueId || owned.current.previewId) void release(owned.current);
      owned.current = {};
    };
  }, []);

  const sourceVersion = versions[source.connectionId] ?? 0, targetVersion = versions[target.connectionId] ?? 0;
  const pairScope = JSON.stringify([source.connectionId, sourceVersion, target.connectionId, targetVersion]);
  const tables = tableDirectory?.key === pairScope ? tableDirectory : undefined;
  const tablesReady = connections.some(input => input.id === source.connectionId) && connections.some(input => input.id === target.connectionId);
  const targetView = sqliteViewTarget(target.connectionId, action === 'create' ? newName ?? source.table : target.table);
  const sourceReady = action === 'drop' || !!source.table && connections.some(input => input.id === source.connectionId);
  const ready = sourceReady && connections.some(input => input.id === target.connectionId) && sqliteObjectsTargetSchema.safeParse(targetView).success &&
    (action === 'drop' || source.connectionId !== target.connectionId || source.table !== targetView.name);
  const report = ready && comparison?.targetVersion === targetVersion && (action === 'drop' || comparison.sourceVersion === sourceVersion) ? comparison : undefined;
  const plan = report ? preview : undefined;
  const applyReady = plan && confirmation === plan.confirmation && plan.requiredAcknowledgements.every(item => checks.includes(item));
  const locked = busy || unknown;

  function clearPlan() {
    const previewId = owned.current.previewId;
    delete owned.current.previewId;
    setPreview(undefined); setChecks([]); setConfirmation('');
    if (previewId) void release({ previewId });
  }
  function clearComparison() {
    const capability = owned.current;
    owned.current = {};
    setComparison(undefined); setPreview(undefined); setChecks([]); setConfirmation('');
    if (capability.catalogueId || capability.previewId) void release(capability);
  }
  function change(update: () => void) {
    if (running.current || unknown) return;
    clearComparison(); setReceipt(''); setError(''); update();
  }

  function changeEndpoint(previous: Endpoint, next: Endpoint, apply: (endpoint: Endpoint) => void) {
    change(() => {
      if (previous.connectionId !== next.connectionId) { setTableDirectory(undefined); setTablePairs([]); }
      apply(next);
    });
  }

  /** 两端只读对照。写入预览只消费已核准的目标目录，来源原生列作为提交后的准确预期。 */
  async function run(operation: 'tables' | 'compare' | 'preview' | 'apply') {
    if (running.current || unknown || (operation === 'tables' ? !tablesReady : !ready) || operation === 'preview' && (!report || report.equal || report.target.readOnly) ||
      operation === 'apply' && (!applyReady || plan.previewId !== owned.current.previewId)) return;
    const job = { id: uid(), cancelled: false };
    const active = () => live.current && !job.cancelled;
    running.current = job;
    setBusy(true); setError(''); setReceipt('');
    let consumed: string | undefined;
    try {
      if (operation === 'tables') {
        const left = readSqliteViewRelations(source.connectionId);
        const [a, b] = await Promise.all([left, source.connectionId === target.connectionId ? left : readSqliteViewRelations(target.connectionId)]);
        if (active()) setTableDirectory({ key: pairScope, sourceTables: a.tables, targetTables: b.tables });
      } else if (operation === 'compare') {
        clearComparison();
        let left: SqliteObjectsInspectOutput | undefined;
        if (action !== 'drop') {
          left = await invoke('sqlite.objects.inspect', { ...sqliteViewTarget(source.connectionId, source.table), action: 'replace', readViewColumns: 'required', taskId: job.id });
          await release({ catalogueId: left.catalogueId });
          if (!active()) return;
          if (!left.sourceSql || !left.viewColumns?.length) throw Error(text.viewUnavailable);
          job.id = uid();
        }
        const right = await invoke('sqlite.objects.inspect', { ...targetView, action, taskId: job.id,
          ...(left?.viewColumns ? { expectedViewColumns: left.viewColumns } : {}), ...(action === 'replace' ? { readViewColumns: 'if-valid' as const } : {}) });
        if (!active()) { await release({ catalogueId: right.catalogueId }); return; }
        owned.current.catalogueId = right.catalogueId;
        const sql = left ? bindSqliteComparedView(left, right, tablePairs) : undefined;
        const equal = !!left && !!sql && sqliteViewDefinitionMatches(left, right, sql);
        setComparison({ source: left, target: right, sourceVersion, targetVersion, sql, equal });
      } else if (operation === 'preview' && report) {
        assertSqliteObjectsTargetAvailable(report.target.target, useWorkspace.getState());
        clearPlan();
        const output = await invoke('sqlite.objects.preview', { catalogueId: report.target.catalogueId, ...(report.sql ? { sql: report.sql } : {}), taskId: job.id });
        if (!active()) { await release({ previewId: output.previewId }); return; }
        owned.current.previewId = output.previewId; setPreview(output);
      } else if (plan) {
        assertSqliteObjectsTargetAvailable(plan.target, useWorkspace.getState());
        consumed = plan.previewId;
        delete owned.current.previewId;
        setPreview(undefined); setChecks([]); setConfirmation('');
        const result = await applySqliteStructureSync('sqlite.objects.apply', { previewId: plan.previewId, taskId: job.id, confirmation, acknowledgements: checks },
          action === 'drop' ? undefined : source.connectionId,
          action === 'drop' ? undefined : [{ kind: 'view', source: source.table, target: plan.target.name }]);
        if (live.current) {
          if (result.outcome === 'committed' || result.outcome === 'unknown') { clearComparison(); setUnknown(result.outcome === 'unknown'); onApplied(result, targetVersion); }
          setReceipt(result.message);
        }
      }
    } catch (reason) {
      if (operation === 'compare') clearComparison();
      if (active() || live.current && consumed) setError(errorMessage(reason));
      if (live.current && consumed && plan) { clearComparison(); setUnknown(true); onUncertain(plan.target, plan.action, targetVersion); }
    } finally {
      if (consumed) await release({ previewId: consumed });
      running.current = undefined;
      if (live.current) { setBusy(false); setStopping(false); }
    }
  }

  function stop() {
    const job = running.current;
    if (!job || stopping) return;
    job.cancelled = true; setStopping(true);
    void invoke('query.cancel', { taskId: job.id }).catch(reason => { if (live.current && running.current === job) setError(errorMessage(reason)); });
  }

  const close = () => { if (!running.current) onClose(); };
  if (!visible) return null;
  return <Modal title={text.title} wide onClose={close}>
    <div className="modal-content schema-compare-content">
      <div className="schema-compare-pair-actions">
        <Field label={text.viewAction}><select aria-label={text.viewAction} value={action} disabled={locked} onChange={event => {
          const value = event.target.value;
          change(() => { setAction(value === 'create' || value === 'drop' ? value : 'replace'); setNewName(undefined); });
        }}><option value="replace">{text.viewReplace}</option><option value="create">{text.viewCreate}</option><option value="drop">{text.viewDrop}</option></select></Field>
        <button disabled={locked || !ready} onClick={() => void run('compare')}>{text.compare}</button>
        <button disabled={locked} onClick={onTables}>{text.compareTables}</button>
        <button disabled={locked} onClick={() => {
          clearComparison(); setError(''); setReceipt('');
          onBatch(action !== 'drop' && tablesReady && source.connectionId !== target.connectionId
            ? { source: source.connectionId, target: target.connectionId, tablePairs } : undefined);
        }}>{sqliteViewBatchZh.open}</button>
      </div>
      <div className="schema-compare-endpoints">
        {action !== 'drop' && <SqliteStructureEndpoint label={text.source} selection={source} connections={connections} version={sourceVersion} kind="view" disabled={locked} change={value => changeEndpoint(source, value, setSource)}/>}
        <SqliteStructureEndpoint label={text.target} selection={target} connections={connections} version={targetVersion} kind="view" disabled={locked} change={value => changeEndpoint(target, value, setTarget)}
          nameInput={action === 'create' ? <Field label={text.targetViewName}><input aria-label={text.targetViewName} value={targetView.name} onChange={event => change(() => setNewName(event.target.value))}/></Field> : undefined}/>
      </div>
      {action !== 'drop' && tablesReady && <details>
        <summary>{sqliteViewBatchZh.tableBindings}</summary>
        <button disabled={locked} onClick={() => void run('tables')}>{sqliteViewBatchZh.readTables}</button>
        {tables && <SqliteViewTablePairs key={pairScope} sourceTables={tables.sourceTables} targetTables={tables.targetTables}
          pairs={tablePairs} disabled={locked} onChange={pairs => change(() => setTablePairs(pairs))}/>}
      </details>}
      {comparison && !report && <p role="alert">{text.changed}</p>}
      {report && <>
        {action === 'replace' && <p>{report.equal ? text.viewSame : text.viewDifferent}</p>}
        <div className="schema-compare-results"><table><thead><tr><th>{text.view}</th><th>{text.source}</th><th>{text.target}</th></tr></thead><tbody>
          <tr><th scope="row">{text.view}</th><td>{report.source?.sourceSql && <pre>{report.source.sourceSql}</pre>}</td><td>{report.target.sourceSql && <pre>{report.target.sourceSql}</pre>}</td></tr>
          <tr><th scope="row">{text.outputColumns}</th><td>{report.source?.viewColumns?.join('、')}</td><td>{report.target.viewColumns?.join('、') ?? (action === 'replace' ? text.viewUnavailable : '')}</td></tr>
        </tbody></table></div>
        {report.target.attachedTriggers.length > 0 && <details><summary>{text.viewTriggerCount(report.target.attachedTriggers.length)}</summary>
          {report.target.attachedTriggers.map(trigger => <pre key={trigger.name}>{trigger.sql}</pre>)}</details>}
      </>}
      {plan && <fieldset disabled={locked}>
        <p>{plan.action === 'drop' ? text.viewDropSnapshot : text.viewSnapshot}</p>
        <pre className="pg-create-sql">{plan.sql.join(';\n\n') + ';'}</pre>
        <StructureScriptExport key={plan.previewId} disabled={locked}
          save={() => invoke('sqlite.structureCompare.exportSql', { previewId: plan.previewId })}/>
        {plan.requiredAcknowledgements.map(item => <label className="inline-field" key={item}>
          <input type="checkbox" checked={checks.includes(item)} onChange={event => {
            const checked = event.target.checked;
            setChecks(previous => checked ? [...previous, item] : previous.filter(value => value !== item));
          }}/>{sqliteObjectsZh.acknowledgementLabels[item]}
        </label>)}
        <Field label={sqliteObjectsZh.confirmation}><input value={confirmation} placeholder={plan.confirmation} onChange={event => setConfirmation(event.target.value)}/></Field>
      </fieldset>}
      {busy && <p role="status">{stopping ? text.stopping : text.pending}</p>}
      {receipt && <p role="status">{receipt}</p>}
      <ErrorBox message={unknown ? [text.unknown, error].filter(Boolean).join(' ') : error}/>
    </div>
    <footer className="modal-footer">
      <button disabled={busy} onClick={close}>{text.close}</button>
      {busy && <button disabled={stopping} onClick={stop}>{text.stop}</button>}
      <button disabled={locked || !report || report.equal || report.target.readOnly} onClick={() => void run('preview')}>{text.previewView}</button>
      <button className="primary" disabled={locked || !applyReady} onClick={() => void run('apply')}>{text.applyView}</button>
    </footer>
  </Modal>;
}
