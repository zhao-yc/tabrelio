import { useState } from 'react';
import type { DataCompareMapping } from '../../shared/dataCompareMapping';
import { errorMessage } from '../lib';
import type { CompareIndexKey } from '../dataCompareFields';
import { addMatchingFields, copyTransferFields, startingFields, transferProjection, type FieldBindings, type FieldOverride } from '../comparedTransferFields';
import type { KeyReadResult, KeyReviewRow } from '../comparedTransferReview';
import { keyedTransferZh as text, transferFieldsZh as fields } from '../locales/dataCompareBatch.zh-CN';
import { indexKeySelect } from './DataCompareKeyPicker';
import { ErrorBox, Field, Modal } from './ui';

const pageSize = 20;
type View = keyof typeof fields.views;

/** 每次只展开一个来源目录，宽表也无需为每个目标字段创建完整下拉列表。 */
function BindingSource({ name, value, available, editing, edit, set }: {
  name: string; value?: string; available: string[]; editing: boolean; edit(open: boolean): void; set(value: string): void;
}) {
  if (!editing) return <button type="button" className="transfer-source" aria-label={fields.bind(name)}
    onClick={() => edit(true)}>{value ?? fields.unassigned}</button>;
  return <div className="batch-key-tools">
    <select autoFocus aria-label={fields.sourceFor(name)} value={value ?? ''} onChange={event => set(event.target.value)}>
      <option value="">{fields.skip}</option>
      {value && <option value={value}>{value}</option>}
      {available.map(source => <option key={source} value={source}>{source}</option>)}
    </select>
    <button type="button" onClick={() => edit(false)}>{fields.close}</button>
  </div>;
}

export function EditTransferKey({ row, cancel, apply }: {
  row: KeyReviewRow; cancel(): void; apply(patch: FieldOverride): void;
}) {
  const [selected, setSelected] = useState(row.chosen ?? row.original);
  const [bindings, setBindings] = useState(() => startingFields(row, selected));
  const [editing, setEditing] = useState('');
  const [view, setView] = useState<View>('all'), [query, setQuery] = useState(''), [page, setPage] = useState(0);
  const plan = selected && transferProjection(row, selected, bindings);
  const keyNames = new Set(selected?.columns);
  const used = new Set(bindings.values());
  const available = row.sourceNames.filter(name => !used.has(name));
  const names = [...keyNames, ...row.targetNames.filter(name => !keyNames.has(name))];
  const needle = query.toLowerCase();
  const shown = names.filter(name => (view === 'all' || (view === 'key' ? keyNames.has(name) : bindings.has(name) === (view === 'mapped'))) &&
    (!needle || name.toLowerCase().includes(needle) || bindings.get(name)?.toLowerCase().includes(needle)));
  const pages = Math.max(1, Math.ceil(shown.length / pageSize)), current = Math.min(page, pages - 1);
  function update(next: FieldBindings) { setBindings(next); setEditing(''); }
  function selectKey(value: string) {
    const next = value ? row.keys[Number(value)] : undefined;
    setSelected(next); setPage(0); setQuery(''); setView('all');
    update(next ? addMatchingFields(row, bindings, next.columns) : bindings);
  }
  function assign(target: string, source: string) {
    const next = new Map(bindings);
    if (source) next.set(target, source); else next.delete(target);
    update(next);
  }
  return <Modal title={text.change} wide onClose={cancel}>
    <div className="modal-content sqlite-data-compare">
      <section className="batch-subset transfer-key-review">
        <strong>{row.pair.source} → {row.pair.target}</strong>
        {indexKeySelect(text.index, row.keys, selected ? String(row.keys.indexOf(selected)) : '', selectKey, true)}
        <p>{row.pair.mapping ? text.editHint : text.autoHint}</p>
        {selected && <>
          <div className="batch-key-tools">
            <Field label={fields.search}><input aria-label={fields.search} value={query}
              onChange={event => { setQuery(event.target.value); setPage(0); setEditing(''); }}/></Field>
            <Field label={fields.show}><select aria-label={fields.show} value={view}
              onChange={event => { setView(event.target.value as View); setPage(0); setEditing(''); }}>
              {Object.entries(fields.views).map(([name, label]) => <option key={name} value={name}>{label}</option>)}
            </select></Field>
            <button type="button" onClick={() => update(addMatchingFields(row, bindings))}>{fields.matchNames}</button>
            <button type="button" onClick={() => update(new Map([...bindings].filter(([name]) => keyNames.has(name))))}>{fields.keysOnly}</button>
            <button type="button" onClick={() => update(startingFields({ ...row, fields: undefined }, selected))}>{fields.reset}</button>
          </div>
          <p className="muted small">{fields.instructions}</p>
          <div className="batch-key-list" key={current}><table aria-label={text.fields}>
            <thead><tr><th>{text.sourceField}</th><th>{text.targetField}</th><th>{text.role}</th></tr></thead>
            <tbody>{shown.slice(current * pageSize, (current + 1) * pageSize).map(name =>
              <tr key={name}>
                <td><BindingSource name={name} value={bindings.get(name)} available={available} editing={editing === name}
                  edit={open => setEditing(open ? name : '')} set={source => assign(name, source)}/></td>
                <td>{name}</td>
                <td>{keyNames.has(name) ? text.match : bindings.has(name) ? text.data : fields.skip}</td>
              </tr>)}</tbody>
          </table>{!shown.length && <p>{fields.noRows}</p>}</div>
          <div className="batch-key-tools">
            <span role="status">{fields.count(bindings.size, row.targetNames.length)}</span>
            {pages > 1 && <>
              <button type="button" disabled={!current} onClick={() => { setPage(current - 1); setEditing(''); }}>{fields.previous}</button>
              {fields.page(current + 1, pages)}
              <button type="button" disabled={current + 1 === pages} onClick={() => { setPage(current + 1); setEditing(''); }}>{fields.next}</button>
            </>}
          </div>
          {!!available.length && <details><summary>{fields.omitted(available.length)}</summary>{available.join('、')}</details>}
          {plan && 'issue' in plan && <ErrorBox message={plan.issue}/>}
        </>}
      </section>
    </div>
    <footer className="modal-footer">
      <button type="button" onClick={cancel}>{text.cancel}</button>
      <button type="button" className="primary" disabled={!plan || 'issue' in plan || !!editing}
        onClick={() => { if (selected && plan && 'mapping' in plan && !editing) apply({ chosen: selected, fields: plan.mapping }); }}>{text.apply}</button>
    </footer>
  </Modal>;
}

