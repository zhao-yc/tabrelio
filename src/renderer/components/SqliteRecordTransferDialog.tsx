import { useState } from 'react';
import type { SqliteTablePage } from '../../shared/sqliteTableBrowse';
import type { PostgresRecordTransfer } from '../postgresRecordTransfer';
import { errorMessage } from '../lib';
import { defaultSqliteTransferMapping, prepareSqliteRecordTransfer, sqliteTransferTargets, type SqliteTransferEngine } from '../sqliteRecordTransfer';
import { sqlitePastePlanValues, type SqliteClipboardCell, type SqlitePastePlan } from '../sqliteTableClipboard';
import { sqliteRecordTransferZh as text } from '../locales/sqliteRecordTransfer.zh-CN';
import { postgresRecordTransferZh } from '../locales/postgresRecordTransfer.zh-CN';
import { sqliteTableClipboardZh as clipboardText } from '../locales/sqliteTableClipboard.zh-CN';
import { ErrorBox, Field, Modal } from './ui';
import { SqliteRecordMatchDialog, type SqliteMappedRecords } from './SqliteRecordMatchDialog';
import { ImportMappingActions } from './ImportMappingActions';
import type { WorkspaceBusyLease } from '../store';
import type { SqliteTableImportOutcome } from '../../shared/sqliteTableImport';
import '../tableStatistics.css';

/** 两种写入方式使用同一原页映射，暂存和按键写入都保留已核验的类型。 */
export function SqliteRecordTransferDialog({ engine, snapshot, page, values, targetName, current, matchCurrent, acquireMatch, onMatchOutcome, onStage, onClose }: {
  engine: SqliteTransferEngine;
  snapshot: PostgresRecordTransfer; page: SqliteTablePage; values: SqliteClipboardCell[][];
  targetName: string; current(): boolean; onStage(plan: SqlitePastePlan): void; onClose(): void;
  matchCurrent(): boolean; acquireMatch(): WorkspaceBusyLease; onMatchOutcome(outcome: SqliteTableImportOutcome | undefined): void;
}) {
  const [mapping, setMapping] = useState(() => defaultSqliteTransferMapping(snapshot, page, values));
  const [selected, setSelected] = useState(0);
  const [error, setError] = useState('');
  const [matched, setMatched] = useState<SqliteMappedRecords>();
  if (matched) return <SqliteRecordMatchDialog records={matched} current={matchCurrent} acquire={acquireMatch}
    onBack={() => setMatched(undefined)} onClose={onClose} onOutcome={onMatchOutcome}/>;
  const source = snapshot.source, valid = current();
  const hasMapping = mapping.some(item => item.column !== null);
  const field = (index: number) => `${index + 1}. ${snapshot.columns[index].name} (${snapshot.columns[index].type})`;
  const destinations = sqliteTransferTargets(snapshot, page, values, selected)
    .filter(column => !mapping.some((item, index) => index !== selected && item.column === column.name));
  return <Modal title={text.title(engine)} wide onClose={onClose}>
    <div className="modal-content">
      <p>{text.scope(values.length)}</p><p>{engine === 'SQLite' ? text.sqlitePrecision : text.precision}</p>
      <dl><dt>{text.source(engine)}</dt><dd>{source.label} / {source.database && <>{source.database} / </>}{'title' in source ? postgresRecordTransferZh.queryResult(source.title, source.result) : source.table}</dd>
        <dt>{text.target}</dt><dd>{targetName} / {page.target.database}.{page.target.table}</dd></dl>
      <ImportMappingActions disabled={!valid} onAction={action => {
        if (!current()) return;
        setMapping(defaultSqliteTransferMapping(snapshot, page, values, action)); setError('');
      }}/>
      <div className="pg-table-controls">
        <Field label={text.sourceColumn}><select aria-label={text.sourceColumn} disabled={!valid} value={selected} onChange={event => setSelected(Number(event.target.value))}>
          {snapshot.columns.map((column, index) => <option key={column.key} value={index}>{field(index)}</option>)}
        </select></Field>
        <Field label={text.targetColumn}><select aria-label={text.targetColumn} disabled={!valid} value={mapping[selected].column ?? ''} onChange={event => {
          const column = event.target.value || null;
          setMapping(mapping.map((entry, index) => index === selected ? { ...entry, column } : entry)); setError('');
        }}>
          <option value="">{text.skip}</option>
          {destinations.map(column => <option key={column.name} value={column.name}>{column.name} ({column.declaredType})</option>)}
        </select></Field>
      </div>
      {values.some(row => row[selected] === undefined) && <p className="warning-text">{text.nonfinite}</p>}
      <div className="table-statistics-results"><table>
        <thead><tr><th>{text.sourceColumn}</th><th>{text.targetColumn}</th></tr></thead>
        <tbody>{mapping.map((item, index) => <tr key={snapshot.columns[index].key}><td>{field(index)}</td><td>{item.column ?? text.skip}</td></tr>)}</tbody>
      </table></div>
      <ErrorBox message={valid ? error : clipboardText.stale}/>
    </div>
    <footer className="modal-footer">
      <button type="button" onClick={onClose}>{clipboardText.cancel}</button>
      <button type="button" disabled={!valid || !hasMapping} onClick={() => {
        if (!current()) return;
        if (!matchCurrent()) { setError(text.matchDraft); return; }
        try {
          const edit = page.edit;
          if (edit?.kind !== 'editable') throw Error(clipboardText.stale);
          const plan = prepareSqliteRecordTransfer(snapshot, page, values, mapping);
          const names = new Set(mapping.map(entry => entry.column));
          const columns = edit.columns.flatMap((column, index) => names.has(column.name) ? [{ name: column.name, index }] : []);
          const rows = sqlitePastePlanValues(plan, page).map(row => columns.map(column => {
            const value = row[column.index]; if (!value) throw Error(text.incompatible(column.name)); return value;
          }));
          const { connectionId, table } = page.target;
          setMatched({ connectionId, database: 'main', table, schemaKey: page.schemaKey, columns: columns.map(column => column.name), rows }); setError('');
        } catch (reason) { setError(errorMessage(reason)); }
      }}>{text.match}</button>
      <button type="button" className="primary" disabled={!valid || !hasMapping} onClick={() => {
        if (!current()) return;
        try { onStage(prepareSqliteRecordTransfer(snapshot, page, values, mapping)); } catch (reason) { setError(errorMessage(reason)); }
      }}>{clipboardText.stage}</button>
    </footer>
  </Modal>;
}
