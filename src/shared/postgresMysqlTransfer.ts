import { z } from 'zod';
import { crossEngineStructureChangeLimit } from './crossEngineStructureCompare';
import { dataCompareKeySearchLimit } from './dataCompareValues';
import type { FileImportConflictCounts } from './fileImportConflict';
import { mysqlBackupTableName } from './mysqlDatabaseBackup';
import { mysqlDataTransferEndpointSchema, mysqlDataTransferLimits as limits } from './mysqlDataTransfer';
import { parsePostgresCatalogName } from './postgresSql';
import { isPostgresTableFiltered, postgresAdvancedTableFilterSchema, postgresTableTargetSchema, sqlitePostgresSourceSchema } from './postgresTable';
import { postgresTableReplacementSchema } from './postgresTableTransfer';

export const postgresMysqlTransferTitle = 'PostgreSQL → MySQL／MariaDB 数据传输';
export const mysqlPostgresTransferTitle = 'MySQL／MariaDB → PostgreSQL 数据传输';
export const postgresMysqlTransferMenu = 'PostgreSQL 与 MySQL／MariaDB 数据传输';
export const crossEngineStructureMenu = 'PostgreSQL 与 MySQL／MariaDB 结构比较';
export const crossEngineDataCompareMenu = 'PostgreSQL 与 MySQL／MariaDB 数据比较';
const postgresEndpoint = postgresTableTargetSchema.omit({ table: true, tabId: true });
const endpoints = z.object({ source: postgresEndpoint, target: mysqlDataTransferEndpointSchema }).strict();
const reverseEndpoints = z.object({ direction: z.literal('mysql-to-postgres'), source: mysqlDataTransferEndpointSchema,
  target: postgresEndpoint }).strict();
const column = z.string().min(1).max(128).refine(value => !value.includes('\0'));
const postgresTable = postgresTableTargetSchema.shape.table.refine(value => {
  const name = parsePostgresCatalogName(value);
  return !!name?.name && !!name.schema && name.schema !== 'information_schema' && !name.schema.startsWith('pg_');
}, '请选择 PostgreSQL 普通表或分区表');
const fields = z.array(z.object({ source: column, target: column }).strict()).min(1).max(limits.columns);
const filter = postgresAdvancedTableFilterSchema.refine(isPostgresTableFiltered, '至少启用一条筛选条件');
const modes = ['append', 'create', 'create-structure', 'reference'] as const;
const keyedModes = ['merge', 'update-existing', 'skip-existing'] as const;
export type MysqlPostgresKeyMode = typeof keyedModes[number];
export type MysqlPostgresTransferMode = typeof modes[number] | MysqlPostgresKeyMode | 'replace';
const mode = z.enum([...modes, ...keyedModes, 'replace']).optional();
const matchKey = z.object({ name: column, columns: z.array(column).min(1).max(limits.columns) }).strict().optional();
const compareKey = z.array(column).min(1).max(limits.columns).optional();
type CrossFields = z.infer<typeof fields>;
function mappedMatchKey({ mode, key, fields }: { mode?: MysqlPostgresTransferMode; key?: z.infer<typeof matchKey>; fields: CrossFields }) {
  return !key || crossTransferUsesKey(mode) && new Set(key.columns).size === key.columns.length &&
    key.columns.every(name => fields.some(field => field.target === name));
}
const keyError = '仅按键传输可选择匹配键，且键的全部字段须参与映射';
const mappedCompareKey = (pair: { compareKey?: string[]; fields: CrossFields }) => !pair.compareKey ||
  new Set(pair.compareKey).size === pair.compareKey.length && pair.compareKey.every(name => pair.fields.some(field => field.target === name));
const compareKeyError = '核对键须由不同的已映射字段组成';
const hasReplacementScope = (value: { mode?: MysqlPostgresTransferMode; replacement?: unknown }) =>
  (value.mode === 'replace') === !!value.replacement;
const replacementError = '替换须明确选择整表或目标筛选范围';
const referenceWhenUsed = z.literal(true).optional();
const validReferencePurpose = (value: { mode?: MysqlPostgresTransferMode; referenceWhenUsed?: true }) =>
  !value.referenceWhenUsed || value.mode === 'reference';
