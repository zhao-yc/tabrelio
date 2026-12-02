import { schemaCompareBatchZh } from './schemaCompareBatch.zh-CN';

export const postgresStructureBatchZh = {
  ...schemaCompareBatchZh,
  title: 'PostgreSQL 多表结构比较',
  single: '返回单表比较',
  scope: '按两端可见的表目录配对。需要同步时，在单表详情重新比较并预览所选差异。',
  pairSame: '添加同名配对',
  directories: (source: number, target: number) => `来源 ${source} 张可见表 · 目标 ${target} 张可见表`,
  pairRemoved: (count: number) => `已移除 ${count} 对在目录中缺失的表`,
  stale: '目标可能已变化，请重新比较本批次。',
  same: '结构一致',
  counts: (total: number, selectable: number) => `${total} 项差异 · ${selectable} 项可选择同步`,
  matchLimit: (count: number) => `显示前 ${count} 张表，可按名称缩小范围`,
};
