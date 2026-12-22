import type { StructureCompareBatchReport, StructureCompareReport } from '../shared/structureCompareReport';
import { structureBrowserZh as text } from './locales/structureReportBrowser.zh-CN';
import type { StructureDetail } from './structureReportBrowser';

type Choice<Key> = { key: Key; selected: boolean; removal: boolean } | string;
export type StructureSync = {
  state(item: StructureDetail): 'selected' | 'available' | 'removal' | 'blocked';
  reason(item: StructureDetail): string | undefined;
  change(items: StructureDetail[], include: boolean, allowRemoval: boolean): string | undefined;
};

/** 内部键只跟随打开窗口时的对象引用。报告和选摘均不保存同步键，也不能从文件恢复勾选能力。 */
export function bindStructureSelection<Key>(document: StructureCompareBatchReport,
  resolve: (index: number, report: StructureCompareReport) => Choice<Key>[] | string,
  apply: (groups: { index: number; keys: Key[] }[], include: boolean) => string | undefined): StructureSync {
  const choices = document.comparisons.map((entry, index) => {
    if (entry.status !== 'compared') return text.staleSelection;
    const bound = resolve(index, entry.report);
    return typeof bound === 'string' || bound.length === entry.report.differences.length ? bound : text.staleSelection;
  });
  function choice({ pair, position, report, row }: StructureDetail): Choice<Key> {
    const entry = document.comparisons[pair - 1], bound = choices[pair - 1];
    if (entry?.status !== 'compared' || entry.report !== report || report.differences[position - 1] !== row) return text.staleSelection;
    return typeof bound === 'string' ? bound : bound[position - 1] ?? text.staleSelection;
  }
  return {
    state(item) {
      const binding = choice(item);
      return typeof binding === 'string' ? 'blocked' : binding.selected ? 'selected' : binding.removal ? 'removal' : 'available';
    },
    reason(item) {
      const binding = choice(item);
      return typeof binding === 'string' ? binding : undefined;
    },
    // 全部核对完成后才交给原窗口更新。跨表重复名称、已勾选项和仅目标项均须按实际差异处理。
    change(items, include, allowRemoval) {
      const groups = new Map<number, Key[]>();
      let previousPair = 0, previousPosition = 0;
      for (const item of items) {
        const binding = choice(item);
        if (typeof binding === 'string') return binding;
        if (item.pair < previousPair || (item.pair === previousPair && item.position <= previousPosition)) return text.staleSelection;
        previousPair = item.pair; previousPosition = item.position;
        if (binding.selected === include) continue;
        if (include && binding.removal && !allowRemoval) return text.removalRequired;
        const index = item.pair - 1;
        const keys = groups.get(index) ?? [];
        keys.push(binding.key);
        groups.set(index, keys);
      }
      if (!groups.size) return text.noChange;
      return apply([...groups].map(([index, keys]) => ({ index, keys })), include);
    },
  };
}
