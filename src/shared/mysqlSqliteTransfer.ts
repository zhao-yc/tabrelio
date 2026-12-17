import { z } from 'zod';
import { mysqlBackupTableName } from './mysqlDatabaseBackup';
import { mysqlDataTransferEndpointSchema, mysqlDataTransferLimits, mysqlDataTransferRowFilterSchema } from './mysqlDataTransfer';
import { sqliteImportDatabaseTargetSchema } from './postgresSqliteTransfer';
import { filterGroupSchema, validateFilterGroup } from './filtering';

const filter = mysqlDataTransferRowFilterSchema.safeExtend({ group: filterGroupSchema.optional() }).superRefine((value, context) => {
  if (!value.group) return;
  try { validateFilterGroup(value.filters, value.filterMode, value.group); }
  catch (reason) { context.addIssue({ code: 'custom', message: reason instanceof Error ? reason.message : '筛选分组无效' }); }
});

export const mysqlSqliteSourceSchema = mysqlDataTransferEndpointSchema.extend({
  family: z.literal('mysql'),
  table: mysqlBackupTableName,
  filter: filter.optional(),
}).strict().refine(source => !source.filter || source.filter.table === source.table, '筛选须绑定所选来源表')
  .refine(source => new TextEncoder().encode(JSON.stringify(source.filter ?? null)).length <= mysqlDataTransferLimits.filterBytes,
  '来源筛选超过传输字节上限');
export type MysqlSqliteSource = z.infer<typeof mysqlSqliteSourceSchema>;
export const sqliteImportMysqlSchema = sqliteImportDatabaseTargetSchema.extend({ source: mysqlSqliteSourceSchema });
export type SqliteImportMysqlInput = z.infer<typeof sqliteImportMysqlSchema>;
