import type { FileImportConflictCounts } from '../../shared/fileImportConflict';
import { fullQueryExportProfilesZh as profiles } from './fullQueryExportProfiles.zh-CN';

export const crossEngineTransferProfilesZh = {
  ...profiles,
  title: '跨库传输方案',
  hint: '在本机保存传输方向、两端库、表配对、字段映射、写入方式和筛选。载入后需重新预览。',
  applied: '已载入跨库传输方案，请重新预览',
  databaseMissing: (name: string) => `无法读取方案中的数据库「${name}」`,
  schemaMissing: (name: string) => `无权在方案的目标 schema「${name}」建表或该 schema 已不存在`,
  sourceFieldMissing: (table: string, field: string) => `来源表「${table}」已缺少方案中的字段「${field}」`,
  targetFieldMissing: (table: string, field: string) => `目标表「${table}」的字段「${field}」已缺失或不可写`,
  targetFilterFieldMissing: (table: string, field: string) => `目标表「${table}」已缺少筛选字段「${field}」`,
  keyChanged: (table: string, key: string) => `目标表「${table}」的匹配键「${key}」已缺失或定义已变化`,
};

export const postgresMysqlTransferZh = {
  source: 'PostgreSQL 来源', target: 'MySQL／MariaDB 目标', add: '添加表配对', slots: '已选表配对',
  suggestPairs: '按同名批量配对', suggestedPairs: '同名表候选', filterPairs: '搜索候选表', noSuggestedPairs: '当前范围内没有可加入的同名配对。',
  previousPairs: '上一页候选', nextPairs: '下一页候选', pairPage: (page: number, total: number) => `第 ${page} / ${total} 页`,
  selectMatchingPairs: '勾选筛选结果', clearSuggestedPairs: '清空勾选', addSuggestedPairs: (count: number) => `添加已选配对（${count}）`,
  dismissSuggestedPairs: '收起候选', availablePairSlots: (count: number) => `本批还可添加 ${count} 对表。`,
  mysqlSource: 'MySQL／MariaDB 来源', postgresTarget: 'PostgreSQL 目标', direction: '传输方向',
  targetMode: '目标写入方式', append: '追加到已有表', create: '新建表并复制数据', createStructure: '仅新建表结构',
  merge: '按键合并到已有表', update: '仅更新匹配行', insertMissing: '仅新增未匹配行', key: '目标匹配键', primary: '使用目标主键',
  replace: '替换已有表记录', replacementTitle: '预计删除行数', applyReplace: '确认替换并传输',
  chooseReplacement: '请为每张替换表选择目标范围。', enableTargetFilter: '按条件替换时，请至少启用一条目标筛选条件。',
  replaceConfirmation: '确认目标数据库', replaceConfirmationHint: '请输入目标数据库名称以确认删除并替换记录。',
  replacementRows: (deleted: number, written: number) => `删除 ${deleted} 行 · 写入 ${written} 行`,
  targetSchema: '目标 schema', targetTableName: '新表名称', previewTransfer: '预览传输', applyTransfer: '确认传输',
  separateMysqlBatch: 'MySQL／MariaDB 的新建表和已有表写入分别提交。',
  table: '表配对', sourceField: '来源字段', targetField: '目标字段', skip: '跳过', remove: '移除',
  filter: '筛选来源记录', preview: '预览追加', apply: '确认追加',
  working: '正在处理', cancel: '取消任务', close: '关闭', rows: '追加行数', defaults: '由目标填充的字段',
  previewTitle: '追加预览', committed: '已提交', totalRows: (count: number) => `共追加 ${count} 条记录`,
  sourceCount: '来源行数', sourceRows: (count: number) => `共读取 ${count} 条来源记录`, written: (count: number) => `共写入 ${count} 条记录`,
  keyPreview: '匹配键及预计写入',
  keyCounts: ({ inserted, matchedUpdates, skippedExisting, skippedMissing }: FileImportConflictCounts) =>
    `新增 ${inserted} · 更新 ${matchedUpdates} · 跳过已存在 ${skippedExisting} · 跳过未匹配 ${skippedMissing}`,
  creationPreview: '建表语句', created: (count: number, rows: number) => `已创建 ${count} 张表，写入 ${rows} 条记录`,
  keepExisting: '记录将追加到现有 InnoDB 表。目标保留原有记录，任一表写入或回读失败时整批回滚。',
  postgresExisting: '记录将追加到现有 PostgreSQL 表。任一表写入、回读或约束校验失败时整批回滚。',
  postgresKeyed: '默认使用目标主键，也可选完整非空唯一键。更新保留目标主键、匹配键和序列字段。',
  mysqlKeyed: '默认使用目标主键，也可选完整唯一索引。匹配按目标排序规则处理，更新保留目标主键、匹配键和自增字段。',
  invalid: '请选择有效的来源和目标，并为每张表映射至少一个字段。',
  needPreview: '预览已过期，请重新预览后确认。',
} as const;
