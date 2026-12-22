import { useEffect, useMemo, useRef, useState } from 'react';
import type { SqliteConnectionProfile } from '../../shared/contracts';
import type { SqliteColumnsInspectOutput, SqliteColumnsOutcome, SqliteColumnsPreviewOutput } from '../../shared/sqliteColumns';
import type { SqliteIndexesInspectOutput, SqliteIndexesOutcome, SqliteIndexesPreviewOutput, SqliteIndexesTarget } from '../../shared/sqliteIndexes';
import { bindSqliteTriggerDefinition, sqliteObjectsTargetSchema, type SqliteObjectsAcknowledgement, type SqliteObjectsAction,
  type SqliteObjectsOutcome, type SqliteObjectsPreviewOutput, type SqliteObjectsTarget, type SqliteTriggerBatchItem } from '../../shared/sqliteObjects';
import type { SqliteTableRebuildOutcome, SqliteTableRebuildPreviewOutput } from '../../shared/sqliteTableRebuild';
import type { SqliteTableCreateOutcome } from '../../shared/sqliteTableCreate';
import { compareSqliteIndexes } from '../sqliteStructureCompare';
import { compareSqliteColumns, selectSqlitePairedColumnAttribute, sqliteColumnStructureKey, sqlitePairedColumnNeedsRebuild,
  sqliteStructureColumnActions, sqliteStructureColumnAdditions, sqliteStructureColumnOrder, sqliteStructureColumnRebuildChanges,
  sqliteStructureColumnRenameChoices, sqliteStructureColumnRenames, type SqlitePairedColumnSelection, type SqlitePairedColumnValues } from '../sqliteStructureColumnsCompare';
import { compareSqliteChecks } from '../sqliteStructureChecksCompare';
import { compareSqliteUniques } from '../sqliteStructureUniquesCompare';
import { compareSqlitePrimaryKey } from '../sqliteStructurePrimaryKeyCompare';
import { compareSqliteForeignKeys } from '../sqliteStructureForeignKeyCompare';
import { compareSqliteTriggers, foldSqliteTriggerName, sameSqliteTriggerCatalogue } from '../sqliteTriggerCompare';
import { assertSqliteObjectsTargetAvailable } from '../sqliteObjectsAvailability';
import { assertSqliteColumnsTargetAvailable } from '../sqliteColumnsAvailability';
import { assertSqliteTableRebuildTargetAvailable } from '../sqliteTableRebuildAvailability';
import { useWorkspace } from '../store';
import { sqliteStructureBatchZh as batchText, sqliteStructureCompareZh as text } from '../locales/sqliteStructureCompare.zh-CN';
import { sqliteObjectsZh } from '../locales/sqliteObjects.zh-CN';
import { errorMessage, invoke, uid } from '../lib';
import { applySqliteStructureSync } from '../sqliteStructureSync';
import { ErrorBox, Field, Modal } from './ui';
import { useComparedRenames } from './ComparedStructure';
import { SqliteStructureEndpoint as Endpoint, type SqliteStructureSelection as Selection } from './SqliteStructureEndpoint';
import { SqliteViewStructureCompareDialog } from './SqliteViewStructureCompareDialog';
import { SqliteViewBatchSyncDialog } from './SqliteViewBatchSyncDialog';
import { SqliteStructureBatchDialog, type SqliteStructurePair } from './SqliteStructureBatchDialog';
import type { SqliteViewSyncScope } from '../sqliteViewStructureBindings';
import { StructureScriptExport } from './StructureScriptExport';
import { StructureCompareReportExport } from './StructureCompareReportExport';
import { structureCompareReportFormat } from '../../shared/structureCompareReport';
import { sqliteStructureReportRow, structureReportEndpoint } from '../structureCompareReport';
import { SqliteStructureColumnPair } from './SqliteStructureColumnPair';
import type { DataCompareBatchConfiguration } from '../../shared/dataCompareBatch';
import '../schemaCompare.css';

type Scope = 'indexes' | 'columns' | 'checks' | 'uniques' | 'primary' | 'foreign' | 'triggers';
type WriteScope = 'indexes' | 'columns' | 'rebuild';
type Comparison = ({ scope: 'indexes' | 'triggers'; source: SqliteIndexesInspectOutput; target: SqliteIndexesInspectOutput } |
  { scope: 'columns' | 'checks' | 'uniques' | 'primary' | 'foreign'; source: SqliteColumnsInspectOutput; target: SqliteColumnsInspectOutput }) & { sourceVersion: number; targetVersion: number };
type Operation = { taskId: string; cancelled: boolean };
type Capability = { scope: WriteScope | 'objects'; catalogueId?: string; previewId?: string };
type Preview = { scope: 'objects'; data: SqliteObjectsPreviewOutput } |
  { scope: WriteScope; data: SqliteIndexesPreviewOutput | SqliteColumnsPreviewOutput | SqliteTableRebuildPreviewOutput };
const releaseCommands = { indexes: 'sqlite.indexes.release', columns: 'sqlite.columns.release', rebuild: 'sqlite.tableRebuild.release', objects: 'sqlite.objects.release' } as const;
const applyCommands = { indexes: 'sqlite.indexes.apply', columns: 'sqlite.columns.apply', rebuild: 'sqlite.tableRebuild.apply' } as const;
const release = ({ scope, catalogueId, previewId }: Capability) => invoke(releaseCommands[scope], { catalogueId, previewId }).catch(() => {});

