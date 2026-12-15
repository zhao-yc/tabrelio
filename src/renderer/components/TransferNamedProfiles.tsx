import { useEffect, useRef, useState } from 'react';
import type { ConnectionProfile } from '../../shared/contracts';
import { sameConnectionFamily } from '../../shared/connectionDialect';
import { dataTransferProfileLimits, type DataTransferProfileSummary } from '../../shared/dataTransferProfiles';
import { transferProfileFileZh as text, type TransferProfileFileEnd, type TransferProfileFilePreview, type TransferProfileKind } from '../../shared/dataTransferProfileFile';
import { errorMessage, invoke } from '../lib';
import { useWorkspace } from '../store';
import { NamedProfiles, type NamedProfilesProps } from './NamedProfiles';
import { ErrorBox, Field } from './ui';

type FileContext = { kind: TransferProfileKind; connections: readonly ConnectionProfile[] };
type Binding = { preview: TransferProfileFilePreview; name: string; sourceId: string; targetId: string };

export function TransferNamedProfiles<Options>({ kind, ...props }: { kind: TransferProfileKind } &
  Omit<NamedProfilesProps<Options, DataTransferProfileSummary>, 'tools'>) {
  const connections = useWorkspace(state => state.connections);
  return <NamedProfiles {...props} tools={context => <TransferProfileFileControls {...context} kind={kind} connections={connections}/>}/>;
}

function TransferProfileFileControls({ kind, connections, selected, disabled, begin, finish, onImported }: FileContext & {
  selected?: DataTransferProfileSummary; disabled: boolean; begin(): boolean; finish(): void;
  onImported(name: string, profiles: DataTransferProfileSummary[]): void;
}) {
  const [binding, setBinding] = useState<Binding>();
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const alive = useRef(false);
  const previewToken = useRef<string | undefined>(undefined);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (previewToken.current) void invoke('dataTransferProfileFiles.release', { token: previewToken.current }).catch(() => {});
    };
  }, []);

  async function run(action: () => Promise<void>) {
    if (!begin()) return;
    setError(''); setNotice('');
    try { await action(); }
    catch (failure) { if (alive.current) setError(errorMessage(failure)); }
    finally { finish(); }
  }

  function chooseArchive() {
    return run(async () => {
      const preview = await invoke('dataTransferProfileFiles.inspect', { kind });
      if (!preview) return;
      if (!alive.current) { await invoke('dataTransferProfileFiles.release', { token: preview.token }); return; }
      previewToken.current = preview.token;
      setBinding({ preview, name: preview.name, sourceId: '', targetId: '' });
    });
  }

  function importArchive() {
    if (!binding || !binding.name.trim() || !binding.sourceId || !binding.targetId) return;
    return run(async () => {
      const { name, sourceId, targetId, preview } = binding;
      const result = await invoke('dataTransferProfileFiles.apply', { token: preview.token, name, sourceId, targetId });
      previewToken.current = undefined;
      if (!alive.current) return;
      setBinding(undefined); onImported(result.name, result.profiles); setNotice(text.imported(result.name));
    });
  }

  return <>
    <div className="inline-field">
      <button type="button" disabled={disabled || !selected} onClick={() => void run(async () => {
        if (!selected) return;
        const result = await invoke('dataTransferProfileFiles.export', { kind, selected });
        if (alive.current && result) setNotice(text.exported(result.name));
      })}>{text.export}</button>
      <button type="button" disabled={disabled} onClick={() => void chooseArchive()}>{text.import}</button>
    </div>
    {binding && <fieldset disabled={disabled}>
      <legend>{text.review}</legend>
      <p className="muted small">{text.hint}</p>
      <ConnectionChoice end={binding.preview.source} label={text.source} connections={connections} value={binding.sourceId}
        change={sourceId => setBinding({ ...binding, sourceId })}/>
      <ConnectionChoice end={binding.preview.target} label={text.target} connections={connections} value={binding.targetId} writable
        change={targetId => setBinding({ ...binding, targetId })}/>
      <Field label={text.name}><input value={binding.name} maxLength={dataTransferProfileLimits.name}
        onChange={event => setBinding({ ...binding, name: event.target.value })}/></Field>
      <div className="inline-field">
        <button type="button" disabled={!binding.name.trim() || !binding.sourceId || !binding.targetId}
          onClick={() => void importArchive()}>{text.save}</button>
        <button type="button" onClick={() => void run(async () => {
          await invoke('dataTransferProfileFiles.release', { token: binding.preview.token });
          previewToken.current = undefined;
          if (alive.current) setBinding(undefined);
        })}>{text.cancel}</button>
      </div>
    </fieldset>}
    {notice && <p role="status">{notice}</p>}
    <ErrorBox message={error}/>
  </>;
}

function ConnectionChoice({ end, label, connections, value, writable, change }: {
  end: TransferProfileFileEnd; label: string; connections: readonly ConnectionProfile[]; value: string;
  writable?: boolean; change(id: string): void;
}) {
  const candidates = connections.filter(profile => sameConnectionFamily(profile.dialect, end.dialect) && !profile.pendingFiles?.length &&
    (profile.dialect !== 'sqlite' || !!profile.sqlite.filePath && (!writable || !profile.sqlite.readOnly)));
  return <Field label={label}>
    <span className="muted small">{end.name} · {end.location}</span>
    <select aria-label={label} value={value} onChange={event => change(event.target.value)}>
      <option value="">{text.choose}</option>
      {candidates.map(profile => <option key={profile.id} value={profile.id}>{profile.name} · {profile.dialect === 'sqlite'
        ? profile.sqlite.filePath : profile.host + ':' + profile.port}</option>)}
    </select>
  </Field>;
}
