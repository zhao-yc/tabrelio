import { useState } from 'react';
import type { CompareScope } from '../../shared/dataCompareBatch';
import { transferModesZh as text } from '../locales/transferBatchModes.zh-CN';
import { transferBatchFiltersZh as common } from '../locales/transferBatchFilters.zh-CN';
import { canSetMode, reviewModes, stageModes, usesMatchKey, type ModeEdits, type TableMode,
  type TransferModes } from '../transferBatchModes';
import { useWorkspace } from '../store';
import { Field, Modal } from './ui';
import '../transferBatchColumns.css';

type Options<M extends TableMode> = TransferModes<M> & {
  source: CompareScope; target: CompareScope; disabled: boolean;
  label(mode: M): string; apply(changes: ModeEdits<M>): void;
};

function effect(mode: TableMode) {
  switch (mode) {
    case 'merge': return text.merge;
    case 'updateExisting': case 'update-existing': return text.update;
    case 'insertMissing': case 'skip-existing': return text.insert;
    case 'append': return text.append;
    case 'structure': case 'schema': case 'create-structure': return text.noData;
    case 'data': case 'all': case 'create-data': return text.data;
  }
}

/** 暂存多个表组的调整。填入后清空本组勾选，应用前须显示全部改动并再次核对整表替换范围。 */
function TransferBatchModes<M extends TableMode>({ options, close }: { options: Options<M>; close(): void }) {
  const { family, source, target, batch, rows, choices, label } = options;
  const versions = useWorkspace(state => state.connectionVersions);
  const signature = (all: typeof versions) => JSON.stringify([family, source, target, batch, rows, choices,
    all[source.connectionId] ?? 0, all[target.connectionId] ?? 0]);
  const [snapshot] = useState(() => signature(versions));
  const [search, setSearch] = useState(''), [filter, setFilter] = useState('');
  const [selected, setSelected] = useState(new Set<string>());
  const [pending, setPending] = useState<ModeEdits<M>>(new Map());
  const [approved, setApproved] = useState(false);
  const review = reviewModes(options, pending, selected, filter, search);
  const { visible, picked, hiddenPicks, hiddenChanges, full } = review;
  const stale = snapshot !== signature(versions);
  const ready = review.ready && !stale && !options.disabled && (!full || approved);
  const selectors = [undefined, ...choices];
  const allowed = selectors.filter(mode => picked.every(({ row }) => canSetMode(options, row, mode)));
  const caption = (mode?: M) => mode ? label(mode) : text.inherit(label(batch));
  const choice = (mode?: M) => <option key={mode ?? 'inherit'} value={mode ?? 'inherit'}>{caption(mode)}</option>;
  const available = visible.filter(item => !item.row.editing);
  function change(sources: Set<string>, value: string) {
    const mode = choices.find(item => item === value);
    if (!mode && value !== 'inherit') return;
    setPending(stageModes(options, pending, sources, mode));
    setSelected(previous => new Set([...previous].filter(name => !sources.has(name))));
    setApproved(false);
  }
  function apply() {
    if (!ready || snapshot !== signature(useWorkspace.getState().connectionVersions)) return;
    options.apply(pending);
    close();
  }
  return <Modal title={text.open} wide onClose={close}>
    <div className="modal-content transfer-batch-columns transfer-modes">
      {stale ? <p role="alert">{text.stale}</p> : <>
        <p>{text.intro}</p>
        <div className="batch-key-tools">
          <Field label={common.search}><input type="search" aria-label={common.search} value={search}
            onChange={event => setSearch(event.target.value)}/></Field>
          <Field label={text.filter}><select aria-label={text.filter} value={filter} onChange={event => setFilter(event.target.value)}>
            <option value="">{text.any}</option><option value="inherited">{text.inherited}</option>
            <option value="fixed">{text.fixed}</option><option value="changed">{text.changed}</option>
            {choices.filter(mode => rows.some(row => (row.mode ?? batch) === mode)).map(choice)}
          </select></Field>
        </div>
        <div className="batch-key-tools">
          <button disabled={!available.length} onClick={() =>
            setSelected(new Set([...selected, ...available.map(({ row }) => row.source)]))}>{text.pick}</button>
          <button disabled={!selected.size} onClick={() => setSelected(new Set())}>{text.clear}</button>
          <Field label={text.set}><select aria-label={text.set} value="" disabled={!picked.length || !!hiddenPicks || !allowed.length}
            onChange={event => change(selected, event.target.value)}>
            <option value="" disabled>{text.choose}</option>{allowed.map(choice)}
          </select></Field>
          <button disabled={!pending.size} onClick={() => {
            setSelected(new Set()); setPending(new Map()); setApproved(false);
          }}>{text.restore}</button>
        </div>
        {!!(hiddenPicks || hiddenChanges) && <p className="warning-text">{text.hidden(hiddenPicks, hiddenChanges)}{' '}
          <button onClick={() => { setFilter(''); setSearch(''); }}>{common.show}</button></p>}
        {!!selected.size && !hiddenPicks && <p role="status">{allowed.length ? text.pending : text.mixed}</p>}
        {visible.length ? <table aria-label={text.list}>
          <thead><tr><th>{text.table}</th><th>{text.current}</th><th>{text.proposed}</th><th>{text.effect}</th></tr></thead>
          <tbody>{visible.map(({ row, changed, override, next, scope, current }) =>
            <tr key={row.source} className={changed ? 'mode-changed' : undefined}>
              <td><label><input type="checkbox" aria-label={text.select(row.source)} checked={selected.has(row.source)}
                disabled={row.editing} onChange={event => {
                  const copy = new Set(selected);
                  if (event.target.checked) copy.add(row.source); else copy.delete(row.source);
                  setSelected(copy);
                }}/>{row.source} → {row.target || text.empty}</label></td>
              <td>{caption(row.mode)}</td>
              <td>{row.editing ? <span className="warning-text">{text.editing}</span> : <>
                <select aria-label={text.row(row.source)} value={override ?? 'inherit'}
                  onChange={event => change(new Set([row.source]), event.target.value)}>
                  {selectors.filter(mode => canSetMode(options, row, mode)).map(choice)}
                </select>
                {changed && <button aria-label={text.undo(row.source)}
                  onClick={() => change(new Set([row.source]), row.mode ?? 'inherit')}>{text.undoLabel}</button>}
              </>}</td>
              <td>{scope ? <span className="warning-text">{scope === 'filtered' ? text.range : text[scope]}</span> : effect(next)}
                {usesMatchKey(next) && <div className="muted">{text.key(row.key)}</div>}
                {row.filtered && <div className="muted">{next === 'schema' || next === 'structure' || next === 'create-structure'
                  ? text.paused : text.filtered}</div>}
                {family === 'postgresql' && row.key?.length && usesMatchKey(current) && !usesMatchKey(next) ?
                  <div className="warning-text">{text.clearKey}</div> : null}
                {family === 'mysql' && current === 'replaceRange' && next !== current && row.targetFiltered &&
                  <div className="warning-text">{text.clearRange}</div>}
              </td>
            </tr>)}</tbody>
        </table> : <p>{common.none}</p>}
        <p>{text.caution}</p>
        {!!full && <label className="warning-text"><input type="checkbox" checked={approved}
          onChange={event => setApproved(event.target.checked)}/>{text.full(full)}</label>}
      </>}
    </div>
    <footer className="modal-footer transfer-columns-footer">
      <span role="status">{text.summary(selected.size, pending.size, rows.length)}</span>
      <button onClick={close}>{text.cancel}</button>
      <button className="primary" disabled={!ready} onClick={apply}>{text.apply}</button>
    </footer>
  </Modal>;
}

export function useTransferBatchModes<M extends TableMode>(options: Options<M>) {
  const [open, setOpen] = useState(false);
  return {
    button: options.rows.length >= 2 &&
      <button type="button" disabled={options.disabled} onClick={() => setOpen(true)}>{text.open}</button>,
    dialog: open && <TransferBatchModes options={options} close={() => setOpen(false)}/>,
  };
}
