import { foldSqliteCompletionName } from '../shared/sqliteCompletion';
import { tablePairRulesZh as text } from './locales/tablePairRules.zh-CN';
import type { TablePair } from './tablePairRules';

export type TransferPairScope = {
  family: 'sqlite' | 'mysql' | 'postgresql'; sameScope: boolean;
  candidates: readonly string[]; allTargets: readonly string[];
  reserved: readonly TablePair[]; sourceParents?: readonly string[];
};

/** 传输的重名规则由各自的配置契约决定，与预览里可选的忽略大小写无关。保留目录原名用于提交。 */
export function transferPairScope({ family, sameScope, candidates, allTargets, reserved, sourceParents }: TransferPairScope) {
  const key = family === 'sqlite' ? foldSqliteCompletionName : family === 'mysql' ? (s: string) => s.toLowerCase() : (s: string) => s;
  const local = family === 'sqlite' && sameScope;
  const from = new Set(reserved.map(pair => key(pair.source)));
  const to = new Set(reserved.map(pair => key(pair.target)));
  // SQLite 同文件的写入不能影响批内任一来源，外键转换中读取的来源父表也要保留。
  const reads = new Set([...from, ...(sourceParents ?? []).map(key)]);
  const sources = candidates.filter(name => !from.has(key(name)) && !(local && to.has(key(name))));
  const targets = allTargets.filter(name => !to.has(key(name)) && !(local && reads.has(key(name))));
  const left = new Set(sources), right = new Set(targets);
  function selectionError(pairs: readonly TablePair[]) {
    const selectedSources = new Set<string>(), selectedTargets = new Set<string>();
    for (const pair of pairs) {
      if (!left.has(pair.source) || !right.has(pair.target)) return text.stalePair;
      const a = key(pair.source), b = key(pair.target);
      if (sameScope && a === b) return text.sameTable(pair.source);
      if (selectedSources.has(a)) return text.repeated(pair.source);
      if (selectedTargets.has(b)) return text.repeated(pair.target);
      if (local && selectedTargets.has(a)) return text.overlap(pair.source);
      if (local && selectedSources.has(b)) return text.overlap(pair.target);
      selectedSources.add(a); selectedTargets.add(b);
    }
  }
  return { sources, targets, selectionError };
}
