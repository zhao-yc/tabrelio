import { useEffect, useRef, useState } from 'react';
import type { PostgresCreateTableTarget } from '../../shared/postgresCreateTable';
import { sqlitePostgresCreatePreviewSchema, type SqlitePostgresCreateInput,
  type SqlitePostgresCreatePreview } from '../../shared/sqlitePostgresTableCreate';
import { sqliteMysqlCreatePreviewSchema } from '../../shared/sqliteMysqlTableCreate';
import { sqliteTableImportAffinity } from '../../shared/sqliteTableImport';
import { errorMessage, invoke } from '../lib';
import { dataCompareBatchZh as compareText } from '../locales/dataCompareBatch.zh-CN';
import { confirmedNetworkCreation, createdReviewCurrent, networkCreatedReview, type SqliteCreatedTableReview } from '../sqliteCreatedTableReview';
import { SqliteNetworkTransferReview } from './SqliteNetworkTransferReview';
import { postgresCreateTableZh as pg } from '../locales/postgresCreateTable.zh-CN';
import { sqlitePostgresCreateZh as text } from '../locales/sqlitePostgresCreate.zh-CN';
import { sqliteTableDraft } from '../sqliteTableBrowser';
import { useWorkspace } from '../store';
import { movePostgresCreateKey, PostgresCreateKeyOrder } from './PostgresCreateKeyOrder';
import { SqliteTransferFilter, type SqliteTransferFilterDraft } from './SqliteTransferFilter';
import { ErrorBox, Field, Modal, Spinner } from './ui';
import './PostgresCreateTableDialog.css';

type Mapping = { source: string; name: string; enabled: boolean; jsonAvailable: boolean; jsonType?: 'json' | 'jsonb' };
type Active = { id: string; cancelled: boolean };
const emptyFilter = (): SqliteTransferFilterDraft => ({ mode: 'and', filters: [] });

