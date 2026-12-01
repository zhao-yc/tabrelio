import { z } from 'zod';
import { mysqlDataTransferConfigurationSchema } from './mysqlDataTransfer';

export const mysqlDataTransferProfileLimits = { count: 32, name: 80, bytes: 2 * 1024 * 1024 };
const name = z.string().trim().min(1).max(mysqlDataTransferProfileLimits.name).refine(value => !/\p{Cc}/u.test(value));
const revision = z.uuid();
const selection = z.object({ name, revision }).strict();
const profile = z.object({ name, configuration: mysqlDataTransferConfigurationSchema.refine(item => item.content !== 'syncViews') }).strict();
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const stored = profile.extend({ revision, bindings: z.tuple([digest, digest]) });

export const mysqlDataTransferProfileReadSchema = z.object({ selected: selection }).strict();
export const mysqlDataTransferProfileMutationSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('add'), profile }).strict(),
  mysqlDataTransferProfileReadSchema.extend({ kind: z.literal('update'), profile }).strict(),
  mysqlDataTransferProfileReadSchema.extend({ kind: z.literal('delete') }).strict(),
]);
export type MysqlDataTransferProfileSummary = z.infer<typeof selection>;
export type MysqlDataTransferProfileMutation = z.infer<typeof mysqlDataTransferProfileMutationSchema>;
export type StoredMysqlDataTransferProfile = z.infer<typeof stored>;

/** 仅存配置与公开连接摘要，拒绝损坏或未知版本，避免保存时覆盖原文件。 */
export function readMysqlDataTransferProfiles(data: string): StoredMysqlDataTransferProfile[] {
  if (new TextEncoder().encode(data).length > mysqlDataTransferProfileLimits.bytes) throw Error('传输方案总大小不能超过 2 MiB');
  const { profiles } = z.object({ version: z.literal(1), profiles: z.array(stored).max(mysqlDataTransferProfileLimits.count) }).strict().parse(JSON.parse(data));
  if (new Set(profiles.map(item => item.name)).size !== profiles.length) throw Error('传输方案存在重名');
  return profiles;
}
