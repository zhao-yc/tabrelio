import type { SchemaComparePreview } from '../shared/schemaCompare';
import type { TableColumnDefinition } from '../shared/tableColumnPatches';
import type { ParsedIndex } from '../shared/tableIndexPatches';
import { sameTableEncodingPair, validateTableEncodingPair, type TableEncodingPair } from '../shared/tableDefaultEncoding';
import type { SchemaComparisonSnapshot } from './schemaCompare';
import { schemaGeneratedDependents } from './schemaCompareGenerated';
import { schemaColumnWithExplicitEncoding } from './schemaCompareTableOptions';
import { structureDocumentOf, structureTaskQuery, type StructureTaskContext } from './structureDefinition';
import { tableDefinitionTokens } from './tableColumnDefinition';
import { columnEncodingRoundTrip, textColumnByteLimit } from './tableColumnEncodingSql';
import { identifier, qualified } from './sql';

export function schemaColumnCollationNames(statements: SchemaComparePreview['statements']): Set<string> {
  return new Set(statements.filter(statement => statement.columnCollation).map(statement => statement.name.toLowerCase()));
}

/** 只处理普通文本列。原定义和目录须证明完整配对，避免从排序规则名称推断字符集。 */
export function planSchemaColumnCollation(source: SchemaComparisonSnapshot, target: SchemaComparisonSnapshot,
  column: TableColumnDefinition, current: TableColumnDefinition): { before: TableEncodingPair; next: TableEncodingPair; definition: string } {
  const pair = (snapshot: SchemaComparisonSnapshot, name: string) => {
    const value = snapshot.encodings.find(item => item.name === name);
    if (!value?.charset || !value.collation) throw Error('未能核对字段当前的字符集及排序规则');
    return validateTableEncodingPair({ charset: value.charset, collation: value.collation });
  };
  const before = pair(target, current.name), next = pair(source, column.name);
  if (sameTableEncodingPair(before, next)) throw Error('字段排序规则没有实际差异');
  const text = /^(?:(?:CHAR|VARCHAR)\s*\(\s*\d+\s*\)|(?:TINY|MEDIUM|LONG)?TEXT)$/i;
  if ([column, current].some(item => !text.test(item.type.raw) || item.default.kind === 'expression' ||
      item.default.kind === 'literal' && item.default.introducer !== undefined ||
      item.attributes.some(attribute => !['nullable', 'default', 'comment', 'charset', 'collation'].includes(attribute.kind))))
    throw Error('字段编码同步需要普通 CHAR、VARCHAR 或 TEXT 列和可保真重述的默认值');
  if (before.charset !== next.charset && ([before.charset, next.charset].includes('binary') ||
      column.default.kind === 'literal' && column.default.valueType !== 'text'))
    throw Error('跨字符集同步需要普通文本列及文本默认值');
  schemaColumnWithExplicitEncoding(current, target);
  return { before, next, definition: schemaColumnWithExplicitEncoding(column, source) };
}

/** 只拦截受影响且尚未核实重建语义的索引，普通、唯一及主键由复制 ALTER 检查。 */
export function schemaColumnCollationIndexBlocks(target: SchemaComparisonSnapshot, indexes: readonly ParsedIndex[],
  statements: SchemaComparePreview['statements']): SchemaComparePreview['blocked'] {
  const names = schemaColumnCollationNames(statements);
  if (!names.size) return [];
  const affected = schemaGeneratedDependents(target, names);
  const unsupported = indexes.find(index => {
    const parts = index.parts.filter(part => part.columnName && affected.has(part.columnName.toLowerCase()) ||
      part.expressionSql && tableDefinitionTokens(part.expressionSql, target.context).some(token =>
        ['identifier', 'word'].includes(token.kind) && affected.has(token.value.toLowerCase())));
    return parts.length && (index.method !== 'BTREE' || index.opaqueReasons.length || parts.some(part => !part.columnName || part.opaqueReasons.length));
  });
  return unsupported ? statements.filter(statement => statement.columnCollation).map(statement => ({
    category: 'columns', name: statement.name, reasons: ['受影响的索引「' + unsupported.name + '」尚不能核对排序规则变更'],
  })) : [];
}

