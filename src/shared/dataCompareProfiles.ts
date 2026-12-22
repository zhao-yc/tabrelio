import { z } from 'zod';
import { dataCompareMappingSchema } from './dataCompareMapping';
import { batchPairLimit, dataCompareBatchConfigurationSchema, sameCompareScope } from './dataCompareBatch';
import { tableDataCompareRequestSchema } from './postgresDataCompare';
import { postgresRenameAttributeSchema, postgresStructureBatchCreateLimit, postgresStructureColumnPairsSchema, postgresStructureCreationPairSchema, postgresStructureSchemaPairSchema, postgresStructureScopeSchema,
  postgresStructureSelectionLimit, postgresStructureTablePairSchema } from './postgresStructureCompare';
import { postgresViewBatchLimits, postgresViewPairSchema } from './postgresViewCompare';
import { schemaCompareColumnPairsSchema, schemaCompareLimits, schemaCompareRenameAttributeSchema, schemaCompareScopeSchema, schemaCompareTablePairSchema } from './schemaCompare';
import { mysqlBackupTableName } from './mysqlDatabaseBackup';
import { mysqlDataTransferLimits } from './mysqlDataTransfer';
import { sqliteDataCompareSchema } from './sqliteDataCompare';
import { networkCompareFilterSchema, sqliteCompareFilterSchema } from './dataComparePairFilter';
import { sqliteNewTableCopyDataSchema, sqliteTableCopyBatchLimit, sqliteTableCopyDraftSchema, sqliteTableCopyParentLimit, sqliteTableCreateColumnSchema } from './sqliteTableCreate';
import { sqliteColumnsLimits, sqliteColumnsTargetSchema, sqlitePairedColumnAttributeSchema } from './sqliteColumns';
import { sqliteObjectsTargetSchema, sqliteViewBatchLimit } from './sqliteObjects';
import { crossEngineDataCompareProfileConfigurationSchema, crossEngineStructureProfileConfigurationSchema } from './postgresMysqlTransfer';
import { matchesSqliteNetworkPair, sqliteNetworkCompareProfileSchema, sqliteNetworkCompareProfileScope, sqliteNetworkCompareScopeSchema } from './sqliteNetworkCompare';

export const dataCompareProfileLimits = { count: 32, name: 80, bytes: 2 * 1024 * 1024 };
const family = z.enum(['mysql', 'postgresql', 'sqlite']);
export const dataCompareProfileScope = z.object({ family: z.enum([...family.options, 'cross-engine', 'sqlite-network']),
  area: z.enum(['batch', 'data', 'structure', 'view-structure']).optional() }).strict()
  .refine(({ family, area }) => family === 'cross-engine' ? area === 'data' || area === 'structure'
    : family === 'sqlite-network' ? area === undefined : area !== 'data',
    '跨库数据和结构方案须使用对应的比较入口');
export type DataCompareProfileScope = z.infer<typeof dataCompareProfileScope>;
export type DataCompareProfileFamily = z.infer<typeof family>;
const network = tableDataCompareRequestSchema.omit({ taskId: true, summaryOnly: true });
const sqlite = sqliteDataCompareSchema.shape;

/** 保存实际用于比较的条件。已有差异、勾选、同步确认及凭据不属于配置。 */
export const dataCompareConfigurationSchema = z.discriminatedUnion('family', [
  network.extend({ family: z.enum(['mysql', 'postgresql']), filter: networkCompareFilterSchema.optional() }).strict(),
  z.object({
    family: z.literal('sqlite'), source: sqlite.source, target: sqlite.target, mapping: dataCompareMappingSchema.optional(),
    filter: sqliteCompareFilterSchema.optional(),
  }).strict(),
]).refine(({ source, target }) =>
  source.connectionId !== target.connectionId || source.database !== target.database || source.table !== target.table,
'请选择不同的左右表');
export type DataCompareConfiguration = z.infer<typeof dataCompareConfigurationSchema>;

