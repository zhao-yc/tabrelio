import { useMemo, useState } from 'react';
import { compareFilterColumn, type DataComparePairFilter } from '../../shared/dataComparePairFilter';
import type { ComparePair } from '../../shared/dataCompareBatch';
import { sqliteDataCompareZh as sqlite } from '../../shared/sqliteDataCompare';
import { postgresDataCompareZh as network } from '../../shared/postgresDataCompare';
import { dataCompareFilterScopeZh } from '../../shared/dataCompareFilterScope';
import { copyBatchFilter, planBatchFilter, readFilterDirectory, type BatchFilterDraft } from '../dataCompareBatchFilters';
import { batchFiltersZh as text } from '../locales/dataCompareBatchFilters.zh-CN';
import { batchKeysZh } from '../locales/dataCompareMapping.zh-CN';
import { ErrorBox, Field } from './ui';
import { useBatchPairScan, type BatchPairScope } from './useBatchPairScan';

const initial: BatchFilterDraft = { mode: 'set', column: '', targetColumn: '', kind: 'text', value: '', empty: false };

/** 用引号区分空值和空白文本。较长的条件允许在原行核对完整内容。 */
function FilterSummary({ filter }: { filter?: DataComparePairFilter }) {
  if (!filter) return <span className="muted">{text.noFilter}</span>;
  const target = compareFilterColumn(filter, 'target');
  const condition = 'text' in filter ? text.contains + ' ' + JSON.stringify(filter.text)
    : sqlite.types[filter.value.kind] + ' ' + text.exact + ' ' + JSON.stringify(filter.value.value);
  return <><div>{filter.column}{filter.column !== target && ' → ' + target}</div>
    {condition.length > 64 ? <details><summary>{text.showValue}</summary>{condition}</details> : condition}</>;
}

