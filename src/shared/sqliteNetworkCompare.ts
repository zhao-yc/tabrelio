import { z } from 'zod';
import { dataCompareMappingLimit, dataCompareMappingSchema, reverseDataCompareMapping } from './dataCompareMapping';
import { postgresRelationName } from './postgresSql';
import { mysqlBackupTableName } from './mysqlDatabaseBackup';
import { mysqlDataTransferEndpointSchema } from './mysqlDataTransfer';
import { isPostgresTableFiltered, postgresAdvancedTableFilterSchema, postgresTableTargetSchema } from './postgresTable';
import { sqliteDataCompareLimits, sqliteDataCompareSchema, type SqliteDataCompareOutput } from './sqliteDataCompare';
import { sqliteResultCellMatches } from './sqliteResultStorage';
import { sqliteTablePageSchema } from './sqliteTableBrowse';

export const sqliteNetworkCompareTitle = '比较 SQLite 与网络数据库表数据';

const fieldName = z.string().min(1).max(512).refine(value => !value.includes('\0'));
/** 网络读取只接受比较字段。实际 SQL 投影仍从同一只读快照里的字段目录解析。 */
export const sqliteNetworkCompareColumnsSchema = z.array(fieldName).min(1).max(dataCompareMappingLimit)
  .refine(items => new Set(items).size === items.length, '比较字段不能重复');

export const sqliteNetworkCompareScopeSchema = z.object({
  sqlite: sqliteDataCompareSchema.shape.source,
  network: z.union([
    postgresTableTargetSchema.omit({ tabId: true }),
    mysqlDataTransferEndpointSchema.extend({ family: z.literal('mysql'), table: mysqlBackupTableName }),
  ]),
  sqliteSide: z.enum(['source', 'target']),
}).strict();

const sqliteNetworkServerFilterSchema = postgresAdvancedTableFilterSchema.refine(isPostgresTableFiltered, '请启用至少一条网络库筛选条件');
const keyValue = z.union([
  z.string().max(sqliteDataCompareLimits.bytes).refine(value => !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(value)),
  z.object({ type: z.literal('integer'), value: z.string().max(20) }).strict().refine(value => sqliteResultCellMatches('i', value.value)),
  z.object({ type: z.literal('real'), value: z.string().max(128) }).strict().refine(value => sqliteResultCellMatches('r', value.value)),
  z.object({ type: z.literal('binary'), base64: z.string().max(sqliteDataCompareLimits.bytes) }).strict().refine(value => sqliteResultCellMatches('b', value)),
]);
export type SqliteNetworkCompareKey = z.infer<typeof keyValue>[];
const lookup = z.object({
  columns: sqliteNetworkCompareColumnsSchema,
  keys: z.array(z.array(keyValue).min(1).max(dataCompareMappingLimit)).max(sqliteDataCompareLimits.rows),
}).strict().refine(value => value.keys.every(row => row.length === value.columns.length) &&
  new TextEncoder().encode(JSON.stringify(value.keys)).length <= sqliteDataCompareLimits.bytes, '网络库回查键与匹配列不符或超过字节预算');
export const sqliteNetworkCompareProjectionSchema = z.object({
  columns: sqliteNetworkCompareColumnsSchema,
  filter: sqliteNetworkServerFilterSchema.optional(),
  lookup: lookup.optional(),
}).strict().refine(value => !value.lookup || value.lookup.columns.every(column => value.columns.includes(column)), '网络库回查键须属于所选字段');
export type SqliteNetworkCompareProjection = z.infer<typeof sqliteNetworkCompareProjectionSchema>;

// 方案保留停用的条件，仍校验每一项的类型、取值和总预算，避免恢复后悄悄丢失条件。
const savedSqliteFilter = z.object({
  mode: sqliteTablePageSchema.shape.mode,
  filters: sqliteTablePageSchema.shape.filters,
}).strict().refine(filter => filter.filters.length > 0 && sqliteTablePageSchema.safeParse({
  ...filter, database: 'main', table: 'validation', connectionId: 'validation', taskId: 'validation', limit: 1, offset: 0, sort: [],
}).success, 'SQLite 比较筛选为空、无效或超过预算');

