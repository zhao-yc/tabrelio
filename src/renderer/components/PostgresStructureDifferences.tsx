import { useState } from 'react';
import { postgresStructureCompareZh as tableText, postgresStructureSelectionLimit, type PostgresStructureColumnDrop,
  type PostgresStructureDifference } from '../../shared/postgresStructureCompare';
import type { PostgresViewCompareDetail, PostgresViewComparison, PostgresViewSyncAction } from '../../shared/postgresViewCompare';
import { postgresViewCompareZh as viewText } from '../locales/postgresViewCompare.zh-CN';
import { schemaCompareBatchZh } from '../locales/schemaCompareBatch.zh-CN';
import './PostgresStructureDialog.css';

const pageSize = 25;

export function ColumnDropEffects({ drop }: { drop: PostgresStructureColumnDrop }) {
  return <>
    {!!drop.required.length && <p>{tableText.dropRequired} · {drop.required.join('、')}</p>}
    {!!drop.implicit.length && <p>{tableText.dropImplicit} · {drop.implicit.join('、')}</p>}
  </>;
}

export function PostgresTableStructureDifferences({ differences, selected, disabled, pick, partitionCopies, partitionPolicyScope,
  selectionLimit = postgresStructureSelectionLimit }: {
  differences: readonly PostgresStructureDifference[];
  selected: readonly string[];
  disabled: boolean;
  pick(id: string, checked: boolean): void;
  partitionCopies?: { selected: readonly string[]; pick(id: string, checked: boolean): void };
  partitionPolicyScope?: true;
  selectionLimit?: number;
}) {
  const [page, setPage] = useState(0);
  const pages = Math.ceil(differences.length / pageSize);
  const current = Math.min(page, Math.max(0, pages - 1));
  if (!differences.length) return <p>{tableText.noDiff}</p>;
  return <>
    {partitionPolicyScope && <p>{tableText.partitionPolicyScope}</p>}
    <p>{tableText.selected(selected.length)} · {differences.length} 项差异</p>
    <table className="pg-structure-table">
      <thead><tr><th>{tableText.select}</th><th>{tableText.category}</th><th>{tableText.name}</th><th>{tableText.operation}</th></tr></thead>
      <tbody>{differences.slice(current * pageSize, (current + 1) * pageSize).map(row => {
        const category = tableText.categories[row.category], checked = selected.includes(row.id);
        return <tr key={row.id}>
          <td>{!row.blocked && <input type="checkbox" aria-label={[category, row.name].filter(Boolean).join(' ')}
            checked={checked} disabled={disabled || selected.length >= selectionLimit && !checked}
            onChange={event => pick(row.id, event.target.checked)}/>}</td>
          <td>{category}</td><td>{row.name || '—'}</td>
          <td><details><summary>{row.blocked ?? (row.removal ? tableText.dropColumn :
            row.foreignBinding?.requiresPartition ? tableText.requiresPartition :
            row.requiresTriggerParent ? tableText.requiresTriggerParent :
            row.partitionFields?.some(field => !selected.includes(field.id)) ? tableText.partitionFields : tableText.review)}</summary>
            <div className="form-grid"><div><strong>{tableText.source}</strong><pre className="pg-create-sql">{row.source ?? tableText.missing}</pre></div>
              <div><strong>{tableText.target}</strong><pre className="pg-create-sql">{row.target ?? tableText.missing}</pre></div></div>
            {row.removal && <ColumnDropEffects drop={row.removal}/>}
            {row.partitionFields && <ul>{row.partitionFields.map(field => <li key={field.id}>
              {tableText.categories[field.category]} · {field.name}
            </li>)}</ul>}
            {row.foreignBinding && <p>{tableText.foreignBinding} · {row.foreignBinding.source} → {row.foreignBinding.target}</p>}
          </details>{row.copyPartition && partitionCopies && <label>
            <input type="checkbox" aria-label={tableText.copyPartitionFor(row.name)} disabled={disabled || !checked}
              checked={partitionCopies.selected.includes(row.id)} onChange={event => partitionCopies.pick(row.id, event.target.checked)}/>{tableText.copyPartition}
          </label>}</td>
        </tr>;
      })}</tbody>
    </table>
    {pages > 1 && <div className="inline-field">
      <button disabled={!current} onClick={() => setPage(current - 1)}>{schemaCompareBatchZh.previous}</button>
      <span>{current + 1} / {pages}</span>
      <button disabled={current + 1 >= pages} onClick={() => setPage(current + 1)}>{schemaCompareBatchZh.next}</button>
    </div>}
  </>;
}

function ViewDefinition({ label, view }: { label: string; view?: PostgresViewCompareDetail }) {
  return <fieldset><legend>{label}</legend>{view ? <>
    <p>{viewText.comment} · {view.comment ?? viewText.missing}</p>
    <p>{viewText.options} · {view.options.join('、') || viewText.missing}</p>
    <details><summary>{viewText.outputs}</summary><ul>{view.columns.map(column => <li key={column.name}>{column.name} · {column.type}</li>)}</ul></details>
    <details open><summary>{viewText.definition}</summary><pre className="pg-create-sql">{view.definition}</pre></details>
  </> : <p>{viewText.missing}</p>}</fieldset>;
}

export function PostgresViewStructureDifferences({ report, selected, disabled, pick }: {
  report: PostgresViewComparison;
  selected: readonly PostgresViewSyncAction[];
  disabled: boolean;
  pick(action: PostgresViewSyncAction, checked: boolean): void;
}) {
  return <>
    <div className="form-grid"><ViewDefinition label={viewText.source} view={report.source}/><ViewDefinition label={viewText.target} view={report.target}/></div>
    {!report.differences.length && <p>{viewText.noDiff}</p>}
    {report.differences.map(({ action, blocked }) => <label className="check" key={action}>
      <input type="checkbox" aria-label={viewText.actions[action]} checked={selected.includes(action)} disabled={disabled || !!blocked}
        onChange={event => pick(action, event.target.checked)}/><span>{viewText.actions[action]}{blocked && ' · ' + blocked}</span>
    </label>)}
  </>;
}