const name = z.string().trim().min(1).max(dataCompareProfileLimits.name).refine(value => !/\p{Cc}/u.test(value));
const schemaCompareCreation = z.object({ source: mysqlBackupTableName, target: mysqlBackupTableName, kind: z.enum(['table', 'view']) }).strict();
export type SchemaCompareCreation = z.infer<typeof schemaCompareCreation>;

/** 方案只保存属性名称。对应的值与变更 SQL 始终由新一轮比较提供。 */
function savedRenameAttributes<T extends z.ZodType>(attribute: T, limit: number) {
  return z.array(attribute).min(1).max(limit).refine(values => new Set(values).size === values.length).optional();
}
const mysqlStructureSavedColumnPair = schemaCompareColumnPairsSchema.element.safeExtend({
  attributes: savedRenameAttributes(schemaCompareRenameAttributeSchema, schemaCompareRenameAttributeSchema.options.length),
});
const postgresStructureSavedColumnPair = postgresStructureColumnPairsSchema.element.safeExtend({
  attributes: savedRenameAttributes(postgresRenameAttributeSchema, postgresRenameAttributeSchema.options.length),
});
export type SchemaCompareSavedColumnPair = z.infer<typeof mysqlStructureSavedColumnPair>;
export type PostgresStructureSavedColumnPair = z.infer<typeof postgresStructureSavedColumnPair>;

