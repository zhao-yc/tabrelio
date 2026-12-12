export type DataCompareFilterScope = 'either-side' | 'independent';

export const dataCompareFilterScopeZh = {
  filterTargetColumn: '右侧筛选列名',
  sameFilterColumn: '留空使用左侧列名',
  matchedScope: '任一侧命中筛选的键均已核对两侧原始记录。',
  independentScope: '未能核对完整范围。以下是两侧各自的筛选结果，仅供查看。',
} as const;
