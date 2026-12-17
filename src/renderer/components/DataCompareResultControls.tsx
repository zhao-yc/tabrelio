import { useMemo, useState, type ReactNode } from 'react';
import { createDataCompareDifferenceMatcher, dataCompareDifferenceKinds, dataCompareValueSearchLimit, hasDataCompareDifferenceFilter,
  type DataCompareDifferenceFilter, type DataCompareResultRow, type DataCompareValueCondition } from '../../shared/dataCompareDifferenceFilter';
import { dataCompareKeySearchLimit } from '../../shared/dataCompareValues';
import type { DataSyncFieldSelection, RestoredDataCompareSelection } from '../../shared/dataCompareSyncSelection';
import { dataCompareResultZh as text } from '../locales/dataCompareResult.zh-CN';
import { Field } from './ui';

export { dataCompareDifferenceKinds };
type DifferenceKind = typeof dataCompareDifferenceKinds[number];
type DifferenceFilter = Omit<DataCompareDifferenceFilter, 'valueSearch'>;
export type DataCompareValueDraft = DataCompareValueCondition & { query: string };
type ValueDraft = DataCompareValueDraft & { column?: number };
type CompareLayout = { columns: readonly unknown[]; keyColumns: readonly string[] };
const emptyFilter: DifferenceFilter = { kind: 'all', key: '' };
export const emptyDataCompareValueDraft: DataCompareValueDraft = { mode: 'contains', side: 'either', query: '' };
const emptyValueFilter: ValueDraft = emptyDataCompareValueDraft;

export function dataCompareValueCondition({ mode, side, query }: DataCompareValueDraft): DataCompareValueCondition | undefined {
  return mode === 'contains' ? (query ? { mode, side, query } : undefined) : { mode, side };
}

export function DataCompareValueFilter<Draft extends DataCompareValueDraft>({ draft, change, locked, fieldControl }: {
  draft: Draft; change(next: Draft): void; locked?: boolean; fieldControl: ReactNode;
}) {
  return <details>
    <summary>{text.valueFilter}</summary>
    <div className="sqlite-data-compare-pair">
      {fieldControl}
      <Field label={text.valueSide}>
        <select aria-label={text.valueSide} disabled={locked} value={draft.side}
          onChange={event => change({ ...draft, side: event.target.value as DataCompareValueDraft['side'] })}>
          {(['either', 'source', 'target'] as const).map(side => <option key={side} value={side}>{text.valueSides[side]}</option>)}
        </select>
      </Field>
      <Field label={text.valueMode}>
        <select aria-label={text.valueMode} disabled={locked} value={draft.mode}
          onChange={event => change({ ...draft, mode: event.target.value as DataCompareValueDraft['mode'] })}>
          {(['contains', 'null', 'empty'] as const).map(mode => <option key={mode} value={mode}>{text.valueModes[mode]}</option>)}
        </select>
      </Field>
      {draft.mode === 'contains' && <Field label={text.valueQuery}>
        <input type="search" aria-label={text.valueQuery} maxLength={dataCompareValueSearchLimit} disabled={locked} value={draft.query}
          onChange={event => change({ ...draft, query: event.target.value })}/>
      </Field>}
    </div>
  </details>;
}

export function toggleDataCompareUpdateField(choices: number[], current: number[] | undefined, field: number, checked: boolean) {
  const selected = current ?? choices;
  const fields = choices.filter(column => column === field ? checked : selected.includes(column));
  return !fields.length ? current : fields.length === choices.length ? undefined : fields;
}

/** 按原比较顺序补选。隐藏的已选记录仍计入条数上限，且保留其更新字段。 */
export function planSingleCompareFieldSelection<Row>(matches: readonly Row[], marked: ReadonlySet<Row>,
  updateFields: ReadonlyMap<Row, number[]>, field: number, limit: number) {
  const selected = new Set(marked), masks = new Map(updateFields);
  let adjusted = 0, remaining = 0;
  for (const row of matches) {
    if (!selected.has(row) && selected.size >= limit) { remaining++; continue; }
    const previous = masks.get(row);
    if (marked.has(row) && !(previous?.length === 1 && previous[0] === field)) adjusted++;
    selected.add(row); masks.set(row, [field]);
  }
  return { selected, masks, added: selected.size - marked.size, adjusted, remaining };
}

