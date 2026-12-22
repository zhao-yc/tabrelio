import { useEffect, useRef, useState } from 'react';
import type { DataTransferProfileSummary } from '../../shared/dataTransferProfiles';
import { isPostgresSqlExportColumn, type PostgresImportConflict, type PostgresTableImportChoice,
  type PostgresTablePage, type PostgresTableTarget } from '../../shared/postgresTable';
import { sqliteOutboundKeyMatches, type SqliteOutboundTransferConfiguration } from '../../shared/sqliteOutboundTransferProfiles';
import { errorMessage, invoke, uid } from '../lib';
import { sqlitePostgresImportZh as text } from '../locales/postgresTableImport.zh-CN';
import { sqliteOutboundTransferProfilesZh as profileText } from '../locales/sqliteOutboundTransferProfiles.zh-CN';
import { sqliteFilterDrafts, sqliteTableDraft } from '../sqliteTableBrowser';
import { acquireWorkspaceBusy, useWorkspace } from '../store';
import type { SqliteOutboundStart } from '../comparedTableTransfer';
import { dataCompareBatchZh as compareText } from '../locales/dataCompareBatch.zh-CN';
import type { SqliteTransferReview } from '../sqliteTransferReview';
import { PostgresTableImportDialog } from './PostgresTableImportDialog';
import { readSqliteOutboundProfile, SqliteOutboundTransferProfiles } from './SqliteOutboundTransferProfiles';
import { SqliteTransferFilter, type SqliteTransferFilterDraft } from './SqliteTransferFilter';
import { ErrorBox, Field, Modal } from './ui';

const emptyFilter = (): SqliteTransferFilterDraft => ({ mode: 'and', filters: [] });

