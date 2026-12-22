import { useEffect, useRef, useState } from 'react';
import { crossEngineTransferProfileConfigurationSchema, type CrossEngineTransferProfileConfiguration } from '../../shared/crossEngineTransferProfiles';
import { crossEngineCompareReportZh as reportText, type CrossEngineCompareReportInput } from '../../shared/crossEngineCompareReport';
import { crossEngineStructureReportZh as structureReportText } from '../../shared/crossEngineStructureReport';
import { crossEngineStructureReviewOnly, type CrossEngineStructureBatchResult, type CrossEngineStructureComparison,
  type CrossEngineStructurePlan } from '../../shared/crossEngineStructureCompare';
import { sameCompareScope } from '../../shared/dataCompareBatch';
import { dataCompareProfileLimits } from '../../shared/dataCompareProfiles';
import { dataSyncSqlReviewZh } from '../../shared/dataSyncSqlReview';
import { dataTransferProfileLimits, type DataTransferProfileSummary } from '../../shared/dataTransferProfiles';
import type { FileImportConflictCounts } from '../../shared/fileImportConflict';
import { mysqlDataTransferLimits as limits } from '../../shared/mysqlDataTransfer';
import { mysqlBackupTableName } from '../../shared/mysqlDatabaseBackup';
import { postgresNewIdentifier } from '../../shared/postgresCreateTable';
import { postgresIdentifier, postgresRelationName } from '../../shared/postgresSql';
import { isPostgresTableFiltered, type PostgresAdvancedTableFilter } from '../../shared/postgresTable';
import { postgresTableTransferZh as replacementText } from '../../shared/postgresTableTransfer';
import { canReverseCrossEngineCompareBatch, crossEngineStructureApplySchema, crossEngineStructureBatchApplySchema, crossEngineStructureCompareSchema, crossEngineSyncLimit, crossEngineSyncRowId, crossEngineTransferCompareSchema, crossTransferCanCompare,
  crossEngineStructureRequestFromDataComparison, crossEngineStructureReverseScope, crossEngineTransferConfigurationSchema,
  crossTransferCreatesTable, crossTransferReadsRows, crossTransferUsesKey,
  reverseCrossEngineCompareRequest, reverseCrossEngineStructureRequest,
  crossEngineDataCompareMenu, crossEngineDataCompareProfileConfigurationSchema, crossEngineStructureMenu, crossEngineStructureProfileConfigurationSchema,
  mysqlPostgresTransferTitle, postgresMysqlTransferTitle, type CrossEngineDataCompareProfileConfiguration,
  type CrossEngineStructureProfileConfiguration, type CrossEngineCompareBatchSelectionInput, type CrossEngineCompareFillResult,
  type CrossEngineCompareSearch, type CrossEngineSyncRow,
  type CrossEngineStructureCompareInput, type CrossEngineStructureConfirmation, type CrossEngineStructureTableSelection,
  type CrossEngineTransferCompareInput, type CrossEngineTransferCompareResult, type CrossEngineTransferReview,
  type MysqlPostgresTransferMode, type PostgresMysqlTransferPreview,
  type PostgresMysqlTransferResult } from '../../shared/postgresMysqlTransfer';
import type { PostgresStructureResult } from '../../shared/postgresStructure';
import { structureScriptExportZh as scriptText } from '../../shared/structureScriptExport';
import { structureSyncReceiptZh as receiptText } from '../../shared/structureSyncReceipt';
import { appliedCrossEngineStructureFields, crossEngineDataComparisonAfterStructureSync, crossEngineStructureComparisonAfterSync,
  retainCrossEngineStructureSelection, type CrossEngineStructureDataFollowUp } from '../crossEngineStructureSelection';
import { readCrossEngineParents } from '../crossEngineTransferDependencies';
import { suggestCrossEngineMixedPairs, suggestCrossEnginePairs, type CrossEngineTablePair } from '../crossEngineTransferPairs';
import { errorMessage, invoke, uid } from '../lib';
import { dataCompareResultZh as reviewText } from '../locales/dataCompareResult.zh-CN';
import { dataCompareBatchZh } from '../locales/dataCompareBatch.zh-CN';
import { crossEngineStructureProfilesZh as structureProfileText, crossEngineStructureZh as structureText } from '../locales/crossEngineStructure.zh-CN';
import { crossEngineDataCompareProfilesZh as dataProfileText, crossEngineTransferProfilesZh as profileText,
  postgresMysqlTransferZh as text } from '../locales/postgresMysqlTransfer.zh-CN';
import type { NamedProfileChange } from './NamedProfiles';
import { CompareNamedProfiles } from './CompareNamedProfiles';
import { TransferNamedProfiles } from './TransferNamedProfiles';
import { PostgresTransferReplacementScope, type PostgresReplacementScope } from './PostgresTransferFilter';
import { CrossEngineFilterPanel } from './CrossEngineFilterPanel';
import { CrossEngineCompareBatchSelection, type CrossEngineBatchSelectionFeedback } from './CrossEngineCompareBatchSelection';
import { CrossEngineCompareDetails } from './CrossEngineCompareDetails';
import { CrossEngineSelectedDiffReview } from './CrossEngineSelectedDiffReview';
import { CrossEngineStructureResults } from './CrossEngineStructureResults';
import { StructureScriptExport } from './StructureScriptExport';
import { CompareEndpoint } from './ServerDataCompareDialog';
import { ErrorBox, Field, Modal } from './ui';
import '../schemaCompare.css';

const blank = { connectionId: '', database: '', table: '' };
type Endpoint = typeof blank;
type Connection = { id: string; name: string };
type Key = { name: string; columns: string[] };
type CompareKey = Key & { primary: boolean };
type Replacement = { scope: PostgresReplacementScope; filter: PostgresAdvancedTableFilter };
const emptyFilter: PostgresAdvancedTableFilter = { rules: [], mode: 'all' };
const emptyReplacement: Replacement = { scope: '', filter: emptyFilter };
type Pair = { source: string; target: string; fields: { source: string; target: string }[]; targets: { name: string; type: string }[]; targetColumns: string[];
  sourceFilter: PostgresAdvancedTableFilter; destination: MysqlPostgresTransferMode; keys: Key[]; selectedKey?: string; replacement: Replacement;
  compareKeys: CompareKey[]; compareKey?: string[]; compareTargetFilter?: PostgresAdvancedTableFilter; referenceWhenUsed?: true };
type PairSettings = Omit<Pair, 'targets' | 'targetColumns' | 'keys' | 'selectedKey' | 'compareKeys'> & { key?: Key };
const mappedKey = (pair: Pair, key: Key) => key.columns.every(name => pair.fields.some(field => field.target === name));
function hasEmptyReplacementFilter(pair: Pair) {
  return pair.destination === 'replace' && pair.replacement.scope === 'filtered' &&
    !isPostgresTableFiltered(pair.replacement.filter);
}
function structurePair(pair: Pair) {
  const fields = pair.fields.filter(field => field.target);
  return { source: pair.source, target: pair.target, fields: fields.length ? fields : undefined,
    ...(crossTransferCreatesTable(pair.destination) ? { create: true as const } : {}) };
}
/** 核对请求和数据方案沿用同一组实际字段、筛选与核对键。 */
function comparePair(pair: Pair) {
  const targetFilter = pair.destination === 'replace'
    ? (pair.replacement.scope === 'filtered' ? pair.replacement.filter : undefined)
    : isPostgresTableFiltered(pair.compareTargetFilter) ? pair.compareTargetFilter : undefined;
  return { source: pair.source, target: pair.target, fields: pair.fields.filter(field => field.target),
    ...(pair.compareKey?.length ? { compareKey: pair.compareKey } : {}),
    ...(isPostgresTableFiltered(pair.sourceFilter) ? { filter: pair.sourceFilter } : {}),
    ...(targetFilter ? { targetFilter } : {}),
  };
}
function verifiedCreatedTables(result?: PostgresMysqlTransferResult) {
  if (result?.status === 'incomplete') return new Set(result.created);
  return new Set(result?.status === 'committed' ? result.tables.filter(table => table.created).map(table => table.target) : []);
}
type Route = { source: Endpoint; target: Endpoint };
const scope = ({ connectionId, database }: Endpoint) => ({ connectionId, database });
type TransferRoute = { source: ReturnType<typeof scope>; target: ReturnType<typeof scope>; direction?: 'mysql-to-postgres' };
type StructureRoute = { derived: boolean; dataFollowUp?: CrossEngineStructureDataFollowUp };
type StructureRun = StructureRoute & { request: CrossEngineStructureCompareInput; result: CrossEngineStructureComparison;
  selected: ReadonlyMap<string, string[]>; refreshRequired?: true };
type StructureFollowUp = ReturnType<typeof crossEngineStructureComparisonAfterSync> & StructureRoute;
type TransferFollowUp = { kind: 'transfer' | 'sync'; request: CrossEngineTransferCompareInput };
const modeText: Record<MysqlPostgresTransferMode, string> = { append: text.append, create: text.create, 'create-structure': text.createStructure, reference: text.reference,
  merge: text.merge, 'update-existing': text.update, 'skip-existing': text.insertMissing, replace: text.replace };
const existingWriteModes = ['append', 'merge', 'update-existing', 'skip-existing', 'replace'] as const;
const reuseWriteModes = ['append', 'merge', 'update-existing', 'skip-existing'] as const;
type ProfileReuse = { selected: DataTransferProfileSummary; target: ReturnType<typeof scope>;
  existing: { name: string; writesRows: boolean }[]; mode: typeof reuseWriteModes[number] | '' };
const newTableWriteModes = ['create', 'create-structure'] as const;
const existingPairModes = [...existingWriteModes, 'reference'] as const;
function allowedPairModes(pair: Pair): readonly MysqlPostgresTransferMode[] {
  return crossTransferCreatesTable(pair.destination) ? newTableWriteModes : existingPairModes;
}
const suggestionModes = { current: text.suggestCurrentMode, 'create-structure': text.suggestMixedStructure, create: text.suggestMixedData } as const;
type SuggestedPair = CrossEngineTablePair & { destination: MysqlPostgresTransferMode };
type Suggestions = { pairs?: SuggestedPair[]; mode: keyof typeof suggestionModes; schema: string; schemas: string[]; allSchemas: boolean };
const suggestionPageSize = 20;
const listProfiles = () => invoke('crossEngineTransferProfiles.list', {});
const structureProfileScope = { family: 'cross-engine', area: 'structure' } as const;
const dataProfileScope = { family: 'cross-engine', area: 'data' } as const;
const listStructureProfiles = () => invoke('dataCompareProfiles.list', structureProfileScope);
const listDataProfiles = () => invoke('dataCompareProfiles.list', dataProfileScope);

