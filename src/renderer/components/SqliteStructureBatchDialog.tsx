import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { SqliteConnectionProfile } from '../../shared/contracts';
import { sqliteTableCopyBatchLimit as limit, sqliteTableCopyParentLimit, type SqliteTableCopyParentPair, type SqliteTableCreateOutcome, type SqliteTableCreatePreviewOutput } from '../../shared/sqliteTableCreate';
import { errorMessage, invoke, uid } from '../lib';
import { sqliteStructureBatchZh as text, sqliteStructureCompareZh as common } from '../locales/sqliteStructureCompare.zh-CN';
import { compareSqliteIndexes } from '../sqliteStructureCompare';
import { compareSqliteColumns } from '../sqliteStructureColumnsCompare';
import { compareSqliteTriggers } from '../sqliteTriggerCompare';
import type { SqliteStructureSelection } from './SqliteStructureEndpoint';
import { ErrorBox, Field, Modal } from './ui';

export type SqliteStructurePair = { source: SqliteStructureSelection; target: SqliteStructureSelection };
type Directory = { scope: string; source: string[]; target: string[] };
type Row = { source: string; target: string; missing: boolean };
type Difference = { tableChanged: boolean; columns: number; indexes: number; triggers: number };
type Job = { scope: string; taskId?: string; cancelled: boolean };
const pageSize = 40;
const fold = (name: string) => name.replace(/[A-Z]/g, letter => letter.toLowerCase());
const releasePreview = (previewId: string) => invoke('sqlite.tableCreate.release', { previewId }).catch(() => {});

async function ordinaryTables(connectionId: string): Promise<string[]> {
  const items = await invoke('metadata.objects', { connectionId, database: 'main', tableDetails: true });
  return items.filter(item => item.kind === 'table' && (item.details?.relation === 'rowid' || item.details?.relation === 'withoutRowid')).map(item => item.name);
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
    indexes: compareSqliteIndexes(leftIndexes, rightIndexes).length, triggers: compareSqliteTriggers(leftIndexes, rightIndexes).length };
}

