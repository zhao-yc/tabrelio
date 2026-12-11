import { z } from 'zod';
import { dataCompareMappingSchema } from './dataCompareMapping';
import { batchPairLimit, dataCompareBatchConfigurationSchema, sameCompareScope } from './dataCompareBatch';
import { tableDataCompareRequestSchema } from './postgresDataCompare';
import { postgresStructureBatchCreateLimit, postgresStructureCreationPairSchema, postgresStructureScopeSchema,
  postgresStructureTablePairSchema } from './postgresStructureCompare';
import { postgresViewBatchLimits, postgresViewPairSchema } from './postgresViewCompare';
import { schemaCompareScopeSchema, schemaCompareTargetSchema } from './schemaCompare';
import { mysqlBackupTableName } from './mysqlDatabaseBackup';
import { mysqlDataTransferLimits } from './mysqlDataTransfer';
import { sqliteDataCompareSchema } from './sqliteDataCompare';
import { sqliteTableFilterSchema } from './sqliteTableBrowse';
import { sqliteTableCopyBatchLimit, sqliteTableCopyDraftSchema, sqliteTableCopyParentLimit } from './sqliteTableCreate';

export const dataCompareProfileLimits = { count: 32, name: 80, bytes: 2 * 1024 * 1024 };
const family = z.enum(['mysql', 'postgresql', 'sqlite']);
export const dataCompareProfileScope = z.object({ family, area: z.enum(['batch', 'structure']).optional() }).strict();
export type DataCompareProfileScope = z.infer<typeof dataCompareProfileScope>;
export type DataCompareProfileFamily = z.infer<typeof family>;
const network = tableDataCompareRequestSchema.omit({ taskId: true, summaryOnly: true });
const sqlite = sqliteDataCompareSchema.shape;
const networkFilter = network.shape.filter.unwrap().refine(value => value.text.length > 0, '请填写要保存的筛选文本');

/** 保存实际用于比较的条件。已有差异、勾选、同步确认及凭据不属于配置。 */
export const dataCompareConfigurationSchema = z.discriminatedUnion('family', [
  network.extend({ family: z.enum(['mysql', 'postgresql']), filter: networkFilter.optional() }).strict(),
  z.object({
    family: z.literal('sqlite'), source: sqlite.source, target: sqlite.target, mapping: dataCompareMappingSchema.optional(),
    filter: z.object({ column: sqliteTableFilterSchema.shape.column, value: sqliteTableFilterSchema.shape.value.unwrap() }).strict().optional(),
  }).strict(),
]).refine(({ source, target }) =>
  source.connectionId !== target.connectionId || source.database !== target.database || source.table !== target.table,
'请选择不同的左右表');
export type DataCompareConfiguration = z.infer<typeof dataCompareConfigurationSchema>;

