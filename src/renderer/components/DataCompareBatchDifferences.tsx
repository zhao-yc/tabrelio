import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { dataCompareKeySearchLimit } from '../../shared/dataCompareValues';
import { batchSyncActions, batchSyncLimits } from '../../shared/dataCompareBatchSync';
import { sqliteDataSyncZh } from '../../shared/sqliteDataCompare';
import { differenceSyncPlan, type DifferencePolicy } from '../batchDifferenceSync';
import { differenceGroups, previousView, type DifferenceChanges, type DifferenceView } from '../batchDifferenceRefresh';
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

function OriginalValues({ item: { report, row }, display, title }: { item: BatchDifference; display: Display; title?: string }) {
  return <div className="batch-original-values">
    <p><strong>{title ?? pairName(report)}</strong>　{kinds[row.kind]}</p>
    <pre>{text.keys}　{row.key.map((value, i) => columnLabel(report.keyColumns[i]) + ' = ' + display(value)).join(' / ')}</pre>
    <table aria-label={title ?? text.values}>
      <thead><tr><th>{text.mapping}</th><th>{text.leftValue}</th><th>{text.rightValue}</th></tr></thead>
      <tbody>{row.cells.map(cell => <tr key={cell.column}>
        <td>{columnLabel(report.columns[cell.column])}</td>
        <td><pre>{display(cell.source)}</pre></td><td><pre>{display(cell.target)}</pre></td>
      </tr>)}</tbody>
    </table>
  </div>;
}

