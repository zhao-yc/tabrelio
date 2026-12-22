import { mysqlDataTransferApplySchema, mysqlDataTransferDependenciesSchema, mysqlDataTransferFieldsSchema, mysqlDataTransferPreviewSchema, mysqlDataTransferReleaseSchema } from './mysqlDataTransfer';
import { crossEngineCompareBatchSelectionSchema, crossEngineCompareFillSchema, crossEngineComparePageSchema, crossEngineCompareRecordSchema, crossEngineCompareReleaseSchema, crossEngineCompareSelectionPageSchema, crossEngineStructureApplySchema, crossEngineStructureBatchApplySchema, crossEngineStructureCompareSchema, crossEngineStructureExportSchema,
  crossEngineTransferApplySchema, crossEngineTransferCompareCommandSchema, crossEngineTransferPreviewSchema, postgresMysqlTransferReleaseSchema,
  sqliteMysqlTransferApplySchema, sqliteMysqlTransferPreviewSchema } from './postgresMysqlTransfer';
import { mysqlStagedTableApplySchema, mysqlStagedTablePreviewSchema, mysqlStagedTableReleaseSchema } from './mysqlStagedTable';
import { sidebarViewSchema } from './sidebarView';
import { objectInformationWidthSchema } from './objectInformationLayout';
import { mysqlJoinPreviewSchema } from './mysqlJoinPreview';
import { tableElementsTargetSchema } from './tableElements';
import { manualJoinDesignScopeSchema, manualJoinDesignSelectSchema, manualJoinDesignSaveSchema } from './manualJoinDesigns';
import { singleQueryDesignScopeSchema, singleQueryDesignSelectSchema, singleQueryDesignSaveSchema } from './singleQueryDesigns';
import { postgresQueryRecordPageSchema } from './postgresQueryRecord';
import { postgresQueryBuilderCatalogueSchema, postgresQueryBuilderDescribeJoinSchema, postgresQueryBuilderInspectSchema, postgresQueryBuilderJoinKeysSchema, postgresQueryBuilderTargetSchema } from './postgresQueryBuilder';
import { postgresResultOriginsSchema } from './postgresResultOrigins';
import { mysqlViewDependenciesSchema, sqliteViewDependenciesSchema } from './viewDependencies';
import { mysqlViewRenameApplySchema, mysqlViewRenamePreviewSchema } from './mysqlViewRename';
import { mysqlViewQueryInspectSchema } from './mysqlViewFile';
import { batchSyncApplySchema } from './dataCompareBatchSync';
import { dataSyncSqlReviewSchema } from './dataSyncSqlReview';
import { mysqlBatchSyncPreviewSchema } from './mysqlBatchSync';
import { postgresBatchSyncApplySchema, postgresBatchSyncPreviewSchema } from './postgresBatchSync';
import { sqliteBatchSyncPreviewSchema } from './sqliteBatchSync';
import { postgresDatabaseManagePreviewSchema, postgresDatabaseManageApplySchema } from './postgresDatabaseManage';
import { postgresStorageDetailSchema, postgresStorageReadSchema } from './postgresStorage';
import { postgresRelationMaintenancePreviewSchema, postgresRelationMaintenanceApplySchema } from './postgresRelationMaintenance';
import { postgresPartitionManagePreviewSchema, postgresPartitionManageApplySchema } from './postgresPartitionManage';
import { postgresExtensionPreviewSchema, postgresExtensionApplySchema } from './postgresExtensionManage';
import { postgresSchemaReadSchema, postgresSchemaPreviewSchema, postgresSchemaApplySchema } from './postgresSchemaManage';
import { importBatchChooseSchema, importBatchInvalid, importBatchReleaseSchema, importBatchSchema, validImportBatch } from './fileImportBatch';
import { importRecordRangeSchema } from './importRecordRange';
import { excelImportOptionsSchema, excelImportZh, excelRowRangeMessage, excelRowRangeShape, validExcelImport, validExcelRowRange } from './excelTransfer';
import { txtExportOptionsSchema, txtExportZh, validTxtExport } from './txtExport';
import { txtImportOptionsSchema, txtImportZh, validTxtImport } from './txtImport';
import { recordImportFormats, validXmlImport, xmlImportOptionsSchema, xmlImportZh } from './xmlImport';
import { sqliteStatementTimeoutMaximumMs } from './sqliteStatementTimeout';
import { sqliteQueryBuilderDescribeJoinSchema, sqliteQueryBuilderInspectSchema, sqliteQueryBuilderJoinKeysSchema, sqliteQueryBuilderTargetSchema } from './sqliteQueryBuilder';
import { mysqlWorkbookExportSchema } from './mysqlWorkbookExport';
import { postgresWorkbookExportSchema } from './postgresWorkbookExport';
import { postgresMembershipApplySchema, postgresMembershipPreviewSchema, postgresRoleCreateApplySchema, postgresRoleCreateDraftSchema, postgresRoleAttributesDraftSchema, postgresRoleRenameDraftSchema, postgresRolePasswordDraftSchema, postgresRolePasswordResetDraftSchema, postgresRolePasswordApplySchema, postgresRolesSchema, postgresColumnPrivilegeDraftSchema, postgresScopedPrivilegeDraftSchema, postgresTablePrivilegeDraftSchema } from './postgresRoles';
import { postgresQueryExportSchema } from './postgresQueryExport';
import { dataFileFormats, dataMarkupText } from './dataMarkupExport';
import { fullQueryExportProfileMutation, fullQueryExportProfileScope } from './fullQueryExportProfiles';
import { dataCompareProfileListSchema, dataCompareProfileMutationSchema, dataCompareProfileReadSchema } from './dataCompareProfiles';
import { mysqlDataTransferProfileMutationSchema, mysqlDataTransferProfileReadSchema } from './mysqlDataTransferProfiles';
import { dataTransferProfileReadSchema } from './dataTransferProfiles';
import { transferProfileFileExportSchema, transferProfileFileInspectSchema } from './dataTransferProfileFile';
import { compareProfileFileExportSchema, compareProfileFileInspectSchema } from './dataCompareProfileFile';
import { profileFileApplySchema, profileFileReleaseSchema } from './profileFile';
import { postgresBatchDataTransferProfileMutationSchema, postgresDataTransferProfileMutationSchema } from './postgresDataTransferProfiles';
import { crossEngineTransferProfileMutationSchema } from './crossEngineTransferProfiles';
import { sqliteNetworkImportProfileMutationSchema } from './sqliteNetworkImportProfiles';
import { sqliteOutboundTransferProfileMutationSchema } from './sqliteOutboundTransferProfiles';
import { sqliteDataTransferProfileMutationSchema } from './sqliteDataTransferProfiles';
import { postgresViewBatchApplySchema, postgresViewBatchPreviewSchema, postgresViewCompareSchema, postgresViewSyncPreviewSchema,
  postgresViewSyncApplySchema } from './postgresViewCompare';
import { postgresTransactionReadSchema, postgresTransactionApplySchema } from './postgresTransactionSettings';
import { postgresSearchPathReadSchema, postgresSearchPathApplySchema } from './postgresSearchPath';
import { postgresQueryTimeoutRead, postgresQueryTimeoutApply } from './postgresQueryTimeouts';
import { mysqlBackupDatabase, mysqlBackupTablesSchema, mysqlDatabaseBackupChooseSchema, mysqlDatabaseBackupExecuteSchema } from './mysqlDatabaseBackup';
import { mysqlSqlFileCancelInspectionSchema, mysqlSqlFileExecuteSchema, mysqlSqlFileInspectionSchema, mysqlSqlFilePickSchema } from './mysqlSqlFile';
import { mysqlDataCompareSchema } from './mysqlDataCompare';
import { postgresSqlFileChooseSchema, postgresSqlFileExecuteSchema, postgresSqlFileInspectionCancelSchema, postgresSqlFileInspectionSchema, postgresSqlFilePickSchema } from './postgresSqlFile';
import { postgresDatabaseBackupChooseSchema, postgresDatabaseBackupExecuteSchema, postgresDatabaseBackupToolSchema } from './postgresDatabaseBackup';
import { postgresArchiveCancelSchema, postgresArchiveChooseSchema, postgresArchiveExportSchema, postgresArchiveListSchema } from './postgresArchive';
import { postgresDataCompareCatalogueSchema, postgresDataCompareSchema, postgresDataSyncPreviewSchema, postgresDataSyncApplySchema } from './postgresDataCompare';
import { sqliteDataCompareSchema, sqliteDataSyncPreviewSchema } from './sqliteDataCompare';
import { sqliteNetworkCompareSchema } from './sqliteNetworkCompare';
import { sqliteNetworkStructureInspectSchema } from './sqliteNetworkStructure';
import { postgresRoutineCreateSchema, postgresRoutineDependencySchema, postgresRoutineManageSchema,
  postgresRoutineOwnerTargetsSchema, postgresRoutineReadSchema } from './postgresRoutine';
import { postgresSequenceCreateSchema, postgresSequenceManageSchema, postgresSequenceReadSchema, postgresSequenceTargetsSchema } from './postgresSequence';
import { postgresCheckPreviewSchema, postgresCheckApplySchema } from './postgresCheckEdit';
import { postgresForeignTargetsSchema, postgresForeignPreviewSchema, postgresForeignApplySchema } from './postgresForeignKeyEdit';
import { postgresKeyPreviewSchema, postgresKeyApplySchema } from './postgresKeyEdit';
import { postgresIndexPreviewSchema, postgresIndexApplySchema } from './postgresIndexEdit';
import { postgresColumnPreviewSchema, postgresColumnApplySchema } from './postgresColumnEdit';
import { postgresCompletionSchema } from './postgresCompletion';
import { postgresMaterializedRefreshSchema } from './postgresMaterializedView';
import { postgresTableManageApplySchema, postgresTableManagePreviewSchema } from './postgresTableManage';
import { postgresCreateViewPreviewSchema, postgresEditViewPreviewSchema, postgresViewManagePreviewSchema, postgresViewQueryInspectSchema } from './postgresCreateView';
import { postgresCreateTableApplySchema, postgresCreateTablePreviewSchema, postgresCreateTableSchemasSchema } from './postgresCreateTable';
import { postgresTableCopyApplySchema, postgresTableCopyPreviewSchema } from './postgresTableCopy';
import { postgresStagedTablePreviewSchema, postgresStagedTableReleaseSchema } from './postgresStagedTable';
import { sqlitePostgresCreatePreviewSchema, sqlitePostgresCreateApplySchema, sqlitePostgresCreateReleaseSchema } from './sqlitePostgresTableCreate';
import { sqliteMysqlCreatePreviewSchema, sqliteMysqlCreateApplySchema, sqliteMysqlCreateReleaseSchema } from './sqliteMysqlTableCreate';
import { postgresTableTransferApplySchema, postgresTableTransferBatchApplySchema, postgresTableTransferBatchPreviewSchema,
  postgresTableTransferPreviewSchema } from './postgresTableTransfer';
import { postgresStructureBatchApplySchema, postgresStructureBatchPreviewSchema, postgresStructureCatalogueSchema, postgresStructureCompareSchema, postgresStructureDependenciesSchema,
  postgresStructureSchemasSchema, postgresStructureSyncApplySchema, postgresStructureSyncPreviewSchema } from './postgresStructureCompare';
