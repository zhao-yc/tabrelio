import { useRef, useState } from 'react';
import { structureScriptExportZh, type StructureScriptExportResult } from '../../shared/structureScriptExport';
import { errorMessage } from '../lib';
import { ErrorBox } from './ui';

export function StructureScriptExport({ save, disabled, text = structureScriptExportZh }: {
  save(): Promise<StructureScriptExportResult>; disabled: boolean; text?: typeof structureScriptExportZh;
}) {
  const active = useRef(false);
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState('');

  async function exportSql() {
    if (disabled || active.current) return;
    active.current = true;
    setSaving(true);
    setName('');
    setError('');
    try {
      const result = await save();
      if (result.status === 'saved') setName(result.name);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      active.current = false;
      setSaving(false);
    }
  }

  return <>
    <button type="button" disabled={disabled || saving} onClick={() => void exportSql()}>{saving ? text.exportingSql : text.exportSql}</button>
    {name && !disabled && <p role="status">{text.exportedSql(name)}</p>}
    <ErrorBox message={error}/>
  </>;
}
