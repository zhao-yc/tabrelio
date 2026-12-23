import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { SqliteConnectionProfile } from '../../shared/contracts';
import type { SqliteColumnsInspectOutput, SqliteColumnsPreviewOutput, SqliteColumnsSelection, SqliteStructureCopy } from '../../shared/sqliteColumns';
import type { SqliteTableRebuildPreviewInput, SqliteTableRebuildPreviewOutput } from '../../shared/sqliteTableRebuild';
import { dataCompareProfileLimits, sqliteStructureBatchConfigurationSchema, type DataCompareProfileSummary,
  type SqliteStructureBatchConfiguration, type SqliteStructureSavedColumnPair } from '../../shared/dataCompareProfiles';
import { sqliteNewTableCopyDataSchema, sqliteTableCopyBatchLimit as limit, sqliteTableCopyDraftSchema, sqliteTableCopyParentLimit, type SqliteTableCopyParentPair,
  type SqliteTableCreateOutcome, type SqliteTableCreatePreviewOutput, type SqliteTransferCatalogueObject, type SqliteTransferDependencyObject, type SqliteTransferSourceFilter } from '../../shared/sqliteTableCreate';
import type { SqliteIndexesPreviewOutput, SqliteIndexesTarget } from '../../shared/sqliteIndexes';
import { bindSqliteTriggerDefinition, sqliteTriggerBatchLimit, type SqliteObjectsAcknowledgement, type SqliteObjectsAction,
  type SqliteObjectsOutcome, type SqliteObjectsPreviewOutput, type SqliteObjectsTarget, type SqliteTriggerBatchItem } from '../../shared/sqliteObjects';
import { errorMessage, invoke, uid } from '../lib';
import { applySqliteStructureSync } from '../sqliteStructureSync';
import { sqliteStructureSyncObjectLimit } from '../../shared/sqliteStructureSync';
import { sqliteStructureBatchProfilesZh as profileText, sqliteStructureBatchZh as text, sqliteStructureCompareZh as common } from '../locales/sqliteStructureCompare.zh-CN';
import { structureDifferenceSearchZh as searchText } from '../locales/structureDifferenceSearch.zh-CN';
import { matchesStructureDifferenceName, structureDifferenceQuery } from '../structureDifferenceSearch';
import { compareSqliteIndexes, type SqliteIndexDifference } from '../sqliteStructureCompare';
import { compareSqliteColumns, selectSqlitePairedColumnAttribute, sqliteColumnStructureKey, sqlitePairedColumnNeedsRebuild,
  sqliteStructureColumnActions, sqliteStructureColumnAdditions, sqliteStructureColumnOrder, sqliteStructureColumnRebuildChanges,
  sqliteStructureColumnRenameChoices, sqliteStructureColumnRenames, type SqliteColumnDifference,
  type SqlitePairedColumnAttribute, type SqlitePairedColumnSelection } from '../sqliteStructureColumnsCompare';
import { compareSqliteChecks, type SqliteCheckDifference } from '../sqliteStructureChecksCompare';
import { compareSqliteUniques, type SqliteUniqueDifference } from '../sqliteStructureUniquesCompare';
import { compareSqlitePrimaryKey, type SqlitePrimaryKeyDifference } from '../sqliteStructurePrimaryKeyCompare';
import { compareSqliteForeignKeys, type SqliteForeignKeyDifference } from '../sqliteStructureForeignKeyCompare';
import { assertSqliteColumnsTargetAvailable } from '../sqliteColumnsAvailability';
import { assertSqliteTableRebuildTargetAvailable } from '../sqliteTableRebuildAvailability';
import { sqliteFilterDrafts, sqliteTableDraft } from '../sqliteTableBrowser';
import { compareSqliteTriggers, sameSqliteTriggerCatalogue, type SqliteTriggerDifference } from '../sqliteTriggerCompare';
import { currentStructureDataComparison, structureDataComparison } from '../structureDataCompare';
import { dataCompareBatchZh as dataText } from '../locales/dataCompareBatch.zh-CN';
import { StructureBackLabel } from './TransferStructure';
import { PairedDataCompareDialog } from './PairedDataCompareDialog';
import { assertSqliteObjectsTargetAvailable } from '../sqliteObjectsAvailability';
import { sqliteObjectsZh } from '../locales/sqliteObjects.zh-CN';
import { useWorkspace } from '../store';
import type { SqliteViewSyncScope } from '../sqliteViewStructureBindings';
import { collectSqliteTransferDependencies } from '../sqliteTransferDependencies';
import type { NamedProfileChange } from './NamedProfiles';
import { CompareNamedProfiles } from './CompareNamedProfiles';
import type { SqliteStructureSelection } from './SqliteStructureEndpoint';
import { StructureScriptExport } from './StructureScriptExport';
import { StructureCompareReportExport } from './StructureCompareReportExport';
import { useStructureBrowser } from './StructureReportBrowser';
import { useStructureBatchRenames } from './StructureBatchRenames';
import { useComparedRenames } from './ComparedStructure';
import { batchRenamesZh as renameText } from '../locales/structureBatchRenames.zh-CN';
import { sqliteColumnsLimits } from '../../shared/sqliteColumns';
import { useStructureFilePairs } from './StructureFilePairs';
import { useStructureRecheck } from './StructureRecheck';
import { bindStructureSelection } from '../structureReportSelection';
import { structureBrowserZh as browserText } from '../locales/structureReportBrowser.zh-CN';
import { structureCompareReportFormat } from '../../shared/structureCompareReport';
import { captureStructureCompareBatch, sqliteStructureReportRow, structureReportEndpoint } from '../structureCompareReport';
import { SqliteStructureColumnPair } from './SqliteStructureColumnPair';
import { TablePairPicker } from './TablePairPicker';
import type { TablePair } from '../tablePairRules';
import { SqliteTransferFilter, type SqliteTransferFilterDraft } from './SqliteTransferFilter';
import { ErrorBox, Field, Modal } from './ui';

export type SqliteStructurePair = { source: SqliteStructureSelection; target: SqliteStructureSelection };
type Directory = { scope: string; source: string[]; target: string[]; sourceViews: string[]; occupied: Set<string> };
type TargetChoice = string | { newTarget: string };
type Row = { source: string; target: string; createName: string; newTarget?: string; missing: boolean };
type NewTablePair = { source: string; name: string };
type CopyDataSetting = 'structure' | SqliteTransferFilterDraft;
type CopyDataScope = { mode: 'structure' | 'data'; sourceFilter?: SqliteTransferSourceFilter };
type CopyDataReview = { name: string; mode: 'structure' | 'all' | 'filtered'; conditions?: number }[];
type Difference = { tableChanged: boolean; columns: readonly SqliteColumnDifference[]; sourceOrder: string[]; targetOrder: string[];
  checks: SqliteCheckDifference[]; uniques: SqliteUniqueDifference[]; primary: SqlitePrimaryKeyDifference[]; foreign: SqliteForeignKeyDifference[]; indexes: SqliteIndexDifference[]; triggers: SqliteTriggerDifference[] };
type TableWriter = 'indexes' | 'columns' | 'rebuild';
type Writer = TableWriter | 'triggers';
type SelectionWriter = typeof differenceWriters[number];
type BrowserChoice = { writer: Exclude<SelectionWriter, 'order'>; id: string };
type DifferenceFilter = SelectionWriter | 'all';
type DifferenceSelection = Partial<Record<SelectionWriter, Map<string, Set<string>>>> & {
  pairedAttributes?: ReadonlyMap<string, SqlitePairedColumnSelection>;
};
type Preview = { kind: 'create'; data: SqliteTableCreatePreviewOutput; pairs: NewTablePair[]; copyData?: CopyDataReview } |
  { kind: 'indexes'; data: SqliteIndexesPreviewOutput; catalogues: string[] } |
  { kind: 'columns'; data: SqliteColumnsPreviewOutput; catalogues: string[]; createdPairs?: NewTablePair[]; copyData?: CopyDataReview } |
  { kind: 'rebuild'; data: SqliteTableRebuildPreviewOutput; catalogues: string[]; createdPairs?: NewTablePair[]; copyData?: CopyDataReview } |
  { kind: 'triggers'; data: SqliteObjectsPreviewOutput; catalogues: string[] };
type Job = { scope: string; taskId?: string; cancelled: boolean };
const pageSize = 40;
// 字段顺序依赖已选的新增字段，因此放在其它差异之后计算。
const differenceWriters = ['columns', 'checks', 'uniques', 'primary', 'foreign', 'indexes', 'triggers', 'order'] as const;
const fold = (name: string) => name.replace(/[A-Z]/g, letter => letter.toLowerCase());
const releaseCommand = { indexes: 'sqlite.indexes.release', columns: 'sqlite.columns.release',
  rebuild: 'sqlite.tableRebuild.release', triggers: 'sqlite.objects.release' } as const;
const releaseCatalogue = (writer: Writer, catalogueId: string) => invoke(releaseCommand[writer], { catalogueId }).catch(() => {});
const profileScope = { family: 'sqlite', area: 'structure' } as const;
const listProfiles = () => invoke('dataCompareProfiles.list', profileScope);
const connectionScope = (source: string, target: string, versions: Readonly<Record<string, number>>) =>
  JSON.stringify([source, versions[source] ?? 0, target, versions[target] ?? 0]);

function mutateProfiles(input: NamedProfileChange<SqliteStructureBatchConfiguration>) {
  if (input.kind === 'delete') return invoke('dataCompareProfiles.mutate', { ...profileScope, ...input });
  const { profile: { name, options: configuration }, ...change } = input;
  return invoke('dataCompareProfiles.mutate', { ...profileScope, ...change, profile: { name, configuration } });
}

async function releasePreview(preview: Preview) {
  const previewId = preview.data.previewId;
  if (preview.kind === 'create') await invoke('sqlite.tableCreate.release', { previewId }).catch(() => {});
  else {
    await invoke(releaseCommand[preview.kind], { previewId }).catch(() => {});
    await Promise.all(preview.catalogues.map(id => releaseCatalogue(preview.kind, id)));
  }
}

async function readObjects(connectionId: string) {
  const items = await invoke('metadata.objects', { connectionId, database: 'main', tableDetails: true });
  return {
    ordinary: items.filter(item => item.kind === 'table' && (item.details?.relation === 'rowid' || item.details?.relation === 'withoutRowid')).map(item => item.name),
    views: items.filter(item => item.kind === 'view').map(item => item.name),
    occupied: new Set(items.filter(item => item.kind === 'table' || item.kind === 'view').map(item => fold(item.name))),
  };
}

async function readDirectory(source: string, target: string, scope: string): Promise<Directory> {
  const left = readObjects(source);
  const [sourceObjects, targetObjects] = await Promise.all([left, source === target ? left : readObjects(target)]);
  return { scope, source: sourceObjects.ordinary, target: targetObjects.ordinary, sourceViews: sourceObjects.views, occupied: targetObjects.occupied };
}

async function readTransferCatalogue(connectionId: string, taskId: string): Promise<SqliteTransferCatalogueObject[]> {
  const result = await invoke('sqlite.tableTransfer.dependencies', { connectionId, taskId, purpose: 'catalogue' });
  if (result.purpose !== 'catalogue') throw Error(text.changed);
  return result.entries;
}

async function readDependencies(connectionId: string, taskId: string, objects: SqliteTransferDependencyObject[]) {
  const result = await invoke('sqlite.tableTransfer.dependencies', { connectionId, taskId, purpose: 'references', objects });
  if (result.purpose !== 'references') throw Error(text.changed);
  return result.entries;
}

async function readColumns(endpoint: SqliteStructureSelection, nextTask: () => string, keep?: (catalogue: SqliteColumnsInspectOutput) => void) {
  const result = await invoke('sqlite.columns.inspect', { ...endpoint, database: 'main', taskId: nextTask() });
  if (keep) keep(result);
  else await invoke('sqlite.columns.release', { catalogueId: result.catalogueId });
  return result;
}

/** 只接受当前仍然一侧独有的两个准确字段，避免旧方案在新表结构上改变动作。 */
function invalidColumnPairs(columns: readonly SqliteColumnDifference[], pairs: ReadonlyMap<string, string>) {
  const { sources, targets } = sqliteStructureColumnRenameChoices(columns);
  const available = new Set(targets);
  return [...pairs].filter(([source, target]) => !sources.has(source) || !available.has(target));
}

async function readInvalidColumnPair(pair: SqliteStructurePair, mappings: ReadonlyMap<string, string>, nextTask: () => string) {
  const source = await readColumns(pair.source, nextTask);
  const target = await readColumns(pair.target, nextTask);
  return invalidColumnPairs(compareSqliteColumns(source, target), mappings)[0];
}

/** 逐个领取并释放只读目录，汇总沿用单表界面对字段、显式索引及触发器的语义。 */
async function comparePair(pair: SqliteStructurePair, nextTask: () => string, keepTarget?: (catalogue: SqliteColumnsInspectOutput) => void,
  parentTables?: ReadonlyMap<string, string>, newParentTables?: ReadonlyMap<string, SqliteTableCopyParentPair>): Promise<Difference> {
  async function indexes(endpoint: SqliteStructureSelection) {
    const result = await invoke('sqlite.indexes.inspect', { ...endpoint, database: 'main', taskId: nextTask(), includeStructure: true });
    await invoke('sqlite.indexes.release', { catalogueId: result.catalogueId });
    return result;
  }
  const leftIndexes = await indexes(pair.source), leftColumns = await readColumns(pair.source, nextTask);
  const rightIndexes = await indexes(pair.target), rightColumns = await readColumns(pair.target, nextTask, keepTarget);
  // 两类目录由独立读取获得。重建同名索引时表 SQL 可以保持原样，所以也需核对显式索引原文。
  const consistent = (indexCatalogue: typeof leftIndexes, columnCatalogue: typeof leftColumns) => {
    const indexes = indexCatalogue.indexes.filter(item => item.origin === 'c').map(({ name, sql }) => [name, sql]);
    const definitions = columnCatalogue.relatedObjects.filter(item => item.type === 'index' &&
      item.table === columnCatalogue.target.table && item.sql !== null).map(({ name, sql }) => [name, sql]);
    const triggers = columnCatalogue.relatedObjects.flatMap(item => item.type === 'trigger' && item.sql &&
      fold(item.table) === fold(columnCatalogue.target.table) ? [{ name: item.name, sql: item.sql }] : []);
    return indexCatalogue.structure?.tableSql === columnCatalogue.tableSql && JSON.stringify(indexes) === JSON.stringify(definitions) &&
      JSON.stringify(indexCatalogue.structure?.triggers) === JSON.stringify(triggers);
  };
  if (!consistent(leftIndexes, leftColumns) || !consistent(rightIndexes, rightColumns)) throw Error(text.changed);
  const columnDifferences = compareSqliteColumns(leftColumns, rightColumns, true);
  const additions = sqliteStructureColumnAdditions(columnDifferences);
  const addable = additions.map(column => column.name);
  const plainAdditions = additions.filter(column => !('generation' in column)).map(column => column.name);
  const foreign = compareSqliteForeignKeys(leftColumns, rightColumns, parentTables, { columns: addable, parents: newParentTables });
  return { tableChanged: leftColumns.tableSql !== rightColumns.tableSql, columns: columnDifferences,
    sourceOrder: leftColumns.columns.map(column => column.name), targetOrder: rightColumns.columns.map(column => column.name),
    checks: compareSqliteChecks(leftColumns, rightColumns, addable), uniques: compareSqliteUniques(leftColumns, rightColumns, addable),
    primary: compareSqlitePrimaryKey(leftColumns, rightColumns, plainAdditions), foreign,
    indexes: compareSqliteIndexes(leftIndexes, rightIndexes, addable), triggers: compareSqliteTriggers(leftIndexes, rightIndexes) };
}

type Selection<Action> = { catalogueId: string; actions: Action[] };
type TableChanges = { pair: SqliteStructurePair; columns: SqliteColumnDifference[]; columnOrder?: string[]; checks: SqliteCheckDifference[]; uniques: SqliteUniqueDifference[]; primary: SqlitePrimaryKeyDifference[]; foreign: SqliteForeignKeyDifference[]; indexes: SqliteIndexDifference[]; triggers: SqliteTriggerDifference[] };

