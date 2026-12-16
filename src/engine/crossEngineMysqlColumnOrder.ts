import type { CrossEngineStructureOperation } from '../shared/crossEngineStructureCompare';
import { hasUnprovenBinaryDefault, tableColumnDefaultRisks, tableColumnPatchLimits } from '../shared/tableColumnPatches';
import type { SchemaComparisonSnapshot } from './schemaCompare';
import { schemaCanRenameColumns } from './schemaCompareColumnRenames';
import { identifier, qualified, SqlScriptScanner } from './sql';
import { structureDocumentOf } from './structureDefinition';
import { canRestateColumnPosition, modifiedColumnDefinitionSql } from './tableColumnPatchSql';

type ColumnOrder = Extract<CrossEngineStructureOperation, { kind: 'reorder-columns' }>;

/** 用来源的已配对顺序替换目标配对字段占据的位次，其它字段保留原序号。 */
export function planCrossEngineMysqlColumnOrder(snapshot: SchemaComparisonSnapshot, paired: readonly string[]): ColumnOrder | undefined {
  if (paired.length < 2 || new Set(paired).size !== paired.length) return;
  const document = structureDocumentOf(snapshot);
  const original = document.columns.map(column => column.name);
  const matched = new Set(paired);
  let index = 0;
  const order = original.map(name => matched.has(name) ? paired[index++] : name);
  if (index !== paired.length || order.every((name, slot) => name === original[slot])) return;
  if (!schemaCanRenameColumns(snapshot) || tableColumnDefaultRisks(document).length || document.columns.some(hasUnprovenBinaryDefault))
    throw Error('目标表版本、表选项或默认值无法证明可以保真调整字段顺序');
  const movable = new Set(document.columns.filter(column => matched.has(column.name) && canRestateColumnPosition(document, column))
    .map(column => column.name));
  const working = [...original], moved: string[] = [], clauses: string[] = [];
  for (const [slot, name] of order.entries()) {
    if (!movable.has(name)) continue;
    const previous = order[slot - 1], current = working.indexOf(name);
    if (working[current - 1] === previous) continue;
    const column = document.columnsByName.get(name)!;
    // 只重述目标已有定义。按最终顺序逐条放置，未重述的字段由其余移动自然归位。
    clauses.push('MODIFY COLUMN ' + modifiedColumnDefinitionSql(column, {}, document, true).trim() +
      (previous ? ' AFTER ' + identifier(previous) : ' FIRST'));
    moved.push(name);
    working.splice(current, 1);
    working.splice(previous ? working.indexOf(previous) + 1 : 0, 0, name);
  }
  if (!working.every((name, slot) => name === order[slot]))
    throw Error('目标字段顺序依赖于无法保真重述的字段');
  const algorithm = document.context.dialect === 'mysql' ? 'INPLACE' : 'INSTANT';
  const table = qualified(snapshot.target.database, snapshot.target.table);
  const statement = 'ALTER TABLE ' + table + '\n  ' + [...clauses, 'ALGORITHM=' + algorithm].join(',\n  ');
  const scanner = new SqlScriptScanner(document.context.mode.noBackslashEscapes, document.context.mode.ansiQuotes);
  if (Buffer.byteLength(statement) > tableColumnPatchLimits.ddlBytes || scanner.push(statement, true).length !== 1)
    throw Error('字段顺序同步须为一条有界的原生 ALTER');
  return { kind: 'reorder-columns', id: 'reorder-columns:0', name: snapshot.target.table, target: snapshot.target.table, order, moved, clauses, algorithm };
}
