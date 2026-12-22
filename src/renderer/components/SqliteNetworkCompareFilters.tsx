import { useEffect, useState } from 'react';
import type { PostgresAdvancedTableFilter } from '../../shared/postgresTable';
import type { SqliteNetworkCompareInput, SqliteNetworkCompareScope } from '../../shared/sqliteNetworkCompare';
import { readDataCompareFields } from '../dataCompareFields';
import { errorMessage } from '../lib';
import { dataCompareBatchZh as text } from '../locales/dataCompareBatch.zh-CN';
import { CrossEngineFilterPanel } from './CrossEngineFilterPanel';
import { SqliteTransferFilter, type SqliteTransferFilterDraft } from './SqliteTransferFilter';
import { ErrorBox, Field } from './ui';

/** 筛选可用未参与比较的列，展开后读取实际表的字段目录。 */
export function SqliteNetworkCompareFilters({ scope, sqlite, network, disabled, keysFrom, changeRange, changeSqlite, changeNetwork }: {
  scope: SqliteNetworkCompareScope; sqlite: SqliteTransferFilterDraft; network: PostgresAdvancedTableFilter; disabled: boolean;
  keysFrom: SqliteNetworkCompareInput['keysFrom']; changeRange(value: SqliteNetworkCompareInput['keysFrom']): void;
  changeSqlite(update: (value: SqliteTransferFilterDraft) => SqliteTransferFilterDraft): void;
  changeNetwork(value: PostgresAdvancedTableFilter): boolean;
}) {
  const [open, setOpen] = useState(false);
  const [fields, setFields] = useState<string[]>();
  const [error, setError] = useState('');
  const { network: endpoint } = scope;
  const count = network.rules.filter(rule => rule.enabled !== false).length;
  const hasSqlite = sqlite.filters.some(rule => rule.enabled !== false);
  const source = scope.sqliteSide === 'source' ? 'sqlite' : 'network';
  const target = source === 'sqlite' ? 'network' : 'sqlite';
  const available = (side: 'sqlite' | 'network') => side === 'sqlite' ? !count : !hasSqlite;
  useEffect(() => {
    if (!open || fields) return;
    let current = true;
    setError('');
    const { connectionId, database, table } = endpoint;
    void readDataCompareFields('family' in endpoint ? 'mysql' : 'postgresql', { connectionId, database, table }).then(names => {
      if (current) setFields(names);
    }).catch(reason => { if (current) setError(errorMessage(reason)); });
    return () => { current = false; };
  }, [open, fields, endpoint]);
  // 换向仅调整展示顺序，保留各自正在编辑的条件、展开状态和已读取的字段列表。
  const sqliteEditor = <SqliteTransferFilter key="sqlite" {...scope.sqlite} title={text.sqliteCompareFilter} hint={text.networkCompareFilterHint}
    draft={sqlite} disabled={disabled || keysFrom === 'network'} onChange={changeSqlite}/>;
  const networkEditor = <details key="network" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{text.serverCompareFilter}{count ? ` · ${count}` : ''}</summary>
    {open && (error ? <ErrorBox message={error}/> : fields ? <CrossEngineFilterPanel columns={fields} value={network} disabled={disabled || keysFrom === 'sqlite'}
      onChange={changeNetwork}/> : <p role="status">{text.loading}</p>)}
  </details>;
  return <>
    <Field label={text.networkKeyRange}>
      <select aria-label={text.networkKeyRange} value={keysFrom ?? ''} disabled={disabled} onChange={event => {
        const next = event.target.value;
        if (!next) changeRange(undefined);
        else if ((next === 'sqlite' || next === 'network') && available(next)) changeRange(next);
      }}>
        <option value="">{text.bothTables}</option>
        <option value={source} disabled={!available(source)}>{text.sourceKeys}</option>
        <option value={target} disabled={!available(target)}>{text.targetKeys}</option>
      </select>
    </Field>
    {keysFrom ? <p>{keysFrom === source ? text.sourceKeysHint : text.targetKeysHint}</p>
      : (hasSqlite || count > 0) && <p className="muted small">{text.keyRangeHint}</p>}
    {scope.sqliteSide === 'source' ? <>{sqliteEditor}{networkEditor}</> : <>{networkEditor}{sqliteEditor}</>}
  </>;
}
