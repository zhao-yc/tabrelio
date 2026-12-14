export const sqliteWorkbookExportZh = {
  open: '导出多个对象到 Excel',
  title: '导出 SQLite 工作簿',
  hint: '选择至少两个表或视图。工作表按勾选顺序排列，可分别指定字段和筛选条件。',
  search: '搜索表和视图',
  selected: (count: number, limit: number) => `已选 ${count} 个对象，最多 ${limit} 个`,
  order: '工作表顺序',
  configure: '配置工作表',
  fields: '导出字段',
  filter: '工作表筛选条件',
  sqliteFilterHint: '启用的条件将在导出时生效。停用会保留条件值。',
  selectAllFields: '选择全部字段',
  emptyFields: '请为每张工作表至少选择一个字段。',
  readFields: '读取字段',
  readingFields: '正在读取工作表字段',
  choose: '选择 Excel 保存位置',
  suggestedName: 'SQLite 数据.xlsx',
  export: '导出工作簿',
  exporting: '正在导出 SQLite 工作簿',
  cancel: '取消导出',
  close: '关闭',
  complete: (sheets: number, rows: number) => `已保存 ${sheets} 张工作表，共 ${rows} 行。`,
  stale: '原对象目录或连接已变化，请关闭后重新选择。',
} as const;


export const postgresWorkbookExportZh = {
  ...sqliteWorkbookExportZh,
  title: '导出 PostgreSQL 工作簿',
  hint: '选择至少两个表或视图。工作表按勾选顺序排列，可分别指定字段和筛选条件。相同对象名会加序号。',
  suggestedName: 'PostgreSQL 数据.xlsx',
  exporting: '正在导出 PostgreSQL 工作簿',
} as const;


export function mysqlWorkbookExportZh(dialect: 'mysql' | 'mariadb') {
  const database = dialect === 'mysql' ? 'MySQL' : 'MariaDB';
  return { ...sqliteWorkbookExportZh, title: `导出 ${database} 工作簿`, suggestedName: `${database} 数据.xlsx`,
    exporting: `正在导出 ${database} 工作簿`,
    hint: '勾选至少两个 InnoDB 表或视图，再按需指定各工作表的字段和筛选条件。工作表按勾选顺序排列。' };
}
