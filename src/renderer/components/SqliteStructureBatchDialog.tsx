import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { SqliteConnectionProfile } from '../../shared/contracts';
import { dataCompareProfileLimits, sqliteStructureBatchConfigurationSchema, type DataCompareProfileSummary,
  type SqliteStructureBatchConfiguration } from '../../shared/dataCompareProfiles';
import { sqliteTableCopyBatchLimit as limit, sqliteTableCopyParentLimit, type SqliteTableCopyParentPair, type SqliteTableCreateOutcome, type SqliteTableCreatePreviewOutput } from '../../shared/sqliteTableCreate';
import type { SqliteIndexesPreviewOutput, SqliteIndexesSelection, SqliteIndexesTarget } from '../../shared/sqliteIndexes';
import { errorMessage, invoke, uid } from '../lib';
import { sqliteStructureBatchProfilesZh as profileText, sqliteStructureBatchZh as text, sqliteStructureCompareZh as common } from '../locales/sqliteStructureCompare.zh-CN';
import { compareSqliteIndexes, type SqliteIndexDifference } from '../sqliteStructureCompare';
import { compareSqliteColumns } from '../sqliteStructureColumnsCompare';
import { compareSqliteTriggers } from '../sqliteTriggerCompare';
import { NamedProfiles, type NamedProfileChange } from './NamedProfiles';
import type { SqliteStructureSelection } from './SqliteStructureEndpoint';
import { ErrorBox, Field, Modal } from './ui';

export type SqliteStructurePair = { source: SqliteStructureSelection; target: SqliteStructureSelection };
type Directory = { scope: string; source: string[]; target: string[]; occupied: Set<string> };
type Row = { source: string; target: string; missing: boolean };
type Difference = { tableChanged: boolean; columns: number; indexes: SqliteIndexDifference[]; triggers: number };
type Preview = { kind: 'create'; data: SqliteTableCreatePreviewOutput } |
  { kind: 'indexes'; data: SqliteIndexesPreviewOutput; catalogues: string[] };
type Job = { scope: string; taskId?: string; cancelled: boolean };
const pageSize = 40;
const fold = (name: string) => name.replace(/[A-Z]/g, letter => letter.toLowerCase());
const releaseCatalogue = (catalogueId: string) => invoke('sqlite.indexes.release', { catalogueId }).catch(() => {});
const profileScope = { family: 'sqlite', area: 'structure' } as const;
const listProfiles = () => invoke('dataCompareProfiles.list', profileScope);
const connectionScope = (source: string, target: string, versions: Readonly<Record<string, number>>) =>
  JSON.stringify([source, versions[source] ?? 0, target, versions[target] ?? 0]);

function mutateProfiles(input: NamedProfileChange<SqliteStructureBatchConfiguration>) {
  if (input.kind === 'delete') return invoke('dataCompareProfiles.mutate', { ...profileScope, ...input });
  const { profile: { name, options: configuration }, ...change } = input;
  return invoke('dataCompareProfiles.mutate', { ...profileScope, ...change, profile: { name, configuration } });
}

async function releasePreview(preview: Preview) {
  const previewId = preview.data.previewId;
  if (preview.kind === 'create') await invoke('sqlite.tableCreate.release', { previewId }).catch(() => {});
  else {
    await invoke('sqlite.indexes.release', { previewId }).catch(() => {});
    await Promise.all(preview.catalogues.map(releaseCatalogue));
  }
}

async function readTables(connectionId: string) {
  const items = await invoke('metadata.objects', { connectionId, database: 'main', tableDetails: true });
  return {
    ordinary: items.filter(item => item.kind === 'table' && (item.details?.relation === 'rowid' || item.details?.relation === 'withoutRowid')).map(item => item.name),
    occupied: new Set(items.filter(item => item.kind === 'table' || item.kind === 'view').map(item => fold(item.name))),
  };
}

async function readDirectory(source: string, target: string, scope: string): Promise<Directory> {
  const left = readTables(source);
  const [sourceTables, targetTables] = await Promise.all([left, source === target ? left : readTables(target)]);
  return { scope, source: sourceTables.ordinary, target: targetTables.ordinary, occupied: targetTables.occupied };
}

