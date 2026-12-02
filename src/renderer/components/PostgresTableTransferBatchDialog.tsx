import { useEffect, useRef, useState } from 'react';
import type { FilterMode, FilterRule } from '../../shared/contracts';
import {
  postgresTableTransferBatchConfigurationSchema, postgresTableTransferBatchLimits,
  type PostgresTableTransferBatchConfiguration, type PostgresTableTransferBatchPreview, type PostgresTableTransferEndpoint,
} from '../../shared/postgresTableTransfer';
import { dataTransferProfileLimits, type DataTransferProfileSummary } from '../../shared/dataTransferProfiles';
import { postgresIdentifier, postgresRelationName } from '../../shared/postgresSql';
import { errorMessage, invoke, uid } from '../lib';
import { postgresBatchDataTransferProfilesZh as profileText } from '../locales/postgresDataTransferProfiles.zh-CN';
import { postgresTableTransferBatchZh as text } from '../locales/postgresTableTransferBatch.zh-CN';
import { NamedProfiles, type NamedProfileChange } from './NamedProfiles';
import { CompareEndpoint } from './ServerDataCompareDialog';
import { PostgresTransferFilter } from './PostgresTransferFilter';
import { ErrorBox, Field, Modal } from './ui';

type Endpoint = PostgresTableTransferEndpoint;
type Sides = { source: Endpoint; target: Endpoint };
type Entry = { table: string; schema: string; name: string; filters: FilterRule[]; filterMode: FilterMode };
type Catalogue = { tables: string[]; schemas: string[] };
type Mode = PostgresTableTransferBatchConfiguration['mode'];
const scope = ({ connectionId, database }: Endpoint) => ({ connectionId, database });
const limit = postgresTableTransferBatchLimits.tables;
const listProfiles = () => invoke('postgresBatchDataTransferProfiles.list', {});

function mutateProfiles(input: NamedProfileChange<PostgresTableTransferBatchConfiguration>) {
  if (input.kind === 'delete') return invoke('postgresBatchDataTransferProfiles.mutate', input);
  const { profile: { name, options: configuration }, ...change } = input;
  return invoke('postgresBatchDataTransferProfiles.mutate', { ...change, profile: { name, configuration } });
}

async function readCatalogue(source: PostgresTableTransferBatchConfiguration['source'], target: PostgresTableTransferBatchConfiguration['target']): Promise<Catalogue> {
  const [tables, schemas] = await Promise.all([
    invoke('postgres.compareData.catalogue', source), invoke('postgres.createTable.schemas', target),
  ]);
  return { tables, schemas };
}

