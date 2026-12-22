import { useEffect, useRef, useState } from 'react';
import type { ColumnPatch, ColumnTypePatch, TableColumnPatchTarget, TableColumnReleaseInput } from '../../shared/tableColumnPatches';
import type { PostgresColumnType } from '../../shared/postgresCreateTable';
import type { PostgresColumnChange } from '../../shared/postgresColumnEdit';
import type { SqliteNetworkColumnAddition } from '../sqliteNetworkStructure';
import { postgresRelationName } from '../../shared/postgresSql';
import { assertColumnTargetAvailable, columnPatchServices } from '../columnPatchServices';
import { columnAcknowledgementLabel, columnExecutionEffect, columnFailureState, sameColumnTarget, type ColumnPatchProgress } from '../columnPatches';
import { errorMessage, invoke, uid } from '../lib';
import { columnPatchZh as patchText } from '../locales/columnPatches.zh-CN';
import { sqliteNetworkStructureZh as text } from '../locales/sqliteNetworkStructure.zh-CN';
import { useWorkspace } from '../store';
import { ErrorBox, Field, Modal } from './ui';

const postgresTypes: Record<SqliteNetworkColumnAddition['storage'], PostgresColumnType['type']> = {
  integer: 'bigint', real: 'double precision', text: 'text', blob: 'bytea',
};
const mysqlTypes: Record<SqliteNetworkColumnAddition['storage'], ColumnTypePatch> = {
  integer: { kind: 'integer', type: 'BIGINT', unsigned: false }, real: { kind: 'float', type: 'DOUBLE', unsigned: false },
  text: { kind: 'large', type: 'LONGTEXT' }, blob: { kind: 'large', type: 'LONGBLOB' },
};
const mysqlLiteralTypes = { integer: 'number', real: 'number', text: 'text', blob: 'binary' } as const;
type Preview = { token: string; sql: string; warnings: string[]; acknowledgements: { id: string; label: string }[] };

