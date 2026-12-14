import { useEffect, useRef, useState } from 'react';
import type { DatabaseObject, FileChoice, FilterMode, FilterRule } from '../../shared/contracts';
import { postgresRelationName } from '../../shared/postgresSql';
import { EXCEL_LIMITS, excelWorksheetNames } from '../../shared/excelTransfer';
import type { SqliteWorkbookExportInput } from '../../shared/sqliteTableExport';
import { acquireWorkspaceBusy, useWorkspace } from '../store';
import { errorMessage, invoke, kindLabels, uid } from '../lib';
import { readObjectIdentifiers } from '../objectIdentifiers';
import { sqliteTableDraft, type SqliteFilterDraft } from '../sqliteTableBrowser';
import { checkTableFilteredExportOutput } from '../tableFilteredExportUi';
import { mysqlWorkbookExportZh, postgresWorkbookExportZh, sqliteWorkbookExportZh } from '../locales/workbookExport.zh-CN';
import { SqliteTableFilters } from './SqliteTableFilters';
import { TableFilterPanel } from './TableFilterPanel';
import { ErrorBox, Field, Modal, Spinner } from './ui';

type Operation = { taskId?: string; stop?: Promise<unknown>; reading?: true };
type ObjectChoice = { name: string; kind: 'table' | 'view' };
type SheetSettings = { columns?: string[]; mode: FilterMode; rules: FilterRule[]; sqliteMode: 'and' | 'or'; sqliteRules: SqliteFilterDraft[] };
const defaultSettings: SheetSettings = { mode: 'all', rules: [], sqliteMode: 'and', sqliteRules: [] };
interface Props {
  connectionId: string; database: string; dialect: 'sqlite' | 'postgresql' | 'mysql' | 'mariadb'; tabId: string; objects: readonly DatabaseObject[];
  current(): boolean; onClose(): void;
}

