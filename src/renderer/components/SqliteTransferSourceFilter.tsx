import { useEffect, useState } from 'react';
import { errorMessage, invoke, uid } from '../lib';
import { sqliteTableTransferZh as text } from '../locales/sqliteTableTransfer.zh-CN';
import type { SqliteFilterDraft } from '../sqliteTableBrowser';
import { SqliteTableFilters } from './SqliteTableFilters';
import { ErrorBox } from './ui';

export interface SqliteTransferFilterDraft { mode: 'and' | 'or'; filters: SqliteFilterDraft[]; }

/** 只在展开后读取来源目录，沿用表浏览的类型和条件编辑器。 */
export function SqliteTransferSourceFilter({ source, table, draft, disabled, onChange }: {
  source: string; table: string; draft?: SqliteTransferFilterDraft; disabled: boolean;
  onChange(update: (value: SqliteTransferFilterDraft) => SqliteTransferFilterDraft): void;
}) {
  const [open, setOpen] = useState(false), [names, setNames] = useState<string[]>(), [error, setError] = useState('');
  useEffect(() => {
    if (!open || names) return;
    let current = true;
    setError('');
    void invoke('metadata.tableElements', { connectionId: source, database: 'main', table }).then(result => {
      if (current) setNames(result.columns.map(column => column.name));
    }).catch(reason => { if (current) setError(errorMessage(reason)); });
    return () => { current = false; };
  }, [source, table, open, names]);
  const title = text.sourceFilter(table), count = draft?.filters.filter(filter => filter.enabled !== false).length ?? 0;
  return <details onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{title}{count ? ` · ${text.filterCount(count)}` : ''}</summary>
    {open && (error ? <ErrorBox message={error}/> : names ? <SqliteTableFilters title={title} names={names}
      mode={draft?.mode ?? 'and'} filters={draft?.filters ?? []} disabled={disabled} id={uid} current={() => !disabled}
      enabledHint={text.sourceFilterHint}
      onMode={mode => onChange(value => ({ ...value, mode }))}
      onFilters={update => onChange(value => ({ ...value, filters: update(value.filters) }))}/>
      : <p role="status">{text.sourceFilterLoading}</p>)}
  </details>;
}
