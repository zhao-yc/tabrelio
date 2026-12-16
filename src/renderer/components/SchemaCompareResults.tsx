import { useEffect, useId, useRef, useState } from 'react';
import { schemaCompareLimits, schemaCompareRenameAttributeChoices, type SchemaCompareColumnPair, type SchemaCompareDifference, type SchemaCompareRenameSelection, type SchemaCompareResult } from '../../shared/schemaCompare';
import { schemaCompareZh as labels } from '../locales/schemaCompare.zh-CN';
import { schemaCompareResultsZh as text } from '../locales/schemaCompareResults.zh-CN';
import { defaultEncodingSelection, defaultSchemaCompareResultsFilter, isSchemaCompareSelectable, projectSchemaCompareResults, schemaCompareResultsId, type SchemaCompareCollationChange, type SchemaCompareNameScope, type SchemaCompareResultsFilter, type SchemaCompareResultsSelection, type SchemaCompareSelection } from '../schemaCompareResults';
import { Field } from './ui';
import '../schemaCompareResults.css';

export interface SchemaCompareResultsProps {
  report: SchemaCompareResult;
  selectedIds: readonly string[];
  disabled: boolean;
  syncTriggers?: boolean;
  scope?: SchemaCompareNameScope;
  onSelectionChange(event: SchemaCompareResultsSelection): void;
}

/** 只提供当前比较中的两端独有字段，已配对字段从候选中移除。 */
export function SchemaCompareColumnPairFields({ report, selection, disabled, onChange }: {
  report: SchemaCompareResult; selection: SchemaCompareSelection; disabled: boolean;
  onChange(pairs: SchemaCompareColumnPair[], attributes: SchemaCompareRenameSelection[]): void;
}) {
  const [sourceChoice, setSource] = useState(''), [targetChoice, setTarget] = useState('');
  if (!report.canRenameColumns) return null;
  const pairs = selection.columnPairs ?? [];
  const attributes = selection.renameAttributes ?? [];
  const unmatched = report.rows.filter(row => row.category === 'columns');
  const sources = unmatched.filter(row => row.status === 'added' && !pairs.some(pair => pair.source === row.name));
  const targets = unmatched.filter(row => row.status === 'removed' && !pairs.some(pair => pair.target === row.name));
  const source = sources.find(row => row.name === sourceChoice)?.name ?? sources[0]?.name;
  const target = targets.find(row => row.name === targetChoice)?.name ?? targets[0]?.name;
  if (!pairs.length && (!source || !target)) return null;
  return <fieldset disabled={disabled}>
    <legend>{labels.renameColumns}</legend>
    <p>{labels.renameDescription}</p>
    {!!pairs.length && <ul>{pairs.map(pair => {
      const selected = attributes.find(item => item.name === pair.source)?.attributes ?? [];
      const choices = schemaCompareRenameAttributeChoices(report.renameFacts, pair, selected.includes('type'));
      return <li key={pair.source}>{pair.target} → {pair.source}{' '}
        <button type="button" onClick={() => onChange(pairs.filter(item => item !== pair), attributes)}>{labels.removeColumnPair(pair.target)}</button>
        {!!choices.length && <div className="inline-field">{choices.map(attribute => <label key={attribute}>
          <input type="checkbox" checked={selected.includes(attribute)} aria-label={labels.renameAttribute(pair.source, attribute)} onChange={event => {
            const next = choices.filter(item => item === attribute ? event.currentTarget.checked : selected.includes(item));
            const remaining = attributes.filter(item => item.name !== pair.source);
            onChange(pairs, next.length ? [...remaining, { name: pair.source, attributes: next }] : remaining);
          }}/>{labels.propertiesMap[attribute]}
        </label>)}</div>}
      </li>;
    })}</ul>}
    {!!source && !!target && <div className="inline-field">
      <Field label={labels.renameSourceColumn}><select aria-label={labels.renameSourceColumn} value={source} onChange={event => setSource(event.currentTarget.value)}>
        {sources.map(row => <option key={row.name} value={row.name}>{row.name}</option>)}
      </select></Field>
      <Field label={labels.renameTargetColumn}><select aria-label={labels.renameTargetColumn} value={target} onChange={event => setTarget(event.currentTarget.value)}>
        {targets.map(row => <option key={row.name} value={row.name}>{row.name}</option>)}
      </select></Field>
      <button type="button" disabled={pairs.length >= schemaCompareLimits.selections || selection.ids.length > 0 && !pairs.length}
        onClick={() => onChange([...pairs, { source, target }], attributes)}>{labels.addColumnPair}</button>
    </div>}
  </fieldset>;
}

