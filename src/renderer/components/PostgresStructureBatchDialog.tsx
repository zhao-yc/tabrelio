import { useEffect, useRef, useState, type ReactNode } from 'react';
import { batchPairLimit, sameCompareScope, type ComparePair } from '../../shared/dataCompareBatch';
import { dataCompareProfileLimits, postgresStructureBatchConfigurationSchema, type DataCompareProfileSummary,
  type PostgresStructureBatchConfiguration } from '../../shared/dataCompareProfiles';
import { postgresStructureBatchCreateLimit, postgresStructureCompareZh, type PostgresStructureBatchPreview, type PostgresStructureBatchPreviewInput,
  type PostgresStructureCompareInput, type PostgresStructureTablePair } from '../../shared/postgresStructureCompare';
import { postgresViewBatchLimits, type PostgresViewStaged } from '../../shared/postgresViewCompare';
import { suggestComparePairs } from '../dataCompareBatch';
import { errorMessage, invoke, uid } from '../lib';
import { postgresStructureBatchZh as text } from '../locales/postgresStructureBatch.zh-CN';
import { schemaCompareBatchProfilesZh as profileText } from '../locales/schemaCompareBatch.zh-CN';
import { NamedProfiles, type NamedProfileChange } from './NamedProfiles';
import { CompareEndpoint } from './ServerDataCompareDialog';
import { PostgresTableTransferBatchDialog } from './PostgresTableTransferBatchDialog';
import { PostgresTableTransferDialog } from './PostgresTableTransferDialog';
import { PostgresViewCompareDialog } from './PostgresViewCompareDialog';
import { ErrorBox, Field, Modal } from './ui';
import { StructureScriptExport } from './StructureScriptExport';

type Sides = Pick<PostgresStructureCompareInput, 'source' | 'target'>;
type Staged = PostgresStructureBatchPreviewInput['tables'][number];
type Catalogue = [string[], string[]];
type Result = { total: number; selectable: number } | { error: string };
type Active = { stopped: boolean; taskIds: Set<string> };
const compareConcurrency = 2;
const emptyPair = { source: '', target: '' };
const scope = ({ connectionId, database }: Sides['source']) => ({ connectionId, database });
const profileScope = { family: 'postgresql', area: 'structure' } as const;
const listProfiles = () => invoke('dataCompareProfiles.list', profileScope);

function mutateProfiles(input: NamedProfileChange<PostgresStructureBatchConfiguration>) {
  if (input.kind === 'delete') return invoke('dataCompareProfiles.mutate', { ...profileScope, ...input });
  const { profile: { name, options: configuration }, ...change } = input;
  return invoke('dataCompareProfiles.mutate', { ...profileScope, ...change, profile: { name, configuration } });
}

function UnpairedTables({ names, label, create, createBatch, disabled }: {
  names: string[]; label: string; create?(name: string): void; createBatch?(): void; disabled?: boolean;
}) {
  if (!names.length) return null;
  return <details>
    <summary>{label}</summary>
    {createBatch && <button type="button" disabled={disabled} onClick={createBatch}>{text.createMissingBatch}</button>}
    <ul>{names.slice(0, 50).map(name => <li key={name}>{name}{create && <>{' '}
      <button type="button" aria-label={text.createMissingFor(name)} disabled={disabled} onClick={() => create(name)}>{text.createMissing}</button>
    </>}</li>)}</ul>
    {names.length > 50 && <p>{text.matchLimit(50)}</p>}
  </details>;
}

