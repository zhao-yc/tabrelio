import { useEffect, useRef, useState } from 'react';
import type { FilterMode, FilterRule } from '../../shared/contracts';
import { mysqlDataTransferLimits as limits } from '../../shared/mysqlDataTransfer';
import { postgresMysqlTransferPreviewSchema, postgresMysqlTransferTitle, type PostgresMysqlTransferPreview,
  type PostgresMysqlTransferResult } from '../../shared/postgresMysqlTransfer';
import { errorMessage, invoke, uid } from '../lib';
import { postgresMysqlTransferZh as text } from '../locales/postgresMysqlTransfer.zh-CN';
import { CompareEndpoint } from './ServerDataCompareDialog';
import { TableFilterPanel } from './TableFilterPanel';
import { ErrorBox, Modal } from './ui';
import '../schemaCompare.css';

const blank = { connectionId: '', database: '', table: '' };
type Endpoint = typeof blank;
type Connection = { id: string; name: string };
type Pair = { source: string; target: string; fields: { source: string; target: string }[]; targets: { name: string; type: string }[];
  filters: FilterRule[]; mode: FilterMode };
const scope = ({ connectionId, database }: Endpoint) => ({ connectionId, database });

export function PostgresMysqlTransferDialog({ postgres, mysql, onClose, onCommitted, onBusy }: {
  postgres: readonly Connection[]; mysql: readonly Connection[];
  onClose(): void; onCommitted(id: string): void; onBusy(busy: boolean): void;
}) {
  const [source, setSource] = useState<Endpoint>(blank), [target, setTarget] = useState<Endpoint>(blank);
  const [pairs, setPairs] = useState<Pair[]>([]);
  const [preview, setPreview] = useState<PostgresMysqlTransferPreview>();
  const [result, setResult] = useState<PostgresMysqlTransferResult>();
  const [error, setError] = useState(''), [busy, setBusy] = useState(false), [task, setTask] = useState<string>();
  const active = useRef(false), alive = useRef(true), lease = useRef<string | undefined>(undefined);
  function release() {
    const previewId = lease.current;
    lease.current = undefined;
    if (previewId) void invoke('mysql.dataTransfer.crossRelease', { previewId }).catch(() => undefined);
  }
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; release(); };
  }, []);

  function invalidate() { release(); setPreview(undefined); setResult(undefined); setError(''); }
  async function run(action: () => Promise<void>, taskId?: string) {
    if (active.current) return;
    active.current = true;
    setBusy(true); setTask(taskId); setError(''); onBusy(true);
    try { await action(); }
    catch (reason) { if (alive.current) setError(errorMessage(reason)); }
    finally {
      active.current = false;
      if (alive.current) { setTask(undefined); setBusy(false); onBusy(false); }
    }
  }
  function changeEndpoint(previous: Endpoint, next: Endpoint, change: (value: Endpoint) => void) {
    if (previous.connectionId !== next.connectionId || previous.database !== next.database) {
      invalidate(); setPairs([]);
    }
    change(next);
  }
  function updatePair(targetName: string, change: Partial<Pair>) {
    invalidate();
    setPairs(current => current.map(pair => pair.target === targetName ? { ...pair, ...change } : pair));
    return true;
  }
  function addPair() {
    const taskId = uid();
    void run(async () => {
      const [fields, destination] = await Promise.all([
        invoke('postgres.compareData.catalogue', source), invoke('mysql.dataTransfer.fields', { ...target, taskId }),
      ]);
      if (!alive.current) return;
      if (destination.objectKind !== 'table' || destination.engine.toUpperCase() !== 'INNODB' || !fields.length ||
          !destination.columns.length || destination.columns.length > limits.columns) throw Error(text.invalid);
      const targets = destination.columns.flatMap(column => column.generated ? [] : [{ name: column.name, type: column.type }]);
      const names = new Set(targets.map(column => column.name));
      invalidate();
      setPairs(current => [...current, { source: source.table, target: target.table, targets, mode: 'all', filters: [],
        fields: fields.map(field => ({ source: field, target: names.has(field) ? field : '' })) }]);
    });
  }

  function review() {
    const taskId = uid();
    const parsed = postgresMysqlTransferPreviewSchema.safeParse({ source: scope(source), target: scope(target), taskId,
      tables: pairs.map(pair => ({ source: pair.source, target: pair.target, fields: pair.fields.filter(field => field.target),
        ...(pair.filters.some(rule => rule.enabled !== false) ? { filter: { mode: pair.mode, rules: pair.filters } } : {}) })) });
    if (!parsed.success) { setError(parsed.error.issues[0]?.message || text.invalid); return; }
    invalidate();
    void run(async () => {
      const response = await invoke('mysql.dataTransfer.crossPreview', parsed.data);
      lease.current = response.previewId;
      if (alive.current) setPreview(response);
      else release();
    }, taskId);
  }

  function apply() {
    if (!preview || !lease.current) return;
    if (Date.parse(preview.expiresAt) <= Date.now()) { invalidate(); setError(text.needPreview); return; }
    const previewId = lease.current, taskId = uid();
    void run(async () => {
      setPreview(undefined);
      try {
        const outcome = await invoke('mysql.dataTransfer.crossApply', { source: scope(source), target: scope(target), taskId, previewId, confirmed: true });
        if (alive.current) {
          setResult(outcome);
          if (outcome.status === 'committed') onCommitted(target.connectionId);
        }
      } finally { release(); }
    }, taskId);
  }

  function cancel() {
    if (task) void invoke('query.cancel', { taskId: task }).catch(reason => { if (alive.current) setError(errorMessage(reason)); });
  }
  const close = () => { if (!active.current) onClose(); };
  const canAdd = !!source.table && !!target.table && pairs.length < limits.tables &&
    !pairs.some(pair => pair.target.toLowerCase() === target.table.toLowerCase());
  return <Modal title={postgresMysqlTransferTitle} wide onClose={close}><div className="modal-content schema-compare-content">
    <p>{text.keepExisting}</p>
    <div className="schema-compare-endpoints">
      <CompareEndpoint label={text.source} dialect="postgres" connections={postgres} disabled={busy} value={source}
        change={next => changeEndpoint(source, next, setSource)}/>
      <CompareEndpoint label={text.target} dialect="mysql" connections={mysql} disabled={busy} value={target}
        change={next => changeEndpoint(target, next, setTarget)}/>
    </div>
    <button type="button" disabled={busy || !canAdd} onClick={addPair}>{text.add}</button>
    {!!pairs.length && <fieldset className="schema-compare-results" disabled={busy}><legend>{text.slots}</legend>
      {pairs.map(pair => <details key={pair.target} open><summary>{pair.source} → {pair.target}</summary>
        <table><thead><tr><th>{text.sourceField}</th><th>{text.targetField}</th></tr></thead><tbody>
          {pair.fields.map(field => <tr key={field.source}><td>{field.source}</td><td>
            <select aria-label={pair.target + ' ' + field.source + ' ' + text.targetField} value={field.target} onChange={event => {
              const value = event.target.value;
              updatePair(pair.target, { fields: pair.fields.map(item => item.source === field.source ? { ...item, target: value } : item) });
            }}><option value="">{text.skip}</option>{pair.targets.map(column => <option key={column.name} value={column.name}
              disabled={field.target !== column.name && pair.fields.some(item => item.target === column.name)}>{column.name} ({column.type})</option>)}</select>
          </td></tr>)}
        </tbody></table>
        <details><summary>{text.filter}</summary><TableFilterPanel columns={pair.fields.map(field => field.source)} filters={pair.filters} mode={pair.mode}
          disabled={busy} onFiltersChange={filters => updatePair(pair.target, { filters })} onModeChange={mode => updatePair(pair.target, { mode })}/></details>
        <button type="button" aria-label={text.remove + ' ' + pair.target} onClick={() => { invalidate(); setPairs(current => current.filter(item => item.target !== pair.target)); }}>{text.remove}</button>
      </details>)}
    </fieldset>}
    {preview && <section className="schema-compare-results" aria-label={text.previewTitle}>
      <p>{text.totalRows(preview.records)}</p>
      <table><thead><tr><th>{text.table}</th><th>{text.rows}</th><th>{text.defaults}</th></tr></thead><tbody>
        {preview.tables.map(table => <tr key={table.target}><td>{table.source} → {table.target}</td><td>{table.records}</td><td>{table.defaultFields.join('、')}</td></tr>)}
      </tbody></table>
    </section>}
    {result?.status === 'committed' && <p role="status">{text.committed} · {text.totalRows(result.tables.reduce((sum, item) => sum + item.records, 0))}</p>}
    <ErrorBox message={error || result?.message || ''}/>
  </div><footer className="modal-footer">
    <button type="button" disabled={busy} onClick={close}>{text.close}</button>
    {task && <button type="button" onClick={cancel}>{text.cancel}</button>}
    <button type="button" disabled={busy || !pairs.length} onClick={review}>{busy ? text.working : text.preview}</button>
    {preview && <button type="button" className="primary" disabled={busy || !preview.records} onClick={apply}>{text.apply}</button>}
  </footer></Modal>;
}
