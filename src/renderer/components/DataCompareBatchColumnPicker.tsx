import { useMemo, useState } from 'react';
import type { ComparePair } from '../../shared/dataCompareBatch';
import type { DataCompareMapping } from '../../shared/dataCompareMapping';
import { applyBatchColumns, columnTemplate, currentFields, planBatchColumns, readColumnPair,
  type ColumnPair, type ColumnRead, type ColumnRule } from '../dataCompareBatchColumns';
import { batchColumnsZh as text } from '../locales/dataCompareBatchColumns.zh-CN';
import { batchKeysZh } from '../locales/dataCompareMapping.zh-CN';
import { useBatchPairScan, type BatchPairScope } from './useBatchPairScan';
import { ErrorBox, Field } from './ui';

const pageSize = 24;
const initial: ColumnRule = { mode: 'exclude', names: new Set() };

function toggle<T>(values: ReadonlySet<T>, item: T, checked: boolean) {
  const next = new Set(values);
  if (checked) next.add(item); else next.delete(item);
  return next;
}

/** 比较和传输按各自的匹配键规则提供目录。搜索只改变显示，隐藏的已选列可集中查看和撤销。 */
export function BatchColumnChoices({ catalogue, names, change, search = text.search }: {
  catalogue: [string, number][]; names: ReadonlySet<string>; change(next: Set<string>): void; search?: string;
}) {
  const [query, setQuery] = useState(''), [page, setPage] = useState(0), [selected, setSelected] = useState(false);
  const needle = query.toLowerCase();
  const shown = catalogue.filter(([name]) => (!selected || names.has(name)) && (!needle || name.toLowerCase().includes(needle)));
  const pages = Math.max(1, Math.ceil(shown.length / pageSize)), index = Math.min(page, pages - 1);
  return <>
    <div className="batch-key-tools">
      <Field label={search}><input type="search" aria-label={search} value={query}
        onChange={event => { setQuery(event.target.value); setPage(0); }}/></Field>
      <label><input type="checkbox" checked={selected} onChange={event => {
        setSelected(event.target.checked); setPage(0); setQuery('');
      }}/>{text.viewSelected}</label>
      <button type="button" disabled={!shown.length || selected} onClick={() => change(new Set([...names, ...shown.map(([name]) => name)]))}>
        {text.all}（{shown.length}）</button>
      <button type="button" disabled={!names.size} onClick={() => { setSelected(false); change(new Set()); }}>{text.clear}</button>
      <strong>{text.selected(names.size)}</strong>
      {pages > 1 && <>
        <button type="button" disabled={!index} onClick={() => setPage(index - 1)}>{text.previous}</button>
        {text.page(index + 1, pages)}
        <button type="button" disabled={index + 1 === pages} onClick={() => setPage(index + 1)}>{text.next}</button>
      </>}
    </div>
    <div className="batch-column-names" role="group" aria-label={text.columns}>
      {shown.slice(index * pageSize, (index + 1) * pageSize).map(([name, count]) => <label key={name}>
        <input type="checkbox" aria-label={text.choose(name)} checked={names.has(name)}
          onChange={event => change(toggle(names, name, event.target.checked))}/>
        <span>{name}</span><small className="muted">{text.occurrences(count)}</small>
      </label>)}
      {!shown.length && <span className="muted">{text.none}</span>}
    </div>
  </>;
}

function FieldList({ mapping, row }: { mapping?: DataCompareMapping; row?: ColumnPair }) {
  const [expanded, setExpanded] = useState(false);
  if (!mapping) return <span className="muted">{text.automatic}</span>;
  const keys = mapping.filter(item => item.key);
  const omitted = (side: 'source' | 'target', names: string[]) => {
    const used = new Set(mapping.map(item => item[side]));
    return names.filter(name => !used.has(name));
  };
  const left = row ? omitted('source', row.left.names) : [], right = row ? omitted('target', row.right.names) : [];
  return <>
    {keys.map(field => <div key={field.source}>{text.keyLabel} {field.source} → {field.target}</div>)}
    {keys.length === mapping.length && <strong className="warning-text">{text.keysOnly}</strong>}
    <details onToggle={event => setExpanded(event.currentTarget.open)}>
      <summary>{text.mapping(mapping.length)}</summary>
      {expanded && mapping.map(item => <div key={item.source}>{item.source} → {item.target}{item.key && ' · ' + text.keyLabel}</div>)}
    </details>
    {!!(left.length || right.length) && <details><summary>{text.omitted(left.length, right.length)}</summary>
      {!!left.length && <div>{text.left}　{left.join('、')}</div>}
      {!!right.length && <div>{text.right}　{right.join('、')}</div>}
    </details>}
  </>;
}

