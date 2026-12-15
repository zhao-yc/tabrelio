import type { SqliteDriverSession } from '../engine/sqlite/session';
import type { SqliteCreateGuard, SqliteFileIdentity } from '../engine/sqlite/protocol';
import type { SqliteConnectionProfile } from '../shared/contracts';
import { sqliteStructureCopyNames, sqliteStructureCopyObjects, type SqliteColumnsFact, type SqliteStructureCopy } from '../shared/sqliteColumns';
import { sqliteTableCopyBatchStatements } from '../shared/sqliteTableCreate';
import { sqliteSynchronizedTriggerDefinition } from '../shared/sqliteObjects';
import { quoteSqliteIdentifier, type SqliteTableBrowseControl } from './sqliteTableBrowse';
import { prepareSqliteCopyGroup, SqliteTableCopyDataError, verifySqliteTableCopy } from './sqliteTableCopy';
import { assertSqliteCreateFile } from './sqliteTableCreate';
import { prepareSqliteTransferViews, verifySqliteTransferView } from './sqliteTableTransferViews';
import { readSqliteSchemaRows } from './sqliteSchemaExport';

export interface SqliteStructureCopyRequest { draft: SqliteStructureCopy; profile: SqliteConnectionProfile; }
export interface SqliteStructureCopySnapshot extends SqliteStructureCopyRequest {
  identity: SqliteFileIdentity;
  rebuildWriter: boolean;
  plan: Awaited<ReturnType<typeof prepareStructureCopyPlan>>;
}
interface StructureObject { type: 'table' | 'view' | 'index' | 'trigger'; name: string; table: string; sql: string | null; }
const fold = (value: string) => value.replace(/[A-Z]/g, letter => letter.toLowerCase());

/** 先建表、索引并复制数据，再补建视图和安装触发器，避免初次复制触发业务逻辑。 */
async function prepareStructureCopyPlan(driver: SqliteDriverSession, draft: SqliteStructureCopy, control: SqliteTableBrowseControl, rebuildWriter: boolean) {
  // 重建写入连接会关闭外键动作，所有新表的外键由最终回读检查。
  const plan = await prepareSqliteCopyGroup(driver, draft, control, { deferParents: true, foreignKeysDisabled: rebuildWriter });
  const { compiled } = plan;
  const triggers = compiled.storedSql.filter(item => item.type === 'trigger');
  const firstView = compiled.sql.length - triggers.length;
  if (!('views' in draft)) return { ...plan, firstView, triggers, views: [] };
  const { views, sourceKey } = await prepareSqliteTransferViews(driver, draft, control);
  const sql = [...compiled.sql.slice(0, firstView), ...views.map(view => view.sql), ...compiled.sql.slice(firstView)];
  if (sql.length > sqliteTableCopyBatchStatements) throw Error('SQLite 补建定义超过批次预览预算');
  return { ...plan, firstView, triggers, views, compiled: { ...compiled, sql }, sourceKey: JSON.stringify([plan.sourceKey, sourceKey]) };
}

export function sqliteStructureCopyFacts(copy?: SqliteStructureCopySnapshot): Pick<SqliteColumnsFact,
  'createdTables' | 'createdViews' | 'createdStatements' | 'copyCreatedTableData' | 'createdDataTables'> {
  return copy ? { ...sqliteStructureCopyObjects(copy.draft), createdStatements: copy.plan.compiled.sql.length } : {};
}

/** 每条新视图和触发器只获准执行预览中已核对的创建动作。 */
export function sqliteStructureCopyGuard(copy: SqliteStructureCopySnapshot, index: number): SqliteCreateGuard | undefined {
  const { views, firstView, triggers } = copy.plan;
  const view = views[index - firstView];
  if (view) return { kind: 'view', name: view.name, allowedRelations: [] };
  const trigger = triggers[index - firstView - views.length];
  if (trigger) return { kind: 'trigger', name: trigger.name, allowedRelations: [trigger.table] };
}

