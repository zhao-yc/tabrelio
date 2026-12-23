import { useEffect, useRef, useState } from 'react';
import {
  postgresTableTransferConfigurationSchema, postgresTableTransferCreatesTable, postgresTableTransferUsesKey, postgresTableTransferZh as text,
  type PostgresTableTransferConfiguration, type PostgresTableTransferEndpoint, type PostgresTableTransferMode, type PostgresTableTransferPreview,
} from '../../shared/postgresTableTransfer';
import { dataTransferProfileLimits, type DataTransferProfileSummary } from '../../shared/dataTransferProfiles';
import type { DataCompareMapping as FieldMapping } from '../../shared/dataCompareMapping';
import type { PostgresStructureCreationPair, PostgresStructureTablePair } from '../../shared/postgresStructureCompare';
import type { FilterMode, FilterRule } from '../../shared/contracts';
import { postgresIdentifier, postgresRelationName } from '../../shared/postgresSql';
import { errorMessage, invoke, uid } from '../lib';
import { postgresDataTransferProfilesZh as profileText } from '../locales/postgresDataTransferProfiles.zh-CN';
import { postgresTableTransferBatchZh as batchText } from '../locales/postgresTableTransferBatch.zh-CN';
import { dataCompareBatchZh as compareText } from '../locales/dataCompareBatch.zh-CN';
import { transferImpactZh as impact } from '../locales/transferBatchImpact.zh-CN';
import { postgresSingleImpact } from '../transferBatchImpact';
import { useTransferInspection } from './TransferInspection';
import type { RenderComparedStructure } from '../structureDataCompare';
import { renameTargetFilters, renameTransferMapping } from '../transferStructureRenames';
import { useTransferStructure } from './TransferStructure';
import { postgresTransferReviewScope, postgresTransferredTableComparison, transferredTableComparison, transferFieldPairs, type TransferReview } from '../transferDataCompare';
import { CompareEndpoint } from './ServerDataCompareDialog';
import { DataCompareMapping } from './DataCompareMapping';
import type { NamedProfileChange } from './NamedProfiles';
import { TransferNamedProfiles } from './TransferNamedProfiles';
import { PostgresTableTransferBatchDialog } from './PostgresTableTransferBatchDialog';
import { PairedDataCompareDialog, TransferReviewActions, type TransferReviewMode } from './PairedDataCompareDialog';
import { PostgresTransferParents } from './PostgresTransferParents';
import { PostgresTransferFilter, PostgresTransferReplacement, type PostgresReplacementScope } from './PostgresTransferFilter';
import { ErrorBox, Field, Modal } from './ui';

const modes: Record<PostgresTableTransferMode, { title: string; confirm: string }> = {
  append: { title: text.append, confirm: text.apply }, merge: { title: text.merge, confirm: text.applyMerge },
  'update-existing': { title: text.updateExisting, confirm: text.applyUpdate },
  'skip-existing': { title: text.skipExisting, confirm: text.applyMissing },
  replace: { title: text.replace, confirm: text.applyReplace },
  'create-structure': { title: text.createStructure, confirm: text.applyCreate },
  'create-data': { title: text.createData, confirm: text.applyCreate },
};
const creationModes = Object.entries(modes).filter(([mode]) => postgresTableTransferCreatesTable(mode as PostgresTableTransferMode));

const listProfiles = () => invoke('postgresDataTransferProfiles.list', {});
function mutateProfiles(input: NamedProfileChange<PostgresTableTransferConfiguration>) {
  if (input.kind === 'delete') return invoke('postgresDataTransferProfiles.mutate', input);
  const { profile: { name, options: configuration }, ...change } = input;
  return invoke('postgresDataTransferProfiles.mutate', { ...change, profile: { name, configuration } });
}

