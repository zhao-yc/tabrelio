import { useEffect, useRef, useState } from 'react';
import type { SqliteConnectionProfile } from '../../shared/contracts';
import {
  bindSqliteViewDefinition, sqliteViewBatchLimit, type SqliteObjectsAcknowledgement, type SqliteObjectsOutcome,
  type SqliteObjectsPreviewOutput, type SqliteObjectsTarget,
} from '../../shared/sqliteObjects';
import { errorMessage, invoke, uid } from '../lib';
import { sqliteObjectsZh } from '../locales/sqliteObjects.zh-CN';
import { sqliteStructureCompareZh as text, sqliteViewBatchZh as batch } from '../locales/sqliteStructureCompare.zh-CN';
import { assertSqliteObjectsTargetAvailable } from '../sqliteObjectsAvailability';
import { useWorkspace } from '../store';
import { StructureScriptExport } from './StructureScriptExport';
import { ErrorBox, Field, Modal } from './ui';

type Candidate = { name: string; targetName: string; action: 'create' | 'replace' };
type Directory = { key: string; candidates: Candidate[] };
type Plan = { output: SqliteObjectsPreviewOutput; catalogues: string[] };
type Operation = { taskId?: string; cancelled: boolean };
const fold = (name: string) => name.replace(/[A-Z]/g, char => char.toLowerCase());
const targetView = (connectionId: string, name: string): SqliteObjectsTarget => ({ connectionId, database: 'main', kind: 'view', name });
const release = (input: { previewId?: string; catalogueId?: string }) => invoke('sqlite.objects.release', input).catch(() => {});
async function releasePlan(plan?: Plan) {
  if (!plan) return;
  await release({ previewId: plan.output.previewId });
  await Promise.all(plan.catalogues.map(catalogueId => release({ catalogueId })));
}

