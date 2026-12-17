import { sqliteCopySourceSchema, sqliteDriverLimits, type SqliteValue } from '../engine/sqlite/protocol';
import type { SqliteDriverSession } from '../engine/sqlite/session';
import { sameSqliteTableTransferMatchKey, sameSqliteTransferForeignKey, type SqliteTransferForeignKey,
  type SqliteTransferForeignKeyRemap, type SqliteTransferSourceFilter } from '../shared/sqliteTableCreate';
import { sqliteRelationshipName as fold, type SqliteRelationshipTable } from '../shared/sqliteRelationships';
import { readSqliteSchemaRows as read } from './sqliteSchemaExport';
import { readSqliteRelationshipTable } from './sqliteRelationships';
import { buildSqliteTransferPredicate, quoteSqliteIdentifier as quote, type SqliteTableBrowseControl } from './sqliteTableBrowse';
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

export interface SqliteTransferParentWrite {
  source: string;
  sourceFilter?: SqliteTransferSourceFilter;
  mayInsert: boolean;
  fields: ReadonlyMap<string, string>;
  from: string;
  converted: ReadonlyMap<string, ConvertedField>;
}

interface ConvertedField { expression: string; sourceFields: readonly string[]; }

export interface SqliteTransferForeignKeyCheck {
  sql: string;
  parameters: SqliteValue[];
  message: string;
}

export async function assertSqliteTransferForeignKeyCheck(driver: SqliteDriverSession, check: SqliteTransferForeignKeyCheck,
  control: SqliteTableBrowseControl) {
  if ((await read(driver, check.sql, check.parameters, 1, control)).length) throw new SqliteTransferForeignKeyError(check.message);
}

