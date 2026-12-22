import { useCallback, useMemo, useState, type ReactNode } from 'react';
import type { CompareScope } from '../../shared/dataCompareBatch';
import { mysqlDataTransferLimits } from '../../shared/mysqlDataTransfer';
import { readDataCompareFields } from '../dataCompareFields';
import { invoke, uid } from '../lib';
import { sqliteTableBrowseZh as sqlite } from '../locales/sqliteTableBrowse.zh-CN';
import { transferBatchFiltersZh as sourceText, transferBatchRangesZh as range } from '../locales/transferBatchFilters.zh-CN';
import { filterOperatorLabels } from '../tableFilters';
import { cloneSourceFilter, isSqliteFilter, mysqlSourceFiltersFit, planSourceFilter, planTargetRange, targetColumnsForSource,
  type FilterAction, type FilterTable, type NetworkSourceFilter, type RangeAction, type SourceFilter } from '../transferBatchFilters';
import { SqliteTableFilters } from './SqliteTableFilters';
import type { SqliteTransferFilterDraft } from './SqliteTransferFilter';
import { TableFilterPanel } from './TableFilterPanel';
import { useBatchPairScan } from './useBatchPairScan';
import { Field, Modal } from './ui';
import '../transferBatchFilters.css';

type Form<T extends SourceFilter> = {
  rows: FilterTable<T>[];
  apply(changes: Map<string, T | undefined>): void;
};
type Options = { source: CompareScope; target: CompareScope; disabled: boolean; side?: 'target' } & (
  { family: 'sqlite' } & Form<SqliteTransferFilterDraft> | { family: 'mysql' | 'postgresql' } & Form<NetworkSourceFilter>
);

/** 只读取所选一端的目录。目标表可以异名，不能用来源表名代替空目标。 */
async function readColumns({ family, source, target, side }: Options, table: string) {
  if (!table) throw Error(range.noTarget);
  const endpoint = { ...(side === 'target' ? target : source), table };
  if (family === 'postgresql') return readDataCompareFields(family, endpoint);
  if (family === 'sqlite') return (await invoke('metadata.tableElements', endpoint)).columns.map(column => column.name);
  const info = await invoke('mysql.dataTransfer.fields', { ...endpoint, taskId: uid() });
  if (info.objectKind !== 'table' || info.engine.toUpperCase() !== 'INNODB' || info.columns.length > mysqlDataTransferLimits.columns)
    throw Error(side === 'target' ? range.noFields : sourceText.noFields);
  return info.columns.map(column => column.name);
}

function Summary({ value, empty = sourceText.empty }: { value?: SourceFilter; empty?: string }) {
  const text = sourceText;
  if (!value?.filters.length) return <span className="muted">{empty}</span>;
  const active = value.filters.filter(rule => rule.enabled !== false).length;
  const lines = isSqliteFilter(value) ? value.filters.map(rule => {
    const arg = rule.operator === 'isNull' || rule.operator === 'notNull' ? '' :
      rule.operator === 'oneOf' || rule.operator === 'notOneOf' ? JSON.stringify(rule.selectedValues) :
      sqlite.kinds[rule.kind] + ' ' + JSON.stringify(rule.operator === 'in' || rule.operator === 'notIn' ? rule.values ?? [rule.value] :
        rule.operator === 'between' || rule.operator === 'notBetween' ? [rule.value, rule.secondValue] : rule.value);
    return [rule.column, sqlite.operators[rule.operator], arg].join(' ');
  }) : value.filters.map(rule => [rule.column, filterOperatorLabels[rule.operator],
    JSON.stringify(rule.values ?? rule.value)].join(' '));
  return <div className="transfer-filter-summary">
    <small>{value.mode === 'all' || value.mode === 'and' ? text.all : text.any} · {text.active(active, lines.length)}</small>
    {lines.map((line, index) => <div key={index}>{value.filters[index].enabled === false && <span className="muted">{text.disabled} · </span>}
      {line.length > 100 ? <details><summary>{line.slice(0, 100)}…</summary>{line}</details> : line}</div>)}
  </div>;
}

