/** 依照 PostgreSQL UUID 的输入分组校验，统一成数据库回读的 8-4-4-4-12 文本。 */
export function canonicalTransferUuid(value: string): string | undefined {
  const body = value.startsWith('{') && value.endsWith('}') ? value.slice(1, -1) : value;
  if (!/^[0-9a-f]{4}(?:-?[0-9a-f]{4}){7}$/i.test(body)) return;
  const hex = body.replaceAll('-', '').toLowerCase();
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
