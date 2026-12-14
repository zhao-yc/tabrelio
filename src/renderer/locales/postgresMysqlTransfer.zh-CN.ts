export const postgresMysqlTransferZh = {
  source: 'PostgreSQL 来源', target: 'MySQL／MariaDB 目标', add: '添加表配对', slots: '已选表配对',
  mysqlSource: 'MySQL／MariaDB 来源', postgresTarget: 'PostgreSQL 目标', direction: '传输方向',
  table: '表配对', sourceField: '来源字段', targetField: '目标字段', skip: '跳过', remove: '移除',
  filter: '筛选来源记录', preview: '预览追加', apply: '确认追加',
  working: '正在处理', cancel: '取消任务', close: '关闭', rows: '追加行数', defaults: '由目标填充的字段',
  previewTitle: '追加预览', committed: '已提交', totalRows: (count: number) => `共追加 ${count} 条记录`,
  keepExisting: '记录将追加到现有 InnoDB 表。目标保留原有记录，任一表写入或回读失败时整批回滚。',
  postgresExisting: '记录将追加到现有 PostgreSQL 表。任一表写入、回读或约束校验失败时整批回滚。',
  invalid: '请选择有效的来源和目标，并为每张表映射至少一个字段。',
  needPreview: '预览已过期，请重新预览后确认。',
} as const;
