import { useState } from 'react';
import { dataCompareKeySearchLimit } from '../../shared/dataCompareValues';
import { crossEngineBatchSides, crossEngineBatchWritableFields, crossEngineSyncLimit, type CrossEngineBatchCategory, type CrossEngineCompareBatchSelectionInput,
  type CrossEngineCompareBatchSelectionResult, type CrossEngineSyncRow, type CrossEngineTransferCompareTable } from '../../shared/postgresMysqlTransfer';
import { postgresMysqlTransferZh as text } from '../locales/postgresMysqlTransfer.zh-CN';
import { Field } from './ui';

type BatchSelection = Omit<CrossEngineCompareBatchSelectionInput, 'snapshotId' | 'selected'>;
export type CrossEngineBatchSelectionFeedback = Pick<BatchSelection, 'mode' | 'updateFieldNames'> & CrossEngineCompareBatchSelectionResult;

export function CrossEngineCompareBatchSelection({ tables, selected, locked, feedback, onAdjust, onScopeChange }: {
  tables: readonly CrossEngineTransferCompareTable[]; selected: ReadonlyMap<string, CrossEngineSyncRow>; locked: boolean;
  feedback?: CrossEngineBatchSelectionFeedback;
  onAdjust(input: BatchSelection): void;
  onScopeChange(): void;
}) {
  const [tableSearch, setTableSearch] = useState('');
  const [keySearch, setKeySearch] = useState('');
  const [valueSearch, setValueSearch] = useState('');
  const [changedFieldSearch, setChangedFieldSearch] = useState('');
  const [updateFieldNames, setUpdateFieldNames] = useState<string[]>([]);
  const [category, setCategory] = useState<CrossEngineBatchCategory>('writes');
  const needle = tableSearch.trim().toLowerCase(), sides = crossEngineBatchSides(category);
  const tableIndexes = tables.flatMap((table, index) => {
    const counts = { source: table.sourceOnly, changed: table.syncableChanged ?? table.changed ?? 0, target: table.targetOnly };
    return table.canSync && sides.some(side => counts[side] > 0) &&
      [table.source, table.target].some(name => name.toLowerCase().includes(needle)) ? [index] : [];
  });
  const canClear = [...selected.values()].some(row => tableIndexes.includes(row.tableIndex) && sides.includes(row.side));
  const writableNames = new Set(category === 'changed'
    ? tableIndexes.flatMap(index => crossEngineBatchWritableFields(tables[index]).map(({ target }) => target))
    : []);
  const activeNames = updateFieldNames.filter(name => writableNames.has(name));
  const fieldQuery = changedFieldSearch.trim().toLowerCase();
  const available = [...writableNames].filter(name => !updateFieldNames.includes(name) && name.toLowerCase().includes(fieldQuery))
    .sort((left, right) => left.localeCompare(right, 'zh-CN'));
  const adjust = (mode: BatchSelection['mode'], fields?: string[]) => {
    const query = valueSearch.trim();
    onAdjust({ mode, category, tableIndexes, keySearch: keySearch.trim() || undefined, valueSearch: query ? { query } : undefined,
      changedFieldSearch: category === 'changed' && !fields ? changedFieldSearch.trim() || undefined : undefined, updateFieldNames: fields });
  };

  return <fieldset disabled={locked}>
    <legend>{text.batchCompareSelection}</legend>
    <div className="schema-compare-pair-actions">
      <Field label={text.batchCompareTables}><input type="search" aria-label={text.batchCompareTables} value={tableSearch}
        onChange={event => { setTableSearch(event.currentTarget.value); onScopeChange(); }}/></Field>
      <Field label={text.differenceSide}><select aria-label={text.differenceSide} value={category}
        onChange={event => { setCategory(event.currentTarget.value as CrossEngineBatchCategory); onScopeChange(); }}>
        <option value="writes">{text.batchCompareWrites}</option>
        <option value="source">{text.sourceOnlyRows}</option>
        <option value="changed">{text.changedRows}</option>
        <option value="target">{text.targetOnlyRows}</option>
      </select></Field>
      <Field label={text.batchCompareKeys}><input type="search" aria-label={text.batchCompareKeys} value={keySearch} maxLength={dataCompareKeySearchLimit}
        onChange={event => { setKeySearch(event.currentTarget.value); onScopeChange(); }}/></Field>
      <Field label={text.batchCompareValues}><input type="search" aria-label={text.batchCompareValues} value={valueSearch} maxLength={dataCompareKeySearchLimit}
        onChange={event => { setValueSearch(event.currentTarget.value); onScopeChange(); }}/></Field>
      {category === 'changed' && <Field label={text.batchCompareChangedFields}><input type="search" aria-label={text.batchCompareChangedFields}
        value={changedFieldSearch} maxLength={128}
        onChange={event => { setChangedFieldSearch(event.currentTarget.value); onScopeChange(); }}/></Field>}
      <button type="button" disabled={!tableIndexes.length || selected.size >= crossEngineSyncLimit} onClick={() => adjust('add')}>
        {category === 'target' ? text.batchCompareSelectDeletes : text.batchCompareSelect}
      </button>
      <button type="button" disabled={!canClear} onClick={() => adjust('remove')}>{text.batchCompareClear}</button>
    </div>
    <p>{text.batchCompareScope(tableIndexes.length)}</p>
    {category === 'changed' && !!writableNames.size && <details>
      <summary>{text.batchCompareChooseUpdateFields}</summary>
      <div className="schema-compare-pair-actions">
        <Field label={text.batchCompareAddUpdateField}><select aria-label={text.batchCompareAddUpdateField} value=""
          disabled={!available.length} onChange={event => {
            const name = event.currentTarget.value;
            setUpdateFieldNames(current => [...current, name]);
            onScopeChange();
          }}>
          <option value="" disabled>{text.batchComparePickUpdateField}</option>
          {available.map(name => <option key={name} value={name}>{name}</option>)}
        </select></Field>
        {updateFieldNames.map(name => <button type="button" key={name} aria-label={text.batchCompareRemoveUpdateField(name)}
          onClick={() => {
            setUpdateFieldNames(current => current.filter(field => field !== name));
            onScopeChange();
          }}>{writableNames.has(name) ? name : text.batchCompareUpdateFieldOutsideScope(name)} ×</button>)}
        <button type="button" disabled={!activeNames.length} onClick={() => adjust('add', activeNames)}>
          {text.batchCompareApplyUpdateFields(activeNames.length)}
        </button>
      </div>
    </details>}
    {feedback && <p role="status">{feedback.mode === 'remove' ? text.batchCompareRemoved(feedback.removed.length, feedback.matched) :
      feedback.updateFieldNames ? text.batchCompareRestrictedAdded(feedback.added.length, feedback.updated?.length ?? 0, feedback.remaining) :
        text.batchCompareAdded(feedback.added.length, feedback.matched, feedback.remaining)}</p>}
  </fieldset>;
}
