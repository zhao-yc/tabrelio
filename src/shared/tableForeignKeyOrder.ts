type Dependency = { child: number; parent: number };

/** 同一环内沿清单顺序执行。把环作为整体排序，环外的父子依赖仍需满足。 */
export function orderTablesByForeignKey(count: number, dependencies: readonly Dependency[]) {
  const parents = Array.from({ length: count }, () => new Set<number>());
  for (const { child, parent } of dependencies) if (child !== parent) parents[child].add(parent);
  // 先求批次内的可达关系，再用互相可达识别环。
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
