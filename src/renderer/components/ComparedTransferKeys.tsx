import { useState } from 'react';
import type { ComparePair, CompareScope, DataCompareBatchConfiguration } from '../../shared/dataCompareBatch';
import { comparedTransferDraft, resolveComparedTransferKey, type ComparedTransferDraft, type ComparedTransferKey,
  type ComparedWriteMode } from '../comparedTableTransfer';
import { readCompareIndexKeys, readDataCompareDirectory, type CompareIndexKey } from '../dataCompareFields';
import { errorMessage, invoke } from '../lib';
import { dataCompareBatchZh as batch, keyedTransferZh as text } from '../locales/dataCompareBatch.zh-CN';
import { ErrorBox, Field, Modal } from './ui';
import { useBatchPairScan } from './useBatchPairScan';

/** 只读目录。SQLite 比较可使用的索引范围更宽，写入候选必须来自传输目录。 */
async function readPair({ family, source, target }: DataCompareBatchConfiguration, pair: ComparePair, current: () => boolean) {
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
  return resolveComparedTransferKey(pair, left.keys.find(key => key.primary)?.columns ?? [], right.keys);
}

function KeyReview({ input, cancel, open }: {
  input: DataCompareBatchConfiguration; cancel(): void; open(draft: ComparedTransferDraft): void;
}) {
  const [mode, setMode] = useState<ComparedWriteMode>('merge');
  const [error, setError] = useState('');
  const { panel, rows, count, done, stale, currentVersion } = useBatchPairScan(input, input.pairs,
    (pair, current) => readPair(input, pair, current));
  const ready = rows.filter((row): row is ComparedTransferKey => 'key' in row);
  const valid = done && ready.length === count;
  function submit() {
    if (!valid || !currentVersion()) return;
    try { open(comparedTransferDraft(input, { mode, rows: ready })); }
    catch (reason) { setError(errorMessage(reason)); }
  }
  return <Modal title={text.open} wide onClose={cancel}>
    <div className="modal-content sqlite-data-compare">
      <section ref={panel} className="batch-subset" tabIndex={-1}>
        <Field label={text.mode}>
          <select aria-label={text.mode} value={mode} onChange={event => { setMode(event.target.value as ComparedWriteMode); setError(''); }}>
            {Object.entries(text.modes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </Field>
        <p>{text.scope}</p>
        {stale ? <ErrorBox message={text.stale}/> : <>
          <div role="status">{text.progress(rows.length, count, ready.length)}</div>
          <div className="batch-key-list"><table aria-label={text.table}>
            <thead><tr><th>{text.pair}</th><th>{text.fields}</th><th>{text.index}</th><th>{text.range}</th></tr></thead>
            <tbody>{rows.map(row => {
              const { pair } = row;
              return <tr key={pair.source}>
                <td>{pair.source} → {pair.target}</td>
                {'error' in row ? <td colSpan={2} className="warning-text">{row.error}</td> : <>
                  <td>{row.key.columns.map(name => <div key={name}>{pair.mapping?.find(field => field.target === name)?.source ?? name} → {name}</div>)}</td>
                  <td>{row.key.primary ? text.primary : text.unique(row.key.name)}</td>
                </>}
                <td>{pair.filter ? text.filtered(pair.filter.column) : text.entire}</td>
              </tr>;
            })}</tbody>
          </table></div>
          {done && !valid && <p className="warning-text">{text.blocked}</p>}
          <ErrorBox message={error}/>
        </>}
      </section>
    </div>
    <footer className="modal-footer">
      <button type="button" onClick={cancel}>{batch.backToDataComparison}</button>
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