export function SqliteViewBatchSyncDialog({ connections, versions, onApplied, onUncertain, onBack, onClose }: {
  connections: readonly SqliteConnectionProfile[]; versions: Readonly<Record<string, number>>;
  onApplied(result: SqliteObjectsOutcome, version: number): void;
  onUncertain(target: SqliteObjectsTarget, action: 'create' | 'replace', version: number, views?: readonly string[]): void;
  onBack(): void; onClose(): void;
}) {
  const [source, setSource] = useState(''), [target, setTarget] = useState('');
  const [directory, setDirectory] = useState<Directory>();
  const [selected, setSelected] = useState<string[]>([]);
  const [preview, setPreview] = useState<Plan>();
  const [checks, setChecks] = useState<SqliteObjectsAcknowledgement[]>([]), [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false), [stopping, setStopping] = useState(false), [unknown, setUnknown] = useState(false);
  const [receipt, setReceipt] = useState(''), [error, setError] = useState('');
  const running = useRef<Operation | undefined>(undefined), owned = useRef<Plan | undefined>(undefined), live = useRef(true);
  const sourceVersion = versions[source] ?? 0, targetVersion = versions[target] ?? 0;
  const key = JSON.stringify([source, sourceVersion, target, targetVersion]);
  const ready = source !== target && connections.some(profile => profile.id === source) &&
    connections.some(profile => profile.id === target && !profile.sqlite.readOnly);
  const current = ready && directory?.key === key ? directory : undefined;
  const plan = current ? preview?.output : undefined;
  const locked = busy || unknown;
  const candidates = selected.flatMap(name => {
    const item = current?.candidates.find(candidate => candidate.name === name);
    return item ? [item] : [];
  });
  const previewReady = candidates.length >= 2 && candidates.length === selected.length;
  const applyReady = plan && confirmation === plan.confirmation && plan.requiredAcknowledgements.every(item => checks.includes(item));

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      const job = running.current;
      if (job) {
        job.cancelled = true;
        if (job.taskId) void invoke('query.cancel', { taskId: job.taskId }).catch(() => {});
      }
      void releasePlan(owned.current);
      owned.current = undefined;
    };
  }, []);

  function takePlan() {
    const old = owned.current;
    owned.current = undefined;
    setPreview(undefined); setChecks([]); setConfirmation('');
    return old;
  }

  function reset(update: () => void) {
    if (running.current || unknown) return;
    void releasePlan(takePlan());
    setReceipt(''); setError(''); update();
  }

  /** 每次生成计划使用新的两端快照。全部目标目录和预览都归同一批次所有。 */
  async function run(action: 'read' | 'preview' | 'apply') {
    if (!ready || unknown || running.current || action === 'preview' && !previewReady || action === 'apply' && !applyReady) return;
    const job: Operation = { cancelled: false };
    running.current = job; setBusy(true); setError(''); setReceipt('');
    const active = () => live.current && !job.cancelled;
    const checkScope = () => {
      const state = useWorkspace.getState();
      if ((state.connectionVersions[source] ?? 0) !== sourceVersion || (state.connectionVersions[target] ?? 0) !== targetVersion ||
        !state.connections.some(profile => profile.id === source && profile.dialect === 'sqlite') ||
        !state.connections.some(profile => profile.id === target && profile.dialect === 'sqlite' && !profile.sqlite.readOnly))
        throw Error(text.changed);
    };
    const catalogues: string[] = [];
    let newPreviewId: string | undefined, sending: Plan | undefined;
    try {
      checkScope();
      if (action === 'read') {
        await releasePlan(takePlan());
        setDirectory(undefined); setSelected([]);
        const [left, right] = await Promise.all([source, target].map(connectionId => invoke('metadata.objects', { connectionId, database: 'main' })));
        if (!active()) return;
        checkScope();
        const occupied = new Map(right.map(item => [fold(item.name), item]));
        const candidates: Candidate[] = left.filter(item => item.kind === 'view').flatMap(({ name }) => {
          const object = occupied.get(fold(name));
          if (object && object.kind !== 'view') return [];
          return [{ name, targetName: object?.name ?? name, action: object ? 'replace' : 'create' }];
        });
        setDirectory({ key, candidates });
      } else if (action === 'preview') {
        assertSqliteObjectsTargetAvailable(targetView(target, candidates[0].targetName), useWorkspace.getState());
        await releasePlan(takePlan());
        const selections: { catalogueId: string; sql: string }[] = [];
        for (const { name, targetName, action } of candidates) {
          if (!active()) return;
          checkScope();
          const left = await invoke('sqlite.objects.inspect', { ...targetView(source, name), action: 'replace', readViewColumns: 'required', taskId: job.taskId = uid() });
          await release({ catalogueId: left.catalogueId });
          if (!active()) return;
          if (!left.sourceSql || !left.viewColumns?.length) throw Error(batch.unavailable(name));
          checkScope();
          const sql = bindSqliteViewDefinition(left.sourceSql, name, targetName);
          const right = await invoke('sqlite.objects.inspect', { ...targetView(target, targetName), action,
            expectedViewColumns: left.viewColumns, taskId: job.taskId = uid() });
          catalogues.push(right.catalogueId);
          selections.push({ catalogueId: right.catalogueId, sql });
        }
        if (!active()) return;
        checkScope();
        const [first, ...additional] = selections;
        const output = await invoke('sqlite.objects.preview', { ...first, additional, taskId: job.taskId = uid() });
        newPreviewId = output.previewId;
        if (!active()) return;
        checkScope();
        if (JSON.stringify(output.views) !== JSON.stringify(candidates.map(item => item.targetName)) ||
          JSON.stringify(output.viewReplacements?.map(item => item.name) ?? []) !==
          JSON.stringify(candidates.filter(item => item.action === 'replace').map(item => item.targetName))) throw Error(text.changed);
        const accepted = { output, catalogues: catalogues.splice(0) };
        owned.current = accepted; newPreviewId = undefined; setPreview(accepted);
      } else if (plan && plan.previewId === owned.current?.output.previewId) {
        assertSqliteObjectsTargetAvailable(plan.target, useWorkspace.getState());
        sending = takePlan();
        const result = await invoke('sqlite.objects.apply', { previewId: plan.previewId, confirmation, acknowledgements: checks, taskId: job.taskId = uid() });
        if (!live.current) return;
        setReceipt(result.message);
        if (result.outcome === 'committed' || result.outcome === 'unknown') {
          setSelected([]); setDirectory(undefined); setUnknown(result.outcome === 'unknown'); onApplied(result, targetVersion);
        }
      }
    } catch (reason) {
      if (active() || live.current && sending) setError(errorMessage(reason));
      if (live.current && sending) {
        setUnknown(true);
        onUncertain(sending.output.target, sending.output.action === 'replace' ? 'replace' : 'create', targetVersion, sending.output.views);
      }
    } finally {
      if (newPreviewId) await release({ previewId: newPreviewId });
      await Promise.all([releasePlan(sending), ...catalogues.map(catalogueId => release({ catalogueId }))]);
      running.current = undefined;
      if (live.current) { setBusy(false); setStopping(false); }
    }
  }

  function stop() {
    const job = running.current;
    if (!job || job.cancelled) return;
    job.cancelled = true; setStopping(true);
    if (job.taskId) void invoke('query.cancel', { taskId: job.taskId }).catch(reason => {
      if (live.current && running.current === job) setError(errorMessage(reason));
    });
  }

  return <Modal title={batch.title} wide onClose={() => { if (!running.current) onClose(); }}>
    <div className="modal-content schema-compare-content">
      <div className="schema-compare-endpoints">
        {[{ label: text.source, id: source, set: setSource, writable: false },
          { label: text.target, id: target, set: setTarget, writable: true }].map(endpoint =>
          <Field key={endpoint.label} label={endpoint.label + text.connection}>
            <select aria-label={endpoint.label + text.connection} value={endpoint.id} disabled={locked} onChange={event =>
              reset(() => { endpoint.set(event.target.value); setDirectory(undefined); setSelected([]); })}>
              <option value="">—</option>
              {connections.map(connection => <option key={connection.id} value={connection.id}
                disabled={endpoint.writable && connection.sqlite.readOnly}>{connection.name}</option>)}
            </select>
          </Field>)}
      </div>
      <div className="schema-compare-pair-actions">
        <button disabled={locked || !ready} onClick={() => void run('read')}>{batch.read}</button>
      </div>
      {directory && !current && <p role="alert">{text.changed}</p>}
      {current && (current.candidates.length === 0 ? <p>{batch.empty}</p> : <fieldset disabled={locked}>
        <legend>{batch.selection}</legend>
        <p>{batch.range(sqliteViewBatchLimit)}</p>
        <div className="schema-compare-results">{current.candidates.map(({ name, action }) => <label className="inline-field" key={name}>
          <input type="checkbox" aria-label={name} checked={selected.includes(name)} disabled={selected.length >= sqliteViewBatchLimit && !selected.includes(name)}
            onChange={event => {
              const checked = event.target.checked;
              reset(() => setSelected(names => checked ? [...names, name] : names.filter(item => item !== name)));
            }}/>
          {name} · {batch.actions[action]}
        </label>)}</div>
      </fieldset>)}
      {plan && <fieldset disabled={locked}>
        <p>{batch.guard}</p>
        {plan.attachedTriggerCount > 0 && <p>{text.viewTriggerCount(plan.attachedTriggerCount)}</p>}
        <pre className="pg-create-sql">{plan.sql.join(';\n\n') + ';'}</pre>
        <p>{batch.exportHint}</p>
        <StructureScriptExport key={plan.previewId} disabled={locked}
          save={() => invoke('sqlite.structureCompare.exportSql', { previewId: plan.previewId })}/>
        {plan.requiredAcknowledgements.map(item => <label className="inline-field" key={item}>
          <input type="checkbox" checked={checks.includes(item)} onChange={event => {
            const checked = event.target.checked;
            setChecks(items => checked ? [...items, item] : items.filter(value => value !== item));
          }}/>{sqliteObjectsZh.acknowledgementLabels[item]}
        </label>)}
        <Field label={batch.confirmation}><input aria-label={batch.confirmation} value={confirmation} placeholder={plan.confirmation} onChange={event => setConfirmation(event.target.value)}/></Field>
      </fieldset>}
      {busy && <p role="status">{stopping ? text.stopping : text.pending}</p>}
      {receipt && <p role="status">{receipt}</p>}
      <ErrorBox message={unknown ? [batch.unknown, error].filter(Boolean).join(' ') : error}/>
    </div>
    <footer className="modal-footer">
      <button disabled={busy} onClick={onClose}>{text.close}</button>
      <button disabled={busy} onClick={onBack}>{batch.back}</button>
      {busy && <button disabled={stopping} onClick={stop}>{text.stop}</button>}
      <button disabled={locked || !previewReady} onClick={() => void run('preview')}>{batch.preview}</button>
      <button className="primary" disabled={locked || !applyReady} onClick={() => void run('apply')}>{batch.apply}</button>
    </footer>
  </Modal>;
}