/** 只读取字段目录。任何条件改动都会撤销旧勾选，明确应用前不改比较、传输或同步的范围。 */
export function DataCompareBatchFilterPicker({ family, source, target, pairs, apply, cancel }: BatchPairScope & {
  apply(selected: Map<ComparePair, DataComparePairFilter | undefined>): void; cancel(): void;
}) {
  const { panel, rows, count, stale, done, currentVersion } = useBatchPairScan(
    { family, source, target, pairs }, pairs, pair => readFilterDirectory(family, source, target, pair));
  const [draft, setDraft] = useState(initial);
  const [selected, setSelected] = useState<ReadonlySet<ComparePair>>(new Set());
  const names = useMemo(() => {
    const columns = (side: 'left' | 'right') => [...new Set(rows.flatMap(row => 'error' in row ? [] : row[side]))];
    return { left: columns('left'), right: columns('right') };
  }, [rows]);
  const plans = useMemo(() => rows.map(row => ({ pair: row.pair, plan: 'error' in row ? row : planBatchFilter(family, row, draft) })),
    [family, rows, draft]);
  const available = plans.filter(row => 'next' in row.plan).map(row => row.pair);
  const unfiltered = available.filter(pair => !pair.filter);
  const labels = family === 'sqlite' ? sqlite : network;
  const clear = draft.mode === 'clear';
  const allowEmpty = family === 'sqlite' && (draft.mode === 'replace' || draft.kind === 'text' || draft.kind === 'blob');

  function change(next: Partial<BatchFilterDraft>) {
    setDraft({ ...draft, ...next });
    setSelected(new Set());
  }
  function confirm() {
    if (!done || !currentVersion() || !selected.size) return;
    const changes = new Map<ComparePair, DataComparePairFilter | undefined>();
    for (const { pair, plan } of plans) if (selected.has(pair) && 'next' in plan) changes.set(pair, plan.next);
    if (changes.size === selected.size) apply(changes);
  }
  return <section className="batch-key-panel batch-filter-panel" aria-label={text.open} ref={panel} tabIndex={-1}>
    <div className="batch-key-tools">
      <strong>{text.open}</strong>
      {stale ? <ErrorBox message={batchKeysZh.changed}/> :
        <span role="status">{done ? text.summary(selected.size, available.length, count) : text.reading(rows.length, count)}</span>}
      <button type="button" onClick={cancel}>{text.cancel}</button>
    </div>
    {done && <>
      <div className="batch-filter-edit">
        <Field label={text.mode}><select aria-label={text.mode} value={draft.mode}
          onChange={event => change({ ...initial, mode: event.currentTarget.value as BatchFilterDraft['mode'] })}>
          {Object.entries(text.modes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select></Field>
        {draft.mode === 'set' && <>
          <Field label={labels.filterColumn}><select aria-label={labels.filterColumn} value={draft.column}
            onChange={event => change({ column: event.currentTarget.value, targetColumn: '' })}>
            <option value="">{text.chooseColumn}</option>
            {names.left.map(name => <option value={name} key={name}>{name}</option>)}
          </select></Field>
          <Field label={dataCompareFilterScopeZh.filterTargetColumn}><select aria-label={dataCompareFilterScopeZh.filterTargetColumn}
            value={draft.targetColumn} onChange={event => change({ targetColumn: event.currentTarget.value })}>
            <option value="">{text.auto}</option>
            {names.right.map(name => <option value={name} key={name}>{name}</option>)}
          </select></Field>
          {family === 'sqlite' && <Field label={sqlite.filterType}><select aria-label={sqlite.filterType} value={draft.kind}
            onChange={event => change({ kind: event.currentTarget.value as BatchFilterDraft['kind'], empty: false })}>
            {Object.entries(sqlite.types).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select></Field>}
        </>}
        {!clear && <Field label={labels.filterValue}><textarea rows={1} aria-label={labels.filterValue} disabled={draft.empty}
          value={draft.empty ? '' : draft.value} maxLength={family === 'sqlite' ? 65536 : 4096}
          onChange={event => change({ value: event.currentTarget.value })}/></Field>}
      </div>
      {!clear && allowEmpty && <label className="check"><input type="checkbox" checked={draft.empty}
        onChange={event => change({ empty: event.currentTarget.checked })}/>{text.empty}</label>}
      <p className={clear ? 'warning-text' : 'muted small'}>{text.hints[draft.mode]} {text.scope}</p>
      <div className="batch-key-list">
        <table aria-label={text.preview}>
          <thead><tr><th>{text.source}</th><th>{text.target}</th><th>{text.before}</th><th>{text.after}</th></tr></thead>
          <tbody>{plans.map(({ pair, plan }) => <tr key={pair.source}>
            <td><label><input type="checkbox" aria-label={text.choosePair(pair.source, pair.target)} disabled={!('next' in plan)}
              checked={selected.has(pair)} onChange={event => {
                const next = new Set(selected);
                if (event.currentTarget.checked) next.add(pair); else next.delete(pair);
                setSelected(next);
              }}/>{pair.source}</label></td>
            <td>{pair.target}</td>
            <td><FilterSummary filter={pair.filter}/>
              {draft.mode === 'set' && pair.filter && names.left.includes(pair.filter.column) &&
                <button className="batch-filter-copy" type="button" aria-label={text.copyFrom(pair.source)}
                  onClick={() => { if (pair.filter) change(copyBatchFilter(pair.filter)); }}>{text.copy}</button>}
            </td>
            <td>{'error' in plan ? <ErrorBox message={plan.error}/> : 'issue' in plan ?
              <span className="muted">{text[plan.issue]}{plan.column && '「' + plan.column + '」'}</span> :
              <FilterSummary filter={plan.next}/>}</td>
          </tr>)}</tbody>
        </table>
      </div>
      <div className="batch-key-tools">
        {draft.mode === 'set' && <button type="button" disabled={!unfiltered.length}
          onClick={() => setSelected(new Set(unfiltered))}>{text.selectNew}</button>}
        <button type="button" disabled={!available.length} onClick={() => setSelected(new Set(available))}>{text.selectAll}</button>
        <button type="button" disabled={!selected.size} onClick={() => setSelected(new Set())}>{text.deselect}</button>
        <button type="button" className={clear ? 'danger' : 'primary'} disabled={!selected.size}
          onClick={confirm}>{clear ? text.remove : text.apply}</button>
      </div>
    </>}
  </section>;
}
