import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { structureCompareReportZh as files, type StructureCompareBatchReport } from '../../shared/structureCompareReport';
import { extractStructureRows, filterStructureRows, indexStructureReport, initialStructureFilter,
  needsReview, structureDefinition, type StructureDetail, type StructureFilter } from '../structureReportBrowser';
import { structureBrowserZh as text } from '../locales/structureReportBrowser.zh-CN';
import { useStructureReportSave } from './StructureCompareReportExport';
import { ErrorBox, Field, Modal } from './ui';
import '../structureReportBrowser.css';

const pageSize = 25;
const lookup = (labels: Record<string, string>, key: string) => Object.hasOwn(labels, key) ? labels[key] : key;
const itemName = ({ row }: StructureDetail) => row.category === 'view' ? lookup(text.views, row.name) : row.name;
const pairName = ({ source, target }: { source: { table: string }; target: { table: string } }) => source.table + ' → ' + target.table;
type ObjectPair = ReturnType<typeof indexStructureReport>['objects'][number];

function ObjectScope({ pair: { entry, source, target, view } }: { pair: ObjectPair }) {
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

/** 两侧原文按纯文本展示。区分没有该侧、无定义值与空字符串，避免把 NULL 误判为删除操作。 */
function Definitions({ item }: { item: StructureDetail }) {
  const { report, row } = item;
  return <>
    <strong>{pairName(report)}　{lookup(text.categories, row.category)} · {itemName(item)}</strong>
    <div className="structure-definition-sides">
      {(['source', 'target'] as const).map(side => {
        const endpoint = report[side], value = structureDefinition(item, side);
        const context = row[side]?.triggerContext;
        return <section key={side} aria-label={text[side]}>
          <strong>{text[side]}</strong> · {endpoint.connection} / {endpoint.database} / {endpoint.table}
          <pre>{value === undefined ? text.absent : value === null ? 'NULL' : value || text.empty}</pre>
          {context && <details><summary>{text.trigger}</summary><pre>{JSON.stringify(context, null, 2)}</pre></details>}
        </section>;
      })}
    </div>
    {!!row.changedProperties?.length && <p>{text.changed} · {row.changedProperties.map(key => lookup(text.properties, key)).join('、')}</p>}
    {row.summary && <p>{row.summary}</p>}
    {row.blocked && <p className="warning-text">{row.blocked}</p>}
    {!!row.reasons?.length && <p className="warning-text">{row.reasons.join(' · ')}</p>}
    {report.coverage?.comparable === false && <p className="warning-text">{text.incomplete}</p>}
    {row.removal && <>
      {!!row.removal.required.length && <p>{text.required} · {row.removal.required.join('、')}</p>}
      {!!row.removal.implicit.length && <p>{text.implicit} · {row.removal.implicit.join('、')}</p>}
    </>}
    {row.foreignBinding && <p>{text.foreign} · {row.foreignBinding.source} → {row.foreignBinding.target}
      {row.foreignBinding.requiresPartition && ' · ' + text.partitionParent}</p>}
    {row.requiresTriggerParent && <p>{text.triggerParent}</p>}
    {!!row.partitionFields?.length && <p>{text.partitionFields} · {row.partitionFields.map(field => field.name).join('、')}</p>}
    {row.copyPartition && <p>{text.copyPartition}</p>}
  </>;
}

/** 三种结构工具共用只读报告，避免为浏览重新读取目录、切换表对或占用同步快照。 */
function StructureReportBrowser({ document, close }: { document: StructureCompareBatchReport; close(): void }) {
  const index = useMemo(() => indexStructureReport(document), [document]);
  const save = useStructureReportSave();
  const [filter, setFilter] = useState(initialStructureFilter);
  const [checked, setChecked] = useState<ReadonlySet<number>>(new Set());
  const [review, setReview] = useState(false);
  const [current, setCurrent] = useState(0), [destination, setDestination] = useState('');
  const [opened, setOpened] = useState<number>();
  const search = useRef<HTMLInputElement>(null), list = useRef<HTMLDivElement>(null), detail = useRef<HTMLDivElement>(null);
  const matches = useMemo(() => filterStructureRows(index.rows, filter), [index, filter]);
  const selected = useMemo(() => checked.size ? index.rows.filter(item => checked.has(item.ordinal)) : [], [index, checked]);
  const hidden = useMemo(() => checked.size - matches.reduce((count, item) => count + Number(checked.has(item.ordinal)), 0), [matches, checked]);
  const rows = review ? selected : matches;
  const pages = Math.max(1, Math.ceil(rows.length / pageSize)), page = Math.min(current, pages - 1);
  const shown = rows.slice(page * pageSize, (page + 1) * pageSize);
  const inspected = opened === undefined ? undefined : rows[opened];
  const incomplete = index.objects.length - index.detailPairs;
  useLayoutEffect(() => { if (list.current) list.current.scrollTop = 0; }, [page, filter, review]);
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
  return <Modal wide title={text.title} onClose={back} initialFocus={search}>
    <div className="modal-content structure-browser" inert={save.saving}>
      <div className="structure-browse-tools">
        <strong>{text.summary(index.objects.length, index.detailPairs, index.rows.length)}</strong>
        <small className="muted">{text.hint}</small>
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
          {index.categories.map(key => <option key={key} value={key}>{lookup(text.categories, key)}</option>)}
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
          <button disabled={shown.every(item => checked.has(item.ordinal))} onClick={() => mark(shown, true)}>{text.selectPage}</button>
          <button disabled={matches.length === checked.size - hidden} onClick={() => mark(matches, true)}>{text.selectAll}</button>
          <button disabled={checked.size === hidden} onClick={() => mark(matches, false)}>{text.remove}</button>
          <button onClick={() => change(initialStructureFilter)}>{text.reset}</button>
        </>}
        <button disabled={!checked.size} onClick={() => { setReview(!review); navigate(); save.clear(); }}>{review ? text.return : text.review}</button>
        {review && <button onClick={() => mark(selected, false)}>{text.clear}</button>}
      </div>
      {!review && hidden > 0 && <p className="warning-text">{text.hidden(hidden)}</p>}
      <div className="structure-browse-list" ref={list}>
        {!shown.length ? <p>{text.noRows}</p> : <table aria-label={text.rows}>
          <thead><tr><th>{text.object}</th><th>{text.category}</th><th>{text.item}</th><th>{text.status}</th><th>{text.inspect}</th></tr></thead>
          <tbody>{shown.map((item, i) => {
            const position = page * pageSize + i;
            return <tr key={item.ordinal} data-open={position === opened}>
              <td><label><input type="checkbox" aria-label={text.select(item.ordinal + 1)} checked={checked.has(item.ordinal)}
                onChange={event => mark([item], event.target.checked)}/>{pairName(item.report)}</label></td>
              <td>{lookup(text.categories, item.row.category)}</td>
              <td>{itemName(item)}</td><td>{text.statuses[item.row.status]}
                {needsReview(item) && <div className="warning-text">{text.statuses.attention}</div>}</td>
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
      </div>}
    </div>
    {save.status && <p className="structure-browse-saved" role="status">{save.status}</p>}
    <ErrorBox message={save.error}/>
    <footer className="modal-footer structure-browse-actions">
      <button disabled={save.saving} onClick={() => void save.save(() => document)}>{files.batchSave}</button>
      {!review && <button disabled={save.saving || !matches.length}
        onClick={() => void save.save(() => extractStructureRows(index, matches, 'filtered'))}>{text.exportMatches}</button>}
      <button className="primary" disabled={save.saving || !selected.length || (!review && hidden > 0)}
        onClick={() => void save.save(() => extractStructureRows(index, selected, 'selected'))}>{text.exportChecked}</button>
      <span className="grow"/><button disabled={save.saving} onClick={back}>{text.back}</button>
    </footer>
  </Modal>;
}

export function useStructureBrowser() {
  const [report, setReport] = useState<StructureCompareBatchReport>();
  const trigger = useRef<HTMLButtonElement | null>(null);
  useLayoutEffect(() => {
    if (!report && trigger.current) {
      trigger.current.focus({ preventScroll: true });
      trigger.current = null;
    }
  }, [report]);
  function browse(snapshot: StructureCompareBatchReport, opener: HTMLButtonElement) {
    trigger.current = opener;
    setReport(snapshot);
  }
  return { browse, dialog: report && <StructureReportBrowser document={report} close={() => setReport(undefined)}/> };
}
