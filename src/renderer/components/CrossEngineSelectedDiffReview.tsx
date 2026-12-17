import { Fragment, useEffect, useState } from 'react';
import { crossEngineCompareReportZh as reportText } from '../../shared/crossEngineCompareReport';
import { crossEngineComparePageSize, crossEngineSyncRowId, type CrossEngineCompareRecord, type CrossEngineCompareSelectedRow,
  type CrossEngineSyncRow, type CrossEngineTransferCompareTable } from '../../shared/postgresMysqlTransfer';
import { errorMessage, invoke } from '../lib';
import { dataCompareResultZh as reviewText } from '../locales/dataCompareResult.zh-CN';
import { postgresMysqlTransferZh as text } from '../locales/postgresMysqlTransfer.zh-CN';
import { CompareValue, CrossEngineCompareRecordView } from './CrossEngineCompareDetails';
import { ErrorBox } from './ui';

type SelectedRows = ReadonlyMap<string, CrossEngineSyncRow>;

export function CrossEngineSelectedDiffReview({ snapshotId, tables, selected, locked, onRemove, onUpdate, onExport }: {
  snapshotId: string; tables: readonly CrossEngineTransferCompareTable[]; selected: SelectedRows; locked: boolean;
  onRemove(row: CrossEngineSyncRow): void; onUpdate(row: CrossEngineSyncRow): void; onExport(): void;
}) {
  const [requestedPage, setRequestedPage] = useState(0);
  const [loaded, setLoaded] = useState<{ selected: SelectedRows; page: number; records?: CrossEngineCompareSelectedRow[]; error?: string }>();
  const [openRow, setOpenRow] = useState<CrossEngineSyncRow>();
  const [detail, setDetail] = useState<{ row: CrossEngineSyncRow; record?: CrossEngineCompareRecord; error?: string }>();
  const pageCount = Math.max(1, Math.ceil(selected.size / crossEngineComparePageSize));
  const page = Math.min(requestedPage, pageCount - 1);
  const current = loaded?.selected === selected && loaded.page === page ? loaded : undefined;
  const expanded = openRow && selected.has(crossEngineSyncRowId(openRow)) ? openRow : undefined;
  const updating = expanded?.side === 'changed' ? selected.get(crossEngineSyncRowId(expanded)) : undefined;
  const currentDetail = expanded && detail?.row === expanded ? detail : undefined;

  useEffect(() => {
    if (!selected.size) return;
    let active = true;
    void invoke('mysql.dataTransfer.crossCompareSelectionPage', { snapshotId, page, rows: [...selected.values()] })
      .then(records => { if (active) setLoaded({ selected, page, records }); },
        reason => { if (active) setLoaded({ selected, page, error: errorMessage(reason) }); });
    return () => { active = false; };
  }, [snapshotId, selected, page]);

  useEffect(() => {
    if (!expanded) return;
    let active = true;
    void invoke('mysql.dataTransfer.crossCompareRecord', { snapshotId, tableIndex: expanded.tableIndex, side: expanded.side, rowIndex: expanded.rowIndex })
      .then(record => { if (active) setDetail({ row: expanded, record }); },
        reason => { if (active) setDetail({ row: expanded, error: errorMessage(reason) }); });
    return () => { active = false; };
  }, [snapshotId, expanded]);

  const totals = { source: 0, changed: 0, target: 0 };
  for (const row of selected.values()) totals[row.side]++;
  function changePage(next: number) { setRequestedPage(next); setOpenRow(undefined); setDetail(undefined); }

  return <section className="cross-compare-details" aria-label={reviewText.review}>
    <p>{selected.size ? text.compareSelectionSummary(totals.source, totals.changed, totals.target) : text.noSelectedChanges}</p>
    {!!selected.size && <button type="button" disabled={locked} onClick={onExport}>{reportText.saveSelected}</button>}
    <ErrorBox message={current?.error ?? ''}/>
    {!!selected.size && !current && <p role="status">{text.working}</p>}
    {current?.records && <>
      <div className="schema-compare-results cross-compare-grid">
        <table aria-label={reviewText.review}><thead><tr>
          <th>{text.rowNumber}</th><th>{text.table}</th><th>{text.compareSyncActionColumn}</th><th>{text.compareSelectionKey}</th>
          <th>{text.fieldValues}</th><th>{text.compareSyncSelection}</th>
        </tr></thead><tbody>{current.records.map((row, index) => {
          const id = crossEngineSyncRowId(row), ordinal = page * crossEngineComparePageSize + index + 1;
          const table = tables[row.tableIndex], showing = expanded && id === crossEngineSyncRowId(expanded);
          const updateFields = selected.get(id)?.updateFields;
          return <tr key={id} data-selected={!!showing}>
            <td>{ordinal}</td><th scope="row">{table.source} → {table.target}</th><td>{text.compareSyncAction[row.side]}</td>
            <td>{table.compareKey?.map((key, position) => {
              const column = table.fields.findIndex(field => field.target === key);
              return <Fragment key={key}>{position > 0 && ' / '}<CompareValue value={row.values[column]} shortened={row.shortened.includes(column)}/></Fragment>;
            })}</td>
            <td><button type="button" disabled={locked} aria-label={text.openRecord(ordinal)} aria-expanded={!!showing}
              onClick={() => { setOpenRow(showing ? undefined : row); setDetail(undefined); }}>{text.fieldValues}</button>
              {updateFields && <small>{text.syncUpdateFields(updateFields.length)}</small>}</td>
            <td><button type="button" disabled={locked} aria-label={text.removeSelectedChange(ordinal)}
              onClick={() => onRemove(row)}>{text.removeSelectedChangeAction}</button></td>
          </tr>;
        })}</tbody></table>
      </div>
      <div className="schema-compare-pair-actions">
        <button type="button" disabled={locked || page === 0} onClick={() => changePage(page - 1)}>{text.previousDifferences}</button>
        <span>{text.differencePage(page + 1, pageCount, selected.size)}</span>
        <button type="button" disabled={locked || page + 1 >= pageCount} onClick={() => changePage(page + 1)}>{text.nextDifferences}</button>
      </div>
    </>}
    <ErrorBox message={currentDetail?.error ?? ''}/>
    {expanded && !currentDetail && <p role="status">{text.working}</p>}
    {expanded && currentDetail?.record && <CrossEngineCompareRecordView record={currentDetail.record} table={tables[expanded.tableIndex]} update={updating ? {
      selected: updating.updateFields, disabled: locked, onChange: updateFields => onUpdate({ ...updating, updateFields }),
    } : undefined}/>}
  </section>;
}