const hasColumnSelection = (group: TableChanges) => !!(group.columnOrder || group.columns.length || group.checks.length || group.uniques.length || group.primary.length || group.foreign.length);
const selectableColumn = (column: SqliteColumnDifference) => !!(column.action || column.rebuild || column.addition);

/** 附带属性仅随仍被勾选的重命名有效。重新配对或清除字段时一起清除。 */
function retainPairedAttributes(picked: DifferenceSelection, columns: DifferenceSelection['columns']) {
  const kept = new Map<string, SqlitePairedColumnSelection>();
  for (const [table, fields] of picked.pairedAttributes ?? []) {
    const selected = columns?.get(table);
    const names = new Map([...fields].filter(([name]) => selected?.has(name)));
    if (names.size) kept.set(table, names);
  }
  return kept.size ? kept : undefined;
}

/** 批选和重新比较都沿用逐项勾选的有效差异。 */
function selectableItems(writer: Exclude<SelectionWriter, 'order'>, difference: Difference, includeRemoval: boolean) {
  switch (writer) {
    case 'columns':
      return difference.columns.filter(column => selectableColumn(column) && (includeRemoval || column.action?.kind !== 'drop'));
    case 'indexes':
      return difference.indexes.filter(index => index.actions.length && (includeRemoval || index.source));
    case 'triggers':
      return difference.triggers.filter(trigger => trigger.action && (includeRemoval || trigger.action !== 'drop'));
    case 'checks': case 'uniques': case 'primary': case 'foreign':
      return difference[writer].filter(item => item.edit && (includeRemoval || item.edit.kind !== 'remove'));
  }
}

const differenceKey = (item: { name: string } | { key: string }) => 'key' in item ? item.key : item.name;

function selectableDifferences(writer: SelectionWriter, table: string, difference: Difference,
  columns: ReadonlySet<string> | undefined, includeRemoval: boolean): string[] {
  if (writer !== 'order') return selectableItems(writer, difference, includeRemoval).map(differenceKey);
  const selected = difference.columns.filter(column => columns?.has(column.name));
  return sqliteStructureColumnOrder(difference.sourceOrder, difference.targetOrder, sqliteStructureColumnAdditions(selected)) ? [table] : [];
}

/** 搜索只投影差异清单。原报告和字段顺序仍用于生成预览并核对依赖。 */
function searchDifferences(difference: Difference, query: string, category: DifferenceFilter): Difference {
  const includes = (writer: SelectionWriter, ...names: (string | undefined)[]) =>
    (category === 'all' || category === writer) && matchesStructureDifferenceName(query, ...names);
  return { ...difference,
    columns: difference.columns.filter(row => includes('columns', row.name, row.action?.kind === 'rename' ? row.action.name : undefined)),
    indexes: difference.indexes.filter(row => includes('indexes', row.name, ...[...(row.source?.keys ?? []), ...(row.target?.keys ?? [])]
      .map(item => item.name ?? undefined))),
    triggers: difference.triggers.filter(row => includes('triggers', row.name)),
    checks: difference.checks.filter(row => includes('checks', row.name)),
    uniques: difference.uniques.filter(row => includes('uniques', row.name)),
    primary: difference.primary.filter(row => includes('primary', row.name)),
    foreign: difference.foreign.filter(row => includes('foreign', row.name, row.requiredParent?.source, row.requiredParent?.target)),
  };
}

function orderMatches(table: string, query: string, category: DifferenceFilter): boolean {
  return !query || (category === 'all' || category === 'order') &&
    matchesStructureDifferenceName(query, table, text.differenceCategories.order);
}

function withColumnPairs(differences: Map<string, Difference> | undefined, pairs: ReadonlyMap<string, ReadonlyMap<string, string>>) {
  if (!differences || !pairs.size) return differences;
  const result = new Map(differences);
  for (const [table, mappings] of pairs) {
    const entry = result.get(table);
    if (entry) result.set(table, { ...entry, columns: sqliteStructureColumnRenames(entry.columns, mappings) });
  }
  return result;
}

/** 字段顺序的选择针对实际目标顺序及增删后的结果，不能只按表名恢复。 */
function selectedOrderKey(difference: Difference, columns: ReadonlySet<string> | undefined) {
  const selected = difference.columns.filter(column => columns?.has(column.name));
  const order = sqliteStructureColumnOrder(difference.sourceOrder, difference.targetOrder, sqliteStructureColumnAdditions(selected));
  if (!order) return undefined;
  const drops = new Set(selected.flatMap(column => column.action?.kind === 'drop' ? [column.action.name] : []));
  return JSON.stringify([difference.targetOrder, order.filter(name => !drops.has(name))]);
}

/** 仅延续同一表配对下动作和定义都相同的勾选，顺序项使用重新确认过的字段选择。 */
function retainSelections(picked: DifferenceSelection, previous: Map<string, Difference> | undefined, fresh: Map<string, Difference> | undefined) {
  const retained: DifferenceSelection = {};
  let removed = 0;
  for (const writer of differenceWriters) {
    const tables = new Map<string, Set<string>>();
    for (const [table, keys] of picked[writer] ?? []) {
      if (!keys.size) continue;
      const before = previous?.get(table), after = fresh?.get(table), kept = new Set<string>();
      if (before && after) {
        if (writer === 'order') {
          const order = selectedOrderKey(before, picked.columns?.get(table));
          if (keys.has(table) && order && order === selectedOrderKey(after, retained.columns?.get(table))) kept.add(table);
        } else {
          const oldItems = new Map(selectableItems(writer, before, true).map(item => [differenceKey(item), item]));
          for (const item of selectableItems(writer, after, true)) {
            const key = differenceKey(item);
            if (keys.has(key) && JSON.stringify(item) === JSON.stringify(oldItems.get(key))) kept.add(key);
          }
        }
      }
      if (kept.size) tables.set(table, kept);
      removed += keys.size - kept.size;
    }
    if (tables.size) retained[writer] = tables;
  }
  return { retained: { ...retained, pairedAttributes: retainPairedAttributes(picked, retained.columns) }, removed };
}

function sameSelectedChecks(chosen: readonly SqliteCheckDifference[], latest: readonly SqliteCheckDifference[]) {
  const byKey = new Map(latest.map(item => [item.key, item]));
  return chosen.every(item => JSON.stringify(item) === JSON.stringify(byKey.get(item.key)));
}
function sameSelectedUniques(chosen: readonly SqliteUniqueDifference[], latest: readonly SqliteUniqueDifference[]) {
  const byKey = new Map(latest.map(item => [item.key, item]));
  return chosen.every(item => JSON.stringify(item) === JSON.stringify(byKey.get(item.key)));
}
function sameSelectedPrimary(chosen: readonly SqlitePrimaryKeyDifference[], latest: readonly SqlitePrimaryKeyDifference[]) {
  const byKey = new Map(latest.map(item => [item.key, item]));
  return chosen.every(item => JSON.stringify(item) === JSON.stringify(byKey.get(item.key)));
}
function sameSelectedForeign(chosen: readonly SqliteForeignKeyDifference[], latest: readonly SqliteForeignKeyDifference[]) {
  const byKey = new Map(latest.map(item => [item.key, item]));
  return chosen.every(item => JSON.stringify(item) === JSON.stringify(byKey.get(item.key)));
}

function sameSelectedChanges<Change extends { name: string }>(chosen: readonly Change[], latest: readonly Change[]) {
  const byName = new Map(latest.map(item => [item.name, item]));
  return chosen.every(item => JSON.stringify(item) === JSON.stringify(byName.get(item.name)));
}

/** 在新的两端目录上复核已勾选项，联合预览只领取每张目标表的一个能力。 */
async function previewCombinedStructure(groups: readonly TableChanges[], nextTask: () => string, create?: SqliteStructureCopy, parentTables?: ReadonlyMap<string, string>) {
  const catalogues: string[] = [], selections: SqliteColumnsSelection[] = [];
  const mappedParents = parentTables ?? new Map(groups.map(group => [fold(group.pair.source.table), group.pair.target.table]));
  let transferred = false;
  try {
    for (const group of groups) {
      const fresh = await comparePair(group.pair, nextTask, catalogue => catalogues.push(catalogue.catalogueId), mappedParents);
      if (!sameSelectedChanges(group.columns, fresh.columns) || !sameSelectedChanges(group.indexes, fresh.indexes) ||
        !sameSelectedChanges(group.triggers, fresh.triggers)) throw Error(text.combinedChanged);
      const actions = group.columns.flatMap(column => column.action ? [column.action] : []);
      const indexActions = group.indexes.flatMap(index => index.actions);
      const triggerActions = group.triggers.flatMap(change => {
        if (!change.action) return [];
        const { name, action } = change;
        const sql = change.source && bindSqliteTriggerDefinition(change.source.sql, { name: change.source.name, table: group.pair.source.table },
          { name, table: group.pair.target.table });
        return [{ name, action, ...(sql ? { sql } : {}) }];
      });
      selections.push({ catalogueId: catalogues.at(-1)!, actions, ...(indexActions.length ? { indexActions } : {}),
        ...(triggerActions.length ? { triggerActions } : {}) });
    }
    const [first, ...additional] = selections;
    const data = await invoke('sqlite.columns.preview', { ...first, ...(additional.length ? { additional } : {}), taskId: nextTask(),
      ...(create ? { create } : {}),
      ...(selections.some(selection => selection.actions.some(action => action.kind === 'drop')) ? { confirmDrop: true as const } : {}) });
    transferred = true;
    return { data, catalogues };
  } finally { if (!transferred) await Promise.all(catalogues.map(id => releaseCatalogue('columns', id))); }
}

/** 对比原选择与新目录。各 writer 只在预览成功后得到目标目录，异常时统一释放。 */
async function previewSelected<Catalogue extends { catalogueId: string }, Change extends { name: string }, Action, Output>(
  groups: { pair: SqliteStructurePair; changes: Change[] }[], writer: Writer, nextTask: () => string, services: {
    inspect(input: SqliteStructureSelection & { database: 'main'; taskId: string }): Promise<Catalogue>;
    compare(source: Catalogue, target: Catalogue, chosen: readonly Change[]): readonly Change[];
    actions(change: Change, pair: SqliteStructurePair): Action[];
    preview(input: Selection<Action> & { additional?: Selection<Action>[]; taskId: string }): Promise<Output>;
    changed: string;
  },
): Promise<{ data: Output; catalogues: string[] }> {
  const catalogues: string[] = [], selections: Selection<Action>[] = [];
  let transferred = false;
  try {
    for (const { pair, changes } of groups) {
      const left = await services.inspect({ ...pair.source, database: 'main', taskId: nextTask() });
      await releaseCatalogue(writer, left.catalogueId);
      const right = await services.inspect({ ...pair.target, database: 'main', taskId: nextTask() });
      catalogues.push(right.catalogueId);
      if (!sameSelectedChanges(changes, services.compare(left, right, changes))) throw Error(services.changed);
      selections.push({ catalogueId: right.catalogueId, actions: changes.flatMap(change => services.actions(change, pair)) });
    }
    const [first, ...additional] = selections;
    const data = await services.preview({ ...first, ...(additional.length ? { additional } : {}), taskId: nextTask() });
    transferred = true;
    return { data, catalogues };
  } finally { if (!transferred) await Promise.all(catalogues.map(id => releaseCatalogue(writer, id))); }
}

/** 重新读取两侧所选差异与目标重建目录，预览成功前由当前请求负责释放能力。 */
async function previewSelectedRebuild(groups: TableChanges[], nextTask: () => string, create?: SqliteStructureCopy,
  parentTables?: ReadonlyMap<string, string>, picked?: DifferenceSelection) {
  const catalogues: string[] = [], selections: NonNullable<SqliteTableRebuildPreviewInput['additional']> = [];
  const mappedParents = parentTables ?? new Map(groups.map(group => [fold(group.pair.source.table), group.pair.target.table]));
  const newParents = new Map((create ? 'tables' in create ? create.tables : [create] : []).map(({ source, name }) =>
    [fold(source), { source, target: name }]));
  let transferred = false;
  try {
    const prepared = groups.map(group => {
      const table = group.pair.source.table;
      const changes = group.columns.flatMap(column => sqliteStructureColumnRebuildChanges(column, picked?.pairedAttributes?.get(table)?.get(column.name)));
      return { ...group, changes, additions: sqliteStructureColumnAdditions(group.columns) };
    });
    const rebuilds = (group: typeof prepared[number]) => !!(group.columnOrder || group.checks.length || group.uniques.length || group.primary.length ||
      group.foreign.length || group.changes.length || group.additions.length);
    const ordered = [...prepared.filter(rebuilds), ...prepared.filter(group => !rebuilds(group))];
    for (const { pair, columns, columnOrder, checks, uniques, primary, foreign, indexes, triggers, changes, additions } of ordered) {
      const target = { ...pair.target, database: 'main' as const };
      assertSqliteTableRebuildTargetAvailable(target, useWorkspace.getState());
      let columnCatalogue: string | undefined, structureKey = '';
      const columnRenames = columns.flatMap(change => change.action?.kind === 'rename' ? [change.action] : []);
      const pairs = new Map(columnRenames.map(action => [action.newName, action.name]));
      try {
        const fresh = await comparePair(pair, nextTask, catalogue => {
          columnCatalogue = catalogue.catalogueId;
          structureKey = sqliteColumnStructureKey(catalogue);
        }, mappedParents, newParents);
        if (!sameSelectedChanges(columns, sqliteStructureColumnRenames(fresh.columns, pairs)) || columnOrder && JSON.stringify(columnOrder) !== JSON.stringify(sqliteStructureColumnOrder(fresh.sourceOrder, fresh.targetOrder, additions)) ||
          !sameSelectedChecks(checks, fresh.checks) || !sameSelectedUniques(uniques, fresh.uniques) || !sameSelectedPrimary(primary, fresh.primary) || !sameSelectedForeign(foreign, fresh.foreign) || !sameSelectedChanges(indexes, fresh.indexes) || !sameSelectedChanges(triggers, fresh.triggers))
          throw Error(indexes.length || triggers.length ? text.combinedChanged : text.columnChanged);
      } finally { if (columnCatalogue) await releaseCatalogue('columns', columnCatalogue); }
      const catalogue = await invoke('sqlite.tableRebuild.inspect', { ...target, taskId: nextTask() });
      catalogues.push(catalogue.catalogueId);
      if (structureKey !== sqliteColumnStructureKey(catalogue)) throw Error(text.columnChanged);
      const dropColumns = columns.flatMap(change => change.action?.kind === 'drop' ? [change.action.name] : []);
      const triggerActions = triggers.map(change => {
        if (!change.action) throw Error(text.triggerChanged);
        const sql = change.source && bindSqliteTriggerDefinition(change.source.sql,
          { name: change.source.name, table: pair.source.table }, { name: change.name, table: pair.target.table });
        return { action: change.action, name: change.name, ...(sql ? { sql } : {}) };
      });
      selections.push({ catalogueId: catalogue.catalogueId, changes,
        ...(columnRenames.length ? { columnRenames } : {}),
        ...(columnOrder ? { columnOrder } : {}),
        ...(checks.length ? { checkEdits: checks.flatMap(check => check.edit ? [check.edit] : []) } : {}),
        ...(uniques.length ? { uniqueEdits: uniques.flatMap(unique => unique.edit ? [unique.edit] : []) } : {}),
        ...(primary.length && primary[0].edit ? { primaryKeyEdit: primary[0].edit } : {}),
        ...(foreign.length ? { foreignKeyEdits: foreign.flatMap(item => item.edit ? [item.edit] : []) } : {}),
        ...(dropColumns.length ? { dropColumns } : {}),
        ...(additions.length ? { additions } : {}), ...(indexes.length ? { indexActions: indexes.flatMap(change => change.actions) } : {}),
        ...(triggerActions.length ? { triggerActions } : {}) });
    }
    const [first, ...additional] = selections;
    const data = await invoke('sqlite.tableRebuild.preview', { ...first, ...(additional.length ? { additional } : {}),
      ...(create ? { create } : {}), taskId: nextTask() });
    transferred = true;
    return { kind: 'rebuild' as const, data, catalogues };
  } finally { if (!transferred) await Promise.all(catalogues.map(id => releaseCatalogue('rebuild', id))); }
}

