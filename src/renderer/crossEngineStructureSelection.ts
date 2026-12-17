import {
  crossEngineMissingParents, crossEngineStructureChangeLimit, crossEngineStructureDependencies, crossEngineStructureStatements,
  type CrossEngineStructureOperation, type CrossEngineStructureTableComparison,
} from '../shared/crossEngineStructureCompare';

export type CrossEngineDifferenceCategory = 'all' | 'create' | 'columns' | 'rename-column' | 'reorder-columns' | 'drop-column' | 'drop-index' | 'drop-constraint' |
  'keys' | 'foreign' | 'check' | 'comments';

function matchesCategory(field: CrossEngineStructureOperation, category: CrossEngineDifferenceCategory) {
  switch (field.kind) {
    case 'add': case 'default': case 'nullability': case 'widen': case 'narrow': return category === 'columns';
    case 'key': return category === 'keys';
    case 'column-comment': case 'table-comment': return category === 'comments';
    default: return field.kind === category;
  }
}

/** 按对象和键列的名称做字面搜索。SQL 表达式与默认值仍在明细中查看。 */
export function matchesCrossEngineDifference(field: CrossEngineStructureOperation, category: CrossEngineDifferenceCategory, search = '') {
  // 改名、重排和删除只在选择专用类别时加入批选。
  if ((field.kind === 'rename-column' || field.kind === 'reorder-columns' || field.kind.startsWith('drop-')) && category !== field.kind) return false;
  if (category !== 'all' && !matchesCategory(field, category)) return false;
  if (!search) return true;
  const names = [field.name, field.target];
  if (field.kind === 'rename-column') names.push(field.from);
  if (field.kind === 'reorder-columns') names.push(...field.moved);
  if (field.kind === 'key' || field.kind === 'drop-index') names.push(...field.columns);
  if (field.kind === 'foreign') {
    names.push(field.definition.parent, ...field.definition.columns, ...field.definition.parentColumns);
    if (field.rewireFrom) names.push(field.rewireFrom.parent, ...field.rewireFrom.columns, ...field.rewireFrom.parentColumns);
  }
  if (field.kind === 'drop-constraint' && field.constraint === 'foreign') names.push(field.parent, ...field.columns);
  return names.some(name => name.toLowerCase().includes(search));
}

type BulkChoice =
  | { selection: ReadonlyMap<string, string[]>; changed: number; dependencies: number }
  | { error: 'limit' | 'plan' | 'parent'; table: string };

/** 计划签名覆盖两端目录、实际操作及引用表。刷新后逐轮移除依赖已失效的勾选。 */
export function retainCrossEngineStructureSelection(tables: readonly CrossEngineStructureTableComparison[],
  previous: ReadonlyMap<string, string[]>) {
  const rows = tables.flatMap(({ target, plan }) => {
    const selected = plan && previous.get(plan.stamp);
    return plan && selected ? [{ target, plan, fields: plan.fields.filter(field => selected.includes(field.id)) }] : [];
  });
  let changed: boolean;
  do {
    changed = false;
    const creating = new Set(rows.filter(({ fields }) => fields.some(field => field.kind === 'create')).map(({ target }) => target));
    for (const row of rows) {
      const { fields, plan } = row;
      const ids = new Set(fields.map(field => field.id));
      const valid = fields.filter(field => crossEngineStructureDependencies(field).every(id => ids.has(id)) &&
        !crossEngineMissingParents(plan, [field.id], creating).length);
      if (valid.length < fields.length) { row.fields = valid; changed = true; }
    }
  } while (changed);
  return new Map(rows.filter(({ fields }) => fields.length).map(({ plan, fields }) => [plan.stamp, fields.map(field => field.id)]));
}

/** 按当前签名扩展所选操作。取消批选时保留范围外的勾选及它们仍依赖的操作。 */
export function chooseCrossEngineStructureDifferences(
  tables: readonly CrossEngineStructureTableComparison[],
  selection: ReadonlyMap<string, string[]>,
  scope: ReadonlySet<number>,
  category: CrossEngineDifferenceCategory,
  selecting: boolean,
  search = '',
): BulkChoice {
  const rows = tables.flatMap((table, index) => table.plan ? [{ table, plan: table.plan, inScope: scope.has(index) }] : []);
  const slots = rows.flatMap(row => row.plan.fields.map(field => ({
    row, field, key: row.plan.stamp + ':' + field.id,
  })));
  const byKey = new Map(slots.map(slot => [slot.key, slot]));
  const creating = new Map(slots.filter(slot => slot.field.kind === 'create').map(slot => [slot.row.table.target, slot]));
  const previous = new Set(slots.filter(({ row, field }) => selection.get(row.plan.stamp)?.includes(field.id)).map(slot => slot.key));
  const query = search.trim().toLowerCase();
  const matches = new Set(slots.filter(({ row, field }) => row.inScope && matchesCrossEngineDifference(field, category, query))
    .map(slot => slot.key));
  const pending = slots.filter(slot => selecting ? matches.has(slot.key) : previous.has(slot.key) && !matches.has(slot.key));
  const retained = new Set<string>();
  const noParentsSelected = new Set<string>();
  // 父表可能互相引用。每个操作只展开一次，计划位置和签名仍按原比较结果提交。
  for (let index = 0; index < pending.length; index++) {
    const { key, field, row: { plan, table } } = pending[index];
    if (retained.has(key)) continue;
    retained.add(key);
    for (const id of crossEngineStructureDependencies(field)) {
      const item = byKey.get(plan.stamp + ':' + id);
      if (!item && selecting) return { error: 'plan', table: table.target };
      if (item && (selecting || previous.has(item.key))) pending.push(item);
    }
    for (const target of crossEngineMissingParents(plan, [field.id], noParentsSelected)) {
      const parent = creating.get(target);
      if (!parent && selecting) return { error: 'parent', table: target };
      if (parent && (selecting || previous.has(parent.key))) pending.push(parent);
    }
  }
  const next = new Map(selection);
  let changed = 0, dependencies = 0;
  for (const { plan, table } of rows) {
    let changedInTable = false;
    const ids = plan.fields.flatMap(field => {
      const key = plan.stamp + ':' + field.id;
      const wasSelected = previous.has(key), related = retained.has(key), inScope = matches.has(key);
      const selected = selecting ? wasSelected || related : wasSelected && related;
      if (wasSelected !== selected) {
        changed++;
        changedInTable = true;
        if (selecting && !inScope) dependencies++;
      }
      if (!selecting && wasSelected && inScope && related) dependencies++;
      return selected ? [field.id] : [];
    });
    if (!changedInTable) continue;
    if (ids.length > crossEngineStructureChangeLimit) return { error: 'limit', table: table.target };
    if (ids.length) {
      try { crossEngineStructureStatements(plan, ids); }
      catch { return { error: 'plan', table: table.target }; }
      next.set(plan.stamp, ids);
    } else next.delete(plan.stamp);
  }
  return { selection: next, changed, dependencies };
}
