import { useMemo, useState } from 'react';
import { createDataCompareKeyMatcher, dataCompareKeySearchLimit } from '../../shared/dataCompareValues';
import { dataCompareResultZh as text } from '../locales/dataCompareResult.zh-CN';
import { Field } from './ui';

export const dataCompareDifferenceKinds = ['source-only', 'target-only', 'different'] as const;
type DifferenceKind = typeof dataCompareDifferenceKinds[number];
type Difference = { kind: DifferenceKind; key: readonly unknown[] };
type DifferenceFilter = { kind: DifferenceKind | 'all'; key: string };
const emptyFilter: DifferenceFilter = { kind: 'all', key: '' };

export function useDataCompareResultView<Value, Row extends Difference & { key: readonly Value[] }>(
  rows: readonly Row[] | undefined, display: (value: Value) => string, pageSize: number, selectionLimit: number,
) {
  const [filter, setFilter] = useState(emptyFilter);
  const [marked, setMarked] = useState<ReadonlySet<Row>>(() => new Set());
  const [review, setReview] = useState(false);
  const [pageIndex, setPageIndex] = useState(0);
  const [detail, setDetail] = useState<Row>();
  const filterActive = filter.kind !== 'all' || !!filter.key.trim();
  const matches = useMemo(() => {
    if (!filterActive) return rows ?? [];
    const matchesKey = createDataCompareKeyMatcher(filter.key, display);
    return rows?.filter(row => (filter.kind === 'all' || row.kind === filter.kind) && matchesKey(row.key)) ?? [];
  }, [rows, filter, filterActive, display]);
  const visible = useMemo(() => review ? rows?.filter(row => marked.has(row)) ?? [] : matches, [rows, marked, review, matches]);
  const pages = Math.max(1, Math.ceil(visible.length / pageSize));
  const page = Math.min(pageIndex, pages - 1);
  const pageRows = visible.slice(page * pageSize, (page + 1) * pageSize);
  const unmarked = useMemo(() => matches.filter(row => !marked.has(row)), [matches, marked]);
  const pageUnmarked = pageRows.filter(row => !marked.has(row));
  const visibleMarked = matches.length - unmarked.length;
  const hidden = marked.size - visibleMarked;

  function goToPage(index: number) { setPageIndex(index); setDetail(undefined); }
  function changeFilter(next: DifferenceFilter) { setFilter(next); goToPage(0); }
  function changeReview(next: boolean) { setReview(next); goToPage(0); }
  /** 勾选保存原结果行引用。不同页或筛选仍指向同一份快照中的原始序号。 */
  function mark(items: readonly Row[], value: boolean) {
    if (!value && review && detail && items.includes(detail)) setDetail(undefined);
    setMarked(previous => {
      const next = new Set(previous);
      for (const row of items) { if (value) next.add(row); else next.delete(row); }
      return next.size > selectionLimit ? previous : next;
    });
  }
  function clearSelection() { setMarked(new Set()); if (review) changeReview(false); }
  function reset() { setMarked(new Set()); setReview(false); changeFilter(emptyFilter); }

  return {
    filter, filterActive, review, marked, matches, hidden, page, pages, visible, pageRows, unmarked, pageUnmarked,
    detail, setDetail, goToPage, changeFilter, changeReview, mark, clearSelection, reset, selectionLimit,
  };
}

export function DataCompareResultControls<Value, Row extends Difference & { key: readonly Value[] }>({
  view, labels, locked, canSync,
}: {
  view: ReturnType<typeof useDataCompareResultView<Value, Row>>;
  labels: Record<DifferenceKind | 'kind' | 'all', string>;
  locked: boolean;
  canSync: boolean;
}) {
  const { filter, filterActive, review, marked, changeFilter, hidden, matches, selectionLimit, unmarked, pageUnmarked } = view;
  const remaining = selectionLimit - marked.size;
  return <>
    {review ? <p>{text.reviewCount(marked.size)}</p> : <>
      <div className="sqlite-data-compare-pair">
        <Field label={labels.kind}>
          <select aria-label={labels.kind} disabled={locked} value={filter.kind}
            onChange={event => changeFilter({ ...filter, kind: event.target.value as DifferenceFilter['kind'] })}>
            <option value="all">{labels.all}</option>
            {dataCompareDifferenceKinds.map(kind => <option value={kind} key={kind}>{labels[kind]}</option>)}
          </select>
        </Field>
        <Field label={text.key}>
          <input type="search" aria-label={text.key} maxLength={dataCompareKeySearchLimit} disabled={locked} value={filter.key}
            onChange={event => changeFilter({ ...filter, key: event.target.value })}/>
        </Field>
      </div>
      {filterActive && <p>{text.matches(matches.length)}{hidden > 0 && ' · ' + text.hidden(hidden)}</p>}
    </>}
    {(canSync || filterActive) && <div className="sqlite-data-sync-preview-choice">
      {!review && filterActive && <button type="button" disabled={locked} onClick={() => changeFilter(emptyFilter)}>{text.clearFilter}</button>}
      {canSync && <>
        {!review && <>
          {view.pages > 1 && <button type="button" disabled={locked || !pageUnmarked.length || pageUnmarked.length > remaining}
            onClick={() => view.mark(pageUnmarked, true)}>{text.selectPage}</button>}
          <button type="button" disabled={locked || !unmarked.length || unmarked.length > remaining}
            onClick={() => view.mark(unmarked, true)}>{text.selectMatches}</button>
          {unmarked.length > remaining && <span>{text.selectionLimit(selectionLimit)}</span>}
        </>}
        <button type="button" disabled={locked || !review && !marked.size} onClick={() => view.changeReview(!review)}>
          {review ? text.returnToMatches : text.review}
        </button>
        <button type="button" disabled={locked || !marked.size} onClick={view.clearSelection}>{text.clearSelection}</button>
      </>}
    </div>}
  </>;
}
