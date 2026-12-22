import { useRef, useState } from 'react';
import { commonRenameNames, planRenameReuse, renameChoices, renameExamples, renameSources, setRename, validRenames,
  type RenameEdits, type RenameTable } from '../structureBatchRenames';
import { batchRenamesZh as text } from '../locales/structureBatchRenames.zh-CN';
import { sameStructureScope } from './StructureReportBrowser';
import { ErrorBox, Field, Modal } from './ui';
import '../structureBatchRenames.css';

type Options = {
  scope: readonly unknown[]; enabled: boolean; available: boolean;
  collect(): RenameTable[]; apply(changes: RenameEdits): string | undefined;
};
const options = (names: [string, number][]) => names.map(([name, count]) =>
  <option key={name} value={name}>{text.option(name, count)}</option>);

function reusePreview(proposal: ReturnType<typeof planRenameReuse> | undefined, isExample: boolean) {
  if (!proposal) return text.chooseExample;
  if (isExample) return text.exampleTable;
  if (!Array.isArray(proposal)) return text.reasons[proposal];
  return proposal.map(pair => <div key={pair.source}>{pair.target} → {pair.source}</div>);
}

function RenameDialog({ tables, stale, apply, close }: {
  tables: RenameTable[]; stale: boolean; apply: Options['apply']; close(): void;
}) {
  const initial = useRef<HTMLSelectElement>(null);
  const [sources] = useState(() => renameSources(tables));
  const [source, setSource] = useState(''), [target, setTarget] = useState('');
  const [reuse, setReuse] = useState(false), [template, setTemplate] = useState('');
  const [search, setSearch] = useState(''), [error, setError] = useState('');
  const [changes, setChanges] = useState<RenameEdits>(new Map());
  const examples = renameExamples(tables, changes);
  const example = reuse && examples.find(item => item.table === template);
  const query = search.trim().toLowerCase();
  const visible = tables.filter(item => !query || [item.source, item.target].some(name => name.toLowerCase().includes(query)))
    .map(table => ({ ...renameChoices(table, reuse ? '' : source, changes),
      proposal: example ? planRenameReuse(table, example.pairs, changes) : undefined } as const));
  const hidden = changes.size - visible.filter(row => row.changes.length).length;
  const targets = commonRenameNames(visible.filter(row => !row.current).map(row => row.targets));
  const matches = visible.filter(row => reuse ? Array.isArray(row.proposal) : !row.current && row.targets.includes(target));
  const count = [...changes.values()].reduce((sum, pairs) => sum + pairs.length, 0);
  const update = (next: RenameEdits) => { setChanges(next); setTarget(''); setError(''); };
  function fill() {
    let next = changes;
    for (const row of matches) {
      if (Array.isArray(row.proposal)) {
        for (const pair of row.proposal) next = setRename(next, row.table.source, pair.source, pair.target);
      } else if (!reuse) next = setRename(next, row.table.source, source, target);
    }
    update(next);
  }
  function confirm() {
    if (hidden || stale || !changes.size) return;
    const issue = validRenames(tables, changes) ? apply(changes) : text.invalid;
    if (issue) setError(issue); else close();
  }
  return <Modal title={text.title} onClose={close} initialFocus={initial} wide>
    <div className="modal-content structure-renames">
      {stale ? <ErrorBox message={text.stale}/> : <>
        <p>{text.hint}</p>
        <div className="batch-key-tools">
          <Field label={text.mode}><select aria-label={text.mode} ref={initial} value={reuse ? 'table' : 'column'}
            onChange={event => { setReuse(event.target.value === 'table'); setTarget(''); setTemplate(''); }}>
            <option value="column">{text.byName}</option>
            <option value="table" disabled={!examples.length}>{text.byTable}</option>
          </select></Field>
          {reuse ? <Field label={text.example}><select aria-label={text.example} value={example ? example.table : ''}
            onChange={event => setTemplate(event.target.value)}>
            <option value="">{text.chooseTable}</option>
            {examples.map(item => <option key={item.table} value={item.table}>{item.table}</option>)}
          </select></Field> : <>
          <Field label={text.source}><select aria-label={text.source} value={source}
            onChange={event => { setSource(event.target.value); setTarget(''); }}>
            <option value="">{text.chooseName}</option>{options(sources)}
          </select></Field>
          <Field label={text.target}><select aria-label={text.target} disabled={!targets.length} value={target}
            onChange={event => setTarget(event.target.value)}>
            <option value="">{text.chooseName}</option>{options(targets)}
          </select></Field></>}
          <button disabled={!matches.length} onClick={fill}>{text.fill(matches.length)}</button>
        </div>
        <div className="batch-key-tools">
          <Field label={text.search}><input type="search" aria-label={text.search} value={search}
            onChange={event => { setSearch(event.target.value); setTarget(''); }}/></Field>
          <button disabled={!search} onClick={() => { setSearch(''); setTarget(''); }}>{text.show}</button>
        </div>
        <p>{reuse ? text.reuseTip : sources.length ? text.tip : text.none}</p>
        {example && <div className="rename-template"><strong>{text.template}</strong>
          {example.pairs.map(pair => <span key={pair.source}>{pair.target} → {pair.source}</span>)}</div>}
        <div className="structure-renames-list">
          <table aria-label={text.list}>
            <thead><tr><th>{text.table}</th><th>{reuse ? text.preview : text.field}</th><th>{text.pending}</th></tr></thead>
            <tbody>{visible.map(({ table, problem, targets, current, changes: pairs, proposal }) =>
              <tr key={table.source}>
                <td>{table.source}<br/>→ {table.target}</td>
                <td>{reuse ? reusePreview(proposal, table.source === template) : problem ? text.reasons[problem] :
                  <select aria-label={text.before(table.source)} value={current}
                    onChange={event => update(setRename(changes, table.source, source, event.target.value))}>
                    <option value="">{text.skip}</option>
                    {targets.map(name => <option key={name} value={name}>{name}</option>)}
                  </select>}</td>
                <td>{pairs.map(pair => <div key={pair.source}>
                  <span>{pair.target} → {pair.source}</span>
                  <button aria-label={text.remove(table.source, pair.source)}
                    onClick={() => update(setRename(changes, table.source, pair.source, ''))}>{text.undo}</button>
                </div>)}</td>
              </tr>)}</tbody>
          </table>
          {!visible.length && <p>{text.emptyList}</p>}
        </div>
        <ErrorBox message={hidden ? text.hidden(hidden) : error}/>
        <p>{text.review}</p>
      </>}
    </div>
    <footer className="modal-footer">
      <span role="status">{text.summary(changes.size, count)}</span>
      <button disabled={stale || !count} onClick={() => update(new Map())}>{text.reset}</button>
      <button onClick={close}>{text.cancel}</button>
      <button className="primary" disabled={stale || !count || !!hidden} onClick={confirm}>{text.apply}</button>
    </footer>
  </Modal>;
}

/** 打开时固定比较来源及原勾选。即使同名对象再次比较，也不能接受旧明细中的配对。 */
export function useStructureBatchRenames({ scope, enabled, available, collect, apply }: Options) {
  const [session, setSession] = useState<{ scope: readonly unknown[]; tables: RenameTable[] }>();
  return {
    button: available && <button type="button" disabled={!enabled} onClick={() => setSession({ tables: collect(), scope })}>{text.title}</button>,
    dialog: session && <RenameDialog tables={session.tables} stale={!enabled || !available || !sameStructureScope(session.scope, scope)}
      apply={apply} close={() => setSession(undefined)}/>,
  };
}
