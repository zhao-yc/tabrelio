import type { SchemaCompareBatchPlan, SchemaComparePreview } from '../shared/schemaCompare';
import type { ParsedIndex } from '../shared/tableIndexPatches';
import type { SchemaComparisonSnapshot } from './schemaCompare';
import { structureDocumentOf } from './structureDefinition';
import { readTableForeignKeyDefinition } from './tableForeignKeyDefinition';
import { readTableIndexDefinition } from './tableIndexDefinition';

interface Entry {
  source: SchemaComparisonSnapshot;
  target: SchemaComparisonSnapshot;
  preview: SchemaComparePreview;
}

/** 仅使用可解释的完整 BTREE 键。MySQL 8.4 的非标准父键无法获得无警告的同步回执。 */
function supportsParent(index: ParsedIndex, columns: string[], strict: boolean): boolean {
  if (index.method !== 'BTREE' || index.opaqueReasons.length || !['primary', 'unique', 'ordinary'].includes(index.kind)) return false;
  if (strict && (index.kind === 'ordinary' || index.parts.length !== columns.length)) return false;
  return columns.every((name, i) => index.parts[i]?.columnName === name && index.parts[i].prefixLength === undefined && index.parts[i].direction === 'asc');
}

/** 只排列已选 ALTER。父键已经存在时不虚构依赖，也不拆分或补加未获确认的语句。 */
export function orderSchemaCompareBatch(entries: readonly Entry[]): { order: number[]; dependencies: SchemaCompareBatchPlan['dependencies'] } {
  const namespace = entries[0].target.namespace;
  if (!namespace) throw Error('批量结构同步无法确认目标命名空间');
  const relation = (database: string, table: string) =>
    JSON.stringify(namespace.identifierCase === 0 ? [database, table] : [database.toLowerCase(), table.toLowerCase()]);
  const indices = new Map(entries.map(({ target }, i) => [relation(target.target.database, target.target.table), i]));
  const required = entries.map(() => new Set<number>());
  const dependencies: SchemaCompareBatchPlan['dependencies'] = [];
  const targetIndexes = entries.map(({ target }) => readTableIndexDefinition(structureDocumentOf(target)).indexes);
  const addedIndexes = entries.map(({ source, preview }) => {
    const selected = new Set(preview.statements.filter(item => item.category === 'indexes').map(item => item.name));
    return selected.size ? readTableIndexDefinition(structureDocumentOf(source)).indexes.filter(index => selected.has(index.name)) : [];
  });

  for (const [index, { source, target, preview }] of entries.entries()) {
    const additions = preview.statements.filter(item => item.category === 'foreignKeys' && !item.destructive);
    if (!additions.length) continue;
    const keys = readTableForeignKeyDefinition(structureDocumentOf(source), source.target.database, source.serverVersion).foreignKeys;
    for (const { name } of additions) {
      const key = keys.find(item => item.name === name);
      if (!key?.parentTarget || key.opaqueReasons.length) throw Error('无法从可信预览确认新增外键的父表');
      const parent = indices.get(relation(key.parentTarget.database, key.parentTarget.table));
      if (parent === undefined || parent === index) continue;
      const strict = target.context.dialect === 'mysql' && /^8\.4\./.test(target.serverVersion);
      const supports = (candidate: ParsedIndex) => supportsParent(candidate, key.parentColumnNames, strict);
      if (targetIndexes[parent].some(supports)) continue;
      if (!addedIndexes[parent].some(supports)) throw Error(`新增外键 ${JSON.stringify(name)} 需要父表 ${JSON.stringify(key.parentTarget.table)} 的完整支持索引，请先选择父键后重新预览`);
      required[index].add(parent);
      dependencies.push({ table: target.target.table, parentTable: entries[parent].target.target.table, foreignKey: name });
    }
  }

  // 批次最多八张表，每轮先取原顺序中已就绪的表，保持无依赖项的既有相对顺序。
  const pending = entries.map((_, i) => i), order: number[] = [];
  while (pending.length) {
    const ready = pending.findIndex(index => required[index].size === 0);
    if (ready < 0) throw Error('批量预览存在循环外键依赖，请先同步父键，再预览外键');
    const [next] = pending.splice(ready, 1);
    order.push(next);
    for (const index of pending) required[index].delete(next);
  }
  return { order, dependencies };
}
