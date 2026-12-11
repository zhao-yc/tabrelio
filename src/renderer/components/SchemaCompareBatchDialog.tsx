import { useEffect, useRef, useState, type ReactNode } from 'react';
import { batchPairLimit, sameCompareScope, type ComparePair } from '../../shared/dataCompareBatch';
import { dataCompareProfileLimits, schemaCompareBatchConfigurationSchema, type DataCompareProfileSummary, type SchemaCompareBatchConfiguration } from '../../shared/dataCompareProfiles';
import { schemaCompareBatchApplySchema, schemaCompareLimits, schemaCompareScopeSchema, type SchemaCompareBatchApplyResult, type SchemaCompareBatchPlan, type SchemaCompareCatalogueObject, type SchemaCompareResult, type SchemaCompareScope, type SchemaCompareTarget } from '../../shared/schemaCompare';
import { mysqlDataTransferPreviewSchema, type MysqlDataTransferStructureSelection } from '../../shared/mysqlDataTransfer';
import { mysqlDataTransferZh } from '../locales/mysqlDataTransfer.zh-CN';
import { suggestComparePairs } from '../dataCompareBatch';
import { errorMessage, invoke } from '../lib';
import { schemaCompareZh as singleText } from '../locales/schemaCompare.zh-CN';
import { mysqlSchemaCompareBatchProfilesZh as profileText, schemaCompareBatchZh as text } from '../locales/schemaCompareBatch.zh-CN';
import type { SchemaCompareServices, SchemaCompareSides, SchemaCompareStagedPlan } from './SchemaCompareDialog';
import { SchemaCompareEndpoint } from './SchemaCompareEndpoint';
import { SchemaCompareCatalogueDifferences } from './SchemaCompareCatalogueDifferences';
import { NamedProfiles, type NamedProfileChange } from './NamedProfiles';
import { ErrorBox, Field, Modal } from './ui';
import { StructureScriptExport } from './StructureScriptExport';
import type { StructureScriptExportResult } from '../../shared/structureScriptExport';

type Catalogue = [SchemaCompareCatalogueObject[], SchemaCompareCatalogueObject[]];
type Result = { counts: SchemaCompareResult['counts'] } | { error: string } | { stale: true };
type BatchPreview = { ordered: SchemaCompareStagedPlan[]; dependencies: SchemaCompareBatchPlan['dependencies'] };
type Work = { stopped: boolean; taskId?: string; cancellation?: Promise<void>; cancelError?: string };
const emptyPair: ComparePair = { source: '', target: '' };
const profileScope = { family: 'mysql', area: 'structure' } as const;
const listProfiles = () => invoke('dataCompareProfiles.list', profileScope);

function mutateProfiles(input: NamedProfileChange<SchemaCompareBatchConfiguration>) {
  if (input.kind === 'delete') return invoke('dataCompareProfiles.mutate', { ...profileScope, ...input });
  const { profile: { name, options: configuration }, ...change } = input;
  return invoke('dataCompareProfiles.mutate', { ...profileScope, ...change, profile: { name, configuration } });
}

const innoDBNames = (objects: SchemaCompareCatalogueObject[]) => objects.filter(object => object.innoDB).map(object => object.name);
const viewNames = (objects: SchemaCompareCatalogueObject[]) => new Set(objects.filter(object => object.view).map(object => object.name));
function unavailableViewPair(pairs: readonly ComparePair[], [left, right]: Catalogue) {
  const sources = viewNames(left), targets = viewNames(right);
  return pairs.find(pair => !sources.has(pair.source) || !targets.has(pair.target));
}

/** 停止只取消在途的比较；已经返回的快照仍由批次负责释放。 */
function stopBatch(work: Work, cancel: SchemaCompareServices['cancel']): void {
  if (work.stopped) return;
  work.stopped = true;
  const taskId = work.taskId;
  if (taskId) work.cancellation = Promise.resolve().then(() => cancel(taskId)).then(() => undefined, reason => {
    work.cancelError = errorMessage(reason);
  });
}

