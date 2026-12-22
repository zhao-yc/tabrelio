import type { ImportBatchChoice } from '../../shared/fileImportBatch';
import { ImportRecordRangeFields, importRangeAfterHeaderChange } from './ImportRecordRangeFields';
import type { ImportRecordRange } from '../../shared/importRecordRange';
import { excelImportDefaults, excelImportOptionsSchema, excelImportSettingsSchema, excelImportZh } from '../../shared/excelTransfer';
import { ExcelBatchSheetFields, ExcelImportFields, ExcelImportSettingsFields } from './ExcelImportFields';
import type { FileChoice } from '../../shared/contracts';
import { useEffect, useRef, useState } from 'react';
import type { CsvExportDelimiter } from '../../shared/csvExport';
import type { ImportFileReadOptions } from '../../shared/importNewTable';
import { txtImportDefaults, txtImportOptionsSchema, txtImportZh, type TxtImportOptions } from '../../shared/txtImport';
import { TxtImportFields } from './TxtImportFields';
import { isPostgresImportUpdateColumn, isPostgresSqlExportColumn, type PostgresImportConflict, type PostgresTableImportChoice, type PostgresTablePage, type PostgresTableTarget } from '../../shared/postgresTable';
import { errorMessage, invoke } from '../lib';
import { postgresTableImportZh as text, sqlitePostgresImportZh as sqliteText } from '../locales/postgresTableImport.zh-CN';
import { fileImportConflictZh as conflictText } from '../locales/fileImportConflict.zh-CN';
import { csvImportHeaderZh } from '../locales/csvImportHeader.zh-CN';
import { xmlImportOptionsSchema, xmlImportZh, type RecordImportFormat, type XmlImportOptions } from '../../shared/xmlImport';
import { importNewTableZh as newTableText } from '../locales/importNewTable.zh-CN';
import { dataCompareBatchZh as compareText } from '../locales/dataCompareBatch.zh-CN';
import { committedTransferReview, existingTransferReview, type SqliteTransferReview } from '../sqliteTransferReview';
import { acquireWorkspaceBusy, useWorkspace } from '../store';
import { sqliteOutboundTransferConfigurationSchema, type SqliteOutboundTransferConfiguration } from '../../shared/sqliteOutboundTransferProfiles';
import { SqliteOutboundTransferProfiles } from './SqliteOutboundTransferProfiles';
import { CsvExportDelimiterField } from './CsvExportDelimiter';
import { XmlDocumentImportFields } from './XmlDocumentImportFields';
import { ErrorBox, Field, Modal, Spinner } from './ui';
import { matchImportColumns } from '../importMapping';
import { ImportMappingActions } from './ImportMappingActions';
import { importPresetConfigurationSchema, resolveImportPresetMapping, type ImportPresetConfiguration, type StoredImportPresetConfiguration } from '../../shared/importPresets';
import { ImportPresets } from './ImportPresets';
import { importPresetsZh as presetsText } from '../locales/importPresets.zh-CN';
import { csvRangeInvalid, csvRangeOption, validCsvRange, type CsvImportProtocol } from '../../shared/csvImport';

function supportsPreset(configuration: StoredImportPresetConfiguration): configuration is ImportPresetConfiguration {
  return 'mapping' in configuration;
}

