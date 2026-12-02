import { z } from 'zod';
import { postgresTableTargetSchema } from './postgresTable';

const endpoint = postgresTableTargetSchema.omit({ tabId: true });
const pair = z.object({ source: endpoint, target: endpoint, taskId: z.uuid() });
const distinct = ({ source, target }: z.infer<typeof pair>) =>
  source.connectionId !== target.connectionId || source.database !== target.database || source.table !== target.table;

export const postgresTableTransferPreviewSchema = pair.strict().refine(distinct, '请选择不同的来源和目标表');
export const postgresTableTransferApplySchema = pair.extend({ token: z.uuid(), confirmation: z.string().min(1).max(1024) })
  .strict().refine(distinct, '请选择不同的来源和目标表');
export type PostgresTableTransferInput = z.infer<typeof postgresTableTransferPreviewSchema>;
export type PostgresTableTransferApplyInput = z.infer<typeof postgresTableTransferApplySchema>;
export type PostgresTableTransferEndpoint = z.infer<typeof endpoint>;
export interface PostgresTableTransferPreview {
  token: string;
  columns: { name: string; type: string; generated: boolean }[];
  rows: number;
  confirmation: string;
  sql: string;
}
export const postgresTableTransferLimits = { rows: 100_000, bytes: 256 * 1024 * 1024, lifetimeMs: 5 * 60_000, timeoutMs: 180_000 };
export const postgresTableTransferZh = {
  title: 'PostgreSQL 数据传输', source: '来源', target: '目标',
  scope: '按同名字段将来源整表追加到已有目标表。目标多出的字段使用其默认规则，实际数据取自执行时的来源快照。',
  preview: '预览传输', apply: '确认追加', confirm: '输入准确的目标名',
  busy: '正在核对或传输 PostgreSQL 数据', cancel: '取消传输', close: '关闭',
  sql: '查看追加语句', rows: (count: number) => `将追加 ${count} 行`,
  field: '字段', type: '类型', readback: '目标生成并核对',
  unknown: '未取得完整回执，请先核对目标数据。',
} as const;
