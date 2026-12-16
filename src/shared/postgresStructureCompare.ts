import { z } from 'zod';
import { structureScriptExportZh } from './structureScriptExport';
import { postgresAdvancedTableFilterSchema, postgresTableTargetSchema } from './postgresTable';
import { batchPairLimit } from './dataCompareBatch';
import { postgresNewIdentifier } from './postgresCreateTable';
import { parsePostgresCatalogName } from './postgresSql';
import { postgresViewBatchLimits, postgresViewStagedSchema } from './postgresViewCompare';

const endpoint = postgresTableTargetSchema.omit({ tabId: true });
export const postgresStructureTablePairSchema = z.object({ source: endpoint.shape.table, target: endpoint.shape.table }).strict();
const tablePair = postgresStructureTablePairSchema;
const distinctTables = (tables: readonly z.infer<typeof tablePair>[]) =>
  new Set(tables.map(table => table.source)).size === tables.length && new Set(tables.map(table => table.target)).size === tables.length;
export const postgresStructureTablePairsSchema = z.array(tablePair).min(1).max(batchPairLimit).refine(distinctTables, '结构同步含重复表配对');
export const postgresStructureBatchCreateLimit = 16;
const validCreationPair = ({ source, target }: z.infer<typeof tablePair>) => {
  const name = parsePostgresCatalogName(target);
  return !!parsePostgresCatalogName(source) && !!name && postgresNewIdentifier.safeParse(name.schema).success &&
    postgresNewIdentifier.safeParse(name.name).success && !name.schema.startsWith('pg_') && name.schema !== 'information_schema';
};
const pair = z.object({ source: endpoint, target: endpoint, taskId: z.uuid(), tablePairs: postgresStructureTablePairsSchema.optional() });
const distinct = ({ source, target }: z.infer<typeof pair>) => source.connectionId !== target.connectionId ||
  source.database !== target.database || source.table !== target.table;
const distinctMessage = '请选择不同的 PostgreSQL 结构比较目标';
export const postgresStructureSelectionLimit = 128;
const postgresStructureColumnPairSchema = z.object({ source: postgresNewIdentifier,
  target: z.string().min(1).max(512).refine(value => !value.includes('\0')) }).strict().refine(pair => pair.source !== pair.target);
export const postgresStructureColumnPairsSchema = z.array(postgresStructureColumnPairSchema).min(1).max(postgresStructureSelectionLimit).refine(pairs =>
  new Set(pairs.map(pair => pair.source)).size === pairs.length && new Set(pairs.map(pair => pair.target)).size === pairs.length,
'结构同步含重复的异名字段配对');
export type PostgresStructureColumnPair = z.infer<typeof postgresStructureColumnPairSchema>;
export const postgresStructureColumnDifferenceId = (name: string) => JSON.stringify(['column', name]);

/** 两端分别核对独有字段，防止保存的异名配对覆盖已出现的同名字段。 */
export function postgresStructureColumnPairAvailable({ source, target }: PostgresStructureColumnPair,
  sourceNames: Pick<ReadonlySet<string>, 'has'>, targetNames: Pick<ReadonlySet<string>, 'has'>): boolean {
  return sourceNames.has(source) && !targetNames.has(source) && targetNames.has(target) && !sourceNames.has(target);
}
const selection = {
  comparison: z.string().regex(/^[a-f0-9]{64}$/),
  selected: z.array(z.string().min(1).max(1200)).min(1).max(postgresStructureSelectionLimit).refine(items => new Set(items).size === items.length),
  columnPairs: postgresStructureColumnPairsSchema.optional(),
};
export const postgresStructureCompareSchema = pair.extend({
  createTablePairs: z.array(tablePair.refine(validCreationPair)).min(1).max(postgresStructureBatchCreateLimit).refine(distinctTables).optional(),
}).strict().refine(distinct, distinctMessage).refine(input => (input.createTablePairs ?? []).every(({ source, target }) =>
  input.tablePairs?.some(pair => pair.source === source && pair.target === target)), '待建表必须沿用批次中的表配对');
export const postgresStructureSyncPreviewSchema = pair.extend(selection).strict().refine(distinct, distinctMessage);
export const postgresStructureSyncApplySchema = pair.extend({ ...selection, token: z.uuid(), confirmation: z.string().min(1).max(1024) })
  .strict().refine(distinct, distinctMessage);
