import { sqliteTableEditLimits } from '../../shared/sqliteTableEdit';

export const sqliteFilteredUpdateZh = {
  entry: '按当前筛选更新',
  title: '按筛选批量更新 SQLite 记录',
  hint: '使用当前已应用的筛选。外键动作和触发器可能影响其他记录。',
  fieldsTitle: '设置 SQLite 批量更新字段',
  fieldsCount: (count: number) => `当前筛选匹配 ${count} 条记录。`,
  fieldsHint: '为选中的字段设置统一值，再预览整批更新。现值相同的记录也会执行更新。',
  preview: '预览 SQLite 筛选更新',
  details: '更新预览中的原记录。记录内容变化时会拒绝整批写入。',
  count: '准确输入预览更新行数',
  apply: '确认更新全部预览记录',
  editFields: '返回字段设置',
  cancel: '关闭更新预览',
  stale: '原 SQLite 表页或已应用的筛选已变化，请重新打开预览。',
  empty: '当前筛选没有匹配记录。',
  limit: `按筛选更新每次最多 ${sqliteTableEditLimits.changes} 行，请缩小筛选范围。`,
  unknown: '本次 SQLite 筛选更新的提交结果未知。请核对数据库并刷新表页后再操作。',
} as const;
