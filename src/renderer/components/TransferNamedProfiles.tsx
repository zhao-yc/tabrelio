import { transferProfileFileZh, type TransferProfileKind } from '../../shared/dataTransferProfileFile';
import type { ProfileFileSelection } from '../../shared/profileFile';
import { invoke } from '../lib';
import type { NamedProfilesProps } from './NamedProfiles';
import { ProfileNamedProfiles } from './ProfileNamedProfiles';

const release = (token: string) => invoke('dataTransferProfileFiles.release', { token });

export function TransferNamedProfiles<Options>({ kind, ...props }: { kind: TransferProfileKind } &
  Omit<NamedProfilesProps<Options, ProfileFileSelection>, 'tools'>) {
  return <ProfileNamedProfiles {...props} key={kind} fileText={transferProfileFileZh} writableTarget actions={{
    export: selected => invoke('dataTransferProfileFiles.export', { kind, selected }),
    inspect: () => invoke('dataTransferProfileFiles.inspect', { kind }),
    apply: input => invoke('dataTransferProfileFiles.apply', input), release,
  }}/>;
}
