import { useEffect, useRef, useState } from 'react';
import { mysqlDataTransferConfigurationSchema, mysqlDataTransferEndpointSchema, mysqlDataTransferLimits, mysqlDataTransferPreviewSchema, mysqlDataTransferTitle,
  type MysqlDataTransferConfiguration, type MysqlDataTransferEndpoint, type MysqlDataTransferPreview, type MysqlDataTransferResult,
  type MysqlDataTransferStructureSelection } from '../../shared/mysqlDataTransfer';
import { mysqlDataTransferProfileLimits, type MysqlDataTransferProfileSummary } from '../../shared/mysqlDataTransferProfiles';
import { errorMessage, invoke, uid } from '../lib';
import { mysqlDataTransferProfilesZh as profileText, mysqlDataTransferZh as text } from '../locales/mysqlDataTransfer.zh-CN';
import { NamedProfiles, type NamedProfileChange } from './NamedProfiles';
import { ErrorBox, Field, Modal, UsageHelp } from './ui';
import '../schemaCompare.css';

const blank = { connectionId: '', database: '' };
const listProfiles = () => invoke('mysqlDataTransferProfiles.list', {});
function mutateProfiles(change: NamedProfileChange<MysqlDataTransferConfiguration>) {
  if (change.kind === 'delete') return invoke('mysqlDataTransferProfiles.mutate', change);
  const profile = { name: change.profile.name, configuration: change.profile.options };
  return invoke('mysqlDataTransferProfiles.mutate', { ...change, profile });
}