export function SqliteStructureBatchDialog({ connections, versions, initial, visible, revision, onDetail, onCreated, onBack, onClose }: {
  connections: readonly SqliteConnectionProfile[]; versions: Readonly<Record<string, number>>; initial?: SqliteStructurePair;
  visible: boolean; revision: number; onDetail(pair: SqliteStructurePair): void;
  onCreated(result: SqliteTableCreateOutcome, version: number): void; onBack(): void; onClose(): void;
}) {
  const [source, setSource] = useState(initial?.source.connectionId ?? ''), [target, setTarget] = useState(initial?.target.connectionId ?? '');
  const [loaded, setDirectory] = useState<Directory>();
  const [overrides, setOverrides] = useState(() => new Map(initial?.source.table && initial.target.table ? [[initial.source.table, initial.target.table]] : []));
  const [selected, setSelected] = useState<Set<string>>(() => new Set()), [search, setSearch] = useState('');
  const [page, setPage] = useState(0), [editingPair, setEditingPair] = useState('');
  const [measured, setMeasured] = useState<{ revision: number; scope: string; counts: Map<string, Difference> }>();
  const [preview, setPreview] = useState<SqliteTableCreatePreviewOutput>(), [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false), [stopping, setStopping] = useState(false), [unknown, setUnknown] = useState(false);
  const [error, setError] = useState(''), [receipt, setReceipt] = useState('');
  const running = useRef<Job | undefined>(undefined), live = useRef(true);
  const ownedPreview = useRef<SqliteTableCreatePreviewOutput | undefined>(undefined);
  const sourceVersion = versions[source] ?? 0, targetVersion = versions[target] ?? 0;
  const scope = JSON.stringify([source, sourceVersion, target, targetVersion]);
  const scopeRef = useRef(scope);
  useLayoutEffect(() => { scopeRef.current = scope; }, [scope]);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      if (running.current?.taskId) void invoke('query.cancel', { taskId: running.current.taskId }).catch(() => {});
      if (ownedPreview.current) void releasePreview(ownedPreview.current.previewId);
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
    return { source: name, target: paired, missing: source !== target && !sameName };
  });
  const pairedTargets = new Set(rows.map(row => row.target).filter(Boolean));
  const targetOnly = (directory?.target ?? []).filter(name => !pairedTargets.has(name));
  const matches = rows.filter(row => fold(row.source).includes(fold(search.trim())));
  const pages = Math.max(1, Math.ceil(matches.length / pageSize)), activePage = Math.min(page, pages - 1);
  const visibleRows = matches.slice(activePage * pageSize, (activePage + 1) * pageSize);
  const chosen = rows.filter(row => selected.has(row.source));
  const comparable = chosen.filter(row => row.target), missing = chosen.filter(row => !row.target && row.missing);
  const differences = directory && measured?.revision === revision && measured.scope === scope ? measured.counts : undefined;
  const plan = directory ? preview : undefined;
  const locked = busy || unknown;
  const pairFor = (row: Row): SqliteStructurePair => ({ source: { connectionId: source, table: row.source }, target: { connectionId: target, table: row.target } });

  function clearPlan() {
    const previous = ownedPreview.current;
    ownedPreview.current = undefined; setPreview(undefined); setConfirmation('');
    if (previous) void releasePreview(previous.previewId);
  }
  function choose(next: Set<string>) {
    if (running.current || unknown) return;
    if (next.size > limit) { setError(text.maximum(limit)); return; }
    clearPlan(); setError(''); setReceipt(''); setSelected(next);
  }
  function changeEndpoint(update: () => void) {
    if (running.current || unknown) return;
    clearPlan(); update(); setDirectory(undefined); setMeasured(undefined); setOverrides(new Map()); setSelected(new Set()); setError(''); setReceipt('');
    setPage(0); setEditingPair('');
  }

  /** 仅补建缺表使用批量事务。已配对表的详细比较仍重新读取原生目录。 */
  async function run(kind: 'directory' | 'compare' | 'preview' | 'apply') {
    if (running.current || unknown || !valid || kind !== 'directory' && !directory ||
      kind === 'compare' && !comparable.length || kind === 'preview' && (!missing.length || targetProfile?.sqlite.readOnly) ||
      kind === 'apply' && (!plan || plan !== ownedPreview.current || confirmation !== plan.confirmation)) return;
    const job: Job = { scope, cancelled: false };
    running.current = job; setBusy(true); setError(''); setReceipt('');
    const current = () => live.current && !job.cancelled && scopeRef.current === job.scope;
    const nextTask = () => { if (!current()) throw Error(text.changed); return job.taskId = uid(); };
    const readDirectory = async (): Promise<Directory> => {
      const left = ordinaryTables(source);
      const [sourceTables, targetTables] = await Promise.all([left, source === target ? left : ordinaryTables(target)]);
      return { scope, source: sourceTables, target: targetTables };
    };
    try {
      if (kind === 'directory') {
        clearPlan(); setMeasured(undefined); setDirectory(undefined); setSelected(new Set()); setPage(0); setEditingPair('');
        const result = await readDirectory();
        if (current()) setDirectory(result);
      } else if (kind === 'compare') {
        clearPlan(); setMeasured(undefined);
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
        if (!current()) { await releasePreview(output.previewId); return; }
        ownedPreview.current = output; setPreview(output);
      } else if (plan) {
        if (Date.parse(plan.expiresAt) <= Date.now()) { clearPlan(); throw Error(text.changed); }
        ownedPreview.current = undefined; setPreview(undefined); setConfirmation('');
        try {
          const result = await invoke('sqlite.tableCreate.apply', { previewId: plan.previewId, confirmation, taskId: nextTask() });
          if (!live.current) return;
          setReceipt(result.message); setUnknown(result.outcome === 'unknown');
          if (result.outcome === 'committed' && result.fact.commitAcknowledged) {
            onCreated(result, targetVersion);
            setMeasured(undefined); setDirectory(undefined); setSelected(new Set());
            const refreshed = await readDirectory();
            if (current()) setDirectory(refreshed);
          }
        } finally { await releasePreview(plan.previewId); }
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
      <div className="schema-compare-pair-actions">
        <button disabled={locked || !valid} onClick={() => void run('directory')}>{text.read}</button>
        <Field label={text.search}><input aria-label={text.search} disabled={locked || !directory} value={search} onChange={event => {
          setSearch(event.target.value); setPage(0); setEditingPair('');
        }}/></Field>
        <button disabled={locked || !comparable.length} onClick={() => void run('compare')}>{text.compare}</button>
        <button disabled={locked || !missing.length || targetProfile?.sqlite.readOnly} onClick={() => void run('preview')}>{text.preview}</button>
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
              clearPlan(); setMeasured(undefined); setError(''); setReceipt(''); setOverrides(previous => new Map(previous).set(row.source, choice));
              setEditingPair('');
            }}><option value="">{status}</option>{directory.target.filter(name => source !== target || name !== row.source).map(name =>
              <option key={name} value={name} disabled={name !== row.target && pairedTargets.has(name)}>{name}</option>)}</select>}</td>
            <td>{difference && <><p>{difference.tableChanged ? text.different : text.same}</p><p>{text.counts(difference.columns, difference.indexes, difference.triggers)}</p></>}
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
      {plan && <fieldset disabled={locked}>
        <p>{text.missingHint}</p>
        <ol>{(plan.tables ?? [plan.target.table]).map(name => <li key={name}>{name}</li>)}</ol>
        {plan.warnings.map(warning => <p key={warning}>{warning}</p>)}
        <pre className="pg-create-sql">{plan.sql.join(';\n\n') + ';'}</pre>
        <Field label={text.confirmation}><input aria-label={text.confirmation} value={confirmation} placeholder={plan.confirmation}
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
      <button className="primary" disabled={locked || !plan || confirmation !== plan.confirmation} onClick={() => void run('apply')}>{text.apply}</button>
    </footer>
  </Modal>;
}