const referencePurposeError = '只有引用配对才可以按需参与建表';
const forwardReadTable = z.object({
  source: postgresTable,
  target: mysqlBackupTableName,
  fields: fields.refine(fields =>
    new Set(fields.map(field => field.source)).size === fields.length &&
    new Set(fields.map(field => field.target.toLowerCase())).size === fields.length, '源字段和目标字段均不能重复映射'),
  filter: filter.optional(),
}).strict();
const table = forwardReadTable.extend({ mode, replacement: postgresTableReplacementSchema.optional(), key: matchKey, referenceWhenUsed })
  .refine(validReferencePurpose, referencePurposeError)
  .refine(value => crossTransferReadsRows(value.mode) || !value.filter, '仅建结构或引用父表时无需设置记录筛选')
  .refine(hasReplacementScope, replacementError).refine(mappedMatchKey, keyError);
const reverseReadTable = z.object({ source: mysqlBackupTableName, target: postgresTable,
  fields: fields.refine(fields => new Set(fields.map(field => field.source.toLowerCase())).size === fields.length &&
    new Set(fields.map(field => field.target)).size === fields.length, '源字段和目标字段均不能重复映射'),
  filter: filter.optional(),
}).strict();
const reverseTable = reverseReadTable.extend({ mode, replacement: postgresTableReplacementSchema.optional(), key: matchKey, referenceWhenUsed })
  .refine(validReferencePurpose, referencePurposeError)
  .refine(value => crossTransferReadsRows(value.mode) || !value.filter, '仅建结构或引用父表时无需设置记录筛选')
  .refine(hasReplacementScope, replacementError)
  .refine(mappedMatchKey, keyError);
export function crossTransferCreatesTable(value: MysqlPostgresTransferMode | undefined) {
  return value === 'create' || value === 'create-structure';
}
export function crossTransferReadsRows(value: MysqlPostgresTransferMode | undefined) {
  return value !== 'create-structure' && value !== 'reference';
}
export function crossTransferCanCompare(mode: MysqlPostgresTransferMode | undefined, referenceWhenUsed?: true) {
  return !crossTransferCreatesTable(mode) && (mode !== 'reference' || !!referenceWhenUsed);
}
export function crossTransferUsesKey(value: MysqlPostgresTransferMode | undefined): value is MysqlPostgresKeyMode {
  return value === 'merge' || value === 'update-existing' || value === 'skip-existing';
}
const filtersInBudget = (input: { tables: readonly { filter?: z.infer<typeof filter>; targetFilter?: z.infer<typeof filter>; compareTargetFilter?: z.infer<typeof filter>;
  compareSourceFilter?: z.infer<typeof filter>;
  replacement?: z.infer<typeof postgresTableReplacementSchema> }[] }) =>
  new TextEncoder().encode(JSON.stringify([...input.tables.map(table => table.filter), ...input.tables.flatMap(table =>
    [table.replacement?.scope === 'filtered' ? table.replacement.filter : undefined, table.targetFilter, table.compareTargetFilter, table.compareSourceFilter]
      .filter(value => value !== undefined))])).length <= limits.filterBytes;
const transferTables = <Row extends z.ZodType<{ target: string }>>(row: Row, caseInsensitive = false) =>
  z.array(row).min(1).max(limits.tables).refine(tables =>
    new Set(tables.map(item => caseInsensitive ? item.target.toLowerCase() : item.target)).size === tables.length, '本批目标表不能重复');
// 历史回执只带已提交的表对，字段及匹配键须从当前目录重新设置。
export const crossEngineTransferReviewSchema = z.union([
  endpoints.extend({ tables: transferTables(forwardReadTable.pick({ source: true, target: true }), true) }),
  reverseEndpoints.extend({ tables: transferTables(reverseReadTable.pick({ source: true, target: true })) }),
]);
export type CrossEngineTransferReview = z.infer<typeof crossEngineTransferReviewSchema>;
const referencesHaveCreations = ({ tables }: { tables: readonly { mode?: MysqlPostgresTransferMode }[] }) =>
  !tables.some(table => table.mode === 'reference') || tables.some(table => crossTransferCreatesTable(table.mode));
const referenceError = '引用已有父表须与本批新建的子表一起预览';
const filterBudgetError = '来源与目标筛选超过字节上限';
const postgresMysqlTransferConfigurationSchema = endpoints.extend({ tables: transferTables(table, true) })
  .refine(referencesHaveCreations, referenceError).refine(filtersInBudget, filterBudgetError);
