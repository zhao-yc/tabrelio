import type { SchemaComparePreview } from '../shared/schemaCompare';
import { stringLiteral } from './sql';
import type { SchemaComparisonSnapshot } from './schemaCompare';
import { structureDocumentOf, structureTaskQuery, type StructureTaskContext } from './structureDefinition';
import { editableColumnType } from './tableColumnDefinition';
import { scalarKeyBound } from './tableIndexMetadata';
import { readSchemaCompareIndexes, schemaCompareFinalIndexes } from './schemaCompareIndexes';
import { isSchemaRowFormat } from './schemaCompareRowFormat';

/** 扩容可能让 MariaDB 自动截短普通索引或将唯一索引改为 HASH。按执行端的实际能力核对完整键。 */
export async function assertSchemaCapacityIndexes(context: StructureTaskContext, source: SchemaComparisonSnapshot,
  target: SchemaComparisonSnapshot, preview: SchemaComparePreview): Promise<void> {
  const widening = new Set(preview.statements.filter(statement => statement.increasesCapacity).map(statement => statement.name));
  const rebuilt = new Set(preview.statements.filter(statement => statement.indexChange === 'replace').map(statement => statement.name));
  const generated = new Set(preview.statements.filter(statement => statement.generatedColumn === 'add').map(statement => statement.name));
  const changesFormat = preview.statements.some(isSchemaRowFormat);
  if (!widening.size && !rebuilt.size && !generated.size && !changesFormat) return;
  const sourceDoc = structureDocumentOf(source), targetDoc = structureDocumentOf(target);
  const indexes = schemaCompareFinalIndexes(readSchemaCompareIndexes(targetDoc).indexes,
    readSchemaCompareIndexes(sourceDoc).indexes, preview.statements);
  if (changesFormat && indexes.some(index => index.method === 'HASH'))
    throw Error('存在无法证明在新行格式下保留定义的 HASH 索引，未发送 ALTER');
  const affected = indexes.filter(index => index.method === 'BTREE' && (changesFormat || rebuilt.has(index.name) ||
    index.parts.some(part => part.columnName && (widening.has(part.columnName) || generated.has(part.columnName)))));
  if (!affected.length) return;
  const literal = (value: string) => stringLiteral(value, target.context.mode.noBackslashEscapes);
  const { rows } = await structureTaskQuery<{ rowFormat: unknown; pageSize: unknown }[]>(context,
    'SELECT ROW_FORMAT AS rowFormat, @@innodb_page_size AS pageSize FROM information_schema.TABLES WHERE BINARY TABLE_SCHEMA = BINARY ' +
    literal(target.target.database) + ' AND BINARY TABLE_NAME = BINARY ' + literal(target.target.table) + ' LIMIT 2');
  const rowFormat = typeof rows[0]?.rowFormat === 'string' ? rows[0].rowFormat.toUpperCase() : '';
  const pageSize = Number(rows[0]?.pageSize);
  if (rows.length !== 1 || !['DYNAMIC', 'COMPRESSED', 'COMPACT', 'REDUNDANT'].includes(rowFormat) || ![4096, 8192, 16384, 32768, 65536].includes(pageSize))
    throw Error('无法确认目标行格式及索引键长度上限，未发送 ALTER');
  const keyLimit = Math.min(pageSize, 16384) * 3 / 16;
  const finalFormat = changesFormat ? source.rowStorage?.format : rowFormat;
  if (!finalFormat) throw Error('无法确认计划中的目标行格式，未发送 ALTER');
  const partLimit = ['COMPACT', 'REDUNDANT'].includes(finalFormat) ? 767 : keyLimit;
  const { rows: charsetRows } = await structureTaskQuery<{ name: string; maxBytes: unknown }[]>(context,
    'SELECT CHARACTER_SET_NAME AS name, MAXLEN AS maxBytes FROM information_schema.CHARACTER_SETS LIMIT 257');
  const charsets = new Map(charsetRows.map(row => [row.name, Number(row.maxBytes)]));
  if (charsetRows.length === 0 || charsetRows.length > 256 || charsets.size !== charsetRows.length ||
      [...charsets].some(([name, bytes]) => typeof name !== 'string' || !Number.isInteger(bytes) || bytes < 1 || bytes > 4))
    throw Error('无法确认目标字符集的单字符字节上限，未发送 ALTER');
  const addedColumns = new Set(preview.statements.filter(statement => statement.category === 'columns' &&
    !targetDoc.columnsByName.has(statement.name)).map(statement => statement.name));
  for (const index of affected) {
    let total = 0;
    for (const part of index.parts) {
      const name = part.columnName ?? '';
      const useSource = widening.has(name) || addedColumns.has(name);
      const snapshot = useSource ? source : target;
      const column = (useSource ? sourceDoc : targetDoc).columnsByName.get(name);
      const encoding = snapshot.encodings.find(value => value.name === name);
      const parsed = column && editableColumnType(column, snapshot.context, encoding);
      let bytes: number | undefined;
      if (parsed?.kind === 'string' || parsed?.kind === 'large' && part.prefixLength !== undefined) {
        const binary = parsed.type.includes('BINARY') || parsed.type.includes('BLOB');
        const maxBytes = binary ? 1 : charsets.get(encoding?.charset ?? '');
        const length = part.prefixLength ?? (parsed.kind === 'string' ? parsed.length : undefined);
        if (maxBytes && length && (parsed.kind !== 'string' || length <= parsed.length)) bytes = maxBytes * length;
      } else if (parsed?.kind === 'enumeration' && part.prefixLength === undefined) {
        bytes = parsed.type === 'ENUM' ? (parsed.values.length <= 255 ? 1 : 2) : Math.ceil(parsed.values.length / 8);
      } else if (column && part.prefixLength === undefined) {
        const raw = column.type.raw.trim().replace(/\s+/g, ' ');
        const type = /^[A-Z]+/i.exec(raw)?.[0].toUpperCase() ?? '';
        bytes = scalarKeyBound(type, raw);
      }
      if (bytes === undefined) throw Error('无法核对索引「' + index.name + '」中的字段键长度，未发送 ALTER');
      total += bytes;
      if (bytes > partLimit || total > keyLimit) throw Error('索引「' + index.name + '」超过目标' +
        (changesFormat ? '行格式的' : '') + '键长度上限，未发送 ALTER');
    }
  }
}
