import type { SqliteColumnsInspectOutput } from '../shared/sqliteColumns';
import type { SqliteTablePrimaryKeyDefinition, SqliteTablePrimaryKeyEdit } from '../shared/sqliteTablePrimaryKey';
import { inspectSqliteTablePrimaryKey, type SqliteTablePrimaryKeySource } from '../shared/sqliteTableRebuildPlan';

type Catalogue = SqliteColumnsInspectOutput;
type PrimaryKey = SqliteTablePrimaryKeySource;

export interface SqlitePrimaryKeyDifference {
  key: 'primary-key';
  name: string;
  source?: PrimaryKey;
  target?: PrimaryKey;
  edit?: SqliteTablePrimaryKeyEdit;
}

const fold = (value: string) => value.replace(/[A-Z]/g, letter => letter.toLowerCase());

/** 主键声明只从原表完整SQL和字段目录解析，解析失败时保留差异但不构造可执行补丁。 */
function primaryKey(catalogue: Catalogue): PrimaryKey | null | undefined {
  try {
    return inspectSqliteTablePrimaryKey({ table: catalogue.target.table, tableSql: catalogue.tableSql, columns: catalogue.columns }).primaryKey;
  } catch {
    return undefined;
  }
}

function definition(source: PrimaryKey, target: Catalogue): SqliteTablePrimaryKeyDefinition | undefined {
  const columns = source.columns.map(column => {
    const targetColumn = target.columns.find(candidate => fold(candidate.name) === fold(column.column));
    if (!targetColumn || targetColumn.hidden !== 0) return;
    return { ...column, column: targetColumn.name };
  });
  if (columns.some(column => column === undefined) || source.names.length > 1) return;
  return {
    name: source.names[0] ?? null,
    location: source.location,
    columns: columns as SqliteTablePrimaryKeyDefinition['columns'],
    conflict: source.conflict,
    autoIncrement: source.autoIncrement,
  };
}

function shape(value: PrimaryKey | null | undefined): unknown {
  return value && {
    location: value.location,
    column: value.column,
    names: value.names,
    columns: value.columns,
    conflict: value.conflict,
    autoIncrement: value.autoIncrement,
  };
}

/** 按声明语义比较主键。目标字段名按不区分大小写映射，原目标SQL只用于替换/删除的并发核对。 */
export function compareSqlitePrimaryKey(source: Catalogue, target: Catalogue): SqlitePrimaryKeyDifference[] {
  const donor = primaryKey(source), current = primaryKey(target);
  if (donor === undefined || current === undefined)
    return [{ key: 'primary-key', name: donor?.names[0] ?? current?.names[0] ?? '主键', source: donor ?? undefined, target: current ?? undefined }];
  if (donor && current && JSON.stringify(shape(donor)) === JSON.stringify(shape(current))) return [];
  if (!donor && !current) return [];
  let edit: SqliteTablePrimaryKeyEdit | undefined;
  if (!target.readOnly) {
    if (!donor && current) edit = { kind: 'remove', expectedSql: current.sql };
    else if (donor) {
      const mapped = definition(donor, target);
      if (mapped) edit = current ? { kind: 'replace', expectedSql: current.sql, definition: mapped } : { kind: 'add', definition: mapped };
    }
  }
  return [{ key: 'primary-key', name: donor?.names[0] ?? current?.names[0] ?? '主键', source: donor ?? undefined, target: current ?? undefined, ...(edit ? { edit } : {}) }];
}
