import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { batchPairLimit, sameCompareScope, type ComparePair } from '../../shared/dataCompareBatch';
import { dataCompareProfileLimits, postgresStructureBatchConfigurationSchema, type DataCompareProfileSummary,
  type PostgresStructureBatchConfiguration, type PostgresStructureSavedColumnPair } from '../../shared/dataCompareProfiles';
import { postgresStructureBatchCreateLimit, postgresStructureColumnDifferenceId, postgresStructureColumnPairAvailable, postgresStructureColumnPairsSchema,
  postgresStructureCompareZh, postgresStructureSchemaPairSchema, postgresStructureSelectionLimit,
  type PostgresStructureBatchPreview, type PostgresStructureBatchPreviewInput, type PostgresStructureCatalogueObject, type PostgresStructureCompareInput,
  type PostgresStructureComparison, type PostgresStructureCreationPair, type PostgresStructureDifference,
  type PostgresStructureSchemaPair, type PostgresStructureTablePair } from '../../shared/postgresStructureCompare';
import { parsePostgresCatalogName } from '../../shared/postgresSql';
import { postgresViewBatchLimits, type PostgresViewComparison, type PostgresViewPair, type PostgresViewStaged, type PostgresViewSyncAction } from '../../shared/postgresViewCompare';
import { suggestComparePairs } from '../dataCompareBatch';
import { TablePairPicker } from './TablePairPicker';
import { errorMessage, invoke, uid } from '../lib';
import { collectPostgresDirectoryDependencies } from '../postgresStructureDependencies';
import { restorePostgresStructureColumnPairs, savePostgresStructureColumnPairs } from '../postgresStructureRenameProfiles';
import { postgresStructureBatchProfilesZh as profileText, postgresStructureBatchZh as text } from '../locales/postgresStructureBatch.zh-CN';
import type { NamedProfileChange } from './NamedProfiles';
import { CompareNamedProfiles } from './CompareNamedProfiles';
import { CompareEndpoint } from './ServerDataCompareDialog';
import { PostgresTableTransferBatchDialog, type PostgresCreationCandidate } from './PostgresTableTransferBatchDialog';
import { PostgresTableTransferDialog } from './PostgresTableTransferDialog';
import { PostgresViewCompareDialog } from './PostgresViewCompareDialog';
import { PostgresTableStructureDifferences, PostgresViewStructureDifferences } from './PostgresStructureDifferences';
import { postgresDirectoryCounterparts, postgresDirectoryDifferences, PostgresStructureCatalogueDifferences,
  type PostgresDirectoryCandidate, type PostgresDirectorySelection, type PostgresStructureCatalogue } from './PostgresStructureCatalogueDifferences';
import { ErrorBox, Field, Modal } from './ui';
import { StructureScriptExport } from './StructureScriptExport';
import { StructureCompareReportExport } from './StructureCompareReportExport';
import { useStructureBrowser } from './StructureReportBrowser';
import { useStructureBatchRenames } from './StructureBatchRenames';
import { useComparedRenames } from './ComparedStructure';
import { batchRenamesZh as renameText } from '../locales/structureBatchRenames.zh-CN';
import { useStructureFilePairs } from './StructureFilePairs';
import { useStructureRecheck } from './StructureRecheck';
import { bindStructureSelection } from '../structureReportSelection';
import { structureBrowserZh as browserText } from '../locales/structureReportBrowser.zh-CN';
import { capturePostgresStructureReport, captureStructureCompareBatch, structureReportEndpoint } from '../structureCompareReport';
import { postgresViewCompareZh } from '../locales/postgresViewCompare.zh-CN';
import { currentStructureDataComparison, structureDataComparison } from '../structureDataCompare';
import { dataCompareBatchZh as dataText } from '../locales/dataCompareBatch.zh-CN';
import { StructureBackLabel } from './TransferStructure';
import { PairedDataCompareDialog } from './PairedDataCompareDialog';
import { structureDifferenceSearchZh as searchText } from '../locales/structureDifferenceSearch.zh-CN';
import { matchesStructureDifferenceName, structureDifferenceQuery } from '../structureDifferenceSearch';

type Sides = Pick<PostgresStructureCompareInput, 'source' | 'target'>;
type Staged = PostgresStructureBatchPreviewInput['tables'][number];
type TablePair = PostgresStructureBatchConfiguration['pairs'][number];
type ComparedPair = { kind: 'table'; pair: TablePair } | { kind: 'view'; pair: PostgresViewPair };
type Result = { kind: 'table'; report: PostgresStructureComparison } | { kind: 'view'; report: PostgresViewComparison } | { error: string };
type BulkCategory = 'all' | 'view' | keyof typeof postgresStructureCompareZh.categories;
type BulkChoice<Key extends string> = { key: Key; targetOnly: boolean };
type BulkObject = { kind: 'table'; plan: Staged; choices: BulkChoice<string>[] } |
  { kind: 'view'; plan: PostgresViewStaged; choices: BulkChoice<PostgresViewSyncAction>[] };
type Active = { stopped: boolean; taskIds: Set<string> };
const compareConcurrency = 2;
const emptyPair = { source: '', target: '' };
const emptyDirectorySelection: PostgresDirectorySelection = { category: 'matched', choices: [], open: false };
const scope = ({ connectionId, database }: Sides['source']) => ({ connectionId, database });
const profileScope = { family: 'postgresql', area: 'structure' } as const;
const listProfiles = () => invoke('dataCompareProfiles.list', profileScope);
const resultKey = (kind: ComparedPair['kind'], source: string) => `${kind}:${source}`;

function updateChoices<Key extends string>(selected: Key[], choices: BulkChoice<Key>[], checked: boolean, includeTargetOnly: boolean) {
  const keys = new Set(choices.filter(choice => !checked || includeTargetOnly || !choice.targetOnly).map(choice => choice.key));
  return checked ? [...new Set([...selected, ...keys])] : selected.filter(key => !keys.has(key));
}

function updateTableSelection({ copyPartitions, ...plan }: Staged, selected: string[]): Staged {
  const copies = copyPartitions?.filter(id => selected.includes(id));
  return { ...plan, selected, ...(copies?.length ? { copyPartitions: copies } : {}) };
}

function comparisonSummary(result: Result | undefined) {
  if (!result) return text.pending;
  if ('error' in result) return `${text.failed} · ${result.error}`;
  const differences = result.report.differences;
  return differences.length ? text.counts(differences.length, differences.filter(item => !item.blocked).length) : text.same;
}