/** 在原目标快照内核对名称和只读来源。联合修改可能在写事务中补齐原来缺失的父键。 */
export async function prepareSqliteStructureCopy(driver: SqliteDriverSession, request: SqliteStructureCopyRequest,
  objects: readonly StructureObject[], control: SqliteTableBrowseControl, rebuildWriter = false): Promise<SqliteStructureCopySnapshot> {
  const identity = driver.copySourceIdentity;
  if (!identity || request.draft.sourceConnectionId !== request.profile.id) throw Error('SQLite补建缺少已确认的只读来源');
  const occupied = new Set(objects.filter(object => object.type === 'table' || object.type === 'view').map(object => fold(object.name)));
  if (sqliteStructureCopyNames(request.draft).some(name => occupied.has(fold(name))))
    throw Error('SQLite待补建的目标表或视图名已被占用，请重新读取目录');
  const attachment = { profile: structuredClone(request.profile), identity };
  await assertSqliteCreateFile(attachment, control);
  const draft = structuredClone(request.draft), plan = await prepareStructureCopyPlan(driver, draft, control, rebuildWriter);
  return { ...attachment, draft, plan, rebuildWriter };
}

/** 写锁下核对来源身份、定义及待复制记录的内容，使用同一来源快照复制。 */
export async function recheckSqliteStructureCopy(driver: SqliteDriverSession, copy: SqliteStructureCopySnapshot, control: SqliteTableBrowseControl) {
  if (JSON.stringify(driver.copySourceIdentity) !== JSON.stringify(copy.identity)) throw Error('SQLite补建来源文件身份已变化');
  await assertSqliteCreateFile(copy, control);
  if (copy.rebuildWriter !== driver.isRebuildWriter) throw Error('SQLite补建写入连接与预览不符');
  const current = await prepareStructureCopyPlan(driver, copy.draft, control, copy.rebuildWriter);
  if (current.sourceKey !== copy.plan.sourceKey || JSON.stringify(current.compiled) !== JSON.stringify(copy.plan.compiled))
    throw new SqliteStructureCopyVerificationError('SQLite 补建的来源目录或记录内容已变化，请重新预览。');
}

export class SqliteStructureCopyVerificationError extends Error {}

/** 核对新表的行数、写入回执和外键。目录后验只忽略已核实的新对象与自动索引。 */
export async function verifySqliteStructureCreatedObjects<T extends StructureObject>(driver: SqliteDriverSession,
  copy: SqliteStructureCopySnapshot, objects: readonly T[], changes: ReadonlyMap<number, string>, control: SqliteTableBrowseControl): Promise<T[]> {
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
  for (const { draft, insertAt, scope } of copy.plan.tables) {
    try { await verifySqliteTableCopy(driver, draft, insertAt === undefined ? undefined : changes.get(insertAt), control, scope); }
    catch (reason) {
      if (reason instanceof SqliteTableCopyDataError) throw new SqliteStructureCopyVerificationError(reason.message + '。');
      throw reason;
    }
    const table = quoteSqliteIdentifier(draft.name);
    const explained = await driver.execute('EXPLAIN INSERT INTO main.' + table + ' DEFAULT VALUES', { parameters: [], maxRows: 1 });
    control.check();
    if (explained.statements.length !== 1 || explained.transaction !== true) throw Error('SQLite补建表外键编译未确认');
    if (insertAt !== undefined && (await readSqliteSchemaRows(driver,
      "SELECT 1 FROM pragma_foreign_key_check(?, 'main') LIMIT 1", [draft.name], 1, control)).length)
      throw new SqliteStructureCopyVerificationError(`SQLite 补建表「${draft.name}」的记录违反外键约束。`);
  }
  const views = new Set(copy.plan.views.map(view => view.name));
  for (const view of copy.plan.views) {
    try { await verifySqliteTransferView(driver, view, control); }
    catch {
      control.check();
      throw new SqliteStructureCopyVerificationError(`SQLite 视图「${view.name}」的依赖、定义或输出列核对失败。`);
    }
  }
  return objects.filter(object => !names.has(object.table) && (object.type !== 'view' || !views.has(object.name)));
}
