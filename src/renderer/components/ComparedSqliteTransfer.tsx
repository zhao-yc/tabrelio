import { useCallback, useEffect, useRef, useState } from 'react';
import type { PostgresTablePage, PostgresTableTarget } from '../../shared/postgresTable';
import type { SqliteNetworkImportDraft } from '../../shared/sqliteNetworkImportProfiles';
import type { SqliteOutboundTransferConfiguration } from '../../shared/sqliteOutboundTransferProfiles';
import type { ComparedSqliteTransferDraft } from '../comparedTableTransfer';
import { errorMessage, invoke, uid } from '../lib';
import { sqlitePostgresImportZh as postgresText } from '../locales/postgresTableImport.zh-CN';
import { sqliteOutboundTransferProfilesZh as profileText } from '../locales/sqliteOutboundTransferProfiles.zh-CN';
import { mysqlSqliteImportZh, postgresSqliteImportZh, sqliteNetworkImportProfilesZh as sqliteText,
  sqliteTableImportZh, sqliteImportCommittedMessage } from '../locales/sqliteTableImport.zh-CN';
import { dataCompareBatchZh as compareText } from '../locales/dataCompareBatch.zh-CN';
import { acquireWorkspaceBusy, useWorkspace, type WorkspaceBusyLease } from '../store';
import { tableDropTabMatches } from '../tableDropUi';
import type { SqliteTransferReview } from '../sqliteTransferReview';
import { SqliteNetworkTransferReview } from './SqliteNetworkTransferReview';
import { PostgresSqliteImportDialog } from './PostgresSqliteImportDialog';
import { SqliteMysqlTransferDialog } from './SqliteMysqlTransferDialog';
import { SqliteTableImportDialog, SqliteTableImportSource } from './SqliteTableImportDialog';
import { ErrorBox, Modal } from './ui';

/** 比较窗口持有原连接配置。已有表页的活动作业和草稿优先于新写入。 */
export function ComparedSqliteTransfer({ draft, onCommitted, onDirtyChange, onClose }: {
  draft: ComparedSqliteTransferDraft; onCommitted(): void; onDirtyChange(dirty: boolean): void; onClose(): void;
}) {
  const { source, target: destination } = draft.configuration;
  const [target] = useState(() => ({ ...destination, tabId: uid() }));
  const [versions] = useState(() => {
    const state = useWorkspace.getState();
    return [source.connectionId, target.connectionId].map(id => state.connectionVersions[id] ?? 0);
  });
  const current = useCallback(() => {
    const state = useWorkspace.getState();
    const validRoutes = [source.connectionId, target.connectionId].every((id, index) =>
      (state.connectionVersions[id] ?? 0) === versions[index] && state.connections.some(profile => profile.id === id && !profile.pendingFiles?.length));
    const right = state.connections.find(profile => profile.id === target.connectionId);
    return validRoutes && !state.settings.tabs.some(tab => tableDropTabMatches(tab, target) &&
      (state.activeJobs[tab.id] || state.dirtyTabs[tab.id])) &&
      (right?.dialect !== 'sqlite' || !!right.sqlite.filePath && !right.sqlite.readOnly);
  }, [source.connectionId, target, versions]);

  if (draft.family === 'sqlite-inbound') return <ComparedSqliteInboundTransfer draft={draft.configuration} tabId={target.tabId}
    current={current} onCommitted={onCommitted} onDirtyChange={onDirtyChange} onClose={onClose}/>;
  return <ComparedSqliteOutboundTransfer draft={draft.configuration} target={target}
    current={current} onCommitted={onCommitted} onClose={onClose}/>;
}