export const postgresStructureScopeSchema = endpoint.omit({ table: true });
const comparisonSchemaName = postgresNewIdentifier.refine(name => !name.startsWith('pg_') && name !== 'information_schema');
export const postgresStructureSchemaPairSchema = z.object({ source: comparisonSchemaName, target: comparisonSchemaName }).strict();
export type PostgresStructureSchemaPair = z.infer<typeof postgresStructureSchemaPairSchema>;
export const postgresStructureCatalogueLimit = 20000;
const catalogueRelationName = endpoint.shape.table.refine(value => {
  const name = parsePostgresCatalogName(value);
  return !!name?.schema && !!name.name && !name.schema.startsWith('pg_') && name.schema !== 'information_schema';
});
export const postgresStructureSchemasSchema = postgresStructureScopeSchema.extend({ taskId: z.uuid().optional() });
export type PostgresStructureSchemasInput = z.infer<typeof postgresStructureSchemasSchema>;
export interface PostgresStructureSchema { name: string; canCreate: boolean; }
export const postgresStructureCatalogueSchema = postgresStructureSchemasSchema.extend({
  schema: comparisonSchemaName.optional(),
  occupiedNames: z.array(catalogueRelationName).min(1).max(postgresStructureCatalogueLimit).optional(),
}).refine(input => !input.schema || !input.occupiedNames, '请按 schema 读取目录或核对指定对象的名称占用');
export interface PostgresStructureCatalogueObject { name: string; kind: 'table' | 'view' | 'occupied'; partition?: true; }
export type PostgresStructureCatalogueInput = z.infer<typeof postgresStructureCatalogueSchema>;
const dependencyObject = z.object({ name: catalogueRelationName, kind: z.enum(['table', 'view']) }).strict();
export const postgresStructureDependenciesSchema = postgresStructureScopeSchema.extend({
  taskId: z.uuid().optional(),
  objects: z.array(dependencyObject).min(1).max(batchPairLimit).refine(items => new Set(items.map(item => item.name)).size === items.length),
});
export type PostgresStructureDependenciesInput = z.infer<typeof postgresStructureDependenciesSchema>;
export type PostgresStructureDependencyObject = z.infer<typeof dependencyObject>;
export type PostgresStructureDependency = PostgresStructureDependencyObject & { partitionRoot?: string };
export type PostgresStructureDependencies = { name: string; dependencies: PostgresStructureDependency[] }[];
export const postgresStructureCreationPairSchema = tablePair.extend({ withData: z.literal(true).optional(),
  sourceFilter: postgresAdvancedTableFilterSchema.optional(),
}).refine(({ withData, sourceFilter }) => !sourceFilter || withData && sourceFilter.rules.some(rule => rule.enabled !== false),
  '只有补建并复制数据时才能设置来源筛选，且至少启用一条条件').refine(validCreationPair, '待建表需要有效的来源限定名和目标 schema、表名');
export const postgresStructureBatchPreviewSchema = z.object({
  taskId: z.uuid(), source: postgresStructureScopeSchema, target: postgresStructureScopeSchema,
  tables: z.array(tablePair.extend({ ...selection, copyPartitions: selection.selected.optional() }).refine(({ selected, copyPartitions }) =>
    (copyPartitions ?? []).every(id => selected.includes(id)), '只能复制已选中补建的子分区')).max(batchPairLimit).refine(distinctTables, '批量结构同步含重复表配对'),
  createTables: z.array(postgresStructureCreationPairSchema).min(1).max(postgresStructureBatchCreateLimit).optional(),
  views: z.array(postgresViewStagedSchema).min(1).max(postgresViewBatchLimits.views).optional(),
  viewPairs: z.array(z.object({ source: catalogueRelationName, target: catalogueRelationName }).strict())
    .min(1).max(postgresViewBatchLimits.views).optional(),
  tablePairs: postgresStructureTablePairsSchema.optional(),
}).strict().refine(input => {
  const created = input.createTables ?? [], pairs = [...(input.tablePairs ?? input.tables), ...created];
  const views = input.views ?? [], viewPairs = input.viewPairs ?? [], staged = [...input.tables, ...created, ...views];
  const minimum = input.tables.some(table => table.copyPartitions?.length) ? 1 : 2;
  return staged.length >= minimum && staged.length <= batchPairLimit && pairs.length <= batchPairLimit &&
    views.length + viewPairs.length <= postgresViewBatchLimits.views && distinctTables(staged) && distinctTables([...pairs, ...views, ...viewPairs]);
}, '批量结构同步需要至少两项操作或补建并复制子分区，总配对不能超过 32 对');
export const postgresStructureBatchApplySchema = postgresStructureBatchPreviewSchema.safeExtend({ token: z.uuid(), confirmation: postgresStructureScopeSchema.shape.database });
export type PostgresStructureCompareInput = z.infer<typeof postgresStructureCompareSchema>;
export type PostgresStructureSyncPreviewInput = z.infer<typeof postgresStructureSyncPreviewSchema>;
export type PostgresStructureSyncApplyInput = z.infer<typeof postgresStructureSyncApplySchema>;
export type PostgresStructureBatchPreviewInput = z.infer<typeof postgresStructureBatchPreviewSchema>;
export type PostgresStructureBatchApplyInput = z.infer<typeof postgresStructureBatchApplySchema>;
export type PostgresStructureTablePair = z.infer<typeof tablePair>;
export type PostgresStructureCreationPair = z.infer<typeof postgresStructureCreationPairSchema>;
export type PostgresStructureDifferenceCategory = 'column' | 'column-type' | 'default' | 'nullability' | 'column-comment' | 'column-order' |
  'constraint' | 'index' | 'table-comment' | 'table-options' | 'trigger' | 'policy' | 'row-security' | 'identity' | 'partition';