/** 逐个领取并释放只读目录，汇总沿用单表界面对字段、显式索引及触发器的语义。 */
async function comparePair(pair: SqliteStructurePair, nextTask: () => string): Promise<Difference> {
  async function indexes(endpoint: SqliteStructureSelection) {
    const result = await invoke('sqlite.indexes.inspect', { ...endpoint, database: 'main', taskId: nextTask(), includeStructure: true });
    await invoke('sqlite.indexes.release', { catalogueId: result.catalogueId });
    return result;
  }
  async function columns(endpoint: SqliteStructureSelection) {
    const result = await invoke('sqlite.columns.inspect', { ...endpoint, database: 'main', taskId: nextTask() });
    await invoke('sqlite.columns.release', { catalogueId: result.catalogueId });
    return result;
  }
  const leftIndexes = await indexes(pair.source), leftColumns = await columns(pair.source);
  const rightIndexes = await indexes(pair.target), rightColumns = await columns(pair.target);
  if (leftIndexes.structure?.tableSql !== leftColumns.tableSql || rightIndexes.structure?.tableSql !== rightColumns.tableSql) throw Error(text.changed);
  return { tableChanged: leftColumns.tableSql !== rightColumns.tableSql, columns: compareSqliteColumns(leftColumns, rightColumns).length,
    indexes: compareSqliteIndexes(leftIndexes, rightIndexes), triggers: compareSqliteTriggers(leftIndexes, rightIndexes).length };
}

