import { useState } from 'react';
import { dataTransferReceiptZh as text } from '../../shared/dataTransferReceipt';
import type { SqliteNetworkCompareProfile, SqliteNetworkCompareScope } from '../../shared/sqliteNetworkCompare';
import { useWorkspace } from '../store';
import { bindTransferReceiptReview, transferReceiptConnectionMatches, type TransferReceiptReview } from '../transferReceiptReview';
import { PairedDataCompareDialog } from './PairedDataCompareDialog';
import { PostgresMysqlTransferDialog } from './PostgresMysqlTransferDialog';
import { SqliteDataCompareDialog } from './SqliteDataCompareDialog';
import { ErrorBox, Field, Modal } from './ui';

/** 应用方案重建只读视图，丢弃旧差异。回执绑定独立于方案，不允许借载入切换表或开启同步。 */
function SqliteNetworkReceiptReview({ pair, back }: { pair: SqliteNetworkCompareScope; back(): void }) {
  const connections = useWorkspace(state => state.connections);
  const [view, setView] = useState<{ version: number; profile?: SqliteNetworkCompareProfile }>({ version: 0 });
  return <SqliteDataCompareDialog key={view.version} connections={connections} readOnly networkReview={pair}
    initialNetworkProfile={view.profile} onApplyNetworkProfile={profile => setView(previous => ({ version: previous.version + 1, profile }))}
    onClose={back}/>;
}

export function TransferReceiptReviewDialog({ review, onClose }: { review: TransferReceiptReview; onClose(): void }) {
  const connections = useWorkspace(state => state.connections);
  const [selection, setSelection] = useState({ source: '', target: '' });
  const [configuration, setConfiguration] = useState<ReturnType<typeof bindTransferReceiptReview>>();
  const source = connections.find(connection => connection.id === selection.source);
  const target = connections.find(connection => connection.id === selection.target);
  const bound = source && target && bindTransferReceiptReview(review, source, target);
  if (configuration) {
    const back = () => setConfiguration(undefined);
    if ('family' in configuration) return <PairedDataCompareDialog configuration={configuration} connections={connections} readOnly onClose={back}/>;
    if ('sqliteSide' in configuration) {
      return <SqliteNetworkReceiptReview pair={configuration} back={back}/>;
    }
    return <PostgresMysqlTransferDialog receiptReview={configuration} onClose={back}
      postgres={connections.filter(item => item.dialect === 'postgresql')} mysql={connections.filter(item => item.dialect === 'mysql' || item.dialect === 'mariadb')}/>;
  }
  return <Modal title={text.review} onClose={onClose}>
    <div className="modal-content">
      <p>{review.family === 'sqlite-network' ? text.networkReviewIntro : text.reviewIntro}</p>
      <div className="sqlite-data-compare-pair">
        {(['source', 'target'] as const).map(side => {
          const endpoint = review[side];
          const choices = connections.filter(connection => transferReceiptConnectionMatches(connection, endpoint));
          const label = side === 'source' ? text.reviewSource : text.reviewTarget;
          return <div key={side}>
            <p>{text[side]} · {endpoint.connection} / {endpoint.database}</p>
            <Field label={label}>
              <select aria-label={label} value={selection[side]} onChange={event => setSelection({ ...selection, [side]: event.target.value })}>
                <option value="">{text.chooseConnection}</option>
                {choices.map(connection => <option key={connection.id} value={connection.id}>
                  {[connection.name, connection.group, connection.dialect === 'sqlite' ? connection.sqlite.fileName : `${connection.host}:${connection.port}`]
                    .filter(Boolean).join(' · ')}
                </option>)}
              </select>
            </Field>
            {!choices.length && <p>{text.noConnections}</p>}
          </div>;
        })}
      </div>
      <ErrorBox message={source && target && !bound ? text.invalidReview : undefined}/>
    </div>
    <footer className="modal-footer">
      <button className="primary" disabled={!bound} onClick={() => { if (bound) setConfiguration(bound); }}>{text.openReview}</button>
      <button onClick={onClose}>{text.returnToTasks}</button>
    </footer>
  </Modal>;
}