export interface PostgresStructureColumnDrop {
  name: string;
  required: string[];
  implicit: string[];
}
export const postgresRenameAttributeSchema = z.enum(['column-type', 'default', 'nullability', 'column-comment']);
export type PostgresRenameAttribute = z.infer<typeof postgresRenameAttributeSchema>;
export interface PostgresRenameColumnAttributes {
  type?: string;
  /** 服务端按内置转换类型族和排序规则生成，只有两端匹配才能发起类型同步。 */
  typeBinding?: string;
  defaultExpression: string | null;
  /** 类型、枚举和排序规则相同时，才可原样使用来源默认值。 */
  defaultSignature?: string;
  nullable: boolean;
  requiresNotNull?: true;
  comment: string | null;
}
export interface PostgresStructureDifference {
  id: string;
  category: PostgresStructureDifferenceCategory;
  name: string;
  source?: string;
  target?: string;
  blocked?: string;
  removal?: PostgresStructureColumnDrop;
  foreignBinding?: { source: string; target: string; requiresPartition?: true };
  requiresTriggerParent?: true;
  partitionFields?: { id: string; category: PostgresStructureDifferenceCategory; name: string }[];
  copyPartition?: true;
  renameAttributes?: PostgresRenameColumnAttributes;
  requiresRenameType?: string;
}

/** 只有两侧确实存在于本次独有字段清单中，才派生可同批同步的属性差异。 */
export function postgresStructureRenameDifferences(differences: readonly PostgresStructureDifference[],
  pairs: readonly PostgresStructureColumnPair[]): (PostgresStructureDifference & { category: PostgresRenameAttribute })[] {
  const source = new Map<string, PostgresRenameColumnAttributes>(), target = new Map<string, PostgresRenameColumnAttributes>();
  for (const difference of differences) {
    if (difference.category !== 'column' || !difference.renameAttributes) continue;
    if (difference.source === undefined) target.set(difference.name, difference.renameAttributes);
    if (difference.target === undefined) source.set(difference.name, difference.renameAttributes);
  }
  const rows: (PostgresStructureDifference & { category: PostgresRenameAttribute })[] = [];
  for (const { source: name, target: oldName } of pairs) {
    const left = source.get(name), right = target.get(oldName);
    if (!left || !right) continue;
    const add = (category: PostgresRenameAttribute, from: string | null, to: string | null, options?:
      Pick<PostgresStructureDifference, 'blocked' | 'requiresRenameType'>) => {
      if (from !== to) rows.push({ id: JSON.stringify([category, name]), category, name,
        source: from ?? undefined, target: to ?? undefined, ...options });
    };
    const compatibleType = !!left.type && !!right.type && left.type !== right.type && !!left.typeBinding && left.typeBinding === right.typeBinding;
    if (left.type && right.type) add('column-type', left.type, right.type, compatibleType ? undefined : { blocked: postgresStructureCompareZh.renameTypeBlocked });
    const defaultOptions = left.defaultSignature && left.defaultSignature === right.defaultSignature ? undefined
      : compatibleType && left.defaultSignature && right.defaultSignature ? { requiresRenameType: JSON.stringify(['column-type', name]) }
      : { blocked: postgresStructureCompareZh.renameDefaultBlocked };
    add('default', left.defaultExpression, right.defaultExpression, defaultOptions);
    const nullable = (value: boolean) => value ? '允许 NULL' : 'NOT NULL';
    add('nullability', nullable(left.nullable), nullable(right.nullable),
      left.nullable && right.requiresNotNull ? { blocked: postgresStructureCompareZh.renameNullabilityBlocked } : undefined);
    add('column-comment', left.comment, right.comment);
  }
  return rows;
}
export interface PostgresStructureComparison {
  stamp: string;
  differences: PostgresStructureDifference[];
  partitionPolicyScope?: true;
  canRenameColumns?: true;
}
export interface PostgresStructureGenerationEdit {
  name: string;
  effect: 'stored' | 'virtual' | 'detach';
}
export interface PostgresStructureSyncPreview {
  token: string;
  confirmation: string;
  statements: string[];
  checkedColumns: string[];
  generationEdits: PostgresStructureGenerationEdit[];
  columnDrops: PostgresStructureColumnDrop[];
}
export interface PostgresStructureBatchSql { target: string; sql: string; }
export interface PostgresStructureBatchPreview {
  token: string;
  confirmation: string;
  statements: PostgresStructureBatchSql[];
  tables: (Pick<PostgresStructureSyncPreview, 'checkedColumns' | 'generationEdits' | 'columnDrops'> & { target: string })[];
  createTables?: (PostgresStructureTablePair & { rows?: number })[];
  partitionCopies?: (PostgresStructureTablePair & { rows: number })[];
  views?: { source: string; target: string; create: boolean; mappedRelations: PostgresStructureTablePair[] }[];
}

