import type { TransferImpact } from './transferBatchImpact';

export type TransferPairName = { source: string; target: string };
export type TransferSplit = { current: TransferPairName[]; pending: TransferPairName[]; status: 'ready' | 'committed' | 'unknown' };

/** 核对原清单中每一对表。外键顺序、明细排序和勾选顺序都不能改变草稿顺序。 */
export function partitionTransfer(pairs: TransferPairName[], rows: TransferImpact[], selected: ReadonlySet<string>,
  sameDatabase: boolean) {
  if (!selected.size || selected.size >= pairs.length) return 'size';
  const sources = new Map(rows.map(row => [row.source, row.target]));
  if (rows.length !== pairs.length || sources.size !== pairs.length || new Set(pairs.map(pair => pair.source)).size !== pairs.length ||
    pairs.some(pair => sources.get(pair.source) !== pair.target)) return 'stale';
  const current = pairs.filter(pair => selected.has(pair.source));
  const pending = pairs.filter(pair => !selected.has(pair.source));
  if (current.length !== selected.size) return 'stale';
  // 同库连续传输时，不能让首批覆盖下一批尚未读取的来源。大小写不敏感的服务器也要覆盖。
  if (sameDatabase && current.some(pair => pending.some(other => pair.target.toLowerCase() === other.source.toLowerCase()))) return 'overlap';
  return { current, pending, status: 'ready' } satisfies TransferSplit;
}

/** 提交成功后只取未执行的原对象，不从预览反推字段、匹配键或筛选。缺项时不返回部分清单。 */
export function splitEntries<T>(all: T[], pairs: TransferPairName[], name: (entry: T) => string): T[] {
  const wanted = new Set(pairs.map(pair => pair.source));
  const result = all.filter(entry => wanted.has(name(entry)));
  return result.length === pairs.length && result.every((entry, i) => name(entry) === pairs[i].source) ? result : [];
}
