import { useEffect, useState } from 'react';
import type { FilterMode, FilterRule } from '../../shared/contracts';
import type { PostgresSqliteSource } from '../../shared/postgresSqliteTransfer';
import type { MysqlSqliteSource } from '../../shared/mysqlSqliteTransfer';
import { errorMessage, invoke } from '../lib';
import { mysqlSqliteImportZh, postgresSqliteImportZh } from '../locales/sqliteTableImport.zh-CN';
import { useWorkspace } from '../store';
import { PostgresTransferFilter } from './PostgresTransferFilter';
import { ErrorBox, Field } from './ui';

/** 目录始终按已保存连接和库读取；上一端点的异步回复不会改写当前选择。 */
export function SqliteDatabaseImportSource({ family, disabled, allowFilter = true, initial, onChange }: {
  family: 'postgresql' | 'mysql'; disabled: boolean; allowFilter?: boolean;
  initial?: PostgresSqliteSource | MysqlSqliteSource; onChange(value?: PostgresSqliteSource | MysqlSqliteSource): void;
}) {
  const text = family === 'mysql' ? mysqlSqliteImportZh : postgresSqliteImportZh;
  const connections = useWorkspace(state => state.connections);
  const [connectionId, setConnectionId] = useState(initial?.connectionId ?? '');
  const [database, setDatabase] = useState(initial?.database ?? ''), [table, setTable] = useState(initial?.table ?? '');
  const [databases, setDatabases] = useState<string[]>([]), [tables, setTables] = useState<string[]>([]);
  const filter = initial?.filter;
  const [filters, setFilters] = useState<FilterRule[]>(filter ? ('filters' in filter ? filter.filters : filter.rules) : []);
  const [mode, setMode] = useState<FilterMode>(filter ? ('filterMode' in filter ? filter.filterMode : filter.mode) : 'all');
  const [loading, setLoading] = useState(false), [error, setError] = useState('');
  const revision = useWorkspace(state => state.connectionVersions[connectionId] ?? 0);
  useEffect(() => {
    if (!connectionId) return;
    let current = true;
    setLoading(true); setError('');
    void (async () => {
      try {
        // 载入方案时已带库名，先填充选择器目录，再读取保存的库。
        if (!database || !databases.includes(database)) {
          await invoke('connections.open', { id: connectionId });
          if (!current) return;
          const values = await invoke('metadata.databases', { connectionId });
          if (!current) return;
          setDatabases(values);
          if (!database) return;
          if (!values.includes(database)) throw Error(text.databaseMissing);
        }
        const values = await invoke('metadata.objects', { connectionId, database, tableDetails: true });
        if (current) setTables(values.filter(item => item.kind === 'table' && (family === 'mysql'
          ? item.details?.storage?.toLowerCase() === 'innodb'
          : ['ordinary', 'partitioned', 'partition'].includes(item.details?.relation ?? ''))).map(item => item.name));
      } catch (reason) { if (current) setError(errorMessage(reason)); }
      finally { if (current) setLoading(false); }
    })();
    return () => { current = false; };
  }, [connectionId, database, revision, family]);

  function source(name: string, rules: FilterRule[], join: FilterMode): PostgresSqliteSource | MysqlSqliteSource {
    const endpoint = { connectionId, database, table: name };
    const filtered = rules.some(rule => rule.enabled !== false);
    return family === 'mysql' ? { ...endpoint, family, ...(filtered ? { filter: { table: name, filterMode: join, filters: rules } } : {}) }
      : { ...endpoint, ...(filtered ? { filter: { mode: join, rules } } : {}) };
  }

  function selectTable(name: string) {
    setTable(name); setFilters([]); setMode('all');
    onChange(name ? source(name, [], 'all') : undefined);
  }
  function updateFilter(rules: FilterRule[], join: FilterMode) {
    if (disabled || !table) return false;
    setFilters(rules); setMode(join);
    onChange(source(table, rules, join));
    return true;
  }
  return <>
    <div className="form-grid">
      <Field label={text.source}><select aria-label={text.source} value={connectionId} disabled={disabled} onChange={event => {
        setConnectionId(event.target.value); setDatabase(''); setDatabases([]); setTables([]); selectTable('');
      }}>
        <option value="">—</option>{connections.filter(profile => family === 'mysql' ? profile.dialect === 'mysql' || profile.dialect === 'mariadb' : profile.dialect === 'postgresql')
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
    {allowFilter && table && <PostgresTransferFilter key={JSON.stringify([connectionId, revision, database, table])} family={family}
      endpoint={{ connectionId, database, table }} label={text.filter} loading={text.loading} filters={filters} mode={mode}
      disabled={disabled} onFiltersChange={value => updateFilter(value, mode)} onModeChange={value => updateFilter(filters, value)}/>}
  </>;
}
