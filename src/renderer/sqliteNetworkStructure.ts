import type { SqliteColumnsAction, SqliteColumnsInspectOutput } from '../shared/sqliteColumns';
import type { DataCompareMapping } from '../shared/dataCompareMapping';
import { mappedColumns } from '../shared/dataCompareMapping';
import type { SqliteNetworkStructureCatalogue, SqliteNetworkStructureColumn } from '../shared/sqliteNetworkStructure';
import type { CompareSide } from '../shared/dataCompareMapping';
import type { StructureCompareReport } from '../shared/structureCompareReport';
import { sqliteTableCreateColumnSchema, sqliteTableCreateDefaultSchema } from '../shared/sqliteTableCreate';
import { inspectSqliteColumnDefault, inspectSqliteTableColumnDefinitions } from '../shared/sqliteTableRebuildPlan';
import { postgresDdlText, postgresNewIdentifier } from '../shared/postgresCreateTable';
import { sqliteNetworkStructureZh as text } from './locales/sqliteNetworkStructure.zh-CN';

type Column = Pick<SqliteNetworkStructureColumn, 'name' | 'declaredType' | 'nullable' | 'generated' | 'hasDefault' | 'primaryOrder'>;
export type SqliteNetworkColumnAddition = { name: string; storage: 'integer' | 'real' | 'text' | 'blob'; nullable: boolean; literal?: string };
export interface SqliteNetworkStructureRow {
  source?: Column; target?: Column; network: SqliteNetworkStructureColumn | undefined;
  sqliteType?: SqliteNetworkStructureColumn['sqliteType'] | 'REAL';
  changes: string[]; add?: Extract<SqliteColumnsAction, { kind: 'add' }>; networkAdd?: SqliteNetworkColumnAddition;
}
const fold = (value: string) => value.replace(/[A-Z]/g, c => c.toLowerCase());

function targetsByName(columns: readonly Column[]) {
  return new Map(columns.map(column => [column.name, column]));
}

/** SQLite 的整数用有符号 64 位类型，文本和二进制声明中的长度不作为目标上限。 */
function networkStorage(declared: string): SqliteNetworkColumnAddition['storage'] | undefined {
  const type = declared.trim().toUpperCase().replace(/\s+/g, ' ');
  if (/^(?:INT|INTEGER|TINYINT|SMALLINT|MEDIUMINT|BIGINT|INT2|INT8)$/.test(type)) return 'integer';
  if (/^(?:REAL|DOUBLE(?: PRECISION)?|FLOAT)$/.test(type)) return 'real';
  if (/^(?:TEXT|CLOB|(?:VAR)?CHAR(?:ACTER)?|NCHAR|NVARCHAR|VARYING CHARACTER|NATIVE CHARACTER)(?:\s*\(\s*\d+\s*\))?$/.test(type)) return 'text';
  if (type === 'BLOB') return 'blob';
}

/** 只转移可证明与源字段存储类别一致的常量。保留整数文字和 BLOB 字节。 */
function networkAddition(column: SqliteColumnsInspectOutput['columns'][number], family: 'mysql' | 'postgresql'): SqliteNetworkColumnAddition | undefined {
  const { name, notNull } = column;
  const storage = networkStorage(column.declaredType);
  if (!storage || (family === 'postgresql' ? !postgresNewIdentifier.safeParse(name).success
    : !/^[\u0020-\u007e\u0080-\ud7ff\ue000-\uffff]{1,64}$/u.test(name) || name.trimEnd() !== name)) return;
  const result = { name, storage, nullable: !notNull };
  let parsed: ReturnType<typeof sqliteTableCreateDefaultSchema.safeParse>;
  try { parsed = sqliteTableCreateDefaultSchema.safeParse(inspectSqliteColumnDefault(column.defaultSql)); }
  catch { return; }
  if (!parsed.success) return;
  const value = parsed.data;
  if (value.kind === 'none' || value.kind === 'null') return result.nullable ? result : undefined;
  if (storage === 'real' && (value.kind === 'real' || value.kind === 'integer')) {
    const number = Number(value.value);
    if (!Number.isFinite(number) || Object.is(number, -0) || (value.kind === 'integer' && BigInt(number) !== BigInt(value.value))) return;
    return { ...result, literal: number.toExponential() };
  }
  if (value.kind !== storage) return;
  if (family === 'postgresql' && !postgresDdlText.safeParse(value.kind === 'blob' ? '\\x' + value.value : value.value).success) return;
  return { ...result, literal: value.value };
}

