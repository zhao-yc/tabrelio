import { useEffect, useRef, useState } from 'react';
import type { PostgresIndexChange } from '../../shared/postgresIndexEdit';
import { postgresRelationName } from '../../shared/postgresSql';
import type { IndexPatch } from '../../shared/tableIndexPatches';
import type { TableIndexApplyProgress, TableIndexGetOutput, TableIndexPatchTarget, TableIndexReleaseInput } from '../../shared/tableIndexTasks';
import { assertIndexTargetAvailable, indexPatchServices } from '../indexPatchServices';
import { indexAcknowledgementLabel, indexAcknowledgementsComplete, indexExecutionEffect, indexFailureState,
  indexTokenCurrent, sameIndexTarget, validateIndexDrafts } from '../indexPatches';
import { errorMessage, invoke, uid } from '../lib';
import { formatText } from '../locales/zh-CN';
import { indexPatchZh } from '../locales/indexPatches.zh-CN';
import { sqliteNetworkIndexesZh as text, sqliteNetworkStructureZh as structureText } from '../locales/sqliteNetworkStructure.zh-CN';
import type { SqliteNetworkIndexChange } from '../sqliteNetworkIndexes';
import { acquireWorkspaceBusy, useWorkspace, type WorkspaceBusyLease } from '../store';
import { ErrorBox, Field, Modal } from './ui';

type Props = {
  target: TableIndexPatchTarget; family: 'postgresql' | 'mysql'; editStamp: string; changes: SqliteNetworkIndexChange[];
  assertCurrent(): void; verifySource(): Promise<void>; verifyTarget(): Promise<void>;
  onDirtyChange(dirty: boolean): void; onApplied(verified: boolean): void; onClose(): void;
};
type Preview = { token: string; sql: string; warnings: string[]; acknowledgements: string[]; expiresAt?: string };

/** 只从目标目录领取索引及字段引用。重建保留目标注释，删除依赖由原生计划核对。 */
function mysqlIndexPatches(snapshot: TableIndexGetOutput, changes: SqliteNetworkIndexChange[]): IndexPatch[] {
  const columns = new Map(snapshot.columns.map(column => [column.name, column.columnRef]));
  return validateIndexDrafts(snapshot, changes.map<IndexPatch>(change => {
    const kind = change.kind !== 'drop' && change.unique ? 'unique' : 'ordinary';
    const original = change.kind !== 'add' ? snapshot.indexes.find(index => index.name === change.name) : undefined;
    if (change.kind !== 'add' && (original?.editableDefinition?.kind !== kind || original.unsupportedReasons.length ||
        original.editableDefinition.keyParts.some(key => key.prefixLength !== undefined))) throw Error(text.networkTargetChanged);
    if (change.kind === 'drop') return { op: 'drop', indexRef: original!.indexRef };
    const keyParts = change.keys.map(key => {
      const columnRef = columns.get(key.name);
      if (!columnRef) throw Error(text.networkTargetChanged);
      return { columnRef, direction: key.order };
    });
    if (change.kind === 'add') return { op: 'add', clientKey: uid(),
      definition: { kind, name: change.name, method: 'BTREE', keyParts, comment: '' } };
    return { op: 'alter', indexRef: original!.indexRef, changes: { keyParts } };
  }));
}

