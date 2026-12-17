import { useCallback, useEffect, useState } from 'react';
import type { PostgresTablePage } from '../../shared/postgresTable';
import type { SqliteOutboundTransferConfiguration } from '../../shared/sqliteOutboundTransferProfiles';
import { errorMessage, invoke, uid } from '../lib';
import { sqlitePostgresImportZh as postgresText } from '../locales/postgresTableImport.zh-CN';
import { sqliteOutboundTransferProfilesZh as profileText } from '../locales/sqliteOutboundTransferProfiles.zh-CN';
import { dataCompareBatchZh as compareText } from '../locales/dataCompareBatch.zh-CN';
import { useWorkspace } from '../store';
import { tableDropTabMatches } from '../tableDropUi';
import { PostgresSqliteImportDialog } from './PostgresSqliteImportDialog';
import { SqliteMysqlTransferDialog } from './SqliteMysqlTransferDialog';
import { ErrorBox, Modal } from './ui';

/** 比较窗口借用现有传输能力。PostgreSQL 原页令牌属于独立表页，无需切换或覆盖工作区标签。 */
export function ComparedSqliteOutboundTransfer({ draft, onCommitted, onClose }: {
  draft: SqliteOutboundTransferConfiguration; onCommitted(): void; onClose(): void;
}) {
  const [target] = useState(() => ({ ...draft.target, tabId: uid() }));
  const [versions] = useState(() => {
    const state = useWorkspace.getState();
    return [draft.source.connectionId, target.connectionId].map(id => state.connectionVersions[id] ?? 0);
  });
  const [page, setPage] = useState<PostgresTablePage>();
  const [error, setError] = useState('');
  const current = useCallback(() => {
    const state = useWorkspace.getState();
    const validRoutes = [draft.source.connectionId, target.connectionId].every((id, index) =>
      (state.connectionVersions[id] ?? 0) === versions[index] && state.connections.some(profile => profile.id === id && !profile.pendingFiles?.length));
    return validRoutes && !state.settings.tabs.some(tab => tableDropTabMatches(tab, target) &&
      (state.activeJobs[tab.id] || state.dirtyTabs[tab.id]));
  }, [draft.source.connectionId, target, versions]);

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

  if (page) return <PostgresSqliteImportDialog target={target} page={page} isCurrent={current} initialDraft={draft} onClose={onClose}
    onOutcome={(message, committed) => {
      if (committed) onCommitted();
      useWorkspace.getState().notify(message, !committed);
      onClose();
    }}/>;

  return <Modal title={postgresText.title} onClose={onClose}>
    <div className="modal-content">
      <ErrorBox message={error}/>
      {!error && <p role="status">{postgresText.targetLoading}</p>}
    </div>
    <footer className="modal-footer"><button onClick={onClose}>{compareText.backToDataComparison}</button></footer>
  </Modal>;
}
