import { useEffect, useRef, useState } from 'react';
import type { CompareScope } from '../../shared/dataCompareBatch';
import { errorMessage, invoke, uid } from '../lib';
import { tablePairRulesZh as common } from '../locales/tablePairRules.zh-CN';
import { transferNamesZh as text } from '../locales/transferBatchNames.zh-CN';
import { useWorkspace } from '../store';
import { emptyTablePairRules } from '../tablePairRules';
import { editTransferName, reviewTransferNames, suggestTransferName,
  type NameEdits, type NewDestination, type TransferNames } from '../transferBatchNames';
import { ErrorBox, Field, Modal } from './ui';
import '../transferBatchColumns.css';

type Options = TransferNames & {
  source: CompareScope; target: CompareScope; disabled: boolean; apply(changes: NameEdits): void;
};
const fields = ['sourcePrefix', 'sourceSuffix', 'targetPrefix', 'targetSuffix'] as const;
const caption = ({ schema, name }: NewDestination) => (schema ? schema + ' / ' : '') + (name || '—');

/** 通过既有只读入口核对完整目标名称，包含未出现在普通表列表中的视图和其他占用对象。 */
async function readOccupied({ family, target }: Options, occupiedNames: string[], taskId: string) {
  if (family === 'sqlite') {
    const result = await invoke('sqlite.tableTransfer.dependencies', { connectionId: target.connectionId, taskId, purpose: 'catalogue' });
    if (result.purpose !== 'catalogue') throw Error(text.stale);
    return result.entries.map(item => item.name);
  }
  const input = { connectionId: target.connectionId, database: target.database, taskId, occupiedNames };
  const items = family === 'postgresql' ? await invoke('postgres.structureCompare.catalogue', input)
    : await invoke('mysql.schemaCompare.catalogue', input);
  return items.map(item => item.name);
}