const mysqlPostgresTransferConfigurationSchema = reverseEndpoints.extend({ tables: transferTables(reverseTable) })
  .refine(referencesHaveCreations, referenceError).refine(filtersInBudget, filterBudgetError);
export const crossEngineTransferConfigurationSchema = z.union([postgresMysqlTransferConfigurationSchema, mysqlPostgresTransferConfigurationSchema]);

// 核对设置和当前未参与建表的父表配对可以随方案保留，传输预览继续使用严格的写入配置。
const existingComparison = (pair: { mode?: MysqlPostgresTransferMode; referenceWhenUsed?: true; compareKey?: string[]; compareTargetFilter?: unknown }) =>
  crossTransferCanCompare(pair.mode, pair.referenceWhenUsed) || !pair.compareKey && !pair.compareTargetFilter;
const compareSourceScope = (pair: { referenceWhenUsed?: true; compareSourceFilter?: unknown }) => !pair.compareSourceFilter || !!pair.referenceWhenUsed;
const compareTargetScope = (pair: { mode?: MysqlPostgresTransferMode; compareTargetFilter?: unknown }) =>
  pair.mode !== 'replace' || !pair.compareTargetFilter;
const comparisonTableError = '仅已有目标表可保存核对设置';
const compareTargetScopeError = '替换模式的核对沿用替换目标筛选';
const compareSourceScopeError = '单独保存的来源核对筛选仅用于按需引用的表';
const forwardProfileTable = table.safeExtend({ compareKey, compareTargetFilter: filter.optional(), compareSourceFilter: filter.optional() })
  .refine(compareSourceScope, compareSourceScopeError)
  .refine(mappedCompareKey, compareKeyError).refine(existingComparison, comparisonTableError).refine(compareTargetScope, compareTargetScopeError);
const reverseProfileTable = reverseTable.safeExtend({ compareKey, compareTargetFilter: filter.optional(), compareSourceFilter: filter.optional() })
  .refine(compareSourceScope, compareSourceScopeError)
  .refine(mappedCompareKey, compareKeyError).refine(existingComparison, comparisonTableError).refine(compareTargetScope, compareTargetScopeError);
export const crossEngineTransferSavedConfigurationSchema = z.union([
  endpoints.extend({ tables: transferTables(forwardProfileTable, true) }).refine(filtersInBudget, filterBudgetError),
  reverseEndpoints.extend({ tables: transferTables(reverseProfileTable) }).refine(filtersInBudget, filterBudgetError),
]);
const task = { taskId: z.uuid() };
export const postgresMysqlTransferPreviewSchema = postgresMysqlTransferConfigurationSchema.safeExtend(task);
export const mysqlPostgresTransferPreviewSchema = mysqlPostgresTransferConfigurationSchema.safeExtend(task);
export const postgresMysqlTransferApplySchema = endpoints.extend({ ...task, previewId: z.uuid(), confirmed: z.literal(true),
  confirmation: mysqlDataTransferEndpointSchema.shape.database.optional() });
export const mysqlPostgresTransferApplySchema = reverseEndpoints.extend({ ...task, previewId: z.uuid(), confirmed: z.literal(true),
  confirmation: postgresEndpoint.shape.database.optional() });
export const crossEngineTransferApplySchema = z.union([postgresMysqlTransferApplySchema, mysqlPostgresTransferApplySchema]);
export const postgresMysqlTransferReleaseSchema = z.object({ previewId: z.uuid() }).strict();

const forwardCompareTable = forwardReadTable.extend({ targetFilter: filter.optional(), compareKey }).refine(mappedCompareKey, compareKeyError);
const reverseCompareTable = reverseReadTable.extend({ targetFilter: filter.optional(), compareKey }).refine(mappedCompareKey, compareKeyError);

// 核对请求由读取范围、字段映射和可选的核对键组成。
const crossEngineForwardCompare = endpoints.extend({ ...task, tables: transferTables(forwardCompareTable, true) }).refine(filtersInBudget, filterBudgetError);
const crossEngineReverseCompare = reverseEndpoints.extend({ ...task, tables: transferTables(reverseCompareTable) }).refine(filtersInBudget, filterBudgetError);
export const crossEngineTransferCompareSchema = z.union([crossEngineForwardCompare, crossEngineReverseCompare]);
export type CrossEngineTransferCompareInput = z.infer<typeof crossEngineTransferCompareSchema>;

