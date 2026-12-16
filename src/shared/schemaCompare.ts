import { z } from 'zod';
import { batchPairLimit } from './dataCompareBatch';
import { mysqlBackupTableName } from './mysqlDatabaseBackup';
import type { TableEncodingPair } from './tableDefaultEncoding';
import type { ColumnDefaultPatch, ColumnTypePatch } from './tableColumnPatches';

export const schemaCompareDefaultEncoding = 'DEFAULT CHARACTER SET';
export const schemaCompareRowFormat = 'ROW_FORMAT';

/** 首阶段只接受两张明确配对的基本表，不由客户端传入凭据或 SQL。 */
const name = z.string().min(1).max(64).refine(value => !value.includes('\0'), '名称不能包含 NUL');
export const schemaCompareTargetSchema = z.object({ connectionId: z.string().min(1).max(200), database: name, table: name }).strict();
export const schemaCompareScopeSchema = schemaCompareTargetSchema.omit({ table: true });
export type SchemaCompareScope = z.infer<typeof schemaCompareScopeSchema>;
export const schemaCompareCatalogueSchema = schemaCompareScopeSchema.extend({ taskId: z.string().min(1).max(200).optional(),
  occupiedNames: z.array(mysqlBackupTableName).min(1).max(batchPairLimit).optional() });
export type SchemaCompareCatalogueInput = z.infer<typeof schemaCompareCatalogueSchema>;
export interface SchemaCompareCatalogueObject { name: string; innoDB: boolean; baseTable: boolean; view?: true; }
export const schemaCompareTablePairSchema = z.object({ source: name, target: name }).strict();
export type SchemaCompareTablePair = z.infer<typeof schemaCompareTablePairSchema>;
export const schemaCompareInputSchema = z.object({ taskId: z.string().min(1).max(200), source: schemaCompareTargetSchema, target: schemaCompareTargetSchema,
  parentPairs: z.array(schemaCompareTablePairSchema).min(1).max(batchPairLimit).optional(),
}).strict().refine(({ source, target, parentPairs }) => !parentPairs || (
  new Set(parentPairs.map(pair => pair.source)).size === parentPairs.length &&
  new Set(parentPairs.map(pair => pair.target)).size === parentPairs.length &&
  parentPairs.some(pair => pair.source === source.table && pair.target === target.table)), '父表配对重复或不包含正在比较的表对');
export type SchemaCompareTarget = z.infer<typeof schemaCompareTargetSchema>;
export type SchemaCompareInput = z.infer<typeof schemaCompareInputSchema>;
export const schemaCompareLimits = { active: 2, snapshots: 8, snapshotMs: 120_000, definitionBytes: 2 * 1024 * 1024, objects: 4608, reportBytes: 12 * 1024 * 1024, cacheBytes: 32 * 1024 * 1024, selections: 100 } as const;
export const schemaCompareSelectionSchema = z.object({ category: z.enum(['columns', 'indexes', 'foreignKeys', 'checks', 'unclassified', 'tableOptions', 'triggers']), name }).strict();
const schemaCompareColumnPairSchema = z.object({ source: name, target: name }).strict()
  .refine(pair => pair.source.toLowerCase() !== pair.target.toLowerCase());
export type SchemaCompareColumnPair = z.infer<typeof schemaCompareColumnPairSchema>;
export const schemaCompareColumnPairsSchema = z.array(schemaCompareColumnPairSchema).min(1).max(schemaCompareLimits.selections)
  .refine(pairs => new Set(pairs.map(pair => pair.source.toLowerCase())).size === pairs.length &&
    new Set(pairs.map(pair => pair.target.toLowerCase())).size === pairs.length, '异名字段配对不能重复');

/** 读取真实列名后同时检查准确拼写和不区分大小写的占名。 */
export function unavailableSchemaCompareColumnPair(pairs: readonly SchemaCompareColumnPair[], source: Iterable<string>, target: Iterable<string>) {
  const left = new Set(source), right = new Set(target);
  const leftNames = new Set([...left].map(name => name.toLowerCase())), rightNames = new Set([...right].map(name => name.toLowerCase()));
  return pairs.find(pair => !left.has(pair.source) || !right.has(pair.target) ||
    rightNames.has(pair.source.toLowerCase()) || leftNames.has(pair.target.toLowerCase()));
}
const collationName = z.string().regex(/^[A-Za-z0-9_]{1,255}$/);
export const schemaCompareRenameAttributeSchema = z.enum(['type', 'default', 'nullable', 'comment']);
const renameAttribute = schemaCompareRenameAttributeSchema;
const renameSelection = z.object({ name, attributes: z.array(renameAttribute).min(1).max(renameAttribute.options.length)
  .refine(attributes => new Set(attributes).size === attributes.length) }).strict();
