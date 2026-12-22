import { createContext, useContext, useLayoutEffect, useRef, useState } from 'react';
import type { ComparePair, CompareScope, DataCompareBatchConfiguration } from '../../shared/dataCompareBatch';
import { compareRenameSession, mappingUpdateCurrent, matchRenameLink, type MappingUpdate, type RenameLink } from '../compareStructureRenames';
import { readDataCompareFields } from '../dataCompareFields';
import { errorMessage } from '../lib';
import { compareRenamesZh as text } from '../locales/compareStructureRenames.zh-CN';
import { useWorkspace } from '../store';
import type { RenderComparedStructure } from '../structureDataCompare';
import { ErrorBox, Modal } from './ui';
import '../structureBatchRenames.css';

const Comparison = createContext<RenameLink | undefined>(undefined);
export function useComparedRenames(family: DataCompareBatchConfiguration['family'], source: CompareScope, target: CompareScope) {
  return matchRenameLink(useContext(Comparison), family, source, target);
}

type Options = {
  batch: DataCompareBatchConfiguration; pairs: ComparePair[]; render: RenderComparedStructure;
  back(update?: { pairs: ComparePair[]; notice: string }): void;
};

/** 仅在从数据比较进入的这次结构窗口中接收核验结果。关闭时让用户选择是否更新原工作区。 */
export function ComparedStructure({ batch, pairs, render, back }: Options) {
  const versions = (all: Record<string, number>) => [all[batch.source.connectionId] ?? 0, all[batch.target.connectionId] ?? 0].join('/');
  const version = useWorkspace(state => versions(state.connectionVersions));
  const [snapshot] = useState(() => ({ version, pairs, ...compareRenameSession(batch, pairs) }));
  const [review, setReview] = useState<MappingUpdate[]>();
  const [checked, setChecked] = useState(new Set<MappingUpdate>());
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const request = useRef<object | undefined>(undefined);
  const stale = version !== snapshot.version || batch !== snapshot.link.batch || snapshot.pairs.length !== pairs.length ||
    pairs.some(({ source, target, mapping, filter, syncActions }, index) => {
      const old = snapshot.pairs[index];
      return source !== old.source || target !== old.target || mapping !== old.mapping || filter !== old.filter || syncActions !== old.syncActions;
    });
  const invalid = useRef(stale);
  useLayoutEffect(() => { invalid.current = stale; }, [stale]);
  useLayoutEffect(() => () => { request.current = undefined; }, []);
  function closeStructure() {
    const changes = snapshot.updates();
    if (!changes.length) return back();
    setReview(changes); setChecked(new Set(changes));
  }
  function keep() { request.current = undefined; back(); }

  /** 比较期间目录仍可能变化，全部勾选表核对通过后才一次替换。离开窗口即放弃迟到的结果。 */
  async function accept() {
    if (!review || invalid.current || request.current || !checked.size) return;
    const owner = request.current = {};
    const current = () => request.current === owner && !invalid.current &&
      snapshot.version === versions(useWorkspace.getState().connectionVersions);
    const changes = new Map<ComparePair, ComparePair>();
    setBusy(true); setError('');
    try {
      for (const item of review) {
        if (!checked.has(item)) continue;
        if (!current()) return;
        const left = await readDataCompareFields(batch.family, { ...batch.source, table: item.table.source });
        if (!current()) return;
        const right = await readDataCompareFields(batch.family, { ...batch.target, table: item.table.target });
        if (!current()) return;
        if (!mappingUpdateCurrent(item, left, right)) { setError(text.changed(item.table.target)); return; }
        changes.set(item.original, item.next);
      }
      if (current() && changes.size === checked.size) back({
        pairs: snapshot.pairs.map(pair => changes.get(pair) ?? pair), notice: text.updated(changes.size),
      });
    } catch (reason) { if (current()) setError(errorMessage(reason)); }
    finally { if (request.current === owner) { request.current = undefined; setBusy(false); } }
  }
  if (!review) return <Comparison.Provider value={stale ? undefined : snapshot.link}>{render(batch, closeStructure)}</Comparison.Provider>;
  return <Modal title={text.title} wide onClose={keep}>
    <div className="modal-content structure-renames">
      <p>{text.intro}</p>
      <div className="batch-key-tools">
        <button disabled={busy || stale} onClick={() => { setChecked(new Set(review)); setError(''); }}>{text.all}</button>
        <button disabled={busy || stale} onClick={() => { setChecked(new Set()); setError(''); }}>{text.none}</button>
        <span role="status">{text.summary(checked.size)}</span>
      </div>
      <div className="structure-renames-list">
        <table><thead><tr><th>{text.table}</th><th>{text.fields}</th><th>{text.filter}</th></tr></thead>
          <tbody>{review.map(item => <tr key={item.table.source}>
            <td><label><input type="checkbox" aria-label={text.select(item.table.source)} disabled={busy || stale}
              checked={checked.has(item)} onChange={event => {
                const next = new Set(checked);
                if (event.target.checked) next.add(item); else next.delete(item);
                setChecked(next); setError('');
              }}/> {item.table.source} → {item.table.target}</label></td>
            <td>{item.fields.map(field => <div key={field.source}>{field.target} → {field.source}{field.key && ' · ' + text.key}</div>)}</td>
            <td>{item.filter ? item.filter.target + ' → ' + item.filter.source : '—'}</td>
          </tr>)}</tbody>
        </table>
      </div>
      <p>{text.note}</p>
      <ErrorBox message={stale ? text.stale : error}/>
    </div>
    <footer className="modal-footer">
      <button onClick={keep}>{text.keep}</button>
      <button className="primary" disabled={stale || busy || !checked.size} onClick={() => void accept()}>
        {busy ? text.checking : text.apply}
      </button>
    </footer>
  </Modal>;
}
