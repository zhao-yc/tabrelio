import type { SchemaCompareBatchPlan, SchemaComparePreview } from '../shared/schemaCompare';
import type { ParsedIndex } from '../shared/tableIndexPatches';
import { readSchemaCompareForeignKeys, type SchemaComparisonSnapshot } from './schemaCompare';
import { structureDocumentOf } from './structureDefinition';
import { readTableForeignKeyDefinition, supportsForeignKeyParentIndex, type ForeignKeyActionProof } from './tableForeignKeyDefinition';
import { readSchemaCompareIndexes, schemaCompareFinalIndexes } from './schemaCompareIndexes';
import { addsSchemaForeignKey, schemaForeignKeyPairForSource, schemaForeignKeyParentForTarget, schemaForeignKeyRelationKey } from './schemaCompareForeignKeys';
import { schemaRenamedColumns } from './schemaCompareColumnRenames';
import { identifier } from './sql';

interface Entry {
  source: SchemaComparisonSnapshot;
  target: SchemaComparisonSnapshot;
  preview: SchemaComparePreview;
}

type ForeignKeyCatalogue = ReturnType<typeof readSchemaCompareForeignKeys>;
type ForeignKeyRename = { start: number; end: number; name: string };

/** 只替换目录定位到的父列标识符，同名约束、子列和字符串不参与替换。 */
function foreignKeyRenameEdits(catalogue: ForeignKeyCatalogue, key: ForeignKeyCatalogue['foreignKeys'][number], names: ReadonlyMap<string, string>) {
  const renamed = key.parentColumnNames.map(column => names.get(column.toLowerCase()));
  if (!renamed.some(Boolean)) return [];
  if (!catalogue.complete || !key.name || key.parentColumnRanges?.length !== key.parentColumnNames.length)
    throw Error('无法核对父列改名将影响的已有外键，请重新比较');
  const ranges = key.parentColumnRanges;
  return renamed.flatMap((name, position) => name ? [{ start: key.range.start + ranges[position].start,
    end: key.range.start + ranges[position].end, name }] : []);
}

/** 原生父列改名只会改变 REFERENCES 的父列标识符，预检后仍按完整定义核对子表。 */
function expectedForeignKeyRenames(target: SchemaComparisonSnapshot, catalogs: ForeignKeyCatalogue,
  changes: ForeignKeyRename[]): SchemaComparisonSnapshot {
  const source = changes.sort((a, b) => b.start - a.start).reduce((sql, item) =>
    sql.slice(0, item.start) + identifier(item.name) + sql.slice(item.end), target.source);
  const expected = { ...target, source };
  if (target.provenForeignKeys) {
    // 保留原先已由规则目录补证的动作，只重建与标识符长度有关的定义范围。
    const proof = new Map<string, ForeignKeyActionProof>(catalogs.foreignKeys.flatMap(({ name, parentTarget, onDelete, onUpdate }) =>
      name && parentTarget && onDelete && onUpdate ? [[name, { parentTarget, onDelete, onUpdate }]] : []));
    const projected = readTableForeignKeyDefinition(structureDocumentOf(expected), target.target.database, target.serverVersion, [], proof);
    if (!projected.complete) throw Error('无法核对父列改名后子表的外键目录，请重新比较');
    expected.provenForeignKeys = projected;
  }
  return expected;
}

/** 子表已提交时，以其刚核对的实际结构为基准投影后续父列改名。 */
export function projectSchemaParentRename(child: SchemaComparisonSnapshot, parent: SchemaComparisonSnapshot, preview: SchemaComparePreview) {
  const names = schemaRenamedColumns(preview.statements), catalogue = readSchemaCompareForeignKeys(child);
  if (!catalogue.complete) throw Error('无法完整核对已执行子表的外键定义');
  const parentKey = schemaForeignKeyRelationKey(parent, parent.target);
  const changes = catalogue.foreignKeys.flatMap(key => key.parentTarget &&
    schemaForeignKeyRelationKey(child, key.parentTarget) === parentKey ? foreignKeyRenameEdits(catalogue, key, names) : []);
  return changes.length ? expectedForeignKeyRenames(child, catalogue, changes) : child;
}

