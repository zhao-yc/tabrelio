import { mysqlDataTransferLimits as limits } from '../shared/mysqlDataTransfer';
import type { MysqlSqliteSource } from '../shared/mysqlSqliteTransfer';
import { sqliteDataCompareLimits } from '../shared/sqliteDataCompare';
import type { SqliteNetworkCompareProjection } from '../shared/sqliteNetworkCompare';
import { sqliteNetworkStorageType } from '../shared/sqliteNetworkStructure';
import { assertTransferJsonVersion, beginMysqlTransferSource, crossEngineMysqlWhere, readTransferRows, readTransferTable, transferRowsWhere,
  type TransferContext, type TransferRowTable } from './mysqlDataTransfer';
import { identifier, qualified } from './sql';
import { collectSqliteComparisonValues, emptySqliteTransferRows, openSqliteTransferSnapshot, sqliteTransferProjection,
  type SqliteTransferDestination, type SqliteTransferReadMode,
  type SqliteTransferSnapshot } from './sqliteTransferSnapshot';
import { structureTaskQuery } from './structureDefinition';

const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const integers = new Set(['TINYINT', 'SMALLINT', 'MEDIUMINT', 'INT', 'INTEGER', 'BIGINT', 'YEAR']);

/** 精确定点数和可能超出 SQLite 有符号整数的整列保存为 TEXT。浮点从服务器的二进制值恢复。 */
function sqliteKind(column: TransferRowTable['columns'][number]): SqliteTransferSnapshot['kinds'][number] {
  const { typeName, type } = column;
  if (column.binary) return 'blob-hex';
  if (typeName === 'FLOAT' || typeName === 'DOUBLE') return 'real';
  if (typeName === 'BIT') return /^bit\s*\(\s*64\s*\)/i.test(type) ? 'text' : 'integer';
  if (integers.has(typeName) && !(typeName === 'BIGINT' && /\bunsigned\b/i.test(type))) return 'integer';
  return 'text';
}

function sqliteValue(value: string | null, kind: SqliteTransferSnapshot['kinds'][number]) {
  if (value === null || kind === 'blob-hex') return value;
  const bytes = Buffer.from(value, 'hex');
  if (kind !== 'real') return utf8.decode(bytes);
  const float = bytes.readDoubleBE();
  return Object.is(float, -0) ? '-0' : String(float);
}

/** 原生行摘要与扫描顺序无关，重新捕获后仍单独核对实际交给 SQLite 的文件字节。 */
export async function readMysqlSqliteSnapshot(context: TransferContext, request: MysqlSqliteSource, digestKey: Buffer,
  destination?: SqliteTransferDestination, mode?: SqliteTransferReadMode, comparison?: SqliteNetworkCompareProjection): Promise<SqliteTransferSnapshot> {
  const { table: name, database, connectionId, filter } = request, endpoint = { database, connectionId };
  await beginMysqlTransferSource(context);
  await structureTaskQuery(context, 'SELECT 1 FROM ' + qualified(database, name) + ' LIMIT 0');
  const table = await readTransferTable(context, endpoint, name, { lockedForeignKeys: true });
  if (!table.serverIdentity) throw Error('无法核对 MySQL／MariaDB 来源实例');
  const columns = sqliteTransferProjection(table.columns, comparison?.columns);
  const definition = { sourceColumns: columns.map(column => column.name), kinds: columns.map(sqliteKind),
    schema: JSON.stringify([table.serverIdentity, table.definitionKey, table.mode, table.version]) };
  if (mode === 'structure') {
    await structureTaskQuery(context, 'ROLLBACK');
    context.checkCancelled();
    const primary = table.indexes.find(index => index.kind === 'primary')?.parts.map(part => part.columnName) ?? [];
    if (columns.some(column => column.nullable === undefined || column.hasDefault === undefined)) throw Error('网络库字段的可空性或默认值目录不完整');
    return { ...emptySqliteTransferRows, ...definition, structure: columns.map((column, index) => ({
      name: column.name, declaredType: column.type, nullable: column.nullable!, generated: !!column.generated,
      hasDefault: column.hasDefault!, primaryOrder: primary.indexOf(column.name) + 1,
      sqliteType: sqliteNetworkStorageType[definition.kinds[index]],
      canAdd: column.nullable === true && !column.generated && !column.hasDefault && !column.onUpdate &&
        !column.autoIncrement && !primary.includes(column.name),
    })) };
  }
  const where = comparison?.filter ? crossEngineMysqlWhere(table, comparison.filter) : filter && transferRowsWhere(table, filter, filter.group);
  const source: TransferRowTable = { ...table, columns: columns.map(column =>
    column.typeName === 'ENUM' || column.typeName === 'SET'
      ? { ...column, expression: 'HEX(CAST(' + identifier(column.name) + ' AS CHAR CHARACTER SET utf8mb4))' }
      : column) };
  assertTransferJsonVersion(table.version, [source]);
  const { sourceColumns, kinds } = definition;
  const chosen = comparison ? collectSqliteComparisonValues(sourceColumns, kinds) : undefined;
  const budget = comparison ? sqliteDataCompareLimits : limits;
  const writer = await openSqliteTransferSnapshot(context.checkCancelled, destination, chosen);
  try {
    const rows = await readTransferRows(context, endpoint, source, { rows: budget.rows, bytes: budget.bytes }, digestKey, {
      where,
      async accept(values) {
        await writer.append(Object.fromEntries(sourceColumns.map((name, index) => [name, sqliteValue(values[index], kinds[index])])));
      },
    });
    if (!rows.records && mode !== 'data') throw Error('MySQL／MariaDB 来源没有命中所选范围的记录');
    const snapshot = await writer.finish();
    await structureTaskQuery(context, 'ROLLBACK');
    context.checkCancelled();
    return { ...snapshot, ...definition, rowDigest: rows.digest };
  } finally {
    await writer.close();
  }
}
