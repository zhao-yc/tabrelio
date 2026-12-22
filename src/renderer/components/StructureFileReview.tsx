import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { structureCompareBatchReportFormat, type SavedStructureFile } from '../../shared/structureCompareReport';
import { structureBrowserZh as common, structureFileZh as text, structureRecheckZh as review } from '../locales/structureReportBrowser.zh-CN';
import type { reviewStructureFile, StructureFileRow } from '../structureFileReview';
import type { StructureDetail, StructureDisplay } from '../structureReportBrowser';
import type { StructureSync } from '../structureReportSelection';
import { categoryName, Definitions, itemName, pairName } from './StructureReportDefinitions';
import { Modal } from './ui';

const pageSize = 25;
export type FileReview = ReturnType<typeof reviewStructureFile> & { name: string; mode: keyof typeof text.modes };
export const fileMode = (file: SavedStructureFile) => file.report.format === structureCompareBatchReportFormat ? 'batch' : file.report.mode;

/** 文件行没有同步能力。补选只取本次明细引用，并保留原窗口已有的跨页勾选。 */
export function StructureFileReview({ file, scope, checked, sync, accept, close }: {
  file: FileReview; scope: StructureDisplay['report']; checked: ReadonlySet<number>; sync?: StructureSync; accept(items: StructureDetail[]): void; close(): void;
}) {
  const [filter, setFilter] = useState(''), [search, setSearch] = useState('');
  const [page, setPage] = useState(0), [opened, setOpened] = useState<StructureFileRow>();
  const [picked, setPicked] = useState<ReadonlySet<StructureDetail>>(new Set());
  const input = useRef<HTMLInputElement>(null), list = useRef<HTMLDivElement>(null), panel = useRef<HTMLDivElement>(null);
  const { available, counts } = useMemo(() => {
    const available = new Set<StructureDetail>();
    const counts = { remaining: 0, changed: 0, fresh: 0, gone: 0, uncertain: 0 };
    for (const { state, current } of file.rows) {
      counts[state]++;
      if (sync && state === 'remaining' && current && !checked.has(current.ordinal) && sync.state(current) !== 'blocked') available.add(current);
    }
    return { counts, available };
  }, [file, sync, checked]);
  const matches = useMemo(() => {
    const query = search.trim().toLowerCase();
    return file.rows.filter(({ state, item }) => (!filter || state === filter) && (!query ||
      [item.report.source.table, item.report.target.table, itemName(item), categoryName(item.row.category)]
        .some(value => value.toLowerCase().includes(query))));
  }, [file, search, filter]);
  const candidates = useMemo(() => matches.flatMap(row => row.current && available.has(row.current) ? [row.current] : []), [matches, available]);
  const hidden = picked.size - candidates.reduce((n, item) => n + Number(picked.has(item)), 0);
  const pages = Math.max(1, Math.ceil(matches.length / pageSize)), start = page * pageSize;
  useLayoutEffect(() => { if (list.current) list.current.scrollTop = 0; }, [filter, search, page]);
  useLayoutEffect(() => { if (opened) panel.current?.scrollIntoView?.({ block: 'nearest' }); }, [opened]);
  function navigate(n = 0) { setPage(n); setOpened(undefined); }
  function select(items: StructureDetail[], include: boolean) {
    const next = new Set(picked);
    for (const item of items) {
      if (include && available.has(item)) next.add(item); else next.delete(item);
    }
    setPicked(next);
  }
  const ready = !!sync && picked.size > 0 && !hidden && [...picked].every(item => available.has(item));
  return <Modal title={text.title} initialFocus={input} wide onClose={close}>
    <div className="modal-content structure-browser">
      <div className="structure-browse-tools structure-file-heading">
        <strong>{file.name} · {text.modes[file.mode]}</strong>
        <span>{text.route} · {scope.source.connection} / {scope.source.database} → {scope.target.connection} / {scope.target.database}</span>
        <strong>{text.total(file.rows.length, available.size)}</strong>
      </div>
      <p>{text.hint} {file.mode !== 'batch' && text.partial}</p>
      {!sync && <p role="alert">{common.staleSelection}</p>}
      {!!file.incomplete && <p className="warning-text">{review.incomplete(file.incomplete)}</p>}
      {!!counts.uncertain && <p className="warning-text">{text.uncertainty}</p>}
      <div className="structure-browse-tools structure-file-search">
        <input ref={input} type="search" aria-label={common.search} placeholder={common.search} value={search} maxLength={1024}
          onChange={event => { setSearch(event.target.value); navigate(); }}/>
        <select aria-label={review.filter} value={filter} onChange={event => { setFilter(event.target.value); navigate(); }}>
          <option value="">{review.all}（{file.rows.length}）</option>
          {Object.entries(counts).map(([state, n]) => <option key={state} value={state} disabled={!n}>
            {review.states[state as keyof typeof counts]}（{n}）
          </option>)}
        </select>
        <button disabled={candidates.every(item => picked.has(item))} onClick={() => select(candidates, true)}>{text.choose}</button>
        <button disabled={!picked.size} onClick={() => setPicked(new Set())}>{text.clear}</button>
      </div>
      <div className="structure-browse-list" ref={list}>
        {!matches.length ? <p>{file.rows.length ? common.noRows : text.missing}</p> : <table aria-label={text.rows}>
          <thead><tr><th>{common.object}</th><th>{common.category}</th><th>{common.item}</th><th>{review.filter}</th><th>{common.sync}</th><th>{review.inspect}</th></tr></thead>
          <tbody>{matches.slice(start, start + pageSize).map((row, i) => {
            const { current, item, state } = row, n = start + i + 1;
            const eligible = current && available.has(current);
            const marked = current && checked.has(current.ordinal);
            return <tr key={n} data-open={opened === row}>
              <td><label><input type="checkbox" aria-label={text.checked(n)} disabled={!eligible} checked={!!current && (marked || picked.has(current))}
                onChange={event => current && select([current], event.target.checked)}/>{pairName(item.report)}</label></td>
              <td>{categoryName(item.row.category)}</td><td>{itemName(item)}</td>
              <td>{review.states[state]}</td>
              <td data-sync={sync && current && sync.state(current)}>{marked ? text.already :
                current && sync && state === 'remaining' ? common.syncStates[sync.state(current)] : '—'}</td>
              <td><button aria-expanded={opened === row} aria-label={text.inspect(n)}
                onClick={() => setOpened(opened === row ? undefined : row)}>{review.inspect}</button></td>
            </tr>;
          })}</tbody>
        </table>}
      </div>
      {pages > 1 && <div className="structure-browse-tools">
        <span>{text.filtered(matches.length)}</span>
        <button disabled={!page} onClick={() => navigate(page - 1)}>{common.previousPage}</button>
        <span>{common.page(page + 1, pages)}</span>
        <button disabled={page + 1 === pages} onClick={() => navigate(page + 1)}>{common.nextPage}</button>
      </div>}
      {opened && <div ref={panel} className="structure-browse-panel structure-file-details">
        {opened.before && <><strong>{text.old} · {text.location(opened.before.pair, opened.before.position)}</strong><Definitions item={opened.before}/></>}
        {opened.current && <><strong>{text.current} · {text.location(opened.current.pair, opened.current.position)}</strong><Definitions item={opened.current}/>
          {sync?.reason(opened.current) && <p className="warning-text">{sync.reason(opened.current)}</p>}</>}
      </div>}
      {!!checked.size && <small>{text.preserve(checked.size)}</small>}
      {hidden > 0 && <p role="alert" className="warning-text">{text.hidden(hidden)}
        <button onClick={() => { setSearch(''); setFilter(''); navigate(); }}>{common.reset}</button></p>}
    </div>
    <footer className="modal-footer">
      <button onClick={close}>{text.back}</button>
      <button className="primary" disabled={!ready} onClick={() => { if (ready) accept([...picked]); }}>{text.picked(picked.size)}</button>
    </footer>
  </Modal>;
}
