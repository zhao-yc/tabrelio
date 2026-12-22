import { z } from 'zod';
import { sqliteNetworkCompareScopeSchema } from './sqliteNetworkCompare';
import { sqliteTableCreateDefaultSchema } from './sqliteTableCreate';

export const sqliteNetworkStructureInspectSchema = sqliteNetworkCompareScopeSchema.extend({ taskId: z.uuid() });
export type SqliteNetworkStructureInspectInput = z.infer<typeof sqliteNetworkStructureInspectSchema>;

const column = z.object({
  name: z.string().min(1).max(512), declaredType: z.string().min(1).max(4096),
  nullable: z.boolean(), generated: z.boolean(), hasDefault: z.boolean(),
  primaryOrder: z.number().int().min(0).max(1024),
  sqliteType: z.enum(['TEXT', 'INTEGER', 'ANY', 'BLOB']), canAdd: z.boolean(), canAlter: z.boolean(),
  sqliteDefault: sqliteTableCreateDefaultSchema.refine(value => !value.kind.startsWith('current-') &&
    (value.kind !== 'text' || !value.value.includes('\0'))).optional(),
}).strict();
export type SqliteNetworkStructureColumn = z.infer<typeof column>;
export const sqliteNetworkStructureCatalogueSchema = z.object({
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/), columns: z.array(column).min(1).max(1024),
}).strict().refine(value => new Set(value.columns.map(field => field.name)).size === value.columns.length,
  '网络库字段目录含重复字段');
export type SqliteNetworkStructureCatalogue = z.infer<typeof sqliteNetworkStructureCatalogueSchema>;

/** 与从网络数据库新建 SQLite 表使用同一存储类型约定。ANY 保留实际 REAL 类型和浮点位。 */
export const sqliteNetworkStorageType = {
  text: 'TEXT', integer: 'INTEGER', boolean: 'INTEGER', real: 'ANY', 'blob-hex': 'BLOB', 'blob-base64': 'BLOB', jsonb: 'BLOB',
} as const;
