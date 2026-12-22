import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { structureCompareReportZh as files, type SavedStructureFile, type StructureCompareBatchReport } from '../../shared/structureCompareReport';
import { extractStructureRows, filterStructureRows, indexStructureReport, initialStructureFilter,
  needsReview, type StructureDetail, type StructureFilter } from '../structureReportBrowser';
import { structureBrowserZh as text, structureFileZh } from '../locales/structureReportBrowser.zh-CN';
import { errorMessage, invoke } from '../lib';
import { reviewStructureFile } from '../structureFileReview';
import type { StructureSync } from '../structureReportSelection';
import { useStructureReportSave } from './StructureCompareReportExport';
import { ErrorBox, Field, Modal } from './ui';
import { categoryName, Definitions, itemName, pairName } from './StructureReportDefinitions';
import { fileMode, StructureFileReview, type FileReview } from './StructureFileReview';
import '../structureReportBrowser.css';

const pageSize = 25;
type ObjectPair = ReturnType<typeof indexStructureReport>['objects'][number];

export function ObjectScope({ pair: { entry, source, target, view } }: { pair: ObjectPair }) {
  const report = entry.status === 'compared' ? entry.report : undefined;
  return <li>
    <strong>{view ? text.view : text.table} · {pairName({ source, target })}</strong>　{entry.status === 'compared'
      ? text.count(entry.report.differences.length) : entry.status === 'summary'
        ? text[entry.reason] + ' · ' + text.count(entry.counts.added + entry.counts.changed + entry.counts.removed + entry.counts.unknown)
        : text[entry.status]}
    {report?.tableDefinitionTextDiffers && <span> · {text.rawChanged}</span>}
    {report?.partitionPolicyScope && <span> · {text.partition}</span>}
    {report?.coverage?.comparable === false && <span className="warning-text"> · {text.incomplete}</span>}
    {!!report?.coverage?.ignoredFragments.length && <span> · {text.ignored(report.coverage.ignoredFragments.length)}</span>}
    {report?.columnOrder && <details><summary>{text.order}</summary>
      <pre>{source.table}　{report.columnOrder.source.join(' → ')}</pre>
      <pre>{target.table}　{report.columnOrder.target.join(' → ')}</pre>
    </details>}
  </li>;
}

/** 删除确认只对当前核对清单有效。离开核对或取消任何一项后，都必须重新确认。 */
export function SyncReview({ items, sync, exclude, change }: {
  items: StructureDetail[]; sync: StructureSync; exclude(rows: StructureDetail[]): void;
  change(include: boolean, allowRemoval: boolean): void;
}) {
  const [approved, setApproved] = useState<StructureDetail[]>();
  const summary = useMemo(() => {
    const blocked: StructureDetail[] = [], pairs = new Set<number>();
    let picked = 0, removals = 0;
    for (const item of items) {
      pairs.add(item.pair);
      const state = sync.state(item);
      if (state === 'blocked') blocked.push(item);
      if (state === 'selected') picked++;
      if (state === 'removal') removals++;
    }
    return { blocked, pairs: pairs.size, picked, removals, added: items.length - picked - blocked.length };
  }, [items, sync]);
  const { blocked, pairs, added, picked, removals } = summary;
  return <section className="structure-browse-sync" aria-label={text.sync}>
    <div className="structure-browse-tools">
      <strong>{text.syncSummary(pairs, added, picked)}</strong>
      <button disabled={!!blocked.length || !added || (!!removals && approved !== items)}
        onClick={() => change(true, approved === items)}>{text.addSync}</button>
      <button disabled={!!blocked.length || !picked} onClick={() => change(false, false)}>{text.removeSync}</button>
    </div>
    {blocked.length ? <div className="structure-browse-tools">
      <span className="warning-text">{text.blockedSync(blocked.length)}</span>
      <button onClick={() => exclude(blocked)}>{text.uncheckBlocked}</button>
    </div> : removals > 0 && <label className="warning-text">
      <input type="checkbox" checked={approved === items} onChange={event => setApproved(event.target.checked ? items : undefined)}/>
      {text.removalConfirm(removals)}
    </label>}
    <small>{text.syncHint}</small>
  </section>;
}

