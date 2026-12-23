import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { SqliteConnectionProfile } from '../../shared/contracts';
import { dataTransferProfileLimits, type DataTransferProfileSummary } from '../../shared/dataTransferProfiles';
import { foldSqliteCompletionName as fold } from '../../shared/sqliteCompletion';
import { sameSqliteTableTransferMatchKey, sqliteTableTransferModes, sqliteTableCopyBatchLimit, sqliteTableTransferConfigurationSchema,
  sqliteTableTransferUsesKey, writesExistingSqliteTables, type SqliteTableTransferMode, type SqliteTableTransferMatchKey, type SqliteTableCreateOutcome,
  type SqliteTableCreatePreviewOutput, type SqliteTableTransferConfiguration, type SqliteTableCopyParentPair } from '../../shared/sqliteTableCreate';
import { errorMessage, invoke, uid } from '../lib';
import { collectSqliteTransferDependencies } from '../sqliteTransferDependencies';
import { sqliteDataTransferProfilesZh as profileText, sqliteTableTransferZh as text } from '../locales/sqliteTableTransfer.zh-CN';
import { dataCompareBatchZh as compareText } from '../locales/dataCompareBatch.zh-CN';
import { sqliteTransferComparison, type TransferReview } from '../transferDataCompare';
import { sqliteFilterDrafts, sqliteTableDraft } from '../sqliteTableBrowser';
import { assertSqliteTableMaintenanceTargetAvailable } from '../sqliteTableMaintenanceAvailability';
import { useWorkspace } from '../store';
import { ErrorBox, Field, Modal } from './ui';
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
import { renameTargetFilters, renameTransferKey } from '../transferStructureRenames';
import { useTransferStructure } from './TransferStructure';
import { TransferBatchImpact } from './TransferBatchImpact';
import { useTransferSplit } from './TransferBatchSplit';
import { splitEntries } from '../transferBatchSplit';
import { sqliteImpact } from '../transferBatchImpact';
import { SqliteTransferMapping, type SqliteTransferColumns } from './SqliteTransferMapping';
import type { SqliteForeignKeyDraft } from './SqliteTransferForeignKeys';
import { SqliteTransferFilter, type SqliteTransferFilterDraft } from './SqliteTransferFilter';
import { PairedDataCompareDialog, TransferReviewActions, type TransferReviewMode } from './PairedDataCompareDialog';

const transferHints = {
  append: text.appendHint, merge: text.mergeHint, 'update-existing': text.updateExistingHint,
  'skip-existing': text.skipExistingHint, replace: text.replaceHint,
};

const transferModeLabels: Record<SqliteTableTransferMode, string> = {
  structure: text.schema, data: text.data,
  append: text.append, merge: text.merge, 'update-existing': text.updateExisting, 'skip-existing': text.skipExisting, replace: text.replace,
};
type Pair = { source: string; name: string; mode?: SqliteTableTransferMode; columns?: SqliteTransferColumns; matchKey?: SqliteTableTransferMatchKey; filter?: SqliteTransferFilterDraft; targetFilter?: SqliteTransferFilterDraft; foreignKeyRemaps?: SqliteForeignKeyDraft[] };
type ViewPair = Pick<Pair, 'source' | 'name'>;
type Preview = { plan: SqliteTableCreatePreviewOutput; configuration: SqliteTableTransferConfiguration; sourceVersion: number; targetVersion: number };
type Catalogue = { id: string; version: number; names: string[]; views: string[] };
const emptyFilter = (): SqliteTransferFilterDraft => ({ mode: 'and', filters: [] });
const hasActiveFilter = (draft: SqliteTransferFilterDraft) => draft.filters.some(rule => rule.enabled !== false);

function transferFilter(connectionId: string, table: string, draft: SqliteTransferFilterDraft) {
  const { mode, filters } = sqliteTableDraft({ connectionId, database: 'main', table }, 1, draft.mode, draft.filters, []);
  return { mode, filters };
}

function transferPairDraft(pair: SqliteTableTransferConfiguration['copy']['tables'][number]): Pair {
  const { source, name, mode, columns, matchKey, foreignKeyRemaps, sourceFilter, targetFilter } = pair;
  return { source, name, mode, columns, matchKey, foreignKeyRemaps,
    filter: sourceFilter && { mode: sourceFilter.mode, filters: sqliteFilterDrafts(sourceFilter.filters, uid) },
    targetFilter: targetFilter && { mode: targetFilter.mode, filters: sqliteFilterDrafts(targetFilter.filters, uid) } };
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
    (item.details?.relation === 'rowid' || item.details?.relation === 'withoutRowid')).map(item => item.name),
    views: objects.filter(item => item.kind === 'view').map(item => item.name) };
}

