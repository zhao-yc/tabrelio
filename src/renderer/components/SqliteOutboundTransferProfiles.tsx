import { dataTransferProfileLimits, type DataTransferProfileSummary } from '../../shared/dataTransferProfiles';
import { sqliteOutboundTransferConfigurationSchema, type SqliteOutboundTransferConfiguration } from '../../shared/sqliteOutboundTransferProfiles';
import { invoke } from '../lib';
import { sqliteOutboundTransferProfilesZh as text } from '../locales/sqliteOutboundTransferProfiles.zh-CN';
import type { NamedProfileChange } from './NamedProfiles';
import { TransferNamedProfiles } from './TransferNamedProfiles';

const list = () => invoke('sqliteOutboundTransferProfiles.list', {});
function mutate(input: NamedProfileChange<SqliteOutboundTransferConfiguration>) {
  if (input.kind === 'delete') return invoke('sqliteOutboundTransferProfiles.mutate', input);
  const { profile: { name, options: configuration }, ...change } = input;
  return invoke('sqliteOutboundTransferProfiles.mutate', { ...change, profile: { name, configuration } });
}

/** 方案须从已打开的准确目标表恢复，以免把旧配置用到同名的另一端点。 */
export async function readSqliteOutboundProfile(selected: DataTransferProfileSummary, dialect: SqliteOutboundTransferConfiguration['dialect'],
  { connectionId, database, table }: SqliteOutboundTransferConfiguration['target']) {
  const value = sqliteOutboundTransferConfigurationSchema.parse(await invoke('sqliteOutboundTransferProfiles.read', { selected }));
  if (value.dialect !== dialect || value.target.connectionId !== connectionId || value.target.database !== database || value.target.table !== table)
    throw Error(text.wrongTarget);
  return value;
}

export function SqliteOutboundTransferProfiles({ options, disabled, onApply }: {
  options?: SqliteOutboundTransferConfiguration; disabled: boolean;
  onApply?(selected: DataTransferProfileSummary): Promise<boolean>;
}) {
  return <TransferNamedProfiles kind="sqlite_outbound" options={options} disabled={disabled} allowApply={!!onApply}
    limits={dataTransferProfileLimits} text={text} list={list} mutate={mutate} onApply={onApply ?? (() => false)}/>;
}
