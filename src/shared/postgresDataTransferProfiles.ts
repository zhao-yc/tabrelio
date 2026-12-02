import { dataTransferProfileSchemas, type DataTransferProfileMutation } from './dataTransferProfiles';
import { postgresTableTransferConfigurationSchema, type PostgresTableTransferConfiguration } from './postgresTableTransfer';

// 传输对话框使用平面条件列表，载入时不能丢失已保存条件的组合语义。
const profiles = dataTransferProfileSchemas(postgresTableTransferConfigurationSchema.refine(value =>
  !value.sourceFilter?.group && (value.replacement?.scope !== 'filtered' || !value.replacement.filter.group),
  '传输方案仅支持“全部”或“任一”条件组合'));
export const postgresDataTransferProfileMutationSchema = profiles.mutation;
export const readPostgresDataTransferProfiles = profiles.read;
export type PostgresDataTransferProfileMutation = DataTransferProfileMutation<PostgresTableTransferConfiguration>;
