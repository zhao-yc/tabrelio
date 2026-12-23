import type { SqliteTransferCompareScope } from '../../shared/transferCompareScope';
import { useEffect, useRef, useState } from 'react';
import { displaySqliteCompareValue as display, sqliteCompareKeyLabel } from '../../shared/dataCompareValues';
import { sqliteDataCompareLimits as limits, sqliteDataCompareZh as text, sqliteDataSyncLimits, sqliteDataSyncZh as syncText, type SqliteDataSyncPreview, type SqliteDataCompareOutput } from '../../shared/sqliteDataCompare';
import { sqliteNetworkCompareProfileSchema, type SqliteNetworkCompareInput, type SqliteNetworkCompareProfile, type SqliteNetworkCompareScope } from '../../shared/sqliteNetworkCompare';
import { isPostgresTableFiltered, type PostgresAdvancedTableFilter } from '../../shared/postgresTable';
import { reverseCompareFilter, sqliteCompareCondition, sqliteCompareFilterSchema, type DataComparePairFilter } from '../../shared/dataComparePairFilter';
import { dataCompareConfigurationSchema, type DataCompareConfiguration } from '../../shared/dataCompareProfiles';
import { dataCompareProfilesZh as profileText } from '../locales/dataCompareProfiles.zh-CN';
import { dataCompareReportZh as reportText } from '../../shared/dataCompareReport';
import { captureDataCompareReport, useDataCompareReportSave } from '../dataCompareReport';
import { DataCompareProfiles } from './DataCompareProfiles';
import { DataCompareMapping } from './DataCompareMapping';
import { reverseDataCompareMapping, type DataCompareMapping as Mapping } from '../../shared/dataCompareMapping';
import { dataCompareMappingZh as mappingText } from '../locales/dataCompareMapping.zh-CN';
import { DataCompareBatchDialog } from './DataCompareBatchDialog';
import { DataSyncReceiptSummary } from './DataSyncReceiptSummary';
import { useWorkspace } from '../store';
import { dataSyncSqlReviewZh } from '../../shared/dataSyncSqlReview';
import { StructureScriptExport } from './StructureScriptExport';
import { DataCompareResultControls, DataCompareUpdateFields, dataCompareDifferenceKinds as kinds, useDataCompareResultView } from './DataCompareResultControls';
import { dataCompareResultZh as resultText } from '../locales/dataCompareResult.zh-CN';
import { emptySqliteCompareFilter, SqliteCompareFilterFields } from './DataCompareFilterFields';
import { dataCompareBatchZh as batchText } from '../locales/dataCompareBatch.zh-CN';
import { comparisonTableBatch, type RenderComparedStructure } from '../structureDataCompare';
import { ComparedStructure } from './ComparedStructure';
import { comparedSingleTransfer, singleTransferBatch, comparedSqliteInboundTransfer, comparedSqliteOutboundTransfer, type ComparedTransferDraft, type RenderComparedTransfer } from '../comparedTableTransfer';
import { ComparedTransferButtons, useComparedTransferKeys } from './ComparedTransferKeys';
import type { DataCompareBatchConfiguration } from '../../shared/dataCompareBatch';
import { errorMessage, invoke, uid } from '../lib';
import { ErrorBox, Field, Modal } from './ui';
import { SqliteNetworkCompareFilters } from './SqliteNetworkCompareFilters';
import { SqliteNetworkCompareProfiles } from './SqliteNetworkCompareProfiles';
import { SqliteNetworkDirections } from './SqliteNetworkDirections';
import type { RenderSqliteNetworkStructure } from './SqliteNetworkStructureDialog';
import { resumeNetworkComparison } from '../sqliteNetworkStructure';
import type { SqliteTransferReview } from '../sqliteTransferReview';
import type { SqliteTransferFilterDraft } from './SqliteTransferFilter';
import { sqliteFilterDrafts, sqliteTableDraft } from '../sqliteTableBrowser';
import '../sqliteDataCompare.css';

const syncActions = { 'source-only': syncText.insert, 'target-only': syncText.delete, different: syncText.update };
type Selection = { connectionId: string; table: string };
type Connection = { id: string; name: string };

