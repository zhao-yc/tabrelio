import type { SqliteColumnsInspectOutput } from '../shared/sqliteColumns';
import type { SqliteTableCheckEdit, SqliteTableCheckDefinition } from '../shared/sqliteTableChecks';
import { inspectSqliteTableChecks } from '../shared/sqliteTableRebuildPlan';

type Check = ReturnType<typeof inspectSqliteTableChecks>[number];

export interface SqliteCheckDifference {
  key: string;
  name: string;
  source?: string;
  target?: string;
  edit?: SqliteTableCheckEdit;
}

function checks(catalogue: SqliteColumnsInspectOutput): readonly Check[] {
  return inspectSqliteTableChecks({ table: catalogue.target.table, tableSql: catalogue.tableSql, columns: catalogue.columns });
}

function definition(check: Check): SqliteTableCheckDefinition {
  return check.location === 'column'
    ? { location: 'column', column: check.column!, name: check.names[0] ?? null, expression: check.expression }
    : { location: 'table', name: check.names[0] ?? null, expression: check.expression };
}

function name(check: Check): string | undefined {
  return check.names[0];
}

function same(left: Check, right: Check): boolean {
  return left.location === right.location && left.column === right.column &&
    JSON.stringify(left.names) === JSON.stringify(right.names) && left.expression === right.expression && left.legacyConflict === right.legacyConflict;
}

function label(check: Check): string {
  return check.names[0] ?? '匿名检查约束 #' + (check.ordinal + 1);
}

/** 仅按准确名称或匿名约束序号配对；复杂旧冲突子句不生成可执行补丁。 */
export function compareSqliteChecks(source: SqliteColumnsInspectOutput, target: SqliteColumnsInspectOutput): SqliteCheckDifference[] {
  const left = checks(source), right = checks(target), byName = new Map<string, Check[]>();
  for (const check of right) { const value = name(check); if (value) byName.set(value.toLowerCase(), [...(byName.get(value.toLowerCase()) ?? []), check]); }
  const sourceNameIndex = new Map<string, number>();
  const used = new Set<number>(), differences: SqliteCheckDifference[] = [];
  for (const check of left) {
    const named = name(check), nameKey = named?.toLowerCase(), index = nameKey ? sourceNameIndex.get(nameKey) ?? 0 : 0;
    if (nameKey) sourceNameIndex.set(nameKey, index + 1);
    const candidates = nameKey ? byName.get(nameKey) : undefined, current = nameKey ? candidates?.[index] : right[check.ordinal];
    if (current) used.add(current.ordinal);
    if (current && same(check, current)) continue;
    const differenceKey = 'check:' + (current?.ordinal ?? 'add-' + check.ordinal), sourceSql = check.sql, targetSql = current?.sql;
    const edit = check.legacyConflict !== null ? undefined : current
      ? { kind: 'replace' as const, ordinal: current.ordinal, expectedSql: current.sql, definition: definition(check) }
      : { kind: 'add' as const, definition: definition(check) };
    differences.push({ key: differenceKey, name: label(check), source: sourceSql, target: targetSql, ...(edit ? { edit } : {}) });
  }
  for (const check of right) if (!used.has(check.ordinal)) differences.push({ key: 'check:drop-' + check.ordinal, name: label(check), target: check.sql,
    edit: { kind: 'remove', ordinal: check.ordinal, expectedSql: check.sql } });
  return differences;
}
