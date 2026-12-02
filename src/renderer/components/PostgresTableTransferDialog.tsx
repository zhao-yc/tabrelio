import { useEffect, useRef, useState } from 'react';
import {
  postgresTableTransferCreatesTable, postgresTableTransferPreviewSchema, postgresTableTransferUsesKey, postgresTableTransferZh as text,
  type PostgresTableTransferEndpoint, type PostgresTableTransferMode, type PostgresTableTransferPreview,
} from '../../shared/postgresTableTransfer';
import type { DataCompareMapping as FieldMapping } from '../../shared/dataCompareMapping';
import type { FilterMode, FilterRule } from '../../shared/contracts';
import { postgresIdentifier, postgresRelationName } from '../../shared/postgresSql';
import { readDataCompareFields } from '../dataCompareFields';
import { errorMessage, invoke, uid } from '../lib';
import { CompareEndpoint } from './ServerDataCompareDialog';
import { DataCompareMapping } from './DataCompareMapping';
import { TableFilterPanel } from './TableFilterPanel';
import { ErrorBox, Field, Modal } from './ui';

const modes: Record<PostgresTableTransferMode, { title: string; confirm: string }> = {
  append: { title: text.append, confirm: text.apply }, merge: { title: text.merge, confirm: text.applyMerge },
  'update-existing': { title: text.updateExisting, confirm: text.applyUpdate },
  'skip-existing': { title: text.skipExisting, confirm: text.applyMissing },
  replace: { title: text.replace, confirm: text.applyReplace },
  'create-structure': { title: text.createStructure, confirm: text.applyCreate },
  'create-data': { title: text.createData, confirm: text.applyCreate },
};

function TransferFilter({ endpoint, label, loading, filters, mode, disabled, onFiltersChange, onModeChange }: {
  endpoint: PostgresTableTransferEndpoint; label: string; loading: string; filters: FilterRule[]; mode: FilterMode; disabled: boolean;
  onFiltersChange(value: FilterRule[]): boolean; onModeChange(value: FilterMode): boolean;
}) {
  const [opened, setOpened] = useState(false);
  const [columns, setColumns] = useState<string[]>();
  const [error, setError] = useState('');
  // 展开时才读取字段。切换端点会卸载旧目录并忽略迟到的响应。
  useEffect(() => {
    if (!opened || columns) return;
    let current = true;
    setError('');
    void readDataCompareFields('postgresql', endpoint).then(value => {
      if (current) setColumns(value);
    }).catch(reason => { if (current) setError(errorMessage(reason)); });
    return () => { current = false; };
  }, [endpoint, opened, columns]);
  return <details onToggle={event => setOpened(event.currentTarget.open)}>
    <summary>{label}</summary>
    {opened && !columns && !error && <p>{loading}</p>}
    {columns && <TableFilterPanel columns={columns} filters={filters} mode={mode} disabled={disabled}
      applyOnInputEnter onFiltersChange={onFiltersChange} onModeChange={onModeChange}/>}
    <ErrorBox message={error}/>
  </details>;
}

