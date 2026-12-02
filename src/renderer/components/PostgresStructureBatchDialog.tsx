import { useEffect, useRef, useState, type ReactNode } from 'react';
import { batchPairLimit, sameCompareScope, type ComparePair } from '../../shared/dataCompareBatch';
import { postgresStructureCompareZh, type PostgresStructureCompareInput } from '../../shared/postgresStructureCompare';
import { suggestComparePairs } from '../dataCompareBatch';
import { errorMessage, invoke, uid } from '../lib';
import { postgresStructureBatchZh as text } from '../locales/postgresStructureBatch.zh-CN';
import { CompareEndpoint } from './ServerDataCompareDialog';
import { ErrorBox, Field, Modal } from './ui';

type Sides = Pick<PostgresStructureCompareInput, 'source' | 'target'>;
type Catalogue = [string[], string[]];
type Result = { total: number; selectable: number } | { error: string };
type Active = { stopped: boolean; taskId?: string };
const emptyPair = { source: '', target: '' };
const scope = ({ connectionId, database }: Sides['source']) => ({ connectionId, database });

function UnpairedTables({ names, label }: { names: string[]; label: string }) {
  if (!names.length) return null;
  return <details>
    <summary>{label}</summary>
    <ul>{names.slice(0, 50).map(name => <li key={name}>{name}</li>)}</ul>
    {names.length > 50 && <p>{text.matchLimit(50)}</p>}
  </details>;
}

