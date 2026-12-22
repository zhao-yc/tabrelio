import { postgresQueryRecordPageSchema } from '../../shared/postgresQueryRecord';
import { postgresQueryHasUniqueKeys, postgresQueryJoinTarget, postgresQueryRecordIdentity, postgresQueryRecordTable,
  postgresQueryRowSql, qualifiedQueryTable, resolvePostgresQueryRecord, verifyPostgresQueryRecord, type PostgresQueryRecordSource } from './queryRecord';
import { postgresResultOriginsSchema } from '../../shared/postgresResultOrigins';
import { postgresColumnReferences, readPostgresResultOrigins } from './resultOrigins';
import { postgresBatchSyncApplySchema, postgresBatchSyncPreviewSchema } from '../../shared/postgresBatchSync';
import { postgresBatchSyncSelectionStamp, preparePostgresBatchSync } from './batchSync';
import { batchSyncRequestStamp, captureBatchSyncSelection } from '../batchSyncRetainedSelection';
import { requireBatchSyncSelection, selectBatchSyncGroups } from '../../shared/dataCompareBatchSync';
import { dataSyncSqlReviewSchema } from '../../shared/dataSyncSqlReview';
import { dataSyncSqlReviewText } from '../../shared/dataSyncSqlReviewText';
import { postgresSequenceTargets, postgresSequenceVisibleSql, readPostgresSequence } from './sequence';
import { randomUUID } from 'node:crypto';
import { readPostgresFullColumnIndexFacts, readPostgresSqliteSnapshot } from './sqliteTransferSource';
import type { SqliteTransferDestination, SqliteTransferReadMode } from '../sqliteTransferSnapshot';
import { sqliteNetworkCompareProjectionSchema, sqliteNetworkLookupRange, sqliteNetworkResultRange, type SqliteNetworkCompareProjection, type SqliteNetworkSyncSource } from '../../shared/sqliteNetworkCompare';
import { compareSqliteSourceToNetwork, matchSqliteNetworkRows, postgresSqliteSyncCodec, type SqliteNetworkMatch } from '../sqliteNetworkSync';
import { postgresSqliteSourceSchema, type PostgresSqliteSource } from '../../shared/postgresSqliteTransfer';
import type {
  ConnectionProfile,
  DatabaseObject,
  PostgresConnectionProfile,
  QueryOutcome,
  QueryResult,
  TaskEvent,
} from '../../shared/contracts';
import { connectionTransportChanged } from '../../shared/connectionProfile';
import { catalogUnsignedInteger } from '../../shared/objectBrowser';
import type { TableElements } from '../../shared/tableElements';
import { queryFailureMessage } from '../../shared/queryFailure';
import type { QueryParameter } from '../../shared/queryParameters';
import { postgresParameterBindings } from './parameters';
import { postgresParameterBoundaryMatches, postgresParameterPlan, postgresQueryParameterSource } from '../../shared/postgresParameters';
import { PostgresNoticeCollector } from './notices';
import { readPostgresTransactionSettings, applyPostgresTransactionSettings } from './transactionSettings';
import { readPostgresSearchPath, applyPostgresSearchPath } from './searchPath';
import { readPostgresQueryTimeouts, applyPostgresQueryTimeouts } from './queryTimeouts';
import { canContinuePostgresQueryError, postgresErrorSourceRange, postgresQueryErrorMessage } from './queryContinue';
import { queryContinueOnErrorLimits, queryScriptReportSummary, truncateQueryScriptMessage, type QueryScriptReport } from '../../shared/queryContinueOnError';
import {
  firstPostgresStatement,
  currentPostgresStatement,
  postgresIdentifier,
  postgresRelationName,
  postgresSqlContentStart,
} from '../../shared/postgresSql';
import { PostgresConnection } from './connection';
import { readRelation, PostgresTableWorkspace, type PostgresTableImportRequest } from './tableWorkspace';
import { parsePostgresColumnStatements, PostgresCreateTableWorkspace, postgresCreateSchemas, validatePostgresDefaultPresets, type PostgresTableCopyControl } from './createTable';
import type { PostgresTableCopyApplyInput } from '../../shared/postgresTableCopy';
import { inspectPostgresViewQuery } from './viewQueryInspect';
import { describePostgresQueryBuilder, describePostgresQueryBuilderJoin, inspectPostgresQueryBuilder, postgresQueryBuilderCatalogue, readPostgresQueryBuilderJoinKeys } from './queryBuilder';
import { postgresQueryBuilderCatalogueSchema, postgresQueryBuilderDescribeJoinSchema, postgresQueryBuilderInspectSchema, postgresQueryBuilderJoinKeysSchema, postgresQueryBuilderTargetSchema } from '../../shared/postgresQueryBuilder';
import { postgresSchemaCatalog } from './schemaManage';
import { readPostgresStorage, readPostgresStorageDetail } from './storage';
import { postgresStorageDetailSchema, postgresStorageReadSchema } from '../../shared/postgresStorage';
import { postgresRelationMaintenanceCatalog } from './relationMaintenance';
import { postgresPartitionCatalog } from './partitionManage';
import { postgresExtensionCatalog } from './extensionManage';
import { postgresDatabaseCatalog } from './databaseManage';
import { readPostgresCompletion } from './completion';
import { readPostgresStructure } from './relationStructure';
import { readPostgresRoutine, readPostgresRoutineCatalog, readPostgresRoutineOwnerTargets } from './routine';
import { readPostgresDependencies, readPostgresRoutineDependencies } from './dependencies';
import { PostgresStructureEditWorkspace } from './structureEdit';
import { matchesPostgresColumnPlan, postgresColumnPlan, type PostgresColumnPreviewInput } from '../../shared/postgresColumnEdit';
import { matchesPostgresAddedLiteral, matchesPostgresExistingLiteral, postgresAddedLiteralColumns, postgresExistingLiteralCheck } from './columnEditDefaults';
import { matchesCreatedPostgresIndex, postgresIndexPlan, type PostgresIndexPreviewInput } from '../../shared/postgresIndexEdit';
import { matchesCreatedPostgresKey, postgresKeyPlan, type PostgresKeyPreviewInput } from '../../shared/postgresKeyEdit';
import { preparePostgresForeignEdit, readPostgresForeignTargets } from './foreignKeyEdit';
import type { PostgresForeignPreviewInput } from '../../shared/postgresForeignKeyEdit';
import { preparePostgresCheckEdit } from './checkEdit';
import type { PostgresCheckPreviewInput } from '../../shared/postgresCheckEdit';
import { exportPostgresTable, type PostgresTableExportRequest } from './tableExport';
import { exportPostgresWorkbook, type PostgresWorkbookExportRequest } from './workbookExport';
import { exportPostgresQuery, type PostgresQueryExportRequest } from './queryExport';
import { exportPostgresBackupSet, type PostgresBackupSetRequest } from './tableBackupSet';
import { readPostgresNativeBackupCatalogue } from './databaseBackupCatalogue';
import { exportPostgresDatabaseBackup, type PostgresDatabaseBackupRequest } from './databaseBackup';
import { PostgresArchiveRestoreCleanupError, withPostgresArchiveSql, type PostgresArchiveRestoreSource } from './customArchive';
import { readPostgresBackupCatalogue } from './tableBackup';
import { assertPostgresSqlFileSource, executePostgresSqlFile, postgresRestoreDatabaseCommand, readPostgresRestoreDatabaseOid,
  type PostgresSqlFileControl, type PostgresSqlFileSource } from './sqlFile';
import { postgresRestoreDatabaseName, type PostgresSqlFileResult } from '../../shared/postgresSqlFile';
import { readPostgresRestoreTarget, type PostgresRestoreTargetFacts } from './restoreTarget';
import type { PostgresCompletionInput, PostgresCompletionResult } from '../../shared/postgresCompletion';
import { parsePostgresAnalyze, parsePostgresExplain, postgresAnalyzeSql, postgresExplainSql } from '../../shared/postgresExplain';
import { canonicalizePostgresSqliteFloats, comparePostgresSnapshots, configurePostgresCompare, inPostgresCompareSnapshot, postgresSyncFieldLayout, readPostgresCompareTable,
  type PostgresSyncEvidence, type PostgresSyncRow } from './dataCompare';
import { selectDataSyncRows } from '../../shared/dataCompareSyncSelection';
import { captureDataCompareSelection, dataCompareSelectionStamp, restoreDataCompareSelection } from '../dataCompareSelectionEvidence';
import { postgresCompareKeyScope } from './compareKeys';
import { applyPostgresTransfer, preparePostgresTransfer, preparePostgresTransferBatch, stagePostgresTransfer } from './tableTransfer';
import { postgresTableTransferApplySchema, postgresTableTransferBatchApplySchema, postgresTableTransferBatchPreviewSchema,
  postgresTableTransferLimits, postgresTableTransferPreviewSchema, type PostgresTableTransferBatchPreview,
  type PostgresTableTransferPreview } from '../../shared/postgresTableTransfer';
import { applyPostgresStructureSync, commitPostgresStructureSync, finishPostgresStructurePair, preparePostgresStructureSync, readPostgresStructurePair } from './structureCompare';
import { comparePostgresViews, preparePostgresViewSync } from './viewCompare';
import { preparePostgresViewBatch } from './viewBatch';
import { postgresViewBatchApplySchema, postgresViewBatchPreviewSchema, postgresViewCompareSchema, postgresViewSyncApplySchema,
  postgresViewSyncPreviewSchema, type PostgresViewBatchPreview, type PostgresViewComparison, type PostgresViewSyncPreview } from '../../shared/postgresViewCompare';
import { preparePostgresStructureBatch } from './structureBatch';
import { postgresStructureBatchApplySchema, postgresStructureBatchPreviewSchema, postgresStructureCompareSchema, postgresStructureSyncApplySchema,
  postgresStructureSyncPreviewSchema, postgresStructureCompareZh, postgresStructureDependenciesSchema, type PostgresStructureBatchPreview, type PostgresStructureBatchPreviewInput,
  type PostgresStructureComparison, type PostgresStructureSyncPreview } from '../../shared/postgresStructureCompare';
import { postgresDataCompareLimits, postgresDataCompareSchema, postgresDataCompareZh,
  postgresDataSyncApplySchema, postgresDataSyncLimits, postgresDataSyncPreviewSchema, postgresDataSyncZh,
  type PostgresDataCompareEndpoint, type PostgresDataCompareInput, type PostgresDataSyncPreview } from '../../shared/postgresDataCompare';
import { explainLimits } from '../../shared/explain';
import { serverMonitorSignalSchema, validateServerMonitorInput, type ServerMonitorInput, type ServerMonitorSignalInput,
  type ServerMonitorSignalResult } from '../../shared/serverMonitor';
import { readPostgresRoles } from './roles';
import { PostgresRoleChanges } from './roleChanges';
import { PostgresObjectPrivilegeChanges } from './objectPrivileges';
import { PostgresRoleMembership } from './roleMembership';
import { postgresMembershipApplySchema, postgresMembershipPreviewSchema, postgresRoleCreateApplySchema, postgresRoleCreateDraftSchema, postgresRoleAttributesDraftSchema, postgresRoleRenameDraftSchema, postgresRolePasswordDraftSchema, postgresRolePasswordResetDraftSchema, postgresRolePasswordApplySchema, postgresRolesSchema, postgresColumnPrivilegeDraftSchema, postgresScopedPrivilegeDraftSchema, postgresTablePrivilegeDraftSchema } from '../../shared/postgresRoles';
import { readPostgresServerMonitor, signalPostgresMonitorTarget, type PostgresMonitorSignalTarget } from './serverMonitor';
import { StructureSearches } from '../structureSearch';
import { readPostgresStructureSearchPage } from './structureSearch';
import { readPostgresStructureCatalogue, readPostgresStructureDependencies, readPostgresStructureOccupants, readPostgresStructureSchemas } from './structureCatalogue';
import { preparePostgresSearchConnection, readPostgresDefinitionText, readPostgresQueryObjectDefinition } from './definitionSearch';
import { postgresQueryObjectDefinitionSchema, type PostgresQueryObjectDefinition } from '../../shared/postgresStructure';
import { postgresDefinitionReadSchema } from '../../shared/databaseSearch';
import { dataSearchInputSchema } from '../../shared/dataSearch';
import { dataSearchCatalogueSchema } from '../../shared/dataSearchCatalogue';
import { dataSearchRecordReadSchema } from '../../shared/dataSearchRecords';
import type { DataSearchTasks } from '../dataSearchTasks';
import type { DataSearchRecords } from '../dataSearchRecords';
import { postgresDataSearchSource, readPostgresDataSearchCatalogue, readPostgresDataSearchRecord, verifyPostgresSearchEdit } from './dataSearch';
interface Session {
  id: string;
  connectionId: string;
  managed: PostgresConnection;
  pending?: Promise<unknown>;
  completion?: Promise<unknown>;
  originsReading?: boolean;
  queryRecord?: PostgresQueryRecordSource;
  analysis?: { token: string; sql: string; sourceRange: NonNullable<QueryOutcome['analysisSourceRange']>; expiresAt: number };
  closing?: Promise<void>;
}
interface Task {
  id: string;
  session: Session;
  cancelled: boolean;
  sent: boolean;
  cancel?: Promise<void>;
  terminal: boolean;
}
interface SyncSnapshot {
  id: string; owner: string; revision: number; expires: number;
  source: PostgresDataCompareEndpoint; target: PostgresDataCompareEndpoint; evidence: PostgresSyncEvidence;
  selectionStamp: string;
  preview?: { report: PostgresDataSyncPreview; rows: PostgresSyncRow[] };
}
interface Lease {
  managed: PostgresConnection;
  done: Promise<void>;
  finish(): void;
  failed: boolean;
  protectedFromAbort: boolean;
}
interface TransferTask {
  connectionId: string;
  otherConnectionId?: string;
  cancelPending?: Promise<void>;
  cancelled: boolean;
  publishing: boolean;
  gracefulCancel?: boolean;
  commandActive?: boolean;
  connection?: PostgresConnection;
  done?: Promise<unknown>;
  processAbort?: () => void;
}
type Input = Record<string, any>;
type PairedTask = Pick<PostgresStructureBatchPreviewInput, 'source' | 'target' | 'taskId'>;
type TransferCounts = NonNullable<PostgresTableTransferPreview['merge']>['counts'];
type TableTransferPreviewRecord = {
  token: string; ids: readonly string[]; revision: number; pair: string; expires: number; stamp: string; rows: number; confirmation: string;
  counts?: TransferCounts; batchCounts?: (TransferCounts | undefined)[]; sourceVersion?: string; replacementStamp?: string;
};
/** PostgreSQL独立网络执行账本，共用utility隔离进程及TaskEvent，不进入mysql2或其SQL生成器。 */
export class PostgresEngine {
  private readonly completionReads = new Map<string, number>();
  private readonly creations = new PostgresCreateTableWorkspace();
  private readonly columnEdits = new PostgresStructureEditWorkspace('字段', async ({ output }, input: PostgresColumnPreviewInput, connection) => {
    const { connectionId, database, table, editStamp, changes } = input;
    const plan = postgresColumnPlan(output, { connectionId, database, table, editStamp, changes });
    const added = postgresAddedLiteralColumns(changes);
    const existingChecks = plan.verifiedDefaults.flatMap(field => field.value === null ? [] : [postgresExistingLiteralCheck(field.type, field.value)]);
    await validatePostgresDefaultPresets(connection, plan.presets);
    if (plan.usesGeneration) await parsePostgresColumnStatements(connection, plan.statements);
    return { ...plan, checks: [...plan.checks, ...existingChecks], protocol: plan.usesGeneration ? 'extended' : undefined,
      before: async current => {
        await validatePostgresDefaultPresets(current, plan.presets);
        if (added.some(field => field.type === 'double precision') || existingChecks.some(field => ['real', 'double precision'].includes(field.type)))
          await current.query('SET LOCAL extra_float_digits = 3', undefined, { rows: 0, bytes: 0 });
        if (added.some(field => field.type === 'bytea') || existingChecks.some(field => field.type === 'bytea'))
          await current.query("SET LOCAL bytea_output = 'hex'", undefined, { rows: 0, bytes: 0 });
      },
      verify: final => matchesPostgresColumnPlan(final.output.columns, plan.columns) &&
        added.every(field => matchesPostgresAddedLiteral(field, final.output.columns.find(column => column.name === field.name))) &&
        plan.verifiedDefaults.every(field => matchesPostgresExistingLiteral(field, final.output.columns.find(column => column.name === field.name))) };
  });
  private readonly indexEdits = new PostgresStructureEditWorkspace('索引', async ({ output, indexIds, oid }, input: PostgresIndexPreviewInput, connection) => {
    const { connectionId, database, table, editStamp, changes, fullColumnsOnly } = input;
    const plan = postgresIndexPlan(output, { connectionId, database, table, editStamp, changes });
    const drops = changes.flatMap(change => change.kind === 'drop' ? [change.from] : []);
    const creates = new Map(changes.flatMap(change => change.kind === 'create' ? [[change.name, change.unique] as const] : []));
    if (fullColumnsOnly && (output.kind !== 'r' || changes.some(change => change.kind === 'rename' || change.kind === 'create' &&
      (change.method !== 'btree' || change.include.length || change.keys.some(key => key.nulls !== 'default'))) ||
      drops.some(name => (creates.get(name) ?? false) !== output.indexes.find(index => index.name === name)?.unique)))
      throw Error('跨库索引同步仅允许全列 B-tree 索引，同名重建须保持唯一性，单独删除只支持普通索引');
    // 持有目标写锁后再次验证受保护属性及依赖。实际删除使用 RESTRICT。
    const checkDrops = fullColumnsOnly && drops.length ? async (current: PostgresConnection) => {
      const candidates = await readPostgresFullColumnIndexFacts(current, oid);
      if (drops.some(name => candidates.get(indexIds.get(name)!) !== true))
        throw Error('目标索引已变化或带有需要保留的属性，请重新比较');
    } : undefined;
    await checkDrops?.(connection);
    const originals = new Set(indexIds.values());
    return { ...plan, before: checkDrops, ...(output.kind === 'm' ? {
      // 同 schema DDL 只锁原物化视图及其结构，支持目录核对后的整批索引提交。
      materializedGuard: 'ALTER MATERIALIZED VIEW ' + plan.table + ' SET SCHEMA ' + postgresIdentifier(output.schema),
    } : {}), verify: final => final.output.indexes.length === plan.indexes.size && final.output.indexes.every(index => {
      const expected = plan.indexes.get(index.name);
      const oid = final.indexIds.get(index.name)!;
      // 同名替换和锁内名称重用都不能通过原索引身份核对。
      if (expected?.original) return oid === indexIds.get(expected.original.name);
      return !!expected?.created && !originals.has(oid) && matchesCreatedPostgresIndex(index, expected.created);
    }) };
  });
  private readonly keyEdits = new PostgresStructureEditWorkspace('键约束', ({ output, keyIds, indexIds }, input: PostgresKeyPreviewInput) => {
    const { connectionId, database, table, editStamp, changes } = input;
    const plan = postgresKeyPlan(output, { connectionId, database, table, editStamp, changes });
    const originalKeys = new Set(keyIds.values()), originalIndexes = new Set(indexIds.values());
    const backing = new Map(output.indexes.map(index => [index.constraint, indexIds.get(index.name)]));
    return { ...plan, verify: final => {
      const keys = final.output.constraints.filter(key => key.kind === 'p' || key.kind === 'u');
      const indexes = new Map(final.output.indexes.map(index => [index.constraint, index]));
      return keys.length === plan.keys.size &&
        final.output.columns.every(column => !plan.requiredNotNull.has(column.name) || !column.nullable) &&
        keys.every(key => {
          const expected = plan.keys.get(key.name), index = indexes.get(key.name);
          if (!expected || !index) return false;
          const oid = final.keyIds.get(key.name)!, indexOid = final.indexIds.get(index.name)!;
          // 重命名应保留原约束及其索引；同名新建必须使用新身份。
          if (expected.original) return oid === keyIds.get(expected.original.name) && indexOid === backing.get(expected.original.name);
          return !!expected.created && !originalKeys.has(oid) && !originalIndexes.has(indexOid) &&
            matchesCreatedPostgresKey(key, index, expected.created);
        });
    } };
  });
  private readonly foreignEdits = new PostgresStructureEditWorkspace<PostgresForeignPreviewInput>('外键', preparePostgresForeignEdit);
  private readonly checkEdits = new PostgresStructureEditWorkspace<PostgresCheckPreviewInput>('CHECK 约束', preparePostgresCheckEdit);
  private readonly tables = new PostgresTableWorkspace();
  private readonly roleMembership = new PostgresRoleMembership();
  private readonly roleChanges = new PostgresRoleChanges();
  private readonly objectPrivileges = new PostgresObjectPrivilegeChanges();
  private readonly profiles = new Map<string, PostgresConnectionProfile>();
  private readonly sessions = new Map<string, Session>();
  private readonly tasks = new Map<string, Task>();
  private syncSnapshot?: SyncSnapshot;
  private batchSync?: NonNullable<Awaited<ReturnType<typeof preparePostgresBatchSync>>> & {
    sourceId: string; target: Omit<PostgresDataCompareEndpoint, 'table'>; owner: string; revision: number; expires: number; requestStamp: string;
  };
  private readonly transfers = new Map<string, TransferTask>();
  private readonly tableTransferPreviews = new Map<string, TableTransferPreviewRecord>();
  private readonly structureSyncPreviews = new Map<string, {
    token: string; ids: readonly string[]; revision: number; pair: string; expires: number; stamp: string; confirmation: string;
  }>();
  private readonly completedTasks = new Set<string>();
  private readonly leases = new Set<Lease>();
  private readonly closing = new Set<string>();
  private stopping = false;
  constructor(private readonly emit: (event: TaskEvent) => void, private readonly structureSearches = new StructureSearches(),
    private readonly dataSearch?: { tasks: DataSearchTasks; records: DataSearchRecords }) {}
  ownsTask(id: string) {
    return this.tasks.has(id) || this.transfers.has(id) || this.completedTasks.has(id);
  }
  /** 只按Main注入的方言或已登记准确身份路由，不根据SQL文本猜驱动。 */
  accepts(input: Input): boolean {
    return (
      input.dialect === 'postgresql' ||
      [input.profile, input.sourceProfile, input.targetProfile].some((p) => p?.dialect === 'postgresql') ||
      [input.id, input.connectionId, input.source?.connectionId, input.target?.connectionId].some(
        (id) => [...this.transfers.values()].some(task => task.connectionId === id || (id !== undefined && task.otherConnectionId === id)) || this.profiles.has(id) || this.tables.connectionIds().includes(id) || this.creations.connectionIds().includes(id) || this.roleMembership.connectionIds().includes(id) || this.roleChanges.connectionIds().includes(id) || this.objectPrivileges.connectionIds().includes(id) ||
          this.columnEdits.connectionIds().includes(id) || this.indexEdits.connectionIds().includes(id) || this.keyEdits.connectionIds().includes(id) || this.foreignEdits.connectionIds().includes(id) || this.checkEdits.connectionIds().includes(id) || [...this.leases].some((l) => l.managed.profile.id === id),
      ) ||
      this.sessions.has(input.sessionId) ||
      this.ownsTask(input.taskId)
    );
  }
  private profile(id: string): PostgresConnectionProfile {
    const profile = this.profiles.get(id);
    if (!profile) throw Error('PostgreSQL连接尚未打开，请重新连接');
    return profile;
  }
  /** 在连接首个await前登记原资源；关闭失败保留账本，不能再次建连掩盖未收尾连接。 */
  private async use<T>(
    profile: PostgresConnectionProfile,
    database: string | undefined,
    action: (managed: PostgresConnection) => Promise<T>,
    retain = false,
    control = false,
    writing = false,
    registerOpening?: (managed: PostgresConnection) => void,
  ): Promise<T> {
    if (
      !control &&
      (this.stopping ||
        this.closing.has(profile.id) ||
        [...this.leases].some((l) => l.managed.profile.id === profile.id && l.failed))
    )
      throw Error('PostgreSQL连接正在关闭或仍有未确认资源');
    const managed = new PostgresConnection(profile, database || profile.database || 'postgres');
    let finish!: () => void;
    const lease: Lease = {
      managed,
      done: new Promise<void>((yes) => {
        finish = yes;
      }),
      finish: () => finish(),
      failed: false,
      protectedFromAbort: control || writing || !!registerOpening,
    };
    this.leases.add(lease);
    let kept = false;
    try {
      registerOpening?.(managed);
      await managed.open();
      if (!control && (this.stopping || this.closing.has(profile.id))) throw Error('PostgreSQL连接已取消');
      const result = await action(managed);
      kept = retain;
      return result;
    } catch (reason) {
      throw managed.error(reason);
    } finally {
      try {
        if (!kept) await managed.close();
        this.leases.delete(lease);
      } catch (reason) {
        lease.failed = true;
        throw managed.error(reason);
      } finally {
        lease.finish();
      }
    }
  }

