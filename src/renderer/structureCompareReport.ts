import type { PostgresStructureComparison } from '../shared/postgresStructureCompare';
import type { PostgresViewCompareDetail, PostgresViewComparison } from '../shared/postgresViewCompare';
import type { SchemaCompareReport } from '../shared/schemaCompare';
import { structureCompareBatchReportFormat, structureCompareReportBytes, structureCompareReportFormat, structureCompareReportZh,
  type StructureCompareBatchReport, type StructureCompareReport } from '../shared/structureCompareReport';

type Endpoint = { connectionId: string; database: string; table: string };
type Connections = readonly { id: string; name: string }[];

export function structureReportEndpoint(value: Endpoint, connections: Connections): StructureCompareReport['source'] {
  return { connection: connections.find(profile => profile.id === value.connectionId)?.name ?? '', database: value.database, table: value.table };
}

export function sqliteStructureReportRow(category: string, { name, source, target, summary }: {
  name: string; source?: string | null; target?: string | null; summary?: string;
}): StructureCompareReport['differences'][number] {
  return { category, name, summary,
    status: source === undefined && target === undefined ? 'unknown' : source === undefined ? 'removed' : target === undefined ? 'added' : 'changed',
    source: source === undefined ? undefined : { definition: source }, target: target === undefined ? undefined : { definition: target },
  };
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

export function captureMysqlStructureReport(report: SchemaCompareReport, connections: Connections): StructureCompareReport {
  return { format: structureCompareReportFormat, version: 1, engine: 'mysql-family', scope: 'table',
    source: { ...structureReportEndpoint(report.source, connections), version: report.sourceVersion },
    target: { ...structureReportEndpoint(report.target, connections), version: report.targetVersion },
    differences: mysqlStructureReportRows(report),
    coverage: { comparable: report.comparable, same: report.counts.same, ignored: report.ignored,
      ignoredFragments: report.ignoredFragments.map(({ side, category, rawSql }) => ({ side, category, definition: rawSql })) },
  };
}

export function capturePostgresStructureReport(source: Endpoint, target: Endpoint, connections: Connections,
  report: PostgresStructureComparison | PostgresViewComparison): StructureCompareReport {
  const endpoints = { source: structureReportEndpoint(source, connections), target: structureReportEndpoint(target, connections) };
  const document = { format: structureCompareReportFormat, version: 1, engine: 'postgresql', ...endpoints } as const;
  if ('source' in report) {
    const definition = ({ definition, columns, options, comment }: PostgresViewCompareDetail) => ({ definition,
      columns: columns.map(({ name, type, collation }) => ({ name, type, collation })), options, comment });
    return { ...document, scope: 'view', viewDefinitions: { source: definition(report.source), target: report.target && definition(report.target) },
      differences: report.differences.map(({ action, blocked }) => ({ category: 'view', name: action, status: action === 'create' ? 'added' : 'changed', blocked })),
    };
  }
  return { ...document, scope: 'table', differences: postgresStructureReportRows(report), partitionPolicyScope: report.partitionPolicyScope };
}

/** 逐对计量和投影。超额时结束导出，避免把截断的报告或仍可写入的快照交给主进程。 */
export function captureStructureCompareBatch<T>(engine: StructureCompareBatchReport['engine'], items: readonly T[],
  capture: (item: T) => StructureCompareBatchReport['comparisons'][number] | undefined, maxBytes = structureCompareReportBytes): StructureCompareBatchReport {
  const report: StructureCompareBatchReport = { format: structureCompareBatchReportFormat, version: 1, engine, comparisons: [] };
  const encoder = new TextEncoder();
  let bytes = encoder.encode(JSON.stringify(report)).byteLength + 1;
  for (const item of items) {
    const entry = capture(item);
    if (!entry) continue;
    // 主进程额外写入一个换行，数组中的相邻项目只有一个逗号。
    bytes += encoder.encode(JSON.stringify(entry)).byteLength + (report.comparisons.length ? 1 : 0);
    if (bytes > maxBytes) throw Error(structureCompareReportZh.batchBudget);
    report.comparisons.push(entry);
  }
  return report;
}
