import { sidebarViewSchema } from '../shared/sidebarView';
import { objectInformationWidthSchema } from '../shared/objectInformationLayout';
import { manualJoinDesignLimits, manualJoinDesignSchema, manualJoinDesignSaveSchema, singleTableQueryDesignSchema, type QueryBuilderDesign, type ManualJoinDesignScope, type ManualJoinDesignSelect, type ManualJoinDesignSave, type ManualJoinDesignSummary } from '../shared/manualJoinDesigns';
import { singleQueryDesignSaveSchema, singleQueryDraftSchema, type SingleQueryDraft, type SingleQueryDesignScope,
  type SingleQueryDesignSelect, type SingleQueryDesignSave } from '../shared/singleQueryDesigns';

import { sameConnectionFamily } from '../shared/connectionDialect';
import { savedQueryExternalZh } from '../shared/savedQueryExternalEdit';
import { savedQueryExternalRecordSchema, type SavedQueryExternalRecord } from './savedQueryExternalEdit';
import { sqliteTablePresetTargetSchema, sqliteTablePresetSaveSchema, sqliteTablePresetSelectSchema, sqliteTablePresetDocumentSchema, sqliteTablePresetLayoutsSchema, sqliteTablePresetLimits, type SqliteTablePresetTarget, type SqliteTablePresetDocument, type SqliteTablePresetStoredSnapshot, type SqliteTablePresetSave, type SqliteTablePresetSelect } from '../shared/sqliteTablePresets';
import { RecordTemplateStorage, readRecordTemplateDocuments } from './recordTemplateStorage';
import type { RecordTemplateTarget, RecordTemplateSource } from '../shared/recordTemplates';
import { sqliteLayoutTargetSchema, sqliteLayoutDocumentSchema, sqliteLayoutResetSchema, sqliteLayoutSaveSchema, type SqliteLayoutStoredSnapshot, postgresLayoutSchemas, type PostgresLayoutDocument, type PostgresLayoutStoredSnapshot } from '../shared/sqliteTableLayout';
import { recoverSqliteObjectsTask } from '../shared/sqliteObjectsFact';
import { recoverSqliteTableMaintenanceTask } from '../shared/sqliteTableMaintenanceFact';
import { recoverSqliteTableRenameTask } from '../shared/sqliteTableRenameFact';
import { recoverSqliteIndexesTask } from '../shared/sqliteIndexesFact';
import { recoverSqliteTableRebuildTask } from '../shared/sqliteTableRebuildFact';
import { recoverSqliteColumnsTask } from '../shared/sqliteColumnsFact';
import { assertSqlKeywordCaseWrite, readSqlKeywordCase } from '../shared/sqlKeywordCase';
import { assertSqlExpressionWidthWrite, readSqlExpressionWidth } from '../shared/sqlExpressionWidth';
import { recoverSqliteImportTask } from '../shared/sqliteTableImportFact';
import { recoverSqliteWriteTask } from '../shared/sqliteWriteFact';
import { recoverDataSyncTask } from '../shared/dataSyncReceipt';
import { isDataTransferApplyCommand, recoverDataTransferTask } from '../shared/dataTransferReceipt';
import { postgresRecordMatchTaskKind, recoverResultInsertTask } from '../shared/resultInsertReceipt';
import { isPostgresStructureSyncCommand, recoverStructureSyncTask } from '../shared/structureSyncReceipt';
import { recoverSqliteTableCreateTask } from '../shared/sqliteTableCreateFact';
import { restoreSqliteStructureSyncReceipt } from '../shared/sqliteStructureSyncFact';
import { assertQueryTabPinWrite } from '../shared/queryTabPin';
import { assertObjectBrowserTabs, readObjectBrowserTabs } from '../shared/objectBrowser';
import { assertQueryFileSourceSettings, queryFileSourceRefSchema, sameQueryFileSource, type QueryFileSourceRef } from '../shared/queryFileSources';
import { privateQueryFileSourceSchema, type PrivateQueryFileSource } from './queryFileSourceRecords';
import { privateQueryRecentFilesSchema, rememberQueryFile, type PrivateQueryRecentFile } from './queryFileRecents';
import { assertQueryLayoutWrite, readQueryEditorHeight, readQueryEditorWidth, readQueryResultPlacement } from '../shared/queryLayout';
import { assertEditorIndentationWrite, editorIndentationLimits, readEditorInsertSpaces, readEditorTabSize } from '../shared/editorIndentation';
import { assertEditorWordWrap, defaultEditorWordWrap, readEditorWordWrap } from '../shared/editorWordWrap';
import { assertEditorFontSize, editorFontLimits, readEditorFontSize } from '../shared/editorFont';
import { connectionTransferDocumentSchema, connectionTransferLimits, exportConnectionProfile, importConnectionProfile, importReplacementProfile, type ExportedConnectionProfile } from '../shared/connectionTransfer';
import { connectionReplacementText } from '../shared/connectionTransferMessages';
import { connectionOrganizationApplySchema, connectionOrganizationDefaultColor, type ConnectionOrganizationApply, type ConnectionOrganizationSnapshot } from '../shared/connectionOrganization';
import { connectionOrganizationZh } from '../shared/connectionOrganization.zh-CN';
import { assertTlsPassphrase, tlsCredentialMessages } from '../shared/tlsCredentials';
import { parseTableApplyReceipt, interruptTableApplyReceipt, tableApplyReceiptLimits, type TableApplyReceipt, type TableApplyReceiptListInput, type TableApplyReceiptPage } from '../shared/tableApplyReceipt';
import { persistedTaskMessage } from './taskPrivacy';
import initSqlJs, { type Database, type SqlValue } from 'sql.js';
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import type { AppSettings, ConnectionProfile, NetworkConnectionProfile, SqliteConnectionProfile, HistoryEntry, SavedQuery, SqlSnippet, TaskRecord } from '../shared/contracts';
import { fullQueryExportProfileMutation, fullQueryExportProfileScope, readFullQueryExportProfiles, type FullQueryExportProfile } from '../shared/fullQueryExportProfiles';
import { validateSnippetBudget } from '../shared/snippets';
import { validateSnippetCollection, snippetTransferZh } from '../shared/snippetTransfer';
import { tablePreferenceSaveSchema, tablePreferenceTargetSchema, tablePreferencesSchema, tablePreferencesLimits, tablePreferenceTargetChanged, validateTablePreferenceBudget, type TablePreferenceTarget, type TablePreferences } from '../shared/tablePreferences';
import{savedQueryImportArchiveLimits,savedQueryImportLimits,savedQuerySearchLimits,type SavedQueryImportTarget}from'../shared/savedQuerySearch';
import { savedQueryFavoriteSchema, savedQueryRecentLimit, savedQueryRememberOpenSchema, type SavedQueryFavoriteInput, type SavedQueryPageInput, type SavedQueryPagePosition, type SavedQueryRememberOpenInput } from '../shared/savedQueryPages';
import { historySaveBatchLimits, type HistoryPagePosition, type HistoryPageInput } from '../shared/historyPages';
import { emptyWorkbench, workbenchDocumentSchema, workbenchSaveSchema, type WorkbenchSnapshot } from '../shared/workbench';
import { queryCreateSchema, queryUpdateSourceSchema, sameSavedQueryContext, savedQueryOriginContext, type QuerySaveContent, type QuerySaveResult } from '../shared/queryBinding';
import { bindSavedQuery, queryConnectionDigest } from './queryBinding';
import { matchesSqliteNetworkPair, sqliteNetworkReviewProfile, type SqliteNetworkCompareScope } from '../shared/sqliteNetworkCompare';
import { dataCompareProfileDialects, dataCompareProfileMutationSchema, dataCompareProfileReadSchema, dataCompareProfileListSchema, readDataCompareProfiles,
  type DataCompareProfileConfiguration, type DataCompareProfileScope, type DataCompareProfileSummary, type StoredDataCompareProfile } from '../shared/dataCompareProfiles';
import type { MysqlDataTransferConfiguration } from '../shared/mysqlDataTransfer';
import { mysqlDataTransferProfileMutationSchema, readMysqlDataTransferProfiles } from '../shared/mysqlDataTransferProfiles';
import { postgresBatchDataTransferProfileMutationSchema, postgresDataTransferProfileMutationSchema,
  readPostgresBatchDataTransferProfiles, readPostgresDataTransferProfiles } from '../shared/postgresDataTransferProfiles';
import { dataTransferProfileReadSchema, type DataTransferProfileMutation, type DataTransferProfileSummary,
  type StoredDataTransferProfile } from '../shared/dataTransferProfiles';
import { readSqliteDataTransferProfiles, sqliteDataTransferProfileMutationSchema } from '../shared/sqliteDataTransferProfiles';
import { readSqliteNetworkImportProfiles, sqliteNetworkImportProfileMutationSchema,
  type SqliteNetworkImportConfiguration } from '../shared/sqliteNetworkImportProfiles';
import { readSqliteOutboundTransferProfiles, sqliteOutboundTransferProfileMutationSchema,
  type SqliteOutboundTransferConfiguration } from '../shared/sqliteOutboundTransferProfiles';
import type { SqliteTableTransferConfiguration } from '../shared/sqliteTableCreate';
import type { PostgresTableTransferBatchConfiguration, PostgresTableTransferConfiguration } from '../shared/postgresTableTransfer';
import type { CrossEngineTransferConfiguration } from '../shared/postgresMysqlTransfer';
import { crossEngineTransferProfileMutationSchema, readCrossEngineTransferProfiles, type CrossEngineTransferProfileConfiguration } from '../shared/crossEngineTransferProfiles';
import { tablePresetDocumentSchema, tablePresetListSchema, tablePresetSaveSchema, tablePresetSelectSchema, validateTablePresetBudget, type TablePresetTarget, type TablePresetSource, type TablePresetStoredSnapshot as TablePresetSnapshot, type TablePresetSelect } from '../shared/tablePresets';
import { mysqlPresetLayoutsSchema, postgresPresetLayoutsSchema, postgresTablePresetDocumentSchema, postgresTablePresetListSchema, postgresTablePresetSaveSchema, postgresTablePresetSelectSchema, type TablePresetSave } from '../shared/tablePresets';
import { postgresIdentifier, postgresRelationName } from '../shared/postgresSql';
import { queryResultPresetDocumentSchema, queryResultPresetListSchema, queryResultPresetSaveSchema, queryResultPresetSelectSchema, queryResultPresetRenameSchema, validateQueryResultPresetBudget, type QueryResultPresetSource, type QueryResultPresetStoredSnapshot, type QueryResultPresetValue, type QueryResultPresetSelect, type QueryResultPresetSave, type QueryResultPresetRename } from '../shared/queryResultPresets';
import { importPresetDocumentSchema, importPresetSaveSchema, importPresetDeleteSchema, importPresetLimits, importPresetText, type ImportPresetDocument, type ImportPresetSnapshot, type ImportPresetSaveInput, type ImportPresetDeleteInput } from '../shared/importPresets';
import { parseSavedQueryRecord } from './savedQuerySearchMatch';
import { savedQueryRebindLimits, savedQueryRebindSchema } from '../shared/savedQueryRebind';
import { savedQueryRenameSchema, savedQueryRenameZh } from '../shared/savedQueryRename';
import { savedQueryDuplicateBatchLimits, savedQueryDuplicateBatchSchema, savedQueryDuplicateSchema, savedQueryDuplicateZh, type SavedQueryDuplicateBatchResult } from '../shared/savedQueryDuplicate';
import { savedQueryDeleteSelectedLimits, savedQueryDeleteSelectedSchema, savedQueryDeleteSelectedZh } from '../shared/savedQueryDeleteSelected';
import { parseHistoryRecord } from './historyPageMatch';
import { historyDeleteText, type HistoryDeleteReference } from '../shared/historyDelete';
import { historyDeleteByteTotal, historyDeleteReferences } from './historyDeleteStorage';
import { savedQueryOrganizationApplySchema, savedQueryGroupIds, type SavedQueryGroupTarget, type SavedQueryOrganizationApply } from '../shared/savedQueryOrganization';
import { applySavedQueryOrganization, readSavedQueryOrganization, savedQueryOrganizationRevision, savedQueryOrganizationSnapshot, savedQueryMembershipCondition, validateSavedQueryOrganizationStorage } from './savedQueryOrganizationStorage';

export interface SecretProtector { available(): boolean; encrypt(value: string): string; decrypt(value: string): string; }
export const defaultSettings: AppSettings = { theme: 'dark', sidebarWidth: 270, resultLimit: 1000, pageSize: 200, dataTypeColors: false, editorFontSize: editorFontLimits.defaultSize, editorWordWrap: defaultEditorWordWrap, editorTabSize: editorIndentationLimits.defaultTabSize, editorInsertSpaces: editorIndentationLimits.defaultInsertSpaces, tabs: [] };
/** 只由不可变预览生成，旧概要和单调修订共同约束最终原子替换。 */
export interface ConnectionImportStorageOptions { expectedRevision: number; replacements: { sourceId: string; targetId: string; previous: ExportedConnectionProfile }[]; }

// 名称键保留 UTF-8 字节，包括内嵌 NUL。损坏或超限文档留给原分页校验报告，不阻断配置库打开。
const savedQueryNameKey = `CASE WHEN length(CAST(data AS BLOB)) <= ${savedQuerySearchLimits.recordBytes} AND json_valid(data)
  THEN CASE WHEN json_type(data,'$.name')='text' AND length(CAST(json_extract(data,'$.name') AS BLOB)) <= 1024
    THEN CAST(json_extract(data,'$.name') AS BLOB) ELSE X'' END ELSE X'' END`;

// 统一用有限双精度键，保证取回 SQLite 游标后能原样绑定。坏记录仍由原全文校验报告。
const historyDurationValue = "CAST(json_extract(data,'$.elapsedMs') AS REAL)";
const historyDurationKey = `CASE WHEN length(CAST(data AS BLOB)) <= ${savedQuerySearchLimits.recordBytes} AND json_valid(data)
  THEN CASE WHEN json_type(data,'$.elapsedMs') IN ('integer','real') AND ${historyDurationValue} BETWEEN -${Number.MAX_VALUE} AND ${Number.MAX_VALUE}
    THEN ${historyDurationValue} ELSE 0.0 END ELSE 0.0 END`;

type QueryDesignLocation = { table: 'manual_join_designs' | 'single_table_query_designs' | 'single_relation_query_designs'; args: string[] };
// SQLite 保留 sqlite_ 前缀。已有方案仍读写原表，新 SQLite 方案使用独立表。
const dataTransferProfileTables = {
  mysql: 'mysql_data_transfer_profiles', postgres: 'postgres_data_transfer_profiles',
  postgres_batch: 'postgres_batch_data_transfer_profiles', sqlite: 'data_transfer_profiles_sqlite',
  cross_engine: 'cross_engine_data_transfer_profiles',
  sqlite_network: 'data_transfer_profiles_sqlite_network',
  sqlite_outbound: 'data_transfer_profiles_sqlite_outbound',
} as const;
type DataTransferProfileStore = keyof typeof dataTransferProfileTables;

/** 小型配置库在内存中运行 SQLite，写入时原子替换文件；无需打包本机 ABI 模块。 */
export class LocalStore {
  private connectionRevisionValue = 0;
  private readonly queryFileDocuments = new Map<string, object>();
  private readonly queryFileReloadGenerations = new Map<string, number>();
  private queryFileDocumentSnapshot?: AppSettings['tabs'];
  private queryRevisionValue=0;
  private queryOpenRevision = 0;
  private readonly queryOrganizationGeneration = randomUUID();
  private readonly importPresetGeneration = randomUUID();
  private historyRevisionValue=0;
  private snippetRevisionValue = 0;
  private volatileSecrets = new Map<string, string>();
  private guardedMutation = false;
  /** 绑定数据库、文件路径及系统凭据保护器；仅由 open 创建已迁移的存储实例。 */
  private constructor(private db: Database, private path: string, private protector: SecretProtector, private reopen: (data: Uint8Array) => Database) {}

  /** 加载实际 SQLite 文件并迁移；凭据保护由桌面主进程注入。 */
  static async open(path: string, wasmPath: string, protector: SecretProtector): Promise<LocalStore> {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    const SQL = await initSqlJs({ locateFile: () => wasmPath });
    const db = new SQL.Database(existsSync(path) ? readFileSync(path) : undefined);
    const store = new LocalStore(db, path, protector, data => new SQL.Database(data));
    try { store.migrate(); } catch (error) { store.close(); throw error; }
    return store;
  }

