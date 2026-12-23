import type { NetworkTransferCompareScope } from '../../shared/transferCompareScope';
import { useEffect, useRef, useState } from 'react';
import { displayServerCompareValue as display } from '../../shared/dataCompareValues';
import {
  postgresDataCompareLimits as limits, postgresDataCompareSchema, postgresDataCompareZh,
  postgresDataSyncLimits, postgresDataSyncZh as sync, type PostgresDataSyncPreview,
  type PostgresDataCompareEndpoint as Endpoint, type PostgresDataCompareOutput, type PostgresDataCompareRow,
} from '../../shared/postgresDataCompare';
import type { CellValue } from '../../shared/contracts';
import { mysqlDataCompareSchema, mysqlDataCompareZh, mysqlDataSyncZh } from '../../shared/mysqlDataCompare';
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
import { networkCompareFilterSchema, reverseCompareFilter, type DataComparePairFilter } from '../../shared/dataComparePairFilter';
import { emptyNetworkCompareFilter, NetworkCompareFilterFields } from './DataCompareFilterFields';
import { dataCompareBatchZh as batchText } from '../locales/dataCompareBatch.zh-CN';
import { comparisonTableBatch, type RenderComparedStructure } from '../structureDataCompare';
import { ComparedStructure } from './ComparedStructure';
import { comparedSingleTransfer, singleTransferBatch, type ComparedTransferDraft, type RenderComparedTransfer } from '../comparedTableTransfer';
import { ComparedTransferButtons, useComparedTransferKeys } from './ComparedTransferKeys';
import type { DataCompareBatchConfiguration } from '../../shared/dataCompareBatch';
import { errorMessage, invoke, uid } from '../lib';
import { ErrorBox, Field, Modal } from './ui';
import '../sqliteDataCompare.css';

type Connection = { id: string; name: string };
type Dialect = 'mysql' | 'postgres';
const compareLabels = { mysql: mysqlDataCompareZh, postgres: postgresDataCompareZh } as const;
const keyDisplays = { mysql: (value: CellValue) => display(value, 'mysql'), postgres: (value: CellValue) => display(value, 'postgres') };
const syncActions = { 'source-only': sync.insert, 'target-only': sync.delete, different: sync.update };

