import { postgresStructureCompareZh as common } from '../../shared/postgresStructureCompare';

export const postgresViewCompareZh = {
  ...common, open: '比较视图', title: 'PostgreSQL 视图结构比较与同步', back: '返回表结构比较', view: '视图',
  direction: '同步方向为来源到目标。视图引用按原限定名在目标库解析。',
  stagedDirection: '统一预览会列出视图所用的表和视图配对。',
  mode: '目标方式', existing: '同步已有视图', create: '补建目标视图', schema: '目标 schema', viewName: '新视图名',
  noSchemas: '目标库中没有可建视图的 schema', noDiff: '两侧视图定义、备注和选项一致',
  definition: '视图定义', outputs: '输出列', options: '视图选项', comment: '视图备注',
  stage: '将视图加入同步清单', backToQueue: '返回同步清单',
  remember: '保留视图配对',
  actions: { create: '创建目标视图', definition: '同步视图定义', options: '同步视图选项', comment: '同步视图备注' },
};

export const postgresViewBatchZh = {
  ...postgresViewCompareZh,
  open: '批量补建视图', title: 'PostgreSQL 批量补建视图', back: '返回视图比较',
  direction: '按依赖顺序新建普通视图。整批在一个目标数据库事务中提交。',
  load: '读取来源视图及目标 schema', loading: '正在读取两端目录…',
  search: '搜索来源视图', available: '可选来源视图', add: '加入所选视图', remove: '移出',
  selectedCount: (count: number, limit: number) => `已选择 ${count} / ${limit} 个视图`,
  invalid: '请选择至少两个来源视图，并检查目标 schema 与名称是否有效、重复。',
  schemaFor: (source: string) => `${source} 的目标 schema`, nameFor: (source: string) => `${source} 的目标视图名`,
  preview: '预览整批视图', apply: '确认补建整批视图', confirmation: '输入准确的目标数据库名', dependencies: '同批依赖',
};
