import { useEffect, useRef, useState } from 'react';
import type { TableInfo } from '../../shared/contracts';
import type { MysqlDataTransferEndpoint } from '../../shared/mysqlDataTransfer';
import type { PostgresMysqlTransferPreview, SqliteMysqlTransferPreviewInput } from '../../shared/postgresMysqlTransfer';
import type { DataTransferProfileSummary } from '../../shared/dataTransferProfiles';
import { sqliteOutboundKeyMatches, sqliteOutboundTransferConfigurationSchema,
  type SqliteOutboundTransferConfiguration } from '../../shared/sqliteOutboundTransferProfiles';
import { errorMessage, invoke, uid } from '../lib';
import { sqliteMysqlTransferZh as text } from '../locales/sqliteMysqlTransfer.zh-CN';
import { sqliteOutboundTransferProfilesZh as profileText } from '../locales/sqliteOutboundTransferProfiles.zh-CN';
import { sqliteFilterDrafts, sqliteTableDraft } from '../sqliteTableBrowser';
import type { SqliteOutboundStart } from '../comparedTableTransfer';
import { dataCompareBatchZh as compareText } from '../locales/dataCompareBatch.zh-CN';
import { committedTransferReview, existingTransferReview, type ExistingTransferReview, type SqliteTransferReview } from '../sqliteTransferReview';
import { SqliteNetworkTransferReview } from './SqliteNetworkTransferReview';
import { acquireWorkspaceBusy, useWorkspace } from '../store';
import { readSqliteOutboundProfile, SqliteOutboundTransferProfiles } from './SqliteOutboundTransferProfiles';
import { SqliteTransferFilter, type SqliteTransferFilterDraft } from './SqliteTransferFilter';
import { ErrorBox, Field, Modal } from './ui';

const emptyFilter = (): SqliteTransferFilterDraft => ({ mode: 'and', filters: [] });
const release = (preview: PostgresMysqlTransferPreview) =>
  void invoke('mysql.dataTransfer.crossRelease', { previewId: preview.previewId }).catch(() => undefined);
const versionOf = (id: string) => useWorkspace.getState().connectionVersions[id] ?? 0;
const readTables = (connectionId: string) => invoke('metadata.objects', { connectionId, database: 'main', tableDetails: true })
  .then(items => items.filter(item => item.kind === 'table' && (item.details?.relation === 'rowid' || item.details?.relation === 'withoutRowid')).map(item => item.name));
const readFields = (connectionId: string, table: string) => invoke('metadata.tableElements', { connectionId, database: 'main', table })
  .then(info => info.columns.map(field => field.name));

