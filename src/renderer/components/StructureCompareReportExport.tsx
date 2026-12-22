import { useRef, useState } from 'react';
import { structureCompareBatchReportFormat, structureCompareReportFormat, structureCompareReportZh as text,
  type StructureCompareBatchReport, type StructureCompareReportDocument } from '../../shared/structureCompareReport';
import { structureBrowserZh } from '../locales/structureReportBrowser.zh-CN';
import { errorMessage, invoke } from '../lib';
import { ErrorBox } from './ui';

/** 文件路径只从主进程的保存对话框取得。取消时不显示成功，也不改变窗口的选择。 */
export function useStructureReportSave() {
  const active = useRef(false);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');

  function clear() { setStatus(''); setError(''); }
  async function save(capture: () => StructureCompareReportDocument) {
    if (active.current) return;
    active.current = true;
    setSaving(true); clear();
    try {
      const report = capture();
      const file = await invoke('structureCompare.report.save', { report });
      if (file) setStatus(report.format === structureCompareBatchReportFormat ? text.batchSaved(report.comparisons.length) :
        report.format === structureCompareReportFormat ? text.saved(report.differences.length) :
        text.extractSaved(report.objects.length, report.objects.reduce((n, item) => n + item.differences.length, 0)));
    } catch (reason) { setError(errorMessage(reason)); }
    finally { active.current = false; setSaving(false); }
  }
  return { active, saving, status, error, save, clear, setError };
}

export function StructureCompareReportExport({ capture, disabled, batch = false, browse }: {
  capture(): StructureCompareReportDocument; disabled: boolean; batch?: boolean;
  browse?(report: StructureCompareBatchReport, opener: HTMLButtonElement): void;
}) {
  const { active, saving, status, error, save, clear, setError } = useStructureReportSave();
  function open(opener: HTMLButtonElement) {
    if (disabled || active.current) return;
    clear();
    try {
      const report = capture();
      if (report.format === structureCompareBatchReportFormat) browse?.(report, opener);
    } catch (reason) { setError(errorMessage(reason)); }
  }
  return <>
    {batch && browse && <button type="button" disabled={disabled || saving} onClick={event => open(event.currentTarget)}>{structureBrowserZh.open}</button>}
    <button type="button" disabled={disabled || saving} onClick={() => { if (!disabled) void save(capture); }}>{saving ? text.saving : batch ? text.batchSave : text.save}</button>
    {status && <p role="status">{status}</p>}
    <ErrorBox message={error}/>
  </>;
}
