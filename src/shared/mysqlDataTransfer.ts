import { z } from 'zod';
import { FILTER_LIMITS, filterRuleSchema, validateFilterRules } from './filtering';
import { mysqlBackupDatabase, mysqlBackupTableName } from './mysqlDatabaseBackup';
import { schemaCompareTablePairSchema, type SchemaCompareTablePair } from './schemaCompare';

export const mysqlDataTransferTitle = 'MySQL／MariaDB 数据传输';
export const mysqlDataTransferLimits = {
  tables: 32, columns: 128, rows: 100000, bytes: 256 * 1024 * 1024, rowBytes: 1024 * 1024,
  spoolBytes: 384 * 1024 * 1024, definitionBytes: 2 * 1024 * 1024, filterBytes: 256 * 1024, viewDependencies: 128, ttlMs: 120000,
} as const;
const id = z.string().min(1).max(200);
const fieldName = z.string().min(1).max(128).refine(value => [...value].length <= 64 && !/[\x00-\x1f\x7f]/u.test(value));
const fields = z.array(z.object({ source: fieldName, target: fieldName.nullable() }).strict()).min(1).max(mysqlDataTransferLimits.columns)
  .refine(items => {
    const targets = items.flatMap(item => item.target === null ? [] : [item.target.toLowerCase()]);
    return targets.length > 0 && new Set(targets).size === targets.length &&
      new Set(items.map(item => item.source.toLowerCase())).size === items.length;
  }, '字段映射须包含待写入字段且不能重复');
const matchKey = z.object({ name: fieldName, columns: z.array(fieldName).min(1).max(mysqlDataTransferLimits.columns) }).strict()
  .refine(key => new Set(key.columns.map(name => name.toLowerCase())).size === key.columns.length, '匹配键字段不能重复');
export type MysqlDataTransferMatchKey = z.infer<typeof matchKey>;
export const mysqlDataTransferFieldMappingSchema = z.object({ table: mysqlBackupTableName, fields, matchKey: matchKey.optional() }).strict()
  .refine(mapping => !mapping.matchKey || mapping.matchKey.columns.every(name => mapping.fields.some(field => field.target === name)),
    '匹配键的全部目标字段都须参与映射');
const rowFilter = z.object({ table: mysqlBackupTableName, filterMode: z.enum(['all', 'any']),
  filters: z.array(filterRuleSchema).min(1).max(FILTER_LIMITS.conditions) }).strict().superRefine(({ filters, filterMode }, context) => {
  try {
    validateFilterRules(filters, filterMode);
    if (!filters.some(filter => filter.enabled !== false)) throw Error('每个筛选范围至少需要启用一条条件。');
  } catch (reason) { context.addIssue({ code: 'custom', message: reason instanceof Error ? reason.message : '筛选条件无效。' }); }
});
export const mysqlDataTransferRowFilterSchema = rowFilter;
const tableNameMapping = z.object({ source: mysqlBackupTableName, target: mysqlBackupTableName }).strict();
const tableReference = z.object({ database: mysqlBackupDatabase, table: mysqlBackupTableName }).strict();
const parentMapping = z.object({ source: tableReference, target: tableReference }).strict();
const collationName = z.string().regex(/^[A-Za-z0-9_]{1,255}$/);
const collationMapping = z.object({ charset: z.string().regex(/^[A-Za-z0-9_]{1,64}$/),
  sourceCollation: collationName, targetCollation: collationName }).strict();