  /** 版本迁移在事务中进行，失败时保留原磁盘文件。 */
  private migrate(): void {
    const version = Number(this.db.exec('PRAGMA user_version')[0]?.values[0]?.[0] ?? 0);
    if (version > 9) throw new Error('配置库由更新版本的 DBArk 创建，请使用新版本打开');
    // schema9新增按查询文档隔离的私有文件来源表；旧版本不可降级打开。
    // 未知方案版本或损坏文档在任何迁移落盘前拒绝，不能猜测降级或重写原文件。
    if (this.db.exec("SELECT 1 FROM sqlite_master WHERE type='table' AND name='table_presets'").length) {
      for (const document of this.records<unknown>('SELECT data FROM table_presets')) tablePresetDocumentSchema.parse(document);
    }
    if (this.db.exec("SELECT 1 FROM sqlite_master WHERE type='table' AND name='table_presets_postgres'").length) {
      for (const document of this.records<unknown>('SELECT data FROM table_presets_postgres')) postgresTablePresetDocumentSchema.parse(document);
    }
    for (const [table, schema] of [['table_preset_layouts', mysqlPresetLayoutsSchema], ['table_preset_layouts_postgres', postgresPresetLayoutsSchema]] as const) {
      if (!this.db.exec("SELECT 1 FROM sqlite_master WHERE type='table' AND name='" + table + "'").length) continue;
      const [[count, bytes]] = this.db.exec('SELECT COUNT(*), COALESCE(SUM(length(CAST(data AS BLOB))),0) FROM ' + table)[0].values;
      validateTablePresetBudget(Number(count), 0, Number(bytes));
      for (const document of this.records<unknown>('SELECT data FROM ' + table)) schema.parse(document);
    }
    // 可选元数据也须先完整校验；坏文档不能被迁移或任务恢复写盘掩盖。
    if (this.db.exec("SELECT 1 FROM sqlite_master WHERE type='table' AND name='query_result_presets'").length) this.validateQueryResultPresetCollection();
    // 可选导入配置先校验原始字节和完整文档；未知版本不能被任何迁移写盘覆盖。
    if (this.db.exec("SELECT 1 FROM sqlite_master WHERE type='table' AND name='import_presets'").length) this.readImportPresetDocument();
    validateSavedQueryOrganizationStorage(this.db);
    if (this.db.exec("SELECT 1 FROM sqlite_master WHERE type='table' AND name='table_presets_sqlite'").length) this.validateSqlitePresetRows();
    if (this.db.exec("SELECT 1 FROM sqlite_master WHERE type='table' AND name='table_layouts_sqlite'").length) this.validateLayoutRows(false);
    if (this.db.exec("SELECT 1 FROM sqlite_master WHERE type='table' AND name='table_layouts_postgres'").length) this.validateLayoutRows(true);
    readRecordTemplateDocuments(this.db);
    this.mutate(() => {
      this.db.run(`CREATE TABLE IF NOT EXISTS connections (id TEXT PRIMARY KEY, data TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS secrets (connection_id TEXT NOT NULL, name TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY(connection_id,name));
        CREATE TABLE IF NOT EXISTS queries (id TEXT PRIMARY KEY, data TEXT NOT NULL, updated_at TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS queries_updated_id ON queries(updated_at COLLATE BINARY DESC,id COLLATE BINARY DESC);
        CREATE INDEX IF NOT EXISTS queries_name_id ON queries((${savedQueryNameKey}),id COLLATE BINARY);
        CREATE TABLE IF NOT EXISTS history (id TEXT PRIMARY KEY, connection_id TEXT NOT NULL, data TEXT NOT NULL, started_at TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS history_started_id ON history(started_at COLLATE BINARY DESC,id COLLATE BINARY DESC);
        CREATE INDEX IF NOT EXISTS history_connection_started_id ON history(connection_id COLLATE BINARY,started_at COLLATE BINARY DESC,id COLLATE BINARY DESC);
        CREATE INDEX IF NOT EXISTS history_duration_started_id ON history((${historyDurationKey}),started_at COLLATE BINARY,id COLLATE BINARY);
        CREATE TABLE IF NOT EXISTS tasks (id TEXT PRIMARY KEY, data TEXT NOT NULL, started_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY CHECK(id=1), data TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS workbench (id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL, data TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS sql_snippets (id TEXT PRIMARY KEY, data TEXT NOT NULL, updated_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS table_preferences (connection_id TEXT NOT NULL, database_name TEXT NOT NULL, table_name TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(connection_id,database_name,table_name));
        CREATE TABLE IF NOT EXISTS table_apply_receipts (id TEXT PRIMARY KEY, data TEXT NOT NULL, started_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS table_presets (connection_id TEXT NOT NULL, database_name TEXT NOT NULL, table_name TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(connection_id,database_name,table_name));
        CREATE TABLE IF NOT EXISTS table_preset_layouts (connection_id TEXT NOT NULL, database_name TEXT NOT NULL, table_name TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(connection_id,database_name,table_name));
        DELETE FROM table_preset_layouts WHERE NOT EXISTS (SELECT 1 FROM table_presets AS p WHERE p.connection_id=table_preset_layouts.connection_id AND p.database_name=table_preset_layouts.database_name AND p.table_name=table_preset_layouts.table_name);
        CREATE TABLE IF NOT EXISTS table_presets_postgres (connection_id TEXT NOT NULL, database_name TEXT NOT NULL, table_name TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(connection_id,database_name,table_name));
        DELETE FROM table_presets_postgres WHERE NOT EXISTS (SELECT 1 FROM connections WHERE connections.id=table_presets_postgres.connection_id);
        CREATE TABLE IF NOT EXISTS table_preset_layouts_postgres (connection_id TEXT NOT NULL, database_name TEXT NOT NULL, table_name TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(connection_id,database_name,table_name));
        DELETE FROM table_preset_layouts_postgres WHERE NOT EXISTS (SELECT 1 FROM table_presets_postgres AS p WHERE p.connection_id=table_preset_layouts_postgres.connection_id AND p.database_name=table_preset_layouts_postgres.database_name AND p.table_name=table_preset_layouts_postgres.table_name);
        CREATE TABLE IF NOT EXISTS record_templates (connection_id TEXT NOT NULL, database_name TEXT NOT NULL, table_name TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(connection_id,database_name,table_name));
        DELETE FROM record_templates WHERE NOT EXISTS (SELECT 1 FROM connections WHERE connections.id=record_templates.connection_id);
        -- SQLite命名筛选为可选schema9元数据，与MySQL方案合同隔离。
        CREATE TABLE IF NOT EXISTS table_presets_sqlite (connection_id TEXT NOT NULL, database_name TEXT NOT NULL, table_name TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(connection_id,database_name,table_name));
        DELETE FROM table_presets_sqlite WHERE NOT EXISTS (SELECT 1 FROM connections WHERE connections.id=table_presets_sqlite.connection_id);
        CREATE TABLE IF NOT EXISTS table_preset_layouts_sqlite (connection_id TEXT NOT NULL, database_name TEXT NOT NULL, table_name TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(connection_id,database_name,table_name));
        DELETE FROM table_preset_layouts_sqlite WHERE NOT EXISTS (SELECT 1 FROM table_presets_sqlite AS p WHERE p.connection_id=table_preset_layouts_sqlite.connection_id AND p.database_name=table_preset_layouts_sqlite.database_name AND p.table_name=table_preset_layouts_sqlite.table_name);
        -- SQLite列布局是独立可选元数据，不改变原MySQL偏好或行数据。
        CREATE TABLE IF NOT EXISTS table_layouts_sqlite (connection_id TEXT NOT NULL, database_name TEXT NOT NULL, table_name TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(connection_id,database_name,table_name));
        DELETE FROM table_layouts_sqlite WHERE NOT EXISTS (SELECT 1 FROM connections WHERE connections.id=table_layouts_sqlite.connection_id);
        CREATE TABLE IF NOT EXISTS table_layouts_postgres (connection_id TEXT NOT NULL, database_name TEXT NOT NULL, table_name TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(connection_id,database_name,table_name));
        DELETE FROM table_layouts_postgres WHERE NOT EXISTS (SELECT 1 FROM connections WHERE connections.id=table_layouts_postgres.connection_id);
        CREATE TABLE IF NOT EXISTS query_file_sources (tab_id TEXT PRIMARY KEY, id TEXT NOT NULL UNIQUE, revision INTEGER NOT NULL, data TEXT NOT NULL);
        -- 最近列表仅为可选元数据缓存，旧schema9客户端可忽略，不改变文件来源的存储合同。
        CREATE TABLE IF NOT EXISTS query_file_recents (id INTEGER PRIMARY KEY CHECK(id=1), data TEXT NOT NULL);
        -- 查询结果整理方案是可选schema9元数据，不改变旧客户端的原生版本门槛。
        CREATE TABLE IF NOT EXISTS query_result_presets (connection_id TEXT PRIMARY KEY, data TEXT NOT NULL);
        -- 手动 JOIN 设计是独立的可选元数据。连接删除时清理精确所属行。
        CREATE TABLE IF NOT EXISTS manual_join_designs (
          id TEXT PRIMARY KEY, connection_id TEXT NOT NULL, database_name TEXT NOT NULL, table_name TEXT NOT NULL,
          name TEXT NOT NULL, source_digest TEXT NOT NULL, data TEXT NOT NULL,
          UNIQUE(connection_id, database_name, table_name, name)
        );
        CREATE TRIGGER IF NOT EXISTS manual_join_designs_cleanup AFTER DELETE ON connections
          BEGIN DELETE FROM manual_join_designs WHERE connection_id=OLD.id; END;
        DELETE FROM manual_join_designs WHERE NOT EXISTS (SELECT 1 FROM connections WHERE connections.id=manual_join_designs.connection_id);
        -- 单表设计保存在独立可选表，旧客户端仍可读写原 JOIN 设计。
        CREATE TABLE IF NOT EXISTS single_table_query_designs (
          id TEXT PRIMARY KEY, connection_id TEXT NOT NULL, database_name TEXT NOT NULL, table_name TEXT NOT NULL,
          name TEXT NOT NULL, source_digest TEXT NOT NULL, data TEXT NOT NULL,
          UNIQUE(connection_id, database_name, table_name, name)
        );
        CREATE TRIGGER IF NOT EXISTS single_table_query_designs_cleanup AFTER DELETE ON connections
          BEGIN DELETE FROM single_table_query_designs WHERE connection_id=OLD.id; END;
        DELETE FROM single_table_query_designs WHERE NOT EXISTS (SELECT 1 FROM connections WHERE connections.id=single_table_query_designs.connection_id);
        -- SQLite/PostgreSQL 草稿使用独立可选表，旧版 MySQL 单表与 JOIN 记录保持可读。
        CREATE TABLE IF NOT EXISTS single_relation_query_designs (
          id TEXT PRIMARY KEY, connection_id TEXT NOT NULL, database_name TEXT NOT NULL, table_name TEXT NOT NULL,
          name TEXT NOT NULL, source_digest TEXT NOT NULL, data TEXT NOT NULL,
          UNIQUE(connection_id, database_name, table_name, name)
        );
        CREATE TRIGGER IF NOT EXISTS single_relation_query_designs_cleanup AFTER DELETE ON connections
          BEGIN DELETE FROM single_relation_query_designs WHERE connection_id=OLD.id; END;
        DELETE FROM single_relation_query_designs WHERE NOT EXISTS (SELECT 1 FROM connections WHERE connections.id=single_relation_query_designs.connection_id);
        -- 文件解释及人工映射为可选schema9元数据，不保存路径、行值或连接身份。
        CREATE TABLE IF NOT EXISTS import_presets (id INTEGER PRIMARY KEY CHECK(id=1), data TEXT NOT NULL);
        -- 分组元数据与查询原文分离；旧schema9客户端可忽略，不改变来源摘要。
        CREATE TABLE IF NOT EXISTS saved_query_organization (id INTEGER PRIMARY KEY CHECK(id=1), data TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS saved_query_memberships (query_id TEXT PRIMARY KEY, group_id TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS saved_query_memberships_group ON saved_query_memberships(group_id,query_id);
        -- 旧客户端合法删除留下的孤儿成员不能在同ID重建时复活。
        DELETE FROM saved_query_memberships WHERE NOT EXISTS (SELECT 1 FROM queries WHERE queries.id=saved_query_memberships.query_id);
        -- 收藏只记录查询编号。删除触发器也覆盖旧客户端或批量删除路径。
        CREATE TABLE IF NOT EXISTS saved_query_favorites (query_id TEXT NOT NULL PRIMARY KEY);
        CREATE TRIGGER IF NOT EXISTS saved_query_favorites_cleanup AFTER DELETE ON queries
          BEGIN DELETE FROM saved_query_favorites WHERE query_id=OLD.id; END;
        CREATE TABLE IF NOT EXISTS saved_query_recent_opens (query_id TEXT NOT NULL PRIMARY KEY, ordinal INTEGER NOT NULL UNIQUE);
        CREATE TRIGGER IF NOT EXISTS saved_query_recent_opens_cleanup AFTER DELETE ON queries
          BEGIN DELETE FROM saved_query_recent_opens WHERE query_id=OLD.id; END;
        PRAGMA user_version=9;`);
    });
    for (const receipt of this.records<TableApplyReceipt>('SELECT data FROM table_apply_receipts').map(parseTableApplyReceipt)) if (receipt.phase !== 'terminal') this.saveTableApplyReceipt(interruptTableApplyReceipt(receipt));
    const confirmedEdits = new Map(this.records<TableApplyReceipt>('SELECT data FROM table_apply_receipts').map(parseTableApplyReceipt).filter(r => r.outcome === 'committed').map(r => [r.operationId, r]));
    // 旧通用表格任务也只保留固定概要，不能让历史服务器错误继续泄漏字段值。
    for (const task of this.tasks()) if (task.kind === 'table.apply') {
      const { errors: _errors, ...safe } = task;
      const confirmed = task.tableApplyReceiptId ? confirmedEdits.get(task.tableApplyReceiptId) : undefined, status = confirmed ? 'completed' as const : task.status;
      this.saveTask({ ...safe, status, ...(confirmed ? { progress: 100, finishedAt: confirmed.finishedAt } : {}), message: persistedTaskMessage('table.apply', { taskId: task.id, status, progress: task.progress, message: '' }) });
    }
    // SQLite最小提交事实独立恢复；已确认ACK不因旧running状态降级，COMMIT未知不重放。
    const storedTasks: (TaskRecord & { batchSyncReceipt?: unknown })[] = this.tasks();
    for (const task of storedTasks) if (task.kind === 'sqlite.importSource.inspect' || task.kind === 'sqlite.tableImport.apply' || task.kind === 'sqlite.tableEdit.apply') {
      const write = task.kind === 'sqlite.tableImport.apply' || task.kind === 'sqlite.importSource.inspect' ? recoverSqliteImportTask(task) : recoverSqliteWriteTask(task);
      const restored = task.kind === 'sqlite.tableEdit.apply' && (task.dataSyncReceipt !== undefined || task.batchSyncReceipt !== undefined)
        ? recoverDataSyncTask({ ...write, dataSyncReceipt: task.dataSyncReceipt, batchSyncReceipt: task.batchSyncReceipt }) : write;
      // 已完成且已脱敏的记录无需每次启动重写整份本地配置。
      if (Object.keys(task).length !== Object.keys(restored).length || Object.entries(restored).some(([key, value]) =>
        key === 'sqliteWrite' || key === 'dataSyncReceipt' ? JSON.stringify(task[key]) !== JSON.stringify(value) : task[key as keyof TaskRecord] !== value)) this.saveTask(restored);
    }
    // 首次打开旧配置时迁移多表回执；网络任务的在途状态交由原回执恢复规则处理。
    for (const task of storedTasks) if ((task.dataSyncReceipt !== undefined || task.batchSyncReceipt !== undefined) &&
      (/^(postgres|mysql)\.compareData\.(batchApply|syncApply)$/.test(task.kind) || task.kind === 'mysql.dataTransfer.crossApply')) {
      const restored = recoverDataSyncTask(task);
      if (JSON.stringify(task) !== JSON.stringify(restored)) this.saveTask(restored);
    }
    for (const task of storedTasks) if (task.dataTransferReceipt !== undefined && task.kind !== 'sqlite.tableCreate.apply' && isDataTransferApplyCommand(task.kind)) {
      const restored = recoverDataTransferTask(task);
      if (JSON.stringify(task) !== JSON.stringify(restored)) this.saveTask(restored);
    }
    for (const task of storedTasks) if (task.resultInsertReceipt !== undefined && (task.kind === 'result.insertApply' || task.kind === postgresRecordMatchTaskKind)) {
      const restored = recoverResultInsertTask(task);
      if (JSON.stringify(task) !== JSON.stringify(restored)) this.saveTask(restored);
    }
    for (const task of storedTasks) if (task.structureSyncReceipt !== undefined &&
      (task.kind === 'schema.compareApply' || task.kind === 'schema.compareBatchApply' || task.kind === 'mysql.dataTransfer.crossApplyStructureBatch' || isPostgresStructureSyncCommand(task.kind))) {
      const restored = recoverStructureSyncTask(task);
      if (JSON.stringify(task) !== JSON.stringify(restored)) this.saveTask(restored);
    }
    // 索引DDL按独立语句事实恢复；只读目录与能力、表达式和SQL均不随任务恢复。
    for (const task of this.tasks()) if (task.kind.startsWith('sqlite.indexes.')) {
      const restored = restoreSqliteStructureSyncReceipt(task, recoverSqliteIndexesTask(task));
      if (JSON.stringify(task) !== JSON.stringify(restored)) this.saveTask(restored);
    }
    // 对象定义仅恢复最小ACK，不恢复原SQL、预览目录或执行能力。
    for (const task of this.tasks()) if (task.kind.startsWith('sqlite.objects.')) {
      const restored = restoreSqliteStructureSyncReceipt(task, recoverSqliteObjectsTask(task));
      if (JSON.stringify(task) !== JSON.stringify(restored)) this.saveTask(restored);
    }
    // 表清空／删除仅恢复最小原生事务事实，不恢复预览、目录或写入能力。
    for (const task of this.tasks()) if (task.kind.startsWith('sqlite.tableMaintenance.')) {
      const restored = recoverSqliteTableMaintenanceTask(task);
      if (JSON.stringify(task) !== JSON.stringify(restored)) this.saveTask(restored);
    }
    // 表重命名只恢复最小事实；新名、目录、导航身份和原ALTER不会成为重放任务。
    for (const task of this.tasks()) if (task.kind.startsWith('sqlite.tableRename.')) {
      const restored = recoverSqliteTableRenameTask(task);
      if (JSON.stringify(task) !== JSON.stringify(restored)) this.saveTask(restored);
    }
    // 重建只恢复最小行数与事务ACK，草稿、完整SQL和临时候选能力不恢复。
    for (const task of this.tasks()) if (task.kind.startsWith('sqlite.tableRebuild.')) {
      const restored = restoreSqliteStructureSyncReceipt(task, recoverSqliteTableRebuildTask(task));
      if (JSON.stringify(task) !== JSON.stringify(restored)) this.saveTask(restored);
    }
    for (const task of this.tasks()) if (task.kind.startsWith('sqlite.columns.')) {
      const restored = restoreSqliteStructureSyncReceipt(task, recoverSqliteColumnsTask(task));
      if (JSON.stringify(task) !== JSON.stringify(restored)) this.saveTask(restored);
    }
    // 原生建表以独立事务回执恢复，不把MySQL隐式提交语义或行数套到DDL语句数上。
    for (const task of this.tasks()) if (task.kind === 'sqlite.tableCreate.apply') {
      const restored = restoreSqliteStructureSyncReceipt(task, recoverSqliteTableCreateTask(task));
      if (JSON.stringify(task) !== JSON.stringify(restored)) this.saveTask(restored);
    }
    // 上次异常退出的长任务不自动重试，尤其不能重放写操作。
    for (const task of this.tasks()) if (task.status === 'running') this.saveTask({ ...task, status: 'failed', finishedAt: new Date().toISOString(), message: '应用上次退出时任务未完成，请核对数据库状态' });
  }

  /** 参数化读取 JSON 记录，无论成功失败都释放 SQLite 语句。 */
  private records<T>(sql: string, params: SqlValue[] = []): T[] {
    const stmt = this.db.prepare(sql);
    try { stmt.bind(params); const rows: T[] = []; while (stmt.step()) rows.push(JSON.parse(String(stmt.getAsObject().data)) as T); return rows; }
    finally { stmt.free(); }
  }

  /** 原子替换配置文件，写盘失败交给调用者恢复内存快照。 */
  private flush(beforeReplace?: () => void): void {
    const temporary = `${this.path}.tmp`;
    writeFileSync(temporary, this.db.export(), { mode: 0o600 });
    // 同步写盘也可能跨过预览期限；只在发布前检查，成功替换后不再制造失败结果。
    try { beforeReplace?.(); } catch (error) {
      try { unlinkSync(temporary); } catch { /* 不覆盖原归属错误，目标配置文件仍未替换。 */ }
      throw error;
    }
    renameSync(temporary, this.path);
  }

  /** 文件写入失败时同时恢复内存数据库和会话凭据，防止后续保存悄悄提交失败操作。 */
  private mutate(action: () => void, assertCurrent?: () => void): void {
    // 归属回调可读取存储，但不得在受保护事务中重入另一次写操作。
    if (this.guardedMutation) throw Error('本地数据正在提交，请稍后重试');
    const snapshot = this.db.export();
    const secrets = new Map(this.volatileSecrets);
    if (assertCurrent) this.guardedMutation = true;
    try {
      this.db.run('BEGIN'); action(); assertCurrent?.(); this.db.run('COMMIT'); this.flush(assertCurrent); this.queryFileDocumentSnapshot = undefined;
    } catch (error) {
      try { this.db.run('ROLLBACK'); } catch { /* COMMIT 后的磁盘错误没有活动事务。 */ }
      this.db.close(); this.db = this.reopen(snapshot); this.volatileSecrets = secrets; this.queryFileDocumentSnapshot = undefined;
      throw new Error(`本地数据保存失败，修改未保存：${error instanceof Error ? error.message : String(error)}`);
    } finally { if (assertCurrent) this.guardedMutation = false; }
  }

  /** 优先读取会话凭据；持久化密文只能通过系统保护器解密。 */
  private readSecret(connectionId: string, name: string): string | undefined {
    const volatile = this.volatileSecrets.get(`${connectionId}\0${name}`);
    if (volatile !== undefined) return volatile;
    const stmt = this.db.prepare('SELECT value FROM secrets WHERE connection_id=? AND name=?');
    try {
      stmt.bind([connectionId, name]);
      if (!stmt.step()) return undefined;
      if (!this.protector.available()) throw new Error('系统凭据加密不可用，请重新输入连接密码');
      try { return this.protector.decrypt(String(stmt.get()[0])); }
      catch { throw new Error('无法解密已保存的凭据，请重新输入密码并保存连接'); }
    } finally { stmt.free(); }
  }

  /** 判断凭据是否存在，不向界面返回任何明文内容。 */
  private hasSecret(connectionId: string, name: string): boolean {
    if (this.volatileSecrets.has(`${connectionId}\0${name}`)) return true;
    const stmt = this.db.prepare('SELECT 1 FROM secrets WHERE connection_id=? AND name=?');
    try { stmt.bind([connectionId, name]); return stmt.step(); } finally { stmt.free(); }
  }

  /** 缺省保持原值，空值清除；系统加密不可用时仅保存到内存。 */
  private putSecret(connectionId: string, name: string, value: string | undefined, remember: boolean): void {
    const effective = value === undefined ? this.readSecret(connectionId, name) : value;
    this.db.run('DELETE FROM secrets WHERE connection_id=? AND name=?', [connectionId, name]);
    this.volatileSecrets.delete(`${connectionId}\0${name}`);
    // 显式空字符串表示清除凭据，不为“空密码”保留密文或已保存标记。
    if (effective === undefined || effective === '') return;
    if (remember && this.protector.available()) {
      let encrypted: string;
      try { encrypted = this.protector.encrypt(effective); }
      catch (error) { if (name === 'tlsPassphrase') throw new Error(tlsCredentialMessages.saveFailed); throw error; }
      this.db.run('INSERT INTO secrets VALUES (?,?,?)', [connectionId, name, encrypted]);
    }
    else this.volatileSecrets.set(`${connectionId}\0${name}`, effective);
  }

  /** 返回界面的连接配置只携带是否存在凭据的标记。 */
  connections(): ConnectionProfile[] {
    return this.records<ConnectionProfile>('SELECT data FROM connections ORDER BY rowid').map(profile => {
      // SQLite没有秘密槽或凭据标记，历史临时选择令牌也不能重新交给界面。
      if (profile.dialect === 'sqlite') { const next = structuredClone(profile); delete next.sqlite.fileToken; return next; }
      return ({ ...profile, hasPassword: this.hasSecret(profile.id, 'password'), ssh: profile.ssh ? { ...profile.ssh, hasPassword: this.hasSecret(profile.id, 'sshPassword'), hasPassphrase: this.hasSecret(profile.id, 'sshPassphrase') } : undefined,
      // 旧TLS概要在没有新秘密时保持原形状，存在标记只由主进程秘密槽计算。
      ...(profile.tls && this.hasSecret(profile.id, 'tlsPassphrase') ? { tls: { ...profile.tls, hasPassphrase: true } } : {}) });
    });
  }

  /** 把连接与秘密分开存储，保存失败时恢复两者原始状态。 */
  saveConnection(input: NetworkConnectionProfile): NetworkConnectionProfile;
  saveConnection(input: SqliteConnectionProfile): SqliteConnectionProfile;
  saveConnection(input: ConnectionProfile): ConnectionProfile;
  saveConnection(input: ConnectionProfile): ConnectionProfile {
    if (input.dialect !== 'sqlite') assertTlsPassphrase(input.tls?.passphrase);
    const profile = structuredClone({ ...input, id: input.id || randomUUID() });
    const previous = this.records<ConnectionProfile>('SELECT data FROM connections WHERE id=?', [profile.id])[0];
    if (previous && !sameConnectionFamily(previous.dialect, profile.dialect)) throw new Error('不能更改已有连接的数据库类型，请另建连接');
    this.mutate(() => {
      if (profile.dialect === 'sqlite') {
        // Main已经兑换文件授权；持久记录只保存路径与模式，不保存临时令牌。
        delete profile.sqlite.fileToken;
      } else {
        const remember = profile.rememberPassword === true;
        this.putSecret(profile.id, 'password', profile.password, remember);
        this.putSecret(profile.id, 'sshPassword', profile.ssh?.password, remember);
        this.putSecret(profile.id, 'sshPassphrase', profile.ssh?.passphrase, remember);
        this.putSecret(profile.id, 'tlsPassphrase', profile.tls?.passphrase, remember);
        delete profile.password; delete profile.hasPassword;
        if (profile.ssh) { delete profile.ssh.password; delete profile.ssh.passphrase; delete profile.ssh.hasPassword; delete profile.ssh.hasPassphrase; }
        if (profile.tls) { delete profile.tls.passphrase; delete profile.tls.hasPassphrase; }
      }
      // 更换数据库目标时与连接配置一起提交；磁盘失败不能先丢失原布局。
      if (previous && tablePreferenceTargetChanged(previous, profile)) this.db.run('DELETE FROM table_preferences WHERE connection_id=?', [profile.id]);
      this.db.run('INSERT INTO connections VALUES (?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data', [profile.id, JSON.stringify(profile)]);
    });
    this.connectionRevisionValue++;
    return this.connections().find(x => x.id === profile.id)!;
  }

