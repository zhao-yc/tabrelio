import type { ReactNode } from 'react';
import { dataCompareBatchConfigurationSchema, sameCompareScope, type CompareScope, type DataCompareBatchConfiguration } from '../shared/dataCompareBatch';
import { postgresIdentifier, postgresRelationName } from '../shared/postgresSql';

export type RenderComparedStructure = (batch: DataCompareBatchConfiguration, back: () => void) => ReactNode;

export function comparisonTableName(family: DataCompareBatchConfiguration['family'], table: string): string {
  if (family !== 'postgresql') return table;
  const relation = postgresRelationName(table);
  return postgresIdentifier(relation.schema) + '.' + postgresIdentifier(relation.name);
}

/** 只传递本次选定的数据库及表对。数据筛选、更新范围和结构字段配对都属于各自的工作区。 */
export function comparisonTableBatch(family: DataCompareBatchConfiguration['family'], source: CompareScope, target: CompareScope,
  pairs: readonly { source: string; target: string }[]): DataCompareBatchConfiguration | undefined {
  const checked = pairs.map(pair => ({ source: comparisonTableName(family, pair.source), target: comparisonTableName(family, pair.target) }));
  const parsed = dataCompareBatchConfigurationSchema.safeParse({ family,
    source: { connectionId: source.connectionId, database: source.database },
    target: { connectionId: target.connectionId, database: target.database }, pairs: checked });
  return parsed.data;
}

/** 从本次执行范围中提取已核验的表对。 */
export function structureDataComparison(family: DataCompareBatchConfiguration['family'], source: CompareScope, target: CompareScope,
  pairs: readonly { source: string; target: string }[], verifiedTargets: readonly string[]): DataCompareBatchConfiguration | undefined {
  const verified = new Set(verifiedTargets.map(table => comparisonTableName(family, table)));
  return comparisonTableBatch(family, source, target, pairs.filter(pair => verified.has(comparisonTableName(family, pair.target))));
}

/** 旧回执只在原方向与连接范围内作为入口。 */
export function currentStructureDataComparison(configuration: DataCompareBatchConfiguration | undefined,
  source: CompareScope, target: CompareScope) {
  return configuration && sameCompareScope(source, configuration.source) && sameCompareScope(target, configuration.target) ? configuration : undefined;
}