export type SchemaCompareRenameSelection = z.infer<typeof renameSelection>;
export interface SchemaCompareRenameFacts {
  name: string; type: string; default: string; nullable: boolean; comment: string;
  typePatch?: ColumnTypePatch; encoding?: string;
}
export const schemaComparePreviewSchema = z.object({ snapshotId: z.string().min(1).max(200),
  selections: z.array(schemaCompareSelectionSchema).min(1).max(schemaCompareLimits.selections),
  columnPairs: schemaCompareColumnPairsSchema.optional(),
  renameAttributes: z.array(renameSelection).min(1).max(schemaCompareLimits.selections).optional(),
  targetDefaultCollation: collationName.optional(),
  targetColumnCollations: z.array(z.object({ name, collation: collationName }).strict()).min(1).max(schemaCompareLimits.selections).optional(),
}).strict().superRefine((value, context) => {
  if (new Set(value.selections.map(item => JSON.stringify([item.category, item.name]))).size !== value.selections.length) context.addIssue({ code: 'custom', message: '不能重复选择差异项' });
  if (value.targetDefaultCollation && !value.selections.some(item => item.category === 'tableOptions' && item.name === schemaCompareDefaultEncoding))
    context.addIssue({ code: 'custom', path: ['targetDefaultCollation'], message: '选择表默认编码差异后才能设置目标排序规则' });
  const columnNames = new Set(value.selections.filter(item => item.category === 'columns').map(item => item.name));
  const mappings = value.targetColumnCollations ?? [];
  if (new Set(mappings.map(item => item.name)).size !== mappings.length || mappings.some(item => !columnNames.has(item.name)))
    context.addIssue({ code: 'custom', path: ['targetColumnCollations'], message: '每个所选字段只能设置一个替代排序规则' });
  if (value.columnPairs && (value.targetDefaultCollation || value.targetColumnCollations ||
      value.columnPairs.length !== value.selections.length || value.columnPairs.some(pair => !columnNames.has(pair.source))))
    context.addIssue({ code: 'custom', path: ['columnPairs'], message: '字段改名需单独核对，同表其它差异请在改名后重新比较' });
  const names = value.renameAttributes?.map(item => item.name) ?? [];
  if (new Set(names).size !== names.length || names.some(name => !value.columnPairs?.some(pair => pair.source === name)))
    context.addIssue({ code: 'custom', path: ['renameAttributes'], message: '附带属性只能用于当前已配对的来源字段' });
});
export const schemaCompareReleaseSchema = z.object({ snapshotId: z.string().min(1).max(200) }).strict();
export const schemaCompareApplySchema = z.object({
  taskId: z.string().min(1).max(200), snapshotId: z.uuid(), previewId: z.uuid(),
  target: schemaCompareTargetSchema, confirmation: z.string().max(129), acknowledge: z.literal(true),
}).strict();
export type SchemaCompareApplyInput = z.infer<typeof schemaCompareApplySchema>;
export interface SchemaCompareApplyResult {
  status: 'verified' | 'unverified' | 'rejected'; target: SchemaCompareTarget; changed: number; warningCount: number | null;
  message?: string;
}
const batchPlanShape = {
  target: schemaCompareScopeSchema,
  plans: z.array(schemaCompareApplySchema.pick({ snapshotId: true, previewId: true })).min(2).max(schemaCompareLimits.snapshots),
};
const uniquePlans = ({ plans }: { plans: { snapshotId: string }[] }) => new Set(plans.map(plan => plan.snapshotId)).size === plans.length;
export const schemaCompareBatchPlanSchema = z.object(batchPlanShape).strict().refine(uniquePlans);
export type SchemaCompareBatchPlanInput = z.infer<typeof schemaCompareBatchPlanSchema>;
export const schemaCompareExportSqlSchema = z.union([
  schemaCompareApplySchema.pick({ snapshotId: true, previewId: true }),
  schemaCompareBatchPlanSchema,
]);
export type SchemaCompareExportSqlInput = z.infer<typeof schemaCompareExportSqlSchema>;
export interface SchemaCompareScript {
  sql: string; connectionIds: string[]; expires: number;
}
export interface SchemaCompareBatchPlan {
  plans: SchemaCompareBatchPlanInput['plans'];
  dependencies: { table: string; parentTable: string; foreignKey: string; parentColumnRename?: true; verifyAfterParent?: true }[];
}
export const schemaCompareBatchApplySchema = z.object({
  taskId: z.string().min(1).max(200), ...batchPlanShape,
  confirmation: name, acknowledge: z.literal(true),
}).strict().refine(input => input.confirmation === input.target.database && uniquePlans(input));
export type SchemaCompareBatchApplyInput = z.infer<typeof schemaCompareBatchApplySchema>;
export interface SchemaCompareBatchApplyResult {
  status: 'verified' | 'incomplete';
  tables: (Omit<SchemaCompareApplyResult, 'status'> & { status: SchemaCompareApplyResult['status'] | 'not-sent' })[];
  message?: string;
}
export type SchemaComparePreviewInput = z.infer<typeof schemaComparePreviewSchema>;
export interface SchemaCompareResult extends SchemaCompareReport {
  snapshotId: string; expiresAt: string;
  /** 供批量结果在释放快照后核对新读取，避免把旧选择套到变化后的定义。 */
  comparisonStamp: string;
  canRenameColumns?: true;
  renameFacts?: { source: SchemaCompareRenameFacts[]; target: SchemaCompareRenameFacts[] };
  defaultCollationChoices?: { source: TableEncodingPair; targets: string[] };
  columnCollationChoices?: { columns: { name: string; source: TableEncodingPair; current: TableEncodingPair }[];
    targetsByCharset: Record<string, string[]> };
}
export interface SchemaComparePreview {
  direction: 'source-to-target'; target: SchemaCompareTarget; expiresAt: string; sql: string;
  statements: { category: SchemaCompareCategory; name: string; sql: string; destructive: boolean;
    nullability?: 'nullable' | 'required'; increasesCapacity?: true; reducesCapacity?: true; numericConversion?: true; columnMembers?: true;
    movesColumn?: true; renameColumnFrom?: string; indexChange?: 'add' | 'replace' | 'drop';
    renameChanges?: { type?: ColumnTypePatch; default?: ColumnDefaultPatch; nullable?: boolean; comment?: string };
    generatedColumn?: 'add' | 'modify'; columnCollation?: true; columnCharset?: true; targetColumnCollation?: string;
    foreignKeyReplacement?: { temporaryName: string; finalClause: string };
    checkChange?: 'add' | 'replace' | 'drop' | 'enforcement'; triggerChange?: SchemaCompareTriggerChange }[];
  columnOrder?: string[];
  tableDefaultEncoding?: TableEncodingPair;
  blocked: { category: SchemaCompareCategory; name: string; reasons: string[] }[];
  warnings: string[]; executable: false;
  synchronization?: { previewId: string; sql: string; requiresLiveForeignKeyCheck?: true };
}