/** 重新对照所选触发器并绑定准确 ON 表，只有成功预览才转移对象目录能力。 */
async function previewSelectedTriggers(groups: { pair: SqliteStructurePair; changes: SqliteTriggerDifference[] }[], nextTask: () => string) {
  const catalogues: string[] = [], selections: { catalogueId: string; sql?: string }[] = [];
  let transferred = false;
  const inspect = async (endpoint: SqliteStructureSelection) => {
    const output = await invoke('sqlite.indexes.inspect', { ...endpoint, database: 'main', taskId: nextTask(), includeStructure: true });
    await releaseCatalogue('indexes', output.catalogueId);
    return output;
  };
  try {
    for (const { pair, changes } of groups) {
      const left = await inspect(pair.source), right = await inspect(pair.target);
      const fresh = new Map(compareSqliteTriggers(left, right).map(change => [change.name, change]));
      for (const change of changes) {
        if (!change.action || JSON.stringify(change) !== JSON.stringify(fresh.get(change.name))) throw Error(text.triggerChanged);
        const target = { connectionId: pair.target.connectionId, database: 'main', kind: 'trigger', name: change.name } as const;
        assertSqliteObjectsTargetAvailable(target, useWorkspace.getState());
        const catalogue = await invoke('sqlite.objects.inspect', { ...target, expectedTriggerTable: pair.target.table, action: change.action, taskId: nextTask() });
        catalogues.push(catalogue.catalogueId);
        if (!sameSqliteTriggerCatalogue(right, catalogue)) throw Error(text.triggerChanged);
        const sql = change.source && bindSqliteTriggerDefinition(change.source.sql,
          { name: change.source.name, table: pair.source.table }, { name: change.name, table: pair.target.table });
        selections.push({ catalogueId: catalogue.catalogueId, ...(sql ? { sql } : {}) });
      }
    }
    const [first, ...additional] = selections;
    const data = await invoke('sqlite.objects.preview', { ...first, ...(additional.length ? { additional } : {}), taskId: nextTask() });
    transferred = true;
    return { data, catalogues };
  } finally { if (!transferred) await Promise.all(catalogues.map(id => releaseCatalogue('triggers', id))); }
}