/** 目录和预览只属于当前表页；写入阶段由主进程复核原预览，窗口只展示真实回执。 */
export function SqliteMysqlTransferDialog({ target, table, tabId, isCurrent, onClose, onCommitted, initialDraft }: {
  target: MysqlDataTransferEndpoint; table: string; tabId: string; isCurrent(): boolean; onClose(): void; onCommitted(): void;
  initialDraft?: Extract<SqliteOutboundStart, { dialect: 'mysql' }>;
}) {
  const connections = useWorkspace(state => state.connections);
  const [connectionId, setConnectionId] = useState(initialDraft?.source.connectionId ?? '');
  const [sourceTable, setSourceTable] = useState(initialDraft?.source.table ?? '');
  const sourceVersion = useWorkspace(state => state.connectionVersions[connectionId] ?? 0);
  const targetVersion = useWorkspace(state => state.connectionVersions[target.connectionId] ?? 0);
  const [tables, setTables] = useState<string[]>(), [sourceFields, setSourceFields] = useState<string[]>();
  const [targetInfo, setTargetInfo] = useState<TableInfo>();
  const [filter, setFilter] = useState(() => initialDraft
    ? { mode: initialDraft.source.mode, filters: sqliteFilterDrafts(initialDraft.source.filters, uid) } : emptyFilter());
  const [mapping, setMapping] = useState<Record<string, string>>(() =>
    Object.fromEntries(initialDraft?.mapping?.map(pair => [pair.target, pair.source]) ?? []));
  const [mode, setMode] = useState<SqliteMysqlTransferPreviewInput['mode']>('append'), [keyName, setKeyName] = useState('');
  const [reviewAfter, setReviewAfter] = useState(false);
  const [review, setReview] = useState<SqliteTransferReview>();
  const [preview, setPreview] = useState<PostgresMysqlTransferPreview & { review?: ExistingTransferReview }>();
  const [busy, setBusy] = useState<'preview' | 'apply'>(), [error, setError] = useState(''), [receipt, setReceipt] = useState('');
  const active = useRef<{ id: string; sent: boolean; cancelled: boolean }>(undefined);
  const currentPreview = useRef<PostgresMysqlTransferPreview>(undefined);
  const readingProfile = useRef<object>(undefined), [profileBusy, setProfileBusy] = useState(false);
  const [loaded, setLoaded] = useState<{ selected: DataTransferProfileSummary; configuration: SqliteOutboundTransferConfiguration }>();
  const targetColumns = targetInfo?.columns.filter(field => !field.generated) ?? [];
  const sourceFor = (name: string) => Object.hasOwn(mapping, name) ? mapping[name]
    : !initialDraft?.mapping && !loaded && sourceFields?.includes(name) ? name : '';
  const fields = targetColumns.flatMap(({ name }) => {
    const source = sourceFor(name);
    return source && sourceFields?.includes(source) ? [{ source, target: name }] : [];
  });
  const keys = targetInfo?.transferMatchKeys?.filter(key => key.columns.every(name => fields.some(field => field.target === name))) ?? [];
  const key = keys.find(key => key.name === keyName) ?? keys[0];
  const source = { database: 'main' as const, connectionId };
  const savedKey = loaded?.configuration.conflict?.key;
  const unavailableDraftFields = !!initialDraft && sourceFields && targetInfo && Object.entries(mapping)
    .some(([target, source]) => source && !fields.some(field => field.source === source && field.target === target));
  const canPreview = !!targetInfo && !!tables?.includes(sourceTable) && !!fields.length && (mode === 'append' || !!key) &&
    !unavailableDraftFields &&
    (!savedKey || !!key && sqliteOutboundKeyMatches(key, savedKey)) &&
    (!loaded || loaded.configuration.mapping.every(item => fields.some(field => field.source === item.source && field.target === item.target))) &&
    new Set(fields.map(field => field.source)).size === fields.length;
  let profileOptions: SqliteOutboundTransferConfiguration | undefined;
  if (canPreview) try {
    const draft = sqliteTableDraft({ ...source, table: sourceTable }, 1, filter.mode, filter.filters, []);
    const options = sqliteOutboundTransferConfigurationSchema.safeParse({ dialect: 'mysql', source: { ...source,
      table: sourceTable, mode: draft.mode, filters: draft.filters }, target: { ...target, table }, mapping: fields,
      ...(mode !== 'append' && key ? { conflict: { mode: mode === 'merge' ? 'upsert' : mode, key } } : {}) });
    if (options.success) profileOptions = options.data;
  } catch { /* 来源条件填写完整后才能另存。 */ }

  useEffect(() => {
    let current = true;
    void invoke('mysql.dataTransfer.fields', { ...target, table, taskId: crypto.randomUUID() }).then(info => {
      if (current) setTargetInfo(info);
    }).catch(reason => { if (current) setError(errorMessage(reason)); });
    return () => { current = false; };
  }, [target.connectionId, target.database, table, targetVersion]);

  useEffect(() => {
    setTables(undefined);
    if (!connectionId) return;
    let current = true;
    void readTables(connectionId).then(tables => {
      if (current) setTables(tables);
    }).catch(reason => { if (current) setError(errorMessage(reason)); });
    return () => { current = false; };
  }, [connectionId, sourceVersion]);

  useEffect(() => {
    setSourceFields(undefined);
    if (!connectionId || !sourceTable) return;
    let current = true;
    void readFields(connectionId, sourceTable).then(fields => {
      if (current) setSourceFields(fields);
    }).catch(reason => { if (current) setError(errorMessage(reason)); });
    return () => { current = false; };
  }, [connectionId, sourceTable, sourceVersion]);

  useEffect(() => () => {
    readingProfile.current = undefined;
    if (active.current?.sent) void invoke('query.cancel', { taskId: active.current.id }).catch(() => undefined);
    active.current = undefined;
    if (currentPreview.current) release(currentPreview.current);
  }, []);

  /** 只有当前的源表、可写目标字段和匹配键全部存在时才恢复表单。 */
  async function applyProfile(selected: DataTransferProfileSummary): Promise<boolean> {
    if (active.current || readingProfile.current || currentPreview.current || receipt || !isCurrent()) return false;
    const token = {};
    readingProfile.current = token; setProfileBusy(true);
    try {
      const configuration = await readSqliteOutboundProfile(selected, 'mysql', { ...target, table });
      if (readingProfile.current !== token || !isCurrent()) return false;
      const left = configuration.source;
      const leftVersion = versionOf(left.connectionId), rightVersion = versionOf(target.connectionId);
      const [names, fields, info] = await Promise.all([readTables(left.connectionId), readFields(left.connectionId, left.table),
        invoke('mysql.dataTransfer.fields', { ...target, table, taskId: uid() })]);
      if (readingProfile.current !== token || !isCurrent()) return false;
      if (leftVersion !== versionOf(left.connectionId) || rightVersion !== versionOf(target.connectionId) || !names.includes(left.table))
        throw Error(profileText.sourceChanged);
      const writable = info.columns.filter(column => !column.generated);
      const savedMappings = new Map(configuration.mapping.map(item => [item.target, item.source]));
      if (configuration.mapping.some(item => !fields.includes(item.source) || !writable.some(column => column.name === item.target)))
        throw Error(profileText.fieldsChanged);
      const saved = configuration.conflict;
      if (saved && !info.transferMatchKeys?.some(candidate => sqliteOutboundKeyMatches(candidate, saved.key))) throw Error(profileText.keyChanged);
      setMapping(Object.fromEntries(writable.map(({ name }) => [name, savedMappings.get(name) ?? ''])));
      setConnectionId(left.connectionId); setSourceTable(left.table); setTables(names); setSourceFields(fields); setTargetInfo(info);
      setFilter({ mode: left.mode, filters: sqliteFilterDrafts(left.filters, uid) });
      setMode(saved ? (saved.mode === 'upsert' ? 'merge' : saved.mode) : 'append');
      setKeyName(saved?.key.name ?? ''); setLoaded({ selected, configuration }); setError('');
      return true;
    } finally {
      if (readingProfile.current === token) { readingProfile.current = undefined; setProfileBusy(false); }
    }
  }

  function forgetPreview() {
    if (currentPreview.current) release(currentPreview.current);
    currentPreview.current = undefined;
    setPreview(undefined);
  }

  async function run(action: 'preview' | 'apply') {
    if (active.current || readingProfile.current || (action === 'preview' ? !canPreview : !preview)) return;
    if (!isCurrent()) { if (initialDraft) setError(profileText.draftUnavailable); return; }
    const taskId = crypto.randomUUID();
    const operation = { id: taskId, sent: false, cancelled: false };
    active.current = operation;
    setBusy(action); setError(''); setReceipt('');
    let lease: ReturnType<typeof acquireWorkspaceBusy> | undefined;
    try {
      lease = acquireWorkspaceBusy(tabId);
      if (action === 'preview') {
        if (loaded) {
          await readSqliteOutboundProfile(loaded.selected, 'mysql', { ...target, table });
          if (active.current !== operation || operation.cancelled || !isCurrent()) return;
          if (sourceVersion !== versionOf(connectionId) || targetVersion !== versionOf(target.connectionId)) throw Error(profileText.sourceChanged);
        }
        const draft = sqliteTableDraft({ ...source, table: sourceTable }, 1, filter.mode, filter.filters, []);
        operation.sent = true;
        const result = await invoke('mysql.dataTransfer.sqlitePreview', { taskId, source: { ...source, table: sourceTable,
          mode: draft.mode, filters: draft.filters }, target, table, mode, fields, ...(mode === 'append' ? {} : { key }) });
        if (active.current !== operation || operation.cancelled || !isCurrent()) release(result);
        else {
          const pair = result.tables[0];
          const review = profileOptions && result.tables.length === 1 && pair.source === sourceTable &&
            pair.target === table && pair.records === result.records
            ? existingTransferReview(profileOptions, result.records, { sqlite: sourceVersion, network: targetVersion },
              keys.find(candidate => candidate.name === 'PRIMARY')?.columns) : undefined;
          currentPreview.current = result;
          setReviewAfter(false);
          setPreview({ ...result, review });
        }
      } else {
        operation.sent = true;
        const result = await invoke('mysql.dataTransfer.sqliteApply', { taskId, source, target, previewId: preview!.previewId, confirmed: true });
        if (active.current !== operation) return;
        if (result.status === 'committed') {
          setReceipt([text.committed(result.tables[0].records), result.tables[0].counts && text.counts(result.tables[0].counts),
            result.message].filter(Boolean).join(' '));
          const written = result.tables[0], prepared = preview?.review;
          if (prepared && !operation.cancelled && isCurrent()) {
            const verified = result.tables.length === 1 && written.target === prepared.pair.network.table &&
              written.source === prepared.pair.sqlite.table && !written.created && !written.deleted && written.dataIncluded !== false
              ? committedTransferReview(prepared, written.records, written.counts) : undefined;
            setReview(verified);
            if (!verified && reviewAfter) setError(compareText.transferChanged);
          }
          onCommitted();
        } else setError(result.message);
      }
    } catch (reason) {
      if (active.current === operation && (!operation.cancelled || operation.sent)) setError(errorMessage(reason));
    } finally {
      lease?.release();
      if (active.current === operation) {
        if (action === 'apply') forgetPreview();
        active.current = undefined;
        setBusy(undefined);
      }
    }
  }

  function cancel() {
    const operation = active.current;
    if (!operation || operation.cancelled) return;
    operation.cancelled = true;
    if (operation.sent) void invoke('query.cancel', { taskId: operation.id }).catch(reason => {
      if (active.current === operation) { operation.cancelled = false; setError(errorMessage(reason)); }
    });
  }

  if (review && reviewAfter && !busy && !error) return <SqliteNetworkTransferReview transfer={review} back={onClose}/>;
  const frozen = !!busy || !!preview || !!receipt || profileBusy;
  return <Modal title={text.entry} wide onClose={() => { if (!active.current && !readingProfile.current) onClose(); }}>
    <div className="modal-content">
      <p>{target.database}.{table}</p>
      {initialDraft && <p>{initialDraft.mapping ? profileText.comparisonDraft : compareText.transferDraftFromTree}</p>}
      <SqliteOutboundTransferProfiles options={profileOptions} disabled={frozen} onApply={initialDraft ? undefined : applyProfile}/>
      <Field label={text.sourceConnection}><select aria-label={text.sourceConnection} value={connectionId} disabled={frozen || !!initialDraft} onChange={event => {
        setLoaded(undefined); setConnectionId(event.target.value); setSourceTable(''); setSourceFields(undefined); setMapping({}); setFilter(emptyFilter()); setError('');
      }}>
        <option value="">—</option>{connections.filter(connection => connection.dialect === 'sqlite')
          .map(connection => <option key={connection.id} value={connection.id}>{connection.name}</option>)}
      </select></Field>
      <Field label={text.sourceTable}><select aria-label={text.sourceTable} value={sourceTable} disabled={frozen || !!initialDraft || !tables?.length} onChange={event => {
        setLoaded(undefined); setSourceTable(event.target.value); setSourceFields(undefined); setMapping({}); setFilter(emptyFilter()); setError('');
      }}>
        <option value="">—</option>{tables?.map(name => <option key={name} value={name}>{name}</option>)}
      </select></Field>
      {!error && (!targetInfo || connectionId && !tables || sourceTable && !sourceFields) && <p role="status">{text.loading}</p>}
      {sourceTable && sourceFields && <SqliteTransferFilter key={JSON.stringify([connectionId, sourceVersion, sourceTable])}
        connectionId={connectionId} table={sourceTable} title={text.sourceFilter} draft={filter} disabled={frozen} onChange={setFilter}/>}
      {loaded && !canPreview && tables && sourceFields && targetInfo && <ErrorBox
        message={savedKey && (!key || !sqliteOutboundKeyMatches(key, savedKey)) ? profileText.keyChanged : profileText.fieldsChanged}/>}
      {unavailableDraftFields && <>
        <ErrorBox message={profileText.fieldsChanged}/>
        <button type="button" disabled={frozen} onClick={() => setMapping(Object.fromEntries(fields.map(pair => [pair.target, pair.source])))}>
          {profileText.removeUnavailableMapping}
        </button>
      </>}
      {loaded && !preview && !receipt && <button type="button" disabled={frozen}
        onClick={() => { setLoaded(undefined); setError(''); }}>{profileText.discard}</button>}
      {sourceFields && !!targetColumns.length && <details open>
        <summary>{text.fields}</summary>
        {targetColumns.map(({ name, type }) => <Field key={name} label={`${name} · ${type}`}>
          <select aria-label={text.field(name)} value={sourceFor(name)} disabled={frozen}
            onChange={event => { const value = event.target.value; setLoaded(undefined); setMapping(previous => ({ ...previous, [name]: value })); }}>
            <option value="">{text.omit}</option>{sourceFields.map(field => <option key={field} value={field}>{field}</option>)}
          </select>
        </Field>)}
      </details>}
      <Field label={text.mode}><select aria-label={text.mode} value={mode} disabled={frozen} onChange={event => { setLoaded(undefined); setMode(event.target.value as typeof mode); }}>
        {(Object.keys(text.modes) as typeof mode[]).map(value => <option key={value} value={value}>{text.modes[value]}</option>)}
      </select></Field>
      {mode !== 'append' && (key ? <Field label={text.key}><select aria-label={text.key} value={key.name} disabled={frozen} onChange={event => { setLoaded(undefined); setKeyName(event.target.value); }}>
        {keys.map(item => <option key={item.name} value={item.name}>{item.name} ({item.columns.join(', ')})</option>)}
      </select></Field> : <p>{text.missingKey}</p>)}
      {preview && <div role="status">
        <p>{text.previewed(preview.records)}</p>
        {preview.review && <label><input type="checkbox" checked={reviewAfter} disabled={!!busy}
          onChange={event => setReviewAfter(event.target.checked)}/>{compareText.reviewAfterCreation}</label>}
        {preview.tables[0].matching && <p>{text.counts(preview.tables[0].matching.counts)}</p>}
        {!!preview.tables[0].defaultFields.length && <p>{text.defaults(preview.tables[0].defaultFields)}</p>}
      </div>}
      {error && <ErrorBox message={error}/>}
      {receipt && <p role="status">{receipt}</p>}
      {busy && <p role="status">{busy === 'preview' ? text.previewing : text.applying}</p>}
      <div className="dialog-actions">
        {busy ? <button type="button" onClick={cancel}>{text.cancel}</button> : <button type="button" disabled={profileBusy} onClick={onClose}>{text.close}</button>}
        {receipt && review && !error && <button type="button" disabled={!!busy} onClick={() => setReviewAfter(true)}>{compareText.reviewExisting}</button>}
        {!receipt && (preview ? <>
          <button type="button" disabled={!!busy} onClick={forgetPreview}>{text.reconfigure}</button>
          <button type="button" className="primary" disabled={!!busy} onClick={() => void run('apply')}>{text.apply}</button>
        </> : <button type="button" className="primary" disabled={frozen || !canPreview} onClick={() => void run('preview')}>{text.preview}</button>)}
      </div>
    </div>
  </Modal>;
}
