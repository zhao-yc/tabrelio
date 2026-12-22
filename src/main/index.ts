import { mysqlQueryStatusReportSchema } from '../shared/mysqlQueryStatus';
import { listExcelWorkbookSource } from '../engine/excelFiles';
import { TableReadFailure } from '../shared/tableReadStatements';
import { csvRangeOption } from '../shared/csvImport';
import { inspectPostgresRecordImportSource } from '../engine/postgres/recordImportFile';
import { postgresImportColumnOrder, postgresImportFileRecords, type PostgresImportFile, type PostgresImportSource } from '../engine/postgres/importSource';
import { mysqlDatabaseBackupTitle, mysqlDatabaseBackupPathMatches, mysqlDumpToolTitle, type MysqlDatabaseBackupChooseInput } from '../shared/mysqlDatabaseBackup';
import { inspectMysqlDumpTool, type MysqlDumpTool } from '../engine/mysqlDumpTool';
import { mysqlSqlFileTitle, type MysqlSqlFileChooseInput } from '../shared/mysqlSqlFile';
import { inspectMysqlSqlFile, type MysqlSqlFileSource } from '../engine/mysqlSqlFile';
import { inspectMysqlRestoreSql } from '../engine/mysqlSqlFileInspection';
import type { PostgresBatchSyncPreview, PostgresBatchSyncPreviewInput } from '../shared/postgresBatchSync';
import type { MysqlBatchSyncPreviewInput } from '../shared/mysqlBatchSync';
import { requireBatchSyncSelection, type BatchSyncApplyInput } from '../shared/dataCompareBatchSync';
import { crossEngineSyncPreviewExpired, dataSyncSqlReviewZh, type DataSyncSqlReviewInput } from '../shared/dataSyncSqlReview';
import { dataSyncSqlReviewText, type DataSyncSqlReviewGroup } from '../shared/dataSyncSqlReviewText';
import { createBatchSyncReceipt, createDataSyncReceipt, crossEngineSyncReceiptOutcome, dataSyncReceiptMessage, dataSyncReceiptStatus, syncReceiptCount,
  type DataSyncReceipt, type DataSyncReceiptOutcome } from '../shared/dataSyncReceipt';
import { advanceMysqlTransferReceipt, dataTransferReceiptSchema, dataTransferReceiptZh, dataTransferTaskStatus, finishDataTransferReceipt,
  interruptedDataTransferReceipt, mysqlDataTransferCheckpointSchema, settleSqliteTransferReceipt,
  type DataTransferReceipt, type MysqlDataTransferCheckpoint } from '../shared/dataTransferReceipt';
import { createCrossEngineStructureReceipt, createPostgresStructureReceipt, isPostgresStructureSyncCommand, mergeStructureSyncProgress, settlePostgresStructureReceipt,
  settleCrossEngineStructureReceipt, settleStructureSyncReceipt, structureSyncProgressSchema, structureSyncReceiptSchema,
  structureSyncReceiptZh, structureSyncTaskStatus, type PostgresStructureApplyInput, type StructureSyncReceipt } from '../shared/structureSyncReceipt';
import { mysqlDataCompareZh, mysqlDataSyncZh } from '../shared/mysqlDataCompare';
import { postgresDataCompareZh, postgresDataSyncZh, postgresDataSyncLimits,
  type PostgresDataCompareInput, type PostgresDataSyncApplyInput, type PostgresDataSyncPreview, type PostgresDataSyncPreviewInput } from '../shared/postgresDataCompare';
import type { SqliteBatchSyncPreview, SqliteBatchSyncPreviewInput } from '../shared/sqliteBatchSync';
import { buildSqliteSyncClaim, selectSqliteBatchSyncClaim, sqliteSyncFieldLayout, sqliteSyncSelectionStamp, type buildSqliteBatchSync, type SqliteSyncEvidence } from './sqliteDataSync';
import { batchSyncRequestStamp, captureBatchSyncSelection } from '../engine/batchSyncRetainedSelection';
import { captureDataCompareSelection, dataCompareSelectionStamp, restoreDataCompareSelection } from '../engine/dataCompareSelectionEvidence';
import type { SqliteEditClaim } from './sqliteTableEdit';
import { sqliteDataCompareLimits, sqliteDataCompareZh, sqliteDataSyncLimits, sqliteDataSyncZh, type SqliteDataCompareInput,
  type SqliteDataCompareOutput, type SqliteDataSyncPreviewInput } from '../shared/sqliteDataCompare';
import { sqliteNetworkUsesLookup, type SqliteNetworkCompareInput, type SqliteNetworkCompareKey } from '../shared/sqliteNetworkCompare';
import { mappedKeyNames } from '../shared/dataCompareMapping';
import { sqliteNetworkIndexCatalogueSchema, sqliteNetworkStructureCatalogueSchema, type SqliteNetworkStructureInspectInput } from '../shared/sqliteNetworkStructure';
import { sameConnectionFamily } from '../shared/connectionDialect';
import { postgresTableExportExtension, type PostgresImportKey, type PostgresSqliteImportPreviewInput, type PostgresTableImportCheckInput, type PostgresTableImportChooseInput } from '../shared/postgresTable';
import { createSqlitePostgresSpool, type SqlitePostgresPreview } from './sqlitePostgresImport';
import { sqlitePostgresImportOptions, type PostgresSqliteImportSource } from '../engine/postgres/sqliteImportSnapshot';
import { sqlitePostgresCreateConfirmation, type SqlitePostgresCreateApply, type SqlitePostgresCreateInput,
  type SqlitePostgresCreatePreview } from '../shared/sqlitePostgresTableCreate';
import type { SqliteMysqlCreateApply, SqliteMysqlCreateInput, SqliteMysqlCreateOutcome } from '../shared/sqliteMysqlTableCreate';
import type { PostgresCreateTableApply, PostgresCreateTableOutcome, PostgresCreateTablePreview } from '../shared/postgresCreateTable';
import type { SqliteMysqlSnapshot } from '../engine/sqliteMysqlTransferRows';
import type { CrossEngineStructureBatchApplyInput, CrossEngineStructureExportInput, CrossEngineSyncPreviewInput,
  SqliteMysqlTransferPreviewInput } from '../shared/postgresMysqlTransfer';
import type { CrossEngineStructureBatchResult } from '../shared/crossEngineStructureCompare';
import { inspectPostgresCopySource, preflightPostgresCopySource } from '../engine/postgres/copyImportFile';
import { inspectPostgresRestoreSql, inspectPostgresSqlFile, type PostgresSqlFileSource } from '../engine/postgres/sqlFile';
import { postgresSqlFileTitle, type PostgresSqlFileChooseInput, type PostgresSqlFileResult } from '../shared/postgresSqlFile';
import type { PostgresRestoreTargetFacts } from '../engine/postgres/restoreTarget';
import { isPostgresCustomArchiveDestination, postgresCustomArchiveExtensions, postgresDatabaseBackupPickToolTitle,
  postgresDatabaseBackupTitle, type PostgresDatabaseBackupChooseInput } from '../shared/postgresDatabaseBackup';
import { inspectPostgresNativeTool, type PostgresNativeTool } from '../engine/postgres/nativeTool';
import { postgresArchiveOpenTitle, postgresArchiveSaveTitle, postgresArchiveToolTitle } from '../shared/postgresArchive';
import { PostgresArchiveFiles } from './postgresArchiveFiles';
import type { SqliteDraftRestored } from '../shared/sqliteTableDraft';
import { SqliteTableDraftFiles, bindSqliteTableDraft, assertSqliteTableDraftBinding } from './sqliteTableDraftFiles';
import { tableDraftEndpointKey } from './tableDraftBinding';
import { objectDefinitionInputSchema, assertObjectDefinitionOutput } from '../shared/objectDefinition';
import { SqliteTablePresetMain, type SqlitePresetCommand } from './sqliteTablePresetMain';
import { SqliteTableLayoutMain, TableLayoutMain } from './sqliteTableLayoutMain';
import { postgresLayoutSchemas } from '../shared/sqliteTableLayout';
import { SqliteObjectsMain } from './sqliteObjectsMain';
import { sqliteObjectsFactMessage } from '../shared/sqliteObjectsFact';
import { SqliteTableMaintenanceMain } from './sqliteTableMaintenanceMain';
import { sqliteTableMaintenanceFactMessage } from '../shared/sqliteTableMaintenanceFact';
import { SqliteTableRenameMain } from './sqliteTableRenameMain';
import { sqliteTableRenameFactMessage } from '../shared/sqliteTableRenameFact';
import { TableFilteredDeleteOwners } from './tableFilteredDeleteOwners';
import { routineInvocationZh as routineInvocationMessages } from '../shared/routineInvocation.zh-CN';
import { mergeTableFilteredDeleteProgress } from './tableFilteredDeleteProgress';
import type { TableFilteredDeletePreviewInput, TableFilteredDeleteApplyInput, TableFilteredDeleteProgress } from '../shared/tableFilteredDelete';
import { readBinaryCellFile, writeBinaryCellFile, writeOwnedLocalFile, writeTextCellFile } from './binaryCellFiles';
import { convertSqliteJsonbCell } from './sqliteJsonb';
import { privateAtomicFileIO } from '../engine/atomicFile';
import { dataCompareBatchReportFormat, dataCompareExtractFormat, dataCompareReportBytes, dataCompareReportZh, encodeDataCompareReport, transferDataCompareReportVersion } from '../shared/dataCompareReport';
import { crossEngineCompareReportZh } from '../shared/crossEngineCompareReport';
import { crossEngineStructureReportZh } from '../shared/crossEngineStructureReport';
import { CrossEngineStructureReports } from './crossEngineStructureReports';
import { CrossEngineSyncPreviews } from './crossEngineSyncPreviews';
import { structureCompareBatchReportFormat, structureCompareExtractFormat, structureCompareReportBytes, structureCompareReportZh } from '../shared/structureCompareReport';
import { readStructureReportFile } from './structureReportFiles';
import { TableFilteredUpdateOwners } from './tableFilteredUpdateOwners';
import { mergeTableFilteredUpdateProgress } from './tableFilteredUpdateProgress';
import type { TableFilteredUpdatePreviewInput, TableFilteredUpdateApplyInput, TableFilteredUpdateProgress } from '../shared/tableFilteredUpdate';
import { binaryCellFileText, textCellFileTitle } from '../shared/binaryCellFiles';
import { relationshipDiagramPngText } from '../shared/relationshipDiagramPng';
import { gridRangePngText } from '../shared/gridRangePng';
import { databaseDropAcknowledgements, databaseDropIdentifier } from '../shared/databaseDrop';
import type { DatabaseDropTarget, DatabaseDropCounts } from '../shared/databaseDrop';
import { QueryFileSources } from './queryFileSources';
import { ExternalSqlEditor } from './externalSqlEditor';
import { externalSqlEditorZh } from '../shared/externalSqlEditor';
import { SavedQueryExternalEdit } from './savedQueryExternalEdit';
import { savedQueryExternalZh } from '../shared/savedQueryExternalEdit';
import { DatabaseDefaultEncodingOwners, type DatabaseEncodingOwnerCommand } from './databaseDefaultEncodingOwners';
import { ExplainSnapshotFiles } from './explainSnapshotFiles';
import { QueryResultSnapshotFiles, queryResultSnapshotFileMessages } from './queryResultSnapshotFiles';
import { BoundedDraftFiles, TableDraftFiles, tableDraftFileMessages } from './tableDraftFiles';
import { queryConnectionDigest } from './queryBinding';
import { decodePostgresDraft, encodePostgresDraft, postgresDraftBytes, type PostgresDraftDocument, type PostgresDraftRestored } from '../shared/postgresTableDraft';
import { bindTableDraft, assertTableDraftBinding } from './tableDraftBinding';
import { explainSnapshotZh } from '../shared/explainSnapshot.zh-CN';
import { ResultSqlPreviews } from './resultSqlPreviews';
import { renderClipboardResultSql } from '../engine/resultSql';
import { QueryInsertExports } from './queryInsertExports';
import { resultSqlZh } from '../shared/resultSql.zh-CN';
import { connectionOrganizationZh } from '../shared/connectionOrganization.zh-CN';
import { tableCreateMessages } from '../shared/tableCreate';
import { assertQueryDatabaseSwitchOutput, queryDatabaseSwitchMessages } from '../shared/queryDatabaseSwitch';
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, safeStorage, shell } from 'electron';
import { ApplicationMenu, isApplicationMenuDocument } from './applicationMenu';
import { copyInsertSql } from './copyInsertSql';
import { join, basename, extname } from 'node:path';
import { mkdirSync } from 'node:fs';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { TableApplyReceipts } from './tableApplyReceipts';
import { TableFilteredExportOwners, type TableFilteredExportMainLease } from './tableFilteredExportOwners';
import { tableFilteredExportText } from '../shared/tableFilteredExport';
import { EngineBroker } from './broker';
import { SqliteConnectionFiles } from './sqliteConnectionFiles';
import { closeSqliteDatabaseCreates, createSqliteDatabaseFile } from './sqliteDatabaseCreate';
import { assertSqliteExportDestination } from './sqliteExportDestination';
import { DatabaseBackupArchiveFiles } from './databaseBackupArchiveFiles';
import { ServerMonitorSignals } from './serverMonitorSignals';
import { databaseBackupArchiveZh, databaseBackupTargetManifest } from '../shared/databaseBackupArchiveFiles';
import { sqliteBackupFileIdentity } from '../engine/sqlite/backup';
import { closeSqliteDatabaseCopies, publishSqliteDatabaseCopy } from './sqliteDatabaseBackup';
import { sqliteDatabaseCopyZh, type SqliteDatabaseCopyInput } from '../shared/sqliteDatabaseBackup';
import { sqliteQueryExportParameterNames } from './sqliteQueryExport';
import { sqliteTableExportMessages } from '../shared/sqliteTableExport';
import { SqliteTableEditOwners, type SqliteEditLease } from './sqliteTableEditOwners';
import { SqliteWriteRecords } from './sqliteWriteRecords';
import { SqliteTableCreateMain } from './sqliteTableCreateMain';
import type { SqliteDatabaseRead } from './sqliteDatabaseSource';
import { SqliteIndexesMain } from './sqliteIndexesMain';
import { SqliteTableRebuildMain } from './sqliteTableRebuildMain';
import { SqliteColumnsMain } from './sqliteColumnsMain';
import { assertSqliteImportSource } from './sqliteTableImport';
import { isSqliteTableImportInspection, SqliteTableImportMain } from './sqliteTableImportMain';
import { sqliteImportFactMessage } from '../shared/sqliteTableImportFact';
import { sqliteCreateFactMessage } from '../shared/sqliteTableCreateFact';
import { sqliteIndexesFactMessage } from '../shared/sqliteIndexesFact';
import { sqliteTableRebuildFactMessage } from '../shared/sqliteTableRebuildFact';
import { sqliteColumnsFactMessage } from '../shared/sqliteColumnsFact';
import { sqliteTableEditMessages, type SqliteTableEditOutcome } from '../shared/sqliteTableEdit';
import { sqliteWriteFactMessage } from '../shared/sqliteWriteFact';
import { ColumnsMainCapabilities, type ColumnsInvocation } from './columnsMainCapabilities';
import { mysqlViewRenameSql, type MysqlViewRenameTarget } from '../shared/mysqlViewRename';
import { TableChecksMainCapabilities, tableChecksFailureProgress, type TableChecksInvocation } from './tableChecksMainCapabilities';
import { ResultInsertOwners, type ResultInsertWriteBinding } from './resultInsertOwners';
import { resultInsertApplyOutputSchema, type ResultInsertPreviewInput, type ResultInsertApplyInput, type ResultInsertProgress } from '../shared/resultInsert';
import { advanceResultInsertReceipt, confirmResultInsertReceipt, finishPostgresRecordMatchReceipt, postgresRecordMatchTaskKind,
  resultInsertReceiptMessage, resultInsertReceiptSchema, type ResultInsertReceipt } from '../shared/resultInsertReceipt';
import { PostgresRecordMatchPreviews } from './postgresRecordMatchPreviews';
import { LocalStore } from './storage';
import { ConnectionConfigManager } from './connectionConfig';
import { ConnectionTransfer } from './connectionTransfer';
import { DataTransferProfileFiles } from './dataTransferProfileFiles';
import { transferProfileFileZh } from '../shared/dataTransferProfileFile';
import { DataCompareProfileFiles } from './dataCompareProfileFiles';
import { compareProfileFileZh } from '../shared/dataCompareProfileFile';
import { SnippetTransfers } from './snippetTransfer';
import { snippetTransferZh } from '../shared/snippetTransfer';
import { assertConnectionReady } from '../shared/connectionTransfer';
import { confirmConnectionFiles, resolveFileToken, revokeConnectionFiles } from './fileTokens';
import { importBatchInvalid, importBatchLimit, type ImportBatch, type ImportBatchChoose } from '../shared/fileImportBatch';
import type { FileImportPreflightInput, FileImportPreflightReport } from '../shared/fileImportPreflight';
import { connectionReplacementText } from '../shared/connectionTransferMessages';
import { ExportReservations } from './exportReservations';
import { persistedQueryError, persistedTaskMessage } from './taskPrivacy';
import { decodeQueryFile, encodeQueryFile, importedQueryName, readQueryFile, writeQueryFile, writeQueryFileBytes } from './queryFiles';
import { postgresStructureScript } from '../shared/postgresStructureScript';
import { PostgresStructureScripts } from './postgresStructureScripts';
import { SqliteStructureScripts, sqliteStructurePreviewKinds, sqliteStructureScript } from './sqliteStructureScripts';
import { SqliteStructureSyncPlans, type SqliteStructurePublishedPreview } from './sqliteStructureSync';
import { advanceSqliteStructureReceipt } from '../shared/sqliteStructureSyncFact';
import type { SqliteStructureSyncApplyInput } from '../shared/sqliteStructureSync';
import type { SqliteTableCreatePreviewInput } from '../shared/sqliteTableCreate';
import type { SchemaCompareExportSqlInput, SchemaCompareScript } from '../shared/schemaCompare';
import type { StructureScriptExportResult } from '../shared/structureScriptExport';
import { writeQuerySqlArchive } from './querySqlArchive';
import { readQuerySqlArchive } from './querySqlArchiveImport';
import { readQueryFileSnapshot } from './queryFileSourceFiles';
import { validateCommand } from '../shared/validation';
import type { Command, ConnectionProfile, HistoryEntry, QueryFileEncoding, TaskEvent, TaskRecord } from '../shared/contracts';
import { taskCancelSnapshot } from './taskCancelState';
import { dataExportExtension, dataFileText } from '../shared/dataMarkupExport';
import { queryExportFileFormat, type QueryExportProgress } from '../shared/queryStreamExport';
import type { TableColumnApplyProgress } from '../shared/tableColumnPatches';
import {queryDatabasePatch} from '../shared/queryContext';
import{SavedQuerySearches,SavedQuerySearchCancelled}from'./savedQuerySearch';
import { savedQueryImportArchiveLimits, savedQueryImportLimits } from '../shared/savedQuerySearch';
import{SavedQueryPages}from'./savedQueryPages';
import{HistoryPages}from'./historyPages';
import { HistoryDelete } from './historyDelete';
import { resolveWorkbenchTarget } from './workbench';
import { ExternalObjectUris } from './externalObjectUris';
import { captureObjectUriLaunch, receiveObjectUriLaunch } from './externalObjectUriLaunch';
import { externalObjectUrisZh } from '../shared/externalObjectUris.zh-CN';
import { objectUri } from '../shared/workbench';
import { applyTablePreset, TablePresetSources } from './tablePresets';
import { postgresTablePresetOptions, type PostgresTablePresetOpening } from '../shared/tablePresets';
import { RecordTemplateMain, type RecordTemplateCommand } from './recordTemplateMain';
import { QueryResultPresetSources } from './queryResultPresetSources';
import { productName } from '../shared/productName';

// Electron 在 ready 前用应用名初始化 macOS 钥匙串；保留原身份和数据路径。
app.setName('DBArk');
const userDataPath = process.env.DBARK_USER_DATA || join(app.getPath('appData'), 'DBArk');
mkdirSync(userDataPath, { recursive: true });
app.setPath('userData', userDataPath);
let window: BrowserWindow | undefined;
let applicationMenu: ApplicationMenu | undefined;
let store: LocalStore;
let broker: EngineBroker;
let tableApplyReceipts: TableApplyReceipts;
let connectionConfig: ConnectionConfigManager;
let connectionTransfer: ConnectionTransfer;
let transferProfileFiles: DataTransferProfileFiles;
let compareProfileFiles: DataCompareProfileFiles;
let snippetTransfers: SnippetTransfers;
let queryFileSources: QueryFileSources;
let externalSqlEditor: ExternalSqlEditor;
let savedQueryExternal: SavedQueryExternalEdit;
let explainSnapshotFiles: ExplainSnapshotFiles;
let queryResultSnapshotFiles: QueryResultSnapshotFiles;
let tableDraftFiles: TableDraftFiles;
let postgresDraftFiles: BoundedDraftFiles<PostgresDraftDocument>;
let sqliteDraftFiles: SqliteTableDraftFiles;
let savedQuerySearches:SavedQuerySearches;
let savedQueryPages:SavedQueryPages;
let historyPages:HistoryPages;
let historyDelete: HistoryDelete;
const localSearchOperations=new Set<Promise<unknown>>();
let shuttingDown = false;
let shutdownComplete = false;
let stateFlushed: { resolve(): void; reject(error: Error): void } | undefined;
let hasPendingEdits = false;
let rendererHasSettings = false;
// 标签清单写入失败后不能把旧布局当作当前空闲事实；必须先成功保存当前布局才能替换。
let rendererSettingsCurrent = true;
let lastStorageWarning = 0;
const sessions = new Map<string, { connectionId: string; sqliteOwner?: ColumnsInvocation; mysqlOwner?: ColumnsInvocation; postgres?: { owner: ColumnsInvocation; database: string; closing: boolean } }>();
// 历史上下文由引擎在会话互斥内报告，不能由渲染进程提供或从较早的标签状态推测。
const pendingQueryHistory = new Map<string, { entry: HistoryEntry; currentStatement: boolean; executionSqlReceived: boolean }>();
const files = new Map<string, { path: string; purpose: string; format?: string }>();
type BatchPreflight = { taskId: string; key?: string; schema?: string; records?: number };
type ImportBatchGrant = { token: string; owner: MainInvocation; target: ImportBatchChoose; dialect: 'mysql' | 'mariadb' | 'sqlite' | 'postgresql'; revision: number; files: Map<string, string>; paths: readonly string[]; workbooks?: Map<string, Awaited<ReturnType<typeof listExcelWorkbookSource>>>; preflights: Map<string, BatchPreflight> };
let importBatchGrant: ImportBatchGrant | undefined;
let choosingImportBatch = false;
const resultSqlPreviews = new ResultSqlPreviews(files);
const queryFileOperations = new Set<Promise<unknown>>();
let networkSyncTarget: { dialect: 'postgres' | 'mysql'; snapshotId: string; owner: MainInvocation; revision: number; expires: number;
  sourceId: string; target: PostgresDataCompareInput['target']; preview?: { report?: PostgresDataSyncPreview } } | undefined;
let networkBatchSyncTarget: { dialect: 'mysql' | 'postgres'; previewId: string; owner: MainInvocation; revision: number; expires: number;
  sourceId: string; target: PostgresBatchSyncPreviewInput['target']; tables: PostgresBatchSyncPreview['tables'] } | undefined;
let networkDataComparison: { owner: MainInvocation; id: string; cancelled: boolean; done: Promise<unknown> } | undefined;
let sqliteComparison: { owner: MainInvocation; id: string; controller: AbortController } | undefined;
interface SqliteSyncScope {
  owner: MainInvocation; expires: number; revision: number; targetConnectionId: string;
  networkSourceId?: string;
}
interface SqliteSynchronization extends SqliteSyncScope {
  id: string; evidence: SqliteSyncEvidence; selectionStamp: string; preview?: { id: string; claim: SqliteEditClaim };
}
let sqliteSynchronization: SqliteSynchronization | undefined;
let sqliteBatchSync: (SqliteSyncScope & { id: string; requestStamp: string; groups: SqliteSyncEvidence[]; tables: SqliteBatchSyncPreview['tables'] }) | undefined;

let sqliteCopyTask: { id: string; owner: MainInvocation; abort: AbortController } | undefined;
let binaryCellFileActive = false;
let gridRangePngTarget: { token: string; path: string; owner: ColumnsInvocation } | undefined;
const exportReservations = new ExportReservations();
const preparingTasks = new Map<string, { cancelled: boolean; failure?: string; connectionIds?: string[] }>();
const exportProgress = new Map<string, QueryExportProgress>();
const structureProgress = new Map<string, TableColumnApplyProgress>();
const structureTokens = new Map<string, { purpose: 'columns' | 'indexes' | 'foreignKeys' | 'tableChecks' | 'tableComment' | 'tableDrop' | 'tableTruncate' | 'tableDefaultEncoding' | 'tableCreate' | 'databaseCreate' | 'databaseDrop' | 'databaseDefaultEncoding' | 'tableCopyData' | 'tableCopyStructure' | 'tableRename' | 'tableAutoIncrement'; connectionId: string; expires: number; kind: 'snapshot' | 'preview'; snapshotId?: string }>();
const tasks = new Map<string, TaskRecord>();
const resultInsertProgress = new Map<string, ResultInsertProgress>();
const filteredUpdateProgress = new Map<string, TableFilteredUpdateProgress>();
const filteredDeleteProgress = new Map<string, TableFilteredDeleteProgress>();
// 补全是高频短读，只在内存保留活动编号；不挤占用户任务历史或逐次触发SQLite写盘。
const completionTasks = new Set<string>();
const lastPersist = new Map<string, number>();
const rendererURL = process.env.DBARK_DEV_URL ?? pathToFileURL(join(__dirname, '../renderer/index.html')).href;
// 字段令牌只绑定真实IPC文档；回收仍使用原引擎精确release，不扩其他结构业务。
const columnsMain = new ColumnsMainCapabilities(structureTokens, { currentWindow: () => window, rendererURL, connectionRevision: () => store.connectionRevision(), assertAvailable: id => connectionConfig.assertAvailable(id), shuttingDown: () => shuttingDown, release: input => broker.request('schema.columns.release', input) });
const backupArchiveFiles = new DatabaseBackupArchiveFiles<ColumnsInvocation>({
  assert: owner => { columnsMain.assertCapturedOwner(owner); if (shuttingDown) throw Error('客户端正在退出，备份归档操作已停止'); },
  same: (left, right) => columnsMain.sharesDocumentOwner(left, right),
  choose: async (owner, action) => {
    const text = databaseBackupArchiveZh;
    if (action === 'open') {
      const chosen = await dialog.showOpenDialog(owner.owner.window, { title: text.select, properties: ['openFile'], filters: [{ name: text.fileType, extensions: ['zip'] }] });
      return chosen.canceled ? undefined : chosen.filePaths[0];
    }
    const chosen = await dialog.showSaveDialog(owner.owner.window, { title: text.export, defaultPath: text.defaultName, filters: [{ name: text.sqlType, extensions: ['sql'] }] });
    return chosen.canceled ? undefined : chosen.filePath;
  },
  reserve: path => exportReservations.acquire(path),
  assertDestination: path => assertSqliteExportDestination(path, store.connections()),
});
const postgresArchiveFiles = new PostgresArchiveFiles<ColumnsInvocation>({
  document: owner => owner.owner.document,
  assert: owner => columnsMain.assertCapturedOwner(owner),
  pick: async (owner, kind, suggestedName) => {
    if (kind === 'export') {
      const chosen = await dialog.showSaveDialog(owner.owner.window, { title: postgresArchiveSaveTitle,
        defaultPath: suggestedName, filters: [{ name: 'SQL', extensions: ['sql'] }] });
      return chosen.canceled ? undefined : chosen.filePath;
    }
    const filters = kind === 'source' ? [{ name: 'PostgreSQL 自定义归档', extensions: [...postgresCustomArchiveExtensions] },
      { name: '所有文件', extensions: ['*'] }] : process.platform === 'win32' ? [{ name: 'pg_restore', extensions: ['exe'] }] : undefined;
    const chosen = await dialog.showOpenDialog(owner.owner.window, { title: kind === 'source' ? postgresArchiveOpenTitle : postgresArchiveToolTitle,
      properties: ['openFile'], filters });
    return chosen.canceled ? undefined : chosen.filePaths[0];
  },
  reserve: path => exportReservations.acquire(path),
  assertDestination: path => assertSqliteExportDestination(path, store.connections()),
});
const sqliteFiles = new SqliteConnectionFiles<ColumnsInvocation>({ assert: owner => { columnsMain.assertCapturedOwner(owner); if (shuttingDown) throw Error('客户端正在退出，不能选择SQLite数据库文件'); }, same: (left, right) => columnsMain.sharesDocumentOwner(left, right) });
const tableChecksMain = new TableChecksMainCapabilities(structureTokens, { assertOwner: owner => columnsMain.assertCapturedOwner(owner), sameOwner: (left, right) => columnsMain.sharesDocumentOwner(left, right), revision: () => store.connectionRevision(), available: id => connectionConfig.assertAvailable(id), closing: () => shuttingDown, release: input => broker.request('schema.tableChecks.release', input) });
// 系统输入只进入单槽队列；原连接和对象由正式元数据服务核验，不执行链接中的 SQL。
const externalObjectUris = new ExternalObjectUris<ColumnsInvocation>({
  revision: () => store?.connectionRevision(),
  assertOwner: owner => columnsMain.assertCapturedOwner(owner),
  sameOwner: (left, right) => columnsMain.sharesDocumentOwner(left, right),
  notify: owner => { columnsMain.assertCapturedOwner(owner); window!.webContents.send('dbark:object-uri-pending'); },
  resolve: (target, assertCurrent) => {
    /** 每次真实投递前后核验租约，页面或系统意图变化不再启动后续元数据读取。 */
    const guard = () => {
      assertCurrent();
      if (shuttingDown) throw Error(externalObjectUrisZh.closed);
      connectionConfig.assertAvailable(target.connectionId);
    };
    guard();
    return resolveWorkbenchTarget(target, {
      connectionExists: id => store.queryConnectionExists(id),
      connect: async id => { guard(); await broker.request('connections.open', { id, profile: store.resolveConnection(id) }); guard(); },
      databases: async id => { guard(); const result = await broker.request('metadata.databases', { connectionId: id }); guard(); return result; },
      objects: async (id, database) => { guard(); const result = await broker.request('metadata.objects', { connectionId: id, database }); guard(); return result; },
      assertCurrent: guard
    });
  }
});
const resultInserts = new ResultInsertOwners({
  assert: owner => columnsMain.assertCapturedOwner(owner), same: (left, right) => columnsMain.sharesDocumentOwner(left, right),
  revision: () => store.connectionRevision(), closing: () => shuttingDown,
  available: id => connectionConfig.assertAvailable(id), run: runResultInsert,
  release: input => broker.request('result.insertRelease', input),
  stop: async taskId => { const preparing = preparingTasks.get(taskId); if (preparing) { preparing.cancelled = true; return; } return broker.request('query.cancel', { taskId }); },
});
const filteredUpdates = new TableFilteredUpdateOwners({
  assert: owner => columnsMain.assertCapturedOwner(owner), same: (left, right) => columnsMain.sharesDocumentOwner(left, right),
  revision: () => store.connectionRevision(), closing: () => shuttingDown, available: id => connectionConfig.assertAvailable(id),
  run: runTableFilteredUpdate, release: input => broker.request('table.filteredUpdate.release', input),
  stop: async taskId => { const preparing = preparingTasks.get(taskId); if (preparing) { preparing.cancelled = true; return; } return broker.request('query.cancel', { taskId }); },
});
const filteredDeletes = new TableFilteredDeleteOwners({
  assert: owner => columnsMain.assertCapturedOwner(owner), same: (left, right) => columnsMain.sharesDocumentOwner(left, right),
  revision: () => store.connectionRevision(), closing: () => shuttingDown, available: id => connectionConfig.assertAvailable(id),
  run: runTableFilteredDelete, release: input => broker.request('table.filteredDelete.release', input),
  stop: async taskId => { const preparing = preparingTasks.get(taskId); if (preparing) { preparing.cancelled = true; return; } return broker.request('query.cancel', { taskId }); },
});
const queryInsertExports=new QueryInsertExports(files,{assert:value=>columnsMain.assertCapturedOwner(value),same:(left,right)=>columnsMain.sharesDocumentOwner(left,right),revision:()=>store.connectionRevision(),session:id=>sessions.get(id),closing:()=>shuttingDown,stop:async taskId=>{const preparing=preparingTasks.get(taskId);if(preparing){preparing.cancelled=true;return;}return broker.request('query.cancel',{taskId});}});
const tablePresetSources=new TablePresetSources({assert:value=>columnsMain.assertCapturedOwner(value),same:(left,right)=>columnsMain.sharesDocumentOwner(left,right)});
const sqliteTablePresets = new SqliteTablePresetMain({ get store() { return store; }, assert: owner => columnsMain.assertCapturedOwner(owner), same: (left, right) => columnsMain.sharesDocumentOwner(left, right), available: id => connectionConfig.assertAvailable(id), shuttingDown: () => shuttingDown });
const sqliteTableLayouts = new SqliteTableLayoutMain({ get store() { return store; }, assert: owner => columnsMain.assertCapturedOwner(owner), same: (left, right) => columnsMain.sharesDocumentOwner(left, right), available: id => connectionConfig.assertAvailable(id), shuttingDown: () => shuttingDown });
const postgresTableLayouts = new TableLayoutMain({
  assert: owner => columnsMain.assertCapturedOwner(owner), same: (left, right) => columnsMain.sharesDocumentOwner(left, right),
  available: id => connectionConfig.assertAvailable(id), shuttingDown: () => shuttingDown,
}, { get: target => store.postgresTableLayout(target), save: (input, reset, check) => store.savePostgresTableLayout(input, reset, check) },
  postgresLayoutSchemas, 'PostgreSQL');
const recordTemplates = new RecordTemplateMain({ get store() { return store; }, assert: owner => columnsMain.assertCapturedOwner(owner), same: (left, right) => columnsMain.sharesDocumentOwner(left, right), available: id => connectionConfig.assertAvailable(id), shuttingDown: () => shuttingDown });
const resultPresetSources=new QueryResultPresetSources({assert:value=>columnsMain.assertCapturedOwner(value),same:(left,right)=>columnsMain.sharesDocumentOwner(left,right)});
const tablePresetReads=new Map<string,{cancelled:boolean;sent:boolean;stop?:Promise<unknown>}>();
// 连接关闭不修改磁盘配置修订；不同值另用私有对象代次防关闭后同名重开复活旧候选。
const tableValueOptionsConnectionOwners = new Map<string, object>();
const tableValueOptionsClosing = new Map<string, object>();
const tableFilteredExports = new TableFilteredExportOwners({
  assert: owner => columnsMain.assertCapturedOwner(owner), same: (left, right) => columnsMain.sharesDocumentOwner(left, right),
  stop: async taskId => { const preparing = preparingTasks.get(taskId); if (preparing) { preparing.cancelled = true; return; } await broker.request('query.cancel', { taskId }); },
});
const sqliteEdits = new SqliteTableEditOwners({
  assert: owner => columnsMain.assertCapturedOwner(owner), same: (left, right) => columnsMain.sharesDocumentOwner(left, right),
  revision: () => store.connectionRevision(), available: id => connectionConfig.assertAvailable(id), closing: () => shuttingDown,
  epoch: id => { let value = tableValueOptionsConnectionOwners.get(id); if (!value) { value = {}; tableValueOptionsConnectionOwners.set(id, value); } return value; },
  release: async input => { await broker.request('sqlite.tableEdit.release', input); },
  stop: async taskId => { const preparing = preparingTasks.get(taskId); if (preparing) { preparing.cancelled = true; return; } await broker.request('query.cancel', { taskId }); },
});
const sqliteWrites = new SqliteWriteRecords({ task: id => tasks.get(id), replace: value => { tasks.set(value.id, value); }, save: value => store.saveTask(value), notify: value => taskEvent({ taskId: value.id, status: value.status, progress: value.progress, message: value.message }) });
const readDatabaseSqliteSnapshot: SqliteDatabaseRead = (source, taskId, key, destination, mode, comparison) => {
  connectionConfig.assertAvailable(source.connectionId);
  const profile = store.resolveConnection(source.connectionId);
  if ('family' in source) {
    if (profile.dialect !== 'mysql' && profile.dialect !== 'mariadb') throw Error('请先保存 MySQL／MariaDB 来源连接');
    return broker.request('mysql.table.sqliteTransferSnapshot', { profile, source, taskId, destination, key, mode, comparison });
  }
  if (profile.dialect !== 'postgresql') throw Error('请先保存 PostgreSQL 来源连接');
  return broker.request('postgres.table.sqliteTransferSnapshot', { connectionId: profile.id, database: source.database, profile, source, taskId, destination, mode, comparison });
};
const sqliteTableCreates = new SqliteTableCreateMain({
  assert: owner => columnsMain.assertCapturedOwner(owner), same: (left, right) => columnsMain.sharesDocumentOwner(left, right),
  revision: () => store.connectionRevision(), available: id => connectionConfig.assertAvailable(id), closing: () => shuttingDown,
  epoch: id => { let value = tableValueOptionsConnectionOwners.get(id); if (!value) { value = {}; tableValueOptionsConnectionOwners.set(id, value); } return value; },
  profile: id => { const value = store.connections().find(profile => profile.id === id); return value?.dialect === 'sqlite' ? value : undefined; },
  transferSnapshot: readDatabaseSqliteSnapshot,
  networkEndpoint: (id, database) => {
    const profile = store.connections().find(value => value.id === id);
    if (!profile || profile.dialect === 'sqlite') throw Error('请先保存网络数据库来源连接');
    return { connection: profile.name, database, dialect: profile.dialect };
  },
  request: (command, input) => broker.request(command, input), task: id => tasks.get(id), replace: task => { tasks.set(task.id, task); },
  save: task => store.saveTask(task), event: event => taskEvent(event),
});
const sqliteObjects = new SqliteObjectsMain({
  assert: owner => columnsMain.assertCapturedOwner(owner), same: (left, right) => columnsMain.sharesDocumentOwner(left, right),
  revision: () => store.connectionRevision(), available: id => connectionConfig.assertAvailable(id), closing: () => shuttingDown,
  epoch: id => { let value = tableValueOptionsConnectionOwners.get(id); if (!value) { value = {}; tableValueOptionsConnectionOwners.set(id, value); } return value; },
  profile: id => { const value = store.connections().find(profile => profile.id === id); return value?.dialect === 'sqlite' ? value : undefined; },
  request: (command, input) => broker.request(command, input), task: id => tasks.get(id), replace: task => { tasks.set(task.id, task); },
  save: task => store.saveTask(task), event: event => taskEvent(event),
});
const sqliteTableMaintenance = new SqliteTableMaintenanceMain({
  assert: owner => columnsMain.assertCapturedOwner(owner), same: (left, right) => columnsMain.sharesDocumentOwner(left, right),
  revision: () => store.connectionRevision(), available: id => connectionConfig.assertAvailable(id), closing: () => shuttingDown,
  epoch: id => { let value = tableValueOptionsConnectionOwners.get(id); if (!value) { value = {}; tableValueOptionsConnectionOwners.set(id, value); } return value; },
  profile: id => { const value = store.connections().find(profile => profile.id === id); return value?.dialect === 'sqlite' ? value : undefined; },
  request: (command, input) => broker.request(command, input), task: id => tasks.get(id), replace: task => { tasks.set(task.id, task); },
  save: task => store.saveTask(task), event: event => taskEvent(event),
});
const sqliteTableRename = new SqliteTableRenameMain({
  assert: owner => columnsMain.assertCapturedOwner(owner), same: (left, right) => columnsMain.sharesDocumentOwner(left, right),
  revision: () => store.connectionRevision(), available: id => connectionConfig.assertAvailable(id), closing: () => shuttingDown,
  epoch: id => { let value = tableValueOptionsConnectionOwners.get(id); if (!value) { value = {}; tableValueOptionsConnectionOwners.set(id, value); } return value; },
  profile: id => { const value = store.connections().find(profile => profile.id === id); return value?.dialect === 'sqlite' ? value : undefined; },
  request: (command, input) => broker.request(command, input), task: id => tasks.get(id), replace: task => { tasks.set(task.id, task); },
  save: task => store.saveTask(task), event: event => taskEvent(event),
});
const sqliteTableRebuild = new SqliteTableRebuildMain({
  assert: owner => columnsMain.assertCapturedOwner(owner), same: (left, right) => columnsMain.sharesDocumentOwner(left, right),
  revision: () => store.connectionRevision(), available: id => connectionConfig.assertAvailable(id), closing: () => shuttingDown,
  epoch: id => { let value = tableValueOptionsConnectionOwners.get(id); if (!value) { value = {}; tableValueOptionsConnectionOwners.set(id, value); } return value; },
  profile: id => { const value = store.connections().find(profile => profile.id === id); return value?.dialect === 'sqlite' ? value : undefined; },
  request: (command, input) => broker.request(command, input), task: id => tasks.get(id), replace: task => { tasks.set(task.id, task); },
  save: task => store.saveTask(task), event: event => taskEvent(event),
});

const sqliteColumns = new SqliteColumnsMain({
  assert: owner => columnsMain.assertCapturedOwner(owner), same: (left, right) => columnsMain.sharesDocumentOwner(left, right),
  revision: () => store.connectionRevision(), available: id => connectionConfig.assertAvailable(id), closing: () => shuttingDown,
  epoch: id => { let value = tableValueOptionsConnectionOwners.get(id); if (!value) { value = {}; tableValueOptionsConnectionOwners.set(id, value); } return value; },
  profile: id => { const value = store.connections().find(profile => profile.id === id); return value?.dialect === 'sqlite' ? value : undefined; },
  request: (command, input) => broker.request(command, input), task: id => tasks.get(id), replace: task => { tasks.set(task.id, task); },
  save: task => store.saveTask(task), event: event => taskEvent(event),
});
const sqliteIndexes = new SqliteIndexesMain({
  assert: owner => columnsMain.assertCapturedOwner(owner), same: (left, right) => columnsMain.sharesDocumentOwner(left, right),
  revision: () => store.connectionRevision(), available: id => connectionConfig.assertAvailable(id), closing: () => shuttingDown,
  epoch: id => { let value = tableValueOptionsConnectionOwners.get(id); if (!value) { value = {}; tableValueOptionsConnectionOwners.set(id, value); } return value; },
  profile: id => { const value = store.connections().find(profile => profile.id === id); return value?.dialect === 'sqlite' ? value : undefined; },
  request: (command, input) => broker.request(command, input), task: id => tasks.get(id), replace: task => { tasks.set(task.id, task); },
  save: task => store.saveTask(task), event: event => taskEvent(event),
});
const sqliteTableImports = new SqliteTableImportMain({
  assert: owner => columnsMain.assertCapturedOwner(owner), same: (left, right) => columnsMain.sharesDocumentOwner(left, right),
  revision: () => store.connectionRevision(), available: id => connectionConfig.assertAvailable(id), closing: () => shuttingDown,
  epoch: id => { let value = tableValueOptionsConnectionOwners.get(id); if (!value) { value = {}; tableValueOptionsConnectionOwners.set(id, value); } return value; },
  profile: id => { const value = store.connections().find(profile => profile.id === id); return value?.dialect === 'sqlite' ? value : undefined; },
  file: (token, format) => { resolveFileToken(files, token, 'import', format); return files.get(token)!; },
  transferSnapshot: readDatabaseSqliteSnapshot,
  batch: (owner, token, target, format) => {
    const grant = importBatchGrant;
    if (grant?.token !== token) return;
    if (grant.dialect !== 'sqlite' || grant.revision !== store.connectionRevision() || !columnsMain.sharesDocumentOwner(grant.owner, owner) ||
        grant.target.connectionId !== target.connectionId || grant.target.database !== target.database || grant.target.table !== target.table ||
        grant.target.format !== format) throw Error(importBatchInvalid);
    return grant;
  },
  request: (command, input) => broker.request(command, input), task: id => tasks.get(id), replace: task => { tasks.set(task.id, task); },
  save: task => store.saveTask(task), event: event => taskEvent(event),
});
/** 仅真实Main调用持有发布门；成功结果直到IPC最后同步检查后才释放取消登记。 */
type MainInvocation = ColumnsInvocation & { recordTemplatePublication?: () => void; sqliteValueOptionsPublication?: () => void; sqliteReadPublication?: () => void; objectDefinitionPublication?: (output?: unknown) => void; sqliteRelationshipsPublication?: () => void; sqlitePresetPublication?: () => void; postgresPresetPublication?: () => void; postgresLayoutPublication?: () => void; tableChecksRequest?: TableChecksInvocation; databaseDropRequest?: DatabaseDropMainRequest;databaseEncodingRevision?:number;snapshotSaved?:true;tableValueOptionsPublication?:()=>void;resultPresetPublication?:()=>void;presetPublication?:{pendingStop():Promise<unknown>|undefined;settledStop(stop:Promise<unknown>):void;assertCurrent():void;release():void}};
/** 数据库属性能力也绑定真实文档；连接修订只由Main捕获，不接受渲染进程注入。 */
const databaseEncodingOwners = new DatabaseDefaultEncodingOwners({
  assert: owner => { columnsMain.assertCapturedOwner(owner); if ((owner as MainInvocation).databaseEncodingRevision !== store.connectionRevision()) throw Error('连接配置已变化，请重新读取数据库属性'); },
  same: (left, right) => columnsMain.sharesDocumentOwner(left, right),
  release: releaseDatabaseEncoding
});
interface DatabaseDropMainRecord {
  token: string; kind: 'snapshot' | 'preview'; owner: MainInvocation; revision: number; target: DatabaseDropTarget;
  expires: number; catalogDigest: string; counts: DatabaseDropCounts; writable: boolean; main: { purpose: 'databaseDrop'; connectionId: string; expires: number; kind: 'snapshot' | 'preview'; snapshotId?: string };
  parent?: DatabaseDropMainRecord; snapshotId?: string;
}
interface DatabaseDropMainRequest {
  command: string; revision: number; target?: DatabaseDropTarget; parent?: DatabaseDropMainRecord; claimed?: DatabaseDropMainRecord;
  pendingCleanup?: Promise<unknown[]>; reserved?: boolean; returned?: { snapshotId?: string; previewToken?: string }; issued?: DatabaseDropMainRecord;
  published?: boolean; cleanup?: Promise<never>;
}
const databaseDropCapabilities = new Map<string, DatabaseDropMainRecord>();
const databaseDropRetired = new Map<string, { record: DatabaseDropMainRecord; cleanupExpires: number }>();
let databaseDropReservations = 0;
const databaseDropStale = '删除数据库能力、来源或连接配置已变化，请重新读取；不会自动重试删除';

/** 真实主文档、原连接修订与原对象引用必须同时有效；到期能力只允许精确释放。 */
function assertDatabaseDropRecord(record: DatabaseDropMainRecord, owner: MainInvocation, releasing = false): void {
  if (!columnsMain.sharesDocumentOwner(record.owner, owner) || databaseDropCapabilities.get(record.token) !== record ||
    (!releasing && (record.revision !== store.connectionRevision() || record.expires <= Date.now() || structureTokens.get(record.token) !== record.main))) throw Error(databaseDropStale);
  if (!releasing) connectionConfig.assertAvailable(record.target.connectionId);
  if (record.parent && !releasing) assertDatabaseDropRecord(record.parent, owner);
}
/** 只撤销同用途同父对象能力，不允许相同字符串指向后来签发的其它能力。 */
function removeDatabaseDropRecord(record: DatabaseDropMainRecord): void {
  for (const [id, value] of databaseDropCapabilities) if (value === record || value.parent === record) {
    databaseDropCapabilities.delete(id); databaseDropRetired.set(id, { record: value, cleanupExpires: Date.now() + 600000 }); if (structureTokens.get(id) === value.main) structureTokens.delete(id);
  }
}
/** 旧修订、过期或失联文档的能力不占住预算；新任务必须等待精确引擎回收结算。 */
function sweepDatabaseDropCapabilities(): Promise<unknown[]> | undefined {
  const releases: { snapshotId?: string; previewToken?: string }[] = [];
  for (const record of [...databaseDropCapabilities.values()]) {
    if (databaseDropCapabilities.get(record.token) !== record) continue;
    let stale = record.expires <= Date.now() || record.revision !== store.connectionRevision() || structureTokens.get(record.token) !== record.main;
    try { columnsMain.assertCapturedOwner(record.owner); } catch { stale = true; }
    if (stale) {
      removeDatabaseDropRecord(record);
      releases.push(record.kind === 'snapshot' ? { snapshotId: record.token } : { previewToken: record.token });
    }
  }
  return releases.length ? Promise.allSettled(releases.map(input => Promise.resolve().then(() => broker.request('schema.databaseDrop.release', input)))).then(results => { const failures = results.filter(result => result.status === 'rejected'); if (failures.length) throw new AggregateError(failures.map(result => result.reason), '旧删除数据库能力回收失败；尚未投递新任务'); return results; }) : undefined;
}
/** 首个等待之前核对并领取删除能力；执行会同步消费父快照及全部兄弟预览，失败也不复活。 */
function beginDatabaseDrop(command: string, input: any, owner: MainInvocation): void {
  columnsMain.assertCapturedOwner(owner);
  for (const [id, value] of databaseDropRetired) if (value.cleanupExpires <= Date.now()) databaseDropRetired.delete(id);
  const request: DatabaseDropMainRequest = { command, revision: store.connectionRevision() }; owner.databaseDropRequest = request;
  if (!command.endsWith('.release')) request.pendingCleanup = sweepDatabaseDropCapabilities();
  if (command.endsWith('.release')) {
    const records = [input.snapshotId, input.previewToken].filter(Boolean).map(id => databaseDropCapabilities.get(id) ?? databaseDropRetired.get(id)?.record);
    if (!records.length || records.some(record => !record)) throw Error(databaseDropStale);
    // 已消费或已释放能力只保留原文档的有界清理凭证，不恢复其preview/apply权限。
    for (const record of records) {
      if (!columnsMain.sharesDocumentOwner(record!.owner, owner)) throw Error(databaseDropStale);
      if (databaseDropCapabilities.get(record!.token) !== record && databaseDropRetired.get(record!.token)?.record !== record) throw Error(databaseDropStale);
    }
    if (input.snapshotId && records.find(record => record!.token === input.snapshotId)?.kind !== 'snapshot' || input.previewToken && records.find(record => record!.token === input.previewToken)?.kind !== 'preview') throw Error(databaseDropStale);
    for (const record of records) removeDatabaseDropRecord(record!);
    return;
  }
  if (shuttingDown) throw Error('客户端正在退出，不能删除数据库');
  if (command.endsWith('.get')) request.target = { connectionId: input.connectionId, database: input.database };
  else {
    const record = databaseDropCapabilities.get(command.endsWith('.preview') ? input.snapshotId : input.previewToken);
    if (!record || record.kind !== (command.endsWith('.preview') ? 'snapshot' : 'preview')) throw Error(databaseDropStale);
    assertDatabaseDropRecord(record, owner); request.target = record.target;
    if (command.endsWith('.preview')) { if (!record.writable) throw Error(databaseDropStale); request.parent = record; }
    else {
      request.claimed = record;
      removeDatabaseDropRecord(record.parent!);
      if (input.confirmation !== record.target.database || input.acknowledgements.length !== databaseDropAcknowledgements.length || databaseDropAcknowledgements.some(id => input.acknowledgements.filter((value: string) => value === id).length !== 1)) throw Error('请输入准确数据库原名并确认全部删除风险；原预览已消费，未发送DDL');
    }
  }
  connectionConfig.assertAvailable(request.target!.connectionId);
  if (command.endsWith('.get') || command.endsWith('.preview')) {
    if (databaseDropCapabilities.size + databaseDropReservations >= 64 || databaseDropRetired.size + databaseDropCapabilities.size + databaseDropReservations >= 256) throw Error('删除数据库能力已达64项，请先关闭已有窗口并释放快照');
    request.reserved = true; databaseDropReservations++;
  }
}
/** 清理等待结算后重新核原发布来源；已领取apply只核原身份，不恢复已消费能力。 */
function assertDatabaseDropBeforeSend(owner: MainInvocation): void {
  const request = owner.databaseDropRequest!; columnsMain.assertCapturedOwner(owner);
  if (shuttingDown || request.revision !== store.connectionRevision()) throw Error(databaseDropStale);
  connectionConfig.assertAvailable(request.target!.connectionId);
  if (request.parent) assertDatabaseDropRecord(request.parent, owner);
  if (request.claimed && request.claimed.expires <= Date.now()) throw Error(databaseDropStale);
}
/** 验证只允许数据属性，避免能力响应中的访问器在检查期间执行代码。 */
function databaseDropResponse(value: unknown, keys: readonly string[], optional: readonly string[] = []): Record<string, any> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw Error('删除数据库响应格式无效');
  const descriptors = Object.getOwnPropertyDescriptors(value), names = Reflect.ownKeys(descriptors);
  if (names.some(key => typeof key !== 'string' || ![...keys, ...optional].includes(key) || !Object.hasOwn(descriptors[key], 'value') || !descriptors[key].enumerable) || keys.some(key => !Object.hasOwn(descriptors, key))) throw Error('删除数据库响应字段无效');
  return Object.fromEntries(names.map(key => [key, descriptors[key as string].value]));
}
/** 只认有界完整对象计数和普通文案数组，不能用隐藏对象或未知目录替代零。 */
function databaseDropResponseCounts(value: unknown): DatabaseDropCounts {
  const data = databaseDropResponse(value, ['tables', 'views', 'procedures', 'functions', 'triggers', 'events']);
  if (Object.values(data).some(count => !Number.isSafeInteger(count) || count < 0 || count > 4096) || Object.values(data).reduce((sum: number, count: number) => sum + count, 0) > 4096) throw Error('删除数据库响应对象计数无效');
  return data as DatabaseDropCounts;
}
function databaseDropResponseStrings(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 128 || Reflect.ownKeys(value).length !== value.length + 1) throw Error('删除数据库响应文案无效');
  const result: string[] = [];
  for (let index = 0; index < value.length; index++) {
    const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
    if (!descriptor || !Object.hasOwn(descriptor, 'value') || typeof descriptor.value !== 'string' || descriptor.value.length > 8192 || descriptor.value.includes('\0')) throw Error('删除数据库响应文案无效');
    result.push(descriptor.value);
  }
  return result;
}
/** 先记录可精确回收的新令牌，全部原目标/父快照核验通过后才登记通用Map。 */
function publishDatabaseDrop(input: any, result: unknown, owner: MainInvocation): void {
  const request = owner.databaseDropRequest!, getting = request.command.endsWith('.get'), key = getting ? 'snapshotId' : 'previewToken';
  const descriptor = result && typeof result === 'object' ? Object.getOwnPropertyDescriptor(result, key) : undefined, token = descriptor && Object.hasOwn(descriptor, 'value') ? descriptor.value : undefined;
  if (typeof token !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(token) || structureTokens.has(token) || databaseDropCapabilities.has(token) || databaseDropRetired.has(token)) throw Error('删除数据库返回无效或重复能力；未覆盖或释放已有能力');
  request.returned = { [key]: token };
  columnsMain.assertCapturedOwner(owner);
  if (shuttingDown || request.revision !== store.connectionRevision() || input.connectionRevision !== request.revision || ['failed', 'cancelled'].includes(tasks.get(input.taskId)?.status ?? '')) throw Error(databaseDropStale);
  connectionConfig.assertAvailable(request.target!.connectionId);
  const data = databaseDropResponse(result, getting ? ['target', 'snapshotId', 'expiresAt', 'catalogDigest', 'counts', 'charset', 'collation', 'writable', 'reasons', 'warnings', 'serverVersion'] : ['target', 'previewToken', 'expiresAt', 'catalogDigest', 'counts', 'sql', 'requiredAcknowledgements', 'warnings']);
  const target = databaseDropResponse(data.target, ['connectionId', 'database']);
  if (target.connectionId !== request.target!.connectionId || target.database !== request.target!.database) throw Error(databaseDropStale);
  const expires = Date.parse(data.expiresAt), now = Date.now(), counts = databaseDropResponseCounts(data.counts);
  if (typeof data.expiresAt !== 'string' || !Number.isFinite(expires) || new Date(expires).toISOString() !== data.expiresAt || expires <= now || expires > now + 120000) throw Error('删除数据库能力期限无效');
  databaseDropResponseStrings(data.warnings);
  if (getting) {
    const reasons = databaseDropResponseStrings(data.reasons);
    if (typeof data.writable !== 'boolean' || ![data.charset, data.collation, data.serverVersion].every(value => typeof value === 'string' && value.length <= 1024 && !value.includes('\0')) || (typeof data.catalogDigest !== 'string' || !/^[0-9a-f]{64}$/i.test(data.catalogDigest) && !(data.catalogDigest === '' && data.writable === false && reasons.length))) throw Error('删除数据库目录响应无效');
  } else {
    assertDatabaseDropRecord(request.parent!, owner);
    const acknowledgements = databaseDropResponseStrings(data.requiredAcknowledgements), expected = 'DROP DATABASE ' + databaseDropIdentifier(request.target!.database);
    if (data.catalogDigest !== request.parent!.catalogDigest || Object.keys(counts).some(key => counts[key as keyof DatabaseDropCounts] !== request.parent!.counts[key as keyof DatabaseDropCounts]) || ![expected, expected + ';'].includes(data.sql) || acknowledgements.length !== databaseDropAcknowledgements.length || databaseDropAcknowledgements.some(id => acknowledgements.filter(value => value === id).length !== 1)) throw Error('删除数据库预览与原快照不符');
  }
  if (structureTokens.size >= 128) throw Error('结构令牌缓存已达上限，请先关闭旧预览');
  const main = { purpose: 'databaseDrop' as const, connectionId: request.target!.connectionId, expires: Math.min(expires, request.parent?.expires ?? expires), kind: getting ? 'snapshot' as const : 'preview' as const, ...(!getting ? { snapshotId: input.snapshotId } : {}) };
  const record: DatabaseDropMainRecord = { token, kind: main.kind, owner, revision: request.revision, target: { ...request.target! }, expires: main.expires, catalogDigest: data.catalogDigest, counts, writable: getting ? data.writable : true, main, ...(!getting ? { parent: request.parent, snapshotId: input.snapshotId } : {}) };
  databaseDropCapabilities.set(token, record); structureTokens.set(token, main); request.issued = record;
}
/** IPC最后一次等待之后同步检查，失败回执仍保留服务器已确认删除这一事实。 */
function assertDatabaseDropPublication(result: unknown, owner: MainInvocation): void {
  const request = owner.databaseDropRequest!;
  if (request.command.endsWith('.release')) return;
  columnsMain.assertCapturedOwner(owner);
  if (request.revision !== store.connectionRevision() || shuttingDown) throw Error(databaseDropStale);
  if (request.issued) assertDatabaseDropRecord(request.issued, owner);
  else {
    const data = databaseDropResponse(result, ['target', 'ddlSubmitted', 'ddlCompleted', 'definitionVerified', 'warnings'], ['after', 'verificationError']);
    const target = databaseDropResponse(data.target, ['connectionId', 'database']);
    if (!request.claimed || target.connectionId !== request.claimed.target.connectionId || target.database !== request.claimed.target.database || data.ddlSubmitted !== true || data.ddlCompleted !== true || typeof data.definitionVerified !== 'boolean') throw Error('删除数据库回执不符；删除可能已经完成，请人工核对，不要重试');
    databaseDropResponseStrings(data.warnings);
    if (data.after !== undefined) { const after = databaseDropResponse(data.after, ['databaseAbsent']); if (typeof after.databaseAbsent !== 'boolean' || data.definitionVerified && after.databaseAbsent !== true) throw Error('删除数据库后核回执不符；不能重试'); }
    else if (data.definitionVerified) throw Error('删除数据库缺少不存在的后核证据；不能重试');
    if (data.verificationError !== undefined && (typeof data.verificationError !== 'string' || data.verificationError.length > 8192)) throw Error('删除数据库后核错误格式无效；不能重试');
  }
  if (request.reserved) { request.reserved = false; databaseDropReservations--; } request.published = true;
}
/** 仅回收本请求新签发能力并等待原release结算；重复失败共享清理，不碰同ID旧能力。 */
function rejectDatabaseDropPublication(owner: MainInvocation, error: unknown): Promise<never> {
  const request = owner.databaseDropRequest;
  if (request?.reserved) { request.reserved = false; databaseDropReservations--; }
  if (request?.cleanup) return request.cleanup;
  let release: { snapshotId?: string; previewToken?: string } | undefined;
  if (request && !request.published && request.returned) {
    const token = request.returned.snapshotId ?? request.returned.previewToken!;
    if (request.issued && databaseDropCapabilities.get(token) === request.issued) { removeDatabaseDropRecord(request.issued); release = request.returned; }
    else if (!databaseDropCapabilities.has(token) && !structureTokens.has(token) && !databaseDropRetired.has(token)) release = request.returned;
  }
  const cleanup = (async (): Promise<never> => {
    const failures: unknown[] = [error];
    if (request?.pendingCleanup) try { await request.pendingCleanup; } catch (failure) { failures.push(failure); }
    if (release) try { await broker.request('schema.databaseDrop.release', release); } catch (failure) { failures.push(failure); }
    if (failures.length > 1) throw new AggregateError(failures, '删除数据库响应失效且能力清理失败；请保留原错误和清理错误');
    throw error;
  })();
  if (request) request.cleanup = cleanup; return cleanup;
}
/** 精确释放只撤销内存能力；退出或连接修订不能把已经开始的回收挡在新任务准入门外。 */
async function releaseDatabaseEncoding(input: { snapshotId?: string; previewToken?: string }): Promise<unknown> {
  if (input.snapshotId) for (const [id, value] of structureTokens) if (value.purpose === 'databaseDefaultEncoding' && (id === input.snapshotId || value.snapshotId === input.snapshotId)) structureTokens.delete(id);
  if (input.previewToken && structureTokens.get(input.previewToken)?.purpose === 'databaseDefaultEncoding') structureTokens.delete(input.previewToken);
  return broker.request('schema.databaseDefaultEncoding.release', input);
}
/** 取消只指向本片已登记的独立metadata任务；原请求仍等待utility严格资源结算。 */
function cancelTablePresetRead(taskId:string):Promise<unknown> {
  const state=tablePresetReads.get(taskId);if(!state)return Promise.resolve();
  state.cancelled=true;if(state.sent)state.stop??=broker.request('query.cancel',{taskId});
  return state.stop??Promise.resolve();
}
/** 来源销毁不依赖旧渲染进程继续发IPC；收尾失败由仍在等待的原请求保留。 */
function invalidateTablePresetSources():void {
  sqliteTableLayouts.invalidate(); postgresTableLayouts.invalidate();
  resultPresetSources.invalidate();
  sqliteTablePresets.invalidate(); tablePresetSources.invalidate();for(const taskId of tablePresetReads.keys())void cancelTablePresetRead(taskId).catch(()=>undefined);
}

/** 辅助记录失败不能改变已经完成的数据库操作结果，避免用户误以为 SQL 未执行。 */
function persistAuxiliary(action: () => void): void {
  try { action(); }
  catch {
    if (Date.now() - lastStorageWarning > 10000) {
      lastStorageWarning = Date.now();
      window?.webContents.send('dbark:menu', 'warning:数据库操作状态以结果为准，但本地历史或任务记录保存失败，请检查磁盘空间和权限。不要据此重复执行写操作。');
    }
  }
}

/** utility事件在进入原记录器前核INSERT owner；原任务概要仍记终态，敏感样例不交给新文档。 */
const tableWriteTraces = new Map<string, { operationId: string; trace?: import('../shared/tableWriteTrace').TableWriteTrace }>();
const structureSyncTargets = new Map<string, string>();
const mysqlTransferScopes = new Map<string, Pick<MysqlDataTransferCheckpoint, 'previewId' | 'source' | 'target'>>();
function engineTaskEvent(event:TaskEvent):void {
  if (event.tableWriteTrace) {
    const owner = tableWriteTraces.get(event.taskId);
    if (owner?.operationId === event.tableWriteTrace.operationId) owner.trace = event.tableWriteTrace.trace;
    return;
  }
  if (event.structureSyncProgress) {
    const progress = structureSyncProgressSchema.safeParse(event.structureSyncProgress), task = tasks.get(event.taskId);
    const current = task?.structureSyncReceipt;
    if (task && current?.outcome === 'pending' && progress.success &&
        progress.data.target.connectionId === structureSyncTargets.get(event.taskId)) {
      const names = new Map(store.connections().map(profile => [profile.id, profile.name]));
      const receipt = mergeStructureSyncProgress(current, progress.data, id => names.get(id) ?? '来源连接');
      if (receipt) updateStructureSyncTask(task, receipt);
    }
    return;
  }
  if (event.mysqlDataTransferCheckpoint) {
    const scope = mysqlTransferScopes.get(event.taskId), task = tasks.get(event.taskId);
    if (scope && (task?.kind === 'mysql.dataTransfer.apply' || task?.kind === 'mysql.dataTransfer.crossApply') && task.dataTransferReceipt?.outcome === 'pending') {
      const checkpoint = mysqlDataTransferCheckpointSchema.safeParse(event.mysqlDataTransferCheckpoint);
      if (checkpoint.success && checkpoint.data.previewId === scope.previewId && (['source', 'target'] as const).every(side =>
        checkpoint.data[side].connectionId === scope[side].connectionId && checkpoint.data[side].database === scope[side].database)) {
        const receipt = advanceMysqlTransferReceipt(task.dataTransferReceipt, checkpoint.data.facts);
        if (receipt) {
          // 已确认的阶段写入本地历史，避免通用进度节流丢掉中断前最后一项结果。
          lastPersist.delete(event.taskId);
          publishDataTransferReceipt(event.taskId, receipt);
        }
      }
    }
    return;
  }
  if(event.queryInsert&&!queryInsertExports.has(event.taskId))return;
  taskEvent(event,queryInsertExports.receive(event.taskId,event.queryInsert));
}

/** 任务进度只保留概要；分批结果直接传输，不把整批数据写入配置库。 */
function taskEvent(event: TaskEvent, deliverInsert=true): void {
  // 数据同步与传输回执只从 Main 原写入任务附加，普通进度事件不能声明提交或改写范围。
  const { dataSyncReceipt: _untrustedSyncReceipt, dataTransferReceipt: _untrustedTransferReceipt,
    resultInsertReceipt: _untrustedResultInsert,
    structureSyncReceipt: _untrustedStructureSync, structureSyncProgress: _privateStructureSync,
    mysqlDataTransferCheckpoint: _privateTransferCheckpoint, ...taskProgress } = event; event = taskProgress;
  const nativeInsertProgress = event.resultInsert;
  if (event.tableFilteredDelete) {
    const next = mergeTableFilteredDeleteProgress(filteredDeleteProgress.get(event.taskId), event.tableFilteredDelete);
    filteredDeleteProgress.set(event.taskId, next); event = { ...event, tableFilteredDelete: next }; filteredDeletes.observe();
  }
  if (event.tableFilteredDelete?.commitAcknowledged && event.status !== 'running') event = { ...event, status: 'completed', message: event.status === 'completed' ? event.message : '全部筛选行事务已确认提交，附加收尾异常；请核对资源，不要重复删除' };
  if (event.tableFilteredUpdate) {
    const next = mergeTableFilteredUpdateProgress(filteredUpdateProgress.get(event.taskId), event.tableFilteredUpdate);
    filteredUpdateProgress.set(event.taskId, next); event = { ...event, tableFilteredUpdate: next }; filteredUpdates.observe();
  }
  if (event.tableFilteredUpdate?.commitAcknowledged && event.status !== 'running') event = { ...event, status: 'completed', message: event.status === 'completed' ? event.message : '全部筛选行事务已确认提交，附加收尾异常；请核对资源，不要重复填充' };
  if (event.resultInsert) {
    // 已发送与ACK事实单向累积，迟到旧进度不能抹掉提交证明或将历史改回失败。
    const before = resultInsertProgress.get(event.taskId), next = { ...event.resultInsert };
    next.dmlMayHaveBeenSent ||= !!before?.dmlMayHaveBeenSent; next.commitMayHaveBeenSent ||= !!before?.commitMayHaveBeenSent;
    next.commitAcknowledged ||= !!before?.commitAcknowledged; next.rollbackAcknowledged ||= !!before?.rollbackAcknowledged; next.transactionProtected ||= !!before?.transactionProtected;
    if (before?.commitAcknowledged) { next.rows = before.rows; next.totalRows = before.totalRows; next.conflictCounts = before.conflictCounts; }
    if (next.commitAcknowledged) next.outcome = 'committed';
    else if (next.rollbackAcknowledged && next.transactionProtected) next.outcome = 'rolled-back';
    else if (before?.outcome === 'unknown' && next.outcome === 'not-sent') next.outcome = 'unknown';
    event = { ...event, resultInsert: next }; resultInsertProgress.set(event.taskId, next); resultInserts.observe(); filteredUpdates.observe(); filteredDeletes.observe();
  }
  if (event.resultInsert?.commitAcknowledged && event.status !== 'running') event = { ...event, status: 'completed', message: event.status === 'completed' ? event.message : '查询结果事务已确认提交，附加收尾异常；请核对资源，不要重复插入' };
  if(completionTasks.has(event.taskId))return;
  if (event.tableApply) tableApplyReceipts?.receive(event.taskId, event.tableApply);
  if (event.status !== 'running' && tableApplyReceipts?.confirmed(event.taskId)) event = { ...event, status: 'completed', progress: 100, message: '服务器已确认目标事务提交；附加错误请查看提交记录' };
  const pendingHistory=pendingQueryHistory.get(event.taskId), history=pendingHistory?.entry;
  if(history&&event.executionDatabase)Object.assign(history,queryDatabasePatch(event.executionDatabase));
  // 接收一次实际发送片段；独立布尔状态保证定位失败/发送前取消不能落全文或空SQL。
  if (pendingHistory?.currentStatement && !pendingHistory.executionSqlReceived && typeof event.executionSql === 'string' && event.executionSql.trim()) { pendingHistory.entry.sql = event.executionSql; pendingHistory.executionSqlReceived = true; }
  if (event.queryExport) exportProgress.set(event.taskId, { ...event.queryExport });
  const structure = event.tableCreate ?? event.tableCopyData ?? event.tableCopyStructure ?? event.databaseDrop ?? event.databaseDefaultEncoding ?? event.databaseCreate ?? event.tableDrop ?? event.tableTruncate ?? event.tableAutoIncrement ?? event.tableRename ?? event.tableDefaultEncoding ?? event.tableChecks ?? event.tableComment ?? event.foreignKeyPatch ?? event.indexPatch ?? event.columnPatch;
  if (structure) structureProgress.set(event.taskId, { ...structure });
  const current = tasks.get(event.taskId);
  if (event.mysqlQueryStatus) {
    const { mysqlQueryStatus, ...ordinary } = event;
    const parsed = mysqlQueryStatusReportSchema.safeParse(mysqlQueryStatus);
    const allowed = (current?.kind === 'query.execute' || current?.kind === 'query.executeParameterized') &&
      (event.status === 'cancelled' || event.status === 'failed');
    event = allowed && parsed.success && parsed.data.termination === event.status
      ? { ...ordinary, mysqlQueryStatus: parsed.data } : ordinary;
  }
  // 新建表事件的类别和回执只从本Main已登记任务取出，不能由utility进度补造。
  const { sqliteTableRebuild: _untrustedRebuild, sqliteTableRebuildOperation: _untrustedRebuildOperation, sqliteObjects: _untrustedObjects, sqliteObjectsOperation: _untrustedObjectsOperation, sqliteTableMaintenance: _untrustedMaintenance, sqliteTableMaintenanceOperation: _untrustedMaintenanceOperation, sqliteTableRename: _untrustedRename, sqliteTableRenameOperation: _untrustedRenameOperation, sqliteColumns: _untrustedColumns, sqliteColumnsOperation: _untrustedColumnsOperation, sqliteIndexes: _untrustedIndexes, sqliteIndexesOperation: _untrustedIndexesOperation, sqliteWrite: _untrustedWrite, sqliteImportOperation: _untrustedImportOperation, sqliteCreate: _untrustedCreate, sqliteCreateOperation: _untrustedCreateOperation, ...ordinaryEvent } = event; event = ordinaryEvent;
  if (current?.kind === 'sqlite.tableCreate.preview' || current?.kind === 'sqlite.tableCreate.apply') event = { ...event, sqliteCreateOperation: current.kind === 'sqlite.tableCreate.preview' ? 'preview' : 'apply' };
  if (current?.kind.startsWith('sqlite.objects.')) event = { ...event, sqliteObjectsOperation: current.kind === 'sqlite.objects.inspect' ? 'inspect' : current.kind === 'sqlite.objects.preview' ? 'preview' : 'apply' };
  if (current?.sqliteObjects) event = { ...event, sqliteObjects: structuredClone(current.sqliteObjects) };
  if (current?.sqliteObjects?.commitAcknowledged) event = { ...event, status: 'completed', progress: 100, message: sqliteObjectsFactMessage(current.sqliteObjects) };
  if (current?.kind.startsWith('sqlite.tableMaintenance.')) event = { ...event, sqliteTableMaintenanceOperation: current.kind === 'sqlite.tableMaintenance.inspect' ? 'inspect' : current.kind === 'sqlite.tableMaintenance.preview' ? 'preview' : 'apply' };
  if (current?.sqliteTableMaintenance) event = { ...event, sqliteTableMaintenance: structuredClone(current.sqliteTableMaintenance) };
  if (current?.sqliteTableMaintenance?.commitAcknowledged) event = { ...event, status: 'completed', progress: 100, message: sqliteTableMaintenanceFactMessage(current.sqliteTableMaintenance) };
  if (current?.kind.startsWith('sqlite.tableRename.')) event = { ...event, sqliteTableRenameOperation: current.kind === 'sqlite.tableRename.inspect' ? 'inspect' : current.kind === 'sqlite.tableRename.preview' ? 'preview' : 'apply' };
  if (current?.sqliteTableRename) event = { ...event, sqliteTableRename: structuredClone(current.sqliteTableRename) };
  if (current?.sqliteTableRename?.commitAcknowledged) event = { ...event, status: 'completed', progress: 100, message: sqliteTableRenameFactMessage(current.sqliteTableRename) };
  if (current?.kind.startsWith('sqlite.tableRebuild.')) event = { ...event, sqliteTableRebuildOperation: current.kind === 'sqlite.tableRebuild.inspect' ? 'inspect' : current.kind === 'sqlite.tableRebuild.preview' ? 'preview' : 'apply' };
  if (current?.sqliteTableRebuild) event = { ...event, sqliteTableRebuild: structuredClone(current.sqliteTableRebuild) };
  if (current?.sqliteTableRebuild?.commitAcknowledged) event = { ...event, status: 'completed', progress: 100, message: sqliteTableRebuildFactMessage(current.sqliteTableRebuild) };
  if (current?.kind.startsWith('sqlite.columns.')) event = { ...event, sqliteColumnsOperation: current.kind === 'sqlite.columns.inspect' ? 'inspect' : current.kind === 'sqlite.columns.preview' ? 'preview' : 'apply' };
  if (current?.sqliteColumns) event = { ...event, sqliteColumns: structuredClone(current.sqliteColumns) };
  if (current?.sqliteColumns?.commitAcknowledged) event = { ...event, status: 'completed', progress: 100, message: sqliteColumnsFactMessage(current.sqliteColumns) };
  if (current?.kind.startsWith('sqlite.indexes.')) event = { ...event, sqliteIndexesOperation: current.kind === 'sqlite.indexes.inspect' ? 'inspect' : current.kind === 'sqlite.indexes.preview' ? 'preview' : 'apply' };
  if (current?.sqliteIndexes) event = { ...event, sqliteIndexes: structuredClone(current.sqliteIndexes) };
  if (current?.sqliteIndexes?.commitAcknowledged) event = { ...event, status: 'completed', progress: 100, message: sqliteIndexesFactMessage(current.sqliteIndexes) };
  if (current?.kind === 'sqlite.importSource.inspect') event = { ...event, sqliteImportOperation: 'source' };
  if (current?.kind.startsWith('sqlite.tableImport.')) event = { ...event, sqliteImportOperation: current.kind === 'sqlite.tableImport.inspect' ? 'inspect' : current.kind === 'sqlite.tableImport.preview' ? 'preview' : 'apply' };
  if (current?.sqliteWrite) event = { ...event, sqliteWrite: structuredClone(current.sqliteWrite) };
  if (current?.sqliteCreate) event = { ...event, sqliteCreate: structuredClone(current.sqliteCreate) };
  if (current?.sqliteCreate?.commitAcknowledged) event = { ...event, status: 'completed', progress: 100, message: sqliteCreateFactMessage(current.sqliteCreate) };
  if (current?.sqliteWrite?.commitAcknowledged) event = { ...event, status: 'completed', progress: 100, message: current.kind === 'sqlite.tableImport.apply' ? sqliteImportFactMessage(current.sqliteWrite) : sqliteTableEditMessages.committed };
  const syncReceipt = current?.dataSyncReceipt;
  if (syncReceipt) event = { ...event, dataSyncReceipt: structuredClone(syncReceipt), status: dataSyncReceiptStatus(syncReceipt),
    progress: syncReceipt.outcome === 'committed' ? 100 : 0, message: dataSyncReceiptMessage(syncReceipt) };
  const transferReceipt = current?.dataTransferReceipt;
  if (transferReceipt) {
    const status = dataTransferTaskStatus(transferReceipt, current?.status === 'cancelled' ? 'cancelled' : event.status);
    event = { ...event, dataTransferReceipt: transferReceipt, status, message: dataTransferReceiptZh[transferReceipt.outcome],
      progress: status === 'completed' ? 100 : status === 'running' ? Math.min(event.progress, 99) : 0 };
  }
  const savedInsertReceipt = current?.resultInsertReceipt;
  const insertReceipt = savedInsertReceipt?.dialect === 'postgresql'
    ? event.status === 'running' ? savedInsertReceipt : finishPostgresRecordMatchReceipt(savedInsertReceipt, undefined)
    : savedInsertReceipt && advanceResultInsertReceipt(savedInsertReceipt, nativeInsertProgress, event.status !== 'running');
  if (current && insertReceipt) {
    const status = insertReceipt.outcome === 'committed' && (event.status !== 'running' || current.status !== 'running') ? 'completed' :
      current.status !== 'running' ? current.status : event.status === 'completed' ? 'failed' : event.status;
    event = { ...event, status, resultInsertReceipt: insertReceipt, message: resultInsertReceiptMessage(insertReceipt),
      progress: status === 'completed' ? 100 : status === 'running' ? Math.min(99, event.progress) : 0 };
  }
  const candidate = current?.structureSyncReceipt ?? sqliteStructureSyncTasks.get(event.taskId);
  const structureSyncReceipt = current && candidate?.target.dialect === 'sqlite' && candidate.sqliteWriter === current.kind
    ? advanceSqliteStructureReceipt(current, candidate, event.status) : current?.structureSyncReceipt;
  if (structureSyncReceipt) {
    const status = structureSyncTaskStatus(structureSyncReceipt, current?.status === 'cancelled' ? 'cancelled' : event.status);
    const verified = structureSyncReceipt.tables.filter(table => table.stage === 'verified').length;
    event = { ...event, structureSyncReceipt, status, message: structureSyncReceiptZh[structureSyncReceipt.outcome],
      progress: status === 'completed' ? 100 : Math.min(99, Math.round(100 * verified / structureSyncReceipt.planned)) };
  }
  if (current?.kind === 'sqlite.tableEdit.apply') sqliteEdits.observe();
  if (current?.kind === 'table.exportFiltered' || current?.kind === 'sqlite.tableExport' || current?.kind === 'sqlite.queryExport' || current?.kind === 'sqlite.workbookExport' || current?.kind === 'postgres.workbookExport' || current?.kind === 'mysql.workbookExport') tableFilteredExports.observe(event.taskId);
  if (current) {
    // 服务器错误可能回显已绑定值；参数查询的失败细节仅送给当前界面，不写入磁盘任务记录。
    const message = syncReceipt || transferReceipt || structureSyncReceipt || insertReceipt ? event.message : current.kind === 'sqlite.tableRebuild.apply' && current.sqliteTableRebuild ? sqliteTableRebuildFactMessage(current.sqliteTableRebuild) : current.kind === 'sqlite.objects.apply' && current.sqliteObjects ? sqliteObjectsFactMessage(current.sqliteObjects) : current.kind === 'sqlite.tableMaintenance.apply' && current.sqliteTableMaintenance ? sqliteTableMaintenanceFactMessage(current.sqliteTableMaintenance) : current.kind === 'sqlite.tableRename.apply' && current.sqliteTableRename ? sqliteTableRenameFactMessage(current.sqliteTableRename) : current.kind === 'sqlite.columns.apply' && current.sqliteColumns ? sqliteColumnsFactMessage(current.sqliteColumns) : current.kind === 'sqlite.indexes.apply' && current.sqliteIndexes ? sqliteIndexesFactMessage(current.sqliteIndexes) : current.kind === 'sqlite.tableCreate.apply' && current.sqliteCreate ? sqliteCreateFactMessage(current.sqliteCreate) : current.kind === 'sqlite.tableImport.apply' && current.sqliteWrite ? sqliteImportFactMessage(current.sqliteWrite) : current.kind === 'sqlite.tableEdit.apply' && current.sqliteWrite ? sqliteWriteFactMessage(current.sqliteWrite) : persistedTaskMessage(current.kind, event);
    const record = { ...current, status: event.status, progress: event.progress, message,
      ...(structureSyncReceipt && { structureSyncReceipt }),
      ...(insertReceipt && { resultInsertReceipt: insertReceipt }),
      finishedAt: event.status === 'running' ? undefined : (syncReceipt || transferReceipt || structureSyncReceipt || insertReceipt ? current.finishedAt : undefined) ?? new Date().toISOString() };
    tasks.set(event.taskId, record);
    if (event.status !== 'running' || structureSyncReceipt !== current.structureSyncReceipt || insertReceipt !== current.resultInsertReceipt || Date.now() - (lastPersist.get(event.taskId) ?? 0) > 1000) {
      persistAuxiliary(() => store.saveTask(record)); lastPersist.set(event.taskId, Date.now());
    }
  }
  if (deliverInsert && window && !window.isDestroyed()) window.webContents.send('dbark:task', event);
}

/** 每张表的原生状态变化都单独落盘，不等待普通任务进度的节流窗口。 */
function updateStructureSyncTask(task: TaskRecord, receipt: StructureSyncReceipt, cancelled = false) {
  tasks.set(task.id, { ...task, structureSyncReceipt: receipt });
  lastPersist.delete(task.id);
  try { taskEvent({ taskId: task.id, status: cancelled ? 'cancelled' : task.status, progress: 0, message: structureSyncReceiptZh[receipt.outcome] }); }
  catch { /* 本地通知异常不改变引擎回包。 */ }
}

function finishStructureSyncTask(taskId: string, delivery: 'lost' | 'not-sent', cancelled = false) {
  const task = tasks.get(taskId);
  if (task?.structureSyncReceipt?.outcome === 'pending')
    updateStructureSyncTask(task, settleStructureSyncReceipt(task.structureSyncReceipt, delivery), cancelled);
}

/** 只结算原发送任务。晚到的进度事件不能覆盖已经取得的提交事实。 */
function publishDataTransferReceipt(taskId: string, receipt: DataTransferReceipt, cancelled = false) {
  const task = tasks.get(taskId);
  if (task?.dataTransferReceipt?.outcome !== 'pending') return;
  tasks.set(taskId, { ...task, dataTransferReceipt: receipt });
  try { taskEvent({ taskId, status: dataTransferTaskStatus(receipt, cancelled ? 'cancelled' : task.status), progress: 0, message: dataTransferReceiptZh[receipt.outcome] }); }
  catch { /* 通知失败不改变原数据库回包。 */ }
}

/** 先落盘两端的显示名称，原文档或应用意外关闭后仍可定位待核对的目标。 */
function registerDataTransferReceipt(task: TaskRecord, kind: DataTransferReceipt['kind'],
  source: DataTransferReceipt['source'], target: DataTransferReceipt['target']): DataTransferReceipt {
  const receipt = dataTransferReceiptSchema.parse({ kind, source, target, outcome: 'pending', tables: [] });
  const record = { ...task, dataTransferReceipt: receipt, message: dataTransferReceiptZh.pending };
  store.saveTask(record);
  tasks.set(task.id, record);
  return receipt;
}

/** 文件只能来自用户打开/保存对话框；数据库进程收到的是主进程解析后的实际路径。 */
async function chooseFile(input: any): Promise<{ token: string; name: string } | null> {
  if (input.purpose === 'sqlite-database') throw Error('SQLite文件选择必须绑定准确原文档');
  const extension = input.format && dataExportExtension(input.format);
  const filters = extension ? [{ name: `${extension.toUpperCase()} 文件`, extensions: [extension] }, { name: '所有文件', extensions: ['*'] }] : [{ name: '所有文件', extensions: ['*'] }];
  let filePath: string | undefined;
  if (input.purpose === 'export' || input.purpose === 'connection-export') {
    const result = await dialog.showSaveDialog(window!, { title: '导出文件', defaultPath: input.suggestedName, filters });
    filePath = result.canceled ? undefined : result.filePath;
  } else {
    const result = await dialog.showOpenDialog(window!, { title: '选择文件', properties: ['openFile'], filters });
    filePath = result.canceled ? undefined : result.filePaths[0];
  }
  if (!filePath) return null;
  const token = randomUUID(); files.set(token, { path: filePath, purpose: input.purpose, format: input.format });
  return { token, name: basename(filePath) };
}

/** 批次授权仅供原文档的扫描、预检和一次提交，子令牌不能经普通文件接口解出路径。 */
async function chooseImportBatch(target: ImportBatchChoose, owner?: MainInvocation) {
  columnsMain.assertCapturedOwner(owner);
  const revision = store.connectionRevision();
  const check = () => {
    columnsMain.assertCapturedOwner(owner);
    connectionConfig.assertAvailable(target.connectionId);
    const profile = store.connections().find(profile => profile.id === target.connectionId);
    if (!profile) throw Error(importBatchInvalid);
    const { dialect } = profile;
    if (shuttingDown || revision !== store.connectionRevision()) throw Error(importBatchInvalid);
    if (dialect === 'postgresql') {
      if (target.format !== 'xlsx') throw Error(importBatchInvalid);
    } else if (dialect === 'sqlite') {
      if (target.database !== 'main' || !profile.sqlite.filePath || profile.pendingFiles?.length) throw Error(importBatchInvalid);
    } else if (dialect !== 'mysql' && dialect !== 'mariadb') throw Error(importBatchInvalid);
    return profile;
  };
  check();
  if (choosingImportBatch) throw Error('已有批量导入文件选择正在进行');
  choosingImportBatch = true;
  try {
    return await queryFileOperation(async () => {
      const extension = dataExportExtension(target.format);
      const chosen = await dialog.showOpenDialog(owner!.owner.window, {
        title: '选择批量导入文件', properties: ['openFile', 'multiSelections'],
        filters: [{ name: target.format.toUpperCase(), extensions: target.format === 'csv' ? [extension, 'tsv'] : [extension] }],
      });
      const profile = check();
      if (chosen.canceled) return null;
      if (chosen.filePaths.length < 2 || chosen.filePaths.length > importBatchLimit ||
          new Set(chosen.filePaths).size !== chosen.filePaths.length) throw Error(`请选择 2 至 ${importBatchLimit} 个不同文件`);
      const selected = new Map(chosen.filePaths.map(path => [randomUUID(), path]));
      const token = randomUUID();
      const workbooks = target.format === 'xlsx' ? new Map<string, Awaited<ReturnType<typeof listExcelWorkbookSource>>>() : undefined;
      if (workbooks) for (const [index, [fileToken, path]] of [...selected].entries()) {
        try {
          // SQLite 先排除目标库、日志和硬链接，随后只读取同一份授权工作簿。
          const control = { check };
          const identity = profile.dialect === 'sqlite' ? await assertSqliteImportSource(path, profile, control) : undefined;
          const workbook = await listExcelWorkbookSource({ filePath: path, checkCancelled: check });
          if (profile.dialect === 'sqlite') await assertSqliteImportSource(path, profile, control, identity);
          workbooks.set(fileToken, workbook);
        } catch (reason) {
          check();
          throw Error(`第 ${index + 1} 本工作簿无法读取目录。${reason instanceof Error ? reason.message : '读取失败'}`);
        }
      }
      check();
      importBatchGrant = { token, owner: owner!, target, dialect: profile.dialect, revision, files: selected, paths: [...selected.values()], workbooks, preflights: new Map() };
      return { token, files: [...selected].map(([token, path]) => ({
        token, name: basename(path), ...(workbooks ? { sheets: workbooks.get(token)!.sheets } : {}),
      })) };
    });
  } finally { choosingImportBatch = false; }
}

/** 预检凭证绑定原字节、文件解释和映射。任务编号和 UI 状态都不能替代它。 */
function batchPreflightKey(input: FileImportPreflightInput): string {
  return JSON.stringify([input.format, input.encoding, input.csvDelimiter, input.csvHasHeader, input.csvRowRange, input.xmlOptions, input.txtOptions, input.excelOptions,
    input.expectedSource?.sha256, input.expectedSource?.bytes, input.conflict, Object.entries(input.mapping).sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)]);
}

function batchImportPath(command: Command, input: FileImportPreflightInput & { batch?: ImportBatch }, owner?: MainInvocation) {
  const grant = importBatchGrant;
  const filePath = grant?.files.get(input.fileToken);
  if (!grant || grant.dialect !== 'mysql' && grant.dialect !== 'mariadb' || !filePath || (input.batchToken ?? input.batch?.token) !== grant.token) throw Error(importBatchInvalid);
  columnsMain.assertCapturedOwner(owner);
  if (!columnsMain.sharesDocumentOwner(grant.owner, owner!) || shuttingDown || store.connectionRevision() !== grant.revision ||
      grant.target.format !== input.format || command !== 'files.inspectImport' && (input.connectionId !== grant.target.connectionId ||
      input.database !== grant.target.database || input.table !== grant.target.table)) throw Error(importBatchInvalid);
  if (input.format === 'xlsx' && command !== 'files.import') {
    const workbook = grant.workbooks?.get(input.fileToken);
    if (!workbook?.sheets.some(sheet => sheet.id === input.excelOptions?.sheetId)) throw Error(importBatchInvalid);
    if (command === 'files.preflight' && (input.expectedSource?.sha256 !== workbook.source.sha256 ||
        input.expectedSource?.bytes !== workbook.source.bytes))
      throw Error('工作簿在读取目录后已变化，请重新选择');
  }
  if (command === 'files.inspectImport') { grant.preflights.delete(input.fileToken); return { filePath }; }
  if (command === 'files.preflight') {
    if (!input.expectedSource) throw Error('批次预检需要已扫描的原文件指纹');
    grant.preflights.set(input.fileToken, { taskId: input.taskId });
    return { filePath };
  }
  const batch = input.batch;
  if (command !== 'files.import' || batch?.token !== grant.token || batch.sources.length !== grant.files.size ||
      [...grant.files.keys()].some((token, index) => token !== batch.sources[index].fileToken)) throw Error(importBatchInvalid);
  for (const source of batch.sources) {
    const proof = grant.preflights.get(source.fileToken);
    const workbookOptions = input.format === 'xlsx' && input.excelOptions && source.sheetId
      ? { excelOptions: { ...input.excelOptions, sheetId: source.sheetId } } : {};
    if (proof?.key !== batchPreflightKey({ ...input, ...workbookOptions, expectedSource: source.expectedSource }) ||
        proof.schema !== batch.schemaFingerprint || proof.records !== source.records) throw Error('批次预检已失效，请按当前映射重新预检全部文件');
  }
  importBatchGrant = undefined;
  return { filePath, batchFiles: batch.sources.map(({ fileToken, ...source }) => ({ ...source, filePath: grant.files.get(fileToken)! })) };
}

/** 原生选择前后核同一文档，SQLite令牌只在独立能力表中，不能由通用路径接口解出。 */
async function chooseSqliteFile(owner: MainInvocation | undefined, connectionId: string) {
  columnsMain.assertCapturedOwner(owner);
  return queryFileOperation(async () => {
    columnsMain.assertCapturedOwner(owner);
    const result = await dialog.showOpenDialog(window!, { title: '选择SQLite数据库文件', properties: ['openFile'], filters: [{ name: 'SQLite数据库', extensions: ['sqlite', 'sqlite3', 'db', 'db3'] }, { name: '所有文件', extensions: ['*'] }] });
    columnsMain.assertCapturedOwner(owner);
    return result.canceled || !result.filePaths[0] ? null : sqliteFiles.register(owner!, result.filePaths[0], connectionId);
  });
}

/** 原生确认只创建新文件；原文档与新建身份核验后才签发用途令牌，不保存连接或打开用户会话。 */
async function createSqliteFile(owner: MainInvocation | undefined, connectionId: string) {
  const assertOwner = () => { columnsMain.assertCapturedOwner(owner); if (shuttingDown) throw Error('客户端正在退出，不能新建SQLite数据库文件'); };
  assertOwner();
  return queryFileOperation(async () => {
    assertOwner();
    const chosen = await dialog.showSaveDialog(owner!.owner.window, { title: '新建SQLite数据库文件', defaultPath: '新数据库.sqlite', filters: [{ name: 'SQLite数据库', extensions: ['sqlite', 'sqlite3', 'db', 'db3'] }] });
    assertOwner();
    if (chosen.canceled || !chosen.filePath) return null;
    const created = await createSqliteDatabaseFile(chosen.filePath, { assertOwner });
    try { assertOwner(); return sqliteFiles.register(owner!, created.path, connectionId, created); }
    catch (reason) { throw Error('SQLite文件已创建，但原选择已失效，连接未保存；请重新选择已创建文件，勿重复新建', { cause: reason }); }
  });
}

/**
 * 备份只接受已授权连接。恢复只接受本次原生选择的文件。两者统一发布到用户选中的全新路径，
 * 不借通用令牌或渲染进程传入的绝对路径获得文件权限。
 */
async function copySqliteFile(input: SqliteDatabaseCopyInput, owner: MainInvocation | undefined) {
  columnsMain.assertCapturedOwner(owner);
  if (sqliteCopyTask || shuttingDown) throw Error('已有 SQLite 整库任务或客户端正在退出');
  const revision = store.connectionRevision(), text = sqliteDatabaseCopyZh;
  const task = { id: randomUUID(), owner: owner!, abort: new AbortController() };
  const assertOwner = () => {
    columnsMain.assertCapturedOwner(owner);
    if (revision !== store.connectionRevision() || sqliteCopyTask !== task || task.abort.signal.aborted) throw Error('原窗口或连接配置已变化');
    if (input.mode === 'backup') connectionConfig.assertAvailable(input.connectionId);
  };
  sqliteCopyTask = task;
  try {
    return await queryFileOperation(async () => {
      assertOwner();
      const filters = [{ name: text.fileType, extensions: ['sqlite', 'sqlite3', 'db', 'db3'] }];
      let path: string;
      if (input.mode === 'backup') {
        const profile = store.connections().find(value => value.id === input.connectionId);
        if (profile?.dialect !== 'sqlite' || !profile.sqlite.filePath || profile.pendingFiles?.length) throw Error('请先保存已授权的 SQLite 文件连接');
        path = profile.sqlite.filePath;
      } else {
        const chosen = await dialog.showOpenDialog(task.owner.owner.window, { title: text.chooseBackup, properties: ['openFile'], filters });
        if (chosen.canceled || !chosen.filePaths[0]) return null;
        path = chosen.filePaths[0];
      }
      assertOwner();
      const source = sqliteBackupFileIdentity(path);
      if (input.mode === 'backup' && source.path !== path) throw Error('SQLite 连接文件位置已变化，请重新授权');
      const chosen = await dialog.showSaveDialog(task.owner.owner.window, { title: input.mode === 'backup' ? text.backup : text.restoreAs, defaultPath: input.mode === 'backup' ? text.backupName : text.restoreName, filters });
      if (chosen.canceled || !chosen.filePath) return null;
      assertOwner();
      const target = chosen.filePath;
      const release = await exportReservations.acquire(target);
      try {
        assertOwner();
        await assertSqliteExportDestination(target, store.connections());
        assertOwner();
        const record: TaskRecord = { id: task.id, kind: 'sqlite.databaseCopy.' + input.mode, status: 'running', progress: 0, message: text.running, startedAt: new Date().toISOString() };
        tasks.set(task.id, record);
        taskEvent({ taskId: task.id, status: 'running', progress: 0, message: text.running });
        try {
          const result = await publishSqliteDatabaseCopy(source, target, { assertOwner, signal: task.abort.signal });
          taskEvent({ taskId: task.id, status: 'completed', progress: 100, message: result.cleanupPending ? text.cleanupPending : text.finished });
          return result;
        } catch (error) {
          const cancelled = task.abort.signal.aborted && error instanceof Error && error.message === text.cancelled;
          taskEvent({ taskId: task.id, status: cancelled ? 'cancelled' : 'failed', progress: 0, message: cancelled ? text.cancelled : text.failed });
          throw error;
        }
      } finally { release(); }
    });
  } finally { sqliteCopyTask = undefined; }
}

/** SQL结果文件选择绑定本主文档和准确预览；原生对话框等待中撤销的映射不能领取迟到令牌。 */
async function chooseResultSqlFile(input: any, owner: MainInvocation | undefined) {
  columnsMain.assertCapturedOwner(owner); resultSqlPreviews.beginChoice(input.resultSqlPreviewId, owner!.owner.document);
  const selected = await chooseFile(input);
  try { columnsMain.assertCapturedOwner(owner); if (selected) resultSqlPreviews.bindFile(input.resultSqlPreviewId, owner!.owner.document, selected.token); return selected; }
  catch (error) { if (selected) files.delete(selected.token); throw error; }
}

/** 完整INSERT选择不执行SQL；原生等待两侧检查真实文档，迟到失败只删自己的令牌。 */
async function chooseQueryInsertFile(input:any,owner:MainInvocation|undefined){
  columnsMain.assertCapturedOwner(owner);if(shuttingDown)throw Error(resultSqlZh.shuttingDown);
  const selected=await chooseFile(input);
  try{columnsMain.assertCapturedOwner(owner);if(selected)queryInsertExports.bind(selected.token,owner!);return selected;}
  catch(error){if(selected)files.delete(selected.token);throw error;}
}

/** 布局请求到达即先撤销空闲依据；包括校验失败，只有完整保存成功才恢复可信标签事实。 */
function validateMainCommand(command: string, input: unknown) {
  if (command === 'settings.save') rendererSettingsCurrent = false;
  return validateCommand(command, input);
}

/** 正常退出等待已授权的小型文件操作，防止中途退出留下未关闭的临时文件。 */
async function queryFileOperation<T>(action: () => Promise<T>, allowShutdown = false): Promise<T> {
  if (shuttingDown && !allowShutdown) throw new Error('客户端正在退出，不能开始文件操作');
  const operation = action(); queryFileOperations.add(operation);
  try { return await operation; } finally { queryFileOperations.delete(operation); }
}

/** 长文件预检先沿原任务通道取消，再由文件等待集合等待真实收尾；不预先落定任务状态。 */
async function cancelFileImportPreflights(): Promise<void> {
  for (const operation of postgresImportChecks.values()) operation.controller.abort();
  const stopping: Promise<unknown>[] = [];
  for (const task of tasks.values()) if (task.kind === 'files.preflight' && task.status === 'running') {
    const preparing = preparingTasks.get(task.id);
    if (preparing) preparing.cancelled = true;
    else stopping.push(broker.request('query.cancel', { taskId: task.id }));
  }
  await Promise.allSettled(stopping);
}

/** 小型 SQL 保存也占用目标直到原子操作清理完毕，避免与长任务并发覆盖。 */
async function writeSelectedQuery(input: { fileToken: string; sql: string; encoding: QueryFileEncoding }): Promise<void> {
  const path = resolveFileToken(files, input.fileToken, 'export', 'sql');
  const release = await exportReservations.acquire(path);
  try {
    await assertSqliteExportDestination(path, store.connections());
    await writeQueryFile(path, input.sql, input.encoding);
  } finally { release(); }
}

/** 文件任务先持久化固定概要，禁止复用任何既有任务编号，不借用数据库连接。 */
function registerQueryFileSourceTask(taskId: string, command: Command): void {
  if (tasks.has(taskId)) throw Error('任务编号已使用，请创建新的文件任务');
  const task: TaskRecord = { id: taskId, kind: command, status: 'running', progress: 0, message: '正在处理SQL文件；正文与路径未写入任务概要', startedAt: new Date().toISOString() };
  try { store.saveTask(task); } catch { throw Error('本地文件任务记录未保存，尚未开始文件IO'); }
  tasks.set(taskId, task);
}

/** 分派前检查配置保存锁，防止检查通过后另一个请求用旧凭据抢先建连。 */
/** 结果写入独立登记原任务，只向引擎注入Main解密配置和修订，正文不进入历史。 */
async function runResultInsert(command: 'result.insertPreview' | 'result.insertApply', input: ResultInsertPreviewInput | ResultInsertApplyInput,
  revision: number, write?: ResultInsertWriteBinding): Promise<unknown> {
  const taskId = input.taskId;
  if (shuttingDown || tasks.has(taskId) || completionTasks.has(taskId) || savedQueryPages?.owns(taskId) || historyPages?.owns(taskId) ||
      historyDelete?.owns(taskId) || store.tasks().some(task => task.id === taskId)) throw Error('结果写入任务编号已使用或客户端正在退出');
  connectionConfig.assertAvailable(input.connectionId);
  const profile = store.resolveConnection(input.connectionId), startedAt = new Date().toISOString();
  const task: TaskRecord = { id: taskId, kind: command, status: 'running', progress: 0, message: '正在检查查询结果写入；字段值仅存内存', startedAt };
  if (write) {
    task.resultInsertReceipt = resultInsertReceiptSchema.parse({ connection: profile.name, dialect: profile.dialect,
      database: write.target.database, table: write.target.table, rows: write.rows, mode: write.conflict?.mode ?? 'append', outcome: 'pending' });
    task.message = resultInsertReceiptMessage(task.resultInsertReceipt);
  }
  let sent = false;
  try {
    // 首次落盘失败不留下永久running任务，也不能进入数据库发送阶段。
    store.saveTask(task); tasks.set(taskId, task);
    if (revision !== store.connectionRevision()) throw Error('连接配置已变化，请重新预览');
    sent = true;
    const result = await broker.request(command, { ...input, profile, connectionRevision: revision });
    const current = tasks.get(taskId);
    if (write && current?.resultInsertReceipt) {
      const applied = resultInsertApplyOutputSchema.safeParse(result);
      if (applied.success && applied.data.target.connectionId === write.target.connectionId &&
          applied.data.target.database === write.target.database && applied.data.target.table === write.target.table) {
        const receipt = confirmResultInsertReceipt(current.resultInsertReceipt, applied.data.rows, applied.data.conflictCounts);
        if (receipt !== current.resultInsertReceipt) {
          tasks.set(taskId, { ...current, resultInsertReceipt: receipt });
          taskEvent({ taskId, status: 'completed', progress: 100, message: resultInsertReceiptMessage(receipt) });
        }
      }
    }
    if (tasks.get(taskId)?.status === 'running') taskEvent({ taskId, status: 'completed', progress: 100, message: '结果写入任务结束', resultInsert: resultInsertProgress.get(taskId) });
    return result;
  } catch (error) {
    const last = resultInsertProgress.get(taskId);
    if (!tasks.has(taskId) || tasks.get(taskId)?.status === 'running') taskEvent({ taskId, status: 'failed', progress: task.progress, message: '结果写入未正常完成；请核对目标表，不要自动重试', resultInsert: last ?? { phase: 'finished', rows: 0, totalRows: 0, dmlMayHaveBeenSent: sent && command === 'result.insertApply', commitMayHaveBeenSent: sent && command === 'result.insertApply', commitAcknowledged: false, rollbackAcknowledged: false, transactionProtected: false, outcome: sent && command === 'result.insertApply' ? 'unknown' : 'not-sent' } });
    throw error;
  }
}

/** 先保存脱敏任务概要，再解密原配置；原值快照与赋值仅交给同一实际Engine请求。 */
async function runTableFilteredUpdate(command: 'table.filteredUpdate.preview' | 'table.filteredUpdate.apply', input: TableFilteredUpdatePreviewInput | TableFilteredUpdateApplyInput, revision: number): Promise<unknown> {
  const taskId = input.taskId;
  if (shuttingDown || tasks.has(taskId) || completionTasks.has(taskId) || savedQueryPages?.owns(taskId) || historyPages?.owns(taskId) || historyDelete?.owns(taskId)) throw Error('填充任务编号已使用或客户端正在退出');
  connectionConfig.assertAvailable(input.connectionId);
  const task: TaskRecord = { id: taskId, kind: command, status: 'running', progress: 0, message: '正在处理全部筛选行填充；条件、原值及赋值未保存在任务概要', startedAt: new Date().toISOString() };
  let sent = false;
  try {
    store.saveTask(task); tasks.set(taskId, task);
    if (shuttingDown || revision !== store.connectionRevision()) throw Error('连接配置已变化，请重新预览');
    connectionConfig.assertAvailable(input.connectionId);
    const profile = store.resolveConnection(input.connectionId);
    sent = true;
    const result = await broker.request(command, { ...input, profile, connectionRevision: revision });
    if (tasks.get(taskId)?.status === 'running') taskEvent({ taskId, status: 'completed', progress: 100, message: '全部筛选行填充原任务已结束', tableFilteredUpdate: filteredUpdateProgress.get(taskId) });
    return result;
  } catch (error) {
    const last = filteredUpdateProgress.get(taskId), applying = sent && command === 'table.filteredUpdate.apply';
    if (!tasks.has(taskId) || tasks.get(taskId)?.status === 'running') taskEvent({ taskId, status: 'failed', progress: task.progress, message: '全部筛选行填充未正常结束，请核对目标；不会自动重放', tableFilteredUpdate: last ?? { phase: 'finished', rows: 0, totalRows: 0, snapshotBytes: 0, dmlMayHaveBeenSent: applying, commitMayHaveBeenSent: applying, commitAcknowledged: false, rollbackAcknowledged: false, transactionProtected: false, outcome: applying ? 'unknown' : 'not-sent' } });
    throw error;
  }
}

/** 先保存脱敏任务概要，再解密原配置；原值快照仅交给同一实际Engine请求。 */
async function runTableFilteredDelete(command: 'table.filteredDelete.preview' | 'table.filteredDelete.apply', input: TableFilteredDeletePreviewInput | TableFilteredDeleteApplyInput, revision: number): Promise<unknown> {
  const taskId = input.taskId;
  if (shuttingDown || tasks.has(taskId) || completionTasks.has(taskId) || savedQueryPages?.owns(taskId) || historyPages?.owns(taskId) || historyDelete?.owns(taskId)) throw Error('删除任务编号已使用或客户端正在退出');
  connectionConfig.assertAvailable(input.connectionId);
  const task: TaskRecord = { id: taskId, kind: command, status: 'running', progress: 0, message: '正在处理全部筛选行删除；条件及原值未保存在任务概要', startedAt: new Date().toISOString() };
  let sent = false;
  try {
    store.saveTask(task); tasks.set(taskId, task);
    if (shuttingDown || revision !== store.connectionRevision()) throw Error('连接配置已变化，请重新预览');
    connectionConfig.assertAvailable(input.connectionId);
    const profile = store.resolveConnection(input.connectionId);
    sent = true;
    const result = await broker.request(command, { ...input, profile, connectionRevision: revision });
    if (tasks.get(taskId)?.status === 'running') taskEvent({ taskId, status: 'completed', progress: 100, message: '全部筛选行删除原任务已结束', tableFilteredDelete: filteredDeleteProgress.get(taskId) });
    return result;
  } catch (error) {
    const last = filteredDeleteProgress.get(taskId), applying = sent && command === 'table.filteredDelete.apply';
    if (!tasks.has(taskId) || tasks.get(taskId)?.status === 'running') taskEvent({ taskId, status: 'failed', progress: task.progress, message: '全部筛选行删除未正常结束，请核对目标；不会自动重放', tableFilteredDelete: last ?? { phase: 'finished', rows: 0, totalRows: 0, snapshotBytes: 0, dmlMayHaveBeenSent: applying, commitMayHaveBeenSent: applying, commitAcknowledged: false, rollbackAcknowledged: false, transactionProtected: false, outcome: applying ? 'unknown' : 'not-sent' } });
    throw error;
  }
}

const postgresTableOwners = new WeakMap<object, string>();
const postgresRecordMatchPreviews = new PostgresRecordMatchPreviews();

/** 先持久化由 Main 签发的任务，再提交原预览。在途连接断开时不公布猜测的结果。 */
async function runPostgresRecordMatch(receipt: ResultInsertReceipt, apply: () => Promise<import('../shared/postgresTable').PostgresTableOutcome>) {
  const taskId = randomUUID();
  const task: TaskRecord = { id: taskId, kind: postgresRecordMatchTaskKind, status: 'running', progress: 0,
    message: resultInsertReceiptMessage(receipt), startedAt: new Date().toISOString(), resultInsertReceipt: receipt };
  try { store.saveTask(task); }
  catch { return { outcome: 'notSent' as const, affected: 0, message: '任务回执未能保存，记录写入尚未发送' }; }
  tasks.set(taskId, task);
  try {
    try { taskEvent({ taskId, status: 'running', progress: 0, message: task.message }); }
    catch { /* 写入已登记，通知异常不改变写入授权。 */ }
    const result = await apply();
    const settled = finishPostgresRecordMatchReceipt(receipt, result);
    tasks.set(taskId, { ...tasks.get(taskId)!, resultInsertReceipt: settled });
    try { taskEvent({ taskId, status: settled.outcome === 'committed' ? 'completed' : 'failed', progress: 100, message: resultInsertReceiptMessage(settled) }); }
    catch { /* 通知失败不能抹掉数据库已经返回的事务结果。 */ }
    return result;
  } catch (reason) {
    taskEvent({ taskId, status: 'failed', progress: 0, message: 'PostgreSQL 记录写入未取得回执' });
    throw reason;
  }
}
const monitorSignals = new ServerMonitorSignals(id => {
  const epoch = tableValueOptionsConnectionOwners.get(id) ?? {};
  tableValueOptionsConnectionOwners.set(id, epoch);
  return epoch;
});
const postgresExportFiles = new WeakMap<object, { token: string; format: string; path: string; expires: number }>();
const mysqlSqlFileSources = new WeakMap<object, Partial<Pick<MysqlSqlFileChooseInput, 'connectionId' | 'database'>> &
  Pick<MysqlSqlFileChooseInput, 'encoding'> & { token: string; revision: number; source: MysqlSqlFileSource; expires: number }>();
const postgresSqlFileSources = new WeakMap<object, Partial<PostgresSqlFileChooseInput> & {
  token: string; revision: number; source: PostgresSqlFileSource; expires: number }>();
const sqlFileInspections = new Map<object, { id: string; controller: AbortController }>();
const postgresRestoreTargets = new WeakMap<object, PostgresSqlFileChooseInput & { revision: number;
  verified?: Pick<PostgresRestoreTargetFacts, 'stamp' | 'serverStamp'> & { token: string; expires: number } }>();
const sqlFileChoosing = new WeakSet<object>();
const mysqlDumpTools = new WeakMap<object, { token: string; tool: MysqlDumpTool }>();
const mysqlBackupFiles = new WeakMap<object, MysqlDatabaseBackupChooseInput & { token: string; path: string; revision: number; expires: number }>();
const postgresDumpTools = new WeakMap<object, { token: string; tool: PostgresNativeTool<'pg_dump'> }>();
const postgresDatabaseBackupFiles = new WeakMap<object, PostgresDatabaseBackupChooseInput & {
  path: string; token: string; revision: number; expires: number;
}>();
const databaseBackupChoosing = new WeakSet<object>();
const postgresExportChoosing = new WeakSet<object>();
const postgresImportPreparing = new WeakSet<object>();
const postgresImportFiles = new WeakMap<object, { token: string; target: PostgresTableImportChooseInput; source: PostgresImportSource; conflictKeys: PostgresImportKey[]; revision: number; expires: number }>();
interface SqlitePostgresImportGrant {
  token: string; owner: string; target: PostgresSqliteImportPreviewInput; snapshot: SqlitePostgresPreview;
  conflictKeys: PostgresImportKey[]; revision: number; expires: number;
}
const postgresSqliteImports = new WeakMap<object, SqlitePostgresImportGrant>();
const sqliteMysqlTransfers = new WeakMap<object, { previewId: string; request: SqliteMysqlTransferPreviewInput;
  revision: number; expires: number; schemaKey: string; sha256: string }>();
const crossEngineSyncPreviews = new CrossEngineSyncPreviews();
const postgresImportChecks = new Map<string, { owner: ColumnsInvocation; controller: AbortController }>();
const mysqlViewRenamePlans = new Map<string, {
  owner: ColumnsInvocation; target: MysqlViewRenameTarget; revision: number; expires: number; stamp: string;
}>();
const postgresImportTaskOwners = new Map<string, ColumnsInvocation>();
const mysqlJoinPreviewOwners = new Map<string, ColumnsInvocation>();
const sqlFileTaskOwners = new Map<string, ColumnsInvocation>();
const postgresScopedTaskOwners = new Map<string, MainInvocation>();
const sqliteNetworkCreates = new WeakMap<object, { token: string; request: SqlitePostgresCreateInput | SqliteMysqlCreateInput;
  family: 'postgres' | 'mysql'; confirmation: string; snapshot: SqlitePostgresPreview; revision: number; expires: number }>();
const sqliteNetworkCreating = new Map<string, object>();
const sqliteTransferDependencyOwners = new Map<string, MainInvocation>();
const mysqlStagedTaskOwners = new Map<string, MainInvocation>();
const postgresStructureScripts = new PostgresStructureScripts();
const sqliteStructureScripts = new SqliteStructureScripts();
const sqliteStructureSyncPlans = new SqliteStructureSyncPlans();
const sqliteStructureSyncTasks = new Map<string, StructureSyncReceipt>();
const structureScriptChoosing = new WeakSet<object>();
const mysqlStructureScriptExports = new WeakMap<object, { invalidated: boolean }>();
const crossEngineStructureReports = new CrossEngineStructureReports();

function networkCompareOwner(owner: MainInvocation): string {
  const document = owner.owner.document;
  let id = postgresTableOwners.get(document);
  if (!id) { id = randomUUID(); postgresTableOwners.set(document, id); }
  return id;
}

/** 将来源指纹与目标预览绑定到原文档，复核结束前不给网络引擎发送任何写入。 */
async function runSqliteNetworkCreate(family: 'postgres' | 'mysql',
  input: SqlitePostgresCreateInput | SqliteMysqlCreateInput | SqlitePostgresCreateApply | SqliteMysqlCreateApply | PostgresCreateTableApply,
  invocation: MainInvocation | undefined) {
  columnsMain.assertCapturedOwner(invocation);
  const document = invocation!.owner.document, owner = networkCompareOwner(invocation!);
  const grant = sqliteNetworkCreates.get(document);
  const revision = store.connectionRevision();
  const profile = store.resolveConnection(input.connectionId);
  const dialect = profile.dialect;
  if (dialect === 'sqlite' || (family === 'postgres') !== (dialect === 'postgresql'))
    throw Error('目标连接的数据库类型已变化');
  const release = (token: string, database: string, connectionRevision: number) =>
    broker.request(`${family}.createTable.sqlite.release`, { connectionId: input.connectionId, database, profile, token, owner, connectionRevision });
  const matches = 'token' in input && grant?.token === input.token && grant.family === family && grant.request.connectionId === input.connectionId &&
    grant.request.database === input.database;
  if (!('taskId' in input)) {
    if (matches) { sqliteNetworkCreates.delete(document); await release(grant.token, input.database, grant.revision); }
    return;
  }
  const previewing = 'source' in input;
  const request = previewing ? input : matches && grant.revision === revision && grant.expires > Date.now() ? grant.request : undefined;
  if (!request) return { outcome: 'notSent', message: 'SQLite 新表传输的原预览已失效，请重新预览' } satisfies PostgresCreateTableOutcome;
  if (!previewing && input.confirmation !== grant?.confirmation) throw Error('请逐字输入预览中的目标表名');
  const { taskId } = input;
  if (shuttingDown || [...sqliteNetworkCreating.values()].includes(document) || tasks.has(taskId) || completionTasks.has(taskId) ||
      preparingTasks.has(taskId) || broker.isSqliteTask(taskId) || mysqlStagedTaskOwners.has(taskId) ||
      postgresScopedTaskOwners.has(taskId) || postgresScopedTaskOwners.size >= 32)
    throw Error('SQLite 新表传输任务繁忙或编号重复');
  const preparing = { cancelled: false, connectionIds: [request.source.connectionId, request.connectionId] };
  const check = () => {
    columnsMain.assertCapturedOwner(invocation);
    if (preparing.cancelled || shuttingDown || store.connectionRevision() !== revision)
      throw Error('SQLite 来源复核已取消或连接已变化');
    for (const id of preparing.connectionIds) connectionConfig.assertAvailable(id);
  };
  check();
  const sourceProfile = store.resolveConnection(request.source.connectionId);
  if (sourceProfile.dialect !== 'sqlite') throw Error('来源必须是已保存的 SQLite 连接');
  const selection = { mode: request.mode, columns: request.columns.map(field => field.source),
    ...(family === 'mysql' ? { mysqlKeys: request.columns.filter(field => request.primaryKey.includes(field.name)).map(field => field.source) } : {}) };
  const capture = (write?: import('./sqlitePostgresImport').SqlitePostgresSnapshotWrite): Promise<SqlitePostgresPreview> =>
    broker.request('sqlite.tableTransfer.postgresSnapshot', { source: request.source, taskId, assertCurrent: check, selection, write });
  sqliteNetworkCreating.set(taskId, document);
  postgresScopedTaskOwners.set(taskId, invocation!);
  preparingTasks.set(taskId, preparing);
  let spool: Awaited<ReturnType<typeof createSqlitePostgresSpool>> | undefined;
  const snapshotFile = async (source: SqlitePostgresPreview): Promise<SqliteMysqlSnapshot | undefined> => {
    if (!spool) return undefined;
    await spool.close();
    return source.records ? { sqliteSnapshot: true, options: sqlitePostgresImportOptions,
      path: spool.path, header: source.header, bytes: source.bytes, sha256: source.sha256, records: source.records, schemaKey: source.schemaKey } : undefined;
  };
  let receipt: SqliteMysqlCreateOutcome | undefined;
  let transfer: DataTransferReceipt | undefined;
  let sent = false;
  sqliteNetworkCreates.delete(document);
  try {
    if (previewing) {
      if (request.mode === 'data' && request.columns.some(field => field.jsonType)) spool = await createSqlitePostgresSpool();
      const snapshot = await capture(spool?.write);
      const file = await snapshotFile(snapshot);
      check();
      const result: PostgresCreateTablePreview & { confirmation?: string } = await broker.request(`${family}.createTable.sqlite.preview`, { ...request, profile, owner,
        connectionRevision: revision, facts: { records: snapshot.records, types: snapshot.types, widths: snapshot.widths }, snapshot: file });
      const confirmation = 'schema' in request ? sqlitePostgresCreateConfirmation(request.schema, request.name) : result.confirmation;
      try {
        check();
        if (!confirmation) throw Error('目标没有返回新表确认名称');
      }
      catch (reason) { await release(result.token, input.database, revision).catch(() => undefined); throw reason; }
      sqliteNetworkCreates.set(document, { token: result.token, request, family, confirmation, snapshot, revision, expires: Date.now() + 300_000 });
      const preview: SqlitePostgresCreatePreview = { ...result, records: snapshot.records, confirmation };
      return preview;
    }
    const original = grant!.snapshot;
    transfer = registerDataTransferReceipt({ id: taskId, kind: `${family}.createTable.sqlite.apply`, status: 'running',
      progress: 0, startedAt: new Date().toISOString(), message: dataTransferReceiptZh.pending }, family === 'mysql' ? 'sqlite-mysql-create' : 'cross-engine',
    { connection: sourceProfile.name, database: 'main', dialect: 'sqlite' },
    { connection: profile.name, database: request.database, dialect });
    if (original.records) spool = await createSqlitePostgresSpool();
    check();
    const verified = await capture(spool?.write);
    check();
    if (verified.schemaKey !== original.schemaKey || verified.records !== original.records ||
        verified.bytes !== original.bytes || verified.sha256 !== original.sha256 ||
        verified.types?.some((type, index) => type !== original.types?.[index]))
      throw Error('SQLite 来源在预览后已变化，请重新预览');
    const snapshot = await snapshotFile(verified);
    check();
    preparingTasks.delete(taskId);
    sent = true;
    receipt = await broker.request(`${family}.createTable.sqlite.apply`, { ...input, profile, owner, connectionRevision: revision, snapshot });
  } catch (reason) {
    if (previewing) throw reason;
    if (!sent) await release(input.token, input.database, revision).catch(() => undefined);
    receipt = sent ? { outcome: 'unknown', message: '目标数据库的提交回执丢失，请核对目标表后再操作' }
      : { outcome: 'notSent', ...(preparing.cancelled ? { cancelled: true as const } : {}),
        message: reason instanceof Error ? reason.message : String(reason) };
  } finally {
    if (spool) {
      try { await spool.dispose(); }
      catch { if (receipt) receipt.message += '；本次 SQLite 临时快照清理异常'; }
    }
    preparingTasks.delete(taskId);
    postgresScopedTaskOwners.delete(taskId);
    sqliteNetworkCreating.delete(taskId);
  }
  if (transfer && receipt) {
    const outcomes = { rolledBack: 'rolled-back', notSent: 'not-sent', notPublished: 'not-published', publishedUnverified: 'published-unverified' } as const;
    const outcome = receipt.outcome === 'committed' || receipt.outcome === 'unknown' ? receipt.outcome : outcomes[receipt.outcome];
    publishDataTransferReceipt(taskId, settleSqliteTransferReceipt(transfer, outcome, receipt.table ? { tables: [{
      sourceName: request.source.table, name: receipt.table, structure: 'created',
      rows: receipt.copiedRows === undefined ? null : Number(receipt.copiedRows),
    }] } : undefined), receipt.cancelled);
  }
  return receipt;
}

/** 退出时先取消还在读取或写入的任务，再等待临时快照收尾。已发出的 COMMIT 仍等待原回执。 */
async function cancelSqliteNetworkCreates() {
  await Promise.allSettled([...sqliteNetworkCreating.keys()].map(taskId => broker.request('query.cancel', { taskId })));
}

/** 预览和执行只接收已保存的两端连接。取消绑定原文档和当前任务。 */
async function runPostgresPair(command: 'postgres.tableTransfer.preview' | 'postgres.tableTransfer.apply' |
  'postgres.tableTransfer.batch.preview' | 'postgres.tableTransfer.batch.apply' |
  'postgres.structureCompare.read' | 'postgres.structureCompare.preview' | 'postgres.structureCompare.apply' |
  'postgres.structureCompare.batch.preview' | 'postgres.structureCompare.batch.apply' |
  'postgres.structureCompare.view.read' | 'postgres.structureCompare.view.preview' | 'postgres.structureCompare.view.apply' |
  'postgres.structureCompare.view.batch.preview' | 'postgres.structureCompare.view.batch.apply',
  input: Pick<import('../shared/postgresStructureCompare').PostgresStructureBatchPreviewInput, 'source' | 'target' | 'taskId'>,
  owner: MainInvocation | undefined) {
  columnsMain.assertCapturedOwner(owner);
  if (shuttingDown || tasks.has(input.taskId) || postgresScopedTaskOwners.has(input.taskId) || postgresScopedTaskOwners.size >= 32)
    throw Error('PostgreSQL 双端任务繁忙或编号重复');
  const transferKind = command === 'postgres.tableTransfer.apply' ? 'postgresql-single'
    : command === 'postgres.tableTransfer.batch.apply' ? 'postgresql-batch' : undefined;
  const structureApply = isPostgresStructureSyncCommand(command);
  if ((transferKind || structureApply) && (broker.isSqliteTask(input.taskId) || completionTasks.has(input.taskId) ||
      savedQueryPages?.owns(input.taskId) || historyPages?.owns(input.taskId) || historyDelete?.owns(input.taskId) ||
      store.tasks().some(task => task.id === input.taskId))) throw Error('任务编号已使用，请重新发起操作');
  const connectionRevision = store.connectionRevision();
  connectionConfig.assertAvailable(input.source.connectionId);
  connectionConfig.assertAvailable(input.target.connectionId);
  const sourceProfile = store.resolveConnection(input.source.connectionId), targetProfile = store.resolveConnection(input.target.connectionId);
  if (sourceProfile.dialect !== 'postgresql' || targetProfile.dialect !== 'postgresql') throw Error('双端任务需要已保存的 PostgreSQL 连接');
  const publish = command.startsWith('postgres.structureCompare.')
    ? postgresStructureScripts.begin(owner!.owner.document, connectionRevision, input.source.connectionId, input.target) : undefined;
  postgresScopedTaskOwners.set(input.taskId, owner!);
  let receipt: DataTransferReceipt | undefined;
  let structureReceipt: StructureSyncReceipt | undefined;
  try {
    if (transferKind) receipt = registerDataTransferReceipt({
      id: input.taskId, kind: command, status: 'running', progress: 0, startedAt: new Date().toISOString(), message: dataTransferReceiptZh.pending,
    }, transferKind, { connection: sourceProfile.name, database: input.source.database, dialect: sourceProfile.dialect },
    { connection: targetProfile.name, database: input.target.database, dialect: targetProfile.dialect });
    if (structureApply) {
      // IPC 已按具体命令校验完整请求。保存配对和数量，终态仍以原执行连接的事务回包为准。
      structureReceipt = createPostgresStructureReceipt(command, input as PostgresStructureApplyInput, sourceProfile.name, targetProfile.name);
      const record: TaskRecord = { id: input.taskId, kind: command, startedAt: new Date().toISOString(),
        status: 'running', progress: 0, message: structureSyncReceiptZh.pending, structureSyncReceipt: structureReceipt };
      store.saveTask(record); tasks.set(record.id, record);
    }
    const result = await broker.request(command, { ...input, sourceProfile, targetProfile, connectionRevision, owner: networkCompareOwner(owner!) });
    if (receipt) {
      if ('outcome' in result) publishDataTransferReceipt(input.taskId, finishDataTransferReceipt(receipt, result), result.cancelled);
      else publishDataTransferReceipt(input.taskId, { ...receipt, outcome: 'unknown' });
    }
    const structureTask = structureReceipt && tasks.get(input.taskId);
    if (structureTask && structureReceipt) {
      const outcome = 'outcome' in result ? result.outcome : 'unknown';
      updateStructureSyncTask(structureTask, settlePostgresStructureReceipt(structureReceipt, outcome), 'outcome' in result && !!result.cancelled);
    }
    // 提交回执在原文档撤销后仍交付。读取计划须绑定当前连接修订及文档。
    if (!command.endsWith('.apply')) {
      columnsMain.assertCapturedOwner(owner);
      if (shuttingDown || store.connectionRevision() !== connectionRevision) throw Error('PostgreSQL 双端任务的连接已变化');
      connectionConfig.assertAvailable(input.source.connectionId);
      connectionConfig.assertAvailable(input.target.connectionId);
    }
    if (publish && command.endsWith('.preview') && 'token' in result) {
      if ('sql' in result) publish(result.token, result.sql);
      else if ('statements' in result && !('partitionCopies' in result && result.partitionCopies?.length) &&
        !('createTables' in result && result.createTables?.some((table: { rows?: number }) => table.rows !== undefined)))
        publish(result.token, result.statements.map((item: string | { sql: string }) => typeof item === 'string' ? item : item.sql));
    }
    return result;
  } catch (error) {
    if (receipt) publishDataTransferReceipt(input.taskId, { ...receipt, outcome: 'unknown' });
    if (structureReceipt) finishStructureSyncTask(input.taskId, 'lost');
    throw error;
  } finally { postgresScopedTaskOwners.delete(input.taskId); }
}

/** 文件位置只来自原窗口的原生对话框，前置校验与原子替换使用同一份预览约束。 */
async function saveStructureScript(owner: MainInvocation, title: string,
  assertCurrent: () => void, readSql: () => string | Promise<string>, validateDestination?: (path: string) => Promise<void>,
  defaultPath = '结构同步.sql'): Promise<StructureScriptExportResult> {
  const { document, window } = owner.owner;
  assertCurrent();
  if (structureScriptChoosing.has(document)) throw Error('正在另存同步 SQL');
  structureScriptChoosing.add(document);
  try {
    return await queryFileOperation(async () => {
      const { canceled, filePath } = await dialog.showSaveDialog(window, {
        title, defaultPath, filters: [{ name: 'SQL 文件', extensions: ['sql'] }],
      });
      if (canceled || !filePath) return { status: 'cancelled' } as const;
      assertCurrent();
      const release = await exportReservations.acquire(filePath);
      try {
        if (validateDestination) await validateDestination(filePath);
        assertCurrent();
        const sql = await readSql();
        await writeQueryFileBytes(filePath, encodeQueryFile(sql, 'utf8'), assertCurrent);
        return { status: 'saved', name: basename(filePath) } as const;
      } finally { release(); }
    });
  } finally { structureScriptChoosing.delete(document); }
}

async function exportSqliteStructureSql(previewId: string, owner: MainInvocation | undefined) {
  columnsMain.assertCapturedOwner(owner);
  const document = owner!.owner.document;
  const assertCurrent = () => {
    columnsMain.assertCapturedOwner(owner);
    if (shuttingDown) throw Error('客户端正在退出，不能另存同步 SQL');
    return sqliteStructureScripts.read(document, previewId);
  };
  return saveStructureScript(owner!, '另存 SQLite 结构同步 SQL', assertCurrent, () => {
    const { kind, sql, reviewOnly } = assertCurrent();
    return sqliteStructureScript(kind, sql, reviewOnly);
  }, path => assertSqliteExportDestination(path, store.connections()));
}

async function exportPostgresStructureSql(token: string, owner: MainInvocation | undefined) {
  columnsMain.assertCapturedOwner(owner);
  const document = owner!.owner.document;
  const preview = postgresStructureScripts.read(document, token, store.connectionRevision());
  return saveStructureScript(owner!, '另存 PostgreSQL 结构同步 SQL', () => {
    columnsMain.assertCapturedOwner(owner);
    if (shuttingDown) throw Error('客户端正在退出，不能另存同步 SQL');
    postgresStructureScripts.read(document, token, store.connectionRevision());
    connectionConfig.assertAvailable(preview.sourceConnectionId);
    connectionConfig.assertAvailable(preview.targetConnectionId);
  }, () => postgresStructureScript(preview.database, preview.statements));
}

/** 文件选定后复核双端计划，文档或连接失效时原子写入保留原文件。 */
async function exportCrossEngineStructureSql(input: CrossEngineStructureExportInput, owner: MainInvocation | undefined) {
  const revision = store.connectionRevision(), { source, target } = input.compare;
  const assertCurrent = () => {
    columnsMain.assertCapturedOwner(owner);
    if (shuttingDown || store.connectionRevision() !== revision) throw Error('结构同步预览的连接已变化，请重新比较');
    connectionConfig.assertAvailable(source.connectionId);
    connectionConfig.assertAvailable(target.connectionId);
  };
  assertCurrent();
  return saveStructureScript(owner!, '另存跨库结构同步 SQL', assertCurrent, async () => {
    const sourceProfile = store.resolveConnection(source.connectionId), targetProfile = store.resolveConnection(target.connectionId);
    const sql = await broker.request('mysql.dataTransfer.crossStructureScript', {
      ...input, sourceProfile, targetProfile, owner: networkCompareOwner(owner!), connectionRevision: revision,
    }) as string;
    assertCurrent();
    return sql;
  }, path => assertSqliteExportDestination(path, store.connections()));
}

/** 两次从引擎取得可执行计划，文件选择期间的释放或重新预览不能发布旧脚本。 */
async function exportMysqlStructureSql(input: SchemaCompareExportSqlInput, owner: MainInvocation | undefined) {
  columnsMain.assertCapturedOwner(owner);
  const document = owner!.owner.document;
  if (mysqlStructureScriptExports.has(document)) throw Error('正在另存同步 SQL');
  const state = { invalidated: false }, revision = store.connectionRevision();
  mysqlStructureScriptExports.set(document, state);
  let script: SchemaCompareScript | undefined;
  const assertCurrent = () => {
    columnsMain.assertCapturedOwner(owner);
    if (shuttingDown || state.invalidated || store.connectionRevision() !== revision || script && script.expires <= Date.now())
      throw Error('结构同步预览已过期或变更，请重新预览');
    script?.connectionIds.forEach(id => connectionConfig.assertAvailable(id));
  };
  const request = async () => {
    assertCurrent();
    script = await broker.request('schema.compareScript', { ...input, owner: networkCompareOwner(owner!), connectionRevision: revision }) as SchemaCompareScript;
    assertCurrent();
    return script.sql;
  };
  try {
    await request();
    return await saveStructureScript(owner!, '另存 MySQL / MariaDB 结构同步 SQL', assertCurrent, request);
  } finally { mysqlStructureScriptExports.delete(document); }
}

async function cancelPostgresScopedTask(taskId: string, owner: MainInvocation | undefined) {
  const original = postgresScopedTaskOwners.get(taskId);
  if (!original) return;
  columnsMain.assertCapturedOwner(owner);
  if (!columnsMain.sharesDocumentOwner(original, owner!)) throw Error('取消请求与原 PostgreSQL 任务窗口不符');
  const preparing = preparingTasks.get(taskId);
  if (preparing) preparing.cancelled = true;
  await broker.request('query.cancel', { taskId });
}

/** 比较任务固定原文档和已保存配置，迟到的取消或结果不能越过窗口与连接修订。 */
type NetworkCompareCommand = `${'mysql' | 'postgres'}.compareData${'' | '.batchPreview'}`;
async function runNetworkDataComparison<T>(command: NetworkCompareCommand, input: {
  taskId: string; source: { connectionId: string }; target: { connectionId: string };
}, owner: MainInvocation | undefined,
  request: (scope: { sourceProfile: ConnectionProfile; targetProfile: ConnectionProfile; owner: string; connectionRevision: number }) => Promise<T>,
  publish: (result: T, revision: number) => void): Promise<T> {
  columnsMain.assertCapturedOwner(owner);
  const postgres = command.startsWith('postgres.'), text = postgres ? postgresDataCompareZh : mysqlDataCompareZh;
  if (networkDataComparison || tasks.has(input.taskId) || completionTasks.has(input.taskId) || broker.isSqliteTask(input.taskId))
    throw Error('已有表数据比较正在运行或任务编号已使用');
  const revision = store.connectionRevision();
  const check = () => {
    columnsMain.assertCapturedOwner(owner);
    if (shuttingDown || revision !== store.connectionRevision()) throw Error('表数据比较的原窗口或连接已变化');
    connectionConfig.assertAvailable(input.source.connectionId);
    connectionConfig.assertAvailable(input.target.connectionId);
  };
  check();
  const sourceProfile = store.resolveConnection(input.source.connectionId), targetProfile = store.resolveConnection(input.target.connectionId);
  const accepts = (profile: ConnectionProfile) => postgres ? profile.dialect === 'postgresql' : profile.dialect === 'mysql' || profile.dialect === 'mariadb';
  if (!accepts(sourceProfile) || !accepts(targetProfile)) throw Error('两侧须选择此比较工具支持的已保存连接');
  tasks.set(input.taskId, { id: input.taskId, kind: command, status: 'running', progress: 0,
    message: text.running, startedAt: new Date().toISOString() });
  networkSyncTarget = undefined;
  networkBatchSyncTarget = undefined;
  const done = request({ sourceProfile, targetProfile, owner: networkCompareOwner(owner!), connectionRevision: revision });
  const record = { owner: owner!, id: input.taskId, cancelled: false, done };
  networkDataComparison = record;
  try {
    const result = await done;
    if (record.cancelled) throw Error(text.cancelled);
    check();
    publish(result, revision);
    taskEvent({ taskId: input.taskId, status: 'completed', progress: 100, message: '表数据比较完成' });
    return result;
  } catch (reason) {
    if (tasks.get(input.taskId)?.status === 'running') taskEvent({ taskId: input.taskId, status: record.cancelled ? 'cancelled' : 'failed', progress: 0,
      message: record.cancelled ? text.cancelled : '表数据比较未完成' });
    throw reason;
  } finally { networkDataComparison = undefined; }
}

function compareNetworkData(command: 'mysql.compareData' | 'postgres.compareData', input: PostgresDataCompareInput, owner: MainInvocation | undefined) {
  return runNetworkDataComparison<import('../shared/postgresDataCompare').PostgresDataCompareOutput>(command, input, owner,
    scope => broker.request(command, { ...input, ...scope }), (result, revision) => {
      if (result.syncSnapshotId) networkSyncTarget = { dialect: command === 'postgres.compareData' ? 'postgres' : 'mysql',
        snapshotId: result.syncSnapshotId, owner: owner!, revision, expires: Date.now() + postgresDataSyncLimits.lifetimeMs,
        sourceId: input.source.connectionId, target: input.target };
    });
}

function previewNetworkBatchSync(dialect: 'postgres' | 'mysql', input: PostgresBatchSyncPreviewInput | MysqlBatchSyncPreviewInput, owner: MainInvocation | undefined) {
  const command = `${dialect}.compareData.batchPreview` as const;
  return runNetworkDataComparison<PostgresBatchSyncPreview | null>(command, input, owner,
    scope => broker.request(command, { ...input, ...scope }), (result, revision) => {
      if (result?.tables.length) networkBatchSyncTarget = { dialect, previewId: result.previewId, owner: owner!, revision,
        expires: Date.now() + postgresDataSyncLimits.lifetimeMs, sourceId: input.source.connectionId, target: input.target, tables: result.tables };
    });
}

/** 只有比较结果的原文档可以预览或写入。写操作入队前固定目标和连接修订。 */
function networkSyncScope(dialect: 'postgres' | 'mysql', snapshotId: string, owner: MainInvocation | undefined) {
  columnsMain.assertCapturedOwner(owner);
  const record = networkSyncTarget;
  if (!record || record.dialect !== dialect || record.snapshotId !== snapshotId || record.revision !== store.connectionRevision() ||
      record.expires <= Date.now() || networkDataComparison || shuttingDown || !columnsMain.sharesDocumentOwner(record.owner, owner!))
    throw Error(dialect === 'postgres' ? postgresDataSyncZh.stale : mysqlDataSyncZh.stale);
  connectionConfig.assertAvailable(record.target.connectionId);
  return { record, scope: { target: record.target, owner: networkCompareOwner(owner!), connectionRevision: record.revision } };
}

async function previewNetworkSync(dialect: 'postgres' | 'mysql', input: PostgresDataSyncPreviewInput, owner: MainInvocation | undefined) {
  const { record, scope } = networkSyncScope(dialect, input.snapshotId, owner);
  // 每次请求覆盖旧预览，迟到的响应不能恢复旧计数或确认凭据。
  const pending: NonNullable<typeof record.preview> = {};
  record.preview = pending;
  const report: PostgresDataSyncPreview = await broker.request(dialect + '.compareData.syncPreview', { ...input, ...scope });
  if (networkSyncScope(dialect, input.snapshotId, owner).record !== record || record.preview !== pending)
    throw Error(dialect === 'postgres' ? postgresDataSyncZh.stale : mysqlDataSyncZh.stale);
  pending.report = report;
  return report;
}

async function applyNetworkSync(dialect: 'postgres' | 'mysql', input: PostgresDataSyncApplyInput, owner: MainInvocation | undefined) {
  const { record, scope } = networkSyncScope(dialect, input.snapshotId, owner);
  const stale = dialect === 'postgres' ? postgresDataSyncZh.stale : mysqlDataSyncZh.stale;
  const preview = record.preview?.report;
  if (!preview || preview.previewId !== input.previewId || preview.confirmation !== input.confirmation) throw Error(stale);
  assertNewSyncTask(input.taskId);
  const targetProfile = store.resolveConnection(record.target.connectionId), engine = targetProfile.dialect;
  if (!(dialect === 'postgres' && engine === 'postgresql' || dialect === 'mysql' && (engine === 'mysql' || engine === 'mariadb'))) throw Error(stale);
  const receipt = createDataSyncReceipt(engine, { connection: targetProfile.name, database: record.target.database },
    'single', [{ table: record.target.table, counts: preview.counts }]);
  networkSyncTarget = undefined;
  const command = dialect + '.compareData.syncApply';
  return runNetworkSyncWrite(command, input.taskId, () => broker.request(command, { ...input, ...scope, targetProfile }), receipt);
}

function requireNetworkBatchSync(dialect: 'postgres' | 'mysql', previewId: string, owner: MainInvocation | undefined) {
  columnsMain.assertCapturedOwner(owner);
  const stale = dialect === 'postgres' ? postgresDataSyncZh.stale : mysqlDataSyncZh.stale;
  const record = networkBatchSyncTarget;
  if (!record || record.dialect !== dialect || record.previewId !== previewId ||
      record.revision !== store.connectionRevision() || record.expires <= Date.now() || networkDataComparison ||
      shuttingDown || !columnsMain.sharesDocumentOwner(record.owner, owner!)) throw Error(stale);
  connectionConfig.assertAvailable(record.sourceId); connectionConfig.assertAvailable(record.target.connectionId);
  return record;
}

function applyNetworkBatchSync(dialect: 'postgres' | 'mysql', input: BatchSyncApplyInput, owner: MainInvocation | undefined) {
  const stale = dialect === 'postgres' ? postgresDataSyncZh.stale : mysqlDataSyncZh.stale;
  const record = requireNetworkBatchSync(dialect, input.previewId, owner);
  const selection = requireBatchSyncSelection(record.tables, input.selected, input.updateFields);
  if (selection.confirmation !== input.confirmation) throw Error(stale);
  assertNewSyncTask(input.taskId);
  const targetProfile = store.resolveConnection(record.target.connectionId);
  const engine = targetProfile.dialect;
  if (!(dialect === 'postgres' && engine === 'postgresql' || dialect === 'mysql' && (engine === 'mysql' || engine === 'mariadb'))) throw Error(stale);
  const receipt = createBatchSyncReceipt(engine, { connection: targetProfile.name, database: record.target.database }, record.tables, selection);
  networkBatchSyncTarget = undefined;
  const command = dialect + '.compareData.batchApply';
  return runNetworkSyncWrite(command, input.taskId, () => broker.request(command, {
    ...input, owner: networkCompareOwner(owner!), connectionRevision: record.revision, targetProfile,
  }), receipt);
}

function assertNewSyncTask(taskId: string) {
  if (tasks.has(taskId) || completionTasks.has(taskId) || broker.isSqliteTask(taskId) || store.tasks().some(task => task.id === taskId))
    throw Error('同步任务编号已使用');
}

function finishDataSyncReceipt(taskId: string, outcome: DataSyncReceiptOutcome) {
  const task = tasks.get(taskId), receipt = task?.dataSyncReceipt;
  if (task && receipt?.outcome === 'pending') tasks.set(taskId, { ...task, dataSyncReceipt: { ...receipt, outcome } });
}

/** 跨库写入回包优先于摘要通知。普通进度无法把在途回执标成已提交。 */
function publishCrossEngineSyncReceipt(taskId: string, receipt: DataSyncReceipt, outcome: DataSyncReceiptOutcome) {
  if (receipt.outcome !== 'pending') return;
  finishDataSyncReceipt(taskId, outcome);
  const settled = { ...receipt, outcome };
  try { taskEvent({ taskId, status: dataSyncReceiptStatus(settled), progress: 0, message: dataSyncReceiptMessage(settled) }); }
  catch { /* 原数据库回包仍交还发起窗口。 */ }
}

async function runNetworkSyncWrite(command: string, taskId: string, apply: () => Promise<import('../shared/postgresTable').PostgresTableOutcome>,
  receipt: DataSyncReceipt) {
  const task: TaskRecord = { id: taskId, kind: command, status: 'running', progress: 0,
    message: dataSyncReceiptMessage(receipt), startedAt: new Date().toISOString(), dataSyncReceipt: receipt };
  try { store.saveTask(task); }
  catch (reason) { throw Error('数据同步回执登记失败，写入尚未发起', { cause: reason }); }
  tasks.set(taskId, task);
  let result;
  try { result = await apply(); }
  catch (reason) {
    finishDataSyncReceipt(taskId, 'unknown');
    taskEvent({ taskId, status: 'failed', progress: 0, message: '同步未取得完整回执，请核对右侧数据库' });
    throw reason;
  }
  const committed = result.outcome === 'committed';
  const outcome = result.outcome === 'rolledBack' ? 'rolled-back' : result.outcome === 'notSent' ? 'not-sent' : result.outcome;
  finishDataSyncReceipt(taskId, committed && result.affected !== syncReceiptCount(receipt) ? 'unknown' : outcome);
  try {
    taskEvent({ taskId, status: committed ? 'completed' : 'failed', progress: committed ? 100 : 0,
      message: committed ? '差异同步已确认提交' : result.outcome === 'unknown' ? '差异同步终态待核对' : '差异同步未提交' });
  } catch {
    // 已取得的数据库终态优先于任务摘要的写盘或通知异常。
    return { ...result, message: result.message + '，任务摘要未完整记录' };
  }
  return result;
}

async function cancelNetworkCompare(taskId: string, owner: MainInvocation | undefined) {
  const record = networkDataComparison;
  if (!record || record.id !== taskId) return;
  columnsMain.assertCapturedOwner(owner);
  if (!columnsMain.sharesDocumentOwner(record.owner, owner!)) throw Error('取消请求与原比较窗口不符');
  record.cancelled = true;
  try { await broker.request('query.cancel', { taskId }); }
  finally { await record.done.catch(() => undefined); }
}

/** 比较只接受保存的两端连接和固定筛选。关闭、改配置或原文档撤销后不发布差异。 */
async function withSqliteComparison<T>(taskId: string, sourceId: string, targetId: string, owner: MainInvocation | undefined,
  run: (context: { signal: AbortSignal; assertOwner(): void; revision: number }) => Promise<T>): Promise<T> {
  columnsMain.assertCapturedOwner(owner);
  if (sqliteComparison) throw Error('已有 SQLite 数据比较正在运行');
  const revision = store.connectionRevision(), controller = new AbortController();
  const assertOwner = () => {
    columnsMain.assertCapturedOwner(owner);
    if (shuttingDown || revision !== store.connectionRevision()) throw Error('SQLite 比较的原窗口或连接已变化');
    connectionConfig.assertAvailable(sourceId); connectionConfig.assertAvailable(targetId);
    controller.signal.throwIfAborted();
  };
  assertOwner();
  sqliteSynchronization = undefined;
  sqliteBatchSync = undefined;
  sqliteComparison = { owner: owner!, id: taskId, controller };
  const timer = setTimeout(() => controller.abort(Error(sqliteDataCompareZh.timeout)), sqliteDataCompareLimits.timeoutMs);
  timer.unref();
  try { return await run({ signal: controller.signal, assertOwner, revision }); }
  catch (reason) {
    if (controller.signal.aborted && !(reason instanceof AggregateError)) controller.signal.throwIfAborted();
    throw reason;
  } finally { clearTimeout(timer); sqliteComparison = undefined; }
}

function previousSqliteSelection(previousSelection: SqliteDataCompareInput['previousSelection'], owner: MainInvocation | undefined) {
  const prior = sqliteSynchronization;
  return previousSelection && prior?.id === previousSelection.snapshotId && owner &&
    columnsMain.sharesDocumentOwner(prior.owner, owner) && prior.revision === store.connectionRevision() && prior.expires > Date.now()
    ? captureDataCompareSelection(previousSelection, prior.selectionStamp, prior.evidence.rows, sqliteSyncFieldLayout(prior.evidence)) : undefined;
}

/** 只为当前文档保存真实比较原值。两种比较共用原预览、单次提交与勾选恢复规则。 */
function registerSqliteSyncSnapshot(output: SqliteDataCompareOutput, evidence: SqliteSyncEvidence | undefined,
  scope: { owner: MainInvocation; revision: number; configuration: string; networkSourceId?: string },
  previousSelection: SqliteDataCompareInput['previousSelection'], previous: ReturnType<typeof previousSqliteSelection>) {
  if (!evidence) return output;
  const layout = sqliteSyncFieldLayout(evidence);
  const selectionStamp = dataCompareSelectionStamp(scope.configuration, layout, [evidence.identity, evidence.schemaVersion]);
  const snapshotId = randomUUID();
  sqliteSynchronization = { id: snapshotId, owner: scope.owner, expires: Date.now() + sqliteDataSyncLimits.lifetimeMs, revision: scope.revision,
    targetConnectionId: evidence.target.connectionId, networkSourceId: scope.networkSourceId, evidence, selectionStamp };
  setTimeout(() => { if (sqliteSynchronization?.id === snapshotId) sqliteSynchronization = undefined; }, sqliteDataSyncLimits.lifetimeMs).unref();
  return { ...output, syncSnapshotId: snapshotId, syncUpdateFields: layout.writableFields,
    ...(previousSelection ? { restoredSelection: restoreDataCompareSelection(previous, selectionStamp, evidence.rows) } : {}) };
}

async function compareSqliteData(input: SqliteDataCompareInput, owner: MainInvocation | undefined) {
  const { previousSelection, source: left, target: right, mapping, filters, mode, targetFilterColumns } = input;
  const previous = previousSqliteSelection(previousSelection, owner);
  return withSqliteComparison(input.taskId, input.source.connectionId, input.target.connectionId, owner, async ({ signal, assertOwner, revision }) => {
    const profile = store.connections().find(value => value.id === input.target.connectionId);
    let evidence: SqliteSyncEvidence | undefined;
    const capture = !input.summaryOnly && !input.readOnly && profile?.dialect === 'sqlite' && !profile.sqlite.readOnly
      ? (value: SqliteSyncEvidence) => { evidence = value; } : undefined;
    const output = await broker.request('sqlite.compareData', { source: input, signal, assertOwner, capture });
    assertOwner();
    return registerSqliteSyncSnapshot(output, evidence, { owner: owner!, revision,
      configuration: JSON.stringify([left, right, mapping, filters, mode, targetFilterColumns]) }, previousSelection, previous);
  });
}

/** 网络库原值在 Main 内存中用于比较和有限期同步预览；原文档或连接变更使证据失效。 */
async function compareSqliteNetworkData(input: SqliteNetworkCompareInput, owner: MainInvocation | undefined) {
  const previous = previousSqliteSelection(input.previousSelection, owner);
  return withSqliteComparison(input.taskId, input.sqlite.connectionId, input.network.connectionId, owner, async ({ signal, assertOwner, revision }) => {
    if (!broker.isSqliteConnection(input.sqlite.connectionId)) throw Error('请选择已保存的 SQLite 连接');
    const profile = store.resolveConnection(input.sqlite.connectionId);
    let evidence: SqliteSyncEvidence | undefined;
    const capture = input.sync && input.sqliteSide === 'target' && profile.dialect === 'sqlite' && !profile.sqlite.readOnly
      ? (value: SqliteSyncEvidence) => { evidence = value; } : undefined;
    const fields = input.mapping.map(pair => input.sqliteSide === 'source' ? pair.target : pair.source);
    let taskId = randomUUID();
    const cancel = () => { void broker.request('query.cancel', { taskId }).catch(() => undefined); };
    signal.addEventListener('abort', cancel, { once: true });
    try {
      if (input.sync && input.sqliteSide === 'source') {
        const result = await compareSqliteSourceForNetworkSync(input, taskId, owner!, revision, signal, assertOwner);
        if (result) return result;
        // 原网络引擎已登记完成，降级读取使用独立任务编号。
        taskId = randomUUID();
      }
      let sourceSchema: string | undefined;
      const readNetwork = async (keys?: SqliteNetworkCompareKey[]) => {
        assertOwner();
        const snapshot = await readDatabaseSqliteSnapshot(input.network, taskId, randomBytes(32).toString('hex'), undefined, 'data',
          { columns: fields, filter: input.filters?.network, ...(keys && { lookup: {
            columns: mappedKeyNames(input.mapping, input.sqliteSide === 'source' ? 'target' : 'source'), keys,
          } }) });
        assertOwner();
        if (!snapshot.comparisonValues || snapshot.records !== snapshot.comparisonValues.length || fields.length !== snapshot.sourceColumns.length ||
            fields.some((field, index) => field !== snapshot.sourceColumns[index]) || keys && !snapshot.comparisonKeyScopeVerified)
          throw Error('网络库比较快照与所选字段或匹配键范围不符');
        sourceSchema = snapshot.schema;
        return snapshot.comparisonValues;
      };
      const output = await broker.request('sqlite.compareNetworkData', { source: input, readNetwork, signal, assertOwner, capture });
      assertOwner();
      return registerSqliteSyncSnapshot(output, evidence, { owner: owner!, revision, networkSourceId: input.network.connectionId,
        configuration: JSON.stringify([input.network, input.sqlite, input.mapping, input.filters, input.keysFrom, sourceSchema]) }, input.previousSelection, previous);
    } finally { signal.removeEventListener('abort', cancel); }
  });
}

/** 使用原网络库预览令牌与目标事务，SQLite 原值只从 Main 的受控读取进入网络引擎。 */
async function compareSqliteSourceForNetworkSync(input: SqliteNetworkCompareInput, taskId: string, owner: MainInvocation,
  revision: number, signal: AbortSignal, assertOwner: () => void): Promise<SqliteDataCompareOutput | undefined> {
  const { connectionId, database, table } = input.network;
  const target = { connectionId, database, table };
  const targetProfile = store.resolveConnection(connectionId);
  const dialect = 'family' in input.network ? 'mysql' : 'postgres';
  if (dialect === 'postgres' ? targetProfile.dialect !== 'postgresql' : targetProfile.dialect !== 'mysql' && targetProfile.dialect !== 'mariadb')
    throw Error('网络库目标连接已变化');
  let record: NonNullable<typeof networkDataComparison> | undefined;
  const begin = (rows: unknown) => {
    assertOwner();
    if (networkDataComparison) throw Error('已有网络数据库比较正在运行');
    networkSyncTarget = undefined;
    networkBatchSyncTarget = undefined;
    const done = broker.request(dialect + '.compareData.sqliteSource', { taskId, targetProfile, owner: networkCompareOwner(owner),
      connectionRevision: revision, snapshot: { compare: { ...input, taskId }, rows } });
    void done.catch(() => undefined);
    return networkDataComparison = record = { owner, id: taskId, cancelled: false, done };
  };
  try {
    const rows = await broker.request('sqlite.compareNetworkSource', { source: input, signal, assertOwner, async readScope(rows: unknown) {
      const started = begin(rows);
      return Promise.race([broker.request('network.compareData.sqliteScope', { taskId }), started.done.then(() => undefined)]);
    } });
    assertOwner();
    const lookup = sqliteNetworkUsesLookup(input);
    const started = lookup ? record : begin(rows);
    if (!started) throw Error('SQLite 筛选同步的原读取已结束');
    if (lookup && rows) await broker.request('network.compareData.sqliteRows', { taskId, rows });
    const result = await started.done as SqliteDataCompareOutput | undefined;
    assertOwner();
    if (started.cancelled) throw Error(sqliteDataCompareZh.cancelled);
    if (result?.syncSnapshotId) networkSyncTarget = { dialect, snapshotId: result.syncSnapshotId, owner, revision,
      expires: Date.now() + postgresDataSyncLimits.lifetimeMs, sourceId: input.sqlite.connectionId, target };
    return result;
  } catch (reason) {
    if (record) {
      await broker.request('query.cancel', { taskId }).catch(() => undefined);
      await record.done.catch(() => undefined);
    }
    throw reason;
  } finally { if (networkDataComparison === record) networkDataComparison = undefined; }
}

/** 目录读取与数据比较使用同一连接所有权和取消路径，目录摘要由主进程计算。 */
async function inspectSqliteNetworkCatalogue(input: SqliteNetworkStructureInspectInput, owner: MainInvocation | undefined,
  mode: 'structure' | 'indexes') {
  return withSqliteComparison(input.taskId, input.sqlite.connectionId, input.network.connectionId, owner, async ({ signal, assertOwner }) => {
    if (!broker.isSqliteConnection(input.sqlite.connectionId)) throw Error('请选择已保存的 SQLite 连接');
    const taskId = randomUUID();
    const cancel = () => { void broker.request('query.cancel', { taskId }).catch(() => undefined); };
    signal.addEventListener('abort', cancel, { once: true });
    try {
      assertOwner();
      const snapshot = await readDatabaseSqliteSnapshot(input.network, taskId, randomBytes(32).toString('hex'), undefined, mode);
      assertOwner();
      const fingerprint = createHash('sha256').update(snapshot.schema).digest('hex');
      return mode === 'indexes' ? sqliteNetworkIndexCatalogueSchema.parse({ fingerprint, columns: snapshot.sourceColumns, indexes: snapshot.indexes,
        primaryIndexNames: snapshot.primaryIndexNames,
        ...(snapshot.indexEditStamp ? { editStamp: snapshot.indexEditStamp } : {}) })
        : sqliteNetworkStructureCatalogueSchema.parse({ fingerprint, columns: snapshot.structure });
    } finally { signal.removeEventListener('abort', cancel); }
  });
}

async function previewSqliteBatchSync(input: SqliteBatchSyncPreviewInput, owner: MainInvocation | undefined): Promise<SqliteBatchSyncPreview | null> {
  const requestStamp = batchSyncRequestStamp(input.sourceConnectionId, input.targetConnectionId, input.pairs, input.actions, input.differenceIds);
  const prior = sqliteBatchSync, { previousSelection } = input;
  const previous = previousSelection && prior?.id === previousSelection.previewId && prior.requestStamp === requestStamp &&
    prior.revision === store.connectionRevision() && prior.expires > Date.now() && owner &&
    prior.owner.owner.document === owner.owner.document && columnsMain.sharesDocumentOwner(prior.owner, owner)
    ? captureBatchSyncSelection(previousSelection, prior.tables, index => {
      const group = prior.groups[index];
      return { stamp: sqliteSyncSelectionStamp(group), rows: group.rows };
    }) : undefined;
  return withSqliteComparison(input.taskId, input.sourceConnectionId, input.targetConnectionId, owner, async ({ signal, assertOwner, revision }) => {
    const prepared: Awaited<ReturnType<typeof buildSqliteBatchSync>> = await broker.request('sqlite.compareSync.batchPreview', { source: input, signal, assertOwner, previous });
    assertOwner();
    if (!prepared) return null;
    const { groups, ...preview } = prepared;
    const id = randomUUID();
    if (!groups.length) return { previewId: id, ...preview };
    sqliteBatchSync = { id, requestStamp, groups, tables: preview.tables, owner: owner!, revision,
      expires: Date.now() + sqliteDataSyncLimits.lifetimeMs, targetConnectionId: input.targetConnectionId };
    setTimeout(() => { if (sqliteBatchSync?.id === id) sqliteBatchSync = undefined; }, sqliteDataSyncLimits.lifetimeMs).unref();
    return { previewId: id, ...preview };
  });
}

function assertSqliteSyncOwner<Scope extends SqliteSyncScope>(record: Scope | undefined, owner: MainInvocation | undefined): asserts record is Scope {
  columnsMain.assertCapturedOwner(owner);
  if (!record || shuttingDown || record.revision !== store.connectionRevision() || record.expires <= Date.now() || !columnsMain.sharesDocumentOwner(record.owner, owner!))
    throw Error(sqliteDataSyncZh.stale);
  connectionConfig.assertAvailable(record.targetConnectionId);
  if (record.networkSourceId) connectionConfig.assertAvailable(record.networkSourceId);
}

/** 导出只使用 Main 持有的同步证据，原窗口和预览必须一直有效到文件替换前。 */
function exportDataSyncSqlReview(input: DataSyncSqlReviewInput, owner: MainInvocation | undefined) {
  const save = (assertCurrent: () => void, readSql: () => string | Promise<string>) => saveStructureScript(owner!,
    dataSyncSqlReviewZh.exportSql, assertCurrent, readSql, path => assertSqliteExportDestination(path, store.connections()), '数据同步审阅.sql');
  if (input.mode === 'cross-engine') {
    const assertCurrent = () => {
      columnsMain.assertCapturedOwner(owner);
      if (shuttingDown) throw Error(crossEngineSyncPreviewExpired);
      const grant = crossEngineSyncPreviews.read(owner!.owner.document, input.previewId, store.connectionRevision());
      connectionConfig.assertAvailable(grant.source.connectionId);
      connectionConfig.assertAvailable(grant.target.connectionId);
      return grant;
    };
    const grant = assertCurrent();
    return save(assertCurrent, async () => {
      const { receipt, reverse, revision } = grant;
      const groups: DataSyncSqlReviewGroup[] = await broker.request('mysql.dataTransfer.crossReviewSql', {
        previewId: input.previewId, owner: networkCompareOwner(owner!), connectionRevision: revision, reverse,
      });
      const describe = ({ connection, database }: DataSyncReceipt['target'], dialect: string) => dialect + ' ' + connection + ' / ' + database;
      return dataSyncSqlReviewText(describe(receipt.target, receipt.engine), groups, describe(receipt.source!, receipt.source!.dialect));
    });
  }
  if (input.family === 'sqlite') {
    if (input.mode === 'batch') {
      const record = sqliteBatchSync;
      assertSqliteSyncOwner(record, owner);
      if (record.id !== input.previewId) throw Error(sqliteDataSyncZh.stale);
      const selection = requireBatchSyncSelection(record.tables, input.selected, input.updateFields);
      return save(() => {
        assertSqliteSyncOwner(record, owner);
        if (sqliteBatchSync !== record) throw Error(sqliteDataSyncZh.stale);
      }, () => {
        const profile = store.resolveConnection(record.targetConnectionId);
        if (profile.dialect !== 'sqlite') throw Error(sqliteDataSyncZh.stale);
        return sqliteDataSyncReviewText(selectSqliteBatchSyncClaim(record.groups, selection, profile));
      });
    }
    const record = sqliteSynchronization;
    assertSqliteSyncOwner(record, owner);
    const preview = record.preview;
    if (!preview || preview.id !== input.previewId) throw Error(sqliteDataSyncZh.stale);
    return save(() => {
      assertSqliteSyncOwner(record, owner);
      if (sqliteSynchronization !== record || record.preview !== preview) throw Error(sqliteDataSyncZh.stale);
    }, () => sqliteDataSyncReviewText(preview.claim));
  }
  const { family, previewId } = input;
  const stale = family === 'postgres' ? postgresDataSyncZh.stale : mysqlDataSyncZh.stale;
  const command = family + '.compareData.reviewSql';
  if (input.mode === 'batch') {
    const record = requireNetworkBatchSync(family, previewId, owner);
    requireBatchSyncSelection(record.tables, input.selected, input.updateFields);
    return save(() => {
      if (requireNetworkBatchSync(family, previewId, owner) !== record) throw Error(stale);
    }, () => broker.request(command, { ...input, owner: networkCompareOwner(owner!), connectionRevision: record.revision }));
  }
  const snapshotId = networkSyncTarget?.snapshotId ?? '';
  const { record, scope } = networkSyncScope(family, snapshotId, owner);
  const preview = record.preview?.report;
  if (!preview || preview.previewId !== previewId) throw Error(stale);
  return save(() => {
    if (networkSyncScope(family, snapshotId, owner).record !== record || record.preview?.report !== preview) throw Error(stale);
    connectionConfig.assertAvailable(record.sourceId);
  }, () => broker.request(command, { ...input, snapshotId, owner: scope.owner, connectionRevision: scope.connectionRevision }));
}

function sqliteDataSyncReviewText(claim: SqliteEditClaim) {
  return dataSyncSqlReviewText(claim.snapshot.target.database, (claim.batch ?? [claim]).map(group => ({
    table: group.snapshot.target.table, statements: group.statements,
  })));
}

/** 预览的行值来自比较快照。提交领取一次预览并沿现有 SQLite 写回执登记。 */
function previewSqliteSync(input: SqliteDataSyncPreviewInput, owner: MainInvocation | undefined) {
  const record = sqliteSynchronization;
  assertSqliteSyncOwner(record, owner);
  if (record.id !== input.snapshotId) throw Error(sqliteDataSyncZh.stale);
  record.preview = undefined;
  const profile = store.resolveConnection(record.evidence.target.connectionId);
  if (profile.dialect !== 'sqlite') throw Error(sqliteDataSyncZh.stale);
  const claim = buildSqliteSyncClaim(record.evidence, input.selected, profile, input.updateFields);
  const id = randomUUID();
  record.preview = { id, claim };
  return { previewId: id, confirmation: claim.confirmation, counts: claim.counts };
}

async function applySqliteSync(input: import('../shared/sqliteTableEdit').SqliteTableEditApplyInput, owner: MainInvocation | undefined) {
  const record = sqliteSynchronization;
  assertSqliteSyncOwner(record, owner);
  const preview = record.preview;
  if (!preview || preview.id !== input.previewId || preview.claim.confirmation !== input.confirmation) throw Error(sqliteDataSyncZh.stale);
  assertNewSyncTask(input.taskId);
  const target = preview.claim.snapshot.target, profile = store.resolveConnection(target.connectionId);
  if (profile.dialect !== 'sqlite') throw Error(sqliteDataSyncZh.stale);
  const receipt = createDataSyncReceipt('sqlite', { connection: profile.name, database: target.database },
    'single', [{ table: target.table, counts: preview.claim.counts }]);
  sqliteSynchronization = undefined;
  return executeSqliteSync(input, preview.claim, () => assertSqliteSyncOwner(record, owner), receipt);
}

function applySqliteBatchSync(input: BatchSyncApplyInput, owner: MainInvocation | undefined) {
  const record = sqliteBatchSync;
  assertSqliteSyncOwner(record, owner);
  if (record.id !== input.previewId) throw Error(sqliteDataSyncZh.stale);
  const selection = requireBatchSyncSelection(record.tables, input.selected, input.updateFields);
  if (selection.confirmation !== input.confirmation) throw Error(sqliteDataSyncZh.stale);
  assertNewSyncTask(input.taskId);
  const profile = store.resolveConnection(record.targetConnectionId);
  if (profile.dialect !== 'sqlite') throw Error(sqliteDataSyncZh.stale);
  const claim = selectSqliteBatchSyncClaim(record.groups, selection, profile);
  const receipt = createBatchSyncReceipt('sqlite', { connection: profile.name, database: 'main' }, record.tables, selection);
  sqliteBatchSync = undefined;
  const { previewId, taskId, confirmation } = input;
  return executeSqliteSync({ previewId, taskId, confirmation }, claim, () => assertSqliteSyncOwner(record, owner), receipt);
}

async function executeSqliteSync(input: import('../shared/sqliteTableEdit').SqliteTableEditApplyInput, claim: SqliteEditClaim, assertCurrent: () => void,
  receipt: DataSyncReceipt) {
  const startedAt = new Date().toISOString();
  const task: TaskRecord = { id: input.taskId, kind: 'sqlite.tableEdit.apply', status: 'running', progress: 0, message: sqliteDataSyncZh.working, startedAt,
    dataSyncReceipt: receipt };
  tasks.set(task.id, task);
  try {
    const write = sqliteWrites.begin(task.id, claim.snapshot.target, claim.statements.length, claim.batch?.map(group => group.snapshot.target.table));
    const result = sqliteWrites.outcome(task.id, await broker.request('sqlite.compareSync.apply', {
      claim, request: { ...input, operationId: write.operationId, recordWriteFact: write.record, assertCurrent }
    }));
    finishDataSyncReceipt(task.id, result.outcome);
    try { taskEvent({ taskId: task.id, status: result.outcome === 'committed' ? 'completed' : 'failed', progress: result.outcome === 'committed' ? 100 : 0, message: result.message }); }
    catch { result.cleanupWarning = true; }
    return result;
  } catch (error) {
    const committed = sqliteWrites.committed(task.id);
    if (committed) return { operationId: committed.operationId, target: committed.target, counts: claim.counts, fact: committed,
      outcome: 'committed', message: 'SQLite 同步已提交，附加回执未完整，请刷新右侧核对', cleanupWarning: true };
    finishDataSyncReceipt(task.id, 'unknown');
    taskEvent({ taskId: task.id, status: 'failed', progress: 0, message: 'SQLite 同步未取得完整回执，请核对右侧数据库' });
    throw error;
  }
}

/** 只将真实主文档、连接修订和已保存配置交给表页引擎；提交后以原事务回执为准。 */
async function dispatch(command: Command, input: any, columns?: MainInvocation): Promise<unknown> {
  if (command === 'sqlite.jsonb.convert') {
    columnsMain.assertCapturedOwner(columns);
    if (shuttingDown) throw Error('客户端正在退出，不能转换 SQLite JSONB');
    return convertSqliteJsonbCell(input);
  }
  let batchPreflightOwner: ImportBatchGrant | undefined;
  let batchWorkbookSource: { grant: ImportBatchGrant; sha256: string; bytes: number } | undefined;
  if ((command === 'query.execute' || command === 'query.executeParameterized' || command === 'query.explain') &&
      input.sqliteStatementTimeoutMs !== undefined && !broker.isSqliteSession(input.sessionId))
    throw Error('SQLite 语句超时只能用于原 SQLite 查询会话');
  if ((command === 'query.parameterNames' || command === 'query.executeParameterized') && input.currentStatement !== undefined) {
    const session = sessions.get(input.sessionId);
    const mysqlOwner = session?.mysqlOwner;
    const postgres = session?.postgres;
    const mysqlRange = input.currentStatement.confirmedRange;
    const owner = postgres?.owner ?? mysqlOwner;
    const sqlite = broker.isSqliteSession(input.sessionId);
    if (shuttingDown || (!sqlite && (!owner || !columns || postgres?.closing || !columnsMain.sharesDocumentOwner(owner, columns))) ||
        (command === 'query.executeParameterized' && Boolean(mysqlRange) !== Boolean(mysqlOwner && !sqlite && !postgres)))
      throw Error('当前语句参数操作需要原窗口、查询会话和有效的参数识别范围');
  }
  if (command === 'query.explain' && input.currentStatement !== undefined && !broker.isSqliteSession(input.sessionId)) {
    const owner = sessions.get(input.sessionId)?.mysqlOwner;
    if (shuttingDown || !owner || !columns || !columnsMain.sharesDocumentOwner(owner, columns))
      throw Error('当前语句计划需要原窗口和查询会话');
  }
  if ((command === 'query.parameterNames' || command === 'query.executeParameterized') &&
      input.sqliteNavicatParameters !== undefined && !broker.isSqliteSession(input.sessionId))
    throw Error('此 Navicat 参数模式只用于原 SQLite 查询会话');
  if (command === 'sqlite.queryExportParameterNames') return sqliteQueryExportParameterNames(input);
  if (command === 'mysql.stagedTable.preview' || command === 'mysql.stagedTable.apply' || command === 'mysql.stagedTable.release') {
    columnsMain.assertCapturedOwner(columns);
    const connectionRevision = store.connectionRevision(), owner = networkCompareOwner(columns!);
    if (command === 'mysql.stagedTable.release') return broker.request(command, { ...input, owner, connectionRevision });
    if (shuttingDown) throw Error('客户端正在退出，不能开始暂存新表');
    connectionConfig.assertAvailable(input.connectionId);
    const profile = store.resolveConnection(input.connectionId), { taskId } = input;
    if ((profile.dialect !== 'mysql' && profile.dialect !== 'mariadb') || profile.pendingFiles?.length)
      throw Error('暂存建表需要已保存的 MySQL 或 MariaDB 连接');
    if (tasks.has(taskId) || completionTasks.has(taskId) || broker.isSqliteTask(taskId) ||
        mysqlStagedTaskOwners.has(taskId) || postgresScopedTaskOwners.has(taskId) || mysqlStagedTaskOwners.size >= 8)
      throw Error('暂存新表任务繁忙或编号重复');
    mysqlStagedTaskOwners.set(taskId, columns!);
    try {
      const result = await broker.request(command, { ...input, owner, connectionRevision, profile });
      if (command === 'mysql.stagedTable.preview') {
        try {
          columnsMain.assertCapturedOwner(columns);
          if (connectionRevision !== store.connectionRevision() || shuttingDown) throw Error('目标连接已变化，请重新预览');
        } catch (reason) {
          const { token } = result as import('../shared/mysqlStagedTable').MysqlStagedTablePreview;
          await broker.request('mysql.stagedTable.release', { connectionId: input.connectionId, owner, connectionRevision, token }).catch(() => undefined);
          throw reason;
        }
      }
      return result;
    } finally { mysqlStagedTaskOwners.delete(taskId); }
  }
  if (command === 'postgres.explain' || command.startsWith('postgres.analyze') || command.startsWith('postgres.transactionSettings.') || command.startsWith('postgres.searchPath.') || command.startsWith('postgres.queryTimeouts.')) {
    const session = sessions.get(input.sessionId);
    // 会话能力保留原事务和临时对象来源，仅允许创建该会话的真实文档发起。
    if (shuttingDown || !session?.postgres || session.postgres.closing || !columns ||
        !columnsMain.sharesDocumentOwner(session.postgres.owner, columns))
      throw Error('PostgreSQL原窗口或查询会话已变化');
  }
  if (command.startsWith('postgres.createTable.sqlite.') || command.startsWith('mysql.createTable.sqlite.'))
    return queryFileOperation(() => runSqliteNetworkCreate(command.startsWith('mysql') ? 'mysql' : 'postgres', input, columns));
  if (command.startsWith('postgres.roles.create.') || command.startsWith('postgres.roles.password.') || command.startsWith('postgres.roles.passwordReset.') || command.startsWith('postgres.roles.attributes.') || command.startsWith('postgres.roles.rename.') || command.startsWith('postgres.roles.tablePrivileges.') || command.startsWith('postgres.roles.columnPrivileges.') || command.startsWith('postgres.roles.scopedPrivileges.') || command.startsWith('postgres.roles.membership.') || command.startsWith('postgres.routine.create.') || command.startsWith('postgres.routine.manage.') || command === 'postgres.sequence.preview' || command === 'postgres.sequence.apply' || command.startsWith('postgres.sequence.manage.') || command.startsWith('postgres.createTable.') || command.startsWith('postgres.schemaManage.') || command.startsWith('postgres.databaseManage.') || command.startsWith('postgres.extensionManage.') || command.startsWith('postgres.partitionManage.') || command.startsWith('postgres.relationMaintenance.') || command.startsWith('postgres.createView.') || command.startsWith('postgres.editView.') || command.startsWith('postgres.viewManage.') || command.startsWith('postgres.tableManage.') || command.startsWith('postgres.materializedRefresh.') || command.startsWith('postgres.columnEdit.') || command.startsWith('postgres.indexEdit.') || command.startsWith('postgres.keyEdit.') || command.startsWith('postgres.foreignEdit.') || command.startsWith('postgres.checkEdit.')) {
    columnsMain.assertCapturedOwner(columns);
    const document = columns!.owner.document, connectionRevision = store.connectionRevision();
    let owner = postgresTableOwners.get(document);
    if (!owner) { owner = randomUUID(); postgresTableOwners.set(document, owner); }
    if (shuttingDown) throw Error('客户端正在退出，不能开始 PostgreSQL 结构操作');
    connectionConfig.assertAvailable(input.connectionId);
    const profile = store.resolveConnection(input.connectionId);
    if (profile.dialect !== 'postgresql') throw Error('结构操作需要已保存的 PostgreSQL 连接');
    if ((command === 'postgres.createTable.copy.apply' || command === 'postgres.createTable.staged.apply') && typeof input.taskId === 'string') {
      const { taskId } = input;
      if (tasks.has(taskId) || broker.isSqliteTask(taskId) || postgresScopedTaskOwners.has(taskId) || postgresScopedTaskOwners.size >= 32)
        throw Error('PostgreSQL 建表任务繁忙或编号重复');
      postgresScopedTaskOwners.set(taskId, columns!);
      try { return await broker.request(command, { ...input, profile, owner, connectionRevision }); }
      finally { postgresScopedTaskOwners.delete(taskId); }
    }
    const result = await broker.request(command, { ...input, profile, owner, connectionRevision });
    // 写入一旦发送，原事务回执必须交付，即使原文档已失效。
    if (!command.endsWith('.apply')) {
      columnsMain.assertCapturedOwner(columns);
      connectionConfig.assertAvailable(input.connectionId);
      if (shuttingDown || connectionRevision !== store.connectionRevision()) throw Error('PostgreSQL 结构操作来源已变化');
    }
    return result;
  }
  if (command === 'metadata.tableElements') {
    const revision = store.connectionRevision();
    const check = () => {
      columnsMain.assertCapturedOwner(columns);
      connectionConfig.assertAvailable(input.connectionId);
      if (shuttingDown || revision !== store.connectionRevision()) throw Error('表结构的原窗口或连接已变化');
    };
    check();
    const profile = store.resolveConnection(input.connectionId);
    const result = await broker.request(command, { ...input, profile });
    check();
    return result;
  }
  if (command === 'postgres.sequence.read' || command === 'postgres.sequence.targets' || command === 'postgres.routine.read' ||
      command === 'postgres.routine.dependencies' || command === 'postgres.routine.ownerTargets' ||
      command.startsWith('postgres.structure.') || command.startsWith('postgres.storage.') || command.startsWith('postgres.queryBuilder.') ||
      command === 'postgres.completion' || command === 'postgres.resultOrigins') {
    // 原文档、连接修订和实际会话必须一致，关闭中的会话也不再发布目录。
    const revision = store.connectionRevision();
    const scoped = (command === 'postgres.completion' || command === 'postgres.resultOrigins' || command === 'postgres.structure.queryDefinition') && input.sessionId;
    const binding = scoped ? sessions.get(input.sessionId) : undefined;
    const check = () => {
      columnsMain.assertCapturedOwner(columns);
      connectionConfig.assertAvailable(input.connectionId);
      if (shuttingDown || revision !== store.connectionRevision()) throw Error('PostgreSQL目录的原窗口或连接已变化');
      if (scoped &&
          (!binding?.postgres || binding.postgres.closing || sessions.get(input.sessionId) !== binding ||
            binding.connectionId !== input.connectionId || binding.postgres.database !== input.database ||
            !columnsMain.sharesDocumentOwner(binding.postgres.owner, columns!)))
        throw Error('PostgreSQL目录的原会话与窗口或数据库不符');
    };
    check();
    if (binding) {
      const result = await broker.request(command, input);
      check();
      return result;
    }
    const profile = store.resolveConnection(input.connectionId);
    if (profile.dialect !== 'postgresql') throw Error('目录读取需要已保存的 PostgreSQL 连接');
    const result = await broker.request(command, { ...input, profile });
    check();
    return result;
  }
  if (command === 'postgres.table.exportChoose') {
    columnsMain.assertCapturedOwner(columns);
    const document = columns!.owner.document;
    if (shuttingDown || postgresExportChoosing.has(document)) throw Error('客户端正在退出或原文件选择仍在进行');
    postgresExportChoosing.add(document);
    postgresExportFiles.delete(document);
    return queryFileOperation(async () => {
      try {
        const extension = postgresTableExportExtension(input.format);
        const chosen = await dialog.showSaveDialog(columns!.owner.window, { title: '导出 PostgreSQL 表数据',
          defaultPath: input.suggestedName, filters: [{ name: extension.toUpperCase(), extensions: [extension] }] });
        columnsMain.assertCapturedOwner(columns);
        if (shuttingDown) throw Error('客户端正在退出，文件选择已失效');
        if (chosen.canceled || !chosen.filePath) return null;
        const token = randomUUID();
        postgresExportFiles.set(document, { token, format: input.format, path: chosen.filePath, expires: Date.now() + 5 * 60 * 1000 });
        return { token, name: basename(chosen.filePath) };
      } finally { postgresExportChoosing.delete(document); }
    });
  }
  if (command === 'mysql.backup.chooseTool' || command === 'mysql.backup.chooseFile') {
    columnsMain.assertCapturedOwner(columns);
    const document = columns!.owner.document, revision = store.connectionRevision();
    const check = () => {
      columnsMain.assertCapturedOwner(columns);
      if (shuttingDown || revision !== store.connectionRevision()) throw Error('数据库备份的窗口或连接配置已变化');
    };
    check();
    if (databaseBackupChoosing.has(document)) throw Error('原窗口仍在选择备份文件');
    databaseBackupChoosing.add(document);
    mysqlBackupFiles.delete(document);
    return queryFileOperation(async () => {
      try {
        if (command === 'mysql.backup.chooseTool') {
          mysqlDumpTools.delete(document);
          const chosen = await dialog.showOpenDialog(columns!.owner.window, { title: mysqlDumpToolTitle, properties: ['openFile'],
            ...(process.platform === 'win32' ? { filters: [{ name: 'mysqldump / mariadb-dump', extensions: ['exe'] }] } : {}) });
          check();
          if (chosen.canceled || !chosen.filePaths[0]) return null;
          const tool = await inspectMysqlDumpTool(chosen.filePaths[0]);
          check();
          const token = randomUUID();
          mysqlDumpTools.set(document, { token, tool });
          return { token, name: basename(tool.path) };
        }
        const target: MysqlDatabaseBackupChooseInput = input, tool = mysqlDumpTools.get(document);
        connectionConfig.assertAvailable(target.connectionId);
        const profile = store.resolveConnection(target.connectionId);
        if (!tool || tool.token !== target.toolToken || profile.dialect !== tool.tool.family)
          throw Error('请选择与 MySQL 或 MariaDB 连接匹配的转储工具');
        const name = target.database.replace(/[<>:"/\\|?*]/g, '_');
        const archive = target.format === 'archive';
        const chosen = await dialog.showSaveDialog(columns!.owner.window, { title: mysqlDatabaseBackupTitle,
          defaultPath: name + (target.tableScope ? '-指定表备份' : '-整库备份') + (archive ? '.dbark-backup.zip' : '.sql'),
          filters: archive ? [{ name: 'tabrelio 数据库备份归档', extensions: ['zip'] }] : [{ name: 'SQL', extensions: ['sql'] }] });
        check();
        connectionConfig.assertAvailable(target.connectionId);
        if (chosen.canceled || !chosen.filePath) return null;
        if (!mysqlDatabaseBackupPathMatches(chosen.filePath, target.format)) throw Error('请选择与备份格式匹配的文件');
        const token = randomUUID();
        mysqlBackupFiles.set(document, { ...target, token, path: chosen.filePath, revision, expires: Date.now() + 5 * 60 * 1000 });
        return { token, name: basename(chosen.filePath) };
      } finally { databaseBackupChoosing.delete(document); }
    });
  }
  if (command === 'postgres.backup.chooseDumpTool' || command === 'postgres.backup.chooseDatabaseFile') {
    columnsMain.assertCapturedOwner(columns);
    const document = columns!.owner.document, revision = store.connectionRevision();
    const check = () => {
      columnsMain.assertCapturedOwner(columns);
      if (shuttingDown) throw Error('客户端正在退出，PostgreSQL 备份选择已失效');
    };
    check();
    if (databaseBackupChoosing.has(document)) throw Error('原窗口仍在选择 PostgreSQL 备份文件');
    databaseBackupChoosing.add(document);
    postgresDatabaseBackupFiles.delete(document);
    return queryFileOperation(async () => {
      try {
        if (command === 'postgres.backup.chooseDumpTool') {
          postgresDumpTools.delete(document);
          const chosen = await dialog.showOpenDialog(columns!.owner.window, { title: postgresDatabaseBackupPickToolTitle,
            properties: ['openFile'], ...(process.platform === 'win32' ? { filters: [{ name: 'pg_dump', extensions: ['exe'] }] } : {}) });
          check();
          if (chosen.canceled || !chosen.filePaths[0]) return null;
          const tool = await inspectPostgresNativeTool(chosen.filePaths[0], 'pg_dump');
          check();
          const token = randomUUID();
          postgresDumpTools.set(document, { token, tool });
          return { token, name: basename(tool.path) };
        }
        const target: PostgresDatabaseBackupChooseInput = input;
        const tool = postgresDumpTools.get(document);
        if (!tool || tool.token !== target.toolToken) throw Error('请选择本次数据库备份使用的 pg_dump');
        connectionConfig.assertAvailable(target.connectionId);
        if (store.resolveConnection(target.connectionId).dialect !== 'postgresql') throw Error('数据库备份需要已保存的 PostgreSQL 连接');
        const name = target.database.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').slice(0, 120);
        const custom = target.format === 'custom';
        const suffix = (target.relations ? '-对象备份' : target.schemas ? '-Schema备份' : '-整库备份') +
          (target.content === 'schema' ? '-仅结构' : target.content === 'data' ? '-仅数据' : '');
        const chosen = await dialog.showSaveDialog(columns!.owner.window, { title: postgresDatabaseBackupTitle,
          defaultPath: name + suffix + (custom ? '.dump' : '.sql'),
          filters: custom ? [{ name: 'PostgreSQL 自定义归档', extensions: [...postgresCustomArchiveExtensions] }] : [{ name: 'SQL', extensions: ['sql'] }] });
        check();
        connectionConfig.assertAvailable(target.connectionId);
        if (revision !== store.connectionRevision() || postgresDumpTools.get(document) !== tool)
          throw Error('PostgreSQL 数据库备份目标已变化');
        if (chosen.canceled || !chosen.filePath) return null;
        if (!(custom ? isPostgresCustomArchiveDestination(chosen.filePath) : /\.sql$/i.test(chosen.filePath)))
          throw Error('请选择与备份格式匹配的文件');
        const token = randomUUID();
        postgresDatabaseBackupFiles.set(document, { ...target, path: chosen.filePath, token, revision, expires: Date.now() + 5 * 60 * 1000 });
        return { token, name: basename(chosen.filePath) };
      } finally { databaseBackupChoosing.delete(document); }
    });
  }
  if (command === 'mysql.sqlFile.choose') {
    columnsMain.assertCapturedOwner(columns);
    const document = columns!.owner.document, revision = store.connectionRevision();
    const target: Pick<MysqlSqlFileChooseInput, 'encoding'> & Partial<MysqlSqlFileChooseInput> = input;
    const check = () => {
      columnsMain.assertCapturedOwner(columns);
      if (shuttingDown) throw Error('客户端正在退出，不能选择 SQL 文件');
      if (!target.connectionId) return;
      connectionConfig.assertAvailable(target.connectionId);
      const { dialect } = store.resolveConnection(target.connectionId);
      if (revision !== store.connectionRevision() || dialect !== 'mysql' && dialect !== 'mariadb')
        throw Error('SQL 文件执行的目标连接已变化');
    };
    check();
    if (sqlFileChoosing.has(document) || sqlFileInspections.has(document)) throw Error('原窗口仍在选择或检查 SQL 文件');
    sqlFileChoosing.add(document);
    mysqlSqlFileSources.delete(document);
    return queryFileOperation(async () => {
      try {
        const chosen = await dialog.showOpenDialog(columns!.owner.window, { title: mysqlSqlFileTitle,
          properties: ['openFile'], filters: [{ name: 'SQL', extensions: ['sql'] }] });
        check();
        if (chosen.canceled || !chosen.filePaths[0]) return null;
        const source = await inspectMysqlSqlFile(chosen.filePaths[0]);
        check();
        const token = randomUUID();
        mysqlSqlFileSources.set(document, { ...target, token, revision, source, expires: Date.now() + 5 * 60 * 1000 });
        return { token, name: basename(source.path), bytes: source.bytes };
      } finally { sqlFileChoosing.delete(document); }
    });
  }
  if (command === 'postgres.sqlFile.choose') {
    columnsMain.assertCapturedOwner(columns);
    const document = columns!.owner.document, revision = store.connectionRevision();
    const { connectionId, database, newDatabase } = input;
    const check = () => {
      columnsMain.assertCapturedOwner(columns);
      if (connectionId) connectionConfig.assertAvailable(connectionId);
      if (shuttingDown || connectionId && (revision !== store.connectionRevision() || store.resolveConnection(connectionId).dialect !== 'postgresql'))
        throw Error('PostgreSQL 文件执行的目标连接已变化');
    };
    check();
    if (sqlFileChoosing.has(document) || sqlFileInspections.has(document)) throw Error('原窗口仍在选择或检查 SQL 文件');
    sqlFileChoosing.add(document);
    postgresSqlFileSources.delete(document);
    return queryFileOperation(async () => {
      try {
        const chosen = await dialog.showOpenDialog(columns!.owner.window, { title: postgresSqlFileTitle,
          properties: ['openFile'], filters: [{ name: 'SQL', extensions: ['sql'] }] });
        check();
        if (chosen.canceled || !chosen.filePaths[0]) return null;
        const source = await inspectPostgresSqlFile(chosen.filePaths[0]);
        check();
        const token = randomUUID();
        postgresSqlFileSources.set(document, { token, connectionId, database, newDatabase, revision, source, expires: Date.now() + 5 * 60 * 1000 });
        return { token, name: basename(source.path), bytes: source.bytes };
      } finally { sqlFileChoosing.delete(document); }
    });
  }
  if (command === 'postgres.table.importSqlitePreview') {
    columnsMain.assertCapturedOwner(columns);
    const target: PostgresSqliteImportPreviewInput = input;
    const document = columns!.owner.document, owner = postgresTableOwners.get(document), revision = store.connectionRevision();
    const { source, taskId, connectionId, database, table, tabId, pageToken } = target;
    if (shuttingDown || !owner || postgresImportPreparing.has(document) || postgresImportChecks.has(taskId) ||
        postgresImportChecks.size >= 8 || tasks.has(taskId))
      throw Error('SQLite 来源预览繁忙，或 PostgreSQL 原表页已失效');
    const controller = new AbortController();
    const check = () => {
      controller.signal.throwIfAborted();
      columnsMain.assertCapturedOwner(columns);
      connectionConfig.assertAvailable(source.connectionId);
      connectionConfig.assertAvailable(connectionId);
      if (shuttingDown || postgresTableOwners.get(document) !== owner || store.connectionRevision() !== revision)
        throw Error('来源连接或 PostgreSQL 原表页已变化，请重新预览');
    };
    postgresSqliteImports.delete(document);
    postgresImportPreparing.add(document);
    postgresImportChecks.set(taskId, { owner: columns!, controller });
    return queryFileOperation(async () => {
      try {
        check();
        const profile = store.resolveConnection(connectionId);
        if (profile.dialect !== 'postgresql') throw Error('SQLite 传输的目标需要 PostgreSQL 连接');
        const conflictKeys: PostgresImportKey[] = await broker.request('postgres.table.importKeys', {
          connectionId, database, table, tabId, pageToken, owner, connectionRevision: revision, profile,
        });
        check();
        const snapshot: SqlitePostgresPreview = await broker.request('sqlite.tableTransfer.postgresSnapshot', { source, taskId, assertCurrent: check });
        check();
        const token = randomUUID();
        postgresSqliteImports.set(document, { token, owner, target, snapshot, conflictKeys, revision, expires: Date.now() + 5 * 60 * 1000 });
        return { token, name: source.table, header: snapshot.header, records: snapshot.records, bytes: snapshot.bytes, sample: snapshot.sample,
          sampleLimited: snapshot.records > snapshot.sample.length || snapshot.header.length > 12, conflictKeys };
      } finally {
        postgresImportPreparing.delete(document);
        postgresImportChecks.delete(taskId);
      }
    });
  }
  if (command === 'postgres.table.importChoose') {
    columnsMain.assertCapturedOwner(columns);
    const document = columns!.owner.document, revision = store.connectionRevision();
    const target: PostgresTableImportChooseInput = input;
    const owner = postgresTableOwners.get(document);
    if (shuttingDown || !owner || postgresImportPreparing.has(document))
      throw Error('PostgreSQL 原表页或文件选择当前不可用');
    postgresImportPreparing.add(document);
    postgresImportFiles.delete(document);
    return queryFileOperation(async () => {
      let workbookGrant: ImportBatchGrant | undefined;
      /** 文件对话框和只读检查的回包只归原文档与连接修订。 */
      const check = () => {
        columnsMain.assertCapturedOwner(columns);
        connectionConfig.assertAvailable(target.connectionId);
        if (shuttingDown || revision !== store.connectionRevision() || workbookGrant && workbookGrant !== importBatchGrant ||
            store.connections().find(profile => profile.id === target.connectionId)?.dialect !== 'postgresql')
          throw Error('PostgreSQL 导入的原连接已变化，请重新选择');
      };
      try {
        check();
        const records = 'format' in target;
        const format = records ? target.format : 'csv';
        const scanned = records ? target.scannedFile : undefined;
        const formatName = format.toUpperCase();
        const workbookToken = records && target.format === 'xlsx' ? target.workbookToken : undefined;
        const fileToken = scanned?.token ?? workbookToken;
        const workbookBatch = 'workbookBatch' in target ? target.workbookBatch : undefined;
        if (workbookBatch) {
          const grant = importBatchGrant;
          if (!grant?.workbooks || grant.dialect !== 'postgresql' || grant.token !== workbookBatch.token ||
              !columnsMain.sharesDocumentOwner(grant.owner, columns!) || grant.revision !== revision ||
              grant.target.format !== format ||
              (['connectionId', 'database', 'table'] as const).some(key => grant.target[key] !== target[key]) ||
              grant.files.size !== workbookBatch.sheets.length ||
              [...grant.files.keys()].some((token, index) => token !== workbookBatch.sheets[index].fileToken ||
                !grant.workbooks!.get(token)?.sheets.some(sheet => sheet.id === workbookBatch.sheets[index].sheetId)))
            throw Error('Excel 批次或工作表选择已失效，请重新选择工作簿');
          workbookGrant = grant;
        }
        const batch = !!workbookBatch || 'batch' in target && target.batch === true;
        const paths = workbookGrant ? workbookGrant.paths :
          fileToken ? [resolveFileToken(files, fileToken, 'import', format)] : await dialog.showOpenDialog(columns!.owner.window,
          { title: batch ? `选择多个 PostgreSQL ${formatName} 文件` : `选择 PostgreSQL ${formatName} 文件`,
            properties: batch ? ['openFile', 'multiSelections'] : ['openFile'],
            filters: [{ name: formatName, extensions: format === 'csv' ? ['csv', 'tsv'] : [format] }] })
          .then(chosen => chosen.canceled ? [] : batch ? chosen.filePaths : chosen.filePaths.slice(0, 1));
        check();
        if (!paths.length) return null;
        if (batch && (paths.length < 2 || paths.length > importBatchLimit || new Set(paths).size !== paths.length))
          throw Error(`请选择 2 至 ${importBatchLimit} 个不同文件`);
        const inspect = async (path: string, index: number) => {
          const selection = workbookBatch?.sheets[index];
          const result = records
          ? await inspectPostgresRecordImportSource(path, target.format === 'xml' ? { format: 'xml', encoding: 'utf8', xmlOptions: target.xmlOptions } :
            target.format === 'csv' ? { format: 'csv', encoding: target.encoding, csvDelimiter: target.csvDelimiter, csvHasHeader: target.csvHasHeader, ...csvRangeOption(target.csvRowRange) } :
              target.format === 'txt' ? { format: 'txt', encoding: target.encoding, txtOptions: target.txtOptions } :
                target.format === 'xlsx' ? { format: 'xlsx', encoding: 'utf8', excelOptions: {
                  ...target.excelOptions, sheetId: selection?.sheetId ?? ('sheetId' in target.excelOptions ? target.excelOptions.sheetId : ''),
                } } :
                { format: 'json', encoding: target.encoding }, check)
          : await inspectPostgresCopySource(path, target.csvDelimiter, target.csvHasHeader, target.csvRowRange, check, batch);
          const original = selection && workbookGrant?.workbooks?.get(selection.fileToken)?.source;
          if (selection && (!original || !('sha256' in result.source) ||
              result.source.sha256 !== original.sha256 || result.source.bytes !== original.bytes))
            throw Error('工作簿在读取目录后已变化，请重新选择工作簿');
          return result;
        };
        const first = await inspect(paths[0], 0);
        check();
        // 新表向导沿用已选文件，只有原字节指纹匹配才签发原表页导入能力。
        if (scanned && (!('sha256' in first.source) || first.source.sha256 !== scanned.expectedSource.sha256 || first.source.bytes !== scanned.expectedSource.bytes))
          throw Error(`${formatName} 源文件已变化，请退出向导并核对已创建的表`);
        const selected: PostgresImportFile[] = [first.source];
        let batchFiles: { name: string; records: number; sheet?: string }[] | undefined;
        let count = 'records' in first.source ? first.source.records : undefined;
        let bytes = first.source.bytes;
        if (batch) {
          for (const [index, path] of paths.slice(1).entries()) {
            try {
              const { source } = await inspect(path, index + 1);
              check();
              if (!postgresImportColumnOrder(first.source.header, source.header))
                throw Error('源字段与第一个文件不匹配');
              selected.push(source);
            } catch (reason) {
              check();
              throw Error(`第 ${index + 2} 个文件未通过扫描。${reason instanceof Error ? reason.message : '读取失败'}`);
            }
          }
          let recordsTotal = 0;
          bytes = 0;
          batchFiles = selected.map((source, index) => {
            const records = postgresImportFileRecords(source);
            if (!records) throw Error('批次中有文件没有可导入的记录');
            recordsTotal += records; bytes += source.bytes;
            const selection = workbookBatch?.sheets[index];
            const sheet = selection && workbookGrant?.workbooks?.get(selection.fileToken)?.sheets.find(sheet => sheet.id === selection.sheetId)?.name;
            return { name: basename(source.path), records, ...(sheet ? { sheet } : {}) };
          });
          count = recordsTotal;
          if (!Number.isSafeInteger(count) || !Number.isSafeInteger(bytes)) throw Error('批次记录数或字节数超过可确认范围');
        }
        const source: PostgresImportSource = batch ? { header: first.source.header, files: selected } : first.source;
        const conflictKeys = scanned ? [] : await broker.request('postgres.table.importKeys', {
          connectionId: target.connectionId, database: target.database, table: target.table, tabId: target.tabId, pageToken: target.pageToken,
          owner, connectionRevision: revision, profile: store.resolveConnection(target.connectionId),
        }) as PostgresImportKey[];
        check();
        const token = randomUUID();
        postgresImportFiles.set(document, { token, target, source, conflictKeys, revision, expires: Date.now() + 5 * 60 * 1000 });
        return { token, name: batch ? `${selected.length} 个文件` : basename(first.source.path), header: source.header, bytes,
          sample: first.sample, sampleLimited: first.sampleLimited, conflictKeys,
          ...(count === undefined ? {} : { records: count }), ...(batchFiles ? { files: batchFiles } : {}) };
      } finally { postgresImportPreparing.delete(document); }
    });
  }
  if (command === 'postgres.table.importCheck') {
    columnsMain.assertCapturedOwner(columns);
    const target: PostgresTableImportCheckInput = input;
    const document = columns!.owner.document, owner = postgresTableOwners.get(document);
    const file = postgresImportFiles.get(document);
    if (shuttingDown || !owner || !file || postgresImportPreparing.has(document) || tasks.has(target.taskId) ||
        postgresImportChecks.has(target.taskId) || file.expires <= Date.now() || file.token !== target.fileToken || 'format' in file.target ||
        !('version' in file.source) || (['connectionId', 'database', 'table', 'tabId', 'pageToken'] as const)
          .some(key => file.target[key] !== target[key]))
      throw Error('PostgreSQL 原表页或 CSV 文件选择已失效');
    const { source, target: choice } = file;
    const controller = new AbortController();
    /** 原表页、连接和文件租约只读复核，不发数据库请求或扩大文件授权。 */
    const check = () => {
      controller.signal.throwIfAborted();
      columnsMain.assertCapturedOwner(columns);
      connectionConfig.assertAvailable(target.connectionId);
      if (shuttingDown || postgresTableOwners.get(document) !== owner || postgresImportFiles.get(document) !== file ||
          file.revision !== store.connectionRevision())
        throw Error('PostgreSQL 原表页或 CSV 文件选择已失效');
    };
    check();
    postgresImportPreparing.add(document);
    postgresImportChecks.set(target.taskId, { owner: columns!, controller });
    return queryFileOperation(async () => {
      try {
        const checked = await preflightPostgresCopySource(source, choice.csvHasHeader, choice.csvRowRange, check, controller.signal);
        check();
        file.source = checked;
        file.expires = Date.now() + 5 * 60 * 1000;
        return { state: 'checked', records: checked.selection.records };
      } catch (reason) {
        if (controller.signal.aborted) return { state: 'cancelled' };
        if (postgresImportFiles.get(document) === file) postgresImportFiles.delete(document);
        throw reason;
      } finally {
        postgresImportPreparing.delete(document);
        postgresImportChecks.delete(target.taskId);
      }
    });
  }
  // 原生文件路径仅由 Main 取得。引擎捕获原页，恢复前重新核对连接绑定及窗口归属。
  if (command === 'postgres.table.draft.save' || command === 'postgres.table.draft.restore') {
    columnsMain.assertCapturedOwner(columns);
    const { connectionId, database, table, tabId, pageToken } = input;
    const document = columns!.owner.document;
    const tableOwner = postgresTableOwners.get(document);
    const connectionRevision = store.connectionRevision();
    const profile = store.connections().find(item => item.id === connectionId);
    if (!tableOwner || profile?.dialect !== 'postgresql') throw Error('PostgreSQL 草稿需要已打开的普通表页');
    const endpoint = queryConnectionDigest(profile);
    const owner = { assertCurrent: () => {
      columnsMain.assertCapturedOwner(columns);
      connectionConfig.assertAvailable(connectionId);
      if (shuttingDown || connectionRevision !== store.connectionRevision()) throw Error('PostgreSQL 草稿的窗口或连接已变化');
    } };
    const scope = { connectionId, database, table, tabId, owner: tableOwner, connectionRevision };
    return queryFileOperation(async () => {
      owner.assertCurrent();
      if (command === 'postgres.table.draft.save') {
        const file = await broker.request('postgres.table.draft.capture', { ...scope, pageToken, changes: input.changes, endpoint }) as PostgresDraftDocument;
        owner.assertCurrent();
        const result = await postgresDraftFiles.save(file, owner);
        if (result) columns!.snapshotSaved = true;
        return result;
      }
      const selected = await postgresDraftFiles.open(owner);
      if (!selected) return null;
      const file = selected.document;
      if (file.endpoint !== endpoint || file.target.connectionId !== connectionId || file.target.database !== database || file.target.table !== table)
        throw Error('PostgreSQL 草稿不属于当前连接、数据库或表');
      const result = await broker.request('postgres.table.draft.restoreVerified', { ...scope, pageToken, document: file,
        profile: store.resolveConnection(connectionId) }) as Omit<PostgresDraftRestored, 'name'>;
      try { owner.assertCurrent(); }
      catch (error) {
        if (result.page.exportToken) await broker.request('postgres.table.release', { ...scope, pageToken: result.page.exportToken }).catch(() => {});
        throw error;
      }
      return { ...result, name: selected.name };
    });
  }
  if (command === 'postgres.queryRecordPage' || command === 'postgres.table.page' || command === 'postgres.table.collect' || command === 'postgres.table.preview' || command === 'postgres.table.references' || command === 'postgres.table.related' ||
      command === 'postgres.table.recordMatchKeys' || command === 'postgres.table.recordMatchPreview' ||
      command === 'postgres.table.values' || command === 'postgres.table.statistics' || command === 'postgres.table.histogram' || command === 'postgres.table.calendar' ||
      command === 'postgres.table.apply' || command === 'postgres.table.filteredUpdate' || command === 'postgres.table.filteredDelete' || command === 'postgres.table.release') {
    columnsMain.assertCapturedOwner(columns);
    const document = columns!.owner.document;
    let owner = postgresTableOwners.get(document);
    if (!owner) { owner = randomUUID(); postgresTableOwners.set(document, owner); }
    const request = { ...input, owner, connectionRevision: store.connectionRevision() };
    const originalSession = command === 'postgres.queryRecordPage' ? sessions.get(input.sessionId) : undefined;
    const checkOriginalSession = () => {
      if (command === 'postgres.queryRecordPage' && (!originalSession?.postgres || originalSession.postgres.closing ||
          sessions.get(input.sessionId) !== originalSession || originalSession.connectionId !== input.connectionId ||
          originalSession.postgres.database !== input.database ||
          !columnsMain.sharesDocumentOwner(originalSession.postgres.owner, columns!)))
        throw Error('PostgreSQL 查询记录的原窗口或会话已变化');
    };
    checkOriginalSession();
    if (command === 'postgres.table.release' || (command === 'postgres.table.related' && input.operation === 'close')) {
      if (command === 'postgres.table.release') postgresRecordMatchPreviews.release(document, input);
      return broker.request(command, request);
    }
    if (shuttingDown) throw Error('客户端正在退出，不能开始PostgreSQL表页操作');
    connectionConfig.assertAvailable(input.connectionId);
    const connection = store.connections().find(profile => profile.id === input.connectionId);
    if (connection?.dialect !== 'postgresql') throw Error('表页需要已保存的PostgreSQL连接');
    const credentials = command === 'postgres.table.preview' ? {} : { profile: store.resolveConnection(input.connectionId) };
    const apply = () => broker.request(command, { ...request, ...credentials });
    const binding = command === 'postgres.table.apply' && input.confirmedTarget !== undefined
      ? postgresRecordMatchPreviews.take(document, request.connectionRevision, input) : undefined;
    const result = binding ? await runPostgresRecordMatch(resultInsertReceiptSchema.parse({ connection: connection.name, dialect: connection.dialect,
      database: binding.database, table: binding.table, rows: binding.rows, mode: binding.mode, outcome: 'pending' }), apply) : await apply();
    if (command !== 'postgres.table.apply' || result?.draftsRetained) {
      try {
        columnsMain.assertCapturedOwner(columns);
        checkOriginalSession();
        connectionConfig.assertAvailable(input.connectionId);
        if (shuttingDown || request.connectionRevision !== store.connectionRevision()) throw Error('PostgreSQL表页来源已变化');
        if (command === 'postgres.table.recordMatchPreview') postgresRecordMatchPreviews.remember(document, request.connectionRevision, input, result);
      } catch (error) {
        if (command === 'postgres.table.references' && result?.opened) {
          const { connectionId, database, connectionRevision } = request;
          await broker.request('postgres.table.related', { connectionId, database, connectionRevision, owner,
            ...result.opened, operation: 'close' }).catch(() => {});
        }
        const pageToken = command === 'postgres.queryRecordPage' ? result?.page?.pageToken : command === 'postgres.table.related' ? result?.pageToken :
          command === 'postgres.table.references' || command === 'postgres.table.values' || command === 'postgres.table.statistics' ||
          command === 'postgres.table.histogram' || command === 'postgres.table.calendar' ? undefined :
          command === 'postgres.table.page' ? result?.exportToken ?? result?.pageToken : input.pageToken;
        if (pageToken) {
          const { connectionId, database, tabId, connectionRevision } = request;
          const table = command === 'postgres.queryRecordPage' ? result.table : request.table;
          await broker.request('postgres.table.release', { connectionId, database, table, tabId, connectionRevision, owner, pageToken,
            ...(command === 'postgres.table.recordMatchPreview' && result?.previewToken ? { previewToken: result.previewToken } : {}) }).catch(() => {});
        }
        // 来源已经撤销时仍交付实际回滚结果，避免界面误判事务终态。
        if (command === 'postgres.table.apply') return { ...result, draftsRetained: undefined };
        throw error;
      }
    }
    return result;
  }
  if (command === 'sqlite.structureCompare.apply') {
    columnsMain.assertCapturedOwner(columns);
    const request = input as SqliteStructureSyncApplyInput;
    const { taskId } = request.input;
    if (tasks.has(taskId) || sqliteStructureSyncTasks.has(taskId) || store.tasks().some(task => task.id === taskId))
      throw Error('任务编号已使用，请重新发起操作');
    const names = new Map(store.connections().filter(profile => profile.dialect === 'sqlite').map(profile => [profile.id, profile.name]));
    const receipt = sqliteStructureSyncPlans.receipt(columns!.owner.document, request, id => names.get(id));
    if (receipt) sqliteStructureSyncTasks.set(taskId, receipt);
    try { return await dispatch(request.command, request.input, columns); }
    finally { sqliteStructureSyncTasks.delete(taskId); }
  }
  if (command.startsWith('sqlite.objects.')) {
    const id = input.taskId;
    if (id && (tasks.has(id) || completionTasks.has(id) || savedQueryPages?.owns(id) || historyPages?.owns(id) || historyDelete?.owns(id))) throw Error('任务编号已使用，请重新发起操作');
    return sqliteObjects.request(columns!, command, input);
  }
  if (command === 'query.cancel' && tasks.get(input.taskId)?.kind.startsWith('sqlite.objects.') && sqliteObjects.owns(input.taskId)) return sqliteObjects.cancel(columns!, input.taskId);
  if (command.startsWith('sqlite.tableMaintenance.')) {
    const id = input.taskId;
    if (id && (tasks.has(id) || completionTasks.has(id) || savedQueryPages?.owns(id) || historyPages?.owns(id) || historyDelete?.owns(id))) throw Error('任务编号已使用，请重新发起操作');
    return sqliteTableMaintenance.request(columns!, command, input);
  }
  if (command === 'query.cancel' && tasks.get(input.taskId)?.kind.startsWith('sqlite.tableMaintenance.') && sqliteTableMaintenance.owns(input.taskId)) return sqliteTableMaintenance.cancel(columns!, input.taskId);
  if (command.startsWith('sqlite.tableRename.')) {
    const id = input.taskId;
    if (id && (tasks.has(id) || completionTasks.has(id) || savedQueryPages?.owns(id) || historyPages?.owns(id) || historyDelete?.owns(id))) throw Error('任务编号已使用，请重新发起操作');
    return sqliteTableRename.request(columns!, command, input);
  }
  if (command === 'query.cancel' && tasks.get(input.taskId)?.kind.startsWith('sqlite.tableRename.') && sqliteTableRename.owns(input.taskId)) return sqliteTableRename.cancel(columns!, input.taskId);
  if (command.startsWith('sqlite.tableRebuild.')) {
    const id = input.taskId;
    if (id && (tasks.has(id) || completionTasks.has(id) || savedQueryPages?.owns(id) || historyPages?.owns(id) || historyDelete?.owns(id))) throw Error('任务编号已使用，请重新发起操作');
    return sqliteTableRebuild.request(columns!, command, input);
  }
  if (command === 'query.cancel' && tasks.get(input.taskId)?.kind.startsWith('sqlite.tableRebuild.') && sqliteTableRebuild.owns(input.taskId)) return sqliteTableRebuild.cancel(columns!, input.taskId);
  if (command.startsWith('sqlite.columns.')) {
    const id = input.taskId;
    if (id && (tasks.has(id) || completionTasks.has(id) || savedQueryPages?.owns(id) || historyPages?.owns(id) || historyDelete?.owns(id))) throw Error('任务编号已使用，请重新发起操作');
    return sqliteColumns.request(columns!, command, input);
  }
  if (command === 'query.cancel' && tasks.get(input.taskId)?.kind.startsWith('sqlite.columns.') && sqliteColumns.owns(input.taskId)) return sqliteColumns.cancel(columns!, input.taskId);
  if (command.startsWith('sqlite.indexes.')) {
    const id = input.taskId;
    if (id && (tasks.has(id) || completionTasks.has(id) || savedQueryPages?.owns(id) || historyPages?.owns(id) || historyDelete?.owns(id))) throw Error('任务编号已使用，请重新发起操作');
    return sqliteIndexes.request(columns!, command, input);
  }
  if (command === 'query.cancel' && tasks.get(input.taskId)?.kind.startsWith('sqlite.indexes.') && sqliteIndexes.owns(input.taskId)) return sqliteIndexes.cancel(columns!, input.taskId);
  if (command.startsWith('sqlite.tableImport.') || command.startsWith('sqlite.importSource.')) {
    const id = input.taskId;
    if (id && (tasks.has(id) || completionTasks.has(id) || savedQueryPages?.owns(id) || historyPages?.owns(id) || historyDelete?.owns(id))) throw Error('任务编号已使用，请重新发起操作');
    return sqliteTableImports.request(columns!, command, input);
  }
  if (command === 'query.cancel' && (tasks.get(input.taskId)?.kind.startsWith('sqlite.tableImport.') || tasks.get(input.taskId)?.kind === 'sqlite.importSource.inspect') && sqliteTableImports.owns(input.taskId)) return sqliteTableImports.cancel(columns!, input.taskId);
  if (command.startsWith('sqlite.tableCreate.')) {
    // 同步沿原全局编号门，不能与搜索、历史或补全的在途任务复用编号。
    const id = input.taskId;
    if (id && (tasks.has(id) || completionTasks.has(id) || savedQueryPages?.owns(id) || historyPages?.owns(id) || historyDelete?.owns(id))) throw Error('任务编号已使用，请重新发起操作');
    return sqliteTableCreates.request(columns!, command, input);
  }
  if (command === 'query.cancel' && tasks.get(input.taskId)?.kind.startsWith('sqlite.tableCreate.') && sqliteTableCreates.owns(input.taskId)) return sqliteTableCreates.cancel(columns!, input.taskId);
  if (command === 'table.filteredDelete.preview') return filteredDeletes.preview(input, columns!);
  if (command === 'table.filteredDelete.apply') return filteredDeletes.apply(input, columns!);
  if (command === 'table.filteredDelete.release') return filteredDeletes.release(input, columns!);
  if (command === 'query.cancel' && filteredDeletes.has(input.taskId)) return filteredDeletes.cancel(input.taskId, columns!);
  if (command === 'table.filteredUpdate.preview') return filteredUpdates.preview(input, columns!);
  if (command === 'table.filteredUpdate.apply') return filteredUpdates.apply(input, columns!);
  if (command === 'table.filteredUpdate.release') return filteredUpdates.release(input, columns!);
  if (command === 'query.cancel' && filteredUpdates.has(input.taskId)) return filteredUpdates.cancel(input.taskId, columns!);
  // 选择与写盘绑定原主文档。只用本机连接概要保护 SQLite 文件，不连接数据库。
  if (command === 'binaryCellFiles.open' || command === 'binaryCellFiles.save' || command === 'cellFiles.saveText' || command === 'dataCompare.report.save' ||
      command === 'dataCompare.crossEngineReport.save' || command === 'structureCompare.report.save' || command === 'structureCompare.report.open' || command === 'structureCompare.crossEngineReport.save' ||
      command === 'relationshipDiagram.savePng' || command === 'gridRange.savePng' || command === 'gridRange.choosePng') {
    const crossStructureReport = command === 'structureCompare.crossEngineReport.save';
    const openStructure = command === 'structureCompare.report.open';
    const crossReportRevision = crossStructureReport || command === 'dataCompare.crossEngineReport.save' ? store.connectionRevision() : undefined;
    const assertCurrent = () => {
      columnsMain.assertCapturedOwner(columns);
      if (shuttingDown) throw Error(openStructure ? structureCompareReportZh.shutdown : binaryCellFileText.shuttingDown);
      if (crossReportRevision !== undefined && crossReportRevision !== store.connectionRevision())
        throw Error('导出期间连接已变化，请重新核对');
      if (crossStructureReport) crossEngineStructureReports.current(columns!.owner.document, crossReportRevision!, input.snapshotId);
    };
    assertCurrent();
    if (binaryCellFileActive) throw Error(openStructure ? structureCompareReportZh.busy : binaryCellFileText.busy);
    binaryCellFileActive = true;
    try {
      return await queryFileOperation(async () => {
        assertCurrent();
        // 只接受当前主窗口明确选择的单个文件，不接受渲染进程传入的路径或同步指令。
        if (openStructure) {
          const chosen = await dialog.showOpenDialog(columns!.owner.window, { title: structureCompareReportZh.open,
            properties: ['openFile'], filters: [{ name: structureCompareReportZh.fileType, extensions: ['json'] }] });
          assertCurrent();
          if (chosen.canceled) return null;
          if (chosen.filePaths.length !== 1) throw Error(structureCompareReportZh.invalid);
          return readStructureReportFile(chosen.filePaths[0], assertCurrent);
        }
        // 跨库报告从引擎快照冻结内容，文件授权只覆盖本次保存。
        const crossReport: { json: string; tableCount: number } | undefined = crossReportRevision === undefined ? undefined :
          crossStructureReport ? crossEngineStructureReports.encode(columns!.owner.document, crossReportRevision, input) :
          await broker.request('mysql.dataTransfer.crossCompareReport', {
            ...input, owner: networkCompareOwner(columns!), connectionRevision: crossReportRevision,
          });
        assertCurrent();
        const crossReportText = crossReport && (crossStructureReport ? crossEngineStructureReportZh : crossEngineCompareReportZh);
        const structureReport = command === 'structureCompare.report.save';
        const report = crossReport?.json ?? (structureReport ? JSON.stringify(input.report) + '\n' :
          command === 'dataCompare.report.save' ? encodeDataCompareReport(input.report) : undefined);
        const batchReport = command === 'dataCompare.report.save' && input.report.format === dataCompareBatchReportFormat;
        const extractReport = command === 'dataCompare.report.save' && input.report.format === dataCompareExtractFormat;
        const transferReport = command === 'dataCompare.report.save' && input.report.version === transferDataCompareReportVersion;
        const structureBatchReport = structureReport && input.report.format === structureCompareBatchReportFormat;
        const structureExtract = structureReport && input.report.format === structureCompareExtractFormat;
        const reportText = structureReport ? structureCompareReportZh : dataCompareReportZh;
        const reportBytes = structureReport ? structureCompareReportBytes : dataCompareReportBytes;
        if (report && Buffer.byteLength(report, 'utf8') > reportBytes)
          throw Error(crossReportText ? crossReportText.budget :
            structureBatchReport ? structureCompareReportZh.batchBudget : batchReport ? dataCompareReportZh.batchBudget : reportText.budget);
        const filters = [{ name: binaryCellFileText.allFiles, extensions: ['*'] }];
        if (command === 'binaryCellFiles.open') {
          const chosen = await dialog.showOpenDialog(window!, { title: binaryCellFileText.openTitle, properties: ['openFile'], filters });
          assertCurrent();
          if (chosen.canceled || !chosen.filePaths.length) return null;
          return readBinaryCellFile(chosen.filePaths[0], assertCurrent);
        }
        let filePath: string;
        if (command === 'gridRange.savePng' && input.fileToken !== undefined) {
          const target = gridRangePngTarget;
          if (!target || target.token !== input.fileToken || !columnsMain.sharesDocumentOwner(target.owner, columns!))
            throw Error(gridRangePngText.targetExpired);
          gridRangePngTarget = undefined;
          filePath = target.path;
        } else {
          const choosingGridPng = command === 'gridRange.choosePng';
          if (choosingGridPng) gridRangePngTarget = undefined;
          const png = command === 'relationshipDiagram.savePng' ? relationshipDiagramPngText :
            choosingGridPng || command === 'gridRange.savePng' ? gridRangePngText : undefined;
          const chosen = await dialog.showSaveDialog(window!, png ?
            { title: png.title, defaultPath: png.name, filters: [{ name: png.filter, extensions: ['png'] }] } :
            report ? { title: crossReportText?.save ?? (structureExtract ? structureCompareReportZh.extractSave :
              structureBatchReport ? structureCompareReportZh.batchSave : reportText.save),
              defaultPath: crossReportText?.defaultName ?? (
                structureExtract ? structureCompareReportZh.extractName :
                extractReport ? (transferReport ? dataCompareReportZh.transferExtractName : dataCompareReportZh.extractName) :
                structureBatchReport ? structureCompareReportZh.batchName : batchReport ? (transferReport ? dataCompareReportZh.transferBatchName : dataCompareReportZh.batchName)
                  : transferReport ? dataCompareReportZh.transferName : reportText.defaultName),
              filters: [{ name: reportText.fileType, extensions: ['json'] }] } :
            command === 'cellFiles.saveText' ?
            { title: textCellFileTitle, defaultPath: 'cell.txt', filters: [{ name: 'UTF-8 文本', extensions: ['txt'] }, ...filters] } :
            { title: binaryCellFileText.saveTitle, defaultPath: input.suggestedName ?? binaryCellFileText.defaultName, filters });
          assertCurrent();
          if (chosen.canceled || !chosen.filePath) return null;
          if (png && extname(chosen.filePath).toLowerCase() !== '.png') throw Error(png.extension);
          if (report && extname(chosen.filePath).toLowerCase() !== '.json') throw Error(dataCompareReportZh.extension);
          filePath = chosen.filePath;
          if (choosingGridPng) {
            // 仅保留本主文档最近一次选择，只能用于一次通过校验的选区 PNG 写入。
            const token = randomUUID();
            gridRangePngTarget = { token, path: filePath, owner: columns! };
            return { token, name: basename(filePath) };
          }
        }
        const release = await exportReservations.acquire(filePath);
        try {
          assertCurrent();
          await assertSqliteExportDestination(filePath, store.connections());
          assertCurrent();
          if (report) {
            const saved = await writeOwnedLocalFile(filePath, Buffer.from(report, 'utf8'), assertCurrent,
              reportBytes, reportText.failed, privateAtomicFileIO);
            return crossReport ? { name: saved.name, tableCount: crossReport.tableCount } : { name: saved.name };
          }
          // 文件替换前最后核活由服务执行；成功替换后的回执不能因迟到导航被改写成可重试失败。
          return await (command === 'cellFiles.saveText' ? writeTextCellFile(filePath, input, assertCurrent) :
            writeBinaryCellFile(filePath, command === 'gridRange.savePng' ? input.base64 : input, assertCurrent));
        } finally { release(); }
      });
    } finally { binaryCellFileActive = false; }
  }
  if (command === 'result.insertPreview') return resultInserts.preview(input, columns!);
  if (command === 'result.insertApply') return resultInserts.apply(input, columns!);
  if (command === 'result.insertRelease') return resultInserts.release(input, columns!);
  if (command === 'query.cancel' && tasks.get(input.taskId)?.kind.startsWith('result.insert') && resultInserts.has(input.taskId)) return resultInserts.cancel(input.taskId, columns!);
  // 导入配置只写本地白名单元数据，绑定真实主窗口文档，不委派引擎或读取连接秘密。
  if (command.startsWith('files.importPresets.')) {
    const assertCurrent = () => { columnsMain.assertCapturedOwner(columns); if (shuttingDown) throw Error('客户端正在退出，不能读写导入配置'); };
    assertCurrent();
    if (command === 'files.importPresets.list') return store.importPresets();
    if (command === 'files.importPresets.save') return store.saveImportPreset(input, assertCurrent);
    if (command === 'files.importPresets.delete') return store.deleteImportPreset(input, assertCurrent);
    throw Error('未知的导入配置操作');
  }
  // 查询分组仅操作本地组织元数据，不占用连接锁、不委派数据库任务或执行历史。
  if (command === 'queries.organizationGet' || command === 'queries.organizationApply') {
    if (shuttingDown) throw Error('客户端正在退出，不能整理保存查询分组');
    return command === 'queries.organizationGet' ? store.queryOrganization() : store.applyQueryOrganization(input);
  }
  if (command === 'queries.externalStart' || command === 'queries.externalPreview' || command === 'queries.externalApply' || command === 'queries.externalDiscard' || command === 'queries.externalKeep' || command === 'queries.externalResume' || command === 'queries.externalReopen') {
    const scope = { document: columns!.owner.document, assertCurrent: () => {
      columnsMain.assertCapturedOwner(columns);
      if (shuttingDown) throw Error('客户端正在退出，不能继续外部编辑');
    } };
    scope.assertCurrent();
    return queryFileOperation(async () => {
      if (command === 'queries.externalStart') return savedQueryExternal.start(input, scope);
      if (command === 'queries.externalResume') return savedQueryExternal.resume(scope);
      if (command === 'queries.externalReopen') return savedQueryExternal.reopen(input.sessionId, scope);
      if (command === 'queries.externalPreview') return savedQueryExternal.preview(input.sessionId, scope);
      if (command === 'queries.externalApply') return savedQueryExternal.apply(input.sessionId, input.previewId, scope);
      if (command === 'queries.externalKeep') return savedQueryExternal.keep(input.sessionId, scope);
      return savedQueryExternal.discard(input.sessionId, scope);
    });
  }
  // 插入保存查询正文只读本地原记录，不领取来源绑定、连接配置锁或数据库任务。
  if (command === 'queries.readText') {
    columnsMain.assertCapturedOwner(columns);
    if (shuttingDown) throw Error('客户端正在退出，不能读取保存查询正文');
    return savedQuerySearches.readText(input);
  }
  // 只把原记录的完整正文写入系统剪贴板，不接收渲染进程提供的 SQL。
  if (command === 'queries.copySql' || command === 'history.copySql') {
    columnsMain.assertCapturedOwner(columns);
    if (shuttingDown) throw Error('客户端正在退出，不能复制 SQL');
    const sql = command === 'history.copySql' ? historyPages.readSql(input).sql : savedQuerySearches.readText(input).query.sql;
    columnsMain.assertCapturedOwner(columns);
    return clipboard.writeText(sql);
  }
  // 文件路径仅来自原生对话框。领取目标占用后按原摘要读取本地快照，再原子保存。
  if (command === 'queries.exportSql' || command === 'history.exportSql') {
    const fromHistory = command === 'history.exportSql';
    const assertCurrent = () => {
      columnsMain.assertCapturedOwner(columns);
      if (shuttingDown) throw Error('客户端正在退出，不能另存 SQL');
    };
    assertCurrent();
    return queryFileOperation(async () => {
      const selected = await dialog.showSaveDialog(columns!.owner.window, {
        title: fromHistory ? '另存执行历史为 SQL' : '另存保存查询为 SQL',
        defaultPath: fromHistory ? '执行历史.sql' : '保存查询.sql', filters: [{ name: 'SQL 文件', extensions: ['sql'] }],
      });
      assertCurrent();
      if (selected.canceled || !selected.filePath) return { status: 'cancelled' };
      const release = await exportReservations.acquire(selected.filePath);
      try {
        assertCurrent();
        const reference = { id: input.id, digest: input.digest };
        const sql = fromHistory ? historyPages.readSql(reference).sql : savedQuerySearches.readText(reference).query.sql;
        await writeQueryFileBytes(selected.filePath, encodeQueryFile(sql, input.encoding ?? 'utf8'), assertCurrent);
        return { status: 'saved', name: basename(selected.filePath) };
      } finally { release(); }
    });
  }
  // 两种范围共用文件目标锁，只有主进程读取归档正文。
  if (command === 'queries.exportSqlArchive' || command === 'history.exportSqlArchive') {
    const fromHistory = command === 'history.exportSqlArchive';
    const filters = input.filters;
    const label = fromHistory ? '执行历史' : '保存查询';
    const readRevision = () => fromHistory ? store.historyPageRevision() : store.queryPageRevision(filters);
    const revision = filters ? readRevision() : undefined;
    const assertCurrent = () => {
      columnsMain.assertCapturedOwner(columns);
      if (shuttingDown) throw Error('客户端正在退出，不能导出所选查询');
      if (revision !== undefined && revision !== readRevision())
        throw Error(`${label}或连接配置已变化，请重新筛选后导出`);
    };
    assertCurrent();
    return queryFileOperation(async () => {
      const items = filters
        ? await (fromHistory ? historyPages.collectArchiveReferences(filters, assertCurrent) : savedQueryPages.collectArchiveReferences(filters, assertCurrent))
        : input.items;
      assertCurrent();
      if (!items.length) throw Error(`当前筛选没有匹配的${label}，未导出 ZIP`);
      const title = filters ? `导出筛选匹配的 ${items.length} 条` : '导出所选';
      const selected = await dialog.showSaveDialog(columns!.owner.window, {
        title: `${title}${fromHistory ? '历史' : filters ? label : '查询'}为 ZIP`,
        defaultPath: `${filters ? '筛选' : ''}${label}.zip`,
        filters: [{ name: 'ZIP 文件', extensions: ['zip'] }],
      });
      assertCurrent();
      if (selected.canceled || !selected.filePath) return { status: 'cancelled' };
      const release = await exportReservations.acquire(selected.filePath);
      try {
        await writeQuerySqlArchive(selected.filePath, items,
          item => fromHistory ? historyPages.readArchiveItem(item) : savedQuerySearches.readText(item).query,
          assertCurrent, input.encoding ?? 'utf8');
        return { status: 'saved', name: basename(selected.filePath), count: items.length };
      } finally { release(); }
    });
  }
  // 先完整读取并校验，再以单次事务写入查询库；显式选中的连接不能在等待期间换代。
  if (command === 'queries.importSql') {
    const archive = input.archive === true;
    const target = input.target, revision = target ? store.connectionRevision() : undefined;
    const assertCurrent = () => {
      columnsMain.assertCapturedOwner(columns);
      if (shuttingDown) throw Error('客户端正在退出，不能导入保存查询');
      if (target) {
        if (revision !== store.connectionRevision()) throw Error('导入目标连接已变化，请重新选择');
        connectionConfig.assertAvailable(target.connectionId);
      }
    };
    assertCurrent();
    if (target) store.assertSavedQueryTarget(target);
    return queryFileOperation(async () => {
      const selected = await dialog.showOpenDialog(columns!.owner.window, {
        title: archive ? '导入 SQL ZIP 到保存查询' : '导入 SQL 到保存查询',
        properties: archive ? ['openFile'] : ['openFile', 'multiSelections'],
        filters: [archive ? { name: 'ZIP 文件', extensions: ['zip'] } : { name: 'SQL 文件', extensions: ['sql'] }],
      });
      assertCurrent();
      if (selected.canceled || !selected.filePaths.length) return { status: 'cancelled' };
      if (archive) {
        if (selected.filePaths.length !== 1) throw Error('每次请选择一个 SQL ZIP 文件');
        const snapshot = await readQueryFileSnapshot(selected.filePaths[0], assertCurrent, undefined,
          { bytes: savedQueryImportArchiveLimits.archiveBytes, name: 'ZIP文件' }).catch(reason => {
          if (reason instanceof Error && 'code' in reason) throw Error('无法读取所选 ZIP 文件');
          throw reason;
        });
        const files = await readQuerySqlArchive(snapshot.bytes, input.encoding, assertCurrent);
        store.createImportedQueries(files, assertCurrent, input.group, target, true);
        return { status: 'imported', names: files.map(file => file.name) };
      }
      if (selected.filePaths.length > savedQueryImportLimits.files) throw Error(`每批最多导入 ${savedQueryImportLimits.files} 个 SQL 文件`);
      const files: { name: string; sql: string }[] = [];
      let bytes = 0;
      const assertBudget = (size: number) => { if (bytes + size > savedQueryImportLimits.bytes) throw Error('本批文件总大小超过 32 MiB'); };
      // 顺序读取避免同时分配多个文件缓冲，单文件仍由原读取器限制为 20 MiB。
      for (const path of selected.filePaths) {
        const fileName = basename(path);
        try {
          const snapshot = await readQueryFileSnapshot(path, assertCurrent, (_phase, _processed, size) => assertBudget(size));
          assertBudget(snapshot.bytes.length);
          bytes += snapshot.bytes.length;
          const { sql } = decodeQueryFile(snapshot.bytes, input.encoding);
          const name = importedQueryName(fileName);
          files.push({ name, sql });
        } catch (reason) {
          const detail = reason instanceof Error && !('code' in reason) ? reason.message : '无法读取所选 SQL 文件';
          throw Error(`${fileName}：${detail}，本批未导入`);
        }
      }
      assertCurrent();
      store.createImportedQueries(files, assertCurrent, input.group, target);
      return { status: 'imported', names: files.map(file => file.name) };
    });
  }
  // 专属片段传输只认真实IPC文档与Main快照，永不转发给SQL引擎或接受任意文件路径。
  if (command.startsWith('snippets.transfer')) {
    columnsMain.assertCapturedOwner(columns);
    const owner = { document: columns!.owner.document, assertCurrent: () => { columnsMain.assertCapturedOwner(columns); if (shuttingDown) throw Error(snippetTransferZh.stale); } };
    if (command === 'snippets.transferOpen') return snippetTransfers.open(owner);
    if (command === 'snippets.transferPreview') return snippetTransfers.preview(input.scopeId, owner);
    if (command === 'snippets.transferExport') return snippetTransfers.export(input.scopeId, owner);
    if (command === 'snippets.transferApply') return snippetTransfers.apply(input.scopeId, owner, input.previewId, input.decisions);
    if (command === 'snippets.transferCancel') return snippetTransfers.cancel(input.scopeId, owner, input.close);
    throw Error(snippetTransferZh.stale);
  }
  if (command.startsWith('dataTransferProfileFiles.') || command.startsWith('dataCompareProfileFiles.')) {
    const compare = command.startsWith('dataCompareProfileFiles.');
    const service = compare ? compareProfileFiles : transferProfileFiles;
    const fileText = compare ? compareProfileFileZh : transferProfileFileZh;
    const assertCurrent = () => {
      columnsMain.assertCapturedOwner(columns);
      if (shuttingDown) throw Error('客户端正在退出，不能导入或另存方案');
    };
    assertCurrent();
    const { document, window: ownerWindow } = columns!.owner;
    const owner = { document, assertCurrent };
    const filters = [{ name: '方案文件 JSON', extensions: ['json'] }];
    if (command.endsWith('.export')) return queryFileOperation(() => service.export(owner, input, async () => {
      const result = await dialog.showSaveDialog(ownerWindow, { title: fileText.export, defaultPath: fileText.defaultName, filters });
      return result.canceled ? undefined : result.filePath;
    }, async (path, bytes, check) => {
      const release = await exportReservations.acquire(path);
      try {
        check(); await assertSqliteExportDestination(path, store.connections());
        await writeQueryFileBytes(path, bytes, check);
      } finally { release(); }
    }));
    if (command.endsWith('.inspect')) return queryFileOperation(() => {
      const choose = async () => {
        const result = await dialog.showOpenDialog(ownerWindow, { title: fileText.import, filters, properties: ['openFile'] });
        return result.canceled ? undefined : result.filePaths[0];
      };
      return compare ? compareProfileFiles.inspect(owner, input.scope, choose) : transferProfileFiles.inspect(owner, input.kind, choose);
    });
    if (command.endsWith('.apply')) return service.apply(owner, input);
    return service.release(owner, input);
  }
  if (command.startsWith('schema.databaseDrop.') && columns?.databaseDropRequest?.pendingCleanup) await columns.databaseDropRequest.pendingCleanup;
  if (command === 'schema.databaseDrop.release') return broker.request(command, input);
  if (command.startsWith('schema.databaseDrop.')) assertDatabaseDropBeforeSend(columns!);
  if (command === 'schema.databaseDefaultEncoding.release') {
    columnsMain.assertCapturedOwner(columns);
    return releaseDatabaseEncoding(input);
  }
  // 文件能力仅绑定本次真实主窗口文档，不接收渲染进程传入的磁盘路径或连接。
  if (command === 'sqliteDraftFiles.open' || command === 'sqliteDraftFiles.save') {
    columnsMain.assertCapturedOwner(columns);
    const sources = command === 'sqliteDraftFiles.save' ? sqliteEdits.preview(columns!, input.source.snapshotId, (input.source.additionalPages ?? []).map((page: { snapshotId: string }) => page.snapshotId)) : undefined;
    const target = sources?.target ?? input.target, revision = store.connectionRevision(), profile = store.resolveConnection(target.connectionId);
    if (profile.dialect !== 'sqlite' || profile.sqlite.readOnly) throw Error('SQLite草稿仅支持当前可写文件连接');
    const owner = { assertCurrent: () => { columnsMain.assertCapturedOwner(columns); connectionConfig.assertAvailable(target.connectionId); sources?.check(); if (shuttingDown || revision !== store.connectionRevision()) throw Error('SQLite草稿原窗口或连接配置已变化'); } };
    return queryFileOperation(async () => {
      owner.assertCurrent();
      if (command === 'sqliteDraftFiles.open') { const result = await sqliteDraftFiles.open(owner); if (result) assertSqliteTableDraftBinding(result.document, target, profile); owner.assertCurrent(); return result; }
      const document = await broker.request('sqlite.tableDraft.capture', { source: input.source, endpointKey: tableDraftEndpointKey(profile), ...(input.activeSnapshotId ? { activeSnapshotId: input.activeSnapshotId } : {}) }); owner.assertCurrent();
      const result = await sqliteDraftFiles.save(bindSqliteTableDraft(document, profile), owner); if (result) columns!.snapshotSaved = true; return result;
    });
  }
  if (command === 'tableDraftFiles.open' || command === 'tableDraftFiles.save') {
    columnsMain.assertCapturedOwner(columns);
    const target = command === 'tableDraftFiles.open' ? input.target : input.payload.target;
    const revision = store.connectionRevision();
    const owner = { assertCurrent: () => { columnsMain.assertCapturedOwner(columns); connectionConfig.assertAvailable(target.connectionId); if (revision !== store.connectionRevision()) throw Error('连接配置已变化，草稿文件操作结果未发布'); } };
    const profile = store.resolveConnection(target.connectionId);
    return queryFileOperation(async () => {
      owner.assertCurrent();
      if (command === 'tableDraftFiles.open') {
        const result = await tableDraftFiles.open(owner);
        if (result) assertTableDraftBinding(result.document, target, profile);
        owner.assertCurrent(); return result;
      }
      const result = await tableDraftFiles.save(bindTableDraft(input.payload, profile), owner);
      if (result) columns!.snapshotSaved = true;
      return result;
    });
  }
  // 结果快照只读写用户明确选择的本地文件，不取得连接、会话或SQL执行能力。
  if (command === 'resultSnapshotFiles.open' || command === 'resultSnapshotFiles.save') {
    columnsMain.assertCapturedOwner(columns);
    const owner = { assertCurrent: () => columnsMain.assertCapturedOwner(columns) };
    return queryFileOperation(async () => {
      if (command === 'resultSnapshotFiles.open') return queryResultSnapshotFiles.open(owner);
      const result = await queryResultSnapshotFiles.save(input.snapshot, owner);
      if (result) columns!.snapshotSaved = true;
      return result;
    });
  }
  if (command === 'explainFiles.open' || command === 'explainFiles.save') {
    columnsMain.assertCapturedOwner(columns);
    const owner = { assertCurrent: () => columnsMain.assertCapturedOwner(columns) };
    return queryFileOperation(async () => {
      if (command === 'explainFiles.open') return explainSnapshotFiles.open(owner);
      const result = await explainSnapshotFiles.save(input.snapshot, owner);
      if (result) columns!.snapshotSaved = true;
      return result;
    });
  }
  if(command==='query.confirmInsertExport'){
    // 最终确认先同步消费真实owner的发布令牌，随后仅向原引擎任务投递文件发布信号。
    queryInsertExports.grant(input,columns);return broker.request(command,input);
  }
  // 结果SQL预览与释放仅处理已返回快照，不经连接、任务或数据库broker。
  if (command === 'files.previewResultSql' || command === 'files.releaseResultSql') {
    columnsMain.assertCapturedOwner(columns);
    if (command === 'files.releaseResultSql') return resultSqlPreviews.release(input.previewId, columns!.owner.document);
    if (shuttingDown) throw Error(resultSqlZh.shuttingDown);
    return resultSqlPreviews.issue(input, columns!.owner.document);
  }
  // 只编译调用方已持有的有界快照，不签发文件能力或读取剪贴板。
  if (command === 'result.renderInsertSql') {
    columnsMain.assertCapturedOwner(columns);
    if (shuttingDown) throw Error(resultSqlZh.shuttingDown);
    return renderClipboardResultSql(input);
  }
  // 来源释放只撤销内存能力，配置保存和退出收尾时也必须可用，不建立任务或历史。
  if (command === 'table.copySourceRelease' || command === 'files.releaseExportColumns') return broker.request(command, input);
  // 确认与释放不新建连接或任务，不受配置保存锁阻塞；归属由引擎在取消前校验。
  if(command==='search.dataNext'||command==='search.dataRelease'||command==='search.recordsRelease')return broker.request(command,input);
  if (command === 'externalSqlEditor.status' || command === 'externalSqlEditor.choose' || command === 'externalSqlEditor.clear') {
    const assertCurrent = () => {
      columnsMain.assertCapturedOwner(columns);
      if (shuttingDown) throw Error('客户端正在退出，不能修改外部编辑器设置');
    };
    assertCurrent();
    if (command === 'externalSqlEditor.status') return externalSqlEditor.status();
    if (command === 'externalSqlEditor.clear') return externalSqlEditor.clear(assertCurrent);
    return queryFileOperation(() => externalSqlEditor.choose(assertCurrent));
  }
  // 文件来源独立使用Main授权，不经过数据库broker或连接配置保存。
  if (command.startsWith('queryFileSources.')) {
    const releasing = command === 'queryFileSources.release' || command === 'queryFileSources.cancel' || command === 'queryFileSources.discardReload';
    columnsMain.assertCapturedOwner(columns);
    const scope = { document: columns!.owner.document, assertCurrent: () => {
      columnsMain.assertCapturedOwner(columns);
      if (!releasing && (shuttingDown || !rendererHasSettings || !rendererSettingsCurrent)) throw Error('查询文档配置尚未同步或客户端正在退出');
    } };
    scope.assertCurrent();
    if (command === 'queryFileSources.open' || command === 'queryFileSources.save' || command === 'queryFileSources.saveAs' || command === 'queryFileSources.checkExternal' || command === 'queryFileSources.reload') registerQueryFileSourceTask(input.taskId, command);
    return queryFileOperation(async () => {
      switch (command) {
        case 'queryFileSources.handoff': return queryFileSources.handoff(input, scope);
        case 'queryFileSources.checkExternal': return queryFileSources.checkExternal(input, scope);
        case 'queryFileSources.reload': return queryFileSources.reload(input, scope);
        case 'queryFileSources.discardReload': return queryFileSources.discardReload(input, scope);
        case 'queryFileSources.cancel': return queryFileSources.cancel(input, scope);
        case 'queryFileSources.open': return queryFileSources.open(input, scope);
        case 'queryFileSources.recent': return queryFileSources.recent(input, scope);
        case 'queryFileSources.forgetRecent': return queryFileSources.forgetRecent(input, scope);
        case 'queryFileSources.save': return queryFileSources.save(input, scope);
        case 'queryFileSources.saveAs': return queryFileSources.saveAs(input, scope);
        case 'queryFileSources.status': return queryFileSources.status(input, scope);
        case 'queryFileSources.release': return queryFileSources.release(input, scope);
        default: throw Error('文件来源命令未声明');
      }
    }, releasing);
  }
  // 编辑能力释放不受保存锁和退出锁影响；只撤销准确来源，不取消已经发送的写入。
  if (command === 'sqlite.tableEdit.release') return sqliteEdits.release(columns!, input);
  const sqlitePreview = command === 'sqlite.tableEdit.preview' ? sqliteEdits.preview(columns!, input.snapshotId, input.additionalPages?.map((page: { snapshotId: string }) => page.snapshotId)) : undefined;
  const sqliteApplySource = command === 'sqlite.tableEdit.apply' ? sqliteEdits.lookup(columns!, input.previewId) : undefined;
  let sqlitePage: ReturnType<SqliteTableEditOwners['page']> | undefined;
  let sqliteClaim: ReturnType<SqliteTableEditOwners['claim']> | undefined;
  let sqliteWriteOperation: ReturnType<SqliteWriteRecords['begin']> | undefined;
  let sqliteEditLease: SqliteEditLease | undefined;
  /** 未接入编辑用途的旧RAM端口不登记能力；实际Main总持有真实协调器。 */
  const observeSqliteEdits = () => { if (typeof sqliteEdits !== 'undefined') sqliteEdits.observe(); };
  // 既有任务中心仍发送query.cancel；本地文件任务只在当前Main中精确撤销。
  if (command === 'query.cancel' && tasks.get(input.taskId)?.kind.startsWith('queryFileSources.')) {
    columnsMain.assertCapturedOwner(columns);
    const scope = { document: columns!.owner.document, assertCurrent: () => columnsMain.assertCapturedOwner(columns) };
    return queryFileOperation(() => queryFileSources.cancelTask(input.taskId, scope), true);
  }
  const structurePurpose = command.startsWith('schema.databaseDrop.') ? 'databaseDrop' as const : command.startsWith('schema.databaseDefaultEncoding.') ? 'databaseDefaultEncoding' as const : command.startsWith('schema.tableCreate.') ? 'tableCreate' as const : command.startsWith('schema.tableCopyData.') ? 'tableCopyData' as const : command.startsWith('schema.tableCopyStructure.') ? 'tableCopyStructure' as const : command.startsWith('schema.databaseCreate.') ? 'databaseCreate' as const : command.startsWith('schema.tableRename.') ? 'tableRename' as const : command.startsWith('schema.tableAutoIncrement.') ? 'tableAutoIncrement' as const : command.startsWith('schema.tableDefaultEncoding.') ? 'tableDefaultEncoding' as const : command.startsWith('schema.tableDrop.') ? 'tableDrop' as const : command.startsWith('schema.tableTruncate.') ? 'tableTruncate' as const : command.startsWith('schema.tableChecks.') ? 'tableChecks' as const : command.startsWith('schema.tableComment.') ? 'tableComment' as const : command.startsWith('schema.columns.') ? 'columns' as const : command.startsWith('schema.indexes.') ? 'indexes' as const : command.startsWith('schema.foreignKeys.') ? 'foreignKeys' as const : undefined;
  const structureCommand = structurePurpose !== undefined, structurePrefix = structurePurpose ? `schema.${structurePurpose}.` : '';
  for (const [token, value] of structureTokens) if (value.expires <= Date.now()) structureTokens.delete(token);
  const structureToken = command === 'schema.databaseDrop.apply' ? columns?.databaseDropRequest?.claimed?.main : command === structurePrefix + 'preview' ? structureTokens.get(input.snapshotId) : command === structurePrefix + 'apply' ? structureTokens.get(input.previewToken) : undefined;
  if ((command === structurePrefix + 'preview' && (structureToken?.kind !== 'snapshot' || structureToken.purpose !== structurePurpose)) || (command === structurePrefix + 'apply' && (structureToken?.kind !== 'preview' || structureToken.purpose !== structurePurpose))) throw new Error('结构快照或预览已失效或用途不符，请重新读取；未发送 DDL');
  if (command === structurePrefix + 'release') for (const id of [input.snapshotId, input.previewToken]) {
    const value = id ? structureTokens.get(id) : undefined;
    if (value && value.purpose !== structurePurpose) throw new Error('结构令牌用途不符，未释放其他编辑器的预览');
  }
  const columnRequest = structurePurpose === 'columns' ? columnsMain.begin(command, input, columns) : undefined;
  const checkRequest = structurePurpose === 'tableChecks' ? tableChecksMain.begin(command, input, columns) : undefined;
  if (checkRequest && columns) columns.tableChecksRequest = checkRequest;
  if (command === 'schema.tableChecks.release') return tableChecksMain.release(checkRequest!, input);
  // 纯能力释放先同步撤销父及关联预览，退出/保存锁不得阻止精确回收。
  if (command === 'schema.columns.release') return columnsMain.release(columnRequest!, input);
  const sqliteMysqlPreview = command === 'mysql.dataTransfer.sqlitePreview', sqliteMysqlApply = command === 'mysql.dataTransfer.sqliteApply';
  const crossSyncPreview = command === 'mysql.dataTransfer.crossPreview' && input.selection !== undefined;
  const sqliteMysqlTransfer = sqliteMysqlPreview || sqliteMysqlApply;
  const crossStructureBatchApply = command === 'mysql.dataTransfer.crossApplyStructureBatch';
  const crossStructureApply = command === 'mysql.dataTransfer.crossApplyStructure' || crossStructureBatchApply;
  const crossTransferCompare = command === 'mysql.dataTransfer.crossCompare' || command === 'mysql.dataTransfer.crossCompareStructure';
  const crossTransferDetail = command === 'mysql.dataTransfer.crossComparePage' || command === 'mysql.dataTransfer.crossCompareRecord' ||
    command === 'mysql.dataTransfer.crossCompareFillSelection' || command === 'mysql.dataTransfer.crossCompareBatchSelection' ||
    command === 'mysql.dataTransfer.crossCompareSelectionPage';
  const dataTransfer = sqliteMysqlTransfer || command === 'mysql.dataTransfer.preview' || command === 'mysql.dataTransfer.apply' ||
    command === 'mysql.dataTransfer.crossPreview' || command === 'mysql.dataTransfer.crossApply' || crossTransferCompare || crossStructureApply;
  const transferApply = sqliteMysqlApply || command === 'mysql.dataTransfer.apply' || command === 'mysql.dataTransfer.crossApply';
  const structureSyncApply = command === 'schema.compareApply' || command === 'schema.compareBatchApply';
  if (dataTransfer) {
    if (shuttingDown) throw Error('客户端正在退出，不能开始数据传输');
    connectionConfig.assertAvailable(input.source.connectionId); connectionConfig.assertAvailable(input.target.connectionId);
  }
  const requestConnectionId = sqlitePreview?.target.connectionId ?? sqliteApplySource?.target.connectionId ?? structureToken?.connectionId ?? input.connectionId ??
    (command === 'schema.compareBatchApply' || command === 'schema.compareBatchPlan' ? input.target.connectionId : undefined) ??
    sessions.get(input.sessionId)?.connectionId ?? (command.startsWith('connections.') ? input.id : undefined);
  // 切库只绑定Main已登记的原会话，不能借缺失会话或客户端连接字段走新连接。
  const databaseSwitchSession = command === 'query.databaseSwitch' ? sessions.get(input.sessionId) : undefined;
  if (command === 'query.databaseSwitch') {
    if (shuttingDown) throw Error(queryDatabaseSwitchMessages.shuttingDown);
    if (!databaseSwitchSession) throw Error(queryDatabaseSwitchMessages.sessionMissing);
  }
  // 入向关联只接收本次连接修订的结果；迟到响应不能成为新配置下的目录或数据。
  const incomingReferenceRead = command === 'table.incomingReferences' || command === 'table.childReferencePage';
  const incomingReferenceRevision = incomingReferenceRead ? store.connectionRevision() : undefined;
  if (incomingReferenceRead && shuttingDown) throw Error('客户端正在退出，不能读取子记录');
  const mysqlFocusedEdit = (command === 'table.preview' || command === 'table.apply') ? input.queryRecord : undefined;
  const mysqlQuerySourceRead = command === 'mysql.queryRelation' || command === 'mysql.resultOriginOpen' || command === 'mysql.queryRecordEdit' || command === 'mysql.queryBatchEdit' || command === 'mysql.queryReplaceColumns' || command === 'mysql.queryRowSql' ||
    command === 'table.preview' && !!mysqlFocusedEdit;
  const mysqlQuerySource = mysqlQuerySourceRead || !!mysqlFocusedEdit;
  const mysqlQuerySourceSessionId = mysqlFocusedEdit?.sessionId ?? input.sessionId;
  const mysqlQuerySourceSession = mysqlQuerySource ? sessions.get(mysqlQuerySourceSessionId) : undefined;
  const mysqlQuerySourceRevision = mysqlQuerySource ? store.connectionRevision() : undefined;
  const assertMysqlQuerySource = () => {
    columnsMain.assertCapturedOwner(columns);
    connectionConfig.assertAvailable(input.connectionId);
    if (shuttingDown || store.connectionRevision() !== mysqlQuerySourceRevision || !mysqlQuerySourceSession?.mysqlOwner ||
        sessions.get(mysqlQuerySourceSessionId) !== mysqlQuerySourceSession || mysqlQuerySourceSession.connectionId !== input.connectionId ||
        !columnsMain.sharesDocumentOwner(mysqlQuerySourceSession.mysqlOwner, columns!)) throw Error('MySQL／MariaDB 原查询窗口或连接已变化');
  };
  if (mysqlQuerySource) assertMysqlQuerySource();
  // 统计只发布原连接修订的完整结果，退出或改目标后不显示迟到聚合。
  const tableStatisticsRead = command === 'table.statistics';
  const tableStatisticsRevision = tableStatisticsRead ? store.connectionRevision() : undefined;
  if (tableStatisticsRead && shuttingDown) throw Error('客户端正在退出，不能统计表数据');
  // 例程目录读取使用独立任务；配置改变后的迟到签名不能创建新调用草稿。
  const routineInvocationRead = command === 'metadata.routineInvocation';
  const routineInvocationRevision = routineInvocationRead ? store.connectionRevision() : undefined;
  if (routineInvocationRead && shuttingDown) throw Error(routineInvocationMessages.shuttingDown);
  const tableValueOptionsRead = command === 'table.valueOptions';
  const sqliteFileExport = command === 'sqlite.tableExport' || command === 'sqlite.queryExport' || command === 'sqlite.workbookExport';
  const networkWorkbookExport = command === 'postgres.workbookExport' || command === 'mysql.workbookExport';
  const tableFilteredExport = command === 'table.exportFiltered' || sqliteFileExport || networkWorkbookExport;
  const tableFilteredExportRevision = tableFilteredExport ? store.connectionRevision() : undefined;
  let tableFilteredExportSubmitted = false;
  let sqliteDestinationRecovery: Promise<void> | undefined;
  let tableFilteredExportConnectionOwner = tableFilteredExport ? tableValueOptionsConnectionOwners.get(requestConnectionId) : undefined;
  if (tableFilteredExport && !tableFilteredExportConnectionOwner) { tableFilteredExportConnectionOwner = {}; tableValueOptionsConnectionOwners.set(requestConnectionId, tableFilteredExportConnectionOwner); }
  /** 只在文件任务投递前抛来源错；投递后失效交给owner取消并等待，不能伪装成无文件。 */
  const assertTableFilteredExportCurrent = () => {
    columnsMain.assertCapturedOwner(columns);
    // 已投递任务不因后来一次最终被拒绝的保存锁而被取消；只有真实修订或关闭才撤销。
    if (!tableFilteredExportSubmitted) connectionConfig.assertAvailable(requestConnectionId);
    if (shuttingDown || store.connectionRevision() !== tableFilteredExportRevision || tableValueOptionsClosing.has(requestConnectionId) || tableValueOptionsConnectionOwners.get(requestConnectionId) !== tableFilteredExportConnectionOwner) throw Error(tableFilteredExportText.stale);
  };
  if (tableFilteredExport) assertTableFilteredExportCurrent();
  const tableValueOptionsRevision = tableValueOptionsRead ? store.connectionRevision() : undefined;
  let tableValueOptionsAdmitted = false;
  let tableValueOptionsConnectionOwner = tableValueOptionsRead ? tableValueOptionsConnectionOwners.get(requestConnectionId) : undefined;
  if (tableValueOptionsRead && !tableValueOptionsConnectionOwner) { tableValueOptionsConnectionOwner = {}; tableValueOptionsConnectionOwners.set(requestConnectionId, tableValueOptionsConnectionOwner); }
  // 原主文档、配置锁及连接修订绑定本次读取；请求不能在等待后偷换发布来源。
  const assertTableValueOptionsPublication = () => {
    columnsMain.assertCapturedOwner(columns);
    connectionConfig.assertAvailable(requestConnectionId);
    if (shuttingDown || tableValueOptionsRevision !== store.connectionRevision() || tableValueOptionsClosing.has(requestConnectionId) || tableValueOptionsConnectionOwners.get(requestConnectionId) !== tableValueOptionsConnectionOwner || tableValueOptionsAdmitted && ['failed', 'cancelled'].includes(tasks.get(input.taskId)?.status ?? '')) throw Error('连接配置或客户端状态已变化，请重新读取服务器不同值');
  };
  if (tableValueOptionsRead) assertTableValueOptionsPublication();
  if (structureCommand && shuttingDown) throw new Error('客户端正在退出，不能开始结构操作');
  connectionConfig.assertAvailable(requestConnectionId);
  // 删除整库的原目标已由私有能力核验；投递前一次性撤销同源快照和全部兄弟预览。
  if (command === 'schema.databaseDrop.apply') {
    const claimed = columns?.databaseDropRequest?.claimed;
    if (!claimed || claimed.main !== structureToken) throw Error(databaseDropStale);
    for (const [id, value] of structureTokens) if (value.purpose === 'databaseDrop' && (id === claimed.snapshotId || value.snapshotId === claimed.snapshotId)) structureTokens.delete(id);
  }
  // 新建表在第一次等待前消费主进程能力；目的和修订仍由引擎独立核验。
  if (command === 'schema.databaseDefaultEncoding.apply' || command === 'schema.tableCreate.apply' || command === 'schema.tableCopyData.apply') structureTokens.delete(input.previewToken);
  if (command.startsWith('schema.compare') && shuttingDown) throw new Error('客户端正在退出，不能开始结构比较');
  if (command.startsWith('serverMonitor.') && shuttingDown) throw new Error('客户端正在退出，不能开始服务器监控操作');
  let publishMonitor: ReturnType<ServerMonitorSignals['begin']> | undefined;
  let assertRolesPublication: (() => void) | undefined;
  let sqliteImportGrant: SqlitePostgresImportGrant | undefined;
  if (command === 'schema.compare') { connectionConfig.assertAvailable(input.source.connectionId); connectionConfig.assertAvailable(input.target.connectionId); }
  if (command === 'schema.compareApply') connectionConfig.assertAvailable(input.target.connectionId);
  switch (command) {
    case 'schema.compareExportSql': return exportMysqlStructureSql(input, columns);
    case 'mysql.dataTransfer.crossExportStructureSql': return exportCrossEngineStructureSql(input, columns);
    case 'joinDesigns.list':
    case 'joinDesigns.read':
    case 'joinDesigns.save':
    case 'joinDesigns.delete':
      columnsMain.assertCapturedOwner(columns);
      if (shuttingDown) throw Error('客户端正在退出，不能操作 JOIN 设计。');
      connectionConfig.assertAvailable(input.connectionId);
      if (command === 'joinDesigns.list') return store.listManualJoinDesigns(input);
      if (command === 'joinDesigns.read') return store.readManualJoinDesign(input);
      if (command === 'joinDesigns.save') return store.saveManualJoinDesign(input);
      return store.deleteManualJoinDesign(input);
    case 'singleQueryDesigns.list':
    case 'singleQueryDesigns.read':
    case 'singleQueryDesigns.save':
    case 'singleQueryDesigns.delete':
      columnsMain.assertCapturedOwner(columns);
      if (shuttingDown) throw Error('客户端正在退出，不能操作查询设计。');
      connectionConfig.assertAvailable(input.connectionId);
      if (command === 'singleQueryDesigns.list') return store.listSingleQueryDesigns(input);
      if (command === 'singleQueryDesigns.read') return store.readSingleQueryDesign(input);
      if (command === 'singleQueryDesigns.save') return store.saveSingleQueryDesign(input);
      return store.deleteSingleQueryDesign(input);
    case 'result.presets.list':
    case 'result.presets.save':
    case 'result.presets.rename':
    case 'result.presets.delete': {
      if(shuttingDown)throw Error('客户端正在退出，不能操作结果整理方案');
      columnsMain.assertCapturedOwner(columns);
      if(command!=='result.presets.list')resultPresetSources.assert(columns,input);
      const snapshot=command==='result.presets.list'?store.queryResultPresets(input):command==='result.presets.save'?store.saveQueryResultPreset(input):command==='result.presets.rename'?store.renameQueryResultPreset(input):store.deleteQueryResultPreset(input);
      const result=resultPresetSources.issue(columns,input,snapshot);
      // 返回IPC之前最后核对真实主文档、当前连接及准确文档修订；不把迟到列表当可应用事实。
      columns!.resultPresetPublication=()=>{
        resultPresetSources.assert(columns,{...input,bindingToken:result.bindingToken,source:result.source});connectionConfig.assertAvailable(input.connectionId);
        const current=store.queryResultPresets({connectionId:input.connectionId});
        if(current.revision!==result.revision||current.source.connectionRevision!==result.source.connectionRevision||current.source.connectionDigest!==result.source.connectionDigest)throw Error('方案或连接配置已变化，请刷新后重试');
      };
      return result;
    }
    case 'result.presets.read': {
      if(shuttingDown)throw Error('客户端正在退出，不能读取结果整理方案');
      resultPresetSources.assert(columns,input);const result=store.selectedQueryResultPreset(input);
      columns!.resultPresetPublication=()=>{resultPresetSources.assert(columns,input);connectionConfig.assertAvailable(input.connectionId);store.selectedQueryResultPreset(input);};
      return result;
    }
    case 'record.templates.list':
    case 'record.templates.save':
    case 'record.templates.rename':
    case 'record.templates.delete':
    case 'record.templates.read': {
      const result = recordTemplates.execute(command.slice('record.templates.'.length) as RecordTemplateCommand, input, columns);
      columns!.recordTemplatePublication = result.publish; return result.value;
    }
    case 'sqlite.tablePresets.list':
    case 'sqlite.tablePresets.save':
    case 'sqlite.tablePresets.delete':
    case 'sqlite.tablePresets.read': {
      const result = sqliteTablePresets.execute(command.slice('sqlite.tablePresets.'.length) as SqlitePresetCommand, input, columns);
      columns!.sqlitePresetPublication = result.publish; return result.value;
    }
    case 'sqlite.tableLayout.get':
    case 'sqlite.tableLayout.save':
    case 'sqlite.tableLayout.reset': {
      const result = sqliteTableLayouts.execute(command.slice('sqlite.tableLayout.'.length) as 'get' | 'save' | 'reset', input, columns);
      columns!.sqlitePresetPublication = result.publish; return result.value;
    }
    case 'table.presets.list':
      if(shuttingDown)throw Error('客户端正在退出，不能读取方案');
      return tablePresetSources.issue(columns,input,store.tablePresets(input));
    case 'postgres.table.layout.get':
    case 'postgres.table.layout.save':
    case 'postgres.table.layout.reset': {
      const kind = command === 'postgres.table.layout.get' ? 'get' : command === 'postgres.table.layout.save' ? 'save' : 'reset';
      const result = postgresTableLayouts.execute(kind, input, columns);
      columns!.postgresLayoutPublication = result.publish;
      return result.value;
    }
    case 'postgres.table.presets.list':
    case 'postgres.table.presets.save':
    case 'postgres.table.presets.delete':
    case 'postgres.table.presets.open':
    case 'postgres.table.presets.read': {
      const revision = store.connectionRevision();
      const check = () => {
        columnsMain.assertCapturedOwner(columns);
        connectionConfig.assertAvailable(input.connectionId);
        if (shuttingDown || revision !== store.connectionRevision()) throw Error('PostgreSQL 方案的窗口或连接已变化');
      };
      check();
      if (command !== 'postgres.table.presets.list') tablePresetSources.assert(columns, input, true);
      // 方案只读写本机配置，真实字段与行在随后正常表页读取中复核。
      columns!.postgresPresetPublication = () => {
        check();
        if (command === 'postgres.table.presets.read') store.selectedTablePreset(input, true);
      };
      if (command === 'postgres.table.presets.open') {
        const { tabId, limit, includeReadStatements, ...selected } = input;
        const configuration = store.selectedTablePreset(selected, true);
        const { connectionId, database, table } = selected, target = { connectionId, database, table, tabId };
        // 按同一次主进程调用中的连接修订领首屏，条件在引擎按当前目录复核。
        const page = await dispatch('postgres.table.page', { ...target, limit, offset: 0, ...postgresTablePresetOptions(configuration),
          checkFilterColumns: true, ...(includeReadStatements ? { includeReadStatements } : {}) }, columns) as PostgresTablePresetOpening['page'];
        const owner = postgresTableOwners.get(columns!.owner.document), pageToken = page.exportToken ?? page.pageToken;
        columns!.postgresPresetPublication = () => {
          try { check(); }
          catch (reason) {
            if (owner && pageToken) void broker.request('postgres.table.release', { ...target, owner, connectionRevision: revision, pageToken }).catch(() => {});
            throw reason;
          }
        };
        return { page, configuration } satisfies PostgresTablePresetOpening;
      }
      if (command === 'postgres.table.presets.read') return store.selectedTablePreset(input, true);
      const snapshot = command === 'postgres.table.presets.save' ? store.saveTablePreset(input, true) :
        command === 'postgres.table.presets.delete' ? store.deleteTablePreset(input, true) : store.tablePresets(input, true);
      return tablePresetSources.issue(columns, input, snapshot, true);
    }
    case 'table.presets.save':
      if(shuttingDown)throw Error('客户端正在退出，不能保存方案');
      tablePresetSources.assert(columns,input);
      return tablePresetSources.issue(columns,input,store.saveTablePreset(input));
    case 'table.presets.delete':
      if(shuttingDown)throw Error('客户端正在退出，不能删除方案');
      tablePresetSources.assert(columns,input);
      return tablePresetSources.issue(columns,input,store.deleteTablePreset(input));
    case 'table.presets.apply': {
      const revision=store.connectionRevision();
      tablePresetSources.assert(columns,input);
      if(tasks.has(input.taskId)||completionTasks.has(input.taskId)||savedQueryPages?.owns(input.taskId)||historyPages?.owns(input.taskId)||(typeof historyDelete!=='undefined'&&historyDelete?.owns(input.taskId))||completionTasks.size>=8)throw Error('方案读取任务编号已使用或读取繁忙');
      const state={cancelled:false,sent:false,stop:undefined as Promise<unknown>|undefined};tablePresetReads.set(input.taskId,state);completionTasks.add(input.taskId);
      const check=()=>{tablePresetSources.assert(columns,input);connectionConfig.assertAvailable(input.connectionId);if(state.cancelled||shuttingDown||store.connectionRevision()!==revision)throw Error('方案读取已取消或连接配置已变化');};
      let result:unknown,failure:unknown,failed=false;
      try {result=await applyTablePreset(input,{
        selected:value=>store.selectedTablePreset(value),
        assertCurrent:check,
        metadata:target=>{check();const profile=store.resolveConnection(target.connectionId);state.sent=true;return broker.request('metadata.table',{...target,profile});},
      });}catch(reason){failed=true;failure=reason;}
      // 不让finally中的await预定成功结果；原读取及严格取消结算结束后才判断是否允许发布。
      try{if(state.stop)await state.stop;}
      catch(reason){failure=failed?new AggregateError([failure,reason],'原方案读取失败且取消结算失败',{cause:failure}):reason;failed=true;}
      const release=()=>{tablePresetReads.delete(input.taskId);completionTasks.delete(input.taskId);};
      if(failed){release();throw failure;}
      const assertPublication=()=>{check();const {taskId:_taskId,...selected}=input;store.selectedTablePreset(selected);};
      try{
        assertPublication();
        if(!columns)throw Error('缺少真实方案发布来源');
        let settledStop=state.stop;
        columns.presetPublication={pendingStop:()=>state.stop===settledStop?undefined:state.stop,settledStop:stop=>{settledStop=stop;},assertCurrent:assertPublication,release};
        return result;
      }catch(reason){release();throw reason;}
    }
    // 监控使用主进程解密的目标配置，避免为了打开只读窗口另建一次不受任务管理的测试连接。
    case 'postgres.roles.read': {
      columnsMain.assertCapturedOwner(columns);
      const profile = store.resolveConnection(input.connectionId), revision = store.connectionRevision();
      if (shuttingDown || profile.dialect !== 'postgresql' || tableValueOptionsClosing.has(profile.id))
        throw Error('角色目录需要可用的 PostgreSQL 连接');
      assertRolesPublication = () => {
        columnsMain.assertCapturedOwner(columns);
        connectionConfig.assertAvailable(profile.id);
        if (shuttingDown || store.connectionRevision() !== revision || tableValueOptionsClosing.has(profile.id))
          throw Error('角色目录的原连接已变化，请重新读取');
      };
      input = { ...input, profile };
      break;
    }
    case 'serverMonitor.read': {
      columnsMain.assertCapturedOwner(columns);
      if (tableValueOptionsClosing.has(input.connectionId)) throw Error('监控连接正在关闭');
      const profile = store.resolveConnection(input.connectionId);
      if (profile.dialect === 'sqlite') throw Error('服务器监控需要 MySQL、MariaDB 或 PostgreSQL 连接');
      const revision = store.connectionRevision(), publish = monitorSignals.begin(columns!.owner.document, profile.id, revision);
      publishMonitor = snapshot => {
        columnsMain.assertCapturedOwner(columns);
        if (shuttingDown || store.connectionRevision() !== revision || tableValueOptionsClosing.has(profile.id))
          throw Error('监控连接配置已变化，请重新刷新');
        return publish(snapshot);
      };
      input = { ...input, profile };
      break;
    }
    case 'serverMonitor.signal': {
      columnsMain.assertCapturedOwner(columns);
      if (tableValueOptionsClosing.has(input.connectionId)) throw Error('监控连接正在关闭');
      const profile = store.resolveConnection(input.connectionId);
      if (profile.dialect === 'sqlite') throw Error('会话操作需要已保存的服务器连接');
      const signalTarget = monitorSignals.claim(columns!.owner.document, store.connectionRevision(), input);
      if ((profile.dialect === 'postgresql') !== (signalTarget.dialect === 'postgresql'))
        throw Error('会话操作的服务器类型已变化，请重新刷新');
      input = { ...input, profile, signalTarget };
      break;
    }
    // 无 await、无引擎调用：全部校验和生成通过后才一次写入系统剪贴板。
    case 'table.copyInsertSql': return copyInsertSql(input, sql => clipboard.writeText(sql));
    case 'workbench.get': return store.workbench();
    case 'queryExportProfiles.list': return store.fullQueryExportProfiles(input);
    case 'queryExportProfiles.mutate': return store.mutateFullQueryExportProfiles(input);
    case 'dataCompareProfiles.list': return store.listDataCompareProfiles(input);
    case 'dataCompareProfiles.read': return store.readDataCompareProfile(input);
    case 'dataCompareProfiles.mutate': return store.mutateDataCompareProfiles(input);
    case 'mysqlDataTransferProfiles.list': return store.listMysqlDataTransferProfiles();
    case 'mysqlDataTransferProfiles.read': return store.readMysqlDataTransferProfile(input);
    case 'mysqlDataTransferProfiles.mutate': return store.mutateMysqlDataTransferProfiles(input);
    case 'postgresDataTransferProfiles.list': return store.listPostgresDataTransferProfiles();
    case 'postgresDataTransferProfiles.read': return store.readPostgresDataTransferProfile(input);
    case 'postgresDataTransferProfiles.mutate': return store.mutatePostgresDataTransferProfiles(input);
    case 'postgresBatchDataTransferProfiles.list': return store.listPostgresBatchDataTransferProfiles();
    case 'postgresBatchDataTransferProfiles.read': return store.readPostgresBatchDataTransferProfile(input);
    case 'postgresBatchDataTransferProfiles.mutate': return store.mutatePostgresBatchDataTransferProfiles(input);
    case 'crossEngineTransferProfiles.list': return store.listCrossEngineTransferProfiles();
    case 'crossEngineTransferProfiles.read': return store.readCrossEngineTransferProfile(input);
    case 'crossEngineTransferProfiles.mutate': return store.mutateCrossEngineTransferProfiles(input);
    case 'sqliteDataTransferProfiles.list': return store.listSqliteDataTransferProfiles();
    case 'sqliteDataTransferProfiles.read': return store.readSqliteDataTransferProfile(input);
    case 'sqliteDataTransferProfiles.mutate': return store.mutateSqliteDataTransferProfiles(input);
    case 'sqliteNetworkImportProfiles.list': return store.listSqliteNetworkImportProfiles();
    case 'sqliteNetworkImportProfiles.read': return store.readSqliteNetworkImportProfile(input);
    case 'sqliteNetworkImportProfiles.mutate': return store.mutateSqliteNetworkImportProfiles(input);
    case 'sqliteOutboundTransferProfiles.list': return store.listSqliteOutboundTransferProfiles();
    case 'sqliteOutboundTransferProfiles.read': return store.readSqliteOutboundTransferProfile(input);
    case 'sqliteOutboundTransferProfiles.mutate': return store.mutateSqliteOutboundTransferProfiles(input);
    case 'workbench.protocolReady': return externalObjectUris.ready(columns!);
    case 'workbench.protocolTake': return shuttingDown ? null : externalObjectUris.take(columns!);
    case 'workbench.protocolResolve': return externalObjectUris.resolve(columns!, input.id);
    case 'workbench.protocolCommit':
      if (shuttingDown) throw Error(externalObjectUrisZh.closed);
      return externalObjectUris.commit(columns!, input.id);
    case 'workbench.protocolFinish': return externalObjectUris.finish(columns!, input.id);
    // 主进程只写入由严格对象身份生成的链接，不开放任意剪贴板读写权限。
    case 'workbench.copyUri': return clipboard.writeText(objectUri(input));
    case 'workbench.save':
      if (shuttingDown) throw new Error('客户端正在退出，不能修改收藏配置');
      return store.saveWorkbench(input);
    case 'workbench.resolve': {
      if (shuttingDown) throw new Error('客户端正在退出，不能打开收藏');
      const revision = store.connectionRevision();
      return resolveWorkbenchTarget(input, {
        connectionExists: id => store.queryConnectionExists(id),
        connect: async id => { await broker.request('connections.open', { id, profile: store.resolveConnection(id) }); },
        databases: id => broker.request('metadata.databases', { connectionId: id }),
        objects: (id, database) => broker.request('metadata.objects', { connectionId: id, database }),
        assertCurrent: () => {
          connectionConfig.assertAvailable(input.connectionId);
          if (shuttingDown || store.connectionRevision() !== revision) throw new Error('连接配置已变化，请重新打开对象');
        }
      });
    }
    case 'schema.compare': input = { ...input, sourceProfile: store.resolveConnection(input.source.connectionId), targetProfile: store.resolveConnection(input.target.connectionId) }; break;
    case 'table.incomingReferences':case 'table.childReferencePage':case 'mysql.queryRelation':case 'mysql.resultOriginOpen':case 'mysql.queryRecordEdit':case 'mysql.queryBatchEdit':case 'mysql.queryReplaceColumns':case 'mysql.queryRowSql':
      input = { ...input, profile: store.resolveConnection(input.connectionId) }; break;
    case 'table.statistics':
      input = { ...input, profile: store.resolveConnection(input.connectionId) }; break;
    case 'table.valueOptions':
      input = { ...input, profile: store.resolveConnection(input.connectionId) }; break;
    case 'search.structure':case 'search.structureContinue':case 'search.dataStart':case 'search.recordRead':
      if(shuttingDown)throw Error('客户端正在退出，不能开始搜索');
      input={...input,profile:store.resolveConnection(input.connectionId)};break;
    case 'table.page':case 'table.copySourceRead':case 'metadata.schemaScript': {
      if (command === 'table.page' && !input.copySource) break;
      // 表来源短读仅占用内存任务编号，沿原取消通道；不写执行历史或持久化行值。
      if (shuttingDown) throw new Error('客户端正在退出，不能读取完整复制源');
      if (tasks.has(input.taskId) || completionTasks.has(input.taskId) || savedQueryPages?.owns(input.taskId) || historyPages?.owns(input.taskId) || (typeof historyDelete !== 'undefined' && historyDelete?.owns(input.taskId))) throw new Error('任务编号已使用');
      if (completionTasks.size >= 8) throw new Error('只读请求繁忙，请稍后再读取');
      connectionConfig.assertAvailable(input.connectionId);
      const profile = store.resolveConnection(input.connectionId);
      const revision = command === 'metadata.schemaScript' ? store.connectionRevision() : undefined;
      if (revision !== undefined) {
        columnsMain.assertCapturedOwner(columns);
        if (profile.dialect === 'sqlite') throw Error('网络结构草稿需要 MySQL 或 MariaDB 连接');
      }
      completionTasks.add(input.taskId);
      try {
        const result = await broker.request(command, { ...input, profile });
        if (revision !== undefined) {
          columnsMain.assertCapturedOwner(columns); connectionConfig.assertAvailable(input.connectionId);
          if (shuttingDown || store.connectionRevision() !== revision) throw Error('原窗口或连接配置已变化，请重新读取结构草稿');
        }
        return result;
      }
      finally { completionTasks.delete(input.taskId); }
    }
    case 'sqlite.completion': {
      if (shuttingDown) throw Error('客户端正在退出，不能读取SQLite补全目录');
      if (tasks.has(input.taskId) || completionTasks.has(input.taskId) || savedQueryPages?.owns(input.taskId) || historyPages?.owns(input.taskId) || historyDelete?.owns(input.taskId) || completionTasks.size >= 8) throw Error('SQLite补全任务编号已使用或读取繁忙');
      connectionConfig.assertAvailable(input.connectionId);
      if (store.resolveConnection(input.connectionId).dialect !== 'sqlite') throw Error('SQLite补全需要已保存的SQLite连接');
      completionTasks.add(input.taskId);
      try { return await broker.request(command, input); }
      finally { completionTasks.delete(input.taskId); }
    }
    case 'query.objectDefinition': {
      columnsMain.assertCapturedOwner(columns);
      const original = objectDefinitionInputSchema.parse(input), profile = store.resolveConnection(original.connectionId), revision = store.connectionRevision();
      if ((original.triggerScope || original.dropKind) && profile.dialect !== 'sqlite') throw Error('此对象目录范围仅支持SQLite连接');
      const session = original.sessionId ? sessions.get(original.sessionId) : undefined;
      if (original.sessionId && (!session || session.connectionId !== original.connectionId)) throw Error('对象结构原会话与连接不符');
      // 从真实文档、已存连接与准确会话捕获身份；等待和IPC最终发布时都重新核对。
      columns!.objectDefinitionPublication = (output?: unknown) => {
        columnsMain.assertCapturedOwner(columns); connectionConfig.assertAvailable(original.connectionId);
        if (shuttingDown || store.connectionRevision() !== revision || original.sessionId && sessions.get(original.sessionId) !== session) throw Error('对象结构原窗口、连接或会话已变化，请重新读取');
        if (profile.dialect === 'postgresql') throw Error('PostgreSQL对象定义导航尚未接入');
        if (output !== undefined) assertObjectDefinitionOutput(output, original, profile.dialect);
      };
      columns!.objectDefinitionPublication();
      input = profile.dialect === 'sqlite' ? original : { ...original, profile };
      break;
    }
    case 'sqlite.tableTransfer.dependencies': {
      const { connectionId, taskId } = input, revision = store.connectionRevision();
      const check = () => {
        columnsMain.assertCapturedOwner(columns);
        connectionConfig.assertAvailable(connectionId);
        if (shuttingDown || revision !== store.connectionRevision()) throw Error('SQLite 传输依赖的窗口或连接已变化');
      };
      check();
      if (store.resolveConnection(connectionId).dialect !== 'sqlite') throw Error('SQLite 传输依赖需要已保存的 SQLite 连接');
      if (tasks.has(taskId) || completionTasks.has(taskId) || broker.isSqliteTask(taskId) || sqliteTransferDependencyOwners.has(taskId) ||
          sqliteTransferDependencyOwners.size >= 8 || savedQueryPages?.owns(taskId) || historyPages?.owns(taskId) || historyDelete?.owns(taskId))
        throw Error('SQLite 传输依赖任务编号已使用或读取繁忙');
      columns!.sqliteReadPublication = check;
      sqliteTransferDependencyOwners.set(taskId, columns!);
      try {
        const result = await broker.request(command, input);
        check();
        return result;
      } finally { sqliteTransferDependencyOwners.delete(taskId); }
    }
    case 'search.recordEditRead': {
      columnsMain.assertCapturedOwner(columns);
      if (shuttingDown || completionTasks.size >= 8 || tasks.has(input.taskId) || completionTasks.has(input.taskId) ||
          savedQueryPages?.owns(input.taskId) || historyPages?.owns(input.taskId) || historyDelete?.owns(input.taskId))
        throw Error('命中编辑读取繁忙，请重新发起操作');
      const profile = store.resolveConnection(input.connectionId), revision = store.connectionRevision();
      if (profile.dialect !== 'mysql' && profile.dialect !== 'mariadb') throw Error('此命中编辑入口需要 MySQL 或 MariaDB 连接');
      completionTasks.add(input.taskId);
      try {
        const result = await broker.request(command, { ...input, profile });
        columnsMain.assertCapturedOwner(columns);
        connectionConfig.assertAvailable(input.connectionId);
        if (shuttingDown || store.connectionRevision() !== revision) throw Error('命中编辑的原连接或窗口已变化');
        return result;
      } finally { completionTasks.delete(input.taskId); }
    }
    case 'metadata.completion':case 'search.catalogue': {
      if(shuttingDown)throw new Error('客户端正在退出，不能读取补全目录');
      if(tasks.has(input.taskId)||completionTasks.has(input.taskId)||savedQueryPages?.owns(input.taskId)||historyPages?.owns(input.taskId)||(typeof historyDelete!=='undefined'&&historyDelete?.owns(input.taskId)))throw new Error('任务编号已使用，请重新发起操作');
      if(completionTasks.size>=8)throw new Error('补全目录读取繁忙，请稍后触发');
      completionTasks.add(input.taskId);
      try{return await broker.request(command,{...input,profile:store.resolveConnection(input.connectionId)});}
      finally{completionTasks.delete(input.taskId);}
    }
    case 'query.cancel': {
      if (tasks.get(input.taskId)?.kind === 'postgres.table.recordMatchApply') throw Error('PostgreSQL 记录写入正在核对事务结果');
      if (postgresScopedTaskOwners.has(input.taskId)) return cancelPostgresScopedTask(input.taskId, columns);
      const dependencyOwner = sqliteTransferDependencyOwners.get(input.taskId);
      if (dependencyOwner) {
        columnsMain.assertCapturedOwner(columns);
        if (!columnsMain.sharesDocumentOwner(dependencyOwner, columns!)) throw Error('取消请求与原 SQLite 传输窗口不符');
        return broker.request('query.cancel', { taskId: input.taskId });
      }
      const stagedCreate = mysqlStagedTaskOwners.get(input.taskId);
      if (stagedCreate) {
        columnsMain.assertCapturedOwner(columns);
        if (!columnsMain.sharesDocumentOwner(stagedCreate, columns!)) throw Error('取消请求与原暂存建表窗口不符');
        return broker.request('query.cancel', { taskId: input.taskId });
      }
      const importCheck = postgresImportChecks.get(input.taskId);
      if (importCheck) {
        columnsMain.assertCapturedOwner(columns);
        if (!columnsMain.sharesDocumentOwner(importCheck.owner, columns!)) throw Error('取消请求与原 CSV 检查窗口不符');
        importCheck.controller.abort();
        return;
      }
      if (['postgres.compareData', 'mysql.compareData', 'postgres.compareData.batchPreview', 'mysql.compareData.batchPreview'].includes(tasks.get(input.taskId)?.kind ?? '')) return cancelNetworkCompare(input.taskId, columns);
      if (['postgres.table.export', 'postgres.sqlFile.execute', 'postgres.backup.database', 'mysql.sqlFile.execute', 'mysql.backup.database'].includes(tasks.get(input.taskId)?.kind ?? '')) {
        const backupOwner = sqlFileTaskOwners.get(input.taskId);
        if (backupOwner) {
          columnsMain.assertCapturedOwner(columns);
          if (!columnsMain.sharesDocumentOwner(backupOwner, columns!)) throw Error('取消请求与原文件任务窗口不符');
        }
      }
      if (tasks.get(input.taskId)?.kind.startsWith('sqlite.databaseCopy.')) {
        if (!sqliteCopyTask || sqliteCopyTask.id !== input.taskId) return;
        columnsMain.assertCapturedOwner(columns);
        if (!columnsMain.sharesDocumentOwner(sqliteCopyTask.owner, columns!)) throw Error('取消请求与原 SQLite 整库任务窗口不符');
        sqliteCopyTask.abort.abort();
        return;
      }
      if (tasks.get(input.taskId)?.kind === 'postgres.table.import') {
        const postgresImporter = postgresImportTaskOwners.get(input.taskId);
        if (!postgresImporter) return;
        columnsMain.assertCapturedOwner(columns);
        if (!columnsMain.sharesDocumentOwner(postgresImporter, columns!)) throw Error('取消请求与原 PostgreSQL 导入窗口不符');
      }
      if (['sqlite.tableEdit.apply', 'sqliteDraftFiles.restore'].includes(tasks.get(input.taskId)?.kind ?? '') && sqliteEdits.owns(input.taskId)) return sqliteEdits.cancel(input.taskId, columns!);
      if (typeof historyDelete !== 'undefined' && historyDelete?.owns(input.taskId)) return historyDelete.cancel(input.taskId, columns!);
      if (['table.exportFiltered', 'sqlite.tableExport', 'sqlite.queryExport', 'sqlite.workbookExport', 'postgres.workbookExport', 'mysql.workbookExport'].includes(tasks.get(input.taskId)?.kind ?? '') && tableFilteredExports.has(input.taskId)) return tableFilteredExports.cancel(input.taskId, columns!);
      if(columns&&tasks.get(input.taskId)?.kind==='query.exportStream')queryInsertExports.assertOwned(input.taskId,columns);
      if(tablePresetReads.has(input.taskId))return cancelTablePresetRead(input.taskId);
      if(historyPages?.owns(input.taskId))return historyPages.cancel(input.taskId);
      if(savedQueryPages?.owns(input.taskId))return savedQueryPages.cancel(input.taskId);
      if(savedQuerySearches.has(input.taskId))return savedQuerySearches.cancel(input.taskId);
      if(tasks.get(input.taskId)?.kind.startsWith('search.savedQueries'))return;
      const preparing = preparingTasks.get(input.taskId);
      if (preparing) { preparing.cancelled = true; return; }
      break;
    }
    // 启动元信息不触发系统加密；保留原app.info用于显式检测及真实凭据能力。
    case 'app.runtimeInfo': return { version: app.getVersion(), platform: process.platform, dataPath: app.getPath('userData') };
    case 'app.info': return { version: app.getVersion(), platform: process.platform, encryptionAvailable: safeStorage.isEncryptionAvailable(), dataPath: app.getPath('userData') };
    case 'app.setDirty': hasPendingEdits = input.dirty; return;
    case 'connections.list': return store.connections();
    case 'connections.opened': return broker.openedConnections();
    case 'connections.export': return queryFileOperation(async () => {
      const path = resolveFileToken(files, input.fileToken, 'connection-export', 'json');
      const release = await exportReservations.acquire(path);
      try { return await connectionTransfer.exportFile(path, input.connectionIds); } finally { release(); }
    });
    case 'connections.importPreview': return queryFileOperation(() => connectionTransfer.preview(resolveFileToken(files, input.fileToken, 'connection-import', 'json')));
    case 'connections.importReview': if (shuttingDown) throw new Error('客户端正在退出，不能导入连接'); return connectionTransfer.review(input);
    case 'connections.importReviewRelease': return connectionTransfer.releaseReview(input);
    case 'connections.importApply': return queryFileOperation(async () => { try { return await connectionTransfer.applyBatch(input); } finally { resultInserts.observe(); filteredUpdates.observe(); filteredDeletes.observe(); if ([...tasks.values()].some(task => ['table.exportFiltered', 'sqlite.tableExport', 'sqlite.queryExport', 'sqlite.workbookExport', 'postgres.workbookExport', 'mysql.workbookExport'].includes(task.kind) && task.status === 'running')) tableFilteredExports.observe(); observeSqliteEdits(); } });
    case 'connections.organizationGet':
      if (shuttingDown) throw Error('客户端正在退出，不能读取连接整理');
      return store.connectionOrganization();
    case 'connections.organizationApply':
      if (shuttingDown) throw Error('客户端正在退出，不能整理连接');
      // 同步核完整批次，没有await或凭据解析，不能跨过正在保存的连接配置。
      for (const id of input.ids) connectionConfig.assertAvailable(id);
      // INSERT 导出能力绑定全局修订；等原请求 finally 释放账本后才允许整理，不主动取消导出。
      if ([...tasks.values()].some(task => task.kind === 'query.exportStream' && queryInsertExports.has(task.id))) throw Error(connectionOrganizationZh.busyExport);
      { const result = store.applyConnectionOrganization(input); resultInserts.observe(); filteredUpdates.observe(); filteredDeletes.observe(); if ([...tasks.values()].some(task => ['table.exportFiltered', 'sqlite.tableExport', 'sqlite.queryExport', 'sqlite.workbookExport', 'postgres.workbookExport', 'mysql.workbookExport'].includes(task.kind) && task.status === 'running')) tableFilteredExports.observe(); observeSqliteEdits(); return result; }
    case 'connections.save': {
      // 保留原保存检查：被拒绝的配置修改不得先取消任务；成功保存后才撤销本片旧修订能力。
      const previous = store.connections().find(profile => profile.id === input.id);
      const candidate = input.dialect === 'sqlite' ? sqliteFiles.confirm(input, previous, columns!) : confirmConnectionFiles(input, previous, files);
      const guard = input.dialect === 'sqlite' ? () => { sqliteFiles.confirm(input, previous, columns!); } : undefined;
      const saved=await connectionConfig.save(candidate, guard);
      resultInserts.observe(); filteredUpdates.observe(); filteredDeletes.observe();
      if ([...tasks.values()].some(task => ['table.exportFiltered', 'sqlite.tableExport', 'sqlite.queryExport', 'sqlite.workbookExport', 'postgres.workbookExport', 'mysql.workbookExport'].includes(task.kind) && task.status === 'running')) tableFilteredExports.observe(); observeSqliteEdits();
      if([...tasks.values()].some(task=>task.kind==='query.exportStream'&&task.status==='running'))queryInsertExports.invalidateAll();
      return saved;
    }
    case 'connections.delete': {
      resultInserts.invalidateConnection(input.id); filteredUpdates.invalidateConnection(input.id); filteredDeletes.invalidateConnection(input.id);
      const owner = {}; tableValueOptionsConnectionOwners.set(input.id, owner); tableValueOptionsClosing.set(input.id, owner);
      if ([...tasks.values()].some(task => ['table.exportFiltered', 'sqlite.tableExport', 'sqlite.queryExport', 'sqlite.workbookExport', 'postgres.workbookExport', 'mysql.workbookExport'].includes(task.kind) && task.status === 'running')) tableFilteredExports.observe(); observeSqliteEdits();
      try { await broker.request('connections.close', input); store.deleteConnection(input.id); return; }
      finally { if (tableValueOptionsClosing.get(input.id) === owner) tableValueOptionsClosing.delete(input.id); }
    }
    case 'sqlite.incomingPage':
    case 'sqlite.referencePage':
    case 'sqlite.relationships':
    case 'sqlite.valueOptions':
    case 'sqlite.schemaScript':
    case 'sqlite.view.dependencies':
    case 'sqlite.view.inspectQuery':
    case 'sqlite.queryBuilder.describe':
    case 'sqlite.queryBuilder.describeJoin':
    case 'sqlite.queryBuilder.joinKeys':
    case 'sqlite.queryBuilder.inspect':
    case 'sqlite.countRows':
    case 'sqlite.calendar':
    case 'sqlite.statistics':
    case 'sqlite.queryRowSql':
    case 'sqlite.tablePage': {
      if (shuttingDown) throw Error('客户端正在退出，不能开始SQLite表浏览');
      connectionConfig.assertAvailable(input.connectionId);
      if (store.connections().find(profile => profile.id === input.connectionId)?.dialect !== 'sqlite') throw Error('SQLite表浏览需要当前已保存的SQLite文件连接');
      if (command === 'sqlite.valueOptions') {
        columnsMain.assertCapturedOwner(columns); const revision = store.connectionRevision();
        columns!.sqliteValueOptionsPublication = () => { columnsMain.assertCapturedOwner(columns); connectionConfig.assertAvailable(input.connectionId); if (shuttingDown || store.connectionRevision() !== revision) throw Error('SQLite不同值原窗口或连接配置已变化，请重新读取'); };
      }
      if (command === 'sqlite.relationships') {
        columnsMain.assertCapturedOwner(columns); const revision = store.connectionRevision();
        columns!.sqliteRelationshipsPublication = () => { columnsMain.assertCapturedOwner(columns); connectionConfig.assertAvailable(input.connectionId); if (shuttingDown || store.connectionRevision() !== revision) throw Error('SQLite关系图原窗口或连接配置已变化，请重新读取'); };
      }
      if (command === 'sqlite.incomingPage' || command === 'sqlite.referencePage' || command === 'sqlite.calendar' || command === 'sqlite.statistics' || command === 'sqlite.countRows' || command === 'sqlite.schemaScript' || command === 'sqlite.view.inspectQuery' || command === 'sqlite.view.dependencies' || command.startsWith('sqlite.queryBuilder.')) {
        columnsMain.assertCapturedOwner(columns); const revision = store.connectionRevision();
        columns!.sqliteReadPublication = () => { columnsMain.assertCapturedOwner(columns); connectionConfig.assertAvailable(input.connectionId); if (shuttingDown || store.connectionRevision() !== revision) throw Error('SQLite只读操作的原窗口或连接配置已变化，请重新读取'); };
      }
      if (command === 'sqlite.queryRowSql' || command === 'sqlite.tablePage' && input.queryRecord) {
        const { connectionId } = input, sessionId = input.queryRecord?.sessionId ?? input.sessionId, session = sessions.get(sessionId);
        const checkSession = () => {
          if (!session?.sqliteOwner || sessions.get(sessionId) !== session || session.connectionId !== connectionId || !columns ||
              !columnsMain.sharesDocumentOwner(session.sqliteOwner, columns)) throw Error('SQLite 原查询会话不属于当前窗口或连接');
        };
        checkSession();
        if (input.editing !== true) {
          const revision = store.connectionRevision();
          columns!.sqliteReadPublication = () => {
            columnsMain.assertCapturedOwner(columns); checkSession(); connectionConfig.assertAvailable(connectionId);
            if (shuttingDown || store.connectionRevision() !== revision) throw Error('SQLite 查询原行的窗口或连接已变化');
          };
        }
      }
      if (input.editing === true) sqlitePage = sqliteEdits.page(columns!, input);
      break;
    }
    case 'sqliteDraftFiles.restore': {
      if (shuttingDown) throw Error('客户端正在退出，不能恢复SQLite草稿');
      const profile = store.resolveConnection(input.connectionId);
      if (profile.dialect !== 'sqlite') throw Error('SQLite草稿只支持当前SQLite连接');
      assertSqliteTableDraftBinding(input.document, { connectionId: input.connectionId, database: input.database, table: input.table }, profile);
      const document = input.document, count = document.changes.filter((change: { kind: string }) => change.kind !== 'insert').length;
      sqlitePage = sqliteEdits.page(columns!, { connectionId: input.connectionId, database: 'main', table: input.table, taskId: input.taskId, offset: 0, limit: Math.max(1, count), filters: [], mode: 'and', sort: [], editing: true, ...(document.relation ? { relation: document.relation } : {}) });
      input = { connectionId: input.connectionId, taskId: input.taskId, draft: document, assertCurrent: () => { sqlitePage!.check(); sqliteEditLease?.check(); } };
      break;
    }
    case 'sqlite.tableEdit.preview':
    case 'sqlite.tableEdit.apply': {
      if (shuttingDown) throw Error('客户端正在退出，不能开始SQLite表格修改');
      if (store.connections().find(profile => profile.id === requestConnectionId)?.dialect !== 'sqlite') throw Error('SQLite表格修改需要当前已保存的文件连接');
      break;
    }
    case 'sqlite.tableExport':
    case 'sqlite.workbookExport':
    case 'sqlite.queryExport': {
      if (shuttingDown) throw Error('客户端正在退出，不能开始SQLite完整导出');
      const profile = store.connections().find(profile => profile.id === input.connectionId);
      if (profile?.dialect !== 'sqlite') throw Error('SQLite完整导出需要当前已保存的SQLite文件连接');
      // 原生保存对话框令牌只解析格式相符的目标；私有检查不跨公共IPC传递。
      const fileFormat = command === 'sqlite.queryExport' ? queryExportFileFormat(input.format) : input.format;
      input = { ...input, filePath: resolveFileToken(files, input.fileToken, 'export', fileFormat), assertCurrent: assertTableFilteredExportCurrent,
        validateDestination: () => assertSqliteExportDestination(input.filePath, store.connections()),
        // 文件清理未确认时，跨引擎的Main目标占用也保留至原资源真实恢复。
        retainDestinationUntil: (recovered: Promise<void>) => { sqliteDestinationRecovery = sqliteDestinationRecovery ? Promise.all([sqliteDestinationRecovery, recovered]).then(() => {}) : recovered; void sqliteDestinationRecovery.catch(() => {}); } };
      break;
    }
    case 'connections.open': input = { ...input, profile: store.resolveConnection(input.id) }; break;
    case 'connections.test': {
      const previous = store.connections().find(profile => profile.id === input.id);
      if (previous && !sameConnectionFamily(previous.dialect, input.dialect)) throw Error('不能更改已有连接的数据库类型，请另建连接');
      input = input.dialect === 'sqlite' ? sqliteFiles.confirm(input, previous, columns!) : { ...input, pendingFiles: [...new Set([...(previous?.dialect !== 'sqlite' ? previous?.pendingFiles : undefined) ?? [], ...input.pendingFiles ?? []])] };
      assertConnectionReady(input); input = store.resolveConnection(input.id, input as ConnectionProfile); break;
    }
    case 'connections.close': {
      resultInserts.invalidateConnection(input.id); filteredUpdates.invalidateConnection(input.id); filteredDeletes.invalidateConnection(input.id);
      const owner = {}; tableValueOptionsConnectionOwners.set(input.id, owner); tableValueOptionsClosing.set(input.id, owner);
      if ([...tasks.values()].some(task => ['table.exportFiltered', 'sqlite.tableExport', 'sqlite.queryExport', 'sqlite.workbookExport', 'postgres.workbookExport', 'mysql.workbookExport'].includes(task.kind) && task.status === 'running')) tableFilteredExports.observe(); observeSqliteEdits();
      for (const [id, session] of sessions) if (session.connectionId === input.id) sessions.delete(id);
      for (const [token, value] of structureTokens) if (value.connectionId === input.id) structureTokens.delete(token);
      try { return await broker.request(command, input); }
      finally { if (tableValueOptionsClosing.get(input.id) === owner) tableValueOptionsClosing.delete(input.id); }
    }
    case 'table.preferences.get': return store.tablePreferences(input);
    case 'table.preferences.save': return store.saveTablePreferences(input);
    case 'table.preferences.reset': return store.resetTablePreferences(input);
    case 'queries.list': return store.queries();
    case 'queries.read': { const result = savedQuerySearches.read(input); return { ...result, sourceBinding: store.bindQuerySource(input.id, input.digest) }; }
    case 'queries.readBatch': {
      columnsMain.assertCapturedOwner(columns);
      if (shuttingDown) throw Error('客户端正在退出，不能打开所选查询');
      const queries = savedQuerySearches.readBatch(input).map((result, index) => {
        const { id, digest } = input.items[index];
        return { ...result, sourceBinding: store.bindQuerySource(id, digest) };
      });
      return { queries };
    }

    case 'queries.pageRelease':return savedQueryPages.release(input);
    case 'queries.rememberOpened':
      if (shuttingDown) throw Error('客户端正在退出，不能记录最近打开的查询');
      return store.rememberOpenedSavedQueries(input);
    case 'queries.deleteChecked':if(shuttingDown)throw Error('客户端正在退出，不能删除保存查询');return savedQueryPages.deleteChecked(input);
    case 'queries.favoriteSet':
      if (shuttingDown) throw Error('客户端正在退出，不能更改保存查询收藏');
      return store.setSavedQueryFavorite(input);
    case 'queries.renameChecked':if(shuttingDown)throw Error('客户端正在退出，不能重命名保存查询');return store.renameQueryChecked(input);
    case 'queries.duplicateChecked':if(shuttingDown)throw Error('客户端正在退出，不能复制保存查询');return store.duplicateQueryChecked(input);
    case 'queries.duplicateSelectedChecked':
      if (shuttingDown) throw Error('客户端正在退出，不能复制所选查询');
      return store.duplicateQueriesChecked(input);
    case 'queries.deleteSelectedChecked':if(shuttingDown)throw Error('客户端正在退出，不能批量删除保存查询');return store.deleteQueriesChecked(input);
    case 'queries.rebindSelectedChecked':
      if (shuttingDown) throw Error('客户端正在退出，不能修改保存查询的连接');
      connectionConfig.assertAvailable(input.target?.connectionId);
      return store.rebindQueriesChecked(input);
    case 'queries.page':case 'queries.pageContinue':case 'history.page':case 'history.pageContinue':{
      if(shuttingDown)throw Error('客户端正在退出，不能读取查询列表');
      if(tasks.has(input.taskId)||completionTasks.has(input.taskId)||savedQueryPages?.owns(input.taskId)||historyPages?.owns(input.taskId)||(typeof historyDelete!=='undefined'&&historyDelete?.owns(input.taskId)))throw Error('请求编号已使用');
      // 列表和补全同属高频短读，活动编号只放内存，不逐次写任务或执行历史。
      completionTasks.add(input.taskId);try{return command==='queries.page'?await savedQueryPages.start(input):command==='queries.pageContinue'?await savedQueryPages.next(input):command==='history.page'?await historyPages.start(input):await historyPages.next(input);}finally{completionTasks.delete(input.taskId);}
    }
    case 'search.savedQueriesRelease':return savedQuerySearches.release(input);
    case 'search.savedQueries':case 'search.savedQueriesContinue':if(shuttingDown)throw Error('客户端正在退出，不能搜索本地查询');break;
    case 'snippets.list': return store.snippets();
    case 'snippets.save': return store.saveSnippet(input);
    case 'snippets.delete': return store.deleteSnippet(input.id);
    case 'queries.create': if(shuttingDown)throw Error('客户端正在退出，不能保存查询'); return store.createBoundQuery(input);
    case 'queries.updateSource': if(shuttingDown)throw Error('客户端正在退出，不能更新原查询'); connectionConfig.assertAvailable(input.content.connectionId); return store.updateBoundQuery(input);
    case 'queries.save': return store.createLegacyQuery({ ...input, updatedAt: new Date().toISOString() });
    case 'queries.delete': return store.deleteQuery(input.id);
    case 'history.list': return store.history(input.connectionId);
    case 'history.pageRelease':return historyPages.release(input);
    case 'history.read':return historyPages.read(input);
    case 'history.readBatch':
      columnsMain.assertCapturedOwner(columns);
      if (shuttingDown) throw Error('客户端正在退出，不能打开所选历史');
      return { entries: historyPages.readBatch(input) };
    case 'history.readError':return historyPages.readError(input);
    case 'history.readSql':return historyPages.readSql(input);
    case 'history.saveQuery': {
      columnsMain.assertCapturedOwner(columns);
      if (shuttingDown) throw Error('客户端正在退出，不能保存历史查询');
      const { name } = store.createBoundQuery(historyPages.querySaveContent(input));
      return { name };
    }
    case 'history.saveQueryBatch': {
      const assertCurrent = () => {
        columnsMain.assertCapturedOwner(columns);
        if (shuttingDown) throw Error('客户端正在退出，不能批量保存历史查询');
      };
      assertCurrent();
      const { contents, group } = historyPages.querySaveBatchContents(input);
      return { count: store.createBoundQueryBatch(contents, group, assertCurrent) };
    }
    case 'history.deletePreview': {
      if (shuttingDown) throw Error('客户端正在退出，不能清理执行历史');
      if (tasks.has(input.taskId) || completionTasks.has(input.taskId) || savedQueryPages?.owns(input.taskId) || historyPages?.owns(input.taskId) || historyDelete.owns(input.taskId)) throw Error('请求编号已使用');
      completionTasks.add(input.taskId);
      try { return await historyDelete.preview(input, columns!); } finally { completionTasks.delete(input.taskId); }
    }
    case 'history.deleteApply': return historyDelete.apply(input, columns!);
    case 'history.deleteRelease': return historyDelete.release(input, columns!);
    case 'table.applyReceipt.list': return store.tableApplyReceipts(input);
    case 'table.applyReceipt.detail': return store.tableApplyReceipt(input.operationId);
    case 'tasks.list': return store.tasks();
    case 'tasks.cancelState': return taskCancelSnapshot(input.taskIds, tasks, (id, operationId) => tableApplyReceipts.cancelState(id, operationId)).map(item => tasks.get(item.taskId)?.status === 'running' && tasks.get(item.taskId)?.kind.startsWith('queryFileSources.') ? { ...item, state: queryFileSources.cancelState(item.taskId) } : item);
    case 'settings.get': rendererHasSettings = true; return store.settings();
    case 'app.menuState': {
      columnsMain.assertCapturedOwner(columns);
      if (shuttingDown || !applicationMenu) throw Error('客户端菜单当前不可用');
      applicationMenu.update(input);
      return;
    }
    case 'settings.save': {
      try { store.saveSettings(input); rendererSettingsCurrent = true; stateFlushed?.resolve(); }
      catch (error) { rendererSettingsCurrent = false; stateFlushed?.reject(error instanceof Error ? error : new Error(String(error))); throw error; }
      finally { stateFlushed = undefined; }
      return;
    }
    case 'table.draftVerify': connectionConfig.assertAvailable(input.connectionId); input = { ...input, profile: store.resolveConnection(input.connectionId) }; break;
    case 'schema.tableChecks.get': input = { ...input, profile: store.resolveConnection(input.connectionId) }; break;
    case 'metadata.routineInvocation':
      // 保留原generic task编号、准备取消和终态事件，不借用任何查询会话。
      input = { ...input, profile: store.resolveConnection(input.connectionId) }; break;
    case 'files.chooseImportBatch': return chooseImportBatch(input as ImportBatchChoose, columns);
    case 'files.releaseImportBatch':
      columnsMain.assertCapturedOwner(columns);
      if (importBatchGrant?.token === input.token && columnsMain.sharesDocumentOwner(importBatchGrant!.owner, columns!)) importBatchGrant = undefined;
      return;
    case 'files.choose': return input.purpose === 'sqlite-database' ? chooseSqliteFile(columns, input.sqliteConnectionId) : input.queryInsertExport ? chooseQueryInsertFile(input,columns) : input.resultSqlPreviewId ? chooseResultSqlFile(input, columns) : chooseFile(input);
    case 'mysql.compareData':
    case 'postgres.compareData': return compareNetworkData(command, input, columns);
    case 'postgres.tableTransfer.preview':
    case 'postgres.tableTransfer.apply':
    case 'postgres.tableTransfer.batch.preview':
    case 'postgres.tableTransfer.batch.apply':
    case 'postgres.structureCompare.read':
    case 'postgres.structureCompare.preview':
    case 'postgres.structureCompare.batch.preview':
    case 'postgres.structureCompare.batch.apply':
    case 'postgres.structureCompare.view.read':
    case 'postgres.structureCompare.view.preview':
    case 'postgres.structureCompare.view.apply':
    case 'postgres.structureCompare.view.batch.preview':
    case 'postgres.structureCompare.view.batch.apply':
    case 'postgres.structureCompare.apply': return runPostgresPair(command, input, columns);
    case 'postgres.structureCompare.exportSql': return exportPostgresStructureSql(input.token, columns);
    case 'sqlite.structureCompare.exportSql': return exportSqliteStructureSql(input.previewId, columns);
    case 'postgres.tableTransfer.cancel': return cancelPostgresScopedTask(input.taskId, columns);
    case 'mysql.compareData.syncPreview': return previewNetworkSync('mysql', input, columns);
    case 'mysql.compareData.syncApply': return applyNetworkSync('mysql', input, columns);
    case 'postgres.compareData.batchPreview': return previewNetworkBatchSync('postgres', input, columns);
    case 'postgres.compareData.batchApply': return applyNetworkBatchSync('postgres', input, columns);
    case 'mysql.compareData.batchPreview': return previewNetworkBatchSync('mysql', input, columns);
    case 'mysql.compareData.batchApply': return applyNetworkBatchSync('mysql', input, columns);
    case 'dataSync.exportSqlReview': return exportDataSyncSqlReview(input, columns);
    case 'postgres.compareData.syncPreview': return previewNetworkSync('postgres', input, columns);
    case 'postgres.compareData.syncApply': return applyNetworkSync('postgres', input, columns);
    case 'mysql.compareData.cancel':
    case 'postgres.compareData.cancel': return cancelNetworkCompare(input.taskId, columns);
    case 'mysql.view.renamePreview':
    case 'mysql.view.renameApply': {
      const owner = columns!;
      const revision = store.connectionRevision();
      const check = (connectionId: string) => {
        columnsMain.assertCapturedOwner(owner);
        connectionConfig.assertAvailable(connectionId);
        if (shuttingDown || revision !== store.connectionRevision()) throw Error('原视图改名窗口或连接已变化');
      };
      if (command === 'mysql.view.renameApply') {
        const plan = mysqlViewRenamePlans.get(input.token);
        if (!plan || plan.expires <= Date.now() || plan.revision !== revision ||
            !columnsMain.sharesDocumentOwner(plan.owner, owner)) throw Error('视图改名预览已失效，请重新预览');
        check(plan.target.connectionId);
        const profile = store.resolveConnection(plan.target.connectionId);
        if (profile.dialect !== 'mysql') throw Error('视图改名需要 MySQL 连接');
        // 单次令牌在分配连接前消费，断线及结果未知均不自动重放。
        mysqlViewRenamePlans.delete(input.token);
        const result = await broker.request(command, { ...plan.target, profile, stamp: plan.stamp });
        check(plan.target.connectionId);
        return result;
      }
      const target: MysqlViewRenameTarget = input;
      check(target.connectionId);
      const profile = store.resolveConnection(target.connectionId);
      if (profile.dialect !== 'mysql') throw Error('视图改名需要 MySQL 连接');
      const result = await broker.request(command, { ...target, profile });
      check(target.connectionId);
      if (result.sql !== mysqlViewRenameSql(target) || !/^[a-f0-9]{64}$/.test(result.stamp)) throw Error('视图改名预览回包无效');
      for (const [id, plan] of mysqlViewRenamePlans) if (plan.expires <= Date.now() || plan.revision !== revision) mysqlViewRenamePlans.delete(id);
      if (mysqlViewRenamePlans.size >= 32) throw Error('视图改名预览已达上限，请稍后重试');
      const token = randomUUID();
      mysqlViewRenamePlans.set(token, { owner, target, revision, expires: Date.now() + 120_000, stamp: result.stamp });
      return { token, sql: result.sql, sourceDdl: result.sourceDdl };
    }
    case 'mysql.join.previewCancel': {
      const owner = mysqlJoinPreviewOwners.get(input.taskId);
      if (!owner) return;
      columnsMain.assertCapturedOwner(columns);
      if (!columnsMain.sharesDocumentOwner(owner, columns!)) throw Error('JOIN 预览取消请求与原窗口不符。');
      return broker.request('query.cancel', { taskId: input.taskId });
    }
    case 'mysql.join.preview': {
      const revision = store.connectionRevision();
      const check = () => {
        columnsMain.assertCapturedOwner(columns);
        connectionConfig.assertAvailable(input.connectionId);
        if (shuttingDown || revision !== store.connectionRevision()) throw Error('JOIN 预览的连接或客户端状态已变化。');
      };
      check();
      const profile = store.resolveConnection(input.connectionId);
      if (profile.dialect !== 'mysql' && profile.dialect !== 'mariadb') throw Error('JOIN 预览需要 MySQL 或 MariaDB 连接。');
      if (mysqlJoinPreviewOwners.size >= 16 || mysqlJoinPreviewOwners.has(input.taskId) || tasks.has(input.taskId))
        throw Error('JOIN 预览任务已存在或达到上限。');
      mysqlJoinPreviewOwners.set(input.taskId, columns!);
      try {
        const result = await broker.request(command, { ...input, profile });
        check();
        return result;
      } finally { mysqlJoinPreviewOwners.delete(input.taskId); }
    }
    case 'mysql.view.dependencies':
    case 'mysql.view.inspectQuery': {
      const revision = store.connectionRevision();
      const check = () => {
        columnsMain.assertCapturedOwner(columns);
        connectionConfig.assertAvailable(input.connectionId);
        if (shuttingDown || revision !== store.connectionRevision()) throw Error('视图预览的原连接或客户端状态已变化');
      };
      check();
      const profile = store.resolveConnection(input.connectionId);
      if (profile.dialect !== 'mysql' && profile.dialect !== 'mariadb') throw Error('视图预览需要 MySQL 或 MariaDB 连接');
      const result = await broker.request(command, { ...input, profile });
      check();
      return result;
    }
    case 'mysql.compareData.catalogue':
    case 'mysql.schemaCompare.catalogue':
    case 'postgres.structureCompare.catalogue':
    case 'postgres.structureCompare.schemas':
    case 'postgres.structureCompare.dependencies':
    case 'mysql.dataTransfer.fields':
    case 'mysql.dataTransfer.dependencies':
    case 'mysql.backup.tables':
    case 'postgres.backup.catalogue':
    case 'postgres.backup.nativeCatalogue':
    case 'postgres.compareData.catalogue': {
      columnsMain.assertCapturedOwner(columns);
      connectionConfig.assertAvailable(input.connectionId);
      const revision = store.connectionRevision(), profile = store.resolveConnection(input.connectionId);
      const accepts = command.startsWith('mysql.') ? profile.dialect === 'mysql' || profile.dialect === 'mariadb' : profile.dialect === 'postgresql';
      const backup = command === 'mysql.backup.tables' || command.startsWith('postgres.backup.');
      const transferCatalog = command.startsWith('mysql.dataTransfer.');
      if (!accepts || shuttingDown) throw Error(backup ? '备份目录需要匹配的已保存连接' : transferCatalog ?
        '传输目录需要已保存的 MySQL 或 MariaDB 连接' : '比较目录需要此工具支持的已保存连接');
      // 传输窗口可直接选已保存连接。由主进程附上可信配置，沿用原独立只读元数据任务。
      const scoped = command.startsWith('postgres.structureCompare.') && input.taskId;
      if (scoped) {
        if (tasks.has(scoped) || broker.isSqliteTask(scoped) || postgresScopedTaskOwners.has(scoped) || postgresScopedTaskOwners.size >= 32)
          throw Error('PostgreSQL 目录任务繁忙或编号重复');
        postgresScopedTaskOwners.set(scoped, columns!);
      }
      const result = await broker.request(command, { ...input, profile }).finally(() => { if (scoped) postgresScopedTaskOwners.delete(scoped); });
      columnsMain.assertCapturedOwner(columns);
      if (shuttingDown || revision !== store.connectionRevision()) {
        const subject = backup ? '备份目录' : transferCatalog ? '传输目录' : command.startsWith('postgres.structureCompare.') || command === 'mysql.schemaCompare.catalogue' ? '结构比较目录' : '表数据比较';
        throw Error(subject + '的连接已变化');
      }
      connectionConfig.assertAvailable(input.connectionId);
      return result;
    }
    case 'sqlite.compareSync.batchPreview': return previewSqliteBatchSync(input, columns);
    case 'sqlite.compareSync.batchApply': return applySqliteBatchSync(input, columns);
    case 'sqlite.compareSync.preview': return previewSqliteSync(input, columns);
    case 'sqlite.compareSync.apply': return applySqliteSync(input, columns);
    case 'sqlite.compareData': return compareSqliteData(input, columns);
    case 'sqlite.compareNetworkData': return compareSqliteNetworkData(input, columns);
    case 'sqlite.networkStructure.inspect': return inspectSqliteNetworkCatalogue(input, columns, 'structure');
    case 'sqlite.networkIndexes.inspect': return inspectSqliteNetworkCatalogue(input, columns, 'indexes');
    case 'sqlite.compareData.cancel':
      columnsMain.assertCapturedOwner(columns);
      if (sqliteComparison && sqliteComparison.id === input.taskId && columnsMain.sharesDocumentOwner(sqliteComparison.owner, columns!))
        sqliteComparison.controller.abort(Error(sqliteDataCompareZh.cancelled));
      return;
    case 'backupArchive.open': return queryFileOperation(() => backupArchiveFiles.open(columns!, input.operationId));
    case 'backupArchive.exportSql': return queryFileOperation(() => backupArchiveFiles.export(columns!, input.operationId, input.token));
    case 'backupArchive.inspectSql': return queryFileOperation(() => backupArchiveFiles.inspectSql(columns!, input.operationId, input.token));
    case 'backupArchive.restore':
    case 'backupArchive.auditTarget': {
      const { connectionId, operationId, token, targetDatabase } = input;
      const revision = store.connectionRevision();
      const assertConnection = () => {
        columnsMain.assertCapturedOwner(columns);
        if (shuttingDown || revision !== store.connectionRevision()) throw Error('恢复目标的窗口或连接配置已变化，请重新检查');
        connectionConfig.assertAvailable(connectionId);
      };
      const targetKey = JSON.stringify([connectionId, revision, targetDatabase]);
      const start = (registerStop: (stop: () => Promise<void>) => void) => {
        assertConnection();
        const profile = store.resolveConnection(connectionId);
        if (profile.dialect !== 'mysql' && profile.dialect !== 'mariadb') throw Error('恢复目标需要已保存的 MySQL 或 MariaDB 连接');
        const taskId = randomUUID();
        registerStop(() => broker.request('query.cancel', { taskId }));
        return { connectionId, profile, taskId, targetDatabase };
      };
      if (command === 'backupArchive.restore') return queryFileOperation(() => backupArchiveFiles.restore(columns!, operationId, token, targetKey,
        async (source, registerStop) => broker.request(command, { ...start(registerStop), source, acknowledgeScript: input.acknowledgeScript })));
      const result = await queryFileOperation(() => backupArchiveFiles.auditTarget(columns!, operationId, token,
        async (manifest, registerStop) =>
          broker.request(command, { ...start(registerStop), manifest: databaseBackupTargetManifest(manifest) }), targetKey));
      assertConnection();
      return result;
    }
    case 'backupArchive.cancel': columnsMain.assertCapturedOwner(columns); return backupArchiveFiles.cancel(columns!, input.operationId);
    case 'postgres.archive.choose':
    case 'postgres.archive.list':
    case 'postgres.archive.inspectSql':
    case 'postgres.archive.exportSql':
      if (shuttingDown) throw Error('客户端正在退出，不能开始 PostgreSQL 归档操作');
      if (command === 'postgres.archive.choose') return queryFileOperation(() => postgresArchiveFiles.choose(columns!, input.kind));
      if (command === 'postgres.archive.list') return queryFileOperation(() => postgresArchiveFiles.list(columns!, input));
      if (command === 'postgres.archive.inspectSql') return queryFileOperation(() => postgresArchiveFiles.inspectSql(columns!, input));
      return queryFileOperation(() => postgresArchiveFiles.exportSql(columns!, input));
    case 'postgres.archive.cancel': return postgresArchiveFiles.cancel(columns!, input.operationId);
    case 'sqlite.databaseCopy': return copySqliteFile(input, columns);
    case 'files.createSqlite': return createSqliteFile(columns, input.connectionId);
    case 'files.path': { const file = files.get(input.token); if (!file) throw new Error('文件选择已失效，请重新选择'); return file.path; }
    case 'files.readQuery': return queryFileOperation(() => readQueryFile(resolveFileToken(files, input.fileToken, 'query', 'sql'), input.encoding));
    case 'postgres.table.import': {
      columnsMain.assertCapturedOwner(columns);
      const document = columns!.owner.document, owner = postgresTableOwners.get(document);
      const file = postgresImportFiles.get(document), revision = store.connectionRevision();
      if (input.format === 'sqlite') {
        const grant = postgresSqliteImports.get(document);
        if (shuttingDown || !owner || !grant || grant.owner !== owner || postgresImportPreparing.has(document) ||
            grant.token !== input.fileToken || grant.revision !== revision || grant.expires <= Date.now() ||
            (['connectionId', 'database', 'table', 'tabId', 'pageToken'] as const).some(key => grant.target[key] !== input[key]) ||
            input.conflict && !grant.conflictKeys.some(key => key.id === input.conflict.keyId))
          throw Error('SQLite 来源预览或 PostgreSQL 原表页已失效，请重新预览');
        const profile = store.resolveConnection(input.connectionId);
        if (profile.dialect !== 'postgresql') throw Error('传输目标需要已保存的 PostgreSQL 连接');
        postgresSqliteImports.delete(document);
        sqliteImportGrant = grant;
        input = { ...input, profile, owner, connectionRevision: revision };
        break;
      }
      if (shuttingDown || !owner || !file || postgresImportPreparing.has(document) || file.token !== input.fileToken || file.revision !== revision || file.expires <= Date.now() ||
          ('format' in file.target ? file.target.format : undefined) !== input.format ||
          (['connectionId', 'database', 'table', 'tabId', 'pageToken'] as const).some(key => file.target[key] !== input[key]))
        throw Error('PostgreSQL 导入的原表页或源文件选择已失效');
      if ('workbookBatch' in file.target && file.target.workbookBatch && importBatchGrant?.token !== file.target.workbookBatch.token)
        throw Error('Excel 批次已失效，请重新选择工作簿');
      if (input.conflict && !file.conflictKeys.some(key => key.id === input.conflict.keyId))
        throw Error('PostgreSQL 未为原文件签发此匹配键，请重新选择文件');
      const profile = store.resolveConnection(input.connectionId);
      if (profile.dialect !== 'postgresql') throw Error('导入需要已保存的 PostgreSQL 连接');
      postgresImportFiles.delete(document);
      input = { ...input, profile, owner, source: file.source, connectionRevision: revision };
      break;
    }
    case 'postgres.table.export': {
      columnsMain.assertCapturedOwner(columns);
      const document = columns!.owner.document;
      const file = postgresExportFiles.get(document), owner = postgresTableOwners.get(document);
      if (shuttingDown || (!owner && input.format !== 'sql-backup-set') || !file || file.token !== input.fileToken || file.format !== input.format || file.expires <= Date.now())
        throw Error('PostgreSQL 导出的原表页或文件选择已失效');
      const profile = store.resolveConnection(input.connectionId);
      if (profile.dialect !== 'postgresql') throw Error('导出需要已保存的 PostgreSQL 连接');
      postgresExportFiles.delete(document);
      input = { ...input, profile, owner, filePath: file.path, connectionRevision: store.connectionRevision() };
      break;
    }
    case 'postgres.workbookExport':
    case 'mysql.workbookExport': {
      const profile = store.resolveConnection(input.connectionId);
      const matches = command === 'postgres.workbookExport' ? profile.dialect === 'postgresql' : ['mysql', 'mariadb'].includes(profile.dialect);
      if (shuttingDown || !matches) throw Error('工作簿导出需要可用的原数据库连接');
      const filePath = resolveFileToken(files, input.fileToken, 'export', 'xlsx');
      files.delete(input.fileToken);
      input = { ...input, profile, filePath, connectionRevision: tableFilteredExportRevision };
      break;
    }
    case 'postgres.query.export': {
      columnsMain.assertCapturedOwner(columns);
      const profile = store.resolveConnection(input.connectionId);
      if (shuttingDown || profile.dialect !== 'postgresql') throw Error('查询导出需要可用的 PostgreSQL 连接');
      const filePath = resolveFileToken(files, input.fileToken, 'export', queryExportFileFormat(input.format));
      files.delete(input.fileToken);
      input = { ...input, profile, filePath, connectionRevision: store.connectionRevision() };
      break;
    }
    case 'mysql.backup.database': {
      columnsMain.assertCapturedOwner(columns);
      const document = columns!.owner.document;
      const file = mysqlBackupFiles.get(document), tool = mysqlDumpTools.get(document);
      if (shuttingDown || !file || !tool || file.token !== input.fileToken || tool.token !== input.toolToken ||
        file.toolToken !== input.toolToken || file.connectionId !== input.connectionId || file.database !== input.database ||
        (file.format ?? 'sql') !== (input.format ?? 'sql') ||
        JSON.stringify(file.tableScope ?? null) !== JSON.stringify(input.tableScope ?? null) ||
        file.revision !== store.connectionRevision() || file.expires <= Date.now())
        throw Error('备份目标、来源或转储工具已变化，请重新选择');
      const profile = store.resolveConnection(input.connectionId);
      if (profile.dialect !== tool.tool.family) throw Error('请选择与工具匹配的数据库');
      mysqlBackupFiles.delete(document);
      input = { ...input, profile, tool: tool.tool, filePath: file.path, connectionRevision: file.revision };
      break;
    }
    case 'postgres.backup.database': {
      columnsMain.assertCapturedOwner(columns);
      const document = columns!.owner.document;
      const selected = postgresDatabaseBackupFiles.get(document), tool = postgresDumpTools.get(document);
      if (shuttingDown || !selected || !tool || tool.token !== input.toolToken || selected.token !== input.fileToken ||
          selected.toolToken !== input.toolToken || selected.connectionId !== input.connectionId || selected.database !== input.database ||
          selected.portable !== input.portable || selected.format !== input.format ||
          selected.content !== input.content || JSON.stringify(selected.schemas ?? null) !== JSON.stringify(input.schemas ?? null) ||
          JSON.stringify(selected.relations ?? null) !== JSON.stringify(input.relations ?? null) ||
          selected.revision !== store.connectionRevision() || selected.expires <= Date.now())
        throw Error('PostgreSQL 数据库备份的文件、工具或目标已变化，请重新选择');
      const profile = store.resolveConnection(input.connectionId);
      if (profile.dialect !== 'postgresql') throw Error('数据库备份需要已保存的 PostgreSQL 连接');
      postgresDatabaseBackupFiles.delete(document);
      input = { ...input, profile, tool: tool.tool, filePath: selected.path, connectionRevision: selected.revision };
      break;
    }
    case 'mysql.sqlFile.execute': {
      columnsMain.assertCapturedOwner(columns);
      const document = columns!.owner.document, file = mysqlSqlFileSources.get(document);
      if (shuttingDown || sqlFileInspections.has(document) || !file || file.token !== input.fileToken || file.expires <= Date.now() ||
        file.revision !== store.connectionRevision() || file.connectionId !== input.connectionId ||
        file.database !== input.database || file.encoding !== input.encoding)
        throw Error('SQL 文件、编码或目标已变化，请重新选择文件');
      const profile = store.resolveConnection(input.connectionId);
      if (profile.dialect !== 'mysql' && profile.dialect !== 'mariadb') throw Error('需要已保存的 MySQL 或 MariaDB 连接');
      mysqlSqlFileSources.delete(document);
      input = { ...input, profile, source: file.source, connectionRevision: file.revision };
      break;
    }
    case 'mysql.sqlFile.inspect':
    case 'postgres.sqlFile.inspect': {
      columnsMain.assertCapturedOwner(columns);
      const document = columns!.owner.document;
      const mysqlFile = command === 'mysql.sqlFile.inspect' ? mysqlSqlFileSources.get(document) : undefined;
      const file = command === 'mysql.sqlFile.inspect' ? mysqlFile : postgresSqlFileSources.get(document);
      if (!file || file.token !== input.fileToken || file.expires <= Date.now()) throw Error('SQL 文件选择已失效');
      if (sqlFileInspections.has(document)) throw Error('原窗口仍在检查 SQL 文件');
      return queryFileOperation(async () => {
        const job = { id: input.operationId, controller: new AbortController() };
        sqlFileInspections.set(document, job);
        const check = () => { job.controller.signal.throwIfAborted(); columnsMain.assertCapturedOwner(columns); };
        try {
          return mysqlFile ? await inspectMysqlRestoreSql(mysqlFile.source, mysqlFile.encoding, input, job.controller.signal, check) :
            await inspectPostgresRestoreSql(file.source, job.controller.signal, check);
        } finally { sqlFileInspections.delete(document); }
      });
    }
    case 'mysql.sqlFile.cancelInspection':
    case 'postgres.sqlFile.cancelInspection': {
      columnsMain.assertCapturedOwner(columns);
      const job = sqlFileInspections.get(columns!.owner.document);
      if (job && job.id === input.operationId) job.controller.abort();
      return;
    }
    case 'postgres.sqlFile.target': {
      columnsMain.assertCapturedOwner(columns);
      const document = columns!.owner.document, revision = store.connectionRevision();
      connectionConfig.assertAvailable(input.connectionId);
      const profile = store.resolveConnection(input.connectionId);
      if (shuttingDown || profile.dialect !== 'postgresql') throw Error('恢复预检需要可用的 PostgreSQL 连接');
      const pending: NonNullable<ReturnType<typeof postgresRestoreTargets.get>> = { ...input, revision };
      postgresRestoreTargets.set(document, pending);
      const { preview, stamp, serverStamp }: PostgresRestoreTargetFacts = await broker.request(command, { ...input, profile });
      columnsMain.assertCapturedOwner(columns);
      connectionConfig.assertAvailable(input.connectionId);
      if (shuttingDown || store.connectionRevision() !== revision || postgresRestoreTargets.get(document) !== pending)
        throw Error('PostgreSQL 恢复目标已变化，请重新核对');
      if (preview.issue) return preview;
      const token = randomUUID();
      pending.verified = { stamp, serverStamp, token, expires: Date.now() + 5 * 60_000 };
      return { ...preview, token };
    }
    case 'postgres.sqlFile.execute': {
      columnsMain.assertCapturedOwner(columns);
      const document = columns!.owner.document, selected = postgresRestoreTargets.get(document), verified = selected?.verified;
      if (!selected || !verified || verified.token !== input.targetToken || verified.expires <= Date.now() ||
          selected.revision !== store.connectionRevision() || selected.connectionId !== input.connectionId ||
          selected.database !== input.database || selected.newDatabase !== input.newDatabase)
        return { outcome: 'not-started', completed: 0, cancelled: false, failure: { reason: 'target-changed' } } satisfies PostgresSqlFileResult;
      const restoreTarget = { stamp: verified.stamp, serverStamp: verified.serverStamp };
      if (input.archive) {
        if (shuttingDown) throw Error('客户端正在退出，不能恢复 PostgreSQL 归档');
        const profile = store.resolveConnection(input.connectionId);
        if (profile.dialect !== 'postgresql') throw Error('归档恢复需要已保存的 PostgreSQL 连接');
        const { archive, ...target } = input;
        const archiveSource = postgresArchiveFiles.restoreSource(columns!, archive);
        input = { ...target, profile, archiveSource, restoreTarget, connectionRevision: selected.revision };
        break;
      }
      const file = postgresSqlFileSources.get(document);
      if (shuttingDown || sqlFileInspections.has(document) || !file || file.token !== input.fileToken || file.expires <= Date.now() ||
        file.revision !== store.connectionRevision() || file.connectionId !== input.connectionId ||
        file.database !== input.database || file.newDatabase !== input.newDatabase)
        throw Error('PostgreSQL SQL 文件或目标已变化，请重新选择文件');
      const profile = store.resolveConnection(input.connectionId);
      if (profile.dialect !== 'postgresql') throw Error('SQL 文件执行需要已保存的 PostgreSQL 连接');
      postgresSqlFileSources.delete(document);
      input = { ...input, profile, source: file.source, restoreTarget, connectionRevision: file.revision };
      break;
    }
    case 'table.exportFiltered':
      input = { ...input, filePath: resolveFileToken(files, input.fileToken, 'export', input.format), profile: store.resolveConnection(input.connectionId), connectionRevision: tableFilteredExportRevision }; break;
    case 'files.writeQuery': return queryFileOperation(() => writeSelectedQuery(input));
    case 'files.exportResultArchive': {
      if (shuttingDown) throw Error('客户端正在退出，不能导出结果包');
      const format = input.format ?? 'zip';
      const filePath = resolveFileToken(files, input.fileToken, 'export', format);
      files.delete(input.fileToken);
      if (extname(filePath).toLowerCase() !== '.' + format) throw Error(`请选择 .${format} 格式的目标文件`);
      input = { ...input, filePath };
      break;
    }
    case 'query.exportStream': if(input.format==='sql')columnsMain.assertCapturedOwner(columns);else input = { ...input, filePath: resolveFileToken(files,input.fileToken,'export',input.format==='csv-zip'?'zip':input.format) }; break;
    case 'excel.sheets':
    case 'excel.preview':
    case 'excel.import':
    case 'excel.export': input = { ...input, filePath: resolveFileToken(files, input.fileToken, command === 'excel.export' ? 'export' : 'import', 'xlsx') }; break;
    case 'files.inspectImport':
    case 'files.preview':
    case 'files.preflight':
    case 'files.import':
    case 'files.export':
    case 'files.exportResult': {
      if (command === 'files.preflight' && shuttingDown) throw Error('客户端正在退出，不能开始导入预检');
      if (command === 'files.exportResult' && input.format === 'sql') {
        columnsMain.assertCapturedOwner(columns);
        input = { ...input, filePath: resultSqlPreviews.consume(input, columns!.owner.document) }; break;
      }
      const expected = command === 'files.export' || command === 'files.exportResult' ? 'export' : 'import';
      // 已返回结果的 Excel 和标记格式只消费本窗口选择的具体格式令牌。
      const checkFormat = command === 'files.preflight' || command === 'files.inspectImport' || input.expectedSource ||
        (command === 'files.preview' || command === 'files.import') && ['xml', 'txt', 'xlsx'].includes(input.format) ||
        command === 'files.exportResult' && (input.format === 'xlsx' || !!dataFileText(input.format));
      if (input.batch || input.batchToken) {
        const batch = batchImportPath(command, input as Parameters<typeof batchImportPath>[1], columns);
        if (command === 'files.preflight') batchPreflightOwner = importBatchGrant;
        if (command === 'files.inspectImport' && input.format === 'xlsx') {
          const grant = importBatchGrant!, workbook = grant.workbooks!.get(input.fileToken)!;
          batchWorkbookSource = { grant, ...workbook.source };
        }
        const { batchToken, ...request } = input;
        input = { ...request, ...(command === 'files.preflight' ? { batchToken } : {}), ...batch };
      } else input = { ...input, filePath: resolveFileToken(files, input.fileToken, expected, checkFormat ? input.format : undefined) };
      break;
    }
  }
  const taskId: string | undefined = command !== 'query.cancel' ? input.taskId : undefined;
  const startedAt = new Date().toISOString(); const start = Date.now();
  if (taskId) {
    if ((transferApply || structureSyncApply || crossStructureApply) && store.tasks().some(task => task.id === taskId)) throw Error('任务编号已使用，请重新发起操作');
    if (tasks.has(taskId)||completionTasks.has(taskId)||savedQueryPages?.owns(taskId)||historyPages?.owns(taskId)||(typeof historyDelete!=='undefined'&&historyDelete?.owns(taskId))) throw new Error('任务编号已使用，请重新发起操作');
    const task: TaskRecord = { id: taskId, kind: command, status: 'running', progress: 0, message: tableValueOptionsRead ? '正在读取服务器不同值' : command === 'query.databaseSwitch' ? '正在切换默认数据库' : '正在执行', startedAt };
    tasks.set(taskId, task); store.saveTask(task);
    if (tableValueOptionsRead) tableValueOptionsAdmitted = true;
  }
  const session = sessions.get(input.sessionId);
  const querySessionOwner = command === 'sessions.open' ? columns : undefined;
  const querySessionRevision = querySessionOwner ? store.connectionRevision() : undefined;
  // 实际分析与当前语句均等待Engine报告真正发送的SQL；历史不能把ANALYZE误记成裸DML。
  const currentStatement = command === 'query.analyze' || command === 'postgres.analyze' || (command === 'query.execute' || command === 'query.executeParameterized') && input.currentStatement !== undefined;
  const history: HistoryEntry | undefined = (command === 'query.execute' || command === 'query.executeParameterized' || command === 'query.exportStream' || command === 'query.analyze' || command === 'postgres.analyze') && session ? { id: randomUUID(), connectionId: session.connectionId, databaseContext:{state:'unknown'}, sql: currentStatement ? '' : input.sql, startedAt, elapsedMs: 0, success: false } : undefined;
  const pendingHistory = history ? { entry: history, currentStatement, executionSqlReceived: !currentStatement } : undefined;
  if(pendingHistory&&taskId)pendingQueryHistory.set(taskId,pendingHistory);
  const preparing: { cancelled: boolean; failure?: string; connectionIds?: string[] } = { cancelled: false, connectionIds: command === 'schema.compare' || dataTransfer ? [input.source.connectionId, input.target.connectionId] : structureSyncApply ? [input.target.connectionId] : requestConnectionId ? [requestConnectionId] : [] }; if (taskId) preparingTasks.set(taskId, preparing);
  let releaseTarget: (() => void) | undefined;
  let filteredExportLease: TableFilteredExportMainLease | undefined;
  let sqliteImportSpool: Awaited<ReturnType<typeof createSqlitePostgresSpool>> | undefined;
  let sqliteMysqlRequest: SqliteMysqlTransferPreviewInput | undefined;
  let sentToEngine = false;
  let writeTraceOwner: { operationId: string; trace?: import('../shared/tableWriteTrace').TableWriteTrace } | undefined;
  const previewConnectionRevision = command === 'table.preview' ? store.connectionRevision() : 0;
  const focusedTableEdit = mysqlFocusedEdit ? 'query:' + JSON.stringify(mysqlFocusedEdit) :
    (command === 'table.preview' || command === 'table.apply') ? input.searchRecordRef : undefined;
  if (focusedTableEdit) columnsMain.assertCapturedOwner(columns);
  const focusedTableOwner = focusedTableEdit ? columns!.owner.document : undefined;
  try {
    if (command === 'postgres.table.import') postgresImportTaskOwners.set(taskId!, columns!);
    if (sqliteImportGrant) {
      const { target, snapshot, revision, owner } = sqliteImportGrant;
      preparing.connectionIds?.push(target.source.connectionId);
      const check = () => {
        columnsMain.assertCapturedOwner(columns);
        connectionConfig.assertAvailable(target.source.connectionId);
        connectionConfig.assertAvailable(target.connectionId);
        if (preparing.cancelled || preparing.failure || shuttingDown || store.connectionRevision() !== revision ||
            postgresTableOwners.get(columns!.owner.document) !== owner)
          throw Error(preparing.failure ?? 'SQLite 来源复核已取消或连接变化，尚未写入 PostgreSQL');
      };
      check();
      sqliteImportSpool = await createSqlitePostgresSpool();
      const verified: SqlitePostgresPreview = await broker.request('sqlite.tableTransfer.postgresSnapshot', {
        source: target.source, taskId, assertCurrent: check, write: sqliteImportSpool.write,
      });
      check();
      if (verified.schemaKey !== snapshot.schemaKey || verified.sha256 !== snapshot.sha256 ||
          verified.bytes !== snapshot.bytes || verified.records !== snapshot.records)
        throw Error('SQLite 来源在预览后已变化，请重新预览；尚未写入 PostgreSQL');
      await sqliteImportSpool.close();
      check();
      const source: PostgresSqliteImportSource = { sqliteSnapshot: true, options: sqlitePostgresImportOptions,
        path: sqliteImportSpool.path, header: snapshot.header, bytes: snapshot.bytes, sha256: snapshot.sha256, records: snapshot.records };
      input = { ...input, source };
    }
    if ((command === 'postgres.sqlFile.execute' || command === 'postgres.backup.database' || command === 'mysql.sqlFile.execute' || command === 'mysql.backup.database') || command === 'postgres.table.export' && input.format === 'sql-backup-set') sqlFileTaskOwners.set(taskId!, columns!);
    if (command === 'sqliteDraftFiles.restore') sqliteEditLease = sqliteEdits.begin(taskId!, columns!, sqlitePage!.check);
    if (sqliteApplySource) {
      sqliteClaim = sqliteEdits.claim(columns!, input.previewId);
      const counts = sqliteClaim.counts, write = sqliteWriteOperation = sqliteWrites.begin(taskId!, sqliteClaim.target, counts.insert + counts.update + counts.delete);
      sqliteEditLease = sqliteEdits.begin(taskId!, columns!, sqliteClaim.check);
      input = { ...input, operationId: write.operationId, assertCurrent: sqliteClaim.check, recordWriteFact: write.record };
    }
    if (tableFilteredExport) filteredExportLease = tableFilteredExports.begin(taskId!, columns!, assertTableFilteredExportCurrent);
    if(command==='query.exportStream'&&input.format==='sql')input={...input,filePath:queryInsertExports.begin(input,columns)};
    if (command === 'query.exportStream' || command === 'files.export' || command === 'files.exportResult' || command === 'files.exportResultArchive' || command === 'excel.export' || command === 'postgres.query.export' || command === 'postgres.table.export' || command === 'postgres.backup.database' || command === 'mysql.backup.database' || tableFilteredExport) releaseTarget = await exportReservations.acquire(input.filePath);
    if (command === 'files.exportResultArchive') {
      await assertSqliteExportDestination(input.filePath, store.connections());
      if (shuttingDown) throw Error('客户端正在退出，不能导出结果包');
    }
    if (command === 'query.exportStream' && input.format === 'xlsx') {
      await assertSqliteExportDestination(input.filePath, store.connections());
      if (shuttingDown || !session || sessions.get(input.sessionId) !== session) throw Error('查询的原会话已变化，请重新打开导出窗口');
    }
    if (networkWorkbookExport || command === 'postgres.query.export' || command === 'postgres.table.export' || command === 'postgres.backup.database' || command === 'mysql.backup.database') {
      await assertSqliteExportDestination(input.filePath, store.connections());
      columnsMain.assertCapturedOwner(columns);
      if (shuttingDown || tableValueOptionsClosing.has(requestConnectionId) || input.connectionRevision !== store.connectionRevision())
        throw Error('导出的原连接已变化，请重新选择');
    }
    if (command === 'postgres.sqlFile.execute' || command === 'mysql.sqlFile.execute') {
      columnsMain.assertCapturedOwner(columns);
      if (shuttingDown || input.connectionRevision !== store.connectionRevision()) throw Error('SQL 文件执行的目标连接已变化');
    }
    if (preparing.failure) throw new Error(preparing.failure);
    // 文件路径归一化期间的取消在主进程捕获，不能丢失后继续发送用户 SQL。
    if (preparing.cancelled) throw new Error('任务在准备阶段已取消，尚未发送用户 SQL；原目标文件保持不变');
    connectionConfig.assertAvailable(requestConnectionId);
    // 原会话等待准备时已关闭或替换则零投递；已发送后的确认仍归原task，不重放USE。
    if (command === 'query.databaseSwitch') {
      if (shuttingDown) throw Error(queryDatabaseSwitchMessages.shuttingDown);
      if (sessions.get(input.sessionId) !== databaseSwitchSession) throw Error(queryDatabaseSwitchMessages.sessionMissing);
    }
    if(command==='query.exportStream'&&input.format==='sql')queryInsertExports.assert(input.taskId);
    if (command === 'files.exportResult' && input.format === 'sql') columnsMain.assertCapturedOwner(columns);
  // 新建表在第一次等待前消费主进程能力；目的和修订仍由引擎独立核验。
  if (command === 'schema.databaseDefaultEncoding.apply' || command === 'schema.tableCreate.apply' || command === 'schema.tableCopyData.apply') structureTokens.delete(input.previewToken);
    if (command === 'table.apply') {
      if (focusedTableEdit) columnsMain.assertCapturedOwner(columns);
      const binding = tableApplyReceipts.prepare(input.taskId, input.previewId, { connectionId: input.connectionId, connectionRevision: store.connectionRevision(), database: input.database, table: input.table }, input.changes, focusedTableEdit, focusedTableOwner);
      const linked = { ...tasks.get(input.taskId)!, tableApplyReceiptId: binding.operationId };
      store.saveTask(linked); tasks.set(input.taskId, linked);
      input = { ...input, tableApplyBinding: binding };
      if (input.includeWriteTrace) {
        writeTraceOwner = { operationId: binding.operationId };
        tableWriteTraces.set(input.taskId, writeTraceOwner);
      }
    }
    // 令牌目标只来自可信引擎输出；修订在投递前同步读取，客户端不能注入或覆盖。
    if (structureCommand && command !== structurePrefix + 'release') input = { ...input, connectionRevision: store.connectionRevision() };
    if (columnRequest) columnsMain.beforeSend(columnRequest, input.connectionRevision);
    if (checkRequest) tableChecksMain.beforeSend(checkRequest, input.connectionRevision);
    if (command === 'files.exportColumns' || command === 'files.export' && input.csvSelection) input = { ...input, connectionRevision: store.connectionRevision() };
    if (command.startsWith('mysql.dataTransfer.')) {
      columnsMain.assertCapturedOwner(columns);
      input = { ...input, owner: networkCompareOwner(columns!), connectionRevision: store.connectionRevision() };
      const document = columns!.owner.document;
      if (command === 'mysql.dataTransfer.crossRelease' && sqliteMysqlTransfers.get(document)?.previewId === input.previewId)
        sqliteMysqlTransfers.delete(document);
      if (command === 'mysql.dataTransfer.crossRelease') crossEngineSyncPreviews.release(document, input.previewId);
      if (dataTransfer) {
        connectionConfig.assertAvailable(input.source.connectionId); connectionConfig.assertAvailable(input.target.connectionId);
        const sourceProfile = store.resolveConnection(input.source.connectionId), targetProfile = store.resolveConnection(input.target.connectionId);
        if (sqliteMysqlTransfer && (sourceProfile.dialect !== 'sqlite' || targetProfile.dialect !== 'mysql' && targetProfile.dialect !== 'mariadb'))
          throw Error('需要已保存的 SQLite 来源连接和 MySQL／MariaDB 目标连接');
        input = sqliteMysqlTransfer ? { ...input, targetProfile } : { ...input, sourceProfile, targetProfile };
        if (crossStructureBatchApply && taskId) {
          const reverse = input.direction === 'mysql-to-postgres';
          const mysql = reverse ? sourceProfile : targetProfile, postgres = reverse ? targetProfile : sourceProfile;
          if (postgres.dialect !== 'postgresql' || mysql.dialect !== 'mysql' && mysql.dialect !== 'mariadb')
            throw Error('缺少可信的跨库结构同步连接');
          const receipt = createCrossEngineStructureReceipt(input as CrossEngineStructureBatchApplyInput, sourceProfile.name,
            { connection: targetProfile.name, database: input.target.database, dialect: reverse ? 'postgresql' : mysql.dialect });
          const task = { ...tasks.get(taskId)!, structureSyncReceipt: receipt, message: structureSyncReceiptZh.pending };
          store.saveTask(task); tasks.set(taskId, task);
          structureSyncTargets.set(taskId, targetProfile.id);
        }
        if (transferApply && taskId) {
          if (!sqliteMysqlTransfer && (sourceProfile.dialect === 'sqlite' || targetProfile.dialect === 'sqlite'))
            throw Error('双端数据传输需要 MySQL、MariaDB 或 PostgreSQL 连接');
          const syncReceipt = command === 'mysql.dataTransfer.crossApply' ? crossEngineSyncPreviews.claim(document, input, input.connectionRevision) : undefined;
          if (syncReceipt) {
            const task = { ...tasks.get(taskId)!, dataSyncReceipt: syncReceipt, message: dataSyncReceiptMessage(syncReceipt) };
            store.saveTask(task); tasks.set(taskId, task);
            input = { ...input, syncReceiptBound: true };
          } else registerDataTransferReceipt(tasks.get(taskId)!, command === 'mysql.dataTransfer.apply' ? 'mysql-family' : 'cross-engine',
            { connection: sourceProfile.name, database: input.source.database, dialect: sourceProfile.dialect },
            { connection: targetProfile.name, database: input.target.database, dialect: targetProfile.dialect });
          if (!syncReceipt && (command === 'mysql.dataTransfer.apply' || command === 'mysql.dataTransfer.crossApply' && sourceProfile.dialect === 'postgresql' &&
              (targetProfile.dialect === 'mysql' || targetProfile.dialect === 'mariadb')))
            mysqlTransferScopes.set(taskId, { previewId: input.previewId, source: input.source, target: input.target });
        }
        if (sqliteMysqlTransfer) {
          const previous = sqliteMysqlTransfers.get(document);
          if (sqliteMysqlApply && (!previous || previous.previewId !== input.previewId ||
              previous.expires <= Date.now() || previous.revision !== input.connectionRevision ||
              previous.request.source.connectionId !== input.source.connectionId ||
              previous.request.target.connectionId !== input.target.connectionId || previous.request.target.database !== input.target.database))
            throw Error('SQLite 数据传输预览已失效，请重新预览');
          if (previous) {
            sqliteMysqlTransfers.delete(document);
            if (sqliteMysqlPreview) await broker.request('mysql.dataTransfer.crossRelease', { previewId: previous.previewId, owner: input.owner });
          }
          const source = sqliteMysqlApply ? previous!.request.source : input.source as SqliteMysqlTransferPreviewInput['source'];
          if (sqliteMysqlPreview) {
            const { owner, connectionRevision, targetProfile, ...request } = input;
            sqliteMysqlRequest = request;
          }
          // SQLite 文件仅由本地连接打开。网络进程只获得原文档本次任务的私有快照与证据。
          const check = () => {
            columnsMain.assertCapturedOwner(columns);
            connectionConfig.assertAvailable(source.connectionId);
            connectionConfig.assertAvailable(input.target.connectionId);
            if (preparing.cancelled || preparing.failure || shuttingDown || store.connectionRevision() !== input.connectionRevision)
              throw Error(preparing.failure ?? 'SQLite 数据传输已取消或连接已变化');
          };
          check();
          sqliteImportSpool = await createSqlitePostgresSpool();
          const { connectionId, table, mode, filters } = source;
          const verified: SqlitePostgresPreview = await broker.request('sqlite.tableTransfer.postgresSnapshot', {
            source: { connectionId, table, mode, filters }, taskId, assertCurrent: check, write: sqliteImportSpool.write,
          });
          await sqliteImportSpool.close();
          check();
          const { schemaKey, header, bytes, sha256, records } = verified;
          if (sqliteMysqlApply && (previous!.schemaKey !== schemaKey || previous!.sha256 !== sha256))
            throw Error('SQLite 来源在预览后已变化，请重新预览；尚未写入目标表');
          const snapshot: SqliteMysqlSnapshot = { sqliteSnapshot: true, options: sqlitePostgresImportOptions, path: sqliteImportSpool.path,
            schemaKey, header, bytes, sha256, records };
          input = { ...input, snapshot };
        }
      }
    }
    if (command.startsWith('schema.compare')) {
      columnsMain.assertCapturedOwner(columns);
      const exportState = mysqlStructureScriptExports.get(columns!.owner.document);
      if (exportState) exportState.invalidated = true;
      input = { ...input, connectionRevision: store.connectionRevision(), owner: networkCompareOwner(columns!) };
      if (structureSyncApply && taskId) {
        connectionConfig.assertAvailable(input.target.connectionId);
        const target = store.connections().find(profile => profile.id === input.target.connectionId);
        if (!target || target.dialect !== 'mysql' && target.dialect !== 'mariadb') throw Error('结构同步需要已保存的 MySQL 或 MariaDB 目标连接');
        const batch = command === 'schema.compareBatchApply';
        const receipt = structureSyncReceiptSchema.parse({
          mode: batch ? 'batch' : 'single', planned: batch ? input.plans.length : 1, outcome: 'pending', tables: [],
          target: { connection: target.name, dialect: target.dialect, database: input.target.database, ...(batch ? {} : { table: input.target.table }) },
        });
        const task = { ...tasks.get(taskId)!, structureSyncReceipt: receipt, message: structureSyncReceiptZh.pending };
        store.saveTask(task); tasks.set(taskId, task);
        structureSyncTargets.set(taskId, target.id);
      }
      if (command === 'schema.compare') { connectionConfig.assertAvailable(input.source.connectionId); connectionConfig.assertAvailable(input.target.connectionId); }
    }
    if (taskId) preparingTasks.delete(taskId);
    filteredExportLease?.beforeSend();
    sqliteEditLease?.beforeSend(); sqlitePreview?.check();
    if (tableFilteredExport) tableFilteredExportSubmitted = true;
    if (command === 'query.objectDefinition') columns!.objectDefinitionPublication!();
    if (mysqlQuerySource) assertMysqlQuerySource();
    if (querySessionOwner) columnsMain.assertCapturedOwner(querySessionOwner);
    if (command === 'sessions.close' && session?.postgres) session.postgres.closing = true;
    sentToEngine = true;
    let result = command==='search.savedQueries'?await savedQuerySearches.start(input):command==='search.savedQueriesContinue'?await savedQuerySearches.next(input):await broker.request(command, input);
    if (sqliteImportSpool) {
      try { await sqliteImportSpool.dispose(); }
      catch { result = { ...result, message: [result.message, 'SQLite 临时快照清理未确认'].filter(Boolean).join('；') }; }
      sqliteImportSpool = undefined;
    }
    if (structureSyncApply && taskId) finishStructureSyncTask(taskId, 'lost');
    if (crossStructureBatchApply && taskId) {
      const task = tasks.get(taskId), receipt = task?.structureSyncReceipt;
      const batch = result as CrossEngineStructureBatchResult;
      const indexes = (input as CrossEngineStructureBatchApplyInput).selections.map(selection => selection.tableIndex).sort((a, b) => a - b);
      if (!Array.isArray(batch.tables) || batch.tables.length !== indexes.length || batch.tables.some((row, index) => row.tableIndex !== indexes[index]))
        throw Error('批量结构同步回执与原表清单不符，请重新比较目标表');
      if (task && receipt) updateStructureSyncTask(task, settleCrossEngineStructureReceipt(receipt, batch));
    }
    if (crossTransferCompare || crossTransferDetail) {
      try {
        columnsMain.assertCapturedOwner(columns);
        if (crossTransferCompare) {
          connectionConfig.assertAvailable(input.source.connectionId);
          connectionConfig.assertAvailable(input.target.connectionId);
        }
        if (shuttingDown || store.connectionRevision() !== input.connectionRevision) throw Error('核对期间连接已变化，请重新核对');
        if (command === 'mysql.dataTransfer.crossCompareStructure') {
          const reportId = crossEngineStructureReports.capture(columns!.owner.document, input.connectionRevision, {
            source: { connection: input.sourceProfile.name, dialect: input.sourceProfile.dialect, database: input.source.database },
            target: { connection: input.targetProfile.name, dialect: input.targetProfile.dialect, database: input.target.database },
          }, result);
          result = { ...result, reportId };
        }
      } catch (reason) {
        const snapshotId = crossTransferCompare ? result.snapshotId : input.snapshotId;
        if (snapshotId) await broker.request('mysql.dataTransfer.crossCompareRelease', { snapshotId, owner: input.owner }).catch(() => undefined);
        throw reason;
      }
    }
    if (command === 'mysql.dataTransfer.crossPreview' || sqliteMysqlPreview) {
      try {
        columnsMain.assertCapturedOwner(columns);
        if (shuttingDown || store.connectionRevision() !== input.connectionRevision) throw Error('传输连接已变化，请重新预览');
        if (crossSyncPreview) {
          const sync = input as CrossEngineSyncPreviewInput;
          crossEngineSyncPreviews.capture(columns!.owner.document, sync, input.connectionRevision, result,
            { connection: input.sourceProfile.name, database: sync.source.database, dialect: input.sourceProfile.dialect },
            { connection: input.targetProfile.name, database: sync.target.database, dialect: input.targetProfile.dialect });
        }
        if (sqliteMysqlRequest) sqliteMysqlTransfers.set(columns!.owner.document, { previewId: result.previewId, request: sqliteMysqlRequest,
          revision: input.connectionRevision, expires: Date.parse(result.expiresAt), schemaKey: input.snapshot.schemaKey, sha256: input.snapshot.sha256 });
      } catch (reason) {
        await broker.request('mysql.dataTransfer.crossRelease', { previewId: result.previewId, owner: input.owner }).catch(() => undefined);
        throw reason;
      }
    }
    if (transferApply && taskId) {
      const task = tasks.get(taskId), receipt = task?.dataTransferReceipt, sync = task?.dataSyncReceipt;
      if (receipt) publishDataTransferReceipt(taskId, finishDataTransferReceipt(receipt, result));
      if (sync?.source) {
        const outcome = crossEngineSyncReceiptOutcome(sync, result);
        publishCrossEngineSyncReceipt(taskId, sync, outcome);
        if (result.status === 'committed' && outcome !== 'committed') result = { status: 'unknown', message: '同步回执与原预览不一致，请核对目标数据' };
      }
    }
    if (batchWorkbookSource) {
      columnsMain.assertCapturedOwner(columns);
      if (batchWorkbookSource.grant !== importBatchGrant || store.connectionRevision() !== batchWorkbookSource.grant.revision)
        throw Error(importBatchInvalid);
      const source = (result as { source: { sha256: string; bytes: number } }).source;
      if (source.sha256 !== batchWorkbookSource.sha256 || source.bytes !== batchWorkbookSource.bytes)
        throw Error('工作簿在读取目录后已变化，请重新选择');
    }
    if (batchPreflightOwner && importBatchGrant === batchPreflightOwner && store.connectionRevision() === batchPreflightOwner.revision) {
      columnsMain.assertCapturedOwner(columns);
      const report = result as FileImportPreflightReport;
      const latest = batchPreflightOwner.preflights.get(input.fileToken);
      if (latest?.taskId === input.taskId && report.complete && report.issueCount === 0 && report.checkedRecords > 0 &&
          report.checkedRecords === report.validRecords && report.sourceFingerprint === input.expectedSource.sha256 &&
          report.sourceBytes === input.expectedSource.bytes) {
        batchPreflightOwner.preflights.set(input.fileToken, { taskId: input.taskId, key: batchPreflightKey(input),
          schema: report.schemaFingerprint, records: report.validRecords });
      }
    }
    if (publishMonitor) result = publishMonitor(result);
    assertRolesPublication?.();
    if (command === 'query.objectDefinition') columns!.objectDefinitionPublication!(result);
    if (command === 'sqliteDraftFiles.restore') try { sqliteEditLease!.check(); } catch (reason) { await sqliteEdits.rejectRestored(result).catch(() => {}); throw reason; }
    if (sqlitePage) result = command === 'sqliteDraftFiles.restore' ? await sqlitePage.acceptRestored(result) : await sqlitePage.accept(result);
    if (sqlitePreview) result = await sqlitePreview.accept(result);
    if (sqliteClaim) {
      result = sqliteWrites.outcome(taskId!, result);
      await sqliteEditLease?.release(); sqliteClaim.finish(result.outcome);
      const priorStatus = tasks.get(taskId!)?.status;
      // 展示通道可能已随窗口关闭；原事务事实仍须通过本次响应交付，不能诱发重复提交。
      try { taskEvent({ taskId: taskId!, status: result.outcome === 'committed' ? 'completed' : priorStatus === 'cancelled' ? 'cancelled' : 'failed', progress: result.outcome === 'committed' ? 100 : 0, message: result.message }); }
      catch { result = { ...result, cleanupWarning: true }; }
    }
    // 专用回包必须确认实际库及原任务；错误ACK不能进入通用completed分支。
    if (command === 'query.databaseSwitch') {
      try { assertQueryDatabaseSwitchOutput(result, input); }
      catch (error) {
        // 引擎事件先于Promise回包到达时，错误回执仍须撤销原任务的completed展示。
        if (taskId && ['running', 'completed'].includes(tasks.get(taskId)?.status ?? '')) taskEvent({ taskId, status: 'failed', progress: 100, message: queryDatabaseSwitchMessages.unconfirmed });
        throw error;
      }
    }
    if (filteredExportLease) result = await filteredExportLease.settle(result);
    if (incomingReferenceRead && (shuttingDown || incomingReferenceRevision !== store.connectionRevision())) throw Error('连接配置或客户端状态已变化，请重新打开子记录');
    if (mysqlQuerySourceRead) assertMysqlQuerySource();
    if (tableStatisticsRead && (shuttingDown || tableStatisticsRevision !== store.connectionRevision())) throw Error('连接配置或客户端状态已变化，请重新统计表数据');
    if (routineInvocationRead) {
      columnsMain.assertCapturedOwner(columns); connectionConfig.assertAvailable(requestConnectionId);
      if (shuttingDown || routineInvocationRevision !== store.connectionRevision()) throw Error(routineInvocationMessages.stale);
    }
    if (tableValueOptionsRead) { assertTableValueOptionsPublication(); columns!.tableValueOptionsPublication = assertTableValueOptionsPublication; }
    if (checkRequest && (command === 'schema.tableChecks.get' || command === 'schema.tableChecks.preview')) {
      try { tableChecksMain.publish(checkRequest, result); } catch (error) { await tableChecksMain.rejectReply(checkRequest, error); }
    }
    if (columnRequest && (command === 'schema.columns.get' || command === 'schema.columns.preview')) {
      try { columnsMain.publish(columnRequest, result); }
      catch (error) { await columnsMain.rejectReply(columnRequest, error); }
    }
    if ((structurePurpose === 'tableCreate' || structurePurpose === 'databaseDefaultEncoding') && (command === structurePrefix + 'get' || command === structurePrefix + 'preview') && store.connectionRevision() !== input.connectionRevision) {
      await broker.request(structurePurpose === 'tableCreate' ? 'schema.tableCreate.release' : 'schema.databaseDefaultEncoding.release', command === structurePrefix + 'get' ? { snapshotId: result.snapshotId } : { previewToken: result.previewToken });
      throw Error(tableCreateMessages.stale);
    }
    if (command === 'table.preview' && previewConnectionRevision !== store.connectionRevision()) throw Error('连接配置自预览开始后已变化，请重新预览');
    if (command === 'table.preview') {
      if (focusedTableEdit) columnsMain.assertCapturedOwner(columns);
      return { ...result, ...tableApplyReceipts.preview({ connectionId: input.connectionId, connectionRevision: store.connectionRevision(), database: input.database, table: input.table }, input.changes, result, focusedTableEdit, focusedTableOwner) };
    }
    if (structurePurpose === 'databaseDrop' && (command === structurePrefix + 'get' || command === structurePrefix + 'preview')) publishDatabaseDrop(input, result, columns!);
    if (structurePurpose !== 'columns' && structurePurpose !== 'tableChecks' && structurePurpose !== 'databaseDrop' && (command === structurePrefix + 'get' || command === structurePrefix + 'preview')) {
      const token = command === structurePrefix + 'get' ? result.snapshotId : result.previewToken;
      if (structurePurpose === 'databaseDefaultEncoding' && (typeof token !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(token) || structureTokens.has(token))) throw Error('数据库默认编码返回了无效或重复能力，原有预览保持不变');
      if (structureTokens.size >= 128) {
        if (structurePurpose === 'databaseDefaultEncoding') await broker.request('schema.databaseDefaultEncoding.release', command === structurePrefix + 'get' ? { snapshotId: result.snapshotId } : { previewToken: result.previewToken });
        throw new Error('结构令牌缓存已达上限，请关闭旧预览后重试');
      }
      structureTokens.set(token, { purpose: structurePurpose!, connectionId: result.target.connectionId, expires: Date.parse(result.expiresAt), kind: command === structurePrefix + 'get' ? 'snapshot' : 'preview', ...(command === structurePrefix + 'preview' ? { snapshotId: input.snapshotId } : {}) });
    }
    if (command === structurePrefix + 'release') {
      if (input.snapshotId) for (const [token, value] of structureTokens) if (value.purpose === structurePurpose && (token === input.snapshotId || value.snapshotId === input.snapshotId)) structureTokens.delete(token);
      if (input.previewToken) structureTokens.delete(input.previewToken);
    }
    if (command === 'sessions.open') {
      const entry: NonNullable<typeof session> = { connectionId: input.connectionId };
      if (querySessionOwner) {
        try {
          columnsMain.assertCapturedOwner(querySessionOwner);
          connectionConfig.assertAvailable(input.connectionId);
          if (shuttingDown || querySessionRevision !== store.connectionRevision()) throw Error('查询会话的原窗口或连接已变化');
        } catch (reason) {
          await broker.request('sessions.close', { sessionId: result.sessionId });
          throw reason;
        }
        const profile = store.connections().find(profile => profile.id === input.connectionId);
        if (profile?.dialect === 'sqlite') entry.sqliteOwner = querySessionOwner;
        else if (profile?.dialect === 'postgresql') entry.postgres = { owner: querySessionOwner, database: input.database || profile.database || 'postgres', closing: false };
        else entry.mysqlOwner = querySessionOwner;
      }
      sessions.set(result.sessionId, entry);
    }
    if (command === 'sessions.close') sessions.delete(input.sessionId);
    if (command === 'table.apply' && !tableApplyReceipts.confirmed(taskId!)) throw Error('未收到可信提交确认，结果未知；请查看提交记录，不要重复执行原批次');
    // 查询可带首错停止前的完整结果返回；响应成功不代表整份脚本执行成功。
    const queryFailure = command === 'query.execute' || command === 'query.executeParameterized' || command === 'postgres.analyze' ? result?.failure : undefined;
    const terminalStatus = taskId ? tasks.get(taskId)?.status : undefined;
    if (tableFilteredExport && taskId && result.fileCommitted === true) taskEvent({ taskId, status: 'completed', progress: 100, rows: result.rows, message: sqliteFileExport ? sqliteTableExportMessages.completed : networkWorkbookExport ? '工作簿已保存' : tableFilteredExportText.summaryCompleted });
    else if (taskId && queryFailure && (terminalStatus === 'running' || terminalStatus === 'completed')) taskEvent({ taskId, status: 'failed', progress: 100, message: queryFailure.message });
    else if (taskId && command!=='search.dataStart' && terminalStatus === 'running') taskEvent({ taskId, status: 'completed', progress: 100, message: tableValueOptionsRead ? '服务器不同值读取完成' : command === 'query.databaseSwitch' ? '默认数据库已确认' : '执行完成' });
    if (history && pendingHistory?.executionSqlReceived) persistAuxiliary(() => store.addHistory({ ...history, elapsedMs: Date.now() - start, success: !queryFailure, ...(queryFailure ? { error: persistedQueryError(command, queryFailure.message) } : {}) }));
    return command === 'table.apply' ? { ...result, ...tableApplyReceipts.finish(taskId!),
      ...(writeTraceOwner?.trace ? { writeTrace: writeTraceOwner.trace, writeOutcome: 'committed' } : {}) } : result;
  } catch (error) {
    if (command === 'sessions.close' && session?.postgres) session.postgres.closing = false;
    if (sqliteClaim && taskId) {
      let fact = tasks.get(taskId)?.sqliteWrite;
      if (fact && !fact.commitAcknowledged && sentToEngine && fact.phase !== 'rolled-back') {
        try { sqliteWriteOperation?.record({ ...fact, phase: 'unknown', commitAcknowledged: false, rollbackAcknowledged: false }); } catch { /* 内存保留原事实；本地落盘异常不能触发重放。 */ }
        fact = tasks.get(taskId)?.sqliteWrite;
      }
      if (fact) {
        const outcome: SqliteTableEditOutcome = { operationId: fact.operationId, target: { ...fact.target }, outcome: fact.commitAcknowledged ? 'committed' : fact.rollbackAcknowledged ? 'rolled-back' : !sentToEngine ? 'not-sent' : 'unknown', counts: { ...sqliteClaim.counts }, fact, message: sqliteWriteFactMessage(fact), cleanupWarning: true };
        sqliteClaim.finish(outcome.outcome);
        try { taskEvent({ taskId, status: fact.commitAcknowledged ? 'completed' : 'failed', progress: fact.commitAcknowledged ? 100 : 0, message: outcome.message }); } catch { /* 原回执优先，展示失败仅保留现有cleanupWarning。 */ }
        return outcome;
      }
    }
    if (filteredExportLease) try { await filteredExportLease.failed(error); } catch (failure) { error = failure; }
    if (command === 'table.apply' && taskId && !sentToEngine) tableApplyReceipts.notDispatched(taskId);
    if (command === 'table.apply' && taskId && tableApplyReceipts.confirmed(taskId)) {
      const confirmed = tableApplyReceipts.confirmed(taskId)!; tableApplyReceipts.cleanupFailed(taskId);
      taskEvent({ taskId, status: 'completed', progress: 100, message: '服务器已确认目标事务提交，后续收尾异常；请查看提交记录' });
      return { affectedRows: confirmed.evidence.serverReportedRows, cleanupWarning: true, ...tableApplyReceipts.finish(taskId),
        ...(writeTraceOwner?.trace ? { writeTrace: writeTraceOwner.trace, writeOutcome: 'committed' } : {}) };
    }
    const message = command === 'postgres.table.import' ? 'PostgreSQL 导入未确认提交，请在原窗口核对回执' :
      (command === 'postgres.query.export' || command === 'postgres.table.export') ? (preparing.cancelled ? 'PostgreSQL 导出已取消' : 'PostgreSQL 导出未正常完成，请核对所选文件') :
      error instanceof Error ? error.message : '操作失败';
    if (transferApply && taskId) {
      const task = tasks.get(taskId), receipt = task?.dataTransferReceipt, sync = task?.dataSyncReceipt;
      if (receipt) publishDataTransferReceipt(taskId, sentToEngine ? interruptedDataTransferReceipt(receipt) : { ...receipt, outcome: 'not-sent' }, preparing.cancelled);
      if (sync?.source) publishCrossEngineSyncReceipt(taskId, sync, sentToEngine ? 'unknown' : 'not-sent');
    }
    if ((structureSyncApply || crossStructureBatchApply) && taskId) finishStructureSyncTask(taskId, sentToEngine ? 'lost' : 'not-sent', preparing.cancelled);
    if (taskId && tasks.get(taskId)?.status === 'running') taskEvent({ taskId, status: preparing.cancelled || error instanceof SavedQuerySearchCancelled ? 'cancelled' : 'failed', progress: 0, message, ...(structureCommand ? { [structurePurpose === 'tableCreate' ? 'tableCreate' : structurePurpose === 'tableCopyData' ? 'tableCopyData' : structurePurpose === 'tableCopyStructure' ? 'tableCopyStructure' : structurePurpose === 'databaseDrop' ? 'databaseDrop' : structurePurpose === 'databaseDefaultEncoding' ? 'databaseDefaultEncoding' : structurePurpose === 'databaseCreate' ? 'databaseCreate' : structurePurpose === 'tableRename' ? 'tableRename' : structurePurpose === 'tableAutoIncrement' ? 'tableAutoIncrement' : structurePurpose === 'tableDefaultEncoding' ? 'tableDefaultEncoding' : structurePurpose === 'tableDrop' ? 'tableDrop' : structurePurpose === 'tableTruncate' ? 'tableTruncate' : structurePurpose === 'tableChecks' ? 'tableChecks' : structurePurpose === 'tableComment' ? 'tableComment' : structurePurpose === 'indexes' ? 'indexPatch' : structurePurpose === 'foreignKeys' ? 'foreignKeyPatch' : 'columnPatch']: { phase: 'connecting' as const, ddlSubmitted: sentToEngine && command === structurePrefix + 'apply', ddlCompleted: false, definitionVerified: false, outcome: sentToEngine && command === structurePrefix + 'apply' ? 'unknown' as const : 'not-sent' as const, ...structureProgress.get(taskId), ...(structurePurpose === 'tableChecks' ? tableChecksFailureProgress(sentToEngine && command === structurePrefix + 'apply', structureProgress.get(taskId)) : {}) } } : {}), ...(command === 'query.exportStream' ? { queryExport: { phase: 'preparing' as const, statementsCompleted: 0, rowsWritten: 0, bytesWritten: 0, fileCommitted: false, ...exportProgress.get(taskId), sqlMayHaveExecuted: sentToEngine, transactionKnown: false } } : {}) });
    if (history && pendingHistory?.executionSqlReceived) persistAuxiliary(() => store.addHistory({ ...history, elapsedMs: Date.now() - start, error: persistedQueryError(command, message) }));
    if (command === 'table.apply' && taskId && writeTraceOwner?.trace) {
      // 回包内保留原错误，只有显式请求 SQL 历史的调用方接收。任务仍沿原失败路径结算。
      return { affectedRows: 0, applyError: message, writeTrace: writeTraceOwner.trace, writeOutcome: tableApplyReceipts.outcome(taskId) };
    }
    if (sqliteImportGrant && !sentToEngine)
      return { outcome: 'notSent', affected: 0, message: error instanceof Error ? error.message : 'SQLite 来源复核失败，尚未写入 PostgreSQL' };
    throw error;
  } finally {
    if (sqliteImportSpool) await sqliteImportSpool.dispose().catch(() => console.error('SQLite 临时快照清理未确认'));
    if (taskId && transferApply) mysqlTransferScopes.delete(taskId); if (taskId && (structureSyncApply || crossStructureBatchApply)) structureSyncTargets.delete(taskId); if (taskId && writeTraceOwner && tableWriteTraces.get(taskId) === writeTraceOwner) tableWriteTraces.delete(taskId); if (sqliteEditLease) await sqliteEditLease.release(); if (sqliteClaim && !sentToEngine) await broker.request('sqlite.tableEdit.release', { previewId: input.previewId }).catch(() => {}); if (filteredExportLease) await filteredExportLease.release(); if (command === 'table.apply' && taskId) tableApplyReceipts.finish(taskId); if (command === structurePrefix + 'apply') structureTokens.delete(input.previewToken); if (taskId) { pendingQueryHistory.delete(taskId); preparingTasks.delete(taskId); exportProgress.delete(taskId); structureProgress.delete(taskId); if (command === 'postgres.table.import') postgresImportTaskOwners.delete(taskId); if ((command === 'postgres.sqlFile.execute' || command === 'postgres.backup.database' || command === 'mysql.sqlFile.execute' || command === 'mysql.backup.database') || command === 'postgres.table.export' && input.format === 'sql-backup-set') sqlFileTaskOwners.delete(taskId); } if(command==='query.exportStream'&&input.format==='sql')queryInsertExports.finish(input.taskId); if (sqliteDestinationRecovery) void sqliteDestinationRecovery.then(() => releaseTarget?.(), () => { /* 恢复失败不释放原路径占用，等待客户端退出后人工核对。 */ }); else releaseTarget?.(); }
}

/** 菜单模板只接纳固定命令，执行资格由当前文档的准确修订决定。 */
function createMenu(): void {
  applicationMenu = new ApplicationMenu(process.platform, {
    replace: template => Menu.setApplicationMenu(Menu.buildFromTemplate(template)),
    available: () => !shuttingDown && !!window && !window.isDestroyed() && !window.webContents.isDestroyed() && isApplicationMenuDocument(window.webContents.getURL(), rendererURL),
    send: invocation => window?.webContents.send('dbark:command', invocation)
  });
}

/** 创建启用沙箱与上下文隔离的窗口，限制导航并等待页面就绪后显示。 */
async function createWindow(): Promise<void> {
  window = new BrowserWindow({ width: 1440, height: 920, minWidth: 1024, minHeight: 680, show: false, backgroundColor: '#101319', title: productName, icon: app.isPackaged ? join(process.resourcesPath, 'icon.png') : join(__dirname, '../../build/icon.png'), webPreferences: { preload: join(__dirname, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, spellcheck: false } });
  columnsMain.trackWindow(window);
  // 重导航立即撤销旧菜单闭包，不能等待新页面初始化后再覆盖旧可用状态。
  window.webContents.on('did-start-navigation', details => {
    if (details.isMainFrame && !details.isSameDocument) {
      applicationMenu?.invalidate();
      gridRangePngTarget = undefined;
    }
  });
  window.webContents.on('render-process-gone', () => applicationMenu?.invalidate());
  window.webContents.on('destroyed', () => applicationMenu?.invalidate());
  // 不同主文档不能继承已经开始的打开操作；旧 Promise 仍等真实完成才释放队列。
  window.webContents.on('did-start-navigation', details => { if (details.isMainFrame && !details.isSameDocument) externalObjectUris.suspend(); });
  window.webContents.on('render-process-gone', () => externalObjectUris.suspend());
  window.webContents.on('destroyed', () => externalObjectUris.suspend());
  // 文档换代后精确释放未应用预览，并撤销原在途任务；不依赖旧renderer继续存活。
  window.webContents.on('did-start-navigation', details => { if (details.isMainFrame && !details.isSameDocument) resultInserts.observe(); });
  window.webContents.on('did-navigate', () => resultInserts.observe());
  window.webContents.on('render-process-gone', () => resultInserts.observe());
  window.webContents.on('destroyed', () => resultInserts.observe());
  window.webContents.on('did-start-navigation', details => { if (details.isMainFrame && !details.isSameDocument) filteredUpdates.observe(); });
  window.webContents.on('did-navigate', () => filteredUpdates.observe());
  window.webContents.on('render-process-gone', () => filteredUpdates.observe());
  window.webContents.on('destroyed', () => filteredUpdates.observe());
  window.webContents.on('did-start-navigation', details => { if (details.isMainFrame && !details.isSameDocument) filteredDeletes.observe(); });
  window.webContents.on('did-navigate', () => filteredDeletes.observe());
  window.webContents.on('render-process-gone', () => filteredDeletes.observe());
  window.webContents.on('destroyed', () => filteredDeletes.observe());
  // 主文档换代立即撤销尚未确认的暂存发布，不依赖旧renderer继续发送取消。
  window.webContents.on('did-start-navigation',details=>{if(details.isMainFrame&&!details.isSameDocument)queryInsertExports.invalidateAll();});
  window.webContents.on('did-navigate',()=>queryInsertExports.invalidateAll());
  window.webContents.on('render-process-gone',()=>queryInsertExports.invalidateAll());
  window.webContents.on('destroyed',()=>queryInsertExports.invalidateAll());
  // 导航仅取消文件来源的在途意图，私有重启授权仍属于保存的查询文档。
  window.webContents.on('did-start-navigation', details => { if (details.isMainFrame && !details.isSameDocument) queryFileSources.invalidate(); });
  window.webContents.on('did-navigate', () => queryFileSources.invalidate());
  window.webContents.on('render-process-gone', () => queryFileSources.invalidate());
  window.webContents.on('destroyed', () => queryFileSources.invalidate());
  window.webContents.on('did-start-navigation', details => { if (details.isMainFrame && !details.isSameDocument) savedQueryExternal.orphan(); });
  window.webContents.on('render-process-gone', () => savedQueryExternal.orphan());
  window.webContents.on('destroyed', () => savedQueryExternal.orphan());
  window.webContents.on('did-start-navigation',details=>{if(details.isMainFrame&&!details.isSameDocument)invalidateTablePresetSources();});
  window.webContents.on('did-navigate',invalidateTablePresetSources);
  window.webContents.on('did-start-navigation', details => { if (details.isMainFrame && !details.isSameDocument) importBatchGrant = undefined; });
  window.webContents.on('render-process-gone',invalidateTablePresetSources);
  window.webContents.on('destroyed',invalidateTablePresetSources);
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event, url) => { if (url !== rendererURL) event.preventDefault(); });
  window.webContents.session.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
  window.webContents.session.setPermissionCheckHandler(() => false);
  window.once('ready-to-show', () => window?.show());
  window.on('close', event => { if (!shutdownComplete) { event.preventDefault(); app.quit(); } });
  window.on('closed', () => { applicationMenu?.invalidate(); window = undefined; resultSqlPreviews.clear(); files.clear(); sqliteFiles.clear(); importBatchGrant = undefined; gridRangePngTarget = undefined; });
  await window.loadURL(rendererURL);
}

/** 关闭前提示仍在执行的任务，退出后不得留下数据库执行进程。 */
app.on('before-quit', event => {
  if (shutdownComplete) return;
  event.preventDefault();
  if (shuttingDown) return;
  shuttingDown = true;
  applicationMenu?.invalidate();
  void (async () => {
    if ((hasPendingEdits || savedQueryExternal?.hasSession() || [...tasks.values()].some(t => t.status === 'running')) && window) {
      const answer = await dialog.showMessageBox(window, { type: 'warning', title: '仍有待完成的工作', message: '退出会放弃尚未提交的表格修改、断开数据库连接并回滚未提交事务。已提交的操作不会撤销。', ...(savedQueryExternal?.hasSession() ? { detail: savedQueryExternalZh.exit } : {}), buttons: ['继续工作','退出客户端'], defaultId: 0, cancelId: 0 });
      if (answer.response === 0) { shuttingDown = false; window?.webContents.send('dbark:object-uri-pending'); window?.webContents.send('dbark:menu', 'refresh-command-state'); return; }
    }
    // 先让界面把防抖队列里的最新编辑落盘，再关闭配置库。
    if (rendererHasSettings && window && !window.isDestroyed()) {
      await Promise.race([new Promise<void>((resolve, reject) => { stateFlushed = { resolve, reject }; window!.webContents.send('dbark:menu', 'persist-state'); }), new Promise((_, reject) => setTimeout(() => reject(new Error('工作台未能及时保存状态')), 3000))]);
      stateFlushed = undefined;
    }
    await savedQuerySearches?.close();await savedQueryPages?.close();await historyPages?.close();await historyDelete?.close();await Promise.allSettled([...localSearchOperations]);
    await cancelFileImportPreflights();
    await cancelSqliteNetworkCreates();
    sqliteCopyTask?.abort.abort();
    postgresArchiveFiles.cancelAll();
    for (const job of sqlFileInspections.values()) job.controller.abort();
    await Promise.allSettled([...queryFileOperations]);
    await closeSqliteDatabaseCopies();
    await closeSqliteDatabaseCreates();
    await sqliteTableImports.drain();
    await sqliteObjects.drain();
    await sqliteTableMaintenance.drain();
    await sqliteTableRename.drain();
    await sqliteTableRebuild.drain();
    await sqliteColumns.drain();
    await sqliteIndexes.drain();
    await sqliteTableCreates.drain();
    await resultInserts.drain();
    await filteredUpdates.drain();
    await filteredDeletes.drain();
    await broker?.close();
    tableApplyReceipts?.interrupt();
    for (const task of tasks.values()) if (task.status === 'running') {
      const committed = task.kind === 'table.apply' && tableApplyReceipts?.confirmed(task.id);
      persistAuxiliary(() => store.saveTask({ ...task, status: committed ? 'completed' : 'cancelled', finishedAt: new Date().toISOString(), message: committed ? '服务器已确认目标事务提交；请查看提交记录' : '客户端已退出，请核对操作结果' }));
    }
    store?.close(); externalObjectUris.close(); shutdownComplete = true; app.quit();
  })().catch(async error => {
    stateFlushed = undefined;
    const answer = await dialog.showMessageBox({ type: 'error', title: '退出前保存或收尾失败', message: error instanceof Error ? error.message : String(error), detail: '返回工作台可排查后重试。强制退出会终止本地执行进程并放弃未保存配置，不能确认远端操作已停止，也不能撤销已提交操作。', buttons: ['返回工作台','强制退出客户端'], defaultId: 0, cancelId: 0 });
    if (answer.response === 1) {
      await savedQuerySearches?.close();await savedQueryPages?.close();await historyPages?.close();await historyDelete?.close();await Promise.allSettled([...localSearchOperations]);
      await cancelFileImportPreflights();
      await cancelSqliteNetworkCreates();
      sqliteCopyTask?.abort.abort();
      postgresArchiveFiles.cancelAll();
      for (const job of sqlFileInspections.values()) job.controller.abort();
      await Promise.allSettled([...queryFileOperations]);
      try { await closeSqliteDatabaseCopies(); await closeSqliteDatabaseCreates(); }
      catch (failure) { shuttingDown = false; window?.webContents.send('dbark:object-uri-pending'); window?.webContents.send('dbark:menu', 'refresh-command-state'); dialog.showErrorBox('强制退出失败', failure instanceof Error ? failure.message : 'SQLite新建文件资源尚未确认释放'); return; }
      await sqliteTableImports.drain();
      await sqliteObjects.drain();
      await sqliteTableMaintenance.drain();
      await sqliteTableRename.drain();
      await sqliteTableRebuild.drain();
      await sqliteColumns.drain();
      await sqliteIndexes.drain();
      await sqliteTableCreates.drain();
      try { await broker?.forceClose(); } catch (failure) { shuttingDown = false; window?.webContents.send('dbark:object-uri-pending'); window?.webContents.send('dbark:menu', 'refresh-command-state'); dialog.showErrorBox('强制退出失败', failure instanceof Error ? failure.message : '数据库执行进程未能终止'); return; }
      try { store?.close(); } catch { /* 用户已明确选择退出，避免退出状态永久锁死。 */ }
      externalObjectUris.close(); shutdownComplete = true; app.quit();
    } else { shuttingDown = false; window?.webContents.send('dbark:object-uri-pending'); window?.webContents.send('dbark:menu', 'refresh-command-state'); }
  });
});
app.on('window-all-closed', () => app.quit());

/** 进程退出使所有尚未投递的准备请求失效，迟到的文件检查不能启动新进程继续写入。 */
function engineExited(): void {
  networkSyncTarget = undefined;
  networkBatchSyncTarget = undefined;
  resultInserts.engineExited();
  filteredUpdates.engineExited();
  filteredDeletes.engineExited();
  tableApplyReceipts?.interrupt();
  // 本地保存查询的匹配线程独立于数据库工具进程，不能被数据库进程退出误判为失败。
  for (const preparing of preparingTasks.values()) if (!preparing.connectionIds?.some(id => broker.isSqliteConnection(id))) preparing.failure = '数据库进程已退出，准备任务已停止；尚未发送用户 SQL，原目标文件保持不变';
  for (const id of sessions.keys()) if (!broker.isSqliteSession(id)) sessions.delete(id);
  structureTokens.clear();
  for (const task of tasks.values()) if (task.status === 'running'&&!task.kind.startsWith('search.savedQueries')&&!broker.isSqliteTask(task.id)) {
    const preparing = preparingTasks.has(task.id);
    if (task.kind.startsWith('table.filteredDelete.')) {
      const last = filteredDeleteProgress.get(task.id), applying = task.kind === 'table.filteredDelete.apply' && !preparing;
      const committed = !!last?.commitAcknowledged, rolledBack = !!last?.rollbackAcknowledged && !!last.transactionProtected;
      const progress: TableFilteredDeleteProgress = { phase: 'finished', rows: 0, totalRows: 0, snapshotBytes: 0, commitAcknowledged: false, rollbackAcknowledged: false, transactionProtected: false, ...last, dmlMayHaveBeenSent: !!last?.dmlMayHaveBeenSent || applying, commitMayHaveBeenSent: !!last?.commitMayHaveBeenSent || applying && !committed && !rolledBack, outcome: committed ? 'committed' : rolledBack ? 'rolled-back' : applying ? 'unknown' : 'not-sent' };
      taskEvent({ taskId: task.id, status: committed ? 'completed' : 'failed', progress: task.progress, message: committed ? '数据库进程退出前已确认删除提交，请勿重复执行' : '数据库进程已退出，完整旧值快照失效；请核对目标，原批次未自动重放', tableFilteredDelete: progress });
      continue;
    }
    if (task.kind.startsWith('table.filteredUpdate.')) {
      const last = filteredUpdateProgress.get(task.id), applying = task.kind === 'table.filteredUpdate.apply' && !preparing;
      const committed = !!last?.commitAcknowledged, rolledBack = !!last?.rollbackAcknowledged && !!last.transactionProtected;
      const progress: TableFilteredUpdateProgress = { phase: 'finished', rows: 0, totalRows: 0, snapshotBytes: 0, commitAcknowledged: false, rollbackAcknowledged: false, transactionProtected: false, ...last, dmlMayHaveBeenSent: !!last?.dmlMayHaveBeenSent || applying, commitMayHaveBeenSent: !!last?.commitMayHaveBeenSent || applying && !committed && !rolledBack, outcome: committed ? 'committed' : rolledBack ? 'rolled-back' : applying ? 'unknown' : 'not-sent' };
      taskEvent({ taskId: task.id, status: committed ? 'completed' : 'failed', progress: task.progress, message: committed ? '数据库进程退出前已确认填充提交，请勿重复执行' : '数据库进程已退出，完整旧值快照失效；请核对目标，原批次未自动重放', tableFilteredUpdate: progress });
      continue;
    }
    if (task.kind.startsWith('result.insert')) {
      const last = resultInsertProgress.get(task.id), sent = task.kind === 'result.insertApply' && !preparing;
      const progress: ResultInsertProgress = { phase: 'finished', rows: 0, totalRows: 0, dmlMayHaveBeenSent: sent, commitMayHaveBeenSent: sent, commitAcknowledged: false, rollbackAcknowledged: false, transactionProtected: false, ...last, outcome: last?.commitAcknowledged ? 'committed' : last?.rollbackAcknowledged && last.transactionProtected ? 'rolled-back' : sent ? 'unknown' : 'not-sent' };
      taskEvent({ taskId: task.id, status: progress.commitAcknowledged ? 'completed' : 'failed', progress: task.progress, message: progress.commitAcknowledged ? '数据库进程退出前已确认提交，请勿重复插入' : '数据库进程已退出，请核对目标表；原批次未自动重放', resultInsert: progress });
      continue;
    }
    if (task.kind.startsWith('schema.databaseDrop.') || task.kind.startsWith('schema.tableCreate.') || task.kind.startsWith('schema.tableCopyData.') || task.kind.startsWith('schema.tableCopyStructure.') || task.kind.startsWith('schema.databaseDefaultEncoding.') || task.kind.startsWith('schema.databaseCreate.') || task.kind.startsWith('schema.tableRename.') || task.kind.startsWith('schema.tableAutoIncrement.') || task.kind.startsWith('schema.tableDefaultEncoding.') || task.kind.startsWith('schema.tableDrop.') || task.kind.startsWith('schema.tableTruncate.') || task.kind.startsWith('schema.tableChecks.') || task.kind.startsWith('schema.tableComment.') || task.kind.startsWith('schema.columns.') || task.kind.startsWith('schema.indexes.') || task.kind.startsWith('schema.foreignKeys.')) {
      const last = structureProgress.get(task.id), possiblySent = !preparing && (task.kind === 'schema.databaseDrop.apply' || task.kind === 'schema.tableCreate.apply' || task.kind === 'schema.tableCopyData.apply' || task.kind === 'schema.tableCopyStructure.apply' || task.kind === 'schema.databaseDefaultEncoding.apply' || task.kind === 'schema.databaseCreate.apply' || task.kind === 'schema.tableRename.apply' || task.kind === 'schema.tableAutoIncrement.apply' || task.kind === 'schema.tableDefaultEncoding.apply' || task.kind === 'schema.tableDrop.apply' || task.kind === 'schema.tableTruncate.apply' || task.kind === 'schema.tableChecks.apply' || task.kind === 'schema.tableComment.apply' || task.kind === 'schema.columns.apply' || task.kind === 'schema.indexes.apply' || task.kind === 'schema.foreignKeys.apply');
      const progress: TableColumnApplyProgress = { ...last, phase: last?.phase ?? 'connecting', ddlSubmitted: Boolean(last?.ddlSubmitted || possiblySent), ddlCompleted: last?.ddlCompleted ?? false, definitionVerified: last?.definitionVerified ?? false, outcome: task.kind.startsWith('schema.tableCopyData.') ? ((last as import('../shared/tableCopyData').TableCopyDataProgress)?.dataCompleted ? 'succeeded' : last?.ddlSubmitted || possiblySent ? 'unknown' : 'not-sent') : last?.ddlCompleted ? 'succeeded' : possiblySent ? 'unknown' : 'not-sent' };
      taskEvent({ taskId: task.id, status: 'failed', progress: task.progress, message: '数据库进程已退出，结构操作不会自动重放，请核对最新定义', ...(task.kind.startsWith('schema.databaseDrop.') ? { databaseDrop: progress } : task.kind.startsWith('schema.tableCreate.') ? { tableCreate: progress } : task.kind.startsWith('schema.tableCopyData.') ? { tableCopyData: progress } : task.kind.startsWith('schema.tableCopyStructure.') ? { tableCopyStructure: progress } : task.kind.startsWith('schema.databaseDefaultEncoding.') ? { databaseDefaultEncoding: progress } : task.kind.startsWith('schema.databaseCreate.') ? { databaseCreate: progress } : task.kind.startsWith('schema.tableRename.') ? { tableRename: progress } : task.kind.startsWith('schema.tableAutoIncrement.') ? { tableAutoIncrement: progress } : task.kind.startsWith('schema.tableDefaultEncoding.') ? { tableDefaultEncoding: progress } : task.kind.startsWith('schema.tableDrop.') ? { tableDrop: progress } : task.kind.startsWith('schema.tableTruncate.') ? { tableTruncate: progress } : task.kind.startsWith('schema.tableChecks.') ? { tableChecks: progress } : task.kind.startsWith('schema.tableComment.') ? { tableComment: progress } : task.kind.startsWith('schema.indexes.') ? { indexPatch: progress } : task.kind.startsWith('schema.foreignKeys.') ? { foreignKeyPatch: progress } : { columnPatch: progress }) });
      continue;
    }
    taskEvent({ taskId: task.id, status: 'failed', progress: task.progress, message: '数据库进程已退出，请核对操作结果并重新连接', ...(task.kind === 'query.exportStream' ? { queryExport: { phase: 'executing' as const, statementsCompleted: 0, rowsWritten: 0, bytesWritten: 0, fileCommitted: false, ...exportProgress.get(task.id), ...(preparing ? { phase: 'preparing' as const } : {}), sqlMayHaveExecuted: !preparing, transactionKnown: false } } : {}) });
  }
}

const objectUriLaunch = captureObjectUriLaunch(process.argv, process.defaultApp === true);
if (!app.requestSingleInstanceLock(objectUriLaunch)) { shutdownComplete = true; app.quit(); }
else {
  // macOS 事件必须在 whenReady 前同步订阅，冷启动的链接才能进入等待握手的队列。
  app.on('open-url', (event, url) => { event.preventDefault(); externalObjectUris.receiveUrl(url); });
  receiveObjectUriLaunch(externalObjectUris, objectUriLaunch);
  app.on('second-instance', (_event, _argv, _workingDirectory, additionalData) => {
    receiveObjectUriLaunch(externalObjectUris, additionalData);
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  void app.whenReady().then(async () => {
    app.setName(productName);
    const wasm = app.isPackaged ? join(process.resourcesPath, 'sql-wasm.wasm') : require.resolve('sql.js/dist/sql-wasm.wasm');
    store = await LocalStore.open(join(app.getPath('userData'), 'dbark.sqlite'), wasm, { available: () => safeStorage.isEncryptionAvailable(), encrypt: value => safeStorage.encryptString(value).toString('base64'), decrypt: value => safeStorage.decryptString(Buffer.from(value, 'base64')) });
    tableApplyReceipts = new TableApplyReceipts(store, () => persistAuxiliary(() => { throw Error('提交记录保存失败'); }));
    broker = new EngineBroker(engineTaskEvent, () => { postgresRecordMatchPreviews.clear(); engineExited(); }, id => store.connections().find(profile => profile.id === id), ids => {
      if (window && !window.isDestroyed()) window.webContents.send('dbark:connections-opened', ids);
    });
    connectionConfig = new ConnectionConfigManager(store, broker, {
      /** 主进程会话与尚未投递的长任务也必须为空；真实引擎继续检查建连、事务和独立任务。 */
      assertIdle: ids => {
        if (shuttingDown || !rendererSettingsCurrent || [...sessions.values()].some(session => ids.includes(session.connectionId)) || [...preparingTasks.values()].some(task => task.connectionIds?.some(id => ids.includes(id)))) throw new Error(connectionReplacementText.active);
      },
      revokeFiles: ids => {
        revokeConnectionFiles(ids, files);
        sqliteFiles.revokeConnections(ids);
        for (const [token, value] of structureTokens) if (ids.includes(value.connectionId)) structureTokens.delete(token);
      },
    });
    externalSqlEditor = new ExternalSqlEditor(store, async platform => {
      if (!window) throw Error(externalSqlEditorZh.invalid);
      const result = await dialog.showOpenDialog(window, {
        title: externalSqlEditorZh.picker, properties: ['openFile'],
        filters: [{ name: externalSqlEditorZh.title, extensions: [platform === 'darwin' ? 'app' : 'exe'] }],
      });
      return result.canceled ? undefined : result.filePaths[0];
    });
    savedQueryExternal = new SavedQueryExternalEdit({
      temp: app.getPath('temp'), read: source => savedQuerySearches.readText(source).query,
      recovery: () => store.savedQueryExternalRecovery(),
      saveRecovery: (record, check) => store.saveSavedQueryExternalRecovery(record, check),
      update: (record, sql, check) => store.updateSavedQueryExternal(record, sql, check),
      prepare: () => externalSqlEditor.prepare(),
    });
    queryFileSources = new QueryFileSources({ store, report: taskEvent, reserve: path => exportReservations.acquire(path), prepareEditor: () => externalSqlEditor.prepare(), handoff: async (action, path) => {
      if (action === 'open') return (await shell.openPath(path)) === '';
      shell.showItemInFolder(path);
      return true;
    }, choose: async (mode, name) => {
      if (!window) throw Error('文件选择窗口已关闭');
      const filters = [{ name: 'SQL文件', extensions: ['sql'] }];
      if (mode === 'open') { const result = await dialog.showOpenDialog(window, { title: '打开SQL文件', properties: ['openFile'], filters }); return result.canceled ? undefined : result.filePaths[0]; }
      const result = await dialog.showSaveDialog(window, { title: '另存SQL文件', defaultPath: name ?? '查询.sql', filters }); return result.canceled ? undefined : result.filePath;
    } });
    connectionTransfer = new ConnectionTransfer(store, Date.now, undefined, connectionConfig);
    transferProfileFiles = new DataTransferProfileFiles(store);
    compareProfileFiles = new DataCompareProfileFiles(store);
    tableDraftFiles = new TableDraftFiles({ reserve: path => exportReservations.acquire(path), choose: async mode => {
      const ownerWindow = window;
      if (!ownerWindow) throw Error('表格草稿所属窗口已关闭');
      const filters = [{ name: productName + ' 表格草稿（包含原始数据）', extensions: ['dbark-draft'] }];
      if (mode === 'open') { const selected = await dialog.showOpenDialog(ownerWindow, { title: '打开表格草稿', properties: ['openFile'], filters }); return selected.canceled ? undefined : selected.filePaths[0]; }
      const selected = await dialog.showSaveDialog(ownerWindow, { title: '保存表格草稿', defaultPath: '表格草稿.dbark-draft', filters }); return selected.canceled ? undefined : selected.filePath;
    } });
    sqliteDraftFiles = new SqliteTableDraftFiles({ reserve: path => exportReservations.acquire(path), validateDestination: path => assertSqliteExportDestination(path, store.connections()), choose: async mode => {
      const ownerWindow = window; if (!ownerWindow) throw Error('SQLite草稿所属窗口已关闭');
      const filters = [{ name: productName + ' SQLite草稿（含完整原始数据）', extensions: ['sqlite-draft'] }];
      if (mode === 'open') { const selected = await dialog.showOpenDialog(ownerWindow, { title: '打开SQLite草稿', properties: ['openFile'], filters }); return selected.canceled ? undefined : selected.filePaths[0]; }
      const selected = await dialog.showSaveDialog(ownerWindow, { title: '保存SQLite草稿', defaultPath: 'SQLite草稿.sqlite-draft', filters }); return selected.canceled ? undefined : selected.filePath;
    } });
    postgresDraftFiles = new BoundedDraftFiles({
      reserve: path => exportReservations.acquire(path),
      validateDestination: path => {
        if (!path.toLowerCase().endsWith('.pg-draft')) throw Error('请使用 .pg-draft 文件扩展名');
        return assertSqliteExportDestination(path, store.connections());
      },
      choose: async mode => {
        const ownerWindow = window;
        if (!ownerWindow) throw Error('PostgreSQL 草稿所属窗口已关闭');
        const filters = [{ name: productName + ' PostgreSQL 草稿', extensions: ['pg-draft'] }];
        if (mode === 'open') {
          const result = await dialog.showOpenDialog(ownerWindow, { title: '打开 PostgreSQL 草稿', properties: ['openFile'], filters });
          return result.canceled ? undefined : result.filePaths[0];
        }
        const result = await dialog.showSaveDialog(ownerWindow, { title: '保存 PostgreSQL 草稿', defaultPath: 'PostgreSQL草稿.pg-draft', filters });
        return result.canceled ? undefined : result.filePath;
      },
    }, { bytes: postgresDraftBytes, encode: encodePostgresDraft, decode: decodePostgresDraft });
    explainSnapshotFiles = new ExplainSnapshotFiles({ reserve: path => exportReservations.acquire(path), choose: async mode => {
      const ownerWindow = window;
      if (!ownerWindow) throw Error(explainSnapshotZh.stale);
      const filters = [{ name: productName + ' 执行计划快照', extensions: ['json'] }];
      if (mode === 'open') {
        const selected = await dialog.showOpenDialog(ownerWindow, { title: explainSnapshotZh.choose, properties: ['openFile'], filters });
        return selected.canceled ? undefined : selected.filePaths[0];
      }
      const selected = await dialog.showSaveDialog(ownerWindow, { title: explainSnapshotZh.save, defaultPath: explainSnapshotZh.defaultName, filters });
      return selected.canceled ? undefined : selected.filePath;
    } });
    queryResultSnapshotFiles = new QueryResultSnapshotFiles({ reserve: path => exportReservations.acquire(path), choose: async mode => {
      const ownerWindow = window;
      if (!ownerWindow) throw Error(queryResultSnapshotFileMessages.stale);
      const filters = [{ name: queryResultSnapshotFileMessages.fileType, extensions: ['json'] }];
      if (mode === 'open') {
        const selected = await dialog.showOpenDialog(ownerWindow, { title: queryResultSnapshotFileMessages.choose, properties: ['openFile'], filters });
        return selected.canceled ? undefined : selected.filePaths[0];
      }
      const selected = await dialog.showSaveDialog(ownerWindow, { title: queryResultSnapshotFileMessages.save, defaultPath: queryResultSnapshotFileMessages.defaultName, filters });
      return selected.canceled ? undefined : selected.filePath;
    } });
    snippetTransfers = new SnippetTransfers(store, { choose: async mode => {
      if (!window) throw Error(snippetTransferZh.stale);
      const filters = [{ name: 'SQL片段 JSON', extensions: ['json'] }];
      if (mode === 'import') { const selected = await dialog.showOpenDialog(window, { title: snippetTransferZh.import, properties: ['openFile'], filters }); return selected.canceled ? undefined : selected.filePaths[0]; }
      const selected = await dialog.showSaveDialog(window, { title: snippetTransferZh.export, defaultPath: 'SQL片段.json', filters }); return selected.canceled ? undefined : selected.filePath;
    } });
    savedQuerySearches=new SavedQuerySearches(store,join(__dirname,'savedQuerySearchWorker.cjs'),taskEvent);
    savedQueryPages=new SavedQueryPages(store,join(__dirname,'savedQuerySearchWorker.cjs'));
    historyPages=new HistoryPages(store,join(__dirname,'savedQuerySearchWorker.cjs'));
    historyDelete = new HistoryDelete(store, join(__dirname, 'savedQuerySearchWorker.cjs'), { assert: owner => columnsMain.assertCapturedOwner(owner), same: (left, right) => columnsMain.sharesDocumentOwner(left, right), shuttingDown: () => shuttingDown });
    ipcMain.handle('dbark:request', async (event, payload: unknown) => {
      let columns: MainInvocation | undefined;
      let tableReadRevision: number | undefined;
      let databaseEncodingCommand: DatabaseEncodingOwnerCommand | undefined, databaseEncodingResult: unknown;
      try {
        if (!window || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame || event.senderFrame?.url !== rendererURL) throw new Error('不允许的请求来源');
        if (!payload || typeof payload !== 'object' || !('command' in payload) || !('input' in payload) || typeof payload.command !== 'string') throw new Error('请求格式无效');
        const fileCancel = Boolean(payload.command === 'query.cancel' && payload.input && typeof payload.input === 'object' && 'taskId' in payload.input && typeof payload.input.taskId === 'string' && tasks.get(payload.input.taskId)?.kind.startsWith('queryFileSources.'));
        const profileFileRequest = payload.command.startsWith('dataTransferProfileFiles.') || payload.command.startsWith('dataCompareProfileFiles.');
        if (payload.command.startsWith('externalSqlEditor.') || profileFileRequest) columns = columnsMain.capture(event);
        if (payload.command === 'dataCompare.report.save' || payload.command === 'dataCompare.crossEngineReport.save' || payload.command === 'structureCompare.report.save' ||
            payload.command === 'structureCompare.report.open' || payload.command === 'structureCompare.crossEngineReport.save' || payload.command === 'dataSync.exportSqlReview') columns = columnsMain.capture(event);
        if (payload.command.startsWith('queries.external')) columns = columnsMain.capture(event);
        const sqliteImportRequest = payload.command.startsWith('sqlite.tableImport.') || payload.command.startsWith('sqlite.importSource.') || payload.command === 'query.cancel' && !!payload.input && typeof payload.input === 'object' && 'taskId' in payload.input && typeof payload.input.taskId === 'string' && (!!tasks.get(payload.input.taskId)?.kind.startsWith('sqlite.tableImport.') || tasks.get(payload.input.taskId)?.kind === 'sqlite.importSource.inspect') && sqliteTableImports.owns(payload.input.taskId);
        if (sqliteImportRequest) columns = columnsMain.capture(event);
        const sqliteObjectsRequest = payload.command.startsWith('sqlite.objects.') || payload.command === 'query.cancel' && !!payload.input && typeof payload.input === 'object' && 'taskId' in payload.input && typeof payload.input.taskId === 'string' && !!tasks.get(payload.input.taskId)?.kind.startsWith('sqlite.objects.') && sqliteObjects.owns(payload.input.taskId);
        if (sqliteObjectsRequest) columns = columnsMain.capture(event);
        const sqliteTableMaintenanceRequest = payload.command.startsWith('sqlite.tableMaintenance.') || payload.command === 'query.cancel' && !!payload.input && typeof payload.input === 'object' && 'taskId' in payload.input && typeof payload.input.taskId === 'string' && !!tasks.get(payload.input.taskId)?.kind.startsWith('sqlite.tableMaintenance.') && sqliteTableMaintenance.owns(payload.input.taskId);
        if (sqliteTableMaintenanceRequest) columns = columnsMain.capture(event);
        const sqliteTableRenameRequest = payload.command.startsWith('sqlite.tableRename.') || payload.command === 'query.cancel' && !!payload.input && typeof payload.input === 'object' && 'taskId' in payload.input && typeof payload.input.taskId === 'string' && !!tasks.get(payload.input.taskId)?.kind.startsWith('sqlite.tableRename.') && sqliteTableRename.owns(payload.input.taskId);
        if (sqliteTableRenameRequest) columns = columnsMain.capture(event);
        const sqliteTableRebuildRequest = payload.command.startsWith('sqlite.tableRebuild.') || payload.command === 'query.cancel' && !!payload.input && typeof payload.input === 'object' && 'taskId' in payload.input && typeof payload.input.taskId === 'string' && !!tasks.get(payload.input.taskId)?.kind.startsWith('sqlite.tableRebuild.') && sqliteTableRebuild.owns(payload.input.taskId);
        if (sqliteTableRebuildRequest) columns = columnsMain.capture(event);
        const sqliteColumnsRequest = payload.command.startsWith('sqlite.columns.') || payload.command === 'query.cancel' && !!payload.input && typeof payload.input === 'object' && 'taskId' in payload.input && typeof payload.input.taskId === 'string' && !!tasks.get(payload.input.taskId)?.kind.startsWith('sqlite.columns.') && sqliteColumns.owns(payload.input.taskId);
        if (sqliteColumnsRequest) columns = columnsMain.capture(event);
        const sqliteIndexesRequest = payload.command.startsWith('sqlite.indexes.') || payload.command === 'query.cancel' && !!payload.input && typeof payload.input === 'object' && 'taskId' in payload.input && typeof payload.input.taskId === 'string' && !!tasks.get(payload.input.taskId)?.kind.startsWith('sqlite.indexes.') && sqliteIndexes.owns(payload.input.taskId);
        if (sqliteIndexesRequest) columns = columnsMain.capture(event);
        const sqliteCreateRequest = payload.command.startsWith('sqlite.tableCreate.') || payload.command === 'query.cancel' && !!payload.input && typeof payload.input === 'object' && 'taskId' in payload.input && typeof payload.input.taskId === 'string' && !!tasks.get(payload.input.taskId)?.kind.startsWith('sqlite.tableCreate.') && sqliteTableCreates.owns(payload.input.taskId);
        if (sqliteCreateRequest) columns = columnsMain.capture(event);
        const sqliteEditRequest = payload.command.startsWith('sqliteDraftFiles.') || payload.command.startsWith('sqlite.tableEdit.') || payload.command === 'sqlite.tablePage' && !!payload.input && typeof payload.input === 'object' && 'editing' in payload.input && payload.input.editing === true || payload.command === 'query.cancel' && !!payload.input && typeof payload.input === 'object' && 'taskId' in payload.input && typeof payload.input.taskId === 'string' && ['sqlite.tableEdit.apply', 'sqliteDraftFiles.restore'].includes(tasks.get(payload.input.taskId)?.kind ?? '');
        if (sqliteEditRequest) columns = columnsMain.capture(event);
        const sqliteQueryRead = payload.command === 'sqlite.queryRowSql' || payload.command === 'sqlite.tablePage' && !!payload.input && typeof payload.input === 'object' &&
          'queryRecord' in payload.input && !sqliteEditRequest;
        if (sqliteQueryRead) columns = columnsMain.capture(event);
        if (payload.command === 'search.recordEditRead' ||
            (payload.command === 'table.preview' || payload.command === 'table.apply') &&
            !!payload.input && typeof payload.input === 'object' && ('searchRecordRef' in payload.input || 'queryRecord' in payload.input)) columns = columnsMain.capture(event);
        const insertRequest = payload.command==='query.confirmInsertExport' || payload.command==='query.exportStream' && !!payload.input && typeof payload.input==='object' && 'format' in payload.input && payload.input.format==='sql' || payload.command==='files.choose' && !!payload.input && typeof payload.input==='object' && 'queryInsertExport' in payload.input || payload.command==='query.cancel' && !!payload.input && typeof payload.input==='object' && 'taskId' in payload.input && typeof payload.input.taskId==='string' && queryInsertExports.has(payload.input.taskId);
        const resultSql = payload.command === 'result.renderInsertSql' || payload.command === 'files.previewResultSql' || payload.command === 'files.releaseResultSql' || (payload.command === 'files.exportResult' || payload.command === 'files.choose') && !!payload.input && typeof payload.input === 'object' && ('format' in payload.input && payload.input.format === 'sql') && (payload.command === 'files.exportResult' || 'resultSqlPreviewId' in payload.input);
        const filteredExportCancel = payload.command === 'query.cancel' && !!payload.input && typeof payload.input === 'object' && 'taskId' in payload.input && typeof payload.input.taskId === 'string' && ['table.exportFiltered', 'sqlite.tableExport', 'sqlite.queryExport', 'sqlite.workbookExport', 'postgres.workbookExport', 'mysql.workbookExport'].includes(tasks.get(payload.input.taskId)?.kind ?? '') && tableFilteredExports.has(payload.input.taskId);
        const historyDeleteCancel = payload.command === 'query.cancel' && !!payload.input && typeof payload.input === 'object' && 'taskId' in payload.input && typeof payload.input.taskId === 'string' && typeof historyDelete !== 'undefined' && historyDelete.owns(payload.input.taskId);
        if (payload.command.startsWith('result.insert') || payload.command === 'query.cancel' && !!payload.input && typeof payload.input === 'object' && 'taskId' in payload.input && typeof payload.input.taskId === 'string' && tasks.get(payload.input.taskId)?.kind.startsWith('result.insert') && resultInserts.has(payload.input.taskId)) columns = columnsMain.capture(event);
        if (payload.command.startsWith('history.delete') || historyDeleteCancel || payload.command.startsWith('binaryCellFiles.') || payload.command === 'cellFiles.saveText' || payload.command === 'relationshipDiagram.savePng' || payload.command.startsWith('gridRange.') || payload.command.startsWith('table.filteredUpdate.') || payload.command === 'query.cancel' && !!payload.input && typeof payload.input === 'object' && 'taskId' in payload.input && typeof payload.input.taskId === 'string' && filteredUpdates.has(payload.input.taskId)) columns = columnsMain.capture(event);
        if (payload.command === 'sqlite.jsonb.convert') columns = columnsMain.capture(event);
        if (payload.command.startsWith('table.filteredDelete.') || payload.command === 'query.cancel' && !!payload.input && typeof payload.input === 'object' && 'taskId' in payload.input && typeof payload.input.taskId === 'string' && filteredDeletes.has(payload.input.taskId)) columns = columnsMain.capture(event);
        if (payload.command.startsWith('schema.tableChecks.') || payload.command === 'queries.readText' || payload.command === 'queries.readBatch' || payload.command === 'history.readBatch' || payload.command === 'queries.copySql' || payload.command === 'history.copySql' || payload.command === 'history.exportSql' || payload.command === 'history.exportSqlArchive' || payload.command === 'history.saveQuery' || payload.command === 'history.saveQueryBatch' || payload.command === 'queries.exportSql' || payload.command === 'queries.exportSqlArchive' || payload.command === 'queries.importSql') columns = columnsMain.capture(event);
        if (payload.command.startsWith('schema.databaseDrop.') || payload.command === 'table.valueOptions' || payload.command === 'table.exportFiltered' || payload.command === 'sqlite.tableExport' || payload.command === 'sqlite.queryExport' || payload.command === 'sqlite.workbookExport' || payload.command === 'postgres.workbookExport' || payload.command === 'mysql.workbookExport' || filteredExportCancel) columns = columnsMain.capture(event);
        if (payload.command.startsWith('schema.databaseDefaultEncoding.')) {
          columns = columnsMain.capture(event); columns.databaseEncodingRevision = store.connectionRevision();
          databaseEncodingCommand = payload.command.slice('schema.databaseDefaultEncoding.'.length) as DatabaseEncodingOwnerCommand;
        }
        if (payload.command === 'query.objectDefinition'||payload.command === 'sqlite.incomingPage'||payload.command === 'sqlite.referencePage'||payload.command === 'sqlite.relationships'||payload.command === 'sqlite.valueOptions'||payload.command === 'sqlite.calendar'|| payload.command === 'sqlite.statistics'||payload.command === 'sqlite.countRows'||payload.command === 'sqlite.schemaScript'||payload.command === 'sqlite.view.inspectQuery'||payload.command === 'sqlite.view.dependencies' || payload.command.startsWith('sqlite.queryBuilder.')||payload.command.startsWith('explainFiles.')||payload.command.startsWith('schema.columns.')||payload.command.startsWith('table.presets.')||payload.command.startsWith('sqlite.tablePresets.')||payload.command.startsWith('sqlite.tableLayout.')||payload.command.startsWith('record.templates.')||payload.command.startsWith('result.presets.')||payload.command.startsWith('queryFileSources.')||fileCancel||resultSql||insertRequest||payload.command.startsWith('snippets.transfer')||payload.command.startsWith('files.importPresets.')) columns = columnsMain.capture(event);
        if (payload.command.startsWith('mysql.join.preview') || payload.command.startsWith('schema.compare') || payload.command === 'mysql.schemaCompare.catalogue' ||
            payload.command.startsWith('mysql.dataTransfer.') || payload.command.startsWith('mysql.stagedTable.') ||
            payload.command.startsWith('mysql.createTable.sqlite.')) columns = columnsMain.capture(event);
        if (payload.command.startsWith('joinDesigns.') || payload.command.startsWith('singleQueryDesigns.')) columns = columnsMain.capture(event);
        if (payload.command === 'metadata.schemaScript') columns = columnsMain.capture(event);
        if (payload.command.startsWith('postgres.queryBuilder.')) columns = columnsMain.capture(event);
        const input = validateMainCommand(payload.command, payload.input);
        if ((payload.command === 'query.parameterNames' || payload.command === 'query.executeParameterized' || payload.command === 'query.explain') &&
            (input as {currentStatement?: unknown}).currentStatement !== undefined) columns = columnsMain.capture(event);
        if ((payload.command === 'table.page' || payload.command === 'sqlite.tablePage' || payload.command === 'postgres.table.page' ||
            payload.command === 'postgres.table.presets.open') && (input as { includeReadStatements?: true }).includeReadStatements)
          tableReadRevision = store.connectionRevision();
        if ((payload.command === 'connections.save' || payload.command === 'connections.test') && (input as ConnectionProfile).dialect === 'sqlite' || payload.command === 'files.choose' && (input as { purpose?: string }).purpose === 'sqlite-database' || payload.command === 'files.createSqlite') columns = columnsMain.capture(event);
        if (payload.command === 'mysql.view.inspectQuery' || payload.command === 'mysql.view.dependencies' || payload.command === 'mysql.view.renamePreview' || payload.command === 'mysql.view.renameApply' || payload.command.startsWith('postgres.compareData') || payload.command.startsWith('mysql.compareData') || payload.command.startsWith('backupArchive.') || payload.command.startsWith('postgres.archive.') || payload.command.startsWith('serverMonitor.') || payload.command === 'sqlite.compareData' || payload.command === 'sqlite.compareNetworkData' || payload.command === 'sqlite.networkStructure.inspect' || payload.command === 'sqlite.networkIndexes.inspect' || payload.command === 'sqlite.compareData.cancel' || payload.command.startsWith('sqlite.compareSync.')) columns = columnsMain.capture(event);
        if (payload.command === 'sqlite.databaseCopy' || payload.command === 'query.cancel' && tasks.get((input as { taskId: string }).taskId)?.kind.startsWith('sqlite.databaseCopy.')) columns = columnsMain.capture(event);
        if (payload.command === 'metadata.tableElements' || payload.command.startsWith('postgres.tableTransfer.') || payload.command.startsWith('postgres.structureCompare.') ||
            payload.command === 'sqlite.structureCompare.exportSql' || payload.command === 'sqlite.structureCompare.apply' ||
            payload.command === 'sqlite.tableTransfer.dependencies' ||
            payload.command === 'query.cancel' && (postgresScopedTaskOwners.has((input as { taskId: string }).taskId) ||
              sqliteTransferDependencyOwners.has((input as { taskId: string }).taskId) || mysqlStagedTaskOwners.has((input as { taskId: string }).taskId))) columns = columnsMain.capture(event);
        if (payload.command === 'app.menuState' || payload.command.startsWith('postgres.backup.') || payload.command.startsWith('mysql.backup.') ||
            payload.command === 'query.cancel' && (postgresImportChecks.has((input as { taskId: string }).taskId) || ['postgres.table.import', 'postgres.compareData', 'mysql.compareData', 'postgres.compareData.batchPreview', 'mysql.compareData.batchPreview'].includes(tasks.get((input as { taskId: string }).taskId)?.kind ?? '') ||
              ['postgres.table.export', 'postgres.sqlFile.execute', 'postgres.backup.database', 'mysql.sqlFile.execute', 'mysql.backup.database'].includes(tasks.get((input as { taskId: string }).taskId)?.kind ?? '') && sqlFileTaskOwners.has((input as { taskId: string }).taskId))) columns = columnsMain.capture(event);
        if (payload.command === 'postgres.explain' || payload.command.startsWith('postgres.analyze') || payload.command.startsWith('postgres.transactionSettings.') || payload.command.startsWith('postgres.searchPath.') || payload.command.startsWith('postgres.queryTimeouts.') ||
            payload.command === 'postgres.completion' || payload.command === 'postgres.resultOrigins' || payload.command === 'postgres.queryRecordPage' || payload.command.startsWith('postgres.roles.') || payload.command === 'postgres.query.export' || payload.command.startsWith('postgres.routine.') || payload.command.startsWith('postgres.structure.') || payload.command.startsWith('postgres.storage.') || payload.command.startsWith('postgres.sequence.') || payload.command.startsWith('postgres.createTable.') || payload.command.startsWith('postgres.schemaManage.') || payload.command.startsWith('postgres.databaseManage.') || payload.command.startsWith('postgres.extensionManage.') || payload.command.startsWith('postgres.partitionManage.') || payload.command.startsWith('postgres.relationMaintenance.') || payload.command.startsWith('postgres.createView.') || payload.command.startsWith('postgres.editView.') || payload.command.startsWith('postgres.viewManage.') || payload.command.startsWith('postgres.tableManage.') || payload.command.startsWith('postgres.materializedRefresh.') ||
            payload.command.startsWith('postgres.columnEdit.') || payload.command.startsWith('postgres.indexEdit.') || payload.command.startsWith('postgres.keyEdit.') || payload.command.startsWith('postgres.foreignEdit.') || payload.command.startsWith('postgres.checkEdit.') || payload.command.startsWith('postgres.table.') || payload.command.startsWith('postgres.sqlFile.') || payload.command.startsWith('mysql.sqlFile.') ||
            payload.command === 'sessions.open' || payload.command === 'mysql.queryRelation' || payload.command === 'mysql.resultOriginOpen' ||
            payload.command === 'mysql.queryRecordEdit' || payload.command === 'mysql.queryBatchEdit' || payload.command === 'mysql.queryReplaceColumns' ||
            payload.command === 'mysql.queryRowSql') columns = columnsMain.capture(event);
        if (payload.command.startsWith('sqliteDraftFiles.') || payload.command.startsWith('tableDraftFiles.') || payload.command.startsWith('resultSnapshotFiles.') || payload.command.startsWith('workbench.protocol')) columns = columnsMain.capture(event);
        if (payload.command.startsWith('schema.databaseDrop.')) beginDatabaseDrop(payload.command, input, columns!);
        if (databaseEncodingCommand) databaseEncodingOwners.before(databaseEncodingCommand, input, columns!);
        if (payload.command === 'files.chooseImportBatch' || payload.command === 'files.releaseImportBatch' ||
            ['files.inspectImport', 'files.preflight', 'files.import'].includes(payload.command) &&
            input && (Object.hasOwn(input, 'batchToken') || Object.hasOwn(input, 'batch'))) columns = columnsMain.capture(event);
        const operation=dispatch(payload.command as Command,input,columns),local=payload.command==='search.savedQueries'||payload.command==='search.savedQueriesContinue'||payload.command==='queries.page'||payload.command==='queries.pageContinue'||payload.command==='history.page'||payload.command==='history.pageContinue'||payload.command.startsWith('history.delete');if(local)localSearchOperations.add(operation);
        // 片段文件及整文件预检的清理全部结算后才关闭存储，预检另在退出时沿原任务通道取消。
        const trackedFileOperation=payload.command.startsWith('snippets.transfer') || (payload.command === 'files.preflight' || payload.command === 'files.inspectImport');if(trackedFileOperation)queryFileOperations.add(operation);
        try {
          const result = await operation;
          if (payload.command.startsWith('record.templates.')) { if (!columns?.recordTemplatePublication) throw Error('记录模板缺少原请求发布门'); columns.recordTemplatePublication(); }
          if (payload.command === 'query.objectDefinition') { if (!columns?.objectDefinitionPublication) throw Error('对象结构缺少原窗口发布门'); columns.objectDefinitionPublication(result); }
          if (payload.command.startsWith('sqlite.tablePresets.') || payload.command.startsWith('sqlite.tableLayout.')) { if (!columns?.sqlitePresetPublication) throw Error('SQLite方案缺少原请求发布门'); columns.sqlitePresetPublication(); }
          if (payload.command.startsWith('postgres.table.presets.')) { if (!columns?.postgresPresetPublication) throw Error('PostgreSQL 方案缺少原请求发布门'); columns.postgresPresetPublication(); }
          if (payload.command.startsWith('postgres.table.layout.')) { if (!columns?.postgresLayoutPublication) throw Error('PostgreSQL 列布局缺少原请求发布门'); columns.postgresLayoutPublication(); }
          if (payload.command === 'sqlite.relationships') { if (!columns?.sqliteRelationshipsPublication) throw Error('SQLite关系图缺少原窗口发布门'); columns.sqliteRelationshipsPublication(); }
          if (payload.command === 'sqlite.valueOptions') { if (!columns?.sqliteValueOptionsPublication) throw Error('SQLite不同值缺少原窗口发布门'); columns.sqliteValueOptionsPublication(); }
          if (sqliteQueryRead) { if (!columns?.sqliteReadPublication) throw Error('SQLite 查询原行缺少发布门'); columns.sqliteReadPublication(); }
          if (payload.command === 'sqlite.tableTransfer.dependencies') {
            if (!columns?.sqliteReadPublication) throw Error('SQLite 传输依赖缺少原窗口发布门');
            columns.sqliteReadPublication();
          }
          if (payload.command === 'sqlite.incomingPage'||payload.command === 'sqlite.referencePage' || payload.command === 'sqlite.calendar' || payload.command === 'sqlite.statistics' || payload.command === 'sqlite.countRows' || payload.command === 'sqlite.schemaScript' || payload.command === 'sqlite.view.inspectQuery' || payload.command === 'sqlite.view.dependencies' || payload.command.startsWith('sqlite.queryBuilder.')) { if (!columns?.sqliteReadPublication) throw Error('SQLite只读操作缺少原窗口发布门'); columns.sqliteReadPublication(); }
          if (payload.command === 'queries.readBatch' || payload.command === 'history.readBatch' || payload.command === 'queries.copySql' || payload.command === 'history.copySql') columnsMain.assertCapturedOwner(columns);
          if (payload.command === 'queries.readText') { columnsMain.assertCapturedOwner(columns); if (shuttingDown) throw Error('客户端正在退出，保存查询正文未发布'); }
          if (payload.command.startsWith('queries.external')) columnsMain.assertCapturedOwner(columns);
          if (payload.command === 'history.exportSql' || payload.command === 'history.exportSqlArchive' || payload.command === 'history.saveQuery' || payload.command === 'history.saveQueryBatch' || payload.command === 'queries.exportSql' || payload.command === 'queries.exportSqlArchive' || payload.command === 'queries.importSql') columnsMain.assertCapturedOwner(columns);
          if (payload.command.startsWith('workbench.protocol')) columnsMain.assertCapturedOwner(columns);
          if (payload.command === 'table.filteredUpdate.preview') {
            try { filteredUpdates.assertPublication(result, columns!); }
            catch (error) { await filteredUpdates.rejectPublication(result, columns!); throw error; }
          }
          if (payload.command === 'table.filteredDelete.preview') {
            try { filteredDeletes.assertPublication(result, columns!); }
            catch (error) { await filteredDeletes.rejectPublication(result, columns!); throw error; }
          }
          // 载入字节只能发布给原文档；另存成功事实由文件服务返回，不能诱导自动重放覆盖。
          if (payload.command === 'binaryCellFiles.open') { columnsMain.assertCapturedOwner(columns); if (shuttingDown) throw Error(binaryCellFileText.shuttingDown); }
          if (payload.command === 'sqlite.jsonb.convert') columnsMain.assertCapturedOwner(columns);
          // 本地快照也不能迟到发布给已经导航或退出的旧文档；已提交配置不自动重放或撤回。
          if (payload.command.startsWith('files.importPresets.')) { columnsMain.assertCapturedOwner(columns); if (shuttingDown) throw Error('客户端正在退出，导入配置回执未发布，请重新读取'); }
          if (databaseEncodingCommand) { databaseEncodingResult = result; await databaseEncodingOwners.after(databaseEncodingCommand, input, result, columns!); }
          if (payload.command.startsWith('mysql.join.preview')) columnsMain.assertCapturedOwner(columns);
          if (payload.command.startsWith('joinDesigns.') || payload.command.startsWith('singleQueryDesigns.')) columnsMain.assertCapturedOwner(columns);
          if(payload.command.startsWith('result.presets.')){columnsMain.assertCapturedOwner(columns);columns?.resultPresetPublication?.();}
          if(payload.command.startsWith('table.presets.')){
            // dispatch成功到IPC发布之间仍允许取消；新取消必须结算，最后检查之后不能再await。
            const publication=columns?.presetPublication;let stop=publication?.pendingStop();
            while(stop){await stop;publication!.settledStop(stop);stop=publication!.pendingStop();}
            columnsMain.assertCapturedOwner(columns);publication?.assertCurrent();
          }
          if (columns?.tableChecksRequest && payload.command !== 'schema.tableChecks.release') {
            try { tableChecksMain.assertReply(columns.tableChecksRequest, result); } catch (error) { await tableChecksMain.rejectReply(columns.tableChecksRequest, error); }
          }
          if (columns && (payload.command === 'schema.columns.get' || payload.command === 'schema.columns.preview')) {
            try { columnsMain.assertReply(columns); }
            catch (error) { await columnsMain.rejectReply(columns, error); }
          }
          if (payload.command.startsWith('queryFileSources.') || payload.command.startsWith('externalSqlEditor.') || fileCancel ||
              payload.command.startsWith('snippets.transfer') || profileFileRequest) columnsMain.assertCapturedOwner(columns);
          if (payload.command === 'postgres.table.draft.save' || payload.command === 'postgres.table.draft.restore') {
            try { columnsMain.assertCapturedOwner(columns); }
            catch (error) {
              const restored = payload.command === 'postgres.table.draft.restore' ? result as PostgresDraftRestored | null : null;
              const owner = columns && postgresTableOwners.get(columns.owner.document);
              if (owner && restored?.page.exportToken) await broker.request('postgres.table.release', {
                ...(input as object), owner, connectionRevision: store.connectionRevision(), pageToken: restored.page.exportToken,
              }).catch(() => {});
              if (columns?.snapshotSaved) throw Error(tableDraftFileMessages.unknownWrite);
              throw error;
            }
          }
          if (payload.command === 'query.objectDefinition'||payload.command === 'sqlite.incomingPage'||payload.command === 'sqlite.referencePage'||payload.command === 'sqlite.relationships'||payload.command === 'sqlite.valueOptions'||payload.command === 'sqlite.calendar'|| payload.command === 'sqlite.statistics'||payload.command === 'sqlite.countRows'||payload.command === 'sqlite.schemaScript'||payload.command === 'sqlite.view.inspectQuery'||payload.command === 'sqlite.view.dependencies' || payload.command.startsWith('sqlite.queryBuilder.')||payload.command.startsWith('explainFiles.') || payload.command.startsWith('sqliteDraftFiles.') || payload.command.startsWith('tableDraftFiles.') || payload.command.startsWith('resultSnapshotFiles.')) try { columnsMain.assertCapturedOwner(columns); } catch (error) {
            const restored = payload.command === 'sqliteDraftFiles.restore' ? result as SqliteDraftRestored : undefined;
            if (restored) { sqliteEdits.observe(); await sqliteEdits.rejectRestored(restored).catch(() => {}); }
            // 文件已提交后的最后发布门失效时，不能诱导用户自动重试覆盖文件。
            if (columns?.snapshotSaved) throw Error(payload.command.startsWith('resultSnapshotFiles.') ? queryResultSnapshotFileMessages.unknownWrite : payload.command.startsWith('tableDraftFiles.') || payload.command.startsWith('sqliteDraftFiles.') ? tableDraftFileMessages.unknownWrite : explainSnapshotZh.unknownWrite);
            throw error;
          }
          if(insertRequest)columnsMain.assertCapturedOwner(columns);
          if (resultSql) try { columnsMain.assertCapturedOwner(columns); } catch (error) {
            // 仅撤销本次未发布的能力，迟到旧失败不能清掉同文档其他导出窗口的新预览。
            if (payload.command === 'files.previewResultSql' && result && typeof result === 'object' && 'previewId' in result && typeof result.previewId === 'string') resultSqlPreviews.release(result.previewId, columns!.owner.document);
            if (payload.command === 'files.choose' && input && typeof input === 'object' && 'resultSqlPreviewId' in input && typeof input.resultSqlPreviewId === 'string') resultSqlPreviews.release(input.resultSqlPreviewId, columns!.owner.document);
            throw error;
          }
          if (payload.command.startsWith('schema.databaseDrop.')) assertDatabaseDropPublication(result, columns!);
          if (databaseEncodingCommand) databaseEncodingOwners.assertPublication(databaseEncodingCommand, result, columns!);
          // 最后同步发布门之后不再等待，迟到候选不能越过导航、退出或连接变更。
          if (payload.command === 'table.valueOptions') {
            if (!columns?.tableValueOptionsPublication) throw Error('服务器不同值读取缺少原来源发布门');
            columns.tableValueOptionsPublication();
          }
          if (payload.command === 'history.deletePreview') historyDelete.assertPreviewPublication(result, columns!);
          // 删除同步落盘后必须保留applied事实；这里只对仍属只读的释放/取消做最终来源门。
          if (payload.command === 'history.deleteRelease' || historyDeleteCancel) columnsMain.assertCapturedOwner(columns);
          if (payload.command === 'result.insertPreview') {
            try { resultInserts.assertPublication(result, columns!); }
            catch (error) { await resultInserts.rejectPublication(result, columns!); throw error; }
          }
          if (sqliteImportRequest) {
            columnsMain.assertCapturedOwner(columns);
            if (isSqliteTableImportInspection(payload.command) ||
                payload.command === 'sqlite.tableImport.preview' || payload.command === 'sqlite.tableImport.previewRecords' || payload.command === 'sqlite.importSource.inspect')
              sqliteTableImports.assertPublication(columns!, result, payload.command);
          }
          let sqlitePreviewGuard: (() => void) | undefined;
          if (sqliteObjectsRequest) { columnsMain.assertCapturedOwner(columns); if (payload.command === 'sqlite.objects.inspect' || payload.command === 'sqlite.objects.preview') sqlitePreviewGuard = sqliteObjects.assertPublication(columns!, result, payload.command); }
          if (sqliteTableMaintenanceRequest) { columnsMain.assertCapturedOwner(columns); if (payload.command === 'sqlite.tableMaintenance.inspect' || payload.command === 'sqlite.tableMaintenance.preview') sqliteTableMaintenance.assertPublication(columns!, result, payload.command); }
          if (sqliteTableRenameRequest) { columnsMain.assertCapturedOwner(columns); if (payload.command === 'sqlite.tableRename.inspect' || payload.command === 'sqlite.tableRename.preview') sqliteTableRename.assertPublication(columns!, result, payload.command); }
          if (sqliteTableRebuildRequest) { columnsMain.assertCapturedOwner(columns); if (payload.command === 'sqlite.tableRebuild.inspect' || payload.command === 'sqlite.tableRebuild.preview') sqlitePreviewGuard = sqliteTableRebuild.assertPublication(columns!, result, payload.command); }
          if (sqliteColumnsRequest) { columnsMain.assertCapturedOwner(columns); if (payload.command === 'sqlite.columns.inspect' || payload.command === 'sqlite.columns.preview') sqlitePreviewGuard = sqliteColumns.assertPublication(columns!, result, payload.command); }
          if (sqliteIndexesRequest) { columnsMain.assertCapturedOwner(columns); if (payload.command === 'sqlite.indexes.inspect' || payload.command === 'sqlite.indexes.preview') sqlitePreviewGuard = sqliteIndexes.assertPublication(columns!, result, payload.command); }
          if (sqliteCreateRequest) { columnsMain.assertCapturedOwner(columns); if (payload.command === 'sqlite.tableCreate.preview') sqlitePreviewGuard = sqliteTableCreates.assertPublication(columns!, result); }
          if (sqlitePreviewGuard && Object.hasOwn(sqliteStructurePreviewKinds, payload.command)) {
            const kind = sqliteStructurePreviewKinds[payload.command as keyof typeof sqliteStructurePreviewKinds];
            sqliteStructureSyncPlans.remember(columns!.owner.document, kind, result as SqliteStructurePublishedPreview,
              kind === 'create' ? input as SqliteTableCreatePreviewInput : undefined);
            if (kind !== 'create' || (input as { copy?: { mode: string } }).copy?.mode === 'structure')
              sqliteStructureScripts.remember(columns!.owner.document, kind, result as { previewId: string; sql: string[]; confirmDrop?: true; triggers?: unknown[]; triggerCount?: number; createdTables?: string[]; views?: string[] }, sqlitePreviewGuard);
          }
          return { ok: true, result };
        } finally { columns?.presetPublication?.release();if(local)localSearchOperations.delete(operation);if(trackedFileOperation)queryFileOperations.delete(operation); }
      } catch (error) {
        let failure = error;
        if (payload && typeof payload === 'object' && 'command' in payload && typeof payload.command === 'string' && payload.command.startsWith('schema.databaseDrop.') && columns) try { await rejectDatabaseDropPublication(columns, error); } catch (cleanup) { failure = cleanup; }
        if (databaseEncodingCommand && columns) try { await databaseEncodingOwners.rejectPublication(databaseEncodingCommand, databaseEncodingResult, columns, error); } catch (cleanup) { failure = cleanup; }
        if (tableChecksMain.hasUnpublished(columns?.tableChecksRequest)) try { await tableChecksMain.rejectReply(columns!.tableChecksRequest!, error); } catch (cleanup) { failure = cleanup; }
        if (columns && columnsMain.hasUnpublished(columns)) try { await columnsMain.rejectReply(columns, error); } catch (cleanup) { failure = cleanup; }
        return { ok: false, error: failure instanceof Error ? failure.message : '客户端操作失败',
          ...(tableReadRevision !== undefined && !shuttingDown && tableReadRevision === store.connectionRevision() &&
            failure instanceof TableReadFailure ? { tableReadFailure: failure.statements } : {}) };
      }
    });
    createMenu(); await createWindow();
  }).catch(error => { dialog.showErrorBox(productName + ' 启动失败', error instanceof Error ? error.message : String(error)); shutdownComplete = true; app.quit(); });
}
