import { isExactSchemaNumericType, needsSchemaCapacityValueCheck, schemaColumnCapacityChange, type ExactSchemaNumericType, type SchemaComparePreview } from '../shared/schemaCompare';
import { identifier, qualified, stringLiteral } from './sql';
import type { SchemaComparisonSnapshot } from './schemaCompare';
import { structureDocumentOf, structureTaskQuery, type StructureTaskContext } from './structureDefinition';
import { editableColumnType } from './tableColumnDefinition';
import { assertInnoDbIndexCapacity, readInnoDbIndexCharsetWidths } from './innodbIndexCapacity';
import { readSchemaCompareIndexes, schemaCompareFinalIndexes } from './schemaCompareIndexes';
import { isSchemaRowFormat } from './schemaCompareRowFormat';
import { tableAutoIncrementMaximum } from './tableAutoIncrementSql';
import { schemaGeneratedDependents } from './schemaCompareGenerated';

/** 类型容量参与生成表达式求值。同批没有明确选中重算的存量生成列必须保留原语义。 */
export function schemaCapacityValueBlocks(target: SchemaComparisonSnapshot, statements: SchemaComparePreview['statements']): SchemaComparePreview['blocked'] {
  const conversions = statements.filter(needsSchemaCapacityValueCheck);
  if (!conversions.length) return [];
  const changed = new Set(statements.filter(statement => statement.category === 'columns' && (statement.generatedColumn || statement.destructive))
    .map(statement => statement.name.toLowerCase()));
  return conversions.flatMap(({ name, numericConversion, columnMembers }) => {
    const key = name.toLowerCase();
    const dependent = [...schemaGeneratedDependents(target, new Set([key]))].find(column => column !== key && !changed.has(column));
    const change = columnMembers ? '候选值变更' : numericConversion ? '数值类型转换' : '字段缩容';
    return dependent ? [{ category: 'columns', name, reasons: [change + '可能改变未选生成列「' + dependent + '」的求值结果'] }] : [];
  });
}

/** 用定点字面量比较有符号值和无符号值，避免浮点舍入及不同整数符号的运算转换。 */
export function numericCapacityPredicate(column: string, before: ExactSchemaNumericType, after: ExactSchemaNumericType, usesSignedCopy: boolean,
  truncate: 'TRUNCATE' | 'pg_catalog.trunc' = 'TRUNCATE'): string {
  const scale = after.kind === 'decimal' ? after.scale : 0;
  let minimum: string, maximum: string;
  if (after.kind === 'integer') {
    const bound = tableAutoIncrementMaximum(after.type + (after.unsigned && !usesSignedCopy ? ' unsigned' : ''));
    if (!bound) throw Error('无法确认整数边界，未发送 ALTER');
    maximum = bound + '.0';
    minimum = after.unsigned ? '0.0' : (-BigInt(bound) - 1n) + '.0';
  } else {
    maximum = ('9'.repeat(after.precision - scale) || '0') + (scale ? '.' + '9'.repeat(scale) : '');
    minimum = after.unsigned ? '0' : '-' + maximum;
  }
  const limits = column + ' < ' + minimum + ' OR ' + column + ' > ' + maximum;
  return before.kind === 'decimal' && before.scale > scale
    ? limits + ' OR ' + column + ' <> ' + truncate + '(' + column + ', ' + scale + ')'
    : limits;
}

/** 用旧序号匹配将删除的 ENUM 成员，并拦截不属于任何合法标签的错误序号 0。 */
export function mysqlEnumOrdinalPredicate(column: string, before: readonly string[], after: readonly string[]) {
  const retained = new Set(after);
  const removed = before.flatMap((value, index) => retained.has(value) ? [] : [index + 1]);
  return column + ' + 0 IN (' + [0, ...removed].join(', ') + ')';
}