export const postgresStructureCompareZh = {
  renameColumns: '配对异名字段', renameSourceColumn: '来源独有字段', renameTargetColumn: '目标已有字段',
  addColumnPair: '添加字段配对', removeColumnPair: (name: string) => `移除字段配对 ${name}`,
  renameDescription: '将目标字段改为来源名称，保留目标数据。默认值、可空性和备注可一并勾选同步。',
  renameAttributes: '改名后的字段属性',
  renameTypeBlocked: '此字段类型或排序规则变更需单独核对。',
  renameDefaultRequiresType: '请同时选择字段类型。',
  renameDefaultBlocked: '列类型、排序规则或默认值依赖需单独核对。',
  renameNullabilityBlocked: '目标主键或标识列要求保留非空属性。',
  title: 'PostgreSQL 结构比较与同步', source: '来源', target: '目标',
  direction: '同步方向为来源到目标。比较字段、约束、索引、触发器、策略和分区。',
  partitionPolicyScope: '行级策略按访问时指定的表生效。直接读写子分区时，使用该分区自己的行级安全设置。',
  partitionLocalSecurity: '含本地行级安全设置',
  partitionLocalTriggers: '含本地普通触发器',
  run: '比较结构', preview: '预览所选同步', apply: '确认同步结构', cancel: '取消', close: '关闭',
  comparing: '正在核对 PostgreSQL 结构', applying: '正在同步 PostgreSQL 结构',
  confirmation: '输入准确的目标名', statements: '同步 SQL',
  ...structureScriptExportZh,
  checkedColumns: '执行前会在目标表锁内重新核对存量值',
  generationEffects: { stored: '重算已有记录', virtual: '读取时按新公式计算', detach: '保留现有值并转为普通字段' },
  dropColumn: '删除字段', dropStoredValues: '以下字段及其存量值将被删除',
  dropRequired: '须一并选择的差异', dropImplicit: '字段移除时一并删除',
  foreignBinding: '按表配对引用目标父表',
  requiresPartition: '请同批补建引用的子分区',
  requiresTriggerParent: '请同批同步所属父表触发器',
  partitionFields: '请一并选择父表字段差异',
  copyPartition: '复制来源记录',
  copyPartitionFor: (name: string) => `复制子分区 ${name} 的来源记录`,
  select: '选择', category: '类别', name: '名称', operation: '同步范围', review: '查看定义', blocked: '仅供核对',
  missing: '无', noDiff: '两侧表结构没有差异', selected: (n: number) => `已选 ${n} 项`,
  stale: '两侧结构已变化，请重新比较',
  categories: {
    column: '字段定义', 'column-type': '字段类型', default: '默认值', nullability: '可空性', 'column-comment': '字段备注', 'column-order': '字段顺序',
    constraint: '约束', index: '索引', 'table-comment': '表备注', 'table-options': '表选项', trigger: '触发器', policy: '行级策略',
    'row-security': '行级安全状态', identity: '标识列', partition: '分区',
  } satisfies Record<PostgresStructureDifferenceCategory, string>,
} as const;
