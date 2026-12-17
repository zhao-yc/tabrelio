import type { SqliteColumnsAction, SqliteColumnsInspectOutput } from '../shared/sqliteColumns';
import type { DataCompareMapping } from '../shared/dataCompareMapping';
import { mappedColumns } from '../shared/dataCompareMapping';
import type { SqliteNetworkStructureCatalogue, SqliteNetworkStructureColumn } from '../shared/sqliteNetworkStructure';
import type { CompareSide } from '../shared/dataCompareMapping';
import type { StructureCompareReport } from '../shared/structureCompareReport';
import { sqliteTableCreateColumnSchema } from '../shared/sqliteTableCreate';
import { sqliteNetworkStructureZh as text } from './locales/sqliteNetworkStructure.zh-CN';

type Column = Pick<SqliteNetworkStructureColumn, 'name' | 'declaredType' | 'nullable' | 'generated' | 'hasDefault' | 'primaryOrder'>;
export interface SqliteNetworkStructureRow {
  source?: Column; target?: Column; network: SqliteNetworkStructureColumn | undefined;
  changes: string[]; add?: Extract<SqliteColumnsAction, { kind: 'add' }>;
}
const fold = (value: string) => value.replace(/[A-Z]/g, c => c.toLowerCase());

function targetsByName(columns: readonly Column[]) {
  return new Map(columns.map(column => [column.name, column]));
}

/** 显式配对优先，同名字段只补未占用的位置。原生类型和存储投影分别显示。 */
export function compareSqliteNetworkStructure(sqlite: SqliteColumnsInspectOutput, server: SqliteNetworkStructureCatalogue,
  sqliteSide: CompareSide, mapping: DataCompareMapping): SqliteNetworkStructureRow[] {
  const local: Column[] = sqlite.columns.filter(column => column.hidden !== 1).map(column => ({
    name: column.name, declaredType: column.declaredType, nullable: !column.notNull, generated: column.hidden > 1,
    hasDefault: column.defaultSql !== null && !/^\s*\(*\s*null\s*\)*\s*$/i.test(column.defaultSql), primaryOrder: column.primaryKey,
  }));
  const [left, right] = sqliteSide === 'source' ? [local, server.columns] : [server.columns, local];
  mappedColumns([...left], mapping, 'source'); mappedColumns([...right], mapping, 'target');
  const aliases = new Map(mapping.map(pair => [pair.source, pair.target]));
  const claimed = new Set(aliases.values()), rightByName = targetsByName(right);
  const names = new Set(local.map(column => fold(column.name)));
  const serverNames = new Map<string, number>();
  for (const column of server.columns) serverNames.set(fold(column.name), (serverNames.get(fold(column.name)) ?? 0) + 1);
  const remote = new Map(server.columns.map(column => [column.name, column]));

  function row(source?: Column, target?: Column): SqliteNetworkStructureRow {
    const sqliteColumn = sqliteSide === 'source' ? source : target;
    const serverName = (sqliteSide === 'source' ? target : source)?.name;
    const network = serverName === undefined ? undefined : remote.get(serverName);
    const changes: string[] = [];
    if (!source || !target) changes.push(text.missing);
    else if (network && sqliteColumn) {
      if (source.name !== target.name) changes.push(text.names);
      if (sqliteColumn.declaredType.trim().toUpperCase() !== network.sqliteType) changes.push(text.type);
      if (source.nullable !== target.nullable) changes.push(text.nullable);
      if (source.generated !== target.generated) changes.push(text.generated);
      if (source.hasDefault !== target.hasDefault) changes.push(text.defaultValue);
    }
    const mayAdd = sqliteSide === 'target' && !target && !sqlite.readOnly && network?.canAdd &&
      !names.has(fold(network.name)) && serverNames.get(fold(network.name)) === 1;
    const column = mayAdd && network ? sqliteTableCreateColumnSchema.safeParse({
      name: network.name, declaredType: network.sqliteType, nullable: true, default: { kind: 'none' },
    }) : undefined;
    return { source, target, network, changes, ...(column?.success ? { add: { kind: 'add', column: column.data } } : {}) };
  }

  const pairs = left.map(source => {
    const match = aliases.get(source.name) ?? (!claimed.has(source.name) && rightByName.has(source.name) ? source.name : undefined);
    if (match !== undefined) claimed.add(match);
    return row(source, match === undefined ? undefined : rightByName.get(match));
  });
  return [...pairs, ...right.filter(column => !claimed.has(column.name)).map(target => row(undefined, target))];
}

export function sqliteNetworkPrimary(rows: SqliteNetworkStructureRow[]) {
  const ordered = (side: CompareSide) => rows.filter(row => (row[side]?.primaryOrder ?? 0) > 0)
    .sort((a, b) => a[side]!.primaryOrder - b[side]!.primaryOrder);
  const source = ordered('source'), target = ordered('target');
  return { source: source.map(row => row.source!.name), target: target.map(row => row.target!.name),
    same: source.length === target.length && source.every((row, index) => row === target[index]) };
}

export function sqliteNetworkStructureDifferences(rows: SqliteNetworkStructureRow[]): StructureCompareReport['differences'] {
  const definition = (column: Column, network?: SqliteNetworkStructureColumn) => JSON.stringify({ ...column,
    ...(network ? { sqliteType: network.sqliteType } : {}) });
  const differences: StructureCompareReport['differences'] = rows.filter(row => row.changes.length).map(row => ({
    category: 'columns', name: (row.source ?? row.target)!.name, status: row.target ? row.source ? 'changed' : 'removed' : 'added',
    source: row.source && { definition: definition(row.source, row.source === row.network ? row.network : undefined) },
    target: row.target && { definition: definition(row.target, row.target === row.network ? row.network : undefined) },
    changedProperties: row.changes,
  }));
  const key = sqliteNetworkPrimary(rows);
  if (!key.same) differences.push({ category: 'primary', name: text.primary, status: 'changed',
    source: { definition: JSON.stringify(key.source) }, target: { definition: JSON.stringify(key.target) } });
  return differences;
}
