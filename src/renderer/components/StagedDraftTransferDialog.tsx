import { useLayoutEffect, useRef, useState } from 'react';
import type { ConnectionProfile } from '../../shared/contracts';
import { postgresRecordTransferZh } from '../locales/postgresRecordTransfer.zh-CN';
import { errorMessage } from '../lib';
import { gridDialogCurrent } from '../modalSelectors';
import { networkTransferSource, networkTransferSourceLabel } from '../networkQueryTransfer';
import { samePostgresTransferTable, usePostgresRecordTransfer, type PostgresRecordTransfer } from '../postgresRecordTransfer';
import { sqliteTransferEngine } from '../sqliteRecordTransfer';
import { CompareEndpoint as ServerEndpoint } from './ServerDataCompareDialog';
import { SqliteCompareEndpoint } from './SqliteDataCompareDialog';
import { ErrorBox, Field, Modal } from './ui';

const text = postgresRecordTransferZh.targetPicker;
const labels = { postgresql: 'PostgreSQL', sqlite: 'SQLite', mysql: 'MySQL', mariadb: 'MariaDB' } as const;
type Dialect = keyof typeof labels;
const empty = { connectionId: '', database: '', table: '' };
type Target = typeof empty;

export interface StagedDraftTransferRequest {
  snapshot: PostgresRecordTransfer;
  finish(error?: string): boolean;
}

/** 目录和命令共用目标连接条件；SQLite 只列已绑定的读写文件。 */
export function stagedDraftProfiles(connections: readonly ConnectionProfile[], snapshot: PostgresRecordTransfer | undefined) {
  if (!networkTransferSource(snapshot)) return [];
  return connections.filter(profile => !profile.pendingFiles?.length && (profile.dialect !== 'sqlite' ||
    !profile.sqlite.readOnly && !!profile.sqlite.filePath && sqliteTransferEngine(snapshot)));
}

export function StagedDraftTransferDialog({ snapshot, connections, onOpen, onCreate, onClose }: {
  snapshot: PostgresRecordTransfer;
  connections: readonly ConnectionProfile[];
  onOpen(target: Target, current: () => boolean): Promise<boolean>;
  onCreate(target: Pick<Target, 'connectionId' | 'database'>, dialect: 'postgresql' | 'sqlite'): void;
  onClose(): void;
}) {
  const profiles = stagedDraftProfiles(connections, snapshot);
  const dialects = (Object.keys(labels) as Dialect[]).filter(value => profiles.some(profile => profile.dialect === value));
  const [dialect, setDialect] = useState<Dialect>(dialects[0] ?? 'postgresql');
  const [target, setTarget] = useState<Target>(empty);
  const [boundProfile, setBoundProfile] = useState<ConnectionProfile>();
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const request = useRef<object | undefined>(undefined), content = useRef<HTMLDivElement>(null);
  const staged = usePostgresRecordTransfer(state => state.snapshot);
  useLayoutEffect(() => () => { request.current = undefined; }, []);
  const from = networkTransferSource(snapshot);
  const stale = staged !== snapshot;
  const choices = profiles.filter(profile => profile.dialect === dialect);
  const selected = choices.find(profile => profile.id === target.connectionId);
  const replaced = !!target.connectionId && selected !== boundProfile;
  const same = samePostgresTransferTable(snapshot.source, { ...target, label: '' });
  const canCreate = dialect === 'postgresql' || dialect === 'sqlite';

  useLayoutEffect(() => {
    if (!replaced) return;
    request.current = undefined;
    setBusy(false);
    setTarget(empty);
    setError(text.stale);
  }, [replaced]);

  function changeTarget(next: Target) {
    if (next.connectionId !== target.connectionId) setBoundProfile(choices.find(profile => profile.id === next.connectionId));
    setTarget(next);
    setError('');
  }

  /** 关闭、替换快照或更换模态都会撤销尚未投影的导航。 */
  async function open() {
    if (!selected || !target.database || !target.table || same || stale || replaced || request.current) return;
    const ticket = {};
    request.current = ticket;
    const current = () => request.current === ticket && usePostgresRecordTransfer.getState().snapshot === snapshot &&
      !!content.current && gridDialogCurrent(content.current, () => content.current?.closest('[role="dialog"]') ?? undefined);
    setError(''); setBusy(true);
    try {
      if (!await onOpen(target, current) && request.current === ticket) setError(text.stale);
    } catch (reason) { if (current()) setError(errorMessage(reason)); }
    finally {
      if (request.current === ticket) {
        request.current = undefined;
        setBusy(false);
      }
    }
  }
  const close = () => { request.current = undefined; onClose(); };
  function createTarget() {
    if ((dialect !== 'postgresql' && dialect !== 'sqlite') || !selected || !target.database || replaced || request.current ||
        usePostgresRecordTransfer.getState().snapshot !== snapshot ||
        !content.current || !gridDialogCurrent(content.current, () => content.current?.closest('[role="dialog"]') ?? undefined)) return;
    try { onCreate({ connectionId: selected.id, database: target.database }, dialect); }
    catch (reason) { setError(errorMessage(reason)); }
  }
  return <Modal title={text.title} wide onClose={close}>
    <div ref={content} className="modal-content">
      {from && <p>{networkTransferSourceLabel(from)} · {postgresRecordTransferZh.rows(snapshot.rows.length)}</p>}
      <Field label={text.dialect}><select aria-label={text.dialect} value={dialect} disabled={busy || stale}
        onChange={event => { setDialect(event.target.value as Dialect); changeTarget(empty); }}>
        {dialects.map(value => <option key={value} value={value}>{labels[value]}</option>)}
      </select></Field>
      {dialect === 'sqlite'
        ? <SqliteCompareEndpoint label={text.target} connections={choices} disabled={busy || stale} selection={target}
          change={next => changeTarget({ ...next, database: 'main' })}/>
        : <ServerEndpoint key={dialect} label={text.target} connections={choices} disabled={busy || stale}
          dialect={dialect === 'postgresql' ? 'postgres' : 'mysql'} value={target} change={changeTarget}/>}
      <ErrorBox message={stale ? text.stale : error || (same ? text.same : '')}/>
    </div>
    <footer className="modal-footer">
      <button onClick={close}>{text.close}</button>
      {canCreate && <button disabled={busy || stale || replaced || !selected || !target.database} onClick={createTarget}>
        {dialect === 'sqlite' ? text.newSqlite : text.newPostgres}
      </button>}
      <button className="primary" disabled={busy || stale || same || replaced || !selected || !target.database || !target.table} onClick={() => void open()}>
        {canCreate ? text.open : text.append}
      </button>
    </footer>
  </Modal>;
}
