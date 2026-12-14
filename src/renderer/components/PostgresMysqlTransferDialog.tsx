import { useEffect, useRef, useState } from 'react';
import type { FilterMode, FilterRule } from '../../shared/contracts';
import type { FileImportConflictCounts } from '../../shared/fileImportConflict';
import { mysqlDataTransferLimits as limits } from '../../shared/mysqlDataTransfer';
import { mysqlBackupTableName } from '../../shared/mysqlDatabaseBackup';
import { postgresNewIdentifier } from '../../shared/postgresCreateTable';
import { postgresIdentifier, postgresRelationName } from '../../shared/postgresSql';
import { crossTransferCreatesTable, crossTransferUsesKey, mysqlPostgresTransferPreviewSchema, mysqlPostgresTransferTitle, postgresMysqlTransferPreviewSchema,
  postgresMysqlTransferTitle, type MysqlPostgresTransferMode, type PostgresMysqlTransferPreview,
  type PostgresMysqlTransferResult } from '../../shared/postgresMysqlTransfer';
import type { PostgresStructureResult } from '../../shared/postgresStructure';
import { errorMessage, invoke, uid } from '../lib';
import { postgresMysqlTransferZh as text } from '../locales/postgresMysqlTransfer.zh-CN';
import { CompareEndpoint } from './ServerDataCompareDialog';
import { TableFilterPanel } from './TableFilterPanel';
import { ErrorBox, Field, Modal } from './ui';
import '../schemaCompare.css';

const blank = { connectionId: '', database: '', table: '' };
type Endpoint = typeof blank;
type Connection = { id: string; name: string };
type Key = { name: string; columns: string[] };
type Pair = { source: string; target: string; fields: { source: string; target: string }[]; targets: { name: string; type: string }[];
  filters: FilterRule[]; mode: FilterMode; destination: MysqlPostgresTransferMode; keys: Key[]; selectedKey?: string };
const scope = ({ connectionId, database }: Endpoint) => ({ connectionId, database });
const modeText: Record<MysqlPostgresTransferMode, string> = { append: text.append, create: text.create, 'create-structure': text.createStructure,
  merge: text.merge, 'update-existing': text.update, 'skip-existing': text.insertMissing };

/** 依据已读取的结构给出候选键，最终可写性随预览在 PostgreSQL 目录中核对。 */
function matchingKeys(table: PostgresStructureResult): Key[] {
  const nonNull = new Set(table.columns.filter(column => !column.nullable && !column.generation).map(column => column.name));
  return table.indexes.flatMap(index => {
    if (!index.unique || !index.valid || !index.ready || index.method !== 'btree' ||
      table.constraints.some(constraint => constraint.name === index.constraint && constraint.deferrable)) return [];
    const columns = index.parts?.filter(part => part.key).map(part => part.column);
    return columns?.length && columns.every((name): name is string => !!name && nonNull.has(name)) ? [{ name: index.name, columns }] : [];
  });
}