  /** 跨引擎目标沿用 PostgreSQL 的物理连接账本，并响应主任务的取消信号。 */
  async useCrossTransferTarget<T>(profile: PostgresConnectionProfile, database: string, signal: AbortSignal | undefined,
    action: (connection: PostgresConnection) => Promise<T>): Promise<T> {
    let current: PostgresConnection | undefined;
    const abort = () => current?.abort();
    signal?.addEventListener('abort', abort, { once: true });
    try {
      return await this.use(profile, database, action, false, false, true, connection => {
        current = connection;
        if (signal?.aborted) abort();
      });
    } finally { signal?.removeEventListener('abort', abort); }
  }
  private async session<T>(id: string, action: (session: Session) => Promise<T>, managesCompletion = false, claimAnalysis = false): Promise<T> {
    const session = this.sessions.get(id);
    if (!session || session.managed.broken) throw Error('PostgreSQL会话已失效，请核对写入结果后重新连接');
    if (this.stopping || this.closing.has(session.connectionId) || session.pending || session.closing) {
      throw Error('PostgreSQL会话仍有在途操作或正在关闭');
    }
    if (!claimAnalysis) session.analysis = undefined;
    const pending = Promise.resolve().then(async () => {
      // 用户操作先占位，原目录读取真实收尾后才允许新的用户 SQL 上线。
      if (!managesCompletion && session.completion) await session.completion.catch(() => {});
      if (this.stopping || this.closing.has(session.connectionId) || session.closing || session.managed.broken)
        throw Error('PostgreSQL会话正在关闭或已失效');
      return action(session);
    });
    session.pending = pending;
    try {
      return await pending;
    } finally {
      if (session.pending === pending) session.pending = undefined;
    }
  }

  /** 关闭意图先阻止后继SQL，等待原操作和取消一起终结后再结束物理连接。 */
  private closeSession(session: Session): Promise<void> {
    if (session.closing) return session.closing;
    const close = Promise.resolve().then(async () => {
      const tasks = [...this.tasks.values()].filter(task => task.session === session && !task.terminal);
      await Promise.all(tasks.map(task => this.cancel(task)));
      await session.pending?.catch(() => {});
      await session.completion?.catch(() => {});
      await session.managed.close();
      this.sessions.delete(session.id);
    });
    session.closing = close;
    void close.catch(() => { if (session.closing === close) session.closing = undefined; });
    return close;
  }

  /** 原会话目录读取只在空闲时进入，失败事务和在途操作保持原样。 */
  private async readSessionCatalog<T>(input: { sessionId?: string; connectionId: string; database: string },
    read: (connection: PostgresConnection) => Promise<T>, defer: (reason: 'busy' | 'transaction') => T): Promise<T> {
    const session = this.sessions.get(input.sessionId!);
    if (!session || session.connectionId !== input.connectionId || session.managed.database !== input.database ||
        session.managed.broken || session.closing || this.stopping || this.closing.has(input.connectionId))
      throw Error('PostgreSQL目录读取的原会话已变化');
    const state = session.managed.state();
    if (session.pending || session.completion || !state.transactionKnown) return defer('busy');
    if (state.transactionOpen) return defer('transaction');
    const pending = Promise.resolve().then(() => read(session.managed));
    session.completion = pending;
    try {
      return await pending;
    } finally {
      if (session.completion === pending) session.completion = undefined;
    }
  }

  /** 结果取消使用独立同身份连接请求原backend，ACK之后仍等原查询ReadyForQuery；不取消后继查询。 */
  private cancel(task: Task): Promise<void> {
    if (task.terminal) return Promise.resolve();
    if (task.cancel) return task.cancel;
    task.cancelled = true;
    // 尚在等待补全的任务没有后端 SQL，取消只能撤销自己的投递。
    if (!task.sent) return Promise.resolve();
    task.cancel = this.cancelBackend(task.session.managed, () => !task.terminal);
    return task.cancel;
  }

  /** 同身份控制连接按 PID 和启动时间请求取消，结束或已替换的后端不再投递。 */
  private async cancelBackend(original: PostgresConnection, active: () => boolean): Promise<void> {
    const pid = original.processId, backendStart = original.backendStart;
    if (!pid || !backendStart) throw Error('PostgreSQL原backend身份未知，取消未投递');
    await this.use(original.profile, original.database, async managed => {
      if (!active() || original.broken) return;
      const result = await managed.query(
        'SELECT pg_catalog.pg_cancel_backend(pid) FROM pg_catalog.pg_stat_activity ' +
          'WHERE pid = $1 AND extract(epoch FROM backend_start)::text = $2',
        [pid, backendStart], { rows: 1, bytes: 1024 },
      );
      if (result.rows[0]?.c0 !== 't' && active()) throw Error('PostgreSQL原查询取消未确认');
    }, false, true);
  }

  /** 比较可能在服务端等锁，须向准确后端发送取消；文件任务保留原独占连接中止。 */
  private cancelTransfer(task: TransferTask): Promise<void> | undefined {
    if (task.publishing || task.cancelled) return task.cancelPending;
    task.cancelled = true;
    task.processAbort?.();
    const original = task.connection;
    if (!original) return;
    if (!task.otherConnectionId && !task.gracefulCancel) { original.abort(); return; }
    if (task.gracefulCancel && !task.commandActive) return;
    task.cancelPending = this.cancelBackend(original, () => task.connection === original && (!task.gracefulCancel || !!task.commandActive)).catch(reason => {
      original.abort();
      throw reason;
    });
    void task.cancelPending.catch(() => undefined);
    return task.cancelPending;
  }

  /** 复制在独占连接上执行。请求取消后先等信号投递收尾，再向原连接发送回滚。 */
  private async applyTrackedTableCreate(input: PostgresTableCopyApplyInput & { owner: string; connectionRevision: number },
    profile: PostgresConnectionProfile, kind: 'tableCopy' | 'stagedTable' | 'sqliteTable',
    source?: import('./sqliteImportSnapshot').PostgresSqliteImportSource) {
    const { taskId, database } = input;
    const label = kind === 'tableCopy' ? '表复制' : kind === 'sqliteTable' ? 'SQLite 新表传输' : '暂存建表';
    const cancelledMessage = '已取消 PostgreSQL ' + label;
    if (!taskId) return this.creations.apply(input, (action, writing) => this.use(profile, database, action, false, false, writing), kind);
    if (this.stopping || this.closing.has(profile.id) || this.ownsTask(taskId) || this.transfers.size >= 32)
      throw Error('PostgreSQL ' + label + '任务已存在、连接关闭中或已达并发上限');
    let opening: PostgresConnection | undefined, started = false;
    const task: TransferTask = { connectionId: profile.id, cancelled: false, publishing: false, gracefulCancel: true,
      processAbort: () => opening?.abort() };
    const check = () => { if (task.cancelled) throw Error(cancelledMessage); };
    const control: PostgresTableCopyControl = {
      cancelledMessage,
      check,
      beginCommit: () => {
        check();
        task.publishing = true;
        task.commandActive = false;
      },
      beforeRollback: async () => {
        const cancelled = task.cancelled;
        task.commandActive = false;
        await task.cancelPending?.catch(() => undefined);
        return cancelled;
      },
    };
    this.transfers.set(taskId, task);
    const done = this.creations.apply(input, (action, writing) => this.use(profile, database, managed => {
      opening = undefined;
      check();
      started = true;
      task.connection = managed;
      task.commandActive = true;
      return action(managed);
    }, false, false, writing, managed => { opening = managed; }), kind, control, source);
    task.done = done;
    try {
      const result = await done;
      if (!started && task.cancelled && result.outcome === 'notSent')
        return { ...result, cancelled: true as const, message: cancelledMessage };
      return result;
    } finally {
      this.transfers.delete(taskId);
      this.rememberCompleted(taskId);
    }
  }

  /** 短读独占连接。建连阶段中止原传输，读取阶段按原后端身份取消并等待原资源结束。 */
  private async monitor(input: ServerMonitorInput, profile: PostgresConnectionProfile) {
    validateServerMonitorInput(input);
    return this.trackedRead(input.taskId, profile, '监控', (read, check) =>
      read(undefined, managed => readPostgresServerMonitor(managed, input, check)));
  }

  private async trackedRead<T>(taskId: string, profile: PostgresConnectionProfile, label: string,
    operation: (read: <R>(database: string | undefined, action: (managed: PostgresConnection) => Promise<R>) => Promise<R>,
      check: () => void) => Promise<T>, acknowledged = false): Promise<T> {
    if (this.stopping || this.closing.has(profile.id) || this.ownsTask(taskId) || this.transfers.size >= 32)
      throw Error('PostgreSQL ' + label + '任务已存在、连接关闭中或已达并发上限');
    let opening: PostgresConnection | undefined, timedOut = false;
    const task: TransferTask = { connectionId: profile.id, cancelled: false, publishing: false, gracefulCancel: true,
      processAbort: () => {
        opening?.abort();
        if (acknowledged) this.dataSearch?.tasks.interrupt(taskId);
      } };
    const check = () => {
      if (timedOut) throw Error('PostgreSQL ' + label + '读取超时');
      if (task.cancelled) throw Error('PostgreSQL ' + label + '读取已取消');
    };
    this.transfers.set(taskId, task);
    // 数据搜索各语句及确认分别限时，多个批次不争用同一个目录短读期限。
    const timer = acknowledged ? undefined : setTimeout(() => { timedOut = true; this.cancelTransfer(task); }, 30_000);
    timer?.unref();
    const read = <R>(database: string | undefined, action: (managed: PostgresConnection) => Promise<R>) =>
      this.use(profile, database, async managed => {
        opening = undefined;
        check();
        task.connection = managed; task.commandActive = true;
        try { return await action(managed); }
        finally { task.commandActive = false; await task.cancelPending; }
      }, false, false, false, managed => { opening = managed; }).finally(() => { opening = undefined; task.connection = undefined; });
    const done = task.done = operation(read, check);
    try {
      this.emit({ taskId, status: 'running', progress: 0, message: '正在读取 PostgreSQL ' + label });
      const result = await done;
      check();
      this.emit({ taskId, status: 'completed', progress: 100, message: 'PostgreSQL ' + label + '读取完成' });
      return result;
    } catch (reason) {
      this.emit({ taskId, status: task.cancelled && !timedOut ? 'cancelled' : 'failed', progress: 0, message: 'PostgreSQL ' + label + '读取未完成' });
      throw reason;
    } finally {
      clearTimeout(timer);
      this.transfers.delete(taskId);
      this.rememberCompleted(taskId);
    }
  }

  /** 信号投递后保护原控制连接。晚到的取消或退出只能等待同一回执，不能重发。 */
  private async monitorSignal(input: ServerMonitorSignalInput, profile: PostgresConnectionProfile, target: PostgresMonitorSignalTarget) {
    if (this.stopping || this.closing.has(profile.id) || this.ownsTask(input.taskId) || this.transfers.size >= 32)
      throw Error('PostgreSQL 会话操作已存在、连接关闭中或已达并发上限');
    let control: PostgresConnection | undefined, receipt: ServerMonitorSignalResult | undefined;
    const task: TransferTask = { connectionId: profile.id, cancelled: false, publishing: false, processAbort: () => control?.abort() };
    this.transfers.set(input.taskId, task);
    const done = task.done = this.use(profile, undefined, async managed => {
      receipt = await signalPostgresMonitorTarget(managed, target, input.action, () => {
        if (task.cancelled || this.stopping || this.closing.has(profile.id)) throw Error('会话操作在发送信号前已取消');
        task.publishing = true;
      });
      return receipt;
    }, false, false, true, managed => { control = managed; });
    try {
      this.emit({ taskId: input.taskId, status: 'running', progress: 0, message: '正在复核 PostgreSQL 会话' });
      let result: ServerMonitorSignalResult;
      try { result = await done; }
      catch (reason) { if (!receipt) throw reason; result = { ...receipt, cleanupUnconfirmed: true }; }
      this.emit({ taskId: input.taskId, status: result.status === 'accepted' ? 'completed' : 'failed', progress: 100, message: 'PostgreSQL 会话操作已结算' });
      return result;
    } catch (reason) {
      this.emit({ taskId: input.taskId, status: task.cancelled ? 'cancelled' : 'failed', progress: 0, message: 'PostgreSQL 会话操作未完成' });
      throw reason;
    } finally {
      this.transfers.delete(input.taskId);
      this.rememberCompleted(input.taskId);
    }
  }

  /** 文件写入和取消使用独占连接，COMMIT 或回滚阶段不接受新的取消。 */
  private async runSqlFile(input: Input, profile: PostgresConnectionProfile): Promise<PostgresSqlFileResult> {
    if (this.stopping || this.closing.has(profile.id) || this.ownsTask(input.taskId) || this.transfers.size >= 32)
      throw Error('PostgreSQL 文件任务已存在、连接关闭中或已达并发上限');
    const target = input.newDatabase === undefined ? undefined : postgresRestoreDatabaseName.parse(input.newDatabase);
    const expected = input.restoreTarget as Pick<PostgresRestoreTargetFacts, 'stamp' | 'serverStamp'> | undefined;
    if (!expected) throw Error('缺少已核对的 PostgreSQL 恢复目标');
    const archive = input.archiveSource as PostgresArchiveRestoreSource | undefined;
    if (archive?.content === 'data' && target) throw Error('仅数据归档需要已有目标表结构');
    const task: TransferTask = { connectionId: profile.id, cancelled: false, publishing: false, gracefulCancel: true };
    this.transfers.set(input.taskId, task);
    let receipt: PostgresSqlFileResult | undefined;
    let archiveWarning: string | undefined, preparationDetail: string | undefined;
    let databaseCreation: PostgresSqlFileResult['databaseCreation'], sqlState: string | undefined, started = false;
    let setupFailure: NonNullable<PostgresSqlFileResult['failure']>['reason'] = 'connection';
    const control: PostgresSqlFileControl = {
      check: () => { if (task.cancelled) throw Error('PostgreSQL 文件执行已取消'); },
      cancelled: () => task.cancelled,
      active: value => { task.commandActive = value; },
      protect: () => { task.publishing = true; },
      settleCancel: async () => { await task.cancelPending?.catch(() => undefined); },
      progress: statements => this.emit({ taskId: input.taskId, status: 'running', progress: 50,
        message: 'PostgreSQL 文件已读取并执行 ' + statements + ' 条语句' }),
    };
    const restore = async (source: PostgresSqlFileSource) => {
      let newOid: string | undefined;
      if (target) {
        setupFailure = 'file';
        await assertPostgresSqlFileSource(source);
        control.check();
        setupFailure = 'create-database';
        newOid = await this.use(profile, input.database, async connection => {
          const actual = await readPostgresRestoreTarget(connection, input.database, target);
          if (actual.stamp !== expected.stamp || actual.preview.issue) {
            setupFailure = actual.stamp === expected.stamp && actual.preview.issue === 'database-exists' ? 'database-exists' : 'target-changed';
            throw Error('PostgreSQL 恢复目标已变化');
          }
          const sql = await postgresRestoreDatabaseCommand(connection, target);
          // CREATE DATABASE 必须独立提交，发出后单独记录状态，文件事务失败也不删除数据库。
          setupFailure = 'file';
          await assertPostgresSqlFileSource(source);
          control.check();
          setupFailure = 'create-database';
          task.connection = connection;
          control.active(true);
          databaseCreation = 'unknown';
          try {
            const created = await connection.query(sql, undefined, { rows: 0, bytes: 0 }, undefined, 'extended');
            // pg 的 command 为标签首词。扩展协议只执行上面生成的一条 CREATE DATABASE。
            if (created.postgresCommand !== 'CREATE' ||
                !connection.state().transactionKnown || connection.state().transactionOpen)
              throw Error('PostgreSQL 未确认创建数据库');
            databaseCreation = 'created';
          } catch (reason) {
            sqlState = (reason as { postgresSqlState?: string } | undefined)?.postgresSqlState;
            if (sqlState && connection.state().transactionKnown && !connection.state().transactionOpen) {
              databaseCreation = 'refused';
              if (sqlState === '42P04') setupFailure = 'database-exists';
            }
            throw reason;
          } finally {
            control.active(false);
            await control.settleCancel();
            task.connection = undefined;
          }
          control.check();
          setupFailure = 'connection';
          return readPostgresRestoreDatabaseOid(connection, target);
        }, false, false, true);
        control.check();
      }
      setupFailure = 'connection';
      return this.use(profile, target ?? input.database, async connection => {
        const actual = await readPostgresRestoreTarget(connection, target ?? input.database);
        const matches = target ? actual.serverStamp === expected.serverStamp && actual.databaseOid === newOid && actual.ownedByRole :
          actual.stamp === expected.stamp;
        if (!matches || actual.preview.issue) {
          setupFailure = 'target-changed';
          throw Error('PostgreSQL 恢复目标已变化');
        }
        control.check();
        task.connection = connection;
        started = true;
        receipt = await executePostgresSqlFile(connection, source, control);
        return receipt;
      }, false, false, true);
    };
    const prepareAndRestore = async (archiveSource: PostgresArchiveRestoreSource) => {
      const controller = new AbortController();
      task.processAbort = () => controller.abort(Error('PostgreSQL 归档恢复已取消'));
      setupFailure = 'archive';
      this.emit({ taskId: input.taskId, status: 'running', progress: 10, message: '正在离线准备 PostgreSQL 归档恢复' });
      try {
        return await withPostgresArchiveSql(archiveSource, controller.signal, control.check, async (source, warning) => {
          task.processAbort = undefined;
          archiveWarning = warning;
          return restore(source);
        });
      } catch (reason) {
        if (setupFailure === 'archive' && reason instanceof Error)
          preparationDetail = reason.message.slice(0, 2048);
        throw reason;
      }
    };
    const operation = archive ? prepareAndRestore(archive) : restore(input.source as PostgresSqlFileSource);
    const done = task.done = operation.catch((reason): PostgresSqlFileResult => receipt ? { ...receipt, cleanupWarning: true } : {
      outcome: started ? 'unknown' : 'not-started', completed: 0, cancelled: task.cancelled,
      failure: { reason: task.cancelled ? 'cancelled' : setupFailure, ...(sqlState ? { sqlState } : {}),
        ...(!task.cancelled && preparationDetail ? { detail: preparationDetail } : {}) },
      ...(reason instanceof PostgresArchiveRestoreCleanupError ? { cleanupWarning: true } : {}),
    });
    try {
      const result = await done;
      const status = result.outcome === 'committed' ? 'completed' :
        result.cancelled && result.outcome !== 'unknown' && databaseCreation !== 'unknown' ? 'cancelled' : 'failed';
      this.emit({ taskId: input.taskId, status, progress: status === 'completed' ? 100 : 0, message: 'PostgreSQL 文件执行已结算' });
      return { ...result, ...(databaseCreation ? { databaseCreation } : {}), ...(archiveWarning ? { archiveWarning } : {}) };
    } finally {
      this.transfers.delete(input.taskId);
      this.rememberCompleted(input.taskId);
    }
  }

