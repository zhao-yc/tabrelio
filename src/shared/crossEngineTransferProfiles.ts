import type { z } from 'zod';
import { dataTransferProfileSchemas, type DataTransferProfileMutation } from './dataTransferProfiles';
import { crossEngineTransferSavedConfigurationSchema } from './postgresMysqlTransfer';

export const crossEngineTransferProfileConfigurationSchema = crossEngineTransferSavedConfigurationSchema;
const profiles = dataTransferProfileSchemas(crossEngineTransferProfileConfigurationSchema);
export const crossEngineTransferProfileMutationSchema = profiles.mutation;
export const crossEngineTransferProfileSchema = profiles.profile;
export const readCrossEngineTransferProfiles = profiles.read;
export type CrossEngineTransferProfileConfiguration = z.infer<typeof crossEngineTransferProfileConfigurationSchema>;
export type CrossEngineTransferProfileMutation = DataTransferProfileMutation<CrossEngineTransferProfileConfiguration>;
