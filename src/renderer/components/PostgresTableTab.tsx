import { binaryCellZh as gridImageText } from '../locales/binaryCell.zh-CN';
import type { ResultCheckedRows } from '../resultExport';
import type { GridMatchRowsAction } from './GridRowSelectionActions';
import { tableRefreshShortcut } from '../tableRefreshShortcut';
import { objectQueryKeyShortcuts, objectQueryShortcutLabel, openTableObjectQuery, tableObjectQueryShortcut } from '../objectQueryNavigation';
import { navigationZh } from '../locales/navigation.zh-CN';
import { tableApplyShortcut, tableFilterInputEnter } from '../tableApplyShortcut';
import { gridQuickValueAssignment, postgresQuickValueAllowed, type GridQuickValue } from '../gridQuickValue';
import { gridHeaderDetailsZh as headerText } from '../locales/gridHeaderDetails.zh-CN';
import { postgresTableCopyZh } from '../locales/postgresTableCopy.zh-CN';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { ColumnWidths } from 'react-data-grid';
import type { TablePreferences } from '../../shared/tablePreferences';
import { exactTableLayoutProjection, postgresLayoutSchemas, type PostgresLayoutTarget } from '../../shared/sqliteTableLayout';
import { postgresIdentifier, postgresRelationName } from '../../shared/postgresSql';
import type { RecordTemplateContent, RecordTemplateTarget } from '../../shared/recordTemplates';
import { isPostgresPresetTabId, postgresPresetIdFromTab } from '../../shared/postgresPresetTab';
import {
  isPostgresFilteredUpdateColumn, isPostgresSqlExportRelation, isPostgresTableFiltered, postgresTableLimits, postgresTablePageOffset, postgresTablePreviewSchema, postgresTableSortRules, type PostgresTableChange, type PostgresTableColumn, type PostgresTableField,
  type PostgresTablePage, type PostgresTablePageInput, type PostgresTablePreview, type PostgresTableTarget,
  type PostgresImportConflict, type PostgresRecordMatchKeys,
} from '../../shared/postgresTable';
import { cellPreview, cellText, errorMessage, invoke, ownCell, uid } from '../lib';
import { postgresStructureZh } from '../locales/postgresStructure.zh-CN';
import { postgresTableZh as text } from '../locales/postgresTable.zh-CN';
import { tableFilterEnabledZh as filterToggleText } from '../locales/tableFilterEnabled.zh-CN';
import { acquireWorkspaceBusy, useWorkspace, type WorkspaceTab } from '../store';
import { ResultsGrid, type GridFindTarget } from './ResultsGrid';
import { PostgresTableExportDialog } from './PostgresTableExportDialog';
import { postgresTableExportZh } from '../locales/postgresTableExport.zh-CN';
import { PostgresTableImportDialog } from './PostgresTableImportDialog';
import type { SqliteTransferReview } from '../sqliteTransferReview';
import { SqliteNetworkTransferReview } from './SqliteNetworkTransferReview';
import { PostgresSqliteImportDialog } from './PostgresSqliteImportDialog';
import { PostgresTableFilterPanel } from './PostgresTableFilterPanel';
import type { ColumnFilterRequest } from './TableFilterPanel';
import { PostgresInlineCellEditor, type PostgresInlineCellValue } from './PostgresInlineCellEditor';
import { PostgresGridPasteDialog } from './PostgresGridPasteDialog';
import { PostgresRecordTransferDialog } from './PostgresRecordTransferDialog';
import { PostgresRecordForm } from './PostgresRecordFields';
import { TableReadHistory, useTableReadHistory } from './TableReadHistory';
import { TableColumnChooser, useTableColumnChooser } from './TableColumnChooser';
import { tableColumnChooserZh } from '../locales/tableColumnChooser.zh-CN';
import { tableReadHistoryZh } from '../locales/tableReadHistory.zh-CN';
import { PostgresReferencePicker, type PostgresReferenceSource } from './PostgresReferencePicker';
import { postgresReferencePickerZh as referenceText } from '../locales/postgresReferencePicker.zh-CN';
import { PostgresTableRecordView, type PostgresRecordMove } from './PostgresTableRecordView';
import { postgresRecordViewZh as recordText } from '../locales/postgresRecordView.zh-CN';
import { postgresClipboardInput, postgresGridPasteChanges } from '../postgresGridPaste';
import type { GridRangeFillInput } from '../gridRangeFill';
import type { GridRangeTarget } from '../useGridCellRange';
import { gridRangePasteZh as rangePasteText } from '../locales/gridRangePaste.zh-CN';
import { gridRangeFillZh as rangeFillText } from '../locales/gridRangeFill.zh-CN';
import { postgresGridPasteZh as pasteText } from '../locales/postgresGridPaste.zh-CN';
import { postgresRecordTransferZh as transferText } from '../locales/postgresRecordTransfer.zh-CN';
import { appModalSelector } from '../modalSelectors';
import type { StagedDraftTransferRequest } from './StagedDraftTransferDialog';
import { capturePostgresCollectedTransfer, capturePostgresRecordTransfer, consumeStagedRecordTransfer, postgresTransferChanges, postgresTransferMatchRecords, samePostgresTransferTable,
  stagedRecordTransferInput, usePostgresRecordTransfer, type PostgresRecordTransfer, type RecordTransferInput } from '../postgresRecordTransfer';
import { PostgresTableFindPanel, type PostgresFindRequest } from './PostgresTableFindPanel';
import { postgresFindPlan, postgresFindRows, postgresFindWritable, type PostgresFindPlan } from '../postgresTableFind';
import { postgresTableFindZh as findText } from '../locales/postgresTableFind.zh-CN';
import { useUiCommandScope } from '../uiCommands';
import { openFocusedGridRowJump } from './GridRowJump';
import { tableCellFilterZh as cellFilterText } from '../locales/tableCellFilter.zh-CN';
import { tableCellBoundActions, tableCellTextActions } from '../tableCellFilter';
import { captureTableRangeBounds, tableCheckedBoundsOptions } from '../tableRangeFilter';
import { postgresTableSpecialOrderedType, postgresTableCellFilterDraft, postgresTableRangeFilterDraft } from '../postgresTableCellFilter';
import { postgresSelectedTableValues } from '../postgresTableValues';
import { tableSelectedFilterZh as selectedFilterText } from '../locales/tableSelectedFilter.zh-CN';
import type { QueryResultCopyCell } from '../queryResultHeaderCopy';
import { filterDraftFromRule, type FilterDraft } from '../tableFilters';
import { TableSortPanel } from './TableSortPanel';
import { TablePresetPanel } from './TablePresetPanel';
import { TablePreferencesDialog } from './TablePreferencesDialog';
import { tableSortZh } from '../locales/tableSort.zh-CN';
import { tablePresetsZh } from '../locales/tablePresets.zh-CN';
import { tableGridZh } from '../locales/tableGrid.zh-CN';
import { postgresTableLayoutZh as layoutText } from '../locales/postgresTableLayout.zh-CN';
import { TableLayoutController, type SqliteLayoutView, type TableLayoutScope } from '../sqliteTableLayout';
import { moveTableColumn, setTableColumnWidths, setTableHeaderColumnVisibility, freezeTableColumn, setTableFrozenThrough, setTableRowHeight } from '../tableColumnPreferences';
import { postgresTablePresetConfiguration, postgresTablePresetOptions, type TablePresetConfiguration } from '../../shared/tablePresets';
import { validateTableSort } from '../tableSort';
import { postgresTableImportZh, sqlitePostgresImportZh } from '../locales/postgresTableImport.zh-CN';
import { postgresColumnStatisticsZh } from '../locales/postgresColumnStatistics.zh-CN';
import type { PostgresColumnReadSource } from '../postgresColumnRead';
import { PostgresColumnStatisticsDialog } from './PostgresColumnStatisticsDialog';
import { PostgresBatchFillDialog } from './PostgresBatchFillDialog';
import { postgresBatchFillChanges, postgresRangeFillAcross, postgresRangeFillConstant, postgresRangeFillFromRow, postgresRangeFillSequence, postgresRangeFillUuid } from '../postgresBatchFill';
import { postgresBatchEditableColumn, postgresBatchRows, postgresBatchValueEqual, type PostgresBatchRow } from '../postgresBatchSelection';
import { postgresBatchFillZh as fillText } from '../locales/postgresBatchFill.zh-CN';
import { postgresFilteredDeleteZh as filteredDeleteText, postgresFilteredUpdateZh as filteredUpdateText } from '../locales/postgresFilteredUpdate.zh-CN';
import { PostgresBatchDeleteDialog } from './PostgresBatchDeleteDialog';
import { capturePostgresCheckedDelete, planPostgresCheckedDelete, type PostgresCheckedDeletePage } from '../postgresCheckedDelete';
import { postgresCopyCollectedInsertSql, postgresCopyDeleteSql, postgresCopyInsertSql, postgresCopyPrimaryKeyQuery, postgresCopyUpdateSql } from '../postgresCopyInsertSql';
import { planPostgresCheckedEdit } from '../postgresCheckedEdit';
import { capturePostgresCheckedFill, planPostgresCheckedFill, postgresCheckedFillBytes, type PostgresCheckedFillPage } from '../postgresCheckedFill';
import { capturePostgresCheckedDuplicate, planPostgresCheckedDuplicate, postgresCheckedDuplicateBytes, type PostgresCheckedDuplicatePage } from '../postgresCheckedDuplicate';
import { postgresCheckedPageCurrent, postgresCheckedPagePins, retainPostgresCheckedPages } from '../postgresCheckedPages';
import { postgresBatchDeletePlan, type PostgresBatchDeletePlan } from '../postgresBatchDelete';
import { postgresBatchDeleteZh as deleteText } from '../locales/postgresBatchDelete.zh-CN';
import { PostgresBatchEditDialog } from './PostgresBatchEditDialog';
import { postgresBatchEditPlan, type PostgresBatchEditInput } from '../postgresBatchEdit';
import { postgresBatchEditZh as batchEditText } from '../locales/postgresBatchEdit.zh-CN';
import { postgresBatchDuplicateChanges, postgresBatchDuplicatePlan, postgresRecordDuplicatePlan } from '../postgresRecordDuplicate';
import { postgresRecordDuplicateZh as duplicateText } from '../locales/postgresRecordDuplicate.zh-CN';
import { postgresBatchDuplicateZh as batchDuplicateText } from '../locales/postgresBatchDuplicate.zh-CN';
import { RecordTemplatesDialog } from './RecordTemplatesDialog';
import { RecordTemplateLease, postgresTemplateCandidate, postgresTemplateColumns, postgresTemplateRows } from '../recordTemplates';
import { recordTemplatesZh as templateText } from '../locales/recordTemplates.zh-CN';
import { PostgresDraftHistory, type PostgresDraftEntry as DraftEntry, type PostgresDraftGroup } from '../postgresDraftHistory';
import { draftHistoryKey } from '../draftHistory';
import { draftHistoryZh as draftHistoryText } from '../locales/draftHistory.zh-CN';
import { tableCellKeyIsComposing } from '../tableCellKeyboard';
import { gridRecordActionsZh as gridRecordText } from '../locales/gridRecordActions.zh-CN';
import { postgresDraftFilesZh as draftFilesText } from '../locales/postgresDraftFiles.zh-CN';
import { postgresDraftGrid } from '../postgresDraftGrid';
import { TableQueryTemplateDialog } from './TableQueryTemplateDialog';
import { buildPostgresTableQueryTemplate, type PostgresTemplateSource } from '../postgresTableQueryTemplate';
import type { TableQueryTemplateKind, TableQueryTemplateOptions } from '../tableQueryTemplate';
import { tableQueryTemplateZh as sqlTemplateText } from '../locales/tableQueryTemplate.zh-CN';
import { tableFilteredSelectZh as filteredSelectText } from '../locales/tableFilteredSelect.zh-CN';
import { openRowSqlDraft } from '../openRowSqlDraft';
import { Empty, ErrorBox, Field, Modal, Spinner } from './ui';
import { useTableCheckedExport } from '../tableCheckedExport';
import { projectQueryResultRows } from '../queryResultColumns';
import { TableCheckedExportActions } from './TableCheckedExportActions';
import { ResultExportDialog } from './ResultExportDialog';
import type { DataRow, ResultExportData } from '../../shared/contracts';
import './PostgresTableTab.css';

type PageOptions = Pick<PostgresTablePageInput, 'offset' | 'limit' | 'filter' | 'sort'>;
type GridReferenceChoice = PostgresReferenceSource & { stage(fields: PostgresTableField[]): void };
type PasteAppendInput = { scope: object; initial?: ReturnType<typeof postgresClipboardInput> };
type PageMovement = { recordEdge?: 'last'; navigation?: PostgresTablePageInput['navigation'] };
type PageRead = PageMovement & Pick<PostgresTablePageInput, 'retainPageTokens' | 'retainHistoryPageTokens'> &
  { keepHistory?: boolean; checkFilterColumns?: true; presetLayout?: TablePreferences };
type CheckedDeleteIntent = ReturnType<typeof planPostgresCheckedDelete> & {
  source: readonly PostgresCheckedDeletePage[];
  originalDraft: DraftEntry[];
  pageToken: string;
  scope: object;
};
type CheckedUpdateIntent = {
  source: readonly PostgresCheckedFillPage[];
  originalDraft: DraftEntry[];
  columns: readonly PostgresTableColumn[];
  groups: readonly { index: number; count: number }[];
  count: number;
  pageToken: string;
  scope: object;
} & ({ kind: 'fill' } | { kind: 'edit'; plan: ReturnType<typeof planPostgresCheckedEdit> });
type CheckedDuplicateIntent = {
  source: readonly PostgresCheckedDuplicatePage[];
  originalDraft: DraftEntry[];
  page: PostgresTablePage;
  scope: object;
  plan: ReturnType<typeof planPostgresCheckedDuplicate>;
};
type QueryTemplateIntent = PostgresTemplateSource & { tab: WorkspaceTab; limit: number; connectionVersion: number };
type BatchSelection = {
  scope: object; page: PostgresTablePage; selected: ReadonlySet<number>;
  originalDraft: DraftEntry[]; gridCurrent(): boolean;
} & ({ kind: 'fill' } | { kind: 'delete'; plan: PostgresBatchDeletePlan } | { kind: 'edit'; rows: PostgresBatchRow[] } |
  { kind: 'duplicate'; plan: ReturnType<typeof postgresBatchDuplicatePlan> });
const batchLabels = { fill: fillText, delete: deleteText, edit: batchEditText, duplicate: batchDuplicateText, template: templateText };
type TemplateDialog = {
  lease: RecordTemplateLease; target: RecordTemplateTarget; page: PostgresTablePage;
  columns: ReturnType<typeof postgresTemplateColumns>; candidate?: ReturnType<typeof postgresTemplateCandidate>;
};
type DuplicateSource = {
  page: PostgresTablePage; scope: object; row: number; rowNumber: number; originalDraft: DraftEntry[];
} & ReturnType<typeof postgresRecordDuplicatePlan>;
type InsertDraftSource = {
  page: PostgresTablePage; originalDraft: DraftEntry[]; entry: DraftEntry;
  change: Extract<DraftEntry['change'], { kind: 'insert' }>;
};
interface InlineEdit {
  scope: object; cell: QueryResultCopyCell; column: PostgresTableColumn; rowKey: string;
  anchor: HTMLElement; originalText: string; initial: PostgresInlineCellValue; typed?: string;
}

