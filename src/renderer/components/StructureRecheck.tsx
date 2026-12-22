import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { StructureCompareBatchReport } from '../../shared/structureCompareReport';
import { compareAfterSync, currentRecheckDocument, selectableRecheckRows, type RecheckState } from '../structureAfterSync';
import { extractStructureRows, type StructureDetail } from '../structureReportBrowser';
import { structureBrowserZh as common, structureRecheckZh as text } from '../locales/structureReportBrowser.zh-CN';
import { categoryName, Definitions, itemName, pairName } from './StructureReportDefinitions';
import { ObjectScope, sameStructureScope, SyncReview,
  type useStructureBrowser } from './StructureReportBrowser';
import { useStructureReportSave } from './StructureCompareReportExport';
import { ErrorBox, Field, Modal } from './ui';

type Capture = () => StructureCompareBatchReport;
type Browser = Pick<ReturnType<typeof useStructureBrowser>, 'scope' | 'bind'>;
type History = { scope: string; receipt: string; before?: StructureCompareBatchReport; after?: StructureCompareBatchReport; error?: string };
const states = Object.keys(text.states) as RecheckState[];
const pageSize = 25;

/** 只在打开时绑定当前窗口的最新比较。旧报告仅用于对照，关闭后不保存同步键或勾选。 */
function StructureRecheck({ before, after, receipt, browser, capture, close }: {
  before: StructureCompareBatchReport; after: StructureCompareBatchReport; receipt: string; browser: Browser; capture: Capture; close(): void;
}) {
  const [binding, setBinding] = useState(() => {
    const document = currentRecheckDocument(after, capture);
    if (document) return { document, sync: browser.bind(document), scope: browser.scope };
  });
  const sync = binding && sameStructureScope(binding.scope, browser.scope) ? binding.sync : undefined;
  const current = binding?.document ?? after;
  const report = useMemo(() => compareAfterSync(before, current), [before, current]);
  const save = useStructureReportSave();
  const [checked, setChecked] = useState<ReadonlySet<number>>(new Set());
  const [review, setReview] = useState(false);
  const [filter, setFilter] = useState(''), [search, setSearch] = useState('');
  const [page, setPage] = useState(0), [opened, setOpened] = useState<number>();
  useLayoutEffect(() => {
    if (binding && !sync) {
      setBinding(undefined); setReview(false); setChecked(new Set()); setPage(0); setOpened(undefined);
    }
  }, [binding, sync]);
  const input = useRef<HTMLInputElement>(null), list = useRef<HTMLDivElement>(null), panel = useRef<HTMLDivElement>(null);
  const matches = useMemo(() => {
    const query = search.trim().toLowerCase();
    return report.rows.filter(({ state, item }) => (!filter || state === filter) && (!query ||
      [item.report.source.table, item.report.target.table, itemName(item), categoryName(item.row.category)]
        .some(value => value.toLowerCase().includes(query))));
  }, [report, search, filter]);
  const selectable = useMemo(() => selectableRecheckRows(report.rows), [report]);
  const eligible = useMemo(() => new Set(selectable.map(row => row.after)), [selectable]);
  const selected = useMemo(() => selectable.filter(row => checked.has(row.after.ordinal)), [selectable, checked]);
  const items = useMemo(() => selected.map(row => row.after), [selected]);
  const candidates = useMemo(() => matches.flatMap(row => row.after && eligible.has(row.after) ? [row.after] : []), [matches, eligible]);
  const hidden = checked.size - candidates.reduce((count, item) => count + Number(checked.has(item.ordinal)), 0);
  const rows = review ? selected : matches;
  const pages = Math.max(1, Math.ceil(rows.length / pageSize)), start = page * pageSize;
  const shown = rows.slice(start, start + pageSize);
  const pageItems = shown.flatMap(row => row.after && eligible.has(row.after) ? [row.after] : []);
  const inspected = opened === undefined ? undefined : rows[opened];
  useLayoutEffect(() => { if (list.current) list.current.scrollTop = 0; }, [page, filter, search, review]);
  useLayoutEffect(() => { if (inspected) panel.current?.scrollIntoView?.({ block: 'nearest' }); }, [inspected]);
  function navigate(next = 0) { setPage(next); setOpened(undefined); save.clear(); }
  function mark(changes: StructureDetail[], include: boolean) {
    if (!sync || save.active.current) return;
    const next = new Set(checked);
    for (const item of changes) {
      if (include) next.add(item.ordinal); else next.delete(item.ordinal);
    }
    setChecked(next); save.clear();
    if (review) {
      if (!next.size) setReview(false);
      navigate(Math.min(page, Math.max(0, Math.ceil(next.size / pageSize) - 1)));
    }
  }
  function adjust(include: boolean, allowRemoval: boolean) {
    if (!sync || !review || save.active.current) return;
    save.clear();
    const issue = sync.change(items, include, allowRemoval);
    if (issue) save.setError(issue); else close();
  }
  function back() { if (!save.active.current) close(); }
  return <Modal title={text.title} onClose={back} initialFocus={input} wide>
    <div className="modal-content structure-browser" inert={save.saving}>
      <div className="structure-browse-tools">
        <strong>{states.map(state => text.states[state] + ' ' + report.counts[state]).join('　·　')}</strong>
      </div>
      {sync ? <p className="muted">{text.hint}</p> : <p className="warning-text">{text.stale}</p>}
      <details>
        <summary className={report.incomplete ? 'warning-text' : undefined}>{text.scope}
          {!!report.incomplete && ' · ' + text.incomplete(report.incomplete)}</summary>
        <p>{receipt}</p>
        <div className="structure-definition-sides">{(['before', 'after'] as const).map(side => <section key={side}>
          <strong>{text[side]}</strong>
          <ol>{report[side].map(pair => <ObjectScope key={pair.pair} pair={pair}/>)}</ol>
        </section>)}</div>
      </details>
      {!!report.counts.uncertain && <small className="warning-text">{text.uncertain}</small>}
      {!review && <div className="structure-browse-filters">
        <Field label={common.search}><input type="search" aria-label={common.search} ref={input}
          value={search} onChange={event => { setSearch(event.target.value); navigate(); }}/></Field>
        <Field label={text.filter}><select aria-label={text.filter} value={filter}
          onChange={event => { setFilter(event.target.value); navigate(); }}>
          <option value="">{text.all}</option>
          {states.map(state => <option key={state} value={state}>{text.states[state]}（{report.counts[state]}）</option>)}
        </select></Field>
        <div className="structure-browse-tools">
          <span>{text.matches(rows.length)}</span>
          <button onClick={() => { setFilter(''); setSearch(''); navigate(); }}>{common.reset}</button>
        </div>
      </div>}
      {sync && !!selectable.length && <div className="structure-browse-tools">
        <span role="status">{review ? common.review + '（' + items.length + '）' : text.selection(candidates.length, checked.size)}</span>
        {!review && <>
          <button disabled={pageItems.every(item => checked.has(item.ordinal))} onClick={() => mark(pageItems, true)}>{common.selectPage}</button>
          <button disabled={checked.size - hidden === candidates.length} onClick={() => mark(candidates, true)}>{common.selectAll}</button>
          <button disabled={hidden === checked.size} onClick={() => mark(candidates, false)}>{common.remove}</button>
        </>}
        <button disabled={!checked.size} onClick={() => { setReview(!review); navigate(); }}>{review ? common.return : common.review}</button>
        {review && <button onClick={() => mark(items, false)}>{common.clear}</button>}
      </div>}
      {sync && !review && hidden > 0 && <p className="warning-text">{text.hidden(hidden)}</p>}
      {sync && review && <SyncReview items={items} sync={sync} exclude={rows => mark(rows, false)} change={adjust}/>}
      <div className="structure-browse-list" ref={list}>
        {!rows.length ? <p>{text.empty}</p> : <table aria-label={text.rows}>
          <thead><tr><th>{common.object}</th><th>{common.category}</th><th>{common.item}</th><th>{text.filter}</th>
            <th>{text.current}</th><th>{common.sync}</th><th/></tr></thead>
          <tbody>{shown.map(({ state, item, after }, i) => {
            const position = start + i;
            const choice = sync && after && eligible.has(after) ? sync.state(after) : undefined;
            return <tr key={position} data-open={position === opened}>
              <td>{choice && after ? <label>
                <input type="checkbox" aria-label={text.select(after.ordinal + 1)} checked={checked.has(after.ordinal)}
                  onChange={event => mark([after], event.target.checked)}/>{pairName(item.report)}
              </label> : pairName(item.report)}</td><td>{categoryName(item.row.category)}</td><td>{itemName(item)}</td>
              <td className={state === 'uncertain' ? 'warning-text' : undefined}>{text.states[state]}</td>
              <td>{after ? common.statuses[after.row.status] : '—'}</td>
              <td data-sync={choice} title={choice && after ? sync?.reason(after) : undefined}>{choice ? common.syncStates[choice] : '—'}</td>
              <td><button aria-expanded={position === opened} onClick={() => setOpened(position === opened ? undefined : position)}>
                {position === opened ? common.closeRow : text.inspect}
              </button></td>
            </tr>;
          })}</tbody>
        </table>}
      </div>
      {pages > 1 && <div className="structure-browse-tools">
        <button disabled={!page} onClick={() => navigate(page - 1)}>{common.previousPage}</button>
        <small>{common.page(page + 1, pages)}</small>
        <button disabled={page + 1 === pages} onClick={() => navigate(page + 1)}>{common.nextPage}</button>
      </div>}
      {inspected && <div className="structure-browse-panel" ref={panel}>
        {(!inspected.before || !inspected.after) && <small>{text.detail}</small>}
        {(['before', 'after'] as const).map(side => {
          const item = inspected[side];
          return item && <section key={side}>
            <p>{text[side]} · {common.statuses[item.row.status]}</p>
            <Definitions item={item}/>
          </section>;
        })}
        {sync && inspected.after && eligible.has(inspected.after) && sync.reason(inspected.after) &&
          <p className="warning-text">{sync.reason(inspected.after)}</p>}
      </div>}
    </div>
    {save.status && <p className="structure-browse-saved" role="status">{save.status}</p>}
    <ErrorBox message={save.error}/>
    <footer className="modal-footer structure-browse-actions">
      {sync && <button disabled={save.saving || !items.length || !review && !!hidden}
        onClick={() => void save.save(() => extractStructureRows(report.current, items, 'selected'))}>{text.export}</button>}
      <span className="grow"/><button disabled={save.saving} onClick={back}>{common.back}</button>
    </footer>
  </Modal>;
}