/** 跨库来源只决定补列计划。底层预览令牌、目标复核和执行回执仍由目标引擎管理。 */
export function SqliteNetworkColumnAddDialog({ target, family, additions, assertCurrent, verifySource, verifyTarget, onDirtyChange, onApplied, onClose }: {
  target: TableColumnPatchTarget; family: 'mysql' | 'postgresql'; additions: SqliteNetworkColumnAddition[];
  assertCurrent(): void; verifySource(): Promise<void>; verifyTarget(): Promise<void>;
  onDirtyChange(dirty: boolean): void; onApplied(verified: boolean): void; onClose(): void;
}) {
  const live = useRef(false), operation = useRef(false), tokens = useRef<TableColumnReleaseInput | undefined>(undefined);
  const [busy, setBusy] = useState(true), [error, setError] = useState(''), [status, setStatus] = useState('');
  const [preview, setPreview] = useState<Preview>(), [confirm, setConfirm] = useState(''), [accepted, setAccepted] = useState<string[]>([]);
  const confirmation = target.database + '.' + target.table;

  function check() {
    if (!live.current) throw Error(text.routesChanged);
    assertCurrent();
    const state = useWorkspace.getState();
    const normalized = family === 'mysql' ? target.table : JSON.stringify(postgresRelationName(target.table));
    const tabs = family === 'mysql' ? state.settings.tabs : state.settings.tabs.map(tab =>
      tab.kind === 'table' && tab.connectionId === target.connectionId && tab.table
        ? { ...tab, database: tab.database || 'postgres', table: JSON.stringify(postgresRelationName(tab.table)) } : tab);
    assertColumnTargetAvailable({ ...target, table: normalized }, { ...state, settings: { tabs } });
  }

  async function release() {
    const current = tokens.current;
    tokens.current = undefined;
    if (current) await columnPatchServices.release(current);
  }

  function cleanupError(reason: unknown) {
    if (live.current) setError(current => [current, errorMessage(reason)].filter(Boolean).join('\n'));
  }

  async function prepare() {
    operation.current = true;
    try {
      check();
      await verifySource();
      check();
      let prepared: Preview;
      if (family === 'mysql') {
        const before = await columnPatchServices.get({ ...target, taskId: uid() });
        tokens.current = { snapshotId: before.snapshotId };
        if (!sameColumnTarget(target, before.target)) throw Error(text.networkTargetChanged);
        await verifyTarget();
        check();
        const lastColumn = before.columns.at(-1);
        if (!lastColumn) throw Error(text.networkTargetUnavailable);
        let appendAfter = lastColumn.columnRef;
        // 同一条 ALTER 只能有一个末尾位置。批量补列逐个引用前一字段，保持来源顺序。
        const patches = additions.map<ColumnPatch>(({ name, storage, nullable, literal }) => {
          const clientKey = uid();
          const position = additions.length === 1 ? { kind: 'last' as const } : { kind: 'after' as const, columnRef: appendAfter };
          appendAfter = clientKey;
          return { kind: 'add', clientKey, name, type: mysqlTypes[storage], nullable, comment: '', position,
            default: literal === undefined ? { kind: 'none' } : { kind: 'literal', valueType: mysqlLiteralTypes[storage], value: literal } };
        });
        const result = await columnPatchServices.preview({ snapshotId: before.snapshotId, taskId: uid(), patches });
        tokens.current = { ...tokens.current, previewToken: result.previewToken };
        if (!sameColumnTarget(target, result.target) || result.ddlHash !== before.ddlHash) throw Error(text.networkTargetChanged);
        prepared = { token: result.previewToken, sql: result.sql, warnings: result.warnings,
          acknowledgements: result.requiredAcknowledgements.map(id => {
            const label = columnAcknowledgementLabel(id);
            if (!label) throw Error(text.networkConfirmationUnavailable);
            return { id, label };
          }) };
      } else {
        const before = await invoke('postgres.structure.read', target);
        if (!before.editStamp) throw Error(text.networkTargetUnavailable);
        await verifyTarget();
        check();
        const result = await invoke('postgres.columnEdit.preview', { ...target, editStamp: before.editStamp,
          changes: additions.map<PostgresColumnChange>(({ name, storage, nullable, literal }) => ({ kind: 'add', field: { name, type: postgresTypes[storage],
            nullable, primary: false, unique: false, identity: 'none', comment: '', default: literal === undefined ? { mode: 'none' }
              : { mode: 'literal', value: storage === 'blob' ? '\\x' + literal : literal } } })) });
        prepared = { token: result.token, sql: result.statements.join('\n'), warnings: [], acknowledgements: [] };
      }
      check();
      setPreview(prepared);
    } catch (reason) {
      if (live.current) setError(errorMessage(reason));
      await release().catch(cleanupError);
    } finally { operation.current = false; if (live.current) setBusy(false); }
  }

  useEffect(() => {
    live.current = true;
    let mounted = true;
    queueMicrotask(() => { if (mounted) void prepare(); });
    return () => { mounted = false; live.current = false; void release().catch(() => undefined); };
  }, []);
  useEffect(() => { onDirtyChange(busy || !!preview); }, [busy, preview, onDirtyChange]);
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);

  const confirmed = !!preview && confirm === confirmation && preview.acknowledgements.every(item => accepted.includes(item.id));

  /** 来源漂移先使预览失效，发生断线时按原生执行事实处理刷新。 */
  async function apply() {
    if (operation.current || !confirmed) return;
    operation.current = true;
    setBusy(true); setError(''); setPreview(undefined);
    let attempted = false, progress: ColumnPatchProgress | null = null;
    const taskId = uid();
    const unsubscribe = family === 'mysql' ? columnPatchServices.subscribe?.(event => {
      if (event.taskId === taskId) progress = event.progress;
    }) : undefined;
    try {
      check();
      await verifySource();
      check();
      attempted = true;
      if (family === 'mysql') {
        const result = await columnPatchServices.apply({ previewToken: preview.token, acknowledgements: accepted, taskId });
        onApplied(result.definitionVerified);
        setStatus(result.definitionVerified ? text.networkCommitted : patchText.verificationFailed);
        setError([result.verificationError, ...result.warnings].filter(Boolean).join('\n'));
      } else {
        const result = await invoke('postgres.columnEdit.apply', { ...target, token: preview.token });
        if (result.outcome === 'committed' || result.outcome === 'unknown') onApplied(result.outcome === 'committed');
        if (result.outcome === 'committed') setStatus(text.networkCommitted);
        else setError(result.message);
      }
    } catch (reason) {
      if (attempted && (family === 'postgresql' || columnExecutionEffect({ kind: 'rejected', attempted, progress }).page === 'stale')) {
        onApplied(false);
        setStatus(family === 'mysql' ? patchText[columnFailureState(progress)] : text.networkUncertain);
      }
      setError(errorMessage(reason));
    } finally {
      unsubscribe?.();
      await release().catch(cleanupError);
      operation.current = false;
      if (live.current) setBusy(false);
    }
  }

  return <Modal title={text.networkDraftTitle} wide onClose={() => { if (!operation.current) onClose(); }}>
    <div className="modal-content sqlite-data-compare">
      {busy && <p role="status">{text.networkWorking}</p>}
      {status && <p role="status">{status}</p>}
      <ErrorBox message={error}/>
      {preview && <fieldset disabled={busy}>
        <legend>{text.networkPreview}</legend>
        <pre aria-label={text.networkSql}>{preview.sql}</pre>
        {additions.some(column => column.literal !== undefined) && <p>{text.networkBackfill}</p>}
        {!!preview.warnings.length && <ul>{preview.warnings.map(warning => <li key={warning}>{warning}</li>)}</ul>}
        {preview.acknowledgements.map(({ id, label }) => <label key={id}>
          <input type="checkbox" checked={accepted.includes(id)} onChange={event => setAccepted(current =>
            event.target.checked ? [...current, id] : current.filter(item => item !== id))}/>{label}
        </label>)}
        <p>{text.networkConfirmHint(confirmation)}</p>
        <Field label={text.networkConfirm}><input aria-label={text.networkConfirm} value={confirm} onChange={event => setConfirm(event.target.value)}/></Field>
      </fieldset>}
    </div>
    <footer className="modal-footer">
      {preview && <button className="primary" disabled={busy || !confirmed} onClick={() => void apply()}>{text.networkApply}</button>}
      <button disabled={busy} onClick={onClose}>{text.networkBack}</button>
    </footer>
  </Modal>;
}