export function CompareEndpoint({ label, connections, disabled, value, change, dialect, showTable = true, viewLabel, fixedScope }: {
  label: string; connections: readonly Connection[]; disabled: boolean; dialect: Dialect; value: Endpoint; change(next: Endpoint): void; showTable?: boolean;
  viewLabel?: string; fixedScope?: boolean;
}) {
  const text = compareLabels[dialect], command = dialect === 'postgres' ? 'postgres.compareData.catalogue' : 'mysql.compareData.catalogue';
  const relationLabel = viewLabel ?? text.table;
  const { connectionId, database, table } = value;
  const [databases, setDatabases] = useState<{ id: string; items: string[] }>();
  const [tables, setTables] = useState<{ id: string; database: string; items: string[] }>();
  const [databaseError, setDatabaseError] = useState(''), [tableError, setTableError] = useState('');
  // 目录请求不接管导航。换连接或数据库后，迟到的目录不能覆盖当前选择。
  useEffect(() => {
    setDatabaseError('');
    if (!connectionId || fixedScope) return;
    let current = true;
    void invoke(command, { connectionId }).then(items => {
      if (current) setDatabases({ id: connectionId, items });
    }).catch(reason => { if (current) setDatabaseError(errorMessage(reason)); });
    return () => { current = false; };
  }, [connectionId, command, fixedScope]);
  useEffect(() => {
    setTableError('');
    if (!connectionId || !database || !showTable) return;
    let current = true;
    const catalogue = dialect === 'postgres' && viewLabel
      ? invoke('postgres.compareData.catalogue', { connectionId, database, views: true }) : invoke(command, { connectionId, database });
    void catalogue.then(items => {
      if (current) setTables({ id: connectionId, database, items });
    }).catch(reason => { if (current) setTableError(errorMessage(reason)); });
    return () => { current = false; };
  }, [connectionId, database, command, dialect, viewLabel, showTable]);
  const databaseItems = databases?.id === connectionId ? databases.items : [];
  const tableItems = tables?.id === connectionId && tables.database === database ? tables.items : [];
  return <fieldset disabled={disabled} className="sqlite-data-compare-endpoint">
    <legend>{label}</legend>
    <Field label={text.connection}><select aria-label={label + text.connection} value={connectionId} disabled={fixedScope} onChange={event => {
      if (event.target.value === connectionId) return;
      setDatabases(undefined); setTables(undefined); setDatabaseError(''); setTableError('');
      change({ connectionId: event.target.value, database: '', table: '' });
    }}><option value="">—</option>{connections.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>
    <Field label={text.database}><select aria-label={label + text.database} value={database} disabled={fixedScope || !databaseItems.length} onChange={event => {
      if (event.target.value === database) return;
      setTables(undefined); setTableError(''); change({ ...value, database: event.target.value, table: '' });
    }}><option value="">—</option>{database && !databaseItems.includes(database) && <option>{database}</option>}{databaseItems.map(name => <option key={name}>{name}</option>)}</select></Field>
    {showTable && <Field label={relationLabel}><select aria-label={label + relationLabel} value={table} disabled={!tableItems.length} onChange={event => change({ ...value, table: event.target.value })}>
      <option value="">—</option>{table && !tableItems.includes(table) && <option>{table}</option>}{tableItems.map(name => <option key={name}>{name}</option>)}
    </select></Field>}
    {databaseError && <ErrorBox message={databaseError}/>}
    {tableError && <ErrorBox message={tableError}/>}
  </fieldset>;
}

function keyLabel(row: PostgresDataCompareRow, dialect: Dialect) {
  const label = row.key.map(value => display(value, dialect)).join(' / ');
  return label.length <= 200 ? label : label.slice(0, 200) + '…';
}

export function ServerDataCompareDialog({ connections, onClose, initialPair, allowBatch, dialect, renderStructure, renderTransfer, transferScope, readOnly = false }: {
  connections: readonly Connection[]; onClose(): void; dialect: Dialect;
  initialPair?: { source: Endpoint; target: Endpoint; mapping?: Mapping; filter?: DataComparePairFilter };
  /** 只有工作台入口可以扩展为多表清单，清单中的单表复核不能递归打开。 */
  allowBatch?: boolean;
  renderStructure?: RenderComparedStructure;
  renderTransfer?: RenderComparedTransfer;
  transferScope?: NetworkTransferCompareScope;
  readOnly?: boolean;
}) {
  const fixedReview = readOnly || !!transferScope;
  const text = compareLabels[dialect], postgres = dialect === 'postgres';
  const initial = { connectionId: connections.length === 1 ? connections[0].id : '', database: '', table: '' };
  const [source, setSource] = useState<Endpoint>(initialPair?.source ?? initial), [target, setTarget] = useState<Endpoint>(initialPair?.target ?? initial);
  const [batch, setBatch] = useState(false);
  const [structure, setStructure] = useState<DataCompareBatchConfiguration>();
  const [transferDraft, setTransferDraft] = useState<ComparedTransferDraft>();
  const keyedTransfer = useComparedTransferKeys(setTransferDraft);
  const [mapping, setMapping] = useState<Mapping>(initialPair?.mapping ?? []);
  const [filter, setFilter] = useState(initialPair?.filter && 'text' in initialPair.filter ? initialPair.filter : emptyNetworkCompareFilter);
  const [report, setReport] = useState<PostgresDataCompareOutput>(), [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const view = useDataCompareResultView(report?.differences, keyDisplays[dialect], limits.page, postgresDataSyncLimits.selected, report?.syncUpdateFields);
  const targetField = (index: number) => mapping[index]?.target ?? report?.columns[index].name ?? '';
  const reportSave = useDataCompareReportSave();
  const [receiptTaskId, setReceiptTaskId] = useState<string>();
  const receipt = useWorkspace(state => state.tasks.find(task => task.id === receiptTaskId)?.dataSyncReceipt);
  const { marked, page, pages, pageRows, detail: selected, setDetail: setSelected, goToPage } = view;
  const [preview, setPreview] = useState<PostgresDataSyncPreview>(), [confirmation, setConfirmation] = useState('');
  const [syncBusy, setSyncBusy] = useState(false), [syncStatus, setSyncStatus] = useState('');
  const syncing = useRef(false);
  const task = useRef<{ id: string; cancelled: boolean } | undefined>(undefined);
  const detail = useRef<HTMLDivElement>(null);
  const review = useRef<HTMLFieldSetElement>(null);
  useEffect(() => { if (selected) detail.current?.scrollIntoView({ block: 'nearest' }); }, [selected]);
  // 用户可能从长列表底部打开预览，先让操作清单和准确目标进入可视区。
  useEffect(() => { if (preview) review.current?.scrollIntoView({ block: 'center' }); }, [preview]);
  const configurationVersion = useRef(0);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const version = configurationVersion.current;
  const clear = (keepFilters = false) => {
    configurationVersion.current++;
    setReport(undefined); setError(''); view.reset(keepFilters); reportSave.clear();
    setPreview(undefined); setConfirmation(''); setSyncStatus(''); setReceiptTaskId(undefined);
  };
  const distinct = [source, target].every(side => side.table && connections.some(profile => profile.id === side.connectionId)) &&
    (source.connectionId !== target.connectionId || source.database !== target.database || source.table !== target.table) &&
    (!(filter.text || filter.targetColumn) || !!filter.column);
  const ready = distinct && (!mapping.length || mapping.some(item => item.key));
  const family = postgres ? 'postgresql' : 'mysql';
  const options = { source, target, ...((filter.text || filter.targetColumn) ? { filter } : {}), ...(mapping.length ? { mapping } : {}) };
  const configuration = dataCompareConfigurationSchema.safeParse({ family, ...options });
  const canConfigure = () => !task.current && !syncing.current && !reportSave.active.current && !preview && version === configurationVersion.current;

  /** 载入期间若用户已更改比较范围或开始同步预览，保留新的现场。 */
  function applyConfiguration(next: DataCompareConfiguration) {
    if (!mounted.current || !canConfigure() || next.family !== family) return false;
    setSource(next.source); setTarget(next.target); setMapping(next.mapping ?? []);
    setFilter(next.filter ?? emptyNetworkCompareFilter);
    clear();
    return true;
  }

  function swap() {
    if (!canConfigure() || !ready) return;
    setSource(target); setTarget(source);
    setMapping(reverseDataCompareMapping(mapping));
    setFilter(reverseCompareFilter(filter));
    clear();
  }

  async function compare() {
    if (!ready || !canConfigure()) return;
    if (filter.targetColumn && !filter.text) { setError(batchText.invalidFilter); return; }
    const previousSelection = report?.syncSnapshotId && marked.size ? { snapshotId: report.syncSnapshotId, ...view.selectionForSync() } : undefined;
    const parsed = (postgres ? postgresDataCompareSchema : mysqlDataCompareSchema).safeParse({ ...options, taskId: uid(),
      ...(fixedReview ? { transferScope, readOnly: true } : previousSelection ? { previousSelection } : {}) });
    if (!parsed.success) { setError(errorMessage(parsed.error)); return; }
    const active = { id: parsed.data.taskId, cancelled: false };
    task.current = active; setBusy(true); clear(!!report);
    try {
      const result = await invoke(postgres ? 'postgres.compareData' : 'mysql.compareData', parsed.data);
      if (!active.cancelled) {
        view.finishRefresh(report, result);
        setReport(result);
      } else setError(text.cancelled);
    } catch (reason) { setError(errorMessage(reason)); }
    finally { task.current = undefined; setBusy(false); }
  }
  function cancel() {
    const active = task.current;
    if (!active || active.cancelled) return;
    active.cancelled = true;
    void invoke(postgres ? 'postgres.compareData.cancel' : 'mysql.compareData.cancel', { taskId: active.id }).catch(reason => {
      if (task.current === active) { active.cancelled = false; setError(errorMessage(reason)); }
    });
  }
  function saveReport() {
    if (!report || !canConfigure()) return;
    const describe = (side: Endpoint) => ({ connection: connections.find(item => item.id === side.connectionId)?.name ?? '', database: side.database, table: side.table });
    return reportSave.save(captureDataCompareReport(report, mapping, view.visible, {
      engine: postgres ? 'postgresql' : 'mysql-family', source: describe(source), target: describe(target),
      ...(transferScope ? { transferScope: { family: 'network', range: transferScope } } : report.filterScope ? { comparisonFilter: filter } : {}),
      scope: view.review ? { mode: 'selected' } : { mode: 'filtered', ...view.filter },
    }));
  }

  async function previewSync() {
    if (fixedReview || !report?.syncSnapshotId || !marked.size || !canConfigure()) return;
    configurationVersion.current++;
    syncing.current = true; setSyncBusy(true); setError(''); setConfirmation('');
    try { setPreview(await invoke(postgres ? 'postgres.compareData.syncPreview' : 'mysql.compareData.syncPreview',
      { snapshotId: report.syncSnapshotId, ...view.selectionForSync() })); }
    catch (reason) { setError(errorMessage(reason)); }
    finally { syncing.current = false; setSyncBusy(false); }
  }
  async function applySync() {
    if (fixedReview || !report?.syncSnapshotId || !preview || confirmation !== preview.confirmation || syncing.current) return;
    const taskId = uid();
    syncing.current = true; setSyncBusy(true);
    try {
      const result = await invoke(postgres ? 'postgres.compareData.syncApply' : 'mysql.compareData.syncApply', {
        snapshotId: report.syncSnapshotId, previewId: preview.previewId, taskId, confirmation,
      });
      clear();
      if (result.outcome === 'committed') setSyncStatus(result.message); else setError(result.message);
    } catch (reason) { clear(); setError(errorMessage(reason)); }
    finally { setReceiptTaskId(taskId); syncing.current = false; setSyncBusy(false); }
  }
  const locked = busy || syncBusy || !!preview || reportSave.pending;
  const canSelect = fixedReview || !!report?.syncSnapshotId;
  const selectLabel = fixedReview ? reportText.selection : sync.select;
  const keyTitle = mapping.length ? mappingText.keyLabel : text.key;
  const close = () => { if (!task.current && !syncing.current && !reportSave.active.current) onClose(); };
  if (structure && renderStructure) return <ComparedStructure batch={structure} render={renderStructure}
    pairs={fixedReview ? [] : [{ source: source.table, target: target.table, mapping, filter }]} back={update => {
      const next = update?.pairs[0];
      if (next?.mapping) setMapping(next.mapping);
      if (next?.filter && 'text' in next.filter) setFilter(next.filter);
      clear(); setStructure(undefined); setSyncStatus(update?.notice ?? batchText.returnedFromStructure);
    }}/>;
  if (keyedTransfer.review) return keyedTransfer.review;
  if (transferDraft && renderTransfer) return renderTransfer(transferDraft, () => {
    clear(); setTransferDraft(undefined); setSyncStatus(batchText.returnedFromTransfer);
  });
  if (batch) return <DataCompareBatchDialog family={family} initial={{ source, target, ...(mapping.length ? { mapping } : {}),
    filter: networkCompareFilterSchema.safeParse(filter).success ? filter : undefined }} connections={connections} onClose={() => setBatch(false)}
    renderStructure={renderStructure} renderTransfer={renderTransfer} renderPair={(pair, back) => <ServerDataCompareDialog dialect={dialect} connections={connections} onClose={back} initialPair={pair} renderTransfer={renderTransfer}/>}/>;
  return <Modal title={text.title} wide onClose={close}>
    <div className="modal-content sqlite-data-compare">
      <p>{readOnly ? transferScope ? batchText.beforeTransfer : batchText.fromTransferReceipt : text.intro}</p>
      <div className="sqlite-data-compare-pair">
        <CompareEndpoint dialect={dialect} label={text.source} connections={connections} disabled={locked || fixedReview} value={source} change={next => { setSource(next); setMapping([]); clear(); }}/>
        <CompareEndpoint dialect={dialect} label={text.target} connections={connections} disabled={locked || fixedReview} value={target} change={next => { setTarget(next); setMapping([]); clear(); }}/>
      </div>
      {transferScope ? <p>{batchText.fromTransferScope}</p> : !readOnly && <NetworkCompareFilterFields value={filter} labels={text} disabled={locked} change={next => { setFilter(next); clear(); }}/>}
      {distinct && <DataCompareMapping key={JSON.stringify([source.connectionId, source.database, source.table, target.connectionId, target.database, target.table])} family={family} source={source} target={target}
        disabled={locked} mapping={mapping} change={next => { setMapping(next); clear(); }}/>}
      {!fixedReview && <DataCompareProfiles family={family} options={ready && configuration.success ? configuration.data : undefined}
        disabled={locked} onApply={applyConfiguration}/>}
      <ErrorBox message={error}/>
      <ErrorBox message={reportSave.error}/>
      {reportSave.status && <p role="status">{reportSave.status}</p>}
      {busy && <p role="status">{text.running}</p>}
      {syncBusy && <p role="status">{sync.working}</p>}
      {syncStatus && <p role="status">{syncStatus}</p>}
      <DataSyncReceiptSummary receipt={receipt}/>
      {report && <>
        {view.refreshStatus && <p role="status">{view.refreshStatus}</p>}
        <p>{report.sharedSnapshot ? text.shared : text.split}</p>
        {report.filterScope && <p>{report.filterScope === 'either-side' ? text.matchedScope : text.independentScope}</p>}
        <p role="status">{keyTitle}　{report.keyColumns.join('，')}　{[[text.sourceRows, report.sourceRows], [text.targetRows, report.targetRows], [text.equal, report.equal], ...kinds.map(item => [text[item], report.counts[item]])].map(([label, count]) => label + ' ' + count).join(' · ')}</p>
        {report.syncSnapshotId ? <p>{mapping.length ? mappingText.sync : postgres ? sync.scope : mysqlDataSyncZh.scope}　{sync.count(marked.size)}</p> :
          !fixedReview && report.differences.length > 0 && <p>{mapping.length ? (postgres ? mappingText.postgresSyncUnavailable : mappingText.mysqlSyncUnavailable) :
            postgres ? sync.unavailable : mysqlDataSyncZh.unavailable}</p>}
        {preview && <fieldset ref={review} disabled={syncBusy}>
          <legend>{sync.preview}</legend>
          <p>{connections.find(item => item.id === target.connectionId)?.name}　{preview.confirmation}</p>
          <p>{sync.insert} {preview.counts.insert} · {sync.update} {preview.counts.update} · {sync.delete} {preview.counts.delete}</p>
          <div className="sqlite-data-sync-preview-rows">
            <ul>{[...marked].map((row, index) => {
              const fields = view.updateFields.get(row);
              return <li key={index}>{syncActions[row.kind]}　{keyLabel(row, dialect)}
                {fields && <small>　{resultText.updateFieldSummary(fields.map(targetField))}</small>}</li>;
            })}</ul>
          </div>
          <Field label={sync.confirm}><input aria-label={sync.confirm} value={confirmation} onChange={event => setConfirmation(event.target.value)}/></Field>
        </fieldset>}
        <DataCompareResultControls view={view} labels={text} locked={locked} canSelect={canSelect}
          columns={report.columns.map(({ name: source }, index) => ({ source, target: targetField(index) }))}/>
        {pageRows.length ? <>
          <table><thead><tr>{canSelect && <th>{selectLabel}</th>}<th>{text.kind}</th><th>{keyTitle}</th><th>{text.details}</th></tr></thead>
            <tbody>{pageRows.map((row, index) => <tr key={index}>
              {canSelect && <td><input type="checkbox" aria-label={selectLabel + ' ' + keyLabel(row, dialect)} checked={marked.has(row)}
                disabled={locked || (!marked.has(row) && marked.size >= postgresDataSyncLimits.selected)}
                onChange={event => view.mark([row], event.target.checked)}/></td>}
              <td>{text[row.kind]}</td><td className="sqlite-data-compare-key">{keyLabel(row, dialect)}</td>
              <td><button onClick={() => setSelected(row)}>{text.details}</button></td>
            </tr>)}</tbody>
          </table>
          <div className="sqlite-data-compare-pager">
            <button disabled={locked || !page} onClick={() => goToPage(page - 1)}>{text.prev}</button>
            <span>{page + 1} / {pages}</span>
            <button disabled={locked || page + 1 >= pages} onClick={() => goToPage(page + 1)}>{text.next}</button>
          </div>
          {selected && <div ref={detail} role="group" aria-label={text.details}>
            <h3>{text.details}</h3><pre>{selected.key.map(value => display(value, dialect)).join(' / ')}</pre>
            <table><thead><tr><th>{text.field}</th><th>{text.source}</th><th>{text.target}</th></tr></thead><tbody>
              {selected.cells.map(({ column, source, target }) => <tr key={column}>
                <th>{report.columns[column].name}{mapping[column] && ' → ' + mapping[column].target}<br/>{report.columns[column].type}</th>
                <td><pre>{display(source, dialect)}</pre></td><td><pre>{display(target, dialect)}</pre></td>
              </tr>)}
            </tbody></table>
            <DataCompareUpdateFields choice={view.fieldChoice} name={targetField} locked={locked}/>
          </div>}
        </> : <p>{text.noDiff}</p>}
      </>}
    </div>
    <footer className="modal-footer sqlite-data-sync-preview-choice">
      <button className="primary" disabled={!ready || locked} onClick={() => void compare()}>{text.run}</button>
      {renderTransfer && !preview && <ComparedTransferButtons disabled={!ready || locked} allowKeys={!fixedReview} start={keyed => {
        if (!canConfigure()) return;
        try {
          const pair = { source, target, mapping: mapping.length ? mapping : undefined,
            filter: filter.text || filter.column || filter.targetColumn ? filter : undefined };
          if (keyed) keyedTransfer.check(singleTransferBatch(family, pair));
          else setTransferDraft(comparedSingleTransfer(family, pair));
          configurationVersion.current++;
        } catch (reason) { setError(errorMessage(reason)); }
      }}/>}
      {renderStructure && !preview && <button type="button" disabled={!distinct || locked}
        onClick={() => { if (canConfigure()) setStructure(comparisonTableBatch(family, source, target, [{ source: source.table, target: target.table }])); }}>
        {batchText.compareTableStructure}</button>}
      {busy && <button onClick={cancel}>{text.cancel}</button>}
      {preview ? <>
        <StructureScriptExport key={preview.previewId} text={dataSyncSqlReviewZh} disabled={syncBusy}
          save={() => invoke('dataSync.exportSqlReview', { mode: 'single', family: postgres ? 'postgres' : 'mysql', previewId: preview.previewId })}/>
        <button disabled={syncBusy} onClick={() => { setPreview(undefined); setConfirmation(''); }}>{sync.back}</button>
        <button className="danger" disabled={syncBusy || confirmation !== preview.confirmation} onClick={() => void applySync()}>{sync.apply}</button>
      </> : !fixedReview && report?.syncSnapshotId && <button disabled={locked || !marked.size} onClick={() => void previewSync()}>{sync.preview}</button>}
      {report && !preview && <button disabled={locked} onClick={() => void saveReport()}>
        {reportSave.pending ? reportText.saving : view.review ? reportText.saveSelected : reportText.save}
      </button>}
      <span className="grow"/>
      {allowBatch && !fixedReview && <button disabled={locked} onClick={() => {
        if (!canConfigure()) return;
        if ((filter.column || filter.targetColumn || filter.text) && !networkCompareFilterSchema.safeParse(filter).success) {
          setError(batchText.invalidFilter); return;
        }
        clear(); setBatch(true);
      }}>{batchText.open}</button>}
      {!fixedReview && <button disabled={!ready || locked} onClick={swap}>{profileText.swap}</button>}
      <button disabled={busy || syncBusy || reportSave.pending} onClick={close}>{text.close}</button>
    </footer>
  </Modal>;
}