/** 多表结果只保存统计。单表详情重新读取完整定义，并继续使用现有的逐表确认和写入流程。 */
export function PostgresStructureBatchDialog({ connections, initial, onClose, onSingle, onDirtyChange, onRefresh, renderPair }: {
  connections: readonly { id: string; name: string }[];
  initial: Sides;
  onClose(): void;
  onSingle(sides: Sides): void;
  onDirtyChange(value: boolean): void;
  onRefresh(id: string): void;
  renderPair(sides: Sides & { tablePairs: PostgresStructureTablePair[] }, back: () => void, invalidate: () => void, stage: (comparison: string, selected: string[]) => void,
    staged?: Staged): ReactNode;
}) {
  const [sides, setSides] = useState(initial);
  const { source, target } = sides;
  const sameScope = sameCompareScope(source, target);
  const hasScopes = !!(source.connectionId && source.database && target.connectionId && target.database);
  const [catalogue, setCatalogue] = useState<Catalogue>();
  const [pairs, setPairs] = useState<ComparePair[]>([]);
  const tablePairs = pairs.map(({ source, target }) => ({ source, target }));
  const [draft, setDraft] = useState(emptyPair);
  const [filter, setFilter] = useState('');
  const [results, setResults] = useState<ReadonlyMap<string, Result>>(() => new Map());
  const [review, setReview] = useState<Sides>();
  const [creation, setCreation] = useState<string>();
  const [batchCreation, setBatchCreation] = useState<string[]>();
  const [viewEditor, setViewEditor] = useState<{ previous?: PostgresViewStaged }>();
  const [stagedViews, setStagedViews] = useState<PostgresViewStaged[]>([]);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [running, setRunning] = useState<'catalogue' | 'compare' | 'preview' | 'apply'>();
  const [stopping, setStopping] = useState(false);
  const [staged, setStaged] = useState<Staged[]>([]);
  const [createTables, setCreateTables] = useState<PostgresStructureTablePair[]>([]);
  const [preview, setPreview] = useState<PostgresStructureBatchPreview>();
  const [confirmation, setConfirmation] = useState('');
  const [unknown, setUnknown] = useState(false);
  const active = useRef<Active | undefined>(undefined);
  const busy = !!running;
  const workCount = staged.length + createTables.length + stagedViews.length;
  const batchReady = workCount >= 2 && workCount <= batchPairLimit;
  const projectedPairs = [...tablePairs, ...createTables];
  const profileOptions = postgresStructureBatchConfigurationSchema.safeParse({ ...profileScope, source: scope(source), target: scope(target), pairs: tablePairs });
  useEffect(() => () => { if (active.current) active.current.stopped = true; }, []);
  useEffect(() => {
    if (!busy) return;
    onDirtyChange(true);
    return () => onDirtyChange(false);
  }, [busy, onDirtyChange]);

  const needle = filter.trim().toLowerCase();
  const matches = (name: string) => name.toLowerCase().includes(needle);
  const [left, right] = catalogue ?? [[], []];
  const usedSource = new Set(pairs.map(pair => pair.source)), usedTarget = new Set(pairs.map(pair => pair.target));
  const [availableSource, availableTarget] = [left.filter(name => !usedSource.has(name) && !createTables.some(pair => pair.source === name)),
    right.filter(name => !usedTarget.has(name) && !createTables.some(pair => pair.target === name))];
  const sources = availableSource.filter(matches), targets = availableTarget.filter(matches);
  const rightNames = new Set(right), leftNames = new Set(left);
  const missingSource = availableSource.filter(name => !rightNames.has(name));
  const onlySource = missingSource.filter(matches), onlyTarget = targets.filter(name => !leftNames.has(name));
  const canAdd = sources.includes(draft.source) && targets.includes(draft.target) && (!sameScope || draft.source !== draft.target);

  function clearPreview() { setPreview(undefined); setConfirmation(''); }
  function invalidate(message: string = text.stale) {
    setStaged([]); setCreateTables([]); setStagedViews([]); setResults(new Map()); clearPreview(); setNotice(message);
  }

  function replaceComparison(next: Sides, directories: Catalogue, nextPairs: ComparePair[], message = '') {
    setSides(next); setCatalogue(directories); setPairs(nextPairs);
    setDraft(emptyPair); setFilter(''); setError(''); setUnknown(false);
    invalidate(message);
  }

  function changeScope(side: keyof Sides, endpoint: Sides['source']) {
    if (active.current) return;
    setSides(previous => ({ ...previous, [side]: endpoint }));
    setCatalogue(undefined); setPairs([]); setDraft(emptyPair); setResults(new Map()); setNotice(''); setError('');
    setStaged([]); setCreateTables([]); setStagedViews([]); clearPreview(); setUnknown(false);
  }

  async function load() {
    if (active.current || !hasScopes) return;
    active.current = { stopped: false, taskIds: new Set() };
    setRunning('catalogue'); setError(''); setNotice('');
    try {
      const left = await invoke('postgres.compareData.catalogue', scope(source));
      const right = sameScope ? left : await invoke('postgres.compareData.catalogue', scope(target));
      const retained = pairs.filter(pair => left.includes(pair.source) && right.includes(pair.target));
      if (!catalogue && !pairs.length && left.includes(source.table) && right.includes(target.table) && (!sameScope || source.table !== target.table))
        retained.push({ source: source.table, target: target.table });
      if (retained.length < pairs.length) setNotice(text.pairRemoved(pairs.length - retained.length));
      setCatalogue([left, right]); setPairs(retained); setDraft(emptyPair); setResults(new Map());
      setStaged([]); setCreateTables([]); clearPreview(); setUnknown(false);
    } catch (reason) { setError(errorMessage(reason)); }
    finally { active.current = undefined; setRunning(undefined); }
  }

  /** 两端表目录和方案修订均有效后才替换当前比较。目录校验失败时保留原清单和预览。 */
  async function applyProfile(selected: DataCompareProfileSummary) {
    if (active.current) return false;
    const work: Active = { stopped: false, taskIds: new Set() };
    active.current = work;
    setRunning('catalogue');
    const request = { ...profileScope, selected };
    try {
      const next = postgresStructureBatchConfigurationSchema.parse(await invoke('dataCompareProfiles.read', request));
      if (work.stopped) return false;
      const left = await invoke('postgres.compareData.catalogue', next.source);
      if (work.stopped) return false;
      const right = sameCompareScope(next.source, next.target) ? left : await invoke('postgres.compareData.catalogue', next.target);
      if (work.stopped) return false;
      const unavailable = next.pairs.find(pair => !left.includes(pair.source) || !right.includes(pair.target));
      if (unavailable) throw Error(text.unavailableProfile(unavailable.source, unavailable.target));
      await invoke('dataCompareProfiles.read', request);
      if (work.stopped) return false;
      replaceComparison({ source: { ...next.source, table: '' }, target: { ...next.target, table: '' } }, [left, right], next.pairs);
      return true;
    } finally { active.current = undefined; setRunning(undefined); }
  }

  /** 比较方向决定写入目标，换向后必须重新比较和确认。 */
  function swap() {
    if (active.current || !catalogue || unknown) return;
    replaceComparison({ source: target, target: source }, [catalogue[1], catalogue[0]],
      pairs.map(pair => ({ source: pair.target, target: pair.source })), text.swapped);
  }

  function rememberCreated(created: readonly PostgresStructureTablePair[], message?: string) {
    // 只将提交回读确认的表补入目录。自动配对用剩余额度，不替换已有配对。
    const paired = created.filter(pair => !usedSource.has(pair.source) && !usedTarget.has(pair.target)).slice(0, batchPairLimit - pairs.length);
    setCatalogue(previous => previous && [previous[0], [...new Set([...previous[1], ...created.map(pair => pair.target)])].sort()]);
    if (paired.length) setPairs([...pairs, ...paired]);
    const name = created[0].target;
    invalidate(message ?? (created.length > 1 ? text.createdBatch(created.length, paired.length) : paired.length ? text.createdAndPaired(name) : text.created(name)));
    onRefresh(target.connectionId);
  }

  function creationUncertain() { invalidate(); setCatalogue(undefined); setUnknown(true); }

  function stageCreations(additions: PostgresStructureTablePair[]) {
    const next = [...createTables, ...additions];
    if (next.length > postgresStructureBatchCreateLimit) return text.creationLimit(postgresStructureBatchCreateLimit);
    if (pairs.length + next.length > batchPairLimit) return text.limit(batchPairLimit);
    const all = [...tablePairs, ...next, ...stagedViews];
    if (additions.some(pair => !missingSource.includes(pair.source) || rightNames.has(pair.target)) ||
        new Set(all.map(pair => pair.source)).size !== all.length || new Set(all.map(pair => pair.target)).size !== all.length)
      return text.creationConflict;
    setCreateTables(next); setResults(new Map()); clearPreview(); setNotice(text.stagedCreation);
    setCreation(undefined); setBatchCreation(undefined);
  }

  function stageView(view: PostgresViewStaged) {
    const next = [...stagedViews.filter(item => item !== viewEditor?.previous), view];
    if (next.length > postgresViewBatchLimits.views) return text.viewLimit(postgresViewBatchLimits.views);
    if (leftNames.has(view.source) || rightNames.has(view.target) || projectedPairs.some(pair => pair.source === view.source || pair.target === view.target) ||
        next.slice(0, -1).some(item => item.source === view.source || item.target === view.target)) return text.viewConflict;
    setStagedViews(next); clearPreview(); setNotice(text.staged); setViewEditor(undefined);
  }

  function append(additions: ComparePair[]) {
    if (active.current) return;
    if (!additions.length) { setNotice(text.noMatches); return; }
    if (pairs.length + createTables.length + additions.length > batchPairLimit) { setNotice(text.limit(batchPairLimit)); return; }
    setPairs([...pairs, ...additions]); setDraft(emptyPair); setResults(new Map()); setNotice(''); clearPreview();
  }

  function remove(pair: ComparePair) {
    if (active.current) return;
    setPairs(pairs.filter(item => item !== pair));
    removeStage(pair.source);
    setResults(new Map());
    setNotice('');
  }

  function removeStage(source: string) {
    setStaged(previous => previous.filter(item => item.source !== source));
    clearPreview();
  }

  function removeCreation(source: string) {
    setCreateTables(previous => previous.filter(pair => pair.source !== source));
    setResults(new Map()); clearPreview(); setNotice('');
  }

  const endpoints = (pair: ComparePair): Sides => ({ source: { ...source, table: pair.source }, target: { ...target, table: pair.target } });

  /** 只读配对可并行，限制连接数量。取消当前文档的在途任务，保留已经完成的统计。 */
  async function compare() {
    if (active.current || !catalogue || !pairs.length) return;
    const work: Active = { stopped: false, taskIds: new Set() };
    active.current = work;
    setRunning('compare'); setResults(new Map()); setNotice(''); setError('');
    clearPreview(); setUnknown(false);
    async function readPair(pair: ComparePair) {
      const taskId = uid();
      work.taskIds.add(taskId);
      let result: Result;
      try {
        const { differences } = await invoke('postgres.structureCompare.read', { ...endpoints(pair), tablePairs: projectedPairs, taskId });
        result = { total: differences.length, selectable: differences.filter(item => !item.blocked).length };
      } catch (reason) {
        result = { error: errorMessage(reason) };
      } finally {
        work.taskIds.delete(taskId);
      }
      if (!work.stopped) setResults(previous => new Map(previous).set(pair.source, result));
    }
    try {
      for (let offset = 0; offset < pairs.length && !work.stopped; offset += compareConcurrency) {
        await Promise.all(pairs.slice(offset, offset + compareConcurrency).map(readPair));
      }
    } finally {
      active.current = undefined; setRunning(undefined); setStopping(false);
      setNotice(work.stopped ? text.stopped : text.finished);
    }
  }

  function stop() {
    const work = active.current;
    if (!work?.taskIds.size || work.stopped) return;
    work.stopped = true; setStopping(true);
    void Promise.all([...work.taskIds].map(taskId => invoke('query.cancel', { taskId })))
      .catch(reason => { if (active.current === work) setError(errorMessage(reason)); });
  }

  async function sync(write: boolean) {
    if (active.current || unknown || !batchReady || write && (!preview || confirmation !== preview.confirmation)) return;
    const taskId = uid(), work: Active = { taskIds: new Set([taskId]), stopped: false };
    const request = { taskId, source: scope(source), target: scope(target), tables: staged,
      tablePairs: tablePairs.length ? tablePairs : undefined, createTables: createTables.length ? createTables : undefined,
      views: stagedViews.length ? stagedViews : undefined };
    active.current = work;
    setRunning(write ? 'apply' : 'preview'); setNotice(''); setError(''); clearPreview();
    try {
      if (!write) {
        const result = await invoke('postgres.structureCompare.batch.preview', request);
        if (!work.stopped) setPreview(result);
      } else {
        const result = await invoke('postgres.structureCompare.batch.apply', { ...request, token: preview!.token, confirmation });
        if (result.outcome === 'committed') {
          if (preview?.createTables?.length) rememberCreated(preview.createTables, result.message);
          else { invalidate(result.message); onRefresh(target.connectionId); }
        } else {
          if (result.outcome === 'unknown') creationUncertain();
          setError(result.message);
        }
      }
    } catch (reason) {
      if (write) creationUncertain();
      setError((write ? text.batchUnconfirmed + ' ' : '') + errorMessage(reason));
    } finally { active.current = undefined; setRunning(undefined); setStopping(false); }
  }

  if (creation) return <PostgresTableTransferDialog connections={connections} onDirtyChange={onDirtyChange}
    fromComparison={{ source: { ...source, table: creation }, target: scope(target), tablePairs, onStage: pair => stageCreations([pair]) }}
    onClose={() => setCreation(undefined)} onCreated={(_connection, table) => rememberCreated([{ source: creation, target: table }])}
    onUncertain={creationUncertain}/>;
  if (batchCreation) return <PostgresTableTransferBatchDialog connections={connections} initial={sides} onDirtyChange={onDirtyChange}
    fromComparison={{ candidates: batchCreation, filter, tablePairs, onUncertain: creationUncertain, onStage: stageCreations }}
    onClose={() => setBatchCreation(undefined)} onCreated={(_connection, created) => rememberCreated(created)}/>;
  if (viewEditor) return <PostgresViewCompareDialog connections={connections} initial={sides} onDirtyChange={onDirtyChange} onRefresh={onRefresh}
    staged={viewEditor.previous} onStage={stageView} onBack={() => setViewEditor(undefined)} onClose={() => setViewEditor(undefined)}/>;
  if (review) return renderPair({ ...review, tablePairs: projectedPairs }, () => setReview(undefined), invalidate, (comparison, selected) => {
    const value = { source: review.source.table, target: review.target.table, comparison, selected };
    setStaged(previous => [...previous.filter(item => item.source !== value.source), value]);
    setNotice(text.staged); setReview(undefined); clearPreview();
  }, staged.find(item => item.source === review.source.table));
  const close = () => { if (!active.current) onClose(); };
  return <Modal title={text.title} wide onClose={close}>
    <div className="modal-content" aria-busy={busy}>
      <p>{text.scope}</p>
      <div className="form-grid">
        <CompareEndpoint label={text.source} connections={connections} disabled={busy} value={source} dialect="postgres" showTable={false}
          change={value => changeScope('source', value)}/>
        <CompareEndpoint label={text.target} connections={connections} disabled={busy} value={target} dialect="postgres" showTable={false}
          change={value => changeScope('target', value)}/>
      </div>
      <button type="button" disabled={busy || !hasScopes} onClick={() => void load()}>{text.load}</button>
      <button type="button" disabled={busy || !catalogue || unknown} onClick={swap}>{text.swap}</button>
      <button type="button" disabled={busy || !hasScopes || unknown} onClick={() => { clearPreview(); setViewEditor({}); }}>{text.addView}</button>
      <NamedProfiles options={catalogue && !unknown ? profileOptions.data : undefined} disabled={busy} limits={dataCompareProfileLimits}
        text={profileText} list={listProfiles} mutate={mutateProfiles} onApply={applyProfile}/>
      {catalogue && <>
        <p>{text.directories(left.length, right.length)} · {text.pairCount(pairs.length, batchPairLimit)}</p>
        <Field label={text.filter}><input disabled={busy} value={filter} onChange={event => { setFilter(event.target.value); setDraft(emptyPair); }}/></Field>
        <UnpairedTables names={onlySource} label={text.sourceOnly(onlySource.length)} disabled={busy || unknown}
          createBatch={missingSource.length > 1 ? () => { if (!active.current && !unknown) { clearPreview(); setBatchCreation(missingSource); } } : undefined}
          create={name => { if (!active.current && !unknown) { clearPreview(); setCreation(name); } }}/>
        <UnpairedTables names={onlyTarget} label={text.targetOnly(onlyTarget.length)}/>
        <fieldset disabled={busy} className="schema-compare-pair-form">
          <div className="form-grid">
            <Field label={text.sourceTable}><select aria-label={text.sourceTable} value={draft.source} onChange={event => setDraft({ ...draft, source: event.target.value })}>
              <option value="">—</option>{sources.map(name => <option key={name}>{name}</option>)}
            </select></Field>
            <Field label={text.targetTable}><select aria-label={text.targetTable} value={draft.target} onChange={event => setDraft({ ...draft, target: event.target.value })}>
              <option value="">—</option>{targets.map(name => <option key={name}>{name}</option>)}
            </select></Field>
          </div>
          <div className="inline-field">
            <button type="button" disabled={!canAdd} onClick={() => append([draft])}>{text.add}</button>
            <button type="button" disabled={sameScope} onClick={() => append(suggestComparePairs(availableSource, availableTarget, true, sameScope)
              .filter(pair => matches(pair.source) && matches(pair.target)))}>{text.pairSame}</button>
          </div>
        </fieldset>
      </>}
      {!!pairs.length && <div className="schema-compare-results"><table>
        <thead><tr><th>{text.sourceTable}</th><th>{text.targetTable}</th><th>{text.summary}</th><th>{postgresStructureCompareZh.operation}</th></tr></thead>
        <tbody>{pairs.map(pair => {
          const result = results.get(pair.source);
          return <tr key={pair.source}><td>{pair.source}</td><td>{pair.target}</td>
            <td>{!result ? text.pending : 'error' in result ? `${text.failed} · ${result.error}`
              : result.total ? text.counts(result.total, result.selectable) : text.same}</td>
            <td><button disabled={!catalogue || busy || unknown} onClick={() => { clearPreview(); setReview(endpoints(pair)); }}>{text.inspect}</button>{' '}
              <button disabled={busy} onClick={() => remove(pair)}>{text.remove}</button></td></tr>;
        })}</tbody>
      </table></div>}
      {workCount > 0 && <fieldset>
        <legend>{text.batchTitle}</legend>
        <ul>{staged.map(table => <li key={table.source}>{table.target} · {text.stagedCount(table.selected.length)}{' '}
          <button disabled={busy} onClick={() => removeStage(table.source)}>{text.removePlan}</button></li>)}
          {createTables.map(table => <li key={table.source}>{table.source} → {table.target} · {text.plannedCreation}{' '}
            <button disabled={busy} onClick={() => removeCreation(table.source)}>{text.removePlan}</button></li>)}
          {stagedViews.map(view => <li key={view.source}>{view.source} → {view.target} · {view.create ? text.plannedView : text.alterView}{' '}
            <button disabled={busy || unknown} onClick={() => { clearPreview(); setViewEditor({ previous: view }); }}>{text.reviewView}</button>{' '}
            <button disabled={busy} onClick={() => { setStagedViews(previous => previous.filter(item => item !== view)); clearPreview(); }}>{text.removePlan}</button>
          </li>)}
        </ul>
        {workCount < 2 && <p>{text.batchMinimum}</p>}
        {workCount > batchPairLimit && <p>{text.objectLimit(batchPairLimit)}</p>}
        <button disabled={busy || unknown || !batchReady} onClick={() => void sync(false)}>{text.batchPlan}</button>
      </fieldset>}
      {preview && <fieldset>
        <legend>{text.batchSql}</legend>
        <p>{connections.find(item => item.id === target.connectionId)?.name ?? target.connectionId} / <strong>{preview.confirmation}</strong></p>
        <p>{text.batchRisk}</p>
        {preview.createTables?.map(table => <p key={table.source}>{table.target} · {text.plannedCreation}</p>)}
        {preview.views?.map(view => <div key={view.source}>
          <p>{view.target} · {view.create ? text.plannedView : text.alterView}</p>
          {view.mappedRelations.length > 0 && <ul aria-label={text.viewDependencies}>
            {view.mappedRelations.map(pair => <li key={pair.source}>{pair.source} → {pair.target}</li>)}
          </ul>}
        </div>)}
        {preview.tables.map(table => <div key={table.target}>
          {!!table.checkedColumns.length && <p>{table.target} · {postgresStructureCompareZh.checkedColumns} · {table.checkedColumns.join('、')}</p>}
          {table.generationEdits.map(edit => <p key={edit.name}>{table.target}.{edit.name} · {postgresStructureCompareZh.generationEffects[edit.effect]}</p>)}
          {table.columnDrops.map(drop => <p key={drop.name}>{table.target}.{drop.name} · {postgresStructureCompareZh.dropStoredValues}
            {drop.implicit.length ? ' · ' + drop.implicit.join('、') : ''}</p>)}
        </div>)}
        <pre className="pg-create-sql">{preview.statements.map(item => item.sql).join(';\n\n') + ';'}</pre>
        <StructureScriptExport key={preview.token} disabled={busy || unknown}
          save={() => invoke('postgres.structureCompare.exportSql', { token: preview.token })}/>
        <Field label={text.batchConfirm}><input aria-label={text.batchConfirm} value={confirmation} disabled={busy}
          onChange={event => setConfirmation(event.target.value)}/></Field>
        <button className="primary" disabled={busy || unknown || confirmation !== preview.confirmation} onClick={() => void sync(true)}>{text.batchApply}</button>
      </fieldset>}
      <p role="status">{stopping ? text.stopping : running === 'compare' ? text.progress(results.size, pairs.length)
        : running === 'catalogue' ? text.loading : running === 'preview' ? text.planning : running === 'apply' ? text.batchLoading : notice}</p>
      <ErrorBox message={error}/>
    </div>
    <footer className="modal-footer">
      <button disabled={busy} onClick={close}>{postgresStructureCompareZh.close}</button>
      <button disabled={busy} onClick={() => onSingle(sides)}>{text.single}</button>
      {busy && running !== 'catalogue' && <button disabled={stopping} onClick={stop}>{running === 'compare' ? text.stop : postgresStructureCompareZh.cancel}</button>}
      <button className="primary" disabled={busy || !catalogue || !pairs.length} onClick={() => void compare()}>{text.run}</button>
    </footer>
  </Modal>;
}
