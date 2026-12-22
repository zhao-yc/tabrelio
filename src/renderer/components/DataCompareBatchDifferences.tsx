import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { dataCompareKeySearchLimit } from '../../shared/dataCompareValues';
import { batchSyncActions, batchSyncLimits } from '../../shared/dataCompareBatchSync';
import { sqliteDataSyncZh } from '../../shared/sqliteDataCompare';
import { differenceSyncPlan, type DifferencePolicy } from '../batchDifferenceSync';
import { dataCompareDifferenceKinds, type DataCompareDifferenceValue } from '../../shared/dataCompareDifferenceFilter';
import { transferDataCompareReportVersion, type DataCompareBatchReport, type DataCompareReport } from '../../shared/dataCompareReport';
import { allDifferences, extractBatchDifferences, indexBatchDifferences, matchBatchDifferences, selectedBatchDifferences,
  type BatchDifference, type BatchDifferenceFilter } from '../dataCompareBatchDifferences';
import { useDataCompareReportSave } from '../dataCompareReport';
import { dataCompareBatchZh as batch } from '../locales/dataCompareBatch.zh-CN';
import { batchDifferencesZh as text } from '../locales/dataCompareBatchDifferences.zh-CN';
import { dataCompareResultZh as result } from '../locales/dataCompareResult.zh-CN';
import { DataCompareValueFilter, dataCompareValueCondition, emptyDataCompareValueDraft, type DataCompareValueDraft } from './DataCompareResultControls';
import { ErrorBox, Field, Modal } from './ui';

const pageSize = 25;
const emptyValue = { ...emptyDataCompareValueDraft, field: '' };
const kinds = { 'source-only': batch.leftOnly, 'target-only': batch.rightOnly, different: batch.different };
const columnLabel = ({ source, target }: { source: string; target: string }) => source === target ? source : source + ' → ' + target;
const pairName = (report: DataCompareReport) => report.source.table + ' → ' + report.target.table;
type Display = (value: DataCompareDifferenceValue | undefined) => string;

function OriginalValues({ item: { report, row }, display }: { item: BatchDifference; display: Display }) {
  return <div className="batch-original-values">
    <p><strong>{pairName(report)}</strong>　{kinds[row.kind]}</p>
    <pre>{text.keys}　{row.key.map((value, i) => columnLabel(report.keyColumns[i]) + ' = ' + display(value)).join(' / ')}</pre>
    <table aria-label={text.values}>
      <thead><tr><th>{text.mapping}</th><th>{text.leftValue}</th><th>{text.rightValue}</th></tr></thead>
      <tbody>{row.cells.map(cell => <tr key={cell.column}>
        <td>{columnLabel(report.columns[cell.column])}</td>
        <td><pre>{display(cell.source)}</pre></td><td><pre>{display(cell.target)}</pre></td>
      </tr>)}</tbody>
    </table>
  </div>;
}