  /** 只保留终态任务编号，避免迟到的取消被分发给其他驱动。 */
  private rememberCompleted(taskId: string) {
    this.completedTasks.add(taskId);
    if (this.completedTasks.size > 8192) {
      const oldest = this.completedTasks.values().next().value;
      if (oldest !== undefined) this.completedTasks.delete(oldest);
    }
  }

  private postgresPairProfiles(raw: Input, draft: PairedTask, label: string) {
    const left = raw.sourceProfile as PostgresConnectionProfile, right = raw.targetProfile as PostgresConnectionProfile;
    if (left?.dialect !== 'postgresql' || right?.dialect !== 'postgresql' || left.id !== draft.source.connectionId || right.id !== draft.target.connectionId ||
        typeof raw.owner !== 'string' || !Number.isSafeInteger(raw.connectionRevision)) throw Error(label + '需要两条可信的 PostgreSQL 连接');
    if (this.stopping || this.closing.has(left.id) || this.closing.has(right.id) || this.ownsTask(draft.taskId) || this.transfers.size >= 32)
      throw Error(label + '任务繁忙或编号重复');
    return [left, right] as const;
  }

  /** 两条独占连接共担超时，取消只作用于原任务。提交回执优先于连接收尾。 */
  private async withPostgresPair<T>(draft: PairedTask, [left, right]: readonly [PostgresConnectionProfile, PostgresConnectionProfile],
    label: string, writing: boolean,
    run: (source: PostgresConnection, target: PostgresConnection, check: () => void, committing: () => void,
      remember: (value: import('../../shared/postgresTable').PostgresTableOutcome) => import('../../shared/postgresTable').PostgresTableOutcome) => Promise<T>) {
    const connections = new Set<PostgresConnection>();
    const task: TransferTask = { connectionId: left.id, otherConnectionId: right.id, cancelled: false, publishing: false,
      processAbort: () => connections.forEach(connection => connection.abort()) };
    this.transfers.set(draft.taskId, task);
    let timedOut = false, result: import('../../shared/postgresTable').PostgresTableOutcome | undefined;
    const cancelMessage = () => label + (timedOut ? '超时' : '已取消');
    const check = () => { if (task.cancelled) throw Error(cancelMessage()); };
    const open = <R>(profile: PostgresConnectionProfile, database: string, action: (managed: PostgresConnection) => Promise<R>) =>
      this.use(profile, database, action, false, false, writing, managed => connections.add(managed));
    const timer = setTimeout(() => { timedOut = true; this.cancelTransfer(task); }, postgresTableTransferLimits.timeoutMs);
    timer.unref();
    const done = open(left, draft.source.database, source => {
      check();
      return open(right, draft.target.database, async target => {
        check();
        return run(source, target, check, () => { task.publishing = true; }, value => { result = value; return value; });
      });
    });
    task.done = done;
    try { return await done; }
    catch (reason) {
      if (result) return { ...result, message: result.message + '，连接收尾尚需核对' };
      if (writing && !task.publishing) return { outcome: 'notSent' as const, affected: 0, message: task.cancelled
        ? cancelMessage() + '，目标事务未提交'
        : '目标事务未提交。' + (reason instanceof Error ? reason.message : String(reason)),
      ...(task.cancelled && !timedOut && { cancelled: true as const }) };
      check();
      throw reason;
    } finally {
      clearTimeout(timer);
      this.transfers.delete(draft.taskId);
      this.rememberCompleted(draft.taskId);
    }
  }

  private rememberTransferPreview(owner: string, evidence: Omit<TableTransferPreviewRecord, 'token' | 'expires'>) {
    if (this.tableTransferPreviews.size >= 32 && !this.tableTransferPreviews.has(owner)) throw Error('PostgreSQL 数据传输预览过多，请稍后重试');
    const token = randomUUID();
    this.tableTransferPreviews.set(owner, { ...evidence, token, expires: Date.now() + postgresTableTransferLimits.lifetimeMs });
    setTimeout(() => { if (this.tableTransferPreviews.get(owner)?.token === token) this.tableTransferPreviews.delete(owner); },
      postgresTableTransferLimits.lifetimeMs).unref();
    return token;
  }

  /** 传输的预览只允许原文档凭一次性令牌提交到同一目标。 */
  private async transferTable(raw: Input, writing: boolean): Promise<PostgresTableTransferPreview | import('../../shared/postgresTableTransfer').PostgresTableTransferOutcome> {
    const request = { source: raw.source, target: raw.target, taskId: raw.taskId, mode: raw.mode, mapping: raw.mapping,
      sourceFilter: raw.sourceFilter, replacement: raw.replacement, tablePairs: raw.tablePairs, parentPairs: raw.parentPairs };
    const draft = writing ? postgresTableTransferApplySchema.parse({ ...request, token: raw.token, confirmation: raw.confirmation })
      : postgresTableTransferPreviewSchema.parse(request);
    const profiles = this.postgresPairProfiles(raw, draft, 'PostgreSQL 数据传输');
    const pair = JSON.stringify([draft.source, draft.target, draft.mode ?? 'append', draft.mapping, draft.sourceFilter, draft.replacement,
      draft.tablePairs, draft.parentPairs]);
    const previous = this.tableTransferPreviews.get(raw.owner);
    if (writing && (!previous || previous.token !== raw.token || previous.revision !== raw.connectionRevision ||
        previous.pair !== pair || previous.confirmation !== raw.confirmation || previous.expires <= Date.now()))
      return { outcome: 'notSent', affected: 0, message: 'PostgreSQL 数据传输预览已失效，请重新预览' };
    this.tableTransferPreviews.delete(raw.owner);
    const [left, right] = profiles;
    return this.withPostgresPair(draft, profiles, 'PostgreSQL 数据传输', writing, async (source, target, check, committing, remember) => {
      const plan = await preparePostgresTransfer(source, target, draft, check, writing);
      if (!writing) {
        const counts = plan.merge ? await stagePostgresTransfer(source, target, plan, check) : undefined;
        const token = this.rememberTransferPreview(raw.owner, { ids: [left.id, right.id], revision: raw.connectionRevision, pair,
          stamp: plan.stamp, rows: plan.rows, confirmation: plan.confirmation, counts,
          sourceVersion: plan.sourceVersion, replacementStamp: plan.replacement?.stamp });
        return { token, rows: plan.rows, columns: plan.columns, confirmation: plan.confirmation, sql: plan.sql,
          ...(plan.merge && counts ? { merge: { key: plan.merge.name, columns: plan.merge.keys, counts } } : {}),
          ...(plan.replacement ? { replacement: { deleted: plan.replacement.deleted } } : {}) };
      }
      if (plan.stamp !== previous!.stamp || plan.rows !== previous!.rows) throw Error('来源行数或表结构已变化，请重新预览');
      if (plan.sourceVersion !== previous!.sourceVersion) throw Error('来源记录已变化，请重新预览');
      if (plan.replacement?.stamp !== previous!.replacementStamp) throw Error('待替换的目标记录已变化，请重新预览');
      return remember(await applyPostgresTransfer(source, target, plan, previous!.counts, check, committing));
    });
  }

  private async transferTableBatch(raw: Input, writing: boolean): Promise<PostgresTableTransferBatchPreview | import('../../shared/postgresTableTransfer').PostgresTableTransferOutcome> {
    const request = { source: raw.source, target: raw.target, taskId: raw.taskId, mode: raw.mode, tables: raw.tables,
      tablePairs: raw.tablePairs, parentPairs: raw.parentPairs, views: raw.views, viewReferencePairs: raw.viewReferencePairs };
    const draft = writing ? postgresTableTransferBatchApplySchema.parse({ ...request, token: raw.token, confirmation: raw.confirmation })
      : postgresTableTransferBatchPreviewSchema.parse(request);
    const label = 'PostgreSQL 批量数据传输', profiles = this.postgresPairProfiles(raw, draft, label);
    const pair = JSON.stringify([label, draft.source, draft.target, draft.mode, draft.tables, draft.tablePairs, draft.parentPairs, draft.views, draft.viewReferencePairs]);
    const previous = this.tableTransferPreviews.get(raw.owner);
    if (writing && (!previous || previous.token !== raw.token || previous.revision !== raw.connectionRevision ||
        previous.pair !== pair || previous.confirmation !== raw.confirmation || previous.expires <= Date.now()))
      return { outcome: 'notSent', affected: 0, message: 'PostgreSQL 批量传输预览已失效，请重新预览' };
    this.tableTransferPreviews.delete(raw.owner);
    return this.withPostgresPair(draft, profiles, label, writing, async (source, target, check, committing, remember) => {
      const plan = await preparePostgresTransferBatch(source, target, draft, check, writing);
      if (writing) {
        if (plan.stamp !== previous!.stamp) throw Error('批内两端定义或记录范围已变化，请重新预览');
        return remember(await plan.apply(committing, previous!.batchCounts));
      }
      await finishPostgresStructurePair(source, target);
      check();
      const confirmation = draft.target.database;
      const token = this.rememberTransferPreview(raw.owner, { ids: profiles.map(profile => profile.id), revision: raw.connectionRevision, pair,
        stamp: plan.stamp, rows: plan.rows, confirmation, batchCounts: plan.tables.map(table => table.merge?.counts) });
      return { token, confirmation, tables: plan.tables, ...(plan.views ? { views: plan.views } : {}),
        ...(plan.deleteOrder ? { deleteOrder: plan.deleteOrder } : {}), ...(plan.cycles ? { cycles: plan.cycles } : {}), sql: plan.sql };
    });
  }

  private rememberStructurePreview(owner: string, revision: number, profiles: readonly PostgresConnectionProfile[], pair: string,
    stamp: string, confirmation: string) {
    if (this.structureSyncPreviews.size >= 32 && !this.structureSyncPreviews.has(owner)) throw Error('PostgreSQL 结构同步预览过多，请稍后重试');
    const token = randomUUID();
    this.structureSyncPreviews.set(owner, { token, ids: profiles.map(profile => profile.id), revision,
      expires: Date.now() + postgresTableTransferLimits.lifetimeMs, pair, stamp, confirmation });
    setTimeout(() => { if (this.structureSyncPreviews.get(owner)?.token === token) this.structureSyncPreviews.delete(owner); },
      postgresTableTransferLimits.lifetimeMs).unref();
    return token;
  }

  /** 所选差异及两端目录摘要共同绑定一次性同步预览。 */
  private async compareStructure(raw: Input, operation: 'read' | 'preview' | 'apply'):
    Promise<PostgresStructureComparison | PostgresStructureSyncPreview | import('../../shared/postgresTable').PostgresTableOutcome> {
    const request = { source: raw.source, target: raw.target, taskId: raw.taskId, tablePairs: raw.tablePairs };
    const selected = { ...request, comparison: raw.comparison, selected: raw.selected, columnPairs: raw.columnPairs };
    const writing = operation === 'apply';
    const sync = writing ? postgresStructureSyncApplySchema.parse({ ...selected, token: raw.token, confirmation: raw.confirmation })
      : operation === 'preview' ? postgresStructureSyncPreviewSchema.parse(selected) : undefined;
    const draft = sync ?? postgresStructureCompareSchema.parse({ ...request, createTablePairs: raw.createTablePairs });
    const profiles = this.postgresPairProfiles(raw, draft, 'PostgreSQL 结构同步');
    const pair = JSON.stringify([draft.source, draft.target, draft.tablePairs, sync?.comparison, sync?.selected, sync?.columnPairs]);
    const owner = raw.owner as string, previous = this.structureSyncPreviews.get(owner);
    if (writing && (!previous || previous.token !== raw.token || previous.revision !== raw.connectionRevision ||
        previous.pair !== pair || previous.confirmation !== raw.confirmation || previous.expires <= Date.now()))
      return { outcome: 'notSent', affected: 0, message: 'PostgreSQL 结构同步预览已失效，请重新预览' };
    this.structureSyncPreviews.delete(owner);
    return this.withPostgresPair(draft, profiles, 'PostgreSQL 结构同步', writing, async (source, target, check, committing, remember) => {
      const snapshots = await readPostgresStructurePair(source, target, draft, writing, check);
      if (!sync) {
        await finishPostgresStructurePair(source, target);
        check();
        return snapshots.report;
      }
      if (snapshots.report.stamp !== sync.comparison) throw Error(postgresStructureCompareZh.stale);
      const plan = await preparePostgresStructureSync(source, target, { ...snapshots, columnPairs: sync.columnPairs }, sync.selected, check);
      if (writing) {
        if (previous!.stamp !== plan.stamp) throw Error(postgresStructureCompareZh.stale);
        return remember(await applyPostgresStructureSync(source, target, plan, sync.selected.length, check, committing));
      }
      await finishPostgresStructurePair(source, target);
      check();
      const confirmation = draft.target.database + '.' + snapshots.right.sql;
      const token = this.rememberStructurePreview(owner, raw.connectionRevision, profiles, pair, plan.stamp, confirmation);
      return { token, confirmation, statements: plan.statements, checkedColumns: plan.checkedColumns,
        generationEdits: plan.generationEdits, columnDrops: plan.columnDrops };
    });
  }

  private async syncStructureBatch(raw: Input, writing: boolean): Promise<PostgresStructureBatchPreview | import('../../shared/postgresTable').PostgresTableOutcome> {
    const request = { source: raw.source, target: raw.target, taskId: raw.taskId, tables: raw.tables, tablePairs: raw.tablePairs,
      createTables: raw.createTables, views: raw.views, viewPairs: raw.viewPairs };
    const draft = writing ? postgresStructureBatchApplySchema.parse({ ...request, token: raw.token, confirmation: raw.confirmation })
      : postgresStructureBatchPreviewSchema.parse(request);
    const profiles = this.postgresPairProfiles(raw, draft, 'PostgreSQL 批量结构同步');
    const owner = raw.owner as string, previous = this.structureSyncPreviews.get(owner);
    const pair = JSON.stringify([draft.source, draft.target, draft.tablePairs, draft.tables, draft.createTables, draft.views, draft.viewPairs]);
    if (writing && (!previous || previous.token !== raw.token || previous.revision !== raw.connectionRevision || previous.pair !== pair ||
        previous.confirmation !== raw.confirmation || previous.expires <= Date.now()))
      return { outcome: 'notSent', affected: 0, message: 'PostgreSQL 批量结构同步预览已失效，请重新预览' };
    this.structureSyncPreviews.delete(owner);
    return this.withPostgresPair(draft, profiles, 'PostgreSQL 批量结构同步', writing, async (source, target, check, committing, remember) => {
      const plan = await preparePostgresStructureBatch(source, target, draft, writing, check);
      if (writing) {
        if (previous!.stamp !== plan.stamp) throw Error(postgresStructureCompareZh.stale);
        return remember(await plan.apply(committing));
      }
      await finishPostgresStructurePair(source, target);
      check();
      const confirmation = draft.target.database;
      const token = this.rememberStructurePreview(owner, raw.connectionRevision, profiles, pair, plan.stamp, confirmation);
      return { token, confirmation, statements: plan.statements, tables: plan.tables,
        ...(plan.createTables.length ? { createTables: plan.createTables } : {}), ...(plan.partitionCopies.length ? { partitionCopies: plan.partitionCopies } : {}),
        ...(plan.views.length ? { views: plan.views } : {}) };
    });
  }

  private async compareView(raw: Input, operation: 'read' | 'preview' | 'apply'):
    Promise<PostgresViewComparison | PostgresViewSyncPreview | import('../../shared/postgresTable').PostgresTableOutcome> {
    const request = { source: raw.source, target: raw.target, taskId: raw.taskId, create: raw.create };
    const selection = { ...request, comparison: raw.comparison, selected: raw.selected };
    const writing = operation === 'apply';
    const sync = writing ? postgresViewSyncApplySchema.parse({ ...selection, token: raw.token, confirmation: raw.confirmation }) :
      operation === 'preview' ? postgresViewSyncPreviewSchema.parse(selection) : undefined;
    const draft = sync ?? postgresViewCompareSchema.parse(request);
    const label = 'PostgreSQL 视图结构同步', profiles = this.postgresPairProfiles(raw, draft, label);
    const pair = JSON.stringify([label, draft.source, draft.target, draft.create, sync?.comparison, sync?.selected]);
    const owner = raw.owner as string, previous = this.structureSyncPreviews.get(owner);
    if (writing && (!previous || previous.token !== raw.token || previous.revision !== raw.connectionRevision ||
        previous.pair !== pair || previous.confirmation !== raw.confirmation || previous.expires <= Date.now()))
      return { outcome: 'notSent', affected: 0, message: '视图同步预览已失效，请重新比较' };
    this.structureSyncPreviews.delete(owner);
    return this.withPostgresPair(draft, profiles, label, writing, async (source, target, check, committing, remember) => {
      const snapshots = await comparePostgresViews(source, target, draft, writing, check);
      if (!sync) {
        await finishPostgresStructurePair(source, target);
        check();
        return snapshots.report;
      }
      if (sync.comparison !== snapshots.report.stamp) throw Error('视图结构已变化，请重新比较');
      const plan = await preparePostgresViewSync(target, draft.target.table, snapshots, sync.selected, check);
      if (writing) {
        if (plan.stamp !== previous!.stamp) throw Error('视图结构或依赖已变化，请重新预览');
        await plan.apply();
        return remember(await commitPostgresStructureSync(source, target, sync.selected.length, check, committing));
      }
      await finishPostgresStructurePair(source, target);
      check();
      const confirmation = draft.target.database + '.' + draft.target.table;
      const token = this.rememberStructurePreview(owner, raw.connectionRevision, profiles, pair, plan.stamp, confirmation);
      return { token, confirmation, sql: plan.sql };
    });
  }

  private async createViewBatch(raw: Input, writing: boolean): Promise<PostgresViewBatchPreview | import('../../shared/postgresTable').PostgresTableOutcome> {
    const request = { source: raw.source, target: raw.target, taskId: raw.taskId, views: raw.views };
    const draft = writing ? postgresViewBatchApplySchema.parse({ ...request, token: raw.token, confirmation: raw.confirmation }) :
      postgresViewBatchPreviewSchema.parse(request);
    const label = 'PostgreSQL 批量补建视图', profiles = this.postgresPairProfiles(raw, draft, label);
    const pair = JSON.stringify([label, draft.source, draft.target, draft.views]);
    const owner = raw.owner as string, previous = this.structureSyncPreviews.get(owner);
    if (writing && (!previous || previous.token !== raw.token || previous.revision !== raw.connectionRevision ||
        previous.pair !== pair || previous.confirmation !== raw.confirmation || previous.expires <= Date.now()))
      return { outcome: 'notSent', affected: 0, message: '批量视图预览已失效，请重新预览' };
    this.structureSyncPreviews.delete(owner);
    return this.withPostgresPair(draft, profiles, label, writing, async (source, target, check, committing, remember) => {
      const plan = await preparePostgresViewBatch(source, target, draft, writing, check);
      if (writing) {
        if (plan.stamp !== previous!.stamp) throw Error('视图、目标 schema 或依赖已变化，请重新预览');
        await plan.apply();
        return remember(await commitPostgresStructureSync(source, target, draft.views.length, check, committing));
      }
      await finishPostgresStructurePair(source, target);
      check();
      const confirmation = draft.target.database;
      const token = this.rememberStructurePreview(owner, raw.connectionRevision, profiles, pair, plan.stamp, confirmation);
      return { token, confirmation, views: plan.views, sql: plan.sql };
    });
  }

