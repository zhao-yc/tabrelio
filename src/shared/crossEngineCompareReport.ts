import { mysqlDataTransferLimits } from './mysqlDataTransfer';
import { crossEngineCompareReleaseSchema, type CrossEngineTransferCompareInput, type CrossEngineTransferCompareTable } from './postgresMysqlTransfer';
import { z } from 'zod';

export const crossEngineCompareReportFormat = 'tabrelio.cross-engine-data-comparison';
export const crossEngineCompareReportZh = {
  save: '导出跨库差异报告',
  saveTable: '导出此表差异报告',
  defaultName: '跨库数据差异.json',
  budget: '跨库差异报告超过 20 MiB，请按表分别导出或缩小筛选范围后重新核对',
  saved: (tables: number) => `已保存 ${tables} 对表的跨库差异报告`,
} as const;

export const crossEngineCompareReportInputSchema = crossEngineCompareReleaseSchema.extend({
  tableIndex: z.number().int().nonnegative().max(mysqlDataTransferLimits.tables - 1).optional(),
});
export type CrossEngineCompareReportInput = z.infer<typeof crossEngineCompareReportInputSchema>;

export interface CrossEngineCompareReportConnection {
  connection: string;
  dialect: 'postgresql' | 'mysql' | 'mariadb';
}

type ComparedPair = CrossEngineTransferCompareInput['tables'][number];
type Values = (string | null)[];
type ReportDifference = { copies: number } & (
  | { side: 'source'; source: Values }
  | { side: 'target'; target: Values }
  | { side: 'changed'; source: Values; target: Values; changedFields: number[] }
);

export interface CrossEngineCompareReport {
  format: typeof crossEngineCompareReportFormat;
  version: 1;
  snapshot: 'separate';
  source: CrossEngineCompareReportConnection & { database: string };
  target: CrossEngineCompareReportConnection & { database: string };
  tables: (Pick<CrossEngineTransferCompareTable, 'source' | 'target' | 'equal' | 'sourceOnly' | 'targetOnly' | 'changed' | 'fields'> &
    Pick<ComparedPair, 'filter' | 'targetFilter'> & { keyColumns: ComparedPair['fields']; differences: ReportDifference[] })[];
}