  /** 任意成功的连接配置或认证变更都会让导入预览失效，失败写盘不改变版本。 */
  connectionRevision(): number { return this.connectionRevisionValue; }

  /** 只读取公开概要与同一主进程全局修订，不解密凭据、不建立连接，也不对列表做隐式截断。 */
  connectionOrganization(): ConnectionOrganizationSnapshot { return { revision: this.connectionRevisionValue, connections: this.connections() }; }

  /** 整批CAS后仅改原SQLite JSON的显示元数据；全部目标先存在，随后一次事务落盘，失败不推进修订。 */
  applyConnectionOrganization(input: ConnectionOrganizationApply): ConnectionOrganizationSnapshot {
    const request = connectionOrganizationApplySchema.parse(input);
    if (request.expectedRevision !== this.connectionRevisionValue) throw Error(connectionOrganizationZh.stale);
    if (this.connectionRevisionValue >= Number.MAX_SAFE_INTEGER) throw Error(connectionOrganizationZh.revisionLimit);
    const profiles = request.ids.map(id => {
      const profile = this.records<ConnectionProfile>('SELECT data FROM connections WHERE id=?', [id])[0];
      if (!profile || profile.id !== id) throw Error(connectionOrganizationZh.missing);
      return profile;
    });
    // Main在此同步方法前逐id调用manager.assertAvailable；本方法不委派单项save/resolve或Broker。
    this.mutate(() => {
      if (request.expectedRevision !== this.connectionRevisionValue) throw Error(connectionOrganizationZh.stale);
      for (const profile of profiles) {
        const next = { ...profile };
        if (request.changes.group !== undefined) next.group = request.changes.group;
        if (request.changes.color !== undefined) next.color = request.changes.color ?? connectionOrganizationDefaultColor;
        this.db.run('UPDATE connections SET data=? WHERE id=?', [JSON.stringify(next), profile.id]);
      }
    });
    this.connectionRevisionValue++;
    return this.connectionOrganization();
  }

  /** 原连接概要决定方案来源，不解密秘密，也不读取SQLite数据库文件。 */
  private recordTemplateStore(): RecordTemplateStorage {
    return new RecordTemplateStorage(this.db, {
      source: (target: RecordTemplateTarget): RecordTemplateSource => {
        const profile = this.records<ConnectionProfile>('SELECT data FROM connections WHERE id=?', [target.connectionId])[0];
        if (!profile || !['mysql', 'mariadb', 'sqlite', 'postgresql'].includes(profile.dialect) || profile.dialect === 'sqlite' && target.database !== 'main') throw Error('记录模板连接已删除、驱动或目标库无效');
        if (profile.dialect === 'postgresql') {
          // 统一目录复合名，旧式 public 别名与目录入口不会产生两份模板。
          const { schema, name } = postgresRelationName(target.table);
          if (target.table !== postgresIdentifier(schema) + '.' + postgresIdentifier(name)) throw Error('记录模板需要完整的 PostgreSQL 架构和关系名');
        }
        const dialect = profile.dialect === 'sqlite' || profile.dialect === 'postgresql' ? profile.dialect : 'mysql';
        return { connectionRevision: this.connectionRevisionValue, connectionDigest: queryConnectionDigest(profile), dialect };
      },
      mutate: (action, assertCurrent) => this.mutate(action, assertCurrent),
    });
  }
  /** 模板入口共用原原子存储，不把行值放到settings、任务、执行历史或日志。 */
  recordTemplates(input: unknown) { return this.recordTemplateStore().list(input); }
  /** 新增或明确覆盖模板，复用原子落盘与归属校验。 */
  saveRecordTemplate(input: unknown, assertCurrent?: () => void) { return this.recordTemplateStore().save(input, assertCurrent); }
  /** 只修改本机名称，不续借已变化的连接来源。 */
  renameRecordTemplate(input: unknown, assertCurrent?: () => void) { return this.recordTemplateStore().rename(input, assertCurrent); }
  /** 仅删除本机条目，不发起数据库记录操作。 */
  deleteRecordTemplate(input: unknown, assertCurrent?: () => void) { return this.recordTemplateStore().remove(input, assertCurrent); }
  /** 显式领取原值前核对来源与所见修订。 */
  readRecordTemplate(input: unknown) { return this.recordTemplateStore().read(input); }

  /** 原连接概要决定方案来源，不解密秘密，也不读取SQLite数据库文件。 */
  private sqlitePresetSource(target: SqliteTablePresetTarget) {
    const profile = this.records<ConnectionProfile>('SELECT data FROM connections WHERE id=?', [target.connectionId])[0];
    if (!profile || profile.dialect !== 'sqlite') throw Error('SQLite方案连接已删除或类型已变化');
    return { connectionRevision: this.connectionRevisionValue, connectionDigest: queryConnectionDigest(profile) };
  }
  /** 原始字节先于JSON解析，逐条扫描可选元数据，防损坏内容先被巨量复制。 */
  private validateSqlitePresetRows(replacement?: SqliteTablePresetDocument, layoutData?: string): void {
    const statement = this.db.prepare('SELECT connection_id,database_name,table_name,data FROM table_presets_sqlite');
    let targets = replacement ? 1 : 0, entries = replacement?.entries.length ?? 0, bytes = replacement ? Buffer.byteLength(JSON.stringify(replacement) + replacement.target.connectionId + replacement.target.database + replacement.target.table) : 0;
    try {
      while (statement.step()) {
        const row = statement.get(); if (row.some(value => typeof value !== 'string')) throw Error('SQLite方案存储结构无效');
        const target = sqliteTablePresetTargetSchema.parse({ connectionId: row[0], database: row[1], table: row[2] });
        if (replacement && JSON.stringify(target) === JSON.stringify(replacement.target)) continue;
        targets++; bytes += row.reduce<number>((sum, value) => sum + Buffer.byteLength(String(value)), 0);
        if (targets > sqliteTablePresetLimits.targets || bytes > sqliteTablePresetLimits.totalBytes) throw Error('SQLite方案超过500个目标或8MiB本机内容上限');
        const document = sqliteTablePresetDocumentSchema.parse(JSON.parse(String(row[3])));
        if (JSON.stringify(document.target) !== JSON.stringify(target)) throw Error('SQLite方案存储目标不匹配');
        entries += document.entries.length;
        if (entries > sqliteTablePresetLimits.entries) throw Error('SQLite方案超过500项本机上限');
      }
    } finally { statement.free(); }
    if (layoutData && replacement) bytes += Buffer.byteLength(layoutData + replacement.target.connectionId + replacement.target.database + replacement.target.table);
    if (this.db.exec("SELECT 1 FROM sqlite_master WHERE type='table' AND name='table_preset_layouts_sqlite'").length) {
      const layouts = this.db.prepare('SELECT connection_id,database_name,table_name,data FROM table_preset_layouts_sqlite');
      let count = 0;
      try {
        while (layouts.step()) {
          const [connectionId, database, table, data] = layouts.get();
          const target = sqliteTablePresetTargetSchema.parse({ connectionId, database, table });
          if (replacement && JSON.stringify(target) === JSON.stringify(replacement.target)) continue;
          bytes += Buffer.byteLength(String(data) + target.connectionId + target.database + target.table);
          if (++count > sqliteTablePresetLimits.targets || bytes > sqliteTablePresetLimits.totalBytes) throw Error('SQLite方案布局超过本机数量或字节上限');
          sqliteTablePresetLayoutsSchema.parse(JSON.parse(String(data)));
        }
      } finally { layouts.free(); }
    }
    if (targets > sqliteTablePresetLimits.targets || entries > sqliteTablePresetLimits.entries || bytes > sqliteTablePresetLimits.totalBytes) throw Error('SQLite方案超过本机数量或字节上限');
  }
  /** 精确目标读取保修订墓碑；读取只访问本机配置，不连接服务器或目标文件。 */
  sqliteTablePresets(raw: unknown): SqliteTablePresetStoredSnapshot {
    const target = sqliteTablePresetTargetSchema.parse(raw), source = this.sqlitePresetSource(target);
    const value = this.records<unknown>('SELECT data FROM table_presets_sqlite WHERE connection_id=? AND database_name=? AND table_name=?', [target.connectionId, target.database, target.table])[0];
    const document = sqliteTablePresetDocumentSchema.parse(value ?? { version: 1, target, revision: 0, entries: [] });
    if (JSON.stringify(document.target) !== JSON.stringify(target)) throw Error('SQLite方案目标不匹配');
    if (!document.entries.length) return { ...document, source };
    const stored = this.records<unknown>('SELECT data FROM table_preset_layouts_sqlite WHERE connection_id=? AND database_name=? AND table_name=?', [target.connectionId, target.database, target.table])[0];
    const layouts = new Map(sqliteTablePresetLayoutsSchema.parse(stored ?? []).map(item => [item.id, item]));
    return { ...document, source, entries: document.entries.map(entry => {
      const item = layouts.get(entry.id);
      return item?.digest === this.presetEntryDigest(entry) ? { ...entry, layout: item.layout } : entry;
    }) };
  }
  /** 连接修订、路径摘要及文档CAS必须同时相同，客户端摘要本身不能授予来源。 */
  private checkedSqlitePresets(input: SqliteTablePresetSave | SqliteTablePresetSelect): SqliteTablePresetStoredSnapshot {
    const current = this.sqliteTablePresets({ connectionId: input.connectionId, database: input.database, table: input.table });
    if (current.revision !== input.expectedRevision || JSON.stringify(current.source) !== JSON.stringify(input.source)) throw Error('SQLite方案或连接配置已变化，请刷新后重试');
    return current;
  }
  /** 先核完整文档及全库预算，再由原mutate事务负责原子落盘或内存/文件回滚。 */
  private writeSqlitePresets(document: SqliteTablePresetStoredSnapshot): void {
    const entries = document.entries.map(({ layout: _layout, ...entry }) => entry);
    const stored = sqliteTablePresetDocumentSchema.parse({ version: 1, target: document.target, revision: document.revision, entries });
    const layoutById = new Map(document.entries.map(entry => [entry.id, entry.layout]));
    const layouts = sqliteTablePresetLayoutsSchema.parse(stored.entries.flatMap(entry => {
      const layout = layoutById.get(entry.id);
      return layout ? [{ id: entry.id, digest: this.presetEntryDigest(entry), layout }] : [];
    }));
    const layoutData = layouts.length ? JSON.stringify(layouts) : undefined;
    this.validateSqlitePresetRows(stored, layoutData);
    const keys = [stored.target.connectionId, stored.target.database, stored.target.table];
    this.db.run('INSERT INTO table_presets_sqlite VALUES (?,?,?,?) ON CONFLICT(connection_id,database_name,table_name) DO UPDATE SET data=excluded.data', [...keys, JSON.stringify(stored)]);
    if (layoutData) this.db.run('INSERT INTO table_preset_layouts_sqlite VALUES (?,?,?,?) ON CONFLICT(connection_id,database_name,table_name) DO UPDATE SET data=excluded.data', [...keys, layoutData]);
    else this.db.run('DELETE FROM table_preset_layouts_sqlite WHERE connection_id=? AND database_name=? AND table_name=?', keys);
  }
  /** 同名不自动覆盖；replaceId只可覆盖明确选中的同名项，连接重新绑定也须此明确动作。 */
  saveSqliteTablePreset(raw: unknown, assertCurrent?: () => void): SqliteTablePresetStoredSnapshot {
    const input = sqliteTablePresetSaveSchema.parse(raw); let result!: SqliteTablePresetStoredSnapshot;
    this.mutate(() => {
      const current = this.checkedSqlitePresets(input), same = current.entries.find(entry => entry.name === input.name), replaced = current.entries.find(entry => entry.id === input.replaceId);
      if (input.replaceId ? !replaced || replaced.name !== input.name : !!same) throw Error('同名SQLite方案已存在或已变化，请明确选择覆盖');
      const entry = { id: input.replaceId ?? randomUUID(), name: input.name, connectionDigest: current.source.connectionDigest, query: input.query, ...(input.layout ? { layout: input.layout } : {}) };
      result = { ...current, revision: current.revision + 1, entries: input.replaceId ? current.entries.map(value => value.id === input.replaceId ? entry : value) : [...current.entries, entry] };
      this.writeSqlitePresets(result);
    }, assertCurrent); return result;
  }
  /** 删除仅移除明确本机条目，空文档保留修订；不删除表或修改目标数据库。 */
  deleteSqliteTablePreset(raw: unknown, assertCurrent?: () => void): SqliteTablePresetStoredSnapshot {
    const input = sqliteTablePresetSelectSchema.parse(raw); let result!: SqliteTablePresetStoredSnapshot;
    this.mutate(() => { const current = this.checkedSqlitePresets(input); if (!current.entries.some(entry => entry.id === input.id)) throw Error('SQLite方案已删除，请刷新'); result = { ...current, revision: current.revision + 1, entries: current.entries.filter(entry => entry.id !== input.id) }; this.writeSqlitePresets(result); }, assertCurrent);
    return result;
  }
  /** 载入返回完整typed条件，旧连接摘要不匹配时整份拒绝；不执行SQL。 */
  selectedSqliteTablePreset(raw: unknown) {
    const input = sqliteTablePresetSelectSchema.parse(raw), current = this.checkedSqlitePresets(input), entry = current.entries.find(value => value.id === input.id);
    if (!entry || entry.connectionDigest !== current.source.connectionDigest) throw Error('SQLite方案来源连接已失效，请明确重新保存或覆盖');
    return structuredClone({ ...entry.query, ...(entry.layout ? { layout: entry.layout } : {}) });
  }
  /** 可选布局先核原始字节与目标总量，再解析完整文档；损坏内容不得被迁移覆盖。 */
  private validateLayoutRows(postgres: boolean, replacement?: PostgresLayoutDocument): void {
    const table = postgres ? 'table_layouts_postgres' : 'table_layouts_sqlite';
    const targetSchema = postgres ? postgresLayoutSchemas.target : sqliteLayoutTargetSchema;
    const documentSchema = postgres ? postgresLayoutSchemas.document : sqliteLayoutDocumentSchema;
    const statement = this.db.prepare(`SELECT connection_id,database_name,table_name,data FROM ${table}`);
    let count = replacement ? 1 : 0, bytes = replacement ? Buffer.byteLength(JSON.stringify(replacement) + replacement.target.connectionId + replacement.target.database + replacement.target.table) : 0;
    try { while (statement.step()) {
      const row = statement.get(); if (row.some(value => typeof value !== 'string')) throw Error('列布局存储无效');
      const target = targetSchema.parse({ connectionId: row[0], database: row[1], table: row[2] });
      if (replacement && JSON.stringify(replacement.target) === JSON.stringify(target)) continue;
      count++; bytes += row.reduce<number>((sum, value) => sum + Buffer.byteLength(String(value)), 0);
      if (count > tablePreferencesLimits.tables || bytes > tablePreferencesLimits.totalBytes) throw Error('列布局超过500个目标或8MiB上限');
      const document = documentSchema.parse(JSON.parse(String(row[3]))); if (JSON.stringify(document.target) !== JSON.stringify(target)) throw Error('列布局存储目标不匹配');
    } } finally { statement.free(); }
    if (count > tablePreferencesLimits.tables || bytes > tablePreferencesLimits.totalBytes) throw Error('列布局超过本机上限');
  }

  /** 存储使用规范名去除 public 别名差异，回包保留原 IPC 目标以核对来源。 */
  private tableLayout(raw: unknown, postgres: boolean): PostgresLayoutStoredSnapshot {
    const target = (postgres ? postgresLayoutSchemas.target : sqliteLayoutTargetSchema).parse(raw);
    const key = postgres ? this.tablePresetTarget(target, true) : target;
    const source = postgres ? this.tablePresetSource(key, true) : this.sqlitePresetSource(sqliteLayoutTargetSchema.parse(key));
    const table = postgres ? 'table_layouts_postgres' : 'table_layouts_sqlite';
    const value = this.records<unknown>(`SELECT data FROM ${table} WHERE connection_id=? AND database_name=? AND table_name=?`, [key.connectionId, key.database, key.table])[0];
    const schema = postgres ? postgresLayoutSchemas.document : sqliteLayoutDocumentSchema;
    const document = schema.parse(value ?? { version: 1, target: key, revision: 0, preferences: null });
    if (JSON.stringify(document.target) !== JSON.stringify(key)) throw Error('列布局目标不匹配');
    return { ...document, target, source };
  }
  sqliteTableLayout(raw: unknown): SqliteLayoutStoredSnapshot {
    const value = this.tableLayout(raw, false);
    return { ...value, target: sqliteLayoutTargetSchema.parse(value.target) };
  }
  postgresTableLayout(raw: unknown): PostgresLayoutStoredSnapshot { return this.tableLayout(raw, true); }