/** 选文件与实际导出均占用原标签，重载或换绑后不会发送旧选择。 */
export function WorkbookExportDialog({ connectionId, database, dialect, tabId, objects, current, onClose }: Props) {
  const text = dialect === 'postgresql' ? postgresWorkbookExportZh : dialect === 'sqlite' ? sqliteWorkbookExportZh : mysqlWorkbookExportZh(dialect);
  const [selected, setSelected] = useState<ObjectChoice[]>([]), [search, setSearch] = useState('');
  const [sheet, setSheet] = useState('');
  const [drafts, setDrafts] = useState(new Map<string, SheetSettings>());
  const [catalogues, setCatalogues] = useState(new Map<string, string[]>());
  const [file, setFile] = useState<FileChoice | null>(null), [done, setDone] = useState<number>();
  const [busy, setBusy] = useState(false), [cancelling, setCancelling] = useState(false), [error, setError] = useState('');
  const active = useRef<Operation | undefined>(undefined), mounted = useRef(true);
  const choices = objects.filter((object): object is ObjectChoice => (object.kind === 'table' || object.kind === 'view') &&
    object.name.toLocaleLowerCase().includes(search.toLocaleLowerCase()));
  const names = excelWorksheetNames(selected.map(object => dialect === 'postgresql' ? postgresRelationName(object.name).name : object.name));
  const valid = current(), locked = busy || done !== undefined || !valid;
  const missingFields = selected.some(object => drafts.get(object.name)?.columns?.length === 0);
  const ready = selected.length >= 2 && !missingFields;
  const editing = selected.find(object => object.name === sheet), fields = catalogues.get(sheet);
  const settings = drafts.get(sheet) ?? defaultSettings;
  const checkedFields = settings.columns ?? fields ?? [];

  function stop() {
    const operation = active.current;
    if (!operation?.taskId || operation.stop) return;
    if (mounted.current) setCancelling(true);
    operation.stop = invoke('query.cancel', { taskId: operation.taskId }).catch(reason => {
      if (mounted.current) setError(errorMessage(reason));
    });
  }
  useEffect(() => {
    mounted.current = true;
    const off = useWorkspace.subscribe(() => { if (!current()) stop(); });
    return () => { mounted.current = false; off(); stop(); };
  }, [current]);

  function toggle(object: ObjectChoice) {
    if (active.current || !current() || done !== undefined) return;
    const exists = selected.some(item => item.name === object.name);
    if (!exists && selected.length === EXCEL_LIMITS.maxSheets) return;
    setSelected(exists ? selected.filter(item => item.name !== object.name) : [...selected, object]);
    if (exists) {
      setDrafts(previous => { const next = new Map(previous); next.delete(object.name); return next; });
      if (sheet === object.name) setSheet('');
    }
    setFile(null); setError('');
  }

  function editSheet(update: (settings: SheetSettings) => SheetSettings): boolean {
    if (!editing || active.current || !current() || done !== undefined) return false;
    setDrafts(previous => new Map(previous).set(editing.name, update(previous.get(editing.name) ?? defaultSettings)));
    setFile(null); setError('');
    return true;
  }

  /** 字段只在配置该工作表时读取。目录回包仍须属于同一个对象窗口。 */
  async function readFields(object: ObjectChoice) {
    if (active.current || !current() || done !== undefined || catalogues.has(object.name)) return;
    const profile = useWorkspace.getState().connections.find(item => item.id === connectionId);
    if (!profile) return;
    const operation: Operation = { reading: true };
    active.current = operation; setBusy(true); setError('');
    let lease: ReturnType<typeof acquireWorkspaceBusy> | undefined;
    try {
      lease = acquireWorkspaceBusy(tabId);
      const owned = () => mounted.current && current() && active.current === operation;
      if (!owned()) return;
      const result = await readObjectIdentifiers(profile, { connectionId, database, ...object }, owned);
      if (result && owned()) setCatalogues(previous => new Map(previous).set(object.name, result.identifiers.map(column => column.name)));
    } catch (reason) { if (mounted.current && current()) setError(errorMessage(reason)); }
    finally {
      lease?.release(); active.current = undefined;
      if (mounted.current) setBusy(false);
    }
  }

  function sqliteObjects(): SqliteWorkbookExportInput['objects'] {
    return selected.map(object => {
      const draft = drafts.get(object.name);
      const columns = draft?.columns;
      if (!draft?.sqliteRules.length) return { ...object, ...(columns ? { columns } : {}) };
      const { mode, filters } = sqliteTableDraft({ connectionId, database: 'main', table: object.name }, 1, draft.sqliteMode, draft.sqliteRules, []);
      return { ...object, ...(columns ? { columns } : {}), filter: { mode, filters } };
    });
  }

  async function run(exporting: boolean) {
    if (active.current || !current() || !ready || done !== undefined || exporting && !file) return;
    const operation: Operation = exporting ? { taskId: uid() } : {};
    active.current = operation;
    setBusy(true); setError('');
    let lease: ReturnType<typeof acquireWorkspaceBusy> | undefined;
    try {
      lease = acquireWorkspaceBusy(tabId);
      if (!current()) throw Error(text.stale);
      const sqlite = dialect === 'sqlite' ? sqliteObjects() : undefined;
      if (!exporting) {
        const result = await invoke('files.choose', { purpose: 'export', format: 'xlsx', suggestedName: text.suggestedName });
        if (result && mounted.current && current()) setFile(result);
      } else {
        setFile(null);
        const input = { connectionId, database, fileToken: file!.token, taskId: operation.taskId!,
          objects: selected.map(object => {
            const draft = drafts.get(object.name);
            return { ...object, ...(draft?.columns ? { columns: draft.columns } : {}),
              ...(draft?.rules.length ? { filter: { mode: draft.mode, rules: draft.rules } } : {}) };
          }) };
        const output = checkTableFilteredExportOutput(dialect === 'postgresql'
          ? await invoke('postgres.workbookExport', input)
          : sqlite ? await invoke('sqlite.workbookExport', { ...input, objects: sqlite, database: 'main', format: 'xlsx', encoding: 'utf8' })
            : await invoke('mysql.workbookExport', input));
        if (mounted.current) { setFile(file); setDone(output.rows); }
        else useWorkspace.getState().notify(text.complete(selected.length, output.rows));
      }
    } catch (reason) { if (mounted.current) setError(errorMessage(reason)); }
    finally {
      await operation.stop;
      lease?.release(); active.current = undefined;
      if (mounted.current) { setBusy(false); setCancelling(false); }
    }
  }

  const close = () => { if (!active.current) onClose(); };
  return <Modal title={text.title} wide onClose={close}>
    <div className="modal-content">
      <p>{text.hint}</p>
      <Field label={text.search}><input aria-label={text.search} disabled={locked} value={search} onChange={event => setSearch(event.target.value)}/></Field>
      <div style={{ maxHeight: '25vh', overflow: 'auto' }}>
        {choices.map(object => {
          const checked = selected.some(item => item.name === object.name);
          return <div key={object.name}><label className="check"><input type="checkbox" checked={checked}
            disabled={locked || !checked && selected.length >= EXCEL_LIMITS.maxSheets}
            onChange={() => toggle(object)}/>{object.name} · {kindLabels[object.kind]}</label></div>;
        })}
      </div>
      <p>{text.selected(selected.length, EXCEL_LIMITS.maxSheets)}</p>
      {!!selected.length && <ol aria-label={text.order}>{selected.map((object, index) => <li key={object.name}>
        {object.name} → {names[index]}
      </li>)}</ol>}
      {!!selected.length && <Field label={text.configure}>
        <select aria-label={text.configure} disabled={locked} value={sheet} onChange={event => {
          if (active.current || !current() || done !== undefined) return;
          const name = event.target.value;
          setSheet(name); setError('');
          const object = selected.find(item => item.name === name);
          if (object) void readFields(object);
        }}><option value="">—</option>{selected.map(object => <option key={object.name}>{object.name}</option>)}</select>
      </Field>}
      {editing && (fields ? <fieldset key={sheet} disabled={locked}>
        <legend>{editing.name}</legend>
        <fieldset><legend>{text.fields}</legend>
          <button type="button" onClick={() => editSheet(value => ({ ...value, columns: undefined }))}>{text.selectAllFields}</button>
          <div className="check-row">{fields.map(name => <label className="check" key={name}>
            <input type="checkbox" checked={checkedFields.includes(name)} onChange={event => {
              const checked = event.target.checked;
              editSheet(value => {
                const previous = new Set(value.columns ?? fields);
                if (checked) previous.add(name); else previous.delete(name);
                return { ...value, columns: fields.filter(field => previous.has(field)) };
              });
            }}/>{name}</label>)}</div>
        </fieldset>
        {dialect === 'sqlite' ? <SqliteTableFilters names={fields} filters={settings.sqliteRules} mode={settings.sqliteMode}
          title={text.filter} enabledHint={text.sqliteFilterHint} disabled={locked} current={current} id={uid}
          onMode={sqliteMode => editSheet(value => ({ ...value, sqliteMode }))}
          onFilters={update => editSheet(value => ({ ...value, sqliteRules: update(value.sqliteRules) }))}/>
          : <fieldset><legend>{text.filter}</legend><TableFilterPanel columns={fields} filters={settings.rules} mode={settings.mode}
            disabled={locked} applyOnInputEnter onModeChange={mode => editSheet(value => ({ ...value, mode }))}
            onFiltersChange={rules => editSheet(value => ({ ...value, rules }))}/></fieldset>}
      </fieldset> : !busy && <button type="button" disabled={locked} onClick={() => void readFields(editing)}>{text.readFields}</button>)}
      {missingFields && <p>{text.emptyFields}</p>}
      <button type="button" disabled={locked || !ready} onClick={() => void run(false)}>{file?.name ?? text.choose}</button>
      {busy && <Spinner text={active.current?.taskId ? text.exporting : active.current?.reading ? text.readingFields : undefined}/>}
      {done !== undefined && <p role="status">{text.complete(selected.length, done)}</p>}
      <ErrorBox message={error || (!valid && done === undefined ? text.stale : '')}/>
    </div>
    <footer className="modal-footer"><button type="button" disabled={busy} onClick={close}>{text.close}</button><span className="grow"/>
      {busy && active.current?.taskId && <button type="button" disabled={cancelling} onClick={stop}>{text.cancel}</button>}
      {done === undefined && <button type="button" className="primary" disabled={locked || !file || !ready} onClick={() => void run(true)}>{text.export}</button>}
    </footer>
  </Modal>;
}
