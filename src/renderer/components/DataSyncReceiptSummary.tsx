import { dataSyncReceiptMessage, dataSyncReceiptZh as text, syncReceiptCount, type DataSyncReceipt } from '../../shared/dataSyncReceipt';

export function DataSyncReceiptSummary({ receipt }: { receipt?: DataSyncReceipt }) {
  if (!receipt) return null;
  const scope = receipt.outcome === 'committed' ? text.committedScope : text.selectedScope;
  return <details>
    <summary>{receipt.mode === 'single' ? text.singleDetail : text.detail}</summary>
    <p>{receipt.target.connection} / {receipt.target.database}</p>
    <p>{dataSyncReceiptMessage(receipt)} · {text.total(syncReceiptCount(receipt), scope)}</p>
    <table className="design-table" aria-label={scope}>
      <thead><tr><th scope="col">{text.table}</th><th scope="col">{text.insert}</th><th scope="col">{text.update}</th><th scope="col">{text.delete}</th></tr></thead>
      <tbody>{receipt.tables.map(({ table, counts }) => <tr key={table}>
        <th scope="row">{table}</th><td>{counts.insert}</td><td>{counts.update}</td><td>{counts.delete}</td>
      </tr>)}</tbody>
    </table>
  </details>;
}
