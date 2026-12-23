import { useEffect, useId, useRef, useState } from 'react';
import { createsMysqlDataTransferTable, isMysqlDataTransferExistingTableMode, isMysqlDataTransferPrimaryMode, isMysqlDataTransferReplacement,
  mysqlDataTransferConfigurationSchema, mysqlDataTransferEndpointSchema, mysqlDataTransferTableModes, mysqlDataTransferFieldMappingSchema,
  mysqlDataTransferLimits, mysqlDataTransferPreviewSchema, mysqlDataTransferTableContents, mysqlDataTransferTargetNames, mysqlDataTransferTableKey, mysqlDataTransferTitle,
  type MysqlDataTransferConfiguration, type MysqlDataTransferEndpoint, type MysqlDataTransferPreview, type MysqlDataTransferResult,
  type MysqlDataTransferCollationChoices, type MysqlDataTransferCollationMapping,
  type MysqlDataTransferFieldMapping, type MysqlDataTransferMatchKey, type MysqlDataTransferParentMapping, type MysqlDataTransferRowFilter, type MysqlDataTransferStructureSelection,
  type MysqlDataTransferTableContent, type MysqlDataTransferTableName, type MysqlDataTransferTableReference,
  type MysqlDataTransferTriggerMapping, type MysqlDataTransferViewMapping } from '../../shared/mysqlDataTransfer';
import { mysqlDataTransferProfileLimits, type MysqlDataTransferProfileSummary } from '../../shared/mysqlDataTransferProfiles';
import { mysqlBackupTableName } from '../../shared/mysqlDatabaseBackup';
import { errorMessage, invoke, uid } from '../lib';
import { collectMysqlTransferDependencies } from '../mysqlDataTransferDependencies';
import { mysqlDataTransferProfilesZh as profileText, mysqlDataTransferZh as text } from '../locales/mysqlDataTransfer.zh-CN';
import { dataCompareBatchZh as compareText } from '../locales/dataCompareBatch.zh-CN';
import { mysqlComparedFields } from '../comparedTableTransfer';
import { mysqlTransferComparison, type TransferReview } from '../transferDataCompare';
import type { NamedProfileChange } from './NamedProfiles';
import { TransferNamedProfiles } from './TransferNamedProfiles';
import { useTransferProfileTables, type ProfileTableSelection } from './TransferProfileTables';
import { transferProfileTablesZh } from '../locales/transferProfileTables.zh-CN';
import { TransferTablePairPicker } from './TransferTablePairPicker';
import { useTransferBatchFilters } from './TransferBatchFilters';
import { useTransferBatchColumns } from './TransferBatchColumns';
import { useTransferBatchModes } from './TransferBatchModes';
import { useTransferBatchNames } from './TransferBatchNames';
import { useTransferInspection } from './TransferInspection';
import type { RenderComparedStructure } from '../structureDataCompare';
import { renameTargetFilters, renameTransferMapping, renameTransferKey } from '../transferStructureRenames';
import { useTransferStructure } from './TransferStructure';
import { TransferBatchImpact } from './TransferBatchImpact';
import { useTransferSplit } from './TransferBatchSplit';
import { splitEntries } from '../transferBatchSplit';
import { mysqlImpact } from '../transferBatchImpact';
import type { ModeEdits } from '../transferBatchModes';
import { mysqlTransferFields } from '../transferBatchColumns';
import { PairedDataCompareDialog, TransferReviewActions, type TransferReviewMode } from './PairedDataCompareDialog';
import { TableFilterPanel } from './TableFilterPanel';
import { ErrorBox, Field, Modal, UsageHelp } from './ui';
import '../schemaCompare.css';

const blank = { connectionId: '', database: '' };
const listProfiles = () => invoke('mysqlDataTransferProfiles.list', {});
const tableCaption = ({ name, sourceName, kind }: { name: string; sourceName?: string; kind?: 'view' }) =>
  (kind === 'view' ? text.view + ' ' : '') + (sourceName ? text.tablePair(sourceName, name) : name);
const parentCaption = ({ database, table }: MysqlDataTransferTableReference) => database + '.' + table;
const modeLabel = (mode: MysqlDataTransferTableContent['content']) => mode === 'schema' ? text.structure : text[mode];
type FilterSide = 'source' | 'target';
function mutateProfiles(change: NamedProfileChange<MysqlDataTransferConfiguration>) {
  if (change.kind === 'delete') return invoke('mysqlDataTransferProfiles.mutate', change);
  const profile = { name: change.profile.name, configuration: change.profile.options };
  return invoke('mysqlDataTransferProfiles.mutate', { ...change, profile });
}


function DependencyMappingFields({ labels, references, drafts, targetDatabase, disabled, onChange }: {
  labels: { title: string; hint: string; source: string; database: string; object: string };
  references: ReadonlyMap<string, MysqlDataTransferTableReference>; drafts: ReadonlyMap<string, MysqlDataTransferTableReference>;
  targetDatabase: string; disabled: boolean;
  onChange(source: MysqlDataTransferTableReference, target: MysqlDataTransferTableReference): void;
}) {
  return <fieldset disabled={disabled} className="schema-compare-results">
    <legend>{labels.title}</legend><p>{labels.hint}</p>
    <table><thead><tr><th>{labels.source}</th><th>{labels.database}</th><th>{labels.object}</th></tr></thead>
      <tbody>{[...references].map(([key, ref]) => {
        const draft = drafts.get(key) ?? { database: targetDatabase, table: '' }, caption = parentCaption(ref);
        return <tr key={key}><td>{caption}</td><td>
          <input aria-label={text.parentTargetLabel(labels.database, caption)} value={draft.database}
            onChange={event => onChange(ref, { ...draft, database: event.target.value })}/>
        </td><td>
          <input aria-label={text.parentTargetLabel(labels.object, caption)} value={draft.table}
            onChange={event => onChange(ref, { ...draft, table: event.target.value })}/>
        </td></tr>;
      })}</tbody></table>
  </fieldset>;
}

