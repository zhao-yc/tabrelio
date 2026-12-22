import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { emptyTablePairRules, planTablePairs, selectedTablePairs, tablePairDirectory,
  type PairCandidate, type TablePair, type TablePairRules } from '../tablePairRules';
import { emptyPairList, planTablePairList, type PairList } from '../tablePairList';
import { tablePairRulesZh as text } from '../locales/tablePairRules.zh-CN';
import { Field } from './ui';
import '../tablePairPicker.css';

type Props = {
  catalogue: object; sources: string[]; targets: string[]; capacity: number; disabled: boolean;
  allSources: readonly string[]; allTargets: readonly string[];
  sameScope: boolean; postgres?: boolean; schemas?: TablePair;
  targetOwners?: ReadonlyMap<string, string>;
  quick?: { label: string; pairs(): TablePair[] };
  selectionError?(pairs: readonly TablePair[]): string | undefined;
  append(pairs: TablePair[]): void;
};
type Session = Omit<Props, 'disabled' | 'quick' | 'append' | 'selectionError'> & { exact?: TablePair[]; pasted: boolean };
const pageSize = 10;
const sameNames = (a: readonly string[], b: readonly string[]) =>
  a === b || a.length === b.length && a.every((name, i) => name === b[i]);

/** 保留小批同名表的一键操作。超量时只展示原候选，让用户明确选择本批表对。 */
export function TablePairPicker(props: Props) {
  const { quick, sameScope, capacity, disabled, catalogue, sources, targets, postgres, schemas, targetOwners, append } = props;
  const { allSources, allTargets } = props;
  const [session, setSession] = useState<Session>();
  const trigger = useRef<HTMLButtonElement>(null), listTrigger = useRef<HTMLButtonElement>(null);
  const stale = session && (session.catalogue !== catalogue || session.capacity !== capacity || session.sameScope !== sameScope ||
    session.postgres !== postgres || session.schemas?.source !== schemas?.source || session.schemas?.target !== schemas?.target ||
    !sameNames(session.sources, sources) || !sameNames(session.targets, targets) ||
    !sameNames(session.allSources, allSources) || !sameNames(session.allTargets, allTargets) ||
    targets.some(name => targetOwners?.get(name) !== session.targetOwners?.get(name)));
  useEffect(() => { if (stale) setSession(undefined); }, [stale]);
  function open(exact?: TablePair[], pasted = false) {
    setSession({ catalogue, sources, targets, allSources, allTargets, sameScope, capacity, postgres, schemas, targetOwners, exact, pasted });
  }
  function close() {
    setSession(undefined);
    (session?.pasted ? listTrigger : trigger).current?.focus?.();
  }
  return <div className="table-pair-picker">
    <div className="table-pair-tools">
      {quick && <button type="button" disabled={disabled || sameScope || !!session} onClick={() => {
        const next = quick.pairs();
        if (next.length > capacity || props.selectionError?.(next)) open(next);
        else append(next);
      }}>{quick.label}</button>}
      <button ref={trigger} type="button" aria-expanded={!!session && !session.pasted} disabled={disabled || session?.pasted}
        onClick={() => session ? close() : open()}>{text.open}</button>
      <button ref={listTrigger} type="button" aria-expanded={!!session?.pasted} disabled={disabled || !!session && !session.pasted}
        onClick={() => session ? close() : open(undefined, true)}>{text.paste}</button>
    </div>
    {session && !stale && <PairPreview session={session} disabled={disabled} cancel={close} selectionError={props.selectionError} apply={pairs => {
      if (disabled || !pairs.length || pairs.length > capacity || props.selectionError?.(pairs)) return;
      append(pairs); close();
    }}/>}
  </div>;
}

