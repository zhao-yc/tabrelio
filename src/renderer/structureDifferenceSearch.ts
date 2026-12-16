/** 结构差异只按名称做字面匹配，定义正文由差异明细独立展示。 */
export const structureDifferenceQuery = (input: string): string => input.trim().toLowerCase();

export function matchesStructureDifferenceName(query: string, ...names: (string | undefined)[]): boolean {
  return !query || names.some(name => name?.toLowerCase().includes(query));
}