/** 一份预览绑定整个清单和目标库。未取得提交回执时保留现场供核对。 */
export function PostgresTableTransferBatchDialog({ connections, initial, onDirtyChange, onCreated, onClose, onBack }: {
  connections: readonly { id: string; name: string }[];
  initial: Sides;
  onDirtyChange(busy: boolean): void;
  onCreated(connectionId: string, table: string): void;
  onClose(): void;
  onBack(): void;
}) {
  const [{ source, target }, setSides] = useState(initial);
  const [directory, setDirectory] = useState<Catalogue>();
  const [entries, setEntries] = useState<Entry[]>([]);
  const [query, setQuery] = useState('');
  const [selection, setSelection] = useState<string[]>([]);
  const [mode, setMode] = useState<Mode>('create-data');
  const [preview, setPreview] = useState<PostgresTableTransferBatchPreview>();
  const [confirmation, setConfirmation] = useState('');
  const [running, setRunning] = useState<'catalogue' | 'transfer'>();
  const [cancelling, setCancelling] = useState(false);
  const [message, setMessage] = useState(''), [error, setError] = useState('');
  const [unknown, setUnknown] = useState(false);
  const active = useRef<string | undefined>(undefined);
  const busy = !!running, disabled = busy || unknown || !!message;
  useEffect(() => { onDirtyChange(busy); return () => onDirtyChange(false); }, [busy, onDirtyChange]);
  useEffect(() => () => { active.current = undefined; }, []);

  const names = new Set(entries.map(entry => entry.table));
  const search = query.trim().toLowerCase();
  const available = directory?.tables.filter(name => !names.has(name) && name.toLowerCase().includes(search)) ?? [];
  const hasScopes = !!(source.connectionId && source.database && target.connectionId && target.database);
  const hasSchemas = entries.every(entry => directory?.schemas.includes(entry.schema));
  const configuration = postgresTableTransferBatchConfigurationSchema.safeParse({ source: scope(source), target: scope(target), mode,
    tables: entries.map(entry => ({ source: entry.table,
      target: entry.schema && entry.name && !entry.name.includes('\0') ? postgresIdentifier(entry.schema) + '.' + postgresIdentifier(entry.name) : '',
      ...(mode === 'create-data' && entry.filters.some(rule => rule.enabled !== false)
        ? { sourceFilter: { rules: entry.filters, mode: entry.filterMode } } : {}) })),
  });
  const ready = !!directory && hasSchemas && configuration.success;

  function clearPreview() { setPreview(undefined); setConfirmation(''); setError(''); }
  function edit(change: () => void) {
    if (active.current || disabled) return false;
    change(); clearPreview();
    return true;
  }

  function changeScope(side: keyof Sides, value: Endpoint) {
    edit(() => {
      setSides(previous => ({ ...previous, [side]: value }));
      // 改目标只撤销目录与预览，逐表映射和来源筛选可直接用于新目标。
      setDirectory(undefined); setSelection([]); setQuery('');
      if (side === 'source') setEntries([]);
    });
  }

  async function load() {
    if (active.current || disabled || !hasScopes) return;
    const taskId = uid();
    active.current = taskId; setRunning('catalogue'); clearPreview();
    try {
      const next = await readCatalogue(scope(source), scope(target));
      if (active.current !== taskId) return;
      setDirectory(next);
      setEntries(previous => previous.filter(entry => next.tables.includes(entry.table)));
      setSelection([]);
    } catch (reason) { if (active.current === taskId) setError(errorMessage(reason)); }
    finally { if (active.current === taskId) { active.current = undefined; setRunning(undefined); } }
  }

  /** 目标同名表由正式预览检查，载入后仍可改名或换库。方案与目录同时有效时才替换当前配置。 */
  async function applyProfile(selected: DataTransferProfileSummary) {
    if (active.current || unknown) return false;
    const taskId = uid(), request = { selected };
    active.current = taskId; setRunning('catalogue');
    try {
      const saved = await invoke('postgresBatchDataTransferProfiles.read', request);
      if (active.current !== taskId) return false;
      const next = await readCatalogue(saved.source, saved.target);
      if (active.current !== taskId) return false;
      const restored = saved.tables.map(table => {
        const { schema, name } = postgresRelationName(table.target);
        if (!next.tables.includes(table.source)) throw Error(profileText.sourceMissing + ' ' + table.source);
        if (!next.schemas.includes(schema)) throw Error(profileText.schemaMissing + ' ' + schema);
        return { table: table.source, schema, name, filters: table.sourceFilter?.rules ?? [], filterMode: table.sourceFilter?.mode ?? 'all' };
      });
      await invoke('postgresBatchDataTransferProfiles.read', request);
      if (active.current !== taskId) return false;
      setSides({ source: { ...saved.source, table: '' }, target: { ...saved.target, table: '' } });
      setDirectory(next); setEntries(restored); setMode(saved.mode);
      setMessage(''); setQuery(''); setSelection([]); clearPreview();
      return true;
    } finally { if (active.current === taskId) { active.current = undefined; setRunning(undefined); } }
  }

  function add() {
    if (!directory || !selection.length || entries.length + selection.length > limit) return;
    edit(() => {
      const additions = selection.filter(name => available.includes(name)).map(table => {
        const relation = postgresRelationName(table);
        return { table, name: relation.name, schema: directory.schemas.includes(relation.schema) ? relation.schema : directory.schemas[0] ?? '',
          filters: [], filterMode: 'all' as const };
      });
      setEntries([...entries, ...additions]); setSelection([]);
    });
  }

  function update(table: string, change: Partial<Omit<Entry, 'table'>>) {
    return edit(() => setEntries(previous => previous.map(entry => entry.table === table ? { ...entry, ...change } : entry)));
  }

  async function perform(write: boolean) {
    const approval = preview;
    if (active.current || disabled || !ready || !configuration.success || (write && (!approval || approval.confirmation !== confirmation))) return;
    const taskId = uid(), request = { ...configuration.data, taskId };
    active.current = taskId; setRunning('transfer'); clearPreview();
    try {
      if (write && approval) {
        const result = await invoke('postgres.tableTransfer.batch.apply', { ...request, token: approval.token, confirmation });
        if (result.outcome === 'committed') {
          setMessage(result.message); onCreated(target.connectionId, approval.tables[0].target);
        } else {
          setUnknown(result.outcome === 'unknown'); setError(result.message);
        }
      } else setPreview(await invoke('postgres.tableTransfer.batch.preview', request));
    } catch (reason) {
      if (write) setUnknown(true);
      setError((write ? text.unknown + ' ' : '') + errorMessage(reason));
    } finally { active.current = undefined; setRunning(undefined); setCancelling(false); }
  }

  async function cancel() {
    const taskId = active.current;
    if (!taskId || running !== 'transfer' || cancelling) return;
    setCancelling(true);
    try { await invoke('postgres.tableTransfer.cancel', { taskId }); }
    catch (reason) { if (active.current === taskId) { setError(errorMessage(reason)); setCancelling(false); } }
  }

  const close = () => { if (!active.current) onClose(); };
  return <Modal title={text.title} wide onClose={close}>
    <div className="modal-content" aria-busy={busy}>
      <p>{text.atomic}</p>
      <NamedProfiles options={ready ? configuration.data : undefined} disabled={busy || unknown}
        limits={dataTransferProfileLimits} text={profileText} list={listProfiles} mutate={mutateProfiles} onApply={applyProfile}/>
      <div className="form-grid">
        <CompareEndpoint label={text.source} connections={connections} disabled={disabled} dialect="postgres" value={source} showTable={false}
          change={value => changeScope('source', value)}/>
        <CompareEndpoint label={text.target} connections={connections} disabled={disabled} dialect="postgres" value={target} showTable={false}
          change={value => changeScope('target', value)}/>
      </div>
      <button type="button" disabled={disabled || !hasScopes} onClick={() => void load()}>{text.load}</button>
      {directory && <>
        <Field label={text.mode}><select aria-label={text.mode} value={mode} disabled={disabled} onChange={event => edit(() => setMode(event.target.value as Mode))}>
          <option value="create-data">{text.createData}</option><option value="create-structure">{text.createStructure}</option>
        </select></Field>
        <Field label={text.search}><input value={query} disabled={disabled} onChange={event => { setQuery(event.target.value); setSelection([]); }}/></Field>
        <Field label={text.tables}><select aria-label={text.tables} multiple size={5} value={selection} disabled={disabled} onChange={event =>
          setSelection(Array.from(event.target.selectedOptions, option => option.value))}>
          {available.map(name => <option key={name}>{name}</option>)}
        </select></Field>
        <div className="inline-field">
          <button disabled={disabled || !selection.length || entries.length + selection.length > limit} onClick={add}>{text.add}</button>
          <span>{text.entryLimit(entries.length, limit)}</span>
        </div>
        {!directory.schemas.length && <p>{text.noWritableSchema}</p>}
      </>}
      {entries.map(entry => <fieldset key={entry.table}>
        <legend>{entry.table}</legend>
        <div className="form-grid">
          <Field label={text.createSchema}><select aria-label={text.schemaFor(entry.table)} value={entry.schema} disabled={disabled}
            onChange={event => update(entry.table, { schema: event.target.value })}>
            <option value="">—</option>{entry.schema && !directory?.schemas.includes(entry.schema) && <option disabled>{entry.schema}</option>}
            {directory?.schemas.map(schema => <option key={schema}>{schema}</option>)}
          </select></Field>
          <Field label={text.createName}><input aria-label={text.nameFor(entry.table)} value={entry.name} disabled={disabled}
            maxLength={63} onChange={event => update(entry.table, { name: event.target.value })}/></Field>
        </div>
        {mode === 'create-data' && <PostgresTransferFilter endpoint={{ ...source, table: entry.table }} label={text.sourceFilter}
          loading={text.filterLoading} filters={entry.filters} mode={entry.filterMode} disabled={disabled}
          onFiltersChange={filters => update(entry.table, { filters })} onModeChange={filterMode => update(entry.table, { filterMode })}/>}
        <button disabled={disabled} onClick={() => edit(() => setEntries(previous => previous.filter(item => item.table !== entry.table)))}>{text.remove}</button>
      </fieldset>)}
      {directory && !ready && <p>{entries.length < 2 ? text.minimum : text.invalid}</p>}
      {preview && <fieldset>
        <legend>{text.preview}</legend>
        <p>{connections.find(connection => connection.id === target.connectionId)?.name ?? target.connectionId} / <strong>{preview.confirmation}</strong></p>
        <ul>{preview.tables.map(table => <li key={table.source}>{table.source} → {table.target} · {text.rows(table.rows)}</li>)}</ul>
        <details><summary>{text.sql}</summary><pre className="pg-create-sql">{preview.sql}</pre></details>
        <Field label={text.confirm}><input aria-label={text.confirm} value={confirmation} onChange={event => setConfirmation(event.target.value)}/></Field>
        <button className="primary" disabled={disabled || preview.confirmation !== confirmation} onClick={() => void perform(true)}>{text.apply}</button>
      </fieldset>}
      {running && <p role="status">{running === 'catalogue' ? text.loading : text.busy}</p>}
      {message && <p role="status">{message}</p>}
      <ErrorBox message={error}/>
    </div>
    <footer className="modal-footer">
      <button disabled={busy} onClick={close}>{text.close}</button>
      <button disabled={busy} onClick={() => { if (!active.current) onBack(); }}>{text.back}</button>
      {running === 'transfer' && <button disabled={cancelling} onClick={() => void cancel()}>{text.cancel}</button>}
      <button className="primary" disabled={disabled || !ready} onClick={() => void perform(false)}>{text.preview}</button>
    </footer>
  </Modal>;
}
