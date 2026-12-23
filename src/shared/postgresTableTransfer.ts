import { z } from 'zod';
import { postgresAdvancedTableFilterSchema, postgresTableTargetSchema, type PostgresTableOutcome } from './postgresTable';
import { dataFieldMappingSchema } from './dataCompareMapping';
import { postgresNewIdentifier } from './postgresCreateTable';
import { parsePostgresCatalogName, postgresIdentifier } from './postgresSql';
import { postgresStructureScopeSchema, postgresStructureTablePairSchema, postgresStructureTablePairsSchema, type PostgresStructureTablePair } from './postgresStructureCompare';
import { postgresViewBatchLimits, postgresViewCreationPairSchema } from './postgresViewCompare';
import type { FileImportConflictCounts } from './fileImportConflict';

const endpoint = postgresTableTargetSchema.omit({ tabId: true });
export const postgresTableTransferExistingModes = ['append', 'merge', 'update-existing', 'skip-existing', 'replace'] as const;
export const postgresTableTransferModes = [...postgresTableTransferExistingModes, 'create-structure', 'create-data'] as const;
const mode = z.enum(postgresTableTransferModes);
const activeFilter = postgresAdvancedTableFilterSchema.refine(filter => filter.rules.some(rule => rule.enabled !== false), '请启用至少一条筛选条件');
export const postgresTableReplacementSchema = z.discriminatedUnion('scope', [
  z.object({ scope: z.literal('all') }).strict(),
  z.object({ scope: z.literal('filtered'), filter: activeFilter }).strict(),
]);
export type PostgresTableReplacement = z.infer<typeof postgresTableReplacementSchema>;
const configuration = z.object({ source: endpoint, target: endpoint, mode: mode.optional(),
  mapping: dataFieldMappingSchema.optional(), sourceFilter: activeFilter.optional(), replacement: postgresTableReplacementSchema.optional(),
  parentPairs: postgresStructureTablePairsSchema.optional() });
const distinct = ({ source, target }: z.infer<typeof configuration>) =>
  source.connectionId !== target.connectionId || source.database !== target.database || source.table !== target.table;
const validKeys = (input: z.infer<typeof configuration>) => postgresTableTransferUsesKey(input.mode) || !input.mapping?.some(field => field.key);
const validReplacement = (input: z.infer<typeof configuration>) => (input.mode === 'replace') === !!input.replacement;
const validCreation = (input: z.infer<typeof configuration>) => {
  if (!postgresTableTransferCreatesTable(input.mode)) return true;
  const target = parsePostgresCatalogName(input.target.table);
  return !!target && postgresNewIdentifier.safeParse(target.schema).success && postgresNewIdentifier.safeParse(target.name).success &&
    !target.schema.startsWith('pg_') && target.schema !== 'information_schema' && !input.mapping &&
    (input.mode !== 'create-structure' || !input.sourceFilter);
};

const invalidParents = '外键父表配对只用于新建目标表，两侧不得与待建表或其他父表配对重叠';
function validCreationPairs(creating: boolean, tables: readonly PostgresStructureTablePair[],
  pairs: readonly PostgresStructureTablePair[] | undefined) {
  if (!pairs?.length) return true;
  if (!creating) return false;
  function qualified(value: string) {
    const parsed = parsePostgresCatalogName(value);
    return parsed && postgresIdentifier(parsed.schema) + '.' + postgresIdentifier(parsed.name);
  }
  const sources = new Set(tables.map(table => qualified(table.source))), targets = new Set(tables.map(table => qualified(table.target)));
  for (const pair of pairs) {
    const source = qualified(pair.source), target = qualified(pair.target);
    if (!source || !target || sources.has(source) || targets.has(target)) return false;
    sources.add(source); targets.add(target);
  }
  return true;
}

export const postgresTableTransferConfigurationSchema = configuration.strict().refine(distinct, '请选择不同的来源和目标表')
  .refine(validKeys, '匹配键适用于合并、仅更新和仅补入').refine(validReplacement, '请选择替换的目标范围')
  .refine(validCreation, '请选择可建表的 schema 和有效的新表名。新建表使用来源的字段定义')
  .refine(input => validCreationPairs(postgresTableTransferCreatesTable(input.mode), [{ source: input.source.table, target: input.target.table }], input.parentPairs), invalidParents);
export const postgresTableTransferPreviewSchema = postgresTableTransferConfigurationSchema.safeExtend({
  taskId: z.uuid(), tablePairs: postgresStructureTablePairsSchema.optional(),
}).refine(input => !input.tablePairs || postgresTableTransferCreatesTable(input.mode), '外键父表配对只用于新建目标表')
  .refine(input => validCreationPairs(postgresTableTransferCreatesTable(input.mode), input.tablePairs ?? [], input.parentPairs), invalidParents);
