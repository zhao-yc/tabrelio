import { useEffect, useState, type ReactNode } from 'react';
import type { SqliteConnectionProfile } from '../../shared/contracts';
import { sqliteStructureCompareZh as text } from '../locales/sqliteStructureCompare.zh-CN';
import { errorMessage, invoke } from '../lib';
import { ErrorBox, Field } from './ui';

export interface SqliteStructureSelection { connectionId: string; table: string; }

export function SqliteStructureEndpoint({ label, selection, connections, version, disabled, change, kind = 'table', nameInput }: {
  label: string; selection: SqliteStructureSelection; connections: readonly SqliteConnectionProfile[];
  version: number; disabled: boolean; change(value: SqliteStructureSelection): void; kind?: 'table' | 'view'; nameInput?: ReactNode;
}) {
  const [catalogue, setCatalogue] = useState<{ connectionId: string; version: number; names: string[]; error?: string }>();
  const { connectionId, table } = selection;
  const objectLabel = kind === 'view' ? text.view : text.table;
  const usesCatalogue = nameInput === undefined;
  useEffect(() => {
    if (!connectionId || !usesCatalogue) return;
    let live = true;
    void invoke('metadata.objects', { connectionId, database: 'main', ...(kind === 'table' ? { tableDetails: true as const } : {}) }).then(items => {
      if (live) setCatalogue({ connectionId, version, names: items.filter(item => item.kind === kind &&
        (kind === 'view' || item.details?.relation === 'rowid' || item.details?.relation === 'withoutRowid')).map(item => item.name) });
    }).catch(reason => { if (live) setCatalogue({ connectionId, version, names: [], error: errorMessage(reason) }); });
    return () => { live = false; };
  }, [connectionId, version, kind, usesCatalogue]);
  const current = catalogue?.connectionId === connectionId && catalogue.version === version ? catalogue : undefined;
  return <fieldset disabled={disabled}>
    <legend>{label}</legend>
    <Field label={text.connection}><select aria-label={label + text.connection} value={connectionId} onChange={event => {
      setCatalogue(undefined); change({ connectionId: event.target.value, table: '' });
    }}><option value="">—</option>{connections.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>
    {nameInput ?? <Field label={objectLabel}><select aria-label={label + objectLabel} value={table} disabled={!current} onChange={event => change({ connectionId, table: event.target.value })}>
      <option value="">—</option>{table && !current?.names.includes(table) && <option value={table}>{table}</option>}
      {current?.names.map(name => <option key={name} value={name}>{name}</option>)}
    </select></Field>}
    {usesCatalogue && <ErrorBox message={current?.error}/>}
  </fieldset>;
}