export type MysqlDataTransferFieldMapping = z.infer<typeof mysqlDataTransferFieldMappingSchema>;
/** 两端筛选均按源表键索引。目标列按该源表当前配对的实际目标表解析。 */
export type MysqlDataTransferRowFilter = z.infer<typeof rowFilter>;
export type MysqlDataTransferTableName = z.infer<typeof tableNameMapping>;
export type MysqlDataTransferTableReference = z.infer<typeof tableReference>;
export type MysqlDataTransferParentMapping = z.infer<typeof parentMapping>;
export type MysqlDataTransferTriggerMapping = z.infer<typeof parentMapping>;
export type MysqlDataTransferCollationMapping = z.infer<typeof collationMapping>;
export interface MysqlDataTransferCollationChoices {
  charset: string;
  sources: { collation: string; required: boolean }[];
  targets: string[];
}
export type MysqlDataTransferViewMapping = z.infer<typeof parentMapping>;
export const mysqlDataTransferTableKey = ({ database, table }: MysqlDataTransferTableReference): string => JSON.stringify([database, table]);
export const mysqlDataTransferEndpointSchema = z.object({ connectionId: id, database: mysqlBackupDatabase }).strict();
export const mysqlDataTransferFieldsSchema = mysqlDataTransferEndpointSchema.extend({ table: mysqlBackupTableName, taskId: z.uuid() });
const dependencyObject = z.object({ table: mysqlBackupTableName, kind: z.enum(['table', 'view']) }).strict();
export const mysqlDataTransferDependenciesSchema = mysqlDataTransferEndpointSchema.extend({ taskId: z.uuid(),
  includeTriggers: z.literal(true).optional(),
  objects: z.array(dependencyObject).min(1).max(mysqlDataTransferLimits.tables)
    .refine(items => new Set(items.map(item => item.table.toLowerCase())).size === items.length, '传输依赖对象不能重名'),
});
export type MysqlDataTransferDependencyObject = z.infer<typeof dependencyObject>;
export type MysqlDataTransferDependenciesInput = z.infer<typeof mysqlDataTransferDependenciesSchema>;
export type MysqlDataTransferDependencies = (MysqlDataTransferDependencyObject & {
  references: MysqlDataTransferTableReference[];
  triggerReferences?: MysqlDataTransferTableReference[];
})[];
export const mysqlDataTransferExistingModes = ['append', 'merge', 'updateExisting', 'insertMissing', 'replace', 'replaceRange'] as const;
export const mysqlDataTransferTableModes = ['schema', 'all', ...mysqlDataTransferExistingModes] as const;
const existingMode = z.enum(mysqlDataTransferExistingModes);
const existingModes = new Set<string>(mysqlDataTransferExistingModes);
const transferContent = z.enum([...mysqlDataTransferTableModes, 'syncViews']);
const tableMode = z.enum(mysqlDataTransferTableModes);
const tableContent = z.object({ table: mysqlBackupTableName, content: tableMode }).strict();
export type MysqlDataTransferExistingMode = z.infer<typeof existingMode>;
export type MysqlDataTransferTableContent = z.infer<typeof tableContent>;
export function createsMysqlDataTransferTable(content: string | undefined): content is 'schema' | 'all' {
  return content === 'schema' || content === 'all';
}
export type MysqlDataTransferPrimaryMode = 'merge' | 'updateExisting' | 'insertMissing';
export function isMysqlDataTransferPrimaryMode(content: string | undefined): content is MysqlDataTransferPrimaryMode {
  return content === 'merge' || content === 'updateExisting' || content === 'insertMissing';
}
export function isMysqlDataTransferExistingTableMode(content: string | undefined): content is MysqlDataTransferExistingMode {
  return content !== undefined && existingModes.has(content);
}
export function isMysqlDataTransferReplacement(content: string | undefined): content is 'replace' | 'replaceRange' {
  return content === 'replace' || content === 'replaceRange';
}
export const mysqlDataTransferConfigurationSchema = z.object({
  source: mysqlDataTransferEndpointSchema, target: mysqlDataTransferEndpointSchema,
  tables: z.array(mysqlBackupTableName).max(mysqlDataTransferLimits.tables),
  views: z.array(mysqlBackupTableName).min(1).max(mysqlDataTransferLimits.tables).optional(),
  content: transferContent,
  tableContents: z.array(tableContent).min(1).max(mysqlDataTransferLimits.tables).optional(),
  includeTriggers: z.literal(true).optional(),
  mappings: z.array(mysqlDataTransferFieldMappingSchema).min(1).max(mysqlDataTransferLimits.tables).optional(),
  tableNames: z.array(tableNameMapping).min(1).max(mysqlDataTransferLimits.tables).optional(),
  parentMappings: z.array(parentMapping).min(1).max(mysqlDataTransferLimits.tables).optional(),
  triggerMappings: z.array(parentMapping).min(1).max(mysqlDataTransferLimits.tables).optional(),
  viewMappings: z.array(parentMapping).min(1).max(mysqlDataTransferLimits.viewDependencies).optional(),
  sourceFilters: z.array(rowFilter).min(1).max(mysqlDataTransferLimits.tables).optional(),
  targetFilters: z.array(rowFilter).min(1).max(mysqlDataTransferLimits.tables).optional(),
  collationMappings: z.array(collationMapping).min(1).max(mysqlDataTransferLimits.columns * mysqlDataTransferLimits.tables).optional(),
}).strict().superRefine((input, context) => {
    const objects = [...input.tables, ...input.views ?? []];
    const contents = mysqlDataTransferTableContents(input);
    const creates = [...contents.values()].some(createsMysqlDataTransferTable);
    if (input.tableContents && (input.content === 'syncViews' ||
        new Set(input.tableContents.map(item => item.table)).size !== input.tableContents.length ||
        input.tableContents.some(item => !input.tables.includes(item.table))))
      context.addIssue({ code: 'custom', path: ['tableContents'], message: '传输方式覆盖只用于已选的源表，每张表只能设置一次。' });
    if (input.mappings && (new Set(input.mappings.map(item => item.table)).size !== input.mappings.length ||
        input.mappings.some(item => !isMysqlDataTransferExistingTableMode(contents.get(item.table)))))
      context.addIssue({ code: 'custom', path: ['mappings'], message: '字段映射必须对应已选择的现有目标表' });
    if (!objects.length || objects.length > mysqlDataTransferLimits.tables || new Set(objects.map(name => name.toLowerCase())).size !== objects.length)
      context.addIssue({ code: 'custom', path: ['tables'], message: '请选择传输方式支持且名称不重复的对象。' });
    if (input.content === 'syncViews' && (input.tables.length || !input.views?.length))
      context.addIssue({ code: 'custom', path: ['views'], message: '已有视图同步须选择视图。' });
    if (input.collationMappings && (!creates && !input.views ||
        new Set(input.collationMappings.map(item => item.charset + '/' + item.sourceCollation)).size !== input.collationMappings.length))
      context.addIssue({ code: 'custom', path: ['collationMappings'], message: '排序规则映射只用于跨系列结构迁移，每个源规则只能设置一次。' });
    if (input.mappings?.some(mapping => mapping.matchKey && !isMysqlDataTransferPrimaryMode(contents.get(mapping.table) ?? input.content)))
      context.addIssue({ code: 'custom', path: ['mappings'], message: '匹配键只用于按键合并、更新或补入。' });
    if (input.sourceFilters && (input.content === 'syncViews' ||
        new Set(input.sourceFilters.map(item => item.table)).size !== input.sourceFilters.length ||
        input.sourceFilters.some(item => !input.tables.includes(item.table) || contents.get(item.table) === 'schema') ||
        new TextEncoder().encode(JSON.stringify(input.sourceFilters)).byteLength > mysqlDataTransferLimits.filterBytes))
      context.addIssue({ code: 'custom', path: ['sourceFilters'], message: '筛选须用于已选源表的数据传输，每表一组且合计不超过 256 KiB。' });
    const ranges = input.tables.filter(name => contents.get(name) === 'replaceRange');
    if (ranges.length) {
      const conditions = new Set(input.targetFilters?.map(item => item.table));
      if (!input.targetFilters || conditions.size !== input.targetFilters.length || conditions.size !== ranges.length ||
          ranges.some(name => !conditions.has(name)) ||
          new TextEncoder().encode(JSON.stringify(input.targetFilters)).byteLength > mysqlDataTransferLimits.filterBytes)
        context.addIssue({ code: 'custom', path: ['targetFilters'], message: '每个配对必须有一组目标条件，合计不超过 256 KiB。' });
    } else if (input.targetFilters) context.addIssue({ code: 'custom', path: ['targetFilters'], message: '目标条件仅用于按条件替换。' });
    if (input.includeTriggers && !creates)
      context.addIssue({ code: 'custom', path: ['includeTriggers'], message: '触发器只随新建表的结构传输。' });
    if (input.triggerMappings && (!input.includeTriggers ||
        new Set(input.triggerMappings.map(item => mysqlDataTransferTableKey(item.source))).size !== input.triggerMappings.length))
      context.addIssue({ code: 'custom', path: ['triggerMappings'], message: '每个批次外的触发器依赖只能设置一个目标。' });
    if (input.viewMappings && (!input.views?.length || input.viewMappings.some(item => item.source.database === input.source.database) ||
        new Set(input.viewMappings.map(item => mysqlDataTransferTableKey(item.source))).size !== input.viewMappings.length))
      context.addIssue({ code: 'custom', path: ['viewMappings'], message: '每个库外视图依赖只能设置一个目标。' });
    if (input.parentMappings && (!creates ||
        new Set(input.parentMappings.map(item => mysqlDataTransferTableKey(item.source))).size !== input.parentMappings.length))
      context.addIssue({ code: 'custom', path: ['parentMappings'], message: '父表映射仅用于建表，每张源父表只能设置一次' });
    if (input.tableNames && (new Set(input.tableNames.map(item => item.source)).size !== input.tableNames.length ||
        input.tableNames.some(item => !objects.includes(item.source))))
      context.addIssue({ code: 'custom', path: ['tableNames'], message: '表名映射须对应已经选择的源表，且每张源表只能设置一次' });
    const names = mysqlDataTransferTargetNames(input);
    if (new Set([...names.values()].map(name => name.toLowerCase())).size !== objects.length)
      context.addIssue({ code: 'custom', path: ['tableNames'], message: '本批的目标表名不能重复' });
    if (input.source.connectionId === input.target.connectionId && input.source.database.toLowerCase() === input.target.database.toLowerCase() &&
        [...names].some(([source, target]) => source.toLowerCase() === target.toLowerCase()))
      context.addIssue({ code: 'custom', path: ['tableNames'], message: '同库传输时，每张源表都须指定不同名称的目标表' });
  });
