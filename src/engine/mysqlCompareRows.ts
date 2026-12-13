import type { CellValue, DataRow } from '../shared/contracts';
import { postgresDataCompareLimits as limits, type PostgresDataCompareEndpoint as Target } from '../shared/postgresDataCompare';
import { deserializeCell, identifier, qualified, typedCellPlaceholder } from './sql';
import type { StructureTaskContext } from './structureDefinition';
import { tableDataKey, type TableCompareKeyScope } from './tableDataDifferences';

export interface MysqlCompareColumn { name: string; type: string; }
export type MysqlPageParameters = (string | number | boolean | null | Buffer)[];
export type MysqlCompareContext = StructureTaskContext & {
  page(sql: string, params: MysqlPageParameters): Promise<{ rows: DataRow[]; columns: { name: string }[]; hasMore: boolean }>;
};

export class MysqlCompareBudgetError extends Error {
  constructor(limit: 'rows' | 'bytes') {
    super('MySQL／MariaDB 比较超过每侧 ' + (limit === 'rows' ? '10,000 行' : '8 MiB') + '，请缩小筛选范围');
  }
}

const geometry = /^(?:geometry|point|linestring|polygon|multipoint|multilinestring|multipolygon|geometrycollection)\b/i;

/** 比较和锁内复核共用相同的无损二进制协议，并核对实际返回的字段。 */
export async function readMysqlCompareRows(context: MysqlCompareContext, target: Target, columns: MysqlCompareColumn[],
  where = '', params: MysqlPageParameters = [], locked = false, rowLimit: number = limits.rows): Promise<DataRow[]> {
  const projection = columns.map(({ name, type }) => {
    const field = identifier(name);
    return geometry.test(type) ? 'CAST(' + field + ' AS BINARY) AS ' + field : field;
  });
  const sql = 'SELECT ' + projection.join(', ') + ' FROM ' + qualified(target.database, target.table) +
    where + ' LIMIT ' + (rowLimit + 1) + (locked ? ' FOR UPDATE' : '');
  const end = context.commandStarted();
  try {
    const page = await context.page(sql, params);
    context.checkCancelled();
    if (page.hasMore || page.rows.length > rowLimit) throw new MysqlCompareBudgetError('rows');
    if (page.columns.length !== columns.length || page.columns.some((column, index) => column.name !== columns[index].name))
      throw Error('读取期间表结构已变化，请重新比较');
    return page.rows;
  } finally { end(); }
}

type KeyCondition = (value: CellValue, params: MysqlPageParameters) => string;

/** SQL 匹配必须覆盖客户端的精确键。索引数值使用原生类型，文本先统一编码再按字节匹配。 */
function keyCondition(column: MysqlCompareColumn): KeyCondition | undefined {
  const field = identifier(column.name), type = column.type;
  if (/^bit\b/i.test(type)) return (value, params) => {
    params.push(deserializeCell(value));
    return field + ' = ' + typedCellPlaceholder(column, value);
  };
  const decimal = /^(?:decimal|numeric)\(\d+,(\d+)\)/i.exec(type);
  if (decimal || /^(?:tinyint|smallint|mediumint|int|bigint|year)\b/i.test(type)) return (value, params) => {
    params.push(deserializeCell(value));
    // 显式 DECIMAL 避免字符串参数走 DOUBLE 比较而混淆相邻的 64 位整数。
    return field + ' = ' + (decimal ? 'CAST(? AS DECIMAL(65,' + decimal[1] + '))' : 'CAST(? AS DECIMAL(20,0))');
  };
  if (/^(?:float|double|real)\b/i.test(type)) return (value, params) => {
    params.push(deserializeCell(value));
    return field + ' = ?';
  };
  if (/^(?:char|varchar|tinytext|text|mediumtext|longtext|json|enum|set)\b/i.test(type)) return (value, params) => {
    params.push(Buffer.from(String(value), 'utf8'));
    return 'CAST(CONVERT(' + field + ' USING utf8mb4) AS BINARY) = CAST(? AS BINARY)';
  };
  if (geometry.test(type) || /^(?:binary|varbinary|tinyblob|blob|mediumblob|longblob)\b/i.test(type)) return (value, params) => {
    params.push(deserializeCell(value));
    return (geometry.test(type) ? 'CAST(' + field + ' AS BINARY)' : field) + ' = CAST(? AS BINARY)';
  };
  const temporal = /^(?:date|time|datetime|timestamp)(?:\(([0-6])\))?$/i.exec(type);
  if (temporal) return (value, params) => {
    // 二进制协议可能省略全零小数或末尾零。补成声明精度，同时保留兼容旧库的零日期。
    const [whole, fraction = ''] = String(value).split('.');
    params.push(temporal[1] ? whole + '.' + fraction.padEnd(Number(temporal[1]), '0') : whole);
    return 'CAST(' + field + ' AS BINARY) = CAST(? AS BINARY)';
  };
}

/** 原快照和写事务都按相同的键回读。多次查询共用预算，保留实际重复行给调用方检查。 */
export async function readMysqlCompareKeys(context: MysqlCompareContext, target: Target, columns: MysqlCompareColumn[],
  keys: readonly string[], scope: TableCompareKeyScope, locked = false): Promise<DataRow[]> {
  if (!scope.size) return [];
  if (!keys.length) throw Error('MySQL／MariaDB 同键回读需要至少一个匹配键');
  const fields = keys.map(name => {
    const column = columns.find(item => item.name === name);
    if (!column) throw Error('MySQL／MariaDB 比较键不在已核验的投影中');
    return column;
  });
  const types = fields.map(column => column.type);
  const identify = (row: DataRow) => tableDataKey(keys.map(name => row[name]), types);
  const conditions = fields.map(keyCondition);
  // 产品仍可比较未知的扩展类型。无法证明条件等价时保留原来的有界扫描。
  if (conditions.some(condition => !condition))
    return (await readMysqlCompareRows(context, target, columns, '', [], locked)).filter(row => scope.has(identify(row)));
  const entries = [...scope], batchSize = Math.min(128, Math.floor(1024 / fields.length));
  const rows: DataRow[] = [];
  let remainingRows = limits.rows, remainingBytes = limits.bytes;
  for (let offset = 0; offset < entries.length; offset += batchSize) {
    const batch = new Map(entries.slice(offset, offset + batchSize));
    const params: MysqlPageParameters = [];
    const where = [...batch.values()].map(values =>
      '(' + conditions.map((condition, index) => condition!(values[index], params)).join(' AND ') + ')').join(' OR ');
    const current = await readMysqlCompareRows(context, target, columns, ' WHERE ' + where, params, locked, remainingRows);
    remainingRows -= current.length;
    for (const row of current) {
      remainingBytes -= Buffer.byteLength(JSON.stringify(row));
      if (remainingBytes < 0) throw new MysqlCompareBudgetError('bytes');
      if (batch.has(identify(row))) rows.push(row);
    }
  }
  return rows;
}
