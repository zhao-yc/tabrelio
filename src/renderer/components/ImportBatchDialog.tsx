import { useEffect, useMemo, useRef, useState } from 'react';
import { importBatchLimit, type ImportBatchChoice, type ImportBatchChoose } from '../../shared/fileImportBatch';
import { excelImportDefaults, excelImportSettingsSchema, excelImportZh, type ExcelImportOptions } from '../../shared/excelTransfer';
import { ExcelBatchSheetFields, ExcelImportSettingsFields } from './ExcelImportFields';
import type { ImportFileInspectOutput, ImportFileReadOptions } from '../../shared/importNewTable';
import type { FileImportResult } from '../../shared/sqlFileImport';
import { fileImportConflictReportSchema, type FileImportConflictReport } from '../../shared/fileImportConflict';
import { cellPreview, errorMessage, invoke, uid } from '../lib';
import { ImportConflictController, initialImportConflictState, type ImportConflictMode, type ImportConflictSource, type ImportConflictState } from '../importConflict';
import { matchImportColumns, type ImportMappingAction } from '../importMapping';
import { ImportConflictFields } from './ImportConflictFields';
import { ImportConflictReport } from './ImportConflictReport';
import { ImportMappingActions } from './ImportMappingActions';
import { ErrorBox, Modal } from './ui';

type ExcelSettings = Omit<ExcelImportOptions, 'sheetId'>;
type Options = ImportFileReadOptions & { format: ImportBatchChoose['format'] };
type ScannedFile = Pick<ImportFileInspectOutput, 'records' | 'source' | 'rows'> & { token: string; name: string; sheetId?: string; sheetName?: string };
type Scan = { files: ScannedFile[]; columns: string[]; targets: string[] };
type Operation = { taskId?: string; cancelled: boolean; cancelling?: Promise<unknown> };

export const importBatchZh = {
  open: '多文件导入',
  title: '向同一张表导入多个文件',
  choose: '选择并扫描多个文件',
  chooseWorkbooks: '选择多个 Excel 工作簿',
  workbookSheet: (index: number, name: string) => `第 ${index + 1} 本工作簿 ${name} 的工作表`,
  preflight: '预检全部文件',
  commit: '确认整批导入',
  mapping: (name: string) => '批次映射 ' + name,
  select: '不导入此列',
  back: '返回导入设置',
  cancel: '取消当前操作',
  close: '完成',
  scanned: (count: number, rows: number) => `已扫描 ${count} 个文件，共 ${rows} 条记录。`,
  checked: (count: number) => `${count} 个文件均通过预检，等待确认提交。`,
  committed: (count: number, rows: number) => `已提交 ${count} 个文件，共 ${rows} 条记录。`,
  failed: '未确认整批提交，请核对回执后再决定是否重新导入。',
  changed: '连接已变化，请关闭后重新打开导入。',
} as const;