const savedFilters = z.object({
  sqlite: savedSqliteFilter.optional(),
  network: postgresAdvancedTableFilterSchema.optional(),
}).strict().refine(scope => !!(scope.sqlite || scope.network), '至少指定一侧的比较筛选');

// 执行和报告只能包含实际参与筛选的一侧，不能把全停用的条件误当成全表命中。
export const sqliteNetworkCompareFiltersSchema = savedFilters.safeExtend({
  sqlite: savedSqliteFilter.refine(filter => filter.filters.some(item => item.enabled !== false), '请启用至少一条 SQLite 筛选条件').optional(),
  network: sqliteNetworkServerFilterSchema.optional(),
});
export const sqliteNetworkCompareReportFiltersSchema = sqliteNetworkCompareFiltersSchema.safeExtend({
  sqliteSide: sqliteNetworkCompareScopeSchema.shape.sqliteSide,
});
const keysFrom = z.enum(['sqlite', 'network']).optional();
export const sqliteNetworkKeyRangeSchema = z.object({
  sqliteSide: sqliteNetworkCompareScopeSchema.shape.sqliteSide,
  side: z.enum(['source', 'target']),
}).strict();

/** 范围绑定实际表，左右互换时随表移动。只接受取键表的条件，不能暗中丢弃另一侧的筛选。 */
function validKeyRange(input: { keysFrom?: 'sqlite' | 'network'; matchFilteredKeys?: true; filters?: z.infer<typeof savedFilters> }) {
  if (!input.keysFrom) return true;
  if (input.matchFilteredKeys) return false;
  return input.keysFrom === 'sqlite' ? !isPostgresTableFiltered(input.filters?.network)
    : !input.filters?.sqlite?.filters.some(rule => rule.enabled !== false);
}
const keyRangeError = '只按一侧取键时，请停用另一侧的筛选及两侧命中键核对';
export const sqliteNetworkCompareSchema = sqliteNetworkCompareScopeSchema.extend({
  taskId: sqliteDataCompareSchema.shape.taskId,
  mapping: dataCompareMappingSchema,
  filters: sqliteNetworkCompareFiltersSchema.optional(),
  matchFilteredKeys: z.literal(true).optional(),
  keysFrom,
  sync: z.literal(true).optional(),
  previousSelection: sqliteDataCompareSchema.shape.previousSelection,
}).refine(validKeyRange, keyRangeError)
  .refine(input => !input.matchFilteredKeys || !!input.filters, '按匹配键核对需要启用筛选条件')
  .refine(input => input.sync || !input.previousSelection, '恢复选中差异需要同步比较');
export type SqliteNetworkCompareScope = z.infer<typeof sqliteNetworkCompareScopeSchema>;
export type SqliteNetworkCompareInput = z.infer<typeof sqliteNetworkCompareSchema>;

/** 主进程、SQLite 读取和网络同步必须对是否需要交换键集合达成一致，空集合也要完成回查。 */
export function sqliteNetworkUsesLookup(input: SqliteNetworkCompareInput) {
  return !!input.keysFrom || !!input.filters && !!(input.matchFilteredKeys || input.sync);
}

/** 未筛选的网络库只有在明确作为取键表时才能全表读取，否则只查另一侧给出的键。 */
export function sqliteNetworkLookupRange(input: SqliteNetworkCompareInput) {
  return input.filters?.network ?? (input.keysFrom === 'network' ? 'all' as const : 'keys' as const);
}

/** 结果范围由执行路径生成。在签发同步快照前拒绝范围外的差异，避免将无关记录列为待删除。 */
export function sqliteNetworkResultRange(input: SqliteNetworkCompareInput, counts: SqliteDataCompareOutput['counts']):
    Pick<SqliteDataCompareOutput, 'filterScope' | 'sqliteNetworkKeyRange'> {
  const { keysFrom, sqliteSide } = input;
  if (keysFrom) {
    const side = (keysFrom === 'sqlite') === (sqliteSide === 'source') ? 'source' : 'target';
    if (counts[side === 'source' ? 'target-only' : 'source-only']) throw Error('比较结果包含所选匹配键范围以外的记录');
    return { sqliteNetworkKeyRange: { sqliteSide, side } };
  }
  return input.filters ? { filterScope: sqliteNetworkUsesLookup(input) ? 'either-side' : 'independent' } : {};
}

