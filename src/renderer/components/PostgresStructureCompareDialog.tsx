import { useEffect, useRef, useState } from 'react';
import { postgresStructureCompareZh as text, type PostgresStructureCompareInput,
  type PostgresStructureColumnDrop, type PostgresStructureComparison, type PostgresStructureSyncPreview } from '../../shared/postgresStructureCompare';
import { errorMessage, invoke, uid } from '../lib';
import { postgresStructureBatchZh as batchText } from '../locales/postgresStructureBatch.zh-CN';
import { postgresViewCompareZh as viewText } from '../locales/postgresViewCompare.zh-CN';
import { PostgresStructureBatchDialog } from './PostgresStructureBatchDialog';
import { PostgresViewCompareDialog } from './PostgresViewCompareDialog';
import { CompareEndpoint } from './ServerDataCompareDialog';
import { ErrorBox, Field, Modal } from './ui';
import { StructureScriptExport } from './StructureScriptExport';

const pageSize = 25;
type Endpoint = PostgresStructureCompareInput['source'];
type Sides = Pick<PostgresStructureCompareInput, 'source' | 'target' | 'tablePairs'>;
type Props = {
  connections: readonly { id: string; name: string }[];
  onClose(): void;
  onDirtyChange(value: boolean): void;
  onRefresh(id: string): void;
};

function ColumnDropEffects({ drop }: { drop: PostgresStructureColumnDrop }) {
  return <>
    {!!drop.required.length && <p>{text.dropRequired} · {drop.required.join('、')}</p>}
    {!!drop.implicit.length && <p>{text.dropImplicit} · {drop.implicit.join('、')}</p>}
  </>;
}

export function PostgresStructureCompareDialog(props: Props) {
  const [batch, setBatch] = useState<Sides>();
  const [single, setSingle] = useState<Sides>();
  const [views, setViews] = useState<Sides>();
  if (views) return <PostgresViewCompareDialog {...props} initial={views} onBack={() => { setSingle(views); setViews(undefined); }}/>;
  if (batch) return <PostgresStructureBatchDialog {...props} initial={batch} onSingle={sides => { setSingle(sides); setBatch(undefined); }}
  renderPair={(sides, back, invalidate, stage, staged) => <PostgresStructurePairDialog {...props} initial={sides} fixedPair onStage={stage} staged={staged}
      onClose={back} onUncertain={invalidate} onRefresh={connectionId => { invalidate(); props.onRefresh(connectionId); }}/>}/>;
  return <PostgresStructurePairDialog {...props} initial={single} onBatch={setBatch} onViews={setViews}/>;
}