/** 仅保留本窗口最近一次同步的比较基准。历史报告生成失败不能改变已经收到的写入回执。 */
export function useStructureRecheck(scope: string, browser: Browser, capture: Capture) {
  const [history, setHistory] = useState<History>();
  const [open, setOpen] = useState(false);
  const current = history?.scope === scope ? history : undefined;
  useLayoutEffect(() => {
    if (history && !current) { setHistory(undefined); setOpen(false); }
  }, [history, current]);
  function clear() { setHistory(undefined); setOpen(false); }
  function remember(capture: Capture, receipt: string) {
    try {
      const before = capture();
      if (before.comparisons.some(entry => entry.status === 'compared')) setHistory({ scope, before, receipt });
    } catch { setHistory({ scope, receipt, error: text.unavailable }); }
  }
  function start() {
    if (current?.before) setHistory({ scope, before: current.before, receipt: current.receipt });
    setOpen(false);
  }
  function finish(capture: Capture, inspect: boolean) {
    if (!current?.before) return;
    try {
      setHistory({ scope, before: current.before, receipt: current.receipt, after: capture() });
      setOpen(inspect);
    } catch { setHistory({ scope, before: current.before, receipt: current.receipt, error: text.failed }); }
  }
  function controls(disabled: boolean, compare: () => void) {
    return current && <>
      {current.before && <button disabled={disabled} onClick={compare}>{text.run}</button>}
      {current.after && <button disabled={disabled} onClick={() => setOpen(true)}>{text.open}</button>}
      {current.error && <span className="warning-text">{current.error}</span>}
    </>;
  }
  const dialog = open && current?.before && current.after && <StructureRecheck before={current.before}
    after={current.after} receipt={current.receipt} browser={browser} capture={capture} close={() => setOpen(false)}/>;
  return { controls, dialog, clear, remember, start, finish };
}
