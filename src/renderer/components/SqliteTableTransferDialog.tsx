import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { SqliteConnectionProfile } from '../../shared/contracts';
import { dataTransferProfileLimits, type DataTransferProfileSummary } from '../../shared/dataTransferProfiles';
import { sameSqliteTableTransferMatchKey, sqliteExistingTransferModes, sqliteTableCopyBatchLimit, sqliteTableTransferConfigurationSchema, sqliteTableTransferUsesKey, writesExistingSqliteTables, type SqliteExistingTransferMode, type SqliteTableTransferMatchKey, type SqliteTableCreateOutcome, type SqliteTableCreatePreviewOutput, type SqliteTableTransferConfiguration } from '../../shared/sqliteTableCreate';
import { errorMessage, invoke, uid } from '../lib';
import { sqliteDataTransferProfilesZh as profileText, sqliteTableTransferZh as text } from '../locales/sqliteTableTransfer.zh-CN';
import { sqliteFilterDrafts, sqliteTableDraft } from '../sqliteTableBrowser';
import { assertSqliteTableMaintenanceTargetAvailable } from '../sqliteTableMaintenanceAvailability';
import { useWorkspace } from '../store';
import { ErrorBox, Field, Modal } from './ui';
import { NamedProfiles, type NamedProfileChange } from './NamedProfiles';
import { SqliteTransferMapping, type SqliteTransferColumns } from './SqliteTransferMapping';
import type { SqliteForeignKeyDraft } from './SqliteTransferForeignKeys';
import { SqliteTransferFilter, type SqliteTransferFilterDraft } from './SqliteTransferFilter';

const transferHints = {
  append: text.appendHint, merge: text.mergeHint, 'update-existing': text.updateExistingHint,
  'skip-existing': text.skipExistingHint, replace: text.replaceHint,
};

const transferModeLabels: Record<SqliteExistingTransferMode, string> = {
  append: text.append, merge: text.merge, 'update-existing': text.updateExisting, 'skip-existing': text.skipExisting, replace: text.replace,
};
type Pair = { source: string; name: string; mode?: SqliteExistingTransferMode; columns?: SqliteTransferColumns; matchKey?: SqliteTableTransferMatchKey; filter?: SqliteTransferFilterDraft; targetFilter?: SqliteTransferFilterDraft; foreignKeyRemaps?: SqliteForeignKeyDraft[] };
type Preview = { plan: SqliteTableCreatePreviewOutput; sourceVersion: number; targetVersion: number };
type Catalogue = { id: string; version: number; names: string[] };
const emptyFilter = (): SqliteTransferFilterDraft => ({ mode: 'and', filters: [] });
const hasActiveFilter = (draft: SqliteTransferFilterDraft) => draft.filters.some(rule => rule.enabled !== false);

function transferFilter(connectionId: string, table: string, draft: SqliteTransferFilterDraft) {
  const { mode, filters } = sqliteTableDraft({ connectionId, database: 'main', table }, 1, draft.mode, draft.filters, []);
  return { mode, filters };
}

const release = (previewId: string) => invoke('sqlite.tableCreate.release', { previewId }).catch(() => {});
const listProfiles = () => invoke('sqliteDataTransferProfiles.list', {});

function mutateProfiles(input: NamedProfileChange<SqliteTableTransferConfiguration>) {
  if (input.kind === 'delete') return invoke('sqliteDataTransferProfiles.mutate', input);
  const { profile: { name, options: configuration }, ...change } = input;
  return invoke('sqliteDataTransferProfiles.mutate', { ...change, profile: { name, configuration } });
}

async function readCatalogue(id: string, version: number): Promise<Catalogue> {
  const objects = await invoke('metadata.objects', { connectionId: id, database: 'main', tableDetails: true });
  return { id, version, names: objects.filter(item => item.kind === 'table' &&
    (item.details?.relation === 'rowid' || item.details?.relation === 'withoutRowid')).map(item => item.name) };
}

