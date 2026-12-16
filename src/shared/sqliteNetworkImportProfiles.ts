import { z } from 'zod';
import { dataTransferProfileSchemas, type DataTransferProfileMutation } from './dataTransferProfiles';
import { sqliteImportDatabaseTargetSchema } from './postgresSqliteTransfer';
import { sqliteDatabaseSourceSchema } from './sqliteTableCreate';
import { buildSqliteTableImportPlan, sqliteImportConflictSelectionSchema, sqliteImportMatchKeySchema,
  sqliteTableImportMappingSchema, type SqliteTableImportInspectOutput } from './sqliteTableImport';

export const sqliteNetworkImportConfigurationSchema = z.object({
  source: sqliteDatabaseSourceSchema.refine(source => 'family' in source || !source.filter?.group,
    '此传输入口只支持平铺的来源筛选'),
  target: sqliteImportDatabaseTargetSchema.omit({ taskId: true }),
  mapping: sqliteTableImportMappingSchema,
  conflict: z.object({ mode: sqliteImportConflictSelectionSchema.shape.mode, key: sqliteImportMatchKeySchema }).strict().optional(),
}).strict();

export type SqliteNetworkImportConfiguration = z.infer<typeof sqliteNetworkImportConfigurationSchema>;
export type SqliteNetworkImportProfileMutation = DataTransferProfileMutation<SqliteNetworkImportConfiguration>;

const schemas = dataTransferProfileSchemas(sqliteNetworkImportConfigurationSchema);
export const sqliteNetworkImportProfileSchema = schemas.profile;
export const sqliteNetworkImportProfileMutationSchema = schemas.mutation;
export const readSqliteNetworkImportProfiles = schemas.read;

/** 只从本次检查中恢复转换与写入方式。相同索引名也可能已有不同的列序或排序规则。 */
export function verifySqliteNetworkImportConfiguration(configuration: SqliteNetworkImportConfiguration, inspection: SqliteTableImportInspectOutput) {
  const { target, mapping, conflict } = configuration;
  if (target.connectionId !== inspection.target.connectionId || target.table !== inspection.target.table ||
      inspection.readOnly || !inspection.transferKinds) throw Error('当前 SQLite 表或来源与保存的传输方案不匹配');
  const columns = new Set(inspection.columns.filter(column => !column.generated).map(column => column.name));
  const kinds = new Map(inspection.sourceColumns.map((name, index) => [name, inspection.transferKinds![index]]));
  if (mapping.some(item => !columns.has(item.target) || kinds.get(item.source) !== (item.kind === 'jsonb' ? 'text' : item.kind)))
    throw Error('方案中的来源类型或目标字段已变化，请核对字段映射');
  const key = conflict && inspection.matchKeys?.find(candidate => candidate.id === conflict.key.id &&
    candidate.parts.length === conflict.key.parts.length && candidate.parts.every((part, index) => {
      const saved = conflict.key.parts[index];
      return part.name === saved.name && part.collation === saved.collation;
    }));
  if (conflict && !key) throw Error('方案中的匹配键已变化，请核对目标索引');
  buildSqliteTableImportPlan({ target: inspection.target, columns: inspection.columns, sourceColumns: inspection.sourceColumns,
    strict: inspection.strict, mapping, ...(conflict && key ? { conflict: { mode: conflict.mode, key,
      primaryColumns: inspection.columns.filter(column => column.primary).map(column => column.name) } } : {}) });
  return conflict && key ? { mode: conflict.mode, keyId: key.id } : undefined;
}
