import { useEffect, useRef, useState } from 'react';
import type { ConnectionProfile } from '../../shared/contracts';
import { sameConnectionFamily } from '../../shared/connectionDialect';
import type { transferProfileFileZh } from '../../shared/dataTransferProfileFile';
import type { ProfileFileApply, ProfileFileEnd, ProfileFileImport, ProfileFilePreview, ProfileFileSelection } from '../../shared/profileFile';
import { errorMessage } from '../lib';
import { useWorkspace } from '../store';
import { NamedProfiles, type NamedProfilesProps } from './NamedProfiles';
import { ErrorBox, Field } from './ui';

interface FileActions {
  export(selected: ProfileFileSelection): Promise<{ name: string } | null>;
  inspect(): Promise<ProfileFilePreview | null>;
  apply(input: ProfileFileApply): Promise<ProfileFileImport>;
  release(token: string): Promise<void>;
}
type Binding = { preview: ProfileFilePreview; name: string; sourceId: string; targetId: string };

type ProfileListProps<Options> = Omit<NamedProfilesProps<Options, ProfileFileSelection>, 'tools'>;
export function ProfileNamedProfiles<Options>({ actions, fileText, writableTarget, ...props }: ProfileListProps<Options> & {
  actions: FileActions; fileText: typeof transferProfileFileZh; writableTarget?: boolean;
}) {
  const connections = useWorkspace(state => state.connections);
  return <NamedProfiles {...props} tools={context => <ProfileFileControls {...context} actions={actions} text={fileText}
    writableTarget={writableTarget} maxName={props.limits.name} connections={connections}/>}/>;
}

function ProfileFileControls({ actions, text, writableTarget, maxName, connections, selected, disabled, begin, finish, onImported }: {
  actions: FileActions; text: typeof transferProfileFileZh; writableTarget?: boolean; maxName: number;
  connections: readonly ConnectionProfile[]; selected?: ProfileFileSelection; disabled: boolean; begin(): boolean; finish(): void;
  onImported(name: string, profiles: ProfileFileSelection[]): void;
}) {
  const [binding, setBinding] = useState<Binding>();
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const alive = useRef(false);
  const previewToken = useRef<string | undefined>(undefined);
  const { release } = actions;
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (previewToken.current) void release(previewToken.current).catch(() => {});
    };
  }, [release]);

  async function run(action: () => Promise<void>) {
    if (!begin()) return;
    setError(''); setNotice('');
    try { await action(); }
    catch (failure) { if (alive.current) setError(errorMessage(failure)); }
    finally { finish(); }
  }

  function chooseArchive() {
    return run(async () => {
      const preview = await actions.inspect();
      if (!preview) return;
      if (!alive.current) { await release(preview.token); return; }
      previewToken.current = preview.token;
      setBinding({ preview, name: preview.name, sourceId: '', targetId: '' });
    });
  }

  function importArchive() {
    if (!binding || !binding.name.trim() || !binding.sourceId || !binding.targetId) return;
    return run(async () => {
      const { name, sourceId, targetId, preview } = binding;
      const result = await actions.apply({ token: preview.token, name, sourceId, targetId });
      previewToken.current = undefined;
      if (!alive.current) return;
      setBinding(undefined); onImported(result.name, result.profiles); setNotice(text.imported(result.name));
    });
  }

  return <>
    <div className="inline-field">
      <button type="button" disabled={disabled || !selected} onClick={() => void run(async () => {
        if (!selected) return;
        const result = await actions.export(selected);
        if (alive.current && result) setNotice(text.exported(result.name));
      })}>{text.export}</button>
      <button type="button" disabled={disabled} onClick={() => void chooseArchive()}>{text.import}</button>
    </div>
    {binding && <fieldset disabled={disabled}>
      <legend>{text.review}</legend>
      <p className="muted small">{text.hint}</p>
      <ConnectionChoice end={binding.preview.source} label={text.source} connections={connections} value={binding.sourceId}
        placeholder={text.choose} change={sourceId => setBinding({ ...binding, sourceId })}/>
      <ConnectionChoice end={binding.preview.target} label={text.target} connections={connections} value={binding.targetId} writable={writableTarget}
        placeholder={text.choose} change={targetId => setBinding({ ...binding, targetId })}/>
      <Field label={text.name}><input value={binding.name} maxLength={maxName}
        onChange={event => setBinding({ ...binding, name: event.target.value })}/></Field>
      <div className="inline-field">
        <button type="button" disabled={!binding.name.trim() || !binding.sourceId || !binding.targetId}
          onClick={() => void importArchive()}>{text.save}</button>
        <button type="button" onClick={() => void run(async () => {
          await release(binding.preview.token);
          previewToken.current = undefined;
          if (alive.current) setBinding(undefined);
        })}>{text.cancel}</button>
      </div>
    </fieldset>}
    {notice && <p role="status">{notice}</p>}
    <ErrorBox message={error}/>
  </>;
}

function ConnectionChoice({ end, label, connections, value, placeholder, writable, change }: {
  end: ProfileFileEnd; label: string; connections: readonly ConnectionProfile[]; value: string; placeholder: string;
  writable?: boolean; change(id: string): void;
}) {
  const candidates = connections.filter(profile => sameConnectionFamily(profile.dialect, end.dialect) && !profile.pendingFiles?.length &&
    (profile.dialect !== 'sqlite' || !!profile.sqlite.filePath && (!writable || !profile.sqlite.readOnly)));
  return <Field label={label}>
    <span className="muted small">{end.name} · {end.location}</span>
    <select aria-label={label} value={value} onChange={event => change(event.target.value)}>
      <option value="">{placeholder}</option>
      {candidates.map(profile => <option key={profile.id} value={profile.id}>{profile.name} · {profile.dialect === 'sqlite'
        ? profile.sqlite.filePath : profile.host + ':' + profile.port}</option>)}
    </select>
  </Field>;
}
