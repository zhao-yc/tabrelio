import { dataTransferProfileSchemas, type DataTransferProfileMutation } from './dataTransferProfiles';
import { postgresTableTransferBatchConfigurationSchema, postgresTableTransferConfigurationSchema,
  type PostgresTableTransferBatchConfiguration, type PostgresTableTransferConfiguration } from './postgresTableTransfer';

// 传输对话框使用平面条件列表，载入时不能丢失已保存条件的组合语义。
const profiles = dataTransferProfileSchemas(postgresTableTransferConfigurationSchema.refine(value =>
  !value.sourceFilter?.group && (value.replacement?.scope !== 'filtered' || !value.replacement.filter.group),
  '传输方案仅支持“全部”或“任一”条件组合'));
export const postgresDataTransferProfileMutationSchema = profiles.mutation;
export const postgresDataTransferProfileSchema = profiles.profile;
export const readPostgresDataTransferProfiles = profiles.read;
export type PostgresDataTransferProfileMutation = DataTransferProfileMutation<PostgresTableTransferConfiguration>;

const batchProfiles = dataTransferProfileSchemas(postgresTableTransferBatchConfigurationSchema.refine(value =>
  value.tables.every(table => !table.sourceFilter?.group && (table.replacement?.scope !== 'filtered' || !table.replacement.filter.group)),
  '批量传输方案仅支持“全部”或“任一”条件组合'));
export const postgresBatchDataTransferProfileMutationSchema = batchProfiles.mutation;
export const postgresBatchDataTransferProfileSchema = batchProfiles.profile;
export const readPostgresBatchDataTransferProfiles = batchProfiles.read;
export type PostgresBatchDataTransferProfileMutation = DataTransferProfileMutation<PostgresTableTransferBatchConfiguration>;