/** 规则变化后重新核对表对。搜索、查看已选和翻页只影响显示，不以当前行号记忆选择。 */
function PairPreview({ session, disabled, apply, cancel, selectionError }: {
  session: Session; disabled: boolean; apply(pairs: TablePair[]): void; cancel(): void; selectionError?: Props['selectionError'];
}) {
  const { sameScope, postgres, schemas, exact, capacity, pasted } = session;
  const title = pasted ? text.listTitle : text.title;
  const [source, target] = useMemo(() => [
    pasted ? tablePairDirectory(session.allSources, !!postgres, session.sources) : tablePairDirectory(session.sources, !!postgres),
    tablePairDirectory(session.allTargets, !!postgres, session.targets),
  ], [session, pasted, postgres]);
  const [rules, setRules] = useState<TablePairRules>(() => ({ ...emptyTablePairRules,
    sourceSchema: schemas?.source ?? '', targetSchema: schemas?.target ?? '' }));
  const [list, setList] = useState(emptyPairList);
  const [search, setSearch] = useState('');
  const [view, setView] = useState('all');
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [page, setPage] = useState(0);
  const panel = useRef<HTMLElement>(null), input = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    (input.current ?? panel.current)?.focus?.();
    panel.current?.scrollIntoView?.({ block: 'start' });
  }, []);
  const plan = useMemo(() => pasted ? planTablePairList(list, source.entries, target.entries, rules, !!postgres, sameScope, session.targetOwners)
    : { rows: exact ?? planTablePairs(source.entries, target.entries, sameScope, rules, session.targetOwners), error: undefined },
    [source, target, sameScope, rules, exact, session, pasted, list, postgres]);
  const rows: readonly PairCandidate[] = plan.rows;
  const blocked = rows.reduce((count, row) => count + Number(!!row.issue), 0);
  const query = search.trim().toLowerCase();
  const matching = rows.filter(row => !query || row.source.toLowerCase().includes(query) || row.target.toLowerCase().includes(query));
  const available = matching.filter(row => !row.issue);
  const checked = available.filter(row => selected.has(row.source));
  const filtered = view === 'available' ? available : view === 'blocked' ? matching.filter(row => row.issue) : view === 'checked' ? checked : matching;
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const active = Math.min(page, pages - 1);
  const visible = filtered.slice(active * pageSize, (active + 1) * pageSize);
  const hidden = selected.size - visible.filter(row => !row.issue && selected.has(row.source)).length;
  const pending = filtered.filter(row => !row.issue && !selected.has(row.source));
  const slots = Math.max(0, capacity - selected.size);
  const additions = selectedTablePairs(rows, selected, capacity);
  const conflict = additions.length ? selectionError?.(additions) : undefined;
  function change(update: Partial<TablePairRules>) {
    setRules({ ...rules, ...update }); setSelected(new Set()); setPage(0); setView('all');
  }
  function editList(update: Partial<PairList>) {
    setList({ ...list, ...update }); setSelected(new Set()); setPage(0); setView('all'); setSearch('');
  }
  const schema = (key: 'sourceSchema' | 'targetSchema', options: string[]) =>
    <Field label={text[key]}><select aria-label={text[key]} value={rules[key]} onChange={event => change({ [key]: event.target.value })}>
      <option value="">{text.allSchemas}</option>
      {[...new Set([...options, rules[key]])].filter(Boolean).map(name => <option key={name} value={name}>{name}</option>)}
    </select></Field>;
  return <section className="table-pair-preview" aria-label={title} ref={panel} tabIndex={-1}>
    <fieldset disabled={disabled}>
      <legend>{title}</legend>
      {exact ? <p>{text.overflow(exact.length, capacity)}</p> : <>
        {pasted ? <>
          <p className="small muted">{text.listHint} {postgres && text.listPostgres}</p>
          <div className="table-pair-tools">
            <Field label={text.format}><select aria-label={text.format} value={list.format}
              onChange={event => editList({ format: event.target.value as PairList['format'] })}>
              {Object.entries(text.formats).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select></Field>
            <label className="check"><input type="checkbox" checked={list.header}
              onChange={event => editList({ header: event.target.checked })}/>{text.header}</label>
            <label className="check"><input type="checkbox" checked={list.sameName}
              onChange={event => editList({ sameName: event.target.checked })}/>{text.sameName}</label>
            <button type="button" disabled={!list.input} onClick={() => { editList({ input: '' }); input.current?.focus(); }}>{text.listReset}</button>
          </div>
          <Field label={text.listInput}><textarea ref={input} aria-label={text.listInput} rows={7} spellCheck={false}
            value={list.input} onChange={event => editList({ input: event.target.value })}/></Field>
        </> : <p className="small muted">{text.hint} {postgres && text.postgres} {text.scope}</p>}
        {postgres && <div className="table-pair-schemas">
          {schema('sourceSchema', source.schemas)}{schema('targetSchema', target.schemas)}
        </div>}
        {!pasted && <div className="table-pair-rules">
          {(['sourcePrefix', 'sourceSuffix', 'targetPrefix', 'targetSuffix'] as const).map(key =>
            <Field key={key} label={text[key]}><input aria-label={text[key]} maxLength={512} value={rules[key]}
              onChange={event => change({ [key]: event.target.value })}/></Field>)}
        </div>}
        <div className="table-pair-tools">
          <label className="check"><input type="checkbox" checked={rules.ignoreCase}
            onChange={event => change({ ignoreCase: event.target.checked })}/>{text.ignoreCase}</label>
          {pasted ? <span className={blocked ? 'warning-text' : 'muted'}>{text.listCount(rows.length, blocked)}</span>
            : <button type="button" onClick={() => change(emptyTablePairRules)}>{text.reset}</button>}
        </div>
      </>}
      <div className="table-pair-tools">
        <Field label={text.search}><input type="search" aria-label={text.search} value={search} maxLength={512}
          onChange={event => { setSearch(event.target.value); setPage(0); }}/></Field>
        <Field label={text.view}><select aria-label={text.view} value={view} onChange={event => { setView(event.target.value); setPage(0); }}>
          <option value="all">{text.count(text.all, matching.length)}</option>
          <option value="available">{text.count(text.available, available.length)}</option>
          <option value="blocked">{text.count(text.blocked, matching.length - available.length)}</option>
          <option value="checked">{text.count(text.checked, checked.length)}</option>
        </select></Field>
        <button type="button" disabled={!slots || !pending.length} onClick={() =>
          setSelected(new Set([...selected, ...pending.slice(0, slots).map(row => row.source)]))}>
          {pending.length > slots ? text.fill : text.select}
        </button>
        <button type="button" disabled={!selected.size} onClick={() => setSelected(new Set())}>{text.clear}</button>
      </div>
      {plan.error ? <p role="alert" className="warning-text">{text[plan.error]}</p> : visible.length ? <table aria-label={title}><thead><tr>
        {pasted && <th className="table-pair-record">{text.record}</th>}<th>{text.source}</th><th>{text.target}</th><th>{text.state}</th>
      </tr></thead><tbody>{visible.map(row => <tr key={row.record ?? row.source}>
        {pasted && <td className="table-pair-record">{row.record}</td>}
        <td><label><input type="checkbox" disabled={!!row.issue || !slots && !selected.has(row.source)}
          aria-label={text.choose(row.source, row.target)} checked={!row.issue && selected.has(row.source)}
          onChange={event => {
            const next = new Set(selected);
            if (event.target.checked) next.add(row.source); else next.delete(row.source);
            setSelected(next);
          }}/><span>{row.source}</span></label></td>
        <td><span>{row.target || '—'}</span></td><td className={row.issue ? 'table-pair-issue' : undefined}>{row.issue ? text[row.issue] : text.available}</td>
      </tr>)}</tbody></table> : <p>{pasted && !rows.length ? text.listEmpty : text.empty}</p>}
      {pages > 1 && <div className="table-pair-tools">
        <button type="button" disabled={!active} onClick={() => setPage(active - 1)}>{text.previous}</button>
        <span>{text.page(active + 1, pages, filtered.length)}</span>
        <button type="button" disabled={active + 1 >= pages} onClick={() => setPage(active + 1)}>{text.next}</button>
      </div>}
      {conflict && <p role="alert" className="warning-text">{conflict}</p>}
      <div className="table-pair-tools">
        <span role="status">{capacity > 0 ? text.summary(selected.size, capacity, hidden) : text.full}</span>
        <button type="button" className="primary" disabled={!additions.length || !!conflict} onClick={() => apply(additions)}>{text.apply}</button>
        <button type="button" onClick={cancel}>{text.cancel}</button>
      </div>
    </fieldset>
  </section>;
}