  /** 保存及重置均带 CAS 墓碑，在原事务内核对完整来源及预算。 */
  private saveTableLayout(raw: unknown, postgres: boolean, reset: boolean, assertCurrent?: () => void): PostgresLayoutStoredSnapshot {
    const save = postgres ? postgresLayoutSchemas.save : sqliteLayoutSaveSchema;
    const resetSchema = postgres ? postgresLayoutSchemas.reset : sqliteLayoutResetSchema;
    const input = reset ? resetSchema.parse(raw) : save.parse(raw);
    const table = postgres ? 'table_layouts_postgres' : 'table_layouts_sqlite';
    const schema = postgres ? postgresLayoutSchemas.document : sqliteLayoutDocumentSchema;
    let result!: PostgresLayoutStoredSnapshot;
    this.mutate(() => {
      const current = this.tableLayout({ connectionId: input.connectionId, database: input.database, table: input.table }, postgres);
      if (current.revision !== input.expectedRevision || JSON.stringify(current.source) !== JSON.stringify(input.source)) throw Error('列布局或连接配置已变化，请重新读取');
      const preferences = 'preferences' in input ? input.preferences : null;
      const target = postgres ? this.tablePresetTarget(current.target, true) : current.target;
      const document = schema.parse({ version: 1, target, revision: current.revision + 1, preferences, ...(preferences ? { connectionDigest: current.source.connectionDigest } : {}) });
      this.validateLayoutRows(postgres, document);
      this.db.run(`INSERT INTO ${table} VALUES(?,?,?,?) ON CONFLICT(connection_id,database_name,table_name) DO UPDATE SET data=excluded.data`,
        [target.connectionId, target.database, target.table, JSON.stringify(document)]);
      result = { ...document, target: current.target, source: current.source };
    }, assertCurrent);
    return result;
  }
  saveSqliteTableLayout(raw: unknown, reset = false, assertCurrent?: () => void): SqliteLayoutStoredSnapshot {
    const value = this.saveTableLayout(raw, false, reset, assertCurrent);
    return { ...value, target: sqliteLayoutTargetSchema.parse(value.target) };
  }
  savePostgresTableLayout(raw: unknown, reset = false, assertCurrent?: () => void): PostgresLayoutStoredSnapshot {
    return this.saveTableLayout(raw, true, reset, assertCurrent);
  }
  /** 来源只取主进程已保存的连接概要，不解密凭据；摘要不会持久化认证文件路径原文。 */
  private tablePresetSource(target: TablePresetTarget, postgres: boolean): TablePresetSource {
    const profile=this.records<ConnectionProfile>('SELECT data FROM connections WHERE id=?',[target.connectionId])[0];
    if(!profile)throw Error('方案连接已删除，请重新打开表页');
    if (postgres && profile.dialect !== 'postgresql') throw Error('方案需要已保存的 PostgreSQL 连接');
    return {connectionRevision:this.connectionRevisionValue,connectionDigest:queryConnectionDigest(profile)};
  }
  /** PostgreSQL 未限定名与其 public 限定名共享本机方案，分隔符按标识符原样保留。 */
  private tablePresetTarget(raw: unknown, postgres: boolean): TablePresetTarget {
    if (!postgres) return tablePresetListSchema.parse(raw);
    const target = postgresTablePresetListSchema.parse(raw), { schema, name } = postgresRelationName(target.table);
    return { ...target, table: postgresIdentifier(schema) + '.' + postgresIdentifier(name) };
  }
  /** 绑定原条目的精确内容，旧版本编辑同名方案后不再套用不相配的布局。 */
  private presetEntryDigest(entry: unknown): string { return createHash('sha256').update(JSON.stringify(entry)).digest('hex'); }
  /** 精确主键读取；空表保留修订墓碑，删除后再创建不能让旧CAS复活。 */
  tablePresets(raw: unknown, postgres = false): TablePresetSnapshot {
    const target = this.tablePresetTarget(raw, postgres), source = this.tablePresetSource(target, postgres);
    const table = postgres ? 'table_presets_postgres' : 'table_presets';
    const value = this.records<unknown>(`SELECT data FROM ${table} WHERE connection_id=? AND database_name=? AND table_name=?`, [target.connectionId,target.database,target.table])[0];
    const schema = postgres ? postgresTablePresetDocumentSchema : tablePresetDocumentSchema;
    const document = schema.parse(value ?? { version: 1, revision: 0, entries: [] });
    if (!document.entries.length) return { ...document, source };
    const layoutTable = postgres ? 'table_preset_layouts_postgres' : 'table_preset_layouts';
    const storedLayouts = this.records<unknown>(`SELECT data FROM ${layoutTable} WHERE connection_id=? AND database_name=? AND table_name=?`,
      [target.connectionId, target.database, target.table])[0];
    const layoutSchema = postgres ? postgresPresetLayoutsSchema : mysqlPresetLayoutsSchema;
    const layouts = new Map(layoutSchema.parse(storedLayouts ?? []).map(item => [item.id, item]));
    return { ...document, source, entries: document.entries.map(entry => {
      const item = layouts.get(entry.id);
      return item && item.digest === this.presetEntryDigest(entry) ? { ...entry, configuration: { ...entry.configuration, layout: item.layout } } : entry;
    }) };
  }
  /** 连接修订和来源必须与Main当前事实相同；调用方提供的摘要本身不代表可信。 */
  private checkedTablePresets(input: TablePresetSelect | TablePresetSave, postgres: boolean): TablePresetSnapshot {
    const current=this.tablePresets({connectionId:input.connectionId,database:input.database,table:input.table}, postgres);
    if(current.revision!==input.expectedRevision||current.source.connectionRevision!==input.source.connectionRevision||current.source.connectionDigest!==input.source.connectionDigest)throw Error('方案或连接配置已变化，请刷新后重试');
    return current;
  }
  /** CAS、全库数量/字节预算与原子落盘在同一同步事务执行，失败恢复内存及原文件。 */
  private writeTablePresets({ connectionId, database, table: name }: TablePresetTarget, document: TablePresetSnapshot, postgres: boolean): void {
    const target = this.tablePresetTarget({ connectionId, database, table: name }, postgres);
    const table = postgres ? 'table_presets_postgres' : 'table_presets', schema = postgres ? postgresTablePresetDocumentSchema : tablePresetDocumentSchema;
    const layoutTable = postgres ? 'table_preset_layouts_postgres' : 'table_preset_layouts';
    const layoutSchema = postgres ? postgresPresetLayoutsSchema : mysqlPresetLayoutsSchema;
    const entries = document.entries.map(entry => {
      const { layout: _layout, ...configuration } = entry.configuration;
      return { ...entry, configuration };
    });
    const stored=schema.parse({version:1,revision:document.revision,entries});
    const layoutById = new Map(document.entries.map(entry => [entry.id, entry.configuration.layout]));
    const layouts = layoutSchema.parse(stored.entries.flatMap(entry => {
      const layout = layoutById.get(entry.id);
      return layout ? [{ id: entry.id, digest: this.presetEntryDigest(entry), layout }] : [];
    }));
    const layoutData = JSON.stringify(layouts), keys = [target.connectionId, target.database, target.table];
    const statement=this.db.prepare(`SELECT connection_id,database_name,table_name,data FROM ${table} WHERE NOT(connection_id=? AND database_name=? AND table_name=?)`);
    let targets=0,count=stored.entries.length,bytes=Buffer.byteLength(JSON.stringify(stored)+target.connectionId+target.database+target.table,'utf8');
    try {
      statement.bind([target.connectionId,target.database,target.table]);
      while(statement.step()){
        const row=statement.get();targets++;const other=schema.parse(JSON.parse(String(row[3])));
        count+=other.entries.length;bytes+=row.reduce<number>((sum,value)=>sum+Buffer.byteLength(String(value),'utf8'),0);
      }
    } finally {statement.free();}
    const summary = this.db.prepare(`SELECT COALESCE(SUM(length(CAST(connection_id AS BLOB))+length(CAST(database_name AS BLOB))+length(CAST(table_name AS BLOB))+length(CAST(data AS BLOB))),0) FROM ${layoutTable} WHERE NOT(connection_id=? AND database_name=? AND table_name=?)`);
    try { summary.bind(keys); summary.step(); bytes += Number(summary.get()[0]); } finally { summary.free(); }
    if (layouts.length) bytes += Buffer.byteLength(keys.join('') + layoutData);
    validateTablePresetBudget(targets+1,count,bytes);
    this.db.run(`INSERT INTO ${table} VALUES (?,?,?,?) ON CONFLICT(connection_id,database_name,table_name) DO UPDATE SET data=excluded.data`,[target.connectionId,target.database,target.table,JSON.stringify(stored)]);
    if (layouts.length) this.db.run(`INSERT INTO ${layoutTable} VALUES (?,?,?,?) ON CONFLICT(connection_id,database_name,table_name) DO UPDATE SET data=excluded.data`, [...keys, layoutData]);
    else this.db.run(`DELETE FROM ${layoutTable} WHERE connection_id=? AND database_name=? AND table_name=?`, keys);
  }
  /** 新建不隐式覆盖同名项；覆盖必须携带明确replaceId及所见表级修订。 */
  saveTablePreset(raw: unknown, postgres = false): TablePresetSnapshot {
    const input=(postgres ? postgresTablePresetSaveSchema : tablePresetSaveSchema).parse(raw);let result!:TablePresetSnapshot;
    this.mutate(()=>{
      const current=this.checkedTablePresets(input, postgres),same=current.entries.find(item=>item.name===input.name),replaced=current.entries.find(item=>item.id===input.replaceId);
      if(input.replaceId ? !replaced||replaced.name!==input.name : !!same)throw Error('同名方案已存在或已变化，请明确选择覆盖后重试');
      const entry={id:input.replaceId??randomUUID(),name:input.name,connectionDigest:current.source.connectionDigest,configuration:input.configuration};
      result={...current,revision:current.revision+1,entries:input.replaceId?current.entries.map(item=>item.id===input.replaceId?entry:item):[...current.entries,entry]};
      this.writeTablePresets(input,result,postgres);
    });
    return result;
  }
  /** 只删除显式选择且修订未变的一项，保留表级修订，不涉及数据库对象。 */
  deleteTablePreset(raw: unknown, postgres = false): TablePresetSnapshot {
    const input=(postgres ? postgresTablePresetSelectSchema : tablePresetSelectSchema).parse(raw);let result!:TablePresetSnapshot;
    this.mutate(()=>{
      const current=this.checkedTablePresets(input, postgres);
      if(!current.entries.some(item=>item.id===input.id))throw Error('方案已删除，请刷新后重试');
      result={...current,revision:current.revision+1,entries:current.entries.filter(item=>item.id!==input.id)};this.writeTablePresets(input,result,postgres);
    });return result;
  }
  /** 应用只返回完整已存方案，旧目标连接摘要不匹配时整份拒绝；不写SQL或保存自动状态。 */
  selectedTablePreset(raw: unknown, postgres = false) {
    const input=(postgres ? postgresTablePresetSelectSchema : tablePresetSelectSchema).parse(raw),current=this.checkedTablePresets(input, postgres),entry=current.entries.find(item=>item.id===input.id);
    if(!entry||entry.connectionDigest!==current.source.connectionDigest)throw Error('方案来源连接已失效，请重新显式保存或覆盖');
    return entry.configuration;
  }

  /** 读取唯一原始文档，先核原字节再解析；坏行、未知版本及超限整体拒绝。 */
  private readImportPresetDocument(): ImportPresetDocument {
    const statement = this.db.prepare('SELECT id,data FROM import_presets');
    try {
      if (!statement.step()) return { version: 1, revision: 0, entries: [] };
      const [id, data] = statement.get();
      if (id !== 1 || typeof data !== 'string' || Buffer.byteLength(data, 'utf8') > importPresetLimits.documentBytes || statement.step()) throw Error(importPresetText.documentBudget);
      return importPresetDocumentSchema.parse(JSON.parse(data));
    } finally { statement.free(); }
  }

  /** generation仅属于本次open，不持久化、不解密凭据；每次返回完整独立配置副本。 */
  importPresets(): ImportPresetSnapshot {
    const document = this.readImportPresetDocument();
    return { generation: this.importPresetGeneration, revision: document.revision, entries: document.entries };
  }

  /** 同步事务内同时核代次和修订，删空后仍保留修订墓碑，拒绝旧会话与ABA复用。 */
  private checkedImportPresets(input: ImportPresetSaveInput | ImportPresetDeleteInput): ImportPresetDocument {
    const document = this.readImportPresetDocument();
    if (input.generation !== this.importPresetGeneration || input.revision !== document.revision || document.revision >= Number.MAX_SAFE_INTEGER) throw Error(importPresetText.stale);
    return document;
  }

  /** 只写严格白名单文档；mutate负责事务、归属终门及原子替换失败的内存/磁盘恢复。 */
  private writeImportPresets(document: ImportPresetDocument): ImportPresetSnapshot {
    const checked = importPresetDocumentSchema.parse(document), data = JSON.stringify(checked);
    this.db.run('INSERT INTO import_presets VALUES (1,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data', [data]);
    return { generation: this.importPresetGeneration, revision: checked.revision, entries: checked.entries };
  }

  /** 新建或精确覆盖完整配置；名称原文查重，覆盖保留创建时间及集合顺序。 */
  saveImportPreset(raw: unknown, assertCurrent?: () => void): ImportPresetSnapshot {
    const input = importPresetSaveSchema.parse(raw); let result!: ImportPresetSnapshot;
    this.mutate(() => {
      assertCurrent?.(); const current = this.checkedImportPresets(input), previous = input.id ? current.entries.find(entry => entry.id === input.id) : undefined;
      if (input.id && !previous) throw Error(importPresetText.missing);
      if (current.entries.some(entry => entry.name === input.name && entry.id !== input.id)) throw Error(importPresetText.duplicate);
      const now = new Date(Math.max(Date.now(), previous ? Date.parse(previous.updatedAt) : 0)).toISOString();
      const entry = { id: previous?.id ?? randomUUID(), name: input.name, configuration: input.configuration, createdAt: previous?.createdAt ?? now, updatedAt: now };
      result = this.writeImportPresets({ version: 1, revision: current.revision + 1, entries: previous ? current.entries.map(item => item.id === previous.id ? entry : item) : [...current.entries, entry] });
    }, assertCurrent);
    return result;
  }

  /** 删除精确编号，最后一项也写入递增修订；不会清理任何查询、连接或其他配置。 */
  deleteImportPreset(raw: unknown, assertCurrent?: () => void): ImportPresetSnapshot {
    const input = importPresetDeleteSchema.parse(raw); let result!: ImportPresetSnapshot;
    this.mutate(() => {
      assertCurrent?.(); const current = this.checkedImportPresets(input);
      if (!current.entries.some(entry => entry.id === input.id)) throw Error(importPresetText.missing);
      result = this.writeImportPresets({ version: 1, revision: current.revision + 1, entries: current.entries.filter(entry => entry.id !== input.id) });
    }, assertCurrent);
    return result;
  }

  /** 模式只在固定的两张本地表中选择，外部参数仍全部绑定。 */
  private manualJoinScope(input: ManualJoinDesignScope): QueryDesignLocation {
    const profile = this.records<ConnectionProfile>('SELECT data FROM connections WHERE id=?', [input.connectionId])[0];
    if (profile?.dialect !== 'mysql' && profile?.dialect !== 'mariadb') throw Error('查询设计仅适用于已保存的 MySQL 或 MariaDB 连接。');
    return { table: input.single ? 'single_table_query_designs' : 'manual_join_designs', args: [input.connectionId, input.database, input.table] };
  }

  private singleQueryDesignLocation(input: SingleQueryDesignScope): QueryDesignLocation {
    const [profile] = this.records<ConnectionProfile>('SELECT data FROM connections WHERE id=?', [input.connectionId]);
    if (profile?.dialect !== input.dialect) throw Error('查询设计与当前连接类型不符。');
    // 原单表键按原字节生成，只有 JOIN 使用独立作用域。
    const kind = input.dialect === 'sqlite' ? input.join ? input.kind + '-join' : input.kind : input.join ? 'join' : null;
    return { table: 'single_relation_query_designs', args: [input.connectionId, input.database, JSON.stringify([input.dialect, input.table, kind])] };
  }

  /** 列表只返回当前表的名称和编号。正文留在本地，直到用户明确选择恢复。 */
  listManualJoinDesigns(input: ManualJoinDesignScope): ManualJoinDesignSummary[] {
    return this.listQueryDesigns(this.manualJoinScope(input));
  }
  listSingleQueryDesigns(input: SingleQueryDesignScope): ManualJoinDesignSummary[] {
    return this.listQueryDesigns(this.singleQueryDesignLocation(input));
  }
  private listQueryDesigns({ table, args }: QueryDesignLocation): ManualJoinDesignSummary[] {
    const statement = this.db.prepare(`SELECT id,name FROM ${table} WHERE connection_id=? AND database_name=? AND table_name=? ORDER BY name COLLATE BINARY LIMIT ?`);
    try {
      statement.bind([...args, manualJoinDesignLimits.perTable]);
      const results: ManualJoinDesignSummary[] = [];
      while (statement.step()) {
        const [id, name] = statement.get();
        results.push({ id: String(id), name: String(name) });
      }
      return results;
    } finally { statement.free(); }
  }

  readManualJoinDesign(input: ManualJoinDesignSelect): QueryBuilderDesign {
    return (input.single ? singleTableQueryDesignSchema : manualJoinDesignSchema).parse(this.readQueryDesign(this.manualJoinScope(input), input.id));
  }
  readSingleQueryDesign(input: SingleQueryDesignSelect): SingleQueryDraft {
    const design = singleQueryDraftSchema.parse(this.readQueryDesign(this.singleQueryDesignLocation(input), input.id));
    if (design.dialect !== input.dialect || Boolean(input.join) !== Boolean(design.joins))
      throw Error('查询设计与当前连接类型或关联模式不符。');
    return design;
  }
  private readQueryDesign({ table, args }: QueryDesignLocation, id: string): unknown {
    const source = this.queryResultPresetSource(args[0]);
    const [raw] = this.records<unknown>(`SELECT data FROM ${table}
      WHERE connection_id=? AND database_name=? AND table_name=? AND id=? AND source_digest=? AND length(CAST(data AS BLOB))<=?`,
      [...args, id, source.connectionDigest, manualJoinDesignLimits.bytes]);
    if (raw === undefined) throw Error('查询设计已变化，或连接目标已更改。请刷新设计列表。');
    return raw;
  }

  /** 覆盖消耗旧编号并生成新编号，旧窗口无法再次覆盖或删除已替换的设计。 */
  saveManualJoinDesign(raw: ManualJoinDesignSave): ManualJoinDesignSummary {
    const input = manualJoinDesignSaveSchema.parse(raw);
    return this.saveQueryDesign(this.manualJoinScope(input), input);
  }
  saveSingleQueryDesign(raw: SingleQueryDesignSave): ManualJoinDesignSummary {
    const input = singleQueryDesignSaveSchema.parse(raw);
    return this.saveQueryDesign(this.singleQueryDesignLocation(input), input);
  }
  private saveQueryDesign(location: QueryDesignLocation, input: { name: string; design: unknown; replaceId?: string }): ManualJoinDesignSummary {
    const entry = { id: randomUUID(), name: input.name };
    this.mutate(() => {
      const { table, args } = location, current = this.listQueryDesigns(location);
      if (input.replaceId && !current.some(item => item.id === input.replaceId)) throw Error('查询设计已变化，请刷新列表。');
      if (current.some(item => item.name === input.name && item.id !== input.replaceId)) throw Error('同名查询设计已存在，请改名或明确覆盖。');
      if (!input.replaceId && current.length >= manualJoinDesignLimits.perTable) throw Error('当前表的查询设计数量已达上限。');
      if (input.replaceId) this.db.run(`DELETE FROM ${table} WHERE connection_id=? AND database_name=? AND table_name=? AND id=?`, [...args, input.replaceId]);
      const [[count, bytes]] = this.db.exec(`SELECT COUNT(*), COALESCE(SUM(length(CAST(data AS BLOB))),0) FROM ${table}`)[0].values;
      const data = JSON.stringify(input.design);
      if (Number(count) >= manualJoinDesignLimits.designs || Number(bytes) + Buffer.byteLength(data, 'utf8') > manualJoinDesignLimits.totalBytes)
        throw Error('本地查询设计已达存储上限，请先移除不再使用的设计。');
      const digest = this.queryResultPresetSource(args[0]).connectionDigest;
      this.db.run(`INSERT INTO ${table} VALUES (?,?,?,?,?,?,?)`, [entry.id, ...args, entry.name, digest, data]);
    });
    return entry;
  }

  deleteManualJoinDesign(input: ManualJoinDesignSelect): void {
    this.deleteQueryDesign(this.manualJoinScope(input), input.id);
  }
  deleteSingleQueryDesign(input: SingleQueryDesignSelect): void {
    this.deleteQueryDesign(this.singleQueryDesignLocation(input), input.id);
  }
  private deleteQueryDesign({ table, args }: QueryDesignLocation, id: string): void {
    this.mutate(() => {
      this.db.run(`DELETE FROM ${table} WHERE connection_id=? AND database_name=? AND table_name=? AND id=?`, [...args, id]);
      if (!this.db.getRowsModified()) throw Error('查询设计已变化，请刷新列表。');
    });
  }

  /** 来源从真实已保存连接计算；不读取凭据，也不信任界面传入的摘要。 */
  private queryResultPresetSource(connectionId: string): QueryResultPresetSource {
    const profile = this.records<ConnectionProfile>('SELECT data FROM connections WHERE id=?', [connectionId])[0];
    if (!profile) throw Error('方案连接已删除，请重新选择连接');
    return { connectionRevision: this.connectionRevisionValue, connectionDigest: queryConnectionDigest(profile) };
  }

  /** 完整读取单连接文档；即使最后一项删除也保留修订，防止旧CAS再次生效。 */
  queryResultPresets(raw: unknown): QueryResultPresetStoredSnapshot {
    const target = queryResultPresetListSchema.parse(raw), source = this.queryResultPresetSource(target.connectionId);
    const document = this.records<unknown>('SELECT data FROM query_result_presets WHERE connection_id=?', [target.connectionId])[0];
    return { ...queryResultPresetDocumentSchema.parse(document ?? { version: 1, revision: 0, entries: [] }), source };
  }

  /** 全库预算包括空文档墓碑、连接键及原始JSON的UTF-8字节，不截断内容。 */
  private validateQueryResultPresetCollection(replacement?: { connectionId: string; data: string }): void {
    const statement = this.db.prepare('SELECT connection_id,data FROM query_result_presets');
    let connections = replacement ? 1 : 0, entries = 0, bytes = replacement ? Buffer.byteLength(replacement.connectionId + replacement.data, 'utf8') : 0;
    if (replacement) entries = queryResultPresetDocumentSchema.parse(JSON.parse(replacement.data)).entries.length;
    try {
      while (statement.step()) {
        const row = statement.get(), connectionId = String(row[0]), data = String(row[1]);
        queryResultPresetListSchema.parse({ connectionId });
        const document = queryResultPresetDocumentSchema.parse(JSON.parse(data));
        if (replacement?.connectionId === connectionId) continue;
        connections++; entries += document.entries.length; bytes += Buffer.byteLength(connectionId + data, 'utf8');
      }
    } finally { statement.free(); }
    validateQueryResultPresetBudget(connections, entries, bytes);
  }

  /** 在同步事务内核对全局连接修订、连接内容摘要和文档修订，覆盖来源变化及ABA。 */
  private checkedQueryResultPresets(input: QueryResultPresetSelect | QueryResultPresetSave | QueryResultPresetRename): QueryResultPresetStoredSnapshot {
    const current = this.queryResultPresets({ connectionId: input.connectionId });
    if (current.revision !== input.expectedRevision || current.source.connectionRevision !== input.source.connectionRevision || current.source.connectionDigest !== input.source.connectionDigest) throw Error('方案或连接配置已变化，请刷新后重试');
    return current;
  }

  /** 校验文档和全库预算后写入；调用方必须在mutate内执行，失败恢复原内存及文件。 */
  private writeQueryResultPresets(connectionId: string, snapshot: QueryResultPresetStoredSnapshot): void {
    const document = queryResultPresetDocumentSchema.parse({ version: 1, revision: snapshot.revision, entries: snapshot.entries }), data = JSON.stringify(document);
    this.validateQueryResultPresetCollection({ connectionId, data });
    this.db.run('INSERT INTO query_result_presets VALUES (?,?) ON CONFLICT(connection_id) DO UPDATE SET data=excluded.data', [connectionId, data]);
  }

  /** 新建与覆盖均显式提交完整值；覆盖可改名，但不能占用其他编号的名称。 */
  saveQueryResultPreset(raw: unknown): QueryResultPresetStoredSnapshot {
    const input = queryResultPresetSaveSchema.parse(raw); let result!: QueryResultPresetStoredSnapshot;
    this.mutate(() => {
      const current = this.checkedQueryResultPresets(input);
      if (input.replaceId && !current.entries.some(entry => entry.id === input.replaceId)) throw Error('方案已删除，请刷新后重试');
      if (current.entries.some(entry => entry.name === input.name && entry.id !== input.replaceId)) throw Error('同名方案已存在，请选择其它名称或明确覆盖');
      const entry = { id: input.replaceId ?? randomUUID(), name: input.name, connectionDigest: current.source.connectionDigest, value: input.value };
      result = { ...current, revision: current.revision + 1, entries: input.replaceId ? current.entries.map(item => item.id === input.replaceId ? entry : item) : [...current.entries, entry] };
      this.writeQueryResultPresets(input.connectionId, result);
    });
    return result;
  }

  /** 重命名仅修改名称，保留完整值及旧来源摘要，不能借此重新签发失效方案。 */
  renameQueryResultPreset(raw: unknown): QueryResultPresetStoredSnapshot {
    const input = queryResultPresetRenameSchema.parse(raw); let result!: QueryResultPresetStoredSnapshot;
    this.mutate(() => {
      const current = this.checkedQueryResultPresets(input);
      if (!current.entries.some(entry => entry.id === input.id)) throw Error('方案已删除，请刷新后重试');
      if (current.entries.some(entry => entry.id !== input.id && entry.name === input.name)) throw Error('同名方案已存在，请选择其它名称');
      result = { ...current, revision: current.revision + 1, entries: current.entries.map(entry => entry.id === input.id ? { ...entry, name: input.name } : entry) };
      this.writeQueryResultPresets(input.connectionId, result);
    });
    return result;
  }

