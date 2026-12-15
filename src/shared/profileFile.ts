import { z } from 'zod';
import type { ConnectionProfile } from './contracts';

// 文件用固定位置标记替代真实连接 ID。导入时逐一绑定本机已保存的连接。
export const profileFileSlots = ['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002'] as const;
export const profileFileConnectionNamesSchema = z.tuple([z.string().min(1).max(256), z.string().min(1).max(256)]);
export const profileFileReleaseSchema = z.object({ token: z.uuid() }).strict();
const connectionId = z.string().min(1).max(200);
export const profileFileApplySchema = profileFileReleaseSchema.extend({
  name: z.string().trim().min(1).max(80).refine(value => !/\p{Cc}/u.test(value)), sourceId: connectionId, targetId: connectionId,
}).strict();
export type ProfileFileApply = z.infer<typeof profileFileApplySchema>;

export interface ProfileFileSelection { name: string; revision: string; }
export interface ProfileFileEnd { name: string; location: string; dialect: ConnectionProfile['dialect']; }
export interface ProfileFilePreview {
  token: string;
  name: string;
  source: ProfileFileEnd;
  target: ProfileFileEnd;
}
export interface ProfileFileImport { name: string; profiles: ProfileFileSelection[]; }
