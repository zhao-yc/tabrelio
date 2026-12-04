import type { SqliteColumnsInspectOutput } from '../shared/sqliteColumns';
import type { SqliteTableForeignKeyDefinition, SqliteTableForeignKeyEdit } from '../shared/sqliteTableForeignKeys';
import { inspectSqliteTableForeignKeys, type SqliteTableForeignKeySource } from '../shared/sqliteTableRebuildPlan';

type Catalogue = SqliteColumnsInspectOutput;
type ForeignKey = SqliteTableForeignKeySource;

export interface SqliteForeignKeyDifference {
  key: string;
  name: string;
  source?: ForeignKey;
  target?: ForeignKey;
  edit?: SqliteTableForeignKeyEdit;
}

const fold = (value: string) => value.replace(/[A-Z]/g, letter => letter.toLowerCase());

/** 外键只从准确原表声明读取。无法完整解析时保留只读差异，不按名称猜测约束。 */
function foreignKeys(catalogue: Catalogue): ForeignKey[] | undefined {
  try {
    return [...inspectSqliteTableForeignKeys({ table: catalogue.target.table, tableSql: catalogue.tableSql, columns: catalogue.columns })];
  } catch {
    return undefined;
  }
}

function shape(value: ForeignKey | undefined): unknown {
  return value && {
    location: value.location,
    column: value.column,
    names: value.names,
    columns: value.columns,
    referencedTable: value.referencedTable,
    referencedColumns: value.referencedColumns,
    onDelete: value.onDelete,
    onUpdate: value.onUpdate,
    deferral: value.deferral,
    matches: value.matches,
    onInsert: value.onInsert,
  };
}

function targetTable(source: ForeignKey, sourceTable: string, target: Catalogue, parentTables?: ReadonlyMap<string, string>): string | undefined {
  const intended = fold(source.referencedTable) === fold(sourceTable) ? target.target.table : parentTables?.get(fold(source.referencedTable)) ?? source.referencedTable;
  return target.relatedObjects.find(object => object.type === 'table' && fold(object.name) === fold(intended))?.name;
}

function definition(source: ForeignKey, sourceTable: string, target: Catalogue, parentTables?: ReadonlyMap<string, string>): SqliteTableForeignKeyDefinition | undefined {
  if (source.names.length > 1 || source.matches.length || source.onInsert.length) return;
  const parent = targetTable(source, sourceTable, target, parentTables);
  if (!parent || source.columns.some(column => !target.columns.some(candidate => fold(candidate.name) === fold(column)))) return;
  const referencedColumns = [...source.referencedColumns];
  return {
    name: source.names[0] ?? null,
    columns: source.columns.map(column => target.columns.find(candidate => fold(candidate.name) === fold(column))!.name),
    referencedTable: parent,
    referencedColumns,
    onDelete: source.onDelete,
    onUpdate: source.onUpdate,
    deferral: source.deferral,
  };
}

/** 按声明序号配对外键，保留目标原SQL用于并发核对，并把自引用绑定到目标表名。 */
export function compareSqliteForeignKeys(source: Catalogue, target: Catalogue, parentTables?: ReadonlyMap<string, string>): SqliteForeignKeyDifference[] {
  const left = foreignKeys(source), right = foreignKeys(target);
  if (!left || !right) return [{ key: 'foreign:unknown', name: '外键', source: undefined, target: undefined }];
  const differences: SqliteForeignKeyDifference[] = [];
  for (let ordinal = 0; ordinal < Math.max(left.length, right.length); ordinal++) {
    const donor = left[ordinal], current = right[ordinal];
    if (donor && current && JSON.stringify(shape(donor)) === JSON.stringify(shape(current))) continue;
    let edit: SqliteTableForeignKeyEdit | undefined;
    if (!target.readOnly) {
      if (!donor && current) edit = { kind: 'remove', ordinal, expectedSql: current.sql };
      else if (donor) {
        const mapped = definition(donor, source.target.table, target, parentTables);
        if (mapped) edit = current ? { kind: 'replace', ordinal, expectedSql: current.sql, definition: mapped } : { kind: 'add', definition: mapped };
      }
    }
    differences.push({ key: `foreign:${ordinal}`, name: donor?.names[0] ?? current?.names[0] ?? `匿名外键 #${ordinal + 1}`, source: donor, target: current, ...(edit ? { edit } : {}) });
  }
  return differences;
}
