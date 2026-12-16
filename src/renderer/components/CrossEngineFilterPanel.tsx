import { useState } from 'react';
import type { PostgresAdvancedTableFilter } from '../../shared/postgresTable';
import { errorMessage } from '../lib';
import { tableFilterGroupsZh as text } from '../locales/tableFilterGroups.zh-CN';
import { tableFilterGroupAfterChange, tableFilterGroupSummary, tableFilterGroupWithMode } from '../tableFilterGroups';
import { filterRuleSummary } from '../tableFilters';
import { TableFilterGroupsDialog } from './TableFilterGroupsDialog';
import { TableFilterPanel } from './TableFilterPanel';
import { ErrorBox } from './ui';

const presentation = {
  hint: text.crossEngineDraftHint, stale: text.crossEngineDraftStale, declined: text.crossEngineDraftDeclined,
  summary: (_index: number, rule: Parameters<typeof filterRuleSummary>[0]) => filterRuleSummary(rule),
};

/** 用同一份条件与分组草稿预览、保存和确认，编辑本身不读取数据库。 */
export function CrossEngineFilterPanel({ value, columns, disabled, applyOnInputEnter, onChange }: {
  value: PostgresAdvancedTableFilter; columns: string[]; disabled: boolean; applyOnInputEnter?: boolean;
  onChange(value: PostgresAdvancedTableFilter): boolean;
}) {
  const { rules, mode, group } = value;
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState('');

  function update(create: () => PostgresAdvancedTableFilter) {
    if (disabled) return false;
    try {
      if (!onChange(create())) return false;
      setError('');
      return true;
    } catch (reason) { setError(errorMessage(reason)); return false; }
  }

  return <>
    <TableFilterPanel columns={columns} filters={rules} mode={mode} disabled={disabled || editing} applyOnInputEnter={applyOnInputEnter}
      onFiltersChange={next => update(() => ({ rules: next, mode, group: tableFilterGroupAfterChange(rules, next, group, mode) }))}
      onModeChange={next => update(() => ({ rules, mode: next, group: tableFilterGroupWithMode(group, next) }))}/>
    {editing ? <TableFilterGroupsDialog filters={rules} mode={mode} initial={group} presentation={presentation} isCurrent={() => !disabled}
      onApply={next => {
        if (!update(() => ({ rules, mode: next.mode, group: next }))) return false;
        setEditing(false);
        return true;
      }} onClose={() => setEditing(false)}/> : <div className="inline-field">
      <button type="button" disabled={disabled || !rules.length} onClick={() => setEditing(true)}>{text.open}</button>
      {group && <span className="muted small" aria-label={text.structure}>{tableFilterGroupSummary(group)}</span>}
    </div>}
    <ErrorBox message={error}/>
  </>;
}
