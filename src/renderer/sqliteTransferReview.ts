import { dataCompareMappingLimit, dataFieldMappingSchema, type DataCompareMapping } from '../shared/dataCompareMapping';
import { fileImportConflictCountsSchema, type FileImportConflictCounts } from '../shared/fileImportConflict';
import { postgresIdentifier } from '../shared/postgresSql';
import { isPostgresTableFiltered } from '../shared/postgresTable';
import type { SqliteMysqlCreateInput, SqliteMysqlCreateOutcome } from '../shared/sqliteMysqlTableCreate';
import { sqliteNetworkCompareScopeSchema, sqliteNetworkCompareFiltersSchema,
  type SqliteNetworkCompareInput, type SqliteNetworkCompareScope } from '../shared/sqliteNetworkCompare';
import { sqliteNetworkSourceFilter, type SqliteNetworkImportConfiguration } from '../shared/sqliteNetworkImportProfiles';
import type { SqliteOutboundTransferConfiguration } from '../shared/sqliteOutboundTransferProfiles';
import { sqlitePostgresCreateConfirmation, type SqlitePostgresCreateInput } from '../shared/sqlitePostgresTableCreate';
import type { SqliteDatabaseTableDraft, SqliteTableCreatePreviewOutput } from '../shared/sqliteTableCreate';
import { transferFieldPairs } from './transferDataCompare';

type Versions = { sqlite: number; network: number };
export interface SqliteTransferReview {
  pair: SqliteNetworkCompareScope;
  versions: Versions;
  rows: number;
  fields: number;
  mapping: DataCompareMapping;
  filters?: SqliteNetworkCompareInput['filters'];
  keysFrom?: SqliteNetworkCompareInput['keysFrom'];
  affected?: number;
}

/** 只从通过校验的预览提取比较草稿。联合键沿用建表顺序，宽表不擅自截取一部分非键字段。 */
function prepareReview(pair: SqliteNetworkCompareScope, versions: Versions, rows: number,
  fields: { source: string; target: string }[], keys: string[], filters?: SqliteNetworkCompareInput['filters']): SqliteTransferReview | undefined {
  const scope = sqliteNetworkCompareScopeSchema.safeParse(pair);
  if (!scope.success || !Number.isSafeInteger(rows) || rows < 0 || !fields.length ||
      filters && !sqliteNetworkCompareFiltersSchema.safeParse(filters).success) return;
  // 导入允许把一列写到多个目标，比较要求逐列一一对应，不擅自丢弃其中一列。
  if (new Set(fields.map(field => field.source)).size !== fields.length) return;
  const pairs = transferFieldPairs(fields, keys);
  if (!pairs) return;
  const ordered = pairs.filter(field => field.key).sort((a, b) => keys.indexOf(a.target) - keys.indexOf(b.target));
  if (ordered.length !== keys.length) return;
  if (pairs.length <= dataCompareMappingLimit) ordered.push(...pairs.filter(field => !field.key));
  if (ordered.length && !dataFieldMappingSchema.safeParse(ordered).success) return;
  return { pair: scope.data, versions, rows, fields: fields.length, mapping: ordered, filters };
}

/** 已有表只沿用最终映射和来源范围。追加时只有已完整配对的目标主键可自动勾选。 */
export function existingTransferReview(input: SqliteNetworkImportConfiguration | SqliteOutboundTransferConfiguration,
  rows: number, versions: Versions, primary: string[] = []) {
  const { mapping } = input;
  const fallback = primary.every(name => mapping.some(field => field.target === name)) ? primary : [];
  if ('dialect' in input) {
    const { source, target, conflict } = input;
    const network = input.dialect === 'mysql' ? { ...target, family: 'mysql' as const } : target;
    const { mode, filters, ...sqlite } = source;
    const active = filters.filter(field => field.enabled !== false);
    const review = prepareReview({ sqliteSide: 'source', sqlite, network }, versions, rows, mapping,
      conflict?.key.columns ?? fallback, active.length ? { sqlite: { filters: active, mode } } : undefined);
    return review && { ...review, keysFrom: 'sqlite' as const, conflictMode: conflict?.mode };
  }
  const { filter: _filter, ...network } = input.source;
  const filter = sqliteNetworkSourceFilter(input.source);
  const review = prepareReview({ sqliteSide: 'target', sqlite: input.target, network }, versions, rows, mapping,
    input.conflict?.key.parts.map(part => part.name) ?? fallback, filter && isPostgresTableFiltered(filter) ? { network: filter } : undefined);
  return review && { ...review, keysFrom: 'network' as const, conflictMode: input.conflict?.mode };
}

