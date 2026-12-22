import { z } from 'zod';
import { dataCompareMappingLimit, dataCompareMappingSchema } from './dataCompareMapping';
import { mysqlBackupTableName } from './mysqlDatabaseBackup';
import { mysqlDataTransferEndpointSchema } from './mysqlDataTransfer';
import { isPostgresTableFiltered, postgresAdvancedTableFilterSchema, postgresTableTargetSchema } from './postgresTable';
import { sqliteDataCompareLimits, sqliteDataCompareSchema } from './sqliteDataCompare';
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

const sqliteFilter = z.object({
  mode: sqliteTablePageSchema.shape.mode,
  filters: sqliteTablePageSchema.shape.filters,
}).strict().refine(filter => filter.filters.some(item => item.enabled !== false) && sqliteTablePageSchema.safeParse({
  ...filter, database: 'main', table: 'validation', connectionId: 'validation', taskId: 'validation', limit: 1, offset: 0, sort: [],
}).success, 'SQLite 比较筛选为空、无效或超过预算');

// 原方向只在报告中持久化。运行时把两端条件限定到各自的数据库及事务快照。
export const sqliteNetworkCompareFiltersSchema = z.object({
  sqlite: sqliteFilter.optional(),
  network: sqliteNetworkServerFilterSchema.optional(),
}).strict().refine(scope => !!(scope.sqlite || scope.network), '至少指定一侧的比较筛选');
export const sqliteNetworkCompareReportFiltersSchema = sqliteNetworkCompareFiltersSchema.safeExtend({
  sqliteSide: sqliteNetworkCompareScopeSchema.shape.sqliteSide,
});
export const sqliteNetworkCompareSchema = sqliteNetworkCompareScopeSchema.extend({
  taskId: sqliteDataCompareSchema.shape.taskId,
  mapping: dataCompareMappingSchema,
  filters: sqliteNetworkCompareFiltersSchema.optional(),
  sync: z.literal(true).optional(),
  previousSelection: sqliteDataCompareSchema.shape.previousSelection,
}).refine(input => input.sync || !input.previousSelection, '恢复选中差异需要同步比较');
export type SqliteNetworkCompareScope = z.infer<typeof sqliteNetworkCompareScopeSchema>;
export type SqliteNetworkCompareInput = z.infer<typeof sqliteNetworkCompareSchema>;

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
  filters: sqliteNetworkCompareFiltersSchema.optional() };

/** 方案按左右端点保存，筛选仍跟随实际引擎。两端的连接可通过方案文件重新绑定。 */
export const sqliteNetworkCompareProfileSchema = z.discriminatedUnion('sqliteSide', [
  z.object({ ...profileOptions, sqliteSide: z.literal('source'), source: endpoints.sqlite, target: endpoints.network }).strict(),
  z.object({ ...profileOptions, sqliteSide: z.literal('target'), source: endpoints.network, target: endpoints.sqlite }).strict(),
]).refine(({ source, target }) => source.connectionId !== target.connectionId, '请选择两个不同类型的连接');
export type SqliteNetworkCompareProfile = z.infer<typeof sqliteNetworkCompareProfileSchema>;

export function sqliteNetworkCompareProfileScope(profile: SqliteNetworkCompareProfile): SqliteNetworkCompareScope {
  return profile.sqliteSide === 'source' ? { sqliteSide: 'source', sqlite: profile.source, network: profile.target }
    : { sqliteSide: 'target', sqlite: profile.target, network: profile.source };
}