export const schemaCompareBatchConfigurationSchema = z.object({
  family: z.literal('mysql'), area: z.literal('structure'), source: schemaCompareScopeSchema, target: schemaCompareScopeSchema,
  pairs: z.array(schemaCompareTablePairSchema.extend({ columnPairs: z.array(mysqlStructureSavedColumnPair).min(1).max(schemaCompareLimits.selections)
    .refine(pairs => schemaCompareColumnPairsSchema.safeParse(pairs.map(({ source, target }) => ({ source, target }))).success).optional() })).max(batchPairLimit),
  viewPairs: z.array(z.object({ source: mysqlBackupTableName, target: mysqlBackupTableName }).strict()).min(1).max(mysqlDataTransferLimits.tables).optional(),
  creations: z.array(schemaCompareCreation).min(1).max(mysqlDataTransferLimits.tables).optional(),
  includeTriggers: z.literal(true).optional(),
}).strict().refine(({ source, target, pairs, viewPairs = [], creations = [], includeTriggers }) => {
  const allPairs = [...pairs, ...viewPairs];
  const sameViewDatabase = source.connectionId === target.connectionId && source.database.toLowerCase() === target.database.toLowerCase();
  return (!includeTriggers || creations.length > 0) && allPairs.length + creations.length > 0 &&
    pairs.length + creations.filter(item => item.kind === 'table').length <= batchPairLimit &&
    viewPairs.length + creations.filter(item => item.kind === 'view').length <= mysqlDataTransferLimits.tables &&
    (['source', 'target'] as const).every(side => {
      const occupied = new Set(allPairs.map(pair => pair[side].toLowerCase()));
      const pending = creations.map(pair => pair[side].toLowerCase());
      return new Set(allPairs.map(pair => pair[side])).size === allPairs.length &&
        new Set(viewPairs.map(pair => pair[side].toLowerCase())).size === viewPairs.length &&
        new Set(pending).size === pending.length && pending.every(value => !occupied.has(value));
    }) &&
    (!sameCompareScope(source, target) || pairs.every(pair => pair.source !== pair.target)) &&
    (!sameViewDatabase || [...viewPairs, ...creations].every(pair => pair.source.toLowerCase() !== pair.target.toLowerCase()));
}, '结构比较方案须包含不同对象的有效配对，且名称不能重复');
export type SchemaCompareBatchConfiguration = z.infer<typeof schemaCompareBatchConfigurationSchema>;
export const postgresStructureBatchConfigurationSchema = z.object({
  family: z.literal('postgresql'), area: z.literal('structure'), source: postgresStructureScopeSchema, target: postgresStructureScopeSchema,
  pairs: z.array(postgresStructureTablePairSchema.extend({ columnPairs: z.array(postgresStructureSavedColumnPair).min(1).max(postgresStructureSelectionLimit)
    .refine(pairs => pairs.reduce((count, pair) => count + 1 + (pair.attributes?.length ?? 0), 0) <= postgresStructureSelectionLimit &&
      postgresStructureColumnPairsSchema.safeParse(pairs.map(({ source, target }) => ({ source, target }))).success).optional() })).max(batchPairLimit),
  createTables: z.array(postgresStructureCreationPairSchema).min(1).max(postgresStructureBatchCreateLimit).optional(),
  viewPairs: z.array(postgresViewPairSchema).min(1).max(postgresViewBatchLimits.views).optional(),
  schemaPair: postgresStructureSchemaPairSchema.optional(),
}).strict().refine(({ source, target, pairs, createTables = [], viewPairs = [], schemaPair }) => {
  const objects = [...pairs, ...createTables, ...viewPairs];
  return (objects.length > 0 || !!schemaPair) && pairs.length + createTables.length <= batchPairLimit &&
    new Set(objects.map(pair => pair.source)).size === objects.length && new Set(objects.map(pair => pair.target)).size === objects.length &&
    (!sameCompareScope(source, target) || objects.every(pair => pair.source !== pair.target) && (!schemaPair || schemaPair.source !== schemaPair.target));
}, '结构比较方案须包含不同对象的有效配对，且名称不能重复');
export type PostgresStructureBatchConfiguration = z.infer<typeof postgresStructureBatchConfigurationSchema>;
const sqliteStructureScope = sqlite.source.omit({ table: true });
const sqliteNameKey = (value: string) => value.replace(/[A-Z]/g, letter => letter.toLowerCase());
const sqliteStructureColumnPair = z.object({
  source: sqliteTableCreateColumnSchema.shape.name, target: sqliteColumnsTargetSchema.shape.table,
  attributes: savedRenameAttributes(sqlitePairedColumnAttributeSchema, sqlitePairedColumnAttributeSchema.options.length),
}).strict();
export type SqliteStructureSavedColumnPair = z.infer<typeof sqliteStructureColumnPair>;
const sqliteStructurePair = z.object({ source: sqlite.source.shape.table, target: sqlite.target.shape.table.nullable(),
  newTarget: sqliteTableCopyDraftSchema.shape.name.optional(), selected: z.boolean(),
  columnPairs: z.array(sqliteStructureColumnPair).min(1).max(sqliteColumnsLimits.actions).optional(),
  copyData: sqliteNewTableCopyDataSchema.optional(),
}).strict().refine(pair => pair.newTarget === undefined || pair.target === null, 'SQLite 配对只能使用已有表或新建表')
  .refine(pair => !pair.copyData || pair.selected && pair.target === null, '数据复制范围只能保存到本批选中的待补建表')
  .refine(({ target, columnPairs }) => !columnPairs || target !== null &&
    new Set(columnPairs.flatMap(pair => [sqliteNameKey(pair.source), sqliteNameKey(pair.target)])).size === columnPairs.length * 2,
  'SQLite 异名字段配对须绑定已有表，字段名称不能重复');

