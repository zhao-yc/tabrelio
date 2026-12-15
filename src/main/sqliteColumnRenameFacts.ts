import type { SqliteValue } from '../engine/sqlite/protocol';
import type { SqliteColumnsAction } from '../shared/sqliteColumns';

const fold = (name: string) => name.replace(/[A-Z]/g, character => character.toLowerCase());

/** 父子两端可能同批改名。按原生执行顺序推导 pragma_foreign_key_list 的两端名称。 */
export function expectedSqliteColumnRenameForeignKeys(before: SqliteValue[][],
  changes: readonly { table: string; actions: readonly SqliteColumnsAction[] }[]): SqliteValue[][] {
  const renames = changes.flatMap(({ table, actions }) => actions.flatMap(action => action.kind === 'rename'
    ? [{ table: fold(table), from: fold(action.name), to: action.newName }] : []));
  if (!renames.length) return before;
  const foreignKeys = structuredClone(before);
  const matches = (value: SqliteValue, name: string) => typeof value === 'string' && fold(value) === name;
  for (const { table, from, to } of renames) for (const row of foreignKeys) {
    if (matches(row[0], table) && matches(row[4], from)) row[4] = to;
    if (matches(row[3], table) && matches(row[5], from)) row[5] = to;
  }
  return foreignKeys;
}
