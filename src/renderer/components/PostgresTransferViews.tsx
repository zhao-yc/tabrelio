import { useState } from 'react';
import { postgresRelationName } from '../../shared/postgresSql';
import type { PostgresTableTransferEndpoint } from '../../shared/postgresTableTransfer';
import { postgresViewBatchLimits } from '../../shared/postgresViewCompare';
import { errorMessage, invoke } from '../lib';
import { postgresTableTransferBatchZh } from '../locales/postgresTableTransferBatch.zh-CN';
import { ErrorBox, Field } from './ui';

export type TransferView = { source: string; schema: string; name: string };
const text = postgresTableTransferBatchZh.views;
const limit = postgresViewBatchLimits.views;

export function PostgresTransferViews({ source, schemas, entries, disabled, change }: {
  source: Omit<PostgresTableTransferEndpoint, 'table'>;
  schemas: readonly string[];
  entries: readonly TransferView[];
  disabled: boolean;
  change(entries: TransferView[]): void;
}) {
  const [expanded, setExpanded] = useState(entries.length > 0);
  const [directory, setDirectory] = useState<string[]>();
  const [search, setSearch] = useState('');
  const [selection, setSelection] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const selected = new Set(entries.map(entry => entry.source));
  const available = directory?.filter(name => !selected.has(name) && name.toLowerCase().includes(search.trim().toLowerCase())) ?? [];

  async function load() {
    setBusy(true); setError('');
    try {
      setDirectory(await invoke('postgres.compareData.catalogue', { ...source, views: true }));
      setSelection([]);
    } catch (reason) { setError(errorMessage(reason)); }
    finally { setBusy(false); }
  }

  function add() {
    const additions = selection.filter(name => available.includes(name)).map(name => {
      const relation = postgresRelationName(name);
      return { source: name, name: relation.name, schema: schemas.includes(relation.schema) ? relation.schema : schemas[0] ?? '' };
    });
    change([...entries, ...additions]); setSelection([]);
  }

  function update(source: string, patch: Partial<Omit<TransferView, 'source'>>) {
    change(entries.map(entry => entry.source === source ? { ...entry, ...patch } : entry));
  }

  return <details open={expanded} onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary>{text.title}</summary>
    <button type="button" disabled={disabled || busy} onClick={() => void load()}>{text.load}</button>
    {busy && <p role="status">{text.loading}</p>}
    {directory && <div>
      <Field label={text.search}><input value={search} disabled={disabled || busy} onChange={event => {
        setSearch(event.target.value); setSelection([]);
      }}/></Field>
      <Field label={text.available}><select aria-label={text.available} multiple size={5} value={selection} disabled={disabled || busy}
        onChange={event => setSelection(Array.from(event.target.selectedOptions, option => option.value))}>
        {available.map(name => <option key={name}>{name}</option>)}
      </select></Field>
      <div className="inline-field">
        <button type="button" disabled={disabled || busy || !selection.length || entries.length + selection.length > limit}
          onClick={add}>{text.add}</button>
        <span>{text.count(entries.length, limit)}</span>
      </div>
      {!directory.length && <p>{text.empty}</p>}
    </div>}
    <ErrorBox message={error}/>
    {entries.map(entry => <fieldset key={entry.source}>
      <legend>{entry.source}</legend>
      <div className="form-grid">
        <Field label={text.schema}><select aria-label={text.schemaFor(entry.source)} value={entry.schema} disabled={disabled}
          onChange={event => update(entry.source, { schema: event.target.value })}>
          <option value="">—</option>
          {entry.schema && !schemas.includes(entry.schema) && <option disabled>{entry.schema}</option>}
          {schemas.map(schema => <option key={schema}>{schema}</option>)}
        </select></Field>
        <Field label={text.name}><input aria-label={text.nameFor(entry.source)} value={entry.name} disabled={disabled}
          maxLength={63} onChange={event => update(entry.source, { name: event.target.value })}/></Field>
      </div>
      <button type="button" disabled={disabled} onClick={() => change(entries.filter(item => item !== entry))}>{text.remove}</button>
    </fieldset>)}
  </details>;
}
