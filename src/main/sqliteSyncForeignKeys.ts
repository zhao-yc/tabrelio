import type { SqliteDriverSession } from '../engine/sqlite/session';
import { sqliteRelationshipName as fold } from '../shared/sqliteRelationships';
import { orderTablesByForeignKey } from '../shared/tableForeignKeyOrder';
import { readSqliteTableRows, type SqliteTableBrowseControl } from './sqliteTableBrowse';
import type { SqliteEditClaim } from './sqliteTableEdit';

const foreignKeyLimit = 4096;
const writesChildRows = (action: string) => action !== 'NO ACTION' && action !== 'RESTRICT';

/** 用锁内的真实外键目录安排已选写入，避免引用动作修改计划之外的行。 */
export async function orderSqliteSyncWrites(driver: SqliteDriverSession, groups: SqliteEditClaim[], control: SqliteTableBrowseControl) {
  const names = groups.map(group => group.snapshot.target.table);
  const slots = new Map(names.map((name, index) => [fold(name), index]));
  const facts = await readSqliteTableRows(driver, `SELECT m.name, f."table", f."from", f."to", f.on_update, f.on_delete
    FROM main.sqlite_schema AS m CROSS JOIN pragma_foreign_key_list(m.name, 'main') AS f
    WHERE m.type='table' AND f."table" COLLATE NOCASE IN (SELECT value FROM json_each(?)) LIMIT ${foreignKeyLimit + 1}`,
  [JSON.stringify(names)], foreignKeyLimit + 1, control, undefined, 4 * 1024 * 1024);
  if (facts.length > foreignKeyLimit) throw Error('SQLite 同步目标的外键目录超过读取上限');
  const selected = groups.map(group => ({
    deleted: group.counts.delete > 0,
    updated: new Set(group.statements.flatMap(statement => statement.updatedColumns ?? []).map(fold)),
    primary: new Set(group.snapshot.catalogue.xinfo.filter(row =>
      typeof row[5] === 'object' && row[5]?.type === 'integer' && row[5].value !== '0').map(row => fold(String(row[1])))),
    generated: new Set(group.snapshot.catalogue.columns.filter(column => column.generated).map(column => fold(column.name))),
  }));
  const parentsByChild = groups.map(() => new Set<number>());
  const lateDeletes = new Set<number>();
  for (const [childName, parentName, local, remote, onUpdate, onDelete] of facts) {
    if (typeof childName !== 'string' || typeof parentName !== 'string' || typeof local !== 'string' ||
        remote !== null && typeof remote !== 'string' || typeof onUpdate !== 'string' || typeof onDelete !== 'string')
      throw Error('SQLite 同步目标的外键目录不完整');
    const parent = slots.get(fold(parentName));
    if (parent === undefined) throw Error('SQLite 无法确认外键引用的同步目标');
    const target = selected[parent];
    const changesReference = remote === null ? [...target.primary].some(name => target.updated.has(name))
      : target.updated.has(fold(remote)) || target.updated.size > 0 && target.generated.has(fold(remote));
    if (target.deleted && writesChildRows(onDelete) || changesReference && writesChildRows(onUpdate))
      throw Error(`SQLite 所选操作可能通过外键改写未选记录：${parentName} → ${childName}`);
    const child = slots.get(fold(childName));
    if (child === undefined) continue;
    parentsByChild[child].add(parent);
    const { updated, generated } = selected[child];
    if (updated.has(fold(local)) || updated.size && generated.has(fold(local))) lateDeletes.add(parent);
  }

  const links = parentsByChild.flatMap((parents, child) => [...parents].map(parent => ({ parent, child })));
  if (!links.length) return groups;
  // 改绑子记录必须先写入新父记录。推迟删除时也保留旧父记录所引用的上级记录。
  for (const child of lateDeletes) for (const parent of parentsByChild[child]) lateDeletes.add(parent);
  const { order } = orderTablesByForeignKey(groups.length, links);
  const childFirst = [...order].reverse();
  const phase = (indices: number[], deleting: boolean) => indices.map(index => ({
    ...groups[index], statements: groups[index].statements.filter(statement => (statement.kind === 'delete') === deleting),
  })).filter(group => group.statements.length);
  return [
    ...phase(childFirst.filter(index => !lateDeletes.has(index)), true),
    ...phase(order, false),
    ...phase(childFirst.filter(index => lateDeletes.has(index)), true),
  ];
}