export function SchemaCompareCollationFields({ report, selection, disabled, onChange }: {
  report: SchemaCompareResult; selection: SchemaCompareSelection; disabled: boolean;
  onChange(change: SchemaCompareCollationChange): void;
}) {
  const { defaultCollationChoices, columnCollationChoices } = report;
  return <>
    {defaultCollationChoices && selection.ids.includes(defaultEncodingSelection) && <Field label={labels.targetDefaultCollation}>
      <select aria-label={labels.targetDefaultCollation} disabled={disabled} value={selection.targetDefaultCollation ?? ''}
        onChange={event => onChange({ kind: 'default', value: event.currentTarget.value })}>
        <option value="">{labels.chooseDefaultCollation(defaultCollationChoices.source.collation)}</option>
        {defaultCollationChoices.targets.map(collation => <option key={collation} value={collation}>{collation}</option>)}
      </select>
    </Field>}
    {columnCollationChoices?.columns.filter(({ name }) => selection.ids.includes(schemaCompareResultsId({ category: 'columns', name })))
      .map(({ name, source, current }) => <Field key={name} label={labels.targetColumnCollation(name)}>
        <select aria-label={labels.targetColumnCollation(name)} disabled={disabled} value={selection.targetColumnCollations?.get(name) ?? ''}
          onChange={event => onChange({ kind: 'column', name, value: event.currentTarget.value })}>
          <option value="">{labels.chooseDefaultCollation(source.collation)}</option>
          {columnCollationChoices.targetsByCharset[source.charset]
            ?.filter(collation => source.charset !== current.charset || collation !== current.collation)
            .map(collation => <option key={collation} value={collation}>{collation}</option>)}
        </select>
      </Field>)}
  </>;
}

/** 原定义仅在用户展开时挂载，React 按文本转义，NULL 字面值不会与缺失定义混淆。 */
function Definitions({ row }: { row: SchemaCompareDifference }) {
  const [expanded, setExpanded] = useState(false), id = useId();
  return <><button type="button" aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded(value => !value)}>{expanded ? text.collapse : text.expand}</button>
    {expanded && <div id={id} className="schema-compare-result-definitions" role="group" aria-label={`${text.definitions} ${row.name}`}>
      {([[labels.sourceDefinition, row.source], [labels.targetDefinition, row.target]] as const).map(([title, definition]) => <section key={title}>
        <strong>{title}</strong>
        {definition?.triggerContext && <ul>{Object.entries(definition.triggerContext).map(([key, value]) =>
          <li key={key}>{labels.propertiesMap['trigger.' + key]} {value || '—'}</li>)}</ul>}
        <pre>{definition?.triggerContext && !definition.rawSql ? labels.unknown : definition?.rawSql ?? labels.absent}</pre>
      </section>)}
    </div>}</>;
}

/** 报告切换时重建筛选及展开状态；选择由父级持有，并随原快照提交增量意图。 */
export function SchemaCompareResults(props: SchemaCompareResultsProps) {
  return <Results key={props.report.snapshotId} {...props}/>;
}

