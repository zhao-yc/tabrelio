import { useEffect, useState } from 'react';
import { crossEngineComparePageSize, type CrossEngineComparePage, type CrossEngineComparePageInput, type CrossEngineCompareRecord,
  type CrossEngineTransferCompareTable } from '../../shared/postgresMysqlTransfer';
import { errorMessage, invoke } from '../lib';
import { postgresMysqlTransferZh as text } from '../locales/postgresMysqlTransfer.zh-CN';
import { ErrorBox, Field } from './ui';

function CompareValue({ value, shortened = false }: { value: string | null; shortened?: boolean }) {
  if (value === null) return <em>{text.nullValue}</em>;
  if (value === '') return <em>{text.emptyValue}</em>;
  return <code>{value}{shortened && '…'}</code>;
}

export function CrossEngineCompareDetails({ snapshotId, tableIndex, table, locked, onClose }: {
  snapshotId: string; tableIndex: number; table: CrossEngineTransferCompareTable; locked: boolean; onClose(): void;
}) {
  const [side, setSide] = useState<CrossEngineComparePageInput['side']>(table.sourceOnly ? 'source' : 'target');
  const [pageNumber, setPageNumber] = useState(0);
  const [page, setPage] = useState<CrossEngineComparePage>();
  const [rowIndex, setRowIndex] = useState<number>();
  const [record, setRecord] = useState<CrossEngineCompareRecord>();
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    void invoke('mysql.dataTransfer.crossComparePage', { snapshotId, tableIndex, side, page: pageNumber })
      .then(value => { if (current) setPage(value); }, reason => { if (current) setError(errorMessage(reason)); });
    return () => { current = false; };
  }, [snapshotId, tableIndex, side, pageNumber]);
  useEffect(() => {
    if (rowIndex === undefined) return;
    let current = true;
    void invoke('mysql.dataTransfer.crossCompareRecord', { snapshotId, tableIndex, side, rowIndex })
      .then(value => { if (current) setRecord(value); }, reason => { if (current) setError(errorMessage(reason)); });
    return () => { current = false; };
  }, [snapshotId, tableIndex, side, rowIndex]);

  function chooseRecord(index?: number) { setRowIndex(index); setRecord(undefined); setError(''); }
  function choosePage(index: number) { chooseRecord(); setPage(undefined); setPageNumber(index); }

  const pageCount = Math.max(1, Math.ceil((page?.groups ?? 0) / crossEngineComparePageSize));
  return <section className="cross-compare-details" aria-label={text.differenceDetails}>
    <div className="schema-compare-pair-actions">
      <Field label={text.differenceSide}>
        <select aria-label={text.differenceSide} value={side} disabled={locked} onChange={event => {
          const next = event.target.value as CrossEngineComparePageInput['side'];
          if (next === side) return;
          setSide(next); choosePage(0);
        }}>
          <option value="source">{text.sourceOnlyRows}（{table.sourceOnly}）</option>
          <option value="target">{text.targetOnlyRows}（{table.targetOnly}）</option>
        </select>
      </Field>
      <button type="button" disabled={locked} onClick={onClose}>{text.closeDifferences}</button>
    </div>
    <ErrorBox message={error}/>
    {!page && !error && <p role="status">{text.working}</p>}
    {page && (!page.records.length ? <p>{text.noDifferencesOnSide}</p> : <>
      <div className="schema-compare-results cross-compare-grid">
        <table aria-label={text.differenceRows}><thead><tr><th>{text.rowNumber}</th><th>{text.occurrences}</th>
          {table.fields.map(field => <th key={field.target}>{field.source} → {field.target}</th>)}<th>{text.fieldValues}</th>
        </tr></thead><tbody>{page.records.map(row => <tr key={row.rowIndex} data-selected={rowIndex === row.rowIndex}>
          <th scope="row">{row.rowIndex + 1}</th><td>{row.copies}</td>
          {row.values.map((value, index) => <td key={table.fields[index].target}>
            <CompareValue value={value} shortened={row.shortened.includes(index)}/>
          </td>)}
          <td><button type="button" disabled={locked} aria-expanded={rowIndex === row.rowIndex}
            aria-label={text.openRecord(row.rowIndex + 1)} onClick={() => chooseRecord(rowIndex === row.rowIndex ? undefined : row.rowIndex)}>
            {text.fieldValues}</button></td>
        </tr>)}</tbody></table>
      </div>
      <div className="schema-compare-pair-actions">
        <button type="button" disabled={locked || pageNumber === 0} onClick={() => choosePage(pageNumber - 1)}>{text.previousDifferences}</button>
        <span>{text.differencePage(pageNumber + 1, pageCount, page.groups)}</span>
        <button type="button" disabled={locked || pageNumber + 1 >= pageCount} onClick={() => choosePage(pageNumber + 1)}>{text.nextDifferences}</button>
      </div>
    </>)}
    {rowIndex !== undefined && !record && !error && <p role="status">{text.working}</p>}
    {record && <section className="cross-compare-record" aria-label={text.openRecord(record.rowIndex + 1)}>
      <p>{text.recordCopies(record.rowIndex + 1, record.copies)}</p>
      <dl>{table.fields.map((field, index) => <div key={field.target}>
        <dt>{field.source} → {field.target}</dt><dd><pre><CompareValue value={record.values[index]}/></pre></dd>
      </div>)}</dl>
    </section>}
  </section>;
}