const dataCompareArea = { family: z.literal('cross-engine'), area: z.literal('data') };
/** 方案只保存可由核对表单重建的表配对和筛选，不携带任务编号、差异快照或写入方式。 */
export const crossEngineDataCompareProfileConfigurationSchema = z.union([
  endpoints.extend({ ...dataCompareArea, tables: transferTables(forwardCompareTable, true) }),
  reverseEndpoints.extend({ ...dataCompareArea, tables: transferTables(reverseCompareTable) }),
]).refine(filtersInBudget, filterBudgetError);
export type CrossEngineDataCompareProfileConfiguration = z.infer<typeof crossEngineDataCompareProfileConfigurationSchema>;

const forwardStructurePair = forwardReadTable.omit({ filter: true }).partial({ fields: true }).extend({ create: z.literal(true).optional() })
  .refine(pair => !pair.create || !!pair.fields?.length, '补建目标表需要选择字段映射');
const reverseStructurePair = reverseReadTable.omit({ filter: true }).partial({ fields: true }).extend({ create: z.literal(true).optional() })
  .refine(pair => !pair.create || !!pair.fields?.length, '补建目标表需要选择字段映射');
const forwardStructure = endpoints.extend({ ...task, tables: transferTables(forwardStructurePair, true) });
const reverseStructure = reverseEndpoints.extend({ ...task, tables: transferTables(reverseStructurePair) });
export const crossEngineStructureCompareSchema = z.union([forwardStructure, reverseStructure]);
export type CrossEngineStructureCompareInput = z.infer<typeof crossEngineStructureCompareSchema>;

/** 结构比较沿用本次核对的实际方向和配对，只读取目录，不携带记录筛选或核对键。 */
export function crossEngineStructureRequestFromDataComparison(input: CrossEngineTransferCompareInput, taskId: string, tableIndex?: number) {
  const tables = tableIndex === undefined ? input.tables : input.tables.filter((_, index) => index === tableIndex);
  return crossEngineStructureCompareSchema.safeParse({
    source: input.source, target: input.target, taskId,
    ...('direction' in input ? { direction: input.direction } : {}),
    tables: tables.map(({ source, target, fields }) => ({ source, target, fields })),
  });
}

const structureProfilePair = <T extends typeof forwardStructurePair | typeof reverseStructurePair>(pair: T) =>
  pair.safeExtend({ referenceOnly: z.literal(true).optional() })
    .refine(value => !value.referenceOnly || !value.create && !!value.fields?.length, '已有父表引用需要字段配对');
const structureProfileScope = { family: z.literal('cross-engine'), area: z.literal('structure') };
/** 结构比较只恢复目录配对。待补建意图和仅引用的父表须随原方向保留。 */
export const crossEngineStructureProfileConfigurationSchema = z.union([
  endpoints.extend({ ...structureProfileScope, tables: transferTables(structureProfilePair(forwardStructurePair), true) }),
  reverseEndpoints.extend({ ...structureProfileScope, tables: transferTables(structureProfilePair(reverseStructurePair)) }),
]);
export type CrossEngineStructureProfileConfiguration = z.infer<typeof crossEngineStructureProfileConfigurationSchema>;

/** 待补建目标还没有来源目录。按换向后的目标标识符判重，避免同一张表被批量同步两次。 */
export function crossEngineStructureReverseScope(input: CrossEngineStructureCompareInput) {
  const indexes = input.tables.flatMap((pair, index) => pair.create ? [] : [index]);
  const targets = indexes.map(index => {
    const name = input.tables[index].source;
    return 'direction' in input ? name.toLowerCase() : name;
  });
  return { indexes, together: indexes.length > 0 && new Set(targets).size === indexes.length };
}

