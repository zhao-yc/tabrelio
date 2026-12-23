import { useEffect, useRef, useState } from 'react';
import type { FilterMode, FilterRule } from '../../shared/contracts';
import type { DataCompareMapping as FieldMapping } from '../../shared/dataCompareMapping';
import type { PostgresStructureCreationPair, PostgresStructureTablePair } from '../../shared/postgresStructureCompare';
import {
  postgresTableTransferBatchConfigurationSchema, postgresTableTransferBatchLimits, postgresTableTransferCreatesTable,
  postgresTableTransferZh,
  postgresTableTransferModes, postgresTableTransferUsesKey,
  type PostgresTableTransferBatchConfiguration, type PostgresTableTransferBatchPreview, type PostgresTableTransferEndpoint,
  type PostgresTransferViewReferencePair,
} from '../../shared/postgresTableTransfer';
import { dataTransferProfileLimits, type DataTransferProfileSummary } from '../../shared/dataTransferProfiles';
import { postgresIdentifier, postgresRelationName } from '../../shared/postgresSql';
import { errorMessage, invoke, uid } from '../lib';
import { collectPostgresTransferDependencies } from '../postgresTransferDependencies';
import { postgresBatchDataTransferProfilesZh as profileText } from '../locales/postgresDataTransferProfiles.zh-CN';
import { postgresTableTransferBatchZh as text } from '../locales/postgresTableTransferBatch.zh-CN';
import { dataCompareBatchZh as compareText } from '../locales/dataCompareBatch.zh-CN';
import { postgresPreviewComparison, postgresTransferReviewScope, postgresTransferredTableComparison, transferFieldPairs, type TransferReview } from '../transferDataCompare';
import type { NamedProfileChange } from './NamedProfiles';
import { TransferNamedProfiles } from './TransferNamedProfiles';
import { useTransferProfileTables, type ProfileTableSelection } from './TransferProfileTables';
import { TransferTablePairPicker } from './TransferTablePairPicker';
import { useTransferBatchFilters } from './TransferBatchFilters';
import { useTransferBatchColumns } from './TransferBatchColumns';
import { useTransferBatchModes } from './TransferBatchModes';
import { useTransferBatchNames } from './TransferBatchNames';
import { useTransferInspection } from './TransferInspection';
import type { RenderComparedStructure } from '../structureDataCompare';
import { renameTargetFilters, renameTransferMapping } from '../transferStructureRenames';
import { useTransferStructure } from './TransferStructure';
import { TransferBatchImpact } from './TransferBatchImpact';
import { useTransferSplit } from './TransferBatchSplit';
import { splitEntries } from '../transferBatchSplit';
import { singlePostgresTransfer } from '../transferSplitProfile';
import { postgresImpact } from '../transferBatchImpact';
import type { ModeEdits } from '../transferBatchModes';
import { CompareEndpoint } from './ServerDataCompareDialog';
import { DataCompareMapping } from './DataCompareMapping';
import { PairedDataCompareDialog, TransferReviewActions, type TransferReviewMode } from './PairedDataCompareDialog';
import { PostgresTransferFilter, PostgresTransferReplacement, type PostgresReplacementScope } from './PostgresTransferFilter';
import { PostgresTransferParents } from './PostgresTransferParents';
import { PostgresTransferViews, type TransferView } from './PostgresTransferViews';
import { ErrorBox, Field, Modal } from './ui';

type Endpoint = PostgresTableTransferEndpoint;
type Sides = { source: Endpoint; target: Endpoint };
type Entry = { table: string; schema: string; name: string; filters: FilterRule[]; filterMode: FilterMode;
  mode?: Mode; mapping: FieldMapping;
  targetScope: PostgresReplacementScope; targetFilters: FilterRule[]; targetFilterMode: FilterMode };
type Catalogue = { tables: string[]; targets: string[]; schemas: string[] };
type Mode = PostgresTableTransferBatchConfiguration['mode'];
export type PostgresCreationCandidate = { source: string; target?: string };
type ComparisonCreation = { candidates: readonly PostgresCreationCandidate[]; preselect?: boolean; filter: string; tablePairs: readonly PostgresStructureTablePair[];
  onUncertain(): void; onStage?(tables: PostgresStructureCreationPair[]): string | undefined };
const scope = ({ connectionId, database }: Endpoint) => ({ connectionId, database });
const qualifiedName = ({ schema, name }: Pick<Entry, 'schema' | 'name'>) =>
  schema && name && !name.includes('\0') ? postgresIdentifier(schema) + '.' + postgresIdentifier(name) : '';
const activeFilter = (rules: FilterRule[], mode: FilterMode) => rules.some(rule => rule.enabled !== false) ? { rules, mode } : undefined;
const emptyTarget: Pick<Entry, 'mapping' | 'targetScope' | 'targetFilters' | 'targetFilterMode'> = {
  mapping: [], targetScope: '', targetFilters: [], targetFilterMode: 'all',
};

function creationEntry(table: string, target: string, schemas?: readonly string[]): Entry {
  const relation = postgresRelationName(target);
  const schema = schemas && !schemas.includes(relation.schema) ? schemas[0] ?? '' : relation.schema;
  return { ...emptyTarget, table, name: relation.name, schema, filters: [], filterMode: 'all' };
}

function transferEntry(table: PostgresTableTransferBatchConfiguration['tables'][number]): Entry {
  const { schema, name } = postgresRelationName(table.target);
  const filter = table.replacement?.scope === 'filtered' ? table.replacement.filter : undefined;
  return { table: table.source, schema, name, mode: table.mode, filters: table.sourceFilter?.rules ?? [], filterMode: table.sourceFilter?.mode ?? 'all',
    mapping: table.mapping ?? [], targetScope: table.replacement?.scope ?? '', targetFilters: filter?.rules ?? [], targetFilterMode: filter?.mode ?? 'all' };
}
/** 写入方式切换后要求重新确认替换范围，保留仍适用的字段配对。 */
function resetWriteOptions(entry: Entry, mode: Mode): Pick<Entry, 'mapping' | 'targetScope'> {
  return { targetScope: '', mapping: postgresTableTransferUsesKey(mode) ? entry.mapping : entry.mapping.map(pair => ({ ...pair, key: false })) };
}
const limit = postgresTableTransferBatchLimits.tables;
const listProfiles = () => invoke('postgresBatchDataTransferProfiles.list', {});