function FieldList({ mapping }: { mapping: DataCompareMapping }) {
  return <details><summary>{fields.pairSummary(mapping.length)}</summary>
    {mapping.map(field => <div key={field.target}>{field.source} → {field.target}{field.key && ' · ' + text.match}</div>)}
  </details>;
}

function copyPreview(row: KeyReadResult, mapping: DataCompareMapping) {
  if ('error' in row) return { error: row.error };
  try {
    const result = copyTransferFields(mapping, row);
    const used = new Set(mapping.map(field => field.source));
    return { row, key: result.chosen, omitted: row.sourceNames.filter(name => !used.has(name)) };
  } catch (reason) { return { error: errorMessage(reason) }; }
}

/** 明确勾选后才覆盖已有字段。索引名和联合键次序由各个接收表自己的目录决定。 */
export function CopyTransferFields({ template, rows, cancel, apply }: {
  template: KeyReviewRow; rows: KeyReadResult[]; cancel(): void; apply(checked: ReadonlySet<KeyReviewRow>): void;
}) {
  const mapping = (template.fields ?? template.pair.mapping)!;
  // 接收表即使无法使用范例，也要展示它本次传输已编辑的配对。
  const [entries] = useState(() => rows.filter(row => row !== template).map(row => ({
    pair: row.pair, current: 'error' in row ? row.pair.mapping : row.fields ?? row.pair.mapping, preview: copyPreview(row, mapping),
  })));
  const eligible = entries.flatMap(({ preview }) => preview.row ? [preview.row] : []);
  const [checked, setChecked] = useState<ReadonlySet<KeyReviewRow>>(new Set());
  const [error, setError] = useState('');
  function toggle(row: KeyReviewRow, selected: boolean) {
    const next = new Set(checked);
    if (selected) next.add(row); else next.delete(row);
    setChecked(next); setError('');
  }
  return <Modal title={fields.copyTitle} wide onClose={cancel}>
    <div className="modal-content sqlite-data-compare">
      <section className="batch-subset transfer-key-review">
        <strong>{fields.template}　{template.pair.source} → {template.pair.target}</strong>
        <FieldList mapping={mapping}/>
        <p>{fields.copyHint}</p>
        <div className="batch-key-tools">
          <span role="status">{fields.selected(checked.size, eligible.length)}</span>
          <button type="button" disabled={!eligible.length} onClick={() => setChecked(new Set(eligible))}>{fields.copyAll}</button>
          <button type="button" disabled={!checked.size} onClick={() => setChecked(new Set())}>{fields.clear}</button>
        </div>
        <div className="batch-key-list">
          <table aria-label={fields.copyTitle}>
            <thead><tr><th>{text.pair}</th><th>{fields.current}</th><th>{fields.proposed}</th></tr></thead>
            <tbody>{entries.map(({ pair, current, preview }) => {
              return <tr key={pair.source}>
                <td><label><input type="checkbox" aria-label={fields.copyTo(pair.source)} disabled={!preview.row}
                  checked={!!preview.row && checked.has(preview.row)}
                  onChange={event => { if (preview.row) toggle(preview.row, event.target.checked); }}/>
                  {pair.source} → {pair.target}</label></td>
                <td>{current ? <FieldList mapping={current}/> : fields.automatic}</td>
                <td>{preview.row ? <>
                  {preview.key.primary ? text.primary : text.unique(preview.key.name)}（{preview.key.columns.join('、')}）
                  {!!preview.omitted.length && <details><summary>{fields.omitted(preview.omitted.length)}</summary>
                    {preview.omitted.join('、')}</details>}
                </> : <span className="warning-text">{preview.error}</span>}</td>
              </tr>;
            })}</tbody>
          </table>
        </div>
        <ErrorBox message={error}/>
      </section>
    </div>
    <footer className="modal-footer">
      <button type="button" onClick={cancel}>{text.cancel}</button>
      <button type="button" className="primary" disabled={!checked.size} onClick={() => {
        try { if (checked.size) apply(checked); }
        catch (reason) { setError(errorMessage(reason)); }
      }}>{fields.copyApply}</button>
    </footer>
  </Modal>;
}