/** 锁内核对实际值，防止严格模式允许的截断和舍入。 */
export async function assertSchemaColumnValues(context: StructureTaskContext, source: SchemaComparisonSnapshot,
  target: SchemaComparisonSnapshot, preview: SchemaComparePreview): Promise<void> {
  const edits = preview.statements.filter(needsSchemaCapacityValueCheck);
  if (!edits.length) return;
  const sourceDoc = structureDocumentOf(source), targetDoc = structureDocumentOf(target);
  const defaults: { name: string; sql: string }[] = [];
  const predicates = edits.flatMap<{ name: string; sql: string; note?: string; columnMembers?: true }>(({ name, columnCharset, numericConversion, columnMembers, renameColumnFrom, renameChanges }) => {
    const oldName = renameColumnFrom ?? name;
    const original = targetDoc.columnsByName.get(oldName), selected = sourceDoc.columnsByName.get(name);
    const before = original && editableColumnType(original, target.context);
    const after = selected && editableColumnType(selected, source.context);
    const expected = columnMembers ? 'members' : numericConversion ? 'convert' : 'reduce';
    if (schemaColumnCapacityChange(before, after) !== expected || !after)
      throw Error('字段「' + name + '」的容量变更与预览不一致，未发送 ALTER');
    // 跨字符集时已用目标编码转换结果检查字符数，同时核对了往返字节。
    if (columnCharset) return [];
    const column = identifier(oldName);
    // 改名后保留原默认值时，即使目标表没有记录也要单独检查字面量，防止隐式舍入。
    const retained = renameChanges?.type && !renameChanges.default && original?.default.kind === 'literal' ? original.default.value : undefined;
    if (before?.kind === 'enumeration' && after.kind === 'enumeration') {
      // 用旧序号检查成员，避免不区分大小写的排序规则把删除成员误认作新标签。
      if (after.type === 'ENUM') {
        return [{ name, columnMembers: true, sql: mysqlEnumOrdinalPredicate(column, before.values, after.values) }];
      }
      const retained = new Set(after.values), removed = before.values.flatMap((value, index) => retained.has(value) ? [] : [index]);
      const mask = removed.reduce((bits, index) => bits | 1n << BigInt(index), 0n);
      return mask === 0n ? [] : [{ name, columnMembers: true, sql: '((' + column + ' + 0) & ' + mask + ') <> 0' }];
    }
    if (after.kind === 'string') {
      const measure = after.type === 'VARCHAR' ? 'CHAR_LENGTH' : 'OCTET_LENGTH';
      const tooLong = (expression: string) => measure + '(' + expression + ') > ' + after.length;
      if (retained !== undefined) defaults.push({ name, sql: tooLong(stringLiteral(retained, target.context.mode.noBackslashEscapes)) });
      return [{ name, sql: tooLong(column) }];
    }
    if (isExactSchemaNumericType(before) && isExactSchemaNumericType(after)) {
      // MySQL COPY 将有符号 DECIMAL 先转成有符号 64 位整数。无符号 DECIMAL 和 MariaDB 可使用完整的无符号值域。
      const usesSignedCopy = target.context.dialect === 'mysql' && before.kind === 'decimal' && !before.unsigned &&
        after.kind === 'integer' && after.type === 'BIGINT' && after.unsigned;
      if (retained !== undefined) {
        if (!/^[+-]?\d+(?:\.\d+)?$/.test(retained)) throw Error('目标字段「' + name + '」的原默认值无法核对，未发送 ALTER');
        const literal = '(' + retained + (retained.includes('.') ? '' : '.0') + ')';
        defaults.push({ name, sql: numericCapacityPredicate(literal, before, after, false) });
      }
      return [{ name, sql: numericCapacityPredicate(column, before, after, usesSignedCopy),
        note: usesSignedCopy ? '。MySQL 在这条 ALTER 中可无损转换的整数范围为 0 到 ' + tableAutoIncrementMaximum('BIGINT') : '' }];
    }
    throw Error('无法确认字段「' + name + '」的目标值域，未发送 ALTER');
  });
  if (defaults.length) {
    const cases = defaults.map(({ sql }, index) => 'WHEN (' + sql + ') THEN ' + (index + 1)).join(' ');
    const { rows, fields } = await structureTaskQuery<{ matched: unknown }[]>(context, 'SELECT CASE ' + cases + ' ELSE 0 END AS matched');
    const raw = rows[0]?.matched;
    const invalid = typeof raw === 'number' || typeof raw === 'string' ? Number(raw) : NaN;
    if (fields.length !== 1 || fields[0].name !== 'matched' || rows.length !== 1 || !Number.isInteger(invalid) || invalid < 0 || invalid > defaults.length)
      throw Error('无法核对目标字段的原默认值，未发送 ALTER');
    if (invalid) throw Error('目标字段「' + defaults[invalid - 1].name + '」的原默认值无法无损转换，请一并同步默认值，未发送 ALTER');
  }
  if (!predicates.length) return;
  const match = predicates.map(({ sql }, index) => 'WHEN ' + sql + ' THEN ' + (index + 1)).join(' ');
  const { rows, fields } = await structureTaskQuery<{ matched: unknown }[]>(context, 'SELECT CASE ' + match + ' END AS matched FROM ' +
    qualified(target.target.database, target.target.table) + ' WHERE ' + predicates.map(({ sql }) => sql).join(' OR ') + ' LIMIT 1');
  if (fields.length !== 1 || fields[0].name !== 'matched' || rows.length > 1) throw Error('无法确认目标字段的值域核对结果，未发送 ALTER');
  if (rows.length) {
    const raw = rows[0].matched;
    const ordinal = typeof raw === 'number' || typeof raw === 'string' ? Number(raw) : 0;
    if (!Number.isInteger(ordinal) || ordinal < 1 || ordinal > predicates.length) throw Error('无法确认目标字段的值域核对结果，未发送 ALTER');
    const { name, note, columnMembers } = predicates[ordinal - 1];
    if (columnMembers) throw Error('目标字段「' + name + '」仍有将移除的候选值或历史无效值，未发送 ALTER');
    throw Error('目标字段「' + name + '」存在无法无损存入新类型的值，未发送 ALTER' + (note ?? ''));
  }
}

