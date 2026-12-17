import { useEffect, useState, type ReactNode } from 'react';
import type { FilterMode, FilterRule } from '../../shared/contracts';
import type { PostgresAdvancedTableFilter } from '../../shared/postgresTable';
import { postgresTableTransferZh as text, type PostgresTableTransferEndpoint } from '../../shared/postgresTableTransfer';
import { readDataCompareFields } from '../dataCompareFields';
import { errorMessage } from '../lib';
import { TableFilterPanel } from './TableFilterPanel';
import { CrossEngineFilterPanel } from './CrossEngineFilterPanel';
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

type TransferFilterScope = {
  endpoint: PostgresTableTransferEndpoint; label: string; loading: string;
  family?: 'postgresql' | 'mysql';
};

export function PostgresTransferFilter({ filters, mode, disabled, onFiltersChange, onModeChange, ...scope }: TransferFilterScope & {
  filters: FilterRule[]; mode: FilterMode; disabled: boolean;
  onFiltersChange(value: FilterRule[]): boolean; onModeChange(value: FilterMode): boolean;
}) {
  return <TransferFilterDetails {...scope}>{columns => <TableFilterPanel columns={columns} filters={filters} mode={mode}
    disabled={disabled} applyOnInputEnter onFiltersChange={onFiltersChange} onModeChange={onModeChange}/>}</TransferFilterDetails>;
}

export function GroupedTransferFilter({ value, disabled, onChange, ...scope }: TransferFilterScope & {
  value: PostgresAdvancedTableFilter; disabled: boolean; onChange(value: PostgresAdvancedTableFilter): boolean;
}) {
  return <TransferFilterDetails {...scope}>{columns => <CrossEngineFilterPanel columns={columns} value={value}
    disabled={disabled} applyOnInputEnter onChange={onChange}/>}</TransferFilterDetails>;
}

function TransferFilterDetails({ endpoint, family = 'postgresql', label, loading, children }: TransferFilterScope & {
  children(columns: string[]): ReactNode;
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
    {columns && children(columns)}
    <ErrorBox message={error}/>
  </details>;
}
