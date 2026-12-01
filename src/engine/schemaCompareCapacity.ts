import type { SchemaComparePreview } from '../shared/schemaCompare';
import { stringLiteral } from './sql';
import type { SchemaComparisonSnapshot } from './schemaCompare';
import { structureDocumentOf, structureTaskQuery, type StructureTaskContext } from './structureDefinition';
import { editableColumnType } from './tableColumnDefinition';
import { assertInnoDbIndexCapacity, readInnoDbIndexCharsetWidths } from './innodbIndexCapacity';
import { readSchemaCompareIndexes, schemaCompareFinalIndexes } from './schemaCompareIndexes';
import { isSchemaRowFormat } from './schemaCompareRowFormat';

/** 扩容和转码都可能使 MariaDB 缩短普通索引或改用 HASH。按执行端的实际能力核对完整键。 */
export async function assertSchemaCapacityIndexes(context: StructureTaskContext, source: SchemaComparisonSnapshot,
  target: SchemaComparisonSnapshot, preview: SchemaComparePreview): Promise<void> {
  const widening = new Set(preview.statements.filter(statement => statement.increasesCapacity).map(statement => statement.name));
  const converting = new Set(preview.statements.filter(statement => statement.columnCharset).map(statement => statement.name));
  const rebuilt = new Set(preview.statements.filter(statement => statement.indexChange === 'replace' || statement.indexChange === 'add').map(statement => statement.name));
  const generated = new Set(preview.statements.filter(statement => statement.generatedColumn === 'add').map(statement => statement.name));
  const changesFormat = preview.statements.some(isSchemaRowFormat);
  if (!widening.size && !converting.size && !rebuilt.size && !generated.size && !changesFormat) return;
  const sourceDoc = structureDocumentOf(source), targetDoc = structureDocumentOf(target);
  const indexes = schemaCompareFinalIndexes(readSchemaCompareIndexes(targetDoc).indexes,
    readSchemaCompareIndexes(sourceDoc).indexes, preview.statements);
  if (changesFormat && indexes.some(index => index.method === 'HASH'))
    throw Error('存在无法证明在新行格式下保留定义的 HASH 索引，未发送 ALTER');
  const affected = indexes.filter(index => index.method === 'BTREE' && (changesFormat || rebuilt.has(index.name) ||
    index.parts.some(part => part.columnName && (widening.has(part.columnName) || converting.has(part.columnName) || generated.has(part.columnName)))));
  if (!affected.length) return;
  const literal = (value: string) => stringLiteral(value, target.context.mode.noBackslashEscapes);
  const { rows } = await structureTaskQuery<{ rowFormat: unknown; pageSize: unknown }[]>(context,
    'SELECT ROW_FORMAT AS rowFormat, @@innodb_page_size AS pageSize FROM information_schema.TABLES WHERE BINARY TABLE_SCHEMA = BINARY ' +
    literal(target.target.database) + ' AND BINARY TABLE_NAME = BINARY ' + literal(target.target.table) + ' LIMIT 2');
  const rowFormat = typeof rows[0]?.rowFormat === 'string' ? rows[0].rowFormat.toUpperCase() : '';
  const pageSize = Number(rows[0]?.pageSize);
  if (rows.length !== 1 || !['DYNAMIC', 'COMPRESSED', 'COMPACT', 'REDUNDANT'].includes(rowFormat) || ![4096, 8192, 16384, 32768, 65536].includes(pageSize))
    throw Error('无法确认目标行格式及索引键长度上限，未发送 ALTER');
  const finalFormat = changesFormat ? source.rowStorage?.format : rowFormat;
  if (!finalFormat) throw Error('无法确认计划中的目标行格式，未发送 ALTER');
  const charsets = await readInnoDbIndexCharsetWidths(context);
  const addedColumns = new Set(preview.statements.filter(statement => statement.category === 'columns' &&
    !targetDoc.columnsByName.has(statement.name)).map(statement => statement.name));
  assertInnoDbIndexCapacity(affected, name => {
    const useSource = widening.has(name) || converting.has(name) || addedColumns.has(name);
    const snapshot = useSource ? source : target;
    const column = (useSource ? sourceDoc : targetDoc).columnsByName.get(name);
    const encoding = snapshot.encodings.find(value => value.name === name);
    return column ? { rawType: column.type.raw, charset: encoding?.charset ?? null, parsed: editableColumnType(column, snapshot.context, encoding) } : undefined;
  }, pageSize, finalFormat, charsets, changesFormat ? '目标行格式的键长度上限' : '目标键长度上限');
}
