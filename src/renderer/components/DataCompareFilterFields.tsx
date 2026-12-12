import type { NetworkCompareFilter, SqliteCompareFilter } from '../../shared/dataComparePairFilter';
import { dataCompareFilterScopeZh } from '../../shared/dataCompareFilterScope';
import { sqliteDataCompareZh as text } from '../../shared/sqliteDataCompare';
import { Field } from './ui';

export const emptyNetworkCompareFilter: NetworkCompareFilter = { column: '', text: '' };
export const emptySqliteCompareFilter: SqliteCompareFilter = { column: '', value: { kind: 'text', value: '' } };

function TargetFilterColumn({ value, change }: { value?: string; change(value?: string): void }) {
  const { filterTargetColumn, sameFilterColumn } = dataCompareFilterScopeZh;
  return <Field label={filterTargetColumn}><input aria-label={filterTargetColumn} value={value ?? ''} maxLength={512}
    placeholder={sameFilterColumn} onChange={event => change(event.currentTarget.value || undefined)}/></Field>;
}

export function NetworkCompareFilterFields({ value, labels, disabled, change }: {
  value: NetworkCompareFilter; labels: { filter: string; filterColumn: string; filterValue: string }; disabled: boolean;
  change(value: NetworkCompareFilter): void;
}) {
  return <fieldset disabled={disabled} className="sqlite-data-compare-filter">
    <legend>{labels.filter}</legend>
    <Field label={labels.filterColumn}><input aria-label={labels.filterColumn} value={value.column} maxLength={512}
      onChange={event => change({ ...value, column: event.currentTarget.value })}/></Field>
    <TargetFilterColumn value={value.targetColumn} change={targetColumn => change({ ...value, targetColumn })}/>
    <Field label={labels.filterValue}><input aria-label={labels.filterValue} value={value.text} maxLength={4096}
      onChange={event => change({ ...value, text: event.currentTarget.value })}/></Field>
  </fieldset>;
}

export function SqliteCompareFilterFields({ value, disabled, change }: {
  value: SqliteCompareFilter; disabled: boolean; change(value: SqliteCompareFilter): void;
}) {
  return <fieldset disabled={disabled} className="sqlite-data-compare-filter">
    <legend>{text.filter}</legend>
    <Field label={text.filterColumn}><input aria-label={text.filterColumn} value={value.column} maxLength={512}
      onChange={event => change({ ...value, column: event.currentTarget.value })}/></Field>
    <TargetFilterColumn value={value.targetColumn} change={targetColumn => change({ ...value, targetColumn })}/>
    <Field label={text.filterType}><select aria-label={text.filterType} value={value.value.kind} onChange={event =>
      change({ ...value, value: { ...value.value, kind: event.currentTarget.value as SqliteCompareFilter['value']['kind'] } })}>
      {Object.entries(text.types).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
    </select></Field>
    <Field label={text.filterValue}><input aria-label={text.filterValue} value={value.value.value} disabled={!value.column} maxLength={65536}
      onChange={event => change({ ...value, value: { ...value.value, value: event.currentTarget.value } })}/></Field>
  </fieldset>;
}
