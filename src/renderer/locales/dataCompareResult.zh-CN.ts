export const dataCompareResultZh = {
  key: '查找记录键',
  matches: (count: number) => `匹配 ${count} 条差异`,
  hidden: (count: number) => `${count} 条已选差异不在筛选结果中`,
  clearFilter: '清除差异筛选',
  selectPage: '选中本页差异',
  selectMatches: '选中全部匹配项',
  clearSelection: '取消全部勾选',
  review: '核对已选差异',
  returnToMatches: '返回筛选结果',
  reviewCount: (count: number) => `核对全部 ${count} 条已选差异`,
  chooseUpdateFields: '选择本条记录要更新的字段',
  updateField: (field: string) => `更新目标字段 ${field}`,
  updateFieldSummary: (fields: string[]) => '更新字段 ' + fields.join('、'),
  selectionLimit: (limit: number) => `单次最多勾选 ${limit} 条差异，可缩小筛选范围或逐页选择。`,
} as const;

export const batchUpdateFieldsZh = {
  batchCompareChooseUpdateFields: '仅更新选定字段',
  batchCompareAddUpdateField: '添加目标更新字段',
  batchComparePickUpdateField: '选择目标字段',
  batchCompareSearchUpdateFields: '搜索目标更新字段',
  batchCompareRemoveUpdateField: (field: string) => `移除更新字段「${field}」`,
  batchCompareUpdateFieldOutsideScope: (field: string) => `${field}（当前范围外）`,
  batchCompareApplyUpdateFields: (count: number) => `跨表勾选并仅更新选定字段（${count}）`,
  batchCompareRestrictedAdded: (added: number, updated: number, remaining: number) =>
    `已补选 ${added} 条，调整 ${updated} 条已选记录，还有 ${remaining} 条匹配记录未选。`,
} as const;
