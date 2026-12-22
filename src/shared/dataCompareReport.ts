import { z } from 'zod';
import { batchPairLimit } from './dataCompareBatch';
import { networkCompareFilterSchema, sqliteCompareFilterSchema } from './dataComparePairFilter';
import { dataCompareDifferenceFilterSchema } from './dataCompareDifferenceFilter';
import { transferReviewScopeSchema } from './transferCompareScope';
import { sqliteNetworkCompareReportFiltersSchema, sqliteNetworkKeyRangeSchema } from './sqliteNetworkCompare';

export const dataCompareReportFormat = 'tabrelio.data-comparison';
export const dataCompareBatchReportFormat = 'tabrelio.data-comparison-batch';
export const dataCompareExtractFormat = 'tabrelio.data-comparison-extract';
export const transferDataCompareReportVersion = 2;
export const dataCompareReportBytes = 20 * 1024 * 1024;
export const dataCompareReportZh = {
  save: '导出差异报告', saveSelected: '导出已选差异报告', saving: '正在保存差异报告…',
  defaultName: '表数据差异.json', fileType: 'JSON 差异报告', extension: '请选择 .json 格式的目标文件',
  batchName: '多表数据差异.json',
  extractName: '多表差异明细选摘.json', transferExtractName: '传输核对差异明细选摘.json',
  extractSaved: (pairs: number, rows: number) => `已保存 ${pairs} 对表中的 ${rows} 条差异明细`,
  transferName: '传输范围核对报告.json', transferBatchName: '多表传输范围核对报告.json', selection: '选择导出的差异',
  budget: '差异报告超过 20 MiB，请缩小筛选范围后再导出', failed: '保存差异报告失败',
  batchBudget: '多表差异报告超过 20 MiB，请缩小各表的比较范围或分批导出',
  saved: (rows: number) => `已保存差异报告，包含 ${rows} 条差异`,
  batchSaved: (pairs: number, failed: number) => `已保存 ${pairs} 对表的差异报告${failed ? `，其中 ${failed} 对比较失败` : ''}`,
} as const;

const text = z.string().max(1024);
const name = text.min(1);
const endpoint = z.object({ connection: text, database: name, table: name }).strict();
const comparisonFilter = z.union([networkCompareFilterSchema, sqliteCompareFilterSchema]).optional();
const transferScope = transferReviewScopeSchema.optional();
const reportVersion = z.union([z.literal(1), z.literal(transferDataCompareReportVersion)]);
const reportEngine = z.enum(['sqlite', 'postgresql', 'mysql-family', 'sqlite-network']);
const kind = z.enum(['source-only', 'target-only', 'different']);
const count = z.number().int().nonnegative().max(20_000);
const value = z.union([
  z.string().max(dataCompareReportBytes), z.number(), z.boolean(), z.null(),
  z.object({ type: z.literal('binary'), base64: z.string().max(dataCompareReportBytes) }).strict(),
  z.object({ type: z.enum(['integer', 'real']), value: z.string().max(128) }).strict(),
]);
const cell = z.object({ column: z.number().int().nonnegative(), source: value.optional(), target: value.optional() }).strict();

/** 报告只接受用户可见的对象身份及本次比较值。缺行省略该侧字段，SQL NULL 保留为 null。 */
export const dataCompareReportSchema = z.object({
  format: z.literal(dataCompareReportFormat), version: reportVersion,
  engine: reportEngine, source: endpoint, target: endpoint,
  snapshot: z.enum(['shared', 'separate']),
  comparisonFilter,
  sqliteNetworkFilters: sqliteNetworkCompareReportFiltersSchema.optional(),
  sqliteNetworkKeyRange: sqliteNetworkKeyRangeSchema.optional(),
  transferScope,
  filterScope: z.enum(['either-side', 'independent']).optional(),
  scope: z.discriminatedUnion('mode', [
    z.object({ mode: z.literal('selected') }).strict(),
    dataCompareDifferenceFilterSchema.safeExtend({ mode: z.literal('filtered') }),
  ]),
  columns: z.array(z.object({ source: name, target: name, type: text.optional() }).strict()).min(1).max(4096),
  keyColumns: z.array(z.object({ source: name, target: name }).strict()).min(1).max(4096),
  totals: z.object({ sourceRows: count, targetRows: count, equal: count,
    differences: z.object({ 'source-only': count, 'target-only': count, different: count }).strict() }).strict(),
  differences: z.array(z.object({ kind, key: z.array(value).min(1).max(4096), cells: z.array(cell).min(1).max(4096) }).strict()).max(20_000),
}).strict().refine(report => report.transferScope
  ? report.version === transferDataCompareReportVersion && report.engine !== 'sqlite-network' && !report.comparisonFilter && !report.filterScope &&
    (report.engine === 'sqlite') === (report.transferScope.family === 'sqlite')
  : report.version === 1, '报告版本、数据库类型与传输范围不一致')
  .refine(report => {
    const range = report.sqliteNetworkKeyRange;
    if (report.engine !== 'sqlite-network') return !report.sqliteNetworkFilters && !range;
    // 两个方向都能按命中键回查，SQLite 端固定使用 main。跨库比较始终使用独立快照。
    if (report.comparisonFilter || report.snapshot !== 'separate') return false;
    const filters = report.sqliteNetworkFilters;
    if (range) {
      // 不带筛选时也要记录哪张表提供了键，防止把局部核对报告误认为两张整表的比较。
      const excluded = range.side === 'source' ? 'target-only' : 'source-only';
      const { sourceRows, targetRows, equal, differences } = report.totals;
      return !report.filterScope && report[range.sqliteSide].database === 'main' &&
        (!filters || filters.sqliteSide === range.sqliteSide && !(range.side === range.sqliteSide ? filters.network : filters.sqlite)) &&
        !differences[excluded] && !report.differences.some(item => item.kind === excluded) &&
        sourceRows === equal + differences.different + differences['source-only'] &&
        targetRows === equal + differences.different + differences['target-only'];
    }
    return filters ? !!report.filterScope && report[filters.sqliteSide].database === 'main' : !report.filterScope;
  }, 'SQLite 跨引擎报告的筛选须与实际读取范围一致')
  .refine(({ scope, columns }) => scope.mode === 'selected' ||
  (scope.changedColumn === undefined || scope.changedColumn < columns.length) &&
  (scope.valueSearch?.column === undefined || scope.valueSearch.column < columns.length), '差异报告的筛选字段与列映射不一致')
  .refine(report => report.differences.every(row => row.key.length === report.keyColumns.length && row.cells.every(cell =>
  cell.column < report.columns.length && (cell.source !== undefined) === (row.kind !== 'target-only') &&
    (cell.target !== undefined) === (row.kind !== 'source-only'))), '差异报告的键或字段与比较结果不一致');