/** 精确识别 MySQL 返回的类型弃用提示，保留警告数量。数据转换警告仍要求单独核对。 */
export async function schemaCapacityWarningsVerified(context: StructureTaskContext, source: SchemaComparisonSnapshot,
  preview: SchemaComparePreview, warningCount: number | null): Promise<boolean> {
  if (warningCount === 0) return true;
  if (source.context.dialect !== 'mysql' || !warningCount || warningCount < 0) return false;
  const document = structureDocumentOf(source);
  const changedUnsignedDecimals = preview.statements.filter(statement => {
    if (!statement.numericConversion) return false;
    const column = document.columnsByName.get(statement.name);
    const type = column && editableColumnType(column, source.context);
    return type?.kind === 'decimal' && type.unsigned;
  }).length;
  if (warningCount > changedUnsignedDecimals) return false;
  const { rows } = await structureTaskQuery<{ Level: unknown; Code: unknown; Message: unknown }[]>(context, 'SHOW WARNINGS LIMIT ' + warningCount);
  return rows.length === warningCount && rows.every(row => row.Level === 'Warning' && (row.Code === 1681 || row.Code === '1681') &&
    row.Message === 'UNSIGNED for decimal and floating point data types is deprecated and support for it will be removed in a future release.');
}

/** 扩容和转码都可能使 MariaDB 缩短普通索引或改用 HASH。按执行端的实际能力核对完整键。 */
export async function assertSchemaCapacityIndexes(context: StructureTaskContext, source: SchemaComparisonSnapshot,
  target: SchemaComparisonSnapshot, preview: SchemaComparePreview): Promise<void> {
  const resizing = new Map(preview.statements.filter(statement => statement.increasesCapacity || needsSchemaCapacityValueCheck(statement))
    .map(statement => [statement.renameColumnFrom ?? statement.name, statement.name]));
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
    const finalName = resizing.get(name) ?? name;
    const column = (useSource ? sourceDoc : targetDoc).columnsByName.get(finalName);
    const encoding = snapshot.encodings.find(value => value.name === finalName);
    return column ? { rawType: column.type.raw, charset: encoding?.charset ?? null, parsed: editableColumnType(column, snapshot.context, encoding) } : undefined;
  }, pageSize, finalFormat, charsets, changesFormat ? '目标行格式的键长度上限' : '目标键长度上限');
}
