import { schemaCompareRowFormat, type SchemaComparePreview, type SchemaCompareTarget } from '../shared/schemaCompare';
import type { SchemaComparisonSnapshot } from './schemaCompare';
import { structureTaskQuery, type StructureTaskContext } from './structureDefinition';
import { readTableDefaultEncodingTail } from './tableDefaultEncodingSql';

const formats = ['DYNAMIC', 'COMPACT', 'REDUNDANT', 'COMPRESSED'] as const;
const sizes = [1, 2, 4, 8, 16];
const hex = (name: string) => "X'" + Buffer.from(name, 'utf8').toString('hex') + "'";
const nativeCatalogue = (context: StructureTaskContext) =>
  context.managed.status.dialect === 'mariadb' || /^5\.7\./.test(context.managed.status.version) ? 'INNODB_SYS_TABLES' : 'INNODB_TABLES';

/** MySQL 文件名映射中可直接证明的基本拉丁字符、ASCII 符号和汉字，保留目录的字节比较。 */
export function innoDbNativeTableName(database: string, table: string): string | undefined {
  const encode = (name: string) => {
    if (!/^[\x20-\x7e\u3400-\u4dbf\u4e00-\u9fff]+$/u.test(name) || /^#mysql50#/i.test(name)) return;
    if (/^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i.test(name)) return name + '@@@';
    return name.replace(/[^A-Za-z0-9_]/g, char => '@' + char.charCodeAt(0).toString(16).padStart(4, '0'));
  };
  const schema = encode(database), object = encode(table);
  return schema && object ? schema + '/' + object : undefined;
}

export interface InnoDbStorageSettings { pageSize: number; filePerTable: boolean; }
export interface InnoDbRowFormat { format: typeof formats[number]; blockSize: number; }
export type SchemaRowStorage = InnoDbRowFormat & InnoDbStorageSettings;
export const isSchemaRowFormat = (statement: Pick<SchemaComparePreview['statements'][number], 'category' | 'name'>): boolean =>
  statement.category === 'tableOptions' && statement.name === schemaCompareRowFormat;
export const sameSchemaRowStorage = (left: InnoDbRowFormat, right: InnoDbRowFormat): boolean =>
  left.format === right.format && left.blockSize === right.blockSize;

const storageSettingsSql = '@@innodb_page_size AS pageSize, @@GLOBAL.innodb_file_per_table AS filePerTable';
type StorageSettingsRow = { pageSize: unknown; filePerTable: unknown };
function parseStorageSettings(row: StorageSettingsRow | undefined): InnoDbStorageSettings | undefined {
  const pageSize = Number(row?.pageSize);
  if (![4096, 8192, 16384, 32768, 65536].includes(pageSize) ||
      !row || ![0, '0', 'OFF', 1, '1', 'ON'].some(value => value === row.filePerTable)) return;
  return { pageSize, filePerTable: [1, '1', 'ON'].some(value => value === row.filePerTable) };
}

/** 新建目标表之前核对实际页及独立表空间设置，避免先创建批次中的一部分表。 */
export async function readInnoDbStorageSettings(context: StructureTaskContext): Promise<InnoDbStorageSettings & { defaultFormat: InnoDbRowFormat['format'] }> {
  const { rows } = await structureTaskQuery<(StorageSettingsRow & { defaultFormat: string })[]>(context,
    'SELECT ' + storageSettingsSql + ', @@GLOBAL.innodb_default_row_format AS defaultFormat');
  const settings = rows.length === 1 ? parseStorageSettings(rows[0]) : undefined;
  const defaultFormat = formats.find(format => format !== 'COMPRESSED' && format === rows[0]?.defaultFormat?.toUpperCase());
  if (!settings || !defaultFormat) throw Error('无法确认目标实例的 InnoDB 页大小、默认行格式或独立表空间设置');
  return { ...settings, defaultFormat };
}

/** 目录中的有效行格式可与省略的 SHOW 选项不同；COMPRESSED 另核原生实际压缩块字节数。 */
export async function readSchemaRowStorage(context: StructureTaskContext, target: SchemaCompareTarget): Promise<SchemaRowStorage | undefined> {
  try {
    const { rows } = await structureTaskQuery<(StorageSettingsRow & { format: unknown })[]>(context,
      'SELECT ROW_FORMAT AS format, ' + storageSettingsSql + ' ' +
      "FROM information_schema.TABLES WHERE TABLE_TYPE = 'BASE TABLE' AND ENGINE = 'InnoDB' AND BINARY TABLE_SCHEMA = " +
      hex(target.database) + ' AND BINARY TABLE_NAME = ' + hex(target.table) + ' LIMIT 2');
    const row = rows[0], format = formats.find(value => typeof row?.format === 'string' && value === row.format.toUpperCase());
    const settings = parseStorageSettings(row);
    if (rows.length !== 1 || !format || !settings) return;
    if (format !== 'COMPRESSED') return { ...settings, format, blockSize: 0 };
    const physical = innoDbNativeTableName(target.database, target.table);
    if (!physical) return;
    const native = (await structureTaskQuery<{ format: string; bytes: unknown; space: string }[]>(context,
      'SELECT ROW_FORMAT AS format, ZIP_PAGE_SIZE AS bytes, SPACE_TYPE AS space FROM information_schema.' + nativeCatalogue(context) +
      ' WHERE BINARY NAME = ' + hex(physical) + ' LIMIT 2')).rows;
    const blockSize = Number(native[0]?.bytes) / 1024;
    if (native.length !== 1 || native[0].format?.toUpperCase() !== format || native[0].space !== 'Single' ||
        !sizes.includes(blockSize) || blockSize * 1024 > settings.pageSize) return;
    return { ...settings, format, blockSize };
  } catch (error) {
    context.checkCancelled();
    if (context.managed.broken || context.managed.signal?.aborted) throw error;
    // 服务器未提供变量或原生目录时保留其它比较，声明值不能代替实际物理观测。
  }
}

/** 提交前验证目标名称及原生目录读取权限，确保随后能核对实际压缩块。 */
export async function assertInnoDbCompressionCatalog(context: StructureTaskContext, database: string, tables: readonly string[],
  action: '建表' | 'ALTER' = '建表'): Promise<void> {
  const notSent = action === 'ALTER' ? '未发送 ALTER' : '未发送建表';
  const names = tables.map(table => {
    const physical = innoDbNativeTableName(database, table);
    if (!physical) throw Error('无法核对压缩表「' + table + '」的原生目录名称，' + notSent);
    return physical;
  });
  try {
    const { rows } = await structureTaskQuery<{ name: string }[]>(context,
      'SELECT NAME AS name FROM information_schema.' + nativeCatalogue(context) +
      ' WHERE BINARY NAME IN (' + names.map(hex).join(', ') + ') LIMIT ' + (action === 'ALTER' ? names.length + 1 : 1));
    // 已有表须在目录中准确出现，只有权限成功而匹配不到对象时仍无法验证压缩块。
    if (action === 'ALTER' && (rows.length !== names.length || !names.every(name => rows.some(row => row.name === name))))
      throw Error('未能在目标原生目录确认现有表');
  } catch (error) {
    context.checkCancelled();
    if (context.managed.broken || context.managed.signal?.aborted) throw error;
    throw Error('无法读取目标 InnoDB 原生压缩目录，' + notSent);
  }
}

/** MariaDB 可在运行时将 COMPRESSED 表设为只读，新建或重建压缩目标前核对实际状态。 */
export async function requireInnoDbCompressedWrites(context: StructureTaskContext, action: '建表' | 'ALTER'): Promise<void> {
  if (context.managed.status.dialect !== 'mariadb') return;
  const { rows } = await structureTaskQuery<{ readOnly: unknown }[]>(context, 'SELECT @@GLOBAL.innodb_read_only_compressed AS readOnly');
  if (rows.length !== 1 || ![0, '0', 'OFF'].some(value => value === rows[0].readOnly))
    throw Error('目标 MariaDB 的压缩表只读或写入能力无法核对，' + (action === 'ALTER' ? '未发送 ALTER' : '未发送建表'));
}

export function schemaRowStorageClause(storage: InnoDbRowFormat, clearBlock = false, separator: ', ' | ' ' = ', '): string {
  if (!formats.includes(storage.format) || !(storage.format === 'COMPRESSED' ? sizes.includes(storage.blockSize) : storage.blockSize === 0))
    throw Error('无法确认行格式与压缩块大小');
  return 'ROW_FORMAT = ' + storage.format + (storage.format === 'COMPRESSED' || clearBlock ? separator + 'KEY_BLOCK_SIZE = ' + storage.blockSize : '');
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
  assertInnoDbRowFormatSupported(next, before, target.context.dialect);
  return schemaRowStorageClause(next, before.format === 'COMPRESSED' && next.format !== 'COMPRESSED');
}

export function assertInnoDbRowFormatSupported(format: InnoDbRowFormat, settings: InnoDbStorageSettings, dialect: 'mysql' | 'mariadb'): void {
  if (format.format === 'COMPRESSED' && (!settings.filePerTable || format.blockSize * 1024 > settings.pageSize ||
      dialect === 'mysql' && settings.pageSize > 16384))
    throw Error('目标实例的独立表空间或页大小不支持所选 COMPRESSED 压缩块');
}

/** MySQL 对 SET 可能要求额外权限，已继承严格模式时只核对实际状态。 */
export async function requireInnoDbStrictMode(context: StructureTaskContext): Promise<void> {
  const strict = async () => {
    const { rows } = await structureTaskQuery<{ enabled: unknown }[]>(context, 'SELECT @@SESSION.innodb_strict_mode AS enabled');
    return rows.length === 1 && [1, '1', 'ON'].some(value => value === rows[0].enabled);
  };
  if (!await strict()) {
    await structureTaskQuery(context, 'SET SESSION innodb_strict_mode = ON');
    if (!await strict()) throw Error('无法确认 InnoDB 严格模式已开启');
  }
}
