import { createHash } from 'node:crypto';
import { sqliteCopySourceSchema, type SqliteValue } from '../engine/sqlite/protocol';
import type { SqliteDriverSession } from '../engine/sqlite/session';
import { sqliteRelationshipName as fold } from '../shared/sqliteRelationships';
import type { SqliteTableCopyParentPair } from '../shared/sqliteTableCreate';
import { sqliteTableImportAffinity } from '../shared/sqliteTableImport';
import { inspectSqliteTableColumnCollations } from '../shared/sqliteTableRebuildPlan';
import { readSqliteSchemaRows as read, sqliteSchemaExportLimits as limits } from './sqliteSchemaExport';
import { readSqliteTableCatalogue, type SqliteTableBrowseControl } from './sqliteTableBrowse';

type Column = { name: string; catalogueName: string; declaredType: string; primary: number; affinity: string; collation: string };
type KeyPart = { name: string; collation: string };
type Key = { origin: string; parts: (KeyPart | undefined)[] };
type Parent = { writableColumns: Awaited<ReturnType<typeof readSqliteTableCatalogue>>['columns']; columns: Map<string, Column>; primary: Column[]; keys: Key[]; rowidAlias: boolean; fingerprint: string };
type Schema = 'main' | typeof sqliteCopySourceSchema;

function ordinal(value: SqliteValue): number {
  if (!value || typeof value !== 'object' || value.type !== 'integer' || !/^\d{1,4}$/.test(value.value)) throw Error('SQLite 父表列目录无效');
  return Number(value.value);
}

/** 外键父键依赖列的声明亲和性和排序规则。目录同时保留真实唯一索引，排除部分索引和表达式键。 */
async function readParent(driver: SqliteDriverSession, table: string, schema: Schema, control: SqliteTableBrowseControl): Promise<Parent> {
  const [[relation, strict, withoutRowid] = []] = await read(driver, `SELECT type, CAST(strict AS TEXT), CAST(wr AS TEXT) FROM pragma_table_list
    WHERE schema=? AND name=? COLLATE BINARY`, [schema, table], 1, control);
  if (relation !== 'table' || strict !== '0' && strict !== '1' || withoutRowid !== '0' && withoutRowid !== '1')
    throw Error(`SQLite 配对的父表不是可用的普通表 ${table}`);
  const catalogue = await readSqliteTableCatalogue(driver, table, control, schema);
  const entries = catalogue.xinfo.map(row => ({ name: row[1] as string, declaredType: row[2] as string, primary: ordinal(row[5]), hidden: ordinal(row[6]) }));
  const collations = inspectSqliteTableColumnCollations({ table, tableSql: catalogue.schemaSql, columns: entries });
  const columns = new Map(entries.map(({ name, declaredType, primary }) => {
    const normalized = fold(name), collation = collations.get(normalized);
    if (!collation) throw Error(`SQLite 无法确认父表字段的排序规则 ${table}.${name}`);
    return [normalized, { name: normalized, catalogueName: name, declaredType, primary, collation, affinity: sqliteTableImportAffinity(declaredType, strict === '1') }];
  }));
  const rows = await read(driver, `SELECT i.name,i.origin,CAST(k.cid AS TEXT),k.name,k.coll
    FROM pragma_index_list(?,?) i JOIN pragma_index_xinfo(i.name,?) k ON k."key"=1
    WHERE i."unique"=1 AND i.partial=0 ORDER BY i.seq,k.seqno`, [table, schema, schema], limits.objects, control);
  const indexes = new Map<string, Key>();
  for (const [name, origin, cid, column, coll] of rows) {
    if (typeof name !== 'string' || typeof origin !== 'string' || typeof cid !== 'string') throw Error('SQLite 父表索引目录无效');
    let key = indexes.get(name);
    if (!key) { key = { origin, parts: [] }; indexes.set(name, key); }
    key.parts.push(!cid.startsWith('-') && typeof column === 'string' && typeof coll === 'string'
      ? { name: fold(column), collation: fold(coll) } : undefined);
  }
  const keys = [...indexes.values()], primary = [...columns.values()].filter(column => column.primary).sort((a, b) => a.primary - b.primary);
  const rowidAlias = withoutRowid === '0' && primary.length === 1 && fold(primary[0].declaredType) === 'integer' && !keys.some(key => key.origin === 'pk');
  return { writableColumns: catalogue.columns, columns, primary, keys, rowidAlias, fingerprint: createHash('sha256').update(JSON.stringify([catalogue.schemaKey, rows])).digest('hex') };
}

