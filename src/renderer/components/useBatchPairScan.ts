import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ComparePair, CompareScope } from '../../shared/dataCompareBatch';
import type { DataCompareProfileFamily } from '../../shared/dataCompareProfiles';
import { errorMessage } from '../lib';
import { useWorkspace } from '../store';

export type BatchPairScope = {
  family: DataCompareProfileFamily; source: CompareScope; target: CompareScope; pairs: ComparePair[];
};

/** 批量配置按打开时的顺序逐对读取。取消、换连接或清单变化后不再派发请求，已取得的目录由读取方释放。 */
export function useBatchPairScan<Row extends { pair: ComparePair }>(scope: BatchPairScope, pending: ComparePair[],
  read: (pair: ComparePair, current: () => boolean) => Promise<Row | undefined>) {
  const versions = useWorkspace(state => state.connectionVersions);
  const version = (all: typeof versions) => [all[scope.source.connectionId] ?? 0, all[scope.target.connectionId] ?? 0].join('/');
  const [start] = useState(() => ({ ...scope, version: version(versions), pending, read }));
  const stale = start.pairs !== scope.pairs || start.source !== scope.source || start.target !== scope.target ||
    start.family !== scope.family || start.version !== version(versions);
  const [rows, setRows] = useState<(Row | { pair: ComparePair; error: string })[]>([]);
  const panel = useRef<HTMLElement>(null);
  const currentVersion = () => !stale && start.version === version(useWorkspace.getState().connectionVersions);
  useLayoutEffect(() => {
    panel.current?.focus?.();
    panel.current?.scrollIntoView?.({ block: 'start' });
  }, []);
  useEffect(() => {
    if (stale) return;
    let live = true;
    const current = () => live && currentVersion();
    async function scan() {
      for (const pair of start.pending) {
        if (!current()) return;
        try {
          const row = await start.read(pair, current);
          if (!row || !current()) return;
          setRows(previous => [...previous, row]);
        } catch (reason) {
          if (!current()) return;
          const error = errorMessage(reason);
          setRows(previous => [...previous, { pair, error }]);
        }
      }
    }
    void scan();
    return () => { live = false; };
  }, [start, stale]);
  const count = start.pending.length;
  return { panel, rows, setRows, count, stale, done: !stale && rows.length === count, currentVersion };
}
