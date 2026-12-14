import type { PostgresStructureComparison } from '../shared/postgresStructureCompare';
import type { SchemaCompareReport } from '../shared/schemaCompare';
import type { StructureCompareReport } from '../shared/structureCompareReport';

export function structureReportEndpoint(value: { connectionId: string; database: string; table: string },
  connections: readonly { id: string; name: string }[]): StructureCompareReport['source'] {
  return { connection: connections.find(profile => profile.id === value.connectionId)?.name ?? '', database: value.database, table: value.table };
}

/** 只投影比较结果中可审阅的定义。不要将用于确认写入的比较戳、目标绑定或内部 ID 复制到报告。 */
export function postgresStructureReportRows(report: PostgresStructureComparison): StructureCompareReport['differences'] {
  return report.differences.map(({ category, name, source, target, blocked, removal, foreignBinding, requiresTriggerParent, partitionFields, copyPartition }) => ({ category, name,
    status: source === undefined && target === undefined ? 'unknown' : source === undefined ? 'removed' : target === undefined ? 'added' : 'changed',
    source: source === undefined ? undefined : { definition: source }, target: target === undefined ? undefined : { definition: target }, blocked,
    removal, foreignBinding, requiresTriggerParent, partitionFields: partitionFields?.map(({ category, name }) => ({ category, name })), copyPartition,
  }));
}

export function mysqlStructureReportRows(report: SchemaCompareReport): StructureCompareReport['differences'] {
  const fragment = (value: NonNullable<SchemaCompareReport['rows'][number]['source']>) =>
    ({ definition: value.rawSql, ordinal: value.ordinal, triggerContext: value.triggerContext });
  return report.rows.flatMap(({ category, name, status, source, target, reasons, changedProperties }) => status === 'same' ? [] : [{
    category, name, status, source: source && fragment(source), target: target && fragment(target),
    reasons, changedProperties,
  }]);
}
