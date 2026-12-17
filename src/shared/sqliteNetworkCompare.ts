import { z } from 'zod';
import { dataCompareMappingLimit, dataCompareMappingSchema } from './dataCompareMapping';
import { mysqlBackupTableName } from './mysqlDatabaseBackup';
import { mysqlDataTransferEndpointSchema } from './mysqlDataTransfer';
import { postgresTableTargetSchema } from './postgresTable';
import { sqliteDataCompareSchema } from './sqliteDataCompare';

const fieldName = z.string().min(1).max(512).refine(value => !value.includes('\0'));
/** 网络读取只接受比较字段。实际 SQL 投影仍从同一只读快照里的字段目录解析。 */
export const sqliteNetworkCompareColumnsSchema = z.array(fieldName).min(1).max(dataCompareMappingLimit)
  .refine(items => new Set(items).size === items.length, '比较字段不能重复');

export const sqliteNetworkCompareScopeSchema = z.object({
  sqlite: sqliteDataCompareSchema.shape.source,
  network: z.union([
    postgresTableTargetSchema.omit({ tabId: true }),
    mysqlDataTransferEndpointSchema.extend({ family: z.literal('mysql'), table: mysqlBackupTableName }),
  ]),
  sqliteSide: z.enum(['source', 'target']),
}).strict();

export const sqliteNetworkCompareSchema = sqliteNetworkCompareScopeSchema.extend({
  taskId: sqliteDataCompareSchema.shape.taskId,
  mapping: dataCompareMappingSchema,
});
export type SqliteNetworkCompareScope = z.infer<typeof sqliteNetworkCompareScopeSchema>;
export type SqliteNetworkCompareInput = z.infer<typeof sqliteNetworkCompareSchema>;