/** 批次共用一份映射。扫描与预检逐文件串行，提交仅发送一次原子导入。 */
export function ImportBatchDialog({ target, options, initialExcelSettings, current, onBack, onDone }: {
  target: Omit<ImportBatchChoose, 'format'>; options: Options;
  initialExcelSettings?: ExcelSettings; current(): boolean; onBack(): void; onDone(): void;
}) {
  const [choiceList, setChoiceList] = useState<ImportBatchChoice['files']>([]);
  const [sheetIds, setSheetIds] = useState<Record<string, string>>({});
  const [excelSettings, setExcelSettings] = useState<ExcelSettings>(initialExcelSettings ?? { protocol: excelImportDefaults.protocol, headerRow: 1 });
  const workbook = options.format === 'xlsx';
  const [scan, setScan] = useState<Scan>();
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [verified, setVerified] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState<FileImportResult>();
  const [conflictReport, setConflictReport] = useState<FileImportConflictReport | null>();
  const [conflictState, setConflictState] = useState(initialImportConflictState);
  const [submitted, setSubmitted] = useState(false);
  const selection = useRef<ImportBatchChoice | undefined>(undefined);
  const operation = useRef<Operation | undefined>(undefined);
  const mounted = useRef(false);
  const submittedRef = useRef(false);
  const confirmation = useRef<{ scan: Scan; schema: string; conflict: ImportConflictState } | undefined>(undefined);
  const original = useRef({ target, current });
  const stillCurrent = () => original.current.current() && current() &&
    original.current.target.connectionId === target.connectionId && original.current.target.database === target.database &&
    original.current.target.table === target.table;
  const valid = stillCurrent();
  const currentRef = useRef(stillCurrent); currentRef.current = stillCurrent;
  const conflictSource = useMemo<ImportConflictSource | null>(() => scan ? {
    ...target, identity: uid(), connectionVersion: 0, revision: 0, mapping,
    rows: scan.files.flatMap(file => file.rows),
  } : null, [scan, mapping, target.connectionId, target.database, target.table]);
  const conflictSourceRef = useRef(conflictSource); conflictSourceRef.current = conflictSource;
  const [conflictController] = useState(() => new ImportConflictController({
    current: source => mounted.current && !submittedRef.current && currentRef.current() && conflictSourceRef.current === source,
    read: (source, taskId) => invoke('files.importKeys', { connectionId: source.connectionId, database: source.database, table: source.table, taskId }),
    cancel: taskId => invoke('query.cancel', { taskId }), uid,
  }, setConflictState));
  const release = (choice?: ImportBatchChoice) => {
    if (choice) void invoke('files.releaseImportBatch', { token: choice.token }).catch(() => undefined);
  };

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      conflictController.dispose();
      const active = operation.current;
      if (active?.taskId && !active.cancelling) void invoke('query.cancel', { taskId: active.taskId }).catch(() => undefined);
      release(selection.current);
    };
  }, [conflictController]);

  function begin(): Operation | undefined {
    if (!mounted.current || !stillCurrent() || operation.current || submittedRef.current) return;
    const active = { cancelled: false };
    operation.current = active; setBusy(true); setProgress(''); setError('');
    return active;
  }
  function assertCurrent(active: Operation) {
    if (active.cancelled) throw Error('操作已取消。');
    if (!mounted.current || !stillCurrent() || operation.current !== active) throw Error(importBatchZh.changed);
  }
  async function finish(active: Operation) {
    await active.cancelling;
    if (operation.current !== active) return;
    operation.current = undefined;
    if (mounted.current) { setBusy(false); setProgress(''); }
  }
  function fail(active: Operation, reason: unknown) {
    if (mounted.current && operation.current === active) setError(errorMessage(reason));
  }
  function cancel() {
    const active = operation.current;
    if (!active || active.cancelled) return;
    active.cancelled = true;
    setProgress('正在等待当前任务结束…');
    if (active.taskId) active.cancelling = invoke('query.cancel', { taskId: active.taskId }).catch(reason => fail(active, reason));
  }
  function invalidatePreview() { confirmation.current = undefined; setVerified(false); }
  /** 文件、映射或策略任一变化都使整批预检凭证失效。 */
  function resetConflict() { invalidatePreview(); conflictController.reset(); }
  function changeConflictMode(mode: ImportConflictMode) {
    if (operation.current || !conflictSource || !conflictController.current(conflictSource, conflictState)) return;
    invalidatePreview();
    void conflictController.chooseMode(conflictSource, mode, conflictState);
  }
  function changeConflictKey(key: string) {
    if (operation.current || !conflictSource || !conflictController.current(conflictSource, conflictState)) return;
    invalidatePreview();
    conflictController.chooseKey(conflictSource, key, conflictState);
  }

  const selectedSheets = choiceList.length >= 2 && choiceList.every(file => file.sheets?.some(sheet => sheet.id === sheetIds[file.token]));
  const canScanWorkbooks = selectedSheets && excelImportSettingsSchema.safeParse(excelSettings).success;
  const optionsFor = (sheetId?: string): Options => sheetId ? { ...options, excelOptions: { ...excelSettings, sheetId } } : options;
  function clearScan() { resetConflict(); setScan(undefined); setMapping({}); }
  function editWorkbookOptions(change: () => void) {
    if (operation.current || submittedRef.current || !stillCurrent()) return;
    change(); clearScan(); setError('');
  }

  async function chooseAndScan(pick: boolean) {
    if (!pick && (!workbook || !canScanWorkbooks)) return;
    const active = begin();
    if (!active) return;
    try {
      const choice = pick ? await invoke('files.chooseImportBatch', { ...target, format: options.format }) : selection.current;
      if (!choice) return;
      if (!mounted.current || !stillCurrent() || active.cancelled) { if (pick) release(choice); assertCurrent(active); }
      if (pick) {
        selection.current = choice; setChoiceList(choice.files); setSheetIds({});
      }
      clearScan();
      if (pick && workbook) return;
      const info = await invoke('metadata.table', target);
      assertCurrent(active);
      if (info.objectKind !== 'table' || info.engine.toUpperCase() !== 'INNODB') throw Error('多文件导入只支持 InnoDB 基本表。');
      const targets = info.columns.filter(column => !column.generated).map(column => column.name);
      const files: ScannedFile[] = [];
      let columns: string[] = [];
      let columnSet: Set<string> | undefined;
      for (const [index, file] of choice.files.entries()) {
        assertCurrent(active);
        setProgress(`扫描第 ${index + 1} 个文件，共 ${choice.files.length} 个。`);
        const taskId = uid(); active.taskId = taskId;
        const sheet = workbook ? file.sheets?.find(item => item.id === sheetIds[file.token]) : undefined;
        const { records, columns: names, rows, source } = await invoke('files.inspectImport', {
          ...optionsFor(sheet?.id), fileToken: file.token, taskId, strictEncoding: true, batchToken: choice.token,
        }).catch(reason => { throw Error(`第 ${index + 1} 个文件未通过扫描。${errorMessage(reason)}`); });
        active.taskId = undefined;
        assertCurrent(active);
        if (!records || !names.length) throw Error(`第 ${index + 1} 个文件没有可导入的记录。`);
        if (!columnSet) { columns = names; columnSet = new Set(names); }
        if (names.length !== columns.length || names.some(name => !columnSet!.has(name))) throw Error(`第 ${index + 1} 个文件的源字段与首个文件不一致。`);
        files.push({ token: file.token, name: file.name, records, source, rows: rows.slice(0, 3),
          ...(sheet ? { sheetId: sheet.id, sheetName: sheet.name } : {}) });
      }
      if (!Number.isSafeInteger(files.reduce((total, file) => total + file.records, 0))) throw Error('批次记录总数超过可确认范围。');
      setScan({ files, columns, targets });
      const positional = options.format === 'csv' && options.csvHasHeader === false || options.format === 'txt' && options.txtOptions?.hasHeader === false || workbook && excelSettings.headerRow === 0;
      const writable = new Set(targets);
      setMapping(Object.fromEntries(columns.map(column => [column, !positional && writable.has(column) ? column : ''])));
    } catch (reason) { fail(active, reason); }
    finally { await finish(active); }
  }

  function map(action: ImportMappingAction) {
    if (!scan || operation.current || submittedRef.current || !stillCurrent()) return;
    resetConflict();
    const selected = matchImportColumns(action, scan.columns, scan.targets.map(name => ({ name })));
    setMapping(Object.fromEntries(scan.columns.map((name, index) => [name, selected[index]?.name ?? ''])));
  }
  const selectedMapping = Object.fromEntries(Object.entries(mapping).filter(([, value]) => value));
  const mapped = Object.values(selectedMapping);
  const mappingReady = mapped.length > 0 && new Set(mapped).size === mapped.length;
  const conflictReady = conflictController.canExecute(conflictSource, conflictState);
  const total = scan?.files.reduce((sum, file) => sum + file.records, 0) ?? 0;

  async function preflight() {
    const choice = selection.current;
    if (!scan || !mappingReady || !choice || !conflictReady) return;
    const conflict = conflictController.selection(conflictSource, conflictState);
    const active = begin();
    if (!active) return;
    invalidatePreview();
    let schema: string | undefined;
    try {
      for (const [index, file] of scan.files.entries()) {
        assertCurrent(active);
        setProgress(`预检第 ${index + 1} 个文件，共 ${scan.files.length} 个。`);
        const taskId = uid(); active.taskId = taskId;
        const report = await invoke('files.preflight', {
          ...target, ...optionsFor(file.sheetId), taskId, fileToken: file.token, expectedSource: file.source, batchToken: choice.token, mapping: selectedMapping,
          ...(conflict ? { conflict } : {}),
        });
        active.taskId = undefined;
        assertCurrent(active);
        if (!report.complete || report.issueCount || report.validRecords !== file.records ||
            report.sourceFingerprint !== file.source.sha256 || report.sourceBytes !== file.source.bytes ||
            schema !== undefined && schema !== report.schemaFingerprint) {
          const issue = report.issues[0]?.message;
          throw Error(`第 ${index + 1} 个文件未通过预检。${issue ?? '文件、目标结构或记录数有变化，请重新扫描。'}`);
        }
        schema = report.schemaFingerprint;
      }
      if (!schema) throw Error('未取得目标表结构指纹。');
      confirmation.current = { scan, schema, conflict: conflictState }; setVerified(true);
    } catch (reason) { fail(active, reason); }
    finally { await finish(active); }
  }

  async function commit() {
    const choice = selection.current;
    const checked = confirmation.current;
    if (!scan || !choice || checked?.scan !== scan || checked.conflict !== conflictState || !mappingReady || !conflictReady) return;
    const conflict = conflictController.selection(conflictSource, conflictState);
    const active = begin();
    if (!active) return;
    invalidatePreview(); submittedRef.current = true; setSubmitted(true);
    const taskId = uid(); active.taskId = taskId;
    setProgress('正在写入同一事务，等待数据库确认…');
    try {
      const receipt = await invoke('files.import', {
        ...target, ...optionsFor(scan.files[0].sheetId), taskId, fileToken: scan.files[0].token,
        mapping: selectedMapping, transactionMode: 'atomic',
        ...(conflict ? { conflict } : {}),
        batch: { token: choice.token, schemaFingerprint: checked.schema, sources: scan.files.map(file => ({
          fileToken: file.token, expectedSource: file.source, records: file.records, ...(file.sheetId ? { sheetId: file.sheetId } : {}),
        })) },
      });
      if (mounted.current && conflict) {
        const parsed = fileImportConflictReportSchema.safeParse(receipt.conflicts);
        // 单事务回执必须覆盖本批预检总数，失败时也不能宣称部分提交。
        setConflictReport(parsed.success && parsed.data.taskId === taskId && parsed.data.mode === conflict.mode &&
          (parsed.data.termination === 'completed' ? parsed.data.readRecords === total : Object.values(parsed.data.committed).every(count => count === 0))
          ? parsed.data : null);
      } else if (mounted.current) setResult(receipt);
    } catch (reason) {
      if (mounted.current && conflict) setConflictReport(null);
      fail(active, Error(importBatchZh.failed + ' ' + errorMessage(reason)));
    }
    finally { await finish(active); }
  }

  function close() {
    if (operation.current) return;
    if (submittedRef.current) onDone(); else onBack();
  }
  return <Modal title={importBatchZh.title} wide onClose={close}>
    <div className="modal-content" aria-busy={busy}>
      <p>{target.database}.{target.table} · {options.format.toUpperCase()} · {options.encoding.toUpperCase()}</p>
      <p className="muted">一次选择 2 至 {importBatchLimit} 个文件，{workbook ? '逐本选择工作表，共用行范围、文本协议和字段映射。' : '共用前一步的编码、格式选项和本页字段映射。'}全部文件使用同一个事务。</p>
      {!submitted && <button type="button" disabled={!valid || busy} onClick={() => void chooseAndScan(true)}>{workbook ? importBatchZh.chooseWorkbooks : importBatchZh.choose}</button>}
      {workbook && selection.current && <><div className="form-grid">
        <ExcelBatchSheetFields batch={selection.current} selected={sheetIds} disabled={!valid || busy || submitted}
          labelFor={importBatchZh.workbookSheet} onSelect={(fileToken, sheetId) => editWorkbookOptions(() => setSheetIds({ ...sheetIds, [fileToken]: sheetId }))}/>
        <ExcelImportSettingsFields options={excelSettings} disabled={!valid || busy || submitted}
          onChange={settings => editWorkbookOptions(() => setExcelSettings(settings))}/>
      </div>
        {!submitted && <button type="button" disabled={!valid || busy || !canScanWorkbooks} onClick={() => void chooseAndScan(false)}>{excelImportZh.inspect}</button>}
      </>}
      {!workbook && !scan && choiceList.length > 0 && <ol>{choiceList.map(file => <li key={file.token}>{file.name}</li>)}</ol>}
      {scan && <>
        <p>{importBatchZh.scanned(scan.files.length, total)}</p>
        <ol>{scan.files.map(file => <li key={file.token}>
          <details><summary>{file.name}{file.sheetName ? ' · ' + file.sheetName : ''} · {file.records} 条</summary>
            <table><thead><tr>{scan.columns.slice(0, 12).map(name => <th key={name}>{name}</th>)}</tr></thead>
              <tbody>{file.rows.map((row, index) => <tr key={index}>{scan.columns.slice(0, 12).map(name =>
                <td key={name}>{cellPreview(Object.hasOwn(row, name) ? row[name] : undefined, 100)}</td>)}</tr>)}</tbody></table>
          </details>
        </li>)}</ol>
        <h3>共用字段映射</h3>
        <ImportMappingActions disabled={!valid || busy || submitted} onAction={map}/>
        <div className="mapping-grid">{scan.columns.map(name => <label className="mapping-row" key={name}>
          <span className="truncate">{name || '空字段名'}</span>
          <select aria-label={importBatchZh.mapping(name)} value={mapping[name] ?? ''} disabled={!valid || busy || submitted}
            onChange={event => { if (!operation.current && !submittedRef.current && stillCurrent()) {
              resetConflict(); setMapping({ ...mapping, [name]: event.target.value });
            } }}>
            <option value="">{importBatchZh.select}</option>
            {scan.targets.map(value => <option value={value} key={value} disabled={value !== mapping[name] && mapped.includes(value)}>{value}</option>)}
          </select>
        </label>)}</div>
        <ImportConflictFields state={conflictState} source={conflictSource} busy={!valid || busy || submitted}
          onMode={changeConflictMode} onKey={changeConflictKey} onRefresh={() => changeConflictMode(conflictState.mode)}/>
        {!submitted && <button type="button" disabled={!valid || busy || !mappingReady || !conflictReady} onClick={() => void preflight()}>{importBatchZh.preflight}</button>}
        {verified && <p role="status">{importBatchZh.checked(scan.files.length)}</p>}
        {conflictReport !== undefined && <ImportConflictReport report={conflictReport}/>}
        {result && (result.rows === total ? <p className="success-box" role="status">{importBatchZh.committed(scan.files.length, total)}</p>
          : <p className="error-box">{importBatchZh.failed}</p>)}
      </>}
      {progress && <p role="status">{progress}</p>}
      <ErrorBox message={error || (!valid ? importBatchZh.changed : '')}/>
      {result?.errors.map((detail, index) => <p key={index}>{detail}</p>)}
    </div>
    <footer className="modal-footer">
      <button type="button" disabled={busy} onClick={close}>{submitted ? importBatchZh.close : importBatchZh.back}</button>
      <span className="grow"/>
      {busy && <button type="button" disabled={operation.current?.cancelled} onClick={cancel}>{importBatchZh.cancel}</button>}
      {!submitted && <button type="button" className="primary" disabled={!valid || busy || !verified || !conflictReady} onClick={() => void commit()}>{importBatchZh.commit}</button>}
    </footer>
  </Modal>;
}
