import { sameCompareScope, type ComparePair, type CompareScope, type DataCompareBatchConfiguration } from '../shared/dataCompareBatch';
import { dataFieldMappingSchema, type DataCompareMapping } from '../shared/dataCompareMapping';
import { compareFilterColumn } from '../shared/dataComparePairFilter';
import { comparisonTableName } from './structureDataCompare';
import type { RenamePair } from './structureBatchRenames';

type Batch = DataCompareBatchConfiguration;
export type RenameLink = {
  batch: Batch;
  origin?: 'transfer';
  implicitKey?(table: RenamePair): boolean;
  lookup(table: RenamePair): DataCompareMapping | undefined;
  verified(table: RenamePair, renames: readonly RenamePair[]): void;
};
export type MappingUpdate = {
  original: ComparePair; table: RenamePair; fields: DataCompareMapping; filter?: RenamePair; next: ComparePair;
};

/** 结构比较可以自行换库、交换方向或改配表。只有原方向、原库和原表对同时命中才可复用。 */
export function matchRenameLink(link: RenameLink | undefined, family: Batch['family'], source: CompareScope, target: CompareScope) {
  return link && link.batch.family === family && sameCompareScope(source, link.batch.source) &&
    sameCompareScope(target, link.batch.target) ? link : undefined;
}

/** 只提供明确的异名字段。普通表对仍沿用原白名单，不传递筛选值、同步操作或任何写入授权。 */
export function compareRenameSession(batch: Batch, pairs: readonly ComparePair[]) {
  const name = (table: string) => comparisonTableName(batch.family, table);
  const entries = batch.pairs.flatMap(table => {
    const matched = pairs.filter(pair => name(pair.source) === table.source && name(pair.target) === table.target);
    if (matched.length !== 1) return [];
    const parsed = dataFieldMappingSchema.safeParse(matched[0].mapping);
    const fields = parsed.data?.filter(item => item.source !== item.target);
    return fields?.length ? [{ table, original: matched[0], fields, completed: new Set<string>() }] : [];
  });
  const find = (table: RenamePair) => entries.find(item =>
    item.table.source === table.source && item.table.target === table.target);
  const link: RenameLink = {
    batch, lookup: table => find(table)?.fields,
    verified(table, renames) {
      const entry = find(table);
      if (!entry) return;
      for (const field of entry.fields) {
        if (renames.some(pair => pair.source === field.source && pair.target === field.target)) entry.completed.add(field.source);
      }
    },
  };
  // 同一窗口允许分多批同步。没有获核验的配对仍保留原列名，比较键、顺序和筛选值不变。
  function updates(): MappingUpdate[] {
    return entries.flatMap(({ table, original, fields, completed }) => {
      if (!completed.size || !original.mapping) return [];
      const renamed = fields.filter(field => completed.has(field.source));
      const mapping = original.mapping.map(field => completed.has(field.source) ? { ...field, target: field.source } : field);
      const next: ComparePair = { ...original, mapping };
      const filter = original.filter;
      const match = filter && renamed.find(field => field.target === compareFilterColumn(filter, 'target'));
      if (match && filter) {
        next.filter = { ...filter };
        if (match.source === filter.column) delete next.filter.targetColumn;
        else next.filter.targetColumn = match.source;
      }
      return [{ original, table, fields: renamed, next, filter: match }];
    });
  }
  return { link, updates };
}

/** 返回时重新读取整张表的比较字段。旧名重新出现或任一映射、筛选列已丢失时不可套用回执。 */
export function mappingUpdateCurrent(update: MappingUpdate, source: readonly string[], target: readonly string[]) {
  const left = new Set(source), right = new Set(target);
  const { mapping, filter } = update.next;
  return !!mapping && dataFieldMappingSchema.safeParse(mapping).success &&
    mapping.every(field => left.has(field.source) && right.has(field.target)) &&
    update.fields.every(field => !right.has(field.target)) &&
    (!filter?.column || left.has(filter.column) && right.has(compareFilterColumn(filter, 'target')));
}
