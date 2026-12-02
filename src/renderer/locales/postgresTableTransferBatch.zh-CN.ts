import { postgresTableTransferZh as common } from '../../shared/postgresTableTransfer';

export const postgresTableTransferBatchZh = {
  ...common,
  open: '批量新建表', title: 'PostgreSQL 批量新建传输', back: '返回单表传输',
  load: '读取来源表与目标 schema', loading: '正在核对两端目录…',
  search: '搜索来源表', tables: '可选来源表', add: '加入所选表', remove: '移出',
  entryLimit: (count: number, limit: number) => `已选 ${count} / ${limit} 张表`,
  minimum: '至少选择两张来源表。', invalid: '请检查目标 schema、表名和筛选，并确保目标表名不重复。',
  schemaFor: (source: string) => `${source} 的目标 schema`, nameFor: (source: string) => `${source} 的新表名`,
  confirm: '输入准确的目标数据库名', apply: '确认新建整批目标表',
  rows: (count: number) => `${count} 行`,
  atomic: '整批在同一个目标事务中执行。两端可位于不同数据库或实例。',
} as const;
