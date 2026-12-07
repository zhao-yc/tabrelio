import type { ResultExportData } from '../shared/contracts';
import type { PostgresRecordTransfer } from './postgresRecordTransfer';
import { resultInsertZh as text } from './locales/resultInsert.zh-CN';

/** 查询来源需保留原方言，表页来源由全局快照中的 dialect 保留原驱动。 */
export function networkQueryTransferSource(snapshot: PostgresRecordTransfer | undefined) {
  const source = snapshot?.source;
  return source && 'title' in source && (!source.dialect || source.dialect === 'sqlite' || source.dialect === 'mysql' || source.dialect === 'mariadb') ? source : undefined;
}

/** PostgreSQL 表页快照不带查询正文，只能使用已冻结的表和可见字段原值。 */
export function networkTableTransferSource(snapshot: PostgresRecordTransfer | undefined) {
  const source = snapshot?.source;
  return source && 'table' in source ? source : undefined;
}

export function networkTransferSource(snapshot: PostgresRecordTransfer | undefined) {
  return networkQueryTransferSource(snapshot) ?? networkTableTransferSource(snapshot);
}

export function networkTransferSourceLabel(source: NonNullable<ReturnType<typeof networkTransferSource>>): string {
  const engine = { sqlite: 'SQLite', mysql: 'MySQL', mariadb: 'MariaDB', postgresql: 'PostgreSQL' }[source.dialect ?? 'postgresql'];
  return 'table' in source ? text.transferTableSource(engine, source.label, source.database, source.table)
    : text.transferSource(engine, source.label, source.database, source.title, source.result);
}

/** 保留数值及字节原文；网络数值列无法通用保真表示无穷、NaN 或负零，交由文本目标明确保存。 */
export function networkTransferData(snapshot: PostgresRecordTransfer): { data: ResultExportData; textOnly: ReadonlySet<string> } {
  const source = networkTransferSource(snapshot);
  const dialect = source && 'dialect' in source ? source.dialect : undefined;
  if (!source || dialect === 'sqlite' && snapshot.sqliteStorage?.length !== snapshot.rows.length) throw Error(text.invalid);
  const columns = snapshot.columns.map(({ key, name }) => ({ key, name })), textOnly = new Set<string>();
  const rows = snapshot.rows.map((row, index) => Object.fromEntries(snapshot.columns.map(({ key, type }, position) => {
    const value = row.get(key);
    if (value === undefined) throw Error(text.invalid);
    const numeric = dialect === 'sqlite' ? snapshot.sqliteStorage?.[index]?.[position] === 'r' :
      dialect === 'mysql' || dialect === 'mariadb' ? /^(?:float|double|real)\b/i.test(type) :
      /^(?:real|double precision|numeric|float4|float8)(?:\b|\()/i.test(type);
    const negativeZero = numeric && typeof value === 'number' && Object.is(value, -0);
    if (negativeZero || numeric && typeof value === 'string' && /^(?:-0|NaN|[+-]?Infinity)$/.test(value)) textOnly.add(key);
    return [key, negativeZero ? '-0' : value];
  })));
  return { data: { columns, rows, truncated: 'title' in source ? source.truncated : false }, textOnly };
}

export function networkQueryTransferData(snapshot: PostgresRecordTransfer): { data: ResultExportData; textOnly: ReadonlySet<string> } {
  if (!networkQueryTransferSource(snapshot)) throw Error(text.invalid);
  return networkTransferData(snapshot);
}
