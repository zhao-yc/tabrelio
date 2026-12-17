import type { ConnectionProfile } from '../shared/contracts';
import type { DataTransferReceipt } from '../shared/dataTransferReceipt';
import type { DataCompareBatchConfiguration } from '../shared/dataCompareBatch';
import { crossEngineTransferReviewSchema, type CrossEngineTransferReview } from '../shared/postgresMysqlTransfer';
import { comparisonTableBatch, comparisonTableName } from './structureDataCompare';

export type TransferReceiptReview = Pick<DataTransferReceipt, 'source' | 'target'> & {
  family: DataCompareBatchConfiguration['family'] | 'cross-engine';
  pairs: { source: string; target: string }[];
};

/** 只有引擎确认提交的表才可重新读取。零行也是有效的传输结果。 */
export function transferReceiptReview(receipt: DataTransferReceipt): TransferReceiptReview | undefined {
  if (receipt.outcome !== 'completed' || receipt.dataOutcome && receipt.dataOutcome !== 'committed') return undefined;
  const crossEngine = receipt.kind === 'cross-engine' && receipt.source.dialect !== 'sqlite' && receipt.target.dialect !== 'sqlite';
  const family = crossEngine ? 'cross-engine' : receipt.kind === 'sqlite' ? 'sqlite' : receipt.kind === 'mysql-family' ? 'mysql'
    : receipt.kind === 'postgresql-single' || receipt.kind === 'postgresql-batch' ? 'postgresql' : undefined;
  if (!family) return undefined;
  // 旧跨引擎回执的零行可能代表仅建结构，只有记录了数据范围且来源明确的表才可带入。
  const pairs = receipt.tables.filter(table => !table.kind && table.rows !== null &&
    (!crossEngine || table.sourceName && (table.rows > 0 || table.content === 'all')) &&
    (table.structure === 'created' || table.structure === 'existing' || table.structure === 'updated'))
    .map(table => ({ source: table.sourceName ?? table.name, target: table.name }));
  return pairs.length ? { family, source: receipt.source, target: receipt.target, pairs } : undefined;
}

export function transferReceiptConnectionMatches(connection: ConnectionProfile, endpoint: DataTransferReceipt['source']): boolean {
  return connection.dialect === endpoint.dialect && !connection.pendingFiles?.length;
}

/** 回执只记录当时的显示名称。必须显式绑定当前连接，再校验库、表范围和表对。 */
export function bindTransferReceiptReview(review: TransferReceiptReview, source: ConnectionProfile,
  target: ConnectionProfile): DataCompareBatchConfiguration | CrossEngineTransferReview | undefined {
  if (!transferReceiptConnectionMatches(source, review.source) || !transferReceiptConnectionMatches(target, review.target)) return undefined;
  const left = { connectionId: source.id, database: review.source.database }, right = { connectionId: target.id, database: review.target.database };
  if (review.family !== 'cross-engine') return comparisonTableBatch(review.family, left, right, review.pairs);
  const reverse = source.dialect !== 'postgresql';
  const tables = review.pairs.map(pair => reverse ? { ...pair, target: comparisonTableName('postgresql', pair.target) }
    : { ...pair, source: comparisonTableName('postgresql', pair.source) });
  return crossEngineTransferReviewSchema.safeParse({ source: left, target: right, tables,
    ...(reverse ? { direction: 'mysql-to-postgres' } : {}) }).data;
}
