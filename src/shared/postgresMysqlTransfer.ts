import { z } from 'zod';
import { mysqlBackupTableName } from './mysqlDatabaseBackup';
import { mysqlDataTransferEndpointSchema, mysqlDataTransferLimits as limits } from './mysqlDataTransfer';
import { parsePostgresCatalogName } from './postgresSql';
import { isPostgresTableFiltered, postgresAdvancedTableFilterSchema, postgresTableTargetSchema } from './postgresTable';

export const postgresMysqlTransferTitle = 'PostgreSQL → MySQL／MariaDB 数据传输';
const source = postgresTableTargetSchema.omit({ table: true, tabId: true });
const endpoints = z.object({ source, target: mysqlDataTransferEndpointSchema, taskId: z.uuid() }).strict();
const column = z.string().min(1).max(128).refine(value => !value.includes('\0'));
const table = z.object({
  source: postgresTableTargetSchema.shape.table.refine(value => {
    const name = parsePostgresCatalogName(value);
    return !!name?.name && !!name.schema && name.schema !== 'information_schema' && !name.schema.startsWith('pg_');
  }, '请选择 PostgreSQL 普通表或分区表'),
  target: mysqlBackupTableName,
  fields: z.array(z.object({ source: column, target: column }).strict()).min(1).max(limits.columns).refine(fields =>
    new Set(fields.map(field => field.source)).size === fields.length &&
    new Set(fields.map(field => field.target.toLowerCase())).size === fields.length, '源字段和目标字段均不能重复映射'),
  filter: postgresAdvancedTableFilterSchema.refine(isPostgresTableFiltered, '至少启用一条来源筛选条件').optional(),
}).strict();
export const postgresMysqlTransferPreviewSchema = endpoints.extend({
  tables: z.array(table).min(1).max(limits.tables).refine(tables =>
    new Set(tables.map(item => item.target.toLowerCase())).size === tables.length, '本批目标表不能重复'),
}).refine(input => new TextEncoder().encode(JSON.stringify(input.tables.map(table => table.filter))).length <= limits.filterBytes, '来源筛选超过字节上限');
export const postgresMysqlTransferApplySchema = endpoints.extend({ previewId: z.uuid(), confirmed: z.literal(true) });
export const postgresMysqlTransferReleaseSchema = z.object({ previewId: z.uuid() }).strict();

export type PostgresMysqlTransferPreviewInput = z.infer<typeof postgresMysqlTransferPreviewSchema>;
export type PostgresMysqlTransferApplyInput = z.infer<typeof postgresMysqlTransferApplySchema>;
export type PostgresMysqlTransferTable = z.infer<typeof table>;
export interface PostgresMysqlTransferPreview {
  previewId: string;
  expiresAt: string;
  tables: { source: string; target: string; records: number; defaultFields: string[] }[];
  records: number;
}
export type PostgresMysqlTransferResult = { status: 'committed'; tables: { target: string; records: number }[]; message?: string } |
  { status: 'rolledBack' | 'unknown'; message: string };
