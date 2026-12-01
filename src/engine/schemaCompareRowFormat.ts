import { schemaCompareRowFormat, type SchemaComparePreview, type SchemaCompareTarget } from '../shared/schemaCompare';
import type { SchemaComparisonSnapshot } from './schemaCompare';
import { structureTaskQuery, type StructureTaskContext } from './structureDefinition';
import { readTableDefaultEncodingTail } from './tableDefaultEncodingSql';

const formats = ['DYNAMIC', 'COMPACT', 'REDUNDANT', 'COMPRESSED'] as const;
const sizes = [1, 2, 4, 8, 16];

export interface SchemaRowStorage {
  format: typeof formats[number]; blockSize: number; pageSize: number; filePerTable: boolean;
}
export const isSchemaRowFormat = (statement: Pick<SchemaComparePreview['statements'][number], 'category' | 'name'>): boolean =>
  statement.category === 'tableOptions' && statement.name === schemaCompareRowFormat;
export const sameSchemaRowStorage = (left: SchemaRowStorage, right: SchemaRowStorage): boolean =>
  left.format === right.format && left.blockSize === right.blockSize;

/** 目录中的有效行格式可与省略的 SHOW 选项不同；COMPRESSED 另核原生实际压缩块字节数。 */
export async function readSchemaRowStorage(context: StructureTaskContext, target: SchemaCompareTarget): Promise<SchemaRowStorage | undefined> {
  const hex = (name: string) => "X'" + Buffer.from(name, 'utf8').toString('hex') + "'";
  try {
    const { rows } = await structureTaskQuery<{ format: unknown; pageSize: unknown; filePerTable: unknown }[]>(context,
      'SELECT ROW_FORMAT AS format, @@innodb_page_size AS pageSize, @@GLOBAL.innodb_file_per_table AS filePerTable ' +
      "FROM information_schema.TABLES WHERE TABLE_TYPE = 'BASE TABLE' AND ENGINE = 'InnoDB' AND BINARY TABLE_SCHEMA = " +
      hex(target.database) + ' AND BINARY TABLE_NAME = ' + hex(target.table) + ' LIMIT 2');
    const row = rows[0], format = formats.find(value => typeof row?.format === 'string' && value === row.format.toUpperCase());
    const pageSize = Number(row?.pageSize), filePerTable = [1, '1', 'ON'].includes(row?.filePerTable as string | number);
    if (rows.length !== 1 || !format || ![4096, 8192, 16384, 32768, 65536].includes(pageSize) ||
        ![0, '0', 'OFF', 1, '1', 'ON'].includes(row.filePerTable as string | number)) return;
    if (format !== 'COMPRESSED') return { format, pageSize, filePerTable, blockSize: 0 };
    const catalogue = context.managed.status.dialect === 'mariadb' || /^5\.7\./.test(context.managed.status.version) ? 'INNODB_SYS_TABLES' : 'INNODB_TABLES';
    const native = (await structureTaskQuery<{ format: string; bytes: unknown; space: string }[]>(context,
      'SELECT ROW_FORMAT AS format, ZIP_PAGE_SIZE AS bytes, SPACE_TYPE AS space FROM information_schema.' + catalogue +
      ' WHERE BINARY NAME = ' + hex(target.database + '/' + target.table) + ' LIMIT 2')).rows;
    const blockSize = Number(native[0]?.bytes) / 1024;
    if (native.length !== 1 || native[0].format?.toUpperCase() !== format || native[0].space !== 'Single' ||
        !sizes.includes(blockSize) || blockSize * 1024 > pageSize) return;
    return { format, pageSize, filePerTable, blockSize };
  } catch (error) {
    context.checkCancelled();
    if (context.managed.broken || context.managed.signal?.aborted) throw error;
    // 服务器未提供变量或原生目录时保留其它比较，声明值不能代替实际物理观测。
  }
}

export function schemaRowStorageClause(storage: SchemaRowStorage, clearBlock = false): string {
  if (!formats.includes(storage.format) || !(storage.format === 'COMPRESSED' ? sizes.includes(storage.blockSize) : storage.blockSize === 0))
    throw Error('无法确认行格式与压缩块大小');
  return 'ROW_FORMAT = ' + storage.format + (storage.format === 'COMPRESSED' || clearBlock ? ', KEY_BLOCK_SIZE = ' + storage.blockSize : '');
}

/** 仅从完整表尾剔除本次负责的两个选项，注释与其它表选项保留在原位。 */
export function schemaRowStorageOptions(tail: string, snapshot: SchemaComparisonSnapshot) {
  const { rowStorage: actual } = snapshot;
  const parsed = readTableDefaultEncodingTail(tail, snapshot.context);
  const declared = parsed.rowFormat?.toUpperCase();
  const reasons = [...parsed.reasons];
  if (!actual || declared && declared !== 'DEFAULT' && declared !== actual.format ||
      parsed.keyBlockSize !== undefined && parsed.keyBlockSize !== '0' && parsed.keyBlockSize !== String(actual.blockSize))
    reasons.push('表行格式或压缩块大小无法由原定义与实际目录共同核对');
  return { reasons, withoutStorage: reasons.length ? tail : parsed.withoutStorage };
}

export function schemaRowStoragePlan(source: SchemaComparisonSnapshot, target: SchemaComparisonSnapshot): string {
  const next = source.rowStorage, before = target.rowStorage;
  if (!next || !before || sameSchemaRowStorage(next, before)) throw Error('行格式目录缺失或没有实际变更');
  if (next.format === 'COMPRESSED' && (!before.filePerTable || next.blockSize * 1024 > before.pageSize ||
      target.context.dialect === 'mysql' && before.pageSize > 16384))
    throw Error('目标实例的独立表空间或页大小不支持所选 COMPRESSED 压缩块');
  return schemaRowStorageClause(next, before.format === 'COMPRESSED' && next.format !== 'COMPRESSED');
}