/** 未写父列时使用有序主键。显式父列可用顺序不同的完整唯一键，但每项必须使用列的默认排序规则。 */
function resolveKey(parent: Parent, references: readonly (string | null)[]) {
  const implicit = references.every(name => name === null);
  const columns = implicit ? parent.primary : references.map(name => name === null ? undefined : parent.columns.get(fold(name)));
  if (columns.length !== references.length || !columns.every(column => column !== undefined) || new Set(columns).size !== columns.length) return;
  if (parent.rowidAlias && columns.length === 1 && columns[0] === parent.primary[0])
    return columns.map(column => [column.name, column.affinity, column.collation, column.collation]);
  const key = implicit ? parent.keys.find(value => value.origin === 'pk' && value.parts.length === columns.length &&
    value.parts.every((part, index) => part?.name === columns[index].name)) : parent.keys.find(value => value.parts.length === columns.length &&
      new Set(value.parts.map(part => part?.name)).size === columns.length &&
      value.parts.every(part => part && columns.some(column => part.name === column.name && part.collation === column.collation)));
  if (key) return columns.map(column => [column.name, column.affinity, column.collation, key.parts.find(part => part?.name === column.name)?.collation]);
}

/** 解析 SQLite 外键实际指向的父表及有序字段。隐式父列由父表主键确定。 */
export async function readSqliteTransferParent(driver: SqliteDriverSession, table: string, references: readonly (string | null)[],
  schema: Schema, control: SqliteTableBrowseControl) {
  const [[name] = []] = await read(driver, `SELECT name FROM ${schema}.sqlite_schema WHERE type='table' AND name=? COLLATE NOCASE LIMIT 2`,
    [table], 2, control);
  if (typeof name !== 'string' || /^sqlite_/i.test(name)) throw Error(`SQLite 外键父表不可用 ${table}`);
  const parent = await readParent(driver, name, schema, control);
  const key = resolveKey(parent, references);
  if (!key) throw Error(`SQLite 无法核对外键的父键 ${name}`);
  return { name, columns: parent.writableColumns, fingerprint: parent.fingerprint,
    referenced: key.map(([column]) => parent.columns.get(column!)!).map(({ catalogueName, collation }) => ({ name: catalogueName, collation })) };
}

/** 只校验本批实际引用的已配对父表，读源与读目标均在建表能力的同一快照中。 */
export async function verifySqliteCopyParents(driver: SqliteDriverSession, children: readonly string[], pairs: readonly SqliteTableCopyParentPair[], control: SqliteTableBrowseControl) {
  const allowed = new Map(pairs.map(pair => [fold(pair.source), pair]));
  const used = new Map<string, { pair: SqliteTableCopyParentPair; left: Parent; right: Parent }>();
  for (const child of children) {
    const rows = await read(driver, `SELECT CAST(id AS TEXT),"table","to" FROM pragma_foreign_key_list(?,?) ORDER BY id,seq`,
      [child, sqliteCopySourceSchema], limits.objects, control);
    const groups = new Map<string, { parent: string; references: (string | null)[] }>();
    for (const [id, table, column] of rows) {
      if (typeof id !== 'string' || typeof table !== 'string' || column !== null && typeof column !== 'string') throw Error('SQLite 子表外键目录无效');
      const parent = fold(table);
      if (!allowed.has(parent)) continue;
      const group = groups.get(id) ?? { parent, references: [] };
      if (group.parent !== parent) throw Error('SQLite 复合外键目录无效');
      group.references.push(column); groups.set(id, group);
    }
    for (const { parent, references } of groups.values()) {
      let pairFacts = used.get(parent);
      if (!pairFacts) {
        const pair = allowed.get(parent)!;
        const left = await readParent(driver, pair.source, sqliteCopySourceSchema, control);
        const right = await readParent(driver, pair.target, 'main', control);
        pairFacts = { pair, left, right }; used.set(parent, pairFacts);
      }
      const { pair, left, right } = pairFacts;
      const sourceKey = resolveKey(left, references), targetKey = resolveKey(right, references);
      if (!sourceKey || !targetKey || JSON.stringify(sourceKey) !== JSON.stringify(targetKey))
        throw Error(`SQLite 已有父表的引用列、唯一键、亲和性或排序规则不一致 ${pair.source} → ${pair.target}`);
    }
  }
  return [...used.values()].map(({ pair, left, right }) => ({ ...pair, sourceKey: left.fingerprint, targetKey: right.fingerprint }));
}
