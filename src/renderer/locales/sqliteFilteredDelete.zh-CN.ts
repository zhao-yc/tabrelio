import { sqliteTableEditLimits } from '../../shared/sqliteTableEdit';

export const sqliteFilteredDeleteZh = {
  entry: '按当前筛选删除',
  title: '按筛选批量删除 SQLite 记录',
  hint: '读取当前已应用筛选的全部匹配记录。外键动作和触发器可能影响其他记录。',
  details: '删除预览中的原记录。记录内容变化时会拒绝整批写入。',
  count: '准确输入预览删除行数',
  apply: '确认删除全部预览记录',
  cancel: '关闭删除预览',
  stale: '原 SQLite 表页或已应用的筛选已变化，请重新打开预览。',
  empty: '当前筛选没有匹配记录。',
  limit: `按筛选删除每次最多 ${sqliteTableEditLimits.changes} 行，请缩小筛选范围。`,
  unknown: '本次 SQLite 筛选删除的提交结果未知。请核对数据库并刷新表页后再操作。',
} as const;