/** 显式配对优先，同名字段只补未占用的位置。原生类型和存储投影分别显示。 */
export function compareSqliteNetworkStructure(sqlite: SqliteColumnsInspectOutput, server: SqliteNetworkStructureCatalogue,
  sqliteSide: CompareSide, mapping: DataCompareMapping, family?: 'mysql' | 'postgresql'): SqliteNetworkStructureRow[] {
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
  const outbound = new Map<string, SqliteNetworkColumnAddition>();
  if (sqliteSide === 'source' && family) try {
    const definitions = new Map(inspectSqliteTableColumnDefinitions({ table: sqlite.target.table, tableSql: sqlite.tableSql, columns: sqlite.columns })
      .map(definition => [definition.name, definition]));
    for (const column of sqlite.columns) {
      const definition = definitions.get(column.name);
      if (!definition?.simple || definition.collation !== 'BINARY' || column.primaryKey || serverNames.has(fold(column.name))) continue;
      const addition = networkAddition(column, family);
      if (addition) outbound.set(column.name, addition);
    }
  } catch { /* 目录仍可比较，无法确认的声明不生成目标补列。 */ }

  function row(source?: Column, target?: Column): SqliteNetworkStructureRow {
    const sqliteColumn = sqliteSide === 'source' ? source : target;
    const serverName = (sqliteSide === 'source' ? target : source)?.name;
    const network = serverName === undefined ? undefined : remote.get(serverName);
    // 普通 SQLite 表中的 ANY 有数值亲和性。带 REAL 默认值的列使用 REAL，保持整数形浮点数的存储类别。
    const projectedType = network?.sqliteType === 'ANY' && network.sqliteDefault?.kind === 'real' && !sqlite.strict ? 'REAL' : network?.sqliteType;
    const changes: string[] = [];
    if (!source || !target) changes.push(text.missing);
    else if (network && sqliteColumn) {
      if (source.name !== target.name) changes.push(text.names);
      if (sqliteColumn.declaredType.trim().toUpperCase() !== projectedType) changes.push(text.type);
      if (source.nullable !== target.nullable) changes.push(text.nullable);
      if (source.generated !== target.generated) changes.push(text.generated);
      if (source.hasDefault !== target.hasDefault) changes.push(text.defaultValue);
    }
    const mayAdd = sqliteSide === 'target' && !target && !sqlite.readOnly && network?.canAdd &&
      !names.has(fold(network.name)) && serverNames.get(fold(network.name)) === 1;
    const column = mayAdd && network ? sqliteTableCreateColumnSchema.safeParse({
      name: network.name, declaredType: projectedType ?? network.sqliteType, nullable: network.nullable, default: network.sqliteDefault ?? { kind: 'none' },
    }) : undefined;
    const networkAdd = source && !target ? outbound.get(source.name) : undefined;
    return { source, target, network, sqliteType: projectedType, changes, ...(column?.success ? { add: { kind: 'add', column: column.data } } : {}),
      ...(networkAdd ? { networkAdd } : {}) };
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
  const definition = (column: Column, { network, sqliteType }: SqliteNetworkStructureRow) => {
    const { name, declaredType, nullable, generated, hasDefault, primaryOrder } = column;
    return JSON.stringify({ name, declaredType, nullable, generated, hasDefault, primaryOrder,
      ...(column === network ? { canAdd: network.canAdd, sqliteType } : {}) });
  };
  const differences: StructureCompareReport['differences'] = rows.filter(row => row.changes.length).map(row => ({
    category: 'columns', name: (row.source ?? row.target)!.name, status: row.target ? row.source ? 'changed' : 'removed' : 'added',
    source: row.source && { definition: definition(row.source, row) },
    target: row.target && { definition: definition(row.target, row) },
    changedProperties: row.changes,
  }));
  const key = sqliteNetworkPrimary(rows);
  if (!key.same) differences.push({ category: 'primary', name: text.primary, status: 'changed',
    source: { definition: JSON.stringify(key.source) }, target: { definition: JSON.stringify(key.target) } });
  return differences;
}
