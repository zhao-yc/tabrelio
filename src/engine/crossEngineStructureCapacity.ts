import { schemaColumnCapacityChange } from '../shared/schemaCompare';
import type { CrossEngineStructureOperation } from '../shared/crossEngineStructureCompare';
import type { ColumnTypePatch, TableColumnDefinitionDocument } from '../shared/tableColumnPatches';
import { assertInnoDbIndexCapacity, readInnoDbIndexCharsetWidths } from './innodbIndexCapacity';
import { readSchemaCompareIndexes } from './schemaCompareIndexes';
import { structureTaskQuery, type StructureTaskContext } from './structureDefinition';
import { editableColumnType } from './tableColumnDefinition';

/** 两端统一到已有容量模型，只接受可原样保留业务值和符号属性的普通类型。 */
export function crossEngineCapacityType(type: string): ColumnTypePatch | undefined {
  const name = type.toUpperCase().replace(/^CHARACTER VARYING\b/, 'VARCHAR').replace(/^INTEGER\b/, 'INT').replace(/\s+/g, '');
  const integer = /^(TINYINT|SMALLINT|MEDIUMINT|INT|BIGINT)(?:\(\d+\))?$/.exec(name)?.[1];
  if (integer) return { kind: 'integer', type: integer as 'TINYINT' | 'SMALLINT' | 'MEDIUMINT' | 'INT' | 'BIGINT', unsigned: false };
  const text = /^VARCHAR\(([1-9]\d{0,4})\)$/.exec(name);
  if (text && Number(text[1]) <= 65535) return { kind: 'string', type: 'VARCHAR', length: Number(text[1]) };
  const fixed = /^(?:DECIMAL|NUMERIC)\(([1-9]\d?),([0-9]{1,2})\)$/.exec(name);
  const precision = Number(fixed?.[1]), scale = Number(fixed?.[2]);
  if (precision <= 65 && scale <= 38 && scale <= precision) return { kind: 'decimal', precision, scale, unsigned: false };
}

export function crossEngineCapacityIncrease(before: string, after: string): ColumnTypePatch | undefined {
  const next = crossEngineCapacityType(after);
  return schemaColumnCapacityChange(crossEngineCapacityType(before), next) === 'increase' ? next : undefined;
}

/** 检查扩容影响的旧键和本批新增的键，字节预算按目标最终列定义计算。 */
export async function assertCrossEngineCapacityIndexes(context: StructureTaskContext, document: TableColumnDefinitionDocument,
  database: string, table: string, changes: readonly CrossEngineStructureOperation[], charsets: ReadonlyMap<string, string | null | undefined>): Promise<void> {
  const types = new Map(changes.filter(field => field.kind === 'widen').map(field => [field.target, field.type]));
  const added = new Map(changes.filter(field => field.kind === 'add').map(field => [field.target, field]));
  const newKeys = changes.filter(field => field.kind === 'key').map(key => ({ name: key.target, parts: key.columns.map(columnName => ({ columnName })) }));
  const supports = new Map(changes.flatMap(change => change.kind === 'foreign' && change.support ? [[change.support.name, change.support]] : []));
  newKeys.push(...[...supports.values()].map(key => ({ name: key.name, parts: key.columns.map(columnName => ({ columnName })) })));
  const replaced = new Set(changes.filter(field => field.kind === 'key' && field.replace).map(key => key.target.toLowerCase()));
  const affected = readSchemaCompareIndexes(document).indexes.filter(index => index.method === 'BTREE' && !replaced.has(index.name.toLowerCase()) &&
    index.parts.some(part => part.columnName && types.has(part.columnName)));
  const indexes = [...affected, ...newKeys];
  if (!indexes.length) return;
  const { rows } = await structureTaskQuery<{ rowFormat: string; pageSize: unknown }[]>(context,
    'SELECT ROW_FORMAT AS rowFormat, @@innodb_page_size AS pageSize FROM information_schema.TABLES ' +
    'WHERE BINARY TABLE_SCHEMA=BINARY ? AND BINARY TABLE_NAME=BINARY ? LIMIT 2', undefined, [database, table]);
  const format = rows[0]?.rowFormat?.toUpperCase(), pageSize = Number(rows[0]?.pageSize);
  if (rows.length !== 1 || !['DYNAMIC', 'COMPRESSED', 'COMPACT', 'REDUNDANT'].includes(format) || ![4096, 8192, 16384, 32768, 65536].includes(pageSize))
    throw Error('无法确认目标行格式及索引键长度上限，未发送 ALTER');
  const widths = await readInnoDbIndexCharsetWidths(context);
  assertInnoDbIndexCapacity(indexes, name => {
    const column = document.columnsByName.get(name), addition = added.get(name), next = types.get(name) ?? addition?.type;
    const charset = addition?.charset ?? charsets.get(name) ?? null;
    if (next) return { rawType: next, charset, parsed: crossEngineCapacityType(next) };
    return column && { rawType: column.type.raw, charset, parsed: editableColumnType(column, document.context) };
  }, pageSize, format, widths, '目标键长度上限');
}
