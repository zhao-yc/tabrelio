import type { SchemaComparePreview } from '../shared/schemaCompare';
import type { ColumnTypePatch } from '../shared/tableColumnPatches';
import { identifier, qualified, stringLiteral } from './sql';
import type { SchemaComparisonSnapshot } from './schemaCompare';
import { structureDocumentOf, structureTaskQuery, type StructureTaskContext } from './structureDefinition';
import { editableColumnType } from './tableColumnDefinition';
import { assertInnoDbIndexCapacity, readInnoDbIndexCharsetWidths } from './innodbIndexCapacity';
import { readSchemaCompareIndexes, schemaCompareFinalIndexes } from './schemaCompareIndexes';
import { isSchemaRowFormat } from './schemaCompareRowFormat';
import { tableAutoIncrementMaximum } from './tableAutoIncrementSql';
import { schemaGeneratedDependents } from './schemaCompareGenerated';

const integerWidths = ['TINYINT', 'SMALLINT', 'MEDIUMINT', 'INT', 'BIGINT'] as const;

/** 只比较同族可保真重述的类型。DECIMAL 任一维度收窄都要核对存量值。 */
export function schemaColumnCapacityChange(before: ColumnTypePatch | undefined, after: ColumnTypePatch | undefined): 'increase' | 'reduce' | undefined {
  if (before?.kind === 'string' && after?.kind === 'string' && before.type === after.type && ['VARCHAR', 'VARBINARY'].includes(before.type)) {
    if (after.length !== before.length) return after.length > before.length ? 'increase' : 'reduce';
  }
  if (before?.kind === 'integer' && after?.kind === 'integer' && before.unsigned === after.unsigned && before.type !== after.type)
    return integerWidths.indexOf(after.type) > integerWidths.indexOf(before.type) ? 'increase' : 'reduce';
  if (before?.kind === 'decimal' && after?.kind === 'decimal' && before.unsigned === after.unsigned) {
    if (after.scale < before.scale || after.precision - after.scale < before.precision - before.scale) return 'reduce';
    if (after.precision > before.precision) return 'increase';
  }
}

/** 类型容量参与生成表达式求值。同批没有明确选中重算的存量生成列必须保留原语义。 */
export function schemaReducedColumnBlocks(target: SchemaComparisonSnapshot, statements: SchemaComparePreview['statements']): SchemaComparePreview['blocked'] {
  const reductions = statements.filter(statement => statement.reducesCapacity);
  if (!reductions.length) return [];
  const changed = new Set(statements.filter(statement => statement.category === 'columns' && (statement.generatedColumn || statement.destructive))
    .map(statement => statement.name.toLowerCase()));
  return reductions.flatMap(({ name }) => {
    const key = name.toLowerCase();
    const dependent = [...schemaGeneratedDependents(target, new Set([key]))].find(column => column !== key && !changed.has(column));
    return dependent ? [{ category: 'columns', name, reasons: ['字段缩容可能改变未选生成列「' + dependent + '」的求值结果'] }] : [];
  });
}