export function useDataCompareResultView<Row extends DataCompareResultRow>(
  rows: readonly Row[] | undefined, display: (value: Row['key'][number]) => string, pageSize: number, selectionLimit: number,
  writableFields?: readonly number[],
) {
  const [rowFilter, setFilter] = useState(emptyFilter);
  const [valueDraft, setValueDraft] = useState(emptyValueFilter);
  const [fieldSelectionStatus, setFieldSelectionStatus] = useState('');
  const [refreshStatus, setRefreshStatus] = useState('');
  const [marked, setMarked] = useState<ReadonlySet<Row>>(() => new Set());
  const [updateFields, setUpdateFields] = useState<ReadonlyMap<Row, number[]>>(() => new Map());
  const [review, setReview] = useState(false);
  const [pageIndex, setPageIndex] = useState(0);
  const [detail, setDetail] = useState<Row>();
  const filter: DataCompareDifferenceFilter = useMemo(() => {
    const condition = dataCompareValueCondition(valueDraft);
    const { column } = valueDraft;
    return condition ? { ...rowFilter, valueSearch: { ...condition, ...(column === undefined ? {} : { column }) } } : rowFilter;
  }, [rowFilter, valueDraft]);
  const filterActive = hasDataCompareDifferenceFilter(filter);
  const matches = useMemo(() => filterActive ? rows?.filter(createDataCompareDifferenceMatcher<Row['key'][number]>(filter, display)) ?? [] : rows ?? [],
    [rows, filter, filterActive, display]);
  const visible = useMemo(() => review ? rows?.filter(row => marked.has(row)) ?? [] : matches, [rows, marked, review, matches]);
  const pages = Math.max(1, Math.ceil(visible.length / pageSize));
  const page = Math.min(pageIndex, pages - 1);
  const pageRows = visible.slice(page * pageSize, (page + 1) * pageSize);
  const unmarked = useMemo(() => matches.filter(row => !marked.has(row)), [matches, marked]);
  const pageUnmarked = pageRows.filter(row => !marked.has(row));
  const visibleMarked = matches.length - unmarked.length;
  const hidden = marked.size - visibleMarked;

  function goToPage(index: number) { setPageIndex(index); setDetail(undefined); }
  function changeFilter(next: DifferenceFilter) { setFilter(next); setFieldSelectionStatus(''); goToPage(0); }
  function changeValueFilter(next: ValueDraft) { setValueDraft(next); setFieldSelectionStatus(''); goToPage(0); }
  function clearFilter() { changeFilter(emptyFilter); setValueDraft(emptyValueFilter); }
  function changeReview(next: boolean) { setReview(next); goToPage(0); }
  /** 勾选保存原结果行引用。不同页或筛选仍指向同一份快照中的原始序号。 */
  function mark(items: readonly Row[], value: boolean) {
    setFieldSelectionStatus('');
    if (!value && review && detail && items.includes(detail)) setDetail(undefined);
    if (!value) setUpdateFields(previous => {
      const next = new Map(previous);
      for (const row of items) next.delete(row);
      return next;
    });
    setMarked(previous => {
      const next = new Set(previous);
      for (const row of items) { if (value) next.add(row); else next.delete(row); }
      return next.size > selectionLimit ? previous : next;
    });
  }
  function clearSelection() { setMarked(new Set()); setUpdateFields(new Map()); setFieldSelectionStatus(''); if (review) changeReview(false); }
  function reset(keepFilters = false) {
    clearSelection();
    goToPage(0);
    if (!keepFilters) clearFilter();
    setRefreshStatus('');
  }

  /** 重新比较用新快照序号恢复勾选。旧字段序号只在列和匹配键仍相同时用于浏览筛选。 */
  function finishRefresh(previous: CompareLayout | undefined, next: CompareLayout & {
    differences: readonly Row[]; restoredSelection?: RestoredDataCompareSelection;
  }) {
    if (!previous) return;
    if (JSON.stringify([previous.columns, previous.keyColumns]) !== JSON.stringify([next.columns, next.keyColumns])) clearFilter();
    const selection = next.restoredSelection;
    const restored = new Set(selection?.selected.map(index => next.differences[index]));
    setMarked(restored);
    setUpdateFields(new Map(selection?.updateFields?.map(({ rowIndex, fields }) => [next.differences[rowIndex], fields])));
    if (marked.size) setRefreshStatus(text.refreshedSelection(restored.size, marked.size - restored.size));
  }
  const matchingUpdateField = rowFilter.changedColumn !== undefined && writableFields?.includes(rowFilter.changedColumn)
    ? rowFilter.changedColumn : undefined;
  function selectMatchingField() {
    if (matchingUpdateField === undefined || review) return;
    const planned = planSingleCompareFieldSelection(matches, marked, updateFields, matchingUpdateField, selectionLimit);
    setMarked(planned.selected); setUpdateFields(planned.masks);
    setFieldSelectionStatus(text.matchingFieldSelected(planned.added, planned.adjusted, planned.remaining));
  }
  const choices = detail?.kind === 'different' && marked.has(detail) && writableFields
    ? detail.cells.flatMap(({ column }) => writableFields.includes(column) ? [column] : []) : [];
  const fieldChoice = detail && choices.length > 1 ? {
    choices, selected: updateFields.get(detail) ?? choices,
    toggle(field: number, checked: boolean) {
      setUpdateFields(previous => {
        const next = new Map(previous), fields = toggleDataCompareUpdateField(choices, previous.get(detail), field, checked);
        if (fields) next.set(detail, fields);
        else next.delete(detail);
        return next;
      });
      setFieldSelectionStatus('');
    },
  } : undefined;

  function selectionForSync() {
    const selected: number[] = [], fieldMasks: DataSyncFieldSelection = [];
    rows?.forEach((row, rowIndex) => {
      if (!marked.has(row)) return;
      selected.push(rowIndex);
      const fields = updateFields.get(row);
      if (fields) fieldMasks.push({ rowIndex, fields });
    });
    return { selected, ...(fieldMasks.length ? { updateFields: fieldMasks } : {}) };
  }

  return {
    filter, filterActive, review, marked, matches, hidden, page, pages, visible, pageRows, unmarked, pageUnmarked,
    detail, setDetail, goToPage, changeFilter, changeReview, mark, clearSelection, reset, selectionLimit, fieldChoice, updateFields, selectionForSync,
    rowFilter, valueDraft, changeValueFilter, clearFilter, matchingUpdateField, selectMatchingField, fieldSelectionStatus,
    refreshStatus, finishRefresh,
  };
}

