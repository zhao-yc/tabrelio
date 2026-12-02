import { sqliteTableCopyBatchLimit, sqliteTableCopyBatchTitle } from '../../shared/sqliteTableCreate';

export const sqliteTableTransferZh = {
  title: sqliteTableCopyBatchTitle,
  source: '来源 SQLite 连接', target: '目标 SQLite 连接', tables: '来源表', filter: '筛选来源表',
  add: '加入传输清单', remove: (name: string) => '移除 ' + name, name: (source: string) => '目标表名 ' + source,
  scope: '复制范围', schema: '仅结构', data: '结构和数据',
  hint: `选择 2 至 ${sqliteTableCopyBatchLimit} 张表。将外键引用的表一并加入清单。`,
  catalogue: '正在读取来源表', noTables: '没有匹配的来源表', busy: '正在处理 SQLite 传输',
  preview: '预览 SQLite 传输', confirm: '输入目标数据库名', apply: '确认 SQLite 传输',
  close: '关闭', stop: '停止传输任务', stopping: '正在等待取消结果',
  changed: 'SQLite 连接或预览已变化，请重新预览。',
  unknown: '提交结果尚待确认，请在目标库核对。',
};
