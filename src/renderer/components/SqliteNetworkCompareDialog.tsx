import { useEffect, useRef, useState } from 'react';
import type { ConnectionProfile } from '../../shared/contracts';
import { postgresDataCompareZh } from '../../shared/postgresDataCompare';
import { sqliteNetworkCompareProfileScope, sqliteNetworkCompareScopeSchema, type SqliteNetworkCompareProfile, type SqliteNetworkCompareScope } from '../../shared/sqliteNetworkCompare';
import type { RenderComparedTransfer } from '../comparedTableTransfer';
import { dataCompareBatchZh as text } from '../locales/dataCompareBatch.zh-CN';
import { SqliteNetworkCompareProfiles } from './SqliteNetworkCompareProfiles';
import { CompareEndpoint } from './ServerDataCompareDialog';
import { SqliteCompareEndpoint, SqliteDataCompareDialog } from './SqliteDataCompareDialog';
import type { RenderSqliteNetworkStructure } from './SqliteNetworkStructureDialog';
import { Field, Modal } from './ui';

const blanks = { connectionId: '', table: '' };

export function SqliteNetworkCompareDialog({ connections, renderTransfer, renderNetworkStructure, onClose, initialPair, startStructure }: {
  startStructure?: boolean;
  initialPair?: SqliteNetworkCompareScope;
  connections: readonly ConnectionProfile[]; renderTransfer?: RenderComparedTransfer; renderNetworkStructure?: RenderSqliteNetworkStructure; onClose(): void;
}) {
  const sqliteConnections = connections.filter(item => item.dialect === 'sqlite' && !!item.sqlite.filePath && !item.pendingFiles?.length);
  const postgres = connections.filter(item => item.dialect === 'postgresql' && !item.pendingFiles?.length);
  const mysql = connections.filter(item => (item.dialect === 'mysql' || item.dialect === 'mariadb') && !item.pendingFiles?.length);
  const [sqliteSide, setSqliteSide] = useState<SqliteNetworkCompareScope['sqliteSide']>(initialPair?.sqliteSide ?? 'source');
  const [dialect, setDialect] = useState<'postgres' | 'mysql'>(initialPair
    ? 'family' in initialPair.network ? 'mysql' : 'postgres' : postgres.length ? 'postgres' : 'mysql');
  const [sqlite, setSqlite] = useState(initialPair?.sqlite ?? blanks);
  const [network, setNetwork] = useState(() => {
    if (!initialPair) return { ...blanks, database: '' };
    const { connectionId, database, table } = initialPair.network;
    return { connectionId, database, table };
  });
  const [comparison, setComparison] = useState<Omit<SqliteNetworkCompareScope, 'sqliteSide'> & {
    version: number; profile?: SqliteNetworkCompareProfile;
  } | undefined>(initialPair && !startStructure ? { sqlite: initialPair.sqlite, network: initialPair.network, version: 0 } : undefined);
  const [structure, setStructure] = useState<SqliteNetworkCompareScope | undefined>(startStructure ? initialPair : undefined);
  const networkConnections = dialect === 'postgres' ? postgres : mysql;
  const generation = useRef(0);
  const alive = useRef(false);
  const version = generation.current;
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  function openComparison(scope: SqliteNetworkCompareScope, profile?: SqliteNetworkCompareProfile) {
    setSqliteSide(scope.sqliteSide);
    setComparison({ sqlite: scope.sqlite, network: scope.network, profile, version: ++generation.current });
  }

  function loadProfile(next: SqliteNetworkCompareProfile) {
    const scope = sqliteNetworkCompareProfileScope(next);
    const { connectionId, database, table } = scope.network;
    setSqlite(scope.sqlite);
    setNetwork({ connectionId, database, table });
    setDialect('family' in scope.network ? 'mysql' : 'postgres');
    openComparison(scope, next);
  }

  if (structure && renderNetworkStructure) return renderNetworkStructure(structure, [], result => {
    generation.current++; setSqliteSide(result.sqliteSide); setStructure(undefined);
  });
  if (comparison) {
    return <SqliteDataCompareDialog key={comparison.version} connections={connections} initialNetworkProfile={comparison.profile}
      networkReview={{ sqlite: comparison.sqlite, network: comparison.network, sqliteSide }} onNetworkSideChange={setSqliteSide}
      onApplyNetworkProfile={loadProfile} renderTransfer={renderTransfer}
      renderNetworkStructure={renderNetworkStructure} selectedNetworkTables onClose={() => { generation.current++; setComparison(undefined); }}/>;
  }
  const scope = sqliteNetworkCompareScopeSchema.safeParse({ sqliteSide, sqlite: { connectionId: sqlite.connectionId, table: sqlite.table, database: 'main' },
    network: dialect === 'postgres' ? network : { ...network, family: 'mysql' } });
  const ready = scope.success && sqliteConnections.some(item => item.id === sqlite.connectionId) &&
    networkConnections.some(item => item.id === network.connectionId);
  const sqliteEditor = <SqliteCompareEndpoint label={sqliteSide === 'source' ? postgresDataCompareZh.source : postgresDataCompareZh.target}
    connections={sqliteConnections} disabled={false} selection={sqlite} change={next => { generation.current++; setSqlite(next); }}/>;
  const networkEditor = <CompareEndpoint key={dialect} label={sqliteSide === 'target' ? postgresDataCompareZh.source : postgresDataCompareZh.target}
    connections={networkConnections} disabled={false} value={network} dialect={dialect} change={next => { generation.current++; setNetwork(next); }}/>;

  return <Modal title={text.sqliteNetworkTitle} onClose={() => { generation.current++; onClose(); }} wide>
    <div className="modal-content">
      <div className="sqlite-data-compare-pair">
        <Field label={text.sqliteNetworkDirection}>
          <select aria-label={text.sqliteNetworkDirection} value={sqliteSide} onChange={event => {
            generation.current++;
            setSqliteSide(event.target.value === 'target' ? 'target' : 'source');
          }}>
            <option value="source">{text.sqliteOnLeft}</option><option value="target">{text.sqliteOnRight}</option>
          </select>
        </Field>
        <Field label={text.sqliteNetworkFamily}>
          <select aria-label={text.sqliteNetworkFamily} value={dialect} onChange={event => {
            generation.current++;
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
      <SqliteNetworkCompareProfiles disabled={false} current={() => alive.current && version === generation.current} onApply={loadProfile}/>
    </div>
    <footer className="modal-footer">
      {renderNetworkStructure && <button type="button" disabled={!ready} onClick={() => {
        if (ready && scope.success) { generation.current++; setStructure(scope.data); }
      }}>{text.compareTableStructure}</button>}
      <button className="primary" disabled={!ready} onClick={() => { if (ready && scope.success) openComparison(scope.data); }}>
        {text.openNetworkComparison}
      </button>
    </footer>
  </Modal>;
}
