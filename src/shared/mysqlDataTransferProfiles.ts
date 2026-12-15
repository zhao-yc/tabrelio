import { dataTransferProfileLimits, dataTransferProfileReadSchema, dataTransferProfileSchemas, type DataTransferProfileMutation,
  type DataTransferProfileSummary, type StoredDataTransferProfile } from './dataTransferProfiles';
import { mysqlDataTransferConfigurationSchema, type MysqlDataTransferConfiguration } from './mysqlDataTransfer';

const profiles = dataTransferProfileSchemas(mysqlDataTransferConfigurationSchema.refine(item => item.content !== 'syncViews'));
export const mysqlDataTransferProfileLimits = dataTransferProfileLimits;
export const mysqlDataTransferProfileReadSchema = dataTransferProfileReadSchema;
export const mysqlDataTransferProfileMutationSchema = profiles.mutation;
export const mysqlDataTransferProfileSchema = profiles.profile;
export const readMysqlDataTransferProfiles = profiles.read;
export type MysqlDataTransferProfileSummary = DataTransferProfileSummary;
export type MysqlDataTransferProfileMutation = DataTransferProfileMutation<MysqlDataTransferConfiguration>;
export type StoredMysqlDataTransferProfile = StoredDataTransferProfile<MysqlDataTransferConfiguration>;
