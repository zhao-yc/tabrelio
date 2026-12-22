import { useLayoutEffect, useRef, useState } from 'react';
import { batchSyncActionsForPair, type BatchSyncAction } from '../../shared/dataCompareBatchSync';
import { batchPairLimit, dataCompareBatchConfigurationSchema, type ComparePair, type CompareScope } from '../../shared/dataCompareBatch';
import type { DataCompareProfileFamily } from '../../shared/dataCompareProfiles';
import { orderedSubset, subsetLimit, subsetMatches, subsetStatus, syncSubsetViews, type BatchPairResult, type SubsetAction, type SubsetView } from '../dataCompareBatchSubset';
import { subsetZh as text } from '../locales/dataCompareBatchSubset.zh-CN';
import { batchDifferencesZh } from '../locales/dataCompareBatchDifferences.zh-CN';
import { dataCompareBatchZh as batch, keyedTransferZh } from '../locales/dataCompareBatch.zh-CN';
import { temporarySyncPairs, type SyncPolicyRule } from '../dataCompareBatchPolicy';
import { syncPolicyZh as policy } from '../locales/dataCompareBatchPolicy.zh-CN';
import { actionNames, DataCompareBatchPolicy } from './DataCompareBatchPolicy';
import { useWorkspace } from '../store';
import { ErrorBox, Field } from './ui';

type Props = {
  family: DataCompareProfileFamily; source: CompareScope; target: CompareScope; pairs: ComparePair[];
  results: ReadonlyMap<ComparePair, BatchPairResult>; excluded: ReadonlySet<string>;
  fixed: boolean; transferReview: boolean; transfer: boolean; structure: boolean;
  actions?: readonly BatchSyncAction[];
  cancel(): void; apply(action: SubsetAction, selected: ReadonlySet<ComparePair>, rule?: SyncPolicyRule): void;
};

function Outcome({ result }: { result?: BatchPairResult }) {
  if (result && 'error' in result) return <span className="warning-text" title={result.error}>{text.views.failed}</span>;
  const status = subsetStatus(result);
  if (!result || status !== 'different') return <>{text.views[status]}</>;
  const counts = result.counts;
  return <>{[counts['source-only'] && batch.leftOnly + ' ' + counts['source-only'],
    counts['target-only'] && batch.rightOnly + ' ' + counts['target-only'],
    counts.different && batch.different + ' ' + counts.different].filter(Boolean).join(' · ')}</>;
}

