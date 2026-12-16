import { z } from 'zod';
import { postgresPolicyCatalogSchema } from './postgresPolicy';

const identifier = z.string().min(1).max(512).refine(value => !value.includes('\0'));
const optionalText = z.string().nullable();

/** 独立结构入口只接受已保存连接和指定关系，SQL定义从服务器读取。 */
export const postgresStructureInputSchema = z.object({
  connectionId: identifier, database: identifier, table: identifier,
}).strict();
export type PostgresStructureInput = z.infer<typeof postgresStructureInputSchema>;
export const postgresStructureReadSchema = postgresStructureInputSchema.extend({ includeCompareKeys: z.literal(true).optional() });
export type PostgresStructureReadInput = z.infer<typeof postgresStructureReadSchema>;

const editorIdentifier = identifier.refine(value => !/[\uD800-\uDFFF]/u.test(value) && new TextEncoder().encode(value).length <= 63);
/** 查询编辑器只提交已解析的标识符，不发送 SQL 正文。 */
export const postgresQueryObjectDefinitionSchema = z.object({
  connectionId: identifier, database: identifier, sessionId: identifier.optional(),
  schema: editorIdentifier.optional(), name: editorIdentifier,
}).strict();
export type PostgresQueryObjectDefinitionInput = z.infer<typeof postgresQueryObjectDefinitionSchema>;
export type PostgresQueryObjectDefinition = { status: 'busy' | 'transaction' } | {
  status: 'ready'; schema: string; name: string; temporary: boolean; ddl: string;
};

export const postgresStructureKind = z.enum(['r', 'p', 'v', 'm', 'f']);
export const postgresViewOptionsSchema = z.array(z.string().max(512).regex(/^[a-z_][a-z_0-9]*=.+$/)
  .refine(value => !/[\u0000\uD800-\uDFFF]/u.test(value))).max(32);
const structureColumn = z.object({
  position: z.number().int().positive(),
  name: identifier,
  type: z.string().min(1),
  nullable: z.boolean(),
  defaultExpression: optionalText,
  generationExpression: optionalText,
  generation: z.enum(['', 's', 'v']),
  identity: z.enum(['', 'a', 'd']),
  collation: optionalText,
  comment: optionalText,
}).strict();
const structureConstraint = z.object({
  name: identifier,
  kind: z.enum(['p', 'f', 'u', 'c', 'x', 'n']),
  definition: z.string().min(1),
  deferrable: z.boolean(),
  initiallyDeferred: z.boolean(),
  validated: z.boolean(),
  inherited: z.boolean(),
  keyColumns: z.array(identifier).max(128).optional(),
  check: z.object({ expression: z.string().min(1), noInherit: z.boolean(), enforced: z.boolean(), comment: optionalText.optional() }).strict().nullable().optional(),
  foreign: z.object({
    schema: identifier, table: identifier, enforced: z.boolean(),
    temporal: z.boolean().optional(),
    standardTriggers: z.boolean().optional(), comment: optionalText.optional(),
    match: z.enum(['s', 'f', 'p']), onUpdate: z.enum(['a', 'r', 'c', 'n', 'd']), onDelete: z.enum(['a', 'r', 'c', 'n', 'd']),
    pairs: z.array(z.object({ local: identifier, remote: identifier }).strict()).max(128),
  }).strict().nullable().optional(),
}).strict();
const structureIndex = z.object({
  name: identifier,
  method: identifier,
  definition: z.string().min(1),
  unique: z.boolean(),
  primary: z.boolean(),
  valid: z.boolean(),
  ready: z.boolean(),
  constraint: optionalText,
  replicaIdentity: z.boolean().optional(),
  nullsNotDistinct: z.boolean().optional(),
  parts: z.array(z.object({
    column: optionalText, key: z.boolean(), descending: z.boolean(), nullsFirst: z.boolean(),
  }).strict()).max(128).optional(),
}).strict();

const oid = z.string().regex(/^\d+$/);
const structureTrigger = z.object({
  oid, name: identifier, mode: z.enum(['O', 'D', 'R', 'A']), definition: z.string().min(1),
  internal: z.boolean(), inherited: z.boolean(), constraint: z.boolean(), signature: z.string().regex(/^[0-9a-f]{32}$/),
  functionOid: oid, eventBits: z.number().int().nonnegative(),
  updatePositions: z.array(z.number().int().positive()).max(2000), argsHex: z.string(), conditional: z.boolean(),
  functionSchema: identifier, functionName: identifier, argumentCount: z.number().int().nonnegative(),
  oldTable: optionalText, newTable: optionalText, comment: optionalText, extensionBound: z.boolean(),
}).strict();

/** 大型关系的结构必须完整交付；超过目录预算时整体拒绝。 */
export const postgresStructureResultSchema = z.object({
  database: identifier,
  schema: identifier,
  name: identifier,
  kind: postgresStructureKind,
  comment: optionalText,
  partitionKey: optionalText,
  partitionBound: optionalText,
  rowSecurity: z.boolean(),
  forceRowSecurity: z.boolean(),
  viewDefinition: optionalText,
  viewOptions: postgresViewOptionsSchema.nullish(),
  columns: z.array(structureColumn).max(2000),
  constraints: z.array(structureConstraint).max(2000),
  indexes: z.array(structureIndex).max(2000),
  compareKeys: z.array(z.object({ name: identifier, columns: z.array(identifier).min(1).max(128) }).strict()).max(256).optional(),
  triggers: z.array(structureTrigger).max(2000).optional(),
  policies: z.array(postgresPolicyCatalogSchema).max(2000).optional(),
  policyStamp: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  serverVersion: z.number().int().positive().optional(),
  materialized: z.object({
    populated: z.boolean(), uniqueIndex: z.boolean(), stamp: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  }).strict().optional(),
  indexEditStamp: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  materializedManageStamp: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  viewEditStamp: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  tableManage: z.object({ stamp: z.string().regex(/^[a-f0-9]{64}$/), rename: z.boolean(), move: z.boolean(), drop: z.boolean(), truncate: z.boolean() }).strict().optional(),
  commentStamp: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  identityStamp: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  editStamp: z.string().regex(/^[a-f0-9]{64}$/).optional(),
}).strict();
export type PostgresStructureResult = z.infer<typeof postgresStructureResultSchema>;
export type PostgresStructureTrigger = z.infer<typeof structureTrigger>;