/** 显示原文件的样本和列映射，只在用户确认后申请一次性导入。 */
export function PostgresTableImportDialog({ target, page, initialSource, isCurrent, onClose, onOutcome }: {
  target: PostgresTableTarget; page: PostgresTablePage; isCurrent(): boolean; onClose(): void;
  initialSource?: { file: PostgresTableImportChoice; mapping: Record<string, string>; format: RecordImportFormat; xmlOptions?: XmlImportOptions;
    sqliteSnapshot?: true; conflict?: PostgresImportConflict;
    transferSource?: { source: SqliteOutboundTransferConfiguration['source']; version: number; targetVersion: number } };
  onOutcome(message: string, committed: boolean, review?: SqliteTransferReview): void;
}) {
  const [format, setFormat] = useState<RecordImportFormat>(initialSource?.format ?? 'csv');
  const [xmlOptions, setXmlOptions] = useState<XmlImportOptions>(initialSource?.xmlOptions ?? { rowTag: 'RECORD', attributes: true, binaryBase64: false });
  const [delimiter, setDelimiter] = useState<CsvExportDelimiter>(',');
  const [hasHeader, setHasHeader] = useState(true);
  const [csvRowRange, setCsvRowRange] = useState<ImportRecordRange>();
  const [csvProtocol, setCsvProtocol] = useState<CsvImportProtocol>('postgres-native');
  const [encoding, setEncoding] = useState<ImportFileReadOptions['encoding']>('utf8');
  const [txtOptions, setTxtOptions] = useState<TxtImportOptions>(txtImportDefaults);
  const [workbook, setWorkbook] = useState<FileChoice | null>(null);
  const [workbooks, setWorkbooks] = useState<ImportBatchChoice>();
  const [sheetIds, setSheetIds] = useState<Record<string, string>>({});
  const [excelOptions, setExcelOptions] = useState(excelImportDefaults);
  const { sheetId: _sheetId, ...excelSettings } = excelOptions;
  const validWorkbook = format !== 'xlsx' || (workbooks
    ? excelImportSettingsSchema.safeParse(excelSettings).success &&
      workbooks.files.every(file => file.sheets?.some(sheet => sheet.id === sheetIds[file.token]))
    : !!workbook && excelImportOptionsSchema.safeParse(excelOptions).success);
  useEffect(() => {
    if (!workbooks) return;
    return () => { void invoke('files.releaseImportBatch', { token: workbooks.token }).catch(() => undefined); };
  }, [workbooks?.token]);
  const [file, setFile] = useState<PostgresTableImportChoice | null>(initialSource?.file ?? null);
  const [reviewAfter, setReviewAfter] = useState(false);
  const transferSource = initialSource?.transferSource;
  const sourceVersion = useWorkspace(state => state.connectionVersions[transferSource?.source.connectionId ?? ''] ?? 0);
  const candidates = page.columns.filter(isPostgresSqlExportColumn);
  const [mapping, setMapping] = useState<string[]>(() => initialSource?.file.header.map(name =>
    candidates.find(column => column.name === initialSource.mapping[name])?.key ?? '') ?? []);
  const [mode, setMode] = useState<'insert' | PostgresImportConflict['mode']>(initialSource?.conflict?.mode ?? 'insert');
  const [keyId, setKeyId] = useState(initialSource?.conflict?.keyId ?? '');
  const [choosing, setChoosing] = useState(false), [taskId, setTaskId] = useState<string>();
  const [checkId, setCheckId] = useState<string>();
  const [checkStatus, setCheckStatus] = useState<'checked' | 'cancelled' | 'failed'>();
  const checking = useRef<string>(undefined);
  useEffect(() => () => {
    const id = checking.current;
    checking.current = undefined;
    if (id) void invoke('query.cancel', { taskId: id }).catch(() => undefined);
  }, []);
  const [cancelling, setCancelling] = useState(false), [error, setError] = useState('');
  const [pendingPreset, setPendingPreset] = useState<ImportPresetConfiguration>();
  const [presetNotice, setPresetNotice] = useState('');
  const [presetBusy, setPresetBusy] = useState(false);
  const presetOperation = useRef(false);
  const occupied = useRef(false), cancelRequested = useRef(false);
  const locked = choosing || !!taskId || !!checkId || presetBusy;
  const recordCsv = format === 'csv' && csvProtocol === 'tabrelio';
  const records = !!initialSource || format !== 'csv' || recordCsv;
  const canCheck = !!file && !file.files && !records && checkStatus !== 'failed' && checkStatus !== 'checked';
  const selectedKeys = mapping.filter(Boolean);
  const mapped = !!file && mapping.length === file.header.length && selectedKeys.length > 0 &&
    new Set(selectedKeys).size === selectedKeys.length && (records || selectedKeys.length === mapping.length);
  const key = file?.conflictKeys?.find(value => value.id === keyId);
  const conflictError = mode === 'insert' ? '' : !key ? conflictText.noKey :
    key.columns.some(column => !selectedKeys.includes(column)) ? conflictText.unmapped :
      mode !== 'skip-existing' && !candidates.some(column => selectedKeys.includes(column.key) && isPostgresImportUpdateColumn(column, key)) ? conflictText.noUpdate : '';
  const validXml = format !== 'xml' || xmlImportOptionsSchema.safeParse(xmlOptions).success;
  const validCsv = format !== 'csv' || validCsvRange({ csvHasHeader: hasHeader, ...csvRangeOption(csvRowRange) });
  const validTxt = format !== 'txt' || txtImportOptionsSchema.safeParse(txtOptions).success;
  const previewHeaders = file?.header.slice(0, file.sample[0]?.length ?? 0) ?? [];

  /** 文件解释变化后，旧样本、令牌和映射须一起撤下。 */
  function resetSource() {
    setFile(null); setCheckStatus(undefined); changeMapping([]); setError('');
  }

  function editSource() {
    setPendingPreset(undefined); resetSource();
  }

  /** 套用只恢复草稿，必须由用户重新选择文件并由当前表页能力复核。 */
  function applyPreset(value: StoredImportPresetConfiguration): boolean {
    if (occupied.current || presetOperation.current || !isCurrent() || !supportsPreset(value)) return false;
    setFormat(value.format); setEncoding(value.encoding);
    // 旧 UTF-8 配置沿用原生读取；旧非 UTF-8 配置来自 tabrelio 文本入口。
    setCsvProtocol(value.csvProtocol ?? (value.format === 'csv' && value.encoding !== 'utf8' ? 'tabrelio' : 'postgres-native'));
    setDelimiter(value.csvDelimiter ?? ','); setHasHeader(value.csvHasHeader ?? true); setCsvRowRange(value.csvRowRange);
    if (value.xmlOptions) setXmlOptions(value.xmlOptions);
    if (value.txtOptions) setTxtOptions(value.txtOptions);
    setWorkbook(null); setWorkbooks(undefined); setSheetIds({}); setExcelOptions({ ...excelImportDefaults, ...value.excelOptions });
    setPendingPreset(value); resetSource();
    setPresetNotice(value.format === 'xlsx' ? presetsText.chooseNewSheet : presetsText.chooseNewFile);
    return true;
  }

  function capturePreset(): ImportPresetConfiguration {
    if (!file || !mapped || !isCurrent()) throw Error(presetsText.unavailable);
    const names = new Map(candidates.map(column => [column.key, column.name]));
    if (mapping.some(key => key && !names.has(key))) throw Error(presetsText.incompatible);
    const { sheetId: _sheetId, ...workbookOptions } = excelOptions;
    return importPresetConfigurationSchema.parse({
      format, encoding: format === 'txt' || format === 'json' || recordCsv ? encoding : 'utf8', columns: file.header,
      mapping: Object.fromEntries(file.header.map((name, index) => [name, names.get(mapping[index]) ?? ''])),
      ...(format === 'csv' ? { csvDelimiter: delimiter, csvHasHeader: hasHeader, ...csvRangeOption(csvRowRange), csvProtocol } : {}),
      ...(format === 'xml' ? { xmlOptions } : {}),
      ...(format === 'txt' ? { txtOptions } : {}),
      ...(format === 'xlsx' ? { excelOptions: workbookOptions } : {}),
    });
  }

  function presetActivity(delta: 1 | -1) {
    if (delta === 1 && (occupied.current || presetOperation.current || !isCurrent())) throw Error(presetsText.unavailable);
    presetOperation.current = delta === 1; setPresetBusy(delta === 1);
  }

  /** 更换映射后撤下原策略，按键写入需要用户基于新映射重新选择。 */
  function changeMapping(next: string[]) {
    setMapping(next); setMode('insert'); setKeyId(''); setPresetNotice('');
  }

  async function chooseWorkbook(batch = false) {
    if (initialSource || occupied.current || presetOperation.current || format !== 'xlsx') return;
    occupied.current = true; setChoosing(true);
    try {
      if (!isCurrent()) throw Error(text.stale);
      if (batch) {
        const { connectionId, database, table } = target;
        const selected = await invoke('files.chooseImportBatch', { connectionId, database, table, format: 'xlsx' });
        if (!isCurrent()) {
          if (selected) void invoke('files.releaseImportBatch', { token: selected.token }).catch(() => undefined);
          throw Error(text.stale);
        }
        if (!selected) return;
        setWorkbook(null); setWorkbooks(selected); setSheetIds({});
      } else {
        const selected = await invoke('files.choose', { purpose: 'import', format: 'xlsx' });
        if (!isCurrent()) throw Error(text.stale);
        if (!selected) return;
        setWorkbook(selected); setWorkbooks(undefined); setSheetIds({});
      }
      setExcelOptions({ ...excelImportDefaults, ...pendingPreset?.excelOptions }); resetSource();
      if (pendingPreset) setPresetNotice(presetsText.chooseNewSheet);
    } catch (reason) { setError(errorMessage(reason)); }
    finally { occupied.current = false; setChoosing(false); }
  }

  /** 预填准确同名字段，余下字段留给用户映射。 */
  async function choose(batch = false) {
    if (initialSource || occupied.current || presetOperation.current || !page.exportToken || !validCsv || !validXml || !validTxt || !validWorkbook ||
        batch && format === 'xlsx') return;
    occupied.current = true;
    setChoosing(true); resetSource();
    if (pendingPreset) setPresetNotice(format === 'xlsx' ? presetsText.chooseNewSheet : presetsText.chooseNewFile);
    try {
      if (!isCurrent()) throw Error(text.stale);
      const selection = format === 'xml' ? { format, xmlOptions } : format === 'txt' ? { format, encoding, txtOptions } : format === 'json' ? { format, encoding } :
        format === 'xlsx' ? workbooks ? { format, excelOptions: excelSettings, workbookBatch: {
          token: workbooks.token, sheets: workbooks.files.map(file => ({ fileToken: file.token, sheetId: sheetIds[file.token] })),
        } } : { format, excelOptions, workbookToken: workbook!.token } :
        recordCsv ? { format, encoding, csvDelimiter: delimiter, csvHasHeader: hasHeader, ...csvRangeOption(csvRowRange) } :
        { csvDelimiter: delimiter, csvHasHeader: hasHeader, ...csvRangeOption(csvRowRange) };
      const selected = await invoke('postgres.table.importChoose', { ...target, pageToken: page.exportToken, ...selection,
        ...(batch ? { batch: true as const } : {}) });
      if (!isCurrent()) throw Error(text.stale);
      if (!selected) return;
      if (pendingPreset) {
        const targets = new Map(candidates.map(column => [column.name, column.key]));
        const resolved = resolveImportPresetMapping(pendingPreset, selected.header, new Set(targets.keys()));
        if (!resolved || !records && resolved.some(name => !name)) throw Error(presetsText.incompatible);
        setMapping(resolved.map(name => targets.get(name) ?? ''));
        setPresetNotice(presetsText.applied);
      } else {
        const positional = format === 'csv' && !hasHeader || format === 'xlsx' && !!workbooks && excelSettings.headerRow === 0;
        setMapping(matchImportColumns(positional ? 'clear' : 'name', selected.header, candidates).map(column => column?.key ?? ''));
      }
      setFile(selected);
    } catch (reason) { setError(errorMessage(reason)); }
    finally { occupied.current = false; setChoosing(false); }
  }

  /** 只检查已选文件，成功时保留原映射与写入策略，失败后需要重新选文件。 */
  async function checkSource() {
    if (!file || !canCheck || occupied.current || presetOperation.current || !page.exportToken) return;
    if (!isCurrent()) { setError(text.stale); return; }
    const id = crypto.randomUUID();
    let lease: ReturnType<typeof acquireWorkspaceBusy>;
    try { lease = acquireWorkspaceBusy(target.tabId); }
    catch (reason) { setError(errorMessage(reason)); return; }
    occupied.current = true;
    cancelRequested.current = false;
    checking.current = id;
    setCheckId(id);
    setCheckStatus(undefined);
    setError('');
    try {
      const result = await invoke('postgres.table.importCheck', { ...target, pageToken: page.exportToken, fileToken: file.token, taskId: id });
      if (checking.current !== id) return;
      if (!isCurrent()) throw Error(text.stale);
      if (result.state === 'checked') setFile({ ...file, records: result.records });
      setCheckStatus(result.state);
    } catch (reason) {
      if (checking.current !== id) return;
      setCheckStatus('failed');
      setError(errorMessage(reason));
    } finally {
      occupied.current = false;
      lease.release();
      if (checking.current === id) {
        checking.current = undefined;
        setCheckId(undefined);
        setCancelling(false);
      }
    }
  }

  /** 提交期间保护标签，结束后由表页接管回执和刷新。 */
  async function start() {
    if (occupied.current || presetOperation.current || checkStatus === 'failed' || !file || !page.exportToken || !mapped || conflictError) return;
    if (!isCurrent()) { setError(text.stale); return; }
    const id = crypto.randomUUID(), lease = acquireWorkspaceBusy(target.tabId);
    occupied.current = true; cancelRequested.current = false;
    setTaskId(id); setError('');
    let message: string, committed = false;
    let review: SqliteTransferReview | undefined;
    try {
      const selection = records ? { format: initialSource?.sqliteSnapshot ? 'sqlite' as const : format, columns: mapping.map(key => key || null) } : { columns: mapping };
      const conflict = mode === 'insert' || !key ? undefined : { mode, keyId: key.id };
      const outcome = await invoke('postgres.table.import', { ...target, pageToken: page.exportToken, fileToken: file.token, taskId: id, ...selection,
        ...(conflict ? { conflict } : {}) });
      committed = outcome.outcome === 'committed';
      message = outcome.message;
      if (committed && reviewAfter && reviewDraft && !cancelRequested.current && !outcome.cancelled && isCurrent()) {
        review = committedTransferReview(reviewDraft, outcome.affected, outcome.conflictCounts);
        if (!review) message += ' ' + compareText.transferChanged;
      }
    } catch (reason) { message = text.unknown + ' ' + errorMessage(reason); }
    finally { occupied.current = false; lease.release(); }
    if (review) onOutcome(message, committed, review);
    else onOutcome(message, committed);
  }

  /** 取消只请求一次，仍由正在运行的事务给出最终回执。 */
  async function cancel() {
    const id = checkId ?? taskId;
    if (!id || cancelRequested.current) return;
    cancelRequested.current = true; setCancelling(true);
    try { await invoke('query.cancel', { taskId: id }); }
    catch (reason) { setError(errorMessage(reason)); }
  }

  let canSavePreset = false;
  if (!initialSource && mapped) { try { capturePreset(); canSavePreset = true; } catch { /* 不完整或超限的映射仍可按当前流程单次导入。 */ } }
  let transferOptions: SqliteOutboundTransferConfiguration | undefined;
  if (transferSource && sourceVersion === transferSource.version && mapped && file && !conflictError) {
    const columns = new Map(candidates.map(column => [column.key, column.name]));
    const { connectionId, database, table } = target;
    const configuration = sqliteOutboundTransferConfigurationSchema.safeParse({ dialect: 'postgresql', source: transferSource.source,
      target: { connectionId, database, table }, mapping: file.header.flatMap((source, index) => {
        const target = columns.get(mapping[index]);
        return target ? [{ source, target }] : [];
      }), ...(mode !== 'insert' && key ? { conflict: { mode, key: { name: key.name,
        columns: key.columns.map(column => columns.get(column) ?? '') } } } : {}) });
    if (configuration.success) transferOptions = configuration.data;
  }
  // 预览后还可调整目标列和冲突策略，核对必须使用本次确认时的完整配置。
  const reviewDraft = transferOptions && transferSource && file?.records !== undefined
    ? existingTransferReview(transferOptions, file.records, { sqlite: transferSource.version, network: transferSource.targetVersion }, page.primaryKey)
    : undefined;
  const nativeCsv = format === 'csv' && !recordCsv;
  const encodingField = <Field label={text.encoding}><select aria-label={text.encoding} value={nativeCsv ? 'utf8' : encoding}
    disabled={locked || nativeCsv} onChange={event => { setEncoding(event.target.value as typeof encoding); editSource(); }}>
    <option value="utf8">UTF-8</option><option value="utf16le">UTF-16 LE</option><option value="gb18030">GB18030</option>
  </select></Field>;
  return <Modal title={initialSource?.sqliteSnapshot ? sqliteText.title : text.title} onClose={() => { if (!occupied.current && !presetOperation.current) onClose(); }}>
    <div className="modal-content pg-table-export">
      {transferSource && <SqliteOutboundTransferProfiles options={transferOptions} disabled={locked || !isCurrent()}/>}
      <p><strong>{target.table}</strong> · {target.database}</p>
      {!initialSource?.sqliteSnapshot && <p>{mode === 'insert' ? text.note : text.conflictNote}</p>}
      {(!['txt', 'xlsx'].includes(format) || initialSource) && <p>{initialSource?.sqliteSnapshot ? sqliteText.note : format === 'xml' ? xmlOptions.documentResult === undefined ? xmlImportZh.hint : xmlImportZh.documentHint : format === 'json' ? text.jsonNote : format === 'txt' ? txtImportZh.hint : format === 'xlsx' ? excelImportZh.hint : initialSource ? newTableText.postgresCsv : recordCsv ? text.tabrelioCsvNote : text.nullNote}</p>}
      {!initialSource && <><Field label={text.format}><select aria-label={text.format} value={format} disabled={locked} onChange={event => {
        setFormat(event.target.value as typeof format); setWorkbook(null); setWorkbooks(undefined); setSheetIds({}); setExcelOptions(excelImportDefaults); editSource();
      }}><option value="csv">CSV</option><option value="json">JSON</option><option value="txt">{txtImportZh.format}</option><option value="xlsx">{excelImportZh.format}</option><option value="xml">XML</option></select></Field>
      <div className="pg-table-controls">
        {format === 'xml' ? <>
          <XmlDocumentImportFields options={xmlOptions} disabled={locked} onChange={options => { setXmlOptions(options); editSource(); }}/>
          {xmlOptions.documentResult === undefined && <>
          <Field label={xmlImportZh.rowTag}><input aria-label={xmlImportZh.rowTag} value={xmlOptions.rowTag} maxLength={256} disabled={locked}
            onChange={event => { setXmlOptions({ ...xmlOptions, rowTag: event.target.value }); editSource(); }}/></Field>
          <label className="check"><input type="checkbox" checked={xmlOptions.attributes} disabled={locked}
            onChange={event => { setXmlOptions({ ...xmlOptions, attributes: event.target.checked }); editSource(); }}/> {xmlImportZh.attributes}</label>
          <label className="check"><input type="checkbox" checked={xmlOptions.binaryBase64} disabled={locked}
            onChange={event => { setXmlOptions({ ...xmlOptions, binaryBase64: event.target.checked }); editSource(); }}/> {xmlImportZh.binary}</label>
          </>}
        </> : format === 'json' || format === 'txt' ? encodingField : format === 'xlsx' ? <>
          <button disabled={locked} onClick={() => void chooseWorkbook()}>{workbook?.name ?? excelImportZh.workbook}</button>
          <button disabled={locked} onClick={() => void chooseWorkbook(true)}>{text.chooseWorkbooks}</button>
        </> : <>
        <Field label={text.csvProtocol}><select aria-label={text.csvProtocol} value={csvProtocol} disabled={locked}
          onChange={event => { setCsvProtocol(event.target.value as CsvImportProtocol); editSource(); }}>
          <option value="postgres-native">{text.nativeCsv}</option><option value="tabrelio">{text.tabrelioCsv}</option>
        </select></Field>
        {encodingField}
        <CsvExportDelimiterField value={delimiter} disabled={locked} label={text.delimiter} hint={text.delimiterHint} onChange={value => {
          setDelimiter(value); editSource();
        }}/>
        <label className="check" title={hasHeader ? csvImportHeaderZh.hasHeaderHint : csvImportHeaderZh.noHeaderHint}>
          <input type="checkbox" checked={hasHeader} disabled={locked} onChange={event => {
            setHasHeader(event.target.checked); setCsvRowRange(importRangeAfterHeaderChange(event.target.checked, csvRowRange)); editSource();
          }}/> {csvImportHeaderZh.label}
        </label>
        </>}
        {format !== 'xlsx' && <button disabled={locked || !validCsv || !validXml || !validTxt} onClick={() => void choose()}>{format === 'xml' ? text.chooseXml : format === 'json' ? text.chooseJson : format === 'txt' ? text.chooseTxt : text.choose}</button>}
        {format !== 'xlsx' && <button disabled={locked || !validCsv || !validXml || !validTxt}
          onClick={() => void choose(true)}>{text.chooseBatch}</button>}
      </div>
      {format === 'xlsx' && <><div className="form-grid">{workbooks ? <>
        <ExcelBatchSheetFields batch={workbooks} selected={sheetIds} disabled={locked} labelFor={text.workbookSheet}
          onSelect={(fileToken, sheetId) => {
            setSheetIds({ ...sheetIds, [fileToken]: sheetId }); resetSource();
            if (pendingPreset) setPresetNotice(presetsText.chooseNewSheet);
          }}/>
        <ExcelImportSettingsFields options={excelSettings} disabled={locked} onChange={settings => {
          setExcelOptions({ sheetId: '', ...settings }); editSource();
        }}/>
      </> : <ExcelImportFields fileToken={workbook?.token} options={excelOptions} disabled={locked} onChange={options => {
        setExcelOptions(options);
        if (options.sheetId !== excelOptions.sheetId) {
          resetSource();
          if (pendingPreset) setPresetNotice(presetsText.chooseNewSheet);
        } else editSource();
      }}/>}</div>
        <button disabled={locked || !validWorkbook} onClick={() => void choose()}>{excelImportZh.inspect}</button></>}
      {format === 'txt' && <div className="form-grid"><TxtImportFields options={txtOptions} disabled={locked} onChange={options => { setTxtOptions(options); editSource(); }}/></div>}
      {format === 'csv' && <div className="form-grid">
        <ImportRecordRangeFields hasHeader={hasHeader} range={csvRowRange} disabled={locked}
          onChange={value => { setCsvRowRange(value); editSource(); }}/>
      </div>}
      {!validCsv && <ErrorBox message={csvRangeInvalid}/>}
      {!validTxt && <ErrorBox message={txtImportZh.invalid}/>}
      {!validXml && <ErrorBox message={xmlImportZh.invalid}/>}</>}
      {!initialSource && <details><summary>{presetsText.title}</summary><ImportPresets source={JSON.stringify([page.exportToken, format, file?.token, mapping, pendingPreset])}
        busy={choosing || !!taskId || !!checkId} canSave={canSavePreset} isCurrent={isCurrent} supports={supportsPreset}
        applyHint={presetsText.postgresApplyHint} capture={capturePreset} onApply={applyPreset} onActivity={presetActivity}/></details>}
      {presetNotice && <p role="status">{presetNotice}</p>}
      {pendingPreset && <button type="button" disabled={locked} onClick={editSource}>{presetsText.cancelApply}</button>}
      {choosing && <Spinner text={text.reading}/>}
      {file && <>
        <p>{initialSource?.sqliteSnapshot ? sqliteText.table : text.file} · {file.name} · {file.bytes.toLocaleString('zh-CN')} {text.bytes}{file.records !== undefined && <> · {format === 'xml' && xmlOptions.documentResult !== undefined ? xmlImportZh.documentRecords(file.records) : text.records(file.records)}</>}</p>
        {canCheck && <button type="button" disabled={locked} onClick={() => void checkSource()}>{text.check}</button>}
        {checkStatus === 'checked' && <p role="status">{text.checked}</p>}
        {checkStatus === 'cancelled' && <p role="status">{text.checkCancelled}</p>}
        {checkStatus === 'failed' && <><ErrorBox message={error}/><p className="warning-text">{text.checkRetry}</p></>}
        {file.files && <>
          <p>{text.batchHint}</p>
          <ol aria-label={text.batchFiles}>{file.files.map((item, index) =>
            <li key={index}>{item.name}{item.sheet ? ' · ' + item.sheet : ''} · {text.records(item.records)}</li>)}</ol>
        </>}
        <fieldset disabled={locked}>
          <legend>{text.columns}</legend>
          <ImportMappingActions disabled={locked} positionDisabled={!records && file.header.length > candidates.length} onAction={action => {
            if (occupied.current || !isCurrent()) return;
            changeMapping(matchImportColumns(action, file.header, candidates).map(column => column?.key ?? ''));
          }}/>
          <div className="pg-table-export-columns">
            {file.header.map((name, index) => <label key={index}>{index + 1}. {name || text.unnamed}
              <select aria-label={text.target(index)} value={mapping[index]} onChange={event => {
                changeMapping(mapping.map((key, i) => i === index ? event.target.value : key));
              }}>
                <option value="">{records ? text.skip : text.select}</option>
                {candidates.map(column => <option key={column.key} value={column.key}
                  disabled={mapping.some((key, i) => i !== index && key === column.key)}>{column.name}</option>)}
              </select>
            </label>)}
          </div>
        </fieldset>
        {(!initialSource || initialSource.sqliteSnapshot) && !!file.conflictKeys?.length && <div className="pg-table-controls">
          <Field label={conflictText.mode}><select aria-label={conflictText.mode} value={mode} disabled={locked} onChange={event => {
            setMode(event.target.value as typeof mode); setKeyId('');
          }}><option value="insert">{conflictText.insert}</option><option value="skip-existing">{conflictText.skipExisting}</option>
            <option value="upsert">{conflictText.upsert}</option><option value="update-existing">{conflictText.updateExisting}</option></select></Field>
          {mode !== 'insert' && <Field label={conflictText.key}><select aria-label={conflictText.key} value={keyId} disabled={locked}
            onChange={event => setKeyId(event.target.value)}><option value="">{conflictText.chooseKey}</option>
            {file.conflictKeys.map(value => <option key={value.id} value={value.id}>{value.name} ({value.columns.map(key => candidates.find(column => column.key === key)?.name ?? key).join(', ')})</option>)}
          </select></Field>}
        </div>}
        {mode !== 'insert' && conflictError && <p className="warning-text">{conflictError}</p>}
        <section aria-label={text.sample}>
          <p>{initialSource?.sqliteSnapshot ? sqliteText.sample : file.sampleLimited ? (records || file.files || checkStatus === 'checked') ? text.recordSampleLimited : text.sampleLimited : file.sample.length ? text.sampleLimit : text.sampleEmpty}</p>
          {file.sample.length > 0 && <div className="pg-copy-import-sample">
            <table className="design-table" aria-label={text.sample}>
              <thead><tr>{previewHeaders.map((name, i) => <th scope="col" key={i}>{name || text.unnamed}</th>)}</tr></thead>
              <tbody>{file.sample.map((row, index) => <tr key={index}>
                {row.map((value, i) => <td key={i}>
                  {value === null ? <em>{text.nullValue}</em> : value === '' ? <em>{text.emptyValue}</em> : value}
                </td>)}
              </tr>)}</tbody>
            </table>
          </div>}
        </section>
      </>}
      {taskId && <p role="status">{cancelling ? text.cancelling : text.running}</p>}
      {checkId && <p role="status">{cancelling ? text.checkCancelling : text.checking}</p>}
      {reviewDraft && <label><input type="checkbox" checked={reviewAfter} disabled={locked}
        onChange={event => setReviewAfter(event.target.checked)}/>{compareText.reviewAfterCreation}</label>}
      {checkStatus !== 'failed' && <ErrorBox message={error}/>}
    </div>
    <footer className="modal-footer">
      <button disabled={locked} onClick={() => { if (!occupied.current && !presetOperation.current) onClose(); }}>{text.close}</button>
      {taskId || checkId ? <button disabled={cancelling} onClick={() => void cancel()}>{checkId ? text.cancelCheck : text.cancel}</button> :
        <button className="primary" disabled={locked || checkStatus === 'failed' || !mapped || !!conflictError} onClick={() => void start()}>{mode === 'insert' ? text.confirm : text.confirmConflict}</button>}
    </footer>
  </Modal>;
}