/** 预览跟随两端选择。执行过程中保留原任务并等待目标的提交回执。 */
export function PostgresTableTransferDialog({ connections, renderStructure, onDirtyChange, onCreated, onClose, fromComparison, onUncertain, initialDraft, fromTree }: {
  connections: readonly { id: string; name: string }[];
  onDirtyChange(busy: boolean): void;
  onCreated(connectionId: string, table: string): void;
  onClose(): void;
  fromComparison?: { source: PostgresTableTransferEndpoint; target: Omit<PostgresTableTransferEndpoint, 'table'>;
    targetTable?: string; tablePairs: PostgresStructureTablePair[]; onStage?(pair: PostgresStructureCreationPair): string | undefined };
  onUncertain?(): void;
  fromTree?: boolean;
  renderStructure?: RenderComparedStructure;
  initialDraft?: PostgresTableTransferConfiguration;
}) {
  const initial = { connectionId: connections.length === 1 ? connections[0].id : '', database: '', table: '' };
  const initialRelation = fromComparison && postgresRelationName(fromComparison.targetTable ?? fromComparison.source.table);
  const [source, setSource] = useState<PostgresTableTransferEndpoint>(fromComparison?.source ?? initialDraft?.source ?? initial);
  const [target, setTarget] = useState<PostgresTableTransferEndpoint>(fromComparison ? { ...fromComparison.target, table: '' } : initialDraft?.target ?? initial);
  const [mode, setMode] = useState<PostgresTableTransferMode>(fromComparison ? 'create-structure' : initialDraft?.mode ?? 'append');
  const [mapping, setMapping] = useState<FieldMapping>(initialDraft?.mapping ?? []);
  const [parentPairs, setParentPairs] = useState<PostgresStructureTablePair[]>([]);
  const [rules, setRules] = useState<FilterRule[]>(initialDraft?.sourceFilter?.rules ?? []);
  const [filterMode, setFilterMode] = useState<FilterMode>(initialDraft?.sourceFilter?.mode ?? 'all');
  const [targetScope, setTargetScope] = useState<PostgresReplacementScope>('');
  const [targetRules, setTargetRules] = useState<FilterRule[]>([]);
  const [targetFilterMode, setTargetFilterMode] = useState<FilterMode>('all');
  const [schema, setSchema] = useState(initialRelation?.schema ?? ''), [tableName, setTableName] = useState(initialRelation?.name ?? '');
  const [schemas, setSchemas] = useState<string[]>();
  const [schemaError, setSchemaError] = useState('');
  const [preview, setPreview] = useState<PostgresTableTransferPreview>();
  const [busy, setBusy] = useState(false), [cancelling, setCancelling] = useState(false);
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState(''), [message, setMessage] = useState('');
  const [dataCheck, setDataCheck] = useState<TransferReview>();
  const [checkingData, setCheckingData] = useState<TransferReviewMode>();
  const [unknown, setUnknown] = useState(false);
  const [formVersion, setFormVersion] = useState(0);
  const [batch, setBatch] = useState(false);
  const active = useRef<string | undefined>(undefined);
  const revision = useRef(0);
  const completed = !!fromComparison && !!message;
  const disabled = busy || unknown || completed;
  const inspection = useTransferInspection({ connections, id: preview?.token, busy: disabled,
    resetApproval: () => setConfirmation('') });
  useEffect(() => { onDirtyChange(busy); return () => onDirtyChange(false); }, [busy, onDirtyChange]);
  useEffect(() => () => { revision.current++; }, []);

  const creating = postgresTableTransferCreatesTable(mode), structureOnly = mode === 'create-structure';
  const { connectionId: targetConnection, database: targetDatabase } = target;
  useEffect(() => {
    if (!creating || !targetConnection || !targetDatabase) return;
    let current = true;
    setSchemas(undefined); setSchemaError('');
    void invoke('postgres.createTable.schemas', { connectionId: targetConnection, database: targetDatabase }).then(items => {
      if (!current) return;
      setSchemas(items);
      // 目录刷新时保留明确选择的目标。失去权限的 schema 须重新选择。
      setSchema(previous => previous || items[0] || '');
    }).catch(reason => { if (current) setSchemaError(errorMessage(reason)); });
    return () => { current = false; };
  }, [creating, targetConnection, targetDatabase]);

  const targetReady = creating ? !!schemas?.includes(schema) && !!tableName : !!target.table;
  const enabledRules = rules.filter(rule => rule.enabled !== false).length;
  const replacement = mode !== 'replace' || !targetScope ? undefined : targetScope === 'all'
    ? { scope: 'all' } : { scope: 'filtered', filter: { rules: targetRules, mode: targetFilterMode } };
  const newTableSql = schema && tableName && !tableName.includes('\0') ? postgresIdentifier(schema) + '.' + postgresIdentifier(tableName) : '';
  const requestTarget = creating ? { ...target, table: newTableSql } : target;
  const configuration = postgresTableTransferConfigurationSchema.safeParse({ source, target: requestTarget, mode,
    ...(!creating && mapping.length ? { mapping } : {}),
    ...(creating && parentPairs.length ? { parentPairs } : {}),
    ...(!structureOnly && enabledRules ? { sourceFilter: { rules, mode: filterMode } } : {}), replacement });
  const edit = (change?: () => void) => {
    if (active.current || disabled) return false;
    revision.current++;
    change?.(); setPreview(undefined); setConfirmation(''); setError(''); setMessage(''); setDataCheck(undefined);
    return true;
  };
  /** 目录和方案修订均有效时一次性载入。异步读回不能覆盖后来编辑、预览或重开的窗口。 */
  async function applyProfile(selected: DataTransferProfileSummary) {
    const started = revision.current;
    const input = { selected };
    const saved = await invoke('postgresDataTransferProfiles.read', input);
    if (revision.current !== started) return false;
    const savedMode = saved.mode ?? 'append';
    const newTable = postgresTableTransferCreatesTable(savedMode) ? postgresRelationName(saved.target.table) : undefined;
    const sourceCatalogue = { connectionId: saved.source.connectionId, database: saved.source.database };
    const targetCatalogue = { connectionId: saved.target.connectionId, database: saved.target.database };
    const [sourceTables, targets] = await Promise.all([
      invoke('postgres.compareData.catalogue', sourceCatalogue),
      newTable ? invoke('postgres.createTable.schemas', targetCatalogue) : invoke('postgres.compareData.catalogue', targetCatalogue),
    ]);
    if (revision.current !== started) return false;
    if (!sourceTables.includes(saved.source.table)) throw Error(profileText.sourceMissing + ' ' + saved.source.table);
    if (!targets.includes(newTable?.schema ?? saved.target.table))
      throw Error((newTable ? profileText.schemaMissing : profileText.targetMissing) + ' ' + (newTable?.schema ?? saved.target.table));
    await invoke('postgresDataTransferProfiles.read', input);
    if (revision.current !== started) return false;
    return edit(() => {
      setSource(saved.source); setTarget(newTable ? { ...saved.target, table: '' } : saved.target);
      setMode(savedMode); setMapping(saved.mapping ?? []); setParentPairs(saved.parentPairs ?? []);
      setRules(saved.sourceFilter?.rules ?? []); setFilterMode(saved.sourceFilter?.mode ?? 'all');
      setTargetScope(saved.replacement?.scope ?? '');
      const targetFilter = saved.replacement?.scope === 'filtered' ? saved.replacement.filter : undefined;
      setTargetRules(targetFilter?.rules ?? []); setTargetFilterMode(targetFilter?.mode ?? 'all');
      setSchema(newTable?.schema ?? ''); setTableName(newTable?.name ?? '');
      setSchemas(newTable ? targets : undefined); setSchemaError('');
      setFormVersion(value => value + 1);
    });
  }
  async function run(write: boolean) {
    if (active.current || disabled || (write && (inspection.stale || !preview || preview.confirmation !== confirmation))) return;
    if (!configuration.success) { setError(configuration.error.issues[0].message); return; }
    const tablePairs = fromComparison?.tablePairs;
    const request = { ...configuration.data, taskId: uid(), ...(tablePairs?.length ? { tablePairs } : {}) };
    revision.current++;
    active.current = request.taskId;
    setBusy(true); setError(''); setMessage(''); setPreview(undefined); setDataCheck(undefined);
    try {
      if (!write) {
        const plan = await invoke('postgres.tableTransfer.preview', request);
        inspection.remember(plan.token, creating ? undefined : transferredTableComparison('postgresql', request.source, request.target, [{
          source: request.source.table, target: request.target.table, transferScope: postgresTransferReviewScope(request),
          mapping: request.mapping || plan.merge ? transferFieldPairs(plan.columns.map(({ source, name }) =>
            ({ source, target: name })), plan.merge?.columns) : undefined,
        }]));
        setPreview(plan);
      } else {
        const result = await invoke('postgres.tableTransfer.apply', { ...request, token: preview!.token, confirmation });
        if (result.outcome === 'committed') {
          setMessage(result.message);
          const fieldPairs = request.mapping && transferFieldPairs(request.mapping, preview!.merge?.columns);
          setDataCheck(postgresTransferredTableComparison(request.source, request.target, result, new Map([[request.source.table, fieldPairs]]),
            new Map([[request.source.table, postgresTransferReviewScope(request)]])));
          if (creating) onCreated(request.target.connectionId, request.target.table);
        }
        else {
          setUnknown(result.outcome === 'unknown'); setError(result.message);
          if (result.outcome === 'unknown') onUncertain?.();
        }
      }
    } catch (reason) {
      setUnknown(write);
      if (write) onUncertain?.();
      setError((write ? text.unknown + ' ' : '') + errorMessage(reason));
    } finally {
      active.current = undefined;
      setBusy(false); setCancelling(false); setConfirmation('');
    }
  }
  async function cancel() {
    const taskId = active.current;
    if (!taskId || cancelling) return;
    setCancelling(true);
    try { await invoke('postgres.tableTransfer.cancel', { taskId }); }
    catch (reason) { if (active.current === taskId) { setError(errorMessage(reason)); setCancelling(false); } }
  }
  const close = () => { if (!active.current) onClose(); };
  const connectionName = (id: string) => connections.find(item => item.id === id)?.name ?? id;
  const keyColumns = mapping.filter(field => field.key).map(field => field.target);
  const structure = useTransferStructure({
    family: 'postgresql', connections, source, target, render: fromComparison || dataCheck ? undefined : renderStructure, disabled,
    rows: creating || !source.table || !target.table ? [] : [{ source: source.table, target: target.table, policy: modes[mode].title,
      keyed: postgresTableTransferUsesKey(mode), updateOnly: mode === 'update-existing', replacing: mode === 'replace',
      fields: mapping.length ? mapping : undefined, explicitKey: keyColumns.length ? { columns: keyColumns } : undefined,
      sourceColumns: rules.map(rule => rule.column), targetColumns: targetRules.map(rule => rule.column) }],
    discardPreview: () => edit(),
    returned(notice, changes) {
      const change = changes?.get(source.table);
      if (change) {
        setMapping(previous => renameTransferMapping(previous, change));
        setTargetRules(previous => renameTargetFilters(previous, change));
      }
      setFormVersion(value => value + 1); setMessage(notice);
    },
  });
  if (checkingData && dataCheck) return <PairedDataCompareDialog configuration={dataCheck} connections={connections}
    afterTransfer transferScopes={checkingData === 'scope' ? dataCheck.transferScopes : undefined} onClose={() => setCheckingData(undefined)}/>;
  if (batch) return <PostgresTableTransferBatchDialog connections={connections} renderStructure={renderStructure} initial={{ source, target }}
    onDirtyChange={onDirtyChange} onCreated={(connection, tables) => onCreated(connection, tables[0].target)}
    onClose={onClose} onBack={() => setBatch(false)}/>;
  return <Modal title={fromComparison ? text.createFromComparison : text.title} wide onClose={close} subdialog={structure.dialog || inspection.dialog}>
    <div className="modal-content" aria-busy={busy}>
      <p>{text.scope}</p>
      {initialDraft && <p>{fromTree ? compareText.transferDraftFromTree : initialDraft.mode === 'append' ? compareText.transferDraftFromComparison : compareText.keyedTransferDraft}</p>}
      {!fromComparison && <button type="button" disabled={disabled} onClick={() => edit(() => setBatch(true))}>{batchText.open}</button>}
      {!fromComparison && <TransferNamedProfiles kind="postgres" options={configuration.success && targetReady ? configuration.data : undefined} disabled={disabled}
        limits={dataTransferProfileLimits} text={profileText} list={listProfiles} mutate={mutateProfiles} onApply={applyProfile}/>}
      {fromComparison ? <div className="form-grid">
        <div><strong>{text.source}</strong><p>{connectionName(source.connectionId)} / {source.database}.{source.table}</p></div>
        <div><strong>{text.target}</strong><p>{connectionName(target.connectionId)} / {target.database}</p></div>
      </div> : <div className="form-grid">
        <CompareEndpoint label={text.source} connections={connections} disabled={disabled} dialect="postgres" value={source}
          change={value => edit(() => {
            setSource(value); setMapping([]); setParentPairs([]); setRules([]); setFilterMode('all');
          })}/>
        <CompareEndpoint label={text.target} connections={connections} disabled={disabled} dialect="postgres" value={target} showTable={!creating}
          change={value => edit(() => {
            setTarget(value);
            // 换库保留方案。重新选定目标表后，预览按新端点核对字段、筛选和外键。
            if (value.connectionId !== targetConnection || value.database !== targetDatabase) {
              setSchemas(undefined); setSchemaError('');
            } else if (target.table && target.table !== value.table) {
              setMapping([]); setTargetScope(''); setTargetRules([]); setTargetFilterMode('all');
            }
          })}/>
      </div>}
      <Field label={text.mode}><select aria-label={text.mode} value={mode} disabled={disabled} onChange={event => {
        const next = event.target.value as PostgresTableTransferMode;
        edit(() => {
          setMode(next);
          setTargetScope('');
          if (postgresTableTransferCreatesTable(next) && !creating) {
            setSchemas(undefined);
            if (!tableName && source.table) setTableName(postgresRelationName(source.table).name);
          }
          if (!postgresTableTransferUsesKey(next)) setMapping(current => current.map(pair => ({ ...pair, key: false })));
        });
      }}>{(fromComparison ? creationModes : Object.entries(modes)).map(([value, item]) => <option key={value} value={value}>{item.title}</option>)}</select></Field>
      {creating && <div className="form-grid">
        <Field label={text.createSchema}><select aria-label={text.createSchema} value={schema} disabled={disabled || !schemas?.length}
          onChange={event => edit(() => setSchema(event.target.value))}>
          <option value="">—</option>{schema && !schemas?.includes(schema) && <option disabled>{schema}</option>}
          {schemas?.map(value => <option key={value}>{value}</option>)}
        </select></Field>
        <Field label={text.createName}><input aria-label={text.createName} value={tableName} disabled={disabled}
          maxLength={63} onChange={event => edit(() => setTableName(event.target.value))}/></Field>
        {targetDatabase && !schemas && !schemaError && <p>{text.schemaLoading}</p>}
        {schemas?.length === 0 && <p>{text.noWritableSchema}</p>}
        {schemas && schema && !schemas.includes(schema) && <p>{profileText.schemaMissing}</p>}
        <ErrorBox message={schemaError}/>
      </div>}
      {creating && !fromComparison && source.table && targetConnection && targetDatabase && <PostgresTransferParents
        key={JSON.stringify([formVersion, source, targetConnection, targetDatabase])}
        source={{ connectionId: source.connectionId, database: source.database }} target={{ connectionId: targetConnection, database: targetDatabase }}
        tables={[source.table]} creating={[newTableSql]} pairs={parentPairs} disabled={disabled}
        change={value => edit(() => setParentPairs(value))}/>}
      {!structureOnly && source.table && <PostgresTransferFilter key={JSON.stringify([formVersion, source])} endpoint={source} label={text.sourceFilter}
        loading={text.filterLoading} filters={rules} mode={filterMode} disabled={disabled}
        onFiltersChange={value => edit(() => setRules(value))} onModeChange={value => edit(() => setFilterMode(value))}/>}
      {mode === 'replace' && <PostgresTransferReplacement key={JSON.stringify([formVersion, target])} endpoint={target}
        scope={targetScope} filters={targetRules} mode={targetFilterMode} disabled={disabled}
        onScopeChange={value => edit(() => setTargetScope(value))}
        onFiltersChange={value => edit(() => setTargetRules(value))} onModeChange={value => edit(() => setTargetFilterMode(value))}/>}
      {!creating && source.table && target.table && <DataCompareMapping key={JSON.stringify([formVersion, source, target])} family="postgresql"
        transferMode={mode} source={source} target={target} disabled={disabled} mapping={mapping} change={value => edit(() => setMapping(value))}/>}
      {preview && <fieldset><legend>{text.preview}</legend>
        <p>{creating ? text.creationRows(preview.rows, structureOnly) : preview.replacement ? text.replacementRows(preview.replacement.deleted, preview.rows)
          : preview.merge ? text.counts(preview.merge.counts) : text.rows(preview.rows)} · <strong>{preview.confirmation}</strong></p>
        {!structureOnly && <p>{enabledRules ? text.filteredRows(enabledRules) : text.wholeSource}</p>}
        {preview.replacement && <p>{text.targetScope} · {targetScope === 'all' ? text.allTarget : text.filteredTarget}</p>}
        {preview.merge && <p>{text.matchKey} {preview.merge.key}（{preview.merge.columns.join('，')}）</p>}
        {inspection.warning}
        {inspection.inspect && configuration.success && <div>
          <button type="button" onClick={() => inspection.inspect?.(postgresSingleImpact(preview, configuration.data))}>{impact.inspect}</button>
          <p>{impact.compareHint}</p>
        </div>}
        <details><summary>{text.sql}</summary><pre className="pg-create-sql">{preview.sql}</pre>
          <table><thead><tr><th>{text.source}{text.field}</th><th>{text.target}{text.field}</th><th>{text.type}</th></tr></thead>
            <tbody>{preview.columns.map(column => <tr key={column.name}><td>{column.source}</td><td>{column.name}</td><td>{column.type}{column.generated ? ' · ' + text.readback : ''}</td></tr>)}</tbody>
          </table>
        </details>
        <Field label={text.confirm}><input aria-label={text.confirm} value={confirmation} onChange={event => setConfirmation(event.target.value)}/></Field>
      </fieldset>}
      {busy && <p role="status">{text.busy}</p>}
      {message && <p role="status">{message}</p>}
      <ErrorBox message={error}/>
    </div>
    <footer className="modal-footer">
      {dataCheck && <TransferReviewActions disabled={busy} open={mode => { if (!active.current) setCheckingData(mode); }}/>}
      <button disabled={busy} onClick={close}>{fromComparison ? text.backToComparison : initialDraft && !fromTree ? compareText.backToDataComparison : text.close}</button>
      {fromComparison?.onStage && <button disabled={disabled || !targetReady || !configuration.success} onClick={() => {
        if (!active.current && configuration.success) setError(fromComparison.onStage?.({ source: source.table, target: requestTarget.table,
          ...(mode === 'create-data' ? { withData: true, sourceFilter: configuration.data.sourceFilter } : {}),
        }) ?? '');
      }}>{text.stageCreation}</button>}
      {busy && <button disabled={cancelling} onClick={() => void cancel()}>{text.cancel}</button>}
      {structure.action}
      <button disabled={disabled || !source.table || !targetReady || (mode === 'replace' && !targetScope)} onClick={() => void run(false)}>{text.preview}</button>
      <button className="primary" disabled={disabled || inspection.stale || !preview || (!creating && !preview.rows && !preview.replacement?.deleted) || confirmation !== preview.confirmation} onClick={() => void run(true)}>
        {modes[mode].confirm}</button>
    </footer>
  </Modal>;
}
