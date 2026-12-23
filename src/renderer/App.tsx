import { queryViewDraftZh } from './locales/queryViewDraft.zh-CN';
import type { QueryViewDraft, ViewQuerySeed } from './queryViewDraft';
import { appDialogSelector, appModalSelector } from './modalSelectors';
import { QueryTargetDialog } from './components/QueryTargetDialog';
import { QueryJoinStartDialog } from './components/QueryJoinStartDialog';
import { SqliteQueryBuilderDialog } from './components/SqliteQueryBuilderDialog';
import { PostgresQueryBuilderDialog } from './components/PostgresQueryBuilderDialog';
import { completionIdentifier } from '../shared/completionLexical';
import { tableForeignKeyJoinZh as joinText } from './locales/tableForeignKeyJoin.zh-CN';
import type { QueryTargetDraft } from './queryDuplicateIntent';
import { MysqlDatabaseBackupDialog } from './components/MysqlDatabaseBackupDialog';
import { MysqlSqlFileDialog } from './components/MysqlSqlFileDialog';
import { ServerDataCompareDialog } from './components/ServerDataCompareDialog';
import { SqliteDataCompareDialog } from './components/SqliteDataCompareDialog';
import { SqliteNetworkCompareDialog } from './components/SqliteNetworkCompareDialog';
import { SqliteNetworkStructureDialog, type RenderSqliteNetworkStructure } from './components/SqliteNetworkStructureDialog';
import { SqliteTableTransferDialog } from './components/SqliteTableTransferDialog';
import { SqliteStructureCompareDialog } from './components/SqliteStructureCompareDialog';
import type { ComparePairEndpoints, DataCompareBatchConfiguration } from '../shared/dataCompareBatch';
import type { RenderComparedStructure } from './structureDataCompare';
import type { ComparedTransferDraft } from './comparedTableTransfer';
import { ComparedSqliteTransfer } from './components/ComparedSqliteTransfer';
import { DatabaseBackupArchiveDialog } from './components/DatabaseBackupArchiveDialog';
import { PostgresTableBackupDialog } from './components/PostgresTableBackupDialog';
import { PostgresSqlFileDialog } from './components/PostgresSqlFileDialog';
import { PostgresDatabaseBackupDialog } from './components/PostgresDatabaseBackupDialog';
import { PostgresArchiveDialog } from './components/PostgresArchiveDialog';
import type { PostgresArchiveRestoreChoice } from '../shared/postgresArchive';
import { PostgresCreateRoutineDialog } from './components/PostgresCreateRoutineDialog';
import { PostgresRoutineDialog } from './components/PostgresRoutineDialog';
import { PostgresCreateSequenceDialog, PostgresSequenceDialog } from './components/PostgresSequenceDialog';
import type { PostgresCreateViewKind } from '../shared/postgresCreateView';
import { postgresColumnEditZh } from './locales/postgresColumnEdit.zh-CN';
import { postgresViewManageZh } from './locales/postgresViewManage.zh-CN';
import { postgresIdentifier, postgresRelationName } from '../shared/postgresSql';
import { PostgresDatabaseManageDialog } from './components/PostgresDatabaseManageDialog';
import { postgresDatabaseManageZh } from './locales/postgresDatabaseManage.zh-CN';
import type { PostgresDatabaseManageInput } from '../shared/postgresDatabaseManage';
import { PostgresStorageDialog } from './components/PostgresStorageDialog';
import { PostgresExtensionManageDialog } from './components/PostgresExtensionManageDialog';
import { PostgresSchemaManageDialog } from './components/PostgresSchemaManageDialog';
import { postgresSchemaManageZh } from './locales/postgresSchemaManage.zh-CN';
import type { PostgresSchemaPreviewInput } from '../shared/postgresSchemaManage';
import { PostgresCreateTableDialog } from './components/PostgresCreateTableDialog';
import { PostgresTableCopyDialog } from './components/PostgresTableCopyDialog';
import { PostgresStructureCompareDialog } from './components/PostgresStructureCompareDialog';
import { PostgresTableTransferDialog } from './components/PostgresTableTransferDialog';
import { PostgresTableTransferBatchDialog } from './components/PostgresTableTransferBatchDialog';
import { ResultInsertDialog, type FixedResultInsertTarget } from './components/ResultInsertDialog';
import { StagedDraftTransferDialog, stagedDraftProfiles, type StagedDraftTransferRequest } from './components/StagedDraftTransferDialog';
import { ResultInsertSourceIntent } from './resultInsertUi';
import { networkTransferData, networkTransferSource, networkTransferSourceLabel } from './networkQueryTransfer';
import type { ResultInsertTarget } from '../shared/resultInsert';
import { PostgresCreateViewDialog } from './components/PostgresCreateViewDialog';
import { PostgresStructureDialog, type PostgresStructureSearchFocus } from './components/PostgresStructureDialog';
import { PostgresTableTab } from './components/PostgresTableTab';
import { PostgresRelatedTableTab } from './components/PostgresRelatedTableTab';
import { isPostgresRelatedTabId } from '../shared/postgresRelatedTab';
import { PostgresQueryTab } from './components/PostgresQueryTab';
import { isSqliteRelatedTabId } from '../shared/sqliteRelatedTab';
import { isPostgresPresetTabId } from '../shared/postgresPresetTab';
import { isTablePresetTabId } from '../shared/tablePresetTab';
import { productName } from '../shared/productName';
import { SqliteObjectsDialog, type SqliteObjectsScope } from './components/SqliteObjectsDialog';
import { assertSqliteObjectsScopeAvailable, assertSqliteObjectsTargetAvailable, sqliteObjectsTabMatches } from './sqliteObjectsAvailability';
import { sqliteObjectsZh } from './locales/sqliteObjects.zh-CN';
import type { SqliteObjectsAction, SqliteObjectsTarget, SqliteObjectsOutcome, SqliteTriggerBatchItem } from '../shared/sqliteObjects';
import { SqliteTableMaintenanceDialog } from './components/SqliteTableMaintenanceDialog';
import { assertSqliteTableMaintenanceTargetAvailable, sqliteTableMaintenanceTabMatches } from './sqliteTableMaintenanceAvailability';
import { sqliteTableMaintenanceZh } from './locales/sqliteTableMaintenance.zh-CN';
import type { SqliteTableMaintenanceAction, SqliteTableMaintenanceTarget, SqliteTableMaintenanceOutcome } from '../shared/sqliteTableMaintenance';
import { SqliteTableRenameDialog } from './components/SqliteTableRenameDialog';
import { assertSqliteTableRenameTargetAvailable, sqliteTableRenameTabMatches } from './sqliteTableRenameAvailability';
import { sqliteTableRenameZh } from './locales/sqliteTableRename.zh-CN';
import type { SqliteTableRenameTarget, SqliteTableRenameOutcome } from '../shared/sqliteTableRename';
import { SqliteTableTab } from './components/SqliteTableTab';
import { SqliteIndexesDialog } from './components/SqliteIndexesDialog';
import { assertSqliteIndexesTargetAvailable } from './sqliteIndexesAvailability';
import { sqliteIndexesZh } from './locales/sqliteIndexes.zh-CN';
import type { SqliteIndexesTarget } from '../shared/sqliteIndexes';
import { SqliteTableRebuildDialog } from './components/SqliteTableRebuildDialog';
import { assertSqliteTableRebuildTargetAvailable } from './sqliteTableRebuildAvailability';
import { sqliteTableRebuildZh } from './locales/sqliteTableRebuild.zh-CN';
import type { SqliteTableRebuildTarget } from '../shared/sqliteTableRebuild';
import { SqliteColumnsDialog } from './components/SqliteColumnsDialog';
import { assertSqliteColumnsTargetAvailable } from './sqliteColumnsAvailability';
import { sqliteColumnsZh } from './locales/sqliteColumns.zh-CN';
import type { SqliteColumnsTarget } from '../shared/sqliteColumns';
import { sqliteZh } from './locales/sqlite.zh-CN';
import { openSqliteObject } from './sqliteNavigation';
import { NavigationToolbar } from './components/NavigationToolbar';
import { ObjectInformationPane } from './components/ObjectInformationPane';
import { ObjectBrowser, ObjectDatabasePicker } from './components/ObjectBrowser';
import { SidebarTreeProvider, useSidebarSelection } from './components/SidebarContextMenu';
import { useUiCommandRuntime, useUiCommandScope, uiCommands, type UiCommandHandler } from './uiCommands';
import type { UiCommandId } from '../shared/uiCommands';
import type { ObjectCategory } from '../shared/objectBrowser';
import { targetKey } from '../shared/workbench';
import { navigationZh } from './locales/navigation.zh-CN';
import { ImportNewTableDialog } from './components/ImportNewTableDialog';
import type { DatabaseDropTarget } from '../shared/databaseDrop';
import { DatabaseDropDialog } from './components/DatabaseDropDialog';
import { databaseDropServices, assertDatabaseDropTargetAvailable } from './databaseDropServices';
import { databaseDropZh } from './locales/databaseDrop.zh-CN';
import { SqlKeywordCasePreferences } from './components/SqlKeywordCasePreferences';
import { sqlFormattingZh } from './locales/sqlFormatting.zh-CN';
import { EditorIndentPreferencesDialog } from './components/EditorIndentPreferences';
import { readEditorWordWrap } from '../shared/editorWordWrap';
import { EditorFontPreferencesDialog } from './components/EditorFontPreferencesDialog';
import { ExternalSqlEditorDialog } from './components/ExternalSqlEditorDialog';
import { ExplainSnapshotDialog } from './components/ExplainSnapshotDialog';
import { GridZoomProvider } from './gridZoom';
import { QueryResultSnapshotDialog } from './components/QueryResultSnapshotDialog';
import { queryResultSnapshotViewerZh } from './locales/queryResultSnapshotViewer.zh-CN';
import type { RoutineInvocationTarget } from '../shared/routineInvocation';
import { RoutineInvocationDialog } from './components/RoutineInvocationDialog';
import { routineInvocationZh } from './locales/routineInvocation.zh-CN';
import { OpenTabSearchRegistry, type OpenTabSearchEntry } from './openTabSearch';
import { WorkspaceTabStrip } from './components/WorkspaceTabStrip';
import type { TabOrderRef } from './tabOrder';
import { OpenTabSearchDialog } from './components/OpenTabSearchDialog';
import { openTabSearchZh } from './locales/openTabSearch.zh-CN';
import { explainSnapshotZh } from '../shared/explainSnapshot.zh-CN';
import { editorFontZh } from './locales/editorFont.zh-CN';
import type { TableCheckTarget } from '../shared/tableChecks';
import { tableCheckMessages } from '../shared/tableChecks';
import { TableCheckConstraintsDialog } from './components/TableCheckConstraintsDialog';
import { assertTableChecksTargetAvailable, tableChecksServices } from './tableChecksServices';
import { TableCopyDataDialog } from './components/TableCopyDataDialog';
import { tableCopyDataServices, assertTableCopyDataTargetAvailable } from './tableCopyDataServices';
import { tableCopyDataZh } from './locales/tableCopyData.zh-CN';
import type { TableCreateApplyOutput } from '../shared/tableCreate';
import { SqliteTableCopyDialog, SqliteTableCreateDialog } from './components/SqliteTableCreateDialog';
import { prepareSqliteStagedTable } from './sqliteRecordTransfer';
import { preparePostgresStagedTable } from './postgresStagedTable';
import { prepareMysqlStagedTable } from './mysqlStagedTable';
import { MysqlStagedTableDialog } from './components/MysqlStagedTableDialog';
import { postgresRecordTransferZh } from './locales/postgresRecordTransfer.zh-CN';
import type { SqliteTableCreateOutcome } from '../shared/sqliteTableCreate';
import { sqliteTableCreateZh } from './locales/sqliteTableCreate.zh-CN';
import { tableCreateZh } from './locales/tableCreate.zh-CN';
import { TableCopyStructureDialog } from './components/TableCopyStructureDialog';
import { tableCopyStructureServices, assertTableCopyStructureTargetAvailable } from './tableCopyStructureServices';
import { tableCopyStructureZh } from './locales/tableCopyStructure.zh-CN';
import { MysqlDataTransferDialog } from './components/MysqlDataTransferDialog';
import { PostgresMysqlTransferDialog } from './components/PostgresMysqlTransferDialog';
import { SchemaCompareWorkspace } from './components/SchemaCompareWorkspace';
import { schemaCompareServices } from './schemaCompareServices';
import { PostgresRolesDialog } from './components/PostgresRolesDialog';
import { ServerMonitorEntry } from './components/ServerMonitorEntry';
import { serverMonitorZhCN } from './serverMonitorZh';
import { schemaCompareZh } from './locales/schemaCompare.zh-CN';
import { zh, formatText } from './locales/zh-CN';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useApplicationInfo } from './useApplicationInfo';
import { useExternalObjectUris } from './useExternalObjectUris';
import { EncryptionStatus } from './components/EncryptionStatus';
import { version as bundledVersion } from '../../package.json';
import { Activity, ArrowRight, CheckCircle2, CircleHelp, Database, FileCode2, History, Moon, Plus, Search, Settings2, Sun, Table2, TerminalSquare, X } from 'lucide-react';
import type { ConnectionProfile, DatabaseObject, NetworkConnectionProfile, SqliteConnectionProfile } from '../shared/contracts';
import { errorMessage, invoke,uid } from './lib';
import { newQueryContext } from './connectionChanges';
import { copyConnectionOverview } from './connectionsTransfer';
import { connectionsTransferZh } from './locales/connectionsTransfer.zh-CN';
import { flushSettings, rememberOpenedSavedQueries, useWorkspace, type WorkspaceTab } from './store';
import { OpenQueryFileDialog } from './components/OpenQueryFileDialog';
import { completionServerFacts } from './completionServerFacts';
import { Sidebar, sidebarObjectActions } from './components/Sidebar';
import { WorkbenchDialog, ObjectLinkDialog } from './components/Workbench';
import { useWorkbench } from './workbench';
import { workbenchZh } from './locales/workbench.zh-CN';
import { createWorkbenchNavigation } from './workbenchNavigation';
import { HistoryInsertionRegistry, type HistoryInsertionTarget } from './historyInsertion';
import './workbench.css';
import { ConnectionDialog } from './components/ConnectionDialog';
import { ConnectionsTransferDialog } from './components/ConnectionsTransferDialog';
import { ConnectionOrganizationDialog } from './components/ConnectionOrganizationDialog';
import { connectionOrganizationZh } from '../shared/connectionOrganization.zh-CN';
import { ColumnPatchDialog } from './components/ColumnPatchDialog';
import type { StructureElement } from './structureElementFocus';
import { IndexPatchDialog } from './components/IndexPatchDialog';
import { TableRenameDialog } from './components/TableRenameDialog';
import { tableRenameServices, assertTableRenameTargetAvailable } from './tableRenameServices';
import { tableRenameZh } from './locales/tableRename.zh-CN';
import { reconcileTableRenameFavorites, tableRenameTabMatches } from './tableRenameReconcile';
import type { TableRenameApplyOutput } from '../shared/tableRename';
import { TableDropDialog } from './components/TableDropDialog';
import { assertTableDropTargetAvailable, tableDropServices } from './tableDropServices';
import { tableDropZh } from './locales/tableDrop.zh-CN';
import { tableDropTabMatches } from './tableDropUi';
import { TableTruncateDialog } from './components/TableTruncateDialog';
import { assertTableTruncateTargetAvailable, tableTruncateServices } from './tableTruncateServices';
import { tableTruncateZh } from './locales/tableTruncate.zh-CN';
import { TableCommentDialog } from './components/TableCommentDialog';
import { DatabaseDefaultEncodingDialog } from './components/DatabaseDefaultEncodingDialog';
import type { DatabaseDefaultEncodingTarget } from '../shared/databaseDefaultEncoding';
import { databaseDefaultEncodingServices, assertDatabaseDefaultEncodingTargetAvailable } from './databaseDefaultEncodingServices';
import { databaseDefaultEncodingZh } from './locales/databaseDefaultEncoding.zh-CN';
import { TableDefaultEncodingDialog } from './components/TableDefaultEncodingDialog';
import { assertTableDefaultEncodingTargetAvailable, tableDefaultEncodingServices } from './tableDefaultEncodingServices';
import { tableDefaultEncodingZh } from './locales/tableDefaultEncoding.zh-CN';
import { assertTableCommentTargetAvailable, tableCommentServices } from './tableCommentServices';
import { tableCommentZh } from './locales/tableComment.zh-CN';
import { ForeignKeyPatchDialog } from './components/ForeignKeyPatchDialog';
import { assertForeignKeyTargetsAvailable, foreignKeyPatchServices } from './foreignKeyPatchServices';
import { foreignKeyPatchZh } from './locales/foreignKeyPatches.zh-CN';
import { assertIndexTargetAvailable, indexPatchServices } from './indexPatchServices';
import { indexPatchZh } from './locales/indexPatches.zh-CN';
import { assertColumnTargetAvailable, columnPatchServices, columnTargetKey } from './columnPatchServices';
import type { TableColumnPatchTarget } from '../shared/tableColumnPatches';
import { columnPatchZh } from './locales/columnPatches.zh-CN';
import { QueryTab } from './components/QueryTab';
import { QueryCloseRequests, type QueryCloseRequest } from './queryCloseIntent';
import { QueryCloseQueue, type QueryCloseRange } from './queryCloseQueue';
import { captureRetainedQuery, RecentClosedQueries, type RetainedQuery } from './recentClosedQueries';
import { RetainedQueriesDialog } from './components/RetainedQueriesDialog';
import { QueryTabRenameDialog } from './components/QueryTabRenameDialog';
import { queryCloseZh } from './locales/queryClose.zh-CN';
import { TableTab } from './components/TableTab';
import { consumeStagedRecordTransfer as consumeIncomingQuery, samePostgresTransferTable, stagedRecordTransferInput, usePostgresRecordTransfer, type PostgresRecordTransfer, type RecordTransferInput } from './postgresRecordTransfer';
import { DdlDialog, SchemaDialog } from './components/SchemaDialog';
import { TransferDialog } from './components/TransferDialog';
import { HistoryDialog, TasksDialog } from './components/ActivityDialog';
import { ErrorBox, Field, Modal, Spinner } from './components/ui';
import { DataTypeColorPreferences } from './components/DataTypeColor';
import {StructureSearchDialog} from './components/StructureSearchDialog';
import {DataSearchDialog} from './components/DataSearchDialog';
import {databaseSearchZh} from './locales/databaseSearch.zh-CN';
import{SavedQuerySearchDialog}from'./components/SavedQuerySearchDialog';
import{savedQuerySearchZh}from'./locales/savedQuerySearch.zh-CN';
import type {SavedQueryNavigationSource} from '../shared/savedQuerySearch';
import type {DefinitionSearchOpen} from '../shared/definitionNavigation';
import { TableAutoIncrementDialog } from './components/TableAutoIncrementDialog';
import { tableAutoIncrementServices, assertTableAutoIncrementTargetAvailable } from './tableAutoIncrementServices';
import { tableAutoIncrementZh } from './locales/tableAutoIncrement.zh-CN';

const readIncomingQuery = () => usePostgresRecordTransfer.getState().snapshot;
interface StagedNetworkTransfer extends RecordTransferInput {
  intent: ResultInsertSourceIntent;
  fixed: FixedResultInsertTarget;
  committed?: ResultInsertTarget;
}
interface StagedDraftTransferOwner extends StagedDraftTransferRequest {
  tab: WorkspaceTab;
  current(): boolean;
}
type TransferTargetChoice = RecordTransferInput & { direct?: true };

/** 统一维护桌面工作空间、标签与对话框，并把退出前的编辑状态交回主进程。 */
export default function App() {
  const historyInsertionRegistry = useMemo(() => new HistoryInsertionRegistry(), []);
  return <SidebarTreeProvider queryInsertion={historyInsertionRegistry}><WorkspaceApp historyInsertionRegistry={historyInsertionRegistry}/></SidebarTreeProvider>;
}