export const postgresTableTransferApplySchema = postgresTableTransferPreviewSchema.safeExtend({ token: z.uuid(), confirmation: z.string().min(1).max(1024) });
export type PostgresTableTransferConfiguration = z.infer<typeof postgresTableTransferConfigurationSchema>;
export type PostgresTableTransferMode = z.infer<typeof mode>;
export function postgresTableTransferUsesKey(mode: PostgresTableTransferMode | undefined): boolean {
  return mode === 'merge' || mode === 'update-existing' || mode === 'skip-existing';
}
export function postgresTableTransferCreatesTable(mode: PostgresTableTransferMode | undefined): boolean {
  return mode === 'create-structure' || mode === 'create-data';
}
export type PostgresTableTransferInput = z.infer<typeof postgresTableTransferPreviewSchema>;
export type PostgresTableTransferApplyInput = z.infer<typeof postgresTableTransferApplySchema>;
export type PostgresTableTransferEndpoint = z.infer<typeof endpoint>;
export interface PostgresTableTransferPreview {
  token: string;
  columns: { name: string; source: string; type: string; generated: boolean }[];
  rows: number;
  confirmation: string;
  sql: string;
  merge?: { key: string; columns: string[]; counts: FileImportConflictCounts };
  replacement?: { deleted: number };
}
/** 目标提交已获确认后交付逐项结果，按实际写入模式提供计数。 */
export interface PostgresTransferObjectResult {
  source: string;
  target: string;
  records: number | null;
  created?: true;
  view?: true;
  counts?: FileImportConflictCounts;
  deleted?: number;
}
export type PostgresTableTransferOutcome = PostgresTableOutcome & { transferredObjects?: PostgresTransferObjectResult[] };
export const postgresTableTransferLimits = { rows: 100_000, bytes: 256 * 1024 * 1024, lifetimeMs: 5 * 60_000, timeoutMs: 180_000 };
export const postgresTableTransferBatchLimits = { tables: 16, sqlBytes: 2 * 1024 * 1024 };
const batchEntry = z.object({ source: endpoint.shape.table, target: endpoint.shape.table, sourceFilter: activeFilter.optional(),
  mode: mode.optional(), mapping: dataFieldMappingSchema.optional(), replacement: postgresTableReplacementSchema.optional(),
}).strict();
const batchCreatesTable = (input: { mode: PostgresTableTransferMode; tables: readonly { mode?: PostgresTableTransferMode }[] }) =>
  input.tables.some(table => postgresTableTransferCreatesTable(table.mode ?? input.mode));
const viewReferencePair = postgresStructureTablePairSchema.extend({ kind: z.enum(['table', 'view']) });
export type PostgresTransferViewReferencePair = z.infer<typeof viewReferencePair>;
const batchCreatesViews = (input: { mode: PostgresTableTransferMode; tables: readonly { mode?: PostgresTableTransferMode }[] }) =>
  batchCreatesTable(input) || !input.tables.length && postgresTableTransferCreatesTable(input.mode);
export const postgresTableTransferBatchConfigurationSchema = z.object({
  source: postgresStructureScopeSchema, target: postgresStructureScopeSchema,
  mode, tables: z.array(batchEntry).max(postgresTableTransferBatchLimits.tables),
  parentPairs: postgresStructureTablePairsSchema.optional(),
  views: z.array(postgresViewCreationPairSchema).min(1).max(postgresViewBatchLimits.views).optional(),
  viewReferencePairs: z.array(viewReferencePair).min(1).max(postgresViewBatchLimits.views).optional(),
}).strict().refine(input => new Set(input.tables.map(table => table.source)).size === input.tables.length &&
  new Set(input.tables.map(table => table.target)).size === input.tables.length, '批量传输含重复来源或目标表')
  .refine(input => input.tables.every(({ source, target, mode: tableMode, ...options }) =>
    !!parsePostgresCatalogName(source) && !!parsePostgresCatalogName(target) && postgresTableTransferConfigurationSchema.safeParse({
      ...options, source: { ...input.source, table: source }, target: { ...input.target, table: target }, mode: tableMode ?? input.mode,
    }).success), '请为每组选择不同的有效来源和目标表，并检查字段映射、筛选及替换范围')
  .refine(input => validCreationPairs(batchCreatesTable(input), input.tables, input.parentPairs), invalidParents)
  .refine(input => !!input.views || input.tables.length >= 2 || input.tables.length === 1 && !!input.parentPairs,
    '请选择要新建的视图、至少两张来源表，或一张带已有父表配对的表')
  .refine(input => validCreationPairs(batchCreatesViews(input), [...input.tables, ...(input.parentPairs ?? [])], input.views) &&
    (!input.views || input.source.connectionId !== input.target.connectionId || input.source.database !== input.target.database ||
      input.views.every(view => view.source !== view.target)), '请选择新建视图或随新建表传输视图，两侧名称不得与其他配对冲突')
  .refine(input => validCreationPairs(!!input.views, [...input.tables, ...(input.parentPairs ?? []), ...(input.views ?? [])], input.viewReferencePairs),
    '视图依赖配对只用于本批未选的已有表或视图，两侧名称不得重复');
