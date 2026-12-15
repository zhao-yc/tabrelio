import { useEffect, useState } from 'react';
import type { FilterMode, FilterRule } from '../../shared/contracts';
import type { PostgresSqliteSource } from '../../shared/postgresSqliteTransfer';
import { errorMessage, invoke } from '../lib';
import { postgresSqliteImportZh as text } from '../locales/sqliteTableImport.zh-CN';
import { useWorkspace } from '../store';
import { PostgresTransferFilter } from './PostgresTransferFilter';
import { ErrorBox, Field } from './ui';

/** 目录始终按已保存连接和库读取；上一端点的异步回复不会改写当前选择。 */
export function SqlitePostgresImportSource({ disabled, onChange }: {
  disabled: boolean; onChange(value?: PostgresSqliteSource): void;
}) {
  const connections = useWorkspace(state => state.connections);
  const [connectionId, setConnectionId] = useState(''), [database, setDatabase] = useState(''), [table, setTable] = useState('');
  const [databases, setDatabases] = useState<string[]>([]), [tables, setTables] = useState<string[]>([]);
  const [filters, setFilters] = useState<FilterRule[]>([]), [mode, setMode] = useState<FilterMode>('all');
  const [loading, setLoading] = useState(false), [error, setError] = useState('');
  const revision = useWorkspace(state => state.connectionVersions[connectionId] ?? 0);
  useEffect(() => {
    if (!connectionId) return;
    let current = true;
    setLoading(true); setError('');
    void (async () => {
      try {
        if (database) {
          const values = await invoke('metadata.objects', { connectionId, database, tableDetails: true });
          if (current) setTables(values.filter(item => item.kind === 'table' &&
            ['ordinary', 'partitioned', 'partition'].includes(item.details?.relation ?? '')).map(item => item.name));
        } else {
          await invoke('connections.open', { id: connectionId });
          if (!current) return;
          const values = await invoke('metadata.databases', { connectionId });
          if (current) setDatabases(values);
        }
      } catch (reason) { if (current) setError(errorMessage(reason)); }
      finally { if (current) setLoading(false); }
    })();
    return () => { current = false; };
  }, [connectionId, database, revision]);

  function selectTable(name: string) {
    setTable(name); setFilters([]); setMode('all');
    onChange(name ? { connectionId, database, table: name } : undefined);
  }
  function updateFilter(rules: FilterRule[], join: FilterMode) {
    if (disabled || !table) return false;
    setFilters(rules); setMode(join);
    onChange({ connectionId, database, table, ...(rules.some(rule => rule.enabled !== false) ? { filter: { mode: join, rules } } : {}) });
    return true;
  }
  return <>
    <div className="form-grid">
      <Field label={text.source}><select aria-label={text.source} value={connectionId} disabled={disabled} onChange={event => {
        setConnectionId(event.target.value); setDatabase(''); setDatabases([]); setTables([]); selectTable('');
      }}>
        <option value="">—</option>{connections.filter(profile => profile.dialect === 'postgresql')
          .map(profile => <option key={profile.id} value={profile.id}>{profile.name}</option>)}
      </select></Field>
      <Field label={text.database}><select aria-label={text.database} value={database} disabled={disabled || !databases.length} onChange={event => {
        setDatabase(event.target.value); setTables([]); selectTable('');
      }}>
        <option value="">—</option>{databases.map(name => <option key={name} value={name}>{name}</option>)}
      </select></Field>
      <Field label={text.table}><select aria-label={text.table} value={table} disabled={disabled || !tables.length} onChange={event => selectTable(event.target.value)}>
        <option value="">—</option>{tables.map(name => <option key={name} value={name}>{name}</option>)}
      </select></Field>
    </div>
    {loading && <p role="status">{text.loading}</p>}
    {error && <ErrorBox message={error}/>}
    {table && <PostgresTransferFilter key={JSON.stringify([connectionId, revision, database, table])}
      endpoint={{ connectionId, database, table }} label={text.filter} loading={text.loading} filters={filters} mode={mode}
      disabled={disabled} onFiltersChange={value => updateFilter(value, mode)} onModeChange={value => updateFilter(filters, value)}/>}
  </>;
}
