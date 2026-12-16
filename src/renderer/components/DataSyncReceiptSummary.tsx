import { dataSyncReceiptMessage, dataSyncReceiptZh as text, syncReceiptCount, type DataSyncReceipt } from '../../shared/dataSyncReceipt';

export function DataSyncReceiptSummary({ receipt }: { receipt?: DataSyncReceipt }) {
  if (!receipt) return null;
  const scope = receipt.outcome === 'committed' ? text.committedScope : text.selectedScope;
  return <details>
    <summary>{receipt.mode === 'single' ? text.singleDetail : text.detail}</summary>
    <p>{receipt.source && <>{text.source} {receipt.source.connection} / {receipt.source.database} → {text.target} </>}
      {receipt.target.connection} / {receipt.target.database}</p>
    <p>{dataSyncReceiptMessage(receipt)} · {text.total(syncReceiptCount(receipt), scope)}</p>
    <table className="design-table" aria-label={scope}>
      <thead><tr>{receipt.source && <th scope="col">{text.sourceTable}</th>}
        <th scope="col">{receipt.source ? text.targetTable : text.table}</th><th scope="col">{text.insert}</th><th scope="col">{text.update}</th><th scope="col">{text.delete}</th></tr></thead>
      <tbody>{receipt.tables.map(({ table, sourceTable, counts }) => <tr key={table}>
        {receipt.source && <td>{sourceTable}</td>}
        <th scope="row">{table}</th><td>{counts.insert}</td><td>{counts.update}</td><td>{counts.delete}</td>
      </tr>)}</tbody>
    </table>
  </details>;
}
