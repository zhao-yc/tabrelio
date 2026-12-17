import { compareProfileFileZh, sqliteNetworkCompareProfileFileZh } from '../../shared/dataCompareProfileFile';
import type { DataCompareProfileScope } from '../../shared/dataCompareProfiles';
import type { ProfileFileSelection } from '../../shared/profileFile';
import { invoke } from '../lib';
import type { NamedProfilesProps } from './NamedProfiles';
import { ProfileNamedProfiles } from './ProfileNamedProfiles';

const release = (token: string) => invoke('dataCompareProfileFiles.release', { token });

export function CompareNamedProfiles<Options>({ scope, ...props }: { scope: DataCompareProfileScope } &
  Omit<NamedProfilesProps<Options, ProfileFileSelection>, 'tools'>) {
  return <ProfileNamedProfiles {...props} key={scope.family + '/' + (scope.area ?? '')}
    fileText={scope.family === 'sqlite-network' ? sqliteNetworkCompareProfileFileZh : compareProfileFileZh} actions={{
    export: selected => invoke('dataCompareProfileFiles.export', { scope, selected }),
    inspect: () => invoke('dataCompareProfileFiles.inspect', { scope }),
    apply: input => invoke('dataCompareProfileFiles.apply', input), release,
  }}/>;
}
