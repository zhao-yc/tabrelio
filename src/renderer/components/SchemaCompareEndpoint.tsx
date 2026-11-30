import { useEffect, useRef, useState } from 'react';
import type { SchemaCompareTarget } from '../../shared/schemaCompare';
import { errorMessage } from '../lib';
import { schemaCompareZh as text } from '../locales/schemaCompare.zh-CN';
import { ErrorBox, Field } from './ui';

interface Props {
  label: string;
  connections: readonly { id: string; name: string; database?: string }[];
  value: SchemaCompareTarget;
  disabled: boolean;
  databaseOnly?: boolean;
  catalogue?(scope: { connectionId: string; database?: string }): Promise<string[]>;
  onChange(value: SchemaCompareTarget): void;
}

/** 目录和失败状态随连接、数据库范围销毁；迟到响应不能显示在另一侧。 */
function DirectoryPicker({ label, action, choice, empty, disabled, load, onSelect }: {
  label: string; action: string; choice: string; empty: string; disabled: boolean;
  load(): Promise<string[]>; onSelect(name: string): void;
}) {
  const [names, setNames] = useState<string[]>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const request = useRef<object | null>(null);
  useEffect(() => () => { request.current = null; }, []);

  async function read() {
    if (disabled || request.current) return;
    const owner = {};
    request.current = owner;
    setLoading(true); setError(''); setNames(undefined);
    try {
      const result = await load();
      if (request.current === owner) setNames([...new Set(result)]);
    } catch (reason) {
      if (request.current === owner) setError(errorMessage(reason));
    } finally {
      if (request.current === owner) { request.current = null; setLoading(false); }
    }
  }

  return <>
    <div className="schema-compare-directory">
      <button type="button" aria-label={label + ' ' + action} onClick={() => void read()} disabled={disabled || loading}>{loading ? text.catalogueLoading : action}</button>
      {!!names?.length && <select aria-label={label + ' ' + choice} value="" onChange={event => { if (event.target.value) onSelect(event.target.value); }}>
        <option value="">{choice}</option>
        {names.map(name => <option key={name} value={name}>{name}</option>)}
      </select>}
    </div>
    {names?.length === 0 && <p role="status">{empty}</p>}
    <ErrorBox message={error}/>
  </>;
}

/** 保留原始名称输入。换库、换连接时清除旧表，必须明确选取新范围中的对象。 */
export function SchemaCompareEndpoint({ label, connections, value, disabled, databaseOnly, catalogue, onChange }: Props) {
  const { connectionId, database, table } = value;
  const changeDatabase = (next: string) => {
    if (next !== database) onChange({ connectionId, database: next, table: '' });
  };
  const changeTable = (next: string) => onChange({ connectionId, database, table: next });

  return <fieldset disabled={disabled}>
    <legend>{label}</legend>
    <Field label={text.connection}><select aria-label={label + ' ' + text.connection} value={connectionId} onChange={event => {
      const next = event.target.value;
      if (next !== connectionId) onChange({ connectionId: next, database: connections.find(item => item.id === next)?.database ?? '', table: '' });
    }}>
      <option value="">—</option>
      {connections.map(connection => <option key={connection.id} value={connection.id}>{connection.name}</option>)}
    </select></Field>
    <Field label={text.database}><input type="text" aria-label={label + ' ' + text.database} value={database} onChange={event => changeDatabase(event.target.value)}/></Field>
    {catalogue && <DirectoryPicker key={'database:' + connectionId} label={label} action={text.readDatabases} choice={text.chooseDatabase}
      disabled={!connectionId} empty={text.noDatabases} load={() => catalogue({ connectionId })} onSelect={changeDatabase}/>}
    {!databaseOnly && <>
      <Field label={text.table}><input type="text" aria-label={label + ' ' + text.table} value={table} onChange={event => changeTable(event.target.value)}/></Field>
      {catalogue && <DirectoryPicker key={JSON.stringify(['table', connectionId, database])} label={label} action={text.readTables} choice={text.chooseTable}
        disabled={!connectionId || !database} empty={text.noTables} load={() => catalogue({ connectionId, database })} onSelect={changeTable}/>}
    </>}
  </fieldset>;
}
