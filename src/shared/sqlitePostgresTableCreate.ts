import { z } from 'zod';
import { postgresCreateTableSchemasSchema, postgresNewIdentifier, type PostgresCreateTablePreview } from './postgresCreateTable';
import { postgresStagedColumnName, postgresStagedTableLimits } from './postgresStagedTable';
import { sqlitePostgresSourceSchema } from './postgresTable';

const mapping = z.object({ source: z.string().min(1).max(1024).refine(name => !name.includes('\0')),
  name: postgresStagedColumnName, jsonType: z.enum(['json', 'jsonb']).optional() }).strict();
const columns = z.array(mapping).min(1).max(postgresStagedTableLimits.columns);
export const sqlitePostgresCreatePreviewSchema = postgresCreateTableSchemasSchema.extend({
  schema: postgresNewIdentifier, name: postgresNewIdentifier, taskId: z.uuid(),
  source: sqlitePostgresSourceSchema, mode: z.enum(['structure', 'data']), columns, primaryKey: z.array(postgresStagedColumnName).max(32),
}).strict().superRefine((input, context) => {
  const targets = new Set(input.columns.map(field => field.name));
  if (targets.size !== input.columns.length || new Set(input.columns.map(field => field.source)).size !== input.columns.length)
    context.addIssue({ code: 'custom', message: '来源和目标字段各自不能重复' });
  if (new Set(input.primaryKey).size !== input.primaryKey.length || input.primaryKey.some(name => !targets.has(name)))
    context.addIssue({ code: 'custom', message: '主键必须由互不重复的已映射字段组成' });
  if (input.mode === 'structure' && input.source.filters.length)
    context.addIssue({ code: 'custom', message: '仅建表时不接受行筛选' });
});

export const sqlitePostgresCreateApplySchema = postgresCreateTableSchemasSchema.extend({
  token: z.uuid(), taskId: z.uuid(), confirmed: z.literal(true), confirmation: z.string().min(1).max(260),
}).strict();
export const sqlitePostgresCreateReleaseSchema = postgresCreateTableSchemasSchema.extend({ token: z.uuid() }).strict();
export const sqlitePostgresCreateType = z.enum(['bigint', 'double precision', 'text', 'bytea', 'json']);
export type SqlitePostgresCreateType = z.infer<typeof sqlitePostgresCreateType>;
export type SqlitePostgresCreateInput = z.infer<typeof sqlitePostgresCreatePreviewSchema>;
export type SqlitePostgresCreateApply = z.infer<typeof sqlitePostgresCreateApplySchema>;
export type SqlitePostgresCreatePreview = PostgresCreateTablePreview & { records: number; confirmation: string };

/** 带引号的完整名称在名称含点或双引号时仍能明确区分目标。 */
export function sqlitePostgresCreateConfirmation(schema: string, name: string) {
  return [schema, name].map(part => /^[a-z_][a-z0-9_]*$/.test(part) ? part : '"' + part.replace(/"/g, '""') + '"').join('.');
}
