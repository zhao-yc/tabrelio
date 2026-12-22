import { createHash } from 'node:crypto';
import { mysqlDataTransferLimits as limits } from '../shared/mysqlDataTransfer';
import type { DataRow } from '../shared/contracts';
import type { MysqlSqliteSource } from '../shared/mysqlSqliteTransfer';
import { sqliteDataCompareLimits } from '../shared/sqliteDataCompare';
import type { SqliteNetworkCompareProjection } from '../shared/sqliteNetworkCompare';
import { sqliteNetworkStorageType, type SqliteNetworkIndex } from '../shared/sqliteNetworkStructure';
import { assertTransferJsonVersion, beginMysqlTransferSource, crossEngineMysqlWhere, readTransferRows, readTransferTable, transferRowsWhere,
  type TransferContext, type TransferRowTable } from './mysqlDataTransfer';
import { identifier, qualified } from './sql';
import { collectSqliteComparisonValues, emptySqliteTransferRows, openSqliteTransferSnapshot, sqliteTransferProjection,
  type SqliteTransferDestination, type SqliteTransferReadMode,
  type SqliteTransferSnapshot } from './sqliteTransferSnapshot';
import { readStructureDefinition, structureDocumentOf, structureTaskQuery } from './structureDefinition';
import { readSqliteNetworkKeyScope, sqliteNetworkKeyPart } from './sqliteNetworkCompareKeys';
import { mysqlSqliteColumnDefault } from './sqliteNetworkColumnDefaults';
import { readSchemaCompareIndexes } from './schemaCompareIndexes';
import { readTableDefaultEncodingTail } from './tableDefaultEncodingSql';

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

/** 元数据锁内读取原生索引定义。仅投影 InnoDB 中可按完整字段重建的 B-tree 键。 */
async function readMysqlSqliteIndexes(context: TransferContext, target: MysqlSqliteSource): Promise<SqliteTransferSnapshot> {
  const read = await readStructureDefinition(context, target, true);
  const document = structureDocumentOf(read);
  const { tail, reasons } = readTableDefaultEncodingTail(document.tail.raw, document.context);
  const innodb = !reasons.length && tail.some((token, index) => token.kind === 'word' && token.value.toUpperCase() === 'ENGINE' &&
    tail[index + 1]?.value === '=' && tail[index + 2]?.value.toUpperCase() === 'INNODB');
  const declaredIndexes = readSchemaCompareIndexes(document).indexes;
  const indexes: SqliteNetworkIndex[] = declaredIndexes.filter(index => index.kind !== 'primary').map(index => ({
    name: index.name, unique: index.kind === 'unique', method: index.method ?? '—', definition: index.rawSql,
    plain: innodb && (index.kind === 'ordinary' || index.kind === 'unique') && index.method === 'BTREE' && !index.opaqueReasons.length &&
      index.attributes.every(attribute => attribute.kind === 'method' || attribute.kind === 'comment') &&
      index.parts.length > 0 && index.parts.every(part => part.columnName !== undefined && part.prefixLength === undefined && !part.opaqueReasons.length),
    parts: index.parts.map(part => ({ name: part.columnName ?? null, order: part.direction ?? 'asc' })),
  }));
  await structureTaskQuery(context, 'ROLLBACK');
  context.checkCancelled();
  return { ...emptySqliteTransferRows, sourceColumns: document.columns.map(column => column.name), kinds: [], indexes,
    primaryIndexNames: declaredIndexes.filter(index => index.kind === 'primary').map(index => index.name),
    ...(innodb ? { indexEditStamp: createHash('sha256').update(read.source).digest('hex') } : {}),
    schema: JSON.stringify([read.identity, read.source, read.encodings, read.normalizedMode, read.serverVersion]) };
}