export function DataCompareUpdateFields({ choice, name, locked }: {
  choice?: { choices: number[]; selected: number[]; toggle(field: number, checked: boolean): void };
  name(field: number): string;
  locked: boolean;
}) {
  if (!choice) return null;
  return <fieldset disabled={locked}>
    <legend>{text.chooseUpdateFields}</legend>
    <div className="sqlite-data-sync-preview-choice">
      {choice.choices.map(field => {
        const selected = choice.selected.includes(field);
        return <label key={field}><input type="checkbox" checked={selected} aria-label={text.updateField(name(field))}
          disabled={selected && choice.selected.length === 1} onChange={event => choice.toggle(field, event.target.checked)}/>
          {name(field)}</label>;
      })}
    </div>
  </fieldset>;
}

export function DataCompareResultControls<Row extends DataCompareResultRow>({
  view, labels, columns, locked, canSelect,
}: {
  view: ReturnType<typeof useDataCompareResultView<Row>>;
  labels: Record<DifferenceKind | 'kind' | 'all', string>;
  columns: readonly { source: string; target: string }[];
  locked: boolean;
  canSelect: boolean;
}) {
  const { rowFilter: filter, valueDraft, changeValueFilter, filterActive, review, marked, changeFilter, hidden, matches, selectionLimit,
    unmarked, pageUnmarked, matchingUpdateField, fieldSelectionStatus } = view;
  const remaining = selectionLimit - marked.size;
  const fieldOptions = columns.map(({ source, target }, index) => <option key={index} value={index}>
    {source === target ? target : `${source} → ${target}`}
  </option>);
  return <>
    {review ? <p>{text.reviewCount(marked.size)}</p> : <>
      <div className="sqlite-data-compare-pair">
        <Field label={labels.kind}>
          <select aria-label={labels.kind} disabled={locked} value={filter.kind}
            onChange={event => {
              const kind = event.target.value as DifferenceFilter['kind'];
              changeFilter({ ...filter, kind, changedColumn: kind === 'different' ? filter.changedColumn : undefined });
            }}>
            <option value="all">{labels.all}</option>
            {dataCompareDifferenceKinds.map(kind => <option value={kind} key={kind}>{labels[kind]}</option>)}
          </select>
        </Field>
        <Field label={text.key}>
          <input type="search" aria-label={text.key} maxLength={dataCompareKeySearchLimit} disabled={locked} value={filter.key}
            onChange={event => changeFilter({ ...filter, key: event.target.value })}/>
        </Field>
        <Field label={text.changedField}>
          <select aria-label={text.changedField} disabled={locked || filter.kind === 'source-only' || filter.kind === 'target-only'}
            value={filter.changedColumn ?? ''} onChange={event => {
              const value = event.target.value;
              changeFilter(value === '' ? { ...filter, changedColumn: undefined } : { ...filter, kind: 'different', changedColumn: Number(value) });
            }}>
            <option value="">{text.anyField}</option>{fieldOptions}
          </select>
        </Field>
      </div>
      <DataCompareValueFilter draft={valueDraft} change={changeValueFilter} locked={locked} fieldControl={
        <Field label={text.valueField}>
          <select aria-label={text.valueField} disabled={locked} value={valueDraft.column ?? ''}
            onChange={event => changeValueFilter({ ...valueDraft, column: event.target.value === '' ? undefined : Number(event.target.value) })}>
            <option value="">{text.anyField}</option>{fieldOptions}
          </select>
        </Field>
      }/>
      {filterActive && <p>{text.matches(matches.length)}{hidden > 0 && ' · ' + text.hidden(hidden)}</p>}
    </>}
    {(canSelect || filterActive) && <div className="sqlite-data-sync-preview-choice">
      {!review && filterActive && <button type="button" disabled={locked} onClick={view.clearFilter}>{text.clearFilter}</button>}
      {canSelect && <>
        {!review && <>
          {view.pages > 1 && <button type="button" disabled={locked || !pageUnmarked.length || pageUnmarked.length > remaining}
            onClick={() => view.mark(pageUnmarked, true)}>{text.selectPage}</button>}
          <button type="button" disabled={locked || !unmarked.length || unmarked.length > remaining}
            onClick={() => view.mark(unmarked, true)}>{text.selectMatches}</button>
          {matchingUpdateField !== undefined && <button type="button" disabled={locked || !matches.length}
            onClick={view.selectMatchingField}>{text.selectOnlyChangedField(columns[matchingUpdateField].target)}</button>}
          {unmarked.length > remaining && <span>{text.selectionLimit(selectionLimit)}</span>}
        </>}
        <button type="button" disabled={locked || !review && !marked.size} onClick={() => view.changeReview(!review)}>
          {review ? text.returnToMatches : text.review}
        </button>
        <button type="button" disabled={locked || !marked.size} onClick={view.clearSelection}>{text.clearSelection}</button>
      </>}
    </div>}
    {fieldSelectionStatus && <p role="status">{fieldSelectionStatus}</p>}
  </>;
}
