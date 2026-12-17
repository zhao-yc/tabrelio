import { useEffect, useRef, useState } from 'react';
import type { ConnectionProfile } from '../../shared/contracts';
import { mappedColumns } from '../../shared/dataCompareMapping';
import { postgresDataCompareZh } from '../../shared/postgresDataCompare';
import { sqliteNetworkCompareProfileScope, sqliteNetworkCompareScopeSchema, type SqliteNetworkCompareProfile, type SqliteNetworkCompareScope } from '../../shared/sqliteNetworkCompare';
import { readDataCompareFields } from '../dataCompareFields';
import type { RenderComparedTransfer } from '../comparedTableTransfer';
import { dataCompareBatchZh as text } from '../locales/dataCompareBatch.zh-CN';
import { sqliteNetworkCompareProfilesZh as profileText } from '../locales/dataCompareProfiles.zh-CN';
import { DataCompareProfiles } from './DataCompareProfiles';
import { CompareEndpoint } from './ServerDataCompareDialog';
import { SqliteCompareEndpoint, SqliteDataCompareDialog } from './SqliteDataCompareDialog';
import type { RenderSqliteNetworkStructure } from './SqliteNetworkStructureDialog';
import { Field, Modal } from './ui';

const blanks = { connectionId: '', table: '' };

export function SqliteNetworkCompareDialog({ connections, renderTransfer, renderNetworkStructure, onClose }: {
  connections: readonly ConnectionProfile[]; renderTransfer?: RenderComparedTransfer; renderNetworkStructure?: RenderSqliteNetworkStructure; onClose(): void;
}) {
  const sqliteConnections = connections.filter(item => item.dialect === 'sqlite' && !!item.sqlite.filePath && !item.pendingFiles?.length);
  const postgres = connections.filter(item => item.dialect === 'postgresql' && !item.pendingFiles?.length);
  const mysql = connections.filter(item => (item.dialect === 'mysql' || item.dialect === 'mariadb') && !item.pendingFiles?.length);
  const [sqliteSide, setSqliteSide] = useState<SqliteNetworkCompareScope['sqliteSide']>('source');
  const [dialect, setDialect] = useState<'postgres' | 'mysql'>(postgres.length ? 'postgres' : 'mysql');
  const [sqlite, setSqlite] = useState(blanks);
  const [network, setNetwork] = useState({ ...blanks, database: '' });
  const [comparison, setComparison] = useState<{ version: number; scope: SqliteNetworkCompareScope; profile?: SqliteNetworkCompareProfile }>();
  const [structure, setStructure] = useState<SqliteNetworkCompareScope>();
  const networkConnections = dialect === 'postgres' ? postgres : mysql;
  const generation = useRef(0);
  const alive = useRef(false);
  const version = generation.current;
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  function openComparison(scope: SqliteNetworkCompareScope, profile?: SqliteNetworkCompareProfile) {
    setComparison({ scope, profile, version: ++generation.current });
  }

  /** 两侧列目录核对通过后才换工作区。载入期间用户的后续操作优先。 */
  async function loadProfile(next: SqliteNetworkCompareProfile, current: () => boolean) {
    const valid = () => alive.current && version === generation.current && current();
    if (!valid()) return false;
    const scope = sqliteNetworkCompareProfileScope(next);
    const family = 'family' in scope.network ? 'mysql' : 'postgresql';
    const { connectionId, database, table } = scope.network;
    const [local, server] = await Promise.all([
      readDataCompareFields('sqlite', scope.sqlite),
      readDataCompareFields(family, { connectionId, database, table }),
    ]);
    if (!valid()) return false;
    const otherSide = scope.sqliteSide === 'source' ? 'target' : 'source';
    mappedColumns(local.map(name => ({ name })), next.mapping, scope.sqliteSide);
    mappedColumns(server.map(name => ({ name })), next.mapping, otherSide);
    const sqliteMissing = next.filters?.sqlite?.filters.find(rule => rule.enabled !== false && !local.includes(rule.column));
    const serverMissing = next.filters?.network?.rules.find(rule => rule.enabled !== false && !server.includes(rule.column));
    if (sqliteMissing) throw Error(profileText.staleFilter('SQLite 侧', sqliteMissing.column));
    if (serverMissing) throw Error(profileText.staleFilter('网络库侧', serverMissing.column));
    setSqlite(scope.sqlite);
    setNetwork({ connectionId, database, table });
    setDialect(family === 'mysql' ? 'mysql' : 'postgres');
    setSqliteSide(scope.sqliteSide);
    openComparison(scope, next);
    return true;
  }

  if (structure && renderNetworkStructure) return renderNetworkStructure(structure, [], () => {
    generation.current++; setStructure(undefined);
  });
  if (comparison) {
    const { sqlite, network, sqliteSide } = comparison.scope;
    const pair = sqliteSide === 'source' ? { source: sqlite, target: network } : { source: network, target: sqlite };
    return <SqliteDataCompareDialog key={comparison.version} connections={connections} initialPair={{ ...pair, mapping: comparison.profile?.mapping }}
      networkReview={comparison.scope} initialNetworkFilters={comparison.profile?.filters} onApplyNetworkProfile={loadProfile} renderTransfer={renderTransfer}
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
      <DataCompareProfiles family="sqlite-network" disabled={false} onApply={next => loadProfile(next, () => true)}/>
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
