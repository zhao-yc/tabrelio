import type { SqliteColumnsInspectOutput } from '../shared/sqliteColumns';
import type { SqliteTableUniqueEdit, SqliteTableUniqueDefinition } from '../shared/sqliteTableUnique';
import { inspectSqliteTableUniques } from '../shared/sqliteTableRebuildPlan';

type Unique = ReturnType<typeof inspectSqliteTableUniques>[number];

export interface SqliteUniqueDifference {
  key: string;
  name: string;
  source?: string;
  target?: string;
  edit?: SqliteTableUniqueEdit;
}

function uniques(catalogue: SqliteColumnsInspectOutput): readonly Unique[] {
  return inspectSqliteTableUniques({ table: catalogue.target.table, tableSql: catalogue.tableSql, columns: catalogue.columns });
}

function definition(unique: Unique): SqliteTableUniqueDefinition {
  return { location: unique.location, name: unique.names[0] ?? null, columns: unique.columns.map(column => ({ ...column })), conflict: unique.conflict };
}

function name(unique: Unique): string | undefined { return unique.names[0]; }

function same(left: Unique, right: Unique): boolean {
  return left.location === right.location && left.column === right.column &&
    JSON.stringify(left.names) === JSON.stringify(right.names) && JSON.stringify(left.columns) === JSON.stringify(right.columns) &&
    left.conflict === right.conflict;
}

function label(unique: Unique): string {
  return unique.names[0] ?? '匿名唯一约束 #' + (unique.ordinal + 1);
}

/** 按准确名称或匿名序号配对 UNIQUE 声明，保留目标原SQL作为替换/删除票据。 */
export function compareSqliteUniques(source: SqliteColumnsInspectOutput, target: SqliteColumnsInspectOutput): SqliteUniqueDifference[] {
  const left = uniques(source), right = uniques(target), byName = new Map<string, Unique[]>();
  for (const unique of right) { const value = name(unique); if (value) byName.set(value.toLowerCase(), [...(byName.get(value.toLowerCase()) ?? []), unique]); }
  const sourceNameIndex = new Map<string, number>(), used = new Set<number>(), differences: SqliteUniqueDifference[] = [];
  for (const unique of left) {
    const named = name(unique), nameKey = named?.toLowerCase(), index = nameKey ? sourceNameIndex.get(nameKey) ?? 0 : 0;
    if (nameKey) sourceNameIndex.set(nameKey, index + 1);
    const candidates = nameKey ? byName.get(nameKey) : undefined, current = nameKey ? candidates?.[index] : right[unique.ordinal];
    if (current) used.add(current.ordinal);
    if (current && same(unique, current)) continue;
    const differenceKey = 'unique:' + (current?.ordinal ?? 'add-' + unique.ordinal);
    const edit = current
      ? { kind: 'replace' as const, ordinal: current.ordinal, expectedSql: current.sql, definition: definition(unique) }
      : { kind: 'add' as const, definition: definition(unique) };
    differences.push({ key: differenceKey, name: label(unique), source: unique.sql, target: current?.sql, edit });
  }
  for (const unique of right) if (!used.has(unique.ordinal)) differences.push({ key: 'unique:drop-' + unique.ordinal, name: label(unique), target: unique.sql,
    edit: { kind: 'remove', ordinal: unique.ordinal, expectedSql: unique.sql } });
  return differences;
}