/** 全局导航与页面共用树目标；原生菜单运行时只在此挂接一次。 */
function WorkspaceApp({ historyInsertionRegistry }: { historyInsertionRegistry: HistoryInsertionRegistry }) {
  useUiCommandRuntime();
  const incomingQuery = usePostgresRecordTransfer(state => state.snapshot);
  // 暂存替换不允许旧菜单命令接管新批次，也不把记录内容放入菜单状态。
  const incomingCommandVersion = useMemo(() => incomingQuery ? uid() : '', [incomingQuery]);
  const treeSelection = useSidebarSelection();
  const tableTool = treeSelection.request, closeTableTool = treeSelection.finishRequest;
  const [objectInformation, setObjectInformation] = useState<'closed' | 'normal' | 'expanded'>('closed');
  const state = useWorkspace(); const { settings, ready, connections, notice } = state;
  const closeRequests = useMemo(() => new QueryCloseRequests(), []);
  const retainedQueries = useMemo(() => new RecentClosedQueries(), []);
  const retainedListRef = useRef<string | undefined>(undefined);
  const [retainedList, setRetainedList] = useState<string>();
  const queryTabRenameRef = useRef<{ id: string; anchor: TabOrderRef; title: string } | undefined>(undefined);
  const [queryTabRename, setQueryTabRename] = useState<typeof queryTabRenameRef.current>();
  useEffect(() => useWorkspace.subscribe((next, previous) => {
    if (next.connections !== previous.connections || next.connectionVersions !== previous.connectionVersions) retainedQueries.prune(next);
  }), [retainedQueries]);
  const [queryCloseRequest, setQueryCloseRequest] = useState<QueryCloseRequest>();
  const otherQueryClose = useRef<QueryCloseQueue | null>(null), [closingOtherQueries, setClosingOtherQueries] = useState(false);
  const [queryCloseCommit, setQueryCloseCommit] = useState<{ queue: QueryCloseQueue; request: QueryCloseRequest }>();
  useEffect(() => () => { otherQueryClose.current?.dispose(); }, []);
  const [connectionsTransfer, setConnectionsTransfer] = useState(false);
  const [connectionOrganization, setConnectionOrganization] = useState(false);
  const workbench = useWorkbench();
  const [workbenchDialog, setWorkbenchDialog] = useState(false), [objectLinkDialog, setObjectLinkDialog] = useState(false);
  const [editorFontPreferences, setEditorFontPreferences] = useState(false);
  const [externalEditorPreferences, setExternalEditorPreferences] = useState(false);
  const [sqlFormatPreferences, setSqlFormatPreferences] = useState(false);
  const [explainSnapshot, setExplainSnapshot] = useState(false);
  const [resultSnapshot, setResultSnapshot] = useState(false);
  const [mysqlDatabaseBackup, setMysqlDatabaseBackup] = useState(false);
  const [mysqlSqlFile, setMysqlSqlFile] = useState(false);
  const [backupArchive, setBackupArchive] = useState(false);
  const [postgresBackup, setPostgresBackup] = useState(false);
  const [postgresSqlFile, setPostgresSqlFile] = useState(false);
  const [postgresDatabaseBackup, setPostgresDatabaseBackup] = useState(false);
  const [postgresArchive, setPostgresArchive] = useState(false);
  const [postgresArchiveRestore, setPostgresArchiveRestore] = useState<PostgresArchiveRestoreChoice>();
  const [serverDataCompare, setServerDataCompare] = useState<'postgres' | 'mysql'>();
  const [sqliteDataCompare, setSqliteDataCompare] = useState(false);
  const [sqliteNetworkDataCompare, setSqliteNetworkDataCompare] = useState(false);
  const [sqliteComparedTransferDirty, setSqliteComparedTransferDirty] = useState(false);
  const [sqliteTableTransfer, setSqliteTableTransfer] = useState(false);
  const [sqliteStructureCompare, setSqliteStructureCompare] = useState(false);
  const [routineInvocationTarget, setRoutineInvocationTarget] = useState<RoutineInvocationTarget | null>(null);
  const routineInvocationTargetRef = useRef(routineInvocationTarget); routineInvocationTargetRef.current = routineInvocationTarget;
  const [tabSearch, setTabSearch] = useState<{ id: string; registry: OpenTabSearchRegistry } | null>(null);
  const tabSearchRef = useRef<typeof tabSearch>(null), tabStripRef = useRef<HTMLDivElement | null>(null);
  const [tabScrollRevision, setTabScrollRevision] = useState(0);
  // Registry只记录文档目标代次，不读取正文；坏状态会撤销旧token但不抛出到工作区订阅者。
  useLayoutEffect(() => {
    if (!tabSearch) return;
    const observe = () => { try { tabSearch.registry.observe(useWorkspace.getState().settings.tabs); } catch { tabSearch.registry.dispose(); } };
    observe(); return useWorkspace.subscribe(observe);
  }, [tabSearch]);
  const tabOrderKey = JSON.stringify(settings.tabs.map(tab => tab.id));
  const tabScrollOrigin = useRef({ active: settings.activeTabId, revision: tabScrollRevision });
  /** 导航保活动标签可见；纯重排优先保条带内的键盘焦点，不抢回其它活动标签。 */
  useLayoutEffect(() => {
    const strip = tabStripRef.current, previous = tabScrollOrigin.current;
    const focused = (document.activeElement as HTMLElement | null)?.closest?.('.workspace-tab-button') as HTMLElement | null;
    const current = previous.active === settings.activeTabId && previous.revision === tabScrollRevision && focused && strip?.contains(focused)
      ? focused : strip?.querySelector<HTMLElement>('[data-active-workspace-tab="true"]');
    tabScrollOrigin.current = { active: settings.activeTabId, revision: tabScrollRevision };
    if (typeof current?.scrollIntoView === 'function') current.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'auto' });
  }, [settings.activeTabId, tabOrderKey, tabScrollRevision]);
  const [schemaCompare, setSchemaCompare] = useState(false);
  const [postgresStructureCompare, setPostgresStructureCompare] = useState(false);
  const [postgresStructureCompareBusy, setPostgresStructureCompareBusy] = useState(false);
  const [mysqlDataTransfer, setMysqlDataTransfer] = useState(false);
  const [crossEngineWorkspace, setCrossEngineWorkspace] = useState<'transfer' | 'structure' | 'data'>();
  const [postgresMysqlTransferBusy, setPostgresMysqlTransferBusy] = useState(false);
  const stagedNetworkRef = useRef<StagedNetworkTransfer | undefined>(undefined);
  const [stagedNetwork, setStagedNetwork] = useState<StagedNetworkTransfer>();
  const [stagedNetworkBusy, setStagedNetworkBusy] = useState(false);
  const [stagedDraftChoice, setStagedDraftChoice] = useState<TransferTargetChoice>();
  const pendingDraftRef = useRef<StagedDraftTransferOwner | undefined>(undefined);
  const [pendingDraft, setPendingDraft] = useState<StagedDraftTransferOwner>();
  useEffect(() => {
    const revoke = () => {
      if (!pendingDraftRef.current || pendingDraftRef.current.current()) return;
      pendingDraftRef.current = undefined;
      setPendingDraft(undefined);
    };
    const unsubscribeWorkspace = useWorkspace.subscribe(revoke);
    const unsubscribeTransfer = usePostgresRecordTransfer.subscribe(revoke);
    return () => { unsubscribeWorkspace(); unsubscribeTransfer(); pendingDraftRef.current = undefined; };
  }, []);
  useEffect(() => {
    if (stagedNetwork && !stagedNetwork.current()) stagedNetwork.intent.invalidate();
  }, [stagedNetwork, incomingQuery, connections]);
  const [postgresTableTransfer, setPostgresTableTransfer] = useState(false);
  const [postgresTableTransferBusy, setPostgresTableTransferBusy] = useState(false);
  const [serverMonitor, setServerMonitor] = useState(false);
  const [postgresRoles, setPostgresRoles] = useState(false);
  const [structureSearch,setStructureSearch]=useState(false);
  const [dataSearch,setDataSearch]=useState(false);
  const [dataSearchEditDirty,setDataSearchEditDirty]=useState(false);
  const [dataSearchConnection,setDataSearchConnection]=useState<string>();
  const[savedQuerySearch,setSavedQuerySearch]=useState(false),[querySearchPositions,setQuerySearchPositions]=useState<Record<string,SavedQueryNavigationSource>>({});
  // 原文摘要绑定的有界命中仅留当前窗口内存，关闭标签清理，不进入持久化工作台。
  useEffect(()=>{setQuerySearchPositions(previous=>{const ids=new Set(settings.tabs.map(tab=>tab.id)),entries=Object.entries(previous).filter(([id])=>ids.has(id));return entries.length===Object.keys(previous).length?previous:Object.fromEntries(entries);});},[settings.tabs]);
  const [connectionCopy, setConnectionCopy] = useState<ConnectionProfile | null>(null);
  const [connectionDialog, setConnectionDialog] = useState<ConnectionProfile | 'new' | null>(null); const [newQuery, setNewQuery] = useState(false);
  const [workspaceFileOpen, setWorkspaceFileOpen] = useState<'open' | 'recent' | null>(null);
  const [queryTarget, setQueryTarget] = useState<QueryTargetDraft>();
  const [objectPicker, setObjectPicker] = useState<ObjectCategory | null>(null);
  const [editorIndentPreferences, setEditorIndentPreferences] = useState(false);
  const [navigationHelp, setNavigationHelp] = useState<'usage' | 'shortcuts' | null>(null);
  const [history, setHistory] = useState<{ section: 'history' | 'queries'; connectionId?: string } | null>(null); const [tasks, setTasks] = useState(false); const [preferences, setPreferences] = useState(false); const [about, setAbout] = useState(false);
  const [historyInsertion, setHistoryInsertion] = useState<HistoryInsertionTarget | null>(null);
  const historyInsertionRef = useRef<HistoryInsertionTarget | null>(null);
  const [savedQueryInsertion, setSavedQueryInsertion] = useState<HistoryInsertionTarget | null>(null);
  const savedQueryInsertionRef = useRef<HistoryInsertionTarget | null>(null);
  useEffect(() => () => { historyInsertionRef.current?.dispose(); savedQueryInsertionRef.current?.dispose(); }, []);
  const [columnDialog, setColumnDialog] = useState<{ target: TableColumnPatchTarget; focusName?: string; rename: boolean; version: number } | null>(null);
  const columnTarget = columnDialog?.target; const [columnEdits, setColumnEdits] = useState(false);
  const [encodingTarget, setEncodingTarget] = useState<TableColumnPatchTarget | null>(null); const [encodingEdits, setEncodingEdits] = useState(false);
  const databaseDropPages = useRef<readonly WorkspaceTab[]>([]);
  const [databaseDropTarget, setDatabaseDropTarget] = useState<DatabaseDropTarget | null>(null), [databaseDropVersion, setDatabaseDropVersion] = useState(0), [databaseDropEdits, setDatabaseDropEdits] = useState(false);
  const [connectionRefreshVersions, setConnectionRefreshVersions] = useState<Record<string, number>>({});
  const [databaseEncodingTarget, setDatabaseEncodingTarget] = useState<DatabaseDefaultEncodingTarget | null>(null), [databaseEncodingVersion, setDatabaseEncodingVersion] = useState(0), [databaseEncodingEdits, setDatabaseEncodingEdits] = useState(false);
  const [copyDataTarget, setCopyDataTarget] = useState<TableColumnPatchTarget | null>(null), [copyDataVersion, setCopyDataVersion] = useState(0), [copyDataEdits, setCopyDataEdits] = useState(false);
  const [copyStructureTarget, setCopyStructureTarget] = useState<TableColumnPatchTarget | null>(null), [copyStructureVersion, setCopyStructureVersion] = useState(0), [copyStructureEdits, setCopyStructureEdits] = useState(false);
  const [renameTarget, setRenameTarget] = useState<TableColumnPatchTarget | null>(null), [renameVersion, setRenameVersion] = useState(0), [renameEdits, setRenameEdits] = useState(false);
  const [counterTarget, setCounterTarget] = useState<TableColumnPatchTarget | null>(null), [counterVersion, setCounterVersion] = useState(0), [counterEdits, setCounterEdits] = useState(false);
  const [dropTarget, setDropTarget] = useState<TableColumnPatchTarget | null>(null), [dropVersion, setDropVersion] = useState(0), [dropEdits, setDropEdits] = useState(false);
  const [truncateTarget, setTruncateTarget] = useState<TableColumnPatchTarget | null>(null), [truncateVersion, setTruncateVersion] = useState(0), [truncateEdits, setTruncateEdits] = useState(false);
  const [tableChecksDialog, setTableChecksDialog] = useState<{ id: string; target: TableCheckTarget; version: number } | null>(null);
  const tableChecksRef = useRef<typeof tableChecksDialog>(null); const [checksEdits, setChecksEdits] = useState(false);
  const [commentTarget, setCommentTarget] = useState<TableColumnPatchTarget | null>(null); const [commentEdits, setCommentEdits] = useState(false);
  const [indexDialog, setIndexDialog] = useState<{ target: TableColumnPatchTarget; focusName?: string } | null>(null);
  const indexTarget = indexDialog?.target; const [indexEdits, setIndexEdits] = useState(false);
  const [sqliteIndexOwner, setSqliteIndexOwner] = useState<{ target: SqliteIndexesTarget; version: number; focusName?: string } | null>(null), [sqliteIndexEdits, setSqliteIndexEdits] = useState(false);
  const sqliteIndexOwnerRef = useRef(sqliteIndexOwner); sqliteIndexOwnerRef.current = sqliteIndexOwner;
  const [sqliteObjectsOwner, setSqliteObjectsOwner] = useState<{ scope: SqliteObjectsScope; version: number; action: SqliteObjectsAction; sourceView?: string; viewSeed?: ViewQuerySeed } | null>(null), [sqliteObjectsEdits, setSqliteObjectsEdits] = useState(false);
  const sqliteObjectsOwnerRef = useRef(sqliteObjectsOwner); sqliteObjectsOwnerRef.current = sqliteObjectsOwner;
  const sqliteObjectsTargetRef = useRef<{ owner: NonNullable<typeof sqliteObjectsOwner>; target: SqliteObjectsTarget } | null>(null);
  const [sqliteMaintenanceOwner, setSqliteMaintenanceOwner] = useState<{ target: SqliteTableMaintenanceTarget; version: number; action: SqliteTableMaintenanceAction } | null>(null), [sqliteMaintenanceEdits, setSqliteMaintenanceEdits] = useState(false);
  const sqliteMaintenanceOwnerRef = useRef(sqliteMaintenanceOwner); sqliteMaintenanceOwnerRef.current = sqliteMaintenanceOwner;
  const [sqliteRenameOwner, setSqliteRenameOwner] = useState<{ target: SqliteTableRenameTarget; version: number } | null>(null), [sqliteRenameEdits, setSqliteRenameEdits] = useState(false);
  const sqliteRenameOwnerRef = useRef(sqliteRenameOwner); sqliteRenameOwnerRef.current = sqliteRenameOwner;
  const [sqliteColumnOwner, setSqliteColumnOwner] = useState<{ target: SqliteColumnsTarget; version: number; focusName?: string; rename: boolean } | null>(null), [sqliteColumnEdits, setSqliteColumnEdits] = useState(false);
  const [sqliteRebuildOwner, setSqliteRebuildOwner] = useState<{ target: SqliteTableRebuildTarget; version: number } | null>(null), [sqliteRebuildEdits, setSqliteRebuildEdits] = useState(false);
  const sqliteColumnOwnerRef = useRef(sqliteColumnOwner); sqliteColumnOwnerRef.current = sqliteColumnOwner;
  const sqliteRebuildOwnerRef = useRef(sqliteRebuildOwner); sqliteRebuildOwnerRef.current = sqliteRebuildOwner;
  const [foreignKeyDialog, setForeignKeyDialog] = useState<{ target: TableColumnPatchTarget; focusName?: string } | null>(null);
  const foreignKeyTarget = foreignKeyDialog?.target; const [foreignKeyEdits, setForeignKeyEdits] = useState(false);
  const [objectRefreshVersions, setObjectRefreshVersions] = useState<Record<string, number>>({});
  const [structureRefresh, setStructureRefresh] = useState<Record<string, { version: number; automatic: boolean }>>({});
  const [tableCreateEdits, setTableCreateEdits] = useState(false);
  const [schema, setSchema] = useState<{ connectionId: string; database: string; table?: string; copyPostgresTable?: string; copySqliteTable?: string;
    stagedSqlite?: ReturnType<typeof prepareSqliteStagedTable> & { snapshot: PostgresRecordTransfer; label: string; current(): boolean };
    stagedPostgres?: ReturnType<typeof preparePostgresStagedTable> & { snapshot: PostgresRecordTransfer; label: string; current(): boolean };
    stagedMysql?: ReturnType<typeof prepareMysqlStagedTable> & { connectionId: string; database: string; dialect: 'mysql' | 'mariadb';
      version: number; snapshot: PostgresRecordTransfer; label: string; current(): boolean };
    createView?: PostgresCreateViewKind | 'sequence' | 'routine'; viewSeed?: ViewQuerySeed } | null>(null);
  const [ddl, setDdl] = useState<{ connectionId: string; database?: string; object?: DatabaseObject; readOnly?:boolean; definitionSearch?:DefinitionSearchOpen; sqliteIndex?:string; structureSearchFocus?:PostgresStructureSearchFocus; management?: 'extensions' | 'storage'; viewSeed?: ViewQuerySeed } | null>(null);
  const [databaseCreateEdits, setDatabaseCreateEdits] = useState(false);
  const workbenchNavigation = useMemo(() => createWorkbenchNavigation(setDdl), []);
  useLayoutEffect(() => { workbenchNavigation.activate(); return () => workbenchNavigation.dispose(); }, [workbenchNavigation]);
  useLayoutEffect(() => { if (tableTool) workbenchNavigation.invalidate(); }, [tableTool, workbenchNavigation]);
  const openWorkbenchTarget = workbenchNavigation.open;
  useExternalObjectUris(ready, openWorkbenchTarget, closingOtherQueries || !!queryCloseRequest || !!queryCloseCommit);
  const [importNewTable, setImportNewTable] = useState<{ connectionId: string; database: string } | null>(null);
  const [importNewTableEdits, setImportNewTableEdits] = useState(false);
  const [transfer, setTransfer] = useState<{ mode: 'import' | 'export'; connectionId: string; database: string; table: string } | null>(null);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const refreshViews = useCallback(() => setRefreshVersion(value => value + 1), []);
  const { version, platform, runtimeError, encryptionAvailable, checkingEncryption, encryptionError, checkEncryption } = useApplicationInfo(bundledVersion);
  useEffect(() => {
    void useWorkspace.getState().initialize();
    void useWorkbench.getState().initialize();
    const unsubscribeTasks = window.dbark?.onTask(event => useWorkspace.getState().onTask(event));
    const unsubscribeMenu = window.dbark?.onMenu(action => {
      // 原生菜单也尊重模态焦点，防止片段或参数编辑期间叠加第二个工作区表单。
      if (action === 'persist-state') void flushSettings().catch(reason => useWorkspace.getState().notify(errorMessage(reason), true));
      if (action.startsWith('warning:')) useWorkspace.getState().notify(action.slice('warning:'.length), true);
    });
    return () => { unsubscribeTasks?.(); unsubscribeMenu?.(); };
  }, []);
  useEffect(() => { document.documentElement.dataset.theme = settings.theme; }, [settings.theme]);
  const hasDirty = sqliteComparedTransferDirty || stagedNetworkBusy || postgresMysqlTransferBusy || postgresTableTransferBusy || postgresStructureCompareBusy || dataSearchEditDirty || !!importNewTable || importNewTableEdits || databaseDropEdits || copyDataEdits || tableCreateEdits || copyStructureEdits || databaseCreateEdits || dropEdits || truncateEdits || counterEdits || renameEdits || encodingEdits || databaseEncodingEdits || checksEdits || commentEdits || columnEdits || indexEdits || sqliteObjectsEdits || sqliteMaintenanceEdits || sqliteRenameEdits || sqliteRebuildEdits || sqliteColumnEdits || sqliteIndexEdits || foreignKeyEdits || Object.values(state.dirtyTabs).some(Boolean) || settings.tabs.some(tab => !!tab.fileSourceBinding && state.queryFileDirty[tab.id] !== false);
  useEffect(() => { if (ready) void invoke('app.setDirty', { dirty: hasDirty }).catch(reason => useWorkspace.getState().notify(errorMessage(reason), true)); }, [hasDirty, ready]);
  useEffect(() => {
    if (!notice || notice.error) return;
    const timer = setTimeout(() => useWorkspace.setState({ notice: undefined }), 5500); return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    /** 仅在无活动对话框时处理工作区快捷键，避免覆盖表单内的正常操作。 */
    const listener = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || document.querySelector(appModalSelector)) return;
      if (event.isComposing || event.keyCode === 229) return;
      if (event.shiftKey && event.key.toLowerCase() === 'a') {
        if (event.altKey || event.defaultPrevented || event.repeat) return;
        event.preventDefault(); event.stopPropagation(); openTabSearch(); return;
      }
      if (event.shiftKey && event.key.toLowerCase() === 'l') { event.preventDefault(); const current = useWorkbench.getState(); void current.save({ ...current.snapshot.document, focusMode: !current.snapshot.document.focusMode }); }
      if (event.shiftKey && event.key.toLowerCase() === 'b') { event.preventDefault(); openWorkbenchManager(); }
      if (event.shiftKey && event.key.toLowerCase() === 'o') { event.preventDefault(); openObjectLink(); }
      if (event.key.toLowerCase() === 't') {
        if (event.shiftKey && (event.altKey || event.defaultPrevented || event.repeat)) return;
        event.preventDefault();
        if (!event.shiftKey) openNewQueryDialog();
        else { const snapshot = uiCommands.getSnapshot(); void uiCommands.execute({ id: 'reopen-query', revision: snapshot.revision }).catch(reason => useWorkspace.getState().notify(errorMessage(reason), true)); }
      }
      if(event.shiftKey&&event.key.toLowerCase()==='f'){event.preventDefault();if(document.querySelector(appModalSelector))return;const snapshot=uiCommands.getSnapshot();void uiCommands.execute({id:'structure-search',revision:snapshot.revision}).catch(reason=>useWorkspace.getState().notify(errorMessage(reason),true));}
      if (event.key.toLowerCase() === 'w' && useWorkspace.getState().settings.activeTabId) { event.preventDefault(); closeTab(useWorkspace.getState().settings.activeTabId!); }
    };
    window.addEventListener('keydown', listener); return () => window.removeEventListener('keydown', listener);
  }, []);
  /** 全局入口从全部来源开始，查询内入口冻结原标签的连接，模态内不重新选目标。 */
  function showHistoryPanel(section: 'history' | 'queries', fromQuery?: Pick<WorkspaceTab, 'id' | 'connectionId'>) {
    if (document.querySelector(appModalSelector)) return;
    const workspace = useWorkspace.getState(), tab = workspace.settings.tabs.find(item => item.id === workspace.settings.activeTabId);
    if (fromQuery && (tab?.kind !== 'query' || tab.id !== fromQuery.id || tab.connectionId !== fromQuery.connectionId)) return;
    workbenchNavigation.invalidate(); historyInsertionRef.current?.dispose();
    let target: HistoryInsertionTarget | null = null;
    try { if (tab?.kind === 'query') target = historyInsertionRegistry.capture(tab.id); }
    catch (reason) { workspace.notify(errorMessage(reason), true); }
    historyInsertionRef.current = target; setHistoryInsertion(target);
    setHistory({ section, connectionId: fromQuery?.connectionId });
  }
  /** 工具栏和欢迎页沿用全部来源。 */
  function openHistoryPanel() { showHistoryPanel('history'); }
  /** 关闭撤销同一原查询租约，再打开会明确捕获新的选区和模型版本。 */
  function closeHistoryPanel() { historyInsertionRef.current?.dispose(); historyInsertionRef.current = null; setHistoryInsertion(null); setHistory(null); workbenchNavigation.invalidate(); }
  /** 明确进入已保存查询搜索才捕获一次；返回结构搜索先撤销，迟到读取不能覆盖新一轮选区。 */
  function openSavedQuerySearch() {
    savedQueryInsertionRef.current?.dispose(); workbenchNavigation.invalidate();
    const workspace = useWorkspace.getState(), tab = workspace.settings.tabs.find(item => item.id === workspace.settings.activeTabId);
    let target: HistoryInsertionTarget | null = null;
    try { if (tab?.kind === 'query') target = historyInsertionRegistry.capture(tab.id); }
    catch (reason) { workspace.notify(errorMessage(reason), true); }
    savedQueryInsertionRef.current = target; setSavedQueryInsertion(target); setStructureSearch(false); setSavedQuerySearch(true);
  }
  /** 所有搜索退出路径都结束自己的原编辑权限，不影响历史面板或后开的搜索。 */
  function closeSavedQuerySearch() { savedQueryInsertionRef.current?.dispose(); savedQueryInsertionRef.current = null; setSavedQueryInsertion(null); setSavedQuerySearch(false); workbenchNavigation.invalidate(); }
  /** 查询表单在同步入口接管导航归属，迟到收藏/链接不能再切换连接、叠加定义或报告旧错误。 */
  function openNewQueryDialog() { workbenchNavigation.invalidate(); setNewQuery(true); }
  /** 关闭或取消表单结束当前意图；已有失效请求不能在表单消失后复活。 */
  function closeNewQueryDialog() { workbenchNavigation.invalidate(); setNewQuery(false); }
  /** 先撤销其它工作台导航，再把原 SQL 快照交给目标选择器。 */
  function openQueryTarget(draft: QueryTargetDraft) {
    if (useWorkspace.getState().settings.activeTabId !== draft.sourceTabId || document.querySelector(appDialogSelector)) return;
    workbenchNavigation.invalidate(); setQueryTarget(draft);
  }
  /** 用查询实际连接和数据库创建独立视图草稿，保留当前标签的会话与结果。 */
  function openQueryView(draft: QueryViewDraft) {
    const workspace = useWorkspace.getState();
    const tab = workspace.settings.tabs.find(item => item.id === workspace.settings.activeTabId);
    const profile = workspace.connections.find(item => item.id === draft.connectionId);
    if (tab?.kind !== 'query' || tab.id !== draft.tabId || tab.connectionId !== draft.connectionId ||
        profile?.dialect !== draft.dialect || (workspace.connectionVersions[draft.connectionId] ?? 0) !== draft.version ||
        workspace.activeJobs[draft.tabId] || document.querySelector(appModalSelector)) throw Error(queryViewDraftZh.stale);
    if (!draft.database) throw Error(queryViewDraftZh.database);
    const viewSeed = { sql: draft.sql, version: draft.version };
    if (draft.dialect === 'sqlite') {
      if (draft.database !== 'main' || profile.dialect !== 'sqlite' || profile.sqlite.readOnly) throw Error(queryViewDraftZh.stale);
      openSqliteObjects({ connectionId: draft.connectionId, database: 'main', kind: 'view' }, 'create', undefined, viewSeed);
      return;
    }
    workbenchNavigation.invalidate();
    if (draft.dialect === 'postgresql') {
      setTableCreateEdits(false);
      setSchema({ connectionId: draft.connectionId, database: draft.database, createView: 'ordinary', viewSeed });
    } else {
      setDdl({ connectionId: draft.connectionId, database: draft.database, viewSeed });
    }
  }
  const closeQueryTarget = useCallback(() => { workbenchNavigation.invalidate(); setQueryTarget(undefined); }, [workbenchNavigation]);
  /** 无连接时沿用先建连的行为；标签加号的两条路径都必须在任何异步读取前撤销旧导航。 */
  function openQueryTabEntry() { workbenchNavigation.invalidate(); if (connections.length) setNewQuery(true); else setConnectionDialog('new'); }
  /** 连接外观整理沿用模态导航屏障，不切换当前会话或清除结果。 */
  function openConnectionOrganization() { if (document.querySelector(appDialogSelector)) return; workbenchNavigation.invalidate(); setConnectionOrganization(true); }
  function closeConnectionOrganization() { workbenchNavigation.invalidate(); setConnectionOrganization(false); }
  /** 导入模态独占显式导航意图，旧收藏/链接的迟到结果不得创建标签或自动连接。 */
  function openConnectionsTransfer() { workbenchNavigation.invalidate(); setConnectionsTransfer(true); }
  /** 关闭也废弃模态前后的迟到回执，不能恢复旧导航。 */
  function closeConnectionsTransfer() { workbenchNavigation.invalidate(); setConnectionsTransfer(false); }
  /** 打开或关闭导航表单均撤销先前意图，避免旧侧栏读取在编辑链接时改变工作区。 */
  function openWorkbenchManager() { workbenchNavigation.invalidate(); setWorkbenchDialog(true); }
  function closeWorkbenchManager() { workbenchNavigation.invalidate(); setWorkbenchDialog(false); }
  function openObjectLink() { workbenchNavigation.invalidate(); setObjectLinkDialog(true); }
  function closeObjectLink() { workbenchNavigation.invalidate(); setObjectLinkDialog(false); }
  /** 命令栏偏好入口先撤销旧导航，模态期间不叠加第二份编辑草稿。 */
  function openEditorFontPreferences() { if (document.querySelector(appDialogSelector)) return; workbenchNavigation.invalidate(); setEditorFontPreferences(true); }
  function openExternalEditorPreferences() { if (document.querySelector(appDialogSelector)) return; workbenchNavigation.invalidate(); setExternalEditorPreferences(true); }
  function openSqlFormatPreferences() { if (document.querySelector(appDialogSelector)) return; workbenchNavigation.invalidate(); setSqlFormatPreferences(true); }
  /** 关闭仅结束本次设置弹窗，不回写任何工作区快照。 */
  function closeEditorFontPreferences() { workbenchNavigation.invalidate(); setEditorFontPreferences(false); }
  /** 离线计划入口无需连接，仍遵守当前模态和导航归属。 */
  function openExplainSnapshot() { if (document.querySelector(appDialogSelector)) return; workbenchNavigation.invalidate(); setExplainSnapshot(true); }
  /** 结束离线查看也撤销旧的工作区导航回执。 */
  function closeExplainSnapshot() { workbenchNavigation.invalidate(); setExplainSnapshot(false); }
  /** 全局结果文件仅离线查看，不为缺少连接的工作区伪造查询标签。 */
  function openResultSnapshot() { if (document.querySelector(appDialogSelector)) return; workbenchNavigation.invalidate(); setResultSnapshot(true); }
  /** 文件操作结束后由查看器释放模态，旧的异步工作区导航仍保持失效。 */
  function closeResultSnapshot() { workbenchNavigation.invalidate(); setResultSnapshot(false); }
  /** 空工作区也可查看空态；同步owner防止同轮连点创建两个查找窗口。 */
  function openTabSearch() {
    if (tabSearchRef.current || document.querySelector(appModalSelector)) return;
    const owner = { id: uid(), registry: new OpenTabSearchRegistry() };
    try { owner.registry.observe(useWorkspace.getState().settings.tabs); } catch { owner.registry.dispose(); }
    workbenchNavigation.invalidate(); tabSearchRef.current = owner; setTabSearch(owner);
  }
  /** 取消不改变活动标签、正文或会话，旧窗口不能关闭后来一次查找。 */
  function closeTabSearch(owner: NonNullable<typeof tabSearch>) {
    if (tabSearchRef.current !== owner) return;
    tabSearchRef.current = null; owner.registry.dispose(); setTabSearch(null); workbenchNavigation.invalidate();
  }
  /** 同一Registry在最终同步入口复核opaque token，只激活准确现有ID。 */
  function activateSearchedTab(owner: NonNullable<typeof tabSearch>, entry: OpenTabSearchEntry): boolean {
    if (tabSearchRef.current !== owner) return false;
    const current = useWorkspace.getState(), id = owner.registry.resolveActivation(entry, current.settings.tabs, current.connections);
    if (!id) return false;
    closeTabSearch(owner);
    if (current.settings.activeTabId !== id) current.updateSettings({ activeTabId: id });
    setTabScrollRevision(value => value + 1); return true;
  }
  /** 例程入口属于侧栏的明确对象；不复用或改写当前查询会话。 */
  function openRoutineInvocation(target: RoutineInvocationTarget) {
    if (document.querySelector(appModalSelector)) return;
    if (!useWorkspace.getState().connections.some(profile => profile.id === target.connectionId)) { useWorkspace.getState().notify(routineInvocationZh.stale, true); return; }
    workbenchNavigation.invalidate(); setRoutineInvocationTarget(target);
  }
  /** 只有同一原窗口的预览回执能关闭自身，不能清除后来打开的调用草稿。 */
  function closeRoutineInvocation(target: RoutineInvocationTarget) {
    if (routineInvocationTargetRef.current !== target) return;
    workbenchNavigation.invalidate(); setRoutineInvocationTarget(null);
  }
  /** fresh元数据已由查看器复核；这里只新建完整SQL草稿，执行与参数值仍由新查询负责。 */
  function finishRoutineInvocation(target: RoutineInvocationTarget, sql: string) {
    if (routineInvocationTargetRef.current !== target) return;
    const current = useWorkspace.getState();
    if (!current.connections.some(profile => profile.id === target.connectionId) || !sql.trim()) { current.notify(routineInvocationZh.stale, true); return; }
    workbenchNavigation.invalidate(); setRoutineInvocationTarget(null);
    current.openTab({ kind: 'query', connectionId: target.connectionId, database: target.database, databaseContext: { state: 'known', database: target.database }, title: routineInvocationZh.queryTitle(target.name), sql });
  }
  /** 活动任务不能直接关闭；尚未提交的修改与 SQL 需要用户明确确认。 */
  function closeTab(id: string, queue?: QueryCloseQueue): boolean | QueryCloseRequest {
    const current = useWorkspace.getState(); const tab = current.settings.tabs.find(item => item.id === id);
    if (!tab) return false;
    if (tab.queryPinned) { current.notify(queryCloseZh.pinnedClose, true); return false; }
    if (current.activeJobs[id]) { current.notify(zh.app.text001, true); return false; }
    if (current.dirtyTabs[id] && !window.confirm(zh.app.text002)) return false;
    if (tab?.kind === 'query' && (!!tab.fileSourceBinding || !!tab.sql?.trim()) && !current.dirtyTabs[id]) {
      if (document.querySelector(appDialogSelector)) return false;
      const request = closeRequests.begin(id, queue?.hooks(tab)); if (request) setQueryCloseRequest(request); return request ?? false;
    }
    if (queue) return queue.remove(tab, () => current.closeTab(id));
    current.closeTab(id); return true;
  }
  /** 侧关使用菜单原锚点，全关无需锚点；两者沿原关闭入口逐一等待。 */
  function closeWorkspaceTabs(anchor?: TabOrderRef, range: QueryCloseRange | 'all' = 'others') {
    if (otherQueryClose.current?.running || otherQueryClose.current?.pending || closeRequests.pending || document.querySelector(appDialogSelector)) return;
    const current = useWorkspace.getState(), keep = anchor ? current.resolveTabOrder(anchor) : current.settings.tabs.find(tab => tab.id === current.settings.activeTabId);
    if (range !== 'all' && keep?.kind !== 'query') return;
    const queue = new QueryCloseQueue({ read: () => useWorkspace.getState(), subscribe: changed => useWorkspace.subscribe(changed), close: (tab, owner) => closeTab(tab.id, owner), changed: setClosingOtherQueries });
    otherQueryClose.current?.dispose(); otherQueryClose.current = queue;
    if (range === 'all') queue.startAll();
    else if (keep) queue.start(keep, range);
  }
  /** 只有当前请求能完成关闭；保存解除自身busy之后仍重新核对作业与事务。 */
  function finishQueryClose(request: QueryCloseRequest, close: boolean, keep?: WorkspaceTab) {
    if (!closeRequests.finish(request)) return;
    setQueryCloseRequest(undefined);
    const current = useWorkspace.getState();
    const queue = otherQueryClose.current?.owns(request) ? otherQueryClose.current : undefined, tab = current.settings.tabs.find(tab => tab.id === request.tabId);
    if (!close || !tab) { queue?.finish(request, false); return; }
    if (tab.queryPinned || current.activeJobs[request.tabId] || current.dirtyTabs[request.tabId]) { current.notify(queryCloseZh.changed, true); queue?.finish(request, false); return; }
    const retained = keep === tab ? captureRetainedQuery(tab, current) : undefined;
    if (keep && !retained) { current.notify(queryCloseZh.keepUnavailable, true); queue?.finish(request, false); return; }
    const remove = () => current.closeTab(request.tabId);
    if (queue) {
      const removed = queue.remove(tab, remove);
      if (removed && retained) retainedQueries.remember(retained);
      queue.finish(request, removed);
      if (queue.awaitingCommit === request) setQueryCloseCommit({ queue, request });
    }
    else {
      remove();
      if (retained && !useWorkspace.getState().settings.tabs.some(item => item.id === tab.id)) retainedQueries.remember(retained);
    }
  }
  function queryCloseInProgress(): boolean {
    return !!(closeRequests.pending || otherQueryClose.current?.running || otherQueryClose.current?.pending);
  }
  /** 用新标签身份打开独立草稿，只在确认打开后消费准确条目。 */
  function restoreRetainedQuery(entry: RetainedQuery): boolean {
    const current = useWorkspace.getState();
    if (current.settings.tabs.length >= 100 || queryCloseInProgress() || !retainedQueries.contains(entry, current)) return false;
    const id = uid();
    workbenchNavigation.invalidate(); current.openTab({ ...entry.draft, id });
    if (!useWorkspace.getState().settings.tabs.some(tab => tab.id === id)) return false;
    retainedQueries.consume(entry);
    return true;
  }
  function reopenRetainedQuery(): void {
    if (retainedListRef.current || document.querySelector(appModalSelector)) return;
    const entry = retainedQueries.peek(useWorkspace.getState());
    if (entry) restoreRetainedQuery(entry);
  }
  function openRetainedList(): void {
    if (retainedListRef.current || queryCloseInProgress() || document.querySelector(appModalSelector)) return;
    if (!retainedQueries.peek(useWorkspace.getState())) return;
    const owner = uid();
    workbenchNavigation.invalidate(); retainedListRef.current = owner; setRetainedList(owner);
  }
  function closeRetainedList(owner: string): void {
    if (retainedListRef.current !== owner) return;
    retainedListRef.current = undefined; setRetainedList(undefined); workbenchNavigation.invalidate();
  }
  function restoreFromRetainedList(owner: string, entry: RetainedQuery): boolean {
    if (retainedListRef.current !== owner) return false;
    const dialogs = document.querySelectorAll(appModalSelector);
    if (dialogs.length !== 1 || dialogs[0].querySelector('[data-retained-query-list]')?.getAttribute('data-retained-query-list') !== owner) return false;
    if (!restoreRetainedQuery(entry)) return false;
    closeRetainedList(owner);
    return true;
  }
  /** 菜单锚点与当前标签入口共用同一工作台令牌，打开表单时不切换活动标签。 */
  function openQueryTabRename(anchor?: TabOrderRef): void {
    if (queryTabRenameRef.current || queryCloseInProgress() || document.querySelector(appModalSelector)) return;
    const workspace = useWorkspace.getState();
    const target = anchor ?? workspace.tabOrderSnapshot().find(item => item.id === workspace.settings.activeTabId);
    const tab = target && workspace.resolveTabOrder(target);
    if (!target || tab?.kind !== 'query' || workspace.activeJobs[tab.id]) return;
    const owner = { id: uid(), anchor: target, title: tab.title };
    workbenchNavigation.invalidate(); queryTabRenameRef.current = owner; setQueryTabRename(owner);
  }
  function closeQueryTabRename(owner: NonNullable<typeof queryTabRename>): void {
    if (queryTabRenameRef.current !== owner) return;
    queryTabRenameRef.current = undefined; setQueryTabRename(undefined); workbenchNavigation.invalidate();
  }
  /** 只写最新原标签的标题，保留正在使用的会话、正文、来源绑定和布局。 */
  function renameQueryTab(owner: NonNullable<typeof queryTabRename>, title: string): boolean {
    if (queryTabRenameRef.current !== owner || queryCloseInProgress()) return false;
    const dialogs = document.querySelectorAll(appModalSelector);
    if (dialogs.length !== 1 || dialogs[0].querySelector('[data-query-tab-rename]')?.getAttribute('data-query-tab-rename') !== owner.id) return false;
    const workspace = useWorkspace.getState(), tab = workspace.resolveTabOrder(owner.anchor);
    if (tab?.kind !== 'query' || tab.title !== owner.title || workspace.activeJobs[tab.id]) return false;
    workspace.updateTab(tab.id, { title });
    closeQueryTabRename(owner);
    return true;
  }
  /** 按菜单原锚点更新固定状态，保留原顺序，且不在关闭确认或活动作业期间替换标签。 */
  function toggleQueryTabPin(anchor?: TabOrderRef): void {
    if (queryCloseInProgress() || document.querySelector(appModalSelector)) return;
    const workspace = useWorkspace.getState();
    const target = anchor ?? workspace.tabOrderSnapshot().find(item => item.id === workspace.settings.activeTabId);
    const tab = target && workspace.resolveTabOrder(target);
    if (tab?.kind !== 'query' || workspace.activeJobs[tab.id]) return;
    workspace.updateTab(tab.id, { queryPinned: !tab.queryPinned });
  }
  /** 原请求已从本次渲染清空且portal已移除后交付提交回执；新的外部模态仍由全局门拒绝。 */
  function commitQueryClose(commit: { queue: QueryCloseQueue; request: QueryCloseRequest }, pending?: QueryCloseRequest) {
    if (pending || otherQueryClose.current !== commit.queue || commit.queue.awaitingCommit !== commit.request) return;
    setQueryCloseCommit(undefined);
    commit.queue.committed(commit.request, !document.querySelector(appDialogSelector));
  }
  useLayoutEffect(() => { if (queryCloseCommit) commitQueryClose(queryCloseCommit, queryCloseRequest); }, [queryCloseCommit, queryCloseRequest, settings.tabs]);
  useEffect(() => { if (queryCloseRequest && !settings.tabs.some(tab => tab.id === queryCloseRequest.tabId)) finishQueryClose(queryCloseRequest, false); }, [settings.tabs, queryCloseRequest]);
  /** 新字段入口先保护同目标所有表页，绝不自动放弃已有数据草稿。 */
  /** 重建入口保护同main全部表页，旧菜单不能覆盖当前模态或复活旧连接目标。 */
  function openSqliteTableRebuild(target: SqliteTableRebuildTarget) {
    if (document.querySelector(appModalSelector) || sqliteRebuildOwnerRef.current || sqliteObjectsOwnerRef.current || sqliteMaintenanceOwnerRef.current || sqliteRenameOwnerRef.current || sqliteColumnOwnerRef.current || sqliteIndexOwnerRef.current) return;
    try {
      const workspace = useWorkspace.getState(); assertSqliteTableRebuildTargetAvailable(target, workspace);
      const owner = { target: { ...target }, version: workspace.connectionVersions[target.connectionId] ?? 0 }; sqliteRebuildOwnerRef.current = owner;
      useWorkspace.setState({ notice: undefined }); setSqliteRebuildEdits(false); setSqliteRebuildOwner(owner);
    } catch (reason) { useWorkspace.getState().notify(errorMessage(reason), true); }
  }
  function openColumnPatches(target: TableColumnPatchTarget, focusName?: string, rename = false) {
    if (document.querySelector(appModalSelector) || sqliteObjectsOwnerRef.current || sqliteMaintenanceOwnerRef.current || sqliteRenameOwnerRef.current || sqliteRebuildOwnerRef.current || sqliteColumnOwnerRef.current || sqliteIndexOwnerRef.current) return;
    try {
      const workspace = useWorkspace.getState();
      if (workspace.connections.find(profile => profile.id === target.connectionId)?.dialect === 'sqlite') {
        if (target.database !== 'main') throw Error(sqliteColumnsZh.invalid);
        const selected = { ...target, database: 'main' as const }; assertSqliteColumnsTargetAvailable(selected, workspace);
        const owner = { target: selected, version: workspace.connectionVersions[target.connectionId] ?? 0, focusName, rename }; sqliteColumnOwnerRef.current = owner;
        useWorkspace.setState({ notice: undefined }); setSqliteColumnEdits(false); setSqliteColumnOwner(owner); return;
      }
      assertColumnTargetAvailable(target, workspace);
      // 入口保护已通过，清除上一轮已解决的提示，避免旧错误遮挡本次确认；失败保护仍保留错误提示。
      useWorkspace.setState({ notice: undefined });
      setColumnEdits(false); setColumnDialog({ target: structuredClone(target), focusName, rename, version: workspace.connectionVersions[target.connectionId] ?? 0 });
    }
    catch (reason) { useWorkspace.getState().notify(errorMessage(reason), true); }
  }
  /** 索引入口保护精确目标的全部表页，已有结构模态或数据草稿不会被覆盖。 */
  function openIndexPatches(target: TableColumnPatchTarget, focusName?: string) {
    if (document.querySelector(appModalSelector) || sqliteObjectsOwnerRef.current || sqliteMaintenanceOwnerRef.current || sqliteRenameOwnerRef.current || sqliteRebuildOwnerRef.current || sqliteColumnOwnerRef.current || sqliteIndexOwnerRef.current) return;
    try {
      const workspace = useWorkspace.getState();
      if (workspace.connections.find(profile => profile.id === target.connectionId)?.dialect === 'sqlite') {
        if (target.database !== 'main') throw Error(sqliteIndexesZh.invalid);
        const selected = { ...target, database: 'main' as const }; assertSqliteIndexesTargetAvailable(selected, workspace);
        const owner = { target: selected, version: workspace.connectionVersions[target.connectionId] ?? 0, focusName }; sqliteIndexOwnerRef.current = owner;
        useWorkspace.setState({ notice: undefined }); setSqliteIndexEdits(false); setSqliteIndexOwner(owner); return;
      }
      assertIndexTargetAvailable(target, workspace);
      useWorkspace.setState({ notice: undefined }); setIndexEdits(false); setIndexDialog({ target: structuredClone(target), focusName });
    } catch (reason) { useWorkspace.getState().notify(errorMessage(reason), true); }
  }
  /** 外键入口保护当前子表；执行前由弹窗提交全部已加载父目标再核对数据草稿。 */
  function openForeignKeyPatches(target: TableColumnPatchTarget, focusName?: string) {
    if (document.querySelector(appDialogSelector)) return;
    try { assertForeignKeyTargetsAvailable([target], useWorkspace.getState()); useWorkspace.setState({ notice: undefined }); setForeignKeyEdits(false); setForeignKeyDialog({ target: structuredClone(target), focusName }); }
    catch (reason) { useWorkspace.getState().notify(errorMessage(reason), true); }
  }
  /** 树元素只指定设计器和原名，实际编辑仍由设计器的新目录及权限决定。 */
  function openDesignElement(target: TableColumnPatchTarget, element: StructureElement) {
    if (document.querySelector(appModalSelector)) return;
    const workspace = useWorkspace.getState();
    const dialect = workspace.connections.find(profile => profile.id === target.connectionId)?.dialect;
    if (!dialect) return;
    workbenchNavigation.invalidate();
    if (dialect === 'postgresql') {
      if (element.rename) {
        try { assertColumnTargetAvailable(target, workspace); }
        catch (reason) { workspace.notify(errorMessage(reason), true); return; }
      }
      const section = element.group === 'foreignKeys' ? 'constraints' : element.group;
      setDdl({ connectionId: target.connectionId, database: target.database, object: { kind: 'table', name: target.table },
        structureSearchFocus: { section, name: element.name, rename: element.rename, ...(element.group === 'foreignKeys' && { constraintKind: 'f' as const }) } });
    } else if (element.group === 'columns') openColumnPatches(target, element.name, element.rename);
    else if (element.group === 'indexes') openIndexPatches(target, element.name);
    else if (dialect !== 'sqlite') openForeignKeyPatches(target, element.name);
  }
  /** 专用入口在任何读取之前保护全部同目标表页并撤销旧导航意图。 */
  function openTableCopyData(target: TableColumnPatchTarget) {
    if (document.querySelector(appDialogSelector)) return;
    try { const workspace = useWorkspace.getState(); assertTableCopyDataTargetAvailable(target, workspace); workbenchNavigation.invalidate(); setCopyDataVersion(workspace.connectionVersions[target.connectionId] ?? 0); setCopyDataEdits(false); setCopyDataTarget(structuredClone(target)); }
    catch (reason) { useWorkspace.getState().notify(errorMessage(reason), true); }
  }
  function openTableCopyStructure(target: TableColumnPatchTarget) {
    if (document.querySelector(appDialogSelector)) return;
    try { const workspace = useWorkspace.getState(); assertTableCopyStructureTargetAvailable(target, workspace); workbenchNavigation.invalidate(); setCopyStructureVersion(workspace.connectionVersions[target.connectionId] ?? 0); setCopyStructureEdits(false); setCopyStructureTarget(structuredClone(target)); }
    catch (reason) { useWorkspace.getState().notify(errorMessage(reason), true); }
  }
  /** 原表重命名入口保留独立任务。 */
  function openTableRename(target: TableColumnPatchTarget) {
    if (document.querySelector(appModalSelector) || sqliteObjectsOwnerRef.current || sqliteMaintenanceOwnerRef.current || sqliteRenameOwnerRef.current || sqliteRebuildOwnerRef.current || sqliteColumnOwnerRef.current || sqliteIndexOwnerRef.current) return;
    try {
      const workspace = useWorkspace.getState();
      if (workspace.connections.find(profile => profile.id === target.connectionId)?.dialect === 'sqlite') {
        const selected = { ...target, database: 'main' as const };
        if (target.database !== 'main') throw Error(sqliteTableRenameZh.invalid);
        assertSqliteTableRenameTargetAvailable(selected, workspace); workbenchNavigation.invalidate();
        const owner = { target: selected, version: workspace.connectionVersions[target.connectionId] ?? 0 }; sqliteRenameOwnerRef.current = owner;
        useWorkspace.setState({ notice: undefined }); setSqliteRenameEdits(false); setSqliteRenameOwner(owner); return;
      }
      assertTableRenameTargetAvailable(target, useWorkspace.getState()); workbenchNavigation.invalidate();
      setRenameVersion(useWorkspace.getState().connectionVersions[target.connectionId] ?? 0); setRenameEdits(false); setRenameTarget(structuredClone(target));
    } catch (reason) { useWorkspace.getState().notify(errorMessage(reason), true); }
  }
  /** 精确通知已有数据库节点重读对象目录，不能用字符串替换伪造服务器对象列表。 */
  function refreshRenameDatabase(target: TableColumnPatchTarget) { const key = JSON.stringify([target.connectionId, target.database]); setObjectRefreshVersions(current => ({ ...current, [key]: (current[key] ?? 0) + 1 })); }
  /** 成功与未知都刷新真实目录；只有完整核验后才用新ID重开标签和迁移收藏。 */
  async function finishTableRename(result: TableRenameApplyOutput, version: number) {
    const workspace = useWorkspace.getState(), before = result.target, after = result.newTarget;
    if ((workspace.connectionVersions[before.connectionId] ?? 0) !== version) { workspace.notify(tableRenameZh.targetChanged, true); return; }
    workbenchNavigation.invalidate(); refreshRenameDatabase(before); markStructureTarget(before, false); markStructureTarget(after, false);
    if (!result.definitionVerified || !result.after?.physicalIdentity) {
      // invalidate只能撤销在途请求；DDL可能已改变名称，后续点击的旧URI也必须停用。
      if (result.ddlSubmitted || result.ddlCompleted) { workbenchNavigation.retireTable(before); workbenchNavigation.retireTable(after); }
      workspace.notify(result.ddlCompleted ? tableRenameZh.verificationFailed : result.ddlSubmitted ? tableRenameZh.unknown : tableRenameZh.notSent, true); return;
    }
    const nameReusable = workbenchNavigation.completeTableRename(before, after, result.after.physicalIdentity);
    try {
      assertTableRenameTargetAvailable(before, workspace); assertTableRenameTargetAvailable(after, workspace);
      // 从不把现有组件改成另一目标，旧请求只能触及已关闭的旧标签ID。
      for (const tab of [...workspace.settings.tabs]) if (tableRenameTabMatches(tab, before) || tableRenameTabMatches(tab, after)) workspace.closeTab(tab.id);
      workspace.openTab({ kind: 'table', connectionId: after.connectionId, database: after.database, table: after.table, title: after.table });
    } catch (reason) { workspace.notify(errorMessage(reason), true); return; }
    // 先结束本次模态，再等待配置保存；迟到保存结果不能关闭后来打开的另一个表单。
    setRenameTarget(null); setRenameEdits(false);
    const currentWorkbench = useWorkbench.getState();
    if (!currentWorkbench.ready || currentWorkbench.busy) { workspace.notify(tableRenameZh.favoritesPending, true); return; }
    const plan = reconcileTableRenameFavorites(currentWorkbench.snapshot.document, before, after);
    if (plan.conflict || plan.changed && !await currentWorkbench.save(plan.document)) workspace.notify(tableRenameZh.favoritesPending, true);
    else workspace.notify(nameReusable ? tableRenameZh.referencesNotice : tableRenameZh.ambiguousLink, !nameReusable);
  }
  /** 计数编辑独立于列级AUTO_INCREMENT，入口同步保护同目标全部隐藏草稿和活动任务。 */
  function openTableAutoIncrement(target: TableColumnPatchTarget) {
    if (document.querySelector(appDialogSelector)) return;
    try {
      assertTableAutoIncrementTargetAvailable(target, useWorkspace.getState()); workbenchNavigation.invalidate();
      setCounterVersion(useWorkspace.getState().connectionVersions[target.connectionId] ?? 0); setCounterEdits(false); setCounterTarget(structuredClone(target));
    } catch (reason) { useWorkspace.getState().notify(errorMessage(reason), true); }
  }
  /** 对象用途与窗口同步占位；创建尚无名称时仍保护同库全部表页，不发送数据库请求。 */
  function openSqliteObjects(scope: SqliteObjectsScope, action: SqliteObjectsAction, sourceView?: string, viewSeed?: ViewQuerySeed) {
    if (document.querySelector(appModalSelector) || sqliteObjectsOwnerRef.current || sqliteMaintenanceOwnerRef.current || sqliteRenameOwnerRef.current || sqliteRebuildOwnerRef.current || sqliteColumnOwnerRef.current || sqliteIndexOwnerRef.current) return;
    const workspace = useWorkspace.getState();
    try {
      const selected = { ...scope }; assertSqliteObjectsScopeAvailable(selected, workspace);
      if (action !== 'create' && !selected.name) throw Error(sqliteObjectsZh.invalid);
      if (sourceView !== undefined) {
        if (action !== 'create' || selected.kind !== 'view' || selected.name !== undefined) throw Error(sqliteObjectsZh.invalid);
        assertSqliteObjectsTargetAvailable({ ...selected, name: sourceView }, workspace);
      }
      const owner = { scope: selected, version: workspace.connectionVersions[scope.connectionId] ?? 0, action, sourceView, viewSeed };
      sqliteObjectsOwnerRef.current = owner; sqliteObjectsTargetRef.current = action !== 'create' && selected.name ? { owner, target: { connectionId: selected.connectionId, database: 'main', kind: selected.kind, name: selected.name } } : null;
      workbenchNavigation.invalidate(); useWorkspace.setState({ notice: undefined }); setSqliteObjectsEdits(false); setSqliteObjectsOwner(owner);
    } catch (reason) { workspace.notify(errorMessage(reason), true); }
  }
  /** 清空／删除保护同库所有表页；触发器和外键影响不能以目标表名局限。 */
  function openSqliteTableMaintenance(target: TableColumnPatchTarget, action: SqliteTableMaintenanceAction): boolean {
    const workspace = useWorkspace.getState(); if (workspace.connections.find(profile => profile.id === target.connectionId)?.dialect !== 'sqlite') return false;
    if (document.querySelector(appModalSelector) || sqliteObjectsOwnerRef.current || sqliteMaintenanceOwnerRef.current || sqliteRenameOwnerRef.current || sqliteRebuildOwnerRef.current || sqliteColumnOwnerRef.current || sqliteIndexOwnerRef.current) return true;
    try {
      if (target.database !== 'main') throw Error(sqliteTableMaintenanceZh.invalid);
      const selected = { ...target, database: 'main' as const }; assertSqliteTableMaintenanceTargetAvailable(selected, workspace);
      const owner = { target: selected, version: workspace.connectionVersions[target.connectionId] ?? 0, action }; sqliteMaintenanceOwnerRef.current = owner;
      workbenchNavigation.invalidate(); useWorkspace.setState({ notice: undefined }); setSqliteMaintenanceEdits(false); setSqliteMaintenanceOwner(owner);
    } catch (reason) { workspace.notify(errorMessage(reason), true); }
    return true;
  }
  /** 删除入口固定连接修订；同目标隐藏草稿或活动操作不允许进入。 */
  function openTableDrop(target: TableColumnPatchTarget) {
    if (openSqliteTableMaintenance(target, 'drop')) return;
    if (document.querySelector(appDialogSelector)) return;
    try { assertTableDropTargetAvailable(target, useWorkspace.getState()); workbenchNavigation.invalidate(); setDropVersion(useWorkspace.getState().connectionVersions[target.connectionId] ?? 0); setDropEdits(false); setDropTarget(structuredClone(target)); }
    catch (reason) { useWorkspace.getState().notify(errorMessage(reason), true); }
  }
  /** 已发送的删除使旧URI和迟到导航退役；只有完整核验成功才关闭原表标签，不重新绑定同名新表。 */
  function finishTableDrop(target: TableColumnPatchTarget, version: number, verified: boolean) {
    const workspace = useWorkspace.getState();
    if ((workspace.connectionVersions[target.connectionId] ?? 0) !== version) { workspace.notify(tableDropZh.targetChanged, true); return; }
    workbenchNavigation.retireTable(target); refreshRenameDatabase(target); markStructureTarget(target, false);
    if (!verified) return;
    // 异步执行期间出现的新草稿不能被完成回调静默丢弃；旧页只标失效并保持现场。
    try { assertTableDropTargetAvailable(target, workspace); }
    catch (reason) { workspace.notify(errorMessage(reason), true); return; }
    for (const tab of [...workspace.settings.tabs]) if (tableDropTabMatches(tab, target)) workspace.closeTab(tab.id);
  }
  /** 清空须先通过全部同表页保护；版本固定于打开时，执行前再次检查草稿。 */
  function openTableTruncate(target: TableColumnPatchTarget) {
    if (openSqliteTableMaintenance(target, 'clear')) return;
    if (document.querySelector(appDialogSelector)) return;
    try { assertTableTruncateTargetAvailable(target, useWorkspace.getState()); workbenchNavigation.invalidate(); setTruncateVersion(useWorkspace.getState().connectionVersions[target.connectionId] ?? 0); setTruncateEdits(false); setTruncateTarget(structuredClone(target)); }
    catch (reason) { useWorkspace.getState().notify(errorMessage(reason), true); }
  }
  /** CHECK入口保护所有同目标表页；同轮连点不能叠加第二个结构窗口。 */
  function openTableChecks(target: TableCheckTarget) {
    if (tableChecksRef.current || document.querySelector(appModalSelector)) return;
    try {
      const workspace = useWorkspace.getState(); assertTableChecksTargetAvailable(target, workspace);
      const owner = { id: uid(), target: structuredClone(target), version: workspace.connectionVersions[target.connectionId] ?? 0 };
      workbenchNavigation.invalidate(); useWorkspace.setState({ notice: undefined }); tableChecksRef.current = owner; setChecksEdits(false); setTableChecksDialog(owner);
    } catch (reason) { useWorkspace.getState().notify(errorMessage(reason), true); }
  }
  /** 旧窗口的关闭/dirty回调不改变后来窗口；子组件先等原任务与能力释放。 */
  function closeTableChecks(owner: NonNullable<typeof tableChecksDialog>) {
    if (tableChecksRef.current !== owner) return;
    tableChecksRef.current = null; setTableChecksDialog(null); setChecksEdits(false); workbenchNavigation.invalidate();
  }
  /** 结构事实固定原目标；旧配置或旧窗口只能标过期，不能自动刷新后继目标。 */
  function finishTableChecks(owner: NonNullable<typeof tableChecksDialog>, verified: boolean) {
    const workspace = useWorkspace.getState(), current = tableChecksRef.current === owner && (workspace.connectionVersions[owner.target.connectionId] ?? 0) === owner.version;
    markStructureTarget(owner.target, verified && current);
    if (!verified || !current) workspace.notify(tableCheckMessages.refresh, true);
  }
  /** 注释入口保护全部同目标表页；不覆盖已有模态或未提交数据。 */
  function openTableComment(target: TableColumnPatchTarget) {
    if (document.querySelector(appDialogSelector)) return;
    try { assertTableCommentTargetAvailable(target, useWorkspace.getState()); useWorkspace.setState({ notice: undefined }); setCommentEdits(false); setCommentTarget(structuredClone(target)); }
    catch (reason) { useWorkspace.getState().notify(errorMessage(reason), true); }
  }
  /** 默认编码入口保护精确目标所有表页，不覆盖数据草稿或其他模态。 */
  function openTableDefaultEncoding(target: TableColumnPatchTarget) {
    if (document.querySelector(appDialogSelector)) return;
    try { assertTableDefaultEncodingTargetAvailable(target, useWorkspace.getState()); useWorkspace.setState({ notice: undefined }); setEncodingEdits(false); setEncodingTarget(structuredClone(target)); }
    catch (reason) { useWorkspace.getState().notify(errorMessage(reason), true); }
  }
  /** 删除库必须保护全库草稿及同连接查询任务，入口和发送前分别复核。 */
  function openDatabaseDrop(target: DatabaseDropTarget) {
    if (document.querySelector(appDialogSelector)) return;
    try {
      const workspace = useWorkspace.getState(); assertDatabaseDropTargetAvailable(target, workspace);
      workbenchNavigation.invalidate(); setDatabaseDropVersion(workspace.connectionVersions[target.connectionId] ?? 0);
      setDatabaseDropEdits(false); setDatabaseDropTarget(structuredClone(target));
    } catch (reason) { useWorkspace.getState().notify(errorMessage(reason), true); }
  }
  /** 已发送或结果未知均让旧链接退役；核验成功只关闭仍无草稿的表页，保留所有查询原文。 */
  function finishDatabaseDrop(target: DatabaseDropTarget, version: number, verified: boolean, originalTabs: readonly WorkspaceTab[]) {
    const workspace = useWorkspace.getState();
    if ((workspace.connectionVersions[target.connectionId] ?? 0) !== version) { workspace.notify(databaseDropZh.targetChanged, true); return; }
    workbenchNavigation.retireDatabase(target);
    setConnectionRefreshVersions(current => ({ ...current, [target.connectionId]: (current[target.connectionId] ?? 0) + 1 }));
    const tables = workspace.settings.tabs.filter(tab => tab.kind === 'table' && tab.connectionId === target.connectionId && tab.database === target.database);
    for (const tab of tables) markStructureTarget({ ...target, table: tab.table! }, false);
    if (workspace.selection?.connectionId === target.connectionId && workspace.selection.database === target.database) workspace.select({ connectionId: target.connectionId });
    if (!verified) return;
    try { assertDatabaseDropTargetAvailable(target, useWorkspace.getState()); }
    catch (reason) { workspace.notify(errorMessage(reason), true); return; }
    for (const tab of originalTabs) if ((tables.includes(tab) || tab.kind === 'objects' && tab.connectionId === target.connectionId && tab.database === target.database) && useWorkspace.getState().settings.tabs.includes(tab)) workspace.closeTab(tab.id);
    workspace.notify(databaseDropZh.preserved);
  }
  /** 数据库默认值与现有表页草稿独立；固定原连接修订并撤销旧导航回执。 */
  function openDatabaseDefaultEncoding(target: DatabaseDefaultEncodingTarget) {
    if (document.querySelector(appDialogSelector)) return;
    try { const workspace = useWorkspace.getState(); assertDatabaseDefaultEncodingTargetAvailable(target, workspace); workbenchNavigation.invalidate(); useWorkspace.setState({ notice: undefined }); setDatabaseEncodingVersion(workspace.connectionVersions[target.connectionId] ?? 0); setDatabaseEncodingEdits(false); setDatabaseEncodingTarget(structuredClone(target)); }
    catch (reason) { useWorkspace.getState().notify(errorMessage(reason), true); }
  }
  /** 只刷新固定库的对象目录，不重载已有表数据、不修改SQL或持久化草稿。 */
  function refreshDatabaseDefaultEncoding(target: DatabaseDefaultEncodingTarget, version: number) {
    const workspace = useWorkspace.getState(); if ((workspace.connectionVersions[target.connectionId] ?? 0) !== version) { workspace.notify(databaseDefaultEncodingZh.targetChanged, true); return; }
    const key = JSON.stringify([target.connectionId, target.database]); setObjectRefreshVersions(current => ({ ...current, [key]: (current[key] ?? 0) + 1 })); workbenchNavigation.invalidate();
  }
  /** 完成只通知精确目标表页，核验不明仅标过期，不重放DDL或影响其他表。 */
  /** 已确认CREATE只刷新固定连接/数据库，既不重绑旧页，也不让迟到回调关闭另一窗口。 */
  function finishTableCreate(result: TableCreateApplyOutput, version: number) {
    const workspace = useWorkspace.getState();
    if ((workspace.connectionVersions[result.target.connectionId] ?? 0) !== version) { workspace.notify(tableCreateZh.mismatch, true); return; }
    refreshRenameDatabase(result.target); markStructureTarget(result.target, false);
  }
  /** 改名前保护原库和目标名称的标签，保留查询正文及工作区草稿。 */
  function beforePostgresDatabaseManage(draft: PostgresDatabaseManageInput) {
    if (draft.action !== 'rename') return;
    if (useWorkspace.getState().settings.tabs.some(tab => tab.connectionId === draft.connectionId &&
      [draft.targetName, draft.name].includes(tab.database || 'postgres'))) throw Error(postgresDatabaseManageZh.renameTabs);
    workbenchNavigation.invalidate();
  }

  /** 真实回执刷新原连接。改名前的数据库链接在当前窗口退役。 */
  function finishPostgresDatabaseManage(draft: PostgresDatabaseManageInput, version: number, message: string, unknown: boolean) {
    const workspace = useWorkspace.getState();
    workspace.notify(message, unknown);
    if ((workspace.connectionVersions[draft.connectionId] ?? 0) !== version) return;
    setConnectionRefreshVersions(current => ({ ...current, [draft.connectionId]: (current[draft.connectionId] ?? 0) + 1 }));
    if (draft.action === 'rename') {
      workbenchNavigation.retireDatabase({ connectionId: draft.connectionId, database: draft.targetName });
      if (unknown) workbenchNavigation.retireDatabase({ connectionId: draft.connectionId, database: draft.name });
      if (workspace.selection?.connectionId === draft.connectionId && workspace.selection.database === draft.targetName)
        workspace.select({ connectionId: draft.connectionId, ...(!unknown ? { database: draft.name } : {}) });
    } else workbenchNavigation.invalidate();
  }
  /** Schema 改名和删除前保护源和目标下的表页，查询正文不参与路径变更。 */
  function beforePostgresSchemaManage(draft: PostgresSchemaPreviewInput) {
    if (draft.action !== 'rename' && draft.action !== 'drop') return;
    const schemas = draft.action === 'rename' ? [draft.schema, draft.name] : [draft.schema];
    if (useWorkspace.getState().settings.tabs.some(tab => tab.kind === 'table' && tab.connectionId === draft.connectionId &&
      (tab.database || 'postgres') === draft.database && tab.table && schemas.includes(postgresRelationName(tab.table).schema)))
      throw Error(postgresSchemaManageZh.renameTabs);
    workbenchNavigation.invalidate();
  }

  /** 确认或待核对的名称改动会撤销旧导航，目录刷新只影响原库。 */
  function finishPostgresSchemaManage(draft: PostgresSchemaPreviewInput, version: number, message: string, unknown: boolean) {
    const workspace = useWorkspace.getState();
    workspace.notify(message, unknown);
    if ((workspace.connectionVersions[draft.connectionId] ?? 0) !== version) return;
    refreshRenameDatabase({ connectionId: draft.connectionId, database: draft.database, table: '' });
    if (draft.action === 'rename' || draft.action === 'drop') {
      workbenchNavigation.retirePostgresSchema(draft);
      if (unknown && draft.action === 'rename') workbenchNavigation.retirePostgresSchema({ ...draft, schema: draft.name });
    }
  }
  /** 网络数据库新表发布后只刷新并打开原库的准确表名。 */
  function finishNetworkTableCreate(target: { connectionId: string; database: string }, table: string, version: number, message: string, openTable = true) {
    const workspace = useWorkspace.getState(), profile = workspace.connections.find(value => value.id === target.connectionId);
    if (!profile || profile.dialect === 'sqlite' || (workspace.connectionVersions[target.connectionId] ?? 0) !== version) {
      workspace.notify(message + '，原连接已变化，请在原数据库核对', true);
      return;
    }
    refreshRenameDatabase({ ...target, table });
    if (openTable) workspace.openTab({ ...target, kind: 'table', title: table, table });
    workspace.notify(message);
  }
  /** SQLite真实COMMIT只刷新原库一次并打开原表页，不改已有查询会话或事务。 */
  function finishSqliteTableCreate(result: SqliteTableCreateOutcome, version: number) {
    const workspace = useWorkspace.getState(), profile = workspace.connections.find(value => value.id === result.target.connectionId);
    if (profile?.dialect !== 'sqlite' || (workspace.connectionVersions[result.target.connectionId] ?? 0) !== version || result.target.database !== 'main') { workspace.notify(sqliteTableCreateZh.invalid, true); return; }
    if (result.outcome !== 'committed' || !result.fact.commitAcknowledged || result.fact.operationId !== result.operationId || JSON.stringify(result.fact.target) !== JSON.stringify(result.target)) return;
    refreshRenameDatabase(result.target);
    workspace.openTab({ kind: 'table', title: result.target.table, connectionId: result.target.connectionId, database: 'main', table: result.target.table });
  }
  /** 新表导入保持两阶段窗口，仅刷新原库目录，不切换活动查询或制造网络DDL回执。 */
  function finishSqliteImportNewTableCreate(result: SqliteTableCreateOutcome, version: number, writtenTables?: readonly string[]) {
    const workspace = useWorkspace.getState(), profile = workspace.connections.find(value => value.id === result.target.connectionId);
    if (profile?.dialect !== 'sqlite' || (workspace.connectionVersions[result.target.connectionId] ?? 0) !== version || result.target.database !== 'main') { workspace.notify(sqliteTableCreateZh.invalid, true); return; }
    if (result.outcome !== 'committed' || !result.fact.commitAcknowledged || result.fact.operationId !== result.operationId || JSON.stringify(result.fact.target) !== JSON.stringify(result.target)) return;
    refreshRenameDatabase(result.target);
    for (const table of writtenTables ?? []) markStructureTarget({ ...result.target, table }, true);
  }
  /** 仅刷新准确原SQLite表，结构未知保原草稿并禁旧快照，不改用户查询会话。 */
  function refreshSqliteIndexesTarget(target: SqliteIndexesTarget, version: number, automatic: boolean) {
    const workspace = useWorkspace.getState();
    if (workspace.connections.find(profile => profile.id === target.connectionId)?.dialect !== 'sqlite' || (workspace.connectionVersions[target.connectionId] ?? 0) !== version) { workspace.notify(sqliteIndexesZh.invalid, true); return; }
    refreshRenameDatabase(target); markStructureTarget(target, automatic);
  }
  /** 字段回执仅使准确原表及依赖目录刷新，未确认结果不触发原页自动读取。 */
  /** 类型重建影响同库依赖元数据；只有准确COMMIT才允许原页自动重读，草稿从不丢弃。 */
  function refreshSqliteRebuildTarget(target: SqliteTableRebuildTarget, version: number, automatic: boolean) {
    const workspace = useWorkspace.getState();
    if (workspace.connections.find(profile => profile.id === target.connectionId)?.dialect !== 'sqlite' || (workspace.connectionVersions[target.connectionId] ?? 0) !== version) { workspace.notify(sqliteTableRebuildZh.invalid, true); return; }
    refreshRenameDatabase(target); workbenchNavigation.invalidate();
    const targets = new Map<string, TableColumnPatchTarget>(); targets.set(target.table, target);
    for (const tab of workspace.settings.tabs) if (tab.kind === 'table' && tab.connectionId === target.connectionId && tab.database === 'main' && tab.table) targets.set(tab.table, { connectionId: target.connectionId, database: 'main', table: tab.table });
    for (const table of targets.values()) markStructureTarget(table, automatic);
  }
  function refreshSqliteColumnsTarget(target: SqliteColumnsTarget, version: number, automatic: boolean) {
    const workspace = useWorkspace.getState();
    if (workspace.connections.find(profile => profile.id === target.connectionId)?.dialect !== 'sqlite' || (workspace.connectionVersions[target.connectionId] ?? 0) !== version) { workspace.notify(sqliteColumnsZh.invalid, true); return; }
    refreshRenameDatabase(target); markStructureTarget(target, automatic);
  }
  /** 表名变化使同库依赖目录失效；未知结果只停止自动读取，不丢失任何数据草稿。 */
  function invalidateSqliteRename(target: SqliteTableRenameTarget, version: number, newName: string, retire = true): boolean {
    const workspace = useWorkspace.getState();
    if (workspace.connections.find(profile => profile.id === target.connectionId)?.dialect !== 'sqlite' || (workspace.connectionVersions[target.connectionId] ?? 0) !== version) { workspace.notify(sqliteTableRenameZh.invalid, true); return false; }
    refreshRenameDatabase(target); workbenchNavigation.invalidate(); if (retire) workbenchNavigation.retireTable(target);
    const targets = new Map<string, TableColumnPatchTarget>();
    for (const tab of workspace.settings.tabs) if (tab.kind === 'table' && tab.connectionId === target.connectionId && tab.database === 'main' && tab.table) targets.set(tab.table, { connectionId: target.connectionId, database: 'main', table: tab.table });
    targets.set(target.table, target); targets.set(newName, { ...target, table: newName });
    for (const table of targets.values()) markStructureTarget(table, false);
    return true;
  }
  /** 只有准确COMMIT与后置定义确认才用新ID重开；用户SQL和后来出现的草稿从不被改写。 */
  async function finishSqliteTableRename(result: SqliteTableRenameOutcome, version: number) {
    const verified = result.outcome === 'committed' && result.fact.commitAcknowledged && result.definitionVerified === true && result.fact.operationId === result.operationId && JSON.stringify(result.fact.target) === JSON.stringify(result.target);
    if (!invalidateSqliteRename(result.target, version, result.newName, !verified)) return;
    const workspace = useWorkspace.getState();
    if (result.outcome !== 'committed' || !result.fact.commitAcknowledged || !result.definitionVerified || result.fact.operationId !== result.operationId || JSON.stringify(result.fact.target) !== JSON.stringify(result.target)) { workbenchNavigation.retireTable({ ...result.target, table: result.newName }); return; }
    const nameReusable = workbenchNavigation.completeTableRename(result.target, { ...result.target, table: result.newName }, result.navigationIdentity);
    try { assertSqliteTableRenameTargetAvailable(result.target, workspace, result.newName); }
    catch (reason) { workspace.notify(errorMessage(reason), true); return; }
    for (const tab of [...workspace.settings.tabs]) if (sqliteTableRenameTabMatches(tab, result.target) || sqliteTableRenameTabMatches(tab, { ...result.target, table: result.newName })) workspace.closeTab(tab.id);
    workspace.openTab({ kind: 'table', connectionId: result.target.connectionId, database: 'main', table: result.newName, title: result.newName });
    const favorites = useWorkbench.getState();
    if (!favorites.ready || favorites.busy) { workspace.notify(tableRenameZh.favoritesPending, true); return; }
    const plan = reconcileTableRenameFavorites(favorites.snapshot.document, result.target, { ...result.target, table: result.newName });
    if (plan.conflict || plan.changed && !await favorites.save(plan.document)) workspace.notify(tableRenameZh.favoritesPending, true);
    else workspace.notify(nameReusable ? tableRenameZh.referencesNotice : tableRenameZh.ambiguousLink, !nameReusable);
  }
  /** 维护后所有同库缓存失效；只有明确成功的清空原表允许自动读新快照。 */
  function invalidateSqliteTableMaintenance(target: SqliteTableMaintenanceTarget, version: number, action: SqliteTableMaintenanceAction, automatic = false): boolean {
    const workspace = useWorkspace.getState();
    if (workspace.connections.find(profile => profile.id === target.connectionId)?.dialect !== 'sqlite' || (workspace.connectionVersions[target.connectionId] ?? 0) !== version) { workspace.notify(sqliteTableMaintenanceZh.invalid, true); return false; }
    refreshRenameDatabase(target); workbenchNavigation.invalidate(); if (action === 'drop') workbenchNavigation.retireTable(target);
    const targets = new Map<string, TableColumnPatchTarget>(); targets.set(target.table, target);
    for (const tab of workspace.settings.tabs) if (tab.kind === 'table' && tab.connectionId === target.connectionId && tab.database === 'main' && tab.table) targets.set(tab.table, { connectionId: target.connectionId, database: 'main', table: tab.table });
    const fold = (value: string) => value.replace(/[A-Z]/g, character => character.toLowerCase());
    for (const table of targets.values()) markStructureTarget(table, action === 'clear' && automatic && fold(table.table) === fold(target.table));
    return true;
  }
  /** COMMIT和后置条件均已确认后才能刷新／关闭；后来出现的草稿仍由同库保护门保留。 */
  function finishSqliteTableMaintenance(result: SqliteTableMaintenanceOutcome, version: number) {
    const workspace = useWorkspace.getState(), verified = result.outcome === 'committed' && result.fact.commitAcknowledged && result.definitionVerified === true && result.fact.operationId === result.operationId && result.fact.action === result.action && JSON.stringify(result.fact.target) === JSON.stringify(result.target);
    if (!verified) { invalidateSqliteTableMaintenance(result.target, version, result.action); return; }
    if (workspace.connections.find(profile => profile.id === result.target.connectionId)?.dialect !== 'sqlite' || (workspace.connectionVersions[result.target.connectionId] ?? 0) !== version) { workspace.notify(sqliteTableMaintenanceZh.invalid, true); return; }
    try { assertSqliteTableMaintenanceTargetAvailable(result.target, workspace); }
    catch (reason) { invalidateSqliteTableMaintenance(result.target, version, result.action); workspace.notify(errorMessage(reason), true); return; }
    if (!invalidateSqliteTableMaintenance(result.target, version, result.action, true)) return;
    if (result.action === 'drop') for (const tab of [...workspace.settings.tabs]) if (sqliteTableMaintenanceTabMatches(tab, result.target)) workspace.closeTab(tab.id);
  }
  /** 对象DDL使同库数据快照失效；未知结果绝不自动读或重放，旧名称链接继续退役。 */
  function invalidateSqliteObjects(target: SqliteObjectsTarget, version: number, action: SqliteObjectsAction, automatic = false,
    triggers?: readonly SqliteTriggerBatchItem[], views?: readonly string[], replacedViews?: readonly string[]): boolean {
    const workspace = useWorkspace.getState();
    if (workspace.connections.find(profile => profile.id === target.connectionId)?.dialect !== 'sqlite' || (workspace.connectionVersions[target.connectionId] ?? 0) !== version) { workspace.notify(sqliteObjectsZh.invalid, true); return false; }
    refreshRenameDatabase({ connectionId: target.connectionId, database: 'main', table: target.name }); workbenchNavigation.invalidate();
    for (const item of triggers ?? (views ?? [target.name]).map(name => ({ name, action }))) {
      if (item.action === 'drop' || !automatic) workbenchNavigation.retireObject({ ...target, name: item.name });
    }
    const fold = (name: string) => name.replace(/[A-Z]/g, character => character.toLowerCase());
    const refreshViews = new Set((replacedViews ?? (action === 'replace' && target.kind === 'view' ? [target.name] : [])).map(fold));
    for (const tab of workspace.settings.tabs) if (tab.kind === 'table' && tab.connectionId === target.connectionId && tab.database === 'main' && tab.table)
      markStructureTarget({ connectionId: target.connectionId, database: 'main', table: tab.table }, automatic && refreshViews.has(fold(tab.table)));
    return true;
  }
  /** 只有准确COMMIT、后置验证及同库草稿保护均通过，才刷新或关闭准确视图；查询正文保持原样。 */
  function finishSqliteObjects(result: SqliteObjectsOutcome, version: number) {
    const workspace = useWorkspace.getState(), verified = result.outcome === 'committed' && result.fact.commitAcknowledged && result.definitionVerified === true && result.fact.operationId === result.operationId && result.fact.action === result.action && JSON.stringify(result.fact.target) === JSON.stringify(result.target);
    if (!verified) { invalidateSqliteObjects(result.target, version, result.action, false, result.fact.triggers, result.fact.views); return; }
    if (workspace.connections.find(profile => profile.id === result.target.connectionId)?.dialect !== 'sqlite' || (workspace.connectionVersions[result.target.connectionId] ?? 0) !== version) { workspace.notify(sqliteObjectsZh.invalid, true); return; }
    try { assertSqliteObjectsTargetAvailable(result.target, workspace); }
    catch (reason) { invalidateSqliteObjects(result.target, version, result.action, false, result.fact.triggers, result.fact.views); workspace.notify(errorMessage(reason), true); return; }
    if (!invalidateSqliteObjects(result.target, version, result.action, true, result.fact.triggers, result.fact.views, result.fact.viewReplacements?.map(item => item.name))) return;
    if (result.action === 'drop') for (const tab of [...workspace.settings.tabs]) if (sqliteObjectsTabMatches(tab, result.target)) workspace.closeTab(tab.id);
  }
  /** 只刷新同一个 PostgreSQL 关系的干净表页，正在编辑的原草稿保持。 */
  function finishPostgresColumnEdit(target: TableColumnPatchTarget, message: string, unknown: boolean, version: number) {
    const workspace = useWorkspace.getState();
    workspace.notify(message, unknown);
    if ((workspace.connectionVersions[target.connectionId] ?? 0) !== version) return;
    const original = postgresRelationName(target.table);
    for (const tab of workspace.settings.tabs) {
      if (tab.kind !== 'table' || !tab.table || tab.connectionId !== target.connectionId ||
          (tab.database || 'postgres') !== target.database || workspace.dirtyTabs[tab.id] || workspace.activeJobs[tab.id]) continue;
      const relation = postgresRelationName(tab.table);
      if (relation.schema === original.schema && relation.name === original.name)
        markStructureTarget({ ...target, table: tab.table }, true);
    }
  }
  function postgresManagedTabs(workspace: ReturnType<typeof useWorkspace.getState>, target: TableColumnPatchTarget) {
    const original = postgresRelationName(target.table);
    return workspace.settings.tabs.filter(tab => {
      if (tab.kind !== 'table' || !tab.table || tab.connectionId !== target.connectionId || (tab.database || 'postgres') !== target.database) return false;
      const relation = postgresRelationName(tab.table);
      return relation.schema === original.schema && relation.name === original.name;
    });
  }
  /** 分区拓扑变更刷新目录及父子表页，保留原标签、收藏及新出现的草稿。 */
  function finishPostgresPartitionManage(target: TableColumnPatchTarget, child: string, message: string, unknown: boolean, version: number) {
    const workspace = useWorkspace.getState();
    workspace.notify(message, unknown);
    if ((workspace.connectionVersions[target.connectionId] ?? 0) !== version) return;
    refreshRenameDatabase(target);
    for (const table of [target.table, child]) {
      for (const tab of postgresManagedTabs(workspace, { ...target, table })) {
        if (!postgresManageTabBusy(workspace, tab.id)) markStructureTarget({ ...target, table: tab.table! }, !unknown);
      }
    }
  }
  function postgresManageTabBusy(workspace: ReturnType<typeof useWorkspace.getState>, id: string) {
    return workspace.dirtyTabs[id] || workspace.activeJobs[id] || workspace.tableLayoutDrafts[id];
  }
  /** 提交前保护原名和拟用名称下的隐藏草稿，并作废仍在解析的旧导航。 */
  function beforePostgresTableManage(target: TableColumnPatchTarget, destination?: string, truncateTables?: readonly string[]) {
    const workspace = useWorkspace.getState();
    const tables = truncateTables ?? (destination ? [target.table, destination] : [target.table]);
    const tabs = tables.flatMap(table => postgresManagedTabs(workspace, { ...target, table }));
    if (tabs.some(tab => postgresManageTabBusy(workspace, tab.id))) throw Error(postgresColumnEditZh.dirty);
    workbenchNavigation.invalidate();
  }
  /** 确认后才关闭准确的旧标签。未知终态保留工作区草稿和查询正文。 */
  function finishPostgresRelationManage(target: TableColumnPatchTarget, message: string, unknown: boolean, version: number,
    kind: 'table' | 'view', destination?: string, identity?: string, truncateTables?: readonly string[]) {
    const workspace = useWorkspace.getState();
    workspace.notify(message, unknown);
    if ((workspace.connectionVersions[target.connectionId] ?? 0) !== version ||
        workspace.connections.find(profile => profile.id === target.connectionId)?.dialect !== 'postgresql') return;
    if (truncateTables) {
      // 清空仅影响数据。保留关系标签和收藏，未知回执要求手动刷新。
      const tabs = truncateTables.flatMap(table => postgresManagedTabs(workspace, { ...target, table }));
      for (const tab of tabs) if (!postgresManageTabBusy(workspace, tab.id))
        markStructureTarget({ ...target, table: tab.table! }, !unknown);
      return;
    }
    const original = postgresRelationName(target.table);
    const name = postgresIdentifier(original.schema) + '.' + postgresIdentifier(original.name);
    const before = { ...target, table: name };
    const after = destination && destination !== name ? { ...target, table: destination } : undefined;
    refreshRenameDatabase(target);
    if (kind === 'view') workbenchNavigation.retireObject({ ...target, kind: 'view', name }, true);
    else if (!unknown && after && identity) {
      const reusable = workbenchNavigation.completeTableRename(before, after, identity);
      if (reusable) {
        const favorites = useWorkbench.getState();
        if (!favorites.ready || favorites.busy) workspace.notify(tableRenameZh.favoritesPending, true);
        else {
          const plan = reconcileTableRenameFavorites(favorites.snapshot.document, before, after);
          if (plan.conflict) workspace.notify(tableRenameZh.favoritesPending, true);
          else if (plan.changed) void favorites.save(plan.document).then(saved => {
            if (!saved) workspace.notify(tableRenameZh.favoritesPending, true);
          }).catch(() => workspace.notify(tableRenameZh.favoritesPending, true));
        }
      } else workspace.notify(tableRenameZh.ambiguousLink, true);
    } else {
      workbenchNavigation.retireTable(before);
      if (after) workbenchNavigation.retireTable(after);
    }
    const sourceTabs = postgresManagedTabs(workspace, before);
    const destinationTabs = kind === 'table' && after ? postgresManagedTabs(workspace, after) : [];
    if (unknown || !destination) {
      for (const tab of [...sourceTabs, ...destinationTabs]) if (!postgresManageTabBusy(workspace, tab.id))
        markStructureTarget({ ...target, table: tab.table! }, false);
      return;
    }
    let retained = false;
    for (const tab of [...sourceTabs, ...destinationTabs]) {
      if (postgresManageTabBusy(workspace, tab.id)) retained = true;
      else workspace.closeTab(tab.id);
    }
    if (after && !destinationTabs.some(tab => postgresManageTabBusy(workspace, tab.id))) {
      if (kind === 'view') finishPostgresColumnEdit(after, message, false, version);
      workspace.openTab({ kind: 'table', ...after, title: after.table });
    }
    if (retained) workspace.notify(message + '。' + postgresViewManageZh.retainedTab, true);
  }
  function markStructureTarget(target: TableColumnPatchTarget, automatic: boolean) {
    const key = columnTargetKey(target); setStructureRefresh(current => ({ ...current, [key]: { version: (current[key]?.version ?? 0) + 1, automatic } }));
  }
  /** 已确认的提交只消费原批次，复用目标表的刷新门槛以保留正在编辑的草稿。 */
  function closeStagedNetworkTransfer(owner: StagedNetworkTransfer): void {
    if (stagedNetworkRef.current !== owner) return;
    owner.intent.invalidate();
    stagedNetworkRef.current = undefined;
    setStagedNetwork(undefined);
    if (owner.committed) {
      consumeIncomingQuery(owner.snapshot);
      markStructureTarget(owner.committed, true);
    }
  }
  /** 直接选表持有本次已冻结的行，沿用原目标流程，独立于工作区已有暂存。 */
  function chooseCollectedTransfer(snapshot: PostgresRecordTransfer): void {
    const workspace = useWorkspace.getState(), { source } = snapshot;
    const tab = workspace.settings.tabs.find(item => item.id === workspace.settings.activeTabId);
    const profile = workspace.connections.find(item => item.id === source.connectionId);
    if (!profile || !tab || !tab.database || !tab.table || !samePostgresTransferTable(source, { ...tab, database: tab.database, table: tab.table, label: '' }) ||
        document.querySelector(appModalSelector)) throw Error(postgresRecordTransferZh.targetPicker.stale);
    if (!stagedDraftProfiles(workspace.connections, snapshot).length) throw Error(postgresRecordTransferZh.targetPicker.noTargets);
    const version = workspace.connectionVersions[profile.id] ?? 0;
    setStagedDraftChoice({ snapshot, direct: true, current: () => {
      const state = useWorkspace.getState();
      return state.connections.find(item => item.id === profile.id) === profile && (state.connectionVersions[profile.id] ?? 0) === version;
    } });
  }
  /** 目录只定位目标。映射请求绑定实际打开的标签、连接修订和原暂存批次。 */
  async function openStagedDraftTarget(source: RecordTransferInput,
    target: { connectionId: string; database: string; table: string }, dialogCurrent: () => boolean): Promise<boolean> {
    const { snapshot } = source;
    const workspace = useWorkspace.getState(), activity = workspace.settings.activeTabId;
    const profile = stagedDraftProfiles(workspace.connections, snapshot).find(item => item.id === target.connectionId);
    if (!profile || samePostgresTransferTable(snapshot.source, { ...target, label: profile.name })) return false;
    const version = workspace.connectionVersions[target.connectionId] ?? 0;
    const connectionCurrent = () => {
      const now = useWorkspace.getState();
      return now.connections.find(item => item.id === target.connectionId) === profile &&
        (now.connectionVersions[target.connectionId] ?? 0) === version && source.current();
    };
    if (profile.dialect === 'mysql' || profile.dialect === 'mariadb') {
      const from = networkTransferSource(snapshot);
      if (!from || stagedNetworkRef.current || !dialogCurrent() || !connectionCurrent()) return false;
      const { data, textOnly } = networkTransferData(snapshot);
      // 把目录里明确选择的表锁定到追加窗口，来源或连接配置改变时撤销原授权。
      const owner: StagedNetworkTransfer = {
        snapshot,
        current: connectionCurrent,
        fixed: { target, connectionName: profile.name, sourceLabel: networkTransferSourceLabel(from), textOnly, workspaceTransfer: true },
        intent: new ResultInsertSourceIntent(data, true, uid(), () => stagedNetworkRef.current === owner && connectionCurrent()),
      };
      stagedNetworkRef.current = owner;
      setStagedNetwork(owner);
      setStagedDraftChoice(undefined);
      return true;
    }
    const opened = await openWorkbenchTarget({ kind: 'table', connectionId: target.connectionId, database: target.database, name: target.table },
      { isCurrent: () => dialogCurrent() && connectionCurrent() && useWorkspace.getState().settings.activeTabId === activity });
    if (!opened || !dialogCurrent() || !connectionCurrent()) return false;
    const now = useWorkspace.getState(), tab = now.settings.tabs.find(item => item.id === now.settings.activeTabId);
    if (!tab || tab.kind !== 'table' || tab.connectionId !== target.connectionId || tab.database !== target.database || tab.table !== target.table)
      return false;
    const owner: StagedDraftTransferOwner = {
      tab, source: { snapshot, current: connectionCurrent },
      current() {
        const state = useWorkspace.getState();
        return pendingDraftRef.current === owner && state.settings.activeTabId === tab.id &&
          state.settings.tabs.find(item => item.id === tab.id) === tab && connectionCurrent();
      },
      finish(error) {
        if (!owner.current() || document.querySelector(appModalSelector)) return false;
        pendingDraftRef.current = undefined;
        setPendingDraft(undefined);
        if (error) useWorkspace.getState().notify(error, true);
        return true;
      },
    };
    pendingDraftRef.current = owner;
    setPendingDraft(owner);
    setStagedDraftChoice(undefined);
    return true;
  }
  /** 新建表单持有准确暂存批次，替换批次后旧预览不能再写入。 */
  function openStagedTable(source: RecordTransferInput, target: { connectionId: string; database: string }, dialect: ConnectionProfile['dialect']): void {
    const { snapshot } = source;
    const workspace = useWorkspace.getState(), from = networkTransferSource(snapshot);
    const profile = stagedDraftProfiles(workspace.connections, snapshot).find(item => item.id === target.connectionId && item.dialect === dialect);
    if (!from || !profile || !target.database || !source.current()) throw Error(postgresRecordTransferZh.targetPicker.stale);
    const staged = { ...source, label: networkTransferSourceLabel(from) };
    if (dialect === 'sqlite') setSchema({ ...target, database: 'main', stagedSqlite: { ...prepareSqliteStagedTable(snapshot), ...staged } });
    else if (dialect === 'postgresql') setSchema({ ...target, stagedPostgres: { ...preparePostgresStagedTable(snapshot), ...staged } });
    else {
      const version = workspace.connectionVersions[target.connectionId] ?? 0;
      const current = () => {
        const now = useWorkspace.getState();
        return staged.current() && now.connections.find(item => item.id === target.connectionId) === profile &&
          (now.connectionVersions[target.connectionId] ?? 0) === version;
      };
      setSchema({ ...target, stagedMysql: { ...target, ...prepareMysqlStagedTable(snapshot), ...staged, version, dialect, current } });
    }
    setStagedDraftChoice(undefined);
  }
  /** 指针拖动即时调整宽度，持久化由工作空间存储层合并处理。 */
  function resizeSidebar(event: React.PointerEvent) {
    const startX = event.clientX; const width = settings.sidebarWidth; event.currentTarget.setPointerCapture(event.pointerId);
    /** 将拖动位置限制在可用侧边栏宽度范围内。 */
    const move = (next: PointerEvent) => useWorkspace.getState().updateSettings({ sidebarWidth: Math.max(180, Math.min(600, width + next.clientX - startX)) });
    /** 拖动结束立即移除窗口级监听，避免后续指针移动误改布局。 */
    const stop = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', stop); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', stop);
  }
  const runningCount = state.tasks.filter(task => task.status === 'running').length;
  const activeTab = settings.tabs.find(tab => tab.id === settings.activeTabId) ?? settings.tabs[0];
  const sqliteObjects = connections.find(profile => profile.id === state.selection?.connectionId)?.dialect === 'sqlite';
  const networkConnections = connections.filter((profile): profile is NetworkConnectionProfile => profile.dialect === 'mysql' || profile.dialect === 'mariadb');
  const monitorConnections = connections.filter(profile => profile.dialect !== 'sqlite' && !profile.pendingFiles?.length);
  const roleConnections = monitorConnections.filter(profile => profile.dialect === 'postgresql');
  /** 类别入口只使用树中的明确库；没有库时由用户选择，不借当前查询补库。 */
  function openObjectBrowser(category: ObjectCategory, chosen?: { connectionId: string; database: string }) {
    if (!chosen && document.querySelector(appModalSelector)) return;
    const current = useWorkspace.getState(), target = chosen ?? current.selection;
    workbenchNavigation.invalidate();
    if (!target?.database || !current.connections.some(item => item.id === target.connectionId)) { setObjectPicker(category); return; }
    if (current.connections.find(profile => profile.id === target.connectionId)?.dialect === 'sqlite' && (category === 'routine' || category === 'event')) { current.notify(sqliteZh.unsupported, true); return; }
    if (category === 'sequence' && current.connections.find(profile => profile.id === target.connectionId)?.dialect !== 'postgresql') {
      current.notify('序列目录需要 PostgreSQL 连接', true);
      return;
    }
    if (chosen) current.select({ connectionId: target.connectionId, database: target.database });
    setObjectPicker(null);
    current.openTab({ kind: 'objects', title: `${target.database} · ${navigationZh.objects}`, connectionId: target.connectionId, database: target.database, objectCategory: category });
  }
  /** 对象列表沿原表浏览和定义编辑入口导航；目录项右键不调用此函数。 */
  function openBrowserObject(tab: WorkspaceTab, object: DatabaseObject) {
    workbenchNavigation.invalidate();
    if (openSqliteObject(tab.connectionId, tab.database!, object)) return;
    if (object.kind === 'table' || object.kind === 'view') state.openTab({ kind: 'table', title: object.name, connectionId: tab.connectionId, database: tab.database, table: object.name });
    else setDdl({ connectionId: tab.connectionId, database: tab.database, object });
  }
  /** 图上的表沿用当前方言的结构入口，目标取自原浏览标签。 */
  function designBrowserTable(tab: WorkspaceTab, table: string) {
    const { connectionId, database } = tab;
    const profile = useWorkspace.getState().connections.find(item => item.id === connectionId);
    if (!profile || !database) return;
    workbenchNavigation.invalidate();
    const target = { connectionId, database, table };
    if (profile.dialect === 'sqlite') openColumnPatches(target);
    else if (profile.dialect === 'postgresql') setDdl({ connectionId, database, object: { kind: 'table', name: table } });
    else setSchema(target);
  }
  /** 传给共享动作生成器的回调全部绑定原目录库，不从当前左侧选择反查。 */
  function browserActions(tab: WorkspaceTab, object: DatabaseObject, refresh: () => void) {
    const connectionId = tab.connectionId, database = tab.database!;
    const target = (table: string) => ({ connectionId, database, table });
    return sidebarObjectActions({ onSqliteTableRebuild: openSqliteTableRebuild, connectionId, database, object, onOpen: () => openBrowserObject(tab, object),
      onDesign: table => setSchema({ connectionId, database, table }), onDdl: item => setDdl({ connectionId, database, object: item }),
      onColumnPatches: table => openColumnPatches(target(table)), onIndexPatches: table => openIndexPatches(target(table)),
      onForeignKeyPatches: table => openForeignKeyPatches(target(table)), onTableCopyData: table => openTableCopyData(target(table)),
      onSqliteObjects: (kind, action, name, sourceView) => { openSqliteObjects({ connectionId, database: database as 'main', kind, name }, action, sourceView); },
      onTableMaintenance: (table, action) => { openSqliteTableMaintenance(target(table), action); },
      onTableCopyStructure: table => openTableCopyStructure(target(table)), onTableRename: table => openTableRename(target(table)),
      onTableAutoIncrement: table => openTableAutoIncrement(target(table)), onTableChecks: table => openTableChecks(target(table)),
      onTableComment: table => openTableComment(target(table)), onTableDefaultEncoding: table => openTableDefaultEncoding(target(table)),
      onRoutineInvocation: openRoutineInvocation, onRefresh: refresh });
  }
  /** 相邻标签只改变活动ID，不创建页面、关闭会话或执行查询。 */
  function switchTab(direction: -1 | 1) {
    const current = useWorkspace.getState(), { tabs, activeTabId } = current.settings;
    if (tabs.length < 2) return;
    // 设置中的旧活动 ID 无法解析时，界面本身也从第一项显示。
    const index = Math.max(0, tabs.findIndex(tab => tab.id === activeTabId));
    workbenchNavigation.invalidate();
    current.updateSettings({ activeTabId: tabs[(index + direction + tabs.length) % tabs.length].id });
  }
  /** 当前命令只可激活原本的上次使用项，旧菜单事件不能改选新候选。 */
  function switchToLastUsedTab(target: TabOrderRef | undefined) {
    if (!target || queryCloseInProgress() || document.querySelector(appModalSelector)) return;
    const current = useWorkspace.getState();
    if (current.recentTabRefs[1]?.token !== target.token || !current.resolveTabOrder(target)) return;
    workbenchNavigation.invalidate();
    current.updateSettings({ activeTabId: target.id });
  }
  function closeSide(side: 'left' | 'right') {
    const current = useWorkspace.getState(), anchor = current.tabOrderSnapshot().find(item => item.id === current.settings.activeTabId);
    if (anchor) closeWorkspaceTabs(anchor, side);
  }
  const selectedObject = treeSelection.target?.kind !== 'connection' ? treeSelection.target : undefined;
  const selectedFavorite = selectedObject && workbench.snapshot.document.favorites.some(item => targetKey(item.target) === targetKey(selectedObject));
  const activeIndex = settings.tabs.findIndex(tab => tab.id === activeTab?.id);
  const lastUsedTab = state.recentTabRefs[1];
  const available = ready && !closingOtherQueries && !queryCloseRequest;
  const handler = (run: () => void | Promise<void>, enabled = true, checked?: boolean): UiCommandHandler => ({ run: () => {
    // 同步store先变化、React尚未提交时也不能借新菜单修订执行原目标闭包。
    const now = useWorkspace.getState();
    if (now.settings.activeTabId !== settings.activeTabId || now.selection !== state.selection || now.connections !== state.connections || now.connectionVersions !== state.connectionVersions) return;
    return run();
  }, enabled: available && enabled, ...(checked === undefined ? {} : { checked }) });
  const showObjectInformation = objectInformation !== 'closed' && !workbench.snapshot.document.focusMode;
  const expandedObjectInformation = showObjectInformation && objectInformation === 'expanded';
  const canUseCrossEngineTools = connections.some(profile => profile.dialect === 'postgresql' && !profile.pendingFiles?.length) &&
    networkConnections.some(profile => !profile.pendingFiles?.length);
  const appCommands: Partial<Record<UiCommandId, UiCommandHandler>> = {
    'new-connection': handler(() => setConnectionDialog('new')),
    'new-query': handler(openNewQueryDialog, !!connections.length),
    'open-sql-file': handler(() => { workbenchNavigation.invalidate(); setWorkspaceFileOpen('open'); }, activeTab?.kind !== 'query' && !!connections.length),
    'recent-sql-file': handler(() => { workbenchNavigation.invalidate(); setWorkspaceFileOpen('recent'); }, activeTab?.kind !== 'query' && !!connections.length),
    'connections-transfer': handler(openConnectionsTransfer), 'connections-organize': handler(openConnectionOrganization, !!connections.length),
    'toggle-theme': handler(() => { const now = useWorkspace.getState(); now.updateSettings({ theme: now.settings.theme === 'dark' ? 'light' : 'dark' }); }),
    'focus-mode': handler(() => { void workbench.save({ ...useWorkbench.getState().snapshot.document, focusMode: !useWorkbench.getState().snapshot.document.focusMode }); }, workbench.ready && !workbench.busy, workbench.snapshot.document.focusMode),
    'object-information': handler(() => {
      if (!document.querySelector(appModalSelector)) setObjectInformation(value => value === 'closed' ? 'normal' : 'closed');
    }, !workbench.snapshot.document.focusMode, showObjectInformation),
    'editor-font': handler(openEditorFontPreferences), 'editor-indent': handler(() => { workbenchNavigation.invalidate(); setEditorIndentPreferences(true); }),
    'external-sql-editor-preferences': handler(openExternalEditorPreferences),
    'sql-format-preferences': handler(openSqlFormatPreferences),
    'editor-word-wrap': handler(() => { const now = useWorkspace.getState(); now.updateSettings({ editorWordWrap: !readEditorWordWrap(now.settings.editorWordWrap) }); void flushSettings().catch(reason => now.notify(errorMessage(reason), true)); }, true, readEditorWordWrap(settings.editorWordWrap)),
    'editor-line-numbers': handler(() => { const now = useWorkspace.getState(); now.updateSettings({ editorLineNumbers: now.settings.editorLineNumbers === false }); void flushSettings().catch(reason => now.notify(errorMessage(reason), true)); }, true, settings.editorLineNumbers !== false),
    'editor-match-brackets': handler(() => { const now = useWorkspace.getState(); now.updateSettings({ editorMatchBrackets: now.settings.editorMatchBrackets === false }); void flushSettings().catch(reason => now.notify(errorMessage(reason), true)); }, true, settings.editorMatchBrackets !== false),
    'editor-local-references': handler(() => { const now = useWorkspace.getState(); now.updateSettings({ editorLocalReferences: now.settings.editorLocalReferences !== true }); void flushSettings().catch(reason => now.notify(errorMessage(reason), true)); }, true, settings.editorLocalReferences === true),
    'editor-sql-folding': handler(() => { const now = useWorkspace.getState(); now.updateSettings({ editorSqlFolding: now.settings.editorSqlFolding !== true }); void flushSettings().catch(reason => now.notify(errorMessage(reason), true)); }, true, settings.editorSqlFolding === true),
    'favorite-toggle': handler(async () => { if (selectedObject && treeSelection.current() === selectedObject) await useWorkbench.getState().toggleFavorite(selectedObject); }, !!selectedObject && workbench.ready && !workbench.busy, !!selectedFavorite),
    'favorites-manage': handler(openWorkbenchManager), 'object-link': handler(openObjectLink),
    // 全库搜索仍提供离线保存查询入口；数据库搜索由弹窗内的真实连接能力限制。
    'mysql-data-transfer': handler(() => setMysqlDataTransfer(true), networkConnections.some(profile => !profile.pendingFiles?.length)),
    'postgres-mysql-transfer': handler(() => {
      if (!document.querySelector(appModalSelector)) setCrossEngineWorkspace('transfer');
    }, canUseCrossEngineTools),
    'cross-engine-structure-compare': handler(() => {
      if (!document.querySelector(appModalSelector)) setCrossEngineWorkspace('structure');
    }, canUseCrossEngineTools),
    'cross-engine-data-compare': handler(() => {
      if (!document.querySelector(appModalSelector)) setCrossEngineWorkspace('data');
    }, canUseCrossEngineTools),
    'staged-draft-transfer': handler(() => {
      if (incomingQuery && incomingQuery === readIncomingQuery() && !document.querySelector(appModalSelector))
        setStagedDraftChoice(stagedRecordTransferInput(incomingQuery));
    }, stagedDraftProfiles(connections, incomingQuery).length > 0),
    'postgres-table-transfer': handler(() => {
      if (!document.querySelector(appModalSelector)) setPostgresTableTransfer(true);
    }, connections.some(profile => profile.dialect === 'postgresql' && !profile.pendingFiles?.length)),
    'postgres-structure-compare': handler(() => {
      if (!document.querySelector(appModalSelector)) setPostgresStructureCompare(true);
    }, connections.some(profile => profile.dialect === 'postgresql' && !profile.pendingFiles?.length)),
    'schema-compare': handler(() => setSchemaCompare(true), !!networkConnections.length), 'structure-search': handler(() => setStructureSearch(true)),
    'server-monitor': handler(() => setServerMonitor(true), !sqliteObjects && !!monitorConnections.length),
    'postgres-roles': handler(() => { if (!document.querySelector(appModalSelector)) setPostgresRoles(true); }, !!roleConnections.length),
    'mysql-data-compare': handler(() => {
      if (document.querySelector(appModalSelector)) return;
      workbenchNavigation.invalidate(); setServerDataCompare('mysql');
    }, networkConnections.some(profile => !profile.pendingFiles?.length)),
    'postgres-data-compare': handler(() => {
      if (document.querySelector(appModalSelector)) return;
      workbenchNavigation.invalidate(); setServerDataCompare('postgres');
    }, connections.some(profile => profile.dialect === 'postgresql' && !profile.pendingFiles?.length)),
    'sqlite-data-compare': handler(() => {
      if (document.querySelector(appModalSelector)) return;
      workbenchNavigation.invalidate(); setSqliteDataCompare(true);
    }, connections.some(profile => profile.dialect === 'sqlite' && !!profile.sqlite.filePath && !profile.pendingFiles?.length)),
    'sqlite-network-data-compare': handler(() => {
      if (document.querySelector(appModalSelector)) return;
      workbenchNavigation.invalidate(); setSqliteNetworkDataCompare(true);
    }, connections.some(profile => profile.dialect === 'sqlite' && !!profile.sqlite.filePath && !profile.pendingFiles?.length) &&
      connections.some(profile => profile.dialect !== 'sqlite' && !profile.pendingFiles?.length)),
    'sqlite-structure-compare': handler(() => {
      if (document.querySelector(appModalSelector)) return;
      workbenchNavigation.invalidate(); setSqliteStructureCompare(true);
    }, connections.some(profile => profile.dialect === 'sqlite' && !!profile.sqlite.filePath && !profile.pendingFiles?.length)),
    'sqlite-table-transfer': handler(() => {
      if (document.querySelector(appModalSelector)) return;
      workbenchNavigation.invalidate(); setSqliteTableTransfer(true);
    }, connections.some(profile => profile.dialect === 'sqlite' && !!profile.sqlite.filePath && !profile.sqlite.readOnly && !profile.pendingFiles?.length)),
    'backup-archive': handler(() => {
      if (document.querySelector(appModalSelector)) return;
      workbenchNavigation.invalidate(); setBackupArchive(true);
    }),
    'postgres-table-backup': handler(() => {
      if (document.querySelector(appModalSelector)) return;
      workbenchNavigation.invalidate(); setPostgresBackup(true);
    }, connections.some(profile => profile.dialect === 'postgresql' && !profile.pendingFiles?.length)),
    'mysql-database-backup': handler(() => {
      if (document.querySelector(appModalSelector)) return;
      workbenchNavigation.invalidate(); setMysqlDatabaseBackup(true);
    }, networkConnections.some(profile => !profile.pendingFiles?.length)),
    'mysql-sql-file': handler(() => {
      if (document.querySelector(appModalSelector)) return;
      workbenchNavigation.invalidate(); setMysqlSqlFile(true);
    }),
    'postgres-sql-file': handler(() => {
      if (document.querySelector(appModalSelector)) return;
      workbenchNavigation.invalidate(); setPostgresSqlFile(true);
    }),
    'postgres-database-backup': handler(() => {
      if (document.querySelector(appModalSelector)) return;
      workbenchNavigation.invalidate(); setPostgresDatabaseBackup(true);
    }, connections.some(profile => profile.dialect === 'postgresql' && !profile.pendingFiles?.length)),
    'postgres-custom-archive': handler(() => {
      if (document.querySelector(appModalSelector)) return;
      workbenchNavigation.invalidate(); setPostgresArchive(true);
    }),
    'explain-snapshot': handler(openExplainSnapshot), 'result-snapshot': handler(openResultSnapshot),
    'task-center': handler(() => setTasks(true)), 'tab-search': handler(openTabSearch),
    'rename-query-tab': handler(() => openQueryTabRename(), activeTab?.kind === 'query' && !state.activeJobs[activeTab.id]),
    'pin-query-tab': handler(() => toggleQueryTabPin(), activeTab?.kind === 'query' && !state.activeJobs[activeTab.id], !!activeTab?.queryPinned),
    'close-tab': handler(() => { if (activeTab) closeTab(activeTab.id); }, !!activeTab && !activeTab.queryPinned && !state.activeJobs[activeTab.id]),
    'reopen-query': handler(reopenRetainedQuery, settings.tabs.length < 100 && !!retainedQueries.peek(state)),
    'retained-query-list': handler(openRetainedList, !!retainedQueries.peek(state)),
    'close-all-tabs': handler(() => closeWorkspaceTabs(undefined, 'all'), settings.tabs.some(tab => !tab.queryPinned)),
    'close-other-queries': handler(() => closeWorkspaceTabs(), activeTab?.kind === 'query' && settings.tabs.some(tab => tab.kind === 'query' && !tab.queryPinned && tab.id !== activeTab.id)),
    'close-left-queries': handler(() => closeSide('left'), activeTab?.kind === 'query' && settings.tabs.some((tab, index) => tab.kind === 'query' && !tab.queryPinned && index < activeIndex)),
    'close-right-queries': handler(() => closeSide('right'), activeTab?.kind === 'query' && settings.tabs.some((tab, index) => tab.kind === 'query' && !tab.queryPinned && index > activeIndex)),
    'next-tab': handler(() => switchTab(1), settings.tabs.length > 1), 'previous-tab': handler(() => switchTab(-1), settings.tabs.length > 1),
    'last-used-tab': handler(() => switchToLastUsedTab(lastUsedTab), !!lastUsedTab),
    'help': handler(() => setNavigationHelp('usage')), 'shortcuts': handler(() => setNavigationHelp('shortcuts')), 'about': handler(() => setAbout(true))
  };
  useUiCommandScope('app', appCommands, { active: ready, contextKey: JSON.stringify([settings.activeTabId, state.selection, selectedObject, state.connectionVersions, workbench.snapshot.revision, tabOrderKey, incomingCommandVersion]) });
  function renderStructureWorkspace(family: DataCompareBatchConfiguration['family'], onClose: () => void,
    initialBatch?: DataCompareBatchConfiguration, initialPair?: ComparePairEndpoints) {
    const onRefresh = (id: string) => setConnectionRefreshVersions(current => ({ ...current, [id]: (current[id] ?? 0) + 1 }));
    if (family === 'mysql') return <SchemaCompareWorkspace connections={networkConnections} services={schemaCompareServices}
      initialBatch={initialBatch} initialPair={initialPair} onRefresh={onRefresh} onClose={onClose}/>;
    if (family === 'postgresql') return <PostgresStructureCompareDialog
      connections={connections.filter(profile => profile.dialect === 'postgresql' && !profile.pendingFiles?.length)}
      initialBatch={initialBatch} initialPair={initialPair} onRefresh={onRefresh} onDirtyChange={setPostgresStructureCompareBusy} onClose={onClose}/>;
    return <SqliteStructureCompareDialog initialBatch={initialBatch} initialPair={initialPair && {
        source: { connectionId: initialPair.source.connectionId, table: initialPair.source.table },
        target: { connectionId: initialPair.target.connectionId, table: initialPair.target.table },
      }}
      connections={connections.filter((profile): profile is SqliteConnectionProfile => profile.dialect === 'sqlite' && !!profile.sqlite.filePath && !profile.pendingFiles?.length)}
      versions={state.connectionVersions} onApplied={(target, version, confirmed, scope, refreshDependencies) =>
        (scope === 'rebuild' || refreshDependencies ? refreshSqliteRebuildTarget :
          scope === 'columns' ? refreshSqliteColumnsTarget : refreshSqliteIndexesTarget)(target, version, confirmed)}
      onObjectApplied={finishSqliteObjects} onObjectUncertain={(target, action, version, views) => invalidateSqliteObjects(target, version, action, false, undefined, views)}
      onCombinedTriggersApplied={(target, changes, version, verified) => {
        const first = changes[0];
        if (first) invalidateSqliteObjects({ connectionId: target.connectionId, database: 'main', kind: 'trigger', name: first.name },
          version, first.action, verified, changes);
      }}
      onCreated={finishSqliteImportNewTableCreate} onClose={onClose}/>;
  }
  const renderComparedStructure: RenderComparedStructure = (batch, back) => renderStructureWorkspace(batch.family, back, batch);
  const renderSqliteNetworkStructure: RenderSqliteNetworkStructure = (scope, mapping, back, fromData) => <SqliteNetworkStructureDialog
    scope={scope} initialMapping={mapping} connections={connections} fromData={fromData} onClose={back}
    onDirtyChange={setSqliteComparedTransferDirty}
    onApplied={(result, version) => refreshSqliteColumnsTarget(result.target, version,
      result.outcome === 'committed' && result.fact.commitAcknowledged && result.definitionVerified === true)}
    onUncertain={(target, version) => refreshSqliteColumnsTarget(target, version, false)}
    onRebuildFinished={refreshSqliteRebuildTarget} onNetworkApplied={markStructureTarget} onIndexFinished={refreshSqliteIndexesTarget}/>;
  const renderComparedTransfer = (draft: ComparedTransferDraft, back: () => void, fromTree = false) => {
    const refresh = (id: string) => setConnectionRefreshVersions(current => ({ ...current, [id]: (current[id] ?? 0) + 1 }));
    if (draft.family === 'sqlite-outbound' || draft.family === 'sqlite-inbound') return <ComparedSqliteTransfer draft={draft}
      onDirtyChange={setSqliteComparedTransferDirty} onCommitted={() => markStructureTarget(draft.configuration.target, true)} onClose={back}/>;
    if (draft.family === 'sqlite') return <SqliteTableTransferDialog renderStructure={renderComparedStructure} initialDraft={draft.configuration} fromTree={fromTree}
      connections={connections.filter((profile): profile is SqliteConnectionProfile => profile.dialect === 'sqlite' && !!profile.sqlite.filePath && !profile.pendingFiles?.length)}
      versions={state.connectionVersions} onCommitted={finishSqliteImportNewTableCreate} onClose={back}/>;
    if (draft.family === 'mysql') return <MysqlDataTransferDialog renderStructure={renderComparedStructure} initialDraft={draft.configuration} fromTree={fromTree}
      connections={networkConnections.filter(profile => !profile.pendingFiles?.length)} onRefresh={refresh} onClose={back}/>;
    const postgres = connections.filter(profile => profile.dialect === 'postgresql' && !profile.pendingFiles?.length);
    if (draft.family === 'postgresql') return <PostgresTableTransferDialog renderStructure={renderComparedStructure} initialDraft={draft.configuration} fromTree={fromTree}
      connections={postgres} onCreated={refresh} onDirtyChange={setPostgresTableTransferBusy} onClose={back}/>;
    const { source, target } = draft.configuration;
    return <PostgresTableTransferBatchDialog renderStructure={renderComparedStructure} initialDraft={draft.configuration} initial={{ source: { ...source, table: '' }, target: { ...target, table: '' } }}
      connections={postgres} onCreated={refresh} onDirtyChange={setPostgresTableTransferBusy} onClose={back}/>;
  };
  // 菜单只提供开始时的表对。后续换向、预览、确认和脏状态仍由对应工作区管理。
  const selectedData = tableTool?.kind === 'data' ? tableTool : undefined;
  const selectedNetwork = tableTool?.kind === 'sqlite-network' ? tableTool : undefined;
  const selectedCross = tableTool?.kind === 'cross' ? tableTool : undefined;
  const serverDialect = serverDataCompare ?? (selectedData && selectedData.family !== 'sqlite'
    ? selectedData.family === 'postgresql' ? 'postgres' : 'mysql' : undefined);
  const crossPurpose = crossEngineWorkspace ?? selectedCross?.action;
  if (!ready) return <div className="boot-screen"><Brand/><Spinner text={zh.app.text004}/></div>;
  return <div className={`app platform-${platform} ${workbench.snapshot.document.focusMode ? 'focus-mode' : ''}`}><header className="app-titlebar"><Brand/><span className="title-divider"/><span className="window-title">{zh.app.text005}</span><span className="grow"/><span className="version-label">v{version}</span><button className="icon-button" title={settings.theme === 'dark' ? zh.app.text006 : zh.app.text007} aria-label={zh.app.text008} onClick={() => state.updateSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' })}>{settings.theme === 'dark' ? <Sun size={15}/> : <Moon size={15}/>}</button><button className="icon-button" title={zh.app.text009} aria-label={zh.app.text009} onClick={() => setPreferences(true)}><Settings2 size={15}/></button></header><NavigationToolbar sqliteObjects={sqliteObjects} postgresObjects={connections.find(profile => profile.id === state.selection?.connectionId)?.dialect === 'postgresql'} onBrowse={category => openObjectBrowser(category)} onQueries={() => showHistoryPanel('queries')} onHistory={openHistoryPanel} connectionsAvailable={!!connections.length} runningCount={runningCount} objectTarget={state.selection ? `${connections.find(item => item.id === state.selection!.connectionId)?.name ?? ''}${state.selection.database ? ` / ${state.selection.database}` : ''}` : navigationZh.selectDatabase}/>
<div className="app-body"><div className="sidebar-container" style={{ width: settings.sidebarWidth }} inert={expandedObjectInformation}><Sidebar onDesignElement={openDesignElement} onSqliteTableRebuild={openSqliteTableRebuild} onSqliteObjects={(connectionId, database, kind, action, name, sourceView) => openSqliteObjects({ connectionId, database: database as 'main', kind, name }, action, sourceView)} onTableMaintenance={(connectionId, database, table, action) => { openSqliteTableMaintenance({ connectionId, database, table }, action); }} onImportNewTable={(connectionId, database) => { if (!document.querySelector('[role=dialog], [role=alertdialog]')) setImportNewTable({ connectionId, database }); }} onTableChecks={(connectionId, database, table) => openTableChecks({ connectionId, database, table })} onRoutineInvocation={openRoutineInvocation} connectionRefreshVersions={connectionRefreshVersions} onDatabaseDrop={(connectionId, database) => openDatabaseDrop({ connectionId, database })} onDatabaseDefaultEncoding={(connectionId, database) => openDatabaseDefaultEncoding({ connectionId, database })} onTableAutoIncrement={(connectionId, database, table) => openTableAutoIncrement({ connectionId, database, table })} objectRefreshVersions={objectRefreshVersions} onTableCopyData={(connectionId, database, table) => openTableCopyData({ connectionId, database, table })} onTableCopyStructure={(connectionId, database, table) => openTableCopyStructure({ connectionId, database, table })} onTableRename={(connectionId, database, table) => openTableRename({ connectionId, database, table })} onTableDefaultEncoding={(connectionId, database, table) => openTableDefaultEncoding({ connectionId, database, table })} onTableComment={(connectionId, database, table) => openTableComment({ connectionId, database, table })} onOpenWorkbench={openWorkbenchTarget} onNewConnection={() => setConnectionDialog('new')} onEditConnection={setConnectionDialog} onForeignKeyPatches={(connectionId, database, table) => openForeignKeyPatches({ connectionId, database, table })} onIndexPatches={(connectionId, database, table) => openIndexPatches({ connectionId, database, table })} onColumnPatches={(connectionId, database, table) => openColumnPatches({ connectionId, database, table })} onCopyConnection={profile => { setConnectionCopy(copyConnectionOverview(profile)); setConnectionDialog('new'); }} onDesign={(connectionId, database, table, createView) => setSchema({ connectionId, database, table, createView })} onDdl={(connectionId, database, object, management) => setDdl({ connectionId, database, object, management })} refreshVersion={refreshVersion}/></div><div className="vertical-resize" inert={expandedObjectInformation} role="separator" aria-label={zh.app.text011} aria-orientation="vertical" onPointerDown={resizeSidebar}/><main className="main-workspace" inert={expandedObjectInformation}><WorkspaceTabStrip onTogglePin={toggleQueryTabPin} onRename={openQueryTabRename} onCloseSide={(anchor, side) => closeWorkspaceTabs(anchor, side)} stripRef={tabStripRef} onClose={id => { void closeTab(id); }} onNew={openQueryTabEntry} blocked={closingOtherQueries || !!queryCloseRequest}/>{settings.tabs.length ? <div className="tab-content">{settings.tabs.map(tab => <section key={tab.id} className="tab-pane" hidden={tab.id !== activeTab?.id}><GridZoomProvider>{tab.kind === 'query' ? connections.find(profile=>profile.id===tab.connectionId)?.dialect==='postgresql' ? <PostgresQueryTab onCreateView={openQueryView} onChooseQueryTarget={openQueryTarget} historyInsertionRegistry={historyInsertionRegistry} searchNavigation={Object.hasOwn(querySearchPositions,tab.id)?querySearchPositions[tab.id]:undefined} tab={tab} closeRequest={queryCloseRequest?.tabId===tab.id?queryCloseRequest:undefined} onCloseRequestFinished={finishQueryClose} onHistory={()=>showHistoryPanel('history',tab)}/> : <QueryTab onCreateView={openQueryView} onChooseQueryTarget={openQueryTarget} historyInsertionRegistry={historyInsertionRegistry} tab={tab} closeRequest={queryCloseRequest?.tabId === tab.id ? queryCloseRequest : undefined} onCloseRequestFinished={finishQueryClose} searchNavigation={Object.hasOwn(querySearchPositions,tab.id)?querySearchPositions[tab.id]:undefined} onHistory={() => showHistoryPanel('history', tab)}/> : tab.kind === 'objects' ? <ObjectBrowser onNewRoutine={() => setSchema({ connectionId: tab.connectionId, database: tab.database!, createView: 'routine' })} onNewSequence={() => setSchema({ connectionId: tab.connectionId, database: tab.database!, createView: 'sequence' })} onSqliteCreate={kind => openSqliteObjects({ connectionId: tab.connectionId, database: tab.database as 'main', kind }, 'create')} tab={tab} active={tab.id === activeTab.id} refreshVersion={refreshVersion + (objectRefreshVersions[JSON.stringify([tab.connectionId, tab.database])] ?? 0) + (connectionRefreshVersions[tab.connectionId] ?? 0)} onOpen={object => openBrowserObject(tab, object)} onDesignTable={table => designBrowserTable(tab, table)} onNewTable={() => setSchema({ connectionId: tab.connectionId, database: tab.database! })} onImportNewTable={() => { if (!document.querySelector('[role=dialog], [role=alertdialog]')) setImportNewTable({ connectionId: tab.connectionId, database: tab.database! }); }} actions={(object, refresh) => browserActions(tab, object, refresh)}/> : isPostgresRelatedTabId(tab.id) ? <PostgresRelatedTableTab tab={tab} active={tab.id === activeTab.id}/> : isPostgresPresetTabId(tab.id) || !isTablePresetTabId('sqlite', tab.id) && !isTablePresetTabId('mysql', tab.id) && connections.find(profile => profile.id === tab.connectionId)?.dialect === 'postgresql' ? <PostgresTableTab onChooseTransfer={chooseCollectedTransfer} stagedDraftTransfer={pendingDraft?.tab === tab ? pendingDraft : undefined} key={structureRefresh[columnTargetKey({ connectionId: tab.connectionId, database: tab.database ?? 'postgres', table: tab.table! })]?.version ?? 0} tab={tab} active={tab.id === activeTab.id} onInspect={() => setDdl({ connectionId: tab.connectionId, database: tab.database ?? 'postgres', object: { name: tab.table!, kind: 'table' } })} onCopyTable={() => {
  if (!document.querySelector(appModalSelector) && useWorkspace.getState().settings.activeTabId === tab.id && tab.table)
    setSchema({ connectionId: tab.connectionId, database: tab.database ?? 'postgres', copyPostgresTable: tab.table });
}}/> : isSqliteRelatedTabId(tab.id) || isTablePresetTabId('sqlite', tab.id) || !isTablePresetTabId('mysql', tab.id) && connections.find(profile => profile.id === tab.connectionId)?.dialect === 'sqlite' ? <SqliteTableTab onChooseTransfer={chooseCollectedTransfer} stagedDraftTransfer={pendingDraft?.tab === tab ? pendingDraft : undefined} onCopyTable={() => {
  if (!document.querySelector(appModalSelector) && useWorkspace.getState().settings.activeTabId === tab.id && tab.database === 'main' && tab.table)
    setSchema({ connectionId: tab.connectionId, database: 'main', copySqliteTable: tab.table });
}} onSqliteTableRebuild={openSqliteTableRebuild} onObject={action => openSqliteObjects({ connectionId: tab.connectionId, database: tab.database as 'main', kind: 'view', name: tab.table! }, action)} onMaintenance={action => { openSqliteTableMaintenance({ connectionId: tab.connectionId, database: tab.database!, table: tab.table! }, action); }} onRename={() => openTableRename({ connectionId: tab.connectionId, database: tab.database!, table: tab.table! })} onColumns={() => openColumnPatches({ connectionId: tab.connectionId, database: tab.database!, table: tab.table! })} tab={tab} active={tab.id === activeTab?.id} refreshVersion={structureRefresh[columnTargetKey({ connectionId: tab.connectionId, database: tab.database!, table: tab.table! })]?.version ?? 0} refreshAutomatically={structureRefresh[columnTargetKey({ connectionId: tab.connectionId, database: tab.database!, table: tab.table! })]?.automatic ?? true} onIndexes={() => openIndexPatches({ connectionId: tab.connectionId, database: tab.database!, table: tab.table! })}/> : <TableTab onChooseTransfer={chooseCollectedTransfer} onViewApplied={refreshViews} incomingQuery={incomingQuery} readIncomingQuery={readIncomingQuery} consumeIncomingQuery={consumeIncomingQuery} onTableChecks={() => openTableChecks({ connectionId: tab.connectionId, database: tab.database!, table: tab.table! })} onQueryTemplateNavigation={() => workbenchNavigation.invalidate()} onOpenGeneratedQuery={candidate => { workbenchNavigation.invalidate(); state.openTab(candidate); }} onTableDrop={() => openTableDrop({ connectionId: tab.connectionId!, database: tab.database!, table: tab.table! })} onTableTruncate={() => openTableTruncate({ connectionId: tab.connectionId, database: tab.database!, table: tab.table! })} onTableAutoIncrement={() => openTableAutoIncrement({ connectionId: tab.connectionId, database: tab.database!, table: tab.table! })} onTableCopyData={() => openTableCopyData({ connectionId: tab.connectionId!, database: tab.database!, table: tab.table! })} onTableCopyStructure={() => openTableCopyStructure({ connectionId: tab.connectionId!, database: tab.database!, table: tab.table! })} onTableRename={() => openTableRename({ connectionId: tab.connectionId, database: tab.database!, table: tab.table! })} onTableDefaultEncoding={() => openTableDefaultEncoding({ connectionId: tab.connectionId, database: tab.database!, table: tab.table! })} onTableComment={() => openTableComment({ connectionId: tab.connectionId, database: tab.database!, table: tab.table! })} tab={tab} refreshVersion={structureRefresh[columnTargetKey({ connectionId: tab.connectionId, database: tab.database!, table: tab.table! })]?.version ?? 0} refreshAutomatically={structureRefresh[columnTargetKey({ connectionId: tab.connectionId, database: tab.database!, table: tab.table! })]?.automatic ?? true} onForeignKeyPatches={() => openForeignKeyPatches({ connectionId: tab.connectionId, database: tab.database!, table: tab.table! })} onIndexPatches={() => openIndexPatches({ connectionId: tab.connectionId, database: tab.database!, table: tab.table! })} onColumnPatches={() => openColumnPatches({ connectionId: tab.connectionId, database: tab.database!, table: tab.table! })} onDesign={isView => isView ? setDdl({ connectionId: tab.connectionId, database: tab.database!, object: { name: tab.table!, kind: 'view' } }) : setSchema({ connectionId: tab.connectionId, database: tab.database!, table: tab.table })} onTransfer={mode => setTransfer({ mode, connectionId: tab.connectionId, database: tab.database!, table: tab.table! })}/>}</GridZoomProvider></section>)}</div> : <Welcome onConnect={() => setConnectionDialog('new')} onQuery={() => openNewQueryDialog()} onHistory={openHistoryPanel}/>}</main>{showObjectInformation && <ObjectInformationPane refresh={refreshVersion} connectionRefresh={connectionRefreshVersions}
  objectRefresh={objectRefreshVersions} onOpenObject={openWorkbenchTarget} insertion={historyInsertionRegistry} expanded={expandedObjectInformation} onToggleSize={() => {
    setObjectInformation(value => value === 'expanded' ? 'normal' : 'expanded');
  }} onClose={() => {
    setObjectInformation('closed');
    document.querySelector<HTMLButtonElement>('[data-object-information-toggle]')?.focus();
  }}/>}</div><footer className="app-statusbar"><span className="status-dot"/>{zh.app.text015}<span className="status-divider"/><span>{activeTab ? connections.find(profile => profile.id === activeTab.connectionId)?.name || zh.common.connectionDeleted : 'MySQL · MariaDB · PostgreSQL · SQLite'}</span><span className="grow"/><button onClick={() => setTasks(true)}>{runningCount ? formatText(zh.app.text016, runningCount) : zh.app.text017}</button><span className="status-divider"/><span>UTF-8</span></footer>{notice && <div className={`toast ${notice.error ? 'error' : ''}`} role={notice.error ? 'alert' : 'status'}>{!notice.error && <CheckCircle2 size={17}/>}<span>{notice.text}</span><button aria-label={zh.app.text018} onClick={() => useWorkspace.setState({ notice: undefined })}><X size={15}/></button></div>}
    {workbenchDialog && <WorkbenchDialog onOpen={openWorkbenchTarget} onClose={closeWorkbenchManager}/>}
    {objectLinkDialog && <ObjectLinkDialog onOpen={openWorkbenchTarget} onClose={closeObjectLink}/>}

    {schemaCompare && renderStructureWorkspace('mysql', () => setSchemaCompare(false))}
    {postgresRoles && <PostgresRolesDialog connections={roleConnections} preferred={state.selection ?? activeTab}
      versions={state.connectionVersions} onClose={() => setPostgresRoles(false)}
      onEditConnection={profile => {setPostgresRoles(false); setConnectionDialog(profile);}}/>}
    <ServerMonitorEntry open={serverMonitor} connections={monitorConnections} versions={state.connectionVersions} preferredConnectionId={state.selection?.connectionId ?? activeTab?.connectionId} onClose={() => setServerMonitor(false)}/>
    {dataSearch&&<DataSearchDialog initialConnectionId={dataSearchConnection} onEditDirty={setDataSearchEditDirty} onClose={()=>setDataSearch(false)} onStructure={()=>{setDataSearch(false);setStructureSearch(true);}} onOpen={(connectionId,target)=>{setDataSearch(false);useWorkspace.getState().openTab({kind:"table",title:target.table,connectionId,database:target.database,table:target.table});}}/>}
    {savedQuerySearch&&<SavedQuerySearchDialog insertion={savedQueryInsertion} onClose={closeSavedQuerySearch} onStructure={()=>{closeSavedQuerySearch();setStructureSearch(true);}} onOpen={(result,hit)=>{const id=uid();if(hit?.sqlOccurrences&&result.sourceBinding?.id===hit.query.id&&result.sourceBinding.digest===hit.digest)setQuerySearchPositions(previous=>({...previous,[id]:{queryId:hit.query.id,digest:hit.digest,sql:result.query.sql,connectionId:result.connectionId,connectionVersion:useWorkspace.getState().connectionVersions[result.connectionId]??0,occurrences:hit.sqlOccurrences!}}));useWorkspace.getState().openTab({id,kind:'query',title:result.query.name,connectionId:result.connectionId,database:result.database,databaseContext:result.databaseContext,sql:result.query.sql,sourceBinding:result.sourceBinding});rememberOpenedSavedQueries([result.query.id]);closeSavedQuerySearch();if(result.contextChanged)useWorkspace.getState().notify(savedQuerySearchZh.replaced);}}/>}
    {databaseDropTarget && <DatabaseDropDialog target={databaseDropTarget} targetVersion={state.connectionVersions[databaseDropTarget.connectionId] ?? 0} services={databaseDropServices} onDirtyChange={setDatabaseDropEdits} beforeApply={() => {
      const workspace = useWorkspace.getState();
      if ((workspace.connectionVersions[databaseDropTarget.connectionId] ?? 0) !== databaseDropVersion) throw new Error(databaseDropZh.targetChanged);
      if (schema || ddl || transfer || importNewTable || columnTarget || indexTarget || sqliteObjectsOwner || sqliteMaintenanceOwner || sqliteRenameOwner || sqliteRebuildOwner || sqliteColumnOwner || sqliteIndexOwner || foreignKeyTarget || dropTarget || truncateTarget || renameTarget || counterTarget || encodingTarget || databaseEncodingTarget || copyDataTarget || copyStructureTarget || tableCreateEdits || databaseCreateEdits) throw new Error(databaseDropZh.otherDialog);
      assertDatabaseDropTargetAvailable(databaseDropTarget, workspace); databaseDropPages.current = [...workspace.settings.tabs]; workbenchNavigation.invalidate();
    }} onApplied={result => { finishDatabaseDrop(databaseDropTarget, databaseDropVersion, result.definitionVerified, databaseDropPages.current); if (!result.definitionVerified) useWorkspace.getState().notify(databaseDropZh.verificationFailed, true); }} onExecutionUncertain={message => { finishDatabaseDrop(databaseDropTarget, databaseDropVersion, false, databaseDropPages.current); useWorkspace.getState().notify(message, true); }} onCleanupError={message => useWorkspace.getState().notify(message, true)} onClose={() => { workbenchNavigation.invalidate(); setDatabaseDropTarget(null); setDatabaseDropEdits(false); }}/>}
    {databaseEncodingTarget && <DatabaseDefaultEncodingDialog target={databaseEncodingTarget} targetVersion={state.connectionVersions[databaseEncodingTarget.connectionId] ?? 0} services={databaseDefaultEncodingServices} onDirtyChange={setDatabaseEncodingEdits} beforeApply={() => { const workspace = useWorkspace.getState(); if ((workspace.connectionVersions[databaseEncodingTarget.connectionId] ?? 0) !== databaseEncodingVersion) throw new Error(databaseDefaultEncodingZh.targetChanged); assertDatabaseDefaultEncodingTargetAvailable(databaseEncodingTarget, workspace); workbenchNavigation.invalidate(); }} onApplied={result => { refreshDatabaseDefaultEncoding(databaseEncodingTarget, databaseEncodingVersion); if (!result.definitionVerified) useWorkspace.getState().notify(databaseDefaultEncodingZh.verificationFailed, true); }} onExecutionUncertain={message => { refreshDatabaseDefaultEncoding(databaseEncodingTarget, databaseEncodingVersion); useWorkspace.getState().notify(message, true); }} onCleanupError={message => useWorkspace.getState().notify(message, true)} onClose={() => { workbenchNavigation.invalidate(); setDatabaseEncodingTarget(null); setDatabaseEncodingEdits(false); }}/>}
    {encodingTarget && <TableDefaultEncodingDialog target={encodingTarget} targetVersion={state.connectionVersions[encodingTarget.connectionId] ?? 0} services={tableDefaultEncodingServices} onDirtyChange={setEncodingEdits} beforeApply={() => assertTableDefaultEncodingTargetAvailable(encodingTarget, useWorkspace.getState())} onApplied={result => { markStructureTarget(encodingTarget, result.definitionVerified); if (!result.definitionVerified) useWorkspace.getState().notify(tableDefaultEncodingZh.verificationFailed, true); }} onExecutionUncertain={message => { markStructureTarget(encodingTarget, false); useWorkspace.getState().notify(message, true); }} onCleanupError={message => useWorkspace.getState().notify(message, true)} onClose={() => { setEncodingTarget(null); setEncodingEdits(false); }}/>}
    {counterTarget && <TableAutoIncrementDialog target={counterTarget} targetVersion={state.connectionVersions[counterTarget.connectionId] ?? 0} services={tableAutoIncrementServices} onDirtyChange={setCounterEdits} beforeApply={() => assertTableAutoIncrementTargetAvailable(counterTarget, useWorkspace.getState())} onApplied={result => { if ((useWorkspace.getState().connectionVersions[counterTarget.connectionId] ?? 0) !== counterVersion) { useWorkspace.getState().notify(tableAutoIncrementZh.targetChanged, true); return; } markStructureTarget(counterTarget, result.definitionVerified); if (!result.definitionVerified) useWorkspace.getState().notify(tableAutoIncrementZh.verificationFailed, true); }} onExecutionUncertain={message => { if ((useWorkspace.getState().connectionVersions[counterTarget.connectionId] ?? 0) === counterVersion) markStructureTarget(counterTarget, false); useWorkspace.getState().notify(message, true); }} onCleanupError={message => useWorkspace.getState().notify(message, true)} onClose={() => { setCounterTarget(null); setCounterEdits(false); }}/>}
    {copyDataTarget && <TableCopyDataDialog target={copyDataTarget} targetVersion={state.connectionVersions[copyDataTarget.connectionId] ?? 0} services={tableCopyDataServices} onDirtyChange={setCopyDataEdits} beforeApply={(newName, newDatabase) => {
      const workspace = useWorkspace.getState(); if ((workspace.connectionVersions[copyDataTarget.connectionId] ?? 0) !== copyDataVersion) throw Error(tableCopyDataZh.targetChanged);
      assertTableCopyDataTargetAvailable(copyDataTarget, workspace); assertTableCopyDataTargetAvailable({ ...copyDataTarget, database: newDatabase ?? copyDataTarget.database, table: newName }, workspace); workbenchNavigation.invalidate();
    }} onApplied={result => {
      const workspace = useWorkspace.getState(); if ((workspace.connectionVersions[copyDataTarget.connectionId] ?? 0) !== copyDataVersion) { workspace.notify(tableCopyDataZh.targetChanged, true); return; }
      refreshRenameDatabase(result.newTarget.database === copyDataTarget.database ? copyDataTarget : result.newTarget); markStructureTarget(result.newTarget, result.definitionVerified);
      // DDL成功但后核不完整也可能是源身份变化；两端均保守失效，保留源页与所有草稿。
      if (!result.definitionVerified) { markStructureTarget(copyDataTarget, false); workspace.notify(tableCopyDataZh.verificationFailed, true); }
    }} onExecutionUncertain={(message, newName, newDatabase) => {
      const workspace = useWorkspace.getState(); if ((workspace.connectionVersions[copyDataTarget.connectionId] ?? 0) === copyDataVersion) { const destination = { ...copyDataTarget, database: newDatabase ?? copyDataTarget.database, table: newName }; refreshRenameDatabase(destination.database === copyDataTarget.database ? copyDataTarget : destination); markStructureTarget(copyDataTarget, false); markStructureTarget(destination, false); }
      workspace.notify(message, true);
    }} onCleanupError={message => useWorkspace.getState().notify(message, true)} onClose={() => { setCopyDataTarget(null); setCopyDataEdits(false); }}/>}
    {copyStructureTarget && <TableCopyStructureDialog target={copyStructureTarget} targetVersion={state.connectionVersions[copyStructureTarget.connectionId] ?? 0} services={tableCopyStructureServices} onDirtyChange={setCopyStructureEdits} beforeApply={(newName, newDatabase) => {
      const workspace = useWorkspace.getState(); if ((workspace.connectionVersions[copyStructureTarget.connectionId] ?? 0) !== copyStructureVersion) throw Error(tableCopyStructureZh.targetChanged);
      assertTableCopyStructureTargetAvailable(copyStructureTarget, workspace); assertTableCopyStructureTargetAvailable({ ...copyStructureTarget, database: newDatabase ?? copyStructureTarget.database, table: newName }, workspace); workbenchNavigation.invalidate();
    }} onApplied={result => {
      const workspace = useWorkspace.getState(); if ((workspace.connectionVersions[copyStructureTarget.connectionId] ?? 0) !== copyStructureVersion) { workspace.notify(tableCopyStructureZh.targetChanged, true); return; }
      refreshRenameDatabase(result.newTarget.database === copyStructureTarget.database ? copyStructureTarget : result.newTarget); markStructureTarget(result.newTarget, result.definitionVerified);
      // DDL成功但后核不完整也可能是源身份变化；两端均保守失效，保留源页与所有草稿。
      if (!result.definitionVerified) { markStructureTarget(copyStructureTarget, false); workspace.notify(tableCopyStructureZh.verificationFailed, true); }
    }} onExecutionUncertain={(message, newName, newDatabase) => {
      const workspace = useWorkspace.getState(); if ((workspace.connectionVersions[copyStructureTarget.connectionId] ?? 0) === copyStructureVersion) { const destination = { ...copyStructureTarget, database: newDatabase ?? copyStructureTarget.database, table: newName }; refreshRenameDatabase(destination.database === copyStructureTarget.database ? copyStructureTarget : destination); markStructureTarget(copyStructureTarget, false); markStructureTarget(destination, false); }
      workspace.notify(message, true);
    }} onCleanupError={message => useWorkspace.getState().notify(message, true)} onClose={() => { setCopyStructureTarget(null); setCopyStructureEdits(false); }}/>}
    {renameTarget && <TableRenameDialog target={renameTarget} targetVersion={state.connectionVersions[renameTarget.connectionId] ?? 0} services={tableRenameServices} onDirtyChange={setRenameEdits} beforeApply={newName => { const current = useWorkspace.getState(); assertTableRenameTargetAvailable(renameTarget, current); assertTableRenameTargetAvailable({ ...renameTarget, table: newName }, current); workbenchNavigation.invalidate(); }} onApplied={result => { void finishTableRename(result, renameVersion).catch(reason => useWorkspace.getState().notify(errorMessage(reason), true)); }} onExecutionUncertain={(message, newName) => {
      if ((useWorkspace.getState().connectionVersions[renameTarget.connectionId] ?? 0) === renameVersion) {
        // 未核验的来源/目标均按未知身份退役，不借不完整凭证恢复名称，也不重放DDL。
        workbenchNavigation.retireTable(renameTarget); workbenchNavigation.retireTable({ ...renameTarget, table: newName });
        refreshRenameDatabase(renameTarget); markStructureTarget(renameTarget, false); markStructureTarget({ ...renameTarget, table: newName }, false); workbenchNavigation.invalidate();
      }
      useWorkspace.getState().notify(message, true);
    }} onCleanupError={message => useWorkspace.getState().notify(message, true)} onClose={() => { setRenameTarget(null); setRenameEdits(false); }}/>}
    {dropTarget && <TableDropDialog target={dropTarget} targetVersion={state.connectionVersions[dropTarget.connectionId] ?? 0} services={tableDropServices} onDirtyChange={setDropEdits} beforeApply={() => { const current = useWorkspace.getState(); if ((current.connectionVersions[dropTarget.connectionId] ?? 0) !== dropVersion) throw new Error(tableDropZh.targetChanged); assertTableDropTargetAvailable(dropTarget, current); workbenchNavigation.invalidate(); }} onApplied={result => { finishTableDrop(dropTarget, dropVersion, result.definitionVerified); if (!result.definitionVerified) useWorkspace.getState().notify(tableDropZh.verificationFailed, true); }} onExecutionUncertain={message => { finishTableDrop(dropTarget, dropVersion, false); useWorkspace.getState().notify(message, true); }} onCleanupError={message => useWorkspace.getState().notify(message, true)} onClose={() => { setDropTarget(null); setDropEdits(false); }}/>}
    {truncateTarget && <TableTruncateDialog target={truncateTarget} targetVersion={state.connectionVersions[truncateTarget.connectionId] ?? 0} services={tableTruncateServices} onDirtyChange={setTruncateEdits} beforeApply={() => { const current = useWorkspace.getState(); if ((current.connectionVersions[truncateTarget.connectionId] ?? 0) !== truncateVersion) throw new Error(tableTruncateZh.targetChanged); assertTableTruncateTargetAvailable(truncateTarget, current); }} onApplied={result => { markStructureTarget(truncateTarget, result.definitionVerified); if (!result.definitionVerified) useWorkspace.getState().notify(tableTruncateZh.verificationFailed, true); }} onExecutionUncertain={message => { markStructureTarget(truncateTarget, false); useWorkspace.getState().notify(message, true); }} onCleanupError={message => useWorkspace.getState().notify(message, true)} onClose={() => { setTruncateTarget(null); setTruncateEdits(false); }}/>}
    {tableChecksDialog && <TableCheckConstraintsDialog key={tableChecksDialog.id} target={tableChecksDialog.target} services={tableChecksServices} beforeApply={() => assertTableChecksTargetAvailable(tableChecksDialog.target, useWorkspace.getState())} onDirtyChange={dirty => { if (tableChecksRef.current === tableChecksDialog) setChecksEdits(dirty); }} onApplied={verified => finishTableChecks(tableChecksDialog, verified)} onClose={() => closeTableChecks(tableChecksDialog)}/>}
    {commentTarget && <TableCommentDialog target={commentTarget} targetVersion={state.connectionVersions[commentTarget.connectionId] ?? 0} services={tableCommentServices} onDirtyChange={setCommentEdits} beforeApply={() => assertTableCommentTargetAvailable(commentTarget, useWorkspace.getState())} onApplied={result => { markStructureTarget(commentTarget, result.definitionVerified); if (!result.definitionVerified) useWorkspace.getState().notify(tableCommentZh.verificationFailed, true); }} onExecutionUncertain={message => { markStructureTarget(commentTarget, false); useWorkspace.getState().notify(message, true); }} onCleanupError={message => useWorkspace.getState().notify(message, true)} onClose={() => { setCommentTarget(null); setCommentEdits(false); }}/>}
    {foreignKeyTarget && <ForeignKeyPatchDialog target={foreignKeyTarget} focusName={foreignKeyDialog?.focusName} targetVersion={state.connectionVersions[foreignKeyTarget.connectionId] ?? 0} services={foreignKeyPatchServices} onDirtyChange={setForeignKeyEdits} beforeApply={targets => assertForeignKeyTargetsAvailable(targets ?? [foreignKeyTarget], useWorkspace.getState())} onApplied={result => { markStructureTarget(foreignKeyTarget, result.definitionVerified); if (!result.definitionVerified) useWorkspace.getState().notify(foreignKeyPatchZh.verificationFailed, true); }} onExecutionUncertain={message => { markStructureTarget(foreignKeyTarget, false); useWorkspace.getState().notify(message, true); }} onCleanupError={message => useWorkspace.getState().notify(message, true)} onClose={() => { setForeignKeyDialog(null); setForeignKeyEdits(false); }}/>}
    {sqliteObjectsOwner && <SqliteObjectsDialog scope={sqliteObjectsOwner.scope} targetVersion={sqliteObjectsOwner.version} action={sqliteObjectsOwner.action} sourceView={sqliteObjectsOwner.sourceView} viewSeed={sqliteObjectsOwner.viewSeed}
      onTargetChange={target => {
        if (sqliteObjectsOwnerRef.current !== sqliteObjectsOwner) return;
        if (!target) { sqliteObjectsTargetRef.current = null; return; }
        const scope = sqliteObjectsOwner.scope;
        if (target.connectionId !== scope.connectionId || target.database !== scope.database || target.kind !== scope.kind || sqliteObjectsOwner.action !== 'create' && scope.name !== undefined && target.name !== scope.name) return;
        sqliteObjectsTargetRef.current = { owner: sqliteObjectsOwner, target: structuredClone(target) };
      }}
      onDirtyChange={dirty => { if (sqliteObjectsOwnerRef.current === sqliteObjectsOwner) setSqliteObjectsEdits(dirty); }}
      onApplied={(result, version) => { const binding = sqliteObjectsTargetRef.current; if (sqliteObjectsOwnerRef.current !== sqliteObjectsOwner || binding?.owner !== sqliteObjectsOwner || version !== sqliteObjectsOwner.version || result.action !== sqliteObjectsOwner.action || JSON.stringify(result.target) !== JSON.stringify(binding.target)) return; finishSqliteObjects(result, version); }}
      onExecutionUncertain={(target, action) => { const binding = sqliteObjectsTargetRef.current; if (sqliteObjectsOwnerRef.current === sqliteObjectsOwner && binding?.owner === sqliteObjectsOwner && action === sqliteObjectsOwner.action && JSON.stringify(target) === JSON.stringify(binding.target)) invalidateSqliteObjects(target, sqliteObjectsOwner.version, action); }}
      onClose={() => { if (sqliteObjectsOwnerRef.current !== sqliteObjectsOwner) return; sqliteObjectsOwnerRef.current = null; sqliteObjectsTargetRef.current = null; setSqliteObjectsOwner(null); setSqliteObjectsEdits(false); }}/>}
    {sqliteMaintenanceOwner && <SqliteTableMaintenanceDialog target={sqliteMaintenanceOwner.target} targetVersion={sqliteMaintenanceOwner.version} action={sqliteMaintenanceOwner.action} onDirtyChange={dirty => { if (sqliteMaintenanceOwnerRef.current === sqliteMaintenanceOwner) setSqliteMaintenanceEdits(dirty); }} onApplied={(result, version) => { if (sqliteMaintenanceOwnerRef.current !== sqliteMaintenanceOwner || version !== sqliteMaintenanceOwner.version || result.action !== sqliteMaintenanceOwner.action || result.target.connectionId !== sqliteMaintenanceOwner.target.connectionId || result.target.database !== sqliteMaintenanceOwner.target.database || result.target.table !== sqliteMaintenanceOwner.target.table) return; finishSqliteTableMaintenance(result, version); }} onExecutionUncertain={action => { if (sqliteMaintenanceOwnerRef.current === sqliteMaintenanceOwner && action === sqliteMaintenanceOwner.action) invalidateSqliteTableMaintenance(sqliteMaintenanceOwner.target, sqliteMaintenanceOwner.version, action); }} onClose={() => { if (sqliteMaintenanceOwnerRef.current !== sqliteMaintenanceOwner) return; sqliteMaintenanceOwnerRef.current = null; setSqliteMaintenanceOwner(null); setSqliteMaintenanceEdits(false); }}/>}
    {sqliteRenameOwner && <SqliteTableRenameDialog target={sqliteRenameOwner.target} targetVersion={sqliteRenameOwner.version} onDirtyChange={dirty => { if (sqliteRenameOwnerRef.current === sqliteRenameOwner) setSqliteRenameEdits(dirty); }} onApplied={(result, version) => { if (sqliteRenameOwnerRef.current !== sqliteRenameOwner || version !== sqliteRenameOwner.version || result.target.connectionId !== sqliteRenameOwner.target.connectionId || result.target.database !== sqliteRenameOwner.target.database || result.target.table !== sqliteRenameOwner.target.table) return; void finishSqliteTableRename(result, version).catch(reason => useWorkspace.getState().notify(errorMessage(reason), true)); }} onExecutionUncertain={newName => { if (sqliteRenameOwnerRef.current === sqliteRenameOwner && invalidateSqliteRename(sqliteRenameOwner.target, sqliteRenameOwner.version, newName)) workbenchNavigation.retireTable({ ...sqliteRenameOwner.target, table: newName }); }} onClose={() => { if (sqliteRenameOwnerRef.current !== sqliteRenameOwner) return; sqliteRenameOwnerRef.current = null; setSqliteRenameOwner(null); setSqliteRenameEdits(false); }}/>}
    {sqliteRebuildOwner && <SqliteTableRebuildDialog target={sqliteRebuildOwner.target} targetVersion={sqliteRebuildOwner.version} onDirtyChange={dirty => { if (sqliteRebuildOwnerRef.current === sqliteRebuildOwner) setSqliteRebuildEdits(dirty); }} onApplied={(result, version) => { if (sqliteRebuildOwnerRef.current !== sqliteRebuildOwner || version !== sqliteRebuildOwner.version || result.target.connectionId !== sqliteRebuildOwner.target.connectionId || result.target.database !== sqliteRebuildOwner.target.database || result.target.table !== sqliteRebuildOwner.target.table) return; refreshSqliteRebuildTarget(result.target, version, result.outcome === 'committed' && result.fact.commitAcknowledged && result.definitionVerified === true); }} onExecutionUncertain={() => { if (sqliteRebuildOwnerRef.current === sqliteRebuildOwner) refreshSqliteRebuildTarget(sqliteRebuildOwner.target, sqliteRebuildOwner.version, false); }} onClose={() => { if (sqliteRebuildOwnerRef.current !== sqliteRebuildOwner) return; sqliteRebuildOwnerRef.current = null; setSqliteRebuildOwner(null); setSqliteRebuildEdits(false); }}/>}
    {sqliteColumnOwner && <SqliteColumnsDialog target={sqliteColumnOwner.target} focusName={sqliteColumnOwner.focusName} rename={sqliteColumnOwner.rename} targetVersion={sqliteColumnOwner.version} onDirtyChange={dirty => { if (sqliteColumnOwnerRef.current === sqliteColumnOwner) setSqliteColumnEdits(dirty); }} onApplied={(result, version) => { if (sqliteColumnOwnerRef.current !== sqliteColumnOwner || result.target.connectionId !== sqliteColumnOwner.target.connectionId || result.target.database !== sqliteColumnOwner.target.database || result.target.table !== sqliteColumnOwner.target.table) return; refreshSqliteColumnsTarget(result.target, version, result.outcome === 'committed' && result.fact.commitAcknowledged && result.definitionVerified === true); }} onExecutionUncertain={() => { if (sqliteColumnOwnerRef.current === sqliteColumnOwner) refreshSqliteColumnsTarget(sqliteColumnOwner.target, sqliteColumnOwner.version, false); }} onClose={() => { if (sqliteColumnOwnerRef.current !== sqliteColumnOwner) return; sqliteColumnOwnerRef.current = null; setSqliteColumnOwner(null); setSqliteColumnEdits(false); }}/>}
    {sqliteIndexOwner && <SqliteIndexesDialog target={sqliteIndexOwner.target} focusName={sqliteIndexOwner.focusName} targetVersion={sqliteIndexOwner.version} onDirtyChange={dirty => { if (sqliteIndexOwnerRef.current === sqliteIndexOwner) setSqliteIndexEdits(dirty); }} onApplied={(result, version) => { if (JSON.stringify(result.target) !== JSON.stringify(sqliteIndexOwner.target)) return; refreshSqliteIndexesTarget(result.target, version, result.outcome === 'committed' && result.fact.commitAcknowledged && result.definitionVerified === true); }} onExecutionUncertain={() => refreshSqliteIndexesTarget(sqliteIndexOwner.target, sqliteIndexOwner.version, false)} onClose={() => { if (sqliteIndexOwnerRef.current !== sqliteIndexOwner) return; sqliteIndexOwnerRef.current = null; setSqliteIndexOwner(null); setSqliteIndexEdits(false); }}/>}
    {indexTarget && <IndexPatchDialog target={indexTarget} focusName={indexDialog?.focusName} targetVersion={state.connectionVersions[indexTarget.connectionId] ?? 0} services={indexPatchServices} onDirtyChange={setIndexEdits} beforeApply={() => assertIndexTargetAvailable(indexTarget, useWorkspace.getState())} onApplied={result => { markStructureTarget(indexTarget, result.definitionVerified); if (!result.definitionVerified) useWorkspace.getState().notify(indexPatchZh.verificationFailed, true); }} onExecutionUncertain={message => { markStructureTarget(indexTarget, false); useWorkspace.getState().notify(message, true); }} onCleanupError={message => useWorkspace.getState().notify(message, true)} onClose={() => { setIndexDialog(null); setIndexEdits(false); }}/>} {structureSearch&&<StructureSearchDialog onSavedQueries={openSavedQuerySearch} onData={connectionId=>{setDataSearchConnection(connectionId);setStructureSearch(false);setDataSearch(true);}} onClose={()=>setStructureSearch(false)} onOpen={(connectionId,hit,definitionSearch)=>{setStructureSearch(false);
      const section = hit.kind === 'index' ? 'indexes' : hit.kind === 'view' ? 'definition'
        : ['primaryKey', 'foreignKey', 'uniqueKey', 'check'].includes(hit.kind) ? 'constraints' : 'columns';
      setDdl({connectionId,database:hit.database,object:{name:hit.object,kind:hit.parentKind},readOnly:true,definitionSearch,
        ...(hit.dialect==='postgresql'?{structureSearchFocus:{section,name:hit.name}}:hit.dialect==='sqlite'&&hit.kind==='index'?{sqliteIndex:hit.name}:{})});
    }}/>} {columnTarget && <ColumnPatchDialog target={columnTarget} focusName={columnDialog?.focusName} rename={columnDialog?.rename} targetVersion={state.connectionVersions[columnTarget.connectionId] ?? 0} services={columnPatchServices} onDirtyChange={setColumnEdits} beforeApply={() => assertColumnTargetAvailable(columnTarget, useWorkspace.getState())} onApplied={result => { markStructureTarget(columnTarget, result.definitionVerified); if (columnDialog?.rename && result.definitionVerified && (useWorkspace.getState().connectionVersions[columnTarget.connectionId] ?? 0) === columnDialog.version) refreshRenameDatabase(columnTarget); if (!result.definitionVerified) useWorkspace.getState().notify(columnPatchZh.verificationFailed, true); }} onExecutionUncertain={message => { markStructureTarget(columnTarget, false); useWorkspace.getState().notify(message, true); }} onCleanupError={message => useWorkspace.getState().notify(message, true)} onClose={() => { setColumnDialog(null); setColumnEdits(false); }}/>} {connectionOrganization && <ConnectionOrganizationDialog onClose={closeConnectionOrganization} onApplied={snapshot => state.setConnections(snapshot.connections)}/>} {connectionsTransfer && <ConnectionsTransferDialog onClose={closeConnectionsTransfer}/>} {connectionDialog && <ConnectionDialog profile={connectionDialog === 'new' ? undefined : connectionDialog} initialProfile={connectionDialog === 'new' ? connectionCopy ?? undefined : undefined} onClose={() => { setConnectionCopy(null); setConnectionDialog(null); }} onTransportChanged={state.invalidateConnection}/>} {newQuery && <NewQueryDialog onClose={closeNewQueryDialog} onViewApplied={refreshViews} onBuilderViewDirty={setTableCreateEdits}
      onSqliteViewApplied={finishSqliteObjects} onSqliteViewUncertain={(target, version) => invalidateSqliteObjects(target, version, 'create')}
      onPostgresViewCreated={(target, view, version, message) => finishNetworkTableCreate(target, view, version, message, false)}/>} {workspaceFileOpen && <OpenQueryFileDialog mode={workspaceFileOpen} onClose={() => setWorkspaceFileOpen(null)}/>} {queryTarget && <QueryTargetDialog draft={queryTarget} onClose={closeQueryTarget}/>} {history && <HistoryDialog initialSection={history.section} initialConnectionId={history.connectionId} insertion={historyInsertion} onClose={closeHistoryPanel}/>} {tasks && <TasksDialog onClose={() => setTasks(false)}/>} {schema && (schema.createView === 'routine' ? <PostgresCreateRoutineDialog
      key={JSON.stringify([schema.connectionId, schema.database, 'routine'])} target={schema}
      onDirtyChange={setTableCreateEdits} onClose={() => { setSchema(null); setTableCreateEdits(false); }}
      onCreated={(kind, name, version, message) => {
        const current = useWorkspace.getState();
        current.notify(message);
        if ((current.connectionVersions[schema.connectionId] ?? 0) !== version) return;
        refreshRenameDatabase({ connectionId: schema.connectionId, database: schema.database, table: name });
        setDdl({ connectionId: schema.connectionId, database: schema.database, object: { kind, name } });
      }}/> : schema.createView === 'sequence' ? <PostgresCreateSequenceDialog
      key={JSON.stringify([schema.connectionId, schema.database, 'sequence'])} target={schema}
      onDirtyChange={setTableCreateEdits} onClose={() => { setSchema(null); setTableCreateEdits(false); }}
      onCreated={(name, version, message) => {
        const current = useWorkspace.getState();
        current.notify(message);
        if ((current.connectionVersions[schema.connectionId] ?? 0) !== version) return;
        refreshRenameDatabase({ connectionId: schema.connectionId, database: schema.database, table: name });
        setDdl({ connectionId: schema.connectionId, database: schema.database, object: { kind: 'sequence', name } });
      }}/> : schema.stagedMysql ? <MysqlStagedTableDialog draft={schema.stagedMysql} onBusy={setTableCreateEdits}
      onClose={() => { setSchema(null); setTableCreateEdits(false); }} onPublished={result => {
        const workspace = useWorkspace.getState(), staged = schema.stagedMysql;
        if (!staged) return;
        consumeIncomingQuery(staged.snapshot);
        if ((workspace.connectionVersions[result.target.connectionId] ?? 0) === staged.version) refreshRenameDatabase(result.target);
      }}/> : schema.stagedSqlite ? <SqliteTableCreateDialog key={JSON.stringify([schema.connectionId, 'staged-table'])}
      connectionId={schema.connectionId} database={schema.database} initialDesign={schema.stagedSqlite.design}
      staged={schema.stagedSqlite} isParentCurrent={schema.stagedSqlite.current} onDirtyChange={setTableCreateEdits}
      onCreated={(result, version) => {
        finishSqliteTableCreate(result, version);
        if (schema.stagedSqlite) consumeIncomingQuery(schema.stagedSqlite.snapshot);
      }} onClose={() => { setSchema(null); setTableCreateEdits(false); }}/>
      : schema.copySqliteTable ? <SqliteTableCopyDialog key={JSON.stringify([schema.connectionId, schema.copySqliteTable])}
      connectionId={schema.connectionId} database={schema.database} copySource={schema.copySqliteTable}
      onDirtyChange={setTableCreateEdits} onCreated={finishSqliteTableCreate}
      onClose={() => { setSchema(null); setTableCreateEdits(false); }}/> : schema.stagedPostgres ? <PostgresTableCopyDialog key={JSON.stringify([schema.connectionId, schema.database, 'staged-table'])}
      target={schema} source={schema.stagedPostgres.label} staged={schema.stagedPostgres}
      onDirtyChange={setTableCreateEdits} onCreated={(table, version, message) => {
        finishNetworkTableCreate(schema, table, version, message);
        if (schema.stagedPostgres) consumeIncomingQuery(schema.stagedPostgres.snapshot);
      }} onClose={() => { setSchema(null); setTableCreateEdits(false); }}/>
      : schema.copyPostgresTable ? <PostgresTableCopyDialog key={JSON.stringify([schema.connectionId, schema.database, schema.copyPostgresTable])}
      target={{ connectionId: schema.connectionId, database: schema.database }} source={schema.copyPostgresTable}
      onDirtyChange={setTableCreateEdits} onCreated={(table, version, message) => finishNetworkTableCreate({ connectionId: schema.connectionId, database: schema.database }, table, version, message)}
      onClose={() => { setSchema(null); setTableCreateEdits(false); }}/> : schema.createView ? <PostgresCreateViewDialog key={JSON.stringify([schema.connectionId, schema.database, schema.createView])} kind={schema.createView}
      target={schema} viewSeed={schema.viewSeed} onDirtyChange={setTableCreateEdits}
      onCreated={(view, version, message) => finishNetworkTableCreate({ connectionId: schema.connectionId, database: schema.database }, view, version, message)}
      onClose={() => { setSchema(null); setTableCreateEdits(false); }}/> : !schema.table && connections.find(profile => profile.id === schema.connectionId)?.dialect === 'postgresql' ? <PostgresCreateTableDialog key={JSON.stringify([schema.connectionId, schema.database])} target={{ connectionId: schema.connectionId, database: schema.database ?? 'postgres' }} onDirtyChange={setTableCreateEdits} onCreated={(table, version, message) => finishNetworkTableCreate({ connectionId: schema.connectionId, database: schema.database ?? 'postgres' }, table, version, message)} onClose={() => { setSchema(null); setTableCreateEdits(false); }}/> : <SchemaDialog {...schema} onDirtyChange={setTableCreateEdits} onCreated={finishTableCreate} onSqliteCreated={finishSqliteTableCreate} onTransferred={(table, version, message) => finishNetworkTableCreate({ connectionId: schema.connectionId, database: schema.database }, table, version, message)} onClose={() => { setSchema(null); setTableCreateEdits(false); }} onApplied={() => setRefreshVersion(value => value + 1)}/>)} {ddl && (!ddl.object && !ddl.database && connections.find(profile => profile.id === ddl.connectionId)?.dialect === 'postgresql' ?
      <PostgresDatabaseManageDialog key={ddl.connectionId} connectionId={ddl.connectionId}
        initialDatabase={connections.filter(profile => profile.dialect === 'postgresql').find(profile => profile.id === ddl.connectionId)?.database || 'postgres'}
        onDirtyChange={setDatabaseCreateEdits} beforeApply={beforePostgresDatabaseManage} onResult={finishPostgresDatabaseManage}
        onClose={() => { setDdl(null); setDatabaseCreateEdits(false); }}/> : !ddl.object && ddl.database && connections.find(profile => profile.id === ddl.connectionId)?.dialect === 'postgresql' ?
      ddl.management === 'storage' ? <PostgresStorageDialog key={JSON.stringify([ddl.connectionId, ddl.database])}
        target={{ connectionId: ddl.connectionId, database: ddl.database }} onClose={() => setDdl(null)}/> :
      ddl.management === 'extensions' ? <PostgresExtensionManageDialog key={JSON.stringify([ddl.connectionId, ddl.database])}
        target={{ connectionId: ddl.connectionId, database: ddl.database }} onDirtyChange={setDatabaseCreateEdits}
        onResult={(target, version, message, unknown) => {
          const workspace = useWorkspace.getState();
          workspace.notify(message, unknown);
          if ((workspace.connectionVersions[target.connectionId] ?? 0) === version) refreshRenameDatabase({ ...target, table: '' });
        }} onClose={() => { setDdl(null); setDatabaseCreateEdits(false); }}/> :
      <PostgresSchemaManageDialog key={JSON.stringify([ddl.connectionId, ddl.database])} target={{ connectionId: ddl.connectionId, database: ddl.database }}
        onDirtyChange={setDatabaseCreateEdits} beforeApply={beforePostgresSchemaManage} onResult={finishPostgresSchemaManage}
        onClose={() => { setDdl(null); setDatabaseCreateEdits(false); }}/> : ddl.object && ddl.definitionSearch?.dialect !== 'postgresql' && connections.find(profile => profile.id === ddl.connectionId)?.dialect === 'postgresql' ? ddl.object.kind === 'function' || ddl.object.kind === 'procedure' ? <PostgresRoutineDialog
      key={JSON.stringify([ddl.connectionId, ddl.database, ddl.object.kind, ddl.object.name])}
      target={{ connectionId: ddl.connectionId, database: ddl.database ?? 'postgres', kind: ddl.object.kind, name: ddl.object.name }}
      readOnly={ddl.readOnly} onDirtyChange={setColumnEdits}
      onManaged={(action, name, version, message) => {
        const current = useWorkspace.getState();
        current.notify(message);
        if ((current.connectionVersions[ddl.connectionId] ?? 0) !== version) return;
        refreshRenameDatabase({ connectionId: ddl.connectionId, database: ddl.database ?? 'postgres', table: name });
        if (action === 'rename' && ddl.object) setDdl({ ...ddl, object: { ...ddl.object, name } });
        if (action === 'drop' || action === 'owner') setDdl(null);
      }}
      onClose={() => setDdl(null)}/> : ddl.object.kind === 'sequence' ? <PostgresSequenceDialog
      key={JSON.stringify([ddl.connectionId, ddl.database, ddl.object.name])}
      target={{ connectionId: ddl.connectionId, database: ddl.database ?? 'postgres', table: ddl.object.name }}
      readOnly={ddl.readOnly} onDirtyChange={setColumnEdits}
      onManaged={(action, name, version, message) => {
        const current = useWorkspace.getState();
        current.notify(message);
        if ((current.connectionVersions[ddl.connectionId] ?? 0) !== version) return;
        refreshRenameDatabase({ connectionId: ddl.connectionId, database: ddl.database ?? 'postgres', table: name });
        if (action === 'rename') setDdl({ ...ddl, object: { kind: 'sequence', name } });
        if (action === 'drop' || action === 'owner') setDdl(null);
      }}
      onClose={() => setDdl(null)}/> : <PostgresStructureDialog key={JSON.stringify([ddl.connectionId, ddl.database, ddl.object.name])} target={{ connectionId: ddl.connectionId, database: ddl.database ?? 'postgres', table: ddl.object.name }} readOnly={ddl.readOnly} searchFocus={ddl.structureSearchFocus} onDirtyChange={setColumnEdits} onEdited={(target, message, unknown, version) => {
        finishPostgresColumnEdit(target, message, unknown, version);
        if (ddl.structureSearchFocus?.rename && !unknown && (useWorkspace.getState().connectionVersions[target.connectionId] ?? 0) === version) refreshRenameDatabase(target);
      }} beforeTableManage={beforePostgresTableManage} onPartitionChanged={finishPostgresPartitionManage} onManaged={finishPostgresRelationManage} onClose={() => setDdl(null)} onViewCopied={(view, version, message) => finishNetworkTableCreate({
        connectionId: ddl.connectionId, database: ddl.database ?? 'postgres',
      }, view, version, message, false)}/> : <DdlDialog {...ddl} onViewRenamed={(before, after, verified) => {
        if (!ddl.database) return;
        const target = { connectionId: ddl.connectionId, database: ddl.database };
        markStructureTarget({ ...target, table: before }, false);
        markStructureTarget({ ...target, table: after }, false);
        if (verified) workbenchNavigation.retireObject({ ...target, kind: 'view', name: before });
      }} onDirtyChange={setDatabaseCreateEdits} onClose={() => { setDdl(null); setDatabaseCreateEdits(false); }} onApplied={() => setRefreshVersion(value => value + 1)}/>)} {transfer && <TransferDialog {...transfer} onClose={() => setTransfer(null)}/>}{importNewTable && <ImportNewTableDialog {...importNewTable} onSqliteCreated={finishSqliteImportNewTableCreate} onPostgresCreated={(table, version, message) => finishNetworkTableCreate(importNewTable, table, version, message, false)} onCreated={finishTableCreate} onDirtyChange={setImportNewTableEdits} onClose={() => { setImportNewTable(null); setImportNewTableEdits(false); }}/>}
    {objectPicker && <ObjectDatabasePicker connections={connections} preferredConnectionId={state.selection?.connectionId} onClose={() => setObjectPicker(null)} onOpen={(connectionId, database) => openObjectBrowser(objectPicker, { connectionId, database })}/>}
    {editorIndentPreferences && <EditorIndentPreferencesDialog onClose={() => { workbenchNavigation.invalidate(); setEditorIndentPreferences(false); }}/>}
    {navigationHelp && <Modal title={navigationHelp === 'usage' ? navigationZh.helpTitle : navigationZh.shortcutsTitle} onClose={() => setNavigationHelp(null)}><div className="modal-content">{navigationHelp === 'usage' ? navigationZh.help.map(line => <p key={line}>{line}</p>) : <table><tbody>{navigationZh.shortcuts.map(([label, keys]) => <tr key={label}><td>{label}</td><td><kbd>{keys}</kbd></td></tr>)}</tbody></table>}</div></Modal>}
    {explainSnapshot && <ExplainSnapshotDialog onClose={closeExplainSnapshot}/>}
    {tableTool?.kind === 'transfer' && renderComparedTransfer(tableTool.draft, closeTableTool, true)}
    {tableTool?.kind === 'structure' && renderStructureWorkspace(tableTool.family, closeTableTool, undefined, tableTool.pair)}
    {serverDialect && <ServerDataCompareDialog dialect={serverDialect} initialPair={selectedData?.pair} allowBatch
      renderStructure={renderComparedStructure} renderTransfer={renderComparedTransfer} connections={connections.filter(profile => !profile.pendingFiles?.length &&
        (serverDialect === 'postgres' ? profile.dialect === 'postgresql' : profile.dialect === 'mysql' || profile.dialect === 'mariadb'))}
      onClose={selectedData ? closeTableTool : () => setServerDataCompare(undefined)}/>}
    {(sqliteDataCompare || selectedData?.family === 'sqlite') && <SqliteDataCompareDialog initialPair={selectedData?.pair} allowBatch
      renderStructure={renderComparedStructure} renderTransfer={renderComparedTransfer}
      connections={connections.filter(profile => profile.dialect === 'sqlite' && !!profile.sqlite.filePath && !profile.pendingFiles?.length)}
      onClose={selectedData ? closeTableTool : () => setSqliteDataCompare(false)}/>}
    {(sqliteNetworkDataCompare || selectedNetwork) && <SqliteNetworkCompareDialog initialPair={selectedNetwork?.scope} startStructure={selectedNetwork?.action === 'structure'}
      connections={connections} renderTransfer={renderComparedTransfer} renderNetworkStructure={renderSqliteNetworkStructure}
      onClose={selectedNetwork ? closeTableTool : () => setSqliteNetworkDataCompare(false)}/>}
    {sqliteStructureCompare && renderStructureWorkspace('sqlite', () => setSqliteStructureCompare(false))}
    {sqliteTableTransfer && <SqliteTableTransferDialog renderStructure={renderComparedStructure}
      connections={connections.filter((profile): profile is SqliteConnectionProfile => profile.dialect === 'sqlite' && !!profile.sqlite.filePath && !profile.pendingFiles?.length)}
      versions={state.connectionVersions} onCommitted={finishSqliteImportNewTableCreate} onClose={() => setSqliteTableTransfer(false)}/>}
    {mysqlDataTransfer && <MysqlDataTransferDialog renderStructure={renderComparedStructure} connections={networkConnections.filter(profile => !profile.pendingFiles?.length)}
      onRefresh={id => setConnectionRefreshVersions(current => ({ ...current, [id]: (current[id] ?? 0) + 1 }))} onClose={() => setMysqlDataTransfer(false)}/>}
    {crossPurpose && <PostgresMysqlTransferDialog purpose={crossPurpose} initialPair={selectedCross?.pair}
      onContinueToTransfer={() => setCrossEngineWorkspace('transfer')}
      postgres={connections.filter(profile => profile.dialect === 'postgresql' && !profile.pendingFiles?.length)}
      mysql={networkConnections.filter(profile => !profile.pendingFiles?.length)} onClose={() => { setCrossEngineWorkspace(undefined); if (selectedCross) closeTableTool(); }}
      onBusy={setPostgresMysqlTransferBusy} onCommitted={id => setConnectionRefreshVersions(current => ({ ...current, [id]: (current[id] ?? 0) + 1 }))}/>}
    {stagedNetwork && <ResultInsertDialog fixed={stagedNetwork.fixed} intent={stagedNetwork.intent}
      onActivity={delta => setStagedNetworkBusy(delta === 1)}
      onCommitted={result => { stagedNetwork.committed = result.target; }}
      onCleanupError={message => useWorkspace.getState().notify(message, true)}
      onClose={() => closeStagedNetworkTransfer(stagedNetwork)}/>}
    {stagedDraftChoice && <StagedDraftTransferDialog source={stagedDraftChoice} direct={stagedDraftChoice.direct} connections={connections}
      onOpen={(target, current) => openStagedDraftTarget(stagedDraftChoice, target, current)}
      onCreate={(target, dialect) => openStagedTable(stagedDraftChoice, target, dialect)}
      onClose={() => setStagedDraftChoice(undefined)}/>}
    {postgresStructureCompare && renderStructureWorkspace('postgresql', () => setPostgresStructureCompare(false))}
    {postgresTableTransfer && <PostgresTableTransferDialog renderStructure={renderComparedStructure} connections={connections.filter(profile => profile.dialect === 'postgresql' && !profile.pendingFiles?.length)}
      onCreated={id => setConnectionRefreshVersions(current => ({ ...current, [id]: (current[id] ?? 0) + 1 }))}
      onDirtyChange={setPostgresTableTransferBusy} onClose={() => setPostgresTableTransfer(false)}/>}
    {mysqlDatabaseBackup && <MysqlDatabaseBackupDialog connections={networkConnections.filter(profile => !profile.pendingFiles?.length)}
      onClose={() => setMysqlDatabaseBackup(false)}/>}
    {mysqlSqlFile && <MysqlSqlFileDialog connections={networkConnections.filter(profile => !profile.pendingFiles?.length)}
      onRefresh={id => setConnectionRefreshVersions(current => ({ ...current, [id]: (current[id] ?? 0) + 1 }))}
      onClose={() => setMysqlSqlFile(false)}/>}
    {backupArchive && <DatabaseBackupArchiveDialog connections={networkConnections.filter(profile => !profile.pendingFiles?.length)} onClose={() => setBackupArchive(false)}
      onRefresh={id => setConnectionRefreshVersions(current => ({ ...current, [id]: (current[id] ?? 0) + 1 }))}/>}
    {postgresBackup && <PostgresTableBackupDialog connections={connections.filter(profile => profile.dialect === 'postgresql' && !profile.pendingFiles?.length)} onClose={() => setPostgresBackup(false)}/>}
    {postgresDatabaseBackup && <PostgresDatabaseBackupDialog connections={connections.filter(profile => profile.dialect === 'postgresql' && !profile.pendingFiles?.length)} onClose={() => setPostgresDatabaseBackup(false)}/>}
    {postgresArchive && <PostgresArchiveDialog onClose={() => setPostgresArchive(false)} paused={!!postgresArchiveRestore}
      onRestore={connections.some(profile => profile.dialect === 'postgresql' && !profile.pendingFiles?.length) ? setPostgresArchiveRestore : undefined}/>}
    {(postgresSqlFile || postgresArchiveRestore) && <PostgresSqlFileDialog archive={postgresArchiveRestore}
      connections={connections.filter(profile => profile.dialect === 'postgresql' && !profile.pendingFiles?.length)}
      onDatabaseCreated={id => setConnectionRefreshVersions(current => ({ ...current, [id]: (current[id] ?? 0) + 1 }))}
      onClose={() => { setPostgresSqlFile(false); setPostgresArchiveRestore(undefined); }}/>}
    {resultSnapshot && <GridZoomProvider><QueryResultSnapshotDialog onClose={closeResultSnapshot}/></GridZoomProvider>}
    {routineInvocationTarget && <RoutineInvocationDialog target={routineInvocationTarget} onClose={() => closeRoutineInvocation(routineInvocationTarget)} onOpenGeneratedQuery={sql => finishRoutineInvocation(routineInvocationTarget, sql)}/>}
    {tabSearch && <OpenTabSearchDialog key={tabSearch.id} registry={tabSearch.registry} onClose={() => closeTabSearch(tabSearch)} onActivate={entry => activateSearchedTab(tabSearch, entry)}/>}
    {retainedList && <RetainedQueriesDialog key={retainedList} ownerId={retainedList} entries={retainedQueries.list(state)} connections={connections}
      atCapacity={settings.tabs.length >= 100} onClose={() => closeRetainedList(retainedList)} onOpen={entry => restoreFromRetainedList(retainedList, entry)}/>}
    {queryTabRename && <QueryTabRenameDialog key={queryTabRename.id} owner={queryTabRename.id} title={queryTabRename.title}
      onClose={() => closeQueryTabRename(queryTabRename)} onRename={title => renameQueryTab(queryTabRename, title)}/>}
    {editorFontPreferences && <EditorFontPreferencesDialog onClose={closeEditorFontPreferences}/>}
    {externalEditorPreferences && <ExternalSqlEditorDialog onClose={() => { workbenchNavigation.invalidate(); setExternalEditorPreferences(false); }}/>}
    {sqlFormatPreferences && <Modal title={sqlFormattingZh.preferences} onClose={() => { workbenchNavigation.invalidate(); setSqlFormatPreferences(false); }}><div className="modal-content"><SqlKeywordCasePreferences standalone/></div></Modal>}
    {preferences && <Modal title={zh.app.text009} onClose={() => setPreferences(false)}><div className="modal-content form-grid"><Field label={zh.app.text019}><select value={settings.theme} onChange={event => state.updateSettings({ theme: event.target.value as 'dark' | 'light' })}><option value="dark">{zh.common.dark}</option><option value="light">{zh.common.light}</option></select></Field><Field label={zh.app.text020}><input type="number" min="1" max="100000" value={settings.resultLimit} onChange={event => state.updateSettings({ resultLimit: Math.max(1, Math.min(100000, Number(event.target.value))) })}/></Field><Field label={zh.app.text021}><select value={settings.pageSize} onChange={event => state.updateSettings({ pageSize: Number(event.target.value) })}>{[50, 100, 200, 500, 1000].map(size => <option key={size}>{size}</option>)}</select></Field><Field label={zh.app.text022}><input type="number" min="180" max="600" value={settings.sidebarWidth} onChange={event => state.updateSettings({ sidebarWidth: Math.max(180, Math.min(600, Number(event.target.value))) })}/></Field><SqlKeywordCasePreferences/><DataTypeColorPreferences enabled={settings.dataTypeColors === true} onChange={enabled => state.updateSettings({ dataTypeColors: enabled })}/><EncryptionStatus available={encryptionAvailable} busy={checkingEncryption} error={encryptionError} onCheck={checkEncryption}/><ErrorBox message={runtimeError}/></div><footer className="modal-footer"><span className="grow"/><button className="primary" onClick={() => setPreferences(false)}>{zh.common.done}</button></footer></Modal>}
    {about && <Modal title={zh.app.text010} onClose={() => setAbout(false)}><div className="modal-content about-content"><Brand/><span className="tag">{zh.app.text027}{version}</span><p className="muted">{zh.app.text028}</p><p className="muted small">{zh.app.text029}</p></div></Modal>}
  </div>;
}

