import { z } from 'zod';
import { dataCompareMappingLimit, dataCompareMappingSchema } from './dataCompareMapping';
import { mysqlBackupTableName } from './mysqlDatabaseBackup';
import { mysqlDataTransferEndpointSchema } from './mysqlDataTransfer';
import { isPostgresTableFiltered, postgresAdvancedTableFilterSchema, postgresTableTargetSchema } from './postgresTable';
import { sqliteDataCompareSchema } from './sqliteDataCompare';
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
export const sqliteNetworkCompareProjectionSchema = z.object({
  columns: sqliteNetworkCompareColumnsSchema,
  filter: sqliteNetworkServerFilterSchema.optional(),
}).strict();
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
}).refine(input => input.sync ? input.sqliteSide === 'target' && !input.filters : !input.previousSelection,
  '跨库同步需要以 SQLite 为右侧目标并读取两侧整表');
export type SqliteNetworkCompareScope = z.infer<typeof sqliteNetworkCompareScopeSchema>;
export type SqliteNetworkCompareInput = z.infer<typeof sqliteNetworkCompareSchema>;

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
