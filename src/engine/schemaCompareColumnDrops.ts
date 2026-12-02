import type { SchemaComparePreview } from '../shared/schemaCompare';
import type { TableColumnDefinitionDocument } from '../shared/tableColumnPatches';
import type { ParsedIndex } from '../shared/tableIndexPatches';
import type { SchemaComparisonSnapshot } from './schemaCompare';
import { tableDefinitionTokens } from './tableColumnDefinition';
import type { TableCheckDefinitionRead } from './tableCheckDefinition';
import { resultInsertTriggerVisibility } from './tableFilteredUpdateProtocol';
import { structureTaskQuery, type StructureTaskContext } from './structureDefinition';

type Statement = SchemaComparePreview['statements'][number];
export const isSchemaColumnDrop = (statement: Statement): boolean => statement.category === 'columns' && statement.destructive;

/** 按 ALTER 完成后的定义核对依赖，索引、CHECK 和生成列不能因删除字段而隐式改变。 */
export function schemaColumnDropBlocks(source: TableColumnDefinitionDocument, target: TableColumnDefinitionDocument,
  checks: { source: TableCheckDefinitionRead; target: TableCheckDefinitionRead },
  finalIndexes: readonly ParsedIndex[], statements: readonly Statement[],
  columnOrder: readonly string[], targetDefinitions: ReadonlySet<string>): SchemaComparePreview['blocked'] {
  const drops = statements.filter(isSchemaColumnDrop);
  if (!drops.length) return [];
  const edits = new Map(statements.filter(statement => statement.checkChange).map(statement => [statement.name, statement.checkChange]));
  const finalChecks = [
    ...checks.target.checks.filter(check => edits.get(check.name ?? '') !== 'drop' && edits.get(check.name ?? '') !== 'replace')
      .map(check => ({ check, context: target.context })),
    ...checks.source.checks.filter(check => edits.get(check.name ?? '') === 'add' || edits.get(check.name ?? '') === 'replace')
      .map(check => ({ check, context: source.context })),
  ];
  const references = new Map(drops.map(({ name }) => [name.toLowerCase(), new Set<string>()]));
  const note = (name: string, reason: string) => {
    references.get(name.toLowerCase())?.add(reason);
  };
  const noteExpression = (sql: string, context: TableColumnDefinitionDocument['context'], reason: string) => {
    for (const token of tableDefinitionTokens(sql, context)) {
      if (token.kind === 'identifier' || token.kind === 'word') note(token.value, reason);
    }
  };
  for (const index of finalIndexes) {
    const reason = '字段仍被索引「' + index.name + '」引用，请一并选择受支持的索引重建或删除';
    for (const part of index.parts) {
      if (part.columnName) note(part.columnName, reason);
      // 未选索引来自目标。所选可重建索引须使用普通列，表达式部分由目标方言解析。
      if (part.expressionSql) noteExpression(part.expressionSql, target.context, reason);
    }
  }
  const selected = new Set(statements.filter(statement => statement.category === 'columns').map(statement => statement.name));
  const unknownDependencies = new Set<string>();
  if (finalIndexes.some(index => index.opaqueReasons.length && !index.parts.length)) unknownDependencies.add('目标存在无法解析键部分的索引');
  for (const name of columnOrder) {
    const document = selected.has(name) && !targetDefinitions.has(name) ? source : target;
    const column = document.columnsByName.get(name);
    if (!column) continue;
    const reason = '字段仍被「' + column.name + '」的生成或默认表达式引用';
    const generation = column.attributes.find(attribute => attribute.kind === 'generated');
    if (generation) noteExpression(generation.raw, document.context, reason);
    if (column.default.kind === 'expression') noteExpression(column.default.sql, document.context, reason);
    if (column.default.kind === 'opaque' || column.attributes.some(attribute => attribute.kind === 'opaque'))
      unknownDependencies.add('无法完整核对字段「' + name + '」对被删除字段的依赖');
  }
  for (const { check, context } of finalChecks) {
    const reason = '字段仍用于检查约束「' + (check.name ?? check.columnName ?? '未命名') + '」';
    // 列级约束即使表达式没有引用所属列，也不能随 DROP COLUMN 隐式移除。
    if (check.columnName) note(check.columnName, reason);
    noteExpression(check.expression, context, reason);
  }
  return drops.flatMap(({ name }) => {
    const reasons = new Set([...(references.get(name.toLowerCase()) ?? []), ...unknownDependencies]);
    if (!columnOrder.length) reasons.add('目标表须保留至少一个字段');
    if (checks.target.coverage !== 'complete') reasons.add('目标 CHECK 定义无法完整核对');
    return reasons.size ? [{ category: 'columns' as const, name, reasons: [...reasons] }] : [];
  });
}

/** SHOW CREATE 不包含触发器；可见性无法确认或目标存在触发器时，不能证明删除字段不使触发器失效。 */
export async function assertSchemaColumnDropTriggers(context: StructureTaskContext, target: SchemaComparisonSnapshot): Promise<void> {
  const { rows } = await structureTaskQuery<Record<string, unknown>[]>(context, 'SHOW GRANTS');
  const unreadable = '无法完整读取目标表的触发器目录，未发送 ALTER';
  if (!Array.isArray(rows) || rows.length > 256 || Buffer.byteLength(JSON.stringify(rows)) > 512 * 1024) throw Error(unreadable);
  const grants = rows.map(row => {
    const values = Object.values(row);
    if (values.length !== 1 || typeof values[0] !== 'string') throw Error(unreadable);
    return values[0];
  });
  if (!resultInsertTriggerVisibility(grants, target.target, target.context)) throw Error(unreadable);
  const binary = (value: string) => "X'" + Buffer.from(value, 'utf8').toString('hex') + "'";
  const triggers = await structureTaskQuery<unknown[]>(context,
    'SELECT TRIGGER_NAME FROM information_schema.TRIGGERS WHERE BINARY EVENT_OBJECT_SCHEMA = ' + binary(target.target.database) +
    ' AND BINARY EVENT_OBJECT_TABLE = ' + binary(target.target.table) + ' LIMIT 1');
  if (triggers.fields.length !== 1 || triggers.fields[0].name !== 'TRIGGER_NAME' || !Array.isArray(triggers.rows)) throw Error(unreadable);
  if (triggers.rows.length) throw Error('目标表含触发器，无法确认字段删除后的依赖，未发送 ALTER');
}
