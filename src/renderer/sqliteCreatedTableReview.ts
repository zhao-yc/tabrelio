import { dataCompareMappingLimit, dataFieldMappingSchema, type DataCompareMapping } from '../shared/dataCompareMapping';
import { postgresIdentifier } from '../shared/postgresSql';
import { isPostgresTableFiltered } from '../shared/postgresTable';
import type { SqliteMysqlCreateInput, SqliteMysqlCreateOutcome } from '../shared/sqliteMysqlTableCreate';
import { sqliteNetworkCompareScopeSchema, sqliteNetworkCompareFiltersSchema,
  type SqliteNetworkCompareInput, type SqliteNetworkCompareScope } from '../shared/sqliteNetworkCompare';
import { sqliteNetworkSourceFilter } from '../shared/sqliteNetworkImportProfiles';
import { sqlitePostgresCreateConfirmation, type SqlitePostgresCreateInput } from '../shared/sqlitePostgresTableCreate';
import type { SqliteDatabaseTableDraft, SqliteTableCreatePreviewOutput } from '../shared/sqliteTableCreate';
import { transferFieldPairs } from './transferDataCompare';

type Versions = { sqlite: number; network: number };
export interface SqliteCreatedTableReview {
  pair: SqliteNetworkCompareScope;
  versions: Versions;
  rows: number;
  fields: number;
  mapping: DataCompareMapping;
  filters?: SqliteNetworkCompareInput['filters'];
}

/** 只从通过校验的预览提取比较草稿。联合键沿用建表顺序，宽表不擅自截取一部分非键字段。 */
function prepareReview(pair: SqliteNetworkCompareScope, versions: Versions, rows: number,
  fields: { source: string; target: string }[], keys: string[], filters?: SqliteNetworkCompareInput['filters']): SqliteCreatedTableReview | undefined {
  const scope = sqliteNetworkCompareScopeSchema.safeParse(pair);
  if (!scope.success || !Number.isSafeInteger(rows) || rows < 0 || !fields.length ||
      filters && !sqliteNetworkCompareFiltersSchema.safeParse(filters).success) return;
  const pairs = transferFieldPairs(fields, keys);
  if (!pairs) return;
  const ordered = pairs.filter(field => field.key).sort((a, b) => keys.indexOf(a.target) - keys.indexOf(b.target));
  if (ordered.length !== keys.length) return;
  if (pairs.length <= dataCompareMappingLimit) ordered.push(...pairs.filter(field => !field.key));
  if (ordered.length && !dataFieldMappingSchema.safeParse(ordered).success) return;
  return { pair: scope.data, versions, rows, fields: fields.length, mapping: ordered, filters };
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
export function confirmedNetworkCreation(review: SqliteCreatedTableReview, result: SqliteMysqlCreateOutcome): boolean {
  return review.pair.sqliteSide === 'source' && result.outcome === 'committed' &&
    result.table === review.pair.network.table && result.copiedRows === String(review.rows);
}

export function createdReviewCurrent(review: SqliteCreatedTableReview, versions: Record<string, number>): boolean {
  return review.versions.sqlite === (versions[review.pair.sqlite.connectionId] ?? 0) &&
    review.versions.network === (versions[review.pair.network.connectionId] ?? 0);
}
