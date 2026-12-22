import { useMemo, useState } from 'react';
import type { CompareScope } from '../../shared/dataCompareBatch';
import type { DataCompareProfileFamily } from '../../shared/dataCompareProfiles';
import { batchColumnsZh as common } from '../locales/dataCompareBatchColumns.zh-CN';
import { transferColumnsZh as text } from '../locales/transferBatchColumns.zh-CN';
import { transferKeysZh as keyText } from '../locales/transferBatchKeys.zh-CN';
import { transferBatchFiltersZh as filters } from '../locales/transferBatchFilters.zh-CN';
import { planTransferColumns, readTransferColumns, transferFieldIssue, type TransferColumnChange,
  type TransferColumnPair, type TransferColumnRule, type TransferColumnTable } from '../transferBatchColumns';
import { BatchColumnChoices } from './DataCompareBatchColumnPicker';
import { TransferBatchKeys } from './TransferBatchKeys';
import { useBatchPairScan } from './useBatchPairScan';
import { Field, Modal } from './ui';
import '../transferBatchColumns.css';

export type TransferColumnOptions = {
  family: DataCompareProfileFamily; source: CompareScope; target: CompareScope;
  rows: TransferColumnTable[]; disabled: boolean; apply(changes: Map<string, TransferColumnChange>): void;
};
const emptyRule = (mode: TransferColumnRule['mode']): TransferColumnRule => {
  if (mode === 'keep' || mode === 'exclude') return { mode, names: new Set() };
  if (mode === 'pair') return { mode, source: '', target: '' };
  return { mode };
};

/** 先展示键、改动和未配对数，展开后才能看到大表的全部列。生成列只由目标库计算。 */
function FieldList({ row, change }: { row: TransferColumnPair; change?: TransferColumnChange }) {
  const [expanded, setExpanded] = useState(false);
  const { keys, converted, right, left } = row;
  const fields = change?.fields ?? row.fields;
  const assigned = new Map(fields.map(field => [field.target, field.source]));
  const sources = new Set(assigned.values());
  const unused = left.names.filter(name => !sources.has(name));
  const omitted = right.names.filter(name => !assigned.has(name) && !converted.has(name));
  const removed = change ? row.fields.filter(field => assigned.get(field.target) !== field.source) : [];
  const before = new Map(row.fields.map(field => [field.target, field.source]));
  const added = change ? fields.filter(field => before.get(field.target) !== field.source) : [];
  return <>
    {fields.filter(field => keys.has(field.target)).map(field => <strong key={field.target}>
      {common.keyLabel}　{field.source} → {field.target}</strong>)}
    {[...converted].map(name => <strong key={name}>{text.converted}　{name}</strong>)}
    {(!!removed.length || !!added.length) && <div className="transfer-fields-diff">
      {removed.map(field => <del key={field.target}>− {field.source} → {field.target}</del>)}
      {added.map(field => <ins key={field.target}>+ {field.source} → {field.target}</ins>)}
    </div>}
    <details onToggle={event => setExpanded(event.currentTarget.open)}><summary>{text.outgoing(fields.length)}</summary>
      {expanded && fields.map(field => <div key={field.target}>{field.source} → {field.target}
        {right.generated.includes(field.target) && ' · ' + text.generated}</div>)}
    </details>
    {!!(unused.length || omitted.length) && <details>
      <summary>{text.omitted(unused.length, omitted.length)}</summary>
      {!!unused.length && <div>{text.notSent}　{unused.join('、')}</div>}
      {!!omitted.length && <div>{text.unmapped}　{omitted.join('、')}</div>}
    </details>}
  </>;
}