export function SqliteStructureBatchDialog({ connections, versions, initial, initialPairs, visible, revision, onDetail, onViews, onCreated, onStructureApplied, onObjectApplied, onObjectUncertain, onCombinedTriggersApplied, onBack, onClose }: {
  connections: readonly SqliteConnectionProfile[]; versions: Readonly<Record<string, number>>; initial?: SqliteStructurePair;
  initialPairs?: readonly Pick<Row, 'source' | 'target'>[];
  visible: boolean; revision: number; onDetail(pair: SqliteStructurePair): void;
  onViews(scope: SqliteViewSyncScope): void;
  onCreated(result: SqliteTableCreateOutcome, version: number): void;
  onStructureApplied(target: SqliteIndexesTarget, version: number, confirmed: boolean, writer: TableWriter, refreshDependencies?: boolean): void;
  onObjectApplied(outcome: SqliteObjectsOutcome, version: number): void;
  onObjectUncertain(target: SqliteObjectsTarget, action: SqliteObjectsAction, version: number): void;
  onCombinedTriggersApplied(target: SqliteIndexesTarget, changes: readonly SqliteTriggerBatchItem[], version: number, verified: boolean): void;
  onBack(): void; onClose(): void;
}) {
  const [source, setSource] = useState(initial?.source.connectionId ?? ''), [target, setTarget] = useState(initial?.target.connectionId ?? '');
  const seededPairs = useRef(initialPairs);
  const [loaded, setDirectory] = useState<Directory>();
  const [overrides, setOverrides] = useState(() => new Map<string, TargetChoice>(initial?.source.table && initial.target.table ? [[initial.source.table, initial.target.table]] : []));
  const [selected, setSelected] = useState<Set<string>>(() => new Set()), [search, setSearch] = useState('');
  const [includeMissingTriggers, setIncludeMissingTriggers] = useState(false);
  const [copyDataSettings, setCopyDataSettings] = useState<ReadonlyMap<string, CopyDataSetting>>(() => new Map());
  const [page, setPage] = useState(0), [editingPair, setEditingPair] = useState('');
  const [targetSearch, setTargetSearch] = useState('');
  const [draftNewTarget, setDraftNewTarget] = useState('');
  const [measured, setMeasured] = useState<{ revision: number; scope: string; counts: Map<string, Difference> }>();
  const [picked, setPicked] = useState<DifferenceSelection>({});
  const [differenceFilter, setDifferenceFilter] = useState<DifferenceFilter>('all');
  const [differenceName, setDifferenceName] = useState('');
  const [includeRemoval, setIncludeRemoval] = useState(false);
  const [columnProfiles, setColumnProfiles] = useState<ReadonlyMap<string, SqliteStructureSavedColumnPair[]>>(() => new Map());
  const columnRenames = useMemo(() => new Map([...columnProfiles].map(([table, columns]) => [table,
    new Map(columns.map(({ source, target }) => [source, target]))])), [columnProfiles]);
  const [editingColumnPair, setEditingColumnPair] = useState<{ table: string; column: string }>();
  const [acknowledgements, setAcknowledgements] = useState<SqliteObjectsAcknowledgement[]>([]);
  const [preview, setPreview] = useState<Preview>(), [confirmation, setConfirmation] = useState('');
  const [selectedViews, setSelectedViews] = useState<Map<string, string>>(() => new Map());
  const [viewSearch, setViewSearch] = useState(''), [viewPage, setViewPage] = useState(0);
  const [busy, setBusy] = useState(false), [stopping, setStopping] = useState(false), [unknown, setUnknown] = useState(false);
  const [findingDependencies, setFindingDependencies] = useState(false);
  const [error, setError] = useState(''), [receipt, setReceipt] = useState('');
  const [dataCheck, setDataCheck] = useState<ReturnType<typeof structureDataComparison>>();
  const [checkingData, setCheckingData] = useState(false);
  const dataSource = { connectionId: source, database: 'main' } as const;
  const dataTarget = { connectionId: target, database: 'main' } as const;
  const comparison = useComparedRenames('sqlite', dataSource, dataTarget);
  const running = useRef<Job | undefined>(undefined), live = useRef(true);
  const ownedPreview = useRef<Preview | undefined>(undefined);
  const targetVersion = versions[target] ?? 0, scope = connectionScope(source, target, versions);
  const currentState = useRef({ scope, versions, revision, connections });
  useLayoutEffect(() => { currentState.current = { scope, versions, revision, connections }; }, [scope, versions, revision, connections]);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      if (running.current?.taskId) void invoke('query.cancel', { taskId: running.current.taskId }).catch(() => {});
      if (ownedPreview.current) void releasePreview(ownedPreview.current);
      ownedPreview.current = undefined;
    };
  }, []);

  const valid = connections.some(item => item.id === source) && connections.some(item => item.id === target);
  const directory = valid && loaded?.scope === scope ? loaded : undefined;
  const targetProfile = connections.find(item => item.id === target);
  const targetNames = new Map(directory?.target.map(name => [fold(name), name]));
  const sourceNames = new Set(directory?.source), exactTargets = new Set(directory?.target);
  const manualTargets = new Set([...overrides].flatMap(([left, right]) =>
    typeof right === 'string' && sourceNames.has(left) && exactTargets.has(right) && (source !== target || left !== right) ? [right] : []));
  const rows: Row[] = (directory?.source ?? []).map(name => {
    const sameName = targetNames.get(fold(name)), override = overrides.get(name);
    const automatic = source !== target && sameName && !manualTargets.has(sameName) ? sameName : '';
    const paired = override === undefined ? automatic :
      typeof override === 'string' && exactTargets.has(override) && (source !== target || name !== override) ? override : '';
    const newTarget = typeof override === 'object' ? override.newTarget : undefined;
    const availableOriginal = !directory?.occupied.has(fold(name));
    const createName = paired || source === target ? '' : newTarget ?? (availableOriginal ? name : '');
    return { source: name, target: paired, createName, newTarget, missing: !!createName && !directory?.occupied.has(fold(createName)) };
  });
  const pairedTargets = new Set(rows.map(row => row.target).filter(Boolean));
  const targetOnly = (directory?.target ?? []).filter(name => !pairedTargets.has(name));
  const query = fold(search.trim()), targetQuery = fold(targetSearch.trim());
  const matches = rows.filter(row => fold(row.source).includes(query));
  const pages = Math.max(1, Math.ceil(matches.length / pageSize)), activePage = Math.min(page, pages - 1);
  const visibleRows = matches.slice(activePage * pageSize, (activePage + 1) * pageSize);
  const editingTarget = editingPair && rows.find(row => row.source === editingPair)?.target;
  const targetOptions = editingPair ? directory?.target.filter(name => name === editingTarget || fold(name).includes(targetQuery)) ?? [] : [];
  const matchedSelected = matches.filter(row => selected.has(row.source));
  const matchedPaired = matches.filter(row => row.target && !selected.has(row.source));
  const ruleSources = matches.filter(row => !selected.has(row.source) && !overrides.get(row.source) &&
    !columnProfiles.has(row.source) && !copyDataSettings.has(row.source)).map(row => row.source);
  const targetOwners = new Map(rows.filter(row => row.target).map(row => [row.target, row.source]));
  const matchedMissing = matches.filter(row => row.missing && !selected.has(row.source) &&
    sqliteTableCopyDraftSchema.shape.source.safeParse(row.source).success && sqliteTableCopyDraftSchema.shape.name.safeParse(row.createName).success);
  const chosen = rows.filter(row => selected.has(row.source));
  const comparable = chosen.filter(row => row.target), missing = chosen.filter(row => !row.target && row.missing);
  const viewTablePairs = rows.flatMap(row => row.target && fold(row.source) !== fold(row.target) ? [{ source: row.source, target: row.target }] : []);
  const occupied = chosen.find(row => row.newTarget !== undefined && !row.missing);
  const createError = occupied ? occupied.createName ? text.newTargetOccupied(occupied.createName) : text.invalidNewTarget :
    new Set(missing.map(row => fold(row.createName))).size < missing.length ? text.duplicateNewTargets : '';
  const views = [...selectedViews].map(([source, name]) => ({ source, name }));
  const viewQuery = fold(viewSearch.trim());
  const viewMatches = directory?.sourceViews.filter(name => fold(name).includes(viewQuery)) ?? [];
  const viewPages = Math.max(1, Math.ceil(viewMatches.length / pageSize)), activeViewPage = Math.min(viewPage, viewPages - 1);
  const visibleViews = viewMatches.slice(activeViewPage * pageSize, (activeViewPage + 1) * pageSize);
  const matchedViewsSelected = viewMatches.filter(name => selectedViews.has(name));
  const matchedViewsMissing = viewMatches.filter(name => !selectedViews.has(name) && !directory?.occupied.has(fold(name)) &&
    sqliteTableCopyDraftSchema.shape.name.safeParse(name).success);
  const missingNames = [...missing.map(row => row.createName), ...views.map(view => view.name)].map(fold);
  const occupiedView = views.find(view => directory?.occupied.has(fold(view.name)));
  const viewError = !views.length ? '' : occupiedView ? text.newTargetOccupied(occupiedView.name) :
    views.some(view => !sqliteTableCopyDraftSchema.shape.name.safeParse(view.name).success) ? text.invalidViewTarget :
      new Set(missingNames).size !== missingNames.length ? text.duplicateObjectTargets : '';
  const canCreate = !!directory && source !== target && (missing.length > 0 || views.length > 0) && !createError && !viewError && !targetProfile?.sqlite.readOnly;
  const copyScopes = new Map<string, CopyDataScope>();
  let copyScopeError = '';
  for (const row of missing) {
    const setting = copyDataSettings.get(row.source);
    if (setting === 'structure') copyScopes.set(row.source, { mode: 'structure' });
    else if (setting) {
      try {
        const { mode, filters } = sqliteTableDraft({ connectionId: source, database: 'main', table: row.source },
          1, setting.mode, setting.filters, []);
        copyScopes.set(row.source, sqliteNewTableCopyDataSchema.parse({ mode: 'data', sourceFilter: { mode, filters } }));
      } catch { copyScopeError ||= text.invalidDataFilter(row.source); }
    }
  }
  const canCopyMissingData = canCreate && !copyScopeError && missing.some(row => copyScopes.get(row.source)?.mode !== 'structure');
  const canFindDependencies = !!directory && source !== target && !targetProfile?.sqlite.readOnly &&
    (chosen.some(row => !row.target) || views.length > 0);
  const rawDifferences = directory && measured?.revision === revision && measured.scope === scope ? measured.counts : undefined;
  const renameChoicesByTable = useMemo(() => new Map([...(rawDifferences ?? [])]
    .map(([table, difference]) => [table, sqliteStructureColumnRenameChoices(difference.columns)] as const)), [rawDifferences]);
  const differences = useMemo(() => targetProfile?.sqlite.readOnly ? rawDifferences : withColumnPairs(rawDifferences, columnRenames),
    [rawDifferences, columnRenames, targetProfile?.sqlite.readOnly]);
  const differenceNeedle = structureDifferenceQuery(differenceName);
  const visibleDifferences = useMemo(() => !differenceNeedle || !differences ? differences : new Map([...differences]
    .map(([table, difference]) => [table, searchDifferences(difference, differenceNeedle, differenceFilter)])),
  [differences, differenceNeedle, differenceFilter]);
  const differenceScope = matches.flatMap(row => {
    const difference = selected.has(row.source) && differences?.get(row.source);
    const visible = visibleDifferences?.get(row.source);
    return difference && visible ? [{ table: row.source, difference, visible }] : [];
  });
  const bulkWriters: readonly SelectionWriter[] = differenceFilter === 'all' ? differenceWriters : [differenceFilter];
  const scopedKeys = (writer: SelectionWriter, { table, difference, visible }: typeof differenceScope[number],
    columns: ReadonlySet<string> | undefined, removals: boolean) => {
    if (writer === 'order' && !orderMatches(table, differenceNeedle, differenceFilter)) return [];
    return selectableDifferences(writer, table, writer === 'order' ? difference : visible, columns, removals);
  };
  const bulkMatches = bulkWriters.flatMap(writer => differenceScope.flatMap(entry =>
    scopedKeys(writer, entry, picked.columns?.get(entry.table), true).map(key => picked[writer]?.get(entry.table)?.has(key) ?? false)));
  const bulkSelectionCount = bulkMatches.filter(Boolean).length;
  const bulkCanClear = differenceNeedle ? bulkSelectionCount > 0 :
    bulkWriters.some(writer => differenceScope.some(({ table }) => picked[writer]?.get(table)?.size));
  const pairFor = (row: Row): SqliteStructurePair => ({ source: { connectionId: source, table: row.source }, target: { connectionId: target, table: row.target } });
  const parentTables = new Map(rows.filter(row => row.target).map(row => [fold(row.source), row.target]));
  const newParentTables = new Map(rows.filter(row => row.missing).map(row => [fold(row.source), { source: row.source, target: row.createName }]));
  const selectedChanges = comparable.map(row => {
    const compared = differences?.get(row.source);
    const columns = compared?.columns.filter(column => selectableColumn(column) && picked.columns?.get(row.source)?.has(column.name)) ?? [];
    const proposedOrder = compared && sqliteStructureColumnOrder(compared.sourceOrder, compared.targetOrder, sqliteStructureColumnAdditions(columns));
    return { pair: pairFor(row),
      indexes: compared?.indexes.filter(index => index.actions.length && picked.indexes?.get(row.source)?.has(index.name)) ?? [],
      columns, proposedOrder, columnOrder: picked.order?.get(row.source)?.has(row.source) ? proposedOrder : undefined,
      checks: compared?.checks.filter(check => check.edit && picked.checks?.get(row.source)?.has(check.key)) ?? [],
      uniques: compared?.uniques.filter(unique => unique.edit && picked.uniques?.get(row.source)?.has(unique.key)) ?? [],
      primary: compared?.primary.filter(primary => primary.edit && picked.primary?.get(row.source)?.has(primary.key)) ?? [],
      foreign: compared?.foreign.filter(foreign => foreign.edit && picked.foreign?.get(row.source)?.has(foreign.key)) ?? [],
      triggers: compared?.triggers.filter(trigger => trigger.action && picked.triggers?.get(row.source)?.has(trigger.name)) ?? [] };
  });
  const indexGroups = selectedChanges.flatMap(({ pair, indexes }) => indexes.length ? [{ pair, changes: indexes }] : []);
  const columnGroups = selectedChanges.flatMap(({ pair, columns }) => columns.length ? [{ pair, changes: columns }] : []);
  const rebuildGroups = selectedChanges.filter(hasColumnSelection);
  const advancedEdits = (group: TableChanges) => !!(group.columnOrder || group.checks.length || group.uniques.length || group.primary.length || group.foreign.length);
  const needsRebuild = rebuildGroups.some(group => advancedEdits(group) || group.columns.some(change => !change.action && (change.rebuild || change.addition) ||
    sqlitePairedColumnNeedsRebuild(change, picked.pairedAttributes?.get(group.pair.source.table)?.get(change.name))));
  const renamesColumns = columnGroups.some(group => group.changes.some(change => change.action?.kind === 'rename'));
  const renameConflict = renamesColumns && (rebuildGroups.some(advancedEdits) || columnGroups.some(group => group.changes.some(change => change.action?.kind === 'drop')));
  const requiredForeignParents = rebuildGroups.flatMap(group => group.foreign.flatMap(key => key.requiredParent ? [key.requiredParent] : []));
  const missingForeignParents = requiredForeignParents.some(parent => !missing.some(row => row.source === parent.source && row.createName === parent.target));
  const missingConstraintParts = rebuildGroups.some(({ columns, checks, uniques, primary, foreign }) => {
    const additions = new Set(sqliteStructureColumnAdditions(columns).map(column => fold(column.name)));
    const keys = new Set([...checks.map(check => check.dependencyKey), ...uniques.map(unique => unique.dependencyKey),
      ...primary.map(key => key.key), ...foreign.map(key => key.key)]);
    return [...checks, ...uniques, ...primary, ...foreign].some(key => key.requiredColumns?.some(column => !additions.has(fold(column)))) ||
      columns.some(column => column.requiredConstraints?.some(key => !keys.has(key)));
  });
  const canPreviewColumns = rebuildGroups.length > 0 && !missingConstraintParts && !requiredForeignParents.length &&
    !renameConflict && !targetProfile?.sqlite.readOnly;
  const indexesNeedColumns = indexGroups.some(group => group.changes.some(index => index.requiredColumns));
  const missingIndexColumns = selectedChanges.some(({ columns, indexes }) => {
    const added = new Set(columns.flatMap(column => column.action?.kind === 'add' ? [fold(column.action.column.name)] :
      column.addition ? [fold(column.addition.name)] : []));
    return indexes.some(index => index.requiredColumns?.some(column => !added.has(fold(column))));
  });
  const triggerGroups = selectedChanges.flatMap(({ pair, triggers }) => triggers.length ? [{ pair, changes: triggers }] : []);
  const triggerCount = triggerGroups.reduce((count, group) => count + group.changes.length, 0);
  const kinds = [indexGroups.length, rebuildGroups.length, triggerCount].filter(count => count > 0).length;
  const canPreviewCombined = !renamesColumns && kinds >= 2 && triggerCount <= sqliteTriggerBatchLimit && !missingIndexColumns &&
    !missingConstraintParts && !requiredForeignParents.length && !targetProfile?.sqlite.readOnly;
  const canPreviewMixed = !renamesColumns && canCreate && kinds > 0 && triggerCount <= sqliteTriggerBatchLimit && !missingIndexColumns && !missingConstraintParts && !missingForeignParents;
  const canPreviewTriggers = triggerCount > 0 && triggerCount <= sqliteTriggerBatchLimit && !targetProfile?.sqlite.readOnly;
  const reviewed = directory ? preview : undefined, plan = reviewed?.data;
  const requiredAcknowledgements = reviewed?.kind === 'triggers' || reviewed?.kind === 'columns' || reviewed?.kind === 'rebuild'
    ? reviewed.data.requiredAcknowledgements : undefined;
  const acknowledged = requiredAcknowledgements?.every(item => acknowledgements.includes(item)) ?? true;
  const locked = busy || unknown;
  function captureBatch(fresh = rawDifferences) {
    return captureStructureCompareBatch('sqlite', comparable, row => {
      const pair = pairFor(row), diff = fresh?.get(row.source);
      const identity = { source: structureReportEndpoint({ ...pair.source, database: 'main' }, connections),
        target: structureReportEndpoint({ ...pair.target, database: 'main' }, connections) };
      if (!diff) return { ...identity, status: 'not-compared', object: 'table' };
      const definitions = (category: string, changes: readonly { name: string; source?: { sql: string | null }; target?: { sql: string | null } }[]) =>
        changes.map(({ name, source, target }) => sqliteStructureReportRow(category, { name, source: source?.sql, target: target?.sql }));
      return { status: 'compared', report: { ...identity, format: structureCompareReportFormat, version: 1, engine: 'sqlite', scope: 'table',
        tableDefinitionTextDiffers: diff.tableChanged, columnOrder: { source: diff.sourceOrder, target: diff.targetOrder },
        differences: [...diff.columns.map(item => sqliteStructureReportRow('columns', item)),
          ...diff.checks.map(item => sqliteStructureReportRow('checks', item)), ...diff.uniques.map(item => sqliteStructureReportRow('uniques', item)),
          ...definitions('primary', diff.primary), ...definitions('foreign', diff.foreign),
          ...definitions('indexes', diff.indexes), ...definitions('triggers', diff.triggers)],
      } };
    });
  }
  const browser = useStructureBrowser([scope, directory, revision, overrides, selected, differences, picked, locked, targetProfile?.sqlite.readOnly], document =>
    bindStructureSelection<BrowserChoice>(document, (index, report) => {
      if (targetProfile?.sqlite.readOnly) return browserText.readOnly;
      const row = comparable[index], raw = rawDifferences?.get(row?.source), current = differences?.get(row?.source);
      if (!raw || !current || row.source !== report.source.table || row.target !== report.target.table) return browserText.staleSelection;
      // 匿名约束的显示名不是选择键。按报告投影顺序绑定原始条目，已合并为改名动作的两端都不接受单独增删。
      let position = 0;
      return differenceWriters.flatMap(writer => {
        if (writer === 'order') return [];
        const available = new Set<object>(selectableItems(writer, current, true));
        const safe = new Set<object>(selectableItems(writer, current, false));
        const original = new Set<object>(current[writer]);
        return raw[writer].map(item => {
          const exported = report.differences[position++];
          if (exported?.category !== writer || exported.name !== item.name) return browserText.staleSelection;
          if (!original.has(item)) return browserText.paired;
          if (!available.has(item)) return browserText.unavailable;
          const id = differenceKey(item);
          return { key: { writer, id }, selected: !!picked[writer]?.get(row.source)?.has(id), removal: !safe.has(item) };
        });
      });
    }, (groups, include) => {
      if (!live.current || running.current || locked || targetProfile?.sqlite.readOnly ||
          currentState.current.scope !== scope || currentState.current.revision !== revision) return browserText.staleSelection;
      const next = { ...picked };
      for (const { index, keys } of groups) {
        const table = comparable[index].source;
        const changes = new Map<SelectionWriter, Set<string>>();
        for (const { writer, id } of keys) {
          const values = changes.get(writer) ?? new Set(picked[writer]?.get(table));
          if (include) values.add(id); else values.delete(id);
          changes.set(writer, values);
        }
        for (const [writer, values] of changes) {
          const byTable = new Map(next[writer]);
          if (values.size) byTable.set(table, values); else byTable.delete(table);
          next[writer] = byTable;
        }
      }
      clearPlan(); setReceipt(''); setError('');
      setPicked({ ...next, pairedAttributes: retainPairedAttributes(next, next.columns) });
      return undefined;
    }));
  const recheck = useStructureRecheck(scope, browser, captureBatch);
  const swapBlocked = chosen.length !== selected.size || chosen.some(row => !row.target) ||
    selectedViews.size > 0 || rows.some(row => !!row.newTarget);
  const profileOptions = directory && !copyScopeError && chosen.length === selected.size && chosen.every(row => row.target || row.missing)
    ? sqliteStructureBatchConfigurationSchema.safeParse({ ...profileScope, source: { connectionId: source, database: 'main' },
      target: { connectionId: target, database: 'main' }, ...(missing.length && includeMissingTriggers ? { includeMissingTriggers: true } : {}),
      ...(views.length ? { views } : {}),
      pairs: rows.filter(row => selected.has(row.source) || overrides.has(row.source) && row.newTarget !== '' || columnRenames.has(row.source))
        .map(row => {
          const mappings = row.target ? columnProfiles.get(row.source) : undefined;
          const copyData = copyScopes.get(row.source);
          return { source: row.source, target: row.target || null, selected: selected.has(row.source),
            ...(mappings?.length ? { columnPairs: mappings } : {}),
            ...(copyData ? { copyData } : {}),
            ...(row.newTarget === undefined ? {} : { newTarget: row.newTarget }) };
        }) }) : undefined;

  function clearPlan() {
    const previous = ownedPreview.current;
    ownedPreview.current = undefined; setPreview(undefined); setConfirmation(''); setAcknowledgements([]);
    if (previous) void releasePreview(previous);
  }
  function clearComparison(keepColumnPairs = false) {
    setMeasured(undefined); setPicked({}); setEditingColumnPair(undefined); setIncludeRemoval(false);
    if (!keepColumnPairs) setColumnProfiles(new Map());
  }
  /** 改变数据范围会使已确认的清单和筛选参数失效。 */
  function changeCopyData(table: string, update: (setting?: CopyDataSetting) => CopyDataSetting | undefined) {
    if (running.current || unknown || targetProfile?.sqlite.readOnly) return;
    clearPlan(); setError(''); setReceipt('');
    setCopyDataSettings(previous => {
      const next = new Map(previous), setting = update(previous.get(table));
      if (setting) next.set(table, setting);
      else next.delete(table);
      return next;
    });
  }
  function pairColumn(table: string, column: string, targetColumn: string) {
    const choices = renameChoicesByTable.get(table);
    if (running.current || unknown || !choices || !selected.has(table) || targetProfile?.sqlite.readOnly) return;
    const { sources, targets } = choices;
    const current = columnRenames.get(table);
    if (current?.get(column) === targetColumn) return;
    if (!sources.has(column) || targetColumn &&
      (!targets.includes(targetColumn) || [...(current ?? [])].some(([name, target]) => name !== column && target === targetColumn))) return;
    clearPlan(); setReceipt(''); setError('');
    setColumnProfiles(previous => {
      const next = new Map(previous);
      const columns = (previous.get(table) ?? []).filter(pair => pair.source !== column);
      if (targetColumn) columns.push({ source: column, target: targetColumn });
      if (columns.length) next.set(table, columns);
      else next.delete(table);
      return next;
    });
    // 配对后的重命名需要重新勾选，原有新增或删除选择不沿用。
    setPicked(previous => {
      const tables = new Map(previous.columns), chosen = new Set(tables.get(table));
      chosen.delete(column);
      if (targetColumn) chosen.delete(targetColumn);
      tables.set(table, chosen);
      return { ...previous, columns: tables, pairedAttributes: retainPairedAttributes(previous, tables) };
    });
  }
  function toggleDifference(writer: SelectionWriter, table: string, name: string, checked: boolean) {
    clearPlan(); setReceipt(''); setError('');
    setPicked(previous => {
      const tables = new Map(previous[writer]), current = new Set(tables.get(table));
      if (checked) current.add(name); else current.delete(name);
      tables.set(table, current);
      return writer === 'columns' ? { ...previous, columns: tables, pairedAttributes: retainPairedAttributes(previous, tables) } :
        { ...previous, [writer]: tables };
    });
  }

  function togglePairedAttribute(table: string, column: string, attribute: SqlitePairedColumnAttribute, checked: boolean) {
    if (!picked.columns?.get(table)?.has(column)) return;
    clearPlan(); setReceipt(''); setError('');
    setColumnProfiles(previous => {
      const stored = previous.get(table);
      if (!stored) return previous;
      return new Map(previous).set(table, stored.map(pair => {
        if (pair.source !== column) return pair;
        const attributes = new Set(pair.attributes);
        if (checked) attributes.add(attribute); else attributes.delete(attribute);
        return { ...pair, attributes: attributes.size ? [...attributes] : undefined };
      }));
    });
    setPicked(previous => {
      if (!previous.columns?.get(table)?.has(column)) return previous;
      const tables = new Map(previous.pairedAttributes);
      const fields = selectSqlitePairedColumnAttribute(tables.get(table), column, attribute, checked);
      if (fields.size) tables.set(table, fields); else tables.delete(table);
      return { ...previous, pairedAttributes: tables };
    });
  }

  /** 只用本轮报告恢复范围内的配对和附带属性，任一项失效时保留现有选择。 */
  function restoreColumnAttributes() {
    if (running.current || unknown || targetProfile?.sqlite.readOnly) return;
    const columns = new Map(picked.columns), pairedAttributes = new Map(picked.pairedAttributes);
    for (const { table, difference } of differenceScope) {
      const chosen = new Set(columns.get(table)), attributes = new Map(pairedAttributes.get(table));
      for (const pair of columnProfiles.get(table) ?? []) {
        if (!pair.attributes?.length || !matchesStructureDifferenceName(differenceNeedle, pair.source, pair.target)) continue;
        const merged = difference.columns.find(column => column.name === pair.source);
        const originals = rawDifferences?.get(table)?.columns;
        const left = originals?.find(column => column.name === pair.source)?.comparableAttributes;
        const right = originals?.find(column => column.name === pair.target)?.comparableAttributes;
        if (merged?.action?.kind !== 'rename' || pair.attributes.some(attribute => left?.[attribute] === undefined || right?.[attribute] === undefined)) {
          setError(text.cannotRestoreColumnAttributes(table, pair.source)); return;
        }
        const changed = pair.attributes.filter(attribute => merged.pairedAttributes?.[attribute] !== undefined);
        chosen.add(pair.source);
        if (changed.length) attributes.set(pair.source, new Set(changed)); else attributes.delete(pair.source);
      }
      if (chosen.size) columns.set(table, chosen);
      if (attributes.size) pairedAttributes.set(table, attributes); else pairedAttributes.delete(table);
    }
    clearPlan(); setError(''); setReceipt(''); setPicked({ ...picked, columns, pairedAttributes });
  }

  /** 批选覆盖筛选命中的已比较表，保留其它表和类别的勾选。 */
  function chooseDifferences(checked: boolean) {
    if (running.current || unknown || targetProfile?.sqlite.readOnly || !differenceScope.length) return;
    const next = { ...picked };
    let changed = false;
    for (const writer of bulkWriters) {
      const tables = new Map(next[writer]);
      for (const entry of differenceScope) {
        const { table } = entry;
        if (!checked && !differenceNeedle) {
          if (tables.delete(table)) changed = true;
          continue;
        }
        const before = tables.get(table);
        const keys = new Set(scopedKeys(writer, entry, next.columns?.get(table), !checked || includeRemoval));
        const after = checked ? new Set([...(before ?? []), ...keys]) : new Set([...(before ?? [])].filter(key => !keys.has(key)));
        if (after.size !== (before?.size ?? 0)) {
          if (after.size) tables.set(table, after); else tables.delete(table);
          changed = true;
        }
      }
      next[writer] = tables;
    }
    if (!changed) return;
    clearPlan(); setError(''); setReceipt(''); setPicked({ ...next, pairedAttributes: retainPairedAttributes(next, next.columns) });
  }
  /** 批量补建先核对表和视图的共享目标名及数量，失败时保留当前清单和预览。 */
  function choose(next: Set<string>, nextViews = selectedViews, bulkCreate = false) {
    if (running.current || unknown || !directory) return;
    if (next.size + nextViews.size > limit) { setError(nextViews.size ? text.maximumObjects(limit) : text.maximum(limit)); return; }
    if (bulkCreate) {
      const tables = rows.filter(row => row.missing && next.has(row.source)).map(row => fold(row.createName));
      const destinations = new Set(tables);
      if (destinations.size !== tables.length) { setError(text.duplicateNewTargets); return; }
      for (const name of nextViews.values()) {
        if (!name) continue;
        const key = fold(name);
        if (destinations.has(key)) { setError(text.duplicateObjectTargets); return; }
        destinations.add(key);
      }
    }
    clearPlan(); setError(''); setReceipt(''); setSelected(next); setSelectedViews(nextViews);
  }

  function chooseView(sourceName: string, name?: string) {
    const next = new Map(selectedViews);
    if (name === undefined) next.delete(sourceName);
    else next.set(sourceName, name);
    choose(selected, next);
  }

  function chooseFilteredTables(mode: 'paired' | 'missing' | 'clear') {
    const next = new Set(selected);
    if (mode === 'clear') {
      for (const row of matchedSelected) next.delete(row.source);
    } else {
      for (const row of mode === 'paired' ? matchedPaired : matchedMissing) next.add(row.source);
    }
    choose(next, selectedViews, mode === 'missing');
  }

  function chooseFilteredViews(checked: boolean) {
    const next = new Map(selectedViews);
    if (checked) {
      for (const name of matchedViewsMissing) next.set(name, name);
    } else {
      for (const name of matchedViewsSelected) next.delete(name);
    }
    choose(selected, next, checked);
  }
  /** 规则只能领取真实且未被其他表占用的目标，不覆盖手工配置、新建意图或列映射。修改配对后原结构预览失效。 */
  function appendTablePairs(additions: TablePair[]) {
    if (running.current || unknown || !directory || !additions.length) return;
    const available = new Set(ruleSources), next = new Map(overrides), checked = new Set(selected);
    const targets = new Set<string>();
    for (const pair of additions) {
      const owner = targetOwners.get(pair.target);
      if (!available.delete(pair.source) || !exactTargets.has(pair.target) || source === target && pair.source === pair.target ||
        targets.has(pair.target) || owner !== undefined && owner !== pair.source) {
        setError(text.changed); return;
      }
      if (!owner) next.set(pair.source, pair.target);
      targets.add(pair.target); checked.add(pair.source);
    }
    if (checked.size + selectedViews.size > limit) { setError(text.maximumObjects(limit)); return; }
    clearComparison(true); setOverrides(next); setEditingPair(''); choose(checked);
  }
  /** 现有配对和新建意图共用一个选择，提交新目标名后释放原预览。 */
  function chooseTarget(row: Row, choice?: TargetChoice) {
    if (running.current || unknown || !directory) return;
    if (typeof choice === 'object') {
      if (source === target || !sqliteTableCopyDraftSchema.shape.name.safeParse(choice.newTarget).success) {
        setError(text.invalidNewTarget); return;
      }
      if (directory.occupied.has(fold(choice.newTarget))) { setError(text.newTargetOccupied(choice.newTarget)); return; }
      if (rows.some(other => other.source !== row.source && other.newTarget !== undefined &&
        fold(other.newTarget) === fold(choice.newTarget))) { setError(text.duplicateNewTargets); return; }
    }
    clearPlan(); clearComparison(true); setError(''); setReceipt('');
    setColumnProfiles(previous => {
      if (!previous.has(row.source)) return previous;
      const next = new Map(previous);
      next.delete(row.source);
      return next;
    });
    setOverrides(previous => {
      const next = new Map(previous);
      if (choice === undefined) next.delete(row.source);
      else next.set(row.source, choice);
      return next;
    });
    setEditingPair('');
  }
  function changeEndpoint(update: () => void) {
    if (running.current || unknown) return;
    seededPairs.current = undefined;
    clearPlan(); update(); setDirectory(undefined); clearComparison(); setOverrides(new Map()); setSelected(new Set()); setError(''); setReceipt('');
    setPage(0); setEditingPair(''); setIncludeMissingTriggers(false); setCopyDataSettings(new Map());
    setSelectedViews(new Map()); setViewSearch(''); setViewPage(0);
  }

  /** 在替换现有表单之前核对目录和方案修订。失败或取消时保留当前比较与预览。 */
  async function applyProfile(selected: DataCompareProfileSummary) {
    if (running.current || unknown) return false;
    const job: Job = { scope, cancelled: false };
    running.current = job; setBusy(true);
    const active = () => live.current && !job.cancelled && currentState.current.scope === job.scope;
    const nextTask = () => {
      if (!active()) throw Error(text.changed);
      return job.taskId = uid();
    };
    const request = { ...profileScope, selected };
    try {
      const saved = sqliteStructureBatchConfigurationSchema.parse(await invoke('dataCompareProfiles.read', request));
      if (!active()) return false;
      const left = saved.source.connectionId, right = saved.target.connectionId;
      const state = currentState.current, nextScope = connectionScope(left, right, state.versions);
      const result = await readDirectory(left, right, nextScope);
      if (!active()) return false;
      const leftNames = new Set(result.source), rightNames = new Set(result.target);
      const restored = new Map<string, TargetChoice>();
      const restoredColumns = new Map<string, SqliteStructureSavedColumnPair[]>();
      const restoredCopyData = new Map<string, CopyDataSetting>();
      for (const pair of saved.pairs) {
        if (!leftNames.has(pair.source)) throw Error(profileText.sourceMissing(pair.source));
        if (pair.target !== null && !rightNames.has(pair.target)) throw Error(profileText.targetMissing(pair.target));
        const planned = pair.newTarget ?? pair.source;
        if (pair.target === null && (pair.selected || pair.newTarget !== undefined) && result.occupied.has(fold(planned))) throw Error(profileText.occupied(planned));
        if (pair.newTarget !== undefined) restored.set(pair.source, { newTarget: pair.newTarget });
        else if (pair.target !== null || !pair.selected) restored.set(pair.source, pair.target ?? '');
        if (pair.copyData?.mode === 'structure') restoredCopyData.set(pair.source, 'structure');
        if (pair.copyData?.sourceFilter) restoredCopyData.set(pair.source, { mode: pair.copyData.sourceFilter.mode,
          filters: sqliteFilterDrafts(pair.copyData.sourceFilter.filters, uid) });
        if (pair.target !== null && pair.columnPairs) {
          const mappings = new Map(pair.columnPairs.map(column => [column.source, column.target]));
          const invalid = await readInvalidColumnPair({ source: { connectionId: left, table: pair.source },
            target: { connectionId: right, table: pair.target } }, mappings, nextTask);
          if (!active()) return false;
          if (invalid) throw Error(profileText.columnPairChanged(pair.source, ...invalid));
          restoredColumns.set(pair.source, pair.columnPairs);
        }
      }
      const sourceViews = new Set(result.sourceViews);
      for (const view of saved.views ?? []) {
        if (!sourceViews.has(view.source)) throw Error(profileText.sourceViewMissing(view.source));
        if (result.occupied.has(fold(view.name))) throw Error(profileText.occupied(view.name));
      }
      await invoke('dataCompareProfiles.read', request);
      if (!active()) return false;
      const latest = currentState.current;
      if (latest.revision !== state.revision || connectionScope(left, right, latest.versions) !== nextScope ||
        ![left, right].every(id => latest.connections.some(connection => connection.id === id))) throw Error(text.changed);
      clearPlan(); clearComparison(); setError(''); setReceipt(''); setPage(0); setEditingPair(''); setSearch('');
      setSource(left); setTarget(right); setDirectory(result);
      setIncludeMissingTriggers(saved.includeMissingTriggers === true);
      setCopyDataSettings(restoredCopyData);
      // 待补建行保留自动配对，建表回读后可立即打开新目标表。
      setOverrides(restored);
      setColumnProfiles(restoredColumns);
      setSelected(new Set(saved.pairs.filter(pair => pair.selected).map(pair => pair.source)));
      setSelectedViews(new Map(saved.views?.map(view => [view.source, view.name]))); setViewSearch(''); setViewPage(0);
      return true;
    } finally { running.current = undefined; if (live.current) { setBusy(false); setStopping(false); } }
  }

  /** 反转已配对的方向和选择，复核成功后才替换原比较并释放旧预览。 */
  async function swapDirection(current: () => boolean, nextTask: () => string) {
    const nextScope = connectionScope(target, source, versions);
    const result = await readDirectory(target, source, nextScope);
    if (!current()) return;
    const leftNames = new Set(result.source), rightNames = new Set(result.target);
    const reversedOverrides = new Map<string, TargetChoice>(), reversedSelected = new Set<string>();
    const reversedColumns = new Map<string, SqliteStructureSavedColumnPair[]>();
    for (const row of rows) {
      const mappings = columnRenames.get(row.source), checked = selected.has(row.source), manual = overrides.has(row.source);
      if (!row.target || !(checked || manual || mappings?.size)) continue;
      if (!leftNames.has(row.target) || !rightNames.has(row.source)) throw Error(text.swapPairChanged(row.source, row.target));
      if (checked) reversedSelected.add(row.target);
      if (manual) reversedOverrides.set(row.target, row.source);
      if (mappings?.size) {
        const reversed = new Map([...mappings].map(([left, right]) => [right, left]));
        const invalid = await readInvalidColumnPair({ source: { connectionId: target, table: row.target },
          target: { connectionId: source, table: row.source } }, reversed, nextTask);
        if (!current()) return;
        if (invalid) throw Error(text.swapColumnPairChanged(row.target, ...invalid));
        reversedColumns.set(row.target, columnProfiles.get(row.source)!.map(column => ({ ...column, source: column.target, target: column.source })));
      }
    }
    if (source !== target) {
      // 显式取消的同名配对在反向目录中也保持取消，已配给其他表的目标除外。
      const names = new Map(result.source.map(name => [fold(name), name]));
      for (const row of rows) {
        const counterpart = names.get(fold(row.source));
        if (overrides.get(row.source) === '' && counterpart && rightNames.has(row.source) && !pairedTargets.has(counterpart)) {
          reversedOverrides.set(counterpart, '');
        }
      }
    }
    if (currentState.current.revision !== revision) throw Error(text.changed);
    clearPlan(); clearComparison(true); setReceipt(''); setPage(0); setEditingPair(''); setSearch(''); setViewSearch(''); setViewPage(0);
    setSource(target); setTarget(source); setDirectory(result); setIncludeMissingTriggers(false); setCopyDataSettings(new Map());
    setOverrides(reversedOverrides); setSelected(reversedSelected); setColumnProfiles(reversedColumns);
  }

  /** 每种同步取得一次性事务预览，取消或切换会释放整批能力。 */
  async function run(kind: 'directory' | 'swap' | 'compare' | 'dependencies' | 'preview' | 'preview-data' | 'preview-indexes' |
    'preview-columns' | 'preview-combined' | 'preview-mixed' | 'preview-mixed-data' | 'preview-triggers' | 'apply', inspect = false) {
    const mixed = kind === 'preview-mixed' || kind === 'preview-mixed-data';
    const withData = kind === 'preview-data' || kind === 'preview-mixed-data';
    if (running.current || unknown || !valid || kind !== 'directory' && !directory ||
      kind === 'swap' && swapBlocked ||
      kind === 'compare' && !comparable.length || kind === 'dependencies' && !canFindDependencies || kind === 'preview' && !canCreate ||
      withData && !canCopyMissingData ||
      kind === 'preview-indexes' && (!indexGroups.length || indexesNeedColumns || targetProfile?.sqlite.readOnly) ||
      kind === 'preview-columns' && !canPreviewColumns ||
      kind === 'preview-combined' && !canPreviewCombined ||
      mixed && !canPreviewMixed ||
      kind === 'preview-triggers' && !canPreviewTriggers ||
      kind === 'apply' && (!reviewed || reviewed !== ownedPreview.current || !acknowledged || confirmation !== reviewed.data.confirmation)) return;
    const job: Job = { scope, cancelled: false };
    running.current = job; setBusy(true); setFindingDependencies(kind === 'dependencies'); setError('');
    if (!inspect) setDataCheck(undefined);
    if (!inspect && kind !== 'swap') setReceipt('');
    const current = () => live.current && !job.cancelled && currentState.current.scope === job.scope;
    const nextTask = () => { if (!current()) throw Error(text.changed); return job.taskId = uid(); };
    const publish = async (candidate: Preview) => {
      if (!current()) await releasePreview(candidate);
      else { ownedPreview.current = candidate; setPreview(candidate); }
    };
    async function refreshCreated(pairs: readonly NewTablePair[], createdViews?: readonly string[]) {
      setOverrides(previous => {
        const next = new Map(previous);
        for (const { source, name } of pairs) if (source !== name || next.has(source)) next.set(source, name);
        return next;
      });
      setCopyDataSettings(previous => {
        const next = new Map(previous);
        for (const pair of pairs) next.delete(pair.source);
        return next;
      });
      if (createdViews?.length) setSelectedViews(new Map());
      clearComparison(); setDirectory(undefined); setSelected(new Set());
      const refreshed = await readDirectory(source, target, scope);
      if (current()) setDirectory(refreshed);
    }
    let sentTriggers: SqliteObjectsPreviewOutput | undefined;
    let sentCombined: SqliteColumnsPreviewOutput | undefined;
    let sentRebuild: SqliteTableRebuildPreviewOutput | undefined;
    try {
      if (kind === 'directory') {
        clearPlan(); clearComparison(); setDirectory(undefined); setSelected(new Set()); setSelectedViews(new Map()); setViewSearch(''); setViewPage(0); setPage(0); setEditingPair('');
        setCopyDataSettings(new Map());
        const result = await readDirectory(source, target, scope);
        if (current()) {
          setDirectory(result);
          const seed = seededPairs.current;
          seededPairs.current = undefined;
          if (seed) {
            const sourceNames = new Set(result.source), targetNames = new Set(result.target);
            const retained = seed.filter(pair => sourceNames.has(pair.source) && targetNames.has(pair.target));
            setOverrides(new Map(seed.map(pair => [pair.source, targetNames.has(pair.target) ? pair.target : ''])));
            setSelected(new Set(retained.map(pair => pair.source)));
            if (retained.length < seed.length) setReceipt(dataText.missingStructurePairs(seed.length - retained.length));
          }
        }
      } else if (kind === 'swap') {
        await swapDirection(current, nextTask);
      } else if (kind === 'dependencies') {
        const sourceCatalogue = await readTransferCatalogue(source, nextTask());
        const targetCatalogue = await readTransferCatalogue(target, nextTask());
        const pending = chosen.filter(row => !row.target);
        const selected = [
          ...chosen.map(row => ({ name: row.source, kind: 'table' as const, target: row.target || row.createName,
            ...(!row.target ? { mode: 'structure' as const } : {}) })),
          ...views.map(view => ({ name: view.source, kind: 'view' as const, target: view.name, mode: 'structure' as const })),
        ];
        const proposedTargets = new Map(rows.flatMap(row => row.newTarget !== undefined || overrides.get(row.source) === ''
          ? [[fold(row.source), row.newTarget || row.source] as const] : []));
        const existing = rows.flatMap(row => row.target ? [{ source: row.source, target: row.target }] : []);
        const { addedTables, addedViews } = await collectSqliteTransferDependencies({ sourceCatalogue,
          targetCatalogue, selected, parentTables: existing, proposedTargets,
          read: objects => readDependencies(source, nextTask(), objects) });
        if (!current()) return;
        if (revision !== currentState.current.revision) throw Error(text.changed);
        const refreshed = { scope, source: sourceCatalogue.filter(item => item.kind === 'table').map(item => item.name),
          target: targetCatalogue.filter(item => item.kind === 'table').map(item => item.name),
          sourceViews: sourceCatalogue.filter(item => item.kind === 'view').map(item => item.name),
          occupied: new Set(targetCatalogue.map(item => fold(item.name))) };
        clearPlan();
        if (JSON.stringify([directory?.source, directory?.target]) !== JSON.stringify([refreshed.source, refreshed.target])) clearComparison(true);
        const nextTables = new Map(overrides);
        for (const row of pending) nextTables.set(row.source, { newTarget: row.createName });
        for (const item of addedTables) nextTables.set(item.source, { newTarget: item.name });
        setDirectory(refreshed); setOverrides(nextTables);
        setSelected(previous => new Set([...previous, ...addedTables.map(item => item.source)]));
        setSelectedViews(previous => new Map([...previous, ...addedViews.map(({ source, name }) => [source, name] as const)]));
        const unnamed = [...addedTables, ...addedViews].filter(item => !item.name).length;
        setReceipt([addedTables.length || addedViews.length ? text.dependenciesAdded(addedTables.length, addedViews.length) : text.dependenciesSatisfied,
          unnamed && text.dependencyTargetsRequired(unnamed)].filter(Boolean).join(' '));
      } else if (kind === 'compare') {
        recheck.start();
        clearPlan(); clearComparison(true);
        const counts = new Map<string, Difference>();
        for (const row of comparable) counts.set(row.source, await comparePair(pairFor(row), nextTask, undefined, parentTables, newParentTables));
        if (current()) {
          if (currentState.current.revision !== revision) throw Error(text.changed);
          const refreshed = new Map(columnRenames);
          let removed = false;
          for (const [table, difference] of counts) {
            const stored = columnRenames.get(table);
            if (!stored) continue;
            const invalid = invalidColumnPairs(difference.columns, stored);
            if (!invalid.length) continue;
            const retained = new Map(stored);
            for (const [name] of invalid) retained.delete(name);
            if (retained.size) refreshed.set(table, retained);
            else refreshed.delete(table);
            removed = true;
          }
          if (removed) {
            setColumnProfiles(previous => new Map([...previous].flatMap(([table, columns]) => {
              const retained = columns.filter(pair => refreshed.get(table)?.has(pair.source));
              return retained.length ? [[table, retained] as const] : [];
            })));
            setError(text.removedColumnPairs);
          }
          const previous = measured?.scope === scope ? withColumnPairs(measured.counts, columnRenames) : undefined;
          const selection = retainSelections(picked, previous, targetProfile?.sqlite.readOnly ? undefined : withColumnPairs(counts, refreshed));
          setPicked(selection.retained);
          if (selection.removed) setReceipt(text.removedSelections(selection.removed));
          setMeasured({ revision, scope, counts });
          recheck.finish(() => captureBatch(counts), inspect);
          return true;
        }
      } else if (kind === 'preview' || kind === 'preview-data' || mixed) {
        clearPlan();
        const tables = missing.map(row => ({ source: row.source, name: row.createName, ...(withData ? copyScopes.get(row.source) : undefined) }));
        const copyData = withData ? tables.map(({ name, mode, sourceFilter }): CopyDataReview[number] => ({ name,
          mode: mode === 'structure' ? 'structure' : sourceFilter ? 'filtered' : 'all',
          ...(sourceFilter ? { conditions: sourceFilter.filters.filter(rule => rule.enabled !== false).length } : {}),
        })) : undefined;
        // 只提交本批实际依赖的已有表配对。执行器在独立快照中重新核对这些引用。
        const pairs = new Map(rows.filter(row => row.target).map(row => [fold(row.source), { source: row.source, target: row.target }]));
        const parents = new Map<string, SqliteTableCopyParentPair>();
        const renamed = new Map([...pairs].filter(([name, pair]) => name !== fold(pair.target)));
        const related = [
          ...(pairs.size ? tables.map(({ source: name }) => ({ name, kind: 'table' as const })) : []),
          ...(renamed.size ? views.map(({ source: name }) => ({ name, kind: 'view' as const })) : []),
        ];
        const entries = related.length ? await readDependencies(source, nextTask(), related) : [];
        for (const entry of entries) {
          const candidates = entry.kind === 'table' ? pairs : renamed;
          for (const reference of entry.references) {
            const name = fold(reference), pair = candidates.get(name);
            if (pair) parents.set(name, pair);
          }
        }
        if (parents.size > sqliteTableCopyParentLimit) throw Error(text.maximumParents(sqliteTableCopyParentLimit));
        const base = { sourceConnectionId: source, mode: withData ? 'data' as const : 'structure' as const,
          ...(tables.length && includeMissingTriggers ? { includeTriggers: true as const } : {}),
          ...(parents.size ? { parentTables: [...parents.values()] } : {}) };
        const copy = views.length ? { ...base, tables, views }
          : tables.length === 1 && !tables[0].sourceFilter ? { ...base, source: tables[0].source, name: tables[0].name }
            : { ...base, tables };
        if (mixed) {
          const groups = selectedChanges.filter(group => hasColumnSelection(group) || group.indexes.length || group.triggers.length);
          if (needsRebuild) await publish({ createdPairs: tables, copyData, ...await previewSelectedRebuild(groups, nextTask, copy, parentTables) });
          else await publish({ kind: 'columns', createdPairs: tables, copyData, ...await previewCombinedStructure(groups, nextTask, copy, parentTables) });
        } else {
          const output = await invoke('sqlite.tableCreate.preview', { connectionId: target, database: 'main', taskId: nextTask(), copy });
          await publish({ kind: 'create', data: output, pairs: tables, copyData });
        }
      } else if (kind === 'preview-indexes') {
        clearPlan();
        const selected = await previewSelected(indexGroups, 'indexes', nextTask, {
          inspect: input => invoke('sqlite.indexes.inspect', input), compare: (left, right) => compareSqliteIndexes(left, right),
          actions: change => change.actions, preview: input => invoke('sqlite.indexes.preview', input), changed: text.indexChanged,
        });
        await publish({ kind: 'indexes', ...selected });
      } else if (kind === 'preview-columns') {
        clearPlan();
        if (needsRebuild) {
          await publish(await previewSelectedRebuild(rebuildGroups.map(({ pair, columns, columnOrder, checks, uniques, primary, foreign }) =>
            ({ pair, columns, columnOrder, checks, uniques, primary, foreign, indexes: [], triggers: [] })), nextTask, undefined, parentTables, picked));
          return;
        }
        const selected = await previewSelected(columnGroups, 'columns', nextTask, {
          inspect: input => invoke('sqlite.columns.inspect', input),
          compare: (left, right, changes) => sqliteStructureColumnRenames(compareSqliteColumns(left, right),
            new Map(changes.flatMap(change => change.action?.kind === 'rename' ? [[change.name, change.action.name] as const] : []))),
          actions: (change, pair) => sqliteStructureColumnActions(change, picked.pairedAttributes?.get(pair.source.table)?.get(change.name)?.has('nullable')),
          preview: input => invoke('sqlite.columns.preview', {
            ...input, ...(columnGroups.some(group => group.changes.some(change => change.action?.kind === 'drop')) ? { confirmDrop: true as const } : {}),
          }), changed: text.columnChanged,
        });
        await publish({ kind: 'columns', ...selected });
      } else if (kind === 'preview-combined') {
        clearPlan();
        const groups = selectedChanges.filter(group => hasColumnSelection(group) || group.indexes.length || group.triggers.length);
        if (needsRebuild) await publish(await previewSelectedRebuild(groups, nextTask, undefined, parentTables));
        else await publish({ kind: 'columns', ...await previewCombinedStructure(groups, nextTask, undefined, parentTables) });
      } else if (kind === 'preview-triggers') {
        clearPlan();
        await publish({ kind: 'triggers', ...await previewSelectedTriggers(triggerGroups, nextTask) });
      } else if (reviewed) {
        const { data } = reviewed;
        if (Date.parse(data.expiresAt) <= Date.now()) { clearPlan(); throw Error(text.changed); }
        if (reviewed.kind === 'triggers') assertSqliteObjectsTargetAvailable(reviewed.data.target, useWorkspace.getState());
        if ((reviewed.kind === 'columns' || reviewed.kind === 'rebuild') && reviewed.data.triggers)
          assertSqliteObjectsTargetAvailable({ connectionId: data.target.connectionId, database: 'main', kind: 'trigger', name: reviewed.data.triggers[0].name }, useWorkspace.getState());
        if (reviewed.kind === 'columns' && (reviewed.data.confirmDrop || reviewed.data.indexes || reviewed.data.renamed))
          for (const table of reviewed.data.tables ?? [reviewed.data.target.table])
            assertSqliteColumnsTargetAvailable({ ...reviewed.data.target, table }, useWorkspace.getState());
        if (reviewed.kind === 'rebuild') assertSqliteTableRebuildTargetAvailable(reviewed.data.target, useWorkspace.getState());
        recheck.clear();
        ownedPreview.current = undefined; setPreview(undefined); setConfirmation(''); setAcknowledgements([]);
        try {
          const input = { previewId: data.previewId, confirmation, taskId: nextTask() };
          const syncPairs = [
            ...chosen.flatMap(row => row.target || row.createName ? [{ kind: 'table' as const, source: row.source, target: row.target || row.createName }] : []),
            ...views.map(view => ({ kind: 'view' as const, source: view.source, target: view.name })),
          ].slice(0, sqliteStructureSyncObjectLimit);
          const creations = reviewed.kind === 'create' ? reviewed.pairs : 'createdPairs' in reviewed ? reviewed.createdPairs ?? [] : [];
          const dataPairs = [...rows.flatMap(row => row.target ? [{ source: row.source, target: row.target }] : []),
            ...creations.map(pair => ({ source: pair.source, target: pair.name }))];
          const rememberDataCheck = (verifiedTables: readonly string[]) =>
            setDataCheck(structureDataComparison('sqlite', dataSource, dataTarget, dataPairs, verifiedTables));
          // 只使用送交本次预览的字段动作。方案中未勾选的配对不能作为已执行的改名。
          const rememberRenames = (verifiedTables: readonly string[]) => {
            for (const { pair, changes } of columnGroups) {
              if (!verifiedTables.includes(pair.target.table)) continue;
              comparison?.verified({ source: pair.source.table, target: pair.target.table }, changes.flatMap(item =>
                item.action?.kind === 'rename' ? [{ source: item.action.newName, target: item.action.name }] : []));
            }
          };
          if (reviewed.kind === 'rebuild') {
            sentRebuild = reviewed.data;
            const result = await applySqliteStructureSync('sqlite.tableRebuild.apply', { ...input,
              ...(reviewed.data.requiredAcknowledgements ? { acknowledgements } : {}) }, source, syncPairs);
            sentRebuild = undefined;
            if (!live.current) return;
            setReceipt(result.message); setUnknown(result.outcome === 'unknown');
            if (result.outcome === 'committed') recheck.remember(captureBatch, result.message);
            if (result.outcome === 'committed' || result.outcome === 'unknown') {
              clearComparison();
              const verified = result.fact.commitAcknowledged && result.definitionVerified === true;
              if (verified && result.outcome === 'committed') rememberRenames(result.fact.tables ?? [result.target.table]);
              if (verified) rememberDataCheck([...(result.fact.tables ?? [result.target.table]), ...(result.fact.createdTables ?? [])]);
              if (result.fact.triggers) onCombinedTriggersApplied(result.target, result.fact.triggers, targetVersion, verified);
              onStructureApplied(result.target, targetVersion, verified, 'rebuild');
              if (verified && reviewed.createdPairs) await refreshCreated(reviewed.createdPairs, result.fact.createdViews);
            }
            return;
          }
          if (reviewed.kind === 'triggers') {
            sentTriggers = reviewed.data;
            const result = await applySqliteStructureSync('sqlite.objects.apply', { ...input, acknowledgements }, source);
            sentTriggers = undefined;
            if (!live.current) return;
            setReceipt(result.message); setUnknown(result.outcome === 'unknown');
            if (result.outcome === 'committed') recheck.remember(captureBatch, result.message);
            if (result.outcome === 'committed' || result.outcome === 'unknown') {
              clearComparison(); onObjectApplied(result, targetVersion);
              if (result.fact.commitAcknowledged && result.definitionVerified === true)
                rememberDataCheck((result.fact.triggers ?? reviewed.data.triggers)?.map(trigger => trigger.table) ?? []);
            }
            return;
          }
          if (reviewed.kind !== 'create') {
            if (reviewed.kind === 'columns' && (reviewed.data.triggers || reviewed.createdPairs || reviewed.data.renamed)) sentCombined = reviewed.data;
            const result = reviewed.kind === 'indexes' ? await applySqliteStructureSync('sqlite.indexes.apply', input, source, syncPairs) :
              await applySqliteStructureSync('sqlite.columns.apply', { ...input, ...(reviewed.data.requiredAcknowledgements ? { acknowledgements } : {}) }, source, syncPairs);
            sentCombined = undefined;
            if (!live.current) return;
            setReceipt(result.message); setUnknown(result.outcome === 'unknown');
            if (result.outcome === 'committed') recheck.remember(captureBatch, result.message);
            if (result.outcome === 'committed' || result.outcome === 'unknown') {
              clearComparison();
              const verified = result.fact.commitAcknowledged && result.definitionVerified === true;
              if (verified && result.outcome === 'committed' && reviewed.kind === 'columns')
                rememberRenames(result.fact.tables ?? [result.target.table]);
              if (verified) rememberDataCheck([...(result.fact.tables ?? [result.target.table]),
                ...('createdTables' in result.fact && Array.isArray(result.fact.createdTables) ? result.fact.createdTables : [])]);
              if (reviewed.kind === 'columns' && reviewed.data.triggers)
                onCombinedTriggersApplied(result.target, reviewed.data.triggers, targetVersion, verified);
              if (reviewed.kind === 'columns' && reviewed.data.renamed) onStructureApplied(result.target, targetVersion, verified, 'columns', true);
              else for (const table of result.fact.tables ?? [result.target.table]) onStructureApplied({ ...result.target, table }, targetVersion,
                verified, reviewed.kind);
              if (verified && reviewed.kind === 'columns' && reviewed.createdPairs) await refreshCreated(reviewed.createdPairs, reviewed.data.createdViews);
            }
            return;
          }
          const result = await applySqliteStructureSync('sqlite.tableCreate.apply', input, source, syncPairs);
          if (!live.current) return;
          setReceipt(result.message); setUnknown(result.outcome === 'unknown');
          if (result.outcome === 'committed' && result.fact.commitAcknowledged) {
            if (result.definitionVerified) rememberDataCheck(reviewed.pairs.map(pair => pair.name));
            onCreated(result, targetVersion);
            await refreshCreated(reviewed.pairs, reviewed.data.views);
          }
        } finally { await releasePreview(reviewed); }
      }
    } catch (reason) {
      if (current() || kind === 'apply' && live.current) setError(errorMessage(reason));
      if (live.current && sentTriggers) {
        clearComparison(); setUnknown(true);
        for (const item of sentTriggers.triggers ?? [{ name: sentTriggers.target.name, action: sentTriggers.action }])
          onObjectUncertain({ ...sentTriggers.target, name: item.name }, item.action, targetVersion);
      }
      if (live.current && sentCombined) {
        clearComparison(); setUnknown(true);
        if (sentCombined.triggers) onCombinedTriggersApplied(sentCombined.target, sentCombined.triggers, targetVersion, false);
        if (sentCombined.renamed) onStructureApplied(sentCombined.target, targetVersion, false, 'columns', true);
        else for (const table of sentCombined.tables ?? [sentCombined.target.table])
          onStructureApplied({ ...sentCombined.target, table }, targetVersion, false, 'columns');
      }
      if (live.current && sentRebuild) {
        clearComparison(); setUnknown(true);
        if (sentRebuild.triggers) onCombinedTriggersApplied(sentRebuild.target, sentRebuild.triggers, targetVersion, false);
        onStructureApplied(sentRebuild.target, targetVersion, false, 'rebuild');
      }
    }
    finally {
      running.current = undefined;
      if (live.current) {
        if (kind === 'dependencies' && job.cancelled) setReceipt(text.dependenciesStopped);
        setBusy(false); setStopping(false); setFindingDependencies(false);
      }
    }
  }

  function stop() {
    const job = running.current;
    if (!job || stopping) return;
    job.cancelled = true; setStopping(true);
    if (job.taskId) void invoke('query.cancel', { taskId: job.taskId }).catch(reason => {
      if (live.current && running.current === job) setError(errorMessage(reason));
    });
  }
  useEffect(() => {
    if (!initialPairs?.length) return;
    let current = true;
    queueMicrotask(() => { if (current) void run('directory'); });
    return () => { current = false; };
  }, [initialPairs]);
  const renames = useStructureBatchRenames({
    comparison,
    scope: [...browser.scope, columnProfiles], available: comparable.some(row => rawDifferences?.has(row.source)),
    enabled: !locked && !!targetProfile && !targetProfile.sqlite.readOnly,
    collect: () => comparable.map(row => {
      const options = renameChoicesByTable.get(row.source), paired = columnProfiles.get(row.source);
      const chosen = picked.columns?.get(row.source);
      return {
        source: row.source, target: row.target, paired, remaining: sqliteColumnsLimits.actions - (paired?.length ?? 0),
        blocked: !options ? 'unavailable' : chosen && [...chosen].some(name => !columnRenames.get(row.source)?.has(name)) ? 'selected' : undefined,
        sources: [...options?.sources ?? []], targets: options?.targets ?? [],
      };
    }),
    apply(changes) {
      if (!live.current || running.current || locked || targetProfile?.sqlite.readOnly ||
          currentState.current.scope !== scope || currentState.current.revision !== revision) return browserText.staleSelection;
      const profiles = new Map(columnProfiles), columns = new Map(picked.columns);
      for (const [table, additions] of changes) {
        const raw = rawDifferences?.get(table)?.columns;
        if (!raw || !selected.has(table)) return browserText.staleSelection;
        const merged = [...profiles.get(table) ?? [], ...additions];
        const pairs = new Map(merged.map(pair => [pair.source, pair.target]));
        // 与单表配对共用动作校验。若任一配对未能合并为改名，不能退化为新增或删除列。
        const converted = sqliteStructureColumnRenames(raw, pairs);
        if (invalidColumnPairs(raw, pairs).length || merged.some(pair => !converted.some(row =>
          row.name === pair.source && row.action?.kind === 'rename' && row.action.name === pair.target))) return renameText.invalid;
        profiles.set(table, merged);
        columns.set(table, new Set([...columns.get(table) ?? [], ...additions.map(pair => pair.source)]));
      }
      clearPlan(); setReceipt(''); setError(''); setEditingColumnPair(undefined);
      setColumnProfiles(profiles); setPicked({ ...picked, columns });
    },
  });
  const recovery = useStructureFilePairs({
    engine: 'sqlite', connections, catalogue: directory, disabled: locked || !visible, tableLimit: limit,
    source: { ...dataSource, tables: directory?.source ?? [] }, target: { ...dataTarget, tables: directory?.target ?? [] },
    browser, capture: captureBatch, compare: () => run('compare'), error: setError,
    replace(tables) {
      recheck.clear(); clearPlan(); clearComparison(); setReceipt(''); setError('');
      setPage(0); setEditingPair(''); setSearch(''); setDifferenceFilter('all'); setDifferenceName('');
      setIncludeMissingTriggers(false); setCopyDataSettings(new Map()); setSelectedViews(new Map()); setViewSearch(''); setViewPage(0);
      setOverrides(new Map(tables.map(pair => [pair.source, pair.target])));
      setSelected(new Set(tables.map(pair => pair.source)));
    },
  });
  const close = () => { if (!running.current) onClose(); };
  if (!visible) return null;
  const currentDataCheck = receipt ? currentStructureDataComparison(dataCheck, dataSource, dataTarget) : undefined;
  if (checkingData && currentDataCheck) return <PairedDataCompareDialog configuration={currentDataCheck} connections={connections}
    onClose={() => setCheckingData(false)}/>;
  const combined = reviewed?.kind === 'columns' || reviewed?.kind === 'rebuild' ? reviewed.data.indexes : undefined;
  const combinedTriggers = reviewed?.kind === 'columns' || reviewed?.kind === 'rebuild' ? reviewed.data.triggers : undefined;
  const removedColumns = reviewed?.kind === 'rebuild' ? reviewed.data.removedColumns :
    reviewed?.kind === 'columns' && reviewed.data.confirmDrop ? reviewed.data.removed : undefined;
  const createdViews = reviewed?.kind === 'create' ? reviewed.data.views :
    reviewed?.kind === 'columns' || reviewed?.kind === 'rebuild' ? reviewed.data.createdViews : undefined;
  const copyingMissingData = reviewed?.kind === 'create' && reviewed.copyData;
  const copyingMixedData = (reviewed?.kind === 'columns' || reviewed?.kind === 'rebuild') && reviewed.data.copyCreatedTableData;
  const reviewText = (reviewed?.kind === 'columns' || reviewed?.kind === 'rebuild') && reviewed.createdPairs
    ? { confirmation: text.mixedConfirmation, apply: copyingMixedData ? text.applyMixedData : createdViews ? text.applyMixedObjects : text.applyMixed,
      hint: copyingMixedData ? text.mixedDataTarget : createdViews ? text.mixedObjectsTarget : text.mixedTarget } :
    combinedTriggers ? { confirmation: text.structureConfirmation, apply: text.applyStructure, hint: text.structureTarget } :
    combined ? { confirmation: text.combinedConfirmation, apply: text.applyCombined, hint: text.combinedTarget } : {
    create: copyingMissingData ? { confirmation: text.copyConfirmation, apply: text.applyData, hint: text.copyMissingHint } :
      createdViews ? { confirmation: text.objectConfirmation, apply: text.applyObjects, hint: text.objectHint } :
        { confirmation: text.confirmation, apply: text.apply, hint: text.missingHint },
    indexes: { confirmation: text.indexConfirmation, apply: text.applyIndexes, hint: text.indexTarget },
    columns: { confirmation: text.columnConfirmation, apply: text.applyColumns, hint: text.columnTarget },
    rebuild: { confirmation: text.columnConfirmation, apply: text.applyColumns, hint: common.rebuildSnapshot },
    triggers: { confirmation: text.triggerConfirmation, apply: text.applyTriggers, hint: common.triggerSnapshot },
  }[reviewed?.kind ?? 'create'];
  const actionLabels = { create: common.create, replace: common.replace, drop: common.drop };
  return <Modal title={text.title} wide onClose={close} subdialog={renames.dialog ?? recovery.dialog ?? browser.dialog ?? recheck.dialog}>
    <div className="modal-content schema-compare-content">
      <div className="form-grid">
        <Field label={common.source + common.connection}><select aria-label={common.source + common.connection}
          disabled={locked} value={source} onChange={event => changeEndpoint(() => setSource(event.target.value))}>
          <option value="">—</option>{connections.map(profile => <option key={profile.id} value={profile.id}>{profile.name}</option>)}</select></Field>
        <Field label={common.target + common.connection}><select aria-label={common.target + common.connection}
          disabled={locked} value={target} onChange={event => changeEndpoint(() => setTarget(event.target.value))}>
          <option value="">—</option>{connections.map(profile => <option key={profile.id} value={profile.id}>{profile.name}</option>)}</select></Field>
      </div>
      <CompareNamedProfiles scope={profileScope} options={profileOptions?.data} disabled={locked} limits={dataCompareProfileLimits} text={profileText}
        list={listProfiles} mutate={mutateProfiles} onApply={applyProfile}/>
      <div className="schema-compare-pair-actions">
        <button disabled={locked || !valid} onClick={() => void run('directory')}>{text.read}</button>
        <button disabled={locked || !directory || swapBlocked} onClick={() => void run('swap')}>{common.swap}</button>
        {recovery.button}
        <Field label={text.search}><input aria-label={text.search} disabled={locked || !directory} value={search} onChange={event => {
          setSearch(event.target.value); setPage(0); setEditingPair('');
        }}/></Field>
        <button disabled={locked || !comparable.length} onClick={() => void run('compare')}>{text.compare}</button>
        {recheck.controls(locked || !comparable.length, () => void run('compare', true))}
        {renames.button}
        {!busy && comparable.some(row => rawDifferences?.has(row.source)) && <StructureCompareReportExport batch browse={browser.browse} disabled={locked}
          capture={captureBatch}/>}
        {source !== target && !!directory?.sourceViews.length && <button disabled={locked}
          onClick={() => { clearPlan(); onViews({ source, target, tablePairs: viewTablePairs }); }}>{text.syncPairedViews}</button>}
        {directory && <label className="inline-field"><input type="checkbox" checked={includeMissingTriggers}
          disabled={locked || !missing.length || targetProfile?.sqlite.readOnly} onChange={event => {
            if (running.current || unknown) return;
            const current = ownedPreview.current;
            if (current?.kind === 'create' || (current?.kind === 'columns' || current?.kind === 'rebuild') && current.createdPairs) clearPlan();
            setError(''); setReceipt(''); setIncludeMissingTriggers(event.target.checked);
          }}/>{text.includeMissingTriggers}</label>}
        <button type="button" disabled={locked || !canFindDependencies} onClick={() => void run('dependencies')}>{text.includeDependencies}</button>
        <button disabled={locked || !canCreate} onClick={() => void run('preview')}>{views.length ? text.previewObjects : text.preview}</button>
        {missing.length > 0 && <button disabled={locked || !canCopyMissingData}
          onClick={() => void run('preview-data')}>{text.previewData}</button>}
        {(missing.length > 0 || views.length > 0) && <button disabled={locked || !canPreviewMixed} onClick={() => void run('preview-mixed')}>
          {views.length ? text.previewMixedObjects : text.previewMixed}</button>}
        {missing.length > 0 && kinds > 0 && <button disabled={locked || !canPreviewMixed || !canCopyMissingData} onClick={() => void run('preview-mixed-data')}>
          {text.previewMixedData}</button>}
        <button disabled={locked || !indexGroups.length || indexesNeedColumns || targetProfile?.sqlite.readOnly} onClick={() => void run('preview-indexes')}>{text.previewIndexes}</button>
        <button disabled={locked || !canPreviewColumns} onClick={() => void run('preview-columns')}>{text.previewColumns}</button>
        <button disabled={locked || !canPreviewCombined} onClick={() => void run('preview-combined')}>{triggerCount > 0 ? text.previewStructure : text.previewCombined}</button>
        <button disabled={locked || !canPreviewTriggers} onClick={() => void run('preview-triggers')}>{text.previewTriggers}</button>
      </div>
      {directory && swapBlocked && <p role="status">{text.swapBlocked}</p>}
      {missingIndexColumns && <p role="status">{text.pickIndexColumns}</p>}
      {missingConstraintParts && <p role="status">{text.pickConstraintParts}</p>}
      {missingForeignParents && <p role="status">{text.pickForeignParents}</p>}
      {renameConflict && <p role="status">{common.renameColumnConflict}</p>}
      {renamesColumns && (kinds > 1 || canCreate) && <p role="status">{text.renameColumnObjects}</p>}
      {(createError || viewError) && <p role="alert">{createError || viewError}</p>}
      {copyScopeError && <p role="alert">{copyScopeError}</p>}
      {triggerCount > sqliteTriggerBatchLimit && <p role="alert">{text.triggerMaximum(sqliteTriggerBatchLimit)}</p>}
      {loaded && !directory && <p role="alert">{text.changed}</p>}
      {directory && <>
        <TablePairPicker catalogue={directory} sources={ruleSources} targets={directory.target} targetOwners={targetOwners}
          allSources={directory.source} allTargets={directory.target}
          sameScope={source === target} capacity={limit - selected.size - selectedViews.size} disabled={locked} append={appendTablePairs}/>
        <div className="schema-compare-pair-actions">
          <button disabled={locked || !matchedPaired.length} onClick={() => chooseFilteredTables('paired')}>{text.selectPairedTables}</button>
          <button disabled={locked || targetProfile?.sqlite.readOnly || !matchedMissing.length}
            onClick={() => chooseFilteredTables('missing')}>{text.selectMissingTables}</button>
          <button disabled={locked || !matchedSelected.length} onClick={() => chooseFilteredTables('clear')}>{text.deselectFilteredTables}</button>
        </div>
        {differenceScope.length > 0 && <fieldset disabled={locked}>
          <legend>{text.bulkDifferences}</legend>
          <div className="schema-compare-pair-actions">
            <Field label={searchText.name}><input type="search" aria-label={searchText.name} value={differenceName}
              onChange={event => setDifferenceName(event.target.value)}/></Field>
            <Field label={text.differenceCategory}><select aria-label={text.differenceCategory} value={differenceFilter}
              onChange={event => setDifferenceFilter(event.target.value as DifferenceFilter)}>
              <option value="all">{text.differenceCategories.all}</option>
              {differenceWriters.map(writer => <option key={writer} value={writer}>{text.differenceCategories[writer]}</option>)}
            </select></Field>
            <label className="inline-field"><input type="checkbox" checked={includeRemoval} disabled={targetProfile?.sqlite.readOnly}
              onChange={event => setIncludeRemoval(event.target.checked)}/>{text.includeRemoval}</label>
            <button type="button" disabled={targetProfile?.sqlite.readOnly || !!differenceNeedle && !bulkMatches.length}
              onClick={() => chooseDifferences(true)}>{text.selectFilteredDifferences}</button>
            <button type="button" disabled={targetProfile?.sqlite.readOnly || !bulkCanClear}
              onClick={() => chooseDifferences(false)}>{text.deselectFilteredDifferences}</button>
            {differenceScope.some(({ table }) => columnProfiles.get(table)?.some(pair => pair.attributes?.length &&
              matchesStructureDifferenceName(differenceNeedle, pair.source, pair.target))) &&
              <button type="button" disabled={targetProfile?.sqlite.readOnly} onClick={restoreColumnAttributes}>{text.restoreColumnAttributes}</button>}
            <p role="status">{differenceNeedle && searchText.matches(bulkMatches.length)}{text.differencesSelected(bulkSelectionCount)}</p>
          </div>
        </fieldset>}
        <div className="schema-compare-results"><table><thead><tr><th>{common.source + common.table}</th><th>{common.target + common.table}</th><th>{common.compare}</th></tr></thead><tbody>
          {visibleRows.map(row => {
            const copyData = copyDataSettings.get(row.source);
            const difference = visibleDifferences?.get(row.source);
            const renameChoices = targetProfile?.sqlite.readOnly ? undefined : renameChoicesByTable.get(row.source);
            const selectedChange = selectedChanges.find(group => group.pair.source.table === row.source);
            const status = row.newTarget !== undefined
              ? row.missing ? text.missingNamed(row.newTarget) : row.newTarget ? text.newTargetOccupied(row.newTarget) : text.dependencyTargetRequired
              : row.missing ? text.missing : text.unpaired;
            return <tr key={row.source}><td><label><input type="checkbox" aria-label={text.select(row.source)} checked={selected.has(row.source)} disabled={locked}
              onChange={event => { const next = new Set(selected); if (event.target.checked) next.add(row.source); else next.delete(row.source); choose(next); }}/>{row.source}</label></td>
            <td><button aria-label={text.pair(row.source)} aria-expanded={editingPair === row.source} disabled={locked}
              onClick={() => { setDraftNewTarget(row.newTarget ?? row.source); setTargetSearch(''); setEditingPair(value => value === row.source ? '' : row.source); }}>{row.target || status}</button>
            {editingPair === row.source && <div className="schema-compare-catalogue-fields">
              {directory.target.length > 0 && <Field label={text.searchTarget}><input aria-label={text.searchTarget} value={targetSearch}
                disabled={locked} onChange={event => setTargetSearch(event.target.value)}/></Field>}
              <select aria-label={text.targetChoice} value={row.target} disabled={locked} onChange={event => chooseTarget(row, event.target.value)}>
                <option value="">{status}</option>{targetOptions.filter(name => source !== target || name !== row.source).map(name =>
                  <option key={name} value={name} disabled={name !== row.target && pairedTargets.has(name)}>{name}</option>)}</select>
              {source !== target && <div className="schema-compare-pair-form">
                <Field label={text.newTargetName}><input aria-label={text.newTargetName} value={draftNewTarget} maxLength={510}
                  disabled={locked} onChange={event => setDraftNewTarget(event.target.value)}/></Field>
                <button type="button" disabled={locked} onClick={() => chooseTarget(row, { newTarget: draftNewTarget })}>{text.useNewTarget}</button>
                {row.newTarget !== undefined && <button type="button" disabled={locked}
                  onClick={() => chooseTarget(row)}>{text.resetTarget}</button>}
              </div>}
            </div>}</td>
            <td>{row.missing && selected.has(row.source) && !targetProfile?.sqlite.readOnly && <div className="schema-compare-catalogue-fields">
              <Field label={text.copyDataScope(row.source)}><select aria-label={text.copyDataScope(row.source)} disabled={locked}
                value={copyData === 'structure' ? 'structure' : copyData ? 'filtered' : 'all'}
                onChange={event => {
                  const mode = event.currentTarget.value;
                  changeCopyData(row.source, () => mode === 'structure' ? 'structure' : mode === 'filtered' ? { mode: 'and', filters: [] } : undefined);
                }}>
                <option value="all">{text.copyDataModes.all}</option>
                <option value="structure">{text.copyDataModes.structure}</option>
                <option value="filtered">{text.copyDataModes.filtered}</option>
              </select></Field>
              {copyData && copyData !== 'structure' && <SqliteTransferFilter key={JSON.stringify([source, versions[source]])}
                connectionId={source} table={row.source} title={text.copyDataFilter(row.source)} draft={copyData} disabled={locked}
                onChange={update => changeCopyData(row.source, setting => setting && setting !== 'structure' ? update(setting) : setting)}/>}
            </div>}
              {difference && <><p>{difference.tableChanged ? text.different : text.same}</p><p>{text.counts(difference.columns.length, difference.indexes.length, difference.triggers.length, difference.checks.length, difference.uniques.length, difference.primary.length, difference.foreign.length)}</p>
              {!!difference.columns.length && <details><summary>{text.columnChanges}</summary>{difference.columns.map(column => <div key={column.name}>
                <label className="inline-field">
                  <input type="checkbox" aria-label={text.selectColumn(row.source, column.name)} checked={picked.columns?.get(row.source)?.has(column.name) ?? false}
                    disabled={locked || !selected.has(row.source) || !selectableColumn(column)} onChange={event => toggleDifference('columns', row.source, column.name, event.target.checked)}/>
                  {column.name} · {column.addition && 'generation' in column.addition ? common.addGenerated(column.addition.generation.storage) :
                    column.action?.kind === 'add' || column.addition ? common.create : column.action?.kind === 'drop' ? common.dropColumn :
                    column.action?.kind === 'rename' ? common.renameColumn(column.action.name, column.action.newName) :
                      column.action?.kind === 'nullable' ? text.nullableColumn : column.rebuild ? common.columnChange(column.rebuild) : text.columnDetail}
                  {column.requiredConstraints && <span>{text.columnNeedsConstraints}</span>}
                </label>
                {renameChoices?.sources.has(column.name) && renameChoices.targets.length > 0 &&
                  <SqliteStructureColumnPair table={row.source} column={column.name} targets={renameChoices.targets} pairs={columnRenames.get(row.source)}
                    editing={editingColumnPair?.table === row.source && editingColumnPair.column === column.name}
                    disabled={locked || !selected.has(row.source)}
                    attributes={column.pairedAttributes} selectedAttributes={picked.pairedAttributes?.get(row.source)?.get(column.name)}
                    attributesDisabled={!picked.columns?.get(row.source)?.has(column.name)}
                    onAttributeChange={(attribute, checked) => togglePairedAttribute(row.source, column.name, attribute, checked)}
                    onToggle={() => setEditingColumnPair(previous => previous?.table === row.source && previous.column === column.name
                      ? undefined : { table: row.source, column: column.name })}
                    onChange={targetColumn => pairColumn(row.source, column.name, targetColumn)}/>}
              </div>)}</details>}
              {selectedChange?.proposedOrder && orderMatches(row.source, differenceNeedle, differenceFilter) && <div>
                <label className="inline-field"><input type="checkbox" checked={!!selectedChange.columnOrder} disabled={locked || targetProfile?.sqlite.readOnly}
                  onChange={event => toggleDifference('order', row.source, row.source, event.target.checked)}/>{text.alignColumnOrder(row.source)}</label>
                {selectedChange.columnOrder && <p aria-label={common.plannedColumnOrder}>{selectedChange.columnOrder.filter(name =>
                  !selectedChange.columns.some(change => change.action?.kind === 'drop' && change.action.name === name)).join(' → ')}</p>}
              </div>}
              {!!difference.indexes.length && <details><summary>{text.indexChanges}</summary>{difference.indexes.map(index => <label key={index.name} className="inline-field">
                <input type="checkbox" aria-label={text.selectIndex(row.source, index.name)} checked={picked.indexes?.get(row.source)?.has(index.name) ?? false}
                  disabled={locked || !selected.has(row.source) || !index.actions.length} onChange={event => toggleDifference('indexes', row.source, index.name, event.target.checked)}/>
                {index.name} · {!index.actions.length ? common.unavailable : index.source && index.target ? common.replace : index.source ? common.create : common.drop}
                {index.requiredColumns && <span>{text.indexNeedsColumns(index.requiredColumns)}</span>}
              </label>)}</details>}
              {!!difference.uniques.length && <details><summary>{text.uniqueChanges}</summary>{difference.uniques.map(unique => <label key={unique.key} className="inline-field">
                <input type="checkbox" aria-label={text.selectUnique(row.source, unique.name)} checked={picked.uniques?.get(row.source)?.has(unique.key) ?? false}
                  disabled={locked || !selected.has(row.source) || !unique.edit} onChange={event => toggleDifference('uniques', row.source, unique.key, event.target.checked)}/>
                {unique.name} · {unique.edit?.kind === 'add' ? common.create : unique.edit?.kind === 'remove' ? common.drop : unique.edit ? common.replace : common.unavailable}
                {unique.requiredColumns && <span>{text.constraintNeedsColumns(unique.requiredColumns)}</span>}
              </label>)}</details>}
              {!!difference.checks.length && <details><summary>{text.checkChanges}</summary>{difference.checks.map(check => <label key={check.key} className="inline-field">
                <input type="checkbox" aria-label={text.selectCheck(row.source, check.name)} checked={picked.checks?.get(row.source)?.has(check.key) ?? false}
                  disabled={locked || !selected.has(row.source) || !check.edit} onChange={event => toggleDifference('checks', row.source, check.key, event.target.checked)}/>
                {check.name} · {check.edit?.kind === 'add' ? common.create : check.edit?.kind === 'remove' ? common.drop : check.edit ? common.replace : common.unavailable}
                {check.requiredColumns && <span>{text.constraintNeedsColumns(check.requiredColumns)}</span>}
              </label>)}</details>}
              {!!difference.primary.length && <details><summary>{text.primaryChanges}</summary>{difference.primary.map(primary => <label key={primary.key} className="inline-field">
                <input type="checkbox" aria-label={text.selectPrimary(row.source)} checked={picked.primary?.get(row.source)?.has(primary.key) ?? false}
                  disabled={locked || !selected.has(row.source) || !primary.edit} onChange={event => toggleDifference('primary', row.source, primary.key, event.target.checked)}/>
                {primary.name} · {primary.edit?.kind === 'add' ? common.create : primary.edit?.kind === 'remove' ? common.drop : primary.edit ? common.replace : common.unavailable}
                {primary.requiredColumns && <span>{text.constraintNeedsColumns(primary.requiredColumns)}</span>}
              </label>)}</details>}
              {!!difference.foreign.length && <details><summary>{text.foreignChanges}</summary>{difference.foreign.map(foreign => <label key={foreign.key} className="inline-field">
                <input type="checkbox" aria-label={text.selectForeign(row.source, foreign.name)} checked={picked.foreign?.get(row.source)?.has(foreign.key) ?? false}
                  disabled={locked || !selected.has(row.source) || !foreign.edit} onChange={event => toggleDifference('foreign', row.source, foreign.key, event.target.checked)}/>
                {foreign.name} · {foreign.edit?.kind === 'add' ? common.create : foreign.edit?.kind === 'remove' ? common.drop : foreign.edit ? common.replace : common.unavailable}
                {foreign.requiredColumns && <span>{text.constraintNeedsColumns(foreign.requiredColumns)}</span>}
                {foreign.requiredParent && <span>{text.foreignNeedsParent(foreign.requiredParent.target)}</span>}
              </label>)}</details>}
              {!!difference.triggers.length && <details><summary>{text.triggerChanges}</summary>{difference.triggers.map(trigger => <label key={trigger.name} className="inline-field">
                <input type="checkbox" aria-label={text.selectTrigger(row.source, trigger.name)} checked={picked.triggers?.get(row.source)?.has(trigger.name) ?? false}
                  disabled={locked || !selected.has(row.source) || !trigger.action} onChange={event => toggleDifference('triggers', row.source, trigger.name, event.target.checked)}/>
                {trigger.name} · {trigger.action ? actionLabels[trigger.action] : common.unavailable}
              </label>)}</details>}</>}
              {row.target && <button disabled={locked} onClick={() => { clearPlan(); onDetail(pairFor(row)); }}>{text.detail}</button>}</td></tr>;
          })}
          {!visibleRows.length && <tr><td colSpan={3}>{text.noSource}</td></tr>}
        </tbody></table></div>
        <div className="schema-compare-pair-actions"><p>{text.selected(chosen.length)}</p>{pages > 1 && <>
          <button disabled={locked || activePage === 0} onClick={() => { setPage(activePage - 1); setEditingPair(''); }}>{text.previous}</button>
          <p>{text.page(activePage + 1, pages)}</p>
          <button disabled={locked || activePage + 1 === pages} onClick={() => { setPage(activePage + 1); setEditingPair(''); }}>{text.next}</button>
        </>}</div>
        {targetOnly.length > 0 && <details className="schema-compare-catalogue-differences"><summary>{text.targetOnly(targetOnly.length)}</summary>
          <div className="schema-compare-catalogue-fields"><ul>{targetOnly.map(name => <li key={name}>{name}</li>)}</ul></div></details>}
        {source !== target && directory.sourceViews.length > 0 && <details className="schema-compare-catalogue-differences">
          <summary>{text.missingViews}{views.length > 0 ? ' · ' + text.selectedViews(views.length) : ''}</summary>
          <fieldset disabled={locked || targetProfile?.sqlite.readOnly}>
            <div className="schema-compare-pair-actions">
              <Field label={text.searchViews}><input aria-label={text.searchViews} value={viewSearch} onChange={event => {
                setViewSearch(event.target.value); setViewPage(0);
              }}/></Field>
              <button disabled={!matchedViewsMissing.length} onClick={() => chooseFilteredViews(true)}>{text.selectMissingViews}</button>
              <button disabled={!matchedViewsSelected.length} onClick={() => chooseFilteredViews(false)}>{text.deselectFilteredViews}</button>
            </div>
            {!viewMatches.length && <p>{text.noViews}</p>}
            {visibleViews.map(name => <div className="inline-field" key={name}>
              <label><input type="checkbox" checked={selectedViews.has(name)} aria-label={text.selectView(name)}
                onChange={event => chooseView(name, event.target.checked ? directory.occupied.has(fold(name)) ? '' : name : undefined)}/>{name}</label>
              {selectedViews.has(name) && <Field label={text.newViewName(name)}><input aria-label={text.newViewName(name)}
                value={selectedViews.get(name)} maxLength={510} onChange={event => chooseView(name, event.target.value)}/></Field>}
            </div>)}
            {viewPages > 1 && <div className="schema-compare-pair-actions">
              <button disabled={activeViewPage === 0} onClick={() => setViewPage(activeViewPage - 1)}>{text.previousViews}</button>
              <p>{text.page(activeViewPage + 1, viewPages)}</p>
              <button disabled={activeViewPage + 1 === viewPages} onClick={() => setViewPage(activeViewPage + 1)}>{text.nextViews}</button>
            </div>}
          </fieldset>
        </details>}
      </>}
      {reviewed && plan && <fieldset disabled={locked}>
        <p>{reviewText.hint}</p>
        {'copyData' in reviewed && reviewed.copyData && <ul aria-label={text.copyDataReview}>
          {reviewed.copyData.map(item => <li key={item.name}>
            {item.name} · {item.conditions ? text.copyDataConditions(item.conditions) : text.copyDataModes[item.mode]}
          </li>)}
        </ul>}
        {(reviewed.kind === 'columns' || reviewed.kind === 'rebuild') && reviewed.data.createdTables &&
          <p>{text.mixedCreateNames(reviewed.data.createdTables)}</p>}
        {combined && <p>{text.combinedCounts(combined.added, combined.removed)}</p>}
        {combinedTriggers && <ul>{combinedTriggers.map(item => <li key={item.name}>{item.table} · {item.name} · {actionLabels[item.action]}</li>)}</ul>}
        {removedColumns !== undefined && <p>{common.dropColumnWarning(removedColumns)}</p>}
        {reviewed.kind === 'columns' && reviewed.data.renamed > 0 && <p>{reviewed.data.nullabilityChanged > 0 ? common.renameNullableSnapshot : common.renameColumnSnapshot}</p>}
        {reviewed.kind === 'triggers' ? <ol>{reviewed.data.triggers?.map(item => <li key={item.name}>{item.table} · {item.name} · {actionLabels[item.action]}</li>) ??
          <li>{reviewed.data.target.name} · {actionLabels[reviewed.data.action]}</li>}</ol> :
          <ol>{(reviewed.data.tables ?? (reviewed.kind === 'create' && createdViews ? [] : [reviewed.data.target.table])).map(name => <li key={name}>{name}</li>)}
            {createdViews?.map(name => <li key={name}>{text.createViewName(name)}</li>)}</ol>}
        {'warnings' in plan && plan.warnings.map(warning => <p key={warning}>{warning}</p>)}
        {reviewed.kind === 'rebuild' && <p>{common.rebuildExportHint}</p>}
        <pre className="pg-create-sql">{plan.sql.join(';\n\n') + ';'}</pre>
        {!copyingMissingData && <StructureScriptExport key={plan.previewId} disabled={locked}
          save={() => invoke('sqlite.structureCompare.exportSql', { previewId: plan.previewId })}/>}
        {requiredAcknowledgements?.map(item => <label className="inline-field" key={item}>
          <input type="checkbox" checked={acknowledgements.includes(item)} onChange={event => {
            const checked = event.target.checked;
            setAcknowledgements(previous => checked ? [...previous, item] : previous.filter(value => value !== item));
          }}/>{sqliteObjectsZh.acknowledgementLabels[item]}
        </label>)}
        <Field label={reviewText.confirmation}><input value={confirmation} placeholder={plan.confirmation}
          aria-label={reviewText.confirmation}
          onChange={event => setConfirmation(event.target.value)}/></Field>
      </fieldset>}
      {busy && <p role="status">{stopping ? common.stopping : findingDependencies ? text.checkingDependencies : common.pending}</p>}
      {receipt && <p role="status">{receipt}</p>}
      <ErrorBox message={unknown ? common.unknown : error}/>
    </div>
    <footer className="modal-footer">
      {!initialPairs && currentDataCheck && <button type="button" disabled={locked || !!preview}
        onClick={() => { if (!running.current) setCheckingData(true); }}>{dataText.openFromStructure}</button>}
      <button disabled={locked} onClick={onBack}>{common.compareTables}</button>
      <button disabled={busy} onClick={close}>{initialPairs ? <StructureBackLabel/> : common.close}</button>
      {busy && <button disabled={stopping} onClick={stop}>{common.stop}</button>}
      <button className="primary" disabled={locked || !plan || !acknowledged || confirmation !== plan.confirmation} onClick={() => void run('apply')}>{reviewText.apply}</button>
    </footer>
  </Modal>;
}
