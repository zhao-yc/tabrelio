import { useEffect, useRef, useState, type ReactNode } from 'react';
import { batchPairLimit, sameCompareScope, type ComparePair } from '../../shared/dataCompareBatch';
import { dataCompareProfileLimits, schemaCompareBatchConfigurationSchema, type DataCompareProfileSummary, type SchemaCompareBatchConfiguration, type SchemaCompareCreation,
  type SchemaCompareSavedColumnPair } from '../../shared/dataCompareProfiles';
import { schemaCompareBatchApplySchema, schemaCompareLimits, schemaCompareScopeSchema, unavailableSchemaCompareColumnPair, type SchemaCompareBatchApplyResult, type SchemaCompareBatchPlan, type SchemaCompareCatalogueObject, type SchemaCompareCategory, type SchemaCompareColumnPair, type SchemaCompareRenameSelection, type SchemaCompareResult, type SchemaCompareScope, type SchemaCompareTablePair, type SchemaCompareTarget } from '../../shared/schemaCompare';
import { mysqlDataTransferLimits, mysqlDataTransferPreviewSchema, type MysqlDataTransferResult, type MysqlDataTransferStructureSelection } from '../../shared/mysqlDataTransfer';
import { mysqlDataTransferZh } from '../locales/mysqlDataTransfer.zh-CN';
import { suggestComparePairs } from '../dataCompareBatch';
import { TablePairPicker } from './TablePairPicker';
import { errorMessage, invoke } from '../lib';
import { collectMysqlStructureDependencies, mysqlStructureTriggerBindings } from '../mysqlStructureDependencies';
import { schemaCompareZh as singleText } from '../locales/schemaCompare.zh-CN';
import { mysqlSchemaCompareBatchProfilesZh as profileText, schemaCompareBatchZh as text } from '../locales/schemaCompareBatch.zh-CN';
import { applySchemaCompareResultsSelection, changeSchemaCompareCollation, changeSchemaCompareColumnPairs, isSchemaCompareSelectable, matchesSchemaCompareScope,
  restoreSchemaCompareColumnPairs, saveSchemaCompareColumnPairs, schemaComparePreviewInput, schemaCompareResultsId, synchronizationWarnings,
  type SchemaCompareCollationChange, type SchemaCompareNameScope, type SchemaCompareResultsSelection, type SchemaCompareSelection } from '../schemaCompareResults';
import type { SchemaCompareServices, SchemaCompareSides, SchemaCompareStagedPlan } from './SchemaCompareDialog';
import { SchemaCompareEndpoint } from './SchemaCompareEndpoint';
import { mysqlStructureCreationIssue, SchemaCompareCatalogueDifferences } from './SchemaCompareCatalogueDifferences';
import { SchemaCompareCollationFields, SchemaCompareColumnPairFields, SchemaCompareResults } from './SchemaCompareResults';
import type { NamedProfileChange } from './NamedProfiles';
import { CompareNamedProfiles } from './CompareNamedProfiles';
import { ErrorBox, Field, Modal } from './ui';
import { StructureScriptExport } from './StructureScriptExport';
import { StructureCompareReportExport } from './StructureCompareReportExport';
import { useStructureBrowser } from './StructureReportBrowser';
import { useStructureBatchRenames } from './StructureBatchRenames';
import { useComparedRenames } from './ComparedStructure';
import { batchRenamesZh as renameText } from '../locales/structureBatchRenames.zh-CN';
import { useStructureFilePairs } from './StructureFilePairs';
import { useStructureRecheck } from './StructureRecheck';
import { bindStructureSelection } from '../structureReportSelection';
import { structureBrowserZh as browserText } from '../locales/structureReportBrowser.zh-CN';
import { captureMysqlStructureReport, captureStructureCompareBatch, structureReportEndpoint } from '../structureCompareReport';
import type { StructureScriptExportResult } from '../../shared/structureScriptExport';
import { structureDifferenceSearchZh as searchText } from '../locales/structureDifferenceSearch.zh-CN';
import { matchesStructureDifferenceName, structureDifferenceQuery } from '../structureDifferenceSearch';
import { currentStructureDataComparison, structureDataComparison } from '../structureDataCompare';
import { dataCompareBatchZh as dataText } from '../locales/dataCompareBatch.zh-CN';
import { StructureBackLabel } from './TransferStructure';
import { PairedDataCompareDialog } from './PairedDataCompareDialog';

type Catalogue = [SchemaCompareCatalogueObject[], SchemaCompareCatalogueObject[]];
type Review = { report: SchemaCompareResult; selection: SchemaCompareSelection };
type Result = { counts: SchemaCompareResult['counts']; review?: Review; limited?: true } | { error: string } | { stale: true };
type BatchPreview = { ordered: SchemaCompareStagedPlan[]; dependencies: SchemaCompareBatchPlan['dependencies'] };
type Work = { stopped: boolean; taskId?: string; cancellation?: Promise<void>; cancelError?: string };
type TriggerSelection = Pick<MysqlDataTransferStructureSelection, 'includeTriggers' | 'triggerMappings' | 'triggerReferences'>;
const emptyPair: ComparePair = { source: '', target: '' };
const profileScope = { family: 'mysql', area: 'structure' } as const;
const listProfiles = () => invoke('dataCompareProfiles.list', profileScope);

function collectSelectedReviews(pairs: readonly ComparePair[], results: ReadonlyMap<ComparePair, Result>, staged: readonly SchemaCompareStagedPlan[]) {
  const locked = new Set(staged.map(item => item.target.table.toLowerCase()));
  return pairs.flatMap(pair => {
    const result = results.get(pair);
    const review = result && 'counts' in result ? result.review : undefined;
    return review?.selection.ids.length && !locked.has(pair.target.toLowerCase()) ? [{ pair, ...review }] : [];
  });
}

/** 只在展开后挂载差异行，避免同时渲染本批所有表的定义。 */
function SchemaCompareBatchReview({ pair, review, disabled, scope, onSelect, onCollation, onColumnPairs }: {
  pair: ComparePair; review: Review; disabled: boolean; scope?: SchemaCompareNameScope;
  onSelect(event: SchemaCompareResultsSelection): void;
  onCollation(change: SchemaCompareCollationChange): void;
  onColumnPairs(pairs: SchemaCompareColumnPair[], attributes: SchemaCompareRenameSelection[]): void;
}) {
  const [expanded, setExpanded] = useState(false);
  return <section className="schema-compare-batch-review" aria-label={text.reviewLabel(pair.source, pair.target)}>
    <button type="button" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>
      {text.reviewLabel(pair.source, pair.target)} · {text.reviewSelected(review.selection.ids.length)}
    </button>
    {expanded && <>
      <SchemaCompareColumnPairFields report={review.report} selection={review.selection} disabled={disabled} onChange={onColumnPairs}/>
      {!review.selection.columnPairs?.length && <>
        <SchemaCompareResults report={review.report} selectedIds={review.selection.ids} disabled={disabled}
          scope={scope} syncTriggers onSelectionChange={onSelect}/>
        <SchemaCompareCollationFields report={review.report} selection={review.selection} disabled={disabled} onChange={onCollation}/>
      </>}
    </>}
  </section>;
}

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

