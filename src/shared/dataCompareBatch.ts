import { z } from 'zod';
import { dataCompareMappingSchema, reverseDataCompareMapping, type DataCompareMapping } from './dataCompareMapping';
import { tableDataCompareRequestSchema, type PostgresDataCompareEndpoint } from './postgresDataCompare';
import { sqliteDataCompareSchema } from './sqliteDataCompare';
import { networkCompareFilterSchema, reverseCompareFilter, sqliteCompareFilterSchema, type DataComparePairFilter } from './dataComparePairFilter';
import { batchSyncActionScopeSchema, type BatchSyncAction } from './dataCompareBatchSync';

const network = tableDataCompareRequestSchema.shape.source;
const sqlite = sqliteDataCompareSchema.shape.source;
export const batchPairLimit = 32;
export type ComparePair = { source: string; target: string; mapping?: DataCompareMapping; filter?: DataComparePairFilter; syncActions?: BatchSyncAction[] };
export type ComparePairEndpoints = {
  source: PostgresDataCompareEndpoint;
  target: PostgresDataCompareEndpoint;
  mapping?: DataCompareMapping;
  filter?: DataComparePairFilter;
};
export type CompareScope = Omit<z.infer<typeof network>, 'table'>;
const networkScope = network.omit({ table: true });
const sqliteScope = sqlite.omit({ table: true });
export const networkDataComparePairSchema = z.object({ source: network.shape.table, target: network.shape.table,
  mapping: dataCompareMappingSchema.optional(), filter: networkCompareFilterSchema.optional(), syncActions: batchSyncActionScopeSchema.optional() }).strict();
export const sqliteDataComparePairSchema = z.object({ source: sqlite.shape.table, target: sqlite.shape.table,
  mapping: dataCompareMappingSchema.optional(), filter: sqliteCompareFilterSchema.optional(), syncActions: batchSyncActionScopeSchema.optional() }).strict();

export function sameCompareScope(source: CompareScope, target: CompareScope): boolean {
  return source.connectionId === target.connectionId && source.database === target.database;
}

/** 同一侧只能使用每张表一次。同一范围内不得把表与自身配对。 */
export const dataCompareBatchConfigurationSchema = z.discriminatedUnion('family', [
  z.object({
    family: z.enum(['mysql', 'postgresql']), source: networkScope, target: networkScope,
    pairs: z.array(networkDataComparePairSchema).min(1).max(batchPairLimit),
    excludedSyncSources: z.array(network.shape.table).max(batchPairLimit).optional(),
  }).strict(),
  z.object({
    family: z.literal('sqlite'), source: sqliteScope, target: sqliteScope,
    pairs: z.array(sqliteDataComparePairSchema).min(1).max(batchPairLimit),
    excludedSyncSources: z.array(sqlite.shape.table).max(batchPairLimit).optional(),
  }).strict(),
]).refine(({ source, target, pairs }) =>
  new Set(pairs.map(pair => pair.source)).size === pairs.length &&
  new Set(pairs.map(pair => pair.target)).size === pairs.length &&
  (!sameCompareScope(source, target) || pairs.every(pair => pair.source !== pair.target)),
'比较方案含重复映射或将表与自身比较')
  .refine(({ pairs, excludedSyncSources = [] }) =>
    new Set(excludedSyncSources).size === excludedSyncSources.length &&
    excludedSyncSources.every(name => pairs.some(pair => pair.source === name)),
  { path: ['excludedSyncSources'], message: '同步范围含重复或未配对的来源表' });
export type DataCompareBatchConfiguration = z.infer<typeof dataCompareBatchConfigurationSchema>;
// 草稿可以先接收尚未标记匹配键的字段配对，比较和保存仍校验完整配置。
export type DataCompareBatchDraft = Omit<DataCompareBatchConfiguration, 'pairs'> & { pairs: ComparePair[] };

export function reverseComparePair(pair: ComparePair): ComparePair {
  return { source: pair.target, target: pair.source, ...(pair.mapping ? { mapping: reverseDataCompareMapping(pair.mapping) } : {}),
    ...(pair.filter ? { filter: reverseCompareFilter(pair.filter) } : {}), ...(pair.syncActions ? { syncActions: pair.syncActions } : {}) };
}
