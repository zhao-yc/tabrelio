import { useEffect, useState } from 'react';
import { crossEngineCompareReportZh as reportText } from '../../shared/crossEngineCompareReport';
import { dataCompareKeySearchLimit } from '../../shared/dataCompareValues';
import { crossEngineCanSyncChangedFields, crossEngineComparePageSize, crossEngineSyncLimit, crossEngineSyncRowId, type CrossEngineCompareFillResult, type CrossEngineComparePage, type CrossEngineComparePageInput,
  type CrossEngineCompareRecord, type CrossEngineCompareSearch, type CrossEngineCompareValueSearch, type CrossEngineSyncRow,
  type CrossEngineTransferCompareTable } from '../../shared/postgresMysqlTransfer';
import { errorMessage, invoke } from '../lib';
import { postgresMysqlTransferZh as text } from '../locales/postgresMysqlTransfer.zh-CN';
import { ErrorBox, Field } from './ui';

export function CompareValue({ value, shortened = false }: { value: string | null; shortened?: boolean }) {
  if (value === null) return <em>{text.nullValue}</em>;
  if (value === '') return <em>{text.emptyValue}</em>;
  return <code>{value}{shortened && '…'}</code>;
}

type UpdateFields = { selected?: readonly number[]; disabled: boolean; onChange(next?: number[]): void };

export function CrossEngineCompareRecordView({ record, table, update }: {
  record: CrossEngineCompareRecord; table: CrossEngineTransferCompareTable; update?: UpdateFields;
}) {
  const available = record.change?.fieldIndexes.filter(index => !table.readOnlyFields?.includes(index)) ?? [];
  const selected = update?.selected ?? available;
  const choosing = update && available.length > 1;
  const toggle = (index: number, checked: boolean) => {
    const next = available.filter(field => field === index ? checked : selected.includes(field));
    update?.onChange(next.length === available.length ? undefined : next);
  };
  return <section className="cross-compare-record" aria-label={text.openRecord(record.rowIndex + 1)}>
    <p>{record.change ? text.changedRecord(record.rowIndex + 1, record.change.fieldIndexes.length) : text.recordCopies(record.rowIndex + 1, record.copies)}</p>
    {choosing && <p>{text.chooseSyncUpdateFields}</p>}
    <dl>{table.fields.map((field, index) => <div key={field.target} data-changed={record.change?.fieldIndexes.includes(index)}>
      <dt>{field.source} → {field.target}{record.change?.fieldIndexes.includes(index) && <small>{text.changedField}</small>}
        {choosing && available.includes(index) && <label>
          <input type="checkbox" aria-label={text.syncUpdateField(field.target)} checked={selected.includes(index)}
            disabled={update.disabled || selected.length === 1 && selected.includes(index)} onChange={event => toggle(index, event.target.checked)}/>
          {text.syncUpdateField(field.target)}
        </label>}</dt>
      {record.change ? <dd className="cross-compare-values">
        <div><span>{text.sourceValue}</span><pre aria-label={`${field.source} ${text.sourceValue}`}><CompareValue value={record.values[index]}/></pre></div>
        <div><span>{text.targetValue}</span><pre aria-label={`${field.target} ${text.targetValue}`}><CompareValue value={record.change.targetValues[index]}/></pre></div>
      </dd> : <dd><pre><CompareValue value={record.values[index]}/></pre></dd>}
    </div>)}</dl>
  </section>;
}

function sameValueSearch(left?: CrossEngineCompareValueSearch, right?: CrossEngineCompareValueSearch) {
  return left?.query === right?.query && left?.fieldIndex === right?.fieldIndex && left?.endpoint === right?.endpoint;
}

