import { dataCompareBatchConfigurationSchema, sameCompareScope, type CompareScope, type DataCompareBatchConfiguration } from '../shared/dataCompareBatch';
import { postgresIdentifier, postgresRelationName } from '../shared/postgresSql';

/** 从本次执行范围中提取已核验的表对。结构字段配对和复制条件由各自业务解释，数据比较从整表开始。 */
export function structureDataComparison(family: DataCompareBatchConfiguration['family'], source: CompareScope, target: CompareScope,
  pairs: readonly { source: string; target: string }[], verifiedTargets: readonly string[]): DataCompareBatchConfiguration | undefined {
  const name = (table: string) => {
    if (family !== 'postgresql') return table;
    const relation = postgresRelationName(table);
    return postgresIdentifier(relation.schema) + '.' + postgresIdentifier(relation.name);
  };
  const verified = new Set(verifiedTargets.map(name));
  const checked = pairs.filter(pair => verified.has(name(pair.target))).map(pair => ({ source: name(pair.source), target: name(pair.target) }));
  const parsed = dataCompareBatchConfigurationSchema.safeParse({ family,
    source: { connectionId: source.connectionId, database: source.database },
    target: { connectionId: target.connectionId, database: target.database }, pairs: checked });
  return parsed.data;
}

/** 旧回执只在原方向与连接范围内作为入口。 */
export function currentStructureDataComparison(configuration: DataCompareBatchConfiguration | undefined,
  source: CompareScope, target: CompareScope) {
  return configuration && sameCompareScope(source, configuration.source) && sameCompareScope(target, configuration.target) ? configuration : undefined;
}
