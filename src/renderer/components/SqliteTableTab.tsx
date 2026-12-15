import { draftHistoryZh } from '../locales/draftHistory.zh-CN';
import { binaryCellZh as gridImageText } from '../locales/binaryCell.zh-CN';
import { readGridRowHeight } from '../../shared/gridRowHeight';
import type { GridMatchRowsAction } from './GridRowSelectionActions';
import { tableRefreshShortcut } from '../tableRefreshShortcut';
import { objectQueryKeyShortcuts, objectQueryShortcutLabel, openTableObjectQuery, tableObjectQueryShortcut } from '../objectQueryNavigation';
import { tableApplyShortcut } from '../tableApplyShortcut';
import { gridQuickValueAssignment, gridQuickValueKinds, sqliteQuickValueAllowed, type GridQuickValue } from '../gridQuickValue';
import { gridQuickValueZh as quickValueText } from '../locales/gridQuickValue.zh-CN';
import { gridHeaderDetailsZh as headerText } from '../locales/gridHeaderDetails.zh-CN';
import { sqliteTableCreateZh as copyText } from '../locales/sqliteTableCreate.zh-CN';
import { SqliteRecordBatchDialog } from './SqliteRecordBatchDialog';
import { sqliteRecordBatchZh as batchText } from '../locales/sqliteRecordBatch.zh-CN';
import type { SqliteRecordPatch } from '../sqliteRecordBatch';
import { SqliteTableDraftDialog } from './SqliteTableDraftDialog';
import { sqliteTableDraftZh as draftFileText } from '../locales/sqliteTableDraft.zh-CN';
import type { SqliteDraftRestored, SqliteTableDraftDocument } from '../../shared/sqliteTableDraft';
import { sqliteEditValueSchema, sqliteTableEditLimits, type SqliteTableEditPreviewInput } from '../../shared/sqliteTableEdit';
import type { GridRangeTarget } from '../useGridCellRange';
import type { GridPasteShape } from '../gridRangePaste';
import { gridRangePasteZh as rangePasteText } from '../locales/gridRangePaste.zh-CN';
import { gridRangeFillColumns, gridRangeFillSource, type GridRangeFillInput } from '../gridRangeFill';
import { gridRangeFillZh as rangeFillText } from '../locales/gridRangeFill.zh-CN';
import { SqliteEditWorkspace, type SqliteWorkspaceFill, type SqliteWorkspaceRecordEdit } from '../sqliteEditWorkspace';
import { sqliteEditWorkspaceZh as workspaceText } from '../locales/sqliteEditWorkspace.zh-CN';
import { isSqliteRelatedTabId } from '../../shared/sqliteRelatedTab';
import { sqliteRelatedTableScope, type SqliteRelatedTableScope } from '../sqliteRelatedTable';
import { openSqliteRelatedTable } from '../openSqliteRelatedTable';
import { sqliteRelatedTableZh as relatedText } from '../locales/sqliteRelatedTable.zh-CN';
import type { SqliteIncomingOutput } from '../../shared/sqliteIncoming';
import { SqliteRelationDialog } from './SqliteRelationDialog';
import { sqliteRelationZh as relationText } from '../locales/sqliteRelation.zh-CN';
import { SqliteIncomingDialog } from './SqliteIncomingDialog';
import { sqliteIncomingZh as incomingText } from '../locales/sqliteIncoming.zh-CN';
import { SqliteTablePresetPanel } from './SqliteTablePresetPanel';
import { RecordTemplatesDialog } from './RecordTemplatesDialog';
import { RecordTemplateLease, sqliteTemplateCandidate, sqliteTemplateColumns, sqliteTemplateRows, type RecordTemplateCandidate, type RecordTemplateColumn } from '../recordTemplates';
import { recordTemplatesZh } from '../locales/recordTemplates.zh-CN';
import type { RecordTemplateContent } from '../../shared/recordTemplates';
import { SqliteRelationshipDialog } from './SqliteRelationshipDialog';
import { SqliteReferenceDialog } from './SqliteReferenceDialog';
import { sqliteReferenceDraft, type SqliteReferenceChoice } from '../sqliteReferenceChoice';
import { captureSqliteReferenceSource } from '../sqliteReferenceSource';
import { sqliteReferenceZh as referenceText } from '../locales/sqliteReference.zh-CN';
import { relationshipDiagramZh as diagramText } from '../locales/relationshipDiagram.zh-CN';
import { SqliteValueOptionsDialog } from './SqliteValueOptionsDialog';
import { SqliteStatisticsDialog } from './SqliteStatisticsDialog';
import { sqliteStatisticsZh as statisticsText } from '../locales/sqliteStatistics.zh-CN';
import type { SqliteRowCountInput, SqliteStatisticsSample } from '../../shared/sqliteStatistics';
import { sqliteValueOptionsZh as valuesText } from '../locales/sqliteValueOptions.zh-CN';
import type { SqliteValueOptionsInput } from '../../shared/sqliteValueOptions';
import type { SqliteTableFilter } from '../../shared/sqliteTableBrowse';
import { SqliteTableLayoutController, type SqliteLayoutView, type SqliteLayoutScope } from '../sqliteTableLayout';
import { sqliteLayoutProjection } from '../../shared/sqliteTableLayout';
import { sqliteTableLayoutZh as layoutText } from '../locales/sqliteTableLayout.zh-CN';
import { changeTablePreference, moveTableColumn, setTableHeaderColumnVisibility, freezeTableColumn, setTableFrozenThrough, setTableRowHeight } from '../tableColumnPreferences';
import { TablePreferencesDialog } from './TablePreferencesDialog';
import type { GridColumnFitSource } from '../gridColumnFit';
import type { TablePreferences } from '../../shared/tablePreferences';
import { sqliteTablePresetsZh as presetText } from '../locales/sqliteTablePresets.zh-CN';
import { sqlitePresetDraft } from '../sqliteTablePresetDraft';
import { sqliteTablePresetQuerySchema, validateSqlitePresetProfile, type SqliteTablePresetProfile, type SqliteTablePresetQuery } from '../../shared/sqliteTablePresets';
import { isTablePresetTabId, tablePresetIdFromTab } from '../../shared/tablePresetTab';
import { captureSqliteCellFilter, sqliteCheckedFilterDraft, sqliteTableRangeFilterDraft, type SqliteCellFilterSource } from '../sqliteTableCellFilter';
import { sqliteTableCellFilterZh as cellFilterText } from '../locales/sqliteTableCellFilter.zh-CN';
import { tableCellBoundActions, tableCellTextActions, type TableCellFilterMode } from '../tableCellFilter';
import { captureTableRangeBounds, tableCheckedBoundsOptions } from '../tableRangeFilter';
import { tableSelectedFilterZh as selectedFilterText } from '../locales/tableSelectedFilter.zh-CN';
import type { QueryResultCopyCell } from '../queryResultHeaderCopy';
import { SqliteTableFilters } from './SqliteTableFilters';
import type { SqliteTableRebuildTarget } from '../../shared/sqliteTableRebuild';
import { sqliteTableRebuildZh } from '../locales/sqliteTableRebuild.zh-CN';
import { sqliteObjectsZh } from '../locales/sqliteObjects.zh-CN';
import { sqliteTableMaintenanceZh } from '../locales/sqliteTableMaintenance.zh-CN';
import type { SqliteTableMaintenanceAction } from '../../shared/sqliteTableMaintenance';
import { sqliteTableRenameZh } from '../locales/sqliteTableRename.zh-CN';
import { ActionMenuSection } from './ActionMenu';
import { AdaptiveToolbar } from './AdaptiveToolbar';
import { TableReadHistory, useTableReadHistory } from './TableReadHistory';
import { tableFilterEnabledZh } from '../locales/tableFilterEnabled.zh-CN';
import { TableColumnChooser, useTableColumnChooser } from './TableColumnChooser';
import { tableColumnChooserZh } from '../locales/tableColumnChooser.zh-CN';
import { tableReadHistoryZh } from '../locales/tableReadHistory.zh-CN';
import { tableToolbarZh } from '../locales/tableToolbar.zh-CN';
import { navigationZh } from '../locales/navigation.zh-CN';
import { sqliteIndexesZh } from '../locales/sqliteIndexes.zh-CN';
import { sqliteColumnsZh } from '../locales/sqliteColumns.zh-CN';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import type { DataRow, ResultColumn, QueryResult } from '../../shared/contracts';
import type { GridRangeExportData } from '../gridRangeExport';
import type { SqliteOriginalValue, SqliteTableEditPreview } from '../../shared/sqliteTableEdit';
import type { SqliteTablePage } from '../../shared/sqliteTableBrowse';
import { sqliteTableBrowseLimits } from '../../shared/sqliteTableBrowse';
import { acquireWorkspaceBusy, useWorkspace, type WorkspaceTab, type WorkspaceBusyLease } from '../store';
import { cellPreview, invoke, ownCell, uid, errorMessage } from '../lib';
import { formatText } from '../locales/zh-CN';
import { resultExportData, type ResultGridSelection } from '../resultExport';
import { SqliteRecordPageNavigation, sqliteAdjacentRecord, sqliteRecordPageOffset } from '../sqliteRecordPageNavigation';
import { SqliteRowDetailPageNavigation, sqliteRowDetailPageOffset } from '../sqliteRowDetailPageNavigation';
import { SqliteTableBrowser, sqliteTableDraft, sqliteTableDraftChanged, type SqliteTableQuery, type SqliteTableView, type SqliteFilterDraft, type SqliteSortDraft } from '../sqliteTableBrowser';
import { sqliteHeaderSortFromGrid, sqliteHeaderSortToGrid, type SqliteHeaderSort } from '../sqliteTableHeaderSort';
import { parsePageJump, parseTablePageSize } from '../tableFilters';
import { prepareSqliteDuplicate, sqliteDuplicateSourceCurrent, type SqliteDuplicateSource } from '../sqliteTableDuplicate';
import type { SqliteCheckedRows } from '../sqliteTableSelection';
import { prepareSqliteFill, sqliteFillSourceCurrent, sqliteFilteredUpdateField, sqliteRangeFillConstant, stageSqliteIntegerSequence, stageSqliteNullFill, stageSqliteUuidFill, type SqliteFillSource, type SqliteFillField } from '../sqliteTableFill';
import { SqliteTableFillDialog } from './SqliteTableFillDialog';
import { sqliteTableFillZh as fillText } from '../locales/sqliteTableFill.zh-CN';
import { SqliteFilteredSelectIntent, type SqliteFilteredSelectPlan } from '../sqliteFilteredSelectUi';
import { sqliteFilteredDeleteZh as filteredDeleteText } from '../locales/sqliteFilteredDelete.zh-CN';
import { sqliteFilteredUpdateZh as filteredUpdateText } from '../locales/sqliteFilteredUpdate.zh-CN';
import { SqliteSearchRecordEditDialog } from './SqliteSearchRecordEditDialog';
import { SqliteFilteredSelectDialog } from './SqliteFilteredSelectDialog';
import { sqliteFilteredSelectZh as filteredSelectText } from '../locales/sqliteFilteredSelect.zh-CN';
import { openRowSqlDraft } from '../openRowSqlDraft';
import { sqliteTableBrowseZh as text } from '../locales/sqliteTableBrowse.zh-CN';
import { sqliteZh } from '../locales/sqlite.zh-CN';
import { openSqliteSchemaScript } from '../sqliteNavigation';
import { useUiCommandScope } from '../uiCommands';
import { ResultsGrid, type GridFindTarget } from './ResultsGrid';
import { openFocusedGridRowJump } from './GridRowJump';
import { SqliteTableExportDialog } from './SqliteTableExportDialog';
import { SqliteTableExportIntent } from '../sqliteTableExportUi';
import { sqliteTableExportZh as exportText } from '../locales/sqliteTableExport.zh-CN';
import { ResultExportDialog } from './ResultExportDialog';
import { projectSqliteTableStorage, sqliteCheckedExportSignature, snapshotSqliteCheckedExport } from '../sqliteCheckedExport';
import { projectFilteredCollection, useTableCheckedExport, type FilteredCollectionRead } from '../tableCheckedExport';
import { tableFilteredCollectionMaxRows } from '../../shared/tableFilteredCollection';
import { tableCheckedExportZh } from '../locales/tableCheckedExport.zh-CN';
import { TableCheckedExportActions } from './TableCheckedExportActions';
import { Empty, ErrorBox, Spinner } from './ui';
import { SqliteTableEditor, type SqliteEditView, type SqliteDraftRow } from '../sqliteTableEditor';
import { sqliteCopyCollectedInsertSql, sqliteCopyDeleteSql, sqliteCopyInsertSql, sqliteCopyPrimaryKeyQuery, sqliteCopyUpdateSql } from '../sqliteCopyInsertSql';
import { SqliteTableEditGrid, type SqliteTableFindGridHit } from './SqliteTableEditGrid';
import type { TableFieldFindDisplay } from './TableFieldFind';
import { SqliteTableFindPanel, type SqliteTableFindFocusRequest, type SqliteTableFindHighlights, type SqliteTableFindSeed } from './SqliteTableFindPanel';
import { captureSqliteReadonlyFind, type SqliteReadonlyFindSource } from '../sqliteReadonlyFind';
import { sqliteTextReplacementPlanValues, type SqliteFindRowScope, type SqliteTextReplacementPlan } from '../sqliteTableFindWorkerClient';
import { sqliteTableFindZh as findText } from '../locales/sqliteTableFind.zh-CN';
import { SqliteTableValueDialog, SqliteTablePreviewDialog } from './SqliteTableEditDialog';
import { sqliteTableEditZh as editText } from '../locales/sqliteTableEdit.zh-CN';
import { SqliteTableImportDialog, SqliteTableImportSource } from './SqliteTableImportDialog';
import { mysqlSqliteImportZh, postgresSqliteImportZh, sqliteTableImportZh as importText, sqliteImportCommittedMessage } from '../locales/sqliteTableImport.zh-CN';
import type { SqliteTableImportOutcome } from '../../shared/sqliteTableImport';
import { SqlitePasteInsertDialog } from './SqlitePasteInsertDialog';
import { gridRecordActionsZh as gridRecordText } from '../locales/gridRecordActions.zh-CN';
import { SqliteRecordTransferDialog } from './SqliteRecordTransferDialog';
import { SqlitePasteRangeDialog } from './SqlitePasteRangeDialog';
import { sqliteRangePastePlanValues, type SqlitePasteAnchor, type SqliteRangePastePlan } from '../sqliteTableRangePaste';
import { sqliteTableRangePasteZh as rangeText } from '../locales/sqliteTableRangePaste.zh-CN';
import { readSqliteClipboard, sqlitePastePlanValues, type SqliteClipboardSource, type SqlitePastePlan } from '../sqliteTableClipboard';
import { sqliteTableClipboardZh as clipboardText } from '../locales/sqliteTableClipboard.zh-CN';
import { sqliteRecordTransferZh as transferText } from '../locales/sqliteRecordTransfer.zh-CN';
import { captureSqliteTableTransfer, consumeStagedRecordTransfer, stagedRecordTransferInput, usePostgresRecordTransfer,
  type PostgresRecordTransfer, type RecordTransferInput } from '../postgresRecordTransfer';
import { queryToSqliteValues, sqliteColumnAcceptsTransferValue, sqliteTransferEngine, type SqliteTransferEngine } from '../sqliteRecordTransfer';
import { appModalSelector } from '../modalSelectors';
import { postgresRecordTransferZh } from '../locales/postgresRecordTransfer.zh-CN';
import type { StagedDraftTransferRequest } from './StagedDraftTransferDialog';
import { QueryRowDetails, type QueryRowDetailsBinding, type QueryRowDetailsView } from '../queryRowDetails';
import { QueryRowDetailsPanel } from './QueryRowDetailsPanel';
import { useRecordNavigator } from './RecordNavigator';
import { queryRowDetailsZh as detailText } from '../locales/queryRowDetails.zh-CN';
import '../sqliteTableBrowse.css';

interface FullExportOwner { intent: SqliteTableExportIntent; acquiring: boolean; lease?: WorkspaceBusyLease; }
interface ImportOwner { source: SqliteTableImportSource; page: SqliteTablePage; databaseFamily?: 'postgresql' | 'mysql'; acquiring: boolean; dirty: boolean; refreshed: boolean; lease?: WorkspaceBusyLease; }
interface EditInputTicket { id: string; editor: SqliteTableEditor; page: SqliteTablePage; rows: SqliteDraftRow[]; row: SqliteDraftRow; column?: number; duplicate?: { source: SqliteDuplicateSource; valid: boolean }; }
interface RangeInputTicket { id: string; editor: SqliteTableEditor; page: SqliteTablePage; rows: SqliteDraftRow[]; anchor: SqlitePasteAnchor; valid: boolean; source?: SqliteClipboardSource; shape?: GridPasteShape; projection?: string; appendAtEnd?: true; }
interface PasteInputTicket { id: string; editor: SqliteTableEditor; page: SqliteTablePage; rows: SqliteDraftRow[]; valid: boolean; source?: SqliteClipboardSource;
  transfer?: RecordTransferInput & { engine: SqliteTransferEngine; values: ReturnType<typeof queryToSqliteValues> }; matchAcquiring?: boolean; matchLease?: WorkspaceBusyLease; }
type FindInputTicket = {
  id: string; page: SqliteTablePage; rows: SqliteDraftRow[]; valid: boolean; preview: boolean; staging: boolean; retiringPreview?: string; seed?: SqliteTableFindSeed;
} & ({ editor: SqliteTableEditor; source?: undefined; visibleColumns?: undefined } | { editor?: undefined; source: SqliteReadonlyFindSource; refreshVersion: number; projectionKey: string; visibleColumns: readonly number[] });
interface EditPreviewTicket { id: string; editor: SqliteTableEditor; page: SqliteTablePage; rows: SqliteDraftRow[]; }
interface CheckedRowsOwner { id: string; editor: SqliteTableEditor; capture: SqliteCheckedRows; }
type FillInputTicket = { id: string; editor: SqliteTableEditor; valid: boolean; attached: boolean } &
  ({ mode: 'fill'; source: SqliteFillSource } | { mode: 'records'; source: SqliteFillSource } |
    { mode: 'workspace'; plan: SqliteWorkspaceFill } | { mode: 'workspace-records'; plan: SqliteWorkspaceRecordEdit });
interface FilteredSelectOwner { id: string; intent: SqliteFilteredSelectIntent; page: SqliteTablePage; query: SqliteTableQuery; editor: SqliteTableEditor | null; rows?: SqliteDraftRow[]; attached: boolean; }
interface FilteredWriteOwner {
  id: string; page: SqliteTablePage; draft: { kind: 'delete' | 'update'; query: SqliteTableQuery; schemaKey: string; acquire(): WorkspaceBusyLease };
  dirty: boolean; current(): boolean;
}

/** 初次请求只读取无条件第一页，不恢复未明确应用的草稿条件。 */
const initialQuery = (): SqliteTableQuery => ({ limit: 100, mode: 'and', filters: [], sort: [] });
/** 原 table 标签的 SQLite 分支复用分页来源；编辑采用独立快照，不借用查询标签事务。 */
type SqliteTableTabProps = { tab: WorkspaceTab; active: boolean; stagedDraftTransfer?: StagedDraftTransferRequest; refreshVersion?: number; refreshAutomatically?: boolean; onIndexes?(): void; onColumns?(): void; onRename?(): void; onSqliteTableRebuild?(target: SqliteTableRebuildTarget): void; onCopyTable?(): void; onMaintenance?(action: SqliteTableMaintenanceAction): void; onObject?(action: 'replace' | 'drop'): void;
  onChooseTransfer?(snapshot: PostgresRecordTransfer): void };