function tableStructure(catalogue: SqliteIndexesInspectOutput | SqliteColumnsInspectOutput) {
  if ('tableSql' in catalogue) return { tableSql: catalogue.tableSql, triggers: catalogue.relatedObjects.flatMap(object =>
    object.type === 'trigger' && foldSqliteTriggerName(object.table) === foldSqliteTriggerName(catalogue.target.table) && object.sql ? [{ name: object.name, sql: object.sql }] : []) };
  return catalogue.structure;
}

interface Props {
  connections: readonly SqliteConnectionProfile[];
  versions: Readonly<Record<string, number>>;
  onApplied(target: SqliteIndexesTarget, version: number, confirmed: boolean, scope: WriteScope, refreshDependencies?: boolean): void;
  onObjectApplied(result: SqliteObjectsOutcome, version: number): void;
  onObjectUncertain(target: SqliteObjectsTarget, action: SqliteObjectsAction, version: number, views?: readonly string[]): void;
  onCombinedTriggersApplied(target: SqliteIndexesTarget, changes: readonly SqliteTriggerBatchItem[], version: number, verified: boolean): void;
  onCreated(result: SqliteTableCreateOutcome, version: number): void;
  onClose(): void;
}

export function SqliteStructureCompareDialog({ initialBatch, initialPair, ...props }: Props & { initialBatch?: DataCompareBatchConfiguration; initialPair?: SqliteStructurePair }) {
  const [mode, setMode] = useState<'single' | 'batch' | 'views'>(initialBatch ? 'batch' : 'single');
  const [initial, setInitial] = useState<SqliteStructurePair | undefined>(() => initialBatch ? {
    source: { connectionId: initialBatch.source.connectionId, table: '' }, target: { connectionId: initialBatch.target.connectionId, table: '' },
  } : initialPair);
  const [seedPairs, setSeedPairs] = useState(initialBatch?.pairs);
  const [detail, setDetail] = useState<SqliteStructurePair>();
  const [batchViews, setBatchViews] = useState<SqliteViewSyncScope>();
  const [revision, setRevision] = useState(0);
  const invalidateBatch = () => setRevision(value => value + 1);
  if (mode === 'batch') return <>
    <SqliteStructureBatchDialog connections={props.connections} versions={props.versions} initial={initial} initialPairs={seedPairs} visible={!detail && !batchViews}
      revision={revision} onDetail={setDetail} onViews={setBatchViews} onCreated={props.onCreated}
      onStructureApplied={props.onApplied} onObjectApplied={props.onObjectApplied} onObjectUncertain={props.onObjectUncertain}
      onCombinedTriggersApplied={props.onCombinedTriggersApplied}
      onBack={() => { setSeedPairs(undefined); setMode('single'); }} onClose={props.onClose}/>
    {detail && <SqliteTableStructureCompareDialog {...props} initial={detail} onBack={() => setDetail(undefined)}
      onApplied={(...args) => { invalidateBatch(); props.onApplied(...args); }}
      onObjectApplied={(...args) => { invalidateBatch(); props.onObjectApplied(...args); }}
      onObjectUncertain={(...args) => { invalidateBatch(); props.onObjectUncertain(...args); }}/>}
    {batchViews && <SqliteViewBatchSyncDialog connections={props.connections} versions={props.versions} initial={batchViews}
      onApplied={(...args) => { invalidateBatch(); props.onObjectApplied(...args); }}
      onUncertain={(...args) => { invalidateBatch(); props.onObjectUncertain(...args); }}
      backLabel={batchText.back} onBack={() => setBatchViews(undefined)} onClose={props.onClose}/>}
  </>;
  if (mode === 'views') return <SqliteViewStructureCompareDialog connections={props.connections} versions={props.versions}
    onApplied={props.onObjectApplied} onUncertain={props.onObjectUncertain} onTables={() => setMode('single')} onClose={props.onClose}/>;
  return <SqliteTableStructureCompareDialog {...props} initial={initial} onViews={() => setMode('views')}
    onBatch={pair => { setInitial(pair); setDetail(undefined); setMode('batch'); }}/>;
}

