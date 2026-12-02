import { schemaCompareBatchZh } from './schemaCompareBatch.zh-CN';

export const postgresStructureBatchZh = {
  ...schemaCompareBatchZh,
  title: 'PostgreSQL 多表结构比较',
  single: '返回单表比较',
  scope: '按两端可见的表目录配对。在单表详情重新比较后，可同步单表或将所选差异加入批次。',
  pairSame: '添加同名配对',
  directories: (source: number, target: number) => `来源 ${source} 张可见表 · 目标 ${target} 张可见表`,
  pairRemoved: (count: number) => `已移除 ${count} 对在目录中缺失的表`,
  stale: '目标可能已变化，请重新比较本批次。',
  batchSql: '批量同步 SQL', batchRisk: '所有目标表在同一事务提交。任一差异执行或回读失败时，整批回滚。',
  batchLoading: '正在锁定、核对并同步所选目标表…', planning: '正在核对所选差异与外键依赖…',
  stagedCount: (count: number) => `已选择 ${count} 项差异`,
  createMissing: '补建目标表',
  createMissingBatch: '批量补建目标表',
  createMissingFor: (name: string) => `补建目标表 ${name}`,
  created: (name: string) => `已补建 ${name}，可手动配对`,
  createdAndPaired: (name: string) => `已补建 ${name} 并加入配对`,
  createdBatch: (created: number, paired: number) => `已补建 ${created} 张目标表，已加入 ${paired} 对`,
  same: '结构一致',
  counts: (total: number, selectable: number) => `${total} 项差异 · ${selectable} 项可选择同步`,
  matchLimit: (count: number) => `显示前 ${count} 张表，可按名称缩小范围`,
};
