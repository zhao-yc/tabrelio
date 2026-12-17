import { useState } from 'react';
import { batchUpdateFieldsZh as text } from '../locales/dataCompareResult.zh-CN';
import { Field } from './ui';

export function BatchUpdateFieldPicker({ names, nameSearch, onChange, onApply }: {
  names: ReadonlySet<string>;
  nameSearch?: string;
  onChange(): void;
  onApply(fields: string[]): void;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const query = (nameSearch ?? search).trim().toLowerCase();
  const available = [...names].filter(name => !selected.includes(name) && name.toLowerCase().includes(query))
    .sort((left, right) => left.localeCompare(right, 'zh-CN'));
  const active = selected.filter(name => names.has(name));
  if (!names.size) return null;
  return <details>
    <summary>{text.batchCompareChooseUpdateFields}</summary>
    <div className="schema-compare-pair-actions">
      {nameSearch === undefined && <Field label={text.batchCompareSearchUpdateFields}>
        <input type="search" aria-label={text.batchCompareSearchUpdateFields} value={search} maxLength={128}
          onChange={event => setSearch(event.currentTarget.value)}/>
      </Field>}
      <Field label={text.batchCompareAddUpdateField}><select aria-label={text.batchCompareAddUpdateField} value=""
        disabled={!available.length} onChange={event => {
          const name = event.currentTarget.value;
          setSelected(current => [...current, name]);
          onChange();
        }}>
        <option value="" disabled>{text.batchComparePickUpdateField}</option>
        {available.map(name => <option key={name} value={name}>{name}</option>)}
      </select></Field>
      {selected.map(name => <button type="button" key={name} aria-label={text.batchCompareRemoveUpdateField(name)} onClick={() => {
        setSelected(current => current.filter(field => field !== name));
        onChange();
      }}>{names.has(name) ? name : text.batchCompareUpdateFieldOutsideScope(name)} ×</button>)}
      <button type="button" disabled={!active.length} onClick={() => onApply(active)}>
        {text.batchCompareApplyUpdateFields(active.length)}
      </button>
    </div>
  </details>;
}