function SqliteTableStructureCompareDialog({ connections, versions, onApplied, onObjectApplied, onObjectUncertain, onClose, initial, onViews, onBatch, onBack }:
  Props & { initial?: SqliteStructurePair; onViews?(): void; onBatch?(pair: SqliteStructurePair): void; onBack?(): void }) {
  const empty = { connectionId: connections.length === 1 ? connections[0].id : '', table: '' };
  const [source, setSource] = useState(initial?.source ?? empty), [target, setTarget] = useState(initial?.target ?? empty);
  const linked = useComparedRenames('sqlite', { ...source, database: 'main' }, { ...target, database: 'main' });
  const [scope, setScope] = useState<Scope>('indexes');
  const [comparison, setComparison] = useState<Comparison>();
  const [columnRenames, setColumnRenames] = useState<ReadonlyMap<string, string>>(() => new Map());
  const [pairedAttributes, setPairedAttributes] = useState<SqlitePairedColumnSelection>(() => new Map());
  const [editingColumnPair, setEditingColumnPair] = useState('');
  const [foreignParentMappings, setForeignParentMappings] = useState<ReadonlyMap<string, string>>(() => new Map());
  const [preview, setPreview] = useState<Preview>();
  const [triggerName, setTriggerName] = useState(''), [acknowledgements, setAcknowledgements] = useState<SqliteObjectsAcknowledgement[]>([]);
  const [selected, setSelected] = useState<Set<string>>(() => new Set()), [confirmation, setConfirmation] = useState('');
  const [alignColumns, setAlignColumns] = useState(false);
  const [busy, setBusy] = useState(false), [stopping, setStopping] = useState(false), [unknown, setUnknown] = useState(false);
  const [error, setError] = useState(''), [receipt, setReceipt] = useState('');
  const owned = useRef<{ catalogue?: Capability; plan?: Capability }>({}), running = useRef<Operation | undefined>(undefined);
  const live = useRef(true);

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      if (running.current) {
        running.current.cancelled = true;
        void invoke('query.cancel', { taskId: running.current.taskId }).catch(() => {});
      }
      if (owned.current.catalogue) void release(owned.current.catalogue);
      if (owned.current.plan) void release(owned.current.plan);
      owned.current = {};
    };
  }, []);

  const sourceVersion = versions[source.connectionId] ?? 0, targetVersion = versions[target.connectionId] ?? 0;
  const targetProfile = connections.find(item => item.id === target.connectionId);
  const available = !!(source.table && target.table && targetProfile && connections.some(item => item.id === source.connectionId) &&
    (source.connectionId !== target.connectionId || source.table !== target.table));
  const report = available && comparison?.sourceVersion === sourceVersion && comparison.targetVersion === targetVersion ? comparison : undefined;
  const indexes = useMemo(() => report?.scope === 'indexes' ? compareSqliteIndexes(report.source, report.target) : [], [report]);
  const rawColumns = useMemo(() => report?.scope === 'columns' ? compareSqliteColumns(report.source, report.target) : [], [report]);
  const columns = useMemo(() => sqliteStructureColumnRenames(rawColumns, columnRenames), [rawColumns, columnRenames]);
  const { sources: renameSources, targets: renameTargets } = useMemo(() => sqliteStructureColumnRenameChoices(rawColumns), [rawColumns]);
  const pairedTargets = new Set(columnRenames.values());
  const checks = useMemo(() => report?.scope === 'checks' ? compareSqliteChecks(report.source, report.target) : [], [report]);
  const uniques = useMemo(() => report?.scope === 'uniques' ? compareSqliteUniques(report.source, report.target) : [], [report]);
  const primary = useMemo(() => report?.scope === 'primary' ? compareSqlitePrimaryKey(report.source, report.target) : [], [report]);
  const foreign = useMemo(() => report?.scope === 'foreign' ? compareSqliteForeignKeys(report.source, report.target, foreignParentMappings) : [], [report, foreignParentMappings]);
  const triggers = useMemo(() => report?.scope === 'triggers' ? compareSqliteTriggers(report.source, report.target) : [], [report]);
  const selectedTrigger = triggers.find(item => selected.has(item.name));
  const triggerTargetName = selectedTrigger?.action === 'create' ? triggerName : selectedTrigger?.name;
  const validTriggerName = !!triggerTargetName && sqliteObjectsTargetSchema.shape.name.safeParse(triggerTargetName).success;
  const indexActions = indexes.filter(item => selected.has(item.name)).flatMap(item => item.actions);
  const chosenColumns = columns.filter(item => selected.has(item.name));
  const columnActions = chosenColumns.flatMap(item => sqliteStructureColumnActions(item, pairedAttributes.get(item.name)?.has('nullable')));
  const rebuildChanges = chosenColumns.flatMap(item => sqliteStructureColumnRebuildChanges(item, pairedAttributes.get(item.name)));
  const chosenChecks = checks.filter(item => selected.has(item.key));
  const checkEdits = chosenChecks.flatMap(item => item.edit ? [item.edit] : []);
  const chosenUniques = uniques.filter(item => selected.has(item.key));
  const uniqueEdits = chosenUniques.flatMap(item => item.edit ? [item.edit] : []);
  const chosenPrimary = primary.filter(item => selected.has(item.key));
  const primaryKeyEdit = chosenPrimary.flatMap(item => item.edit ? [item.edit] : [])[0];
  const chosenForeign = foreign.filter(item => selected.has(item.key));
  const foreignKeyEdits = chosenForeign.flatMap(item => item.edit ? [item.edit] : []);
  const additions = sqliteStructureColumnAdditions(chosenColumns);
  const proposedOrder = report?.scope === 'columns' ? sqliteStructureColumnOrder(report.source.columns.map(column => column.name),
    report.target.columns.map(column => column.name), additions) : undefined;
  const columnOrder = alignColumns ? proposedOrder : undefined;
  const advancedEdits = !!columnOrder || !!(checkEdits.length || uniqueEdits.length || primaryKeyEdit || foreignKeyEdits.length);
  const needsRebuild = advancedEdits || chosenColumns.some(item => !item.action && (item.rebuild || item.addition) ||
    sqlitePairedColumnNeedsRebuild(item, pairedAttributes.get(item.name)));
  const dropColumns = columnActions.flatMap(action => action.kind === 'drop' ? [action.name] : []);
  const dropsColumns = dropColumns.length > 0;
  const columnRenameActions = columnActions.filter(action => action.kind === 'rename');
  const renamesColumns = columnRenameActions.length > 0;
  const renameConflict = renamesColumns && (advancedEdits || dropsColumns);
  const hasActions = !!(columnOrder || indexActions.length || columnActions.length || rebuildChanges.length || additions.length || checkEdits.length || uniqueEdits.length || primaryKeyEdit || foreignKeyEdits.length || selectedTrigger?.action && validTriggerName);
  const inspected = report && [tableStructure(report.source), tableStructure(report.target)];
  const rows: { name: string; source?: string | null; target?: string | null; selectable: boolean; summary: string; pairedAttributes?: SqlitePairedColumnValues }[] = scope === 'columns' ? columns.map(item => ({
    name: item.name, source: item.source, target: item.target, selectable: !!(item.action || item.rebuild || item.addition),
    pairedAttributes: item.pairedAttributes,
    summary: item.addition && 'generation' in item.addition ? text.addGenerated(item.addition.generation.storage) :
      item.action?.kind === 'add' || item.addition ? text.create : item.action?.kind === 'drop' ? text.dropColumn :
        item.action?.kind === 'rename' ? text.renameColumn(item.action.name, item.action.newName) :
          item.rebuild ? text.columnChange(item.rebuild) : text.unavailable,
  })) : scope === 'checks' ? checks.map(item => ({
    name: item.key, source: item.source, target: item.target, selectable: !!item.edit,
    summary: item.edit?.kind === 'add' ? text.create : item.edit?.kind === 'remove' ? text.dropCheck : item.edit ? text.replace : text.unavailable,
  })) : scope === 'uniques' ? uniques.map(item => ({
    name: item.key, source: item.source, target: item.target, selectable: !!item.edit,
    summary: item.edit?.kind === 'add' ? text.create : item.edit?.kind === 'remove' ? text.dropUnique : text.replace,
  })) : scope === 'primary' ? primary.map(item => ({
    name: item.key, source: item.source?.sql, target: item.target?.sql, selectable: !!item.edit,
    summary: item.edit?.kind === 'add' ? text.create : item.edit?.kind === 'remove' ? text.dropPrimary : item.edit ? text.replace : text.unavailable,
  })) : scope === 'foreign' ? foreign.map(item => ({
    name: item.key, source: item.source?.sql, target: item.target?.sql, selectable: !!item.edit,
    summary: item.edit?.kind === 'add' ? text.create : item.edit?.kind === 'remove' ? text.dropForeign : item.edit ? text.replace : text.unavailable,
  })) : scope === 'triggers' ? triggers.map(item => ({
    name: item.name, source: item.source?.sql, target: item.target?.sql, selectable: !!item.action,
    summary: !item.action ? text.unavailable : item.action === 'replace' ? text.replace : item.action === 'create' ? text.create : text.drop,
  })) : indexes.map(item => ({
    name: item.name, source: item.source?.sql, target: item.target?.sql, selectable: !!item.actions.length,
    summary: !item.actions.length ? text.unavailable : item.source && item.target ? text.replace : item.source ? text.create : text.drop,
  }));
  const locked = busy || unknown;
  const reviewed = report ? preview : undefined, plan = reviewed?.data;
  const objectPlan = reviewed?.scope === 'objects' ? reviewed.data : undefined;
  const columnPlan = reviewed?.scope === 'columns' && 'nullabilityChanged' in reviewed.data ? reviewed.data : undefined;
  const dropPlan = columnPlan?.confirmDrop ? columnPlan : undefined;
  const removedColumns = reviewed?.scope === 'rebuild' && 'removedColumns' in reviewed.data ? reviewed.data.removedColumns : dropPlan?.removed;
  const acknowledged = !objectPlan || objectPlan.requiredAcknowledgements.every(item => acknowledgements.includes(item));

  function clearPlan() {
    const previous = owned.current.plan;
    delete owned.current.plan;
    setPreview(undefined); setConfirmation(''); setAcknowledgements([]);
    if (previous) void release(previous);
  }
  function clearReport() {
    const previous = owned.current;
    owned.current = {};
    setComparison(undefined); setSelected(new Set()); setPreview(undefined); setConfirmation(''); setAcknowledgements([]); setTriggerName('');
    setForeignParentMappings(new Map());
    setColumnRenames(new Map());
    setPairedAttributes(new Map());
    setEditingColumnPair('');
    setAlignColumns(false);
    if (previous.catalogue) void release(previous.catalogue);
    if (previous.plan) void release(previous.plan);
  }
  function change(action: () => void) {
    if (running.current || unknown) return;
    clearReport(); setError(''); setReceipt(''); action();
  }
  function pairColumn(name: string, targetName: string) {
    if (running.current || unknown || !renameSources.has(name) || report?.scope !== 'columns' || report.target.readOnly ||
      targetName && (!renameTargets.includes(targetName) || pairedTargets.has(targetName) && columnRenames.get(name) !== targetName)) return;
    clearPlan(); setReceipt(''); setError('');
    const next = new Map(columnRenames);
    if (targetName) next.set(name, targetName);
    else next.delete(name);
    setColumnRenames(next);
    clearPairedAttributes(name);
    // 配对改变写入动作，清除相应新增及删除，再让用户勾选重命名。
    setSelected(previous => {
      const chosen = new Set(previous);
      chosen.delete(name);
      if (targetName) chosen.delete(targetName);
      return chosen;
    });
  }
  function clearPairedAttributes(name: string) {
    setPairedAttributes(previous => {
      if (!previous.has(name)) return previous;
      const next = new Map(previous);
      next.delete(name);
      return next;
    });
  }
  function committed(result: SqliteIndexesOutcome | SqliteColumnsOutcome | SqliteTableRebuildOutcome, version: number, writer: WriteScope) {
    setReceipt(result.message);
    setUnknown(result.outcome === 'unknown');
    if (writer !== 'indexes' && result.outcome === 'committed' && result.fact.commitAcknowledged && result.definitionVerified)
      linked?.verified({ source: source.table, target: result.target.table },
        columnRenameActions.map(action => ({ source: action.newName, target: action.name })));
    if (result.outcome === 'committed' || result.outcome === 'unknown')
      onApplied(result.target, version, result.fact.commitAcknowledged && result.definitionVerified === true, writer,
        writer === 'columns' && renamesColumns);
  }

  /** 预览由目标的原生目录令牌编译。逐个读取两端，切换范围后不交付迟到结果。 */
  async function run(kind: 'compare' | 'preview' | 'apply') {
    if (running.current || !available || unknown || kind === 'preview' && (!report || !hasActions || renameConflict || targetProfile?.sqlite.readOnly) ||
      kind === 'apply' && (!plan || !acknowledged || plan.confirmation !== confirmation || plan.previewId !== owned.current.plan?.previewId)) return;
    const job: Operation = { taskId: uid(), cancelled: false };
    const current = () => live.current && !job.cancelled;
    running.current = job;
    setBusy(true); setError(''); setReceipt('');
    let releaseAfter: Capability | undefined, sent = false;
    try {
      if (kind === 'compare') {
        clearReport();
        const reader = scope === 'columns' || scope === 'checks' || scope === 'uniques' || scope === 'primary' || scope === 'foreign' ? 'columns' : 'indexes';
        const inspect = (selection: Selection) => reader === 'columns'
          ? invoke('sqlite.columns.inspect', { ...selection, database: 'main', taskId: job.taskId })
          : invoke('sqlite.indexes.inspect', { ...selection, database: 'main', includeStructure: true, taskId: job.taskId });
        const left = await inspect(source);
        await release({ scope: reader, catalogueId: left.catalogueId });
        if (!current()) return;
        job.taskId = uid();
        const right = await inspect(target);
        if (!current()) { await release({ scope: reader, catalogueId: right.catalogueId }); return; }
        owned.current.catalogue = { scope: reader, catalogueId: right.catalogueId };
        if ('tableSql' in left && 'tableSql' in right)
          setComparison({ scope: scope === 'checks' ? 'checks' : scope === 'uniques' ? 'uniques' : scope === 'primary' ? 'primary' : scope === 'foreign' ? 'foreign' : 'columns', source: left, target: right, sourceVersion, targetVersion });
        else if (!('tableSql' in left) && !('tableSql' in right))
          setComparison({ scope: scope === 'triggers' ? 'triggers' : 'indexes', source: left, target: right, sourceVersion, targetVersion });
      } else if (kind === 'preview' && report) {
        clearPlan();
        if (report.scope === 'triggers') {
          if (!selectedTrigger?.action || !triggerTargetName) return;
          const action = selectedTrigger.action;
          const destination = { connectionId: report.target.target.connectionId, database: 'main' as const, kind: 'trigger' as const, name: triggerTargetName };
          assertSqliteObjectsTargetAvailable(destination, useWorkspace.getState());
          const fresh = await invoke('sqlite.objects.inspect', { ...destination, action, expectedTriggerTable: report.target.target.table, taskId: job.taskId });
          releaseAfter = { scope: 'objects', catalogueId: fresh.catalogueId };
          if (!current()) return;
          if (!sameSqliteTriggerCatalogue(report.target, fresh)) throw Error(text.targetChanged);
          const sql = selectedTrigger.source && bindSqliteTriggerDefinition(selectedTrigger.source.sql,
            { name: selectedTrigger.source.name, table: report.source.target.table }, { name: triggerTargetName, table: report.target.target.table });
          job.taskId = uid();
          const output = await invoke('sqlite.objects.preview', { catalogueId: fresh.catalogueId, ...(sql ? { sql } : {}), taskId: job.taskId });
          releaseAfter.previewId = output.previewId;
          if (!current()) return;
          owned.current.plan = releaseAfter;
          setPreview({ scope: 'objects', data: output });
          releaseAfter = undefined;
          return;
        }
        let output: Exclude<Preview, { scope: 'objects' }>['data'];
        const writer: WriteScope = report.scope === 'columns' ? needsRebuild ? 'rebuild' : 'columns' : report.scope === 'checks' || report.scope === 'uniques' || report.scope === 'primary' || report.scope === 'foreign' ? 'rebuild' : 'indexes';
        const requiresRebuild = report.scope === 'checks' || report.scope === 'uniques' || report.scope === 'primary' || report.scope === 'foreign' || report.scope === 'columns' && (needsRebuild || dropsColumns);
        if (requiresRebuild || report.scope === 'columns' && renamesColumns) {
          const fresh = await invoke('sqlite.columns.inspect', { ...report.source.target, taskId: job.taskId });
          await release({ scope: 'columns', catalogueId: fresh.catalogueId });
          if (!current()) return;
          const latest = report.scope === 'checks' ? new Map<string, unknown>(compareSqliteChecks(fresh, report.target).map(item => [item.key, item] as [string, unknown])) : report.scope === 'uniques' ? new Map<string, unknown>(compareSqliteUniques(fresh, report.target).map(item => [item.key, item] as [string, unknown])) : report.scope === 'primary' ? new Map<string, unknown>(compareSqlitePrimaryKey(fresh, report.target).map(item => [item.key, item] as [string, unknown])) : report.scope === 'foreign' ? new Map<string, unknown>(compareSqliteForeignKeys(fresh, report.target).map(item => [item.key, item] as [string, unknown])) :
            new Map<string, unknown>(sqliteStructureColumnRenames(compareSqliteColumns(fresh, report.target), columnRenames).map(item => [item.name, item]));
          const changed = report.scope === 'checks'
            ? chosenChecks.some(item => JSON.stringify(item) !== JSON.stringify(latest.get(item.key)))
            : report.scope === 'uniques'
              ? chosenUniques.some(item => JSON.stringify(item) !== JSON.stringify(latest.get(item.key)))
              : report.scope === 'primary'
                ? chosenPrimary.some(item => JSON.stringify(item) !== JSON.stringify(latest.get(item.key)))
                : report.scope === 'foreign'
                  ? chosenForeign.some(item => JSON.stringify(item) !== JSON.stringify(latest.get(item.key)))
                  : chosenColumns.some(item => JSON.stringify(item) !== JSON.stringify(latest.get(item.name)));
          if (changed || columnOrder && JSON.stringify(columnOrder) !== JSON.stringify(sqliteStructureColumnOrder(
            fresh.columns.map(column => column.name), report.target.columns.map(column => column.name), additions))) throw Error(text.sourceChanged);
          job.taskId = uid();
        }
        if (report.scope === 'checks' || report.scope === 'uniques' || report.scope === 'primary' || report.scope === 'foreign' || report.scope === 'columns' && needsRebuild) {
          assertSqliteTableRebuildTargetAvailable(report.target.target, useWorkspace.getState());
          const fresh = await invoke('sqlite.tableRebuild.inspect', { ...report.target.target, taskId: job.taskId });
          releaseAfter = { scope: 'rebuild', catalogueId: fresh.catalogueId };
          if (!current()) return;
          if (sqliteColumnStructureKey(report.target) !== sqliteColumnStructureKey(fresh)) throw Error(text.targetChanged);
          job.taskId = uid();
          output = await invoke('sqlite.tableRebuild.preview', { catalogueId: fresh.catalogueId, changes: report.scope === 'checks' || report.scope === 'uniques' || report.scope === 'primary' || report.scope === 'foreign' ? [] : rebuildChanges,
            ...(renamesColumns ? { columnRenames: columnRenameActions } : {}),
            ...(columnOrder ? { columnOrder } : {}), ...(additions.length ? { additions } : {}), ...(dropsColumns ? { dropColumns } : {}), ...(checkEdits.length ? { checkEdits } : {}), ...(uniqueEdits.length ? { uniqueEdits } : {}), ...(primaryKeyEdit ? { primaryKeyEdit } : {}), ...(foreignKeyEdits.length ? { foreignKeyEdits } : {}), taskId: job.taskId });
        } else {
          const input = { catalogueId: report.target.catalogueId, taskId: job.taskId };
          output = await (report.scope === 'columns' ? invoke('sqlite.columns.preview', { ...input, actions: columnActions, ...(dropsColumns ? { confirmDrop: true as const } : {}) }) :
            invoke('sqlite.indexes.preview', { ...input, actions: indexActions }));
        }
        releaseAfter = { ...releaseAfter, scope: writer, previewId: output.previewId };
        if (!current()) return;
        owned.current.plan = releaseAfter;
        setPreview({ scope: writer, data: output });
        releaseAfter = undefined;
      } else if (reviewed && plan) {
        if (objectPlan) assertSqliteObjectsTargetAvailable(objectPlan.target, useWorkspace.getState());
        if (reviewed.scope === 'columns' && (dropPlan || renamesColumns)) assertSqliteColumnsTargetAvailable(reviewed.data.target, useWorkspace.getState());
        if (reviewed.scope === 'rebuild') assertSqliteTableRebuildTargetAvailable(reviewed.data.target, useWorkspace.getState());
        releaseAfter = owned.current.plan;
        delete owned.current.plan;
        setPreview(undefined); setConfirmation('');
        const input = { previewId: plan.previewId, confirmation, taskId: job.taskId };
        sent = true;
        if (reviewed.scope === 'objects') {
          const result = await applySqliteStructureSync('sqlite.objects.apply', { ...input, acknowledgements }, source.connectionId);
          if (live.current) {
            if (result.outcome === 'committed' || result.outcome === 'unknown') {
              clearReport(); setUnknown(result.outcome === 'unknown'); onObjectApplied(result, targetVersion);
            }
            setReceipt(result.message);
          }
          return;
        }
        const result = await applySqliteStructureSync(applyCommands[reviewed.scope], input, source.connectionId,
          [{ kind: 'table', source: source.table, target: target.table }]);
        if (live.current) {
          if (result.outcome === 'committed' || result.outcome === 'unknown') clearReport();
          committed(result, targetVersion, reviewed.scope);
        }
      }
    } catch (reason) {
      if (live.current && (kind === 'apply' || current())) setError(errorMessage(reason));
      if (live.current && kind === 'apply' && sent && reviewed && plan) {
        clearReport();
        setUnknown(true);
        if (reviewed.scope === 'objects') onObjectUncertain(reviewed.data.target, reviewed.data.action, targetVersion);
        else onApplied(reviewed.data.target, targetVersion, false, reviewed.scope, reviewed.scope === 'columns' && renamesColumns);
      }
    } finally {
      if (releaseAfter) await release(releaseAfter);
      running.current = undefined;
      if (live.current) { setBusy(false); setStopping(false); }
    }
  }

  function stop() {
    const job = running.current;
    if (!job || stopping) return;
    job.cancelled = true; setStopping(true);
    void invoke('query.cancel', { taskId: job.taskId }).catch(reason => {
      if (live.current && running.current === job) setError(errorMessage(reason));
    });
  }
  const close = () => { if (!running.current) onClose(); };
  return <Modal title={text.title} wide onClose={close}>
    <div className="modal-content schema-compare-content">
      <div className="schema-compare-endpoints">
        <Endpoint label={text.source} selection={source} connections={connections} version={sourceVersion} disabled={locked} change={value => change(() => setSource(value))}/>
        <Endpoint label={text.target} selection={target} connections={connections} version={targetVersion} disabled={locked} change={value => change(() => setTarget(value))}/>
      </div>
      <div className="schema-compare-pair-actions">
        <Field label={text.scope}><select aria-label={text.scope} value={scope} disabled={locked}
          onChange={event => {
            const value = event.target.value;
            change(() => setScope(value === 'columns' || value === 'checks' || value === 'uniques' || value === 'primary' || value === 'foreign' || value === 'triggers' ? value : 'indexes'));
          }}>
          <option value="indexes">{text.indexes}</option><option value="columns">{text.columns}</option><option value="checks">{text.checks}</option><option value="uniques">{text.uniques}</option><option value="primary">{text.primary}</option><option value="foreign">{text.foreign}</option><option value="triggers">{text.triggers}</option>
        </select></Field>
        <button disabled={locked || !available} onClick={() => void run('compare')}>{text.compare}</button>
        <button disabled={locked || !available} onClick={() => change(() => { setSource(target); setTarget(source); })}>{text.swap}</button>
        {onViews && <button disabled={locked} onClick={onViews}>{text.compareViews}</button>}
        {onBatch && <button disabled={locked} onClick={() => onBatch({ source, target })}>{batchText.open}</button>}
        {onBack && <button disabled={locked} onClick={onBack}>{batchText.back}</button>}
      </div>
      {comparison && !report && <p role="alert">{text.changed}</p>}
      {report && <StructureCompareReportExport key={report.target.catalogueId} disabled={locked} capture={() => ({
        format: structureCompareReportFormat, version: 1, engine: 'sqlite', scope: report.scope,
        source: structureReportEndpoint(report.source.target, connections), target: structureReportEndpoint(report.target.target, connections),
        differences: rows.map(row => sqliteStructureReportRow(report.scope, row)),
        tableDefinitions: inspected?.[0] && inspected[1] ? { source: inspected[0], target: inspected[1] } : undefined,
      })}/>}
      {inspected && inspected.every(item => item !== undefined) && <div className="schema-compare-results"><table><thead><tr><th>{text.table}</th><th>{text.source}</th><th>{text.target}</th></tr></thead><tbody>
        <tr><th scope="row">{inspected[0].tableSql === inspected[1].tableSql ? text.tableSame : text.tableChanged}</th>{inspected.map((item, index) => <td key={index}><pre>{item.tableSql}</pre></td>)}</tr>
        <tr><th scope="row">{JSON.stringify(inspected[0].triggers) === JSON.stringify(inspected[1].triggers) ? text.triggersSame : text.triggersChanged}</th>
          {inspected.map((item, index) => <td key={index}>{item.triggers.map(trigger => <details key={trigger.name}><summary>{trigger.name}</summary><pre>{trigger.sql}</pre></details>)}</td>)}</tr>
      </tbody></table></div>}
      {report && <div className="schema-compare-results"><table><thead><tr><th>{text[scope]}</th><th>{text.source}</th><th>{text.target}</th></tr></thead><tbody>
        {rows.map(item => <tr key={item.name}><th scope="row"><label><input type={scope === 'triggers' ? 'radio' : 'checkbox'} name={scope === 'triggers' ? 'sqlite-trigger-sync' : undefined}
          aria-label={scope === 'triggers' ? text.selectTrigger(item.name) : scope === 'columns' ? text.selectColumn(item.name) : scope === 'checks' ? text.selectCheck(item.name) : scope === 'uniques' ? text.selectUnique(item.name) : scope === 'primary' ? text.selectPrimary : scope === 'foreign' ? text.selectForeign : text.select(item.name)} disabled={locked || !item.selectable}
          checked={selected.has(item.name)} onChange={event => {
            clearPlan();
            if (scope === 'triggers') { setSelected(new Set([item.name])); setTriggerName(item.name); return; }
            if (scope === 'columns' && !event.target.checked) clearPairedAttributes(item.name);
            const next = new Set(selected); if (event.target.checked) next.add(item.name); else next.delete(item.name); setSelected(next);
          }}/>{item.name}</label><p>{item.summary}</p></th>
          <td>{item.source ? <pre>{item.source}</pre> : '—'}</td>
          <td>{item.target ? <pre>{item.target}</pre> : '—'}
            {report.scope === 'columns' && !report.target.readOnly && renameSources.has(item.name) && renameTargets.length > 0 &&
              <SqliteStructureColumnPair column={item.name} targets={renameTargets} pairs={columnRenames}
                editing={editingColumnPair === item.name} disabled={locked}
                attributes={item.pairedAttributes} selectedAttributes={pairedAttributes.get(item.name)} attributesDisabled={!selected.has(item.name)}
                onAttributeChange={(attribute, checked) => {
                  clearPlan(); setPairedAttributes(previous => selectSqlitePairedColumnAttribute(previous, item.name, attribute, checked));
                }}
                onToggle={() => setEditingColumnPair(previous => previous === item.name ? '' : item.name)}
                onChange={targetName => pairColumn(item.name, targetName)}/>}
          </td></tr>)}
        {!rows.length && <tr><td colSpan={3}>{scope === 'triggers' ? text.triggersMatched : scope === 'columns' ? text.columnsSame : scope === 'checks' ? text.checksSame : scope === 'uniques' ? text.uniquesSame : scope === 'primary' ? text.primarySame : scope === 'foreign' ? text.foreignSame : text.indexesSame}</td></tr>}
      </tbody></table></div>}
      {proposedOrder && <fieldset disabled={locked || targetProfile?.sqlite.readOnly}>
        <label className="inline-field"><input type="checkbox" checked={alignColumns} onChange={event => {
          clearPlan(); setAlignColumns(event.target.checked);
        }}/>{text.alignColumnOrder}</label>
        {alignColumns && <p aria-label={text.plannedColumnOrder}>{proposedOrder.filter(name => !dropColumns.includes(name)).join(' → ')}</p>}
      </fieldset>}
      {selectedTrigger?.action === 'create' && <Field label={text.triggerName}><input value={triggerName} disabled={locked}
        onChange={event => { clearPlan(); setTriggerName(event.target.value); }}/></Field>}
      {report?.scope === 'foreign' && foreign.map(item => {
        const sourceParent = item.source?.referencedTable;
        if (!sourceParent || sourceParent.toLowerCase() === report.target.target.table.toLowerCase() || report.target.relatedObjects.some(object => object.type === 'table' && object.name.toLowerCase() === sourceParent.toLowerCase())) return null;
        const options = report.target.relatedObjects.filter(object => object.type === 'table').map(object => object.name);
        return <Field key={'parent-' + item.key} label={text.foreignParent(sourceParent)}><select value={foreignParentMappings.get(sourceParent.toLowerCase()) ?? ''} disabled={locked}
          onChange={event => { clearPlan(); const next = new Map(foreignParentMappings); if (event.target.value) next.set(sourceParent.toLowerCase(), event.target.value); else next.delete(sourceParent.toLowerCase()); setForeignParentMappings(next); }}>
          <option value="">{text.foreignParentMissing}</option>{options.map(option => <option key={option} value={option}>{option}</option>)}
        </select></Field>;
      })}
      {plan && <fieldset disabled={locked}>
        <p>{objectPlan ? text.triggerSnapshot : reviewed?.scope === 'rebuild' ? text.rebuildSnapshot :
          columnPlan?.renamed ? (columnPlan.nullabilityChanged > 0 ? text.renameNullableSnapshot : text.renameColumnSnapshot) :
            scope === 'columns' ? text.columnSnapshot : text.sourceSnapshot}</p>
        {removedColumns !== undefined && <p>{text.dropColumnWarning(removedColumns)}</p>}
        {'warnings' in plan && plan.warnings.map(warning => <p key={warning}>{warning}</p>)}
        <pre className="pg-create-sql">{plan.sql.join(';\n\n') + ';'}</pre>
        {reviewed?.scope === 'rebuild' && <p className="muted small">{text.rebuildExportHint}</p>}
        <StructureScriptExport key={plan.previewId} disabled={locked}
          save={() => invoke('sqlite.structureCompare.exportSql', { previewId: plan.previewId })}/>
        {objectPlan?.requiredAcknowledgements.map(item => <label className="inline-field" key={item}>
          <input type="checkbox" checked={acknowledgements.includes(item)} onChange={event =>
            setAcknowledgements(previous => event.target.checked ? [...previous, item] : previous.filter(value => value !== item))}/>
          {sqliteObjectsZh.acknowledgementLabels[item]}
        </label>)}
        <Field label={objectPlan ? sqliteObjectsZh.confirmation : text.confirmation}><input value={confirmation} placeholder={plan.confirmation} onChange={event => setConfirmation(event.target.value)}/></Field>
      </fieldset>}
      {busy && <p role="status">{stopping ? text.stopping : text.pending}</p>}
      {renameConflict && <p role="status">{text.renameColumnConflict}</p>}
      {receipt && <p role="status">{receipt}</p>}
      <ErrorBox message={unknown ? [text.unknown, error].filter(Boolean).join(' ') : error}/>
    </div>
    <footer className="modal-footer">
      <button disabled={busy} onClick={close}>{text.close}</button>
      {busy && <button disabled={stopping} onClick={stop}>{text.stop}</button>}
      <button disabled={locked || !hasActions || renameConflict} onClick={() => void run('preview')}>{scope === 'triggers' ? text.previewTrigger : scope === 'columns' ? text.previewColumns : scope === 'checks' ? text.previewChecks : scope === 'uniques' ? text.previewUniques : scope === 'primary' ? text.previewPrimary : scope === 'foreign' ? text.previewForeign : text.preview}</button>
      <button className="primary" disabled={locked || !plan || !acknowledged || confirmation !== plan.confirmation}
        onClick={() => void run('apply')}>{scope === 'triggers' ? text.applyTrigger : scope === 'columns' ? text.applyColumns : scope === 'checks' ? text.applyChecks : scope === 'uniques' ? text.applyUniques : scope === 'primary' ? text.applyPrimary : scope === 'foreign' ? text.applyForeign : text.apply}</button>
    </footer>
  </Modal>;
}