/** 来源修改后释放旧令牌。确认时仍使用预览绑定的连接版本，不将记录加载到界面。 */
export function SqliteNetworkCreateDialog({ target, dialect = 'postgresql', schemas = [], initialSchema = '', initialName, parentDirty, invalidated, isParentCurrent,
  onCreated, onClose, onBack, onDirtyChange }: {
  target: PostgresCreateTableTarget; dialect?: 'postgresql' | 'mysql' | 'mariadb'; schemas?: readonly string[];
  initialSchema?: string; initialName: string; parentDirty: boolean;
  invalidated: boolean; isParentCurrent?(): boolean; onCreated(table: string, version: number, message: string): void;
  onClose(): void; onBack(): void; onDirtyChange?(dirty: boolean): void;
}) {
  const postgres = dialect === 'postgresql';
  const family = postgres ? 'postgres' : 'mysql';
  const connections = useWorkspace(state => state.connections);
  const [connectionId, setConnectionId] = useState('');
  const [table, setTable] = useState('');
  const [schema, setSchema] = useState(initialSchema);
  const [name, setName] = useState(initialName);
  const [mode, setMode] = useState<SqlitePostgresCreateInput['mode']>('data');
  const [filter, setFilter] = useState(emptyFilter);
  const [catalogue, setCatalogue] = useState<{ key: string; names: string[] }>();
  const [mapping, setMapping] = useState<{ key: string; fields: Mapping[]; keys: string[] }>();
  const [preview, setPreview] = useState<SqlitePostgresCreatePreview & { scope: string; review?: SqliteCreatedTableReview }>();
  const [reviewAfter, setReviewAfter] = useState(false);
  const [review, setReview] = useState<SqliteCreatedTableReview>();
  const [confirmation, setConfirmation] = useState('');
  const [phase, setPhase] = useState<'preview' | 'apply'>();
  const [cancelling, setCancelling] = useState(false);
  const [unknown, setUnknown] = useState(false);
  const [error, setError] = useState('');
  const active = useRef<Active>(undefined);
  const token = useRef<string>(undefined);
  const source = connections.find(item => item.id === connectionId && item.dialect === 'sqlite');
  const sourceVersion = useWorkspace(state => state.connectionVersions[connectionId] ?? 0);
  const targetVersion = useWorkspace(state => state.connectionVersions[target.connectionId] ?? 0);
  const catalogueKey = JSON.stringify([connectionId, sourceVersion]);
  const names = catalogue?.key === catalogueKey ? catalogue.names : undefined;
  const mappingKey = JSON.stringify([catalogueKey, table]);
  const selectedTable = names?.includes(table);
  const design = mapping?.key === mappingKey && selectedTable ? mapping : undefined;
  const scope = JSON.stringify([mappingKey, target.connectionId, target.database, targetVersion]);
  const latest = useRef(scope);
  latest.current = scope;
  const currentSchema = schemas.includes(schema) ? schema : schemas[0] ?? '';
  const disabled = !!phase || unknown || invalidated;

  useEffect(() => {
    if (!source) return;
    let alive = true;
    void invoke('metadata.objects', { connectionId, database: 'main', tableDetails: true }).then(objects => {
      if (alive) setCatalogue({ key: catalogueKey, names: objects.filter(item => item.kind === 'table' &&
        (item.details?.relation === 'rowid' || item.details?.relation === 'withoutRowid')).map(item => item.name) });
    }).catch(reason => { if (alive) setError(errorMessage(reason)); });
    return () => { alive = false; };
  }, [source, connectionId, catalogueKey]);

  useEffect(() => {
    if (!selectedTable) return;
    let alive = true;
    void invoke('metadata.tableElements', { connectionId, database: 'main', table }).then(result => {
      if (alive) setMapping({ key: mappingKey, fields: result.columns.map(column => ({
        source: column.name, name: column.name, enabled: true,
        jsonAvailable: ['blob', 'text'].includes(sqliteTableImportAffinity(column.type)) || /^(?:jsonb?|any)$/i.test(column.type),
      })), keys: [] });
    }).catch(reason => { if (alive) setError(errorMessage(reason)); });
    return () => { alive = false; };
  }, [selectedTable, connectionId, table, mappingKey]);

  function release(id: string) {
    void invoke(`${family}.createTable.sqlite.release`, { ...target, token: id }).catch(() => undefined);
  }

  function dropPreview() {
    const id = token.current;
    token.current = undefined;
    if (id) release(id);
    setPreview(undefined);
    setReviewAfter(false);
    setConfirmation('');
  }

  useEffect(() => () => {
    const task = active.current;
    active.current = undefined;
    if (task) void invoke('query.cancel', { taskId: task.id }).catch(() => undefined);
    if (token.current) release(token.current);
    token.current = undefined;
  }, [target.connectionId, target.database]);

  useEffect(() => {
    if (preview && (preview.scope !== scope || invalidated)) {
      dropPreview();
      setError(pg.changed);
    }
  }, [preview, scope, invalidated]);

  /** 主键顺序按来源字段标识保存，重命名不会改变已选键的顺序。 */
  function updateField(field: Mapping, change: Partial<Omit<Mapping, 'source'>>, key?: boolean) {
    if (!design) return;
    const fields = design.fields.map(item => item.source === field.source ? { ...item, ...change } : item);
    const keys = key ? [...design.keys, field.source] : key === false || change.enabled === false
      ? design.keys.filter(id => id !== field.source) : design.keys;
    setMapping({ ...design, fields, keys });
  }

  async function prepare() {
    if (disabled || !source || !design || active.current || isParentCurrent?.() === false) return;
    const operation: Active = { id: crypto.randomUUID(), cancelled: false };
    try {
      const parsed = mode === 'data' ? sqliteTableDraft({ connectionId, database: 'main', table }, 1, filter.mode, filter.filters, []) : undefined;
      const request = { ...target, taskId: operation.id,
        source: { connectionId, table, mode: parsed?.mode ?? 'and', filters: parsed?.filters ?? [] }, mode,
        columns: design.fields.filter(field => field.enabled).map(({ source, name, jsonType }) => ({ source, name, ...(jsonType && { jsonType }) })),
        primaryKey: design.keys.map(id => design.fields.find(field => field.source === id)!.name),
      };
      const input = postgres
        ? sqlitePostgresCreatePreviewSchema.safeParse({ ...request, schema: currentSchema, name })
        : sqliteMysqlCreatePreviewSchema.safeParse({ ...request, table: name });
      if (!input.success) { setError(input.error.issues[0]?.message ?? pg.changed); return; }
      active.current = operation;
      setError('');
      setPhase('preview');
      const result = await invoke(`${family}.createTable.sqlite.preview`, input.data);
      if (active.current !== operation || operation.cancelled || latest.current !== scope || isParentCurrent?.() === false) {
        release(result.token);
        if (active.current === operation) setError(operation.cancelled ? text.cancelled : pg.changed);
        return;
      }
      token.current = result.token;
      const review = networkCreatedReview(input.data, result, { sqlite: sourceVersion, network: targetVersion });
      setPreview({ ...result, scope, review });
    } catch (reason) {
      if (!active.current || active.current === operation) setError(operation.cancelled ? text.cancelled : errorMessage(reason));
    } finally {
      if (active.current === operation) { active.current = undefined; setPhase(undefined); setCancelling(false); }
    }
  }

  async function apply() {
    if (disabled || !preview || token.current !== preview.token || preview.scope !== scope ||
        confirmation !== preview.confirmation || active.current || isParentCurrent?.() === false) return;
    const operation: Active = { id: crypto.randomUUID(), cancelled: false };
    active.current = operation;
    token.current = undefined;
    setPhase('apply');
    setError('');
    try {
      const result = await invoke(`${family}.createTable.sqlite.apply`, { ...target, token: preview.token, taskId: operation.id,
        confirmed: true, confirmation });
      if (result.outcome === 'committed' && result.table) {
        onCreated(result.table, targetVersion, result.message + (result.copiedRows === undefined ? '' : `，共 ${result.copiedRows} 行`));
        if (active.current !== operation) return;
        // 成功后原令牌已消费。核对只继承预览配置，不能再次进入创建操作。
        if (reviewAfter && preview.review && !operation.cancelled) {
          const state = useWorkspace.getState();
          if (latest.current === preview.scope && confirmedNetworkCreation(preview.review, result) &&
              createdReviewCurrent(preview.review, state.connectionVersions) && isParentCurrent?.() !== false) {
            onDirtyChange?.(false);
            setReview(preview.review);
            return;
          }
          state.notify(compareText.creationChanged, true);
        }
        onClose();
        return;
      }
      if (active.current === operation) {
        setUnknown(result.outcome === 'unknown' || result.outcome === 'publishedUnverified');
        setError(result.outcome === 'unknown' ? pg.unknown + ' ' + result.message : result.message);
      }
    } catch (reason) {
      if (active.current === operation) { setUnknown(true); setError(pg.unknown + ' ' + errorMessage(reason)); }
    } finally {
      if (active.current === operation) {
        active.current = undefined;
        setPhase(undefined);
        setCancelling(false);
        dropPreview();
      }
    }
  }

  function cancel() {
    const task = active.current;
    if (!task || task.cancelled) return;
    task.cancelled = true;
    setCancelling(true);
    void invoke('query.cancel', { taskId: task.id }).catch(reason => {
      if (active.current === task) { task.cancelled = false; setCancelling(false); setError(errorMessage(reason)); }
    });
  }

  function leave(action: () => void, close = false) {
    if (active.current || !unknown && (connectionId || currentSchema !== initialSchema || name !== initialName ||
        mode !== 'data' || close && parentDirty) && !window.confirm(pg.canceled)) return;
    dropPreview();
    action();
  }

  const label = postgres ? 'PostgreSQL' : dialect === 'mysql' ? 'MySQL' : 'MariaDB';
  if (review) return <SqliteNetworkTransferReview created={review} back={onClose}/>;
  return <Modal title={postgres ? text.title : text.mysqlTitle(dialect)} wide onClose={() => leave(onClose, true)}>
    <div className="modal-content pg-create-content">
      <strong>{label} / {target.database}</strong>
      {invalidated || error ? <ErrorBox message={invalidated ? pg.changed : error}/> : null}
      {preview ? <>
        <p>{mode === 'structure' ? text.schemaOnly : preview.records ? text.count(preview.records) : text.empty}</p>
        <pre className="pg-create-sql">{preview.statements.join(';\n\n') + ';'}</pre>
        <Field label={text.key}><input aria-label={text.key} value={confirmation} placeholder={preview.confirmation}
          disabled={disabled} onChange={event => setConfirmation(event.target.value)}/></Field>
        <code>{preview.confirmation}</code>
        {preview.review && <label><input type="checkbox" checked={reviewAfter} disabled={disabled}
          onChange={event => setReviewAfter(event.target.checked)}/>{compareText.reviewAfterCreation}</label>}
      </> : <fieldset disabled={disabled}>
        <div className="pg-create-target">
          {postgres && <Field label={pg.schema}><select value={currentSchema} aria-label={pg.schema} onChange={event => setSchema(event.target.value)}>
            {schemas.map(item => <option key={item}>{item}</option>)}
          </select></Field>}
          <Field label={text.target}><input aria-label={text.target} value={name} onChange={event => setName(event.target.value)}/></Field>
          <Field label={text.mode}><select aria-label={text.mode} value={mode}
            onChange={event => setMode(event.target.value === 'data' ? 'data' : 'structure')}>
            <option value="data">{text.data}</option><option value="structure">{text.structure}</option>
          </select></Field>
          <Field label={text.connection}><select aria-label={text.connection} value={connectionId} onChange={event => {
            setConnectionId(event.target.value); setTable(''); setFilter(emptyFilter()); setError('');
          }}>
            <option value="">—</option>{connections.filter(item => item.dialect === 'sqlite').map(item =>
              <option key={item.id} value={item.id}>{item.name}</option>)}
          </select></Field>
          <Field label={text.table}><select aria-label={text.table} value={table} disabled={!names?.length} onChange={event => {
            setTable(event.target.value); setFilter(emptyFilter()); setError('');
          }}>
            <option value="">—</option>{names?.map(item => <option key={item}>{item}</option>)}
          </select></Field>
        </div>
        {source && !names && !error && <p role="status">{text.loadingTables}</p>}
        {names?.length === 0 && <p>{text.noTables}</p>}
        {selectedTable && !design && !error && <p role="status">{text.loadingFields}</p>}
        {!!design && <>
          {mode === 'data' && <SqliteTransferFilter key={mappingKey} connectionId={connectionId} table={table}
            title={text.filter} draft={filter} disabled={disabled} onChange={setFilter}/>}
          <fieldset>
            <legend>{text.columns}</legend>
            {design.fields.some(field => field.jsonAvailable) && <p>{text.jsonHint}</p>}
            {design.fields.map(field => <div className="pg-create-field" key={field.source}>
              <label><input type="checkbox" aria-label={text.enabled(field.source)} checked={field.enabled}
                onChange={event => updateField(field, { enabled: event.target.checked })}/>{field.source}</label>
              <input aria-label={text.name(field.source)} value={field.name} disabled={!field.enabled}
                onChange={event => updateField(field, { name: event.target.value })}/>
              {field.jsonAvailable && <select aria-label={text.storage(field.source)} value={field.jsonType ?? ''} disabled={!field.enabled}
                onChange={event => {
                  const selected = event.target.value;
                  updateField(field, { jsonType: selected === 'jsonb' ? 'jsonb' : selected === 'json' ? 'json' : undefined },
                    selected === 'json' ? false : undefined);
                }}>
                <option value="">{text.inferred}</option>
                <option value="json">{postgres ? 'json' : 'JSON'}</option>
                {postgres && <option value="jsonb">jsonb</option>}
              </select>}
              <label><input type="checkbox" aria-label={text.primary(field.source)} disabled={!field.enabled || field.jsonType === 'json'}
                checked={design.keys.includes(field.source)} onChange={event => updateField(field, {}, event.target.checked)}/>{pg.primary}</label>
            </div>)}
          </fieldset>
          <PostgresCreateKeyOrder label={pg.primaryOrder} fields={design.keys.map(id => ({
            id, name: design.fields.find(field => field.source === id)!.name,
          }))} onMove={(id, direction) => {
            const keys = movePostgresCreateKey(design.keys, id, direction);
            if (keys) setMapping({ ...design, keys });
          }}/>
        </>}
      </fieldset>}
    </div>
    <footer className="modal-footer">
      {phase && <Spinner text={cancelling ? text.cancelling : phase === 'preview' ? text.reading : text.writing}/>}
      {phase ? <button disabled={cancelling} onClick={cancel}>{text.cancel}</button>
        : <button onClick={() => leave(onClose, true)}>{pg.close}</button>}
      <span className="grow"/>
      {preview ? <>
        <button disabled={!!phase} onClick={dropPreview}>{pg.back}</button>
        <button className="primary" disabled={disabled || confirmation !== preview.confirmation || scope !== preview.scope}
          onClick={() => void apply()}>{text.apply}</button>
      </> : <>
        <button disabled={!!phase || unknown} onClick={() => leave(onBack)}>{text.design}</button>
        <button className="primary" disabled={disabled || postgres && !currentSchema || !name || !design?.fields.some(field => field.enabled)}
          onClick={() => void prepare()}>{text.preview}</button>
      </>}
    </footer>
  </Modal>;
}