/** 来源目录来自保存的 SQLite 连接。预览完成后沿用 PostgreSQL 的映射、匹配键和确认界面。 */
export function PostgresSqliteImportDialog({ target, page, isCurrent, onClose, onOutcome, initialDraft }: {
  target: PostgresTableTarget; page: PostgresTablePage; isCurrent(): boolean; onClose(): void;
  onOutcome(message: string, committed: boolean, review?: SqliteTransferReview): void;
  initialDraft?: Extract<SqliteOutboundStart, { dialect: 'postgresql' }>;
}) {
  const connections = useWorkspace(state => state.connections);
  const [connectionId, setConnectionId] = useState(initialDraft?.source.connectionId ?? '');
  const [table, setTable] = useState(initialDraft?.source.table ?? '');
  const [catalogue, setCatalogue] = useState<{ connectionId: string; version: number; names: string[] }>();
  const [filter, setFilter] = useState(() => initialDraft
    ? { mode: initialDraft.source.mode, filters: sqliteFilterDrafts(initialDraft.source.filters, uid) } : emptyFilter());
  const [prepared, setPrepared] = useState<{ choice: PostgresTableImportChoice; mapping: Record<string, string>;
    conflict?: PostgresImportConflict; source: SqliteOutboundTransferConfiguration['source']; version: number; targetVersion: number }>();
  const [loaded, setLoaded] = useState<{ selected: DataTransferProfileSummary; configuration: SqliteOutboundTransferConfiguration }>();
  const [error, setError] = useState('');
  const [previewing, setPreviewing] = useState(false);
  const operation = useRef<{ id: string; cancelled: boolean; sent: boolean }>(undefined);
  const readingProfile = useRef<object>(undefined), [profileBusy, setProfileBusy] = useState(false);
  const source = connections.find(connection => connection.id === connectionId && connection.dialect === 'sqlite');
  const version = useWorkspace(state => state.connectionVersions[connectionId] ?? 0);
  const targetVersion = useWorkspace(state => state.connectionVersions[target.connectionId] ?? 0);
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
    readingProfile.current = undefined;
    const active = operation.current;
    operation.current = undefined;
    if (active?.sent) void invoke('query.cancel', { taskId: active.id }).catch(() => undefined);
  }, []);

  /** 载入时只恢复来源设置。映射与键必须和下一次快照核对后才能交给导入窗口。 */
  async function applyProfile(selected: DataTransferProfileSummary): Promise<boolean> {
    if (operation.current || readingProfile.current || !isCurrent()) return false;
    const token = {};
    readingProfile.current = token; setProfileBusy(true);
    try {
      const configuration = await readSqliteOutboundProfile(selected, 'postgresql', target);
      if (readingProfile.current !== token || !isCurrent()) return false;
      const left = configuration.source;
      setConnectionId(left.connectionId); setTable(left.table);
      setFilter({ mode: left.mode, filters: sqliteFilterDrafts(left.filters, uid) });
      setLoaded({ selected, configuration }); setError('');
      return true;
    } finally {
      if (readingProfile.current === token) { readingProfile.current = undefined; setProfileBusy(false); }
    }
  }

  async function preview() {
    if (!source || !names?.includes(table) || operation.current || readingProfile.current || !page.exportToken) return;
    if (!isCurrent()) { if (initialDraft) setError(profileText.draftUnavailable); return; }
    const active = { id: uid(), cancelled: false, sent: false };
    operation.current = active;
    setPreviewing(true); setError('');
    let lease: ReturnType<typeof acquireWorkspaceBusy> | undefined;
    try {
      lease = acquireWorkspaceBusy(target.tabId);
      const { mode, filters } = sqliteTableDraft({ connectionId, database: 'main', table }, 1, filter.mode, filter.filters, []);
      if (loaded) {
        await readSqliteOutboundProfile(loaded.selected, 'postgresql', target);
        if (operation.current !== active || active.cancelled || !isCurrent()) return;
      }
      const currentSource = { connectionId, database: 'main' as const, table, mode, filters };
      active.sent = true;
      const result = await invoke('postgres.table.importSqlitePreview', { ...target, pageToken: page.exportToken, taskId: active.id,
        source: { connectionId, table, mode, filters } });
      if (operation.current !== active || active.cancelled || !isCurrent()) return;
      if ((useWorkspace.getState().connectionVersions[connectionId] ?? 0) !== version) throw Error(profileText.sourceChanged);
      let conflict: PostgresImportConflict | undefined;
      let mapping: Record<string, string>;
      const savedConfiguration = loaded?.configuration ?? initialDraft;
      if (savedConfiguration?.mapping) {
        const columns = new Map(page.columns.filter(isPostgresSqlExportColumn).map(column => [column.key, column.name]));
        const writable = new Set(columns.values());
        const { mapping: savedMapping, conflict: saved } = savedConfiguration;
        if (savedMapping.some(item => !result.header.includes(item.source) || !writable.has(item.target)))
          throw Error(profileText.fieldsChanged);
        if (saved) {
          const key = result.conflictKeys?.find(item => sqliteOutboundKeyMatches({ name: item.name,
            columns: item.columns.map(column => columns.get(column) ?? '') }, saved.key));
          if (!key) throw Error(profileText.keyChanged);
          conflict = { mode: saved.mode, keyId: key.id };
        }
        mapping = Object.fromEntries(savedMapping.map(item => [item.source, item.target]));
      } else mapping = Object.fromEntries(result.header.map(name => [name, name]));
      setPrepared({ choice: result, mapping, conflict, source: currentSource, version, targetVersion });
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
    if (!active.sent) return;
    void invoke('query.cancel', { taskId: active.id }).catch(reason => {
      if (operation.current === active) { active.cancelled = false; setError(errorMessage(reason)); }
    });
  }

  if (prepared) return <PostgresTableImportDialog target={target} page={page} isCurrent={isCurrent} onClose={onClose} onOutcome={onOutcome}
    initialSource={{ file: prepared.choice, mapping: prepared.mapping, format: 'json', sqliteSnapshot: true, conflict: prepared.conflict,
      transferSource: { source: prepared.source, version: prepared.version, targetVersion: prepared.targetVersion } }}/>;
  const locked = previewing || profileBusy;
  return <Modal title={text.title} wide onClose={() => { if (!operation.current && !readingProfile.current) onClose(); }}>
    <div className="modal-content">
      {initialDraft ? <p>{initialDraft.mapping ? profileText.comparisonDraft : compareText.transferDraftFromTree}</p> : <SqliteOutboundTransferProfiles disabled={locked} onApply={applyProfile}/>}
      <Field label={text.source}><select aria-label={text.source} value={connectionId} disabled={locked || !!initialDraft} onChange={event => {
        setLoaded(undefined); setConnectionId(event.target.value); setTable(''); setCatalogue(undefined); setFilter(emptyFilter()); setError('');
      }}>
        <option value="">—</option>{connections.filter(connection => connection.dialect === 'sqlite')
          .map(connection => <option key={connection.id} value={connection.id}>{connection.name}</option>)}
      </select></Field>
      <Field label={text.table}><select aria-label={text.table} value={table} disabled={locked || !!initialDraft || !names?.length} onChange={event => {
        setLoaded(undefined); setTable(event.target.value); setFilter(emptyFilter()); setError('');
      }}>
        <option value="">—</option>{names?.map(name => <option key={name} value={name}>{name}</option>)}
      </select></Field>
      {source && !names && !error && <p role="status">{text.loading}</p>}
      {names?.length === 0 && <p>{text.noTables}</p>}
      {table && names?.includes(table) && <SqliteTransferFilter key={JSON.stringify([connectionId, version, table])} connectionId={connectionId}
        table={table} title={text.filter} draft={filter} disabled={locked} onChange={setFilter}/>}
      {loaded && <button type="button" disabled={locked} onClick={() => { setLoaded(undefined); setError(''); }}>{profileText.discard}</button>}
      {error && <ErrorBox message={error}/>}
      {previewing && <p role="status">{text.reading}</p>}
      <div className="dialog-actions">
        <button type="button" disabled={profileBusy} onClick={previewing ? cancelPreview : onClose}>取消</button>
        <button type="button" className="primary" disabled={locked || !names?.includes(table)} onClick={() => void preview()}>{text.preview}</button>
      </div>
    </div>
  </Modal>;
}