  /** 同一任务的所有表对复用两侧快照，取消只投递到当前执行语句的独占连接。 */
  private async withCompareTask<T>(taskId: string, left: PostgresConnectionProfile, right: PostgresConnectionProfile,
    scope: { source: { database: string }; target: { database: string } },
    run: (compare: (input: Pick<import('../../shared/postgresDataCompare').PostgresDataCompareInput, 'source' | 'target' | 'filter' | 'mapping' | 'transferScope'>,
      capture: boolean) => Promise<{ report: import('../../shared/postgresDataCompare').PostgresDataCompareOutput; evidence?: PostgresSyncEvidence }>,
    readTarget: <V>(read: (connection: PostgresConnection, check: () => void) => Promise<V>) => Promise<V>) => Promise<T>): Promise<T> {
    if (this.stopping || this.closing.has(left.id) || this.closing.has(right.id) || this.ownsTask(taskId) || this.transfers.size >= 32)
      throw Error('PostgreSQL 比较任务已存在、连接关闭中或已达并发上限');
    this.syncSnapshot = undefined;
    this.batchSync = undefined;
    const task: TransferTask = { connectionId: left.id, otherConnectionId: right.id, cancelled: false, publishing: false };
    let timedOut = false;
    const text = postgresDataCompareZh;
    const check = () => {
      if (timedOut) throw Error(text.timeout);
      if (task.cancelled || this.stopping || this.closing.has(left.id) || this.closing.has(right.id)) throw Error(text.cancelled);
    };
    // 跨库筛选会同时保留两个快照，每次只向当前执行语句的准确后端发取消。
    const onConnection = async <T>(managed: PostgresConnection, read: () => Promise<T>) => {
      check();
      const previous = task.connection;
      task.connection = managed;
      try { return await read(); }
      finally {
        try { await task.cancelPending; }
        finally { task.connection = previous; }
      }
    };
    const open = async <T>(profile: PostgresConnectionProfile, database: string, read: (managed: PostgresConnection) => Promise<T>) => {
      check();
      const idle = task.connection;
      task.connection = undefined;
      try {
        return await this.use(profile, database, managed => onConnection(managed,
          () => inPostgresCompareSnapshot(managed, () => read(managed), check)));
      } finally { task.connection = idle; }
    };
    this.transfers.set(taskId, task);
    const timer = setTimeout(() => { timedOut = true; this.cancelTransfer(task); }, postgresDataCompareLimits.timeoutMs);
    timer.unref();
    const shared = left.id === right.id && scope.source.database === scope.target.database;
    const compareInSnapshots = (sourceConnection: PostgresConnection, targetConnection: PostgresConnection) =>
      run(async ({ source, target, filter, mapping, transferScope }, capture) => {
        const a = await onConnection(sourceConnection, () =>
          readPostgresCompareTable(sourceConnection, source, filter, check, { capture, mapping, side: 'source', range: transferScope?.sourceFilter }));
        const b = await onConnection(targetConnection, () =>
          readPostgresCompareTable(targetConnection, target, filter, check, { capture, mapping, side: 'target', range: transferScope?.targetRange }));
        const keys = filter?.text || transferScope && transferScope.targetRange !== 'all'
          ? postgresCompareKeyScope(a.filtered, b.filtered, !!mapping) : undefined;
        if (transferScope && transferScope.targetRange !== 'all') {
          // 按来源选中键和目标原替换范围回读目标。只读核对不能在回查失败时降级为不完整结果。
          const complete = keys && await onConnection(targetConnection, () => b.readKeys(keys.values, keys.rightKeys));
          if (!complete) throw Error('PostgreSQL 无法完整核对本次传输的目标范围');
          b.filtered = complete;
        } else if (keys) {
          a.complete = await onConnection(sourceConnection, () => a.readKeys(keys.values, a.filtered.keys));
          if (a.complete) b.complete = await onConnection(targetConnection, () => b.readKeys(keys.values, keys.rightKeys));
        }
        check();
        let evidence: PostgresSyncEvidence | undefined;
        const report = comparePostgresSnapshots(a, b, shared, capture ? value => { evidence = value; } : undefined, mapping, !!filter?.text);
        return { report, evidence };
      }, read => onConnection(targetConnection, () => read(targetConnection, check)));
    const done = Promise.resolve().then(() => open(left, scope.source.database, sourceConnection => shared
      ? compareInSnapshots(sourceConnection, sourceConnection)
      : open(right, scope.target.database, targetConnection => compareInSnapshots(sourceConnection, targetConnection))));
    task.done = done;
    try { return await done; }
    catch (reason) {
      await task.cancelPending;
      check();
      throw reason;
    } finally {
      clearTimeout(timer);
      this.transfers.delete(taskId);
      this.rememberCompleted(taskId);
    }
  }

  /** 同库共用一次只读事务。跨库筛选保留两个原快照，核对命中键后释放各自的租约。 */
  private async compareData(raw: Input) {
    const { source, target, taskId, filter, summaryOnly, readOnly, mapping, previousSelection, transferScope } = postgresDataCompareSchema.parse({
      source: raw.source, target: raw.target, taskId: raw.taskId, filter: raw.filter, summaryOnly: raw.summaryOnly, readOnly: raw.readOnly, mapping: raw.mapping,
      previousSelection: raw.previousSelection, transferScope: raw.transferScope,
    });
    const left = raw.sourceProfile as PostgresConnectionProfile, right = raw.targetProfile as PostgresConnectionProfile;
    if (left?.dialect !== 'postgresql' || right?.dialect !== 'postgresql' || left.id !== source.connectionId || right.id !== target.connectionId)
      throw Error('比较需要两条准确的已保存 PostgreSQL 连接配置');
    const capture = typeof raw.owner === 'string' && Number.isSafeInteger(raw.connectionRevision) && !summaryOnly && !readOnly;
    const previous = capture ? this.previousSyncSelection(previousSelection, raw.owner, raw.connectionRevision) : undefined;
    const { report, evidence } = await this.withCompareTask(taskId, left, right, { source, target }, compare =>
      compare({ source, target, filter, mapping, transferScope }, capture));
    // 两侧只读事务均已正常结束，才能发布同步证据。
    if (summaryOnly) return { ...report, differences: [] };
    return this.rememberSyncSnapshot(report, evidence, { source, target, owner: raw.owner, revision: raw.connectionRevision, previousSelection },
      JSON.stringify([source, target, filter, mapping]), previous);
  }

  /** 目标版本在同一只读事务中读取；SQLite 行只进入冻结证据，不在比较期间写入目标。 */
  async compareSqliteSource(raw: Input, { compare, rows }: SqliteNetworkSyncSource, match?: SqliteNetworkMatch) {
    const { connectionId, database, table } = compare.network;
    const profile = raw.targetProfile as PostgresConnectionProfile;
    if ('family' in compare.network || profile?.dialect !== 'postgresql' || profile.id !== connectionId ||
        typeof raw.owner !== 'string' || !Number.isSafeInteger(raw.connectionRevision)) throw Error(postgresDataSyncZh.stale);
    const target = { connectionId, database, table }, source = compare.sqlite;
    const previousSelection = compare.previousSelection;
    const previous = this.previousSyncSelection(previousSelection, raw.owner, raw.connectionRevision);
    const prepared = await this.withCompareTask(compare.taskId, profile, profile, { source: target, target },
      (_, readTarget) => readTarget(async (connection, check) => {
        const data = await readPostgresCompareTable(connection, target, undefined, check,
          { capture: true, mapping: compare.mapping, side: 'target', range: match ? sqliteNetworkLookupRange(compare) : undefined });
        const codecs = data.typeOids.map(postgresSqliteSyncCodec);
        const resolved = match ? await matchSqliteNetworkRows(rows, data.filtered, compare.mapping, codecs, check, data.readKeys,
          keys => match.readSource(keys), (values, indexes) => canonicalizePostgresSqliteFloats(connection, values,
            indexes.map(index => data.typeOids[index]), check)) : { source: rows, target: data.filtered };
        if (!resolved) return;
        const snapshot = resolved.target;
        const sync = snapshot.sync;
        if (!sync) return;
        const compared = compareSqliteSourceToNetwork(resolved.source, snapshot, compare.mapping, codecs, check);
        if (!compared) return;
        const evidence: PostgresSyncEvidence | undefined = compared.rows && {
          relation: sync.relation, partition: sync.partition, columns: snapshot.columns.map(column => column.name), mappedKeys: snapshot.keys,
          rows: compared.rows.map(({ position, after }) => ({
            before: position === undefined ? undefined : snapshot.rows[position], after,
            version: position === undefined ? undefined : sync.versions[position],
          })),
        };
        if (evidence) await canonicalizePostgresSqliteFloats(connection, evidence.rows.flatMap(row => row.after ? [row.after] : []), data.typeOids, check);
        return { output: { ...compared.output, ...sqliteNetworkResultRange(compare, compared.output.counts) }, evidence };
      }));
    if (!prepared) return;
    return this.rememberSyncSnapshot(prepared.output, prepared.evidence, { source, target, owner: raw.owner, revision: raw.connectionRevision, previousSelection },
      JSON.stringify([source, target, compare.mapping, compare.filters, compare.keysFrom]), previous);
  }

  private previousSyncSelection(previous: Input['previousSelection'], owner: string, revision: number) {
    const prior = this.syncSnapshot;
    return previous && prior && prior.id === previous.snapshotId && prior.owner === owner && prior.revision === revision && prior.expires > Date.now()
      ? captureDataCompareSelection(previous, prior.selectionStamp, prior.evidence.rows, postgresSyncFieldLayout(prior.evidence)) : undefined;
  }

  private rememberSyncSnapshot<T>(report: T, evidence: PostgresSyncEvidence | undefined,
    context: { source: PostgresDataCompareInput['source']; target: PostgresDataCompareInput['target']; owner: string; revision: number;
      previousSelection: PostgresDataCompareInput['previousSelection'] }, configuration: string,
    previous: ReturnType<PostgresEngine['previousSyncSelection']>) {
    if (!evidence) return report;
    const { source, target, owner, revision, previousSelection } = context;
    const id = randomUUID(), expires = Date.now() + postgresDataSyncLimits.lifetimeMs;
    const layout = postgresSyncFieldLayout(evidence);
    const selectionStamp = dataCompareSelectionStamp(configuration, layout,
      [evidence.relation.fingerprint, evidence.relation.syncCapabilities, evidence.partition?.stamp]);
    this.syncSnapshot = { id, owner, revision, source, target, evidence, expires, selectionStamp };
    setTimeout(() => { if (this.syncSnapshot?.id === id) this.syncSnapshot = undefined; }, postgresDataSyncLimits.lifetimeMs).unref();
    return { ...report, syncSnapshotId: id, syncUpdateFields: layout.writableFields,
      ...(previousSelection ? { restoredSelection: restoreDataCompareSelection(previous, selectionStamp, evidence.rows) } : {}) };
  }

  private async previewBatchSync(raw: Input) {
    const { sourceProfile, targetProfile, owner, connectionRevision, ...request } = raw;
    const input = postgresBatchSyncPreviewSchema.parse(request);
    const left = sourceProfile as PostgresConnectionProfile, right = targetProfile as PostgresConnectionProfile;
    if (left?.dialect !== 'postgresql' || right?.dialect !== 'postgresql' || left.id !== input.source.connectionId ||
        right.id !== input.target.connectionId || typeof owner !== 'string' || !Number.isSafeInteger(connectionRevision))
      throw Error(postgresDataSyncZh.stale);
    const requestStamp = batchSyncRequestStamp(input.source, input.target, input.pairs, input.actions, input.differenceIds);
    const prior = this.batchSync, { previousSelection } = input;
    const previous = previousSelection && prior?.preview.previewId === previousSelection.previewId && prior.requestStamp === requestStamp &&
      prior.owner === owner && prior.revision === connectionRevision && prior.expires > Date.now()
      ? captureBatchSyncSelection(previousSelection, prior.preview.tables, index => {
        const group = prior.groups[index];
        return { stamp: postgresBatchSyncSelectionStamp(group.evidence), rows: group.rows };
      }) : undefined;
    const prepared = await this.withCompareTask(input.taskId, left, right, input, compare => preparePostgresBatchSync(input, compare, previous));
    if (!prepared) return null;
    if (!prepared.groups.length) return prepared.preview;
    const expires = Date.now() + postgresDataSyncLimits.lifetimeMs;
    const id = prepared.preview.previewId;
    this.batchSync = { ...prepared, owner, revision: connectionRevision, expires, sourceId: left.id, target: input.target, requestStamp };
    setTimeout(() => { if (this.batchSync?.preview.previewId === id) this.batchSync = undefined; }, postgresDataSyncLimits.lifetimeMs).unref();
    return prepared.preview;
  }

  private async applyBatchSync(raw: Input) {
    const { targetProfile, owner, connectionRevision, ...request } = raw;
    const input = postgresBatchSyncApplySchema.parse(request);
    const record = this.requireBatchSync(raw, input.previewId), profile = targetProfile as PostgresConnectionProfile;
    if (profile?.dialect !== 'postgresql' || profile.id !== record.target.connectionId)
      throw Error(postgresDataSyncZh.stale);
    const selection = requireBatchSyncSelection(record.preview.tables, input.selected, input.updateFields);
    if (selection.confirmation !== input.confirmation) throw Error(postgresDataSyncZh.stale);
    if (this.ownsTask(input.taskId) || this.transfers.size >= 32) throw Error('PostgreSQL 同步任务编号已使用或已达并发上限');
    const groups = selectBatchSyncGroups(record.groups, selection, group => postgresSyncFieldLayout(group.evidence));
    this.batchSync = undefined;
    return this.runSyncWrite(input.taskId, profile, () => this.tables.synchronizeBatch(groups,
      (action, writing) => this.use(profile, record.target.database, action, false, false, writing),
      connection => configurePostgresCompare(connection, () => {})));
  }

  private requireBatchSync(raw: Input, previewId: string) {
    const record = this.batchSync;
    if (!record || record.preview.previewId !== previewId || record.owner !== raw.owner ||
        record.revision !== raw.connectionRevision || record.expires <= Date.now() || this.stopping ||
        this.closing.has(record.sourceId) || this.closing.has(record.target.connectionId))
      throw Error(postgresDataSyncZh.stale);
    return record;
  }

  private requireSyncSnapshot(raw: Input, id: string) {
    const record = this.syncSnapshot;
    if (!record || record.id !== id || record.owner !== raw.owner || record.revision !== raw.connectionRevision ||
        record.expires <= Date.now() || this.stopping || this.closing.has(record.source.connectionId) || this.closing.has(record.target.connectionId))
      throw Error(postgresDataSyncZh.stale);
    return record;
  }

  /** 从同一冻结预览编译写入模板，保留提交仍需核对的行版本条件。 */
  private reviewSyncSql(raw: Input) {
    const { owner, connectionRevision, snapshotId, ...request } = raw;
    const input = dataSyncSqlReviewSchema.parse(request);
    if (input.mode === 'cross-engine' || input.family !== 'postgres') throw Error(postgresDataSyncZh.stale);
    const scope = { owner, connectionRevision };
    if (input.mode === 'batch') {
      const record = this.requireBatchSync(scope, input.previewId);
      const selection = requireBatchSyncSelection(record.preview.tables, input.selected, input.updateFields);
      const groups = selectBatchSyncGroups(record.groups, selection, group => postgresSyncFieldLayout(group.evidence));
      return dataSyncSqlReviewText(record.target.database, this.tables.reviewSyncGroups(groups));
    }
    const { evidence, target, preview } = this.requireSyncSnapshot(scope, snapshotId);
    if (!preview || preview.report.previewId !== input.previewId) throw Error(postgresDataSyncZh.stale);
    return dataSyncSqlReviewText(target.database, this.tables.reviewSyncGroups([{ evidence, table: target.table, rows: preview.rows }]));
  }

  /** 从原快照读取行和所选字段。预览一次领取，网络错误也不能用旧令牌重放。 */
  private previewSync(raw: Input): PostgresDataSyncPreview {
    const input = postgresDataSyncPreviewSchema.parse({ snapshotId: raw.snapshotId, selected: raw.selected, updateFields: raw.updateFields });
    const record = this.requireSyncSnapshot(raw, input.snapshotId);
    record.preview = undefined;
    const { evidence } = record;
    const rows = selectDataSyncRows(evidence.rows, input.selected, input.updateFields, postgresSyncFieldLayout(evidence), postgresDataSyncLimits.bytes);
    const counts = { insert: 0, update: 0, delete: 0 };
    for (const row of rows) {
      const kind = !row.before ? 'insert' : !row.after ? 'delete' : 'update';
      if (!record.evidence.relation.syncCapabilities[kind]) throw Error('右侧账号缺少所选操作的权限');
      counts[kind]++;
    }
    const report = { previewId: randomUUID(), confirmation: record.target.database + '.' + record.evidence.relation.sql, counts };
    record.preview = { report, rows };
    return report;
  }

  private async applySync(raw: Input) {
    const input = postgresDataSyncApplySchema.parse({
      snapshotId: raw.snapshotId, previewId: raw.previewId, taskId: raw.taskId, confirmation: raw.confirmation,
    });
    const record = this.requireSyncSnapshot(raw, input.snapshotId);
    const preview = record.preview, profile = raw.targetProfile as PostgresConnectionProfile;
    if (!preview || preview.report.previewId !== input.previewId || preview.report.confirmation !== input.confirmation ||
        profile?.dialect !== 'postgresql' || profile.id !== record.target.connectionId) throw Error(postgresDataSyncZh.stale);
    if (this.ownsTask(input.taskId) || this.transfers.size >= 32) throw Error('PostgreSQL 同步任务编号已使用或已达并发上限');
    this.syncSnapshot = undefined;
    return this.runSyncWrite(input.taskId, profile, () => this.tables.synchronize(record.evidence, record.target.table, preview.rows,
      (action, writing) => this.use(profile, record.target.database, action, false, false, writing),
      connection => configurePostgresCompare(connection, () => {})));
  }

  /** 发起后的连接受写入保护，断开和退出等待原事务事实。 */
  private async runSyncWrite<T>(taskId: string, profile: PostgresConnectionProfile, apply: () => Promise<T>): Promise<T> {
    const task: TransferTask = { connectionId: profile.id, cancelled: false, publishing: true };
    this.transfers.set(taskId, task);
    const done = Promise.resolve().then(apply);
    task.done = done;
    try { return await done; }
    finally { this.transfers.delete(taskId); this.rememberCompleted(taskId); }
  }

  private invalidateSync(id: string) {
    if (this.batchSync && [this.batchSync.sourceId, this.batchSync.target.connectionId].includes(id)) this.batchSync = undefined;
    if (this.syncSnapshot && [this.syncSnapshot.source.connectionId, this.syncSnapshot.target.connectionId].includes(id)) this.syncSnapshot = undefined;
  }

  private exportTable(input: PostgresTableExportRequest | PostgresBackupSetRequest, profile: PostgresConnectionProfile) {
    return this.runFileExport(input, profile, (connect, check, publish, progress) => input.format === 'sql-backup-set'
      ? exportPostgresBackupSet(input, connect, check, publish, progress)
      : exportPostgresTable(this.tables, input, connect, check, publish, progress));
  }

  /** 在第一个等待之前登记文件任务，只有原子替换成功才报告已保存。 */
  private async runFileExport<T extends { rows: number }>(input: { taskId: string; database: string }, profile: PostgresConnectionProfile,
    write: (connect: <R>(action: (connection: PostgresConnection) => Promise<R>) => Promise<R>, check: () => void,
      publish: () => void, progress: (rows: number) => void) => Promise<T>, gracefulCancel = false): Promise<T> {
    if (this.stopping || this.closing.has(profile.id) || this.ownsTask(input.taskId) || this.transfers.size >= 32)
      throw Error('PostgreSQL 导出任务已存在、连接关闭中或已达并发上限');
    let opening: PostgresConnection | undefined;
    const task: TransferTask = { connectionId: profile.id, cancelled: false, publishing: false, gracefulCancel,
      processAbort: () => opening?.abort() };
    const check = () => { if (task.cancelled) throw Error('PostgreSQL 导出已取消'); };
    this.transfers.set(input.taskId, task);
    const connect = <T>(action: (connection: PostgresConnection) => Promise<T>) => this.use(profile, input.database, async managed => {
      opening = undefined;
      task.connection = managed;
      check();
      task.commandActive = true;
      try { return await action(managed); }
      finally { task.commandActive = false; await task.cancelPending; }
    }, false, false, false, gracefulCancel ? managed => { opening = managed; } : undefined)
      .finally(() => { opening = undefined; task.connection = undefined; });
    const publish = () => { task.publishing = true; };
    const progress = (rows: number) => this.emit({ taskId: input.taskId, status: 'running', progress: 50, message: 'PostgreSQL 导出已读取 ' + rows + ' 行' });
    const done = task.done = write(connect, check, publish, progress);
    try {
      const result = await done;
      this.emit({ taskId: input.taskId, status: 'completed', progress: 100, message: 'PostgreSQL 导出文件已保存，共 ' + result.rows + ' 行' });
      return result;
    } catch (reason) {
      this.emit({ taskId: input.taskId, status: task.cancelled ? 'cancelled' : 'failed', progress: 0,
        message: task.cancelled ? 'PostgreSQL 导出已取消' : 'PostgreSQL 导出未正常完成，请核对所选文件' });
      throw reason;
    } finally {
      this.transfers.delete(input.taskId);
      this.rememberCompleted(input.taskId);
    }
  }

