/** 对象树菜单仅改变渲染层入口，节点名称保持原始大小写和字符。 */
export const sidebarContextMenuZh = {
  title: (name: string) => `对象树操作：${name}`,
  hint: '右键或按 Shift+F10 打开操作菜单',
  open: '打开对象', openObject: (name: string) => `打开对象 ${name}`,
  copyLink: '复制对象链接', copyObjectLink: (name: string) => `复制对象链接 ${name}`,
  copyName: '复制对象名称',
  copyQualifiedName: '复制 SQL 限定名',
  insertQualifiedName: '插入 SQL 限定名',
  copied: '已复制到剪贴板',
  setSource: '设为来源表',
  changeSource: '改用此表作为来源',
  clearSource: '清除来源表',
  source: '来源表',
  sourceLabel: (connection: string, database: string, table: string) => `${connection} / ${database} / ${table}`,
  sourceHint: '右键另一张表，可比较数据、结构或打开传输草稿。',
  compareData: '比较表数据',
  compareStructure: '比较表结构',
  transferData: '传输到此表',
  invalidPair: '表或连接已变化，或所选范围不支持此操作。请重新选择两端表。',
  refreshObject: (name: string) => `刷新对象列表 ${name}`,
  groups: { open: '打开与浏览', copy: '复制', compare: '比较与传输', create: '创建', structure: '设计与结构', transfer: '数据传输', favorite: '收藏与链接', refresh: '刷新', danger: '危险操作' }
};
