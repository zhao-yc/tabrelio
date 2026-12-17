import { useState } from 'react';
import type { ConnectionProfile } from '../../shared/contracts';
import { postgresDataCompareZh } from '../../shared/postgresDataCompare';
import { sqliteNetworkCompareScopeSchema, type SqliteNetworkCompareScope } from '../../shared/sqliteNetworkCompare';
import { dataCompareBatchZh as text } from '../locales/dataCompareBatch.zh-CN';
import { CompareEndpoint } from './ServerDataCompareDialog';
import { SqliteCompareEndpoint, SqliteDataCompareDialog } from './SqliteDataCompareDialog';
import { Field, Modal } from './ui';

const blanks = { connectionId: '', table: '' };

export function SqliteNetworkCompareDialog({ connections, onClose }: { connections: readonly ConnectionProfile[]; onClose(): void }) {
  const sqliteConnections = connections.filter(item => item.dialect === 'sqlite' && !!item.sqlite.filePath && !item.pendingFiles?.length);
  const postgres = connections.filter(item => item.dialect === 'postgresql' && !item.pendingFiles?.length);
  const mysql = connections.filter(item => (item.dialect === 'mysql' || item.dialect === 'mariadb') && !item.pendingFiles?.length);
  const [sqliteSide, setSqliteSide] = useState<SqliteNetworkCompareScope['sqliteSide']>('source');
  const [dialect, setDialect] = useState<'postgres' | 'mysql'>(postgres.length ? 'postgres' : 'mysql');
  const [sqlite, setSqlite] = useState(blanks);
  const [network, setNetwork] = useState({ ...blanks, database: '' });
  const [comparison, setComparison] = useState<SqliteNetworkCompareScope>();
  const networkConnections = dialect === 'postgres' ? postgres : mysql;

  if (comparison) {
    const { sqlite, network, sqliteSide } = comparison;
    const initialPair = sqliteSide === 'source' ? { source: sqlite, target: network } : { source: network, target: sqlite };
    return <SqliteDataCompareDialog connections={connections} initialPair={initialPair} networkReview={comparison}
      selectedNetworkTables onClose={() => setComparison(undefined)}/>;
  }
  const scope = sqliteNetworkCompareScopeSchema.safeParse({ sqliteSide, sqlite: { ...sqlite, database: 'main' },
    network: dialect === 'postgres' ? network : { ...network, family: 'mysql' } });
  const ready = scope.success && sqliteConnections.some(item => item.id === sqlite.connectionId) &&
    networkConnections.some(item => item.id === network.connectionId);
  const sqliteEditor = <SqliteCompareEndpoint label={sqliteSide === 'source' ? postgresDataCompareZh.source : postgresDataCompareZh.target}
    connections={sqliteConnections} disabled={false} selection={sqlite} change={setSqlite}/>;
  const networkEditor = <CompareEndpoint key={dialect} label={sqliteSide === 'target' ? postgresDataCompareZh.source : postgresDataCompareZh.target}
    connections={networkConnections} disabled={false} value={network} dialect={dialect} change={setNetwork}/>;

  return <Modal title={text.sqliteNetworkTitle} onClose={onClose} wide>
    <div className="modal-content">
      <div className="sqlite-data-compare-pair">
        <Field label={text.sqliteNetworkDirection}>
          <select aria-label={text.sqliteNetworkDirection} value={sqliteSide} onChange={event => setSqliteSide(event.target.value === 'target' ? 'target' : 'source')}>
            <option value="source">{text.sqliteOnLeft}</option><option value="target">{text.sqliteOnRight}</option>
          </select>
        </Field>
        <Field label={text.sqliteNetworkFamily}>
          <select aria-label={text.sqliteNetworkFamily} value={dialect} onChange={event => {
            setDialect(event.target.value === 'postgres' ? 'postgres' : 'mysql');
            setNetwork({ ...blanks, database: '' });
          }}>
            <option value="postgres" disabled={!postgres.length}>PostgreSQL</option>
            <option value="mysql" disabled={!mysql.length}>MySQL／MariaDB</option>
          </select>
        </Field>
      </div>
      <div className="sqlite-data-compare-pair">
        {sqliteSide === 'source' ? <>{sqliteEditor}{networkEditor}</> : <>{networkEditor}{sqliteEditor}</>}
      </div>
    </div>
    <footer className="modal-footer">
      <button className="primary" disabled={!ready} onClick={() => { if (ready && scope.success) setComparison(scope.data); }}>
        {text.openNetworkComparison}
      </button>
    </footer>
  </Modal>;
}
