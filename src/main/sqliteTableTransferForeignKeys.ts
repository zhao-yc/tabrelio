import { sqliteCopySourceSchema, type SqliteValue } from '../engine/sqlite/protocol';
import type { SqliteDriverSession } from '../engine/sqlite/session';
import { sameSqliteTableTransferMatchKey, sameSqliteTransferForeignKey, type SqliteTransferForeignKey,
  type SqliteTransferForeignKeyRemap } from '../shared/sqliteTableCreate';
import { sqliteRelationshipName as fold, type SqliteRelationshipTable } from '../shared/sqliteRelationships';
import { readSqliteSchemaRows as read } from './sqliteSchemaExport';
import { readSqliteRelationshipTable } from './sqliteRelationships';
import { quoteSqliteIdentifier as quote, type SqliteTableBrowseControl } from './sqliteTableBrowse';
import { readSqliteTransferParent } from './sqliteTableCopyParents';
import { readSqliteTransferUniqueKeys } from './sqliteTableTransferKeys';

export class SqliteTransferForeignKeyError extends Error {}

function identity(key: SqliteRelationshipTable['foreignKeys'][number]): SqliteTransferForeignKey {
  return { table: key.referencedTable, pairs: key.columns.map((local, index) => ({ local, remote: key.referencedColumns?.[index] ?? null })) };
}

function qualified(alias: string, name: string) { return alias + '.' + quote(name); }
/** 使用父键列的亲和性及排序规则，和 SQLite 实际解析外键的方式一致。 */
function match(left: string, collation: string, right: string) {
  return `${left} COLLATE ${quote(collation)} = +${right}`;
}
function exactTuple(fields: string[]) {
  return fields.flatMap(field => [`typeof(${field})`, `CASE WHEN typeof(${field})='text' THEN CAST(${field} AS BLOB) ELSE ${field} END`])
    .map((expression, position) => `${expression} AS tuple_${position}`).join(', ');
}

/** 只读预览与写事务分别复核父表及选中行的翻译，父表在整批执行中保持只读。 */
export async function prepareSqliteTransferForeignKeys(driver: SqliteDriverSession, source: string, target: string,
  remaps: readonly SqliteTransferForeignKeyRemap[], writtenTables: ReadonlySet<string>, from: string, where: (extra?: string) => string,
  parameters: SqliteValue[], control: SqliteTableBrowseControl) {
  const columns = new Map<string, string>(), fingerprints: string[] = [], sourceKeys: string[] = [];
  if (!remaps.length) return { from, columns, fingerprints, sourceKeys };
  const left = await readSqliteRelationshipTable(driver, source, control, undefined, sqliteCopySourceSchema);
  const right = await readSqliteRelationshipTable(driver, target, control);
  const joins: string[] = [];
  for (const [index, remap] of remaps.entries()) {
    const { source: original, target: destination, sourceFields, targetKey } = remap;
    if (!left.foreignKeys.some(key => sameSqliteTransferForeignKey(identity(key), original)) ||
      !right.foreignKeys.some(key => sameSqliteTransferForeignKey(identity(key), destination)))
      throw new SqliteTransferForeignKeyError('SQLite 外键定义已变化，请重新配对');
    if (writtenTables.has(fold(destination.table))) throw new SqliteTransferForeignKeyError('用于转换外键的目标父表须已有记录，且不参与本批写入');

    const readParent = await readSqliteTransferParent(driver, original.table, original.pairs.map(pair => pair.remote), sqliteCopySourceSchema, control);
    const writeParent = await readSqliteTransferParent(driver, destination.table, destination.pairs.map(pair => pair.remote), 'main', control);
    const [choice] = await readSqliteTransferUniqueKeys(driver, writeParent.name, writeParent.columns, control, targetKey.name);
    if (!choice || !sameSqliteTableTransferMatchKey(choice.key, targetKey) || !sourceFields.every(name => readParent.columns.some(column => column.name === name)))
      throw new SqliteTransferForeignKeyError('SQLite 父表业务键已变化或配对字段不存在');

    const l = 'fk_source_' + index, r = 'fk_target_' + index;
    const incoming = original.pairs.map(pair => qualified('s', pair.local));
    const originalKeys = readParent.referenced.map(column => qualified(l, column.name));
    const resultKeys = writeParent.referenced.map(column => qualified(r, column.name));
    const leftMatch = readParent.referenced.map(({ collation }, position) => match(originalKeys[position], collation, incoming[position]));
    const rightMatch = choice.parts.map(({ column, collation }, position) =>
      match(qualified(r, column), collation, qualified(l, sourceFields[position])));
    joins.push(`LEFT JOIN ${sqliteCopySourceSchema}.${quote(readParent.name)} AS ${l} ON ${leftMatch.join(' AND ')}`,
      `LEFT JOIN main.${quote(writeParent.name)} AS ${r} ON ${rightMatch.join(' AND ')}`);

    const scopedFrom = from + ' ' + joins.join(' ');
    const complete = incoming.map(value => value + ' IS NOT NULL').join(' AND ');
    const missing = resultKeys.map(value => value + ' IS NULL').join(' OR ');
    if ((await read(driver, `SELECT 1 FROM ${scopedFrom}${where(`(${complete}) AND (${missing})`)} LIMIT 1`, parameters, 1, control)).length)
      throw new SqliteTransferForeignKeyError(`SQLite 来源或目标缺少对应父记录 ${original.table} → ${destination.table}`);
    // 只检查实际引用的父记录，拒绝多个不同来源身份在目标排序规则下折叠为同一个父键。
    const distinct = exactTuple([...resultKeys, ...originalKeys]);
    const group = resultKeys.flatMap((_, position) => ['tuple_' + position * 2, 'tuple_' + (position * 2 + 1)]).join(', ');
    if ((await read(driver, `SELECT 1 FROM (SELECT DISTINCT ${distinct} FROM ${scopedFrom}${where(`(${complete})`)})
      GROUP BY ${group} HAVING count(*)>1 LIMIT 1`, parameters, 1, control)).length)
      throw new SqliteTransferForeignKeyError(`SQLite 多条来源父记录匹配同一目标父记录 ${original.table} → ${destination.table}`);

    for (const [position, { local }] of destination.pairs.entries()) {
      const field = right.columns.find(column => fold(column.name) === fold(local));
      if (!field || field.hidden || columns.has(fold(local))) throw new SqliteTransferForeignKeyError('SQLite 转换的目标外键字段重叠或不可写');
      columns.set(fold(local), resultKeys[position]);
    }
    sourceKeys.push(...incoming);
    fingerprints.push(readParent.fingerprint, writeParent.fingerprint);
  }
  return { from: from + ' ' + joins.join(' '), columns, fingerprints, sourceKeys };
}
