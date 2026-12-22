import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ComparePair, CompareScope } from '../../shared/dataCompareBatch';
import type { DataCompareMapping } from '../../shared/dataCompareMapping';
import type { DataCompareProfileFamily } from '../../shared/dataCompareProfiles';
import { batchKeyPreview, readBatchKeyPair, suggestBatchKeys, type KeyChoice, type KeyPair } from '../dataCompareBatchKeys';
import { errorMessage } from '../lib';
import { batchKeysZh as text, dataCompareMappingZh as fields } from '../locales/dataCompareMapping.zh-CN';
import { useWorkspace } from '../store';
import { indexKeySelect, KeyPlanSummary } from './DataCompareKeyPicker';
import { ErrorBox } from './ui';

type Ready = KeyPair & { choice: KeyChoice; preview: ReturnType<typeof batchKeyPreview>; checked: boolean };
type Row = Ready | { pair: ComparePair; error: string };
type Props = {
  family: DataCompareProfileFamily; source: CompareScope; target: CompareScope; pairs: ComparePair[];
  apply(selected: Map<ComparePair, DataCompareMapping>): void; cancel(): void;
};

function KeyRow({ row, change }: { row: Ready; change(next: Ready): void }) {
  const { pair, choice, preview } = row;
  // 变更选项后撤下勾选，防止一次应用连带接受刚改动的列顺序或更小的字段范围。
  function adjust(next: Partial<KeyChoice>) {
    const updated = { ...choice, ...next };
    change({ ...row, choice: updated, preview: batchKeyPreview(row, updated), checked: false });
  }
  const select = (side: 'left' | 'right', label: string) => {
    const keys = row[side].keys, key = choice[side];
    return indexKeySelect(label, keys, key ? String(keys.indexOf(key)) : '',
      value => adjust({ [side]: value ? keys[Number(value)] : undefined }));
  };
  return <>
    <label className="check"><input type="checkbox" checked={row.checked} disabled={'issue' in preview}
      aria-label={text.choosePair(pair.source, pair.target)}
      onChange={event => change({ ...row, checked: event.target.checked })}/>
      <strong>{pair.source} → {pair.target}</strong>
    </label>
    {row.left.keys.length || row.right.keys.length ? <>
      <div className="sqlite-data-compare-pair">
        {select('left', fields.sourceKey)}
        {select('right', fields.targetKey)}
      </div>
      <label><input type="checkbox" checked={choice.includeNames}
        onChange={event => adjust({ includeNames: event.target.checked })}/>{fields.includeNames}</label>
      {'issue' in preview && preview.issue === 'choose' ? <div>{text.choose}</div> : <KeyPlanSummary plan={preview}/>}
      {'mapping' in preview && <>
        {preview.keysOnly && <strong>{text.keysOnly}</strong>}
        <details>
          <summary>{preview.omittedLeft.length || preview.omittedRight.length
            ? text.omitted(preview.omittedLeft.length, preview.omittedRight.length) : text.otherFields}</summary>
          <div>{preview.mapping.map(item => item.source + ' → ' + item.target).join('，')}</div>
          {!!preview.omittedLeft.length && <div>{text.leftOut}　{preview.omittedLeft.join('、')}</div>}
          {!!preview.omittedRight.length && <div>{text.rightOut}　{preview.omittedRight.join('、')}</div>}
        </details>
      </>}
    </> : <div>{text.none}</div>}
  </>;
}

/** 只处理没有显式键的表对。用连接版本和表对身份隔离未应用的预览，关闭、换向或失效后丢弃迟到结果。 */
export function DataCompareBatchKeyPicker({ family, source, target, pairs, apply, cancel }: Props) {
  const versions = useWorkspace(state => state.connectionVersions);
  const version = (all: typeof versions) => [all[source.connectionId] ?? 0, all[target.connectionId] ?? 0].join('/');
  const [start] = useState(() => ({ family, source, target, pairs, version: version(versions),
    pending: pairs.filter(pair => !pair.mapping?.some(item => item.key)) }));
  const stale = start.pairs !== pairs || start.source !== source || start.target !== target ||
    start.family !== family || start.version !== version(versions);
  const [rows, setRows] = useState<Row[]>([]);
  const panel = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    panel.current?.focus?.();
    panel.current?.scrollIntoView?.({ block: 'start' });
  }, []);
  useEffect(() => {
    if (stale) return;
    let live = true;
    const current = () => live && start.version === version(useWorkspace.getState().connectionVersions);
    async function scan() {
      for (const pair of start.pending) {
        if (!current()) return;
        let row: Row;
        try {
          const result = await readBatchKeyPair(family, source, target, pair, current);
          if (!result || !current()) return;
          const choice = suggestBatchKeys(result), preview = batchKeyPreview(result, choice);
          row = { ...result, choice, preview, checked: 'mapping' in preview && preview.recommended };
        } catch (reason) {
          if (!current()) return;
          row = { pair, error: errorMessage(reason) };
        }
        setRows(previous => [...previous, row]);
      }
    }
    void scan();
    return () => { live = false; };
  }, [start, stale]);

  const count = start.pending.length;
  const done = rows.length === count;
  const selected = new Map<ComparePair, DataCompareMapping>();
  for (const row of rows) if ('preview' in row && row.checked && 'mapping' in row.preview) selected.set(row.pair, row.preview.mapping);
  const choose = (recommended: boolean) => setRows(previous => previous.map(row => 'preview' in row
    ? { ...row, checked: recommended && 'mapping' in row.preview && row.preview.recommended } : row));
  return <section className="batch-key-panel" aria-label={text.open} ref={panel} tabIndex={-1}>
    <div className="batch-key-tools">
      <strong>{text.open}</strong>
      {stale ? <ErrorBox message={text.changed}/> : <>
        <span role="status">{done ? text.summary(selected.size, count, pairs.length - count) : text.reading(rows.length, count)}</span>
        <button type="button" disabled={!done} onClick={() => choose(true)}>{text.selectRecommended}</button>
        <button type="button" disabled={!done || !selected.size} onClick={() => choose(false)}>{text.deselect}</button>
        <button type="button" className="primary" disabled={!done || !selected.size} onClick={() => {
          if (start.version === version(useWorkspace.getState().connectionVersions)) apply(selected);
        }}>{text.apply}</button>
      </>}
      <button type="button" onClick={cancel}>{text.cancel}</button>
    </div>
    {!stale && <>
      <p className="muted small">{text.hint} {fields.keyRequirement}</p>
      <div className="batch-key-list">
        {rows.map((row, index) => <section className="data-compare-key-picker" key={row.pair.source}
          aria-label={row.pair.source + ' → ' + row.pair.target}>
          {'error' in row ? <><strong>{row.pair.source} → {row.pair.target}</strong><ErrorBox message={row.error}/></>
            : <KeyRow row={row} change={next => setRows(previous => previous.map((item, i) => i === index ? next : item))}/>}
        </section>)}
      </div>
    </>}
  </section>;
}
