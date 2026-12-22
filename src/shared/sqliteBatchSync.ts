import { z } from 'zod';
import { differenceIdsSchema, differenceSelectionZh, validDifferenceSelection } from './batchDifferenceSelection';
import type { SqliteValue } from '../engine/sqlite/protocol';
import { batchPairLimit, sqliteDataComparePairSchema } from './dataCompareBatch';
import { sqliteDataCompareSchema } from './sqliteDataCompare';
import { batchPreviewFilterSchema, batchSyncActions, batchSyncPreviousSelectionSchema, batchSyncWindowOffsetSchema, type BatchSyncPreview } from './dataCompareBatchSync';

const { connectionId } = sqliteDataCompareSchema.shape.source.shape;
/** 一个事务只写入一个右侧文件。每张目标表只能出现一次，并沿用其显式字段映射。 */
export const sqliteBatchSyncPreviewSchema = z.object({
  sourceConnectionId: connectionId, targetConnectionId: connectionId,
  pairs: z.array(sqliteDataComparePairSchema).min(1).max(batchPairLimit),
  actions: z.array(z.enum(batchSyncActions)).min(1).max(3),
  windowOffset: batchSyncWindowOffsetSchema,
  candidateFilter: batchPreviewFilterSchema.optional(),
  previousSelection: batchSyncPreviousSelectionSchema.optional(),
  differenceIds: z.array(differenceIdsSchema).min(1).max(batchPairLimit).optional(),
  taskId: z.uuid(),
}).strict().refine(({ pairs, actions, sourceConnectionId, targetConnectionId }) => {
  const sources = new Set(pairs.map(pair => pair.source)), targets = new Set(pairs.map(pair => pair.target));
  return sources.size === pairs.length && targets.size === pairs.length && new Set(actions).size === actions.length &&
    (sourceConnectionId !== targetConnectionId || pairs.every(pair => !sources.has(pair.target)));
}, '多表同步不允许重复表、重复操作或同文件中的来源与目标重叠').refine(validDifferenceSelection, differenceSelectionZh.invalid);
export type SqliteBatchSyncPreviewInput = z.infer<typeof sqliteBatchSyncPreviewSchema>;
export type SqliteBatchSyncPreview = BatchSyncPreview<SqliteValue>;
