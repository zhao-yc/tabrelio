import type { ColumnTypePatch } from '../shared/tableColumnPatches';
import type { ParsedIndexPart } from '../shared/tableIndexPatches';
import { structureTaskQuery, type StructureTaskContext } from './structureDefinition';
import { scalarKeyBound } from './tableIndexMetadata';

export interface InnoDbIndexColumn { rawType: string; charset: string | null; parsed?: ColumnTypePatch; }
type InnoDbIndexKey = { name: string; parts: readonly Pick<ParsedIndexPart, 'columnName' | 'prefixLength'>[] };

/** 使用实际目标字符集目录的最大字节数，不能从字段排序规则名推断。 */
export async function readInnoDbIndexCharsetWidths(context: StructureTaskContext, command: 'ALTER' | 'CREATE' = 'ALTER'): Promise<Map<string, number>> {
  const { rows } = await structureTaskQuery<{ name: string; maxBytes: unknown }[]>(context,
    'SELECT CHARACTER_SET_NAME AS name, MAXLEN AS maxBytes FROM information_schema.CHARACTER_SETS LIMIT 257');
  const charsets = new Map(rows.map(row => [row.name, Number(row.maxBytes)]));
  if (!rows.length || rows.length > 256 || charsets.size !== rows.length ||
      [...charsets].some(([name, bytes]) => typeof name !== 'string' || !Number.isInteger(bytes) || bytes < 1 || bytes > 4))
    throw Error('无法确认目标字符集的单字符字节上限，未发送 ' + command);
  return charsets;
}

/** 约束完整索引及每个前缀。压缩页的行记录容量继续由 InnoDB 严格模式核对。 */
export function assertInnoDbIndexCapacity(indexes: readonly InnoDbIndexKey[], columnFor: (name: string) => InnoDbIndexColumn | undefined,
  pageSize: number, format: string, charsets: ReadonlyMap<string, number>, limitLabel: string, command: 'ALTER' | 'CREATE' = 'ALTER'): void {
  const keyLimit = Math.min(pageSize, 16384) * 3 / 16;
  const partLimit = ['COMPACT', 'REDUNDANT'].includes(format) ? 767 : keyLimit;
  for (const index of indexes) {
    let total = 0;
    for (const part of index.parts) {
      const column = part.columnName === undefined ? undefined : columnFor(part.columnName);
      const parsed = column?.parsed;
      let bytes: number | undefined;
      if (parsed?.kind === 'string' || parsed?.kind === 'large' && part.prefixLength !== undefined) {
        const binary = parsed.type.includes('BINARY') || parsed.type.includes('BLOB');
        const maxBytes = binary ? 1 : charsets.get(column?.charset ?? '');
        const length = part.prefixLength ?? (parsed.kind === 'string' ? parsed.length : undefined);
        if (maxBytes && length && (parsed.kind !== 'string' || length <= parsed.length)) bytes = maxBytes * length;
      } else if (parsed?.kind === 'enumeration' && part.prefixLength === undefined) {
        const members = parsed.values.length;
        // SET 从 33 个成员起占用完整的 8 字节，不能按连续字节数估算组合索引。
        bytes = parsed.type === 'ENUM' ? (members <= 255 ? 1 : 2) : members > 32 ? 8 : Math.ceil(members / 8);
      } else if (column && part.prefixLength === undefined) {
        const raw = column.rawType.trim().replace(/\s+/g, ' ');
        const type = /^[A-Z]+/i.exec(raw)?.[0].toUpperCase() ?? '';
        bytes = scalarKeyBound(type, raw);
      }
      if (bytes === undefined) throw Error('无法核对索引「' + index.name + '」中的字段键长度，未发送 ' + command);
      total += bytes;
      if (bytes > partLimit || total > keyLimit) throw Error('索引「' + index.name + '」超过' + limitLabel + '，未发送 ' + command);
    }
  }
}