function mutateCompareProfiles(scope: typeof structureProfileScope | typeof dataProfileScope,
  input: NamedProfileChange<CrossEngineStructureProfileConfiguration | CrossEngineDataCompareProfileConfiguration>) {
  if (input.kind === 'delete') return invoke('dataCompareProfiles.mutate', { ...scope, ...input });
  const { profile: { name, options: configuration }, ...change } = input;
  return invoke('dataCompareProfiles.mutate', { ...scope, ...change, profile: { name, configuration } });
}
function mutateProfiles(input: NamedProfileChange<CrossEngineTransferProfileConfiguration>) {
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
async function readPairCatalogue(reverse: boolean, source: Endpoint, target: Endpoint, destination: MysqlPostgresTransferMode, taskId: string,
  purpose: 'transfer' | 'structure' | 'data') {
  const creating = crossTransferCreatesTable(destination);
  // 比较可读取目标生成值，直接传输只映射可写字段。
  const includeGenerated = purpose !== 'transfer' || destination === 'reference';
  const network = reverse ? source : target, postgres = reverse ? target : source;
  const [networkResult, postgresResult] = await Promise.allSettled([
    creating && !reverse ? Promise.resolve(undefined) : invoke('mysql.dataTransfer.fields', { ...network, taskId }),
    creating && reverse ? Promise.resolve(undefined) : reverse ? invoke('postgres.structure.read', {
      ...postgres, ...(purpose === 'structure' ? {} : { includeCompareKeys: true }),
    }) :
      invoke('postgres.compareData.catalogue', postgres),
  ]);
  if (networkResult.status === 'rejected') throw networkResult.reason;
  if (postgresResult.status === 'rejected') throw postgresResult.reason;
  const mysqlTable = networkResult.value, postgresTable = postgresResult.value;
  if (mysqlTable && (mysqlTable.objectKind !== 'table' || mysqlTable.engine.toUpperCase() !== 'INNODB' || !mysqlTable.columns.length) ||
    postgresTable && !Array.isArray(postgresTable) && !['r', 'p'].includes(postgresTable.kind)) throw Error(text.invalid);
  const fields = Array.isArray(postgresTable) ? postgresTable : mysqlTable?.columns.map(column => column.name) ?? [];
  const catalogue = reverse ? (postgresTable && !Array.isArray(postgresTable) ? postgresTable.columns.map(({ name, type, generation }) =>
    ({ name, type, generated: !!generation })) : []) : mysqlTable?.columns ?? [];
  const targets = catalogue.filter(column => includeGenerated || !column.generated).map(({ name, type }) => ({ name, type }));
  if (!fields.length || !creating && (!targets.length || targets.length > limits.columns) || creating && fields.length > limits.columns) throw Error(text.invalid);
  const targetColumns = catalogue.map(column => column.name);
  const generatedTargets = new Set(catalogue.filter(column => column.generated).map(column => column.name));
  const targetStructure = postgresTable && !Array.isArray(postgresTable) ? postgresTable : undefined;
  const keys = reverse ? targetStructure ? matchingKeys(targetStructure) : [] : mysqlTable?.transferMatchKeys ?? [];
  const primaryName = reverse ? targetStructure?.indexes.find(index => index.primary)?.name : 'PRIMARY';
  const compareKeys = (reverse ? targetStructure?.compareKeys ?? [] : keys).filter(key => key.columns.every(name => !generatedTargets.has(name)))
    .map(key => ({ ...key, primary: key.name === primaryName }));
  return { fields, targets, keys, compareKeys, targetColumns, generatedTargets };
}

/** 单张添加和同名批量添加使用同一份字段目录及默认同名映射。 */
async function readNewPair(reverse: boolean, source: Endpoint, target: Endpoint, destination: MysqlPostgresTransferMode, taskId: string,
  purpose: 'transfer' | 'structure' | 'data'): Promise<Pair> {
  const { fields, targets, keys, compareKeys, targetColumns } = await readPairCatalogue(reverse, source, target, destination, taskId, purpose);
  const names = new Set(targets.map(column => column.name)), creating = crossTransferCreatesTable(destination);
  return { source: source.table, target: target.table, targets, targetColumns, destination, sourceFilter: emptyFilter, keys, compareKeys, replacement: emptyReplacement,
    fields: fields.map(field => ({ source: field, target: creating || names.has(field) ? field : '' })) };
}

/** 恢复方案和换库共用目录校验。新出现的来源字段留空，已有映射继续按明确的原字段名绑定。 */
async function readConfiguredPair(reverse: boolean, route: Route, settings: PairSettings, taskId: string, purpose: 'transfer' | 'structure' | 'data',
  { omitGeneratedTargets = false } = {}): Promise<Pair> {
  const { key, ...pair } = settings;
  const { fields, targets, keys, compareKeys, targetColumns, generatedTargets } = await readPairCatalogue(reverse, { ...route.source, table: pair.source },
    { ...route.target, table: pair.target }, pair.destination, taskId, purpose);
  const mapped = new Map(pair.fields.filter(field => field.target).map(field => [field.source, field.target]));
  const available = new Set(fields);
  const sourceFilters = crossTransferReadsRows(pair.destination) || pair.referenceWhenUsed ? pair.sourceFilter.rules : [];
  for (const name of [...mapped.keys(), ...sourceFilters.map(rule => rule.column)])
    if (!available.has(name)) throw Error(profileText.sourceFieldMissing(pair.source, name));
  const selectedKey = key && keys.find(item => item.name === key.name && item.columns.length === key.columns.length &&
    item.columns.every((name, index) => name === key.columns[index]));
  if (!crossTransferCreatesTable(pair.destination)) {
    const writable = new Set(targets.map(column => column.name));
    for (const [source, name] of mapped) {
      if (writable.has(name)) continue;
      if (omitGeneratedTargets && generatedTargets.has(name)) mapped.delete(source);
      else throw Error(profileText.targetFieldMissing(pair.target, name));
    }
    const targetFilters = pair.destination === 'replace' ? (pair.replacement.scope === 'filtered' ? pair.replacement.filter.rules : []) :
      crossTransferCanCompare(pair.destination, pair.referenceWhenUsed) ? pair.compareTargetFilter?.rules ?? [] : [];
    for (const { column } of targetFilters)
      if (!targetColumns.includes(column)) throw Error(profileText.targetFilterFieldMissing(pair.target, column));
    if (crossTransferUsesKey(pair.destination) && key && !selectedKey) throw Error(profileText.keyChanged(pair.target, key.name));
  }
  return { ...pair, targets, targetColumns, keys, compareKeys, selectedKey: selectedKey?.name,
    fields: fields.map(source => ({ source, target: mapped.get(source) ?? '' })) };
}

export function PostgresMysqlTransferDialog({ postgres, mysql, purpose = 'transfer', receiptReview, initialPair, onClose, onCommitted, onBusy, onContinueToTransfer }: {
  postgres: readonly Connection[]; mysql: readonly Connection[]; purpose?: 'transfer' | 'structure' | 'data';
  receiptReview?: CrossEngineTransferReview;
  initialPair?: Route & { reverse: boolean };
  onClose(): void; onCommitted?(id: string): void; onBusy?(busy: boolean): void; onContinueToTransfer?(): void;
}) {
  const history = !!receiptReview;
  const structureOnly = !history && purpose === 'structure';
  const dataOnly = history || purpose === 'data';
  const transferOnly = !history && purpose === 'transfer';
  const [source, setSource] = useState<Endpoint>(receiptReview ? { ...receiptReview.source, table: '' } : initialPair?.source ?? blank);
  const [target, setTarget] = useState<Endpoint>(receiptReview ? { ...receiptReview.target, table: '' } : initialPair?.target ?? blank);
  const [reverse, setReverse] = useState(receiptReview ? 'direction' in receiptReview : !!initialPair?.reverse);
  const [destination, setDestination] = useState<MysqlPostgresTransferMode>('append');
  const [schemas, setSchemas] = useState<string[]>([]), [schema, setSchema] = useState('');
  const [newName, setNewName] = useState<string>();
  const [pairs, setPairs] = useState<Pair[]>([]);
  const [receiptCatalogueErrors, setReceiptCatalogueErrors] = useState<{ target: string; message: string }[]>([]);
  const [excludedCompareTargets, setExcludedCompareTargets] = useState<ReadonlySet<string>>(new Set());
  const [batchWriteMode, setBatchWriteMode] = useState<MysqlPostgresTransferMode>();
  const [routeDraft, setRouteDraft] = useState<Route>();
  const [profileReuse, setProfileReuse] = useState<ProfileReuse>();
  const [pairNotice, setPairNotice] = useState('');
  const [suggestions, setSuggestions] = useState<Suggestions>();
  const [suggestionFilter, setSuggestionFilter] = useState(''), [suggestionPage, setSuggestionPage] = useState(0);
  const [checkedSuggestions, setCheckedSuggestions] = useState<ReadonlySet<string>>(new Set());
  const [preview, setPreview] = useState<PostgresMysqlTransferPreview>();
  const [syncRoute, setSyncRoute] = useState<TransferRoute>();
  const [selectedChanges, setSelectedChanges] = useState<ReadonlyMap<string, CrossEngineSyncRow>>(new Map());
  const [reviewingSelection, setReviewingSelection] = useState(false);
  const [fillResult, setFillResult] = useState<CrossEngineCompareFillResult & Pick<CrossEngineSyncRow, 'side' | 'tableIndex'> &
    CrossEngineCompareSearch & { onlyChangedField?: true }>();
  const [batchSelectionFeedback, setBatchSelectionFeedback] = useState<CrossEngineBatchSelectionFeedback>();
  const [comparisonRun, setComparisonRun] = useState<{ request: CrossEngineTransferCompareInput; result: CrossEngineTransferCompareResult }>();
  const [structureRun, setStructureRun] = useState<StructureRun>();
  const structureResult = useRef<HTMLDivElement>(null);
  const focusStructureTask = useRef<string | undefined>(undefined);
  const structureTaskId = structureRun?.request.taskId;
  useEffect(() => {
    if (structureTaskId && structureTaskId === focusStructureTask.current) {
      focusStructureTask.current = undefined;
      structureResult.current?.focus();
    }
  }, [structureTaskId]);
  const [structureStatus, setStructureStatus] = useState('');
  const [structureApplied, setStructureApplied] = useState<{ message: string; followUp: StructureFollowUp }>();
  const [structureBatch, setStructureBatch] = useState<{ result: CrossEngineStructureBatchResult; targets: string[]; followUp: StructureFollowUp }>();
  const [reverseScope, setReverseScope] = useState('');
  const [reportStatus, setReportStatus] = useState('');
  const [comparisonTable, setComparisonTable] = useState<number>();
  const [confirmation, setConfirmation] = useState('');
  const [receipt, setReceipt] = useState<{ result: PostgresMysqlTransferResult; followUp?: TransferFollowUp }>();
  const result = receipt?.result;
  const [error, setError] = useState(''), [busy, setBusy] = useState(false), [task, setTask] = useState<string>();
  const active = useRef(false), alive = useRef(true), lease = useRef<string | undefined>(undefined);
  const comparisonLease = useRef<string | undefined>(undefined);
  const readingPairs = useRef<{ cancelled: boolean; taskId: string } | undefined>(undefined);
  function release() {
    const previewId = lease.current;
    lease.current = undefined;
    if (previewId) void invoke('mysql.dataTransfer.crossRelease', { previewId }).catch(() => undefined);
  }
  function releaseComparison() {
    const snapshotId = comparisonLease.current;
    comparisonLease.current = undefined;
    if (snapshotId) void invoke('mysql.dataTransfer.crossCompareRelease', { snapshotId }).catch(() => undefined);
  }
  function clearComparison() {
    releaseComparison(); resetComparisonView();
  }
  function resetComparisonView() {
    setComparisonRun(undefined); setComparisonTable(undefined); setSelectedChanges(new Map()); setFillResult(undefined); setReportStatus('');
    setReviewingSelection(false); setBatchSelectionFeedback(undefined);
  }
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; release(); releaseComparison(); };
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

  function invalidate() {
    release(); setPreview(undefined); setSyncRoute(undefined); clearComparison(); setStructureRun(undefined);
    setConfirmation(''); setReceipt(undefined); setError(''); setPairNotice(''); setStructureStatus('');
    setStructureApplied(undefined); setStructureBatch(undefined);
  }
  async function run(action: () => Promise<void | false>, taskId?: string) {
    if (active.current) return false;
    active.current = true;
    setBusy(true); setTask(taskId); setError(''); onBusy?.(true);
    try { return await action() !== false && alive.current; }
    finally {
      active.current = false;
      if (alive.current) { setTask(undefined); setBusy(false); onBusy?.(false); }
    }
  }
  function startTransferTask(action: () => Promise<void>, taskId: string) {
    void run(action, taskId).catch(reason => { if (alive.current) setError(errorMessage(reason)); });
  }
  /** 取消目录读取时保留原配对和预览。提交表单之前必须完成全部目录核对。 */
  function runPairRead(action: (nextTaskId: () => string, current: () => boolean) => Promise<void | false>) {
    const taskId = uid(), ticket = { cancelled: false, taskId };
    const current = () => alive.current && readingPairs.current === ticket && !ticket.cancelled;
    // 已完成的 PostgreSQL 目录任务会保留编号。每次原生读取分配独立编号，取消跟随当前读取。
    const nextTaskId = () => {
      ticket.taskId = uid(); setTask(ticket.taskId); return ticket.taskId;
    };
    return run(async () => {
      readingPairs.current = ticket;
      try { return await action(nextTaskId, current); }
      catch (reason) { if (!current()) return false; throw reason; }
      finally { readingPairs.current = undefined; }
    }, taskId);
  }

  /** 回执只确认表对。每一对重读当前字段，目录失效时保留错误及其他可核对的表。 */
  function loadReceiptPairs(review: CrossEngineTransferReview) {
    void runPairRead(async (nextTaskId, current) => {
      const loaded = new Map(pairs.map(pair => [pair.target, pair]));
      const failures: { target: string; message: string }[] = [];
      for (const pair of review.tables) {
        if (!current()) return false;
        if (loaded.has(pair.target)) continue;
        try {
          const next = await readNewPair('direction' in review, { ...review.source, table: pair.source },
            { ...review.target, table: pair.target }, 'append', nextTaskId(), 'data');
          loaded.set(pair.target, next);
        } catch (reason) {
          failures.push({ target: pair.target, message: `${dataCompareBatchZh.unreadableReceiptPair(pair.source, pair.target)} ${errorMessage(reason)}` });
        }
      }
      if (!current()) return false;
      invalidate(); setPairs(review.tables.flatMap(pair => loaded.get(pair.target) ?? [])); setReceiptCatalogueErrors(failures);
    }).catch(reason => { if (alive.current) setError(errorMessage(reason)); });
  }

  useEffect(() => {
    if (!receiptReview && !initialPair) return;
    let current = true;
    // 等待挂载完成后再占用目录读取任务，避免开发模式的重复挂载发出第二次读取。
    queueMicrotask(() => {
      if (!current) return;
      if (receiptReview) loadReceiptPairs(receiptReview);
      else addPair(); // 只读取所选表的字段。切换到传输时保留用户调整，不重复追加表对。
    });
    return () => { current = false; };
  }, [receiptReview, initialPair]);
  function resetSuggestions(next?: Suggestions, keepFilter = false) {
    setSuggestions(next); setSuggestionPage(0); setCheckedSuggestions(new Set());
    if (!keepFilter) setSuggestionFilter('');
  }
  function changeEndpoint(previous: Endpoint, next: Endpoint, change: (value: Endpoint) => void) {
    if (active.current) return;
    if (previous.connectionId !== next.connectionId || previous.database !== next.database) {
      invalidate(); setPairs([]); resetSuggestions(); setExcludedCompareTargets(new Set());
    }
    change(next);
  }
  function updatePair(targetName: string, change: Partial<Pair>) {
    if (active.current) return false;
    invalidate();
    setPairs(current => current.map(pair => {
      if (pair.target !== targetName) return pair;
      const updated = { ...pair, ...change };
      const fields = change.fields;
      // 键字段换绑时清空整组，防止复合键只剩部分字段后继续配对。
      if (fields && pair.compareKey?.some(target =>
        pair.fields.find(field => field.target === target)?.source !== fields.find(field => field.target === target)?.source))
        updated.compareKey = undefined;
      return updated;
    }));
    return true;
  }

  /** 转成写入表时重新核对引用配对的可写字段。配置和旧预览只在所有目标通过后一起更新。 */
  function changeWriteMode(entries: readonly Pair[], destination: MysqlPostgresTransferMode) {
    if (!transferOnly || active.current || routeDraft) return;
    const changed = entries.filter(pair => pair.destination !== destination);
    if (!changed.length || changed.some(pair => !allowedPairModes(pair).includes(destination))) return;
    void runPairRead(async (nextTaskId, current) => {
      const updated = new Map<Pair, Pair>();
      for (const pair of changed) {
        // 切换到替换时要求逐表重新确认范围，保留条件草稿供再次核对。
        const replacement = destination === 'replace' ? { ...pair.replacement, scope: '' as const } : pair.replacement;
        const draft = { ...pair, destination, replacement, referenceWhenUsed: undefined };
        if (pair.destination === 'reference' || destination === 'reference') {
          const key = pair.keys.find(item => item.name === pair.selectedKey);
          const checked = await readConfiguredPair(reverse, { source, target }, { ...draft, key }, nextTaskId(), 'transfer');
          if (!current()) return false;
          updated.set(pair, checked);
        } else updated.set(pair, draft);
      }
      invalidate();
      setPairs(previous => previous.map(pair => updated.get(pair) ?? pair));
      if (entries.length > 1) {
        setBatchWriteMode(undefined);
        setPairNotice(text.batchWriteModeChanged(changed.length, modeText[destination]));
      }
    }).catch(reason => { if (alive.current) setError(errorMessage(reason)); });
  }
  function addPair() {
    void runPairRead(async (nextTaskId, current) => {
      const next = await readNewPair(reverse, source, { ...target, table: selectedTarget }, destination, nextTaskId(), purpose);
      if (!current()) return false;
      invalidate();
      setPairs(items => [...items, next]);
    }).catch(reason => { if (alive.current) setError(errorMessage(reason)); });
  }

  /** 先读取 schema 列表。全库对象超出预算时，仍可换到单个 schema。 */
  function loadSuggestions(mode: Suggestions['mode'] = 'current', requestedSchema?: string) {
    void runPairRead(async (nextTaskId, current) => {
      const postgresScope = scope(reverse ? target : source), mysqlScope = scope(reverse ? source : target);
      const mixed = mode !== 'current';
      const needsCreate = reverse && (mixed || creating);
      const available = await invoke('postgres.structureCompare.schemas', { ...postgresScope, taskId: nextTaskId() });
      if (!current()) return false;
      const candidateSchemas = available.filter(item => !needsCreate || item.canCreate).map(item => item.name);
      const requested = requestedSchema ?? (needsCreate ? schema : '');
      const candidateSchema = candidateSchemas.includes(requested) ? requested :
        needsCreate ? (candidateSchemas.includes('public') ? 'public' : candidateSchemas[0] ?? '') : '';
      const next = { mode, schema: candidateSchema, schemas: candidateSchemas, allSchemas: !needsCreate };
      if (needsCreate && !candidateSchemas.length || mode === suggestions?.mode && requested && requested !== candidateSchema) {
        resetSuggestions(next, true);
        throw Error(needsCreate && !candidateSchemas.length ? text.suggestionSchemaUnavailable : text.suggestionSchemaChanged(requested));
      }
      setSuggestions(previous => previous ?? next);
      const pgCatalogue = reverse && creating && !mixed ? [] : await invoke('postgres.structureCompare.catalogue', {
        ...postgresScope, taskId: nextTaskId(), ...(candidateSchema ? { schema: candidateSchema } : {}),
      });
      if (!current()) return false;
      const mysqlCatalogue = await invoke('mysql.schemaCompare.catalogue', { ...mysqlScope, taskId: nextTaskId() });
      if (!current()) return false;
      const options = { reverse, schema: candidateSchema, current: pairs };
      const candidates: SuggestedPair[] = [];
      if (mixed) {
        const { existing, missing } = suggestCrossEngineMixedPairs(pgCatalogue, mysqlCatalogue, options);
        const existingMode = creating ? 'append' : destination;
        candidates.push(...existing.map(pair => ({ ...pair, destination: existingMode })),
          ...missing.map(pair => ({ ...pair, destination: mode })));
      } else candidates.push(...suggestCrossEnginePairs(pgCatalogue, mysqlCatalogue, { ...options, creating }).map(pair => ({ ...pair, destination })));
      // PostgreSQL 的索引和序列也会占用表名，按待补建的限定名再次核对。
      const newNames = candidates.filter(pair => crossTransferCreatesTable(pair.destination)).map(pair => pair.target);
      const occupied = reverse && newNames.length ? new Set((await invoke('postgres.structureCompare.catalogue', {
        ...postgresScope, taskId: nextTaskId(), occupiedNames: newNames,
      })).map(item => item.name)) : undefined;
      if (!current()) return false;
      resetSuggestions({ ...next, pairs: occupied ? candidates.filter(pair => !occupied.has(pair.target)) : candidates }, true);
    }).catch(reason => { if (alive.current) setError(errorMessage(reason)); });
  }

  function addSuggestedPairs() {
    if (!selectedSuggestions.length || selectedSuggestions.length + pairs.length > limits.tables) return;
    void runPairRead(async (nextTaskId, current) => {
      const names = selectedSuggestions.filter(pair => crossTransferCreatesTable(pair.destination)).map(pair => pair.target);
      if (!await checkNewTargets(reverse, { source, target }, names, nextTaskId, current, text.suggestionOccupied)) return false;
      const next: Pair[] = [];
      for (const pair of selectedSuggestions) {
        next.push(await readNewPair(reverse, { ...source, table: pair.source }, { ...target, table: pair.target }, pair.destination, nextTaskId(), purpose));
        if (!current()) return false;
      }
      invalidate(); setPairs(items => [...items, ...next]); resetSuggestions();
    }).catch(reason => { if (alive.current) setError(errorMessage(reason)); });
  }

  /** 目录、占名及所有父键字段都核对后才加入清单，取消或失败保留原配对。 */
  function includeParents() {
    void runPairRead(async (nextTaskId, current) => {
      const check = () => { if (!current()) throw Error(text.parentsCancelled); };
      const nextTask = () => { check(); return nextTaskId(); };
      setPairNotice('');
      const additions = await readCrossEngineParents({ reverse, source: scope(source), target: scope(target), current: pairs, check, nextTask });
      check();
      if (!additions.length) { setPairNotice(text.parentsSatisfied); return; }
      const next: Pair[] = [];
      for (const parent of additions) {
        const pair = await readNewPair(reverse, { ...source, table: parent.source }, { ...target, table: parent.target }, parent.destination, nextTask(), purpose);
        check();
        const mapped = new Set(pair.fields.filter(field => field.target).map(field => field.source));
        const missing = [...parent.requiredColumns].filter(name => !mapped.has(name));
        if (missing.length) throw Error(text.parentFieldsUnmapped(parent.source, missing));
        // 已有父表只需绑定外键键列，别把其它同名字段当成本批的引用依据。
        if (parent.destination === 'reference') pair.fields = pair.fields.map(field =>
          parent.requiredColumns.has(field.source) ? field : { ...field, target: '' });
        next.push(pair);
      }
      invalidate(); resetSuggestions(); setPairs(items => [...items, ...next]);
      const referenced = next.filter(pair => pair.destination === 'reference').length;
      setPairNotice(text.parentsAdded(next.length - referenced, referenced));
    }).catch(reason => { if (alive.current) setError(errorMessage(reason)); });
  }

  const transferDraft = {
    source: scope(source), target: scope(target), ...(reverse ? { direction: 'mysql-to-postgres' } : {}),
    tables: pairs.map(pair => ({ source: pair.source, target: pair.target, fields: pair.fields.filter(field => field.target),
      ...(pair.destination !== 'append' ? { mode: pair.destination } : {}),
      ...(pair.referenceWhenUsed ? { referenceWhenUsed: pair.referenceWhenUsed } : {}),
      ...(crossTransferUsesKey(pair.destination) && pair.selectedKey ? { key: pair.keys.find(key => key.name === pair.selectedKey) } : {}),
      ...(pair.destination === 'replace' && pair.replacement.scope === 'all' ? { replacement: { scope: 'all' } } : {}),
      ...(pair.destination === 'replace' && pair.replacement.scope === 'filtered' ? { replacement: { scope: 'filtered',
        filter: pair.replacement.filter } } : {}),
      ...(crossTransferReadsRows(pair.destination) && isPostgresTableFiltered(pair.sourceFilter) ? { filter: pair.sourceFilter } : {}) })),
  };
  const profileConfiguration = crossEngineTransferProfileConfigurationSchema.safeParse({
    ...transferDraft, tables: transferDraft.tables.map((table, index) => {
      const { destination, referenceWhenUsed, sourceFilter, compareKey, compareTargetFilter } = pairs[index];
      if (!crossTransferCanCompare(destination, referenceWhenUsed)) return table;
      return { ...table, ...(referenceWhenUsed && isPostgresTableFiltered(sourceFilter) ? { compareSourceFilter: sourceFilter } : {}),
        ...(compareKey?.length ? { compareKey } : {}),
        ...(destination !== 'replace' && isPostgresTableFiltered(compareTargetFilter) ? { compareTargetFilter } : {}) };
    }),
  });

  const structureProfileOptions = structureOnly ? crossEngineStructureProfileConfigurationSchema.safeParse({
    ...structureProfileScope, source: scope(source), target: scope(target), ...(reverse ? { direction: 'mysql-to-postgres' } : {}),
    tables: pairs.map(pair => ({
      ...structurePair(pair),
      ...(pair.destination === 'reference' ? { referenceOnly: true } : {}),
    })),
  }).data : undefined;

  /** 仅为仍缺失的 PostgreSQL 目标检查建表权限。 */
  async function checkCreateSchemas(route: Route, names: string[], nextTaskId: () => string, current: () => boolean) {
    if (!names.length) return true;
    const schemas = await invoke('postgres.structureCompare.schemas', { ...scope(route.target), taskId: nextTaskId() });
    if (!current()) return false;
    const allowed = new Set(schemas.filter(item => item.canCreate).map(item => item.name));
    for (const name of names) {
      const { schema } = postgresRelationName(name);
      if (!allowed.has(schema)) throw Error(profileText.schemaMissing(schema));
    }
    return true;
  }

  /** 占名查询返回实际名称，MySQL／MariaDB 比较时保留原有保守的大小写冲突规则。 */
  async function readTargetOccupants(reverse: boolean, route: Route, names: string[], nextTaskId: () => string) {
    if (!names.length) return [];
    if (reverse) {
      const occupied = await invoke('postgres.structureCompare.catalogue', { ...scope(route.target), taskId: nextTaskId(), occupiedNames: names });
      return occupied.map(({ name }) => name);
    }
    const catalogue = await invoke('mysql.schemaCompare.catalogue', { ...scope(route.target), taskId: nextTaskId(), occupiedNames: names });
    return catalogue.map(({ name }) => name);
  }

  /** 核对待补建表的位置，失败时保留原表单和比较结果。 */
  async function checkNewTargets(reverse: boolean, route: Route, names: string[], nextTaskId: () => string, current: () => boolean,
    nameConflict = text.routeTargetOccupied) {
    if (reverse && !await checkCreateSchemas(route, names, nextTaskId, current)) return false;
    const occupied = await readTargetOccupants(reverse, route, names, nextTaskId);
    if (!current()) return false;
    if (occupied.length) throw Error(nameConflict(occupied[0]));
    return true;
  }

  /** 新路由的所有表均核对后才释放旧预览。中途失败或取消时保留两端及完整清单。 */
  function rebindRoute() {
    if (!routeDraft || !canRebind || active.current) return;
    const route = routeDraft;
    void runPairRead(async (nextTaskId, current) => {
      const names = pairs.filter(pair => crossTransferCreatesTable(pair.destination)).map(pair => pair.target);
      if (!await checkNewTargets(reverse, route, names, nextTaskId, current)) return false;
      const next: Pair[] = [];
      for (const { selectedKey, keys, targets: _targets, targetColumns: _targetColumns, ...pair } of pairs) {
        const key = keys.find(item => item.name === selectedKey);
        next.push(await readConfiguredPair(reverse, route, { ...pair, key }, nextTaskId(), purpose));
        if (!current()) return false;
      }
      invalidate(); resetSuggestions(); setNewName(undefined);
      setSource(route.source); setTarget(route.target); setPairs(next);
      setRouteDraft(undefined); setPairNotice((transferOnly ? text.routeChanged : structureText.rebindReady)(next.length));
    }).catch(reason => { if (alive.current) setError(errorMessage(reason)); });
  }

  /** 载入方案先核对全部配对。已建目标须确认用途，确认后按原方案修订和实际目录重新核对。 */
  function applyProfile(selected: DataTransferProfileSummary, reuse?: ProfileReuse) {
    return runPairRead(async (nextTaskId, current) => {
      const read = () => transferOnly ? invoke('crossEngineTransferProfiles.read', { selected }) :
        invoke('dataCompareProfiles.read', { ...(dataOnly ? dataProfileScope : structureProfileScope), selected })
          .then(result => dataOnly ? crossEngineDataCompareProfileConfigurationSchema.parse(result) : crossEngineStructureProfileConfigurationSchema.parse(result));
      const saved = await read();
      if (!current()) return false;
      const reversed = 'direction' in saved, postgresScope = reversed ? saved.target : saved.source;
      const mysqlScope = reversed ? saved.source : saved.target;
      const [postgresDatabases, mysqlDatabases] = await Promise.all([
        invoke('postgres.compareData.catalogue', { connectionId: postgresScope.connectionId }),
        invoke('mysql.compareData.catalogue', { connectionId: mysqlScope.connectionId }),
      ]);
      if (!current()) return false;
      if (!postgresDatabases.includes(postgresScope.database)) throw Error(profileText.databaseMissing(postgresScope.database));
      if (!mysqlDatabases.includes(mysqlScope.database)) throw Error(profileText.databaseMissing(mysqlScope.database));
      const route = { source: { ...saved.source, table: '' }, target: { ...saved.target, table: '' } };
      let settings: PairSettings[];
      if ('family' in saved && saved.area === 'data') {
        settings = saved.tables.map(pair => ({ source: pair.source, target: pair.target, fields: pair.fields,
          destination: 'append', replacement: emptyReplacement, sourceFilter: pair.filter ?? emptyFilter,
          compareKey: pair.compareKey, compareTargetFilter: pair.targetFilter }));
      } else if ('family' in saved) {
        settings = saved.tables.map(pair => ({ source: pair.source, target: pair.target, fields: pair.fields ?? [],
          destination: pair.create ? 'create-structure' : pair.referenceOnly ? 'reference' : 'append',
          replacement: emptyReplacement, sourceFilter: emptyFilter }));
      } else settings = saved.tables.map(pair => {
        const replacement = pair.replacement, targetFilter = replacement?.scope === 'filtered' ? replacement.filter : undefined;
        const sourceFilter = pair.compareSourceFilter ?? pair.filter;
        return { source: pair.source, target: pair.target, fields: pair.fields, key: pair.key, destination: pair.mode ?? 'append',
          replacement: replacement ? { scope: replacement.scope, filter: targetFilter ?? emptyFilter } : emptyReplacement,
          sourceFilter: sourceFilter ?? emptyFilter, compareKey: pair.compareKey,
          compareTargetFilter: pair.compareTargetFilter, referenceWhenUsed: pair.referenceWhenUsed };
      });
      const creations = settings.filter(pair => crossTransferCreatesTable(pair.destination));
      const names = creations.map(pair => pair.target);
      const occupied = new Set(await readTargetOccupants(reversed, route, names, nextTaskId));
      if (!current()) return false;
      // 字面名称须与方案一致。仅大小写不同的名称可以阻止建表，但不能自动绑定为已有表。
      for (const name of occupied) if (!names.includes(name)) throw Error(profileText.reuseNameConflict(name));
      const existing = creations.flatMap(pair => occupied.has(pair.target) ? [{ name: pair.target, writesRows: pair.destination === 'create' }] : []);
      if (reuse && (existing.length !== reuse.existing.length || existing.some(({ name }, index) => name !== reuse.existing[index].name)))
        throw Error(profileText.reuseChanged);
      if (reversed && !await checkCreateSchemas(route, names.filter(name => !occupied.has(name)), nextTaskId, current)) return false;
      const next: Pair[] = [];
      for (const pair of settings) {
        const destination = !occupied.has(pair.target) ? pair.destination : structureOnly ? 'append' :
          pair.destination === 'create-structure' ? 'reference' : reuse?.mode || 'append';
        const referenceWhenUsed = pair.referenceWhenUsed || (destination === 'reference' && pair.destination === 'create-structure' ? true : undefined);
        next.push(await readConfiguredPair(reversed, route, { ...pair, destination, referenceWhenUsed }, nextTaskId(), purpose));
        if (!current()) return false;
      }
      await read();
      if (!current()) return false;
      if (existing.length && !reuse) {
        setProfileReuse({ selected, target: scope(route.target), existing, mode: '' });
        return false;
      }
      invalidate(); resetSuggestions(); setReverse(reversed); setDestination('append'); setNewName(undefined);
      setSource(route.source); setTarget(route.target); setPairs(next); setProfileReuse(undefined); setExcludedCompareTargets(new Set());
      if (existing.length) setPairNotice(profileText.reuseReady(existing.length));
    });
  }

  /** 先重核整批目录，再将原清单或实际数据核对范围带入传输草稿。 */
  function continueToTransfer(comparison?: CrossEngineTransferCompareInput) {
    if (!onContinueToTransfer || transferOnly || history || active.current || routeDraft) return;
    if (dataOnly && !comparison) {
      if (!compareEntries.length) return;
      const parsed = prepareComparisonRequest(compareEntries, uid());
      if (!parsed.success) { setError(parsed.error.issues[0]?.message || text.invalid); return; }
      comparison = parsed.data;
    }
    const route = comparison ? { source: { ...comparison.source, table: '' }, target: { ...comparison.target, table: '' } } : { source, target };
    const direction = comparison ? 'direction' in comparison : reverse;
    // 换向后的结果可能来自原清单的部分表。筛选和核对键沿用已换向的请求。
    const pending: readonly PairSettings[] = comparison ? comparison.tables.map(pair => ({
      source: pair.source, target: pair.target, fields: pair.fields, destination: 'append', replacement: emptyReplacement,
      sourceFilter: pair.filter ?? emptyFilter, compareTargetFilter: pair.targetFilter, compareKey: pair.compareKey,
    })) : pairs;
    if (!pending.length) return;
    void runPairRead(async (nextTaskId, current) => {
      const creations = pending.filter(pair => crossTransferCreatesTable(pair.destination)).map(pair => pair.target);
      if (!await checkNewTargets(direction, route, creations, nextTaskId, current)) return false;
      const next: Pair[] = [];
      let omitted = 0, clearedKeys = 0;
      for (const pair of pending) {
        const updated = await readConfiguredPair(direction, route, pair, nextTaskId(), 'transfer', { omitGeneratedTargets: true });
        if (!current()) return false;
        const mappedFields = updated.fields.filter(field => field.target);
        if (comparison && !mappedFields.length) throw Error(text.comparisonTransferNoWritableFields(pair.target));
        omitted += pair.fields.filter(field => field.target).length - mappedFields.length;
        // 已改为目标生成列的键字段不能参与写入。复合键整体撤销，避免使用残缺键重新核对。
        const losesKey = updated.compareKey?.some(name => !mappedFields.some(field => field.target === name));
        if (losesKey) clearedKeys++;
        next.push(losesKey ? { ...updated, compareKey: undefined } : updated);
      }
      invalidate(); resetSuggestions(); setPairs(next); setDestination('append'); setNewName(undefined);
      if (comparison) {
        setReverse(direction); setSource(route.source); setTarget(route.target); setExcludedCompareTargets(new Set());
        setPairNotice(text.comparisonTransferDraft(next.length, omitted, clearedKeys));
      } else setPairNotice(structureText.transferDraftReady(next.length, omitted));
      onContinueToTransfer();
    }).catch(reason => { if (alive.current) setError(errorMessage(reason)); });
  }

  function review() {
    if (!transferOnly || active.current || routeDraft) return;
    if (pairs.some(pair => pair.destination === 'replace' && !pair.replacement.scope)) { setError(text.chooseReplacement); return; }
    if (emptyReplacementFilter) { setError(text.enableTargetFilter); return; }
    const taskId = uid();
    // 已有表的写入不需要再次引用建表父表。保留原配对供结构比较和下次补建使用。
    const tables = hasCreations ? transferDraft.tables : transferDraft.tables.filter(table => table.mode !== 'reference');
    const configuration = crossEngineTransferConfigurationSchema.safeParse({ ...transferDraft, tables });
    if (!configuration.success) { setError(configuration.error.issues[0]?.message || text.invalid); return; }
    invalidate();
    startTransferTask(async () => {
      const response = await invoke('mysql.dataTransfer.crossPreview', { ...configuration.data, taskId });
      lease.current = response.previewId;
      if (alive.current) setPreview(response);
      else release();
    }, taskId);
  }

  function prepareComparisonRequest(entries: readonly Pair[], taskId: string) {
    return crossEngineTransferCompareSchema.safeParse({ source: scope(source), target: scope(target), taskId,
      ...(reverse ? { direction: 'mysql-to-postgres' } : {}),
      tables: entries.map(comparePair),
    });
  }

  /** 仅以本次所选配对生成请求。筛选、换向及同步都绑定这一范围，传输清单继续保留。 */
  function compare(entries: readonly Pair[]) {
    if (active.current || routeDraft || !entries.length) return;
    if (entries.some(hasEmptyReplacementFilter)) { setError(text.enableTargetFilter); return; }
    const request = prepareComparisonRequest(entries, uid());
    if (!request.success) { setError(request.error.issues[0]?.message || text.invalid); return; }
    runComparison(request.data);
  }

  /** 只补当前核对范围中尚未选键的表，保留已配置的显式业务键。 */
  function chooseComparePrimaryKeys() {
    if (active.current || routeDraft || !primaryCompareKeys.size) return;
    invalidate();
    setPairs(current => current.map(pair => {
      const compareKey = primaryCompareKeys.get(pair.target);
      return compareKey ? { ...pair, compareKey } : pair;
    }));
    setPairNotice(text.comparePrimaryKeysReady(primaryCompareKeys.size));
  }

  function compareStructure() {
    if (active.current || routeDraft) return;
    if (structureRun && !structureRun.derived) { refreshStructureComparison(); return; }
    const route: TransferRoute = { source: scope(source), target: scope(target), ...(reverse ? { direction: 'mysql-to-postgres' } : {}) };
    const taskId = uid();
    const request = crossEngineStructureCompareSchema.safeParse({ ...route, taskId, tables: pairs.map(structurePair) });
    if (!request.success) { setError(request.error.issues[0]?.message || text.invalid); return; }
    runStructureComparison(request.data);
  }

  function compareStructureFromData(tableIndex?: number) {
    if (active.current || routeDraft || !comparisonRun) return;
    const request = crossEngineStructureRequestFromDataComparison(comparisonRun.request, uid(), tableIndex);
    if (!request.success) { setError(request.error.issues[0]?.message || text.invalid); return; }
    // 只读查阅结构时保留数据快照和勾选。提交结构变更仍走原路径使旧数据快照失效。
    focusStructureTask.current = request.data.taskId;
    setStructureRun(undefined);
    runStructureComparison(request.data, { derived: true, dataFollowUp: { request: comparisonRun.request, omitted: [] } });
  }

  function originalStructurePair(request: CrossEngineStructureCompareInput, index: number) {
    const table = request.tables[index];
    if (!table) return;
    const swapped = ('direction' in request) !== reverse;
    return pairs.find(pair => pair.source === (swapped ? table.target : table.source) &&
      pair.target === (swapped ? table.source : table.target));
  }

  function refreshStructureComparison() {
    if (active.current || routeDraft || !structureRun) return;
    const { request, derived, dataFollowUp } = structureRun;
    runStructureComparison({ ...request, taskId: uid() }, { derived, dataFollowUp }, structureRun);
  }

  function compareStructureReceipt(followUp: StructureFollowUp) {
    if (active.current || routeDraft || !followUp.request.tables.length) return;
    const request = crossEngineStructureCompareSchema.safeParse({ ...followUp.request, taskId: uid() });
    if (!request.success) { setError(request.error.issues[0]?.message || text.invalid); return; }
    setStructureRun(undefined);
    const { derived, dataFollowUp } = followUp;
    runStructureComparison(request.data, { derived, dataFollowUp });
  }

  function runStructureComparison(request: CrossEngineStructureCompareInput, route: StructureRoute = { derived: false }, previous?: StructureRun) {
    // 刷新失败时保留旧差异供查看和重试，旧签名与确认不能用于导出或写入。
    if (previous) setStructureRun({ ...previous, refreshRequired: true });
    else if (!route.derived) setStructureRun(undefined);
    setStructureStatus('');
    startTransferTask(async () => {
      const result = await invoke('mysql.dataTransfer.crossCompareStructure', request);
      // 显式指定的引用父表只参与外键配对及查看，已建结构沿用原来的比较用途。
      if (!alive.current) return;
      const tables = result.tables.map((table, index) => {
        const pair = originalStructurePair(request, index);
        return pair?.destination === 'reference' && !pair.referenceWhenUsed ? { ...table, plan: undefined } : table;
      });
      const selected = previous ? retainCrossEngineStructureSelection(tables, previous.selected) : new Map<string, string[]>();
      setStructureRun({ ...route, request, result: { ...result, tables }, selected });
      if (previous) {
        const count = (choices: StructureRun['selected']) => [...choices.values()].reduce((total, ids) => total + ids.length, 0);
        const kept = count(selected);
        setStructureStatus(structureText.recompared(kept, count(previous.selected) - kept));
      }
    }, request.taskId);
  }

  function reverseStructureComparison(index?: number) {
    if (active.current || routeDraft || !structureRun || structureRun.refreshRequired) return;
    try {
      const request = reverseCrossEngineStructureRequest(structureRun.request, uid(), index);
      if (!request.success) { setError(request.error.issues[0]?.message || text.invalid); return; }
      runStructureComparison(request.data, { derived: true, dataFollowUp: structureRun.dataFollowUp });
    } catch (reason) { setError(errorMessage(reason)); }
  }

  /** 按传输清单的实际方向刷新。反向改名可能影响共用同一来源表的其它配对。 */
  async function refreshStructurePair(pair: Pair, plan: CrossEngineStructurePlan, selected: readonly string[], created: boolean,
    swapped: boolean, taskId: string) {
    const selectedIds = new Set(selected);
    const changes = plan.fields.filter(field => selectedIds.has(field.id));
    const renames = changes.filter(change => change.kind === 'rename-column');
    const renameFilter = (filter: PostgresAdvancedTableFilter, name: (column: string) => string) =>
      ({ ...filter, rules: filter.rules.map(rule => ({ ...rule, column: name(rule.column) })) });
    const affected = swapped && renames.length ? pairs.filter(other => other.source === pair.source) : [pair];
    const refreshed = new Map<Pair, Pair>();
    for (const current of affected) {
      const { fields, sourceName, targetName } = appliedCrossEngineStructureFields(current.fields, current === pair ? changes : renames, swapped, !transferOnly);
      const key = current.keys.find(key => key.name === current.selectedKey);
      const compareFilter = current.compareTargetFilter;
      const convertingCreation = current === pair && created;
      const updated = await readConfiguredPair(reverse, { source, target }, {
        ...current, fields,
        sourceFilter: renameFilter(current.sourceFilter, sourceName),
        replacement: { ...current.replacement, filter: renameFilter(current.replacement.filter, targetName) },
        compareKey: current.compareKey?.map(targetName),
        compareTargetFilter: compareFilter && renameFilter(compareFilter, targetName),
        destination: convertingCreation ? 'append' : current.destination,
        key: !convertingCreation && key ? { ...key, columns: key.columns.map(targetName) } : undefined,
      }, current === pair ? taskId : uid(), purpose);
      refreshed.set(current, updated);
    }
    if (alive.current) setPairs(current => current.map(value => refreshed.get(value) ?? value));
  }

  function applyStructure(index: number, selected: string[], confirmation: CrossEngineStructureConfirmation) {
    if (active.current || routeDraft || !structureRun || structureRun.refreshRequired) return;
    const { request, result, derived, dataFollowUp } = structureRun;
    const table = request.tables[index], plan = result.tables[index]?.plan;
    const pair = originalStructurePair(request, index);
    if (!pair || !plan || !table || confirmation.confirmation !== plan.confirmation) return;
    const taskId = uid();
    const apply = crossEngineStructureApplySchema.safeParse({ ...request, taskId, tables: [table], references: plan.references,
      selected, stamp: plan.stamp, ...confirmation });
    if (!apply.success) { setError(apply.error.issues[0]?.message || text.invalid); return; }
    invalidate();
    startTransferTask(async () => {
      const outcome = await invoke('mysql.dataTransfer.crossApplyStructure', apply.data);
      if (!alive.current) return;
      onCommitted?.(request.target.connectionId);
      const selections = [{ tableIndex: index, stamp: plan.stamp, selected }];
      const rows = [{ tableIndex: index, stage: 'verified' as const, changes: outcome, warnings: null }];
      const followUp = crossEngineStructureComparisonAfterSync(request, result, selections, rows);
      const message = [
        outcome.created ? structureText.created : '',
        outcome.added ? structureText.added(outcome.added) : '',
        outcome.renamedColumns ? structureText.renamedColumns(outcome.renamedColumns) : '',
        outcome.reorderedColumns ? structureText.reorderedColumns : '',
        outcome.droppedColumns ? structureText.droppedColumns(outcome.droppedColumns) : '',
        outcome.droppedIndexes ? structureText.droppedIndexes(outcome.droppedIndexes) : '',
        outcome.droppedForeignKeys ? structureText.droppedForeignKeys(outcome.droppedForeignKeys) : '',
        outcome.droppedChecks ? structureText.droppedChecks(outcome.droppedChecks) : '',
        outcome.changedDefaults ? structureText.defaultsChanged(outcome.changedDefaults) : '',
        outcome.changedNullability ? structureText.nullabilityChanged(outcome.changedNullability) : '',
        outcome.widened ? structureText.widened(outcome.widened) : '',
        outcome.changedEnumMembers ? structureText.enumMembersChanged(outcome.changedEnumMembers) : '',
        outcome.changedGenerations ? structureText.changedGenerations(outcome.changedGenerations) : '',
        outcome.narrowed ? structureText.narrowed(outcome.narrowed) : '',
        outcome.converted ? structureText.converted(outcome.converted) : '',
        outcome.changedColumnComments ? structureText.changedColumnComments(outcome.changedColumnComments) : '',
        outcome.changedTableComment ? structureText.changedTableComment : '',
        outcome.addedKeys ? structureText.addedKeys(outcome.addedKeys) : '',
        outcome.addedIndexes ? structureText.addedIndexes(outcome.addedIndexes) : '',
        outcome.replacedIndexes ? structureText.replacedIndexes(outcome.replacedIndexes) : '',
        outcome.replacedUniqueKeys ? structureText.replacedUniqueKeys(outcome.replacedUniqueKeys) : '',
        outcome.replacedPrimaryKey ? structureText.replacedPrimaryKey : '',
        outcome.addedForeignKeys ? structureText.addedForeignKeys(outcome.addedForeignKeys) : '',
        outcome.validatedForeignKeys ? structureText.validatedForeignKeys(outcome.validatedForeignKeys) : '',
        outcome.replacedForeignKeys ? structureText.replacedForeignKeys(outcome.replacedForeignKeys) : '',
        outcome.addedChecks ? structureText.addedChecks(outcome.addedChecks) : '',
        outcome.changedChecks ? structureText.changedChecks(outcome.changedChecks) : '',
      ].filter(Boolean).join(' ');
      setStructureApplied({ message, followUp: { ...followUp, derived,
        dataFollowUp: dataFollowUp && crossEngineDataComparisonAfterStructureSync(dataFollowUp, request, result, selections, rows) } });
      const refreshTask = uid();
      setTask(refreshTask);
      try {
        await refreshStructurePair(pair, plan, selected, !!outcome.created, ('direction' in request) !== reverse, refreshTask);
      } catch {
        if (alive.current) setError(structureText.refreshFailed);
      }
    }, taskId);
  }

  function exportStructureSql(selections: CrossEngineStructureTableSelection[]) {
    if (active.current || routeDraft || !structureRun || structureRun.refreshRequired) return;
    const compare = { ...structureRun.request, taskId: uid() };
    const reviewOnly = selections.some(selection => crossEngineStructureReviewOnly(selection.selected));
    setStructureStatus('');
    void run(async () => {
      const saved = await invoke('mysql.dataTransfer.crossExportStructureSql', { compare, selections });
      if (alive.current && saved.status === 'saved') setStructureStatus((reviewOnly ? structureText.exportedReview : scriptText.exportedSql)(saved.name));
    }).catch(reason => { if (alive.current) setError(errorMessage(reason)); });
  }

  function exportStructureReport(tableIndex?: number) {
    const snapshotId = structureRun?.result.reportId;
    if (active.current || routeDraft || structureRun?.refreshRequired || !snapshotId) return;
    setStructureStatus('');
    void run(async () => {
      const saved = await invoke('structureCompare.crossEngineReport.save', { snapshotId, tableIndex });
      if (alive.current && saved) setStructureStatus(structureReportText.saved(saved.tableCount));
    }).catch(reason => { if (alive.current) setError(errorMessage(reason)); });
  }

  function applyStructureBatch(selections: CrossEngineStructureTableSelection[], confirmation: CrossEngineStructureConfirmation) {
    if (active.current || routeDraft || !structureRun || structureRun.refreshRequired) return;
    const { request, result, derived, dataFollowUp } = structureRun;
    const taskId = uid();
    const apply = crossEngineStructureBatchApplySchema.safeParse({ ...request, taskId, ...confirmation,
      selections: selections.map(selection => ({ ...selection,
        references: (result.tables[selection.tableIndex]?.plan?.references ?? []).map(reference =>
          request.tables.findIndex(pair => pair.source === reference.source && pair.target === reference.target)),
      })),
    });
    if (!apply.success) { setError(apply.error.issues[0]?.message || text.invalid); return; }
    invalidate();
    startTransferTask(async () => {
      const receipt = await invoke('mysql.dataTransfer.crossApplyStructureBatch', apply.data);
      if (!alive.current) return;
      setTask(undefined);
      const followUp = crossEngineStructureComparisonAfterSync(request, result, selections, receipt.tables);
      setStructureBatch({ result: receipt, targets: request.tables.map(table => table.target), followUp: { ...followUp, derived,
        dataFollowUp: dataFollowUp && crossEngineDataComparisonAfterStructureSync(dataFollowUp, request, result, selections, receipt.tables) } });
      if (receipt.tables.some(row => row.stage === 'verified' || row.stage === 'unverified')) onCommitted?.(request.target.connectionId);
      let refreshFailed = false;
      // 逐表回读成功后更新映射。被拒绝、回滚和未发送的表继续保留原配对。
      for (const row of receipt.tables) {
        if (row.stage !== 'verified') continue;
        const plan = result.tables[row.tableIndex]?.plan, original = originalStructurePair(request, row.tableIndex);
        if (!plan || !original) continue;
        const selected = selections.find(selection => selection.tableIndex === row.tableIndex)?.selected ?? [];
        try {
          await refreshStructurePair(original, plan, selected, !!row.changes.created, ('direction' in request) !== reverse, uid());
        } catch { refreshFailed = true; }
      }
      if (alive.current && refreshFailed) setError(structureText.refreshFailed);
    }, taskId);
  }

  function reverseComparison() {
    if (active.current || routeDraft || !comparisonRun) return;
    try {
      const request = reverseCrossEngineCompareRequest(comparisonRun.request, uid(), reverseScope ? Number(reverseScope) : undefined);
      if (!request.success) { setError(request.error.issues[0]?.message || text.invalid); return; }
      runComparison(request.data);
    } catch (reason) { setError(errorMessage(reason)); }
  }

  function exportComparisonReport(selection: Omit<CrossEngineCompareReportInput, 'snapshotId'> = {}) {
    const snapshotId = comparisonRun?.result.snapshotId;
    if (active.current || routeDraft || !snapshotId) return;
    setReportStatus('');
    void run(async () => {
      const saved = await invoke('dataCompare.crossEngineReport.save', { snapshotId, ...selection });
      if (alive.current && saved) setReportStatus(reportText.saved(saved.tableCount));
    }).catch(reason => { if (alive.current) setError(errorMessage(reason)); });
  }

  /** 核对结果绑定本次读取的两端，换向后按新方向创建快照。 */
  function runComparison(request: CrossEngineTransferCompareInput, mode: 'compare' | 'remaining' | 'refresh' = 'compare') {
    const snapshotId = comparisonRun?.result.snapshotId;
    const previousSelection = mode === 'refresh' && snapshotId && selectedChanges.size
      ? { snapshotId, rows: [...selectedChanges.values()] } : undefined;
    if (syncRoute) { release(); setPreview(undefined); setSyncRoute(undefined); setConfirmation(''); }
    if (receipt?.followUp?.kind === 'sync' && mode !== 'remaining') setReceipt(undefined);
    // 同方向刷新由引擎先读取原勾选摘要，再替换比较快照。界面同步关闭旧预览。
    if (previousSelection) resetComparisonView();
    else clearComparison();
    startTransferTask(async () => {
      const observed = await invoke('mysql.dataTransfer.crossCompare', { ...request, previousSelection, ...(history ? { readOnly: true as const } : {}) })
        .finally(() => { if (previousSelection) releaseComparison(); });
      comparisonLease.current = observed.snapshotId;
      if (alive.current) {
        setComparisonRun({ request, result: observed });
        setReverseScope(canReverseCrossEngineCompareBatch(request) ? '' : '0');
        if (mode === 'remaining') setReceipt(undefined);
        if (mode === 'refresh' && !history) {
          const restored = observed.restoredSelection ?? [];
          setSelectedChanges(new Map(restored.map(row => [crossEngineSyncRowId(row), row])));
          setReportStatus(text.comparisonRefreshed(restored.length, (previousSelection?.rows.length ?? 0) - restored.length));
        }
      } else releaseComparison();
    }, request.taskId);
  }

  function refreshDataComparison() {
    if (active.current || routeDraft || !comparisonRun) return;
    runComparison({ ...comparisonRun.request, taskId: uid() }, 'refresh');
  }

  function compareDataAfterStructure(followUp: CrossEngineStructureDataFollowUp) {
    if (active.current || routeDraft || !followUp.request.tables.length) return;
    const request = crossEngineTransferCompareSchema.safeParse({ ...followUp.request, taskId: uid() });
    if (!request.success) { setError(request.error.issues[0]?.message || text.invalid); return; }
    runComparison(request.data);
  }

  /** 回执入口复用本次确切的配对范围。数据传输回执继续显示，便于与最新核对结果对照。 */
  function compareReceipt() {
    const followUp = receipt?.followUp;
    if (active.current || routeDraft || result?.status !== 'committed' || !followUp) return;
    const request = crossEngineTransferCompareSchema.safeParse({ ...followUp.request, taskId: uid() });
    if (!request.success) { setError(request.error.issues[0]?.message || text.invalid); return; }
    runComparison(request.data, followUp.kind === 'sync' ? 'remaining' : 'compare');
  }

  /** 勾选范围变化后，先释放按旧范围生成的同步预览。 */
  function updateSelectedChanges(update: (current: ReadonlyMap<string, CrossEngineSyncRow>) => ReadonlyMap<string, CrossEngineSyncRow>) {
    if (syncRoute) { release(); setPreview(undefined); setSyncRoute(undefined); setConfirmation(''); }
    setFillResult(undefined);
    setBatchSelectionFeedback(undefined);
    setSelectedChanges(update);
  }

  function selectChange(row: CrossEngineSyncRow, checked: boolean) {
    if (active.current || routeDraft) return;
    updateSelectedChanges(current => {
      const id = crossEngineSyncRowId(row), next = new Map(current);
      if (!checked) next.delete(id);
      else if (next.has(id) || next.size < crossEngineSyncLimit) next.set(id, row);
      return next;
    });
  }

  function fillChanges(tableIndex: number, side: CrossEngineSyncRow['side'], search: CrossEngineCompareSearch, onlyChangedField?: true) {
    const snapshotId = comparisonRun?.result.snapshotId;
    if (active.current || routeDraft || !snapshotId) return;
    setFillResult(undefined);
    void run(async () => {
      const response = await invoke('mysql.dataTransfer.crossCompareFillSelection', {
        snapshotId, tableIndex, side, ...search, onlyChangedField, selected: [...selectedChanges.values()],
      });
      if (!alive.current) return;
      const changed = [...response.added, ...(response.updated ?? [])];
      if (changed.length) updateSelectedChanges(current => {
        const next = new Map(current);
        for (const row of changed) next.set(crossEngineSyncRowId(row), row);
        return next;
      });
      setFillResult({ ...response, tableIndex, side, ...search, onlyChangedField });
    }).catch(reason => { if (alive.current) setError(errorMessage(reason)); });
  }

  function clearChanges(tableIndex: number, side: CrossEngineSyncRow['side']) {
    if (active.current || routeDraft) return;
    updateSelectedChanges(current => new Map([...current].filter(([, row]) => row.tableIndex !== tableIndex || row.side !== side)));
  }

  /** 批选在当前快照范围内调整记录和更新字段，实际改动后才释放旧预览。 */
  function adjustBatchChanges(input: Omit<CrossEngineCompareBatchSelectionInput, 'snapshotId' | 'selected'>) {
    const snapshotId = comparisonRun?.result.snapshotId;
    if (active.current || routeDraft || !snapshotId) return;
    setBatchSelectionFeedback(undefined);
    void run(async () => {
      const response = await invoke('mysql.dataTransfer.crossCompareBatchSelection', { ...input, snapshotId, selected: [...selectedChanges.values()] });
      if (!alive.current) return;
      const changed = [...response.added, ...(response.updated ?? [])];
      if (changed.length || response.removed.length) updateSelectedChanges(current => {
        const next = new Map(current);
        for (const row of changed) next.set(crossEngineSyncRowId(row), row);
        for (const row of response.removed) next.delete(crossEngineSyncRowId(row));
        return next;
      });
      setBatchSelectionFeedback({ ...response, mode: input.mode, updateFieldNames: input.updateFieldNames });
    }).catch(reason => { if (alive.current) setError(errorMessage(reason)); });
  }

  function reviewChanges() {
    if (history || active.current || routeDraft || !comparisonRun?.result.snapshotId || !selectedChanges.size) return;
    const { request, result: { snapshotId } } = comparisonRun;
    const taskId = uid(), selection = { snapshotId, rows: [...selectedChanges.values()] };
    const route = { source: request.source, target: request.target, ...('direction' in request ? { direction: request.direction } : {}) };
    release();
    setPreview(undefined); setSyncRoute(undefined); setReceipt(undefined); setConfirmation('');
    startTransferTask(async () => {
      const response = await invoke('mysql.dataTransfer.crossPreview', { ...route, taskId, selection });
      lease.current = response.previewId;
      if (alive.current) { setSyncRoute(route); setPreview(response); }
      else release();
    }, taskId);
  }

  function apply() {
    if (history || active.current || routeDraft || !preview || !lease.current) return;
    if (preview.confirmation && confirmation !== preview.confirmation) return;
    if (Date.parse(preview.expiresAt) <= Date.now()) { invalidate(); setError(text.needPreview); return; }
    const previewId = lease.current, taskId = uid();
    // 同步须使用生成该预览的两端，普通传输仍使用当前表单。
    const route: TransferRoute = syncRoute ?? { source: scope(source), target: scope(target), ...(reverse ? { direction: 'mysql-to-postgres' } : {}) };
    const comparison = syncRoute ? comparisonRun?.request : undefined;
    // 在已建表转换为引用配对之前冻结核对范围。仅建结构和引用父表不计入数据传输核对。
    const transferred = syncRoute ? [] : pairs.filter(pair => crossTransferReadsRows(pair.destination) &&
      preview.tables.some(table => table.source === pair.source && table.target === pair.target && !table.referenceOnly && !table.creation?.structureOnly))
      .map(comparePair);
    startTransferTask(async () => {
      setPreview(undefined);
      clearComparison();
      setStructureRun(undefined);
      setConfirmation('');
      try {
        const draft = { ...route, taskId, previewId, confirmed: true as const,
          ...(preview.confirmation ? { confirmation } : {}) };
        const outcome = await invoke('mysql.dataTransfer.crossApply', draft);
        if (alive.current) {
          let followUp: TransferFollowUp | undefined;
          if (outcome.status === 'committed') {
            const committed = new Set(outcome.tables.map(table => table.target));
            if (comparison) followUp = { kind: 'sync', request: comparison };
            else if (transferred.length && transferred.every(table => committed.has(table.target)))
              followUp = { kind: 'transfer', request: { ...route, taskId, tables: transferred } };
          }
          setReceipt({ result: outcome, followUp });
          if (outcome.status === 'committed' || outcome.status === 'incomplete' || outcome.status === 'publishedUnverified') onCommitted?.(route.target.connectionId);
          if (!syncRoute) await refreshCreatedPairs(outcome, () => {
            const id = uid(); setTask(id); return id;
          }, () => alive.current);
        }
      } finally { release(); }
    }, taskId);
  }

  /** 以服务器确认的新表为准。已有数据或写入结果未知时先核对，确认未写入时保留重试方式。 */
  async function refreshCreatedPairs(outcome: PostgresMysqlTransferResult, nextTaskId: () => string, current: () => boolean) {
    const created = verifiedCreatedTables(outcome);
    const retryWrites = outcome.status === 'incomplete' && outcome.dataOutcome !== 'unknown';
    const refreshed = new Map<Pair, Pair>(), failed: string[] = [];
    for (const pair of pairs) {
      if (!created.has(pair.target) || !crossTransferCreatesTable(pair.destination)) continue;
      const destination = retryWrites && pair.destination === 'create' ? 'append' : 'reference';
      try {
        refreshed.set(pair, await readConfiguredPair(reverse, { source, target }, {
          ...pair, destination, referenceWhenUsed: destination === 'reference' ? true : undefined,
        }, nextTaskId(), 'transfer'));
      } catch { failed.push(pair.target); }
      if (!current()) return false;
    }
    if (refreshed.size) setPairs(previous => previous.map(pair => refreshed.get(pair) ?? pair));
    if (failed.length) setError([outcome.message, text.refreshCreatedFailed(failed)].filter(Boolean).join(' '));
  }

  function cancel() {
    const reading = readingPairs.current;
    if (reading) reading.cancelled = true;
    const taskId = reading?.taskId ?? task;
    if (taskId) void invoke('query.cancel', { taskId }).catch(reason => { if (alive.current) setError(errorMessage(reason)); });
  }
  const close = () => { if (!active.current) onClose(); };
  const editingRoute = !!routeDraft, locked = busy || editingRoute || !!profileReuse;
  const canRebind = !!routeDraft?.source.database && !!routeDraft.target.database &&
    (!sameCompareScope(routeDraft.source, source) || !sameCompareScope(routeDraft.target, target));
  const freshName = newName ?? (reverse ? source.table : postgresRelationName(source.table).name);
  const selectedTarget = !creating ? target.table : reverse ?
    schema && postgresNewIdentifier.safeParse(freshName).success ? postgresIdentifier(schema) + '.' + postgresIdentifier(freshName) : '' :
    mysqlBackupTableName.safeParse(freshName).success ? freshName : '';
  const creationPairs = pairs.filter(pair => crossTransferCreatesTable(pair.destination));
  const hasCreations = creationPairs.length > 0;
  const existingPairs = pairs.filter(pair => !crossTransferCreatesTable(pair.destination) && pair.destination !== 'reference');
  const comparablePairs = pairs.filter(pair => crossTransferCanCompare(pair.destination, pair.referenceWhenUsed));
  const compareEntries = comparablePairs.filter(pair => !excludedCompareTargets.has(pair.target));
  const primaryCompareKeys = new Map(compareEntries.flatMap(pair => {
    const key = pair.compareKeys.find(key => key.primary && mappedKey(pair, key));
    return key && !pair.compareKey?.length ? [[pair.target, key.columns] as const] : [];
  }));
  const dataProfileOptions = dataOnly ? crossEngineDataCompareProfileConfigurationSchema.safeParse({
    ...dataProfileScope, source: scope(source), target: scope(target), ...(reverse ? { direction: 'mysql-to-postgres' } : {}),
    tables: compareEntries.map(comparePair),
  }).data : undefined;
  const created = verifiedCreatedTables(result);
  const canRefreshCreated = creationPairs.some(pair => created.has(pair.target));
  const batchPairs = batchWriteMode ? (crossTransferCreatesTable(batchWriteMode) ? creationPairs : comparablePairs) : [];
  const currentBatchMode = batchPairs.length > 1 ? batchWriteMode : undefined;
  const batchChangeCount = currentBatchMode ? batchPairs.filter(pair => pair.destination !== currentBatchMode).length : 0;
  const hasKeyed = pairs.some(pair => crossTransferUsesKey(pair.destination));
  const hasReplacement = pairs.some(pair => pair.destination === 'replace');
  const emptyReplacementFilter = pairs.some(hasEmptyReplacementFilter);
  const comparison = comparisonRun?.result, syncPreview = !!syncRoute;
  const canReverseBatch = comparisonRun && canReverseCrossEngineCompareBatch(comparisonRun.request);
  function describeEndpoint({ connectionId, database }: TransferRoute['source']) {
    const connection = postgres.find(item => item.id === connectionId) ?? mysql.find(item => item.id === connectionId);
    return connection ? `${connection.name} / ${database}` : database;
  }
  const comparisonHasKeys = comparison?.tables.some(table => table.compareKey);
  const comparisonHasDifferences = comparison?.tables.some(table => table.sourceOnly || table.targetOnly || table.changed);
  const syncableTableCount = comparison?.tables.filter(table => table.canSync && (table.sourceOnly || (table.syncableChanged ?? table.changed) || table.targetOnly)).length ?? 0;
  const syncDeletes = !!syncPreview && !!preview?.tables.some(table => table.deleted);
  const showDeletionCount = syncDeletes || hasReplacement && !syncPreview;
  const resultDeleted = result?.status === 'committed' ? result.tables.reduce((sum, table) => sum + (table.deleted ?? 0), 0) : 0;
  const structureFollowUp = structureApplied?.followUp ?? structureBatch?.followUp;
  const dataAfterStructure = structureFollowUp?.dataFollowUp;
  const generalTransfer = hasCreations || hasKeyed || hasReplacement;
  const mixedMysql = !reverse && hasCreations && pairs.some(pair => !crossTransferCreatesTable(pair.destination));
  const canAdd = !!source.table && !!target.database && !!selectedTarget && pairs.length < limits.tables &&
    !pairs.some(pair => reverse ? pair.target === selectedTarget : pair.target.toLowerCase() === selectedTarget.toLowerCase());
  const canSuggest = !!source.database && !!target.database && (!reverse || !creating || !!schema) && pairs.length < limits.tables;
  const listed = suggestions?.pairs?.filter(pair => !pairs.some(item => item.source === pair.source ||
    (reverse ? item.target === pair.target : item.target.toLowerCase() === pair.target.toLowerCase()))) ?? [];
  const search = suggestionFilter.trim().toLowerCase();
  const matching = listed.filter(pair => `${pair.source} ${pair.target}`.toLowerCase().includes(search));
  const selectedSuggestions = listed.filter(pair => checkedSuggestions.has(pair.target));
  const remaining = limits.tables - pairs.length;
  const pageCount = Math.max(1, Math.ceil(matching.length / suggestionPageSize)), page = Math.min(suggestionPage, pageCount - 1);
  const shown = matching.slice(page * suggestionPageSize, (page + 1) * suggestionPageSize);
  const checkedOutsideFilter = new Set(selectedSuggestions.filter(pair => !matching.includes(pair)).map(pair => pair.target));
  const directionLabel = transferOnly ? text.direction : structureText.direction;
  const modeLabel = structureOnly ? structureText.pairType : text.targetMode;
  const suggestionSchemaLabel = reverse ? text.suggestionSchema : text.suggestionSourceSchema;
  const pairMode = (mode: MysqlPostgresTransferMode) => structureOnly && mode === 'create-structure' ? structureText.newPair : modeText[mode];
  return <Modal title={dataOnly ? crossEngineDataCompareMenu : structureOnly ? crossEngineStructureMenu : reverse ? mysqlPostgresTransferTitle : postgresMysqlTransferTitle}
    wide onClose={close}><div className="modal-content schema-compare-content">
    {receiptReview && <>
      <p>{dataCompareBatchZh.fromTransferReceipt}</p>
      <p>{text.comparisonDirection(describeEndpoint(receiptReview.source), describeEndpoint(receiptReview.target))}</p>
      {receiptCatalogueErrors.map(({ target, message }) => <ErrorBox key={target} message={message}/>)}
      {pairs.length < receiptReview.tables.length && <button type="button" disabled={locked} onClick={() => loadReceiptPairs(receiptReview)}>
        {dataCompareBatchZh.readReceiptPairs}
      </button>}
    </>}
    {!history && <>
    {dataOnly ? <CompareNamedProfiles scope={dataProfileScope} options={dataProfileOptions} disabled={locked} limits={dataCompareProfileLimits}
      text={dataProfileText} list={listDataProfiles} mutate={input => mutateCompareProfiles(dataProfileScope, input)} onApply={applyProfile}/> :
      structureOnly ? <CompareNamedProfiles scope={structureProfileScope} options={structureProfileOptions} disabled={locked} limits={dataCompareProfileLimits}
        text={structureProfileText} list={listStructureProfiles} mutate={input => mutateCompareProfiles(structureProfileScope, input)} onApply={applyProfile}/> :
      <TransferNamedProfiles kind="cross_engine" options={profileConfiguration.data} disabled={locked} limits={dataTransferProfileLimits}
        text={profileText} list={listProfiles} mutate={mutateProfiles} onApply={applyProfile}/>}
    {profileReuse && <fieldset className="schema-compare-results" disabled={busy}><legend>{profileText.reuseTitle}</legend>
      <p>{profileText.reuseScope(profileReuse.selected.name, describeEndpoint(profileReuse.target))}</p>
      <ul>{profileReuse.existing.map(({ name, writesRows }) => <li key={name}><code>{name}</code>
        {' · '}{structureOnly ? profileText.reuseCompare : writesRows ?
          profileReuse.mode ? modeText[profileReuse.mode] : profileText.reuseChooseMode : profileText.reuseReference}</li>)}</ul>
      {profileReuse.existing.some(item => item.writesRows) && <Field label={profileText.reuseMode}>
        <select aria-label={profileText.reuseMode} value={profileReuse.mode}
          onChange={event => setProfileReuse({ ...profileReuse, mode: event.target.value as ProfileReuse['mode'] })}>
          <option value="">{profileText.reuseChooseMode}</option>
          {reuseWriteModes.map(mode => <option key={mode} value={mode}>{modeText[mode]}</option>)}
        </select>
      </Field>}
      <div className="inline-field">
        <button type="button" disabled={!profileReuse.mode && profileReuse.existing.some(item => item.writesRows)} onClick={() => {
          void applyProfile(profileReuse.selected, profileReuse).catch(reason => { if (alive.current) setError(errorMessage(reason)); });
        }}>{profileText.reuseApply}</button>
        <button type="button" onClick={() => { setProfileReuse(undefined); setError(''); }}>{profileText.reuseCancel}</button>
      </div>
      <ErrorBox message={error}/>
    </fieldset>}
    <Field label={directionLabel}><select aria-label={directionLabel} value={reverse ? 'reverse' : 'forward'} disabled={locked} onChange={event => {
      if (active.current) return;
      invalidate(); resetSuggestions(); setPairs([]); setExcludedCompareTargets(new Set());
      setSource(blank); setTarget(blank); setDestination('append'); setNewName(undefined); setReverse(event.target.value === 'reverse');
    }}>
      <option value="forward">{transferOnly ? postgresMysqlTransferTitle : structureText.postgresToMysql}</option>
      <option value="reverse">{transferOnly ? mysqlPostgresTransferTitle : structureText.mysqlToPostgres}</option>
    </select></Field>
    {!dataOnly && <Field label={modeLabel}><select aria-label={modeLabel} value={destination} disabled={locked} onChange={event => {
      resetSuggestions(); setDestination(event.target.value as MysqlPostgresTransferMode);
    }}>
      <option value="append">{structureOnly ? structureText.existingPair : text.append}</option>
      {!structureOnly && <>
        {existingWriteModes.slice(1).map(mode => <option key={mode} value={mode}>{modeText[mode]}</option>)}
        <option value="reference">{text.reference}</option>
        <option value="create">{text.create}</option>
      </>}
      <option value="create-structure">{pairMode('create-structure')}</option>
    </select></Field>}
    {transferOnly && !creating && destination !== 'replace' && <p>{destination === 'reference' ? text.referenceHint :
      crossTransferUsesKey(destination) ? reverse ? text.postgresKeyed : text.mysqlKeyed : reverse ? text.postgresExisting : text.keepExisting}</p>}
    <div className="schema-compare-endpoints">
      <CompareEndpoint label={reverse ? text.mysqlSource : text.source} dialect={reverse ? 'mysql' : 'postgres'} connections={reverse ? mysql : postgres} disabled={locked} value={source}
        change={next => { changeEndpoint(source, next, setSource); setNewName(undefined); }}/>
      <CompareEndpoint label={reverse ? text.postgresTarget : text.target} dialect={reverse ? 'postgres' : 'mysql'} connections={reverse ? postgres : mysql} disabled={locked} value={target} showTable={!creating}
        change={next => changeEndpoint(target, next, setTarget)}/>
    </div>
    {creating && <div className="schema-compare-pair-form">
      {reverse && <Field label={text.targetSchema}><select aria-label={text.targetSchema} value={schema} disabled={locked || !schemas.length} onChange={event => {
        resetSuggestions(); setSchema(event.target.value);
      }}>
        <option value="">—</option>{schemas.map(name => <option key={name}>{name}</option>)}
      </select></Field>}
      <Field label={text.targetTableName}><input aria-label={text.targetTableName} value={freshName} disabled={locked} onChange={event => setNewName(event.target.value)}/></Field>
    </div>}
    <div className="inline-field">
      <button type="button" disabled={locked || !canAdd} onClick={addPair}>{text.add}</button>
      <button type="button" disabled={locked || !canSuggest} onClick={() => loadSuggestions(suggestions?.mode, suggestions?.schema)}>
        {suggestions ? text.refreshSuggestions : text.suggestPairs}</button>
      {hasCreations && <button type="button" disabled={locked} onClick={includeParents}>{text.includeParents}</button>}
      {!!pairs.length && !routeDraft && <button type="button" disabled={locked} onClick={() => {
        setError(''); setPairNotice('');
        setRouteDraft({ source: { ...scope(source), table: '' }, target: { ...scope(target), table: '' } });
      }}>{text.rebindRoute}</button>}
    </div>
    {routeDraft && <fieldset disabled={busy} className="schema-compare-results"><legend>{text.rebindRoute}</legend>
      <div className="schema-compare-endpoints">
        <CompareEndpoint label={text.rebindSource} dialect={reverse ? 'mysql' : 'postgres'} connections={reverse ? mysql : postgres}
          disabled={busy} value={routeDraft.source} showTable={false}
          change={next => { setRouteDraft({ ...routeDraft, source: next }); setError(''); }}/>
        <CompareEndpoint label={text.rebindTarget} dialect={reverse ? 'postgres' : 'mysql'} connections={reverse ? postgres : mysql}
          disabled={busy} value={routeDraft.target} showTable={false}
          change={next => { setRouteDraft({ ...routeDraft, target: next }); setError(''); }}/>
      </div>
      <div className="inline-field">
        <button type="button" disabled={!canRebind} onClick={rebindRoute}>{text.checkRoute}</button>
        <button type="button" onClick={() => { setRouteDraft(undefined); setError(''); }}>{text.cancelRoute}</button>
      </div>
      <ErrorBox message={error}/>
    </fieldset>}
    {pairNotice && <p role="status">{pairNotice}</p>}
    {suggestions && <fieldset disabled={locked} className="schema-compare-results"><legend>{text.suggestedPairs}</legend>
      {!dataOnly && <Field label={text.suggestionMode}><select aria-label={text.suggestionMode} value={suggestions.mode}
        onChange={event => loadSuggestions(event.target.value as Suggestions['mode'], suggestions.schema)}>
        {Object.entries(suggestionModes).filter(([value]) => !structureOnly || value !== 'create').map(([value, label]) =>
          <option key={value} value={value}>{structureOnly && value === 'current' ? structureText.currentPairType : label}</option>)}
      </select></Field>}
      {suggestions.schemas.length > 0 && <Field label={suggestionSchemaLabel}><select aria-label={suggestionSchemaLabel} value={suggestions.schema}
        onChange={event => loadSuggestions(suggestions.mode, event.target.value)}>
        {suggestions.allSchemas && <option value="">{text.suggestionAllSchemas}</option>}
        {suggestions.schemas.map(name => <option key={name}>{name}</option>)}
      </select></Field>}
      {!!listed.length && <Field label={text.filterPairs}><input type="search" aria-label={text.filterPairs} value={suggestionFilter}
        onChange={event => { setSuggestionFilter(event.target.value); setSuggestionPage(0); }}/></Field>}
      {listed.length > remaining && <p>{text.availablePairSlots(remaining)}</p>}
      {shown.length ? <ul>{shown.map(pair => <li key={pair.target}><label><input type="checkbox" checked={checkedSuggestions.has(pair.target)}
        disabled={!checkedSuggestions.has(pair.target) && selectedSuggestions.length >= remaining} onChange={event => {
          const next = new Set(checkedSuggestions);
          if (event.target.checked) next.add(pair.target); else next.delete(pair.target);
          setCheckedSuggestions(next);
        }}/>{pair.source} → {pair.target}{suggestions.mode !== 'current' && (!structureOnly || pair.destination !== 'append') &&
          ' · ' + pairMode(pair.destination)}</label></li>)}</ul> :
        <p>{suggestions.pairs ? text.noSuggestedPairs : text.suggestionChooseScope}</p>}
      {pageCount > 1 && <div className="inline-field">
        <button type="button" disabled={!page} onClick={() => setSuggestionPage(page - 1)}>{text.previousPairs}</button>
        <span>{text.pairPage(page + 1, pageCount)}</span>
        <button type="button" disabled={page + 1 >= pageCount} onClick={() => setSuggestionPage(page + 1)}>{text.nextPairs}</button>
      </div>}
      <div className="inline-field">
        <button type="button" disabled={!matching.length || checkedOutsideFilter.size + matching.length > remaining}
          onClick={() => setCheckedSuggestions(new Set([...checkedOutsideFilter, ...matching.map(pair => pair.target)]))}>{text.selectMatchingPairs}</button>
        <button type="button" disabled={!selectedSuggestions.length} onClick={() => setCheckedSuggestions(new Set())}>{text.clearSuggestedPairs}</button>
        <button type="button" disabled={!selectedSuggestions.length} onClick={addSuggestedPairs}>{text.addSuggestedPairs(selectedSuggestions.length)}</button>
        <button type="button" onClick={() => resetSuggestions()}>{text.dismissSuggestedPairs}</button>
      </div>
    </fieldset>}
    </>}
    {!!pairs.length && <fieldset className="schema-compare-results" disabled={locked}><legend>{text.slots}</legend>
      {!history && !structureOnly && (comparablePairs.length > 1 || comparablePairs.length > compareEntries.length) && <details>
        <summary>{text.compareTableScope(compareEntries.length, comparablePairs.length)}</summary>
        <fieldset><legend>{text.compareTableScopeLabel}</legend>
          <div className="cross-compare-key-fields">{comparablePairs.map(pair => <label key={pair.target}>
            <input type="checkbox" checked={!excludedCompareTargets.has(pair.target)} onChange={event => {
              const next = new Set(excludedCompareTargets);
              if (event.currentTarget.checked) next.delete(pair.target);
              else next.add(pair.target);
              setExcludedCompareTargets(next);
            }}/>{pair.source} → {pair.target}
          </label>)}</div>
          <div className="inline-field">
            <button type="button" disabled={compareEntries.length === comparablePairs.length}
              onClick={() => setExcludedCompareTargets(new Set())}>{text.compareTableSelectAll}</button>
            <button type="button" disabled={!compareEntries.length}
              onClick={() => setExcludedCompareTargets(new Set(comparablePairs.map(pair => pair.target)))}>{text.compareTableClear}</button>
          </div>
        </fieldset>
      </details>}
      {!structureOnly && comparablePairs.length > 1 && <button type="button" disabled={!primaryCompareKeys.size}
        onClick={chooseComparePrimaryKeys}>{text.compareUsePrimaryKeys}</button>}
      {transferOnly && (comparablePairs.length > 1 || creationPairs.length > 1) && <div className="schema-compare-pair-actions">
        <Field label={text.batchWriteMode}><select aria-label={text.batchWriteMode} value={currentBatchMode ?? ''}
          onChange={event => setBatchWriteMode(event.target.value ? event.target.value as MysqlPostgresTransferMode : undefined)}>
          <option value="">{text.chooseBatchWriteMode}</option>
          {comparablePairs.length > 1 && <optgroup label={text.batchExistingTables}>
            {existingWriteModes.map(mode => <option key={mode} value={mode}>{modeText[mode]}</option>)}
          </optgroup>}
          {creationPairs.length > 1 && <optgroup label={text.batchNewTables}>
            {newTableWriteModes.map(mode => <option key={mode} value={mode}>{modeText[mode]}</option>)}
          </optgroup>}
        </select></Field>
        <button type="button" disabled={!batchChangeCount} onClick={() => {
          if (currentBatchMode) changeWriteMode(batchPairs, currentBatchMode);
        }}>{text.applyBatchWriteMode(batchChangeCount)}</button>
      </div>}
      {pairs.map(pair => <details key={pair.target} open><summary>{pair.source} → {pair.target}{pair.destination !== 'append' &&
        ' · ' + (pair.referenceWhenUsed ? text.existingRead : pairMode(pair.destination))}</summary>
        {transferOnly && <Field label={text.targetMode}><select aria-label={pair.target + ' ' + text.targetMode} value={pair.destination}
          onChange={event => changeWriteMode([pair], event.target.value as MysqlPostgresTransferMode)}>
          {allowedPairModes(pair).map(mode => <option key={mode} value={mode}>{mode === 'reference' && pair.referenceWhenUsed ? text.existingRead : modeText[mode]}</option>)}
        </select></Field>}
        {crossTransferUsesKey(pair.destination) && <Field label={text.key}><select aria-label={pair.target + ' ' + text.key} value={pair.selectedKey ?? ''}
          onChange={event => updatePair(pair.target, { selectedKey: event.target.value || undefined })}>
          <option value="">{text.primary}</option>{pair.keys.map(key => <option key={key.name} value={key.name}
            disabled={key.columns.some(name => !pair.fields.some(field => field.target === name))}>{key.name} ({key.columns.join('、')})</option>)}
        </select></Field>}
        {pair.destination === 'replace' && <>
          <PostgresTransferReplacementScope scope={pair.replacement.scope} disabled={locked}
            onScopeChange={scope => updatePair(pair.target, { replacement: { ...pair.replacement, scope } })}/>
          {pair.replacement.scope === 'filtered' && <details><summary>{replacementText.targetFilter}</summary>
            <CrossEngineFilterPanel columns={pair.targetColumns} value={pair.replacement.filter} disabled={locked} applyOnInputEnter
              onChange={filter => updatePair(pair.target, { replacement: { ...pair.replacement, filter } })}/>
          </details>}
        </>}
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
        {!structureOnly && comparablePairs.includes(pair) && pair.fields.some(field => field.target) && <details>
          <summary>{pair.compareKey?.length ? text.selectedCompareKey(pair.compareKey) : text.compareKey}</summary>
          <p>{text.compareKeyHint}</p>
          {!!pair.compareKeys.length && <Field label={text.compareTargetKey}><select aria-label={pair.target + ' ' + text.compareTargetKey}
            value={pair.compareKeys.find(key => key.columns.length === pair.compareKey?.length &&
              key.columns.every((name, index) => name === pair.compareKey?.[index]))?.name ?? ''}
            onChange={event => {
              const key = pair.compareKeys.find(item => item.name === event.currentTarget.value);
              if (!key || mappedKey(pair, key)) updatePair(pair.target, { compareKey: key?.columns });
            }}>
            <option value="">{text.compareChooseFields}</option>
            {pair.compareKeys.map(key => <option key={key.name} value={key.name} disabled={!mappedKey(pair, key)}>
              {text.compareTargetKeyOption(key.name, key.columns, key.primary)}
            </option>)}
          </select></Field>}
          <div className="cross-compare-key-fields">{pair.fields.filter(field => field.target).map(({ source, target }) => <label key={target}>
            <input type="checkbox" checked={pair.compareKey?.includes(target) ?? false} onChange={event => {
              const previous = pair.compareKey ?? [];
              updatePair(pair.target, { compareKey: event.target.checked ? [...previous, target] : previous.filter(name => name !== target) });
            }}/>{source} → {target}
          </label>)}</div>
        </details>}
        {!history && !structureOnly && (crossTransferReadsRows(pair.destination) || pair.referenceWhenUsed) && <details><summary>{text.filter}</summary>
          <CrossEngineFilterPanel columns={pair.fields.map(field => field.source)} value={pair.sourceFilter} disabled={locked}
            onChange={sourceFilter => updatePair(pair.target, { sourceFilter })}/>
        </details>}
        {!history && !structureOnly && comparablePairs.includes(pair) && pair.destination !== 'replace' && <details><summary>{text.compareTargetFilter}</summary>
          <CrossEngineFilterPanel columns={pair.targetColumns} value={pair.compareTargetFilter ?? emptyFilter} disabled={locked}
            onChange={compareTargetFilter => updatePair(pair.target, { compareTargetFilter })}/>
        </details>}
        {!structureOnly && comparablePairs.length > 1 && comparablePairs.includes(pair) && <button type="button"
          aria-label={text.compareSingleTable + ' ' + pair.target} onClick={() => compare([pair])}>{text.compareSingleTable}</button>}
        {!history && <button type="button" aria-label={text.remove + ' ' + pair.target} onClick={() => {
          invalidate(); setPairs(current => current.filter(item => item.target !== pair.target));
          if (excludedCompareTargets.has(pair.target)) {
            const next = new Set(excludedCompareTargets); next.delete(pair.target); setExcludedCompareTargets(next);
          }
        }}>{text.remove}</button>}
      </details>)}
    </fieldset>}
    {structureRun && <div ref={structureResult} tabIndex={-1}><CrossEngineStructureResults key={structureRun.request.taskId} result={structureRun.result} locked={locked}
      chosen={structureRun.selected} refreshRequired={!!structureRun.refreshRequired} onRefresh={refreshStructureComparison}
      onChoose={selected => setStructureRun(current => current?.request === structureRun.request && !current.refreshRequired ? { ...current, selected } : current)}
      targetDatabase={structureRun.request.target.database}
      direction={text.comparisonDirection(describeEndpoint(structureRun.request.source), describeEndpoint(structureRun.request.target))}
      reverseScope={crossEngineStructureReverseScope(structureRun.request)} onReverse={reverseStructureComparison}
      onOriginal={structureRun.derived && !dataOnly ? compareStructure : undefined} originalLabel={structureOnly ? structureText.recompare : undefined}
      onClose={() => setStructureRun(undefined)} onSave={exportStructureSql} onSaveReport={exportStructureReport}
      onApply={applyStructure} onBatchApply={applyStructureBatch}/></div>}
    {structureRun?.request.tables.some(pair => pair.create) && pairs.some(pair => pair.destination === 'create') &&
      <p>{structureText.creationRequiresTransfer}</p>}
    {structureStatus && <div role="status">{structureStatus}</div>}
    {structureApplied && <div role="status">{structureApplied.message}</div>}
    {structureBatch && <section className="schema-compare-results" aria-label={structureText.batchReceipt}>
      <p role="status">{structureBatch.result.outcome === 'verified' ? structureText.batchVerified(structureBatch.result.tables.length)
        : receiptText[structureBatch.result.outcome]}</p>
      {structureBatch.result.stopped && <p role="alert">{structureBatch.result.stopped.tableIndex !== undefined &&
        <><strong>{structureBatch.targets[structureBatch.result.stopped.tableIndex]}</strong>{' '}</>}{structureBatch.result.stopped.reason}</p>}
      <table><thead><tr><th>{receiptText.table}</th><th>{receiptText.state}</th></tr></thead>
        <tbody>{structureBatch.result.tables.map(row => <tr key={row.tableIndex}>
          <th scope="row">{structureBatch.targets[row.tableIndex]}</th><td>{receiptText.stages[row.stage]}
            {row.changes?.renamedColumns && <div>{structureText.renamedColumns(row.changes.renamedColumns)}</div>}
            {row.changes?.reorderedColumns && <div>{structureText.reorderedColumns}</div>}
            {row.changes?.converted && <div>{structureText.converted(row.changes.converted)}</div>}
            {row.changes?.droppedColumns && <div>{structureText.droppedColumns(row.changes.droppedColumns)}</div>}
            {row.changes?.droppedIndexes && <div>{structureText.droppedIndexes(row.changes.droppedIndexes)}</div>}
            {row.changes?.droppedForeignKeys && <div>{structureText.droppedForeignKeys(row.changes.droppedForeignKeys)}</div>}
            {row.changes?.droppedChecks && <div>{structureText.droppedChecks(row.changes.droppedChecks)}</div>}</td>
        </tr>)}</tbody>
      </table>
    </section>}
    {structureFollowUp && <div className="schema-compare-pair-actions">
      {!!structureFollowUp.request.tables.length && <button type="button" disabled={locked}
        onClick={() => compareStructureReceipt(structureFollowUp)}>{structureText.compareAfterSync}</button>}
      {!!structureFollowUp.omitted && <p>{structureText.compareAfterSyncOmitted(structureFollowUp.omitted)}</p>}
      {dataAfterStructure && !!dataAfterStructure.request.tables.length && <button type="button" disabled={locked}
        onClick={() => compareDataAfterStructure(dataAfterStructure)}>{text.compareDataAfterStructure}</button>}
      {dataAfterStructure && !!dataAfterStructure.omitted.length && <details>
        <summary>{text.compareDataAfterStructureOmitted(dataAfterStructure.omitted.length)}</summary>
        <ul>{dataAfterStructure.omitted.map(({ source, target, reason }) => <li key={target}>
          {source} → {target} · {text.compareDataAfterStructureOmittedReason[reason]}
        </li>)}</ul>
      </details>}
    </div>}
    {comparisonRun && comparison && <section className="schema-compare-results" aria-label={text.comparisonTitle}>
      <p role="status">{comparisonHasDifferences ? text.comparisonDifferent : text.comparisonEqual}</p>
      <p>{text.comparisonDirection(describeEndpoint(comparisonRun.request.source), describeEndpoint(comparisonRun.request.target))}</p>
      <p>{text.comparisonScope}</p>
      <div className="schema-compare-pair-actions">
        {!history && comparison.tables.length > 1 && <Field label={text.reverseCompareScope}>
          <select aria-label={text.reverseCompareScope} disabled={locked} value={reverseScope} onChange={event => setReverseScope(event.target.value)}>
            {canReverseBatch && <option value="">{text.reverseCompareAll}</option>}
            {comparison.tables.map((table, index) => <option key={table.target} value={index}>{table.source} → {table.target}</option>)}
          </select>
        </Field>}
        {dataOnly && !history && <button type="button" disabled={locked} onClick={() => continueToTransfer(comparisonRun.request)}>
          {text.continueComparisonResultTransfer}</button>}
        {!history && <button type="button" disabled={locked} onClick={() => compareStructureFromData()}>{text.compareStructureFromData}</button>}
        <button type="button" disabled={locked} onClick={refreshDataComparison}>{text.refreshComparison}</button>
        {!history && <button type="button" disabled={locked} onClick={reverseComparison}>{text.reverseCompare}</button>}
        <button type="button" disabled={locked || !comparison.snapshotId} onClick={() => exportComparisonReport()}>{reportText.save}</button>
      </div>
      {!history && !canReverseBatch && <p>{text.reverseCompareSingle}</p>}
      {syncableTableCount > 0 && <><p>{text.compareSyncHint}</p>
        {syncableTableCount > 1 && comparison.snapshotId && <div hidden={reviewingSelection}>
          <CrossEngineCompareBatchSelection key={comparison.snapshotId} tables={comparison.tables} selected={selectedChanges} locked={locked}
            feedback={batchSelectionFeedback} onAdjust={adjustBatchChanges} onScopeChange={() => setBatchSelectionFeedback(undefined)}/>
        </div>}
        <div className="schema-compare-pair-actions">
          <span>{text.compareSyncSelected(selectedChanges.size, crossEngineSyncLimit)}</span>
          <button type="button" disabled={locked || !reviewingSelection && !selectedChanges.size}
            onClick={() => setReviewingSelection(!reviewingSelection)}>{reviewingSelection ? reviewText.returnToMatches : reviewText.review}</button>
          <button type="button" disabled={locked || !selectedChanges.size} onClick={reviewChanges}>{text.compareSyncPreview}</button>
        </div></>}
      <table><thead><tr><th>{text.table}</th><th>{text.equalRows}</th><th>{text.sourceOnlyRows}</th><th>{text.targetOnlyRows}</th>
        {comparisonHasKeys && <th>{text.changedRows}</th>}
        {comparisonHasDifferences && <th>{text.differenceDetails}</th>}</tr></thead><tbody>
        {comparison.tables.map((table, index) => <tr key={table.target}><th scope="row">{table.source} → {table.target}
          {table.compareKey && <div>{text.selectedCompareKey(table.compareKey)}</div>}
          {table.canSync && !!table.readOnlyFields?.length && <small>{text.generatedCompareScope}</small>}
          {!history && table.compareKey && !table.canSync && <small>{text.compareSyncUnavailable[table.syncUnavailable ?? 'target-identity']}</small>}</th>
          <td>{table.equal}</td><td>{table.sourceOnly}</td><td>{table.targetOnly}</td>
          {comparisonHasKeys && <td>{table.changed ?? '—'}</td>}
          {comparisonHasDifferences && <td>{!!(table.sourceOnly || table.targetOnly || table.changed) && <button type="button" disabled={locked}
            aria-expanded={comparisonTable === index} onClick={() => setComparisonTable(comparisonTable === index ? undefined : index)}>
            {text.openDifferences}</button>}</td>}</tr>)}
      </tbody></table>
    </section>}
    {comparison?.snapshotId && comparisonTable !== undefined && <div hidden={reviewingSelection}><CrossEngineCompareDetails key={`${comparison.snapshotId}/${comparisonTable}`}
      snapshotId={comparison.snapshotId} tableIndex={comparisonTable} table={comparison.tables[comparisonTable]} locked={locked}
      selected={selectedChanges} fillResult={fillResult?.tableIndex === comparisonTable ? fillResult : undefined} onSelect={selectChange}
      onFill={(side, search, onlyChangedField) => fillChanges(comparisonTable, side, search, onlyChangedField)}
      onClear={side => clearChanges(comparisonTable, side)}
      onExport={() => exportComparisonReport({ tableIndex: comparisonTable })}
      onExportFiltered={(side, search) => exportComparisonReport({ tableIndex: comparisonTable, scope: { mode: 'filtered', side, ...search } })}
      onCompareStructure={history ? undefined : () => compareStructureFromData(comparisonTable)}
      onClose={() => setComparisonTable(undefined)}/></div>}
    {comparison?.snapshotId && reviewingSelection && <CrossEngineSelectedDiffReview snapshotId={comparison.snapshotId}
      tables={comparison.tables} selected={selectedChanges} locked={locked} onRemove={row => selectChange(row, false)}
      onUpdate={row => selectChange(row, true)}
      onExport={() => exportComparisonReport({ scope: { mode: 'selected', rows: [...selectedChanges.values()] } })}/>}
    {reportStatus && <p role="status">{reportStatus}</p>}
    {preview && <section className="schema-compare-results" aria-label={syncPreview ? text.compareSyncPreview : generalTransfer ? text.previewTransfer : text.previewTitle}>
      <p>{syncRoute ? (syncDeletes ? text.compareSyncDeleteScope : text.compareSyncScope)(describeEndpoint(syncRoute.target)) :
        generalTransfer ? text.sourceRows(preview.records) : text.totalRows(preview.records)}</p>
      {mixedMysql && !syncPreview && <p>{text.mixedMysqlTransfer}</p>}
      <table><thead><tr><th>{text.table}</th><th>{syncPreview || generalTransfer ? text.sourceCount : text.rows}</th><th>{text.defaults}</th>
        {showDeletionCount && <th>{text.replacementTitle}</th>}{(hasKeyed || syncPreview) && <th>{text.keyPreview}</th>}</tr></thead><tbody>
        {preview.tables.map(table => <tr key={table.target}><td>{table.source} → {table.target}</td><td>{table.referenceOnly ? text.reference : table.records}</td><td>{table.defaultFields.join('、')}</td>
          {showDeletionCount && <td>{table.deleted ?? table.replacement?.deleted}</td>}
          {(hasKeyed || syncPreview) && <td>{table.matching && `${table.matching.key} · ${text.keyCounts(table.matching.counts)}`}
            {table.matching?.updateFields?.length ? <details>
              <summary>{text.syncUpdateFields(table.matching.updateFields.length)}</summary>
              <ul>{table.matching.updateFields.map(field => <li key={field}><code>{field}</code></li>)}</ul>
            </details> : null}
          </td>}</tr>)}
      </tbody></table>
      {preview.tables.map(table => table.creation && <div key={table.target}>
        {!!table.creation.notes.length && <ul>{table.creation.notes.map((note, index) => <li key={index}>{note}</li>)}</ul>}
        <details><summary>{text.creationPreview} · {table.target}</summary><pre>{table.creation.statements.join(';\n\n') + ';'}</pre></details>
      </div>)}
      {syncPreview && <StructureScriptExport key={preview.previewId} text={dataSyncSqlReviewZh} disabled={locked}
        save={() => invoke('dataSync.exportSqlReview', { mode: 'cross-engine', previewId: preview.previewId })}/>}
      {preview.confirmation && <Field label={text.replaceConfirmation}>
        <p>{syncDeletes ? text.compareSyncDeleteHint : text.replaceConfirmationHint} <code>{preview.confirmation}</code></p>
        <input aria-label={text.replaceConfirmation} value={confirmation} autoComplete="off" disabled={locked}
          onChange={event => setConfirmation(event.target.value)}/>
      </Field>}
    </section>}
    {result?.status === 'committed' && <div role="status">{text.committed} · {receipt?.followUp?.kind === 'sync' && resultDeleted ?
      text.compareSyncWritten(result.tables.reduce((sum, item) => sum + item.records, 0), resultDeleted) : result.tables.some(table => table.created) ?
      text.created(result.tables.filter(table => table.created).length, result.tables.reduce((sum, item) => sum + item.records, 0)) : generalTransfer || receipt?.followUp?.kind === 'sync' ?
      text.written(result.tables.reduce((sum, item) => sum + item.records, 0)) : text.totalRows(result.tables.reduce((sum, item) => sum + item.records, 0))}
      {result.tables.filter((table): table is typeof table & { counts: FileImportConflictCounts } => !!table.counts)
        .map(table => <div key={table.target}>{table.target} · {text.keyCounts(table.counts)}</div>)}
      {result.tables.filter(table => table.deleted !== undefined).map(table =>
        <div key={table.target}>{table.target} · {text.replacementRows(table.deleted ?? 0, table.records)}</div>)}</div>}
    {result?.status === 'committed' && receipt?.followUp && <button type="button" disabled={locked} onClick={compareReceipt}>
      {receipt.followUp.kind === 'sync' ? text.compareRemaining : text.compareTransferred}</button>}
    {result?.status === 'incomplete' && <p role="status">{text.mixedMysqlPublished(result.created)}</p>}
    {result && canRefreshCreated && <button type="button" disabled={locked} onClick={() => {
      void runPairRead((nextTaskId, current) => refreshCreatedPairs(result, nextTaskId, current))
        .catch(reason => { if (alive.current) setError(errorMessage(reason)); });
    }}>{text.refreshCreated}</button>}
    {!editingRoute && !profileReuse && <ErrorBox message={error || result?.message || ''}/>}
  </div><footer className="modal-footer">
    <button type="button" disabled={busy} onClick={close}>{history ? dataCompareBatchZh.returnToReceiptBinding : text.close}</button>
    {task && <button type="button" onClick={cancel}>{text.cancel}</button>}
    {(structureOnly || transferOnly && !!pairs.length) && <button type="button" disabled={locked || !pairs.length} onClick={compareStructure}>{structureText.compare}</button>}
    {structureOnly && <button type="button" disabled={locked || !pairs.length} onClick={() => continueToTransfer()}>{structureText.continueToTransfer}</button>}
    {dataOnly && !history && <button type="button" disabled={locked || !compareEntries.length}
      onClick={() => continueToTransfer()}>{text.continueComparisonTransfer}</button>}
    {!structureOnly && (dataOnly || !!comparablePairs.length) && <button type="button" disabled={locked || !compareEntries.length}
      onClick={() => compare(compareEntries)}>{dataOnly ? text.compareData : text.compareTarget}</button>}
    {transferOnly && <button type="button" disabled={locked || !hasCreations && !existingPairs.length} onClick={review}>{busy ? text.working : generalTransfer ? text.previewTransfer : text.preview}</button>}
    {preview && <button type="button" className="primary" disabled={locked || !!preview.confirmation && confirmation !== preview.confirmation ||
      !preview.records && !hasCreations && !preview.tables.some(table => table.replacement?.deleted || table.deleted)}
      onClick={apply}>{syncPreview ? text.compareSyncApply : preview.confirmation ? text.applyReplace : generalTransfer ? text.applyTransfer : text.apply}</button>}
  </footer></Modal>;
}
