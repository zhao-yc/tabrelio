import { z } from 'zod';
import { batchPairLimit } from './dataCompareBatch';
import { postgresViewBatchLimits } from './postgresViewCompare';

export const structureCompareReportFormat = 'tabrelio.structure-comparison';
export const structureCompareBatchReportFormat = 'tabrelio.structure-comparison-batch';
export const structureCompareExtractFormat = 'tabrelio.structure-comparison-extract';
export const structureCompareReportBytes = 20 * 1024 * 1024;
export const structureCompareReportZh = {
  save: '导出结构差异报告', saving: '正在保存结构差异报告…', defaultName: '表结构差异.json',
  batchSave: '导出多对象结构差异报告', batchName: '多对象结构差异.json', batchBudget: '多对象结构差异报告超过 20 MiB，请缩小比较范围后分批导出',
  extractSave: '导出结构差异选摘', extractName: '结构差异选摘.json',
  open: '载入结构报告或选摘', invalid: '请选择有效的 Tabrelio 多对象结构差异报告或选摘（UTF-8 JSON）。',
  readFailed: '无法读取结构差异文件，请检查文件和权限。', openLimit: '结构差异文件不能超过 20 MiB。',
  busy: '正在处理其他文件，请稍后重试。', shutdown: '客户端正在退出，无法载入结构差异文件。',
  extractSaved: (pairs: number, rows: number) => `已保存结构差异选摘，包含 ${pairs} 对对象、${rows} 项差异`,
  fileType: 'JSON 结构差异报告', budget: '结构差异报告超过 20 MiB', failed: '保存结构差异报告失败',
  saved: (count: number) => `已保存结构差异报告，包含 ${count} 项差异`,
  batchSaved: (count: number) => `已保存多对象结构差异报告，包含 ${count} 对对象`,
} as const;

const name = z.string().min(1).max(2048);
const definition = z.string().max(structureCompareReportBytes);
const names = z.array(name).max(10_000);
const endpoint = z.object({ connection: z.string().max(1024), database: name, table: name, version: name.optional() }).strict();
const status = z.enum(['added', 'removed', 'changed', 'unknown']);
const fragment = z.object({
  definition: definition.nullable(), ordinal: z.number().int().nonnegative().optional(),
  triggerContext: z.object({ event: name, timing: name, order: z.number().int().positive(), definer: definition,
    sqlMode: definition, charset: definition, collation: definition, databaseCollation: definition }).strict().optional(),
}).strict();
const tableDefinition = z.object({ tableSql: definition, triggers: z.array(z.object({ name, sql: definition }).strict()).max(10_000) }).strict();
const viewDefinition = z.object({ definition, columns: z.array(z.object({ name, type: name, collation: name.nullable().optional() }).strict()).max(10_000),
  options: names, comment: definition.nullable() }).strict();
const engine = z.enum(['sqlite', 'postgresql', 'mysql-family']);
const count = z.number().int().min(0).max(20_000);

const difference = z.object({
  category: name, name: z.string().max(2048), status,
  source: fragment.optional(), target: fragment.optional(),
  summary: definition.optional(), blocked: definition.optional(),
  reasons: z.array(definition).max(100).optional(), changedProperties: names.optional(),
  removal: z.object({ name, required: names, implicit: names }).strict().optional(),
  foreignBinding: z.object({ source: name, target: name, requiresPartition: z.literal(true).optional() }).strict().optional(),
  requiresTriggerParent: z.literal(true).optional(),
  partitionFields: z.array(z.object({ category: name, name }).strict()).max(10_000).optional(),
  copyPartition: z.literal(true).optional(),
}).strict();
const views = z.object({ source: viewDefinition, target: viewDefinition.optional() }).strict();