/** 只有显式刷新才更换快照。旧差异可对照，导出、勾选及同步始终使用最新一次完整读取的记录。 */
export function DataCompareBatchDifferences({ document, display, direction, close, stale, sync, initialChecked,
  changes, refresh, progress, stop, cancelled, error, clearError }: {
  document: DataCompareBatchReport; display: Display; direction: string; close(): void; stale: boolean;
  initialChecked?: ReadonlySet<number>; changes?: DifferenceChanges; refresh(checked: ReadonlySet<number>): void;
  progress?: string; stop(): void; cancelled: boolean; error: string; clearError(): void;
  sync?: DifferencePolicy & { pending: boolean; prepare: string; cancel(): void; preview(checked: ReadonlySet<number>): void };
}) {
  const index = useMemo(() => indexBatchDifferences(document), [document]);
  const lastDocument = useRef(document);
  const [view, setView] = useState<DifferenceView>('all');
  const historical = previousView(view);
  const source = historical && changes ? changes.previous : index;
  const groups = useMemo(() => differenceGroups(index, changes, view), [index, changes, view]);
  const save = useDataCompareReportSave();
  const [filter, setFilter] = useState(allDifferences);
  const [value, setValue] = useState<DataCompareValueDraft & { field: string }>(emptyValue);
  const [checked, setChecked] = useState<ReadonlySet<number>>(() => initialChecked ?? changes?.retained ?? new Set());
  const [review, setReview] = useState(!!initialChecked?.size);
  const [current, setPage] = useState(0);
  const [detail, setDetail] = useState<number>();
  const [destination, setDestination] = useState('');
  const fieldsId = useId();
  const list = useRef<HTMLDivElement>(null), original = useRef<HTMLDivElement>(null);
  const fields = useMemo(() => Array.from(new Set(source.groups.flatMap(({ report }) =>
    filter.source && filter.source !== report.source.table ? [] : report.columns.map(column => column.target)))), [source, filter.source]);
  const pendingValue = !!value.field && !dataCompareValueCondition(value);
  const matches = useMemo(() => {
    const condition = dataCompareValueCondition(value);
    return matchBatchDifferences(groups, condition ? { ...filter, value: { ...condition, field: value.field } } : filter, display);
  }, [groups, filter, value, display]);
  const selected = useMemo(() => selectedBatchDifferences(index.groups, checked), [index, checked]);
  const plan = useMemo(() => sync && differenceSyncPlan(selected, sync), [selected, sync]);
  const matched = useMemo(() => matches.flatMap(group => group.rows), [matches]);
  const rows = useMemo(() => review ? selected.flatMap(group => group.rows) : matched, [selected, matched, review]);
  const hidden = useMemo(() => historical ? checked.size :
    checked.size - matched.reduce((n, item) => n + Number(checked.has(item.ordinal)), 0), [historical, matched, checked]);
  const pages = Math.max(1, Math.ceil(rows.length / pageSize)), page = Math.min(current, pages - 1);
  const shown = rows.slice(page * pageSize, (page + 1) * pageSize);
  const inspected = detail === undefined ? undefined : rows[detail];
  const before = !historical && inspected ? changes?.before.get(inspected.ordinal) : undefined;
  useLayoutEffect(() => {
    if (lastDocument.current === document) return;
    lastDocument.current = document;
    // 只在读取完整新快照后切换序号。停止和超额时原筛选、展开行及勾选均保持不变。
    setChecked(changes?.retained ?? new Set()); setReview(false); setView('all'); resetPage();
    if (review || historical) { setFilter(allDifferences); setValue(emptyValue); }
    else if (filter.source && !index.groups.some(group => group.report.source.table === filter.source)) {
      setFilter({ ...filter, source: '' });
    }
  }, [document, changes, filter, review, historical, index]);
  useLayoutEffect(() => { if (list.current) list.current.scrollTop = 0; }, [page, filter, value, review, view, document]);
  useLayoutEffect(() => { if (inspected) original.current?.scrollIntoView?.({ block: 'nearest' }); }, [inspected]);
  function resetPage(next = 0) {
    setPage(next); setDestination(''); setDetail(undefined); save.clear();
  }
  function change(next: Partial<BatchDifferenceFilter>) {
    setFilter({ ...filter, ...next }); resetPage();
  }
  function showView(next: DifferenceView, clear = false) {
    if (clear || previousView(next) !== historical) { setFilter(allDifferences); setValue(emptyValue); }
    setView(next); setReview(false); resetPage();
  }
  function mark(items: BatchDifference[], include: boolean) {
    if (historical) return;
    const next = new Set(checked);
    for (const item of items) {
      if (include) next.add(item.ordinal); else next.delete(item.ordinal);
    }
    setChecked(next); save.clear(); clearError();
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
  const busy = !!progress || !!sync?.pending;
  const back = () => { if (!save.active.current && !busy) close(); };
  const disabled = stale || save.pending || busy;
  return <Modal wide title={text.title} onClose={back}>
    <div className="modal-content sqlite-data-compare batch-differences" inert={busy}>
      <div className="batch-key-tools"><strong>{direction}</strong>
        <span>{text.summary(index.groups.length, index.total)}</span>
        <button type="button" disabled={disabled} onClick={() => refresh(checked)}>{text.refresh}</button>
      </div>
      {!changes && <small className="muted">{sync ? text.hint : text.readOnly}</small>}
      {cancelled && <p role="status">{text.cancelled}</p>}
      {changes && <>
        {!!changes.submitted.size && <div className="batch-key-tools">
          <strong>{text.verified(changes.submitted.size, changes.cleared, changes.outstanding.size)}</strong>
          {!!changes.outstanding.size && <button type="button" onClick={() => showView('submitted', true)}>{text.views.submitted}</button>}
          <small className="muted">{text.verifyScope}</small>
        </div>}
        <div className="batch-key-tools batch-change-summary" role="group" aria-label={text.refreshed}>
          {!review && <select aria-label={text.group} value={view} onChange={event => showView(event.target.value as DifferenceView)}>
            {(['all', 'added', 'changed', 'unchanged', 'unknown', 'recheck', 'gone', 'unavailable'] as const).map(name =>
              <option key={name} value={name}>{text.count(text.views[name],
                name === 'all' ? index.total : name === 'recheck' ? changes.recheck.size : changes.counts[name])}</option>)}
            {!!changes.submitted.size && <option value="submitted">{text.count(text.views.submitted, changes.outstanding.size)}</option>}
          </select>}
          <span>{text.changeSummary(changes.counts.added, changes.counts.changed, changes.counts.gone)}</span>
          {!!changes.checked.size && <small>{text.retained(changes.retained.size, changes.checked.size)}</small>}
          {!!changes.recheck.size && view !== 'recheck' && <button type="button" onClick={() => showView('recheck', true)}>
            {text.recheck(changes.recheck.size)}</button>}
        </div>
        {(changes.counts.unknown > 0 || changes.counts.unavailable > 0) && <p className="warning-text">{text.unmatched}</p>}
        {historical ? <p className="warning-text">{text.historical}</p> :
          !review && view !== 'all' && <small className="muted">{text.groupHint}</small>}
      </>}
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
            {source.groups.map(({ report, rows }) => <option key={report.source.table} value={report.source.table}>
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
        <span role="status">{review ? result.reviewCount(checked.size) :
          text.found(matches.length, matched.length) + (historical ? '' : ' · ' + text.checked(checked.size))}</span>
        {!review && !historical && <>
          <button type="button" disabled={shown.every(item => checked.has(item.ordinal))} onClick={() => mark(shown, true)}>{result.selectPage}</button>
          <button type="button" disabled={matched.length === checked.size - hidden} onClick={() => mark(matched, true)}>{result.selectMatches}</button>
          <button type="button" disabled={checked.size === hidden} onClick={() => mark(matched, false)}>{text.clearMatches}</button>
        </>}
        {!review && <button type="button" onClick={() => showView('all', true)}>{result.clearFilter}</button>}
        {!historical && <button type="button" disabled={!checked.size} onClick={() => { setReview(!review); resetPage(); }}>
          {review ? result.returnToMatches : result.review}
        </button>}
        {review && <button type="button" onClick={() => mark(rows, false)}>{result.clearSelection}</button>}
      </div>
      {!historical && !review && hidden > 0 && <p className="warning-text">{result.hidden(hidden)}</p>}
      {!historical && plan && checked.size > 0 && <div className="batch-key-tools">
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
            const reason = historical ? undefined : plan?.rejected.get(ordinal);
            const status = !historical && changes?.status[ordinal];
            return <tr key={ordinal} data-active={position === detail}>
              <td>{historical ? <>{pairName(report)}{changes?.checked.has(ordinal) && <div>{text.previouslyChecked}</div>}</> :
                <label><input type="checkbox" aria-label={text.choose(ordinal + 1)} checked={checked.has(ordinal)}
                  onChange={event => mark([shown[i]], event.target.checked)}/>{pairName(report)}</label>}
                {(historical ? changes?.submitted : changes?.outstanding)?.has(ordinal) && <div className="muted small">{text.submitted}</div>}
              </td>
              <td>{kinds[row.kind]}
                {status && <div className={status === 'unchanged' ? 'muted small' : 'batch-change-label'}>{text.views[status]}</div>}
                {reason && <div className="warning-text">{text.reason[reason]}</div>}</td>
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
        {before ? <>
          <strong>{pairName(inspected.report)}</strong>
          <div className="batch-change-values" key={inspected.ordinal}>
            <OriginalValues title={text.previousValues} item={before} display={display}/>
            <OriginalValues title={text.currentValues} item={inspected} display={display}/>
          </div>
        </> : <OriginalValues key={inspected.ordinal} item={inspected} display={display}/>}
      </div>}
      {save.status && <p role="status">{save.status}</p>}
      <ErrorBox message={save.error}/>
    </div>
    {error && <ErrorBox message={error}/>}
    <footer className="modal-footer sqlite-data-sync-preview-choice">
      {progress ? <><span role="status">{progress}</span><button onClick={stop}>{batch.cancel}</button></> :
        sync?.pending ? <><span role="status">{sync.prepare}</span><button onClick={sync.cancel}>{batch.cancel}</button></> :
        historical ? <><button onClick={() => showView('all', true)}>{text.views.all}</button>
          <span className="grow"/><button disabled={save.pending} onClick={back}>{text.back}</button></> : <>
        <button disabled={disabled} onClick={() => void save.save(document)}>{text.exportAll}</button>
        {!review && <button disabled={disabled || pendingValue || !matched.length} onClick={() => {
          // 既有报告格式没有跨快照筛选条件。分组结果按实际行选摘，不能声称包含本次全部匹配项。
          const groups = view === 'all' ? matches : matches.map(group => ({ ...group, scope: { mode: 'selected' as const } }));
          void save.save(extractBatchDifferences(index, groups));
        }}>{view === 'all' ? text.exportMatches : text.exportGroup}</button>}
        <button className={sync ? undefined : 'primary'} disabled={disabled || !checked.size || !review && hidden > 0}
          onClick={() => void save.save(extractBatchDifferences(index, selected))}>{text.exportSelected}</button>
        {sync && <button className="primary" disabled={disabled || !plan?.valid || !review && hidden > 0}
          onClick={() => sync.preview(checked)}>{text.preview}</button>}
        <span className="grow"/><button disabled={save.pending} onClick={back}>{text.back}</button>
      </>}
    </footer>
  </Modal>;
}
