import { z } from 'zod';
import { mysqlBackupDatabase, mysqlBackupTableName } from './mysqlDatabaseBackup';

export const mysqlDataTransferTitle = 'MySQL／MariaDB 数据传输';
export const mysqlDataTransferLimits = {
  tables: 32, columns: 128, rows: 100000, bytes: 256 * 1024 * 1024, rowBytes: 1024 * 1024,
  spoolBytes: 384 * 1024 * 1024, definitionBytes: 2 * 1024 * 1024, ttlMs: 120000,
} as const;
const id = z.string().min(1).max(200);
const fieldName = z.string().min(1).max(128).refine(value => [...value].length <= 64 && !/[\x00-\x1f\x7f]/u.test(value));
const fields = z.array(z.object({ source: fieldName, target: fieldName.nullable() }).strict()).min(1).max(mysqlDataTransferLimits.columns)
  .refine(items => {
    const targets = items.flatMap(item => item.target === null ? [] : [item.target.toLowerCase()]);
    return targets.length > 0 && new Set(targets).size === targets.length &&
      new Set(items.map(item => item.source.toLowerCase())).size === items.length;
  }, '字段映射须包含待写入字段且不能重复');
const fieldMapping = z.object({ table: mysqlBackupTableName, fields }).strict();
export type MysqlDataTransferFieldMapping = z.infer<typeof fieldMapping>;
export const mysqlDataTransferEndpointSchema = z.object({ connectionId: id, database: mysqlBackupDatabase }).strict();
export const mysqlDataTransferConfigurationSchema = z.object({
  source: mysqlDataTransferEndpointSchema, target: mysqlDataTransferEndpointSchema,
  tables: z.array(mysqlBackupTableName).min(1).max(mysqlDataTransferLimits.tables).refine(tables => new Set(tables.map(table => table.toLowerCase())).size === tables.length),
  content: z.enum(['schema', 'all', 'append', 'replace']),
  mappings: z.array(fieldMapping).min(1).max(mysqlDataTransferLimits.tables).optional(),
}).strict().refine(input => input.source.connectionId !== input.target.connectionId || input.source.database.toLowerCase() !== input.target.database.toLowerCase(),
  '请选择不同的源端和目标端').refine(input => !input.mappings ||
    (input.content === 'append' || input.content === 'replace') &&
    new Set(input.mappings.map(item => item.table)).size === input.mappings.length &&
    input.mappings.every(item => input.tables.includes(item.table)), '字段映射必须对应已选择的现有目标表');
export const mysqlDataTransferPreviewSchema = mysqlDataTransferConfigurationSchema.safeExtend({ taskId: id });
export const mysqlDataTransferApplySchema = z.object({
  taskId: id, previewId: z.uuid(), source: mysqlDataTransferEndpointSchema, target: mysqlDataTransferEndpointSchema,
  confirmation: mysqlBackupDatabase, acknowledge: z.literal(true),
}).strict();
export const mysqlDataTransferReleaseSchema = z.object({ previewId: z.uuid() }).strict();
export type MysqlDataTransferEndpoint = z.infer<typeof mysqlDataTransferEndpointSchema>;
export type MysqlDataTransferConfiguration = z.infer<typeof mysqlDataTransferConfigurationSchema>;
export type MysqlDataTransferPreviewInput = z.infer<typeof mysqlDataTransferPreviewSchema>;
export type MysqlDataTransferStructureSelection = Pick<MysqlDataTransferPreviewInput, 'source' | 'target' | 'tables'>;
export type MysqlDataTransferApplyInput = z.infer<typeof mysqlDataTransferApplySchema>;
export interface MysqlDataTransferPreview {
  previewId: string; expiresAt: string; sourceVersion: string; targetVersion: string;
  reusedParents: string[];
  tables: { name: string; sql: string }[];
  foreignKeyStatements: { name: string; sql: string }[];
  verifyForeignKeysBeforeCommit: boolean;
  mappings?: (MysqlDataTransferFieldMapping & { defaultFields: string[] })[];
  replacement?: { tables: { name: string; sourceRows: number; targetRows: number }[]; deletes: { name: string; sql: string }[] };
}
export interface MysqlDataTransferResult {
  status: 'completed' | 'incomplete' | 'unknown';
  tables: { name: string; structure: 'pending' | 'submitted' | 'created' | 'existing'; rows: number | null; replacedRows?: number;
    foreignKeys?: 'pending' | 'submitted' | 'verified' }[];
  message?: string;
}
