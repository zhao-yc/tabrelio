/** 字段任务与回执只显示最小DDL事实，不保留列名、默认值、SQL或路径。 */
export const sqliteColumnsTaskTitles = { inspect: 'SQLite字段目录检查', preview: 'SQLite字段修改预览', apply: 'SQLite字段事务' } as const;
export const sqliteColumnsFactZh = {
  title: 'SQLite 字段事务回执', operation: '操作编号', target: '准确目标', requested: '请求的 DDL 语句数', completed: '已处理的 DDL 语句数（不是已提交数）',
  combinedTitle: 'SQLite 字段与索引事务回执', plannedIndexes: '计划中的索引', indexCounts: (added: number, removed: number) => `创建 ${added} 个，删除 ${removed} 个`,
  structureTitle: 'SQLite 结构同步事务回执', plannedTriggers: '计划中的触发器',
  createdTables: '计划补建的表', createdViews: '计划补建的视图',
  triggerActions: { create: '新增', replace: '替换', drop: '删除' },
  phases: { 'not-sent': 'DDL 尚未发送', writing: '事务内处理 DDL，尚未提交', 'commit-pending': '等待 COMMIT 确认', committed: 'COMMIT 已确认', 'rolled-back': 'ROLLBACK 已确认，整组回滚', unknown: '结果未知，禁止重复提交' },
} as const;
