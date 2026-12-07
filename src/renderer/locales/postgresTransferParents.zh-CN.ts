export const postgresTransferParentsZh = {
  title: '配对外键父表',
  hint: '仅配对本次未复制的父表。目标父表需要有与来源外键引用字段同名的唯一键。',
  search: '按 schema 或表名查找目标',
  load: '读取外键父表',
  loading: '正在读取来源外键和目标表',
  empty: '所选来源表没有批次外的外键父表。',
  truncated: '目标目录仅显示首批候选，请缩小搜索范围。',
  noTargets: '未找到允许引用的目标表。',
  original: '沿用来源限定名',
  targetFor: (source: string) => '目标外键父表 ' + source,
} as const;