export function SchemaCompareBatchDialog({ connections, services, initial, onClose, onSingle, onRefresh, renderPair, renderCreate }: {
  connections: readonly { id: string; name: string; database?: string }[];
  services: SchemaCompareServices;
  initial: SchemaCompareSides;
  onClose(): void;
  onSingle(sides: SchemaCompareSides): void;
  onRefresh?(connectionId: string): void;
  renderPair(sides: SchemaCompareSides, back: () => void, invalidate: () => void, stage?: (plan: SchemaCompareStagedPlan) => boolean): ReactNode;
  renderCreate(selection: MysqlDataTransferStructureSelection, back: () => void, invalidate: () => void): ReactNode;
}) {
  const [{ source, target }, setSides] = useState(initial);
  const [catalogue, setCatalogue] = useState<Catalogue>();
  const [catalogueRevision, setCatalogueRevision] = useState(0);
  const [loading, setLoading] = useState(false);
  const [pairs, setPairs] = useState<ComparePair[]>([]);
  const [viewPairs, setViewPairs] = useState<ComparePair[]>([]);
  const [draft, setDraft] = useState(emptyPair);
  const [filter, setFilter] = useState('');
  const [results, setResults] = useState(new Map<ComparePair, Result>());
  const [running, setRunning] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [inspection, setInspection] = useState<ComparePair>();
  const [creation, setCreation] = useState<MysqlDataTransferStructureSelection>();
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [staged, setStaged] = useState<SchemaCompareStagedPlan[]>([]);
  const [applying, setApplying] = useState(false);
  const [planning, setPlanning] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [batchPreview, setBatchPreview] = useState<BatchPreview>();
  const [confirmation, setConfirmation] = useState('');
  const [acknowledge, setAcknowledge] = useState(false);
  const [receipt, setReceipt] = useState<SchemaCompareBatchApplyResult>();
  const alive = useRef(true);
  const active = useRef<Work | null>(null);
  const directoryOwner = useRef<object | null>(null);
  const stagedRef = useRef<SchemaCompareStagedPlan[]>([]);
  const approvedBatch = useRef<BatchPreview | undefined>(undefined);
  const writeOwner = useRef<object | null>(null);
  const sourceScope = schemaCompareScopeSchema.safeParse({ connectionId: source.connectionId, database: source.database });
  const targetScope = schemaCompareScopeSchema.safeParse({ connectionId: target.connectionId, database: target.database });
  const sameScope = sameCompareScope(source, target);
  const busy = loading || running || applying || planning || exporting;
  const profileOptions = schemaCompareBatchConfigurationSchema.safeParse({ ...profileScope,
    source: sourceScope.data, target: targetScope.data, pairs, ...(viewPairs.length ? { viewPairs } : {}) });
  const missingView = catalogue && viewPairs.length ? unavailableViewPair(viewPairs, catalogue) : undefined;
  const readNames = services.catalogue;
  const readCatalogue = services.objectCatalogue ?? (readNames && (async (scope: SchemaCompareScope) =>
    [...new Set(await readNames(scope))].map(name => ({ name, innoDB: true }))));

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      directoryOwner.current = null;
      if (active.current) stopBatch(active.current, services.cancel);
      for (const item of stagedRef.current) void services.release(item.snapshotId).catch(() => undefined);
      stagedRef.current = [];
    };
  }, [services]);

  function resetCatalogue() {
    // 载入另一份目录时清除目录面板的临时勾选与筛选，避免沿用旧对象。
    setCatalogueRevision(previous => previous + 1);
    setCatalogue(undefined); setPairs([]); setViewPairs([]); setResults(new Map()); setDraft(emptyPair); setFilter(''); setNotice(''); setError('');
    setReceipt(undefined); discardStages();
  }

  function changeScope(side: keyof SchemaCompareSides, value: SchemaCompareTarget) {
    if (active.current || directoryOwner.current || writeOwner.current) return;
    resetCatalogue();
    setSides(previous => ({ ...previous, [side]: value }));
  }

  async function load() {
    if (!readCatalogue || active.current || directoryOwner.current || writeOwner.current || !sourceScope.success || !targetScope.success) return;
    const owner = {};
    directoryOwner.current = owner;
    setLoading(true); setCatalogue(undefined); setDraft(emptyPair); setResults(new Map()); setNotice(''); setError(''); discardStages();
    try {
      const left = await readCatalogue(sourceScope.data);
      if (directoryOwner.current !== owner) return;
      const right = sameScope ? left : await readCatalogue(targetScope.data);
      if (directoryOwner.current === owner) {
        const leftNames = new Set(innoDBNames(left)), rightNames = new Set(innoDBNames(right));
        const leftViews = viewNames(left), rightViews = viewNames(right);
        setPairs(previous => previous.filter(pair => leftNames.has(pair.source) && rightNames.has(pair.target)));
        setViewPairs(previous => previous.filter(pair => leftViews.has(pair.source)).map(pair => ({ ...pair,
          target: pair.target || (rightViews.has(pair.source) ? pair.source : '') })));
        setCatalogue([left, right]);
      }
    } catch (reason) {
      if (directoryOwner.current === owner) setError(errorMessage(reason));
    } finally {
      if (directoryOwner.current === owner) { directoryOwner.current = null; setLoading(false); }
    }
  }

  /** 读取方案和两侧目录期间占用同一目录操作。失败保留原配置及当前同步清单。 */
  async function applyProfile(selected: DataCompareProfileSummary): Promise<boolean> {
    if (!readCatalogue || active.current || directoryOwner.current || writeOwner.current) return false;
    const owner = {};
    directoryOwner.current = owner;
    setLoading(true);
    try {
      const request = { ...profileScope, selected };
      const next = schemaCompareBatchConfigurationSchema.parse(await invoke('dataCompareProfiles.read', request));
      if (directoryOwner.current !== owner) return false;
      const left = await readCatalogue(next.source);
      if (directoryOwner.current !== owner) return false;
      const right = sameCompareScope(next.source, next.target) ? left : await readCatalogue(next.target);
      if (directoryOwner.current !== owner) return false;
      const leftNames = new Set(innoDBNames(left)), rightNames = new Set(innoDBNames(right));
      const unavailable = next.pairs.find(pair => !leftNames.has(pair.source) || !rightNames.has(pair.target));
      if (unavailable) throw Error(text.unavailableProfile(unavailable.source, unavailable.target));
      const missingView = next.viewPairs && unavailableViewPair(next.viewPairs, [left, right]);
      if (missingView) throw Error(text.unavailableProfileView(missingView.source, missingView.target));
      // 目录读取期间方案或连接可能已被修改。替换当前清单前再次核对所选修订和连接绑定。
      await invoke('dataCompareProfiles.read', request);
      if (directoryOwner.current !== owner) return false;
      resetCatalogue();
      setSides({ source: { ...next.source, table: '' }, target: { ...next.target, table: '' } });
      setCatalogue([left, right]); setPairs(next.pairs); setViewPairs(next.viewPairs ?? []);
      return true;
    } finally {
      if (directoryOwner.current === owner) { directoryOwner.current = null; setLoading(false); }
    }
  }

  /** 换向保留配对顺序，旧方向的结果和写入预览全部失效。 */
  function swap() {
    if (!catalogue || active.current || directoryOwner.current || writeOwner.current) return;
    if (viewPairs.length && (!profileOptions.success || missingView)) {
      setError(text.unpairedViewsSwap); return;
    }
    resetCatalogue();
    setSides({ source: target, target: source });
    setCatalogue([catalogue[1], catalogue[0]]);
    setPairs(pairs.map(pair => ({ source: pair.target, target: pair.source })));
    setViewPairs(viewPairs.map(pair => ({ source: pair.target, target: pair.source })));
    setNotice(text.swapped);
  }

  const query = filter.trim().toLocaleLowerCase();
  const sourceNames = catalogue ? innoDBNames(catalogue[0]) : [];
  const targetNames = catalogue ? innoDBNames(catalogue[1]) : [];
  const usedSource = new Set(pairs.map(pair => pair.source));
  const usedTarget = new Set(pairs.map(pair => pair.target));
  const sources = sourceNames.filter(name => !usedSource.has(name) && name.toLocaleLowerCase().includes(query));
  const targets = targetNames.filter(name => !usedTarget.has(name) && name.toLocaleLowerCase().includes(query));
  const canAdd = sources.includes(draft.source) && targets.includes(draft.target) && (!sameScope || draft.source !== draft.target);
  const endpoints = (pair: ComparePair): SchemaCompareSides => ({ source: { ...source, table: pair.source }, target: { ...target, table: pair.target } });

  function append(additions: ComparePair[]) {
    if (active.current || directoryOwner.current || writeOwner.current) return;
    if (!additions.length) { setNotice(text.noMatches); return; }
    if (pairs.length + additions.length > batchPairLimit) { setNotice(text.limit(batchPairLimit)); return; }
    setPairs([...pairs, ...additions]); setDraft(emptyPair); setNotice('');
  }

  /** 串行复用正式比较。每对只保留计数，在派发下一对前释放原始快照。 */
  async function run() {
    if (active.current || directoryOwner.current || writeOwner.current || !catalogue || !pairs.length || stagedRef.current.length >= schemaCompareLimits.snapshots) return;
    const work: Work = { stopped: false };
    active.current = work;
    let cleanupError = '';
    setRunning(true); setStopping(false); setResults(new Map()); setError(''); setNotice('');
    try {
      for (const pair of pairs) {
        if (work.stopped) break;
        let outcome: Result;
        let report: SchemaCompareResult | undefined;
        const taskId = crypto.randomUUID();
        work.taskId = taskId;
        try {
          report = await services.compare({ ...endpoints(pair), taskId });
          outcome = { counts: report.counts };
        } catch (reason) { outcome = { error: errorMessage(reason) }; }
        finally { work.taskId = undefined; }
        if (report) {
          try { await services.release(report.snapshotId); }
          catch (reason) {
            cleanupError = text.cleanupFailed + ' ' + errorMessage(reason);
            break;
          }
        }
        if (!work.stopped && alive.current) setResults(previous => new Map(previous).set(pair, outcome));
      }
      await work.cancellation;
      if (alive.current) {
        const failure = cleanupError || work.cancelError;
        if (failure) setError(failure);
        else setNotice(work.stopped ? text.stopped : text.finished);
      }
    } finally {
      active.current = null;
      if (alive.current) { setRunning(false); setStopping(false); }
    }
  }

  function stop() {
    if (!active.current || active.current.stopped) return;
    setStopping(true);
    stopBatch(active.current, services.cancel);
  }

  function remove(pair: ComparePair) {
    if (active.current || directoryOwner.current || writeOwner.current) return;
    discardStages(item => item.target.table === pair.target);
    setPairs(previous => previous.filter(item => item !== pair));
    setResults(previous => { const next = new Map(previous); next.delete(pair); return next; });
    setNotice('');
  }

  function summarize(result: Result | undefined): ReactNode {
    if (!result) return text.pending;
    if ('stale' in result) return text.stale;
    if ('error' in result) return <>{text.failed} · {result.error}</>;
    const { added, removed, changed, unknown } = result.counts;
    return added || removed || changed || unknown ? text.summaryCounts(added, removed, changed, unknown) : text.same;
  }

  /** 目录配对随候选对象一并交给引擎，预览时重新核对具体目标视图及其依赖。 */
  function openObjectTransfer(tables: string[], views: string[], viewPairs?: readonly ComparePair[]) {
    if (active.current || directoryOwner.current || writeOwner.current || !catalogue || !sourceScope.success || !targetScope.success) return;
    const tableNames = viewPairs?.filter(pair => pair.source !== pair.target);
    const parsed = mysqlDataTransferPreviewSchema.safeParse({
      source: sourceScope.data, target: targetScope.data, tables, ...(views.length ? { views } : {}),
      ...(tableNames?.length ? { tableNames } : {}), content: viewPairs ? 'syncViews' : 'schema', taskId: crypto.randomUUID(),
    });
    if (!parsed.success) { setError(mysqlDataTransferZh.invalid); return; }
    setCreation({ source: parsed.data.source, target: parsed.data.target, tables: parsed.data.tables, views: parsed.data.views,
      ...(parsed.data.tableNames ? { tableNames: parsed.data.tableNames } : {}), ...(viewPairs ? { synchronizeViews: true as const } : {}) });
  }

  function updateStages(items: SchemaCompareStagedPlan[]) {
    stagedRef.current = items; setStaged(items); setConfirmation(''); setAcknowledge(false);
    approvedBatch.current = undefined; setBatchPreview(undefined);
  }

  function discardStages(remove = (_item: SchemaCompareStagedPlan) => true) {
    const retained: SchemaCompareStagedPlan[] = [];
    for (const item of stagedRef.current) {
      if (remove(item)) void services.release(item.snapshotId).catch(() => undefined);
      else retained.push(item);
    }
    updateStages(retained);
  }

  /** 快照与已选择的表对绑定，暂存后不能继续在单表窗口改同一份计划。 */
  function stage(pair: ComparePair, plan: SchemaCompareStagedPlan): boolean {
    const expected = endpoints(pair).target;
    const plans = stagedRef.current;
    if (!alive.current || writeOwner.current || plans.length >= schemaCompareLimits.snapshots ||
        plans.some(item => item.target.table.toLowerCase() === expected.table.toLowerCase()) ||
        plan.target.connectionId !== expected.connectionId || plan.target.database !== expected.database || plan.target.table !== expected.table) return false;
    updateStages([...plans, plan]);
    setError(''); setReceipt(undefined);
    return true;
  }

  /** 按引擎返回的顺序展示同一批令牌；任何暂存变更都撤销此前确认。 */
  async function previewBatch() {
    const plan = services.planBatch, staged = stagedRef.current;
    if (!plan || writeOwner.current || active.current || directoryOwner.current || !targetScope.success || staged.length < 2) return;
    approvedBatch.current = undefined; setBatchPreview(undefined); setConfirmation(''); setAcknowledge(false);
    writeOwner.current = {}; setPlanning(true); setError('');
    try {
      const response = await plan({ target: targetScope.data, plans: staged.map(({ snapshotId, previewId }) => ({ snapshotId, previewId })) });
      if (!alive.current || stagedRef.current !== staged) return;
      const ordered = response.plans.map(({ snapshotId, previewId }) => staged.find(item => item.snapshotId === snapshotId && item.previewId === previewId));
      if (ordered.length !== staged.length || new Set(ordered).size !== staged.length || ordered.some(item => !item)) throw Error(text.batchOrderMismatch);
      const preview = { ordered: ordered.filter(item => item !== undefined), dependencies: response.dependencies };
      approvedBatch.current = preview; setBatchPreview(preview);
    } catch (reason) {
      if (alive.current) setError(errorMessage(reason));
    } finally {
      writeOwner.current = null;
      if (alive.current) setPlanning(false);
    }
  }

  async function synchronizeBatch() {
    const apply = services.applyBatch, ready = approvedBatch.current;
    if (!apply || !ready || ready !== batchPreview || active.current || directoryOwner.current || writeOwner.current || !targetScope.success) return;
    const plans = ready.ordered;
    const parsed = schemaCompareBatchApplySchema.safeParse({ taskId: crypto.randomUUID(), target: targetScope.data, confirmation, acknowledge,
      plans: plans.map(({ snapshotId, previewId }) => ({ snapshotId, previewId })) });
    if (!parsed.success) return;
    if (plans.some(plan => Date.parse(plan.expiresAt) <= Date.now())) { setError(text.batchExpired); return; }
    writeOwner.current = {};
    updateStages([]); setApplying(true); setError(''); setNotice(''); setReceipt(undefined);
    const affected = new Set(plans.map(plan => plan.target.table));
    try {
      const result = await apply(parsed.data);
      if (alive.current) setReceipt(result);
    } catch (reason) {
      if (alive.current) setError(text.batchUnconfirmed + ' ' + errorMessage(reason));
    } finally {
      await Promise.allSettled(plans.map(item => services.release(item.snapshotId)));
      writeOwner.current = null;
      if (alive.current) {
        setResults(previous => new Map([...previous, ...pairs.filter(pair => affected.has(pair.target)).map(pair => [pair, { stale: true }] as const)]));
        setApplying(false);
        onRefresh?.(target.connectionId);
      }
    }
  }

  /** 文件选择期间固定已排序批次，沿用批次的交互锁。 */
  async function exportBatchScript(): Promise<StructureScriptExportResult> {
    const save = services.exportSql, ready = approvedBatch.current;
    if (!save || !ready || ready !== batchPreview || active.current || directoryOwner.current || writeOwner.current || !targetScope.success)
      return { status: 'cancelled' };
    writeOwner.current = {};
    setExporting(true);
    try {
      const plans = ready.ordered.map(({ snapshotId, previewId }) => ({ snapshotId, previewId }));
      return await save({ target: targetScope.data, plans });
    } finally {
      writeOwner.current = null;
      if (alive.current) setExporting(false);
    }
  }

  if (creation) return renderCreate(creation, () => setCreation(undefined), () => {
    setCatalogue(undefined); setResults(new Map()); setDraft(emptyPair);
    discardStages(); setNotice(text.reloadAfterCreate);
  });

  if (inspection) return renderPair(endpoints(inspection), () => setInspection(undefined), () => {
    setResults(previous => new Map(previous).set(inspection, { stale: true }));
  }, services.planBatch && services.applyBatch ? plan => stage(inspection, plan) : undefined);

  const close = () => { if (!active.current && !directoryOwner.current && !writeOwner.current) onClose(); };
  return <Modal title={text.title} wide onClose={close}>
    <div className="modal-content schema-compare-content">
      <p>{text.scope}</p>
      <div className="schema-compare-endpoints">
        <SchemaCompareEndpoint label={text.source} connections={connections} value={source} disabled={busy} databaseOnly catalogue={services.catalogue} onChange={value => changeScope('source', value)}/>
        <SchemaCompareEndpoint label={text.target} connections={connections} value={target} disabled={busy} databaseOnly catalogue={services.catalogue} onChange={value => changeScope('target', value)}/>
      </div>
      <button onClick={() => void load()} disabled={busy || !sourceScope.success || !targetScope.success}>{loading ? text.loading : text.load}</button>
      <button onClick={swap} disabled={busy || !catalogue}>{text.swap}</button>
      <NamedProfiles options={catalogue && !missingView ? profileOptions.data : undefined} disabled={busy} limits={dataCompareProfileLimits}
        text={profileText} list={listProfiles} mutate={mutateProfiles} onApply={applyProfile}/>
      <ErrorBox message={error}/>
      {catalogue && <>
        <p>{text.directories(sourceNames.length, targetNames.length)} {text.pairCount(pairs.length, batchPairLimit)}</p>
        {services.objectCatalogue && <SchemaCompareCatalogueDifferences key={catalogueRevision} catalogue={catalogue} pairs={pairs} viewPairs={viewPairs} onViewPairsChange={setViewPairs} disabled={busy}
          create={openObjectTransfer} compareViews={pairs => openObjectTransfer([], pairs.map(pair => pair.source), pairs)}/>}
        <fieldset className="schema-compare-pair-form" disabled={busy}>
          <Field label={text.filter}><input type="search" aria-label={text.filter} value={filter} onChange={event => { setFilter(event.target.value); setDraft(emptyPair); setNotice(''); }}/></Field>
          <button type="button" onClick={() => append(suggestComparePairs(sources, targets, false, sameScope))}>{text.pairSame}</button>
          <Field label={text.sourceTable}><select aria-label={text.sourceTable} value={draft.source} onChange={event => setDraft({ ...draft, source: event.target.value })}>
            <option value="">—</option>{sources.map(name => <option key={name} value={name}>{name}</option>)}
          </select></Field>
          <Field label={text.targetTable}><select aria-label={text.targetTable} value={draft.target} onChange={event => setDraft({ ...draft, target: event.target.value })}>
            <option value="">—</option>{targets.map(name => <option key={name} value={name}>{name}</option>)}
          </select></Field>
          <button type="button" disabled={!canAdd} onClick={() => { if (canAdd) append([draft]); }}>{text.add}</button>
        </fieldset>
      </>}
      <div role="status">{applying ? text.batchLoading : stopping ? text.stopping : running ? text.progress(results.size, pairs.length) : notice}</div>
      {!!pairs.length && <div className="schema-compare-results">
        <table aria-label={text.title}>
          <thead><tr><th>{singleText.source}</th><th>{singleText.target}</th><th>{text.summary}</th><th></th></tr></thead>
          <tbody>{pairs.map(pair => <tr key={pair.source}>
            <td>{pair.source}</td><td>{pair.target}</td><td>{staged.some(item => item.target.table === pair.target) ? text.staged : summarize(results.get(pair))}</td>
            <td><div className="schema-compare-pair-actions">
              <button disabled={busy || !catalogue || staged.length >= schemaCompareLimits.snapshots || staged.some(item => item.target.table === pair.target)}
                onClick={() => { if (!active.current && !directoryOwner.current && !writeOwner.current && catalogue) setInspection(pair); }}>{text.inspect}</button>
              <button disabled={busy} onClick={() => remove(pair)}>{text.remove}</button>
            </div></td>
          </tr>)}</tbody>
        </table>
      </div>}
      {!!staged.length && <fieldset className="schema-compare-preview" disabled={busy}>
        <legend>{text.batchTitle}</legend>
        <p>{text.batchReady(target.database)} {staged.length === 1 ? text.batchMinimum : text.batchLimit(schemaCompareLimits.snapshots)}</p>
        {!!batchPreview?.dependencies.length && <ul>{batchPreview.dependencies.map(item => <li key={item.foreignKey}>
          {text.dependency(item.parentTable, item.table, item.foreignKey)}
        </li>)}</ul>}
        <ol>{(batchPreview?.ordered ?? staged).map(item => <li key={item.snapshotId}>
          <details open><summary>{item.target.database}.{item.target.table}</summary><pre>{item.sql}</pre></details>
          {item.warnings.map(warning => <p key={warning} className="warning-text">{warning}</p>)}
          <button onClick={() => discardStages(plan => plan === item)}>{text.removePlan}</button>
        </li>)}</ol>
        <button disabled={staged.length < 2 || busy} onClick={() => void previewBatch()}>{planning ? text.planning : text.batchPlan}</button>
        {batchPreview && <>
          {services.exportSql && targetScope.success && <StructureScriptExport
            key={batchPreview.ordered.map(item => item.previewId).join(':')} disabled={busy}
            save={exportBatchScript}/>}
          <Field label={text.batchConfirm}><input type="text" aria-label={text.batchConfirm} value={confirmation} onChange={event => setConfirmation(event.target.value)}/></Field>
          <label><input type="checkbox" aria-label={text.batchRisk} checked={acknowledge} onChange={event => setAcknowledge(event.target.checked)}/> {text.batchRisk}</label>
          <button className="primary" disabled={!acknowledge || confirmation !== target.database} onClick={() => void synchronizeBatch()}>{text.batchApply}</button>
        </>}
      </fieldset>}
      {receipt && <section aria-label={text.batchReceipt} role="region">
        <p>{receipt.status === 'verified' ? text.batchDone : text.batchIncomplete}</p>
        {receipt.message && <p>{receipt.message}</p>}
        <ul>{receipt.tables.map(item => <li key={item.target.table}>{item.target.database}.{item.target.table} · {text[item.status]}{item.message && ' · ' + item.message}</li>)}</ul>
      </section>}
    </div>
    <footer className="modal-footer">
      <button className="primary" disabled={busy || !catalogue || !pairs.length || staged.length >= schemaCompareLimits.snapshots} onClick={() => void run()}>{text.run}</button>
      <button disabled={!running || stopping} onClick={stop}>{text.stop}</button>
      <span className="grow"/>
      <button disabled={busy} onClick={() => { if (!active.current && !directoryOwner.current && !writeOwner.current) onSingle({ source, target }); }}>{text.single}</button>
      <button disabled={busy} onClick={close}>{singleText.close}</button>
    </footer>
  </Modal>;
}