  /** 子进程、快照会话和暂存文件属于同一任务，文件替换开始后不再取消。 */
  private async exportDatabase(input: PostgresDatabaseBackupRequest, profile: PostgresConnectionProfile) {
    if (this.stopping || this.closing.has(profile.id) || this.ownsTask(input.taskId) || this.transfers.size >= 32)
      throw Error('PostgreSQL 数据库备份任务已存在、连接关闭中或已达并发上限');
    const abort = new AbortController();
    const task: TransferTask = { connectionId: profile.id, cancelled: false, publishing: false, gracefulCancel: true,
      processAbort: () => abort.abort(Error('PostgreSQL 数据库备份已取消')) };
    this.transfers.set(input.taskId, task);
    const connect = <T>(action: (connection: PostgresConnection) => Promise<T>) =>
      this.use(profile, input.database, action, false, false, true);
    const done = task.done = exportPostgresDatabaseBackup(input, connect, abort.signal, () => { task.publishing = true; });
    try {
      const result = await done;
      this.emit({ taskId: input.taskId, status: 'completed', progress: 100, message: 'PostgreSQL 数据库备份文件已保存' });
      return result;
    } catch (reason) {
      const cancelled = task.cancelled && reason instanceof Error && reason.message === abort.signal.reason?.message;
      this.emit({ taskId: input.taskId, status: cancelled ? 'cancelled' : 'failed', progress: 0,
        message: cancelled ? 'PostgreSQL 数据库备份已取消' : 'PostgreSQL 数据库备份未完成，请核对所选文件' });
      throw reason;
    } finally {
      this.transfers.delete(input.taskId);
      this.rememberCompleted(input.taskId);
    }
  }

  /** 导入和导出共用独占任务登记，提交开始后始终等待原事务终态。 */
  private async importTable(input: PostgresTableImportRequest, profile: PostgresConnectionProfile) {
    if (this.stopping || this.closing.has(profile.id) || this.ownsTask(input.taskId) || this.transfers.size >= 32)
      throw Error('PostgreSQL 导入任务已存在、连接关闭中或已达并发上限');
    const task: TransferTask = { connectionId: profile.id, cancelled: false, publishing: false };
    const check = () => { if (task.cancelled) throw Error('PostgreSQL 导入已取消'); };
    this.transfers.set(input.taskId, task);
    const done = task.done = this.tables.importData(input, action => this.use(profile, input.database, async managed => {
      task.connection = managed;
      check();
      return action(managed);
    }, false, false, true), check, () => { task.publishing = true; });
    try {
      const result = await done;
      const committed = result.outcome === 'committed';
      this.emit({ taskId: input.taskId, status: committed ? 'completed' : task.cancelled && result.outcome !== 'unknown' ? 'cancelled' : 'failed',
        progress: committed ? 100 : 0, ...(committed ? { rows: result.affected } : {}),
        message: committed ? 'PostgreSQL 已确认导入提交' : 'PostgreSQL 导入未确认提交，请在原窗口核对回执' });
      return result;
    } finally {
      this.transfers.delete(input.taskId);
      this.rememberCompleted(input.taskId);
    }
  }

  /** 原取消只归在途的 PostgreSQL 只读快照；SQLite 事务等原快照退出后才开始。 */
  private async sqliteTransferSnapshot(raw: { source: PostgresSqliteSource; taskId: string; destination?: SqliteTransferDestination;
    mode?: SqliteTransferReadMode; comparison?: SqliteNetworkCompareProjection },
    profile: PostgresConnectionProfile) {
    const source = postgresSqliteSourceSchema.parse(raw.source), { taskId, destination } = raw;
    const comparison = sqliteNetworkCompareProjectionSchema.optional().parse(raw.comparison);
    if (source.connectionId !== profile.id || typeof taskId !== 'string' || !taskId || this.transfers.size >= 32 ||
        this.stopping || this.closing.has(profile.id) || this.ownsTask(taskId) || comparison && (destination || raw.mode !== 'data' || source.filter))
      throw Error('PostgreSQL 来源快照任务不可用');
    const task: TransferTask = { connectionId: profile.id, cancelled: false, publishing: false };
    const check = () => { if (task.cancelled) throw Error('PostgreSQL 来源读取已取消'); };
    this.transfers.set(taskId, task);
    const done = task.done = this.use(profile, source.database, connection =>
      readPostgresSqliteSnapshot(connection, source, check, destination, raw.mode, comparison), false, false, false,
    connection => { check(); task.connection = connection; });
    try { return await done; }
    finally { this.transfers.delete(taskId); }
  }

  /** 显式断开先等准确在途终态，再正常关闭全部会话；失败保留原对象供核对或重试。 */
  private async closeConnection(id: string): Promise<void> {
    if (this.closing.has(id)) throw Error('PostgreSQL连接正在关闭');
    this.closing.add(id);
    this.structureSearches.releaseConnection(id);
    this.invalidateSync(id);
    for (const previews of [this.tableTransferPreviews, this.structureSyncPreviews]) {
      for (const [owner, preview] of previews) if (preview.ids.includes(id)) previews.delete(owner);
    }
    try {
      const transfers = [...this.transfers.values()].filter(task => (task.connectionId === id || task.otherConnectionId === id));
      for (const task of transfers) this.cancelTransfer(task);
      const leases = [...this.leases].filter((l) => l.managed.profile.id === id);
      for (const lease of leases) if (!lease.failed && !lease.protectedFromAbort &&
          !transfers.some(task => task.otherConnectionId && task.connection === lease.managed)) lease.managed.abort();
      const sessions = [...this.sessions.values()].filter(session => session.connectionId === id);
      await Promise.all(sessions.map(session => this.closeSession(session)));
      await Promise.all(leases.map(lease => lease.done));
      for (const lease of leases) {
        await lease.managed.close();
        this.leases.delete(lease);
      }
      await Promise.allSettled(transfers.map(task => task.done));
      this.tables.clear(id);
      this.dataSearch?.records.releaseConnection(id);
      this.creations.clear(id);
      this.roleMembership.clear(id);
      this.roleChanges.clear(id);
      this.objectPrivileges.clear(id);
      this.columnEdits.clear(id);
      this.indexEdits.clear(id);
      this.keyEdits.clear(id);
      this.foreignEdits.clear(id);
      this.checkEdits.clear(id);
      this.profiles.delete(id);
    } finally {
      this.closing.delete(id);
    }
  }
  /** 修改配置检查所有会话及建连租约，名称／颜色更新不撤销原连接。 */
  prepareSave(input: Input): void {
    const next = input.profile as ConnectionProfile,
      old = this.profiles.get(input.id);
    if (!next || next.id !== input.id) throw Error('PostgreSQL连接配置身份无效');
    const changed =
      input.transportChanged ||
      (old && connectionTransportChanged(old, next, { preserveMissingSecrets: false }));
    if (
      changed &&
      ([...this.sessions.values()].some((s) => s.connectionId === input.id) ||
        [...this.leases].some((l) => l.managed.profile.id === input.id) ||
        [...this.transfers.values()].some(task => (task.connectionId === input.id || task.otherConnectionId === input.id)))
    )
      throw Error('该PostgreSQL连接仍有会话或未确认资源，请先关闭标签并显式断开');
    if (changed) {
      this.invalidateSync(input.id);
      this.structureSearches.releaseConnection(input.id);
      this.dataSearch?.records.releaseConnection(input.id);
      this.tables.clear(input.id);
      this.creations.clear(input.id);
      this.roleMembership.clear(input.id);
      this.roleChanges.clear(input.id);
      this.objectPrivileges.clear(input.id);
      this.columnEdits.clear(input.id);
      this.indexEdits.clear(input.id);
      this.keyEdits.clear(input.id);
      this.foreignEdits.clear(input.id);
      this.checkEdits.clear(input.id);
      this.profiles.delete(input.id);
    }
  }
  async closeAll(): Promise<void> {
    this.stopping = true;
    this.syncSnapshot = undefined;
    this.batchSync = undefined;
    try {
      for (const id of new Set([
        ...this.profiles.keys(),
        ...[...this.transfers.values()].flatMap(task => [task.connectionId, task.otherConnectionId ?? task.connectionId]),
        ...this.tables.connectionIds(),
        ...this.creations.connectionIds(),
        ...this.roleMembership.connectionIds(),
        ...this.roleChanges.connectionIds(),
        ...this.objectPrivileges.connectionIds(),
        ...this.columnEdits.connectionIds(),
        ...this.indexEdits.connectionIds(),
        ...this.keyEdits.connectionIds(),
        ...this.foreignEdits.connectionIds(),
        ...this.checkEdits.connectionIds(),
        ...[...this.leases].map((l) => l.managed.profile.id),
        ...[...this.sessions.values()].map((s) => s.connectionId),
      ]))
        await this.closeConnection(id);
    } finally {
      this.stopping = false;
    }
  }
  /** 读取原会话的估算计划，服务器解析门保证只发送单条 EXPLAIN。 */
  private async explain(task: Task, input: Input): Promise<{ result: QueryResult; plan: NonNullable<QueryOutcome['explain']>; sourceRange: NonNullable<QueryOutcome['explainSourceRange']> }> {
    const connection = task.session.managed;
    if (!Number.isInteger(input.maxRows) || input.maxRows < 1 || input.maxRows > 100000 ||
        ![undefined, 'auto', 'text'].includes(input.format)) throw Error('PostgreSQL执行计划参数无效');
    if (connection.state().transactionFailed) throw Error('PostgreSQL事务已失败，请先明确回滚');
    const format = input.format === 'text' ? 'text' : 'json';
    const { sql, generic, sourceRange } = postgresExplainSql(input.sql, { standardStrings: connection.standardStrings,
      version: connection.version, format: input.format ?? 'auto', offset: input.currentStatement?.offset });
    task.sent = true;
    // 通用计划不能绑定空值，否则优化器可能折叠条件。先由同一会话 Parse 原字节，再无值读取。
    if (generic) {
      await connection.query(sql, undefined, { rows: 0, bytes: 0 }, undefined, 'parse');
      if (task.cancelled) throw Error('PostgreSQL执行计划已取消');
    }
    const result = await connection.query(sql, undefined,
      { rows: format === 'json' ? 1 : Math.min(input.maxRows, explainLimits.textRows), bytes: explainLimits.jsonBytes },
      undefined, generic ? undefined : 'extended');
    if (task.cancelled) throw Error('PostgreSQL执行计划已取消');
    const raw = this.planOutput(result);
    const plan = parsePostgresExplain(raw, connection.version, format, result.truncated);
    if (generic) plan.warnings.unshift('使用通用估算计划，位置参数未绑定具体值');
    return { result, plan, sourceRange };
  }

  /** 只接受服务端确认的单列计划；超限时保留实际命令回执与截断标记。 */
  private planOutput(result: QueryResult): string {
    if (result.postgresCommand !== 'EXPLAIN' || result.columns.length !== 1 ||
        !result.rows.length && !result.truncated || result.rows.some(row => typeof row.c0 !== 'string'))
      throw Error('PostgreSQL未返回完整的执行计划');
    return result.rows.map(row => row.c0).join('\n');
  }

  /** 会话设置独占原会话并沿同一任务取消，内部命令不进入用户结果或执行历史。 */
  private async sessionSetting<T>(session: Session, input: Input, label: string, operate: (check: () => void) => Promise<T>): Promise<T> {
    if (!input.taskId || this.ownsTask(input.taskId) || this.tasks.size >= 8192) throw Error('PostgreSQL任务编号已使用或登记已满');
    const task: Task = {id: input.taskId, session, cancelled: false, sent: false, terminal: false};
    this.tasks.set(task.id, task);
    const check = () => {
      if (task.cancelled || this.stopping || session.closing || this.closing.has(session.connectionId) || session.managed.broken)
        throw Error('原会话设置任务已取消、会话关闭或失效，未自动重试');
    };
    try {
      this.emit({taskId: task.id, status: 'running', progress: 0, message: '正在读取或设置 PostgreSQL ' + label});
      if (session.completion) await session.completion.catch(() => {});
      check(); task.sent = true;
      const result = await operate(check);
      this.emit({taskId: task.id, status: 'completed', progress: 100, message: 'PostgreSQL ' + label + '已读取确认'});
      return result;
    } catch (reason) {
      const error = session.managed.error(reason);
      this.emit({taskId: task.id, status: task.cancelled ? 'cancelled' : 'failed', progress: 100, message: error.message});
      throw error;
    } finally {
      task.terminal = true;
      try { if (task.cancel) await task.cancel; }
      catch { /* 取消请求的失败单独回报，不能抹去原设置命令的真实回执。 */ }
      finally { this.tasks.delete(task.id); this.rememberCompleted(task.id); }
    }
  }

