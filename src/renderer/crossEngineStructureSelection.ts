import {
  crossEngineMissingParents, crossEngineStructureChangeLimit, crossEngineStructureDependencies, crossEngineStructureStatements,
  type CrossEngineStructureBatchRow, type CrossEngineStructureComparison, type CrossEngineStructureOperation, type CrossEngineStructureTableComparison,
} from '../shared/crossEngineStructureCompare';
import { sameCompareScope } from '../shared/dataCompareBatch';
import type { PostgresAdvancedTableFilter } from '../shared/postgresTable';
import type { CrossEngineStructureCompareInput, CrossEngineStructureTableSelection, CrossEngineTransferCompareInput } from '../shared/postgresMysqlTransfer';

export type CrossEngineDifferenceCategory = 'all' | 'create' | 'columns' | 'rename-column' | 'reorder-columns' | 'drop-column' | 'drop-index' | 'drop-constraint' |
  'keys' | 'foreign' | 'check' | 'comments';

function matchesCategory(field: CrossEngineStructureOperation, category: CrossEngineDifferenceCategory) {
  switch (field.kind) {
    case 'add': case 'default': case 'nullability': case 'widen': case 'narrow': case 'convert': case 'enum-members': case 'generation': return category === 'columns';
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

function appliedColumnRenames(changes: readonly CrossEngineStructureOperation[]) {
  return new Map(changes.flatMap(change => change.kind === 'rename-column' ? [[change.from, change.target] as const] : []));
}

/** 按已回读的改名和补列更新字段映射。换向时，原传输清单的来源才是本次同步的目标。 */
export function appliedCrossEngineStructureFields(fields: readonly { source: string; target: string }[],
  changes: readonly CrossEngineStructureOperation[], swapped = false, includeGenerated = false) {
  const renames = appliedColumnRenames(changes);
  const sourceName = (name: string) => swapped ? renames.get(name) ?? name : name;
  const targetName = (name: string) => swapped ? name : renames.get(name) ?? name;
  const mapped = new Map(fields.map(field => [sourceName(field.source), targetName(field.target)]));
  const assigned = new Set(mapped.values());
  for (const change of changes) {
    if (change.kind !== 'add' || change.generation && !includeGenerated) continue;
    const [from, to] = swapped ? [change.target, change.name] : [change.name, change.target];
    if (!mapped.get(from) && !assigned.has(to)) { mapped.set(from, to); assigned.add(to); }
  }
  return { fields: [...mapped].map(([source, target]) => ({ source, target })), sourceName, targetName };
}

/** 保留原比较方向和顺序。只投影已核验的操作，待核对的对象不能沿用旧字段或缺表假设。 */
export function crossEngineStructureComparisonAfterSync(request: CrossEngineStructureCompareInput, comparison: CrossEngineStructureComparison,
  selections: readonly CrossEngineStructureTableSelection[], rows: readonly CrossEngineStructureBatchRow[]) {
  const byIndex = new Map(rows.map(row => [row.tableIndex, row]));
  const selected = new Map(selections.map(selection => [selection.tableIndex, selection.selected]));
  const tables = request.tables.flatMap((pair, index) => {
    const row = byIndex.get(index);
    if (row?.stage === 'submitted' || row?.stage === 'unverified') return [];
    if (row?.stage !== 'verified') return [pair];
    const plan = comparison.tables[index]?.plan, ids = selected.get(index);
    if (!plan || !ids) return [];
    const changes = plan.fields.filter(field => ids.includes(field.id));
    const { fields } = appliedCrossEngineStructureFields(pair.fields ?? [], changes, false, true);
    const { create, ...existing } = pair;
    return [{ ...existing, fields: fields.length ? fields : undefined, ...(row.changes.created ? {} : { create }) }];
  });
  return { request: { ...request, tables }, omitted: request.tables.length - tables.length };
}

export type CrossEngineStructureDataFollowUp = {
  request: CrossEngineTransferCompareInput;
  omitted: { source: string; target: string; reason: 'unverified' | 'removed-field' }[];
};

/** 沿用原数据范围。已核验的改名以实际写入的库表为准，也更新共用该表的其它配对。 */
export function crossEngineDataComparisonAfterStructureSync(previous: CrossEngineStructureDataFollowUp,
  structure: CrossEngineStructureCompareInput, comparison: CrossEngineStructureComparison,
  selections: readonly CrossEngineStructureTableSelection[], rows: readonly CrossEngineStructureBatchRow[]): CrossEngineStructureDataFollowUp {
  const { request } = previous;
  const sourceSide = ('direction' in request) !== ('direction' in structure);
  if (!sameCompareScope(structure.target, sourceSide ? request.source : request.target)) return previous;
  const byIndex = new Map(selections.map(selection => [selection.tableIndex, selection]));
  const affected = new Map<string, { renames: Map<string, string>; drops: Set<string> } | 'unverified'>();
  for (const row of rows) {
    const target = structure.tables[row.tableIndex]?.target;
    if (target === undefined) continue;
    if (row.stage === 'submitted' || row.stage === 'unverified') {
      affected.set(target, 'unverified');
      continue;
    }
    if (row.stage !== 'verified') continue;
    const plan = comparison.tables[row.tableIndex]?.plan, selection = byIndex.get(row.tableIndex);
    if (!plan || selection?.stamp !== plan.stamp) {
      affected.set(target, 'unverified');
      continue;
    }
    const changes = plan.fields.filter(field => selection.selected.includes(field.id));
    const renames = appliedColumnRenames(changes);
    const drops = new Set(changes.filter(change => change.kind === 'drop-column').map(change => change.target));
    if (renames.size !== (row.changes.renamedColumns ?? 0) || drops.size !== (row.changes.droppedColumns ?? 0)) {
      affected.set(target, 'unverified');
    } else if (renames.size || drops.size) affected.set(target, { renames, drops });
  }

  const omitted = [...previous.omitted];
  const tables = request.tables.flatMap(pair => {
    const change = affected.get(sourceSide ? pair.source : pair.target);
    if (!change) return [pair];
    if (change === 'unverified') {
      omitted.push({ source: pair.source, target: pair.target, reason: change });
      return [];
    }
    const filter = sourceSide ? pair.filter : pair.targetFilter;
    // 删除参与映射、匹配键或筛选的字段后，原条件已无法完整复用，不能静默扩大核对范围。
    if (pair.fields.some(field => change.drops.has(sourceSide ? field.source : field.target)) ||
        filter?.rules.some(rule => change.drops.has(rule.column))) {
      omitted.push({ source: pair.source, target: pair.target, reason: 'removed-field' });
      return [];
    }
    const rename = (name: string) => change.renames.get(name) ?? name;
    const renameFilter = (value?: PostgresAdvancedTableFilter) => value &&
      { ...value, rules: value.rules.map(rule => ({ ...rule, column: rename(rule.column) })) };
    return sourceSide ? [{
      ...pair, fields: pair.fields.map(field => ({ ...field, source: rename(field.source) })), filter: renameFilter(pair.filter),
    }] : [{
      ...pair, fields: pair.fields.map(field => ({ ...field, target: rename(field.target) })),
      targetFilter: renameFilter(pair.targetFilter), compareKey: pair.compareKey?.map(rename),
    }];
  });
  return { request: { ...request, tables }, omitted };
}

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
