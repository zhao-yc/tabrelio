import { z } from 'zod';
import { postgresNewIdentifier } from './postgresCreateTable';
import { parsePostgresCatalogName } from './postgresSql';
import { postgresTableTargetSchema } from './postgresTable';

const viewName = z.string().max(512).refine(value => {
  const name = parsePostgresCatalogName(value);
  return !!name?.schema && !!name.name && !value.includes('\0') && !name.schema.startsWith('pg_') && name.schema !== 'information_schema';
}, '请选择普通用户 schema 内的视图');
const scope = postgresTableTargetSchema.pick({ connectionId: true, database: true });
const endpoint = scope.extend({ table: viewName }).strict();
const validDestination = (name: string, create: boolean) => !create || postgresNewIdentifier.safeParse(parsePostgresCatalogName(name)?.name).success;
export const postgresViewCompareSchema = z.object({ source: endpoint, target: endpoint, create: z.boolean(), taskId: z.uuid() }).strict()
  .refine(({ source, target }) => source.connectionId !== target.connectionId || source.database !== target.database || source.table !== target.table,
    '请选择不同的 PostgreSQL 视图')
  .refine(({ target, create }) => validDestination(target.table, create),
    '请输入有效的新视图名');
const action = z.enum(['create', 'definition', 'options', 'comment']);
const selection = {
  comparison: z.string().regex(/^[a-f0-9]{64}$/),
  selected: z.array(action).min(1).max(3).refine(items => new Set(items).size === items.length),
};
const validSelection = (input: { create: boolean; selected: z.infer<typeof action>[] }) =>
  input.create ? input.selected.length === 1 && input.selected[0] === 'create' : !input.selected.includes('create');
export const postgresViewSyncPreviewSchema = postgresViewCompareSchema.safeExtend(selection).refine(validSelection);
export const postgresViewPairSchema = z.object({ source: viewName, target: viewName, create: z.boolean() }).strict()
  .refine(input => validDestination(input.target, input.create), '请选择有效的视图目标');
export const postgresViewStagedSchema = postgresViewPairSchema.safeExtend(selection)
  .refine(validSelection, '请选择有效的视图目标和可同步差异');
export const postgresViewSyncApplySchema = postgresViewSyncPreviewSchema.safeExtend({ token: z.uuid(), confirmation: z.string().min(1).max(1024) });
export type PostgresViewCompareInput = z.infer<typeof postgresViewCompareSchema>;
export type PostgresViewSyncPreviewInput = z.infer<typeof postgresViewSyncPreviewSchema>;
export type PostgresViewSyncApplyInput = z.infer<typeof postgresViewSyncApplySchema>;
export type PostgresViewSyncAction = z.infer<typeof action>;
export type PostgresViewPair = z.infer<typeof postgresViewPairSchema>;
export type PostgresViewStaged = z.infer<typeof postgresViewStagedSchema>;
export type PostgresViewCompareDetail = {
  definition: string; columns: { name: string; type: string; collation?: string | null }[]; options: string[]; comment: string | null;
};
export type PostgresViewComparison = {
  stamp: string; source: PostgresViewCompareDetail; target?: PostgresViewCompareDetail;
  differences: { action: PostgresViewSyncAction; blocked?: string }[];
};
export type PostgresViewSyncPreview = { token: string; confirmation: string; sql: string[] };

export const postgresViewBatchLimits = { views: 16, sqlBytes: 2 * 1024 * 1024 };
const newViewName = viewName.refine(value => postgresNewIdentifier.safeParse(parsePostgresCatalogName(value)?.name).success, '请输入有效的新视图名');
export const postgresViewCreationPairSchema = z.object({ source: viewName, target: newViewName }).strict();
export const postgresViewBatchConfigurationSchema = z.object({
  source: scope, target: scope,
  views: z.array(postgresViewCreationPairSchema).min(2).max(postgresViewBatchLimits.views),
}).strict().refine(({ source, target, views }) => new Set(views.map(pair => pair.source)).size === views.length &&
  new Set(views.map(pair => pair.target)).size === views.length &&
  (source.connectionId !== target.connectionId || source.database !== target.database || views.every(pair => pair.source !== pair.target)),
  '批量补建含重复视图，或目标与来源是同一视图');
export const postgresViewBatchPreviewSchema = postgresViewBatchConfigurationSchema.safeExtend({ taskId: z.uuid() });
export const postgresViewBatchApplySchema = postgresViewBatchPreviewSchema.safeExtend({ token: z.uuid(), confirmation: scope.shape.database });
export type PostgresViewBatchInput = z.infer<typeof postgresViewBatchPreviewSchema>;
export type PostgresViewBatchApplyInput = z.infer<typeof postgresViewBatchApplySchema>;
export type PostgresViewBatchPreview = PostgresViewSyncPreview & { views: { source: string; target: string; dependencies: string[] }[] };
