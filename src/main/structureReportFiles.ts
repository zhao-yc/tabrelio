import { basename } from 'node:path';
import { structureCompareBatchReportFormat, structureCompareBatchReportSchema, structureCompareExtractFormat,
  structureCompareExtractSchema, structureCompareReportBytes, structureCompareReportZh as text, type SavedStructureFile } from '../shared/structureCompareReport';
import { batchPairLimit } from '../shared/dataCompareBatch';
import { postgresViewBatchLimits } from '../shared/postgresViewCompare';
import { readOwnedLocalFile } from './binaryCellFiles';

/** 不让超长数组进入逐项校验。报告中最大集合为每个对象的两万条差异，其他集合更小。 */
function checkCollections(value: unknown, depth = 0) {
  if (!value || typeof value !== 'object') return;
  if (depth > 12) throw Error(text.invalid);
  if (Array.isArray(value)) {
    if (value.length > 20_000) throw Error(text.invalid);
    for (const item of value) checkCollections(item, depth + 1);
  } else {
    for (const child of Object.values(value)) checkCollections(child, depth + 1);
  }
}

/** 文件只提供对照材料。严格复用导出格式，拒绝额外属性，解析错误不得带出文件路径和定义原文。 */
export async function readStructureReportFile(path: string, guard: () => void): Promise<SavedStructureFile> {
  const data = await readOwnedLocalFile(path, guard, structureCompareReportBytes, text);
  guard();
  let report: SavedStructureFile['report'];
  try {
    const input = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data));
    const entries = input?.format === structureCompareExtractFormat ? input.objects :
      input?.format === structureCompareBatchReportFormat ? input.comparisons : undefined;
    if (!Array.isArray(entries) || entries.length > batchPairLimit + postgresViewBatchLimits.views) throw Error(text.invalid);
    checkCollections(entries);
    report = input.format === structureCompareExtractFormat ? structureCompareExtractSchema.parse(input) :
      structureCompareBatchReportSchema.parse(input);
  } catch { throw Error(text.invalid); }
  guard();
  return { name: basename(path), report };
}