  /** 删除精确编号并推进文档修订；空文档仍写盘保留墓碑。 */
  deleteQueryResultPreset(raw: unknown): QueryResultPresetStoredSnapshot {
    const input = queryResultPresetSelectSchema.parse(raw); let result!: QueryResultPresetStoredSnapshot;
    this.mutate(() => {
      const current = this.checkedQueryResultPresets(input);
      if (!current.entries.some(entry => entry.id === input.id)) throw Error('方案已删除，请刷新后重试');
      result = { ...current, revision: current.revision + 1, entries: current.entries.filter(entry => entry.id !== input.id) };
      this.writeQueryResultPresets(input.connectionId, result);
    });
    return result;
  }

  /** 只返回已保存的完整整理值；连接变化后的旧项整份拒绝，必须明确覆盖才能恢复。 */
  selectedQueryResultPreset(raw: unknown): QueryResultPresetValue {
    const input = queryResultPresetSelectSchema.parse(raw), current = this.checkedQueryResultPresets(input), entry = current.entries.find(item => item.id === input.id);
    if (!entry || entry.connectionDigest !== current.source.connectionDigest) throw Error('方案来源连接已失效，请重新显式保存或覆盖');
    return entry.value;
  }

  /** 白名单批次在同一事务内新增/受控替换；替换绝不走缺省保留秘密的普通保存路径。 */
  importConnections(input: ExportedConnectionProfile[], allowIncomplete: boolean, options?: ConnectionImportStorageOptions): ConnectionProfile[] {
    const document = connectionTransferDocumentSchema.parse({ format: 'DBArk-connections', version: 1, connections: input });
    if (Buffer.byteLength(JSON.stringify(document), 'utf8') > connectionTransferLimits.fileBytes) throw new Error('连接配置超过 2 MiB 上限');
    const replacements = new Map(options?.replacements.map(item => [item.sourceId, item]) ?? []);
    const targetIds = new Set(options?.replacements.map(item => item.targetId));
    if (options && (!Number.isSafeInteger(options.expectedRevision) || options.expectedRevision !== this.connectionRevisionValue || replacements.size !== options.replacements.length || targetIds.size !== options.replacements.length || options.replacements.some(item => !document.connections.some(profile => profile.id === item.sourceId)))) throw new Error(connectionReplacementText.expected);
    // 会话槽使用NUL分隔；遇到旧库中有歧义的身份时拒绝替换，不能把另一连接的会话秘密当作本目标清除。
    if (replacements.size && ([...targetIds].some(id => !id || id.includes('\0')) || this.records<ConnectionProfile>('SELECT data FROM connections').some(profile => [...targetIds].some(id => profile.id !== id && profile.id.startsWith(`${id}\0`))))) throw new Error(connectionReplacementText.expected);
    const profiles = document.connections.map(profile => { const replacement = replacements.get(profile.id); return replacement ? importReplacementProfile(profile, replacement.previous) : importConnectionProfile(profile, randomUUID()); });
    if (!allowIncomplete && profiles.some(profile => profile.pendingFiles?.length)) throw new Error('连接含待重新选择的认证文件，请明确确认暂存后再导入');
    this.mutate(() => {
      // CAS在任何写入之前再次检查；JS同步事务中没有await，不允许检查与提交之间插入配置修改。
      if (options && options.expectedRevision !== this.connectionRevisionValue) throw new Error(connectionReplacementText.expected);
      for (const replacement of replacements.values()) {
        const previous = this.records<ConnectionProfile>('SELECT data FROM connections WHERE id=?', [replacement.targetId])[0];
        if (!previous || replacement.previous.id !== replacement.targetId || JSON.stringify(exportConnectionProfile(previous)) !== JSON.stringify(replacement.previous)) throw new Error(connectionReplacementText.expected);
      }
      for (const profile of profiles) {
        if (targetIds.has(profile.id)) {
          // 删除整个秘密命名空间，包括未来新增槽；失败时mutate恢复SQLite及全部会话秘密。
          this.db.run('DELETE FROM secrets WHERE connection_id=?', [profile.id]);
          for (const key of this.volatileSecrets.keys()) if (key.startsWith(`${profile.id}\0`)) this.volatileSecrets.delete(key);
          this.db.run('UPDATE connections SET data=? WHERE id=?', [JSON.stringify(profile), profile.id]);
        } else this.db.run('INSERT INTO connections VALUES (?,?)', [profile.id, JSON.stringify(profile)]);
      }
    });
    this.connectionRevisionValue++;
    return profiles;
  }

  /** 明文只在主进程与数据库执行进程间传递，不交给渲染进程。 */
  resolveConnection(id: string, overrides: NetworkConnectionProfile): NetworkConnectionProfile;
  resolveConnection(id: string, overrides: SqliteConnectionProfile): SqliteConnectionProfile;
  resolveConnection(id: string, overrides?: ConnectionProfile): ConnectionProfile;
  resolveConnection(id: string, overrides?: ConnectionProfile): ConnectionProfile {
    const stored = this.connections().find(x => x.id === id);
    const profile = overrides ?? stored;
    if (!profile) throw new Error('连接不存在，请重新选择连接');
    // 在读取任何秘密之前锁定原驱动家族，测试配置也不能借用其他驱动的凭据。
    if (stored && !sameConnectionFamily(stored.dialect, profile.dialect)) throw new Error('不能更改已有连接的数据库类型，请另建连接');
    if (profile.dialect === 'sqlite') return structuredClone(profile);
    assertTlsPassphrase(profile.tls?.passphrase);
    return { ...profile, password: profile.password ?? this.readSecret(id, 'password'), ssh: profile.ssh ? { ...profile.ssh, password: profile.ssh.password ?? this.readSecret(id, 'sshPassword'), passphrase: profile.ssh.passphrase ?? this.readSecret(id, 'sshPassphrase') } : undefined,
      ...(profile.tls ? { tls: { ...profile.tls, passphrase: profile.tls.passphrase ?? this.readSecret(id, 'tlsPassphrase') } } : {}) };
  }

  /** 删除连接时同时移除其密文和会话内秘密。 */
  deleteConnection(id: string): void {
    this.mutate(() => {
      this.db.run('DELETE FROM connections WHERE id=?', [id]); this.db.run('DELETE FROM secrets WHERE connection_id=?', [id]);
      this.db.run('DELETE FROM table_preferences WHERE connection_id=?', [id]);
      this.db.run('DELETE FROM table_presets WHERE connection_id=?', [id]);
      this.db.run('DELETE FROM table_preset_layouts WHERE connection_id=?', [id]);
      this.db.run('DELETE FROM table_presets_postgres WHERE connection_id=?', [id]);
      this.db.run('DELETE FROM table_preset_layouts_postgres WHERE connection_id=?', [id]);
      this.db.run('DELETE FROM table_presets_sqlite WHERE connection_id=?', [id]);
      this.db.run('DELETE FROM table_preset_layouts_sqlite WHERE connection_id=?', [id]);
      this.db.run('DELETE FROM record_templates WHERE connection_id=?', [id]);
      this.db.run('DELETE FROM table_layouts_sqlite WHERE connection_id=?', [id]);
      this.db.run('DELETE FROM table_layouts_postgres WHERE connection_id=?', [id]);
      this.db.run('DELETE FROM query_result_presets WHERE connection_id=?', [id]);
      for (const key of this.volatileSecrets.keys()) if (key.startsWith(`${id}\0`)) this.volatileSecrets.delete(key);
    });
    this.connectionRevisionValue++;
  }
  /** 表偏好只属于已保存连接；校验精确身份，不读取凭据或建立数据库连接。 */
  private preferenceTarget(input: TablePreferenceTarget): TablePreferenceTarget {
    const target = tablePreferenceTargetSchema.parse(input);
    const statement = this.db.prepare('SELECT 1 FROM connections WHERE id=?');
    try { statement.bind([target.connectionId]); if (!statement.step()) throw new Error('连接不存在，无法读取或保存表偏好'); }
    finally { statement.free(); }
    return target;
  }
  /** 已知连接的未保存表返回 null，损坏的布局明确报错，不伪装为空配置。 */
  tablePreferences(input: TablePreferenceTarget): TablePreferences | null {
    const target = this.preferenceTarget(input);
    const value = this.records<TablePreferences>('SELECT data FROM table_preferences WHERE connection_id=? AND database_name=? AND table_name=?', [target.connectionId, target.database, target.table])[0];
    if (value === undefined) return null;
    const preferences = tablePreferencesSchema.parse(value);
    validateTablePreferenceBudget(0, 0, target, preferences);
    return preferences;
  }
  /** 独立主键更新不会被工作区快照覆盖；预算同时计算 UTF-8 数据及三个身份字段。 */
  saveTablePreferences(input: TablePreferenceTarget & { preferences: TablePreferences }): TablePreferences {
    const parsed = tablePreferenceSaveSchema.parse(input);
    const target = this.preferenceTarget({ connectionId: parsed.connectionId, database: parsed.database, table: parsed.table });
    this.mutate(() => {
      const statement = this.db.prepare('SELECT COUNT(*),COALESCE(SUM(length(CAST(connection_id AS BLOB))+length(CAST(database_name AS BLOB))+length(CAST(table_name AS BLOB))+length(CAST(data AS BLOB))),0) FROM table_preferences WHERE NOT(connection_id=? AND database_name=? AND table_name=?)');
      try {
        statement.bind([target.connectionId, target.database, target.table]); statement.step();
        const [count, bytes] = statement.get(); validateTablePreferenceBudget(Number(count), Number(bytes), target, parsed.preferences);
      } finally { statement.free(); }
      this.db.run('INSERT INTO table_preferences VALUES (?,?,?,?) ON CONFLICT(connection_id,database_name,table_name) DO UPDATE SET data=excluded.data', [target.connectionId, target.database, target.table, JSON.stringify(parsed.preferences)]);
    });
    return parsed.preferences;
  }
  /** 仅重置精确目标的布局，已知连接的空记录可重复重置，其他设置和表数据不变。 */
  resetTablePreferences(input: TablePreferenceTarget): void {
    const target = this.preferenceTarget(input);
    this.mutate(() => this.db.run('DELETE FROM table_preferences WHERE connection_id=? AND database_name=? AND table_name=?', [target.connectionId, target.database, target.table]));
  }
  /** 按更新时间返回保存的查询。 */
  queries(): SavedQuery[] { return this.records('SELECT data FROM queries ORDER BY updated_at DESC'); }
  /** 搜索绑定查询及连接库修订；失败写盘不会改变修订。 */
  querySearchRevision():string{return this.queryRevisionValue+':'+this.connectionRevisionValue+':'+readSavedQueryOrganization(this.db).revision;}
  /** 打开记录只影响按打开顺序读取的游标，普通列表和组织修订保持原语义。 */
  queryPageRevision(input: Pick<SavedQueryPageInput, 'sort'>): string {
    const revision = this.querySearchRevision();
    return input.sort === 'opened' ? revision + ':' + this.queryOpenRevision : revision;
  }
  /** 分组CAS同时绑定整个查询库和组织修订；读取只统计元数据，不解密连接。 */
  queryOrganization() { return savedQueryOrganizationSnapshot(this.db, this.queryOrganizationRevision()); }
  /** 每次重启更换世代，防止旧渲染文档或ABA修订重新获得写入资格。 */
  private queryOrganizationRevision(): string { return savedQueryOrganizationRevision(readSavedQueryOrganization(this.db), this.queryRevisionValue, this.queryOrganizationGeneration); }
  /** 同步CAS及所有成员摘要在一次真实SQLite事务核对，写盘失败不推进任何修订。 */
  applyQueryOrganization(raw: SavedQueryOrganizationApply) {
    const input = savedQueryOrganizationApplySchema.parse(raw);
    if (input.expectedRevision !== this.queryOrganizationRevision()) throw Error('保存查询库或分组已变化，请刷新后重试');
    const createdId = input.operation.kind === 'create' ? randomUUID() : undefined;
    this.mutate(() => {
      if (input.expectedRevision !== this.queryOrganizationRevision()) throw Error('保存查询库或分组已变化，请刷新后重试');
      applySavedQueryOrganization(this.db, input.operation, createdId, id => this.querySearchRaw(id));
    });
    return this.queryOrganization();
  }
  /** 二进制主键位置分页，仅取一条正文及下一条存在性，不复制整个查询库。 */
  querySearchNext(after?:string):{id:string;raw:string|null;hasMore:boolean}|null{const statement=this.db.prepare('SELECT id,CASE WHEN length(CAST(data AS BLOB))<=? THEN data ELSE NULL END AS data FROM queries '+(after===undefined?'':'WHERE id COLLATE BINARY>? ')+'ORDER BY id COLLATE BINARY LIMIT 2');try{statement.bind(after===undefined?[savedQuerySearchLimits.recordBytes]:[savedQuerySearchLimits.recordBytes,after]);if(!statement.step())return null;const row=statement.getAsObject();return{id:String(row.id),raw:typeof row.data==='string'?row.data:null,hasMore:statement.step()};}finally{statement.free();}}
  /** 同一排序与编号组成续页位置。排序键来自本地索引，仍只读取至多两条正文。 */
  queryPageNext(after?: SavedQueryPagePosition, input?: Pick<SavedQueryPageInput, 'group' | 'sort' | 'favoritesOnly'>): (SavedQueryPagePosition & { raw: string | null; hasMore: boolean; groupId?: string; favorite?: true }) | null {
    const ids=savedQueryGroupIds(readSavedQueryOrganization(this.db).groups,input?.group??{kind:'all'}),scope=savedQueryMembershipCondition(ids),conditions:string[]=[],params:SqlValue[]=[savedQuerySearchLimits.recordBytes];
    if(scope.condition){conditions.push(scope.condition);params.push(...scope.params);}
    if (input?.favoritesOnly) conditions.push('f.query_id IS NOT NULL');
    const sort = input?.sort;
    const byName = sort === 'name-asc' || sort === 'name-desc';
    const byOpen = sort === 'opened';
    const ascending = sort === 'name-asc' || sort === 'oldest';
    const orderKey = byName ? `(${savedQueryNameKey})` : byOpen ? 'r.ordinal' : 'q.updated_at COLLATE BINARY';
    const direction = ascending ? 'ASC' : 'DESC';
    if (after) {
      const previousKey = byName ? after.nameKey : byOpen ? after.openOrder : after.updatedAt;
      if (previousKey === undefined) throw Error('保存查询排序位置无效，请刷新列表');
      const comparison = ascending ? '>' : '<';
      if (byName) { conditions.push(`${orderKey}${comparison}=?`); params.push(previousKey); }
      conditions.push(`(${orderKey},q.id COLLATE BINARY)${comparison}(?,?)`);
      params.push(previousKey, after.id);
    }
    const columns = byName ? `,${orderKey} AS name_key` : byOpen ? ',r.ordinal AS open_order' : '';
    const statement = this.db.prepare('SELECT q.id,q.updated_at,m.group_id,f.query_id AS favorite_id,CASE WHEN length(CAST(q.data AS BLOB))<=? THEN q.data ELSE NULL END AS data' + columns +
      ' FROM queries q LEFT JOIN saved_query_memberships m ON m.query_id=q.id LEFT JOIN saved_query_favorites f ON f.query_id=q.id ' +
      (byOpen ? 'JOIN saved_query_recent_opens r ON r.query_id=q.id ' : '') +
      (conditions.length ? 'WHERE ' + conditions.join(' AND ') + ' ' : '') +
      `ORDER BY ${orderKey} ${direction},q.id COLLATE BINARY ${direction} LIMIT 2`);
    try {
      statement.bind(params);
      if (!statement.step()) return null;
      const row = statement.getAsObject();
      const nameKey = row.name_key instanceof Uint8Array ? row.name_key : undefined;
      return { id: String(row.id), updatedAt: String(row.updated_at), raw: typeof row.data === 'string' ? row.data : null,
        ...(nameKey ? { nameKey } : {}), ...(typeof row.group_id === 'string' ? { groupId: row.group_id } : {}),
        ...(typeof row.open_order === 'number' ? { openOrder: row.open_order } : {}),
        ...(typeof row.favorite_id === 'string' ? { favorite: true as const } : {}), hasMore: statement.step() };
    } finally { statement.free(); }
  }
  /** 只保存最近使用的编号，批次中第一个打开的标签为活动项，排在其余标签之前。 */
  rememberOpenedSavedQueries(raw: SavedQueryRememberOpenInput): void {
    const { ids } = savedQueryRememberOpenSchema.parse(raw);
    this.mutate(() => {
      let ordinal = Number(this.db.exec('SELECT COALESCE(MAX(ordinal),0) FROM saved_query_recent_opens')[0].values[0][0]);
      if (!Number.isSafeInteger(ordinal + ids.length)) throw Error('保存查询的打开顺序超出范围');
      for (const id of [...ids].reverse()) {
        this.db.run('INSERT INTO saved_query_recent_opens SELECT id,? FROM queries WHERE id=? ON CONFLICT(query_id) DO UPDATE SET ordinal=excluded.ordinal',
          [++ordinal, id]);
      }
      this.db.run('DELETE FROM saved_query_recent_opens WHERE ordinal IN (SELECT ordinal FROM saved_query_recent_opens ORDER BY ordinal DESC LIMIT -1 OFFSET ?)', [savedQueryRecentLimit]);
    });
    this.queryOpenRevision++;
  }
  /** 收藏独立于正文摘要，旧列表或写盘失败不能覆盖现有收藏。 */
  setSavedQueryFavorite(raw: SavedQueryFavoriteInput): void {
    const input = savedQueryFavoriteSchema.parse(raw);
    this.mutate(() => {
      if (input.expectedRevision !== this.queryOrganizationRevision()) throw Error('保存查询库已变化，请刷新后重试');
      const previous = this.querySearchRaw(input.id);
      if (previous === undefined || createHash('sha256').update(previous).digest('hex') !== input.digest)
        throw Error('原保存查询已变化，请刷新后重试');
      if (input.favorite) this.db.run('INSERT INTO saved_query_favorites VALUES (?) ON CONFLICT(query_id) DO NOTHING', [input.id]);
      else this.db.run('DELETE FROM saved_query_favorites WHERE query_id=?', [input.id]);
    });
    this.queryRevisionValue++;
  }
  /** 只在明确打开时读取一条当前原文，过大记录不会进入渲染进程。 */
  querySearchRaw(id:string):string|undefined{const statement=this.db.prepare('SELECT CASE WHEN length(CAST(data AS BLOB))<=? THEN data ELSE NULL END FROM queries WHERE id=?');try{statement.bind([savedQuerySearchLimits.recordBytes,id]);if(!statement.step())return;const raw=statement.get()[0];if(typeof raw!=='string')throw Error('保存查询记录超过128MiB');return raw;}finally{statement.free();}}
  /** 打开查询只核本地连接存在性，不解密密码或尝试数据库网络连接。 */
  queryConnectionExists(id:string):boolean{const statement=this.db.prepare('SELECT 1 FROM connections WHERE id=?');try{statement.bind([id]);return statement.step();}finally{statement.free();}}
  /** 单独读取片段库，不扩大全局工作台快照。 */
  snippets(): SqlSnippet[] { return this.records('SELECT data FROM sql_snippets ORDER BY updated_at DESC,id'); }
  /** 校验数量与正文预算，保存失败使用统一事务快照回退。 */
  saveSnippet(input: SqlSnippet): SqlSnippet {
    const snippet = validateSnippetBudget(this.snippets(), { ...input, updatedAt: new Date().toISOString() });
    this.mutate(() => this.db.run('INSERT INTO sql_snippets VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,updated_at=excluded.updated_at', [snippet.id, JSON.stringify(snippet), snippet.updatedAt]));
    this.snippetRevisionValue++;
    return snippet;
  }
  /** 删除片段不会改动查询正文、历史或连接。 */
  deleteSnippet(id: string): void { this.mutate(() => this.db.run('DELETE FROM sql_snippets WHERE id=?', [id])); this.snippetRevisionValue++; }
  /** 修订只在成功落盘后推进，片段往返修改也使旧导入预览失效。 */
  snippetRevision(): number { return this.snippetRevisionValue; }
  /** 一批替换/新增共用原mutate的内存快照、事务及原子文件替换；失败不留下部分行。 */
  applySnippetBatch(input: SqlSnippet[], revision: number, current: () => void): void {
    current(); if (revision !== this.snippetRevisionValue) throw Error(snippetTransferZh.stale);
    const incoming = validateSnippetCollection(input), ids = new Set(incoming.map(s => s.id));
    validateSnippetCollection([...this.snippets().filter(s => !ids.has(s.id)), ...incoming]);
    if (!incoming.length) return;
    const timestamp = new Date().toISOString();
    this.mutate(() => {
      current(); if (revision !== this.snippetRevisionValue) throw Error(snippetTransferZh.stale);
      for (const snippet of incoming) { const saved = { ...snippet, updatedAt: timestamp }; this.db.run('INSERT INTO sql_snippets VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,updated_at=excluded.updated_at', [saved.id, JSON.stringify(saved), timestamp]); }
      current();
    });
    this.snippetRevisionValue++;
  }
  /** 查询正文和来源连接一起原子保存。 */
  saveQuery(query: SavedQuery): void { this.mutate(() => this.db.run('INSERT INTO queries VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,updated_at=excluded.updated_at', [query.id, JSON.stringify(query), query.updatedAt]));this.queryRevisionValue++; }
  /** 仅重命名所见原记录；摘要复核和更新时间单调推进均在原同步SQLite事务内完成。 */
  renameQueryChecked(raw: unknown): void {
    const input = savedQueryRenameSchema.parse(raw);
    this.mutate(() => {
      const previous = this.querySearchRaw(input.id);
      if (previous === undefined) throw Error(savedQueryRenameZh.missing);
      if (createHash('sha256').update(previous).digest('hex') !== input.digest) throw Error(savedQueryRenameZh.stale);
      const current = parseSavedQueryRecord(input.id, previous);
      if (current.name === input.name) throw Error(savedQueryRenameZh.noChange);
      // +1ms覆盖冻结时钟和回拨；非法遗留日期回退当前时间，Date极值溢出不能偷偷改写。
      const now = Date.now(), old = Date.parse(current.updatedAt), next = Number.isFinite(old) ? Math.max(now, old + 1) : now;
      if (!Number.isSafeInteger(next) || Math.abs(next) > 8_640_000_000_000_000) throw Error(savedQueryRenameZh.timestamp);
      const updatedAt = new Date(next).toISOString();
      const query = parseSavedQueryRecord(input.id, JSON.stringify({ ...current, name: input.name, updatedAt }));
      this.db.run('UPDATE queries SET data=?,updated_at=? WHERE id=?', [JSON.stringify(query), query.updatedAt, input.id]);
    });
    // 原子落盘成功后才改变搜索/分页/组织CAS；失败由mutate恢复原内存及磁盘。
    this.queryRevisionValue++;
  }
  /** 原记录及组织版本在一次本地事务复核；新编号只INSERT，副本不绑定任何打开的编辑器。 */
  duplicateQueryChecked(raw: unknown): void {
    const input = savedQueryDuplicateSchema.parse(raw);
    this.mutate(() => {
      if (input.expectedRevision !== this.queryOrganizationRevision()) throw Error(savedQueryDuplicateZh.stale);
      this.insertSavedQueryCopy(input.id, this.readCopySource(input), input.name, new Date().toISOString());
    });
    this.queryRevisionValue++;
  }
  private readCopySource(item: { id: string; digest: string }): string {
    const previous = this.querySearchRaw(item.id);
    if (previous === undefined) throw Error(savedQueryDuplicateZh.missing);
    if (createHash('sha256').update(previous).digest('hex') !== item.digest) throw Error(savedQueryDuplicateZh.stale);
    return previous;
  }
  /** 未指定分组时沿用原成员关系，显式 null 则创建未分组副本。 */
  private insertSavedQueryCopy(sourceId: string, previous: string, name: string, updatedAt: string, groupId?: string | null) {
    const id = randomUUID(), source = parseSavedQueryRecord(sourceId, previous);
    const query = parseSavedQueryRecord(id, JSON.stringify({ ...source, id, name, updatedAt }));
    const record = JSON.stringify(query);
    this.db.run('INSERT INTO queries VALUES (?,?,?)', [id, record, updatedAt]);
    if (groupId === undefined) this.db.run('INSERT INTO saved_query_memberships (query_id,group_id) SELECT ?,group_id FROM saved_query_memberships WHERE query_id=?', [id, sourceId]);
    else if (groupId !== null) this.db.run('INSERT INTO saved_query_memberships (query_id,group_id) VALUES (?,?)', [id, groupId]);
    return { query, record };
  }
  /** 一批副本与分组同事务发布，回执只带独立编号及摘要，方便继续整理副本。 */
  duplicateQueriesChecked(raw: unknown): SavedQueryDuplicateBatchResult {
    const input = savedQueryDuplicateBatchSchema.parse(raw), copies: SavedQueryDuplicateBatchResult['copies'] = [];
    this.mutate(() => {
      if (input.expectedRevision !== this.queryOrganizationRevision()) throw Error(savedQueryDuplicateZh.stale);
      const groupId = input.destination?.groupId;
      if (groupId) this.assertQuerySaveGroup({ id: groupId, expectedRevision: input.expectedRevision });
      const updatedAt = new Date().toISOString(); let bytes = 0;
      for (const item of input.items) {
        const previous = this.readCopySource(item);
        bytes += Buffer.byteLength(previous);
        if (bytes > savedQueryDuplicateBatchLimits.bytes) throw Error('所选查询原文合计超过 128 MiB，请减少所选条数');
        const { query, record } = this.insertSavedQueryCopy(item.id, previous, item.name, updatedAt, groupId);
        copies.push({ id: query.id, name: query.name, digest: createHash('sha256').update(record).digest('hex'),
          ...(query.connectionId ? { connectionId: query.connectionId } : {}) });
      }
    });
    this.queryRevisionValue++;
    return { copies };
  }
  /** 来源身份只读取当前连接的公开路由字段，不通过 resolveConnection 解密凭据。 */
  private querySourceProfile(id?: string): ConnectionProfile | undefined {
    return id ? this.records<ConnectionProfile>('SELECT data FROM connections WHERE id=?', [id])[0] : undefined;
  }
  /** 明确打开后绑定所见原文；不保存正文副本、搜索条件或认证内容。 */
  bindQuerySource(id: string, digest: string) {
    const raw = this.querySearchRaw(id);
    if (raw === undefined) throw Error('原查询已删除，请重新打开列表');
    if (createHash('sha256').update(raw).digest('hex') !== digest) throw Error('原查询已修改，请重新打开后编辑');
    const query = parseSavedQueryRecord(id, raw);
    return bindSavedQuery(query, raw, this.querySourceProfile(query.connectionId));
  }
  /** 保留上下文类别，所有新记录和更新使用同一正文及存储体积校验。 */
  private boundQueryRecord(id: string, content: QuerySaveContent): SavedQuery {
    const context = content.context;
    const query: SavedQuery = { id, name: content.name, ...(content.connectionId ? { connectionId: content.connectionId } : {}), sql: content.sql, updatedAt: new Date().toISOString(),
      ...(context.state === 'legacy' ? context.database === undefined ? {} : { database: context.database } : { databaseContext: { ...context }, ...(context.state === 'known' && context.database !== null ? { database: context.database } : {}) }) };
    return parseSavedQueryRecord(id, JSON.stringify(query));
  }
  /** 保存时使用原分组版本，禁止把过期目标降级为未分组。 */
  private assertQuerySaveGroup(group?: SavedQueryGroupTarget): void {
    if (!group) return;
    const organization = readSavedQueryOrganization(this.db);
    const revision = savedQueryOrganizationRevision(organization, this.queryRevisionValue, this.queryOrganizationGeneration);
    if (group.expectedRevision !== revision || !organization.groups.some(item => item.id === group.id))
      throw Error('保存查询分组已变化，请刷新并重新选择分组');
  }
  private insertNewBoundQuery(query: SavedQuery, group?: SavedQueryGroupTarget): void {
    this.db.run('INSERT INTO queries VALUES (?,?,?)', [query.id, JSON.stringify(query), query.updatedAt]);
    if (group) this.db.run('INSERT INTO saved_query_memberships (query_id,group_id) VALUES (?,?)', [query.id, group.id]);
  }
  /** 新编号和可选分组同一事务保存，旧分组视图或写盘失败都不会留下未分组的记录。 */
  createBoundQuery(raw: unknown): QuerySaveResult {
    const content = queryCreateSchema.parse(raw), query = this.boundQueryRecord(randomUUID(), content);
    const group = content.group;
    let profile: ConnectionProfile | undefined;
    this.mutate(() => {
      profile = this.querySourceProfile(content.connectionId);
      if (content.connectionId && !profile) throw Error('当前连接已删除，请选择有效连接后另存');
      this.assertQuerySaveGroup(group);
      this.insertNewBoundQuery(query, group);
    });
    this.queryRevisionValue++;
    return { name: query.name, source: bindSavedQuery(query, JSON.stringify(query), profile) };
  }
  /** 一批历史查询及其分组成员同事务落盘，任何失败都恢复原查询库。 */
  createBoundQueryBatch(contents: readonly QuerySaveContent[], group: SavedQueryGroupTarget | undefined, assertCurrent: () => void): number {
    if (!contents.length || contents.length > historySaveBatchLimits.items) throw Error('批量保存查询的数量超出限制');
    const records = contents.map(content => this.boundQueryRecord(randomUUID(), queryCreateSchema.parse(content)));
    assertCurrent();
    this.mutate(() => {
      this.assertQuerySaveGroup(group);
      for (const record of records) {
        if (record.connectionId && !this.querySourceProfile(record.connectionId)) throw Error('历史来源连接已变化，请重新保存');
        this.insertNewBoundQuery(record, group);
      }
    }, assertCurrent);
    this.queryRevisionValue++;
    return records.length;
  }
  /** 只核对本机配置，不解析凭据或连接数据库。 */
  assertSavedQueryTarget(target: SavedQueryImportTarget): void {
    const profile = this.querySourceProfile(target.connectionId);
    if (!profile) throw Error('目标连接已删除，请重新选择');
    if (profile.dialect === 'sqlite' && target.database !== 'main') throw Error('SQLite 目标数据库须为 main');
  }
  /** 文件正文、连接上下文和分组同事务写入，目标变化或写盘失败时整批恢复。 */
  createImportedQueries(files: readonly { name: string; sql: string }[], assertCurrent: () => void, group?: SavedQueryGroupTarget, target?: SavedQueryImportTarget, archive = false): void {
    const limit = archive ? savedQueryImportArchiveLimits.files : savedQueryImportLimits.files;
    if (!files.length || files.length > limit) throw Error('导入文件数量超出限制');
    const records = files.map(({ name, sql }) => this.boundQueryRecord(randomUUID(), { name, sql, connectionId: target?.connectionId,
      context: { state: 'known', database: target?.database ?? null } }));
    assertCurrent();
    this.mutate(() => {
      this.assertQuerySaveGroup(group);
      if (target) this.assertSavedQueryTarget(target);
      for (const record of records) this.insertNewBoundQuery(record, group);
    }, assertCurrent);
    this.queryRevisionValue++;
  }
  /** 保留查询编号、原文和分组。来源摘要及连接修订在同一事务核对，任一失败整批回滚。 */
  rebindQueriesChecked(raw: unknown): { updated: number } {
    const { queries, target, expectedConnectionRevision } = savedQueryRebindSchema.parse(raw);
    this.mutate(() => {
      if (expectedConnectionRevision !== this.connectionRevisionValue) throw Error('连接配置已变化，请重新核对所选查询');
      if (target) this.assertSavedQueryTarget(target);
      let bytes = 0;
      const updatedAt = new Date().toISOString(), database = target?.database ?? null;
      for (const { id, digest } of queries) {
        const previous = this.querySearchRaw(id);
        if (previous === undefined || createHash('sha256').update(previous).digest('hex') !== digest) throw Error('所选保存查询已变化，请刷新后重新选择');
        bytes += Buffer.byteLength(previous);
        if (bytes > savedQueryRebindLimits.bytes) throw Error('所选查询原文合计超过 128 MiB，请减少所选条数');
        const query = parseSavedQueryRecord(id, previous);
        const updated: SavedQuery = { ...query, connectionId: target?.connectionId, database: database ?? undefined,
          databaseContext: { state: 'known', database }, updatedAt };
        this.db.run('UPDATE queries SET data=?,updated_at=? WHERE id=?', [JSON.stringify(updated), updatedAt, id]);
      }
    });
    this.queryRevisionValue++;
    return { updated: queries.length };
  }
  /** 恢复记录只保存私有副本定位和原查询摘要，预览凭据与正文不写入恢复记录。 */
  savedQueryExternalRecovery(): SavedQueryExternalRecord | undefined {
    if (!this.db.exec("SELECT 1 FROM sqlite_master WHERE type='table' AND name='saved_query_external_recovery'").length) return undefined;
    const [record] = this.records<unknown>('SELECT data FROM saved_query_external_recovery WHERE id=1');
    return record === undefined ? undefined : savedQueryExternalRecordSchema.parse(record);
  }

