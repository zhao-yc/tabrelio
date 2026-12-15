import { useEffect, useRef, useState } from 'react';
import type { TableInfo } from '../../shared/contracts';
import type { MysqlDataTransferEndpoint } from '../../shared/mysqlDataTransfer';
import type { PostgresMysqlTransferPreview, SqliteMysqlTransferPreviewInput } from '../../shared/postgresMysqlTransfer';
import { errorMessage, invoke } from '../lib';
import { sqliteMysqlTransferZh as text } from '../locales/sqliteMysqlTransfer.zh-CN';
import { sqliteTableDraft } from '../sqliteTableBrowser';
import { acquireWorkspaceBusy, useWorkspace } from '../store';
import { SqliteTransferFilter, type SqliteTransferFilterDraft } from './SqliteTransferFilter';
import { ErrorBox, Field, Modal } from './ui';

const emptyFilter = (): SqliteTransferFilterDraft => ({ mode: 'and', filters: [] });
const release = (preview: PostgresMysqlTransferPreview) =>
  void invoke('mysql.dataTransfer.crossRelease', { previewId: preview.previewId }).catch(() => undefined);

/** 目录和预览只属于当前表页；写入阶段由主进程复核原预览，窗口只展示真实回执。 */
export function SqliteMysqlTransferDialog({ target, table, tabId, isCurrent, onClose, onCommitted }: {
  target: MysqlDataTransferEndpoint; table: string; tabId: string; isCurrent(): boolean; onClose(): void; onCommitted(): void;
}) {
  const connections = useWorkspace(state => state.connections);
  const [connectionId, setConnectionId] = useState(''), [sourceTable, setSourceTable] = useState('');
  const sourceVersion = useWorkspace(state => state.connectionVersions[connectionId] ?? 0);
  const [tables, setTables] = useState<string[]>(), [sourceFields, setSourceFields] = useState<string[]>();
  const [targetInfo, setTargetInfo] = useState<TableInfo>();
  const [filter, setFilter] = useState(emptyFilter), [mapping, setMapping] = useState<Record<string, string>>({});
  const [mode, setMode] = useState<SqliteMysqlTransferPreviewInput['mode']>('append'), [keyName, setKeyName] = useState('');
  const [preview, setPreview] = useState<PostgresMysqlTransferPreview>();
  const [busy, setBusy] = useState<'preview' | 'apply'>(), [error, setError] = useState(''), [receipt, setReceipt] = useState('');
  const active = useRef<string>(undefined), currentPreview = useRef<PostgresMysqlTransferPreview>(undefined);
  const targetColumns = targetInfo?.columns.filter(field => !field.generated) ?? [];
  const sourceFor = (name: string) => Object.hasOwn(mapping, name) ? mapping[name] : sourceFields?.includes(name) ? name : '';
  const fields = targetColumns.flatMap(({ name }) => {
    const source = sourceFor(name);
    return source && sourceFields?.includes(source) ? [{ source, target: name }] : [];
  });
  const keys = targetInfo?.transferMatchKeys?.filter(key => key.columns.every(name => fields.some(field => field.target === name))) ?? [];
  const key = keys.find(key => key.name === keyName) ?? keys[0];
  const source = { database: 'main' as const, connectionId };
  const canPreview = !!targetInfo && !!sourceTable && !!fields.length && (mode === 'append' || !!key) &&
    new Set(fields.map(field => field.source)).size === fields.length;

  useEffect(() => {
    let current = true;
    void invoke('mysql.dataTransfer.fields', { ...target, table, taskId: crypto.randomUUID() }).then(info => {
      if (current) setTargetInfo(info);
    }).catch(reason => { if (current) setError(errorMessage(reason)); });
    return () => { current = false; };
  }, [target.connectionId, target.database, table]);

  useEffect(() => {
    setTables(undefined);
    if (!connectionId) return;
    let current = true;
    void invoke('metadata.objects', { connectionId, database: 'main', tableDetails: true }).then(objects => {
      if (current) setTables(objects.filter(item => item.kind === 'table' &&
        (item.details?.relation === 'rowid' || item.details?.relation === 'withoutRowid')).map(item => item.name));
    }).catch(reason => { if (current) setError(errorMessage(reason)); });
    return () => { current = false; };
  }, [connectionId, sourceVersion]);

  useEffect(() => {
    setSourceFields(undefined);
    if (!connectionId || !sourceTable) return;
    let current = true;
    void invoke('metadata.tableElements', { connectionId, database: 'main', table: sourceTable }).then(info => {
      if (current) setSourceFields(info.columns.map(field => field.name));
    }).catch(reason => { if (current) setError(errorMessage(reason)); });
    return () => { current = false; };
  }, [connectionId, sourceTable, sourceVersion]);

  useEffect(() => () => {
    if (active.current) void invoke('query.cancel', { taskId: active.current }).catch(() => undefined);
    active.current = undefined;
    if (currentPreview.current) release(currentPreview.current);
  }, []);

  function forgetPreview() {
    if (currentPreview.current) release(currentPreview.current);
    currentPreview.current = undefined;
    setPreview(undefined);
  }

  async function run(action: 'preview' | 'apply') {
    if (active.current || !isCurrent() || (action === 'preview' ? !canPreview : !preview)) return;
    const taskId = crypto.randomUUID();
    active.current = taskId;
    setBusy(action); setError(''); setReceipt('');
    let lease: ReturnType<typeof acquireWorkspaceBusy> | undefined;
    try {
      lease = acquireWorkspaceBusy(tabId);
      if (action === 'preview') {
        const draft = sqliteTableDraft({ ...source, table: sourceTable }, 1, filter.mode, filter.filters, []);
        const result = await invoke('mysql.dataTransfer.sqlitePreview', { taskId, source: { ...source, table: sourceTable,
          mode: draft.mode, filters: draft.filters }, target, table, mode, fields, ...(mode === 'append' ? {} : { key }) });
        if (active.current !== taskId || !isCurrent()) release(result);
        else { currentPreview.current = result; setPreview(result); }
      } else {
        const result = await invoke('mysql.dataTransfer.sqliteApply', { taskId, source, target, previewId: preview!.previewId, confirmed: true });
        if (active.current !== taskId) return;
        if (result.status === 'committed') {
          setReceipt([text.committed(result.tables[0].records), result.tables[0].counts && text.counts(result.tables[0].counts),
            result.message].filter(Boolean).join(' '));
          onCommitted();
        } else setError(result.message);
      }
    } catch (reason) {
      if (active.current === taskId) setError(errorMessage(reason));
    } finally {
      lease?.release();
      if (active.current === taskId) {
        if (action === 'apply') forgetPreview();
        active.current = undefined;
        setBusy(undefined);
      }
    }
  }

  const frozen = !!busy || !!preview || !!receipt;
  return <Modal title={text.entry} wide onClose={() => { if (!active.current) onClose(); }}>
    <div className="modal-content">
      <p>{target.database}.{table}</p>
      <Field label={text.sourceConnection}><select aria-label={text.sourceConnection} value={connectionId} disabled={frozen} onChange={event => {
        setConnectionId(event.target.value); setSourceTable(''); setSourceFields(undefined); setMapping({}); setFilter(emptyFilter()); setError('');
      }}>
        <option value="">—</option>{connections.filter(connection => connection.dialect === 'sqlite')
          .map(connection => <option key={connection.id} value={connection.id}>{connection.name}</option>)}
      </select></Field>
      <Field label={text.sourceTable}><select aria-label={text.sourceTable} value={sourceTable} disabled={frozen || !tables?.length} onChange={event => {
        setSourceTable(event.target.value); setSourceFields(undefined); setMapping({}); setFilter(emptyFilter()); setError('');
      }}>
        <option value="">—</option>{tables?.map(name => <option key={name} value={name}>{name}</option>)}
      </select></Field>
      {!error && (!targetInfo || connectionId && !tables || sourceTable && !sourceFields) && <p role="status">{text.loading}</p>}
      {sourceTable && sourceFields && <SqliteTransferFilter key={JSON.stringify([connectionId, sourceVersion, sourceTable])}
        connectionId={connectionId} table={sourceTable} title={text.sourceFilter} draft={filter} disabled={frozen} onChange={setFilter}/>}
      {sourceFields && !!targetColumns.length && <details open>
        <summary>{text.fields}</summary>
        {targetColumns.map(({ name, type }) => <Field key={name} label={`${name} · ${type}`}>
          <select aria-label={text.field(name)} value={sourceFor(name)} disabled={frozen}
            onChange={event => { const value = event.target.value; setMapping(previous => ({ ...previous, [name]: value })); }}>
            <option value="">{text.omit}</option>{sourceFields.map(field => <option key={field} value={field}>{field}</option>)}
          </select>
        </Field>)}
      </details>}
      <Field label={text.mode}><select aria-label={text.mode} value={mode} disabled={frozen} onChange={event => setMode(event.target.value as typeof mode)}>
        {(Object.keys(text.modes) as typeof mode[]).map(value => <option key={value} value={value}>{text.modes[value]}</option>)}
      </select></Field>
      {mode !== 'append' && (key ? <Field label={text.key}><select aria-label={text.key} value={key.name} disabled={frozen} onChange={event => setKeyName(event.target.value)}>
        {keys.map(item => <option key={item.name} value={item.name}>{item.name} ({item.columns.join(', ')})</option>)}
      </select></Field> : <p>{text.missingKey}</p>)}
      {preview && <div role="status">
        <p>{text.previewed(preview.records)}</p>
        {preview.tables[0].matching && <p>{text.counts(preview.tables[0].matching.counts)}</p>}
        {!!preview.tables[0].defaultFields.length && <p>{text.defaults(preview.tables[0].defaultFields)}</p>}
      </div>}
      {error && <ErrorBox message={error}/>}
      {receipt && <p role="status">{receipt}</p>}
      {busy && <p role="status">{busy === 'preview' ? text.previewing : text.applying}</p>}
      <div className="dialog-actions">
        {busy ? <button type="button" onClick={() => { if (active.current) void invoke('query.cancel', { taskId: active.current })
          .catch(reason => setError(errorMessage(reason))); }}>{text.cancel}</button> : <button type="button" onClick={onClose}>{text.close}</button>}
        {!receipt && (preview ? <>
          <button type="button" disabled={!!busy} onClick={forgetPreview}>{text.reconfigure}</button>
          <button type="button" className="primary" disabled={!!busy} onClick={() => void run('apply')}>{text.apply}</button>
        </> : <button type="button" className="primary" disabled={!!busy || !canPreview} onClick={() => void run('preview')}>{text.preview}</button>)}
      </div>
    </div>
  </Modal>;
}
