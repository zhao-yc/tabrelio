import { createHash } from 'node:crypto';
import { differenceLayout, differenceMaterial, differenceSelectionZh } from '../shared/batchDifferenceSelection';
import type { ComparePair } from '../shared/dataCompareBatch';
import { mappedKeyNames } from '../shared/dataCompareMapping';
import type { SqliteDataCompareOutput } from '../shared/sqliteDataCompare';
import type { PostgresDataCompareOutput } from '../shared/postgresDataCompare';

const digest = (material: string) => createHash('sha256').update(material).digest('hex');

/** 依据新比较的原始差异定位对应的写入证据。列表序号可变，任一勾选项消失、多次命中或变更都拒绝整批。 */
export function locateBatchDifferences(ids: string[] | undefined, pair: ComparePair, output: SqliteDataCompareOutput | PostgresDataCompareOutput) {
  if (!ids) return;
  const targetKeys = pair.mapping ? mappedKeyNames(pair.mapping, 'target') : output.keyColumns;
  const columns = output.columns.map((column, index) => {
    const source = typeof column === 'string' ? column : column.name;
    return { source, target: pair.mapping?.[index]?.target ?? source, type: typeof column === 'string' ? undefined : column.type };
  });
  const keys = output.keyColumns.map((source, index) => ({ source, target: targetKeys[index] }));
  const layout = digest(differenceLayout(pair.source, pair.target, columns, keys, output.filterScope));
  const wanted = new Set(ids), matched = new Set<string>(), rows = new Map<number, string>();
  for (const [index, row] of output.differences.entries()) {
    const id = digest(differenceMaterial(layout, row));
    if (!wanted.has(id)) continue;
    if (matched.has(id)) throw Error(differenceSelectionZh.stale);
    matched.add(id); rows.set(index, id);
  }
  if (matched.size !== ids.length) throw Error(differenceSelectionZh.stale);
  return rows;
}
