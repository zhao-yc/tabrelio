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
  selectionLimit: (limit: number) => `单次最多勾选 ${limit} 条差异，可缩小筛选范围或逐页选择。`,
} as const;