/** 两侧共用真实对象目录。连接切换时撤销之前的异步列表及表名。 */
export function SqliteCompareEndpoint({ label, connections, disabled, selection, change }: {
  label: string; connections: readonly Connection[]; disabled: boolean; selection: Selection; change(next: Selection): void;
}) {
  const [objects, setObjects] = useState<{ connectionId: string; names: string[] }>(), [loading, setLoading] = useState(false);
  const [catalogueError, setCatalogueError] = useState('');
  useEffect(() => {
    setCatalogueError('');
    if (!selection.connectionId) { setLoading(false); return; }
    let current = true;
    setLoading(true);
    const id = selection.connectionId;
    void invoke('metadata.objects', { connectionId: id, database: 'main' }).then(result => {
      if (current) setObjects({ connectionId: id, names: result.filter(item => item.kind === 'table').map(item => item.name) });
    }).catch(reason => { if (current) setCatalogueError(errorMessage(reason)); }).finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [selection.connectionId]);
  const names = objects?.connectionId === selection.connectionId ? objects.names : [];
  return <fieldset disabled={disabled} className="sqlite-data-compare-endpoint">
    <legend>{label}</legend>
    <Field label={text.connection}><select aria-label={label + text.connection} value={selection.connectionId} onChange={event => {
      const id = event.target.value;
      if (id === selection.connectionId) return;
      setObjects(undefined); change({ connectionId: id, table: '' });
    }}><option value="">—</option>{connections.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>
    <Field label={text.table}><select aria-label={label + text.table} disabled={!selection.connectionId || loading} value={selection.table}
      onChange={event => change({ ...selection, table: event.target.value })}><option value="">—</option>{selection.table && !names.includes(selection.table) && <option>{selection.table}</option>}{names.map(name => <option key={name}>{name}</option>)}</select></Field>
    <ErrorBox message={catalogueError}/>
  </fieldset>;
}

export function SqliteDataCompareDialog({ connections, onClose, initialPair, allowBatch, renderStructure, renderNetworkStructure, renderTransfer, transferScope, readOnly = false,
  networkReview, selectedNetworkTables = false, initialNetworkProfile, transferReview, onApplyNetworkProfile, onNetworkSideChange }: {
  connections: readonly Connection[]; onClose(): void;
  initialPair?: { source: Selection; target: Selection; mapping?: Mapping; filter?: DataComparePairFilter };
  /** 只有工作台入口可以扩展为多表清单，清单中的单表复核不能递归打开。 */
  allowBatch?: boolean;
  renderStructure?: RenderComparedStructure;
  renderNetworkStructure?: RenderSqliteNetworkStructure;
  renderTransfer?: RenderComparedTransfer;
  transferScope?: SqliteTransferCompareScope;
  readOnly?: boolean;
  networkReview?: SqliteNetworkCompareScope;
  selectedNetworkTables?: boolean;
  initialNetworkProfile?: SqliteNetworkCompareProfile;
  transferReview?: SqliteTransferReview;
  onNetworkSideChange?(side: SqliteNetworkCompareScope['sqliteSide']): void;
  onApplyNetworkProfile?(profile: SqliteNetworkCompareProfile): void;
}) {
  const fixedReview = readOnly || !!transferScope || !!networkReview;
  const initial = { connectionId: connections.length === 1 ? connections[0].id : '', table: '' };
  const [localSource, setSource] = useState<Selection>(initialPair?.source ?? initial), [localTarget, setTarget] = useState<Selection>(initialPair?.target ?? initial);
  // 跨库表对由选表页维护唯一方向，报告、传输和同步一律使用当前方向的端点。
  const [source, target] = !networkReview ? [localSource, localTarget] : networkReview.sqliteSide === 'source'
    ? [networkReview.sqlite, networkReview.network] : [networkReview.network, networkReview.sqlite];
  const initialNetwork = initialNetworkProfile ?? transferReview;
  const initialNetworkFilters = initialNetwork?.filters;
  const [batch, setBatch] = useState(false);
  const [structure, setStructure] = useState<DataCompareBatchConfiguration>();
  const [networkStructureOpen, setNetworkStructureOpen] = useState(false);
  const [transferDraft, setTransferDraft] = useState<ComparedTransferDraft>();
  const keyedTransfer = useComparedTransferKeys(setTransferDraft);
  const [mapping, setMapping] = useState<Mapping>(initialNetwork?.mapping ?? initialPair?.mapping ?? []);
  const [filter, setFilter] = useState(initialPair?.filter && 'value' in initialPair.filter ? initialPair.filter : emptySqliteCompareFilter);
  const [sqliteRange, setSqliteRange] = useState<SqliteTransferFilterDraft>(() => ({
    filters: sqliteFilterDrafts(initialNetworkFilters?.sqlite?.filters ?? [], uid), mode: initialNetworkFilters?.sqlite?.mode ?? 'and',
  }));
  const [serverRange, setServerRange] = useState<PostgresAdvancedTableFilter>(initialNetworkFilters?.network ?? { rules: [], mode: 'all' });
  const [matchFilteredKeys, setMatchFilteredKeys] = useState(initialNetworkProfile?.matchFilteredKeys === true);
  const [keysFrom, setKeysFrom] = useState(initialNetwork?.keysFrom);
  const targetKeysOnly = !!keysFrom && keysFrom === (networkReview?.sqliteSide === 'target' ? 'sqlite' : 'network');
  const hasNetworkRules = sqliteRange.filters.length > 0 || serverRange.rules.length > 0;
  const serverConditions = isPostgresTableFiltered(serverRange) ? serverRange : undefined;
  const hasActiveRules = !!serverConditions || sqliteRange.filters.some(rule => rule.enabled !== false);
  // 暂停全部条件时保留核对方式，删除全部条件后新范围从独立筛选开始。
  useEffect(() => { if (!hasNetworkRules) setMatchFilteredKeys(false); }, [hasNetworkRules]);
  const [readNetworkFilters, setReadNetworkFilters] = useState<SqliteNetworkCompareInput['filters']>();
  const [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const [output, setOutput] = useState<SqliteDataCompareOutput>();
  const view = useDataCompareResultView(output?.differences, display, limits.page, sqliteDataSyncLimits.selected, output?.syncUpdateFields);
  const targetField = (index: number) => mapping[index]?.target ?? output?.columns[index] ?? '';
  const reportSave = useDataCompareReportSave();
  const [receiptTaskId, setReceiptTaskId] = useState<string>();
  const receipt = useWorkspace(state => state.tasks.find(task => task.id === receiptTaskId)?.dataSyncReceipt);
  const { marked, page, pages, pageRows, detail: selected, setDetail: setSelected, goToPage } = view;
  const running = useRef<string | undefined>(undefined);
  const [preview, setPreview] = useState<SqliteDataSyncPreview>(), [confirmation, setConfirmation] = useState('');
  const [syncBusy, setSyncBusy] = useState(false), [syncStatus, setSyncStatus] = useState('');
  const syncRunning = useRef(false);
  const detail = useRef<HTMLDivElement>(null);
  // 展开原值时将详情滚入当前对话框，避免按钮有回执却被长列表挡住。
  useEffect(() => { if (selected) detail.current?.scrollIntoView({ block: 'nearest' }); }, [selected]);
  const configurationVersion = useRef(0);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const version = configurationVersion.current;
  const clear = (keepFilters = false) => {
    configurationVersion.current++;
    setOutput(undefined); setReadNetworkFilters(undefined); setError(''); view.reset(keepFilters); reportSave.clear();
    setPreview(undefined); setConfirmation(''); setSyncStatus(''); setReceiptTaskId(undefined);
  };
  const available = (side: Selection) => !!side.table && connections.some(profile => profile.id === side.connectionId);
  const distinct = available(source) && available(target) && (source.connectionId !== target.connectionId || source.table !== target.table);
  const ready = distinct && (!filter.targetColumn || !!filter.column) &&
    (mapping.some(item => item.key) || !networkReview && !mapping.length);
  const hasFilter = !!(filter.column || filter.targetColumn);
  const family = 'sqlite';
  const networkFamily = networkReview && ('family' in networkReview.network ? 'mysql' : 'postgresql');
  const fixedSqliteTarget = useWorkspace(state => networkReview?.sqliteSide === 'target' && state.connections.some(profile =>
    profile.id === networkReview.sqlite.connectionId && profile.dialect === 'sqlite' && profile.sqlite.readOnly));
  const networkTarget = networkReview?.sqliteSide === 'source';
  const syncFamily = networkTarget ? networkFamily === 'mysql' ? 'mysql' : 'postgres' : 'sqlite';
  const allowNetworkSync = selectedNetworkTables && !!networkReview && !readOnly && !fixedSqliteTarget;
  const allowSync = !fixedReview || allowNetworkSync;
  const describe = (endpoint: Selection, side: 'source' | 'target') => ({
    connection: connections.find(item => item.id === endpoint.connectionId)?.name ?? '',
    database: networkReview && networkReview.sqliteSide !== side ? networkReview.network.database : 'main', table: endpoint.table,
  });
  const configuration = dataCompareConfigurationSchema.safeParse({
    family, source: { ...source, database: 'main' }, target: { ...target, database: 'main' },
    ...(mapping.length ? { mapping } : {}),
    ...(hasFilter ? { filter } : {}),
  });
  const canConfigure = () => !running.current && !syncRunning.current && !reportSave.active.current && !preview && version === configurationVersion.current;

  /** 只有保存方案才转换停用的 SQLite 条件，避免未完成的草稿影响实际比较与传输。 */
  function sqliteConditions(includeDisabled = false) {
    if (!networkReview) return;
    const rules = includeDisabled ? sqliteRange.filters : sqliteRange.filters.filter(item => item.enabled !== false);
    if (!rules.length) return;
    const { filters, mode } = sqliteTableDraft(networkReview.sqlite, 1, sqliteRange.mode, rules, []);
    return { filters, mode };
  }

  function networkConditions(includeDisabled = false): SqliteNetworkCompareInput['filters'] {
    const sqlite = sqliteConditions(includeDisabled);
    // 网络库的分组以原规则序号引用条件，不能过滤数组后再套用原分组。
    const network = includeDisabled && serverRange.rules.length ? serverRange : serverConditions;
    if (sqlite || network) return { sqlite, network };
  }

  function networkProfile() {
    if (!networkReview || !ready) return;
    const { sqlite, network, sqliteSide } = networkReview;
    const pair = sqliteSide === 'source' ? { source: sqlite, target: network } : { source: network, target: sqlite };
    try {
      const filters = networkConditions(true);
      const parsed = sqliteNetworkCompareProfileSchema.safeParse({ ...pair, family: 'sqlite-network', sqliteSide, mapping, filters, keysFrom,
        ...(filters && matchFilteredKeys ? { matchFilteredKeys: true } : {}) });
      return parsed.success ? parsed.data : undefined;
    } catch { return undefined; }
  }

  /** 载入期间若用户已更改比较范围或开始同步预览，保留新的现场。 */
  function applyConfiguration(next: DataCompareConfiguration) {
    if (!mounted.current || !canConfigure() || next.family !== family) return false;
    setSource(next.source); setTarget(next.target); setMapping(next.mapping ?? []);
    setFilter(next.filter ?? emptySqliteCompareFilter);
    clear();
    return true;
  }

  const canSwap = networkReview ? selectedNetworkTables && !!onNetworkSideChange : !fixedReview;
  const swapReady = networkReview ? distinct : ready;
  /** 跨库筛选始终绑定原表。换向保留未完成的配对，但不复用旧目标的差异选择、同步快照或确认。 */
  function swap() {
    if (!canSwap || !canConfigure() || !swapReady) return;
    clear();
    setMapping(reverseDataCompareMapping(mapping));
    if (networkReview) {
      onNetworkSideChange?.(networkReview.sqliteSide === 'source' ? 'target' : 'source');
      setSyncStatus(batchText.swappedNetwork);
    } else {
      setSource(target); setTarget(source);
      setFilter(reverseCompareFilter(filter));
    }
  }

  async function compare() {
    if (!ready || !canConfigure()) return;
    const taskId = uid();
    const previousSelection = output?.syncSnapshotId && marked.size ? { snapshotId: output.syncSnapshotId, ...view.selectionForSync() } : undefined;
    running.current = taskId; setBusy(true); clear(!!output);
    try {
      const networkFilters = networkConditions();
      const next = networkReview ? await invoke('sqlite.compareNetworkData', { ...networkReview, taskId, mapping, filters: networkFilters, keysFrom,
        ...(networkFilters && matchFilteredKeys ? { matchFilteredKeys: true } : {}),
        ...(allowNetworkSync && (!networkFilters || matchFilteredKeys || keysFrom) ? { sync: true, previousSelection } : {}) }) :
        await invoke('sqlite.compareData', { source: { ...source, database: 'main' }, target: { ...target, database: 'main' }, taskId,
        ...sqliteCompareCondition(hasFilter ? filter : undefined), ...(mapping.length ? { mapping } : {}),
        ...(fixedReview ? { transferScope, readOnly: true } : previousSelection ? { previousSelection } : {}) });
      view.finishRefresh(output, next);
      setReadNetworkFilters(networkFilters);
      setOutput(next);
    }
    catch (reason) { setError(errorMessage(reason)); }
    finally { running.current = undefined; setBusy(false); }
  }
  const close = () => { if (!running.current && !syncRunning.current && !reportSave.active.current) onClose(); };

  function saveReport() {
    if (!output || !canConfigure()) return;
    return reportSave.save(captureDataCompareReport(output, mapping, view.visible, {
      engine: networkReview ? 'sqlite-network' : 'sqlite', source: describe(source, 'source'), target: describe(target, 'target'),
      ...(networkReview && readNetworkFilters ? { sqliteNetworkFilters: { ...readNetworkFilters, sqliteSide: networkReview.sqliteSide } } : {}),
      ...(transferScope ? { transferScope: { family: 'sqlite', range: transferScope } } : !networkReview && output.filterScope ? { comparisonFilter: filter } : {}),
      scope: view.review ? { mode: 'selected' } : { mode: 'filtered', ...view.filter },
    }));
  }
  async function previewSync() {
    if (!allowSync || !output?.syncSnapshotId || !marked.size || !canConfigure()) return;
    configurationVersion.current++;
    syncRunning.current = true; setSyncBusy(true); setError(''); setConfirmation('');
    try {
      const command = syncFamily === 'sqlite' ? 'sqlite.compareSync.preview' : `${syncFamily}.compareData.syncPreview` as const;
      setPreview(await invoke(command, { snapshotId: output.syncSnapshotId, ...view.selectionForSync() }));
    }
    catch (reason) { setError(errorMessage(reason)); }
    finally { syncRunning.current = false; setSyncBusy(false); }
  }
  async function applySync() {
    if (!allowSync || !output?.syncSnapshotId || !preview || confirmation !== preview.confirmation || syncRunning.current) return;
    const taskId = uid();
    syncRunning.current = true; setSyncBusy(true);
    try {
      const request = { previewId: preview.previewId, confirmation, taskId };
      const result = syncFamily === 'sqlite' ? await invoke('sqlite.compareSync.apply', request)
        : await invoke(`${syncFamily}.compareData.syncApply`, { ...request, snapshotId: output.syncSnapshotId });
      clear();
      if (result.outcome === 'committed') setSyncStatus(result.message); else setError(result.message);
    } catch (reason) { clear(); setError(errorMessage(reason)); }
    finally { setReceiptTaskId(taskId); syncRunning.current = false; setSyncBusy(false); }
  }
  const locked = busy || syncBusy || !!preview || reportSave.pending;
  const canSelect = fixedReview || !!output?.syncSnapshotId;
  const selectLabel = output?.syncSnapshotId ? syncText.select : reportText.selection;
  const keyTitle = mapping.length ? mappingText.keyLabel : text.keys;
  const profileOptions = onApplyNetworkProfile && networkProfile();
  if (networkStructureOpen && networkReview && renderNetworkStructure) return renderNetworkStructure(networkReview, mapping, result => {
    const rebound = resumeNetworkComparison(networkReview.sqliteSide, result);
    setMapping(rebound.mapping);
    setSqliteRange(range => ({ ...range, filters: rebound.sqliteFilters(range.filters) }));
    setServerRange(range => ({ ...range, rules: rebound.networkRules(range.rules) }));
    onNetworkSideChange?.(result.sqliteSide);
    clear(); setNetworkStructureOpen(false);
    setSyncStatus(networkReview.sqliteSide === result.sqliteSide ? batchText.returnedFromStructure : batchText.swappedNetwork);
  }, true);
  if (structure && renderStructure) return <ComparedStructure batch={structure} render={renderStructure}
    pairs={fixedReview ? [] : [{ source: source.table, target: target.table, mapping, filter }]} back={update => {
      const next = update?.pairs[0];
      if (next?.mapping) setMapping(next.mapping);
      if (next?.filter && 'value' in next.filter) setFilter(next.filter);
      clear(); setStructure(undefined); setSyncStatus(update?.notice ?? batchText.returnedFromStructure);
    }}/>;
  if (keyedTransfer.review) return keyedTransfer.review;
  if (transferDraft && renderTransfer) return renderTransfer(transferDraft, () => {
    clear(); setTransferDraft(undefined); setSyncStatus(batchText.returnedFromTransfer);
  });
  if (batch) return <DataCompareBatchDialog family={family} initial={{ source: { ...source, database: 'main' }, target: { ...target, database: 'main' },
    ...(mapping.length ? { mapping } : {}), filter: sqliteCompareFilterSchema.safeParse(filter).success ? filter : undefined }} connections={connections} onClose={() => setBatch(false)}
    renderStructure={renderStructure} renderTransfer={renderTransfer} renderPair={(pair, back) => <SqliteDataCompareDialog connections={connections} onClose={back} initialPair={pair} renderTransfer={renderTransfer}/>}/>;
  return <Modal title={networkReview ? batchText.sqliteNetworkTitle : text.title} wide onClose={close}>
    <div className="modal-content sqlite-data-compare">
      {transferReview && <>
        <p>{transferReview.affected === undefined ? batchText.creationSummary(transferReview.rows, transferReview.fields)
          : batchText.existingSummary(transferReview.rows, transferReview.affected, transferReview.fields)}</p>
        {!initialNetworkProfile && transferReview.mapping.length < transferReview.fields &&
          <p className="warning-text">{batchText.creationWideTable}</p>}
        {!mapping.some(field => field.key) && <p className="warning-text">{batchText.creationNeedsKey}</p>}
      </>}
      <p>{networkReview ? [!selectedNetworkTables && !transferReview && batchText.sqliteNetworkReceipt, batchText.sqliteNetworkScope].filter(Boolean).join(' ')
        : readOnly ? transferScope ? batchText.beforeTransfer : batchText.fromTransferReceipt : text.intro}</p>
      {networkReview ? <SqliteNetworkDirections source={describe(source, 'source')} target={describe(target, 'target')}
        disabled={!swapReady || locked} onSwap={canSwap ? swap : undefined}/> : <div className="sqlite-data-compare-pair">
        <SqliteCompareEndpoint label={text.source} connections={connections} disabled={locked || fixedReview} selection={source} change={next => { setSource(next); setMapping([]); clear(); }}/>
        <SqliteCompareEndpoint label={text.target} connections={connections} disabled={locked || fixedReview} selection={target} change={next => { setTarget(next); setMapping([]); clear(); }}/>
      </div>}
      {transferScope ? <p>{batchText.fromTransferScope}</p> : !fixedReview && <SqliteCompareFilterFields value={filter} disabled={locked} change={next => { setFilter(next); clear(); }}/>}
      {networkReview && <SqliteNetworkCompareFilters scope={networkReview} sqlite={sqliteRange} network={serverRange} disabled={locked}
        keysFrom={keysFrom} changeRange={next => { if (canConfigure()) { setKeysFrom(next); setMatchFilteredKeys(false); clear(); } }}
        changeSqlite={update => { if (canConfigure() && keysFrom !== 'network') { setSqliteRange(update); clear(); } }}
        changeNetwork={next => { if (!canConfigure() || keysFrom === 'sqlite') return false; setServerRange(next); clear(); return true; }}/>}
      {networkReview && !keysFrom && hasNetworkRules && <label>
        <input type="checkbox" checked={matchFilteredKeys} disabled={locked || !hasActiveRules} onChange={event => {
          if (canConfigure()) { setMatchFilteredKeys(event.target.checked); clear(); }
        }}/>{allowNetworkSync ? batchText.matchNetworkFilteredKeys : batchText.matchNetworkFilteredKeysReadOnly}
      </label>}
      {networkReview && !keysFrom && hasNetworkRules && !hasActiveRules && <p>{batchText.networkFiltersDisabled}</p>}
      {distinct && <DataCompareMapping key={JSON.stringify([source.connectionId, source.table, target.connectionId, target.table])}
        family={networkReview?.sqliteSide === 'target' ? networkFamily ?? family : family}
        targetFamily={networkReview?.sqliteSide === 'source' ? networkFamily : family}
        source={{ ...source, database: describe(source, 'source').database }} target={{ ...target, database: describe(target, 'target').database }}
        inline={!!networkReview}
        disabled={locked} mapping={mapping} change={next => { setMapping(next); clear(); }}/>}
      {!fixedReview && <DataCompareProfiles family={family} options={ready && configuration.success ? configuration.data : undefined}
        disabled={locked} onApply={applyConfiguration}/>}
      {onApplyNetworkProfile && ready && hasNetworkRules && !profileOptions && <p>{batchText.invalidNetworkProfile}</p>}
      {onApplyNetworkProfile && <SqliteNetworkCompareProfiles options={profileOptions} disabled={locked} reviewPair={selectedNetworkTables ? undefined : networkReview}
        current={() => mounted.current && canConfigure()} onApply={onApplyNetworkProfile}/>}
      <ErrorBox message={error}/>
      <ErrorBox message={reportSave.error}/>
      {reportSave.status && <p role="status">{reportSave.status}</p>}
      {busy && <p role="status">{text.running}</p>}
      {syncBusy && <p role="status">{syncText.working}</p>}
      {syncStatus && <p role="status">{syncStatus}</p>}
      <DataSyncReceiptSummary receipt={receipt}/>
      {output && <>
        {view.refreshStatus && <p role="status">{view.refreshStatus}</p>}
        {output.snapshot !== 'separate-engines' && <p>{output.snapshot === 'one-file' ? text.singleSnapshot : text.splitSnapshot}</p>}
        {output.filterScope && <p>{output.filterScope === 'either-side' ? text.matchedScope
          : networkReview ? batchText.networkCompareIndependent : text.independentScope}</p>}
        {output.sqliteNetworkKeyRange && <p>{output.sqliteNetworkKeyRange.side === 'source' ? batchText.sourceKeysResult : batchText.targetKeysResult}</p>}
        <p role="status">{keyTitle}　{output.keyColumns.join('，')}　{[[text.sourceRows, output.sourceRows], [text.targetRows, output.targetRows], [text.equal, output.equal], ...kinds.map(item => [text[item], output.counts[item]])].map(([label, count]) => label + ' ' + count).join(' · ')}</p>
        {output.syncSnapshotId ? <p>{networkReview && (networkTarget ? batchText.sqliteSourceSyncSnapshot : batchText.networkSyncSnapshot)} {mapping.length ? mappingText.sync : syncText.scope}　{syncText.count(marked.size)}</p> :
          allowSync && output.differences.length > 0 && (!networkReview || !readNetworkFilters || matchFilteredKeys || keysFrom) &&
            <p>{networkTarget ? batchText.sqliteSourceSyncUnavailable : networkReview ? syncText.unavailable : mapping.length ? mappingText.sqliteSyncUnavailable : syncText.unavailable}</p>}
        {preview && <fieldset disabled={syncBusy}>
          <legend>{syncText.preview}</legend>
          <p>{connections.find(item => item.id === target.connectionId)?.name}　{preview.confirmation}</p>
          <p>{syncText.insert} {preview.counts.insert} · {syncText.update} {preview.counts.update} · {syncText.delete} {preview.counts.delete}</p>
          <div className="sqlite-data-sync-preview-rows">
            <ul>{[...marked].map((row, index) => {
              const fields = view.updateFields.get(row);
              return <li key={index}>{syncActions[row.kind]}　{sqliteCompareKeyLabel(row.key)}
                {fields && <small>　{resultText.updateFieldSummary(fields.map(targetField))}</small>}</li>;
            })}</ul>
          </div>
          <Field label={syncText.confirm}><input aria-label={syncText.confirm} value={confirmation} onChange={event => setConfirmation(event.target.value)}/></Field>
        </fieldset>}
        <DataCompareResultControls view={view} labels={text} locked={locked} canSelect={canSelect}
          columns={output.columns.map((source, index) => ({ source, target: targetField(index) }))}/>
        {pageRows.length ? <>
          <table><thead><tr>{canSelect && <th>{selectLabel}</th>}<th>{text.kind}</th><th>{keyTitle}</th><th>{text.detail}</th></tr></thead>
            <tbody>{pageRows.map((row, index) => <tr key={index}>
              {canSelect && <td><input type="checkbox" aria-label={selectLabel + ' ' + sqliteCompareKeyLabel(row.key)}
                checked={marked.has(row)} disabled={locked || (!marked.has(row) && marked.size >= sqliteDataSyncLimits.selected)}
                onChange={event => view.mark([row], event.target.checked)}/></td>}
              <td>{text[row.kind]}</td><td className="sqlite-data-compare-key">{sqliteCompareKeyLabel(row.key)}</td>
              <td><button onClick={() => setSelected(row)}>{text.detail}</button></td>
            </tr>)}</tbody></table>
          <div className="sqlite-data-compare-pager"><button disabled={locked || !page} onClick={() => goToPage(page - 1)}>{text.prev}</button>
            <span>{page + 1} / {pages}</span>
            <button disabled={locked || page + 1 >= pages} onClick={() => goToPage(page + 1)}>{text.next}</button></div>
          {selected && <div ref={detail}><pre>{keyTitle}　{selected.key.map(display).join(' / ')}</pre><table aria-label={text.detail}><thead><tr><th>{text.field}</th><th>{text.source}</th><th>{text.target}</th></tr></thead>
            <tbody>{selected.cells.map(cell => <tr key={cell.column}><th>{output.columns[cell.column]}{mapping[cell.column] && ' → ' + mapping[cell.column].target}</th><td><pre>{display(cell.source)}</pre></td><td><pre>{display(cell.target)}</pre></td></tr>)}</tbody></table>
            <DataCompareUpdateFields choice={view.fieldChoice} name={targetField} locked={locked}/>
          </div>}
        </> : <p>{text.noDiff}</p>}
      </>}
    </div>
    <footer className="modal-footer sqlite-data-sync-preview-choice">
      <button className="primary" disabled={!ready || locked} onClick={() => void compare()}>{text.run}</button>
      {renderTransfer && (!networkReview || selectedNetworkTables) && !preview && <ComparedTransferButtons allowKeys={!fixedReview}
        disabled={locked || fixedSqliteTarget || targetKeysOnly || (networkReview ? !distinct || !mapping.length : !ready)} start={keyed => {
        // 右侧取键无法直接表达为左侧传输筛选，不能将范围意外扩大为左侧整表。
        if (!canConfigure() || targetKeysOnly) return;
        try {
          if (networkReview) {
            setTransferDraft(networkReview.sqliteSide === 'source'
              ? comparedSqliteOutboundTransfer(networkReview, mapping, sqliteConditions())
              : comparedSqliteInboundTransfer(networkReview, mapping, serverConditions));
          } else {
            const pair = { source: { ...source, database: 'main' }, target: { ...target, database: 'main' },
              mapping: mapping.length ? mapping : undefined, filter: hasFilter ? filter : undefined };
            if (keyed) keyedTransfer.check(singleTransferBatch(family, pair));
            else setTransferDraft(comparedSingleTransfer(family, pair));
          }
          // 迟到的方案载入不能替换已打开的传输窗口。
          configurationVersion.current++;
        }
        catch (reason) { setError(errorMessage(reason)); }
      }}/>}
      {renderNetworkStructure && networkReview && selectedNetworkTables && <button type="button" disabled={!distinct || locked} onClick={() => {
        if (canConfigure()) { configurationVersion.current++; setNetworkStructureOpen(true); }
      }}>{batchText.compareTableStructure}</button>}
      {renderStructure && !preview && <button type="button" disabled={!distinct || locked} onClick={() => {
        if (canConfigure()) setStructure(comparisonTableBatch(family, { ...source, database: 'main' }, { ...target, database: 'main' },
          [{ source: source.table, target: target.table }]));
      }}>{batchText.compareTableStructure}</button>}
      {busy && <button onClick={() => {
        if (running.current) void invoke('sqlite.compareData.cancel', { taskId: running.current }).catch(reason => setError(errorMessage(reason)));
      }}>{text.cancel}</button>}{preview ? <>
        <StructureScriptExport key={preview.previewId} text={dataSyncSqlReviewZh} disabled={syncBusy}
          save={() => invoke('dataSync.exportSqlReview', { mode: 'single', family: syncFamily, previewId: preview.previewId })}/>
        <button disabled={syncBusy} onClick={() => { setPreview(undefined); setConfirmation(''); }}>{syncText.back}</button>
        <button className="danger" disabled={syncBusy || confirmation !== preview.confirmation} onClick={() => void applySync()}>{syncText.apply}</button>
      </> : allowSync && output?.syncSnapshotId && <button disabled={locked || !marked.size} onClick={() => void previewSync()}>{syncText.preview}</button>}
      {output && !preview && <button disabled={locked} onClick={() => void saveReport()}>
        {reportSave.pending ? reportText.saving : view.review ? reportText.saveSelected : reportText.save}
      </button>}
      <span className="grow"/>
      {allowBatch && !fixedReview && <button disabled={locked} onClick={() => {
        if (!canConfigure()) return;
        if (hasFilter && !sqliteCompareFilterSchema.safeParse(filter).success) {
          setError(batchText.invalidFilter); return;
        }
        clear(); setBatch(true);
      }}>{batchText.open}</button>}
      {!fixedReview && <button disabled={!ready || locked} onClick={swap}>{profileText.swap}</button>}
      <button disabled={busy || syncBusy || reportSave.pending} onClick={close}>{transferReview ? batchText.finishCreationReview : networkReview
        ? selectedNetworkTables ? batchText.returnToNetworkTables : batchText.returnToReceiptBinding : text.close}</button></footer>
  </Modal>;
}
