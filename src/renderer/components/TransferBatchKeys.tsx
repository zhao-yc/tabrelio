import { useMemo, useState } from 'react';
import type { CompareIndexKey } from '../dataCompareFields';
import { batchColumnsZh as common } from '../locales/dataCompareBatchColumns.zh-CN';
import { transferBatchFiltersZh as filters } from '../locales/transferBatchFilters.zh-CN';
import { transferColumnsZh as columns } from '../locales/transferBatchColumns.zh-CN';
import { transferKeysZh as text } from '../locales/transferBatchKeys.zh-CN';
import type { TransferColumnChange } from '../transferBatchColumns';
import { planTransferKey, readTransferKeys, transferKeySignature, type KeyProposal, type TransferKeyEdit,
  type TransferKeyRow, type TransferKeyRule } from '../transferBatchKeys';
import type { TransferColumnOptions } from './TransferBatchColumns';
import { useBatchPairScan } from './useBatchPairScan';
import { Field, Modal } from './ui';

function keyLabel(key: CompareIndexKey) {
  return [key.primary ? text.primary : text.unique, key.name, '(' + key.columns.join('、') + ')'].filter(Boolean).join(' ');
}

/** 联合键的来源按目标列名保存。只在展开时创建选择器，避免宽表为每个键列都渲染完整目录。 */
function KeyFields({ row, plan, update, copy }: {
  row: TransferKeyRow; plan: KeyProposal; update(edit: TransferKeyEdit): void; copy(): void;
}) {
  const [expanded, setExpanded] = useState(false);
  const key = plan.key;
  if (!key) return <span className="muted">{plan.issue}</span>;
  return <>
    {key.columns.map(target => <div key={target}>{plan.bindings.get(target) || '—'} → {target}</div>)}
    {!!plan.dropped?.length && <div className="muted small">{text.dropped(plan.dropped)}</div>}
    {plan.issue && <div className={plan.issue === common.same ? 'muted' : 'warning-text'}>{plan.issue}</div>}
    <details onToggle={event => setExpanded(event.currentTarget.open)}>
      <summary>{text.changed}</summary>
      {expanded && key.columns.map(target => {
        const chosen = plan.bindings.get(target) ?? '';
        return <Field key={target} label={target}>
          <select aria-label={text.fieldFor(row.pair.source, target)} value={chosen}
            onChange={event => update({ key, bindings: new Map(plan.bindings).set(target, event.target.value) })}>
            <option value="">{text.choose}</option>
            {chosen && !row.left.names.includes(chosen) && <option disabled value={chosen}>{columns.missingLeft(chosen)}</option>}
            {row.left.names.map(source => <option key={source} value={source}>{source}</option>)}
          </select>
        </Field>;
      })}
    </details>
    {(plan.next || plan.issue === common.same) && <button type="button" aria-label={text.copyFor(row.pair.source)}
      onClick={copy}>{text.copy}</button>}
  </>;
}