import { postgresQueryObjectDefinitionSchema, postgresStructureInputSchema, postgresStructureReadSchema } from './postgresStructure';
import { postgresBackupCatalogueSchema, postgresBackupSetSchema, postgresSqliteImportPreviewSchema, postgresTableExportChooseSchema, postgresTableExportSchema, postgresTableImportCheckSchema, postgresTableImportChooseSchema, postgresTableImportSchema, postgresTablePageSchema, postgresTableCollectSchema, postgresTablePreviewSchema, postgresTableApplySchema, postgresTableReleaseSchema, postgresTableReferenceSchema, postgresRelatedTableSchema, postgresTableValuesSchema, postgresTableStatisticsSchema } from './postgresTable';
import { sqliteImportPostgresSchema } from './postgresSqliteTransfer';
import { sqliteImportMysqlSchema } from './mysqlSqliteTransfer';
import { postgresRecordMatchPreviewSchema, postgresTableReleaseCommandSchema } from './postgresTable';
import { postgresTableCalendarSchema, postgresTableHistogramSchema } from './postgresTable';
import { postgresFilteredUpdateSchema } from './postgresTable';
import { sqliteDraftSaveSchema, sqliteDraftOpenSchema, sqliteDraftRestoreSchema } from './sqliteTableDraft';
import { sqliteIncomingInputSchema } from './sqliteIncoming';
import { sqliteTablePresetTargetSchema, sqliteTablePresetSaveSchema, sqliteTablePresetSelectSchema } from './sqliteTablePresets';
import { postgresLayoutSchemas, sqliteLayoutTargetSchema, sqliteLayoutSaveSchema, sqliteLayoutResetSchema } from './sqliteTableLayout';
import { sqliteObjectsInspectSchema, sqliteObjectsPreviewSchema, sqliteObjectsApplySchema, sqliteObjectsReleaseSchema, sqliteViewQueryInspectSchema } from './sqliteObjects';
import { sqliteStructureSyncApplySchema } from './sqliteStructureSync';
import { sqliteTableMaintenanceInspectSchema, sqliteTableMaintenancePreviewSchema, sqliteTableMaintenanceApplySchema, sqliteTableMaintenanceReleaseSchema } from './sqliteTableMaintenance';
import { sqliteTableRenameInspectSchema, sqliteTableRenamePreviewSchema, sqliteTableRenameApplySchema, sqliteTableRenameReleaseSchema } from './sqliteTableRename';
import { sqliteTableRebuildInspectSchema, sqliteTableRebuildPreviewSchema, sqliteTableRebuildApplySchema, sqliteTableRebuildReleaseSchema } from './sqliteTableRebuild';
import { sqliteColumnsInspectSchema, sqliteColumnsPreviewSchema, sqliteColumnsApplySchema, sqliteColumnsReleaseSchema } from './sqliteColumns';
import { sqliteTablePageSchema } from './sqliteTableBrowse';
import { networkSchemaScriptSchema } from './networkSchemaScript';
import { maxTablePage } from './tableLastPage';
import { sqliteValueOptionsInputSchema } from './sqliteValueOptions';
import { sqliteCalendarInputSchema, sqliteRowCountInputSchema, sqliteStatisticsInputSchema } from './sqliteStatistics';
import { sqliteSchemaScriptSchema } from './sqliteSchemaScript';
import { sqliteRelationshipsInputSchema } from './sqliteRelationships';
import { sqliteReferenceInputSchema } from './sqliteReference';
import { tableCalendarRequestSchema } from './tableCalendar';
import { tableStatisticsSampleSchema } from './tableStatistics';
import { tableHistogramSchema } from './tableHistogram';
import { sqliteImportSourceInspectSchema, sqliteImportSourceReleaseSchema } from './sqliteImportSource';
import { sqliteIndexesInspectSchema, sqliteIndexesPreviewSchema, sqliteIndexesApplySchema, sqliteIndexesReleaseSchema } from './sqliteIndexes';
import { sqliteTableCreatePreviewSchema, sqliteTableCreateApplySchema, sqliteTableCreateReleaseSchema, sqliteTransferDependenciesSchema } from './sqliteTableCreate';
import { sqliteTableImportInspectSchema, sqliteTableImportInspectRecordsSchema, sqliteTableImportPreviewSchema, sqliteTableImportPreviewRecordsSchema, sqliteTableImportApplySchema, sqliteTableImportReleaseSchema } from './sqliteTableImport';
import { sqlSyntaxCheckLimits } from './sqlSyntaxCheck';
import { sqliteQueryExportSchema, sqliteQueryExportSourceSchema } from './sqliteQueryExport';
import { sqliteTableExportSchema, sqliteWorkbookExportSchema } from './sqliteTableExport';
import { sqliteTableEditPreviewSchema, sqliteTableEditApplySchema, sqliteTableEditReleaseSchema } from './sqliteTableEdit';
import { tableCheckGetSchema, tableCheckPreviewSchema, tableCheckApplySchema, tableCheckReleaseSchema } from './tableChecks';
import { assertQueryTabPinWrite } from './queryTabPin';
import { uiMenuStateSchema, objectCategories, assertObjectBrowserTabs } from './uiCommands';
import { tableFilteredDeletePreviewInputSchema, tableFilteredDeleteApplyInputSchema, tableFilteredDeleteReleaseInputSchema } from './tableFilteredDelete';
import { binaryCellFileOpenSchema, binaryCellFileSaveSchema, textCellFileSaveSchema } from './binaryCellFiles';
import { sqliteJsonbConvertSchema } from './sqliteJsonb';
import { dataCompareReportDocumentSchema } from './dataCompareReport';
import { crossEngineCompareReportInputSchema } from './crossEngineCompareReport';
import { crossEngineStructureReportInputSchema } from './crossEngineStructureReport';
import { structureCompareReportDocumentSchema } from './structureCompareReport';
import { relationshipDiagramPngSchema } from './relationshipDiagramPng';
import { gridRangePngSchema } from './gridRangePng';
import { tableFilteredUpdatePreviewInputSchema, tableFilteredUpdateApplyInputSchema, tableFilteredUpdateReleaseInputSchema } from './tableFilteredUpdate';
import { fileImportTransactionMode, fileImportTransactionModeSchema } from './fileImportTransaction';
import { importFileInspectInputSchema, importFileSourceSchema, importSourceColumn } from './importNewTable';
import { excelImportConflict, fileImportConflict, fileImportConflictSelectionSchema } from './fileImportConflict';
import { importPresetListSchema, importPresetSaveSchema, importPresetDeleteSchema } from './importPresets';
import { queryFileReloadSchemas } from './queryFileReload';
import { resultInsertPreviewInputSchema, resultInsertApplyInputSchema, resultInsertReleaseInputSchema } from './resultInsert';
import { parsePlanSnapshot } from './explainSnapshot';
import { parseQueryResultSnapshot } from './queryResultSnapshot';
import { parseRoutineInvocationTarget } from './routineInvocation';
import { routineInvocationZh } from './routineInvocation.zh-CN';
import { tableDraftSaveSchema, tableDraftOpenSchema, tableDraftVerifySchema } from './tableDraftCommands';
import { externalObjectUriEmptySchema, externalObjectUriIdSchema } from './externalObjectUris';
import { queryTransactionSettingsReadSchema, queryTransactionSettingsApplySchema } from './queryTransactionSettings';
import { queryAutocommitApplySchema } from './queryAutocommit';
import { queryDatabaseSwitchSchema } from './queryDatabaseSwitch';
import { databaseDefaultEncodingAcknowledgements } from './databaseDefaultEncoding';
import { assertSqlKeywordCaseWrite } from './sqlKeywordCase';
import { assertSqlExpressionWidthWrite, sqlExpressionWidthLimits } from './sqlExpressionWidth';
import { snippetTransferSchemas } from './snippetTransfer';
import { assertQueryFileSourceSettings, queryFileSourceRefSchema, queryFileSourceOpenSchema, queryFileSourceSaveSchema, queryFileSourceSaveAsSchema, queryFileSourceStatusSchema, queryFileSourceReleaseSchema, queryFileSourceCancelSchema, queryRecentFilesSchema, queryRecentFileForgetSchema } from './queryFileSources';
import { queryFileSourceHandoffSchema } from './queryFileSources';
import { savedQueryExternalSchemas } from './savedQueryExternalEdit';
import { assertQueryLayoutWrite, queryLayoutLimits, queryLayoutWidthLimits, queryResultPlacements } from './queryLayout';
import { assertEditorIndentationWrite, editorIndentationLimits } from './editorIndentation';
import { editorFontLimits } from './editorFont';
import { tableCopyDataMode, tableCopyDataAcknowledgements } from './tableCopyData';
import { tableCreateDesignSchema, tableCreateDraftSchema, tableCreateAcknowledgements } from './tableCreate';
import { generatedColumnAcknowledgement } from './tableGeneratedColumn';
import { tableCreateChecksAcknowledgement } from './tableCreateChecks';
import { tableCopyStructureKnownAcknowledgements, validateTableCopyDatabase, validateTableCopyStructureName } from './tableCopyStructure';
import { z } from 'zod';
import { sqliteCompletionInputSchema } from './sqliteCompletion';
import { tableValueOptionsSearchPattern } from './tableValueOptions';
import { tableFilteredExportFormats, tableFilteredExportLimits, tableFilteredExportText } from './tableFilteredExport';
import { queryInsertTargetSchema, queryInsertConfirmationSchema } from './queryInsertExport';
import { serverMonitorLimits, serverMonitorSignalSchema, validateServerMonitorInput } from './serverMonitor';
import { csvExportFieldLimits } from './csvExportFields';
import { csvImportDelimiters, csvRangeInvalid, validCsvRange } from './csvImport';
import { csvExportDelimiters } from './csvExport';
import { taskCancelInputSchema } from './taskCancelState';
import { tableApplyReceiptListSchema } from './tableApplyReceipt';
import { tlsPassphraseMaxLength, tlsCredentialMessages, validTlsPassphrase } from './tlsCredentials';
import { workbenchSaveSchema, workbenchTargetSchema } from './workbench';
import { schemaCompareApplySchema, schemaCompareBatchApplySchema, schemaCompareBatchPlanSchema, schemaCompareCatalogueSchema, schemaCompareExportSqlSchema, schemaCompareInputSchema, schemaComparePreviewSchema, schemaCompareReleaseSchema } from './schemaCompare';
import { queryCreateSchema, queryUpdateSourceSchema, querySourceBindingSchema } from './queryBinding';
import{savedQueryPageInputSchema,savedQueryPageNextSchema,savedQueryPageReleaseSchema,savedQueryDeleteCheckedSchema,savedQueryFavoriteSchema,savedQueryRememberOpenSchema,savedQueryExportSqlArchiveSchema}from'./savedQueryPages';
import { savedQueryRenameSchema } from './savedQueryRename';
import { savedQueryDuplicateBatchSchema, savedQueryDuplicateSchema } from './savedQueryDuplicate';
import { savedQueryDeleteSelectedSchema } from './savedQueryDeleteSelected';
import{historyExportSqlArchiveSchema,historyExportSqlSchema,historyPageInputSchema,historyReadBatchSchema,historyReadSchema,historyRecordReferenceSchema,historySaveQueryBatchSchema,historySaveQuerySchema}from'./historyPages';
import { historyDeletePreviewInputSchema, historyDeleteApplyInputSchema, historyDeleteReleaseInputSchema } from './historyDelete';
import{localSqlPageNextSchema,localSqlPageReleaseSchema}from'./localSqlPages';
import { connectionFileRequirements, connectionImportApplySchema, connectionImportReviewSchema, connectionTransferLimits } from './connectionTransfer';
import { connectionOrganizationGetSchema, connectionOrganizationApplySchema } from './connectionOrganization';
import { savedQueryOrganizationGetSchema, savedQueryOrganizationApplySchema } from './savedQueryOrganization';
import { savedQueryRebindSchema } from './savedQueryRebind';
import type { Command, ResultExportData } from './contracts';
import { resultArchiveFormats, resultArchiveMaxSets, validateResultExportData } from './resultExport';
import { assertResultExcelData, validateResultArchiveOptions } from './resultExcel';
import { resultExcelZh } from './resultExcel.zh-CN';
import { assertResultSqlData, assertResultSqlEncoding, resultSqlTargetSchema, resultSqlSelectionSchema, resultSqlStorageSchema } from './resultSql';
import { resultSqlZh } from './resultSql.zh-CN';
import { FILTER_LIMITS, validateFilterGroup, assertFilterGroupInput, filterGroupSchema, filterRuleSchema as filterRule, sortRulesSchema } from './filtering';
import { tablePresetListSchema, tablePresetSaveSchema, tablePresetSelectSchema, tablePresetApplySchema, postgresTablePresetListSchema, postgresTablePresetSaveSchema, postgresTablePresetSelectSchema, postgresTablePresetOpenSchema } from './tablePresets';
import { recordTemplateTargetSchema, recordTemplateSaveSchema, recordTemplateSelectSchema, recordTemplateRenameSchema } from './recordTemplates';
import { queryResultPresetListSchema, queryResultPresetSaveSchema, queryResultPresetSelectSchema, queryResultPresetRenameSchema } from './queryResultPresets';
import { queryParameterTypes, validateQueryParameters } from './queryParameters';
import { validateSqliteQueryParameters } from './sqliteQueryParameters';
import { snippetSchema } from './snippets';
import { referenceCandidateSearchSchema, validateReferenceValues } from './references';
import { mysqlQueryBatchEditSchema, mysqlQueryBatchLimits, mysqlQueryRelationSchema, mysqlQueryRecordEditSchema, mysqlQueryRecordRefSchema, mysqlQueryReplaceColumnsSchema } from './mysqlQueryRelation';
import { queryRowSqlSchema } from './queryRowSql';
import { mysqlResultOriginOpenSchema } from './mysqlResultOrigins';
import { queryExcelEncodingMessage, queryExportFormats, queryExportSelectionMessage, queryExportSelectsRowResult, queryStreamExportLimits } from './queryStreamExport';
import { tablePreferenceSaveSchema, tablePreferenceTargetSchema } from './tablePreferences';
import { validateColumnPatches } from './tableColumnPatches';
import { validateIndexPatches } from './tableIndexPatches';
import { tableRenameAcknowledgements, validateTableRenameName } from './tableRename';
import { tableAutoIncrementKnownAcknowledgements, validateTableAutoIncrement } from './tableAutoIncrement';
import { tableCommentAcknowledgements, validateTableComment } from './tableComment';
import { tableDropAcknowledgements } from './tableDrop';
import { tableTruncateAcknowledgements } from './tableTruncate';
import { databaseCreateAcknowledgements, validateDatabaseCreateName } from './databaseCreate';
import { tableDefaultEncodingAcknowledgements } from './tableDefaultEncoding';
import { validateForeignKeyPatches } from './tableForeignKeyPatches';
import { foreignKeyAcknowledgementIds, foreignKeyTaskLimits } from './tableForeignKeyTasks';
const foreignKeyTargetName = z.string().min(1).max(64).refine(value => !value.includes('\0'), '外键目标名称不能含 NUL');
import { indexAcknowledgementIds } from './tableIndexTasks';
import { completionLimits } from './sqlCompletion';
import {completionIdentifier} from './completionLexical';
import { objectDefinitionInputSchema } from './objectDefinition';
import {postgresDefinitionReadSchema,structureSearchInputSchema,structureSearchContinueSchema,structureSearchReleaseSchema} from './databaseSearch';
import {dataSearchInputSchema,dataSearchNextSchema,dataSearchReleaseSchema} from './dataSearch';
import {dataSearchCatalogueSchema} from './dataSearchCatalogue';
import{dataSearchRecordReadSchema,dataSearchRecordsReleaseSchema}from'./dataSearchRecords';
import { tableCopySourceReadSchema, tableCopySourceReleaseSchema } from './tableCopySource';
import { copyInsertSqlInputSchema } from './copyInsertSql';
import{savedQuerySearchInputSchema,savedQuerySearchNextSchema,savedQuerySearchReleaseSchema,savedQueryReadSchema,savedQueryReadBatchSchema,savedQueryReadTextSchema,savedQueryExportSqlSchema,savedQueryImportSqlSchema}from'./savedQuerySearch';
const queryDatabaseContext=z.discriminatedUnion('state',[z.object({state:z.literal('known'),database:z.string().min(1).max(256).refine(value=>!value.includes('\0')).nullable()}).strict(),z.object({state:z.literal('unknown')}).strict()]);
const completionName=z.string().min(1).max(64).refine(completionIdentifier,'补全对象名必须是合法BMP标识符');
const completionPrefix=z.string().max(completionLimits.prefixUnits).refine(value=>value===''||completionIdentifier(value),'补全前缀含无效字符');

