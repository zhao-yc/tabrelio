import type { SchemaComparePreview } from '../shared/schemaCompare';
import type { TableColumnDefinition } from '../shared/tableColumnPatches';
import type { ParsedIndex } from '../shared/tableIndexPatches';
import { sameTableEncodingPair, validateTableEncodingPair, type TableEncodingPair } from '../shared/tableDefaultEncoding';
import type { SchemaComparisonSnapshot } from './schemaCompare';
import { schemaGeneratedDependents } from './schemaCompareGenerated';
import { schemaColumnWithExplicitEncoding } from './schemaCompareTableOptions';
import { structureDocumentOf } from './structureDefinition';
import { tableDefinitionTokens } from './tableColumnDefinition';

export function schemaColumnCollationNames(statements: SchemaComparePreview['statements']): Set<string> {
  return new Set(statements.filter(statement => statement.columnCollation).map(statement => statement.name.toLowerCase()));
}

/** 只改同字符集的普通文本列；源码和目录各自证明完整配对，避免从排序规则名称推断字符集。 */
export function planSchemaColumnCollation(source: SchemaComparisonSnapshot, target: SchemaComparisonSnapshot,
  column: TableColumnDefinition, current: TableColumnDefinition): { before: TableEncodingPair; next: TableEncodingPair; definition: string } {
  const pair = (snapshot: SchemaComparisonSnapshot, name: string) => {
    const value = snapshot.encodings.find(item => item.name === name);
    if (!value?.charset || !value.collation) throw Error('未能核对字段当前的字符集及排序规则');
    return validateTableEncodingPair({ charset: value.charset, collation: value.collation });
  };
  const before = pair(target, current.name), next = pair(source, column.name);
  if (before.charset !== next.charset) throw Error('跨字符集字段需要独立转换及数据核验');
  if (sameTableEncodingPair(before, next)) throw Error('字段排序规则没有实际差异');
  const text = /^(?:(?:CHAR|VARCHAR)\s*\(\s*\d+\s*\)|(?:TINY|MEDIUM|LONG)?TEXT)$/i;
  if ([column, current].some(item => !text.test(item.type.raw) || item.default.kind === 'expression' ||
      item.default.kind === 'literal' && item.default.introducer !== undefined ||
      item.attributes.some(attribute => !['nullable', 'default', 'comment', 'charset', 'collation'].includes(attribute.kind))))
    throw Error('字段排序规则同步需要普通 CHAR、VARCHAR 或 TEXT 列和可保真重述的默认值');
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

/** 使用目标执行连接读取的编译目录，重新核对排序规则配对和预览的明确列定义。 */
export function assertSchemaColumnCollationPlans(source: SchemaComparisonSnapshot, target: SchemaComparisonSnapshot,
  statements: SchemaComparePreview['statements'], candidates: readonly TableEncodingPair[], prefix: string): void {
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
    if (statement.movesColumn ? !statement.sql.startsWith(expected + ' ') : statement.sql !== expected + ';')
      throw Error('字段排序规则与已确认的预览不一致，未发送 ALTER');
  }
}
