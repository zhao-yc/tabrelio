import { useState } from 'react';
import { transferImpactZh as text } from '../locales/transferBatchImpact.zh-CN';
import { emptyReplacement, impactTotals, visibleImpact, type ImpactFilter, type ImpactOrder, type TransferImpact } from '../transferBatchImpact';
import '../transferBatchImpact.css';

const columns = ['inserted', 'updated', 'deleted', 'skipped'] as const;

/** 每个预览独立维护明细的显示条件。合计与替换风险始终按全批计算，折叠明细也能看到。 */
export function TransferBatchImpact({ rows }: { rows: TransferImpact[] }) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<ImpactFilter>('any');
  const [order, setOrder] = useState<ImpactOrder>('plan');
  if (!rows.length) return null;
  const visible = visibleImpact(rows, search, filter, order);
  const caution = text.caution(rows.filter(row => row.mode === 'whole').length, rows.filter(emptyReplacement).length);
  return <section className="transfer-impact" aria-label={text.title}>
    <strong>{text.title}</strong>　<span>{text.total(rows.length, impactTotals(rows))}</span>
    {caution && <div className="warning-text">{caution}</div>}
    <details>
      <summary>{text.tables}</summary>
      <div className="transfer-impact-tools">
        <input type="search" aria-label={text.search} placeholder={text.search} value={search} onChange={event => setSearch(event.target.value)}/>
        <select aria-label={text.filter} value={filter} onChange={event => setFilter(event.target.value as ImpactFilter)}>
          {Object.entries(text.filters).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
        <select aria-label={text.order} value={order} onChange={event => setOrder(event.target.value as ImpactOrder)}>
          {Object.entries(text.orders).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
        <button type="button" disabled={!search && filter === 'any'} onClick={() => { setSearch(''); setFilter('any'); }}>{text.reset}</button>
      </div>
      <div aria-live="polite">{text.showing(visible.length, rows.length)}</div>
      <div className="transfer-impact-list">
        <table aria-label={text.tables}>
          <thead><tr><th>{text.pairs}</th><th>{text.action}</th>{columns.map(key => <th key={key}>{text.counts[key]}</th>)}</tr></thead>
          <tbody>{visible.map(row => <tr key={row.target}>
            <td>{row.source} → {row.target}{row.filtered && <div>{text.filtered}</div>}</td>
            <td className={row.mode === 'whole' || emptyReplacement(row) ? 'warning-text' : ''}>
              {text.modes[row.mode]}{emptyReplacement(row) && <div>{text.empty}</div>}
            </td>
            {columns.map(key => <td key={key} className={key === 'deleted' && row.deleted ? 'warning-text' : ''}>{row[key]}</td>)}
          </tr>)}</tbody>
        </table>
        {!visible.length && <p>{text.none}</p>}
      </div>
      <small>{text.hint}</small>
    </details>
  </section>;
}