const databaseDropName = z.string().superRefine((value, context) => { try { validateDatabaseDropName(value); } catch (error) { context.addIssue({ code: 'custom', message: error instanceof Error ? error.message : '数据库名称无效' }); } });
const id = z.string().min(1).max(200);
const name = z.string().min(1).max(256);
const text = z.string().max(20_000_000);
const empty = z.object({}).strict();
const port = z.number().int().min(1).max(65535);
const cell = z.union([z.string(), z.number().finite(), z.boolean(), z.null(), z.object({ type: z.literal('binary'), base64: z.string() }).strict()]);
/** 数据库列名和文件表头允许 __proto__；逐自有字段校验并安全重建，不读取继承属性或访问器。 */
function ownRecord<T>(valueSchema: z.ZodType<T>, label: string) { return z.unknown().transform((input, context): Record<string, T> => {
  if (!input || typeof input !== 'object' || Array.isArray(input) || ![Object.prototype, null].includes(Object.getPrototypeOf(input))) {
    context.addIssue({ code: 'custom', message: `${label}必须是普通字段对象` }); return z.NEVER;
  }
  const entries: [string, T][] = [];
  for (const key of Reflect.ownKeys(input)) {
    const descriptor = Object.getOwnPropertyDescriptor(input, key)!;
    if (typeof key !== 'string' || !descriptor.enumerable || !Object.hasOwn(descriptor, 'value')) {
      context.addIssue({ code: 'custom', message: `${label}只接受自有、可枚举的文本字段名和值` }); return z.NEVER;
    }
    const parsed = valueSchema.safeParse(descriptor.value);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) context.addIssue({ code: 'custom', path: [key, ...issue.path], message: issue.message });
      return z.NEVER;
    }
    entries.push([key, parsed.data]);
  }
  return Object.fromEntries(entries);
}); }
const row = ownRecord(cell, '数据行');
const ssh = z.object({ enabled: z.boolean(), host: z.string().max(512), port, user: z.string().max(256), password: z.string().optional(), hasPassword: z.boolean().optional(), privateKeyPath: z.string().optional(), passphrase: z.string().optional(), hasPassphrase: z.boolean().optional(), hostFingerprint: z.string().optional() }).strict();
const networkConnectionSchema = z.object({ id: z.string().max(200), name, group: z.string().max(100), color: z.string().regex(/^#[0-9a-fA-F]{6}$/), dialect: z.enum(['mysql','mariadb']), host: z.string().min(1).max(512), port, user: z.string().max(256), database: z.string().max(256).optional(), pendingFiles: z.array(z.enum(connectionFileRequirements)).max(4).optional(), password: z.string().optional(), rememberPassword: z.boolean().optional(), hasPassword: z.boolean().optional(), ssh: ssh.optional(), tls: z.object({ enabled: z.boolean(), rejectUnauthorized: z.boolean(), caPath: z.string().optional(), certPath: z.string().optional(), keyPath: z.string().optional(), passphrase: z.string().max(tlsPassphraseMaxLength, tlsCredentialMessages.invalid).refine(validTlsPassphrase, tlsCredentialMessages.invalid).optional(), hasPassphrase: z.boolean().optional() }).strict().optional() }).strict();
/** 方言严格决定字段合同，SQLite不得夹带网络地址、凭据、SSH或TLS。 */
export const connectionSchema = z.discriminatedUnion('dialect', [networkConnectionSchema, networkConnectionSchema.extend({ dialect: z.literal('postgresql') }), z.object({
  id: z.string().max(200), name, group: z.string().max(100), color: z.string().regex(/^#[0-9a-fA-F]{6}$/), dialect: z.literal('sqlite'),
  sqlite: z.object({
    filePath: z.string().min(1).max(32768).refine(value => !value.includes('\0')).optional(),
    fileName: z.string().min(1).max(256).refine(value => !/[\\/\0]/.test(value) && value !== '.' && value !== '..').optional(),
    fileToken: z.string().min(1).max(200).optional(), readOnly: z.boolean(), busyTimeoutMs: z.number().int().min(0).max(5000),
  }).strict(), pendingFiles: z.array(z.literal('sqliteDatabase')).max(1).optional(),
}).strict()]);
const target = { connectionId: id, database: name, table: name };
const changes = z.array(z.discriminatedUnion('kind', [z.object({ kind: z.literal('insert'), values: row }).strict(), z.object({ kind: z.literal('update'), before: row, values: row }).strict(), z.object({ kind: z.literal('delete'), before: row }).strict()])).min(1).max(5000);
/** 公共IPC只准入已支持驱动的严格值集合；实际执行仍按绑定会话重新核对，调用方不能指定方言绕过校验。 */
const queryParameters = z.array(z.object({ name: z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,63}$/), type: z.enum(queryParameterTypes), value: z.string().max(65536).optional() }).strict()).max(200).superRefine((input, context) => {
  if (new Set(input.map(parameter => parameter.name)).size !== input.length) { context.addIssue({ code: 'custom', message: '查询参数名称重复' }); return; }
  try { validateQueryParameters(input, 38, true); }
  catch { try { validateSqliteQueryParameters(input); } catch { context.addIssue({ code: 'custom', message: '查询参数值或整组预算无效' }); } }
});
const index = z.object({ name, unique: z.boolean(), columns: z.array(name).min(1) }).strict();
const foreignKey = z.object({ name, columns: z.array(name).min(1), referencedDatabase: name, referencedTable: name, referencedColumns: z.array(name).min(1), onUpdate: z.enum(['RESTRICT','CASCADE','SET NULL','NO ACTION']), onDelete: z.enum(['RESTRICT','CASCADE','SET NULL','NO ACTION']) }).strict();
const fileOptions = { ...target, fileToken: id, format: z.enum(['csv','json','sql']), encoding: z.enum(['utf8','utf16le','gb18030']), taskId: id };
/** 预检映射仅保留自有数据字段；列名允许原型同名，数量、名称和目标唯一性仍严格受限。 */
const fileImportPreflightMapping = ownRecord(name, '预检映射').superRefine((mapping, context) => {
  const entries = Object.entries(mapping);
  if (entries.length > 1000) context.addIssue({ code: 'custom', message: '预检映射最多允许1000项' });
  const targets = new Set<string>();
  for (const [source, destination] of entries) {
    try { importSourceColumn(source); } catch { context.addIssue({ code: 'custom', path: [source], message: '源字段名最多256个字符且须为完整Unicode' }); }
    if (targets.has(destination)) context.addIssue({ code: 'custom', path: [source], message: '预检映射不能重复使用目标字段' });
    targets.add(destination);
  }
});
/** 先核原始属性再交给对象校验，不把继承值、访问器或不可枚举配置提升为授权。 */
const fileImportPreflightSchema = ownRecord(z.unknown(), '导入预检参数').superRefine((input, context) => {
  const required = ['connectionId', 'database', 'table', 'fileToken', 'taskId', 'format', 'encoding', 'mapping'];
  const allowed = new Set([...required, 'csvDelimiter', 'csvHasHeader', 'csvRowRange', 'expectedSource', 'batchToken', 'xmlOptions', 'txtOptions', 'excelOptions', 'conflict']);
  for (const key of Object.keys(input)) if (!allowed.has(key)) context.addIssue({ code: 'custom', path: [key], message: '导入预检包含未声明参数' });
  for (const key of required) if (!Object.hasOwn(input, key)) context.addIssue({ code: 'custom', path: [key], message: '导入预检缺少必需的自有参数' });
}).pipe(z.object({
  ...target, fileToken: id, taskId: id, format: z.enum(recordImportFormats), xmlOptions: xmlImportOptionsSchema.optional(), txtOptions: txtImportOptionsSchema.optional(), excelOptions: excelImportOptionsSchema.optional(), encoding: z.enum(['utf8', 'utf16le', 'gb18030']),
  csvDelimiter: z.enum(csvImportDelimiters).optional(), csvHasHeader: z.boolean().optional(), csvRowRange: importRecordRangeSchema.optional(), expectedSource: importFileSourceSchema.optional(), batchToken: id.optional(), conflict: fileImportConflictSelectionSchema.optional(), mapping: fileImportPreflightMapping
}).strict().superRefine((input, context) => {
  if (Object.hasOwn(input, 'csvDelimiter') && (input.format !== 'csv' || input.csvDelimiter === undefined)) context.addIssue({ code: 'custom', path: ['csvDelimiter'], message: '分隔符只适用于CSV预检，且必须为逗号、分号或Tab' });
  if (Object.hasOwn(input, 'csvHasHeader') && (input.format !== 'csv' || typeof input.csvHasHeader !== 'boolean')) context.addIssue({ code: 'custom', path: ['csvHasHeader'], message: '首行字段名配置只适用于CSV预检，且必须为布尔值' });
  if (Object.hasOwn(input, 'conflict') && (!input.batchToken || !input.conflict)) context.addIssue({ code: 'custom', path: ['conflict'], message: importBatchInvalid });
  if (Object.hasOwn(input, 'batchToken') && (!input.batchToken || !input.expectedSource)) context.addIssue({ code: 'custom', path: ['batchToken'], message: importBatchInvalid });
  if (!validCsvRange(input)) context.addIssue({ code: 'custom', path: ['csvRowRange'], message: csvRangeInvalid });
  if (!validTxtImport(input)) context.addIssue({ code: 'custom', path: ['txtOptions'], message: txtImportZh.invalid });
  if (!validExcelImport(input)) context.addIssue({ code: 'custom', path: ['excelOptions'], message: excelImportZh.missing });
  if (!validXmlImport(input)) context.addIssue({ code: 'custom', path: ['xmlOptions'], message: xmlImportZh.invalid });
  if (Object.hasOwn(input, 'expectedSource') && input.expectedSource === undefined) context.addIssue({ code: 'custom', path: ['expectedSource'], message: '原文件指纹不能显式留空' });
  // 仅新表的完整来源绑定允许JSON空键等原始源身份；普通预检保留既有名称约定。
  if (!input.expectedSource) for (const source of Object.keys(input.mapping)) if (!name.safeParse(source).success) context.addIssue({ code: 'custom', path: ['mapping', source], message: '普通预检源字段名必须为1至256个字符' });
}));
const excelSheet = { fileToken: id, sheetId: id, ...excelRowRangeShape, protocol: z.enum(['plain','dbark-v1']) };
/** custom 保留已校验结果引用，避免 Zod 深拷贝十万行；主进程仍完整校验每个字段。 */
const resultExportData = z.custom<ResultExportData>().superRefine((value, context) => {
  try { validateResultExportData(value); }
  catch (error) { context.addIssue({ code: 'custom', message: error instanceof Error ? error.message : '结果导出数据无效' }); }
});
/** IPC 同时约束单项形状及整个集合体积，错误由共享校验返回中文说明。 */
const tablePage = z.object({ ...target, page: z.number().int().min(1).max(maxTablePage), pageSize: z.number().int().min(1).max(1000), filters: z.array(filterRule).max(FILTER_LIMITS.conditions), filterMode: z.enum(['all','any']).optional(), filterGroup:filterGroupSchema.optional(), sort: sortRulesSchema }).strict().superRefine((input, context) => {
  try { validateFilterGroup(input.filters, input.filterMode, input.filterGroup); }
  catch (error) { context.addIssue({ code: 'custom', path: ['filters'], message: error instanceof Error ? error.message : '筛选条件无效' }); }
});
/** 构成最终分页schema后再包原始输入门，safeExtend仍共用同一严格字段与交叉校验。 */
function guardedTablePage<S extends z.ZodType>(schema:S){return z.unknown().transform((input,context):z.output<S>=>{
  try{assertFilterGroupInput(input);return schema.parse(input);}
  catch(reason){context.addIssue({code:'custom',message:reason instanceof Error?reason.message:'筛选条件无效'});return z.NEVER;}
});}
/** 先检查原输入，再交给对象schema；解析后的自有字段无法证明原型来源。 */
const settingsRawWriteSchema = z.unknown().superRefine((raw, context) => {
  if (!raw || typeof raw !== 'object') return;
  try { assertSqlKeywordCaseWrite(raw as { sqlKeywordCase?: unknown }); assertSqlExpressionWidthWrite(raw as { sqlExpressionWidth?: unknown }); assertQueryLayoutWrite(raw as { tabs?: unknown }); assertQueryFileSourceSettings(raw as { tabs?: unknown }); assertObjectBrowserTabs(raw as { tabs?: unknown }); assertQueryTabPinWrite(raw as { tabs?: unknown }); }
  catch (error) { context.addIssue({ code: z.ZodIssueCode.custom, message: error instanceof Error ? error.message : '查询布局无效' }); }
});
const tableChangeShape = { ...target, changes, searchRecordRef: z.uuid().optional(), queryRecord: mysqlQueryRecordRefSchema.optional() };
const checkTableChangeSource = (input: z.infer<typeof tableChangeSchema>, context: z.RefinementCtx) => {
  if (!input.queryRecord) return;
  const creating = input.queryRecord.operation === 'new';
  const operation = creating ? 'insert' : input.queryRecord.operation ?? 'update';
  if (input.searchRecordRef || !input.changes.length || input.changes.length > mysqlQueryBatchLimits.rows ||
      creating && input.changes.length !== 1 ||
      input.changes.some(change => change.kind !== operation || change.kind === 'update' && !Object.keys(change.values).length))
    context.addIssue({ code: 'custom', message: '查询原记录的变更必须与选定操作一致' });
};
const tableChangeSchema = z.object(tableChangeShape).strict();

export const commandSchemas: Record<Command, z.ZodType> = {
  'record.templates.list': recordTemplateTargetSchema, 'record.templates.save': recordTemplateSaveSchema, 'record.templates.rename': recordTemplateRenameSchema, 'record.templates.delete': recordTemplateSelectSchema, 'record.templates.read': recordTemplateSelectSchema,
  'sqlite.tableLayout.get': sqliteLayoutTargetSchema, 'sqlite.tableLayout.save': sqliteLayoutSaveSchema, 'sqlite.tableLayout.reset': sqliteLayoutResetSchema,
  'sqlite.tablePresets.list': sqliteTablePresetTargetSchema, 'sqlite.tablePresets.save': sqliteTablePresetSaveSchema, 'sqlite.tablePresets.delete': sqliteTablePresetSelectSchema, 'sqlite.tablePresets.read': sqliteTablePresetSelectSchema,
  'postgres.completion': postgresCompletionSchema,
  'postgres.resultOrigins': postgresResultOriginsSchema,
  'postgres.queryRecordPage': postgresQueryRecordPageSchema,
  'mysql.queryRelation': mysqlQueryRelationSchema,
  'mysql.queryRecordEdit': mysqlQueryRecordEditSchema,
  'mysql.queryBatchEdit': mysqlQueryBatchEditSchema,
  'mysql.queryReplaceColumns': mysqlQueryReplaceColumnsSchema,
  'mysql.queryRowSql': queryRowSqlSchema,
  'sqlite.queryRowSql': queryRowSqlSchema,
  'mysql.resultOriginOpen': mysqlResultOriginOpenSchema,
  'postgres.storage.read': postgresStorageReadSchema,
  'postgres.storage.detail': postgresStorageDetailSchema,
  'postgres.relationMaintenance.read': postgresStructureInputSchema,
  'postgres.relationMaintenance.preview': postgresRelationMaintenancePreviewSchema,
  'postgres.relationMaintenance.apply': postgresRelationMaintenanceApplySchema,
  'postgres.partitionManage.read': postgresStructureInputSchema,
  'postgres.partitionManage.preview': postgresPartitionManagePreviewSchema,
  'postgres.partitionManage.apply': postgresPartitionManageApplySchema,
  'postgres.extensionManage.read': postgresCreateTableSchemasSchema,
  'postgres.extensionManage.preview': postgresExtensionPreviewSchema,
  'postgres.extensionManage.apply': postgresExtensionApplySchema,
  'postgres.databaseManage.read': postgresCreateTableSchemasSchema,
  'postgres.databaseManage.preview': postgresDatabaseManagePreviewSchema,
  'postgres.databaseManage.apply': postgresDatabaseManageApplySchema,
  'postgres.schemaManage.read': postgresSchemaReadSchema,
  'postgres.schemaManage.preview': postgresSchemaPreviewSchema,
  'postgres.schemaManage.apply': postgresSchemaApplySchema,
  'postgres.createTable.schemas': postgresCreateTableSchemasSchema,
  'postgres.createTable.preview': postgresCreateTablePreviewSchema,
  'postgres.createTable.apply': postgresCreateTableApplySchema,
  'postgres.createTable.copy.preview': postgresTableCopyPreviewSchema,
  'postgres.createTable.copy.apply': postgresTableCopyApplySchema,
  'postgres.createTable.staged.preview': postgresStagedTablePreviewSchema,
  'postgres.createTable.staged.apply': postgresTableCopyApplySchema.required({ taskId: true }),
  'postgres.createTable.staged.release': postgresStagedTableReleaseSchema,
  'postgres.createTable.sqlite.preview': sqlitePostgresCreatePreviewSchema,
  'postgres.createTable.sqlite.apply': sqlitePostgresCreateApplySchema,
  'postgres.createTable.sqlite.release': sqlitePostgresCreateReleaseSchema,
  'mysql.createTable.sqlite.preview': sqliteMysqlCreatePreviewSchema,
  'mysql.createTable.sqlite.apply': sqliteMysqlCreateApplySchema,
  'mysql.createTable.sqlite.release': sqliteMysqlCreateReleaseSchema,
  'postgres.createView.preview': postgresCreateViewPreviewSchema,
  'postgres.createView.apply': postgresCreateTableApplySchema,
  'postgres.createView.inspectQuery': postgresViewQueryInspectSchema,
  'postgres.queryBuilder.catalogue': postgresQueryBuilderCatalogueSchema,
  'postgres.queryBuilder.describe': postgresQueryBuilderTargetSchema,
  'postgres.queryBuilder.describeJoin': postgresQueryBuilderDescribeJoinSchema,
  'postgres.queryBuilder.joinKeys': postgresQueryBuilderJoinKeysSchema,
  'postgres.queryBuilder.inspect': postgresQueryBuilderInspectSchema,
  'postgres.editView.preview': postgresEditViewPreviewSchema,
  'postgres.editView.apply': postgresCreateTableApplySchema,
  'postgres.tableManage.preview': postgresTableManagePreviewSchema,
  'postgres.tableManage.apply': postgresTableManageApplySchema,
  'postgres.viewManage.preview': postgresViewManagePreviewSchema,
  'postgres.viewManage.apply': postgresCreateTableApplySchema,
  'postgres.materializedRefresh.preview': postgresMaterializedRefreshSchema,
  'postgres.materializedRefresh.apply': postgresCreateTableApplySchema,
  'postgres.sequence.read': postgresSequenceReadSchema,
  'postgres.sequence.preview': postgresSequenceCreateSchema,
  'postgres.sequence.apply': postgresCreateTableApplySchema,
  'postgres.sequence.manage.preview': postgresSequenceManageSchema,
  'postgres.sequence.manage.apply': postgresCreateTableApplySchema,
  'postgres.sequence.targets': postgresSequenceTargetsSchema,
  'postgres.structure.read': postgresStructureReadSchema,
  'postgres.structure.definition': postgresDefinitionReadSchema,
  'postgres.structure.queryDefinition': postgresQueryObjectDefinitionSchema,
  'postgres.structure.dependencies': postgresStructureInputSchema,
  'postgres.routine.read': postgresRoutineReadSchema,
  'postgres.routine.dependencies': postgresRoutineDependencySchema,
  'postgres.routine.ownerTargets': postgresRoutineOwnerTargetsSchema,
  'postgres.routine.create.preview': postgresRoutineCreateSchema,
  'postgres.routine.create.apply': postgresCreateTableApplySchema,
  'postgres.routine.manage.preview': postgresRoutineManageSchema,
  'postgres.routine.manage.apply': postgresCreateTableApplySchema,
  'postgres.columnEdit.preview': postgresColumnPreviewSchema, 'postgres.columnEdit.apply': postgresColumnApplySchema,
  'postgres.indexEdit.preview': postgresIndexPreviewSchema, 'postgres.indexEdit.apply': postgresIndexApplySchema,
  'postgres.keyEdit.preview': postgresKeyPreviewSchema, 'postgres.keyEdit.apply': postgresKeyApplySchema,
  'postgres.foreignEdit.targets': postgresForeignTargetsSchema, 'postgres.foreignEdit.preview': postgresForeignPreviewSchema,
  'postgres.foreignEdit.apply': postgresForeignApplySchema,
  'postgres.checkEdit.preview': postgresCheckPreviewSchema, 'postgres.checkEdit.apply': postgresCheckApplySchema,
  'postgres.table.exportChoose': postgresTableExportChooseSchema, 'postgres.table.export': z.union([postgresTableExportSchema, postgresBackupSetSchema]),
  'postgres.query.export': postgresQueryExportSchema,
  'postgres.roles.read': postgresRolesSchema,
  'postgres.roles.create.preview': postgresRoleCreateDraftSchema,
  'postgres.roles.create.apply': postgresRoleCreateApplySchema,
  'postgres.roles.password.preview': postgresRolePasswordDraftSchema,
  'postgres.roles.password.apply': postgresRolePasswordApplySchema,
  'postgres.roles.attributes.preview': postgresRoleAttributesDraftSchema,
  'postgres.roles.attributes.apply': postgresMembershipApplySchema,
  'postgres.roles.passwordReset.preview': postgresRolePasswordResetDraftSchema,
  'postgres.roles.passwordReset.apply': postgresRolePasswordApplySchema,
  'postgres.roles.rename.preview': postgresRoleRenameDraftSchema,
  'postgres.roles.rename.apply': postgresMembershipApplySchema,
  'postgres.roles.tablePrivileges.preview': postgresTablePrivilegeDraftSchema,
  'postgres.roles.tablePrivileges.apply': postgresMembershipApplySchema,
  'postgres.roles.columnPrivileges.preview': postgresColumnPrivilegeDraftSchema,
  'postgres.roles.columnPrivileges.apply': postgresMembershipApplySchema,
  'postgres.roles.scopedPrivileges.preview': postgresScopedPrivilegeDraftSchema,
  'postgres.roles.scopedPrivileges.apply': postgresMembershipApplySchema,
  'postgres.roles.membership.preview': postgresMembershipPreviewSchema,
  'postgres.roles.membership.apply': postgresMembershipApplySchema,
  'postgres.workbookExport': postgresWorkbookExportSchema,
  'mysql.workbookExport': mysqlWorkbookExportSchema,
  'postgres.backup.catalogue': postgresBackupCatalogueSchema,
  'postgres.backup.nativeCatalogue': postgresBackupCatalogueSchema,
  'postgres.backup.chooseDumpTool': postgresDatabaseBackupToolSchema,
  'postgres.backup.chooseDatabaseFile': postgresDatabaseBackupChooseSchema,
  'postgres.backup.database': postgresDatabaseBackupExecuteSchema,
  'mysql.backup.chooseTool': z.object({}).strict(), 'mysql.backup.chooseFile': mysqlDatabaseBackupChooseSchema,
  'mysql.backup.database': mysqlDatabaseBackupExecuteSchema,
  'mysql.dataTransfer.preview': mysqlDataTransferPreviewSchema,
  'mysql.dataTransfer.fields': mysqlDataTransferFieldsSchema,
  'mysql.dataTransfer.dependencies': mysqlDataTransferDependenciesSchema,
  'mysql.dataTransfer.apply': mysqlDataTransferApplySchema,
  'mysql.dataTransfer.release': mysqlDataTransferReleaseSchema,
  'mysql.dataTransfer.crossPreview': crossEngineTransferPreviewSchema,
  'mysql.dataTransfer.crossCompare': crossEngineTransferCompareCommandSchema,
  'mysql.dataTransfer.crossCompareStructure': crossEngineStructureCompareSchema,
  'mysql.dataTransfer.crossExportStructureSql': crossEngineStructureExportSchema,
  'mysql.dataTransfer.crossApplyStructure': crossEngineStructureApplySchema,
  'mysql.dataTransfer.crossApplyStructureBatch': crossEngineStructureBatchApplySchema,
  'mysql.dataTransfer.crossComparePage': crossEngineComparePageSchema,
  'mysql.dataTransfer.crossCompareRecord': crossEngineCompareRecordSchema,
  'mysql.dataTransfer.crossCompareFillSelection': crossEngineCompareFillSchema,
  'mysql.dataTransfer.crossCompareBatchSelection': crossEngineCompareBatchSelectionSchema,
  'mysql.dataTransfer.crossCompareSelectionPage': crossEngineCompareSelectionPageSchema,
  'mysql.dataTransfer.crossCompareRelease': crossEngineCompareReleaseSchema,
  'mysql.dataTransfer.crossApply': crossEngineTransferApplySchema,
  'mysql.dataTransfer.crossRelease': postgresMysqlTransferReleaseSchema,
  'mysql.dataTransfer.sqlitePreview': sqliteMysqlTransferPreviewSchema,
  'mysql.dataTransfer.sqliteApply': sqliteMysqlTransferApplySchema,
  'mysql.stagedTable.preview': mysqlStagedTablePreviewSchema,
  'mysql.stagedTable.apply': mysqlStagedTableApplySchema,
  'mysql.stagedTable.release': mysqlStagedTableReleaseSchema,
  'mysql.backup.tables': mysqlBackupTablesSchema,
  'mysql.sqlFile.choose': mysqlSqlFilePickSchema, 'mysql.sqlFile.execute': mysqlSqlFileExecuteSchema,
  'mysql.sqlFile.inspect': mysqlSqlFileInspectionSchema, 'mysql.sqlFile.cancelInspection': mysqlSqlFileCancelInspectionSchema,
  'postgres.sqlFile.choose': postgresSqlFilePickSchema, 'postgres.sqlFile.execute': postgresSqlFileExecuteSchema,
  'postgres.sqlFile.target': postgresSqlFileChooseSchema,
  'postgres.sqlFile.inspect': postgresSqlFileInspectionSchema, 'postgres.sqlFile.cancelInspection': postgresSqlFileInspectionCancelSchema,
  'postgres.table.importChoose': postgresTableImportChooseSchema, 'postgres.table.importCheck': postgresTableImportCheckSchema, 'postgres.table.import': postgresTableImportSchema,
  'postgres.table.importSqlitePreview': postgresSqliteImportPreviewSchema,
  'postgres.table.page': postgresTablePageSchema,
  'postgres.table.collect': postgresTableCollectSchema,
  'postgres.table.draft.save': postgresTablePreviewSchema,
  'postgres.table.draft.restore': postgresTableReleaseSchema,
  'postgres.table.values': postgresTableValuesSchema,
  'postgres.table.statistics': postgresTableStatisticsSchema,
  'postgres.table.histogram': postgresTableHistogramSchema,
  'postgres.table.calendar': postgresTableCalendarSchema,
  'postgres.table.references': postgresTableReferenceSchema,
  'postgres.table.related': postgresRelatedTableSchema,
  'postgres.table.layout.get': postgresLayoutSchemas.target,
  'postgres.table.layout.save': postgresLayoutSchemas.save,
  'postgres.table.layout.reset': postgresLayoutSchemas.reset,
  'postgres.table.presets.list': postgresTablePresetListSchema,
  'postgres.table.presets.save': postgresTablePresetSaveSchema,
  'postgres.table.presets.delete': postgresTablePresetSelectSchema,
  'postgres.table.presets.read': postgresTablePresetSelectSchema,
  'postgres.table.presets.open': postgresTablePresetOpenSchema,
  'postgres.table.preview': postgresTablePreviewSchema,
  'postgres.table.recordMatchKeys': postgresTableReleaseSchema,
  'postgres.table.recordMatchPreview': postgresRecordMatchPreviewSchema,
  'postgres.table.filteredUpdate': postgresFilteredUpdateSchema,
  'postgres.table.filteredDelete': postgresTableReleaseSchema,
  'postgres.table.apply': postgresTableApplySchema,
  'postgres.table.release': postgresTableReleaseCommandSchema,
  'sqlite.tablePage': sqliteTablePageSchema,
  'sqlite.valueOptions': sqliteValueOptionsInputSchema,
  'sqlite.calendar': sqliteCalendarInputSchema,
  'sqlite.statistics': sqliteStatisticsInputSchema,
  'postgres.compareData.batchPreview': postgresBatchSyncPreviewSchema,
  'postgres.compareData.batchApply': postgresBatchSyncApplySchema,
  'postgres.compareData.syncPreview': postgresDataSyncPreviewSchema,
  'postgres.compareData.syncApply': postgresDataSyncApplySchema,
  'mysql.compareData.batchPreview': mysqlBatchSyncPreviewSchema,
  'mysql.compareData.batchApply': batchSyncApplySchema,
  'mysql.compareData.syncPreview': postgresDataSyncPreviewSchema,
  'mysql.compareData.syncApply': postgresDataSyncApplySchema,
  'dataSync.exportSqlReview': dataSyncSqlReviewSchema,
  'mysql.compareData': mysqlDataCompareSchema,
  'mysql.join.preview': mysqlJoinPreviewSchema,
  'mysql.join.previewCancel': z.object({ taskId: z.string().uuid() }).strict(),
  'mysql.view.inspectQuery': mysqlViewQueryInspectSchema,
  'mysql.view.dependencies': mysqlViewDependenciesSchema,
  'mysql.view.renamePreview': mysqlViewRenamePreviewSchema, 'mysql.view.renameApply': mysqlViewRenameApplySchema,
  'mysql.compareData.catalogue': postgresDataCompareCatalogueSchema,
  'mysql.schemaCompare.catalogue': schemaCompareCatalogueSchema,
  'mysql.compareData.cancel': z.object({ taskId: z.uuid() }).strict(),
  'postgres.compareData': postgresDataCompareSchema,
  'postgres.compareData.catalogue': postgresDataCompareCatalogueSchema,
  'postgres.structureCompare.catalogue': postgresStructureCatalogueSchema,
  'postgres.structureCompare.schemas': postgresStructureSchemasSchema,
  'postgres.structureCompare.dependencies': postgresStructureDependenciesSchema,
  'postgres.tableTransfer.preview': postgresTableTransferPreviewSchema,
  'postgres.tableTransfer.apply': postgresTableTransferApplySchema,
  'postgres.tableTransfer.batch.preview': postgresTableTransferBatchPreviewSchema,
  'postgres.tableTransfer.batch.apply': postgresTableTransferBatchApplySchema,
  'postgres.tableTransfer.cancel': z.object({ taskId: z.uuid() }).strict(),
  'postgres.structureCompare.read': postgresStructureCompareSchema,
  'postgres.structureCompare.preview': postgresStructureSyncPreviewSchema,
  'postgres.structureCompare.apply': postgresStructureSyncApplySchema,
  'postgres.structureCompare.batch.preview': postgresStructureBatchPreviewSchema,
  'postgres.structureCompare.batch.apply': postgresStructureBatchApplySchema,
  'postgres.structureCompare.view.read': postgresViewCompareSchema,
  'postgres.structureCompare.view.preview': postgresViewSyncPreviewSchema,
  'postgres.structureCompare.view.apply': postgresViewSyncApplySchema,
  'postgres.structureCompare.view.batch.preview': postgresViewBatchPreviewSchema,
  'postgres.structureCompare.view.batch.apply': postgresViewBatchApplySchema,
  'postgres.structureCompare.exportSql': z.object({ token: z.uuid() }).strict(),
  'sqlite.structureCompare.exportSql': z.object({ previewId: z.uuid() }).strict(),
  'sqlite.structureCompare.apply': sqliteStructureSyncApplySchema,
  'postgres.compareData.cancel': z.object({ taskId: z.uuid() }).strict(),
  'sqlite.compareData': sqliteDataCompareSchema,
  'sqlite.compareNetworkData': sqliteNetworkCompareSchema,
  'sqlite.networkStructure.inspect': sqliteNetworkStructureInspectSchema,
  'sqlite.networkIndexes.inspect': sqliteNetworkStructureInspectSchema,
  'sqlite.compareData.cancel': z.object({ taskId: id }).strict(),
  'sqlite.compareSync.batchPreview': sqliteBatchSyncPreviewSchema,
  'sqlite.compareSync.batchApply': batchSyncApplySchema,
  'sqlite.compareSync.preview': sqliteDataSyncPreviewSchema,
  'sqlite.compareSync.apply': sqliteTableEditApplySchema,
  'sqlite.schemaScript': sqliteSchemaScriptSchema,
  'sqlite.countRows': sqliteRowCountInputSchema,
  'sqlite.relationships': sqliteRelationshipsInputSchema,
  'sqlite.referencePage': sqliteReferenceInputSchema,
  'sqlite.incomingPage': sqliteIncomingInputSchema,
  'sqlite.tableExport': sqliteTableExportSchema,
  'sqlite.workbookExport': sqliteWorkbookExportSchema,
  'sqlite.queryExport': sqliteQueryExportSchema,
  'sqlite.syntaxCheck': z.object({sessionId: id, taskId: id, sql: z.string().max(sqlSyntaxCheckLimits.sourceUnits)}).strict(),
  'sqlite.queryExportParameterNames': sqliteQueryExportSourceSchema,
  'sqliteDraftFiles.save': sqliteDraftSaveSchema,
  'sqliteDraftFiles.open': sqliteDraftOpenSchema,
  'sqliteDraftFiles.restore': sqliteDraftRestoreSchema,
  'sqlite.tableEdit.preview': sqliteTableEditPreviewSchema,
  'sqlite.tableEdit.apply': sqliteTableEditApplySchema.extend({ includeWriteTrace: z.literal(true).optional() }),
  'sqlite.tableEdit.release': sqliteTableEditReleaseSchema,
  'sqlite.tableCreate.preview': sqliteTableCreatePreviewSchema,
  'sqlite.tableCreate.apply': sqliteTableCreateApplySchema,
  'sqlite.tableCreate.release': sqliteTableCreateReleaseSchema,
  'sqlite.tableImport.inspect': sqliteTableImportInspectSchema,
  'sqlite.tableImport.inspectPostgres': sqliteImportPostgresSchema,
  'sqlite.tableImport.inspectMysql': sqliteImportMysqlSchema,
  'sqlite.tableImport.inspectRecords': sqliteTableImportInspectRecordsSchema,
  'sqlite.tableImport.preview': sqliteTableImportPreviewSchema,
  'sqlite.tableImport.previewRecords': sqliteTableImportPreviewRecordsSchema,
  'sqlite.tableImport.apply': sqliteTableImportApplySchema,
  'sqlite.tableImport.release': sqliteTableImportReleaseSchema,
  'sqlite.importSource.inspect': sqliteImportSourceInspectSchema,
  'sqlite.importSource.release': sqliteImportSourceReleaseSchema,
  'sqlite.objects.inspect': sqliteObjectsInspectSchema,
  'sqlite.tableMaintenance.inspect': sqliteTableMaintenanceInspectSchema,
  'sqlite.tableRename.inspect': sqliteTableRenameInspectSchema,
  'sqlite.tableRebuild.inspect': sqliteTableRebuildInspectSchema,
  'sqlite.columns.inspect': sqliteColumnsInspectSchema,
  'sqlite.objects.preview': sqliteObjectsPreviewSchema,
  'sqlite.view.dependencies': sqliteViewDependenciesSchema,
  'sqlite.tableTransfer.dependencies': sqliteTransferDependenciesSchema,
  'sqlite.view.inspectQuery': sqliteViewQueryInspectSchema,
  'sqlite.queryBuilder.describe': sqliteQueryBuilderTargetSchema,
  'sqlite.queryBuilder.describeJoin': sqliteQueryBuilderDescribeJoinSchema,
  'sqlite.queryBuilder.joinKeys': sqliteQueryBuilderJoinKeysSchema,
  'sqlite.queryBuilder.inspect': sqliteQueryBuilderInspectSchema,
  'sqlite.tableMaintenance.preview': sqliteTableMaintenancePreviewSchema,
  'sqlite.tableRename.preview': sqliteTableRenamePreviewSchema,
  'sqlite.tableRebuild.preview': sqliteTableRebuildPreviewSchema,
  'sqlite.columns.preview': sqliteColumnsPreviewSchema,
  'sqlite.objects.apply': sqliteObjectsApplySchema,
  'sqlite.tableMaintenance.apply': sqliteTableMaintenanceApplySchema,
  'sqlite.tableRename.apply': sqliteTableRenameApplySchema,
  'sqlite.tableRebuild.apply': sqliteTableRebuildApplySchema,
  'sqlite.columns.apply': sqliteColumnsApplySchema,
  'sqlite.objects.release': sqliteObjectsReleaseSchema,
  'sqlite.tableMaintenance.release': sqliteTableMaintenanceReleaseSchema,
  'sqlite.tableRename.release': sqliteTableRenameReleaseSchema,
  'sqlite.tableRebuild.release': sqliteTableRebuildReleaseSchema,
  'sqlite.columns.release': sqliteColumnsReleaseSchema,
  'sqlite.indexes.inspect': sqliteIndexesInspectSchema,
  'sqlite.indexes.preview': sqliteIndexesPreviewSchema,
  'sqlite.indexes.apply': sqliteIndexesApplySchema,
  'sqlite.indexes.release': sqliteIndexesReleaseSchema,
  'app.menuState': uiMenuStateSchema,
  'result.insertPreview': resultInsertPreviewInputSchema,
  'result.insertApply': resultInsertApplyInputSchema,
  'result.insertRelease': resultInsertReleaseInputSchema,
  'joinDesigns.list': manualJoinDesignScopeSchema, 'joinDesigns.read': manualJoinDesignSelectSchema,
  'joinDesigns.save': manualJoinDesignSaveSchema, 'joinDesigns.delete': manualJoinDesignSelectSchema,
  'singleQueryDesigns.list': singleQueryDesignScopeSchema, 'singleQueryDesigns.read': singleQueryDesignSelectSchema,
  'singleQueryDesigns.save': singleQueryDesignSaveSchema, 'singleQueryDesigns.delete': singleQueryDesignSelectSchema,
  'result.presets.list': queryResultPresetListSchema, 'result.presets.save': queryResultPresetSaveSchema, 'result.presets.rename': queryResultPresetRenameSchema, 'result.presets.delete': queryResultPresetSelectSchema, 'result.presets.read': queryResultPresetSelectSchema,
  'table.presets.list':tablePresetListSchema,'table.presets.save':tablePresetSaveSchema,'table.presets.delete':tablePresetSelectSchema,'table.presets.apply':tablePresetApplySchema,
  'table.copyInsertSql': copyInsertSqlInputSchema,
  'workbench.get': empty, 'workbench.save': workbenchSaveSchema, 'workbench.resolve': workbenchTargetSchema, 'workbench.copyUri': workbenchTargetSchema,
  'queryExportProfiles.list': fullQueryExportProfileScope, 'queryExportProfiles.mutate': fullQueryExportProfileMutation,
  'dataCompareProfiles.list': dataCompareProfileListSchema, 'dataCompareProfiles.read': dataCompareProfileReadSchema,
  'dataCompareProfiles.mutate': dataCompareProfileMutationSchema,
  'dataCompareProfileFiles.export': compareProfileFileExportSchema,
  'dataCompareProfileFiles.inspect': compareProfileFileInspectSchema,
  'dataCompareProfileFiles.apply': profileFileApplySchema,
  'dataCompareProfileFiles.release': profileFileReleaseSchema,
  'mysqlDataTransferProfiles.list': empty, 'mysqlDataTransferProfiles.read': mysqlDataTransferProfileReadSchema,
  'mysqlDataTransferProfiles.mutate': mysqlDataTransferProfileMutationSchema,
  'postgresDataTransferProfiles.list': empty, 'postgresDataTransferProfiles.read': dataTransferProfileReadSchema,
  'postgresDataTransferProfiles.mutate': postgresDataTransferProfileMutationSchema,
  'postgresBatchDataTransferProfiles.list': empty, 'postgresBatchDataTransferProfiles.read': dataTransferProfileReadSchema,
  'postgresBatchDataTransferProfiles.mutate': postgresBatchDataTransferProfileMutationSchema,
  'crossEngineTransferProfiles.list': empty, 'crossEngineTransferProfiles.read': dataTransferProfileReadSchema,
  'crossEngineTransferProfiles.mutate': crossEngineTransferProfileMutationSchema,
  'sqliteDataTransferProfiles.list': empty, 'sqliteDataTransferProfiles.read': dataTransferProfileReadSchema,
  'sqliteDataTransferProfiles.mutate': sqliteDataTransferProfileMutationSchema,
  'sqliteNetworkImportProfiles.list': empty, 'sqliteNetworkImportProfiles.read': dataTransferProfileReadSchema,
  'sqliteNetworkImportProfiles.mutate': sqliteNetworkImportProfileMutationSchema,
  'sqliteOutboundTransferProfiles.list': empty, 'sqliteOutboundTransferProfiles.read': dataTransferProfileReadSchema,
  'sqliteOutboundTransferProfiles.mutate': sqliteOutboundTransferProfileMutationSchema,
  'dataTransferProfileFiles.export': transferProfileFileExportSchema,
  'dataTransferProfileFiles.inspect': transferProfileFileInspectSchema,
  'dataTransferProfileFiles.apply': profileFileApplySchema,
  'dataTransferProfileFiles.release': profileFileReleaseSchema,
  'workbench.protocolReady': externalObjectUriEmptySchema, 'workbench.protocolTake': externalObjectUriEmptySchema,
  'workbench.protocolResolve': externalObjectUriIdSchema, 'workbench.protocolCommit': externalObjectUriIdSchema, 'workbench.protocolFinish': externalObjectUriIdSchema,
  'queries.create': queryCreateSchema, 'queries.updateSource': queryUpdateSourceSchema,
  'queries.organizationGet': savedQueryOrganizationGetSchema, 'queries.organizationApply': savedQueryOrganizationApplySchema,
  'table.preferences.get': tablePreferenceTargetSchema, 'table.preferences.save': tablePreferenceSaveSchema, 'table.preferences.reset': tablePreferenceTargetSchema,
  'schema.compare': schemaCompareInputSchema, 'schema.comparePreview': schemaComparePreviewSchema, 'schema.compareRelease': schemaCompareReleaseSchema, 'schema.compareApply': schemaCompareApplySchema,
  'schema.compareBatchPlan': schemaCompareBatchPlanSchema, 'schema.compareBatchApply': schemaCompareBatchApplySchema,
  'schema.compareExportSql': schemaCompareExportSqlSchema,
  'app.runtimeInfo': empty, 'app.info': empty,
  'app.setDirty': z.object({ dirty: z.boolean() }).strict(),
  'connections.export': z.object({ connectionIds: z.array(id).min(1).max(connectionTransferLimits.connections), fileToken: id }).strict(),
  'connections.importPreview': z.object({ fileToken: id }).strict(),
  'connections.importReview': connectionImportReviewSchema,
  'connections.importReviewRelease': z.object({ previewToken: id, confirmationToken: id }).strict(),
  'connections.importApply': connectionImportApplySchema,
  'connections.list': empty, 'connections.opened': empty, 'connections.save': connectionSchema, 'connections.test': connectionSchema,
  'connections.organizationGet': connectionOrganizationGetSchema, 'connections.organizationApply': connectionOrganizationApplySchema,
  'connections.delete': z.object({ id }).strict(), 'connections.open': z.object({ id }).strict(), 'connections.close': z.object({ id }).strict(),
  'serverMonitor.read': z.object({ connectionId: id, taskId: id, sessionLimit: z.number().int().min(1).max(serverMonitorLimits.sessions).optional() }).strict().superRefine((value, context) => {
    // IPC先拒绝额外范围，内核继续复用同一标识及预算校验。
    try { validateServerMonitorInput(value); } catch { context.addIssue({ code: z.ZodIssueCode.custom, message: '服务器监控参数无效' }); }
  }),
  'serverMonitor.signal': serverMonitorSignalSchema,
  'metadata.databases': z.object({ connectionId: id }).strict(),
  'search.structure':structureSearchInputSchema,
  'search.savedQueries':savedQuerySearchInputSchema,'search.savedQueriesContinue':savedQuerySearchNextSchema,'search.savedQueriesRelease':savedQuerySearchReleaseSchema,'queries.read':savedQueryReadSchema,'queries.readBatch':savedQueryReadBatchSchema,'queries.readText':savedQueryReadTextSchema,'queries.exportSql':savedQueryExportSqlSchema,
  'queries.exportSqlArchive':savedQueryExportSqlArchiveSchema,
  'queries.copySql': savedQueryReadTextSchema,
  'queries.importSql': savedQueryImportSqlSchema,
  'queries.page':savedQueryPageInputSchema,'queries.pageContinue':savedQueryPageNextSchema,'queries.pageRelease':savedQueryPageReleaseSchema,'queries.deleteChecked':savedQueryDeleteCheckedSchema,
  'queries.favoriteSet': savedQueryFavoriteSchema,
  'queries.rememberOpened': savedQueryRememberOpenSchema,
  'queries.renameChecked': savedQueryRenameSchema,
  'queries.duplicateChecked': savedQueryDuplicateSchema,
  'queries.duplicateSelectedChecked': savedQueryDuplicateBatchSchema,
  'queries.deleteSelectedChecked': savedQueryDeleteSelectedSchema,
  'queries.rebindSelectedChecked': savedQueryRebindSchema,
  'search.structureContinue':structureSearchContinueSchema,
  'search.release':structureSearchReleaseSchema,
  'search.dataStart':dataSearchInputSchema,'search.dataNext':dataSearchNextSchema,'search.dataRelease':dataSearchReleaseSchema,
  'search.catalogue':dataSearchCatalogueSchema,
  'search.recordRead':dataSearchRecordReadSchema,'search.recordEditRead':dataSearchRecordReadSchema,'search.recordsRelease':dataSearchRecordsReleaseSchema,
  'metadata.completion': z.discriminatedUnion('kind',[
    z.object({kind:z.literal('databases'),connectionId:id,taskId:id,prefix:completionPrefix}).strict(),
    z.object({kind:z.literal('objects'),connectionId:id,taskId:id,prefix:completionPrefix,database:completionName,objectKind:z.enum(['relation','function','procedure'])}).strict(),
    z.object({kind:z.literal('columns'),connectionId:id,taskId:id,prefix:completionPrefix,database:completionName,table:completionName,details:z.literal(true).optional()}).strict(),
  ]),
  'metadata.objects': z.object({ connectionId: id, database: name, tableDetails: z.literal(true).optional() }).strict(),
  'metadata.table': z.object({ ...target, taskId: id.optional() }).strict(),
  'metadata.tableElements': tableElementsTargetSchema,
  'metadata.ddl': z.object({ connectionId: id, database: name, name, kind: z.enum(['table','view','procedure','function','trigger','event','index']) }).strict(),
  'metadata.schemaScript': networkSchemaScriptSchema,
  'metadata.routineInvocation': z.object({ connectionId: id, database: name, name, kind: z.enum(['procedure', 'function']), taskId: id }).strict().superRefine((value, context) => {
    try { parseRoutineInvocationTarget({ connectionId: value.connectionId, database: value.database, name: value.name, kind: value.kind }); }
    catch (error) { context.addIssue({ code: 'custom', message: error instanceof Error ? error.message : routineInvocationZh.invalid }); }
  }),
  'sessions.open': z.object({ connectionId: id, database: name.nullable().optional() }).strict(), 'sessions.close': z.object({ sessionId: id }).strict(),
  'query.execute': z.object({ sessionId: id, sql: text.min(1), taskId: id, maxRows: z.number().int().min(1).max(100000), sqliteStatementTimeoutMs: z.number().int().min(1).max(sqliteStatementTimeoutMaximumMs).optional(), continueOnError: z.boolean().optional(), collectWarnings: z.boolean().optional(), collectStatus: z.boolean().optional(), collectStages: z.boolean().optional(), currentStatement: z.object({ offset: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER) }).strict().optional() }).strict().refine(value => value.currentStatement === undefined || value.currentStatement.offset <= value.sql.length, '当前语句光标超出完整正文范围'),
  'query.explain': z.object({ sessionId: id, sql: text.min(1), taskId: id, maxRows: z.number().int().min(1).max(100000), sqliteStatementTimeoutMs: z.number().int().min(1).max(sqliteStatementTimeoutMaximumMs).optional(), currentStatement: z.object({ offset: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER) }).strict().optional(), format: z.enum(['auto', 'text']).optional() }).strict().refine(value => value.currentStatement === undefined || value.currentStatement.offset <= value.sql.length, '当前语句光标超出完整正文范围'),
  'postgres.explain': z.object({ sessionId: id, sql: text.min(1), taskId: id, maxRows: z.number().int().min(1).max(100000), format: z.enum(['auto', 'text']).optional(),
    currentStatement: z.object({ offset: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER) }).strict().optional(),
  }).strict().refine(value => value.currentStatement === undefined || value.currentStatement.offset <= value.sql.length, '当前语句光标超出完整正文范围'),
  'postgres.analyzePreview': z.object({ sessionId: id, sql: text.min(1),
    currentStatement: z.object({ offset: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER) }).strict().optional(),
  }).strict().refine(value => value.currentStatement === undefined || value.currentStatement.offset <= value.sql.length, '当前语句光标超出完整正文范围'),
  'postgres.analyze': z.object({ sessionId: id, token: id, taskId: id, acknowledged: z.literal(true) }).strict(),
  'postgres.analyzeDiscard': z.object({ sessionId: id, token: id }).strict(),
  'postgres.transactionSettings.read': postgresTransactionReadSchema,
  'postgres.transactionSettings.apply': postgresTransactionApplySchema,
  'postgres.searchPath.read': postgresSearchPathReadSchema,
  'postgres.searchPath.apply': postgresSearchPathApplySchema,
  'postgres.queryTimeouts.read': postgresQueryTimeoutRead,
  'postgres.queryTimeouts.apply': postgresQueryTimeoutApply,
  'query.analyze': z.object({ sessionId: id, sql: text.min(1), taskId: id, maxRows: z.number().int().min(1).max(100000), acknowledged: z.literal(true), expectedDatabase: z.string().min(1).max(64).nullable(),
    currentStatement: z.object({ offset: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
      confirmedRange: z.object({ start: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER), end: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER) }).strict(),
    }).strict().optional(),
  }).strict().refine(({ sql, currentStatement }) => !currentStatement || currentStatement.offset <= sql.length &&
    currentStatement.confirmedRange.start < currentStatement.confirmedRange.end && currentStatement.confirmedRange.end <= sql.length, '当前语句确认范围超出完整正文'),
  'query.analyzeContext': z.object({ sessionId: id, taskId: id, currentStatement: z.object({ sql: text.min(1), offset: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER) }).strict()
    .refine(value => value.offset <= value.sql.length, '当前语句光标超出完整正文范围').optional() }).strict(),
  'query.parameterNames': z.object({ sessionId: id, sql: text.min(1), sqliteNavicatParameters: z.literal(true).optional(), currentStatement: z.object({ offset: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER) }).strict().optional() }).strict().refine(value => value.currentStatement === undefined || value.currentStatement.offset <= value.sql.length, '当前语句光标超出完整正文范围'),
  'query.sessionState': z.object({ sessionId: id }).strict(),
  'sqlite.completion': sqliteCompletionInputSchema,
  'query.completionState':z.object({sessionId:id}).strict(),
  'query.temporaryState':z.object({sessionId:id}).strict(),
  'query.temporaryCompletion':z.discriminatedUnion('kind',[z.object({sessionId:id,database:completionName,prefix:completionPrefix,kind:z.literal('objects')}).strict(),z.object({sessionId:id,database:completionName,table:completionName,prefix:completionPrefix,kind:z.literal('columns'),details:z.literal(true).optional()}).strict()]),
  'query.temporaryRead':z.object({sessionId:id,database:completionName,table:completionName,taskId:id}).strict(),
  'query.objectDefinition': objectDefinitionInputSchema,
  'query.executeParameterized': z.object({ sessionId: id, sql: text.min(1), parameters: queryParameters, taskId: id, maxRows: z.number().int().min(1).max(100000), sqliteStatementTimeoutMs: z.number().int().min(1).max(sqliteStatementTimeoutMaximumMs).optional(), sqliteNavicatParameters: z.literal(true).optional(), currentStatement: z.object({ offset: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    confirmedRange: z.object({ start: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER), end: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER) }).strict().optional(),
  }).strict().optional(), continueOnError: z.boolean().optional(), collectWarnings: z.boolean().optional(), collectStatus: z.boolean().optional(), collectStages: z.boolean().optional() }).strict().refine(value => value.currentStatement === undefined || value.currentStatement.offset <= value.sql.length, '当前语句光标超出完整正文范围').refine(value => {
    const range = value.currentStatement?.confirmedRange;
    return !range || range.start < range.end && range.end <= value.sql.length && value.currentStatement!.offset >= range.start;
  }, '参数识别的原语句范围无效'),
  'query.exportStream': z.object({ sessionId: id, sql: text.min(1), taskId: id, fileToken: id, format: z.enum(queryExportFormats), csvDelimiter: z.enum(csvExportDelimiters).optional(), txtOptions: txtExportOptionsSchema.optional(), insertTarget: queryInsertTargetSchema.optional(), encoding: z.enum(['utf8', 'utf16le', 'gb18030']), protocol: z.enum(['text-strict', 'binary-explicit']), resultSelection: z.discriminatedUnion('kind', [z.object({ kind: z.literal('all') }).strict(), z.object({ kind: z.literal('row-result'), ordinal: z.number().int().min(1).max(queryStreamExportLimits.results) }).strict()]), parameters: queryParameters.optional() }).strict().superRefine((input, context) => {
    if (Object.hasOwn(input, 'csvDelimiter') && (input.csvDelimiter === undefined || input.format !== 'csv' && input.format !== 'csv-zip')) context.addIssue({ code: 'custom', path: ['csvDelimiter'], message: '分隔符只适用于CSV或CSV ZIP，且必须为逗号、分号或Tab' });
    if ((input.format === 'sql') !== (input.insertTarget !== undefined)) context.addIssue({ code:'custom',path:['insertTarget'],message:'仅完整INSERT必须携带明确目标映射' });
    if (new TextEncoder().encode(input.sql).byteLength > queryStreamExportLimits.sqlBytes) context.addIssue({ code: 'custom', path: ['sql'], message: 'SQL 模板不能超过 20 MiB' });
    if (queryExportSelectsRowResult(input.format) !== (input.resultSelection.kind === 'row-result')) context.addIssue({ code: 'custom', path: ['resultSelection'], message: queryExportSelectionMessage });
    if (!validTxtExport(input)) context.addIssue({ code: 'custom', path: ['txtOptions'], message: txtExportZh.invalid });
    const markup = dataMarkupText(input.format);
    if (markup && input.encoding !== 'utf8') context.addIssue({ code: 'custom', path: ['encoding'], message: markup.utf8 });
    if (input.format === 'xlsx' && input.encoding !== 'utf8') context.addIssue({ code: 'custom', path: ['encoding'], message: queryExcelEncodingMessage });
  }),
  'query.confirmInsertExport': queryInsertConfirmationSchema,
  'query.cancel': z.object({ taskId: id }).strict(),
  'query.transaction': z.object({ sessionId: id, action: z.enum(['begin','commit','rollback']) }).strict(),
  'query.transactionSettings.read': queryTransactionSettingsReadSchema,
  'query.transactionSettings.apply': queryTransactionSettingsApplySchema,
  'query.autocommit.apply': queryAutocommitApplySchema,
  'query.databaseSwitch': queryDatabaseSwitchSchema,
  'table.page': guardedTablePage(tablePage.safeExtend({ copySource: z.boolean().optional(), includeReadStatements: z.literal(true).optional(), taskId: z.string().uuid().optional(), lastPage: z.literal(true).optional() }).superRefine((input, context) => {
    if (input.copySource && !input.taskId || input.taskId && !input.copySource) context.addIssue({ code: 'custom', message: '来源表页必须同时显式启用copySource并提供独立任务UUID' });
    if (input.lastPage && (!input.copySource || input.page !== 1)) context.addIssue({ code: 'custom', path: ['lastPage'], message: '末页必须使用独立只读任务，且不能同时指定其它页码' });
  })),
  'table.copySourceRead': tableCopySourceReadSchema,
  'table.copySourceRelease': tableCopySourceReleaseSchema,
  'table.referencePage': guardedTablePage(tablePage.safeExtend({ foreignKeyName: name, matchValues: z.array(cell).optional(),
    candidateSearch: referenceCandidateSearchSchema.optional(), taskId: id }).superRefine((input, context) => {
    if (input.matchValues !== undefined) try { validateReferenceValues(input.matchValues); } catch (error) { context.addIssue({ code: 'custom', path: ['matchValues'], message: error instanceof Error ? error.message : '关联值无效' }); }
    if (input.matchValues !== undefined && input.candidateSearch !== undefined)
      context.addIssue({ code: 'custom', path: ['candidateSearch'], message: '候选搜索不能用于精确父键读取' });
  })),
  'table.incomingReferences': z.object({ ...target, taskId: id, cursor: z.string().min(1).max(2048).regex(/^[A-Za-z0-9_-]+$/).optional() }).strict(),
  'table.valueOptions': guardedTablePage(z.object({ ...target, taskId: id, column: name, filters: z.array(filterRule).max(FILTER_LIMITS.conditions), filterMode: z.enum(['all', 'any']).optional(), filterGroup: filterGroupSchema.optional(), searchPattern: z.string().optional(), order: z.enum(['value', 'count-desc', 'count-asc']).optional(), distribution: z.literal(true).optional() }).strict().superRefine((input, context) => {
    // 沿用表页的全集筛选预算；LIKE模式保留原空白及通配符，不补写SQL。
    try { validateFilterGroup(input.filters, input.filterMode, input.filterGroup); tableValueOptionsSearchPattern(input.searchPattern); }
    catch (error) { context.addIssue({ code: 'custom', message: error instanceof Error ? error.message : '服务器不同值筛选无效' }); }
  })),
  'table.exportFiltered': guardedTablePage(z.object({ ...target, taskId: id, fileToken: id, metadataKey: z.string().min(1).max(tableFilteredExportLimits.metadataBytes).refine(value => new TextEncoder().encode(value).length <= tableFilteredExportLimits.metadataBytes, tableFilteredExportText.metadata), filters: z.array(filterRule).max(FILTER_LIMITS.conditions), filterMode: z.enum(['all', 'any']).optional(), filterGroup: filterGroupSchema.optional(), sort: sortRulesSchema, columns: z.array(name).min(1).max(tableFilteredExportLimits.columns).refine(value => new Set(value).size === value.length, tableFilteredExportText.columnsDuplicate).optional(), format: z.enum(tableFilteredExportFormats), encoding: z.enum(['utf8', 'utf16le', 'gb18030']), csvDelimiter: z.enum(csvExportDelimiters).optional(), txtOptions: txtExportOptionsSchema.optional() }).strict().superRefine((input, context) => {
    // 不接收任意SQL或路径；全集预算也覆盖停用条件与原分组的每个叶子。
    try { validateFilterGroup(input.filters, input.filterMode, input.filterGroup); }
    catch (error) { context.addIssue({ code: 'custom', message: error instanceof Error ? error.message : tableFilteredExportText.invalid }); }
    if (Object.hasOwn(input, 'csvDelimiter') && (input.format !== 'csv' || input.csvDelimiter === undefined)) context.addIssue({ code: 'custom', message: '分隔符仅适用于CSV导出，且必须为逗号、分号或Tab' });
    if (new Set(input.sort.map(rule => rule.column)).size !== input.sort.length) context.addIssue({ code: 'custom', message: '导出排序字段不能重复' });
    if (!validTxtExport(input)) context.addIssue({ code: 'custom', path: ['txtOptions'], message: txtExportZh.invalid });
    const markup = dataMarkupText(input.format);
    if (markup && input.encoding !== 'utf8') context.addIssue({ code: 'custom', path: ['encoding'], message: markup.utf8 });
  })),
  'table.statistics': guardedTablePage(z.object({ ...target, taskId: id, columns: z.array(name).max(12).refine(value => new Set(value).size === value.length, '统计字段不能重复'), filters: z.array(filterRule).max(FILTER_LIMITS.conditions), filterMode: z.enum(['all', 'any']).optional(), filterGroup: filterGroupSchema.optional(), distinct: z.boolean().optional(), histogram: tableHistogramSchema.optional(), calendar: tableCalendarRequestSchema.optional(), sample: tableStatisticsSampleSchema.optional() }).strict().superRefine((input, context) => {
    if (input.calendar && (input.columns.length || input.distinct || input.histogram)) context.addIssue({ code: 'custom', path: ['calendar'], message: '日期分布须单独统计一个日期或时间戳字段' });
    try { validateFilterGroup(input.filters, input.filterMode, input.filterGroup); } catch (error) { context.addIssue({ code: 'custom', path: ['filters'], message: error instanceof Error ? error.message : '统计筛选无效' }); }
  })),
  'table.childReferencePage': guardedTablePage(tablePage.safeExtend({ taskId: id, relation: z.object({ database: name, table: name, foreignKeyName: name, digest: z.string().regex(/^[a-f0-9]{64}$/) }).strict(), matchValues: z.array(cell).min(1).max(64) }).superRefine((input, context) => {
    try { validateReferenceValues(input.matchValues); } catch (error) { context.addIssue({ code: 'custom', path: ['matchValues'], message: error instanceof Error ? error.message : '关联值无效' }); }
  })),
  'table.applyReceipt.list': tableApplyReceiptListSchema, 'table.applyReceipt.detail': z.object({ operationId: z.uuid() }).strict(),
  'table.preview': tableChangeSchema.superRefine(checkTableChangeSource),
  'table.apply': tableChangeSchema.extend({ taskId: id, previewId: z.uuid().optional(), includeWriteTrace: z.literal(true).optional() }).superRefine(checkTableChangeSource),
  'schema.preview': z.object({ connectionId: id, design: z.object({ database: name, name, originalName: name.optional(), engine: name, charset: name, comment: z.string(), columns: z.array(z.object({ name, originalName: name.optional(), type: name, nullable: z.boolean(), defaultValue: z.string().nullable().optional(), autoIncrement: z.boolean(), comment: z.string() }).strict()).min(1).max(1000), indexes: z.array(index), foreignKeys: z.array(foreignKey) }).strict() }).strict(),
  'schema.apply': z.object({ connectionId: id, database: z.string().max(256), sql: text.min(1), taskId: id }).strict(),
  'schema.columns.get': z.object({ connectionId: id, database: z.string().min(1).max(64), table: z.string().min(1).max(64), taskId: id, includeEncodingFacts: z.boolean().optional() }).strict(),
  'schema.columns.preview': z.object({ snapshotId: id, patches: z.unknown().transform(value => validateColumnPatches(value, 38)),
    taskId: id, verifyExistingValues: z.literal(true).optional() }).strict(),
  'schema.columns.apply': z.object({ previewToken: id, acknowledgements: z.array(z.string().min(1).max(100)).max(20), taskId: id }).strict(),
  'schema.columns.release': z.object({ snapshotId: id.optional(), previewToken: id.optional() }).strict().refine(value => Boolean(value.snapshotId || value.previewToken), '缺少待释放的结构令牌'),
  'schema.indexes.get': z.object({ connectionId: id, database: z.string().min(1).max(64), table: z.string().min(1).max(64), taskId: id, includeOptimizerFacts: z.boolean().optional() }).strict(),
  'schema.tableCopyData.get': z.object({ mode: z.literal(tableCopyDataMode), connectionId: id, database: foreignKeyTargetName, table: foreignKeyTargetName, taskId: id }).strict(),
  'schema.tableCopyData.preview': z.object({ mode: z.literal(tableCopyDataMode), snapshotId: id, newName: z.string().max(64).transform(value => validateTableCopyStructureName(value)), newDatabase: z.string().max(64).transform(validateTableCopyDatabase).optional(), taskId: id }).strict(),
  'schema.tableCopyData.apply': z.object({ mode: z.literal(tableCopyDataMode), previewToken: id, confirmation: z.string().min(3).max(129), acknowledgements: z.array(z.enum(tableCopyDataAcknowledgements)).length(5).refine(value => new Set(value).size === value.length), taskId: id }).strict(),
  'schema.tableCopyData.release': z.object({ snapshotId: id.optional(), previewToken: id.optional() }).strict().refine(value => !!value.snapshotId || !!value.previewToken),
  'schema.tableCopyStructure.get': z.object({ connectionId: id, database: foreignKeyTargetName, table: foreignKeyTargetName, taskId: id }).strict(),
  'schema.tableCopyStructure.preview': z.object({ snapshotId: id, newName: z.string().max(64).transform(value => validateTableCopyStructureName(value)), newDatabase: z.string().max(64).transform(validateTableCopyDatabase).optional(), taskId: id }).strict(),
  'schema.tableCopyStructure.apply': z.object({ previewToken: id, confirmation: z.string().min(3).max(129), acknowledgements: z.array(z.enum(tableCopyStructureKnownAcknowledgements)).min(3).max(5).refine(value => new Set(value).size === value.length), taskId: id }).strict(),
  'schema.tableCopyStructure.release': z.object({ snapshotId: id.optional(), previewToken: id.optional() }).strict().refine(value => !!value.snapshotId || !!value.previewToken),
  'schema.tableRename.get': z.object({ connectionId: id, database: foreignKeyTargetName, table: foreignKeyTargetName, taskId: id }).strict(),
  'schema.tableRename.preview': z.object({ snapshotId: id, newName: z.string().max(64).transform(value => validateTableRenameName(value)), taskId: id }).strict(),
  'schema.tableRename.apply': z.object({ previewToken: id, acknowledgements: z.array(z.enum(tableRenameAcknowledgements)).max(3).refine(value => new Set(value).size === value.length, '重命名确认项不能重复'), taskId: id }).strict(),
  'schema.tableRename.release': z.object({ snapshotId: id.optional(), previewToken: id.optional() }).strict().refine(value => Boolean(value.snapshotId || value.previewToken), '缺少待释放的重命名令牌'),
  'schema.tableAutoIncrement.get': z.object({ connectionId: id, database: foreignKeyTargetName, table: foreignKeyTargetName, taskId: id }).strict(),
  'schema.tableAutoIncrement.preview': z.object({ snapshotId: id, value: z.string().max(20).transform(value => validateTableAutoIncrement(value)), taskId: id }).strict(),
  'schema.tableAutoIncrement.apply': z.object({ previewToken: id, acknowledgements: z.array(z.enum(tableAutoIncrementKnownAcknowledgements)).max(4).refine(value => new Set(value).size === value.length, '下一自增值确认项不能重复'), taskId: id }).strict(),
  'schema.tableAutoIncrement.release': z.object({ snapshotId: id.optional(), previewToken: id.optional() }).strict().refine(value => Boolean(value.snapshotId || value.previewToken), '缺少待释放的下一自增值令牌'),
  'schema.tableChecks.get': tableCheckGetSchema,
  'schema.tableChecks.preview': tableCheckPreviewSchema,
  'schema.tableChecks.apply': tableCheckApplySchema,
  'schema.tableChecks.release': tableCheckReleaseSchema,
  'schema.tableComment.get': z.object({ connectionId: id, database: z.string().min(1).max(64), table: z.string().min(1).max(64), taskId: id }).strict(),
  'schema.tableDrop.get': z.object({ connectionId: id, database: foreignKeyTargetName, table: foreignKeyTargetName, taskId: id }).strict(),
  'schema.tableDrop.preview': z.object({ snapshotId: id, taskId: id }).strict(),
  'schema.tableDrop.apply': z.object({ previewToken: id, confirmation: z.string().min(3).max(129), acknowledgements: z.array(z.enum(tableDropAcknowledgements)).length(3).refine(values => new Set(values).size === values.length), taskId: id }).strict(),
  'schema.tableDrop.release': z.object({ snapshotId: id.optional(), previewToken: id.optional() }).strict().refine(value => !!value.snapshotId || !!value.previewToken),
  'schema.tableTruncate.get': z.object({ connectionId: id, database: foreignKeyTargetName, table: foreignKeyTargetName, taskId: id }).strict(),
  'schema.tableTruncate.preview': z.object({ snapshotId: id, taskId: id }).strict(),
  'schema.tableTruncate.apply': z.object({ previewToken: id, confirmation: z.string().min(3).max(129), acknowledgements: z.array(z.enum(tableTruncateAcknowledgements)).length(3).refine(values => new Set(values).size === values.length), taskId: id }).strict(),
  'schema.tableTruncate.release': z.object({ snapshotId: id.optional(), previewToken: id.optional() }).strict().refine(value => !!value.snapshotId || !!value.previewToken),
  'schema.tableCreate.get': z.object({ connectionId: id, database: tableCreateDesignSchema.shape.database, taskId: id, includeEncodings: z.boolean().optional(), includePrefixFacts: z.boolean().optional(), includeGeneratedFacts: z.boolean().optional(), includeCheckFacts: z.boolean().optional() }).strict(),
  'schema.tableCreate.preview': z.object({ snapshotId: id, design: tableCreateDraftSchema, taskId: id }).strict(),
  // IPC仅开放已知确认项；具体设计需要的准确集合仍由消费预览的引擎核对。
  'schema.tableCreate.apply': z.object({ previewToken: id, confirmation: z.string().max(129), acknowledgements: z.array(z.enum([...tableCreateAcknowledgements, generatedColumnAcknowledgement, tableCreateChecksAcknowledgement])).min(2).max(4).refine(value => new Set(value).size === value.length && tableCreateAcknowledgements.every(item => value.includes(item))), taskId: id }).strict(),
  'schema.tableCreate.release': z.object({ snapshotId: id.optional(), previewToken: id.optional() }).strict().refine(value => !!(value.snapshotId || value.previewToken)),
  'schema.databaseCreate.get': z.object({ connectionId: id, taskId: id }).strict(),
  'schema.databaseCreate.preview': z.object({ snapshotId: id, name: z.string().max(64).refine(value => { try { validateDatabaseCreateName(value); return true; } catch { return false; } }, '数据库名称不在受控范围'), charset: z.string().regex(/^[A-Za-z0-9_]{1,64}$/), collation: z.string().regex(/^[A-Za-z0-9_]{1,255}$/), taskId: id }).strict(),
  'schema.databaseCreate.apply': z.object({ previewToken: id, confirmation: z.string().max(64), acknowledgements: z.array(z.enum(databaseCreateAcknowledgements)).max(2).refine(value => new Set(value).size === value.length, '确认项不能重复'), taskId: id }).strict(),
  'schema.databaseCreate.release': z.object({ snapshotId: id.optional(), previewToken: id.optional() }).strict().refine(value => Boolean(value.snapshotId || value.previewToken), '缺少待释放的新建库令牌'),
  'schema.tableDefaultEncoding.get': z.object({ connectionId: id, database: foreignKeyTargetName, table: foreignKeyTargetName, taskId: id }).strict(),
  'schema.tableDefaultEncoding.preview': z.object({ snapshotId: id, charset: z.string().regex(/^[A-Za-z0-9_]{1,64}$/), collation: z.string().regex(/^[A-Za-z0-9_]{1,255}$/), taskId: id }).strict(),
  'schema.tableDefaultEncoding.apply': z.object({ previewToken: id, acknowledgements: z.array(z.enum(tableDefaultEncodingAcknowledgements)).max(3).refine(value => new Set(value).size === value.length, '表默认编码确认项不能重复'), taskId: id }).strict(),
  'schema.tableDefaultEncoding.release': z.object({ snapshotId: id.optional(), previewToken: id.optional() }).strict().refine(value => Boolean(value.snapshotId || value.previewToken), '缺少待释放的表默认编码令牌'),
  'schema.tableComment.preview': z.object({ snapshotId: id, comment: z.string().max(4096).transform(value => validateTableComment(value)), taskId: id }).strict(),
  'schema.tableComment.apply': z.object({ previewToken: id, acknowledgements: z.array(z.enum(tableCommentAcknowledgements)).max(2).refine(value => new Set(value).size === value.length, '表注释确认项不能重复'), taskId: id }).strict(),
  'schema.tableComment.release': z.object({ snapshotId: id.optional(), previewToken: id.optional() }).strict().refine(value => Boolean(value.snapshotId || value.previewToken), '缺少待释放的表注释令牌'),
  'schema.indexes.preview': z.object({ snapshotId: id, patches: z.unknown().transform(value => validateIndexPatches(value)), taskId: id }).strict(),
  'schema.indexes.apply': z.object({ previewToken: id, acknowledgements: z.array(z.enum(indexAcknowledgementIds)).max(20).refine(value => new Set(value).size === value.length, '索引确认项不能重复'), taskId: id }).strict(),
  'schema.indexes.release': z.object({ snapshotId: id.optional(), previewToken: id.optional() }).strict().refine(value => Boolean(value.snapshotId || value.previewToken), '缺少待释放的索引结构令牌'),
  'schema.foreignKeys.get': z.object({ connectionId: id, database: foreignKeyTargetName, table: foreignKeyTargetName, taskId: id, parentTargets: z.array(z.object({ database: foreignKeyTargetName, table: foreignKeyTargetName }).strict()).max(foreignKeyTaskLimits.extraParents).optional() }).strict(),
  'schema.foreignKeys.preview': z.object({ snapshotId: id, patches: z.unknown().transform(value => validateForeignKeyPatches(value)), taskId: id }).strict(),
  'schema.foreignKeys.apply': z.object({ previewToken: id, acknowledgements: z.array(z.enum(foreignKeyAcknowledgementIds)).max(20).refine(value => new Set(value).size === value.length, '外键确认项不能重复'), taskId: id }).strict(),
  'schema.foreignKeys.release': z.object({ snapshotId: id.optional(), previewToken: id.optional() }).strict().refine(value => Boolean(value.snapshotId || value.previewToken), '缺少待释放的外键结构令牌'),
  'files.chooseImportBatch': importBatchChooseSchema,
  'files.releaseImportBatch': importBatchReleaseSchema,
  'files.choose': z.object({ purpose: z.enum(['import','export','key','certificate','query','connection-import','connection-export','sqlite-database']), format: z.string().optional(), suggestedName: z.string().optional(), resultSqlPreviewId: z.string().uuid().optional(), queryInsertExport: z.literal(true).optional(), sqliteConnectionId: id.optional() }).strict().refine(value => !value.resultSqlPreviewId || value.purpose === 'export' && value.format === 'sql', resultSqlZh.filePurpose).refine(value => !value.queryInsertExport || value.purpose==='export' && value.format==='sql' && !value.resultSqlPreviewId,'完整INSERT只允许独立SQL保存用途').refine(value => value.purpose === 'sqlite-database' ? !!value.sqliteConnectionId && value.format === undefined && value.suggestedName === undefined && value.resultSqlPreviewId === undefined && value.queryInsertExport === undefined : value.sqliteConnectionId === undefined, 'SQLite文件选择必须绑定准确连接，且不能混入其它文件用途'),
  'sqlite.databaseCopy': z.discriminatedUnion('mode', [z.object({ mode: z.literal('backup'), connectionId: id }).strict(), z.object({ mode: z.literal('restore') }).strict()]),
  'backupArchive.open': z.object({ operationId: id }).strict(),
  'backupArchive.exportSql': z.object({ operationId: id, token: id }).strict(),
  'backupArchive.inspectSql': z.object({ operationId: id, token: id }).strict(),
  'backupArchive.auditTarget': z.object({ operationId: id, token: id, connectionId: id, targetDatabase: mysqlBackupDatabase.optional() }).strict(),
  'backupArchive.restore': z.object({ operationId: id, token: id, connectionId: id, targetDatabase: mysqlBackupDatabase.optional(), acknowledgeScript: z.literal(true) }).strict(),
  'backupArchive.cancel': z.object({ operationId: id }).strict(),
  'postgres.archive.choose': postgresArchiveChooseSchema,
  'postgres.archive.list': postgresArchiveListSchema,
  'postgres.archive.exportSql': postgresArchiveExportSchema,
  'postgres.archive.inspectSql': postgresArchiveExportSchema,
  'postgres.archive.cancel': postgresArchiveCancelSchema,
  'files.createSqlite': z.object({ connectionId: id }).strict(),
  'files.path': z.object({ token: id }).strict(),
  'excel.sheets': z.object({ fileToken: id, taskId: id }).strict(),
  'excel.preview': z.object({ ...excelSheet, taskId: id }).strict().refine(validExcelRowRange, excelRowRangeMessage),
  'excel.import': z.object({ ...target, ...excelSheet, taskId: id, fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
    mapping: z.array(z.object({ source: z.string().min(1).max(32767), target: name }).strict()).min(1).max(16384),
    conflict: fileImportConflictSelectionSchema.optional(),
  }).strict().refine(validExcelRowRange, excelRowRangeMessage).refine(value => new Set(value.mapping.map(item => item.source)).size === value.mapping.length && new Set(value.mapping.map(item => item.target)).size === value.mapping.length, '字段映射不能重复'),
  'excel.export': z.object({ ...target, fileToken: id, taskId: id, scope: z.enum(['sample','all']).optional() }).strict(),
  'files.readQuery': z.object({ fileToken: id, encoding: z.enum(['utf8','utf16le','gb18030']) }).strict(),
  'files.writeQuery': z.object({ fileToken: id, encoding: z.enum(['utf8','utf16le','gb18030']), sql: text }).strict(),
  'files.importPresets.list': importPresetListSchema,
  'files.importPresets.save': importPresetSaveSchema,
  'files.importPresets.delete': importPresetDeleteSchema,
  'files.preview': z.object({ fileToken: id, format: z.enum(recordImportFormats), xmlOptions: xmlImportOptionsSchema.optional(), txtOptions: txtImportOptionsSchema.optional(), excelOptions: excelImportOptionsSchema.optional(), encoding: z.enum(['utf8','utf16le','gb18030']), csvDelimiter: z.enum(csvImportDelimiters).optional(), csvHasHeader: z.boolean().optional(), csvRowRange: importRecordRangeSchema.optional() }).strict().refine(validCsvRange, csvRangeInvalid).refine(validXmlImport, xmlImportZh.invalid).refine(validTxtImport, txtImportZh.invalid).refine(validExcelImport, excelImportZh.missing).refine(value => value.csvDelimiter === undefined || value.format === 'csv', '分隔符只适用于 CSV 导入').refine(value => !Object.hasOwn(value, 'csvHasHeader') || value.format === 'csv' && typeof value.csvHasHeader === 'boolean', '首行字段名配置只适用于 CSV 导入，且必须为布尔值'),
  'files.importKeys': z.object({ ...target, taskId: id }).strict(),
  'files.inspectImport': importFileInspectInputSchema,
  'files.preflight': fileImportPreflightSchema,
  'files.import': z.object({ ...fileOptions, batch: importBatchSchema.optional(), format: z.enum([...recordImportFormats, 'sql']), xmlOptions: xmlImportOptionsSchema.optional(), txtOptions: txtImportOptionsSchema.optional(), excelOptions: excelImportOptionsSchema.optional(), csvDelimiter: z.enum(csvImportDelimiters).optional(), csvHasHeader: z.boolean().optional(), csvRowRange: importRecordRangeSchema.optional(), transactionMode: fileImportTransactionModeSchema.optional(), conflict: fileImportConflictSelectionSchema.optional(), expectedSource: importFileSourceSchema.optional(), mapping: ownRecord(z.string(), '导入映射') }).strict().refine(validImportBatch, importBatchInvalid).refine(validCsvRange, csvRangeInvalid).refine(validXmlImport, xmlImportZh.invalid).refine(validTxtImport, txtImportZh.invalid).refine(validExcelImport, excelImportZh.missing).refine(value => value.csvDelimiter === undefined || value.format === 'csv', '分隔符只适用于 CSV 导入').refine(value => !Object.hasOwn(value, 'csvHasHeader') || value.format === 'csv' && typeof value.csvHasHeader === 'boolean', '首行字段名配置只适用于 CSV 导入，且必须为布尔值').refine(value => !Object.hasOwn(value, 'transactionMode') || value.format !== 'sql' && value.transactionMode !== undefined, '提交方式只适用于数据文件导入，且必须为batch或atomic').refine(value => value.format !== 'xml' || value.transactionMode !== 'batch', xmlImportZh.atomic).refine(value => value.format !== 'xlsx' || value.transactionMode !== 'batch', excelImportZh.atomic).refine(value => !Object.hasOwn(value, 'conflict') || value.format !== 'sql' && (value.format !== 'xlsx' || !!value.batch) && value.conflict !== undefined, '冲突处理仅适用于数据文件导入，且不能显式留空').refine(value => !Object.hasOwn(value, 'expectedSource') || value.expectedSource !== undefined && value.format !== 'sql' && value.transactionMode === 'atomic' && !Object.hasOwn(value, 'conflict'), '原文件指纹仅支持数据文件整文件事务新增，不能混入冲突策略或显式留空'),
  'files.exportColumns': z.object({ ...target, taskId: id }).strict(),
  'files.releaseExportColumns': z.object({ catalogId: id }).strict(),
  'files.export': z.object({ ...fileOptions, includeStructure: z.boolean(), includeData: z.boolean(), csvDelimiter: z.enum(csvExportDelimiters).optional(), csvSelection: z.object({ catalogId: id, columns: z.array(z.string().min(1).max(64).refine(value => !value.includes('\0'))).min(1).max(csvExportFieldLimits.columns).refine(value => new Set(value).size === value.length, 'CSV字段不能重复') }).strict().optional() }).strict().refine(value => !value.csvSelection || value.format === 'csv' && value.includeData, '字段选择只适用于CSV数据导出').refine(value => !Object.hasOwn(value, 'csvDelimiter') || value.format === 'csv' && value.csvDelimiter !== undefined, '分隔符仅适用于CSV导出，且必须为逗号、分号或Tab'),
  'files.exportResult': z.object({ fileToken: id, format: z.enum(['csv','json','sql','xlsx',...dataFileFormats]), encoding: z.enum(['utf8','utf16le','gb18030']), csvDelimiter: z.enum(csvExportDelimiters).optional(), txtOptions: txtExportOptionsSchema.optional(), taskId: id, result: resultExportData, sql: resultSqlSelectionSchema.optional() }).strict().superRefine((value, context) => {
    if (Object.hasOwn(value, 'csvDelimiter') && (value.format !== 'csv' || value.csvDelimiter === undefined)) context.addIssue({ code: 'custom', message: '分隔符仅适用于CSV导出，且必须为逗号、分号或Tab' });
    try { if (value.format === 'sql') { if (!value.sql) throw Error(resultSqlZh.previewRequired); assertResultSqlData(value.result, value.sql.target, value.sql.sqliteStorage); assertResultSqlEncoding(value.sql.target, value.encoding); if (value.sql.confirmation !== `${value.sql.target.database}.${value.sql.target.table}`) throw Error(resultSqlZh.confirmationMismatch); } else if (value.sql !== undefined) throw Error(resultSqlZh.nonSql); }
    catch (error) { context.addIssue({ code: 'custom', message: error instanceof Error ? error.message : 'INSERT结果无效' }); }
    if (!validTxtExport(value)) context.addIssue({ code: 'custom', path: ['txtOptions'], message: txtExportZh.invalid });
    const markup = dataMarkupText(value.format);
    if (markup && value.encoding !== 'utf8') context.addIssue({ code: 'custom', path: ['encoding'], message: markup.utf8 });
    if (value.format === 'xlsx') {
      if (value.encoding !== 'utf8') context.addIssue({ code: 'custom', message: resultExcelZh.utf8Only });
      if (Object.hasOwn(value, 'sql')) context.addIssue({ code: 'custom', message: resultExcelZh.invalid });
      try { assertResultExcelData(value.result); } catch (error) { context.addIssue({ code: 'custom', message: error instanceof Error ? error.message : resultExcelZh.invalid }); }
    }
  }),
  'files.exportResultArchive': z.object({
    fileToken: id, taskId: id, format: z.enum(resultArchiveFormats).optional(),
    encoding: z.enum(['utf8', 'utf16le', 'gb18030']), csvDelimiter: z.enum(csvExportDelimiters).optional(),
    entries: z.array(z.object({ sourceOrdinal: z.number().int().positive(), label: z.string().max(80).optional(), result: z.custom<ResultExportData>() }).strict()).min(1).max(resultArchiveMaxSets),
  }).strict().superRefine((value, context) => {
    try { validateResultArchiveOptions(value); }
    catch (error) { context.addIssue({ code: 'custom', message: error instanceof Error ? error.message : '已返回结果包无效' }); }
  }),
  'files.previewResultSql': z.object({ result: resultExportData, target: resultSqlTargetSchema, sqliteStorage: resultSqlStorageSchema.optional(), encoding: z.enum(['utf8','utf16le','gb18030']) }).strict().superRefine((value, context) => { try { assertResultSqlData(value.result, value.target, value.sqliteStorage); assertResultSqlEncoding(value.target, value.encoding); } catch (error) { context.addIssue({ code: 'custom', message: error instanceof Error ? error.message : 'INSERT结果无效' }); } }),
  'result.renderInsertSql': z.object({ result: resultExportData, target: resultSqlTargetSchema, sqliteStorage: resultSqlStorageSchema.optional() }).strict(),
  'files.releaseResultSql': z.object({ previewId: z.string().uuid() }).strict(),
  'queries.list': empty, 'queries.save': z.object({ id, name, connectionId: id.optional(), database: name.optional(), databaseContext:queryDatabaseContext.optional(), sql: text, updatedAt: z.string() }).strict(), 'queries.delete': z.object({ id }).strict(),
  'snippets.list': empty, 'snippets.save': snippetSchema, 'snippets.delete': z.object({ id }).strict(),
  ...snippetTransferSchemas,
  'history.list': z.object({ connectionId: id.optional() }).strict(), 'tasks.list': empty, 'tasks.cancelState': taskCancelInputSchema,
  'history.page':historyPageInputSchema,'history.pageContinue':localSqlPageNextSchema,'history.pageRelease':localSqlPageReleaseSchema,'history.read':historyReadSchema,'history.readBatch':historyReadBatchSchema,'history.readError':historyRecordReferenceSchema,'history.readSql':historyRecordReferenceSchema, 'history.exportSql': historyExportSqlSchema,
  'history.deletePreview': historyDeletePreviewInputSchema, 'history.deleteApply': historyDeleteApplyInputSchema, 'history.deleteRelease': historyDeleteReleaseInputSchema,
  'history.saveQuery': historySaveQuerySchema,
  'history.saveQueryBatch': historySaveQueryBatchSchema,
  'history.exportSqlArchive': historyExportSqlArchiveSchema,
  'history.copySql': historyRecordReferenceSchema,
  'queryFileSources.recent': queryRecentFilesSchema, 'queryFileSources.forgetRecent': queryRecentFileForgetSchema,
  'explainFiles.open': empty,
  'resultSnapshotFiles.open': empty,
  'resultSnapshotFiles.save': z.object({ snapshot: z.unknown().transform(value => parseQueryResultSnapshot(value)) }).strict(),
  'tableDraftFiles.open': tableDraftOpenSchema, 'tableDraftFiles.save': tableDraftSaveSchema, 'table.draftVerify': tableDraftVerifySchema,
  'binaryCellFiles.open': binaryCellFileOpenSchema,
  'sqlite.jsonb.convert': sqliteJsonbConvertSchema,
  'table.filteredDelete.preview': tableFilteredDeletePreviewInputSchema,
  'table.filteredDelete.apply': tableFilteredDeleteApplyInputSchema,
  'table.filteredDelete.release': tableFilteredDeleteReleaseInputSchema,
  'table.filteredUpdate.preview': tableFilteredUpdatePreviewInputSchema,
  'table.filteredUpdate.apply': tableFilteredUpdateApplyInputSchema,
  'table.filteredUpdate.release': tableFilteredUpdateReleaseInputSchema,
  'binaryCellFiles.save': binaryCellFileSaveSchema,
  'relationshipDiagram.savePng': relationshipDiagramPngSchema,
  'gridRange.savePng': gridRangePngSchema,
  'gridRange.choosePng': empty,
  'cellFiles.saveText': textCellFileSaveSchema,
  'dataCompare.report.save': z.object({ report: dataCompareReportDocumentSchema }).strict(),
  'dataCompare.crossEngineReport.save': crossEngineCompareReportInputSchema,
  'structureCompare.crossEngineReport.save': crossEngineStructureReportInputSchema,
  'structureCompare.report.save': z.object({ report: structureCompareReportDocumentSchema }).strict(),
  'structureCompare.report.open': empty,
  'schema.databaseDrop.get': z.object({ connectionId: id, database: databaseDropName, taskId: id }).strict(),
  'schema.databaseDrop.preview': z.object({ snapshotId: id, taskId: id }).strict(),
  'schema.databaseDrop.apply': z.object({ previewToken: id, confirmation: databaseDropName, acknowledgements: z.array(z.enum(databaseDropAcknowledgements)).length(databaseDropAcknowledgements.length).refine(values => new Set(values).size === values.length), taskId: id }).strict(),
  'schema.databaseDrop.release': z.object({ snapshotId: id.optional(), previewToken: id.optional() }).strict().refine(value => !!value.snapshotId || !!value.previewToken),
  'schema.databaseDefaultEncoding.get': z.object({ connectionId: id, database: foreignKeyTargetName, taskId: id }).strict(),
  'schema.databaseDefaultEncoding.preview': z.object({ snapshotId: id, charset: z.string().regex(/^[A-Za-z0-9_]{1,64}$/), collation: z.string().regex(/^[A-Za-z0-9_]{1,64}$/), taskId: id }).strict(),
  'schema.databaseDefaultEncoding.apply': z.object({ previewToken: id, confirmation: foreignKeyTargetName, acknowledgements: z.array(z.enum(databaseDefaultEncodingAcknowledgements)).length(databaseDefaultEncodingAcknowledgements.length).refine(values => new Set(values).size === values.length), taskId: id }).strict(),
  'schema.databaseDefaultEncoding.release': z.object({ snapshotId: id.optional(), previewToken: id.optional() }).strict().refine(value => !!value.snapshotId || !!value.previewToken),
  'explainFiles.save': z.object({ snapshot: z.unknown().transform(value => parsePlanSnapshot(value)) }).strict(),
  ...queryFileReloadSchemas,
  'queryFileSources.cancel': queryFileSourceCancelSchema, 'queryFileSources.open': queryFileSourceOpenSchema, 'queryFileSources.save': queryFileSourceSaveSchema, 'queryFileSources.saveAs': queryFileSourceSaveAsSchema, 'queryFileSources.status': queryFileSourceStatusSchema, 'queryFileSources.release': queryFileSourceReleaseSchema,
  'queryFileSources.handoff': queryFileSourceHandoffSchema,
  'externalSqlEditor.status': empty, 'externalSqlEditor.choose': empty, 'externalSqlEditor.clear': empty,
  ...savedQueryExternalSchemas,
  'settings.get': empty, 'settings.save': settingsRawWriteSchema.pipe(z.object({ theme: z.enum(['dark','light']), sidebarWidth: z.number().min(180).max(600), sidebarView: sidebarViewSchema.optional(), objectInformationWidth: objectInformationWidthSchema.optional(), resultLimit: z.number().int().min(1).max(100000), pageSize: z.number().int().min(1).max(1000), dataTypeColors: z.boolean().optional(), editorFontSize: z.number().int().min(editorFontLimits.min).max(editorFontLimits.max).optional(), editorWordWrap: z.boolean().optional(), editorSqlFolding: z.boolean().optional(), editorLineNumbers: z.boolean().optional(), editorMatchBrackets: z.boolean().optional(), editorLocalReferences: z.boolean().optional(), editorTabSize: z.number().int().min(editorIndentationLimits.min).max(editorIndentationLimits.max).optional(), editorInsertSpaces: z.boolean().optional(), sqlKeywordCase: z.enum(['preserve', 'upper', 'lower']).optional(), sqlExpressionWidth: z.number().int().min(sqlExpressionWidthLimits.min).max(sqlExpressionWidthLimits.max).optional(), tabs: z.array(z.object({ id, kind: z.enum(['query','table','objects']), title: name, connectionId: id, database: z.string().optional(), objectCategory: z.enum(objectCategories).optional(), databaseContext:queryDatabaseContext.optional(), table: z.string().optional(), sql: text.optional(), sourceBinding: querySourceBindingSchema.optional(), fileSourceBinding: queryFileSourceRefSchema.optional(), queryEditorHeight: z.number().int().min(queryLayoutLimits.minEditorHeight).max(queryLayoutLimits.maxEditorHeight).optional(), queryEditorWidth: z.number().int().min(queryLayoutWidthLimits.minEditorWidth).max(queryLayoutWidthLimits.maxEditorWidth).optional(), queryResultPlacement: z.enum(queryResultPlacements).optional(), queryPinned: z.boolean().optional() }).strict()).max(100), activeTabId: z.string().optional() }).strict().superRefine((value, context) => { try { assertEditorIndentationWrite(value); assertQueryLayoutWrite(value); assertQueryFileSourceSettings(value); assertObjectBrowserTabs(value); assertQueryTabPinWrite(value); } catch (error) { context.addIssue({ code: z.ZodIssueCode.custom, message: error instanceof Error ? error.message : '工作区偏好无效' }); } }))
};

