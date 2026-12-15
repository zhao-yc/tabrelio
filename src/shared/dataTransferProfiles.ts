import { z } from 'zod';

export const dataTransferProfileLimits = { count: 32, name: 80, bytes: 2 * 1024 * 1024 };
export const dataTransferProfileNameSchema = z.string().trim().min(1).max(dataTransferProfileLimits.name).refine(value => !/\p{Cc}/u.test(value));
const name = dataTransferProfileNameSchema;
const revision = z.uuid();
const selection = z.object({ name, revision }).strict();
const digest = z.string().regex(/^[a-f0-9]{64}$/);

export type DataTransferProfileSummary = z.infer<typeof selection>;
type Profile<Configuration> = { name: string; configuration: Configuration };
export type StoredDataTransferProfile<Configuration> = Profile<Configuration> & DataTransferProfileSummary & { bindings: [string, string] };
export type DataTransferProfileMutation<Configuration> =
  | { kind: 'add'; profile: Profile<Configuration> }
  | { kind: 'update'; selected: DataTransferProfileSummary; profile: Profile<Configuration> }
  | { kind: 'delete'; selected: DataTransferProfileSummary };

export const dataTransferProfileReadSchema = z.object({ selected: selection }).strict();

/** 方案文件保存配置和连接路由摘要。数据库各自验证配置，损坏或未知版本禁止覆盖。 */
export function dataTransferProfileSchemas<Configuration>(configuration: z.ZodType<Configuration>) {
  const profile = z.object({ name, configuration }).strict();
  const stored = profile.extend({ revision, bindings: z.tuple([digest, digest]) });
  const document = z.object({ version: z.literal(1), profiles: z.array(stored).max(dataTransferProfileLimits.count) }).strict();
  const mutation = z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('add'), profile }).strict(),
    dataTransferProfileReadSchema.extend({ kind: z.literal('update'), profile }).strict(),
    dataTransferProfileReadSchema.extend({ kind: z.literal('delete') }).strict(),
  ]);
  return {
    profile,
    mutation,
    read(data: string): StoredDataTransferProfile<Configuration>[] {
      if (new TextEncoder().encode(data).length > dataTransferProfileLimits.bytes) throw Error('传输方案总大小不能超过 2 MiB');
      const { profiles } = document.parse(JSON.parse(data));
      if (new Set(profiles.map(item => item.name)).size !== profiles.length) throw Error('传输方案存在重名');
      return profiles;
    },
  };
}
