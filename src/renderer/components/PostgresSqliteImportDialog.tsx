import { useEffect, useRef, useState } from 'react';
import type { PostgresTableImportChoice, PostgresTablePage, PostgresTableTarget } from '../../shared/postgresTable';
import { errorMessage, invoke } from '../lib';
import { sqlitePostgresImportZh as text } from '../locales/postgresTableImport.zh-CN';
import { sqliteTableDraft } from '../sqliteTableBrowser';
import { acquireWorkspaceBusy, useWorkspace } from '../store';
import { PostgresTableImportDialog } from './PostgresTableImportDialog';
import { SqliteTransferFilter, type SqliteTransferFilterDraft } from './SqliteTransferFilter';
import { ErrorBox, Field, Modal } from './ui';

const emptyFilter = (): SqliteTransferFilterDraft => ({ mode: 'and', filters: [] });

/** 来源目录来自保存的 SQLite 连接。预览完成后沿用 PostgreSQL 的映射、匹配键和确认界面。 */
export function PostgresSqliteImportDialog({ target, page, isCurrent, onClose, onOutcome }: {
  target: PostgresTableTarget; page: PostgresTablePage; isCurrent(): boolean; onClose(): void;
  onOutcome(message: string, committed: boolean): void;
}) {
  const connections = useWorkspace(state => state.connections);
  const [connectionId, setConnectionId] = useState('');
  const [table, setTable] = useState('');
  const [catalogue, setCatalogue] = useState<{ connectionId: string; version: number; names: string[] }>();
  const [filter, setFilter] = useState(emptyFilter);
  const [choice, setChoice] = useState<PostgresTableImportChoice>();
  const [error, setError] = useState('');
  const [previewing, setPreviewing] = useState(false);
  const operation = useRef<{ id: string; cancelled: boolean }>(undefined);
  const source = connections.find(connection => connection.id === connectionId && connection.dialect === 'sqlite');
  const version = useWorkspace(state => state.connectionVersions[connectionId] ?? 0);
  const names = catalogue?.connectionId === connectionId && catalogue.version === version ? catalogue.names : undefined;

  useEffect(() => {
    if (!source) return;
    let current = true;
    void invoke('metadata.objects', { connectionId, database: 'main', tableDetails: true }).then(objects => {
      if (!current) return;
      setCatalogue({ connectionId, version, names: objects.filter(item => item.kind === 'table' &&
        (item.details?.relation === 'rowid' || item.details?.relation === 'withoutRowid')).map(item => item.name) });
    }).catch(reason => { if (current) setError(errorMessage(reason)); });
    return () => { current = false; };
  }, [source, connectionId, version]);

  useEffect(() => () => {
    const active = operation.current;
    operation.current = undefined;
    if (active) void invoke('query.cancel', { taskId: active.id }).catch(() => undefined);
  }, []);

  async function preview() {
    if (!source || !names?.includes(table) || operation.current || !page.exportToken || !isCurrent()) return;
    const active = { id: crypto.randomUUID(), cancelled: false };
    operation.current = active;
    setPreviewing(true); setError('');
    let lease: ReturnType<typeof acquireWorkspaceBusy> | undefined;
    try {
      lease = acquireWorkspaceBusy(target.tabId);
      const { mode, filters } = sqliteTableDraft({ connectionId, database: 'main', table }, 1, filter.mode, filter.filters, []);
      const result = await invoke('postgres.table.importSqlitePreview', { ...target, pageToken: page.exportToken, taskId: active.id,
        source: { connectionId, table, mode, filters } });
      if (operation.current === active && !active.cancelled && isCurrent()) setChoice(result);
    } catch (reason) {
      if (operation.current === active) setError(active.cancelled ? text.cancelled : errorMessage(reason));
    } finally {
      lease?.release();
      if (operation.current === active) { operation.current = undefined; setPreviewing(false); }
    }
  }

  function cancelPreview() {
    const active = operation.current;
    if (!active || active.cancelled) return;
    active.cancelled = true;
    void invoke('query.cancel', { taskId: active.id }).catch(reason => {
      if (operation.current === active) { active.cancelled = false; setError(errorMessage(reason)); }
    });
  }

  if (choice) return <PostgresTableImportDialog target={target} page={page} isCurrent={isCurrent} onClose={onClose} onOutcome={onOutcome}
    initialSource={{ file: choice, mapping: Object.fromEntries(choice.header.map(name => [name, name])), format: 'json', sqliteSnapshot: true }}/>;
  return <Modal title={text.title} wide onClose={() => { if (!operation.current) onClose(); }}>
    <div className="modal-content">
      <Field label={text.source}><select aria-label={text.source} value={connectionId} disabled={previewing} onChange={event => {
        setConnectionId(event.target.value); setTable(''); setCatalogue(undefined); setFilter(emptyFilter()); setError('');
      }}>
        <option value="">—</option>{connections.filter(connection => connection.dialect === 'sqlite')
          .map(connection => <option key={connection.id} value={connection.id}>{connection.name}</option>)}
      </select></Field>
      <Field label={text.table}><select aria-label={text.table} value={table} disabled={previewing || !names?.length} onChange={event => {
        setTable(event.target.value); setFilter(emptyFilter()); setError('');
      }}>
        <option value="">—</option>{names?.map(name => <option key={name} value={name}>{name}</option>)}
      </select></Field>
      {source && !names && !error && <p role="status">{text.loading}</p>}
      {names?.length === 0 && <p>{text.noTables}</p>}
      {table && names?.includes(table) && <SqliteTransferFilter key={JSON.stringify([connectionId, version, table])} connectionId={connectionId}
        table={table} title={text.filter} draft={filter} disabled={previewing} onChange={setFilter}/>}
      {error && <ErrorBox message={error}/>}
      {previewing && <p role="status">{text.reading}</p>}
      <div className="dialog-actions">
        <button type="button" onClick={previewing ? cancelPreview : onClose}>取消</button>
        <button type="button" className="primary" disabled={previewing || !names?.includes(table)} onClick={() => void preview()}>{text.preview}</button>
      </div>
    </div>
  </Modal>;
}
