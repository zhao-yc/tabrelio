import { useState } from 'react';
import { isPostgresImportUpdateColumn, postgresTableLimits, type PostgresImportConflict, type PostgresRecordMatchKeys, type PostgresTableColumn } from '../../shared/postgresTable';
import { fileImportConflictModes } from '../../shared/fileImportConflict';
import { errorMessage } from '../lib';
import { postgresRecordTransferZh as text } from '../locales/postgresRecordTransfer.zh-CN';
import { postgresTableZh as tableText } from '../locales/postgresTable.zh-CN';
import { defaultPostgresTransferMapping, postgresTransferColumnsCompatible, type PostgresRecordTransfer, type PostgresTransferColumn, type PostgresTransferSource, type PostgresTransferTable } from '../postgresRecordTransfer';
import { ErrorBox, Field, Modal } from './ui';
import { ImportMappingActions } from './ImportMappingActions';
import '../tableStatistics.css';

/** 显示准确来源、目标及整批映射，打开窗口和调整字段都不会修改草稿。 */
export function PostgresRecordTransferDialog({ snapshot, target, columns, canStage, busy, requestError, matchKeys, onMatch, onMatchBack, onMatchPreview, onStage, onClose }: {
  snapshot: PostgresRecordTransfer; target: PostgresTransferTable; columns: readonly PostgresTableColumn[];
  canStage: boolean; busy: boolean; requestError?: string; matchKeys?: PostgresRecordMatchKeys;
  onMatch?(): void; onMatchBack(): void; onMatchPreview(mapping: ReadonlyMap<string, string>, conflict: PostgresImportConflict): void;
  onStage(mapping: ReadonlyMap<string, string>): void; onClose(): void;
}) {
  const [mapping, setMapping] = useState(() => defaultPostgresTransferMapping(snapshot, columns));
  const [targetKey, setTargetKey] = useState('');
  const [sourceKey, setSourceKey] = useState('');
  const [error, setError] = useState('');
  const [requestedMode, setMode] = useState<PostgresImportConflict['mode']>('skip-existing');
  const [keyId, setKeyId] = useState('');
  const matching = !!matchKeys, insertKeys = new Set(matchKeys?.insert.map(key => key.id));
  const byMode = { 'skip-existing': matchKeys?.insert ?? [], upsert: matchKeys?.update.filter(key => insertKeys.has(key.id)) ?? [], 'update-existing': matchKeys?.update ?? [] };
  const mode = byMode[requestedMode].length ? requestedMode : fileImportConflictModes.find(mode => byMode[mode].length) ?? requestedMode;
  const mappedKeys = byMode[mode].filter(key => key.columns.every(column => mapping.has(column)) &&
    (mode === 'skip-existing' || columns.some(column => mapping.has(column.key) && isPostgresImportUpdateColumn(column, key))));
  const key = mappedKeys.find(key => key.id === keyId) ?? mappedKeys[0];
  const available = columns.filter(column => (!column.generated || matching && column.identityAlways) && !mapping.has(column.key));
  const selectedTarget = available.find(column => column.key === targetKey) ?? available[0];
  const sources = selectedTarget ? snapshot.columns.filter(column => postgresTransferColumnsCompatible(column, selectedTarget, matching)) : [];
  const selectedSource = sources.find(column => column.key === sourceKey) ?? sources[0];
  const display = (source: PostgresTransferSource) => [source.label, source.database,
    'table' in source ? source.table : text.queryResult(source.title, source.result)].filter(Boolean).join(' / ');
  const field = (column: PostgresTransferColumn) => `${column.name} (${column.type})${column.position ? ' · ' + text.queryColumn(column.position) : ''}`;
  const mixed = snapshot.columns.filter(column => column.mixedBinary).map(field).join('、');
  const dialect = 'dialect' in snapshot.source ? snapshot.source.dialect : undefined;
  const sourceLabel = 'table' in snapshot.source ? text.tableSource[dialect ?? 'postgresql']
    : dialect ? { postgresql: text.source, sqlite: text.sqliteSource, mysql: text.mysqlSource, mariadb: text.mariadbSource }[dialect] : text.source;
  return <Modal title={text.title} onClose={() => { if (!busy) onClose(); }} wide>
    <div className="modal-content pg-record-form">
      <p>{text.notice}</p>
      <dl><dt>{sourceLabel}</dt>
        <dd>{display(snapshot.source)}</dd><dt>{text.target}</dt><dd>{display(target)}</dd></dl>
      {'truncated' in snapshot.source && snapshot.source.truncated && <p className="warning-text">{text.truncated}</p>}
      {mixed && <p className="warning-text">{text.mixedBinary(mixed)}</p>}
      <p>{text.rows(snapshot.rows.length)} · {matching ? text.matchMappingHint : text.mappingHint}</p>
      <ImportMappingActions disabled={busy} onAction={action => {
        setMapping(defaultPostgresTransferMapping(snapshot, columns, action, matching));
        setTargetKey(''); setSourceKey(''); setError('');
      }}/>
      {!!mapping.size && <div className="table-statistics-results"><table>
        <thead><tr><th>{text.sourceColumn}</th><th>{text.targetColumn}</th><th/></tr></thead>
        <tbody>{columns.filter(column => mapping.has(column.key)).map(column => {
          const source = snapshot.columns.find(item => item.key === mapping.get(column.key));
          return <tr key={column.key}><td>{source && field(source)}</td><th scope="row">{field(column)}</th>
            <td><button type="button" disabled={busy} onClick={() => {
              const next = new Map(mapping);
              next.delete(column.key); setMapping(next); setError('');
            }}>{text.remove(column.name)}</button></td></tr>;
        })}</tbody>
      </table></div>}
      {!!available.length && <div className="pg-table-controls">
        <Field label={text.targetColumn}><select aria-label={text.targetColumn} disabled={busy} value={selectedTarget?.key ?? ''} onChange={event => setTargetKey(event.target.value)}>
          {available.map(column => <option key={column.key} value={column.key}>{field(column)}</option>)}
        </select></Field>
        <Field label={text.sourceColumn}><select aria-label={text.sourceColumn} value={selectedSource?.key ?? ''} disabled={busy || !sources.length} onChange={event => setSourceKey(event.target.value)}>
          {sources.map(column => <option key={column.key} value={column.key}>{field(column)}</option>)}
        </select></Field>
        <button type="button" disabled={busy || !selectedTarget || !selectedSource || mapping.size >= postgresTableLimits.fields} onClick={() => {
          if (selectedTarget && selectedSource) { setMapping(new Map(mapping).set(selectedTarget.key, selectedSource.key)); setError(''); }
        }}>{text.add}</button>
      </div>}
      {matching && <div className="pg-table-controls">
        <Field label={text.matchMode}><select value={mode} disabled={busy} onChange={event => { setMode(event.target.value as typeof mode); setKeyId(''); setError(''); }}>
          {fileImportConflictModes.map(value => <option key={value} value={value} disabled={!byMode[value].length}>{text.matchModes[value]}</option>)}
        </select></Field>
        <Field label={text.matchKey}><select value={key?.id ?? ''} disabled={busy || !mappedKeys.length} onChange={event => { setKeyId(event.target.value); setError(''); }}>
          {!mappedKeys.length && <option value="">{text.empty}</option>}
          {mappedKeys.map(value => <option key={value.id} value={value.id}>{value.name} ({value.columns.map(key => columns.find(column => column.key === key)?.name ?? key).join(', ')})</option>)}
        </select></Field>
      </div>}
      {matching && !key && <p className="warning-text">{byMode[mode].length ? text.matchMapKeys : text.matchNoKeys}</p>}
      <ErrorBox message={error || requestError}/>
    </div>
    <footer className="modal-footer">
      <button type="button" disabled={busy} onClick={onClose}>{tableText.cancel}</button>
      {matching && canStage && <button type="button" disabled={busy} onClick={() => {
        setMapping(new Map([...mapping].filter(([key]) => !columns.find(column => column.key === key)?.generated))); setError(''); onMatchBack();
      }}>{text.matchBack}</button>}
      {!matching && onMatch && <button type="button" disabled={busy} onClick={() => { setError(''); onMatch(); }}>{text.match}</button>}
      {matching && <button type="button" className="primary" disabled={busy || !key} onClick={() => {
        if (key) try { onMatchPreview(mapping, { mode, keyId: key.id }); } catch (reason) { setError(errorMessage(reason)); }
      }}>{text.matchPreview}</button>}
      {!matching && canStage && <button type="button" className="primary" disabled={busy || !mapping.size} onClick={() => {
        try { onStage(mapping); } catch (reason) { setError(errorMessage(reason)); }
      }}>{tableText.stage}</button>}
    </footer>
  </Modal>;
}