/** 用当前窗口的一次性预览确认目标；切换来源或选择立即废弃旧预览。 */
export function MysqlDataTransferDialog({ connections, onClose, onRefresh, initialStructure, title = mysqlDataTransferTitle, closeLabel = text.close }: {
  connections: readonly { id: string; name: string; database?: string }[];
  onClose(): void; onRefresh(connectionId: string): void;
  initialStructure?: MysqlDataTransferStructureSelection; title?: string; closeLabel?: string;
}) {
  const [source, setSource] = useState<MysqlDataTransferEndpoint>(initialStructure?.source ?? blank), [target, setTarget] = useState<MysqlDataTransferEndpoint>(initialStructure?.target ?? blank);
  const [catalogue, setCatalogue] = useState<string[] | null>(null), [tables, setTables] = useState<string[]>(initialStructure?.tables ?? []), [tableSearch, setTableSearch] = useState('');
  const [content, setContent] = useState<MysqlDataTransferConfiguration['content']>('all');
  const append = !initialStructure && content === 'append';
  const replace = !initialStructure && content === 'replace';
  const [preview, setPreview] = useState<MysqlDataTransferPreview | null>(null), [result, setResult] = useState<MysqlDataTransferResult | null>(null);
  const [confirm, setConfirm] = useState(''), [acknowledge, setAcknowledge] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const active = useRef<{ taskId?: string; cancelled?: boolean } | null>(null), lease = useRef<string | null>(null), alive = useRef(true);
  function release() {
    const previewId = lease.current; lease.current = null;
    if (previewId) void invoke('mysql.dataTransfer.release', { previewId }).catch(() => undefined);
  }
  useEffect(() => { alive.current = true; return () => { alive.current = false; release(); }; }, []);
  function invalidate() { release(); setPreview(null); setResult(null); setConfirm(''); setAcknowledge(false); setError(''); }
  /** 同步占用窗口，确保重复点击或关闭不能发出第二个请求。 */
  async function run(operation: () => Promise<void | boolean>, taskId?: string): Promise<boolean> {
    if (active.current) return false;
    active.current = { taskId }; setBusy(true); setError('');
    try { return (await operation()) !== false && alive.current; }
    catch (reason) { if (alive.current) setError(errorMessage(reason)); return false; }
    finally { active.current = null; if (alive.current) setBusy(false); }
  }
  function load() {
    const parsed = mysqlDataTransferEndpointSchema.safeParse(source);
    if (!parsed.success) { setError(text.invalid); return; }
    const taskId = uid();
    void run(async () => {
      invalidate(); setCatalogue(null); setTables([]); setTableSearch('');
      const names = await invoke('mysql.backup.tables', { ...parsed.data, taskId });
      if (alive.current) setCatalogue(names);
    }, taskId);
  }
  /** 目录和连接全部复核成功后才更新表单；期间取消或失败时保留当前设置。 */
  function applyProfile(selected: MysqlDataTransferProfileSummary) {
    const taskId = uid();
    return run(async () => {
      const configuration = await invoke('mysqlDataTransferProfiles.read', { selected });
      if (!alive.current || active.current?.cancelled) return false;
      const names = await invoke('mysql.backup.tables', { ...configuration.source, taskId });
      if (!alive.current || active.current?.cancelled) return false;
      const available = new Set(names), missing = configuration.tables.filter(name => !available.has(name));
      if (missing.length) throw Error(profileText.missingTables(missing));
      // 目录读取可能等待网络，采纳方案前再次确认同一修订与连接路由。
      await invoke('mysqlDataTransferProfiles.read', { selected });
      if (!alive.current || active.current?.cancelled) return false;
      invalidate();
      setSource(configuration.source); setTarget(configuration.target); setContent(configuration.content);
      setCatalogue(names); setTables(configuration.tables); setTableSearch('');
    }, taskId);
  }
  function review() {
    // 从缺表清单进入时，来源和目标固定，预览始终申请仅结构模式。
    const parsed = mysqlDataTransferPreviewSchema.safeParse({ source, target, tables, content: initialStructure ? 'schema' : content, taskId: uid() });
    if (!parsed.success) { setError(text.invalid); return; }
    void run(async () => {
      invalidate();
      const response = await invoke('mysql.dataTransfer.preview', parsed.data);
      if (!alive.current) { await invoke('mysql.dataTransfer.release', { previewId: response.previewId }); return; }
      lease.current = response.previewId; setPreview(response);
    }, parsed.data.taskId);
  }
  function apply() {
    if (!preview || lease.current !== preview.previewId || !acknowledge || confirm !== target.database) return;
    const taskId = uid(), previewId = preview.previewId;
    void run(async () => {
      lease.current = null; setPreview(null);
      try {
        const response = await invoke('mysql.dataTransfer.apply', { taskId, previewId, source, target, confirmation: confirm, acknowledge: true });
        if (alive.current) setResult(response);
      } finally {
        onRefresh(target.connectionId);
        await invoke('mysql.dataTransfer.release', { previewId }).catch(() => undefined);
      }
    }, taskId);
  }
  function selectAllTables() {
    if (!catalogue) return;
    const query = tableSearch.trim().toLocaleLowerCase(), candidates = catalogue.filter(name => name.toLocaleLowerCase().includes(query));
    const merged = [...new Set([...tables, ...candidates])];
    if (merged.length > mysqlDataTransferLimits.tables) { setError(text.tooManyTables(mysqlDataTransferLimits.tables)); return; }
    invalidate(); setTables(merged);
  }
  function clearTables() { invalidate(); setTables([]); }
  function endpoint(label: string, value: MysqlDataTransferEndpoint, update: (value: MysqlDataTransferEndpoint) => void) {
    return <fieldset disabled={busy}><legend>{label}</legend>
      <Field label={text.connection}><select aria-label={label + ' ' + text.connection} value={value.connectionId}
        onChange={event => { const profile = connections.find(item => item.id === event.target.value); update({ connectionId: event.target.value, database: profile?.database ?? '' }); }}>
        <option value="">—</option>{connections.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></Field>
      <Field label={text.database}><input aria-label={label + ' ' + text.database} value={value.database}
        onChange={event => update({ ...value, database: event.target.value })}/></Field>
    </fieldset>;
  }
  const close = () => { if (!active.current) onClose(); };
  const endpointName = (value: MysqlDataTransferEndpoint) =>
    (connections.find(item => item.id === value.connectionId)?.name ?? value.connectionId) + ' · ' + value.database;
  const configuration = mysqlDataTransferConfigurationSchema.safeParse({ source, target, tables, content });
  return <Modal title={title} wide onClose={close}><div className="modal-content schema-compare-content">
    <UsageHelp><p>{initialStructure ? text.structureLimits : append ? text.appendLimits : replace ? text.replaceLimits : text.limits}</p>
      <p>{initialStructure ? text.structureConsequences : append ? text.appendConsequences : replace ? text.replaceConsequences : text.consequences}</p></UsageHelp><ErrorBox message={error}/>
    {initialStructure ? <>
      <p>{endpointName(source)} → {endpointName(target)}</p>
      <fieldset><legend>{text.structure}</legend><ul>{tables.map(name => <li key={name}>{name}</li>)}</ul></fieldset>
    </> : <>
    <div className="schema-compare-endpoints">
      {endpoint(text.source, source, value => { invalidate(); setSource(value); setCatalogue(null); setTables([]); setTableSearch(''); })}
      {endpoint(text.target, target, value => { invalidate(); setTarget(value); })}
    </div>
    <button onClick={load} disabled={busy || !source.connectionId || !source.database}>{text.load}</button>
    {catalogue?.length === 0 && <p role="status">{text.noTables}</p>}
    {!!catalogue?.length && <fieldset disabled={busy} className="schema-compare-results"><legend>{text.tables}（{tables.length} / {mysqlDataTransferLimits.tables}）</legend><div className="inline-field"><label>{text.tableSearch}<input type="search" aria-label={text.tableSearch} value={tableSearch} onChange={event => setTableSearch(event.target.value)} /></label><button type="button" onClick={selectAllTables} disabled={busy || !catalogue.some(name => name.toLocaleLowerCase().includes(tableSearch.trim().toLocaleLowerCase()))}>{text.selectAll}</button><button type="button" onClick={clearTables} disabled={busy || !tables.length}>{text.clearSelection}</button>{catalogue.length > mysqlDataTransferLimits.tables && <span className="muted small">{text.tooManyTables(mysqlDataTransferLimits.tables)}</span>}</div>
      {!catalogue.some(name => name.toLocaleLowerCase().includes(tableSearch.trim().toLocaleLowerCase())) && <p role="status">{text.noMatchingTables}</p>}
      {catalogue.filter(name => name.toLocaleLowerCase().includes(tableSearch.trim().toLocaleLowerCase())).map(name => <div key={name}><label><input type="checkbox" checked={tables.includes(name)}
        disabled={!tables.includes(name) && tables.length >= mysqlDataTransferLimits.tables}
        onChange={event => { invalidate(); setTables(event.target.checked ? [...tables, name] : tables.filter(table => table !== name)); }}/> {name}</label></div>)}
    </fieldset>}
    <Field label={text.mode}><select disabled={busy} value={content} onChange={event => {
      invalidate();
      const mode = event.target.value;
      setContent(mode === 'schema' || mode === 'append' || mode === 'replace' ? mode : 'all');
    }}>
      <option value="all">{text.all}</option><option value="schema">{text.structure}</option><option value="append">{text.append}</option>
      <option value="replace">{text.replace}</option>
    </select></Field>
    <NamedProfiles options={configuration.data} disabled={busy} limits={mysqlDataTransferProfileLimits} text={profileText}
      list={listProfiles} mutate={mutateProfiles} onApply={applyProfile}/>
    </>}
    {preview && <fieldset className="schema-compare-preview" disabled={busy}>
      <legend>{text.preview}</legend>
      <p>{source.database} ({preview.sourceVersion}) → {target.database} ({preview.targetVersion})</p>
      {preview.reusedParents.length > 0 && <p>{text.reusedParents(preview.reusedParents)}</p>}
      {preview.foreignKeyStatements.length > 0 && <p>{text.deferredSteps}</p>}
      {preview.verifyForeignKeysBeforeCommit && <p>{text.verifyForeignKeysBeforeCommit}</p>}
      {preview.replacement && <ul>{preview.replacement.tables.map(table =>
        <li key={table.name}>{text.replaceCount(table.name, table.targetRows, table.sourceRows)}</li>)}</ul>}
      <details><summary>{append ? text.appendSql : replace ? text.replaceSql : text.sql}</summary>
        <pre>{[...(preview.replacement?.deletes ?? []), ...preview.tables, ...preview.foreignKeyStatements].map(step => step.sql + ';').join('\n\n')}</pre>
      </details>
      <Field label={text.targetHint}><input value={confirm} placeholder={target.database} onChange={event => setConfirm(event.target.value)}/></Field>
      <label><input type="checkbox" checked={acknowledge} onChange={event => setAcknowledge(event.target.checked)}/> {append ? text.appendAcknowledge : replace ? text.replaceAcknowledge : text.acknowledge}</label>
    </fieldset>}
    {result && <section role="status">
      <p>{text[result.status]}</p>{result.message && <p>{result.message}</p>}
      <ul>{result.tables.map(table => <li key={table.name}>{table.name} · {text[table.structure]}{table.foreignKeys ? ' · ' + text.foreignKeys[table.foreignKeys] : ''}
        {table.replacedRows === undefined ? '' : ' · ' + text.replacedRows(table.replacedRows)}{table.rows === null ? '' : ' · ' + text.rows(table.rows)}</li>)}</ul>
    </section>}
  </div><footer className="modal-footer">
    <button disabled={busy || !tables.length || !target.connectionId || !target.database} onClick={review}>{text.preview}</button>
    <button className="primary" disabled={busy || !preview || !acknowledge || confirm !== target.database} onClick={apply}>{text.apply}</button>
    <button disabled={!active.current?.taskId} onClick={() => {
      const task = active.current;
      if (task?.taskId) {
        task.cancelled = true;
        void invoke('query.cancel', { taskId: task.taskId }).catch(reason => { if (alive.current) setError(errorMessage(reason)); });
      }
    }}>{text.stop}</button>
    <span className="grow"/><button disabled={busy} onClick={close}>{closeLabel}</button>
  </footer></Modal>;
}