const integerWidths = ['TINYINT', 'SMALLINT', 'MEDIUMINT', 'INT', 'BIGINT'] as const;
export type ExactSchemaNumericType = Extract<ColumnTypePatch, { kind: 'integer' | 'decimal' }>;
export const isExactSchemaNumericType = (type: ColumnTypePatch | undefined): type is ExactSchemaNumericType =>
  type?.kind === 'integer' || type?.kind === 'decimal';

/** 类型差异使用两端共同的容量、精确数值或候选成员规则。 */
export function schemaColumnCapacityChange(before: ColumnTypePatch | undefined, after: ColumnTypePatch | undefined): 'increase' | 'reduce' | 'convert' | 'members' | undefined {
  if (before?.kind === 'string' && after?.kind === 'string' && before.type === after.type && ['VARCHAR', 'VARBINARY'].includes(before.type)) {
    if (after.length !== before.length) return after.length > before.length ? 'increase' : 'reduce';
  }
  if (isExactSchemaNumericType(before) && isExactSchemaNumericType(after) && (before.kind !== after.kind || before.unsigned !== after.unsigned)) return 'convert';
  if (before?.kind === 'integer' && after?.kind === 'integer' && before.type !== after.type)
    return integerWidths.indexOf(after.type) > integerWidths.indexOf(before.type) ? 'increase' : 'reduce';
  if (before?.kind === 'decimal' && after?.kind === 'decimal') {
    if (after.scale < before.scale || after.precision - after.scale < before.precision - before.scale) return 'reduce';
    if (after.precision > before.precision) return 'increase';
  }
  if (before?.kind === 'enumeration' && after?.kind === 'enumeration' && before.type === after.type) {
    const types = [before, after];
    if (types.some(({ values, type }) => new Set(values).size !== values.length ||
        type === 'SET' && (values.length > 64 || values.some(value => !value || value.includes(','))))) return;
    if (before.values.length !== after.values.length || before.values.some((value, index) => value !== after.values[index])) return 'members';
  }
}

