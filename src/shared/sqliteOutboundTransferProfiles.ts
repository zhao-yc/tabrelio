import { z } from 'zod';
import { dataTransferProfileSchemas, type DataTransferProfileMutation } from './dataTransferProfiles';
import { fileImportConflictModes } from './fileImportConflict';
import { mysqlBackupTableName } from './mysqlDatabaseBackup';
import { mysqlDataTransferEndpointSchema, mysqlDataTransferLimits } from './mysqlDataTransfer';
import { postgresTableTargetSchema, sqlitePostgresSourceSchema } from './postgresTable';

const field = z.string().min(1).max(1024).refine(value => !value.includes('\0'));
const mapping = z.array(z.object({ source: field, target: field }).strict()).min(1).max(1022);
const matchKey = z.object({ name: field, columns: z.array(field).min(1).max(1022) }).strict()
  .refine(key => new Set(key.columns).size === key.columns.length);
const options = {
  source: sqlitePostgresSourceSchema.extend({ database: z.literal('main') }), mapping,
  conflict: z.object({ mode: z.enum(fileImportConflictModes), key: matchKey }).strict().optional(),
};
export const sqliteOutboundTransferConfigurationSchema = z.discriminatedUnion('dialect', [
  z.object({ ...options, dialect: z.literal('postgresql'), target: postgresTableTargetSchema.omit({ tabId: true }) }).strict(),
  z.object({ ...options, dialect: z.literal('mysql'), target: mysqlDataTransferEndpointSchema.extend({ table: mysqlBackupTableName }) }).strict(),
]).refine(value => {
  const targets = new Set(value.mapping.map(item => value.dialect === 'mysql' ? item.target.toLowerCase() : item.target));
  return targets.size === value.mapping.length && new Set(value.mapping.map(item => item.source)).size === value.mapping.length &&
    (!value.conflict || value.conflict.key.columns.every(name => value.mapping.some(item => item.target === name))) &&
    (value.dialect !== 'mysql' || value.mapping.length <= mysqlDataTransferLimits.columns &&
      new TextEncoder().encode(JSON.stringify(value.source.filters)).length <= mysqlDataTransferLimits.filterBytes);
}, '传输方案的映射、匹配键或筛选不满足目标数据库的限制');

export type SqliteOutboundTransferConfiguration = z.infer<typeof sqliteOutboundTransferConfigurationSchema>;
export type SqliteOutboundMatchKey = z.infer<typeof matchKey>;
export type SqliteOutboundTransferProfileMutation = DataTransferProfileMutation<SqliteOutboundTransferConfiguration>;

/** 用名称和有序目标列比对本次目录，方案文件不携带由原数据库生成的键 ID。 */
export function sqliteOutboundKeyMatches(candidate: SqliteOutboundMatchKey, saved: SqliteOutboundMatchKey): boolean {
  return candidate.name === saved.name && candidate.columns.length === saved.columns.length &&
    candidate.columns.every((column, index) => column === saved.columns[index]);
}

const profiles = dataTransferProfileSchemas(sqliteOutboundTransferConfigurationSchema);
export const sqliteOutboundTransferProfileSchema = profiles.profile;
export const sqliteOutboundTransferProfileMutationSchema = profiles.mutation;
export const readSqliteOutboundTransferProfiles = profiles.read;
