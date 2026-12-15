import { useEffect, useRef, useState } from 'react';
import type { FilterMode, FilterRule } from '../../shared/contracts';
import { crossEngineTransferProfileConfigurationSchema } from '../../shared/crossEngineTransferProfiles';
import { dataTransferProfileLimits, type DataTransferProfileSummary } from '../../shared/dataTransferProfiles';
import type { FileImportConflictCounts } from '../../shared/fileImportConflict';
import { mysqlDataTransferLimits as limits } from '../../shared/mysqlDataTransfer';
import { mysqlBackupTableName } from '../../shared/mysqlDatabaseBackup';
import { postgresNewIdentifier } from '../../shared/postgresCreateTable';
import { postgresIdentifier, postgresRelationName } from '../../shared/postgresSql';
import { crossTransferCreatesTable, crossTransferUsesKey, mysqlPostgresTransferTitle, postgresMysqlTransferTitle,
  type CrossEngineTransferConfiguration, type MysqlPostgresTransferMode, type PostgresMysqlTransferPreview,
  type PostgresMysqlTransferResult } from '../../shared/postgresMysqlTransfer';
import type { PostgresStructureResult } from '../../shared/postgresStructure';
import { errorMessage, invoke, uid } from '../lib';
import { crossEngineTransferProfilesZh as profileText, postgresMysqlTransferZh as text } from '../locales/postgresMysqlTransfer.zh-CN';
import type { NamedProfileChange } from './NamedProfiles';
import { TransferNamedProfiles } from './TransferNamedProfiles';
import { PostgresTransferReplacement, type PostgresReplacementScope } from './PostgresTransferFilter';
import { CompareEndpoint } from './ServerDataCompareDialog';
import { TableFilterPanel } from './TableFilterPanel';
import { ErrorBox, Field, Modal } from './ui';
import '../schemaCompare.css';

const blank = { connectionId: '', database: '', table: '' };
type Endpoint = typeof blank;
type Connection = { id: string; name: string };
type Key = { name: string; columns: string[] };
type Replacement = { scope: PostgresReplacementScope; filters: FilterRule[]; mode: FilterMode };
const emptyReplacement: Replacement = { scope: '', filters: [], mode: 'all' };
type Pair = { source: string; target: string; fields: { source: string; target: string }[]; targets: { name: string; type: string }[];
  filters: FilterRule[]; mode: FilterMode; destination: MysqlPostgresTransferMode; keys: Key[]; selectedKey?: string; replacement: Replacement };
const scope = ({ connectionId, database }: Endpoint) => ({ connectionId, database });
const modeText: Record<MysqlPostgresTransferMode, string> = { append: text.append, create: text.create, 'create-structure': text.createStructure,
  merge: text.merge, 'update-existing': text.update, 'skip-existing': text.insertMissing, replace: text.replace };
const listProfiles = () => invoke('crossEngineTransferProfiles.list', {});
function mutateProfiles(input: NamedProfileChange<CrossEngineTransferConfiguration>) {
  if (input.kind === 'delete') return invoke('crossEngineTransferProfiles.mutate', input);
  const { profile: { name, options }, ...change } = input;
  return invoke('crossEngineTransferProfiles.mutate', { ...change, profile: { name, configuration: options } });
}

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