/** 自主绘制的方舟图形标识，不依赖远程图片或第三方产品素材。 */
function Brand() { return <span className="brand"><svg aria-hidden="true" width="25" height="25" viewBox="0 0 28 28" fill="none"><path d="M4 7L14 2L24 7V19L14 25L4 19V7Z" fill="currentColor" opacity=".16"/><path d="M5 8L14 3L23 8M5 8V18L14 24M5 8L14 13M23 8V18L14 24M23 8L14 13M14 13V24M9.5 5.5L18.5 10.5M5 13L14 18L23 13" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg><strong>{productName}</strong></span>; }

/** 无标签时展示真实可用的入口，首次使用不创建演示连接或假数据。 */
function Welcome({ onConnect, onQuery, onHistory }: { onConnect: () => void; onQuery: () => void; onHistory: () => void }) {
  const connections = useWorkspace(state => state.connections);
  return <div className="welcome"><div className="welcome-inner"><div className="welcome-kicker"><span className="status-dot"/>{zh.app.text030}</div><h1>{zh.app.text031}<br/><span>{zh.app.text032}</span></h1><div className="welcome-actions"><button className="primary" onClick={onConnect}><Plus size={16}/>{zh.common.newConnection}<ArrowRight size={16}/></button><button onClick={onQuery} disabled={!connections.length}><TerminalSquare size={16}/>{zh.app.text035}</button></div><div className="welcome-divider"/><div className="welcome-columns"><section><h2>{zh.app.text036}</h2><button className="welcome-link" onClick={onConnect}><span className="welcome-link-icon"><Database size={18}/></span><span><strong>{zh.app.text037}</strong></span><ArrowRight size={15}/></button><button className="welcome-link" disabled={!connections.length} onClick={onQuery}><span className="welcome-link-icon purple"><FileCode2 size={18}/></span><span><strong>{zh.app.text039}</strong></span><ArrowRight size={15}/></button><button className="welcome-link" onClick={onHistory}><span className="welcome-link-icon blue"><History size={18}/></span><span><strong>{zh.app.text041}</strong></span><ArrowRight size={15}/></button></section><section className="welcome-shortcuts"><h2>{zh.app.text043}</h2><div><span>{zh.common.newQuery}</span><kbd>Ctrl / ⌘ T</kbd></div><div><span>{zh.common.executeSql}</span><kbd>Ctrl / ⌘ ↵</kbd></div><div><span>{zh.app.text044}</span><kbd>Ctrl / ⌘ S</kbd></div><div><span>{zh.app.text045}</span><kbd>Ctrl / ⌘ W</kbd></div></section></div><div className="welcome-footnote"><span>{zh.app.text047}</span><span>MySQL / MariaDB / SQLite</span><span>{zh.app.text048}</span></div></div><div className="welcome-decoration" aria-hidden="true"><div/><div/><div/></div></div>;
}

