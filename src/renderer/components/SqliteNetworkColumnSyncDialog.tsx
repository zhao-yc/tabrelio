import { useEffect, useRef, useState } from 'react';
import type { ColumnDefaultPatch, ColumnPatch, TableColumnPatchTarget, TableColumnReleaseInput } from '../../shared/tableColumnPatches';
import { mysqlStorageTypes as mysqlTypes, postgresStorageTypes as postgresTypes } from '../../shared/sqliteNetworkColumnTypes';
import type { PostgresColumnChange } from '../../shared/postgresColumnEdit';
import type { SqliteNetworkColumnAddition, SqliteNetworkColumnChange } from '../sqliteNetworkStructure';
import { postgresRelationName } from '../../shared/postgresSql';
import { assertColumnTargetAvailable, columnPatchServices } from '../columnPatchServices';
import { columnAcknowledgementLabel, columnExecutionEffect, columnFailureState, sameColumnTarget, type ColumnPatchProgress } from '../columnPatches';
import { errorMessage, invoke, uid } from '../lib';
import { columnPatchZh as patchText } from '../locales/columnPatches.zh-CN';
import { sqliteNetworkStructureZh as text } from '../locales/sqliteNetworkStructure.zh-CN';
import { useWorkspace } from '../store';
import { ErrorBox, Field, Modal } from './ui';

const mysqlLiteralTypes = { integer: 'number', real: 'number', text: 'text', blob: 'binary' } as const;
const mysqlDefault = (field?: Pick<SqliteNetworkColumnAddition, 'storage' | 'literal'> | null): ColumnDefaultPatch =>
  field?.literal === undefined ? { kind: 'none' } : { kind: 'literal', valueType: mysqlLiteralTypes[field.storage], value: field.literal };
const postgresLiteral = (field: Pick<SqliteNetworkColumnAddition, 'storage'> & { literal: string }) =>
  field.storage === 'blob' ? '\\x' + field.literal : field.literal;
type Preview = { token: string; sql: string; warnings: string[]; acknowledgements: { id: string; label: string }[] };