/** 多表结果只保存统计。单表详情重新读取完整定义，并继续使用现有的逐表确认和写入流程。 */
export function PostgresStructureBatchDialog({ connections, initial, onClose, onSingle, onDirtyChange, renderPair }: {
  connections: readonly { id: string; name: string }[];
  initial: Sides;
  onClose(): void;
  onSingle(sides: Sides): void;
  onDirtyChange(value: boolean): void;
  renderPair(sides: Sides, back: () => void, invalidate: () => void): ReactNode;
}) {
  const [sides, setSides] = useState(initial);
  const { source, target } = sides;
  const sameScope = sameCompareScope(source, target);
  const hasScopes = !!(source.connectionId && source.database && target.connectionId && target.database);
  const [catalogue, setCatalogue] = useState<Catalogue>();
  const [pairs, setPairs] = useState<ComparePair[]>([]);
  const [draft, setDraft] = useState(emptyPair);
  const [filter, setFilter] = useState('');
  const [results, setResults] = useState<ReadonlyMap<string, Result>>(() => new Map());
  const [review, setReview] = useState<Sides>();
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [running, setRunning] = useState<'catalogue' | 'compare'>();
  const [stopping, setStopping] = useState(false);
  const active = useRef<Active | undefined>(undefined);
  const busy = !!running;
  useEffect(() => {
    if (!busy) return;
    onDirtyChange(true);
    return () => onDirtyChange(false);
  }, [busy, onDirtyChange]);

  const needle = filter.trim().toLowerCase();
  const matches = (name: string) => name.toLowerCase().includes(needle);
  const [left, right] = catalogue ?? [[], []];
  const usedSource = new Set(pairs.map(pair => pair.source)), usedTarget = new Set(pairs.map(pair => pair.target));
  const [availableSource, availableTarget] = [left.filter(name => !usedSource.has(name)), right.filter(name => !usedTarget.has(name))];
  const sources = availableSource.filter(matches), targets = availableTarget.filter(matches);
  const rightNames = new Set(right), leftNames = new Set(left);
  const onlySource = sources.filter(name => !rightNames.has(name)), onlyTarget = targets.filter(name => !leftNames.has(name));
  const canAdd = sources.includes(draft.source) && targets.includes(draft.target) && (!sameScope || draft.source !== draft.target);

  function changeScope(side: keyof Sides, endpoint: Sides['source']) {
    if (active.current) return;
    setSides(previous => ({ ...previous, [side]: endpoint }));
    setCatalogue(undefined); setPairs([]); setDraft(emptyPair); setResults(new Map()); setNotice(''); setError('');
  }

  async function load() {
    if (active.current || !hasScopes) return;
    active.current = { stopped: false };
    setRunning('catalogue'); setError(''); setNotice('');
    try {
      const left = await invoke('postgres.compareData.catalogue', scope(source));
      const right = sameScope ? left : await invoke('postgres.compareData.catalogue', scope(target));
      const retained = pairs.filter(pair => left.includes(pair.source) && right.includes(pair.target));
      if (!catalogue && left.includes(source.table) && right.includes(target.table) && (!sameScope || source.table !== target.table))
        retained.push({ source: source.table, target: target.table });
      if (retained.length < pairs.length) setNotice(text.pairRemoved(pairs.length - retained.length));
      setCatalogue([left, right]); setPairs(retained); setDraft(emptyPair); setResults(new Map());
    } catch (reason) { setError(errorMessage(reason)); }
    finally { active.current = undefined; setRunning(undefined); }
  }

  function append(additions: ComparePair[]) {
    if (active.current) return;
    if (!additions.length) { setNotice(text.noMatches); return; }
    if (pairs.length + additions.length > batchPairLimit) { setNotice(text.limit(batchPairLimit)); return; }
    setPairs([...pairs, ...additions]); setDraft(emptyPair); setNotice('');
  }

  function remove(pair: ComparePair) {
    if (active.current) return;
    setPairs(pairs.filter(item => item !== pair));
    setResults(previous => { const next = new Map(previous); next.delete(pair.source); return next; });
    setNotice('');
  }

  const endpoints = (pair: ComparePair): Sides => ({ source: { ...source, table: pair.source }, target: { ...target, table: pair.target } });

  /** 只取消当前文档的在途任务。已完成的统计保留，停止后不派发下一对。 */
  async function compare() {
    if (active.current || !catalogue || !pairs.length) return;
    const work: Active = { stopped: false };
    active.current = work;
    setRunning('compare'); setResults(new Map()); setNotice(''); setError('');
    try {
      for (const pair of pairs) {
        if (work.stopped) break;
        work.taskId = uid();
        let result: Result;
        try {
          const { differences } = await invoke('postgres.structureCompare.read', { ...endpoints(pair), taskId: work.taskId });
          result = { total: differences.length, selectable: differences.filter(item => !item.blocked).length };
        } catch (reason) { result = { error: errorMessage(reason) }; }
        if (!work.stopped) setResults(previous => new Map(previous).set(pair.source, result));
      }
    } finally {
      active.current = undefined; setRunning(undefined); setStopping(false);
      setNotice(work.stopped ? text.stopped : text.finished);
    }
  }

  function stop() {
    const work = active.current;
    if (!work?.taskId || work.stopped) return;
    work.stopped = true; setStopping(true);
    void invoke('query.cancel', { taskId: work.taskId }).catch(reason => { if (active.current === work) setError(errorMessage(reason)); });
  }

  if (review) return renderPair(review, () => setReview(undefined), () => { setResults(new Map()); setNotice(text.stale); });
  const close = () => { if (!active.current) onClose(); };
  return <Modal title={text.title} wide onClose={close}>
    <div className="modal-content" aria-busy={busy}>
      <p>{text.scope}</p>
      <div className="form-grid">
        <CompareEndpoint label={text.source} connections={connections} disabled={busy} value={source} dialect="postgres" showTable={false}
          change={value => changeScope('source', value)}/>
        <CompareEndpoint label={text.target} connections={connections} disabled={busy} value={target} dialect="postgres" showTable={false}
          change={value => changeScope('target', value)}/>
      </div>
      <button type="button" disabled={busy || !hasScopes} onClick={() => void load()}>{text.load}</button>
      {catalogue && <>
        <p>{text.directories(left.length, right.length)} · {text.pairCount(pairs.length, batchPairLimit)}</p>
        <Field label={text.filter}><input disabled={busy} value={filter} onChange={event => { setFilter(event.target.value); setDraft(emptyPair); }}/></Field>
        <UnpairedTables names={onlySource} label={text.sourceOnly(onlySource.length)}/>
        <UnpairedTables names={onlyTarget} label={text.targetOnly(onlyTarget.length)}/>
        <fieldset disabled={busy} className="schema-compare-pair-form">
          <div className="form-grid">
            <Field label={text.sourceTable}><select aria-label={text.sourceTable} value={draft.source} onChange={event => setDraft({ ...draft, source: event.target.value })}>
              <option value="">—</option>{sources.map(name => <option key={name}>{name}</option>)}
            </select></Field>
            <Field label={text.targetTable}><select aria-label={text.targetTable} value={draft.target} onChange={event => setDraft({ ...draft, target: event.target.value })}>
              <option value="">—</option>{targets.map(name => <option key={name}>{name}</option>)}
            </select></Field>
          </div>
          <div className="inline-field">
            <button type="button" disabled={!canAdd} onClick={() => append([draft])}>{text.add}</button>
            <button type="button" disabled={sameScope} onClick={() => append(suggestComparePairs(availableSource, availableTarget, true, sameScope)
              .filter(pair => matches(pair.source) && matches(pair.target)))}>{text.pairSame}</button>
          </div>
        </fieldset>
      </>}
      {!!pairs.length && <div className="schema-compare-results"><table>
        <thead><tr><th>{text.sourceTable}</th><th>{text.targetTable}</th><th>{text.summary}</th><th>{postgresStructureCompareZh.operation}</th></tr></thead>
        <tbody>{pairs.map(pair => {
          const result = results.get(pair.source);
          return <tr key={pair.source}><td>{pair.source}</td><td>{pair.target}</td>
            <td>{!result ? text.pending : 'error' in result ? `${text.failed} · ${result.error}`
              : result.total ? text.counts(result.total, result.selectable) : text.same}</td>
            <td><button disabled={busy} onClick={() => setReview(endpoints(pair))}>{text.inspect}</button>{' '}
              <button disabled={busy} onClick={() => remove(pair)}>{text.remove}</button></td></tr>;
        })}</tbody>
      </table></div>}
      <p role="status">{stopping ? text.stopping : running === 'compare' ? text.progress(results.size, pairs.length)
        : running === 'catalogue' ? text.loading : notice}</p>
      <ErrorBox message={error}/>
    </div>
    <footer className="modal-footer">
      <button disabled={busy} onClick={close}>{postgresStructureCompareZh.close}</button>
      <button disabled={busy} onClick={() => onSingle(sides)}>{text.single}</button>
      {running === 'compare' && <button disabled={stopping} onClick={stop}>{text.stop}</button>}
      <button className="primary" disabled={busy || !pairs.length} onClick={() => void compare()}>{text.run}</button>
    </footer>
  </Modal>;
}