/** 不默认勾选。变更字段、操作或范例后必须重新确认接收表，旧结果由比较窗口按对象身份清除。 */
export function DataCompareBatchColumnPicker({ family, source, target, pairs, fixed, apply, cancel }: BatchPairScope & {
  fixed: boolean; apply(pairs: ComparePair[]): void; cancel(): void;
}) {
  const { panel, rows, count, stale, done, currentVersion } = useBatchPairScan(
    { family, source, target, pairs }, pairs, (pair, current) => readColumnPair(family, source, target, pair, current));
  const [rule, setRule] = useState(initial);
  const [checked, setChecked] = useState<ReadonlySet<ComparePair>>(new Set());
  const templates = useMemo(() => rows.filter(columnTemplate), [rows]);
  const catalogue = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of rows) {
      if ('error' in row) continue;
      for (const { source, key } of currentFields(row) ?? []) if (!key) counts.set(source, (counts.get(source) ?? 0) + 1);
    }
    return [...counts];
  }, [rows]);
  const plans = useMemo(() => rows.map(row => ({ row, plan: 'error' in row ? { issue: row.error } : planBatchColumns(row, rule) })),
    [rows, rule]);
  const available = plans.flatMap(({ row, plan }) => 'next' in plan ? [row.pair] : []);
  const automatic = available.filter(pair => !pair.mapping);
  function change(next: ColumnRule) {
    setRule(next); setChecked(new Set());
  }
  function switchMode(mode: ColumnRule['mode']) {
    if (mode === 'copy') change({ mode, keepKeys: false });
    else if (mode === 'exclude' || mode === 'keep') change({ mode, names: new Set() });
    else change({ mode });
  }
  function confirm() {
    if (!done || !currentVersion() || !checked.size) return;
    const next = applyBatchColumns(pairs, rows, rule, checked);
    if (next !== pairs) apply(next);
  }
  return <section className="batch-key-panel batch-subset batch-columns" aria-label={text.open} ref={panel} tabIndex={-1}>
    <div className="batch-key-tools">
      <strong>{text.open}</strong>
      {stale ? <ErrorBox message={batchKeysZh.changed}/> :
        <span role="status">{done ? text.summary(checked.size, available.length, count) : batchKeysZh.reading(rows.length, count)}</span>}
      <button type="button" onClick={cancel}>{text.cancel}</button>
    </div>
    {done && <>
      <div className="batch-key-tools">
        <Field label={text.action}><select aria-label={text.action} value={rule.mode}
          onChange={event => switchMode(event.target.value as ColumnRule['mode'])}>
          {Object.entries(text.modes).map(([name, label]) => <option key={name} value={name}>{label}</option>)}
        </select></Field>
        {rule.mode === 'copy' && <>
          <Field label={text.template}><select aria-label={text.template} value={rule.template ? String(templates.indexOf(rule.template)) : ''}
            onChange={event => change({ ...rule, template: event.target.value ? templates[Number(event.target.value)] : undefined })}>
            <option value="">{text.chooseTemplate}</option>
            {templates.map(({ pair }, i) => <option key={pair.source} value={i}>{pair.source} → {pair.target}</option>)}
          </select></Field>
          <label><input type="checkbox" checked={rule.keepKeys} onChange={event => change({ ...rule, keepKeys: event.target.checked })}/>{text.keepKeys}</label>
        </>}
      </div>
      <p>{text.hints[rule.mode]}</p>
      {'names' in rule && <BatchColumnChoices key={rule.mode} catalogue={catalogue} names={rule.names} change={names => change({ ...rule, names })}/>}
      <div className="batch-key-list">
        <table aria-label={text.preview}>
          <thead><tr><th>{text.pair}</th><th>{text.before}</th><th>{text.after}</th></tr></thead>
          <tbody>{plans.map(({ row, plan }) => {
            const { pair } = row;
            const before = rule.mode === 'copy' && rule.template === row ? currentFields(rule.template) : pair.mapping;
            return <tr key={pair.source}>
              <td><label><input type="checkbox" aria-label={text.choosePair(pair.source, pair.target)} disabled={!('next' in plan)}
                checked={checked.has(pair)} onChange={event => setChecked(toggle(checked, pair, event.target.checked))}/>
                {pair.source} → {pair.target}</label></td>
              <td>{!pair.mapping && <span className="muted">{text.automatic}</span>}
                {before && <FieldList mapping={before}/>}</td>
              <td>{'issue' in plan ? <span className={'error' in row ? 'warning-text' : 'muted'}>{plan.issue}</span> :
                <FieldList mapping={plan.next} row={'error' in row ? undefined : row}/>}</td>
            </tr>;
          })}</tbody>
        </table>
      </div>
      <p className="small muted">{fixed ? text.fixed : text.scope}</p>
      <div className="batch-key-tools">
        <button type="button" disabled={!automatic.length} onClick={() => setChecked(new Set(automatic))}>{text.selectNew}</button>
        <button type="button" disabled={!available.length} onClick={() => setChecked(new Set(available))}>{text.selectAll}</button>
        <button type="button" disabled={!checked.size} onClick={() => setChecked(new Set())}>{text.deselect}</button>
        <button type="button" className="primary" disabled={!checked.size} onClick={confirm}>{text.apply}</button>
      </div>
    </>}
  </section>;
}