/** 窗口只持有同一次只读读取的结果。翻页和导出都使用原引用，不通过记录键重新查询或触发写入。 */
export function DataCompareBatchDifferences({ document, display, direction, close, stale, sync, initialChecked }: {
  document: DataCompareBatchReport; display: Display; direction: string; close(): void; stale: boolean;
  initialChecked?: ReadonlySet<number>;
  sync?: DifferencePolicy & { pending: boolean; error: string; prepare: string; cancel(): void; clearError(): void; preview(checked: ReadonlySet<number>): void };
}) {
  const index = useMemo(() => indexBatchDifferences(document), [document]);
  const save = useDataCompareReportSave();
  const [filter, setFilter] = useState(allDifferences);
  const [value, setValue] = useState<DataCompareValueDraft & { field: string }>(emptyValue);
  const [checked, setChecked] = useState<ReadonlySet<number>>(() => initialChecked ?? new Set());
  const [review, setReview] = useState(!!initialChecked?.size);
  const [current, setPage] = useState(0);
  const [detail, setDetail] = useState<number>();
  const [destination, setDestination] = useState('');
  const fieldsId = useId();
  const list = useRef<HTMLDivElement>(null), original = useRef<HTMLDivElement>(null);
  const fields = useMemo(() => Array.from(new Set(index.groups.flatMap(({ report }) =>
    filter.source && filter.source !== report.source.table ? [] : report.columns.map(column => column.target)))), [index, filter.source]);
  const pendingValue = !!value.field && !dataCompareValueCondition(value);
  const matches = useMemo(() => {
    const condition = dataCompareValueCondition(value);
    return matchBatchDifferences(index.groups, condition ? { ...filter, value: { ...condition, field: value.field } } : filter, display);
  }, [index, filter, value, display]);
  const selected = useMemo(() => selectedBatchDifferences(index.groups, checked), [index, checked]);
  const plan = useMemo(() => sync && differenceSyncPlan(selected, sync), [selected, sync]);
  const matched = useMemo(() => matches.flatMap(group => group.rows), [matches]);
  const rows = useMemo(() => review ? selected.flatMap(group => group.rows) : matched, [selected, matched, review]);
  const hidden = useMemo(() => checked.size - matched.reduce((n, item) => n + Number(checked.has(item.ordinal)), 0), [matched, checked]);
  const pages = Math.max(1, Math.ceil(rows.length / pageSize)), page = Math.min(current, pages - 1);
  const shown = rows.slice(page * pageSize, (page + 1) * pageSize);
  const inspected = detail === undefined ? undefined : rows[detail];
  useLayoutEffect(() => { if (list.current) list.current.scrollTop = 0; }, [page, filter, value, review]);
  useLayoutEffect(() => { if (inspected) original.current?.scrollIntoView?.({ block: 'nearest' }); }, [inspected]);
  function resetPage(next = 0) {
    setPage(next); setDestination(''); setDetail(undefined); save.clear();
  }
  function change(next: Partial<BatchDifferenceFilter>) {
    setFilter({ ...filter, ...next }); resetPage();
  }
  function mark(items: BatchDifference[], include: boolean) {
    const next = new Set(checked);
    for (const item of items) {
      if (include) next.add(item.ordinal); else next.delete(item.ordinal);
    }
    setChecked(next); save.clear(); sync?.clearError();
    if (review) {
      setDetail(undefined);
      if (!next.size) { setReview(false); resetPage(); }
    }
  }
  function inspect(position: number) {
    if (position < 0 || position >= rows.length) return;
    setPage(Math.floor(position / pageSize));
    setDestination('');
    setDetail(position);
  }
  const back = () => { if (!save.active.current && !sync?.pending) close(); };
  const disabled = stale || save.pending || sync?.pending;
  return <Modal wide title={text.title} onClose={back}>
    <div className="modal-content sqlite-data-compare batch-differences" inert={!!sync?.pending}>
      <div className="batch-key-tools"><strong>{direction}</strong>
        <span>{text.summary(index.groups.length, index.total)}</span>
        <small className="muted">{sync ? text.hint : text.readOnly}</small>
      </div>
      {index.version === transferDataCompareReportVersion && <p>{text.transfer}</p>}
      {!!index.failed.length && <details className="warning-text">
        <summary>{text.failed(index.failed.length)}</summary>
        {index.failed.map(pair => <div key={pair.source}>{pair.source} → {pair.target}</div>)}
      </details>}
      {index.groups.some(({ report }) => report.filterScope === 'independent') && <p className="warning-text">{text.incomplete}</p>}
      {stale && <ErrorBox message={text.changed}/>}
      {!review && <>
        <div className="sqlite-data-compare-pair">
          <Field label={text.pair}><select aria-label={text.pair} value={filter.source} onChange={event => change({ source: event.target.value })}>
            <option value="">{text.all}</option>
            {index.groups.map(({ report, rows }) => <option key={report.source.table} value={report.source.table}>
              {text.count(pairName(report), rows.length)}
            </option>)}
          </select></Field>
          <Field label={text.kind}><select aria-label={text.kind} value={filter.kind}
            onChange={event => change({ kind: event.target.value as BatchDifferenceFilter['kind'], changedField: '' })}>
            <option value="all">{text.allKinds}</option>
            {dataCompareDifferenceKinds.map(kind => <option key={kind} value={kind}>{kinds[kind]}</option>)}
          </select></Field>
          <Field label={result.key}><input type="search" aria-label={result.key} maxLength={dataCompareKeySearchLimit} value={filter.key}
            onChange={event => change({ key: event.target.value })}/></Field>
          <Field label={batch.changedTargetField}><input aria-label={batch.changedTargetField} list={fieldsId} maxLength={1024}
            value={filter.changedField} onChange={event => change({ changedField: event.target.value, kind: 'different' })}/></Field>
        </div>
        <datalist id={fieldsId}>{fields.map(name => <option key={name} value={name}/>)}</datalist>
        <DataCompareValueFilter draft={value} change={next => { setValue(next); resetPage(); }} fieldControl={
          <Field label={batch.valueTargetField}><input aria-label={batch.valueTargetField} list={fieldsId} maxLength={1024}
            placeholder={result.anyField} value={value.field} onChange={event => { setValue({ ...value, field: event.target.value }); resetPage(); }}/></Field>
        }/>
        {dataCompareValueCondition(value) ? <p className="muted small">{[
          value.field || result.anyField, result.valueSides[value.side], result.valueModes[value.mode],
          value.mode === 'contains' ? JSON.stringify(value.query) : '',
        ].filter(Boolean).join(' · ')}</p> : value.field && <p className="warning-text">{text.fieldHint}</p>}
      </>}
      <div className="batch-key-tools">
        <span role="status">{review ? result.reviewCount(checked.size) : text.found(matches.length, matched.length) + ' · ' + text.checked(checked.size)}</span>
        {!review && <>
          <button type="button" disabled={shown.every(item => checked.has(item.ordinal))} onClick={() => mark(shown, true)}>{result.selectPage}</button>
          <button type="button" disabled={matched.length === checked.size - hidden} onClick={() => mark(matched, true)}>{result.selectMatches}</button>
          <button type="button" disabled={checked.size === hidden} onClick={() => mark(matched, false)}>{text.clearMatches}</button>
          <button type="button" onClick={() => { setFilter(allDifferences); setValue(emptyValue); resetPage(); }}>{result.clearFilter}</button>
        </>}
        <button type="button" disabled={!checked.size} onClick={() => { setReview(!review); resetPage(); }}>
          {review ? result.returnToMatches : result.review}
        </button>
        {review && <button type="button" onClick={() => mark(rows, false)}>{result.clearSelection}</button>}
      </div>
      {!review && hidden > 0 && <p className="warning-text">{result.hidden(hidden)}</p>}
      {plan && checked.size > 0 && <div className="batch-key-tools">
        <span>{batchSyncActions.map(action => sqliteDataSyncZh[action] + ' ' + plan.counts[action]).join(' · ')}</span>
        {!review && hidden > 0 ? <span className="warning-text">{text.hidden}</span> :
          plan.rejected.size > 0 ? <>
            <span className="warning-text">{text.rejected(plan.rejected.size)}</span>
            <button type="button" onClick={() => mark(rows.filter(item => plan.rejected.has(item.ordinal)), false)}>{text.removeRejected}</button>
          </> : plan.size > batchSyncLimits.candidates && <>
            <span className="warning-text">{text.limit(batchSyncLimits.candidates)}</span>
            <button type="button" onClick={() => {
              // 只从已勾选的快照中按原表序和行序缩小范围，随后展示保留下来的完整选区。
              mark(selected.flatMap(group => group.rows).slice(batchSyncLimits.candidates), false);
              setReview(true); resetPage();
            }}>{text.keepFirst(batchSyncLimits.candidates)}</button>
          </>}
      </div>}
      <div className="batch-key-list" ref={list}>
        {!shown.length ? <p>{text.empty}</p> : <table aria-label={text.rows}>
          <thead><tr><th>{text.pair}</th><th>{text.kind}</th><th>{text.key}</th><th>{text.fields}</th><th>{text.details}</th></tr></thead>
          <tbody>{shown.map(({ ordinal, report, row }, i) => {
            const position = page * pageSize + i;
            const reason = plan?.rejected.get(ordinal);
            return <tr key={ordinal} data-active={position === detail}>
              <td><label><input type="checkbox" aria-label={text.choose(ordinal + 1)} checked={checked.has(ordinal)}
                onChange={event => mark([shown[i]], event.target.checked)}/>{pairName(report)}</label></td>
              <td>{kinds[row.kind]}{reason && <div className="warning-text">{text.reason[reason]}</div>}</td>
              <td><div className="sqlite-data-compare-key">{row.key.map(display).join(' / ')}</div></td>
              <td><div className="sqlite-data-compare-key">{row.cells.map(cell => columnLabel(report.columns[cell.column])).join('、')}</div></td>
              <td><button type="button" aria-label={text.inspect(ordinal + 1)} aria-expanded={position === detail}
                onClick={() => position === detail ? setDetail(undefined) : inspect(position)}>{text.details}</button></td>
            </tr>;
          })}</tbody>
        </table>}
      </div>
      {pages > 1 && <div className="sqlite-data-compare-pager">
        <button type="button" disabled={!page} onClick={() => resetPage(page - 1)}>{text.previous}</button>
        <span>{text.page(page + 1, pages)}</span>
        <button type="button" disabled={page + 1 === pages} onClick={() => resetPage(page + 1)}>{text.next}</button>
        <form className="batch-key-tools" onSubmit={event => {
          event.preventDefault();
          const target = Number(destination);
          if (Number.isInteger(target) && target >= 1 && target <= pages) resetPage(target - 1);
        }}>
          <input type="number" aria-label={text.jump} min={1} max={pages} required value={destination} onChange={event => setDestination(event.target.value)}/>
          <button type="submit" disabled={!destination}>{text.go}</button>
        </form>
      </div>}
      {inspected && detail !== undefined && <div ref={original} className="batch-key-panel">
        <div className="batch-key-tools"><span>{text.at(detail + 1, rows.length)}</span>
          <button type="button" disabled={!detail} onClick={() => inspect(detail - 1)}>{text.previousRow}</button>
          <button type="button" disabled={detail + 1 === rows.length} onClick={() => inspect(detail + 1)}>{text.nextRow}</button>
          <button type="button" onClick={() => setDetail(undefined)}>{text.closeRow}</button>
        </div>
        <OriginalValues key={inspected.ordinal} item={inspected} display={display}/>
      </div>}
      {save.status && <p role="status">{save.status}</p>}
      <ErrorBox message={save.error}/>
    </div>
    {sync?.error && <ErrorBox message={sync.error}/>}
    <footer className="modal-footer sqlite-data-sync-preview-choice">
      {sync?.pending ? <><span role="status">{sync.prepare}</span><button onClick={sync.cancel}>{batch.cancel}</button></> : <>
        <button disabled={disabled} onClick={() => void save.save(document)}>{text.exportAll}</button>
        {!review && <button disabled={disabled || pendingValue || !matched.length} onClick={() => void save.save(extractBatchDifferences(index, matches))}>{text.exportMatches}</button>}
        <button className={sync ? undefined : 'primary'} disabled={disabled || !checked.size || !review && hidden > 0}
          onClick={() => void save.save(extractBatchDifferences(index, selected))}>{text.exportSelected}</button>
        {sync && <button className="primary" disabled={disabled || !plan?.valid || !review && hidden > 0}
          onClick={() => sync.preview(checked)}>{text.preview}</button>}
        <span className="grow"/><button disabled={save.pending} onClick={back}>{text.back}</button>
      </>}
    </footer>
  </Modal>;
}
