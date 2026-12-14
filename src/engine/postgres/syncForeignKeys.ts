import type { PostgresConnection } from './connection';
import { orderPostgresTransferTables } from './tableTransferOrder';

interface SyncTarget {
  members: readonly string[];
  ancestors: readonly string[];
  deleted: boolean;
  updated: ReadonlySet<string>;
  partitioned: boolean;
}
interface ForeignKey {
  child: string; parent: string; name: string; onDelete: string; onUpdate: string; deferrable: boolean; enforced: boolean;
  local: string[]; referenced: string[]; localGenerated: boolean; referencedGenerated: boolean;
}
const limit = 8192;
const writesReferencingRows = (action: string) => action !== 'a' && action !== 'r';

async function updatesPartitionKey(connection: PostgresConnection, target: SyncTarget) {
  const result = await connection.query(`
    SELECT EXISTS (SELECT FROM pg_catalog.pg_partitioned_table p WHERE p.partrelid=ANY($1::oid[])
      AND (p.partexprs IS NOT NULL OR EXISTS (SELECT FROM pg_catalog.pg_attribute a
        WHERE a.attrelid=p.partrelid AND a.attnum=ANY(p.partattrs) AND a.attname::text=ANY($2::text[]))))
  `, [[...target.members, ...target.ancestors], [...target.updated]], { rows: 1, bytes: 512 });
  return result.truncated || result.rows[0]?.c0 !== 'f';
}

/** 保留数据库自己的外键检查，只编排明确选择的记录。分区派生约束按实际关系 OID 归入表对。 */
export async function planPostgresSyncForeignKeys(connection: PostgresConnection, targets: readonly SyncTarget[]) {
  const covering = new Map<string, number[]>();
  targets.forEach((target, slot) => {
    for (const oid of [...target.members, ...target.ancestors]) {
      const slots = covering.get(oid) ?? [];
      slots.push(slot);
      covering.set(oid, slots);
    }
  });
  const result = await connection.query(`
    SELECT pg_catalog.jsonb_build_object('child', f.conrelid::text, 'parent', f.confrelid::text, 'name', f.conname,
      'onDelete', f.confdeltype, 'onUpdate', f.confupdtype, 'deferrable', f.condeferrable,
      'enforced', COALESCE((pg_catalog.to_jsonb(f)->>'conenforced')::boolean,true),
      'local', ARRAY(SELECT a.attname::text FROM pg_catalog.pg_attribute a WHERE a.attrelid=f.conrelid AND a.attnum=ANY(f.conkey)),
      'referenced', ARRAY(SELECT a.attname::text FROM pg_catalog.pg_attribute a WHERE a.attrelid=f.confrelid AND a.attnum=ANY(f.confkey)),
      'localGenerated', EXISTS (SELECT FROM pg_catalog.pg_attribute a WHERE a.attrelid=f.conrelid AND a.attnum=ANY(f.conkey) AND a.attgenerated<>''),
      'referencedGenerated', EXISTS (SELECT FROM pg_catalog.pg_attribute a WHERE a.attrelid=f.confrelid AND a.attnum=ANY(f.confkey) AND a.attgenerated<>''))::text
    FROM pg_catalog.pg_constraint f
    WHERE f.contype='f' AND (f.conrelid=ANY($1::oid[]) OR f.confrelid=ANY($1::oid[]))
    ORDER BY f.oid LIMIT ${limit + 1}
  `, [[...covering.keys()]], { rows: limit + 1, bytes: 4 * 1024 * 1024 });
  if (result.truncated || result.rows.length > limit || result.rows.some(row => typeof row.c0 !== 'string'))
    throw Error('同步目标的外键目录不完整或超过读取上限');
  const parentsByChild = targets.map(() => new Set<number>());
  const lateDeletes = new Set<number>();
  const moves = new Map<number, boolean>();
  let defer = false;
  for (const row of result.rows) {
    const fk = JSON.parse(String(row.c0)) as ForeignKey;
    if (!fk.enforced) throw Error('同步涉及未启用检查的外键：' + fk.name);
    const parents = covering.get(fk.parent) ?? [];
    const children = covering.get(fk.child) ?? [];
    for (const parent of parents) {
      const target = targets[parent];
      const changesReference = target.updated.size > 0 && (fk.referencedGenerated || fk.referenced.some(name => target.updated.has(name)));
      const deleteAction = writesReferencingRows(fk.onDelete);
      let movesRows = false;
      if (deleteAction && target.partitioned && target.updated.size > 0) {
        movesRows = moves.get(parent) ?? await updatesPartitionKey(connection, target);
        moves.set(parent, movesRows);
      }
      // 级联动作可能改写未选行。父表非引用字段的更新仍可通过。
      if (deleteAction && (target.deleted || movesRows) || writesReferencingRows(fk.onUpdate) && changesReference)
        throw Error('所选操作可能通过外键改写未选记录：' + fk.name);
      for (const child of children) {
        parentsByChild[child].add(parent);
        const selected = targets[child].updated;
        if (selected.size && (fk.localGenerated || fk.local.some(name => selected.has(name)))) lateDeletes.add(parent);
        if (fk.deferrable) defer = true;
      }
    }
  }
  // 子记录改指新父键时，旧父记录必须等子更新完成后再删除。
  for (const child of lateDeletes) for (const parent of parentsByChild[child]) lateDeletes.add(parent);
  const { order } = orderPostgresTransferTables(targets.length,
    parentsByChild.flatMap((parents, child) => [...parents].map(parent => ({ child, parent }))));
  return { order, lateDeletes, defer };
}
