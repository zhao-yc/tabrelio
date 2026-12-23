import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { sameCompareScope, type CompareScope } from '../../shared/dataCompareBatch';
import type { ProfileFileSelection } from '../../shared/profileFile';
import { errorMessage, invoke } from '../lib';
import { transferImpactZh as impact } from '../locales/transferBatchImpact.zh-CN';
import { transferModesZh as modes } from '../locales/transferBatchModes.zh-CN';
import { transferProfileTablesZh as text } from '../locales/transferProfileTables.zh-CN';
import { transferStructureZh as common } from '../locales/transferStructure.zh-CN';
import { useWorkspace } from '../store';
import { profileTableConflicts, profileTableList, selectProfileTables } from '../transferProfileTables';
import type { SplitSource } from '../transferSplitProfile';
import { ErrorBox, Field, Modal } from './ui';
import '../transferBatchColumns.css';

export type ProfileTableSelection = { draft: SplitSource; current(): boolean };
type Options = {
  kind: SplitSource['kind']; connections: readonly { id: string; name: string; sqlite?: { readOnly: boolean; filePath?: string } }[];
  target?: CompareScope; disabled?: boolean;
  tables(scope: CompareScope): Promise<string[]>;
  apply(selected: ProfileFileSelection, selection: ProfileTableSelection): Promise<boolean>;
};
type Session = { selected: ProfileFileSelection; applied(notice: string): void };
type Inventory = ReturnType<typeof profileTableList>;

async function read(kind: Options['kind'], selected: ProfileFileSelection): Promise<SplitSource> {
  switch (kind) {
    case 'sqlite': return { kind, configuration: await invoke('sqliteDataTransferProfiles.read', { selected }) };
    case 'postgres_batch': return { kind, configuration: await invoke('postgresBatchDataTransferProfiles.read', { selected }) };
    case 'mysql': return { kind, configuration: await invoke('mysqlDataTransferProfiles.read', { selected }) };
  }
}

