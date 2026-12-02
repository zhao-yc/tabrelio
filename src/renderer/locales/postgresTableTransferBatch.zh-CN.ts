import { postgresTableTransferZh as common } from '../../shared/postgresTableTransfer';

export const postgresTableTransferBatchZh = {
  ...common,
  open: '批量传输', title: 'PostgreSQL 批量数据传输', back: '返回单表传输',
  createFromComparison: 'PostgreSQL 批量补建目标表', inheritParents: '外键会引用同批补建的父表，或多表比较中已配对的目标父表。',
  load: '读取两端目录', loading: '正在核对两端目录…',
  modes: { 'create-data': common.createData, 'create-structure': common.createStructure, append: common.append,
    merge: common.merge, 'update-existing': common.updateExisting, 'skip-existing': common.skipExisting, replace: common.replace },
  search: '搜索来源表', tables: '可选来源表', add: '加入所选表', remove: '移出',
  addMatches: '加入当前筛选的表',
  entryLimit: (count: number, limit: number) => `已选 ${count} / ${limit} 张表`,
  minimum: '至少选择两张来源表。', invalid: '请检查目标配对、字段映射和筛选。目标表不得重复。',
  schemaFor: (source: string) => `${source} 的目标 schema`, nameFor: (source: string) => `${source} 的新表名`,
  targetTable: '已有目标表', targetFor: (source: string) => `${source} 的已有目标表`, noTargetTables: '目标库没有可读取的普通表',
  moveUp: '上移', moveDown: '下移', moveUpFor: (source: string) => `上移 ${source}`, moveDownFor: (source: string) => `下移 ${source}`,
  writeOrder: '按清单从上到下写入。涉及外键时，可将被引用表移到引用表之前。',
  replaceOrder: '按清单从下到上删除，再从上到下写入。涉及外键时，将被引用表移到引用表之前。',
  confirm: '输入准确的目标数据库名', apply: '确认新建整批目标表', applyBatchWrite: '确认写入整批目标表', applyBatchReplace: '确认替换整批目标数据',
  rows: (count: number) => `${count} 行`,
  atomic: '整批在同一个目标事务中执行。两端可位于不同数据库或实例。',
} as const;
