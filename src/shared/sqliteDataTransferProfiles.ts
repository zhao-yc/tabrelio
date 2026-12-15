import { dataTransferProfileSchemas, type DataTransferProfileMutation } from './dataTransferProfiles';
import { sqliteTableTransferConfigurationSchema, type SqliteTableTransferConfiguration } from './sqliteTableCreate';

const profiles = dataTransferProfileSchemas(sqliteTableTransferConfigurationSchema);
export const sqliteDataTransferProfileMutationSchema = profiles.mutation;
export const sqliteDataTransferProfileSchema = profiles.profile;
export const readSqliteDataTransferProfiles = profiles.read;
export type SqliteDataTransferProfileMutation = DataTransferProfileMutation<SqliteTableTransferConfiguration>;
