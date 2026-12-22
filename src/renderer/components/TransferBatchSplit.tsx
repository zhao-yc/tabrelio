import { useState } from 'react';
import type { CompareScope } from '../../shared/dataCompareBatch';
import { transferImpactZh as impact } from '../locales/transferBatchImpact.zh-CN';
import { transferSplitZh as text } from '../locales/transferBatchSplit.zh-CN';
import { impactTotals, type TransferImpact } from '../transferBatchImpact';
import { partitionTransfer, type TransferPairName, type TransferSplit } from '../transferBatchSplit';
import { useWorkspace } from '../store';
import { TransferImpactList } from './TransferBatchImpact';
import { Modal } from './ui';

type Options = {
  source: CompareScope; target: CompareScope; id?: string; rows: TransferImpact[]; pairs: TransferPairName[];
  available: boolean; busy: boolean; reset(): void; advance(remaining: TransferPairName[]): void;
};

/** 用连接版本和预览编号绑定选择。打开期间连接失效时只允许返回原窗口。 */
function SplitPicker({ options, accept, close }: {
  options: Options; accept(part: TransferSplit): void; close(): void;
}) {
  const { source, target, id, rows, pairs } = options;
  const versions = useWorkspace(state => state.connectionVersions);
  const signature = (state: typeof versions) => JSON.stringify([source, target, state[source.connectionId], state[target.connectionId], id, pairs, rows]);
  const [snapshot] = useState(() => signature(versions));
  const [selected, setSelected] = useState(() => new Set(rows.map(row => row.source)));
  const [hidden, setHidden] = useState(false);
  const [approved, setApproved] = useState(false);
  const same = source.connectionId === target.connectionId && source.database.toLowerCase() === target.database.toLowerCase();
  const part = partitionTransfer(pairs, rows, selected, same);
  const stale = !id || !options.available || snapshot !== signature(versions);
  const ready = !options.busy && !stale && !hidden && typeof part !== 'string';
  const current = rows.filter(row => selected.has(row.source));
  return <Modal title={text.open} wide onClose={close}>
    <div className="modal-content">
      {stale ? <p role="alert">{text.stale}</p> : <>
        <p>{text.intro}</p>
        <div className="transfer-impact">
          <TransferImpactList rows={rows} selection={{ selected,
            change: next => { setSelected(next); setApproved(false); },
            filtered: value => { setHidden(value); setApproved(false); },
          }}/>
        </div>
        <p aria-live="polite"><strong>{text.summary(current.length, rows.length - current.length)}</strong></p>
        <p>{text.first} · {impact.total(current.length, impactTotals(current))}</p>
        {typeof part === 'string' && <p className="warning-text">{text[part]}</p>}
        <div><label><input type="checkbox" checked={approved} disabled={!ready}
          onChange={event => setApproved(event.target.checked)}/> {text.confirm}</label></div>
      </>}
    </div>
    <footer className="modal-footer">
      <button onClick={close}>{text.cancel}</button>
      <button className="primary" disabled={!ready || !approved} onClick={() => {
        if (ready && approved && snapshot === signature(useWorkspace.getState().connectionVersions)) accept(part);
      }}>{text.apply}</button>
    </footer>
  </Modal>;
}

function Group({ title, pairs }: { title: string; pairs: TransferPairName[] }) {
  return <div><strong>{title}</strong>
    {pairs.map(pair => <div key={pair.source}>{pair.source} → {pair.target}</div>)}
  </div>;
}

/** 只暂存表对名称。首批写入前保留完整草稿，收到提交回执后仅把未写表交回编辑器。 */
export function useTransferSplit() {
  const [open, setOpen] = useState(false);
  const [part, setPart] = useState<TransferSplit>();
  const [remaining, setRemaining] = useState(0);
  const committed = part?.status === 'committed';
  const locked = !!part && part.status !== 'ready';
  function settle(status: 'committed' | 'unknown') {
    setPart(value => value?.status === 'ready' ? { ...value, status } : value);
  }
  function controls(options: Options) {
    const { rows, id, busy, reset, advance } = options;
    const action = !part && options.available && id && rows.length > 1 &&
      <button type="button" className="transfer-split-open" disabled={busy} onClick={() => setOpen(true)}>{text.open}</button>;
    const dialog = open && <SplitPicker options={options} close={() => setOpen(false)} accept={value => {
      reset(); setPart(value); setOpen(false);
    }}/>;
    const summary = part ? <section className="transfer-impact transfer-split" aria-label={text.plan}>
      <p>{text[part.status === 'ready' ? 'pending' : part.status]}</p>
      <div className="transfer-split-groups">
        <Group title={committed ? text.done : text.first} pairs={part.current}/>
        <Group title={text.later} pairs={part.pending}/>
      </div>
      {part.status !== 'unknown' && <button type="button" disabled={busy} onClick={() => {
        if (busy) return;
        reset();
        if (committed) { advance(part.pending); setRemaining(part.pending.length); }
        setPart(undefined);
      }}>{committed ? text.next : text.restore}</button>}
    </section> : remaining > 0 && <p role="status">{text.followup(remaining)}</p>;
    return { action, dialog, summary };
  }
  return { part, locked, settle, controls, remaining, edited: () => setRemaining(0) };
}
