import { createDataCompareDifferenceMatcher, type DataCompareDifferenceFilter, type DataCompareDifferenceValue,
  type DataCompareValueCondition } from '../shared/dataCompareDifferenceFilter';
import { dataCompareExtractFormat, type DataCompareBatchReport, type DataCompareExtract, type DataCompareReport } from '../shared/dataCompareReport';

export type BatchDifferenceFilter = {
  source: string; kind: DataCompareDifferenceFilter['kind']; key: string; changedField: string;
  value?: DataCompareValueCondition & { field: string };
};
export const allDifferences: BatchDifferenceFilter = { source: '', kind: 'all', key: '', changedField: '' };
export type BatchDifference = { ordinal: number; row: DataCompareReport['differences'][number]; report: DataCompareReport };
type TableRows = { report: DataCompareReport; rows: BatchDifference[]; scope: DataCompareReport['scope'] };

/** 序号在整批读取完成后只分配一次。两对表的同名、同值键不能共用勾选。 */
export function indexBatchDifferences(document: DataCompareBatchReport) {
  const groups: TableRows[] = [], failed: { source: string; target: string }[] = [];
  let total = 0;
  for (const entry of document.comparisons) {
    if (entry.status === 'failed') {
      failed.push({ source: entry.source.table, target: entry.target.table });
      continue;
    }
    const { report } = entry;
    groups.push({ report, scope: report.scope, rows: report.differences.map(row => ({ report, row, ordinal: total++ })) });
  }
  return { groups, total, failed, version: document.version };
}

/** 各表按目标字段名独立解析列序号。缺少指定列时跳过整张表，不能退回任意列搜索。 */
export function matchBatchDifferences(groups: TableRows[], filter: BatchDifferenceFilter, display: (value: DataCompareDifferenceValue) => string) {
  const { source, key, kind, changedField, value } = filter;
  return groups.flatMap(({ rows, report }): TableRows[] => {
    if (source && source !== report.source.table) return [];
    const find = (name: string) => report.columns.findIndex(column => column.target === name);
    const changed = changedField ? find(changedField) : undefined;
    const column = value?.field ? find(value.field) : undefined;
    if (changed === -1 || column === -1 || changed !== undefined && kind !== 'different') return [];
    const scope: DataCompareReport['scope'] = {
      mode: 'filtered', kind, key, ...(changed !== undefined ? { changedColumn: changed } : {}),
      ...(value ? { valueSearch: { side: value.side, mode: value.mode, ...(value.query !== undefined ? { query: value.query } : {}),
        ...(column !== undefined ? { column } : {}) } } : {}),
    };
    const match = createDataCompareDifferenceMatcher(scope, display);
    const found = rows.filter(({ row }) => match(row));
    return found.length ? [{ report, rows: found, scope }] : [];
  });
}

/** 核对和导出均从完整快照提取原行，保留跨页、跨表以及被当前筛选隐藏的勾选。 */
export function selectedBatchDifferences(groups: TableRows[], checked: ReadonlySet<number>) {
  if (!checked.size) return [];
  return groups.flatMap(({ report, rows }): TableRows[] => {
    const found = rows.filter(item => checked.has(item.ordinal));
    return found.length ? [{ report, rows: found, scope: { mode: 'selected' } }] : [];
  });
}

export function extractBatchDifferences(index: ReturnType<typeof indexBatchDifferences>, groups: TableRows[]): DataCompareExtract {
  if (!groups.length) throw Error('请选择要导出的差异明细');
  return {
    format: dataCompareExtractFormat, version: index.version, mode: groups[0].scope.mode,
    comparedPairs: index.groups.length, failedPairs: index.failed.length,
    reports: groups.map(({ report, scope, rows }) => ({ ...report, scope, differences: rows.map(item => item.row) })),
  };
}