/** 保留比较时的目标摘要与选项。窗口只提交原生服务签发的一次性预览。 */
export function SqliteNetworkIndexSyncDialog({ target, family, changes, editStamp, assertCurrent, verifySource, verifyTarget,
  onDirtyChange, onApplied, onClose }: Props) {
  const alive = useRef(false), operation = useRef(false), tokens = useRef<TableIndexReleaseInput>(undefined);
  const owner = useRef('sqlite-network-index:' + uid()).current;
  const [busy, setBusy] = useState(true), [preview, setPreview] = useState<Preview>();
  const [error, setError] = useState(''), [status, setStatus] = useState('');
  const [warnings, setWarnings] = useState<string[]>([]);
  const [confirmation, setConfirmation] = useState(''), [accepted, setAccepted] = useState(new Set<string>());
  const [replacement, setReplacement] = useState(false);
  const [uniqueConfirmed, setUniqueConfirmed] = useState(false);
  const [removalConfirmed, setRemovalConfirmed] = useState(false);
  const confirmationText = `${target.database}.${target.table}`;
  const confirmReplacement = family === 'postgresql' && changes.some(change => change.kind === 'replace');
  const confirmUnique = changes.some(change => change.kind !== 'drop' && change.unique);
  const confirmRemoval = changes.some(change => change.kind === 'drop');

  function check() {
    if (!alive.current) throw Error(structureText.routesChanged);
    assertCurrent();
    const workspace = useWorkspace.getState();
    if (family === 'mysql') { assertIndexTargetAvailable(target, workspace); return; }
    const normalized = JSON.stringify(postgresRelationName(target.table));
    const tabs = workspace.settings.tabs.map(tab => tab.kind === 'table' && tab.connectionId === target.connectionId && tab.table
      ? { ...tab, database: tab.database || 'postgres', table: JSON.stringify(postgresRelationName(tab.table)) } : tab);
    assertIndexTargetAvailable({ ...target, table: normalized }, { ...workspace, settings: { tabs } });
  }

  async function verify() {
    check();
    await verifySource();
    check();
    await verifyTarget();
    check();
  }

  async function release() {
    const current = tokens.current;
    if (!current) return;
    await indexPatchServices.release(current);
    if (tokens.current === current) tokens.current = undefined;
  }

  async function releaseWithNotice() {
    try { await release(); }
    catch (reason) { if (alive.current) setError(current => [current, errorMessage(reason)].filter(Boolean).join('\n')); }
  }

  async function prepare() {
    operation.current = true;
    let lease: WorkspaceBusyLease | undefined;
    try {
      lease = acquireWorkspaceBusy(owner);
      await verify();
      if (family === 'postgresql') {
        const patches = changes.flatMap<PostgresIndexChange>(change => {
          const drop = { kind: 'drop' as const, from: change.name };
          if (change.kind === 'drop') return [drop];
          const create: PostgresIndexChange = { kind: 'create', name: change.name, method: 'btree', unique: change.unique, include: [],
            keys: change.keys.map(key => ({ column: key.name, direction: key.order, nulls: 'default' })) };
          return change.kind === 'replace' ? [drop, create] : [create];
        });
        const planned = await invoke('postgres.indexEdit.preview', { ...target, editStamp, changes: patches, fullColumnsOnly: true });
        check();
        setPreview({ token: planned.token, sql: planned.statements.join('\n'), warnings: [], acknowledgements: [] });
      } else {
        const before = await indexPatchServices.get({ ...target, taskId: uid() });
        tokens.current = { snapshotId: before.snapshotId };
        if (!sameIndexTarget(before.target, target) || before.ddlHash !== editStamp) throw Error(text.networkTargetChanged);
        check();
        const planned = await indexPatchServices.preview({ snapshotId: before.snapshotId, taskId: uid(), patches: mysqlIndexPatches(before, changes) });
        tokens.current = { ...tokens.current, previewToken: planned.previewToken };
        if (!sameIndexTarget(planned.target, target) || planned.ddlHash !== editStamp || !indexTokenCurrent(planned.expiresAt))
          throw Error(text.networkTargetChanged);
        check();
        setPreview({ token: planned.previewToken, sql: planned.sql, warnings: planned.warnings,
          acknowledgements: planned.requiredAcknowledgements, expiresAt: planned.expiresAt });
      }
    } catch (reason) {
      if (alive.current) setError(errorMessage(reason));
      await releaseWithNotice();
    } finally { operation.current = false; lease?.release(); if (alive.current) setBusy(false); }
  }

  useEffect(() => {
    alive.current = true;
    let mounted = true;
    queueMicrotask(() => { if (mounted) void prepare(); });
    return () => { mounted = false; alive.current = false; if (!operation.current) void releaseWithNotice(); };
  }, []);
  useEffect(() => { onDirtyChange(busy || !!preview); }, [busy, preview, onDirtyChange]);
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);

  const confirmed = !!preview && confirmation === confirmationText && (!confirmReplacement || replacement) &&
    (!confirmUnique || uniqueConfirmed) && (!confirmRemoval || removalConfirmed) &&
    (family === 'postgresql' || indexAcknowledgementsComplete(preview.acknowledgements, accepted));

  async function apply() {
    if (operation.current || !confirmed) return;
    operation.current = true;
    setBusy(true); setError(''); setWarnings([]); setPreview(undefined);
    const taskId = uid();
    let lease: WorkspaceBusyLease | undefined;
    let attempted = false, progress: TableIndexApplyProgress | null = null;
    const unsubscribe = family === 'mysql' ? indexPatchServices.subscribe?.(event => {
      if (event.taskId === taskId) progress = event.progress;
    }) : undefined;
    try {
      lease = acquireWorkspaceBusy(owner);
      await verify();
      if (preview.expiresAt && !indexTokenCurrent(preview.expiresAt)) throw Error(indexPatchZh.expired);
      attempted = true;
      if (family === 'mysql') {
        const result = await indexPatchServices.apply({ taskId, previewToken: preview.token, acknowledgements: [...accepted] });
        onApplied(result.definitionVerified);
        setStatus(result.definitionVerified ? text.networkCommitted : indexPatchZh.verificationFailed);
        setError(result.verificationError ?? '');
        setWarnings(result.warnings);
      } else {
        const result = await invoke('postgres.indexEdit.apply', { ...target, token: preview.token });
        if (result.outcome === 'committed' || result.outcome === 'unknown') onApplied(result.outcome === 'committed');
        if (result.outcome === 'committed') setStatus(text.networkCommitted);
        else setError(result.message);
      }
    } catch (reason) {
      if (attempted && (family === 'postgresql' || indexExecutionEffect({ kind: 'rejected', attempted, progress }).page === 'stale')) {
        onApplied(false);
        setStatus(family === 'mysql' ? indexPatchZh[indexFailureState(progress)] : structureText.networkUncertain);
      }
      setError(errorMessage(reason));
    } finally { unsubscribe?.(); await releaseWithNotice(); operation.current = false; lease?.release(); if (alive.current) setBusy(false); }
  }

  return <Modal title={text.networkPreviewTitle} wide onClose={() => { if (!operation.current) onClose(); }}>
    <div className="modal-content sqlite-data-compare">
      {busy && <p role="status">{text.networkWorking}</p>}
      {status && <p role="status">{status}</p>}
      <ErrorBox message={error}/>
      {!!warnings.length && <ul className="warning-text">{warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul>}
      {preview && <fieldset disabled={busy}>
        <legend>{text.networkSql}</legend>
        <pre aria-label={text.networkSql}>{preview.sql}</pre>
        {!!preview.warnings.length && <ul>{preview.warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul>}
        {preview.acknowledgements.map(id => {
          const label = indexAcknowledgementLabel(id);
          return <label key={id}><input type="checkbox" disabled={!label} checked={accepted.has(id)} onChange={event => {
            const next = new Set(accepted);
            if (event.target.checked) next.add(id); else next.delete(id);
            setAccepted(next);
          }}/>{label ?? formatText(indexPatchZh.unsupportedAck, id)}</label>;
        })}
        {confirmReplacement && <label><input type="checkbox" checked={replacement}
          onChange={event => setReplacement(event.target.checked)}/>{text.postgresReplacement}</label>}
        {confirmUnique && <label><input type="checkbox" checked={uniqueConfirmed}
          onChange={event => setUniqueConfirmed(event.target.checked)}/>{text.confirmUnique}</label>}
        {confirmRemoval && <label><input type="checkbox" checked={removalConfirmed}
          onChange={event => setRemovalConfirmed(event.target.checked)}/>{text.confirmRemoval}</label>}
        <Field label={structureText.networkConfirmHint(confirmationText)}>
          <input aria-label={text.networkConfirm} value={confirmation} onChange={event => setConfirmation(event.target.value)}/>
        </Field>
      </fieldset>}
    </div>
    <footer className="modal-footer">
      <button disabled={busy} onClick={onClose}>{structureText.networkBack}</button>
      <button className="primary" disabled={busy || !confirmed} onClick={() => void apply()}>{text.networkApply}</button>
    </footer>
  </Modal>;
}
