import { useEffect, useState } from 'react';
import { sameSqliteTransferForeignKey, sameSqliteTableTransferMatchKey, type SqliteTableTransferMatchKey,
  type SqliteTransferForeignKey, type SqliteTransferForeignKeyRemap } from '../../shared/sqliteTableCreate';
import { sqliteRelationshipName as fold } from '../../shared/sqliteRelationships';
import { errorMessage, invoke } from '../lib';
import { sqliteTableTransferZh as text } from '../locales/sqliteTableTransfer.zh-CN';
import { ErrorBox, Field } from './ui';

export type SqliteForeignKeyDraft = Omit<SqliteTransferForeignKeyRemap, 'targetKey'> & { targetKey?: SqliteTableTransferMatchKey };

export function SqliteTransferForeignKeys({ source, target, sourceTables, targetTables, sourceKeys, targetKeys, drafts, onChange }: {
  source: string; target: string; sourceTables: readonly string[]; targetTables: readonly string[];
  sourceKeys: SqliteTransferForeignKey[]; targetKeys: SqliteTransferForeignKey[]; drafts: SqliteForeignKeyDraft[];
  onChange(value: SqliteForeignKeyDraft[]): void;
}) {
  const invalid = drafts.filter(draft => !sourceKeys.some(key => sameSqliteTransferForeignKey(key, draft.source)) ||
    !targetKeys.some(key => sameSqliteTransferForeignKey(key, draft.target)));
  if ((!sourceKeys.length || !targetKeys.length) && !invalid.length) return null;
  return <fieldset>
    <legend>{text.foreignKeys}</legend>
    <p>{text.foreignKeyHint}</p>
    {!!invalid.length && <>
      <p role="alert">{text.foreignKeyChanged}</p>
      <button type="button" onClick={() => onChange(drafts.filter(item => !invalid.includes(item)))}>{text.removeStaleForeignKey}</button>
    </>}
    {targetKeys.map((key, index) => {
      const draft = drafts.find(item => sameSqliteTransferForeignKey(item.target, key));
      const choices = draft ? sourceKeys.findIndex(item => sameSqliteTransferForeignKey(item, draft.source)) : -1;
      const save = (next?: SqliteForeignKeyDraft) => onChange([...drafts.filter(item => item !== draft), ...(next ? [next] : [])]);
      const label = text.foreignKey(key.table, key.pairs.map(pair => pair.local));
      return <div key={JSON.stringify(key)}>
        <Field label={label}><select aria-label={label} value={choices < 0 ? '' : String(choices)} onChange={event => {
          const selected = event.target.value;
          save(selected === '' ? undefined : { source: sourceKeys[Number(selected)], target: key, sourceFields: [] });
        }}>
          <option value="">{text.directForeignKey}</option>
          {sourceKeys.map((item, position) =>
            <option key={position} value={String(position)}>{text.foreignKey(item.table, item.pairs.map(pair => pair.local))}</option>)}
        </select></Field>
        {draft && choices >= 0 && <ParentKeyMapping key={JSON.stringify([index, draft.source])} source={source} target={target} draft={draft}
          sourceTable={sourceTables.find(name => fold(name) === fold(draft.source.table)) ?? draft.source.table}
          targetTable={targetTables.find(name => fold(name) === fold(draft.target.table)) ?? draft.target.table} onChange={save}/>}
      </div>;
    })}
  </fieldset>;
}

function ParentKeyMapping({ source, target, sourceTable, targetTable, draft, onChange }: {
  source: string; target: string; sourceTable: string; targetTable: string; draft: SqliteForeignKeyDraft;
  onChange(value: SqliteForeignKeyDraft): void;
}) {
  const [catalogue, setCatalogue] = useState<{ fields: string[]; keys: SqliteTableTransferMatchKey[] }>();
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    void Promise.all([
      invoke('metadata.tableElements', { connectionId: source, database: 'main', table: sourceTable }),
      invoke('metadata.tableElements', { connectionId: target, database: 'main', table: targetTable, sqliteTransferKeys: true }),
    ]).then(([left, right]) => {
      if (active) setCatalogue({ fields: left.columns.map(column => column.name), keys: right.sqliteTransferKeys ?? [] });
    }).catch(reason => { if (active) setError(errorMessage(reason)); });
    return () => { active = false; };
  }, [source, target, sourceTable, targetTable]);
  if (error) return <ErrorBox message={error}/>;
  if (!catalogue) return <p role="status">{text.mappingLoading}</p>;
  const { targetKey } = draft;
  const current = targetKey && catalogue.keys.find(key => sameSqliteTableTransferMatchKey(key, targetKey));
  const label = text.parentMatchKey(targetTable);
  return <>
    <Field label={label}><select aria-label={label} value={current ? 'key:' + current.name : targetKey ? 'stale' : ''} onChange={event => {
      const key = catalogue.keys.find(item => 'key:' + item.name === event.target.value);
      const sourceFields = key?.columns.map(name => catalogue.fields.find(field => fold(field) === fold(name)) ?? '') ?? [];
      onChange({ ...draft, targetKey: key, sourceFields });
    }}>
      <option value="">{text.chooseParentKey}</option>
      {targetKey && !current && <option value="stale" disabled>{text.matchKeyUnavailable}</option>}
      {catalogue.keys.map(key => <option key={key.name} value={'key:' + key.name}>{text.uniqueKey(key.name, key.columns)}</option>)}
    </select></Field>
    {!catalogue.keys.length && <p>{text.noParentKeys}</p>}
    {current?.columns.map((name, index) => <Field key={name} label={text.parentKeyField(sourceTable, name)}>
      <select aria-label={text.parentKeyField(sourceTable, name)} value={draft.sourceFields[index] ?? ''} onChange={event => {
        const sourceFields = [...draft.sourceFields];
        sourceFields[index] = event.target.value;
        onChange({ ...draft, sourceFields });
      }}>
        <option value="">—</option>
        {catalogue.fields.map(field => <option key={field} value={field}>{field}</option>)}
      </select>
    </Field>)}
  </>;
}
