import { useEffect, useRef, useState } from 'react';
import type { SqliteConnectionProfile } from '../../shared/contracts';
import { dataCompareProfileLimits, sqliteViewBatchConfigurationSchema, type DataCompareProfileSummary,
  type SqliteViewBatchConfiguration } from '../../shared/dataCompareProfiles';
import {
  sqliteObjectsTargetSchema, sqliteViewBatchLimit, sqliteViewColumnNameLimit,
  type SqliteObjectsAcknowledgement, type SqliteObjectsOutcome,
  type SqliteObjectsPreviewOutput, type SqliteObjectsTarget,
} from '../../shared/sqliteObjects';
import { foldSqliteCompletionName as fold } from '../../shared/sqliteCompletion';
import type { SqliteTableCopyParentPair } from '../../shared/sqliteTableCreate';
import { errorMessage, invoke, uid } from '../lib';
import { sqliteObjectsZh } from '../locales/sqliteObjects.zh-CN';
import { sqliteStructureCompareZh as text, sqliteViewBatchZh as batch, sqliteViewBatchProfilesZh as profileText } from '../locales/sqliteStructureCompare.zh-CN';
import { assertSqliteObjectsTargetAvailable } from '../sqliteObjectsAvailability';
import { useWorkspace } from '../store';
import { bindSqliteComparedView, readSqliteViewRelations, type SqliteViewSyncScope } from '../sqliteViewStructureBindings';
import { NamedProfiles, type NamedProfileChange } from './NamedProfiles';
import { SqliteViewTablePairs } from './SqliteViewTablePairs';
import { StructureScriptExport } from './StructureScriptExport';
import { ErrorBox, Field, Modal } from './ui';

type TargetChoice = { targetName: string; action: 'create' | 'replace' };
type Candidate = TargetChoice & { name: string };
type ViewPairs = SqliteViewBatchConfiguration['pairs'];
type Directory = { key: string; sourceNames: string[]; targetViews: string[]; sourceTables: string[]; targetTables: string[];
  viewByName: Map<string, string>; occupied: Set<string> };
type Plan = { output: SqliteObjectsPreviewOutput; catalogues: string[] };
type Operation = { taskId?: string; cancelled: boolean };
const targetView = (connectionId: string, name: string): SqliteObjectsTarget => ({ connectionId, database: 'main', kind: 'view', name });
const release = (input: { previewId?: string; catalogueId?: string }) => invoke('sqlite.objects.release', input).catch(() => {});
const profileScope = { family: 'sqlite', area: 'view-structure' } as const;
const listProfiles = () => invoke('dataCompareProfiles.list', profileScope);
const scopeKey = (source: string, target: string, versions: Readonly<Record<string, number>>) =>
  JSON.stringify([source, versions[source] ?? 0, target, versions[target] ?? 0]);

function mutateProfiles(input: NamedProfileChange<SqliteViewBatchConfiguration>) {
  if (input.kind === 'delete') return invoke('dataCompareProfiles.mutate', { ...profileScope, ...input });
  const { profile: { name, options: configuration }, ...change } = input;
  return invoke('dataCompareProfiles.mutate', { ...profileScope, ...change, profile: { name, configuration } });
}

function assertViewScope(source: string, target: string, expected: string) {
  const state = useWorkspace.getState();
  if (scopeKey(source, target, state.connectionVersions) !== expected ||
    !state.connections.some(profile => profile.id === source && profile.dialect === 'sqlite') ||
    !state.connections.some(profile => profile.id === target && profile.dialect === 'sqlite' && !profile.sqlite.readOnly))
    throw Error(text.changed);
}

async function readDirectory(source: string, target: string, key: string): Promise<Directory> {
  const [left, right] = await Promise.all([readSqliteViewRelations(source), readSqliteViewRelations(target)]);
  return { key, sourceNames: left.views, targetViews: right.views, sourceTables: left.tables, targetTables: right.tables,
    viewByName: new Map(right.views.map(name => [fold(name), name])), occupied: right.occupied };
}

/** 区分同名普通表和视图，只有当前目录仍符合配对意图才允许替换表单。 */
function assertBatchDirectory(directory: Directory, pairs: ViewPairs, tablePairs: readonly SqliteTableCopyParentPair[], operation: 'profile' | 'swap') {
  for (const pair of pairs) {
    if (!directory.sourceNames.includes(pair.source))
      throw Error(operation === 'profile' ? profileText.sourceMissing(pair.source) : batch.swapMissing('左侧', pair.source));
    if (pair.action === 'replace' && !directory.targetViews.includes(pair.target))
      throw Error(operation === 'profile' ? profileText.targetMissing(pair.target) : batch.swapMissing('右侧', pair.target));
    if (pair.action === 'create' && directory.occupied.has(fold(pair.target))) throw Error(profileText.occupied(pair.target));
  }
  for (const pair of tablePairs) {
    if (!directory.sourceTables.includes(pair.source)) throw Error(batch.missingTable('左侧', pair.source));
    if (!directory.targetTables.includes(pair.target)) throw Error(batch.missingTable('右侧', pair.target));
  }
}