/** 只接收 Main 已读出的 SQLite 原值，不允许渲染进程提供待写入的数据行。 */
export const sqliteNetworkSyncRowsSchema = z.array(z.array(keyValue.nullable()).max(dataCompareMappingLimit))
  .max(sqliteDataCompareLimits.rows).refine(rows => new TextEncoder().encode(JSON.stringify(rows)).length <= sqliteDataCompareLimits.bytes,
    'SQLite 来源比较快照超出字节预算');
export const sqliteNetworkSyncSourceSchema = z.object({
  compare: sqliteNetworkCompareSchema.refine(input => input.sqliteSide === 'source' && input.sync),
  rows: sqliteNetworkSyncRowsSchema,
}).strict().refine(value => value.rows.every(row => row.length === value.compare.mapping.length), 'SQLite 来源比较快照不完整');
export type SqliteNetworkSyncSource = z.infer<typeof sqliteNetworkSyncSourceSchema>;

const endpoints = sqliteNetworkCompareScopeSchema.shape;
const profileOptions = { family: z.literal('sqlite-network'), mapping: dataCompareMappingSchema,
  filters: savedFilters.optional(), matchFilteredKeys: z.literal(true).optional(), keysFrom };

/** 方案按左右端点保存，筛选仍跟随实际引擎。两端的连接可通过方案文件重新绑定。 */
export const sqliteNetworkCompareProfileSchema = z.discriminatedUnion('sqliteSide', [
  z.object({ ...profileOptions, sqliteSide: z.literal('source'), source: endpoints.sqlite, target: endpoints.network }).strict(),
  z.object({ ...profileOptions, sqliteSide: z.literal('target'), source: endpoints.network, target: endpoints.sqlite }).strict(),
]).refine(({ source, target }) => source.connectionId !== target.connectionId, '请选择两个不同类型的连接')
  .refine(validKeyRange, keyRangeError)
  .refine(input => !input.matchFilteredKeys || !!input.filters, '按匹配键核对需要保存筛选条件');
export type SqliteNetworkCompareProfile = z.infer<typeof sqliteNetworkCompareProfileSchema>;

export function sqliteNetworkCompareProfileScope(profile: SqliteNetworkCompareProfile): SqliteNetworkCompareScope {
  return profile.sqliteSide === 'source' ? { sqliteSide: 'source', sqlite: profile.source, network: profile.target }
    : { sqliteSide: 'target', sqlite: profile.target, network: profile.source };
}

/** 回执的两张表已经固定。按引擎核对连接、库和表，允许同一表对以相反方向保存。 */
export function matchesSqliteNetworkPair(profile: SqliteNetworkCompareProfile, pair: SqliteNetworkCompareScope): boolean {
  const { sqlite, network } = sqliteNetworkCompareProfileScope(profile);
  if (sqlite.connectionId !== pair.sqlite.connectionId || sqlite.database !== pair.sqlite.database || sqlite.table !== pair.sqlite.table ||
      network.connectionId !== pair.network.connectionId || network.database !== pair.network.database) return false;
  if ('family' in network || 'family' in pair.network)
    return 'family' in network && 'family' in pair.network && network.table === pair.network.table;
  // PostgreSQL 旧方案的单个名称属于 public。带点号的标识符不能直接按点号拆分。
  const saved = postgresRelationName(network.table), current = postgresRelationName(pair.network.table);
  return saved.schema === current.schema && saved.name === current.name;
}

/** 只调整当前副本的字段方向，筛选仍跟随各自引擎，端点一律取自已绑定的回执。 */
export function sqliteNetworkReviewProfile(profile: SqliteNetworkCompareProfile, pair: SqliteNetworkCompareScope): SqliteNetworkCompareProfile {
  if (!matchesSqliteNetworkPair(profile, pair)) throw Error('比较方案与当前回执中的连接或表对不一致');
  const mapping = profile.sqliteSide === pair.sqliteSide ? profile.mapping : reverseDataCompareMapping(profile.mapping);
  return pair.sqliteSide === 'source'
    ? { ...profile, sqliteSide: 'source', source: pair.sqlite, target: pair.network, mapping }
    : { ...profile, sqliteSide: 'target', source: pair.network, target: pair.sqlite, mapping };
}
