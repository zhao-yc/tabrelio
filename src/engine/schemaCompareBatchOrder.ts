import type { SchemaCompareBatchPlan, SchemaComparePreview } from '../shared/schemaCompare';
import type { ParsedIndex } from '../shared/tableIndexPatches';
import { readSchemaCompareForeignKeys, type SchemaComparisonSnapshot } from './schemaCompare';
import { structureDocumentOf } from './structureDefinition';
import { supportsForeignKeyParentIndex } from './tableForeignKeyDefinition';
import { readSchemaCompareIndexes, schemaCompareFinalIndexes } from './schemaCompareIndexes';
import { addsSchemaForeignKey, schemaForeignKeyPairForSource, schemaForeignKeyParentForTarget, schemaForeignKeyRelationKey } from './schemaCompareForeignKeys';

interface Entry {
  source: SchemaComparisonSnapshot;
  target: SchemaComparisonSnapshot;
  preview: SchemaComparePreview;
}

/** 先完成表结构，再锁定触发器及依赖表，避免后续 ALTER 释放触发器阶段的持锁范围。 */
export function orderSchemaCompareBatch(entries: readonly Entry[]): { order: number[]; dependencies: SchemaCompareBatchPlan['dependencies'] } {
  const first = entries[0].target;
  if (!first.namespace) throw Error('批量结构同步无法确认目标命名空间');
  const indices = new Map(entries.map(({ target }, i) => [schemaForeignKeyRelationKey(first, target.target), i]));
  const required = entries.map(() => new Set<number>());
  const dependencies: SchemaCompareBatchPlan['dependencies'] = [];
  const targetIndexes = entries.map(({ target }) => readSchemaCompareIndexes(structureDocumentOf(target)).indexes);
  const finalIndexes = entries.map(({ source, preview }, i) => schemaCompareFinalIndexes(targetIndexes[i],
    readSchemaCompareIndexes(structureDocumentOf(source)).indexes, preview.statements));
  const triggerPlans = entries.map(({ preview }) => preview.statements.some(statement => statement.category === 'triggers'));
  const renamed = entries.map(({ preview }) => new Set(preview.statements.flatMap(statement =>
    statement.renameColumnFrom ? [statement.renameColumnFrom.toLowerCase()] : [])));

  for (const [index, { source, target, preview }] of entries.entries()) {
    if (renamed.some(names => names.size)) for (const key of readSchemaCompareForeignKeys(target).foreignKeys) {
      if (!key.parentTarget) continue;
      const parent = indices.get(schemaForeignKeyRelationKey(first, key.parentTarget));
      if (parent !== undefined && parent !== index && key.parentColumnNames.some(name => renamed[parent].has(name.toLowerCase())))
        throw Error(`已有外键 ${JSON.stringify(key.name)} 随父表字段改名而变化，请先同步父表改名，再比较子表。`);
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
      required[index].add(parent);
      dependencies.push({ table: target.target.table, parentTable: entries[parent].target.target.table, foreignKey: name });
    }
  }

  // 批次最多八张表，每轮先取原顺序中已就绪的表，保持无依赖项的既有相对顺序。
  const pending = entries.map((_, i) => i), order: number[] = [];
  while (pending.length) {
    const ready = pending.findIndex(index => required[index].size === 0 && (!triggerPlans[index] || pending.every(item => triggerPlans[item])));
    if (ready < 0) throw Error('批量预览存在循环外键依赖，请先同步父键，再预览外键');
    const [next] = pending.splice(ready, 1);
    order.push(next);
    for (const index of pending) required[index].delete(next);
  }
  return { order, dependencies };
}