export function SqliteStructureBatchDialog({ connections, versions, initial, visible, revision, onDetail, onCreated, onIndexesApplied, onBack, onClose }: {
  connections: readonly SqliteConnectionProfile[]; versions: Readonly<Record<string, number>>; initial?: SqliteStructurePair;
  visible: boolean; revision: number; onDetail(pair: SqliteStructurePair): void;
  onCreated(result: SqliteTableCreateOutcome, version: number): void;
  onIndexesApplied(target: SqliteIndexesTarget, version: number, confirmed: boolean): void;
  onBack(): void; onClose(): void;
}) {
  const [source, setSource] = useState(initial?.source.connectionId ?? ''), [target, setTarget] = useState(initial?.target.connectionId ?? '');
  const [loaded, setDirectory] = useState<Directory>();
  const [overrides, setOverrides] = useState(() => new Map(initial?.source.table && initial.target.table ? [[initial.source.table, initial.target.table]] : []));
  const [selected, setSelected] = useState<Set<string>>(() => new Set()), [search, setSearch] = useState('');
  const [page, setPage] = useState(0), [editingPair, setEditingPair] = useState('');
  const [measured, setMeasured] = useState<{ revision: number; scope: string; counts: Map<string, Difference> }>();
  const [pickedIndexes, setPickedIndexes] = useState<Map<string, Set<string>>>(() => new Map());
  const [preview, setPreview] = useState<Preview>(), [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false), [stopping, setStopping] = useState(false), [unknown, setUnknown] = useState(false);
  const [error, setError] = useState(''), [receipt, setReceipt] = useState('');
  const running = useRef<Job | undefined>(undefined), live = useRef(true);
  const ownedPreview = useRef<Preview | undefined>(undefined);
  const targetVersion = versions[target] ?? 0, scope = connectionScope(source, target, versions);
  const currentState = useRef({ scope, versions, revision, connections });
  useLayoutEffect(() => { currentState.current = { scope, versions, revision, connections }; }, [scope, versions, revision, connections]);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      if (running.current?.taskId) void invoke('query.cancel', { taskId: running.current.taskId }).catch(() => {});
      if (ownedPreview.current) void releasePreview(ownedPreview.current);
      ownedPreview.current = undefined;
    };
  }, []);

  const valid = connections.some(item => item.id === source) && connections.some(item => item.id === target);
  const directory = valid && loaded?.scope === scope ? loaded : undefined;
  const targetProfile = connections.find(item => item.id === target);
  const targetNames = new Map(directory?.target.map(name => [fold(name), name]));
  const sourceNames = new Set(directory?.source), exactTargets = new Set(directory?.target);
  const manualTargets = new Set([...overrides].filter(([left, right]) => sourceNames.has(left) && exactTargets.has(right) &&
    (source !== target || left !== right)).map(([, right]) => right));
  const rows: Row[] = (directory?.source ?? []).map(name => {
    const sameName = targetNames.get(fold(name)), override = overrides.get(name);
    const automatic = source !== target && sameName && !manualTargets.has(sameName) ? sameName : '';
    const paired = override === undefined ? automatic : exactTargets.has(override) && (source !== target || name !== override) ? override : '';
    return { source: name, target: paired, missing: source !== target && !directory?.occupied.has(fold(name)) };
  });
  const pairedTargets = new Set(rows.map(row => row.target).filter(Boolean));
  const targetOnly = (directory?.target ?? []).filter(name => !pairedTargets.has(name));
  const matches = rows.filter(row => fold(row.source).includes(fold(search.trim())));
  const pages = Math.max(1, Math.ceil(matches.length / pageSize)), activePage = Math.min(page, pages - 1);
  const visibleRows = matches.slice(activePage * pageSize, (activePage + 1) * pageSize);
  const chosen = rows.filter(row => selected.has(row.source));
  const comparable = chosen.filter(row => row.target), missing = chosen.filter(row => !row.target && row.missing);
  const differences = directory && measured?.revision === revision && measured.scope === scope ? measured.counts : undefined;
  const indexGroups = comparable.flatMap(row => {
    const changes = differences?.get(row.source)?.indexes.filter(index => index.actions.length && pickedIndexes.get(row.source)?.has(index.name));
    return changes?.length ? [{ row, changes }] : [];
  });
  const reviewed = directory ? preview : undefined, plan = reviewed?.data;
  const locked = busy || unknown;
  const pairFor = (row: Row): SqliteStructurePair => ({ source: { connectionId: source, table: row.source }, target: { connectionId: target, table: row.target } });
  const profileOptions = directory && chosen.length === selected.size && chosen.every(row => row.target || row.missing)
    ? sqliteStructureBatchConfigurationSchema.safeParse({ ...profileScope, source: { connectionId: source, database: 'main' },
      target: { connectionId: target, database: 'main' }, pairs: rows.filter(row => selected.has(row.source) || overrides.has(row.source))
        .map(row => ({ source: row.source, target: row.target || null, selected: selected.has(row.source) })) }) : undefined;

  function clearPlan() {
    const previous = ownedPreview.current;
    ownedPreview.current = undefined; setPreview(undefined); setConfirmation('');
    if (previous) void releasePreview(previous);
  }
  function clearComparison() {
    setMeasured(undefined); setPickedIndexes(new Map());
  }
  function choose(next: Set<string>) {
    if (running.current || unknown) return;
    if (next.size > limit) { setError(text.maximum(limit)); return; }
    clearPlan(); setError(''); setReceipt(''); setSelected(next);
  }
  function changeEndpoint(update: () => void) {
    if (running.current || unknown) return;
    clearPlan(); update(); setDirectory(undefined); clearComparison(); setOverrides(new Map()); setSelected(new Set()); setError(''); setReceipt('');
    setPage(0); setEditingPair('');
  }

  /** 在替换现有表单之前核对目录和方案修订。失败或取消时保留当前比较与预览。 */
  async function applyProfile(selected: DataCompareProfileSummary) {
    if (running.current || unknown) return false;
    const job: Job = { scope, cancelled: false };
    running.current = job; setBusy(true);
    const active = () => live.current && !job.cancelled && currentState.current.scope === job.scope;
    const request = { ...profileScope, selected };
    try {
      const saved = sqliteStructureBatchConfigurationSchema.parse(await invoke('dataCompareProfiles.read', request));
      if (!active()) return false;
      const left = saved.source.connectionId, right = saved.target.connectionId;
      const state = currentState.current, nextScope = connectionScope(left, right, state.versions);
      const result = await readDirectory(left, right, nextScope);
      if (!active()) return false;
      const leftNames = new Set(result.source), rightNames = new Set(result.target);
      for (const pair of saved.pairs) {
        if (!leftNames.has(pair.source)) throw Error(profileText.sourceMissing(pair.source));
        if (pair.target !== null && !rightNames.has(pair.target)) throw Error(profileText.targetMissing(pair.target));
        if (pair.target === null && pair.selected && result.occupied.has(fold(pair.source))) throw Error(profileText.occupied(pair.source));
      }
      await invoke('dataCompareProfiles.read', request);
      if (!active()) return false;
      const latest = currentState.current;
      if (latest.revision !== state.revision || connectionScope(left, right, latest.versions) !== nextScope ||
        ![left, right].every(id => latest.connections.some(connection => connection.id === id))) throw Error(text.changed);
      clearPlan(); clearComparison(); setError(''); setReceipt(''); setPage(0); setEditingPair(''); setSearch('');
      setSource(left); setTarget(right); setDirectory(result);
      // 待补建行保留自动配对，建表回读后可立即打开新目标表。
      setOverrides(new Map(saved.pairs.filter(pair => pair.target !== null || !pair.selected).map(pair => [pair.source, pair.target ?? ''])));
      setSelected(new Set(saved.pairs.filter(pair => pair.selected).map(pair => pair.source)));
      return true;
    } finally { running.current = undefined; if (live.current) { setBusy(false); setStopping(false); } }
  }

  /** 补建和索引同步各自取得一次性事务预览，取消或切换会释放整批能力。 */
  async function run(kind: 'directory' | 'compare' | 'preview' | 'preview-indexes' | 'apply') {
    if (running.current || unknown || !valid || kind !== 'directory' && !directory ||
      kind === 'compare' && !comparable.length || kind === 'preview' && (!missing.length || targetProfile?.sqlite.readOnly) ||
      kind === 'preview-indexes' && (!indexGroups.length || targetProfile?.sqlite.readOnly) ||
      kind === 'apply' && (!reviewed || reviewed !== ownedPreview.current || confirmation !== reviewed.data.confirmation)) return;
    const job: Job = { scope, cancelled: false };
    running.current = job; setBusy(true); setError(''); setReceipt('');
    const current = () => live.current && !job.cancelled && currentState.current.scope === job.scope;
    const nextTask = () => { if (!current()) throw Error(text.changed); return job.taskId = uid(); };
    const publish = async (candidate: Preview) => {
      if (!current()) await releasePreview(candidate);
      else { ownedPreview.current = candidate; setPreview(candidate); }
    };
    try {
      if (kind === 'directory') {
        clearPlan(); clearComparison(); setDirectory(undefined); setSelected(new Set()); setPage(0); setEditingPair('');
        const result = await readDirectory(source, target, scope);
        if (current()) setDirectory(result);
      } else if (kind === 'compare') {
        clearPlan(); clearComparison();
        const counts = new Map<string, Difference>();
        for (const row of comparable) counts.set(row.source, await comparePair(pairFor(row), nextTask));
        if (current()) setMeasured({ revision, scope, counts });
      } else if (kind === 'preview') {
        clearPlan();
        const tables = missing.map(row => ({ source: row.source, name: row.source }));
        // 目录可能包含数千张表，只提交本批新表引用到的实际配对。Main 在原快照内重新读取外键与父键。
        const pairs = new Map(rows.filter(row => row.target).map(row => [fold(row.source), { source: row.source, target: row.target }]));
        const parents = new Map<string, SqliteTableCopyParentPair>();
        for (const table of pairs.size ? tables : []) {
          if (!current()) return;
          const metadata = await invoke('metadata.tableElements', { connectionId: source, database: 'main', table: table.source });
          for (const key of metadata.foreignKeys) {
            if (!key.reference) continue;
            const name = fold(key.reference.table), pair = pairs.get(name);
            if (pair) parents.set(name, pair);
          }
        }
        if (parents.size > sqliteTableCopyParentLimit) throw Error(text.maximumParents(sqliteTableCopyParentLimit));
        const base = { sourceConnectionId: source, mode: 'structure' as const,
          ...(parents.size ? { parentTables: [...parents.values()] } : {}) };
        const output = await invoke('sqlite.tableCreate.preview', { connectionId: target, database: 'main', taskId: nextTask(),
          copy: tables.length === 1 ? { ...base, ...tables[0] } : { ...base, tables } });
        await publish({ kind: 'create', data: output });
      } else if (kind === 'preview-indexes') {
        clearPlan();
        const catalogues: string[] = [], selections: SqliteIndexesSelection[] = [];
        let transferred = false;
        try {
          // 重新读取所选两端，禁止把已改变的索引差异换成另一份操作。
          for (const { row, changes } of indexGroups) {
            const pair = pairFor(row);
            const left = await invoke('sqlite.indexes.inspect', { ...pair.source, database: 'main', taskId: nextTask() });
            await releaseCatalogue(left.catalogueId);
            const right = await invoke('sqlite.indexes.inspect', { ...pair.target, database: 'main', taskId: nextTask() });
            catalogues.push(right.catalogueId);
            const fresh = new Map(compareSqliteIndexes(left, right).map(index => [index.name, index]));
            if (changes.some(index => JSON.stringify(index) !== JSON.stringify(fresh.get(index.name)))) throw Error(text.indexChanged);
            selections.push({ catalogueId: right.catalogueId, actions: changes.flatMap(index => index.actions) });
          }
          const [first, ...additional] = selections;
          const output = await invoke('sqlite.indexes.preview', { ...first, ...(additional.length ? { additional } : {}), taskId: nextTask() });
          transferred = true;
          await publish({ kind: 'indexes', data: output, catalogues });
        } finally { if (!transferred) await Promise.all(catalogues.map(releaseCatalogue)); }
      } else if (reviewed) {
        const { data } = reviewed;
        if (Date.parse(data.expiresAt) <= Date.now()) { clearPlan(); throw Error(text.changed); }
        ownedPreview.current = undefined; setPreview(undefined); setConfirmation('');
        try {
          const input = { previewId: data.previewId, confirmation, taskId: nextTask() };
          if (reviewed.kind === 'indexes') {
            const result = await invoke('sqlite.indexes.apply', input);
            if (!live.current) return;
            setReceipt(result.message); setUnknown(result.outcome === 'unknown');
            if (result.outcome === 'committed' || result.outcome === 'unknown') {
              clearComparison();
              for (const table of result.fact.tables ?? [result.target.table]) onIndexesApplied({ ...result.target, table }, targetVersion,
                result.fact.commitAcknowledged && result.definitionVerified === true);
            }
            return;
          }
          const result = await invoke('sqlite.tableCreate.apply', input);
          if (!live.current) return;
          setReceipt(result.message); setUnknown(result.outcome === 'unknown');
          if (result.outcome === 'committed' && result.fact.commitAcknowledged) {
            onCreated(result, targetVersion);
            clearComparison(); setDirectory(undefined); setSelected(new Set());
            const refreshed = await readDirectory(source, target, scope);
            if (current()) setDirectory(refreshed);
          }
        } finally { await releasePreview(reviewed); }
      }
    } catch (reason) { if (current() || kind === 'apply' && live.current) setError(errorMessage(reason)); }
    finally { running.current = undefined; if (live.current) { setBusy(false); setStopping(false); } }
  }

  function stop() {
    const job = running.current;
    if (!job || stopping) return;
    job.cancelled = true; setStopping(true);
    if (job.taskId) void invoke('query.cancel', { taskId: job.taskId }).catch(reason => {
      if (live.current && running.current === job) setError(errorMessage(reason));
    });
  }
  const close = () => { if (!running.current) onClose(); };
  if (!visible) return null;
  return <Modal title={text.title} wide onClose={close}>
    <div className="modal-content schema-compare-content">
      <div className="form-grid">
        <Field label={common.source + common.connection}><select aria-label={common.source + common.connection}
          disabled={locked} value={source} onChange={event => changeEndpoint(() => setSource(event.target.value))}>
          <option value="">—</option>{connections.map(profile => <option key={profile.id} value={profile.id}>{profile.name}</option>)}</select></Field>
        <Field label={common.target + common.connection}><select aria-label={common.target + common.connection}
          disabled={locked} value={target} onChange={event => changeEndpoint(() => setTarget(event.target.value))}>
          <option value="">—</option>{connections.map(profile => <option key={profile.id} value={profile.id}>{profile.name}</option>)}</select></Field>
      </div>
      <NamedProfiles options={profileOptions?.data} disabled={locked} limits={dataCompareProfileLimits} text={profileText}
        list={listProfiles} mutate={mutateProfiles} onApply={applyProfile}/>
      <div className="schema-compare-pair-actions">
        <button disabled={locked || !valid} onClick={() => void run('directory')}>{text.read}</button>
        <Field label={text.search}><input aria-label={text.search} disabled={locked || !directory} value={search} onChange={event => {
          setSearch(event.target.value); setPage(0); setEditingPair('');
        }}/></Field>
        <button disabled={locked || !comparable.length} onClick={() => void run('compare')}>{text.compare}</button>
        <button disabled={locked || !missing.length || targetProfile?.sqlite.readOnly} onClick={() => void run('preview')}>{text.preview}</button>
        <button disabled={locked || !indexGroups.length || targetProfile?.sqlite.readOnly} onClick={() => void run('preview-indexes')}>{text.previewIndexes}</button>
      </div>
      {loaded && !directory && <p role="alert">{text.changed}</p>}
      {directory && <>
        <div className="schema-compare-results"><table><thead><tr><th>{common.source + common.table}</th><th>{common.target + common.table}</th><th>{common.compare}</th></tr></thead><tbody>
          {visibleRows.map(row => {
            const difference = differences?.get(row.source), status = row.missing ? text.missing : text.unpaired;
            return <tr key={row.source}><td><label><input type="checkbox" aria-label={text.select(row.source)} checked={selected.has(row.source)} disabled={locked}
              onChange={event => { const next = new Set(selected); if (event.target.checked) next.add(row.source); else next.delete(row.source); choose(next); }}/>{row.source}</label></td>
            <td><button aria-label={text.pair(row.source)} aria-expanded={editingPair === row.source} disabled={locked}
              onClick={() => setEditingPair(value => value === row.source ? '' : row.source)}>{row.target || status}</button>
            {editingPair === row.source && <select aria-label={text.targetChoice} value={row.target} disabled={locked} onChange={event => {
              const choice = event.target.value;
              clearPlan(); clearComparison(); setError(''); setReceipt(''); setOverrides(previous => new Map(previous).set(row.source, choice));
              setEditingPair('');
            }}><option value="">{status}</option>{directory.target.filter(name => source !== target || name !== row.source).map(name =>
              <option key={name} value={name} disabled={name !== row.target && pairedTargets.has(name)}>{name}</option>)}</select>}</td>
            <td>{difference && <><p>{difference.tableChanged ? text.different : text.same}</p><p>{text.counts(difference.columns, difference.indexes.length, difference.triggers)}</p>
              {!!difference.indexes.length && <details><summary>{text.indexChanges}</summary>{difference.indexes.map(index => <label key={index.name} className="inline-field">
                <input type="checkbox" aria-label={text.selectIndex(row.source, index.name)} checked={pickedIndexes.get(row.source)?.has(index.name) ?? false}
                  disabled={locked || !selected.has(row.source) || !index.actions.length} onChange={event => {
                    const checked = event.target.checked;
                    clearPlan(); setReceipt(''); setError(''); setPickedIndexes(previous => {
                      const next = new Map(previous), names = new Set(next.get(row.source));
                      if (checked) names.add(index.name); else names.delete(index.name);
                      next.set(row.source, names); return next;
                    });
                  }}/>{index.name} · {!index.actions.length ? common.unavailable : index.source && index.target ? common.replace : index.source ? common.create : common.drop}
              </label>)}</details>}</>}
              {row.target && <button disabled={locked} onClick={() => { clearPlan(); onDetail(pairFor(row)); }}>{text.detail}</button>}</td></tr>;
          })}
          {!visibleRows.length && <tr><td colSpan={3}>{text.noSource}</td></tr>}
        </tbody></table></div>
        <div className="schema-compare-pair-actions"><p>{text.selected(chosen.length)}</p>{pages > 1 && <>
          <button disabled={locked || activePage === 0} onClick={() => { setPage(activePage - 1); setEditingPair(''); }}>{text.previous}</button>
          <p>{text.page(activePage + 1, pages)}</p>
          <button disabled={locked || activePage + 1 === pages} onClick={() => { setPage(activePage + 1); setEditingPair(''); }}>{text.next}</button>
        </>}</div>
        {targetOnly.length > 0 && <details className="schema-compare-catalogue-differences"><summary>{text.targetOnly(targetOnly.length)}</summary>
          <div className="schema-compare-catalogue-fields"><ul>{targetOnly.map(name => <li key={name}>{name}</li>)}</ul></div></details>}
      </>}
      {reviewed && plan && <fieldset disabled={locked}>
        <p>{reviewed.kind === 'indexes' ? text.indexTarget : text.missingHint}</p>
        <ol>{(plan.tables ?? [plan.target.table]).map(name => <li key={name}>{name}</li>)}</ol>
        {'warnings' in plan && plan.warnings.map(warning => <p key={warning}>{warning}</p>)}
        <pre className="pg-create-sql">{plan.sql.join(';\n\n') + ';'}</pre>
        <Field label={reviewed.kind === 'indexes' ? text.indexConfirmation : text.confirmation}><input value={confirmation} placeholder={plan.confirmation}
          aria-label={reviewed.kind === 'indexes' ? text.indexConfirmation : text.confirmation}
          onChange={event => setConfirmation(event.target.value)}/></Field>
      </fieldset>}
      {busy && <p role="status">{stopping ? common.stopping : common.pending}</p>}
      {receipt && <p role="status">{receipt}</p>}
      <ErrorBox message={unknown ? common.unknown : error}/>
    </div>
    <footer className="modal-footer">
      <button disabled={locked} onClick={onBack}>{common.compareTables}</button>
      <button disabled={busy} onClick={close}>{common.close}</button>
      {busy && <button disabled={stopping} onClick={stop}>{common.stop}</button>}
      <button className="primary" disabled={locked || !plan || confirmation !== plan.confirmation} onClick={() => void run('apply')}>{reviewed?.kind === 'indexes' ? text.applyIndexes : text.apply}</button>
    </footer>
  </Modal>;
}