/** 只接受已声明命令；剔除任意路径、原型字段和其他非约定输入。 */
export function validateCommand(command: string, input: unknown): unknown {
  if (!Object.hasOwn(commandSchemas, command)) throw new Error('不支持的客户端操作');
  // 原文件指纹不能由访问器、隐藏属性或继承配置提升为当前来源；先核描述符再交对象解析。
  if ((command === 'files.import' || command === 'files.preflight') && input && typeof input === 'object' && 'expectedSource' in input) {
    const descriptor = Object.getOwnPropertyDescriptor(input, 'expectedSource');
    if (!descriptor || !descriptor.enumerable || !('value' in descriptor)) throw Error('参数无效：原文件指纹必须为自有数据属性');
    importFileSourceSchema.parse(descriptor.value);
  }
  // 提交策略先核原始自有数据属性，不能让对象解析将继承值或访问器提升为一次写入授权。
  if (command === 'files.import' && input && typeof input === 'object') {
    try { const format = Object.getOwnPropertyDescriptor(input, 'format'); const value = format && 'value' in format && typeof format.value === 'string' ? format.value : ''; fileImportTransactionMode(value, input); fileImportConflict(value, input, Object.hasOwn(input, 'batch')); }
    catch (error) { throw new Error(`参数无效：${error instanceof Error ? error.message : '提交方式无效'}`); }
  }
  if ((command === 'excel.import' || command === 'files.preflight') && input && typeof input === 'object') {
    try { excelImportConflict(input); }
    catch (error) { throw new Error(`参数无效：${error instanceof Error ? error.message : '冲突处理无效'}`); }
  }
  // 先检查原始自有字段，避免optional或对象解析把显式undefined/继承值变成缺项。
  if (command === 'settings.save' && input && typeof input === 'object') {
    try { assertQueryLayoutWrite(input as { tabs?: unknown }); assertQueryFileSourceSettings(input as { tabs?: unknown }); assertObjectBrowserTabs(input as { tabs?: unknown }); assertQueryTabPinWrite(input as { tabs?: unknown }); }
    catch (error) { throw new Error(`参数无效：${error instanceof Error ? error.message : '查询布局无效'}`); }
  }
  const result = commandSchemas[command as Command].safeParse(input);
  if (!result.success) throw new Error(`参数无效：${result.error.issues.map(x => `${x.path.join('.')} ${x.message}`).join('；')}`);
  return result.data;
}
import { databaseDropAcknowledgements, validateDatabaseDropName } from './databaseDrop';
