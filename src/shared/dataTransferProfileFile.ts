import { z } from 'zod';
import { crossEngineTransferProfileSchema } from './crossEngineTransferProfiles';
import { dataTransferProfileNameSchema, dataTransferProfileReadSchema, type DataTransferProfileSummary } from './dataTransferProfiles';
import { mysqlDataTransferProfileSchema } from './mysqlDataTransferProfiles';
import { postgresBatchDataTransferProfileSchema, postgresDataTransferProfileSchema } from './postgresDataTransferProfiles';
import { sqliteDataTransferProfileSchema } from './sqliteDataTransferProfiles';
import type { ConnectionProfile } from './contracts';

export const transferProfileKindSchema = z.enum(['mysql', 'postgres', 'postgres_batch', 'cross_engine', 'sqlite']);
export type TransferProfileKind = z.infer<typeof transferProfileKindSchema>;
export const transferProfileFileIdentity = { format: 'tabrelio-data-transfer-profile', version: 1 } as const;
// 两个位置使用固定代号，文件不引用原机连接 ID。导入时必须全部重新绑定。
export const transferProfileFileSlots = ['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002'] as const;
const connectionLabel = z.string().min(1).max(256);
const envelope = { format: z.literal(transferProfileFileIdentity.format), version: z.literal(transferProfileFileIdentity.version),
  connectionNames: z.tuple([connectionLabel, connectionLabel]) };
const documentSchema = z.discriminatedUnion('kind', [
  z.object({ ...envelope, kind: z.literal('mysql'), profile: mysqlDataTransferProfileSchema }).strict(),
  z.object({ ...envelope, kind: z.literal('postgres'), profile: postgresDataTransferProfileSchema }).strict(),
  z.object({ ...envelope, kind: z.literal('postgres_batch'), profile: postgresBatchDataTransferProfileSchema }).strict(),
  z.object({ ...envelope, kind: z.literal('cross_engine'), profile: crossEngineTransferProfileSchema }).strict(),
  z.object({ ...envelope, kind: z.literal('sqlite'), profile: sqliteDataTransferProfileSchema }).strict(),
]);
export const transferProfileFileSchema = documentSchema.refine(document =>
  transferProfileConnectionIds(document.profile.configuration).every((id, index) => id === transferProfileFileSlots[index]));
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

export interface TransferProfileFileEnd { name: string; location: string; dialect: ConnectionProfile['dialect']; }
export interface TransferProfileFilePreview {
  token: string;
  name: string;
  source: TransferProfileFileEnd;
  target: TransferProfileFileEnd;
}
export interface TransferProfileFileImport { name: string; profiles: DataTransferProfileSummary[]; }
export const transferProfileFileExportSchema = dataTransferProfileReadSchema.extend({ kind: transferProfileKindSchema }).strict();
export const transferProfileFileInspectSchema = z.object({ kind: transferProfileKindSchema }).strict();
export const transferProfileFileReleaseSchema = z.object({ token: z.uuid() }).strict();
const connectionId = z.string().min(1).max(200);
export const transferProfileFileApplySchema = transferProfileFileReleaseSchema.extend({
  name: dataTransferProfileNameSchema, sourceId: connectionId, targetId: connectionId,
}).strict();

export const transferProfileFileZh = {
  export: '另存传输方案文件', import: '导入传输方案文件', defaultName: '传输方案.json',
  exported: (name: string) => '已另存传输方案 ' + name,
  imported: (name: string) => '已导入传输方案 ' + name,
  review: '绑定方案中的连接', source: '本机来源连接', target: '本机目标连接',
  choose: '请选择已保存的连接', name: '导入后的方案名称', save: '保存为本机方案', cancel: '取消导入',
  hint: '方案沿用文件中的库表名、筛选及写入方式。选择本机的两端连接，保存后可从方案列表载入并重新预览。',
};

export function transferProfileFileEnds(document: TransferProfileFile): [TransferProfileFileEnd, TransferProfileFileEnd] {
  const { kind, profile: { configuration }, connectionNames: [left, right] } = document;
  if ('copy' in configuration) return [{ name: left, location: 'main', dialect: 'sqlite' }, { name: right, location: 'main', dialect: 'sqlite' }];
  const reverse = 'direction' in configuration;
  const sourceDialect = kind === 'mysql' || reverse ? 'mysql' : 'postgresql';
  const targetDialect = kind === 'mysql' || kind === 'cross_engine' && !reverse ? 'mysql' : 'postgresql';
  const location = (end: { database: string; table?: string }) => end.table ? end.database + '.' + end.table : end.database;
  return [{ name: left, location: location(configuration.source), dialect: sourceDialect },
    { name: right, location: location(configuration.target), dialect: targetDialect }];
}