export function SqliteTableTransferDialog({ connections, renderStructure, versions, onCommitted, onClose, initialDraft, fromTree }: {
  connections: readonly SqliteConnectionProfile[]; versions: Readonly<Record<string, number>>;
  onCommitted(result: SqliteTableCreateOutcome, version: number, writtenTables?: readonly string[]): void; onClose(): void;
  fromTree?: boolean;
  renderStructure?: RenderComparedStructure;
  initialDraft?: SqliteTableTransferConfiguration;
}) {
  const [source, setSource] = useState(initialDraft?.copy.sourceConnectionId ?? ''), [target, setTarget] = useState(initialDraft?.targetConnectionId ?? '');
  const sameFile = !!source && source === target;
  const availableModes = sameFile ? sqliteTableTransferModes.filter(writesExistingSqliteTables) : sqliteTableTransferModes;
  const [objects, setObjects] = useState<Catalogue>();
  const [loading, setLoading] = useState(false), [filter, setFilter] = useState(''), [selected, setSelected] = useState<string[]>([]);
  const [allTables, setTables] = useState<Pair[]>(() => initialDraft?.copy.tables.map(transferPairDraft) ?? []);
  const split = useTransferSplit();
  const tables = split.part ? splitEntries(allTables, split.part.current, pair => pair.source) : allTables;
  const [mode, setMode] = useState<SqliteTableTransferMode>(initialDraft?.copy.mode ?? 'data');
  const [views, setViews] = useState<ViewPair[]>([]), [selectedViews, setSelectedViews] = useState<string[]>([]);
  const [parentTables, setParentTables] = useState<SqliteTableCopyParentPair[]>([]);
  const [includeTriggers, setIncludeTriggers] = useState(false);
  const modes = new Set(tables.length ? tables.map(pair => pair.mode ?? mode) : [mode]);
  const hasWrites = [...modes].some(writesExistingSqliteTables);
  const needsTargets = hasWrites || writesExistingSqliteTables(mode) || parentTables.length > 0;
  const hasCopies = modes.has('structure') || modes.has('data');
  const replacing = tables.length > 0 && modes.has('replace'), mixed = modes.size > 1;
  const [targets, setTargets] = useState<Catalogue>();
  const [preview, setPreview] = useState<Preview>();
  const [structureRevision, setStructureRevision] = useState(0);
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false), [stopping, setStopping] = useState(false), [unknown, setUnknown] = useState(false);
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [findingDependencies, setFindingDependencies] = useState(false), [dependencyNotice, setDependencyNotice] = useState('');
  const [error, setError] = useState(''), [receipt, setReceipt] = useState('');
  const [dataCheck, setDataCheck] = useState<TransferReview>();
  const [checkingData, setCheckingData] = useState<TransferReviewMode>();
  const active = useRef<string | undefined>(undefined), ownedPreview = useRef<Preview | undefined>(undefined), alive = useRef(true);
  const readingProfile = useRef(false), currentVersions = useRef(versions);
  const dependencyRead = useRef<{ cancelled: boolean } | undefined>(undefined);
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
    if (!target || sameFile || !needsTargets) return;
    let current = true;
    void readCatalogue(target, version).then(result => {
      if (current) setTargets(result);
    }).catch(reason => { if (current) setError(errorMessage(reason)); });
    return () => { current = false; };
  }, [target, sameFile, needsTargets, versions[target]]);

  const validEndpoints = source && target && connections.some(item => item.id === source) &&
    connections.some(item => item.id === target && !item.sqlite.readOnly);
  const matches = (value: Preview) => validEndpoints && value.sourceVersion === (versions[source] ?? 0) &&
    value.targetVersion === (versions[target] ?? 0) && value.plan.target.connectionId === target;
  const currentPreview = preview && matches(preview) ? preview : undefined;
  const catalogue = objects?.id === source && objects.version === (versions[source] ?? 0) ? objects : undefined;
  const names = catalogue?.names ?? [];
  const available = names.filter(name => name.toLowerCase().includes(filter.trim().toLowerCase()) &&
    !tables.some(pair => pair.source === name || sameFile && fold(pair.name) === fold(name)));
  const viewNames = sameFile ? [] : catalogue?.views ?? [];
  const availableViews = viewNames.filter(name => !views.some(pair => pair.source === name));
  const objectCount = tables.length + views.length;
  const disabled = busy || unknown || loadingProfile;
  const targetNames = sameFile ? catalogue?.names : targets?.id === target && targets.version === (versions[target] ?? 0) ? targets.names : undefined;
  const writeTargets = sameFile ? targetNames?.filter(name => !tables.some(pair => fold(pair.source) === fold(name))) : targetNames;
  const canFindDependencies = views.length > 0 || tables.some(pair => !writesExistingSqliteTables(pair.mode ?? mode));
  const pendingParents = useMemo(() => {
    const selected = new Set([...tables, ...views].map(pair => fold(pair.source)));
    return canFindDependencies ? parentTables.filter(pair => !selected.has(fold(pair.source))) : [];
  }, [tables, views, parentTables, canFindDependencies]);
  const planReady = (views.length > 0 || tables.length >= (hasWrites || pendingParents.length ? 1 : 2)) &&
    views.every(pair => viewNames.includes(pair.source)) && tables.every(pair => names.includes(pair.source) &&
    (!writesExistingSqliteTables(pair.mode ?? mode) ||
      writeTargets?.includes(pair.name) && (pair.columns?.length !== 0 || !!pair.foreignKeyRemaps?.length)));

  const targetFiltersReady = tables.every(pair => (pair.mode ?? mode) !== 'replace' || !pair.targetFilter || hasActiveFilter(pair.targetFilter));

  /** 保存和预览共用同一份校验配置，方案没有确认能力。 */
  const configuration = useMemo(() => {
    if (!validEndpoints || !planReady || !targetFiltersReady) return undefined;
    try {
      const pairs = tables.map(({ source: table, name, mode: override, columns, matchKey, filter, targetFilter, foreignKeyRemaps }) => {
        const tableMode = override ?? mode;
        const writesExisting = writesExistingSqliteTables(tableMode);
        if (writesExisting && foreignKeyRemaps?.some(link => !link.targetKey || link.sourceFields.some(field => !field)))
          throw Error(text.foreignKeyIncomplete);
        return {
          source: table, name, ...(override ? { mode: override } : {}),
          ...(writesExisting && columns ? { columns } : {}), ...(sqliteTableTransferUsesKey(tableMode) && matchKey ? { matchKey } : {}),
          ...(tableMode !== 'structure' && filter && hasActiveFilter(filter) ? { sourceFilter: transferFilter(source, table, filter) } : {}),
          ...(tableMode === 'replace' && targetFilter ? { targetFilter: transferFilter(target, name, targetFilter) } : {}),
          ...(writesExisting && foreignKeyRemaps?.length ? { foreignKeyRemaps } : {}),
        };
      });
      const parsed = sqliteTableTransferConfigurationSchema.safeParse({ targetConnectionId: target, copy: { sourceConnectionId: source, mode, tables: pairs,
        ...(views.length ? { views } : {}), ...(pendingParents.length ? { parentTables: pendingParents } : {}),
        ...(tables.length && hasCopies && includeTriggers ? { includeTriggers: true } : {}) } });
      return parsed.success ? { value: parsed.data } : { error: parsed.error.issues[0]?.message ?? text.hint };
    } catch (reason) { return { error: errorMessage(reason) }; }
  }, [validEndpoints, planReady, targetFiltersReady, tables, views, pendingParents, mode, source, target, hasCopies, includeTriggers]);

  function clearPreview() {
    const previous = ownedPreview.current;
    ownedPreview.current = undefined;
    setPreview(undefined); setConfirmation('');
    if (previous) void release(previous.plan.previewId);
  }
  function edit(action: () => void) {
    if (active.current || readingProfile.current || unknown || split.part) return;
    split.edited();
    clearPreview(); setError(''); setReceipt(''); setDependencyNotice(''); action();
  }
  function changeTargetName(table: string, name: string) {
    edit(() => setTables(previous => previous.map(pair => pair.source === table ? {
      source: pair.source, name, mode: pair.mode, filter: pair.filter, targetFilter: pair.targetFilter && emptyFilter(),
    } : pair)));
  }

  /** 两端核对完成后一次恢复表单。等待期间连接或方案修订变化时，保留原表单。 */
  async function applyProfile(selected: DataTransferProfileSummary, selection?: ProfileTableSelection) {
    if (active.current || readingProfile.current || unknown) return false;
    readingProfile.current = true;
    setLoadingProfile(true);
    try {
      const request = { selected };
      const draft = selection?.draft;
      if (draft && draft.kind !== 'sqlite' || selection && !selection.current()) return false;
      const saved = draft?.configuration ?? await invoke('sqliteDataTransferProfiles.read', request);
      if (!alive.current) return false;
      const left = saved.copy.sourceConnectionId, right = saved.targetConnectionId;
      const version = (id: string) => currentVersions.current[id] ?? 0;
      const leftVersion = version(left), rightVersion = version(right);
      const sourceCatalogue = readCatalogue(left, leftVersion);
      const [foundSource, foundTarget] = await Promise.all([sourceCatalogue, left === right ? sourceCatalogue : readCatalogue(right, rightVersion)]);
      if (!alive.current) return false;
      const restoredViews = saved.copy.views ?? [];
      const restoredParents = saved.copy.parentTables ?? [];
      for (const pair of restoredViews) if (!foundSource.views.includes(pair.source)) throw Error(profileText.viewMissing(pair.source));
      for (const pair of restoredParents) {
        if (!foundSource.names.includes(pair.source) || !foundTarget.names.includes(pair.target))
          throw Error(text.dependencyParentUnavailable(pair.source, pair.target));
      }
      const restored = saved.copy.tables.map((pair): Pair => {
        if (!foundSource.names.includes(pair.source)) throw Error(profileText.sourceMissing(pair.source));
        if (writesExistingSqliteTables(pair.mode ?? saved.copy.mode) && !foundTarget.names.includes(pair.name))
          throw Error(profileText.targetMissing(pair.name));
        return transferPairDraft(pair);
      });
      await Promise.all(restored.flatMap(({ name, matchKey, targetFilter }) => matchKey || targetFilter ?
        [invoke('metadata.tableElements', { connectionId: right, database: 'main', table: name, ...(matchKey ? { sqliteTransferKeys: true } : {}) }).then(metadata => {
          if (matchKey && !metadata.sqliteTransferKeys?.some(key => sameSqliteTableTransferMatchKey(key, matchKey)))
            throw Error(profileText.matchKeyMissing(name, matchKey.name));
          const missing = targetFilter?.filters.find(rule => rule.enabled !== false && !metadata.columns.some(column => column.name === rule.column));
          if (missing) throw Error(profileText.targetFilterMissing(name, missing.column));
        })] : []));
      await invoke('sqliteDataTransferProfiles.read', request);
      if (selection && !selection.current()) return false;
      if (!alive.current) return false;
      if (leftVersion !== version(left) || rightVersion !== version(right)) throw Error(text.changed);
      clearPreview(); setError(''); setReceipt(''); setDataCheck(undefined); setDependencyNotice('');
      // 混合方案换到同一文件后只剩带逐表覆盖的已有表，默认方式也要落到同文件可用的选项。
      const nextMode = left === right && !writesExistingSqliteTables(saved.copy.mode) ? 'append' : saved.copy.mode;
      split.edited(); setSource(left); setTarget(right); setMode(nextMode); setTables(restored);
      setViews(restoredViews); setSelectedViews([]);
      setParentTables(restoredParents);
      setIncludeTriggers(saved.copy.includeTriggers === true);
      setObjects(foundSource); setTargets(foundTarget); setSelected([]); setFilter(''); setLoading(false);
      return true;
    } finally {
      readingProfile.current = false;
      if (alive.current) setLoadingProfile(false);
    }
  }

  /** 只读两端目录和来源依赖。全部完成后再发布新选择，确认和写入仍走原传输预览。 */
  async function includeDependencies() {
    if (active.current || readingProfile.current || !validEndpoints || unknown || !canFindDependencies) return;
    const work = { cancelled: false };
    dependencyRead.current = work;
    active.current = uid();
    setBusy(true); setFindingDependencies(true); setError(''); setDependencyNotice('');
    const fromVersion = versions[source] ?? 0, toVersion = versions[target] ?? 0;
    function nextTask() {
      if (work.cancelled || !alive.current) throw Error(text.dependenciesStopped);
      const taskId = uid();
      active.current = taskId;
      return taskId;
    }
    try {
      const from = await invoke('sqlite.tableTransfer.dependencies', { connectionId: source, taskId: active.current, purpose: 'catalogue' });
      const to = await invoke('sqlite.tableTransfer.dependencies', { connectionId: target, taskId: nextTask(), purpose: 'catalogue' });
      if (from.purpose !== 'catalogue' || to.purpose !== 'catalogue') throw Error(text.changed);
      const chosen = [
        ...tables.map(pair => {
          const effective = pair.mode ?? mode;
          return { name: pair.source, kind: 'table' as const, target: pair.name, ...(!writesExistingSqliteTables(effective) ? { mode: effective } : {}) };
        }),
        ...views.map(pair => ({ name: pair.source, kind: 'view' as const, target: pair.name, mode: mode === 'data' ? 'data' as const : 'structure' as const })),
      ];
      const additions = await collectSqliteTransferDependencies({ sourceCatalogue: from.entries, targetCatalogue: to.entries, selected: chosen,
        parentTables: pendingParents, read: async objects => {
          const result = await invoke('sqlite.tableTransfer.dependencies', { connectionId: source, taskId: nextTask(), purpose: 'references', objects });
          if (result.purpose !== 'references') throw Error(text.changed);
          return result.entries;
        } });
      if (!alive.current || work.cancelled) return;
      if (fromVersion !== (currentVersions.current[source] ?? 0) || toVersion !== (currentVersions.current[target] ?? 0)) throw Error(text.changed);
      const { addedTables, addedViews, parentTables: paired } = additions;
      clearPreview(); setReceipt('');
      setTables([...tables, ...addedTables.map(({ mode: inherited, ...pair }) => ({ ...pair, ...(inherited !== mode ? { mode: inherited } : {}) }))]);
      setViews([...views, ...addedViews]); setParentTables(paired); setSelected([]); setSelectedViews([]);
      setObjects({ id: source, version: fromVersion, names: from.entries.filter(item => item.kind === 'table').map(item => item.name),
        views: from.entries.filter(item => item.kind === 'view').map(item => item.name) });
      setTargets({ id: target, version: toVersion, names: to.entries.filter(item => item.kind === 'table').map(item => item.name),
        views: to.entries.filter(item => item.kind === 'view').map(item => item.name) });
      const unnamed = [...addedTables, ...addedViews].filter(item => !item.name).length;
      setDependencyNotice([addedTables.length || addedViews.length ? text.dependenciesAdded(addedTables.length, addedViews.length) : text.dependenciesUnchanged,
        unnamed && text.dependencyTargetsRequired(unnamed)].filter(Boolean).join(' '));
    } catch (reason) { if (alive.current && !work.cancelled) setError(errorMessage(reason)); }
    finally {
      dependencyRead.current = undefined; active.current = undefined;
      if (alive.current) {
        if (work.cancelled) setDependencyNotice(text.dependenciesStopped);
        setBusy(false); setFindingDependencies(false); setStopping(false);
      }
    }
  }

  /** 所有文件写入仍通过原建表应用令牌，迟到的只读预览必须释放。 */
  async function run(apply: boolean) {
    if (active.current || readingProfile.current || !validEndpoints || unknown || split.locked || !apply && !planReady) return;
    const reviewed = currentPreview, taskId = uid();
    if (apply && (inspection.stale || !reviewed || reviewed !== ownedPreview.current || confirmation !== reviewed.plan.confirmation)) return;
    if (apply && Date.parse(reviewed!.plan.expiresAt) <= Date.now()) { clearPreview(); setError(text.changed); return; }
    if (apply && replacing && reviewed) {
      try { assertSqliteTableMaintenanceTargetAvailable(reviewed.plan.target, useWorkspace.getState()); }
      catch (reason) { setError(errorMessage(reason)); return; }
    }
    const configured = configuration?.value;
    if (!apply && !configured) { setError(configuration?.error ?? text.hint); return; }
    active.current = taskId;
    setDependencyNotice('');
    if (apply) { ownedPreview.current = undefined; setPreview(undefined); setConfirmation(''); }
    else clearPreview();
    setBusy(true); setError(''); setReceipt(''); setDataCheck(undefined);
    try {
      if (apply && reviewed) {
        const result = await invoke('sqlite.tableCreate.apply', { previewId: reviewed.plan.previewId, confirmation, taskId });
        if (!alive.current) return;
        setUnknown(result.outcome === 'unknown');
        setReceipt(result.message);
        if (result.outcome === 'unknown') split.settle('unknown');
        if (result.outcome === 'committed' && result.fact.commitAcknowledged) {
          split.settle('committed');
          if (result.definitionVerified) setDataCheck(sqliteTransferComparison(reviewed.configuration, true, reviewed.plan.transferRows));
          const written = tables.filter(pair => writesExistingSqliteTables(pair.mode ?? mode)).map(pair => pair.name);
          const created = tables.filter(pair => !writesExistingSqliteTables(pair.mode ?? mode)).map(pair => pair.name);
          // 已核对的新表可立即用于同一对话框的下一个批次。
          if (result.definitionVerified && created.length) setTargets(current =>
            current?.id === target && current.version === reviewed.targetVersion
              ? { ...current, names: [...new Set([...current.names, ...created])] } : current);
          onCommitted(result, reviewed.targetVersion, written);
        }
      } else if (configured) {
        const plan = await invoke('sqlite.tableCreate.preview', { connectionId: configured.targetConnectionId, database: 'main', taskId, copy: configured.copy });
        if (!alive.current) { await release(plan.previewId); return; }
        const value = { plan, configuration: configured, sourceVersion: versions[source] ?? 0, targetVersion: versions[target] ?? 0 };
        inspection.remember(plan.previewId, sqliteTransferComparison(configured, false, plan.transferRows));
        ownedPreview.current = value; setPreview(value);
      }
    } catch (reason) {
      if (apply) split.settle('unknown');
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
    if (dependencyRead.current) dependencyRead.current.cancelled = true;
    setStopping(true);
    void invoke('query.cancel', { taskId }).catch(reason => {
      if (alive.current && active.current === taskId) { setError(errorMessage(reason)); setStopping(false); }
    });
  }

  const close = () => { if (!active.current && !readingProfile.current) onClose(); };
  const plan = currentPreview?.plan;
  const impact = currentPreview ? sqliteImpact(currentPreview.plan.transferRows, currentPreview.configuration.copy) : [];
  const groups = split.controls({
    profile: currentPreview && { kind: 'sqlite', configuration: currentPreview.configuration },
    source: { connectionId: source, database: 'main' }, target: { connectionId: target, database: 'main' },
    id: plan?.previewId, rows: impact, pairs: tables.map(pair => ({ source: pair.source, target: pair.name })),
    available: !hasCopies && !views.length && !!currentPreview, busy: busy || loadingProfile,
    reset() { clearPreview(); setReceipt(''); setError(''); setDataCheck(undefined); setDependencyNotice(''); },
    advance(remaining) { setTables(splitEntries(allTables, remaining, pair => pair.source)); setSelected([]); },
  });
  const inspection = useTransferInspection({ connections, id: currentPreview?.plan.previewId, busy: disabled,
    renderSplit: groups.fromComparison, resetApproval: () => setConfirmation('') });
  const confirmationLabel = replacing ? text.confirmReplace : plan?.tables || (plan?.views?.length ?? 0) > 1 ? text.confirm :
    plan?.views ? text.confirmView : text.confirmTable;
  const batchNames = useTransferBatchNames({
    family: 'sqlite', source: { connectionId: source, database: 'main' }, target: { connectionId: target, database: 'main' },
    disabled: disabled || loading || !validEndpoints || !catalogue || sameFile,
    rows: [...tables.filter(pair => !writesExistingSqliteTables(pair.mode ?? mode)).map(({ source, name }) => ({ source, name })),
      ...views.map(view => ({ ...view, view: true }))],
    reserved: [...tables.filter(pair => writesExistingSqliteTables(pair.mode ?? mode)).map(pair => pair.name),
      ...pendingParents.map(pair => pair.target)],
    apply: changes => edit(() => {
      setTables(tables.map(pair => {
        const next = changes.get(pair.source);
        return next ? { source: pair.source, name: next.name, mode: pair.mode, filter: pair.filter } : pair;
      }));
      setViews(views.map(pair => ({ ...pair, name: changes.get(pair.source)?.name ?? pair.name })));
    }),
  });
  const batchModes = useTransferBatchModes<SqliteTableTransferMode>({
    family: 'sqlite', source: { connectionId: source, database: 'main' }, target: { connectionId: target, database: 'main' },
    disabled: disabled || loading || !catalogue, batch: mode, choices: availableModes, label: value => transferModeLabels[value],
    rows: tables.map(pair => ({ source: pair.source, target: pair.name, mode: pair.mode, key: pair.matchKey?.columns,
      filtered: !!pair.filter && hasActiveFilter(pair.filter), targetFiltered: !!pair.targetFilter })),
    apply: changes => edit(() => setTables(previous => previous.map(pair =>
      changes.has(pair.source) ? { ...pair, mode: changes.get(pair.source) } : pair))),
  });
  const existingRows = tables.flatMap(pair => {
    const action = pair.mode ?? mode;
    if (!writesExistingSqliteTables(action)) return [];
    const keyed = sqliteTableTransferUsesKey(action);
    return [{ source: pair.source, target: pair.name, policy: transferModeLabels[action], keyed,
      updateOnly: action === 'update-existing', replacing: action === 'replace', explicitKey: keyed ? pair.matchKey : undefined,
      converted: pair.foreignKeyRemaps?.flatMap(link => link.target.pairs.map(part => part.local)),
      fields: pair.columns?.map(({ source, name }) => ({ source, target: name })) }];
  });
  const batchColumns = useTransferBatchColumns({
    family: 'sqlite', source: { connectionId: source, database: 'main' }, target: { connectionId: target, database: 'main' },
    disabled: disabled || loading || !catalogue || !writeTargets, rows: existingRows,
    apply: changes => edit(() => setTables(previous => previous.map(pair => {
      const change = changes.get(pair.source);
      return change ? { ...pair, columns: change.fields.map(({ source, target }) => ({ source, name: target })),
        matchKey: change.matchKey === undefined ? pair.matchKey : change.matchKey ?? undefined } : pair;
    }))),
  });
  const batchFilters = useTransferBatchFilters({
    family: 'sqlite', source: { connectionId: source, database: 'main' }, target: { connectionId: target, database: 'main' },
    disabled: disabled || loading || !catalogue, rows: tables.flatMap(pair => {
      const action = pair.mode ?? mode;
      return action === 'structure' ? [] : [{ source: pair.source, target: pair.name, current: pair.filter,
        policy: transferModeLabels[action], replacing: action === 'replace' }];
    }),
    apply: changes => edit(() => setTables(previous => previous.map(pair => changes.has(pair.source)
      ? { ...pair, filter: changes.get(pair.source) } : pair))),
  });
  const ranges = useTransferBatchFilters({
    side: 'target', family: 'sqlite', source: { connectionId: source, database: 'main' }, target: { connectionId: target, database: 'main' },
    disabled: disabled || loading || !catalogue || !writeTargets,
    rows: tables.flatMap(pair => (pair.mode ?? mode) !== 'replace' ? [] : [{
      source: pair.source, target: pair.name, policy: transferModeLabels.replace, replacing: true,
      scope: pair.targetFilter ? 'filtered' as const : 'all' as const, current: pair.targetFilter, origin: pair.filter,
      mapping: pair.columns?.map(({ source, name }) => ({ source, target: name })),
      converted: pair.foreignKeyRemaps?.flatMap(link => link.source.pairs.map(part => part.local)),
    }]),
    apply: changes => edit(() => setTables(previous => previous.map(pair => changes.has(pair.source)
      ? { ...pair, targetFilter: changes.get(pair.source) } : pair))),
  });
  const profileTables = useTransferProfileTables({
    kind: 'sqlite', connections, target: { connectionId: target, database: 'main' }, disabled: !!split.part,
    tables: async ({ connectionId }) => (await readCatalogue(connectionId, versions[connectionId] ?? 0)).names, apply: applyProfile,
  });
  const structure = useTransferStructure({
    family: 'sqlite', connections, source: { connectionId: source, database: 'main' }, target: { connectionId: target, database: 'main' },
    rows: existingRows.map(row => {
      const pair = tables.find(item => item.source === row.source)!;
      return { ...row, explicitKey: pair.matchKey, sourceColumns: pair.filter?.filters.map(rule => rule.column),
        targetColumns: pair.targetFilter?.filters.map(rule => rule.column) };
    }),
    render: receipt ? undefined : renderStructure, disabled: disabled || split.locked || loading || !validEndpoints,
    discardPreview() {
      if (active.current || readingProfile.current) return false;
      clearPreview(); setError(''); setDependencyNotice(''); setDataCheck(undefined);
      return true;
    },
    returned(notice, changes) {
      if (changes) setTables(previous => previous.map(pair => {
        const change = changes.get(pair.source);
        return change ? { ...pair, matchKey: renameTransferKey(pair.matchKey, change),
          columns: pair.columns?.map(field => ({ ...field, name: change.rename(field.name) })),
          targetFilter: pair.targetFilter && { ...pair.targetFilter, filters: renameTargetFilters(pair.targetFilter.filters, change) },
        } : pair;
      }));
      setStructureRevision(value => value + 1); setDependencyNotice(notice);
    },
  });
  if (checkingData && receipt && dataCheck) return <PairedDataCompareDialog configuration={dataCheck} connections={connections}
    afterTransfer transferScopes={checkingData === 'scope' ? dataCheck.transferScopes : undefined} onClose={() => setCheckingData(undefined)}/>;
  return <Modal title={text.title} wide onClose={close} subdialog={profileTables.dialog || structure.dialog || inspection.dialog || groups.dialog || batchNames.dialog || batchModes.dialog || batchFilters.dialog || ranges.dialog || batchColumns.dialog}>
    <div className="modal-content">
      {initialDraft && <p>{fromTree ? compareText.transferDraftFromTree : initialDraft.copy.mode === 'append' ? compareText.transferDraftFromComparison : compareText.keyedTransferDraft}</p>}
      {groups.summary}
      {!split.part && <><TransferNamedProfiles kind="sqlite" options={configuration?.value} disabled={disabled} limits={dataTransferProfileLimits} text={profileText}
        list={listProfiles} mutate={mutateProfiles} onApply={applyProfile} selectionAction={profileTables.action}/>
      <fieldset disabled={disabled}>
        <div className="form-grid">
          <Field label={text.source}><select aria-label={text.source} value={source} onChange={event => edit(() => {
            const id = event.target.value;
            setSource(id); setObjects(undefined); setSelected([]); setTables([]); setFilter('');
            setViews([]); setSelectedViews([]);
            setParentTables([]);
            if (target === id) setTarget('');
          })}><option value="">—</option>{connections.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>
          <Field label={text.target}><select aria-label={text.target} value={target} onChange={event => edit(() => {
            const id = event.target.value;
            setTarget(id); setTargets(undefined);
            if (source && source === id) {
              // 同文件只写入已有表。别名仍可用时保留其字段和筛选，重叠目标需要重新选择。
              if (!writesExistingSqliteTables(mode)) setMode('append');
              setViews([]); setSelectedViews([]); setParentTables([]); setIncludeTriggers(false);
              setTables(previous => previous.map(pair => {
                const nextMode = pair.mode && writesExistingSqliteTables(pair.mode) ? pair.mode : undefined;
                return previous.some(item => fold(item.source) === fold(pair.name))
                  ? { source: pair.source, name: '', mode: nextMode, filter: pair.filter } : { ...pair, mode: nextMode };
              }));
            }
          })}>
            <option value="">—</option>{connections.filter(item => !item.sqlite.readOnly)
              .map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select></Field>
        </div>
        <Field label={text.scope}><select aria-label={text.scope} value={mode}
          onChange={event => edit(() => setMode(event.target.value as SqliteTableTransferMode))}>
          {availableModes.map(value => <option key={value} value={value}>{transferModeLabels[value]}</option>)}
        </select></Field>
        {sameFile && <p>{text.sameFileTransfer}</p>}
        <p>{hasCopies && hasWrites ? text.mixedCreationHint : mixed ? text.mixedHint
          : writesExistingSqliteTables(mode) ? transferHints[mode] : text.hint}</p>
        {hasCopies && (tables.length > 0 || !views.length) && <label className="inline-field"><input type="checkbox" checked={includeTriggers}
          onChange={event => edit(() => setIncludeTriggers(event.target.checked))}/>{text.includeTriggers}</label>}
        <Field label={text.filter}><input disabled={!source || loading} value={filter} onChange={event => { setFilter(event.target.value); setSelected([]); }}/></Field>
        <Field label={text.tables}><select aria-label={text.tables} multiple size={6} value={selected} disabled={loading || !available.length}
          onChange={event => setSelected(Array.from(event.target.selectedOptions, option => option.value))}>
          {available.map(name => <option key={name} value={name}>{name}</option>)}
        </select></Field>
        {loading ? <p role="status">{text.catalogue}</p> : !!source && !available.length && <p>{text.noTables}</p>}
        <button type="button" disabled={!selected.length || objectCount + selected.length > sqliteTableCopyBatchLimit} onClick={() => edit(() => {
          setTables([...tables, ...selected.filter(name => available.includes(name)).map(name => ({ source: name, name: sameFile ? '' : name }))]); setSelected([]);
        })}>{text.add}</button>
        {validEndpoints && catalogue && targetNames && writesExistingSqliteTables(mode) &&
          <TransferTablePairPicker family="sqlite" sameScope={sameFile} modeLabel={transferModeLabels[mode]} disabled={disabled || loading}
            allSources={names} allTargets={targetNames} candidates={available} capacity={sqliteTableCopyBatchLimit - objectCount}
            reserved={[...[...tables, ...views].map(pair => ({ source: pair.source, target: pair.name })), ...pendingParents]}
            sourceParents={tables.flatMap(pair => pair.foreignKeyRemaps?.map(link => link.source.table) ?? [])}
            append={pairs => edit(() => {
              setTables([...tables, ...pairs.map(pair => ({ source: pair.source, name: pair.target }))]);
              setSelected([]);
            })}/>}
        {batchNames.button}
        {batchModes.button}
        {batchColumns.button}
        {batchFilters.button}
        {ranges.button}
        {tables.map(pair => {
          const tableMode = pair.mode ?? mode;
          const writesExisting = writesExistingSqliteTables(tableMode);
          const keyed = sqliteTableTransferUsesKey(tableMode);
          const missingTarget = !!writeTargets && !!pair.name && !writeTargets.includes(pair.name);
          return <div key={JSON.stringify([structureRevision, pair.source])}>
            <div className="inline-field">
              <Field label={text.tableMode(pair.source)}><select aria-label={text.tableMode(pair.source)}
                value={pair.mode ?? ''} onChange={event => edit(() => {
                  const override = (event.target.value || undefined) as Pair['mode'];
                  setTables(previous => previous.map(item => item.source === pair.source ? { ...item, mode: override } : item));
              })}>
              <option value="">{text.defaultMode(transferModeLabels[mode])}</option>
                {availableModes.map(value => <option key={value} value={value}>{transferModeLabels[value]}</option>)}
              </select></Field>
            <Field label={text.name(pair.source)}>{writesExisting ? <select aria-label={text.name(pair.source)}
                value={writeTargets ? pair.name : ''} disabled={!writeTargets?.length}
                onChange={event => changeTargetName(pair.source, event.target.value)}>
              <option value="">—</option>
              {missingTarget && <option value={pair.name} disabled>{text.unavailableTarget(pair.name)}</option>}
              {writeTargets?.map(name => <option key={name} value={name}>{name}</option>)}
            </select> : <input aria-label={text.name(pair.source)} value={pair.name} maxLength={510}
                onChange={event => changeTargetName(pair.source, event.target.value)}/>}</Field>
            <button type="button" onClick={() => edit(() => setTables(tables.filter(item => item !== pair)))}>{text.remove(pair.source)}</button>
          </div>
            {tableMode !== 'structure' && <SqliteTransferFilter key={JSON.stringify([source, versions[source]])} connectionId={source}
            table={pair.source} title={text.sourceFilter(pair.source)} draft={pair.filter} disabled={disabled} onChange={update => edit(() => setTables(previous => previous.map(item =>
              item.source === pair.source ? { ...item, filter: update(item.filter ?? emptyFilter()) } : item)))}/>}
          {tableMode === 'replace' && targetNames?.includes(pair.name) && <>
            <Field label={text.targetScope(pair.source)}><select aria-label={text.targetScope(pair.source)}
              value={pair.targetFilter ? 'filtered' : 'all'} onChange={event => edit(() =>
                setTables(tables.map(item => item === pair ? { ...item, targetFilter: event.target.value === 'filtered' ? emptyFilter() : undefined } : item)))}>
              <option value="all">{text.allTarget}</option><option value="filtered">{text.filteredTarget}</option>
            </select></Field>
            {pair.targetFilter && <>
              <SqliteTransferFilter key={JSON.stringify(['target', target, pair.name, versions[target], ranges.version(pair.source)])} connectionId={target} table={pair.name}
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
        {viewNames.length > 0 && <>
          <Field label={text.views}><select aria-label={text.views} multiple size={Math.min(6, Math.max(2, availableViews.length))}
            value={selectedViews} disabled={loading || !availableViews.length} onChange={event =>
              setSelectedViews(Array.from(event.target.selectedOptions, option => option.value))}>
            {availableViews.map(name => <option key={name} value={name}>{name}</option>)}
          </select></Field>
          <button type="button" disabled={!selectedViews.length || objectCount + selectedViews.length > sqliteTableCopyBatchLimit}
            onClick={() => edit(() => {
              setViews(previous => [...previous, ...selectedViews.filter(name => availableViews.includes(name)).map(name => ({ source: name, name }))]);
              setSelectedViews([]);
            })}>{text.addViews}</button>
        </>}
        {views.length > 0 && <p>{text.viewHint}</p>}
        {views.map(pair => <div className="inline-field" key={pair.source}>
          <Field label={text.viewName(pair.source)}><input aria-label={text.viewName(pair.source)} value={pair.name} maxLength={510}
            onChange={event => {
              const name = event.target.value;
              edit(() => setViews(previous => previous.map(item => item === pair ? { ...item, name } : item)));
            }}/></Field>
          <button type="button" onClick={() => edit(() => setViews(previous => previous.filter(item => item !== pair)))}>{text.remove(pair.source)}</button>
        </div>)}
        <button type="button" disabled={loading || !validEndpoints || !canFindDependencies} onClick={() => void includeDependencies()}>{text.includeDependencies}</button>
        {!!pendingParents.length && <fieldset><legend>{text.dependencyParents}</legend>
          {pendingParents.map(pair => <div className="inline-field" key={pair.source}>
            <Field label={text.parentTarget(pair.source)}><select aria-label={text.parentTarget(pair.source)} value={pair.target}
              onChange={event => {
                const target = event.target.value;
                edit(() => setParentTables(items => items.map(item => item === pair ? { ...item, target } : item)));
              }}>
              <option value="">—</option>
              {!!pair.target && !targetNames?.includes(pair.target) && <option value={pair.target} disabled>{text.unavailableTarget(pair.target)}</option>}
              {targetNames?.map(name => <option key={name} value={name}>{name}</option>)}
            </select></Field>
            <button type="button" onClick={() => edit(() => setParentTables(items => items.filter(item => item !== pair)))}>{text.remove(pair.source)}</button>
          </div>)}
        </fieldset>}
      </fieldset></>}
      {plan && <fieldset className="transfer-impact-preview" disabled={disabled}>
        <legend>{text.preview}</legend>
        <p>{connections.find(item => item.id === target)?.name} / main</p>
        {inspection.warning}
        <TransferBatchImpact key={plan.previewId} rows={impact} action={groups.action} inspect={inspection.inspect}/>
        <ol>{[...(plan.tables ?? (plan.views ? [] : [plan.target.table])), ...(plan.views ?? [])].map(name => <li key={name}>{name}</li>)}</ol>
        {plan.warnings.map(warning => <p key={warning}>{warning}</p>)}
        <pre className="pg-create-sql">{plan.sql.join(';\n\n') + ';'}</pre>
        <Field label={confirmationLabel}><input
          aria-label={confirmationLabel} value={confirmation} placeholder={plan.confirmation}
          onChange={event => setConfirmation(event.target.value)}/></Field>
      </fieldset>}
      {preview && !currentPreview && <p role="alert">{text.changed}</p>}
      {busy && <p role="status">{stopping ? text.stopping : findingDependencies ? text.checkingDependencies : text.busy}</p>}
      {loadingProfile && <p role="status">{profileText.checking}</p>}
      {dependencyNotice && <p role="status">{dependencyNotice}</p>}
      {receipt && <p role="status">{receipt}</p>}
      <ErrorBox message={unknown ? text.unknown : error}/>
    </div>
    <footer className="modal-footer">
      {receipt && dataCheck && <TransferReviewActions disabled={disabled} open={mode => {
        if (!active.current && !readingProfile.current) setCheckingData(mode);
      }}/>}
      <button disabled={busy || loadingProfile} onClick={close}>{initialDraft && !fromTree ? compareText.backToDataComparison : text.close}</button>
      {busy && <button disabled={stopping} onClick={stop}>{text.stop}</button>}
      {structure.action}
      <button disabled={disabled || split.locked || loading || !validEndpoints || !planReady || !targetFiltersReady} onClick={() => void run(false)}>{text.preview}</button>
      <button className="primary" disabled={disabled || inspection.stale || !currentPreview || confirmation !== currentPreview.plan.confirmation}
        onClick={() => void run(true)}>{replacing ? mixed ? text.applyMixedReplace : text.applyReplace : text.apply}</button>
    </footer>
  </Modal>;
}
