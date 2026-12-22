import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { StructureCompareBatchReport } from '../../shared/structureCompareReport';
import { compareAfterSync, type RecheckState } from '../structureAfterSync';
import { structureBrowserZh as common, structureRecheckZh as text } from '../locales/structureReportBrowser.zh-CN';
import { categoryName, Definitions, itemName, ObjectScope, pairName } from './StructureReportBrowser';
import { Field, Modal } from './ui';

type Capture = () => StructureCompareBatchReport;
type History = { scope: string; receipt: string; before?: StructureCompareBatchReport; after?: StructureCompareBatchReport; error?: string };
const states = Object.keys(text.states) as RecheckState[];
const pageSize = 25;

/** 复查只有两份只读投影。同步勾选和可执行计划始终由原比较窗口管理。 */
function StructureRecheck({ before, after, receipt, close }: {
  before: StructureCompareBatchReport; after: StructureCompareBatchReport; receipt: string; close(): void;
}) {
  const report = useMemo(() => compareAfterSync(before, after), [before, after]);
  const [filter, setFilter] = useState(''), [search, setSearch] = useState('');
  const [page, setPage] = useState(0), [opened, setOpened] = useState<number>();
  const input = useRef<HTMLInputElement>(null), list = useRef<HTMLDivElement>(null), panel = useRef<HTMLDivElement>(null);
  const rows = useMemo(() => {
    const query = search.trim().toLowerCase();
    return report.rows.filter(({ state, item }) => (!filter || state === filter) && (!query ||
      [item.report.source.table, item.report.target.table, itemName(item), categoryName(item.row.category)]
        .some(value => value.toLowerCase().includes(query))));
  }, [report, search, filter]);
  const pages = Math.ceil(rows.length / pageSize), start = page * pageSize;
  const inspected = opened === undefined ? undefined : rows[opened];
  useLayoutEffect(() => { if (list.current) list.current.scrollTop = 0; }, [page, filter, search]);
  useLayoutEffect(() => { if (inspected) panel.current?.scrollIntoView?.({ block: 'nearest' }); }, [inspected]);
  function navigate(next = 0) { setPage(next); setOpened(undefined); }
  return <Modal title={text.title} onClose={close} initialFocus={input} wide>
    <div className="modal-content structure-browser">
      <div className="structure-browse-tools">
        <strong>{states.map(state => text.states[state] + ' ' + report.counts[state]).join('　·　')}</strong>
      </div>
      <p className="muted">{text.hint}</p>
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
      <div className="structure-browse-filters">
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
      </div>
      <div className="structure-browse-list" ref={list}>
        {!rows.length ? <p>{text.empty}</p> : <table aria-label={text.rows}>
          <thead><tr><th>{common.object}</th><th>{common.category}</th><th>{common.item}</th><th>{text.filter}</th><th/></tr></thead>
          <tbody>{rows.slice(start, start + pageSize).map(({ state, item }, i) => {
            const position = start + i;
            return <tr key={position} data-open={position === opened}>
              <td>{pairName(item.report)}</td><td>{categoryName(item.row.category)}</td><td>{itemName(item)}</td>
              <td className={state === 'uncertain' ? 'warning-text' : undefined}>{text.states[state]}</td>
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
      </div>}
    </div>
    <footer className="modal-footer"><button onClick={close}>{common.back}</button></footer>
  </Modal>;
}

/** 仅保留本窗口最近一次同步的比较基准。历史报告生成失败不能改变已经收到的写入回执。 */
export function useStructureRecheck(scope: string) {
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
    after={current.after} receipt={current.receipt} close={() => setOpen(false)}/>;
  return { controls, dialog, clear, remember, start, finish };
}
