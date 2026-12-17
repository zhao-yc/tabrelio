import { z } from 'zod';
import { dataTransferProfileSchemas, type DataTransferProfileMutation } from './dataTransferProfiles';
import { sqliteImportDatabaseTargetSchema } from './postgresSqliteTransfer';
import { sqliteDatabaseSourceSchema, type SqliteDatabaseSource } from './sqliteTableCreate';
import { dataCompareMappingLimit, dataFieldMappingSchema } from './dataCompareMapping';
import { isPostgresTableFiltered, type PostgresAdvancedTableFilter } from './postgresTable';
import type { MysqlSqliteSource } from './mysqlSqliteTransfer';
import type { PostgresSqliteSource } from './postgresSqliteTransfer';
import { buildSqliteTableImportPlan, sqliteImportConflictSelectionSchema, sqliteImportMatchKeySchema,
  sqliteTableImportMappingSchema, type SqliteTableImportInspectOutput } from './sqliteTableImport';

const networkImportEndpoints = {
  source: sqliteDatabaseSourceSchema,
  target: sqliteImportDatabaseTargetSchema.omit({ taskId: true }),
};
export const sqliteNetworkImportConfigurationSchema = z.object({
  ...networkImportEndpoints,
  mapping: sqliteTableImportMappingSchema,
  conflict: z.object({ mode: sqliteImportConflictSelectionSchema.shape.mode, key: sqliteImportMatchKeySchema }).strict().optional(),
}).strict();

const draftMapping = z.array(dataFieldMappingSchema.element.omit({ key: true })).min(1).max(dataCompareMappingLimit)
  .refine(items => new Set(items.map(item => item.source)).size === items.length &&
    new Set(items.map(item => item.target)).size === items.length, '同一字段不能重复配对');
export const sqliteNetworkImportDraftSchema = z.object({ ...networkImportEndpoints, mapping: draftMapping }).strict();
export type SqliteNetworkImportDraft = z.infer<typeof sqliteNetworkImportDraftSchema>;

/** 转换筛选合同只换字段名，分组与启停状态沿用原查询语义。 */
export function sqliteNetworkSourceFilter(source?: SqliteDatabaseSource): PostgresAdvancedTableFilter | undefined {
  const filter = source?.filter;
  return filter && ('filters' in filter ? { rules: filter.filters, mode: filter.filterMode, group: filter.group } : filter);
}

export function sqliteNetworkSourceWithFilter(endpoint: Omit<MysqlSqliteSource, 'filter'> | Omit<PostgresSqliteSource, 'filter'>,
  filter?: PostgresAdvancedTableFilter): SqliteDatabaseSource {
  const { connectionId, database, table } = endpoint, scope = { connectionId, database, table };
  const active = filter && isPostgresTableFiltered(filter) ? filter : undefined;
  return 'family' in endpoint ? { ...scope, family: 'mysql', ...(active ? { filter: {
    table, filters: active.rules, filterMode: active.mode, group: active.group,
  } } : {}) } : { ...scope, ...(active ? { filter: active } : {}) };
}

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
