import type { z } from 'zod';
import { dataTransferProfileSchemas, type DataTransferProfileMutation } from './dataTransferProfiles';
import { crossEngineTransferSavedConfigurationSchema } from './postgresMysqlTransfer';

// 跨引擎对话框只编辑平铺条件。方案载入不得改写嵌套条件的语义。
export const crossEngineTransferProfileConfigurationSchema = crossEngineTransferSavedConfigurationSchema.refine(value =>
  value.tables.every(table => !table.filter?.group && !table.compareTargetFilter?.group && !table.compareSourceFilter?.group &&
    (table.replacement?.scope !== 'filtered' || !table.replacement.filter.group)),
  '跨库传输方案仅支持“全部”或“任一”条件组合');
const profiles = dataTransferProfileSchemas(crossEngineTransferProfileConfigurationSchema);
export const crossEngineTransferProfileMutationSchema = profiles.mutation;
export const crossEngineTransferProfileSchema = profiles.profile;
export const readCrossEngineTransferProfiles = profiles.read;
export type CrossEngineTransferProfileConfiguration = z.infer<typeof crossEngineTransferProfileConfigurationSchema>;
export type CrossEngineTransferProfileMutation = DataTransferProfileMutation<CrossEngineTransferProfileConfiguration>;