export const postgresTableTransferBatchPreviewSchema = postgresTableTransferBatchConfigurationSchema.safeExtend({
  taskId: z.uuid(), tablePairs: postgresStructureTablePairsSchema.optional(),
}).refine(input => {
  if (!input.tablePairs) return true;
  const sources = new Set(input.tables.map(table => table.source)), targets = new Set(input.tables.map(table => table.target));
  return batchCreatesTable(input) && input.tablePairs.every(pair =>
    !!parsePostgresCatalogName(pair.source) && !!parsePostgresCatalogName(pair.target) && !sources.has(pair.source) && !targets.has(pair.target));
}, '已有父表配对只用于批量新建，且不得与待建表配对重叠')
  .refine(input => validCreationPairs(batchCreatesTable(input), input.tablePairs ?? [], input.parentPairs), invalidParents)
  .refine(input => validCreationPairs(batchCreatesViews(input), input.tablePairs ?? [], input.views), '待建视图不得与已有父表配对重叠')
  .refine(input => validCreationPairs(!!input.views, input.tablePairs ?? [], input.viewReferencePairs), '视图依赖不得与已有父表配对重叠');
export const postgresTableTransferBatchApplySchema = postgresTableTransferBatchPreviewSchema.safeExtend({
  token: z.uuid(), confirmation: postgresStructureScopeSchema.shape.database,
});
export type PostgresTableTransferBatchConfiguration = z.infer<typeof postgresTableTransferBatchConfigurationSchema>;
export type PostgresTableTransferBatchInput = z.infer<typeof postgresTableTransferBatchPreviewSchema>;
export type PostgresTableTransferBatchApplyInput = z.infer<typeof postgresTableTransferBatchApplySchema>;
export interface PostgresTableTransferBatchPreview {
  token: string;
  confirmation: string;
  tables: { source: string; target: string; rows: number; mode?: PostgresTableTransferMode; merge?: PostgresTableTransferPreview['merge'];
    defaultFields?: string[];
    replacement?: PostgresTableTransferPreview['replacement'] }[];
  deleteOrder?: string[];
  cycles?: string[][];
  views?: { source: string; target: string; mappedRelations: PostgresStructureTablePair[] }[];
  sql: string;
}
export const postgresTableTransferZh = {
  title: 'PostgreSQL 数据传输', source: '来源', target: '目标',
  scope: '实际数据取自执行时的来源快照。',
  mode: '传输方式', append: '追加到已有表', merge: '按键合并',
  updateExisting: '仅更新已有行', skipExisting: '仅补入缺失行', replace: '替换目标数据',
  createStructure: '新建表 · 仅结构', createData: '新建表 · 结构和数据',
  createFromComparison: 'PostgreSQL 补建目标表', backToComparison: '返回多表比较',
  stageCreation: '将待建表加入同步清单',
  createSchema: '目标 schema', createName: '新表名', schemaLoading: '正在读取可建表的 schema', noWritableSchema: '目标库没有可建表的 schema',
  sourceFilter: '来源记录筛选', filterLoading: '正在读取来源字段',
  targetFilter: '目标记录筛选', targetFilterLoading: '正在读取目标字段',
  targetScope: '替换范围', chooseScope: '选择目标范围', allTarget: '整张目标表', filteredTarget: '满足目标条件的记录',
  replaceHint: '替换会删除范围内的目标记录，再写入来源记录。',
  filteredReplaceHint: '写入后的每条记录都须满足目标条件。',
  filteredRows: (count: number) => `已启用 ${count} 条来源条件`, wholeSource: '来源范围为整表',
  mapping: '字段映射', resetMapping: '恢复默认映射',
  mappingHint: '默认按同名字段配对。添加配对后仅传输列出的字段。',
  keyHint: '默认按目标主键匹配，也可标记目标完整的非空唯一键。',
  preview: '预览传输', apply: '确认追加', applyMerge: '确认合并', applyUpdate: '确认更新已有行', applyMissing: '确认补入缺失行',
  applyReplace: '确认替换',
  applyCreate: '确认新建并传输',
  confirm: '输入准确的目标名',
  busy: '正在核对或传输 PostgreSQL 数据', cancel: '取消传输', close: '关闭',
  sql: '查看写入语句', rows: (count: number) => `将追加 ${count} 行`,
  creationRows: (count: number, structureOnly: boolean) => structureOnly ? '将新建空表' : `将新建表并写入 ${count} 行`,
  replacementRows: (deleted: number, inserted: number) => `删除 ${deleted} 行 · 写入 ${inserted} 行`,
  matchKey: '匹配键',
  counts: (value: FileImportConflictCounts) => `新增 ${value.inserted} 行 · 更新 ${value.matchedUpdates} 行 · 保留已有 ${value.skippedExisting} 行` +
    (value.skippedMissing ? ` · 跳过缺失 ${value.skippedMissing} 行` : ''),
  field: '字段', type: '类型', readback: '目标生成并核对',
  unknown: '未取得完整回执，请先核对目标数据。',
} as const;