export type ExistingTransferReview = NonNullable<ReturnType<typeof existingTransferReview>>;

/** 仅在收到明确提交回执后调用。跳过的行属于来源快照，但不能计入新增和更新。 */
export function committedTransferReview(preview: ExistingTransferReview, affected: number,
  counts?: FileImportConflictCounts): SqliteTransferReview | undefined {
  const { conflictMode, ...review } = preview;
  if (!conflictMode) return !counts && affected === review.rows ? { ...review, affected } : undefined;
  const parsed = fileImportConflictCountsSchema.safeParse(counts);
  if (!parsed.success) return;
  const { inserted, matchedUpdates, skippedExisting, skippedMissing } = parsed.data;
  if (inserted + matchedUpdates !== affected || affected + skippedExisting + skippedMissing !== review.rows ||
      conflictMode === 'skip-existing' && (matchedUpdates || skippedMissing) ||
      conflictMode === 'update-existing' && (inserted || skippedExisting) ||
      conflictMode === 'upsert' && (skippedExisting || skippedMissing)) return;
  return { ...review, affected };
}

/** 网络库迁入新 SQLite 表。零行数据仍可核对，仅结构预览的行数为 null。 */
export function sqliteCreatedReview(draft: SqliteDatabaseTableDraft, preview: SqliteTableCreatePreviewOutput, versions: Versions) {
  const rows = preview.databaseTransfer?.rows;
  if (draft.mode !== 'data' || !draft.fields || rows == null || preview.target.table !== draft.name) return;
  const { filter: _filter, ...network } = draft.source;
  const filter = sqliteNetworkSourceFilter(draft.source);
  return prepareReview({ sqliteSide: 'target', sqlite: preview.target, network }, versions, rows,
    draft.fields.map(({ source, target }) => ({ source, target })), draft.fields.filter(field => field.primary).map(field => field.target),
    filter && isPostgresTableFiltered(filter) ? { network: filter } : undefined);
}

/** MySQL 的真实表名可能由服务器转为小写。只移除已知库名前缀，PostgreSQL 则分别引用 schema 和表。 */
export function networkCreatedReview(input: SqlitePostgresCreateInput | SqliteMysqlCreateInput,
  preview: { confirmation: string; records: number }, versions: Versions) {
  if (input.mode !== 'data') return;
  const { source, connectionId, database, columns, primaryKey } = input;
  const prefix = database + '.';
  if ('schema' in input ? preview.confirmation !== sqlitePostgresCreateConfirmation(input.schema, input.name)
    : preview.confirmation !== prefix + input.table && preview.confirmation !== prefix + input.table.toLowerCase()) return;
  const network = 'schema' in input
    ? { connectionId, database, table: postgresIdentifier(input.schema) + '.' + postgresIdentifier(input.name) }
    : { connectionId, database, table: preview.confirmation.slice(prefix.length), family: 'mysql' as const };
  const sqlite = { connectionId: source.connectionId, database: 'main' as const, table: source.table };
  const filters = source.filters.filter(field => field.enabled !== false);
  return prepareReview({ sqliteSide: 'source', sqlite, network }, versions, preview.records,
    columns.map(({ source, name }) => ({ source, target: name })), primaryKey,
    filters.length ? { sqlite: { filters, mode: source.mode } } : undefined);
}

/** 仅使用明确提交、目标和写入计数均与原预览一致的结果。发布待核对不能当作成功。 */
export function confirmedNetworkCreation(review: SqliteTransferReview, result: SqliteMysqlCreateOutcome): boolean {
  return review.pair.sqliteSide === 'source' && result.outcome === 'committed' &&
    result.table === review.pair.network.table && result.copiedRows === String(review.rows);
}

export function transferReviewCurrent(review: SqliteTransferReview, versions: Record<string, number>): boolean {
  return review.versions.sqlite === (versions[review.pair.sqlite.connectionId] ?? 0) &&
    review.versions.network === (versions[review.pair.network.connectionId] ?? 0);
}
