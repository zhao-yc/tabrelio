import { useRef, useState } from 'react';
import { structureCompareReportZh as text, type StructureCompareReport } from '../../shared/structureCompareReport';
import { errorMessage, invoke } from '../lib';
import { ErrorBox } from './ui';

export function StructureCompareReportExport({ capture, disabled }: { capture(): StructureCompareReport; disabled: boolean }) {
  const active = useRef(false);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');

  async function save() {
    if (disabled || active.current) return;
    active.current = true;
    setSaving(true); setStatus(''); setError('');
    try {
      const report = capture();
      const file = await invoke('structureCompare.report.save', { report });
      if (file) setStatus(text.saved(report.differences.length));
    } catch (reason) { setError(errorMessage(reason)); }
    finally { active.current = false; setSaving(false); }
  }

  return <>
    <button type="button" disabled={disabled || saving} onClick={() => void save()}>{saving ? text.saving : text.save}</button>
    {status && <p role="status">{status}</p>}
    <ErrorBox message={error}/>
  </>;
}
