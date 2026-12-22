import type { StructureCompareBatchReport } from '../shared/structureCompareReport';
import { indexStructureReport, structureDefinition, type StructureDetail } from './structureReportBrowser';

type Pair = ReturnType<typeof indexStructureReport>['objects'][number];
export type RecheckState = 'gone' | 'remaining' | 'changed' | 'fresh' | 'uncertain';
export type RecheckRow = { state: RecheckState; before?: StructureDetail; after?: StructureDetail; item: StructureDetail };

/** 连接身份由比较窗口核对。再按原顺序逐对核对两份投影，只返回当前结果，不将历史对象交给同步入口。 */
export function currentRecheckDocument(after: StructureCompareBatchReport, capture: () => StructureCompareBatchReport) {
  try {
    const fresh = capture();
    if (fresh.engine !== after.engine || fresh.comparisons.length !== after.comparisons.length) return;
    for (const [i, entry] of fresh.comparisons.entries()) {
      if (JSON.stringify(entry) !== JSON.stringify(after.comparisons[i])) return;
    }
    return fresh;
  } catch {
    // 目录已卸载或当前范围超过报告预算时仍可只读查看上次复查。
    return undefined;
  }
}

/** 核对清单始终按当前比较的原始顺序排列。复查列表沿用旧报告顺序，不能直接拿列表下标调整同步。 */
export function selectableRecheckRows(rows: RecheckRow[]) {
  return rows.filter((row): row is RecheckRow & { after: StructureDetail } =>
    !!row.after && row.state !== 'gone' && row.state !== 'uncertain')
    .sort((a, b) => a.after.ordinal - b.after.ordinal);
}

export function groupStructureItems<T>(items: T[], key: (item: T) => string) {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const id = key(item), bucket = groups.get(id);
    if (bucket) bucket.push(item);
    else groups.set(id, [item]);
  }
  return groups;
}

// 连接 ID 与库名由窗口校验。表名区分大小写和方向，服务端版本号不能使仅有「相同」摘要的表失配。
export function structurePairKey({ view, source, target }: Pick<Pair, 'view' | 'source' | 'target'>) {
  return JSON.stringify([view, source.connection, source.database, source.table, target.connection, target.database, target.table]);
}

export function reliableStructurePair({ entry }: Pair) {
  if (entry.status === 'summary') return entry.reason === 'same' &&
    !entry.counts.added && !entry.counts.changed && !entry.counts.removed && !entry.counts.unknown;
  if (entry.status !== 'compared') return false;
  const { coverage, engine } = entry.report;
  // MySQL 固定保留两侧未纳入比较的表尾选项。它们不影响已明确比较的字段、索引等明细。
  return !coverage || coverage.comparable && coverage.ignoredFragments.every(fragment =>
    engine === 'mysql-family' && fragment.category === 'tableOptions');
}

function byItem(document: StructureCompareBatchReport, ids: Map<string, number>) {
  const index = indexStructureReport(document), { objects, rows } = index;
  // 名称可能很长。每对对象只编码一次，明细索引复用两次比较共享的短编号。
  const keys = objects.map(structurePairKey);
  for (const key of keys) if (!ids.has(key)) ids.set(key, ids.size);
  return { index, keys, pairs: groupStructureItems(objects, item => keys[item.pair - 1]),
    items: groupStructureItems(rows, item => JSON.stringify([ids.get(keys[item.pair - 1]), item.row.category, item.row.name])) };
}

/** 文件经严格解析后属性顺序可能改变。规范对象键序，仍逐项保留有意义的数组顺序。 */
export function structureSignature(value: unknown) {
  return JSON.stringify(value, (_, item) => !item || typeof item !== 'object' || Array.isArray(item) ? item :
    Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]])));
}

/** 同名差异的状态、顺序、定义和阻断条件都需要一致。视图选项与备注独立核对。 */
function signature(item: StructureDetail) {
  const { report, row } = item;
  if (!report.viewDefinitions) return structureSignature(row);
  const part = (side: 'source' | 'target') => row.name === 'create' ? report.viewDefinitions?.[side] :
    row.name === 'definition' ? [structureDefinition(item, side), report.viewDefinitions?.[side]?.columns] : structureDefinition(item, side);
  return structureSignature([row, part('source'), part('target')]);
}

/** 只核对两份报告中的差异项。无法一一匹配时保留原始各行，不把缺失、失效或局部结果解释成差异消失。 */
export function compareAfterSync(before: StructureCompareBatchReport, after: StructureCompareBatchReport) {
  const pairs = new Map<string, number>(), trusted = new Set<string>();
  const left = byItem(before, pairs), right = byItem(after, pairs);
  for (const key of pairs.keys()) {
    const a = left.pairs.get(key), b = right.pairs.get(key);
    if (before.engine === after.engine && a?.length === 1 && b?.length === 1 && reliableStructurePair(a[0]) && reliableStructurePair(b[0])) trusted.add(key);
  }
  const rows: RecheckRow[] = [];
  const counts: Record<RecheckState, number> = { gone: 0, remaining: 0, changed: 0, fresh: 0, uncertain: 0 };
  const add = (state: RecheckState, before?: StructureDetail, after?: StructureDetail) => {
    rows.push({ state, before, after, item: after ?? before! });
    counts[state]++;
  };
  for (const key of new Set([...left.items.keys(), ...right.items.keys()])) {
    const old = left.items.get(key) ?? [], current = right.items.get(key) ?? [];
    const a = old[0], b = current[0];
    const pair = a ? left.keys[a.pair - 1] : right.keys[b.pair - 1];
    if (old.length > 1 || current.length > 1 || !trusted.has(pair)) {
      for (const item of old) add('uncertain', item);
      for (const item of current) add('uncertain', undefined, item);
    } else if (a?.row.status === 'unknown' || b?.row.status === 'unknown') add('uncertain', a, b);
    else if (!b) add('gone', a);
    else if (!a) add('fresh', undefined, b);
    else add(signature(a) === signature(b) ? 'remaining' : 'changed', a, b);
  }
  return { rows, counts, before: left.index.objects, after: right.index.objects, current: right.index, incomplete: pairs.size - trusted.size };
}
