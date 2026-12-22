import { useEffect, useRef, useState } from 'react';
import { mappedKeyNames, type DataCompareMapping } from '../shared/dataCompareMapping';
import { dataCompareBatchReportFormat, dataCompareExtractFormat, dataCompareReportBytes, dataCompareReportFormat, dataCompareReportZh as text, encodeDataCompareReport, transferDataCompareReportVersion,
  type DataCompareBatchReport, type DataCompareReport, type DataCompareReportDocument } from '../shared/dataCompareReport';
import type { PostgresDataCompareOutput } from '../shared/postgresDataCompare';
import type { SqliteDataCompareOutput } from '../shared/sqliteDataCompare';
import { errorMessage, invoke } from './lib';

type CompareOutput = SqliteDataCompareOutput | PostgresDataCompareOutput;
type ReportContext = Pick<DataCompareReport, 'engine' | 'source' | 'target' | 'comparisonFilter' | 'sqliteNetworkFilters' | 'scope' | 'transferScope'>;

/** 原差异使用列序号。报告固化两侧列名和联合键顺序，保留比较返回的原值。 */
export function captureDataCompareReport(output: CompareOutput, mapping: DataCompareMapping,
  differences: readonly DataCompareReport['differences'][number][], context: ReportContext): DataCompareReport {
  const shared = 'snapshot' in output ? output.snapshot === 'one-file' : output.sharedSnapshot;
  const targetKeys = mapping.length ? mappedKeyNames(mapping, 'target') : output.keyColumns;
  return {
    format: dataCompareReportFormat, version: context.transferScope ? transferDataCompareReportVersion : 1, ...context, snapshot: shared ? 'shared' : 'separate',
    ...(output.filterScope ? { filterScope: output.filterScope } : {}),
    ...('sqliteNetworkKeyRange' in output && output.sqliteNetworkKeyRange ? { sqliteNetworkKeyRange: output.sqliteNetworkKeyRange } : {}),
    columns: output.columns.map((column, index) => {
      const name = typeof column === 'string' ? column : column.name;
      return { source: name, target: mapping[index]?.target ?? name, ...(typeof column === 'string' ? {} : { type: column.type }) };
    }),
    keyColumns: output.keyColumns.map((source, index) => ({ source, target: targetKeys[index] })),
    totals: { sourceRows: output.sourceRows, targetRows: output.targetRows, equal: output.equal, differences: output.counts },
    differences: [...differences],
  };
}

/** 逐对计量 UTF-8，只保留能进入报告的内容。超额时由调用者结束批次，避免保存不完整的文件。 */
export function collectDataCompareBatchReport(maxBytes = dataCompareReportBytes, transferReview = false) {
  const document: DataCompareBatchReport = { format: dataCompareBatchReportFormat,
    version: transferReview ? transferDataCompareReportVersion : 1, comparisons: [] };
  const encoder = new TextEncoder();
  let bytes = encoder.encode(encodeDataCompareReport(document)).byteLength;
  function append(entry: DataCompareBatchReport['comparisons'][number]) {
    const entryVersion = entry.status === 'compared' ? entry.report.version : entry.transferScope ? transferDataCompareReportVersion : 1;
    if (entryVersion !== document.version) throw Error('同一批报告须来自相同的比较方式');
    // 子项末尾换行的一个字节等于数组分隔符。首项没有分隔符。
    const next = bytes + encoder.encode(encodeDataCompareReport(entry)).byteLength - (document.comparisons.length ? 0 : 1);
    if (next > maxBytes) throw Error(text.batchBudget);
    document.comparisons.push(entry);
    bytes = next;
  }
  return { document, append };
}

export function useDataCompareReportSave() {
  const active = useRef(false);
  const mounted = useRef(false);
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  function clear() { setStatus(''); setError(''); }

  async function save(report: DataCompareReportDocument) {
    if (active.current || !mounted.current) return;
    active.current = true; setPending(true); clear();
    try {
      const saved = await invoke('dataCompare.report.save', { report });
      if (saved && mounted.current) setStatus(report.format === dataCompareExtractFormat
        ? text.extractSaved(report.reports.length, report.reports.reduce((total, item) => total + item.differences.length, 0))
        : report.format === dataCompareBatchReportFormat
        ? text.batchSaved(report.comparisons.length, report.comparisons.filter(pair => pair.status === 'failed').length)
        : text.saved(report.differences.length));
    } catch (reason) { if (mounted.current) setError(errorMessage(reason)); }
    finally { active.current = false; if (mounted.current) setPending(false); }
  }
  return { active, pending, status, error, clear, save };
}