/** 由目标引擎统一预览和提交已有字段差异及补列，保持同一张表的原生写入边界。 */
export function SqliteNetworkColumnSyncDialog({ target, family, additions, changes, assertCurrent, verifySource, verifyTarget, onDirtyChange, onApplied, onClose }: {
  target: TableColumnPatchTarget; family: 'mysql' | 'postgresql'; additions: SqliteNetworkColumnAddition[]; changes: SqliteNetworkColumnChange[];
  assertCurrent(): void; verifySource(): Promise<void>; verifyTarget(): Promise<void>;
  onDirtyChange(dirty: boolean): void; onApplied(verified: boolean): void; onClose(): void;
}) {
  const live = useRef(false), operation = useRef(false), tokens = useRef<TableColumnReleaseInput | undefined>(undefined);
  const [busy, setBusy] = useState(true), [error, setError] = useState(''), [status, setStatus] = useState('');
  const [preview, setPreview] = useState<Preview>(), [confirm, setConfirm] = useState(''), [accepted, setAccepted] = useState<string[]>([]);
  const confirmation = target.database + '.' + target.table;
  const editing = changes.length > 0;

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
        const patches = changes.map<ColumnPatch>(change => {
          const original = before.columns.find(column => column.name === change.name);
          if (!original) throw Error(text.networkTargetChanged);
          const nullable = change.nullable ?? original.nullable;
          const value = change.default === null && nullable ? { kind: 'null' as const } : mysqlDefault(change.default);
          return { kind: 'alter', columnRef: original.columnRef, changes: {
            ...(change.renameTo ? { name: change.renameTo } : {}),
            ...(change.widen ? { type: mysqlTypes[change.widen] } : {}),
            ...(change.nullable !== undefined ? { nullable: change.nullable } : {}),
            ...(change.default !== undefined ? { default: value } : {}),
          } };
        });
        patches.push(...additions.map<ColumnPatch>(field => {
          const { name, storage, nullable } = field;
          const clientKey = uid();
          const position = additions.length === 1 ? { kind: 'last' as const } : { kind: 'after' as const, columnRef: appendAfter };
          appendAfter = clientKey;
          return { kind: 'add', clientKey, name, type: mysqlTypes[storage], nullable, comment: '', position, default: mysqlDefault(field) };
        }));
        const result = await columnPatchServices.preview({ snapshotId: before.snapshotId, taskId: uid(), patches,
          ...(editing ? { verifyExistingValues: true as const } : {}) });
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
        const patches = additions.map<PostgresColumnChange>(({ name, storage, nullable, literal }) => ({ kind: 'add', field: { name, type: postgresTypes[storage],
          nullable, primary: false, unique: false, identity: 'none', comment: '', default: literal === undefined ? { mode: 'none' }
            : { mode: 'literal', value: postgresLiteral({ storage, literal }) } } }));
        for (const change of changes) {
          // 默认值按最终容量校验，先扩容才能写入超过旧列上限的常量。
          if (change.widen) patches.push({ kind: 'type', from: change.name, dataType: { type: postgresTypes[change.widen] }, widenOnly: true });
          if (change.default !== undefined) patches.push({ kind: 'default', from: change.name,
            value: change.default === null ? null : postgresLiteral(change.default), verifyLiteral: true });
          if (change.nullable !== undefined) patches.push({ kind: 'nullable', from: change.name, nullable: change.nullable });
          // 同列其余动作仍引用旧名，改名必须放在它们之后。
          if (change.renameTo) patches.push({ kind: 'rename', from: change.name, name: change.renameTo });
        }
        const result = await invoke('postgres.columnEdit.preview', { ...target, editStamp: before.editStamp, changes: patches });
        prepared = { token: result.token, sql: result.statements.join('\n'), warnings: [],
          acknowledgements: [
            ...(changes.some(change => change.widen) ? [{ id: 'widen', label: text.confirmWiden }] : []),
            ...(changes.some(change => change.renameTo) ? [{ id: 'rename', label: text.confirmRename }] : []),
          ] };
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
        setStatus(result.definitionVerified ? editing ? text.networkSyncCommitted : text.networkCommitted : patchText.verificationFailed);
        setError([result.verificationError, ...result.warnings].filter(Boolean).join('\n'));
      } else {
        const result = await invoke('postgres.columnEdit.apply', { ...target, token: preview.token });
        if (result.outcome === 'committed' || result.outcome === 'unknown') onApplied(result.outcome === 'committed');
        if (result.outcome === 'committed') setStatus(editing ? text.networkSyncCommitted : text.networkCommitted);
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

  return <Modal title={editing ? text.networkSyncTitle : text.networkDraftTitle} wide onClose={() => { if (!operation.current) onClose(); }}>
    <div className="modal-content sqlite-data-compare">
      {busy && <p role="status">{editing ? text.networkSyncWorking : text.networkWorking}</p>}
      {status && <p role="status">{status}</p>}
      <ErrorBox message={error}/>
      {preview && <fieldset disabled={busy}>
        <legend>{editing ? text.networkSyncPreview : text.networkPreview}</legend>
        <pre aria-label={text.networkSql}>{preview.sql}</pre>
        {additions.some(column => column.literal !== undefined) && <p>{text.networkBackfill}</p>}
        {!!preview.warnings.length && <ul>{preview.warnings.map(warning => <li key={warning}>{warning}</li>)}</ul>}
        {preview.acknowledgements.map(({ id, label }) => <label key={id}>
          <input type="checkbox" checked={accepted.includes(id)} onChange={event => setAccepted(current =>
            event.target.checked ? [...current, id] : current.filter(item => item !== id))}/>{label}
        </label>)}
        <p>{(editing ? text.networkSyncConfirmHint : text.networkConfirmHint)(confirmation)}</p>
        <Field label={text.networkConfirm}><input aria-label={text.networkConfirm} value={confirm} onChange={event => setConfirm(event.target.value)}/></Field>
      </fieldset>}
    </div>
    <footer className="modal-footer">
      {preview && <button className="primary" disabled={busy || !confirmed} onClick={() => void apply()}>{editing ? text.networkSyncApply : text.networkApply}</button>}
      <button disabled={busy} onClick={onClose}>{text.networkBack}</button>
    </footer>
  </Modal>;
}
