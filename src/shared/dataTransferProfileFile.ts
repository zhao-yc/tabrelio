import { z } from 'zod';
import { crossEngineTransferProfileSchema } from './crossEngineTransferProfiles';
import { dataTransferProfileReadSchema } from './dataTransferProfiles';
import { mysqlDataTransferProfileSchema } from './mysqlDataTransferProfiles';
import { postgresBatchDataTransferProfileSchema, postgresDataTransferProfileSchema } from './postgresDataTransferProfiles';
import { sqliteDataTransferProfileSchema } from './sqliteDataTransferProfiles';
import { sqliteNetworkImportProfileSchema } from './sqliteNetworkImportProfiles';
import { sqliteOutboundTransferProfileSchema } from './sqliteOutboundTransferProfiles';
import { profileFileConnectionNamesSchema, profileFileSlots, type ProfileFileEnd } from './profileFile';

export const transferProfileKindSchema = z.enum(['mysql', 'postgres', 'postgres_batch', 'cross_engine', 'sqlite', 'sqlite_network', 'sqlite_outbound']);
export type TransferProfileKind = z.infer<typeof transferProfileKindSchema>;
export const transferProfileFileIdentity = { format: 'tabrelio-data-transfer-profile', version: 1 } as const;
const envelope = { format: z.literal(transferProfileFileIdentity.format), version: z.literal(transferProfileFileIdentity.version),
  connectionNames: profileFileConnectionNamesSchema };
const documentSchema = z.discriminatedUnion('kind', [
  z.object({ ...envelope, kind: z.literal('mysql'), profile: mysqlDataTransferProfileSchema }).strict(),
  z.object({ ...envelope, kind: z.literal('postgres'), profile: postgresDataTransferProfileSchema }).strict(),
  z.object({ ...envelope, kind: z.literal('postgres_batch'), profile: postgresBatchDataTransferProfileSchema }).strict(),
  z.object({ ...envelope, kind: z.literal('cross_engine'), profile: crossEngineTransferProfileSchema }).strict(),
  z.object({ ...envelope, kind: z.literal('sqlite'), profile: sqliteDataTransferProfileSchema }).strict(),
  z.object({ ...envelope, kind: z.literal('sqlite_network'), profile: sqliteNetworkImportProfileSchema }).strict(),
  z.object({ ...envelope, kind: z.literal('sqlite_outbound'), profile: sqliteOutboundTransferProfileSchema }).strict(),
]);
export const transferProfileFileSchema = documentSchema.refine(document =>
  transferProfileConnectionIds(document.profile.configuration).every((id, index) => id === profileFileSlots[index]));
export type TransferProfileFile = z.infer<typeof documentSchema>;
export type TransferProfileConfiguration = TransferProfileFile['profile']['configuration'];

export function transferProfileConnectionIds(configuration: TransferProfileConfiguration): [string, string] {
  return 'copy' in configuration ? [configuration.copy.sourceConnectionId, configuration.targetConnectionId] :
    [configuration.source.connectionId, configuration.target.connectionId];
}

/** 仅替换两端连接，库表名称、映射、筛选及写入方式仍沿用保存的配置。 */
export function bindTransferProfileFile(configuration: TransferProfileConfiguration, ids: readonly [string, string]) {
  const [sourceId, targetId] = ids;
  return 'copy' in configuration ? { ...configuration, copy: { ...configuration.copy, sourceConnectionId: sourceId }, targetConnectionId: targetId } :
    { ...configuration, source: { ...configuration.source, connectionId: sourceId }, target: { ...configuration.target, connectionId: targetId } };
}

export const transferProfileFileExportSchema = dataTransferProfileReadSchema.extend({ kind: transferProfileKindSchema }).strict();
export const transferProfileFileInspectSchema = z.object({ kind: transferProfileKindSchema }).strict();

export const transferProfileFileZh = {
  export: '另存传输方案文件', import: '导入传输方案文件', defaultName: '传输方案.json',
  exported: (name: string) => '已另存传输方案 ' + name,
  imported: (name: string) => '已导入传输方案 ' + name,
  review: '绑定方案中的连接', source: '本机来源连接', target: '本机目标连接',
  choose: '请选择已保存的连接', name: '导入后的方案名称', save: '保存为本机方案', cancel: '取消导入',
  hint: '方案沿用文件中的库表名、筛选及写入方式。选择本机的两端连接，保存后可从方案列表载入并重新预览。',
};

export function transferProfileFileEnds(document: TransferProfileFile): [ProfileFileEnd, ProfileFileEnd] {
  if (document.kind === 'sqlite_outbound') {
    const { source, target, dialect } = document.profile.configuration;
    const [left, right] = document.connectionNames;
    return [{ name: left, location: source.database + '.' + source.table, dialect: 'sqlite' },
      { name: right, location: target.database + '.' + target.table, dialect }];
  }
  if (document.kind === 'sqlite_network') {
    const { source, target } = document.profile.configuration;
    const [left, right] = document.connectionNames;
    return [{ name: left, location: source.database + '.' + source.table, dialect: 'family' in source ? 'mysql' : 'postgresql' },
      { name: right, location: target.database + '.' + target.table, dialect: 'sqlite' }];
  }
  const { kind, profile: { configuration }, connectionNames: [left, right] } = document;
  if ('copy' in configuration) return [{ name: left, location: 'main', dialect: 'sqlite' }, { name: right, location: 'main', dialect: 'sqlite' }];
  const reverse = 'direction' in configuration;
  const sourceDialect = kind === 'mysql' || reverse ? 'mysql' : 'postgresql';
  const targetDialect = kind === 'mysql' || kind === 'cross_engine' && !reverse ? 'mysql' : 'postgresql';
  const location = (end: { database: string; table?: string }) => end.table ? end.database + '.' + end.table : end.database;
  return [{ name: left, location: location(configuration.source), dialect: sourceDialect },
    { name: right, location: location(configuration.target), dialect: targetDialect }];
}
