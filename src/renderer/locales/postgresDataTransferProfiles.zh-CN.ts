import { fullQueryExportProfilesZh as common } from './fullQueryExportProfiles.zh-CN';

export const postgresDataTransferProfilesZh = {
  ...common,
  title: '传输方案',
  hint: '在本机保存两端表、传输方式、映射和筛选。载入后请重新预览。',
  applied: '已载入传输方案，请重新预览',
  sourceMissing: '来源库缺少方案中的表',
  targetMissing: '目标库缺少方案中的表',
  schemaMissing: '目标 schema 不可建表，请核对方案',
};

export const postgresBatchDataTransferProfilesZh = {
  ...postgresDataTransferProfilesZh,
  title: '批量传输方案',
  hint: '在本机保存两端库、表顺序、字段映射和筛选。载入后可调整目标，再重新预览。',
  applied: '已载入批量传输方案，请重新预览',
};