function TransferBatchNames({ options, close }: { options: Options; close(): void }) {
  const { family, source, target, rows, reserved, schemas } = options;
  const versions = useWorkspace(state => state.connectionVersions);
  const signature = (all: typeof versions) => JSON.stringify([family, source, target, rows, reserved, schemas,
    all[source.connectionId] ?? 0, all[target.connectionId] ?? 0]);
  const [snapshot] = useState(() => signature(versions));
  const stale = options.disabled || snapshot !== signature(versions);
  const [rules, setRules] = useState(emptyTablePairRules);
  const [search, setSearch] = useState(''), [kind, setKind] = useState('');
  const [edits, setEdits] = useState<NameEdits>(new Map());
  const [occupied, setOccupied] = useState<string[]>();
  const [checking, setChecking] = useState(false), [error, setError] = useState('');
  const task = useRef<string | undefined>(undefined);
  const initial = useRef<HTMLInputElement>(null);
  useEffect(() => () => {
    const taskId = task.current;
    task.current = undefined;
    if (taskId) void invoke('query.cancel', { taskId }).catch(() => undefined);
  }, []);
  const all = reviewTransferNames(options, edits, occupied);
  const issues = all.filter(item => item.issue).length;
  const query = search.trim().toLowerCase();
  const visible = all.filter(({ row }) => (!kind || kind === (row.view ? 'view' : 'table')) &&
    (!query || row.source.toLowerCase().includes(query) || caption(row).toLowerCase().includes(query)))
    .map(item => ({ ...item, proposed: suggestTransferName(item.row, item, rules) }));
  const hidden = edits.size - visible.filter(({ row }) => edits.has(row.source)).length;
  const matches = visible.filter(item => item.proposed !== undefined);
  // 名称未改动时也允许核对，目标对象在外部移除后可原样重查。
  const canCheck = !stale && !checking && !hidden && all.every(item => !item.issue || item.issue === 'occupied');
  const canApply = canCheck && edits.size > 0 && !!occupied && !issues;
  function update(changes: NameEdits) {
    if (task.current || stale) return;
    setEdits(changes); setOccupied(undefined); setError('');
  }
  function fill() {
    let next = edits;
    for (const { row, proposed } of matches) if (proposed) next = editTransferName(next, row, proposed);
    update(next);
  }
  async function check() {
    if (task.current || !canCheck || snapshot !== signature(useWorkspace.getState().connectionVersions)) return;
    const id = task.current = uid();
    setChecking(true); setError(''); setOccupied(undefined);
    try {
      const names = await readOccupied(options, all.map(item => item.full), id);
      if (task.current === id) setOccupied(names);
    } catch (reason) { if (task.current === id) setError(errorMessage(reason)); }
    finally { if (task.current === id) { task.current = undefined; setChecking(false); } }
  }
  function apply() {
    if (!canApply || task.current || snapshot !== signature(useWorkspace.getState().connectionVersions)) return;
    options.apply(edits); close();
  }
  const schemaOptions = schemas?.map(value => <option key={value}>{value}</option>);
  return <Modal title={text.title} onClose={close} initialFocus={initial} wide>
    <div className="modal-content transfer-batch-columns transfer-names" inert={checking}>
      {stale ? <ErrorBox message={text.stale}/> : <>
        <p>{text.hint}</p>
        <div className="batch-key-tools">
          {fields.map(field => <Field key={field} label={common[field]}>
            <input ref={field === 'sourcePrefix' ? initial : undefined} aria-label={common[field]} maxLength={510}
              value={rules[field]} onChange={event => setRules({ ...rules, [field]: event.target.value })}/>
          </Field>)}
          {schemas && <Field label={text.schema}><select aria-label={text.schema} value={rules.targetSchema}
            onChange={event => setRules({ ...rules, targetSchema: event.target.value })}>
            <option value="">{text.keepSchema}</option>{schemaOptions}
          </select></Field>}
        </div>
        <div className="batch-key-tools">
          <Field label={text.search}><input type="search" aria-label={text.search} value={search} onChange={event => setSearch(event.target.value)}/></Field>
          {rows.some(row => row.view) && <Field label={text.kind}><select aria-label={text.kind} value={kind} onChange={event => setKind(event.target.value)}>
            <option value="">{text.all}</option><option value="table">{text.table}</option><option value="view">{text.view}</option>
          </select></Field>}
          <button disabled={!search && !kind} onClick={() => { setSearch(''); setKind(''); }}>{text.show}</button>
          <label><input type="checkbox" checked={rules.ignoreCase}
            onChange={event => setRules({ ...rules, ignoreCase: event.target.checked })}/> {text.ignoreCase}</label>
          <button disabled={!matches.length} onClick={fill}>{text.matches(matches.length)}</button>
        </div>
        <div className="name-list">
          {!visible.length ? <p>{text.empty}</p> : <table aria-label={text.list}>
            <thead><tr><th>{text.source}</th><th>{text.original}</th><th>{text.suggested}</th><th>{text.draft}</th><th>{text.status}</th></tr></thead>
            <tbody>{visible.map(({ row, proposed, schema, name, issue }) => {
              const changed = edits.has(row.source);
              return <tr key={row.source} data-changed={changed}>
                <td><strong>{row.view ? text.view : text.table}</strong>{row.source}</td>
                <td>{caption(row)}</td><td>{proposed ? caption(proposed) : '—'}</td>
                <td>{schemas && <select aria-label={text.schemaFor(row.source)} value={schema ?? ''}
                  onChange={event => update(editTransferName(edits, row, { name, schema: event.target.value }))}>
                  <option value="">—</option>{schemaOptions}
                </select>}
                  <input aria-label={text.nameFor(row.source)} value={name}
                    onChange={event => update(editTransferName(edits, row, { name: event.target.value, schema }))}/>
                </td>
                <td><span className={issue ? 'warning-text' : undefined}>{issue ? issue === 'invalid' ? text.invalid[family] : text.errors[issue]
                  : occupied ? text.free : changed ? text.changed : text.unchanged}</span>
                  {changed && <button onClick={() => update(editTransferName(edits, row, row))}>{text.restore}</button>}</td>
              </tr>;
            })}</tbody>
          </table>}
        </div>
        <ErrorBox message={error || (hidden ? text.hidden(hidden) : issues ? text.issues(issues) : '')}/>
        <p>{occupied && !issues ? text.checked : text.pending}</p>
      </>}
    </div>
    <footer className="modal-footer transfer-columns-footer">
      <span role="status">{text.summary(rows.length, edits.size)}</span>
      <button disabled={!canCheck} onClick={() => void check()}>{checking ? text.checking : text.check}</button>
      <button disabled={!edits.size || checking || stale} onClick={() => update(new Map())}>{text.reset}</button>
      <button onClick={close}>{text.cancel}</button>
      <button className="primary" disabled={!canApply} onClick={apply}>{text.apply}</button>
    </footer>
  </Modal>;
}

export function useTransferBatchNames(options: Options) {
  const [open, setOpen] = useState(false);
  return {
    button: !!options.rows.length && <button type="button" disabled={options.disabled} onClick={() => setOpen(true)}>{text.open}</button>,
    dialog: open && <TransferBatchNames options={options} close={() => setOpen(false)}/>,
  };
}
