export const sqliteNetworkStructureZh = {
  title: '比较 SQLite 与网络数据库表结构', read: '读取结构差异', loading: '正在读取两侧原生字段目录…',
  cancel: '取消读取', close: '返回比较', choose: '返回表选择', fields: '两侧字段',
  coverage: '比较字段、声明属性和主键顺序。网络库字段同时列出迁移到 SQLite 时的存储类型。',
  targetChanged: 'SQLite 目标结构已变化，请重新比较。', sourceChanged: '网络库来源结构已变化，请重新比较。',
  routesChanged: '比较连接已变化，请重新读取结构。', projection: 'SQLite 迁移类型',
  nullable: '可空性', generated: '生成属性', defaultValue: '默认值定义状态', primary: '主键顺序',
  names: '字段名称', type: 'SQLite 声明与迁移类型', missing: '缺少配对字段', same: '已比较属性一致',
  noPrimary: '无显式主键', add: '选中补建', addField: (name: string) => '补建字段 ' + name,
  openDraft: '预览选中的 SQLite 补列',
  addHint: 'SQLite 在右侧时可补建来源独有的普通可空字段，采用上方所列迁移类型。',
  ignored: ['索引', '外键', 'CHECK', '触发器', '默认值和生成列表达式的语义'],
} as const;
