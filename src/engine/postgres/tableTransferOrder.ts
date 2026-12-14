import type { PostgresConnection } from './connection';

type Dependency = { child: number; parent: number };

/** 同一环内沿清单顺序执行。把环作为整体排序，环外的父子依赖仍需满足。 */
export function orderPostgresTransferTables(count: number, dependencies: readonly Dependency[]) {
  const parents = Array.from({ length: count }, () => new Set<number>());
  for (const { child, parent } of dependencies) if (child !== parent) parents[child].add(parent);
  // 批次最多 16 张表。先求可达关系，再用互相可达识别环。
  for (const via of parents.keys()) {
    for (const reachable of parents) {
      if (reachable.has(via)) for (const parent of parents[via]) reachable.add(parent);
    }
  }

  const pending = new Set(parents.keys()), order: number[] = [], cycles: number[][] = [];
  const inCycle = (left: number, right: number) => parents[left].has(right) && parents[right].has(left);
  while (pending.size) {
    const root = [...pending].find(child => [...parents[child]].every(parent => !pending.has(parent) || inCycle(child, parent)));
    if (root === undefined) throw Error('无法确定批量传输的外键顺序');
    const group = [...pending].filter(index => index === root || inCycle(root, index));
    if (group.length > 1) cycles.push(group);
    for (const index of group) { pending.delete(index); order.push(index); }
  }
  return { order, cycles };
}

/** 目标目录以原生 OID 匹配表及其分区。批量确认读写锁内重新计算同一份顺序。 */
export async function readPostgresTransferOrder(connection: PostgresConnection, members: readonly (readonly string[])[], check: () => void) {
  if (members.filter(table => table.length > 0).length < 2) return orderPostgresTransferTables(members.length, []);
  const relations = members.flatMap((table, slot) => table.map(oid => ({ oid, slot })));
  if (new Set(relations.map(relation => relation.oid)).size !== relations.length) throw Error('批内目标表或分区范围重叠');
  const limit = members.length * (members.length - 1);
  check();
  const result = await connection.query(`
    WITH targets AS MATERIALIZED (
      SELECT oid, slot FROM pg_catalog.jsonb_to_recordset($1::jsonb) AS entry(oid oid, slot integer)
    )
    SELECT DISTINCT child.slot, parent.slot
    FROM pg_catalog.pg_constraint fk
    JOIN targets child ON child.oid=fk.conrelid
    JOIN targets parent ON parent.oid=fk.confrelid
    WHERE fk.contype='f' AND child.slot<>parent.slot
    ORDER BY child.slot, parent.slot LIMIT ${limit + 1}
  `, [JSON.stringify(relations)], { rows: limit + 1, bytes: 64 * 1024 });
  check();
  if (result.truncated || result.rows.length > limit) throw Error('目标外键依赖超过批量传输预算');
  const slot = (value: unknown) => {
    if (typeof value !== 'string' || !/^\d{1,2}$/.test(value) || !members[Number(value)]?.length) throw Error('目标外键依赖目录无效');
    return Number(value);
  };
  return orderPostgresTransferTables(members.length, result.rows.map(row => ({ child: slot(row.c0), parent: slot(row.c1) })));
}