  private writeSavedQueryExternalRecovery(record: SavedQueryExternalRecord | null): void {
    this.db.run('CREATE TABLE IF NOT EXISTS saved_query_external_recovery (id INTEGER PRIMARY KEY CHECK(id=1), data TEXT NOT NULL)');
    if (!record) this.db.run('DELETE FROM saved_query_external_recovery WHERE id=1');
    else this.db.run('INSERT INTO saved_query_external_recovery VALUES (1,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data', [JSON.stringify(savedQueryExternalRecordSchema.parse(record))]);
  }

  saveSavedQueryExternalRecovery(record: SavedQueryExternalRecord | null, assertCurrent: () => void): void {
    this.mutate(() => this.writeSavedQueryExternalRecovery(record), assertCurrent);
  }

  /** 正文与已写回标记同事务落盘。旧连接、库状态、名称和分组沿用原记录。 */
  updateSavedQueryExternal(record: SavedQueryExternalRecord, sql: string, assertCurrent: () => void): void {
    const { source } = record;
    this.mutate(() => {
      assertCurrent();
      const previous = this.querySearchRaw(source.id);
      if (previous === undefined) throw Error(savedQueryExternalZh.missing);
      if (createHash('sha256').update(previous).digest('hex') !== source.digest) throw Error(savedQueryExternalZh.stale);
      const current = parseSavedQueryRecord(source.id, previous);
      const now = Date.now(), old = Date.parse(current.updatedAt);
      const updatedAt = new Date(Number.isFinite(old) ? Math.max(now, old + 1) : now).toISOString();
      const query = parseSavedQueryRecord(source.id, JSON.stringify({ ...current, sql, updatedAt }));
      this.db.run('UPDATE queries SET data=?,updated_at=? WHERE id=?', [JSON.stringify(query), updatedAt, source.id]);
      this.writeSavedQueryExternalRecovery(record);
    }, assertCurrent);
    this.queryRevisionValue++;
  }
  /** 原文摘要、连接身份及四类上下文在同一 SQLite 事务内核对，失败恢复内存和磁盘。 */
  updateBoundQuery(raw: unknown): QuerySaveResult {
    const input = queryUpdateSourceSchema.parse(raw), { source, content } = input;
    const query = this.boundQueryRecord(source.id, content); let profile: ConnectionProfile | undefined;
    this.mutate(() => {
      const previous = this.querySearchRaw(source.id);
      if (previous === undefined) throw Error('原查询已删除；请另存为新查询，不会恢复或覆盖原记录');
      if (createHash('sha256').update(previous).digest('hex') !== source.digest) throw Error('原查询已修改；本次未覆盖，请重新打开或另存为新查询');
      const current = parseSavedQueryRecord(source.id, previous), context = savedQueryOriginContext(current.database, current.databaseContext);
      if (source.connectionId !== current.connectionId || content.connectionId !== current.connectionId || !sameSavedQueryContext(source.context, context) || !sameSavedQueryContext(content.context, context)) throw Error('来源连接或默认库状态已变化；请另存为新查询');
      profile = this.querySourceProfile(current.connectionId);
      if (current.connectionId && (!profile || !source.connectionDigest || queryConnectionDigest(profile) !== source.connectionDigest)) throw Error('来源连接已删除或配置已变化；请重新打开或另存为新查询');
      this.db.run('UPDATE queries SET data=?,updated_at=? WHERE id=?', [JSON.stringify(query), query.updatedAt, source.id]);
    });
    this.queryRevisionValue++;
    return { name: query.name, source: bindSavedQuery(query, JSON.stringify(query), profile) };
  }
  /** 旧命令仅兼容新建；已有记录必须提供所见摘要，不能旁路来源更新保护。 */
  createLegacyQuery(query: SavedQuery): void {
    const parsed = parseSavedQueryRecord(query.id, JSON.stringify(query));
    this.mutate(() => {
      if (this.querySearchRaw(parsed.id) !== undefined) throw Error('原查询已存在，更新必须使用来源摘要核对；请从保存查询入口打开');
      this.db.run('INSERT INTO queries VALUES (?,?,?)', [parsed.id, JSON.stringify(parsed), parsed.updatedAt]);
    });
    this.queryRevisionValue++;
  }
  /** 只删除指定查询，不影响数据库或执行历史。 */
  deleteQuery(id: string): void { this.mutate(() => { this.db.run('DELETE FROM saved_query_memberships WHERE query_id=?', [id]); this.db.run('DELETE FROM queries WHERE id=?', [id]); });this.queryRevisionValue++; }
  /** 一次同步SQLite事务完整核对所选原文，再删除精确记录及其成员关系，禁止逐项独立提交。 */
  deleteQueriesChecked(raw: unknown): { deleted: number } {
    const input = savedQueryDeleteSelectedSchema.parse(raw);
    this.mutate(() => {
      let rawBytes = 0;
      // 所有记录都通过摘要及结构校验后才允许第一条DELETE；末项失败不会半删前项。
      for (const selected of input.queries) {
        const previous = this.querySearchRaw(selected.id);
        if (previous === undefined) throw Error(savedQueryDeleteSelectedZh.missing);
        // 一次仅保留本条原文；先减后比较，累计超过128MiB时仍未发送任何DELETE。
        const bytes = Buffer.byteLength(previous);
        if (bytes > savedQueryDeleteSelectedLimits.rawBytes - rawBytes) throw Error(savedQueryDeleteSelectedZh.budget);
        rawBytes += bytes;
        if (createHash('sha256').update(previous).digest('hex') !== selected.digest) throw Error(savedQueryDeleteSelectedZh.stale);
        parseSavedQueryRecord(selected.id, previous);
      }
      for (const selected of input.queries) {
        this.db.run('DELETE FROM saved_query_memberships WHERE query_id=?', [selected.id]);
        this.db.run('DELETE FROM queries WHERE id=?', [selected.id]);
        if (this.db.getRowsModified() !== 1) throw Error(savedQueryDeleteSelectedZh.failed);
      }
    });
    // 只有完整原子发布成功才推进一次修订，失败由mutate恢复原内存、成员及发布文件。
    this.queryRevisionValue++;
    return { deleted: input.queries.length };
  }
  /** 历史显示限制为最近 500 条，可以按连接筛选。 */
  history(connectionId?: string): HistoryEntry[] { return this.records(`SELECT data FROM history ${connectionId ? 'WHERE connection_id=?' : ''} ORDER BY started_at DESC LIMIT 500`, connectionId ? [connectionId] : []); }
  /** 历史或连接成功变化即失效旧页；写盘失败不改变本地修订。 */
  historyPageRevision():string{return this.historyRevisionValue+':'+this.connectionRevisionValue;}
  /** 精确读取原索引和有界原文，不能把坏索引或超限正文转换成有效历史。 */
  historyDeleteRecord(id: string): { id: string; startedAt: string; connectionId: string; raw: string | null } | undefined {
    if (typeof id !== 'string' || !id.length || id.length > 200) throw Error(historyDeleteText.invalidRecord);
    const statement = this.db.prepare('SELECT id,connection_id,started_at,CASE WHEN length(CAST(data AS BLOB))<=? THEN data ELSE NULL END AS data FROM history WHERE id COLLATE BINARY=?');
    try {
      statement.bind([savedQuerySearchLimits.recordBytes, id]);
      if (!statement.step()) return;
      const row = statement.getAsObject();
      if (typeof row.id !== 'string' || row.id !== id || typeof row.started_at !== 'string' || typeof row.connection_id !== 'string') throw Error(historyDeleteText.invalidRecord);
      return { id: row.id, startedAt: row.started_at, connectionId: row.connection_id, raw: typeof row.data === 'string' ? row.data : null };
    } finally { statement.free(); }
  }
  /** 仅删除预览授权的精确ID；整批原文、索引和来源均确认后才执行第一条删除。 */
  deleteHistorySnapshot(expectedRevision: string, refs: readonly HistoryDeleteReference[], assertCurrent: () => void): number {
    const references = historyDeleteReferences(refs);
    const current = () => {
      assertCurrent();
      if (expectedRevision !== this.historyPageRevision() || !Number.isSafeInteger(this.historyRevisionValue) || this.historyRevisionValue < 0 || this.historyRevisionValue >= Number.MAX_SAFE_INTEGER) throw Error(historyDeleteText.stale);
    };
    current();
    this.mutate(() => {
      current(); let total = 0;
      for (const reference of references) {
        current();
        const row = this.historyDeleteRecord(reference.id);
        if (!row) throw Error(historyDeleteText.missing);
        if (row.raw === null) throw Error(historyDeleteText.budget);
        total = historyDeleteByteTotal(total, Buffer.byteLength(row.raw));
        const entry = parseHistoryRecord(row.id, row.raw);
        if (entry.startedAt !== row.startedAt || (entry.connectionId ?? '') !== row.connectionId) throw Error(historyDeleteText.invalidRecord);
        if (createHash('sha256').update(row.raw).digest('hex') !== reference.digest) throw Error(historyDeleteText.stale);
      }
      current();
      for (const reference of references) {
        this.db.run('DELETE FROM history WHERE id COLLATE BINARY=?', [reference.id]);
        if (this.db.getRowsModified() !== 1) throw Error(historyDeleteText.stale);
      }
    }, current);
    // 只在原子文件替换完成后推进一次修订，任何回滚都保留原预览修订。
    this.historyRevisionValue++;
    return references.length;
  }
  /** 同耗时再按原时间和编号排序，续页复用同一组键。保留策略仍按原执行时间。 */
  historyPageNext(after: HistoryPagePosition | undefined, input: HistoryPageInput): (HistoryPagePosition & { raw: string | null; hasMore: boolean }) | null {
    const conditions:string[]=[],params:SqlValue[]=[savedQuerySearchLimits.recordBytes];
    if(input.scope.kind!=='all'){conditions.push('connection_id COLLATE BINARY=?');params.push(input.scope.kind==='connection'?input.scope.connectionId:'');}
    const byDuration = input.sort === 'slowest' || input.sort === 'fastest';
    const ascending = input.sort === 'oldest' || input.sort === 'fastest';
    const direction = ascending ? 'ASC' : 'DESC';
    const comparison = ascending ? '>' : '<';
    const durationKey = `(${historyDurationKey})`;
    if (after) {
      const ordered = 'started_at COLLATE BINARY,id COLLATE BINARY';
      if (byDuration) {
        if (after.durationKey === undefined) throw Error('执行历史耗时排序位置无效，请刷新列表');
        conditions.push(`${durationKey}${comparison}=?`, `(${durationKey},${ordered})${comparison}(?,?,?)`);
        params.push(after.durationKey, after.durationKey);
      } else conditions.push(`(${ordered})${comparison}(?,?)`);
      params.push(after.startedAt, after.id);
    }
    const columns = byDuration ? `,${durationKey} AS duration_key` : '';
    const leadingOrder = byDuration ? `${durationKey} ${direction},` : '';
    const statement = this.db.prepare('SELECT id,connection_id,started_at,CASE WHEN length(CAST(data AS BLOB))<=? THEN data ELSE NULL END AS data' + columns +
      ' FROM history ' + (conditions.length ? 'WHERE ' + conditions.join(' AND ') + ' ' : '') +
      `ORDER BY ${leadingOrder}started_at COLLATE BINARY ${direction},id COLLATE BINARY ${direction} LIMIT 2`);
    try {
      statement.bind(params);
      if (!statement.step()) return null;
      const row = statement.getAsObject();
      return { id: String(row.id), startedAt: String(row.started_at), connectionId: String(row.connection_id),
        raw: typeof row.data === 'string' ? row.data : null, ...(typeof row.duration_key === 'number' ? { durationKey: row.duration_key } : {}), hasMore: statement.step() };
    } finally { statement.free(); }
  }
  /** 显式打开或查看错误才读取单条当前原文，不把全量正文带进列表。 */
  historyRaw(id:string):string|undefined{const statement=this.db.prepare('SELECT CASE WHEN length(CAST(data AS BLOB))<=? THEN data ELSE NULL END FROM history WHERE id=?');try{statement.bind([savedQuerySearchLimits.recordBytes,id]);if(!statement.step())return;const raw=statement.get()[0];if(typeof raw!=='string')throw Error('执行历史记录超过128MiB');return raw;}finally{statement.free();}}
  /** 写入执行历史并限制总量，避免配置文件持续膨胀。 */
  addHistory(entry: HistoryEntry): void { this.mutate(() => { this.db.run('INSERT INTO history VALUES (?,?,?,?)', [entry.id, entry.connectionId, JSON.stringify(entry), entry.startedAt]); this.db.run('DELETE FROM history WHERE id NOT IN (SELECT id FROM history ORDER BY started_at COLLATE BINARY DESC,id COLLATE BINARY DESC LIMIT 1000)'); });this.historyRevisionValue++; }
  /** 独立提交回执不被普通任务挤占；未知/执行中不淘汰，满时写入失败先于派发。 */
  saveTableApplyReceipt(input: TableApplyReceipt): void {
    const receipt = parseTableApplyReceipt(input);
    this.mutate(() => {
      const records = this.records<TableApplyReceipt>('SELECT data FROM table_apply_receipts').map(parseTableApplyReceipt);
      const old = records.find(r => r.operationId === receipt.operationId);
      if (old && (old.taskId !== receipt.taskId || old.previewId !== receipt.previewId || JSON.stringify(old.target) !== JSON.stringify(receipt.target))) throw Error('提交记录身份不能替换');
      if (!old && records.length >= tableApplyReceiptLimits.records) {
        const evict = records.filter(r => r.phase === 'terminal' && r.outcome !== 'unknown').sort((a,b) => a.startedAt.localeCompare(b.startedAt) || a.operationId.localeCompare(b.operationId))[0];
        if (!evict) throw Error('提交记录已满，未知或执行中记录不能自动删除；未派发本批数据写入');
        this.db.run('DELETE FROM table_apply_receipts WHERE id=?', [evict.operationId]);
      }
      this.db.run('INSERT INTO table_apply_receipts VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data', [receipt.operationId, JSON.stringify(receipt), receipt.startedAt]);
    });
  }
  /** 只读稳定分页，不含SQL、字段值和原始错误。 */
  tableApplyReceipts(input: TableApplyReceiptListInput): TableApplyReceiptPage {
    const page = input.page ?? 0;
    const rows = this.records<TableApplyReceipt>('SELECT data FROM table_apply_receipts ORDER BY started_at DESC,id DESC').map(parseTableApplyReceipt).filter(r => (!input.outcome || r.outcome === input.outcome) && (!input.connectionId || r.target.connectionId === input.connectionId) && (!input.taskId || r.taskId === input.taskId));
    return { items: rows.slice(page * 25, (page + 1) * 25), total: rows.length, page };
  }
  /** 详情只按随机操作ID读取，不提供重放写入接口。 */
  tableApplyReceipt(operationId: string): TableApplyReceipt {
    const statement = this.db.prepare('SELECT data FROM table_apply_receipts WHERE id=?');
    try { statement.bind([operationId]); if (!statement.step()) throw Error('提交记录不存在或已超出保留范围'); return parseTableApplyReceipt(JSON.parse(String(statement.get()[0]))); } finally { statement.free(); }
  }
  /** 只返回近期任务概要，不持久化完整查询结果。 */
  tasks(): TaskRecord[] { return this.records('SELECT data FROM tasks ORDER BY started_at DESC LIMIT 200'); }
  /** 更新任务概要并保留至多 200 条记录。 */
  saveTask(task: TaskRecord): void { this.mutate(() => { this.db.run('INSERT INTO tasks VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data', [task.id, JSON.stringify(task), task.startedAt]); this.db.run('DELETE FROM tasks WHERE id NOT IN (SELECT id FROM tasks ORDER BY started_at DESC LIMIT 200)'); }); }
  /** 旧配置没有方案表时按空列表读取，首次保存才创建。 */
  fullQueryExportProfiles(raw: unknown): FullQueryExportProfile[] {
    const scope = fullQueryExportProfileScope.parse(raw);
    if (!this.db.exec("SELECT 1 FROM sqlite_master WHERE type='table' AND name='query_export_profiles'").length) return [];
    const result = this.db.exec('SELECT data FROM query_export_profiles WHERE dialect=?', [scope.area ? 'table:' + scope.dialect : scope.dialect]);
    const document = result[0]?.values[0]?.[0];
    return document === undefined ? [] : readFullQueryExportProfiles(scope, String(document));
  }
  /** 在同一次原子写盘中比较选中版本并保存，避免旧弹窗覆盖已修改或重建的同名方案。 */
  mutateFullQueryExportProfiles(raw: unknown): FullQueryExportProfile[] {
    const input = fullQueryExportProfileMutation.parse(raw);
    const { dialect, area } = input;
    const scope = { dialect, area };
    const current = this.fullQueryExportProfiles(scope);
    const index = input.kind === 'add' ? -1 : current.findIndex(item => item.name === input.selected.name && item.revision === input.selected.revision);
    if (input.kind !== 'add' && index < 0) throw Error('导出方案已变化，请重新读取后再操作');
    if (input.kind !== 'delete' && current.some((item, offset) => offset !== index && item.name === input.profile.name))
      throw Error('已存在同名导出方案');

    const next = [...current];
    if (input.kind === 'delete') next.splice(index, 1);
    else {
      const entry = { ...input.profile, revision: randomUUID() };
      if (index < 0) next.push(entry);
      else next[index] = entry;
    }
    const data = JSON.stringify({ version: 1, profiles: next });
    readFullQueryExportProfiles(scope, data);
    this.mutate(() => {
      this.db.run('CREATE TABLE IF NOT EXISTS query_export_profiles (dialect TEXT PRIMARY KEY, data TEXT NOT NULL)');
      this.db.run('INSERT INTO query_export_profiles VALUES (?,?) ON CONFLICT(dialect) DO UPDATE SET data=excluded.data', [area ? 'table:' + dialect : dialect, data]);
    });
    return next;
  }
  /** 单表及数据比较批次沿用旧键，结构比较使用独立的方案键。 */
  private dataCompareProfileKey(scope: DataCompareProfileScope): string {
    return scope.area ? scope.area + ':' + scope.family : scope.family;
  }
  private savedDataCompareProfiles(scope: DataCompareProfileScope): StoredDataCompareProfile[] {
    if (!this.db.exec("SELECT 1 FROM sqlite_master WHERE type='table' AND name='data_compare_profiles'").length) return [];
    const data = this.db.exec('SELECT data FROM data_compare_profiles WHERE family=?', [this.dataCompareProfileKey(scope)])[0]?.values[0]?.[0];
    return data === undefined ? [] : readDataCompareProfiles(scope, String(data));
  }
  listDataCompareProfiles(raw: unknown): DataCompareProfileSummary[] {
    const { reviewPair, ...scope } = dataCompareProfileListSchema.parse(raw);
    return this.dataCompareProfileSummaries(this.savedDataCompareProfiles(scope), reviewPair);
  }
  private dataCompareProfileSummaries(profiles: StoredDataCompareProfile[], reviewPair?: SqliteNetworkCompareScope): DataCompareProfileSummary[] {
    // 同一表对只解析一次当前连接。方案摘要不向渲染进程传递筛选原文或路由摘要。
    let current: { sqlite: string; network: string } | undefined;
    return profiles.filter(({ configuration, bindings }) => {
      if (!reviewPair) return true;
      if (configuration.family !== 'sqlite-network' || !matchesSqliteNetworkPair(configuration, reviewPair)) return false;
      const local = configuration.sqliteSide === 'source' ? 0 : 1;
      if (!current) {
        const route = this.dataCompareBindings(configuration);
        current = { sqlite: route[local], network: route[1 - local] };
      }
      return current.sqlite === bindings[local] && current.network === bindings[1 - local];
    }).map(({ name, revision }) => ({ name, revision }));
  }
  /** 复用实际连接的公开路由摘要。连接改名可继续使用，改目标或替换文件配置必须重新确认。 */
  private dataCompareBindings(configuration: DataCompareProfileConfiguration): [string, string] {
    const profiles = this.connections();
    const [sourceDialect, targetDialect] = dataCompareProfileDialects(configuration);
    const bind = (endpoint: DataCompareProfileConfiguration['source'], dialect: typeof sourceDialect) => {
      const profile = profiles.find(item => item.id === endpoint.connectionId);
      if (!profile || profile.pendingFiles?.length || (dialect === 'mysql'
        ? profile.dialect !== 'mysql' && profile.dialect !== 'mariadb' : profile.dialect !== dialect) ||
        profile.dialect === 'sqlite' && !profile.sqlite.filePath)
        throw Error('比较方案的连接不可用，请重新选择连接');
      return queryConnectionDigest(profile);
    };
    return [bind(configuration.source, sourceDialect), bind(configuration.target, targetDialect)];
  }
  readDataCompareProfile(raw: unknown): DataCompareProfileConfiguration {
    const { selected, reviewPair, ...scope } = dataCompareProfileReadSchema.parse(raw);
    const profile = this.savedDataCompareProfiles(scope).find(item => item.name === selected.name && item.revision === selected.revision);
    if (!profile) throw Error('比较方案已变化，请重新读取后再操作');
    if (this.dataCompareBindings(profile.configuration).some((value, index) => value !== profile.bindings[index]))
      throw Error('比较方案的连接配置已变化，请核对目标后重新保存');
    if (reviewPair) {
      if (profile.configuration.family !== 'sqlite-network') throw Error('回执核对需要 SQLite 跨库比较方案');
      return sqliteNetworkReviewProfile(profile.configuration, reviewPair);
    }
    return profile.configuration;
  }
  /** 原子更新命名方案，旧修订不能覆盖或删除另一个窗口已保存的配置。 */
  mutateDataCompareProfiles(raw: unknown): DataCompareProfileSummary[] {
    const input = dataCompareProfileMutationSchema.parse(raw);
    const current = this.savedDataCompareProfiles(input);
    const index = input.kind === 'add' ? -1 : current.findIndex(item => item.name === input.selected.name && item.revision === input.selected.revision);
    if (input.kind !== 'add' && index < 0) throw Error('比较方案已变化，请重新读取后再操作');
    if (input.kind === 'delete') current.splice(index, 1);
    else {
      if (current.some((item, offset) => offset !== index && item.name === input.profile.name)) throw Error('已存在同名比较方案');
      const entry = { ...input.profile, bindings: this.dataCompareBindings(input.profile.configuration), revision: randomUUID() };
      if (index < 0) current.push(entry);
      else current[index] = entry;
    }
    const data = JSON.stringify({ version: 1, profiles: current });
    readDataCompareProfiles(input, data);
    const summaries = this.dataCompareProfileSummaries(current, input.kind === 'add' ? input.reviewPair : undefined);
    this.mutate(() => {
      this.db.run('CREATE TABLE IF NOT EXISTS data_compare_profiles (family TEXT PRIMARY KEY, data TEXT NOT NULL)');
      this.db.run('INSERT INTO data_compare_profiles VALUES (?,?) ON CONFLICT(family) DO UPDATE SET data=excluded.data', [this.dataCompareProfileKey(input), data]);
    });
    return summaries;
  }
  private savedDataTransferProfiles<Configuration>(family: DataTransferProfileStore, read: (data: string) => StoredDataTransferProfile<Configuration>[]) {
    const table = dataTransferProfileTables[family];
    if (!this.db.exec("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", [table]).length) return [];
    const data = this.db.exec(`SELECT data FROM ${table} WHERE id=1`)[0]?.values[0]?.[0];
    return data === undefined ? [] : read(String(data));
  }
  listMysqlDataTransferProfiles(): DataTransferProfileSummary[] {
    return this.savedDataTransferProfiles('mysql', readMysqlDataTransferProfiles).map(({ name, revision }) => ({ name, revision }));
  }
  listPostgresDataTransferProfiles(): DataTransferProfileSummary[] {
    return this.savedDataTransferProfiles('postgres', readPostgresDataTransferProfiles).map(({ name, revision }) => ({ name, revision }));
  }
  listPostgresBatchDataTransferProfiles(): DataTransferProfileSummary[] {
    return this.savedDataTransferProfiles('postgres_batch', readPostgresBatchDataTransferProfiles).map(({ name, revision }) => ({ name, revision }));
  }
  listCrossEngineTransferProfiles(): DataTransferProfileSummary[] {
    return this.savedDataTransferProfiles('cross_engine', readCrossEngineTransferProfiles).map(({ name, revision }) => ({ name, revision }));
  }
  listSqliteDataTransferProfiles(): DataTransferProfileSummary[] {
    return this.savedDataTransferProfiles('sqlite', readSqliteDataTransferProfiles).map(({ name, revision }) => ({ name, revision }));
  }
  listSqliteNetworkImportProfiles(): DataTransferProfileSummary[] {
    return this.savedDataTransferProfiles('sqlite_network', readSqliteNetworkImportProfiles).map(({ name, revision }) => ({ name, revision }));
  }
  listSqliteOutboundTransferProfiles(): DataTransferProfileSummary[] {
    return this.savedDataTransferProfiles('sqlite_outbound', readSqliteOutboundTransferProfiles).map(({ name, revision }) => ({ name, revision }));
  }
  /** 只对公开的连接路由绑定。改名或轮换密码仍可使用，改到另一个数据库服务需重新保存。 */
  private mysqlDataTransferBindings(configuration: MysqlDataTransferConfiguration): [string, string] {
    const connections = this.connections();
    const bind = (id: string) => {
      const profile = connections.find(connection => connection.id === id);
      if (!profile || profile.pendingFiles?.length || profile.dialect !== 'mysql' && profile.dialect !== 'mariadb')
        throw Error('传输方案的连接不可用，请重新选择连接');
      return profile;
    };
    const source = bind(configuration.source.connectionId), target = bind(configuration.target.connectionId);
    if (source.dialect === target.dialect && configuration.collationMappings)
      throw Error('排序规则映射只用于 MySQL 与 MariaDB 之间的结构迁移');
    return [queryConnectionDigest(source), queryConnectionDigest(target)];
  }
  private postgresDataTransferBindings(configuration: Pick<PostgresTableTransferBatchConfiguration, 'source' | 'target'>): [string, string] {
    const connections = this.connections();
    const bind = (id: string) => {
      const profile = connections.find(connection => connection.id === id);
      if (!profile || profile.pendingFiles?.length || profile.dialect !== 'postgresql')
        throw Error('传输方案的连接不可用，请重新选择连接');
      return queryConnectionDigest(profile);
    };
    return [bind(configuration.source.connectionId), bind(configuration.target.connectionId)];
  }
  /** 分别绑定方向两端的已保存路由。摘要不携带登录凭据。 */
  private crossEngineTransferBindings(configuration: CrossEngineTransferConfiguration): [string, string] {
    const connections = this.connections();
    const reverse = 'direction' in configuration;
    const bind = (id: string, postgres: boolean) => {
      const profile = connections.find(connection => connection.id === id);
      if (!profile || profile.pendingFiles?.length || (postgres ? profile.dialect !== 'postgresql' :
        profile.dialect !== 'mysql' && profile.dialect !== 'mariadb')) throw Error('传输方案的连接不可用或与方向不符，请重新选择连接');
      return queryConnectionDigest(profile);
    };
    return [bind(configuration.source.connectionId, !reverse), bind(configuration.target.connectionId, reverse)];
  }
  /** 只保存连接 ID 和路由摘要。改名可保留方案，重新指向另一文件或改为只读时需核对两端。 */
  private sqliteDataTransferBindings(configuration: SqliteTableTransferConfiguration): [string, string] {
    const connections = this.connections();
    const find = (id: string) => {
      const profile = connections.find(connection => connection.id === id);
      if (profile?.dialect !== 'sqlite' || !profile.sqlite.filePath || profile.pendingFiles?.length)
        throw Error('传输方案的 SQLite 文件连接不可用，请重新选择连接');
      return profile;
    };
    const source = find(configuration.copy.sourceConnectionId), target = find(configuration.targetConnectionId);
    if (target.sqlite.readOnly) throw Error('传输方案的 SQLite 目标为只读连接');
    // 同文件方案明确使用同一连接。两个连接指向同一路径时，跨文件传输无法建立独立来源快照。
    if (source.id !== target.id && source.sqlite.filePath === target.sqlite.filePath)
      throw Error('SQLite 同文件传输方案须为两端选择同一连接');
    return [queryConnectionDigest(source), queryConnectionDigest(target)];
  }
  private readBoundDataTransferProfile<Configuration>(raw: unknown, family: DataTransferProfileStore,
    read: (data: string) => StoredDataTransferProfile<Configuration>[], bind: (configuration: Configuration) => [string, string]): Configuration {
    const { selected } = dataTransferProfileReadSchema.parse(raw);
    const profile = this.savedDataTransferProfiles(family, read).find(item => item.name === selected.name && item.revision === selected.revision);
    if (!profile) throw Error('传输方案已变化，请重新读取后再操作');
    if (bind(profile.configuration).some((value, index) => value !== profile.bindings[index]))
      throw Error('传输方案的连接配置已变化，请核对两端后重新保存');
    return profile.configuration;
  }
  readMysqlDataTransferProfile(raw: unknown): MysqlDataTransferConfiguration {
    return this.readBoundDataTransferProfile(raw, 'mysql', readMysqlDataTransferProfiles, value => this.mysqlDataTransferBindings(value));
  }
  readPostgresDataTransferProfile(raw: unknown): PostgresTableTransferConfiguration {
    return this.readBoundDataTransferProfile(raw, 'postgres', readPostgresDataTransferProfiles, value => this.postgresDataTransferBindings(value));
  }
  readPostgresBatchDataTransferProfile(raw: unknown): PostgresTableTransferBatchConfiguration {
    return this.readBoundDataTransferProfile(raw, 'postgres_batch', readPostgresBatchDataTransferProfiles, value => this.postgresDataTransferBindings(value));
  }
  readCrossEngineTransferProfile(raw: unknown): CrossEngineTransferProfileConfiguration {
    return this.readBoundDataTransferProfile(raw, 'cross_engine', readCrossEngineTransferProfiles, value => this.crossEngineTransferBindings(value));
  }
  readSqliteDataTransferProfile(raw: unknown): SqliteTableTransferConfiguration {
    return this.readBoundDataTransferProfile(raw, 'sqlite', readSqliteDataTransferProfiles, value => this.sqliteDataTransferBindings(value));
  }
  /** 复用连接路由绑定，凭据轮换不会使方案失效。SQLite 文件变化或改为只读时需重新保存。 */
  private sqliteNetworkImportBindings(configuration: SqliteNetworkImportConfiguration): [string, string] {
    const connections = this.connections();
    const source = connections.find(item => item.id === configuration.source.connectionId);
    const target = connections.find(item => item.id === configuration.target.connectionId);
    const allowed = 'family' in configuration.source ? ['mysql', 'mariadb'] : ['postgresql'];
    if (!source || !allowed.includes(source.dialect) || source.pendingFiles?.length ||
        target?.dialect !== 'sqlite' || !target.sqlite.filePath || target.sqlite.readOnly || target.pendingFiles?.length)
      throw Error('传输方案的来源连接或可写 SQLite 目标已不可用');
    return [queryConnectionDigest(source), queryConnectionDigest(target)];
  }
  readSqliteNetworkImportProfile(raw: unknown): SqliteNetworkImportConfiguration {
    return this.readBoundDataTransferProfile(raw, 'sqlite_network', readSqliteNetworkImportProfiles, value => this.sqliteNetworkImportBindings(value));
  }
  mutateSqliteNetworkImportProfiles(raw: unknown): DataTransferProfileSummary[] {
    return this.mutateDataTransferProfiles(sqliteNetworkImportProfileMutationSchema.parse(raw), 'sqlite_network', readSqliteNetworkImportProfiles,
      value => this.sqliteNetworkImportBindings(value));
  }
  /** SQLite 来源可只读。改接另一个文件或服务时，原方案的路由绑定失效。 */
  private sqliteOutboundTransferBindings(configuration: SqliteOutboundTransferConfiguration): [string, string] {
    const connections = this.connections();
    const source = connections.find(item => item.id === configuration.source.connectionId);
    const target = connections.find(item => item.id === configuration.target.connectionId);
    const allowed = configuration.dialect === 'mysql' ? ['mysql', 'mariadb'] : ['postgresql'];
    if (source?.dialect !== 'sqlite' || !source.sqlite.filePath || source.pendingFiles?.length ||
        !target || !allowed.includes(target.dialect) || target.pendingFiles?.length)
      throw Error('传输方案的 SQLite 来源或网络目标连接已不可用');
    return [queryConnectionDigest(source), queryConnectionDigest(target)];
  }
  readSqliteOutboundTransferProfile(raw: unknown): SqliteOutboundTransferConfiguration {
    return this.readBoundDataTransferProfile(raw, 'sqlite_outbound', readSqliteOutboundTransferProfiles, value => this.sqliteOutboundTransferBindings(value));
  }
  mutateSqliteOutboundTransferProfiles(raw: unknown): DataTransferProfileSummary[] {
    return this.mutateDataTransferProfiles(sqliteOutboundTransferProfileMutationSchema.parse(raw), 'sqlite_outbound', readSqliteOutboundTransferProfiles,
      value => this.sqliteOutboundTransferBindings(value));
  }
  /** 与配置库一起原子写盘，过期修订不能覆盖另一个窗口刚保存的方案。 */
  private mutateDataTransferProfiles<Configuration>(input: DataTransferProfileMutation<Configuration>, family: DataTransferProfileStore,
    read: (data: string) => StoredDataTransferProfile<Configuration>[], bind: (configuration: Configuration) => [string, string]): DataTransferProfileSummary[] {
    const profiles = this.savedDataTransferProfiles(family, read);
    const index = input.kind === 'add' ? -1 : profiles.findIndex(item => item.name === input.selected.name && item.revision === input.selected.revision);
    if (input.kind !== 'add' && index < 0) throw Error('传输方案已变化，请重新读取后再操作');
    if (input.kind === 'delete') profiles.splice(index, 1);
    else {
      if (profiles.some((item, position) => position !== index && item.name === input.profile.name)) throw Error('已存在同名传输方案');
      const entry = { ...input.profile, revision: randomUUID(), bindings: bind(input.profile.configuration) };
      if (index < 0) profiles.push(entry);
      else profiles[index] = entry;
    }
    const data = JSON.stringify({ version: 1, profiles });
    read(data);
    const table = dataTransferProfileTables[family];
    this.mutate(() => {
      this.db.run(`CREATE TABLE IF NOT EXISTS ${table} (id INTEGER PRIMARY KEY, data TEXT NOT NULL)`);
      this.db.run(`INSERT INTO ${table} VALUES (1,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data`, [data]);
    });
    return profiles.map(({ name, revision }) => ({ name, revision }));
  }
  mutateMysqlDataTransferProfiles(raw: unknown): DataTransferProfileSummary[] {
    return this.mutateDataTransferProfiles(mysqlDataTransferProfileMutationSchema.parse(raw), 'mysql', readMysqlDataTransferProfiles,
      value => this.mysqlDataTransferBindings(value));
  }
  mutatePostgresDataTransferProfiles(raw: unknown): DataTransferProfileSummary[] {
    return this.mutateDataTransferProfiles(postgresDataTransferProfileMutationSchema.parse(raw), 'postgres', readPostgresDataTransferProfiles,
      value => this.postgresDataTransferBindings(value));
  }
  mutatePostgresBatchDataTransferProfiles(raw: unknown): DataTransferProfileSummary[] {
    return this.mutateDataTransferProfiles(postgresBatchDataTransferProfileMutationSchema.parse(raw), 'postgres_batch', readPostgresBatchDataTransferProfiles,
      value => this.postgresDataTransferBindings(value));
  }
  mutateCrossEngineTransferProfiles(raw: unknown): DataTransferProfileSummary[] {
    return this.mutateDataTransferProfiles(crossEngineTransferProfileMutationSchema.parse(raw), 'cross_engine', readCrossEngineTransferProfiles,
      value => this.crossEngineTransferBindings(value));
  }
  mutateSqliteDataTransferProfiles(raw: unknown): DataTransferProfileSummary[] {
    return this.mutateDataTransferProfiles(sqliteDataTransferProfileMutationSchema.parse(raw), 'sqlite', readSqliteDataTransferProfiles,
      value => this.sqliteDataTransferBindings(value));
  }
  /** 外部应用授权属于本机配置库，工作区设置、连接导出与标签持久化均不携带它。 */
  externalSqlEditorPath(): string | null {
    if (!this.db.exec("SELECT 1 FROM sqlite_master WHERE type='table' AND name='external_sql_editor'").length) return null;
    const path = this.db.exec('SELECT path FROM external_sql_editor WHERE id=1')[0]?.values[0]?.[0];
    return typeof path === 'string' ? path : null;
  }

