import { useCallback } from 'react';
import type { DataCompareBatchConfiguration } from '../../shared/dataCompareBatch';
import { dataCompareProfileLimits, type DataCompareConfiguration, type DataCompareProfileFamily } from '../../shared/dataCompareProfiles';
import type { SqliteNetworkCompareProfile } from '../../shared/sqliteNetworkCompare';
import type { ProfileFileSelection } from '../../shared/profileFile';
import { invoke } from '../lib';
import { dataCompareProfilesZh as text, dataCompareBatchProfilesZh as batchText, sqliteNetworkCompareProfilesZh as sqliteNetworkText } from '../locales/dataCompareProfiles.zh-CN';
import { CompareNamedProfiles } from './CompareNamedProfiles';

type Props = { disabled: boolean } & (
  { family: DataCompareProfileFamily; area?: undefined; options?: DataCompareConfiguration; onApply(configuration: DataCompareConfiguration): boolean } |
  { family: DataCompareProfileFamily; area: 'batch'; options?: DataCompareBatchConfiguration; onApply(configuration: DataCompareBatchConfiguration): Promise<boolean> } |
  { family: 'sqlite-network'; area?: undefined; options?: SqliteNetworkCompareProfile; onApply(configuration: SqliteNetworkCompareProfile, selected: ProfileFileSelection): Promise<boolean> }
);

export function DataCompareProfiles(props: Props) {
  const { family, area, options, disabled } = props;
  const scope = { family, area };
  const list = useCallback(() => invoke('dataCompareProfiles.list', { family, area }), [family, area]);
  return <CompareNamedProfiles scope={scope} limits={dataCompareProfileLimits} options={options} disabled={disabled}
    text={family === 'sqlite-network' ? sqliteNetworkText : area === 'batch' ? batchText : text} list={list}
    mutate={input => {
      if (input.kind === 'delete') return invoke('dataCompareProfiles.mutate', { ...scope, ...input });
      const { profile: { name, options: configuration }, ...change } = input;
      return invoke('dataCompareProfiles.mutate', { ...scope, ...change, profile: { name, configuration } });
    }}
    onApply={async selected => {
      const configuration = await invoke('dataCompareProfiles.read', { ...scope, selected });
      if (props.family === 'sqlite-network') return configuration.family === 'sqlite-network' && props.onApply(configuration, selected);
      if (configuration.family === 'sqlite-network') return false;
      if ('area' in configuration) return false;
      if ('pairs' in configuration) return props.area === 'batch' && props.onApply(configuration);
      return !props.area && props.onApply(configuration);
    }}/>;
}