export function SchemaCompareBatchDialog({ connections, services, initial, initialPairs, onClose, onSingle, onRefresh, renderPair, renderCreate }: {
  connections: readonly { id: string; name: string; database?: string }[];
  services: SchemaCompareServices;
  initial: SchemaCompareSides;
  initialPairs?: readonly Pick<ComparePair, 'source' | 'target'>[];
  onClose(): void;
  onSingle(sides: SchemaCompareSides): void;
  onRefresh?(connectionId: string): void;
  renderPair(sides: SchemaCompareSides & { parentPairs: SchemaCompareTablePair[]; columnPairs?: SchemaCompareSavedColumnPair[] }, back: () => void,
    invalidate: (renamed?: SchemaCompareColumnPair[]) => void, remember: (columnPairs: SchemaCompareSavedColumnPair[]) => void,
    stage?: (plan: SchemaCompareStagedPlan) => boolean): ReactNode;
  renderCreate(selection: MysqlDataTransferStructureSelection, back: () => void, invalidate: (result?: MysqlDataTransferResult) => void): ReactNode;
}) {
  const [{ source, target }, setSides] = useState(initial);
  const comparison = useComparedRenames('mysql', source, target);
  const [catalogue, setCatalogue] = useState<Catalogue>();
  const [catalogueRevision, setCatalogueRevision] = useState(0);
  const [loading, setLoading] = useState(false);
  const [pairs, setPairs] = useState<ComparePair[]>(() => initialPairs?.map(({ source, target }) => ({ source, target })) ?? []);
  const [savedColumns, setSavedColumns] = useState(() => new Map<ComparePair, SchemaCompareSavedColumnPair[]>());
  const [viewPairs, setViewPairs] = useState<ComparePair[]>([]);
  const [creations, setCreations] = useState<SchemaCompareCreation[]>([]);
  const [includeTriggers, setIncludeTriggers] = useState(false);
  const [draft, setDraft] = useState(emptyPair);
  const [filter, setFilter] = useState('');
  const [reviewSearch, setReviewSearch] = useState('');
  const [reviewName, setReviewName] = useState('');
  const [reviewCategory, setReviewCategory] = useState<SchemaCompareCategory | 'all'>('all');
  const [includeTargetOnly, setIncludeTargetOnly] = useState(false);
  const [results, setResults] = useState(() => new Map<ComparePair, Result>());
  const resultsRef = useRef(results);
  const [running, setRunning] = useState(false);
  const [findingDependencies, setFindingDependencies] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [inspection, setInspection] = useState<ComparePair>();
  const [creation, setCreation] = useState<MysqlDataTransferStructureSelection>();
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [staged, setStaged] = useState<SchemaCompareStagedPlan[]>([]);
  const [applying, setApplying] = useState(false);
  const [planning, setPlanning] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [batchPreview, setBatchPreview] = useState<BatchPreview>();
  const [confirmation, setConfirmation] = useState('');
  const [acknowledge, setAcknowledge] = useState(false);
  const [receipt, setReceipt] = useState<SchemaCompareBatchApplyResult>();
  const [dataCheck, setDataCheck] = useState<ReturnType<typeof structureDataComparison>>();
  const [checkingData, setCheckingData] = useState(false);
  const alive = useRef(true);
  const active = useRef<Work | null>(null);
  const directoryOwner = useRef<object | null>(null);
  const stagedRef = useRef<SchemaCompareStagedPlan[]>([]);
  const approvedBatch = useRef<BatchPreview | undefined>(undefined);
  const writeOwner = useRef<object | null>(null);
  const sourceScope = schemaCompareScopeSchema.safeParse({ connectionId: source.connectionId, database: source.database });
  const targetScope = schemaCompareScopeSchema.safeParse({ connectionId: target.connectionId, database: target.database });
  const sameScope = sameCompareScope(source, target);
  const busy = loading || running || findingDependencies || applying || planning || exporting;
  const selectedReviews = collectSelectedReviews(pairs, results, staged);
  const previewSize = staged.length + selectedReviews.length;
  const lockedTargets = new Set(staged.map(item => item.target.table.toLowerCase()));
  const reviewNeedle = structureDifferenceQuery(reviewSearch);
  const nameScope = { name: structureDifferenceQuery(reviewName), category: reviewCategory };
  const allReviews = pairs.flatMap(pair => {
    const result = results.get(pair);
    return result && 'counts' in result && result.review ? [{ pair, review: result.review, locked: lockedTargets.has(pair.target.toLowerCase()) }] : [];
  });
  const visibleReviews = allReviews.filter(({ pair, review }) => matchesStructureDifferenceName(reviewNeedle, pair.source, pair.target) &&
    (!nameScope.name || review.report.rows.some(row => row.status !== 'same' && matchesSchemaCompareScope(row, nameScope))));
  const restorableReviews = visibleReviews.filter(({ pair, review, locked }) => !locked && !review.selection.ids.length && savedColumns.has(pair));
  const reviewScopes = visibleReviews.flatMap(({ pair, review, locked }) => {
    if (locked || review.selection.columnPairs?.length) return [];
    const rows = review.report.rows.filter(row => isSchemaCompareSelectable(row, true) && matchesSchemaCompareScope(row, nameScope));
    const selected = new Set(review.selection.ids);
    return [{
      pair, review, matches: rows.length,
      toSelect: rows.filter(row => includeTargetOnly || row.status !== 'removed').map(schemaCompareResultsId).filter(id => !selected.has(id)),
      toClear: rows.map(schemaCompareResultsId).filter(id => selected.has(id)),
    }];
  });
  const reviewSelectedCount = reviewScopes.reduce((count, scope) => count + scope.toClear.length, 0);
  const reviewCanSelect = reviewScopes.some(scope => scope.toSelect.length > 0);
  function captureBatch(fresh = results) {
    return captureStructureCompareBatch('mysql-family', pairs, pair => {
      const result = fresh.get(pair), sides = endpoints(pair);
      const identity = { object: 'table' as const, source: structureReportEndpoint(sides.source, connections), target: structureReportEndpoint(sides.target, connections) };
      if (!result) return { ...identity, status: 'not-compared' };
      if ('stale' in result) return { ...identity, status: 'stale' };
      if ('error' in result) return { ...identity, status: 'failed' };
      return result.review ? { status: 'compared', report: captureMysqlStructureReport(result.review.report, connections) }
        : { ...identity, status: 'summary', reason: result.limited ? 'detail-budget' : 'same', counts: result.counts };
    });
  }
  const browser = useStructureBrowser([results, pairs, staged, source, target, catalogue, services, busy], document =>
    bindStructureSelection<string>(document, (index, report) => {
      const pair = pairs[index], result = results.get(pair);
      if (!pair || pair.source !== report.source.table || pair.target !== report.target.table ||
          !result || !('counts' in result) || !result.review) return browserText.staleSelection;
      if (!services.planBatch || !services.applyBatch || !result.review.report.comparisonStamp) return browserText.unavailable;
      if (lockedTargets.has(pair.target.toLowerCase())) return browserText.staged;
      const { selection, report: original } = result.review;
      if (selection.columnPairs?.length) return browserText.paired;
      const selected = new Set(selection.ids);
      // 报告剔除了相同项。按原始类别和名称核对每一行，不能用筛选后的行号选取目标字段。
      return original.rows.filter(row => row.status !== 'same').map((row, i) => {
        const key = schemaCompareResultsId(row), exported = report.differences[i];
        if (!exported || row.category !== exported.category || row.name !== exported.name || row.status !== exported.status)
          return browserText.staleSelection;
        if (!isSchemaCompareSelectable(row, true)) return browserText.unavailable;
        return { key, selected: selected.has(key), removal: row.status === 'removed' };
      });
    }, (groups, include) => {
      if (resultsRef.current !== results || stagedRef.current.length !== staged.length || staged.some((plan, i) => plan !== stagedRef.current[i]))
        return browserText.staleSelection;
      const changes = groups.flatMap(({ index, keys }) => {
        const pair = pairs[index], result = results.get(pair);
        return result && 'counts' in result && result.review ? [{ pair, review: result.review, keys }] : [];
      });
      if (changes.length !== groups.length) return browserText.staleSelection;
      return changeReviews(changes, include);
    }));
  const recheck = useStructureRecheck(JSON.stringify([source.connectionId, source.database, target.connectionId, target.database]), browser, captureBatch);
  const profileOptions = schemaCompareBatchConfigurationSchema.safeParse({ ...profileScope,
    source: sourceScope.data, target: targetScope.data,
    pairs: pairs.map(pair => ({ ...pair, ...(savedColumns.has(pair) ? { columnPairs: savedColumns.get(pair) } : {}) })),
    ...(viewPairs.length ? { viewPairs } : {}),
    ...(creations.length ? { creations, ...(includeTriggers ? { includeTriggers: true } : {}) } : {}) });
  const missingView = catalogue && viewPairs.length ? unavailableViewPair(viewPairs, catalogue) : undefined;
  const invalidCreation = catalogue && creations.length ? mysqlStructureCreationIssue(catalogue, creations) : undefined;
  const readNames = services.catalogue;
  const readCatalogue = services.objectCatalogue ?? (readNames && (async (scope: SchemaCompareScope) =>
    [...new Set(await readNames(scope))].map(name => ({ name, baseTable: true, innoDB: true }))));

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

  /** 同一个事件内提交选择与预览能力，迟到回调不能恢复已经替换的结果。 */
  function updateResults(change: (previous: ReadonlyMap<ComparePair, Result>) => Map<ComparePair, Result>) {
    const next = change(resultsRef.current);
    resultsRef.current = next;
    setResults(next);
  }

  function resetCatalogue() {
    // 载入另一份目录时清除目录面板的临时勾选与筛选，避免沿用旧对象。
    setCatalogueRevision(previous => previous + 1);
    setCatalogue(undefined); setPairs([]); setViewPairs([]); setCreations([]); updateResults(() => new Map()); setDraft(emptyPair); setFilter(''); setNotice(''); setError('');
    setSavedColumns(new Map());
    setIncludeTriggers(false);
    setReviewSearch(''); setReviewCategory('all'); setIncludeTargetOnly(false);
    setReceipt(undefined); discardStages();
  }

  function changeScope(side: keyof SchemaCompareSides, value: SchemaCompareTarget) {
    if (active.current || directoryOwner.current || writeOwner.current) return;
    resetCatalogue();
    setSides(previous => ({ ...previous, [side]: value }));
    setDataCheck(undefined);
  }

  async function load() {
    if (!readCatalogue || active.current || directoryOwner.current || writeOwner.current || !sourceScope.success || !targetScope.success) return;
    const owner = {};
    directoryOwner.current = owner;
    setLoading(true); setCatalogue(undefined); setDraft(emptyPair); updateResults(() => new Map()); setNotice(''); setError(''); discardStages();
    try {
      const left = await readCatalogue(sourceScope.data);
      if (directoryOwner.current !== owner) return;
      const right = sameScope ? left : await readCatalogue(targetScope.data);
      if (directoryOwner.current === owner) {
        const leftNames = new Set(innoDBNames(left)), rightNames = new Set(innoDBNames(right));
        const leftViews = viewNames(left), rightViews = viewNames(right);
        const retained = new Set(pairs.filter(pair => leftNames.has(pair.source) && rightNames.has(pair.target)));
        if (initialPairs && retained.size < pairs.length) setNotice(dataText.missingStructurePairs(pairs.length - retained.size));
        setPairs([...retained]);
        setSavedColumns(previous => new Map([...previous].filter(([pair]) => retained.has(pair))));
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

  useEffect(() => {
    if (!initialPairs?.length) return;
    let current = true;
    queueMicrotask(() => { if (current) void load(); });
    return () => { current = false; };
  }, [initialPairs]);

  /** 载入与换向只核对配对意图，字段漂移时保留之前的结果和预览。 */
  async function checkSavedColumns(owner: object, left: SchemaCompareScope, right: SchemaCompareScope,
    mappings: ReadonlyMap<ComparePair, SchemaCompareColumnPair[]>): Promise<boolean> {
    for (const [pair, columns] of mappings) {
      if (!services.columnNames) throw Error(text.cannotRestoreColumnPairs(pair.target));
      const [sourceRead, targetRead] = await Promise.allSettled([
        services.columnNames({ ...left, table: pair.source }), services.columnNames({ ...right, table: pair.target }),
      ]);
      if (directoryOwner.current !== owner) return false;
      if (sourceRead.status === 'rejected') throw sourceRead.reason;
      if (targetRead.status === 'rejected') throw targetRead.reason;
      const invalid = unavailableSchemaCompareColumnPair(columns, sourceRead.value, targetRead.value);
      if (invalid) throw Error(text.unavailableColumnPair(pair.target, invalid.source, invalid.target));
    }
    return directoryOwner.current === owner;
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
      const invalidCreation = next.creations && mysqlStructureCreationIssue([left, right], next.creations);
      if (invalidCreation) throw Error(invalidCreation);
      const mappings = new Map<ComparePair, SchemaCompareSavedColumnPair[]>();
      const nextPairs = next.pairs.map(({ source, target, columnPairs }) => {
        const pair = { source, target };
        if (columnPairs?.length) mappings.set(pair, columnPairs);
        return pair;
      });
      if (!await checkSavedColumns(owner, next.source, next.target, mappings)) return false;
      // 目录读取期间方案或连接可能已被修改。替换当前清单前再次核对所选修订和连接绑定。
      await invoke('dataCompareProfiles.read', request);
      if (directoryOwner.current !== owner) return false;
      resetCatalogue();
      setSides({ source: { ...next.source, table: '' }, target: { ...next.target, table: '' } });
      setDataCheck(undefined);
      setCatalogue([left, right]); setPairs(nextPairs); setSavedColumns(mappings); setViewPairs(next.viewPairs ?? []); setCreations(next.creations ?? []);
      setIncludeTriggers(next.includeTriggers === true);
      return true;
    } finally {
      if (directoryOwner.current === owner) { directoryOwner.current = null; setLoading(false); }
    }
  }

  /** 换向保留配对顺序，旧方向的结果和写入预览全部失效。 */
  async function swap() {
    if (!catalogue || active.current || directoryOwner.current || writeOwner.current) return;
    if (creations.length) { setError(text.creationsSwap); return; }
    if (viewPairs.length && (!profileOptions.success || missingView)) {
      setError(text.unpairedViewsSwap); return;
    }
    const owner = {};
    directoryOwner.current = owner; setLoading(true);
    try {
      const reversed = new Map<ComparePair, SchemaCompareSavedColumnPair[]>();
      const nextPairs = pairs.map(pair => {
        const next = { source: pair.target, target: pair.source };
        const columns = savedColumns.get(pair);
        if (columns?.length) reversed.set(next, columns.map(column => ({ ...column, source: column.target, target: column.source })));
        return next;
      });
      if (reversed.size && !await checkSavedColumns(owner, target, source, reversed)) return;
      resetCatalogue();
      setSides({ source: target, target: source });
      setDataCheck(undefined);
      setCatalogue([catalogue[1], catalogue[0]]);
      setPairs(nextPairs); setSavedColumns(reversed);
      setViewPairs(viewPairs.map(pair => ({ source: pair.target, target: pair.source })));
      setNotice(text.swapped);
    } catch (reason) {
      if (directoryOwner.current === owner) setError(errorMessage(reason));
    } finally {
      if (directoryOwner.current === owner) { directoryOwner.current = null; setLoading(false); }
    }
  }

  const query = filter.trim().toLocaleLowerCase();
  const sourceNames = catalogue ? innoDBNames(catalogue[0]) : [];
  const targetNames = catalogue ? innoDBNames(catalogue[1]) : [];
  const usedSource = new Set([...pairs, ...creations].map(pair => pair.source));
  const usedTarget = new Set(pairs.map(pair => pair.target));
  const sources = sourceNames.filter(name => !usedSource.has(name) && name.toLocaleLowerCase().includes(query));
  const targets = targetNames.filter(name => !usedTarget.has(name) && name.toLocaleLowerCase().includes(query));
  const canAdd = sources.includes(draft.source) && targets.includes(draft.target) && (!sameScope || draft.source !== draft.target);
  const parentPairs = pairs.map(({ source, target }) => ({ source, target }));
  const endpoints = (pair: ComparePair) => ({ source: { ...source, table: pair.source }, target: { ...target, table: pair.target }, parentPairs });

  /** 任一表对都可能是其它表的父表。调整表对时撤销绑定旧关系的差异和预览。 */
  function resetPairResults() {
    const compared = resultsRef.current.size || stagedRef.current.length;
    updateResults(() => new Map()); discardStages(); setReceipt(undefined); setError('');
    setNotice(compared ? text.pairsChanged : '');
  }

  function append(additions: ComparePair[]) {
    if (active.current || directoryOwner.current || writeOwner.current) return;
    if (!additions.length) { setNotice(text.noMatches); return; }
    if (pairs.length + additions.length + creations.filter(item => item.kind === 'table').length > batchPairLimit) {
      setNotice(creations.length ? text.creationLimit : text.limit(batchPairLimit)); return;
    }
    resetPairResults(); setPairs([...pairs, ...additions]); setDraft(emptyPair);
  }

  /** 串行读取，每对先释放原始快照。结果区有独立预算，用尽后仍显示余下表的计数。 */
  async function run(inspect = false) {
    if (active.current || directoryOwner.current || writeOwner.current || !catalogue || !pairs.length || stagedRef.current.length >= schemaCompareLimits.snapshots) return;
    const work: Work = { stopped: false };
    active.current = work;
    let cleanupError = '';
    let remaining = schemaCompareLimits.cacheBytes;
    const encoder = new TextEncoder();
    const previousChoices = new Map<ComparePair, { stamp: string; selection: SchemaCompareSelection }>();
    for (const { pair, report, selection } of collectSelectedReviews(pairs, resultsRef.current, []))
      previousChoices.set(pair, { stamp: report.comparisonStamp, selection });
    recheck.start();
    setRunning(true); setStopping(false); updateResults(() => new Map()); setError(''); setNotice('');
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
          const { added, changed, removed, unknown } = report.counts;
          if (added || changed || removed || unknown) {
            const size = encoder.encode(JSON.stringify(report)).byteLength;
            if (size <= remaining) {
              remaining -= size;
              const previous = previousChoices.get(pair);
              outcome.review = { report, selection: previous?.stamp === report.comparisonStamp ? previous.selection : { ids: [] } };
            } else outcome.limited = true;
          }
        } catch (reason) { outcome = { error: errorMessage(reason) }; }
        finally { work.taskId = undefined; }
        if (report) {
          try { await services.release(report.snapshotId); }
          catch (reason) {
            cleanupError = text.cleanupFailed + ' ' + errorMessage(reason);
            break;
          }
        }
        if (!work.stopped && alive.current) updateResults(previous => new Map(previous).set(pair, outcome));
      }
      await work.cancellation;
      if (alive.current) {
        const failure = cleanupError || work.cancelError;
        if (failure) setError(failure);
        else setNotice(work.stopped ? text.stopped : text.finished);
        if (!failure && !work.stopped) {
          recheck.finish(() => captureBatch(resultsRef.current), inspect);
          return true;
        }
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
    resetPairResults();
    setPairs(previous => previous.filter(item => item !== pair));
    rememberColumns(pair, []);
  }

  function summarize(result: Result | undefined): ReactNode {
    if (!result) return text.pending;
    if ('stale' in result) return text.stale;
    if ('error' in result) return <>{text.failed} · {result.error}</>;
    const { added, removed, changed, unknown } = result.counts;
    return added || removed || changed || unknown ? <>{text.summaryCounts(added, removed, changed, unknown)}{result.limited && <> · {text.reviewLimit}</>}</> : text.same;
  }

  /** 同一目录任务持有两侧读取与递归查询，完成前不改已有清单，停止时只取消当前请求。 */
  async function includeDependencies(prepareCreation = false) {
    const { objectCatalogue, dependencies } = services;
    if (!objectCatalogue || !dependencies || !sourceScope.success || !targetScope.success || !creations.length ||
        active.current || directoryOwner.current || writeOwner.current) return;
    const work: Work = { stopped: false };
    const from = sourceScope.data, to = targetScope.data;
    let triggerSelection: TriggerSelection | undefined;
    active.current = work;
    setFindingDependencies(true); setStopping(false); setNotice(''); setError('');
    async function read<T>(operation: (taskId: string) => Promise<T>): Promise<T> {
      if (work.stopped || !alive.current) throw Error(text.dependenciesStopped);
      const taskId = crypto.randomUUID();
      work.taskId = taskId;
      try { return await operation(taskId); }
      finally { work.taskId = undefined; }
    }
    try {
      const left = await read(taskId => objectCatalogue({ ...from, taskId }));
      const right = sameScope ? left : await read(taskId => objectCatalogue({ ...to, taskId }));
      if (prepareCreation) {
        const issue = mysqlStructureCreationIssue([left, right], creations);
        if (issue) throw Error(issue);
        // 打开预览只核对当前清单，未选的依赖留给显式配对或「补选依赖对象」。
        const objects = creations.filter(item => item.kind === 'table').map(item => ({ table: item.source, kind: 'table' as const }));
        const layer = await read(taskId => dependencies({ ...from, objects, includeTriggers: true, taskId }));
        triggerSelection = { includeTriggers: true, ...mysqlStructureTriggerBindings({ sourceDatabase: from.database,
          targetDatabase: to.database, dependencies: layer, targetCatalogue: right, pairs }) };
      } else {
        const { additions, external } = await collectMysqlStructureDependencies({ database: from.database, catalogue: [left, right],
          creations, pairs, viewPairs, read: objects => read(taskId => dependencies({ ...from, objects,
            ...(includeTriggers ? { includeTriggers: true } : {}), taskId })) });
        if (!alive.current || work.stopped) return;
        setCatalogue([left, right]);
        setCreations([...creations, ...additions]);
        const unnamed = additions.filter(item => !item.target).length;
        setNotice([additions.length ? text.dependenciesAdded(additions.length) : text.dependenciesSatisfied,
          unnamed && text.dependencyTargetsRequired(unnamed), external && text.dependenciesExternal(external)].filter(Boolean).join(' '));
      }
    } catch (reason) {
      if (alive.current && !work.stopped) setError(errorMessage(reason));
    } finally {
      await work.cancellation;
      active.current = null;
      if (alive.current) {
        if (work.cancelError) setError(work.cancelError);
        else if (work.stopped) setNotice(text.dependenciesStopped);
        setFindingDependencies(false); setStopping(false);
      }
    }
    if (triggerSelection && alive.current && !work.stopped && !work.cancelError) openCreationTransfer(creations, triggerSelection);
  }

  function openCreationTransfer(items: readonly SchemaCompareCreation[], triggers?: TriggerSelection) {
    openObjectTransfer(items.filter(item => item.kind === 'table').map(item => item.source),
      items.filter(item => item.kind === 'view').map(item => item.source), items, false, triggers);
  }

  /** 目录配对随候选对象一并交给引擎，预览时按实际引用核对已有父表及视图依赖。 */
  function openObjectTransfer(tables: string[], views: string[], names: readonly ComparePair[], synchronizeViews: boolean, triggers?: TriggerSelection) {
    if (active.current || directoryOwner.current || writeOwner.current || !catalogue || !sourceScope.success || !targetScope.success) return;
    const tableNames = names.filter(pair => pair.source !== pair.target).map(({ source, target }) => ({ source, target }));
    const selected = new Set([...tables, ...views]);
    const viewTablePairs = views.length ? parentPairs.filter(pair => !selected.has(pair.source)) : [];
    const viewDependencyPairs = views.length ? viewPairs.filter(pair => pair.target && !selected.has(pair.source)) : [];
    const parentTablePairs = tables.length ? parentPairs.filter(pair => pair.source !== pair.target && !selected.has(pair.source)) : [];
    const parsed = mysqlDataTransferPreviewSchema.safeParse({
      source: sourceScope.data, target: targetScope.data, tables, ...(views.length ? { views } : {}),
      ...(viewTablePairs.length ? { viewTablePairs } : {}),
      ...(viewDependencyPairs.length ? { viewDependencyPairs } : {}),
      ...(parentTablePairs.length ? { parentTablePairs } : {}),
      ...(tableNames.length ? { tableNames } : {}),
      ...(triggers?.includeTriggers ? { includeTriggers: true } : {}),
      ...(triggers?.triggerMappings?.length ? { triggerMappings: triggers.triggerMappings } : {}),
      content: synchronizeViews ? 'syncViews' : 'schema', taskId: crypto.randomUUID(),
    });
    if (!parsed.success) { setError(mysqlDataTransferZh.invalid); return; }
    setCreation({ source: parsed.data.source, target: parsed.data.target, tables: parsed.data.tables, views: parsed.data.views,
      ...(parsed.data.tableNames ? { tableNames: parsed.data.tableNames } : {}),
      ...(parsed.data.viewTablePairs ? { viewTablePairs: parsed.data.viewTablePairs } : {}),
      ...(parsed.data.viewDependencyPairs ? { viewDependencyPairs: parsed.data.viewDependencyPairs } : {}),
      ...(parsed.data.parentTablePairs ? { parentTablePairs: parsed.data.parentTablePairs } : {}),
      ...(parsed.data.includeTriggers ? { includeTriggers: true as const, triggerReferences: triggers?.triggerReferences } : {}),
      ...(parsed.data.triggerMappings ? { triggerMappings: parsed.data.triggerMappings } : {}),
      ...(synchronizeViews ? { synchronizeViews: true as const } : {}) });
  }

  /** 补建回执完整确认后才把原配对转为已有对象，目录刷新仍独立验证实际对象种类。 */
  function invalidateAfterCreation(result?: MysqlDataTransferResult) {
    if (!alive.current || !creation) return;
    setDataCheck(undefined);
    setCatalogue(undefined); updateResults(() => new Map()); setDraft(emptyPair);
    discardStages(); setNotice(text.reloadAfterCreate);
    if (creation.synchronizeViews || result?.status !== 'completed' || result.tables.length !== creations.length) return;
    const verified = creations.every(item => result.tables.some(row => row.structure === 'created' &&
      row.name === item.target && (row.sourceName ?? row.name) === item.source && (row.kind ?? 'table') === item.kind));
    if (verified) {
      const createdTables = creations.filter(item => item.kind === 'table');
      setDataCheck(structureDataComparison('mysql', source, target, createdTables, createdTables.map(item => item.target)));
    }
    if (!verified || pairs.length + creations.filter(item => item.kind === 'table').length > batchPairLimit ||
      viewPairs.length + creations.filter(item => item.kind === 'view').length > mysqlDataTransferLimits.tables) return;
    setPairs([...pairs, ...creations.filter(item => item.kind === 'table').map(({ source, target }) => ({ source, target }))]);
    setViewPairs([...viewPairs, ...creations.filter(item => item.kind === 'view').map(({ source, target }) => ({ source, target }))]);
    setCreations([]); setNotice(text.creationsPaired);
  }

  function updateStages(items: SchemaCompareStagedPlan[]) {
    stagedRef.current = items; setStaged(items); invalidateBatchPreview();
  }

  function invalidateBatchPreview() {
    setConfirmation(''); setAcknowledge(false);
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

  function rememberColumns(pair: ComparePair, columns: SchemaCompareSavedColumnPair[]) {
    setSavedColumns(previous => {
      const next = new Map(previous);
      if (columns.length) next.set(pair, columns); else next.delete(pair);
      return next;
    });
  }

  /** 仅清除回执已核验的实际改名，保留失败和未发送的配对。 */
  function forgetVerifiedRenames(applied: ReadonlyMap<string, SchemaCompareColumnPair[]>) {
    if (!applied.size) return;
    setSavedColumns(previous => {
      const next = new Map(previous);
      for (const [pair, columns] of previous) {
        const renamed = applied.get(pair.target);
        if (!renamed?.length) continue;
        const rest = columns.filter(column => !renamed.some(item => item.source === column.source && item.target === column.target));
        if (rest.length) next.set(pair, rest); else next.delete(pair);
      }
      return next;
    });
  }

  /** 比较结果可以比引擎快照更长寿，但选择只承认当前配对的同一份报告。 */
  function changeReview(pair: ComparePair, report: SchemaCompareResult, edit: (selection: SchemaCompareSelection) => SchemaCompareSelection) {
    if (!alive.current || active.current || directoryOwner.current || writeOwner.current ||
        stagedRef.current.some(item => item.target.table.toLowerCase() === pair.target.toLowerCase())) return;
    const result = resultsRef.current.get(pair);
    if (!result || !('counts' in result) || result.review?.report !== report) return;
    const selection = edit(result.review.selection);
    if (selection === result.review.selection) return;
    if (selection.columnPairs !== result.review.selection.columnPairs || selection.renameAttributes !== result.review.selection.renameAttributes)
      rememberColumns(pair, saveSchemaCompareColumnPairs(selection));
    updateResults(previous => new Map(previous).set(pair, { ...result, review: { report, selection } }));
    invalidateBatchPreview(); setReceipt(undefined); setError('');
  }

  /** 用当前比较重新建立字段选择。任一配对失效或超过批次容量时，整组选择保持原状。 */
  function useSavedColumnPairs() {
    if (!alive.current || active.current || directoryOwner.current || writeOwner.current || !services.planBatch || !services.applyBatch || !restorableReviews.length) return;
    const current = resultsRef.current, plans = stagedRef.current;
    const next = new Map(current);
    for (const { pair, review } of restorableReviews) {
      const result = current.get(pair), columns = savedColumns.get(pair);
      if (!result || !('counts' in result) || result.review !== review || !columns?.length) return;
      const { selection, unavailable } = restoreSchemaCompareColumnPairs(review.report, columns);
      if (!selection.columnPairs?.length) { setError(text.cannotRestoreColumnPairs(pair.target)); return; }
      if (unavailable) { setError(text.cannotRestoreColumnAttributes(pair.target, unavailable)); return; }
      next.set(pair, { ...result, review: { report: review.report, selection } });
    }
    const targets = [...plans.map(plan => plan.target.table), ...collectSelectedReviews(pairs, next, plans).map(item => item.pair.target)]
      .map(name => name.toLowerCase());
    if (targets.length > schemaCompareLimits.snapshots) { setError(text.batchLimit(schemaCompareLimits.snapshots)); return; }
    if (new Set(targets).size !== targets.length) { setError(text.duplicateBatchTarget); return; }
    updateResults(() => next);
    invalidateBatchPreview(); setReceipt(undefined); setError('');
  }

  function clearSavedColumnPairs(pair: ComparePair) {
    if (active.current || directoryOwner.current || writeOwner.current || stagedRef.current.some(item => item.target.table.toLowerCase() === pair.target.toLowerCase())) return;
    const result = resultsRef.current.get(pair);
    if (result && 'counts' in result && result.review?.selection.columnPairs?.length)
      changeReview(pair, result.review.report, () => ({ ids: [] }));
    else { rememberColumns(pair, []); setError(''); }
  }

  /** 先核对每张表和整批快照预算。任一表超限时，原选择、替代排序规则及预览均保留。 */
  function chooseFilteredReviews(checked: boolean) {
    const issue = changeReviews(reviewScopes.map(scope => ({ ...scope, keys: checked ? scope.toSelect : scope.toClear })), checked);
    if (issue) setError(issue);
  }

  function changeReviews(changes: { pair: ComparePair; review: Review; keys: string[] }[], checked: boolean) {
    if (!alive.current || active.current || directoryOwner.current || writeOwner.current || !services.planBatch || !services.applyBatch)
      return browserText.staleSelection;
    const current = resultsRef.current;
    const plans = stagedRef.current;
    const next = new Map(current);
    let changed = false;
    for (const { pair, review, keys } of changes) {
      if (!keys.length) continue;
      const result = current.get(pair);
      if (!result || !('counts' in result) || result.review !== review ||
          plans.some(item => item.target.table.toLowerCase() === pair.target.toLowerCase())) return browserText.staleSelection;
      const { report, selection } = review;
      if (checked && selection.ids.length + keys.length > schemaCompareLimits.selections) {
        return text.reviewSelectionLimit(pair.target, schemaCompareLimits.selections);
      }
      const ids = applySchemaCompareResultsSelection(report, selection.ids,
        { snapshotId: report.snapshotId, kind: checked ? 'selectVisible' : 'clearVisible', ids: keys }, true);
      if (ids.length !== selection.ids.length + (checked ? keys.length : -keys.length)) return browserText.staleSelection;
      next.set(pair, { ...result, review: { report, selection: { ...selection, ids } } });
      changed = true;
    }
    if (!changed) return;
    if (checked) {
      const targets = [...plans.map(plan => plan.target.table),
        ...collectSelectedReviews(pairs, next, plans).map(item => item.pair.target)].map(name => name.toLowerCase());
      if (targets.length > schemaCompareLimits.snapshots) return text.batchLimit(schemaCompareLimits.snapshots);
      if (new Set(targets).size !== targets.length) return text.duplicateBatchTarget;
    }
    updateResults(() => next);
    invalidateBatchPreview(); setReceipt(undefined); setError('');
  }

  function clearReviewSelections(targets: ReadonlySet<string>) {
    updateResults(previous => {
      const next = new Map(previous);
      for (const [pair, result] of previous) {
        if (targets.has(pair.target) && 'counts' in result && result.review?.selection.ids.length)
          next.set(pair, { ...result, review: { report: result.review.report, selection: { ids: [] } } });
      }
      return next;
    });
  }

  function removePlan(item: SchemaCompareStagedPlan) {
    if (!alive.current || active.current || directoryOwner.current || writeOwner.current || !stagedRef.current.includes(item)) return;
    discardStages(plan => plan === item);
    clearReviewSelections(new Set([item.target.table]));
  }

  /** 快照与已选择的表对绑定，暂存后不能继续在单表窗口改同一份计划。 */
  function stage(pair: ComparePair, plan: SchemaCompareStagedPlan): boolean {
    const expected = endpoints(pair).target;
    const plans = stagedRef.current;
    if (!alive.current || active.current || directoryOwner.current || writeOwner.current || plans.length >= schemaCompareLimits.snapshots ||
        plans.some(item => item.target.table.toLowerCase() === expected.table.toLowerCase()) ||
        plan.target.connectionId !== expected.connectionId || plan.target.database !== expected.database || plan.target.table !== expected.table) return false;
    updateStages([...plans, plan]);
    clearReviewSelections(new Set([pair.target]));
    setError(''); setReceipt(undefined);
    return true;
  }

  /** 先完成本轮全部重读和单表预览，再一次性接纳同一批令牌；失败或停止时释放暂存前的所有快照。 */
  async function previewBatch() {
    const plan = services.planBatch, staged = stagedRef.current;
    if (!alive.current || !plan || !services.applyBatch || writeOwner.current || active.current || directoryOwner.current || !targetScope.success) return;
    const selected = collectSelectedReviews(pairs, resultsRef.current, staged);
    const targets = [...staged.map(item => item.target.table), ...selected.map(item => item.pair.target)];
    if (targets.length < 2 || targets.length > schemaCompareLimits.snapshots) return;
    if (new Set(targets.map(name => name.toLowerCase())).size !== targets.length) { setError(text.duplicateBatchTarget); return; }
    const work: Work = { stopped: false };
    if (selected.length) active.current = work;
    const snapshots = new Set<string>();
    const entries = [...staged];
    invalidateBatchPreview(); setNotice(''); setReceipt(undefined);
    writeOwner.current = {}; setPlanning(true); setPreparing(selected.length > 0); setError('');
    try {
      for (const { pair, report, selection } of selected) {
        const sides = endpoints(pair), taskId = crypto.randomUUID();
        work.taskId = taskId;
        const fresh = await services.compare({ ...sides, taskId }).finally(() => { work.taskId = undefined; });
        snapshots.add(fresh.snapshotId);
        if (work.stopped || !alive.current) return;
        if (!report.comparisonStamp || fresh.comparisonStamp !== report.comparisonStamp) {
          updateResults(previous => new Map(previous).set(pair, { stale: true }));
          throw Error(text.reviewChanged(pair.source, pair.target));
        }
        const input = schemaComparePreviewInput(fresh, selection);
        if (input.selections.length !== selection.ids.length) throw Error(text.reviewChanged(pair.source, pair.target));
        const preview = await services.preview(input);
        if (work.stopped || !alive.current) return;
        if (!preview.synchronization || preview.blocked.length) {
          const reason = preview.blocked.map(item => `${item.name}：${item.reasons.join('；')}`).join('；');
          throw Error(text.reviewBlocked(pair.target, reason));
        }
        const expected = sides.target, actual = preview.target;
        if (actual.connectionId !== expected.connectionId || actual.database !== expected.database || actual.table !== expected.table)
          throw Error(text.batchOrderMismatch);
        entries.push({ snapshotId: fresh.snapshotId, previewId: preview.synchronization.previewId, target: actual,
          expiresAt: preview.expiresAt, sql: preview.synchronization.sql,
          warnings: [...new Set([...preview.warnings, ...synchronizationWarnings(preview.statements)])],
          ...(preview.statements.some(item => item.category === 'triggers') ? { triggers: true } : {}),
          ...(preview.synchronization.requiresLiveForeignKeyCheck ? { requiresLiveForeignKeyCheck: true } : {}),
          ...(selection.columnPairs ? { columnPairs: selection.columnPairs } : {}) });
      }
      const response = await plan({ target: targetScope.data, plans: entries.map(({ snapshotId, previewId }) => ({ snapshotId, previewId })) });
      if (work.stopped || !alive.current || stagedRef.current !== staged) return;
      const ordered = response.plans.map(({ snapshotId, previewId }) => entries.find(item => item.snapshotId === snapshotId && item.previewId === previewId));
      if (ordered.length !== entries.length || new Set(ordered).size !== entries.length || ordered.some(item => !item)) throw Error(text.batchOrderMismatch);
      const preview = { ordered: ordered.filter(item => item !== undefined), dependencies: response.dependencies };
      if (selected.length) {
        updateStages(entries);
        snapshots.clear();
      }
      approvedBatch.current = preview; setBatchPreview(preview);
    } catch (reason) {
      if (alive.current && !work.stopped) setError(errorMessage(reason));
    } finally {
      const releases = await Promise.allSettled([...snapshots].map(id => Promise.resolve().then(() => services.release(id))));
      await work.cancellation;
      if (active.current === work) active.current = null;
      writeOwner.current = null;
      if (alive.current) {
        const failed = releases.find(item => item.status === 'rejected');
        if (failed) setError(text.cleanupFailed + ' ' + errorMessage(failed.reason));
        else if (work.cancelError) setError(work.cancelError);
        else if (work.stopped) setNotice(text.reviewStopped);
        setPlanning(false); setPreparing(false); setStopping(false);
      }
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
    recheck.clear();
    updateStages([]); setApplying(true); setError(''); setNotice(''); setReceipt(undefined); setDataCheck(undefined);
    const affected = new Set(plans.map(plan => plan.target.table));
    try {
      const result = await apply(parsed.data);
      if (alive.current) {
        const verified = new Set(result.tables.filter(item => item.status === 'verified' && sameCompareScope(item.target, target) &&
          affected.has(item.target.table)).map(item => item.target.table));
        const renamed = new Map(plans.flatMap(plan => plan.columnPairs && verified.has(plan.target.table)
          ? [[plan.target.table, plan.columnPairs] as const] : []));
        // MySQL 的 DDL 可能部分成功。只带回逐表核验通过的改名。
        for (const pair of pairs) {
          const columns = renamed.get(pair.target);
          if (columns) comparison?.verified(pair, columns);
        }
        forgetVerifiedRenames(renamed);
        setDataCheck(structureDataComparison('mysql', source, target, pairs, [...verified]));
        if (verified.size) recheck.remember(captureBatch, result.status === 'verified' ? text.batchDone : text.batchIncomplete);
        setReceipt(result);
      }
    } catch (reason) {
      if (alive.current) setError(text.batchUnconfirmed + ' ' + errorMessage(reason));
    } finally {
      await Promise.allSettled(plans.map(item => services.release(item.snapshotId)));
      writeOwner.current = null;
      if (alive.current) {
        updateResults(previous => new Map([...previous, ...pairs.filter(pair => affected.has(pair.target)).map(pair => [pair, { stale: true }] as const)]));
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

  const renames = useStructureBatchRenames({
    comparison,
    scope: [...browser.scope, savedColumns], available: allReviews.length > 0,
    enabled: !!catalogue && !busy && !!services.planBatch && !!services.applyBatch,
    collect: () => pairs.map(pair => {
      const review = allReviews.find(item => item.pair === pair)?.review;
      const paired = review?.selection.columnPairs;
      const columns = review?.report.rows.filter(row => row.category === 'columns') ?? [];
      return {
        ...pair, paired, remaining: schemaCompareLimits.selections - (paired?.length ?? 0),
        blocked: lockedTargets.has(pair.target.toLowerCase()) ? 'staged' : !review?.report.canRenameColumns ? 'unavailable' :
          !paired?.length && review.selection.ids.length ? 'selected' : !paired?.length && savedColumns.has(pair) ? 'saved' : undefined,
        sources: columns.filter(row => row.status === 'added').map(row => row.name),
        targets: columns.filter(row => row.status === 'removed').map(row => row.name),
      };
    }),
    apply(changes) {
      if (!alive.current || active.current || directoryOwner.current || writeOwner.current || resultsRef.current !== results ||
        stagedRef.current.length !== staged.length || staged.some((plan, i) => plan !== stagedRef.current[i])) return browserText.staleSelection;
      const next = new Map(results), saved = new Map(savedColumns);
      for (const [name, additions] of changes) {
        const pair = pairs.find(item => item.source === name), result = pair && results.get(pair);
        if (!pair || !result || !('counts' in result) || !result.review || lockedTargets.has(pair.target.toLowerCase())) return browserText.staleSelection;
        const { report, selection: before } = result.review;
        if (before.ids.length && !before.columnPairs?.length) return browserText.staleSelection;
        const columns = [...before.columnPairs ?? [], ...additions];
        const selection = changeSchemaCompareColumnPairs(report, before, columns, before.renameAttributes);
        if (selection.columnPairs?.length !== columns.length) return renameText.invalid;
        next.set(pair, { ...result, review: { report, selection } });
        saved.set(pair, saveSchemaCompareColumnPairs(selection));
      }
      // 逐表预览占用的快照也计入同一批次，不能用批量配对绕开总量与唯一目标检查。
      const targets = [...staged.map(plan => plan.target.table), ...collectSelectedReviews(pairs, next, staged).map(item => item.pair.target)]
        .map(name => name.toLowerCase());
      if (targets.length > schemaCompareLimits.snapshots) return text.batchLimit(schemaCompareLimits.snapshots);
      if (new Set(targets).size !== targets.length) return text.duplicateBatchTarget;
      updateResults(() => next); setSavedColumns(saved); invalidateBatchPreview(); setReceipt(undefined); setError(''); setNotice('');
    },
  });
  const recovery = useStructureFilePairs({
    engine: 'mysql-family', connections, catalogue, disabled: busy, tableLimit: batchPairLimit,
    source: { ...source, tables: sourceNames }, target: { ...target, tables: targetNames },
    browser, capture: captureBatch, compare: run, error: setError,
    replace(tables) {
      recheck.clear(); resetCatalogue(); setCatalogue(catalogue); setPairs(tables);
      setReviewName(''); setDataCheck(undefined);
    },
  });
  const currentDataCheck = currentStructureDataComparison(dataCheck, source, target);
  if (checkingData && currentDataCheck) return <PairedDataCompareDialog configuration={currentDataCheck} connections={connections}
    onClose={() => setCheckingData(false)}/>;
  if (creation) return renderCreate(creation, () => setCreation(undefined), invalidateAfterCreation);

  if (inspection) return renderPair({ ...endpoints(inspection), columnPairs: savedColumns.get(inspection) }, () => setInspection(undefined), renamed => {
    if (renamed?.length) forgetVerifiedRenames(new Map([[inspection.target, renamed]]));
    updateResults(previous => new Map(previous).set(inspection, { stale: true }));
  }, columnPairs => {
    rememberColumns(inspection, columnPairs);
    clearReviewSelections(new Set([inspection.target]));
    invalidateBatchPreview(); setReceipt(undefined); setError('');
  }, services.planBatch && services.applyBatch ? plan => stage(inspection, plan) : undefined);

  const close = () => { if (!active.current && !directoryOwner.current && !writeOwner.current) onClose(); };
  return <Modal title={text.title} wide onClose={close} subdialog={renames.dialog ?? recovery.dialog ?? browser.dialog ?? recheck.dialog}>
    <div className="modal-content schema-compare-content">
      <p>{text.scope}</p>
      <div className="schema-compare-endpoints">
        <SchemaCompareEndpoint label={text.source} connections={connections} value={source} disabled={busy} databaseOnly catalogue={services.catalogue} onChange={value => changeScope('source', value)}/>
        <SchemaCompareEndpoint label={text.target} connections={connections} value={target} disabled={busy} databaseOnly catalogue={services.catalogue} onChange={value => changeScope('target', value)}/>
      </div>
      <button onClick={() => void load()} disabled={busy || !sourceScope.success || !targetScope.success}>{loading ? text.loading : text.load}</button>
      <button onClick={() => void swap()} disabled={busy || !catalogue}>{text.swap}</button>
      {recovery.button}
      <CompareNamedProfiles scope={profileScope} options={catalogue && !missingView && !invalidCreation ? profileOptions.data : undefined} disabled={busy} limits={dataCompareProfileLimits}
        text={profileText} list={listProfiles} mutate={mutateProfiles} onApply={applyProfile}/>
      <ErrorBox message={error}/>
      {catalogue && <>
        <p>{text.directories(sourceNames.length, targetNames.length)} {text.pairCount(pairs.length, batchPairLimit)}</p>
        {services.objectCatalogue && <SchemaCompareCatalogueDifferences key={catalogueRevision} catalogue={catalogue} pairs={pairs} viewPairs={viewPairs}
          creations={creations} onCreationsChange={setCreations} onViewPairsChange={setViewPairs} disabled={busy}
          includeDependencies={services.dependencies ? () => void includeDependencies() : undefined}
          triggerOption={services.dependencies ? { checked: includeTriggers, onChange: setIncludeTriggers } : undefined}
          create={items => {
            const issue = mysqlStructureCreationIssue(catalogue, items);
            if (issue) { setError(issue); return; }
            if (includeTriggers && items.some(item => item.kind === 'table')) void includeDependencies(true);
            else openCreationTransfer(items);
          }} compareViews={pairs => openObjectTransfer([], pairs.map(pair => pair.source), pairs, true)}/>}
        <fieldset className="schema-compare-pair-form" disabled={busy}>
          <Field label={text.filter}><input type="search" aria-label={text.filter} value={filter} onChange={event => { setFilter(event.target.value); setDraft(emptyPair); setNotice(''); }}/></Field>
          <Field label={text.sourceTable}><select aria-label={text.sourceTable} value={draft.source} onChange={event => setDraft({ ...draft, source: event.target.value })}>
            <option value="">—</option>{sources.map(name => <option key={name} value={name}>{name}</option>)}
          </select></Field>
          <Field label={text.targetTable}><select aria-label={text.targetTable} value={draft.target} onChange={event => setDraft({ ...draft, target: event.target.value })}>
            <option value="">—</option>{targets.map(name => <option key={name} value={name}>{name}</option>)}
          </select></Field>
          <button type="button" disabled={!canAdd} onClick={() => { if (canAdd) append([draft]); }}>{text.add}</button>
          <TablePairPicker catalogue={catalogue} sources={sources} targets={targets} sameScope={sameScope} disabled={busy}
            allSources={sourceNames} allTargets={targetNames}
            capacity={batchPairLimit - pairs.length - creations.filter(item => item.kind === 'table').length}
            quick={{ label: text.pairSame, pairs: () => suggestComparePairs(sources, targets, false, sameScope) }} append={append}/>
        </fieldset>
      </>}
      <div role="status">{applying ? text.batchLoading : stopping ? text.stopping : findingDependencies ? text.checkingDependencies :
        preparing ? text.preparing : running ? text.progress(results.size, pairs.length) : notice}</div>
      {renames.button}
      {!busy && !!results.size && <StructureCompareReportExport batch browse={browser.browse} disabled={!catalogue} capture={captureBatch}/>}
      {!!pairs.length && <div className="schema-compare-results">
        <table aria-label={text.title}>
          <thead><tr><th>{singleText.source}</th><th>{singleText.target}</th><th>{text.summary}</th><th></th></tr></thead>
          <tbody>{pairs.map(pair => <tr key={pair.source}>
            <td>{pair.source}</td><td>{pair.target}</td><td>{staged.some(item => item.target.table === pair.target) ? text.staged : summarize(results.get(pair))}
              {savedColumns.has(pair) && <span> · {text.savedColumnPairs(savedColumns.get(pair)!.length)}</span>}</td>
            <td><div className="schema-compare-pair-actions">
              <button disabled={busy || !catalogue || staged.length >= schemaCompareLimits.snapshots || staged.some(item => item.target.table === pair.target)}
                onClick={() => { if (!active.current && !directoryOwner.current && !writeOwner.current && catalogue) setInspection(pair); }}>{text.inspect}</button>
              {savedColumns.has(pair) && <button disabled={busy || lockedTargets.has(pair.target.toLowerCase())}
                onClick={() => clearSavedColumnPairs(pair)}>{text.clearColumnPairs(pair.source)}</button>}
              <button disabled={busy} onClick={() => remove(pair)}>{text.remove}</button>
            </div></td>
          </tr>)}</tbody>
        </table>
      </div>}
      {allReviews.length > 0 && <section aria-label={text.reviewTitle}>
        <h3>{text.reviewTitle}</h3>
        <div className="inline-field">
          <Field label={text.reviewSearch}><input type="search" aria-label={text.reviewSearch} disabled={busy} value={reviewSearch}
            onChange={event => setReviewSearch(event.target.value)}/></Field>
          <Field label={searchText.name}><input type="search" aria-label={searchText.name} disabled={busy} value={reviewName}
            onChange={event => setReviewName(event.target.value)}/></Field>
          <Field label={text.reviewCategory}><select aria-label={text.reviewCategory} disabled={busy} value={reviewCategory}
            onChange={event => setReviewCategory(event.target.value as SchemaCompareCategory | 'all')}>
            <option value="all">{text.reviewAllCategories}</option>
            {Object.entries(singleText.categories).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
          </select></Field>
          <label><input type="checkbox" checked={includeTargetOnly} disabled={busy}
            onChange={event => setIncludeTargetOnly(event.target.checked)}/>{text.reviewIncludeTargetOnly}</label>
          <button type="button" disabled={busy || !services.planBatch || !services.applyBatch || !reviewCanSelect}
            onClick={() => chooseFilteredReviews(true)}>{text.selectFilteredReviews}</button>
          <button type="button" disabled={busy || !services.planBatch || !services.applyBatch || !reviewSelectedCount}
            onClick={() => chooseFilteredReviews(false)}>{text.clearFilteredReviews}</button>
          {!!restorableReviews.length && <button type="button" disabled={busy || !services.planBatch || !services.applyBatch}
            onClick={useSavedColumnPairs}>{text.useSavedColumnPairs}</button>}
        </div>
        <p aria-live="polite">{nameScope.name && searchText.matches(reviewScopes.reduce((count, scope) => count + scope.matches, 0))}
          {text.filteredReviewSelected(reviewSelectedCount)}</p>
        {!visibleReviews.length && <p>{text.reviewNoMatches}</p>}
        {visibleReviews.map(({ pair, review, locked }) => {
          const disabled = busy || !services.planBatch || !services.applyBatch || locked;
          return <SchemaCompareBatchReview key={review.report.snapshotId} pair={pair} review={review} disabled={disabled} scope={nameScope.name ? nameScope : undefined}
            onSelect={event => changeReview(pair, review.report, selection => {
              if (selection.columnPairs?.length) return selection;
              const ids = applySchemaCompareResultsSelection(review.report, selection.ids, event, true);
              if (ids.length === selection.ids.length && ids.every((id, index) => id === selection.ids[index])) return selection;
              return { ...selection, ids };
            })}
            onCollation={change => changeReview(pair, review.report, selection => changeSchemaCompareCollation(review.report, selection, change))}
            onColumnPairs={(columnPairs, attributes) => changeReview(pair, review.report, selection => selection.ids.length && !selection.columnPairs?.length ? selection :
              changeSchemaCompareColumnPairs(review.report, selection, columnPairs, attributes))}/>;
        })}
      </section>}
      {previewSize > 0 && <fieldset className="schema-compare-preview" disabled={busy}>
        <legend>{text.batchTitle}</legend>
        <p>{batchPreview ? text.batchReady(target.database) : text.reviewTables(previewSize)} {previewSize === 1 ? text.batchMinimum : text.batchLimit(schemaCompareLimits.snapshots)}</p>
        {!!batchPreview?.dependencies.length && <ul>{batchPreview.dependencies.map(item => <li key={JSON.stringify([item.table, item.parentTable, item.foreignKey])}>
          {(item.verifyAfterParent ? text.renameReadbackAfterParent : item.parentColumnRename ? text.renameDependency : text.dependency)(
            item.parentTable, item.table, item.foreignKey)}
        </li>)}</ul>}
        {staged.length > 0 && <ol>{(batchPreview?.ordered ?? staged).map(item => <li key={item.snapshotId}>
          <details open><summary>{item.target.database}.{item.target.table}</summary><pre>{item.sql}</pre></details>
          {item.warnings.map(warning => <p key={warning} className="warning-text">{warning}</p>)}
          <button onClick={() => removePlan(item)}>{text.removePlan}</button>
        </li>)}</ol>}
        <button disabled={previewSize < 2 || previewSize > schemaCompareLimits.snapshots || busy} onClick={() => void previewBatch()}>{planning ? text.planning : text.batchPlan}</button>
        {batchPreview && <>
          {services.exportSql && targetScope.success && !batchPreview.ordered.some(item => item.triggers || item.requiresLiveForeignKeyCheck) && <StructureScriptExport
            key={batchPreview.ordered.map(item => item.previewId).join(':')} disabled={busy}
            save={exportBatchScript}/>}
          <Field label={text.batchConfirm}><input type="text" aria-label={text.batchConfirm} value={confirmation} onChange={event => setConfirmation(event.target.value)}/></Field>
          <label><input type="checkbox" checked={acknowledge} onChange={event => setAcknowledge(event.target.checked)}/>
            {batchPreview.ordered.some(item => item.triggers) ? text.batchTriggerRisk : text.batchRisk}</label>
          <button className="primary" disabled={!acknowledge || confirmation !== target.database} onClick={() => void synchronizeBatch()}>{text.batchApply}</button>
        </>}
      </fieldset>}
      {receipt && <section aria-label={text.batchReceipt} role="region">
        <p>{receipt.status === 'verified' ? text.batchDone : text.batchIncomplete}</p>
        {receipt.message && <p>{receipt.message}</p>}
        <ul>{receipt.tables.map(item => <li key={item.target.table}>{item.target.database}.{item.target.table} · {text[item.status]}
          {item.changed > 0 && ' · ' + text.batchChanged(item.changed)}{item.message && ' · ' + item.message}</li>)}</ul>
      </section>}
    </div>
    <footer className="modal-footer">
      {!initialPairs && currentDataCheck && <button type="button" disabled={busy || !!batchPreview}
        onClick={() => { if (!active.current && !directoryOwner.current && !writeOwner.current) setCheckingData(true); }}>{dataText.openFromStructure}</button>}
      <button className="primary" disabled={busy || !catalogue || !pairs.length || staged.length >= schemaCompareLimits.snapshots} onClick={() => void run()}>{text.run}</button>
      {recheck.controls(busy || !catalogue || !pairs.length || staged.length >= schemaCompareLimits.snapshots, () => void run(true))}
      <button disabled={(!running && !preparing && !findingDependencies) || stopping} onClick={stop}>
        {findingDependencies ? text.stopDependencies : preparing ? text.stopReview : text.stop}
      </button>
      <span className="grow"/>
      <button disabled={busy} onClick={() => { if (!active.current && !directoryOwner.current && !writeOwner.current) onSingle({ source, target }); }}>{text.single}</button>
      <button disabled={busy} onClick={close}>{initialPairs ? <StructureBackLabel/> : singleText.close}</button>
    </footer>
  </Modal>;
}
