import { useRef, useState } from 'react';
import type { CompareScope } from '../../shared/dataCompareBatch';
import { dataTransferProfileLimits } from '../../shared/dataTransferProfiles';
import { errorMessage, invoke } from '../lib';
import { fullQueryExportProfilesZh as common } from '../locales/fullQueryExportProfiles.zh-CN';
import { transferImpactZh as impact } from '../locales/transferBatchImpact.zh-CN';
import { transferSplitZh as text } from '../locales/transferBatchSplit.zh-CN';
import { impactTotals, type TransferImpact } from '../transferBatchImpact';
import { partitionTransfer, type TransferPairName, type TransferSplit } from '../transferBatchSplit';
import { differenceSources, matchesSplitPreview, type RenderComparisonSplit, type SplitComparisons } from '../transferComparisonSplit';
import { pendingTransferProfile, type SplitProfile, type SplitSource } from '../transferSplitProfile';
import { useWorkspace } from '../store';
import { TransferImpactList } from './TransferBatchImpact';
import { ErrorBox, Field, Modal } from './ui';

type Options = {
  profile: SplitSource | undefined;
  source: CompareScope; target: CompareScope; id?: string; rows: TransferImpact[]; pairs: TransferPairName[];
  available: boolean; busy: boolean; reset(): void; advance(remaining: TransferPairName[]): void;
};