  /** 随实际选择惰性创建表，失败时恢复原偏好，兼容无此设置的旧配置库。 */
  setExternalSqlEditorPath(path: string | null, assertCurrent: () => void): void {
    this.mutate(() => {
      this.db.run('CREATE TABLE IF NOT EXISTS external_sql_editor (id INTEGER PRIMARY KEY CHECK(id=1), path TEXT NOT NULL)');
      if (path === null) this.db.run('DELETE FROM external_sql_editor WHERE id=1');
      else this.db.run('INSERT INTO external_sql_editor VALUES (1,?) ON CONFLICT(id) DO UPDATE SET path=excluded.path', [path]);
    }, assertCurrent);
  }

  /** 合并默认偏好，兼容缺少新增配置字段的旧记录。 */
  settings(): AppSettings {
    const raw = this.records<AppSettings>('SELECT data FROM settings WHERE id=1')[0];
    // 损坏的视图偏好只在读取时回退，保留原配置库中的标签和其它设置。
    const { sidebarView, objectInformationWidth, ...settings } = raw ?? {};
    const view = sidebarViewSchema.safeParse(sidebarView);
    const width = objectInformationWidthSchema.safeParse(objectInformationWidth);
    const stored = { ...settings, ...(view.success ? { sidebarView: view.data } : {}),
      ...(width.success ? { objectInformationWidth: width.data } : {}) };
    // 布局偏好只属于查询标签，读取时兼容旧记录并局部回退，不写回。
    const tabs = Array.isArray(stored?.tabs) ? stored.tabs.map(storedTab => {
      if (!storedTab || typeof storedTab !== 'object') return storedTab;
      let tab = storedTab;
      // 损坏的固定状态只在读取时视为缺项，保留原标签与草稿。
      if (Object.hasOwn(tab, 'queryPinned') && (tab.kind !== 'query' || typeof tab.queryPinned !== 'boolean')) {
        const { queryPinned: _pin, ...unchanged } = tab;
        tab = unchanged;
      }
      const hasHeight = Object.hasOwn(tab, 'queryEditorHeight'), hasWidth = Object.hasOwn(tab, 'queryEditorWidth'), hasPlacement = Object.hasOwn(tab, 'queryResultPlacement');
      if (!hasHeight && !hasWidth && !hasPlacement) return tab;
      if (tab.kind === 'query') return { ...tab, ...(hasHeight ? { queryEditorHeight: readQueryEditorHeight(tab.queryEditorHeight) } : {}), ...(hasWidth ? { queryEditorWidth: readQueryEditorWidth(tab.queryEditorWidth) } : {}), ...(hasPlacement ? { queryResultPlacement: readQueryResultPlacement(tab.queryResultPlacement) } : {}) };
      const { queryEditorHeight: _height, queryEditorWidth: _width, queryResultPlacement: _placement, ...unchanged } = tab; return unchanged;
    }) : stored?.tabs ?? defaultSettings.tabs;
    const restoredTabs = this.queryFileCanonicalTabs(readObjectBrowserTabs(tabs));
    // 过滤坏对象页后同步修复返回的活动ID，避免显示首标签但命令仍绑定已丢弃页；原配置不写盘。
    const repairedActive = restoredTabs.length !== tabs.length && !restoredTabs.some(tab => tab.id === stored?.activeTabId)
      ? { activeTabId: restoredTabs[0]?.id } : {};
    // 旧颜色标志只认true；缺项或损坏字号回退13，不迁移数据库或隐式强转。
    return { ...defaultSettings, ...stored, tabs: restoredTabs, ...repairedActive, dataTypeColors: stored?.dataTypeColors === true, editorFontSize: readEditorFontSize(stored?.editorFontSize), editorWordWrap: readEditorWordWrap(stored?.editorWordWrap), ...(stored && Object.hasOwn(stored, 'editorSqlFolding') ? { editorSqlFolding: stored.editorSqlFolding === true } : {}), ...(stored && Object.hasOwn(stored, 'editorLineNumbers') ? { editorLineNumbers: stored.editorLineNumbers !== false } : {}), ...(stored && Object.hasOwn(stored, 'editorMatchBrackets') ? { editorMatchBrackets: stored.editorMatchBrackets !== false } : {}), ...(stored && Object.hasOwn(stored, 'editorLocalReferences') ? { editorLocalReferences: stored.editorLocalReferences === true } : {}), editorTabSize: readEditorTabSize(stored?.editorTabSize), editorInsertSpaces: readEditorInsertSpaces(stored?.editorInsertSpaces), ...(stored && Object.hasOwn(stored, 'sqlKeywordCase') ? { sqlKeywordCase: readSqlKeywordCase(stored.sqlKeywordCase) } : {}), ...(stored && Object.hasOwn(stored, 'sqlExpressionWidth') ? { sqlExpressionWidth: readSqlExpressionWidth(stored.sqlExpressionWidth) } : {}) };
  }
  /** 独立配置表按需创建，旧库无收藏时返回空配置，不把秘密或工作区 SQL 混入收藏。 */
  workbench(): WorkbenchSnapshot {
    const document = this.records<unknown>('SELECT data FROM workbench WHERE id=1')[0];
    if (document === undefined) return { revision: 0, document: emptyWorkbench() };
    const revision = Number(this.db.exec('SELECT revision FROM workbench WHERE id=1')[0].values[0][0]);
    return { revision, document: workbenchDocumentSchema.parse(document) };
  }
  /** 修订检查与原子落盘共用事务回退，过期界面不能覆盖更新后的收藏或专注状态。 */
  saveWorkbench(input: WorkbenchSnapshot): WorkbenchSnapshot {
    const parsed = workbenchSaveSchema.parse(input);
    const revision = parsed.revision + 1;
    this.mutate(() => {
      if (this.workbench().revision !== parsed.revision) throw new Error('收藏配置已变化，请重新读取后重试');
      this.db.run('INSERT INTO workbench VALUES (1,?,?) ON CONFLICT(id) DO UPDATE SET revision=excluded.revision,data=excluded.data', [revision, JSON.stringify(parsed.document)]);
    });
    return { revision, document: parsed.document };
  }
  /** 保存工作台快照；失败不会留下待下次提交的内存修改。 */
  saveSettings(settings: AppSettings): void {
    // 新缩进字段缺项兼容旧调用；显式坏值先拒绝，不能进入事务或写盘。
    assertEditorIndentationWrite(settings);
    assertSqlKeywordCaseWrite(settings);
    assertSqlExpressionWidthWrite(settings);
    assertQueryLayoutWrite(settings);
    assertQueryFileSourceSettings(settings);
    assertObjectBrowserTabs(settings);
    assertQueryTabPinWrite(settings);
    if (settings.sidebarView !== undefined) sidebarViewSchema.parse(settings.sidebarView);
    if (settings.objectInformationWidth !== undefined) objectInformationWidthSchema.parse(settings.objectInformationWidth);
    // 直接存储入口同样拒绝非布尔值；未指定的旧调用仍兼容默认关闭。
    if (settings.dataTypeColors !== undefined && typeof settings.dataTypeColors !== 'boolean') throw new Error('类型颜色偏好必须是布尔值');
    // 兼容缺项的旧调用；显式字号不得越界或借字符串/小数绕过IPC。
    if (settings.editorFontSize !== undefined) assertEditorFontSize(settings.editorFontSize);
    // 只兼容缺项，显式非法换行值必须在任何持久化变更前拒绝。
    if (settings.editorWordWrap !== undefined) assertEditorWordWrap(settings.editorWordWrap);
    if (settings.editorSqlFolding !== undefined && typeof settings.editorSqlFolding !== 'boolean') throw Error('SQL 语句折叠必须是布尔值');
    if (settings.editorLineNumbers !== undefined && typeof settings.editorLineNumbers !== 'boolean') throw Error('SQL 编辑器行号设置必须是布尔值');
    if (settings.editorMatchBrackets !== undefined && typeof settings.editorMatchBrackets !== 'boolean') throw Error('SQL 编辑器匹配括号高亮设置必须是布尔值');
    if (settings.editorLocalReferences !== undefined && typeof settings.editorLocalReferences !== 'boolean') throw Error('SQL 局部引用高亮设置必须是布尔值');
    const previous = this.settings().tabs;
    this.mutate(() => {
      // 只删除可证明属于已移除文档的精确授权，损坏记录不猜测归属。
      for (const tab of previous) {
        let source: PrivateQueryFileSource | undefined;
        try { source = this.queryFileSource(tab.id); } catch { continue; }
        if (source && !settings.tabs.some(next => next.id === tab.id && next.kind === 'query' && next.connectionId === source!.connectionId)) this.db.run('DELETE FROM query_file_sources WHERE tab_id=? AND id=? AND revision=?', [tab.id, source.ref.id, source.ref.revision]);
      }
      const canonical = { ...settings, tabs: this.queryFileCanonicalTabs(settings.tabs) };
      this.db.run('INSERT INTO settings VALUES (1,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data', [JSON.stringify(canonical)]);
    });
    for (const tab of previous) {
      const next = settings.tabs.find(next => next.id === tab.id);
      if (!next || next.kind !== tab.kind || next.connectionId !== tab.connectionId) {
        // 文档令牌已经失效，关闭或重建后不再保留其重载世代，避免随历史标签累计。
        this.queryFileDocuments.delete(tab.id); this.queryFileReloadGenerations.delete(tab.id); continue;
      }
      // 成功的SQL/上下文/来源往返也推进重载世代；现有保存租约仍允许正文继续编辑。
      if (!next || next.sql !== tab.sql || next.connectionId !== tab.connectionId || next.database !== tab.database || JSON.stringify(next.databaseContext) !== JSON.stringify(tab.databaseContext) || !sameQueryFileSource(next.fileSourceBinding, tab.fileSourceBinding) || next.sourceBinding !== tab.sourceBinding) this.queryFileReloadGenerations.set(tab.id, (this.queryFileReloadGenerations.get(tab.id) ?? 0) + 1);
    }
  }
  /** 仅按本地私有表读取授权，坏记录只报错，不删除正文或猜测路径。 */
  queryFileSource(tabId: string): PrivateQueryFileSource | undefined {
    const statement = this.db.prepare('SELECT id,revision,data FROM query_file_sources WHERE tab_id=?');
    try {
      statement.bind([tabId]); if (!statement.step()) return undefined;
      const [id, revision, data] = statement.get();
      const source = privateQueryFileSourceSchema.parse(JSON.parse(String(data)));
      if (source.tabId !== tabId || source.ref.id !== id || source.ref.revision !== revision) throw Error('文件来源索引与正文不一致');
      return source;
    } catch { throw Error('私有文件来源损坏，查询正文保持，请明确另行处理来源'); }
    finally { statement.free(); }
  }
  /** 只供Main检查同文件另存冲突和预算，不进入公开配置接口。 */
  queryFileSourceRecords(): PrivateQueryFileSource[] {
    return this.db.exec('SELECT tab_id FROM query_file_sources')[0]?.values.map(([id]) => this.queryFileSource(String(id))!) ?? [];
  }
  /** 可选元数据缓存向后兼容schema9；首次显式读取从现有Main来源补齐，不探测任何SQL文件。 */
  private recentQueryFileRecords(): PrivateQueryRecentFile[] {
    const record = this.records<unknown>('SELECT data FROM query_file_recents WHERE id=1')[0];
    if (record !== undefined) return privateQueryRecentFilesSchema.parse(record);
    let entries: PrivateQueryRecentFile[] = [];
    for (const source of this.queryFileSourceRecords()) entries = rememberQueryFile(entries, source);
    return entries;
  }
  /** 只访问本地元数据；首次补齐会落盘固定ID，失败不交付临时ID，已有缓存再读取不写盘。 */
  queryRecentFiles(): PrivateQueryRecentFile[] {
    try {
      const entries = this.recentQueryFileRecords();
      if (!this.db.exec('SELECT id FROM query_file_recents WHERE id=1').length) this.mutate(() => this.db.run('INSERT INTO query_file_recents VALUES (1,?)', [JSON.stringify(entries)]));
      return entries;
    } catch { throw Error('最近SQL文件记录不可读取或初始化未保存，文件和草稿保持；可关闭后使用普通文件入口，并在本地配置恢复后重试最近列表'); }
  }
  /** 仅Main由不透明ID解析已保存路径，未知或已移除的ID不能推断为任意路径。 */
  queryRecentFile(id: string): PrivateQueryRecentFile | undefined { return this.queryRecentFiles().find(item => item.id === id); }
  /** 移除仅修改最近记录，不删除磁盘文件，也不释放任何当前标签的文件来源。 */
  forgetRecentFile(id: string): boolean {
    const entries = this.queryRecentFiles(), next = entries.filter(item => item.id !== id);
    if (next.length === entries.length) return false;
    this.mutate(() => this.db.run('INSERT INTO query_file_recents VALUES (1,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data', [JSON.stringify(next)]));
    return true;
  }
  /** settings展示仅由私有表投影引用，旧回包和renderer伪造引用不能覆盖权威修订。 */
  private queryFileCanonicalTabs(tabs: AppSettings['tabs']): AppSettings['tabs'] {
    return tabs.map(tab => {
      if (!tab || typeof tab !== 'object') return tab;
      const { fileSourceBinding: _untrusted, ...plain } = tab;
      if (tab.kind !== 'query') return plain;
      try {
        const source = this.queryFileSource(tab.id);
        if (!source || source.connectionId !== tab.connectionId) return plain;
        // 明确建立文件来源时原子切换主来源；旧本地查询条目本身不删除。
        const { sourceBinding: _localSource, ...fileTab } = plain; return { ...fileTab, fileSourceBinding: { ...source.ref } };
      }
      catch { return plain; }
    });
  }
  /** 文档代次不受正文输入影响；关闭后同tabId重新打开不能借用旧操作。 */
  queryFileDocument(tabId: string): { token: object; tab: AppSettings['tabs'][number]; generation?: number } {
    // 分块IO的每个await都核文档，但不能每次重解析最多20MiB正文；任何本地事务后失效重取。
    const tabs = (this.queryFileDocumentSnapshot ??= this.settings().tabs).filter(tab => tab.id === tabId);
    if (tabs.length !== 1 || tabs[0].kind !== 'query') throw Error('查询文档不存在或身份不唯一');
    let token = this.queryFileDocuments.get(tabId); if (!token) { token = {}; this.queryFileDocuments.set(tabId, token); }
    return { token, tab: { ...tabs[0] }, generation: this.queryFileReloadGenerations.get(tabId) ?? 0 };
  }
  /** 读取先核旧SQL；只有首次打开提供sql接管占位，重读只原子更新来源而保留原文。 */
  commitQueryFileSource(value: PrivateQueryFileSource, expected?: QueryFileSourceRef, opened?: { previousSql: string; sql?: string }): void {
    const source = privateQueryFileSourceSchema.parse(value), current = this.queryFileSource(source.tabId);
    if (!sameQueryFileSource(current?.ref, expected)) throw Error('文件来源修订已变化');
    const document = this.queryFileDocument(source.tabId);
    if (document.tab.connectionId !== source.connectionId || opened && (document.tab.sql ?? '') !== opened.previousSql) throw Error('查询文档已变化');
    if (!current && this.queryFileSourceRecords().length >= 100) throw Error('文件来源数量超过预算');
    this.mutate(() => {
      this.db.run('INSERT INTO query_file_sources VALUES (?,?,?,?) ON CONFLICT(tab_id) DO UPDATE SET id=excluded.id,revision=excluded.revision,data=excluded.data', [source.tabId, source.ref.id, source.ref.revision, JSON.stringify(source)]);
      const settings = this.settings();
      const openedSql = opened?.sql;
      if (openedSql !== undefined) settings.tabs = settings.tabs.map(tab => tab.id === source.tabId ? { ...tab, sql: openedSql } : tab);
      this.db.run('INSERT INTO settings VALUES (1,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data', [JSON.stringify(settings)]);
    });
    // 来源/settings的必需事务已成功落盘。可选历史在独立事务维护，不能回滚已确认的来源或改报文件失败。
    try {
      const previous = this.recentQueryFileRecords(), recent = rememberQueryFile(previous, source), payload = JSON.stringify(recent);
      // 同一路径/编码已置顶时不新增配置写盘；首次初始化即使内容相同仍须保存稳定ID。
      if (!this.db.exec('SELECT id FROM query_file_recents WHERE id=1').length || JSON.stringify(previous) !== payload) this.mutate(() => this.db.run('INSERT INTO query_file_recents VALUES (1,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data', [payload]));
    } catch {
      // 仅降级新增历史维护；坏记录或上次有效列表保持，显式进入最近列表时仍按其真实状态读取/报错。
      // 不重放文件写入，不自动清空坏缓存；上方必需事务的异常不在此catch范围内。
    }
  }
  /** 精确释放授权与settings引用，旧revision或未知归属均不删除后来来源。 */
  releaseQueryFileSource(tabId: string, ref: QueryFileSourceRef): boolean {
    queryFileSourceRefSchema.parse(ref);
    const current = this.queryFileSource(tabId); if (!current || !sameQueryFileSource(current.ref, ref)) return false;
    this.mutate(() => {
      this.db.run('DELETE FROM query_file_sources WHERE tab_id=? AND id=? AND revision=?', [tabId, ref.id, ref.revision]);
      const settings = this.settings();
      this.db.run('INSERT INTO settings VALUES (1,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data', [JSON.stringify(settings)]);
    });
    return true;
  }

  /** 关闭内存数据库并清除明文秘密，已成功保存的文件无需再次写入。 */
  close(): void { this.db.close(); this.volatileSecrets.clear(); }
}