/** 使用实际目标表核对值域。应用会在保护 ALTER 的表锁内再次执行，避免严格模式仍允许的截断或舍入。 */
export async function assertSchemaReducedColumns(context: StructureTaskContext, source: SchemaComparisonSnapshot,
  target: SchemaComparisonSnapshot, preview: SchemaComparePreview): Promise<void> {
  const edits = preview.statements.filter(statement => statement.reducesCapacity);
  if (!edits.length) return;
  const sourceDoc = structureDocumentOf(source), targetDoc = structureDocumentOf(target);
  const predicates = edits.flatMap(({ name, columnCharset }) => {
    const original = targetDoc.columnsByName.get(name), selected = sourceDoc.columnsByName.get(name);
    const before = original && editableColumnType(original, target.context);
    const after = selected && editableColumnType(selected, source.context);
    if (schemaColumnCapacityChange(before, after) !== 'reduce' || !after)
      throw Error('字段「' + name + '」的缩容定义与预览不一致，未发送 ALTER');
    // 跨字符集时已用目标编码转换结果检查字符数，同时核对了往返字节。
    if (columnCharset) return [];
    const column = identifier(name);
    if (after.kind === 'string') {
      const measure = after.type === 'VARCHAR' ? 'CHAR_LENGTH' : 'OCTET_LENGTH';
      return [{ name, sql: measure + '(' + column + ') > ' + after.length }];
    }
    if (after.kind === 'integer') {
      const maximum = tableAutoIncrementMaximum(after.type + (after.unsigned ? ' unsigned' : ''));
      if (!maximum) throw Error('无法确认字段「' + name + '」的整数边界，未发送 ALTER');
      const lower = after.unsigned ? '' : column + ' < ' + (-BigInt(maximum) - 1n) + ' OR ';
      return [{ name, sql: lower + column + ' > ' + maximum }];
    }
    if (after.kind === 'decimal' && before?.kind === 'decimal') {
      const conditions: string[] = [];
      const whole = after.precision - after.scale;
      if (whole < before.precision - before.scale)
        conditions.push('ABS(' + column + ') >= 1' + '0'.repeat(whole));
      if (after.scale < before.scale)
        conditions.push(column + ' <> TRUNCATE(' + column + ', ' + after.scale + ')');
      return [{ name, sql: conditions.join(' OR ') }];
    }
    throw Error('无法确认字段「' + name + '」的缩容值域，未发送 ALTER');
  });
  if (!predicates.length) return;
  const match = predicates.map(({ sql }, index) => 'WHEN ' + sql + ' THEN ' + (index + 1)).join(' ');
  const { rows, fields } = await structureTaskQuery<{ matched: unknown }[]>(context, 'SELECT CASE ' + match + ' END AS matched FROM ' +
    qualified(target.target.database, target.target.table) + ' WHERE ' + predicates.map(({ sql }) => sql).join(' OR ') + ' LIMIT 1');
  if (fields.length !== 1 || fields[0].name !== 'matched' || rows.length > 1) throw Error('无法确认目标字段的缩容核对结果，未发送 ALTER');
  if (rows.length) {
    const raw = rows[0].matched;
    const ordinal = typeof raw === 'number' || typeof raw === 'string' ? Number(raw) : 0;
    if (!Number.isInteger(ordinal) || ordinal < 1 || ordinal > predicates.length) throw Error('无法确认目标字段的缩容核对结果，未发送 ALTER');
    throw Error('目标字段「' + predicates[ordinal - 1].name + '」存在无法无损存入新类型的值，未发送 ALTER');
  }
}

/** 扩容和转码都可能使 MariaDB 缩短普通索引或改用 HASH。按执行端的实际能力核对完整键。 */
export async function assertSchemaCapacityIndexes(context: StructureTaskContext, source: SchemaComparisonSnapshot,
  target: SchemaComparisonSnapshot, preview: SchemaComparePreview): Promise<void> {
  const resizing = new Set(preview.statements.filter(statement => statement.increasesCapacity || statement.reducesCapacity).map(statement => statement.name));
  const converting = new Set(preview.statements.filter(statement => statement.columnCharset).map(statement => statement.name));
  const rebuilt = new Set(preview.statements.filter(statement => statement.indexChange === 'replace' || statement.indexChange === 'add').map(statement => statement.name));
  const generated = new Set(preview.statements.filter(statement => statement.generatedColumn === 'add').map(statement => statement.name));
  const changesFormat = preview.statements.some(isSchemaRowFormat);
  if (!resizing.size && !converting.size && !rebuilt.size && !generated.size && !changesFormat) return;
  const sourceDoc = structureDocumentOf(source), targetDoc = structureDocumentOf(target);
  const indexes = schemaCompareFinalIndexes(readSchemaCompareIndexes(targetDoc).indexes,
    readSchemaCompareIndexes(sourceDoc).indexes, preview.statements);
  if (changesFormat && indexes.some(index => index.method === 'HASH'))
    throw Error('存在无法证明在新行格式下保留定义的 HASH 索引，未发送 ALTER');
  const affected = indexes.filter(index => index.method === 'BTREE' && (changesFormat || rebuilt.has(index.name) ||
    index.parts.some(part => part.columnName && (resizing.has(part.columnName) || converting.has(part.columnName) || generated.has(part.columnName)))));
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
    const useSource = resizing.has(name) || converting.has(name) || addedColumns.has(name);
    const snapshot = useSource ? source : target;
    const column = (useSource ? sourceDoc : targetDoc).columnsByName.get(name);
    const encoding = snapshot.encodings.find(value => value.name === name);
    return column ? { rawType: column.type.raw, charset: encoding?.charset ?? null, parsed: editableColumnType(column, snapshot.context, encoding) } : undefined;
  }, pageSize, finalFormat, charsets, changesFormat ? '目标行格式的键长度上限' : '目标键长度上限');
}
