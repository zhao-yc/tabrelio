export type StructureScriptExportResult = { status: 'cancelled' } | { status: 'saved'; name: string };

export const structureScriptExportZh = {
  exportSql: '另存同步 SQL', exportingSql: '正在另存同步 SQL',
  exportedSql: (name: string) => '已另存同步 SQL：' + name,
};
