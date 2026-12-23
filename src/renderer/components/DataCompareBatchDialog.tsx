import { Fragment, useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { transferSplitZh } from '../locales/transferBatchSplit.zh-CN';
import { splitComparisons, type RenderComparisonSplit, type SplitComparisons } from '../transferComparisonSplit';
import type { TransferImpact } from '../transferBatchImpact';
import { transferImpactZh as impact } from '../locales/transferBatchImpact.zh-CN';
import { batchSyncActions, batchSyncActionsForPair, batchSyncLimits, batchSyncSelectionIssue, batchSyncTargetNameLimit, hasBatchPreviewFilter, resolveBatchSyncSelection,
  type BatchPreviewFilter, type BatchSyncAction, type BatchSyncPreview } from '../../shared/dataCompareBatchSync';
import { sqliteDataSyncZh as syncText } from '../../shared/sqliteDataCompare';
import { dataCompareFilterScopeZh } from '../../shared/dataCompareFilterScope';
import { compareFilterColumn, networkCompareFilterSchema, sqliteCompareCondition, sqliteCompareFilterSchema, type DataComparePairFilter } from '../../shared/dataComparePairFilter';
import type { DataCompareDifferenceValue } from '../../shared/dataCompareDifferenceFilter';
import { dataCompareKeySearchLimit, displayServerCompareValue, displaySqliteCompareValue } from '../../shared/dataCompareValues';
import { dataCompareReportZh as reportText, type DataCompareBatchReport } from '../../shared/dataCompareReport';
import { batchDifferencesZh as differenceText } from '../locales/dataCompareBatchDifferences.zh-CN';
import { DataCompareBatchDifferences } from './DataCompareBatchDifferences';
import { assertDifferencePreview, differenceSelectionZh, type DifferenceIds } from '../../shared/batchDifferenceSelection';
import { indexBatchDifferences, selectedBatchDifferences } from '../dataCompareBatchDifferences';
import { reconcileDifferences, submittedDifferences, type DifferenceChanges } from '../batchDifferenceRefresh';
import { differenceSyncPlan, identifyBatchDifferences, remainingDifferences } from '../batchDifferenceSync';
import { sqliteBatchSyncZh, postgresBatchSyncZh, mysqlBatchSyncZh } from '../locales/sqliteBatchSync.zh-CN';
import type { DataCompareProfileFamily } from '../../shared/dataCompareProfiles';
import { postgresDataCompareZh } from '../../shared/postgresDataCompare';
import { mysqlDataCompareZh } from '../../shared/mysqlDataCompare';
import { batchPairLimit, dataCompareBatchConfigurationSchema, reverseComparePair, sameCompareScope, type ComparePair, type ComparePairEndpoints, type CompareScope,
  type DataCompareBatchConfiguration, type DataCompareBatchDraft } from '../../shared/dataCompareBatch';
import { fillBatchPreviewBudget, filterBatchPreview, indexBatchPreview, planBatchFieldSelection, suggestComparePairs } from '../dataCompareBatch';
import { captureDataCompareReport, collectDataCompareBatchReport, useDataCompareReportSave } from '../dataCompareReport';
import { dataCompareMappingLimit, mappedColumns } from '../../shared/dataCompareMapping';
import { readDataCompareFields } from '../dataCompareFields';
import { DataCompareMapping } from './DataCompareMapping';
import { DataCompareBatchKeyPicker } from './DataCompareBatchKeyPicker';
import { DataCompareBatchFilterPicker } from './DataCompareBatchFilterPicker';
import { DataCompareBatchColumnPicker } from './DataCompareBatchColumnPicker';
import { batchColumnsZh } from '../locales/dataCompareBatchColumns.zh-CN';
import { DataCompareBatchSubset } from './DataCompareBatchSubset';
import { planSyncPolicy, policyKey as pairActionKey, retainPolicyResults, temporarySyncPairs, type SyncPolicyRule } from '../dataCompareBatchPolicy';
import { syncPolicyZh as policy } from '../locales/dataCompareBatchPolicy.zh-CN';
import { orderedSubset, resetSubsetResults, subsetLimit, type BatchPairResult as Result, type SubsetAction } from '../dataCompareBatchSubset';
import { subsetZh } from '../locales/dataCompareBatchSubset.zh-CN';
import { applyBatchFilters } from '../dataCompareBatchFilters';
import { batchFiltersZh } from '../locales/dataCompareBatchFilters.zh-CN';
import { TablePairPicker } from './TablePairPicker';
import { applyBatchKeys } from '../dataCompareBatchKeys';
import { batchKeysZh } from '../locales/dataCompareMapping.zh-CN';
import { DataCompareUpdateFields, DataCompareValueFilter, dataCompareValueCondition, emptyDataCompareValueDraft,
  toggleDataCompareUpdateField, type DataCompareValueDraft } from './DataCompareResultControls';
import { BatchUpdateFieldPicker } from './BatchUpdateFieldPicker';
import { batchUpdateFieldsZh, dataCompareResultZh as resultText } from '../locales/dataCompareResult.zh-CN';
import { comparisonTableBatch, type RenderComparedStructure } from '../structureDataCompare';
import { ComparedStructure } from './ComparedStructure';
import { comparedTransferDraft, type ComparedTransferDraft, type RenderComparedTransfer } from '../comparedTableTransfer';
import { ComparedTransferButtons, useComparedTransferKeys } from './ComparedTransferKeys';
import type { TransferReviewScope } from '../transferDataCompare';
import { DataSyncReceiptSummary } from './DataSyncReceiptSummary';
import { useWorkspace } from '../store';
import { dataSyncSqlReviewZh } from '../../shared/dataSyncSqlReview';
import { StructureScriptExport } from './StructureScriptExport';
import { emptyNetworkCompareFilter, emptySqliteCompareFilter, NetworkCompareFilterFields, SqliteCompareFilterFields } from './DataCompareFilterFields';
import { errorMessage, invoke, uid } from '../lib';
import { dataCompareBatchZh as text } from '../locales/dataCompareBatch.zh-CN';
import { ErrorBox, Field, Modal } from './ui';
import { DataCompareProfiles } from './DataCompareProfiles';
import { dataCompareProfilesZh as profileText } from '../locales/dataCompareProfiles.zh-CN';

type Scopes = { source: CompareScope; target: CompareScope };
type Catalogue = [string[], string[]];
type Active = { stopped: boolean; taskId?: string };
type PairEditor = { table: string; kind: 'mapping' | 'filter' };
type BatchSetting = PairEditor['kind'] | 'columns';
type CandidateNavigation = { offset: number; previous: number[] };
type Snapshot = Scopes & { document: DataCompareBatchReport; pairs: ComparePair[]; versions: string };
type Refresh = Snapshot & { checked: ReadonlySet<number>; submitted?: ReadonlySet<number> };
type TemporarySync = Scopes & { checked: ReadonlySet<ComparePair>; versions: string; differenceIds?: DifferenceIds;
  baseline?: Snapshot & { ordinals: ReadonlyMap<string, number> } };
type PreviewFilters = { filter: BatchPreviewFilter; search?: BatchPreviewFilter; temporary?: TemporarySync };
type SyncPreview = BatchSyncPreview<DataCompareDifferenceValue> & { temporary?: TemporarySync };
type PreviewRowFilter = Omit<BatchPreviewFilter, 'valueSearch'>;
const emptyPreviewFilter: PreviewRowFilter = { table: '', action: '', key: '' };
const pairActionChoices: BatchSyncAction[][] = [
  ['insert'], ['update'], ['delete'], ['insert', 'update'], ['insert', 'delete'], ['update', 'delete'], [...batchSyncActions],
];

async function catalogue(family: DataCompareProfileFamily, scope: CompareScope) {
  if (family === 'sqlite') {
    return (await invoke('metadata.objects', scope)).filter(item => item.kind === 'table').map(item => item.name);
  }
  return invoke(family === 'postgresql' ? 'postgres.compareData.catalogue' : 'mysql.compareData.catalogue', scope);
}

async function readCatalogues(family: DataCompareProfileFamily, source: CompareScope, target: CompareScope): Promise<Catalogue> {
  const left = await catalogue(family, source);
  return [left, sameCompareScope(source, target) ? left : await catalogue(family, target)];
}

function endpoints(scopes: Scopes, pair: ComparePair): ComparePairEndpoints {
  return { source: { ...scopes.source, table: pair.source }, target: { ...scopes.target, table: pair.target },
    ...(pair.mapping ? { mapping: pair.mapping } : {}), ...(pair.filter ? { filter: pair.filter } : {}) };
}

function compare(family: DataCompareProfileFamily, { source, target, mapping, filter }: ComparePairEndpoints, taskId: string, details: boolean,
  readOnly: boolean, verification?: TransferReviewScope) {
  const mode = { ...(details || readOnly ? { readOnly: true as const } : {}), ...(!details ? { summaryOnly: true as const } : {}) };
  if (family === 'sqlite') {
    return invoke('sqlite.compareData', {
      source: { ...source, database: 'main' }, target: { ...target, database: 'main' }, taskId,
      ...mode, ...sqliteCompareCondition(filter && 'value' in filter ? filter : undefined), mapping,
      transferScope: verification?.family === 'sqlite' ? verification.range : undefined,
    });
  }
  return invoke(family === 'postgresql' ? 'postgres.compareData' : 'mysql.compareData', { source, target, taskId, ...mode, mapping,
    ...(filter && 'text' in filter ? { filter } : {}), transferScope: verification?.family === 'network' ? verification.range : undefined });
}

function BatchPairFilterEditor({ family, initial, disabled, apply }: {
  family: DataCompareProfileFamily; initial?: DataComparePairFilter; disabled: boolean; apply(filter?: DataComparePairFilter): void;
}) {
  const empty = family === 'sqlite' ? emptySqliteCompareFilter : emptyNetworkCompareFilter;
  const [draft, setDraft] = useState(initial ?? empty);
  const [error, setError] = useState('');
  function save() {
    const parsed = (family === 'sqlite' ? sqliteCompareFilterSchema : networkCompareFilterSchema).safeParse(draft);
    if (!parsed.success) { setError(text.invalidFilter); return; }
    setError(''); apply(parsed.data);
  }
  return <>
    {'value' in draft ? <SqliteCompareFilterFields value={draft} disabled={disabled} change={next => { setDraft(next); setError(''); }}/>
      : <NetworkCompareFilterFields value={draft} disabled={disabled} labels={family === 'postgresql' ? postgresDataCompareZh : mysqlDataCompareZh}
        change={next => { setDraft(next); setError(''); }}/>}
    <ErrorBox message={error}/>
    <div className="inline-field">
      <button type="button" disabled={disabled} onClick={save}>{text.applyPairFilter}</button>
      {initial && <button type="button" disabled={disabled} onClick={() => { setDraft(empty); setError(''); apply(); }}>{text.clearPairFilter}</button>}
    </div>
  </>;
}

export function DataCompareBatchDialog({ family, initial, connections, onClose, renderPair, renderStructure, renderTransfer, returnLabel = text.return,
  initialNotice, transferScopes, previewImpacts, renderSplit, readOnly = false }: {
  family: DataCompareProfileFamily;
  initial: ComparePairEndpoints | DataCompareBatchDraft;
  connections: readonly { id: string; name: string }[];
  returnLabel?: string;
  initialNotice?: string;
  renderSplit?: RenderComparisonSplit;
  previewImpacts?: ReadonlyMap<string, TransferImpact>;
  transferScopes?: ReadonlyMap<string, TransferReviewScope>;
  readOnly?: boolean;
  onClose(): void;
  renderPair(pair: ComparePairEndpoints, back: () => void): ReactNode;
  renderStructure?: RenderComparedStructure;
  renderTransfer?: RenderComparedTransfer;
}) {
  const fixedReview = readOnly || !!transferScopes;
  const { connectionId: leftId, database: leftDb } = initial.source;
  const { connectionId: rightId, database: rightDb } = initial.target;
  const seedPairs = 'pairs' in initial ? initial.pairs : undefined;
  const seedExcluded = 'pairs' in initial ? initial.excludedSyncSources : undefined;
  const initialSource = 'table' in initial.source ? initial.source.table : '';
  const initialTarget = 'table' in initial.target ? initial.target.table : '';
  const [{ source, target }, setScopes] = useState<Scopes>({
    source: { connectionId: leftId, database: leftDb }, target: { connectionId: rightId, database: rightDb },
  });
  const initialMapping = 'mapping' in initial ? initial.mapping : undefined;
  const initialFilter = 'filter' in initial ? initial.filter : undefined;
  const sameScope = sameCompareScope(source, target);
  const hasScope = !!(source.connectionId && source.database && target.connectionId && target.database);
  const [catalogues, setCatalogues] = useState<Catalogue>();
  const [pairs, setPairs] = useState<ComparePair[]>([]);
  const [excludedSyncSources, setExcludedSyncSources] = useState<ReadonlySet<string>>(new Set());
  const [draft, setDraft] = useState<ComparePair>({ source: '', target: '' });
  const [editing, setEditing] = useState<PairEditor>();
  const [picker, setPicker] = useState<BatchSetting | 'subset'>();
  const keyTrigger = useRef<HTMLButtonElement>(null);
  const columnTrigger = useRef<HTMLButtonElement>(null);
  const filterTrigger = useRef<HTMLButtonElement>(null);
  const subsetTrigger = useRef<HTMLButtonElement>(null);
  const [review, setReview] = useState<ComparePair>();
  const [differences, setDifferences] = useState<Snapshot & {
    direction: string; checked?: ReadonlySet<number>; changes?: DifferenceChanges;
  }>();
  const [afterSync, setAfterSync] = useState<Refresh>();
  const [refreshCount, setRefreshCount] = useState<number>();
  const [structure, setStructure] = useState<DataCompareBatchConfiguration>();
  const [transferDraft, setTransferDraft] = useState<ComparedTransferDraft>();
  const keyedTransfer = useComparedTransferKeys(setTransferDraft);
  const [splitReview, setSplitReview] = useState<SplitComparisons>();
  const [results, setResults] = useState<Map<ComparePair, Result>>(() => new Map());
  const [receiptTaskId, setReceiptTaskId] = useState<string>();
  const receipt = useWorkspace(state => state.tasks.find(task => task.id === receiptTaskId)?.dataSyncReceipt);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [catalogueError, setCatalogueError] = useState('');
  const [running, setRunning] = useState<readonly ComparePair[]>();
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [actions, setActions] = useState<BatchSyncAction[]>(['insert', 'update']);
  const [syncPreview, setSyncPreview] = useState<SyncPreview>();
  const connectionVersion = (versions: Record<string, number>) =>
    [versions[source.connectionId] ?? 0, versions[target.connectionId] ?? 0].join('/');
  const versions = useWorkspace(state => connectionVersion(state.connectionVersions));
  function temporaryCurrent(scope: Scopes & { versions: string }) {
    return scope.source === source && scope.target === target && scope.versions === connectionVersion(useWorkspace.getState().connectionVersions);
  }
  useEffect(() => {
    if (afterSync && (afterSync.source !== source || afterSync.target !== target || afterSync.versions !== versions ||
      afterSync.pairs.some(pair => !pairs.includes(pair)))) setAfterSync(undefined);
  }, [afterSync, source, target, versions, pairs]);
  const stalePreview = !!syncPreview?.temporary && (syncPreview.temporary.versions !== versions ||
    syncPreview.temporary.source !== source || syncPreview.temporary.target !== target);
  const [omitted, setOmitted] = useState<ReadonlySet<number>>(new Set());
  const [fieldMasks, setFieldMasks] = useState<ReadonlyMap<number, number[]>>(new Map());
  const [fieldSelectionStatus, setFieldSelectionStatus] = useState('');
  const [previewPage, setPreviewPage] = useState(0);
  const [rowFilter, setRowFilter] = useState(emptyPreviewFilter);
  const [valueDraft, setValueDraft] = useState<DataCompareValueDraft & { field?: string }>(emptyDataCompareValueDraft);
  const [candidateFilter, setCandidateFilter] = useState<BatchPreviewFilter>();
  const [remainingPreview, setRemainingPreview] = useState<PreviewFilters>();
  const [previousOffsets, setPreviousOffsets] = useState<number[]>([]);
  const [keepCandidateSelection, setKeepCandidateSelection] = useState(false);
  const [candidateSelectionStatus, setCandidateSelectionStatus] = useState('');
  const [reviewSelection, setReviewSelection] = useState(false);
  const [inspected, setInspected] = useState<number>();
  const [syncPhase, setSyncPhase] = useState<'preview' | 'apply'>();
  const [confirmation, setConfirmation] = useState('');
  const syncWork = useRef<{ taskId: string; phase: 'preview' | 'apply'; stopped?: boolean; sent?: boolean } | undefined>(undefined);
  const reviewSync = useRef<HTMLFieldSetElement>(null);
  const reviewDetail = useRef<HTMLFieldSetElement>(null);
  const reviewRows = useRef<HTMLDivElement>(null);
  const detailId = useId();
  const fieldNamesId = useId();
  const active = useRef<Active | undefined>(undefined);
  const applying = useRef(false);
  const mounted = useRef(false);
  const generation = useRef(0);
  const version = generation.current;
  const reportSave = useDataCompareReportSave();
  const hasOperation = () => active.current || applying.current || syncWork.current || reportSave.active.current;
  const busy = !!running || loadingProfile || !!syncPhase || reportSave.pending;
  const locked = busy || !!syncPreview || !!picker;
  useEffect(() => { if (syncPreview) reviewSync.current?.scrollIntoView({ block: 'center' }); }, [syncPreview]);
  useEffect(() => { if (inspected !== undefined) reviewDetail.current?.scrollIntoView({ block: 'nearest' }); }, [inspected]);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    if (!leftId || !leftDb || !rightId || !rightDb) return;
    let current = true;
    const requestVersion = generation.current;
    const leftScope = { connectionId: leftId, database: leftDb }, rightScope = { connectionId: rightId, database: rightDb };
    void readCatalogues(family, leftScope, rightScope).then(result => {
      if (!current || requestVersion !== generation.current) return;
      setCatalogues(result);
      if (seedPairs) {
        const missing = seedPairs.filter(pair => !result[0].includes(pair.source) || !result[1].includes(pair.target));
        // 传输回执的表对即使后来失效也属于待核对范围，导出时须能记录失败。
        setPairs(fixedReview ? seedPairs : seedPairs.filter(pair => !missing.includes(pair)));
        setExcludedSyncSources(new Set(seedExcluded));
        if (missing.length) {
          const message = readOnly && !previewImpacts ? text.missingReceiptPair : text.missing;
          setCatalogueError(missing.map(pair => message(pair.source, pair.target)).join(' '));
        }
        return;
      }
      if (result[0].includes(initialSource) && result[1].includes(initialTarget) &&
        (!sameCompareScope(leftScope, rightScope) || initialSource !== initialTarget)) {
        setExcludedSyncSources(new Set());
        setRemainingPreview(undefined);
        setPairs([{ source: initialSource, target: initialTarget, ...(initialMapping ? { mapping: initialMapping } : {}),
          ...(initialFilter ? { filter: initialFilter } : {}) }]);
      }
    }).catch(reason => {
      if (!current || requestVersion !== generation.current) return;
      setCatalogueError(errorMessage(reason));
      if (fixedReview && seedPairs) setPairs(seedPairs);
    });
    return () => { current = false; };
  }, [family, leftId, leftDb, rightId, rightDb, initialSource, initialTarget, initialMapping, initialFilter, seedPairs, seedExcluded, fixedReview, readOnly, previewImpacts]);

  const configuration = dataCompareBatchConfigurationSchema.safeParse({ family, source, target, pairs,
    ...(excludedSyncSources.size ? { excludedSyncSources: pairs.filter(pair => excludedSyncSources.has(pair.source)).map(pair => pair.source) } : {}) });
  const syncPairs = pairs.filter(pair => !excludedSyncSources.has(pair.source));
  const eligiblePairs = syncPairs.filter(pair => batchSyncActionsForPair(actions, pair.syncActions).length);
  const syncConfiguration = dataCompareBatchConfigurationSchema.safeParse({ family, source, target, pairs: syncPairs });
  const label = (scope: CompareScope) => {
    const name = connections.find(item => item.id === scope.connectionId)?.name ?? scope.connectionId;
    return family === 'sqlite' ? name : name + ' / ' + scope.database;
  };

  function setBatch(scopes: Scopes, mappings: ComparePair[], names: Catalogue, excludedSources: readonly string[] = []) {
    generation.current++;
    reportSave.clear();
    setScopes(scopes); setPairs(mappings); setCatalogues(names);
    setExcludedSyncSources(new Set(excludedSources)); setRemainingPreview(undefined);
    setResults(new Map()); setDraft({ source: '', target: '' }); setEditing(undefined);
    setCatalogueError(''); setError(''); setNotice(''); setActions(['insert', 'update']);
  }

  /** 先核对两侧表目录，任何失效映射都保留原工作区和已有结果。 */
  async function applyProfile(next: DataCompareBatchConfiguration) {
    if (!mounted.current || generation.current !== version || hasOperation() || syncPreview || next.family !== family) return false;
    applying.current = true; setLoadingProfile(true);
    try {
      const names = await readCatalogues(family, next.source, next.target);
      if (!mounted.current) return false;
      const missing = next.pairs.find(pair => !names[0].includes(pair.source) || !names[1].includes(pair.target));
      if (missing) throw Error(text.missing(missing.source, missing.target));
      for (const pair of next.pairs) {
        if (!pair.mapping && !pair.filter) continue;
        const targets = endpoints(next, pair);
        let columns: Catalogue;
        try {
          columns = await Promise.all([
            readDataCompareFields(family, targets.source), readDataCompareFields(family, targets.target),
          ]);
          if (pair.mapping) {
            mappedColumns(columns[0].map(name => ({ name })), pair.mapping, 'source');
            mappedColumns(columns[1].map(name => ({ name })), pair.mapping, 'target');
          }
        } catch (reason) { throw Error(text.invalidFields(pair.source, pair.target, errorMessage(reason))); }
        if (!mounted.current) return false;
        if (pair.filter) {
          const sourceColumn = compareFilterColumn(pair.filter, 'source');
          const targetColumn = compareFilterColumn(pair.filter, 'target');
          if (!columns[0].includes(sourceColumn)) throw Error(text.filterColumnMissing('左侧', sourceColumn));
          if (!columns[1].includes(targetColumn)) throw Error(text.filterColumnMissing('右侧', targetColumn));
        }
      }
      setBatch({ source: next.source, target: next.target }, next.pairs, names, next.excludedSyncSources);
      return true;
    } finally { applying.current = false; setLoadingProfile(false); }
  }

  function swap() {
    if (!catalogues || hasOperation() || syncPreview) return;
    // 同步范围跟随表对。换向后原右侧表名成为标记该表对的来源名。
    const excluded = pairs.filter(pair => excludedSyncSources.has(pair.source)).map(pair => pair.target);
    setBatch({ source: target, target: source }, pairs.map(reverseComparePair), [catalogues[1], catalogues[0]], excluded);
  }

  const used = (pair: ComparePair) => pairs.some(item => item.source === pair.source || item.target === pair.target);
  const pairedSources = new Set(pairs.map(pair => pair.source)), pairedTargets = new Set(pairs.map(pair => pair.target));
  const canAdd = !!draft.source && !!draft.target && (!sameScope || draft.source !== draft.target) && !used(draft);
  const append = (next: ComparePair[]) => {
    if (!next.length) { setNotice(text.noMatches); return; }
    if (next.length + pairs.length > batchPairLimit) { setNotice(text.limit); return; }
    generation.current++;
    reportSave.clear();
    setPairs([...pairs, ...next]); setNotice(''); setRemainingPreview(undefined);
  };
  function openPicker(kind: BatchSetting | 'subset') {
    if (hasOperation() || locked || kind === 'filter' && fixedReview) return;
    generation.current++;
    setPicker(kind);
  }
  function closePicker() {
    setPicker(undefined);
    const trigger = picker === 'columns' ? columnTrigger : picker === 'mapping' ? keyTrigger : picker === 'subset' ? subsetTrigger : filterTrigger;
    requestAnimationFrame(() => trigger.current?.focus());
  }
  const close = () => {
    if (picker) closePicker();
    else if (!hasOperation()) onClose();
  };

  /** 批量编辑只撤销改动表对的旧结果，保留其余配置和同步范围。已生成的写入预览不能中途换条件。 */
  function acceptPicker(kind: BatchSetting, next: ComparePair[]) {
    if (!mounted.current || picker !== kind || generation.current !== version || hasOperation() || syncPreview ||
      kind === 'filter' && fixedReview) return;
    const changed = pairs.filter((pair, index) => pair !== next[index]);
    if (!changed.length) return;
    generation.current++;
    setPairs(next);
    setResults(previous => resetSubsetResults(previous, changed));
    if (editing?.kind === (kind === 'columns' ? 'mapping' : kind) && changed.some(pair => pair.source === editing.table)) setEditing(undefined);
    reportSave.clear(); setRemainingPreview(undefined);
    const messages = { mapping: batchKeysZh, columns: batchColumnsZh, filter: batchFiltersZh };
    setError(''); setNotice(messages[kind].applied(changed.length)); closePicker();
  }

  function openStructure(tablePairs: readonly ComparePair[]) {
    if (!renderStructure || syncPreview || hasOperation()) return;
    if (tablePairs.length > subsetLimit(family, 'structure')) return openPicker('subset');
    const batch = comparisonTableBatch(family, source, target, tablePairs);
    if (batch) setStructure(batch); else setError(subsetZh.invalid);
  }

  function openTransfer(batch: DataCompareBatchConfiguration, keyed: boolean) {
    if (!renderTransfer || syncPreview || hasOperation()) return;
    if (batch.pairs.length > subsetLimit(family, 'transfer')) return openPicker('subset');
    try {
      if (keyed) keyedTransfer.check(batch);
      else setTransferDraft(comparedTransferDraft(batch));
      generation.current++;
    }
    catch (reason) { setError(errorMessage(reason)); }
  }

  /** 仅本次选择参与操作，原清单、表对顺序和未选表的配置均保留。回执核对仍然只能比较和导出。 */
  function applySubset(action: SubsetAction, checked: ReadonlySet<ComparePair>, rule?: SyncPolicyRule) {
    if (!mounted.current || picker !== 'subset' || generation.current !== version || hasOperation() || syncPreview) return;
    if (fixedReview && action !== 'compare' && action !== 'export' && action !== 'browse') return;
    const selected = orderedSubset(pairs, checked, subsetLimit(family, action));
    if (!selected.length) return;
    if (action === 'policy') {
      if (!rule) return;
      const plan = planSyncPolicy(pairs, excludedSyncSources, checked, rule);
      if ('issue' in plan || !plan.changed.size) return;
      generation.current++;
      setPairs(plan.pairs); setExcludedSyncSources(plan.excluded);
      setResults(previous => retainPolicyResults(previous, pairs, plan.pairs));
      setRemainingPreview(undefined); setError(''); setNotice(policy.applied(plan.changed.size));
      closePicker();
      return;
    }
    if (action === 'preview') {
      if (!temporarySyncPairs(pairs, excludedSyncSources, checked, actions).length) return;
      closePicker();
      void prepareSync(undefined, undefined, { checked: new Set(checked), source, target, versions });
      return;
    }
    if (action === 'structure') {
      closePicker(); openStructure(selected); return;
    }
    const batch = dataCompareBatchConfigurationSchema.safeParse({ family, source, target, pairs: selected });
    if (!batch.success) return;
    closePicker();
    if (action === 'transfer' || action === 'keyed') openTransfer(batch.data, action === 'keyed');
    else if (action === 'sync') {
      generation.current++;
      setExcludedSyncSources(new Set(pairs.filter(pair => !checked.has(pair)).map(pair => pair.source)));
      setRemainingPreview(undefined); setError(''); setNotice(subsetZh.applied(selected.length));
    } else void run(action, selected);
  }

  /** 返回比较时保留设置并确认两侧表仍存在，旧差异不能用于新预览。 */
  async function backToComparison(message: string) {
    generation.current++;
    applying.current = true; setLoadingProfile(true);
    setStructure(undefined); setTransferDraft(undefined); setResults(new Map()); setRemainingPreview(undefined); reportSave.clear();
    setError(''); setNotice(message); setCatalogues(undefined); setCatalogueError(''); setDraft({ source: '', target: '' });
    try {
      const names = await readCatalogues(family, source, target);
      if (!mounted.current) return;
      setCatalogues(names);
      const missing = pairs.filter(pair => !names[0].includes(pair.source) || !names[1].includes(pair.target));
      if (missing.length) setCatalogueError(missing.map(pair => text.missing(pair.source, pair.target)).join(' '));
    } catch (reason) { if (mounted.current) setCatalogueError(errorMessage(reason)); }
    finally { applying.current = false; if (mounted.current) setLoadingProfile(false); }
  }

  /** 明细刷新只重读原表对。暂存新统计，避免中途停止或报告超限时把两轮结果拼在一起。 */
  async function run(mode: 'compare' | 'export' | 'browse' = 'compare', selected = pairs, refresh?: Refresh) {
    if (hasOperation() || syncPreview || !dataCompareBatchConfigurationSchema.safeParse({ family, source, target, pairs: selected }).success) return;
    if (refresh && (mode !== 'browse' || !temporaryCurrent(refresh) ||
      refresh.pairs !== selected || selected.some(pair => !pairs.includes(pair)))) { setError(differenceText.changed); return; }
    const staged = refresh ? new Map<ComparePair, Result>() : undefined;
    generation.current++;
    const details = mode !== 'compare';
    const work: Active = { stopped: false };
    const report = details ? collectDataCompareBatchReport(undefined, !!transferScopes) : undefined;
    const checkConnections = () => {
      if (versions !== connectionVersion(useWorkspace.getState().connectionVersions)) {
        setResults(new Map());
        throw Error(differenceText.changed);
      }
    };
    active.current = work;
    setRunning(selected); setNotice(''); setError(''); reportSave.clear();
    // 结果以原表对对象为键。校验后的副本仅用于传输，比较必须使用清单中原对象。
    if (staged) setRefreshCount(0);
    else setResults(previous => resetSubsetResults(previous, selected));
    try {
      for (const pair of selected) {
        if (work.stopped || !mounted.current) break;
        checkConnections();
        work.taskId = uid();
        const targets = endpoints({ source, target }, pair);
        const verification = transferScopes?.get(pair.source);
        if (transferScopes && !verification) throw Error(text.missing(pair.source, pair.target));
        const compared = await compare(family, targets, work.taskId, details, fixedReview, verification)
          .then(output => ({ output }), reason => ({ error: errorMessage(reason) }));
        if (work.stopped || !mounted.current) break;
        checkConnections();
        const result: Result = 'error' in compared ? compared : {
          counts: compared.output.counts, equal: compared.output.equal, filterScope: compared.output.filterScope,
        };
        if (staged) { staged.set(pair, result); setRefreshCount(staged.size); }
        else setResults(previous => new Map(previous).set(pair, result));
        if (!report) continue;
        const describe = (endpoint: ComparePairEndpoints['source']) => ({
          connection: connections.find(item => item.id === endpoint.connectionId)?.name ?? '', database: endpoint.database, table: endpoint.table,
        });
        const scope = { source: describe(targets.source), target: describe(targets.target),
          ...(verification ? { transferScope: verification } : pair.filter ? { comparisonFilter: pair.filter } : {}) };
        const engine = family === 'mysql' ? 'mysql-family' : family;
        // 驱动错误只留在当前窗口，报告记录失败的表对与原比较范围。
        report.append('error' in compared ? { status: 'failed', ...scope, ...(verification ? { engine } : {}) } : {
          status: 'compared', report: captureDataCompareReport(compared.output, pair.mapping ?? [], compared.output.differences, {
            ...scope, engine, scope: { mode: 'filtered', kind: 'all', key: '' },
          }),
        });
      }
    } catch (reason) {
      const message = errorMessage(reason);
      if (mounted.current) setError(mode === 'browse' && message === reportText.batchBudget ? differenceText.budget : message);
      return;
    } finally {
      if (work.stopped) setNotice(text.cancelled);
      active.current = undefined;
      setRefreshCount(undefined);
      setRunning(undefined);
    }
    if (!work.stopped && mounted.current) {
      if (selected.length < pairs.length) setNotice(subsetZh.refreshed(selected.length, pairs.length - selected.length));
      if (mode === 'browse' && report) {
        const changes = refresh && reconcileDifferences(indexBatchDifferences(refresh.document),
          indexBatchDifferences(report.document), refresh.checked, refresh.submitted);
        if (staged) setResults(previous => new Map([...previous, ...staged]));
        setDifferences({ document: report.document, source, target, versions, direction: label(source) + ' → ' + label(target),
          pairs: selected, changes });
      }
      else if (report) await reportSave.save(report.document);
    }
  }

  function stop() {
    const work = active.current;
    if (!work || work.stopped || !work.taskId) return;
    work.stopped = true;
    const command = family === 'sqlite' ? 'sqlite.compareData.cancel' : family === 'postgresql' ? 'postgres.compareData.cancel' : 'mysql.compareData.cancel';
    void invoke(command, { taskId: work.taskId }).catch(reason => { if (active.current === work) setError(errorMessage(reason)); });
  }

  function forget(pair: ComparePair) {
    reportSave.clear();
    setResults(previous => {
      const next = new Map(previous);
      next.delete(pair);
      return next;
    });
  }

  /** 只有比较字段或筛选变化才需要重读差异。同步范围变化时清除旧写入预览。 */
  function updatePair(pair: ComparePair, next: ComparePair, keepComparison = false) {
    if (!mounted.current || generation.current !== version || hasOperation() || syncPreview) return;
    generation.current++;
    setPairs(pairs.map(item => item === pair ? next : item));
    if (keepComparison) setResults(previous => {
      const result = previous.get(pair);
      if (!result) return previous;
      const retained = new Map(previous);
      retained.delete(pair);
      retained.set(next, result);
      return retained;
    });
    else forget(pair);
    setRemainingPreview(undefined);
  }

  /** 同步勾选范围只用于写入预览，与临时选择的比较和导出范围相互独立。 */
  function setSyncIncluded(sources: readonly string[], included: boolean) {
    if (hasOperation() || syncPreview) return;
    setExcludedSyncSources(previous => {
      const next = new Set(previous);
      for (const name of sources) {
        if (included) next.delete(name);
        else next.add(name);
      }
      return next;
    });
    setError(''); setNotice(''); setRemainingPreview(undefined);
  }

  const networkDialect = family === 'postgresql' ? 'postgres' : 'mysql';
  const batchSyncText = family === 'sqlite' ? sqliteBatchSyncZh : family === 'postgresql' ? postgresBatchSyncZh : mysqlBatchSyncZh;
  const displayValue = useCallback((value: DataCompareDifferenceValue | undefined) => {
    if (value && typeof value === 'object' && value.type !== 'binary') return displaySqliteCompareValue(value);
    if (family === 'sqlite' && typeof value !== 'number' && typeof value !== 'boolean') return displaySqliteCompareValue(value);
    return displayServerCompareValue(value, networkDialect);
  }, [family, networkDialect]);
  const previewFilter = useMemo<BatchPreviewFilter>(() => {
    const condition = dataCompareValueCondition(valueDraft);
    if (!condition) return rowFilter;
    return { ...rowFilter, valueSearch: { ...condition, ...(valueDraft.field ? { field: valueDraft.field } : {}) } };
  }, [rowFilter, valueDraft]);
  const syncTables = useMemo(() => indexBatchPreview(syncPreview?.tables ?? []), [syncPreview]);
  const browsableTables = useMemo(() => syncTables.map(table => ({ ...table, rows: table.rows.filter(row => !row.outsideWindow) })), [syncTables]);
  // 核对清单始终取完整勾选范围，沿用原序号，并与普通浏览的筛选独立。
  const matchedTables = useMemo(() => reviewSelection
    ? syncTables.flatMap(table => {
      const rows = table.rows.filter(row => !omitted.has(row.ordinal));
      return rows.length ? [{ ...table, rows }] : [];
    })
    : filterBatchPreview(browsableTables, previewFilter, displayValue), [syncTables, browsableTables, previewFilter, displayValue, reviewSelection, omitted]);
  const filterActive = hasBatchPreviewFilter(previewFilter);
  const selected = syncTables.flatMap(item => item.rows.filter(row => !omitted.has(row.ordinal)).map(row => row.ordinal));
  const updateFields = [...fieldMasks].flatMap(([rowIndex, fields]) => omitted.has(rowIndex) ? [] : [{ rowIndex, fields }]);
  const selectionRequest = { selected, ...(updateFields.length ? { updateFields } : {}) };
  const selection = syncPreview && resolveBatchSyncSelection(syncPreview.tables, selected, selectionRequest.updateFields);
  const all = syncPreview && resolveBatchSyncSelection(syncPreview.tables);
  const outsideRows = syncTables.flatMap(table => table.rows.filter(row => row.outsideWindow));
  const outsideSelected = outsideRows.filter(row => !omitted.has(row.ordinal)).length;
  const loadedCandidates = (all?.rowCount ?? 0) - outsideRows.length;
  const allFit = !!all?.rowCount && !batchSyncSelectionIssue(all);
  const window = syncPreview?.window;
  const selectionIssue = selection && batchSyncSelectionIssue(selection);
  const navigationBlocked = keepCandidateSelection && !!selectionIssue;
  const detail = syncTables.flatMap(item => item.rows).find(row => row.ordinal === inspected);
  const updateChoices = detail?.cells.flatMap(cell => cell.updateField === undefined ? [] : [cell.updateField]) ?? [];
  const detailFields = detail && fieldMasks.get(detail.ordinal);
  const matchedRows = matchedTables.flatMap(item => item.rows);
  const writableNames = new Set(matchedRows.flatMap(row =>
    row.cells.flatMap(cell => cell.updateField === undefined ? [] : [cell.targetColumn])));
  const matching = matchedRows.map(row => row.ordinal);
  const unselectedRows = matchedRows.filter(row => omitted.has(row.ordinal));
  const unselectedMatches = unselectedRows.map(row => row.ordinal);
  const hiddenSelected = selected.length - (matching.length - unselectedMatches.length);
  const matchingFit = syncPreview && (filterActive || updateFields.length || outsideRows.length)
    ? !batchSyncSelectionIssue(resolveBatchSyncSelection(syncPreview.tables, [...selected, ...unselectedMatches], selectionRequest.updateFields)) : allFit;
  const budgetAdditions = !matchingFit && selection && !reviewSelection ? fillBatchPreviewBudget(unselectedRows, selection) : [];
  const pages = Math.max(1, Math.ceil(matching.length / batchSyncLimits.page));
  const pageStart = previewPage * batchSyncLimits.page;
  const pageOrdinals = matching.slice(pageStart, pageStart + batchSyncLimits.page);
  const pageSet = new Set(pageOrdinals);
  const tableLabel = (table: string) => family === 'sqlite' ? 'main.' + table : table;
  const candidateTables = syncPreview?.candidateTables ?? syncTables.map(item => item.table);

  const candidateFields = useMemo(() => {
    const names = new Set<string>();
    for (const table of syncTables) for (const row of table.rows) for (const cell of row.cells) names.add(cell.targetColumn);
    return [...names].sort();
  }, [syncTables]);
  const candidateValue = candidateFilter?.valueSearch;

  function changePreviewPage(page: number) {
    setPreviewPage(page);
    setInspected(undefined);
    if (reviewRows.current) reviewRows.current.scrollTop = 0;
  }

  function changePreviewFilter(filter: PreviewRowFilter) {
    setRowFilter(filter);
    setFieldSelectionStatus('');
    changePreviewPage(0);
  }

  function changePreviewValue(next: typeof valueDraft) {
    setValueDraft(next);
    setFieldSelectionStatus('');
    changePreviewPage(0);
  }

  function restorePreviewFilter({ valueSearch, ...filter }: BatchPreviewFilter) {
    setValueDraft(valueSearch ? { ...valueSearch, query: valueSearch.query ?? '' } : emptyDataCompareValueDraft);
    changePreviewFilter(filter);
  }

  function markPreviewRows(ordinals: number[], checked: boolean) {
    setOmitted(previous => {
      const next = new Set(previous);
      for (const ordinal of ordinals) { if (checked) next.delete(ordinal); else next.add(ordinal); }
      return next;
    });
    if (!checked && fieldMasks.size) setFieldMasks(previous => {
      const next = new Map(previous);
      for (const ordinal of ordinals) next.delete(ordinal);
      return next;
    });
    setConfirmation('');
    setFieldSelectionStatus('');
  }

  function selectMatchingFields(names: string[]) {
    if (!syncPreview || syncWork.current || reviewSelection) return;
    const request = planBatchFieldSelection(syncPreview.tables, matchedRows, selected, fieldMasks, names);
    if (request.issue !== undefined) { setFieldSelectionStatus(''); setError(request.issue); return; }
    if (request.added.length) markPreviewRows(request.added, true);
    if (request.added.length || request.adjusted) {
      setFieldMasks(request.masks);
      setConfirmation('');
    }
    setError('');
    setFieldSelectionStatus(batchUpdateFieldsZh.batchCompareRestrictedAdded(request.added.length, request.adjusted, request.remaining));
  }

  function changeUpdateField(field: number, checked: boolean) {
    if (!detail || omitted.has(detail.ordinal) || syncWork.current) return;
    const { ordinal } = detail;
    setFieldMasks(previous => {
      const next = new Map(previous), fields = toggleDataCompareUpdateField(updateChoices, previous.get(ordinal), field, checked);
      if (fields) next.set(ordinal, fields);
      else next.delete(ordinal);
      return next;
    });
    setConfirmation('');
    setFieldSelectionStatus('');
  }

  /** 只从本窗口仍有效的比较结果恢复勾选。根据原表对重算权限，不能把导出或只读核对转为写入。 */
  function previewDifferences(checked: ReadonlySet<number>) {
    if (!differences || fixedReview || syncPreview || hasOperation() || !mounted.current) return;
    const groups = selectedBatchDifferences(indexBatchDifferences(differences.document).groups, checked);
    const plan = differenceSyncPlan(groups, { pairs, actions, excluded: excludedSyncSources });
    if (!plan.valid || plan.size !== checked.size) { setError(differenceSelectionZh.invalid); return; }
    setDifferences({ ...differences, checked: new Set(checked) });
    void prepareSync(undefined, undefined, { source, target, checked: plan.checked, versions: differences.versions }, groups);
  }

  /** 换段、全量查找与分批提交后重读都沿用原临时选区。失效时停止，绝不能改为读取整批。 */
  async function prepareSync(resume?: PreviewFilters, navigation?: CandidateNavigation,
    temporary = navigation ? syncPreview?.temporary : resume?.temporary, details?: ReturnType<typeof selectedBatchDifferences>) {
    if (fixedReview || hasOperation() || (syncPreview && !navigation)) return;
    if ((details && (!temporary || !differences)) || (navigation && temporary?.differenceIds)) return;
    if (navigation && (navigationBlocked || !syncPreview)) return;
    const configuration = temporary ? dataCompareBatchConfigurationSchema.safeParse({ family, source, target,
      pairs: temporarySyncPairs(pairs, excludedSyncSources, temporary.checked, actions) }) : syncConfiguration;
    if (!configuration.success || !eligiblePairs.length || temporary && !temporaryCurrent(temporary)) {
      if (temporary) { setError(policy.stale); setRemainingPreview(undefined); }
      return;
    }
    const previousSelection = navigation && keepCandidateSelection && syncPreview && selected.length
      ? { previewId: syncPreview.previewId, ...selectionRequest } : undefined;
    const taskId = uid();
    generation.current++;
    syncWork.current = { taskId, phase: 'preview' }; setSyncPhase('preview');
    // 新读取会撤销原预览，失败或取消时也不能继续提交旧序号。
    setSyncPreview(undefined); setFieldMasks(new Map()); setFieldSelectionStatus(''); setCandidateSelectionStatus('');
    setError(''); setNotice(''); setConfirmation(''); reportSave.clear();
    try {
      const stopped = () => !mounted.current || syncWork.current?.taskId !== taskId || !!syncWork.current.stopped;
      if (details && temporary && differences) {
        const differenceIds = await identifyBatchDifferences(details, stopped);
        if (!differenceIds || stopped()) { setError(text.cancelled); return; }
        if (!temporaryCurrent(temporary)) { setError(policy.stale); return; }
        // 仅保留本轮明细作为写后复查依据，不能递归保存先前各轮的对照结果。
        const ordinals = new Map<string, number>();
        details.forEach((group, i) => group.rows.forEach((item, j) => ordinals.set(differenceIds[i][j], item.ordinal)));
        temporary = { ...temporary, differenceIds, baseline: { source, target, versions,
          document: differences.document, pairs: differences.pairs, ordinals } };
      }
      const selected = configuration.data;
      const request = { taskId, actions, ...(navigation ? { windowOffset: navigation.offset } : {}),
        ...(temporary?.differenceIds ? { differenceIds: temporary.differenceIds } : {}),
        ...(resume?.search ? { candidateFilter: resume.search } : {}), ...(previousSelection ? { previousSelection } : {}) };
      syncWork.current.sent = true;
      const preview = selected.family === 'sqlite'
        ? await invoke('sqlite.compareSync.batchPreview', { ...request, pairs: selected.pairs,
          sourceConnectionId: source.connectionId, targetConnectionId: target.connectionId })
        : await invoke(`${networkDialect}.compareData.batchPreview`, { ...request, pairs: selected.pairs, source, target });
      if (stopped()) { setError(text.cancelled); return; }
      if (temporary && !temporaryCurrent(temporary)) { setError(policy.stale); setRemainingPreview(undefined); return; }
      assertDifferencePreview(temporary?.differenceIds, preview?.tables ?? [], preview?.window);
      if (!resume || !preview) setRemainingPreview(undefined);
      if (preview) {
        const scope = resolveBatchSyncSelection(preview.tables);
        // 只恢复引擎从新快照中重新确认的勾选和字段序号，确认文字每次清空。
        const restored = new Set(preview.restoredSelection?.selected);
        const deselect = (resume && !temporary?.differenceIds) || preview.window || batchSyncSelectionIssue(scope);
        setOmitted(new Set(deselect ? Array.from({ length: scope.rowCount }, (_, index) => index).filter(index => !restored.has(index)) : []));
        setFieldMasks(new Map(preview.restoredSelection?.updateFields?.map(({ rowIndex, fields }) => [rowIndex, fields])));
        if (previousSelection) setCandidateSelectionStatus(batchSyncText.restoredCandidateSelection(restored.size, previousSelection.selected.length - restored.size));
        setPreviousOffsets(navigation?.previous ?? []);
        setCandidateFilter(resume?.search);
        restorePreviewFilter(resume?.filter ?? emptyPreviewFilter);
        setReviewSelection(false);
        setSyncPreview({ ...preview, temporary });
      } else setNotice(batchSyncText.noChanges);
    } catch (reason) {
      if (navigation && resume) setRemainingPreview({ ...resume, temporary });
      setError(errorMessage(reason));
    }
    finally { syncWork.current = undefined; setSyncPhase(undefined); }
  }

  async function applySync() {
    if (fixedReview || !syncPreview || !selection?.groups.length || selectionIssue || confirmation !== selection.confirmation || syncWork.current) return;
    if (syncPreview.temporary && !temporaryCurrent(syncPreview.temporary)) { setError(policy.stale); return; }
    const taskId = uid();
    setReceiptTaskId(taskId);
    setAfterSync(undefined);
    syncWork.current = { taskId, phase: 'apply' }; setSyncPhase('apply'); setError(''); setNotice('');
    try {
      const request = { previewId: syncPreview.previewId, confirmation, taskId, ...selectionRequest };
      const result = await invoke(family === 'sqlite' ? 'sqlite.compareSync.batchApply' : `${networkDialect}.compareData.batchApply`, request);
      if (result.outcome === 'committed') {
        const exact = syncPreview.temporary?.differenceIds;
        setNotice(batchSyncText.confirmed + ' · ' + result.message + (exact && updateFields.length ? ' ' + differenceText.partialFields : ''));
        if (exact && syncPreview.temporary) {
          const remaining = remainingDifferences(syncPreview.temporary, syncPreview.tables, omitted);
          setRemainingPreview(remaining ? { filter: emptyPreviewFilter, temporary: remaining } : undefined);
          const baseline = syncPreview.temporary.baseline;
          const scope = baseline && submittedDifferences(baseline.ordinals, syncPreview.tables, omitted);
          if (baseline && scope) setAfterSync({ ...baseline, ...scope });
        } else setRemainingPreview(omitted.size || updateFields.length || (window && window.total > selected.length - outsideSelected)
          ? { filter: previewFilter, search: candidateFilter, temporary: syncPreview.temporary } : undefined);
      } else { setRemainingPreview(undefined); setError(result.message); }
    } catch (reason) { setRemainingPreview(undefined); setError(errorMessage(reason)); }
    finally {
      syncWork.current = undefined; setSyncPhase(undefined); setSyncPreview(undefined); setDifferences(undefined); setConfirmation(''); setResults(new Map());
    }
  }

  function stopSyncPreview() {
    const work = syncWork.current;
    if (work?.phase !== 'preview' || work.stopped) return;
    work.stopped = true;
    if (work.sent) void invoke(family === 'sqlite' ? 'sqlite.compareData.cancel' : `${networkDialect}.compareData.cancel`, { taskId: work.taskId })
      .catch(reason => { if (syncWork.current === work) setError(errorMessage(reason)); });
  }

  if (differences && !syncPreview) return <DataCompareBatchDifferences document={differences.document} display={displayValue}
    changes={differences.changes} refresh={checked => void run('browse', differences.pairs, { ...differences, checked })}
    progress={running && text.progress(refreshCount ?? 0, running.length)} stop={stop} cancelled={notice === text.cancelled}
    error={error} clearError={() => setError('')}
    initialChecked={differences.checked} sync={fixedReview ? undefined : {
      pairs, excluded: excludedSyncSources, actions, pending: !!syncPhase, prepare: batchSyncText.prepare,
      cancel: stopSyncPreview, preview: previewDifferences,
    }}
    direction={differences.direction} stale={versions !== differences.versions} close={() => {
      if (hasOperation()) return;
      setError('');
      if (versions !== differences.versions) { setResults(new Map()); setNotice(differenceText.changed); }
      setDifferences(undefined);
    }}/>;
  if (structure && renderStructure) return <ComparedStructure batch={structure} pairs={fixedReview ? [] : pairs}
    render={renderStructure} back={update => {
      if (update) { setPairs(update.pairs); setEditing(undefined); }
      void backToComparison(update?.notice ?? text.returnedFromStructure);
    }}/>;
  if (keyedTransfer.review) return keyedTransfer.review;
  if (transferDraft && renderTransfer) return renderTransfer(transferDraft, () => void backToComparison(text.returnedFromTransfer));
  if (review) return renderPair(endpoints({ source, target }, review),
    () => { forget(review); setReview(undefined); });
  const splitDialog = readOnly && transferScopes && previewImpacts && seedPairs ? renderSplit : undefined;
  function openSplit() {
    if (!splitDialog || !previewImpacts || !seedPairs || locked || hasOperation() || !mounted.current || generation.current !== version ||
      versions !== connectionVersion(useWorkspace.getState().connectionVersions)) return;
    const snapshots = splitComparisons(family, pairs, results, previewImpacts, seedPairs);
    if (snapshots) setSplitReview(snapshots);
    else setError(transferSplitZh.stale);
  }
  return <Modal title={text.title} wide onClose={close}
    subdialog={splitReview && splitDialog?.(splitReview, () => setSplitReview(undefined), onClose)}>
    <div className="modal-content sqlite-data-compare">
      <p>{initialNotice ?? (seedPairs ? text.fromStructure : text.intro)} {text.scope}</p>
      {!fixedReview && <DataCompareProfiles area="batch" family={family} options={configuration.success ? configuration.data : undefined}
        disabled={locked} onApply={applyProfile}/>}
      {hasScope ? <div className="sqlite-data-compare-pair"><strong>{text.source}　{label(source)}</strong><strong>{text.target}　{label(target)}</strong></div> :
        <p>{text.chooseScope}</p>}
      {((hasScope && !catalogues && !catalogueError) || loadingProfile) && <p role="status">{text.loading}</p>}
      {catalogues && !fixedReview && <fieldset disabled={locked} className="sqlite-data-compare-endpoint">
        <div className="sqlite-data-compare-pair">
          {(['source', 'target'] as const).map((side, index) => <Field key={side} label={text[side]}>
            <select aria-label={text[side]} value={draft[side]} onChange={event => { generation.current++; setDraft({ ...draft, [side]: event.target.value }); }}>
              <option value="">—</option>{catalogues[index].map(name => <option key={name} disabled={pairs.some(pair => pair[side] === name)}>{name}</option>)}
            </select>
          </Field>)}
        </div>
        <button disabled={!canAdd || pairs.length >= batchPairLimit} onClick={() => { append([draft]); setDraft({ source: '', target: '' }); }}>{text.add}</button>
        <TablePairPicker catalogue={catalogues} capacity={batchPairLimit - pairs.length} sameScope={sameScope}
          allSources={catalogues[0]} allTargets={catalogues[1]}
          sources={catalogues[0].filter(name => !pairedSources.has(name))} targets={catalogues[1].filter(name => !pairedTargets.has(name))}
          postgres={family === 'postgresql'} disabled={locked}
          quick={{ label: text.match, pairs: () => suggestComparePairs(...catalogues, family === 'postgresql', sameScope).filter(pair => !used(pair)) }}
          append={next => { append(next); if (next.length) setDraft({ source: '', target: '' }); }}/>
      </fieldset>}
      {pairs.length > 1 && <div className="batch-key-tools">
        <button ref={subsetTrigger} type="button" disabled={locked} aria-expanded={picker === 'subset'}
          onClick={() => openPicker('subset')}>{subsetZh.open}</button>
        <button ref={keyTrigger} type="button" disabled={locked || pairs.every(pair => pair.mapping?.some(field => field.key))}
          aria-expanded={picker === 'mapping'} onClick={() => openPicker('mapping')}>{batchKeysZh.open}</button>
        <button ref={columnTrigger} type="button" disabled={locked} aria-expanded={picker === 'columns'}
          onClick={() => openPicker('columns')}>{batchColumnsZh.open}</button>
        {!fixedReview && <button ref={filterTrigger} type="button" disabled={locked}
          aria-expanded={picker === 'filter'} onClick={() => openPicker('filter')}>{batchFiltersZh.open}</button>}
      </div>}
      {picker === 'subset' && <DataCompareBatchSubset family={family} source={source} target={target} pairs={pairs}
        results={results} excluded={excludedSyncSources} actions={actions} fixed={fixedReview} transferReview={!!transferScopes}
        structure={!!renderStructure && !fixedReview} transfer={!!renderTransfer && !fixedReview}
        apply={applySubset} cancel={closePicker}/>}
      {picker === 'mapping' && <DataCompareBatchKeyPicker family={family} source={source} target={target} pairs={pairs}
        apply={selected => acceptPicker('mapping', applyBatchKeys(pairs, selected))} cancel={closePicker}/>}
      {picker === 'columns' && <DataCompareBatchColumnPicker family={family} source={source} target={target} pairs={pairs}
        fixed={fixedReview} apply={next => acceptPicker('columns', next)} cancel={closePicker}/>}
      {picker === 'filter' && !fixedReview && <DataCompareBatchFilterPicker family={family} source={source} target={target} pairs={pairs}
        apply={selected => acceptPicker('filter', applyBatchFilters(pairs, selected))} cancel={closePicker}/>}
      {!!pairs.length && <table aria-label={text.result}>
        {previewImpacts && <colgroup><col style={{ width: '17%' }}/><col style={{ width: '17%' }}/>
          <col style={{ width: '40%' }}/><col/></colgroup>}
        <thead><tr>{!fixedReview && <th>{batchSyncText.includeTable}</th>}<th>{text.source}</th><th>{text.target}</th><th>{text.result}</th>
          {!fixedReview && <th>{text.syncActions}</th>}<th>{text.review}</th></tr></thead>
        <tbody>{pairs.map(pair => {
          const result = results.get(pair);
          const planned = previewImpacts?.get(pair.source);
          const editor = editing?.table === pair.source ? editing.kind : undefined;
          const needsKey = pair.mapping && !pair.mapping.some(item => item.key);
          const tooManyFields = (pair.mapping?.length ?? 0) > dataCompareMappingLimit;
          const targets = endpoints({ source, target }, pair);
          return <Fragment key={pair.source}>
            <tr>{!fixedReview && <td><input type="checkbox" aria-label={batchSyncText.includePair(pair.source, pair.target)}
              checked={!excludedSyncSources.has(pair.source)} disabled={locked}
              onChange={event => setSyncIncluded([pair.source], event.target.checked)}/></td>}<td>{pair.source}</td><td>{pair.target}</td>
              <td>{planned && <div><span className={planned.deleted ? 'warning-text' : undefined}>
                {impact.modes[planned.mode]} · {impact.planned(planned)}
              </span></div>}{tooManyFields ? text.tooManyCompareFields(dataCompareMappingLimit) : needsKey ? text.needsKey : !result ? text.pending : 'error' in result ? <>{text.failed} · {result.error}</> :
                [text.equal + ' ' + result.equal, text.leftOnly + ' ' + result.counts['source-only'],
                  text.rightOnly + ' ' + result.counts['target-only'], text.different + ' ' + result.counts.different].join(' · ')}
                {result && 'counts' in result && result.filterScope && <p>{result.filterScope === 'either-side' ? dataCompareFilterScopeZh.matchedScope : dataCompareFilterScopeZh.independentScope}</p>}
              </td>
              {!fixedReview && <td><select aria-label={text.syncActionsForPair(pair.source, pair.target)} disabled={locked} value={pairActionKey(pair.syncActions)}
                onChange={event => updatePair(pair, { ...pair, syncActions: pairActionChoices.find(choice => pairActionKey(choice) === event.target.value) }, true)}>
                <option value="">{text.inheritSyncActions}</option>
                {pairActionChoices.map(choice => <option key={pairActionKey(choice)} value={pairActionKey(choice)}>
                  {choice.map(action => syncText[action]).join('、')}
                </option>)}
              </select></td>}
              <td>
                <button disabled={locked || needsKey || tooManyFields} onClick={() => { generation.current++; setReview(pair); }}>{text.review}</button>
                {renderStructure && result && 'error' in result && <button type="button" disabled={locked}
                  aria-label={text.comparePairStructure(pair.source, pair.target)} onClick={() => openStructure([pair])}>{text.compareTableStructure}</button>}
                <button disabled={locked} aria-expanded={editor === 'mapping'} onClick={() => {
                  generation.current++; setEditing(editor === 'mapping' ? undefined : { table: pair.source, kind: 'mapping' });
                }}>
                  {editor === 'mapping' ? text.finishFields : pair.mapping ? text.customFields(pair.mapping.length) : text.editFields}
                </button>
                {!fixedReview && <button disabled={locked} aria-expanded={editor === 'filter'} onClick={() => {
                  generation.current++; setEditing(editor === 'filter' ? undefined : { table: pair.source, kind: 'filter' });
                }}>{pair.filter ? text.configuredFilter(pair.filter.column, pair.filter.targetColumn) : text.editFilter}</button>}
                {!readOnly && <button disabled={locked} onClick={() => {
                  generation.current++; setPairs(pairs.filter(item => item !== pair)); forget(pair); setRemainingPreview(undefined);
                  setSyncIncluded([pair.source], true);
                  if (editor) setEditing(undefined);
                }}>{text.remove}</button>}
              </td>
            </tr>
            {editor === 'mapping' && <tr><td colSpan={fixedReview ? 4 : 6}>
              <section aria-label={text.fieldEditor(pair.source, pair.target)}>
                <h3>{text.fieldEditor(pair.source, pair.target)}</h3>
                <DataCompareMapping inline family={family} source={targets.source} target={targets.target}
                  mapping={pair.mapping ?? []} disabled={locked} change={mapping => updatePair(pair, { ...pair, mapping: mapping.length ? mapping : undefined })}/>
              </section>
            </td></tr>}
            {editor === 'filter' && <tr><td colSpan={6}>
              <section aria-label={text.filterEditor(pair.source, pair.target)}>
                <BatchPairFilterEditor family={family} initial={pair.filter} disabled={locked}
                  apply={filter => updatePair(pair, { ...pair, filter })}/>
              </section>
            </td></tr>}
          </Fragment>;
        })}</tbody>
      </table>}
      {!fixedReview && pairs.length > 0 && <fieldset className="sqlite-data-compare-endpoint" disabled={locked}>
        <legend>{batchSyncText.title}</legend>
        <p>{batchSyncText.hint}</p>
        <div className="check-row">
          <span>{batchSyncText.tableSelectionCount(syncPairs.length, pairs.length)}</span>
          {pairs.length > 1 && <>
            <button type="button" disabled={syncPairs.length === pairs.length}
              onClick={() => setSyncIncluded(pairs.map(pair => pair.source), true)}>{batchSyncText.includeAllTables}</button>
            <button type="button" disabled={!syncPairs.length}
              onClick={() => setSyncIncluded(pairs.map(pair => pair.source), false)}>{batchSyncText.excludeAllTables}</button>
          </>}
        </div>
        <div className="check-row">
          {batchSyncActions.map(action => <label key={action} className="check">
            <input type="checkbox" disabled={!syncPairs.length} checked={actions.includes(action)} onChange={event => {
              setActions(event.target.checked ? [...actions, action] : actions.filter(value => value !== action));
              setRemainingPreview(undefined);
            }}/>{syncText[action]}
          </label>)}
        </div>
        {eligiblePairs.length < syncPairs.length && <p>{text.eligibleSyncPairs(eligiblePairs.length)}</p>}
      </fieldset>}
      {selection && <fieldset ref={reviewSync} className="sqlite-data-compare-endpoint" disabled={!!syncPhase || stalePreview}>
        <legend>{batchSyncText.previewTitle}</legend>
        {syncPreview?.temporary?.differenceIds && <p className="warning-text">{differenceText.previewScope(all?.rowCount ?? 0)}</p>}
        {syncPreview?.temporary && (stalePreview ? <ErrorBox message={policy.stale}/> : <details>
          <summary className="warning-text">{policy.temporary(syncPreview.temporary.checked.size)}</summary>
          {orderedSubset(pairs, syncPreview.temporary.checked, batchPairLimit).map(pair =>
            <div key={pair.source}>{pair.source} → {pair.target}</div>)}
        </details>)}
        <p>{label(target)}　{selection.confirmation || batchSyncText.noneSelected}</p>
        <p>{batchSyncActions.map(action => syncText[action] + ' ' + selection.counts[action]).join(' · ')}</p>
        <p>{batchSyncText.selectionCount(selection.rowCount, all?.rowCount ?? 0)}{!!all?.rowCount && !allFit && ' · ' + batchSyncText.largePreview}</p>
        {outsideSelected > 0 && <p>{batchSyncText.selectedOutsideCandidates(outsideSelected)}</p>}
        {candidateSelectionStatus && <p role="status">{candidateSelectionStatus}</p>}
        {selectionIssue && <p role="alert">{selectionIssue}</p>}
        <button type="button" aria-pressed={reviewSelection} disabled={!selected.length && !reviewSelection}
          onClick={() => { setReviewSelection(!reviewSelection); changePreviewPage(0); }}>{batchSyncText.reviewSelection}</button>
        {reviewSelection ? <>
          <p>{batchSyncText.reviewHint}</p>
          <table aria-label={batchSyncText.reviewSummary}>
            <thead><tr><th scope="col">{batchSyncText.targetTable}</th>
              {batchSyncActions.map(action => <th key={action} scope="col">{syncText[action]}</th>)}
            </tr></thead>
            <tbody>{selection.groups.map(({ tableIndex, counts }) => {
              const table = syncTables[tableIndex].table;
              return <tr key={table}><th scope="row">{tableLabel(table)}</th>
                {batchSyncActions.map(action => <td key={action}>{counts[action]}</td>)}
              </tr>;
            })}</tbody>
          </table>
        </> : <>
          {(window || candidateFilter) && <label className="check"><input type="checkbox" checked={keepCandidateSelection}
            onChange={event => setKeepCandidateSelection(event.target.checked)}/>{batchSyncText.keepCandidateSelection}</label>}
          {candidateFilter && <p>{batchSyncText.candidateSearchMatches(window?.total ?? loadedCandidates, [
            candidateFilter.table && tableLabel(candidateFilter.table), candidateFilter.action && syncText[candidateFilter.action], candidateFilter.key.trim(),
            candidateFilter.changedField && [text.changedTargetField, candidateFilter.changedField].join(' '),
            candidateValue && [candidateValue.field || resultText.anyField, resultText.valueSides[candidateValue.side],
              resultText.valueModes[candidateValue.mode], candidateValue.query].filter(Boolean).join(' '),
          ].filter(Boolean).join(' · '))}</p>}
          {window && <>
            <p role="status">{window.start < window.end
              ? batchSyncText.candidateRange(window.start + 1, window.end, window.total)
              : batchSyncText.emptyCandidateRange(window.total)}</p>
            {window.oversized > 0 && <p>{batchSyncText.oversizedCandidates(window.oversized)}</p>}
            {(window.nextOffset !== undefined || previousOffsets.length > 0) && <div className="inline-field">
              {previousOffsets.length > 0 && <button type="button" disabled={navigationBlocked} onClick={() => void prepareSync({ filter: previewFilter, search: candidateFilter },
                { offset: previousOffsets.at(-1)!, previous: previousOffsets.slice(0, -1) })}>{batchSyncText.previousCandidates}</button>}
              {window.nextOffset !== undefined && <button type="button" disabled={navigationBlocked} onClick={() => void prepareSync({ filter: previewFilter, search: candidateFilter },
                { offset: window.nextOffset!, previous: [...previousOffsets, window.start] })}>{batchSyncText.nextCandidates}</button>}
            </div>}
          </>}
          <div className="sqlite-data-compare-pair">
            <Field label={batchSyncText.filterTable}>
              <select aria-label={batchSyncText.filterTable} value={previewFilter.table}
                onChange={event => changePreviewFilter({ ...rowFilter, table: event.target.value })}>
                <option value="">{batchSyncText.allTables}</option>
                {previewFilter.table && !candidateTables.includes(previewFilter.table) &&
                  <option value={previewFilter.table}>{tableLabel(previewFilter.table)}</option>}
                {candidateTables.map(table => <option key={table} value={table}>{tableLabel(table)}</option>)}
              </select>
            </Field>
            <Field label={batchSyncText.filterAction}>
              <select aria-label={batchSyncText.filterAction} value={previewFilter.action}
                onChange={event => {
                  const action = event.target.value as BatchPreviewFilter['action'];
                  changePreviewFilter({ ...rowFilter, action, changedField: !action || action === 'update' ? rowFilter.changedField : undefined });
                }}>
                <option value="">{batchSyncText.allActions}</option>
                {batchSyncActions.map(action => <option key={action} value={action}>{syncText[action]}</option>)}
              </select>
            </Field>
            <Field label={batchSyncText.filterKey}>
              <input aria-label={batchSyncText.filterKey} maxLength={dataCompareKeySearchLimit} value={previewFilter.key}
                onChange={event => changePreviewFilter({ ...rowFilter, key: event.target.value })}/>
            </Field>
            <Field label={text.changedTargetField}>
              <input aria-label={text.changedTargetField} list={fieldNamesId} maxLength={batchSyncTargetNameLimit}
                disabled={rowFilter.action === 'insert' || rowFilter.action === 'delete'} value={rowFilter.changedField ?? ''}
                onChange={event => changePreviewFilter({ ...rowFilter, changedField: event.target.value || undefined })}/>
            </Field>
          </div>
          <datalist id={fieldNamesId}>{candidateFields.map(field => <option key={field} value={field}/>)}</datalist>
          <DataCompareValueFilter draft={valueDraft} change={changePreviewValue} fieldControl={
            <Field label={text.valueTargetField}>
              <input aria-label={text.valueTargetField} list={fieldNamesId} maxLength={batchSyncTargetNameLimit}
                placeholder={resultText.anyField} value={valueDraft.field ?? ''}
                onChange={event => changePreviewValue({ ...valueDraft, field: event.target.value || undefined })}/>
            </Field>
          }/>
          {filterActive && <p>{batchSyncText.matches(matching.length)}
            {hiddenSelected > 0 && ' · ' + batchSyncText.hiddenSelected(hiddenSelected)}</p>}
          <BatchUpdateFieldPicker key={syncPreview?.previewId} names={writableNames}
            onChange={() => setFieldSelectionStatus('')} onApply={selectMatchingFields}/>
          {fieldSelectionStatus && <p role="status">{fieldSelectionStatus}</p>}
          <div className="check-row">
            <button type="button" disabled={!matchingFit || !unselectedMatches.length}
              onClick={() => markPreviewRows(unselectedMatches, true)}>{filterActive ? batchSyncText.selectMatches : batchSyncText.selectAll}</button>
            {!matchingFit && unselectedMatches.length > 0 && <button type="button" disabled={!budgetAdditions.length}
              onClick={() => markPreviewRows(budgetAdditions, true)}>{batchSyncText.fillBudget}</button>}
            <button type="button" disabled={!selected.length} onClick={() => markPreviewRows(selected, false)}>{batchSyncText.clearAll}</button>
            {pages > 1 && <button type="button" disabled={pageOrdinals.every(ordinal => !omitted.has(ordinal))}
              onClick={() => markPreviewRows(pageOrdinals, true)}>{batchSyncText.selectPage}</button>}
            {filterActive && <button type="button" onClick={() => restorePreviewFilter(emptyPreviewFilter)}>{batchSyncText.clearFilter}</button>}
            {(window || candidateFilter) && <button type="button" disabled={!filterActive || navigationBlocked}
              onClick={() => void prepareSync({ filter: previewFilter, search: previewFilter }, { offset: 0, previous: [] })}>{batchSyncText.searchAllCandidates}</button>}
            {candidateFilter && <button type="button" disabled={navigationBlocked} onClick={() => void prepareSync({ filter: emptyPreviewFilter },
              { offset: 0, previous: [] })}>{batchSyncText.resetCandidateSearch}</button>}
          </div>
        </>}
        <div className="sqlite-data-sync-preview-rows" ref={reviewRows}>
          {!matching.length && <p>{batchSyncText.noMatches}</p>}
          {matchedTables.flatMap(item => {
            const rows = item.rows.filter(row => pageSet.has(row.ordinal));
            if (!rows.length) return [];
            const checked = item.rows.some(row => !omitted.has(row.ordinal));
            const tableAction = filterActive ? (checked ? batchSyncText.clearTableMatches : batchSyncText.selectTableMatches)
              : (checked ? batchSyncText.clearTable : batchSyncText.selectTable);
            return <div key={item.table}>
              <strong>{tableLabel(item.table)}</strong>{' '}
              {!reviewSelection && <button type="button" aria-label={tableAction + ' ' + tableLabel(item.table)}
                onClick={() => markPreviewRows(item.rows.map(row => row.ordinal), !checked)}>{tableAction}</button>}
              <ul>{rows.map(row => <li key={row.ordinal}>
                <div className="sqlite-data-sync-preview-choice">
                  {reviewSelection ? <span>{syncText[row.action]}　{row.key.map(displayValue).join(' / ')}</span> : <label className="check"><input type="checkbox" checked={!omitted.has(row.ordinal)}
                    onChange={event => markPreviewRows([row.ordinal], event.target.checked)}/>
                    {syncText[row.action]}　{row.key.map(displayValue).join(' / ')}</label>}
                  <button type="button" aria-label={batchSyncText.details + ' ' + row.key.map(displayValue).join(' / ')}
                    aria-expanded={inspected === row.ordinal} aria-controls={inspected === row.ordinal ? detailId : undefined}
                    onClick={() => setInspected(inspected === row.ordinal ? undefined : row.ordinal)}>{batchSyncText.details}</button>
                  {reviewSelection && row.outsideWindow && <button type="button"
                    aria-label={batchSyncText.removeReviewedRow(row.key.map(displayValue).join(' / '))}
                    onClick={() => { markPreviewRows([row.ordinal], false); changePreviewPage(0); }}>{batchSyncText.unselectRow}</button>}
                  {fieldMasks.has(row.ordinal) && <small>{resultText.updateFieldSummary(
                    row.cells.flatMap(cell => cell.updateField !== undefined && fieldMasks.get(row.ordinal)?.includes(cell.updateField)
                      ? [cell.targetColumn] : []))}</small>}
                </div>
              </li>)}</ul>
            </div>;
          })}
        </div>
        {pages > 1 && <div className="sqlite-data-compare-pager">
          <button type="button" disabled={previewPage === 0} onClick={() => changePreviewPage(previewPage - 1)}>{batchSyncText.previousPage}</button>
          <span aria-live="polite">{batchSyncText.page(previewPage + 1, pages)}</span>
          <button type="button" disabled={previewPage + 1 === pages} onClick={() => changePreviewPage(previewPage + 1)}>{batchSyncText.nextPage}</button>
          <select aria-label={batchSyncText.jumpPage} value={previewPage} onChange={event => changePreviewPage(Number(event.target.value))}>
            {Array.from({ length: pages }, (_, index) => <option key={index} value={index}>{batchSyncText.page(index + 1, pages)}</option>)}
          </select>
        </div>}
        {detail && <fieldset id={detailId} ref={reviewDetail} className="sqlite-data-compare-endpoint">
          <legend>{batchSyncText.detailHeading}</legend>
          <p>{syncText[detail.action]}　{detail.key.map(displayValue).join(' / ')}</p>
          <table><thead><tr><th>{batchSyncText.field}</th><th>{batchSyncText.sourceValue}</th><th>{batchSyncText.targetValue}</th></tr></thead>
            <tbody>{detail.cells.map(cell => <tr key={cell.sourceColumn}>
              <th scope="row">{cell.sourceColumn}{cell.sourceColumn !== cell.targetColumn && ' → ' + cell.targetColumn}</th>
              <td><pre>{displayValue(cell.source)}</pre></td><td><pre>{displayValue(cell.target)}</pre></td>
            </tr>)}</tbody>
          </table>
          {updateChoices.length > 1 && !omitted.has(detail.ordinal) && <DataCompareUpdateFields locked={!!syncPhase}
            choice={{ choices: updateChoices, selected: detailFields ?? updateChoices, toggle: changeUpdateField }}
            name={field => detail.cells.find(cell => cell.updateField === field)!.targetColumn}/>}
        </fieldset>}
        <Field label={syncText.confirm}><input aria-label={syncText.confirm} disabled={!selected.length || !!selectionIssue} value={confirmation} onChange={event => setConfirmation(event.target.value)}/></Field>
      </fieldset>}
      {syncPhase && <p role="status">{syncPhase === 'preview' ? batchSyncText.prepare : batchSyncText.working}</p>}
      {catalogues && !pairs.length && <p>{text.noPairs}</p>}
      {running && <p role="status">{text.progress(refreshCount ?? running.filter(pair => results.has(pair)).length, running.length)}</p>}
      {notice && <p role="status">{notice}</p>}
      {!syncPreview && afterSync?.submitted && <div className="batch-key-tools">
        <button type="button" disabled={locked} onClick={() => void run('browse', afterSync.pairs, afterSync)}>
          {differenceText.verify(afterSync.submitted.size)}</button>
        <small className="muted">{differenceText.verifyHint(afterSync.pairs.length)}</small>
      </div>}
      {!syncPreview && <DataSyncReceiptSummary receipt={receipt}/>}
      {reportSave.status && <p role="status">{reportSave.status}</p>}
      <ErrorBox message={catalogueError || error}/>
      <ErrorBox message={reportSave.error}/>
    </div>
    {!picker && <footer className="modal-footer sqlite-data-sync-preview-choice">
      <button className="primary" disabled={locked || !configuration.success} onClick={() => void run()}>{text.run}</button>
      {!syncPreview && <button disabled={locked || !configuration.success} onClick={() => void run('browse')}>{differenceText.open}</button>}
      {!syncPreview && <button disabled={locked || !configuration.success} onClick={() => void run('export')}>
        {reportSave.pending ? reportText.saving : text.runAndExport}
      </button>}
      {splitDialog && <button type="button" disabled={locked || !results.size} onClick={openSplit}>{transferSplitZh.byComparison}</button>}
      {renderStructure && !syncPreview && <button type="button" disabled={locked || !configuration.success}
        onClick={() => openStructure(pairs)}>{text.comparePairedStructures}</button>}
      {renderTransfer && !syncPreview && <ComparedTransferButtons disabled={locked || !configuration.success} allowKeys={!fixedReview}
        start={keyed => { if (configuration.success) openTransfer(configuration.data, keyed); }}/>}
      {running && <button onClick={stop}>{text.cancel}</button>}
      {syncPhase === 'preview' && <button onClick={stopSyncPreview}>{text.cancel}</button>}
      {syncPreview ? <>
        <StructureScriptExport key={syncPreview.previewId + ':' + JSON.stringify(selectionRequest)} text={dataSyncSqlReviewZh}
          disabled={!!syncPhase || stalePreview || !selection?.groups.length || !!selectionIssue}
          save={() => invoke('dataSync.exportSqlReview', { mode: 'batch', family: family === 'sqlite' ? family : networkDialect,
            previewId: syncPreview.previewId, ...selectionRequest })}/>
        <button disabled={!!syncPhase} onClick={() => { setSyncPreview(undefined); setConfirmation(''); }}>
          {differences ? differenceText.backToDetails : batchSyncText.back}</button>
        <button className="danger" disabled={!!syncPhase || stalePreview || !selection?.groups.length || !!selectionIssue || confirmation !== selection.confirmation}
          onClick={() => void applySync()}>{batchSyncText.apply}</button>
      </> : !fixedReview && pairs.length > 0 && <>
        <button disabled={locked || !eligiblePairs.length || !syncConfiguration.success} onClick={() => void prepareSync()}>{batchSyncText.preview}</button>
        {remainingPreview && <button disabled={locked || !eligiblePairs.length || (!remainingPreview.temporary && !syncConfiguration.success)}
          onClick={() => void prepareSync(remainingPreview)}>{remainingPreview.temporary?.differenceIds
            ? differenceText.resume(remainingPreview.temporary.differenceIds.flat().length) : remainingPreview.temporary
            ? policy.resume(remainingPreview.temporary.checked.size) : batchSyncText.previewRemaining}</button>}
      </>}
      <span className="grow"/>
      {!fixedReview && <button disabled={locked || !catalogues} onClick={swap}>{profileText.swap}</button>}
      <button disabled={busy} onClick={close}>{returnLabel}</button>
    </footer>}
  </Modal>;
}
