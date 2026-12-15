import { z } from 'zod';
import { batchSyncSelectedSchema } from './dataCompareBatchSync';

const identity = { family: z.enum(['sqlite', 'postgres', 'mysql']), previewId: z.uuid() };
export const dataSyncSqlReviewSchema = z.discriminatedUnion('mode', [
  z.object({ ...identity, mode: z.literal('single') }).strict(),
  z.object({ ...identity, mode: z.literal('batch'), selected: batchSyncSelectedSchema }).strict(),
]);
export type DataSyncSqlReviewInput = z.infer<typeof dataSyncSqlReviewSchema>;

export const dataSyncSqlReviewZh = {
  exportSql: '另存数据同步 SQL 审阅稿', exportingSql: '正在另存 SQL 审阅稿',
  exportedSql: (name: string) => '已另存 SQL 审阅稿：' + name,
};
