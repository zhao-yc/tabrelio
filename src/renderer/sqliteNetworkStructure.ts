import type { SqliteColumnsAction, SqliteColumnsInspectOutput } from '../shared/sqliteColumns';
import type { DataCompareMapping } from '../shared/dataCompareMapping';
import { mappedColumns } from '../shared/dataCompareMapping';
import type { SqliteNetworkStructureCatalogue, SqliteNetworkStructureColumn } from '../shared/sqliteNetworkStructure';
import type { CompareSide } from '../shared/dataCompareMapping';
import type { StructureCompareReport } from '../shared/structureCompareReport';
import { sqliteTableCreateColumnSchema, sqliteTableCreateDefaultSchema, type SqliteTableCreateDefault } from '../shared/sqliteTableCreate';
import { sqliteTableRebuildChangesSchema, type SqliteTableRebuildChange } from '../shared/sqliteTableRebuild';
import { inspectSqliteColumnDefault, inspectSqliteTableColumnDefinitions } from '../shared/sqliteTableRebuildPlan';
import { postgresDdlText, postgresNewIdentifier } from '../shared/postgresCreateTable';
import { sqliteNetworkStructureZh as text } from './locales/sqliteNetworkStructure.zh-CN';

type Column = Pick<SqliteNetworkStructureColumn, 'name' | 'declaredType' | 'nullable' | 'generated' | 'hasDefault' | 'primaryOrder'>;
export type SqliteNetworkColumnAddition = { name: string; storage: 'integer' | 'real' | 'text' | 'blob'; nullable: boolean; literal?: string };
type NetworkLiteral = Pick<SqliteNetworkColumnAddition, 'storage'> & { literal: string };
export type SqliteNetworkColumnChange = { name: string; nullable?: boolean; default?: NetworkLiteral | null };
type NetworkFamily = 'mysql' | 'postgresql';
export interface SqliteNetworkStructureRow {
  source?: Column; target?: Column; network: SqliteNetworkStructureColumn | undefined;
  sqliteType?: SqliteNetworkStructureColumn['sqliteType'] | 'REAL';
  changes: string[]; add?: Extract<SqliteColumnsAction, { kind: 'add' }>; rebuild?: SqliteTableRebuildChange;
  networkAdd?: SqliteNetworkColumnAddition; networkAlter?: SqliteNetworkColumnChange;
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

function sqliteConstant(defaultSql: string | null): SqliteTableCreateDefault | undefined {
  try {
    const parsed = sqliteTableCreateDefaultSchema.safeParse(inspectSqliteColumnDefault(defaultSql));
    if (parsed.success) return parsed.data;
  } catch { /* 保留原定义，比较端不猜测 SQLite 表达式的值。 */ }
}

/** 使用声明亲和性判断可保真的默认值，STRICT ANY 必须保留原数值种类。 */
function sameDefault(source: SqliteTableCreateDefault, target: SqliteTableCreateDefault, realAffinity: boolean): boolean {
  if (source.kind === 'none' || source.kind === 'null') return target.kind === 'none' || target.kind === 'null';
  if (source.kind === 'real' && (target.kind === 'real' || realAffinity && target.kind === 'integer'))
    return Object.is(Number(source.value), Number(target.value));
  if (source.kind === 'blob' && target.kind === 'blob') return source.value.toUpperCase() === target.value.toUpperCase();
  return source.kind === target.kind && 'value' in source && 'value' in target && source.value === target.value;
}

/** 按实际配对修改 SQLite 原字段。默认值使用与目标亲和性相容的存储类型。 */
function existingSqliteChange(network: SqliteNetworkStructureColumn, target: Column, storage: string | undefined,
  strictAny: boolean, simple: boolean | undefined, defaultChanged: boolean): SqliteTableRebuildChange | undefined {
  if (!network.canAlter || !simple || target.generated || target.primaryOrder) return;
  const change: SqliteTableRebuildChange = { column: target.name };
  if (network.nullable !== target.nullable) change.notNull = !network.nullable;
  if (defaultChanged && network.sqliteDefault) {
    const value = network.sqliteDefault;
    if (value.kind === 'none' || value.kind === 'null' || value.kind === storage || strictAny) change.default = value;
  }
  if (sqliteTableRebuildChangesSchema.safeParse([change]).success) return change;
}

/** 只转移与 SQLite 声明的存储类别一致的常量，保留整数原文和二进制字节。 */
function networkLiteral(storage: SqliteNetworkColumnAddition['storage'], value: SqliteTableCreateDefault, family: NetworkFamily) {
  if (storage === 'real' && (value.kind === 'real' || value.kind === 'integer')) {
    const number = Number(value.value);
    if (!Number.isFinite(number) || Object.is(number, -0) || (value.kind === 'integer' && BigInt(number) !== BigInt(value.value))) return;
    return number.toExponential();
  }
  if (value.kind !== storage) return;
  if (family === 'postgresql' && !postgresDdlText.safeParse(value.kind === 'blob' ? '\\x' + value.value : value.value).success) return;
  if (value.kind !== 'text' || !value.value.includes('\0')) return value.value;
}

function networkAddition(column: SqliteColumnsInspectOutput['columns'][number], value: SqliteTableCreateDefault | undefined,
  family: NetworkFamily): SqliteNetworkColumnAddition | undefined {
  const { name, notNull } = column;
  const storage = networkStorage(column.declaredType);
  if (!storage || !value || (family === 'postgresql' ? !postgresNewIdentifier.safeParse(name).success
    : !/^[\u0020-\u007e\u0080-\ud7ff\ue000-\uffff]{1,64}$/u.test(name) || name.trimEnd() !== name)) return;
  const result = { name, storage, nullable: !notNull };
  if (value.kind === 'none' || value.kind === 'null') return result.nullable ? result : undefined;
  const literal = networkLiteral(storage, value, family);
  if (literal !== undefined) return { ...result, literal };
}

const integerBits: Readonly<Record<string, number>> = { tinyint: 8, smallint: 16, mediumint: 24, int: 32, integer: 32, bigint: 64 };
const largeValueBytes: Readonly<Record<string, number>> = { tiny: 255, '': 65535, medium: 16777215, long: 4294967295 };

/** 校验现有目标类型，避免缩短文字、截断二进制或把精确数值转换成更低精度。 */
function fitsNetworkLiteral(type: string, { storage, literal }: NetworkLiteral, family: NetworkFamily): boolean {
  const name = type.toLowerCase().trim();
  if (storage === 'integer') {
    const parts = /^(tinyint|smallint|mediumint|int|integer|bigint)(?:\(\d+\))?( unsigned)?$/.exec(name);
    if (!parts) return false;
    const unsigned = !!parts[2], bits = BigInt(integerBits[parts[1]]);
    const limit = 1n << (unsigned ? bits : bits - 1n), value = BigInt(literal);
    return value >= (unsigned ? 0n : -limit) && value < limit;
  }
  if (storage === 'real') {
    const match = /^(float|real|double(?: precision)?)( unsigned)?$/.exec(name);
    if (!match) return false;
    const single = name === 'real' && family === 'postgresql' || match[1] === 'float';
    const value = Number(literal);
    return (!match[2] || value >= 0) && (!single || Object.is(Math.fround(value), value));
  }
  if (storage === 'blob') {
    if (family === 'postgresql') return name === 'bytea';
    const sized = /^(binary|varbinary)\((\d+)\)$/.exec(name), bytes = literal.length / 2;
    if (sized) return sized[1] === 'binary' ? bytes === Number(sized[2]) : bytes <= Number(sized[2]);
    const large = /^(tiny|medium|long)?blob$/.exec(name);
    return !!large && bytes <= largeValueBytes[large[1] ?? ''];
  }
  const varchar = /^(?:varchar|character varying)(?:\((\d+)\))?$/.exec(name);
  if (varchar) return !varchar[1] || [...literal].length <= Number(varchar[1]);
  if (family === 'postgresql') return name === 'text';
  const large = /^(tiny|medium|long)?text$/.exec(name);
  return !!large && new TextEncoder().encode(literal).byteLength <= largeValueBytes[large[1] ?? ''];
}

function existingNetworkChange(source: Column, target: SqliteNetworkStructureColumn, value: SqliteTableCreateDefault | undefined,
  storage: SqliteNetworkColumnAddition['storage'] | undefined, defaultChanged: boolean, family: NetworkFamily): SqliteNetworkColumnChange | undefined {
  if (!target.canAlter || source.generated || source.primaryOrder) return;
  const nullable = source.nullable !== target.nullable ? source.nullable : undefined;
  let nextDefault: SqliteNetworkColumnChange['default'];
  if (defaultChanged && value) {
    if (value.kind === 'none' || value.kind === 'null') nextDefault = null;
    else if (storage) {
      const literal = networkLiteral(storage, value, family);
      if (literal !== undefined && fitsNetworkLiteral(target.declaredType, { storage, literal }, family)) nextDefault = { storage, literal };
    }
  }
  if (nullable === undefined && nextDefault === undefined) return;
  // 改变可空性时，用原生定义明确表达省略默认值的行为。
  if (nullable !== undefined && !target.hasDefault && nextDefault === undefined && family === 'mysql') nextDefault = null;
  return { name: target.name, nullable, default: nextDefault };
}

/** 显式配对优先，同名字段只补未占用的位置。原生类型和存储投影分别显示。 */
export function compareSqliteNetworkStructure(sqlite: SqliteColumnsInspectOutput, server: SqliteNetworkStructureCatalogue,
  sqliteSide: CompareSide, mapping: DataCompareMapping, family?: NetworkFamily): SqliteNetworkStructureRow[] {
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
  const localDefaults = new Map(sqlite.columns.map(column => [column.name, sqliteConstant(column.defaultSql)]));
  const definitions = new Map<string, ReturnType<typeof inspectSqliteTableColumnDefinitions>[number]>();
  try {
    for (const definition of inspectSqliteTableColumnDefinitions({ table: sqlite.target.table, tableSql: sqlite.tableSql, columns: sqlite.columns }))
      definitions.set(definition.name, definition);
  } catch { /* 声明无法解析时，保留字段目录和比较结果。 */ }
  const outbound = new Map<string, SqliteNetworkColumnAddition>();
  if (sqliteSide === 'source' && family) {
    for (const column of sqlite.columns) {
      const definition = definitions.get(column.name);
      if (!definition?.simple || definition.collation !== 'BINARY' || column.primaryKey || serverNames.has(fold(column.name))) continue;
      const addition = networkAddition(column, localDefaults.get(column.name), family);
      if (addition) outbound.set(column.name, addition);
    }
  }

  function row(source?: Column, target?: Column): SqliteNetworkStructureRow {
    const sqliteColumn = sqliteSide === 'source' ? source : target;
    const serverName = (sqliteSide === 'source' ? target : source)?.name;
    const network = serverName === undefined ? undefined : remote.get(serverName);
    // 普通 SQLite 表中的 ANY 有数值亲和性。带 REAL 默认值的列使用 REAL，保持整数形浮点数的存储类别。
    const projectedType = network?.sqliteType === 'ANY' && network.sqliteDefault?.kind === 'real' && !sqlite.strict ? 'REAL' : network?.sqliteType;
    const changes: string[] = [];
    let rebuild: SqliteTableRebuildChange | undefined;
    let networkAlter: SqliteNetworkColumnChange | undefined;
    if (!source || !target) changes.push(text.missing);
    else if (network && sqliteColumn) {
      if (source.name !== target.name) changes.push(text.names);
      if (sqliteColumn.declaredType.trim().toUpperCase() !== projectedType) changes.push(text.type);
      if (source.nullable !== target.nullable) changes.push(text.nullable);
      if (source.generated !== target.generated) changes.push(text.generated);
      const localDefault = localDefaults.get(sqliteColumn.name), storage = networkStorage(sqliteColumn.declaredType);
      const strictAny = sqlite.strict && sqliteColumn.declaredType.trim().toUpperCase() === 'ANY';
      // MySQL 无符号 BIGINT 向 SQLite 投影为文本。反向提交的有符号整数若在此范围内仍按原数值比较。
      const comparedLocal = localDefault?.kind === 'integer' && sqliteSide === 'source' && family === 'mysql' &&
        /^bigint(?:\(\d+\))? unsigned$/i.test(network.declaredType) ? { kind: 'text' as const, value: localDefault.value } : localDefault;
      const defaultChanged = network.sqliteDefault && comparedLocal
        ? !sameDefault(network.sqliteDefault, comparedLocal, storage === 'real')
        : source.hasDefault !== target.hasDefault || !!network.sqliteDefault && !localDefault;
      if (defaultChanged) changes.push(text.defaultValue);
      if (sqliteSide === 'target' && !sqlite.readOnly) rebuild = existingSqliteChange(network, sqliteColumn, storage,
        strictAny, definitions.get(sqliteColumn.name)?.simple, defaultChanged);
      if (sqliteSide === 'source' && family && definitions.get(sqliteColumn.name)?.simple)
        networkAlter = existingNetworkChange(sqliteColumn, network, localDefault, storage, defaultChanged, family);
    }
    const mayAdd = sqliteSide === 'target' && !target && !sqlite.readOnly && network?.canAdd &&
      !names.has(fold(network.name)) && serverNames.get(fold(network.name)) === 1;
    const column = mayAdd && network ? sqliteTableCreateColumnSchema.safeParse({
      name: network.name, declaredType: projectedType ?? network.sqliteType, nullable: network.nullable, default: network.sqliteDefault ?? { kind: 'none' },
    }) : undefined;
    const networkAdd = source && !target ? outbound.get(source.name) : undefined;
    return { source, target, network, sqliteType: projectedType, changes, ...(column?.success ? { add: { kind: 'add', column: column.data } } : {}), ...(rebuild ? { rebuild } : {}),
      ...(networkAdd ? { networkAdd } : {}), ...(networkAlter ? { networkAlter } : {}) };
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