/** PostgreSQL 原页令牌属于独立表页，无需切换或覆盖工作区标签。 */
function ComparedSqliteOutboundTransfer({ draft, target, current, onCommitted, onClose }: {
  draft: SqliteOutboundTransferConfiguration; target: PostgresTableTarget;
  current(): boolean; onCommitted(): void; onClose(): void;
}) {
  const [review, setReview] = useState<SqliteTransferReview>();
  const [page, setPage] = useState<PostgresTablePage>();
  const [error, setError] = useState('');

  useEffect(() => {
    if (draft.dialect !== 'postgresql') return;
    let active = true;
    let token: string | undefined;
    const release = (pageToken: string) => void invoke('postgres.table.release', { ...target, pageToken }).catch(() => undefined);
    if (!current()) {
      setError(profileText.draftUnavailable);
      return;
    }
    void invoke('postgres.table.page', { ...target, offset: 0, limit: 1 }).then(result => {
      const pageToken = result.exportToken ?? result.pageToken;
      if (!active || !current() || !result.canImport || !result.exportToken) {
        if (pageToken) release(pageToken);
        if (active) setError(current() ? profileText.targetUnavailable : profileText.draftUnavailable);
        return;
      }
      token = pageToken;
      setPage(result);
    }).catch(reason => { if (active) setError(errorMessage(reason)); });
    return () => { active = false; if (token) release(token); };
  }, [current, draft.dialect, target]);

  if (draft.dialect === 'mysql') return <SqliteMysqlTransferDialog target={{ connectionId: target.connectionId, database: target.database }}
    table={target.table} tabId={target.tabId} isCurrent={current} initialDraft={draft} onClose={onClose} onCommitted={onCommitted}/>;

  if (review) return <SqliteNetworkTransferReview transfer={review} back={onClose}/>;
  if (page) return <PostgresSqliteImportDialog target={target} page={page} isCurrent={current} initialDraft={draft} onClose={onClose}
    onOutcome={(message, committed, nextReview) => {
      if (committed) onCommitted();
      useWorkspace.getState().notify(message, !committed);
      if (nextReview) setReview(nextReview);
      else onClose();
    }}/>;

  return <TargetCheck title={postgresText.title} loading={postgresText.targetLoading} error={error} onClose={onClose}/>;
}

/** 单行只读定位确认目标表。检查、预览和写入继续由原 SQLite 导入控制器负责。 */
function ComparedSqliteInboundTransfer({ draft, tabId, current, onCommitted, onDirtyChange, onClose }: {
  draft: SqliteNetworkImportDraft; tabId: string; current(): boolean;
  onCommitted(): void; onDirtyChange(dirty: boolean): void; onClose(): void;
}) {
  const [source, setSource] = useState<SqliteTableImportSource>();
  const [error, setError] = useState('');
  const busy = useRef<WorkspaceBusyLease>(undefined);
  const family = 'family' in draft.source ? 'mysql' : 'postgresql';
  useEffect(() => {
    let active = true;
    if (!current()) { setError(sqliteText.compareTargetUnavailable); return; }
    void invoke('sqlite.tablePage', { ...draft.target, taskId: uid(), filters: [], mode: 'and', sort: [], offset: 0, limit: 1 }).then(page => {
      if (!active) return;
      if (!current()) { setError(sqliteText.compareTargetUnavailable); return; }
      if (page.target.connectionId !== draft.target.connectionId || page.target.table !== draft.target.table || page.target.kind !== 'table')
        throw Error(sqliteText.compareTargetUnavailable);
      setSource(new SqliteTableImportSource(page, false, [page], () => active && current()));
    }).catch(reason => { if (active) setError(errorMessage(reason)); });
    return () => { active = false; };
  }, [current, draft.target]);

  if (!source) return <TargetCheck title={family === 'mysql' ? mysqlSqliteImportZh.title : postgresSqliteImportZh.title}
    loading={sqliteText.compareTargetLoading} error={error} onClose={onClose}/>;
  return <SqliteTableImportDialog source={source} initialDatabase={draft} databaseFamily={family} onClose={onClose}
    onDirtyChange={onDirtyChange} onActivity={delta => {
      if (delta === 1) {
        if (!current() || busy.current) throw Error(sqliteText.compareTargetUnavailable);
        busy.current = acquireWorkspaceBusy(tabId);
      } else {
        busy.current?.release(); busy.current = undefined;
      }
    }} onCommitted={(value, changed) => {
      if (!changed) onCommitted();
      useWorkspace.getState().notify(changed ? sqliteTableImportZh.committedStale : sqliteImportCommittedMessage(value.fact), changed);
    }} onCleanupError={message => useWorkspace.getState().notify(message, true)}/>;
}

function TargetCheck({ title, loading, error, onClose }: { title: string; loading: string; error: string; onClose(): void }) {
  return <Modal title={title} onClose={onClose}>
    <div className="modal-content"><ErrorBox message={error}/>{!error && <p role="status">{loading}</p>}</div>
    <footer className="modal-footer"><button onClick={onClose}>{compareText.backToDataComparison}</button></footer>
  </Modal>;
}