/** 先完成表结构，再锁定触发器及依赖表，避免后续 ALTER 释放触发器阶段的持锁范围。 */
export function orderSchemaCompareBatch(entries: readonly Entry[]): {
  order: number[]; dependencies: SchemaCompareBatchPlan['dependencies']; expectedTargets?: ReadonlyMap<number, SchemaComparisonSnapshot>;
  lateParentReadbacks?: ReadonlyMap<number, readonly number[]>;
} {
  const first = entries[0].target;
  if (!first.namespace) throw Error('批量结构同步无法确认目标命名空间');
  const indices = new Map(entries.map(({ target }, i) => [schemaForeignKeyRelationKey(first, target.target), i]));
  const required = entries.map(() => new Set<number>());
  const preferred = entries.map(() => new Set<number>());
  const dependencies: SchemaCompareBatchPlan['dependencies'] = [];
  const affected = new Map<number, { catalogue: ForeignKeyCatalogue; changes: (ForeignKeyRename & { parent: number })[] }>();
  function bindParent(index: number, parent: number, foreignKey: string, needed: boolean, parentColumnRename?: true) {
    (needed ? required : preferred)[index].add(parent);
    const table = entries[index].target.target.table, parentTable = entries[parent].target.target.table;
    const existing = dependencies.find(item => item.table === table && item.parentTable === parentTable && item.foreignKey === foreignKey);
    if (!existing) dependencies.push({ table, parentTable, foreignKey, ...(parentColumnRename ? { parentColumnRename } : {}) });
    else if (parentColumnRename) existing.parentColumnRename = true;
  }
  const renamed = entries.map(({ preview }) => schemaRenamedColumns(preview.statements));
  const hasRenames = renamed.some(names => names.size);
  const targetIndexes = entries.map(({ target }) => readSchemaCompareIndexes(structureDocumentOf(target)).indexes);
  const finalIndexes = entries.map(({ source, preview }, index) => {
    const indexes = schemaCompareFinalIndexes(targetIndexes[index], readSchemaCompareIndexes(structureDocumentOf(source)).indexes, preview.statements);
    const names = renamed[index];
    return !names.size ? indexes : indexes.map(item => ({ ...item, parts: item.parts.map(part => ({
      ...part, columnName: part.columnName ? names.get(part.columnName.toLowerCase()) ?? part.columnName : undefined,
    })) }));
  });
  const triggerPlans = entries.map(({ preview }) => preview.statements.some(statement => statement.category === 'triggers'));

  for (const [index, { source, target, preview }] of entries.entries()) {
    if (hasRenames) {
      const catalogs = readSchemaCompareForeignKeys(target);
      const changes: (ForeignKeyRename & { parent: number })[] = [];
      for (const key of catalogs.foreignKeys) {
        if (!key.parentTarget) continue;
        const parent = indices.get(schemaForeignKeyRelationKey(first, key.parentTarget));
        if (parent === undefined || parent === index) continue;
        const edits = foreignKeyRenameEdits(catalogs, key, renamed[parent]);
        if (!edits.length) continue;
        changes.push(...edits.map(edit => ({ ...edit, parent })));
        bindParent(index, parent, key.name!, false, true);
      }
      if (changes.length) affected.set(index, { catalogue: catalogs, changes });
    }
    const additions = preview.statements.filter(addsSchemaForeignKey);
    if (!additions.length) continue;
    const keys = readSchemaCompareForeignKeys(source).foreignKeys;
    for (const { name } of additions) {
      const key = keys.find(item => item.name === name);
      const parentTarget = schemaForeignKeyParentForTarget(source, target, key?.parentTarget);
      if (!key || !parentTarget || key.opaqueReasons.length) throw Error('无法从可信预览确认新增外键的父表');
      const parent = indices.get(schemaForeignKeyRelationKey(first, parentTarget));
      if (parent === undefined || parent === index) continue;
      const pair = schemaForeignKeyPairForSource(source, key.parentTarget), parentSource = entries[parent].source.target;
      if (pair && (parentSource.connectionId !== source.target.connectionId ||
          schemaForeignKeyRelationKey(source, parentSource) !== schemaForeignKeyRelationKey(source, { database: source.target.database, table: pair.source })))
        throw Error(`批次内目标父表 ${JSON.stringify(parentTarget.table)} 的来源与外键配对不一致`);
      const strict = target.context.dialect === 'mysql' && /^8\.4\./.test(target.serverVersion);
      const supports = (candidate: ParsedIndex) => supportsForeignKeyParentIndex(candidate, key.parentColumnNames, strict);
      if (!finalIndexes[parent].some(supports)) throw Error(`新增外键 ${JSON.stringify(name)} 需要父表 ${JSON.stringify(parentTarget.table)} 的完整支持索引，请先选择父键后重新预览`);
      if (targetIndexes[parent].some(supports)) continue;
      const afterRename = new Set(renamed[parent].values());
      bindParent(index, parent, name, true, key.parentColumnNames.some(column => afterRename.has(column)) ? true : undefined);
    }
  }

  // 新增外键必须等待所需父键。已有外键可随父列改名自动更新，互引时允许在父表提交后回读。
  const pending = entries.map((_, i) => i), order: number[] = [];
  while (pending.length) {
    const ready = pending.filter(index => required[index].size === 0 && (!triggerPlans[index] || pending.every(item => triggerPlans[item])));
    const next = ready.find(index => !preferred[index].size) ?? ready[0];
    if (next === undefined) throw Error('批量预览存在循环外键依赖，请先同步父键，再预览外键');
    pending.splice(pending.indexOf(next), 1);
    order.push(next);
    for (const index of pending) {
      required[index].delete(next);
      preferred[index].delete(next);
    }
  }
  const position = new Map(order.map((index, rank) => [index, rank]));
  const expectedTargets = new Map<number, SchemaComparisonSnapshot>(), lateParentReadbacks = new Map<number, number[]>();
  for (const [index, { catalogue, changes }] of affected) {
    const before = changes.filter(({ parent }) => position.get(parent)! < position.get(index)!);
    if (before.length) expectedTargets.set(index, expectedForeignKeyRenames(entries[index].target, catalogue, before));
    for (const parent of new Set(changes.filter(({ parent }) => position.get(parent)! > position.get(index)!).map(change => change.parent))) {
      lateParentReadbacks.set(parent, [...lateParentReadbacks.get(parent) ?? [], index]);
    }
  }
  for (const item of dependencies) {
    const child = indices.get(schemaForeignKeyRelationKey(first, { database: first.target.database, table: item.table }))!;
    const parent = indices.get(schemaForeignKeyRelationKey(first, { database: first.target.database, table: item.parentTable }))!;
    if (item.parentColumnRename && lateParentReadbacks.get(parent)?.includes(child)) item.verifyAfterParent = true;
  }
  return { order, dependencies, ...(expectedTargets.size ? { expectedTargets } : {}),
    ...(lateParentReadbacks.size ? { lateParentReadbacks } : {}) };
}
