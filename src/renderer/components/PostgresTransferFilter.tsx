import { useEffect, useState } from 'react';
import type { FilterMode, FilterRule } from '../../shared/contracts';
import { postgresTableTransferZh as text, type PostgresTableTransferEndpoint } from '../../shared/postgresTableTransfer';
import { readDataCompareFields } from '../dataCompareFields';
import { errorMessage } from '../lib';
import { TableFilterPanel } from './TableFilterPanel';
import { ErrorBox, Field } from './ui';

export type PostgresReplacementScope = '' | 'all' | 'filtered';

export function PostgresTransferReplacementScope({ scope, disabled, onScopeChange }: {
  scope: PostgresReplacementScope; disabled: boolean;
  onScopeChange(value: PostgresReplacementScope): void;
}) {
  return <>
    <Field label={text.targetScope}><select aria-label={text.targetScope} value={scope} disabled={disabled}
      onChange={event => onScopeChange(event.target.value as PostgresReplacementScope)}>
      <option value="">{text.chooseScope}</option><option value="all">{text.allTarget}</option>
      <option value="filtered">{text.filteredTarget}</option>
    </select></Field>
    <p>{text.replaceHint}{scope === 'filtered' && ' ' + text.filteredReplaceHint}</p>
  </>;
}

/** 需要逐表明确选择替换范围，只有筛选替换读目标字段。 */
export function PostgresTransferReplacement({ endpoint, family, scope, filters, mode, disabled, onScopeChange, onFiltersChange, onModeChange }: {
  endpoint: PostgresTableTransferEndpoint; scope: PostgresReplacementScope; filters: FilterRule[]; mode: FilterMode; disabled: boolean;
  family?: 'postgresql' | 'mysql';
  onScopeChange(value: PostgresReplacementScope): void;
  onFiltersChange(value: FilterRule[]): boolean; onModeChange(value: FilterMode): boolean;
}) {
  return <>
    <PostgresTransferReplacementScope scope={scope} disabled={disabled} onScopeChange={onScopeChange}/>
    {scope === 'filtered' && endpoint.table && <PostgresTransferFilter endpoint={endpoint} family={family} label={text.targetFilter}
      loading={text.targetFilterLoading} filters={filters} mode={mode} disabled={disabled}
      onFiltersChange={onFiltersChange} onModeChange={onModeChange}/>}
  </>;
}

export function PostgresTransferFilter({ endpoint, family = 'postgresql', label, loading, filters, mode, disabled, onFiltersChange, onModeChange }: {
  endpoint: PostgresTableTransferEndpoint; label: string; loading: string; filters: FilterRule[]; mode: FilterMode; disabled: boolean;
  family?: 'postgresql' | 'mysql';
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
    void readDataCompareFields(family, { connectionId, database, table }).then(value => {
      if (current) setColumns(value);
    }).catch(reason => { if (current) setError(errorMessage(reason)); });
    return () => { current = false; };
  }, [family, connectionId, database, table, opened, columns]);
  return <details onToggle={event => setOpened(event.currentTarget.open)}>
    <summary>{label}</summary>
    {opened && !columns && !error && <p>{loading}</p>}
    {columns && <TableFilterPanel columns={columns} filters={filters} mode={mode} disabled={disabled}
      applyOnInputEnter onFiltersChange={onFiltersChange} onModeChange={onModeChange}/>}
    <ErrorBox message={error}/>
  </details>;
}
