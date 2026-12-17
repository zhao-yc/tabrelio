import { mysqlDataTransferLimits } from './mysqlDataTransfer';
import { crossEngineComparePageSchema, crossEngineCompareReleaseSchema, crossEngineCompareSelectionPageSchema,
  type CrossEngineTransferCompareInput, type CrossEngineTransferCompareTable } from './postgresMysqlTransfer';
import { z } from 'zod';

export const crossEngineCompareReportFormat = 'tabrelio.cross-engine-data-comparison';
export const crossEngineCompareReportZh = {
  save: '导出跨库差异报告',
  saveTable: '导出此表差异报告',
  saveCategory: '导出此类差异报告',
  saveMatches: '导出搜索结果报告',
  saveSelected: '导出已选差异报告',
  defaultName: '跨库数据差异.json',
  budget: '跨库差异报告超过 20 MiB，请按表、类别或搜索结果导出，或缩小核对范围',
  saved: (tables: number) => `已保存 ${tables} 对表的跨库差异报告`,
} as const;

export const crossEngineCompareReportInputSchema = crossEngineCompareReleaseSchema.extend({
  tableIndex: z.number().int().nonnegative().max(mysqlDataTransferLimits.tables - 1).optional(),
  scope: z.discriminatedUnion('mode', [
    crossEngineComparePageSchema.pick({ side: true, keySearch: true, valueSearch: true, changedFieldIndex: true }).extend({ mode: z.literal('filtered') }),
    crossEngineCompareSelectionPageSchema.pick({ rows: true }).extend({ mode: z.literal('selected') }),
  ]).optional(),
}).refine(({ tableIndex, scope }) => !scope || (scope.mode === 'filtered') === (tableIndex !== undefined), '报告范围与表配对不一致');
export type CrossEngineCompareReportInput = z.infer<typeof crossEngineCompareReportInputSchema>;
type FilteredReport = Extract<NonNullable<CrossEngineCompareReportInput['scope']>, { mode: 'filtered' }>;

export interface CrossEngineCompareReportConnection {
  connection: string;
  dialect: 'postgresql' | 'mysql' | 'mariadb';
}

type ComparedPair = CrossEngineTransferCompareInput['tables'][number];
type Values = (string | null)[];
type ReportDifference = { copies: number } & (
  | { side: 'source'; source: Values }
  | { side: 'target'; target: Values }
  | { side: 'changed'; source: Values; target: Values; changedFields: number[]; updateFields?: number[] }
);

export interface CrossEngineCompareReport {
  format: typeof crossEngineCompareReportFormat;
  version: 1;
  snapshot: 'separate';
  source: CrossEngineCompareReportConnection & { database: string };
  target: CrossEngineCompareReportConnection & { database: string };
  scope?: (FilteredReport | { mode: 'selected' }) & { groups: number };
  tables: (Pick<CrossEngineTransferCompareTable, 'source' | 'target' | 'equal' | 'sourceOnly' | 'targetOnly' | 'changed' | 'fields'> &
    Pick<ComparedPair, 'filter' | 'targetFilter'> & { keyColumns: ComparedPair['fields']; differences: ReportDifference[] })[];
}