/** 只读核对原方案，在使用者明确换库后清空勾选并按新目录重算。关窗和切换后忽略旧请求的回执。 */
function Picker({ options, session, close }: { options: Options; session: Session; close(): void }) {
  const { kind, connections } = options;
  const { selected } = session;
  const versions = useWorkspace(state => state.connectionVersions);
  const [initial] = useState(() => ({ versions, tables: options.tables, target: options.target }));
  const [inventory, setInventory] = useState<Inventory>();
  const [redirect, setRedirect] = useState(false);
  const [directory, setDirectory] = useState<{ left: Set<string>; right: Set<string> }>();
  const [picked, setPicked] = useState(new Set<string>());
  const [search, setSearch] = useState(''), [filter, setFilter] = useState('all');
  const [approved, setApproved] = useState(false);
  const [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const applying = useRef(false), alive = useRef(false);
  useLayoutEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    let active = true;
    void read(kind, selected).then(full => {
      if (active) setInventory(profileTableList(full));
    }).catch(reason => { if (active) setError(errorMessage(reason)); });
    return () => { active = false; };
  }, [kind, selected]);

  const connection = (scope: CompareScope) => connections.find(item => item.id === scope.connectionId);
  const label = (scope: CompareScope) => (connection(scope)?.name ?? scope.connectionId) + ' / ' + scope.database;
  const source = inventory?.source, original = inventory?.target;
  const alternative = initial.target;
  const target = redirect ? alternative : original;
  function writable(scope: CompareScope) {
    const to = connection(scope);
    if (!source || !scope.database || !to || to.sqlite?.readOnly) return false;
    return source.connectionId === scope.connectionId || !to.sqlite?.filePath || to.sqlite.filePath !== connection(source)?.sqlite?.filePath;
  }
  const canSwitch = original && alternative && !sameCompareScope(original, alternative) && writable(alternative);
  const valid = (state: typeof versions) => !!source && !!original && !!target && writable(target) &&
    (!redirect || !!options.target && sameCompareScope(options.target, target)) &&
    [source, original, target].every(side => connection(side) && (initial.versions[side.connectionId] ?? 0) === (state[side.connectionId] ?? 0));
  const stale = !!inventory && !valid(versions);
  const current = () => alive.current && valid(useWorkspace.getState().connectionVersions);
  useEffect(() => {
    if (!source || !target || stale || !inventory?.rows.length) return;
    let active = true;
    const left = initial.tables(source);
    void Promise.all([left, sameCompareScope(source, target) ? left : initial.tables(target)]).then(([a, b]) => {
      if (active) setDirectory({ left: new Set(a), right: new Set(b) });
    }).catch(reason => { if (active) setError(errorMessage(reason)); });
    return () => { active = false; };
  }, [initial, source, target, stale, inventory]);

  const rows = useMemo(() => {
    if (!inventory || !target || !directory) return [];
    const conflict = profileTableConflicts(kind, inventory, target);
    return inventory.rows.map(row => ({ ...row, issue: [
      !directory.left.has(row.source) && text.missingSource, !directory.right.has(row.target) && text.missingTarget,
      conflict(row.target) && text.overlap,
    ].filter(Boolean).join('、') }));
  }, [kind, inventory, target, directory]);
  const needle = search.trim().toLowerCase();
  const visible = rows.filter(row => (filter === 'all' || filter === 'missing' && row.issue || filter === 'available' && !row.issue ||
    filter === 'replace' && (row.mode === 'whole' || row.mode === 'range')) &&
    (!needle || row.source.toLowerCase().includes(needle) || row.target.toLowerCase().includes(needle)));
  const chosen = visible.filter(row => picked.has(row.source));
  const hidden = picked.size - chosen.length, whole = chosen.filter(row => row.mode === 'whole').length;
  const ready = !stale && !busy && !options.disabled && !!chosen.length && !hidden && !chosen.some(row => row.issue) && (!whole || approved);
  function choose(next: Set<string>) {
    setPicked(next); setApproved(false); setError('');
  }
  /** 再读同一修订，随后进入原有的整批目录和字段校验。父窗口只在最后一次核对通过后替换草稿。 */
  async function apply() {
    if (!ready || !target || applying.current || !current()) return;
    applying.current = true; setBusy(true); setError('');
    try {
      const saved = await read(kind, selected);
      if (!current()) throw Error(text.changed);
      const draft = selectProfileTables(saved, chosen, target);
      if (!draft) throw Error(text.invalid);
      if (!await options.apply(selected, { draft, current })) throw Error(text.changed);
      if (alive.current) { session.applied(text.loaded(chosen.length, label(target))); close(); }
    } catch (reason) { if (alive.current) setError(errorMessage(reason)); }
    finally { applying.current = false; if (alive.current) setBusy(false); }
  }
  return <Modal title={text.open} wide onClose={() => { if (!applying.current) close(); }}>
    <div className="modal-content transfer-batch-columns transfer-modes">
      <strong>{text.plan}　{selected.name}</strong>
      <p>{text.hint}</p>
      {source && original && target && <div className="batch-key-tools">
        <strong>{label(source)} → {label(target)}</strong>
        {canSwitch && <Field label={text.destination}><select aria-label={text.destination} value={redirect ? 'current' : 'original'}
          disabled={busy || stale} onChange={event => {
            setRedirect(event.target.value === 'current'); setDirectory(undefined); choose(new Set());
          }}>
          <option value="original">{text.original}　{label(original)}</option>
          <option value="current">{text.current}　{label(alternative)}</option>
        </select></Field>}
      </div>}
      {redirect && <p className="warning-text">{text.redirected}</p>}
      {!!inventory?.omitted && <p>{text.omitted(inventory.omitted)}</p>}
      {stale ? <p role="alert">{text.changed}</p> : directory ? <>
        <div className="batch-key-tools">
          <Field label={common.search}><input type="search" aria-label={common.search} disabled={busy} value={search}
            onChange={event => setSearch(event.target.value)}/></Field>
          <Field label={text.filter}><select aria-label={text.filter} disabled={busy} value={filter}
            onChange={event => setFilter(event.target.value)}>
            {Object.entries(text.filters).map(([value, title]) => <option key={value} value={value}>{title}</option>)}
          </select></Field>
          <button disabled={busy || !visible.some(row => !row.issue && !picked.has(row.source))}
            onClick={() => choose(new Set([...picked, ...visible.filter(row => !row.issue).map(row => row.source)]))}>{text.pick}</button>
          <button disabled={busy || !picked.size} onClick={() => choose(new Set())}>{common.clear}</button>
          <button disabled={busy || !search && filter === 'all'} onClick={() => { setSearch(''); setFilter('all'); }}>{common.reset}</button>
        </div>
        {!!hidden && <p className="warning-text">{common.hidden(hidden)}{' '}
          <button disabled={busy} onClick={() => choose(new Set(chosen.map(row => row.source)))}>{common.only}</button></p>}
        <div className="batch-key-list">
          <table aria-label={text.list}>
            <thead><tr><th>{common.source}</th><th>{common.target}</th><th>{impact.action}</th><th>{text.state}</th></tr></thead>
            <tbody>{visible.map(row => <tr key={row.source}>
              <td><label><input type="checkbox" disabled={busy || !!row.issue} checked={picked.has(row.source)}
                aria-label={text.choose(row.source, row.target)} onChange={event => {
                  const next = new Set(picked);
                  if (event.target.checked) next.add(row.source); else next.delete(row.source);
                  choose(next);
                }}/>{row.source}</label></td>
              <td>{row.target}</td>
              <td>{impact.modes[row.mode]}{row.filtered && <strong>{impact.filtered}</strong>}</td>
              <td className={row.issue ? 'warning-text' : 'muted'}>{row.issue || text.available}</td>
            </tr>)}</tbody>
          </table>
          {!visible.length && <p>{common.empty}</p>}
        </div>
        {!!whole && !hidden && <label><input type="checkbox" checked={approved} disabled={busy}
          onChange={event => setApproved(event.target.checked)}/>{modes.full(whole)}</label>}
      </> : !error && (!inventory || !!inventory.rows.length) && <p role="status">{text.loading}</p>}
      <ErrorBox message={error}/>
    </div>
    <footer className="modal-footer transfer-columns-footer">
      <span role="status">{busy ? text.applying : common.summary(picked.size, inventory?.rows.length ?? 0)}</span>
      <button disabled={busy} onClick={close}>{common.cancel}</button>
      <button className="primary" disabled={!ready} onClick={() => void apply()}>{text.apply}</button>
    </footer>
  </Modal>;
}

export function useTransferProfileTables(options: Options) {
  const [session, setSession] = useState<Session>();
  return {
    action: { label: text.open, disabled: options.disabled, open(selected: ProfileFileSelection, applied: Session['applied']) {
      if (!options.disabled) setSession({ selected, applied });
    } },
    dialog: session && <Picker session={session} options={options} close={() => setSession(undefined)}/>,
  };
}
