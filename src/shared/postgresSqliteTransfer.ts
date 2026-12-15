import { z } from 'zod';
import { postgresAdvancedTableFilterSchema, postgresTableTargetSchema } from './postgresTable';
import type { SqliteTableImportMapping } from './sqliteTableImport';

export const postgresSqliteSourceSchema = postgresTableTargetSchema.omit({ tabId: true })
  .extend({ filter: postgresAdvancedTableFilterSchema.optional() }).strict();
export type PostgresSqliteSource = z.infer<typeof postgresSqliteSourceSchema>;
const id = z.string().min(1).max(200);
export const sqliteImportPostgresSchema = z.object({
  connectionId: id, database: z.literal('main'), table: z.string().min(1).max(512).refine(name => !name.includes('\0')),
  taskId: id, source: postgresSqliteSourceSchema,
}).strict();
export type SqliteImportPostgresInput = z.infer<typeof sqliteImportPostgresSchema>;
export type PostgresSqliteTransferKind = SqliteTableImportMapping['kind'];
export const postgresSqliteTransferLimits = { rows: 100_000, bytes: 256 * 1024 * 1024, wireRowBytes: 2 * 1024 * 1024 } as const;