/** 报告保存已显示的结构定义和比较范围。连接参数、快照令牌和可执行计划不进入文件合同。 */
export const structureCompareReportSchema = z.object({
  format: z.literal(structureCompareReportFormat), version: z.literal(1),
  engine: engine.or(z.literal('sqlite-network')),
  source: endpoint, target: endpoint,
  scope: z.enum(['table', 'view', 'columns', 'indexes', 'triggers', 'checks', 'uniques', 'primary', 'foreign']),
  differences: z.array(difference).max(20_000),
  coverage: z.object({ comparable: z.boolean(), same: z.number().int().nonnegative(), ignored: names,
    ignoredFragments: z.array(z.object({ side: z.enum(['source', 'target']), category: name, definition }).strict()).max(10_000),
  }).strict().optional(),
  tableDefinitions: z.object({ source: tableDefinition, target: tableDefinition }).strict().optional(),
  tableDefinitionTextDiffers: z.boolean().optional(),
  columnOrder: z.object({ source: names, target: names }).strict().optional(),
  viewDefinitions: views.optional(),
  partitionPolicyScope: z.literal(true).optional(),
  sqliteNetwork: z.object({ sqliteSide: z.enum(['source', 'target']), networkDialect: z.enum(['postgresql', 'mysql', 'mariadb']) }).strict().optional(),
}).strict().refine(report => report.scope === 'view' ? report.engine === 'postgresql' && !!report.viewDefinitions : !report.viewDefinitions,
  '视图报告须包括已读取的视图定义').refine(report => report.engine === 'sqlite-network'
    ? (report.scope === 'columns' || report.scope === 'indexes') && !!report.sqliteNetwork : !report.sqliteNetwork,
  'SQLite 跨库结构报告须注明比较类别、SQLite 所在侧和网络库类型');

export type StructureCompareReport = z.infer<typeof structureCompareReportSchema>;

const pair = z.object({ object: z.enum(['table', 'view']), source: endpoint, target: endpoint });
const batchEntry = z.discriminatedUnion('status', [
  z.object({ status: z.literal('compared'), report: structureCompareReportSchema }).strict(),
  pair.extend({ status: z.literal('summary'), reason: z.enum(['same', 'detail-budget']), counts: z.object({
    added: count, removed: count, changed: count, unknown: count, same: count,
  }).strict() }).strict(),
  pair.extend({ status: z.enum(['failed', 'stale', 'not-compared']) }).strict(),
]);

/** 批次保留当前配对顺序及各对读取结果。摘要和失败项不具备可审阅的完整定义。 */
export const structureCompareBatchReportSchema = z.object({
  format: z.literal(structureCompareBatchReportFormat), version: z.literal(1), engine,
  comparisons: z.array(batchEntry).min(1).max(batchPairLimit + postgresViewBatchLimits.views),
}).strict().refine(batch => batch.comparisons.every(entry => entry.status !== 'compared' || entry.report.engine === batch.engine),
  '报告中的对象须来自同一比较工具');

const maxPairs = batchPairLimit + postgresViewBatchLimits.views;
const position = z.number().int().min(1).max(maxPairs);

/** 选摘保留原报告中的对象和差异序号。同名对象或同名约束也不合并，不能把局部记录保存成完整报告。 */
export const structureCompareExtractSchema = z.object({
  format: z.literal(structureCompareExtractFormat), version: z.literal(1), engine,
  mode: z.enum(['filtered', 'selected']), pairCount: position, detailPairs: position,
  objects: z.array(pair.extend({
    position, total: count, incomplete: z.literal(true).optional(),
    differences: z.array(difference.extend({ position: count.min(1) }).strict()).min(1).max(20_000),
  }).strict()).min(1).max(maxPairs),
}).strict().refine(({ engine, pairCount, detailPairs, objects }) =>
  objects.length <= detailPairs && detailPairs <= pairCount &&
  objects.every((item, i) => item.position <= pairCount && (!i || item.position > objects[i - 1].position) &&
    (item.object !== 'view' || engine === 'postgresql') && (!item.incomplete || engine === 'mysql-family') &&
    item.differences.every((row, j) => row.position <= item.total && (!j || row.position > item.differences[j - 1].position) &&
      (item.object === 'view' ? row.category === 'view' && !!row.source : row.category !== 'view'))),
  '结构差异选摘的对象、序号或比较范围不一致');
export type StructureCompareExtract = z.infer<typeof structureCompareExtractSchema>;
export const structureCompareReportDocumentSchema = z.union([structureCompareReportSchema, structureCompareBatchReportSchema, structureCompareExtractSchema]);
export type StructureCompareBatchReport = z.infer<typeof structureCompareBatchReportSchema>;
export type SavedStructureFile = { name: string; report: StructureCompareBatchReport | StructureCompareExtract };
export type StructureCompareReportDocument = z.infer<typeof structureCompareReportDocumentSchema>;