/** 只转换新请求中的配对和字段映射。操作签名由目标目录重新生成。 */
export function reverseCrossEngineStructureRequest(input: CrossEngineStructureCompareInput, taskId: string, tableIndex?: number) {
  const scope = crossEngineStructureReverseScope(input);
  if (tableIndex === undefined && !scope.together) throw Error('请选择一对已有表反向比较');
  if (tableIndex !== undefined && !scope.indexes.includes(tableIndex)) throw Error('待补建表须完成建表后再反向比较');
  const indexes = tableIndex === undefined ? scope.indexes : [tableIndex];
  return crossEngineStructureCompareSchema.safeParse({
    source: input.target, target: input.source, taskId,
    ...('direction' in input ? {} : { direction: 'mysql-to-postgres' }),
    tables: indexes.map(index => {
      const pair = input.tables[index];
      return { source: pair.target, target: pair.source,
        ...(pair.fields ? { fields: pair.fields.map(field => ({ source: field.target, target: field.source })) } : {}) };
    }),
  });
}

const structureSelection = { stamp: z.string().regex(/^[a-f0-9]{64}$/),
  selected: z.array(z.string().regex(/^(?:(?:add|append-enum|enum-members|generation|rename-column|drop-(?:column|index|foreign|check)|default|nullability|widen|narrow|convert|column-comment|key|(?:replace-|rewire-)?foreign|check):[1-9]\d{0,4}|(?:table-comment|create|reorder-columns):0)$/)).min(1).max(crossEngineStructureChangeLimit)
    .refine(ids => new Set(ids).size === ids.length, '所选字段变更不能重复') };
const structureConfirmation = z.object({ confirmation: z.string().min(1).max(2048), dropColumnsConfirmed: z.literal(true).optional(),
  dropIndexesConfirmed: z.literal(true).optional(), dropConstraintsConfirmed: z.literal(true).optional() });
export type CrossEngineStructureConfirmation = z.infer<typeof structureConfirmation>;
const structureApply = { ...task, ...structureSelection, ...structureConfirmation.shape };
export const crossEngineStructureApplySchema = z.union([
  endpoints.extend({ ...structureApply, tables: z.tuple([forwardStructurePair]), references: transferTables(forwardStructurePair, true).optional() }),
  reverseEndpoints.extend({ ...structureApply, tables: z.tuple([reverseStructurePair]), references: transferTables(reverseStructurePair).optional() }),
]);
export type CrossEngineStructureApplyInput = z.infer<typeof crossEngineStructureApplySchema>;
const structureTableIndex = z.number().int().min(0).max(limits.tables - 1);
const structureTableSelection = z.object({ tableIndex: structureTableIndex, ...structureSelection }).strict();
export type CrossEngineStructureTableSelection = z.infer<typeof structureTableSelection>;

// 文件路径由主进程选择，SQL 只从复核后的目录生成。渲染端仅提交表位置、预览签名及已选操作。
export const crossEngineStructureExportSchema = z.object({ compare: crossEngineStructureCompareSchema,
  selections: z.array(structureTableSelection).min(1).max(limits.tables),
}).strict().refine(({ compare, selections }) => selections.every(item => item.tableIndex < compare.tables.length) &&
  new Set(selections.map(item => item.tableIndex)).size === selections.length, '请选择比较结果中不重复的目标表');
export type CrossEngineStructureExportInput = z.infer<typeof crossEngineStructureExportSchema>;

const structureBatchSelection = structureTableSelection.extend({
  references: z.array(structureTableIndex).max(limits.tables - 1),
}).refine(({ tableIndex, references }) => !references.includes(tableIndex) && new Set(references).size === references.length,
  '外键父表配对不能重复或引用本表位置');

const structureBatch = { selections: z.array(structureBatchSelection).min(2).max(limits.tables), ...structureConfirmation.shape };
export const crossEngineStructureBatchApplySchema = z.union([forwardStructure.extend(structureBatch), reverseStructure.extend(structureBatch)])
  .refine(({ target, tables, selections, confirmation }) => confirmation === target.database &&
  selections.every(item => item.tableIndex < tables.length && item.references.every(index => index < tables.length)) &&
  new Set(selections.map(item => item.tableIndex)).size === selections.length, '请核对目标库名称及批量表配对');
export type CrossEngineStructureBatchApplyInput = z.infer<typeof crossEngineStructureBatchApplySchema>;

/** 按原来源的标识符规则核对新目标，允许同一来源参与原批次的多个表配对。 */
export function canReverseCrossEngineCompareBatch(input: CrossEngineTransferCompareInput) {
  const mysqlSource = 'direction' in input;
  const targets = input.tables.map(({ source }) => mysqlSource ? source.toLowerCase() : source);
  return new Set(targets).size === targets.length;
}

