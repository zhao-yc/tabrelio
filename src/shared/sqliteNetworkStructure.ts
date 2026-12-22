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

const indexName = z.string().min(1).max(512).refine(value => !value.includes('\0') &&
  !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(value));
const networkIndex = z.object({
  name: indexName, unique: z.boolean(), plain: z.boolean(), method: z.string().min(1).max(512),
  replacementProtected: z.literal(true).optional(),
  definition: z.string().min(1).max(256 * 1024),
  parts: z.array(z.object({ name: indexName.nullable(), order: z.enum(['asc', 'desc']) }).strict()).max(128),
}).strict().refine(index => !index.plain || index.method.toUpperCase() === 'BTREE' &&
  index.parts.length > 0 && index.parts.every(part => part.name !== null));
export type SqliteNetworkIndex = z.infer<typeof networkIndex>;
export const sqliteNetworkIndexCatalogueSchema = z.object({
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/), editStamp: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  columns: z.array(indexName).min(1).max(1024),
  primaryIndexNames: z.array(indexName).max(1),
  indexes: z.array(networkIndex).max(512),
}).strict().refine(value => new Set(value.columns).size === value.columns.length &&
  new Set(value.indexes.map(index => index.name)).size === value.indexes.length &&
  !value.indexes.some(index => value.primaryIndexNames.includes(index.name)) &&
  value.indexes.every(index => !index.plain || index.parts.every(part => value.columns.includes(part.name!))),
'网络库索引目录含重复名称或键字段缺失');
export type SqliteNetworkIndexCatalogue = z.infer<typeof sqliteNetworkIndexCatalogueSchema>;

/** 与从网络数据库新建 SQLite 表使用同一存储类型约定。ANY 保留实际 REAL 类型和浮点位。 */
export const sqliteNetworkStorageType = {
  text: 'TEXT', integer: 'INTEGER', boolean: 'INTEGER', real: 'ANY', 'blob-hex': 'BLOB', 'blob-base64': 'BLOB', jsonb: 'BLOB',
} as const;