/** 原生行摘要与扫描顺序无关，重新捕获后仍单独核对实际交给 SQLite 的文件字节。 */
export async function readMysqlSqliteSnapshot(context: TransferContext, request: MysqlSqliteSource, digestKey: Buffer,
  destination?: SqliteTransferDestination, mode?: SqliteTransferReadMode, comparison?: SqliteNetworkCompareProjection): Promise<SqliteTransferSnapshot> {
  const { table: name, database, connectionId, filter } = request, endpoint = { database, connectionId };
  await beginMysqlTransferSource(context);
  await structureTaskQuery(context, 'SELECT 1 FROM ' + qualified(database, name) + ' LIMIT 0');
  if (mode === 'indexes') return readMysqlSqliteIndexes(context, request);
  const table = await readTransferTable(context, endpoint, name, { lockedForeignKeys: true, readDefaults: mode === 'structure' });
  if (!table.serverIdentity) throw Error('无法核对 MySQL／MariaDB 来源实例');
  const columns = sqliteTransferProjection(table.columns, comparison?.columns);
  const definition = { sourceColumns: columns.map(column => column.name), kinds: columns.map(sqliteKind),
    schema: JSON.stringify([table.serverIdentity, table.definitionKey, table.mode, table.version]) };
  if (mode === 'structure') {
    await structureTaskQuery(context, 'ROLLBACK');
    context.checkCancelled();
    const primary = table.indexes.find(index => index.kind === 'primary')?.parts.map(part => part.columnName) ?? [];
    return { ...emptySqliteTransferRows, ...definition, structure: columns.map((column, index) => {
      if (column.nullable === undefined || column.hasDefault === undefined || !column.defaultDefinition)
        throw Error('网络库字段的可空性或默认值目录不完整');
      const sqliteDefault = mysqlSqliteColumnDefault(column.defaultDefinition, column, table.context);
      const primaryOrder = primary.indexOf(column.name) + 1;
      const canAlter = !column.generated && !column.onUpdate && !column.autoIncrement && !primaryOrder;
      const canAdd = canAlter && !!sqliteDefault && (column.nullable || !['none', 'null'].includes(sqliteDefault.kind));
      return { name: column.name, declaredType: column.type, nullable: column.nullable, generated: !!column.generated,
        hasDefault: column.hasDefault, primaryOrder, sqliteType: sqliteNetworkStorageType[definition.kinds[index]],
        canAlter, canAdd, ...(canAlter && sqliteDefault ? { sqliteDefault } : {}) };
    }) };
  }
  const where = comparison?.filter ? crossEngineMysqlWhere(table, comparison.filter) : filter && transferRowsWhere(table, filter, filter.group);
  const source: TransferRowTable = { ...table, columns: columns.map(column =>
    column.typeName === 'ENUM' || column.typeName === 'SET'
      ? { ...column, expression: 'HEX(CAST(' + identifier(column.name) + ' AS CHAR CHARACTER SET utf8mb4))' }
      : column) };
  assertTransferJsonVersion(table.version, [source]);
  const { sourceColumns, kinds } = definition;
  const read = (conditions: string | undefined, budget: { rows: number; bytes: number },
    accept: (row: DataRow) => void | Promise<void>) => readTransferRows(context, endpoint, source, budget, digestKey, {
    where: conditions,
    async accept(values) {
      await accept(Object.fromEntries(sourceColumns.map((name, index) => [name, sqliteValue(values[index], kinds[index])])));
    },
  });
  if (comparison?.lookup) {
    const parts = comparison.lookup.columns.map(name => {
      const index = sourceColumns.indexOf(name), column = source.columns[index], kind = kinds[index], field = identifier(name);
      const expression = kind === 'integer' ? ['BIT', 'YEAR'].includes(column.typeName) ? 'CAST(' + field + ' AS SIGNED)' : field
        : kind === 'real' ? field : 'CAST(' + column.expression + ' AS BINARY)';
      return sqliteNetworkKeyPart(kind, expression, 'mysql');
    });
    const values = await readSqliteNetworkKeyScope(comparison.lookup, definition, parts, where,
      async (conditions, budget, accept) => { const rows = await read(conditions, budget, accept); return { rows: rows.records, bytes: rows.bytes }; },
      context.checkCancelled);
    await structureTaskQuery(context, 'ROLLBACK');
    context.checkCancelled();
    return { ...emptySqliteTransferRows, ...definition, records: values.length, comparisonValues: values, comparisonKeyScopeVerified: true };
  }
  const chosen = comparison ? collectSqliteComparisonValues(sourceColumns, kinds) : undefined;
  const budget = comparison ? sqliteDataCompareLimits : limits;
  const writer = await openSqliteTransferSnapshot(context.checkCancelled, destination, chosen);
  try {
    const rows = await read(where, budget, writer.append);
    if (!rows.records && mode !== 'data') throw Error('MySQL／MariaDB 来源没有命中所选范围的记录');
    const snapshot = await writer.finish();
    await structureTaskQuery(context, 'ROLLBACK');
    context.checkCancelled();
    return { ...snapshot, ...definition, rowDigest: rows.digest };
  } finally {
    await writer.close();
  }
}
