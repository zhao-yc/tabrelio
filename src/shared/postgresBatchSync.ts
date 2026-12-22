import { z } from 'zod';
import { differenceIdsSchema, differenceSelectionZh, validDifferenceSelection } from './batchDifferenceSelection';
import type { CellValue } from './contracts';
import { batchPairLimit, networkDataComparePairSchema, sameCompareScope } from './dataCompareBatch';
import { batchPreviewFilterSchema, batchSyncActions, batchSyncApplySchema, batchSyncPreviousSelectionSchema, batchSyncWindowOffsetSchema, type BatchSyncApplyInput, type BatchSyncPreview } from './dataCompareBatchSync';
import { postgresRelationName } from './postgresSql';
import { tableDataCompareRequestSchema } from './postgresDataCompare';

const endpoint = tableDataCompareRequestSchema.shape.source;
const scope = endpoint.omit({ table: true });

/** 单次事务只能写入一个已保存的右侧数据库。表和字段映射使用目录原名。 */
export const postgresBatchSyncPreviewSchema = z.object({
  source: scope, target: scope,
  pairs: z.array(networkDataComparePairSchema).min(1).max(batchPairLimit),
  actions: z.array(z.enum(batchSyncActions)).min(1).max(3),
  windowOffset: batchSyncWindowOffsetSchema,
  candidateFilter: batchPreviewFilterSchema.optional(),
  previousSelection: batchSyncPreviousSelectionSchema.optional(),
  differenceIds: z.array(differenceIdsSchema).min(1).max(batchPairLimit).optional(),
  taskId: z.uuid(),
}).strict().refine(({ source, target, pairs, actions }) => {
  const relation = (name: string) => JSON.stringify(postgresRelationName(name));
  const sources = new Set(pairs.map(pair => relation(pair.source))), targets = new Set(pairs.map(pair => relation(pair.target)));
  return sources.size === pairs.length && targets.size === pairs.length && new Set(actions).size === actions.length &&
    (!sameCompareScope(source, target) || pairs.every(pair => !sources.has(relation(pair.target))));
}, '多表同步不允许重复表、重复操作或同库内的来源与目标重叠').refine(validDifferenceSelection, differenceSelectionZh.invalid);

export const postgresBatchSyncApplySchema = batchSyncApplySchema;
export type PostgresBatchSyncPreviewInput = z.infer<typeof postgresBatchSyncPreviewSchema>;
export type PostgresBatchSyncApplyInput = BatchSyncApplyInput;
export type PostgresBatchSyncPreview = BatchSyncPreview<CellValue>;
