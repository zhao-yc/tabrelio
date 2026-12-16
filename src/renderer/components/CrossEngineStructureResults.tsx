import { useState } from 'react';
import type { CrossEngineStructureColumn, CrossEngineStructureComparison, CrossEngineStructureKey } from '../../shared/crossEngineStructureCompare';
import { crossEngineStructureZh as text } from '../locales/crossEngineStructure.zh-CN';

function ColumnDefinition({ column }: { column?: CrossEngineStructureColumn }) {
  if (!column) return text.none;
  return <>
    <strong>{column.name}</strong> <code>{column.type}</code>
    <div>{text.columnOrder(column.position)} · {column.nullable ? text.nullable : text.nonNull}
      {column.generated && ' · ' + text.generated}{column.identity && ' · ' + text.identity}</div>
    {column.comment && <div>{column.comment}</div>}
  </>;
}

function KeyColumns({ value }: { value?: CrossEngineStructureKey }) {
  return value ? <><div>{value.name}</div><code>{value.columns.join('、') || text.expression}</code></> : text.none;
}

export function CrossEngineStructureResults({ result, direction, locked, onClose }: {
  result: CrossEngineStructureComparison; direction: string; locked: boolean; onClose(): void;
}) {
  const [open, setOpen] = useState(0);
  const [differencesOnly, setDifferencesOnly] = useState(true);
  const table = result.tables[open];
  const columns = table.columns.filter(column => !differencesOnly || column.changes.length);
  const keys = table.keys.filter(key => !differencesOnly || key.status !== 'same');
  const showComment = !differencesOnly || table.sourceComment !== table.targetComment;
  return <section className="cross-compare-details" aria-label={text.title}>
    <div className="schema-compare-pair-actions">
      <strong>{text.title}</strong>
      <button type="button" disabled={locked} onClick={onClose}>{text.close}</button>
    </div>
    <p>{direction}</p>
    <p>{text.scope}</p>
    {result.tables.length > 1 && <div className="schema-compare-results">
      <table><thead><tr><th>{text.table}</th><th>{text.columnDifferences}</th><th>{text.keyDifferences}</th><th>{text.tableComment}</th></tr></thead>
        <tbody>{result.tables.map((pair, index) => <tr key={pair.target}>
          <th scope="row"><button type="button" aria-label={`${text.selectTable} ${pair.target}`} aria-pressed={open === index}
            onClick={() => setOpen(index)}>{pair.source} → {pair.target}</button></th>
          <td>{pair.columns.filter(column => column.changes.length).length}</td>
          <td>{pair.keys.filter(key => key.status !== 'same').length}</td>
          <td>{pair.sourceComment === pair.targetComment ? text.same : text.different}</td>
        </tr>)}</tbody>
      </table>
    </div>}
    <div className="schema-compare-pair-actions">
      <strong>{table.source} → {table.target}</strong>
      <label><input type="checkbox" checked={differencesOnly} onChange={event => setDifferencesOnly(event.target.checked)}/>{text.onlyDifferences}</label>
    </div>
    {showComment && <div><strong>{text.tableComment}</strong> · {text.source} {table.sourceComment || text.none} · {text.target} {table.targetComment || text.none}</div>}
    {(columns.length || keys.length) ? <div className="schema-compare-results cross-compare-grid">
      {!!columns.length && <table aria-label={text.columnDifferences}>
        <thead><tr><th>{text.source}</th><th>{text.expected}</th><th>{text.target}</th><th>{text.differences}</th></tr></thead>
        <tbody>{columns.map(column => <tr key={column.source ? 'source/' + column.source.name : 'target/' + column.target?.name}>
          <td><ColumnDefinition column={column.source}/></td>
          <td>{column.expectedType ? <code>{column.expectedName} {column.expectedType}</code> : text.none}{column.note && <div>{column.note}</div>}</td>
          <td><ColumnDefinition column={column.target}/></td>
          <td>{column.changes.length ? column.changes.map(change => text.columnChanges[change]).join('、') : text.same}</td>
        </tr>)}</tbody>
      </table>}
      {!!keys.length && <table aria-label={text.keyDifferences}>
        <thead><tr><th>{text.key}</th><th>{text.source}</th><th>{text.expected}</th><th>{text.target}</th><th>{text.differences}</th></tr></thead>
        <tbody>{keys.map(key => <tr key={key.source ? 'source/' + key.source.name : 'target/' + key.target?.name}>
          <td>{text[key.kind]}</td><td><KeyColumns value={key.source}/></td>
          <td><code>{key.expectedColumns?.join('、') ?? text.none}</code></td>
          <td><KeyColumns value={key.target}/></td><td>{text.keyStatus[key.status]}</td>
        </tr>)}</tbody>
      </table>}
    </div> : !showComment && <p>{text.noDifferences}</p>}
  </section>;
}
