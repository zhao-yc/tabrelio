import { mysqlStagedColumnName, mysqlStagedDecimal, mysqlStagedDouble, mysqlStagedTableLimits, type MysqlStagedTableInput, type MysqlStagedTableType } from '../shared/mysqlStagedTable';
import type { SqliteValue } from '../shared/sqliteInsertLiteral';
import type { PostgresRecordTransfer } from './postgresRecordTransfer';
import { queryToSqliteParameters, sqliteTransferEngine } from './sqliteRecordTransfer';

const numericSource = /^(?:(?:numeric|decimal)(?:\(\d+,\s*-?\d+\))?|newdecimal|tiny|short|int24|long|longlong)$/i;

function storageType(values: SqliteValue[], networkType?: string): MysqlStagedTableType {
  const types = new Set(values.flatMap(value => value === null ? [] : [typeof value === 'string' ? 'text' : value.type]));
  if (types.size > 1) return 'typed-json';
  if (types.has('integer')) return 'bigint';
  if (types.has('binary')) return 'binary';
  if (types.has('real')) return values.every(value => value === null || typeof value === 'object' && value.type === 'real' &&
    mysqlStagedDouble(value.value)) ? 'double' : 'typed-json';
  if (networkType && numericSource.test(networkType) && mysqlStagedDecimal(values as (string | null)[])) return 'decimal';
  return 'text';
}

/** 整批采用同一类型，超预算定点数用文本保留原值，SQLite 特殊 REAL 或混合类型用带类型 JSON 文本。 */
export function prepareMysqlStagedTable(snapshot: PostgresRecordTransfer): Pick<MysqlStagedTableInput, 'columns' | 'rows'> {
  if (snapshot.columns.length > mysqlStagedTableLimits.columns) throw Error('暂存新表最多支持 200 个字段');
  const values = queryToSqliteParameters(snapshot), network = sqliteTransferEngine(snapshot) !== 'SQLite';
  const used = new Set<string>();
  const columns = snapshot.columns.map((column, index) => {
    const fallback = `字段_${index + 1}`;
    const base = mysqlStagedColumnName.safeParse(column.name).success ? column.name : fallback;
    let name = base, suffix = 1;
    while (used.has(name.toLowerCase())) {
      const candidate = `${base}_${++suffix}`;
      name = mysqlStagedColumnName.safeParse(candidate).success ? candidate : `${fallback}_${suffix}`;
    }
    used.add(name.toLowerCase());
    return { name, type: storageType(values.map(row => row[index]), network ? column.type : undefined) };
  });
  const rows = values.map(row => row.map((value, index) => {
    if (value === null) return null;
    if (columns[index].type === 'typed-json') return JSON.stringify(typeof value === 'string' ? { type: 'text', value } : value);
    if (typeof value === 'string') return value;
    return value.type === 'binary' ? value.base64 : value.value;
  }));
  return { columns, rows };
}