const name = z.string().trim().min(1).max(dataCompareProfileLimits.name).refine(value => !/\p{Cc}/u.test(value));
const structureTable = schemaCompareTargetSchema.shape.table;
export const schemaCompareBatchConfigurationSchema = z.object({
  family: z.literal('mysql'), area: z.literal('structure'), source: schemaCompareScopeSchema, target: schemaCompareScopeSchema,
  pairs: z.array(z.object({ source: structureTable, target: structureTable }).strict()).max(batchPairLimit),
  viewPairs: z.array(z.object({ source: mysqlBackupTableName, target: mysqlBackupTableName }).strict()).min(1).max(mysqlDataTransferLimits.tables).optional(),
}).strict().refine(({ source, target, pairs, viewPairs = [] }) => {
  const allPairs = [...pairs, ...viewPairs];
  const sameViewDatabase = source.connectionId === target.connectionId && source.database.toLowerCase() === target.database.toLowerCase();
  return allPairs.length > 0 && (['source', 'target'] as const).every(side =>
    new Set(allPairs.map(pair => pair[side])).size === allPairs.length &&
    new Set(viewPairs.map(pair => pair[side].toLowerCase())).size === viewPairs.length) &&
    (!sameCompareScope(source, target) || pairs.every(pair => pair.source !== pair.target)) &&
    (!sameViewDatabase || viewPairs.every(pair => pair.source.toLowerCase() !== pair.target.toLowerCase()));
}, '结构比较方案须包含不同对象的有效配对，且名称不能重复');
export type SchemaCompareBatchConfiguration = z.infer<typeof schemaCompareBatchConfigurationSchema>;
export const postgresStructureBatchConfigurationSchema = z.object({
  family: z.literal('postgresql'), area: z.literal('structure'), source: postgresStructureScopeSchema, target: postgresStructureScopeSchema,
  pairs: z.array(postgresStructureTablePairSchema).max(batchPairLimit),
  createTables: z.array(postgresStructureCreationPairSchema).min(1).max(postgresStructureBatchCreateLimit).optional(),
  viewPairs: z.array(postgresViewPairSchema).min(1).max(postgresViewBatchLimits.views).optional(),
}).strict().refine(({ source, target, pairs, createTables = [], viewPairs = [] }) => {
  const objects = [...pairs, ...createTables, ...viewPairs];
  return objects.length > 0 && pairs.length + createTables.length <= batchPairLimit &&
    new Set(objects.map(pair => pair.source)).size === objects.length && new Set(objects.map(pair => pair.target)).size === objects.length &&
    (!sameCompareScope(source, target) || objects.every(pair => pair.source !== pair.target));
}, '结构比较方案须包含不同对象的有效配对，且名称不能重复');
export type PostgresStructureBatchConfiguration = z.infer<typeof postgresStructureBatchConfigurationSchema>;
const sqliteStructureScope = sqlite.source.omit({ table: true });
const sqliteStructurePair = z.object({ source: sqlite.source.shape.table, target: sqlite.target.shape.table.nullable(),
  newTarget: sqliteTableCopyDraftSchema.shape.name.optional(), selected: z.boolean(),
}).strict().refine(pair => pair.newTarget === undefined || pair.target === null, 'SQLite 配对只能使用已有表或新建表');
const sqliteNameKey = (value: string) => value.replace(/[A-Z]/g, letter => letter.toLowerCase());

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
  if (new Set(sources).size !== sources.length || new Set(targets).size !== targets.length ||
    sameCompareScope(source, target) && (views.length > 0 || pairs.some(pair => pair.target === null ? pair.selected || pair.newTarget !== undefined :
      sqliteNameKey(pair.source) === sqliteNameKey(pair.target))))
    context.addIssue({ code: 'custom', path: ['pairs'], message: 'SQLite 结构比较方案含重复配对、同表比较或同库缺表' });
  if (includeMissingTriggers && !selected.some(pair => pair.target === null))
    context.addIssue({ code: 'custom', path: ['includeMissingTriggers'], message: '请先选择需要补建的来源表' });
});
export type SqliteStructureBatchConfiguration = z.infer<typeof sqliteStructureBatchConfigurationSchema>;
const profileConfiguration = z.union([dataCompareConfigurationSchema, dataCompareBatchConfigurationSchema,
  schemaCompareBatchConfigurationSchema, postgresStructureBatchConfigurationSchema, sqliteStructureBatchConfigurationSchema]);
export type DataCompareProfileConfiguration = z.infer<typeof profileConfiguration>;
const profile = z.object({ name, configuration: profileConfiguration }).strict();

function matchesScope(scope: DataCompareProfileScope, configuration: DataCompareProfileConfiguration): boolean {
  const area = 'area' in configuration ? configuration.area : 'pairs' in configuration ? 'batch' : undefined;
  return scope.family === configuration.family && scope.area === area;
}
const selection = z.object({ name, revision: z.uuid() }).strict();
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const stored = profile.extend({ revision: z.uuid(), bindings: z.tuple([digest, digest]) });
export const dataCompareProfileReadSchema = dataCompareProfileScope.safeExtend({ selected: selection });
export const dataCompareProfileMutationSchema = z.discriminatedUnion('kind', [
  dataCompareProfileScope.safeExtend({ kind: z.literal('add'), profile }),
  dataCompareProfileReadSchema.safeExtend({ kind: z.literal('update'), profile }),
  dataCompareProfileReadSchema.safeExtend({ kind: z.literal('delete') }),
]).refine(input => input.kind === 'delete' || matchesScope(input, input.profile.configuration), '比较方案与当前入口或数据库类型不一致');
export type DataCompareProfileSummary = z.infer<typeof selection>;
export type DataCompareProfileMutation = z.infer<typeof dataCompareProfileMutationSchema>;
export type StoredDataCompareProfile = z.infer<typeof stored>;

/** 保留已有文档，损坏、重名或未来版本均拒绝自动覆盖。 */
export function readDataCompareProfiles(scope: DataCompareProfileScope, data: string): StoredDataCompareProfile[] {
  if (new TextEncoder().encode(data).length > dataCompareProfileLimits.bytes) throw Error('比较方案总大小不能超过 2 MiB');
  const { profiles } = z.object({ version: z.literal(1), profiles: z.array(stored).max(dataCompareProfileLimits.count) }).strict().parse(JSON.parse(data));
  if (new Set(profiles.map(item => item.name)).size !== profiles.length || profiles.some(item => !matchesScope(scope, item.configuration)))
    throw Error('比较方案存在重名或类型不一致');
  return profiles;
}
