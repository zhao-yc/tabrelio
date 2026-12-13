import type { SqliteColumnsInspectOutput } from '../shared/sqliteColumns';
import type { SqliteTableCopyParentPair } from '../shared/sqliteTableCreate';
import type { SqliteTableForeignKeyDefinition, SqliteTableForeignKeyEdit } from '../shared/sqliteTableForeignKeys';
import { compileSqliteTableForeignKeys, inspectSqliteTableForeignKeys, type SqliteTableForeignKeySource } from '../shared/sqliteTableRebuildPlan';
import { compareSqliteColumns, sqliteStructureColumnAdditions, type SqliteColumnDifference } from './sqliteStructureColumnsCompare';

type Catalogue = SqliteColumnsInspectOutput;
type ForeignKey = SqliteTableForeignKeySource;

export interface SqliteForeignKeyDifference {
  key: string;
  name: string;
  source?: ForeignKey;
  target?: ForeignKey;
  edit?: SqliteTableForeignKeyEdit;
  requiredColumns?: string[];
  requiredParent?: SqliteTableCopyParentPair;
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

/** SQLite 的行内及表级外键使用相同的引用语义。复比按配对后的目标引用位置判断。 */
function shape(value: ForeignKey, table = value.referencedTable): unknown {
  return {
    names: value.names,
    columns: value.columns.map(fold),
    referencedTable: fold(table),
    referencedColumns: value.referencedColumns.map(fold),
    onDelete: value.onDelete,
    onUpdate: value.onUpdate,
    deferral: value.deferral,
    matches: value.matches,
    onInsert: value.onInsert,
  };
}

/** 按声明序号配对外键，保留目标原SQL用于并发核对，并把自引用绑定到目标表名。 */
export function compareSqliteForeignKeys(source: Catalogue, target: Catalogue, parentTables?: ReadonlyMap<string, string>,
  additions?: { columns: readonly string[]; parents?: ReadonlyMap<string, SqliteTableCopyParentPair> }): SqliteForeignKeyDifference[] {
  const left = foreignKeys(source), right = foreignKeys(target);
  if (!left || !right) return [{ key: 'foreign:unknown', name: '外键', source: undefined, target: undefined }];
  const existingColumns = new Map(target.columns.map(column => [fold(column.name), column.name]));
  const newColumns = new Map(additions?.columns.map(name => [fold(name), name]));
  const targetTables = new Map(target.relatedObjects.filter(object => object.type === 'table').map(object => [fold(object.name), object.name]));
  const differences: SqliteForeignKeyDifference[] = [];
  for (let ordinal = 0; ordinal < Math.max(left.length, right.length); ordinal++) {
    const donor = left[ordinal], current = right[ordinal];
    const parentName = donor && fold(donor.referencedTable);
    const planned = parentName && parentName !== fold(source.target.table) && additions?.parents?.get(parentName) || undefined;
    const intended = donor && (parentName === fold(source.target.table) ? target.target.table :
      planned?.target ?? parentTables?.get(parentName) ?? donor.referencedTable);
    const existingParent = intended && targetTables.get(fold(intended));
    const requiredParent = planned && !target.relatedObjects.some(object => fold(object.name) === fold(planned.target)) ? planned : undefined;
    if (donor && current && JSON.stringify(shape(donor, intended)) === JSON.stringify(shape(current))) continue;
    let edit: SqliteTableForeignKeyEdit | undefined;
    let requiredColumns: string[] = [];
    if (!target.readOnly) {
      if (!donor && current) edit = { kind: 'remove', ordinal, expectedSql: current.sql };
      else if (donor && (existingParent || requiredParent) && donor.names.length <= 1 && !donor.matches.length && !donor.onInsert.length) {
        const columns = donor.columns.map(column => existingColumns.get(fold(column)) ?? newColumns.get(fold(column)));
        if (columns.every(column => column !== undefined)) {
          const definition: SqliteTableForeignKeyDefinition = { name: donor.names[0] ?? null, columns,
            referencedTable: existingParent || requiredParent!.target, referencedColumns: [...donor.referencedColumns],
            onDelete: donor.onDelete, onUpdate: donor.onUpdate, deferral: donor.deferral };
          requiredColumns = columns.filter(column => !existingColumns.has(fold(column)));
          edit = current ? { kind: 'replace', ordinal, expectedSql: current.sql, definition } : { kind: 'add', definition };
        }
      }
    }
    differences.push({ key: `foreign:${ordinal}`, name: donor?.names[0] ?? current?.names[0] ?? `匿名外键 #${ordinal + 1}`, source: donor, target: current,
      ...(edit ? { edit, ...(requiredColumns.length ? { requiredColumns } : {}), ...(requiredParent ? { requiredParent } : {}) } : {}) });
  }
  return differences;
}

/** 只为联合同步拆出含外键的来源缺列。其它约束仍由原字段规则核对，拆出的列必须连同全部原外键提交。 */
export function compareSqliteForeignColumnAdditions(source: Catalogue, target: Catalogue, columns: SqliteColumnDifference[]) {
  if (target.readOnly) return columns;
  const existing = new Set(target.columns.map(column => fold(column.name)));
  const keys = foreignKeys(source)?.filter(key => key.columns.some(column => !existing.has(fold(column)))) ?? [];
  if (!keys.length) return columns;
  try {
    const original = { table: source.target.table, tableSql: source.tableSql, columns: source.columns };
    const { tableSql } = compileSqliteTableForeignKeys(original, keys.map(key => ({ kind: 'remove', ordinal: key.ordinal, expectedSql: key.sql })));
    const additions = new Map(sqliteStructureColumnAdditions(compareSqliteColumns({ ...source, tableSql }, target)).map(column => [fold(column.name), column]));
    return columns.map(column => {
      const name = fold(column.name);
      const addition = additions.get(name);
      const requiredForeignKeys = keys.filter(key => key.columns.some(field => fold(field) === name)).map(key => `foreign:${key.ordinal}`);
      return addition && requiredForeignKeys.length ? { ...column, action: undefined, addition, requiredForeignKeys } : column;
    });
  } catch {
    // 原生声明或拆分超过约束预算时保留原只读差异。
    return columns;
  }
}
