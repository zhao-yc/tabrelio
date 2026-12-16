import { crossEngineCompareReportInputSchema, type CrossEngineCompareReportConnection } from './crossEngineCompareReport';
import type { CrossEngineStructureTableComparison } from './crossEngineStructureCompare';

export const crossEngineStructureReportFormat = 'tabrelio.cross-engine-structure-comparison';
export const crossEngineStructureReportZh = {
  save: '导出结构差异报告',
  saveTable: '导出此表结构差异报告',
  defaultName: '跨库结构差异.json',
  expired: '结构比较报告已失效，请重新比较',
  tableMissing: '报告中的表配对不存在，请重新比较',
  budget: '跨库结构差异报告超过 20 MiB，请按表分别导出',
  saved: (tables: number) => `已保存 ${tables} 对表的跨库结构差异报告`,
} as const;

export const crossEngineStructureReportInputSchema = crossEngineCompareReportInputSchema;
export type CrossEngineStructureReportInput = import('./crossEngineCompareReport').CrossEngineCompareReportInput;

export interface CrossEngineStructureReportRoute {
  source: CrossEngineCompareReportConnection & { database: string };
  target: CrossEngineCompareReportConnection & { database: string };
}

export interface CrossEngineStructureReport extends CrossEngineStructureReportRoute {
  format: typeof crossEngineStructureReportFormat;
  version: 1;
  comparedAt: string;
  tables: Omit<CrossEngineStructureTableComparison, 'plan'>[];
}