export const mysqlDataTransferPreviewSchema = mysqlDataTransferConfigurationSchema.safeExtend({ taskId: id,
  viewTablePairs: z.array(schemaCompareTablePairSchema).min(1).max(mysqlDataTransferLimits.tables).optional(),
  viewDependencyPairs: z.array(schemaCompareTablePairSchema).min(1).max(mysqlDataTransferLimits.tables).optional(),
  parentTablePairs: z.array(schemaCompareTablePairSchema).min(1).max(mysqlDataTransferLimits.tables).optional(),
}).superRefine(({ views, tables, content, viewTablePairs, viewDependencyPairs, parentTablePairs }, context) => {
  const objects = new Set([...tables, ...views ?? []]);
  if (viewTablePairs && (!views?.length || viewTablePairs.some(item => objects.has(item.source)) ||
      new Set(viewTablePairs.map(item => item.source)).size !== viewTablePairs.length ||
      new Set(viewTablePairs.map(item => item.target)).size !== viewTablePairs.length))
    context.addIssue({ code: 'custom', path: ['viewTablePairs'], message: '视图底表配对只用于本批未选的已有表，两侧名称均不能重复。' });
  const viewBindings = [...viewTablePairs ?? [], ...viewDependencyPairs ?? []];
  if (viewDependencyPairs && (!views?.length || viewDependencyPairs.some(item => objects.has(item.source)) ||
      new Set(viewBindings.map(item => item.source)).size !== viewBindings.length ||
      new Set(viewBindings.map(item => item.target)).size !== viewBindings.length))
    context.addIssue({ code: 'custom', path: ['viewDependencyPairs'], message: '父视图配对只用于本批未选的已有视图，且不能与底表配对重复。' });
  if (parentTablePairs && (!tables.length || !createsMysqlDataTransferTable(content) ||
      parentTablePairs.some(item => objects.has(item.source)) ||
      new Set(parentTablePairs.map(item => item.source)).size !== parentTablePairs.length ||
      new Set(parentTablePairs.map(item => item.target)).size !== parentTablePairs.length))
    context.addIssue({ code: 'custom', path: ['parentTablePairs'], message: '补建父表配对只用于本批未选的已有表，两侧名称均不能重复。' });
});
export const mysqlDataTransferApplySchema = z.object({
  taskId: id, previewId: z.uuid(), source: mysqlDataTransferEndpointSchema, target: mysqlDataTransferEndpointSchema,
  confirmation: mysqlBackupDatabase, acknowledge: z.literal(true),
}).strict();
export const mysqlDataTransferReleaseSchema = z.object({ previewId: z.uuid() }).strict();
export type MysqlDataTransferEndpoint = z.infer<typeof mysqlDataTransferEndpointSchema>;
export type MysqlDataTransferConfiguration = z.infer<typeof mysqlDataTransferConfigurationSchema>;
export type MysqlDataTransferPreviewInput = z.infer<typeof mysqlDataTransferPreviewSchema>;
export type MysqlDataTransferStructureSelection = Pick<MysqlDataTransferPreviewInput, 'source' | 'target' | 'tables' | 'views' | 'tableNames' |
  'viewTablePairs' | 'viewDependencyPairs' | 'parentTablePairs' | 'includeTriggers' | 'triggerMappings'> & {
  synchronizeViews?: true;
  triggerReferences?: MysqlDataTransferTableReference[];
};
export type MysqlDataTransferApplyInput = z.infer<typeof mysqlDataTransferApplySchema>;
/** 未覆盖的表使用批次默认方式，按源表名关联以保留按外键重排后的设置。 */
export function mysqlDataTransferTableContents(input: { content: z.infer<typeof transferContent>; tables: readonly string[];
  tableContents?: readonly MysqlDataTransferTableContent[] }) {
  const overrides = new Map(input.tableContents?.map(({ table, content }) => [table, content]));
  return new Map(input.tables.map(table => [table, overrides.get(table) ?? input.content]));
}
/** 未配置别名的表沿用源名，预览与执行使用同一份完整配对。 */
export function mysqlDataTransferTargetNames(input: { tables: readonly string[]; views?: readonly string[]; tableNames?: readonly MysqlDataTransferTableName[] }): Map<string, string> {
  const configured = new Map(input.tableNames?.map(item => [item.source, item.target]));
  return new Map([...input.tables, ...input.views ?? []].map(name => [name, configured.get(name) ?? name]));
}
interface MysqlDataTransferTableLabel { name: string; sourceName?: string; kind?: 'view'; content?: MysqlDataTransferTableContent['content']; }
export interface MysqlDataTransferPreview {
  previewId: string; expiresAt: string; sourceVersion: string; targetVersion: string;
  reusedParents: string[];
  parentMappings?: MysqlDataTransferParentMapping[];
  collationMappings?: MysqlDataTransferCollationMapping[];
  collationChoices?: MysqlDataTransferCollationChoices[];
  collationSelectionRequired?: true;
  tables: (MysqlDataTransferTableLabel & { sql: string })[];
  foreignKeyStatements: { name: string; sql: string }[];
  triggerStatements?: { name: string; table: string; sql: string; mode: string; collation: string; databaseCollation?: string }[];
  triggerDependencies?: { source: MysqlDataTransferTableReference; target?: MysqlDataTransferTableReference }[];
  viewDependencies?: { source: MysqlDataTransferTableReference; target?: MysqlDataTransferTableReference }[];
  pairedViewTables?: SchemaCompareTablePair[];
  pairedViewDependencies?: SchemaCompareTablePair[];
  verifyForeignKeysBeforeCommit: boolean;
  comparedViews?: { name: string; sourceName?: string; currentSql: string; desiredSql: string; same: boolean; blocked?: string }[];
  mappings?: (MysqlDataTransferFieldMapping & { targetTable?: string; defaultFields: string[]; generatedFields?: string[] })[];
  sourceSelection?: (MysqlDataTransferTableLabel & { rows: number; filtered: boolean })[];
  merge?: (MysqlDataTransferTableLabel & { matchedRows: number; insertedRows: number; retainedRows: number; skippedSourceRows?: number;
    keys: string[]; matchKeyName?: string; updateSql?: string })[];
  replacement?: { tables: (MysqlDataTransferTableLabel & { sourceRows: number; targetRows: number })[]; deletes: { name: string; sql: string }[] };
}
export interface MysqlDataTransferResult {
  status: 'completed' | 'incomplete' | 'unknown';
  dataOutcome?: import('./dataTransferReceipt').MysqlTransferDataOutcome;
  tables: (MysqlDataTransferTableLabel & { structure: 'pending' | 'submitted' | 'created' | 'existing' | 'updated'; rows: number | null; replacedRows?: number;
    matchedRows?: number; insertedRows?: number; skippedSourceRows?: number;
    foreignKeys?: 'pending' | 'submitted' | 'verified' })[];
  triggers?: { name: string; table: string; status: 'pending' | 'submitted' | 'verified' }[];
  message?: string;
}