/** 预览跟随两端选择。执行过程中保留原任务并等待目标的提交回执。 */
export function PostgresTableTransferDialog({ connections, onDirtyChange, onCreated, onClose }: {
  connections: readonly { id: string; name: string }[];
  onDirtyChange(busy: boolean): void;
  onCreated(connectionId: string): void;
  onClose(): void;
}) {
  const initial = { connectionId: connections.length === 1 ? connections[0].id : '', database: '', table: '' };
  const [source, setSource] = useState<PostgresTableTransferEndpoint>(initial);
  const [target, setTarget] = useState<PostgresTableTransferEndpoint>(initial);
  const [mode, setMode] = useState<PostgresTableTransferMode>('append');
  const [mapping, setMapping] = useState<FieldMapping>([]);
  const [rules, setRules] = useState<FilterRule[]>([]);
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [targetScope, setTargetScope] = useState<'' | 'all' | 'filtered'>('');
  const [targetRules, setTargetRules] = useState<FilterRule[]>([]);
  const [targetFilterMode, setTargetFilterMode] = useState<FilterMode>('all');
  const [schema, setSchema] = useState(''), [tableName, setTableName] = useState('');
  const [schemas, setSchemas] = useState<string[]>();
  const [schemaError, setSchemaError] = useState('');
  const [preview, setPreview] = useState<PostgresTableTransferPreview>();
  const [busy, setBusy] = useState(false), [cancelling, setCancelling] = useState(false);
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState(''), [message, setMessage] = useState('');
  const [unknown, setUnknown] = useState(false);
  const active = useRef<string | undefined>(undefined);
  useEffect(() => { onDirtyChange(busy); return () => onDirtyChange(false); }, [busy, onDirtyChange]);

  const creating = postgresTableTransferCreatesTable(mode), structureOnly = mode === 'create-structure';
  const { connectionId: targetConnection, database: targetDatabase } = target;
  useEffect(() => {
    if (!creating || !targetConnection || !targetDatabase) return;
    let current = true;
    setSchemas(undefined); setSchemaError('');
    void invoke('postgres.createTable.schemas', { connectionId: targetConnection, database: targetDatabase }).then(items => {
      if (!current) return;
      setSchemas(items);
      setSchema(previous => items.includes(previous) ? previous : items[0] ?? '');
    }).catch(reason => { if (current) setSchemaError(errorMessage(reason)); });
    return () => { current = false; };
  }, [creating, targetConnection, targetDatabase]);

  const targetReady = creating ? !!schemas?.includes(schema) && !!tableName : !!target.table;
  const enabledRules = rules.filter(rule => rule.enabled !== false).length;
  const edit = (change: () => void) => {
    if (active.current || unknown) return false;
    change(); setPreview(undefined); setConfirmation(''); setError(''); setMessage('');
    return true;
  };
  async function run(write: boolean) {
    if (active.current || unknown || (write && (!preview || preview.confirmation !== confirmation))) return;
    const replacement = mode !== 'replace' || !targetScope ? undefined : targetScope === 'all'
      ? { scope: 'all' } : { scope: 'filtered', filter: { rules: targetRules, mode: targetFilterMode } };
    const requestTarget = creating ? { ...target, table: postgresIdentifier(schema) + '.' + postgresIdentifier(tableName) } : target;
    const parsed = postgresTableTransferPreviewSchema.safeParse({ source, target: requestTarget, mode,
      ...(!creating && mapping.length ? { mapping } : {}),
      ...(!structureOnly && enabledRules ? { sourceFilter: { rules, mode: filterMode } } : {}), replacement, taskId: uid() });
    if (!parsed.success) { setError(parsed.error.issues[0].message); return; }
    const request = parsed.data;
    active.current = request.taskId;
    setBusy(true); setError(''); setMessage(''); setPreview(undefined);
    try {
      if (!write) setPreview(await invoke('postgres.tableTransfer.preview', request));
      else {
        const result = await invoke('postgres.tableTransfer.apply', { ...request, token: preview!.token, confirmation });
        if (result.outcome === 'committed') {
          setMessage(result.message);
          if (creating) onCreated(request.target.connectionId);
        }
        else { setUnknown(result.outcome === 'unknown'); setError(result.message); }
      }
    } catch (reason) {
      setUnknown(write);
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
  return <Modal title={text.title} wide onClose={close}>
    <div className="modal-content" aria-busy={busy}>
      <p>{text.scope}</p>
      <div className="form-grid">
        <CompareEndpoint label={text.source} connections={connections} disabled={busy || unknown} dialect="postgres" value={source}
          change={value => edit(() => {
            setSource(value); setMapping([]); setRules([]); setFilterMode('all');
          })}/>
        <CompareEndpoint label={text.target} connections={connections} disabled={busy || unknown} dialect="postgres" value={target} showTable={!creating}
          change={value => edit(() => {
            setTarget(value); setMapping([]); setTargetScope(''); setTargetRules([]); setTargetFilterMode('all');
            if (value.connectionId !== targetConnection || value.database !== targetDatabase) {
              setSchemas(undefined); setSchema(''); setSchemaError('');
            }
          })}/>
      </div>
      <Field label={text.mode}><select aria-label={text.mode} value={mode} disabled={busy || unknown} onChange={event => {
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
      }}>{Object.entries(modes).map(([value, item]) => <option key={value} value={value}>{item.title}</option>)}</select></Field>
      {creating && <div className="form-grid">
        <Field label={text.createSchema}><select aria-label={text.createSchema} value={schema} disabled={busy || unknown || !schemas?.length}
          onChange={event => edit(() => setSchema(event.target.value))}>
          <option value="">—</option>{schemas?.map(value => <option key={value}>{value}</option>)}
        </select></Field>
        <Field label={text.createName}><input aria-label={text.createName} value={tableName} disabled={busy || unknown}
          maxLength={63} onChange={event => edit(() => setTableName(event.target.value))}/></Field>
        {targetDatabase && !schemas && !schemaError && <p>{text.schemaLoading}</p>}
        {schemas?.length === 0 && <p>{text.noWritableSchema}</p>}
        <ErrorBox message={schemaError}/>
      </div>}
      {!structureOnly && source.table && <TransferFilter key={'source' + JSON.stringify(source)} endpoint={source} label={text.sourceFilter}
        loading={text.filterLoading} filters={rules} mode={filterMode} disabled={busy || unknown}
        onFiltersChange={value => edit(() => setRules(value))} onModeChange={value => edit(() => setFilterMode(value))}/>}
      {mode === 'replace' && <>
        <Field label={text.targetScope}><select aria-label={text.targetScope} value={targetScope} disabled={busy || unknown}
          onChange={event => { const value = event.target.value as typeof targetScope; edit(() => setTargetScope(value)); }}>
          <option value="">{text.chooseScope}</option><option value="all">{text.allTarget}</option>
          <option value="filtered">{text.filteredTarget}</option>
        </select></Field>
        <p>{text.replaceHint}{targetScope === 'filtered' && ' ' + text.filteredReplaceHint}</p>
        {targetScope === 'filtered' && target.table && <TransferFilter key={'target' + JSON.stringify(target)}
          endpoint={target} label={text.targetFilter} loading={text.targetFilterLoading} filters={targetRules}
          mode={targetFilterMode} disabled={busy || unknown}
          onFiltersChange={value => edit(() => setTargetRules(value))} onModeChange={value => edit(() => setTargetFilterMode(value))}/>}
      </>}
      {!creating && source.table && target.table && <DataCompareMapping key={JSON.stringify([source, target])} family="postgresql"
        transferMode={mode} source={source} target={target} disabled={busy || unknown} mapping={mapping} change={value => edit(() => setMapping(value))}/>}
      {preview && <fieldset><legend>{text.preview}</legend>
        <p>{creating ? text.creationRows(preview.rows, structureOnly) : preview.replacement ? text.replacementRows(preview.replacement.deleted, preview.rows)
          : preview.merge ? text.counts(preview.merge.counts) : text.rows(preview.rows)} · <strong>{preview.confirmation}</strong></p>
        {!structureOnly && <p>{enabledRules ? text.filteredRows(enabledRules) : text.wholeSource}</p>}
        {preview.replacement && <p>{text.targetScope} · {targetScope === 'all' ? text.allTarget : text.filteredTarget}</p>}
        {preview.merge && <p>{text.matchKey} {preview.merge.key}（{preview.merge.columns.join('，')}）</p>}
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
      <button disabled={busy} onClick={close}>{text.close}</button>
      {busy && <button disabled={cancelling} onClick={() => void cancel()}>{text.cancel}</button>}
      <button disabled={busy || unknown || !source.table || !targetReady || (mode === 'replace' && !targetScope)} onClick={() => void run(false)}>{text.preview}</button>
      <button className="primary" disabled={busy || !preview || (!creating && !preview.rows && !preview.replacement?.deleted) || confirmation !== preview.confirmation || unknown} onClick={() => void run(true)}>
        {modes[mode].confirm}</button>
    </footer>
  </Modal>;
}