  /** 计划和脚本共用原会话排队、取消及终态，用户脚本仍按原文逐句执行。 */
  private async execute(session: Session, input: Input, estimate = false, analysisSql?: string): Promise<QueryOutcome> {
    if (!input.taskId || this.ownsTask(input.taskId) || this.tasks.size >= 8192)
      throw Error('PostgreSQL任务编号已使用或登记已满');
    if (input.collectWarnings || input.continueOnError && (estimate || analysisSql))
      throw Error('PostgreSQL计划分析不使用遇错继续，且不支持MySQL诊断采集');
    if (input.collectStatus === true) throw Error('PostgreSQL 不支持 MySQL 协议流量统计，本次未发送 SQL');
    const task: Task = { id: input.taskId, session, cancelled: false, sent: false, terminal: false };
    const originalState = session.managed.state();
    session.queryRecord = undefined;
    this.tasks.set(task.id, task);
    const started = performance.now(),
      results: QueryResult[] = [],
      budget = { rows: input.maxRows, bytes: 16 * 1024 * 1024 };
    const resultSources: NonNullable<QueryOutcome['postgresResultSources']> = [];
    const resultOrigins: NonNullable<QueryOutcome['postgresResultOrigins']> = [];
    let originBytes = 0;
    let rowSql: QueryOutcome['postgresQueryRowSql'];
    const report: QueryScriptReport | undefined = input.continueOnError === true
      ? {mode: 'continue-on-error', statementsAttempted: 0, statementsCompleted: 0, reachedEnd: false, errors: []} : undefined;
    const notices = new PostgresNoticeCollector(input.parameters !== undefined);
    let offset = 0,
      count = 0,
      activeOrdinal: number | undefined,
      parameterFailure: string | undefined,
      failure: QueryOutcome['failure'],
      sourceRange: NonNullable<QueryOutcome['failure']>['sourceRange'],
      errorRange: NonNullable<QueryOutcome['failure']>['errorRange'],
      explain: QueryOutcome['explain'],
      explainSourceRange: QueryOutcome['explainSourceRange'],
      analysis: QueryOutcome['analysis'];
    this.emit({ taskId: task.id, status: 'running', progress: 0, message: analysisSql ? '正在实际执行分析'
      : estimate ? '正在读取PostgreSQL估算计划' : '正在执行PostgreSQL脚本' });
    try {
      // 先登记可取消任务，再等待已占用原会话的目录读取。
      if (session.completion) await session.completion.catch(() => {});
      if (task.cancelled) throw Error('PostgreSQL任务在等待补全时已取消，未发送用户 SQL');
      if (this.stopping || this.closing.has(session.connectionId) || session.closing || session.managed.broken)
        throw Error('PostgreSQL会话正在关闭或已失效，未发送用户 SQL');
      const source = String(input.sql);
      const parameterized = input.parameters !== undefined;
      const standardStrings = session.managed.standardStrings;
      const prepareParameters = () => {
        try {
          const statements = postgresQueryParameterSource(source, standardStrings, input.currentStatement?.offset);
          // 单条模板仍可定位本地校验失败。整组脚本校验失败时没有实际投递的语句序号。
          if (statements.length === 1) {
            const [statement] = statements;
            sourceRange = {start: statement.start + postgresSqlContentStart(statement.sql), end: statement.end};
          }
          const plan = postgresParameterPlan(statements);
          return { statements: plan.statements, bindings: postgresParameterBindings(plan.names, input.parameters as QueryParameter[])! };
        } catch (reason) {
          // 本地计划仅产生固定校验文案；服务器报错仍走整份参数执行的脱敏路径。
          parameterFailure = reason instanceof Error ? reason.message : 'PostgreSQL 参数计划无效';
          throw reason;
        }
      };
      const program = parameterized && !estimate && !analysisSql ? prepareParameters() : undefined;
      const selected = !program && !estimate && input.currentStatement
        ? currentPostgresStatement(source, input.currentStatement.offset, standardStrings)
        : undefined;
      let boundSql: string | undefined;
      if (estimate) {
        const { result, plan, sourceRange } = await this.explain(task, input);
        results.push(result);
        explain = plan;
        explainSourceRange = sourceRange;
      }
      if (analysisSql) {
        if (session.managed.state().transactionFailed) throw Error('PostgreSQL事务已失败，请先明确回滚');
        task.sent = true;
        this.emit({ taskId: task.id, status: 'running', progress: 0, message: '已投递PostgreSQL实际执行分析',
          executionSql: analysisSql, executionDatabase: { state: 'known', database: session.managed.database } });
        const result = await session.managed.query(analysisSql, undefined, { rows: 1, bytes: explainLimits.jsonBytes }, undefined, 'extended',
          (notice, redact) => notices.record(1, undefined, notice, redact));
        // 即使取消与回包交叉，也保留服务器已确认的实际执行结果。
        results.push(result);
        analysis = parsePostgresAnalyze(this.planOutput(result), session.managed.version, result.truncated);
      }
      while (!estimate && !analysisSql) {
        // 每次扫描先撤旧范围；尾部词法失败不能误指向上一条已完成语句。
        sourceRange = undefined;
        errorRange = undefined;
        activeOrdinal = undefined;
        if (task.cancelled) throw Error('PostgreSQL任务已取消，已执行语句未重放');
        const parameterPlan = program?.statements[count];
        const part = program ? parameterPlan?.statement : selected ?? firstPostgresStatement(source.slice(offset), session.managed.standardStrings);
        if (!part) break;
        const statementOffset = selected || program ? 0 : offset;
        // 定位从正文起始，避免前导换行和长注释占住窄编辑区；执行仍保留原文。
        sourceRange = { start: statementOffset + part.start + postgresSqlContentStart(part.sql), end: statementOffset + part.end };
        if (++count > 1000) throw Error('PostgreSQL脚本最多1000条语句');
        activeOrdinal = count;
        if (report) report.statementsAttempted = count;
        if (part.keyword === 'COPY')
          throw Error('PostgreSQL COPY数据流需专用导入导出接口，当前SQL执行未发送此语句');
        if (program && standardStrings !== session.managed.standardStrings &&
            !postgresParameterBoundaryMatches(source, offset, part, session.managed.standardStrings)) {
          parameterFailure = 'PostgreSQL 字符串模式已变化，后续语句或参数边界与原模板不一致，已停止';
          throw Error(parameterFailure);
        }
        this.emit({
          taskId: task.id,
          status: 'running',
          progress: 0,
          message: '正在执行PostgreSQL第' + count + '条语句',
          executionSql: part.sql,
          executionDatabase: { state: 'known', database: session.managed.database },
        });
        const values = parameterPlan?.names.length ? parameterPlan.names.map(name => program!.bindings.get(name)!) : undefined;
        boundSql = parameterPlan?.sql;
        task.sent = true;
        const index = results.length, ordinal = count, statementRange = sourceRange;
        try {
          let origins: ReturnType<typeof postgresColumnReferences> = [];
          const result = await session.managed.query(boundSql ?? part.sql, values, budget, (batch, columns) =>
            this.emit({
              taskId: task.id,
              status: 'running',
              progress: 0,
              message: '正在读取PostgreSQL结果',
              resultIndex: index,
              columns,
              batch,
            }),
            // 包括无绑定值的脚本语句，仍由原生 Parse 确认单语句边界。
            program ? 'extended' : undefined, (notice, redact) => notices.record(ordinal, statementRange, notice, redact),
            fields => { origins = postgresColumnReferences(fields); });
          // 绑定 SQL 只用于协议发送，用户可见来源始终对应编辑器的原模板。
          results.push(parameterPlan ? { ...result, statement: part.sql } : result);
          const size = origins.some(Boolean) ? Buffer.byteLength(JSON.stringify(origins)) : 0;
          if (size && originBytes + size <= 256 * 1024) {
            resultOrigins.push(origins);
            originBytes += size;
          } else resultOrigins.push(null);
          // 回执只与完整结果配对。遇错继续时不能用结果数组索引代替原语句编号。
          resultSources.push({statementOrdinal: ordinal, sourceRange: statementRange});
          if (report) report.statementsCompleted++;
          if (report && (session.managed.broken || !session.managed.state().transactionKnown)) {
            activeOrdinal = undefined; sourceRange = undefined;
            throw Error('当前语句已完成，但原会话状态无法确认，已停止后续语句');
          }
        } catch (reason) {
          const detail = session.managed.error(reason);
          if (!task.cancelled && sourceRange)
            errorRange = postgresErrorSourceRange(detail, boundSql ?? part.sql, statementOffset + part.start, sourceRange, parameterPlan);
          if (!report || !canContinuePostgresQueryError(detail, session.managed.state(), task.cancelled)) throw reason;
          report.errors.push({kind: 'server', statementOrdinal: count, statementsCompleted: report.statementsCompleted,
            message: truncateQueryScriptMessage(postgresQueryErrorMessage(detail, !!input.parameters)),
            ...(sourceRange ? {sourceRange: {...sourceRange}} : {}), ...(errorRange ? {errorRange} : {})});
          if (report.errors.length >= queryContinueOnErrorLimits.errors) {
            report.stopReason = '错误记录已达到100条上限，已停止后续语句'; break;
          }
        }
        if (selected) break;
        offset = statementOffset + part.end + 1;
        if (offset >= source.length) break;
      }
      if (report && !report.stopReason) report.reachedEnd = true;
      const references = resultOrigins[0], result = results[0];
      const origin = references?.find(reference => reference !== null);
      const currentState = session.managed.state();
      if (!estimate && !analysisSql && !report?.errors.length && !task.cancelled && count === 1 && result?.postgresCommand === 'SELECT' &&
          references?.length === result.columns.length && session.managed.serverIdentity &&
          originalState.transactionKnown && !originalState.transactionOpen && currentState.transactionKnown && !currentState.transactionOpen &&
          origin && references.every(reference => !reference || reference.attribute > 0)) {
        const table = postgresQueryRecordTable(boundSql ?? result.statement, session.managed.standardStrings);
        if (table) {
          // 目录读取失败只撤销原记录编辑能力，不改写用户已完成的查询结果。
          const joined = !!table.joins?.length;
          const oid = joined ? await postgresQueryJoinTarget(session.managed, table, references).catch(() => undefined) :
            references.every(reference => !reference || reference.relation === origin.relation) ? origin.relation : undefined;
          const confirmed = oid === undefined || task.cancelled ? undefined :
            await postgresQueryRecordIdentity(session.managed, qualifiedQueryTable(table), oid, !!result.rows.length).catch(() => undefined);
          if (oid !== undefined && confirmed && !task.cancelled && !session.managed.broken) {
            const targets = joined ? references.map(reference => reference?.relation === oid ? reference : null) : references;
            const rowsEditable = !!result.rows.length && postgresQueryHasUniqueKeys(result, targets, confirmed.keys);
            if (confirmed.rowSql && (!joined || rowsEditable))
              rowSql = postgresQueryRowSql(confirmed.rowSql, targets, confirmed.keys, rowsEditable);
            const capabilities = { update: rowsEditable && confirmed.capabilities.update,
              // 截断的 JOIN 结果无法排除未返回行再次引用同一主键。
              delete: rowsEditable && confirmed.capabilities.delete && (!joined || !result.truncated),
              insert: !joined && rowsEditable && confirmed.capabilities.insert, newRecord: !joined && confirmed.capabilities.insert,
              reference: rowsEditable && confirmed.capabilities.reference };
            if (Object.values(capabilities).some(Boolean))
              session.queryRecord = { executionId: task.id, server: session.managed.serverIdentity,
                identity: confirmed.identity, table, result, relationOid: oid, origins: targets, capabilities,
                replaceColumns: capabilities.update ? targets.flatMap((column, index) =>
                  column && confirmed.textAttributes.has(column.attribute) ? [index] : []) : [],
                ...(joined ? { joined: true } : {}) };
          }
        }
      }
    } catch (reason) {
      const detail = session.managed.error(reason);
      const message = parameterFailure ?? postgresQueryErrorMessage(detail, !!input.parameters);
      if (report) {
        const stopReason = truncateQueryScriptMessage(message);
        report.errors.push({kind: 'stopped', statementOrdinal: activeOrdinal ?? report.statementsAttempted + 1,
          statementsCompleted: report.statementsCompleted, message: stopReason, ...(sourceRange ? {sourceRange: {...sourceRange}} : {}),
          ...(errorRange ? {errorRange} : {})});
        report.stopReason = stopReason;
      } else failure = {
        statementOrdinal: results.length + 1,
        statementsCompleted: results.length,
        message: queryFailureMessage(results.length, message),
        ...(sourceRange ? { sourceRange } : {}),
        ...(errorRange ? {errorRange} : {}),
      };
    } finally {
      task.terminal = true;
      try {
        if (task.cancel) await task.cancel;
      } catch {
        /* 取消请求单独返回错误；原SQL仍以自己的服务器回执为准。 */
      } finally {
        // 终态只保留有限的编号，已关闭会话的认证信息不被任务历史持有。
        this.tasks.delete(task.id);
        this.rememberCompleted(task.id);
      }
    }
    if (report?.errors.length) {
      const first = report.errors[0];
      failure = {statementOrdinal: first.statementOrdinal, statementsCompleted: first.statementsCompleted,
        message: queryScriptReportSummary(report), ...(first.sourceRange ? {sourceRange: {...first.sourceRange}} : {}),
        ...(first.errorRange ? {errorRange: first.errorRange} : {})};
    }
    const postgresNotices = notices.report();
    this.emit({
      taskId: task.id,
      status: failure ? (task.cancelled ? 'cancelled' : 'failed') : 'completed',
      progress: 100,
      message: failure ? failure.message : estimate ? 'PostgreSQL估算计划读取完成' : 'PostgreSQL执行完成',
    });
    return {
      results,
      elapsedMs: performance.now() - started,
      transactionOpen: session.managed.state().transactionOpen,
      ...(explain ? { explain } : {}),
      ...(explainSourceRange ? { explainSourceRange } : {}),
      ...(analysis ? { analysis } : {}),
      ...(failure ? { failure } : {}),
      ...(report ? {scriptReport: report} : {}),
      ...(postgresNotices ? {postgresNotices} : {}),
      ...(!estimate && !analysisSql ? {postgresResultSources: resultSources} : {}),
      ...(resultOrigins.some(Boolean) ? { postgresResultOrigins: resultOrigins } : {}),
      ...(session.queryRecord ? { postgresQueryRecordExecution: session.queryRecord.executionId,
        postgresQueryRecordCapabilities: session.queryRecord.capabilities } : {}),
      ...(session.queryRecord?.joined ? { postgresQueryRecordJoinTarget: session.queryRecord.relationOid } : {}),
      ...(session.queryRecord?.replaceColumns.length ? { postgresQueryReplaceColumns: session.queryRecord.replaceColumns } : {}),
      ...(rowSql ? { postgresQueryRowSql: rowSql } : {}),
    };
  }
  /** 仅实现PostgreSQL拥有的真实命令；其余能力明确拒绝，绝不降级为MySQL SQL。 */
  async handle(command: string, input: Input): Promise<any> {
    switch (command) {
      case 'postgres.roles.create.preview':
      case 'postgres.roles.create.apply':
      case 'postgres.roles.password.preview':
      case 'postgres.roles.password.apply':
      case 'postgres.roles.attributes.preview':
      case 'postgres.roles.attributes.apply':
      case 'postgres.roles.passwordReset.preview':
      case 'postgres.roles.passwordReset.apply':
      case 'postgres.roles.rename.preview':
      case 'postgres.roles.rename.apply':
      case 'postgres.roles.tablePrivileges.preview':
      case 'postgres.roles.tablePrivileges.apply':
      case 'postgres.roles.columnPrivileges.preview':
      case 'postgres.roles.columnPrivileges.apply':
      case 'postgres.roles.scopedPrivileges.preview':
      case 'postgres.roles.scopedPrivileges.apply':
      case 'postgres.roles.membership.preview':
      case 'postgres.roles.membership.apply': {
        const {profile, owner, connectionRevision, ...request} = input;
        if (profile?.dialect !== 'postgresql' || profile.id !== request.connectionId || typeof owner !== 'string' || !owner ||
            !Number.isSafeInteger(connectionRevision) || connectionRevision < 0) throw Error('缺少可信的 PostgreSQL 角色授权来源');
        const connect = <T>(action: (connection: PostgresConnection) => Promise<T>, writing = false) =>
          this.use(profile, request.database, action, false, false, writing);
        if (command === 'postgres.roles.create.preview') return this.roleChanges.preview({...postgresRoleCreateDraftSchema.parse(request), kind: 'create', owner, connectionRevision}, connect);
        if (command === 'postgres.roles.create.apply') return this.roleChanges.apply('create', {...postgresRoleCreateApplySchema.parse(request), owner, connectionRevision}, connect);
        if (command === 'postgres.roles.password.preview') return this.roleChanges.preview({...postgresRolePasswordDraftSchema.parse(request), kind: 'password', owner, connectionRevision}, connect);
        if (command === 'postgres.roles.password.apply') return this.roleChanges.apply('password', {...postgresRolePasswordApplySchema.parse(request), owner, connectionRevision}, connect);
        if (command === 'postgres.roles.attributes.preview') return this.roleChanges.preview({...postgresRoleAttributesDraftSchema.parse(request), kind: 'attributes', owner, connectionRevision}, connect);
        if (command === 'postgres.roles.attributes.apply') return this.roleChanges.apply('attributes', {...postgresMembershipApplySchema.parse(request), owner, connectionRevision}, connect);
        if (command === 'postgres.roles.passwordReset.preview') return this.roleChanges.preview({...postgresRolePasswordResetDraftSchema.parse(request), kind: 'passwordReset', owner, connectionRevision}, connect);
        if (command === 'postgres.roles.passwordReset.apply') return this.roleChanges.apply('passwordReset', {...postgresRolePasswordApplySchema.parse(request), owner, connectionRevision}, connect);
        if (command === 'postgres.roles.rename.preview') return this.roleChanges.preview({...postgresRoleRenameDraftSchema.parse(request), kind: 'rename', owner, connectionRevision}, connect);
        if (command === 'postgres.roles.rename.apply') return this.roleChanges.apply('rename', {...postgresMembershipApplySchema.parse(request), owner, connectionRevision}, connect);
        if (command === 'postgres.roles.tablePrivileges.preview') return this.objectPrivileges.preview({...postgresTablePrivilegeDraftSchema.parse(request), owner, connectionRevision}, connect);
        if (command === 'postgres.roles.tablePrivileges.apply') return this.objectPrivileges.apply('table', {...postgresMembershipApplySchema.parse(request), owner, connectionRevision}, connect);
        if (command === 'postgres.roles.columnPrivileges.preview') return this.objectPrivileges.preview({...postgresColumnPrivilegeDraftSchema.parse(request), owner, connectionRevision}, connect);
        if (command === 'postgres.roles.columnPrivileges.apply') return this.objectPrivileges.apply('column', {...postgresMembershipApplySchema.parse(request), owner, connectionRevision}, connect);
        if (command === 'postgres.roles.scopedPrivileges.preview') return this.objectPrivileges.preview({...postgresScopedPrivilegeDraftSchema.parse(request), owner, connectionRevision}, connect);
        if (command === 'postgres.roles.scopedPrivileges.apply') return this.objectPrivileges.apply('scope', {...postgresMembershipApplySchema.parse(request), owner, connectionRevision}, connect);
        return command === 'postgres.roles.membership.preview'
          ? this.roleMembership.preview({...postgresMembershipPreviewSchema.parse(request), owner, connectionRevision}, connect)
          : this.roleMembership.apply({...postgresMembershipApplySchema.parse(request), owner, connectionRevision}, connect);
      }
      case 'postgres.roles.read': {
        const {profile, ...request} = input;
        const parsed = postgresRolesSchema.parse(request);
        if (profile?.dialect !== 'postgresql' || profile.id !== parsed.connectionId) throw Error('缺少可信的 PostgreSQL 角色目录连接');
        return this.trackedRead(parsed.taskId, profile, '角色目录', (read, check) =>
          read(parsed.database, connection => readPostgresRoles(connection, parsed, check)));
      }
      case 'postgres.queryRecordPage': {
        const { owner, connectionRevision, profile, ...raw } = input;
        const request = postgresQueryRecordPageSchema.parse(raw), session = this.sessions.get(request.sessionId);
        const rowIndices = 'rowIndices' in request ? request.rowIndices : 'rowIndex' in request ? [request.rowIndex] : [];
        const operation = 'operation' in request ? request.operation : 'update';
        const source = session?.queryRecord;
        const current = () => {
          const state = session?.managed.state();
          if (!session || this.sessions.get(request.sessionId) !== session || !source || session.queryRecord !== source ||
              source.executionId !== request.executionId || session.connectionId !== request.connectionId ||
              session.managed.database !== request.database || session.pending || session.closing ||
              !state?.transactionKnown || state.transactionOpen)
            throw Error('PostgreSQL 原查询结果已变化或原会话有活动事务');
        };
        current();
        if (profile?.dialect !== 'postgresql' || profile.id !== request.connectionId ||
            !source?.capabilities[operation === 'new' ? 'newRecord' : operation] ||
            rowIndices.some(index => !source.result.rows[index]))
          throw Error('PostgreSQL 原查询记录不可用');
        return this.use(profile, request.database, async connection => {
          const resolved = await resolvePostgresQueryRecord(connection, source);
          const target = { owner, connectionRevision, connectionId: request.connectionId, database: request.database,
            table: resolved.table, tabId: request.tabId };
          const page = await this.tables.recordPage(target, action => action(connection),
            (currentConnection, relation) => verifyPostgresQueryRecord(currentConnection, source, rowIndices, resolved, relation), current, operation);
          // 结果可以重复使用同一个别名，原表字段键只按已核验的来源位置返回。
          const keys = new Map(page.columns.map(column => [column.name, column.key]));
          return { table: resolved.table, page, columnKeys: resolved.columns.map(name => name === null ? null : keys.get(name) ?? null) };
        });
      }
      case 'postgres.resultOrigins': {
        const source = postgresResultOriginsSchema.parse(input), session = this.sessions.get(source.sessionId);
        const current = () => !!session && this.sessions.get(source.sessionId) === session && !session.closing && !session.managed.broken &&
          session.connectionId === source.connectionId && session.managed.database === source.database;
        if (!session || !current()) throw Error('PostgreSQL 查询来源的原会话已变化');
        if (session.originsReading) throw Error('该 PostgreSQL 查询会话正在读取来源目录');
        session.originsReading = true;
        // 仅在用户明确打开时独立读取，不干扰原查询事务或重跑用户 SQL。
        try {
          const origins = await this.use(session.managed.profile, source.database, connection => readPostgresResultOrigins(connection, source.columns));
          if (!current()) throw Error('PostgreSQL 查询来源的原会话已变化');
          return origins;
        } finally { session.originsReading = false; }
      }
      case 'postgres.structure.queryDefinition':
      case 'postgres.completion': {
        const { profile: _, ...request } = input;
        const definition = command === 'postgres.structure.queryDefinition' ? postgresQueryObjectDefinitionSchema.parse(request) : undefined;
        const completion = input as PostgresCompletionInput;
        if (input.sessionId) return definition
          ? this.readSessionCatalog<PostgresQueryObjectDefinition>(definition, connection => readPostgresQueryObjectDefinition(connection, definition), status => ({ status }))
          : this.readSessionCatalog<PostgresCompletionResult>(completion, connection => readPostgresCompletion(connection, completion, true),
              deferred => ({ items: [], incomplete: false, deferred }));
        const profile = input.profile as PostgresConnectionProfile | undefined;
        if (profile?.dialect !== 'postgresql' || profile.id !== input.connectionId) throw Error('缺少可信的 PostgreSQL 补全连接');
        const count = this.completionReads.get(profile.id) ?? 0;
        if (count >= 3) throw Error('该 PostgreSQL 连接的目录读取正忙');
        this.completionReads.set(profile.id, count + 1);
        try {
          return await this.use<PostgresCompletionResult | PostgresQueryObjectDefinition>(profile, input.database, connection => definition
            ? readPostgresQueryObjectDefinition(connection, definition)
            : readPostgresCompletion(connection, completion));
        } finally {
          const remaining = (this.completionReads.get(profile.id) ?? 1) - 1;
          if (remaining) this.completionReads.set(profile.id, remaining);
          else this.completionReads.delete(profile.id);
        }
      }
      case 'postgres.relationMaintenance.read':
      case 'postgres.relationMaintenance.preview':
      case 'postgres.relationMaintenance.apply':
      case 'postgres.partitionManage.read':
      case 'postgres.partitionManage.preview':
      case 'postgres.partitionManage.apply':
      case 'postgres.extensionManage.read':
      case 'postgres.extensionManage.preview':
      case 'postgres.extensionManage.apply':
      case 'postgres.databaseManage.read':
      case 'postgres.databaseManage.preview':
      case 'postgres.databaseManage.apply':
      case 'postgres.schemaManage.read':
      case 'postgres.schemaManage.preview':
      case 'postgres.schemaManage.apply':
      case 'postgres.createTable.schemas':
      case 'postgres.createTable.preview':
      case 'postgres.createTable.apply':
      case 'postgres.createTable.copy.preview':
      case 'postgres.createTable.copy.apply':
      case 'postgres.createTable.staged.preview':
      case 'postgres.createTable.staged.apply':
      case 'postgres.createTable.staged.release':
      case 'postgres.createTable.sqlite.preview':
      case 'postgres.createTable.sqlite.apply':
      case 'postgres.createTable.sqlite.release':
      case 'postgres.createView.preview':
      case 'postgres.createView.apply':
      case 'postgres.createView.inspectQuery':
      case 'postgres.editView.preview':
      case 'postgres.editView.apply':
      case 'postgres.tableManage.preview':
      case 'postgres.tableManage.apply':
      case 'postgres.viewManage.preview':
      case 'postgres.viewManage.apply':
      case 'postgres.materializedRefresh.preview':
      case 'postgres.materializedRefresh.apply':
      case 'postgres.sequence.preview':
      case 'postgres.routine.create.preview':
      case 'postgres.routine.create.apply':
      case 'postgres.routine.manage.preview':
      case 'postgres.routine.manage.apply':
      case 'postgres.sequence.manage.preview':
      case 'postgres.sequence.manage.apply':
      case 'postgres.sequence.apply': {
        const profile = input.profile as PostgresConnectionProfile | undefined;
        if (profile?.dialect !== 'postgresql' || profile.id !== input.connectionId || !input.owner ||
            !Number.isSafeInteger(input.connectionRevision)) throw Error('缺少可信的 PostgreSQL 建表连接和原文档');
        const connect = <T>(action: (connection: PostgresConnection) => Promise<T>, writing = false) =>
          this.use(profile, input.database, action, false, false, writing);
        if (command === 'postgres.relationMaintenance.read') return connect(async connection => {
          await preparePostgresSearchConnection(connection, input.database);
          return postgresRelationMaintenanceCatalog(connection, { connectionId: input.connectionId, database: input.database, table: input.table });
        });
        if (command === 'postgres.relationMaintenance.preview') {
          const { profile: _profile, ...draft } = input;
          return this.creations.prepareMaintenance(draft as Parameters<PostgresCreateTableWorkspace['prepareMaintenance']>[0], connect);
        }
        if (command === 'postgres.relationMaintenance.apply') {
          if (input.confirmed !== true) throw Error('请明确确认 PostgreSQL 关系维护');
          return this.creations.apply(input as Parameters<PostgresCreateTableWorkspace['apply']>[0], connect, 'relationMaintenance');
        }
        if (command === 'postgres.partitionManage.read') return connect(async connection => {
          await preparePostgresSearchConnection(connection, input.database);
          return postgresPartitionCatalog(connection, { connectionId: input.connectionId, database: input.database, table: input.table });
        });
        if (command === 'postgres.partitionManage.preview') {
          const { profile: _profile, ...draft } = input;
          return this.creations.preparePartition(draft as Parameters<PostgresCreateTableWorkspace['preparePartition']>[0], connect);
        }
        if (command === 'postgres.partitionManage.apply') {
          if (input.confirmed !== true) throw Error('请明确确认 PostgreSQL 分区操作');
          return this.creations.apply(input as Parameters<PostgresCreateTableWorkspace['apply']>[0], connect, 'partitionManage');
        }
        if (command === 'postgres.extensionManage.read') return connect(connection => postgresExtensionCatalog(connection, input.database));
        if (command === 'postgres.extensionManage.preview') {
          const { profile: _profile, ...draft } = input;
          return this.creations.prepareExtension(draft as Parameters<PostgresCreateTableWorkspace['prepareExtension']>[0], connect);
        }
        if (command === 'postgres.extensionManage.apply') {
          if (input.confirmed !== true) throw Error('请明确确认 PostgreSQL 扩展操作');
          return this.creations.apply(input as Parameters<PostgresCreateTableWorkspace['apply']>[0], connect, 'extensionManage');
        }
        if (command === 'postgres.databaseManage.read') return connect(connection => postgresDatabaseCatalog(connection, input.database));
        if (command === 'postgres.databaseManage.preview') {
          const { profile: _profile, ...draft } = input;
          return this.creations.prepareDatabase(draft as Parameters<PostgresCreateTableWorkspace['prepareDatabase']>[0], connect);
        }
        if (command === 'postgres.databaseManage.apply') {
          if (input.confirmed !== true) throw Error('请明确确认 PostgreSQL 数据库操作');
          return this.creations.apply(input as Parameters<PostgresCreateTableWorkspace['apply']>[0], connect, 'databaseManage');
        }
        if (command === 'postgres.schemaManage.read') return connect(connection => postgresSchemaCatalog(connection, input.database));
        if (command === 'postgres.schemaManage.preview') {
          const { profile: _profile, ...draft } = input;
          return this.creations.prepareSchema(draft as Parameters<PostgresCreateTableWorkspace['prepareSchema']>[0], connect);
        }
        if (command === 'postgres.schemaManage.apply') {
          if (input.confirmed !== true) throw Error('请明确确认 PostgreSQL Schema 操作');
          return this.creations.apply(input as Parameters<PostgresCreateTableWorkspace['apply']>[0], connect, 'schemaManage');
        }
        if (command === 'postgres.createTable.schemas') return connect(postgresCreateSchemas);
        if (command === 'postgres.createTable.preview') return this.creations.prepare(input as Parameters<PostgresCreateTableWorkspace['prepare']>[0], connect);
        if (command === 'postgres.createTable.copy.preview') {
          const { profile: _profile, ...draft } = input;
          return this.creations.prepareTableCopy(draft as Parameters<PostgresCreateTableWorkspace['prepareTableCopy']>[0], connect);
        }
        if (command === 'postgres.createTable.copy.apply') {
          if (input.confirmed !== true) throw Error('请明确确认 PostgreSQL 表复制');
          return this.applyTrackedTableCreate(input as Parameters<PostgresEngine['applyTrackedTableCreate']>[0], profile, 'tableCopy');
        }
        if (command === 'postgres.createTable.staged.preview') {
          const { profile: _profile, ...draft } = input;
          return this.creations.prepareStagedTable(draft as Parameters<PostgresCreateTableWorkspace['prepareStagedTable']>[0], connect);
        }
        if (command === 'postgres.createTable.staged.release') {
          return this.creations.releaseStagedTable(input as Parameters<PostgresCreateTableWorkspace['releaseStagedTable']>[0]);
        }
        if (command === 'postgres.createTable.staged.apply') {
          if (input.confirmed !== true || typeof input.taskId !== 'string') throw Error('请明确确认 PostgreSQL 暂存建表');
          return this.applyTrackedTableCreate(input as Parameters<PostgresEngine['applyTrackedTableCreate']>[0], profile, 'stagedTable');
        }
        if (command === 'postgres.createTable.sqlite.preview') {
          const { profile: _profile, ...draft } = input;
          const request = draft as Parameters<PostgresCreateTableWorkspace['prepareSqliteTable']>[0];
          if (request.snapshot) return this.trackedRead(request.taskId, profile, 'SQLite 新表 JSON 预检', (read, check) =>
            this.creations.prepareSqliteTable(request, action => read(request.database, async connection => {
              const result = await action(connection);
              check();
              return result;
            }), check));
          return this.creations.prepareSqliteTable(request, connect);
        }
        if (command === 'postgres.createTable.sqlite.release')
          return this.creations.releaseStagedTable(input as Parameters<PostgresCreateTableWorkspace['releaseStagedTable']>[0], 'sqliteTable');
        if (command === 'postgres.createTable.sqlite.apply') {
          if (input.confirmed !== true || typeof input.taskId !== 'string') throw Error('请明确确认 SQLite 新表传输');
          return this.applyTrackedTableCreate(input as Parameters<PostgresEngine['applyTrackedTableCreate']>[0], profile, 'sqliteTable',
            input.snapshot as import('./sqliteImportSnapshot').PostgresSqliteImportSource | undefined);
        }
        if (command === 'postgres.createView.preview') return this.creations.prepareView(input as Parameters<PostgresCreateTableWorkspace['prepareView']>[0], connect);
        if (command === 'postgres.createView.inspectQuery') {
          const { profile: _profile, owner: _owner, connectionRevision: _revision, ...request } = input;
          return connect(connection => inspectPostgresViewQuery(connection, request));
        }
        if (command === 'postgres.editView.preview') return this.creations.prepareViewEdit(input as Parameters<PostgresCreateTableWorkspace['prepareViewEdit']>[0], connect);
        if (command === 'postgres.tableManage.preview' || command === 'postgres.tableManage.apply') {
          const { profile: _profile, ...draft } = input;
          if (command === 'postgres.tableManage.preview')
            return this.creations.prepareTableManage(draft as Parameters<PostgresCreateTableWorkspace['prepareTableManage']>[0], connect);
          if (draft.confirmed !== true) throw Error('请明确确认 PostgreSQL 表管理操作');
          return this.creations.apply(draft as Parameters<PostgresCreateTableWorkspace['apply']>[0], connect, 'tableManage');
        }
        if (command === 'postgres.viewManage.preview') return this.creations.prepareViewManage(input as Parameters<PostgresCreateTableWorkspace['prepareViewManage']>[0], connect);
        if (command === 'postgres.materializedRefresh.preview') return this.creations.prepareMaterializedRefresh(input as Parameters<PostgresCreateTableWorkspace['prepareMaterializedRefresh']>[0], connect);
        if (command === 'postgres.sequence.preview') return this.creations.prepareSequence(input as Parameters<PostgresCreateTableWorkspace['prepareSequence']>[0], connect);
        if (command === 'postgres.sequence.manage.preview' || command === 'postgres.routine.create.preview' || command === 'postgres.routine.manage.preview') {
          const { profile: _profile, ...draft } = input;
          if (command === 'postgres.routine.create.preview') return this.creations.prepareRoutine(draft as Parameters<PostgresCreateTableWorkspace['prepareRoutine']>[0], connect);
          if (command === 'postgres.routine.manage.preview') return this.creations.prepareRoutineManage(draft as Parameters<PostgresCreateTableWorkspace['prepareRoutineManage']>[0], connect);
          return this.creations.prepareSequenceManage(draft as Parameters<PostgresCreateTableWorkspace['prepareSequenceManage']>[0], connect);
        }
        return this.creations.apply(input as Parameters<PostgresCreateTableWorkspace['apply']>[0], connect,
          command === 'postgres.routine.manage.apply' ? 'routineManage' : command === 'postgres.routine.create.apply' ? 'routineCreate' : command === 'postgres.sequence.manage.apply' ? 'sequenceManage' : command === 'postgres.sequence.apply' ? 'sequence' : command === 'postgres.materializedRefresh.apply' ? 'materializedRefresh' : command === 'postgres.viewManage.apply' ? 'viewManage' : command === 'postgres.editView.apply' ? 'viewEdit' : command === 'postgres.createView.apply' ? 'view' : 'table');
      }
      case 'postgres.queryBuilder.catalogue':
      case 'postgres.queryBuilder.describe':
      case 'postgres.queryBuilder.describeJoin':
      case 'postgres.queryBuilder.joinKeys':
      case 'postgres.queryBuilder.inspect': {
        const { profile, ...request } = input;
        if (profile?.dialect !== 'postgresql' || profile.id !== request.connectionId) throw Error('缺少可信的 PostgreSQL 查询构建连接');
        if (command === 'postgres.queryBuilder.catalogue') {
          const { database } = postgresQueryBuilderCatalogueSchema.parse(request);
          return this.use(profile, database, connection => postgresQueryBuilderCatalogue(connection, database));
        }
        if (command === 'postgres.queryBuilder.describe') {
          const target = postgresQueryBuilderTargetSchema.parse(request);
          return this.use(profile, target.database, connection => describePostgresQueryBuilder(connection, target));
        }
        if (command === 'postgres.queryBuilder.describeJoin') {
          const target = postgresQueryBuilderDescribeJoinSchema.parse(request);
          return this.use(profile, target.database, connection => describePostgresQueryBuilderJoin(connection, target));
        }
        if (command === 'postgres.queryBuilder.joinKeys') {
          const target = postgresQueryBuilderJoinKeysSchema.parse(request);
          return this.use(profile, target.database, connection => readPostgresQueryBuilderJoinKeys(connection, target));
        }
        const design = postgresQueryBuilderInspectSchema.parse(request);
        return this.use(profile, design.database, connection => inspectPostgresQueryBuilder(connection, design));
      }
      case 'postgres.sequence.read':
      case 'postgres.sequence.targets':
      case 'postgres.routine.read':
      case 'postgres.routine.dependencies':
      case 'postgres.routine.ownerTargets':
      case 'postgres.structure.dependencies':
      case 'postgres.structure.definition':
      case 'postgres.storage.read':
      case 'postgres.storage.detail':
      case 'postgres.structure.read': {
        const profile = input.profile as PostgresConnectionProfile | undefined;
        if (profile?.dialect !== 'postgresql' || profile.id !== input.connectionId) throw Error('缺少可信的PostgreSQL结构连接');
        if (command === 'postgres.storage.read' || command === 'postgres.storage.detail') {
          const { profile: _, ...request } = input;
          return this.use(profile, input.database, async connection => {
            await preparePostgresSearchConnection(connection, input.database);
            return command === 'postgres.storage.read'
              ? readPostgresStorage(connection, postgresStorageReadSchema.parse(request))
              : readPostgresStorageDetail(connection, postgresStorageDetailSchema.parse(request));
          });
        }
        if (command === 'postgres.structure.definition') {
          const { profile: _, ...request } = input;
          const target = postgresDefinitionReadSchema.parse(request);
          return this.use(profile, target.database, async connection => {
            await preparePostgresSearchConnection(connection, target.database);
            return readPostgresDefinitionText(connection, target);
          });
        }
        if (command === 'postgres.sequence.read') return this.use(profile, input.database,
          async connection => (await readPostgresSequence(connection, input.table)).info);
        if (command === 'postgres.sequence.targets') return this.use(profile, input.database, async connection => {
          const original = await readPostgresSequence(connection, input.table);
          if (original.info.stamp !== input.stamp) throw Error('原序列已变化，请刷新详情后继续');
          return postgresSequenceTargets(connection, original, input.kind, input.search);
        });
        if (command === 'postgres.structure.dependencies')
          return this.use(profile, input.database, connection => readPostgresDependencies(connection, input.table));
        if (command === 'postgres.routine.dependencies')
          return this.use(profile, input.database, connection => readPostgresRoutineDependencies(connection, {
            connectionId: input.connectionId, database: input.database, kind: input.kind, name: input.name, stamp: input.stamp,
          }));
        if (command === 'postgres.routine.ownerTargets')
          return this.use(profile, input.database, connection => readPostgresRoutineOwnerTargets(connection, {
            connectionId: input.connectionId, database: input.database, kind: input.kind, name: input.name,
            stamp: input.stamp, search: input.search,
          }));
        if (command === 'postgres.routine.read')
          return this.use(profile, input.database, connection => readPostgresRoutine(connection, {
            connectionId: input.connectionId, database: input.database, kind: input.kind, name: input.name,
          }));
        return this.use(profile, input.database, connection => readPostgresStructure(connection, input.table, input.includeCompareKeys === true ? true : undefined));
      }
      case 'postgres.columnEdit.preview':
      case 'postgres.columnEdit.apply':
      case 'postgres.indexEdit.preview':
      case 'postgres.indexEdit.apply':
      case 'postgres.keyEdit.preview':
      case 'postgres.keyEdit.apply':
      case 'postgres.foreignEdit.targets':
      case 'postgres.foreignEdit.preview':
      case 'postgres.foreignEdit.apply':
      case 'postgres.checkEdit.preview':
      case 'postgres.checkEdit.apply': {
        const profile = input.profile as PostgresConnectionProfile | undefined;
        if (profile?.dialect !== 'postgresql' || profile.id !== input.connectionId || !input.owner ||
            !Number.isSafeInteger(input.connectionRevision)) throw Error('缺少可信的 PostgreSQL 结构编辑来源');
        const connect = <T>(action: (connection: PostgresConnection) => Promise<T>, writing = false) =>
          this.use(profile, input.database, action, false, false, writing);
        if (command === 'postgres.foreignEdit.targets')
          return connect(connection => readPostgresForeignTargets(connection, input.search));
        if (command === 'postgres.foreignEdit.preview')
          return this.foreignEdits.preview(input as Parameters<PostgresStructureEditWorkspace<PostgresForeignPreviewInput>['preview']>[0], connect);
        if (command === 'postgres.checkEdit.preview')
          return this.checkEdits.preview(input as Parameters<PostgresStructureEditWorkspace<PostgresCheckPreviewInput>['preview']>[0], connect);
        if (command === 'postgres.columnEdit.preview')
          return this.columnEdits.preview(input as Parameters<PostgresStructureEditWorkspace<PostgresColumnPreviewInput>['preview']>[0], connect);
        if (command === 'postgres.indexEdit.preview')
          return this.indexEdits.preview(input as Parameters<PostgresStructureEditWorkspace<PostgresIndexPreviewInput>['preview']>[0], connect);
        if (command === 'postgres.keyEdit.preview')
          return this.keyEdits.preview(input as Parameters<PostgresStructureEditWorkspace<PostgresKeyPreviewInput>['preview']>[0], connect);
        const workspace = command === 'postgres.columnEdit.apply' ? this.columnEdits :
          command === 'postgres.indexEdit.apply' ? this.indexEdits :
          command === 'postgres.keyEdit.apply' ? this.keyEdits :
          command === 'postgres.foreignEdit.apply' ? this.foreignEdits : this.checkEdits;
        return workspace.apply(input as Parameters<typeof workspace.apply>[0], connect);
      }
      case 'postgres.compareData': return this.compareData(input);
      case 'postgres.compareData.batchPreview': return this.previewBatchSync(input);
      case 'postgres.compareData.batchApply': return this.applyBatchSync(input);
      case 'postgres.compareData.reviewSql': return this.reviewSyncSql(input);
      case 'postgres.compareData.syncPreview': return this.previewSync(input);
      case 'postgres.compareData.syncApply': return this.applySync(input);
      case 'postgres.backup.catalogue': {
        const profile = input.profile as PostgresConnectionProfile;
        if (profile?.dialect !== 'postgresql' || profile.id !== input.connectionId) throw Error('缺少可信的 PostgreSQL 备份连接');
        return this.use(profile, input.database, readPostgresBackupCatalogue);
      }
      case 'postgres.backup.nativeCatalogue': {
        const profile = input.profile as PostgresConnectionProfile;
        if (profile?.dialect !== 'postgresql' || profile.id !== input.connectionId) throw Error('缺少可信的 PostgreSQL 备份连接');
        return this.use(profile, input.database, connection => readPostgresNativeBackupCatalogue(connection, input.database));
      }
      case 'postgres.backup.database': {
        const profile = input.profile as PostgresConnectionProfile;
        if (profile?.dialect !== 'postgresql' || profile.id !== input.connectionId || !input.tool)
          throw Error('缺少可信的 PostgreSQL 数据库备份连接及原生工具');
        return this.exportDatabase(input as PostgresDatabaseBackupRequest, profile);
      }
      case 'postgres.sqlFile.execute': {
        const profile = input.profile as PostgresConnectionProfile;
        if (profile?.dialect !== 'postgresql' || profile.id !== input.connectionId || Boolean(input.source) === Boolean(input.archiveSource))
          throw Error('缺少可信的 PostgreSQL 文件连接及来源');
        return this.runSqlFile(input, profile);
      }
      case 'postgres.sqlFile.target': {
        const profile = input.profile as PostgresConnectionProfile;
        if (profile?.dialect !== 'postgresql' || profile.id !== input.connectionId)
          throw Error('缺少可信的 PostgreSQL 恢复连接');
        return this.use(profile, input.database, connection => readPostgresRestoreTarget(connection, input.database, input.newDatabase, true));
      }
      case 'postgres.compareData.catalogue': {
        const profile = input.profile as PostgresConnectionProfile;
        if (profile?.dialect !== 'postgresql' || profile.id !== input.connectionId) throw Error('缺少可信的 PostgreSQL 比较连接');
        return this.use(profile, input.database, async managed => {
          if (input.table) {
            const relation = await readRelation(managed, input.table);
            if (!['r', 'p'].includes(relation.kind)) throw Error('字段映射只支持 PostgreSQL 普通表或分区表');
            return relation.columns.map(column => column.name);
          }
          if (Array.isArray(input.checkCreation)) {
            // 按准确限定名检查所有关系占用，覆盖普通目录未列出的索引、序列及物化视图。
            const targets = (input.checkCreation as string[]).map(label => {
              const { schema, name } = postgresRelationName(label);
              return { label, schema_name: schema, relation_name: name };
            });
            const result = await managed.query(`
              SELECT item.label
              FROM pg_catalog.jsonb_to_recordset($1::jsonb) AS item(label text, schema_name text, relation_name text)
              LEFT JOIN pg_catalog.pg_namespace n ON n.nspname::text = item.schema_name
              WHERE n.oid IS NULL OR NOT pg_catalog.has_schema_privilege(n.oid, 'USAGE')
                OR NOT pg_catalog.has_schema_privilege(n.oid, 'CREATE')
                OR EXISTS (SELECT FROM pg_catalog.pg_class c WHERE c.relnamespace = n.oid AND c.relname::text = item.relation_name)
            `, [JSON.stringify(targets)], { rows: targets.length, bytes: 128 * 1024 });
            if (result.truncated || result.rows.some(row => typeof row.c0 !== 'string')) throw Error('补建目标目录回包不完整');
            return result.rows.map(row => String(row.c0));
          }
          const sql = input.database ? `
            SELECT n.nspname, c.relname
            FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON c.relnamespace = n.oid
            WHERE ${input.views === true ? "c.relkind = 'v' AND c.relpersistence = 'p'" : "c.relkind IN ('r','p')"}
              AND n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
              AND pg_catalog.has_schema_privilege(n.oid, 'USAGE')
              AND (pg_catalog.has_table_privilege(c.oid, 'SELECT') ${input.views === true ? "OR pg_catalog.pg_has_role(c.relowner, 'USAGE')" : ''})
            ORDER BY n.nspname, c.relname LIMIT 10001
          ` : `
            SELECT datname FROM pg_catalog.pg_database
            WHERE datallowconn AND NOT datistemplate AND pg_catalog.has_database_privilege(datname,'CONNECT')
            ORDER BY datname LIMIT 10001
          `;
          const result = await managed.query(sql, undefined, { rows: 10000, bytes: 4 * 1024 * 1024 });
          if (result.truncated) throw Error('PostgreSQL 比较目录超过显示预算');
          return result.rows.map(row => input.database ? postgresIdentifier(String(row.c0)) + '.' + postgresIdentifier(String(row.c1)) : String(row.c0));
        });
      }
      case 'postgres.tableTransfer.preview':
      case 'postgres.tableTransfer.apply': return this.transferTable(input, command.endsWith('.apply'));
      case 'postgres.tableTransfer.batch.preview':
      case 'postgres.tableTransfer.batch.apply': return this.transferTableBatch(input, command.endsWith('.apply'));
      case 'postgres.structureCompare.catalogue': {
        const profile = input.profile as PostgresConnectionProfile;
        if (profile?.dialect !== 'postgresql' || profile.id !== input.connectionId) throw Error('缺少可信的 PostgreSQL 比较连接');
        const load = (connection: PostgresConnection) => Array.isArray(input.occupiedNames)
          ? readPostgresStructureOccupants(connection, input.occupiedNames as string[]) : readPostgresStructureCatalogue(connection, input.schema);
        return input.taskId ? this.trackedRead(input.taskId, profile, '结构目录', read => read(input.database, load)) : this.use(profile, input.database, load);
      }
      case 'postgres.structureCompare.schemas': {
        const profile = input.profile as PostgresConnectionProfile;
        if (profile?.dialect !== 'postgresql' || profile.id !== input.connectionId) throw Error('缺少可信的 PostgreSQL 比较连接');
        return input.taskId ? this.trackedRead(input.taskId, profile, '结构目录', read => read(input.database, readPostgresStructureSchemas)) :
          this.use(profile, input.database, readPostgresStructureSchemas);
      }
      case 'postgres.structureCompare.dependencies': {
        const { profile, ...request } = input;
        const draft = postgresStructureDependenciesSchema.parse(request);
        const connection = profile as PostgresConnectionProfile | undefined;
        if (connection?.dialect !== 'postgresql' || connection.id !== draft.connectionId) throw Error('缺少可信的 PostgreSQL 依赖目录连接');
        const load = (managed: PostgresConnection) => readPostgresStructureDependencies(managed, draft.objects);
        return draft.taskId ? this.trackedRead(draft.taskId, connection, '结构依赖', read => read(draft.database, load)) : this.use(connection, draft.database, load);
      }
      case 'postgres.structureCompare.read': return this.compareStructure(input, 'read');
      case 'postgres.structureCompare.preview': return this.compareStructure(input, 'preview');
      case 'postgres.structureCompare.apply': return this.compareStructure(input, 'apply');
      case 'postgres.structureCompare.batch.preview':
      case 'postgres.structureCompare.batch.apply': return this.syncStructureBatch(input, command.endsWith('.apply'));
      case 'postgres.structureCompare.view.read': return this.compareView(input, 'read');
      case 'postgres.structureCompare.view.preview': return this.compareView(input, 'preview');
      case 'postgres.structureCompare.view.apply': return this.compareView(input, 'apply');
      case 'postgres.structureCompare.view.batch.preview':
      case 'postgres.structureCompare.view.batch.apply': return this.createViewBatch(input, command.endsWith('.apply'));
      case 'postgres.workbookExport': {
        const profile = input.profile as PostgresConnectionProfile | undefined;
        if (profile?.dialect !== 'postgresql' || profile.id !== input.connectionId || !Number.isSafeInteger(input.connectionRevision))
          throw Error('缺少可信的 PostgreSQL 导出连接');
        const request = input as PostgresWorkbookExportRequest;
        return this.runFileExport(request, profile, (connect, check, publish, progress) =>
          exportPostgresWorkbook(request, connect, check, publish, progress), true);
      }
      case 'postgres.query.export': {
        const profile = input.profile as PostgresConnectionProfile | undefined;
        if (profile?.dialect !== 'postgresql' || profile.id !== input.connectionId || !Number.isSafeInteger(input.connectionRevision))
          throw Error('缺少可信的 PostgreSQL 导出连接');
        const request = input as PostgresQueryExportRequest;
        return this.runFileExport(request, profile, (connect, check, publish, progress) =>
          exportPostgresQuery(request, connect, check, publish, progress), true);
      }
      case 'postgres.table.related':
      case 'postgres.table.page':
      case 'postgres.table.collect':
      case 'postgres.table.draft.restoreVerified':
      case 'postgres.table.values':
      case 'postgres.table.statistics':
      case 'postgres.table.histogram':
      case 'postgres.table.calendar':
      case 'postgres.table.references':
      case 'postgres.table.apply':
      case 'postgres.table.filteredUpdate':
      case 'postgres.table.filteredDelete':
      case 'postgres.table.recordMatchKeys':
      case 'postgres.table.recordMatchPreview':
      case 'postgres.table.importKeys':
      case 'postgres.table.import':
      case 'postgres.table.export': {
        if (command === 'postgres.table.related' && input.operation === 'close')
          return this.tables.closeRelated(input as Parameters<PostgresTableWorkspace['closeRelated']>[0]);
        const profile = input.profile as PostgresConnectionProfile | undefined;
        const backupSet = command === 'postgres.table.export' && input.format === 'sql-backup-set';
        if (profile?.dialect !== 'postgresql' || profile.id !== input.connectionId || !backupSet && !input.owner ||
            !Number.isSafeInteger(input.connectionRevision)) throw Error('缺少可信的PostgreSQL表页连接及原文档');
        const connect = <T>(action: (connection: PostgresConnection) => Promise<T>, writing = false) =>
          this.use(profile, input.database, action, false, false, writing);
        if (command === 'postgres.table.draft.restoreVerified')
          return this.tables.restoreDraft(input as Parameters<PostgresTableWorkspace['restoreDraft']>[0], connect);
        if (command === 'postgres.table.related') return input.operation === 'edit'
          ? this.tables.relatedEdit(input as Parameters<PostgresTableWorkspace['relatedEdit']>[0], connect)
          : this.tables.relatedPage(input as Parameters<PostgresTableWorkspace['relatedPage']>[0], connect);
        if (command === 'postgres.table.export') return this.exportTable(input as PostgresTableExportRequest | PostgresBackupSetRequest, profile);
        if (command === 'postgres.table.collect') return this.tables.collect(input as Parameters<PostgresTableWorkspace['collect']>[0], connect);
        if (command === 'postgres.table.import') return this.importTable(input as PostgresTableImportRequest, profile);
        if (command === 'postgres.table.importKeys') return this.tables.importKeys(input as Parameters<PostgresTableWorkspace['importKeys']>[0], connect);
        if (command === 'postgres.table.recordMatchKeys') return this.tables.recordMatchKeys(input as Parameters<PostgresTableWorkspace['recordMatchKeys']>[0], connect);
        if (command === 'postgres.table.recordMatchPreview') return this.tables.previewRecordMatch(input as Parameters<PostgresTableWorkspace['previewRecordMatch']>[0], connect);
        if (command === 'postgres.table.references') return this.tables.references(input as Parameters<PostgresTableWorkspace['references']>[0], connect);
        if (command === 'postgres.table.values') return this.tables.values(input as Parameters<PostgresTableWorkspace['values']>[0], connect);
        if (command === 'postgres.table.statistics') return this.tables.statistics(input as Parameters<PostgresTableWorkspace['statistics']>[0], connect);
        if (command === 'postgres.table.histogram') return this.tables.histogram(input as Parameters<PostgresTableWorkspace['histogram']>[0], connect);
        if (command === 'postgres.table.calendar') return this.tables.calendar(input as Parameters<PostgresTableWorkspace['calendar']>[0], connect);
        if (command === 'postgres.table.filteredUpdate') return this.tables.previewFilteredUpdate(input as Parameters<PostgresTableWorkspace['previewFilteredUpdate']>[0], connect);
        if (command === 'postgres.table.filteredDelete') return this.tables.previewFilteredDelete(input as Parameters<PostgresTableWorkspace['previewFilteredDelete']>[0], connect);
        if (command === 'postgres.table.page') {
          const page = input as Parameters<PostgresTableWorkspace['page']>[0];
          if (!page.searchRecordRef) return this.tables.page(page, connect);
          const records = this.dataSearch?.records;
          if (!records) throw Error('PostgreSQL 搜索记录来源不可用');
          const locator = { connectionId: page.connectionId, taskId: page.tabId, recordRef: page.searchRecordRef };
          const entry = records.lookup(locator), target = entry.metadata.target;
          if (!entry.postgresIdentity || target.kind !== 'table' || target.database !== page.database || target.table !== page.table)
            throw Error('PostgreSQL 搜索记录不属于当前库表');
          const { owner, connectionRevision, connectionId, database, table, tabId } = page;
          return this.tables.recordPage({ owner, connectionRevision, connectionId, database, table, tabId }, connect,
            async connection => {
              const { original, checkServer } = await verifyPostgresSearchEdit(connection, entry);
              return { originals: [original], checkServer };
            }, () => {
              if (records.lookup(locator) !== entry) throw Error('原搜索记录引用已变化，请重新搜索');
            });
        }
        return this.tables.apply(input as Parameters<PostgresTableWorkspace['apply']>[0], connect);
      }
      case 'postgres.table.preview':
        if (this.stopping || this.closing.has(input.connectionId)) throw Error('PostgreSQL连接正在关闭');
        return this.tables.preview(input as Parameters<PostgresTableWorkspace['preview']>[0]);
      case 'postgres.table.draft.capture':
        return this.tables.captureDraft(input as Parameters<PostgresTableWorkspace['captureDraft']>[0]);
      case 'postgres.table.release':
        return this.tables.release(input as Parameters<PostgresTableWorkspace['release']>[0]);
      case 'serverMonitor.read': {
        const { profile, ...request } = input;
        if (profile?.dialect !== 'postgresql' || profile.id !== request.connectionId) throw Error('监控需要准确的已保存 PostgreSQL 连接');
        return this.monitor(request as ServerMonitorInput, profile);
      }
      case 'search.structure': case 'search.structureContinue': {
        const { profile, ...request } = input;
        if (profile?.dialect !== 'postgresql' || profile.id !== request.connectionId) throw Error('结构搜索需要准确的已保存 PostgreSQL 连接');
        const search = (state: import('../structureSearch').StructureSearchState) =>
          this.trackedRead(request.taskId, profile, '结构搜索', (read, check) => readPostgresStructureSearchPage(state, read, check));
        return command === 'search.structure' ? this.structureSearches.startPage(request, 'postgresql', search)
          : this.structureSearches.nextPage(request, 'postgresql', search);
      }
      case 'search.catalogue': case 'search.dataStart': case 'search.recordRead': {
        const { profile, ...request } = input;
        const services = this.dataSearch;
        if (!services || profile?.dialect !== 'postgresql' || profile.id !== request.connectionId)
          throw Error('数据搜索需要准确的已保存 PostgreSQL 连接');
        if (command === 'search.catalogue') {
          const scope = dataSearchCatalogueSchema.parse(request);
          return this.trackedRead(scope.taskId, profile, '搜索范围', read =>
            read('database' in scope ? scope.database : undefined, connection => readPostgresDataSearchCatalogue(connection, scope)));
        }
        if (command === 'search.dataStart') {
          const scope = dataSearchInputSchema.parse(request);
          if (scope.dialect !== 'postgresql') throw Error('数据搜索方言与保存的连接不匹配');
          return services.tasks.startScan(scope, scan => this.trackedRead(scope.taskId, profile, '数据搜索', (read, check) =>
            scan(postgresDataSearchSource(scope, services.records, read, check)), true));
        }
        const locator = dataSearchRecordReadSchema.parse(request);
        const entry = services.records.lookup(locator);
        if (!entry.postgresIdentity) throw Error('记录定位方言与保存的连接不匹配');
        const result = await this.trackedRead(locator.taskId, profile, '命中记录', read =>
          read(entry.metadata.target.database, connection => readPostgresDataSearchRecord(connection, entry)));
        if (services.records.lookup(locator) !== entry) throw Error('原搜索记录引用已变化，请重新搜索');
        return result;
      }
      case 'serverMonitor.signal': {
        const { profile, signalTarget, ...request } = input;
        const action = serverMonitorSignalSchema.parse(request);
        if (profile?.dialect !== 'postgresql' || profile.id !== action.connectionId || signalTarget?.dialect !== 'postgresql' || signalTarget.pid !== action.pid)
          throw Error('会话操作需要主进程核准的 PostgreSQL 快照和目标');
        return this.monitorSignal(action, profile, signalTarget);
      }
      case 'connections.test':
        return this.use(input as PostgresConnectionProfile, undefined, async (m) => ({
          version: m.version,
          dialect: 'postgresql',
          connectionId: m.processId,
        }));
      case 'connections.open': {
        const profile = input.profile as PostgresConnectionProfile;
        if (profile?.dialect !== 'postgresql' || profile.id !== input.id)
          throw Error('Main未提供准确PostgreSQL配置');
        return this.use(profile, undefined, async (m) => {
          this.profiles.set(profile.id, profile);
          return { version: m.version, dialect: 'postgresql', connectionId: m.processId };
        });
      }
      case 'connections.close':
        return this.closeConnection(input.id);
      case 'sessions.open':
        return this.use(
          this.profile(input.connectionId),
          input.database,
          async (managed) => {
            const id = 'postgres-session-' + randomUUID();
            this.sessions.set(id, { id, connectionId: input.connectionId, managed });
            return { sessionId: id };
          },
          true,
        );
      case 'sessions.close': {
        const session = this.sessions.get(input.sessionId);
        if (session) await this.closeSession(session);
        return;
      }
      case 'query.cancel': {
        const transfer = this.transfers.get(input.taskId);
        if (transfer) { await this.cancelTransfer(transfer); return; }
        const task = this.tasks.get(input.taskId);
        if (task) await this.cancel(task);
        return;
      }
      case 'query.sessionState': {
        const s = this.sessions.get(input.sessionId);
        if (!s) throw Error('PostgreSQL会话不存在');
        const state = s.managed.state();
        if (s.completion) return { ...state, transactionOpen: false, transactionFailed: false,
          transactionKnown: !s.pending && !s.closing && !state.broken };
        // 导航只读 ParameterStatus 缓存，事务期间也不会发送额外 SQL。
        const transactionKnown = !s.pending && !s.closing && state.transactionKnown;
        return { ...state, transactionKnown, ...(transactionKnown && !state.broken
          ? { standardConformingStrings: s.managed.standardStrings } : {}) };
      }
      case 'query.parameterNames':
        return this.session(input.sessionId, async (s) => {
          const plan = postgresParameterPlan(postgresQueryParameterSource(input.sql, s.managed.standardStrings, input.currentStatement?.offset));
          return {
            names: plan.names,
            warnings: [],
            maxDecimalScale: 38,
            allowTimeEndpointFraction: false,
            ansiQuotes: true,
            ansiQuotesKnown: true,
            noBackslashEscapes: s.managed.standardStrings,
            noBackslashEscapesKnown: true,
          };
        });
      case 'query.execute':
      case 'query.executeParameterized':
      case 'postgres.explain':
        return this.session(input.sessionId, (s) => this.execute(s, input, command === 'postgres.explain'), true);
      case 'postgres.analyzePreview':
        return this.session(input.sessionId, async s => {
          if (s.managed.state().transactionFailed) throw Error('PostgreSQL事务已失败，请先明确回滚');
          const { source, sql, sourceRange } = postgresAnalyzeSql(input.sql, s.managed.standardStrings, input.currentStatement?.offset);
          const token = randomUUID();
          s.analysis = { token, sql, sourceRange, expiresAt: Date.now() + 120000 };
          return { source, token };
        });
      case 'postgres.analyze':
        return this.session(input.sessionId, async s => {
          const permit = s.analysis;
          if (!permit || permit.token !== input.token || input.acknowledged !== true || permit.expiresAt <= Date.now())
            throw Error('PostgreSQL实际分析确认已失效，请重新预览');
          s.analysis = undefined;
          const outcome = await this.execute(s, input, false, permit.sql);
          return outcome.analysis ? { ...outcome, analysisSourceRange: permit.sourceRange } : outcome;
        }, true, true);
      case 'postgres.analyzeDiscard': {
        const s = this.sessions.get(input.sessionId);
        // 取消仅撤销原令牌，不影响同会话较新的预览或在途 SQL。
        if (s?.analysis && s.analysis.token === input.token) s.analysis = undefined;
        return;
      }
      case 'query.transaction':
        return this.session(input.sessionId, async (s) => {
          if (input.action === 'commit' && s.managed.state().transactionFailed)
            throw Error('PostgreSQL事务已失败，请明确回滚');
          await s.managed.query(
            input.action === 'begin' ? 'BEGIN' : input.action === 'commit' ? 'COMMIT' : 'ROLLBACK',
            undefined,
            { rows: 0, bytes: 65536 },
          );
        });
      case 'postgres.transactionSettings.read':
      case 'postgres.transactionSettings.apply':
        return this.session(input.sessionId, session => this.sessionSetting(session, input, '事务默认值', check =>
          command === 'postgres.transactionSettings.apply'
            ? applyPostgresTransactionSettings(session.managed, input.expected, input.defaults, check)
            : readPostgresTransactionSettings(session.managed, check)), true);
      case 'postgres.searchPath.read':
      case 'postgres.searchPath.apply':
        return this.session(input.sessionId, session => this.sessionSetting(session, input, '搜索路径', check =>
          command === 'postgres.searchPath.apply'
            ? applyPostgresSearchPath(session.managed, input.expected, input.change, check)
            : readPostgresSearchPath(session.managed, check)), true);
      case 'postgres.queryTimeouts.read':
      case 'postgres.queryTimeouts.apply':
        return this.session(input.sessionId, session => this.sessionSetting(session, input, '查询超时', check =>
          command === 'postgres.queryTimeouts.apply'
            ? applyPostgresQueryTimeouts(session.managed, input.expected, input.change, check)
            : readPostgresQueryTimeouts(session.managed, check)), true);
      case 'postgres.table.sqliteTransferSnapshot': {
        // 来源不要求打开 PostgreSQL 表标签，连接和文件身份由原 SQLite 文档持有的 Main 任务注入。
        const profile = input.profile as PostgresConnectionProfile | undefined;
        if (profile?.dialect !== 'postgresql' || profile.id !== input.connectionId) throw Error('缺少可信的 PostgreSQL 来源连接');
        return this.sqliteTransferSnapshot(input as Parameters<PostgresEngine['sqliteTransferSnapshot']>[0], profile);
      }
      case 'metadata.databases':
        return this.use(this.profile(input.connectionId), undefined, async (m) =>
          (
            await m.query(
              "SELECT datname FROM pg_catalog.pg_database WHERE datallowconn AND NOT datistemplate AND has_database_privilege(datname,'CONNECT') ORDER BY datname",
              undefined,
              { rows: 10000, bytes: 4 * 1024 * 1024 },
            )
          ).rows.map((r) => r.c0),
        );
      case 'metadata.tableElements': {
        const profile = input.profile as PostgresConnectionProfile | undefined;
        if (profile?.dialect !== 'postgresql' || profile.id !== input.connectionId) throw Error('缺少可信的 PostgreSQL 表结构连接');
        return this.use(profile, input.database, async (connection): Promise<TableElements> => {
          const relation = await readPostgresStructure(connection, input.table);
          if (relation.kind === 'v' || relation.kind === 'm') throw Error('目标已变为视图，请刷新对象树');
          const primary = new Set(relation.constraints.find(constraint => constraint.kind === 'p')?.keyColumns ?? []);
          return {
            columns: relation.columns.map(column => ({ name: column.name, type: column.type, primary: primary.has(column.name), generated: !!column.generation })),
            indexes: relation.indexes.map(index => ({ name: index.name, primary: index.primary, unique: index.unique })),
            foreignKeys: relation.constraints.filter(constraint => constraint.kind === 'f').map(({ name, foreign }) => ({
              name, reference: foreign ? { namespace: foreign.schema, table: foreign.table, pairs: foreign.pairs } : undefined,
            })),
          };
        });
      }
      case 'metadata.objects':
        return this.use(this.profile(input.connectionId), input.database, async m => {
          const tableDetails = input.tableDetails === true;
          // 分区父表可有行数估算，但无本地文件。空间读取只针对可读的本地普通表和叶分区。
          const readable = "c.relkind IN ('r','p') AND c.relpersistence IN ('p','u') AND pg_catalog.has_table_privilege(c.oid,'SELECT')";
          const local = `c.relkind = 'r' AND ${readable}`;
          const properties = `, c.relispartition::text,
            CASE WHEN ${readable} AND c.reltuples >= 0 THEN round(c.reltuples::double precision)::numeric::text END,
            CASE WHEN ${local} THEN pg_catalog.pg_table_size(c.oid)::text END,
            CASE WHEN ${local} THEN pg_catalog.pg_indexes_size(c.oid)::text END,
            CASE WHEN c.relkind IN ('r','p','f') THEN
              left(pg_catalog.obj_description(c.oid,'pg_class'), 512) END`;
          const result = await m.query(
              `SELECT n.nspname,c.relname,c.relkind${tableDetails ? properties : ''} FROM pg_catalog.pg_class c
               JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
               WHERE (CASE WHEN c.relkind = 'S' THEN c.relpersistence IN ('p','u') AND n.nspname !~ '^pg_'
                    AND (${postgresSequenceVisibleSql}) ELSE c.relkind IN ('r','p','v','m','f') END)
                 AND n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg_toast%'
                 AND has_schema_privilege(n.oid,'USAGE') ORDER BY n.nspname,c.relname${tableDetails ? ' LIMIT 10001' : ''}`,
              undefined,
              tableDetails ? { rows: 10001, bytes: 24 * 1024 * 1024 } : { rows: 10000, bytes: 4 * 1024 * 1024 },
          );
          if (tableDetails && (result.truncated || result.rows.length > 10000)) throw Error('PostgreSQL 对象数量或详情超过读取预算');
          const relations: DatabaseObject[] = result.rows.map(r => ({
            name: postgresIdentifier(String(r.c0)) + '.' + postgresIdentifier(String(r.c1)),
            kind: r.c2 === 'S' ? 'sequence' : ['v', 'm'].includes(String(r.c2)) ? 'view' : 'table',
            ...(tableDetails && (r.c2 === 'r' || r.c2 === 'p' || r.c2 === 'f') && { details: {
              schema: String(r.c0),
              relation: r.c2 === 'p' ? 'partitioned' : r.c2 === 'f' ? 'foreign' : r.c3 === 'true' ? 'partition' : 'ordinary',
              estimatedRows: catalogUnsignedInteger(r.c4),
              dataBytes: catalogUnsignedInteger(r.c5),
              indexBytes: catalogUnsignedInteger(r.c6),
              comment: typeof r.c7 === 'string' && r.c7 ? r.c7 : undefined,
            } }),
          }));
          return [...relations, ...await readPostgresRoutineCatalog(m)];
        });
      default:
        throw Error('PostgreSQL此项能力尚未实现：' + command + '；未向MySQL驱动发送请求');
    }
  }
}