function emptyTemplate(sqlite: boolean): SourceFilter {
  return sqlite ? { mode: 'and', filters: [] } : { mode: 'all', filters: [] };
}

/** 大库中每张表可能有上千列，只在用户展开这一行时创建字段选项。 */
function ColumnChoices({ children }: { children(): ReactNode }) {
  const [opened, setOpened] = useState(false);
  return <details onToggle={event => setOpened(event.currentTarget.open)}>
    <summary>{sourceText.columns}</summary>
    {opened && children()}
  </details>;
}

/** 子窗口冻结两端和原条件。字段检查完成后才能应用，改动模板即撤销勾选，搜索不改变待处理范围。 */
function TransferBatchFilters({ options, close }: { options: Options; close(changed?: ReadonlySet<string>): void }) {
  const { family, source, target, rows, side } = options;
  const isTarget = side === 'target', text = isTarget ? range : sourceText;
  const snapshot = JSON.stringify([family, source, target, rows, side]);
  const scope = useMemo(() => ({ family, source, target, pairs: rows.map(({ source, target }) => ({ source, target })) }), [snapshot]);
  const [action, setAction] = useState<FilterAction | RangeAction>('fill');
  const [template, setTemplate] = useState(() => emptyTemplate(family === 'sqlite'));
  const [revision, setRevision] = useState(0);
  const [pending, setPending] = useState(false);
  const [aliases, setAliases] = useState(new Map<string, Map<string, string>>());
  const [selected, setSelection] = useState(new Set<string>());
  const [approved, setApproved] = useState(false);
  const setSelected = useCallback((next: Set<string>) => {
    setSelection(next); setApproved(false);
  }, []);
  const [search, setSearch] = useState('');
  const scan = useBatchPairScan(scope, scope.pairs, async pair => ({ pair,
    columns: await readColumns(options, isTarget ? pair.target : pair.source) }));
  const stale = scan.stale;
  const locked = stale || !scan.done || options.disabled;
  const clearing = action === 'clear' || action === 'whole';
  const fromSource = action === 'source', useTemplate = !clearing && !fromSource;
  const columns = useMemo(() => [...new Set(scan.rows.flatMap(item => 'columns' in item ? item.columns : []))], [scan.rows]);
  const plans = useMemo(() => !scan.done ? [] : rows.map((row, index) => {
    const entry = scan.rows[index];
    const names = entry && 'columns' in entry ? entry.columns : [];
    const manual = aliases.get(row.source);
    const plan = entry && 'error' in entry ? { issue: entry.error || text.failed }
      : isTarget && action !== 'clear' ? planTargetRange(family, row, names, action, template, manual)
      : !isTarget && action !== 'source' && action !== 'whole' ? planSourceFilter(family, row, names, action, template, manual)
      : { issue: text.invalid };
    const mapping = fromSource ? targetColumnsForSource(family, row, names, manual) : manual;
    const fields = [...new Set((fromSource ? row.origin : template)?.filters.map(rule => rule.column))];
    return { row, names, plan, mapping, fields };
  }), [rows, scan.done, scan.rows, family, action, template, aliases, isTarget, fromSource, text]);
  const query = search.trim().toLowerCase();
  const visible = plans.filter(({ row }) => !query || row.source.toLowerCase().includes(query) || row.target.toLowerCase().includes(query));
  const hidden = selected.size - visible.filter(({ row }) => selected.has(row.source)).length;
  const available = visible.filter(({ plan }) => 'next' in plan);
  const blocked = locked || !clearing && pending;
  const changes = useMemo(() => {
    const local = new Map<string, SqliteTransferFilterDraft | undefined>();
    const network = new Map<string, NetworkSourceFilter | undefined>();
    for (const { row, plan } of plans) {
      if (!selected.has(row.source) || !('next' in plan)) continue;
      if (!plan.next) { local.set(row.source, undefined); network.set(row.source, undefined); }
      else if (isSqliteFilter(plan.next)) local.set(row.source, plan.next);
      else network.set(row.source, plan.next);
    }
    return { local, network };
  }, [plans, selected]);
  const overBudget = options.family === 'mysql' && selected.size > 0 && !mysqlSourceFiltersFit(options.rows, changes.network);
  const reviewable = !blocked && !hidden && !overBudget && !!selected.size &&
    (family === 'sqlite' ? changes.local : changes.network).size === selected.size;
  const ready = reviewable && (!isTarget || approved);
  const changePending = useCallback((next: boolean) => {
    setPending(next);
    if (next) setSelected(new Set());
  }, [setSelected]);
  function edit(value: SourceFilter, reset = false) {
    setTemplate(value); setSelected(new Set());
    // 编辑条件值时保留仍在使用的异名列。删除字段或换模板后不能让原映射回流。
    const keep = new Set(value.filters.map(rule => rule.column));
    setAliases(previous => reset ? new Map() : new Map([...previous].map(([table, map]) =>
      [table, new Map([...map].filter(([name]) => keep.has(name)))])));
    if (reset) { setRevision(n => n + 1); setPending(false); }
    return true;
  }
  function apply() {
    if (!ready || !scan.currentVersion()) return;
    if (options.family === 'sqlite') {
      options.apply(new Map([...changes.local].map(([table, draft]) => [table, draft && cloneSourceFilter(draft, uid)])));
    } else options.apply(changes.network);
    close(selected);
  }
  return <Modal title={text.open} wide onClose={() => close()}>
    <div className="modal-content transfer-batch-filters">
      <div className="transfer-filter-intro"><span>{text.hint}</span>
        {!stale && <span role="status">{text.loading(scan.rows.length, rows.length)}</span>}
      </div>
      {rows.some(row => row.replacing) && <p className="warning-text">{text.replaceWarning}</p>}
      {stale && <p role="alert">{text.stale}</p>}
      {scan.done && !stale && <>
        <div className="transfer-filter-tools">
          <Field label={text.action}><select aria-label={text.action} value={action} disabled={locked} onChange={event => {
            const next = event.target.value as FilterAction | RangeAction;
            if (fromSource || next === 'source') setAliases(new Map());
            setAction(next); setSelected(new Set());
            if (next !== 'fill' && next !== 'replace') setPending(false);
          }}>{Object.entries(text.actions).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field>
          {useTemplate && <button disabled={locked} onClick={() => edit(emptyTemplate(family === 'sqlite'), true)}>{text.reset}</button>}
        </div>
        {action !== 'fill' && <p className="warning-text">{fromSource ? range.sourceHint :
          action === 'whole' ? range.wholeWarning : clearing ? text.clearWarning : text.overwrite}</p>}
        {useTemplate && (isSqliteFilter(template) ? <SqliteTableFilters names={columns} title={text.template} mode={template.mode}
          filters={template.filters} disabled={locked} current={scan.currentVersion} id={uid} enabledHint={template.filters.length ? sqlite.typesHint : text.enable}
          onMode={mode => edit({ ...template, mode })} onFilters={update => edit({ ...template, filters: update(template.filters) })}/>
          : <TableFilterPanel key={revision} columns={columns} filters={template.filters} mode={template.mode} disabled={locked}
            onPendingChange={changePending} applyOnInputEnter multilineScalar
            onModeChange={mode => edit({ ...template, mode })} onFiltersChange={filters => edit({ ...template, filters })}/>)}
        {pending && <p className="warning-text">{text.pending}</p>}
        <div className="transfer-filter-tools">
          <Field label={text.search}><input aria-label={text.search} type="search" value={search}
            onChange={event => setSearch(event.target.value)}/></Field>
          <button disabled={blocked || !available.length} onClick={() =>
            setSelected(new Set([...selected, ...available.map(item => item.row.source)]))}>{text.select}</button>
          <button disabled={!selected.size} onClick={() => setSelected(new Set())}>{text.clear}</button>
        </div>
        {visible.length ? <table><thead><tr><th>{text.table}</th><th>{text.current}</th><th>{text.next}</th></tr></thead>
          <tbody>{visible.map(({ row, names, plan, fields, mapping }) => <tr key={row.source}>
            <td><label><input type="checkbox" aria-label={text.choose(row.source)} disabled={blocked || 'issue' in plan}
              checked={selected.has(row.source)} onChange={event => {
                const next = new Set(selected);
                if (event.target.checked) next.add(row.source); else next.delete(row.source);
                setSelected(next);
              }}/>{row.source} → {row.target || '—'}</label><div className="muted small">{row.policy}</div>
              {fromSource && <><strong>{range.sourceFilter}</strong><Summary value={row.origin} empty={range.noOrigin}/></>}
              {!clearing && !!names.length && !!fields.length && !(action === 'fill' && row.current?.filters.length) && <ColumnChoices>
                {() => fields.map(name => <Field key={name} label={name}><select disabled={blocked} aria-label={text.change(row.source, name)}
                  value={mapping?.get(name) ?? (names.includes(name) ? name : '')}
                  onChange={event => {
                    const map = new Map(aliases.get(row.source));
                    map.set(name, event.target.value);
                    setAliases(new Map(aliases).set(row.source, map)); setSelected(new Set());
                  }}>
                  <option value="" disabled>{text.chooseColumn}</option>
                  {names.map(column => <option key={column} value={column}>{column}</option>)}
                </select></Field>)}
              </ColumnChoices>}
            </td>
            <td><Summary value={row.current} empty={!isTarget ? text.empty : row.scope === 'all' ? range.whole :
              row.scope === 'filtered' ? range.missingFilter : range.required}/>
              {useTemplate && !!row.current?.filters.length && <button aria-label={text.copyFrom(row.source)}
                disabled={locked} onClick={() => row.current && edit(cloneSourceFilter(row.current, uid), true)}>{text.copy}</button>}
            </td>
            <td>{'issue' in plan ? <span className="muted">{plan.issue}</span> :
              <Summary value={plan.next} empty={isTarget ? range.whole : text.empty}/>}</td>
          </tr>)}</tbody></table> : <p>{text.none}</p>}
        {!!hidden && <p className="warning-text">{text.hidden(hidden)} <button onClick={() => setSearch('')}>{text.show}</button></p>}
        {overBudget && <p role="alert">{text.budget}</p>}
        {isTarget && reviewable && <label className="transfer-range-review warning-text">
          <input type="checkbox" checked={approved} onChange={event => setApproved(event.target.checked)}/>
          {action === 'whole' ? range.approveWhole(selected.size) : range.approve(selected.size)}
        </label>}
      </>}
    </div>
    <footer className="modal-footer transfer-filter-footer">
      <span role="status">{text.summary(selected.size, plans.filter(item => 'next' in item.plan).length)}</span>
      <button onClick={() => close()}>{text.cancel}</button>
      <button className="primary" disabled={!ready} onClick={apply}>{text.apply}</button>
    </footer>
  </Modal>;
}

export function useTransferBatchFilters(options: Options) {
  const text = options.side === 'target' ? range : sourceText;
  const [open, setOpen] = useState(false);
  const [revisions, setRevisions] = useState(new Map<string, number>());
  return {
    button: options.rows.length >= 2 && <button type="button" disabled={options.disabled} onClick={() => setOpen(true)}>{text.open}</button>,
    version: (source: string) => revisions.get(source) ?? 0,
    dialog: open && <TransferBatchFilters options={options} close={changed => {
      // 只重建已改表的逐表编辑器，防止仍在编辑的旧下标覆盖刚替换的条件。
      if (changed && (options.family === 'postgresql' || options.side === 'target' && options.family === 'sqlite')) {
        const next = new Map(revisions);
        for (const table of changed) next.set(table, (next.get(table) ?? 0) + 1);
        setRevisions(next);
      }
      setOpen(false);
    }}/>,
  };
}