/** 用连接版本和预览编号绑定选择。打开期间连接失效时只允许返回原窗口。 */
function SplitPicker({ options, review, accept, close }: {
  options: Options; review?: SplitComparisons; accept(part: TransferSplit): void; close(): void;
}) {
  const { source, target, id, rows, pairs } = options;
  const versions = useWorkspace(state => state.connectionVersions);
  const signature = (state: typeof versions) => JSON.stringify([source, target, state[source.connectionId], state[target.connectionId], id, pairs, rows]);
  const [snapshot] = useState(() => signature(versions));
  const [selected, setSelected] = useState(() => review ? differenceSources(review) : new Set(rows.map(row => row.source)));
  const [hidden, setHidden] = useState(false);
  const [approved, setApproved] = useState(false);
  const same = source.connectionId === target.connectionId && source.database.toLowerCase() === target.database.toLowerCase();
  const part = partitionTransfer(pairs, rows, selected, same);
  const stale = !id || !options.available || snapshot !== signature(versions) || !!review && !matchesSplitPreview(rows, review);
  const ready = !options.busy && !stale && !hidden && typeof part !== 'string';
  const current = rows.filter(row => selected.has(row.source));
  const unchecked = review ? current.filter(row => {
    const status = review.get(row.source)?.status;
    return status !== 'same' && status !== 'different';
  }).length : 0;
  return <Modal title={review ? text.byComparison : text.open} wide onClose={close}>
    <div className="modal-content">
      {stale ? <p role="alert">{text.stale}</p> : <>
        <p>{review ? text.comparisonHint : text.intro}</p>
        {review && <p>{text.comparisonNote}</p>}
        <div className="transfer-impact">
          <TransferImpactList rows={rows} selection={{ selected, review,
            change: next => { setSelected(next); setApproved(false); },
            filtered: value => { setHidden(value); setApproved(false); },
          }}/>
        </div>
        <p aria-live="polite"><strong>{text.summary(current.length, rows.length - current.length)}</strong></p>
        <p>{text.first} · {impact.total(current.length, impactTotals(current))}</p>
        {unchecked > 0 && <p className="warning-text">{text.unchecked(unchecked)}</p>}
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

/** 只新增独立方案，重名交给主进程原子拒绝，不更新原方案。 */
function addProfile(name: string, draft: SplitProfile) {
  switch (draft.kind) {
    case 'sqlite': return invoke('sqliteDataTransferProfiles.mutate', { kind: 'add', profile: { name, configuration: draft.configuration } });
    case 'postgres': return invoke('postgresDataTransferProfiles.mutate', { kind: 'add', profile: { name, configuration: draft.configuration } });
    case 'postgres_batch': return invoke('postgresBatchDataTransferProfiles.mutate', { kind: 'add', profile: { name, configuration: draft.configuration } });
    case 'mysql': return invoke('mysqlDataTransferProfiles.mutate', { kind: 'add', profile: { name, configuration: draft.configuration } });
  }
}

type Versions = ReturnType<typeof useWorkspace.getState>['connectionVersions'];
type Pending = { draft: SplitProfile; valid(versions: Versions): boolean; saved?: string };

function SavePending({ pending, pairs, busy, close }: {
  pending: Pending; pairs: TransferPairName[]; busy: boolean; close(saved?: string): void;
}) {
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const active = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const valid = useWorkspace(state => pending.valid(state.connectionVersions));
  const ready = valid && !!name.trim() && !busy && !saving;
  async function save() {
    if (!ready || active.current || !pending.valid(useWorkspace.getState().connectionVersions)) return;
    active.current = true; setSaving(true); setError('');
    try {
      const list = await addProfile(name.trim(), pending.draft);
      if (!list.some(item => item.name === name.trim() && item.revision)) throw Error(text.unconfirmed);
      close(name.trim());
    } catch (reason) { setError(errorMessage(reason)); }
    finally { active.current = false; setSaving(false); }
  }
  return <Modal title={text.save} initialFocus={input} onClose={() => { if (!active.current) close(); }}>
    <div className="modal-content">
      <p>{text.saveHint}</p>
      <div className="transfer-split-groups"><Group title={text.later} pairs={pairs}/></div>
      <Field label={common.name} full><input ref={input} value={name} maxLength={dataTransferProfileLimits.name}
        disabled={saving} onChange={event => { setName(event.target.value); setError(''); }}/></Field>
      <p>{text.load(text.location[pending.draft.kind])}</p>
      <ErrorBox message={valid ? error : text.unavailable}/>
    </div>
    <footer className="modal-footer">
      <button disabled={saving} onClick={() => close()}>{text.cancel}</button>
      <button className="primary" disabled={!ready} onClick={save}>{common.add}</button>
    </footer>
  </Modal>;
}

/** 首批预览会替换整批配置，在分组时单独保留暂缓表快照。仅用户明确另存后才写入本机方案。 */
export function useTransferSplit() {
  const [open, setOpen] = useState(false);
  const [part, setPart] = useState<TransferSplit>();
  const [pending, setPending] = useState<Pending>();
  const [showSave, setShowSave] = useState(false);
  const [remaining, setRemaining] = useState(0);
  const committed = part?.status === 'committed';
  const locked = !!part && part.status !== 'ready';
  function settle(status: 'committed' | 'unknown') {
    setPart(value => value?.status === 'ready' ? { ...value, status } : value);
  }
  function controls(options: Options) {
    const { rows, id, busy, reset, advance } = options;
    const available = !part && options.available && !!id && rows.length > 1;
    const action = available &&
      <button type="button" className="transfer-split-open" disabled={busy} onClick={() => setOpen(true)}>{text.open}</button>;
    function accept(value: TransferSplit) {
      const draft = options.profile && pendingTransferProfile(options.profile, value.pending);
      const ids = [options.source.connectionId, options.target.connectionId];
      const versions = useWorkspace.getState().connectionVersions;
      setPending(draft && { draft, valid: next => ids.every(key => next[key] === versions[key]) });
      reset(); setPart(value); setOpen(false);
    }
    // 取消时保留比较窗口和逐表结果。明确应用后才释放整批预览，仍需逐批预览、确认。
    const fromComparison: RenderComparisonSplit | undefined = available ? (review, cancel, applied) =>
      <SplitPicker options={options} review={review} close={cancel} accept={value => { accept(value); applied(); }}/> : undefined;
    const dialog = open ? <SplitPicker options={options} close={() => setOpen(false)} accept={accept}/> : showSave && pending && part && part.status !== 'unknown' && <SavePending pending={pending} pairs={part.pending} busy={busy}
      close={saved => { if (saved) setPending({ ...pending, saved }); setShowSave(false); }}/>;
    const summary = part ? <section className="transfer-impact transfer-split" aria-label={text.plan}>
      <p>{text[part.status === 'ready' ? 'pending' : part.status]}</p>
      <div className="transfer-split-groups">
        <Group title={committed ? text.done : text.first} pairs={part.current}/>
        <Group title={text.later} pairs={part.pending}/>
      </div>
      {part.status !== 'unknown' && <>
        <div className="transfer-impact-tools">
          <button type="button" disabled={busy} onClick={() => {
            if (busy) return;
            reset();
            if (committed) { advance(part.pending); setRemaining(part.pending.length); }
            setPart(undefined); setPending(undefined); setShowSave(false);
          }}>{committed ? text.next : text.restore}</button>
          {pending && <button type="button" disabled={busy} onClick={() => setShowSave(true)}>{text.save}</button>}
        </div>
        {!pending && <p role="alert">{text.unavailable}</p>}
        {pending?.saved && <p role="status">{text.saved(pending.saved)}{text.load(text.location[pending.draft.kind])}</p>}
      </>}
    </section> : remaining > 0 && <p role="status">{text.followup(remaining)}</p>;
    return { action, dialog, summary, fromComparison };
  }
  return { part, locked, settle, controls, remaining, edited: () => setRemaining(0) };
}