/** 新查询明确绑定连接及默认数据库；同名数据库不跨连接混用。 */
export function NewQueryDialog({ onClose, onViewApplied, onBuilderViewDirty, onSqliteViewApplied, onSqliteViewUncertain, onPostgresViewCreated }: {
  onClose(): void;
  onViewApplied?(): void;
  onBuilderViewDirty(dirty: boolean): void;
  onSqliteViewApplied(outcome: SqliteObjectsOutcome, version: number): void;
  onSqliteViewUncertain(target: SqliteObjectsTarget, version: number): void;
  onPostgresViewCreated(target: { connectionId: string; database: string }, view: string, version: number, message: string): void;
}) {
  const connections = useWorkspace(state => state.connections); const selection = useWorkspace(state => state.selection); const activeTab = useWorkspace(state => state.settings.tabs.find(tab => tab.id === state.settings.activeTabId));
  const initial = newQueryContext(selection, activeTab, connections[0]?.id ?? '');
  const [connectionId, setConnectionId] = useState(initial.connectionId);
  const dialect = connections.find(profile => profile.id === connectionId)?.dialect, sqlite = dialect === 'sqlite';
  const [database, setDatabase] = useState(connections.find(profile => profile.id === initial.connectionId)?.dialect === 'sqlite' ? 'main' : initial.database ?? ''); const [databases, setDatabases] = useState<string[]>([]); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const [builderScope, setBuilderScope] = useState<{ connectionId: string; database: string; dialect: typeof dialect }>();
  const canBuild = sqlite || dialect === 'mysql' || dialect === 'mariadb' || dialect === 'postgresql';
  const builderReady = canBuild && !busy && (sqlite || (dialect === 'postgresql' ? !!database : completionIdentifier(database)));
  useEffect(() => {
    let alive=true;setDatabases([]);if(!connectionId)return;setBusy(true);
    // 复用原有建连结果，不新增能力探测SQL；旧连接修订的迟到结果不能填充新草稿。
    const revision=useWorkspace.getState().connectionVersions[connectionId]??0,ticket=completionServerFacts.begin(connectionId,revision);
    // 原修订的已完成建连事实供首次执行前补全复用；目录和界面动作另受窗口生命周期限制。
    const sameRevision=()=>(useWorkspace.getState().connectionVersions[connectionId]??0)===revision,current=()=>alive&&sameRevision();
    void invoke('connections.open',{id:connectionId}).then(status=>{
      if(!sameRevision()){completionServerFacts.fail(ticket);return;}
      completionServerFacts.complete(ticket,status);
      if(!alive)return;
      return invoke('metadata.databases',{connectionId});
    }).then(items=>{if(current()&&items!==undefined)setDatabases(items);}).catch(reason=>{completionServerFacts.fail(ticket);if(current())setError(errorMessage(reason));}).finally(()=>{if(alive)setBusy(false);});
    // 关闭撤销后续目录和界面动作；在途建连仍按原ticket落定，不新增请求或覆盖新ticket。
    return()=>{alive=false;};
  },[connectionId]);
  if (builderScope) {
    const onBack = () => setBuilderScope(undefined);
    if (builderScope.dialect === 'sqlite') return <SqliteQueryBuilderDialog connectionId={builderScope.connectionId} onBack={onBack} onClose={onClose}
      onViewDirty={onBuilderViewDirty} onViewApplied={onSqliteViewApplied} onViewUncertain={onSqliteViewUncertain}/>;
    if (builderScope.dialect === 'postgresql') return <PostgresQueryBuilderDialog connectionId={builderScope.connectionId}
      database={builderScope.database} onBack={onBack} onClose={onClose}
      onViewDirty={onBuilderViewDirty} onViewCreated={onPostgresViewCreated}/>;
    return <QueryJoinStartDialog connectionId={builderScope.connectionId} database={builderScope.database}
      onViewApplied={onViewApplied} onBack={onBack} onClose={onClose}/>;
  }
  return <Modal title={zh.common.newQuery} onClose={onClose}><form onSubmit={event => { event.preventDefault(); if (connectionId) { useWorkspace.getState().openTab({ kind: 'query', title: zh.common.unnamedQuery, connectionId, database: sqlite ? 'main' : database || undefined, ...(sqlite ? { databaseContext: { state: 'known' as const, database: 'main' } } : {}), sql: '' }); onClose(); } }}>
    <div className="modal-content form-grid"><Field label={zh.app.text049} full><select value={connectionId} onChange={event => { setConnectionId(event.target.value); setDatabase(connections.find(profile => profile.id === event.target.value)?.dialect === 'sqlite' ? 'main' : ''); setError(''); }}>{connections.map(profile => <option value={profile.id} key={profile.id}>{profile.name}</option>)}</select></Field><Field label={zh.app.text050} full><input list="query-databases" readOnly={sqlite} value={sqlite ? 'main' : database} onChange={event => { if (!sqlite) setDatabase(event.target.value); }} placeholder={busy ? zh.app.text051 : zh.app.text052}/><datalist id="query-databases">{databases.map(name => <option key={name} value={name}/>)}</datalist></Field><ErrorBox message={error}/></div>
    <footer className="modal-footer"><span className="grow"/>
      {canBuild && <button type="button" disabled={!builderReady} title={builderReady || sqlite ? undefined : joinText.builderRequireDatabase}
        onClick={() => { if (builderReady) setBuilderScope({ connectionId, database: sqlite ? 'main' : database, dialect }); }}>{joinText.builderEntry}</button>}
      <button type="button" onClick={onClose}>{zh.common.cancel}</button><button className="primary" type="submit" disabled={!connectionId}>{zh.app.text053}<ArrowRight size={14}/></button>
    </footer></form></Modal>;
}
