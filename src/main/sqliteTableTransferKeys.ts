import type { SqliteDriverSession } from '../engine/sqlite/session';
import { sqliteTableTransferMatchKeySchema, type SqliteTableTransferMatchKey } from '../shared/sqliteTableCreate';
import { readSqliteSchemaRows } from './sqliteSchemaExport';
import type { SqliteTableBrowseControl } from './sqliteTableBrowse';

interface KeyPart { column: string; collation: string; }
interface TransferKey { key: SqliteTableTransferMatchKey; parts: KeyPart[]; }
const partsLimit = 4096;
export class SqliteTransferKeyLimitError extends Error {
  constructor() { super('SQLite 传输唯一键目录超过读取预算'); }
}

/** 只读取完整的普通 UNIQUE 键，忽略辅助列。表达式、部分索引和不可写字段不属于匹配候选。 */
export async function readSqliteTransferUniqueKeys(driver: SqliteDriverSession, table: string,
  columns: readonly { name: string; generated?: boolean }[], control: Pick<SqliteTableBrowseControl, 'check'>, index?: string): Promise<TransferKey[]> {
  const rows = await readSqliteSchemaRows(driver, `SELECT i.name, x.name, x.coll, CAST(x.cid AS TEXT), CAST(x.seqno AS TEXT)
    FROM pragma_index_list(?, 'main') AS i JOIN pragma_index_xinfo(i.name, 'main') AS x
    WHERE i."unique"=1 AND i.origin IN ('c','u') AND i.partial=0 AND x."key"=1${index === undefined ? '' : ' AND i.name=? COLLATE BINARY'}
    ORDER BY i.name COLLATE BINARY, x.seqno LIMIT ${partsLimit + 1}`,
  index === undefined ? [table] : [table, index], partsLimit + 1, control);
  if (rows.length > partsLimit) throw new SqliteTransferKeyLimitError();

  const writable = new Set(columns.filter(column => !column.generated).map(column => column.name));
  const groups = new Map<string, typeof rows>();
  for (const row of rows) {
    const name = row[0];
    if (typeof name !== 'string') throw Error('SQLite 传输唯一键目录无效');
    const group = groups.get(name) ?? [];
    group.push(row);
    groups.set(name, group);
  }
  const keys: TransferKey[] = [];
  for (const [name, group] of groups) {
    const parts: KeyPart[] = [];
    for (const [, column, collation, cid, sequence] of group) {
      if (typeof column !== 'string' || !writable.has(column) || typeof collation !== 'string' || !collation ||
        typeof cid !== 'string' || !/^\d+$/.test(cid) || sequence !== String(parts.length)) break;
      parts.push({ column, collation });
    }
    if (parts.length !== group.length) continue;
    const key = sqliteTableTransferMatchKeySchema.safeParse({ name, columns: parts.map(part => part.column) });
    if (key.success) keys.push({ key: key.data, parts });
  }
  return keys;
}
