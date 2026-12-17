import type { ComparePair, CompareScope, DataCompareBatchDraft } from '../shared/dataCompareBatch';
import type { DataCompareMapping } from '../shared/dataCompareMapping';
import type { PostgresTableTransferConfiguration, PostgresTableTransferOutcome } from '../shared/postgresTableTransfer';
import type { NetworkTransferCompareScope, SqliteTransferCompareScope } from '../shared/transferCompareScope';
import { comparisonTableName } from './structureDataCompare';

export type TransferReviewScope = { family: 'sqlite'; range: SqliteTransferCompareScope } | { family: 'network'; range: NetworkTransferCompareScope };
export type TransferReview = DataCompareBatchDraft & { transferScopes: ReadonlyMap<string, TransferReviewScope> };
type ReviewedPair = ComparePair & { transferScope?: TransferReviewScope };

export function postgresTransferReviewScope({ sourceFilter, replacement }: Pick<PostgresTableTransferConfiguration, 'sourceFilter' | 'replacement'>): TransferReviewScope {
  return { family: 'network', range: { sourceFilter, targetRange: replacement?.scope === 'filtered' ? replacement.filter : replacement?.scope === 'all' ? 'all' : 'keys' } };
}

/** 传输的键可能由目标默认推断。只有全部键字段已有配对时，才将它们标记为比较键。 */
export function transferFieldPairs(fields: readonly { source: string; target: string | null }[], keys: readonly string[] = []): DataCompareMapping | undefined {
  const completeKey = keys.every(key => fields.some(field => field.target === key));
  const mapped = fields.flatMap(({ source, target }) => target === null ? [] : [{ source, target, key: completeKey && keys.includes(target) }]);
  return mapped.length ? mapped : undefined;
}

/** 原筛选单独保存在核对工作区，整表比较、方案及写入预览不会继承。 */
export function transferredTableComparison(family: DataCompareBatchDraft['family'], source: CompareScope, target: CompareScope,
  pairs: readonly ReviewedPair[]): TransferReview | undefined {
  if (!pairs.length) return undefined;
  return { family, source: { connectionId: source.connectionId, database: source.database },
    target: { connectionId: target.connectionId, database: target.database },
    pairs: pairs.map(pair => ({ source: comparisonTableName(family, pair.source), target: comparisonTableName(family, pair.target), mapping: pair.mapping })),
    transferScopes: new Map(pairs.flatMap(pair => pair.transferScope ? [[comparisonTableName(family, pair.source), pair.transferScope]] : [])) };
}

export function postgresTransferredTableComparison(source: CompareScope, target: CompareScope, outcome: PostgresTableTransferOutcome,
  mappings: ReadonlyMap<string, DataCompareMapping | undefined>, scopes?: ReadonlyMap<string, TransferReviewScope>): TransferReview | undefined {
  if (outcome.outcome !== 'committed') return undefined;
  return transferredTableComparison('postgresql', source, target, (outcome.transferredObjects ?? [])
    .filter(object => !object.view && object.records !== null)
    .map(object => ({ source: object.source, target: object.target, mapping: mappings.get(object.source), transferScope: scopes?.get(object.source) })));
}
