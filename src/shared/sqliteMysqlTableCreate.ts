import { z } from 'zod';
import type { PostgresCreateTableOutcome } from './postgresCreateTable';
import { mysqlStagedColumnName, mysqlStagedTableApplySchema, mysqlStagedTableReleaseSchema } from './mysqlStagedTable';
import { mysqlBackupTableName } from './mysqlDatabaseBackup';
import { mysqlDataTransferLimits } from './mysqlDataTransfer';
import { sqlitePostgresSourceSchema } from './postgresTable';

export const sqliteMysqlCreatePreviewSchema = z.object({
  connectionId: mysqlStagedTableReleaseSchema.shape.connectionId, database: mysqlBackupTableName, table: mysqlBackupTableName,
  taskId: z.uuid(), source: sqlitePostgresSourceSchema, mode: z.enum(['structure', 'data']),
  columns: z.array(z.object({ source: sqlitePostgresSourceSchema.shape.table, name: mysqlStagedColumnName, jsonType: z.literal('json').optional() }).strict())
    .min(1).max(mysqlDataTransferLimits.columns, '选中的字段超过 InnoDB 传输上限'),
  primaryKey: z.array(mysqlStagedColumnName).max(16),
}).strict().superRefine((input, context) => {
  const names = new Set(input.columns.map(field => field.name.toLowerCase()));
  if (names.size !== input.columns.length || new Set(input.columns.map(field => field.source)).size !== input.columns.length)
    context.addIssue({ code: 'custom', message: '来源和目标字段各自不能重复' });
  const keys = input.primaryKey.map(name => name.toLowerCase());
  if (new Set(keys).size !== keys.length || input.primaryKey.some(name => !input.columns.some(field => field.name === name)))
    context.addIssue({ code: 'custom', message: '主键必须由互不重复的已映射字段组成' });
  if (input.mode === 'structure' && input.source.filters.length)
    context.addIssue({ code: 'custom', message: '仅建表时不接受行筛选' });
});
export const sqliteMysqlCreateApplySchema = mysqlStagedTableApplySchema.extend({ database: mysqlBackupTableName, confirmed: z.literal(true) }).strict();
export const sqliteMysqlCreateReleaseSchema = mysqlStagedTableReleaseSchema.extend({ database: mysqlBackupTableName }).strict();
export type SqliteMysqlCreateInput = z.infer<typeof sqliteMysqlCreatePreviewSchema>;
export type SqliteMysqlCreateApply = z.infer<typeof sqliteMysqlCreateApplySchema>;
export type SqliteMysqlCreateOutcome = Omit<PostgresCreateTableOutcome, 'outcome'> & {
  outcome: PostgresCreateTableOutcome['outcome'] | 'notPublished' | 'publishedUnverified';
};
