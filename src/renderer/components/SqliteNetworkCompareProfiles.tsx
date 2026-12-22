import { useEffect, useRef, useState } from 'react';
import type { ProfileFileSelection } from '../../shared/profileFile';
import { sqliteNetworkCompareProfileScope, type SqliteNetworkCompareProfile as Profile } from '../../shared/sqliteNetworkCompare';
import { readDataCompareFields } from '../dataCompareFields';
import { errorMessage, invoke } from '../lib';
import { dataCompareMappingZh } from '../locales/dataCompareMapping.zh-CN';
import { sqliteNetworkCompareProfilesZh as text } from '../locales/dataCompareProfiles.zh-CN';
import { missingProfileFields, repairNetworkProfile, type MissingProfileField, type ProfileColumns } from '../sqliteNetworkProfileFields';
import { useWorkspace } from '../store';
import { DataCompareProfiles } from './DataCompareProfiles';
import { ErrorBox, Field } from './ui';

type Draft = {
  profile: Profile; selected: ProfileFileSelection; fields: MissingProfileField[]; choices: string[]; current(): boolean;
};

async function readColumns(profile: Profile): Promise<ProfileColumns> {
  const { sqlite, network, sqliteSide } = sqliteNetworkCompareProfileScope(profile);
  const { connectionId, database, table } = network;
  const [local, server] = await Promise.all([
    readDataCompareFields('sqlite', sqlite),
    readDataCompareFields('family' in network ? 'mysql' : 'postgresql', { connectionId, database, table }),
  ]);
  return sqliteSide === 'source' ? { source: local, target: server } : { source: server, target: local };
}

/** 两个入口共用同一套目录检查。修复草稿独立于比较结果，只有核对通过才让父窗口切换表对。 */
export function SqliteNetworkCompareProfiles({ options, disabled, current, onApply }: {
  options?: Profile; disabled: boolean; current(): boolean; onApply(profile: Profile): void;
}) {
  const [draft, setDraft] = useState<Draft>();
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');
  const versions = useWorkspace(state => state.connectionVersions);
  const alive = useRef(false);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  async function apply(profile: Profile, selected: ProfileFileSelection) {
    if (!alive.current || !current()) return false;
    const { source, target } = profile;
    // 保留点击应用时的比较版本。配对期间若切表、改筛选或开始新比较，旧草稿不得覆盖新操作。
    const valid = () => {
      const latest = useWorkspace.getState().connectionVersions;
      return alive.current && current() && [source, target].every(({ connectionId }) =>
        (versions[connectionId] ?? 0) === (latest[connectionId] ?? 0));
    };
    const columns = await readColumns(profile);
    if (!valid()) return false;
    const fields = missingProfileFields(profile, columns);
    if (!fields.length) { onApply(profile); return true; }
    setError('');
    setDraft({ profile, selected, fields, choices: fields.map(() => ''), current: valid });
    return false;
  }

  async function confirm() {
    if (!draft || disabled || checking || !draft.current()) return;
    setChecking(true); setError('');
    try {
      const { profile, selected, fields, choices } = draft;
      const columns = await readColumns(profile);
      if (!draft.current()) return;
      // 主进程按原修订和连接绑定复核，拒绝其他窗口已经更新或删除的方案。
      await invoke('dataCompareProfiles.read', { family: 'sqlite-network', selected });
      if (!draft.current()) return;
      const repaired = repairNetworkProfile(profile, columns, fields.map(({ side, column }, index) =>
        ({ side, column, replacement: choices[index] })));
      onApply(repaired);
    } catch (reason) { if (alive.current) setError(errorMessage(reason)); }
    finally { if (alive.current) setChecking(false); }
  }

  const first = draft?.fields[0];
  const stale = draft && !draft.current();
  return <>
    <DataCompareProfiles family="sqlite-network" options={options} disabled={disabled || !!draft} onApply={apply}/>
    {draft && first && <fieldset className="sqlite-data-compare-endpoint">
      <legend>{text.repairTitle(draft.selected.name)}</legend>
      <ErrorBox message={stale ? text.configurationChanged : error || (first.pairedWith
        ? text.staleMapping(first.side === 'source' ? text.left : text.right, first.column)
        : text.staleFilter(text.side(first.side === draft.profile.sqliteSide), first.column))}/>
      <p className="muted small">{text.repairHint}</p>
      {draft.fields.map(({ side, column, key, filter, pairedWith, candidates }, index) => {
        const endpoint = draft.profile[side];
        const label = text.replacement(text.side(side === draft.profile.sqliteSide), column);
        const occupied = new Set(pairedWith ? draft.fields.flatMap((other, i) =>
          i !== index && other.side === side && other.pairedWith ? [draft.choices[i]] : []) : []);
        const available = candidates.filter(name => !occupied.has(name));
        return <Field key={index} label={label}>
          <span className="muted small">{[side === 'source' ? text.left : text.right, endpoint.database + '.' + endpoint.table,
            pairedWith && text.paired(pairedWith), key && dataCompareMappingZh.keyLabel, filter && text.filter].filter(Boolean).join(' · ')}</span>
          <select aria-label={label} autoFocus={index === 0} value={draft.choices[index]} disabled={disabled || checking || stale}
            onChange={event => setDraft({ ...draft, choices: draft.choices.map((value, i) => i === index ? event.target.value : value) })}>
            <option value="">{text.chooseReplacement}</option>
            {available.map(name => <option value={name} key={name}>{name}</option>)}
          </select>
          {!available.length && <span>{text.noReplacement}</span>}
        </Field>;
      })}
      <div className="inline-field">
        <button type="button" disabled={disabled || checking || stale || draft.choices.some(name => !name)}
          onClick={() => void confirm()}>{text.applyRepair}</button>
        <button type="button" disabled={checking} onClick={() => setDraft(undefined)}>{text.cancelRepair}</button>
      </div>
    </fieldset>}
  </>;
}