export function PostgresMysqlTransferDialog({ postgres, mysql, onClose, onCommitted, onBusy }: {
  postgres: readonly Connection[]; mysql: readonly Connection[];
  onClose(): void; onCommitted(id: string): void; onBusy(busy: boolean): void;
}) {
  const [source, setSource] = useState<Endpoint>(blank), [target, setTarget] = useState<Endpoint>(blank);
  const [reverse, setReverse] = useState(false);
  const [destination, setDestination] = useState<MysqlPostgresTransferMode>('append');
  const [schemas, setSchemas] = useState<string[]>([]), [schema, setSchema] = useState('');
  const [newName, setNewName] = useState<string>();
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
  const creating = crossTransferCreatesTable(destination);
  useEffect(() => {
    setSchemas([]); setSchema('');
    if (!creating || !reverse || !target.connectionId || !target.database) return;
    let current = true;
    void invoke('postgres.createTable.schemas', scope(target)).then(items => {
      if (current) { setSchemas(items); setSchema(items.includes('public') ? 'public' : items[0] ?? ''); }
    }).catch(reason => { if (current) setError(errorMessage(reason)); });
    return () => { current = false; };
  }, [creating, reverse, target.connectionId, target.database]);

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
      const network = reverse ? source : target, postgres = reverse ? target : source;
      const [mysqlTable, postgresTable] = await Promise.all([
        creating && !reverse ? Promise.resolve(undefined) : invoke('mysql.dataTransfer.fields', { ...network, taskId }),
        creating && reverse ? Promise.resolve(undefined) : reverse ? invoke('postgres.structure.read', postgres) : invoke('postgres.compareData.catalogue', postgres),
      ]);
      if (!alive.current) return;
      if (mysqlTable && (mysqlTable.objectKind !== 'table' || mysqlTable.engine.toUpperCase() !== 'INNODB' || !mysqlTable.columns.length) ||
          postgresTable && !Array.isArray(postgresTable) && !['r', 'p'].includes(postgresTable.kind)) throw Error(text.invalid);
      const fields = Array.isArray(postgresTable) ? postgresTable : mysqlTable?.columns.map(column => column.name) ?? [];
      const catalogue = !postgresTable ? [] : Array.isArray(postgresTable) ? mysqlTable?.columns.filter(column => !column.generated) ?? [] :
        postgresTable.columns.filter(column => !column.generation);
      if (!fields.length || !creating && (!catalogue.length || catalogue.length > limits.columns) || creating && fields.length > limits.columns) throw Error(text.invalid);
      const targets = catalogue.map(({ name, type }) => ({ name, type }));
      const names = new Set(targets.map(column => column.name));
      invalidate();
      const keys = postgresTable && !Array.isArray(postgresTable) ? matchingKeys(postgresTable) : mysqlTable?.transferMatchKeys ?? [];
      setPairs(current => [...current, { source: source.table, target: selectedTarget, targets, destination, mode: 'all', filters: [], keys,
        fields: fields.map(field => ({ source: field, target: creating || names.has(field) ? field : '' })) }]);
    });
  }

  function review() {
    const taskId = uid();
    const draft = { source: scope(source), target: scope(target), taskId,
      tables: pairs.map(pair => ({ source: pair.source, target: pair.target, fields: pair.fields.filter(field => field.target),
        ...(pair.destination !== 'append' ? { mode: pair.destination } : {}),
        ...(pair.selectedKey ? { key: pair.keys.find(key => key.name === pair.selectedKey) } : {}),
        ...(pair.filters.some(rule => rule.enabled !== false) ? { filter: { mode: pair.mode, rules: pair.filters } } : {}) })) };
    const parsed = reverse ? mysqlPostgresTransferPreviewSchema.safeParse({ ...draft, direction: 'mysql-to-postgres' }) :
      postgresMysqlTransferPreviewSchema.safeParse(draft);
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
        const draft = { source: scope(source), target: scope(target), taskId, previewId, confirmed: true as const };
        const outcome = await invoke('mysql.dataTransfer.crossApply', reverse ? { ...draft, direction: 'mysql-to-postgres' } : draft);
        if (alive.current) {
          setResult(outcome);
          if (outcome.status === 'committed' || outcome.status === 'publishedUnverified') onCommitted(target.connectionId);
        }
      } finally { release(); }
    }, taskId);
  }

  function cancel() {
    if (task) void invoke('query.cancel', { taskId: task }).catch(reason => { if (alive.current) setError(errorMessage(reason)); });
  }
  const close = () => { if (!active.current) onClose(); };
  const freshName = newName ?? (reverse ? source.table : postgresRelationName(source.table).name);
  const selectedTarget = !creating ? target.table : reverse ?
    schema && postgresNewIdentifier.safeParse(freshName).success ? postgresIdentifier(schema) + '.' + postgresIdentifier(freshName) : '' :
    mysqlBackupTableName.safeParse(freshName).success ? freshName : '';
  const hasCreations = pairs.some(pair => crossTransferCreatesTable(pair.destination));
  const hasKeyed = pairs.some(pair => crossTransferUsesKey(pair.destination));
  const generalTransfer = hasCreations || hasKeyed;
  const incompatible = !reverse && pairs.length > 0 && hasCreations !== creating;
  const canAdd = !!source.table && !!target.database && !!selectedTarget && !incompatible && pairs.length < limits.tables &&
    !pairs.some(pair => reverse ? pair.target === selectedTarget : pair.target.toLowerCase() === selectedTarget.toLowerCase());
  return <Modal title={reverse ? mysqlPostgresTransferTitle : postgresMysqlTransferTitle} wide onClose={close}><div className="modal-content schema-compare-content">
    <Field label={text.direction}><select aria-label={text.direction} value={reverse ? 'reverse' : 'forward'} disabled={busy} onChange={event => {
      invalidate(); setPairs([]); setSource(blank); setTarget(blank); setDestination('append'); setNewName(undefined); setReverse(event.target.value === 'reverse');
    }}><option value="forward">{postgresMysqlTransferTitle}</option><option value="reverse">{mysqlPostgresTransferTitle}</option></select></Field>
    <Field label={text.targetMode}><select aria-label={text.targetMode} value={destination} disabled={busy} onChange={event => setDestination(event.target.value as MysqlPostgresTransferMode)}>
      <option value="append">{text.append}</option>
      {(['merge', 'update-existing', 'skip-existing'] as const).map(mode => <option key={mode} value={mode}>{modeText[mode]}</option>)}
      <option value="create">{text.create}</option><option value="create-structure">{text.createStructure}</option>
    </select></Field>
    {incompatible && <p>{text.separateMysqlBatch}</p>}
    {!creating && <p>{crossTransferUsesKey(destination) ? reverse ? text.postgresKeyed : text.mysqlKeyed : reverse ? text.postgresExisting : text.keepExisting}</p>}
    <div className="schema-compare-endpoints">
      <CompareEndpoint label={reverse ? text.mysqlSource : text.source} dialect={reverse ? 'mysql' : 'postgres'} connections={reverse ? mysql : postgres} disabled={busy} value={source}
        change={next => { changeEndpoint(source, next, setSource); setNewName(undefined); }}/>
      <CompareEndpoint label={reverse ? text.postgresTarget : text.target} dialect={reverse ? 'postgres' : 'mysql'} connections={reverse ? postgres : mysql} disabled={busy} value={target} showTable={!creating}
        change={next => changeEndpoint(target, next, setTarget)}/>
    </div>
    {creating && <div className="schema-compare-pair-form">
      {reverse && <Field label={text.targetSchema}><select aria-label={text.targetSchema} value={schema} disabled={busy || !schemas.length} onChange={event => setSchema(event.target.value)}>
        <option value="">—</option>{schemas.map(name => <option key={name}>{name}</option>)}
      </select></Field>}
      <Field label={text.targetTableName}><input aria-label={text.targetTableName} value={freshName} disabled={busy} onChange={event => setNewName(event.target.value)}/></Field>
    </div>}
    <button type="button" disabled={busy || !canAdd} onClick={addPair}>{text.add}</button>
    {!!pairs.length && <fieldset className="schema-compare-results" disabled={busy}><legend>{text.slots}</legend>
      {pairs.map(pair => <details key={pair.target} open><summary>{pair.source} → {pair.target}{pair.destination !== 'append' && ' · ' + modeText[pair.destination]}</summary>
        {crossTransferUsesKey(pair.destination) && <Field label={text.key}><select aria-label={pair.target + ' ' + text.key} value={pair.selectedKey ?? ''}
          onChange={event => updatePair(pair.target, { selectedKey: event.target.value || undefined })}>
          <option value="">{text.primary}</option>{pair.keys.map(key => <option key={key.name} value={key.name}
            disabled={key.columns.some(name => !pair.fields.some(field => field.target === name))}>{key.name} ({key.columns.join('、')})</option>)}
        </select></Field>}
        <table><thead><tr><th>{text.sourceField}</th><th>{text.targetField}</th></tr></thead><tbody>
          {pair.fields.map(field => <tr key={field.source}><td>{field.source}</td><td>
            {crossTransferCreatesTable(pair.destination) ? <input aria-label={pair.target + ' ' + field.source + ' ' + text.targetField} value={field.target}
              placeholder={text.skip} onChange={event => updatePair(pair.target, { fields: pair.fields.map(item => item.source === field.source ? { ...item, target: event.target.value } : item) })}/> :
            <select aria-label={pair.target + ' ' + field.source + ' ' + text.targetField} value={field.target} onChange={event => {
              const value = event.target.value;
              updatePair(pair.target, { fields: pair.fields.map(item => item.source === field.source ? { ...item, target: value } : item) });
            }}><option value="">{text.skip}</option>{pair.targets.map(column => <option key={column.name} value={column.name}
              disabled={field.target !== column.name && pair.fields.some(item => item.target === column.name)}>{column.name} ({column.type})</option>)}</select>}
          </td></tr>)}
        </tbody></table>
        {pair.destination !== 'create-structure' && <details><summary>{text.filter}</summary><TableFilterPanel columns={pair.fields.map(field => field.source)} filters={pair.filters} mode={pair.mode}
          disabled={busy} onFiltersChange={filters => updatePair(pair.target, { filters })} onModeChange={mode => updatePair(pair.target, { mode })}/></details>}
        <button type="button" aria-label={text.remove + ' ' + pair.target} onClick={() => { invalidate(); setPairs(current => current.filter(item => item.target !== pair.target)); }}>{text.remove}</button>
      </details>)}
    </fieldset>}
    {preview && <section className="schema-compare-results" aria-label={generalTransfer ? text.previewTransfer : text.previewTitle}>
      <p>{generalTransfer ? text.sourceRows(preview.records) : text.totalRows(preview.records)}</p>
      <table><thead><tr><th>{text.table}</th><th>{generalTransfer ? text.sourceCount : text.rows}</th><th>{text.defaults}</th>{hasKeyed && <th>{text.keyPreview}</th>}</tr></thead><tbody>
        {preview.tables.map(table => <tr key={table.target}><td>{table.source} → {table.target}</td><td>{table.records}</td><td>{table.defaultFields.join('、')}</td>
          {hasKeyed && <td>{table.matching && `${table.matching.key} · ${text.keyCounts(table.matching.counts)}`}</td>}</tr>)}
      </tbody></table>
      {preview.tables.map(table => table.creation && <div key={table.target}>
        {!!table.creation.notes.length && <ul>{table.creation.notes.map((note, index) => <li key={index}>{note}</li>)}</ul>}
        <details><summary>{text.creationPreview} · {table.target}</summary><pre>{table.creation.statements.join(';\n\n') + ';'}</pre></details>
      </div>)}
    </section>}
    {result?.status === 'committed' && <div role="status">{text.committed} · {result.tables.some(table => table.created) ?
      text.created(result.tables.filter(table => table.created).length, result.tables.reduce((sum, item) => sum + item.records, 0)) : hasKeyed ?
      text.written(result.tables.reduce((sum, item) => sum + item.records, 0)) : text.totalRows(result.tables.reduce((sum, item) => sum + item.records, 0))}
      {result.tables.filter((table): table is typeof table & { counts: FileImportConflictCounts } => !!table.counts)
        .map(table => <div key={table.target}>{table.target} · {text.keyCounts(table.counts)}</div>)}</div>}
    <ErrorBox message={error || result?.message || ''}/>
  </div><footer className="modal-footer">
    <button type="button" disabled={busy} onClick={close}>{text.close}</button>
    {task && <button type="button" onClick={cancel}>{text.cancel}</button>}
    <button type="button" disabled={busy || !pairs.length} onClick={review}>{busy ? text.working : generalTransfer ? text.previewTransfer : text.preview}</button>
    {preview && <button type="button" className="primary" disabled={busy || !preview.records && !hasCreations} onClick={apply}>{generalTransfer ? text.applyTransfer : text.apply}</button>}
  </footer></Modal>;
}