export type DataCompareReport = z.infer<typeof dataCompareReportSchema>;

const batchComparison = z.discriminatedUnion('status', [
  z.object({ status: z.literal('compared'), report: dataCompareReportSchema.refine(report =>
    report.scope.mode === 'filtered' && report.scope.kind === 'all' && !report.scope.key &&
    report.scope.changedColumn === undefined && !report.scope.valueSearch &&
    report.differences.length === Object.values(report.totals.differences).reduce((total, count) => total + count, 0),
  '多表差异报告须包含该表对的全部比较结果') }).strict(),
  z.object({ status: z.literal('failed'), source: endpoint, target: endpoint, comparisonFilter, transferScope, engine: reportEngine.optional() }).strict()
    .refine(entry => entry.transferScope
      ? !!entry.engine && !entry.comparisonFilter && (entry.engine === 'sqlite') === (entry.transferScope.family === 'sqlite')
      : !entry.engine, '失败表对的数据库类型与传输范围不一致'),
]);

/** 批次保持界面表对顺序，每份子报告单独声明读取快照和筛选范围。 */
export const dataCompareBatchReportSchema = z.object({
  format: z.literal(dataCompareBatchReportFormat), version: reportVersion,
  comparisons: z.array(batchComparison).min(1).max(batchPairLimit),
}).strict().refine(({ version, comparisons }) => comparisons.every(entry => entry.status === 'compared'
  ? entry.report.version === version : !!entry.transferScope === (version === transferDataCompareReportVersion)),
'同一批报告须来自相同的比较方式');

/** 选摘单独标记，避免把筛选或勾选的部分记录当成整批比较结果。每张表保留原统计与实际列序号。 */
export const dataCompareExtractSchema = z.object({
  format: z.literal(dataCompareExtractFormat), version: reportVersion, mode: z.enum(['selected', 'filtered']),
  comparedPairs: z.number().int().min(1).max(batchPairLimit), failedPairs: z.number().int().min(0).max(batchPairLimit),
  reports: z.array(dataCompareReportSchema).min(1).max(batchPairLimit),
}).strict().refine(({ version, mode, reports, comparedPairs, failedPairs }) => {
  if (reports.length > comparedPairs || comparedPairs + failedPairs > batchPairLimit) return false;
  if (new Set(reports.map(item => item.source.table)).size !== reports.length ||
      new Set(reports.map(item => item.target.table)).size !== reports.length) return false;
  return reports.every(({ engine, version: current, scope, differences, totals }) => {
    if (current !== version || scope.mode !== mode || engine === 'sqlite-network' || engine !== reports[0].engine || !differences.length) return false;
    const remaining = { ...totals.differences };
    return differences.every(row => --remaining[row.kind] >= 0 && (scope.mode === 'selected' ||
      (scope.kind === 'all' || scope.kind === row.kind) &&
      (scope.changedColumn === undefined || row.cells.some(cell => cell.column === scope.changedColumn))));
  });
}, '多表差异选摘须与原表对、比较方式和差异范围一致');
export const dataCompareReportDocumentSchema = z.discriminatedUnion('format', [
  dataCompareReportSchema, dataCompareBatchReportSchema, dataCompareExtractSchema,
]);

export type DataCompareExtract = z.infer<typeof dataCompareExtractSchema>;
export type DataCompareBatchReport = z.infer<typeof dataCompareBatchReportSchema>;
export type DataCompareReportDocument = z.infer<typeof dataCompareReportDocumentSchema>;

/** JSON.stringify 会把数字负零变成零。报告用带类型的原文保留符号。 */
export function encodeDataCompareReport(report: DataCompareReportDocument | DataCompareBatchReport['comparisons'][number]): string {
  return JSON.stringify(report, (_key, value: unknown) => Object.is(value, -0) ? { type: 'real', value: '-0' } : value) + '\n';
}