/** 复用实际核对请求。筛选跟随原表，复合匹配键依次映射到另一端的字段名。 */
export function reverseCrossEngineCompareRequest(input: CrossEngineTransferCompareInput, taskId: string, tableIndex?: number) {
  if (tableIndex === undefined && !canReverseCrossEngineCompareBatch(input)) throw Error('同一来源表有多个配对，请逐表反向核对');
  const tables = tableIndex === undefined ? input.tables : input.tables.filter((_, index) => index === tableIndex);
  return crossEngineTransferCompareSchema.safeParse({
    source: input.target, target: input.source, taskId,
    ...('direction' in input ? {} : { direction: 'mysql-to-postgres' }),
    tables: tables.map(pair => ({
      source: pair.target, target: pair.source,
      fields: pair.fields.map(({ source, target }) => ({ source: target, target: source })),
      ...(pair.compareKey ? { compareKey: pair.compareKey.map(key => pair.fields.find(field => field.target === key)!.source) } : {}),
      ...(pair.targetFilter ? { filter: pair.targetFilter } : {}),
      ...(pair.filter ? { targetFilter: pair.filter } : {}),
    })),
  });
}

export interface CrossEngineTransferCompareTable {
  source: string;
  target: string;
  fields: { source: string; target: string }[];
  equal: number;
  sourceOnly: number;
  targetOnly: number;
  compareKey?: string[];
  changed?: number;
  readOnlyFields?: number[];
  syncableChanged?: number;
  canSync?: boolean;
  syncUnavailable?: 'target-key' | 'target-fields' | 'target-identity';
}

/** 核对结果保留生成值，用于写入选择时才排除目标只读字段。 */
export function crossEngineCanSyncChangedFields(indexes: readonly number[] | Uint8Array, readOnlyFields?: readonly number[]) {
  return !readOnlyFields?.length || indexes.some(index => !readOnlyFields.includes(index));
}
export interface CrossEngineTransferCompareResult {
  snapshotId?: string;
  tables: CrossEngineTransferCompareTable[];
  restoredSelection?: CrossEngineSyncRow[];
}
export const crossEngineCompareReleaseSchema = z.object({ snapshotId: z.uuid() }).strict();
const crossEngineCompareDetailSchema = crossEngineCompareReleaseSchema.extend({
  tableIndex: z.number().int().min(0).max(limits.tables - 1), side: z.enum(['source', 'target', 'changed']),
});
export const crossEngineComparePageSize = 20;
const keySearch = z.string().max(dataCompareKeySearchLimit).optional();
const differenceValueSearch = z.object({
  query: z.string().max(dataCompareKeySearchLimit).trim().min(1),
  fieldIndex: z.number().int().min(0).max(limits.columns - 1).optional(),
  endpoint: z.enum(['source', 'target']).optional(),
}).strict();
const valueSearch = differenceValueSearch.optional();
const changedFieldIndex = differenceValueSearch.shape.fieldIndex;
export const crossEngineComparePageSchema = crossEngineCompareDetailSchema.extend({
  page: z.number().int().min(0).max(Math.ceil(limits.rows / crossEngineComparePageSize) - 1),
  keySearch, valueSearch, changedFieldIndex,
});
export const crossEngineCompareRecordSchema = crossEngineCompareDetailSchema.extend({
  rowIndex: z.number().int().min(0).max(limits.rows - 1),
});
export const crossEngineSyncLimit = 100;
export const crossEngineSyncByteLimit = 1024 * 1024;
const crossEngineSyncRow = crossEngineCompareRecordSchema.omit({ snapshotId: true }).extend({
  updateFields: z.array(z.number().int().min(0).max(limits.columns - 1)).min(1).max(limits.columns)
    .refine(indexes => new Set(indexes).size === indexes.length, '更新字段不能重复').optional(),
}).refine(row => row.updateFields === undefined || row.side === 'changed', '仅更新已有记录时可选择写入字段');
const crossEngineSyncRows = z.array(crossEngineSyncRow).max(crossEngineSyncLimit).refine(rows =>
  new Set(rows.map(row => `${row.tableIndex}/${row.side}/${row.rowIndex}`)).size === rows.length, '不能重复选择同一差异记录');
