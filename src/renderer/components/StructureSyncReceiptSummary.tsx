import { structureSyncReceiptZh as text, type StructureSyncReceipt } from '../../shared/structureSyncReceipt';

export function StructureSyncReceiptSummary({ receipt }: { receipt?: StructureSyncReceipt }) {
  if (!receipt) return null;
  const { connection, dialect, database, table } = receipt.target;
  const engine = { mysql: 'MySQL', mariadb: 'MariaDB', postgresql: 'PostgreSQL', sqlite: 'SQLite' }[dialect];
  const hasCounts = dialect !== 'sqlite';
  const hasWarnings = dialect === 'mysql' || dialect === 'mariadb';
  return <details>
    <summary>{text.detail}</summary>
    <p>{text.target} · {engine} · {connection} / {database}{table && '.' + table}</p>
    {receipt.tables.length > 0 && <table className="design-table" aria-label={text.title}>
      <thead><tr><th scope="col">{text.table}</th><th scope="col">{text.source}</th><th scope="col">{text.state}</th>
        {hasCounts && <th scope="col">{text.changes}</th>}{hasWarnings && <th scope="col">{text.warnings}</th>}</tr></thead>
      <tbody>{receipt.tables.map(item => <tr key={(item.kind ?? 'table') + ':' + item.table}>
        <th scope="row">{item.table}{item.kind && ' · ' + text[item.kind]}{item.create && ' · ' + text.create}</th>
        <td>{item.source ? <>{item.source.connection} / {item.source.database}{item.source.table && '.' + item.source.table}</> : text.unavailable}</td>
        <td>{text.stages[item.stage]}</td>
        {hasCounts && <td>{item.verified} / {item.selected}</td>}
        {hasWarnings && <td>{item.warnings ?? text.unavailable}</td>}
      </tr>)}</tbody>
    </table>}
  </details>;
}