function ComparedObjectDetails({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return <details onToggle={event => setOpen(event.currentTarget.open)}><summary>{label}</summary>{open && children}</details>;
}

function updateTargetCatalogue(catalogue: PostgresStructureCatalogue | undefined, additions: PostgresStructureCatalogueObject[]): PostgresStructureCatalogue | undefined {
  if (!catalogue || !additions.length) return catalogue;
  const objects = new Map(catalogue[1].map(item => [item.name, item]));
  for (const item of additions) objects.set(item.name, item);
  return [catalogue[0], [...objects.values()].sort((a, b) => a.name.localeCompare(b.name))];
}

function catalogueSchemas(objects: PostgresStructureCatalogueObject[]) {
  return [...new Set(objects.flatMap(item => {
    const schema = parsePostgresCatalogName(item.name)?.schema;
    return schema && item.kind !== 'occupied' ? [schema] : [];
  }))];
}

/** 同库的异名 schema 仍分别核对缺失名称；空 schema 通过可建表目录确认。 */
async function readCatalogue(source: Sides['source'], target: Sides['target'], schemas?: PostgresStructureSchemaPair): Promise<PostgresStructureCatalogue> {
  const same = sameCompareScope(source, target);
  const readLeft = invoke('postgres.structureCompare.catalogue', scope(source));
  const [left, right] = await Promise.all([readLeft, same ? readLeft : invoke('postgres.structureCompare.catalogue', scope(target))]);
  if (same && !schemas) return [left, right];
  const checkSchema = async (side: Sides['source'], objects: PostgresStructureCatalogueObject[], schema: string) => {
    if (catalogueSchemas(objects).includes(schema)) return;
    const writable = await invoke('postgres.createTable.schemas', scope(side));
    if (!writable.includes(schema)) throw Error(text.unavailableSchema(schema));
  };
  if (schemas) await Promise.all([checkSchema(source, left, schemas.source), checkSchema(target, right, schemas.target)]);
  const readOccupants = (side: Sides['source'], own: PostgresStructureCatalogueObject[], names: string[]) => {
    const current = new Set(own.map(item => item.name));
    const occupiedNames = names.filter(name => !current.has(name));
    return occupiedNames.length ? invoke('postgres.structureCompare.catalogue', { ...scope(side), occupiedNames }) : [];
  };
  const [leftOccupants, rightOccupants] = await Promise.all([
    readOccupants(source, left, postgresDirectoryCounterparts(right, schemas?.target, schemas?.source)),
    readOccupants(target, right, postgresDirectoryCounterparts(left, schemas?.source, schemas?.target)),
  ]);
  return [[...left, ...leftOccupants], [...right, ...rightOccupants]];
}

function mutateProfiles(input: NamedProfileChange<PostgresStructureBatchConfiguration>) {
  if (input.kind === 'delete') return invoke('dataCompareProfiles.mutate', { ...profileScope, ...input });
  const { profile: { name, options: configuration }, ...change } = input;
  return invoke('dataCompareProfiles.mutate', { ...profileScope, ...change, profile: { name, configuration } });
}

/** 方案和换向只恢复配对意图。原表目录变化时保留当前清单，禁止用旧名称生成变更。 */
async function checkSavedColumns(sides: Sides, pairs: TablePair[], current: () => boolean): Promise<boolean> {
  for (const { source, target, columnPairs } of pairs) {
    if (!columnPairs?.length) continue;
    const [leftRead, rightRead] = await Promise.allSettled([
      invoke('postgres.structure.read', { ...scope(sides.source), table: source }),
      invoke('postgres.structure.read', { ...scope(sides.target), table: target }),
    ]);
    if (!current()) return false;
    if (leftRead.status === 'rejected') throw leftRead.reason;
    if (rightRead.status === 'rejected') throw rightRead.reason;
    const left = leftRead.value, right = rightRead.value;
    if (!right.editStamp) throw Error(text.cannotRenameTarget(target));
    const leftNames = new Set(left.columns.map(column => column.name)), rightNames = new Set(right.columns.map(column => column.name));
    const invalid = columnPairs.find(pair => !postgresStructureColumnPairAvailable(pair, leftNames, rightNames));
    if (invalid) throw Error(text.changedColumnPair(target, invalid.source, invalid.target));
  }
  return current();
}

function UnpairedTables({ names, label, create, createBatch, disabled }: {
  names: string[]; label: string; create?(name: string): void; createBatch?(): void; disabled?: boolean;
}) {
  if (!names.length) return null;
  return <details>
    <summary>{label}</summary>
    {createBatch && <button type="button" disabled={disabled} onClick={createBatch}>{text.createMissingBatch}</button>}
    <ul>{names.slice(0, 50).map(name => <li key={name}>{name}{create && <>{' '}
      <button type="button" aria-label={text.createMissingFor(name)} disabled={disabled} onClick={() => create(name)}>{text.createMissing}</button>
    </>}</li>)}</ul>
    {names.length > 50 && <p>{text.matchLimit(50)}</p>}
  </details>;
}

/** 多表比较结果可直接选入同步清单；单表详情使用独立预览和确认。 */
export function PostgresStructureBatchDialog({ connections, initial, initialPairs, onClose, onSingle, onDirtyChange, onRefresh, renderPair }: {
  connections: readonly { id: string; name: string }[];
  initial: Sides;
  initialPairs?: readonly Pick<ComparePair, 'source' | 'target'>[];
  onClose(): void;
  onSingle(sides: Sides): void;
  onDirtyChange(value: boolean): void;
  onRefresh(id: string): void;
  renderPair(sides: Sides & { tablePairs: PostgresStructureTablePair[]; createTablePairs?: PostgresStructureTablePair[]; columnPairs?: PostgresStructureSavedColumnPair[] },
    back: () => void, invalidate: (renamed?: boolean) => void,
    stage: (comparison: string, selected: string[], copyPartitions?: string[], columnPairs?: Staged['columnPairs']) => void,
    staged?: Staged): ReactNode;
}) {
  const [sides, setSides] = useState(initial);
  const { source, target } = sides;
  const comparison = useComparedRenames('postgresql', source, target);
  const sameScope = sameCompareScope(source, target);
  const hasScopes = !!(source.connectionId && source.database && target.connectionId && target.database);
  const [catalogue, setCatalogue] = useState<PostgresStructureCatalogue>();
  const [schemas, setSchemas] = useState<PostgresStructureSchemaPair>();
  const [schemaDraft, setSchemaDraft] = useState(emptyPair);
  const [directorySelection, setDirectorySelection] = useState(emptyDirectorySelection);
  const schemaOptionsId = useId();
  const [pairs, setPairs] = useState<TablePair[]>(() => initialPairs?.map(({ source, target }) => ({ source, target })) ?? []);
  const tablePairs = pairs.map(({ source, target }) => ({ source, target }));
  const [draft, setDraft] = useState(emptyPair);
  const [filter, setFilter] = useState('');
  const [differenceSearch, setDifferenceSearch] = useState('');
  const [differenceName, setDifferenceName] = useState('');
  const [bulkCategory, setBulkCategory] = useState<BulkCategory>('all');
  const [includeTargetOnly, setIncludeTargetOnly] = useState(false);
  const [results, setResults] = useState<ReadonlyMap<string, Result>>(() => new Map());
  const [review, setReview] = useState<Sides>();
  const [creation, setCreation] = useState<PostgresCreationCandidate>();
  const [batchCreation, setBatchCreation] = useState<{ candidates: PostgresCreationCandidate[]; preselect?: boolean }>();
  const [viewEditor, setViewEditor] = useState<{ pair?: PostgresViewPair; staged?: PostgresViewStaged }>();
  const [viewPairs, setViewPairs] = useState<PostgresViewPair[]>([]);
  const [stagedViews, setStagedViews] = useState<PostgresViewStaged[]>([]);
  const [notice, setNotice] = useState('');
  const [dataCheck, setDataCheck] = useState<ReturnType<typeof structureDataComparison>>();
  const [checkingData, setCheckingData] = useState(false);
  const [error, setError] = useState('');
  const [running, setRunning] = useState<'catalogue' | 'dependencies' | 'compare' | 'preview' | 'apply'>();
  const [stopping, setStopping] = useState(false);
  const [staged, setStaged] = useState<Staged[]>([]);
  const [createTables, setCreateTables] = useState<PostgresStructureCreationPair[]>([]);
  const [preview, setPreview] = useState<PostgresStructureBatchPreview>();
  const [confirmation, setConfirmation] = useState('');
  const [unknown, setUnknown] = useState(false);
  const active = useRef<Active | undefined>(undefined);
  const busy = !!running;
  const workCount = staged.length + createTables.length + stagedViews.length;
  const unstagedColumnPairs = pairs.filter(pair => {
    const result = results.get(resultKey('table', pair.source));
    return pair.columnPairs?.length && result && 'kind' in result && result.kind === 'table' && !staged.some(plan => plan.source === pair.source);
  });
  const minimum = staged.some(plan => plan.copyPartitions?.length) ? 1 : 2;
  const batchReady = workCount >= minimum && workCount <= batchPairLimit;
  const createTablePairs = createTables.length ? createTables.map(({ source, target }) => ({ source, target })) : undefined;
  const projectedPairs = [...tablePairs, ...(createTablePairs ?? [])];
  const comparedPairs: ComparedPair[] = [
    ...(catalogue ? pairs : []).map(pair => ({ kind: 'table' as const, pair })), ...viewPairs.map(pair => ({ kind: 'view' as const, pair })),
  ];
  const canCompare = !unknown && hasScopes && comparedPairs.length > 0;
  const pendingViews = viewPairs.filter(pair => !stagedViews.some(item => item.source === pair.source));
  const profileOptions = postgresStructureBatchConfigurationSchema.safeParse({ ...profileScope, source: scope(source), target: scope(target), pairs,
    ...(createTables.length ? { createTables } : {}), ...(viewPairs.length ? { viewPairs } : {}), ...(schemas ? { schemaPair: schemas } : {}) });
  useEffect(() => () => { if (active.current) active.current.stopped = true; }, []);
  useEffect(() => {
    if (!busy) return;
    onDirtyChange(true);
    return () => onDirtyChange(false);
  }, [busy, onDirtyChange]);

  const needle = filter.trim().toLowerCase();
  const matches = (name: string) => name.toLowerCase().includes(needle);
  const differenceNeedle = differenceSearch.trim().toLowerCase();
  const nameNeedle = structureDifferenceQuery(differenceName);
  const matchesTableDifference = (row: PostgresStructureDifference) => (bulkCategory === 'all' || row.category === bulkCategory) &&
    matchesStructureDifferenceName(nameNeedle, row.name, row.foreignBinding?.source, row.foreignBinding?.target);
  const matchesViewDifference = (pair: ComparePair, action: PostgresViewSyncAction) => (bulkCategory === 'all' || bulkCategory === 'view') &&
    matchesStructureDifferenceName(nameNeedle, pair.source, pair.target, postgresViewCompareZh.actions[action]);
  const filteredCompared = comparedPairs.filter(({ kind, pair }) => {
    if (!matchesStructureDifferenceName(differenceNeedle, pair.source, pair.target)) return false;
    if (!nameNeedle) return true;
    const result = results.get(resultKey(kind, pair.source));
    if (!result || 'error' in result) return false;
    return result.kind === 'table' ? result.report.differences.some(matchesTableDifference) :
      result.report.differences.some(row => matchesViewDifference(pair, row.action));
  });
  /** 明细窗口传入原始报告的位置，独立于父窗口的名称和类别筛选。两种入口沿用同一套允许的操作。 */
  function selectionFor(item: ComparedPair, positions?: ReadonlySet<number>): BulkObject[] {
    const result = results.get(resultKey(item.kind, item.pair.source));
    if (!result || 'error' in result) return [];
    if (item.kind === 'table' && result.kind === 'table') {
      const { stamp, differences } = result.report;
      const choices = differences.filter((row, index) => !row.blocked && (positions ? positions.has(index) : matchesTableDifference(row)))
        .map(row => ({ key: row.id, targetOnly: row.source === undefined }));
      const plan = staged.find(plan => plan.source === item.pair.source && plan.target === item.pair.target && plan.comparison === stamp) ??
        { source: item.pair.source, target: item.pair.target, comparison: stamp, selected: [] };
      if (plan.columnPairs?.length) return [];
      return choices.length ? [{ kind: 'table', plan, choices }] : [];
    }
    if (item.kind !== 'view' || result.kind !== 'view') return [];
    const { stamp, differences, source } = result.report;
    const choices = differences.filter((row, index) => !row.blocked && (positions ? positions.has(index) : matchesViewDifference(item.pair, row.action)))
      .map(row => ({ key: row.action, targetOnly: row.action === 'comment' && source.comment === null }));
    const selected = stagedViews.find(plan => plan.source === item.pair.source && plan.target === item.pair.target &&
      plan.create === item.pair.create && plan.comparison === stamp)?.selected ?? [];
    return choices.length ? [{ kind: 'view', plan: { ...item.pair, comparison: stamp, selected }, choices }] : [];
  }
  const bulkObjects = filteredCompared.flatMap(item => selectionFor(item));
  function captureBatch(fresh = results) {
    return captureStructureCompareBatch('postgresql', comparedPairs, ({ kind, pair }) => {
      const result = fresh.get(resultKey(kind, pair.source)), sides = endpoints(pair);
      if (result && 'report' in result) return { status: 'compared', report: capturePostgresStructureReport(sides.source, sides.target, connections, result.report) };
      return { status: result ? 'failed' : 'not-compared', object: kind,
        source: structureReportEndpoint(sides.source, connections), target: structureReportEndpoint(sides.target, connections) };
    });
  }
  const browser = useStructureBrowser([sides, pairs, viewPairs, results, staged, stagedViews, createTables, catalogue, busy, unknown], document =>
    bindStructureSelection<number>(document, (index, report) => {
      const item = comparedPairs[index];
      if (!item || item.pair.source !== report.source.table || item.pair.target !== report.target.table ||
          (item.kind === 'view') !== (report.scope === 'view')) return browserText.staleSelection;
      const result = results.get(resultKey(item.kind, item.pair.source));
      if (!result || 'error' in result || result.kind !== item.kind) return browserText.staleSelection;
      const plan = (item.kind === 'table' ? staged : stagedViews).find(plan => plan.source === item.pair.source);
      if (plan && (plan.comparison !== result.report.stamp || plan.target !== item.pair.target)) return browserText.staleSelection;
      if (plan && 'columnPairs' in plan && plan.columnPairs?.length) return browserText.paired;
      const selected = new Set<string>(plan?.selected);
      if (result.kind === 'table') return result.report.differences.map((row, key) => {
        const exported = report.differences[key];
        if (!exported || row.category !== exported.category || row.name !== exported.name) return browserText.staleSelection;
        return row.blocked || { key, selected: selected.has(row.id), removal: row.source === undefined || !!row.removal };
      });
      const view = result.report;
      return view.differences.map((row, key) => {
        if (row.action !== report.differences[key]?.name) return browserText.staleSelection;
        const removal = row.action === 'comment' && view.source.comment === null ||
          row.action === 'options' && !!view.target?.options.length && !view.source.options.length;
        return row.blocked || { key, selected: selected.has(row.action), removal };
      });
    }, (groups, include) => {
      const objects: BulkObject[] = [];
      for (const { index, keys } of groups) {
        const [object] = selectionFor(comparedPairs[index], new Set(keys));
        if (object?.choices.length !== keys.length) return browserText.staleSelection;
        objects.push(object);
      }
      // 目标独有项已在明细核对页单次确认，不改变父窗口的批选开关。
      return changeDifferences(objects, include, true);
    }));
  const recheck = useStructureRecheck(JSON.stringify([source.connectionId, source.database, target.connectionId, target.database]), browser, captureBatch);
  const bulkSelectedCount = bulkObjects.reduce((count, { plan, choices }) => {
    const selected = new Set<string>(plan.selected);
    return count + choices.filter(choice => selected.has(choice.key)).length;
  }, 0);
  const bulkCanSelect = bulkObjects.some(({ plan, choices }) => {
    const selected = new Set<string>(plan.selected);
    return choices.some(choice => !selected.has(choice.key) && (includeTargetOnly || !choice.targetOnly));
  });
  const [left, right] = (catalogue ?? [[], []]).map(objects => objects.filter(item => item.kind === 'table').map(item => item.name));
  const [sourceSchemas, targetSchemas] = useMemo(() => (catalogue ?? [[], []]).map(catalogueSchemas), [catalogue]);
  const directoryRows = useMemo(() => {
    if (!catalogue || sameScope && !schemas) return undefined;
    const paired = [...pairs, ...createTables, ...viewPairs];
    return postgresDirectoryDifferences(catalogue, new Set(paired.map(item => item.source)), new Set(paired.map(item => item.target)), schemas);
  }, [catalogue, sameScope, schemas, pairs, createTables, viewPairs]);
  const usedSource = new Set(pairs.map(pair => pair.source)), usedTarget = new Set(pairs.map(pair => pair.target));
  const [availableSource, availableTarget] = [left.filter(name => !usedSource.has(name) && !createTables.some(pair => pair.source === name)),
    right.filter(name => !usedTarget.has(name) && !createTables.some(pair => pair.target === name))];
  const sources = availableSource.filter(matches), targets = availableTarget.filter(matches);
  const rightNames = new Set(right), leftNames = new Set(left);
  const sourcePartitions = new Set(catalogue?.[0].filter(item => item.partition).map(item => item.name));
  const missingSource = new Map<string, string | undefined>(schemas && directoryRows ? directoryRows.sourceOnly.filter(row => row.source === 'table' && !row.sourcePartition)
    .map(row => [row.name, row.targetName ?? row.name] as const)
    : availableSource.filter(name => !rightNames.has(name) && !sourcePartitions.has(name)).map(name => [name, undefined] as const));
  const onlySource = [...missingSource].filter(([source, target]) => matches(source) || target && matches(target)).map(([name]) => name);
  const onlyTarget = schemas && directoryRows ? directoryRows.targetOnly.filter(row => row.target === 'table')
    .map(row => row.targetName ?? row.name).filter(matches) : targets.filter(name => !leftNames.has(name));
  const canAdd = sources.includes(draft.source) && targets.includes(draft.target) && (!sameScope || draft.source !== draft.target);

  function clearPreview() { setPreview(undefined); setConfirmation(''); }

  function forgetResult(kind: ComparedPair['kind'], source: string, comparison?: string) {
    setResults(current => {
      const key = resultKey(kind, source), result = current.get(key);
      if (!result || comparison && 'report' in result && result.report.stamp === comparison) return current;
      const next = new Map(current);
      next.delete(key);
      return next;
    });
  }
  function invalidate(message: string = text.stale) {
    setStaged([]); setCreateTables([]); setStagedViews([]); setResults(new Map()); clearPreview(); setNotice(message);
    setDataCheck(undefined);
  }

  function replaceComparison(next: Sides, directories: PostgresStructureCatalogue, nextPairs: TablePair[], nextViews: PostgresViewPair[],
    nextCreations: PostgresStructureCreationPair[], nextSchemas?: PostgresStructureSchemaPair, message = '') {
    setSides(next); setCatalogue(directories); setPairs(nextPairs);
    setSchemas(nextSchemas); setSchemaDraft(nextSchemas ?? emptyPair); setDirectorySelection(emptyDirectorySelection);
    setDraft(emptyPair); setFilter(''); setError(''); setUnknown(false);
    invalidate(message);
    setViewPairs(nextViews); setCreateTables(nextCreations);
  }

  function changeScope(side: keyof Sides, endpoint: Sides['source']) {
    if (active.current) return;
    setDataCheck(undefined);
    setSides(previous => ({ ...previous, [side]: endpoint }));
    setCatalogue(undefined); setPairs([]); setDraft(emptyPair); setResults(new Map()); setNotice(''); setError('');
    setSchemas(undefined); setSchemaDraft(emptyPair); setDirectorySelection(emptyDirectorySelection);
    setStaged([]); setCreateTables([]); setStagedViews([]); setViewPairs([]); clearPreview(); setUnknown(false);
  }

  async function load() {
    if (active.current || !hasScopes) return;
    const work: Active = { stopped: false, taskIds: new Set() };
    active.current = work;
    setRunning('catalogue'); setError(''); setNotice('');
    try {
      const directories = await readCatalogue(source, target, schemas);
      if (work.stopped) return;
      const [left, right] = directories.map(objects => new Set(objects.filter(item => item.kind === 'table').map(item => item.name)));
      const retained = pairs.filter(pair => left.has(pair.source) && right.has(pair.target));
      if (!catalogue && !pairs.length && left.has(source.table) && right.has(target.table) && (!sameScope || source.table !== target.table))
        retained.push({ source: source.table, target: target.table });
      if (retained.length < pairs.length) setNotice(text.pairRemoved(pairs.length - retained.length));
      setCatalogue(directories); setPairs(retained); setDraft(emptyPair); setResults(new Map());
      setStaged([]); setCreateTables([]); clearPreview(); setUnknown(false);
    } catch (reason) { setError(errorMessage(reason)); }
    finally { active.current = undefined; setRunning(undefined); }
  }

  useEffect(() => {
    if (!initialPairs?.length) return;
    let current = true;
    queueMicrotask(() => { if (current) void load(); });
    return () => { current = false; };
  }, [initialPairs]);

  /** 匹配范围只影响目录候选，已加入的比较和同步清单保留原有配对。 */
  async function changeSchemaScope(next?: PostgresStructureSchemaPair) {
    if (active.current || !catalogue || unknown) return;
    if (next && (!postgresStructureSchemaPairSchema.safeParse(next).success || sameScope && next.source === next.target)) {
      setError(text.invalidSchemaScope); return;
    }
    const work: Active = { stopped: false, taskIds: new Set() };
    active.current = work;
    setRunning('catalogue'); setError(''); setNotice('');
    try {
      const directories = await readCatalogue(source, target, next);
      if (work.stopped) return;
      setCatalogue(directories); setSchemas(next); setSchemaDraft(next ?? emptyPair);
      setDirectorySelection(emptyDirectorySelection);
    } catch (reason) { if (!work.stopped) setError(errorMessage(reason)); }
    finally { active.current = undefined; setRunning(undefined); }
  }

  /** 重读对象类型和补建目标，复核方案修订后再原子替换当前清单。 */
  async function applyProfile(selected: DataCompareProfileSummary) {
    if (active.current) return false;
    const work: Active = { stopped: false, taskIds: new Set() };
    active.current = work;
    setRunning('catalogue');
    const request = { ...profileScope, selected };
    try {
      const next = postgresStructureBatchConfigurationSchema.parse(await invoke('dataCompareProfiles.read', request));
      if (work.stopped) return false;
      const sides = { source: { ...next.source, table: '' }, target: { ...next.target, table: '' } };
      const views = next.viewPairs ?? [], creations = next.createTables ?? [];
      const creationTargets = [...creations, ...views.filter(pair => pair.create)].map(pair => pair.target);
      const [directories, blocked] = await Promise.all([
        readCatalogue(sides.source, sides.target, next.schemaPair),
        creationTargets.length ? invoke('postgres.compareData.catalogue', { ...next.target, checkCreation: creationTargets }) : [],
      ]);
      if (work.stopped) return false;
      const [left, right] = directories.map(objects => new Map(objects.map(item => [item.name, item.kind])));
      const unavailable = next.pairs.find(pair => left.get(pair.source) !== 'table' || right.get(pair.target) !== 'table');
      if (unavailable) throw Error(text.unavailableProfile(unavailable.source, unavailable.target));
      const missingTable = creations.find(pair => left.get(pair.source) !== 'table');
      if (missingTable) throw Error(text.unavailableProfile(missingTable.source, missingTable.target));
      const missingView = views.find(pair => left.get(pair.source) !== 'view' || !pair.create && right.get(pair.target) !== 'view');
      if (missingView) throw Error(text.unavailableProfileView(missingView.source, missingView.target));
      if (blocked.length) throw Error(text.unavailableCreation(blocked[0]));
      if (!await checkSavedColumns(sides, next.pairs, () => !work.stopped)) return false;
      await invoke('dataCompareProfiles.read', request);
      if (work.stopped) return false;
      replaceComparison(sides, directories, next.pairs, views, creations, next.schemaPair);
      return true;
    } finally { active.current = undefined; setRunning(undefined); }
  }

  /** 比较方向决定写入目标，换向后必须重新比较和确认。 */
  async function swap() {
    if (active.current || !catalogue || unknown) return;
    const work: Active = { stopped: false, taskIds: new Set() };
    active.current = work; setRunning('catalogue'); setError('');
    try {
      const views = viewPairs.filter(pair => !pair.create).map(pair => ({ source: pair.target, target: pair.source, create: false }));
      const dropped = createTables.length + viewPairs.length - views.length;
      const next = { source: target, target: source };
      const reversed = pairs.map(pair => {
        const columnPairs = pair.columnPairs?.map(column => ({ ...column, source: column.target, target: column.source }));
        if (columnPairs) postgresStructureColumnPairsSchema.parse(columnPairs.map(({ source, target }) => ({ source, target })));
        return { source: pair.target, target: pair.source, ...(columnPairs ? { columnPairs } : {}) };
      });
      if (!await checkSavedColumns(next, reversed, () => !work.stopped)) return;
      replaceComparison(next, [catalogue[1], catalogue[0]], reversed, views, [],
        schemas && { source: schemas.target, target: schemas.source }, dropped ? text.swappedWithCreations(dropped) : text.swapped);
    } catch (reason) { if (!work.stopped) setError(errorMessage(reason)); }
    finally { active.current = undefined; setRunning(undefined); }
  }

  function rememberCreated(created: readonly PostgresStructureTablePair[], message?: string) {
    // 只将提交回读确认的表补入目录。自动配对用剩余额度，不替换已有配对。
    const paired = created.filter(pair => !usedSource.has(pair.source) && !usedTarget.has(pair.target)).slice(0, batchPairLimit - pairs.length)
      .map(({ source, target }) => ({ source, target }));
    setCatalogue(previous => updateTargetCatalogue(previous, created.map(pair => ({ name: pair.target, kind: 'table' }))));
    if (paired.length) setPairs(current => [...current, ...paired]);
    clearCreatedChoices(created);
    const name = created[0].target;
    invalidate(message ?? (created.length > 1 ? text.createdBatch(created.length, paired.length) : paired.length ? text.createdAndPaired(name) : text.created(name)));
    setDataCheck(structureDataComparison('postgresql', source, target, created, created.map(pair => pair.target)));
    onRefresh(target.connectionId);
  }

  function creationUncertain() { invalidate(); setCatalogue(undefined); setUnknown(true); }

  function clearCreatedChoices(tables: readonly PostgresStructureTablePair[]) {
    const sources = new Set(tables.map(table => table.source));
    setDirectorySelection(current => ({ ...current, choices: current.choices.filter(name => !sources.has(name)) }));
  }

  function configureCreation(tables: PostgresCreationCandidate[], preselect: boolean) {
    if (active.current || unknown || !tables.length) return;
    clearPreview();
    if (tables.length === 1) setCreation(tables[0]);
    else setBatchCreation({ candidates: tables, preselect });
  }

  function stageCreations(additions: PostgresStructureCreationPair[]) {
    const next = [...createTables, ...additions];
    if (next.length > postgresStructureBatchCreateLimit) return text.creationLimit(postgresStructureBatchCreateLimit);
    if (pairs.length + next.length > batchPairLimit) return text.limit(batchPairLimit);
    const all = [...tablePairs, ...next, ...viewPairs];
    const occupied = new Set(catalogue?.[1].map(item => item.name));
    if (additions.some(pair => !missingSource.has(pair.source) || occupied.has(pair.target)) ||
        new Set(all.map(pair => pair.source)).size !== all.length || new Set(all.map(pair => pair.target)).size !== all.length)
      return text.creationConflict;
    setCreateTables(next); setResults(new Map()); clearPreview(); setNotice(text.stagedCreation);
    clearCreatedChoices(additions);
    setCreation(undefined); setBatchCreation(undefined);
  }

  /** 完整核对候选依赖与清单容量后才更新勾选，发现占用或目录变更时保留原选择。 */
  async function includeDependencies(selected: PostgresDirectoryCandidate[], candidates: ReadonlyMap<string, PostgresDirectoryCandidate>) {
    if (active.current || !catalogue || unknown || !selected.length) return;
    const work: Active = { stopped: false, taskIds: new Set() };
    active.current = work;
    setRunning('dependencies'); setError(''); setNotice('');
    try {
      const paired: PostgresDirectoryCandidate[] = [
        ...tablePairs.map(pair => ({ ...pair, kind: 'table' as const, create: false })),
        ...createTables.map(({ source, target }) => ({ source, target, kind: 'table' as const, create: true })),
        ...viewPairs.map(pair => ({ ...pair, kind: 'view' as const })),
      ];
      const { found, unresolved } = await collectPostgresDirectoryDependencies({ selected, candidates, paired, catalogue, schemas,
        read: async objects => {
          const result = await invoke('postgres.structureCompare.dependencies', { ...scope(source), objects });
          if (work.stopped) return [];
          return result;
        },
      });
      if (work.stopped) return;
      if (unresolved.length) {
        const names = unresolved.slice(0, 8).join('、');
        throw Error(`${text.unresolvedDependencies}。${names}${unresolved.length > 8 ? `等 ${unresolved.length} 项` : ''}`);
      }
      const proposed = [...selected, ...found];
      const tables = proposed.filter(item => item.kind === 'table');
      if (projectedPairs.length + tables.length > batchPairLimit || createTables.length + tables.filter(item => item.create).length > postgresStructureBatchCreateLimit ||
          viewPairs.length + proposed.length - tables.length > postgresViewBatchLimits.views) throw Error(text.objectSelectionUnavailable);
      setDirectorySelection(current => ({ ...current, choices: [...new Set([...current.choices, ...found.map(item => item.source)])] }));
      setNotice(found.length ? text.dependenciesFound(found.length) : text.dependenciesSatisfied);
    } catch (reason) { if (!work.stopped) setError(errorMessage(reason)); }
    finally { active.current = undefined; setRunning(undefined); }
  }

  /** 按实际限定名保留两侧配对，全部补建目标可用后再一并加入。 */
  async function addCatalogueObjects(items: PostgresDirectoryCandidate[]) {
    if (active.current || !catalogue || sameScope && !schemas || unknown || !items.length) return false;
    const selectedTables = items.filter(item => item.kind === 'table');
    const created = selectedTables.filter(item => item.create).map(({ source, target }) => ({ source, target }));
    const views = items.filter(item => item.kind === 'view').map(({ source, target, create }) => ({ source, target, create }));
    const nextPairs = [...pairs, ...selectedTables.filter(item => !item.create).map(({ source, target }) => ({ source, target }))];
    const nextCreations = [...createTables, ...created], nextViews = [...viewPairs, ...views];
    const configuration = postgresStructureBatchConfigurationSchema.safeParse({ ...profileScope, source: scope(source), target: scope(target),
      pairs: nextPairs, ...(nextCreations.length ? { createTables: nextCreations } : {}), ...(nextViews.length ? { viewPairs: nextViews } : {}) });
    if (!configuration.success) { setError(text.objectSelectionUnavailable); return false; }

    const work: Active = { stopped: false, taskIds: new Set() };
    active.current = work;
    setError(''); setNotice(''); setRunning('catalogue');
    try {
      const checkCreation = [...created, ...views.filter(pair => pair.create)].map(pair => pair.target);
      if (checkCreation.length) {
        const blocked = await invoke('postgres.compareData.catalogue', { ...scope(target), checkCreation });
        if (blocked.length) throw Error(text.unavailableCreation(blocked[0]));
      }
      if (work.stopped) return false;
      setPairs(nextPairs); setCreateTables(nextCreations); setViewPairs(nextViews);
      setDraft(emptyPair); setResults(new Map()); clearPreview(); setNotice(text.catalogueObjectsAdded(items.length));
      return true;
    } catch (reason) {
      if (!work.stopped) setError(errorMessage(reason));
      return false;
    } finally { active.current = undefined; setRunning(undefined); }
  }

  function keepViewPair(pair: PostgresViewPair, staged?: PostgresViewStaged) {
    const previous = viewEditor?.pair;
    const others = viewPairs.filter(pair => pair !== previous);
    const next = previous ? viewPairs.map(item => item === previous ? pair : item) : [...viewPairs, pair];
    if (next.length > postgresViewBatchLimits.views) return text.viewLimit(postgresViewBatchLimits.views);
    if (leftNames.has(pair.source) || rightNames.has(pair.target) || projectedPairs.some(item => item.source === pair.source || item.target === pair.target) ||
        others.some(item => item.source === pair.source || item.target === pair.target)) return text.viewConflict;
    setViewPairs(next);
    const samePair = previous?.source === pair.source && previous.target === pair.target && previous.create === pair.create;
    if (previous && (!samePair || staged)) forgetResult('view', previous.source, samePair ? staged?.comparison : undefined);
    setStagedViews(current => {
      if (!staged && samePair) return current;
      const retained = current.filter(item => item.source !== previous?.source);
      return staged ? [...retained, staged] : retained;
    });
    clearPreview(); setNotice(staged ? text.staged : text.viewPairKept); setViewEditor(undefined);
  }

  function removeView(pair: PostgresViewPair) {
    setViewPairs(current => current.filter(item => item !== pair));
    setStagedViews(current => current.filter(item => item.source !== pair.source));
    forgetResult('view', pair.source);
    clearPreview();
  }

  function append(additions: ComparePair[]) {
    if (active.current) return;
    if (!additions.length) { setNotice(text.noMatches); return; }
    if (pairs.length + createTables.length + additions.length > batchPairLimit) { setNotice(text.limit(batchPairLimit)); return; }
    setPairs([...pairs, ...additions]); setDraft(emptyPair); setResults(new Map()); setNotice(''); clearPreview();
  }

  function remove(pair: ComparePair) {
    if (active.current) return;
    setPairs(pairs.filter(item => item !== pair));
    removeStage(pair.source);
    setResults(new Map());
    setNotice('');
  }

  function removeStage(source: string) {
    setStaged(previous => previous.filter(item => item.source !== source));
    clearPreview();
  }

  function forgetColumnPairs(sources: ReadonlySet<string>) {
    if (!sources.size) return;
    setPairs(current => current.map(pair => sources.has(pair.source) ? { source: pair.source, target: pair.target } : pair));
  }

  /** 从本轮比较取得同步选项，保存的配对不能直接执行。 */
  function stageSavedColumnPairs() {
    if (active.current || unknown || !unstagedColumnPairs.length) return;
    if (workCount + unstagedColumnPairs.length > batchPairLimit) { setError(text.objectLimit(batchPairLimit)); return; }
    const additions: Staged[] = [];
    for (const pair of unstagedColumnPairs) {
      const result = results.get(resultKey('table', pair.source));
      if (!result || !('kind' in result) || result.kind !== 'table' || !pair.columnPairs) return;
      const { stamp, differences, canRenameColumns } = result.report;
      if (!canRenameColumns) { setError(text.cannotRenameTarget(pair.target)); return; }
      const sourceNames = new Set(differences.filter(row => row.category === 'column' && row.source !== undefined && row.target === undefined).map(row => row.name));
      const targetNames = new Set(differences.filter(row => row.category === 'column' && row.target !== undefined && row.source === undefined).map(row => row.name));
      const invalid = pair.columnPairs.find(({ source, target }) => !sourceNames.has(source) || !targetNames.has(target));
      if (invalid) { setError(text.changedColumnPair(pair.target, invalid.source, invalid.target)); return; }
      const restored = restorePostgresStructureColumnPairs(differences, pair.columnPairs);
      if (restored.unavailable) { setError(text.cannotRestoreColumnAttributes(pair.target, restored.unavailable)); return; }
      const selected = [...restored.pairs.map(column => postgresStructureColumnDifferenceId(column.source)), ...restored.selected];
      if (selected.length > postgresStructureSelectionLimit) { setError(text.bulkSelectionLimit(pair.target, postgresStructureSelectionLimit)); return; }
      additions.push({ source: pair.source, target: pair.target, comparison: stamp, columnPairs: restored.pairs, selected });
    }
    setStaged(current => [...current, ...additions]); clearPreview(); setError(''); setNotice(text.staged);
  }

  function removeCreation(source: string) {
    setCreateTables(previous => previous.filter(pair => pair.source !== source));
    setResults(new Map()); clearPreview(); setNotice('');
  }

  const endpoints = (pair: ComparePair): Sides => ({ source: { ...source, table: pair.source }, target: { ...target, table: pair.target } });

  /** 表和视图共用并行额度与取消入口。只有已返回的比较才能用于暂存。 */
  async function compare(inspect = false) {
    if (active.current || !canCompare) return;
    recheck.start();
    const completed = new Map<string, Result>();
    const work: Active = { stopped: false, taskIds: new Set() };
    active.current = work;
    setRunning('compare'); setResults(new Map()); setNotice(''); setError('');
    clearPreview();
    let resetCount = 0;
    async function readPair(item: ComparedPair) {
      const taskId = uid();
      work.taskIds.add(taskId);
      let result: Result;
      try {
        const scope = endpoints(item.pair);
        result = item.kind === 'table'
          ? { kind: 'table', report: await invoke('postgres.structureCompare.read', { ...scope, tablePairs: projectedPairs, taskId,
            ...(createTablePairs ? { createTablePairs } : {}) }) }
          : { kind: 'view', report: await invoke('postgres.structureCompare.view.read', { ...scope, create: item.pair.create, taskId }) };
      } catch (reason) {
        result = { error: errorMessage(reason) };
      } finally {
        work.taskIds.delete(taskId);
      }
      if (work.stopped) return;
      completed.set(resultKey(item.kind, item.pair.source), result);
      setResults(new Map(completed));
      if ('error' in result) return;
      const previous = (result.kind === 'table' ? staged : stagedViews).find(plan => plan.source === item.pair.source);
      if (previous && (previous.target !== item.pair.target || previous.comparison !== result.report.stamp)) {
        // 比较明确读到结构漂移后撤下对应清单项，其它已暂存对象保留。
        if (result.kind === 'table') setStaged(current => current.filter(plan => plan !== previous));
        else setStagedViews(current => current.filter(plan => plan !== previous));
        resetCount++;
      }
    }
    try {
      for (let offset = 0; offset < comparedPairs.length && !work.stopped; offset += compareConcurrency) {
        await Promise.all(comparedPairs.slice(offset, offset + compareConcurrency).map(readPair));
      }
      if (!work.stopped) {
        recheck.finish(() => captureBatch(completed), inspect);
        return true;
      }
    } finally {
      active.current = undefined; setRunning(undefined); setStopping(false);
      setNotice((work.stopped ? text.stopped : text.finished) + (resetCount ? ' ' + text.comparisonSelectionsReset(resetCount) : ''));
    }
  }

  function pickTableDifference(pair: ComparePair, report: PostgresStructureComparison, id: string, checked: boolean) {
    if (active.current || unknown || !report.differences.some(item => item.id === id && !item.blocked)) return;
    const previous = staged.find(item => item.source === pair.source);
    if (previous?.columnPairs?.length) return;
    const current = previous?.comparison === report.stamp ? previous : undefined;
    const selected = current?.selected ?? [];
    if (checked && (selected.length >= postgresStructureSelectionLimit || !previous && workCount >= batchPairLimit)) return;
    const next = checked ? [...new Set([...selected, id])] : selected.filter(item => item !== id);
    setStaged(plans => [...plans.filter(item => item.source !== pair.source), ...(next.length ?
      [updateTableSelection(current ?? { source: pair.source, target: pair.target, comparison: report.stamp, selected: [] }, next)] : [])]);
    clearPreview(); setError('');
  }

  function pickPartitionCopy(sourceName: string, report: PostgresStructureComparison, id: string, checked: boolean) {
    if (active.current || unknown || !report.differences.some(item => item.id === id && item.copyPartition)) return;
    setStaged(current => current.map(plan => {
      if (plan.source !== sourceName || plan.columnPairs?.length || plan.comparison !== report.stamp || !plan.selected.includes(id)) return plan;
      const copies = new Set(plan.copyPartitions);
      if (checked) copies.add(id); else copies.delete(id);
      return updateTableSelection({ ...plan, copyPartitions: [...copies] }, plan.selected);
    }));
    clearPreview(); setError('');
  }

  function pickViewDifference(pair: PostgresViewPair, report: PostgresViewComparison, action: PostgresViewSyncAction, checked: boolean) {
    if (active.current || unknown || !report.differences.some(item => item.action === action && !item.blocked)) return;
    const previous = stagedViews.find(item => item.source === pair.source);
    if (checked && !previous && workCount >= batchPairLimit) return;
    const selected = previous?.comparison === report.stamp ? previous.selected : [];
    const next = checked ? [...new Set([...selected, action])] : selected.filter(item => item !== action);
    setStagedViews(current => [...current.filter(item => item.source !== pair.source), ...(next.length ?
      [{ ...pair, comparison: report.stamp, selected: next }] : [])]);
    clearPreview(); setError('');
  }

  /** 筛选只决定批选范围。先验整批预算，超限时保留勾选和现有预览。 */
  function chooseFilteredDifferences(checked: boolean) {
    const issue = changeDifferences(bulkObjects, checked, includeTargetOnly);
    if (issue) setError(issue);
  }

  function changeDifferences(objects: BulkObject[], checked: boolean, allowRemoval: boolean) {
    if (active.current || unknown) return browserText.staleSelection;
    const tables = new Map(staged.map(plan => [plan.source, plan]));
    const views = new Map(stagedViews.map(plan => [plan.source, plan]));
    let changed = false;
    for (const item of objects) {
      const { plan } = item;
      if (item.kind === 'table') {
        const selected = updateChoices(item.plan.selected, item.choices, checked, allowRemoval);
        if (selected.length > postgresStructureSelectionLimit) {
          return text.bulkSelectionLimit(plan.target, postgresStructureSelectionLimit);
        }
        if (selected.length === plan.selected.length) continue;
        if (selected.length) tables.set(plan.source, updateTableSelection(item.plan, selected));
        else tables.delete(plan.source);
      } else {
        const selected = updateChoices(item.plan.selected, item.choices, checked, allowRemoval);
        if (selected.length === plan.selected.length) continue;
        if (selected.length) views.set(plan.source, { ...item.plan, selected });
        else views.delete(plan.source);
      }
      changed = true;
    }
    if (views.size > postgresViewBatchLimits.views || tables.size + views.size + createTables.length > batchPairLimit) {
      return views.size > postgresViewBatchLimits.views ? text.viewLimit(postgresViewBatchLimits.views) : text.objectLimit(batchPairLimit);
    }
    if (!changed) return;
    clearPreview(); setNotice(''); setError('');
    setStaged([...tables.values()]); setStagedViews([...views.values()]);
  }

  function stop() {
    const work = active.current;
    if (!work?.taskIds.size || work.stopped) return;
    work.stopped = true; setStopping(true);
    void Promise.all([...work.taskIds].map(taskId => invoke('query.cancel', { taskId })))
      .catch(reason => { if (active.current === work) setError(errorMessage(reason)); });
  }

  async function sync(write: boolean) {
    if (active.current || unknown || !batchReady || write && (!preview || confirmation !== preview.confirmation)) return;
    const taskId = uid(), work: Active = { taskIds: new Set([taskId]), stopped: false };
    const stagedViewSources = new Set(stagedViews.map(view => view.source));
    const referenceViews = viewPairs.filter(view => !view.create && !stagedViewSources.has(view.source)).map(({ source, target }) => ({ source, target }));
    const request = { taskId, source: scope(source), target: scope(target), tables: staged,
      tablePairs: tablePairs.length ? tablePairs : undefined, createTables: createTables.length ? createTables : undefined,
      views: stagedViews.length ? stagedViews : undefined, viewPairs: referenceViews.length && stagedViews.length ? referenceViews : undefined };
    active.current = work;
    setRunning(write ? 'apply' : 'preview'); setNotice(''); setError(''); clearPreview(); setDataCheck(undefined);
    try {
      if (!write) {
        const result = await invoke('postgres.structureCompare.batch.preview', request);
        if (!work.stopped) setPreview(result);
      } else {
        recheck.clear();
        const result = await invoke('postgres.structureCompare.batch.apply', { ...request, token: preview!.token, confirmation });
        if (result.outcome === 'committed') {
          recheck.remember(captureBatch, result.message);
          for (const table of staged) if (table.columnPairs) comparison?.verified(table, table.columnPairs);
          forgetColumnPairs(new Set(staged.filter(table => table.columnPairs?.length).map(table => table.source)));
          const newViews = preview?.views?.filter(view => view.create) ?? [];
          const createdViews = new Set(newViews.map(view => view.source));
          setViewPairs(current => current.map(pair => createdViews.has(pair.source) ? { ...pair, create: false } : pair));
          setCatalogue(previous => updateTargetCatalogue(previous, newViews.map(view => ({ name: view.target, kind: 'view' }))));
          if (preview?.createTables?.length) rememberCreated(preview.createTables, result.message);
          else { invalidate(result.message); onRefresh(target.connectionId); }
          const written = [...staged, ...(preview?.createTables ?? [])];
          setDataCheck(structureDataComparison('postgresql', source, target, written, written.map(pair => pair.target)));
        } else {
          if (result.outcome === 'unknown') creationUncertain();
          setError(result.message);
        }
      }
    } catch (reason) {
      if (write) creationUncertain();
      setError((write ? text.batchUnconfirmed + ' ' : '') + errorMessage(reason));
    } finally { active.current = undefined; setRunning(undefined); setStopping(false); }
  }

  const viewNames = (side: 0 | 1) => catalogue?.[side].filter(item => item.kind === 'view').map(item => item.name);
  const renames = useStructureBatchRenames({
    comparison,
    scope: browser.scope, enabled: !busy && !unknown && !!catalogue,
    available: pairs.some(pair => results.has(resultKey('table', pair.source))),
    collect: () => pairs.map(pair => {
      const result = results.get(resultKey('table', pair.source));
      const report = result && 'kind' in result && result.kind === 'table' ? result.report : undefined;
      const plan = staged.find(item => item.source === pair.source);
      const columns = report?.differences.filter(row => row.category === 'column') ?? [];
      return {
        source: pair.source, target: pair.target, paired: plan?.columnPairs,
        remaining: postgresStructureSelectionLimit - (plan?.selected.length ?? 0),
        blocked: !report?.canRenameColumns || plan && (plan.comparison !== report.stamp || plan.target !== pair.target) ? 'unavailable' :
          plan && !plan.columnPairs?.length ? 'selected' : !plan && pair.columnPairs?.length ? 'saved' : undefined,
        sources: columns.filter(row => row.source !== undefined && row.target === undefined).map(row => row.name),
        targets: columns.filter(row => row.target !== undefined && row.source === undefined).map(row => row.name),
      };
    }),
    apply(changes) {
      if (active.current || unknown) return browserText.staleSelection;
      // 已暂存的改名保留属性和比较戳。先在副本上合并，任何一张表超限都不更动原勾选。
      const plans = new Map(staged.map(plan => [plan.source, plan]));
      const next = [...pairs];
      for (const [name, additions] of changes) {
        const index = pairs.findIndex(item => item.source === name), pair = pairs[index];
        const result = results.get(resultKey('table', name)), plan = plans.get(name);
        if (!pair || !result || !('kind' in result) || result.kind !== 'table' || !result.report.canRenameColumns ||
          plan && (!plan.columnPairs?.length || plan.comparison !== result.report.stamp || plan.target !== pair.target))
          return browserText.staleSelection;
        const columnPairs = [...plan?.columnPairs ?? [], ...additions];
        const selected = [...plan?.selected ?? [], ...additions.map(column => postgresStructureColumnDifferenceId(column.source))];
        if (!postgresStructureColumnPairsSchema.safeParse(columnPairs).success) return renameText.invalid;
        if (selected.length > postgresStructureSelectionLimit) return text.bulkSelectionLimit(pair.target, postgresStructureSelectionLimit);
        plans.set(name, { source: name, target: pair.target, comparison: result.report.stamp, columnPairs, selected });
        next[index] = { ...pair, columnPairs: [...pair.columnPairs ?? [], ...additions] };
      }
      if (plans.size + createTables.length + stagedViews.length > batchPairLimit) return text.objectLimit(batchPairLimit);
      setPairs(next); setStaged([...plans.values()]); clearPreview(); setError(''); setNotice(text.staged);
    },
  });
  const recovery = useStructureFilePairs({
    engine: 'postgresql', connections, catalogue, disabled: busy || unknown, tableLimit: batchPairLimit, viewLimit: postgresViewBatchLimits.views,
    source: { ...source, tables: left, views: viewNames(0) }, target: { ...target, tables: right, views: viewNames(1) },
    browser, capture: captureBatch, compare, error: setError,
    replace(tables, views) {
      if (!catalogue) return;
      recheck.clear(); replaceComparison(sides, catalogue, tables, views.map(pair => ({ ...pair, create: false })), []);
      setDifferenceName(''); setDifferenceSearch(''); setBulkCategory('all'); setIncludeTargetOnly(false);
    },
  });
  const currentDataCheck = currentStructureDataComparison(dataCheck, source, target);
  if (checkingData && currentDataCheck) return <PairedDataCompareDialog configuration={currentDataCheck} connections={connections}
    onClose={() => setCheckingData(false)}/>;
  if (creation) return <PostgresTableTransferDialog connections={connections} onDirtyChange={onDirtyChange}
    fromComparison={{ source: { ...source, table: creation.source }, target: scope(target), targetTable: creation.target,
      tablePairs, onStage: pair => stageCreations([pair]) }}
    onClose={() => setCreation(undefined)} onCreated={(_connection, table) => rememberCreated([{ source: creation.source, target: table }])}
    onUncertain={creationUncertain}/>;
  if (batchCreation) return <PostgresTableTransferBatchDialog connections={connections} initial={sides} onDirtyChange={onDirtyChange}
    fromComparison={{ ...batchCreation, filter, tablePairs, onUncertain: creationUncertain, onStage: stageCreations }}
    onClose={() => setBatchCreation(undefined)} onCreated={(_connection, created) => rememberCreated(created)}/>;
  if (viewEditor) return <PostgresViewCompareDialog connections={connections} initial={sides} onDirtyChange={onDirtyChange} onRefresh={onRefresh}
    initialPair={viewEditor.pair} staged={viewEditor.staged} onRemember={keepViewPair}
    onStage={view => keepViewPair({ source: view.source, target: view.target, create: view.create }, view)}
    onBack={() => setViewEditor(undefined)} onClose={() => setViewEditor(undefined)}/>;
  if (review) {
    const saved = pairs.find(pair => pair.source === review.source.table && pair.target === review.target.table);
    return renderPair({ ...review, tablePairs: projectedPairs, columnPairs: saved?.columnPairs,
      ...(createTablePairs ? { createTablePairs } : {}) }, () => setReview(undefined), renamed => {
      if (renamed) forgetColumnPairs(new Set([review.source.table]));
      invalidate();
    }, (comparison, selected, copyPartitions, columnPairs) => {
      const { table: source } = review.source, { table: target } = review.target;
      const value = { source, target, comparison, selected, ...(copyPartitions ? { copyPartitions } : {}), ...(columnPairs ? { columnPairs } : {}) };
      const saved = columnPairs && savePostgresStructureColumnPairs(columnPairs, selected);
      setPairs(current => current.map(pair => pair.source === source && pair.target === target ? { source, target, columnPairs: saved } : pair));
      setStaged(previous => [...previous.filter(item => item.source !== source), value]);
      forgetResult('table', source, comparison);
      setNotice(text.staged); setReview(undefined); clearPreview();
    }, staged.find(item => item.source === review.source.table));
  }
  const close = () => { if (!active.current) onClose(); };
  return <Modal title={text.title} wide onClose={close} subdialog={renames.dialog ?? recovery.dialog ?? browser.dialog ?? recheck.dialog}>
    <div className="modal-content" aria-busy={busy}>
      <p>{text.scope}</p>
      <div className="form-grid">
        <CompareEndpoint label={text.source} connections={connections} disabled={busy} value={source} dialect="postgres" showTable={false}
          change={value => changeScope('source', value)}/>
        <CompareEndpoint label={text.target} connections={connections} disabled={busy} value={target} dialect="postgres" showTable={false}
          change={value => changeScope('target', value)}/>
      </div>
      <button type="button" disabled={busy || !hasScopes} onClick={() => void load()}>{text.load}</button>
      <button type="button" disabled={busy || !catalogue || unknown} onClick={() => void swap()}>{text.swap}</button>
      {recovery.button}
      <button type="button" disabled={busy || !hasScopes || unknown} onClick={() => { clearPreview(); setViewEditor({}); }}>{text.addView}</button>
      <CompareNamedProfiles scope={profileScope} options={(catalogue || viewPairs.length) && !unknown ? profileOptions.data : undefined} disabled={busy} limits={dataCompareProfileLimits}
        text={profileText} list={listProfiles} mutate={mutateProfiles} onApply={applyProfile}/>
      {catalogue && <>
        <p>{text.directories(left.length, right.length)} · {text.pairCount(pairs.length, batchPairLimit)}</p>
        <Field label={text.filter}><input disabled={busy} value={filter} onChange={event => { setFilter(event.target.value); setDraft(emptyPair); }}/></Field>
        <details>
          <summary>{text.schemaScope}</summary>
          <fieldset disabled={busy || unknown}>
            <div className="form-grid">
              <Field label={text.sourceSchema}><select aria-label={text.sourceSchema} value={schemaDraft.source}
                onChange={event => setSchemaDraft({ ...schemaDraft, source: event.target.value })}>
                <option value="">—</option>
                {[...new Set([...sourceSchemas, ...(schemas ? [schemas.source] : [])])].map(name => <option key={name}>{name}</option>)}
              </select></Field>
              <Field label={text.targetSchema}><input aria-label={text.targetSchema} list={schemaOptionsId} value={schemaDraft.target}
                onChange={event => setSchemaDraft({ ...schemaDraft, target: event.target.value })}/></Field>
              <datalist id={schemaOptionsId}>{targetSchemas.map(name => <option key={name} value={name}/>)}</datalist>
            </div>
            <div className="inline-field">
              <button type="button" disabled={!schemaDraft.source || !schemaDraft.target}
                onClick={() => void changeSchemaScope(schemaDraft)}>{text.applySchemaScope}</button>
              {schemas && <button type="button" onClick={() => void changeSchemaScope()}>{text.resetSchemaScope}</button>}
            </div>
          </fieldset>
        </details>
        {schemas && <p>{text.currentSchemaScope(schemas.source, schemas.target)}</p>}
        {directoryRows && <PostgresStructureCatalogueDifferences key={JSON.stringify([scope(source), scope(target), schemas])} rows={directoryRows}
          filter={needle} disabled={busy || unknown} capacity={{ tables: batchPairLimit - projectedPairs.length,
            creations: postgresStructureBatchCreateLimit - createTables.length, views: postgresViewBatchLimits.views - viewPairs.length }}
          selection={directorySelection} changeSelection={setDirectorySelection} includeDependencies={(selected, candidates) => void includeDependencies(selected, candidates)}
          configure={tables => configureCreation(tables, true)} add={addCatalogueObjects}/>}
        <UnpairedTables names={onlySource} label={text.sourceOnly(onlySource.length)} disabled={busy || unknown}
          createBatch={missingSource.size > 1 ? () => configureCreation([...missingSource].map(([source, target]) => ({ source, target })), false) : undefined}
          create={source => configureCreation([{ source, target: missingSource.get(source) }], false)}/>
        <UnpairedTables names={onlyTarget} label={text.targetOnly(onlyTarget.length)}/>
        <fieldset disabled={busy} className="schema-compare-pair-form">
          <div className="form-grid">
            <Field label={text.sourceTable}><select aria-label={text.sourceTable} value={draft.source} onChange={event => setDraft({ ...draft, source: event.target.value })}>
              <option value="">—</option>{sources.map(name => <option key={name}>{name}</option>)}
            </select></Field>
            <Field label={text.targetTable}><select aria-label={text.targetTable} value={draft.target} onChange={event => setDraft({ ...draft, target: event.target.value })}>
              <option value="">—</option>{targets.map(name => <option key={name}>{name}</option>)}
            </select></Field>
          </div>
          <button type="button" disabled={!canAdd} onClick={() => append([draft])}>{text.add}</button>
          <TablePairPicker catalogue={catalogue} sources={sources} targets={targets} postgres schemas={schemas}
            allSources={left} allTargets={right}
            sameScope={sameScope} disabled={busy || unknown} capacity={batchPairLimit - pairs.length - createTables.length}
            quick={{ label: text.pairSame, pairs: () => suggestComparePairs(availableSource, availableTarget, true, sameScope)
              .filter(pair => matches(pair.source) && matches(pair.target)) }} append={append}/>
        </fieldset>
      </>}
      {!!pairs.length && <div className="schema-compare-results"><table>
        <thead><tr><th>{text.sourceTable}</th><th>{text.targetTable}</th><th>{text.summary}</th><th>{postgresStructureCompareZh.operation}</th></tr></thead>
        <tbody>{pairs.map(pair => {
          const result = results.get(resultKey('table', pair.source));
          return <tr key={pair.source}><td>{pair.source}</td><td>{pair.target}</td>
            <td>{comparisonSummary(result)}{pair.columnPairs?.length ? ` · ${text.savedColumnPairs(pair.columnPairs.length)}` : ''}</td>
            <td><button disabled={!catalogue || busy || unknown} onClick={() => { clearPreview(); setReview(endpoints(pair)); }}>{text.inspect}</button>{' '}
              {pair.columnPairs?.length ? <><button disabled={busy || unknown} onClick={() => {
                forgetColumnPairs(new Set([pair.source]));
                if (staged.some(plan => plan.source === pair.source && plan.columnPairs?.length)) removeStage(pair.source);
              }}>{text.clearColumnPairs(pair.source)}</button>{' '}</> : null}
              <button disabled={busy} onClick={() => remove(pair)}>{text.remove}</button></td></tr>;
        })}</tbody>
      </table></div>}
      {renames.button}
      {!busy && !!results.size && <StructureCompareReportExport batch browse={browser.browse} disabled={!canCompare} capture={captureBatch}/>}
      {!!results.size && <fieldset>
        <legend>{text.compareDetails}</legend>
        <p>{text.compareDetailsHint}</p>
        <div className="inline-field">
          <Field label={text.differenceSearch}><input aria-label={text.differenceSearch} value={differenceSearch} disabled={busy}
            onChange={event => setDifferenceSearch(event.target.value)}/></Field>
          <Field label={searchText.name}><input type="search" aria-label={searchText.name} value={differenceName} disabled={busy}
            onChange={event => setDifferenceName(event.target.value)}/></Field>
          <Field label={text.differenceCategory}><select aria-label={text.differenceCategory} value={bulkCategory} disabled={busy || unknown}
            onChange={event => setBulkCategory(event.target.value as BulkCategory)}>
            <option value="all">{text.allDifferences}</option>
            {Object.entries(postgresStructureCompareZh.categories).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            <option value="view">{text.viewDifferences}</option>
          </select></Field>
          <label><input type="checkbox" checked={includeTargetOnly} disabled={busy || unknown}
            onChange={event => setIncludeTargetOnly(event.target.checked)}/>{text.includeTargetOnly}</label>
          <button type="button" disabled={busy || unknown || !bulkCanSelect} onClick={() => chooseFilteredDifferences(true)}>{text.selectFilteredDifferences}</button>
          <button type="button" disabled={busy || unknown || !bulkSelectedCount} onClick={() => chooseFilteredDifferences(false)}>{text.clearFilteredDifferences}</button>
          {!!unstagedColumnPairs.length && <button type="button" disabled={busy || unknown}
            onClick={stageSavedColumnPairs}>{text.stageSavedColumnPairs}</button>}
        </div>
        <p aria-live="polite">{nameNeedle && searchText.matches(bulkObjects.reduce((count, item) => count + item.choices.length, 0))}
          {text.selectedFilteredDifferences(bulkSelectedCount)}</p>
        {!filteredCompared.length && <p>{text.noMatches}</p>}
        {filteredCompared.map(item => {
          const { kind, pair } = item, key = resultKey(kind, pair.source);
          const result = results.get(key);
          const label = `${text.objectKind[kind]} · ${pair.source} → ${pair.target} · ${comparisonSummary(result)}`;
          if (!result || 'error' in result || !result.report.differences.length) return <p key={key}>{label}</p>;
          const disabled = busy || unknown;
          if (result.kind === 'table') {
            const selected = staged.find(plan => plan.source === pair.source && plan.comparison === result.report.stamp);
            if (selected?.columnPairs?.length) return <p key={key}>{label} · {postgresStructureCompareZh.renameColumns}</p>;
            return <ComparedObjectDetails key={key} label={label}>
              <PostgresTableStructureDifferences key={result.report.stamp} differences={nameNeedle ? result.report.differences.filter(matchesTableDifference) : result.report.differences}
                selected={selected?.selected ?? []}
                partitionPolicyScope={result.report.partitionPolicyScope}
                disabled={disabled || !selected && workCount >= batchPairLimit} pick={(id, checked) => pickTableDifference(pair, result.report, id, checked)}
                partitionCopies={{ selected: selected?.copyPartitions ?? [], pick: (id, checked) => pickPartitionCopy(pair.source, result.report, id, checked) }}/>
            </ComparedObjectDetails>;
          }
          if (item.kind !== 'view') return null;
          const selected = stagedViews.find(plan => plan.source === pair.source && plan.comparison === result.report.stamp);
          return <ComparedObjectDetails key={key} label={label}>
            <PostgresViewStructureDifferences report={nameNeedle ? { ...result.report,
              differences: result.report.differences.filter(row => matchesViewDifference(item.pair, row.action)) } : result.report} selected={selected?.selected ?? []}
              disabled={disabled || !selected && workCount >= batchPairLimit} pick={(action, checked) => pickViewDifference(item.pair, result.report, action, checked)}/>
          </ComparedObjectDetails>;
        })}
      </fieldset>}
      {!!pendingViews.length && <fieldset><legend>{text.pendingViews}</legend>
        <ul>{pendingViews.map(pair => <li key={pair.source}>{pair.source} → {pair.target} · {pair.create ? text.plannedView : text.alterView}{' '}
          <button disabled={busy || unknown} onClick={() => { clearPreview(); setViewEditor({ pair }); }}>{text.reviewView}</button>{' '}
          <button disabled={busy} onClick={() => removeView(pair)}>{text.remove}</button></li>)}</ul>
      </fieldset>}
      {workCount > 0 && <fieldset>
        <legend>{text.batchTitle}</legend>
        <ul>{staged.map(table => <li key={table.source}>{table.target} · {text.stagedCount(table.selected.length)}
          {table.columnPairs?.map(pair => <span key={pair.source}> · {pair.target} → {pair.source}</span>)}
          {table.copyPartitions?.length ? ' · ' + text.plannedPartitionCopies(table.copyPartitions.length) : ''}{' '}
          <button disabled={busy} onClick={() => removeStage(table.source)}>{text.removePlan}</button></li>)}
          {createTables.map(table => <li key={table.source}>{table.source} → {table.target} · {table.withData
            ? table.sourceFilter ? text.plannedFilteredData : text.plannedData : text.plannedCreation}{' '}
            <button disabled={busy} onClick={() => removeCreation(table.source)}>{text.removePlan}</button></li>)}
          {viewPairs.filter(pair => stagedViews.some(item => item.source === pair.source)).map(pair => <li key={pair.source}>
            {pair.source} → {pair.target} · {pair.create ? text.plannedView : text.alterView}{' '}
            <button disabled={busy || unknown} onClick={() => {
              clearPreview(); setViewEditor({ pair, staged: stagedViews.find(item => item.source === pair.source) });
            }}>{text.reviewView}</button>{' '}
            <button disabled={busy} onClick={() => removeView(pair)}>{text.removePlan}</button></li>)}
        </ul>
        {workCount < minimum && <p>{text.batchMinimum}</p>}
        {workCount > batchPairLimit && <p>{text.objectLimit(batchPairLimit)}</p>}
        <button disabled={busy || unknown || !batchReady} onClick={() => void sync(false)}>{text.batchPlan}</button>
      </fieldset>}
      {preview && <fieldset>
        <legend>{text.batchSql}</legend>
        <p>{connections.find(item => item.id === target.connectionId)?.name ?? target.connectionId} / <strong>{preview.confirmation}</strong></p>
        <p>{text.batchRisk}</p>
        {preview.createTables?.map(table => <p key={table.source}>{table.target} · {table.rows === undefined ? text.plannedCreation : text.copyRows(table.rows)}</p>)}
        {preview.partitionCopies?.map(table => <p key={table.source}>{table.source} → {table.target} · {text.copyRows(table.rows)}</p>)}
        {preview.views?.map(view => <div key={view.source}>
          <p>{view.target} · {view.create ? text.plannedView : text.alterView}</p>
          {view.mappedRelations.length > 0 && <ul aria-label={text.viewDependencies}>
            {view.mappedRelations.map(pair => <li key={pair.source}>{pair.source} → {pair.target}</li>)}
          </ul>}
        </div>)}
        {preview.tables.map(table => <div key={table.target}>
          {!!table.checkedColumns.length && <p>{table.target} · {postgresStructureCompareZh.checkedColumns} · {table.checkedColumns.join('、')}</p>}
          {table.generationEdits.map(edit => <p key={edit.name}>{table.target}.{edit.name} · {postgresStructureCompareZh.generationEffects[edit.effect]}</p>)}
          {table.columnDrops.map(drop => <p key={drop.name}>{table.target}.{drop.name} · {postgresStructureCompareZh.dropStoredValues}
            {drop.implicit.length ? ' · ' + drop.implicit.join('、') : ''}</p>)}
        </div>)}
        <pre className="pg-create-sql">{preview.statements.map(item => item.sql).join(';\n\n') + ';'}</pre>
        {preview.partitionCopies?.length || preview.createTables?.some(table => table.rows !== undefined) ? <p>{text.dataPreviewScope}</p>
          : <StructureScriptExport key={preview.token} disabled={busy || unknown}
            save={() => invoke('postgres.structureCompare.exportSql', { token: preview.token })}/>}
        <Field label={text.batchConfirm}><input aria-label={text.batchConfirm} value={confirmation} disabled={busy}
          onChange={event => setConfirmation(event.target.value)}/></Field>
        <button className="primary" disabled={busy || unknown || confirmation !== preview.confirmation} onClick={() => void sync(true)}>{text.batchApply}</button>
      </fieldset>}
      <p role="status">{stopping ? text.stopping : running === 'compare' ? text.progress(results.size, comparedPairs.length)
        : running === 'catalogue' ? text.loading : running === 'dependencies' ? text.checkingDependencies
          : running === 'preview' ? text.planning : running === 'apply' ? text.batchLoading : notice}</p>
      <ErrorBox message={error}/>
    </div>
    <footer className="modal-footer">
      {!initialPairs && currentDataCheck && <button type="button" disabled={busy || !!preview}
        onClick={() => { if (!active.current) setCheckingData(true); }}>{dataText.openFromStructure}</button>}
      <button disabled={busy} onClick={close}>{initialPairs ? <StructureBackLabel/> : postgresStructureCompareZh.close}</button>
      <button disabled={busy} onClick={() => onSingle(sides)}>{text.single}</button>
      {busy && running !== 'catalogue' && running !== 'dependencies' && <button disabled={stopping} onClick={stop}>{running === 'compare' ? text.stop : postgresStructureCompareZh.cancel}</button>}
      <button className="primary" disabled={busy || !canCompare} onClick={() => void compare()}>{text.run}</button>
      {recheck.controls(busy || !canCompare, () => void compare(true))}
    </footer>
  </Modal>;
}
