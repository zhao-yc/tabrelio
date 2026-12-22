import { dataCompareBatchConfigurationSchema, type ComparePair, type DataCompareBatchConfiguration } from '../shared/dataCompareBatch';
import { comparedTransferDraft, resolveComparedTransferKey, type ComparedWriteMode } from './comparedTableTransfer';
import type { CompareIndexKey } from './dataCompareFields';
import { compareKeyPlan } from './dataCompareKeyPlan';
import { checkedTransferFields, type FieldOverride } from './comparedTransferFields';
import { keyedTransferZh as text } from './locales/dataCompareBatch.zh-CN';

export interface KeyReviewRow {
  pair: ComparePair;
  sourceNames: string[];
  targetNames: string[];
  sourcePrimary: string[];
  keys: CompareIndexKey[];
  original?: CompareIndexKey;
  issue?: string;
  chosen?: CompareIndexKey;
  fields?: FieldOverride['fields'];
  mode?: ComparedWriteMode;
}
export type KeyReadResult = KeyReviewRow | { pair: ComparePair; error: string };

/** PostgreSQL 传输按字段集合绑定键，不能承诺按名称区分同列的多个索引。 */
export function availableTransferKeys(family: DataCompareBatchConfiguration['family'], keys: CompareIndexKey[]) {
  if (family !== 'postgresql') return keys;
  const signature = (key: CompareIndexKey) => JSON.stringify([...key.columns].sort());
  const seen = new Set<string>(), repeated = new Set<string>();
  for (const key of keys) {
    const id = signature(key);
    if (seen.has(id)) repeated.add(id);
    seen.add(id);
  }
  return keys.filter(key => key.primary || !repeated.has(signature(key)));
}

/** 调整只用于本次传输。保留原来的异名配对，只为缺少的键补同名列。无显式映射时列出全部同名配对。 */
export function transferKeyPlan(row: KeyReviewRow, key?: CompareIndexKey) {
  return compareKeyPlan(row.sourceNames, row.targetNames, row.pair.mapping ?? [], undefined, key, !row.pair.mapping);
}

export function hasTransferKey(row: KeyReadResult): row is KeyReviewRow {
  return !('error' in row) && !!(row.chosen ?? row.original);
}

/** 只允许明确排除表对，未处理的失败行不可消失。按原清单顺序重新校验选区和映射，不修改比较或同步方案。 */
export function reviewedTransferDraft(input: DataCompareBatchConfiguration, rows: KeyReadResult[],
  excluded: ReadonlySet<ComparePair>, mode: ComparedWriteMode) {
  if (rows.length !== input.pairs.length || input.pairs.some((pair, i) => rows[i]?.pair !== pair)) throw Error(text.stale);
  const selected = rows.filter(row => !excluded.has(row.pair));
  if (!selected.length || selected.length + excluded.size !== rows.length) throw Error(text.stale);
  const entries = selected.map(row => {
    if (!hasTransferKey(row)) throw Error(text.blocked);
    const key = (row.chosen ?? row.original)!;
    if (!row.keys.includes(key)) throw Error(text.stale);
    if (row.fields) {
      if (!row.chosen) throw Error(text.stale);
      const mapping = checkedTransferFields(row, key, row.fields);
      return { row, key, pair: { ...row.pair, mapping } };
    }
    if (!row.chosen) return { row, key, pair: row.pair };
    const plan = transferKeyPlan(row, row.chosen);
    if ('issue' in plan) throw Error(text.stale);
    return { row, key, pair: { ...row.pair, mapping: plan.mapping } };
  });
  const batch = dataCompareBatchConfigurationSchema.parse({ family: input.family, source: input.source, target: input.target,
    pairs: entries.map(entry => entry.pair) });
  return comparedTransferDraft(batch, { mode, rows: entries.map(({ row, key }, i) => ({
    ...resolveComparedTransferKey(batch.pairs[i], row.sourcePrimary, [key]), mode: row.mode, sourceNames: row.sourceNames,
  })) });
}