/** 编辑两端或同步选择会清除旧确认。提交期间保留原任务直至取得回执。 */
function PostgresStructurePairDialog({ connections, onClose, onDirtyChange, onRefresh, initial: sides, fixedPair, onBatch, onViews, onUncertain, onStage, staged }: Props & {
  initial?: Sides;
  fixedPair?: boolean;
  onBatch?(sides: Sides): void;
  onViews?(sides: Sides): void;
  onUncertain?(): void;
  onStage?(comparison: string, selected: string[]): void;
  staged?: { comparison: string; selected: string[] };
}) {
  const initial = { connectionId: connections.length === 1 ? connections[0].id : '', database: '', table: '' };
  const [source, setSource] = useState<Endpoint>(sides?.source ?? initial), [target, setTarget] = useState<Endpoint>(sides?.target ?? initial);
  const [report, setReport] = useState<PostgresStructureComparison>();
  const [selected, setSelected] = useState<string[]>([]);
  const [page, setPage] = useState(0);
  const [preview, setPreview] = useState<PostgresStructureSyncPreview>();
  const [confirmation, setConfirmation] = useState('');
  const [running, setRunning] = useState<'read' | 'preview' | 'apply'>();
  const [cancelling, setCancelling] = useState(false), [unknown, setUnknown] = useState(false);
  const [error, setError] = useState(''), [message, setMessage] = useState('');
  const active = useRef<string | undefined>(undefined);
  const busy = !!running;
  useEffect(() => { onDirtyChange(busy); return () => onDirtyChange(false); }, [busy, onDirtyChange]);
  const ready = !!source.table && !!target.table;
  const disabled = busy || unknown;

  function clearPreview() {
    setPreview(undefined); setConfirmation(''); setMessage(''); setError('');
  }
  function changeEndpoint(set: (value: Endpoint) => void, value: Endpoint) {
    if (active.current || unknown) return;
    set(value); setReport(undefined); setSelected([]); setPage(0); clearPreview();
  }
  function pick(id: string, enabled: boolean) {
    if (active.current || unknown || (enabled && selected.length >= 128)) return;
    clearPreview();
    setSelected(current => enabled ? [...current, id] : current.filter(key => key !== id));
  }
  async function run(operation: 'read' | 'preview' | 'apply') {
    if (active.current || unknown || !ready || (operation !== 'read' && (!report || !selected.length)) ||
        (operation === 'apply' && (!preview || preview.confirmation !== confirmation))) return;
    const taskId = uid();
    active.current = taskId;
    setRunning(operation); clearPreview();
    const pair = { source, target, taskId, tablePairs: sides?.tablePairs };
    const input = { ...pair, comparison: report?.stamp ?? '', selected };
    try {
      if (operation === 'read') {
        setReport(undefined); setSelected([]); setPage(0);
        const result = await invoke('postgres.structureCompare.read', pair);
        setReport(result);
        if (staged?.comparison === result.stamp) setSelected(staged.selected);
      } else if (operation === 'preview') setPreview(await invoke('postgres.structureCompare.preview', input));
      else {
        const outcome = await invoke('postgres.structureCompare.apply', { ...input, token: preview!.token, confirmation });
        if (outcome.outcome === 'committed') {
          setMessage(outcome.message); setReport(undefined); setSelected([]);
          onRefresh(target.connectionId);
        } else {
          setUnknown(outcome.outcome === 'unknown'); setError(outcome.message);
          if (outcome.outcome === 'unknown') onUncertain?.();
        }
      }
    } catch (reason) {
      setUnknown(operation === 'apply');
      if (operation === 'apply') onUncertain?.();
      setError((operation === 'apply' ? '请先核对目标结构。' : '') + errorMessage(reason));
    } finally {
      active.current = undefined; setRunning(undefined); setCancelling(false);
    }
  }
  async function cancel() {
    const taskId = active.current;
    if (!taskId || cancelling) return;
    setCancelling(true);
    try { await invoke('query.cancel', { taskId }); }
    catch (reason) { if (active.current === taskId) { setError(errorMessage(reason)); setCancelling(false); } }
  }

  const differences = report?.differences ?? [];
  return <Modal title={text.title} wide onClose={() => { if (!active.current) onClose(); }}>
    <div className="modal-content" aria-busy={busy}>
      <p>{text.direction}</p>
      {fixedPair ? <div className="form-grid">
        {([['source', source], ['target', target]] as const).map(([side, endpoint]) => <div key={side}>
          <strong>{text[side]}</strong><p>{connections.find(item => item.id === endpoint.connectionId)?.name ?? endpoint.connectionId}
            {' / '}{endpoint.database}{'.'}{endpoint.table}</p>
        </div>)}
      </div> : <div className="form-grid">
        <CompareEndpoint label={text.source} connections={connections} disabled={disabled} dialect="postgres" value={source}
          change={value => changeEndpoint(setSource, value)}/>
        <CompareEndpoint label={text.target} connections={connections} disabled={disabled} dialect="postgres" value={target}
          change={value => changeEndpoint(setTarget, value)}/>
      </div>}
      {report && !differences.length && <p>{text.noDiff}</p>}
      {!!differences.length && <>
        <p>{text.selected(selected.length)} · {differences.length} 项差异</p>
        <table>
          <thead><tr><th>{text.select}</th><th>{text.category}</th><th>{text.name}</th><th>{text.operation}</th></tr></thead>
          <tbody>{differences.slice(page * pageSize, (page + 1) * pageSize).map(row => {
            const category = text.categories[row.category];
            return <tr key={row.id}>
              <td>{!row.blocked && <input type="checkbox" aria-label={[category, row.name].filter(Boolean).join(' ')}
                checked={selected.includes(row.id)} disabled={disabled || (selected.length >= 128 && !selected.includes(row.id))}
                onChange={event => pick(row.id, event.target.checked)}/>}</td>
              <td>{category}</td><td>{row.name || '—'}</td>
              <td><details><summary>{row.blocked ?? (row.removal ? text.dropColumn : text.review)}</summary>
                <div className="form-grid"><div><strong>{text.source}</strong><pre className="pg-create-sql">{row.source ?? text.missing}</pre></div>
                  <div><strong>{text.target}</strong><pre className="pg-create-sql">{row.target ?? text.missing}</pre></div></div>
                {row.removal && <ColumnDropEffects drop={row.removal}/>}
                {row.foreignBinding && <p>{text.foreignBinding} · {row.foreignBinding.source} → {row.foreignBinding.target}</p>}
              </details></td>
            </tr>;
          })}</tbody>
        </table>
        {differences.length > pageSize && <div>
          <button disabled={!page} onClick={() => setPage(page - 1)}>上一页</button>
          <span>{page + 1} / {Math.ceil(differences.length / pageSize)}</span>
          <button disabled={(page + 1) * pageSize >= differences.length} onClick={() => setPage(page + 1)}>下一页</button>
        </div>}
      </>}
      {preview && <fieldset>
        <legend>{text.statements}</legend>
        <strong>{preview.confirmation}</strong>
        {!!preview.checkedColumns.length && <p>{text.checkedColumns} · {preview.checkedColumns.join('、')}</p>}
        {!!preview.generationEdits.length && <ul>
          {preview.generationEdits.map(edit => <li key={edit.name}>{edit.name} · {text.generationEffects[edit.effect]}</li>)}
        </ul>}
        {!!preview.columnDrops.length && <>
          <strong>{text.dropStoredValues}</strong>
          <ul>{preview.columnDrops.map(drop => <li key={drop.name}>{drop.name}<ColumnDropEffects drop={drop}/></li>)}</ul>
        </>}
        <pre className="pg-create-sql">{preview.statements.join(';\n\n') + ';'}</pre>
        <StructureScriptExport key={preview.token} disabled={disabled}
          save={() => invoke('postgres.structureCompare.exportSql', { token: preview.token })}/>
        <Field label={text.confirmation}><input aria-label={text.confirmation} value={confirmation} onChange={event => setConfirmation(event.target.value)}/></Field>
      </fieldset>}
      {busy && <p role="status">{running === 'apply' ? text.applying : text.comparing}</p>}
      {message && <p role="status">{message}</p>}
      <ErrorBox message={error}/>
    </div>
    <footer className="modal-footer">
      <button disabled={busy} onClick={onClose}>{fixedPair ? batchText.back : text.close}</button>
      {onBatch && <button disabled={disabled} onClick={() => onBatch({ source, target })}>{batchText.open}</button>}
      {onViews && <button disabled={disabled} onClick={() => onViews({ source, target })}>{viewText.open}</button>}
      {busy && <button disabled={cancelling} onClick={() => void cancel()}>{text.cancel}</button>}
      <button disabled={disabled || !ready} onClick={() => void run('read')}>{text.run}</button>
      <button disabled={disabled || !report || !selected.length} onClick={() => void run('preview')}>{text.preview}</button>
      {onStage && <button disabled={disabled || !report || !selected.length} onClick={() => {
        if (!active.current && report) onStage(report.stamp, selected);
      }}>{batchText.stage}</button>}
      <button className="primary" disabled={disabled || !preview || confirmation !== preview.confirmation} onClick={() => void run('apply')}>{text.apply}</button>
    </footer>
  </Modal>;
}
