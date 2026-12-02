import { useEffect, useState } from 'react';
import type { FilterMode, FilterRule } from '../../shared/contracts';
import type { PostgresTableTransferEndpoint } from '../../shared/postgresTableTransfer';
import { readDataCompareFields } from '../dataCompareFields';
import { errorMessage } from '../lib';
import { TableFilterPanel } from './TableFilterPanel';
import { ErrorBox } from './ui';

export function PostgresTransferFilter({ endpoint, label, loading, filters, mode, disabled, onFiltersChange, onModeChange }: {
  endpoint: PostgresTableTransferEndpoint; label: string; loading: string; filters: FilterRule[]; mode: FilterMode; disabled: boolean;
  onFiltersChange(value: FilterRule[]): boolean; onModeChange(value: FilterMode): boolean;
}) {
  const [opened, setOpened] = useState(false);
  const [columns, setColumns] = useState<string[]>();
  const [error, setError] = useState('');
  const { connectionId, database, table } = endpoint;
  // 展开时才读取字段。切换端点会卸载旧目录并忽略迟到的响应。
  useEffect(() => {
    if (!opened || columns) return;
    let current = true;
    setError('');
    void readDataCompareFields('postgresql', { connectionId, database, table }).then(value => {
      if (current) setColumns(value);
    }).catch(reason => { if (current) setError(errorMessage(reason)); });
    return () => { current = false; };
  }, [connectionId, database, table, opened, columns]);
  return <details onToggle={event => setOpened(event.currentTarget.open)}>
    <summary>{label}</summary>
    {opened && !columns && !error && <p>{loading}</p>}
    {columns && <TableFilterPanel columns={columns} filters={filters} mode={mode} disabled={disabled}
      applyOnInputEnter onFiltersChange={onFiltersChange} onModeChange={onModeChange}/>}
    <ErrorBox message={error}/>
  </details>;
}
