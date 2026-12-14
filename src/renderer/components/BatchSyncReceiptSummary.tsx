import { batchSyncReceiptZh as text, syncReceiptCount, type BatchSyncReceipt } from '../../shared/batchSyncReceipt';

export function BatchSyncReceiptSummary({ receipt }: { receipt?: BatchSyncReceipt }) {
  if (!receipt) return null;
  const scope = receipt.outcome === 'committed' ? text.committedScope : text.selectedScope;
  return <details>
    <summary>{text.detail}</summary>
    <p>{receipt.target.connection} / {receipt.target.database}</p>
    <p>{text[receipt.outcome]} · {text.total(syncReceiptCount(receipt), scope)}</p>
    <table className="design-table" aria-label={scope}>
      <thead><tr><th scope="col">{text.table}</th><th scope="col">{text.insert}</th><th scope="col">{text.update}</th><th scope="col">{text.delete}</th></tr></thead>
      <tbody>{receipt.tables.map(({ table, counts }) => <tr key={table}>
        <th scope="row">{table}</th><td>{counts.insert}</td><td>{counts.update}</td><td>{counts.delete}</td>
      </tr>)}</tbody>
    </table>
  </details>;
}