const crossEngineSyncSelection = crossEngineCompareReleaseSchema.extend({
  rows: crossEngineSyncRows.min(1),
});
const compareCommandOptions = { previousSelection: crossEngineSyncSelection.optional(), readOnly: z.literal(true).optional() };
export const crossEngineTransferCompareCommandSchema = z.union([
  crossEngineForwardCompare.safeExtend(compareCommandOptions), crossEngineReverseCompare.safeExtend(compareCommandOptions),
]).refine(input => !input.readOnly || !input.previousSelection, '只读核对不能恢复同步选择');
export type CrossEngineTransferCompareCommand = z.infer<typeof crossEngineTransferCompareCommandSchema>;
export type CrossEngineComparePreviousSelection = z.infer<typeof crossEngineSyncSelection>;
export const crossEngineCompareFillSchema = crossEngineCompareDetailSchema.extend({
  selected: crossEngineSyncRows, keySearch, valueSearch, changedFieldIndex, onlyChangedField: z.literal(true).optional(),
}).refine(input => !input.onlyChangedField || input.side === 'changed' && input.changedFieldIndex !== undefined,
  '仅更新筛选字段时须指定发生变化的字段');
const crossEngineBatchCategories = ['writes', 'source', 'changed', 'target'] as const;
export type CrossEngineBatchCategory = typeof crossEngineBatchCategories[number];
export function crossEngineBatchSides(category: CrossEngineBatchCategory): readonly CrossEngineSyncRow['side'][] {
  return category === 'writes' ? ['source', 'changed'] : [category];
}
export const crossEngineCompareBatchSelectionSchema = crossEngineCompareReleaseSchema.extend({
  tableIndexes: z.array(crossEngineCompareDetailSchema.shape.tableIndex).min(1).max(limits.tables)
    .refine(indexes => new Set(indexes).size === indexes.length, '表配对不能重复'),
  category: z.enum(crossEngineBatchCategories), mode: z.enum(['add', 'remove']), selected: crossEngineSyncRows, keySearch,
  valueSearch: differenceValueSearch.omit({ fieldIndex: true }).optional(),
  changedFieldSearch: z.string().max(128).trim().min(1).optional(),
  updateFieldNames: z.array(column).min(1).max(limits.tables * limits.columns)
    .refine(names => new Set(names).size === names.length, '更新字段名称不能重复').optional(),
}).refine(input => !input.changedFieldSearch || input.category === 'changed', '按变化字段批选须选择同键值不同')
  .refine(input => !input.updateFieldNames || input.category === 'changed' && input.mode === 'add' && !input.changedFieldSearch,
    '跨表指定更新字段须选择同键值不同，并按所选字段补选');
export const crossEngineCompareSelectionPageSchema = crossEngineSyncSelection.extend({
  page: z.number().int().nonnegative().max(Math.ceil(crossEngineSyncLimit / crossEngineComparePageSize) - 1),
});
const crossEngineSyncPreviewFields = { ...task, selection: crossEngineSyncSelection };
export const crossEngineSyncPreviewSchema = z.union([
  reverseEndpoints.extend(crossEngineSyncPreviewFields), endpoints.extend(crossEngineSyncPreviewFields),
]);
export const crossEngineTransferPreviewSchema = z.union([postgresMysqlTransferPreviewSchema, mysqlPostgresTransferPreviewSchema, crossEngineSyncPreviewSchema]);
export type CrossEngineSyncPreviewInput = z.infer<typeof crossEngineSyncPreviewSchema>;
export type CrossEngineSyncRow = z.infer<typeof crossEngineSyncRow>;
export const crossEngineSyncRowId = (row: CrossEngineSyncRow) => `${row.tableIndex}/${row.side}/${row.rowIndex}`;
export type CrossEngineCompareFillInput = z.infer<typeof crossEngineCompareFillSchema>;
export type CrossEngineCompareSelectionPageInput = z.infer<typeof crossEngineCompareSelectionPageSchema>;
export interface CrossEngineCompareFillResult {
  added: CrossEngineSyncRow[];
  remaining: number;
  updated?: CrossEngineSyncRow[];
}
export type CrossEngineCompareBatchSelectionInput = z.infer<typeof crossEngineCompareBatchSelectionSchema>;
export interface CrossEngineCompareBatchSelectionResult extends CrossEngineCompareFillResult {
  removed: CrossEngineSyncRow[];
  matched: number;
}

