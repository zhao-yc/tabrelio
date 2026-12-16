import { fullQueryExportProfilesZh } from './fullQueryExportProfiles.zh-CN';

export const sqliteOutboundTransferProfilesZh = {
  ...fullQueryExportProfilesZh,
  title: '数据传输方案',
  hint: '可保存来源表、筛选值、字段映射和写入方式。载入后重新预览传输范围。',
  applied: '已载入传输方案',
  wrongTarget: '请从方案中的目标库表和对应的数据库传输入口打开。',
  fieldsChanged: '方案中的字段已变化，请核对两端字段映射。',
  keyChanged: '方案中的匹配键已变化，请重新选择写入方式和匹配键。',
  sourceChanged: '方案中的 SQLite 来源连接或表已变化，请核对来源后重新预览。',
  discard: '放弃已载入的方案',
};
