import { encodeTableCheckedClipboard, type TableCheckedExport } from '../tableCheckedExport';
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
  onExport(): void;
  buildInsertSql?(collection: TableCheckedExport): string;
  onTransfer?(): void;
  canTransfer?: boolean;
  stageTransfer?: boolean;
  onClear(): void;
}

export function TableCheckedExportActions({ collection, position, selected, ready, hasDrafts, isCurrent, onCollect, onExport, buildInsertSql, onTransfer, canTransfer, stageTransfer, onClear }: Props) {
  const collectedPage = collection?.pages.has(position);
  const copyCurrent = () => ready && !!collection && isCurrent() && !document.querySelector(appModalSelector);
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
  return <div className="query-row-details-actions" role="group" aria-label={text.region} title={hasDrafts ? text.clean : text.hint}>
    <button type="button" disabled={!ready || !collectedPage && !selected} onClick={onCollect}>{collectedPage ? text.replace : text.collect}</button>
    <ActionMenu label={text.copy} disabled={!ready || !collection} isCurrent={copyCurrent}>
      <button type="button" onClick={() => copy(false)}>{text.copyValues}</button>
      <button type="button" onClick={() => copy(true)}>{text.copyWithHeaders}</button>
      {buildInsertSql && <button type="button" onClick={copyInsert}>{text.copyInsert}</button>}
    </ActionMenu>
    <button type="button" disabled={!ready || !collection} onClick={onExport}>{text.export}</button>
    {onTransfer && <button type="button" disabled={!ready || !collection || !canTransfer} onClick={onTransfer}>{stageTransfer ? text.stageTransfer : text.transfer}</button>}
    <button type="button" disabled={!ready || !collection} onClick={onClear}>{text.clear}</button>
    {collection && <span role="status">{text.summary(collection.pages.size, collection.result.rows.length)}</span>}
  </div>;
}