export function SqliteTableTransferDialog({ connections, versions, onCommitted, onClose }: {
  connections: readonly SqliteConnectionProfile[]; versions: Readonly<Record<string, number>>;
  onCommitted(result: SqliteTableCreateOutcome, version: number, writtenTables?: readonly string[]): void; onClose(): void;
}) {
  const [source, setSource] = useState(''), [target, setTarget] = useState('');
  const [objects, setObjects] = useState<Catalogue>();
  const [loading, setLoading] = useState(false), [filter, setFilter] = useState(''), [selected, setSelected] = useState<string[]>([]);
  const [tables, setTables] = useState<Pair[]>([]), [mode, setMode] = useState<SqliteTableTransferConfiguration['copy']['mode']>('data');
  const [includeTriggers, setIncludeTriggers] = useState(false);
  const writesExisting = writesExistingSqliteTables(mode);
  const writeModes = new Set(tables.map(pair => pair.mode ?? mode));
  const replacing = writesExisting && writeModes.has('replace'), mixed = writeModes.size > 1;
  const [targets, setTargets] = useState<Catalogue>();
  const [preview, setPreview] = useState<Preview>();
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false), [stopping, setStopping] = useState(false), [unknown, setUnknown] = useState(false);
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [error, setError] = useState(''), [receipt, setReceipt] = useState('');
  const active = useRef<string | undefined>(undefined), ownedPreview = useRef<Preview | undefined>(undefined), alive = useRef(true);
  const readingProfile = useRef(false), currentVersions = useRef(versions);
  useLayoutEffect(() => { currentVersions.current = versions; }, [versions]);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (active.current) void invoke('query.cancel', { taskId: active.current }).catch(() => {});
      if (ownedPreview.current) void release(ownedPreview.current.plan.previewId);
      ownedPreview.current = undefined;
    };
  }, []);
  useEffect(() => {
    const version = versions[source] ?? 0;
    if (!source || objects?.id === source && objects.version === version) { setLoading(false); return; }
    let current = true;
    setLoading(true);
    void readCatalogue(source, version).then(result => {
      if (current) setObjects(result);
    }).catch(reason => { if (current) setError(errorMessage(reason)); }).finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [source, versions[source]]);

  useEffect(() => {
    const version = versions[target] ?? 0;
    if (!writesExisting || !target || targets?.id === target && targets.version === version) return;
    let current = true;
    void readCatalogue(target, version).then(result => {
      if (current) setTargets(result);
    }).catch(reason => { if (current) setError(errorMessage(reason)); });
    return () => { current = false; };
  }, [target, writesExisting, versions[target]]);

  const validEndpoints = source && target && source !== target && connections.some(item => item.id === source) &&
    connections.some(item => item.id === target && !item.sqlite.readOnly);
  const matches = (value: Preview) => validEndpoints && value.sourceVersion === (versions[source] ?? 0) &&
    value.targetVersion === (versions[target] ?? 0) && value.plan.target.connectionId === target;
  const currentPreview = preview && matches(preview) ? preview : undefined;
  const names = objects?.id === source && objects.version === (versions[source] ?? 0) ? objects.names : [];
  const available = names.filter(name => name.toLowerCase().includes(filter.trim().toLowerCase()) && !tables.some(pair => pair.source === name));
  const disabled = busy || unknown || loadingProfile;
  const targetNames = targets?.id === target && targets.version === (versions[target] ?? 0) ? targets.names : undefined;
  const tableReady = tables.every(pair => names.includes(pair.source)) && (writesExisting ? tables.length > 0 && !!targetNames &&
    tables.every(pair => targetNames.includes(pair.name) && (pair.columns?.length !== 0 || !!pair.foreignKeyRemaps?.length)) : tables.length >= 2);

  const targetFiltersReady = tables.every(pair => (pair.mode ?? mode) !== 'replace' || !pair.targetFilter || hasActiveFilter(pair.targetFilter));

  /** 保存和预览共用同一份校验配置，方案没有确认能力。 */
  const configuration = useMemo(() => {
    if (!validEndpoints || !tableReady || !targetFiltersReady) return undefined;
    try {
      const pairs = tables.map(({ source: table, name, mode: override, columns, matchKey, filter, targetFilter, foreignKeyRemaps }) => {
        const tableMode = override ?? mode;
        if (writesExisting && foreignKeyRemaps?.some(link => !link.targetKey || link.sourceFields.some(field => !field)))
          throw Error(text.foreignKeyIncomplete);
        return {
          source: table, name, ...(override ? { mode: override } : {}),
          ...(writesExisting && columns ? { columns } : {}), ...(sqliteTableTransferUsesKey(tableMode) && matchKey ? { matchKey } : {}),
          ...(mode !== 'structure' && filter && hasActiveFilter(filter) ? { sourceFilter: transferFilter(source, table, filter) } : {}),
          ...(tableMode === 'replace' && targetFilter ? { targetFilter: transferFilter(target, name, targetFilter) } : {}),
          ...(writesExisting && foreignKeyRemaps?.length ? { foreignKeyRemaps } : {}),
        };
      });
      const parsed = sqliteTableTransferConfigurationSchema.safeParse({ targetConnectionId: target, copy: { sourceConnectionId: source, mode, tables: pairs,
        ...(!writesExisting && includeTriggers ? { includeTriggers: true } : {}) } });
      return parsed.success ? { value: parsed.data } : { error: parsed.error.issues[0]?.message ?? text.hint };
    } catch (reason) { return { error: errorMessage(reason) }; }
  }, [validEndpoints, tableReady, targetFiltersReady, tables, mode, source, target, writesExisting, includeTriggers]);

  function clearPreview() {
    const previous = ownedPreview.current;
    ownedPreview.current = undefined;
    setPreview(undefined); setConfirmation('');
    if (previous) void release(previous.plan.previewId);
  }
  function edit(action: () => void) {
    if (active.current || readingProfile.current || unknown) return;
    clearPreview(); setError(''); setReceipt(''); action();
  }

  /** 两端核对完成后一次恢复表单。等待期间连接或方案修订变化时，保留原表单。 */
  async function applyProfile(selected: DataTransferProfileSummary) {
    if (active.current || readingProfile.current || unknown) return false;
    readingProfile.current = true;
    setLoadingProfile(true);
    try {
      const request = { selected };
      const saved = await invoke('sqliteDataTransferProfiles.read', request);
      if (!alive.current) return false;
      const left = saved.copy.sourceConnectionId, right = saved.targetConnectionId;
      const version = (id: string) => currentVersions.current[id] ?? 0;
      const existing = writesExistingSqliteTables(saved.copy.mode);
      const leftVersion = version(left), rightVersion = version(right);
      const [foundSource, foundTarget] = await Promise.all([
        readCatalogue(left, leftVersion), readCatalogue(right, rightVersion),
      ]);
      if (!alive.current) return false;
      const restored = saved.copy.tables.map((pair): Pair => {
        if (!foundSource.names.includes(pair.source)) throw Error(profileText.sourceMissing(pair.source));
        if (existing && !foundTarget.names.includes(pair.name)) throw Error(profileText.targetMissing(pair.name));
        const targetFilter = 'targetFilter' in pair ? pair.targetFilter : undefined;
        return { source: pair.source, name: pair.name, mode: 'mode' in pair ? pair.mode : undefined, columns: 'columns' in pair ? pair.columns : undefined,
          matchKey: 'matchKey' in pair ? pair.matchKey : undefined,
          foreignKeyRemaps: 'foreignKeyRemaps' in pair ? pair.foreignKeyRemaps : undefined,
          filter: pair.sourceFilter && { mode: pair.sourceFilter.mode, filters: sqliteFilterDrafts(pair.sourceFilter.filters, uid) },
          targetFilter: targetFilter && { mode: targetFilter.mode, filters: sqliteFilterDrafts(targetFilter.filters, uid) } };
      });
      await Promise.all(restored.flatMap(({ name, matchKey, targetFilter }) => matchKey || targetFilter ?
        [invoke('metadata.tableElements', { connectionId: right, database: 'main', table: name, ...(matchKey ? { sqliteTransferKeys: true } : {}) }).then(metadata => {
          if (matchKey && !metadata.sqliteTransferKeys?.some(key => sameSqliteTableTransferMatchKey(key, matchKey)))
            throw Error(profileText.matchKeyMissing(name, matchKey.name));
          const missing = targetFilter?.filters.find(rule => rule.enabled !== false && !metadata.columns.some(column => column.name === rule.column));
          if (missing) throw Error(profileText.targetFilterMissing(name, missing.column));
        })] : []));
      await invoke('sqliteDataTransferProfiles.read', request);
      if (!alive.current) return false;
      if (leftVersion !== version(left) || rightVersion !== version(right)) throw Error(text.changed);
      clearPreview(); setError(''); setReceipt('');
      setSource(left); setTarget(right); setMode(saved.copy.mode); setTables(restored);
      setIncludeTriggers('includeTriggers' in saved.copy && saved.copy.includeTriggers === true);
      setObjects(foundSource); setTargets(existing ? foundTarget : undefined); setSelected([]); setFilter(''); setLoading(false);
      return true;
    } finally {
      readingProfile.current = false;
      if (alive.current) setLoadingProfile(false);
    }
  }

  /** 所有文件写入仍通过原建表应用令牌，迟到的只读预览必须释放。 */
  async function run(apply: boolean) {
    if (active.current || readingProfile.current || !validEndpoints || unknown || !apply && !tableReady) return;
    const reviewed = currentPreview, taskId = uid();
    if (apply && (!reviewed || reviewed !== ownedPreview.current || confirmation !== reviewed.plan.confirmation)) return;
    if (apply && Date.parse(reviewed!.plan.expiresAt) <= Date.now()) { clearPreview(); setError(text.changed); return; }
    if (apply && replacing && reviewed) {
      try { assertSqliteTableMaintenanceTargetAvailable(reviewed.plan.target, useWorkspace.getState()); }
      catch (reason) { setError(errorMessage(reason)); return; }
    }
    const configured = configuration?.value;
    if (!apply && !configured) { setError(configuration?.error ?? text.hint); return; }
    active.current = taskId;
    if (apply) { ownedPreview.current = undefined; setPreview(undefined); setConfirmation(''); }
    else clearPreview();
    setBusy(true); setError(''); setReceipt('');
    try {
      if (apply && reviewed) {
        const result = await invoke('sqlite.tableCreate.apply', { previewId: reviewed.plan.previewId, confirmation, taskId });
        if (!alive.current) return;
        setUnknown(result.outcome === 'unknown');
        setReceipt(result.message);
        if (result.outcome === 'committed' && result.fact.commitAcknowledged) onCommitted(result, reviewed.targetVersion,
          writesExisting ? reviewed.plan.tables ?? [reviewed.plan.target.table] : undefined);
      } else if (configured) {
        const plan = await invoke('sqlite.tableCreate.preview', { connectionId: configured.targetConnectionId, database: 'main', taskId, copy: configured.copy });
        if (!alive.current) { await release(plan.previewId); return; }
        const value = { plan, sourceVersion: versions[source] ?? 0, targetVersion: versions[target] ?? 0 };
        ownedPreview.current = value; setPreview(value);
      }
    } catch (reason) {
      if (alive.current) setError(errorMessage(reason));
    } finally {
      if (apply && reviewed) await release(reviewed.plan.previewId);
      active.current = undefined;
      if (alive.current) { setBusy(false); setStopping(false); }
    }
  }

  function stop() {
    const taskId = active.current;
    if (!taskId || stopping) return;
    setStopping(true);
    void invoke('query.cancel', { taskId }).catch(reason => {
      if (alive.current && active.current === taskId) { setError(errorMessage(reason)); setStopping(false); }
    });
  }

  const close = () => { if (!active.current && !readingProfile.current) onClose(); };
  return <Modal title={text.title} wide onClose={close}>
    <div className="modal-content">
      <NamedProfiles options={configuration?.value} disabled={disabled} limits={dataTransferProfileLimits} text={profileText}
        list={listProfiles} mutate={mutateProfiles} onApply={applyProfile}/>
      <fieldset disabled={disabled}>
        <div className="form-grid">
          <Field label={text.source}><select aria-label={text.source} value={source} onChange={event => edit(() => {
            const id = event.target.value;
            setSource(id); setObjects(undefined); setSelected([]); setTables([]); setFilter('');
            if (target === id) setTarget('');
          })}><option value="">—</option>{connections.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>
          <Field label={text.target}><select aria-label={text.target} value={target} onChange={event => edit(() => {
            setTarget(event.target.value); setTargets(undefined); setTables(previous => previous.map(({ source, name, mode, filter, targetFilter }) =>
              ({ source, name, mode, filter, targetFilter: targetFilter && emptyFilter() })));
          })}>
            <option value="">—</option>{connections.filter(item => item.id !== source && !item.sqlite.readOnly)
              .map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select></Field>
        </div>
        <Field label={text.scope}><select aria-label={text.scope} value={mode}
          onChange={event => edit(() => {
            const value = event.target.value;
            const existing = writesExistingSqliteTables(value);
            setMode(existing || value === 'structure' ? value : 'data');
            if (writesExisting !== existing) setTargets(undefined);
            if (writesExisting !== existing) setTables(previous => previous.map(({ source, name, filter, targetFilter }) =>
              ({ source, name, filter, targetFilter })));
          })}>
          <option value="structure">{text.schema}</option><option value="data">{text.data}</option>
          {sqliteExistingTransferModes.map(value => <option key={value} value={value}>{transferModeLabels[value]}</option>)}
        </select></Field>
        <p>{mixed ? text.mixedHint : writesExisting ? transferHints[mode] : text.hint}</p>
        {!writesExisting && <label className="inline-field"><input type="checkbox" checked={includeTriggers}
          onChange={event => edit(() => setIncludeTriggers(event.target.checked))}/>{text.includeTriggers}</label>}
        <Field label={text.filter}><input disabled={!source || loading} value={filter} onChange={event => { setFilter(event.target.value); setSelected([]); }}/></Field>
        <Field label={text.tables}><select aria-label={text.tables} multiple size={6} value={selected} disabled={loading || !available.length}
          onChange={event => setSelected(Array.from(event.target.selectedOptions, option => option.value))}>
          {available.map(name => <option key={name} value={name}>{name}</option>)}
        </select></Field>
        {loading ? <p role="status">{text.catalogue}</p> : !!source && !available.length && <p>{text.noTables}</p>}
        <button type="button" disabled={!selected.length || tables.length + selected.length > sqliteTableCopyBatchLimit} onClick={() => edit(() => {
          setTables([...tables, ...selected.filter(name => available.includes(name)).map(name => ({ source: name, name }))]); setSelected([]);
        })}>{text.add}</button>
        {tables.map(pair => {
          const tableMode = pair.mode ?? mode;
          const keyed = sqliteTableTransferUsesKey(tableMode);
          return <div key={pair.source}>
            <div className="inline-field">
              {writesExisting && <Field label={text.tableMode(pair.source)}><select aria-label={text.tableMode(pair.source)}
                value={pair.mode ?? ''} onChange={event => edit(() => {
                  const value = event.target.value;
                  const override = writesExistingSqliteTables(value) ? value : undefined;
                  setTables(previous => previous.map(item => item.source === pair.source ? { ...item, mode: override } : item));
              })}>
              <option value="">{text.defaultMode(transferModeLabels[mode])}</option>
              {sqliteExistingTransferModes.map(value => <option key={value} value={value}>{transferModeLabels[value]}</option>)}
            </select></Field>}
            <Field label={text.name(pair.source)}>{writesExisting ? <select aria-label={text.name(pair.source)}
              value={targetNames?.includes(pair.name) ? pair.name : ''} disabled={!targetNames?.length} onChange={event => edit(() =>
                setTables(tables.map(item => item === pair ? { source: item.source, name: event.target.value, mode: item.mode,
                  filter: item.filter, targetFilter: item.targetFilter && emptyFilter() } : item)))}>
              <option value="">—</option>{targetNames?.map(name => <option key={name} value={name}>{name}</option>)}
            </select> : <input aria-label={text.name(pair.source)} value={pair.name} maxLength={510}
              onChange={event => edit(() => setTables(tables.map(item => item === pair ? { ...item, name: event.target.value, targetFilter: item.targetFilter && emptyFilter() } : item)))}/>}</Field>
            <button type="button" onClick={() => edit(() => setTables(tables.filter(item => item !== pair)))}>{text.remove(pair.source)}</button>
          </div>
          {mode !== 'structure' && <SqliteTransferFilter key={JSON.stringify([source, versions[source]])} connectionId={source}
            table={pair.source} title={text.sourceFilter(pair.source)} draft={pair.filter} disabled={disabled} onChange={update => edit(() => setTables(previous => previous.map(item =>
              item.source === pair.source ? { ...item, filter: update(item.filter ?? emptyFilter()) } : item)))}/>}
          {tableMode === 'replace' && targetNames?.includes(pair.name) && <>
            <Field label={text.targetScope(pair.source)}><select aria-label={text.targetScope(pair.source)}
              value={pair.targetFilter ? 'filtered' : 'all'} onChange={event => edit(() =>
                setTables(tables.map(item => item === pair ? { ...item, targetFilter: event.target.value === 'filtered' ? emptyFilter() : undefined } : item)))}>
              <option value="all">{text.allTarget}</option><option value="filtered">{text.filteredTarget}</option>
            </select></Field>
            {pair.targetFilter && <>
              <SqliteTransferFilter key={JSON.stringify(['target', target, pair.name, versions[target]])} connectionId={target} table={pair.name}
                title={text.targetFilter(pair.source)} targetScope draft={pair.targetFilter} disabled={disabled}
                onChange={update => edit(() => setTables(previous => previous.map(item =>
                  item.source === pair.source && item.targetFilter ? { ...item, targetFilter: update(item.targetFilter) } : item)))}/>
              {!hasActiveFilter(pair.targetFilter) && <p role="alert">{text.targetFilterRequired(pair.name)}</p>}
            </>}
          </>}
          {writesExisting && targetNames?.includes(pair.name) && <SqliteTransferMapping key={JSON.stringify([source, target, pair.name, versions[source], versions[target]])}
            source={source} target={target} sourceTable={pair.source} targetTable={pair.name} columns={pair.columns}
            allowMatchKey={keyed} matchKey={keyed ? pair.matchKey : undefined}
            sourceTables={names} targetTables={targetNames} remaps={pair.foreignKeyRemaps ?? []}
            onRemaps={foreignKeyRemaps => edit(() => setTables(tables.map(item => item === pair ? { ...item, foreignKeyRemaps } : item)))}
            onMatchKey={matchKey => edit(() => setTables(tables.map(item => item === pair ? { ...item, matchKey } : item)))}
            onChange={columns => edit(() => setTables(tables.map(item => item === pair ? { ...item, columns } : item)))}/>}
        </div>;
        })}
      </fieldset>
      {currentPreview && <fieldset disabled={disabled}>
        <legend>{text.preview}</legend>
        <p>{connections.find(item => item.id === target)?.name} / main</p>
        <ol>{(currentPreview.plan.tables ?? [currentPreview.plan.target.table]).map(name => <li key={name}>{name}</li>)}</ol>
        {currentPreview.plan.warnings.map(warning => <p key={warning}>{warning}</p>)}
        <pre className="pg-create-sql">{currentPreview.plan.sql.join(';\n\n') + ';'}</pre>
        <Field label={replacing ? text.confirmReplace : currentPreview.plan.tables ? text.confirm : text.confirmTable}><input
          aria-label={replacing ? text.confirmReplace : currentPreview.plan.tables ? text.confirm : text.confirmTable} value={confirmation} placeholder={currentPreview.plan.confirmation}
          onChange={event => setConfirmation(event.target.value)}/></Field>
      </fieldset>}
      {preview && !currentPreview && <p role="alert">{text.changed}</p>}
      {busy && <p role="status">{stopping ? text.stopping : text.busy}</p>}
      {loadingProfile && <p role="status">{profileText.checking}</p>}
      {receipt && <p role="status">{receipt}</p>}
      <ErrorBox message={unknown ? text.unknown : error}/>
    </div>
    <footer className="modal-footer">
      <button disabled={busy || loadingProfile} onClick={close}>{text.close}</button>
      {busy && <button disabled={stopping} onClick={stop}>{text.stop}</button>}
      <button disabled={disabled || loading || !validEndpoints || !tableReady || !targetFiltersReady} onClick={() => void run(false)}>{text.preview}</button>
      <button className="primary" disabled={disabled || !currentPreview || confirmation !== currentPreview.plan.confirmation}
        onClick={() => void run(true)}>{replacing ? mixed ? text.applyMixedReplace : text.applyReplace : text.apply}</button>
    </footer>
  </Modal>;
}