/** 用当前窗口的一次性预览确认目标；切换来源或选择立即废弃旧预览。 */
export function MysqlDataTransferDialog({ connections, renderStructure, onClose, onRefresh, initialStructure, initialDraft, fromTree, title = mysqlDataTransferTitle,
  closeLabel = initialDraft && !fromTree ? compareText.backToDataComparison : text.close }: {
  connections: readonly { id: string; name: string; database?: string }[];
  onClose(): void; onRefresh(connectionId: string, result?: MysqlDataTransferResult): void;
  initialStructure?: MysqlDataTransferStructureSelection; title?: string; closeLabel?: string;
  fromTree?: boolean;
  renderStructure?: RenderComparedStructure;
  initialDraft?: MysqlDataTransferConfiguration;
}) {
  const [source, setSource] = useState<MysqlDataTransferEndpoint>(initialStructure?.source ?? initialDraft?.source ?? blank);
  const [target, setTarget] = useState<MysqlDataTransferEndpoint>(initialStructure?.target ?? initialDraft?.target ?? blank);
  const [catalogue, setCatalogue] = useState<string[] | null>(null), [allTables, setTables] = useState<string[]>(initialStructure?.tables ?? initialDraft?.tables ?? []), [tableSearch, setTableSearch] = useState('');
  const split = useTransferSplit();
  const tables = split.part ? splitEntries(allTables, split.part.current, name => name) : allTables;
  const [viewCatalogue, setViewCatalogue] = useState<string[] | null>(null), [views, setViews] = useState<string[]>(initialStructure?.views ?? []);
  const [content, setContent] = useState<MysqlDataTransferConfiguration['content']>(initialStructure ? 'schema' : initialDraft?.content ?? 'all');
  const [tableContents, setTableContents] = useState<MysqlDataTransferTableContent[]>(initialDraft?.tableContents ?? []);
  const [includeTriggers, setIncludeTriggers] = useState(initialStructure?.includeTriggers === true);
  const [externalTriggers, setExternalTriggers] = useState<MysqlDataTransferTableReference[]>(initialStructure?.triggerReferences ?? []);
  const [triggerMappings, setTriggerMappings] = useState<MysqlDataTransferTriggerMapping[]>(initialStructure?.triggerMappings ?? []);
  const [externalViews, setExternalViews] = useState<MysqlDataTransferTableReference[]>([]);
  const [viewMappings, setViewMappings] = useState<MysqlDataTransferViewMapping[]>([]);
  const [sourceFilters, setSourceFilters] = useState<MysqlDataTransferRowFilter[]>(initialDraft?.sourceFilters ?? []);
  const [targetFilters, setTargetFilters] = useState<MysqlDataTransferRowFilter[]>([]);
  const [filterTables, setFilterTables] = useState({ source: '', target: '' });
  const [filterEditors, setFilterEditors] = useState<Partial<Record<FilterSide, { table: string; columns: string[] }>>>({});
  const synchronizeViews = initialStructure?.synchronizeViews === true;
  const defaultMode = synchronizeViews ? 'syncViews' : content;
  const currentContents = tableContents.filter(item => tables.includes(item.table));
  const overrides = currentContents.length > 0;
  const contents = mysqlDataTransferTableContents({ tables, content: defaultMode, tableContents: currentContents });
  const creations = tables.filter(table => createsMysqlDataTransferTable(contents.get(table)));
  const existingTableMode = [...contents.values()].some(isMysqlDataTransferExistingTableMode) ||
    !tables.length && isMysqlDataTransferExistingTableMode(defaultMode);
  const mixedCreation = creations.length > 0 && existingTableMode;
  const viewsWithWrites = views.length > 0 && existingTableMode && tables.length > 0;
  const dataTables = tables.filter(table => contents.get(table) !== 'schema');
  const rangeTables = tables.filter(table => contents.get(table) === 'replaceRange');
  const append = !initialStructure && existingTableMode && content === 'append';
  const primaryMode = !initialStructure && existingTableMode && isMysqlDataTransferPrimaryMode(content) ? content : undefined;
  const rangeReplace = rangeTables.length > 0 || !initialStructure && !overrides && content === 'replaceRange';
  const replace = existingTableMode && (overrides ? [...contents.values()].some(isMysqlDataTransferReplacement) : isMysqlDataTransferReplacement(content));
  const triggerOption = !synchronizeViews && creations.length > 0;
  const filterOption = !synchronizeViews && dataTables.length > 0;
  const objects = [...tables, ...views];
  const [mappings, setMappings] = useState<MysqlDataTransferFieldMapping[]>(initialDraft?.mappings ?? []);
  const [tableNames, setTableNames] = useState<MysqlDataTransferTableName[]>(initialDraft?.tableNames ?? []);
  const [parentMappings, setParentMappings] = useState<MysqlDataTransferParentMapping[]>([]);
  const [collationMappings, setCollationMappings] = useState<MysqlDataTransferCollationMapping[]>([]);
  const [collationChoices, setCollationChoices] = useState<MysqlDataTransferCollationChoices[]>([]);
  const [externalParents, setExternalParents] = useState<MysqlDataTransferTableReference[] | null>(null);
  const [targetCatalogue, setTargetCatalogue] = useState<string[]>();
  const targetOptions = useId();
  const [mappingTable, setMappingTable] = useState('');
  const [fieldEditor, setFieldEditor] = useState<{
    table: string; source: { name: string; type: string; generated: boolean }[]; target: { name: string; type: string; generated: boolean }[];
    fields: MysqlDataTransferFieldMapping['fields'];
    matchKeys: MysqlDataTransferMatchKey[];
    matchKey?: MysqlDataTransferMatchKey;
  } | null>(null);
  const [preview, setPreview] = useState<MysqlDataTransferPreview | null>(null), [result, setResult] = useState<MysqlDataTransferResult | null>(null);
  const [dataCheck, setDataCheck] = useState<TransferReview>();
  const [checkingData, setCheckingData] = useState<TransferReviewMode>();
  const [confirm, setConfirm] = useState(''), [acknowledge, setAcknowledge] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [dependencyNotice, setDependencyNotice] = useState('');
  const active = useRef<{ taskId?: string; cancelled?: boolean } | null>(null), lease = useRef<string | null>(null), alive = useRef(true);
  function release() {
    const previewId = lease.current; lease.current = null;
    if (previewId) void invoke('mysql.dataTransfer.release', { previewId }).catch(() => undefined);
  }
  useEffect(() => { alive.current = true; return () => { alive.current = false; release(); }; }, []);
  function invalidate() { release(); split.edited(); setPreview(null); setResult(null); setDataCheck(undefined); setConfirm(''); setAcknowledge(false); setError(''); setDependencyNotice(''); }
  function clearCollationChoices() { setCollationMappings([]); setCollationChoices([]); }
  /** 同步占用窗口，确保重复点击或关闭不能发出第二个请求。 */
  async function run(operation: () => Promise<void | boolean>, taskId?: string, reportToPicker = false): Promise<boolean> {
    if (active.current) return false;
    active.current = { taskId }; setBusy(true); setError('');
    try { return (await operation()) !== false && alive.current; }
    catch (reason) {
      if (reportToPicker) throw reason;
      if (alive.current) setError(errorMessage(reason));
      return false;
    }
    finally { active.current = null; if (alive.current) setBusy(false); }
  }
  useEffect(() => {
    if (!initialDraft) return;
    let current = true;
    queueMicrotask(() => {
      if (!current) return;
      const taskId = uid();
      // 两侧目录查验后展示原配对。异名目标失效时保留草稿，便于修正。
      void run(async () => {
        const names = await invoke('mysql.backup.tables', { ...initialDraft.source, taskId });
        if (!current || active.current?.cancelled) return false;
        const targets = await invoke('mysql.backup.tables', { ...initialDraft.target, taskId });
        if (!current || active.current?.cancelled) return false;
        setCatalogue(names); setTargetCatalogue(targets);
        const missing = initialDraft.tables.filter(name => !names.includes(name));
        if (missing.length) throw Error(profileText.missingTables(missing));
        const missingTargets = initialDraft.tables.map(name => initialDraft.tableNames?.find(pair => pair.source === name)?.target ?? name)
          .filter(name => !targets.includes(name));
        if (missingTargets.length) throw Error(text.invalid + ' ' + missingTargets.join('、'));
        // 直接追加的比较草稿没有经过按键目录核对，补齐显式跳过项后再整体更新。按键草稿保留核对时的目录用于检测漂移。
        if (initialDraft.content === 'append' && initialDraft.mappings?.length) {
          const complete: MysqlDataTransferFieldMapping[] = [];
          for (const mapping of initialDraft.mappings) {
            const taskId = uid();
            active.current!.taskId = taskId;
            const info = await invoke('mysql.dataTransfer.fields', { ...initialDraft.source, table: mapping.table, taskId });
            if (!current || active.current?.cancelled) return false;
            complete.push({ ...mapping, fields: mysqlComparedFields(mapping.fields, info.columns.map(column => column.name)) });
          }
          setMappings(complete);
        }
      }, taskId);
    });
    return () => { current = false; };
  }, [initialDraft]);
  function load() {
    const parsed = mysqlDataTransferEndpointSchema.safeParse(source);
    if (!parsed.success) { setError(text.invalid); return; }
    const taskId = uid();
    void run(async () => {
      invalidate(); setCatalogue(null); setTables([]); setTableSearch(''); setMappings([]); setTableNames(items => items.filter(item => views.includes(item.source))); setFieldEditor(null);
      setTableContents([]);
      clearCollationChoices();
      setExternalParents(null); setParentMappings([]);
      setSourceFilters([]); setTargetFilters([]); setFilterEditors({});
      const names = await invoke('mysql.backup.tables', { ...parsed.data, taskId });
      if (alive.current) setCatalogue(names);
    }, taskId);
  }
  async function readViews(endpoint: MysqlDataTransferEndpoint, taskId: string) {
    const catalogue = await invoke('mysql.schemaCompare.catalogue', { ...endpoint, taskId });
    return catalogue.filter(object => object.view && mysqlBackupTableName.safeParse(object.name).success).map(object => object.name);
  }
  function loadViews() {
    const parsed = mysqlDataTransferEndpointSchema.safeParse(source);
    if (!parsed.success) { setError(text.invalid); return; }
    const taskId = uid();
    void run(async () => {
      const names = await readViews(parsed.data, taskId);
      if (!alive.current || active.current?.cancelled) return;
      const retained = views.filter(name => names.includes(name));
      invalidate(); setViewCatalogue(names); setViews(retained);
      if (retained.length !== views.length) clearCollationChoices();
    }, taskId);
  }
  /** 目录和连接全部复核成功后才更新表单；期间取消或失败时保留当前设置。 */
  function applyProfile(selected: MysqlDataTransferProfileSummary, selection?: ProfileTableSelection) {
    const taskId = uid();
    return run(async () => {
      const draft = selection?.draft;
      if (draft && draft.kind !== 'mysql' || selection && !selection.current()) return false;
      const configuration = draft?.configuration ?? await invoke('mysqlDataTransferProfiles.read', { selected });
      if (!alive.current || active.current?.cancelled) return false;
      const names = await invoke('mysql.backup.tables', { ...configuration.source, taskId });
      if (!alive.current || active.current?.cancelled) return false;
      const available = new Set(names), missing = configuration.tables.filter(name => !available.has(name));
      if (missing.length) throw Error(profileText.missingTables(missing));
      const targets = selection ? await invoke('mysql.backup.tables', { ...configuration.target, taskId }) : undefined;
      if (targets) {
        const absent = [...mysqlDataTransferTargetNames(configuration).values()].filter(name => !targets.includes(name));
        if (absent.length) throw Error(transferProfileTablesZh.missing(absent));
      }
      const availableViews = configuration.views?.length ? await readViews(configuration.source, taskId) : null;
      const missingViews = configuration.views?.filter(name => !availableViews?.includes(name)) ?? [];
      if (missingViews.length) throw Error(profileText.missingViews(missingViews));
      // 目录读取可能等待网络，采纳方案前再次确认同一修订与连接路由。
      await invoke('mysqlDataTransferProfiles.read', { selected });
      if (selection && !selection.current()) return false;
      if (!alive.current || active.current?.cancelled) return false;
      invalidate();
      setSource(configuration.source); setTarget(configuration.target); setContent(configuration.content);
      setTableContents(configuration.tableContents ?? []);
      setCatalogue(names); setTables(configuration.tables); setTableSearch('');
      setIncludeTriggers(configuration.includeTriggers === true);
      setExternalTriggers([]); setTriggerMappings(configuration.triggerMappings ?? []);
      setViewCatalogue(availableViews); setViews(configuration.views ?? []);
      setExternalViews([]); setViewMappings(configuration.viewMappings ?? []);
      setSourceFilters(configuration.sourceFilters ?? []); setTargetFilters(configuration.targetFilters ?? []); setFilterEditors({});
      setMappings(configuration.mappings ?? []); setTableNames(configuration.tableNames ?? []); setTargetCatalogue(targets); setFieldEditor(null);
      setExternalParents(null); setParentMappings(configuration.parentMappings ?? []);
      setCollationChoices([]); setCollationMappings(configuration.collationMappings ?? []);
    }, taskId, !!selection);
  }
  const currentTable = objects.includes(mappingTable) ? mappingTable : objects[0] ?? '';
  const currentTableWrites = isMysqlDataTransferExistingTableMode(contents.get(currentTable));
  const pairMode = !initialStructure && catalogue?.length && isMysqlDataTransferExistingTableMode(content) ? content : undefined;
  const currentFilterTable = (side: FilterSide) => {
    const choices = side === 'target' ? rangeTables : dataTables;
    return choices.includes(filterTables[side]) ? filterTables[side] : choices[0] ?? '';
  };
  const selectedFilters = filterOption ? sourceFilters.filter(filter => filter.filters.length && dataTables.includes(filter.table)) : [];
  const selectedTargetFilters = targetFilters.filter(filter => filter.filters.length && rangeTables.includes(filter.table));
  const currentTableNames = initialStructure ? initialStructure.tableNames ?? [] : tableNames.filter(item => objects.includes(item.source));
  const targetTableOf = (table: string) => currentTableNames.find(item => item.source === table)?.target ?? table;
  const targetName = currentTableNames.find(item => item.source === currentTable)?.target ?? '';
  const currentMappings = mappings.filter(item => isMysqlDataTransferExistingTableMode(contents.get(item.table)))
    .map(({ table, fields, matchKey }) => ({ table, fields, ...(isMysqlDataTransferPrimaryMode(contents.get(table)) && matchKey ? { matchKey } : {}) }));
  const currentMatchKey = currentMappings.find(item => item.table === currentTable)?.matchKey;
  const draftMatchKey = fieldEditor?.matchKey;
  const staleMatchKey = !!draftMatchKey && !fieldEditor?.matchKeys.some(key =>
    key.name === draftMatchKey.name && JSON.stringify(key.columns) === JSON.stringify(draftMatchKey.columns));
  const isExternal = (parent: MysqlDataTransferTableReference) => parent.database !== source.database || !tables.includes(parent.table);
  const currentParentMappings = creations.length ? parentMappings.filter(item => isExternal(item.source)) : [];
  const parentDrafts = new Map(currentParentMappings.map(item => [mysqlDataTransferTableKey(item.source), item.target]));
  const pairedParentNames = new Map(initialStructure?.parentTablePairs?.map(pair => [pair.source, pair.target]));
  const displayedParents = new Map([...(externalParents ?? []), ...currentParentMappings.map(item => item.source)]
    .filter(isExternal).map(parent => [mysqlDataTransferTableKey(parent), parent]));
  const currentTriggerMappings = triggerOption && includeTriggers ? triggerMappings.filter(item => isExternal(item.source)) : [];
  const displayedTriggers = new Map([...externalTriggers, ...currentTriggerMappings.map(item => item.source)]
    .filter(isExternal).map(ref => [mysqlDataTransferTableKey(ref), ref]));
  const triggerDrafts = new Map(currentTriggerMappings.map(item => [mysqlDataTransferTableKey(item.source), item.target]));
  const currentViewMappings = views.length ? viewMappings.filter(item => item.source.database !== source.database) : [];
  const displayedViewDependencies = new Map([...externalViews, ...currentViewMappings.map(item => item.source)]
    .map(ref => [mysqlDataTransferTableKey(ref), ref]));
  const viewDrafts = new Map(currentViewMappings.map(item => [mysqlDataTransferTableKey(item.source), item.target]));
  const boundViewMappings = currentViewMappings.filter(item => item.target.database && item.target.table);
  const canMapCollations = creations.length > 0 || views.length > 0;
  const selectedConfiguration = { source, target, tables, content: defaultMode,
    ...(overrides ? { tableContents: currentContents } : {}),
    ...(triggerOption && includeTriggers ? { includeTriggers: true as const } : {}),
    ...(currentTriggerMappings.length ? { triggerMappings: currentTriggerMappings } : {}),
    ...(views.length ? { views } : {}),
    ...(selectedFilters.length ? { sourceFilters: selectedFilters } : {}),
    ...(selectedTargetFilters.length ? { targetFilters: selectedTargetFilters } : {}),
    ...(boundViewMappings.length ? { viewMappings: boundViewMappings } : {}),
    ...(canMapCollations && collationMappings.length ? { collationMappings } : {}),
    ...(currentMappings.length ? { mappings: currentMappings } : {}), ...(currentTableNames.length ? { tableNames: currentTableNames } : {}),
    ...(currentParentMappings.length ? { parentMappings: currentParentMappings } : {}) };
  /** 补选完成后一次性更新选择。库外依赖保留给显式配对，任何写入仍由原传输预览确认。 */
  function selectDependencies() {
    const from = mysqlDataTransferEndpointSchema.safeParse(source), to = mysqlDataTransferEndpointSchema.safeParse(target);
    if (initialStructure || !from.success || !to.success || !creations.length && !views.length) { setError(text.invalid); return; }
    const taskId = uid();
    void run(async () => {
      setDependencyNotice('');
      function nextTask() {
        if (!alive.current || active.current?.cancelled) throw Error(text.dependenciesCancelled);
        const id = uid();
        active.current!.taskId = id;
        return id;
      }
      const sourceCatalogue = await invoke('mysql.schemaCompare.catalogue', { ...from.data, taskId });
      const targetCatalogue = await invoke('mysql.schemaCompare.catalogue', { ...to.data, taskId: nextTask() });
      const selected = [
        ...tables.map(table => {
          const mode = contents.get(table);
          return { table, kind: 'table' as const, target: targetTableOf(table), ...(createsMysqlDataTransferTable(mode) ? { mode } : {}) };
        }),
        ...views.map(table => ({ table, kind: 'view' as const, target: targetTableOf(table), mode: content === 'all' ? 'all' as const : 'schema' as const })),
      ];
      const additions = await collectMysqlTransferDependencies({ sourceDatabase: from.data.database, targetDatabase: to.data.database,
        sourceCatalogue, targetCatalogue, selected, parentMappings: currentParentMappings, viewMappings: currentViewMappings,
        triggerMappings: currentTriggerMappings,
        read: objects => invoke('mysql.dataTransfer.dependencies', { ...from.data, objects,
          ...(triggerOption && includeTriggers ? { includeTriggers: true } : {}), taskId: nextTask() }) });
      if (!alive.current || active.current?.cancelled) return false;
      const { addedTables, addedViews, externalParents: parents, externalViews: viewRefs, missingMappings } = additions;
      invalidate();
      setExternalParents(parents); setExternalViews(viewRefs);
      if (triggerOption && includeTriggers) {
        setExternalTriggers(additions.externalTriggers);
        setTriggerMappings(additions.triggerMappings);
      }
      const parentKeys = new Set(parents.map(mysqlDataTransferTableKey)), viewKeys = new Set(viewRefs.map(mysqlDataTransferTableKey));
      setParentMappings(items => items.filter(item => parentKeys.has(mysqlDataTransferTableKey(item.source))));
      setViewMappings(items => items.filter(item => viewKeys.has(mysqlDataTransferTableKey(item.source))));
      if (addedTables.length || addedViews.length) {
        const available = sourceCatalogue.filter(object => mysqlBackupTableName.safeParse(object.name).success);
        setCatalogue(available.filter(object => object.innoDB).map(object => object.name));
        setViewCatalogue(available.filter(object => object.view).map(object => object.name));
        setTables([...tables, ...addedTables.map(item => item.table)]);
        setViews([...views, ...addedViews]);
        setTableContents([...currentContents, ...addedTables.filter(item => item.content !== content)]);
        if (addedTables.length) setTableSearch('');
        setCollationChoices([]);
      }
      setDependencyNotice(text.dependenciesSelected(addedTables.length, addedViews.length) +
        (missingMappings.length ? ' ' + text.dependenciesNeedMapping(missingMappings.length) : ''));
    }, taskId);
  }
  /** 目录读取可取消，已保存的父表映射按新的实际引用范围保留。 */
  function loadParentTables() {
    if (!mysqlDataTransferEndpointSchema.safeParse(source).success || !creations.length) { setError(text.invalid); return; }
    const taskId = uid();
    void run(async () => {
      const found = new Map<string, MysqlDataTransferTableReference>();
      let readId = taskId;
      for (const table of creations) {
        active.current!.taskId = readId;
        const info = await invoke('metadata.table', { ...source, table, taskId: readId });
        if (!alive.current || active.current?.cancelled) return false;
        for (const key of info.foreignKeys) {
          const parent = { database: key.referencedDatabase, table: key.referencedTable };
          if (isExternal(parent)) found.set(mysqlDataTransferTableKey(parent), parent);
        }
        if (found.size > mysqlDataTransferLimits.tables) throw Error(text.parentsOverLimit);
        readId = uid();
      }
      invalidate();
      setExternalParents([...found.values()]);
      setParentMappings(items => items.filter(item => found.has(mysqlDataTransferTableKey(item.source))));
    }, taskId);
  }
  function changeParentMapping(parent: MysqlDataTransferTableReference, targetParent: MysqlDataTransferTableReference) {
    invalidate();
    const key = mysqlDataTransferTableKey(parent);
    setParentMappings(items => {
      const kept = items.filter(item => mysqlDataTransferTableKey(item.source) !== key);
      return targetParent.database || targetParent.table ? [...kept, { source: parent, target: targetParent }] : kept;
    });
  }
  function changeDependencyMapping(kind: 'trigger' | 'view', source: MysqlDataTransferTableReference, destination: MysqlDataTransferTableReference) {
    invalidate();
    const update = kind === 'trigger' ? setTriggerMappings : setViewMappings;
    update(items => {
      const kept = items.filter(item => mysqlDataTransferTableKey(item.source) !== mysqlDataTransferTableKey(source));
      return destination.database || destination.table ? [...kept, { source, target: destination }] : kept;
    });
  }
  function loadTargetTables() {
    const endpoint = mysqlDataTransferEndpointSchema.safeParse(target);
    if (!endpoint.success) { setError(text.invalid); return; }
    const taskId = uid();
    void run(async () => {
      setTargetCatalogue(undefined);
      const names = await invoke('mysql.backup.tables', { ...endpoint.data, taskId });
      if (!alive.current || active.current?.cancelled) return false;
      setTargetCatalogue(names);
    }, taskId);
  }
  /** 读取实际端点的完整字段。目标条件随配对绑定，包含映射中跳过的列。 */
  function loadFilterFields(side: FilterSide) {
    const endpoint = mysqlDataTransferEndpointSchema.safeParse(side === 'source' ? source : target), table = currentFilterTable(side);
    if (!endpoint.success || !table) { setError(text.invalid); return; }
    const taskId = uid();
    void run(async () => {
      const info = await invoke('mysql.dataTransfer.fields', { ...endpoint.data, table: side === 'source' ? table : targetTableOf(table), taskId });
      if (!alive.current || active.current?.cancelled) return false;
      if (info.objectKind !== 'table' || info.engine.toUpperCase() !== 'INNODB' || !info.columns.length || info.columns.length > mysqlDataTransferLimits.columns)
        throw Error(side === 'source' ? text.noFilterFields : text.noTargetFilterFields);
      setFilterEditors(editors => ({ ...editors, [side]: { table, columns: info.columns.map(column => column.name) } }));
    }, taskId);
  }
  function changeRowFilter(side: FilterSide, filters: MysqlDataTransferRowFilter['filters'], filterMode: MysqlDataTransferRowFilter['filterMode']): boolean {
    const table = currentFilterTable(side);
    if (active.current || filterEditors[side]?.table !== table) return false;
    invalidate();
    const update = side === 'source' ? setSourceFilters : setTargetFilters;
    update(items => [...items.filter(item => item.table !== table), { table, filters, filterMode }]);
    return true;
  }
  /** 更换目标表要重新读取列目录，避免把另一张表的列映射沿用到新目标。 */
  function changeTargetName(name: string) {
    invalidate(); setFieldEditor(null);
    setMappings(items => items.filter(item => item.table !== currentTable));
    setTargetFilters(items => items.filter(item => item.table !== currentTable));
    setFilterEditors(items => items.target?.table === currentTable ? { ...items, target: undefined } : items);
    setTableNames(items => {
      const kept = items.filter(item => item.source !== currentTable);
      return name ? [...kept, { source: currentTable, target: name }] : kept;
    });
  }
  function loadMappingFields() {
    if (!currentTable || !mysqlDataTransferEndpointSchema.safeParse(source).success || !mysqlDataTransferEndpointSchema.safeParse(target).success) {
      setError(text.invalid); return;
    }
    const taskId = uid(), table = currentTable;
    void run(async () => {
      invalidate(); setFieldEditor(null);
      const left = await invoke('mysql.dataTransfer.fields', { ...source, table, taskId });
      if (!alive.current || active.current?.cancelled) return false;
      const targetTask = uid();
      active.current!.taskId = targetTask;
      const right = await invoke('mysql.dataTransfer.fields', { ...target, table: targetName || table, taskId: targetTask });
      if (!alive.current || active.current?.cancelled) return false;
      if ([left, right].some(info => info.objectKind !== 'table' || info.engine.toUpperCase() !== 'INNODB' ||
          !info.columns.length || info.columns.length > mysqlDataTransferLimits.columns)) throw Error(text.invalidFieldCatalogue);
      const mapping = mappings.find(item => item.table === table);
      const configured = new Map(mapping?.fields.map(field => [field.source, field.target]));
      const names = new Set(right.columns.map(column => column.name));
      setFieldEditor({ table, source: left.columns, target: right.columns, matchKey: mapping?.matchKey,
        matchKeys: right.transferMatchKeys ?? [], fields: left.columns.map(column => {
        const targetName = mapping ? configured.get(column.name) : column.name;
        return { source: column.name, target: targetName && names.has(targetName) ? targetName : null };
      }) });
    }, taskId);
  }
  function saveMapping() {
    if (!fieldEditor) return;
    const writable = new Set(fieldEditor.target.filter(column => !column.generated).map(column => column.name));
    if (!fieldEditor.fields.some(field => field.target !== null && writable.has(field.target))) {
      setError(text.noWritableMapping); return;
    }
    const matchKey = isMysqlDataTransferPrimaryMode(contents.get(fieldEditor.table)) ? fieldEditor.matchKey : undefined;
    if (matchKey) {
      const current = fieldEditor.matchKeys.find(candidate => candidate.name === matchKey.name);
      if (!current || JSON.stringify(current.columns) !== JSON.stringify(matchKey.columns)) {
        setError(text.unavailableMatchKey); return;
      }
      if (matchKey.columns.some(name => !fieldEditor.fields.some(field => field.target === name))) {
        setError(text.unmappedMatchKey); return;
      }
    }
    const mapping = mysqlDataTransferFieldMappingSchema.safeParse({ table: fieldEditor.table, fields: fieldEditor.fields, ...(matchKey ? { matchKey } : {}) });
    if (!mapping.success || !tables.includes(fieldEditor.table)) {
      setError(text.invalidMapping); return;
    }
    invalidate(); setMappings(items => [...items.filter(item => item.table !== fieldEditor.table), mapping.data]); setFieldEditor(null);
  }
  function review() {
    if (split.locked) return;
    // 从比较进入时固定两端，已有表配对只参与解析所选对象的依赖。
    const { viewTablePairs, viewDependencyPairs, parentTablePairs } = initialStructure ?? {};
    const parsed = mysqlDataTransferPreviewSchema.safeParse({ ...selectedConfiguration, ...(viewTablePairs?.length ? { viewTablePairs } : {}),
      ...(viewDependencyPairs?.length ? { viewDependencyPairs } : {}),
      ...(parentTablePairs?.length ? { parentTablePairs } : {}), taskId: uid() });
    if (!parsed.success) {
      const nameIssue = parsed.error.issues.find(issue => ['tableNames', 'parentMappings', 'parentTablePairs', 'triggerMappings', 'viewMappings',
        'viewTablePairs', 'viewDependencyPairs', 'collationMappings', 'sourceFilters', 'targetFilters'].includes(String(issue.path[0])) && issue.path.length === 1);
      setError(nameIssue?.message ?? (parsed.error.issues.some(issue => issue.path[0] === 'triggerMappings') ? text.invalidTriggerMapping :
        parsed.error.issues.some(issue => issue.path[0] === 'sourceFilters') ? text.invalidSourceFilter :
        parsed.error.issues.some(issue => issue.path[0] === 'targetFilters') ? text.invalidTargetFilter :
        parsed.error.issues.some(issue => issue.path[0] === 'viewMappings') ? text.invalidViewMapping :
        parsed.error.issues.some(issue => issue.path[0] === 'parentMappings') ? text.invalidParentMapping : text.invalid));
      return;
    }
    void run(async () => {
      invalidate();
      const response = await invoke('mysql.dataTransfer.preview', parsed.data);
      if (!alive.current) { await invoke('mysql.dataTransfer.release', { previewId: response.previewId }); return; }
      setCollationChoices(response.collationChoices ?? []);
      if (response.triggerDependencies) {
        const found = new Set(response.triggerDependencies.map(item => mysqlDataTransferTableKey(item.source)));
        setExternalTriggers(response.triggerDependencies.map(item => item.source));
        setTriggerMappings(items => items.filter(item => found.has(mysqlDataTransferTableKey(item.source))));
      }
      if (response.viewDependencies) {
        const found = new Set(response.viewDependencies.map(item => mysqlDataTransferTableKey(item.source)));
        setExternalViews(response.viewDependencies.map(item => item.source));
        setViewMappings(items => items.filter(item => found.has(mysqlDataTransferTableKey(item.source))));
      }
      if (!response.collationSelectionRequired) {
        lease.current = response.previewId;
        inspection.remember(response.previewId, mysqlTransferComparison(parsed.data, response));
      }
      setPreview(response);
    }, parsed.data.taskId);
  }
  function apply() {
    if (split.locked || inspection.stale || !preview?.tables.length || lease.current !== preview.previewId || !acknowledge || confirm !== target.database || !configuration.success) return;
    const configuredTransfer = configuration.data;
    const taskId = uid(), approval = preview, previewId = approval.previewId;
    void run(async () => {
      lease.current = null; setPreview(null);
      let response: MysqlDataTransferResult | undefined;
      try {
        response = await invoke('mysql.dataTransfer.apply', { taskId, previewId, source, target, confirmation: confirm, acknowledge: true });
        if (alive.current) {
          setResult(response);
          if (response.status === 'completed' && response.dataOutcome === 'committed') {
            split.settle('committed');
            setDataCheck(mysqlTransferComparison(configuredTransfer, approval, response.tables));
          } else if (response.dataOutcome !== 'rolled-back') split.settle('unknown');
        }
      } finally {
        if (!response && alive.current) split.settle('unknown');
        onRefresh(target.connectionId, response);
        await invoke('mysql.dataTransfer.release', { previewId }).catch(() => undefined);
      }
    }, taskId);
  }
  function selectAllTables() {
    if (!catalogue) return;
    const query = tableSearch.trim().toLocaleLowerCase(), candidates = catalogue.filter(name => name.toLocaleLowerCase().includes(query));
    const merged = [...new Set([...tables, ...candidates])];
    if (merged.length + views.length > mysqlDataTransferLimits.tables) { setError(text.tooManyTables(mysqlDataTransferLimits.tables)); return; }
    invalidate(); setTables(merged); setExternalParents(null);
    setCollationChoices([]);
  }
  function clearTables() {
    invalidate(); setTables([]); setMappings([]); setTableNames(items => items.filter(item => views.includes(item.source))); setFieldEditor(null); setExternalParents(null); setParentMappings([]);
    setTableContents([]);
    clearCollationChoices();
    setSourceFilters([]); setTargetFilters([]); setFilterEditors({});
  }
  /** 逐表和批量共用切换逻辑。只有实际方式改变的表需要丢弃原替换条件，不影响其他表的编辑器。 */
  function changeTableContents(changes: ModeEdits<MysqlDataTransferTableContent['content']>) {
    if (synchronizeViews || active.current || busy) return;
    const reset = new Set<string>();
    for (const [table, choice] of changes) {
      if (!contents.has(table) || (initialStructure && choice && !createsMysqlDataTransferTable(choice))) return;
      if ((choice ?? content) !== contents.get(table)) reset.add(table);
    }
    invalidate(); setExternalParents(null);
    if (fieldEditor && changes.has(fieldEditor.table)) setFieldEditor(null);
    setTableContents(items => [...items.filter(item => !changes.has(item.table)),
      ...[...changes].flatMap(([table, choice]) => choice ? [{ table, content: choice }] : [])]);
    if (reset.size) {
      setTargetFilters(items => items.filter(item => !reset.has(item.table)));
      setFilterEditors(items => items.target && reset.has(items.target.table) ? { ...items, target: undefined } : items);
    }
  }
  function tableModeField(table: string, modes: readonly MysqlDataTransferTableContent['content'][]) {
    return <Field label={text.tableMode}><select aria-label={text.tableModeFor(table)} disabled={busy}
      value={currentContents.find(item => item.table === table)?.content ?? ''} onChange={event =>
        changeTableContents(new Map([[table, modes.find(mode => mode === event.target.value)]]))}>
      <option value="">{text.inheritMode(content === 'syncViews' ? text.structure : modeLabel(content))}</option>
      {modes.map(mode => <option key={mode} value={mode}>{modeLabel(mode)}</option>)}
    </select></Field>;
  }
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
  function rowFilterFields(side: FilterSide) {
    const targetSide = side === 'target', table = currentFilterTable(side), editor = filterEditors[side];
    const filters = targetSide ? selectedTargetFilters : selectedFilters;
    const current = (targetSide ? targetFilters : sourceFilters).find(item => item.table === table);
    const choiceLabel = targetSide ? text.chooseTargetFilterTable : text.chooseFilterTable;
    const caption = (name: string) => targetSide && targetTableOf(name) !== name ? text.tablePair(name, targetTableOf(name)) : name;
    return <details>
      <summary>{targetSide ? text.targetFilters : text.sourceFilters}</summary>
      <p>{targetSide ? text.targetFilterHint : text.sourceFilterHint}</p>
      {!!filters.length && <ul>{filters.map(item => <li key={item.table}>
        {text.filterSummary(caption(item.table), item.filters.filter(rule => rule.enabled !== false).length, item.filters.length)}
      </li>)}</ul>}
      <Field label={choiceLabel}><select aria-label={choiceLabel} value={table} disabled={busy} onChange={event => {
        setFilterTables(items => ({ ...items, [side]: event.target.value }));
        setFilterEditors(items => ({ ...items, [side]: undefined }));
      }}>{(targetSide ? rangeTables : tables).map(name => <option key={name} value={name}>{caption(name)}</option>)}</select></Field>
      <button type="button" disabled={busy} onClick={() => loadFilterFields(side)}>{targetSide ? text.readTargetFilterFields : text.readFilterFields}</button>
      {editor?.table === table && <TableFilterPanel key={table} columns={editor.columns}
        filters={current?.filters ?? []} mode={current?.filterMode ?? 'all'} disabled={busy} applyOnInputEnter
        onFiltersChange={filters => changeRowFilter(side, filters, current?.filterMode ?? 'all')}
        onModeChange={filterMode => changeRowFilter(side, current?.filters ?? [], filterMode)}/>}
    </details>;
  }
  const close = () => { if (!active.current) onClose(); };
  const endpointName = (value: MysqlDataTransferEndpoint) =>
    (connections.find(item => item.id === value.connectionId)?.name ?? value.connectionId) + ' · ' + value.database;
  const configuration = mysqlDataTransferConfigurationSchema.safeParse(selectedConfiguration);
  const impact = preview ? mysqlImpact(preview, content) : [];
  const groups = split.controls({
    profile: configuration.success ? { kind: 'mysql', configuration: configuration.data } : undefined,
    source, target, rows: impact, id: preview?.previewId, busy,
    pairs: tables.map(name => ({ source: name, target: targetTableOf(name) })),
    available: !initialStructure && !creations.length && !views.length && !fieldEditor && configuration.success &&
      !!preview && lease.current === preview.previewId,
    reset: invalidate,
    advance(remaining) {
      // 已提交表重新加入时必须按新配对编辑，不能复用旧别名、键、筛选及覆盖方式。
      const next = splitEntries(allTables, remaining, name => name);
      const keep = ({ table }: { table: string }) => next.includes(table);
      setTables(next); setTableContents(items => items.filter(keep));
      setTableNames(items => items.filter(item => next.includes(item.source)));
      setMappings(items => items.filter(keep)); setSourceFilters(items => items.filter(keep)); setTargetFilters(items => items.filter(keep));
      setFilterEditors({}); setFieldEditor(null); setMappingTable(''); setExternalParents(null);
    },
  });
  const inspection = useTransferInspection({ connections, id: preview?.previewId, busy,
    renderSplit: groups.fromComparison, resetApproval() { setConfirm(''); setAcknowledge(false); } });
  const filteredDestinations = new Set(preview?.sourceSelection?.filter(item => item.filtered).map(item => item.name));
  const shownSourceRows = preview?.sourceSelection?.filter(item => overrides ? item.content === 'append' || item.content === 'all' : !preview.replacement && !preview.merge) ?? [];
  const sqlSteps = preview ? [
    ...preview.tables.filter(item => item.kind !== 'view' && (mixedCreation ? createsMysqlDataTransferTable(item.content) : !existingTableMode)),
    ...preview.foreignKeyStatements, ...preview.tables.filter(item => item.kind === 'view'),
    ...preview.replacement?.deletes ?? [], ...preview.merge?.flatMap(item => item.updateSql ? [{ sql: item.updateSql }] : []) ?? [],
    ...preview.tables.filter(item => item.kind !== 'view' && (mixedCreation ? isMysqlDataTransferExistingTableMode(item.content) : existingTableMode)),
  ].filter(item => item.sql) : [];
  const batchNames = useTransferBatchNames({
    family: 'mysql', source, target, disabled: busy || !!initialStructure || !mysqlDataTransferEndpointSchema.safeParse(target).success,
    rows: [...creations, ...views].map(source => ({ source, name: targetTableOf(source), view: views.includes(source) })),
    reserved: [...tables.filter(table => !creations.includes(table)).map(targetTableOf),
      ...[...currentParentMappings, ...currentViewMappings, ...currentTriggerMappings]
        .filter(item => item.target.database.toLowerCase() === target.database.toLowerCase()).map(item => item.target.table)],
    apply(changes) {
      if (active.current || initialStructure || split.part) return;
      invalidate();
      // 改名只影响新对象。保留混合批次中已有表的列映射、替换条件和所有来源筛选。
      if (fieldEditor && changes.has(fieldEditor.table)) setFieldEditor(null);
      setMappings(items => items.filter(item => !changes.has(item.table)));
      setTargetFilters(items => items.filter(item => !changes.has(item.table)));
      setFilterEditors(items => items.target && changes.has(items.target.table) ? { ...items, target: undefined } : items);
      setTableNames(items => [...items.filter(item => !changes.has(item.source)),
        ...[...changes].flatMap(([source, { name }]) => name === source ? [] : [{ source, target: name }])]);
    },
  });
  const batchModes = useTransferBatchModes<MysqlDataTransferTableContent['content']>({
    family: 'mysql', source, target, disabled: busy || synchronizeViews, batch: content === 'syncViews' ? 'schema' : content,
    choices: initialStructure ? ['schema', 'all'] : mysqlDataTransferTableModes, label: modeLabel, apply: changeTableContents,
    rows: tables.map(table => ({ source: table, target: targetTableOf(table), mode: currentContents.find(item => item.table === table)?.content,
      key: mappings.find(item => item.table === table)?.matchKey?.columns, editing: fieldEditor?.table === table,
      filtered: sourceFilters.some(item => item.table === table && item.filters.length > 0),
      targetFiltered: selectedTargetFilters.some(item => item.table === table) })),
  });
  const existingRows = dataTables.flatMap(table => {
    const action = contents.get(table);
    if (!isMysqlDataTransferExistingTableMode(action)) return [];
    const mapping = currentMappings.find(item => item.table === table);
    return [{ source: table, target: targetTableOf(table), policy: modeLabel(action), keyed: isMysqlDataTransferPrimaryMode(action),
      updateOnly: action === 'updateExisting', replacing: isMysqlDataTransferReplacement(action),
      editing: fieldEditor?.table === table, explicitKey: mapping?.matchKey, mysqlSources: mapping?.fields.map(field => field.source),
      fields: mapping?.fields.flatMap(({ source, target }) => target === null ? [] : [{ source, target }]) }];
  });
  const batchColumns = useTransferBatchColumns({
    family: 'mysql', source, target, disabled: busy, rows: existingRows,
    apply: changes => {
      if (active.current) return;
      invalidate();
      setMappings(previous => [...previous.filter(item => !changes.has(item.table)), ...[...changes].map(([table, change]) => {
        const matchKey = change.matchKey === undefined ? currentMappings.find(item => item.table === table)?.matchKey : change.matchKey;
        return { table, fields: mysqlTransferFields(change), ...(matchKey ? { matchKey } : {}) };
      })]);
    },
  });
  const batchFilters = useTransferBatchFilters({
    family: 'mysql', source, target, disabled: busy, rows: dataTables.flatMap(table => {
      const action = contents.get(table), filter = sourceFilters.find(item => item.table === table);
      return !action || action === 'syncViews' ? [] : [{ source: table, target: targetTableOf(table), policy: modeLabel(action),
        replacing: isMysqlDataTransferReplacement(action), current: filter && { mode: filter.filterMode, filters: filter.filters } }];
    }),
    apply: changes => {
      if (active.current) return;
      invalidate();
      setSourceFilters(previous => [...previous.filter(item => !changes.has(item.table)), ...[...changes].flatMap(([table, next]) =>
        next ? [{ table, filterMode: next.mode, filters: next.filters }] : [])]);
      setFilterEditors(previous => previous.source && changes.has(previous.source.table) ? { ...previous, source: undefined } : previous);
    },
  });
  const ranges = useTransferBatchFilters({
    side: 'target', family: 'mysql', source, target, disabled: busy,
    rows: tables.flatMap(table => {
      const action = contents.get(table);
      if (!isMysqlDataTransferReplacement(action)) return [];
      const current = selectedTargetFilters.find(item => item.table === table);
      const origin = selectedFilters.find(item => item.table === table);
      return [{ source: table, target: targetTableOf(table), policy: modeLabel(action), replacing: true,
        scope: action === 'replaceRange' ? 'filtered' as const : 'all' as const,
        current: current && { mode: current.filterMode, filters: current.filters },
        origin: origin && { mode: origin.filterMode, filters: origin.filters }, editing: fieldEditor?.table === table,
        mapping: currentMappings.find(item => item.table === table)?.fields }];
    }),
    apply: changes => {
      if (active.current || busy) return;
      // MySQL 的条件替换按来源表名绑定。只在范围类型切换时覆盖逐表方式，不能让同批其他表跟随改变。
      const modes = new Map<string, 'replaceRange' | 'replace'>();
      for (const [table, filter] of changes) {
        const action = contents.get(table);
        if (!isMysqlDataTransferReplacement(action)) return;
        const next = filter ? 'replaceRange' : 'replace';
        if (action !== next) modes.set(table, next);
      }
      invalidate();
      if (modes.size) setTableContents(previous => [...previous.filter(item => !modes.has(item.table)),
        ...[...modes].map(([table, content]) => ({ table, content }))]);
      setTargetFilters(previous => [...previous.filter(item => !changes.has(item.table)), ...[...changes].flatMap(([table, next]) =>
        next ? [{ table, filterMode: next.mode, filters: next.filters }] : [])]);
      setFilterEditors(previous => previous.target && changes.has(previous.target.table) ? { ...previous, target: undefined } : previous);
    },
  });
  const profileTables = useTransferProfileTables({
    kind: 'mysql', connections, target, disabled: !!fieldEditor || !!initialStructure || !!split.part,
    tables: scope => invoke('mysql.backup.tables', { ...scope, taskId: uid() }), apply: applyProfile,
  });
  const structure = useTransferStructure({
    family: 'mysql', connections, source, target, render: initialStructure || result ? undefined : renderStructure,
    rows: existingRows.map(row => ({ ...row, explicitKey: mappings.find(item => item.table === row.source)?.matchKey,
      sourceColumns: sourceFilters.find(item => item.table === row.source)?.filters.map(rule => rule.column),
      targetColumns: targetFilters.find(item => item.table === row.source)?.filters.map(rule => rule.column) })),
    disabled: busy || split.locked, editing: !!fieldEditor,
    discardPreview() {
      if (active.current || fieldEditor) return false;
      invalidate();
      return true;
    },
    returned(notice, changes) {
      if (changes) {
        setMappings(previous => previous.map(item => {
          const change = changes.get(item.table);
          return change ? { ...item, fields: renameTransferMapping(item.fields, change),
            matchKey: renameTransferKey(item.matchKey, change) } : item;
        }));
        setTargetFilters(previous => previous.map(item => {
          const change = changes.get(item.table);
          return change ? { ...item, filters: renameTargetFilters(item.filters, change) } : item;
        }));
      }
      setFilterEditors({}); setDependencyNotice(notice);
    },
  });
  if (checkingData && dataCheck) return <PairedDataCompareDialog configuration={dataCheck} connections={connections}
    afterTransfer transferScopes={checkingData === 'scope' ? dataCheck.transferScopes : undefined} onClose={() => setCheckingData(undefined)}/>;
  return <Modal title={title} wide onClose={close} subdialog={profileTables.dialog || structure.dialog || inspection.dialog || groups.dialog || batchNames.dialog || batchModes.dialog || batchFilters.dialog || ranges.dialog || batchColumns.dialog}><div className="modal-content schema-compare-content">
    {initialDraft && <p>{fromTree ? compareText.transferDraftFromTree : initialDraft.content === 'append' ? compareText.transferDraftFromComparison : compareText.keyedTransferDraft}</p>}
    <UsageHelp><p>{synchronizeViews ? text.viewSyncLimits : initialStructure && !dataTables.length ? text.structureLimits : mixedCreation ? text.mixedCreationLimits : overrides && existingTableMode ? text.mixedLimits : append ? text.appendLimits : primaryMode ? text.mergeLimits :
      rangeReplace ? text.replaceRangeLimits : replace ? text.replaceLimits : text.limits}</p>
      {existingTableMode && <p>{text.existingVersionLimits}</p>}
      <p>{synchronizeViews ? text.viewSyncConsequences : initialStructure && !dataTables.length ? text.structureConsequences : mixedCreation ? text.mixedCreationConsequences : overrides && existingTableMode ? text.mixedConsequences : append ? text.appendConsequences : primaryMode ? text[`${primaryMode}Consequences`] :
        rangeReplace ? text.replaceRangeConsequences : replace ? text.replaceConsequences : text.consequences}</p>
      {viewsWithWrites && <p>{text.viewWriteConsequences}</p>}</UsageHelp><ErrorBox message={error}/>
    {dependencyNotice && <p role="status">{dependencyNotice}</p>}
    {groups.summary}
    {!split.part && <>{initialStructure ? <>
      <p>{endpointName(source)} → {endpointName(target)}</p>
      {!synchronizeViews && tables.length > 0 && <Field label={text.mode}>
        <select aria-label={text.mode} value={content} disabled={busy} onChange={event => {
          invalidate(); setContent(event.target.value === 'all' ? 'all' : 'schema');
        }}>
          <option value="schema">{text.structure}</option><option value="all">{text.all}</option>
        </select>
      </Field>}
      <fieldset><legend>{synchronizeViews ? text.viewSelection : text.tableMapping}</legend><ul>{tables.map(name => <li key={name} className="inline-field">
        <span>{targetTableOf(name) === name ? name : text.tablePair(name, targetTableOf(name))}</span>
        {!synchronizeViews && tableModeField(name, ['schema', 'all'])}</li>)}
        {views.map(name => <li key={name}>{text.view} {targetTableOf(name) === name ? name : text.tablePair(name, targetTableOf(name))}</li>)}</ul></fieldset>
      {batchModes.button}
      {batchFilters.button}
      {filterOption && rowFilterFields('source')}
    </> : <>
    <div className="schema-compare-endpoints">
      {endpoint(text.source, source, value => {
        invalidate(); setSource(value); setCatalogue(null); setTables([]); setTableSearch(''); setMappings([]); setTableNames([]);
        setTableContents([]);
        clearCollationChoices();
        setExternalTriggers([]); setTriggerMappings([]);
        setViewCatalogue(null); setViews([]);
        setExternalViews([]); setViewMappings([]);
        setSourceFilters([]); setTargetFilters([]); setFilterEditors({});
        setFieldEditor(null); setExternalParents(null); setParentMappings([]);
      })}
      {endpoint(text.target, target, value => {
        // 保留显式表名、列映射和筛选，由预览按新目录核对。缓存及跨库依赖仍绑定原目标。
        invalidate(); setTarget(value); setTargetCatalogue(undefined); setFieldEditor(null); setParentMappings([]);
        clearCollationChoices();
        setTriggerMappings([]); setViewMappings([]);
        setFilterEditors(items => ({ ...items, target: undefined }));
      })}
    </div>
    <button onClick={load} disabled={busy || !source.connectionId || !source.database}>{text.load}</button>
    <button onClick={loadViews} disabled={busy || !source.connectionId || !source.database}>{text.loadViews}</button>
    <button type="button" onClick={selectDependencies}
      disabled={busy || !target.connectionId || !target.database || !creations.length && !views.length}>{text.selectDependencies}</button>
    {catalogue?.length === 0 && <p role="status">{text.noTables}</p>}
    {!!catalogue?.length && <fieldset disabled={busy} className="schema-compare-results"><legend>{text.tables}（{tables.length} / {mysqlDataTransferLimits.tables}）</legend><div className="inline-field"><label>{text.tableSearch}<input type="search" aria-label={text.tableSearch} value={tableSearch} onChange={event => setTableSearch(event.target.value)} /></label><button type="button" onClick={selectAllTables} disabled={busy || !catalogue.some(name => name.toLocaleLowerCase().includes(tableSearch.trim().toLocaleLowerCase()))}>{text.selectAll}</button><button type="button" onClick={clearTables} disabled={busy || !tables.length}>{text.clearSelection}</button>{catalogue.length > mysqlDataTransferLimits.tables && <span className="muted small">{text.tooManyTables(mysqlDataTransferLimits.tables)}</span>}</div>
      {!catalogue.some(name => name.toLocaleLowerCase().includes(tableSearch.trim().toLocaleLowerCase())) && <p role="status">{text.noMatchingTables}</p>}
      {catalogue.filter(name => name.toLocaleLowerCase().includes(tableSearch.trim().toLocaleLowerCase())).map(name => <div key={name}><label><input type="checkbox" checked={tables.includes(name)}
        disabled={!tables.includes(name) && objects.length >= mysqlDataTransferLimits.tables}
        onChange={event => {
          invalidate(); setTables(event.target.checked ? [...tables, name] : tables.filter(table => table !== name)); setExternalParents(null);
          setCollationChoices([]);
          if (!event.target.checked) {
            setTableContents(items => items.filter(item => item.table !== name));
            setCollationMappings([]);
            setMappings(items => items.filter(item => item.table !== name)); setTableNames(items => items.filter(item => item.source !== name));
            setSourceFilters(items => items.filter(item => item.table !== name));
            setTargetFilters(items => items.filter(item => item.table !== name));
            setFilterEditors(items => ({ source: items.source?.table === name ? undefined : items.source,
              target: items.target?.table === name ? undefined : items.target }));
            if (fieldEditor?.table === name) setFieldEditor(null);
          }
        }}/> {name}</label></div>)}
    </fieldset>}
    {viewCatalogue?.length === 0 && <p role="status">{text.noViews}</p>}
    {!!viewCatalogue?.length && <fieldset disabled={busy} className="schema-compare-results">
      <legend>{text.views}</legend><p>{text.viewLimits}</p>
      {viewCatalogue.map(name => <label key={name}><input type="checkbox" checked={views.includes(name)}
        disabled={!views.includes(name) && objects.length >= mysqlDataTransferLimits.tables}
        onChange={event => {
          invalidate(); setViews(event.target.checked ? [...views, name] : views.filter(view => view !== name));
          setCollationChoices([]);
          if (!event.target.checked) setCollationMappings([]);
          if (!event.target.checked) setTableNames(items => items.filter(item => item.source !== name));
        }}/> {text.view} {name}</label>)}
    </fieldset>}
    <Field label={text.mode}><select disabled={busy} value={content} onChange={event => {
      invalidate(); setFieldEditor(null);
      const mode = event.target.value;
      setExternalParents(null);
      setTargetFilters(items => items.filter(item => currentContents.some(choice => choice.table === item.table && choice.content === 'replaceRange')));
      setFilterEditors(items => ({ ...items, target: undefined }));
      setContent(mode === 'schema' || isMysqlDataTransferExistingTableMode(mode) ? mode : 'all');
    }}>
      <option value="all">{text.all}</option><option value="schema">{text.structure}</option><option value="append">{text.append}</option>
      <option value="merge">{text.merge}</option>
      <option value="updateExisting">{text.updateExisting}</option>
      <option value="insertMissing">{text.insertMissing}</option>
      <option value="replace">{text.replace}</option>
      <option value="replaceRange">{text.replaceRange}</option>
    </select></Field>
    {pairMode && <button type="button" disabled={busy || !target.connectionId || !target.database}
      onClick={loadTargetTables}>{text.loadTargets}</button>}
    {pairMode && catalogue && targetCatalogue &&
      <TransferTablePairPicker family="mysql" modeLabel={modeLabel(pairMode)} disabled={busy}
        sameScope={source.connectionId === target.connectionId && source.database.toLowerCase() === target.database.toLowerCase()}
        allSources={catalogue} allTargets={targetCatalogue} capacity={mysqlDataTransferLimits.tables - objects.length}
        candidates={catalogue.filter(name => name.toLocaleLowerCase().includes(tableSearch.trim().toLocaleLowerCase()))}
        reserved={objects.map(name => ({ source: name, target: targetTableOf(name) }))}
        append={pairs => {
          if (active.current) return;
          invalidate(); setExternalParents(null); setCollationChoices([]);
          setTables([...tables, ...pairs.map(pair => pair.source)]);
          setTableNames([...currentTableNames, ...pairs.filter(pair => pair.source !== pair.target)]);
        }}/>}
    {!!objects.length && <fieldset disabled={busy} className="schema-compare-results">
      <legend>{text.tableMapping}</legend>
      <div className="inline-field">
        <Field label={text.mappingTable}><select value={currentTable} onChange={event => { setMappingTable(event.target.value); setFieldEditor(null); }}>
          {objects.map(table => <option key={table}>{table}</option>)}
        </select></Field>
        <Field label={text.targetTable}><input value={targetName} placeholder={currentTable} list={targetOptions}
          onChange={event => changeTargetName(event.target.value)}/></Field>
        {tables.includes(currentTable) && tableModeField(currentTable, mysqlDataTransferTableModes)}
        {currentTableWrites && !pairMode && <button type="button" onClick={loadTargetTables}>{text.loadTargets}</button>}
        <datalist id={targetOptions}>{targetCatalogue?.map(name => <option key={name} value={name}/>)}</datalist>
      </div>
      {!!currentTableNames.length && <ul>{currentTableNames.filter(item => item.source !== item.target).map(item =>
        <li key={item.source}>{text.tablePair(item.source, item.target)}</li>)}</ul>}
      {currentTableWrites && <div className="inline-field">
        <button type="button" onClick={loadMappingFields}>{text.loadFields}</button>
        {currentMappings.some(item => item.table === currentTable) ? <>
          <span>{text.mappingSaved}</span>
          {currentMatchKey && <span>{text.matchKeySummary(currentMatchKey.name, currentMatchKey.columns)}</span>}
          <button type="button" onClick={() => {
            invalidate(); setMappings(items => items.filter(item => item.table !== currentTable)); setFieldEditor(null);
          }}>{text.resetMapping}</button>
        </> : <span>{text.mappingDefault}</span>}
      </div>}
      {fieldEditor?.table === currentTable && <>
        {isMysqlDataTransferPrimaryMode(contents.get(currentTable)) && <Field label={text.matchKey}><select
          value={staleMatchKey ? 'stale' : fieldEditor.matchKey ? 'key:' + fieldEditor.matchKey.name : ''} onChange={event => {
          const name = event.target.value.slice(4);
          setFieldEditor({ ...fieldEditor, matchKey: fieldEditor.matchKeys.find(key => key.name === name) });
        }}>
          <option value="">{text.defaultMatchKey}</option>
          {staleMatchKey && <option value="stale" disabled>{text.unavailableMatchKey}</option>}
          {fieldEditor.matchKeys.map(key => <option key={key.name} value={'key:' + key.name}>{text.matchKeySummary(key.name, key.columns)}</option>)}
        </select></Field>}
        <table><thead><tr><th>{text.sourceField}</th><th>{text.targetField}</th></tr></thead>
          <tbody>{fieldEditor.source.map((column, index) => <tr key={column.name}>
            <td>{column.name} · {column.type}{column.generated && ' · ' + text.generatedSource}</td>
            <td><select aria-label={text.mappingTarget(column.name)} value={fieldEditor.fields[index].target ?? ''} onChange={event => {
              const name = event.target.value || null;
              setFieldEditor({ ...fieldEditor, fields: fieldEditor.fields.map(field => field.source === column.name ? { ...field, target: name } : field) });
            }}>
              <option value="">{text.skipField}</option>
              {fieldEditor.target.map(option => <option key={option.name} value={option.name}>{option.name} · {option.type}{option.generated && ' · ' + text.generatedTarget}</option>)}
            </select></td>
          </tr>)}</tbody></table>
        <button type="button" onClick={saveMapping}>{text.saveMapping}</button>
      </>}
    </fieldset>}
    {batchNames.button}
    {batchModes.button}
    {batchColumns.button}
    {batchFilters.button}
    {ranges.button}
    {filterOption && rowFilterFields('source')}
    {rangeReplace && !!tables.length && rowFilterFields('target')}
    <TransferNamedProfiles kind="mysql" options={configuration.data} disabled={busy} limits={mysqlDataTransferProfileLimits} text={profileText}
      list={listProfiles} mutate={mutateProfiles} onApply={applyProfile} selectionAction={profileTables.action}/>
    </>}
    {!!creations.length && <fieldset disabled={busy} className="schema-compare-results">
      <legend>{text.parentMapping}</legend>
      <button type="button" onClick={loadParentTables}>{text.loadParents}</button>
      {!!displayedParents.size && <>
        <p>{pairedParentNames.size ? text.pairedParentMappingHint : text.parentMappingHint}</p>
        <table><thead><tr><th>{text.sourceParent}</th><th>{text.targetParentDatabase}</th><th>{text.targetParentTable}</th></tr></thead>
          <tbody>{[...displayedParents].map(([key, parent]) => {
            const draft = parentDrafts.get(key) ?? { database: '', table: '' };
            const caption = parentCaption(parent), local = parent.database === source.database;
            return <tr key={key}><td>{caption}</td><td>
              <input aria-label={text.parentTargetLabel(text.targetParentDatabase, caption)} value={draft.database}
                placeholder={local ? target.database : undefined} onChange={event => changeParentMapping(parent, { ...draft, database: event.target.value })}/>
            </td><td>
              <input aria-label={text.parentTargetLabel(text.targetParentTable, caption)} value={draft.table}
                placeholder={local ? pairedParentNames.get(parent.table) ?? parent.table : undefined}
                onChange={event => changeParentMapping(parent, { ...draft, table: event.target.value })}/>
            </td></tr>;
          })}</tbody></table>
      </>}
      {externalParents && !displayedParents.size && <p>{text.noExternalParents}</p>}
    </fieldset>}
    {triggerOption && <label><input type="checkbox" checked={includeTriggers} disabled={busy} onChange={event => {
      invalidate(); setIncludeTriggers(event.target.checked);
    }}/> {text.includeTriggers}</label>}
    {triggerOption && includeTriggers && displayedTriggers.size > 0 && <DependencyMappingFields
      labels={{ title: text.triggerMappings, hint: text.triggerMappingHint, source: text.triggerSourceTable,
        database: text.triggerTargetDatabase, object: text.triggerTargetTable }}
      references={displayedTriggers} drafts={triggerDrafts} targetDatabase={target.database} disabled={busy}
      onChange={(ref, destination) => changeDependencyMapping('trigger', ref, destination)}/>}
    {!!views.length && displayedViewDependencies.size > 0 && <DependencyMappingFields
      labels={{ title: text.viewMappings, hint: text.viewMappingHint, source: text.viewSourceObject,
        database: text.viewTargetDatabase, object: text.viewTargetObject }}
      references={displayedViewDependencies} drafts={viewDrafts} targetDatabase={target.database} disabled={busy}
      onChange={(ref, destination) => changeDependencyMapping('view', ref, destination)}/>}
    {canMapCollations && (!!collationChoices.length || !!collationMappings.length) && <fieldset disabled={busy} className="schema-compare-results">
      <legend>{text.collationMappings}</legend>
      <p>{text.collationMappingHint}</p>
      {triggerOption && includeTriggers && <p>{text.triggerCollationMappingHint}</p>}
      {collationChoices.flatMap(group => group.sources.map(({ collation, required }) => {
        const label = text.collationChoice(group.charset, collation);
        const sameSource = (item: MysqlDataTransferCollationMapping) => item.charset === group.charset && item.sourceCollation === collation;
        const value = collationMappings.find(sameSource)?.targetCollation ?? '';
        return <Field label={label} key={group.charset + '/' + collation}><select aria-label={label} value={value}
          onChange={event => {
            const targetCollation = event.target.value;
            invalidate();
            setCollationMappings(items => [...items.filter(item => !sameSource(item)), ...(targetCollation ?
              [{ charset: group.charset, sourceCollation: collation, targetCollation }] : [])]);
          }}>
          <option value="">{required ? text.chooseCollation : text.keepCollation}</option>
          {group.targets.map(name => <option key={name} value={name}>{name}</option>)}
        </select></Field>;
      }))}
      {!collationChoices.length && <ul>{collationMappings.map(item => <li key={item.charset + '/' + item.sourceCollation}>
        {text.tablePair(item.sourceCollation, item.targetCollation)}</li>)}</ul>}
      {!!collationMappings.length && <button type="button" onClick={() => { invalidate(); setCollationMappings([]); }}>{text.clearCollationMappings}</button>}
    </fieldset>}
    </>}
    {preview && <fieldset className="schema-compare-preview transfer-impact-preview" disabled={busy}>
      <legend>{text.preview}</legend>
      <p>{source.database} ({preview.sourceVersion}) → {target.database} ({preview.targetVersion})</p>
      {inspection.warning}
      {!synchronizeViews && <TransferBatchImpact key={preview.previewId} rows={impact} action={groups.action} inspect={inspection.inspect}/>}
      {preview.collationSelectionRequired && <p role="status">{text.collationMappingMissing}</p>}
      {!!preview.collationMappings?.length && <>
        <ul>{preview.collationMappings.map(item => <li key={item.charset + '/' + item.sourceCollation}>
          {text.tablePair(item.sourceCollation, item.targetCollation)}</li>)}</ul>
        <p className="warning-text">{tables.length ? text.collationMappingConsequences : text.collationViewConsequences}</p>
      </>}
      {preview.reusedParents.length > 0 && <p>{text.reusedParents(preview.reusedParents)}</p>}
      {preview.parentMappings && <ul>{preview.parentMappings.map(item =>
        <li key={mysqlDataTransferTableKey(item.source)}>{text.tablePair(parentCaption(item.source), parentCaption(item.target))}</li>)}</ul>}
      {preview.foreignKeyStatements.length > 0 && <p>{text.deferredSteps}</p>}
      {preview.verifyForeignKeysBeforeCommit && <p>{overrides || rangeReplace ? text.verifyRangeForeignKeys : text.verifyForeignKeysBeforeCommit}</p>}
      {!synchronizeViews && preview.tables.some(item => item.kind === 'view') && <p>{text.viewDefiner}</p>}
      {overrides && <ul>{preview.tables.map(table => <li key={table.name}>{tableCaption(table)}{table.content && ' · ' + modeLabel(table.content)}</li>)}</ul>}
      {!overrides && !preview.replacement && !preview.merge && preview.tables.some(table => table.sourceName) && <ul>
        {preview.tables.filter(table => table.sourceName).map(table => <li key={table.name}>{tableCaption(table)}</li>)}
      </ul>}
      {preview.replacement && <ul>{preview.replacement.tables.map(table =>
        <li key={table.name}>{((table.content ?? content) === 'replaceRange' ? text.replaceRangeCount : text.replaceCount)(tableCaption(table), table.targetRows, table.sourceRows)}
          {filteredDestinations.has(table.name) && <> · {text.filteredRows}
            {(table.content ?? content) === 'replace' && !table.sourceRows && <p className="warning-text">{text.emptyFilteredReplacement(table.name)}</p>}</>}
        </li>)}</ul>}
      {preview.merge && <ul>{preview.merge.map(table => <li key={table.name}>
        {(table.content ?? content) === 'updateExisting' ? text.updateExistingCount(tableCaption(table), table.keys, table.matchedRows, table.retainedRows, table.matchKeyName) :
          (table.content ?? content) === 'insertMissing' ? text.insertMissingCount(tableCaption(table), table.keys, table.insertedRows, table.retainedRows, table.matchKeyName) :
            text.mergeCount(tableCaption(table), table.keys, table.matchedRows, table.insertedRows, table.retainedRows, table.matchKeyName)}
        {!!table.skippedSourceRows && <> · {text.skippedSourceRows(table.skippedSourceRows)}</>}
        {filteredDestinations.has(table.name) && <> · {text.filteredRows}</>}
      </li>)}</ul>}
      {!!shownSourceRows.length && <section aria-label={text.sourceSelection}>
        <h4>{text.sourceSelection}</h4><ul>{shownSourceRows.map(table => <li key={table.name}>
          {text.sourceRowCount(tableCaption(table), table.rows)} · {table.filtered ? text.filteredRows : text.allSourceRows}
        </li>)}</ul>
      </section>}
      {preview.mappings && <details><summary>{text.showMapping}</summary>
        {preview.mappings.map(mapping => <section key={mapping.table}>
          <h4>{tableCaption({ name: mapping.targetTable ?? mapping.table, sourceName: mapping.targetTable ? mapping.table : undefined })}</h4>
          <ul>{mapping.fields.map(field => <li key={field.source}>{field.source} → {field.target ?? text.skipField}</li>)}</ul>
          {!!mapping.defaultFields.length && <p>{(contents.get(mapping.table) === 'merge' ? text.mergeDefaultFields :
            contents.get(mapping.table) === 'updateExisting' ? text.updateExistingDefaultFields : text.defaultFields)(mapping.defaultFields)}</p>}
          {!!mapping.generatedFields?.length && <p>{text.generatedFields(mapping.generatedFields)}</p>}
        </section>)}
      </details>}
      {preview.comparedViews && <section aria-label={text.comparedViews}>
        {preview.comparedViews.map(view => <details key={view.name}>
          <summary>{view.sourceName ? text.tablePair(view.sourceName, view.name) : view.name} · {view.blocked ? text.blockedView : view.same ? text.sameView : text.changedView}</summary>
          {view.blocked && <p>{view.blocked}</p>}
          <p>{text.currentViewSql}</p><pre>{view.currentSql}</pre>
          {!view.same && <><p>{text.desiredViewSql}</p><pre>{view.desiredSql}</pre></>}
        </details>)}
      </section>}
      {!synchronizeViews && !!sqlSteps.length && <details><summary>{mixedCreation ? text.mixedCreationSql : viewsWithWrites ? text.viewWriteSql : overrides && existingTableMode ? text.mixedSql
        : append ? text.appendSql : primaryMode ? text.mergeSql : replace ? text.replaceSql : text.sql}</summary>
        <pre>{sqlSteps.map(step => step.sql + ';').join('\n\n')}</pre>
      </details>}
      {preview.triggerStatements && (preview.triggerStatements.length ? <details><summary>{text.triggerSteps}</summary>
        <p>{text.triggerConsequences}</p>
        {preview.triggerStatements.map(item => <section key={item.name}>
          <h4>{item.table} · {item.name}</h4><p>{text.triggerSession(item.mode, item.collation, item.databaseCollation)}</p><pre>{item.sql}</pre>
        </section>)}
      </details> : <p>{text.noTriggers}</p>)}
      {preview.triggerDependencies?.some(item => !item.target) && <p role="status">{text.triggerMappingMissing}</p>}
      {preview.viewDependencies?.some(item => !item.target) && <p role="status">{text.viewMappingMissing}</p>}
      {!!preview.pairedViewTables?.length && <section aria-label={text.pairedViewTables}>
        <h4>{text.pairedViewTables}</h4>
        <ul>{preview.pairedViewTables.map(({ source, target }) => <li key={source}>{text.tablePair(source, target)}</li>)}</ul>
      </section>}
      {!!preview.pairedViewDependencies?.length && <section aria-label={text.pairedViewDependencies}>
        <h4>{text.pairedViewDependencies}</h4>
        <ul>{preview.pairedViewDependencies.map(({ source, target }) => <li key={source}>{text.tablePair(source, target)}</li>)}</ul>
      </section>}
      {!!preview.tables.length && <>
        <Field label={text.targetHint}><input value={confirm} placeholder={target.database} onChange={event => setConfirm(event.target.value)}/></Field>
        <label><input type="checkbox" checked={acknowledge} onChange={event => setAcknowledge(event.target.checked)}/> {synchronizeViews ? preview.collationMappings?.length ? text.collationViewAcknowledge : text.viewSyncAcknowledge
          : mixedCreation || viewsWithWrites ? preview.replacement ? text.mixedCreationReplaceAcknowledge : text.mixedCreationAcknowledge
          : overrides && existingTableMode ? preview.replacement ? text.mixedReplaceAcknowledge : text.mixedAcknowledge : append ? text.appendAcknowledge : primaryMode ? text[`${primaryMode}Acknowledge`] : rangeReplace ? text.replaceRangeAcknowledge : replace ?
          (filteredDestinations.size ? text.replaceFilteredAcknowledge : text.replaceAcknowledge) : preview.collationMappings?.length ? text.collationMappingAcknowledge :
          views.length ? text.viewAcknowledge : text.acknowledge}</label>
      </>}
    </fieldset>}
    {result && <section role="status">
      <p>{synchronizeViews && result.status === 'completed' ? text.viewsUpdated : synchronizeViews && result.status === 'incomplete' ? text.viewsIncomplete : text[result.status]}</p>{result.message && <p>{result.message}</p>}
      <ul>{result.tables.map(table => <li key={table.name}>{tableCaption(table)} · {synchronizeViews && table.structure === 'pending' ? text.viewPending :
        synchronizeViews && table.structure === 'submitted' ? text.viewSubmitted : synchronizeViews && table.structure === 'existing' ? text.sameView : text[table.structure]}
        {table.content && ' · ' + modeLabel(table.content)}
        {table.foreignKeys ? ' · ' + text.foreignKeys[table.foreignKeys] : ''}
        {table.replacedRows === undefined ? '' : ' · ' + text.replacedRows(table.replacedRows)}
        {table.matchedRows === undefined ? (table.rows === null ? '' : ' · ' + text.rows(table.rows)) :
          ' · ' + ((table.content ?? content) === 'updateExisting' ? text.updateExistingReceipt(table.matchedRows) :
            (table.content ?? content) === 'insertMissing' ? text.insertMissingReceipt(table.insertedRows ?? 0) : text.mergeReceipt(table.matchedRows, table.insertedRows ?? 0))}
        {!!table.skippedSourceRows && <> · {text.skippedSourceRows(table.skippedSourceRows)}</>}</li>)}</ul>
      {result.triggers && <ul>{result.triggers.map(item => <li key={item.name}>{item.table} · {item.name} · {text.triggerReceipt[item.status]}</li>)}</ul>}
    </section>}
  </div><footer className="modal-footer">
    {structure.action}
    <button disabled={busy || split.locked || !objects.length || !target.connectionId || !target.database} onClick={review}>{synchronizeViews ? text.compareViews : text.preview}</button>
    <button className="primary" disabled={busy || inspection.stale || !preview?.tables.length || !acknowledge || confirm !== target.database} onClick={apply}>{synchronizeViews ? text.applyViews : text.apply}</button>
    <button disabled={!active.current?.taskId} onClick={() => {
      const task = active.current;
      if (task?.taskId) {
        task.cancelled = true;
        void invoke('query.cancel', { taskId: task.taskId }).catch(reason => { if (alive.current) setError(errorMessage(reason)); });
      }
    }}>{text.stop}</button>
    <span className="grow"/>{dataCheck && <TransferReviewActions disabled={busy} open={mode => { if (!active.current) setCheckingData(mode); }}/>}
    <button disabled={busy} onClick={close}>{closeLabel}</button>
  </footer></Modal>;
}