export function CrossEngineCompareDetails({ snapshotId, tableIndex, table, locked, selected, fillResult, onSelect, onFill, onClear,
  onExport, onExportFiltered, onCompareStructure, onClose }: {
  snapshotId: string; tableIndex: number; table: CrossEngineTransferCompareTable; locked: boolean; onExport(): void; onClose(): void;
  onCompareStructure?(): void;
  onExportFiltered(side: CrossEngineSyncRow['side'], search: CrossEngineCompareSearch): void;
  fillResult?: CrossEngineCompareFillResult & Pick<CrossEngineSyncRow, 'side'> & CrossEngineCompareSearch & { onlyChangedField?: true };
  onFill(side: CrossEngineSyncRow['side'], search: CrossEngineCompareSearch, onlyChangedField?: true): void;
  onClear(side: CrossEngineSyncRow['side']): void;
  selected: ReadonlyMap<string, CrossEngineSyncRow>; onSelect(row: CrossEngineSyncRow, value: boolean): void;
}) {
  const [side, setSide] = useState<CrossEngineComparePageInput['side']>(table.changed ? 'changed' : table.sourceOnly ? 'source' : 'target');
  const [keyDraft, setKeyDraft] = useState('');
  const [keySearch, setKeySearch] = useState('');
  const [valueDraft, setValueDraft] = useState<CrossEngineCompareValueSearch>({ query: '' });
  const [valueSearch, setValueSearch] = useState<CrossEngineCompareValueSearch>();
  const [changedField, setChangedField] = useState<number>();
  const changedFieldIndex = side === 'changed' ? changedField : undefined;
  const [pageNumber, setPageNumber] = useState(0);
  const [page, setPage] = useState<CrossEngineComparePage>();
  const [rowIndex, setRowIndex] = useState<number>();
  const [record, setRecord] = useState<CrossEngineCompareRecord>();
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    void invoke('mysql.dataTransfer.crossComparePage', {
      snapshotId, tableIndex, side, page: pageNumber, keySearch: keySearch || undefined, valueSearch, changedFieldIndex,
    })
      .then(value => { if (current) setPage(value); }, reason => { if (current) setError(errorMessage(reason)); });
    return () => { current = false; };
  }, [snapshotId, tableIndex, side, pageNumber, keySearch, valueSearch, changedFieldIndex]);
  useEffect(() => {
    if (rowIndex === undefined) return;
    let current = true;
    void invoke('mysql.dataTransfer.crossCompareRecord', { snapshotId, tableIndex, side, rowIndex })
      .then(value => { if (current) setRecord(value); }, reason => { if (current) setError(errorMessage(reason)); });
    return () => { current = false; };
  }, [snapshotId, tableIndex, side, rowIndex]);

  function chooseRecord(index?: number) { setRowIndex(index); setRecord(undefined); setError(''); }
  function choosePage(index: number) { chooseRecord(); setPage(undefined); setPageNumber(index); }
  function applyKeySearch(next: string) {
    const query = next.trim();
    if (query === keySearch) return;
    setKeySearch(query);
    choosePage(0);
  }
  function applyValueSearch(next?: CrossEngineCompareValueSearch) {
    if (sameValueSearch(next, valueSearch)) return;
    setValueSearch(next);
    choosePage(0);
  }

  const pageCount = Math.max(1, Math.ceil((page?.groups ?? 0) / crossEngineComparePageSize));
  const deleting = side === 'target';
  const selectable = table.canSync;
  const selectedHere = [...selected.values()].filter(row => row.tableIndex === tableIndex && row.side === side).length;
  const feedback = fillResult?.side === side && fillResult.changedFieldIndex === changedFieldIndex &&
    (fillResult.keySearch ?? '') === keySearch && sameValueSearch(fillResult.valueSearch, valueSearch)
    ? fillResult : undefined;
  const pendingKey = keyDraft.trim() !== keySearch;
  const query = valueDraft.query.trim();
  const nextValueSearch = query ? { ...valueDraft, query } : undefined;
  const pendingValue = !sameValueSearch(nextValueSearch, valueSearch);
  const pendingSearch = pendingKey || pendingValue;
  const search = { keySearch: keySearch || undefined, valueSearch, changedFieldIndex };
  const updateField = changedFieldIndex !== undefined && !table.readOnlyFields?.includes(changedFieldIndex)
    ? table.fields[changedFieldIndex]?.target : undefined;
  const hasFieldFilter = !!valueSearch || changedFieldIndex !== undefined;
  const hasSearch = !!keySearch || hasFieldFilter;
  const updating = rowIndex !== undefined && side === 'changed' ? selected.get(crossEngineSyncRowId({ tableIndex, side, rowIndex })) : undefined;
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
          {table.compareKey && <option value="changed">{text.changedRows}（{table.changed ?? 0}）</option>}
        </select>
      </Field>
      {side === 'changed' && <Field label={text.compareChangedField}>
        <select aria-label={text.compareChangedField} value={changedFieldIndex ?? ''} disabled={locked} onChange={event => {
          const value = event.currentTarget.value;
          setChangedField(value ? Number(value) : undefined);
          choosePage(0);
        }}>
          <option value="">{text.compareAnyField}</option>
          {table.fields.map((field, index) => <option key={field.target} value={index}>{field.source} → {field.target}</option>)}
        </select>
      </Field>}
      <button type="button" disabled={locked} onClick={onExport}>{reportText.saveTable}</button>
      <button type="button" disabled={locked || pendingSearch || !page} onClick={() => onExportFiltered(side, search)}>
        {hasSearch ? reportText.saveMatches : reportText.saveCategory}</button>
      {onCompareStructure && <button type="button" disabled={locked} onClick={onCompareStructure}>{text.compareStructureForTable}</button>}
      <button type="button" disabled={locked} onClick={onClose}>{text.closeDifferences}</button>
    </div>
    {table.compareKey && <form className="schema-compare-pair-actions" onSubmit={event => {
      event.preventDefault();
      if (!locked) applyKeySearch(keyDraft);
    }}>
      <Field label={text.compareKeySearch}>
        <input type="search" aria-label={text.compareKeySearch} disabled={locked} maxLength={dataCompareKeySearchLimit}
          value={keyDraft} onChange={event => setKeyDraft(event.target.value)}/>
      </Field>
      <button type="submit" disabled={locked || !pendingKey}>{text.findCompareKey}</button>
      <button type="button" disabled={locked || !keySearch && !keyDraft} onClick={() => {
        setKeyDraft(''); applyKeySearch('');
      }}>{text.clearCompareKeySearch}</button>
    </form>}
    <details>
      <summary>{text.compareValueFilter}</summary>
      <form className="schema-compare-pair-actions" onSubmit={event => {
        event.preventDefault();
        if (!locked) applyValueSearch(nextValueSearch);
      }}>
        <Field label={text.compareValueField}>
          <select aria-label={text.compareValueField} disabled={locked} value={valueDraft.fieldIndex ?? ''} onChange={event => {
            const fieldIndex = event.currentTarget.value;
            setValueDraft(current => ({ ...current, fieldIndex: fieldIndex ? Number(fieldIndex) : undefined }));
          }}>
            <option value="">{text.compareAnyField}</option>
            {table.fields.map((field, index) => <option key={field.target} value={index}>{field.source} → {field.target}</option>)}
          </select>
        </Field>
        <Field label={text.compareValueEndpoint}>
          <select aria-label={text.compareValueEndpoint} disabled={locked} value={valueDraft.endpoint ?? ''} onChange={event => {
            const endpoint = event.currentTarget.value as '' | 'source' | 'target';
            setValueDraft(current => ({ ...current, endpoint: endpoint || undefined }));
          }}>
            <option value="">{text.compareBothEndpoints}</option>
            <option value="source">{text.sourceValue}</option>
            <option value="target">{text.targetValue}</option>
          </select>
        </Field>
        <Field label={text.compareValueSearch}>
          <input type="search" aria-label={text.compareValueSearch} disabled={locked} maxLength={dataCompareKeySearchLimit} value={valueDraft.query}
            onChange={event => {
              const query = event.currentTarget.value;
              setValueDraft(current => ({ ...current, query }));
            }}/>
        </Field>
        <button type="submit" disabled={locked || !pendingValue}>{text.findCompareValue}</button>
        <button type="button" disabled={locked || !valueSearch && !valueDraft.query} onClick={() => {
          setValueDraft({ query: '' }); applyValueSearch();
        }}>{text.clearCompareValueSearch}</button>
      </form>
    </details>
    {hasSearch && page && <p role="status">{hasFieldFilter ? text.compareFilteredMatches(page.groups) : text.compareKeyMatches(keySearch, page.groups)}</p>}
    {selectable && <div className="schema-compare-pair-actions">
      <button type="button" disabled={locked || pendingSearch || !page || page.groups <= (hasSearch ? 0 : selectedHere) ||
        selected.size >= crossEngineSyncLimit || feedback?.remaining === 0}
        onClick={() => onFill(side, search)}>{hasSearch ? (deleting ? text.fillCompareMatchedDeletes : text.fillCompareMatches) :
          deleting ? text.fillCompareDeletes : text.fillCompareSelection}</button>
      {updateField && <button type="button" disabled={locked || pendingSearch || !page?.groups ||
        feedback?.onlyChangedField && feedback.remaining === 0} onClick={() => onFill(side, search, true)}>
        {text.fillCompareOnlyField(updateField)}
      </button>}
      <button type="button" disabled={locked || !selectedHere} onClick={() => onClear(side)}>
        {hasSearch ? text.clearCompareCategory : text.clearCompareSelection}</button>
    </div>}
    {feedback && <p role="status">{feedback.onlyChangedField && updateField
      ? text.compareOnlyFieldFilled(updateField, feedback.added.length, feedback.updated?.length ?? 0, feedback.remaining)
      : feedback.added.length ? (hasSearch ? text.compareMatchSelectionFilled : text.compareSelectionFilled)(feedback.added.length, feedback.remaining) :
      !feedback.remaining && table.readOnlyFields?.length ? text.noMoreSyncableRows :
        hasSearch && !feedback.remaining ? text.allCompareMatchesSelected : text.compareSelectionFull}</p>}
    <ErrorBox message={error}/>
    {!page && !error && <p role="status">{text.working}</p>}
    {page && (!page.records.length ? <p>{hasFieldFilter ? text.noCompareFilteredMatches : keySearch ? text.noCompareKeyMatches : text.noDifferencesOnSide}</p> : <>
      <div className="schema-compare-results cross-compare-grid">
        <table aria-label={text.differenceRows}><thead><tr><th>{text.rowNumber}</th><th>{text.occurrences}</th>
          {selectable && <th>{deleting ? text.compareSyncDeleteSelection : text.compareSyncSelection}</th>}
          {table.fields.map((field, index) => <th key={field.target}>{field.source} → {field.target}
            {table.readOnlyFields?.includes(index) && <div><small>{text.generatedCompareField}</small></div>}</th>)}<th>{text.fieldValues}</th>
        </tr></thead><tbody>{page.records.map(row => {
          const choice = selectable && (side !== 'changed' || crossEngineCanSyncChangedFields(row.fieldIndexes ?? [], table.readOnlyFields)) ?
            { tableIndex, side, rowIndex: row.rowIndex } : undefined;
          const checked = !!choice && selected.has(crossEngineSyncRowId(choice));
          return <tr key={row.rowIndex} data-selected={rowIndex === row.rowIndex}>
            <th scope="row">{row.rowIndex + 1}</th><td>{row.copies}</td>
            {selectable && <td>{choice ? <input type="checkbox" aria-label={deleting ? text.compareSyncDeleteRow(row.rowIndex + 1) : text.compareSyncRow(row.rowIndex + 1)} checked={checked}
              disabled={locked || !checked && selected.size >= crossEngineSyncLimit}
              onChange={event => onSelect(choice, event.target.checked)}/> : <small>{text.generatedCompareDifference}</small>}</td>}
            {row.values.map((value, index) => <td key={table.fields[index].target} data-changed={row.fieldIndexes?.includes(index)}>
              <CompareValue value={value} shortened={row.shortened.includes(index)}/>
            </td>)}
            <td><button type="button" disabled={locked} aria-expanded={rowIndex === row.rowIndex}
              aria-label={text.openRecord(row.rowIndex + 1)} onClick={() => chooseRecord(rowIndex === row.rowIndex ? undefined : row.rowIndex)}>
              {text.fieldValues}</button></td>
          </tr>;
        })}</tbody></table>
      </div>
      <div className="schema-compare-pair-actions">
        <button type="button" disabled={locked || pageNumber === 0} onClick={() => choosePage(pageNumber - 1)}>{text.previousDifferences}</button>
        <span>{text.differencePage(pageNumber + 1, pageCount, page.groups)}</span>
        <button type="button" disabled={locked || pageNumber + 1 >= pageCount} onClick={() => choosePage(pageNumber + 1)}>{text.nextDifferences}</button>
      </div>
    </>)}
    {rowIndex !== undefined && !record && !error && <p role="status">{text.working}</p>}
    {record && <CrossEngineCompareRecordView record={record} table={table} update={updating ? {
      selected: updating.updateFields, disabled: locked, onChange: updateFields => onSelect({ ...updating, updateFields }, true),
    } : undefined}/>}
  </section>;
}
