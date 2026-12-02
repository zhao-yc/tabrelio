import { sqliteTableCopyBatchLimit, sqliteTableCopyBatchTitle } from '../../shared/sqliteTableCreate';
import { fullQueryExportProfilesZh as common } from './fullQueryExportProfiles.zh-CN';

export const sqliteTableTransferZh = {
  title: sqliteTableCopyBatchTitle,
  source: '来源 SQLite 连接', target: '目标 SQLite 连接', tables: '来源表', filter: '筛选来源表',
  sourceFilter: (table: string) => '来源记录筛选 ' + table, filterCount: (count: number) => `启用 ${count} 项`,
  sourceFilterLoading: '正在读取来源表字段', sourceFilterHint: '此表没有启用的条件时，会选取全部来源记录。',
  add: '加入传输清单', remove: (name: string) => '移除 ' + name, name: (source: string) => '目标表名 ' + source,
  scope: '复制范围', schema: '仅结构', data: '结构和数据',
  includeTriggers: '复制所选表的触发器',
  append: '向已有表追加', appendHint: '选择已有目标表。默认逐个匹配来源普通字段，可手动映射异名字段或跳过。',
  merge: '按键合并', mergeHint: '默认按目标主键匹配。可在字段映射中选择目标唯一键，更新匹配记录并插入缺失记录。',
  updateExisting: '仅更新已有记录', updateExistingHint: '默认按目标主键匹配，也可在字段映射中选择唯一键。更新匹配记录并保留原键。',
  skipExisting: '仅补入缺失记录', skipExistingHint: '插入目标缺失的行并按目标默认规则填充未映射字段。已有记录保留原值。',
  replace: '替换现有表数据', replaceHint: '删除所选目标表的全部原有记录，再写入筛选后的来源记录。',
  mapping: (name: string) => '字段映射 ' + name, mappingLoading: '正在读取字段',
  matchKey: (table: string) => '匹配键 ' + table, primaryKey: '目标主键',
  uniqueKey: (name: string, columns: readonly string[]) => `${name}（${columns.join('、')}）`,
  matchKeyUnavailable: '原匹配键已变化，请重新选择',
  uniqueKeyHint: '请映射唯一键的全部字段。更新保留目标原键。新增记录使用目标主键默认规则，也可手动映射。',
  mapColumn: (table: string, column: string) => table + ' 映射到 ' + column, mappingRequired: '至少选择一个字段。',
  skipColumn: '跳过此目标字段', resetMapping: '恢复同名映射',
  hint: `选择 2 至 ${sqliteTableCopyBatchLimit} 张表。将外键引用的表一并加入清单。`,
  catalogue: '正在读取来源表', noTables: '没有匹配的来源表', busy: '正在处理 SQLite 传输',
  preview: '预览 SQLite 传输', confirm: '输入目标数据库名', confirmTable: '输入目标库和表名', apply: '确认 SQLite 传输',
  confirmReplace: '输入替换确认文字', applyReplace: '确认替换目标表数据',
  close: '关闭', stop: '停止传输任务', stopping: '正在等待取消结果',
  changed: 'SQLite 连接或预览已变化，请重新预览。',
  unknown: '提交结果尚待确认，请在目标库核对。',
};

export const sqliteDataTransferProfilesZh = {
  ...common,
  title: 'SQLite 批量传输方案',
  hint: '在本机保存两端连接、表配对、字段映射、匹配键、筛选条件和触发器选项。载入后请重新预览。',
  applied: '已载入 SQLite 传输方案，请重新预览',
  sourceMissing: (table: string) => '来源文件缺少方案中的表 ' + table,
  matchKeyMissing: (table: string, key: string) => `目标表 ${table} 的唯一匹配键 ${key} 已变化或不可用。`,
  targetMissing: (table: string) => '目标文件缺少方案中的表 ' + table,
  checking: '正在核对方案的来源与目标表',
};