/** 浏览、选择、草稿及回执归属于同一标签及原页，隐藏标签保留本地工作。 */
export function PostgresTableTab({ tab, active, onInspect, onCopyTable, stagedDraftTransfer, onChooseTransfer }: {
  tab: WorkspaceTab; active: boolean; onInspect(): void; onCopyTable?(): void; stagedDraftTransfer?: StagedDraftTransferRequest;
  onChooseTransfer?(snapshot: PostgresRecordTransfer): void;
}) {
  const limit = useWorkspace(state => state.settings.pageSize);
  const resultLimit = useWorkspace(state => state.settings.resultLimit);
  const connectionVersion = useWorkspace(state => state.connectionVersions[tab.connectionId] ?? 0);
  const readHistory = useTableReadHistory(JSON.stringify([tab.connectionId, connectionVersion, tab.database, tab.table]));
  const columnChooser = useTableColumnChooser(JSON.stringify([tab.connectionId, connectionVersion, tab.database, tab.table]));
  const workspaceBusy = useWorkspace(state => !!state.activeJobs[tab.id]);
  const [options, setOptions] = useState<PageOptions>({ offset: 0, limit: Math.min(postgresTableLimits.page, limit) });
  const [page, setPage] = useState<PostgresTablePage>();
  const [showGridImages, setShowGridImages] = useState(false);
  const [showFieldType, setShowFieldType] = useState(true);
  const [showFieldComment, setShowFieldComment] = useState(false);
  const [pageConnectionVersion, setPageConnectionVersion] = useState<number>();
  const [deletePages, setDeletePages] = useState<readonly PostgresCheckedDeletePage[]>([]);
  const deletePagesRef = useRef(deletePages);
  const [checkedDelete, setCheckedDelete] = useState<CheckedDeleteIntent>();
  const checkedDeleteRef = useRef<CheckedDeleteIntent | undefined>(undefined);
  function publishDeletePages(next: readonly PostgresCheckedDeletePage[]) {
    if (next === deletePagesRef.current || !next.length && !deletePagesRef.current.length) return;
    deletePagesRef.current = next;
    setDeletePages(next);
  }
  const [fillPages, setFillPages] = useState<readonly PostgresCheckedFillPage[]>([]);
  const fillPagesRef = useRef(fillPages);
  const [checkedUpdate, setCheckedUpdate] = useState<CheckedUpdateIntent>();
  const checkedUpdateRef = useRef<CheckedUpdateIntent | undefined>(undefined);
  function publishFillPages(next: readonly PostgresCheckedFillPage[]) {
    if (next === fillPagesRef.current || !next.length && !fillPagesRef.current.length) return;
    fillPagesRef.current = next;
    setFillPages(next);
  }
  const [duplicatePages, setDuplicatePages] = useState<readonly PostgresCheckedDuplicatePage[]>([]);
  const duplicatePagesRef = useRef(duplicatePages);
  const [checkedDuplicate, setCheckedDuplicate] = useState<CheckedDuplicateIntent>();
  const checkedDuplicateRef = useRef<CheckedDuplicateIntent | undefined>(undefined);
  function publishDuplicatePages(next: readonly PostgresCheckedDuplicatePage[]) {
    if (next === duplicatePagesRef.current || !next.length && !duplicatePagesRef.current.length) return;
    duplicatePagesRef.current = next;
    setDuplicatePages(next);
  }
  const [collectedDialog, setCollectedDialog] = useState<{ result: ResultExportData; scope: 'collected' | 'rectangle' }>();
  const [exportPage, setExportPage] = useState<PostgresTablePage>();
  const [importReview, setImportReview] = useState<SqliteTransferReview>();
  const [importPage, setImportPage] = useState<PostgresTablePage>();
  const [importFromSqlite, setImportFromSqlite] = useState(false);
  const ImportDialog = importFromSqlite ? PostgresSqliteImportDialog : PostgresTableImportDialog;
  const [row, setRow] = useState<number | null>(null);
  const [recordView, setRecordView] = useState(false);
  const [recordInputDirty, setRecordInputDirty] = useState(false);
  const recordInput = useRef<{ page: PostgresTablePage; row: number }>(undefined);
  const [gridReturn, setGridReturn] = useState<{ page: PostgresTablePage; position: GridFindTarget }>();
  const [draft, setDraft] = useState<DraftEntry[]>([]);
  const draftRef = useRef(draft);
  const [batch, setBatch] = useState<BatchSelection>();
  const batchOwner = useRef<BatchSelection>(undefined);
  const [history] = useState(() => new PostgresDraftHistory());
  const [draftFile, setDraftFile] = useState<'save' | 'restore'>();
  const [queryTemplate, setQueryTemplate] = useState<QueryTemplateIntent>();
  const queryTemplateOwner = useRef<QueryTemplateIntent>(undefined);
  const [pasteAppend, setPasteAppend] = useState<PasteAppendInput>();
  const transfer = usePostgresRecordTransfer(state => state.snapshot);
  const [transferIntent, setTransferIntent] = useState<RecordTransferInput & { scope: object; matchKeys?: PostgresRecordMatchKeys }>();
  const connectionCatalog = useWorkspace(state => state.connections);
  const pageCatalog = useRef<typeof connectionCatalog>(undefined);
  const connectionName = connectionCatalog.find(item => item.id === tab.connectionId)?.name;
  const pasteOwner = useRef<PasteAppendInput>(undefined);
  const [findRequest, setFindRequest] = useState<PostgresFindRequest>();
  const findAnchor = useRef<{ scope: object; value?: GridFindTarget }>(undefined);
  const [form, setForm] = useState<{ row: number | null; duplicate?: DuplicateSource; insertion?: InsertDraftSource }>();
  const duplicateOwner = useRef<DuplicateSource>(undefined);
  const insertDraftOwner = useRef<InsertDraftSource>(undefined);
  const [templateDialog, setTemplateDialog] = useState<TemplateDialog>();
  const templateOwner = useRef<RecordTemplateLease>(undefined);
  const [preview, setPreview] = useState<PostgresTablePreview>();
  const filteredPreview = preview?.filteredDelete ?? preview?.filteredUpdate;
  const filteredCount = preview?.filteredDelete ? preview.counts.delete : preview?.filteredUpdate ? preview.counts.update : undefined;
  const [filteredUpdate, setFilteredUpdate] = useState<{ page: PostgresTablePage; fields?: PostgresTableField[] }>();
  const [confirmedRows, setConfirmedRows] = useState('');
  const [confirmedMatchTarget, setConfirmedMatchTarget] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [requiresRefresh, setRequiresRefresh] = useState(false);
  const [browsedReference, setBrowsedReference] = useState<PostgresReferenceSource>();
  const [gridReference, setGridReference] = useState<GridReferenceChoice>();
  const gridReferenceOwner = useRef<GridReferenceChoice>(undefined);
  const [filterColumn, setFilterColumn] = useState('');
  const [filterText, setFilterText] = useState('');
  const [advancedFilters, setAdvancedFilters] = useState(false);
  const [filterPause, setFilterPause] = useState<{ scope: object; filter: NonNullable<PageOptions['filter']> }>();
  const [columnDialog, setColumnDialog] = useState<{ kind: 'values' | 'statistics'; source: PostgresColumnReadSource }>();
  const [cellFilterSeed, setCellFilterSeed] = useState<FilterDraft>();
  const [columnFilterRequest, setColumnFilterRequest] = useState<ColumnFilterRequest>();
  const [selectedFilter, setSelectedFilter] = useState<{
    scope: object; column: string; rowCount: number; values: readonly (string | null)[]; exclude?: boolean; current(): boolean;
  }>();
  const [selectionColumn, setSelectionColumn] = useState<string>();
  const [inlineEdit, setInlineEdit] = useState<InlineEdit>();
  const inlineOwner = useRef<InlineEdit>(undefined);
  const inlineReturnFocus = useRef<HTMLElement>(undefined);
  const [sortPageToken, setSortPageToken] = useState<string>();
  const [presetPage, setPresetPage] = useState<{ token: string; connectionVersion: number }>();
  const [layoutDialog, setLayoutDialog] = useState<object>();
  const [layoutView, setLayoutView] = useState<SqliteLayoutView>({ preferences: { version: 1, columns: [] }, ready: false, pending: false, dirty: false, error: '' });
  const [layoutError, setLayoutError] = useState('');
  const [pageSize, setPageSize] = useState(options.limit);
  const [pageJump, setPageJump] = useState('');
  const lease = useRef<object | undefined>(undefined);
  const issued = useRef<string | undefined>(undefined);
  const lifetime = useRef<object | undefined>(undefined);
  const recordDirty = useRef(false);
  const started = useRef(false);
  const target: PostgresTableTarget = { connectionId: tab.connectionId, database: tab.database ?? 'postgres', table: tab.table ?? '', tabId: tab.id };
  const transferTable = { ...target, label: connectionName ?? target.connectionId };
  const presetTab = isPostgresPresetTabId(tab.id);
  const layoutTarget = useMemo(() => ({ connectionId: target.connectionId, database: target.database, table: target.table }), [target.connectionId, target.database, target.table]);
  const layoutKey = useMemo(() => ({}), [layoutTarget, connectionVersion]);
  const pausedFilter = filterPause?.scope === layoutKey ? filterPause.filter : undefined;
  const columnNames = useMemo(() => page?.columns.map(column => column.name) ?? [], [page?.columns]);
  const layoutScope = useRef<TableLayoutScope<PostgresLayoutTarget>>(null!);
  layoutScope.current = { key: layoutKey, target: layoutTarget, names: columnNames, current: () => {
    const state = useWorkspace.getState();
    return !!lifetime.current && active && state.settings.activeTabId === tab.id && pageConnectionVersion === connectionVersion &&
      (state.connectionVersions[tab.connectionId] ?? 0) === connectionVersion;
  } };
  const [layout] = useState(() => new TableLayoutController<PostgresLayoutTarget>({
    scope: () => layoutScope.current,
    get: input => invoke('postgres.table.layout.get', input), save: input => invoke('postgres.table.layout.save', input),
    reset: input => invoke('postgres.table.layout.reset', input), acquire: () => acquireWorkspaceBusy(tab.id),
    changed: view => {
      setLayoutView(view);
      const state = useWorkspace.getState(), dirty = recordDirty.current || !!inlineOwner.current || !!recordInput.current || view.dirty;
      if (!!state.dirtyTabs[tab.id] !== dirty) state.setDirty(tab.id, dirty);
    },
  }, postgresLayoutSchemas, layoutText));

  /** 操作回包只能发布到原组件代次，加载或应用进行时由全局标签忙碌屏障保护。 */
  async function run(action: (isCurrent: () => boolean) => Promise<unknown>, onError?: (reason: unknown) => void) {
    const life = lifetime.current;
    if (!life || lease.current || useWorkspace.getState().activeJobs[tab.id]) return;
    const owner = {}, job = acquireWorkspaceBusy(tab.id);
    lease.current = owner;
    const isCurrent = () => lifetime.current === life && lease.current === owner;
    setBusy(true);
    setError('');
    try { await action(isCurrent); }
    catch (reason) { if (isCurrent()) { setError(errorMessage(reason)); onError?.(reason); } }
    finally {
      if (isCurrent()) setBusy(false);
      if (lease.current === owner) lease.current = undefined;
      job.release();
    }
  }

  /** 只发布完整回包，旧组件迟到的原页能力显式释放。 */
  async function read(next: PageOptions, isCurrent: () => boolean, extra: PageRead = {}) {
    const { presetLayout, recordEdge, keepHistory, ...readOptions } = extra;
    const result = await invoke('postgres.table.page', { ...target, ...next, ...readOptions, includeReadStatements: true }, statements => {
      if (isCurrent()) readHistory.recordReadFailure(statements);
    });
    const retained = keepHistory ? new Set([...readOptions.retainPageTokens ?? [], ...result.retainedHistoryPageTokens ?? []]) : undefined;
    return publishPage(result, next, isCurrent, presetLayout, recordEdge, retained);
  }

  async function publishPage(result: PostgresTablePage, next: PageOptions, isCurrent: () => boolean, presetLayout?: TablePreferences,
    recordEdge?: 'last', retained?: ReadonlySet<string>) {
    if (!isCurrent()) {
      const token = result.exportToken ?? result.pageToken;
      if (token) await invoke('postgres.table.release', { ...target, pageToken: token }).catch(() => {});
      return false;
    }
    issued.current = result.exportToken ?? result.pageToken;
    pageCatalog.current = connectionCatalog;
    if (retained) {
      history.retain(retained);
      publishDeletePages(retainPostgresCheckedPages(deletePagesRef.current, retained));
      publishFillPages(retainPostgresCheckedPages(fillPagesRef.current, retained));
      publishDuplicatePages(retainPostgresCheckedPages(duplicatePagesRef.current, retained));
    } else {
      history.reset(draftRef.current);
      publishDeletePages([]);
      publishFillPages([]);
      publishDuplicatePages([]);
    }
    if (presetLayout) layout.applyPreset(presetLayout, result.columns.map(column => column.name));
    setPage(result);
    setPageConnectionVersion(connectionVersion);
    const offset = result.counted?.offset ?? next.offset;
    readHistory.record(result.readStatements, offset + 1, result.rows.length);
    setOptions({ ...next, offset });
    setPageSize(next.limit);
    setPageJump('');
    // 表单翻页使用明确的首末位置；同页刷新优先复选仍在该页的主键。
    const selectedKey = row !== null && offset === options.offset ? page?.rowKeys?.[row] : undefined;
    const retainedRow = selectedKey ? result.rowKeys?.indexOf(selectedKey) ?? -1 : -1;
    setRow(recordView && result.rows.length ? recordEdge === 'last' ? result.rows.length - 1 : Math.max(0, retainedRow) : null);
    setGridReturn(undefined);
    setRequiresRefresh(false);
    if (!result.columns.some(column => column.name === filterColumn)) setFilterColumn(result.columns[0]?.name ?? '');
    return true;
  }

  /** 方案页首屏只走方案读取；方案已删除或查询失败时保留空页和重试入口。 */
  async function openPresetPage(isCurrent: () => boolean) {
    const id = postgresPresetIdFromTab(tab.id);
    if (!id) throw Error(tablePresetsZh.tabMissing);
    const { tabId, ...relation } = target;
    const snapshot = await invoke('postgres.table.presets.list', relation);
    if (!isCurrent()) return;
    if (!snapshot.entries.some(entry => entry.id === id)) throw Error(tablePresetsZh.tabMissing);
    const { page: result, configuration } = await invoke('postgres.table.presets.open', { ...relation, id, tabId,
      limit: options.limit, includeReadStatements: true, source: snapshot.source, expectedRevision: snapshot.revision, bindingToken: snapshot.bindingToken }, statements => {
      if (isCurrent()) readHistory.recordReadFailure(statements);
    });
    if (!await publishPage(result, { ...postgresTablePresetOptions(configuration), offset: 0, limit: options.limit }, isCurrent, configuration.layout) || !isCurrent()) return;
    if (configuration.quickFilter) { setFilterColumn(configuration.quickFilter.column); setFilterText(configuration.quickFilter.text); }
    setMessage(configuration.layout ? tablePresetsZh.appliedWithLayout : tablePresetsZh.applied);
  }

  /** 标签移除时只释放本代签发的表页令牌。 */
  useEffect(() => {
    lifetime.current = {};
    return () => {
      lifetime.current = undefined;
      const pageToken = issued.current;
      if (pageToken) void invoke('postgres.table.release', { ...target, pageToken }).catch(() => {});
    };
  }, []);
  useEffect(() => {
    if (!active || started.current) return;
    started.current = true;
    void run(isCurrent => presetTab ? openPresetPage(isCurrent) : read(options, isCurrent));
  }, [active]);
  useEffect(() => { layout.activate(); return () => layout.dispose(); }, [layout]);
  useEffect(() => { layout.sync(); });

  /** 快速筛选按钮与键盘提交共用同一已核对的表页。 */
  function applyQuickFilter() {
    if (frozenPage || !filterColumn) return;
    const filter = filterText ? { column: filterColumn, text: filterText } : undefined;
    navigate({ ...firstPage, filter }, false, {}, () => {
      setFilterPause(undefined);
      closeAdvancedFilters();
    });
  }

  /** 有草稿时只翻页，明确把仍有草稿的原页交给引擎保留。 */
  function navigate(next: PageOptions, keepDraft = false, movement: PageMovement = {}, afterRead?: () => void) {
    if ((presetTab && !page) || (!keepDraft && draft.length) || (requiresRefresh && draft.length) || preview || draftFile || form || transferIntent || columnDialog || queryTemplateOwner.current || insertDraftOwner.current || batchOwner.current || checkedDeleteRef.current || checkedUpdateRef.current || checkedDuplicateRef.current || templateOwner.current || inlineOwner.current || pasteOwner.current || recordInput.current || lease.current) return;
    setMessage('');
    const sameWindow = next.limit === options.limit && JSON.stringify(next.filter) === JSON.stringify(options.filter) &&
      JSON.stringify(next.sort) === JSON.stringify(options.sort);
    if (!keepDraft) checkedExport.clear();
    if (!keepDraft || !sameWindow) {
      publishDeletePages([]);
      publishFillPages([]);
      publishDuplicatePages([]);
    }
    try {
      const pins = keepDraft ? postgresCheckedPagePins(history.pins(), [...deletePagesRef.current, ...fillPagesRef.current, ...duplicatePagesRef.current]) : {};
      void run(async isCurrent => {
        if (await read(next, isCurrent, { ...movement, ...pins, keepHistory: keepDraft }) && isCurrent()) afterRead?.();
      });
    } catch (reason) { setError(errorMessage(reason)); }
  }

  /** 更新草稿及标签退出保护。 */
  function publishChanges(next: DraftEntry[]) {
    draftRef.current = next;
    setDraft(next);
    recordDirty.current = next.length > 0;
    useWorkspace.getState().setDirty(tab.id, recordDirty.current || !!inlineOwner.current || !!recordInput.current || layout.view.dirty);
  }

  function setChanges(next: DraftEntry[], group?: PostgresDraftGroup) {
    if (next.length === draftRef.current.length && next.every((entry, index) => entry === draftRef.current[index])) return;
    history.record(next, group);
    publishChanges(next);
  }

  /** 任何暂存入口都按完整账本核对原页数量、字段和总大小。 */
  function validateChanges(next: DraftEntry[], pageToken: string) {
    if (!next.length) return;
    const checked = postgresTablePreviewSchema.safeParse({ ...target, pageToken, changes: next.map(item => item.change) });
    if (!checked.success) throw Error(checked.error.issues[0]?.message ?? text.noChange);
  }

  /** 单格和矩形共用一次整批校验，重编同一主键时继续使用首次暂存的原行版本。 */
  function stageChanges(changes: readonly PostgresTableChange[],
    { owner, remove, group }: { owner?: InlineEdit; remove?: ReadonlySet<string>; group?: PostgresDraftGroup } = {}) {
    if (!page?.pageToken || requiresRefresh || lease.current || insertDraftOwner.current || inlineOwner.current !== owner) return false;
    const next = draftRef.current.filter(entry => !entry.rowKey || !remove?.has(entry.rowKey));
    for (const change of changes) {
      const rowKey = change.kind === 'insert' ? undefined : page.rowKeys?.[change.row];
      if (change.kind !== 'insert' && !rowKey) throw Error(text.noKey);
      const index = rowKey ? next.findIndex(item => item.rowKey === rowKey) : -1;
      const prior = index >= 0 ? next.splice(index, 1)[0] : undefined;
      next.push(prior && prior.change.kind !== 'insert' && change.kind !== 'insert'
        ? { ...prior, change: { ...change, row: prior.change.row, pageToken: prior.change.pageToken } }
        : { change: { ...change, pageToken: page.pageToken }, rowKey, offset: options.offset });
    }
    validateChanges(next, page.pageToken);
    setChanges(next, group);
    return true;
  }

  function stage(change: PostgresTableChange, owner?: InlineEdit) {
    if (!stageChanges([change], { owner })) return;
    setForm(undefined);
    setMessage('');
  }

  /** 工具栏与网格只接收当前连接、页令牌和草稿版本。 */
  function recordActionCurrent(): boolean {
    return active && writable && !!page?.pageToken && issued.current === page.pageToken &&
      pageConnectionVersion === connectionVersion && layoutScope.current.current() && draftRef.current === draft &&
      !lease.current && !recordInput.current && !inlineOwner.current && !pasteOwner.current &&
      !useWorkspace.getState().activeJobs[tab.id] && !document.querySelector('[role="dialog"], [role="alertdialog"]');
  }

  function addRecord(): void {
    if (recordActionCurrent() && page?.capabilities.insert) setForm({ row: null });
  }

  function canRemoveRecord(index: number, source: DataRow | undefined): boolean {
    const key = page?.rowKeys?.[index];
    return !!source && !!key && !!page?.capabilities.delete && page.rows[index] === source && recordActionCurrent() &&
      draftRef.current.find(entry => entry.rowKey === key)?.change.kind !== 'delete';
  }

  function removeRecord(index: number, source: DataRow | undefined): void {
    if (!canRemoveRecord(index, source)) return;
    try { stage({ kind: 'delete', row: index }); setError(''); }
    catch (reason) { setError(errorMessage(reason)); }
  }

  /** 文件恢复由引擎完整核对后交付新页和整批草稿，保存仍保留现有编辑和历史。 */
  function transferDraftFile() {
    const mode = draftFile, pageToken = page?.pageToken, original = draftRef.current;
    if (!mode || !pageToken || issued.current !== pageToken || !layoutScope.current.current() || lease.current ||
        requiresRefresh || (mode === 'save' ? !original.length : !!original.length)) return;
    void run(async isCurrent => {
      if (mode === 'save') {
        const result = await invoke('postgres.table.draft.save', { ...target, pageToken, changes: original.map(entry => entry.change) });
        if (result && isCurrent()) setMessage(draftFilesText.saved(result.name));
      } else {
        const result = await invoke('postgres.table.draft.restore', { ...target, pageToken });
        if (result && await publishPage(result.page, result.view, isCurrent) && isCurrent()) {
          const filter = result.view.filter;
          const quick = filter && 'text' in filter ? filter : undefined;
          setFilterColumn(quick?.column ?? result.page.columns[0]?.name ?? '');
          setFilterText(quick?.text ?? '');
          closeAdvancedFilters();
          setChanges(result.entries);
          setMessage(draftFilesText.restored(result.name, result.entries.length));
        }
      }
      if (isCurrent()) setDraftFile(undefined);
    }, () => setDraftFile(undefined));
  }

  /** 预览包含服务端构建的参数语句，点击确认前没有写库。 */
  function prepare() {
    const pageToken = page?.exportToken;
    if (!pageToken || !draft.length || requiresRefresh || filteredUpdate || draftFile || transferIntent || queryTemplateOwner.current || insertDraftOwner.current || batchOwner.current || templateOwner.current || inlineOwner.current || pasteOwner.current || recordInput.current) return;
    void run(async isCurrent => {
      const result = await invoke('postgres.table.preview', { ...target, pageToken, changes: draft.map(item => item.change) });
      if (isCurrent()) setPreview(result);
    });
  }

  /** 原预览只用一次。确认回滚后保留草稿，终态待核对时冻结编辑。 */
  function apply() {
    const pageToken = page?.exportToken;
    if (!pageToken || !preview || !active) return;
    const match = preview.recordMatch, source = match ? transferIntent : undefined;
    if (match && (!recordMatchCurrent() || confirmedMatchTarget !== match.confirmation)) return;
    if (filteredCount !== undefined && (confirmedRows !== String(filteredCount) || issued.current !== pageToken ||
        !layoutScope.current.current() || requiresRefresh || pageConnectionVersion !== connectionVersion)) return;
    const previewToken = preview.previewToken;
    void run(async isCurrent => {
      const result = await invoke('postgres.table.apply', { ...target, pageToken, previewToken,
        ...(match ? { confirmedTarget: confirmedMatchTarget } : { includeWriteTrace: true as const }),
        ...(filteredCount === undefined ? {} : { confirmedRows: filteredCount }) });
      if (source && (result.outcome === 'committed' || result.outcome === 'unknown')) consumeStagedRecordTransfer(source.snapshot);
      if (!isCurrent()) return;
      const outcome = result.outcome === 'rolledBack' ? 'rolled-back' : result.outcome === 'notSent' ? 'not-sent' : result.outcome;
      readHistory.recordWrite(result.writeTrace, outcome);
      setPreview(undefined);
      if (source) setTransferIntent(undefined);
      if (result.outcome === 'rolledBack' && result.draftsRetained && issued.current === pageToken) {
        setMessage(result.message + ' ' + (preview.filteredDelete ? filteredDeleteText.retry :
          preview.filteredUpdate ? filteredUpdateText.retry : text.retryAfterRollback));
        if (preview.filteredUpdate && page) setFilteredUpdate({ page, fields: preview.filteredUpdate.fields });
        return;
      }
      checkedExport.clear();
      issued.current = undefined;
      history.reset(draftRef.current);
      setRequiresRefresh(true);
      setMessage(result.outcome === 'unknown' ? text.unknown + ' ' + result.message : result.message);
      if (result.outcome === 'committed') {
        history.reset([]);
        publishChanges([]);
        await read(preview.filteredDelete ? { ...options, offset: 0 } : options, isCurrent);
      }
    }, () => {
      setPreview(undefined);
      if (source) { consumeStagedRecordTransfer(source.snapshot); setTransferIntent(undefined); }
      if (!issued.current) return;
      checkedExport.clear();
      history.reset(draftRef.current);
      setRequiresRefresh(true);
      setMessage(text.unknown);
    });
  }

  const layoutOpen = layoutDialog === layoutKey;
  // 字段弹窗关闭后，原只读请求收尾前继续阻止表页发起另一个作业。
  const modalBlocked = busy || workspaceBusy || !!form || !!inlineEdit || !!pasteAppend || !!transferIntent || !!preview || !!filteredUpdate || !!exportPage || !!collectedDialog || !!importPage || !!importReview || !!sortPageToken || !!presetPage || !!columnDialog || !!batch || !!checkedDelete || !!checkedUpdate || !!checkedDuplicate || !!templateDialog || !!draftFile || !!queryTemplate || !!browsedReference || !!gridReference || layoutOpen;
  const blocked = modalBlocked || recordInputDirty;
  const headerDetails = useMemo(() => ({ showType: showFieldType, showComment: showFieldComment,
    onShowTypeChange: blocked ? undefined : setShowFieldType, onShowCommentChange: blocked ? undefined : setShowFieldComment,
    fields: new Map(page?.columns.map(column => [column.key, column])) }), [showFieldType, showFieldComment, page?.columns, blocked]);
  const frozenPage = blocked || draft.length > 0 || (presetTab && !page);
  const pagingBlocked = blocked || (requiresRefresh && draft.length > 0);
  const writable = !blocked && !requiresRefresh && !!page?.pageToken;
  const filteredColumns = page?.columns.filter(isPostgresFilteredUpdateColumn) ?? [];
  const canFilteredWrite = active && writable && !draft.length && page?.relationKind === 'r' &&
    isPostgresTableFiltered(options.filter) && pageConnectionVersion === connectionVersion;
  const canFilteredUpdate = canFilteredWrite && page.capabilities.update && !!filteredColumns.length;
  const canFilteredDelete = canFilteredWrite && page.capabilities.delete;

  /** 删除只向引擎申请原表页的只读预览，确认前没有写入。 */
  function prepareFilteredDelete() {
    const pageToken = page?.pageToken;
    if (!canFilteredDelete || !pageToken || issued.current !== pageToken || recordDirty.current ||
        recordInput.current || !layoutScope.current.current() || lease.current) return;
    setMessage('');
    void run(async isCurrent => {
      const result = await invoke('postgres.table.filteredDelete', { ...target, pageToken });
      if (!isCurrent() || issued.current !== pageToken || !layoutScope.current.current()) return;
      setConfirmedRows('');
      setPreview(result);
    });
  }

  /** 原页筛选由引擎持有。编辑器只提交赋值，成功后进入原来的一次性预览。 */
  function prepareFilteredUpdate(fields: PostgresTableField[]) {
    const pageToken = page?.pageToken;
    if (!filteredUpdate || !pageToken || filteredUpdate.page !== page || issued.current !== pageToken || recordDirty.current ||
        recordInput.current || !layoutScope.current.current() || requiresRefresh) throw Error(filteredUpdateText.stale);
    setMessage('');
    void run(async isCurrent => {
      const result = await invoke('postgres.table.filteredUpdate', { ...target, pageToken, fields });
      if (!isCurrent() || issued.current !== pageToken || !layoutScope.current.current()) return;
      setConfirmedRows('');
      setFilteredUpdate(undefined);
      setPreview(result);
    });
  }
  const canGenerateQuery = active && !blocked && !requiresRefresh && !!page?.exportToken && pageConnectionVersion === connectionVersion;

  /** 生成模板只读取本页目录，不读取或复制当前记录及待提交的值。 */
  function openQueryTemplate(filtered = false) {
    if (!canGenerateQuery || !page || issued.current !== page.exportToken || queryTemplateOwner.current ||
        !layoutScope.current.current() || lease.current || recordInput.current ||
        document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
    const intent: QueryTemplateIntent = { page, table: target.table, tab, connectionVersion, limit: resultLimit,
      ...(filtered ? { readScope: structuredClone({ filter: options.filter, sort: options.sort }) } : {}) };
    queryTemplateOwner.current = intent;
    setQueryTemplate(intent);
  }

  function queryTemplateCurrent(intent: QueryTemplateIntent) {
    const state = useWorkspace.getState();
    return queryTemplateOwner.current === intent && page === intent.page && issued.current === intent.page.exportToken &&
      state.settings.tabs.find(item => item.id === intent.tab.id) === intent.tab &&
      (state.connectionVersions[intent.tab.connectionId] ?? 0) === intent.connectionVersion &&
      state.settings.resultLimit === intent.limit && !state.activeJobs[intent.tab.id] && layoutScope.current.current() && !lease.current;
  }

  function closeQueryTemplate(intent: QueryTemplateIntent) {
    if (queryTemplateOwner.current !== intent) return;
    queryTemplateOwner.current = undefined;
    setQueryTemplate(undefined);
  }

  useLayoutEffect(() => {
    const intent = queryTemplateOwner.current;
    if (intent && !queryTemplateCurrent(intent)) closeQueryTemplate(intent);
  }, [active, page, connectionVersion, resultLimit, tab]);

  /** 只将重新核对的 SQL 和原连接库送入独立查询标签。 */
  function openGeneratedQuery(intent: QueryTemplateIntent, sql: string, kind: TableQueryTemplateKind, selection?: TableQueryTemplateOptions) {
    if (!queryTemplateCurrent(intent)) return false;
    const state = useWorkspace.getState();
    if (state.settings.tabs.length >= 100) throw Error(sqlTemplateText.tabs);
    if (buildPostgresTableQueryTemplate(intent, kind, intent.limit, selection).sql !== sql) throw Error(sqlTemplateText.changed);
    closeQueryTemplate(intent);
    state.openTab({ kind: 'query', title: intent.readScope ? filteredSelectText.queryTitle(intent.table) : sqlTemplateText.queryTitle(intent.table, kind), connectionId: intent.tab.connectionId,
      database: intent.tab.database ?? 'postgres', sql });
    return true;
  }
  const historyStatus = history.status;
  const historyEnabled = active && writable && pageConnectionVersion === connectionVersion;

  /** 草稿账本操作只接管当前渲染及原页，期间不能有输入、任务或预览。 */
  function draftHistoryCurrent(): boolean {
    if (!historyEnabled || issued.current !== page?.pageToken || !layoutScope.current.current() ||
        draftRef.current !== draft || lease.current || queryTemplateOwner.current || insertDraftOwner.current || batchOwner.current || templateOwner.current ||
        inlineOwner.current || pasteOwner.current || recordInput.current ||
        useWorkspace.getState().activeJobs[tab.id] || document.querySelector('[role="dialog"], [role="alertdialog"]')) return false;
    return true;
  }

  /** 单项用原草稿对象定位，支持本页原行和清单中的新增或其它页草稿。 */
  function discardDraftEntry(entry: DraftEntry): void {
    if (!draftHistoryCurrent() || !draft.includes(entry)) return;
    setChanges(draft.filter(item => item !== entry));
    setMessage('');
    setError('');
  }

  /** 从草稿账本一次移除选中的字段，保留原行版本、删除操作及其它页的草稿。 */
  function cellDraftAction(cell: QueryResultCopyCell, range?: GridRangeTarget<DataRow>) {
    const column = cell.column, rowKey = page?.rowKeys?.[cell.index];
    if (!rowKey || !column || page?.rows[cell.index] !== cell.row ||
        !gridLayout.columns.some(item => item === column) || !draftHistoryCurrent()) return;
    if (range && range.rows.some((row, index) => page.rows[range.startRow + index] !== row)) return;
    const keys = new Set(range?.keys ?? [column.key]);
    const rows = new Set(range ? range.rows.map((_, index) => page.rowKeys?.[range.startRow + index]) : [rowKey]);
    let changed = false;
    const next = draft.flatMap(entry => {
      const change = entry.change;
      if (!rows.has(entry.rowKey) || change.kind !== 'update') return [entry];
      const fields = change.fields.filter(field => !keys.has(field.column));
      if (fields.length === change.fields.length) return [entry];
      changed = true;
      return fields.length ? [{ ...entry, change: { ...change, fields } }] : [];
    });
    if (!changed) return;
    return { label: range ? draftHistoryText.discardRange : draftHistoryText.discardCell, run: () => {
      if (!draftHistoryCurrent()) return;
      setChanges(next);
      setMessage('');
      setError('');
    } };
  }

  function moveDraftHistory(direction: 'undo' | 'redo') {
    if (!draftHistoryCurrent()) return;
    const next = history.move(direction);
    if (!next) return;
    publishChanges(next);
    setMessage('');
    setError('');
  }

  function handleDraftHistoryKey(event: KeyboardEvent<HTMLDivElement>) {
    if (!historyEnabled || event.defaultPrevented || tableCellKeyIsComposing(event.nativeEvent)) return;
    const element = event.target;
    const action = draftHistoryKey(event, element instanceof HTMLElement && !!element.closest('[role="grid"]') &&
      !element.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"]'));
    if (!action) return;
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) moveDraftHistory(action);
  }
  const firstPage = { ...options, offset: 0, limit: pageSize };
  const appliedAdvanced = options.filter && 'rules' in options.filter ? options.filter : undefined;
  const editableFilter = pausedFilter ?? options.filter;
  const editableAdvanced = editableFilter && 'rules' in editableFilter ? editableFilter : undefined;
  const sortRules = postgresTableSortRules(options.sort);
  const sorted = sortRules.flatMap(rule => {
    const column = page?.columns.find(column => column.name === rule.column);
    return column ? [{ ...rule, column: column.key }] : [];
  });
  const sortIsCurrent = () => !!lifetime.current && active && !!sortPageToken && issued.current === sortPageToken &&
    !lease.current && !recordDirty.current;
  const presetIsCurrent = () => {
    const state = useWorkspace.getState();
    return !!lifetime.current && active && !!presetPage && issued.current === presetPage.token && !lease.current && !layout.view.pending &&
      state.settings.activeTabId === tab.id && !recordDirty.current &&
      (state.connectionVersions[tab.connectionId] ?? 0) === presetPage.connectionVersion;
  };

  /** 布局只投影列定义；网格中的行索引和内部键继续对应原页，记录和导出都使用完整列。 */
  const shownColumns = useRef<PostgresTableColumn[]>([]);
  const gridLayout = useMemo(() => {
    const columns = page?.columns ?? [], projection = exactTableLayoutProjection(columnNames, layoutView.preferences);
    const nextColumns = projection.map(item => columns[item.index]);
    // 宽度变更时保留同一组可见列的身份，避免重置原页勾选和活动格。
    if (shownColumns.current.length !== nextColumns.length || nextColumns.some((column, index) => column !== shownColumns.current[index]))
      shownColumns.current = nextColumns;
    return {
      columns: shownColumns.current,
      frozenKeys: projection.filter(item => item.frozen).map(item => columns[item.index].key),
      widths: new Map(projection.flatMap(item => item.width === undefined ? [] : [[columns[item.index].key, item.width] as const])),
    };
  }, [page?.columns, columnNames, layoutView.preferences]);

  const collectQuery = JSON.stringify([options.limit, options.filter, options.sort]);
  const collectScope = useMemo(() => ({}), [tab, layoutKey, collectQuery, requiresRefresh]);
  const collectSignature = page ? JSON.stringify([page.relationKind,
    page.columns.map(({ key, name, type, binary, generated, identityAlways }) => [key, name, type, binary, generated, identityAlways]),
    gridLayout.columns.map(({ key }) => key)]) : undefined;
  const fillSignature = page && JSON.stringify([page.relationKind, page.columns, gridLayout.columns.map(column => column.key)]);
  const fillScope = useMemo(() => ({}), [collectScope, fillSignature]);
  const duplicateSignature = page && JSON.stringify([page.relationKind, page.columns]);
  const duplicateScope = useMemo(() => ({}), [collectScope, duplicateSignature]);
  const checkedExport = useTableCheckedExport(collectScope, collectSignature);
  const cellScope = useMemo(() => ({}), [page, gridLayout.columns, connectionVersion]);
  const cellMenuEnabled = active && !frozenPage && !requiresRefresh && pageConnectionVersion === connectionVersion && !!page?.exportToken;
  const activeFilterColumn = findAnchor.current?.scope === cellScope
    ? page?.columns.find(column => column.key === selectionColumn && !column.binary) : undefined;
  const selectedFilterColumn = activeFilterColumn?.valueOptions ? activeFilterColumn : undefined;
  const selectedBoundsColumn = selectedFilterColumn ??
    (activeFilterColumn && postgresTableSpecialOrderedType(activeFilterColumn.type) ? activeFilterColumn : undefined);

  useLayoutEffect(() => {
    if (selectedFilter && (!cellMenuEnabled || recordView || selectedFilter.scope !== cellScope)) setSelectedFilter(undefined);
  }, [cellMenuEnabled, cellScope, recordView, selectedFilter]);

  /** 在打开及选中菜单项时都校验原页及活动标签，避免用旧格或其他连接的值。 */
  function canFilterCell(): boolean {
    return cellMenuEnabled && !inlineOwner.current && !!lifetime.current && issued.current === page?.exportToken && layoutScope.current.current() &&
      !lease.current && !recordDirty.current && !document.querySelector('[role="dialog"], [role="alertdialog"]');
  }

  function stageColumnFilter(key: string) {
    const column = gridLayout.columns.find(item => item.key === key);
    if (!column || !canFilterCell() || selectedFilter || columnDialog) return;
    setColumnFilterRequest({ name: column.name });
    setAdvancedFilters(true);
  }

  function cellMenuFilters(cell: QueryResultCopyCell) {
    if (!page || !canFilterCell()) return;
    try {
      const seed = postgresTableCellFilterDraft(cell, gridLayout.columns, page.rows);
      const apply = (mode: Parameters<typeof postgresTableCellFilterDraft>[3]) => {
        if (!canFilterCell()) return;
        try {
          const current = postgresTableCellFilterDraft(cell, gridLayout.columns, page.rows);
          if (current.value !== seed.value || current.operator !== seed.operator || current.column !== seed.column) return;
          setCellFilterSeed(mode ? postgresTableCellFilterDraft(cell, gridLayout.columns, page.rows, mode) : current);
          setAdvancedFilters(true);
        } catch { /* 原值失效时保留当前条件。 */ }
      };
      const actions: { label: string; run(): void }[] = [
        { label: cellFilterText.equal, run: () => apply(false) },
        { label: cellFilterText.exclude, run: () => apply(true) },
      ];
      try {
        postgresTableCellFilterDraft(cell, gridLayout.columns, page.rows, 'contains');
        actions.push(...tableCellTextActions.map(([mode, label]) => ({ label, run: () => apply(mode) })));
      } catch { /* 非文本或空值只保留原等值入口。 */ }
      try {
        postgresTableCellFilterDraft(cell, gridLayout.columns, page.rows, 'gte');
        actions.push(...tableCellBoundActions.map(([mode, label]) => ({ label, run: () => apply(mode) })));
      } catch { /* 无可靠有序类型时省略边界。 */ }
      return { label: cellFilterText.context, actions };
    } catch { return; }
  }

  /** 捕获只建立本地预览。加入条件前仍须持有原页、活动格及勾选集合。 */
  function openSelectedFilter(indices: ReadonlySet<number>, gridCurrent: () => boolean) {
    const column = selectedFilterColumn, anchor = findAnchor.current;
    const current = () => canFilterCell() && gridCurrent() && findAnchor.current === anchor;
    if (!page || !column || anchor?.scope !== cellScope || anchor.value?.key !== column.key || !current()) return;
    try {
      const values = postgresSelectedTableValues(column, page.rows, indices);
      setSelectedFilter({ scope: cellScope, column: column.name, rowCount: indices.size, values, current });
      setAdvancedFilters(true);
      setError('');
    } catch (reason) { setError(errorMessage(reason)); }
  }

  /** 选区按当前页原值取数。草稿覆盖或删除过的目标格不能作为服务器筛选值。 */
  function openRangeFilter(range: GridRangeTarget<DataRow>, exclude: boolean, gridCurrent: () => boolean) {
    const column = page?.columns.find(item => item.key === range.keys[0]);
    if (!page || !column || !canFilterCell() || !gridCurrent()) return;
    try {
      if (range.rows.some((row, index) => page.rows[range.startRow + index] !== row || draftGrid?.cell(row, column.key)))
        throw Error(selectedFilterText.unavailable);
      const indices = new Set(range.rows.map((_, index) => range.startRow + index));
      const values = postgresSelectedTableValues(column, page.rows, indices);
      const fingerprint = JSON.stringify(values);
      const current = () => {
        try { return canFilterCell() && gridCurrent() && JSON.stringify(postgresSelectedTableValues(column, page.rows, indices)) === fingerprint; }
        catch { return false; }
      };
      setSelectedFilter({ scope: cellScope, column: column.name, rowCount: indices.size, values, exclude, current });
      setAdvancedFilters(true);
      setError('');
    } catch (reason) { setError(errorMessage(reason)); }
  }

  /** 端点只能来自当前页未被草稿覆盖的可见列，区间草稿沿用高级筛选。 */
  function captureBounds(firstIndex: number, lastIndex: number, key: string, gridCurrent: () => boolean) {
    const column = gridLayout.columns.find(item => item.key === key);
    if (!page || !column) return;
    const first = page.rows[firstIndex], last = page.rows[lastIndex];
    if (!first || !last) return;
    const current = () => canFilterCell() && gridCurrent() && !draftGrid?.cell(first, column.key) && !draftGrid?.cell(last, column.key);
    return captureTableRangeBounds(() => postgresTableRangeFilterDraft(
      { column, row: first, index: firstIndex }, { column, row: last, index: lastIndex }, gridLayout.columns, page.rows),
    current, (draft, outside) => {
      setCellFilterSeed({ ...draft, operator: outside ? 'NOT BETWEEN' : 'BETWEEN' });
      setAdvancedFilters(true);
      setError('');
    });
  }

  function captureRangeBounds(range: GridRangeTarget<DataRow>, gridCurrent: () => boolean) {
    if (!page || range.rows.some((row, index) => page.rows[range.startRow + index] !== row)) return;
    return captureBounds(range.startRow, range.startRow + 1, range.keys[0], gridCurrent);
  }

  /** 选择必须属于当前结果网格，活动格只用来确定字段。 */
  function stageCheckedBounds(indices: ReadonlySet<number>, gridCurrent: () => boolean, outside: boolean): void {
    const column = selectedBoundsColumn, anchor = findAnchor.current;
    const current = () => gridCurrent() && findAnchor.current === anchor && canFilterCell();
    if (indices.size !== 2 || !column || anchor?.scope !== cellScope || anchor.value?.key !== column.key || !current()) return;
    const [first, last] = indices;
    const stage = captureBounds(first, last, column.key, current);
    if (stage) stage(outside);
    else if (current()) setError(selectedFilterText.checkedBoundsUnavailable);
  }

  const canChangeGrid = !recordView && active && writable && pageConnectionVersion === connectionVersion;
  const canEditGrid = canChangeGrid && !!page?.capabilities.update;
  const fillColumns = gridLayout.columns.filter(postgresBatchEditableColumn);
  const editColumns = page?.columns.filter(postgresBatchEditableColumn) ?? [];

  function closeBatch(intent: BatchSelection) {
    if (batchOwner.current !== intent) return;
    batchOwner.current = undefined;
    setBatch(undefined);
  }

  useLayoutEffect(() => {
    if (batch && (!active || batch.scope !== cellScope || !layoutScope.current.current())) closeBatch(batch);
  }, [active, cellScope, batch]);

  function canBatch(kind: BatchSelection['kind'], selected: ReadonlySet<number>): boolean {
    const permitted = kind === 'duplicate' ? canChangeGrid && !!page?.capabilities.insert && !page.truncated :
      kind === 'delete' ? canChangeGrid && !!page?.capabilities.delete :
      canEditGrid && (kind === 'fill' ? !!fillColumns.length : !!editColumns.length);
    return permitted && !!selected.size && selected.size <= postgresTableLimits.changes &&
      [...selected].every(row => {
        const key = page?.rowKeys?.[row];
        return !!page?.rows[row] && (kind === 'duplicate' || !!key) &&
          (!key || !draft.some(entry => entry.rowKey === key && entry.change.kind === 'delete'));
      });
  }

  /** 窗口绑定已勾选的网格代次、原表页与完整草稿，确认前没有数据库请求。 */
  function openBatch(kind: BatchSelection['kind'], selected: ReadonlySet<number>, gridCurrent: () => boolean) {
    if (!page?.pageToken || !canBatch(kind, selected) || !gridCurrent() || batchOwner.current ||
        !layoutScope.current.current() || lease.current || inlineOwner.current || recordInput.current ||
        document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
    const source = { scope: cellScope, page, selected, originalDraft: draftRef.current, gridCurrent };
    const prior = (key: string) => source.originalDraft.find(entry => entry.rowKey === key)?.change;
    try {
      const intent: BatchSelection = kind === 'delete'
        ? { ...source, kind, plan: postgresBatchDeletePlan(page, selected, prior) }
        : kind === 'edit' ? { ...source, kind, rows: postgresBatchRows(page, selected, prior) }
          : kind === 'duplicate' ? { ...source, kind, plan: postgresBatchDuplicatePlan(page, selected, prior) } : { ...source, kind };
      batchOwner.current = intent;
      setBatch(intent);
    } catch (reason) { setError(errorMessage(reason)); }
  }

  function stageBatch(intent: BatchSelection, build: () => { changes: PostgresTableChange[]; remove?: ReadonlySet<string> }) {
    const batchText = batchLabels[intent.kind];
    if (batchOwner.current !== intent || intent.page !== page || cellScope !== intent.scope ||
        !intent.gridCurrent() || issued.current !== intent.page.pageToken || !layoutScope.current.current() ||
        lease.current || requiresRefresh || draftRef.current !== intent.originalDraft) throw Error(batchText.stale);
    const { changes, remove } = build(), count = changes.length + (remove?.size ?? 0);
    if (count && !stageChanges(changes, { remove, group: intent.kind })) throw Error(batchText.stale);
    closeBatch(intent);
    setError('');
    setMessage(count ? batchText.staged(count) : intent.kind === 'edit' ? batchEditText.unchanged : fillText.unchanged);
  }
  const canFind = !recordView && active && !!page?.exportToken && !blocked && !requiresRefresh && pageConnectionVersion === connectionVersion;
  const findScope = useMemo(() => ({}), [cellScope, draft]);
  const draftGrid = useMemo(() => page && draft.length ? postgresDraftGrid(page, draft) : undefined, [page, draft]);
  const latestFindScope = useRef(findScope);
  latestFindScope.current = findScope;
  const gridReferenceScope = useMemo(() => ({}), [tab, findScope, requiresRefresh, recordView, active]);
  const latestGridReferenceScope = useRef(gridReferenceScope);
  latestGridReferenceScope.current = gridReferenceScope;
  const findRows = useMemo(() => page && findRequest
    ? postgresFindRows(page, key => draft.find(entry => entry.rowKey === key)?.change) : [], [page, draft, !!findRequest]);

  const [checkedFindRows, setCheckedFindRows] = useState<ResultCheckedRows>();
  const matchRowsRef = useRef<GridMatchRowsAction<number>>(null);
  /** 查找保留原页行索引，网格再按当前草稿状态及原勾选入口处理。 */
  function changeFindMatches(matches: ReadonlySet<string>, checked: boolean): void {
    if (!findRequest || !findIsCurrent()) return;
    const indices = new Set<number>();
    for (const id of matches) {
      const index = Number(id);
      if (!Number.isSafeInteger(index) || index < 0 || findRows[index]?.id !== id) return;
      indices.add(index);
    }
    matchRowsRef.current?.(indices, checked);
  }

  /** 查找、替换和跳行只接纳活动标签的当前页；草稿、筛选或列位置变化都换代。 */
  function findIsCurrent() {
    return canFind && !!lifetime.current && latestFindScope.current === findScope && draftRef.current === draft &&
      issued.current === page?.exportToken && layoutScope.current.current() && !lease.current && !inlineOwner.current && !pasteOwner.current &&
      !document.querySelector('[role="dialog"], [role="alertdialog"]');
  }

  const deletePage = deletePages.find(item => item.offset === options.offset);
  useLayoutEffect(() => {
    publishDeletePages([]);
    if (checkedDeleteRef.current) {
      checkedDeleteRef.current = undefined;
      setCheckedDelete(undefined);
    }
  }, [collectScope]);
  useLayoutEffect(() => {
    if (!active && checkedDeleteRef.current) {
      checkedDeleteRef.current = undefined;
      setCheckedDelete(undefined);
    }
  }, [active]);

  /** 复用本页主键确认快照，晚到的勾选或翻页不能将同名行号写入别的原页。 */
  function collectDeletePage(selected: ReadonlySet<number>, current: () => boolean) {
    if (!page || !canBatch('delete', selected) || !findIsCurrent() || !current() || deletePagesRef.current !== deletePages) return;
    try {
      const source = capturePostgresCheckedDelete(page, options.offset, selected, draftRef.current);
      const next = [...deletePages.filter(item => item.offset !== options.offset), source];
      if (next.length > postgresTableLimits.draftPages) throw Error(deleteText.pagesLimit);
      if (next.reduce((count, item) => count + item.targets.length, 0) > postgresTableLimits.changes) throw Error(deleteText.rowsLimit);
      postgresCheckedPagePins(history.pins(), [...next, ...fillPagesRef.current, ...duplicatePagesRef.current]);
      publishDeletePages(next);
      setError('');
    } catch (reason) { setError(errorMessage(reason)); }
  }

  function closeCheckedDelete(intent: CheckedDeleteIntent) {
    if (checkedDeleteRef.current !== intent) return;
    checkedDeleteRef.current = undefined;
    setCheckedDelete(undefined);
  }

  function openCheckedDelete() {
    if (!page?.pageToken || !canChangeGrid || !findIsCurrent() || checkedDeleteRef.current || deletePagesRef.current !== deletePages) return;
    try {
      const originalDraft = draftRef.current, pageToken = page.pageToken;
      const planned = planPostgresCheckedDelete(deletePages, originalDraft);
      validateChanges(planned.entries, pageToken);
      const intent = { ...planned, source: deletePages, originalDraft, pageToken, scope: collectScope };
      checkedDeleteRef.current = intent;
      setCheckedDelete(intent);
    } catch (reason) { setError(errorMessage(reason)); }
  }

  /** 整批使用收集时的原令牌，一步撤销可恢复所有被替换的更新草稿。 */
  function stageCheckedDelete(intent: CheckedDeleteIntent) {
    if (checkedDeleteRef.current !== intent || deletePagesRef.current !== intent.source || draftRef.current !== intent.originalDraft ||
        intent.scope !== collectScope || issued.current !== intent.pageToken || !layoutScope.current.current() ||
        lease.current || requiresRefresh || recordInput.current) throw Error(deleteText.stale);
    if (intent.source.some(item => !postgresCheckedPageCurrent(item))) throw Error(deleteText.pagesExpired);
    validateChanges(intent.entries, intent.pageToken);
    setChanges(intent.entries, 'delete');
    publishDeletePages([]);
    closeCheckedDelete(intent);
    setError('');
    setMessage(deleteText.staged(intent.plan.rows.length));
  }

  const fillPage = fillPages.find(item => item.offset === options.offset);
  function closeCheckedUpdate(intent: CheckedUpdateIntent) {
    if (checkedUpdateRef.current !== intent) return;
    checkedUpdateRef.current = undefined;
    setCheckedUpdate(undefined);
  }

  useLayoutEffect(() => {
    publishFillPages([]);
    if (checkedUpdateRef.current) closeCheckedUpdate(checkedUpdateRef.current);
  }, [fillScope]);
  useLayoutEffect(() => {
    if (!active && checkedUpdateRef.current) closeCheckedUpdate(checkedUpdateRef.current);
  }, [active]);
  /** 同步观察活动标签、连接或作业切换，避免快速切走再切回后旧弹窗仍可暂存。 */
  useEffect(() => useWorkspace.subscribe((state, previous) => {
    const intent = checkedUpdateRef.current;
    if (intent && (state.settings.activeTabId !== tab.id || state.settings.tabs.find(item => item.id === tab.id) !== tab ||
        state.connections.find(item => item.id === tab.connectionId) !== previous.connections.find(item => item.id === tab.connectionId) ||
        (state.connectionVersions[tab.connectionId] ?? 0) !== connectionVersion || state.activeJobs[tab.id])) closeCheckedUpdate(intent);
  }), [tab, connectionVersion]);

  /** 保留原令牌和有界字段原值，刷新当前页的收集会明确替换该页来源。 */
  function collectFillPage(selected: ReadonlySet<number>, current: () => boolean) {
    if (!page || !canBatch('fill', selected) || !findIsCurrent() || !current() || fillPagesRef.current !== fillPages) return;
    try {
      const other = fillPages.filter(item => item.offset !== options.offset);
      const count = other.reduce((total, item) => total + item.rows.length, selected.size);
      if (count > postgresTableLimits.changes) throw Error(fillText.rowsLimit);
      const remaining = other.reduce((budget, item) => budget - item.bytes, postgresCheckedFillBytes);
      const captured = capturePostgresCheckedFill(page, options.offset, fillColumns, selected, draftRef.current, remaining);
      const next = [...other, captured];
      postgresCheckedPagePins(history.pins(), [...deletePagesRef.current, ...next, ...duplicatePagesRef.current]);
      publishFillPages(next);
      setError('');
    } catch (reason) { setError(errorMessage(reason)); }
  }

  function openCheckedUpdate(kind: CheckedUpdateIntent['kind']) {
    if (!page?.pageToken || !canEditGrid || !findIsCurrent() || checkedUpdateRef.current || fillPagesRef.current !== fillPages || !fillPages.length) return;
    try {
      if (fillPages.some(item => !postgresCheckedPageCurrent(item))) throw Error(fillText.pagesExpired);
      const columns = fillColumns.filter(column => fillPages.every(item => item.columns.has(column.key)));
      if (!columns.length) throw Error(fillText.fields);
      const groups = [...fillPages].sort((left, right) => left.offset - right.offset).map(item =>
        ({ index: Math.floor(item.offset / options.limit) + 1, count: item.rows.length }));
      const originalDraft = draftRef.current;
      const base = { source: fillPages, originalDraft, columns, groups,
        count: groups.reduce((count, group) => count + group.count, 0), pageToken: page.pageToken, scope: fillScope };
      const intent: CheckedUpdateIntent = kind === 'fill' ? { ...base, kind }
        : { ...base, kind, plan: planPostgresCheckedEdit(fillPages, columns, originalDraft, options.limit) };
      checkedUpdateRef.current = intent;
      setCheckedUpdate(intent);
    } catch (reason) { setError(errorMessage(reason)); }
  }

  /** 跨页更新共用选区与草稿的占用检查，再用原账本合同验证整组变更。 */
  function stageCheckedUpdate(intent: CheckedUpdateIntent, build: () => { entries: DraftEntry[]; count: number }) {
    const labels = intent.kind === 'fill' ? fillText : batchEditText;
    const dialogs = [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')];
    if (checkedUpdateRef.current !== intent || fillPagesRef.current !== intent.source || draftRef.current !== intent.originalDraft ||
        intent.scope !== fillScope || issued.current !== intent.pageToken || !layoutScope.current.current() ||
        dialogs.length !== 1 || dialogs[0].getAttribute('aria-label') !== labels.collectedTitle ||
        lease.current || requiresRefresh || recordInput.current || inlineOwner.current || useWorkspace.getState().activeJobs[tab.id]) throw Error(labels.stale);
    const planned = build();
    validateChanges(planned.entries, intent.pageToken);
    setChanges(planned.entries, intent.kind);
    closeCheckedUpdate(intent);
    setError('');
    setMessage(planned.count ? labels.staged(planned.count) : labels.unchanged);
  }

  const duplicatePage = duplicatePages.find(item => item.offset === options.offset);
  function closeCheckedDuplicate(intent: CheckedDuplicateIntent) {
    if (checkedDuplicateRef.current !== intent) return;
    checkedDuplicateRef.current = undefined;
    setCheckedDuplicate(undefined);
  }

  useLayoutEffect(() => {
    publishDuplicatePages([]);
    if (checkedDuplicateRef.current) closeCheckedDuplicate(checkedDuplicateRef.current);
  }, [duplicateScope]);
  useLayoutEffect(() => {
    if (!active && checkedDuplicateRef.current) closeCheckedDuplicate(checkedDuplicateRef.current);
  }, [active]);
  /** 同一轮切换标签或连接后再恢复，也不能复活旧窗口的副本输入。 */
  useEffect(() => useWorkspace.subscribe((state, previous) => {
    const intent = checkedDuplicateRef.current;
    if (intent && (state.settings.activeTabId !== tab.id || state.settings.tabs.find(item => item.id === tab.id) !== tab ||
        state.connections.find(item => item.id === tab.connectionId) !== previous.connections.find(item => item.id === tab.connectionId) ||
        (state.connectionVersions[tab.connectionId] ?? 0) !== connectionVersion || state.activeJobs[tab.id])) closeCheckedDuplicate(intent);
  }), [tab, connectionVersion]);

  function collectDuplicatePage(selected: ReadonlySet<number>, current: () => boolean) {
    if (!page || !canBatch('duplicate', selected) || !findIsCurrent() || !current() || duplicatePagesRef.current !== duplicatePages) return;
    try {
      const other = duplicatePages.filter(item => item.offset !== options.offset);
      const count = other.reduce((total, item) => total + item.rows.length, selected.size);
      if (count > postgresTableLimits.changes) throw Error(batchDuplicateText.rowsLimit);
      const remaining = other.reduce((budget, item) => budget - item.bytes, postgresCheckedDuplicateBytes);
      const captured = capturePostgresCheckedDuplicate(page, options.offset, selected, remaining);
      const next = [...other, captured];
      postgresCheckedPagePins(history.pins(), [...deletePagesRef.current, ...fillPagesRef.current, ...next]);
      publishDuplicatePages(next);
      setError('');
    } catch (reason) { setError(errorMessage(reason)); }
  }

  function openCheckedDuplicate() {
    if (!page?.pageToken || !page.capabilities.insert || !canChangeGrid || !findIsCurrent() || checkedDuplicateRef.current ||
        duplicatePagesRef.current !== duplicatePages || !duplicatePages.length) return;
    try {
      const originalDraft = draftRef.current;
      const plan = planPostgresCheckedDuplicate(duplicatePages, page.columns, originalDraft, options.limit);
      const intent = { source: duplicatePages, originalDraft, plan, page, scope: duplicateScope };
      checkedDuplicateRef.current = intent;
      setCheckedDuplicate(intent);
    } catch (reason) { setError(errorMessage(reason)); }
  }

  /** 窗口只暂存新增。每条副本保留准确来源令牌并合用原草稿预算。 */
  function stageCheckedDuplicate(intent: CheckedDuplicateIntent, inputs: PostgresBatchEditInput) {
    const dialogs = [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')];
    if (checkedDuplicateRef.current !== intent || duplicatePagesRef.current !== intent.source || draftRef.current !== intent.originalDraft ||
        intent.page !== page || !page.pageToken || intent.scope !== duplicateScope || issued.current !== page.pageToken || !layoutScope.current.current() ||
        dialogs.length !== 1 || dialogs[0].getAttribute('aria-label') !== batchDuplicateText.collectedTitle ||
        lease.current || requiresRefresh || recordInput.current || inlineOwner.current || useWorkspace.getState().activeJobs[tab.id]) throw Error(batchDuplicateText.stale);
    const next = intent.plan.entries(inputs);
    validateChanges(next, page.pageToken);
    setChanges(next, 'duplicate');
    closeCheckedDuplicate(intent);
    setError('');
    setMessage(batchDuplicateText.staged(intent.plan.rows.length));
  }



  /** 收集只从当前原页与当前勾选快照投影，草稿值及后来页面不能进入文件。 */
  function checkedExportCurrent(): boolean {
    return checkedExport.current() && findIsCurrent() && !draftRef.current.length && !recordInput.current;
  }

  function collectCheckedPage(selected: ReadonlySet<number>, current: () => boolean): void {
    if (!page || !checkedExportCurrent() || !current()) return;
    try {
      const snapshot = selected.size ? structuredClone(projectQueryResultRows(page, gridLayout.columns,
        [...selected].sort((left, right) => left - right))) : undefined;
      checkedExport.replace(options.offset, snapshot, undefined, !!page.exportToken && isPostgresSqlExportRelation(page.relationKind));
      setError('');
    } catch (reason) { setError(errorMessage(reason)); }
  }

  function openFind(replace: boolean, column?: string) {
    if (findIsCurrent() && (!replace || canEditGrid) && (column === undefined || gridLayout.columns.some(item => item.key === column))) {
      setFindRequest({ replace, column });
    }
  }

  useUiCommandScope('tab:' + tab.id, {
    find: { enabled: canFind, run: () => openFind(false) },
    replace: { enabled: canEditGrid, run: () => openFind(true) },
    'sql-goto-line': { enabled: canFind && !!page?.rows.length && !!gridLayout.columns.length,
      run: () => { if (findIsCurrent()) openFocusedGridRowJump(); } },
  }, { active, contextKey: page?.exportToken });

  function stageFind(scope: object, plan: PostgresFindPlan) {
    if (!findIsCurrent() || !canEditGrid || scope !== findScope || !stageChanges(plan.changes)) throw Error(findText.stale);
    setMessage(findText.staged(plan.changes.length));
    setError('');
  }
  const canPasteAppend = active && writable && !!page?.capabilities.insert && pageConnectionVersion === connectionVersion &&
    gridLayout.columns.some(column => !column.generated);
  const canCaptureTransfer = cellMenuEnabled && !page?.truncated && gridLayout.columns.length > 0 &&
    gridLayout.columns.length <= postgresTableLimits.fields;
  const canStageTransfer = !!page?.capabilities.insert && page.columns.some(column => !column.generated);
  const canAcceptTransfer = active && !blocked && !requiresRefresh && pageConnectionVersion === connectionVersion && !!page?.exportToken &&
    (canStageTransfer || !!page.canMatchRecords);
  const canReceiveTransfer = canAcceptTransfer && !!transfer && !samePostgresTransferTable(transfer.source, transferTable);

  useLayoutEffect(() => {
    if (transferIntent && (!active || transferIntent.scope !== cellScope || !transferIntent.current())) {
      setTransferIntent(undefined);
      if (preview?.recordMatch && !lease.current) closePreview();
    }
  });

  /** 直接进入与手动菜单相同的映射，仍绑定当前页票据及连接目录。 */
  function openTransfer(source: RecordTransferInput): void {
    if (!canAcceptTransfer || !source.current() || samePostgresTransferTable(source.snapshot.source, transferTable) ||
        !page?.exportToken || page.exportToken !== issued.current || !layoutScope.current.current() ||
        lease.current || recordInput.current) return;
    if (pageCatalog.current !== useWorkspace.getState().connections) { setError(transferText.refreshTarget); return; }
    setError(''); setTransferIntent({ ...source, scope: cellScope });
  }

  useEffect(() => {
    if (!stagedDraftTransfer || !active || busy || workspaceBusy || document.querySelector(appModalSelector)) return;
    if ((!page && error) || requiresRefresh ||
        (page && !canStageTransfer && !page.canMatchRecords)) {
      stagedDraftTransfer.finish(transferText.targetPicker.unavailable);
      return;
    }
    if (canAcceptTransfer && page?.exportToken === issued.current && layoutScope.current.current() &&
        stagedDraftTransfer.finish()) openTransfer(stagedDraftTransfer.source);
  });

  /** 只保留可见字段的数据库原值，源页草稿及操作状态保持独立。 */
  function captureTransfer(selected: ReadonlySet<number>, gridCurrent: () => boolean) {
    if (!canCaptureTransfer || !page || issued.current !== page.exportToken || !layoutScope.current.current() ||
        lease.current || recordInput.current || !gridCurrent()) return;
    try {
      const snapshot = capturePostgresRecordTransfer(transferTable, page, gridLayout.columns, selected);
      usePostgresRecordTransfer.setState({ snapshot });
      setError(''); setMessage(transferText.captured(snapshot.rows.length));
    } catch (reason) { setError(errorMessage(reason)); }
  }

  /** 收集的记录来自各次原页读取，按页序暂存到现有跨库目标入口。 */
  function captureCollectedTransfer(choose?: (snapshot: PostgresRecordTransfer) => void): void {
    const collection = checkedExport.value;
    if (!collection || !checkedExportCurrent()) return;
    try {
      const snapshot = capturePostgresCollectedTransfer(transferTable, collection.result, gridLayout.columns);
      if (choose) { choose(snapshot); return; }
      usePostgresRecordTransfer.setState({ snapshot });
      setError('');
      setMessage(transferText.tableCapturedToNetwork(snapshot.rows.length));
    } catch (reason) { setError(errorMessage(reason)); }
  }

  /** 目标页、会话快照及活动标签都核对后才加入一组可撤销的新增草稿。 */
  function stageTransfer(mapping: ReadonlyMap<string, string>) {
    if (pageCatalog.current !== useWorkspace.getState().connections) throw Error(transferText.refreshTarget);
    if (!transferIntent || !page?.pageToken || issued.current !== page.pageToken || transferIntent.scope !== cellScope ||
        !transferIntent.current() || !layoutScope.current.current() ||
        recordInput.current || lease.current || samePostgresTransferTable(transferIntent.snapshot.source, transferTable)) throw Error(transferText.stale);
    const changes = postgresTransferChanges(transferIntent.snapshot, page, mapping);
    if (!stageChanges(changes)) throw Error(transferText.stale);
    setTransferIntent(undefined);
    consumeStagedRecordTransfer(transferIntent.snapshot);
    setError(''); setMessage(transferText.staged(changes.length));
  }

  /** 按键写入始终绑定原表页和来源，已有草稿或撤销记录留在目标页。 */
  function recordMatchCurrent(): boolean {
    return !!transferIntent && !!page?.canMatchRecords && !!page.exportToken && issued.current === page.exportToken &&
      transferIntent.scope === cellScope && transferIntent.current() && layoutScope.current.current() &&
      pageCatalog.current === useWorkspace.getState().connections && !requiresRefresh && !recordInput.current &&
      !draftRef.current.length && !history.status.undo && !history.status.redo && !layout.view.dirty;
  }
  function loadRecordMatchKeys(): void {
    if (!recordMatchCurrent() || !page?.exportToken) { setError(transferText.matchDraft); return; }
    const intent = transferIntent, pageToken = page.exportToken;
    void run(async isCurrent => {
      const matchKeys = await invoke('postgres.table.recordMatchKeys', { ...target, pageToken });
      if (!isCurrent() || !recordMatchCurrent()) return;
      setTransferIntent(value => value && value === intent ? { ...value, matchKeys } : value);
    });
  }
  function prepareRecordMatch(mapping: ReadonlyMap<string, string>, conflict: PostgresImportConflict): void {
    if (!recordMatchCurrent() || !transferIntent?.matchKeys || !page?.exportToken) throw Error(transferText.stale);
    const pageToken = page.exportToken, records = postgresTransferMatchRecords(transferIntent.snapshot, page, mapping, conflict.mode);
    void run(async isCurrent => {
      const result = await invoke('postgres.table.recordMatchPreview', { ...target, pageToken, ...records, conflict });
      if (!isCurrent() || !recordMatchCurrent()) {
        await invoke('postgres.table.release', { ...target, pageToken, previewToken: result.previewToken }).catch(() => {});
        return;
      }
      setConfirmedMatchTarget(''); setPreview(result);
    });
  }
  function closePreview(): void {
    if (busy || lease.current) return;
    if (preview?.recordMatch && page?.exportToken) {
      void invoke('postgres.table.release', { ...target, pageToken: page.exportToken, previewToken: preview.previewToken }).catch(reason => setError(errorMessage(reason)));
      setTransferIntent(undefined);
    }
    setPreview(undefined);
  }

  /** 空网格的原生粘贴只给当前新增窗口附加一次输入，暂存仍由窗口明确触发。 */
  function openPasteAppend(data?: DataTransfer) {
    if (!canPasteAppend || issued.current !== page?.pageToken || lease.current || inlineOwner.current || pasteOwner.current ||
        !layoutScope.current.current() || (data && page?.rows.length) ||
        document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
    try {
      const input: PasteAppendInput = { scope: cellScope, initial: data && postgresClipboardInput(data) };
      pasteOwner.current = input;
      setPasteAppend(input);
      setError('');
    } catch (reason) { setError(errorMessage(reason)); }
  }

  function closePasteAppend(owner: PasteAppendInput) {
    if (pasteOwner.current !== owner) return;
    pasteOwner.current = undefined;
    setPasteAppend(undefined);
  }

  /** 只消费当前页剪贴板计划，读取、预览和提交由既有按钮独立触发。 */
  function stageGridPaste(start: string, source: { plain: string; typed?: string }, cell?: QueryResultCopyCell, owner?: PasteAppendInput,
    range?: GridRangeTarget<DataRow>) {
    if (!page?.pageToken || issued.current !== page.pageToken || !layoutScope.current.current() || lease.current ||
      inlineOwner.current || requiresRefresh || pasteOwner.current !== owner) throw Error(pasteText.expired);
    if (cell) {
      if (!canEditGrid || !cell.column || page.rows[cell.index] !== cell.row || !gridLayout.columns.some(column => column === cell.column) ||
        document.querySelector('[role="dialog"], [role="alertdialog"]')) throw Error(pasteText.expired);
    } else if (owner?.scope !== cellScope || !page.capabilities.insert) throw Error(pasteText.expired);
    if (range) {
      const first = gridLayout.columns.findIndex(column => column.key === range.keys[0]);
      if (!cell || first < 0 || range.rows.some((row, index) => page.rows[range.startRow + index] !== row) ||
          range.keys.some((key, index) => gridLayout.columns[first + index]?.key !== key)) throw Error(rangePasteText.stale);
    }
    const changes = postgresGridPasteChanges(page, gridLayout.columns, range?.keys[0] ?? start, source, range?.startRow ?? cell?.index,
      key => draftRef.current.find(entry => entry.rowKey === key)?.change,
      range ? { rows: range.rows.length, columns: range.keys.length } : undefined, !!cell);
    if (!stageChanges(changes)) throw Error(pasteText.expired);
    if (owner) closePasteAppend(owner);
    setError('');
    const appended = cell ? changes.filter(change => change.kind === 'insert').length : 0;
    setMessage(appended ? pasteText.staged(changes.length) + ' ' + rangePasteText.appended(appended) : pasteText.staged(changes.length));
  }

  function quickValueTarget(cell: QueryResultCopyCell, kind: GridQuickValue) {
    if (!canEditGrid || !page || page.rows[cell.index] !== cell.row || !gridLayout.columns.some(column => column === cell.column))
      return;
    const column = page.columns.find(column => column === cell.column), rowKey = page.rowKeys?.[cell.index];
    if (!column || !rowKey || !postgresQuickValueAllowed(column, kind)) return;
    const original = ownCell(cell.row, column.key);
    if (original === undefined) return;
    const prior = draftRef.current.find(entry => entry.rowKey === rowKey)?.change;
    if (prior?.kind === 'delete') return;
    return { column, rowKey, original, fields: prior?.kind === 'update' ? prior.fields : [] };
  }

  function fillGridRange(range: GridRangeTarget<DataRow>, input: GridRangeFillInput) {
    if (!page || !canEditGrid || !findIsCurrent() || recordInput.current ||
        range.rows.some((row, index) => page.rows[range.startRow + index] !== row)) throw Error(rangeFillText.stale);
    const columns = range.keys.map(key => {
      const column = gridLayout.columns.find(item => item.key === key);
      if (!column) throw Error(rangeFillText.stale);
      return column;
    });
    const prior = (key: string) => draftRef.current.find(entry => entry.rowKey === key)?.change;
    const { kind } = input;
    let changes;
    if (kind === 'left' || kind === 'right') changes = postgresRangeFillAcross(page, columns, range, kind, prior);
    else if (kind === 'uuid') changes = postgresRangeFillUuid(page, columns, range.startRow, range.rows.length, prior);
    else if (kind === 'sequence') changes = postgresRangeFillSequence(page, columns, range, input, prior);
    else if (kind === 'down' || kind === 'up') changes = postgresRangeFillFromRow(page, columns, range, kind, prior);
    else changes = postgresRangeFillConstant(page, columns, range.startRow, range.rows.length, input, prior);
    if (changes.length && !stageChanges(changes)) throw Error(rangeFillText.stale);
    setError('');
    setMessage('');
  }

  /** 暂存仍沿用准确原行；值恢复为原值时只移除该格的差异。 */
  function setQuickValue(cell: QueryResultCopyCell, kind: GridQuickValue): void {
    if (!findIsCurrent() || recordInput.current) return;
    const target = quickValueTarget(cell, kind);
    if (!target) return;
    const key = target.column.key, value = gridQuickValueAssignment(kind);
    const previous = target.fields.find(field => field.column === key)?.value;
    if (previous ? previous.mode === 'null' && value === null || previous.mode === 'text' && previous.value === value : target.original === value) return;
    const fields = target.fields.filter(field => field.column !== key);
    if (value !== target.original) fields.push({ column: key, value: value === null ? { mode: 'null' } : { mode: 'text', value } });
    try {
      const applied = fields.length ? stageChanges([{ kind: 'update', row: cell.index, fields }]) :
        stageChanges([], { remove: new Set([target.rowKey]) });
      if (applied) { setError(''); setMessage(''); }
    } catch (reason) { setError(errorMessage(reason)); }
  }

  /** 所有单格编辑入口共用字段及原行身份校验；字节仍走原查看和记录表单。 */
  function inlineEditTarget(cell: QueryResultCopyCell) {
    if (!canEditGrid || !page || inlineOwner.current || lease.current || issued.current !== page.pageToken ||
      !layoutScope.current.current() || page.rows[cell.index] !== cell.row ||
      document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
    const column = page.columns.find(column => column === cell.column);
    const rowKey = page.rowKeys?.[cell.index];
    if (!column || column.generated || column.binary || !rowKey) return;
    const raw = ownCell(cell.row, column.key);
    if (raw === undefined || (raw !== null && typeof raw === 'object')) return;
    const prior = draft.find(entry => entry.rowKey === rowKey)?.change;
    if (prior?.kind === 'delete') return;
    const staged = prior?.kind === 'update' ? prior.fields.find(field => field.column === column.key)?.value : undefined;
    if (staged?.mode === 'binary') return;
    return { column, rowKey, raw, staged };
  }

  function openInlineEdit(cell: QueryResultCopyCell, anchor: HTMLElement, typed?: string): boolean {
    const target = inlineEditTarget(cell);
    if (!target) return false;
    const { column, rowKey, raw, staged } = target;
    const originalText = raw === null ? '' : cellText(raw);
    const initial = staged ?? (raw === null ? { mode: 'null' } : { mode: 'text', value: originalText });
    const owner: InlineEdit = { scope: cellScope, cell, column, rowKey, anchor, originalText, initial, typed };
    inlineOwner.current = owner;
    useWorkspace.getState().setDirty(tab.id, true);
    setInlineEdit(owner);
    return true;
  }

  function closeInlineEdit(owner: InlineEdit) {
    if (inlineOwner.current !== owner) return;
    inlineOwner.current = undefined;
    inlineReturnFocus.current = owner.anchor;
    setInlineEdit(undefined);
    useWorkspace.getState().setDirty(tab.id, recordDirty.current || layout.view.dirty);
  }

  useLayoutEffect(() => {
    if (inlineEdit || !active) return;
    const anchor = inlineReturnFocus.current;
    inlineReturnFocus.current = undefined;
    if (anchor?.isConnected) anchor.focus({ preventScroll: true });
  }, [active, inlineEdit]);

  /** 同一原行的其他暂存字段保留；共享 stage 继续使用首次编辑时的原页和行版本。 */
  function stageInlineEdit(owner: InlineEdit, value: PostgresInlineCellValue) {
    if (inlineOwner.current !== owner || owner.scope !== cellScope || !page?.pageToken || issued.current !== page.pageToken ||
      !layoutScope.current.current() || requiresRefresh || lease.current || page.rows[owner.cell.index] !== owner.cell.row ||
      page.rowKeys?.[owner.cell.index] !== owner.rowKey || document.querySelector('[role="dialog"], [role="alertdialog"]'))
      throw Error(text.cellEditExpired);
    const prior = draft.find(entry => entry.rowKey === owner.rowKey)?.change;
    if (prior?.kind === 'delete') throw Error(text.cellEditExpired);
    const unchanged = value.mode === owner.initial.mode && (value.mode !== 'text' || owner.initial.mode === 'text' && value.value === owner.initial.value);
    if (!unchanged) {
      const fields = prior?.kind === 'update' ? prior.fields.filter(field => field.column !== owner.column.key) : [];
      stage({ kind: 'update', row: owner.cell.index, fields: [...fields, { column: owner.column.key, value }] }, owner);
    }
    closeInlineEdit(owner);
  }

  function closeAdvancedFilters() {
    setAdvancedFilters(false);
    setCellFilterSeed(undefined);
    setSelectedFilter(undefined);
    if (columnDialog?.kind === 'values') setColumnDialog(undefined);
  }
  const canToggleFilterPause = active && !!page && pageConnectionVersion === connectionVersion && !frozenPage && !requiresRefresh &&
    (!!pausedFilter || isPostgresTableFiltered(options.filter));

  /** 暂停记录完整原条件，只读第一页成功后切换。排序、页长和输入草稿沿原显示。 */
  function toggleFilterPause(): void {
    if (!canToggleFilterPause || !page?.exportToken || issued.current !== page.exportToken ||
        !layoutScope.current.current() || layoutScope.current.key !== layoutKey || lease.current ||
        recordDirty.current || document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
    const original = options.filter;
    navigate({ ...options, offset: 0, filter: pausedFilter }, false, {}, () => {
      setFilterPause(pausedFilter || !original ? undefined : { scope: layoutKey, filter: original });
    });
  }
  /** 读回新页前保持原筛选输入；失败、忙碌或草稿阻挡时仍可核对旧条件。 */
  function clearTableFilters(): void {
    if (!active || frozenPage || !(options.filter || pausedFilter)) return;
    navigate({ ...options, offset: 0, filter: undefined }, false, {}, () => {
      setFilterPause(undefined);
      closeAdvancedFilters(); setFilterText('');
    });
  }

  const valueColumns = page?.columns.filter(column => column.valueOptions) ?? [];
  const canReadStatistics = active && !blocked && !requiresRefresh && !!page?.exportToken && pageConnectionVersion === connectionVersion;
  const canReadValues = canReadStatistics && !frozenPage && !!valueColumns.length;
  useEffect(() => {
    if (columnDialog && !columnDialog.source.current()) setColumnDialog(undefined);
  }, [active, connectionVersion, page, columnDialog]);

  /** 统计可与草稿共存。候选会加入筛选草稿，仍要求没有待提交记录。 */
  function openColumnReader(kind: 'values' | 'statistics', key?: string) {
    const pageToken = page?.exportToken, allowed = kind === 'values' ? canReadValues : canReadStatistics;
    if (!allowed || !page || !pageToken || !layoutScope.current.current() || lease.current ||
        document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
    const columns = kind === 'values' ? valueColumns : page.columns;
    const column = key === undefined ? columns.find(item => item.name === filterColumn) : columns.find(item => item.key === key);
    if (key !== undefined && (!column || columnDialog ||
        (kind === 'values' && (!canFilterCell() || selectedFilter)))) return;
    const current = () => issued.current === pageToken && layoutScope.current.current() && !lease.current &&
      (kind === 'statistics' || !recordDirty.current);
    setColumnDialog({ kind, source: { input: { ...target, pageToken }, columns, current,
      initialColumn: column?.key } });
    if (kind === 'values') setAdvancedFilters(true);
  }

  /** 仅保存明确调整后的宽度，跳过虚拟网格的自动测量和无变化事件。 */
  function resizeLayout(widths: ColumnWidths) {
    if (!layoutScope.current.current() || blocked || !layoutView.ready || layoutView.pending) return;
    const changed = new Map<string, number>();
    for (const column of gridLayout.columns) {
      const width = widths.get(column.key);
      if (width?.type === 'resized' && width.width !== gridLayout.widths.get(column.key)) changed.set(column.name, Math.round(width.width));
    }
    if (!changed.size) return;
    try { layout.set(setTableColumnWidths(layout.view.preferences, changed)); }
    catch (reason) { setError(errorMessage(reason)); }
  }

  function changeLayout(preferences: TablePreferences) { layout.set(preferences); }

  const headerFreeze = {
    current: () => layoutScope.current.current() && !blocked && layoutView.ready && !layoutView.pending,
    apply(key?: string, mode?: 'append') {
      const column = gridLayout.columns.find(column => column.key === key);
      if (key !== undefined && !column) return;
      const base = layout.view.preferences;
      try {
        changeLayout(mode === 'append' && column ? freezeTableColumn(base, column.name) : setTableFrozenThrough(base, column?.name));
      } catch (reason) { setLayoutError(errorMessage(reason)); }
    },
  };

  const columnChooserBlocked = !page || !active || blocked || recordView || !layoutView.ready || layoutView.pending;
  function applyColumnChooser(update: (current: TablePreferences) => TablePreferences) {
    if (columnChooserBlocked || !headerFreeze.current() || document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
    try { changeLayout(update(layout.view.preferences)); }
    catch (reason) { setLayoutError(errorMessage(reason)); }
  }

  const columnVisibility = {
    current: headerFreeze.current,
    canHide: gridLayout.columns.length > 1, hasHidden: layoutView.preferences.columns.some(column => column.hidden),
    apply(key?: string) {
      const column = gridLayout.columns.find(column => column.key === key);
      if (key !== undefined && !column) return;
      try { changeLayout(setTableHeaderColumnVisibility(layout.view.preferences, column?.name)); }
      catch (reason) { setLayoutError(errorMessage(reason)); }
    },
  };

  /** 只在当前显示布局移动列，数据库字段顺序和页数据保持。 */
  function reorderTableColumns(from: string, to: string): void {
    if (!headerFreeze.current()) return;
    const source = gridLayout.columns.find(column => column.key === from), targetColumn = gridLayout.columns.find(column => column.key === to);
    if (source && targetColumn) changeLayout(moveTableColumn(layout.view.preferences, source.name, targetColumn.name));
  }

  function resizeRowHeight(height: number): void {
    if (headerFreeze.current()) changeLayout(setTableRowHeight(layout.view.preferences, height));
  }

  function persistLayout(reset = false) {
    setLayoutError('');
    void layout.persist(reset).catch(reason => setLayoutError(errorMessage(reason)));
  }

  /** 用正常分页执行方案，直到服务器成功回包才替换页、条件和排序。 */
  async function applyPreset(configuration: TablePresetConfiguration): Promise<boolean> {
    if (!presetIsCurrent()) return false;
    let applied = false, failure: unknown;
    const conditions = postgresTablePresetOptions(configuration);
    await run(async isCurrent => {
      applied = await read({ ...options, ...conditions, offset: 0 }, isCurrent, { checkFilterColumns: true, presetLayout: configuration.layout });
      if (!applied) return;
      setFilterPause(undefined);
      closeAdvancedFilters();
      setFilterText(configuration.quickFilter?.text ?? '');
      if (configuration.quickFilter) setFilterColumn(configuration.quickFilter.column);
      setMessage(configuration.layout ? tablePresetsZh.appliedWithLayout : tablePresetsZh.applied);
      setPresetPage(undefined);
    }, reason => { failure = reason; });
    if (failure) throw failure;
    return applied;
  }
  const formKey = form?.row == null ? undefined : page?.rowKeys?.[form.row];
  const stagedChange = formKey ? draft.find(entry => entry.rowKey === formKey)?.change : undefined;
  const viewKey = row === null ? undefined : page?.rowKeys?.[row];
  const viewDraftEntry = viewKey ? draft.find(entry => entry.rowKey === viewKey) : undefined;
  const viewDraft = viewDraftEntry?.change;
  const canDuplicate = active && writable && pageConnectionVersion === connectionVersion && !!page?.capabilities.insert &&
    !page.truncated && row !== null && !!page.rows[row] && viewDraft?.kind !== 'delete';
  const canEditInsertDraft = active && writable && pageConnectionVersion === connectionVersion && !!page?.capabilities.insert;

  /** 只绑定当前清单中准确的一项，跨页时仍使用它首次暂存的原页和顺序。 */
  function openInsertDraft(entry: DraftEntry) {
    if (!canEditInsertDraft || !page?.pageToken || issued.current !== page.pageToken || entry.change.kind !== 'insert' ||
        !layoutScope.current.current() || insertDraftOwner.current || duplicateOwner.current || batchOwner.current ||
        templateOwner.current || inlineOwner.current || pasteOwner.current || recordInput.current || lease.current ||
        draftRef.current !== draft || !draft.includes(entry) || document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
    const source = { page, entry, change: entry.change, originalDraft: draft };
    insertDraftOwner.current = source;
    setForm({ row: null, insertion: source });
  }

  function closeInsertDraft(source: InsertDraftSource) {
    if (insertDraftOwner.current !== source) return;
    insertDraftOwner.current = undefined;
    setForm(undefined);
  }

  function insertDraftCurrent(source: InsertDraftSource) {
    return insertDraftOwner.current === source && page === source.page && issued.current === source.page.pageToken &&
      draftRef.current === source.originalDraft && layoutScope.current.current() && !requiresRefresh && !lease.current;
  }

  useLayoutEffect(() => {
    const source = insertDraftOwner.current;
    if (source && !insertDraftCurrent(source)) closeInsertDraft(source);
  }, [active, page, draft, connectionVersion, requiresRefresh]);

  /** 编辑直接替换原新增草稿。预算失败时保留旧草稿和表单输入，取消也不改变账本。 */
  function stageInsertDraft(source: InsertDraftSource, change: PostgresTableChange) {
    const pageToken = page?.pageToken;
    if (!pageToken || change.kind !== 'insert' || !insertDraftCurrent(source)) throw Error(text.insertDraftStale);
    const before = new Map(source.change.fields.map(field => [field.column, field.value]));
    const changed = before.size !== change.fields.length || change.fields.some(field => {
      const value = before.get(field.column);
      return !value || !postgresBatchValueEqual(field.value, value, null);
    });
    if (changed) {
      const next = source.originalDraft.map(entry => entry === source.entry
        ? { ...entry, change: { ...change, pageToken: source.change.pageToken } } : entry);
      validateChanges(next, pageToken);
      setChanges(next);
      setError('');
      setMessage(text.insertDraftSaved);
    }
    closeInsertDraft(source);
  }

  function closeDuplicate(source: DuplicateSource) {
    if (duplicateOwner.current !== source) return;
    duplicateOwner.current = undefined;
    setForm(undefined);
  }

  useLayoutEffect(() => {
    const source = duplicateOwner.current;
    if (source && (!active || source.scope !== cellScope || source.row !== row)) closeDuplicate(source);
  }, [active, cellScope, row]);

  /** 复制表单只取当前快照，窗内改动及取消都不会改变原记录草稿。 */
  function openDuplicate() {
    if (!canDuplicate || !page || row === null || duplicateOwner.current || issued.current !== page.pageToken ||
        !layoutScope.current.current() || lease.current || recordInput.current ||
        document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
    try {
      const originalDraft = draftRef.current;
      const prior = viewKey ? originalDraft.find(entry => entry.rowKey === viewKey)?.change : undefined;
      const source = { ...postgresRecordDuplicatePlan(page, row, prior), page, scope: cellScope,
        row, rowNumber: options.offset + row + 1, originalDraft };
      duplicateOwner.current = source;
      setForm({ row: null, duplicate: source });
    } catch (reason) { setError(errorMessage(reason)); }
  }

  function duplicateCurrent(source: DuplicateSource): boolean {
    return duplicateOwner.current === source && page === source.page && cellScope === source.scope &&
      row === source.row && draftRef.current === source.originalDraft && issued.current === page.pageToken &&
      layoutScope.current.current() && !lease.current && !requiresRefresh;
  }

  function stageDuplicate(source: DuplicateSource, change: PostgresTableChange) {
    if (change.kind !== 'insert' || !duplicateCurrent(source) || !stageChanges([change])) throw Error(duplicateText.stale);
    closeDuplicate(source);
    setError('');
    setMessage(duplicateText.staged);
  }

  const canUseTemplates = active && writable && pageConnectionVersion === connectionVersion && !!page?.capabilities.insert && !page.truncated;
  function closeRecordTemplates(owner: RecordTemplateLease) {
    if (templateOwner.current !== owner) return;
    owner.invalidate();
    templateOwner.current = undefined;
    setTemplateDialog(undefined);
  }
  useLayoutEffect(() => {
    // 选择、列布局或原页切换后立即撤权，避免迟到的弹窗回包重新接管。
    const owner = templateOwner.current;
    if (owner) closeRecordTemplates(owner);
  }, [active, cellScope, row]);

  /** 管理器绑定当前原页和草稿代次，同一表从目录或旧式别名打开时共用模板。 */
  function openRecordTemplates() {
    if (!canUseTemplates || !page?.pageToken || issued.current !== page.pageToken || !layoutScope.current.current() ||
        templateOwner.current || duplicateOwner.current || batchOwner.current || inlineOwner.current || pasteOwner.current ||
        recordInput.current || lease.current || document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
    const originalDraft = draftRef.current;
    const prior = viewKey ? originalDraft.find(entry => entry.rowKey === viewKey)?.change : undefined;
    const { schema, name } = postgresRelationName(target.table);
    const owner: RecordTemplateLease = new RecordTemplateLease(uid(), () => templateOwner.current === owner && issued.current === page.pageToken &&
      layoutScope.current.key === layoutKey && layoutScope.current.current() && !lease.current && !recordInput.current &&
      draftRef.current === originalDraft && !useWorkspace.getState().activeJobs[tab.id]);
    templateOwner.current = owner;
    setTemplateDialog({ lease: owner, target: { ...layoutTarget, table: postgresIdentifier(schema) + '.' + postgresIdentifier(name) },
      page, columns: postgresTemplateColumns(page.columns),
      candidate: row === null ? undefined : postgresTemplateCandidate(page, row, prior) });
  }

  /** 用原页账本一次性接收全部副本，撤销时恢复应用前的整份草稿。 */
  function stageRecordTemplate(intent: TemplateDialog, content: RecordTemplateContent, count: number) {
    if (intent.page !== page || !intent.lease.current()) throw Error(templateText.stale);
    if (!stageChanges(postgresTemplateRows(content, intent.page.columns, count), { group: 'template' })) throw Error(templateText.stale);
    closeRecordTemplates(intent.lease);
    setError('');
    setMessage(templateText.staged(count));
  }

  function recordViewCurrent(): boolean {
    return !!(recordView && page?.exportToken && issued.current === page.exportToken && !modalBlocked && !requiresRefresh &&
      layoutScope.current.current() && !lease.current && !inlineOwner.current && !pasteOwner.current &&
      !document.querySelector('[role="dialog"], [role="alertdialog"]'));
  }

  const recordEditable = active && recordView && !modalBlocked && !requiresRefresh && pageConnectionVersion === connectionVersion &&
    !!page?.capabilities.update && !!page.pageToken && !!viewKey && viewDraft?.kind !== 'delete';
  /** 候选只附着在当前可写表单，连接或原表页变化后不能继续填入。 */
  function referenceSource(allowed: boolean, current: () => boolean): PostgresReferenceSource | undefined {
    if (!allowed || !page?.pageToken) return;
    const input = { ...target, pageToken: page.pageToken };
    return { input, current: () => issued.current === input.pageToken && layoutScope.current.current() &&
      !lease.current && !requiresRefresh && current() };
  }
  function gridReferenceTarget(cell: QueryResultCopyCell) {
    if (!canEditGrid || !page?.pageToken || !findIsCurrent() || gridReferenceOwner.current ||
      recordInput.current || page.rows[cell.index] !== cell.row) return;
    const column = page.columns.find(item => item === cell.column && item.referenceChoice && !item.generated);
    const key = page.rowKeys?.[cell.index];
    if (!column || !key) return;
    const prior = draft.find(entry => entry.rowKey === key)?.change;
    if (prior?.kind !== 'delete') return { column, prior };
  }

  /** 整组外键作为一次草稿写入，保留原行其他字段和首次暂存时的行版本。 */
  function openGridReference(cell: QueryResultCopyCell) {
    const selected = gridReferenceTarget(cell);
    if (!selected || !page?.pageToken) return;
    const input = { ...target, pageToken: page.pageToken };
    const { column, prior } = selected;
    const owner: GridReferenceChoice = {
      input,
      column: { key: column.key, name: column.name },
      current: () => gridReferenceOwner.current === owner && latestGridReferenceScope.current === gridReferenceScope &&
        draftRef.current === draft && issued.current === input.pageToken && layoutScope.current.current() &&
        !lease.current && !inlineOwner.current && !recordInput.current && !pasteOwner.current,
      stage(fields) {
        if (!owner.current() || !fields.some(field => field.column === column.key)) throw Error(referenceText.expired);
        const replaced = new Set(fields.map(field => field.column));
        const remaining = prior?.kind === 'update' ? prior.fields.filter(field => !replaced.has(field.column)) : [];
        if (!stageChanges([{ kind: 'update', row: cell.index, fields: [...remaining, ...fields] }])) throw Error(referenceText.expired);
        setMessage('');
        setError('');
      },
    };
    gridReferenceOwner.current = owner;
    setGridReference(owner);
  }

  function closeGridReference(owner: GridReferenceChoice) {
    if (gridReferenceOwner.current !== owner) return;
    gridReferenceOwner.current = undefined;
    setGridReference(undefined);
  }
  const canBrowseReference = active && !blocked && !requiresRefresh && pageConnectionVersion === connectionVersion &&
    !!page?.canBrowseReferences && row !== null && !!page.rows[row];

  /** 浏览绑定当前已读取的原行，允许保留同页或其他页的草稿。 */
  function browseReference(direction: 'parent' | 'children') {
    const pageToken = page?.exportToken;
    if (!canBrowseReference || row === null || !pageToken || issued.current !== pageToken ||
        lease.current || !layoutScope.current.current()) return;
    setBrowsedReference({ input: { ...target, pageToken, ...(direction === 'parent' ? { parentRow: row } : { childrenRow: row }) },
      current: () => issued.current === pageToken && layoutScope.current.current() && !lease.current });
  }
  const recordIndex = row ?? -1, recordCount = page?.rows.length ?? 0;
  const canMoveRecord = active && recordView && !pagingBlocked && !requiresRefresh && recordIndex >= 0 && recordIndex < recordCount;
  const moves: Record<PostgresRecordMove, boolean> = {
    first: canMoveRecord && recordIndex > 0,
    last: canMoveRecord && recordIndex < recordCount - 1,
    previous: canMoveRecord && (recordIndex > 0 || options.offset > 0),
    next: canMoveRecord && (recordIndex < recordCount - 1 || !!page?.hasNext && options.offset + options.limit <= postgresTableLimits.offset),
  };

  /** 本页跳转沿用现有表单换行屏障，未暂存输入仍属于原行。 */
  function selectRecord(index: number) {
    if (!canMoveRecord || !recordViewCurrent() || recordInput.current || !Number.isSafeInteger(index) || !page?.rows[index]) return;
    setRow(index);
  }

  /** 跨页延用当前筛选、排序和原草稿页；到达相邻页时选中对应边界记录。 */
  function moveRecord(move: PostgresRecordMove) {
    if (!moves[move] || !recordViewCurrent() || recordInput.current || !page || row === null) return;
    const last = page.rows.length - 1;
    if (move === 'first' || move === 'last') { setRow(move === 'first' ? 0 : last); return; }
    if (move === 'next' && row === last) navigate({ ...options, offset: options.offset + options.limit }, true);
    else if (move === 'previous' && row === 0) navigate({ ...options, offset: Math.max(0, options.offset - options.limit) }, true, { recordEdge: 'last' });
    else setRow(row + (move === 'next' ? 1 : -1));
  }

  /** 未暂存输入属于准确页和行，保持标签退出确认及所有写操作的同步屏障。 */
  function changeRecordInput(index: number, dirty: boolean) {
    if (dirty) {
      if (!recordEditable || !recordViewCurrent() || !page || row !== index || !page.rows[index]) throw Error(recordText.expired);
      recordInput.current = { page, row: index };
    } else {
      if (recordInput.current && (recordInput.current.page !== page || recordInput.current.row !== index)) return;
      recordInput.current = undefined;
    }
    setRecordInputDirty(dirty);
    useWorkspace.getState().setDirty(tab.id, dirty || recordDirty.current || layout.view.dirty);
  }

  function stageRecordView(index: number, fields: PostgresTableField[]) {
    const owner = recordInput.current;
    if (!recordEditable || !recordViewCurrent() || !owner || owner.page !== page || owner.row !== index || row !== index ||
      !viewKey || draftRef.current !== draft) throw Error(recordText.expired);
    if (fields.length) {
      if (!stageChanges([{ kind: 'update', row: index, fields }])) throw Error(recordText.expired);
    } else setChanges(draft.filter(entry => entry.rowKey !== viewKey));
    setMessage('');
    setError('');
  }

  function switchRecordView(next: boolean) {
    if (!active || blocked || recordInput.current || lease.current || !page || next === recordView) return;
    setFindRequest(undefined);
    if (next) setRow(row !== null && page.rows[row] ? row : page.rows.length ? 0 : null);
    else if (row !== null && gridLayout.columns.length) {
      const previous = findAnchor.current?.scope === cellScope ? findAnchor.current.value?.key : undefined;
      setGridReturn({ page, position: { row, key: previous ?? gridLayout.columns[0].key } });
    }
    setRecordView(next);
  }

  const retryPreset = presetTab && !page;
  const refreshDisabled = !active || (retryPreset ? blocked : frozenPage);
  /** 重读仍走原导航门，保留已应用筛选、排序及未提交草稿保护。 */
  function refreshTable() {
    const state = useWorkspace.getState();
    if (refreshDisabled || !lifetime.current || state.settings.activeTabId !== tab.id ||
        state.settings.tabs.find(item => item.id === tab.id) !== tab ||
        (state.connectionVersions[tab.connectionId] ?? 0) !== connectionVersion) return;
    if (retryPreset) void run(openPresetPage);
    else navigate({ ...options, limit: pageSize });
  }

  return <div className="workspace-tab postgres-table-tab" aria-label={text.relation} onKeyDown={event => {
    if (!refreshDisabled && tableRefreshShortcut(event)) refreshTable();
    if (active && !busy && tableObjectQueryShortcut(event)) openTableObjectQuery(tab, connectionVersion);
  }}>
    <div className="context-bar"><strong>{tab.title}</strong><span>PostgreSQL / {target.database}</span></div>
    <div className="query-toolbar pg-table-toolbar">
      <button data-table-refresh title={navigationZh.tableRefreshShortcut} disabled={refreshDisabled}
        onClick={refreshTable}>{retryPreset ? tablePresetsZh.treeRetry : text.refresh}</button>
      <button type="button" disabled={columnChooserBlocked} {...columnChooser.toggleProps}>{tableColumnChooserZh.title}</button>
      <button type="button" disabled={!active || busy} {...readHistory.toggleProps}>{tableReadHistoryZh.title}</button>
      <button disabled={blocked} onClick={onInspect}>{postgresStructureZh.open}</button>
      {onCopyTable && <button disabled={blocked || requiresRefresh || (page?.relationKind !== 'r' && page?.relationKind !== 'p') || !!draft.length} onClick={onCopyTable}>{postgresTableCopyZh.open}</button>}
      <button disabled={!canBrowseReference} onClick={() => browseReference('parent')}>{referenceText.browse}</button>
      <button disabled={!canBrowseReference} onClick={() => browseReference('children')}>{referenceText.children}</button>
      <button disabled={!canReadStatistics} onClick={() => openColumnReader('statistics')}>{postgresColumnStatisticsZh.title}</button>
      <button disabled={frozenPage || requiresRefresh || !page?.exportToken}
        onClick={() => setExportPage(page)}>{postgresTableExportZh.open}</button>
      <button disabled={frozenPage || requiresRefresh || !page?.exportToken || !page.canImport}
        onClick={() => { setImportFromSqlite(false); setImportPage(page); }}>{postgresTableImportZh.open}</button>
      {connectionCatalog.some(connection => connection.dialect === 'sqlite') &&
        <button disabled={frozenPage || requiresRefresh || !page?.exportToken || !page.canImport}
          onClick={() => { setImportFromSqlite(true); setImportPage(page); }}>{sqlitePostgresImportZh.title}</button>}
      <button disabled={busy} title={objectQueryShortcutLabel(text.query)} aria-keyshortcuts={objectQueryKeyShortcuts()}
        onClick={() => openTableObjectQuery(tab, connectionVersion)}>{text.query}</button>
      <button disabled={!canGenerateQuery} onClick={() => openQueryTemplate()}>{sqlTemplateText.entry}</button>
      <button disabled={!canGenerateQuery} onClick={() => openQueryTemplate(true)}>{filteredSelectText.entry}</button>
      <button disabled={!canFilteredUpdate} onClick={() => {
        if (canFilteredUpdate && page && layoutScope.current.current() && !lease.current) { setError(''); setFilteredUpdate({ page }); }
      }}>{filteredUpdateText.entry}</button>
      <button disabled={!canFilteredDelete} onClick={prepareFilteredDelete}>{filteredDeleteText.entry}</button>
      <button title={gridRecordText.addHint} disabled={!writable || !page?.capabilities.insert} onClick={addRecord}>{text.add}</button>
      <button disabled={!canDuplicate} onClick={openDuplicate}>{duplicateText.action}</button>
      <button disabled={!canUseTemplates} onClick={openRecordTemplates}>{templateText.open}</button>
      <button disabled={!active || !writable || !draft.length} onClick={() => setDraftFile('save')}>{draftFilesText.save}</button>
      <button disabled={!active || !writable || !!draft.length} onClick={() => setDraftFile('restore')}>{draftFilesText.restore}</button>
      <button disabled={!canPasteAppend} onClick={() => openPasteAppend()}>{pasteText.append}</button>
      <button disabled={!canReceiveTransfer} onClick={() => { if (transfer) openTransfer(stagedRecordTransferInput(transfer)); }}>{transfer && 'title' in transfer.source ? transferText.openQuery : transferText.open}</button>
      {transfer && <button disabled={blocked || !active} onClick={() => {
        if (layoutScope.current.current() && usePostgresRecordTransfer.getState().snapshot === transfer)
          usePostgresRecordTransfer.setState({ snapshot: undefined });
      }}>{transferText.discard}</button>}
      {!recordView && <button disabled={!writable || !page?.capabilities.update || row === null} onClick={() => setForm({ row })}>{text.edit}</button>}
      <button title={gridRecordText.removeHint} disabled={!writable || !page?.capabilities.delete || row === null} onClick={() => {
        if (row !== null) removeRecord(row, page?.rows[row]);
      }}>{text.remove}</button>
      <button type="button" disabled={!historyEnabled || !viewDraftEntry} title={draftHistoryText.discardRowHint}
        onClick={() => { if (viewDraftEntry) discardDraftEntry(viewDraftEntry); }}>{draftHistoryText.discardRow}</button>
      <button className="primary" disabled={blocked || requiresRefresh || !page?.exportToken || !draft.length} onClick={prepare}>{text.preview}</button>
      {busy && <Spinner text={text.waiting}/>}
    </div>
    <div className="pg-table-controls">
      <button disabled={pagingBlocked || options.offset === 0}
        onClick={() => navigate({ ...firstPage, limit: draft.length ? options.limit : pageSize }, true)}>{text.first}</button>
      <button disabled={pagingBlocked || options.offset === 0}
        onClick={() => navigate({ ...options, offset: Math.max(0, options.offset - options.limit) }, true)}>{text.previous}</button>
      <button disabled={pagingBlocked || !page?.hasNext || options.offset + options.limit > postgresTableLimits.offset}
        onClick={() => navigate({ ...options, offset: options.offset + options.limit }, true)}>{text.next}</button>
      <button type="button" disabled={!page || pagingBlocked}
        onClick={() => navigate(options, true, { navigation: 'last', recordEdge: 'last' })}>{text.lastPage}</button>
      <button type="button" disabled={!page || pagingBlocked}
        onClick={() => navigate(options, true, { navigation: 'count' })}>{text.countRows}</button>
      <form className="pg-page-jump" onSubmit={event => {
        event.preventDefault();
        if (!page || pagingBlocked || !active) return;
        try {
          const offset = postgresTablePageOffset(pageJump.trim(), options.limit);
          navigate({ ...options, offset }, true);
        } catch (reason) { setError(errorMessage(reason)); }
      }}>
        <input aria-label={text.pageNumber} inputMode="numeric" maxLength={7} value={pageJump}
          placeholder={page ? text.currentPage(Math.floor(options.offset / options.limit) + 1) : undefined}
          disabled={!page || pagingBlocked} onChange={event => setPageJump(event.target.value)}/>
        <button type="submit" disabled={!page || pagingBlocked || !pageJump.trim()}>{text.jumpPage}</button>
      </form>
      <Field label={text.pageSize}><input type="number" min={1} max={postgresTableLimits.page} value={pageSize} disabled={frozenPage}
        onChange={event => setPageSize(Math.max(1, Math.min(postgresTableLimits.page, Math.trunc(Number(event.target.value)) || 1)))}/></Field>
      <div style={{ display: 'contents' }} onKeyDown={event => {
        if (!frozenPage && filterColumn && (tableFilterInputEnter(event) || tableApplyShortcut(event))) applyQuickFilter();
      }}>
      <Field label={text.filterColumn}><select aria-label={text.filterColumn} value={filterColumn} disabled={frozenPage}
        onChange={event => setFilterColumn(event.target.value)}>{page?.columns.map(column => <option key={column.key} value={column.name}>{column.name}</option>)}</select></Field>
      <Field label={text.filterText}><input aria-keyshortcuts="Enter" value={filterText} maxLength={4096} disabled={frozenPage} onChange={event => setFilterText(event.target.value)}/></Field>
      <button disabled={frozenPage || !filterColumn} onClick={applyQuickFilter}>{text.filter}</button>
      </div>
      <button disabled={frozenPage} aria-expanded={advancedFilters}
        onClick={() => advancedFilters ? closeAdvancedFilters() : setAdvancedFilters(true)}>{text.advancedFilter}</button>
      <button type="button" title={filterToggleText.pauseAppliedHint} disabled={!canToggleFilterPause}
        onClick={toggleFilterPause}>{pausedFilter ? filterToggleText.resume : filterToggleText.pause}</button>
      <button disabled={frozenPage || !(options.filter || pausedFilter)} onClick={clearTableFilters}>{text.clearFilter}</button>
      <button disabled={frozenPage || !page?.exportToken || !columnNames.length} onClick={() => setSortPageToken(page?.exportToken)}>{tableSortZh.entry}</button>
      <button disabled={!canFind} aria-expanded={!!findRequest && !findRequest.replace} onClick={() => openFind(false)}>{findText.title}</button>
      <button disabled={!canEditGrid} aria-expanded={findRequest?.replace === true} onClick={() => openFind(true)}>{findText.replaceTitle}</button>
      <button disabled={frozenPage || !page?.exportToken || !layoutView.ready || layoutView.pending} onClick={() => {
        if (page?.exportToken) setPresetPage({ token: page.exportToken, connectionVersion });
      }}>{text.presets}</button>
      <button disabled={blocked || !layoutView.ready || layoutView.pending || !layoutScope.current.current()} onClick={() => {
        setLayoutError(''); setLayoutDialog(layoutKey);
      }}>{layoutText.entry}</button>
      <button type="button" className={showGridImages ? 'selected' : undefined} aria-pressed={showGridImages} disabled={!page || blocked} onClick={() => setShowGridImages(value => !value)}>{gridImageText.gridImages}</button>
      <button type="button" disabled={!page || blocked} onClick={() => setShowFieldType(value => !value)}>{showFieldType ? headerText.hideType : headerText.showType}</button>
      <button type="button" disabled={!page || blocked} onClick={() => setShowFieldComment(value => !value)}>{showFieldComment ? headerText.hideComment : headerText.showComment}</button>
      <div className="pg-view-switch" role="group" aria-label={recordText.title}>
        <button type="button" disabled={!page || blocked} aria-pressed={!recordView} onClick={() => switchRecordView(false)}>{recordText.grid}</button>
        <button type="button" disabled={!page || blocked} aria-pressed={recordView} onClick={() => switchRecordView(true)}>{recordText.view}</button>
      </div>
    </div>
    {advancedFilters && <PostgresTableFilterPanel columns={page?.columns.map(column => column.name) ?? []}
      initial={editableAdvanced} seed={cellFilterSeed} onSeedAdded={() => setCellFilterSeed(undefined)}
      columnRequest={columnFilterRequest} onColumnRequestHandled={request => setColumnFilterRequest(current => current === request ? undefined : current)}
      selected={selectedFilter?.scope === cellScope ? selectedFilter : undefined} onCloseSelected={() => setSelectedFilter(undefined)}
      values={columnDialog?.kind === 'values' ? columnDialog.source : undefined} canReadValues={canReadValues}
      onOpenValues={() => openColumnReader('values')} onCloseValues={() => setColumnDialog(undefined)}
      replacesQuick={!!(editableFilter && 'text' in editableFilter && editableFilter.text)}
      disabled={frozenPage} onApply={filter => navigate({ ...firstPage, filter }, false, {}, () => setFilterPause(undefined))}/>}
    {columnDialog?.kind === 'statistics' && <PostgresColumnStatisticsDialog source={columnDialog.source} onClose={() => setColumnDialog(undefined)}/>}
    {message && <div className="info-strip" role="status">{message}</div>}
    <ErrorBox message={error}/>
    {page?.truncated && <div className="warning-text">{text.truncated}</div>}
    {page?.order === 'unstable' && <div className="info-strip">{text.unstable}</div>}
    {page && <div className="tab-status"><span>{text.currentPage(Math.floor(options.offset / options.limit) + 1)}</span>
      <span>{text.page(options.offset, page.rows.length)}</span><span>{row === null ? text.noSelection : text.selected(row + 1)}</span>
      {page.counted && <span>{text.matchingRows(page.counted.matchingRows)}</span>}
      {appliedAdvanced && <span>{text.activeAdvancedFilter(appliedAdvanced.rules.filter(rule => rule.enabled !== false).length)}</span>}
      {sortRules.length > 0 && <span>{text.activeSort(sortRules.length)}</span>}
      {layoutView.dirty && <span>{tableGridZh.unsaved}</span>}
      {layoutView.fromPreset && <span>{layoutText.fromPreset}</span>}
      {!page.pageToken && <span>{text.noWrite}</span>}
      {canEditGrid && <span title={pasteText.overwriteHint}>{text.cellEditHint} {pasteText.overwriteHint}</span>}
      {!recordView && draftGrid?.hasChanges && <span>{text.gridDraftHint}</span>}
      {requiresRefresh && <span>{text.refreshAfterFailure}</span>}
    </div>}
    <div className="pg-table-grid" inert={!!inlineEdit} onKeyDownCapture={handleDraftHistoryKey}>
      {page && recordView && <PostgresTableRecordView page={page} row={row} offset={options.offset} visible={gridLayout.columns}
        draft={viewDraft?.kind === 'update' || viewDraft?.kind === 'delete' ? viewDraft : undefined}
        editable={recordEditable} reference={referenceSource(recordEditable, recordViewCurrent)}
        pending={recordInputDirty} projectionAvailable={active && !requiresRefresh && pageConnectionVersion === connectionVersion &&
          !!page.exportToken && issued.current === page.exportToken}
        projectionCurrent={() => !!page.exportToken && issued.current === page.exportToken && layoutScope.current.current()}
        moves={moves} onMove={moveRecord} canSelectRecord={canMoveRecord} onSelectRecord={selectRecord}
        onDirty={changeRecordInput} onStage={stageRecordView}/>}
      {page ? <div className="pg-record-grid-host" hidden={recordView}><div className="table-column-chooser-layout">
        <TableColumnChooser chooser={columnChooser} preferences={layoutView.preferences} disabled={columnChooserBlocked} apply={applyColumnChooser}/>
        <div className="table-column-chooser-grid-content"><PostgresTableFindPanel request={findRequest} scope={findScope} pageKey={page.exportToken} enabled={canFind} writable={canEditGrid}
        rows={findRows} replaceSelection={checkedFindRows ?? null} columns={gridLayout.columns} isCurrent={findIsCurrent} replaceWritable={postgresFindWritable}
        anchor={() => findAnchor.current?.scope === cellScope ? findAnchor.current.value : undefined}
        onOpen={openFind} onClose={() => setFindRequest(undefined)} onStage={stageFind} onMatchRows={changeFindMatches}
        onStageFilter={rule => {
          if (!findIsCurrent() || !canFilterCell()) return;
          setCellFilterSeed(filterDraftFromRule(rule)); setAdvancedFilters(true);
        }}
        onPreview={patches => {
          if (!findIsCurrent() || !canEditGrid) throw Error(findText.stale);
          return postgresFindPlan(page, findRows, gridLayout.columns, patches,
            key => draftRef.current.find(entry => entry.rowKey === key)?.change);
        }}
        renderGrid={(findTarget, findMarks) => <ResultsGrid zoomable preserveCheckedRowsOnColumnLayout showGridImages={showGridImages} key={page.exportToken} columnNameDialect="postgresql" matchRowsRef={matchRowsRef} onCheckedRows={setCheckedFindRows} columns={gridLayout.columns} rows={page.rows} headerDetails={headerDetails}
        rowJump={canFind} rowJumpCurrent={findIsCurrent} onFindColumn={canFind ? key => openFind(false, key) : undefined} onFilterColumn={cellMenuEnabled && !selectedFilter && !columnDialog ? stageColumnFilter : undefined}
        columnValueOptions={canReadValues && !selectedFilter && !columnDialog ? {
          available: key => valueColumns.some(column => column.key === key),
          open: key => openColumnReader('values', key),
        } : undefined}
        onColumnStatistics={canReadStatistics && !columnDialog ? key => openColumnReader('statistics', key) : undefined}
        tableCopy={{ enabled: canFind, isCurrent: findIsCurrent }}
        onExportRange={result => { if (findIsCurrent()) setCollectedDialog({ result, scope: 'rectangle' }); }}
        insertSql={!page.truncated && isPostgresSqlExportRelation(page.relationKind)
          ? indices => postgresCopyInsertSql(target.table, page, indices, draftRef.current) : undefined}
        updateSql={!page.truncated && isPostgresSqlExportRelation(page.relationKind) && page.primaryKey?.length
          ? indices => postgresCopyUpdateSql(target.table, page, indices, draftRef.current) : undefined}
        deleteSql={!page.truncated && isPostgresSqlExportRelation(page.relationKind) && page.primaryKey?.length
          ? indices => postgresCopyDeleteSql(target.table, page, indices, draftRef.current) : undefined}
        primaryKeySql={!page.truncated && isPostgresSqlExportRelation(page.relationKind) && page.primaryKey?.length
          ? indices => postgresCopyPrimaryKeyQuery(target.table, page, indices) : undefined}
        onOpenRowSql={(kind, sql) => openRowSqlDraft(target, kind, sql)}
        presentCell={draftGrid?.cell} skipRowInInversion={draftGrid?.isDeleted}
        renderRowSelectionAction={(selected, current, tools) =>
          <div className="pg-table-controls pg-batch-actions">
            {tools}
            {!!fillColumns.length && page.capabilities.update && <button type="button" title={fillText.rows} disabled={!canBatch('fill', selected)}
              onClick={() => openBatch('fill', selected, current)}>{fillText.action}</button>}
            {!!editColumns.length && page.capabilities.update && <button type="button" title={fillText.rows} disabled={!canBatch('edit', selected)}
              onClick={() => openBatch('edit', selected, current)}>{batchEditText.action}</button>}
            {page.capabilities.insert && <button type="button" title={fillText.rows} disabled={!canBatch('duplicate', selected)}
              onClick={() => openBatch('duplicate', selected, current)}>{batchDuplicateText.action}</button>}
            {page.capabilities.delete && <button type="button" title={fillText.rows} disabled={!canBatch('delete', selected)}
              onClick={() => openBatch('delete', selected, current)}>{deleteText.action}</button>}
            <button type="button" title={transfer ? transferText.replaced : transferText.limits}
              disabled={!canCaptureTransfer || !selected.size || selected.size > postgresTableLimits.changes}
              onClick={() => captureTransfer(selected, current)}>{transferText.capture}</button>
            <button type="button" title={selectedFilterText.postgresUnsupported}
              disabled={!cellMenuEnabled || !selected.size || !selectedFilterColumn}
              onClick={() => openSelectedFilter(selected, current)}>{selectedFilterText.entry}</button>
            {selected.size === 2 && tableCheckedBoundsOptions.map(({ label, outside }) => <button key={label} type="button"
              title={selectedFilterText.checkedBoundsHint} disabled={!cellMenuEnabled || !selectedBoundsColumn}
              onClick={() => stageCheckedBounds(selected, current, outside)}>{label}</button>)}
            {page.capabilities.delete && <div className="query-row-details-actions" role="group" aria-label={deleteText.collectRegion}>
              <button type="button" disabled={!canBatch('delete', selected)} onClick={() => collectDeletePage(selected, current)}>
                {deletePage ? deleteText.replace : deleteText.collect}
              </button>
              {deletePage && <button type="button" disabled={!canChangeGrid} onClick={() => {
                if (findIsCurrent() && deletePagesRef.current === deletePages) publishDeletePages(deletePages.filter(item => item !== deletePage));
              }}>{deleteText.removePage}</button>}
              {!!deletePages.length && <>
                <button type="button" disabled={!canChangeGrid || deletePages.some(item => !postgresCheckedPageCurrent(item))} onClick={openCheckedDelete}>{deleteText.collectedAction}</button>
                <button type="button" disabled={!canChangeGrid} onClick={() => {
                  if (findIsCurrent() && deletePagesRef.current === deletePages) publishDeletePages([]);
                }}>{deleteText.clear}</button>
                <span role="status">{deleteText.collectedCount(deletePages.length, deletePages.reduce((count, item) => count + item.rows.length, 0))}</span>
                {deletePages.some(item => !postgresCheckedPageCurrent(item)) && <span className="warning-text">{deleteText.pagesExpired}</span>}
              </>}
            </div>}
            {page.capabilities.update && <div className="query-row-details-actions" role="group" aria-label={fillText.collectRegion}>
              <button type="button" disabled={!canBatch('fill', selected)} onClick={() => collectFillPage(selected, current)}>
                {fillPage ? fillText.replace : fillText.collect}
              </button>
              {fillPage && <button type="button" disabled={!canChangeGrid} onClick={() => {
                if (findIsCurrent() && fillPagesRef.current === fillPages) publishFillPages(fillPages.filter(item => item !== fillPage));
              }}>{fillText.removePage}</button>}
              {!!fillPages.length && <>
                <button type="button" disabled={!canEditGrid || fillPages.some(item => !postgresCheckedPageCurrent(item))}
                  onClick={() => openCheckedUpdate('fill')}>{fillText.collectedAction}</button>
                <button type="button" disabled={!canEditGrid || fillPages.some(item => !postgresCheckedPageCurrent(item))}
                  onClick={() => openCheckedUpdate('edit')}>{batchEditText.collectedAction}</button>
                <button type="button" disabled={!canChangeGrid} onClick={() => {
                  if (findIsCurrent() && fillPagesRef.current === fillPages) publishFillPages([]);
                }}>{fillText.clear}</button>
                <span role="status">{fillText.collectedCount(fillPages.length, fillPages.reduce((count, item) => count + item.rows.length, 0))}</span>
                {fillPages.some(item => !postgresCheckedPageCurrent(item)) && <span className="warning-text">{fillText.pagesExpired}</span>}
              </>}
            </div>}
            {page.capabilities.insert && <div className="query-row-details-actions" role="group" aria-label={batchDuplicateText.collectRegion}>
              <button type="button" disabled={!canBatch('duplicate', selected) || [...selected].some(index => !page.copyRowKeys?.[index])}
                title={batchDuplicateText.noSource} onClick={() => collectDuplicatePage(selected, current)}>
                {duplicatePage ? batchDuplicateText.replace : batchDuplicateText.collect}
              </button>
              {duplicatePage && <button type="button" disabled={!canChangeGrid} onClick={() => {
                if (findIsCurrent() && duplicatePagesRef.current === duplicatePages) publishDuplicatePages(duplicatePages.filter(item => item !== duplicatePage));
              }}>{batchDuplicateText.removePage}</button>}
              {!!duplicatePages.length && <>
                <button type="button" disabled={!canChangeGrid || duplicatePages.some(item => !postgresCheckedPageCurrent(item))}
                  onClick={openCheckedDuplicate}>{batchDuplicateText.collectedAction}</button>
                <button type="button" disabled={!canChangeGrid} onClick={() => {
                  if (findIsCurrent() && duplicatePagesRef.current === duplicatePages) publishDuplicatePages([]);
                }}>{batchDuplicateText.clear}</button>
                <span role="status">{batchDuplicateText.collectedCount(duplicatePages.length, duplicatePages.reduce((count, item) => count + item.rows.length, 0))}</span>
                {duplicatePages.some(item => !postgresCheckedPageCurrent(item)) && <span className="warning-text">{batchDuplicateText.pagesExpired}</span>}
              </>}
            </div>}
            <TableCheckedExportActions collection={checkedExport.value} position={options.offset} selected={selected.size}
              ready={canFind && !draft.length} hasDrafts={!!draft.length}
              isCurrent={checkedExportCurrent} onCollect={() => collectCheckedPage(selected, current)}
              onExport={() => { if (checkedExport.value && checkedExportCurrent()) setCollectedDialog({ result: checkedExport.value.result, scope: 'collected' }); }}
              filteredReadScope={[collectScope, page, gridLayout.columns]}
              readFiltered={page.exportToken && isPostgresTableFiltered(options.filter) ? async () => ({
                result: await invoke('postgres.table.collect', { ...target, exportToken: page.exportToken!, columns: gridLayout.columns.map(column => column.key) }),
                insertReady: isPostgresSqlExportRelation(page.relationKind),
              }) : undefined}
              onReplaceFiltered={checkedExport.replaceFiltered}
              buildInsertSql={isPostgresSqlExportRelation(page.relationKind) ? collection => postgresCopyCollectedInsertSql(target.table, page, collection) : undefined}
              onTransfer={() => captureCollectedTransfer()} stageTransfer
              onChooseTransfer={onChooseTransfer ? () => captureCollectedTransfer(onChooseTransfer) : undefined}
              canTransfer={!!checkedExport.value && !checkedExport.value.result.truncated}
              onClear={() => { if (checkedExportCurrent()) checkedExport.clear(); }}/>
            {!!selected.size && <span>{fillText.count(selected.size)}</span>}
          </div>}
        onActiveRowIndexChange={recordView ? undefined : setRow}
        findTarget={findTarget} findMarks={findMarks} navigateTo={gridReturn?.page === page ? gridReturn.position : undefined}
        onGridAnchor={value => {
          findAnchor.current = { scope: cellScope, value };
          setSelectionColumn(value && value.row >= 0 ? value.key : undefined);
          if (gridReturn) setGridReturn(undefined);
        }}
        cellMenuFilters={cellMenuEnabled ? cellMenuFilters : undefined}
        onFilterTableRange={cellMenuEnabled ? { members: openRangeFilter, bounds: captureRangeBounds } : undefined}
        onFillRange={canEditGrid ? fillGridRange : undefined}
        quickValueActions={{ allowed: (cell, kind) => !!quickValueTarget(cell, kind), apply: setQuickValue }}
        cellDraftAction={canEditGrid ? cellDraftAction : undefined}
        onCellEdit={canEditGrid ? openInlineEdit : undefined}
        canOpenCellEditor={canEditGrid ? cell => !!inlineEditTarget(cell) : undefined}
        cellReference={canEditGrid ? { label: referenceText.open, allowed: cell => !!gridReferenceTarget(cell), open: openGridReference } : undefined}
        onCellPaste={(cell, data, range) => {
          if (!canEditGrid || !cell.column) return;
          try { stageGridPaste(cell.column.key, postgresClipboardInput(data), cell, undefined, range); }
          catch (reason) { setError(errorMessage(reason)); }
        }}
        onEmptyPaste={canPasteAppend || pasteAppend || (form?.row === null && page.capabilities.insert) ? openPasteAppend : undefined}
        recordActions={canChangeGrid ? {
          add: page.capabilities.insert ? addRecord : undefined,
          remove: page.capabilities.delete ? { allowed: cell => canRemoveRecord(cell.index, cell.row), run: cell => removeRecord(cell.index, cell.row) } : undefined,
        } : undefined}
        frozenKeys={gridLayout.frozenKeys} freezeColumns={headerFreeze} columnVisibility={columnVisibility} onColumnReorder={reorderTableColumns} columnWidths={gridLayout.widths} rowHeight={layoutView.preferences.rowHeight} onRowHeightChange={layoutView.ready && !layoutView.pending ? resizeRowHeight : undefined} onColumnWidthsChange={resizeLayout}
        sort={sorted} onSortChange={frozenPage ? undefined : sort => {
          try {
            const rules = sort.map(({ column, direction, nulls }) => ({
              column: page.columns.find(item => item.key === column)?.name ?? '', direction, nulls,
            }));
            navigate({ ...firstPage, sort: validateTableSort(rules, columnNames) });
          } catch (reason) { setError(errorMessage(reason)); }
        }}/>}/></div></div></div> : <Empty title={text.empty}/>}
    </div>
    {inlineEdit && <PostgresInlineCellEditor anchor={inlineEdit.anchor} column={inlineEdit.column}
      initial={inlineEdit.initial} originalText={inlineEdit.originalText} typed={inlineEdit.typed} visible={active}
      onStage={value => stageInlineEdit(inlineEdit, value)} onCancel={() => closeInlineEdit(inlineEdit)}/>}
    {pasteAppend && <PostgresGridPasteDialog columns={gridLayout.columns} initial={pasteAppend.initial}
      onClose={() => closePasteAppend(pasteAppend)}
      onStage={(start, source) => stageGridPaste(start, source, undefined, pasteAppend)}/>}
    {transferIntent && page && !preview && <PostgresRecordTransferDialog snapshot={transferIntent.snapshot} target={transferTable} columns={page.columns}
      canStage={canStageTransfer} busy={busy} requestError={error} matchKeys={transferIntent.matchKeys} onMatch={page.canMatchRecords ? loadRecordMatchKeys : undefined}
      onMatchBack={() => { setError(''); setTransferIntent(value => value && { ...value, matchKeys: undefined }); }}
      onMatchPreview={prepareRecordMatch} onStage={stageTransfer} onClose={() => setTransferIntent(undefined)}/>}
    {batch?.kind === 'fill' && <PostgresBatchFillDialog columns={fillColumns} count={batch.selected.size}
      onStage={fields => stageBatch(batch, () => ({
        changes: postgresBatchFillChanges(batch.page, gridLayout.columns, batch.selected, fields,
          key => batch.originalDraft.find(entry => entry.rowKey === key)?.change),
      }))} onClose={() => closeBatch(batch)}/>}
    {checkedUpdate?.kind === 'fill' && <PostgresBatchFillDialog columns={checkedUpdate.columns} count={checkedUpdate.count} groups={checkedUpdate.groups}
      onStage={fields => stageCheckedUpdate(checkedUpdate, () => planPostgresCheckedFill(checkedUpdate.source, checkedUpdate.columns, fields, checkedUpdate.originalDraft))}
      onClose={() => closeCheckedUpdate(checkedUpdate)}/>}
    {checkedUpdate?.kind === 'edit' && <PostgresBatchEditDialog rows={checkedUpdate.plan.rows} columns={checkedUpdate.columns}
      primary={page?.columns.filter(column => column.primary) ?? []} offset={0} collected={checkedUpdate.plan}
      onStage={inputs => stageCheckedUpdate(checkedUpdate, () => checkedUpdate.plan.entries(inputs))}
      onClose={() => closeCheckedUpdate(checkedUpdate)}/>}
    {checkedDelete && <PostgresBatchDeleteDialog plan={checkedDelete.plan} offset={0} collected
      onStage={() => stageCheckedDelete(checkedDelete)} onClose={() => closeCheckedDelete(checkedDelete)}/>}
    {batch?.kind === 'delete' && <PostgresBatchDeleteDialog plan={batch.plan} offset={options.offset}
      onStage={() => stageBatch(batch, () => batch.plan)} onClose={() => closeBatch(batch)}/>}
    {batch?.kind === 'edit' && <PostgresBatchEditDialog rows={batch.rows} columns={editColumns}
      primary={batch.page.columns.filter(column => column.primary)} offset={options.offset}
      onStage={(inputs: PostgresBatchEditInput) => stageBatch(batch, () => postgresBatchEditPlan(batch.page, batch.rows, inputs))}
      onClose={() => closeBatch(batch)}/>}
    {checkedDuplicate && <PostgresBatchEditDialog rows={checkedDuplicate.plan.rows} duplicate={checkedDuplicate.plan}
      columns={checkedDuplicate.page.columns.filter(column => !column.generated)}
      primary={checkedDuplicate.page.columns.filter(column => column.primary)} offset={0}
      onStage={inputs => stageCheckedDuplicate(checkedDuplicate, inputs)} onClose={() => closeCheckedDuplicate(checkedDuplicate)}/>}
    {batch?.kind === 'duplicate' && <PostgresBatchEditDialog rows={batch.plan.rows} duplicate={batch.plan}
      columns={batch.page.columns.filter(column => !column.generated)} primary={batch.page.columns.filter(column => column.primary)}
      offset={options.offset}
      onStage={inputs => stageBatch(batch, () => ({ changes: postgresBatchDuplicateChanges(batch.page, batch.plan, inputs) }))}
      onClose={() => closeBatch(batch)}/>}
    {templateDialog && <RecordTemplatesDialog key={templateDialog.lease.id} lease={templateDialog.lease}
      target={templateDialog.target} dialect="postgresql" columns={templateDialog.columns} candidate={templateDialog.candidate}
      onStage={(content, count) => stageRecordTemplate(templateDialog, content, count)} onClose={() => closeRecordTemplates(templateDialog.lease)}/>}
    {!!(historyStatus.undo || historyStatus.redo) && <div className="pg-table-controls" role="group" aria-label={draftHistoryText.postgresTitle}>
      <button aria-label={draftHistoryText.undo} title={draftHistoryText.postgresLimit} disabled={!historyEnabled || !historyStatus.undo}
        onClick={() => moveDraftHistory('undo')}>{draftHistoryText.undo} ({historyStatus.undo})</button>
      <button aria-label={draftHistoryText.redo} title={draftHistoryText.postgresLimit} disabled={!historyEnabled || !historyStatus.redo}
        onClick={() => moveDraftHistory('redo')}>{draftHistoryText.redo} ({historyStatus.redo})</button>
    </div>}
    {(draft.length > 0 || historyStatus.undoGroup) && <div className="pg-table-draft" aria-label={text.draft}>
      <strong>{text.changes(draft.length)}</strong>{draft.length > 0 &&
        <button disabled={blocked} onClick={() => {
          if (requiresRefresh) { history.reset([]); publishChanges([]); }
          else setChanges([]);
          setMessage('');
        }}>{text.discard}</button>}
      {historyStatus.undoGroup && <button disabled={!historyEnabled} onClick={() => moveDraftHistory('undo')}>{batchLabels[historyStatus.undoGroup].undo}</button>}
      <ol>{draft.map((entry, index) => {
        const { change, offset } = entry;
        return <li key={index}>
          <span>{text.change[change.kind]}{change.kind === 'insert' ? '' : ' · ' + text.originalRow(offset + change.row + 1)}</span>
          {change.kind !== 'delete' && <span className="muted">　{change.fields.map(field => {
            const name = page?.columns.find(column => column.key === field.column)?.name;
            const value = 'value' in field.value ? cellPreview(field.value.value) : field.value.mode.toUpperCase();
            return name + '=' + value;
          }).join('，')}</span>}
          {change.kind === 'insert' && <button disabled={!canEditInsertDraft} onClick={() => openInsertDraft(entry)}>{text.editInsertDraft}</button>}
          <button disabled={!historyEnabled} title={draftHistoryText.discardRowHint}
            onClick={() => discardDraftEntry(entry)}>{draftHistoryText.discardEntry}</button>
        </li>;
      })}</ol>
    </div>}
    {queryTemplate && <TableQueryTemplateDialog postgres={queryTemplate} limit={queryTemplate.limit}
      isCurrent={() => queryTemplateCurrent(queryTemplate)}
      onOpen={(sql, kind, selection) => openGeneratedQuery(queryTemplate, sql, kind, selection)}
      onClose={() => closeQueryTemplate(queryTemplate)}/>}
    {draftFile && <Modal title={draftFilesText[draftFile]} onClose={() => { if (!lease.current) setDraftFile(undefined); }}>
      <div className="modal-content"><p>{draftFile === 'save' ? draftFilesText.saveHelp : draftFilesText.restoreHelp}</p></div>
      <footer className="modal-footer"><button disabled={busy} onClick={() => setDraftFile(undefined)}>{text.cancel}</button>
        <button className="primary" disabled={busy} onClick={transferDraftFile}>{draftFile === 'save' ? draftFilesText.chooseSave : draftFilesText.chooseRestore}</button></footer>
    </Modal>}
    {collectedDialog && <ResultExportDialog result={collectedDialog.result} tabId={tab.id} scope={collectedDialog.scope}
      allowSql={collectedDialog.scope === 'rectangle'} sqlDialect="postgresql"
      onClose={() => setCollectedDialog(undefined)}/>}
    {exportPage && <PostgresTableExportDialog target={target} page={exportPage} filtered={isPostgresTableFiltered(options.filter)}
      isCurrent={() => !!lifetime.current && !!exportPage.exportToken && issued.current === exportPage.exportToken &&
        !recordDirty.current} onClose={() => setExportPage(undefined)}/>}
    {layoutOpen && page && <TablePreferencesDialog title={layoutText.title} hint={layoutText.hint} defaultWidth={170}
      preferences={layoutView.preferences} pending={layoutView.pending} dirty={layoutView.dirty} error={layoutError || layoutView.error}
      cleanNotice={layoutView.fromPreset ? layoutText.fromPreset : undefined}
      onChange={changeLayout} onSave={() => persistLayout()} onReset={() => persistLayout(true)} resetPrompt={layoutText.reset}
      onReload={() => { setLayoutError(''); void layout.reload(); }} reloadPrompt={layoutText.discard} reloadLabel={layoutText.reload}
      fitSource={() => ({ columns: gridLayout.columns.map(column => ({ ...column, key: column.name })), rowCount: page.rows.length,
        cell: (index, name) => cellPreview(page.rows[index][gridLayout.columns.find(column => column.name === name)!.key]) })}
      onClose={() => setLayoutDialog(undefined)}/>}
    {sortPageToken && <Modal title={tableSortZh.entry} onClose={() => setSortPageToken(undefined)} wide>
      <div className="modal-content pg-table-sort-dialog">
        <TableSortPanel columns={columnNames} initial={sortRules} hint={text.sortHint} isCurrent={sortIsCurrent}
          onClose={() => setSortPageToken(undefined)} onApply={sort => {
            if (!sortIsCurrent()) return false;
            setSortPageToken(undefined);
            navigate({ ...firstPage, sort });
            return true;
          }}/>
      </div>
    </Modal>}
    {presetPage && <Modal title={text.presets} onClose={() => { if (!lease.current) setPresetPage(undefined); }} wide>
      <div className="modal-content">
        <TablePresetPanel postgres target={{ connectionId: target.connectionId, database: target.database, table: target.table }}
          connectionVersion={connectionVersion} refreshVersion={0} columns={columnNames}
          configuration={postgresTablePresetConfiguration(options, layoutView.preferences)} layoutDirty={layoutView.dirty} disabled={!presetIsCurrent()}
          beforeApply={presetIsCurrent} onApply={applyPreset}/>
      </div>
    </Modal>}
    {importReview && <SqliteNetworkTransferReview transfer={importReview} back={() => setImportReview(undefined)}/>}
    {importPage && <ImportDialog target={target} page={importPage}
      isCurrent={() => !!lifetime.current && !!importPage.exportToken && issued.current === importPage.exportToken &&
        !recordDirty.current} onClose={() => setImportPage(undefined)}
      onOutcome={(outcome, committed, review) => {
        if (!lifetime.current || issued.current !== importPage.exportToken) return;
        checkedExport.clear();
        history.reset(draftRef.current);
        setImportPage(undefined); setImportReview(review); setRequiresRefresh(true); setMessage(outcome);
        if (committed) void run(isCurrent => read(options, isCurrent));
      }}/>}
    {gridReference && <Modal title={referenceText.title} onClose={() => closeGridReference(gridReference)} wide>
      <div className="modal-content"><PostgresReferencePicker source={gridReference}
        onChoose={gridReference.stage} onClose={() => closeGridReference(gridReference)}/></div>
    </Modal>}
    {browsedReference && <Modal title={browsedReference.input.childrenRow === undefined ? referenceText.browseTitle : referenceText.childrenTitle}
      onClose={() => setBrowsedReference(undefined)} wide>
      <div className="modal-content"><PostgresReferencePicker source={browsedReference} onClose={() => setBrowsedReference(undefined)}
        onOpen={opened => {
          if (!browsedReference.current()) throw Error(referenceText.relatedExpired);
          const workspace = useWorkspace.getState();
          if (workspace.settings.tabs.length >= 100) throw Error(referenceText.relatedTabsFull);
          workspace.openTab({ id: opened.tabId, kind: 'table', title: referenceText.relatedTitle(opened.table),
            connectionId: target.connectionId, database: target.database, table: opened.table });
        }}/></div>
    </Modal>}
    <TableReadHistory history={readHistory}/>
    {form && page && <PostgresRecordForm page={page} row={form.row}
      duplicate={form.duplicate}
      editingDraft={!!form.insertion}
      current={() => issued.current === page.exportToken && !requiresRefresh && !lease.current && layoutScope.current.current()}
      initial={form.insertion?.change ?? (form.duplicate ? { kind: 'insert', fields: form.duplicate.fields } : stagedChange?.kind === 'update' ? stagedChange : undefined)}
      reference={referenceSource(active && stagedChange?.kind !== 'delete' &&
        (form.row === null ? page.capabilities.insert : page.capabilities.update),
        () => form.insertion ? insertDraftCurrent(form.insertion) : form.duplicate ? duplicateCurrent(form.duplicate) : !!form)}
      onSave={change => form.insertion ? stageInsertDraft(form.insertion, change) : form.duplicate ? stageDuplicate(form.duplicate, change) : stage(change)}
      onClose={() => form.insertion ? closeInsertDraft(form.insertion) : form.duplicate ? closeDuplicate(form.duplicate) : setForm(undefined)}/>}
    {filteredUpdate && <PostgresBatchFillDialog columns={filteredUpdate.page.columns.filter(isPostgresFilteredUpdateColumn)} count={0}
      filtered={{ initial: filteredUpdate.fields, busy, error: error || (filteredUpdate.fields ? message : '') }} onStage={prepareFilteredUpdate} onClose={() => {
        if (!busy) { setFilteredUpdate(undefined); setError(''); }
      }}/>}
    {preview && <Modal title={preview.recordMatch ? transferText.matchTitle : preview.filteredDelete ? filteredDeleteText.title : text.preview} onClose={closePreview} wide>
      <div className="modal-content pg-table-preview">
        {preview.recordMatch ? <>
          <p>{transferText.matchCount(preview.recordMatch.rows, transferText.matchModes[preview.recordMatch.mode], preview.recordMatch.key.name)}</p>
          <p>{transferText.matchHint}</p>
          {preview.statements.map(statement => <pre key={statement}>{statement}</pre>)}
          <Field label={transferText.matchConfirmHint(preview.recordMatch.confirmation)}><input aria-label={transferText.matchConfirm}
            value={confirmedMatchTarget} disabled={busy} onChange={event => setConfirmedMatchTarget(event.target.value)}/></Field>
        </> : <>
          <p>{preview.filteredDelete ? filteredDeleteText.sideEffects : text.previewHint}</p>
          <p>{text.change.insert} {preview.counts.insert}　{text.change.update} {preview.counts.update}　{text.change.delete} {preview.counts.delete}</p>
        </>}
        {filteredPreview && <>
          <p>{preview.filteredDelete ? filteredDeleteText.affected(target.table, preview.counts.delete) : filteredUpdateText.affected(preview.counts.update)} {filteredUpdateText.verify}</p>
          <h3>{filteredUpdateText.conditions}</h3><pre>{filteredPreview.condition}</pre>
          {filteredPreview.parameters.length > 0 && <><p>{filteredUpdateText.parameters}</p><pre>{JSON.stringify(filteredPreview.parameters, null, 2)}</pre></>}
          {preview.filteredUpdate && <dl>{preview.filteredUpdate.fields.map(field => <div key={field.column}>
            <dt>{page?.columns.find(column => column.key === field.column)?.name}</dt>
            <dd>{'value' in field.value ? field.value.value : field.value.mode === 'null' ? 'NULL' : 'DEFAULT'}</dd>
          </div>)}</dl>}
          <pre>{preview.statements[0]}</pre>
          <Field label={preview.filteredDelete ? filteredDeleteText.confirmation : filteredUpdateText.confirmation}><input value={confirmedRows} inputMode="numeric" maxLength={4} disabled={busy}
            onChange={event => setConfirmedRows(event.target.value)}/></Field>
        </>}
        <ol>{draft.map(({ change, offset }, index) => <li key={index}>
          <strong>{text.change[change.kind]}{change.kind === 'insert' ? '' : ' · ' + text.originalRow(offset + change.row + 1)}</strong>
          {change.kind !== 'delete' && <dl>{change.fields.map(field => <div key={field.column}>
            <dt>{page?.columns.find(column => column.key === field.column)?.name}</dt>
            <dd>{'value' in field.value ? field.value.value : field.value.mode === 'null' ? 'NULL' : 'DEFAULT'}</dd>
          </div>)}</dl>}
          <pre>{preview.statements[index]}</pre>
        </li>)}</ol>
      </div>
      <footer className="modal-footer"><button disabled={busy} onClick={closePreview}>{text.cancel}</button>
        {preview.filteredUpdate && page && <button disabled={busy} onClick={() => {
          setFilteredUpdate({ page, fields: preview.filteredUpdate?.fields }); setPreview(undefined);
        }}>{filteredUpdateText.edit}</button>}
        <button className={preview.filteredDelete ? 'danger' : 'primary'} disabled={busy || !active || filteredCount !== undefined && confirmedRows !== String(filteredCount) ||
          !!preview.recordMatch && (!recordMatchCurrent() || confirmedMatchTarget !== preview.recordMatch.confirmation)}
          onClick={apply}>{preview.recordMatch ? transferText.matchApply : preview.filteredDelete ? filteredDeleteText.apply : text.apply}</button></footer>
    </Modal>}
  </div>;
}
