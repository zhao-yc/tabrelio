import { useState } from 'react';
import type { ComparePair, CompareScope, DataCompareBatchConfiguration } from '../../shared/dataCompareBatch';
import { resolveComparedTransferKey, type ComparedTransferDraft, type ComparedWriteMode } from '../comparedTableTransfer';
import { availableTransferKeys, hasTransferKey, reviewedTransferDraft, transferKeyPlan, type KeyReviewRow } from '../comparedTransferReview';
import { indexKeySelect, KeyPlanSummary } from './DataCompareKeyPicker';
import { readCompareIndexKeys, readDataCompareDirectory, type CompareIndexKey } from '../dataCompareFields';
import { errorMessage, invoke } from '../lib';
import { dataCompareBatchZh as batch, keyedTransferZh as text } from '../locales/dataCompareBatch.zh-CN';
import { ErrorBox, Field, Modal } from './ui';
import { useBatchPairScan } from './useBatchPairScan';

/** 只读目录。SQLite 比较可使用的索引范围更宽，写入候选必须来自传输目录。 */
async function readPair({ family, source, target }: DataCompareBatchConfiguration, pair: ComparePair, current: () => boolean): Promise<KeyReviewRow | undefined> {
  async function read(scope: CompareScope, table: string, destination: boolean) {
    const endpoint = { ...scope, table };
    if (family === 'sqlite') {
      const { columns, sqliteTransferKeys } = await invoke('metadata.tableElements', { ...endpoint, database: 'main', ...(destination && { sqliteTransferKeys: true }) });
      const primary = columns.filter(column => column.primary).map(column => column.name);
      const keys: CompareIndexKey[] = primary.length ? [{ name: '', primary: true, columns: primary }] : [];
      for (const key of sqliteTransferKeys ?? []) keys.push({ ...key, primary: false });
      return { names: columns.map(column => column.name), keys };
    }
    const directory = await readDataCompareDirectory(family, endpoint);
    const keys = current() && (destination || !pair.mapping) ? await readCompareIndexKeys(family, endpoint, directory) : [];
    return { names: directory.names, keys };
  }
  const left = await read(source, pair.source, false);
  if (!current()) return;
  const right = await read(target, pair.target, true);
  if (!current()) return;
  if (pair.mapping?.some(field => !left.names.includes(field.source) || !right.names.includes(field.target))) throw Error(text.missing);
  const row: KeyReviewRow = { pair, sourceNames: left.names, targetNames: right.names,
    sourcePrimary: left.keys.find(key => key.primary)?.columns ?? [], keys: availableTransferKeys(family, right.keys) };
  // 比较键不可写时仍保留目录，让用户在本次传输中明确指定其他目标键。
  try { row.original = resolveComparedTransferKey(pair, row.sourcePrimary, right.keys).key; }
  catch (reason) { row.issue = errorMessage(reason); }
  return row;
}

function EditTransferKey({ row, cancel, apply }: {
  row: KeyReviewRow; cancel(): void; apply(key: CompareIndexKey): void;
}) {
  const [selected, setSelected] = useState(row.chosen);
  const plan = transferKeyPlan(row, selected);
  const original = new Set(row.pair.mapping?.map(field => field.target));
  const used = new Set('mapping' in plan ? plan.mapping.map(field => field.source) : []);
  const omitted = row.sourceNames.filter(name => !used.has(name));
  return <Modal title={text.change} wide onClose={cancel}>
    <div className="modal-content sqlite-data-compare">
      <section className="batch-subset transfer-key-review">
        <strong>{row.pair.source} → {row.pair.target}</strong>
        {indexKeySelect(text.index, row.keys, selected ? String(row.keys.indexOf(selected)) : '',
          value => setSelected(value ? row.keys[Number(value)] : undefined), true)}
        <p>{row.pair.mapping ? text.editHint : text.autoHint}</p>
        <KeyPlanSummary plan={plan} transfer/>
        {'mapping' in plan && <>
          <div className="batch-key-list"><table aria-label={text.fields}>
            <thead><tr><th>{text.sourceField}</th><th>{text.targetField}</th><th>{text.role}</th></tr></thead>
            <tbody>{plan.mapping.map(field => <tr key={field.target}>
              <td>{field.source}</td><td>{field.target}</td>
              <td>{field.key ? text.match : text.data}{row.pair.mapping && !original.has(field.target) && ' · ' + text.added}</td>
            </tr>)}</tbody>
          </table></div>
          {!!omitted.length && <p className="warning-text">{text.omitted}　{omitted.join('、')}</p>}
        </>}
      </section>
    </div>
    <footer className="modal-footer">
      <button type="button" onClick={cancel}>{text.cancel}</button>
      <button type="button" className="primary" disabled={!selected || 'issue' in plan}
        onClick={() => { if (selected && 'mapping' in plan) apply(selected); }}>{text.apply}</button>
    </footer>
  </Modal>;
}

function TargetKey({ row, disabled, edit, reset }: {
  row: KeyReviewRow; disabled: boolean; edit(): void; reset(): void;
}) {
  const key = row.chosen ?? row.original;
  return <>
    <td>{key ? key.columns.map(name =>
      <div key={name}>{row.pair.mapping?.find(field => field.target === name)?.source ?? name} → {name}</div>)
      : <span className="warning-text">{row.issue}</span>}</td>
    <td>
      {key && <div>{key.primary ? text.primary : text.unique(key.name)}</div>}
      {row.chosen && <strong>{text.manual}</strong>}
      <div className="batch-key-tools">
        {row.keys.some(item => item !== key) && <button type="button" disabled={disabled} onClick={edit}>{text.change}</button>}
        {row.chosen && <button type="button" disabled={disabled} onClick={reset}>{text.reset}</button>}
      </div>
    </td>
  </>;
}

