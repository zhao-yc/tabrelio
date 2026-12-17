import { fullQueryExportProfilesZh as common } from './fullQueryExportProfiles.zh-CN';

export const dataCompareProfilesZh = {
  ...common,
  title: '比较方案',
  hint: '在本机保存左右表和筛选条件。应用后请重新比较。',
  applied: '已应用方案，请重新比较',
  swap: '交换左侧与右侧',
};

export const dataCompareBatchProfilesZh = {
  ...dataCompareProfilesZh,
  title: '多表比较方案',
  hint: '在本机保存左右范围、表映射、筛选和纳入同步的表对。载入后可开始比较或重新预览同步。',
  applied: '已载入多表方案，请重新比较',
};

export const sqliteNetworkCompareProfilesZh = {
  ...dataCompareProfilesZh,
  hint: '保存比较方向、左右表、字段与匹配键及两端筛选。载入后请重新比较。',
  staleFilter: (side: string, column: string) => side + '筛选字段已不存在：' + column,
};
