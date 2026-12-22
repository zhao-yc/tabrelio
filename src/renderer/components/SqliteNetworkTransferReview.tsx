import { useState } from 'react';
import type { SqliteNetworkCompareProfile, SqliteNetworkCompareScope } from '../../shared/sqliteNetworkCompare';
import { dataCompareBatchZh as text } from '../locales/dataCompareBatch.zh-CN';
import { createdReviewCurrent, type SqliteCreatedTableReview } from '../sqliteCreatedTableReview';
import { useWorkspace } from '../store';
import { SqliteDataCompareDialog } from './SqliteDataCompareDialog';
import { ErrorBox, Modal } from './ui';

type Props = { back(): void } & ({ pair: SqliteNetworkCompareScope; created?: never } | { created: SqliteCreatedTableReview; pair?: never });

/** 历史回执和本次建表共用固定方向的只读入口。切换方案重建视图，不继承旧差异或勾选。 */
export function SqliteNetworkTransferReview({ pair, created, back }: Props) {
  const connections = useWorkspace(state => state.connections);
  const current = useWorkspace(state => !created || createdReviewCurrent(created, state.connectionVersions));
  const [view, setView] = useState<{ version: number; profile?: SqliteNetworkCompareProfile }>({ version: 0 });
  if (!current) return <Modal title={text.sqliteNetworkTitle} onClose={back}>
    <div className="modal-content"><ErrorBox message={text.creationChanged}/></div>
    <footer className="modal-footer"><button onClick={back}>{text.finishCreationReview}</button></footer>
  </Modal>;
  return <SqliteDataCompareDialog key={view.version} connections={connections} readOnly networkReview={created?.pair ?? pair}
    createdReview={created} initialNetworkProfile={view.profile}
    onApplyNetworkProfile={profile => setView(previous => ({ version: previous.version + 1, profile }))} onClose={back}/>;
}