function KeyReview({ input, cancel, open }: {
  input: DataCompareBatchConfiguration; cancel(): void; open(draft: ComparedTransferDraft): void;
}) {
  const [mode, setMode] = useState<ComparedWriteMode>('merge');
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<KeyReviewRow>();
  const [excluded, setExcluded] = useState<ReadonlySet<ComparePair>>(new Set());
  const { panel, rows, setRows, count, done, stale, currentVersion } = useBatchPairScan(input, input.pairs,
    (pair, current) => readPair(input, pair, current));
  const selected = rows.filter(row => !excluded.has(row.pair));
  const valid = done && !!selected.length && selected.every(hasTransferKey);
  function include(pair: ComparePair, checked: boolean) {
    const next = new Set(excluded);
    if (checked) next.delete(pair); else next.add(pair);
    setExcluded(next); setError('');
  }
  function change(row: KeyReviewRow, patch: Pick<KeyReviewRow, 'chosen' | 'mode'>) {
    if (!done || !currentVersion()) return;
    setRows(previous => previous.map(item => item === row ? { ...row, ...patch } : item));
    setError(''); setEditing(undefined);
  }
  function submit() {
    if (!valid || !currentVersion()) return;
    try { open(reviewedTransferDraft(input, rows, excluded, mode)); }
    catch (reason) { setError(errorMessage(reason)); }
  }
  if (editing && !stale) return <EditTransferKey row={editing} cancel={() => setEditing(undefined)}
    apply={chosen => change(editing, { chosen })}/>;
  return <Modal title={text.open} wide onClose={cancel}>
    <div className="modal-content sqlite-data-compare">
      <section ref={panel} className="batch-subset transfer-key-review" tabIndex={-1}>
        <Field label={text.mode}>
          <select aria-label={text.mode} value={mode} onChange={event => { setMode(event.target.value as ComparedWriteMode); setError(''); }}>
            {Object.entries(text.modes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </Field>
        <p>{text.scope}</p>
        {stale ? <ErrorBox message={text.stale}/> : <>
          <div className="batch-key-tools">
            <span role="status">{text.progress(rows.length, count, rows.filter(hasTransferKey).length)}</span>
            {count > 1 && <>
              <button type="button" disabled={!done || selected.every(hasTransferKey)} onClick={() => {
                // 排除失败行时保留已经取消勾选的正常表，避免扩大本次写入范围。
                setExcluded(new Set([...excluded, ...selected.filter(row => !hasTransferKey(row)).map(row => row.pair)])); setError('');
              }}>{text.excludeUnmatched}</button>
              <button type="button" disabled={!excluded.size} onClick={() => { setExcluded(new Set()); setError(''); }}>{text.all}</button>
            </>}
          </div>
          <div className="batch-key-list"><table aria-label={text.table}>
            <thead><tr><th>{text.pair}</th><th>{text.fields}</th><th>{text.index}</th><th>{text.range}</th>{count > 1 && <th>{text.mode}</th>}</tr></thead>
            <tbody>{rows.map(row => {
              const { pair } = row;
              const included = !excluded.has(pair);
              return <tr key={pair.source}>
                <td><label>{count > 1 && <input type="checkbox" checked={included} disabled={!done}
                  aria-label={text.include(pair.source, pair.target)} onChange={event => include(pair, event.target.checked)}/>}
                  {pair.source} → {pair.target}</label></td>
                {'error' in row ? <td colSpan={2} className="warning-text">{row.error}</td> :
                  <TargetKey row={row} disabled={!done || !included} edit={() => setEditing(row)} reset={() => change(row, { chosen: undefined })}/>}
                <td>{pair.filter ? text.filtered(pair.filter.column) : text.entire}</td>
                {count > 1 && <td>{!included ? text.excluded : !('error' in row) && <select aria-label={text.override(pair.source)}
                  disabled={!done} value={row.mode ?? ''} onChange={event => change(row, { mode: event.target.value ? event.target.value as ComparedWriteMode : undefined })}>
                  <option value="">{text.follow(text.shortModes[mode])}</option>
                  {Object.entries(text.shortModes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>}</td>}
              </tr>;
            })}</tbody>
          </table></div>
          {done && !valid && <p className="warning-text">{selected.length ? text.blocked : text.empty}</p>}
          <ErrorBox message={error}/>
        </>}
      </section>
    </div>
    <footer className="modal-footer">
      <button type="button" onClick={cancel}>{batch.backToDataComparison}</button>
      {done && count > 1 && <span aria-live="polite">{text.inclusion(selected.length, count)}</span>}
      <button type="button" className="primary" disabled={!valid} onClick={submit}>{text.create}</button>
    </footer>
  </Modal>;
}

/** 保留比较页的编辑状态，直到用户明确创建草稿。关闭核对页会卸载目录扫描。 */
export function useComparedTransferKeys(open: (draft: ComparedTransferDraft) => void) {
  const [input, setInput] = useState<DataCompareBatchConfiguration>();
  const cancel = () => setInput(undefined);
  return { review: input && <KeyReview input={input} cancel={cancel} open={draft => { cancel(); open(draft); }}/>, check: setInput };
}

export function ComparedTransferButtons({ disabled, allowKeys, start }: {
  disabled: boolean; allowKeys: boolean; start(keyed: boolean): void;
}) {
  return <>
    <button type="button" disabled={disabled} onClick={() => start(false)}>{batch.openTransferDraft}</button>
    {allowKeys && <button type="button" disabled={disabled} onClick={() => start(true)}>{text.open}</button>}
  </>;
}
