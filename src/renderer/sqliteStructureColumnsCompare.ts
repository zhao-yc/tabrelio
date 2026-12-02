import { sqliteColumnsActionsSchema, type SqliteColumnsAction, type SqliteColumnsInspectOutput } from '../shared/sqliteColumns';
import type { SqliteTableCreateColumn } from '../shared/sqliteTableCreate';
import { inspectSqliteColumnLiteral, inspectSqliteTableColumnDefinitions } from '../shared/sqliteTableRebuildPlan';

type Catalogue = SqliteColumnsInspectOutput;
type Column = Catalogue['columns'][number];
type Declaration = ReturnType<typeof inspectSqliteTableColumnDefinitions>[number];

export interface SqliteColumnDifference {
  name: string;
  source?: string;
  target?: string;
  action?: SqliteColumnsAction;
}

const fold = (name: string) => name.replace(/[A-Z]/g, letter => letter.toLowerCase());

function describe(catalogue: Catalogue) {
  let declarations: Declaration[];
  try { declarations = inspectSqliteTableColumnDefinitions({ table: catalogue.target.table, tableSql: catalogue.tableSql, columns: catalogue.columns }); }
  catch { declarations = []; }
  return new Map(catalogue.columns.map((column, index) => [fold(column.name), { column, declaration: declarations[index] }]));
}

/** 比对原生属性以及有界的声明片段。只有可以完整还原的普通列才生成同步动作。 */
function plain(column: Column, declaration: Declaration | undefined): SqliteTableCreateColumn | undefined {
  if (!declaration?.simple || column.primaryKey !== 0 || column.hidden !== 0) return;
  const collation = declaration.collation;
  if (collation !== 'BINARY' && collation !== 'NOCASE' && collation !== 'RTRIM') return;
  const value = inspectSqliteColumnLiteral(column.defaultSql);
  if (!value) return;
  const definition: SqliteTableCreateColumn = { name: column.name, declaredType: column.declaredType, nullable: !column.notNull, default: value, collation };
  if (sqliteColumnsActionsSchema.safeParse([{ kind: 'add', column: definition }]).success) return definition;
}

function shape(column: SqliteTableCreateColumn) {
  return JSON.stringify([fold(column.declaredType), column.default, column.collation]);
}

function attributes(column: Column) {
  return JSON.stringify([column.declaredType, column.notNull, column.defaultSql, column.primaryKey, column.hidden]);
}

export function compareSqliteColumns(source: Catalogue, target: Catalogue): SqliteColumnDifference[] {
  const left = describe(source), right = describe(target);
  const differences: SqliteColumnDifference[] = [];
  for (const name of new Set([...left.keys(), ...right.keys()])) {
    const donor = left.get(name), current = right.get(name);
    const intended = donor && plain(donor.column, donor.declaration), present = current && plain(current.column, current.declaration);
    let action: SqliteColumnsAction | undefined;
    if (intended && present && shape(intended) === shape(present)) {
      if (intended.nullable === present.nullable) continue;
      if (target.capabilities.alterNullability) action = { kind: 'nullable', name: present.name, nullable: intended.nullable };
    }
    if (donor && current && donor.declaration?.sql === current.declaration?.sql && attributes(donor.column) === attributes(current.column)) continue;
    // STRICT目标的原生类型集合与普通SQLite表不同，比较界面只提供可编译的目标动作。
    if (!current && intended) {
      const type = intended.declaredType.toUpperCase();
      // STRICT的ANY保持存储类型，普通表的ANY具有NUMERIC亲和性，不能按相同类型迁移。
      if ((!target.strict || ['INT', 'INTEGER', 'REAL', 'TEXT', 'BLOB', 'ANY'].includes(type)) &&
        (type !== 'ANY' || source.strict === target.strict)) action = { kind: 'add', column: intended };
    }
    const display = (value: typeof donor) => value?.declaration?.sql ?? (value && value.column.name + ' ' + value.column.declaredType +
      (value.column.notNull ? ' NOT NULL' : '') + (value.column.defaultSql === null ? '' : ' DEFAULT ' + value.column.defaultSql));
    differences.push({ name: donor?.column.name ?? current!.column.name, source: display(donor), target: display(current),
      action: target.readOnly ? undefined : action });
  }
  return differences;
}
