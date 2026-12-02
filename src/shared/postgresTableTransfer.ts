import { z } from 'zod';
import { postgresTableTargetSchema } from './postgresTable';
import { dataFieldMappingSchema } from './dataCompareMapping';
import type { FileImportConflictCounts } from './fileImportConflict';

const endpoint = postgresTableTargetSchema.omit({ tabId: true });
const mode = z.enum(['append', 'merge']);
const pair = z.object({ source: endpoint, target: endpoint, taskId: z.uuid(), mode: mode.optional(), mapping: dataFieldMappingSchema.optional() });
const distinct = ({ source, target }: z.infer<typeof pair>) =>
  source.connectionId !== target.connectionId || source.database !== target.database || source.table !== target.table;
const validKeys = (input: z.infer<typeof pair>) => input.mode === 'merge' || !input.mapping?.some(field => field.key);

export const postgresTableTransferPreviewSchema = pair.strict().refine(distinct, '请选择不同的来源和目标表')
  .refine(validKeys, '匹配键仅用于按键合并');
export const postgresTableTransferApplySchema = pair.extend({ token: z.uuid(), confirmation: z.string().min(1).max(1024) })
  .strict().refine(distinct, '请选择不同的来源和目标表').refine(validKeys, '匹配键仅用于按键合并');
export type PostgresTableTransferMode = z.infer<typeof mode>;
export type PostgresTableTransferInput = z.infer<typeof postgresTableTransferPreviewSchema>;
export type PostgresTableTransferApplyInput = z.infer<typeof postgresTableTransferApplySchema>;
export type PostgresTableTransferEndpoint = z.infer<typeof endpoint>;
export interface PostgresTableTransferPreview {
  token: string;
  columns: { name: string; source: string; type: string; generated: boolean }[];
  rows: number;
  confirmation: string;
  sql: string;
  merge?: { key: string; columns: string[]; counts: FileImportConflictCounts };
}
export const postgresTableTransferLimits = { rows: 100_000, bytes: 256 * 1024 * 1024, lifetimeMs: 5 * 60_000, timeoutMs: 180_000 };
export const postgresTableTransferZh = {
  title: 'PostgreSQL 数据传输', source: '来源', target: '目标',
  scope: '将来源数据写入已有目标表。实际数据取自执行时的来源快照。',
  mode: '传输方式', append: '追加到已有表', merge: '按键合并',
  mapping: '字段映射', resetMapping: '恢复默认映射',
  mappingHint: '默认按同名字段配对。添加配对后仅传输列出的字段。',
  keyHint: '合并默认按目标主键匹配，也可标记目标完整的非空唯一键。',
  preview: '预览传输', apply: '确认追加', applyMerge: '确认合并', confirm: '输入准确的目标名',
  busy: '正在核对或传输 PostgreSQL 数据', cancel: '取消传输', close: '关闭',
  sql: '查看写入语句', rows: (count: number) => `将追加 ${count} 行`,
  matchKey: '匹配键',
  counts: (value: FileImportConflictCounts) => `新增 ${value.inserted} 行 · 更新 ${value.matchedUpdates} 行 · 保留已有 ${value.skippedExisting} 行`,
  field: '字段', type: '类型', readback: '目标生成并核对',
  unknown: '未取得完整回执，请先核对目标数据。',
} as const;
