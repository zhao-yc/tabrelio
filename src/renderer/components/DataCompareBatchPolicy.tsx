import { useLayoutEffect, useRef, useState } from 'react';
import type { ComparePair } from '../../shared/dataCompareBatch';
import { batchSyncActions, type BatchSyncAction, type BatchSyncCounts } from '../../shared/dataCompareBatchSync';
import { sqliteDataSyncZh as sync } from '../../shared/sqliteDataCompare';
import { initialSyncRule, planSyncPolicy, policyEstimate, type SyncPolicyRule } from '../dataCompareBatchPolicy';
import type { BatchPairResult } from '../dataCompareBatchSubset';
import { dataCompareBatchZh as batch } from '../locales/dataCompareBatch.zh-CN';
import { syncPolicyZh as text } from '../locales/dataCompareBatchPolicy.zh-CN';
import { ErrorBox, Field } from './ui';

export function actionNames(actions: readonly BatchSyncAction[]) {
  return batchSyncActions.filter(action => actions.includes(action)).map(action => sync[action]).join('、');
}

function countsLabel(counts: BatchSyncCounts) {
  return batchSyncActions.map(action => sync[action] + ' ' + counts[action]).join(' · ');
}

function Allowed({ pair, excluded }: { pair: ComparePair; excluded: boolean }) {
  return <>{excluded && <div className="muted">{text.excluded}</div>}
    {pair.syncActions ? actionNames(pair.syncActions) : batch.inheritSyncActions}</>;
}

/** 选择和批次开关由上层冻结。核对包括未勾选的表，明确「只同步勾选项」对其余表的影响。 */
export function DataCompareBatchPolicy({ pairs, checked, excluded, actions, results, cancel, apply }: {
  pairs: ComparePair[]; checked: ReadonlySet<ComparePair>; excluded: ReadonlySet<string>; actions: readonly BatchSyncAction[];
  results: ReadonlyMap<ComparePair, BatchPairResult>; cancel(): void; apply(rule: SyncPolicyRule): void;
}) {
  const [rule, setRule] = useState(initialSyncRule);
  const panel = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    panel.current?.focus?.();
    panel.current?.scrollIntoView?.({ block: 'start' });
  }, []);
  const plan = planSyncPolicy(pairs, excluded, checked, rule);
  const rows = 'issue' in plan ? [] : pairs.map((pair, i) => {
    const after = plan.pairs[i], out = plan.excluded.has(pair.source);
    return { pair, after, out, changed: plan.changed.has(pair), ...policyEstimate(after, !out, actions, results.get(pair)) };
  });
  const active = rows.filter(row => row.effective.length);
  const totals = { insert: 0, update: 0, delete: 0 };
  let unknown = 0;
  for (const { counts } of active) {
    if (counts) for (const action of batchSyncActions) totals[action] += counts[action];
    else unknown++;
  }
  return <section className="batch-key-panel batch-subset batch-policy" ref={panel} tabIndex={-1} aria-label={text.open}>
    <div className="batch-key-tools">
      <strong>{text.open}</strong>
      <span>{text.current}　{actionNames(actions) || text.none}</span>
      <button type="button" onClick={cancel}>{text.back}</button>
    </div>
    <div className="batch-key-tools">
      <Field label={text.scope}><select aria-label={text.scope} value={rule.scope}
        onChange={event => setRule({ ...rule, scope: event.target.value as SyncPolicyRule['scope'] })}>
        {Object.entries(text.scopes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></Field>
      <Field label={text.mode}><select aria-label={text.mode} value={rule.mode}
        onChange={event => setRule({ ...rule, mode: event.target.value as SyncPolicyRule['mode'], actions: [] })}>
        {Object.entries(text.modes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></Field>
      {rule.mode !== 'keep' && rule.mode !== 'inherit' && <div className="check-row">
        {batchSyncActions.map(action => <label className="check" key={action}>
          <input type="checkbox" checked={rule.actions.includes(action)} onChange={event => setRule({ ...rule,
            actions: event.target.checked ? [...rule.actions, action] : rule.actions.filter(item => item !== action),
          })}/>{sync[action]}
        </label>)}
      </div>}
    </div>
    <p className="muted small">{text.hint}</p>
    {rule.scope === 'only' && <p className="warning-text">{text.only}</p>}
    {'issue' in plan ? <ErrorBox message={plan.issue === 'empty' ? text.empty(plan.pair.source) :
      plan.issue === 'choose' ? text.choose : text.stale}/> : <>
      <p role="status">{text.summary(checked.size, plan.changed.size, active.length, pairs.length)}</p>
      <div className="batch-key-list">
        <table aria-label={text.table}>
          <thead><tr><th>{text.pair}</th><th>{text.before}</th><th>{text.after}</th><th>{text.effective}</th><th>{text.estimate}</th></tr></thead>
          <tbody>{rows.map(({ pair, after, out, changed, effective, counts }) => <tr key={pair.source} data-changed={changed}>
            <td>{pair.source} → {pair.target}<div className="muted small">{checked.has(pair) ? text.chosen : text.other}
              {changed && ' · ' + text.changed}</div></td>
            <td><Allowed pair={pair} excluded={excluded.has(pair.source)}/></td>
            <td><Allowed pair={after} excluded={out}/></td>
            <td className={effective.includes('delete') ? 'warning-text' : undefined}>
              {out ? text.excluded : actionNames(effective) || text.inactive}</td>
            <td>{counts ? countsLabel(counts) : effective.length ? text.unknown : '—'}</td>
          </tr>)}</tbody>
        </table>
      </div>
      <p>{text.estimate}　{countsLabel(totals)}　{!!unknown && text.unknownCount(unknown)}</p>
      <p className="muted small">{text.note}</p>
      {actions.includes('delete') ? <p className="warning-text">{text.deleteOn}</p> :
        rows.some(row => !row.out && row.after.syncActions?.includes('delete')) && <p className="muted">{text.deleteOff}</p>}
      <div className="batch-key-tools">
        <span>{!plan.changed.size && text.unchanged}</span>
        <button type="button" className="primary" disabled={!plan.changed.size} onClick={() => apply(rule)}>{text.apply}</button>
      </div>
    </>}
  </section>;
}