/** 临时选择与同步清单相互独立。隐藏项要先复核，不能在搜索后不知情地将其他表带入下一步。 */
export function DataCompareBatchSubset({ family, source, target, pairs, results, excluded, actions, fixed, transferReview,
  transfer, structure, cancel, apply }: Props) {
  const versions = useWorkspace(state => state.connectionVersions);
  const version = (all: typeof versions) => [all[source.connectionId] ?? 0, all[target.connectionId] ?? 0].join('/');
  const [start] = useState(() => ({ family, source, target, pairs, results, excluded, actions, version: version(versions) }));
  const stale = start.family !== family || start.source !== source || start.target !== target || start.pairs !== pairs ||
    start.results !== results || start.excluded !== excluded || start.actions !== actions || start.version !== version(versions);
  const [editing, setEditing] = useState(false);
  const [view, setView] = useState<SubsetView>('all');
  const [query, setQuery] = useState('');
  const [checked, setChecked] = useState<ReadonlySet<ComparePair>>(new Set());
  const panel = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    panel.current?.focus?.();
    panel.current?.scrollIntoView?.({ block: 'start' });
  }, [editing, stale]);
  const transferLimit = transfer ? subsetLimit(family, 'transfer') : batchPairLimit;
  const structureLimit = structure ? subsetLimit(family, 'structure') : batchPairLimit;
  const size = Math.min(transferLimit, structureLimit);
  const selected = orderedSubset(pairs, checked, batchPairLimit);
  const filtered = (mode: SubsetView) => pairs.filter(pair => subsetMatches(pair, results.get(pair), mode, query, checked, excluded, actions));
  const visible = filtered(view);
  const matched = visible.filter(pair => checked.has(pair));
  const hidden = checked.size - matched.length;
  const disabled = stale || !!hidden || !selected.length;
  const configurable = !fixed && actions;
  const previewable = !!configurable && !!temporarySyncPairs(pairs, excluded, checked, configurable).length;
  const valid = dataCompareBatchConfigurationSchema.safeParse({ family, source, target, pairs: selected }).success;
  function select(items: ComparePair[], include: boolean) {
    const next = new Set(checked);
    for (const item of items) {
      if (include) next.add(item); else next.delete(item);
    }
    setChecked(next);
  }
  function submit(action: SubsetAction, rule?: SyncPolicyRule) {
    if (disabled || start.version !== version(useWorkspace.getState().connectionVersions)) return;
    if (action === 'policy') {
      if (configurable && editing && rule) apply(action, checked, rule);
    } else if (action !== 'preview' || previewable && valid) apply(action, checked);
  }
  if (editing && configurable && !disabled) return <DataCompareBatchPolicy pairs={pairs} checked={checked} results={results}
    actions={configurable} excluded={excluded} cancel={() => setEditing(false)} apply={rule => submit('policy', rule)}/>;
  return <section ref={panel} tabIndex={-1} className="batch-key-panel batch-subset" aria-label={text.open}>
    <div className="batch-key-tools"><strong>{text.open}</strong>
      {stale ? <ErrorBox message={text.changed}/> : <span role="status">{text.summary(checked.size, pairs.length)}</span>}
      <button type="button" onClick={cancel}>{text.cancel}</button>
    </div>
    {!stale && <>
      <p className="muted small">{fixed ? text.reviewHint : text.hint}</p>
      {pairs.length > size && <div className="batch-key-tools">
        <span>{pairs.length > transferLimit && text.transferLimit(transferLimit)}
          {pairs.length > structureLimit && text.structureLimit(structureLimit)}{text.groups}</span>
        {Array.from({ length: Math.ceil(pairs.length / size) }, (_, i) => {
          const first = i * size, end = Math.min(first + size, pairs.length);
          return <button type="button" key={first} onClick={() => {
            setChecked(new Set(pairs.slice(first, end))); setQuery(''); setView('checked');
          }}>{text.group(first + 1, end)}</button>;
        })}
      </div>}
      <div className="batch-key-tools">
        <Field label={text.search}><input aria-label={text.search} type="search" maxLength={512} value={query}
          onChange={event => setQuery(event.currentTarget.value)}/></Field>
        <Field label={text.view}><select aria-label={text.view} value={view} onChange={event => setView(event.currentTarget.value as SubsetView)}>
          {(Object.keys(text.views) as SubsetView[]).map(mode => fixed && syncSubsetViews.some(view => view === mode) ? null :
            <option key={mode} value={mode}>{text.count(text.views[mode], filtered(mode).length)}</option>)}
        </select></Field>
        <button type="button" disabled={matched.length === visible.length} onClick={() => select(visible, true)}>{text.select}</button>
        <button type="button" disabled={!matched.length} onClick={() => select(visible, false)}>{text.deselect}</button>
        <button type="button" disabled={!checked.size} onClick={() => setChecked(new Set())}>{text.clear}</button>
      </div>
      {!!hidden && <div className="batch-key-tools">
        <span className="warning-text">{text.hidden(hidden)}</span>
        <button type="button" onClick={() => { setQuery(''); setView('checked'); }}>{text.show}</button>
        <button type="button" onClick={() => setChecked(new Set(matched))}>{text.clearHidden}</button>
      </div>}
      <div className="batch-key-list">
        {visible.length ? <table aria-label={text.table}>
          <thead><tr><th>{batch.source}</th><th>{batch.target}</th><th>{text.status}</th><th>{text.scope}</th>
            {configurable && <th>{policy.sync}</th>}</tr></thead>
          <tbody>{visible.map(pair => <tr key={pair.source}>
            <td><label><input type="checkbox" checked={checked.has(pair)} aria-label={text.choose(pair.source, pair.target)}
              onChange={event => select([pair], event.currentTarget.checked)}/>{pair.source}</label></td>
            <td>{pair.target}</td>
            <td><Outcome result={results.get(pair)}/></td>
            <td>{transferReview ? text.restricted : pair.filter ? batch.configuredFilter(pair.filter.column, pair.filter.targetColumn) : text.entire}</td>
            {configurable && <td>{excluded.has(pair.source) ? policy.excluded :
              actionNames(batchSyncActionsForPair(configurable, pair.syncActions)) || policy.inactive}</td>}
          </tr>)}</tbody>
        </table> : <p>{text.empty}</p>}
      </div>
      {!!selected.length && !valid && <p className="warning-text">{text.invalid}</p>}
      <div className="batch-key-tools">
        <button type="button" className="primary" disabled={disabled || !valid} onClick={() => submit('compare')}>{text.compare}</button>
        <button type="button" disabled={disabled || !valid} onClick={() => submit('browse')}>{batchDifferencesZh.subset}</button>
        <button type="button" disabled={disabled || !valid} onClick={() => submit('export')}>{text.export}</button>
        {structure && <button type="button" disabled={disabled || selected.length > structureLimit} onClick={() => submit('structure')}>{text.structure}</button>}
        {transfer && <button type="button" disabled={disabled || !valid || selected.length > transferLimit}
          onClick={() => submit('transfer')}>{text.transfer}</button>}
        {transfer && !fixed && <button type="button" disabled={disabled || !valid || selected.length > transferLimit}
          onClick={() => submit('keyed')}>{keyedTransferZh.subset}</button>}
      </div>
      {!fixed && <>
        <p className="muted small">{text.syncHint} {configurable && policy.temporaryHint}</p>
        <div className="batch-key-tools">
          <button type="button" disabled={disabled || !valid} onClick={() => submit('sync')}>{text.sync}</button>
          {configurable && <>
            <button type="button" disabled={disabled} onClick={() => setEditing(true)}>{policy.open}</button>
            <button type="button" disabled={disabled || !valid || !previewable} onClick={() => submit('preview')}>{policy.preview}</button>
          </>}
        </div>
        {configurable && !disabled && !previewable && <p className="warning-text">{policy.blocked}</p>}
      </>}
    </>}
  </section>;
}