function mutateProfiles(input: NamedProfileChange<PostgresTableTransferBatchConfiguration>) {
  if (input.kind === 'delete') return invoke('postgresBatchDataTransferProfiles.mutate', input);
  const { profile: { name, options: configuration }, ...change } = input;
  return invoke('postgresBatchDataTransferProfiles.mutate', { ...change, profile: { name, configuration } });
}

async function readCatalogue(source: PostgresTableTransferBatchConfiguration['source'], target: PostgresTableTransferBatchConfiguration['target'],
  includeExisting: boolean): Promise<Catalogue> {
  const [tables, targets, schemas] = await Promise.all([
    invoke('postgres.compareData.catalogue', source),
    includeExisting ? invoke('postgres.compareData.catalogue', target) : Promise.resolve([]),
    invoke('postgres.createTable.schemas', target),
  ]);
  return { tables, targets, schemas };
}

/** 一份预览绑定整个清单和目标库。未取得提交回执时保留现场供核对。 */
export function PostgresTableTransferBatchDialog({ connections, renderStructure, initial, onDirtyChange, onCreated, onClose, onBack, fromComparison, initialDraft }: {
  connections: readonly { id: string; name: string }[];
  initial: Sides;
  onDirtyChange(busy: boolean): void;
  onCreated(connectionId: string, tables: readonly PostgresStructureTablePair[]): void;
  onClose(): void;
  onBack?(): void;
  fromComparison?: ComparisonCreation;
  renderStructure?: RenderComparedStructure;
  initialDraft?: PostgresTableTransferBatchConfiguration;
}) {
  const [{ source, target }, setSides] = useState(initial);
  const [directory, setDirectory] = useState<Catalogue>();
  const [allEntries, setEntries] = useState<Entry[]>(() => fromComparison?.preselect
    ? fromComparison.candidates.map(({ source, target }) => creationEntry(source, target ?? source)) : initialDraft?.tables.map(transferEntry) ?? []);
  const split = useTransferSplit();
  const entries = split.part ? splitEntries(allEntries, split.part.current, entry => entry.table) : allEntries;
  const [continuedTable, setContinuedTable] = useState<string>();
  const [parentPairs, setParentPairs] = useState<PostgresStructureTablePair[]>([]);
  const [viewReferencePairs, setViewReferencePairs] = useState<PostgresTransferViewReferencePair[]>([]);
  const [views, setViews] = useState<TransferView[]>([]);
  const [query, setQuery] = useState(fromComparison?.filter ?? '');
  const [selection, setSelection] = useState<string[]>([]);
  const [mode, setMode] = useState<Mode>(fromComparison ? 'create-structure' : initialDraft?.mode ?? 'create-data');
  const [formVersion, setFormVersion] = useState(0);
  const [preview, setPreview] = useState<PostgresTableTransferBatchPreview>();
  const [confirmation, setConfirmation] = useState('');
  const [running, setRunning] = useState<'catalogue' | 'dependencies' | 'transfer'>();
  const [cancelling, setCancelling] = useState(false);
  const [message, setMessage] = useState(''), [error, setError] = useState('');
  const [dataCheck, setDataCheck] = useState<TransferReview>();
  const [checkingData, setCheckingData] = useState<TransferReviewMode>();
  const [dependencyNotice, setDependencyNotice] = useState('');
  const [unknown, setUnknown] = useState(false);
  const active = useRef<string | undefined>(undefined);
  const dependencyRead = useRef<{ cancelled: boolean } | undefined>(undefined);
  const busy = !!running, disabled = busy || unknown || !!message;
  useEffect(() => { onDirtyChange(busy); return () => onDirtyChange(false); }, [busy, onDirtyChange]);
  useEffect(() => () => {
    if (dependencyRead.current && active.current) {
      dependencyRead.current.cancelled = true;
      void invoke('postgres.tableTransfer.cancel', { taskId: active.current }).catch(() => {});
    }
    active.current = undefined;
  }, []);
  // 目录选中的批次固定两端连接，打开时复核权限和来源；失败后仍可用原读取入口重试。
  const preselect = !!fromComparison?.preselect;
  useEffect(() => { if (preselect) void load(); }, [preselect]);
  useEffect(() => {
    if (!initialDraft) return;
    let current = true;
    queueMicrotask(() => { if (current) void load(); });
    return () => { current = false; };
  }, [initialDraft]);

  const candidates = new Map(fromComparison?.candidates.map(({ source, target }) => [source, target]));
  const names = new Set(entries.map(entry => entry.table));
  const search = query.trim().toLowerCase();
  const available = directory?.tables.filter(name => !names.has(name) &&
    (name.toLowerCase().includes(search) || candidates.get(name)?.toLowerCase().includes(search))) ?? [];
  const hasScopes = !!(source.connectionId && source.database && target.connectionId && target.database);
  const creating = postgresTableTransferCreatesTable(mode);
  const newEntries = entries.filter(entry => postgresTableTransferCreatesTable(entry.mode ?? mode));
  const hasCreation = newEntries.length > 0, hasExisting = entries.length > newEntries.length;
  const canCreateViews = !fromComparison && (hasCreation || creating && !entries.length);
  const viewEntries = canCreateViews ? views : [];
  const replacing = entries.some(entry => (entry.mode ?? mode) === 'replace');
  const hasTargets = entries.every(entry => postgresTableTransferCreatesTable(entry.mode ?? mode)
    ? directory?.schemas.includes(entry.schema) : directory?.targets.includes(qualifiedName(entry))) &&
    viewEntries.every(entry => directory?.schemas.includes(entry.schema));
  const draft: PostgresTableTransferBatchConfiguration = { source: scope(source), target: scope(target), mode,
    ...(hasCreation && parentPairs.length ? { parentPairs } : {}),
    ...(viewEntries.length ? { views: viewEntries.map(entry => ({ source: entry.source, target: qualifiedName(entry) })) } : {}),
    ...(viewEntries.length && viewReferencePairs.length ? { viewReferencePairs } : {}),
    tables: entries.map(entry => ({ source: entry.table, target: qualifiedName(entry),
      ...(entry.mode ? { mode: entry.mode } : {}),
      sourceFilter: (entry.mode ?? mode) === 'create-structure' ? undefined : activeFilter(entry.filters, entry.filterMode),
      mapping: !postgresTableTransferCreatesTable(entry.mode ?? mode) && entry.mapping.length ? entry.mapping : undefined,
      replacement: (entry.mode ?? mode) !== 'replace' || !entry.targetScope ? undefined : entry.targetScope === 'all' ? { scope: 'all' }
        : { scope: 'filtered', filter: { rules: entry.targetFilters, mode: entry.targetFilterMode } },
    })),
  };
  const configuration = postgresTableTransferBatchConfigurationSchema.safeParse(draft);
  // 拆分或按表载入后只有一张已有表时必须使用单表命令及其完整目标确认名，不改变批量命令或批量方案的校验。
  const [only] = draft.tables;
  const single = entries.length === 1 && hasExisting && !viewEntries.length && !fromComparison &&
    (split.part || continuedTable === only.source) ? singlePostgresTransfer(draft) : undefined;
  const configured = configuration.data ?? (single ? draft : undefined);
  const ready = !!directory && entries.every(entry => directory.tables.includes(entry.table)) && hasTargets && !!configured;
  const replacementCount = preview?.tables.filter(table => table.replacement).length ?? 0;
  const showPreviewModes = preview?.tables.some(table => table.mode);

  function clearPreview() { setPreview(undefined); setConfirmation(''); setError(''); setDependencyNotice(''); }
  function edit(change: () => void) {
    if (active.current || disabled || split.part) return false;
    split.edited(); change(); clearPreview();
    return true;
  }

  function changeScope(side: keyof Sides, value: Endpoint) {
    edit(() => {
      setContinuedTable(undefined);
      setSides(previous => ({ ...previous, [side]: value }));
      // 换目标后重读目录，保留逐表选项及批外父表配对供新目标核对。
      setDirectory(undefined); setSelection([]);
      if (side === 'source') { setEntries([]); setViews([]); setParentPairs([]); setViewReferencePairs([]); setQuery(''); }
    });
  }

  function changeMode(next: Mode) {
    edit(() => {
      setMode(next);
      setEntries(previous => previous.map(entry => entry.mode ? entry : { ...entry, ...writeModeOptions(entry, next) }));
    });
  }

  async function load() {
    if (active.current || disabled || !hasScopes) return;
    const taskId = uid();
    active.current = taskId; setRunning('catalogue'); clearPreview();
    if (preselect) setDirectory(undefined);
    try {
      const next = await readCatalogue(scope(source), scope(target), !fromComparison);
      if (active.current !== taskId) return;
      if (fromComparison) {
        next.tables = next.tables.filter(name => candidates.has(name));
      }
      if (initialDraft && !directory) setDirectory(next);
      const missing = (preselect || initialDraft && !directory) && entries.find(entry => !next.tables.includes(entry.table));
      if (missing) throw Error(profileText.sourceMissing + ' ' + missing.table);
      const missingTarget = initialDraft && !directory && entries.find(entry => !next.targets.includes(qualifiedName(entry)));
      if (missingTarget) throw Error(profileText.targetMissing + ' ' + qualifiedName(missingTarget));
      setDirectory(next);
      setEntries(previous => previous.filter(entry => next.tables.includes(entry.table)));
      setSelection([]);
    } catch (reason) { if (active.current === taskId) setError(errorMessage(reason)); }
    finally { if (active.current === taskId) { active.current = undefined; setRunning(undefined); } }
  }

  /** 方案与两端目录均有效时恢复整组设置。新目标占名仍由正式预览核对。 */
  async function applyProfile(selected: DataTransferProfileSummary, selection?: ProfileTableSelection) {
    if (active.current || unknown) return false;
    const taskId = uid(), request = { selected };
    active.current = taskId; setRunning('catalogue');
    try {
      const draft = selection?.draft;
      if (draft && draft.kind !== 'postgres_batch' || selection && !selection.current()) return false;
      const saved = draft?.configuration ?? await invoke('postgresBatchDataTransferProfiles.read', request);
      if (active.current !== taskId) return false;
      const [next, sourceViews, targetViews] = await Promise.all([
        readCatalogue(saved.source, saved.target, true),
        saved.views ? invoke('postgres.compareData.catalogue', { ...saved.source, views: true }) : Promise.resolve<string[]>([]),
        saved.viewReferencePairs?.some(pair => pair.kind === 'view')
          ? invoke('postgres.compareData.catalogue', { ...saved.target, views: true }) : Promise.resolve<string[]>([]),
      ]);
      if (active.current !== taskId) return false;
      const restored = saved.tables.map((table): Entry => {
        const { schema } = postgresRelationName(table.target);
        const creates = postgresTableTransferCreatesTable(table.mode ?? saved.mode);
        if (!next.tables.includes(table.source)) throw Error(profileText.sourceMissing + ' ' + table.source);
        if (creates ? !next.schemas.includes(schema) : !next.targets.includes(table.target))
          throw Error(creates ? profileText.schemaMissing + ' ' + schema : profileText.targetMissing + ' ' + table.target);
        return transferEntry(table);
      });
      const restoredViews = (saved.views ?? []).map((view): TransferView => {
        const destination = postgresRelationName(view.target);
        if (!sourceViews.includes(view.source)) throw Error(text.views.sourceMissing + ' ' + view.source);
        if (!next.schemas.includes(destination.schema)) throw Error(profileText.schemaMissing + ' ' + destination.schema);
        return { source: view.source, ...destination };
      });
      for (const pair of saved.viewReferencePairs ?? []) {
        const [left, right] = pair.kind === 'view' ? [sourceViews, targetViews] : [next.tables, next.targets];
        if (!left.includes(pair.source) || !right.includes(pair.target)) throw Error(text.dependencyPairUnavailable(pair.source, pair.target));
      }
      await invoke('postgresBatchDataTransferProfiles.read', request);
      if (selection && !selection.current()) return false;
      if (active.current !== taskId) return false;
      setSides({ source: { ...saved.source, table: '' }, target: { ...saved.target, table: '' } });
      setDirectory(next); setEntries(restored); setViews(restoredViews); setMode(saved.mode); setParentPairs(saved.parentPairs ?? []);
      setViewReferencePairs(saved.viewReferencePairs ?? []);
      split.edited(); setContinuedTable(selection && restored.length === 1 ? restored[0].table : undefined);
      setMessage(''); setDataCheck(undefined); setQuery(''); setSelection([]); setFormVersion(value => value + 1); clearPreview();
      return true;
    } finally { if (active.current === taskId) { active.current = undefined; setRunning(undefined); } }
  }

  function add(selected: string[]) {
    if (!directory || !selected.length || entries.length + selected.length > limit) return;
    edit(() => {
      const additions = selected.filter(name => available.includes(name)).map(table => {
        const preferred = candidates.get(table);
        return creationEntry(table, preferred ?? table, !preferred && creating ? directory.schemas : undefined);
      });
      setEntries([...entries, ...additions]); setSelection([]);
    });
  }

  /** 所有依赖层及占名读取成功后才更新表单，停止读取不影响原方案。 */
  async function includeDependencies() {
    if (active.current || disabled || fromComparison || !directory || !hasCreation && !viewEntries.length) return;
    const job = { cancelled: false };
    dependencyRead.current = job;
    setRunning('dependencies'); setError(''); setDependencyNotice('');
    function nextTask() {
      if (job.cancelled || dependencyRead.current !== job) throw Error(text.dependenciesStopped);
      return active.current = uid();
    }
    try {
      const sourceCatalogue = await invoke('postgres.structureCompare.catalogue', { ...scope(source), taskId: nextTask() });
      const targetCatalogue = await invoke('postgres.structureCompare.catalogue', { ...scope(target), taskId: nextTask() });
      const selected = [
        ...entries.map(entry => {
          const effective = entry.mode ?? mode;
          return { name: entry.table, kind: 'table' as const, target: qualifiedName(entry), schema: entry.schema,
            ...(effective === 'create-structure' || effective === 'create-data' ? { mode: effective } : {}) };
        }),
        ...viewEntries.map(entry => ({ name: entry.source, kind: 'view' as const, target: qualifiedName(entry), schema: entry.schema,
          mode: mode === 'create-data' ? 'create-data' as const : 'create-structure' as const })),
      ];
      const { addedTables, addedViews, parents, viewBindings } = await collectPostgresTransferDependencies({ sourceCatalogue, targetCatalogue,
        schemas: directory.schemas, selected, parentPairs, viewReferencePairs,
        read: objects => invoke('postgres.structureCompare.dependencies', { ...scope(source), taskId: nextTask(), objects }),
        readOccupied: occupiedNames => invoke('postgres.structureCompare.catalogue', { ...scope(target), taskId: nextTask(), occupiedNames }),
      });
      if (job.cancelled || !active.current) return;
      clearPreview();
      setEntries([...entries, ...addedTables.map(entry => ({ ...emptyTarget, table: entry.source, name: entry.name, schema: entry.schema,
        ...(entry.mode !== mode ? { mode: entry.mode } : {}), filters: [], filterMode: 'all' as const }))]);
      setViews([...views, ...addedViews]); setParentPairs(parents); setViewReferencePairs(viewBindings);
      setSelection([]);
      const unnamed = [...addedTables, ...addedViews].filter(item => !item.name).length;
      setDependencyNotice(text.dependenciesAdded(addedTables.length, addedViews.length, parents.length + viewBindings.length) +
        (unnamed ? ' ' + text.dependencyTargetsRequired(unnamed) : ''));
    } catch (reason) { if (active.current && !job.cancelled) setError(errorMessage(reason)); }
    finally {
      dependencyRead.current = undefined;
      if (active.current) {
        active.current = undefined; setRunning(undefined); setCancelling(false);
        if (job.cancelled) setDependencyNotice(text.dependenciesStopped);
      }
    }
  }

  function update(table: string, change: Partial<Omit<Entry, 'table'>>) {
    return edit(() => setEntries(previous => previous.map(entry => entry.table === table ? { ...entry, ...change } : entry)));
  }

  function writeModeOptions(entry: Entry, next: Mode) {
    const schema = directory && !candidates.get(entry.table) && postgresTableTransferCreatesTable(next) && !directory.schemas.includes(entry.schema)
      ? directory.schemas[0] ?? '' : entry.schema;
    return { ...resetWriteOptions(entry, next), schema };
  }

  /** 只在实际方式改变时重设替换范围。相同方式改为跟随默认时保留原有条件。 */
  function changeTableModes(changes: ModeEdits<Mode>) {
    edit(() => setEntries(previous => previous.map(entry => {
      if (!changes.has(entry.table)) return entry;
      const override = changes.get(entry.table);
      const next = override ?? mode;
      return { ...entry, mode: override, ...(next === (entry.mode ?? mode) ? {} : writeModeOptions(entry, next)) };
    })));
  }

  function move(index: number, offset: -1 | 1) {
    edit(() => setEntries(previous => {
      const next = [...previous], destination = index + offset;
      [next[index], next[destination]] = [next[destination], next[index]];
      return next;
    }));
  }

  async function perform(write: boolean) {
    const approval = preview;
    if (active.current || disabled || split.locked || !ready || !configured || (write && (inspection.stale || !approval || approval.confirmation !== confirmation))) return;
    const taskId = uid(), request = { ...configured, taskId,
      tablePairs: fromComparison?.tablePairs.length ? [...fromComparison.tablePairs] : undefined };
    active.current = taskId; setRunning('transfer'); clearPreview();
    try {
      if (write && approval) {
        const result = single
          ? await invoke('postgres.tableTransfer.apply', { ...single, taskId, token: approval.token, confirmation })
          : await invoke('postgres.tableTransfer.batch.apply', { ...request, token: approval.token, confirmation });
        if (result.outcome === 'committed') {
          split.settle('committed');
          setMessage(result.message);
          const keys = new Map(approval.tables.map(table => [table.source, table.merge?.columns]));
          const mappings = new Map(request.tables.map(pair => [pair.source, pair.mapping && transferFieldPairs(pair.mapping, keys.get(pair.source))]));
          const scopes = new Map(request.tables.map(pair => [pair.source, postgresTransferReviewScope(pair)]));
          setDataCheck(postgresTransferredTableComparison(request.source, request.target, result, mappings, scopes));
          const created = approval.tables.filter(table => postgresTableTransferCreatesTable(table.mode ?? mode));
          if (created.length || approval.views?.length) onCreated(target.connectionId, created.length ? created : approval.views!);
        } else {
          setUnknown(result.outcome === 'unknown'); setError(result.message);
          if (result.outcome === 'unknown') { split.settle('unknown'); fromComparison?.onUncertain(); }
        }
      } else {
        let plan: PostgresTableTransferBatchPreview;
        if (single) {
          const { token, confirmation, sql, rows, merge, replacement, columns } = await invoke('postgres.tableTransfer.preview', { ...single, taskId });
          plan = { token, confirmation, sql, tables: [{ source: single.source.table, target: single.target.table, rows, mode: single.mode, merge, replacement,
            defaultFields: merge && !single.mapping ? columns.map(column => column.source) : undefined }] };
        } else plan = await invoke('postgres.tableTransfer.batch.preview', request);
        inspection.remember(plan.token, postgresPreviewComparison(request, plan));
        setPreview(plan);
      }
    } catch (reason) {
      if (write) { setUnknown(true); split.settle('unknown'); fromComparison?.onUncertain(); }
      setError((write ? text.unknown + ' ' : '') + errorMessage(reason));
    } finally { active.current = undefined; setRunning(undefined); setCancelling(false); }
  }

  async function cancel() {
    const taskId = active.current;
    if (!taskId || running !== 'transfer' && running !== 'dependencies' || cancelling) return;
    if (dependencyRead.current) dependencyRead.current.cancelled = true;
    setCancelling(true);
    try { await invoke('postgres.tableTransfer.cancel', { taskId }); }
    catch (reason) { if (active.current === taskId) { setError(errorMessage(reason)); setCancelling(false); } }
  }

  const close = () => { if (!active.current) onClose(); };
  const connectionName = (id: string) => connections.find(connection => connection.id === id)?.name ?? id;
  const impact = preview && configured ? postgresImpact(preview, configured) : [];
  const groups = split.controls({
    profile: configuration.success ? { kind: 'postgres_batch', configuration: configuration.data } : undefined,
    source: scope(source), target: scope(target), id: preview?.token, rows: impact,
    pairs: entries.map(entry => ({ source: entry.table, target: qualifiedName(entry) })),
    available: ready && !fromComparison && !hasCreation && !viewEntries.length, busy,
    reset() { clearPreview(); setMessage(''); setDataCheck(undefined); },
    advance(remaining) {
      setEntries(splitEntries(allEntries, remaining, entry => entry.table));
      setContinuedTable(remaining.length === 1 ? remaining[0].source : undefined);
      setSelection([]); setFormVersion(value => value + 1);
    },
  });
  const inspection = useTransferInspection({ connections, id: preview?.token, busy: disabled,
    renderSplit: groups.fromComparison, resetApproval: () => setConfirmation('') });
  const batchNames = useTransferBatchNames({
    family: 'postgresql', source: scope(source), target: scope(target), disabled: disabled || !directory, schemas: directory?.schemas,
    rows: [...newEntries.map(({ table, schema, name }) => ({ source: table, schema, name })),
      ...viewEntries.map(view => ({ ...view, view: true }))],
    reserved: [...entries.filter(entry => !newEntries.includes(entry)).map(qualifiedName),
      ...parentPairs.map(pair => pair.target), ...viewReferencePairs.map(pair => pair.target)],
    apply: changes => edit(() => {
      setEntries(entries.map(entry => {
        const next = changes.get(entry.table);
        return next?.schema ? { ...entry, ...emptyTarget, name: next.name, schema: next.schema } : entry;
      }));
      setViews(views.map(view => {
        const next = changes.get(view.source);
        return next?.schema ? { ...view, name: next.name, schema: next.schema } : view;
      }));
    }),
  });
  const batchModes = useTransferBatchModes<Mode>({
    family: 'postgresql', source: scope(source), target: scope(target), disabled: disabled || !directory, batch: mode,
    choices: postgresTableTransferModes.filter(value => !fromComparison || postgresTableTransferCreatesTable(value)),
    label: value => text.modes[value], apply: changeTableModes,
    rows: entries.map(entry => ({ source: entry.table, target: qualifiedName(entry), mode: entry.mode,
      key: entry.mapping.filter(field => field.key).map(field => field.target),
      filtered: !!activeFilter(entry.filters, entry.filterMode),
      targetFiltered: entry.targetScope ? entry.targetScope === 'filtered' : undefined })),
  });
  const existingRows = entries.flatMap(entry => {
    const action = entry.mode ?? mode;
    if (postgresTableTransferCreatesTable(action)) return [];
    const columns = entry.mapping.filter(field => field.key).map(field => field.target);
    return [{ source: entry.table, target: qualifiedName(entry), policy: text.modes[action], keyed: postgresTableTransferUsesKey(action),
      updateOnly: action === 'update-existing', replacing: action === 'replace', explicitKey: columns.length ? { columns } : undefined,
      fields: entry.mapping.length ? entry.mapping : undefined,
      sourceColumns: entry.filters.map(rule => rule.column), targetColumns: entry.targetFilters.map(rule => rule.column) }];
  });
  const batchColumns = useTransferBatchColumns({
    family: 'postgresql', source: scope(source), target: scope(target), disabled: disabled || !directory,
    rows: existingRows,
    apply: changes => edit(() => setEntries(previous => previous.map(entry => {
      const change = changes.get(entry.table);
      if (!change) return entry;
      const keys = new Set(change.matchKey === undefined ? entry.mapping.filter(field => field.key).map(field => field.target)
        : change.matchKey?.columns ?? []);
      return { ...entry, mapping: change.fields.map(field => ({ ...field, key: keys.has(field.target) })) };
    }))),
  });
  const batchFilters = useTransferBatchFilters({
    family: 'postgresql', source: scope(source), target: scope(target), disabled: disabled || !directory,
    rows: entries.flatMap(entry => {
      const action = entry.mode ?? mode;
      return action === 'create-structure' ? [] : [{ source: entry.table, target: qualifiedName(entry), policy: text.modes[action],
        replacing: action === 'replace', current: { mode: entry.filterMode, filters: entry.filters } }];
    }),
    apply: changes => edit(() => setEntries(previous => previous.map(entry => {
      if (!changes.has(entry.table)) return entry;
      const next = changes.get(entry.table);
      return { ...entry, filters: next?.filters ?? [], filterMode: next?.mode ?? 'all' };
    }))),
  });
  const ranges = useTransferBatchFilters({
    side: 'target', family: 'postgresql', source: scope(source), target: scope(target), disabled: disabled || !directory,
    rows: entries.flatMap(entry => (entry.mode ?? mode) !== 'replace' ? [] : [{
      source: entry.table, target: qualifiedName(entry), policy: text.modes.replace, replacing: true,
      scope: entry.targetScope || 'required' as const,
      current: entry.targetScope === 'filtered' ? { mode: entry.targetFilterMode, filters: entry.targetFilters } : undefined,
      origin: { mode: entry.filterMode, filters: entry.filters }, mapping: entry.mapping.length ? entry.mapping : undefined,
    }]),
    apply: changes => edit(() => setEntries(previous => previous.map(entry => {
      if (!changes.has(entry.table)) return entry;
      const next = changes.get(entry.table);
      return { ...entry, targetScope: next ? 'filtered' : 'all', targetFilters: next?.filters ?? [], targetFilterMode: next?.mode ?? 'all' };
    }))),
  });
  const profileTables = useTransferProfileTables({
    kind: 'postgres_batch', connections, target: scope(target), disabled: !!fromComparison || !!split.part,
    tables: scope => invoke('postgres.compareData.catalogue', scope), apply: applyProfile,
  });
  const structure = useTransferStructure({
    family: 'postgresql', connections, source: scope(source), target: scope(target), rows: existingRows,
    render: fromComparison ? undefined : renderStructure, disabled: disabled || split.locked,
    discardPreview() {
      if (active.current) return false;
      clearPreview();
      return true;
    },
    returned(notice, changes) {
      if (changes) setEntries(previous => previous.map(entry => {
        const change = changes.get(entry.table);
        return change ? { ...entry, mapping: renameTransferMapping(entry.mapping, change),
          targetFilters: renameTargetFilters(entry.targetFilters, change) } : entry;
      }));
      setFormVersion(value => value + 1); setDependencyNotice(notice);
    },
  });
  if (checkingData && dataCheck) return <PairedDataCompareDialog configuration={dataCheck} connections={connections}
    afterTransfer transferScopes={checkingData === 'scope' ? dataCheck.transferScopes : undefined} onClose={() => setCheckingData(undefined)}/>;
  const confirmLabel = single ? postgresTableTransferZh.confirm : text.confirm;
  return <Modal title={fromComparison ? text.createFromComparison : text.title} wide onClose={close} subdialog={profileTables.dialog || structure.dialog || inspection.dialog || groups.dialog || batchNames.dialog || batchModes.dialog || batchFilters.dialog || ranges.dialog || batchColumns.dialog}>
    <div className="modal-content" aria-busy={busy}>
      <p>{text.atomic}</p>
      {initialDraft && <p>{initialDraft.mode === 'append' ? compareText.transferDraftFromComparison : compareText.keyedTransferDraft}</p>}
      {fromComparison && <p>{text.inheritParents}</p>}
      {groups.summary}
      {!split.part && <>{!fromComparison && <TransferNamedProfiles kind="postgres_batch" options={ready ? configuration.data : undefined} disabled={busy || unknown}
        limits={dataTransferProfileLimits} text={profileText} list={listProfiles} mutate={mutateProfiles} onApply={applyProfile} selectionAction={profileTables.action}/>}
      {fromComparison ? <div className="form-grid">
        <div><strong>{text.source}</strong><p>{connectionName(source.connectionId)} / {source.database}</p></div>
        <div><strong>{text.target}</strong><p>{connectionName(target.connectionId)} / {target.database}</p></div>
      </div> : <div className="form-grid">
        <CompareEndpoint label={text.source} connections={connections} disabled={disabled} dialect="postgres" value={source} showTable={false}
          change={value => changeScope('source', value)}/>
        <CompareEndpoint label={text.target} connections={connections} disabled={disabled} dialect="postgres" value={target} showTable={false}
          change={value => changeScope('target', value)}/>
      </div>}
      <Field label={text.mode}><select aria-label={text.mode} value={mode} disabled={disabled} onChange={event => changeMode(event.target.value as Mode)}>
        {Object.entries(text.modes).filter(([value]) => !fromComparison || postgresTableTransferCreatesTable(value as Mode))
          .map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></Field>
      <button type="button" disabled={disabled || !hasScopes} onClick={() => void load()}>{text.load}</button>
      {directory && <>
        <Field label={text.search}><input value={query} disabled={disabled} onChange={event => { setQuery(event.target.value); setSelection([]); }}/></Field>
        <Field label={text.tables}><select aria-label={text.tables} multiple size={5} value={selection} disabled={disabled} onChange={event =>
          setSelection(Array.from(event.target.selectedOptions, option => option.value))}>
          {available.map(name => <option key={name}>{name}</option>)}
        </select></Field>
        <div className="inline-field">
          <button disabled={disabled || !selection.length || entries.length + selection.length > limit} onClick={() => add(selection)}>{text.add}</button>
          {fromComparison && <button disabled={disabled || !available.length || entries.length + available.length > limit}
            onClick={() => add(available)}>{text.addMatches}</button>}
          <span>{text.entryLimit(entries.length, limit)}</span>
        </div>
        {creating && !directory.schemas.length && <p>{text.noWritableSchema}</p>}
        {!fromComparison && !creating && !!directory.targets.length &&
          <TransferTablePairPicker family="postgresql" modeLabel={text.modes[mode]} disabled={disabled}
            sameScope={source.connectionId === target.connectionId && source.database === target.database}
            allSources={directory.tables} allTargets={directory.targets} candidates={available} capacity={limit - entries.length}
            reserved={[...entries.map(entry => ({ source: entry.table, target: qualifiedName(entry) })),
              ...viewEntries.map(view => ({ source: view.source, target: qualifiedName(view) })),
              ...(hasCreation ? parentPairs : []), ...(viewEntries.length ? viewReferencePairs : [])]}
            append={pairs => edit(() => {
              setEntries([...entries, ...pairs.map(pair => transferEntry(pair))]);
              setSelection([]);
            })}/>}
        {!creating && !directory.targets.length && <p>{text.noTargetTables}</p>}
      </>}
      {hasExisting && entries.length > 1 && <p>{replacing ? text.replaceOrder : text.writeOrder}</p>}
      {batchNames.button}
      {batchModes.button}
      {batchColumns.button}
      {batchFilters.button}
      {ranges.button}
      {entries.map((entry, index) => {
        const origin = { ...source, table: entry.table }, destination = { ...target, table: qualifiedName(entry) };
        const tableMode = entry.mode ?? mode;
        const creates = postgresTableTransferCreatesTable(tableMode);
        const widgetKey = JSON.stringify([formVersion, destination]);
        const targetReady = !!directory?.targets.includes(destination.table);
        return <fieldset key={entry.table}>
          <legend>{entry.table}</legend>
          <Field label={text.tableMode}><select aria-label={text.modeFor(entry.table)} value={entry.mode ?? ''} disabled={disabled}
            onChange={event => changeTableModes(new Map([[entry.table, (event.target.value || undefined) as Entry['mode']]]))}>
            <option value="">{text.inheritMode(text.modes[mode])}</option>
            {postgresTableTransferModes.filter(value => !fromComparison || postgresTableTransferCreatesTable(value))
              .map(value => <option key={value} value={value}>{text.modes[value]}</option>)}
          </select></Field>
          {creates ? <div className="form-grid">
            <Field label={text.createSchema}><select aria-label={text.schemaFor(entry.table)} value={entry.schema} disabled={disabled}
              onChange={event => update(entry.table, { schema: event.target.value })}>
              <option value="">—</option>{entry.schema && !directory?.schemas.includes(entry.schema) && <option disabled>{entry.schema}</option>}
              {directory?.schemas.map(schema => <option key={schema}>{schema}</option>)}
            </select></Field>
            <Field label={text.createName}><input aria-label={text.nameFor(entry.table)} value={entry.name} disabled={disabled}
              maxLength={63} onChange={event => update(entry.table, { name: event.target.value })}/></Field>
            {directory && entry.schema && !directory.schemas.includes(entry.schema) && <p>{profileText.schemaMissing} {entry.schema}</p>}
          </div> :
            <Field label={text.targetTable}><select aria-label={text.targetFor(entry.table)} value={destination.table} disabled={disabled || !directory}
              onChange={event => update(entry.table, { ...emptyTarget,
                ...(event.target.value ? postgresRelationName(event.target.value) : { name: '', schema: '' }) })}>
              <option value="">—</option>{destination.table && !targetReady && <option disabled>{destination.table}</option>}
              {directory?.targets.map(table => <option key={table}>{table}</option>)}
            </select></Field>}
          {tableMode !== 'create-structure' && <PostgresTransferFilter key={formVersion + '/' + batchFilters.version(entry.table)} endpoint={origin} label={text.sourceFilter}
            loading={text.filterLoading} filters={entry.filters} mode={entry.filterMode} disabled={disabled}
            onFiltersChange={filters => update(entry.table, { filters })} onModeChange={filterMode => update(entry.table, { filterMode })}/>}
          {!creates && targetReady && <DataCompareMapping key={widgetKey + '/' + batchColumns.version(entry.table)} family="postgresql" transferMode={tableMode} source={origin} target={destination}
            disabled={disabled} mapping={entry.mapping} change={value => update(entry.table, { mapping: value })}/>}
          {tableMode === 'replace' && targetReady && <PostgresTransferReplacement key={'replace' + widgetKey + '/' + ranges.version(entry.table)} endpoint={destination} scope={entry.targetScope}
            filters={entry.targetFilters} mode={entry.targetFilterMode} disabled={disabled}
            onScopeChange={targetScope => update(entry.table, { targetScope })}
            onFiltersChange={targetFilters => update(entry.table, { targetFilters })}
            onModeChange={targetFilterMode => update(entry.table, { targetFilterMode })}/>}
          <div className="inline-field">
            <button aria-label={text.moveUpFor(entry.table)} disabled={disabled || index === 0} onClick={() => move(index, -1)}>{text.moveUp}</button>
            <button aria-label={text.moveDownFor(entry.table)} disabled={disabled || index === entries.length - 1} onClick={() => move(index, 1)}>{text.moveDown}</button>
            <button disabled={disabled} onClick={() => edit(() => setEntries(previous => previous.filter(item => item.table !== entry.table)))}>{text.remove}</button>
          </div>
        </fieldset>;
      })}
      {hasCreation && !fromComparison && directory && <PostgresTransferParents
        key={JSON.stringify([formVersion, scope(source), scope(target), [...names].sort(), newEntries.map(entry => entry.table).sort()])}
        source={scope(source)} target={scope(target)} tables={newEntries.map(entry => entry.table)} pairedSources={[...names]}
        creating={entries.map(qualifiedName)} pairs={parentPairs}
        disabled={disabled} change={value => edit(() => setParentPairs(value))}/>}
      {canCreateViews && directory && <PostgresTransferViews key={JSON.stringify([formVersion, scope(source)])}
        source={scope(source)} schemas={directory.schemas} entries={views} disabled={disabled} change={value => edit(() => setViews(value))}/>}
      {!fromComparison && directory && <button type="button" disabled={disabled || !hasCreation && !viewEntries.length}
        onClick={() => void includeDependencies()}>{text.includeDependencies}</button>}
      {!!viewEntries.length && !!viewReferencePairs.length && <fieldset><legend>{text.reusedViewDependencies}</legend><ul>
        {viewReferencePairs.map(pair => <li key={pair.source}>{pair.source} → {pair.target} <button type="button" disabled={disabled}
          aria-label={text.removeViewBinding(pair.source)} onClick={() => edit(() => setViewReferencePairs(items => items.filter(item => item !== pair)))}>{text.remove}</button></li>)}
      </ul></fieldset>}
      {directory && !ready && <p>{!entries.length || entries.length + viewEntries.length < 2
        ? !configuration.success && viewEntries.length ? configuration.error.issues[0].message : creating && !fromComparison ? text.mixedMinimum : text.minimum
        : (parentPairs.length || viewEntries.length || viewReferencePairs.length) && !configuration.success ? configuration.error.issues[0].message : text.invalid}</p>}
      </>}
      {preview && <fieldset className="transfer-impact-preview">
        <legend>{text.preview}</legend>
        <p>{connectionName(target.connectionId)} / <strong>{preview.confirmation}</strong></p>
        {inspection.warning}
        <TransferBatchImpact key={preview.token} rows={impact} action={groups.action} inspect={inspection.inspect}/>
        <ol aria-label={text.plannedTables}>{preview.tables.map(table => <li key={table.source}>{table.source} → {table.target} ·
          {showPreviewModes && ' ' + text.modes[table.mode ?? mode] + ' ·'}
          {' ' + (table.replacement ? text.replacementRows(table.replacement.deleted, table.rows)
            : table.merge ? text.counts(table.merge.counts) : text.rows(table.rows))}
          {table.merge && <span> · {text.matchKey} {table.merge.key}（{table.merge.columns.join('，')}）</span>}
        </li>)}</ol>
        {!!preview.deleteOrder?.length && <><p>{text.plannedDeletes}</p>
          <ol aria-label={text.plannedDeletes}>{preview.deleteOrder.map(table => <li key={table}>{table}</li>)}</ol></>}
        {preview.cycles?.map(group => <p key={JSON.stringify(group)}>{text.foreignKeyCycle(group.join('、'))}</p>)}
        {preview.views?.map(view => <div key={view.source}>
          <p>{view.source} → {view.target} · {text.views.planned}</p>
          {view.mappedRelations.length > 0 && <ul aria-label={text.views.bindings}>
            {view.mappedRelations.map(pair => <li key={pair.source}>{pair.source} → {pair.target}</li>)}
          </ul>}
        </div>)}
        <details><summary>{text.sql}</summary><pre className="pg-create-sql">{preview.sql}</pre></details>
        <Field label={confirmLabel}><input aria-label={confirmLabel} value={confirmation} onChange={event => setConfirmation(event.target.value)}/></Field>
        <button className="primary" disabled={disabled || inspection.stale || preview.confirmation !== confirmation ||
          !!single && !preview.tables[0].rows && !preview.tables[0].replacement?.deleted} onClick={() => void perform(true)}>
          {single ? single.mode === 'replace' ? text.applyReplace : single.mode === 'merge' ? text.applyMerge :
            single.mode === 'update-existing' ? text.applyUpdate : single.mode === 'skip-existing' ? text.applyMissing : postgresTableTransferZh.apply
            : hasCreation && hasExisting ? replacementCount ? text.applyBatchMixedReplace : text.applyMixed
            : hasCreation ? text.apply : !preview.tables.length ? text.applyViews : replacementCount === preview.tables.length ? text.applyBatchReplace
            : replacementCount ? text.applyBatchMixedReplace : text.applyBatchWrite}</button>
      </fieldset>}
      {running && <p role="status">{running === 'catalogue' ? text.loading : running === 'dependencies' ? text.checkingDependencies : text.busy}</p>}
      {dependencyNotice && <p role="status">{dependencyNotice}</p>}
      {message && <p role="status">{message}</p>}
      <ErrorBox message={error}/>
    </div>
    <footer className="modal-footer">
      {dataCheck && <TransferReviewActions disabled={busy} open={mode => { if (!active.current) setCheckingData(mode); }}/>}
      <button disabled={busy} onClick={close}>{fromComparison ? text.backToComparison : initialDraft ? compareText.backToDataComparison : text.close}</button>
      {fromComparison?.onStage && <button disabled={disabled || !ready} onClick={() => {
        if (!active.current && configuration.success) setError(fromComparison.onStage?.(configuration.data.tables.map(({ source, target, sourceFilter, mode: tableMode }) =>
          ({ source, target, ...((tableMode ?? mode) === 'create-data' ? { withData: true, sourceFilter } : {}) }))) ?? '');
      }}>{text.stageCreation}</button>}
      {onBack && <button disabled={busy} onClick={() => { if (!active.current) onBack(); }}>{text.back}</button>}
      {(running === 'transfer' || running === 'dependencies') && <button disabled={cancelling} onClick={() => void cancel()}>{text.cancel}</button>}
      {structure.action}
      <button className="primary" disabled={disabled || split.locked || !ready} onClick={() => void perform(false)}>{text.preview}</button>
    </footer>
  </Modal>;
}
