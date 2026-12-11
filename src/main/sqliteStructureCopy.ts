import type { SqliteDriverSession } from '../engine/sqlite/session';
import type { SqliteCreateGuard, SqliteFileIdentity } from '../engine/sqlite/protocol';
import type { SqliteConnectionProfile } from '../shared/contracts';
import { sqliteStructureCopyNames, sqliteStructureCopyObjects, type SqliteColumnsFact, type SqliteStructureCopy } from '../shared/sqliteColumns';
import { sqliteTableCopyBatchStatements } from '../shared/sqliteTableCreate';
import { sqliteSynchronizedTriggerDefinition } from '../shared/sqliteObjects';
import { quoteSqliteIdentifier, type SqliteTableBrowseControl } from './sqliteTableBrowse';
import { prepareSqliteCopyGroup, verifySqliteTableCopy } from './sqliteTableCopy';
import { assertSqliteCreateFile } from './sqliteTableCreate';
import { prepareSqliteTransferViews, verifySqliteTransferView } from './sqliteTableTransferViews';

export interface SqliteStructureCopyRequest { draft: SqliteStructureCopy; profile: SqliteConnectionProfile; }
export interface SqliteStructureCopySnapshot extends SqliteStructureCopyRequest {
  identity: SqliteFileIdentity;
  plan: Awaited<ReturnType<typeof prepareStructureCopyPlan>>;
}
interface StructureObject { type: 'table' | 'view' | 'index' | 'trigger'; name: string; table: string; sql: string | null; }
const fold = (value: string) => value.replace(/[A-Z]/g, letter => letter.toLowerCase());

/** 新表和索引先就位，再补建视图，最后安装可能引用视图的触发器。 */
async function prepareStructureCopyPlan(driver: SqliteDriverSession, draft: SqliteStructureCopy, control: SqliteTableBrowseControl) {
  const plan = await prepareSqliteCopyGroup(driver, draft, control, true);
  if (!('views' in draft)) return { ...plan, views: [] };
  const { views, sourceKey } = await prepareSqliteTransferViews(driver, draft, control);
  const { firstInsert, compiled } = plan;
  const sql = [...compiled.sql.slice(0, firstInsert), ...views.map(view => view.sql), ...compiled.sql.slice(firstInsert)];
  if (sql.length > sqliteTableCopyBatchStatements) throw Error('SQLite 补建定义超过批次预览预算');
  return { ...plan, views, compiled: { ...compiled, sql }, sourceKey: JSON.stringify([plan.sourceKey, sourceKey]) };
}

export function sqliteStructureCopyFacts(copy?: SqliteStructureCopySnapshot): Pick<SqliteColumnsFact, 'createdTables' | 'createdViews' | 'createdStatements'> {
  return copy ? { ...sqliteStructureCopyObjects(copy.draft), createdStatements: copy.plan.compiled.sql.length } : {};
}

/** 每条新视图和触发器只获准执行预览中已核对的创建动作。 */
export function sqliteStructureCopyGuard(copy: SqliteStructureCopySnapshot, index: number): SqliteCreateGuard | undefined {
  const { views, firstInsert, compiled } = copy.plan;
  const view = views[index - firstInsert];
  if (view) return { kind: 'view', name: view.name, allowedRelations: [] };
  const object = compiled.storedSql[index < firstInsert ? index : index - views.length];
  if (object?.type === 'trigger') return { kind: 'trigger', name: object.name, allowedRelations: [object.table] };
}

/** 在原目标快照内核对名称和只读来源。联合修改可能在写事务中补齐原来缺失的父键。 */
export async function prepareSqliteStructureCopy(driver: SqliteDriverSession, request: SqliteStructureCopyRequest,
  objects: readonly StructureObject[], control: SqliteTableBrowseControl): Promise<SqliteStructureCopySnapshot> {
  const identity = driver.copySourceIdentity;
  if (!identity || request.draft.sourceConnectionId !== request.profile.id) throw Error('SQLite补建缺少已确认的只读来源');
  const occupied = new Set(objects.filter(object => object.type === 'table' || object.type === 'view').map(object => fold(object.name)));
  if (sqliteStructureCopyNames(request.draft).some(name => occupied.has(fold(name))))
    throw Error('SQLite待补建的目标表或视图名已被占用，请重新读取目录');
  const attachment = { profile: structuredClone(request.profile), identity };
  await assertSqliteCreateFile(attachment, control);
  const draft = structuredClone(request.draft), plan = await prepareStructureCopyPlan(driver, draft, control);
  return { ...attachment, draft, plan };
}

/** 写锁下重读来源定义及身份，并与一次性预览比较，不读取或复制来源记录。 */
export async function recheckSqliteStructureCopy(driver: SqliteDriverSession, copy: SqliteStructureCopySnapshot, control: SqliteTableBrowseControl) {
  if (JSON.stringify(driver.copySourceIdentity) !== JSON.stringify(copy.identity)) throw Error('SQLite补建来源文件身份已变化');
  await assertSqliteCreateFile(copy, control);
  const current = await prepareStructureCopyPlan(driver, copy.draft, control);
  if (current.sourceKey !== copy.plan.sourceKey || JSON.stringify(current.compiled) !== JSON.stringify(copy.plan.compiled))
    throw Error('SQLite补建的来源目录已变化，请重新预览');
}

export class SqliteStructureViewVerificationError extends Error {}

/** 新表须保持为空，视图须通过原生编译。目录后验只忽略已核实的新对象与自动索引。 */
export async function verifySqliteStructureCreatedObjects<T extends StructureObject>(driver: SqliteDriverSession,
  copy: SqliteStructureCopySnapshot, objects: readonly T[], control: SqliteTableBrowseControl): Promise<T[]> {
  const tables = copy.plan.tables.map(({ draft }) => draft);
  const names = new Set(tables.map(table => table.name));
  const created = objects.filter(object => names.has(object.table));
  const remaining = new Map(created.map(object => [object.type + ':' + object.name, object]));
  for (const expected of copy.plan.compiled.storedSql) {
    const key = expected.type + ':' + expected.name, actual = remaining.get(key);
    const definition = expected.type === 'trigger' && actual?.sql
      ? sqliteSynchronizedTriggerDefinition(actual.sql, expected.name, expected.table) : actual?.sql;
    if (actual?.table !== (expected.table ?? tables[0].name) || definition !== expected.sql) throw Error('SQLite补建定义与预览不一致');
    remaining.delete(key);
  }
  if ([...remaining.values()].some(object => object.type !== 'index' || object.sql !== null || !object.name.startsWith('sqlite_autoindex_')))
    throw Error('SQLite补建出现未预览的目录对象');
  for (const table of tables) {
    await verifySqliteTableCopy(driver, table, undefined, control);
    const explained = await driver.execute('EXPLAIN INSERT INTO main.' + quoteSqliteIdentifier(table.name) + ' DEFAULT VALUES', { parameters: [], maxRows: 1 });
    control.check();
    if (explained.statements.length !== 1 || explained.transaction !== true) throw Error('SQLite补建表外键编译未确认');
  }
  const views = new Set(copy.plan.views.map(view => view.name));
  for (const view of copy.plan.views) {
    try { await verifySqliteTransferView(driver, view, control); }
    catch {
      control.check();
      throw new SqliteStructureViewVerificationError(`SQLite 视图「${view.name}」的依赖、定义或输出列核对失败。`);
    }
  }
  return objects.filter(object => !names.has(object.table) && (object.type !== 'view' || !views.has(object.name)));
}
