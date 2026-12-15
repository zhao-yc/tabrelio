import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { encodeTableCheckedClipboard, type FilteredCollectionRead, type TableCheckedExport } from '../tableCheckedExport';
import { tableCheckedExportZh as text } from '../locales/tableCheckedExport.zh-CN';
import { copyInsertSqlZh } from '../../shared/copyInsertSql.zh-CN';
import { cellClipboardType, writeTableClipboardEvent } from '../gridClipboard';
import { sqliteCellClipboardType } from '../sqliteTableClipboard';
import { appModalSelector } from '../modalSelectors';
import { errorMessage } from '../lib';
import { useWorkspace } from '../store';
import { ActionMenu } from './ActionMenu';

interface Props {
  collection?: TableCheckedExport;
  position: number;
  selected: number;
  ready: boolean;
  hasDrafts: boolean;
  isCurrent(): boolean;
  onCollect(): void;
  filteredReadScope?: readonly unknown[];
  readFiltered?(): Promise<FilteredCollectionRead>;
  onReplaceFiltered?(read: FilteredCollectionRead): void;
  onExport(): void;
  buildInsertSql?(collection: TableCheckedExport): string;
  onTransfer?(): void;
  onChooseTransfer?(): void;
  canTransfer?: boolean;
  stageTransfer?: boolean;
  onClear(): void;
}

export function TableCheckedExportActions({ collection, position, selected, ready, hasDrafts, isCurrent, onCollect,
  filteredReadScope, readFiltered, onReplaceFiltered, onExport, buildInsertSql, onTransfer, onChooseTransfer, canTransfer, stageTransfer, onClear }: Props) {
  const collectedPage = !collection?.filtered && collection?.pages.has(position);
  const [reading, setReading] = useState(false);
  const pending = useRef<{ scope: readonly unknown[]; collection?: TableCheckedExport; invalid: boolean }>(undefined);
  const sourceCurrent = () => ready && isCurrent() && !document.querySelector(appModalSelector);
  const currentSource = useRef(sourceCurrent);
  const copyCurrent = () => !pending.current && !!collection && sourceCurrent();
  // 切走、刷新或改布局后即使恢复原值，也不能发布旧读取结果。
  useLayoutEffect(() => {
    currentSource.current = sourceCurrent;
    const request = pending.current;
    if (request && (!ready || !readFiltered || request.collection !== collection || request.scope.length !== filteredReadScope?.length ||
        request.scope.some((value, index) => !Object.is(value, filteredReadScope[index])))) request.invalid = true;
  });
  useEffect(() => {
    const stop = useWorkspace.subscribe((state, previous) => {
      if (pending.current && state.settings.activeTabId !== previous.settings.activeTabId) pending.current.invalid = true;
    });
    return () => { stop(); pending.current = undefined; };
  }, []);
  async function collectFiltered(): Promise<void> {
    if (!readFiltered || !onReplaceFiltered || !filteredReadScope || pending.current || !sourceCurrent()) return;
    const request = { scope: filteredReadScope, collection, invalid: false };
    pending.current = request;
    setReading(true);
    const current = () => pending.current === request && !request.invalid && currentSource.current();
    try {
      const result = await readFiltered();
      if (current()) onReplaceFiltered(result);
    } catch (reason) {
      if (current()) useWorkspace.getState().notify(errorMessage(reason), true);
    } finally {
      if (pending.current === request) { pending.current = undefined; setReading(false); }
    }
  }
  function copy(includeHeaders: boolean): void {
    if (!collection || !copyCurrent()) return;
    try {
      const content = encodeTableCheckedClipboard(collection, includeHeaders);
      writeTableClipboardEvent(copyCurrent, data => {
        data.setData('text/plain', content.text);
        data.setData(cellClipboardType, content.typed);
        if (content.sqlite !== undefined) data.setData(sqliteCellClipboardType, content.sqlite);
      });
      useWorkspace.getState().notify(text.copied(collection.result.rows.length));
    } catch (reason) { useWorkspace.getState().notify(errorMessage(reason), true); }
  }
  function copyInsert(): void {
    if (!collection || !buildInsertSql || !copyCurrent()) return;
    try {
      const sql = buildInsertSql(collection);
      writeTableClipboardEvent(copyCurrent, data => data.setData('text/plain', sql));
      useWorkspace.getState().notify(copyInsertSqlZh.copied);
    } catch (reason) { useWorkspace.getState().notify(errorMessage(reason), true); }
  }
  const actionsReady = ready && !reading;
  return <div className="query-row-details-actions" role="group" aria-label={text.region} title={hasDrafts ? text.clean : text.hint}>
    <button type="button" title={collection?.filtered ? text.collectPageAfterFilterHint : undefined}
      disabled={!actionsReady || !collectedPage && !selected} onClick={onCollect}>{collectedPage ? text.replace : text.collect}</button>
    {readFiltered && <button type="button" title={text.collectFilteredHint} disabled={!actionsReady}
      onClick={() => void collectFiltered()}>{reading ? text.collectingFiltered : text.collectFiltered}</button>}
    <ActionMenu label={text.copy} disabled={!actionsReady || !collection} isCurrent={copyCurrent}>
      <button type="button" onClick={() => copy(false)}>{text.copyValues}</button>
      <button type="button" onClick={() => copy(true)}>{text.copyWithHeaders}</button>
      {buildInsertSql && <button type="button" onClick={copyInsert}>{text.copyInsert}</button>}
    </ActionMenu>
    <button type="button" disabled={!actionsReady || !collection} onClick={onExport}>{text.export}</button>
    {onChooseTransfer && <button type="button" disabled={!actionsReady || !collection || !canTransfer} onClick={() => {
      if (copyCurrent()) onChooseTransfer();
    }}>{text.chooseTransfer}</button>}
    {onTransfer && <button type="button" disabled={!actionsReady || !collection || !canTransfer} onClick={onTransfer}>{stageTransfer ? text.stageTransfer : text.transfer}</button>}
    <button type="button" disabled={!actionsReady || !collection} onClick={onClear}>{text.clear}</button>
    {collection && <span role="status">{collection.filtered ? text.filteredSummary(collection.result.rows.length) : text.summary(collection.pages.size, collection.result.rows.length)}</span>}
  </div>;
}
