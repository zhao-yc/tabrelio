import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { ResultExportData } from '../shared/contracts';
import { validateResultExportData } from '../shared/resultExport';
import { encodeClipboard, maxClipboardCells } from './gridClipboard';
import { encodeSqliteResultClipboard } from './sqliteTableClipboard';
import { tableCheckedExportZh as text } from './locales/tableCheckedExport.zh-CN';
import { zh } from './locales/zh-CN';

export interface TableCheckedExport {
  readonly scope: object;
  readonly signature: string;
  readonly pages: ReadonlyMap<number, { result: ResultExportData; sqliteStorage?: readonly string[] }>;
  readonly result: ResultExportData;
  readonly sqliteStorage?: readonly string[];
}

/** 按原页位置合并已验证的独立快照。超预算或列投影不一致时保留原收集。 */
export function replaceTableCheckedExport(scope: object, signature: string, current: TableCheckedExport | undefined, position: number, snapshot?: ResultExportData, storage?: readonly string[]): TableCheckedExport | undefined {
  if (current && (current.scope !== scope || current.signature !== signature ||
    snapshot && JSON.stringify(snapshot.columns) !== JSON.stringify(current.result.columns))) throw Error(text.invalid);
  if (storage && storage.length !== snapshot?.rows.length) throw Error(text.invalid);
  const pages = new Map(current?.pages);
  if (snapshot) pages.set(position, { result: snapshot, sqliteStorage: storage?.slice() });
  else pages.delete(position);
  if (!pages.size) return;
  const ordered = [...pages].sort(([left], [right]) => left - right).map(([, value]) => value);
  const result = { columns: ordered[0].result.columns, rows: ordered.flatMap(value => value.result.rows), truncated: ordered.some(value => value.result.truncated) };
  validateResultExportData(result);
  // 只有每页都有逐格存储类才提供类型证据。文件导出继续使用原结果协议。
  const sqliteStorage = ordered.every(value => value.sqliteStorage) ? ordered.flatMap(value => value.sqliteStorage!) : undefined;
  return { scope, signature, pages, result, sqliteStorage };
}

/** 按收集时的可见列和页序生成 TSV 与类型化剪贴板数据，表头只进入 TSV。 */
export function encodeTableCheckedClipboard(collection: TableCheckedExport, includeHeaders: boolean) {
  const { rows, columns } = collection.result;
  if (!rows.length || !columns.length) throw Error(text.invalid);
  if ((rows.length + Number(includeHeaders)) * columns.length > maxClipboardCells) throw Error(zh.clipboard.copyLimit);
  validateResultExportData(collection.result);
  const headers = includeHeaders ? columns.map(column => column.name) : undefined;
  const content = encodeClipboard(rows.map(row => columns.map(column => row[column.key])), headers);
  const sqlite = collection.sqliteStorage ? encodeSqliteResultClipboard({
    rows, columns, sqliteStorage: { version: 1, rows: [...collection.sqliteStorage] },
  }, rows, rows.map((_, index) => index), columns.map(column => column.key)) : undefined;
  return { ...content, sqlite };
}

/** 翻页可暂缺列签名，但旧范围事件只能操作自己渲染时持有的收集。 */
export function useTableCheckedExport(scope: object, signature: string | undefined) {
  const [saved, setSaved] = useState<TableCheckedExport>();
  const live = useRef<TableCheckedExport | undefined>(undefined);
  const value = saved?.scope === scope && (signature === undefined || saved.signature === signature) ? saved : undefined;
  const publish = useCallback((next?: TableCheckedExport) => {
    if (live.current === next) return;
    live.current = next;
    setSaved(next);
  }, []);
  useLayoutEffect(() => {
    if (live.current === saved && saved && !value) publish();
  }, [saved, value, publish]);
  return {
    value,
    current: () => live.current === saved,
    clear: () => publish(),
    replace(position: number, snapshot?: ResultExportData, sqliteStorage?: readonly string[]) {
      if (live.current !== saved || signature === undefined) return;
      publish(replaceTableCheckedExport(scope, signature, value, position, snapshot, sqliteStorage));
    },
  };
}