/** 使用目标编译目录复核编码配对和预览列定义，跨字符集时同时检查目标值。 */
export async function assertSchemaColumnCollationPlans(context: StructureTaskContext, source: SchemaComparisonSnapshot, target: SchemaComparisonSnapshot,
  statements: SchemaComparePreview['statements'], candidates: readonly TableEncodingPair[], prefix: string): Promise<void> {
  const edits = statements.filter(statement => statement.columnCollation);
  if (!edits.length) return;
  const before = structureDocumentOf(target), next = structureDocumentOf(source);
  for (const statement of edits) {
    const column = next.columnsByName.get(statement.name), current = before.columnsByName.get(statement.name);
    if (!column || !current) throw Error('字段排序规则同步的目标或来源已变化，未发送 ALTER');
    const plan = planSchemaColumnCollation(source, target, column, current);
    if (![plan.before, plan.next].every(pair => candidates.some(candidate => sameTableEncodingPair(candidate, pair))))
      throw Error('字段「' + statement.name + '」的排序规则不在目标编译目录中，未发送 ALTER');
    const expected = prefix + 'MODIFY COLUMN ' + plan.definition;
    const convertsCharset = plan.before.charset !== plan.next.charset;
    if (convertsCharset !== !!statement.columnCharset || (statement.movesColumn ? !statement.sql.startsWith(expected + ' ') : statement.sql !== expected + ';'))
      throw Error('字段排序规则与已确认的预览不一致，未发送 ALTER');
    if (convertsCharset) await assertSchemaColumnConversion(context, target, column, plan.before, plan.next);
  }
}

/** 扫描实际值并只返回首个不兼容标记。应用时在目标表锁内复核，覆盖批量预检后的并发写入。 */
async function assertSchemaColumnConversion(context: StructureTaskContext, target: SchemaComparisonSnapshot,
  column: TableColumnDefinition, before: TableEncodingPair, next: TableEncodingPair): Promise<void> {
  // 目录已确认标准 UTF-8 名称。BMP 字节表示相同，避免在 MySQL 中使用弃用的回转换表达式。
  const utf8Upgrade = before.charset === 'utf8mb3' && next.charset === 'utf8mb4';
  const { converted, mismatch } = columnEncodingRoundTrip(identifier(column.name), before.charset, next.charset, utf8Upgrade);
  const byteLimit = textColumnByteLimit(column.type.raw);
  const charLimit = Number(/^(?:VAR)?CHAR\s*\(\s*(\d+)\s*\)$/i.exec(column.type.raw.trim())?.[1]);
  if (byteLimit === undefined && !Number.isSafeInteger(charLimit)) throw Error('无法核对目标字段的字符数上限，未发送 ALTER');
  const overflow = byteLimit === undefined ? `CHAR_LENGTH(${converted}) > ${charLimit}` : `OCTET_LENGTH(${converted}) > ${byteLimit}`;
  const table = qualified(target.target.database, target.target.table);
  const { rows, fields } = await structureTaskQuery<{ matched: unknown }[]>(context,
    `SELECT 1 AS matched FROM ${table} WHERE ${mismatch} OR ${overflow} LIMIT 1`);
  if (fields.length !== 1 || fields[0].name !== 'matched' || rows.length > 1 ||
      rows.some(row => typeof row.matched !== 'number' && typeof row.matched !== 'string' || Number(row.matched) !== 1))
    throw Error('无法确认目标字符集转换预检结果，未发送 ALTER');
  if (rows.length) throw Error('目标字段「' + column.name + '」含无法在新字符集中无损存放的值，未发送 ALTER');
}
