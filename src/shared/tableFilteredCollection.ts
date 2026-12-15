export const tableFilteredCollectionMaxRows = 1000;

/** 必须完整读到最后一条，截断/超量回包不能替换已有收集。 */
export function assertCompleteFilteredCollection(rows: number, hasMore: boolean, truncated: boolean): void {
  if (truncated) throw Error('筛选结果超过内存读取预算，请缩小筛选范围或使用文件导出。');
  if (hasMore || rows > tableFilteredCollectionMaxRows)
    throw Error(`筛选结果超过 ${tableFilteredCollectionMaxRows} 行，请缩小筛选范围或使用文件导出。`);
  if (!rows) throw Error('当前筛选没有匹配记录，原收集已保留。');
}
