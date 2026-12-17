import { z } from 'zod';
import { batchSyncSelectedSchema } from './dataCompareBatchSync';
import { dataSyncFieldSelection, validDataSyncFieldSelection } from './dataCompareSyncSelection';

const identity = { family: z.enum(['sqlite', 'postgres', 'mysql']), previewId: z.uuid() };
export const dataSyncSqlReviewSchema = z.discriminatedUnion('mode', [
  z.object({ ...identity, mode: z.literal('single') }).strict(),
  z.object({ ...identity, mode: z.literal('batch'), selected: batchSyncSelectedSchema, updateFields: dataSyncFieldSelection }).strict()
    .refine(validDataSyncFieldSelection, '只能为已勾选的差异指定更新字段'),
  z.object({ mode: z.literal('cross-engine'), previewId: z.uuid() }).strict(),
]);
export type DataSyncSqlReviewInput = z.infer<typeof dataSyncSqlReviewSchema>;

export const crossEngineSyncPreviewExpired = '跨库同步预览已失效，请重新预览';

export const dataSyncSqlReviewZh = {
  exportSql: '另存数据同步 SQL 审阅稿', exportingSql: '正在另存 SQL 审阅稿',
  exportedSql: (name: string) => '已另存 SQL 审阅稿：' + name,
};
