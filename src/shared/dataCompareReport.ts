import { z } from 'zod';
import { networkCompareFilterSchema, sqliteCompareFilterSchema } from './dataComparePairFilter';
import { dataCompareKeySearchLimit } from './dataCompareValues';

export const dataCompareReportFormat = 'tabrelio.data-comparison';
export const dataCompareReportBytes = 20 * 1024 * 1024;
export const dataCompareReportZh = {
  save: '导出差异报告', saveSelected: '导出已选差异报告', saving: '正在保存差异报告…',
  defaultName: '表数据差异.json', fileType: 'JSON 差异报告', extension: '请选择 .json 格式的目标文件',
  budget: '差异报告超过 20 MiB，请缩小筛选范围后再导出', failed: '保存差异报告失败',
  saved: (rows: number) => `已保存差异报告，包含 ${rows} 条差异`,
} as const;

const text = z.string().max(1024);
const name = text.min(1);
const endpoint = z.object({ connection: text, database: name, table: name }).strict();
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
  format: z.literal(dataCompareReportFormat), version: z.literal(1),
  engine: z.enum(['sqlite', 'postgresql', 'mysql-family']), source: endpoint, target: endpoint,
  snapshot: z.enum(['shared', 'separate']),
  comparisonFilter: z.union([networkCompareFilterSchema, sqliteCompareFilterSchema]).optional(),
  filterScope: z.enum(['either-side', 'independent']).optional(),
  scope: z.discriminatedUnion('mode', [
    z.object({ mode: z.literal('selected') }).strict(),
    z.object({ mode: z.literal('filtered'), kind: z.union([kind, z.literal('all')]), key: z.string().max(dataCompareKeySearchLimit) }).strict(),
  ]),
  columns: z.array(z.object({ source: name, target: name, type: text.optional() }).strict()).min(1).max(4096),
  keyColumns: z.array(z.object({ source: name, target: name }).strict()).min(1).max(4096),
  totals: z.object({ sourceRows: count, targetRows: count, equal: count,
    differences: z.object({ 'source-only': count, 'target-only': count, different: count }).strict() }).strict(),
  differences: z.array(z.object({ kind, key: z.array(value).min(1).max(4096), cells: z.array(cell).min(1).max(4096) }).strict()).max(20_000),
}).strict().refine(report => report.differences.every(row => row.key.length === report.keyColumns.length && row.cells.every(cell =>
  cell.column < report.columns.length && (cell.source !== undefined) === (row.kind !== 'target-only') &&
    (cell.target !== undefined) === (row.kind !== 'source-only'))), '差异报告的键或字段与比较结果不一致');

export type DataCompareReport = z.infer<typeof dataCompareReportSchema>;

/** JSON.stringify 会把数字负零变成零。报告用带类型的原文保留符号。 */
export function encodeDataCompareReport(report: DataCompareReport): string {
  return JSON.stringify(report, (_key, value: unknown) => Object.is(value, -0) ? { type: 'real', value: '-0' } : value) + '\n';
}
