import { useState } from 'react';
import { foldSqliteCompletionName as fold } from '../../shared/sqliteCompletion';
import type { SqliteTableCopyParentPair } from '../../shared/sqliteTableCreate';
import { sqliteViewBatchZh as text } from '../locales/sqliteStructureCompare.zh-CN';
import { Field } from './ui';

export function SqliteViewTablePairs({ sourceTables, targetTables, pairs, disabled, onChange }: {
  sourceTables: readonly string[]; targetTables: readonly string[]; pairs: readonly SqliteTableCopyParentPair[];
  disabled: boolean; onChange(pairs: SqliteTableCopyParentPair[]): void;
}) {
  const [source, setSource] = useState(''), [target, setTarget] = useState('');
  const sources = sourceTables.filter(name => !pairs.some(pair => pair.source === name));
  const targets = targetTables.filter(name => !pairs.some(pair => pair.target === name));
  const canAdd = sources.includes(source) && targets.includes(target) && fold(source) !== fold(target);
  return <fieldset disabled={disabled}>
    <legend>{text.tableBindings}</legend>
    <div className="schema-compare-pair-actions">
      <Field label={text.sourceTable}><select aria-label={text.sourceTable} value={sources.includes(source) ? source : ''}
        onChange={event => setSource(event.target.value)}><option value="">—</option>
        {sources.map(name => <option key={name} value={name}>{name}</option>)}</select></Field>
      <Field label={text.targetTable}><select aria-label={text.targetTable} value={targets.includes(target) ? target : ''}
        onChange={event => setTarget(event.target.value)}><option value="">—</option>
        {targets.map(name => <option key={name} value={name}>{name}</option>)}</select></Field>
      <button type="button" disabled={!canAdd} onClick={() => {
        onChange([...pairs, { source, target }]); setSource(''); setTarget('');
      }}>{text.addTable}</button>
    </div>
    {pairs.length > 0 && <ul>{pairs.map(pair => <li key={pair.source}>
      {pair.source} → {pair.target}{' '}
      <button type="button" aria-label={text.removeTable(pair.source)} onClick={() => onChange(pairs.filter(item => item !== pair))}>{text.remove}</button>
    </li>)}</ul>}
  </fieldset>;
}
