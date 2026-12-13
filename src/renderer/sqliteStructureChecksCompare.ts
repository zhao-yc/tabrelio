import type { SqliteColumnsInspectOutput } from '../shared/sqliteColumns';
import { sqliteTableCheckDefinitionSchema, type SqliteTableCheckEdit, type SqliteTableCheckDefinition } from '../shared/sqliteTableChecks';
import { bindSqliteCheckExpression, inspectSqliteTableChecks, sqliteCheckExpressionKey, sqliteCheckReferencedColumns } from '../shared/sqliteTableRebuildPlan';
import { sqliteStructureConstraintColumns } from './sqliteStructureColumnsCompare';

type Check = ReturnType<typeof inspectSqliteTableChecks>[number];

export interface SqliteCheckDifference {
  key: string;
  name: string;
  source?: string;
  target?: string;
  edit?: SqliteTableCheckEdit;
  dependencyKey?: string;
  requiredColumns?: string[];
}

function checks(catalogue: SqliteColumnsInspectOutput): readonly Check[] {
  return inspectSqliteTableChecks({ table: catalogue.target.table, tableSql: catalogue.tableSql, columns: catalogue.columns });
}

const fold = (name: string) => name.replace(/[A-Z]/g, letter => letter.toLowerCase());

function label(check: Check): string {
  return check.names[0] ?? '匿名检查约束 #' + (check.ordinal + 1);
}

function comparisonKey(check: Check, table: string, columns: readonly string[]) {
  return JSON.stringify([check.location, check.column === undefined ? null : fold(check.column), check.names,
    sqliteCheckExpressionKey(check.expression, table, columns), check.legacyConflict]);
}

function boundDefinition(check: Check, source: SqliteColumnsInspectOutput, target: SqliteColumnsInspectOutput,
  sourceColumns: readonly string[], additions: readonly string[]) {
  if (check.legacyConflict !== null || check.names.length > 1 || target.readOnly) return;
  const references = [
    ...(check.column === undefined ? [] : [check.column]),
    ...sqliteCheckReferencedColumns(check.expression, source.target.table, sourceColumns),
  ];
  const binding = sqliteStructureConstraintColumns(references, target, additions);
  if (!binding) return;
  const columns = new Map(references.map((name, index) => [fold(name), binding.names[index]]));
  const expression = bindSqliteCheckExpression(check.expression, source.target.table, target.target.table, columns);
  const name = check.names[0] ?? null;
  const definition: SqliteTableCheckDefinition = check.location === 'column'
    ? { location: 'column', column: binding.names[0], name, expression }
    : { location: 'table', name, expression };
  const parsed = sqliteTableCheckDefinitionSchema.safeParse(definition);
  if (parsed.success) return { definition: parsed.data, required: binding.required };
}

/** 先消去完全匹配的声明，再为余下同名或匿名约束生成绑定目标原文的补丁。 */
export function compareSqliteChecks(source: SqliteColumnsInspectOutput, target: SqliteColumnsInspectOutput,
  additions: readonly string[] = []): SqliteCheckDifference[] {
  const left = checks(source), right = checks(target);
  const sourceColumns = source.columns.map(column => column.name);
  const targetColumns = target.columns.map(column => column.name), byDefinition = new Map<string, Check[]>();
  for (const check of [...right].reverse()) {
    const key = comparisonKey(check, target.target.table, targetColumns);
    const matching = byDefinition.get(key) ?? [];
    matching.push(check);
    byDefinition.set(key, matching);
  }
  const used = new Set<number>();
  const unmatched = left.filter(check => {
    const current = byDefinition.get(comparisonKey(check, source.target.table, sourceColumns))?.pop();
    if (current) used.add(current.ordinal);
    return !current;
  });
  const remaining = new Map<string | null, Check[]>();
  for (const check of [...right].reverse()) {
    if (used.has(check.ordinal)) continue;
    const key = check.names[0] === undefined ? null : fold(check.names[0]);
    const matching = remaining.get(key) ?? [];
    matching.push(check);
    remaining.set(key, matching);
  }
  const differences: SqliteCheckDifference[] = [];
  for (const check of unmatched) {
    const nameKey = check.names[0] === undefined ? null : fold(check.names[0]);
    const current = remaining.get(nameKey)?.pop();
    if (current) used.add(current.ordinal);
    const difference: SqliteCheckDifference = {
      key: 'check:' + (current?.ordinal ?? 'add-' + check.ordinal), name: label(check), source: check.sql, target: current?.sql,
    };
    const bound = boundDefinition(check, source, target, sourceColumns, additions);
    if (bound) {
      difference.edit = current
        ? { kind: 'replace', ordinal: current.ordinal, expectedSql: current.sql, definition: bound.definition }
        : { kind: 'add', definition: bound.definition };
      if (bound.required.length) {
        difference.requiredColumns = bound.required;
        difference.dependencyKey = `check:${check.ordinal}`;
      }
    }
    differences.push(difference);
  }
  for (const check of right) {
    if (used.has(check.ordinal)) continue;
    differences.push({ key: 'check:drop-' + check.ordinal, name: label(check), target: check.sql,
      ...(target.readOnly ? {} : { edit: { kind: 'remove', ordinal: check.ordinal, expectedSql: check.sql } }) });
  }
  return differences;
}