function TransferBatchColumns({ options, close }: { options: TransferColumnOptions; close(): void }) {
  const { family, source, target, rows } = options;
  // 父窗口在每次渲染时都创建表对数组。只让真实的连接、表对、映射或写入方式变化中断扫描。
  const signature = JSON.stringify([family, source, target, rows]);
  const scope = useMemo(() => ({ family, source, target, pairs: rows }), [signature]);
  const scan = useBatchPairScan(scope, scope.pairs, (pair, current) => {
    const table = scope.pairs.find(item => item === pair);
    if (!table) throw Error(text.stale);
    return readTransferColumns(family, source, target, table, current);
  });
  const [rule, setRule] = useState<TransferColumnRule>(() => emptyRule('exclude'));
  const [selected, setSelected] = useState(new Set<string>());
  const [search, setSearch] = useState('');
  const { catalogue, templates, origins, destinations } = useMemo(() => {
    const counts = new Map<string, number>();
    const templates: TransferColumnPair[] = [];
    const origins = new Set<string>(), destinations = new Set<string>();
    for (const row of scan.rows) {
      if ('error' in row) continue;
      if (!transferFieldIssue(row, row.fields)) templates.push(row);
      const ordinary = new Set(row.fields.filter(field => !row.keys.has(field.target)).map(field => field.source));
      for (const name of ordinary) counts.set(name, (counts.get(name) ?? 0) + 1);
      for (const name of row.left.names) origins.add(name);
      for (const name of row.right.names) if (!row.keys.has(name) && !row.converted.has(name) &&
          !row.right.generated.includes(name)) destinations.add(name);
    }
    return { catalogue: [...counts], templates, origins: [...origins], destinations: [...destinations] };
  }, [scan.rows]);
  const plans = useMemo(() => !scan.done ? [] : scan.rows.map((row, i) => ({
    row, pair: scope.pairs[i], plan: 'error' in row ? { issue: row.error } : planTransferColumns(row, rule),
  })), [scan.done, scan.rows, scope, rule]);
  const needle = search.trim().toLowerCase();
  const visible = plans.filter(({ pair }) => !needle || pair.source.toLowerCase().includes(needle) || pair.target.toLowerCase().includes(needle));
  const available = visible.filter(({ plan }) => 'next' in plan);
  const hidden = selected.size - visible.filter(({ pair }) => selected.has(pair.source)).length;
  const defaults = available.filter(({ pair }) => !pair.fields);
  const ready = scan.done && !options.disabled && !hidden && selected.size > 0 &&
    available.filter(({ pair }) => selected.has(pair.source)).length === selected.size;
  function edit(next: TransferColumnRule) {
    setRule(next); setSelected(new Set());
  }
  function apply() {
    if (!ready || !scan.currentVersion()) return;
    const changes = new Map<string, TransferColumnChange>();
    for (const { pair, plan } of available) if (selected.has(pair.source) && 'next' in plan) changes.set(pair.source, plan.next);
    if (changes.size !== selected.size) return;
    options.apply(changes);
    close();
  }
  return <Modal title={text.open} wide onClose={close}>
    <div className="modal-content transfer-batch-columns">
      {scan.stale ? <p role="alert">{text.stale}</p> : <div className="transfer-columns-intro">
        <span>{text.scope}</span><span role="status">{text.read(scan.rows.length, rows.length)}</span></div>}
      {rows.some(pair => pair.replacing) && <p className="warning-text">{text.replace}</p>}
      {scan.done && <>
        <div className="batch-key-tools">
          <Field label={text.action}><select aria-label={text.action} value={rule.mode}
            onChange={event => edit(emptyRule(event.target.value as TransferColumnRule['mode']))}>
            {Object.entries(text.modes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select></Field>
          {rule.mode === 'copy' && <Field label={common.template}>
            <select aria-label={common.template} value={rule.template?.pair.source ?? ''}
              onChange={event => edit({ mode: 'copy', template: templates.find(row => row.pair.source === event.target.value) })}>
              <option value="">{common.chooseTemplate}</option>
              {templates.map(({ pair }) => <option key={pair.source} value={pair.source}>{pair.source} → {pair.target}</option>)}
            </select>
          </Field>}
          {rule.mode === 'pair' && (['source', 'target'] as const).map(side => <Field key={side} label={text[side]}>
            <select aria-label={text[side]} value={rule[side]} onChange={event => edit({ ...rule, [side]: event.target.value })}>
              <option value="">{text.choose}</option>
              {(side === 'source' ? origins : destinations).map(name => <option key={name} value={name}>{name}</option>)}
            </select>
          </Field>)}
        </div>
        <p>{text.hint[rule.mode]}</p>
        {'names' in rule && <BatchColumnChoices key={rule.mode} catalogue={catalogue} names={rule.names} search={text.search}
          change={names => edit({ ...rule, names })}/>}
        <div className="batch-key-tools">
          <Field label={filters.search}><input type="search" aria-label={filters.search} value={search}
            onChange={event => setSearch(event.target.value)}/></Field>
          <button disabled={!defaults.length} onClick={() => setSelected(new Set(defaults.map(item => item.pair.source)))}>{common.selectNew}</button>
          <button disabled={!available.length} onClick={() =>
            setSelected(new Set([...selected, ...available.map(item => item.pair.source)]))}>{filters.select}</button>
          <button disabled={!selected.size} onClick={() => setSelected(new Set())}>{filters.clear}</button>
        </div>
        {!!hidden && <p className="warning-text">{filters.hidden(hidden)} <button onClick={() => setSearch('')}>{filters.show}</button></p>}
        {visible.length ? <table aria-label={text.preview}>
          <thead><tr><th>{filters.table}</th><th>{text.before}</th><th>{text.after}</th></tr></thead>
          <tbody>{visible.map(({ row, pair, plan }) => <tr key={pair.source}>
            <td><label><input type="checkbox" aria-label={text.pick(pair.source)}
              checked={selected.has(pair.source)} disabled={'issue' in plan} onChange={event => {
                const next = new Set(selected);
                if (event.target.checked) next.add(pair.source); else next.delete(pair.source);
                setSelected(next);
              }}/>{pair.source} → {pair.target}</label>
              <div className="muted small">{pair.policy} · {pair.fields ? text.custom : text.automatic}</div></td>
            <td>{'error' in row ? '—' : <FieldList row={row}/>}</td>
            <td>{'issue' in plan ? <span className={'error' in row ? 'warning-text' : 'muted'}>{plan.issue}</span> :
              !('error' in row) && <FieldList row={row} change={plan.next}/>}</td>
          </tr>)}</tbody>
        </table> : <p>{filters.none}</p>}
      </>}
    </div>
    <footer className="modal-footer transfer-columns-footer">
      <span role="status">{common.summary(selected.size, plans.filter(item => 'next' in item.plan).length, rows.length)}</span>
      <button onClick={close}>{text.cancel}</button>
      <button className="primary" disabled={!ready} onClick={apply}>{text.apply}</button>
    </footer>
  </Modal>;
}

export function useTransferBatchColumns(options: TransferColumnOptions) {
  const [open, setOpen] = useState<'fields' | 'keys'>();
  const [versions, setVersions] = useState(new Map<string, number>());
  // PostgreSQL 的逐表编辑器缓存未配对选项。只在外部替换该表映射时重新读取，保留其他表的编辑状态。
  function apply(changes: Map<string, TransferColumnChange>) {
    options.apply(changes);
    if (options.family === 'postgresql') {
      const next = new Map(versions);
      for (const source of changes.keys()) next.set(source, (next.get(source) ?? 0) + 1);
      setVersions(next);
    }
  }
  return {
    button: options.rows.length >= 2 && <>
      <button type="button" disabled={options.disabled} onClick={() => setOpen('fields')}>{text.open}</button>
      {options.rows.filter(row => row.keyed).length >= 2 &&
        <button type="button" disabled={options.disabled} onClick={() => setOpen('keys')}>{keyText.open}</button>}
    </>,
    version: (table: string) => versions.get(table) ?? 0,
    dialog: open === 'keys' ? <TransferBatchKeys options={{ ...options, apply }} close={() => setOpen(undefined)}/> :
      open === 'fields' && <TransferBatchColumns options={{ ...options, apply }} close={() => setOpen(undefined)}/>,
  };
}