/** 批量操作只生成传输清单。复用键配对、调整列、切换规则均撤销勾选，不会沿用此前的写入确认。 */
export function TransferBatchKeys({ options, close }: { options: TransferColumnOptions; close(): void }) {
  const { family, source, target, rows } = options;
  const signature = JSON.stringify([family, source, target, rows]);
  const scope = useMemo(() => ({ family, source, target, pairs: rows.filter(row => row.keyed) }), [signature]);
  const scan = useBatchPairScan(scope, scope.pairs, (pair, current) => {
    const table = scope.pairs.find(item => item === pair);
    if (!table) throw Error(text.stale);
    return readTransferKeys(family, source, target, table, current);
  });
  const [rule, setRule] = useState<TransferKeyRule>({ mode: 'one' });
  const [overrides, setOverrides] = useState(new Map<string, TransferKeyEdit>());
  const [omitPrimary, setOmitPrimary] = useState(false);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(new Set<string>());
  const groups = useMemo(() => {
    const counts = new Map<string, { columns: string[]; count: number }>();
    for (const row of scan.rows) {
      if ('error' in row) continue;
      const seen = new Set<string>();
      for (const key of row.candidates) {
        const id = transferKeySignature(key.columns);
        if (seen.has(id)) continue;
        seen.add(id);
        const item = counts.get(id) ?? { columns: key.columns, count: 0 };
        counts.set(id, { ...item, count: item.count + 1 });
      }
    }
    return [...counts].sort(([, a], [, b]) => b.count - a.count);
  }, [scan.rows]);
  const plans = useMemo(() => !scan.done ? [] : scan.rows.map((row, i) => ({
    pair: scope.pairs[i], row, plan: 'error' in row ? undefined : planTransferKey(row, rule, omitPrimary, overrides.get(row.pair.source)),
  })), [scan.done, scan.rows, rule, omitPrimary, overrides, scope]);
  const needle = search.trim().toLowerCase();
  const visible = plans.filter(({ pair }) => !needle || pair.source.toLowerCase().includes(needle) || pair.target.toLowerCase().includes(needle));
  const available = visible.filter(item => item.plan?.next);
  const defaults = available.filter(({ pair }) => !pair.explicitKey);
  const hidden = selected.size - visible.filter(({ pair }) => selected.has(pair.source)).length;
  const ready = scan.done && !options.disabled && !hidden && selected.size > 0 &&
    available.filter(({ pair }) => selected.has(pair.source)).length === selected.size;
  function replaceRule(value: TransferKeyRule) {
    setRule(value); setSelected(new Set()); setOverrides(new Map());
  }
  function update(source: string, edit?: TransferKeyEdit) {
    const next = new Map(overrides);
    if (edit) next.set(source, edit); else next.delete(source);
    setOverrides(next); setSelected(new Set());
  }
  function apply() {
    if (!ready || !scan.currentVersion()) return;
    const changes = new Map<string, TransferColumnChange>();
    for (const { pair, row, plan } of available) {
      if (!selected.has(pair.source)) continue;
      if ('error' in row || row.pair !== pair || !plan?.next) return;
      changes.set(pair.source, plan.next);
    }
    if (changes.size !== selected.size) return;
    options.apply(changes);
    close();
  }
  return <Modal title={text.open} wide onClose={close}>
    <div className="modal-content transfer-batch-columns transfer-keys">
      {scan.stale ? <p role="alert">{text.stale}</p> : <div className="transfer-columns-intro">
        <span>{text.intro}</span><span role="status">{columns.read(scan.rows.length, scan.count)}</span></div>}
      {scan.done && <>
        <div className="batch-key-tools">
          <Field label={text.rule}><select aria-label={text.rule} value={rule.mode}
            onChange={event => replaceRule({ mode: event.target.value as TransferKeyRule['mode'] })}>
            {Object.entries(text.modes).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select></Field>
          {rule.mode === 'columns' && <Field label={text.signature}><select aria-label={text.signature} value={rule.signature ?? ''}
            onChange={event => replaceRule({ mode: 'columns', signature: event.target.value })}>
            <option value="">{text.chooseSignature}</option>
            {groups.map(([id, item]) => <option key={id} value={id}>{text.signatureCount(item.columns, item.count)}</option>)}
          </select></Field>}
        </div>
        <p>{text.help[rule.mode]}</p>
        {rule.template && <p role="status">{text.copied(rule.template.source)}</p>}
        <label><input type="checkbox" checked={omitPrimary} onChange={event => {
          setOmitPrimary(event.target.checked); setSelected(new Set());
        }}/>{text.keepLocal}</label>
        {omitPrimary && <p className="warning-text">{text.localHint}</p>}
        <div className="batch-key-tools">
          <Field label={filters.search}><input type="search" aria-label={filters.search} value={search}
            onChange={event => setSearch(event.target.value)}/></Field>
          <button disabled={!defaults.length} onClick={() => setSelected(new Set(defaults.map(item => item.pair.source)))}>{text.selectDefaults}</button>
          <button disabled={!available.length} onClick={() =>
            setSelected(new Set([...selected, ...available.map(item => item.pair.source)]))}>{filters.select}</button>
          <button disabled={!selected.size} onClick={() => setSelected(new Set())}>{filters.clear}</button>
        </div>
        {!!hidden && <p className="warning-text">{filters.hidden(hidden)} <button onClick={() => setSearch('')}>{filters.show}</button></p>}
        {visible.length ? <table aria-label={text.preview}>
          <thead><tr><th>{filters.table}</th><th>{text.proposed}</th><th>{text.mapping}</th></tr></thead>
          <tbody>{visible.map(({ row, pair, plan }) => {
            const manual = overrides.get(pair.source);
            const original = pair.explicitKey;
            return <tr key={pair.source}>
              <td><label><input type="checkbox" aria-label={text.select(pair.source)} checked={selected.has(pair.source)}
                disabled={!plan?.next} onChange={event => {
                  const next = new Set(selected);
                  if (event.target.checked) next.add(pair.source); else next.delete(pair.source);
                  setSelected(next);
                }}/>{pair.source} → {pair.target}</label>
                <div className="muted small">{pair.policy} · {text.current}　{original ?
                  [original.name, original.columns.join('、')].filter(Boolean).join(' ') : family === 'mysql' ? text.both : text.default}</div>
              </td>
              {'error' in row ? <td colSpan={2} className="warning-text">{row.error}</td> : plan && <>
                <td>
                  <select aria-label={text.keyFor(pair.source)} value={manual ? String(row.candidates.indexOf(manual.key)) : ''}
                    onChange={event => update(pair.source, event.target.value === '' ? undefined : { key: row.candidates[Number(event.target.value)] })}>
                    <option value="">{text.follow}</option>
                    {row.candidates.map((key, i) => <option key={i} value={i}>{keyLabel(key)}</option>)}
                  </select>
                  {!manual && plan.key && <div>{keyLabel(plan.key)}</div>}
                </td>
                <td><KeyFields row={row} plan={plan} update={edit => update(pair.source, edit)} copy={() => {
                  if (plan.key) replaceRule({ mode: 'columns', signature: transferKeySignature(plan.key.columns),
                    template: { source: pair.source, bindings: new Map(plan.bindings) } });
                }}/></td>
              </>}
            </tr>;
          })}</tbody>
        </table> : <p>{filters.none}</p>}
        <p className="warning-text">{text.caution}</p>
      </>}
    </div>
    <footer className="modal-footer transfer-columns-footer">
      <span role="status">{common.summary(selected.size, plans.filter(item => item.plan?.next).length, scan.count)}</span>
      <button onClick={close}>{text.cancel}</button>
      <button className="primary" disabled={!ready} onClick={apply}>{text.apply}</button>
    </footer>
  </Modal>;
}