/** 添加配对和恢复方案共用实际目录；只有目标新表可以暂时没有字段目录。 */
async function readPairCatalogue(reverse: boolean, source: Endpoint, target: Endpoint, destination: MysqlPostgresTransferMode, taskId: string) {
  const creating = crossTransferCreatesTable(destination);
  const network = reverse ? source : target, postgres = reverse ? target : source;
  const [networkResult, postgresResult] = await Promise.allSettled([
    creating && !reverse ? Promise.resolve(undefined) : invoke('mysql.dataTransfer.fields', { ...network, taskId }),
    creating && reverse ? Promise.resolve(undefined) : reverse ? invoke('postgres.structure.read', postgres) : invoke('postgres.compareData.catalogue', postgres),
  ]);
  if (networkResult.status === 'rejected') throw networkResult.reason;
  if (postgresResult.status === 'rejected') throw postgresResult.reason;
  const mysqlTable = networkResult.value, postgresTable = postgresResult.value;
  if (mysqlTable && (mysqlTable.objectKind !== 'table' || mysqlTable.engine.toUpperCase() !== 'INNODB' || !mysqlTable.columns.length) ||
    postgresTable && !Array.isArray(postgresTable) && !['r', 'p'].includes(postgresTable.kind)) throw Error(text.invalid);
  const fields = Array.isArray(postgresTable) ? postgresTable : mysqlTable?.columns.map(column => column.name) ?? [];
  const catalogue = !postgresTable ? [] : Array.isArray(postgresTable) ? mysqlTable?.columns.filter(column => !column.generated) ?? [] :
    postgresTable.columns.filter(column => !column.generation);
  if (!fields.length || !creating && (!catalogue.length || catalogue.length > limits.columns) || creating && fields.length > limits.columns) throw Error(text.invalid);
  const targets = catalogue.map(({ name, type }) => ({ name, type }));
  const targetColumns = (reverse && postgresTable && !Array.isArray(postgresTable) ? postgresTable.columns : mysqlTable?.columns ?? [])
    .map(column => column.name);
  const keys = postgresTable && !Array.isArray(postgresTable) ? matchingKeys(postgresTable) : mysqlTable?.transferMatchKeys ?? [];
  return { fields, targets, keys, targetColumns };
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
  const [confirmation, setConfirmation] = useState('');
  const [result, setResult] = useState<PostgresMysqlTransferResult>();
  const [error, setError] = useState(''), [busy, setBusy] = useState(false), [task, setTask] = useState<string>();
  const active = useRef(false), alive = useRef(true), lease = useRef<string | undefined>(undefined);
  const restoring = useRef<{ cancelled: boolean } | undefined>(undefined);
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

  function invalidate() { release(); setPreview(undefined); setConfirmation(''); setResult(undefined); setError(''); }
  async function run(action: () => Promise<void | false>, taskId?: string) {
    if (active.current) return false;
    active.current = true;
    setBusy(true); setTask(taskId); setError(''); onBusy(true);
    try { return await action() !== false && alive.current; }
    finally {
      active.current = false;
      if (alive.current) { setTask(undefined); setBusy(false); onBusy(false); }
    }
  }
  function startTransferTask(action: () => Promise<void>, taskId: string) {
    void run(action, taskId).catch(reason => { if (alive.current) setError(errorMessage(reason)); });
  }
  function changeEndpoint(previous: Endpoint, next: Endpoint, change: (value: Endpoint) => void) {
    if (active.current) return;
    if (previous.connectionId !== next.connectionId || previous.database !== next.database) {
      invalidate(); setPairs([]);
    }
    change(next);
  }
  function updatePair(targetName: string, change: Partial<Pair>) {
    if (active.current) return false;
    invalidate();
    setPairs(current => current.map(pair => pair.target === targetName ? { ...pair, ...change } : pair));
    return true;
  }
  function addPair() {
    const taskId = uid();
    startTransferTask(async () => {
      const { fields, targets, keys } = await readPairCatalogue(reverse, source, { ...target, table: selectedTarget }, destination, taskId);
      if (!alive.current) return;
      const names = new Set(targets.map(column => column.name));
      invalidate();
      setPairs(current => [...current, { source: source.table, target: selectedTarget, targets, destination, mode: 'all', filters: [], keys,
        replacement: emptyReplacement,
        fields: fields.map(field => ({ source: field, target: creating || names.has(field) ? field : '' })) }]);
    }, taskId);
  }

  const configuration = crossEngineTransferProfileConfigurationSchema.safeParse({
    source: scope(source), target: scope(target), ...(reverse ? { direction: 'mysql-to-postgres' } : {}),
    tables: pairs.map(pair => ({ source: pair.source, target: pair.target, fields: pair.fields.filter(field => field.target),
      ...(pair.destination !== 'append' ? { mode: pair.destination } : {}),
      ...(pair.selectedKey ? { key: pair.keys.find(key => key.name === pair.selectedKey) } : {}),
      ...(pair.replacement.scope === 'all' ? { replacement: { scope: 'all' } } : {}),
      ...(pair.replacement.scope === 'filtered' ? { replacement: { scope: 'filtered',
        filter: { mode: pair.replacement.mode, rules: pair.replacement.filters } } } : {}),
      ...(pair.filters.some(rule => rule.enabled !== false) ? { filter: { mode: pair.mode, rules: pair.filters } } : {}) })),
  });

  /** 两端连接、目录、键及方案修订全部通过后才替换表单。取消或失败保留原配对和预览。 */
  function applyProfile(selected: DataTransferProfileSummary) {
    const taskId = uid(), ticket = { cancelled: false };
    const current = () => alive.current && restoring.current === ticket && !ticket.cancelled;
    return run(async () => {
      restoring.current = ticket;
      try {
        const saved = await invoke('crossEngineTransferProfiles.read', { selected });
        if (!current()) return false;
        const reversed = 'direction' in saved, postgresScope = reversed ? saved.target : saved.source;
        const mysqlScope = reversed ? saved.source : saved.target;
        const [postgresDatabases, mysqlDatabases, targetSchemas] = await Promise.all([
          invoke('postgres.compareData.catalogue', { connectionId: postgresScope.connectionId }),
          invoke('mysql.compareData.catalogue', { connectionId: mysqlScope.connectionId }),
          reversed && saved.tables.some(pair => crossTransferCreatesTable(pair.mode)) ? invoke('postgres.createTable.schemas', saved.target) : Promise.resolve([]),
        ]);
        if (!current()) return false;
        if (!postgresDatabases.includes(postgresScope.database)) throw Error(profileText.databaseMissing(postgresScope.database));
        if (!mysqlDatabases.includes(mysqlScope.database)) throw Error(profileText.databaseMissing(mysqlScope.database));
        const next: Pair[] = [];
        for (const pair of saved.tables) {
          const destination = pair.mode ?? 'append', creating = crossTransferCreatesTable(destination);
          if (creating && reversed) {
            const schema = postgresRelationName(pair.target).schema;
            if (!targetSchemas.includes(schema)) throw Error(profileText.schemaMissing(schema));
          }
          const { fields, targets, keys, targetColumns } = await readPairCatalogue(reversed, { ...saved.source, table: pair.source },
            { ...saved.target, table: pair.target }, destination, taskId);
          if (!current()) return false;
          const available = new Set(fields);
          for (const name of [...pair.fields.map(field => field.source), ...(pair.filter?.rules.map(rule => rule.column) ?? [])])
            if (!available.has(name)) throw Error(profileText.sourceFieldMissing(pair.source, name));
          const targetNames = new Set(targets.map(column => column.name));
          for (const { target } of pair.fields)
            if (!creating && !targetNames.has(target)) throw Error(profileText.targetFieldMissing(pair.target, target));
          const savedReplacement = pair.replacement;
          const targetFilter = savedReplacement?.scope === 'filtered' ? savedReplacement.filter : undefined;
          for (const { column } of targetFilter?.rules ?? [])
            if (!targetColumns.includes(column)) throw Error(profileText.targetFilterFieldMissing(pair.target, column));
          const savedKey = pair.key;
          if (savedKey && !keys.some(key => key.name === savedKey.name && key.columns.length === savedKey.columns.length &&
            key.columns.every((name, index) => name === savedKey.columns[index]))) throw Error(profileText.keyChanged(pair.target, savedKey.name));
          const mapped = new Map(pair.fields.map(field => [field.source, field.target]));
          next.push({ source: pair.source, target: pair.target, targets, keys, selectedKey: pair.key?.name, destination,
            replacement: savedReplacement ? { scope: savedReplacement.scope, filters: targetFilter?.rules ?? [], mode: targetFilter?.mode ?? 'all' } : emptyReplacement,
            mode: pair.filter?.mode ?? 'all', filters: pair.filter?.rules ?? [], fields: fields.map(source => ({ source, target: mapped.get(source) ?? '' })) });
        }
        await invoke('crossEngineTransferProfiles.read', { selected });
        if (!current()) return false;
        invalidate(); setReverse(reversed); setDestination('append'); setNewName(undefined);
        setSource({ ...saved.source, table: '' }); setTarget({ ...saved.target, table: '' }); setPairs(next);
      } catch (reason) {
        if (!current()) return false;
        throw reason;
      } finally { restoring.current = undefined; }
    }, taskId);
  }

  function review() {
    if (active.current) return;
    if (pairs.some(pair => pair.destination === 'replace' && !pair.replacement.scope)) { setError(text.chooseReplacement); return; }
    if (pairs.some(pair => pair.replacement.scope === 'filtered' && !pair.replacement.filters.some(rule => rule.enabled !== false))) {
      setError(text.enableTargetFilter); return;
    }
    const taskId = uid();
    if (!configuration.success) { setError(configuration.error.issues[0]?.message || text.invalid); return; }
    invalidate();
    startTransferTask(async () => {
      const response = await invoke('mysql.dataTransfer.crossPreview', { ...configuration.data, taskId });
      lease.current = response.previewId;
      if (alive.current) setPreview(response);
      else release();
    }, taskId);
  }

  function apply() {
    if (active.current || !preview || !lease.current) return;
    if (preview.confirmation && confirmation !== preview.confirmation) return;
    if (Date.parse(preview.expiresAt) <= Date.now()) { invalidate(); setError(text.needPreview); return; }
    const previewId = lease.current, taskId = uid();
    startTransferTask(async () => {
      setPreview(undefined);
      setConfirmation('');
      try {
        const draft = { source: scope(source), target: scope(target), taskId, previewId, confirmed: true as const,
          ...(preview.confirmation ? { confirmation } : {}) };
        const outcome = await invoke('mysql.dataTransfer.crossApply', reverse ? { ...draft, direction: 'mysql-to-postgres' } : draft);
        if (alive.current) {
          setResult(outcome);
          if (outcome.status === 'committed' || outcome.status === 'publishedUnverified') onCommitted(target.connectionId);
        }
      } finally { release(); }
    }, taskId);
  }

  function cancel() {
    if (restoring.current) restoring.current.cancelled = true;
    if (task) void invoke('query.cancel', { taskId: task }).catch(reason => { if (alive.current) setError(errorMessage(reason)); });
  }
  const close = () => { if (!active.current) onClose(); };
  const freshName = newName ?? (reverse ? source.table : postgresRelationName(source.table).name);
  const selectedTarget = !creating ? target.table : reverse ?
    schema && postgresNewIdentifier.safeParse(freshName).success ? postgresIdentifier(schema) + '.' + postgresIdentifier(freshName) : '' :
    mysqlBackupTableName.safeParse(freshName).success ? freshName : '';
  const hasCreations = pairs.some(pair => crossTransferCreatesTable(pair.destination));
  const hasKeyed = pairs.some(pair => crossTransferUsesKey(pair.destination));
  const hasReplacement = pairs.some(pair => pair.destination === 'replace');
  const generalTransfer = hasCreations || hasKeyed || hasReplacement;
  const incompatible = !reverse && pairs.length > 0 && hasCreations !== creating;
  const canAdd = !!source.table && !!target.database && !!selectedTarget && !incompatible && pairs.length < limits.tables &&
    !pairs.some(pair => reverse ? pair.target === selectedTarget : pair.target.toLowerCase() === selectedTarget.toLowerCase());
  return <Modal title={reverse ? mysqlPostgresTransferTitle : postgresMysqlTransferTitle} wide onClose={close}><div className="modal-content schema-compare-content">
    <TransferNamedProfiles kind="cross_engine" options={configuration.data} disabled={busy} limits={dataTransferProfileLimits} text={profileText}
      list={listProfiles} mutate={mutateProfiles} onApply={applyProfile}/>
    <Field label={text.direction}><select aria-label={text.direction} value={reverse ? 'reverse' : 'forward'} disabled={busy} onChange={event => {
      if (active.current) return;
      invalidate(); setPairs([]); setSource(blank); setTarget(blank); setDestination('append'); setNewName(undefined); setReverse(event.target.value === 'reverse');
    }}><option value="forward">{postgresMysqlTransferTitle}</option><option value="reverse">{mysqlPostgresTransferTitle}</option></select></Field>
    <Field label={text.targetMode}><select aria-label={text.targetMode} value={destination} disabled={busy} onChange={event => setDestination(event.target.value as MysqlPostgresTransferMode)}>
      <option value="append">{text.append}</option>
      {(['merge', 'update-existing', 'skip-existing'] as const).map(mode => <option key={mode} value={mode}>{modeText[mode]}</option>)}
      <option value="replace">{text.replace}</option>
      <option value="create">{text.create}</option><option value="create-structure">{text.createStructure}</option>
    </select></Field>
    {incompatible && <p>{text.separateMysqlBatch}</p>}
    {!creating && destination !== 'replace' && <p>{crossTransferUsesKey(destination) ? reverse ? text.postgresKeyed : text.mysqlKeyed : reverse ? text.postgresExisting : text.keepExisting}</p>}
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
        {pair.destination === 'replace' && <PostgresTransferReplacement key={JSON.stringify(scope(target))}
          endpoint={{ ...target, table: pair.target }} family={reverse ? 'postgresql' : 'mysql'}
          {...pair.replacement} disabled={busy}
          onScopeChange={scope => updatePair(pair.target, { replacement: { ...pair.replacement, scope } })}
          onFiltersChange={filters => updatePair(pair.target, { replacement: { ...pair.replacement, filters } })}
          onModeChange={mode => updatePair(pair.target, { replacement: { ...pair.replacement, mode } })}/>}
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
      <table><thead><tr><th>{text.table}</th><th>{generalTransfer ? text.sourceCount : text.rows}</th><th>{text.defaults}</th>
        {hasReplacement && <th>{text.replacementTitle}</th>}{hasKeyed && <th>{text.keyPreview}</th>}</tr></thead><tbody>
        {preview.tables.map(table => <tr key={table.target}><td>{table.source} → {table.target}</td><td>{table.records}</td><td>{table.defaultFields.join('、')}</td>
          {hasReplacement && <td>{table.replacement?.deleted}</td>}
          {hasKeyed && <td>{table.matching && `${table.matching.key} · ${text.keyCounts(table.matching.counts)}`}</td>}</tr>)}
      </tbody></table>
      {preview.tables.map(table => table.creation && <div key={table.target}>
        {!!table.creation.notes.length && <ul>{table.creation.notes.map((note, index) => <li key={index}>{note}</li>)}</ul>}
        <details><summary>{text.creationPreview} · {table.target}</summary><pre>{table.creation.statements.join(';\n\n') + ';'}</pre></details>
      </div>)}
      {preview.confirmation && <Field label={text.replaceConfirmation}>
        <p>{text.replaceConfirmationHint} <code>{preview.confirmation}</code></p>
        <input aria-label={text.replaceConfirmation} value={confirmation} autoComplete="off" disabled={busy}
          onChange={event => setConfirmation(event.target.value)}/>
      </Field>}
    </section>}
    {result?.status === 'committed' && <div role="status">{text.committed} · {result.tables.some(table => table.created) ?
      text.created(result.tables.filter(table => table.created).length, result.tables.reduce((sum, item) => sum + item.records, 0)) : generalTransfer ?
      text.written(result.tables.reduce((sum, item) => sum + item.records, 0)) : text.totalRows(result.tables.reduce((sum, item) => sum + item.records, 0))}
      {result.tables.filter((table): table is typeof table & { counts: FileImportConflictCounts } => !!table.counts)
        .map(table => <div key={table.target}>{table.target} · {text.keyCounts(table.counts)}</div>)}
      {result.tables.filter(table => table.deleted !== undefined).map(table =>
        <div key={table.target}>{table.target} · {text.replacementRows(table.deleted ?? 0, table.records)}</div>)}</div>}
    <ErrorBox message={error || result?.message || ''}/>
  </div><footer className="modal-footer">
    <button type="button" disabled={busy} onClick={close}>{text.close}</button>
    {task && <button type="button" onClick={cancel}>{text.cancel}</button>}
    <button type="button" disabled={busy || !pairs.length} onClick={review}>{busy ? text.working : generalTransfer ? text.previewTransfer : text.preview}</button>
    {preview && <button type="button" className="primary" disabled={busy || !!preview.confirmation && confirmation !== preview.confirmation ||
      !preview.records && !hasCreations && !preview.tables.some(table => table.replacement?.deleted)}
      onClick={apply}>{preview.confirmation ? text.applyReplace : generalTransfer ? text.applyTransfer : text.apply}</button>}
  </footer></Modal>;
}
