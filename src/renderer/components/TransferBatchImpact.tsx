import { useState, type ReactNode } from 'react';
import { transferImpactZh as text } from '../locales/transferBatchImpact.zh-CN';
import { transferSplitZh as split } from '../locales/transferBatchSplit.zh-CN';
import { emptyReplacement, impactTotals, visibleImpact, type ImpactFilter, type ImpactOrder, type TransferImpact } from '../transferBatchImpact';
import { differenceSources, matchesComparison, type ComparisonFilter, type SplitComparison, type SplitComparisons } from '../transferComparisonSplit';
import { existingImpacts } from '../transferDataCompare';
import '../transferBatchImpact.css';

export type InspectTransfer = (rows: TransferImpact[]) => void;

const columns = ['inserted', 'updated', 'deleted', 'skipped'] as const;

type Selection = {
  selected: Set<string>; change(selected: Set<string>): void;
  filtered(hidden: boolean): void;
  review?: SplitComparisons;
};

/** 明细和分批窗口复用同一套操作口径。只有明确点击分组按钮才改变勾选，搜索和排序均不改变勾选。 */
export function TransferImpactList({ rows, selection, inspect }: { rows: TransferImpact[]; selection?: Selection; inspect?: InspectTransfer }) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<ImpactFilter>('any');
  const [order, setOrder] = useState<ImpactOrder>('plan');
  const [comparison, setComparison] = useState<ComparisonFilter>('all');
  const review = selection?.review;
  const matches = (list: TransferImpact[], result: ComparisonFilter) =>
    review ? list.filter(row => matchesComparison(review.get(row.source), result)) : list;
  const found = visibleImpact(rows, search, filter, order);
  const visible = matches(found, comparison);
  const available = inspect && existingImpacts(visible);
  function show(query: string, mode: ImpactFilter, result = comparison) {
    setSearch(query); setFilter(mode); setComparison(result);
    selection?.filtered(matches(visibleImpact(rows, query, mode, order), result).length !== rows.length);
  }
  function choose(items: TransferImpact[], checked: boolean) {
    if (!selection) return;
    const next = new Set(selection.selected);
    for (const row of items) {
      if (checked) next.add(row.source);
      else next.delete(row.source);
    }
    selection.change(next);
  }
  return <>
      <div className="transfer-impact-tools">
        <input type="search" aria-label={text.search} placeholder={text.search} value={search} onChange={event => show(event.target.value, filter)}/>
        <select aria-label={text.filter} value={filter} onChange={event => show(search, event.target.value as ImpactFilter)}>
          {Object.entries(text.filters).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
        {review && <select aria-label={split.filterComparison} value={comparison}
          onChange={event => show(search, filter, event.target.value as ComparisonFilter)}>
          {(Object.keys(split.comparisonFilters) as ComparisonFilter[]).map(result =>
            <option key={result} value={result}>{split.comparisonFilters[result]}（{matches(found, result).length}）</option>)}
        </select>}
        <select aria-label={text.order} value={order} onChange={event => setOrder(event.target.value as ImpactOrder)}>
          {Object.entries(text.orders).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
        {inspect && available && <button type="button" disabled={!available.length}
          onClick={() => inspect(available)}>{text.inspectVisible(available.length)}</button>}
        <button type="button" disabled={!search && filter === 'any' && comparison === 'all'} onClick={() => show('', 'any', 'all')}>{text.reset}</button>
      </div>
      {selection ? <div className="transfer-impact-tools">
        <button type="button" onClick={() => choose(visible, true)} disabled={!visible.length}>{split.pick}</button>
        <button type="button" onClick={() => choose(visible, false)} disabled={!visible.length}>{split.defer}</button>
        <button type="button" onClick={() => selection.change(new Set())} disabled={!selection.selected.size}>{split.clear}</button>
        {review && <button type="button" disabled={visible.length !== rows.length} onClick={() =>
          selection.change(differenceSources(review))
        }>{split.restoreDifferences}</button>}
        {visible.length < rows.length && <span className="warning-text">{split.visible(rows.length - visible.length)}</span>}
      </div> : <div aria-live="polite">{text.showing(visible.length, rows.length)}</div>}
      <div className="transfer-impact-list">
        <table aria-label={text.tables}>
          <thead><tr><th>{text.pairs}</th>{review && <th>{split.comparison}</th>}<th>{text.action}</th>{columns.map(key => <th key={key}>{text.counts[key]}</th>)}
            {inspect && <th>{text.compare}</th>}</tr></thead>
          <tbody>{visible.map(row => <tr key={row.target}>
            <td>{selection && <input type="checkbox" aria-label={split.selected(row.source)}
              checked={selection.selected.has(row.source)} onChange={event => choose([row], event.target.checked)}/>}
              {row.source} → {row.target}{row.filtered && <div>{text.filtered}</div>}</td>
            {review && <ComparisonCell item={review.get(row.source)}/>}
            <td className={row.mode === 'whole' || emptyReplacement(row) ? 'warning-text' : ''}>
              {text.modes[row.mode]}{emptyReplacement(row) && <div>{text.empty}</div>}
            </td>
            {columns.map(key => <td key={key} className={key === 'deleted' && row.deleted ? 'warning-text' : ''}>{row[key]}</td>)}
            {inspect && <td>{available?.includes(row) && <button type="button" aria-label={text.inspectOne(row.source)}
              onClick={() => inspect([row])}>{text.compare}</button>}</td>}
          </tr>)}</tbody>
        </table>
        {!visible.length && <p>{text.none}</p>}
      </div>
      <small>{text.hint}</small>
  </>;
}

function ComparisonCell({ item }: { item?: SplitComparison }) {
  const status = item?.status ?? 'outside';
  return <td className={status === 'same' || status === 'different' ? undefined : 'warning-text'}>
    {status === 'different' && item?.counts
      ? split.differences(item.counts['source-only'], item.counts['target-only'], item.counts.different)
      : split.comparisonFilters[status]}
    {item?.adjusted && <div><small>{split.comparisonFilters.adjusted}</small></div>}
  </td>;
}

/** 每个预览独立维护明细的显示条件。合计与替换风险始终按全批计算，折叠明细也能看到。 */
export function TransferBatchImpact({ rows, action, inspect }: { rows: TransferImpact[]; action?: ReactNode; inspect?: InspectTransfer }) {
  if (!rows.length) return null;
  const caution = text.caution(rows.filter(row => row.mode === 'whole').length, rows.filter(emptyReplacement).length);
  return <section className="transfer-impact" aria-label={text.title}>
    <strong>{text.title}</strong>　<span>{text.total(rows.length, impactTotals(rows))}</span>
    {caution && <div className="warning-text">{caution}</div>}
    {action}
    {inspect && <><button type="button" className="transfer-split-open" onClick={() => inspect(rows)}>{rows.length > 1 ? text.inspectAll : text.inspect}</button>
      <div><small>{text.compareHint}</small></div></>}
    <details>
      <summary>{text.tables}</summary>
      <TransferImpactList rows={rows} inspect={inspect}/>
    </details>
  </section>;
}
