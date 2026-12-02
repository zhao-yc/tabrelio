import { useRef, useState } from 'react';
import { postgresStructureCompareZh as text } from '../../shared/postgresStructureCompare';
import { errorMessage, invoke } from '../lib';
import { ErrorBox } from './ui';

export function PostgresStructureScriptExport({ token, disabled }: { token: string; disabled: boolean }) {
  const active = useRef(false);
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState('');

  async function save() {
    if (disabled || active.current) return;
    active.current = true;
    setSaving(true);
    setName('');
    setError('');
    try {
      const result = await invoke('postgres.structureCompare.exportSql', { token });
      if (result.status === 'saved') setName(result.name);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      active.current = false;
      setSaving(false);
    }
  }

  return <>
    <button type="button" disabled={disabled || saving} onClick={() => void save()}>{saving ? text.exportingSql : text.exportSql}</button>
    {name && !disabled && <p role="status">{text.exportedSql(name)}</p>}
    <ErrorBox message={error}/>
  </>;
}