/** 重启后关联来源缺失时显示失效状态，绝不自动读取普通全表。 */
export function SqliteTableTab(props: SqliteTableTabProps) {
  const [related] = useState(() => sqliteRelatedTableScope(props.tab.id));
  if (isSqliteRelatedTabId(props.tab.id) && !related) return <div className="sqlite-table-tab"><ErrorBox message={relatedText.expired}/></div>;
  return <SqliteTableTabBody {...props} related={related}/>;
}
/** 独立关联页复用原浏览及编辑器；固定范围失效只撤权，保留已有草稿供核对。 */
function SqliteTableTabBody({ tab, active, stagedDraftTransfer, refreshVersion = 0, refreshAutomatically = true, onIndexes, onColumns, onRename, onSqliteTableRebuild, onCopyTable, onMaintenance, onObject, onChooseTransfer, related }: SqliteTableTabProps & { related?: SqliteRelatedTableScope }) {
  const profile = useWorkspace(state => state.connections.find(item => item.id === tab.connectionId));
  const hasPostgresSource = useWorkspace(state => state.connections.some(item => item.dialect === 'postgresql'));
  const hasMysqlSource = useWorkspace(state => state.connections.some(item => item.dialect === 'mysql' || item.dialect === 'mariadb'));
  const version = useWorkspace(state => state.connectionVersions[tab.connectionId] ?? 0);
  const readHistory = useTableReadHistory(JSON.stringify([tab.connectionId, version, tab.database, tab.table]));
  const columnChooser = useTableColumnChooser(JSON.stringify([tab.connectionId, version, tab.database, tab.table]));
  const recordRead = useRef(readHistory.record); recordRead.current = readHistory.record;
  const recordReadFailure = useRef(readHistory.recordReadFailure); recordReadFailure.current = readHistory.recordReadFailure;
  const externalBusy = useWorkspace(state => !!state.activeJobs[tab.id]);
  const latest = useRef({ tab, active, refreshVersion }); latest.current = { tab, active, refreshVersion };
  // 未知结构回执在原标签内持续阻止自动读取；切换标签或后续回执不能替代用户明确刷新。
  const automaticReads = useRef({ version: refreshVersion, blocked: false });
  if (automaticReads.current.version !== refreshVersion) automaticReads.current = { version: refreshVersion, blocked: automaticReads.current.blocked || !refreshAutomatically };
  const [view, setView] = useState<SqliteTableView>({ busy: false, stopping: false, error: '', columns: [] });
  const browserViewRef = useRef(view);
  const recordPageRef = useRef<SqliteRecordPageNavigation | undefined>(undefined), [recordPageNotice, setRecordPageNotice] = useState('');
  const recordNavigator = useRecordNavigator();
  const [conditions, setConditions] = useState(false), [limit, setLimit] = useState(100), [mode, setMode] = useState<'and' | 'or'>('and');
  const [filters, setFilters] = useState<SqliteFilterDraft[]>([]), [sort, setSort] = useState<SqliteSortDraft[]>([]), [validation, setValidation] = useState('');
  const [pageJump, setPageJump] = useState('');
  const [pageSizeInput, setPageSizeInput] = useState('');
  const [presetsVisible, setPresetsVisible] = useState(false);
  const [cellFilterOwner, setCellFilterOwner] = useState<{ id: string; page: SqliteTablePage; row: unknown; column: number; source: SqliteCellFilterSource }>(), cellFilterRef = useRef<typeof cellFilterOwner>(undefined);
  const [cellFilterReason, setCellFilterReason] = useState('');
  const [exportData, setExportData] = useState<{ result: GridRangeExportData; scope: 'table' | 'collected' | 'rectangle' } | null>(null);
  const applied = useRef(initialQuery());
  const filterScope = useMemo(() => ({}), [profile, version, tab.connectionId, tab.database, tab.table]);
  const [filterPause, setFilterPause] = useState<{ scope: object; filters: SqliteTableQuery['filters'] }>();
  const pausedFilters = filterPause?.scope === filterScope ? filterPause.filters : undefined;
  const presetTab = isTablePresetTabId('sqlite', tab.id);
  const openedPresetScope = useRef<object | undefined>(undefined);
  const presetNeedsOpen = presetTab && openedPresetScope.current !== filterScope;
  const presetOpening = useRef<{ current(): boolean } | undefined>(undefined);
  const [openingPreset, setOpeningPreset] = useState(false);
  useEffect(() => () => { presetOpening.current = undefined; }, []);
  const [filterFocusId, setFilterFocusId] = useState<string>();
  const [fullExport, setFullExport] = useState<FullExportOwner | null>(null), fullExportRef = useRef<FullExportOwner | null>(null);
  const [tableImport, setTableImport] = useState<ImportOwner | null>(null), importRef = useRef<ImportOwner | null>(null);
  const editorRef = useRef<SqliteTableEditor | null>(null), [editView, setEditView] = useState<SqliteEditView | null>(null);
  type DraftFileTicket = { id: string; mode: 'save' | 'restore'; target: SqliteTableDraftDocument['target']; source?: SqliteTableEditPreviewInput; activeSnapshotId?: string; valid: boolean; acquiring: boolean; lease?: WorkspaceBusyLease; check(): void; };
  const [draftFile, setDraftFile] = useState<DraftFileTicket>(), draftFileRef = useRef<DraftFileTicket | undefined>(undefined), restoredDraftRef = useRef(false), [restoredDraftView, setRestoredDraftView] = useState(false), pendingRestored = useRef<SqliteDraftRestored | undefined>(undefined);
  const [, updateDrafts] = useState(0);
  const [drafts] = useState(() => new SqliteEditWorkspace({ now: Date.now, changed: () => updateDrafts(value => value + 1), forgotten: page => controller.forget(page) }));
  /** 标签dirty包含全部保留页；后台页清理不能覆盖另一页或布局的未保存状态。 */
  function syncDraftDirty(): void { const now = useWorkspace.getState(), current = latest.current.tab; if (now.settings.tabs.find(item => item.id === current.id) === current) { const dirty = drafts.dirty || drafts.busy || layoutDirtyRef.current || !!importRef.current?.dirty || !!filteredWriteRef.current?.dirty; if (!!now.dirtyTabs[current.id] !== dirty) now.setDirty(current.id, dirty); } }
  type TemplateDialog = { lease: RecordTemplateLease; editor: SqliteTableEditor; candidate?: RecordTemplateCandidate; columns: RecordTemplateColumn[] };
  const templateRef = useRef<TemplateDialog | undefined>(undefined), [templateDialog, setTemplateDialog] = useState<TemplateDialog>(), [templateNotice, setTemplateNotice] = useState('');
  useEffect(() => { const stop = useWorkspace.subscribe(() => { templateRef.current?.lease.current(); }); return () => { stop(); templateRef.current?.lease.invalidate(); }; }, []);
  const layoutDirtyRef = useRef(false), layoutScopeRef = useRef<SqliteLayoutScope | undefined>(undefined);
  const [showGridImages, setShowGridImages] = useState(false);
  const [showFieldType, setShowFieldType] = useState(false);
  const [showRowId, setShowRowId] = useState(false);
  const [layoutView, setLayoutView] = useState<SqliteLayoutView>({ preferences: { version: 1, columns: [] }, ready: false, pending: false, dirty: false, error: '' });
  const [presetLayoutDraft, setPresetLayoutDraft] = useState<{ scope: object; refreshVersion: number; layout: TablePreferences }>();
  const [layoutDialog, setLayoutDialog] = useState<{ scope: object; preferences: TablePreferences; dirty: boolean }>();
  const [layout] = useState(() => new SqliteTableLayoutController({
    scope: () => { if (!layoutScopeRef.current) throw Error(layoutText.stale); return layoutScopeRef.current; },
    get: input => invoke('sqlite.tableLayout.get', input), save: input => invoke('sqlite.tableLayout.save', input), reset: input => invoke('sqlite.tableLayout.reset', input), acquire: () => acquireWorkspaceBusy(latest.current.tab.id),
    changed: next => { layoutDirtyRef.current = next.dirty; setLayoutView(next); const now = useWorkspace.getState(), current = latest.current.tab; if (now.settings.tabs.find(item => item.id === current.id) === current) now.setDirty(current.id, next.dirty || drafts.protected || !!importRef.current?.dirty || !!filteredWriteRef.current?.dirty); },
  }));
  const [selectedRow, setSelectedRow] = useState<string>(), [cellInput, setCellInput] = useState<EditInputTicket | null>(null), inputRef = useRef<EditInputTicket | null>(null);
  const [rowDetails] = useState(() => new QueryRowDetails());
  type DetailSelection = { binding: QueryRowDetailsBinding; index: number };
  const [detailSelection, setDetailSelection] = useState<DetailSelection | null>(null);
  const detailSelectionRef = useRef<DetailSelection | null>(null);
  const [rowDetail, setRowDetail] = useState<QueryRowDetailsView | null>(null);
  const detailPageIntentRef = useRef<SqliteRowDetailPageNavigation | undefined>(undefined), [detailPageNotice, setDetailPageNotice] = useState('');
  const [previewOpen, setPreviewOpen] = useState<EditPreviewTicket | null>(null), previewRef = useRef<EditPreviewTicket | null>(null);
  const [pasteOpen, setPasteOpen] = useState<PasteInputTicket | null>(null), pasteRef = useRef<PasteInputTicket | null>(null);
  const transferSnapshot = usePostgresRecordTransfer(state => state.snapshot);
  const transferEngine = sqliteTransferEngine(transferSnapshot);
  const transferEntry = transferSnapshot && 'table' in transferSnapshot.source ? transferText.tableEntry : transferText.entry;
  const [rangeOpen, setRangeOpen] = useState<RangeInputTicket | null>(null), rangeRef = useRef<RangeInputTicket | null>(null);
  const [rangeCell, setRangeCell] = useState<SqlitePasteAnchor>(), rangeCellRef = useRef<SqlitePasteAnchor | undefined>(undefined);
  const [findOpen, setFindOpen] = useState<FindInputTicket | null>(null), findRef = useRef<FindInputTicket | null>(null);
  const [findPreview, setFindPreview] = useState(false), [findFocus, setFindFocus] = useState<SqliteTableFindFocusRequest>({ id: 0, mode: 'find' });
  const [findHit, setFindHit] = useState<SqliteTableFindGridHit>();
  const [fieldFindDisplay, setFieldFindDisplay] = useState<TableFieldFindDisplay>();
  const [findHighlights, setFindHighlights] = useState<SqliteTableFindHighlights>();
  const [checkedRows, setCheckedRows] = useState<CheckedRowsOwner>(), checkedRef = useRef<CheckedRowsOwner | undefined>(undefined);
  const [checkedReadRows, setCheckedReadRows] = useState<{ id: string; selection: ResultGridSelection }>(), checkedReadRef = useRef<typeof checkedReadRows>(undefined);
  const [fillOpen, setFillOpen] = useState<FillInputTicket | null>(null), fillRef = useRef<FillInputTicket | null>(null);
  const [filteredSelectOpen, setFilteredSelectOpen] = useState<FilteredSelectOwner | null>(null), filteredSelectRef = useRef<FilteredSelectOwner | null>(null);
  const [filteredWriteOpen, setFilteredWriteOpen] = useState<FilteredWriteOwner | null>(null), filteredWriteRef = useRef<FilteredWriteOwner | null>(null);
  type DiagramOwner = { id: string; page: SqliteTablePage; valid: boolean; acquiring: boolean; lease?: WorkspaceBusyLease; current(): boolean; activity(delta: 1 | -1): void; };
  type ReferenceOwner = DiagramOwner & { column?: string; values: readonly (SqliteOriginalValue | undefined)[]; stage?(choice: SqliteReferenceChoice): boolean; incoming?: boolean; navigation?: boolean; open?(output: SqliteIncomingOutput): boolean };
  const [referenceOpen, setReferenceOpen] = useState<ReferenceOwner>(), referenceRef = useRef<ReferenceOwner | undefined>(undefined);
  const [diagramOpen, setDiagramOpen] = useState<DiagramOwner>(), diagramRef = useRef<DiagramOwner | undefined>(undefined);
  type ValuesOwner = { id: string; base: Omit<SqliteValueOptionsInput, 'column' | 'search' | 'taskId'>; columns: string[]; initialColumn?: string; mode: 'and' | 'or'; current(): boolean; apply(filter: SqliteTableFilter): boolean; valid: boolean; };
  const [valuesOpen, setValuesOpen] = useState<ValuesOwner>(), valuesRef = useRef<ValuesOwner | undefined>(undefined), valuesForm = useRef({ filters, mode, sort, limit }); valuesForm.current = { filters, mode, sort, limit };
  type StatisticsOwner = { id: string; base: Omit<SqliteRowCountInput, 'taskId'>; columns: string[]; sampleOrder: SqliteStatisticsSample['sort']; initialColumn?: string; valid: boolean; current(): boolean; onCount?(rows: string): void; };
  const [statisticsOpen, setStatisticsOpen] = useState<StatisticsOwner>(), statisticsRef = useRef<StatisticsOwner | undefined>(undefined);
  const [countedPage, setCountedPage] = useState<{ page: SqliteTablePage; query: SqliteTableQuery; refreshVersion: number; rows: string }>();
  // 同步观察标签和连接切换，来源离开后立即撤销原统计窗口。
  useLayoutEffect(() => statisticsOpen ? useWorkspace.subscribe(() => { statisticsOpen.current(); }) : undefined, [statisticsOpen]);
  const editRenderTicket = {}, editRender = useRef<object | undefined>(undefined);
  useLayoutEffect(() => { editRender.current = editRenderTicket; return () => { if (editRender.current === editRenderTicket) editRender.current = undefined; }; });
  /** 同步工作区通知与模态观察留下撤权墓碑，短暂切换再恢复也不复活旧续读。 */
  useEffect(() => {
    const stop = useWorkspace.subscribe(() => { recordPageRef.current?.current(); detailPageIntentRef.current?.current(); });
    const observer = typeof MutationObserver === 'undefined' ? undefined : new MutationObserver(records => {
      const continuations = [recordPageRef.current, detailPageIntentRef.current].filter(item => item !== undefined); if (!continuations.length) return;
      for (const record of records) for (const node of record.addedNodes) {
        if (node.nodeType !== 1) continue;
        const element = node as Element;
        if (['dialog', 'alertdialog'].includes(element.getAttribute('role') ?? '') || element.querySelector('[role="dialog"], [role="alertdialog"]')) continuations.forEach(item => item.invalidate());
      }
      continuations.forEach(item => item.current());
    });
    observer?.observe(document.body, { childList: true, subtree: true });
    return () => { stop(); observer?.disconnect(); recordPageRef.current?.invalidate(); detailPageIntentRef.current?.invalidate(); };
  }, []);
  const [controller] = useState(() => new SqliteTableBrowser({
    received: page => recordRead.current(page.readStatements, page.offset + 1, page.result.rows.length),
    receiveFailure: statements => recordReadFailure.current(statements),
    scope: () => {
      const current = latest.current, workspace = useWorkspace.getState(), present = workspace.settings.tabs.find(item => item.id === current.tab.id), connection = workspace.connections.find(item => item.id === current.tab.connectionId);
      return { tab: present, profile: connection, connectionId: current.tab.connectionId, database: current.tab.database, table: current.tab.table, version: workspace.connectionVersions[current.tab.connectionId] ?? 0, schemaRevision: current.refreshVersion, present: present === current.tab && present?.kind === 'table' && (!related || related.current()), ...(related ? { relation: related.relation } : {}), active: current.active && workspace.settings.activeTabId === current.tab.id, sqlite: connection?.dialect === 'sqlite', ...(connection?.dialect === 'sqlite' && !connection.sqlite.readOnly ? { editing: true } : {}) };
    },
    acquire: () => acquireWorkspaceBusy(latest.current.tab.id), read: (input, receiveFailure) => invoke('sqlite.tablePage', input, receiveFailure), release: snapshotId => invoke('sqlite.tableEdit.release', { snapshotId }), cancel: taskId => invoke('query.cancel', { taskId }), id: uid, changed: next => { browserViewRef.current = next; const continuation = recordPageRef.current; continuation?.observe(next); if (continuation && !continuation.current() && !next.busy) { recordPageRef.current = undefined; setRecordPageNotice(continuation.message); } const detailIntent = detailPageIntentRef.current; detailIntent?.observe(next); if (detailIntent && !detailIntent.current() && !next.busy) { detailPageIntentRef.current = undefined; setDetailPageNotice(detailIntent.message); } fullExportRef.current?.intent.current(); importRef.current?.source.observePage(next.page); setView(next); }, subscribe: changed => useWorkspace.subscribe(changed),
  }));
  useEffect(() => { controller.activate(); return () => controller.dispose(); }, [controller]);
  const target = useRef({ profile, version, connectionId: tab.connectionId, database: tab.database, table: tab.table });
  /** 普通页首屏无筛选，方案页只读取其本机方案。重新激活沿用本标签已应用的配置。 */
  useEffect(() => {
    const before = target.current, changed = before.profile !== profile || before.version !== version || before.connectionId !== tab.connectionId || before.database !== tab.database || before.table !== tab.table;
    target.current = { profile, version, connectionId: tab.connectionId, database: tab.database, table: tab.table };
    drafts.observe();
    if (automaticReads.current.blocked) { controller.observe(); setValidation(sqliteIndexesZh.tableStale); return; }
    // 有草稿时保留原页；连接或目标变化只撤销提交权，不拿新回包替换本地内容。
    if (drafts.protected || drafts.busy || importRef.current && (importRef.current.dirty || importRef.current.acquiring || importRef.current.lease)) { controller.observe(); if (active && editorRef.current) controller.restore(editorRef.current.page); return; }
    if (changed) { applied.current = initialQuery(); setLimit(100); setMode('and'); setFilters([]); setSort([]); setValidation(''); }
    if (!active) { controller.observe(); return; }
    dropEditor();
    if (presetNeedsOpen) void openPresetPage();
    else void controller.load(applied.current, 0);
  }, [controller, active, profile, version, tab.connectionId, tab.database, tab.table]);
  const structureVersion = useRef(refreshVersion);
  const structureDisplay = useRef<{ tab: WorkspaceTab; profile: typeof profile; version: number; page: SqliteTablePage } | undefined>(undefined), displayVersion = useRef(refreshVersion);
  /** 旧页只保展示，不再提供编辑/导入/导出授权；目标或profile变化不能继承该展示。 */
  useLayoutEffect(() => {
    if (displayVersion.current !== refreshVersion) { displayVersion.current = refreshVersion; if (view.page) structureDisplay.current = { tab, profile, version, page: view.page }; }
    if (view.page && controller.pageCurrent(view.page)) structureDisplay.current = undefined;
  }, [refreshVersion, view.page, tab, profile, version]);
  /** 结构回执只使旧快照失效；脏页、未决写入和其它弹窗不被后台刷新覆盖。 */
  useEffect(() => {
    if (structureVersion.current === refreshVersion) return; structureVersion.current = refreshVersion;
    controller.observe(); drafts.observe();
    const editor = editorRef.current, workspace = useWorkspace.getState();
    if (drafts.protected || drafts.busy || drafts.unknown || inputRef.current || previewRef.current || importRef.current || fullExportRef.current || exportData || workspace.dirtyTabs[tab.id] || workspace.activeJobs[tab.id] || automaticReads.current.blocked || !refreshAutomatically) { setValidation(sqliteIndexesZh.tableStale); return; }
    if (active && !presetNeedsOpen) { const offset = page?.offset ?? 0; dropEditor(); void controller.load(applied.current, offset); }
  }, [refreshVersion]);
  useLayoutEffect(() => { controller.observe(); drafts.observe(); fullExportRef.current?.intent.observe([view.page, applied.current, tab, profile, version, active]); importRef.current?.source.observe([view.page, applied.current, tab, profile, version, active]); });
  useEffect(() => { const stop = useWorkspace.subscribe(() => { fullExportRef.current?.intent.current(); importRef.current?.source.current(); }); return () => { stop(); fullExportRef.current?.intent.invalidate(); importRef.current?.source.invalidate(); }; }, []);
  /** 普通读取与文件恢复共用准确Editor端口；构造只处理本地值，登记后才可编辑。 */
  function makeEditor(received: SqliteTablePage, restored?: readonly import('../../shared/sqliteTableEdit').SqliteTableChange[]): SqliteTableEditor {
    const captured = { tab, profile, version, schemaRevision: refreshVersion };
    const editor: SqliteTableEditor = new SqliteTableEditor(received, {
        current: () => { const now = useWorkspace.getState(); return drafts.has(editor) && drafts.current(applied.current) && !drafts.unknown && (!related || related.current()) && now.settings.tabs.find(item => item.id === captured.tab.id) === captured.tab && now.connections.find(item => item.id === captured.tab.connectionId) === captured.profile && captured.profile?.dialect === 'sqlite' && !captured.profile.sqlite.readOnly && (now.connectionVersions[captured.tab.connectionId] ?? 0) === captured.version && latest.current.refreshVersion === captured.schemaRevision; },
        active: () => drafts.isActive(editor) && editorRef.current === editor && latest.current.active && useWorkspace.getState().settings.activeTabId === captured.tab.id,
        available: () => !useWorkspace.getState().activeJobs[captured.tab.id], acquire: () => acquireWorkspaceBusy(captured.tab.id), id: uid, now: Date.now,
        changed: next => { if (editorRef.current === editor) setEditView(next); updateDrafts(value => value + 1); }, dirty: () => syncDraftDirty(),
        batch: () => drafts.batch(editor), settled: outcome => drafts.settled(editor, outcome),
        preview: input => invoke('sqlite.tableEdit.preview', input), apply: input => invoke('sqlite.tableEdit.apply', { ...input, includeWriteTrace: true }),
        observeWrite: result => readHistory.recordWrite(result.writeTrace, result.outcome), release: input => invoke('sqlite.tableEdit.release', input), cancel: taskId => invoke('query.cancel', { taskId }),
        committed: () => { checkedExport.clear(); useWorkspace.getState().notify(editor.view.message); if (editorRef.current === editor) { const offset = editor.page.offset; dropEditor(); if (latest.current.active) void controller.load(applied.current, offset); } },
      }, restored);
    return editor;
  }
  /** 页面编辑能力只从后端签发的准确快照创建；同步订阅守住真实来源 ABA。 */
  useEffect(() => {
    const received = view.page;
    if (!received || editorRef.current?.page === received) return;
    if (received.edit?.kind !== 'editable') {
      if (drafts.protected && editorRef.current) { setValidation(received.edit?.reason || workspaceText.stale); controller.restore(editorRef.current.page); }
      return;
    }
    if (!controller.pageCurrent(received) || profile?.dialect !== 'sqlite' || profile.sqlite.readOnly) { controller.releaseUnadopted(received); return; }
    const continuation = recordPageRef.current;
    dropEditor(continuation?.current() ? continuation : undefined, true, true);
    try {
      const previous = drafts.cached(received.offset, applied.current);
      if (previous) {
        controller.releaseUnadopted(received);
        if (!controller.restore(previous.page)) throw Error(workspaceText.stale);
        editorRef.current = previous; drafts.select(previous); setEditView(previous.view); setSelectedRow(previous.view.rows[0]?.id);
        const row = continuation?.consume(previous.page, previous.view.rows); if (recordPageRef.current === continuation) recordPageRef.current = undefined;
        if (row) { setSelectedRow(row.id); openInput(previous, row); } return;
      }
    } catch (reason) { controller.releaseUnadopted(received); setValidation(errorMessage(reason)); if (editorRef.current) controller.restore(editorRef.current.page); return; }
    let adoptedEditor: SqliteTableEditor | undefined;
    try {
      const editor = makeEditor(received, pendingRestored.current?.page === received ? pendingRestored.current.changes : undefined);
      if (pendingRestored.current?.page === received) pendingRestored.current = undefined;
      // 构造阶段仅复制本地值；准确页交接成功后才把编辑器登记为快照拥有者。
      if (!controller.adopt(received)) { continuation?.invalidate(); if (recordPageRef.current === continuation) recordPageRef.current = undefined; controller.releaseUnadopted(received); return; }
      adoptedEditor = editor; drafts.add(editor, applied.current); editorRef.current = editor; syncDraftDirty(); setEditView(editor.view); setSelectedRow(editor.view.rows[0]?.id);
      const row = continuation?.consume(received, editor.view.rows);
      if (recordPageRef.current === continuation) recordPageRef.current = undefined;
      if (row) { setSelectedRow(row.id); openInput(editor, row); }
    } catch (reason) { if (pendingRestored.current?.page === received) pendingRestored.current = undefined; adoptedEditor?.dispose(); controller.forget(received); continuation?.invalidate(); if (recordPageRef.current === continuation) recordPageRef.current = undefined; setValidation(errorMessage(reason)); controller.releaseUnadopted(received); if (editorRef.current) controller.restore(editorRef.current.page); }
  }, [view.page]);
  useEffect(() => { const observe = () => { drafts.observe(); const input = inputRef.current; if (input?.duplicate) inputCurrent(input); }; const unsubscribe = useWorkspace.subscribe(observe); const timer = setInterval(observe, 5000); return () => { unsubscribe(); clearInterval(timer); filteredSelectRef.current?.intent.invalidate(); filteredSelectRef.current = null; if (fillRef.current) { fillRef.current.valid = false; fillRef.current = null; } drafts.clear(false); }; }, []);
  useEffect(() => { if (!view.busy && view.error && !view.page && editorRef.current && drafts.current(applied.current)) { setValidation(view.error); controller.restore(editorRef.current.page, true); } }, [view.busy, view.error, view.page]);
  // 导入草稿/原租约存活时保留准确原页；即使controller撤销来源，也不以新页覆盖草稿背景。
  const retained = structureDisplay.current, stalePage = retained?.tab === tab && retained.profile === profile && retained.version === version ? retained.page : undefined;
  const page = importRef.current && (importRef.current.dirty || importRef.current.acquiring || importRef.current.lease) ? importRef.current.page : editView && (editView.dirty || !view.page || editView.page === view.page) ? editView.page : view.page ?? stalePage;
  useEffect(() => {
    setPageJump(page ? String(Math.floor(page.offset / page.limit) + 1) : '');
    setPageSizeInput(page ? String(page.limit) : '');
  }, [page]);
  useEffect(() => {
    setCountedPage(current => current?.page === page && current?.refreshVersion === refreshVersion ? current : undefined);
  }, [page, refreshVersion]);
  // 只读表页的逐格类型由同一浏览快照提供，复用原行以核对选区位置。
  const rangeExportSource = useMemo<QueryResult | undefined>(() => page?.storageTypes
    ? { ...page.result, sqliteStorage: { version: 1, rows: page.storageTypes } } : undefined, [page]);
  const recentCount = page && countedPage?.page === page && countedPage.refreshVersion === refreshVersion && countedPage.query === applied.current && controller.pageCurrent(page) ? countedPage.rows : undefined;
  // 只读侧栏绑定原页的全部字段，不以网格列布局或同名对象代替原快照。
  const detailPage = page && active && !externalBusy && !editView && page.edit?.kind !== 'editable' && controller.pageCurrent(page) ? page : undefined;
  const detailBinding = rowDetails.bind(detailPage?.result, [detailPage, detailPage?.storageTypes]);
  const visibleRowDetail = rowDetail && rowDetails.valid(rowDetail) ? rowDetail : null;
  useEffect(() => {
    if (detailSelectionRef.current?.binding !== detailBinding) detailSelectionRef.current = null;
    setDetailSelection(current => current?.binding === detailBinding ? current : null);
    setRowDetail(current => current?.binding === detailBinding ? current : null);
    // 只消费已发布且准确绑定的新页；失效通知不被初始化过程清掉。
    const intent = detailPageIntentRef.current;
    if (!intent || !detailPage || !rowDetailsCurrent(detailBinding)) return;
    const index = intent.consume(detailPage);
    if (detailPageIntentRef.current === intent) detailPageIntentRef.current = undefined;
    if (index === undefined) return;
    try {
      setRowDetail(rowDetails.open(detailBinding, index));
      const selection = { binding: detailBinding, index };
      detailSelectionRef.current = selection; setDetailSelection(selection);
    } catch (reason) { setDetailPageNotice(errorMessage(reason)); }
  }, [detailBinding]);
  const names = (page?.columns ?? view.columns).map(column => column.name), invalidTarget = profile?.dialect !== 'sqlite' || tab.database !== 'main' || !tab.table;
  const presetScope = useMemo(() => ({ id: uid(), tab, profile, version, refreshVersion, page }), [tab, profile, version, refreshVersion, page]);
  const layoutScope = useMemo(() => ({ tab, profile, version }), [tab, profile, version]), layoutNamesKey = JSON.stringify(names);
  const pendingPresetLayout = presetLayoutDraft?.scope === layoutScope && presetLayoutDraft.refreshVersion === refreshVersion ? presetLayoutDraft : undefined;
  layoutScopeRef.current = { key: layoutScope, target: { connectionId: tab.connectionId, database: 'main', table: tab.table ?? '' }, names, current: () => { const state = useWorkspace.getState(); return !!page && (editorRef.current?.page === page ? editorRef.current.view.valid : controller.pageCurrent(page)) && profile?.dialect === 'sqlite' && latest.current.active && state.settings.activeTabId === tab.id && state.settings.tabs.find(item => item.id === tab.id) === tab && state.connections.find(item => item.id === tab.connectionId) === profile && (state.connectionVersions[tab.connectionId] ?? 0) === version; } };
  useEffect(() => { layout.activate(); return () => layout.dispose(); }, [layout]);
  useEffect(() => { layout.sync(); });
  useEffect(() => { setLayoutDialog(undefined); }, [layoutScope]);
  const projection = useMemo(() => sqliteLayoutProjection(names, layoutView.preferences), [layoutNamesKey, layoutView.preferences]);
  const pasteProjection = projection.map(item => item.index).join(',');
  const pasteProjectionRef = useRef(pasteProjection); pasteProjectionRef.current = pasteProjection;
  const shownColumns = useRef<ResultColumn[]>([]);
  const displayColumns = useMemo(() => {
    const next = page ? projection.map(column => page.result.columns[column.index]) : [];
    // 只改宽度时沿用原列身份，保留只读网格勾选。
    if (shownColumns.current.length !== next.length || next.some((column, index) => column !== shownColumns.current[index]))
      shownColumns.current = next;
    return shownColumns.current;
  }, [page, projection]);
  const collectScope = useMemo(() => ({}), [tab, profile, version, refreshVersion, applied.current, related]);
  const collectSignature = page ? sqliteCheckedExportSignature(page, displayColumns) : undefined;
  const checkedExport = useTableCheckedExport(collectScope, collectSignature);
  const collectedCurrent = checkedExport.value;
  const displayWidths = useMemo(() => new Map(projection.flatMap(column => column.width === undefined || !page ? [] : [[page.result.columns[column.index].key, column.width] as const])), [projection, page]);
  const sqliteHeaderDetails = useMemo(() => ({ showType: showFieldType, onShowTypeChange: setShowFieldType, fields: new Map(page?.columns.map((column, index) =>
    [page.result.columns[index].key, { type: column.declaredType || text.dynamic }])) }), [showFieldType, page]);
  const displayFrozen = useMemo(() => page ? projection.filter(column => column.frozen).map(column => page.result.columns[column.index].key) : [], [projection, page]);
  /** 显示可用状态只核当前来源；渲染阶段不能用尚未提交的事件票据禁用所有控件。 */
  function layoutSourceCurrent(): boolean { return (!layoutDialog || layoutDialog.scope === layoutScope) && layoutScopeRef.current?.key === layoutScope && !!layoutScopeRef.current.current() && !layoutView.pending && !view.busy && !externalBusy; }
  /** 点击和旧回调另核已提交代次，不能把显示可用状态当成事件授权。 */
  function layoutUiCurrent(): boolean { return editRender.current === editRenderTicket && layoutSourceCurrent(); }
  /** 改变显示不会重建编辑快照、读取数据或触发数据库提交。 */
  function changeLayout(preferences: TablePreferences): void { if (!layoutUiCurrent()) return; try { layout.set(preferences); } catch (reason) { setValidation(errorMessage(reason)); } }
  function resizeLayout(key: string, width: number): void { if (!layoutUiCurrent() || document.querySelector('[role="dialog"], [role="alertdialog"]') || !page) return; const index = page.result.columns.findIndex(column => column.key === key); if (index >= 0) changeLayout(changeTablePreference(layout.view.preferences, page.columns[index].name, { width: Math.max(64, Math.min(2000, Math.round(width))) })); }
  function resizeRowHeight(height: number): void {
    if (layoutView.ready && layoutUiCurrent()) changeLayout(setTableRowHeight(layout.view.preferences, height));
  }
  const headerFreeze = {
    current: () => layoutView.ready && layoutUiCurrent(),
    apply(key?: string, mode?: 'append') {
      const column = page?.result.columns.find(column => column.key === key);
      if (key !== undefined && !column) return;
      const base = layout.view.preferences;
      try {
        changeLayout(mode === 'append' && column ? freezeTableColumn(base, column.name, 512) : setTableFrozenThrough(base, column?.name, 512));
      } catch (reason) { setValidation(errorMessage(reason)); }
    },
  };
  const columnChooserBlocked = !page || !active || invalidTarget || !layoutView.ready || layoutView.pending ||
    view.busy || externalBusy || drafts.busy || !!cellInput;
  function applyColumnChooser(update: (current: TablePreferences) => TablePreferences) {
    if (columnChooserBlocked || !layoutUiCurrent() || document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
    try { changeLayout(update(layout.view.preferences)); }
    catch (reason) { setValidation(errorMessage(reason)); }
  }
  const columnVisibility = {
    current: headerFreeze.current,
    canHide: displayColumns.length > 1, hasHidden: layoutView.preferences.columns.some(column => column.hidden),
    apply(key?: string) {
      const column = displayColumns.find(column => column.key === key);
      if (key !== undefined && !column) return;
      try { changeLayout(setTableHeaderColumnVisibility(layout.view.preferences, column?.name)); }
      catch (reason) { setValidation(errorMessage(reason)); }
    },
  };
  /** SQLite 编辑及只读网格共用显示列身份，合成行号和 ROWID 不进入列布局。 */
  function reorderTableColumns(from: string, to: string): void {
    if (!headerFreeze.current()) return;
    const source = displayColumns.find(column => column.key === from), target = displayColumns.find(column => column.key === to);
    if (source && target) changeLayout(moveTableColumn(layout.view.preferences, source.name, target.name));
  }
  /** 关闭只处理列布局副本；记录草稿保持，明确保存后不恢复旧布局。 */
  function closeLayout(): void {
    if (editRender.current !== editRenderTicket || !layoutDialog || layoutDialog.scope !== layoutScope || layoutView.pending) return;
    if (!layoutScopeRef.current?.current()) { setLayoutDialog(undefined); return; }
    if (layout.view.dirty && layout.view.preferences !== layoutDialog.preferences) { if (!window.confirm(layoutText.discard) || !layoutUiCurrent()) return; layout.restore(layoutDialog.preferences, layoutDialog.dirty); }
    setLayoutDialog(undefined);
  }
  /** 只有明确放弃或无草稿时可替换当前页，运行中写操作从不被读取入口打断。 */
  function dropEditor(continuation?: SqliteRecordPageNavigation, preserveRecordNotice = false, preserveDrafts = false): void { detailPageIntentRef.current?.invalidate(); detailPageIntentRef.current = undefined; if (!preserveRecordNotice) setDetailPageNotice(''); if (!continuation || recordPageRef.current !== continuation) { recordPageRef.current?.invalidate(); recordPageRef.current = undefined; if (!preserveRecordNotice) setRecordPageNotice(''); } checkedReadRef.current = undefined; setCheckedReadRows(undefined); cellFilterRef.current = undefined; setCellFilterOwner(undefined); if (filteredSelectRef.current) closeFilteredSelect(filteredSelectRef.current); if (fillRef.current) closeFill(fillRef.current); checkedRef.current = undefined; setCheckedRows(undefined); if (findRef.current) closeFind(findRef.current); if (rangeRef.current) rangeRef.current.valid = false; rangeRef.current = null; rangeCellRef.current = undefined; setRangeOpen(null); setRangeCell(undefined); if (pasteRef.current) { pasteRef.current.valid = false; pasteRef.current = null; setPasteOpen(null); } if (!preserveDrafts) { drafts.clear(); editorRef.current = null; restoredDraftRef.current = false; setRestoredDraftView(false); } inputRef.current = null; previewRef.current = null; if (!preserveDrafts) setEditView(null); setCellInput(null); setPreviewOpen(null); const now = useWorkspace.getState(); if (now.settings.tabs.find(item => item.id === tab.id) === tab && now.dirtyTabs[tab.id]) now.setDirty(tab.id, drafts.protected || drafts.busy || layoutDirtyRef.current); }
  function prepareRead(current?: () => boolean): boolean {
    if (drafts.busy || current?.() === false) return false;
    if (drafts.protected && !window.confirm(workspaceText.confirmDiscard)) return false;
    if (current?.() === false) return false;
    dropEditor(); automaticReads.current.blocked = false; return true;
  }
  /** 操作读取同步目标和占用，旧按钮与隐藏标签不得开始新读取。 */
  function available(): boolean { if (related && !related.current()) return false; const workspace = useWorkspace.getState(); return active && !filteredSelectRef.current && !filteredWriteRef.current && !fillRef.current && !invalidTarget && workspace.settings.tabs.find(item => item.id === tab.id) === tab && workspace.settings.activeTabId === tab.id && workspace.connections.find(item => item.id === tab.connectionId) === profile && (workspace.connectionVersions[tab.connectionId] ?? 0) === version && (!workspace.activeJobs[tab.id] || view.busy) && !document.querySelector('[role="dialog"], [role="alertdialog"]'); }
  /** 原页租约与连接身份决定动作是否过期，普通重绘不撤销同一页的菜单。 */
  function rowDetailsCurrent(binding: QueryRowDetailsBinding | undefined): binding is QueryRowDetailsBinding {
    return !!detailPage && controller.pageCurrent(detailPage) && available() && rowDetails.current(binding);
  }
  /** 只接收虚拟网格传回的当前页位置，行号不沿用到下一页。 */
  function selectDetailRow(index: number | null): void {
    if (!rowDetailsCurrent(detailBinding)) return;
    const current = detailSelectionRef.current;
    if (current?.binding === detailBinding && current.index === index) return;
    const next = index === null ? null : { binding: detailBinding, index };
    detailSelectionRef.current = next;
    setDetailSelection(next);
  }
  /** 侧栏的打开与翻行都只处理已加载值。 */
  function showRowDetail(view?: QueryRowDetailsView, index = detailSelection?.index): void {
    const binding = view?.binding ?? detailSelection?.binding;
    if (index === undefined || !rowDetailsCurrent(binding) || (view ? !rowDetails.valid(view) : detailSelectionRef.current !== detailSelection)) return;
    try { setRowDetail(view ? rowDetails.move(view, index) : rowDetails.open(binding, index)); }
    catch { if (!view || visibleRowDetail === view) setValidation(detailText.invalid); }
  }
  /** 只读详情边界一次续读，普通读取、来源变化或外来模态都会撤销自动打开权。 */
  function moveRowDetailPage(current: QueryRowDetailsView, direction: -1 | 1): void {
    if (detailPageIntentRef.current || !detailPage || !rowDetailsCurrent(current.binding) || !rowDetails.valid(current) || browserViewRef.current.busy || editorRef.current) return;
    if (sqliteRowDetailPageOffset(detailPage, current.index, direction) === undefined) return;
    const query = applied.current, queryKey = JSON.stringify(query), originalTab = tab, originalProfile = profile, originalVersion = version, originalRefresh = refreshVersion;
    let intent!: SqliteRowDetailPageNavigation;
    intent = new SqliteRowDetailPageNavigation(detailPage, current.index, direction, () => {
      const now = useWorkspace.getState();
      return detailPageIntentRef.current === intent && latest.current.active && latest.current.tab === originalTab && latest.current.refreshVersion === originalRefresh
        && now.settings.activeTabId === originalTab.id && now.settings.tabs.find(item => item.id === originalTab.id) === originalTab
        && now.connections.find(item => item.id === originalTab.connectionId) === originalProfile && (now.connectionVersions[originalTab.connectionId] ?? 0) === originalVersion
        && applied.current === query && JSON.stringify(query) === queryKey && (!now.activeJobs[originalTab.id] || browserViewRef.current.busy)
        && !document.querySelector('[role="dialog"], [role="alertdialog"]') && !editorRef.current && !importRef.current && !fullExportRef.current && !filteredSelectRef.current;
    });
    detailPageIntentRef.current = intent;
    if (!intent.current()) { detailPageIntentRef.current = undefined; return; }
    rowDetails.invalidate(); detailSelectionRef.current = null; setDetailSelection(null); setRowDetail(null); setDetailPageNotice('');
    void controller.load(query, intent.offset);
  }
  /** 打开只捕获当前行草稿；父记录读取单独持有原标签租约，不暂存或放弃源修改。 */
  function openReference(mode: 'browse' | 'choose' | 'incoming' | 'relations' = 'browse', cell?: { row: SqliteDraftRow; column: number }): boolean {
    if (!page || page.target.kind !== 'table' || !available() || view.busy || editorRef.current?.busy || editorRef.current?.view.unknown || !controller.pageCurrent(page) || inputRef.current || previewRef.current) return false;
    const editor = editorRef.current, rows = editor?.view.rows, row = cell?.row ?? rows?.find(item => item.id === selectedRow), selection = detailSelectionRef.current;
    // 右键命中格可与当前选中行不同。仅从当前投影接受准确原行和外键列。
    if (cell && (mode !== 'choose' || !editActionCurrent() || !rows?.includes(cell.row) ||
        !page.referenceColumns?.includes(cell.column) || !projection.some(item => item.index === cell.column))) return false;
    const column = cell && page.columns[cell.column]?.name, projectionKey = cell && pasteProjectionRef.current;
    if (cell && !column) return false;
    if (mode === 'choose' && !editor) return false;
    if (editor ? !row || row.deleted : !selection || !rowDetailsCurrent(selection.binding)) { setValidation(referenceText.choose); return false; }
    if ((mode === 'incoming' || mode === 'relations') && editor && row?.index === undefined) { setValidation(incomingText.choose); return false; }
    try {
      const captured = captureSqliteReferenceSource(page, editor ? 0 : selection!.index, editor && row && rows ? { row, rows } : undefined), originalKey = page.schemaKey, generation = editor?.generation;
      const saved = mode === 'incoming' || mode === 'relations' ? captureSqliteReferenceSource(page, editor ? row!.index! : selection!.index) : undefined;
      const owner: ReferenceOwner = { id: uid(), page, column, values: saved?.values ?? captured.values, incoming: mode === 'incoming', navigation: mode === 'relations', valid: true, acquiring: false,
        current: () => {
          if (!owner.valid) return false;
          const now = useWorkspace.getState(), dialogs = document.querySelectorAll('[role="dialog"], [role="alertdialog"]');
          const okay = referenceRef.current === owner && captured.current() && (!saved || saved.current()) && latest.current.active && latest.current.tab === tab && latest.current.refreshVersion === refreshVersion
            && now.settings.activeTabId === tab.id && now.settings.tabs.find(item => item.id === tab.id) === tab && now.connections.find(item => item.id === tab.connectionId) === profile
            && (now.connectionVersions[tab.connectionId] ?? 0) === version && page.schemaKey === originalKey && controller.pageCurrent(page) && (!cell || pasteProjectionRef.current === projectionKey)
            && editorRef.current === editor && (!editor || editor.generation === generation && editor.view.rows === rows && editor.view.valid && !editor.busy && !editor.view.unknown)
            && (!now.activeJobs[tab.id] || owner.acquiring || owner.lease?.owns() === true) && (dialogs.length === 0 || dialogs.length === 1 && dialogs[0].getAttribute('aria-label') === (mode === 'relations' ? relationText.title : mode === 'incoming' ? incomingText.title : mode === 'choose' ? referenceText.choiceTitle : referenceText.title));
          if (!okay) owner.valid = false; return okay;
        },
        activity: delta => { if (delta === 1) { if (owner.lease || !owner.current()) throw Error(referenceText.stale); owner.acquiring = true; try { owner.lease = acquireWorkspaceBusy(tab.id); } finally { owner.acquiring = false; } } else { const lease = owner.lease; owner.lease = undefined; lease?.release(); } },
      };
      if (mode === 'choose') owner.stage = choice => {
        if (!owner.current() || owner.lease || !editor || !row || !editor.canEdit() || editor.generation !== generation || !owner.current()) return false;
        const next = sqliteReferenceDraft(page, row, choice, column);
        if (!owner.current()) return false;
        // 同一save形成一步undo，保留源行其它草稿；成功后按准确owner关闭，不能再依赖被本次save主动撤销的来源。
        editor.save(row.id, next); if (editor.generation === generation) return false;
        if (referenceRef.current === owner) { owner.valid = false; referenceRef.current = undefined; setReferenceOpen(undefined); } return true;
      };
      // 只移交已校验子页的typed关联；新标签有独立生命周期，不继承或改写源页草稿。
      owner.open = output => {
        if (!owner.current() || owner.lease || output.request.connectionId !== tab.connectionId || output.request.incoming !== 'page') return false;
        openSqliteRelatedTable(output, { connectionId: tab.connectionId, profile, version });
        if (referenceRef.current === owner) { owner.valid = false; referenceRef.current = undefined; setReferenceOpen(undefined); } return true;
      };
      referenceRef.current = owner; setReferenceOpen(owner); setValidation(''); return true;
    } catch (reason) { setValidation(errorMessage(reason)); return false; }
  }
  /** 关系图绑定活动物理表原页，独立只读操作不改变现有查询事务、树选择或编辑草稿。 */
  function openDiagram(): void {
    if (!page || page.target.kind !== 'table' || !available() || view.busy || drafts.protected || drafts.busy || editorRef.current?.view.unknown || !controller.pageCurrent(page)) return;
    const originalKey = page.schemaKey;
    const owner: DiagramOwner = { id: uid(), page, valid: true, acquiring: false,
      current: () => {
        if (!owner.valid) return false; const now = useWorkspace.getState(), dialogs = document.querySelectorAll('[role="dialog"], [role="alertdialog"]');
        const okay = diagramRef.current === owner && latest.current.active && latest.current.tab === tab && latest.current.refreshVersion === refreshVersion && now.settings.activeTabId === tab.id && now.settings.tabs.find(item => item.id === tab.id) === tab && now.connections.find(item => item.id === tab.connectionId) === profile && (now.connectionVersions[tab.connectionId] ?? 0) === version && page.schemaKey === originalKey && controller.pageCurrent(page) && !drafts.dirty && !editorRef.current?.busy && !editorRef.current?.view.unknown && (!now.activeJobs[tab.id] || owner.acquiring || owner.lease?.owns() === true) && (dialogs.length === 0 || dialogs.length === 1 && dialogs[0].getAttribute('aria-label') === diagramText.title);
        if (!okay) owner.valid = false; return okay;
      },
      activity: delta => {
        if (delta === 1) { if (owner.lease || !owner.current()) throw Error(diagramText.stale); owner.acquiring = true; try { owner.lease = acquireWorkspaceBusy(tab.id); } finally { owner.acquiring = false; } }
        else { const lease = owner.lease; owner.lease = undefined; lease?.release(); }
      },
    };
    diagramRef.current = owner; setDiagramOpen(owner);
  }
  /** 候选源只取准确原页与已应用条件；与表单草稿分别绑定，不借树选择改换目标。 */
  function openValues(initialColumn?: string): void {
    if (editRender.current !== editRenderTicket || !page || !available() || view.busy || latest.current.refreshVersion !== refreshVersion) return;
    if (initialColumn !== undefined && !page.columns.some(column => column.name === initialColumn)) return;
    const original = applied.current, formKey = JSON.stringify(valuesForm.current), queryKey = JSON.stringify(original), editor = editorRef.current;
    const owner: ValuesOwner = { id: uid(), base: { connectionId: tab.connectionId, database: 'main', table: page.target.table, schemaKey: page.schemaKey, mode: original.mode, filters: structuredClone(original.filters), ...(page.relation ? { relation: structuredClone(page.relation) } : {}) }, columns: page.columns.map(column => column.name), initialColumn, mode, valid: true,
      current: () => {
        if (!owner.valid) return false; if (valuesRef.current !== owner) { owner.valid = false; return false; } const now = useWorkspace.getState(), dialogs = document.querySelectorAll('[role="dialog"], [role="alertdialog"]');
        const okay = latest.current.active && now.settings.activeTabId === tab.id && now.settings.tabs.find(item => item.id === tab.id) === tab && now.connections.find(item => item.id === tab.connectionId) === profile && (now.connectionVersions[tab.connectionId] ?? 0) === version && latest.current.refreshVersion === refreshVersion && applied.current === original && JSON.stringify(original) === queryKey && JSON.stringify(valuesForm.current) === formKey && (editor ? editorRef.current === editor && editor.page === page && editor.view.valid : controller.pageCurrent(page)) && (dialogs.length === 0 || dialogs.length === 1 && dialogs[0].getAttribute('aria-label') === valuesText.title);
        if (!okay) owner.valid = false; return okay;
      },
      apply: filter => {
        // 原读取会改变父级busy渲染；绑定存活owner与当前已提交父渲染，不复用打开时的渲染票据。
        if (!owner.current() || editRender.current === undefined) return false;
        const form = valuesForm.current, next = [...form.filters, { id: uid(), column: filter.column, operator: filter.operator, kind: 'text' as const, value: '', selectedValues: filter.selectedValues }];
        sqliteTableDraft({ connectionId: tab.connectionId, database: 'main', table: page.target.table }, form.limit, form.mode, next, form.sort);
        if (!owner.current()) return false; setFilters(next); setConditions(true); return true;
      },
    }; valuesRef.current = owner; setValuesOpen(owner);
  }
  const columnValueOptions = {
    available: (key: string) => displayColumns.some(column => column.key === key),
    open(key: string) {
      const column = displayColumns.find(item => item.key === key);
      if (column) openValues(column.name);
    },
  };
  /** 概况沿冻结的已应用条件读取，保留当前页和编辑草稿；新目录或表单变化永久撤销旧窗口。 */
  function openStatistics(countOnly = false, initialColumn?: string): void {
    if (editRender.current !== editRenderTicket || statisticsRef.current || !page || !available() || view.busy || latest.current.refreshVersion !== refreshVersion) return;
    const original = applied.current, formKey = JSON.stringify(valuesForm.current), queryKey = JSON.stringify(original), editor = editorRef.current;
    if (countOnly && !controller.pageCurrent(page)) return;
    if (initialColumn !== undefined && !page.columns.some(column => column.name === initialColumn)) return;
    const title = countOnly ? statisticsText.countTitle : statisticsText.title;
    const owner: StatisticsOwner = { id: uid(), base: { connectionId: tab.connectionId, database: 'main', table: page.target.table, schemaKey: page.schemaKey, mode: original.mode, filters: structuredClone(original.filters), ...(page.relation ? { relation: structuredClone(page.relation) } : {}) }, columns: page.columns.map(column => column.name), sampleOrder: structuredClone(original.sort), initialColumn, valid: true,
      current: () => {
        if (!owner.valid) return false; if (statisticsRef.current !== owner) { owner.valid = false; return false; } const now = useWorkspace.getState(), dialogs = document.querySelectorAll('[role="dialog"], [role="alertdialog"]');
        const okay = latest.current.active && now.settings.activeTabId === tab.id && now.settings.tabs.find(item => item.id === tab.id) === tab && now.connections.find(item => item.id === tab.connectionId) === profile && (now.connectionVersions[tab.connectionId] ?? 0) === version && latest.current.refreshVersion === refreshVersion && applied.current === original && JSON.stringify(original) === queryKey && JSON.stringify(valuesForm.current) === formKey && (editor ? editorRef.current === editor && editor.page === page && editor.view.valid : controller.pageCurrent(page)) && (dialogs.length === 0 || dialogs.length === 1 && dialogs[0].getAttribute('aria-label') === title);
        if (!okay) owner.valid = false; return okay;
      },
    };
    if (countOnly) owner.onCount = rows => {
      if (owner.current() && controller.pageCurrent(page)) setCountedPage({ page, query: original, refreshVersion, rows });
    };
    statisticsRef.current = owner; setStatisticsOpen(owner);
  }
  function openColumnStatistics(key: string): void {
    const column = displayColumns.find(item => item.key === key);
    if (column) openStatistics(false, column.name);
  }
  /** 用 Main 签发的本机方案来源读取首屏，成功核对条件、字段和布局后才一起采用。 */
  async function openPresetPage(): Promise<void> {
    if (!presetNeedsOpen || !available() || presetOpening.current?.current() || browserViewRef.current.busy) return;
    const id = tablePresetIdFromTab('sqlite', tab.id);
    if (!id || !tab.table || tab.database !== 'main') { setValidation(presetText.tabMissing); return; }
    const target = { connectionId: tab.connectionId, database: tab.database, table: tab.table } as const;
    let valid = true;
    const owner: { current(): boolean } = { current: () => valid && presetOpening.current === owner && latest.current.tab === tab &&
      latest.current.active && latest.current.refreshVersion === refreshVersion && available() };
    presetOpening.current = owner;
    const stop = useWorkspace.subscribe(() => { if (!owner.current()) valid = false; });
    setOpeningPreset(true); setValidation('');
    try {
      const snapshot = await invoke('sqlite.tablePresets.list', target);
      if (!owner.current()) return;
      if (!snapshot.entries.some(entry => entry.id === id)) throw Error(presetText.tabMissing);
      const { layout: preferences, ...raw } = await invoke('sqlite.tablePresets.read', {
        ...target, id, expectedRevision: snapshot.revision, source: snapshot.source, bindingToken: snapshot.bindingToken,
      });
      if (!owner.current()) return;
      const query = sqliteTablePresetQuerySchema.parse(raw);
      stop();
      await controller.load(query, 0, received => {
        const receivedNames = received.columns.map(column => column.name);
        const checked = validateSqlitePresetProfile({ ...query, layout: preferences }, receivedNames);
        const next = sqlitePresetDraft(query, receivedNames, uid);
        if (checked.layout) layout.applyPreset(checked.layout, receivedNames);
        openedPresetScope.current = filterScope;
        applied.current = query;
        setLimit(query.limit); setMode(query.mode); setFilters(next.filters); setSort(next.sort);
      });
    } catch (reason) { if (owner.current()) setValidation(errorMessage(reason)); }
    finally {
      stop();
      if (presetOpening.current === owner) { presetOpening.current = undefined; setOpeningPreset(false); }
    }
  }
  /** 表单只在明确应用时严格校验并读取，类型或顺序编辑本身不发送请求。 */
  function apply() {
    if (!available()) return;
    try {
      const next = sqliteTableDraft({ connectionId: tab.connectionId, database: tab.database, table: tab.table }, limit, mode, filters, sort);
      const draft = pendingPresetLayout;
      const preferences = layout.view.preferences;
      if (draft) {
        if (!layoutUiCurrent() || !layout.view.ready) throw Error(presetText.changed);
        validateSqlitePresetProfile({ ...next, layout: draft.layout }, names);
        if (layout.view.dirty && !window.confirm(presetText.confirmLayout)) return;
        if (!layoutUiCurrent() || layout.view.preferences !== preferences) throw Error(presetText.changed);
      }
      if (!prepareRead()) return;
      applied.current = next; setFilterPause(undefined); setValidation('');
      // 布局与这一次第一页的真实回包一起验收；失败或取消保留原布局和待用方案。
      if (!draft) { void controller.load(next, 0); return; }
      void controller.load(next, 0, received => {
        if (applied.current !== next || layoutScopeRef.current?.key !== draft.scope ||
            latest.current.refreshVersion !== draft.refreshVersion || layout.view.preferences !== preferences || layout.view.pending)
          throw Error(presetText.changed);
        const receivedNames = received.columns.map(column => column.name);
        validateSqlitePresetProfile({ ...next, layout: draft.layout }, receivedNames);
        layout.applyPreset(draft.layout, receivedNames);
        setPresetLayoutDraft(current => current === draft ? undefined : current);
      });
    }
    catch (reason) { setValidation(errorMessage(reason)); }
  }
  /** 翻页和刷新沿原已应用配置，不把尚未应用的条件带入请求。 */
  function read(offset: number) { if (available() && prepareRead()) { checkedExport.clear(); setValidation(''); void controller.load(applied.current, offset); } }
  /** 分页和列头都绑定准确展示页；模态、导入导出、输入和结构失效时不允许重读。 */
  function browseNavigationCurrent(): boolean {
    if (restoredDraftRef.current || editRender.current !== editRenderTicket || !page || !available() || view.busy || latest.current.refreshVersion !== refreshVersion || inputRef.current || previewRef.current || pasteRef.current || rangeRef.current || importRef.current || fullExportRef.current || exportData || findRef.current?.preview) return false;
    const editor = editorRef.current;
    return editor ? editor === renderedEditor && editor.page === page && editor.view.rows === editRows && editor.canEdit() : !renderedEditor && controller.pageCurrent(page);
  }
  function appliedFilterCurrent(original: SqliteTableQuery): boolean {
    return applied.current === original && !browserViewRef.current.busy && (page ? browseNavigationCurrent() :
      editRender.current === editRenderTicket && latest.current.refreshVersion === refreshVersion && available() &&
      !!browserViewRef.current.error && !editorRef.current);
  }
  /** 批量写入的范围只来自表页已应用的筛选，按实际原行生成一次性计划。 */
  function filteredWriteReady(kind: FilteredWriteOwner['draft']['kind']): boolean {
    return active && !related && page?.target.kind === 'table' && !!editView?.valid && !view.busy && !externalBusy &&
      !drafts.protected && !drafts.busy && !automaticReads.current.blocked && !filteredWriteRef.current &&
      (kind === 'delete' || page.edit?.kind === 'editable' && page.edit.columns.some(column => sqliteFilteredUpdateField(page, column))) &&
      applied.current.filters.some(rule => rule.enabled !== false);
  }
  function openFilteredWrite(kind: FilteredWriteOwner['draft']['kind']): void {
    if (!page || !renderedEditor || !filteredWriteReady(kind) || !browseNavigationCurrent()) return;
    const source = page, query = applied.current, rows = renderedEditor.view.rows;
    let invalid = false;
    const owner: FilteredWriteOwner = {
      id: uid(), page: source, draft: { kind, query: structuredClone(query), schemaKey: source.schemaKey, acquire: () => acquireWorkspaceBusy(tab.id) }, dirty: false,
      current: () => {
        if (filteredWriteRef.current !== owner || !controller.pageCurrent(source) || applied.current !== query ||
            latest.current.refreshVersion !== refreshVersion || editorRef.current !== renderedEditor || editorRef.current?.view.rows !== rows ||
            drafts.protected || drafts.busy) invalid = true;
        return !invalid;
      },
    };
    filteredWriteRef.current = owner; setFilteredWriteOpen(owner); setValidation('');
  }
  function closeFilteredWrite(owner: FilteredWriteOwner, committed: boolean, unknown = false): void {
    if (filteredWriteRef.current !== owner) return;
    filteredWriteRef.current = null; setFilteredWriteOpen(null); syncDraftDirty();
    if (!committed && !unknown) return;
    checkedExport.clear(); dropEditor();
    if (unknown) { automaticReads.current.blocked = true; setValidation(owner.draft.kind === 'update' ? filteredUpdateText.unknown : filteredDeleteText.unknown); }
    else if (latest.current.active) void controller.load(applied.current, 0);
  }
  /** 暂停不带入未应用的筛选、排序及页长；成功回包才切换已应用配置和恢复来源。 */
  function toggleFilterPause(): void {
    const original = applied.current;
    if (!pausedFilters && !original.filters.some(rule => rule.enabled !== false)) return;
    let valid = true;
    const current = () => valid && appliedFilterCurrent(original);
    if (!current()) return;
    const stop = useWorkspace.subscribe(() => { if (!current()) valid = false; });
    try {
      if (!prepareRead(current)) return;
    } finally { stop(); }
    const next = { ...original, filters: pausedFilters ?? [] };
    checkedExport.clear();
    setValidation('');
    void controller.load(next, 0, () => {
      if (applied.current !== original) throw Error(workspaceText.stale);
      applied.current = next;
      setFilterPause(pausedFilters ? undefined : { scope: filterScope, filters: original.filters });
    });
  }
  /** 清除只以当前已应用配置为基础，未应用的排序或页长输入不参与这次读取。 */
  function clearTableFilters(): void {
    const original = applied.current;
    if (!(original.filters.length || pausedFilters) || !prepareRead(() => appliedFilterCurrent(original))) return;
    const next = { ...original, filters: [] };
    applied.current = next; setFilterPause(undefined); checkedExport.clear(); setValidation(''); setFilters([]); setPresetLayoutDraft(undefined);
    void controller.load(next, 0);
  }
  /** 翻页与调整页长沿用已应用条件，确认返回时复核原页和记录草稿。 */
  function navigatePage(offset: number | 'last', nextLimit?: number): void {
    if (!page || !browseNavigationCurrent() || offset !== 'last' && (!Number.isSafeInteger(offset) || offset < 0 || offset > sqliteTableBrowseLimits.offset)) return;
    if (offset === page.offset && nextLimit === undefined) { setValidation(''); setPageJump(String(Math.floor(offset / page.limit) + 1)); return; }
    // 普通切页保留本标签全部草稿；改变页长才建立新查询并要求明确放弃。
    if (nextLimit === undefined && editorRef.current && drafts.pages.length) {
      try { const cached = offset === 'last' ? undefined : drafts.cached(offset, applied.current); if (!cached) drafts.capacity(applied.current); dropEditor(undefined, true, true); setValidation(''); automaticReads.current.blocked = false; if (cached) { if (!controller.restore(cached.page)) throw Error(workspaceText.stale); } else void controller.load(applied.current, offset); }
      catch (reason) { setValidation(errorMessage(reason)); } return;
    }
    const original = applied.current, editor = editorRef.current, rows = editor?.view.rows;
    let valid = true;
    const current = () => valid && browseNavigationCurrent() && applied.current === original && editorRef.current === editor && (!editor || editor.view.rows === rows);
    if (drafts.protected) {
      const stop = useWorkspace.subscribe(() => { if (!current()) valid = false; });
      try { if (!window.confirm(workspaceText.confirmDiscard) || !current()) return; }
      finally { stop(); }
    }
    if (!current()) return;
    dropEditor(); automaticReads.current.blocked = false; setValidation('');
    const next = nextLimit === undefined ? original : { ...original, limit: nextLimit };
    applied.current = next;
    // 未单独修改的页长表单随当前页更新，有独立改动的筛选表单继续保留。
    if (nextLimit !== undefined) setLimit(draft => draft === original.limit ? nextLimit : draft);
    void controller.load(next, offset);
  }
  /** 以当前实际页长计算偏移，未应用的页长草稿不参与。 */
  function jumpToPage(): void {
    if (!page || !browseNavigationCurrent()) return;
    try { navigatePage((parsePageJump(pageJump, Math.floor(sqliteTableBrowseLimits.offset / page.limit) + 1) - 1) * page.limit); }
    catch (reason) { setValidation(errorMessage(reason)); }
  }
  /** 底栏页长独立提交，同一页长只规范输入，不重读或丢弃草稿。 */
  function changePageSize(): void {
    if (!page || !browseNavigationCurrent()) return;
    try {
      const size = parseTablePageSize(pageSizeInput);
      if (size === page.limit) { setPageSizeInput(String(size)); setValidation(''); return; }
      navigatePage(0, size);
    } catch (reason) { setValidation(errorMessage(reason)); }
  }
  /** 只替换已应用查询的排序；确认返回后再核原页、原草稿和同步墓碑，不能丢弃后继来源。 */
  function sortFromHeader(raw: unknown): void {
    if (!browseNavigationCurrent() || !page) return;
    const original = applied.current, editor = editorRef.current, rows = editor?.view.rows;
    let valid = true;
    const current = () => valid && browseNavigationCurrent() && applied.current === original && editorRef.current === editor && (!editor || editor.view.rows === rows);
    let stop = () => {};
    try {
      const nextSort = sqliteHeaderSortFromGrid(raw, page);
      if (JSON.stringify(nextSort) === JSON.stringify(original.sort)) return;
      const next: SqliteTableQuery = { ...original, sort: nextSort };
      // 系统确认期间也观察来源ABA；回到同名标签不能复活旧排序回调。
      stop = useWorkspace.subscribe(() => { if (!current()) valid = false; });
      if (!current() || drafts.protected && !window.confirm(workspaceText.confirmDiscard) || !current()) return;
      stop(); stop = () => {};
      dropEditor(); applied.current = next; setSort(nextSort.map(rule => ({ id: uid(), ...rule }))); setValidation('');
      void controller.load(next, 0);
    } catch (reason) { if (current()) setValidation(errorMessage(reason)); }
    finally { stop(); }
  }
  /** 导出只冻结当前页原值；不读取全表，不生成 MySQL INSERT SQL。 */
  function exportPage() { if (!page || !available() || !controller.pageCurrent(page)) return; try { setExportData({ result: resultExportData(structuredClone(page.result)), scope: 'table' }); } catch (reason) { setValidation(errorMessage(reason)); } }
  function exportGridRange(result: GridRangeExportData) {
    if (!page || exportData || view.busy || externalBusy || !available() ||
        !(renderedEditor ? editActionCurrent(false) : controller.pageCurrent(page))) return;
    setExportData({ result, scope: 'rectangle' });
  }
  /** 已载入的只读页或原编辑快照都可生成查询；未提交数据值不进入编译。 */
  function filteredSelectReady(): boolean {
    if (!page || view.busy || !available() || inputRef.current || previewRef.current || pasteRef.current || rangeRef.current || importRef.current || fullExportRef.current || exportData || findRef.current?.preview) return false;
    const editor = editorRef.current;
    return editor ? editor === renderedEditor && editor.page === page && editor.view.rows === editRows && editor.canEdit() : !renderedEditor && controller.pageCurrent(page);
  }
  /** 仅冻结已应用条件；同一编译意图不读取页样本、筛选表单草稿或其它树选择。 */
  function openFilteredSelect(): void {
    if (editRender.current !== editRenderTicket || !filteredSelectReady() || filteredSelectRef.current || !page) return;
    try {
      const query = applied.current, editor = editorRef.current;
      let owner: FilteredSelectOwner;
      const intent = new SqliteFilteredSelectIntent(page, query, () => !!owner && filteredSelectCurrent(owner));
      owner = { id: uid(), intent, page, query, editor, ...(editor ? { rows: editor.view.rows } : {}), attached: false };
      if (!filteredSelectReady() || applied.current !== query || editorRef.current !== editor) { intent.invalidate(); return; }
      if (findRef.current) closeFind(findRef.current);
      filteredSelectRef.current = owner; setFilteredSelectOpen(owner);
    } catch (reason) { setValidation(errorMessage(reason)); }
  }
  /** 唯一本票据模态与原目标双核；切换目标或占用后旧意图永久失效，不借同名页复活。 */
  function filteredSelectCurrent(owner: FilteredSelectOwner): boolean {
    if (filteredSelectRef.current !== owner) return false;
    try {
      const workspace = useWorkspace.getState(), dialogs = [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')];
      const markers = dialogs.length === 1 ? dialogs[0].querySelectorAll('[data-sqlite-filtered-select-owner]') : [];
      const own = dialogs.length === 0 ? !owner.attached : dialogs.length === 1 && markers.length === 1 && markers[0].getAttribute('data-sqlite-filtered-select-owner') === owner.id;
      if (!own || !latest.current.active || latest.current.tab !== tab || workspace.settings.activeTabId !== tab.id || workspace.settings.tabs.find(item => item.id === tab.id) !== tab || workspace.connections.find(item => item.id === tab.connectionId) !== profile || (workspace.connectionVersions[tab.connectionId] ?? 0) !== version || latest.current.refreshVersion !== refreshVersion || workspace.activeJobs[tab.id] || applied.current !== owner.query || editorRef.current !== owner.editor || inputRef.current || previewRef.current || pasteRef.current || rangeRef.current || fillRef.current || importRef.current || fullExportRef.current || exportData || findRef.current?.preview) return false;
      if (owner.editor ? owner.editor.page !== owner.page || owner.editor.view.rows !== owner.rows || !owner.editor.canEdit() : !controller.pageCurrent(owner.page)) return false;
      if (dialogs.length) owner.attached = true;
      return true;
    } catch { return false; }
  }
  /** 只消费本意图最新预览；成功后直接开独立草稿，不执行SQL、不接管父页事务或草稿。 */
  function openFilteredSelectQuery(owner: FilteredSelectOwner, plan: SqliteFilteredSelectPlan): boolean {
    if (!owner.intent.current() || !owner.attached || !filteredSelectCurrent(owner)) return false;
    if (useWorkspace.getState().settings.tabs.length >= 100) throw Error(filteredSelectText.tabs);
    if (!owner.intent.consume(plan)) return false;
    const target = owner.intent.target;
    // SQLite名称可长于通用标签标题；只缩短显示名，不改SQL中的完整准确标识符。
    let shortName = target.table.slice(0, 180); if (/[\uD800-\uDBFF]$/.test(shortName)) shortName = shortName.slice(0, -1);
    if (shortName.length !== target.table.length) shortName += '…';
    closeFilteredSelect(owner);
    useWorkspace.getState().openTab({ kind: 'query', connectionId: target.connectionId, database: target.database, databaseContext: { state: 'known', database: target.database }, title: filteredSelectText.queryTitle(shortName), sql: plan.sql });
    return true;
  }
  /** 失效或取消仅撤销本模态；不清父数据修改、选择或后继输入，也不释放任何数据库任务。 */
  function closeFilteredSelect(owner: FilteredSelectOwner): void {
    if (filteredSelectRef.current !== owner) return;
    filteredSelectRef.current = null; owner.intent.invalidate(); setFilteredSelectOpen(null);
  }
  /** 全量导出只捕获准确当前页的元数据与已应用条件，不取尚未应用的表单草稿。 */
  function openAllExport() {
    if (!page || !available() || !controller.pageCurrent(page) || fullExportRef.current) return;
    try {
      const query = applied.current; let owner!: FullExportOwner;
      const intent = new SqliteTableExportIntent(page, query, [page, query, tab, profile, version, active], () => {
        const now = useWorkspace.getState();
        return latest.current.active && latest.current.tab === tab && now.settings.activeTabId === tab.id && now.settings.tabs.find(item => item.id === tab.id) === tab && now.connections.find(item => item.id === tab.connectionId) === profile && (now.connectionVersions[tab.connectionId] ?? 0) === version && applied.current === query && controller.pageCurrent(page) && (!now.activeJobs[tab.id] || owner.acquiring || owner.lease?.owns() === true);
      });
      owner = { intent, acquiring: false }; if (!intent.current()) throw Error(exportText.stale);
      fullExportRef.current = owner; setFullExport(owner); setValidation('');
    } catch (reason) { setValidation(errorMessage(reason)); }
  }
  /** chooser及流式请求分别取得准确作业租约；自身同步占用不使来源自失效，旧收尾不清他人作业。 */
  function fullExportActivity(owner: FullExportOwner, delta: 1 | -1) {
    if (delta === 1) {
      if (fullExportRef.current !== owner || owner.lease || !owner.intent.current()) throw Error(exportText.stale);
      owner.acquiring = true;
      try { owner.lease = acquireWorkspaceBusy(tab.id); } finally { owner.acquiring = false; }
    } else { const lease = owner.lease; owner.lease = undefined; lease?.release(); }
  }
  /** 对话框已等待原操作及取消确认收尾，关闭只撤销本次意图，不提前释放运行中的资源。 */
  function closeAllExport(owner: FullExportOwner) { owner.intent.invalidate(); if (fullExportRef.current === owner) { fullExportRef.current = null; setFullExport(null); } }
  /** 导入只绑定准确原表页；表格草稿、输入框和未知提交必须先沿原流程处理。 */
  function openImport(databaseFamily?: ImportOwner['databaseFamily']): void {
    const now = useWorkspace.getState(), editor = editorRef.current;
    if (!page || page.target.kind !== 'table' || !available() || !controller.pageCurrent(page) || importRef.current || fullExportRef.current || exportData || view.busy || now.activeJobs[tab.id]) return;
    if (drafts.protected || drafts.busy || drafts.unknown || inputRef.current || previewRef.current || now.dirtyTabs[tab.id]) { setValidation(importText.busyDraft); return; }
    try {
      const query = applied.current; let owner!: ImportOwner;
      const source = new SqliteTableImportSource(page, profile?.dialect === 'sqlite' && profile.sqlite.readOnly, [page, query, tab, profile, version, active], () => {
        const current = useWorkspace.getState();
        return latest.current.active && latest.current.tab === tab && current.settings.activeTabId === tab.id && current.settings.tabs.find(item => item.id === tab.id) === tab && current.connections.find(item => item.id === tab.connectionId) === profile && (current.connectionVersions[tab.connectionId] ?? 0) === version && applied.current === query && controller.pageCurrent(page) && !drafts.dirty && !editorRef.current?.busy && !editorRef.current?.view.unknown && !inputRef.current && !previewRef.current && (!current.dirtyTabs[tab.id] || owner.dirty) && (!current.activeJobs[tab.id] || owner.acquiring || owner.lease?.owns() === true);
      });
      owner = { source, page, databaseFamily, acquiring: false, dirty: false, refreshed: false }; if (!source.current()) throw Error(importText.stale);
      importRef.current = owner; setTableImport(owner); setValidation('');
    } catch (reason) { setValidation(errorMessage(reason)); }
  }
  /** 自有dirty与busy在同步store通知前登记；旧收尾不能清除后继草稿或他人的租约。 */
  function importDirty(owner: ImportOwner, dirty: boolean): void {
    if (importRef.current !== owner) return; owner.dirty = dirty;
    const now = useWorkspace.getState(); if (now.settings.tabs.find(item => item.id === tab.id) === tab && !drafts.dirty && !!now.dirtyTabs[tab.id] !== dirty) now.setDirty(tab.id, dirty || layoutDirtyRef.current);
  }
  function importActivity(owner: ImportOwner, delta: 1 | -1): void {
    if (delta === 1) { if (importRef.current !== owner || owner.lease || !owner.source.current()) throw Error(importText.stale); owner.acquiring = true; try { owner.lease = acquireWorkspaceBusy(tab.id); } finally { owner.acquiring = false; } }
    else { const lease = owner.lease; owner.lease = undefined; lease?.release(); }
  }
  /** 只按确认COMMIT刷新原表一次，刷新失败不改写导入成功事实。 */
  function imported(owner: ImportOwner, output: SqliteTableImportOutcome, changed: boolean): void {
    if (output.outcome !== 'committed' || !output.fact.commitAcknowledged) return;
    const current = importRef.current === owner && !changed && owner.source.current(); useWorkspace.getState().notify(current ? sqliteImportCommittedMessage(output.fact) : importText.committedStale, !current);
    if (current && !owner.refreshed) { owner.refreshed = true; checkedExport.clear(); importDirty(owner, false); dropEditor(); void controller.load(applied.current, 0); }
  }
  function closeImport(owner: ImportOwner): void { owner.source.invalidate(); if (importRef.current !== owner) return; importDirty(owner, false); importRef.current = null; setTableImport(null); }
  /** 选择与右键都绑定准确原页、可见字段和原行对象。 */
  function captureFilterSource(index: number, column: number, row: unknown): SqliteCellFilterSource {
    if (!page || !projection.some(item => item.index === column)) throw Error(cellFilterText.unavailable);
    const editor = renderedEditor, rows = editRows, order = layout.view.preferences;
    return captureSqliteCellFilter(page, index, column, () => {
      const now = useWorkspace.getState();
      return latest.current.active && latest.current.refreshVersion === refreshVersion && now.settings.activeTabId === tab.id &&
        now.settings.tabs.find(item => item.id === tab.id) === tab && now.connections.find(item => item.id === tab.connectionId) === profile &&
        (now.connectionVersions[tab.connectionId] ?? 0) === version && !now.activeJobs[tab.id] &&
        !document.querySelector('[role="dialog"], [role="alertdialog"]') && layout.view.preferences === order &&
        editorRef.current === editor && (editor ? editor.page === page && editor.view.rows === rows && editor.canEdit() :
          page.result.rows[index] === row && controller.pageCurrent(page));
    }, editor ? { rows, row: row as SqliteDraftRow } : undefined);
  }
  /** 工具栏缓存活动格，菜单捕获独立原格而不覆盖工具栏选择。 */
  function selectFilterSource(index: number | undefined, column: number, row: unknown): void {
    if (editRender.current !== undefined && editRender.current !== editRenderTicket || !page || !available() || view.busy || externalBusy || latest.current.refreshVersion !== refreshVersion) return;
    const previous = cellFilterRef.current;
    if (previous?.page === page && previous.row === row && previous.column === column && previous.source.current()) return;
    cellFilterRef.current = undefined; setCellFilterOwner(undefined); setCellFilterReason('');
    if (index === undefined || column < 0) return;
    try {
      const source = captureFilterSource(index, column, row);
      const owner = { id: uid(), page, row, column, source }; cellFilterRef.current = owner; setCellFilterOwner(owner);
    } catch (reason) { setCellFilterReason(errorMessage(reason)); }
  }
  /** 只读网格提供准确原行与列对象，不从选中行号或名称推测列。 */
  function selectReadFilterCell(cell: QueryResultCopyCell | undefined): void {
    if (cell && page?.result.rows[cell.index] === cell.row && cell.column) selectFilterSource(cell.index, page.result.columns.indexOf(cell.column), cell.row);
    else selectFilterSource(undefined, -1, undefined);
  }
  /** 可编辑网格允许读取未修改的生成字段，粘贴起点仍沿原可写限制。 */
  function selectEditFilterCell(anchor: SqlitePasteAnchor | undefined): void {
    selectFilterSource(anchor?.row.index, anchor?.column ?? -1, anchor?.row);
  }
  /** 从原格生成一条可审阅的typed草稿，整组校验成功后一次发布，不读取或写入数据库。 */
  function appendCellFilter(operation: TableCellFilterMode, supplied?: SqliteCellFilterSource): void {
    const owner = cellFilterRef.current, source = supplied ?? owner?.source;
    if (editRender.current !== editRenderTicket || !source || !source.current() || !available() || view.busy || externalBusy ||
        (!supplied && (!owner || owner !== cellFilterOwner || owner.page !== page))) return;
    try {
      const next = [...filters, source.draft(operation, uid())];
      sqliteTableDraft({ connectionId: tab.connectionId, database: tab.database, table: tab.table }, limit, mode, next, sort);
      if ((!supplied && cellFilterRef.current !== owner) || !source.current()) return;
      setFilters(next); setConditions(true); setValidation('');
      cellFilterRef.current = undefined; setCellFilterOwner(undefined);
      useWorkspace.getState().notify(cellFilterText.added);
    } catch (reason) { setValidation(errorMessage(reason)); }
  }
  const appendMenuFilter = useRef(appendCellFilter); appendMenuFilter.current = appendCellFilter;
  function rowIdAction() {
    if (!page?.rowIds) return;
    const label = showRowId ? text.hideRowId : text.showRowId;
    return { label, run: () => {
      if (available() && !view.busy && !externalBusy && controller.pageCurrent(page))
        setShowRowId(current => current === showRowId ? !current : current);
    } };
  }
  function menuFilters(index: number | undefined, column: number, row: unknown) {
    if (index === undefined || !available() || view.busy || externalBusy) return;
    const rowId = rowIdAction();
    try {
      const source = captureFilterSource(index, column, row);
      return { actions: [
        ...(rowId ? [rowId] : []),
        { label: cellFilterText.equal, run: () => appendMenuFilter.current(false, source) },
        { label: cellFilterText.exclude, run: () => appendMenuFilter.current(true, source) },
        ...(source.value.kind === 'text' && source.value.value ?
          tableCellTextActions.map(([mode, label]) => ({ label, run: () => appendMenuFilter.current(mode, source) })) : []),
        ...(source.value.kind === 'integer' || source.value.kind === 'real' ?
          tableCellBoundActions.map(([mode, label]) => ({ label, run: () => appendMenuFilter.current(mode, source) })) : []),
      ] };
    } catch { return rowId ? { actions: [rowId] } : undefined; }
  }
  /** 接纳只读网格准确的页、原行及可见列范围；旧网格不能覆盖后来勾选。 */
  function selectReadCheckedRows(selection: ResultGridSelection): boolean {
    if (editRender.current !== editRenderTicket || !page || !available() || editorRef.current || !controller.pageCurrent(page) || selection.scope !== page || selection.rows !== page.result.rows || selection.columns !== displayColumns) return false;
    const owner = { id: uid(), selection };
    checkedReadRef.current = owner;
    setCheckedReadRows(owner);
    return true;
  }
  // 只给同一页、同一组原行重新绑定当前可见列，换页或异步失效仍由原入口清除勾选。
  useLayoutEffect(() => {
    const previous = checkedReadRef.current?.selection;
    if (page && previous?.scope === page && previous.rows === page.result.rows && previous.columns !== displayColumns)
      selectReadCheckedRows({ ...previous, columns: displayColumns });
  }, [page, displayColumns, layoutDialog, active]);

  /** 旧工具栏动作须同时持有活动列、当前页及精确勾选。 */
  function checkedFilterSource() {
    const cell = cellFilterOwner, edit = checkedRows, read = checkedReadRows;
    const current = () => editRender.current === editRenderTicket && !!cell && cellFilterRef.current === cell && cell.page === page && cell.source.current() && available() && !view.busy && !externalBusy && projection.some(column => column.index === cell.column)
      && (renderedEditor ? !!edit && checkedRowsCurrent(edit) : !!read && checkedReadRef.current === read && read.selection.scope === page && read.selection.rows === page?.result.rows && read.selection.columns === displayColumns && !!read.selection.indices.size);
    if (!page || !cell || !current()) return;
    const rows = renderedEditor ? edit!.capture.selected : undefined;
    const indices = rows ? rows.map(row => row.index ?? -1) : [...read!.selection.indices];
    return { column: cell.column, indices, rows, current };
  }
  function appendCheckedFilter(exclude: boolean): void {
    const source = checkedFilterSource();
    if (source) appendValueFilter(source.column, source.indices, exclude, source.current, source.rows);
  }
  /** 活动格只确定列，SQLite 按两个勾选原值的真实存储类型生成区间。 */
  function stageCheckedBounds(outside: boolean): void {
    const source = checkedFilterSource();
    if (!source || !page || source.indices.length !== 2) return;
    const { column, indices, rows, current } = source;
    const stage = captureBounds(
      indices.map((index, i) => ({ index, row: rows ? rows[i] : page.result.rows[index] })),
      column, current);
    if (stage) stage(outside);
    else if (current()) setValidation(selectedFilterText.checkedBoundsUnavailable);
  }
  /** 统一追加类型集合条件。选区和勾选只提供原页索引，实际读取仍需应用。 */
  function appendValueFilter(column: number, indices: readonly number[], exclude: boolean,
    current: () => boolean, rows?: readonly SqliteDraftRow[]): void {
    if (!page) return;
    appendFilterDraft(() => sqliteCheckedFilterDraft(page, column, indices, exclude, uid(), rows), current);
  }
  /** 快捷筛选共享条件预算及一次性草稿更新。 */
  function appendFilterDraft(draft: () => SqliteFilterDraft, current: () => boolean): void {
    if (!current()) return;
    try {
      const next = [...filters, draft()];
      sqliteTableDraft({ connectionId: tab.connectionId, database: tab.database, table: tab.table }, limit, mode, next, sort);
      if (!current()) return;
      setFilters(next);
      setConditions(true);
      setValidation('');
      cellFilterRef.current = undefined;
      setCellFilterOwner(undefined);
      useWorkspace.getState().notify(cellFilterText.added);
    } catch (reason) { setValidation(errorMessage(reason)); }
  }
  /** 空条件只加入当前表单，已有条件即使还未填写完整也保持。 */
  function stageColumnFilter(key: string): void {
    const column = displayColumns.find(item => item.key === key);
    if (!column || !browseNavigationCurrent() || filters.length >= sqliteTableBrowseLimits.filters) return;
    const id = uid();
    setFilters(values => values.length >= sqliteTableBrowseLimits.filters ? values :
      [...values, { id, column: column.name, operator: 'eq', kind: 'text', value: '' }]);
    setConditions(true);
    setFilterFocusId(id);
  }
  function rangeFilterCurrent(column: number, gridCurrent: () => boolean): boolean {
    return editRender.current === editRenderTicket && !!page && available() && !view.busy && !externalBusy &&
      projection.some(item => item.index === column) && gridCurrent();
  }
  function appendReadRangeFilter(range: GridRangeTarget<DataRow>, exclude: boolean, gridCurrent: () => boolean): void {
    if (!page || editorRef.current || range.rows.some((row, index) => page.result.rows[range.startRow + index] !== row)) return;
    const column = page.result.columns.findIndex(item => item.key === range.keys[0]);
    appendValueFilter(column, range.rows.map((_, index) => range.startRow + index), exclude,
      () => !editorRef.current && controller.pageCurrent(page) && rangeFilterCurrent(column, gridCurrent));
  }
  function appendEditRangeFilter(range: GridRangeTarget<SqliteDraftRow>, exclude: boolean, gridCurrent: () => boolean): void {
    const editor = renderedEditor;
    if (!editor || range.rows.some((row, index) => editor.view.rows[range.startRow + index] !== row)) return;
    const column = Number(range.keys[0].slice(1));
    appendValueFilter(column, range.rows.map(row => row.index ?? -1), exclude,
      () => editorRef.current === editor && editor.canEdit() && rangeFilterCurrent(column, gridCurrent), range.rows);
  }
  /** SQLite 的原存储类型来自捕获的页元数据，选区和勾选均沿用单格编辑守卫。 */
  function captureBounds(endpoints: readonly { index: number; row: DataRow | SqliteDraftRow }[], column: number, gridCurrent: () => boolean) {
    const editor = renderedEditor;
    const current = () => rangeFilterCurrent(column, gridCurrent) && editorRef.current === editor;
    if (!current()) return;
    try {
      const [first, last] = endpoints.map(({ index, row }) => captureFilterSource(index, column, row));
      return captureTableRangeBounds(() => sqliteTableRangeFilterDraft(first, last, ''), current,
        (draft, outside) => appendFilterDraft(() => ({
          ...draft, id: uid(), operator: outside ? 'notBetween' : 'between',
        }), current));
    } catch { /* 脏格或缺少原始存储类型时不显示区间入口。 */ }
  }
  function captureRangeBounds(range: GridRangeTarget<DataRow | SqliteDraftRow>, column: number, gridCurrent: () => boolean) {
    return captureBounds(range.rows.map((row, i) => ({
      index: renderedEditor ? (row as SqliteDraftRow).index ?? -1 : range.startRow + i, row,
    })), column, gridCurrent);
  }
  /** 方案只属于准确活动表页，不依赖左树选择，也不要求重新建立数据库会话。 */
  function presetCurrent(): boolean {
    if (!page || !available() || view.busy || externalBusy || latest.current.refreshVersion !== refreshVersion) return false;
    const editor = editorRef.current;
    return editor ? editor === renderedEditor && editor.page === page && editor.canEdit() : controller.pageCurrent(page);
  }
  /** 保存只捕获当前条件表单，不读取行数据，不改变applied或未提交修改。 */
  function presetConfiguration(): SqliteTablePresetQuery {
    if (!presetCurrent()) throw Error(presetText.changed);
    return sqliteTableDraft({ connectionId: tab.connectionId, database: tab.database, table: tab.table }, limit, mode, filters, sort);
  }
  /** 载入先完整核字段，再一次填写本地表单；原页、applied、编辑器及数据草稿保持。 */
  function loadPreset(profile: SqliteTablePresetProfile): boolean {
    if (editRender.current !== editRenderTicket || !presetCurrent()) return false;
    const { layout: preferences, ...query } = validateSqlitePresetProfile(profile, names);
    const next = sqlitePresetDraft(query, names, uid);
    if (!presetCurrent()) return false;
    setPresetLayoutDraft(preferences ? { scope: layoutScope, refreshVersion, layout: preferences } : undefined);
    setLimit(next.query.limit); setMode(next.query.mode); setFilters(next.filters); setSort(next.sort); setValidation(''); setConditions(true); return true;
  }
  /** 清空只修改对应的表单部分。还原必须仍属于当前成功显示的页面。 */
  function changeConditionDraft(action: 'filters' | 'sort' | 'restore'): void {
    if (editRender.current !== editRenderTicket || !conditions || !available() || view.busy || externalBusy || latest.current.refreshVersion !== refreshVersion) return;
    try {
      if (action === 'restore') {
        if (draftChanged && page && controller.pageCurrent(page)) loadPreset(editableQuery);
        return;
      }
      if (action === 'filters') setFilters([]);
      else setSort([]);
      setValidation('');
    } catch (reason) { setValidation(errorMessage(reason)); }
  }
  /** 顺序即服务端 ORDER BY 优先级；只移动草稿，应用时才发送。 */
  function moveSort(index: number, offset: -1 | 1) { setSort(values => { const next = [...values], to = index + offset; if (to < 0 || to >= next.length) return values; [next[index], next[to]] = [next[to], next[index]]; return next; }); }
  const readFindReady = !!page?.storageTypes && page.edit?.kind !== 'editable' && !editView &&
    controller.pageCurrent(page) && !!displayColumns.length && !externalBusy;
  useUiCommandScope('tab:' + tab.id, { 'sql-goto-line': { enabled: active && !!page?.result.rows.length && !view.busy && !externalBusy && !cellInput, run: () => { if (latest.current.active && useWorkspace.getState().settings.activeTabId === tab.id) openFocusedGridRowJump(); } }, find: { enabled: active && (!!editView || readFindReady) && !view.busy && !externalBusy && !findPreview, run: () => openFind('find') }, replace: { enabled: active && !!editView && !view.busy && !externalBusy && !findPreview, run: () => openFind('replace') }, stop: { enabled: active && view.busy, run: () => { void controller.stop(); } }, export: { enabled: active && !!page && !view.busy && !externalBusy, run: exportPage }, import: { enabled: active && page?.target.kind === 'table' && !invalidTarget && !view.busy && !externalBusy && !fullExport && !exportData && !tableImport && !drafts.dirty && !drafts.busy && !editView?.unknown && !cellInput && !previewOpen, run: openImport } }, { active, contextKey: JSON.stringify([tab.id, version, page?.offset, page?.limit, page?.schemaKey, view.busy, externalBusy, !!tableImport, !!fullExport, !!exportData, !!editView?.dirty, !!editView?.unknown, !!cellInput, !!previewOpen, findOpen?.id, findPreview]) });
  const renderedEditor = editorRef.current?.page === editView?.page ? editorRef.current : null, editRows = editView?.rows ?? [];
  /** SQLite 布局按列名存储；读写网格各自使用当前显示预览。 */
  function columnFitSource(): GridColumnFitSource | undefined {
    if (!page || !layoutUiCurrent()) return;
    const editing = editView?.page === page;
    if (editing && renderedEditor?.view.rows !== editRows) return;
    const columns = page.result.columns.map(column => ({ ...column, key: column.name }));
    const indices = new Map(columns.map((column, index) => [column.key, index]));
    return { columns, rowCount: editing ? editRows.length : page.result.rows.length, cell: (row, key) => {
      const index = indices.get(key)!;
      if (!editing) return cellPreview(ownCell(page.result.rows[row], page.result.columns[index].key));
      const value = editRows[row].values[index];
      if (!value) return editText.omitted;
      return value.kind === 'null' ? 'NULL' : value.kind.toUpperCase() + ' · ' + value.value.slice(0, 240);
    } };
  }
  /** 每个编辑入口绑定准确渲染、编辑器、页和草稿数组；同名 row id 不提供跨页授权。 */
  function editActionCurrent(writable = true): boolean {
    return editRender.current === editRenderTicket && !!renderedEditor && editorRef.current === renderedEditor && renderedEditor.page === page && renderedEditor.view.rows === editRows && latest.current.active && useWorkspace.getState().settings.activeTabId === tab.id && (!writable || renderedEditor.canEdit());
  }
  /** 选格只认可本次 rows 中的原对象，旧 grid 事件不能选中新页同 id 记录。 */
  function selectEditRow(row: SqliteDraftRow): void { if (editActionCurrent(false) && editRows.includes(row)) setSelectedRow(row.id); }
  function openInput(editor: SqliteTableEditor, row: SqliteDraftRow, column?: number): void {
    const ticket: EditInputTicket = { id: uid(), editor, page: editor.page, rows: editor.view.rows, row, column };
    inputRef.current = ticket; editor.inputOpen(true); setCellInput(ticket);
  }
  /** 单元格与整行输入仅写入原草稿，对话框未保存文本也登记 dirty 防关闭丢失。 */
  function editRow(row: SqliteDraftRow, column?: number): void { if (!editActionCurrent() || !available() || !editRows.includes(row) || row.deleted || inputRef.current || previewRef.current) return; openInput(renderedEditor!, row, column); }
  function inputCurrent(ticket: EditInputTicket): boolean {
    const original = inputRef.current === ticket && editorRef.current === ticket.editor && ticket.editor.page === ticket.page && ticket.editor.view.rows === ticket.rows && ticket.editor.canEdit();
    if (!ticket.duplicate) return original && ticket.rows.includes(ticket.row);
    if (!ticket.duplicate.valid) return false;
    try {
      const dialogs = [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')];
      if (original && sqliteDuplicateSourceCurrent(ticket.duplicate.source, ticket.page, ticket.rows) && ticket.row === ticket.duplicate.source.row && latest.current.active && useWorkspace.getState().settings.activeTabId === tab.id && !useWorkspace.getState().activeJobs[tab.id] && (dialogs.length === 0 || dialogs.length === 1 && !!dialogs[0].querySelector('[data-sqlite-duplicate-input="' + ticket.id + '"]'))) return true;
    } catch { /* 无法核实原复制来源或唯一窗口时不授予新增资格。 */ }
    ticket.duplicate.valid = false; return false;
  }
  /** 复制只暂存一条新增；appendRows按原整批预算复核，失败不产生半条或消耗撤销步骤。 */
  function saveInput(ticket: EditInputTicket, values: (SqliteOriginalValue | undefined)[]): boolean {
    if (!inputCurrent(ticket)) return false;
    if (ticket.duplicate) {
      const dialogs = [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')];
      if (dialogs.length !== 1 || !dialogs[0].querySelector('[data-sqlite-duplicate-input="' + ticket.id + '"]')) return false;
      const ids = ticket.editor.appendRows([values]); if (ids[0]) setSelectedRow(ids[0]);
    } else ticket.editor.save(ticket.row.id, values);
    if (inputRef.current !== ticket || editorRef.current !== ticket.editor) return false;
    if (ticket.duplicate) ticket.duplicate.valid = false;
    inputRef.current = null; ticket.editor.inputOpen(false); setCellInput(null); return true;
  }
  /** 关闭只消费准确输入票据；旧 Modal 的关闭不能清除后继窗口或新编辑器 dirty。 */
  function closeInput(ticket: EditInputTicket): void {
    if (inputRef.current !== ticket) return;
    if (ticket.duplicate) { ticket.duplicate.valid = false; inputRef.current = null; if (editorRef.current === ticket.editor) ticket.editor.inputOpen(false); setCellInput(null); return; }
    if (editorRef.current !== ticket.editor || ticket.editor.page !== ticket.page || ticket.editor.view.rows !== ticket.rows) return;
    inputRef.current = null; ticket.editor.inputOpen(false); setCellInput(null);
  }
  /** 只在原快照的已有行中导航，本地新增或待删除行不会成为目标。 */
  function adjacentRecord(ticket: EditInputTicket, direction: -1 | 1): SqliteDraftRow | undefined {
    if (ticket.column !== undefined || ticket.duplicate) return;
    return sqliteAdjacentRecord(ticket.rows, ticket.row, direction);
  }
  /** 切换前核对唯一表单及原票据，暂存后用新票据交接给下一条。 */
  function moveRecordInput(ticket: EditInputTicket, destination: -1 | 1 | { index: number }, values?: (SqliteOriginalValue | undefined)[]): boolean {
    const dialogs = document.querySelectorAll('[role="dialog"], [role="alertdialog"]');
    if (!inputCurrent(ticket) || dialogs.length !== 1 || !dialogs[0].querySelector('[data-sqlite-record-input="' + ticket.id + '"]')) return false;
    const next = typeof destination === 'number' ? adjacentRecord(ticket, destination)
      : Number.isSafeInteger(destination.index) ? ticket.rows[destination.index] : undefined;
    if (!next && typeof destination === 'number') return moveRecordPage(ticket, destination, values);
    if (!next || next === ticket.row || next.index === undefined || next.deleted) return false;
    if (values) ticket.editor.save(ticket.row.id, values);
    if (inputRef.current !== ticket || editorRef.current !== ticket.editor || !ticket.editor.canEdit() || !ticket.editor.view.rows.includes(next)) return false;
    setSelectedRow(next.id);
    openInput(ticket.editor, next);
    return true;
  }
  /** 表单先明确暂存到原页，再保留全部Editor跨页；只有未缓存目标才读取一次。 */
  function moveRecordPage(ticket: EditInputTicket, direction: -1 | 1, values?: (SqliteOriginalValue | undefined)[]): boolean {
    if (recordPageRef.current || !inputCurrent(ticket) || ticket.editor.busy || browserViewRef.current.busy || !controller.pageCurrent(ticket.page)) return false;
    const offset = sqliteRecordPageOffset(ticket.page, ticket.rows, ticket.row, direction); if (offset === undefined) return false;
    const cached = drafts.cached(offset, applied.current); if (!cached) drafts.capacity(applied.current, values ? undefined : ticket.editor);
    const query = applied.current, queryKey = JSON.stringify(query), originalTab = tab, originalProfile = profile, originalVersion = version, originalRefresh = refreshVersion;
    let detached = false, continuation!: SqliteRecordPageNavigation;
    continuation = new SqliteRecordPageNavigation(ticket.page, ticket.rows, ticket.row, direction, () => {
      const now = useWorkspace.getState(), dialogs = [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')];
      if (!dialogs.length) detached = true;
      const ownModal = !dialogs.length || !detached && dialogs.length === 1 && dialogs[0].querySelector('[data-sqlite-record-input]')?.getAttribute('data-sqlite-record-input') === ticket.id;
      return recordPageRef.current === continuation && latest.current.active && latest.current.tab === originalTab && latest.current.refreshVersion === originalRefresh && now.settings.activeTabId === originalTab.id
        && now.settings.tabs.find(item => item.id === originalTab.id) === originalTab && now.connections.find(item => item.id === originalTab.connectionId) === originalProfile
        && (now.connectionVersions[originalTab.connectionId] ?? 0) === originalVersion && applied.current === query && JSON.stringify(query) === queryKey && ownModal
        && (!now.activeJobs[originalTab.id] || browserViewRef.current.busy) && !previewRef.current && !pasteRef.current && !rangeRef.current && !fillRef.current && !importRef.current && !fullExportRef.current && !templateRef.current;
    });
    recordPageRef.current = continuation; if (!continuation.current()) { recordPageRef.current = undefined; return false; }
    if (values) ticket.editor.save(ticket.row.id, values);
    if (inputRef.current !== ticket || editorRef.current !== ticket.editor || !ticket.editor.canEdit()) { continuation.invalidate(); if (recordPageRef.current === continuation) recordPageRef.current = undefined; return false; }
    // 保存会创建新rows数组；消费准确旧输入票据，不借旧rows关闭后继窗口。
    inputRef.current = null; ticket.editor.inputOpen(false); setCellInput(null);
    dropEditor(continuation, true, true); setRecordPageNotice(''); setValidation('');
    if (cached) { if (!controller.restore(cached.page)) { continuation.invalidate(); if (recordPageRef.current === continuation) recordPageRef.current = undefined; throw Error(workspaceText.stale); } }
    else void controller.load(query, continuation.offset); return true;
  }
  /** 准确选中行的已保存typed值独立复制到虚拟输入；打开及取消不调用add或接触剪贴板。 */
  function duplicateRow(): void {
    if (!editActionCurrent() || !available() || inputRef.current || previewRef.current || pasteRef.current || rangeRef.current) return;
    const editor = renderedEditor!, row = editRows.find(row => row.id === selectedRow);
    if (!row || row.deleted) return;
    try {
      const id = uid(), source = prepareSqliteDuplicate(editor.page, editRows, row, id);
      if (!editActionCurrent() || !available() || editor.view.rows !== editRows || !sqliteDuplicateSourceCurrent(source, editor.page, editRows)) return;
      const ticket: EditInputTicket = { id, editor, page: editor.page, rows: editRows, row: source.row, duplicate: { source, valid: true } };
      inputRef.current = ticket; editor.inputOpen(true); setCellInput(ticket);
    } catch (reason) { setValidation(errorMessage(reason)); }
  }
  /** 当前编辑器占有模板输入；捕获原页typed值与不可复活的编辑代次，不派生SQL。 */
  function openRecordTemplates(): void {
    if (!editActionCurrent() || !available() || view.busy || externalBusy || inputRef.current || previewRef.current || pasteRef.current || rangeRef.current || fillRef.current || importRef.current || fullExportRef.current || exportData || findRef.current?.preview) return;
    try {
      const editor = renderedEditor!, source = editor.page, rows = editor.view.rows;
      if (source.edit?.kind !== 'editable') return;
      const row = rows.find(row => row.id === selectedRow && !row.deleted), columns = sqliteTemplateColumns(source.edit.columns), candidate = row ? sqliteTemplateCandidate(row.values, source.edit.columns) : undefined;
      editor.inputOpen(true); const generation = editor.generation, originalTab = tab, originalProfile = profile, originalVersion = version, originalRefresh = refreshVersion;
      const lease = new RecordTemplateLease(uid(), () => {
        const now = useWorkspace.getState();
        return editorRef.current === editor && editor.page === source && editor.view.rows === rows && editor.generation === generation && editor.canEdit()
          && latest.current.active && latest.current.refreshVersion === originalRefresh && now.settings.activeTabId === originalTab.id && now.settings.tabs.find(item => item.id === originalTab.id) === originalTab
          && now.connections.find(item => item.id === originalTab.connectionId) === originalProfile && (now.connectionVersions[originalTab.connectionId] ?? 0) === originalVersion && !now.activeJobs[originalTab.id]
          && !inputRef.current && !previewRef.current && !pasteRef.current && !rangeRef.current && !fillRef.current && !importRef.current && !fullExportRef.current;
      });
      const value: TemplateDialog = { lease, editor, columns, candidate }; templateRef.current?.lease.invalidate(); templateRef.current = value; setTemplateDialog(value); setTemplateNotice(''); setValidation('');
    } catch (reason) { setValidation(errorMessage(reason)); }
  }
  /** 仅释放自己占用的编辑器输入标志，旧模态不能关闭后继票据或更改其草稿。 */
  function closeRecordTemplates(value: TemplateDialog): void {
    value.lease.invalidate(); if (templateRef.current !== value) return;
    templateRef.current = undefined; setTemplateDialog(undefined); if (editorRef.current === value.editor) value.editor.inputOpen(false);
  }
  /** 原appendRows整批校验与一步撤销保留，已有行、NULL、DEFAULT和动态类型不变。 */
  function stageRecordTemplate(value: TemplateDialog, content: RecordTemplateContent, count: number): void {
    if (templateRef.current !== value || !value.lease.current() || value.editor.page.edit?.kind !== 'editable') throw Error(recordTemplatesZh.stale);
    const rows = sqliteTemplateRows(content, value.editor.page.edit.columns, count), ids = value.editor.appendRows(rows);
    closeRecordTemplates(value); setSelectedRow(ids[0]); setTemplateNotice(recordTemplatesZh.staged(count)); setValidation('');
  }
  /** 关联新增按原typed值预填可写子键，使用appendRows保持一次新增撤销步骤。 */
  function addRow(): void {
    if (!editActionCurrent() || !available() || inputRef.current || previewRef.current) return; const editor = renderedEditor!;
    try { let id: string | undefined;
    if (related) { const values: (SqliteOriginalValue | undefined)[] = editor.page.columns.map(() => undefined); related.relation.childColumns.forEach((name, i) => { const column = editor.page.columns.findIndex(column => column.name === name); if (column >= 0 && !editor.page.columns[column].generated) values[column] = structuredClone(related.relation.values[i]); }); id = editor.appendRows([values])[0]; }
    else id = editor.add(); const row = editor.view.rows.find(row => row.id === id); if (row) { setSelectedRow(row.id); openInput(editor, row); }
    } catch (failure) { setValidation(errorMessage(failure)); }
  }
  /** 勾选只接纳当前Grid的原页原行对象；空选择同样带来源，旧effect不得清后来集合。 */
  function selectCheckedRows(capture: SqliteCheckedRows): void {
    try {
      if (!editActionCurrent() || capture.page !== page || capture.rows !== editRows || !capture.current() || capture.selected.some(row => !editRows.includes(row) || row.deleted) || new Set(capture.selected).size !== capture.selected.length || checkedRef.current?.capture === capture) return;
      const owner: CheckedRowsOwner = { id: uid(), editor: renderedEditor!, capture };
      drafts.rememberChecks(owner.editor, capture.rows, capture.selected);
      checkedRef.current = owner; setCheckedRows(owner);
    } catch { /* 不能确认的勾选事件只丢弃，不借单行选中状态补齐批次。 */ }
  }
  /** 删除授权只属于准确已提交选择；模态、忙态、来源或勾选修订改变即拒绝。 */
  function checkedRowsCurrent(owner: CheckedRowsOwner): boolean {
    try {
      return checkedRef.current === owner && checkedRows === owner && owner.editor === renderedEditor && editorRef.current === owner.editor && editActionCurrent() && available() && !inputRef.current && !previewRef.current && !pasteRef.current && !rangeRef.current && !importRef.current && !fullExportRef.current && !exportData && !findRef.current?.preview && owner.capture.page === page && owner.capture.rows === editRows && owner.editor.view.rows === editRows && owner.capture.selected.length > 0 && owner.capture.current() && owner.capture.selected.every(row => editRows.includes(row) && !row.deleted);
    } catch { return false; }
  }
  /** SQLite 表页跨库暂存只接受同一准确页的已勾选原值，编辑草稿、视图和缺失逐格存储类均拒绝。 */
  function sqliteTableTransferIndices(): number[] | undefined {
    if (!page || page.target.kind !== 'table' || !page.storageTypes || !controller.pageCurrent(page) || !available() || view.busy || externalBusy || drafts.dirty || drafts.busy || drafts.unknown) return;
    const indices = new Set<number>();
    if (renderedEditor) {
      const owner = checkedRows;
      if (!owner || !checkedRowsCurrent(owner)) return;
      for (const row of owner.capture.selected) {
        if (row.index === undefined || !Number.isSafeInteger(row.index) || row.index < 0 || row.index >= page.result.rows.length) return;
        indices.add(row.index);
      }
    } else {
      const owner = checkedReadRows;
      if (!owner || checkedReadRef.current !== owner || owner.selection.scope !== page || owner.selection.rows !== page.result.rows || owner.selection.columns !== displayColumns) return;
      for (const index of owner.selection.indices) {
        if (!Number.isSafeInteger(index) || index < 0 || index >= page.result.rows.length) return;
        indices.add(index);
      }
    }
    return indices.size ? [...indices].sort((left, right) => left - right) : undefined;
  }
  /** 把 SQLite 当前页的可见字段和逐格存储类一起冻结到跨库暂存区。 */
  function stageSqliteTableTransfer(): void {
    const indices = sqliteTableTransferIndices();
    if (!page || page.target.kind !== 'table' || !page.storageTypes || !indices?.length) return;
    try {
      const storageRows = projectSqliteTableStorage(page, displayColumns, indices);
      if (!storageRows) throw Error(transferText.unavailable);
      const rows = indices.map(index => {
        const source = page.result.rows[index];
        const row: DataRow = Object.create(null);
        for (const column of displayColumns) {
          const value = ownCell(source, column.key);
          if (value === undefined) throw Error(transferText.unavailable);
          row[column.key] = value;
        }
        return row;
      });
      const data = { columns: displayColumns.map(({ key, name }) => ({ key, name })), rows, truncated: page.result.truncated };
      const snapshot = captureSqliteTableTransfer({ connectionId: tab.connectionId, database: 'main', table: page.target.table, label: profile?.name ?? tab.connectionId }, data, displayColumns, storageRows);
      usePostgresRecordTransfer.setState({ snapshot });
      checkedRef.current = undefined; setCheckedRows(undefined); checkedReadRef.current = undefined; setCheckedReadRows(undefined);
      useWorkspace.getState().notify(transferText.tableCapturedToNetwork(snapshot.rows.length));
    } catch (reason) { setValidation(errorMessage(reason)); }
  }
  /** 只收集准确当前页的原始行。改页或旧复选框事件不能把同名下标映射到后继页。 */
  function collectCheckedPage() {
    if (!page || !checkedExportCurrent()) return;
    const read = checkedReadRows, edit = checkedRows;
    const indices = new Set<number>();
    if (renderedEditor) {
      if (!edit || checkedRef.current !== edit || edit.capture.page !== page || edit.capture.rows !== editRows || !edit.capture.current()) return;
      for (const row of edit.capture.selected) {
        if (row.deleted || row.index === undefined || !editRows.includes(row) || row.index >= page.result.rows.length) return;
        indices.add(row.index);
      }
    } else if (read && checkedReadRef.current === read && read.selection.scope === page && read.selection.rows === page.result.rows && read.selection.columns === displayColumns) {
      for (const index of read.selection.indices) indices.add(index);
    }
    if (!indices.size && !collectedCurrent?.pages.has(page.offset)) return;
    try {
      const snapshot = snapshotSqliteCheckedExport(page, displayColumns, indices);
      const storage = projectSqliteTableStorage(page, displayColumns, [...indices].sort((left, right) => left - right));
      checkedExport.replace(page.offset, snapshot, storage, page.insertCopy);
      setValidation('');
    }
    catch (reason) { setValidation(errorMessage(reason)); }
  }
  function checkedExportCurrent() {
    return !!page && checkedExport.current() && browseNavigationCurrent() && controller.pageCurrent(page)
      && !drafts.protected && !drafts.busy && !drafts.unknown;
  }

  /** 按已应用的条件单独读取，不申请编辑快照；逐格类型与可见列一起冻结。 */
  async function readFilteredCollection(): Promise<FilteredCollectionRead> {
    const query = applied.current;
    if (!page || !checkedExportCurrent() || !query.filters.some(filter => filter.enabled !== false)) throw Error(tableCheckedExportZh.invalid);
    const { connectionId, database, table } = page.target;
    const loaded = await invoke('sqlite.tablePage', { ...query, connectionId, database, table, taskId: uid(),
      offset: 0, limit: tableFilteredCollectionMaxRows, ...(page.relation ? { relation: page.relation } : {}) });
    if (loaded.schemaKey !== page.schemaKey || loaded.target.kind !== page.target.kind) throw Error(tableCheckedExportZh.invalid);
    const { result, columns } = projectFilteredCollection(loaded.result, displayColumns, loaded.hasMore);
    const sqliteStorage = projectSqliteTableStorage(loaded, columns, result.rows.map((_, index) => index));
    return { result, sqliteStorage, insertReady: loaded.insertCopy };
  }
  /** 任一页缺少存储类时只保留文件导出，跨库写入需要每个来源格的已知类型。 */
  function captureCollectedTransfer(choose?: (snapshot: PostgresRecordTransfer) => void): void {
    if (!page || page.target.kind !== 'table' || !collectedCurrent?.sqliteStorage || collectedCurrent.result.truncated || !checkedExportCurrent()) return;
    try {
      const snapshot = captureSqliteTableTransfer({ connectionId: tab.connectionId, database: 'main', table: page.target.table,
        label: profile?.name ?? tab.connectionId }, collectedCurrent.result, displayColumns, collectedCurrent.sqliteStorage);
      if (choose) { choose(snapshot); return; }
      usePostgresRecordTransfer.setState({ snapshot });
      setValidation('');
      useWorkspace.getState().notify(transferText.tableCapturedToNetwork(snapshot.rows.length));
    } catch (reason) { setValidation(errorMessage(reason)); }
  }
  /** 一次确认后整批暂存；系统确认期间同步观察workspace，回到原目标也不复活旧意图。 */
  function removeCheckedRows(): void {
    const owner = checkedRows; if (!owner || !checkedRowsCurrent(owner)) return;
    let valid = true, stop = () => {};
    const current = () => valid && checkedRowsCurrent(owner);
    try {
      const ids = owner.capture.selected.map(row => row.id);
      stop = useWorkspace.subscribe(() => { if (!current()) valid = false; });
      if (!current() || !window.confirm(editText.removeSelectedConfirm(ids.length)) || !current()) return;
      stop(); stop = () => {};
      owner.editor.removeRows(ids);
      if (checkedRef.current === owner) { checkedRef.current = undefined; setCheckedRows(undefined); }
      const remaining = owner.editor.view.rows;
      if (!remaining.some(row => row.id === selectedRow && !row.deleted)) setSelectedRow(remaining.find(row => !row.deleted)?.id);
    } catch (reason) { if (current()) setValidation(errorMessage(reason)); }
    finally { stop(); }
  }
  /** 跨页勾选只在活动网格和其它输入均空闲时取得所有权。 */
  function workspaceCheckedCurrent(): boolean {
    return !!renderedEditor && editActionCurrent() && available() && !inputRef.current && !previewRef.current &&
      !pasteRef.current && !rangeRef.current && !importRef.current && !fullExportRef.current && !exportData && !findRef.current?.preview;
  }
  /** 确认后只追加本机草稿。监听原页、忙态和活动标签，旧确认不能跨来源提交。 */
  function duplicateWorkspaceCheckedRows(): void {
    const actor = renderedEditor;
    const current = () => workspaceCheckedCurrent() && !document.querySelector('[role="dialog"], [role="alertdialog"]');
    if (!actor || !current()) return;
    try {
      const plan = drafts.planCheckedDuplication(actor, uid);
      let valid = true;
      const stop = useWorkspace.subscribe(() => { if (!current() || !plan.current()) valid = false; });
      try {
        if (!window.confirm(workspaceText.duplicateConfirm(plan.pages)) || !valid || !current() || !plan.current()) return;
      } finally { stop(); }
      plan.stage();
      if (actor.view.rows !== editRows) {
        checkedRef.current = undefined;
        setCheckedRows(undefined);
      }
      useWorkspace.getState().notify(formatText(workspaceText.duplicated, plan.count));
      setValidation('');
    } catch (reason) { setValidation(errorMessage(reason)); }
  }
  /** 确认期间持续核对活动表页和原工作区。提交前只改变本地草稿。 */
  function removeWorkspaceCheckedRows(): void {
    const actor = renderedEditor, current = workspaceCheckedCurrent;
    if (!actor || !current()) return;
    try {
      const plan = drafts.planCheckedDeletion(actor);
      let valid = true;
      const stop = useWorkspace.subscribe(() => { if (!current() || !plan.current()) valid = false; });
      try {
        if (!window.confirm(workspaceText.deleteConfirm(plan.pages)) || !valid || !current() || !plan.current()) return;
      } finally { stop(); }
      plan.stage();
      if (actor.view.rows !== editRows) {
        checkedRef.current = undefined; setCheckedRows(undefined);
        const remaining = actor.view.rows;
        if (!remaining.some(row => row.id === selectedRow && !row.deleted)) setSelectedRow(remaining.find(row => !row.deleted)?.id);
      }
      setValidation('');
    } catch (reason) { setValidation(errorMessage(reason)); }
  }
  function canRemoveRow(row: SqliteDraftRow): boolean {
    return !row.deleted && editRows.includes(row) && editActionCurrent() && available() && !inputRef.current &&
      !previewRef.current && !pasteRef.current && !rangeRef.current;
  }
  /** 确认前后均核对命中的行和原编辑器，勾选或确认期间切页不会改变目标。 */
  function removeRow(row: SqliteDraftRow | undefined): void {
    if (!row || !canRemoveRow(row) || !window.confirm(editText.confirmDelete) || !canRemoveRow(row)) return;
    renderedEditor!.remove(row.id);
  }
  /** 打开时冻结准确勾选；自身模态禁用Grid后不借已经撤销的Grid捕获继续授权。 */
  function openFill(mode: 'fill' | 'records' = 'fill'): void {
    if (mode !== 'fill' && mode !== 'records') return;
    const owner = checkedRows;
    if (!owner || fillRef.current || !checkedRowsCurrent(owner)) return;
    try {
      const source = prepareSqliteFill(owner.capture.page, owner.capture.rows, owner.capture.selected);
      if (!checkedRowsCurrent(owner) || !sqliteFillSourceCurrent(source, owner.editor.page, owner.editor.view.rows)) return;
      if (findRef.current) closeFind(findRef.current);
      const ticket: FillInputTicket = { mode, id: uid(), editor: owner.editor, source, valid: true, attached: false };
      fillRef.current = ticket; ticket.editor.inputOpen(true); setFillOpen(ticket);
    } catch (reason) { setValidation(errorMessage(reason)); }
  }
  /** 输入占用先登记，工作区快照捕获此次占用后的确切代次。 */
  function openWorkspaceFill(mode: 'workspace' | 'workspace-records'): void {
    const editor = renderedEditor;
    if (!editor || !workspaceCheckedCurrent() || document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
    if (findRef.current) closeFind(findRef.current);
    editor.inputOpen(true);
    try {
      const owner = { id: uid(), editor, valid: true, attached: false };
      const ticket: FillInputTicket = mode === 'workspace'
        ? { ...owner, mode, plan: drafts.planCheckedFill(editor) }
        : { ...owner, mode, plan: drafts.planCheckedRecordEdit(editor) };
      fillRef.current = ticket;
      setFillOpen(ticket);
      setValidation('');
    } catch (reason) {
      editor.inputOpen(false);
      setValidation(errorMessage(reason));
    }
  }
  /** 只允许本票据唯一模态及原快照，失活／忙态／配置ABA留下永久墓碑。 */
  function fillCurrent(ticket: FillInputTicket): boolean {
    if (fillRef.current !== ticket || !ticket.valid) return false;
    try {
      const workspace = useWorkspace.getState(), dialogs = [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')];
      const markers = dialogs.length === 1 ? dialogs[0].querySelectorAll('[data-sqlite-fill-owner]') : [];
      const own = dialogs.length === 0 ? !ticket.attached : dialogs.length === 1 && markers.length === 1 && markers[0].getAttribute('data-sqlite-fill-owner') === ticket.id;
      const sourceCurrent = () => 'plan' in ticket ? ticket.plan.current()
        : ticket.editor.page === ticket.source.page && sqliteFillSourceCurrent(ticket.source, ticket.editor.page, ticket.editor.view.rows);
      if (own && editorRef.current === ticket.editor && sourceCurrent() && ticket.editor.canEdit() && latest.current.active && workspace.settings.activeTabId === tab.id && !workspace.activeJobs[tab.id] && !inputRef.current && !previewRef.current && !pasteRef.current && !rangeRef.current && !importRef.current && !fullExportRef.current && !exportData && !findRef.current?.preview) {
        if (dialogs.length) ticket.attached = true;
        return true;
      }
    } catch { /* 来源或唯一模态无法确认时拒绝暂存，不借相同ID接管后继对象。 */ }
    ticket.valid = false; return false;
  }
  /** 同步整批暂存仍由原editor验预算；输入成功不调用预览、提交或任何数据库接口。 */
  function stageFill(ticket: FillInputTicket, fields: readonly SqliteFillField[]): boolean {
    if (ticket.mode !== 'fill' && ticket.mode !== 'workspace' || !fillCurrent(ticket) || !ticket.attached) return false;
    const changed = ticket.mode === 'workspace' ? ticket.plan.stage(fields)
      : ticket.editor.fillRows(ticket.source.selected.map(row => row.id), fields);
    if (fillRef.current === ticket && editorRef.current === ticket.editor) {
      closeFill(ticket);
      if (checkedRef.current?.editor === ticket.editor) { checkedRef.current = undefined; setCheckedRows(undefined); }
      useWorkspace.getState().notify(fillText.changed(changed));
    }
    return true;
  }
  /** 各勾选记录独立赋值；只允许原批量表单的一次提交，仍由Editor全组验预算并形成一步undo。 */
  function stageRecordBatch(ticket: FillInputTicket, patches: readonly SqliteRecordPatch[]): boolean {
    if (ticket.mode !== 'records' && ticket.mode !== 'workspace-records' || !fillCurrent(ticket) || !ticket.attached) return false;
    const changed = ticket.mode === 'workspace-records' ? ticket.plan.stage(patches) : ticket.editor.editRecords(ticket.source, patches);
    if (fillRef.current === ticket && editorRef.current === ticket.editor) {
      closeFill(ticket); if (checkedRef.current?.editor === ticket.editor) { checkedRef.current = undefined; setCheckedRows(undefined); }
      useWorkspace.getState().notify(batchText.changed(changed));
    }
    return true;
  }
  /** 失效输入仍可关闭；只撤自己的占用，不清后来窗口、原行或已暂存的修改。 */
  function closeFill(ticket: FillInputTicket): void {
    if (fillRef.current !== ticket) return;
    fillRef.current = null; ticket.valid = false; setFillOpen(null);
    if (editorRef.current === ticket.editor) ticket.editor.inputOpen(false);
  }
  /** 文件对话框捕获全组准确Editor和输入代次，不借文件选择器改变当前草稿或原数据库。 */
  function openDraftFile(mode: 'save' | 'restore'): void {
    if (!editActionCurrent() || !available() || draftFileRef.current || drafts.busy || drafts.unknown) return;
    if (mode === 'restore' && drafts.protected) { setValidation(draftFileText.existing); return; }
    try {
      const editor = renderedEditor!, batch = mode === 'save' ? drafts.batch(editor) : undefined;
      if (mode === 'save' && !batch) return;
      const query = applied.current, members = drafts.pages.map(item => ({ editor: item, rows: item.view.rows, generation: item.generation }));
      const owner: DraftFileTicket = { id: uid(), mode, target: { connectionId: tab.connectionId, database: 'main', table: tab.table! }, ...(batch ? { source: { ...batch.input, taskId: uid() }, activeSnapshotId: editor.page.edit?.kind === 'editable' ? editor.page.edit.snapshotId : undefined } : {}), valid: true, acquiring: false,
        check: () => {
          const now = useWorkspace.getState();
          if (!owner.valid || draftFileRef.current !== owner || !latest.current.active || latest.current.refreshVersion !== refreshVersion || now.settings.activeTabId !== tab.id || now.settings.tabs.find(item => item.id === tab.id) !== tab || now.connections.find(item => item.id === tab.connectionId) !== profile || (now.connectionVersions[tab.connectionId] ?? 0) !== version || editorRef.current !== editor || applied.current !== query || !drafts.current(query) || drafts.unknown || (!owner.acquiring && (owner.lease ? !owner.lease.owns() : !!now.activeJobs[tab.id])) || members.length !== drafts.pages.length || members.some(item => !drafts.has(item.editor) || item.editor.view.rows !== item.rows || item.editor.generation !== item.generation) || batch && !batch.current()) { owner.valid = false; throw Error(draftFileText.stale); }
        } };
      draftFileRef.current = owner; owner.check(); setDraftFile(owner); setValidation('');
    } catch (reason) { draftFileRef.current = undefined; setValidation(errorMessage(reason)); }
  }
  /** IO忙碌占用只归原票据；确认、取消和组件卸载均等准确操作结算后归还。 */
  function draftFileBusy(owner: DraftFileTicket, busy: boolean): void {
    if (busy) { owner.check(); owner.acquiring = true; try { owner.lease = acquireWorkspaceBusy(tab.id); } finally { owner.acquiring = false; } owner.check(); }
    else { const lease = owner.lease; owner.lease = undefined; lease?.release(); syncDraftDirty(); }
  }
  /** 完整核验结果作为独立恢复页采用，不按原分页offset覆盖或合并任何用户输入。 */
  function acceptDraftFile(owner: DraftFileTicket, value: SqliteDraftRestored): void {
    owner.check(); if (owner.mode !== 'restore' || drafts.protected || JSON.stringify(value.page.relation) !== JSON.stringify(related?.relation)) throw Error(draftFileText.existing);
    if (value.additionalPages) {
      const groups = [value, ...value.additionalPages], editors: SqliteTableEditor[] = [];
      try {
        for (const group of groups) editors.push(makeEditor(group.page, group.changes));
        const query = { ...applied.current, limit: value.page.limit };
        drafts.checkRestored(editors, query);
        if (!controller.publishRestoredBatch(groups.map(group => group.page))) throw Error(draftFileText.stale);
        dropEditor(); applied.current = query; setLimit(value.page.limit); drafts.restore(editors, query);
        editorRef.current = editors[0]; restoredDraftRef.current = true; setRestoredDraftView(true); setEditView(editors[0].view); setSelectedRow(editors[0].view.rows[0]?.id); syncDraftDirty(); return;
      } catch (reason) { for (const editor of editors) editor.dispose(); throw reason; }
    }
    dropEditor(); pendingRestored.current = value; restoredDraftRef.current = true; setRestoredDraftView(true);
    if (!controller.publishRestored(value.page)) { pendingRestored.current = undefined; restoredDraftRef.current = false; setRestoredDraftView(false); throw Error(draftFileText.stale); }
  }
  /** 恢复分组只返回本地准确缓存；原输入、旧渲染、未知提交或来源变化不能借切组继续。 */
  function selectRestoredPage(editor: SqliteTableEditor): void {
    if (!drafts.restored || !restoredDraftRef.current || !editActionCurrent() || !available() || view.busy || drafts.busy || drafts.unknown || inputRef.current || previewRef.current || !drafts.has(editor) || !drafts.current(applied.current)) return;
    try { editor.observe(); if (!editor.view.valid || editor.view.unknown || editor.busy || editor.hasInput || !controller.restore(editor.page)) throw Error(workspaceText.stale); editorRef.current = editor; drafts.select(editor); setEditView(editor.view); setSelectedRow(editor.view.rows[0]?.id); setValidation(''); }
    catch (reason) { setValidation(errorMessage(reason)); }
  }
  function closeDraftFile(owner: DraftFileTicket): void { if (draftFileRef.current === owner) { owner.valid = false; draftFileRef.current = undefined; setDraftFile(undefined); } }
  useEffect(() => useWorkspace.subscribe(() => { const owner = draftFileRef.current; if (owner) try { owner.check(); } catch { /* 保留原窗口，迟到操作只清理自己的结果。 */ } }), []);
  /** 单行恢复使用本地原始动态类型。移除新增行时同步撤销其选中身份。 */
  function discardCurrentRow(): void {
    if (!workspaceCheckedCurrent()) return;
    const editor = renderedEditor!, row = editRows.find(item => item.id === selectedRow);
    if (!row || !editor.discardRow(row)) return;
    if (row.index === undefined) setSelectedRow(undefined);
    setValidation('');
  }
  /** 还原沿用菜单命中的行和列，旧页、预览及未完成的输入由表页守卫拒绝。 */
  function cellDraftAction(row: SqliteDraftRow, column: number, range?: GridRangeTarget<SqliteDraftRow>) {
    const editor = renderedEditor;
    if (!editor || !workspaceCheckedCurrent() || !editView?.dirty) return;
    const rows = range?.rows ?? [row], columns = range ? range.keys.map(key => Number(key.slice(1))) : [column];
    if (!editor.canDiscardCells(rows, columns)) return;
    return { label: range ? draftHistoryZh.discardRange : draftHistoryZh.discardCell, run: () => {
      if (workspaceCheckedCurrent() && editor.discardCells(rows, columns)) setValidation('');
    } };
  }
  function undoEdit(): void { if (editActionCurrent() && available()) renderedEditor!.undo(); }
  function redoEdit(): void { if (editActionCurrent() && available()) renderedEditor!.redo(); }
  /** 只放弃被确认的准确原页；确认期间观察全组和来源，ABA、旧渲染与其它输入不能借用此授权。 */
  function discardRetainedPage(editor: SqliteTableEditor): void {
    const members = drafts.pages, currentEditor = editorRef.current, query = applied.current, queryKey = JSON.stringify(query);
    const captured = members.map(item => ({ editor: item, generation: item.generation, rows: item.view.rows }));
    let valid = true;
    const current = () => valid && editActionCurrent(false) && available() && !browserViewRef.current.busy && !drafts.unknown
      && latest.current.refreshVersion === refreshVersion && editorRef.current === currentEditor && applied.current === query && JSON.stringify(query) === queryKey
      && drafts.pages.length === members.length && captured.every(item => drafts.has(item.editor) && item.editor.generation === item.generation && item.editor.view.rows === item.rows && !item.editor.busy && !item.editor.hasInput && !item.editor.view.preview && !item.editor.view.unknown);
    if (!members.includes(editor) || !current()) return;
    const stop = useWorkspace.subscribe(() => { if (!current()) valid = false; });
    try {
      const state = editor.view;
      if (!window.confirm(workspaceText.confirmPageDiscard(editor.page.offset, editor.page.limit, editor.changes.length, state.undo || state.redo, editor === currentEditor)) || !current()) return;
      const activePage = editor === currentEditor, restoring = drafts.restored;
      if (!drafts.discardPage(editor)) return;
      if (activePage && restoring && drafts.pages.length) {
        const next = drafts.pages[0]; if (!controller.restore(next.page)) throw Error(workspaceText.stale);
        editorRef.current = next; drafts.select(next); setEditView(next.view); setSelectedRow(next.view.rows[0]?.id); syncDraftDirty(); setValidation(''); return;
      }
      if (activePage) {
        restoredDraftRef.current = false; setRestoredDraftView(false);
        dropEditor(undefined, false, true); editorRef.current = null; setEditView(null); structureDisplay.current = undefined;
        // 重读失败时仍可回到准确的其它保留页；不让已放弃页成为恢复兜底或丢掉其它页的导航入口。
        const fallback = drafts.pages.find(item => item.view.valid && !item.view.unknown);
        if (fallback && controller.restore(fallback.page)) { editorRef.current = fallback; drafts.select(fallback); setEditView(fallback.view); setSelectedRow(fallback.view.rows[0]?.id); }
      }
      syncDraftDirty(); setValidation(''); useWorkspace.getState().notify(workspaceText.pageDiscarded(editor.page.offset, editor.page.limit));
      // 后台页移除不读库；当前页明确重读一次，只为该偏移签发全新快照，不清其余草稿。
      if (activePage) { automaticReads.current.blocked = false; void controller.load(query, editor.page.offset); }
    } finally { stop(); }
  }
  function discardEdit(): void { if (!editActionCurrent(false) || renderedEditor!.busy || !available() || !window.confirm(workspaceText.confirmDiscard) || !editActionCurrent(false)) return; const offset = page?.offset ?? 0; dropEditor(); setValidation(''); void controller.load(applied.current, offset); }
  function previewChanges(): void { if (!editActionCurrent() || !available() || previewRef.current || inputRef.current) return; const editor = renderedEditor!, ticket: EditPreviewTicket = { id: uid(), editor, page: editor.page, rows: editRows }; previewRef.current = ticket; setPreviewOpen(ticket); void editor.preview(); }
  /** 预览事件同时绑定准确回执与 task；旧 pending 预览的 stop 不得取消后继 apply。 */
  function previewCurrent(ticket: EditPreviewTicket, expected: SqliteTableEditPreview | undefined, taskId: string | undefined): boolean { const current = ticket.editor.view; return previewRef.current === ticket && editorRef.current === ticket.editor && ticket.editor.page === ticket.page && current.rows === ticket.rows && current.preview === expected && current.taskId === taskId && latest.current.active && useWorkspace.getState().settings.activeTabId === tab.id; }
  function applyPreview(ticket: EditPreviewTicket, expected: SqliteTableEditPreview | undefined): void { if (!expected || !previewCurrent(ticket, expected, undefined) || !ticket.editor.canEdit()) return; void ticket.editor.apply(); }
  function closePreview(ticket: EditPreviewTicket, expected: SqliteTableEditPreview | undefined): void { if (!previewCurrent(ticket, expected, undefined) || ticket.editor.busy) return; previewRef.current = null; ticket.editor.closePreview(); setPreviewOpen(null); }
  function stopPreview(ticket: EditPreviewTicket, expected: SqliteTableEditPreview | undefined, taskId: string | undefined): void { if (taskId && previewCurrent(ticket, expected, taskId)) ticket.editor.stop(); }
  /** 粘贴源仅捕获准确编辑器、原页和整批rows；活动、配置或结构一旦变化即留下失效标记。 */
  function pasteCurrent(ticket: PasteInputTicket): boolean {
    if (pasteRef.current !== ticket || !ticket.valid) return false;
    if (ticket.transfer && !ticket.transfer.current()) {
      ticket.valid = false; return false;
    }
    const workspace = useWorkspace.getState();
    try {
      // 已接管的脏页可在标签往返后继续编辑；授权来自editor原快照，不借已释放的只读browser页票据。
      const ownsBusy = ticket.matchAcquiring || ticket.matchLease?.owns();
      if (ownsBusy) ticket.editor.observe();
      const editable = ownsBusy ? ticket.editor.view.valid && !ticket.editor.view.unknown && !ticket.editor.busy && drafts.isActive(ticket.editor) : ticket.editor.canEdit();
      if (editorRef.current === ticket.editor && ticket.editor.page === ticket.page && ticket.editor.view.rows === ticket.rows && editable && latest.current.active && workspace.settings.activeTabId === tab.id && (!workspace.activeJobs[tab.id] || ownsBusy) && document.querySelectorAll('[role="dialog"], [role="alertdialog"]').length <= 1) return true;
    } catch { /* 无法确认来源时不转交任何草稿。 */ }
    ticket.valid = false; return false;
  }
  /** 显式菜单或本格paste事件只打开本地预览，读取本次DataTransfer后不保留事件对象。 */
  function openPaste(data?: Pick<DataTransfer, 'types' | 'getData'>, transfer?: RecordTransferInput): void {
    if (!editActionCurrent() || !available() || pasteRef.current || rangeRef.current || inputRef.current || previewRef.current) return;
    try {
      const source = data ? readSqliteClipboard(data) : undefined;
      const engine = transfer && sqliteTransferEngine(transfer.snapshot);
      const incoming = transfer && engine && transfer.current()
        ? { ...transfer, engine, values: queryToSqliteValues(transfer.snapshot) } : undefined;
      if (transfer && !incoming) throw Error(transferText.unavailable);
      if (!editActionCurrent() || !available()) return;
      const editor = renderedEditor!, ticket: PasteInputTicket = { id: uid(), editor, page: editor.page, rows: editor.view.rows,
        valid: true, ...(source ? { source } : {}), ...(incoming ? { transfer: incoming } : {}) };
      pasteRef.current = ticket; editor.inputOpen(true); setPasteOpen(ticket);
    } catch (reason) { setValidation(errorMessage(reason)); }
  }
  /** 关闭只清本票据input标志，不替换原行或清除其它编辑器的dirty。 */
  function closePaste(ticket: PasteInputTicket): void {
    if (pasteRef.current !== ticket) return;
    pasteRef.current = null; ticket.valid = false; ticket.editor.inputOpen(false); setPasteOpen(null);
  }
  /** 同步一次暂存：计划核原page，editor再验证整批与现有差异，失败不产生半批新增行。 */
  function stagePaste(ticket: PasteInputTicket, plan: SqlitePastePlan): void {
    if (!pasteCurrent(ticket)) throw Error(clipboardText.stale);
    const ids = ticket.editor.appendRows(sqlitePastePlanValues(plan, ticket.page));
    if (pasteRef.current !== ticket || editorRef.current !== ticket.editor) return;
    closePaste(ticket); if (ids[0]) setSelectedRow(ids[0]);
    if (ticket.transfer) consumeStagedRecordTransfer(ticket.transfer.snapshot);
  }
  /** 自己的映射输入可以打开，已有草稿、撤销历史或未知写入必须保留。 */
  function pasteMatchCurrent(ticket: PasteInputTicket): boolean {
    return pasteCurrent(ticket) && !layoutDirtyRef.current && !automaticReads.current.blocked && !drafts.unknown && !drafts.busy &&
      !drafts.pages.some(editor => editor.changes.length || editor.view.undo || editor.view.redo || editor !== ticket.editor && editor.hasInput);
  }
  function acquirePasteMatch(ticket: PasteInputTicket): WorkspaceBusyLease {
    if (!pasteMatchCurrent(ticket) || ticket.matchLease) throw Error(transferText.matchDraft);
    ticket.matchAcquiring = true;
    try {
      const lease = acquireWorkspaceBusy(tab.id);
      ticket.matchLease = lease;
      return { owns: lease.owns, release: () => { if (ticket.matchLease === lease) delete ticket.matchLease; return lease.release(); } };
    } finally { ticket.matchAcquiring = false; }
  }
  /** 已确认提交只刷新原表。结果未知时清掉失效的编辑快照，留下手动核对入口。 */
  function pasteMatchOutcome(ticket: PasteInputTicket, outcome: SqliteTableImportOutcome | undefined): void {
    const committed = outcome?.outcome === 'committed' && outcome.fact.commitAcknowledged;
    const current = pasteCurrent(ticket);
    const sameEditor = pasteRef.current === ticket && editorRef.current === ticket.editor && ticket.editor.view.rows === ticket.rows;
    const originalTable = sameEditor && controller.pageCurrent(ticket.page);
    closePaste(ticket); if (ticket.transfer) consumeStagedRecordTransfer(ticket.transfer.snapshot);
    if (committed) useWorkspace.getState().notify(current ? sqliteImportCommittedMessage(outcome.fact) : importText.committedStale, !current);
    if (sameEditor) {
      checkedExport.clear(); dropEditor();
      if (!committed) { automaticReads.current.blocked = true; setValidation(transferText.matchUnknown); }
      else if (originalTable && latest.current.active) void controller.load(applied.current, ticket.page.offset);
    } else if (!committed) useWorkspace.getState().notify(transferText.matchUnknown, true);
  }
  /** 只接纳准确当前grid的选格通知；布局交接允许报告新格，旧已提交render不能污染后来起点。 */
  function selectPasteCell(anchor: SqlitePasteAnchor | undefined): void {
    const editor = renderedEditor;
    if (editRender.current !== undefined && editRender.current !== editRenderTicket || !editor || editorRef.current !== editor || editor.page !== page || editor.view.rows !== editRows || !latest.current.active || useWorkspace.getState().settings.activeTabId !== tab.id) return;
    const value = anchor && editRows.includes(anchor.row) && !anchor.row.deleted && Number.isInteger(anchor.column) && anchor.column >= 0 && anchor.column < editor.page.columns.length && !editor.page.columns[anchor.column].generated ? { row: anchor.row, column: anchor.column, ...(anchor.columns ? { columns: anchor.columns } : {}) } : undefined;
    const before = rangeCellRef.current; if (before?.row === value?.row && before?.column === value?.column && before?.columns === value?.columns) return;
    rangeCellRef.current = value; setRangeCell(value);
  }
  function canSetQuickValue(kind: GridQuickValue, cell = rangeCell): boolean {
    const source = page?.edit;
    const column = source?.kind === 'editable' && cell ? source.columns[cell.column] : undefined;
    return source?.kind === 'editable' && !!cell && !!column && !editBlocked && !rangeOpen &&
      projection.some(item => item.index === cell.column) && editRows.includes(cell.row) && !cell.row.deleted && sqliteQuickValueAllowed(column, !!source.strict, kind);
  }
  /** 把活动格当成一格范围暂存，沿用类型、原页与累计草稿校验。 */
  function setQuickValueAt(cell: SqlitePasteAnchor, kind: GridQuickValue): void {
    const editor = renderedEditor;
    if (!editor || !editActionCurrent() || !available() || inputRef.current ||
        pasteRef.current || rangeRef.current || previewRef.current || document.querySelector('[role="dialog"], [role="alertdialog"]') ||
        !canSetQuickValue(kind, cell)) return;
    try {
      const value = gridQuickValueAssignment(kind);
      editor.pasteCells(cell.row.id, cell.column, [[value === null ? { kind: 'null' } : { kind: 'text', value }]], [cell.column]);
      setValidation('');
    } catch (reason) { setValidation(errorMessage(reason)); }
  }
  function setQuickValue(kind: GridQuickValue): void {
    if (rangeCell && rangeCellRef.current === rangeCell) setQuickValueAt(rangeCell, kind);
  }
  /** 每个 SQLite 字段先核对当前投影、原定位键和声明类型，原编辑器整批暂存。 */
  function fillGridRange(range: GridRangeTarget<SqliteDraftRow>, input: GridRangeFillInput) {
    const editor = renderedEditor, source = page?.edit;
    const locator = source?.kind === 'editable' ? source.locator : undefined;
    if (!editor || source?.kind !== 'editable' || !locator || !editActionCurrent() || !available() ||
        editor.view.rows !== editRows || range.rows.some((row, index) => editRows[range.startRow + index] !== row))
      throw Error(rangeFillText.stale);
    if (range.rows.some(row => row.deleted)) throw Error(rangeFillText.target);
    const editableColumn = (key: string) => {
      const column = Number(key.slice(1)), field = source.columns[column];
      if (!field || !projection.some(item => item.index === column) || field.primary || field.generated ||
          locator.columns.includes(field.name)) throw Error(rangeFillText.target);
      return { column, field };
    };
    if (input.kind === 'sequence' || input.kind === 'uuid') {
      const columns = range.keys.map(key => editableColumn(key).column);
      if (input.kind === 'uuid') stageSqliteUuidFill(editor, range.rows, columns);
      else stageSqliteIntegerSequence(editor, range.rows, columns, input);
      setValidation('');
      return;
    }
    if (input.kind === 'left' || input.kind === 'right') {
      const plan = gridRangeFillColumns(range.keys, input.kind);
      if (range.rows.length > sqliteTableEditLimits.changes || range.rows.length * plan.targets.length > sqliteTableEditLimits.cells)
        throw Error(rangeFillText.limit);
      const sourceColumn = Number(plan.source.slice(1));
      if (!projection.some(item => item.index === sourceColumn)) throw Error(rangeFillText.stale);
      const targets = plan.targets.map(editableColumn);
      const patches = range.rows.map(row => {
        const original = row.values[sourceColumn];
        if (original === undefined) throw Error(rangeFillText.missing);
        const value = sqliteEditValueSchema.parse(original);
        const fields = targets.map(({ column, field }) => {
          if (!sqliteColumnAcceptsTransferValue(field, !!source.strict, value, true)) throw Error(rangeFillText.incompatible(field.name));
          return { column, value };
        });
        return { rowId: row.id, fields };
      });
      editor.editRecords(prepareSqliteFill(editor.page, editRows, range.rows), patches);
      setValidation('');
      return;
    }
    const from = input.kind === 'down' || input.kind === 'up' ? gridRangeFillSource(range, input.kind, row => row.deleted) : undefined;
    const targets = range.keys.map(editableColumn);
    const entered = from ? undefined : sqliteRangeFillConstant(input, targets.map(target => target.field), !!source.strict);
    const fields = targets.map(({ column, field }) => {
      const type = field.declaredType.toUpperCase();
      const original = from ? from.source.values[column] : entered;
      if (original === undefined) throw Error(rangeFillText.missing);
      const value = entered ?? sqliteEditValueSchema.parse(original);
      if (value.kind === 'null' && !field.nullable ||
          source.strict && value.kind !== 'null' && type !== 'ANY' &&
          (value.kind === 'text' ? type !== 'TEXT' : value.kind === 'integer' ? type !== 'INT' && type !== 'INTEGER' :
            value.kind === 'blob' ? type !== 'BLOB' : type !== 'REAL'))
        throw Error(rangeFillText.target);
      return { column, value };
    });
    if (input.onlyNull && !from && input.kind !== 'null' && input.kind !== 'empty') stageSqliteNullFill(editor, range.rows, fields);
    else editor.fillRows((from?.rows ?? range.rows).map(row => row.id), fields);
    setValidation('');
  }
  /** 输入窗口固定原锚点，不随焦点移动改写目标；原editor仍是已接管草稿的授权来源。 */
  function rangeCurrent(ticket: RangeInputTicket): boolean {
    if (rangeRef.current !== ticket || !ticket.valid) return false;
    if (ticket.projection !== undefined && ticket.projection !== pasteProjectionRef.current) {
      ticket.valid = false;
      return false;
    }
    const workspace = useWorkspace.getState();
    try {
      if (editorRef.current === ticket.editor && ticket.editor.page === ticket.page && ticket.editor.view.rows === ticket.rows && ticket.rows.includes(ticket.anchor.row) && !ticket.anchor.row.deleted && Number.isInteger(ticket.anchor.column) && ticket.anchor.column >= 0 && ticket.anchor.column < ticket.page.columns.length && !ticket.page.columns[ticket.anchor.column].generated && ticket.editor.canEdit() && latest.current.active && workspace.settings.activeTabId === tab.id && !workspace.activeJobs[tab.id] && document.querySelectorAll('[role="dialog"], [role="alertdialog"]').length <= 1) return true;
    } catch { /* 无法确认原范围时不转交任何值。 */ }
    ticket.valid = false; return false;
  }
  /** 沿用原活动格权限，选区只更改左上角和尺寸，不改变预览与暂存授权。 */
  function openRange(data?: Pick<DataTransfer, 'types' | 'getData'>, supplied = rangeCellRef.current,
    selection?: GridRangeTarget<SqliteDraftRow>): void {
    if (!editActionCurrent() || !available() || rangeRef.current || pasteRef.current || inputRef.current || previewRef.current) return;
    try {
      const caret = rangeCellRef.current;
      if (!supplied || !caret || supplied.row !== caret.row || supplied.column !== caret.column || supplied.columns !== caret.columns || !editRows.includes(supplied.row) || supplied.row.deleted || !Number.isInteger(supplied.column) || supplied.column < 0 || supplied.column >= renderedEditor!.page.columns.length || renderedEditor!.page.columns[supplied.column].generated) throw Error(rangeText.anchorRequired);
      const source = data ? readSqliteClipboard(data) : undefined;
      if (!editActionCurrent() || !available() || rangeCellRef.current !== caret) return;
      const editor = renderedEditor!;
      const row = selection?.rows[0] ?? caret.row, column = selection ? Number(selection.keys[0].slice(1)) : caret.column;
      const projected = projection.findIndex(item => item.index === column);
      if (selection && (row.deleted || !editor.page.columns[column] || editor.page.columns[column].generated || projected < 0 ||
          selection.rows.some((item, index) => editRows[selection.startRow + index] !== item) ||
          selection.keys.some((key, index) => key !== 'c' + projection[projected + index]?.index))) throw Error(rangePasteText.stale);
      const shape = selection ? { rows: selection.rows.length, columns: selection.keys.length } : undefined;
      const appendAtEnd = !!data && !selection && !restoredDraftRef.current && editor.page.hasMore === false && !editor.page.result.truncated;
      const ticket: RangeInputTicket = { id: uid(), editor, page: editor.page, rows: editor.view.rows,
        anchor: { row, column, ...(caret.columns ? { columns: caret.columns } : {}) }, valid: true, source, shape,
        ...(appendAtEnd ? { appendAtEnd: true } : {}),
        projection: selection ? pasteProjection : undefined };
      rangeRef.current = ticket; editor.inputOpen(true); setRangeOpen(ticket);
    } catch (reason) { setValidation(errorMessage(reason)); }
  }
  /** 只消费自己的输入占用；失效时仍可关闭，不清后来窗口或既有增删改。 */
  function closeRange(ticket: RangeInputTicket): void {
    if (rangeRef.current !== ticket) return;
    rangeRef.current = null; ticket.valid = false; ticket.editor.inputOpen(false); setRangeOpen(null);
  }
  /** 准确范围计划由editor整批复核后一次覆盖本地草稿，不直接发送SQL。 */
  function stageRange(ticket: RangeInputTicket, plan: SqliteRangePastePlan): void {
    if (!rangeCurrent(ticket)) throw Error(rangeText.stale);
    if (ticket.shape && (plan.rows !== ticket.shape.rows || plan.width !== ticket.shape.columns))
      throw Error(rangePasteText.shape(ticket.shape.rows, ticket.shape.columns));
    const values = sqliteRangePastePlanValues(plan, ticket.page, ticket.rows, ticket.anchor);
    const columns = ticket.anchor.columns && plan.columns.map(name => ticket.page.columns.findIndex(column => column.name === name));
    if (plan.appendedRows) {
      if (!ticket.appendAtEnd || ticket.shape || ticket.page.hasMore !== false) throw Error(rangeText.outOfBounds);
      ticket.editor.pasteCells(ticket.anchor.row.id, ticket.anchor.column, values, columns, true);
    } else if (columns) ticket.editor.pasteCells(ticket.anchor.row.id, ticket.anchor.column, values, columns);
    else ticket.editor.pasteCells(ticket.anchor.row.id, ticket.anchor.column, values);
    if (rangeRef.current === ticket && editorRef.current === ticket.editor) closeRange(ticket);
  }
  useLayoutEffect(() => {
    valuesRef.current?.current(); statisticsRef.current?.current();
    if (inputRef.current?.duplicate) inputCurrent(inputRef.current);
    if (pasteRef.current) pasteCurrent(pasteRef.current);
    if (rangeRef.current) rangeCurrent(rangeRef.current);
    if (fillRef.current) fillCurrent(fillRef.current);
    filteredSelectRef.current?.intent.current();
    const find = findRef.current;
    // 新key完成提交后旧Portal已退场；退休授权只覆盖这一准确交接，不跨后续Modal复用。
    if (find && findOpen === find) delete find.retiringPreview;
    if (find && !findCurrent(find) && !find.staging) closeFind(find);
    const cell = rangeCellRef.current;
    if (cell && (!renderedEditor || !editRows.includes(cell.row) || cell.row.deleted || !renderedEditor.page.columns[cell.column] || renderedEditor.page.columns[cell.column].generated)) { rangeCellRef.current = undefined; setRangeCell(undefined); }
  });
  useEffect(() => useWorkspace.subscribe(() => { valuesRef.current?.current(); statisticsRef.current?.current(); cellFilterRef.current?.source.current(); filteredSelectRef.current?.intent.current(); if (fillRef.current) fillCurrent(fillRef.current); if (pasteRef.current) pasteCurrent(pasteRef.current); if (rangeRef.current) rangeCurrent(rangeRef.current); if (findRef.current) findCurrent(findRef.current); }), []);
  /** 常驻查找不占用DB会话；来源更换和外来模态留下永久失效标记，仅容许准确自己的预览。 */
  function findCurrent(ticket: FindInputTicket): boolean {
    if (findRef.current !== ticket || !ticket.valid) return false;
    const workspace = useWorkspace.getState();
    try {
      const dialogs = [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')];
      const ownModal = dialogs.length === 0 || dialogs.length === 1 && (!!dialogs[0].querySelector('[data-sqlite-find-preview="' + ticket.id + '"]') || !!ticket.retiringPreview && !!dialogs[0].querySelector('[data-sqlite-find-preview="' + ticket.retiringPreview + '"]'));
      const editor = ticket.editor;
      const sourceCurrent = editor
        ? editorRef.current === editor && editor.page === ticket.page && editor.view.rows === ticket.rows && editor.canEdit()
        : !editorRef.current && controller.pageCurrent(ticket.page) && latest.current.refreshVersion === ticket.refreshVersion &&
          layoutScopeRef.current?.current() && pasteProjectionRef.current === ticket.projectionKey && ticket.source.current();
      if (sourceCurrent && latest.current.active && workspace.settings.activeTabId === tab.id && !workspace.activeJobs[tab.id] && !inputRef.current && !pasteRef.current && !rangeRef.current && !previewRef.current && ownModal) return true;
    } catch { /* 原源不能确认时不接收线程结果或替换。 */ }
    ticket.valid = false; return false;
  }
  function canOpenFind(mode: 'find' | 'replace'): boolean {
    return available() && (editActionCurrent() || mode === 'find' && readFindReady && !editorRef.current);
  }
  /** 显式按钮、快捷键和原生菜单共用同一入口，不模拟隐藏控件或发起数据库读取。 */
  function openFind(mode: 'find' | 'replace' = 'find', column?: number): void {
    if (!canOpenFind(mode) || inputRef.current || previewRef.current || pasteRef.current || rangeRef.current) return;
    const previous = findRef.current;
    if (!previous || !findCurrent(previous)) {
      if (previous) closeFind(previous);
      if (!page) return;
      try {
        const editor = renderedEditor, base = { id: uid(), page, valid: true, preview: false, staging: false };
        let ticket: FindInputTicket;
        if (editor) ticket = { ...base, editor, rows: editor.view.rows };
        else {
          const visibleColumns = projection.map(column => column.index);
          const source = captureSqliteReadonlyFind(page, new Set(visibleColumns));
          ticket = { ...base, source, rows: source.rows, refreshVersion, projectionKey: pasteProjection, visibleColumns };
          setValidation('');
        }
        findRef.current = ticket; setFindOpen(ticket); setFindHit(undefined); setFindPreview(false);
      } catch (reason) { setValidation(errorMessage(reason)); return; }
    }
    setFindFocus(value => ({ id: value.id + 1, mode, column }));
  }
  /** 用原字段键映射当前可见列，隐藏、重排或换页后的旧菜单不能选中另一列。 */
  function findColumn(key: string): void {
    const column = projection.find(item => page?.result.columns[item.index]?.key === key);
    if (column) openFind('find', column.index);
  }
  /** 原面板关闭和旧cleanup只能清除自己的票据，不能清后来新source或已有数据草稿。 */
  function closeFind(ticket: FindInputTicket): void {
    if (findRef.current !== ticket) return;
    ticket.valid = false; findRef.current = null; setFindOpen(null); setFindPreview(false); setFindHit(undefined); setFindHighlights(undefined);
  }
  /** 输入修订仅清原面板命中，旧面板不能清继任来源的高亮。 */
  function clearFindHit(ticket: FindInputTicket): void { if (findRef.current === ticket) setFindHit(undefined); }
  /** 预览阶段同步登记，实际执行还必须核唯一准确DOM标记。 */
  function findPreviewChanged(ticket: FindInputTicket, opened: boolean): void {
    if (findRef.current !== ticket) return;
    ticket.preview = opened; setFindPreview(opened);
  }
  const matchRowsRef = useRef<GridMatchRowsAction<string>>(null);
  const readMatchRowsRef = useRef<GridMatchRowsAction<number>>(null);
  /** 查找仍持有同一页才交给网格；只读行索引来自捕获的原页，沿用原勾选接纳。 */
  function changeFindMatches(ticket: FindInputTicket, matches: ReadonlySet<string>, checked: boolean): void {
    if (!findCurrent(ticket) || ticket.preview) return;
    if (ticket.editor) { matchRowsRef.current?.(matches, checked); return; }
    const indices = new Set<number>();
    for (const id of matches) {
      const index = Number(id);
      if (ticket.rows[index]?.id !== id) return;
      indices.add(index);
    }
    readMatchRowsRef.current?.(indices, checked);
  }
  /** 只向准确原行原列发导航请求，由Grid真实虚拟滚动和活动格API定位。 */
  function jumpFind(ticket: FindInputTicket, rowId: string, column: number, focus = true, range?: { start: number; end: number }): void {
    if (!findCurrent(ticket) || ticket.preview || !Number.isInteger(column) || column < 0 || column >= ticket.page.columns.length) return;
    const row = ticket.rows.find(row => row.id === rowId); if (!row || row.deleted) return;
    if (ticket.editor) layout.reveal(ticket.page.columns[column].name);
    else if (!ticket.visibleColumns.includes(column)) return;
    setFindHit({ id: uid(), page: ticket.page, rows: ticket.rows, row, column, focus, ...(range ? { range: { ...range } } : {}) });
  }
  /** Opaque计划只消费一次；成功整批暂存后签新来源，输入seed不提供任何执行或目标授权。 */
  function stageFind(ticket: FindInputTicket, plan: SqliteTextReplacementPlan, continuation?: SqliteTableFindSeed): boolean {
    const dialogs = [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')];
    if (!ticket.editor || !findCurrent(ticket) || !ticket.preview || dialogs.length !== 1 || !dialogs[0].querySelector('[data-sqlite-find-preview="' + ticket.id + '"]')) throw Error(findText.stale);
    const patches = sqliteTextReplacementPlanValues(plan, ticket.page, ticket.rows); ticket.staging = true;
    try {
      ticket.editor.replaceTextCells(patches);
      if (findRef.current !== ticket || editorRef.current !== ticket.editor || ticket.editor.page !== ticket.page || !ticket.editor.canEdit() || !latest.current.active || useWorkspace.getState().settings.activeTabId !== tab.id) return false;
      ticket.valid = false;
      const next: FindInputTicket = { id: uid(), editor: ticket.editor, page: ticket.page, rows: ticket.editor.view.rows, valid: true, preview: false, staging: false, retiringPreview: ticket.id, ...(continuation ? { seed: continuation } : {}) };
      findRef.current = next; setFindOpen(next); setFindPreview(false); setFindHit(undefined); setFindFocus(value => ({ id: value.id + 1, mode: continuation?.mode ?? 'replace' })); return true;
    } finally { ticket.staging = false; }
  }
  /** 组合输入、重复键与外来Modal不接管；输入只进入查找栏，不进入单元格编辑器。 */
  function findKey(event: ReactKeyboardEvent<HTMLDivElement>): void {
    const key = event.key.toLowerCase(), mode = key === 'h' ? 'replace' : 'find';
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229 || event.repeat || !event.ctrlKey && !event.metaKey || event.altKey || !['f', 'h'].includes(key) || !canOpenFind(mode)) return;
    event.preventDefault(); event.stopPropagation(); openFind(mode);
  }
  const checkedCount = checkedRows && checkedRows.editor === renderedEditor && checkedRows.capture.page === page && checkedRows.capture.rows === editRows ? checkedRows.capture.selected.length : 0;
  const findCheckedRows = useMemo((): SqliteFindRowScope | null => {
    if (!findOpen) return null;
    if (findOpen.editor) {
      const owner = checkedRows;
      if (!owner || owner.editor !== findOpen.editor || owner.capture.page !== findOpen.page || owner.capture.rows !== findOpen.rows) return null;
      // 查找面板自己校验预览模态，勾选凭据只负责原行与选择代次。
      return { ids: Object.freeze(owner.capture.selected.map(row => row.id)),
        isCurrent: () => checkedRef.current === owner && owner.capture.selectionCurrent() };
    }
    const owner = checkedReadRows;
    if (!owner || owner.selection.scope !== findOpen.page || owner.selection.rows !== findOpen.page.result.rows) return null;
    return { ids: Object.freeze([...owner.selection.indices].map(index => String(index))),
      isCurrent: () => checkedReadRef.current === owner };
  }, [findOpen, checkedRows, checkedReadRows]);
  const changes = renderedEditor?.changes ?? [], counts = { insert: changes.filter(change => change.kind === 'insert').length, update: changes.filter(change => change.kind === 'update').length, delete: changes.filter(change => change.kind === 'delete').length };
  const editBlocked = !!templateDialog || !active || externalBusy || !editView?.valid || editView.unknown || drafts.unknown || !!cellInput || !!pasteOpen || !!rangeOpen || !!fillOpen || !!filteredSelectOpen || findPreview;
  /** 等浏览页交给原编辑器之后，再用和表页菜单相同的粘贴票据打开字段映射。 */
  useEffect(() => {
    if (!stagedDraftTransfer || !active || view.busy || externalBusy || document.querySelector(appModalSelector)) return;
    if (invalidTarget || (!page && view.error) || (page && page.edit?.kind !== 'editable')) {
      stagedDraftTransfer.finish(postgresRecordTransferZh.targetPicker.unavailable);
      return;
    }
    if (!editBlocked && !previewOpen && !tableImport && !fullExport && !exportData && editActionCurrent() &&
        available() && !pasteRef.current && !rangeRef.current && !inputRef.current && !previewRef.current &&
        stagedDraftTransfer.finish()) openPaste(undefined, stagedDraftTransfer.source);
  });
  const canDiscardCurrentRow = !editBlocked && !editView?.busy && !previewOpen &&
    renderedEditor?.canDiscardRow(editRows.find(item => item.id === selectedRow));
  const headerSort: SqliteHeaderSort = page ? sqliteHeaderSortToGrid(applied.current.sort, page) : [];
  const shownQuery = applied.current;
  const editableQuery = useMemo(() => pausedFilters ? { ...shownQuery, filters: pausedFilters } : shownQuery, [pausedFilters, shownQuery]);
  const draftChanged = useMemo(() => conditions && (!!pendingPresetLayout || sqliteTableDraftChanged(editableQuery, { connectionId: tab.connectionId, database: tab.database, table: tab.table }, limit, mode, filters, sort)), [conditions, pendingPresetLayout, editableQuery, tab.connectionId, tab.database, tab.table, limit, mode, filters, sort]);
  const filterActionsDisabled = (!page && !view.error) || !active || invalidTarget || view.busy || externalBusy ||
    restoredDraftView || drafts.busy || !!cellInput;
  const draftActionsDisabled = !active || invalidTarget || view.busy || externalBusy;
  const fieldOptions = (page?.columns ?? view.columns).map((column, index) => <option key={index} value={column.name}>{column.name} · {column.declaredType || text.dynamic}</option>);
  const cellFilterReady = !!cellFilterOwner && cellFilterRef.current === cellFilterOwner && cellFilterOwner.source.current();
  const checkedFilterReady = cellFilterReady && (renderedEditor ? !!checkedCount : !!checkedReadRows && checkedReadRows.selection.scope === page && checkedReadRows.selection.columns === displayColumns && !!checkedReadRows.selection.indices.size);
  const exportChecksReady = !!page && active && !view.busy && !externalBusy && !drafts.protected && !drafts.busy
    && !drafts.unknown && !cellInput && !exportData && controller.pageCurrent(page);
  const toggleRowId = rowIdAction();
  const readCheckedCount = checkedReadRows && checkedReadRows.selection.scope === page && checkedReadRows.selection.columns === displayColumns ? checkedReadRows.selection.indices.size : 0;
  const tableTransferCount = renderedEditor ? checkedCount : readCheckedCount;
  const refreshDisabled = !active || invalidTarget || !!exportData || openingPreset || externalBusy && !view.busy;
  const visibleFind = findOpen?.valid && active && findOpen.page === page &&
    (findOpen.editor ? findOpen.rows === editView?.rows : findOpen.projectionKey === pasteProjection) ? findOpen : undefined;
  const visibleFindHighlights = visibleFind && findHighlights?.owner === visibleFind.id ? findHighlights.marks : undefined;
  const visibleFieldFind = visibleFind ? fieldFindDisplay : undefined;
  const readFindTarget = useMemo<GridFindTarget | undefined>(() => {
    if (visibleFind?.source && visibleFieldFind?.current) return visibleFieldFind.current;
    if (!visibleFind?.source || !findHit || findHit.rows !== visibleFind.rows || findHit.row.index === undefined) return;
    return { row: findHit.row.index, key: visibleFind.page.result.columns[findHit.column].key, focus: findHit.focus };
  }, [visibleFind, visibleFieldFind?.current, findHit]);
  const readFindMarks = useMemo(() => {
    if (!visibleFind?.source) return;
    if (visibleFieldFind?.marks) return new Set([...visibleFieldFind.marks].map(key => '-1:' + key));
    if (!visibleFindHighlights) return;
    return new Set([...visibleFindHighlights].flatMap(([id, columns]) =>
      [...columns].map(column => id + ':' + visibleFind.page.result.columns[column].key)));
  }, [visibleFind, visibleFieldFind?.marks, visibleFindHighlights]);
  /** 刷新使用已应用条件及原偏移，避免把尚未提交的筛选或排序草稿带入读取。 */
  function refreshTable() {
    if (refreshDisabled) return;
    if (presetNeedsOpen) {
      if (available() && prepareRead(available)) void openPresetPage();
    } else read(page?.offset ?? 0);
  }

  return <div className="workspace-tab table-tab sqlite-table-tab" data-table-find-scope onKeyDownCapture={findKey} onKeyDown={event => {
    if (!refreshDisabled && tableRefreshShortcut(event)) refreshTable();
    if (available() && !view.busy && !externalBusy && tableObjectQueryShortcut(event)) openTableObjectQuery(tab, version);
  }} aria-label={text.title} data-readonly={editView ? 'false' : 'true'}>
    {related && <p role="status">{related.current() ? relatedText.scope(related.relation.parentTable, related.relation.childColumns) : relatedText.expired}</p>}{related?.current() && <p>{relatedText.keys(related.relation.parentColumns, related.relation.values)}</p>}
    <div className="context-bar"><span className="connection-dot" style={{ background: profile?.color }}/><strong>{profile?.name ?? tab.connectionId}</strong><span>/</span><span>{tab.database}</span><span>/</span><strong>{tab.table}</strong><span className="grow"/><span className="tag">SQLite · {text.title}</span></div>
    {/* 只展示放得下的完整操作，其余沿原菜单回调展开，不让应用根容器被横向撑开。 */}
    <AdaptiveToolbar className="toolbar" ariaLabel={text.toolbar} moreLabel={navigationZh.more}
      moreDisabled={(!page && !(view.error && (pausedFilters || applied.current.filters.length))) || !active || invalidTarget || view.busy || externalBusy}
      contextKey={JSON.stringify([tab.id, version, refreshVersion, page?.schemaKey, page?.offset, editView?.page.edit?.kind === 'editable' ? editView.page.edit.snapshotId : undefined, drafts.changes, view.busy, externalBusy, !!editView?.dirty, checkedRows?.id, rangeCell?.row.id, rangeCell?.column, cellFilterOwner?.id, checkedReadRows?.id])}
      isCurrent={() => page ? available() && (controller.pageCurrent(page) || editActionCurrent()) : appliedFilterCurrent(shownQuery)}
      items={[
        { key: 'refresh', content: (<button data-table-refresh title={navigationZh.tableRefreshShortcut} disabled={refreshDisabled} onClick={refreshTable}>{presetNeedsOpen ? presetText.retryOpen : text.refresh}</button>) },
        { key: 'pause-filter', content: <button type="button" title={tableFilterEnabledZh.pauseAppliedHint}
          disabled={filterActionsDisabled || !(pausedFilters || shownQuery.filters.some(rule => rule.enabled !== false))}
          onClick={toggleFilterPause}>{pausedFilters ? tableFilterEnabledZh.resume : tableFilterEnabledZh.pause}</button> },
        { key: 'clear-filter', content: <button type="button" disabled={filterActionsDisabled || !(pausedFilters || shownQuery.filters.length)}
          onClick={clearTableFilters}>{tableFilterEnabledZh.clear}</button> },
        { key: 'column-chooser', content: <button type="button" disabled={columnChooserBlocked} {...columnChooser.toggleProps}>{tableColumnChooserZh.title}</button> },
        { key: 'read-history', content: <button type="button" disabled={!active || view.busy || externalBusy} {...readHistory.toggleProps}>{tableReadHistoryZh.title}</button> },
        { key: 'stop', content: (<button aria-label={text.stop} disabled={!view.busy} onClick={() => void controller.stop()}>{text.stop}</button>) },
        { key: 'conditions', content: (<button aria-expanded={conditions && !presetNeedsOpen} disabled={presetNeedsOpen} onClick={() => setConditions(value => !value)}>{text.conditions}</button>) },
        ...(!related && page?.target.kind === 'table' && renderedEditor ? [{ key: 'filtered-update', content: <button type="button" aria-label={filteredUpdateText.entry}
          disabled={!filteredWriteReady('update')} onClick={() => openFilteredWrite('update')}>{filteredUpdateText.entry}</button> },
        { key: 'filtered-delete', content: <button type="button" aria-label={filteredDeleteText.entry}
          disabled={!filteredWriteReady('delete')} onClick={() => openFilteredWrite('delete')}>{filteredDeleteText.entry}</button> }] : []),
        ...(page?.target.kind === 'table' ? [{ key: 'import', content: (<button aria-label={importText.entry} title={editView?.dirty || editView?.busy || editView?.unknown || externalBusy ? importText.busyDraft : undefined} disabled={!active || invalidTarget || view.busy || externalBusy || !!fullExport || !!exportData || !!tableImport || drafts.dirty || drafts.busy || !!editView?.unknown || !!cellInput || !!previewOpen} onClick={() => openImport()}>{importText.entry}</button>) }] : []),
        ...(profile?.dialect === 'sqlite' && !profile.sqlite.readOnly && page?.target.kind === 'table' ? [
          ...(hasPostgresSource ? [{ family: 'postgresql' as const, title: postgresSqliteImportZh.title }] : []),
          ...(hasMysqlSource ? [{ family: 'mysql' as const, title: mysqlSqliteImportZh.title }] : []),
        ].map(({ family, title }) => ({
          key: 'import-' + family, content: <button type="button" aria-label={title}
            disabled={!active || invalidTarget || view.busy || externalBusy || !!fullExport || !!exportData || !!tableImport ||
              drafts.dirty || drafts.busy || !!editView?.unknown || !!cellInput || !!previewOpen}
            onClick={() => openImport(family)}>{title}</button>,
        })) : []),
        ...(onCopyTable && !related && page?.target.kind === 'table' ? [{ key: 'copy-table', content: (
          <button aria-label={copyText.copyTitle} disabled={!active || invalidTarget || view.busy || externalBusy || drafts.dirty || drafts.busy || !!editView?.unknown || !!cellInput || !!previewOpen || !!tableImport || !!fullExport || !!exportData}
            onClick={() => { if (available() && controller.pageCurrent(page) && !drafts.dirty && !editorRef.current?.busy && !editorRef.current?.view.unknown) onCopyTable(); }}>{copyText.copyTitle}</button>) }] : []),
        { key: 'export-page', content: (<button aria-label={text.export} disabled={!page || view.busy || externalBusy} onClick={exportPage}>{text.export}</button>) },
        { key: 'export-all', content: (<button aria-label={exportText.entry} disabled={!page || view.busy || externalBusy || !!fullExport} onClick={openAllExport}>{exportText.entry}</button>) },
        { key: 'columns', content: (<button aria-label={layoutText.entry} disabled={!page || !layoutView.ready || !layoutSourceCurrent()} onClick={() => { if (layoutUiCurrent()) setLayoutDialog({ scope: layoutScope, preferences: layout.view.preferences, dirty: layout.view.dirty }); }}>{layoutText.entry}{layoutView.dirty ? " *" : ""}</button>) },
      ]}
      more={page ? <><ActionMenuSection label={cellFilterText.group}><button disabled={!cellFilterReady} title={cellFilterReady && cellFilterOwner ? cellFilterText.target(cellFilterOwner.source.column) : cellFilterReason || cellFilterText.unavailable} onClick={() => appendCellFilter(false)}>{cellFilterText.equal}</button><button disabled={!cellFilterReady} title={cellFilterReady && cellFilterOwner ? cellFilterText.target(cellFilterOwner.source.column) : cellFilterReason || cellFilterText.unavailable} onClick={() => appendCellFilter(true)}>{cellFilterText.exclude}</button><button disabled={!checkedFilterReady} title={checkedFilterReady ? cellFilterText.checkedHint : cellFilterText.checkedUnavailable} onClick={() => appendCheckedFilter(false)}>{cellFilterText.includeChecked}</button><button disabled={!checkedFilterReady} title={checkedFilterReady ? cellFilterText.checkedHint : cellFilterText.checkedUnavailable} onClick={() => appendCheckedFilter(true)}>{cellFilterText.excludeChecked}</button>
        {(renderedEditor ? checkedCount : readCheckedCount) === 2 && tableCheckedBoundsOptions.map(({ label, outside }) => <button key={label} type="button"
          title={selectedFilterText.checkedBoundsHint} disabled={!checkedFilterReady} onClick={() => stageCheckedBounds(outside)}>{label}</button>)}
      </ActionMenuSection>{editView && <ActionMenuSection label={tableToolbarZh.editing}>
        {gridQuickValueKinds.map(kind => <button key={kind} type="button" title={quickValueText[`${kind}Hint`]}
          disabled={!canSetQuickValue(kind)} onClick={() => setQuickValue(kind)}>{quickValueText[kind]}</button>)}
        <button aria-label={batchText.entry} disabled={editBlocked || !checkedCount || !!previewOpen || !!tableImport || !!fullExport || !!exportData} onClick={() => openFill('records')}>{batchText.entry}</button><button aria-label={fillText.entry} disabled={editBlocked || !checkedCount || !!previewOpen || !!tableImport || !!fullExport || !!exportData} onClick={() => openFill()}>{fillText.entry}</button><button aria-label={editText.duplicateEntry} disabled={editBlocked || !selectedRow || editRows.find(row => row.id === selectedRow)?.deleted || !!previewOpen || !!tableImport || !!fullExport || !!exportData} onClick={duplicateRow}>{editText.duplicateEntry}</button><button aria-label={editText.removeSelected} title={editText.removeSelectedCount(checkedCount)} disabled={editBlocked || !checkedCount || !!previewOpen || !!tableImport || !!fullExport || !!exportData} onClick={removeCheckedRows}>{editText.removeSelected}（{checkedCount}）</button></ActionMenuSection>}<ActionMenuSection label={tableToolbarZh.transfer}>{editView && <button disabled={editBlocked || !rangeCell || !!previewOpen || !!tableImport || !!fullExport || !!exportData} onClick={() => openRange()}>{rangeText.entry}</button>}{editView && <button disabled={editBlocked || !!previewOpen || !!tableImport || !!fullExport || !!exportData} onClick={() => openPaste()}>{clipboardText.paste}</button>}
      {editView && <button disabled={editBlocked || !transferEngine || !!previewOpen || !!tableImport || !!fullExport || !!exportData} onClick={() => { if (transferSnapshot) openPaste(undefined, stagedRecordTransferInput(transferSnapshot)); }}>{transferEngine ? transferEntry(transferEngine) : transferText.emptyEntry}</button>}
      <button aria-label={transferText.tableCapture} title={transferText.tableCapture} disabled={!active || !page || page.target.kind !== 'table' || !page.storageTypes || !tableTransferCount || invalidTarget || view.busy || externalBusy || drafts.dirty || drafts.busy || drafts.unknown || !!editView?.unknown || !!cellInput || !!previewOpen || !!tableImport || !!fullExport || !!exportData} onClick={stageSqliteTableTransfer}>{transferText.tableCapture}</button></ActionMenuSection><ActionMenuSection label={tableToolbarZh.display}><button type="button" className={showGridImages ? 'selected' : undefined} aria-pressed={showGridImages} disabled={!page || view.busy || externalBusy} onClick={() => setShowGridImages(value => !value)}>{gridImageText.gridImages}</button><button type="button" disabled={!page || view.busy || externalBusy} onClick={() => setShowFieldType(value => !value)}>{showFieldType ? headerText.hideType : headerText.showType}</button>{toggleRowId && <button type="button" disabled={view.busy || externalBusy} onClick={toggleRowId.run}>{toggleRowId.label}</button>}{page?.target.kind === 'table' && <button disabled={!active || view.busy || externalBusy || !!cellInput || !!previewOpen || !!editView?.busy || !!editView?.unknown || (editView ? !selectedRow : !detailSelection)} title={referenceText.choose} onClick={() => openReference()}>{referenceText.entry}</button>}{page?.target.kind === 'table' && <button disabled={!active || view.busy || externalBusy || !!cellInput || !!previewOpen || !!editView?.busy || !!editView?.unknown || (editView ? !selectedRow || editRows.find(row => row.id === selectedRow)?.index === undefined : !detailSelection)} title={incomingText.choose} onClick={() => openReference('incoming')}>{incomingText.entry}</button>}{page?.target.kind === 'table' && <button disabled={!active || view.busy || externalBusy || !!cellInput || !!previewOpen || !!editView?.busy || !!editView?.unknown || (editView ? !selectedRow || editRows.find(row => row.id === selectedRow)?.index === undefined : !detailSelection)} title={incomingText.choose} onClick={() => openReference('relations')}>{relationText.entry}</button>}{editView && <button disabled={editBlocked || !selectedRow || !!cellInput || !!previewOpen} onClick={() => openReference('choose')}>{referenceText.choiceEntry}</button>}{detailPage && <button disabled={!detailSelection || detailSelection.binding !== detailBinding} title={detailText.sqliteChoose} onClick={() => showRowDetail()}>{detailText.open}</button>}<button aria-label={statisticsText.entry} disabled={!active || invalidTarget || view.busy || externalBusy} onClick={() => openStatistics()}>{statisticsText.entry}</button><button aria-label={findText.entry} disabled={editView ? editBlocked : !readFindReady} onClick={() => openFind()}>{findText.entry}</button>{editView && <button aria-label={findText.replaceEntry} disabled={editBlocked} onClick={() => openFind('replace')}>{findText.replaceEntry}</button>}</ActionMenuSection><ActionMenuSection label={tableToolbarZh.generate}><button aria-label={sqliteZh.selectQuery} title={objectQueryShortcutLabel()} aria-keyshortcuts={objectQueryKeyShortcuts()} disabled={invalidTarget || view.busy || externalBusy} onClick={() => { if (available()) openTableObjectQuery(tab, version); }}>{sqliteZh.selectQuery}</button><button aria-label={filteredSelectText.entry} disabled={!filteredSelectReady()} onClick={openFilteredSelect}>{filteredSelectText.entry}</button><button disabled={!active || invalidTarget || view.busy || externalBusy} onClick={() => { if (available() && controller.pageCurrent(page)) void openSqliteSchemaScript(tab.connectionId, page.target.database, { name: page.target.table, kind: page.target.kind }, () => controller.pageCurrent(page) && latest.current.refreshVersion === refreshVersion); }}>{sqliteZh.structureScript}</button></ActionMenuSection><ActionMenuSection label={tableToolbarZh.structure}>{page.target.kind === 'table' && <><button aria-label={diagramText.entry} disabled={drafts.dirty || drafts.busy || !!editView?.unknown || !!cellInput || !!previewOpen || !!tableImport || !!fullExport || !!exportData} onClick={openDiagram}>{diagramText.entry}</button>{onRename && <button aria-label={sqliteTableRenameZh.entry} disabled={drafts.dirty || drafts.busy || !!editView?.unknown || !!cellInput || !!previewOpen || !!tableImport || !!fullExport || !!exportData} onClick={() => { if (available() && controller.pageCurrent(page) && !drafts.dirty && !editorRef.current?.busy && !editorRef.current?.view.unknown) onRename(); }}>{sqliteTableRenameZh.entry}</button>}{onIndexes && <button aria-label={sqliteIndexesZh.entry} disabled={drafts.dirty || drafts.busy || !!editView?.unknown || !!cellInput || !!previewOpen || !!tableImport || !!fullExport || !!exportData} onClick={() => { if (available() && controller.pageCurrent(page) && !drafts.dirty && !editorRef.current?.busy && !editorRef.current?.view.unknown) onIndexes(); }}>{sqliteIndexesZh.entry}</button>}{onSqliteTableRebuild && tab.database === 'main' && <button aria-label={sqliteTableRebuildZh.entry} disabled={drafts.dirty || drafts.busy || !!editView?.unknown || !!cellInput || !!previewOpen || !!tableImport || !!fullExport || !!exportData} onClick={() => { if (available() && controller.pageCurrent(page) && tab.database === 'main' && typeof tab.table === 'string' && !drafts.dirty && !editorRef.current?.busy && !editorRef.current?.view.unknown) onSqliteTableRebuild({ connectionId: tab.connectionId, database: 'main', table: tab.table }); }}>{sqliteTableRebuildZh.entry}</button>}{onColumns && <button aria-label={sqliteColumnsZh.entry} disabled={drafts.dirty || drafts.busy || !!editView?.unknown || !!cellInput || !!previewOpen || !!tableImport || !!fullExport || !!exportData} onClick={() => { if (available() && controller.pageCurrent(page) && !drafts.dirty && !editorRef.current?.busy && !editorRef.current?.view.unknown) onColumns(); }}>{sqliteColumnsZh.entry}</button>}</>}{page.target.kind === 'view' && onObject && <button aria-label={sqliteObjectsZh.editDefinition} disabled={drafts.dirty || drafts.busy || !!editView?.unknown || !!cellInput || !!previewOpen || !!tableImport || !!fullExport || !!exportData} onClick={() => { if (available() && controller.pageCurrent(page) && !drafts.dirty && !editorRef.current?.busy && !editorRef.current?.view.unknown) onObject('replace'); }}>{sqliteObjectsZh.editDefinition}</button>}</ActionMenuSection>{onMaintenance && page.target.kind === 'table' && <ActionMenuSection label={sqliteTableMaintenanceZh.dangerGroup}>{(['clear', 'drop'] as const).map(action => <button key={action} aria-label={action === 'clear' ? sqliteTableMaintenanceZh.clearEntry : sqliteTableMaintenanceZh.dropEntry} disabled={drafts.dirty || drafts.busy || !!editView?.unknown || !!cellInput || !!previewOpen || !!tableImport || !!fullExport || !!exportData} onClick={() => { if (available() && controller.pageCurrent(page) && !drafts.dirty && !editorRef.current?.busy && !editorRef.current?.view.unknown) onMaintenance(action); }}>{action === 'clear' ? sqliteTableMaintenanceZh.clearEntry : sqliteTableMaintenanceZh.dropEntry}</button>)}</ActionMenuSection>}{page.target.kind === 'view' && onObject && <ActionMenuSection label={sqliteTableMaintenanceZh.dangerGroup}><button aria-label={sqliteObjectsZh.dropView} disabled={drafts.dirty || drafts.busy || !!editView?.unknown || !!cellInput || !!previewOpen || !!tableImport || !!fullExport || !!exportData} onClick={() => { if (available() && controller.pageCurrent(page) && !drafts.dirty && !editorRef.current?.busy && !editorRef.current?.view.unknown) onObject('drop'); }}>{sqliteObjectsZh.dropView}</button></ActionMenuSection>}</> : null}/>
    {/* 筛选、网格及草稿独立滚动，分页栏保持在滚动区域外。 */}
    <div className="sqlite-browse-body">
    {layoutView.fromPreset && <span className="sqlite-browse-hint">{presetText.layoutApplied}</span>}
    <p className="sqlite-browse-hint" title={text.headerHint}>{editView ? editText.editable : page?.edit?.kind === 'readonly' ? page.edit.reason : text.readonly}</p>
    {conditions && !presetNeedsOpen && <div className="sqlite-browse-conditions"><p className="muted small">{text.typesHint}</p>
      <div className="sqlite-browse-draft-actions" role="group" aria-label={text.draftActions} title={text.draftActionsHint}>
        <button disabled={draftActionsDisabled || !filters.length} onClick={() => changeConditionDraft('filters')}>{text.clearFilterDraft}</button>
        <button disabled={draftActionsDisabled || !sort.length} onClick={() => changeConditionDraft('sort')}>{text.clearSortDraft}</button>
        <button disabled={draftActionsDisabled || !page || !draftChanged} onClick={() => changeConditionDraft('restore')}>{text.restoreAppliedDraft}</button>
        {draftChanged && <span className="muted small" role="status">{text.draftPending}</span>}{pendingPresetLayout && <span className="muted small">{presetText.layoutPending}</span>}
      </div><button disabled={!page || !active || invalidTarget || view.busy || externalBusy} onClick={() => { if (editRender.current === editRenderTicket && presetCurrent()) setPresetsVisible(value => !value); }}>{presetText.entry}</button><button disabled={!page || !active || invalidTarget || view.busy || externalBusy} onClick={() => openValues()}>{valuesText.entry}</button>{presetsVisible && page && <SqliteTablePresetPanel key={presetScope.id} scope={presetScope} target={{ connectionId: tab.connectionId, database: 'main', table: page.target.table }} columns={names} draftKey={JSON.stringify([limit, mode, filters, sort])} current={presetCurrent} configuration={presetConfiguration} layout={layoutView.ready && !layoutView.pending ? layoutView.preferences : undefined} onLoad={loadPreset}/>}
      <div onKeyDown={event => {
        if (!view.busy && !externalBusy && available() && tableApplyShortcut(event)) apply();
      }}><SqliteTableFilters names={names} filters={filters} mode={mode} disabled={!active || invalidTarget || view.busy || externalBusy} current={() => editRender.current === editRenderTicket && available() && !view.busy && latest.current.refreshVersion === refreshVersion} id={uid} onFilters={setFilters} onMode={setMode} onApplyInput={apply} focusId={filterFocusId}
        onFocusHandled={id => setFilterFocusId(current => current === id ? undefined : current)}/>
      <fieldset aria-label={text.sorts}><legend>{text.sorts}</legend><button disabled={!names.length || sort.length >= sqliteTableBrowseLimits.sorts || sort.length >= names.length} onClick={() => setSort(values => { if (values.length >= sqliteTableBrowseLimits.sorts) return values; const column = names.find(name => !values.some(value => value.column === name)); return column ? [...values, { id: uid(), column, direction: 'asc' }] : values; })}>{text.addSort}</button>{sort.map((rule, index) => <div className="sqlite-browse-rule" key={rule.id}><span>{index + 1}</span><select aria-label={text.sortColumn(index + 1)} value={rule.column} onChange={event => setSort(values => values.map(value => value.id === rule.id ? { ...value, column: event.target.value } : value))}>{view.columns.map((column, columnIndex) => <option key={columnIndex} value={column.name} disabled={sort.some(value => value.id !== rule.id && value.column === column.name)}>{column.name}</option>)}</select><select aria-label={text.sortDirection(index + 1)} value={rule.direction} onChange={event => setSort(values => values.map(value => value.id === rule.id ? { ...value, direction: event.target.value as 'asc' | 'desc' } : value))}><option value="asc">{text.ascending}</option><option value="desc">{text.descending}</option></select><button aria-label={text.up(index + 1)} disabled={index === 0} onClick={() => moveSort(index, -1)}>↑</button><button aria-label={text.down(index + 1)} disabled={index === sort.length - 1} onClick={() => moveSort(index, 1)}>↓</button><button aria-label={text.removeSort(index + 1)} onClick={() => setSort(values => values.filter(value => value.id !== rule.id))}>×</button></div>)}</fieldset>
      <label>{text.limit}<input aria-label={text.limit} type="number" min={1} max={sqliteTableBrowseLimits.pageSize} value={limit} onChange={event => setLimit(Number(event.target.value))}/></label><button className="primary" disabled={!active || invalidTarget || externalBusy && !view.busy} onClick={apply}>{text.apply}</button></div></div>}
    {findOpen && <SqliteTableFindPanel fieldColumns={displayColumns} onFieldDisplay={setFieldFindDisplay} key={findOpen.id} page={findOpen.page} rows={findOpen.rows} visibleColumns={findOpen.visibleColumns} checkedRows={findCheckedRows} seed={findOpen.seed} previewOwner={findOpen.id} focusRequest={findFocus} onHighlights={setFindHighlights} isCurrent={() => findCurrent(findOpen)} onMatchRows={(matches, checked) => changeFindMatches(findOpen, matches, checked)} onJump={(rowId, column, focus, range) => jumpFind(findOpen, rowId, column, focus, range)} onStage={(plan, seed) => stageFind(findOpen, plan, seed)} onClearHit={() => clearFindHit(findOpen)} onPreviewChange={opened => findPreviewChanged(findOpen, opened)} onClose={() => closeFind(findOpen)} onStageFilter={rule => {
      const operator = rule.operator === 'IS NULL' ? 'isNull' : rule.operator === 'TEXT EQUALS' ? 'textEquals' :
        rule.operator === 'STARTS WITH' ? 'startsWith' : rule.operator === 'ENDS WITH' ? 'endsWith' : 'contains';
      appendFilterDraft(() => ({ id: uid(), column: rule.column, operator, kind: 'text', value: rule.value ?? '' }),
        () => editRender.current === editRenderTicket && findCurrent(findOpen) && !findOpen.preview);
    }}/>}
    {restoredDraftView && <div role="status" className="sqlite-browse-hint"><strong>{draftFileText.restored}</strong><button onClick={() => read(0)} disabled={view.busy || externalBusy || !!cellInput || !!previewOpen}>{draftFileText.leave}</button></div>}
    <ErrorBox message={invalidTarget ? text.unsupported : validation || view.error}/>
    <div className="table-column-chooser-layout">
    <TableColumnChooser chooser={columnChooser} preferences={layoutView.preferences} disabled={columnChooserBlocked} apply={applyColumnChooser}/>
    <div className="sqlite-browse-result" style={{ '--sqlite-data-row-height': `${Math.min(readGridRowHeight(layoutView.preferences.rowHeight), 56)}px` } as CSSProperties}>{view.busy || openingPreset ? <div className="empty"><Spinner text={view.stopping ? text.stopping : openingPreset && !view.busy ? presetText.opening : text.loading}/></div> : page && editView && editView.page === page ? <SqliteTableEditGrid onChooseReference={(row, column) => openReference('choose', { row, column })} showGridImages={showGridImages} onFindColumn={findColumn} columnValueOptions={columnValueOptions} onColumnStatistics={openColumnStatistics} onFilterColumn={filters.length < sqliteTableBrowseLimits.filters ? stageColumnFilter : undefined} matchRowsRef={matchRowsRef} showFieldType={showFieldType} showRowId={showRowId} onShowFieldTypeChange={setShowFieldType} rowHeight={layoutView.preferences.rowHeight} onRowHeightChange={layoutView.ready && !layoutView.pending ? resizeRowHeight : undefined} page={page} rows={editView.rows} projection={projection} freezeColumns={headerFreeze} columnVisibility={columnVisibility} onColumnReorder={reorderTableColumns} onColumnResize={resizeLayout} fitSource={columnFitSource} disabled={editBlocked || !layoutView.ready} selected={selectedRow} initialCheckedRows={renderedEditor ? drafts.checkedIds(renderedEditor) : undefined} isCurrent={() => editActionCurrent(false) && !!renderedEditor?.canEdit()} onSelect={selectEditRow} onEdit={editRow} onPaste={openRange} onEmptyPaste={!restoredDraftView && !page.result.truncated ? data => openPaste(data) : undefined} recordActions={{ add: addRow, remove: { allowed: canRemoveRow, run: removeRow } }} onActiveCell={selectPasteCell} onQuickValue={setQuickValueAt} cellDraftAction={cellDraftAction} onFillRange={fillGridRange} onExportRange={exportGridRange} onFilterTableRange={{ members: appendEditRangeFilter, bounds: (range, current) => captureRangeBounds(range, Number(range.keys[0].slice(1)), current) }} onFilterCell={selectEditFilterCell} cellMenuFilters={(row, column) => menuFilters(row.index, column, row)} findHit={findHit} fieldFind={visibleFieldFind} findHighlights={visibleFindHighlights} sort={headerSort} onSortChange={sortFromHeader} onCheckedRows={selectCheckedRows} onOpenRowSql={(kind, sql) => { if (available()) openRowSqlDraft(page.target, kind, sql); }}/> : page ? <div className="query-result-with-details"><div className="query-result-grid"><ResultsGrid zoomable preserveCheckedRowsOnColumnLayout showGridImages={showGridImages} columnNameDialect="sqlite" sqliteRowIds={showRowId ? page.rowIds : undefined} onFindColumn={findColumn} columnValueOptions={columnValueOptions} onColumnStatistics={openColumnStatistics} onFilterColumn={filters.length < sqliteTableBrowseLimits.filters ? stageColumnFilter : undefined} matchRowsRef={readMatchRowsRef} findTarget={readFindTarget} findMarks={readFindMarks} rowJump headerDetails={sqliteHeaderDetails} rowHeight={layoutView.preferences.rowHeight} onRowHeightChange={layoutView.ready && !layoutView.pending ? resizeRowHeight : undefined} columns={displayColumns} rows={page.result.rows} frozenKeys={displayFrozen} freezeColumns={headerFreeze} columnVisibility={columnVisibility} onColumnReorder={reorderTableColumns} columnWidths={displayWidths} onColumnResize={resizeLayout} selectionScope={page} sqliteSource={rangeExportSource} onExportRange={exportGridRange} onFilterTableRange={{ members: appendReadRangeFilter, bounds: (range, current) => captureRangeBounds(range, page.result.columns.findIndex(item => item.key === range.keys[0]), current) }} isCurrent={() => controller.pageCurrent(page) && available() && !externalBusy} insertSql={page.insertCopy && !drafts.dirty ? indices => sqliteCopyInsertSql(page, indices) : undefined} updateSql={page.primaryKey?.length && !drafts.dirty ? indices => sqliteCopyUpdateSql(page, indices) : undefined} deleteSql={page.primaryKey?.length && !drafts.dirty ? indices => sqliteCopyDeleteSql(page, indices) : undefined} primaryKeySql={page.primaryKey?.length && !drafts.dirty ? indices => sqliteCopyPrimaryKeyQuery(page, indices) : undefined} onOpenRowSql={(kind, sql) => openRowSqlDraft(page.target, kind, sql)} binarySourceIdentity={[tab, profile, version, refreshVersion, page]} binaryIsCurrent={() => latest.current.active && latest.current.tab === tab && latest.current.refreshVersion === refreshVersion && controller.pageCurrent(page) && !editorRef.current && !externalBusy} onActiveCellChange={selectReadFilterCell} cellMenuFilters={cell => menuFilters(cell.index, cell.column ? page.result.columns.indexOf(cell.column) : -1, cell.row)} onSelectionChange={selectReadCheckedRows} onActiveRowIndexChange={detailPage ? selectDetailRow : undefined} sort={headerSort.map(rule => ({ column: rule.columnKey, direction: rule.direction }))} onSortChange={next => sortFromHeader(next.map(rule => ({ columnKey: rule.column, direction: rule.direction })))}/></div>
      {visibleRowDetail && detailPage && <QueryRowDetailsPanel controller={rowDetails} view={visibleRowDetail} sqlitePage={detailPage} pageNavigation={{ previous: sqliteRowDetailPageOffset(detailPage, visibleRowDetail.index, -1) !== undefined, next: sqliteRowDetailPageOffset(detailPage, visibleRowDetail.index, 1) !== undefined, move: moveRowDetailPage }} isCurrent={() => rowDetailsCurrent(visibleRowDetail.binding)} onMove={showRowDetail}
        onClose={current => { if (rowDetailsCurrent(current.binding) && rowDetails.close(current)) setRowDetail(null); }}/>}
      </div> : <Empty title={text.noPage}/>}</div></div>
    {editView && <div className="table-action-bar"><span role="status">{editText.counts(counts.insert, counts.update, counts.delete)}</span><button aria-label={editText.add} title={gridRecordText.addHint} disabled={editBlocked} onClick={addRow}>{editText.add}</button><button aria-label={recordTemplatesZh.open} disabled={editBlocked || !!templateDialog} onClick={openRecordTemplates}>{recordTemplatesZh.open}</button><button aria-label={editText.editRow} disabled={editBlocked || !selectedRow || editRows.find(row => row.id === selectedRow)?.deleted} onClick={() => { const row = editRows.find(row => row.id === selectedRow); if (row) editRow(row); }}>{editText.editRow}</button><button aria-label={editText.remove} title={gridRecordText.removeHint} disabled={editBlocked || !selectedRow || editRows.find(row => row.id === selectedRow)?.deleted} onClick={() => removeRow(editRows.find(row => row.id === selectedRow))}>{editText.remove}</button><button type="button" title={draftHistoryZh.discardRowHint} disabled={!canDiscardCurrentRow}
      onClick={discardCurrentRow}>{draftHistoryZh.discardRow}</button><button aria-label={editText.undo} disabled={editBlocked || !editView.undo} onClick={undoEdit}>{editText.undo}</button><button aria-label={editText.redo} disabled={editBlocked || !editView.redo} onClick={redoEdit}>{editText.redo}</button><button aria-label={editText.discard} disabled={editView.busy || !editView.dirty} onClick={discardEdit}>{editText.discard}</button><button aria-label={draftFileText.save} disabled={editBlocked || !drafts.changes || !!draftFile} onClick={() => openDraftFile('save')}>{draftFileText.save}</button><button aria-label={draftFileText.restore} disabled={editBlocked || drafts.protected || !!draftFile} onClick={() => openDraftFile('restore')}>{draftFileText.restore}</button><button className="primary" aria-label={editText.preview} disabled={editBlocked || !drafts.changes} onClick={previewChanges}>{editText.preview}</button></div>}
    {(page || collectedCurrent) && <TableCheckedExportActions collection={collectedCurrent}
      position={page?.offset ?? -1} selected={renderedEditor ? checkedCount : readCheckedCount}
      ready={exportChecksReady} hasDrafts={drafts.protected} onCollect={collectCheckedPage}
      isCurrent={checkedExportCurrent}
      filteredReadScope={[collectScope, page, displayColumns]}
      readFiltered={page && applied.current.filters.some(filter => filter.enabled !== false) ? readFilteredCollection : undefined}
      onReplaceFiltered={checkedExport.replaceFiltered}
      onExport={() => { if (collectedCurrent && checkedExportCurrent()) setExportData({ result: collectedCurrent.result, scope: 'collected' }); }}
      buildInsertSql={page?.insertCopy ? collection => sqliteCopyCollectedInsertSql(page, collection) : undefined}
      onTransfer={() => captureCollectedTransfer()} stageTransfer
      onChooseTransfer={onChooseTransfer ? () => captureCollectedTransfer(onChooseTransfer) : undefined}
      canTransfer={page?.target.kind === 'table' && !!collectedCurrent?.sqliteStorage && !collectedCurrent.result.truncated}
      onClear={() => { if (checkedExportCurrent()) checkedExport.clear(); }}/>}
    {detailPageNotice && <p role="status" className="sqlite-browse-hint">{detailPageNotice}</p>}
    {recordPageNotice && <p role="status" className="sqlite-browse-hint">{recordPageNotice}</p>}
    {templateNotice && <p role="status" className="sqlite-browse-hint">{templateNotice}</p>}
    {editView?.message && <p role="status" className="sqlite-browse-hint">{editView.message}</p>}
    {drafts.pages.length > 0 && <section className="query-row-details-actions" aria-label={workspaceText.region}>
      <strong>{workspaceText.summary(drafts.pages.length, drafts.changes)}</strong>
      <small>{drafts.restored ? workspaceText.restoredHint : workspaceText.hint}</small>
      {drafts.pages.map(editor => {
        const count = drafts.checkedIds(editor)?.size ?? 0;
        const label = workspaceText.page(editor.page.offset, editor.page.limit);
        const disabled = view.busy || externalBusy || !!cellInput || !!previewOpen || drafts.busy || drafts.unknown || !active;
        return <span className="query-row-details-actions" key={editor.page.edit?.kind === 'editable' ? editor.page.edit.snapshotId : editor.page.offset}>
          <button disabled={disabled} aria-label={label} aria-pressed={drafts.isActive(editor)} title={editor.view.valid ? undefined : workspaceText.stalePage}
            onClick={() => drafts.restored ? selectRestoredPage(editor) : navigatePage(editor.page.offset)}>
            {label} · {editor.changes.length}{count > 0 && ' · ' + workspaceText.checked(count)}{drafts.isActive(editor) ? ' · ' + workspaceText.active : ''}
          </button>
          <button aria-label={workspaceText.discardPage(editor.page.offset, editor.page.limit)} disabled={disabled}
            onClick={() => discardRetainedPage(editor)}>{workspaceText.discardPageShort}</button>
        </span>;
      })}
      {drafts.pages.some(editor => editor !== renderedEditor && drafts.checkedIds(editor)?.size) && <>
        <button type="button" disabled={!renderedEditor || editBlocked || !!previewOpen || view.busy}
          onClick={() => openWorkspaceFill('workspace-records')}>{workspaceText.recordEditChecked}</button>
        <button type="button" disabled={!renderedEditor || editBlocked || !!previewOpen || view.busy} onClick={() => openWorkspaceFill('workspace')}>{workspaceText.fillChecked}</button>
        <button type="button" disabled={!renderedEditor || editBlocked || !!previewOpen || view.busy} onClick={duplicateWorkspaceCheckedRows}>{workspaceText.duplicateChecked}</button>
        <button type="button" disabled={!renderedEditor || editBlocked || !!previewOpen || view.busy} onClick={removeWorkspaceCheckedRows}>{workspaceText.deleteChecked}</button>
      </>}
    </section>}
    </div>
    <div className="tab-status"><button aria-label={text.first} disabled={restoredDraftView || drafts.unknown || drafts.busy || view.busy || !page || page.offset === 0 || externalBusy} onClick={() => navigatePage(0)}>{text.first}</button><button aria-label={text.previous} disabled={restoredDraftView || drafts.unknown || drafts.busy || view.busy || !page || page.offset === 0 || externalBusy} onClick={() => navigatePage(Math.max(0, page!.offset - page!.limit))}>{text.previous}</button><button aria-label={text.next} disabled={restoredDraftView || drafts.unknown || drafts.busy || view.busy || !page?.hasMore || externalBusy || page.offset + page.limit > sqliteTableBrowseLimits.offset} onClick={() => navigatePage(page!.offset + page!.limit)}>{text.next}</button>
      <button aria-label={text.last} title={text.lastHint} disabled={restoredDraftView || drafts.unknown || drafts.busy || !page || !active || invalidTarget || view.busy || externalBusy} onClick={() => navigatePage('last')}>{text.last}</button>
      <form className="page-jump" title={text.pageJumpHint} onSubmit={event => { event.preventDefault(); jumpToPage(); }}>
        <input aria-label={text.pageJumpLabel} inputMode="numeric" maxLength={32} value={pageJump} disabled={restoredDraftView || drafts.unknown || drafts.busy || !page || !active || invalidTarget || view.busy || externalBusy} onChange={event => setPageJump(event.target.value)}/>
        <button type="submit" disabled={restoredDraftView || drafts.unknown || drafts.busy || !page || !active || invalidTarget || view.busy || externalBusy}>{text.pageJump}</button>
      </form>
      <form className="page-jump" title={text.pageSizeHint} onSubmit={event => { event.preventDefault(); changePageSize(); }}>
        <input aria-label={text.pageSizeLabel} inputMode="numeric" maxLength={32} value={pageSizeInput} disabled={restoredDraftView || drafts.unknown || drafts.busy || !page || !active || invalidTarget || view.busy || externalBusy} onChange={event => setPageSizeInput(event.target.value)}/>
        <button type="submit" disabled={restoredDraftView || drafts.unknown || drafts.busy || !page || !active || invalidTarget || view.busy || externalBusy}>{text.pageSizeApply}</button>
      </form><span>{page ? text.page(page.offset, page.result.rows.length, page.hasMore) : ''}</span>
      <button disabled={restoredDraftView || !page || !active || invalidTarget || view.busy || externalBusy || !controller.pageCurrent(page)} onClick={() => openStatistics(true)}>{statisticsText.countEntry}</button>
      <small title={recentCount !== undefined ? statisticsText.hint : page?.matchingRows !== undefined ? text.lastHint : text.noCount}>
        {recentCount !== undefined ? statisticsText.recentCount(recentCount) : page?.matchingRows !== undefined ? text.lastCount(page.matchingRows) : text.noCount}
      </small></div>
    {draftFile && <SqliteTableDraftDialog key={draftFile.id} ticket={draftFile} mode={draftFile.mode} target={draftFile.target} source={draftFile.source} activeSnapshotId={draftFile.activeSnapshotId} assertCurrent={draftFile.check} onBusy={busy => draftFileBusy(draftFile, busy)} onRestore={value => acceptDraftFile(draftFile, value)} onClose={() => closeDraftFile(draftFile)}/>}
    {referenceOpen && !referenceOpen.incoming && !referenceOpen.navigation && <SqliteReferenceDialog key={referenceOpen.id} column={referenceOpen.column} source={referenceOpen.page} values={referenceOpen.values} current={referenceOpen.current} onActivity={referenceOpen.activity} onStage={referenceOpen.stage} onClose={() => { if (referenceRef.current === referenceOpen) { referenceOpen.valid = false; referenceRef.current = undefined; setReferenceOpen(undefined); } }}/>}
    {referenceOpen?.incoming && <SqliteIncomingDialog key={referenceOpen.id} source={referenceOpen.page} values={referenceOpen.values} current={referenceOpen.current} onActivity={referenceOpen.activity} onOpen={referenceOpen.open} onClose={() => { if (referenceRef.current === referenceOpen) { referenceOpen.valid = false; referenceRef.current = undefined; setReferenceOpen(undefined); } }}/>}
    {referenceOpen?.navigation && <SqliteRelationDialog key={referenceOpen.id} source={referenceOpen.page} values={referenceOpen.values} current={referenceOpen.current} onActivity={referenceOpen.activity} onOpen={referenceOpen.open} onClose={() => { if (referenceRef.current === referenceOpen) { referenceOpen.valid = false; referenceRef.current = undefined; setReferenceOpen(undefined); } }}/>}
    {diagramOpen && <SqliteRelationshipDialog key={diagramOpen.id} source={diagramOpen.page} current={diagramOpen.current} onActivity={diagramOpen.activity} onClose={() => { if (diagramRef.current === diagramOpen) { diagramOpen.valid = false; diagramRef.current = undefined; setDiagramOpen(undefined); } }}/>}
    {valuesOpen && <SqliteValueOptionsDialog key={valuesOpen.id} tabId={tab.id} base={valuesOpen.base} columns={valuesOpen.columns} initialColumn={valuesOpen.initialColumn} mode={valuesOpen.mode} current={valuesOpen.current} onApply={valuesOpen.apply} onClose={() => { if (valuesRef.current === valuesOpen) { valuesOpen.valid = false; valuesRef.current = undefined; setValuesOpen(undefined); } }} onCleanup={reason => useWorkspace.getState().notify(errorMessage(reason), true)}/>}
    {statisticsOpen && <SqliteStatisticsDialog key={statisticsOpen.id} tabId={tab.id} base={statisticsOpen.base} columns={statisticsOpen.columns} sampleOrder={statisticsOpen.sampleOrder} initialColumn={statisticsOpen.initialColumn} current={statisticsOpen.current} onCount={statisticsOpen.onCount} onClose={() => { if (statisticsRef.current === statisticsOpen) { statisticsOpen.valid = false; statisticsRef.current = undefined; setStatisticsOpen(undefined); } }} onCleanup={reason => useWorkspace.getState().notify(errorMessage(reason), true)}/>}
    {layoutDialog?.scope === layoutScope && <TablePreferencesDialog title={layoutText.title} hint={layoutText.hint} maximumNameLength={512} defaultWidth={editView ? 180 : 170} preferences={layoutView.preferences} pending={layoutView.pending} dirty={layoutView.dirty} error={layoutView.error} fitSource={columnFitSource} onChange={changeLayout} onSave={() => { if (layoutUiCurrent()) void layout.persist().catch(reason => setValidation(errorMessage(reason))); }} onReset={() => { if (layoutUiCurrent() && window.confirm(layoutText.reset) && layoutUiCurrent()) void layout.persist(true).catch(reason => setValidation(errorMessage(reason))); }} onReload={() => { if (layoutUiCurrent() && (!layout.view.dirty || window.confirm(layoutText.discard)) && layoutUiCurrent()) void layout.reload(); }} reloadLabel={layoutText.reload} onClose={closeLayout}/>}
    {fullExport && <SqliteTableExportDialog intent={fullExport.intent} onActivity={delta => fullExportActivity(fullExport, delta)} onClose={() => closeAllExport(fullExport)} onCleanupError={message => useWorkspace.getState().notify(message, true)} onCommitted={(output, _changed, content) => useWorkspace.getState().notify(content === 'structure' ? exportText.structureCommittedChanged : exportText.committedChanged(output.rows))}/>}
    {tableImport && <SqliteTableImportDialog key={tableImport.source.id} source={tableImport.source} databaseFamily={tableImport.databaseFamily} onActivity={delta => importActivity(tableImport, delta)} onDirtyChange={dirty => importDirty(tableImport, dirty)} onClose={() => closeImport(tableImport)} onCommitted={(output, changed) => imported(tableImport, output, changed)} onCleanupError={message => useWorkspace.getState().notify(message, true)}/>}
    {exportData && <ResultExportDialog result={exportData.result} tabId={tab.id} scope={exportData.scope}
      allowSql={exportData.scope === 'rectangle' && !!exportData.result.sqliteStorage} sqlDialect="sqlite" onClose={() => setExportData(null)}/>}
    {rangeOpen && <SqlitePasteRangeDialog key={rangeOpen.id} page={rangeOpen.page} rows={rangeOpen.rows} anchor={rangeOpen.anchor} initial={rangeOpen.source} shape={rangeOpen.shape} appendAtEnd={rangeOpen.appendAtEnd} current={() => rangeCurrent(rangeOpen)} onStage={plan => stageRange(rangeOpen, plan)} onClose={() => closeRange(rangeOpen)}/>}
    {pasteOpen && (pasteOpen.transfer ? <SqliteRecordTransferDialog key={pasteOpen.id} page={pasteOpen.page}
      targetName={profile?.name ?? tab.connectionId} engine={pasteOpen.transfer.engine} snapshot={pasteOpen.transfer.snapshot} values={pasteOpen.transfer.values}
      current={() => pasteCurrent(pasteOpen)} matchCurrent={() => pasteMatchCurrent(pasteOpen)} acquireMatch={() => acquirePasteMatch(pasteOpen)}
      onMatchOutcome={outcome => pasteMatchOutcome(pasteOpen, outcome)} onStage={plan => stagePaste(pasteOpen, plan)} onClose={() => closePaste(pasteOpen)}/>
      : <SqlitePasteInsertDialog key={pasteOpen.id} page={pasteOpen.page} initial={pasteOpen.source} current={() => pasteCurrent(pasteOpen)} onStage={plan => stagePaste(pasteOpen, plan)} onClose={() => closePaste(pasteOpen)}/>)}
    {filteredSelectOpen && <SqliteFilteredSelectDialog intent={filteredSelectOpen.intent} ownerId={filteredSelectOpen.id} onOpen={plan => openFilteredSelectQuery(filteredSelectOpen, plan)} onClose={() => closeFilteredSelect(filteredSelectOpen)}/>}
    {filteredWriteOpen && <SqliteSearchRecordEditDialog key={filteredWriteOpen.id} connectionId={filteredWriteOpen.page.target.connectionId}
      table={filteredWriteOpen.page.target.table} filteredWrite={filteredWriteOpen.draft} isCurrent={filteredWriteOpen.current}
      onDirty={dirty => { if (filteredWriteRef.current === filteredWriteOpen) { filteredWriteOpen.dirty = dirty; syncDraftDirty(); } }}
      onDone={(committed, unknown) => closeFilteredWrite(filteredWriteOpen, committed, unknown)}/>}
    {templateDialog && <RecordTemplatesDialog key={templateDialog.lease.id} lease={templateDialog.lease} target={{ connectionId: tab.connectionId, database: 'main', table: tab.table ?? '' }} dialect="sqlite" columns={templateDialog.columns} candidate={templateDialog.candidate} onStage={(content, count) => stageRecordTemplate(templateDialog, content, count)} onClose={() => closeRecordTemplates(templateDialog)}/>}
    {(fillOpen?.mode === 'records' || fillOpen?.mode === 'workspace-records') && <SqliteRecordBatchDialog key={fillOpen.id}
      ticket={fillOpen} ownerId={fillOpen.id} source={fillOpen.mode === 'records' ? fillOpen.source : fillOpen.plan.sources}
      groups={fillOpen.mode === 'workspace-records' ? fillOpen.plan.pages : undefined}
      current={() => fillCurrent(fillOpen)} onSave={patches => stageRecordBatch(fillOpen, patches)} onClose={() => closeFill(fillOpen)}/>}
    {(fillOpen?.mode === 'fill' || fillOpen?.mode === 'workspace') && <SqliteTableFillDialog key={fillOpen.id} ticket={fillOpen} ownerId={fillOpen.id}
      page={fillOpen.mode === 'workspace' ? fillOpen.plan.page : fillOpen.source.page}
      count={fillOpen.mode === 'workspace' ? fillOpen.plan.count : fillOpen.source.selected.length}
      allNew={fillOpen.mode === 'workspace' ? fillOpen.plan.allNew : fillOpen.source.allNew}
      groups={fillOpen.mode === 'workspace' ? fillOpen.plan.pages : undefined}
      current={() => fillCurrent(fillOpen)} onSave={fields => stageFill(fillOpen, fields)} onClose={() => closeFill(fillOpen)}/>}
    <TableReadHistory history={readHistory}/>
    {cellInput && <SqliteTableValueDialog key={cellInput.id} ticket={cellInput} page={cellInput.page} row={cellInput.row} column={cellInput.column} duplicate={!!cellInput.duplicate} duplicateOwner={cellInput.duplicate ? cellInput.id : undefined}
      navigation={cellInput.column === undefined && !cellInput.duplicate && cellInput.row.index !== undefined ? {
        ownerId: cellInput.id, previous: !!adjacentRecord(cellInput, -1) || sqliteRecordPageOffset(cellInput.page, cellInput.rows, cellInput.row, -1) !== undefined, next: !!adjacentRecord(cellInput, 1) || sqliteRecordPageOffset(cellInput.page, cellInput.rows, cellInput.row, 1) !== undefined,
        pagePrevious: !adjacentRecord(cellInput, -1) && sqliteRecordPageOffset(cellInput.page, cellInput.rows, cellInput.row, -1) !== undefined, pageNext: !adjacentRecord(cellInput, 1) && sqliteRecordPageOffset(cellInput.page, cellInput.rows, cellInput.row, 1) !== undefined,
        move: (direction, values) => moveRecordInput(cellInput, direction, values),
        records: { state: recordNavigator, rows: cellInput.rows,
          select: (index, values) => moveRecordInput(cellInput, { index }, values) },
      } : undefined} current={() => inputCurrent(cellInput)} onSave={values => saveInput(cellInput, values)} onClose={() => closeInput(cellInput)}/>}
    {previewOpen && editView && previewOpen.editor === renderedEditor && <SqliteTablePreviewDialog key={previewOpen.id + ':' + (editView.preview?.previewId ?? 'pending')} ticket={previewOpen} view={editView} current={() => previewCurrent(previewOpen, editView.preview, editView.taskId)} onApply={() => applyPreview(previewOpen, editView.preview)} onClose={() => closePreview(previewOpen, editView.preview)} onStop={() => stopPreview(previewOpen, editView.preview, editView.taskId)}/>}
  </div>;
}