/** 选中且没有目标的行表示待补建。未选中的配对仍可作为新表的外键映射。 */
export const sqliteStructureBatchConfigurationSchema = z.object({
  family: z.literal('sqlite'), area: z.literal('structure'), source: sqliteStructureScope, target: sqliteStructureScope,
  pairs: z.array(sqliteStructurePair).max(sqliteTableCopyBatchLimit + sqliteTableCopyParentLimit),
  views: z.array(z.object({ source: sqliteTableCopyDraftSchema.shape.source, name: sqliteTableCopyDraftSchema.shape.name }).strict())
    .min(1).max(sqliteTableCopyBatchLimit).optional(),
  includeMissingTriggers: z.literal(true).optional(),
}).strict().superRefine(({ source, target, pairs, views = [], includeMissingTriggers }, context) => {
  const selected = pairs.filter(pair => pair.selected);
  const count = selected.length + views.length;
  const sources = [...pairs, ...views].map(pair => sqliteNameKey(pair.source));
  // 已有表配对和待补建表都占用同一目标名称，旧方案的缺表继续沿用来源名。
  const targets = pairs.flatMap(pair => {
    const name = pair.target ?? pair.newTarget ?? (pair.selected ? pair.source : undefined);
    return name === undefined ? [] : [sqliteNameKey(name)];
  });
  targets.push(...views.map(view => sqliteNameKey(view.name)));
  if (!count || count > sqliteTableCopyBatchLimit || pairs.length - selected.length > sqliteTableCopyParentLimit)
    context.addIssue({ code: 'custom', path: ['pairs'], message: 'SQLite 结构比较方案的选中对象或额外配对超出范围' });
  if (pairs.reduce((sum, pair) => sum + (pair.columnPairs?.length ?? 0), 0) > sqliteColumnsLimits.actions)
    context.addIssue({ code: 'custom', path: ['pairs'], message: 'SQLite 结构比较方案的异名字段配对超出范围' });
  if (new Set(sources).size !== sources.length || new Set(targets).size !== targets.length ||
    sameCompareScope(source, target) && (views.length > 0 || pairs.some(pair => pair.target === null ? pair.selected || pair.newTarget !== undefined :
      sqliteNameKey(pair.source) === sqliteNameKey(pair.target))))
    context.addIssue({ code: 'custom', path: ['pairs'], message: 'SQLite 结构比较方案含重复配对、同表比较或同库缺表' });
  if (includeMissingTriggers && !selected.some(pair => pair.target === null))
    context.addIssue({ code: 'custom', path: ['includeMissingTriggers'], message: '请先选择需要补建的来源表' });
});
export type SqliteStructureBatchConfiguration = z.infer<typeof sqliteStructureBatchConfigurationSchema>;
const sqliteViewRelationPair = z.object({ source: sqliteObjectsTargetSchema.shape.name, target: sqliteObjectsTargetSchema.shape.name }).strict();

/** 固定目标名与补建或替换意图，避免载入时因当前目录不同而切换写入方式。 */
export const sqliteViewBatchConfigurationSchema = z.object({
  family: z.literal('sqlite'), area: z.literal('view-structure'), source: sqliteStructureScope, target: sqliteStructureScope,
  pairs: z.array(sqliteViewRelationPair.extend({ action: z.enum(['create', 'replace']) })).min(2).max(sqliteViewBatchLimit),
  tablePairs: z.array(sqliteViewRelationPair).max(sqliteTableCopyParentLimit),
}).strict().refine(({ source, target, pairs, tablePairs }) => {
  const allPairs = [...pairs, ...tablePairs];
  return !sameCompareScope(source, target) && (['source', 'target'] as const).every(side =>
    new Set(allPairs.map(pair => sqliteNameKey(pair[side]))).size === allPairs.length);
}, 'SQLite 视图同步方案须配对两个不同连接，视图和底表名称不能重复');
export type SqliteViewBatchConfiguration = z.infer<typeof sqliteViewBatchConfigurationSchema>;

const profileConfiguration = z.union([dataCompareConfigurationSchema, dataCompareBatchConfigurationSchema,
  schemaCompareBatchConfigurationSchema, postgresStructureBatchConfigurationSchema, sqliteStructureBatchConfigurationSchema,
  sqliteViewBatchConfigurationSchema, crossEngineStructureProfileConfigurationSchema, crossEngineDataCompareProfileConfigurationSchema,
  sqliteNetworkCompareProfileSchema]);
export type DataCompareProfileConfiguration = z.infer<typeof profileConfiguration>;
export const dataCompareProfileSchema = z.object({ name, configuration: profileConfiguration }).strict();