async function releasePlan(plan?: Plan) {
  if (!plan) return;
  await release({ previewId: plan.output.previewId });
  await Promise.all(plan.catalogues.map(catalogueId => release({ catalogueId })));
}

function automaticTarget(directory: Directory, sourceName: string): TargetChoice | undefined {
  const key = fold(sourceName), matched = directory.viewByName.get(key);
  if (matched !== undefined) return { targetName: matched, action: 'replace' };
  if (!directory.occupied.has(key)) return { targetName: sourceName, action: 'create' };
}

export function SqliteViewBatchSyncDialog({ connections, versions, initial, backLabel = batch.back, onApplied, onUncertain, onBack, onClose }: {
  connections: readonly SqliteConnectionProfile[]; versions: Readonly<Record<string, number>>;
  initial?: SqliteViewSyncScope; backLabel?: string;
  onApplied(result: SqliteObjectsOutcome, version: number): void;
  onUncertain(target: SqliteObjectsTarget, action: 'create' | 'replace', version: number, views?: readonly string[]): void;
  onBack(): void; onClose(): void;
}) {
  const [source, setSource] = useState(initial?.source ?? ''), [target, setTarget] = useState(initial?.target ?? '');
  const [tablePairs, setTablePairs] = useState<SqliteTableCopyParentPair[]>(initial?.tablePairs ?? []);
  const [directory, setDirectory] = useState<Directory>();
  const [selected, setSelected] = useState<string[]>([]);
  const [overrides, setOverrides] = useState(() => new Map<string, TargetChoice>());
  const [editing, setEditing] = useState('');
  const [preview, setPreview] = useState<Plan>();
  const [checks, setChecks] = useState<SqliteObjectsAcknowledgement[]>([]), [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false), [stopping, setStopping] = useState(false), [unknown, setUnknown] = useState(false);
  const [receipt, setReceipt] = useState(''), [error, setError] = useState('');
  const running = useRef<Operation | undefined>(undefined), owned = useRef<Plan | undefined>(undefined), live = useRef(true);
  const targetVersion = versions[target] ?? 0, key = scopeKey(source, target, versions);
  const ready = source !== target && connections.some(profile => profile.id === source) &&
    connections.some(profile => profile.id === target && !profile.sqlite.readOnly);
  const current = ready && directory?.key === key ? directory : undefined;
  const plan = current ? preview?.output : undefined;
  const locked = busy || unknown;
  const targetFor = (name: string) => overrides.get(name) ?? (current && automaticTarget(current, name));
  const candidates: Candidate[] = current ? selected.flatMap(name => {
    const choice = targetFor(name);
    return choice ? [{ name, ...choice }] : [];
  }) : [];
  const invalidPair = candidates.find(item => !sqliteObjectsTargetSchema.shape.name.safeParse(item.targetName).success ||
    item.action === 'create' && current?.occupied.has(fold(item.targetName)));
  const names = candidates.map(item => fold(item.targetName));
  const pairError = !current ? '' : candidates.length !== selected.length ? batch.blocked :
    invalidPair ? batch.invalidTarget(invalidPair.name) : new Set(names).size !== names.length ? batch.duplicateTargets : '';
  const previewReady = candidates.length >= 2 && !pairError;
  const swapError = connections.find(connection => connection.id === source)?.sqlite.readOnly ? batch.swapReadOnly :
    candidates.some(item => item.action === 'create') ? batch.swapPending : '';
  const swapReady = !!current && !pairError && !swapError;
  const applyReady = plan && confirmation === plan.confirmation && plan.requiredAcknowledgements.every(item => checks.includes(item));
  const profileOptions = current && previewReady && tablePairs.every(pair =>
    current.sourceTables.includes(pair.source) && current.targetTables.includes(pair.target))
    ? sqliteViewBatchConfigurationSchema.safeParse({ ...profileScope, source: { connectionId: source, database: 'main' },
      target: { connectionId: target, database: 'main' }, tablePairs,
      pairs: candidates.map(({ name, targetName, action }) => ({ source: name, target: targetName, action })),
    }).data : undefined;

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

  function clearDirectory() {
    setDirectory(undefined); setSelected([]); setOverrides(new Map()); setEditing('');
  }

  function changeEndpoint(update: () => void) {
    reset(() => { clearDirectory(); setTablePairs([]); update(); });
  }

  function chooseTarget(name: string, choice?: TargetChoice) {
    reset(() => setOverrides(previous => {
      const next = new Map(previous);
      if (choice) next.set(name, choice); else next.delete(name);
      return next;
    }));
  }

  /** 只有完整的目录核对完成才切换连接和配对，旧预览与确认文字一同释放。 */
  function replaceBatch(left: string, right: string, result: Directory, pairs: ViewPairs, tables: SqliteTableCopyParentPair[]) {
    void releasePlan(takePlan());
    setSource(left); setTarget(right); setDirectory(result); setTablePairs(tables);
    setSelected(pairs.map(pair => pair.source));
    setOverrides(new Map(pairs.map(pair => [pair.source, { targetName: pair.target, action: pair.action }])));
    setEditing(''); setError(''); setReceipt('');
  }

  /** 在替换当前表单和预览前复核两端目录及方案修订，载入本身不生成写入计划。 */
  async function applyProfile(selected: DataCompareProfileSummary) {
    if (running.current || unknown) return false;
    const job: Operation = { cancelled: false };
    running.current = job; setBusy(true);
    const active = () => live.current && !job.cancelled;
    const request = { ...profileScope, selected };
    try {
      const saved = sqliteViewBatchConfigurationSchema.parse(await invoke('dataCompareProfiles.read', request));
      if (!active()) return false;
      const left = saved.source.connectionId, right = saved.target.connectionId;
      const key = scopeKey(left, right, useWorkspace.getState().connectionVersions);
      assertViewScope(left, right, key);
      const result = await readDirectory(left, right, key);
      if (!active()) return false;
      assertBatchDirectory(result, saved.pairs, saved.tablePairs, 'profile');
      await invoke('dataCompareProfiles.read', request);
      if (!active()) return false;
      assertViewScope(left, right, key);
      replaceBatch(left, right, result, saved.pairs, saved.tablePairs);
      return true;
    } catch (reason) {
      if (!active()) return false;
      throw reason;
    } finally { running.current = undefined; if (live.current) { setBusy(false); setStopping(false); } }
  }

  /** 每次生成计划使用新的两端快照。全部目标目录和预览都归同一批次所有。 */
  async function run(action: 'read' | 'swap' | 'preview' | 'apply') {
    if (!ready || unknown || running.current || action === 'swap' && !swapReady ||
      action === 'preview' && !previewReady || action === 'apply' && !applyReady) return;
    const job: Operation = { cancelled: false };
    running.current = job; setBusy(true); setError(''); if (action !== 'swap') setReceipt('');
    const active = () => live.current && !job.cancelled;
    const checkScope = () => assertViewScope(source, target, key);
    const catalogues: string[] = [];
    let newPreviewId: string | undefined, sending: Plan | undefined;
    try {
      checkScope();
      if (action === 'read') {
        await releasePlan(takePlan());
        clearDirectory();
        const result = await readDirectory(source, target, key);
        if (!active()) return;
        checkScope();
        setDirectory(result);
      } else if (action === 'swap') {
        const reversedKey = scopeKey(target, source, versions);
        assertViewScope(target, source, reversedKey);
        const result = await readDirectory(target, source, reversedKey);
        if (!active()) return;
        assertViewScope(target, source, reversedKey);
        const reversed = candidates.map(item => ({ source: item.targetName, target: item.name, action: 'replace' as const }));
        const tables = tablePairs.map(pair => ({ source: pair.target, target: pair.source }));
        assertBatchDirectory(result, reversed, tables, 'swap');
        replaceBatch(target, source, result, reversed, tables);
      } else if (action === 'preview') {
        assertSqliteObjectsTargetAvailable(targetView(target, candidates[0].targetName), useWorkspace.getState());
        await releasePlan(takePlan());
        const viewPairs = candidates.map(item => ({ source: item.name, target: item.targetName }));
        const selections: { catalogueId: string; sql: string }[] = [];
        for (const item of candidates) {
          const { name, targetName, action } = item;
          if (!active()) return;
          checkScope();
          const left = await invoke('sqlite.objects.inspect', { ...targetView(source, name), action: 'replace', readViewColumns: 'required', taskId: job.taskId = uid() });
          await release({ catalogueId: left.catalogueId });
          if (!active()) return;
          if (!left.sourceSql || !left.viewColumns?.length) throw Error(batch.unavailable(name));
          checkScope();
          const right = await invoke('sqlite.objects.inspect', { ...targetView(target, targetName), action,
            expectedViewColumns: left.viewColumns, taskId: job.taskId = uid() });
          catalogues.push(right.catalogueId);
          const sql = bindSqliteComparedView(left, right, tablePairs, viewPairs);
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
          clearDirectory(); setUnknown(result.outcome === 'unknown'); onApplied(result, targetVersion);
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
            <select aria-label={endpoint.label + text.connection} value={endpoint.id} disabled={locked} onChange={event => {
              const value = event.target.value;
              if (value !== endpoint.id) changeEndpoint(() => endpoint.set(value));
            }}>
              <option value="">—</option>
              {connections.map(connection => <option key={connection.id} value={connection.id}
                disabled={endpoint.writable && connection.sqlite.readOnly}>{connection.name}</option>)}
            </select>
          </Field>)}
      </div>
      <NamedProfiles options={profileOptions} disabled={locked} limits={dataCompareProfileLimits} text={profileText}
        list={listProfiles} mutate={mutateProfiles} onApply={applyProfile}/>
      <div className="schema-compare-pair-actions">
        <button disabled={locked || !ready} onClick={() => void run('read')}>{batch.read}</button>
        <button disabled={locked || !swapReady} onClick={() => void run('swap')}>{text.swap}</button>
      </div>
      {current && swapError && <p role="status">{swapError}</p>}
      {directory && !current && <p role="alert">{text.changed}</p>}
      {current && current.sourceNames.length > 0 && <SqliteViewTablePairs key={key} sourceTables={current.sourceTables}
        targetTables={current.targetTables} pairs={tablePairs} disabled={locked}
        onChange={pairs => reset(() => setTablePairs(pairs))}/>}
      {current && (current.sourceNames.length === 0 ? <p>{batch.empty}</p> : <fieldset disabled={locked}>
        <legend>{batch.selection}</legend>
        <p>{batch.range(sqliteViewBatchLimit)}</p>
        <div className="schema-compare-results"><table><thead><tr><th scope="col">{text.source + text.view}</th>
          <th scope="col">{text.target + text.view}</th></tr></thead><tbody>{current.sourceNames.map(name => {
          const checked = selected.includes(name), choice = overrides.get(name), resolved = targetFor(name);
          const label = resolved?.targetName ? `${resolved.targetName} · ${batch.actions[resolved.action]}` : batch.chooseTarget;
          return <tr key={name}><td><label className="inline-field">
            <input type="checkbox" aria-label={name} checked={checked} disabled={selected.length >= sqliteViewBatchLimit && !checked}
              onChange={event => {
                const next = event.target.checked;
                reset(() => {
                  setSelected(previous => next ? [...previous, name] : previous.filter(item => item !== name));
                  if (!next && editing === name) setEditing('');
                });
              }}/>{name}</label></td>
            <td>{checked ? <button type="button" aria-label={batch.pair(name)} aria-expanded={editing === name}
              onClick={() => setEditing(editing === name ? '' : name)}>{label}</button> : label}
              {checked && editing === name && <div className="schema-compare-pair-form">
                <Field label={batch.targetChoice(name)}><select aria-label={batch.targetChoice(name)}
                  value={!choice ? 'automatic' : choice.action === 'create' ? 'new' : 'replace:' + choice.targetName}
                  onChange={event => {
                    const value = event.target.value;
                    if (value === 'automatic') chooseTarget(name);
                    else if (value === 'new') chooseTarget(name, { action: 'create', targetName: current.occupied.has(fold(name)) ? '' : name });
                    else chooseTarget(name, { action: 'replace', targetName: value.slice('replace:'.length) });
                  }}>
                  <option value="automatic">{batch.automatic}</option>
                  <option value="new">{batch.newTarget}</option>
                  {current.targetViews.length > 0 && <optgroup label={batch.existingTargets}>{current.targetViews.map(targetName =>
                    <option key={targetName} value={'replace:' + targetName}>{targetName}</option>)}</optgroup>}
                </select></Field>
                {choice?.action === 'create' && <Field label={batch.newTargetName(name)}><input aria-label={batch.newTargetName(name)}
                  maxLength={sqliteViewColumnNameLimit} value={choice.targetName}
                  onChange={event => chooseTarget(name, { action: 'create', targetName: event.target.value })}/></Field>}
              </div>}
            </td></tr>;
        })}</tbody></table></div>
        {pairError && <ErrorBox message={pairError}/>}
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
      <button disabled={busy} onClick={onBack}>{backLabel}</button>
      {busy && <button disabled={stopping} onClick={stop}>{text.stop}</button>}
      <button disabled={locked || !previewReady} onClick={() => void run('preview')}>{batch.preview}</button>
      <button className="primary" disabled={locked || !applyReady} onClick={() => void run('apply')}>{batch.apply}</button>
    </footer>
  </Modal>;
}
