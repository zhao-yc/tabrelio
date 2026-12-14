import { z } from 'zod';

export const structureCompareReportFormat = 'tabrelio.structure-comparison';
export const structureCompareReportBytes = 20 * 1024 * 1024;
export const structureCompareReportZh = {
  save: '导出结构差异报告', saving: '正在保存结构差异报告…', defaultName: '表结构差异.json',
  fileType: 'JSON 结构差异报告', budget: '结构差异报告超过 20 MiB', failed: '保存结构差异报告失败',
  saved: (count: number) => `已保存结构差异报告，包含 ${count} 项差异`,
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

/** 报告保存已显示的结构定义和比较范围。连接参数、快照令牌和可执行计划不进入文件合同。 */
export const structureCompareReportSchema = z.object({
  format: z.literal(structureCompareReportFormat), version: z.literal(1),
  engine: z.enum(['sqlite', 'postgresql', 'mysql-family']),
  source: endpoint, target: endpoint,
  scope: z.enum(['table', 'columns', 'indexes', 'triggers', 'checks', 'uniques', 'primary', 'foreign']),
  differences: z.array(z.object({ category: name, name: z.string().max(2048), status,
    source: fragment.optional(), target: fragment.optional(),
    summary: definition.optional(), blocked: definition.optional(),
    reasons: z.array(definition).max(100).optional(), changedProperties: names.optional(),
    removal: z.object({ name, required: names, implicit: names }).strict().optional(),
    foreignBinding: z.object({ source: name, target: name, requiresPartition: z.literal(true).optional() }).strict().optional(),
    requiresTriggerParent: z.literal(true).optional(),
    partitionFields: z.array(z.object({ category: name, name }).strict()).max(10_000).optional(),
    copyPartition: z.literal(true).optional(),
  }).strict()).max(20_000),
  coverage: z.object({ comparable: z.boolean(), same: z.number().int().nonnegative(), ignored: names,
    ignoredFragments: z.array(z.object({ side: z.enum(['source', 'target']), category: name, definition }).strict()).max(10_000),
  }).strict().optional(),
  tableDefinitions: z.object({ source: tableDefinition, target: tableDefinition }).strict().optional(),
  partitionPolicyScope: z.literal(true).optional(),
}).strict();

export type StructureCompareReport = z.infer<typeof structureCompareReportSchema>;