/** 原窗口提供本次比较的勾选能力。过期后仍可只读浏览和导出打开时的报告。 */
function StructureReportBrowser({ document, sync, close, initialFile }: {
  document: StructureCompareBatchReport; sync?: StructureSync; close(): void; initialFile?: SavedStructureFile;
}) {
  const index = useMemo(() => indexStructureReport(document), [document]);
  const save = useStructureReportSave();
  const [loading, setLoading] = useState(false);
  function reviewFile(opened: SavedStructureFile): FileReview {
    return { name: opened.name, mode: fileMode(opened), ...reviewStructureFile(opened.report, index) };
  }
  const [file, setFile] = useState(() => initialFile && reviewFile(initialFile));
  const busy = loading || save.saving;
  const [filter, setFilter] = useState(initialStructureFilter);
  const [syncState, setSyncState] = useState('');
  const [checked, setChecked] = useState<ReadonlySet<number>>(new Set());
  const [review, setReview] = useState(false);
  const [current, setCurrent] = useState(0), [destination, setDestination] = useState('');
  const [opened, setOpened] = useState<number>();
  const search = useRef<HTMLInputElement>(null), list = useRef<HTMLDivElement>(null), detail = useRef<HTMLDivElement>(null);
  const matches = useMemo(() => {
    const rows = filterStructureRows(index.rows, filter);
    return syncState ? rows.filter(row => sync?.state(row) === syncState) : rows;
  }, [index, filter, sync, syncState]);
  const selected = useMemo(() => checked.size ? index.rows.filter(item => checked.has(item.ordinal)) : [], [index, checked]);
  const hidden = useMemo(() => checked.size - matches.reduce((count, item) => count + Number(checked.has(item.ordinal)), 0), [matches, checked]);
  const rows = review ? selected : matches;
  const pages = Math.max(1, Math.ceil(rows.length / pageSize)), page = Math.min(current, pages - 1);
  const shown = rows.slice(page * pageSize, (page + 1) * pageSize);
  const inspected = opened === undefined ? undefined : rows[opened];
  const incomplete = index.objects.length - index.detailPairs;
  useLayoutEffect(() => { if (list.current) list.current.scrollTop = 0; }, [page, filter, syncState, review]);
  useLayoutEffect(() => { if (inspected) detail.current?.scrollIntoView?.({ block: 'nearest' }); }, [inspected]);
  function navigate(next = 0, focus?: number) {
    setCurrent(next); setOpened(focus); setDestination('');
  }
  function change(patch: Partial<StructureFilter>) {
    setFilter({ ...filter, ...patch }); navigate(); save.clear();
  }
  function mark(items: StructureDetail[], include: boolean) {
    const next = new Set(checked);
    for (const { ordinal } of items) {
      if (include) next.add(ordinal); else next.delete(ordinal);
    }
    setChecked(next); save.clear();
    if (review) {
      setOpened(undefined);
      if (!next.size) { setReview(false); navigate(); }
    }
  }
  function inspect(position: number) {
    if (position >= 0 && position < rows.length) navigate(Math.floor(position / pageSize), position);
  }
  function back() { if (!save.active.current) close(); }
  async function openFile() {
    if (save.active.current || !sync || review) return;
    save.active.current = true; setLoading(true); save.clear();
    try {
      const opened = await invoke('structureCompare.report.open', {});
      if (opened) setFile(reviewFile(opened));
    } catch (reason) { save.setError(errorMessage(reason)); }
    finally { save.active.current = false; setLoading(false); }
  }
  function adjustSync(include: boolean, allowRemoval: boolean) {
    if (!sync || !review || save.active.current) return;
    save.clear();
    const issue = sync.change(selected, include, allowRemoval);
    if (issue) save.setError(issue); else close();
  }
  return <Modal wide title={text.title} onClose={back} initialFocus={search} subdialog={file &&
    <StructureFileReview file={file} scope={index.objects[0]} checked={checked} sync={sync} close={() => setFile(undefined)} accept={items => {
      if (!sync || save.active.current || items.some(item => index.rows[item.ordinal] !== item)) return;
      mark(items, true); navigate(); setFile(undefined); setReview(true);
    }}/>}>
    <div className="modal-content structure-browser" inert={busy}>
      <div className="structure-browse-tools">
        <strong>{text.summary(index.objects.length, index.detailPairs, index.rows.length)}</strong>
        {sync ? <small className="muted">{text.hint}</small> : <span className="warning-text">{text.staleSelection}</span>}
      </div>
      <details>
        <summary className={incomplete ? 'warning-text' : undefined}>{text.coverage}{incomplete > 0 && ' · ' + text.limited(incomplete)}</summary>
        <ol>{index.objects.map(pair => <ObjectScope key={pair.pair} pair={pair}/>)}</ol>
      </details>
      {!review && <div className="structure-browse-filters">
        <Field label={text.object}><select aria-label={text.object} value={filter.pair} onChange={event => change({ pair: event.target.value })}>
          <option value="">{text.allObjects}</option>
          {index.objects.map(pair => <option key={pair.pair} value={pair.pair} disabled={pair.entry.status !== 'compared'}>
            {pair.pair}. {pairName(pair)}{pair.entry.status === 'compared' && '（' + pair.entry.report.differences.length + '）'}
          </option>)}
        </select></Field>
        <Field label={text.category}><select aria-label={text.category} value={filter.category} onChange={event => change({ category: event.target.value })}>
          <option value="">{text.allCategories}</option>
          {index.categories.map(key => <option key={key} value={key}>{categoryName(key)}</option>)}
        </select></Field>
        <Field label={text.status}><select aria-label={text.status} value={filter.status} onChange={event => change({ status: event.target.value as StructureFilter['status'] })}>
          <option value="">{text.allStatuses}</option>
          {Object.entries(text.statuses).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select></Field>
        <Field label={text.search}><input type="search" aria-label={text.search} ref={search} value={filter.name} maxLength={1024}
          onChange={event => change({ name: event.target.value })}/></Field>
        <Field label={text.side}><select aria-label={text.side} value={filter.side} onChange={event => change({ side: event.target.value as StructureFilter['side'] })}>
          {Object.entries(text.sides).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select></Field>
        <Field label={text.definition}><input type="search" aria-label={text.definition} value={filter.definition} maxLength={2048}
          onChange={event => change({ definition: event.target.value })}/></Field>
      </div>}
      <div className="structure-browse-tools">
        <span role="status">{review ? text.review + '（' + checked.size + '）' : text.match(matches.length, checked.size)}</span>
        {!review && <>
          <select aria-label={text.sync} value={syncState} onChange={event => { setSyncState(event.target.value); navigate(); save.clear(); }}>
            <option value="">{text.allSync}</option>
            {Object.entries(text.syncStates).map(([key, label]) => <option disabled={!sync} key={key} value={key}>{label}</option>)}
          </select>
          <button disabled={shown.every(item => checked.has(item.ordinal))} onClick={() => mark(shown, true)}>{text.selectPage}</button>
          <button disabled={matches.length === checked.size - hidden} onClick={() => mark(matches, true)}>{text.selectAll}</button>
          <button disabled={checked.size === hidden} onClick={() => mark(matches, false)}>{text.remove}</button>
          <button onClick={() => { setSyncState(''); change(initialStructureFilter); }}>{text.reset}</button>
        </>}
        <button disabled={!checked.size} onClick={() => { setReview(!review); navigate(); save.clear(); }}>{review ? text.return : text.review}</button>
        {review && <button onClick={() => mark(selected, false)}>{text.clear}</button>}
      </div>
      {review && sync && <SyncReview items={selected} sync={sync} exclude={rows => mark(rows, false)} change={adjustSync}/>}
      {!review && hidden > 0 && <p className="warning-text">{text.hidden(hidden)}</p>}
      <div className="structure-browse-list" ref={list}>
        {!shown.length ? <p>{text.noRows}</p> : <table aria-label={text.rows}>
          <thead><tr><th>{text.object}</th><th>{text.category}</th><th>{text.item}</th><th>{text.status}</th><th>{text.sync}</th><th>{text.inspect}</th></tr></thead>
          <tbody>{shown.map((item, i) => {
            const position = page * pageSize + i;
            return <tr key={item.ordinal} data-open={position === opened}>
              <td><label><input type="checkbox" aria-label={text.select(item.ordinal + 1)} checked={checked.has(item.ordinal)}
                onChange={event => mark([item], event.target.checked)}/>{pairName(item.report)}</label></td>
              <td>{categoryName(item.row.category)}</td>
              <td>{itemName(item)}</td><td>{text.statuses[item.row.status]}
                {needsReview(item) && <div className="warning-text">{text.statuses.attention}</div>}</td>
              <td title={sync?.reason(item)} data-sync={sync?.state(item)}>{sync ? text.syncStates[sync.state(item)] : '—'}</td>
              <td><button aria-expanded={position === opened} aria-label={text.openRow(item.ordinal + 1)}
                onClick={() => position === opened ? setOpened(undefined) : inspect(position)}>{text.inspect}</button></td>
            </tr>;
          })}</tbody>
        </table>}
      </div>
      {pages > 1 && <div className="structure-browse-tools">
        <button disabled={!page} onClick={() => navigate(page - 1)}>{text.previousPage}</button>
        <small>{text.page(page + 1, pages)}</small>
        <button disabled={page + 1 === pages} onClick={() => navigate(page + 1)}>{text.nextPage}</button>
        <form onSubmit={event => {
          event.preventDefault();
          const to = Number(destination);
          if (Number.isInteger(to) && to >= 1 && to <= pages) navigate(to - 1);
        }}>
          <input type="number" aria-label={text.jump} min={1} max={pages} required value={destination} onChange={event => setDestination(event.target.value)}/>
          <button type="submit" disabled={!destination}>{text.go}</button>
        </form>
      </div>}
      {inspected && opened !== undefined && <div className="structure-browse-panel" ref={detail}>
        <div className="structure-browse-tools"><span>{text.location(opened + 1, rows.length)}</span>
          <button disabled={!opened} onClick={() => inspect(opened - 1)}>{text.previous}</button>
          <button disabled={opened + 1 === rows.length} onClick={() => inspect(opened + 1)}>{text.next}</button>
          <button onClick={() => setOpened(undefined)}>{text.closeRow}</button>
        </div>
        <Definitions item={inspected}/>
        {sync?.reason(inspected) && <p className="warning-text">{sync.reason(inspected)}</p>}
      </div>}
    </div>
    {save.status && <p className="structure-browse-saved" role="status">{save.status}</p>}
    <ErrorBox message={save.error}/>
    <footer className="modal-footer structure-browse-actions">
      {!review && <button disabled={busy || !sync} onClick={openFile}>{loading ? structureFileZh.loading : files.open}</button>}
      <button disabled={busy} onClick={() => void save.save(() => document)}>{files.batchSave}</button>
      {!review && <button disabled={busy || !matches.length}
        onClick={() => void save.save(() => extractStructureRows(index, matches, 'filtered'))}>{text.exportMatches}</button>}
      <button className="primary" disabled={busy || !selected.length || (!review && hidden > 0)}
        onClick={() => void save.save(() => extractStructureRows(index, selected, 'selected'))}>{text.exportChecked}</button>
      <span className="grow"/><button disabled={busy} onClick={back}>{text.back}</button>
    </footer>
  </Modal>;
}

export function sameStructureScope(previous: readonly unknown[], current: readonly unknown[]) {
  return previous.length === current.length && previous.every((value, i) => Object.is(value, current[i]));
}

/** 绑定打开时的表对、原始比较及同步清单。目录刷新或连接版本变化时不能将旧勾选套到新报告上。 */
export function useStructureBrowser(scope: readonly unknown[], bind: (report: StructureCompareBatchReport) => StructureSync) {
  const [session, setSession] = useState<{
    report: StructureCompareBatchReport; scope: readonly unknown[]; sync: StructureSync; file?: SavedStructureFile;
  }>();
  const trigger = useRef<HTMLButtonElement | null>(null);
  useLayoutEffect(() => {
    if (!session && trigger.current) {
      trigger.current.focus({ preventScroll: true });
      trigger.current = null;
    }
  }, [session]);
  function browse(snapshot: StructureCompareBatchReport, opener: HTMLButtonElement, file?: SavedStructureFile) {
    const sync = bind(snapshot);
    trigger.current = opener;
    setSession({ report: snapshot, scope, sync, file });
  }
  const current = session && sameStructureScope(session.scope, scope);
  return { browse, scope, bind, dialog: session && <StructureReportBrowser document={session.report} sync={current ? session.sync : undefined}
    initialFile={session.file} close={() => setSession(undefined)}/> };
}
