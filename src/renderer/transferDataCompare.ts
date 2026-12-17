import type { ComparePair, CompareScope, DataCompareBatchDraft } from '../shared/dataCompareBatch';
import type { DataCompareMapping } from '../shared/dataCompareMapping';
import type { PostgresTableTransferOutcome } from '../shared/postgresTableTransfer';
import { comparisonTableName } from './structureDataCompare';

/** 传输的键可能由目标默认推断。只有全部键字段已有配对时，才将它们标记为比较键。 */
export function transferFieldPairs(fields: readonly { source: string; target: string | null }[], keys: readonly string[] = []): DataCompareMapping | undefined {
  const completeKey = keys.every(key => fields.some(field => field.target === key));
  const mapped = fields.flatMap(({ source, target }) => target === null ? [] : [{ source, target, key: completeKey && keys.includes(target) }]);
  return mapped.length ? mapped : undefined;
}

/** 从已确认的表对创建整表核对草稿。传输的两侧筛选并非数据比较的同键筛选。 */
export function transferredTableComparison(family: DataCompareBatchDraft['family'], source: CompareScope, target: CompareScope,
  pairs: readonly ComparePair[]): DataCompareBatchDraft | undefined {
  if (!pairs.length) return undefined;
  return { family, source: { connectionId: source.connectionId, database: source.database },
    target: { connectionId: target.connectionId, database: target.database },
    pairs: pairs.map(pair => ({ source: comparisonTableName(family, pair.source), target: comparisonTableName(family, pair.target), mapping: pair.mapping })) };
}

export function postgresTransferredTableComparison(source: CompareScope, target: CompareScope, outcome: PostgresTableTransferOutcome,
  mappings: ReadonlyMap<string, DataCompareMapping | undefined>): DataCompareBatchDraft | undefined {
  if (outcome.outcome !== 'committed') return undefined;
  return transferredTableComparison('postgresql', source, target, (outcome.transferredObjects ?? [])
    .filter(object => !object.view && object.records !== null)
    .map(object => ({ source: object.source, target: object.target, mapping: mappings.get(object.source) })));
}
