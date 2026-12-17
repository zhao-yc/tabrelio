import { useState } from 'react';
import { dataCompareKeySearchLimit } from '../../shared/dataCompareValues';
import { crossEngineBatchSides, crossEngineSyncLimit, type CrossEngineBatchCategory, type CrossEngineCompareBatchSelectionInput,
  type CrossEngineCompareBatchSelectionResult, type CrossEngineSyncRow, type CrossEngineTransferCompareTable } from '../../shared/postgresMysqlTransfer';
import { postgresMysqlTransferZh as text } from '../locales/postgresMysqlTransfer.zh-CN';
import { Field } from './ui';

type BatchSelection = Omit<CrossEngineCompareBatchSelectionInput, 'snapshotId' | 'selected'>;
export type CrossEngineBatchSelectionFeedback = Pick<BatchSelection, 'mode'> & CrossEngineCompareBatchSelectionResult;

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
  const [category, setCategory] = useState<CrossEngineBatchCategory>('writes');
  const needle = tableSearch.trim().toLowerCase(), sides = crossEngineBatchSides(category);
  const tableIndexes = tables.flatMap((table, index) => {
    const counts = { source: table.sourceOnly, changed: table.syncableChanged ?? table.changed ?? 0, target: table.targetOnly };
    return table.canSync && sides.some(side => counts[side] > 0) &&
      [table.source, table.target].some(name => name.toLowerCase().includes(needle)) ? [index] : [];
  });
  const canClear = [...selected.values()].some(row => tableIndexes.includes(row.tableIndex) && sides.includes(row.side));
  const adjust = (mode: BatchSelection['mode']) => {
    const query = valueSearch.trim();
    onAdjust({ mode, category, tableIndexes, keySearch: keySearch.trim() || undefined, valueSearch: query ? { query } : undefined,
      changedFieldSearch: category === 'changed' ? changedFieldSearch.trim() || undefined : undefined });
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
    {feedback && <p role="status">{feedback.mode === 'add' ? text.batchCompareAdded(feedback.added.length, feedback.matched, feedback.remaining) :
      text.batchCompareRemoved(feedback.removed.length, feedback.matched)}</p>}
  </fieldset>;
}
