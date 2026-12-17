import { z } from 'zod';
import { postgresAdvancedTableFilterSchema } from './postgresTable';
import { sqliteTablePageSchema, type SqliteTablePageInput } from './sqliteTableBrowse';

// 原 SQLite 传输及核对使用同一套筛选值、参数预算和至少一条启用条件的校验。
export type SqliteTransferSourceFilter = Pick<SqliteTablePageInput, 'mode' | 'filters'>;
export const sqliteTransferFilterSchema: z.ZodType<SqliteTransferSourceFilter> = z.object({
  mode: sqliteTablePageSchema.shape.mode, filters: sqliteTablePageSchema.shape.filters.min(1),
}).strict().refine(value => value.filters.some(filter => filter.enabled !== false) && sqliteTablePageSchema.safeParse({
  ...value, connectionId: 'transfer', taskId: 'transfer', database: 'main', table: 'transfer', sort: [], limit: 1, offset: 0,
}).success, '传输筛选必须包含启用的条件，并符合 SQLite 筛选预算');

const activeNetworkFilter = postgresAdvancedTableFilterSchema.refine(filter => filter.rules.some(rule => rule.enabled !== false), '请启用至少一条筛选条件');
// 追加与按键传输只核对来源命中的键。替换还核对本次清理目标的范围。
const targetScope = z.enum(['keys', 'all']);
export const networkTransferCompareScopeSchema = z.object({
  sourceFilter: activeNetworkFilter.optional(), targetRange: z.union([targetScope, activeNetworkFilter]),
}).strict();
export const sqliteTransferCompareScopeSchema = z.object({
  sourceFilter: sqliteTransferFilterSchema.optional(), targetRange: z.union([targetScope, sqliteTransferFilterSchema]),
}).strict();
export type NetworkTransferCompareScope = z.infer<typeof networkTransferCompareScopeSchema>;
export type SqliteTransferCompareScope = z.infer<typeof sqliteTransferCompareScopeSchema>;

export const transferReviewScopeSchema = z.discriminatedUnion('family', [
  z.object({ family: z.literal('sqlite'), range: sqliteTransferCompareScopeSchema }).strict(),
  z.object({ family: z.literal('network'), range: networkTransferCompareScopeSchema }).strict(),
]);
export type TransferReviewScope = z.infer<typeof transferReviewScopeSchema>;