/** 预览核对已存在的父键；同批缺失键由已选父记录提供，父表写入后再核对实际键值。 */
export async function prepareSqliteTransferForeignKeys(driver: SqliteDriverSession, source: string, target: string,
  remaps: readonly SqliteTransferForeignKeyRemap[], parentWrites: ReadonlyMap<string, SqliteTransferParentWrite>, from: string, where: (extra?: string) => string,
  parameters: SqliteValue[], control: SqliteTableBrowseControl, position: number, sourceSchema: 'main' | typeof sqliteCopySourceSchema) {
  const columns = new Map<string, ConvertedField>(), fingerprints: string[] = [], sourceKeys: string[] = [];
  const deferred: SqliteTransferForeignKeyCheck[] = [];
  if (!remaps.length) return { from, columns, fingerprints, sourceKeys, deferred };
  const left = await readSqliteRelationshipTable(driver, source, control, undefined, sourceSchema);
  const right = await readSqliteRelationshipTable(driver, target, control);
  const joins: string[] = [];
  for (const [index, remap] of remaps.entries()) {
    const { source: original, target: destination, sourceFields, targetKey } = remap;
    if (!left.foreignKeys.some(key => sameSqliteTransferForeignKey(identity(key), original)) ||
      !right.foreignKeys.some(key => sameSqliteTransferForeignKey(identity(key), destination)))
      throw new SqliteTransferForeignKeyError('SQLite 外键定义已变化，请重新配对');
    const parentWrite = parentWrites.get(fold(destination.table));

    const readParent = await readSqliteTransferParent(driver, original.table, original.pairs.map(pair => pair.remote), sourceSchema, control);
    const writeParent = await readSqliteTransferParent(driver, destination.table, destination.pairs.map(pair => pair.remote), 'main', control);
    const [choice] = await readSqliteTransferUniqueKeys(driver, writeParent.name, writeParent.columns, control, targetKey.name);
    if (!choice || !sameSqliteTableTransferMatchKey(choice.key, targetKey) || !sourceFields.every(name => readParent.columns.some(column => column.name === name)))
      throw new SqliteTransferForeignKeyError('SQLite 父表业务键已变化或配对字段不存在');
    const mappingError = () => new SqliteTransferForeignKeyError(`SQLite 同批父表的来源及业务字段映射须和外键配对一致 ${readParent.name} → ${writeParent.name}`);
    if (parentWrite && fold(parentWrite.source) !== fold(readParent.name)) throw mappingError();

    // 嵌套查找父表时仍要访问外层的实际来源行，别名按批内表和外键位置区分。
    const l = `fk_source_${position}_${index}`, r = `fk_target_${position}_${index}`;
    const incoming = original.pairs.map(pair => qualified('s', pair.local));
    const originalKeys = readParent.referenced.map(column => qualified(l, column.name));
    const resultKeys = writeParent.referenced.map(column => qualified(r, column.name));
    const leftMatch = readParent.referenced.map(({ collation }, position) => match(originalKeys[position], collation, incoming[position]));
    const parentRow = readParent.referenced.map(({ name, collation }, part) => match(qualified('s', name), collation, originalKeys[part]));
    const rightMatch: string[] = [], convertedTarget: string[] = [], convertedSource: string[] = [];
    for (const [part, { column, collation }] of choice.parts.entries()) {
      const sourceField = sourceFields[part], targetField = qualified(r, column);
      if (!parentWrite || parentWrite.fields.get(fold(column)) === sourceField) {
        rightMatch.push(match(targetField, collation, qualified(l, sourceField)));
        continue;
      }
      const converted = parentWrite.converted.get(fold(column));
      if (!converted?.sourceFields.includes(sourceField)) throw mappingError();
      convertedTarget.push(`${targetField} COLLATE ${quote(collation)}`);
      convertedSource.push('+' + converted.expression);
    }
    if (parentWrite && convertedSource.length) {
      // 通过来源父键定位同一行，复用上一级的转换表达式。一次取出复合键的全部转换列。
      const key = convertedTarget.length === 1 ? convertedTarget[0] : `(${convertedTarget.join(', ')})`;
      rightMatch.push(`${key} = (SELECT ${convertedSource.join(', ')} FROM ${parentWrite.from} WHERE ${parentRow.join(' AND ')})`);
    }
    joins.push(`LEFT JOIN ${sourceSchema}.${quote(readParent.name)} AS ${l} ON ${leftMatch.join(' AND ')}`,
      `LEFT JOIN main.${quote(writeParent.name)} AS ${r} ON ${rightMatch.join(' AND ')}`);

    const scopedFrom = from + ' ' + joins.join(' ');
    const complete = incoming.map(value => value + ' IS NOT NULL').join(' AND ');
    const missing = resultKeys.map(value => value + ' IS NULL').join(' OR ');
    const boundSource = `(${complete})`;
    const pairName = `${original.table} → ${destination.table}`;
    const targetMissing = {
      sql: `SELECT 1 FROM ${scopedFrom}${where(`${boundSource} AND (${missing})`)} LIMIT 1`, parameters,
      message: `SQLite 来源或目标缺少对应父记录 ${pairName}`,
    };
    const distinct = exactTuple([...resultKeys, ...originalKeys]);
    const group = resultKeys.flatMap((_, position) => ['tuple_' + position * 2, 'tuple_' + (position * 2 + 1)]).join(', ');
    const ambiguous = {
      sql: `SELECT 1 FROM (SELECT DISTINCT ${distinct} FROM ${scopedFrom}${where(`${boundSource} AND NOT (${missing})`)})
        GROUP BY ${group} HAVING count(*)>1 LIMIT 1`, parameters,
      message: `SQLite 多条来源父记录匹配同一目标父记录 ${pairName}`,
    };
    if ((await read(driver, targetMissing.sql, parameters, 1, control)).length) {
      if (!parentWrite?.mayInsert) throw new SqliteTransferForeignKeyError(targetMissing.message);
      const filter = parentWrite.sourceFilter && buildSqliteTransferPredicate(parentWrite.sourceFilter, readParent.columns);
      const bindings = [...parameters, ...(filter?.parameters ?? [])];
      if (bindings.length > sqliteDriverLimits.columns) throw new SqliteTransferForeignKeyError('SQLite 同批父子表的筛选参数合计超限');
      // 外层来源筛选出现在子查询之前，因此先绑定子表参数，再绑定父表参数。
      const parentSelected = `EXISTS (SELECT 1 FROM ${sourceSchema}.${quote(readParent.name)} AS s
        WHERE ${[...parentRow, ...(filter ? [filter.sql] : [])].join(' AND ')})`;
      await assertSqliteTransferForeignKeyCheck(driver, {
        sql: `SELECT 1 FROM ${scopedFrom}${where(`${boundSource} AND (${missing}) AND NOT ${parentSelected}`)} LIMIT 1`,
        parameters: bindings, message: `SQLite 本批未选中所需父记录 ${pairName}`,
      }, control);
    }
    await assertSqliteTransferForeignKeyCheck(driver, ambiguous, control);
    if (parentWrite) deferred.push({ ...targetMissing, message: `SQLite 本批写入后仍缺少对应父记录 ${pairName}` }, ambiguous);

    const localSourceFields = original.pairs.map(pair => pair.local);
    for (const [position, { local }] of destination.pairs.entries()) {
      const field = right.columns.find(column => fold(column.name) === fold(local));
      if (!field || field.hidden || columns.has(fold(local))) throw new SqliteTransferForeignKeyError('SQLite 转换的目标外键字段重叠或不可写');
      columns.set(fold(local), { expression: resultKeys[position], sourceFields: localSourceFields });
    }
    sourceKeys.push(...incoming, ...sourceFields.map(name => qualified(l, name)));
    fingerprints.push(readParent.fingerprint, writeParent.fingerprint);
  }
  return { from: from + ' ' + joins.join(' '), columns, fingerprints, sourceKeys, deferred };
}