/** 当前渲染绑定同时约束筛选和选择事件，旧报告、旧筛选与卸载后的回调均失效。 */
function Results({ report, selectedIds, disabled, syncTriggers, scope, onSelectionChange }: SchemaCompareResultsProps) {
  const [filter, setFilter] = useState<SchemaCompareResultsFilter>(defaultSchemaCompareResultsFilter);
  const live = useRef<object | null>(null), mounted = useRef(true), binding = {};
  live.current = binding;
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; live.current = null; }; }, []);
  const current = () => mounted.current && live.current === binding;
  const view = projectSchemaCompareResults(report, filter, selectedIds, scope), selected = new Set(selectedIds);
  const visibleSelectableIds = view.rows.filter(row => isSchemaCompareSelectable(row, syncTriggers)).map(schemaCompareResultsId);
  const selectVisibleIds = [...new Set([...selectedIds, ...visibleSelectableIds])];
  const selectedVisibleIds = visibleSelectableIds.filter(id => selected.has(id));
  /** 所有筛选入口只改显示；晚到的输入不能使用新报告或新筛选的上下文。 */
  function changeFilter(next: SchemaCompareResultsFilter): void { if (current()) setFilter(next); }
  /** 清除携带本次隐藏集合，父级仍需活读当前快照；不会回传整份旧选择覆盖新状态。 */
  function select(event: SchemaCompareResultsSelection): void { if (current() && !disabled) onSelectionChange(event); }
  return <section aria-label={text.filters} className="schema-compare-filter-panel">
    <div className="schema-compare-result-filters">
      <label>{text.category}<select aria-label={text.category} value={filter.category} onChange={event => changeFilter({ ...filter, category: event.currentTarget.value as SchemaCompareResultsFilter['category'] })}>
        <option value="all">{text.allCategories}</option>{Object.entries(labels.categories).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
      </select></label>
      <label>{text.status}<select aria-label={text.status} value={filter.status} onChange={event => changeFilter({ ...filter, status: event.currentTarget.value as SchemaCompareResultsFilter['status'] })}>
        <option value="differences">{text.differences}</option><option value="all">{text.allStatuses}</option>{Object.entries(labels.statuses).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
      </select></label>
      <label>{text.name}<input type="search" aria-label={text.name} title={text.searchHint} value={filter.name} onChange={event => changeFilter({ ...filter, name: event.currentTarget.value })}/></label>
      <button type="button" onClick={() => changeFilter(defaultSchemaCompareResultsFilter)}>{text.reset}</button>
    </div>
    <p role="status" aria-live="polite">{text.count(view.rows.length, view.total)} · {text.selectedCount(selectedIds.length)}{selectedIds.length >= schemaCompareLimits.selections && ` · ${text.selectionLimit(schemaCompareLimits.selections)}`}</p>
    {visibleSelectableIds.length > 0 && <><button type="button" disabled={disabled || selectVisibleIds.length > schemaCompareLimits.selections || visibleSelectableIds.every(id => selected.has(id))} onClick={() => select({ snapshotId: report.snapshotId, kind: 'selectVisible', ids: visibleSelectableIds })}>{text.selectVisible}</button><button type="button" disabled={disabled || selectedVisibleIds.length === 0} onClick={() => select({ snapshotId: report.snapshotId, kind: 'clearVisible', ids: selectedVisibleIds })}>{text.clearVisible}</button></>}
    {view.hiddenSelectedIds.length > 0 && <div className="schema-compare-hidden-selection" role="status"><strong>{text.hidden(view.hiddenSelectedIds.length)}</strong><button type="button" disabled={disabled} onClick={() => select({ snapshotId: report.snapshotId, kind: 'clearHidden', ids: view.hiddenSelectedIds })}>{text.clearHidden}</button></div>}
    {view.rows.length === 0 ? <p>{view.total ? text.noMatch : text.noRows}</p> : <div className="schema-compare-results"><table><thead><tr><th>{labels.select}</th><th>{labels.category}</th><th>{labels.name}</th><th>{labels.status}</th><th>{labels.properties}</th><th>{labels.detail}</th></tr></thead><tbody>
      {view.rows.map(row => { const id = schemaCompareResultsId(row); return <tr key={id} data-status={row.status}>
        <td><input type="checkbox" aria-label={`${labels.select} ${labels.categories[row.category]} ${row.name}`} disabled={disabled || !isSchemaCompareSelectable(row, syncTriggers)} checked={selected.has(id)} onChange={event => select({ snapshotId: report.snapshotId, kind: 'toggle', id, checked: event.currentTarget.checked })}/></td>
        <td>{labels.categories[row.category]}</td><td><code>{JSON.stringify(row.name)}</code></td><td>{labels.statuses[row.status]}</td>
        <td>{row.changedProperties.map(key => labels.propertiesMap[key] ?? key).join('、')}{row.reasons.length > 0 && <ul aria-label={labels.reasons}>{row.reasons.map((reason, index) => <li key={index}>{reason}</li>)}</ul>}</td>
        <td><Definitions row={row}/></td>
      </tr>; })}
    </tbody></table></div>}
  </section>;
}
