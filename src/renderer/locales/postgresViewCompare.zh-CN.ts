import { postgresStructureCompareZh as common } from '../../shared/postgresStructureCompare';

export const postgresViewCompareZh = {
  ...common, open: '比较视图', title: 'PostgreSQL 视图结构比较与同步', back: '返回表结构比较', view: '视图',
  direction: '同步方向为来源到目标。视图引用按原限定名在目标库解析。',
  mode: '目标方式', existing: '同步已有视图', create: '补建目标视图', schema: '目标 schema', viewName: '新视图名',
  noSchemas: '目标库中没有可建视图的 schema', noDiff: '两侧视图定义、备注和选项一致',
  definition: '视图定义', outputs: '输出列', options: '视图选项', comment: '视图备注',
  actions: { create: '创建目标视图', definition: '同步视图定义', options: '同步视图选项', comment: '同步视图备注' },
};