/** 同一方案的连接绑定与文件导入使用相同的端点类型。mysql 代表 MySQL 和 MariaDB 系列。 */
export function dataCompareProfileDialects(configuration: DataCompareProfileConfiguration): [DataCompareProfileFamily, DataCompareProfileFamily] {
  if (configuration.family === 'sqlite-network') {
    const { sqliteSide, network } = sqliteNetworkCompareProfileScope(configuration);
    const dialect = 'family' in network ? 'mysql' : 'postgresql';
    return sqliteSide === 'source' ? ['sqlite', dialect] : [dialect, 'sqlite'];
  }
  if (configuration.family !== 'cross-engine') return [configuration.family, configuration.family];
  return 'direction' in configuration ? ['mysql', 'postgresql'] : ['postgresql', 'mysql'];
}

export function matchesDataCompareProfileScope(scope: DataCompareProfileScope, configuration: DataCompareProfileConfiguration): boolean {
  const area = 'area' in configuration ? configuration.area : 'pairs' in configuration ? 'batch' : undefined;
  return scope.family === configuration.family && scope.area === area;
}
const selection = z.object({ name, revision: z.uuid() }).strict();
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const stored = dataCompareProfileSchema.extend({ revision: z.uuid(), bindings: z.tuple([digest, digest]) });
// 回执只限定列表、读取与另存，不改变方案文件及更新、删除所依赖的原始修订合同。
export const dataCompareProfileListSchema = dataCompareProfileScope.safeExtend({ reviewPair: sqliteNetworkCompareScopeSchema.optional() })
  .refine(({ family, reviewPair }) => !reviewPair || family === 'sqlite-network' &&
    reviewPair.sqlite.connectionId !== reviewPair.network.connectionId, '回执核对须绑定 SQLite 和网络库的不同连接');
export type DataCompareProfileList = z.infer<typeof dataCompareProfileListSchema>;
export const dataCompareProfileReadSchema = dataCompareProfileListSchema.safeExtend({ selected: selection });
const selectedProfile = dataCompareProfileScope.safeExtend({ selected: selection });
export const dataCompareProfileMutationSchema = z.discriminatedUnion('kind', [
  dataCompareProfileListSchema.safeExtend({ kind: z.literal('add'), profile: dataCompareProfileSchema }),
  selectedProfile.safeExtend({ kind: z.literal('update'), profile: dataCompareProfileSchema }),
  selectedProfile.safeExtend({ kind: z.literal('delete') }),
]).refine(input => input.kind === 'delete' || matchesDataCompareProfileScope(input, input.profile.configuration), '比较方案与当前入口或数据库类型不一致')
  .refine(input => {
    if (input.kind !== 'add' || !input.reviewPair) return true;
    const { configuration } = input.profile;
    return configuration.family === 'sqlite-network' && configuration.sqliteSide === input.reviewPair.sqliteSide &&
      matchesSqliteNetworkPair(configuration, input.reviewPair);
  }, '从回执另存方案须使用原表对及方向');
export type DataCompareProfileSummary = z.infer<typeof selection>;
export type DataCompareProfileMutation = z.infer<typeof dataCompareProfileMutationSchema>;
export type StoredDataCompareProfile = z.infer<typeof stored>;

/** 保留已有文档，损坏、重名或未来版本均拒绝自动覆盖。 */
export function readDataCompareProfiles(scope: DataCompareProfileScope, data: string): StoredDataCompareProfile[] {
  if (new TextEncoder().encode(data).length > dataCompareProfileLimits.bytes) throw Error('比较方案总大小不能超过 2 MiB');
  const { profiles } = z.object({ version: z.literal(1), profiles: z.array(stored).max(dataCompareProfileLimits.count) }).strict().parse(JSON.parse(data));
  if (new Set(profiles.map(item => item.name)).size !== profiles.length || profiles.some(item => !matchesDataCompareProfileScope(scope, item.configuration)))
    throw Error('比较方案存在重名或类型不一致');
  return profiles;
}
