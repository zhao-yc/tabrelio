import { createContext, useContext, useState } from 'react';
import type { CompareScope, DataCompareBatchConfiguration } from '../../shared/dataCompareBatch';
import { dataCompareBatchZh } from '../locales/dataCompareBatch.zh-CN';
import { transferRenamesZh, transferStructureZh as text } from '../locales/transferStructure.zh-CN';
import { comparisonTableBatch, type RenderComparedStructure } from '../structureDataCompare';
import { useWorkspace } from '../store';
import { transferRenameSession, checkTransferRename, type TransferRenames, type TransferStructureRow } from '../transferStructureRenames';
import { StructureRenameReview } from './ComparedStructure';
import { Field, Modal } from './ui';
import '../transferBatchColumns.css';

type Options = {
  family: DataCompareBatchConfiguration['family']; connections: readonly { id: string; name: string }[];
  source: CompareScope; target: CompareScope; rows: TransferStructureRow[];
  disabled: boolean; editing?: boolean; render?: RenderComparedStructure;
  discardPreview(): boolean; returned(notice: string, changes?: TransferRenames): void;
};

const FromTransfer = createContext(false);

export function StructureBackLabel() {
  return useContext(FromTransfer) ? text.back : dataCompareBatchZh.backToDataComparison;
}

// 筛选只保留列名，不把条件值、确认或预览内容传入结构工作区。
const signatureOf = ({ family, source, target, rows }: Options) => JSON.stringify([family, source, target, rows]);

/** 只按现有表名配对。传输预览可能因缺列失败，因此不依赖写入方案已通过字段、筛选或匹配键校验。 */
function Picker({ options, start, close }: {
  options: Options; start(batch: DataCompareBatchConfiguration): void; close(): void;
}) {
  const { family, connections, source, target, rows } = options;
  const versions = useWorkspace(state => state.connectionVersions);
  const signature = (all: typeof versions) => JSON.stringify([signatureOf(options),
    all[source.connectionId] ?? 0, all[target.connectionId] ?? 0]);
  const [snapshot] = useState(() => signature(versions));
  const stale = snapshot !== signature(versions) ||
    ![source, target].every(side => connections.some(profile => profile.id === side.connectionId));
  const [search, setSearch] = useState('');
  const items = rows.map((row, index) => ({ source: row.source, target: row.target, policy: row.policy, index,
    valid: !!row.source && !!row.target && !row.source.includes('\0') && !row.target.includes('\0') &&
      !!comparisonTableBatch(family, source, target, [row]) }));
  const [selected, setSelected] = useState(() => new Set(items.filter(item => item.valid).map(item => item.index)));
  const chosen = items.filter(item => selected.has(item.index));
  const batch = chosen.length && chosen.every(item => item.valid) ? comparisonTableBatch(family, source, target, chosen) : undefined;
  const query = search.trim().toLowerCase();
  const visible = items.filter(item => item.source.toLowerCase().includes(query) || item.target.toLowerCase().includes(query));
  const checked = visible.filter(item => selected.has(item.index));
  const hidden = selected.size - checked.length;
  const ready = !stale && !options.disabled && !options.editing && !hidden && !!batch;
  const label = (endpoint: CompareScope) => (connections.find(item => item.id === endpoint.connectionId)?.name ??
    endpoint.connectionId) + ' / ' + endpoint.database;
  function choose(index: number, include: boolean) {
    const next = new Set(selected);
    if (include) next.add(index); else next.delete(index);
    setSelected(next);
  }
  return <Modal title={text.open} wide onClose={close}>
    <div className="modal-content transfer-batch-columns">
      {stale ? <p role="alert">{text.changed}</p> : <>
        <p>{text.intro}</p>
        <strong>{label(source)} → {label(target)}</strong>
        <div className="batch-key-tools">
          <Field label={text.search}><input type="search" aria-label={text.search} value={search}
            onChange={event => setSearch(event.target.value)}/></Field>
          <button type="button" disabled={!visible.some(item => item.valid && !selected.has(item.index))}
            onClick={() => setSelected(new Set([...selected, ...visible.filter(item => item.valid).map(item => item.index)]))}>{text.pick}</button>
          <button type="button" disabled={!selected.size} onClick={() => setSelected(new Set())}>{text.clear}</button>
          <button type="button" disabled={!search} onClick={() => setSearch('')}>{text.reset}</button>
        </div>
        {!!hidden && <p className="warning-text">{text.hidden(hidden)}{' '}
          <button type="button" onClick={() => setSelected(new Set(checked.map(item => item.index)))}>{text.only}</button></p>}
        <div className="batch-key-list">
          <table aria-label={text.pairs}>
            <thead><tr><th>{text.source}</th><th>{text.target}</th><th>{text.mode}</th></tr></thead>
            <tbody>{visible.map(item => <tr key={item.index}>
              <td><label><input type="checkbox" aria-label={text.choose(item.source, item.target)} disabled={!item.valid}
                checked={selected.has(item.index)} onChange={event => choose(item.index, event.target.checked)}/>{item.source}</label></td>
              <td>{item.target || text.missing}{!item.valid && item.target && <div className="warning-text">{text.invalid}</div>}</td>
              <td>{item.policy}</td>
            </tr>)}</tbody>
          </table>
          {!visible.length && <p>{text.empty}</p>}
        </div>
        {!!chosen.length && !batch && <p role="alert">{text.conflict}</p>}
        <p>{text.caution}</p>
      </>}
    </div>
    <footer className="modal-footer transfer-columns-footer">
      {!stale && <span role="status">{text.summary(chosen.length, rows.length)}</span>}
      <button onClick={close}>{text.cancel}</button>
      <button className="primary" disabled={!ready} onClick={() => {
        if (batch && ready && signature(useWorkspace.getState().connectionVersions) === snapshot) start(batch);
      }}>{text.start}</button>
    </footer>
  </Modal>;
}

/** 选择阶段可无损取消。真正切换工作区时释放旧预览，返回时刷新字段目录，保留用户原有的写入配置。 */
export function useTransferStructure(options: Options) {
  const [opened, setOpened] = useState<'choose' | { session: ReturnType<typeof transferRenameSession>; signature: string }>();
  const { render, disabled, editing, connections, source, target, rows } = options;
  const available = [source, target].every(side => side.database && connections.some(profile => profile.id === side.connectionId));
  const action = render && rows.length > 0 && <button type="button" disabled={disabled || editing || !available}
    title={editing ? text.editing : undefined} onClick={() => setOpened('choose')}>{text.open}</button>;
  const close = () => setOpened(undefined);
  const dialog = opened === 'choose' ? <Picker options={options} close={close} start={batch => {
    if (render && available && options.discardPreview()) {
      setOpened({ session: transferRenameSession(batch, rows), signature: signatureOf(options) });
    }
  }}/> : opened && render && <FromTransfer.Provider value>
    <StructureRenameReview link={opened.session.link} render={render} updates={opened.session.updates}
      changed={!available || !!editing || disabled || opened.signature !== signatureOf(options)}
      validate={(item, current) => checkTransferRename(opened.session.link.batch, item, current)}
      keep={() => { close(); options.returned(text.returned); }}
      accept={selected => {
        close();
        options.returned(transferRenamesZh.updated(selected.length), new Map(selected.map(item => [item.original.source, item])));
      }}/>
  </FromTransfer.Provider>;
  return { action, dialog };
}
