import type { ConnectionProfile } from '../shared/contracts';
import type { DataTransferReceipt } from '../shared/dataTransferReceipt';
import type { DataCompareBatchConfiguration } from '../shared/dataCompareBatch';
import { comparisonTableBatch } from './structureDataCompare';

export type TransferReceiptReview = Pick<DataTransferReceipt, 'source' | 'target'> & {
  family: DataCompareBatchConfiguration['family'];
  pairs: { source: string; target: string }[];
};

/** 只有引擎确认提交的表才可重新读取。零行也是有效的传输结果。 */
export function transferReceiptReview(receipt: DataTransferReceipt): TransferReceiptReview | undefined {
  if (receipt.outcome !== 'completed' || receipt.dataOutcome && receipt.dataOutcome !== 'committed') return undefined;
  const family = receipt.kind === 'sqlite' ? 'sqlite' : receipt.kind === 'mysql-family' ? 'mysql'
    : receipt.kind === 'postgresql-single' || receipt.kind === 'postgresql-batch' ? 'postgresql' : undefined;
  if (!family) return undefined;
  const pairs = receipt.tables.filter(table => !table.kind && table.rows !== null &&
    (table.structure === 'created' || table.structure === 'existing' || table.structure === 'updated'))
    .map(table => ({ source: table.sourceName ?? table.name, target: table.name }));
  return pairs.length ? { family, source: receipt.source, target: receipt.target, pairs } : undefined;
}

export function transferReceiptConnectionMatches(connection: ConnectionProfile, endpoint: DataTransferReceipt['source']): boolean {
  return connection.dialect === endpoint.dialect && !connection.pendingFiles?.length;
}

/** 回执只记录当时的显示名称。必须显式绑定当前连接，再校验库、表范围和表对。 */
export function bindTransferReceiptReview(review: TransferReceiptReview, source: ConnectionProfile, target: ConnectionProfile): DataCompareBatchConfiguration | undefined {
  if (!transferReceiptConnectionMatches(source, review.source) || !transferReceiptConnectionMatches(target, review.target)) return undefined;
  return comparisonTableBatch(review.family, { connectionId: source.id, database: review.source.database },
    { connectionId: target.id, database: review.target.database }, review.pairs);
}