/** 跨表按实际目标名称配对。同键核对的键与目标生成列不作为更新选项。 */
export function crossEngineBatchWritableFields(table: CrossEngineTransferCompareTable) {
  return table.fields.flatMap(({ target }, index) => !table.readOnlyFields?.includes(index) && !table.compareKey?.includes(target)
    ? [{ target, index }] : []);
}
export type CrossEngineComparePageInput = z.infer<typeof crossEngineComparePageSchema>;
export type CrossEngineCompareSearch = Pick<CrossEngineComparePageInput, 'keySearch' | 'valueSearch' | 'changedFieldIndex'>;
export type CrossEngineCompareValueSearch = z.infer<typeof differenceValueSearch>;
export type CrossEngineCompareRecordInput = z.infer<typeof crossEngineCompareRecordSchema>;
interface CrossEngineCompareRow {
  rowIndex: number;
  copies: number;
  values: (string | null)[];
}
export interface CrossEngineCompareRecord extends CrossEngineCompareRow {
  change?: { targetValues: (string | null)[]; fieldIndexes: number[] };
}
export interface CrossEngineComparePage {
  groups: number;
  records: (CrossEngineCompareRow & { shortened: number[]; fieldIndexes?: number[] })[];
}
export type CrossEngineCompareSelectedRow = CrossEngineComparePage['records'][number] & Pick<CrossEngineSyncRow, 'tableIndex' | 'side'>;

const sqliteEndpoint = sqlitePostgresSourceSchema.pick({ connectionId: true }).extend({ database: z.literal('main') });
export const sqliteMysqlTransferPreviewSchema = z.object({
  ...task, source: sqlitePostgresSourceSchema.extend(sqliteEndpoint.shape), target: mysqlDataTransferEndpointSchema,
  table: mysqlBackupTableName, mode: z.enum(['append', ...keyedModes]), key: matchKey,
  fields: fields.refine(mapping => new Set(mapping.map(field => field.source)).size === mapping.length &&
    new Set(mapping.map(field => field.target.toLowerCase())).size === mapping.length, '源字段和目标字段均不能重复映射'),
}).strict().refine(mappedMatchKey, keyError).refine(input =>
  new TextEncoder().encode(JSON.stringify(input.source.filters)).length <= limits.filterBytes, 'SQLite 来源筛选超过字节上限');
export const sqliteMysqlTransferApplySchema = z.object({
  ...task, source: sqliteEndpoint, target: mysqlDataTransferEndpointSchema, previewId: z.uuid(), confirmed: z.literal(true),
}).strict();
export type SqliteMysqlTransferPreviewInput = z.infer<typeof sqliteMysqlTransferPreviewSchema>;

export type PostgresMysqlTransferPreviewInput = z.infer<typeof postgresMysqlTransferPreviewSchema>;
export type PostgresMysqlTransferApplyInput = z.infer<typeof postgresMysqlTransferApplySchema>;
export type PostgresMysqlTransferTable = z.infer<typeof table>;
export type MysqlPostgresTransferPreviewInput = z.infer<typeof mysqlPostgresTransferPreviewSchema>;
export type CrossEngineTransferPreviewInput = z.infer<typeof crossEngineTransferPreviewSchema>;
export type CrossEngineTransferConfiguration = z.infer<typeof crossEngineTransferConfigurationSchema>;
export type CrossEngineTransferApplyInput = z.infer<typeof crossEngineTransferApplySchema>;
export interface PostgresMysqlTransferPreview {
  previewId: string;
  expiresAt: string;
  tables: { source: string; target: string; records: number; defaultFields: string[];
    referenceOnly?: true;
    matching?: { key: string; counts: FileImportConflictCounts; updateFields?: string[] };
    replacement?: { deleted: number }; deleted?: number;
    creation?: { statements: string[]; notes: string[]; structureOnly: boolean } }[];
  records: number;
  confirmation?: string;
}
export type PostgresMysqlTransferResult = { status: 'committed'; tables: { source?: string; target: string; records: number; created?: true;
  dataIncluded?: boolean;
  counts?: FileImportConflictCounts; deleted?: number }[]; message?: string } |
  { status: 'incomplete'; created: string[]; dataOutcome: 'not-sent' | 'rolled-back' | 'unknown'; message: string } |
  { status: 'rolledBack' | 'notSent' | 'notPublished' | 'publishedUnverified' | 'unknown'; message: string };