/** 改类型使用已核验的容量变更规则。随改名同步异型列默认值时须一并选择类型。 */
export function schemaCompareRenameAttributeChoices(facts: SchemaCompareResult['renameFacts'], pair: SchemaCompareColumnPair, changeType = false) {
  const source = facts?.source.find(column => column.name === pair.source), target = facts?.target.find(column => column.name === pair.target);
  if (!source || !target) return [];
  const same = source.type === target.type;
  const capacity = source.encoding !== undefined && source.encoding === target.encoding && schemaColumnCapacityChange(target.typePatch, source.typePatch);
  const convertible = !!capacity && capacity !== 'members';
  if (!same && !convertible) return [];
  return renameAttribute.options.filter(attribute => attribute === 'type' ? convertible :
    (attribute !== 'default' || same || changeType) && source[attribute] !== target[attribute]);
}
export const isSchemaPrimaryKeyChange = (statement: SchemaComparePreview['statements'][number]): boolean =>
  statement.category === 'indexes' && statement.name === 'PRIMARY' && statement.indexChange !== undefined;
export const needsSchemaCapacityValueCheck = (statement: SchemaComparePreview['statements'][number]): boolean =>
  !!(statement.reducesCapacity || statement.numericConversion || statement.columnMembers);
export type SchemaCompareCategory = z.infer<typeof schemaCompareSelectionSchema>['category'];
export type SchemaCompareStatus = 'added' | 'removed' | 'changed' | 'same' | 'unknown';
export interface SchemaCompareTriggerContext {
  event: string; timing: string; order: number; definer: string; sqlMode: string; charset: string; collation: string; databaseCollation: string;
}
export interface SchemaCompareFragment { rawSql: string; ordinal?: number; triggerContext?: SchemaCompareTriggerContext; }
export interface SchemaCompareDifference {
  category: SchemaCompareCategory; name: string; status: SchemaCompareStatus;
  source?: SchemaCompareFragment; target?: SchemaCompareFragment;
  /** 逐项差异包含不可证明原因，避免未知内容被误报为相同。 */
  reasons: string[]; changedProperties: string[];
}
export type SchemaCompareTriggerChange = 'add' | 'replace' | 'drop';
export function schemaCompareTriggerChange(row: SchemaCompareDifference): SchemaCompareTriggerChange | undefined {
  if (row.category !== 'triggers') return;
  if (row.status === 'added') return 'add';
  if (row.status === 'removed') return 'drop';
  if (row.status === 'changed' && row.changedProperties.some(property => property !== 'trigger.definer')) return 'replace';
}
export interface SchemaCompareIgnoredFragment { side: 'source' | 'target'; category: 'tableOptions'; rawSql: string; }
export interface SchemaCompareReport {
  source: SchemaCompareTarget; target: SchemaCompareTarget;
  direction: 'source-to-target'; mode: 'read-only-definition';
  rows: SchemaCompareDifference[]; counts: Record<SchemaCompareStatus, number>;
  /** 仅表示本次已覆盖投影的判断，不代表数据库或表的全部结构相同。 */
  comparable: boolean; ignored: string[]; ignoredFragments: SchemaCompareIgnoredFragment[];
  sourceVersion: string; targetVersion: string;
}
