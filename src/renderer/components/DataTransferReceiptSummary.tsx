import { dataTransferReceiptZh as text, type DataTransferReceipt } from '../../shared/dataTransferReceipt';
import { transferReceiptReview, type TransferReceiptReview } from '../transferReceiptReview';

const engine = { mysql: 'MySQL', mariadb: 'MariaDB', postgresql: 'PostgreSQL', sqlite: 'SQLite' } as const;
const endpoint = ({ connection, database, dialect }: DataTransferReceipt['target']) => `${engine[dialect]} · ${connection} / ${database}`;

export function DataTransferReceiptSummary({ receipt, onReview, defaultOpen }: {
  receipt?: DataTransferReceipt;
  onReview(review: TransferReceiptReview): void;
  defaultOpen?: boolean;
}) {
  if (!receipt) return null;
  const review = transferReceiptReview(receipt);
  return <details open={defaultOpen}>
    <summary>{text.detail}</summary>
    <p>{text.source} · {endpoint(receipt.source)}</p>
    <p>{text.target} · {endpoint(receipt.target)}</p>
    {receipt.dataOutcome && <p>{text.data[receipt.dataOutcome]}</p>}
    {receipt.tables.length > 0 && <table className="design-table" aria-label={text.title}>
      <thead><tr><th scope="col">{text.table}</th><th scope="col">{text.structure}</th><th scope="col">{text.rows}</th></tr></thead>
      <tbody>{receipt.tables.map(table => <tr key={table.name}>
        <th scope="row">{table.sourceName ? table.sourceName + ' → ' : ''}{table.name}{table.kind && ` · ${text.view}`}</th>
        <td>{text.structures[table.structure]}{table.foreignKeys && ` · ${text.keys} ${text.verification[table.foreignKeys]}`}</td>
        <td>{table.rows ?? text.none}{table.matchedRows !== undefined && ` · ${text.matched} ${table.matchedRows}`}
          {table.insertedRows !== undefined && ` · ${text.inserted} ${table.insertedRows}`}
          {table.replacedRows !== undefined && ` · ${text.replaced} ${table.replacedRows}`}
          {table.skippedSourceRows !== undefined && ` · ${text.skipped} ${table.skippedSourceRows}`}</td>
      </tr>)}</tbody>
    </table>}
    {!!receipt.triggers?.length && <ul aria-label={text.triggers}>{receipt.triggers.map(trigger =>
      <li key={trigger.name}>{trigger.table} · {trigger.name} · {text.verification[trigger.status]}</li>)}</ul>}
    {review && <button type="button" onClick={() => onReview(review)}>{text.review}</button>}
  </details>;
}
