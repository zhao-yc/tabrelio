import type { ImportBatchChoice, ImportBatchChoose } from '../../shared/fileImportBatch';
import { ImportRecordRangeFields, importRangeAfterHeaderChange } from './ImportRecordRangeFields';
import type { ImportRecordRange } from '../../shared/importRecordRange';
import { excelImportDefaults, excelImportOptionsSchema, excelImportZh, type ExcelImportOptions } from '../../shared/excelTransfer';
import { ExcelBatchSheetFields, ExcelImportFields, ExcelImportSettingsFields } from './ExcelImportFields';
import { txtImportDefaults, txtImportZh, type TxtImportOptions } from '../../shared/txtImport';
import { TxtImportFields } from './TxtImportFields';
import { sqliteXmlImportOptionsSchema, xmlImportZh, type SqliteXmlImportOptions } from '../../shared/xmlImport';
import { SqliteXmlImportFields, sqliteXmlImportDefaults } from './SqliteXmlImportFields';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { FileChoice, TaskEvent } from '../../shared/contracts';
import type { SqliteTablePage } from '../../shared/sqliteTableBrowse';
import { sqliteTableCreateOutcomeSchema, type SqliteTableCreateOutcome } from '../../shared/sqliteTableCreate';
import { buildSqliteTableImportPlan, sqliteTableImportInspectSchema, sqliteTableImportInspectionSchema, sqliteTableImportJsonbTarget, sqliteTableImportMappingSchema, sqliteTableImportPreviewOutputSchema, sqliteTableImportOutcomeSchema, sqliteTableImportLimits, sqliteImportOutcomeCounts, type SqliteImportConflictSelection, sqliteImportWriteFactSchema, assertSqliteImportWriteFactTransition, type SqliteImportWriteFact, type SqliteTableImportInspectInput, type SqliteTableImportInspectOutput, type SqliteTableImportPreviewInput, type SqliteTableImportPreviewOutput, type SqliteTableImportApplyInput, type SqliteTableImportReleaseInput, type SqliteTableImportOutcome, type SqliteTableImportMapping } from '../../shared/sqliteTableImport';
import { errorMessage, invoke, uid } from '../lib';
import { mysqlSqliteImportZh, postgresSqliteImportZh, sqliteTableImportZh as text, sqliteImportCommittedMessage,
  sqliteNetworkImportProfilesZh as networkProfileText } from '../locales/sqliteTableImport.zh-CN';
import { sqliteImportPostgresSchema, type PostgresSqliteSource } from '../../shared/postgresSqliteTransfer';
import { SqliteDatabaseImportSource } from './SqliteDatabaseImportSource';
import { sqliteImportMysqlSchema, type MysqlSqliteSource } from '../../shared/mysqlSqliteTransfer';
import { fileImportConflictZh as conflictText } from '../locales/fileImportConflict.zh-CN';
import { sqliteImportFactMessage } from '../../shared/sqliteTableImportFact';
import { ErrorBox, Field, Modal, Spinner, UsageHelp } from './ui';
import '../sqliteTableImport.css';
import { csvImportDelimiters, csvRangeInvalid, csvRangeOption, validCsvRange } from '../../shared/csvImport';
import { matchImportColumns, type ImportMappingAction } from '../importMapping';
import { importMappingZh } from '../locales/importMapping.zh-CN';
import { ImportMappingActions } from './ImportMappingActions';
import { importPresetColumnsMatch, storedImportPresetConfigurationSchema, type SqliteImportPresetConfiguration, type StoredImportPresetConfiguration } from '../../shared/importPresets';
import { ImportPresets } from './ImportPresets';
import { importPresetsZh as presetsText } from '../locales/importPresets.zh-CN';
import { dataTransferProfileLimits, type DataTransferProfileSummary } from '../../shared/dataTransferProfiles';
import { sqliteNetworkImportConfigurationSchema, verifySqliteNetworkImportConfiguration,
  type SqliteNetworkImportConfiguration } from '../../shared/sqliteNetworkImportProfiles';
import type { NamedProfileChange } from './NamedProfiles';
import { TransferNamedProfiles } from './TransferNamedProfiles';
import type { SqliteInboundStart } from '../comparedTableTransfer';
import { dataCompareBatchZh as compareText } from '../locales/dataCompareBatch.zh-CN';
import { committedTransferReview, existingTransferReview, type ExistingTransferReview, type SqliteTransferReview } from '../sqliteTransferReview';
import { SqliteNetworkTransferReview } from './SqliteNetworkTransferReview';
import { useWorkspace } from '../store';

const listNetworkProfiles = () => invoke('sqliteNetworkImportProfiles.list', {});
function mutateNetworkProfiles(input: NamedProfileChange<SqliteNetworkImportConfiguration>) {
  if (input.kind === 'delete') return invoke('sqliteNetworkImportProfiles.mutate', input);
  const { profile: { name, options: configuration }, ...change } = input;
  return invoke('sqliteNetworkImportProfiles.mutate', { ...change, profile: { name, configuration } });
}

/** 检查精确源字段和当前可写目标，再复用 SQLite 预检的类型与必填列规则。 */
function presetMapping(value: SqliteImportPresetConfiguration, inspection: SqliteTableImportInspectOutput): SqliteTableImportMapping[] {
  const targets = new Set(inspection.columns.filter(column => !column.generated).map(column => column.name));
  if (!importPresetColumnsMatch(value, inspection.sourceColumns) || value.sqliteMapping.some(item => !targets.has(item.target)))
    throw Error(presetsText.incompatible);
  try {
    buildSqliteTableImportPlan({ target: inspection.target, columns: inspection.columns, sourceColumns: inspection.sourceColumns,
      strict: inspection.strict, mapping: value.sqliteMapping });
  } catch { throw Error(presetsText.incompatible); }
  return value.sqliteMapping;
}

/** 只捕获原表页来源；不把当前页数据、筛选草稿或编辑快照当成导入内容。 */
export class SqliteTableImportSource {
  readonly id = uid();
  readonly target: { connectionId: string; database: 'main'; table: string }; readonly readOnly: boolean;
  private dead = false; private checking = false; private readonly values: readonly unknown[]; private listeners = new Set<() => void>();
  private readonly page?: SqliteTablePage;
  constructor(page: SqliteTablePage, readOnly: boolean, values: readonly unknown[], guard: () => boolean);
  constructor(created: SqliteTableCreateOutcome, readOnly: boolean, values: readonly unknown[], guard: () => boolean);
  constructor(input: SqliteTablePage | SqliteTableCreateOutcome, readOnly: boolean, values: readonly unknown[], private readonly guard: () => boolean) {
    if ('outcome' in input) {
      const receipt = sqliteTableCreateOutcomeSchema.parse(input);
      if (receipt.outcome !== 'committed' || !receipt.fact.commitAcknowledged || !receipt.definitionVerified) throw Error(text.invalid);
      this.target = Object.freeze({ ...receipt.target });
    } else {
      if (input.target.kind !== 'table' || input.target.database !== 'main' || !input.target.connectionId || !input.target.table) throw Error(text.invalid);
      this.page = input; this.target = Object.freeze({ connectionId: input.target.connectionId, database: 'main', table: input.target.table });
    }
    this.readOnly = readOnly; this.values = [...values];
  }
  /** 新表来源只由真实且核验通过的建表回执建立，不伪造表页或查询会话。 */
  static forCreated(receipt: SqliteTableCreateOutcome, readOnly: boolean, values: readonly unknown[], guard: () => boolean): SqliteTableImportSource { return new SqliteTableImportSource(receipt, readOnly, values, guard); }
  observe(values: readonly unknown[]): void { if (values.length !== this.values.length || values.some((value, index) => !Object.is(value, this.values[index]))) this.invalidate(); }
  observePage(page?: SqliteTablePage): void { if (page !== this.page) this.invalidate(); }
  current(): boolean { if (this.dead || this.checking) return false; this.checking = true; try { if (!this.guard()) this.invalidate(); } catch { this.invalidate(); } finally { this.checking = false; } return !this.dead; }
  invalidate(): void { if (this.dead) return; this.dead = true; queueMicrotask(() => { for (const listener of this.listeners) listener(); }); }
  subscribe(listener: () => void): () => void { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; }
}
export interface SqliteTableImportServices {
  choose(input: { purpose: 'import'; format: SqliteTableImportInspectInput['format'] }): Promise<FileChoice | null>;
  chooseBatch?(input: ImportBatchChoose): Promise<ImportBatchChoice | null>;
  releaseBatch?(token: string): Promise<void>;
  inspect(input: SqliteTableImportInspectInput): Promise<SqliteTableImportInspectOutput>;
  preview(input: SqliteTableImportPreviewInput): Promise<SqliteTableImportPreviewOutput>;
  apply(input: SqliteTableImportApplyInput): Promise<SqliteTableImportOutcome>;
  release(input: SqliteTableImportReleaseInput): Promise<void>; cancel(taskId: string): Promise<unknown>; subscribe(listener: (event: TaskEvent) => void): () => void;
}
export const sqliteTableImportServices: SqliteTableImportServices = {
  chooseBatch: input => invoke('files.chooseImportBatch', input), releaseBatch: token => invoke('files.releaseImportBatch', { token }),
  choose: input => invoke('files.choose', input), inspect: input => invoke('sqlite.tableImport.inspect', input), preview: input => invoke('sqlite.tableImport.preview', input), apply: input => invoke('sqlite.tableImport.apply', input), release: input => invoke('sqlite.tableImport.release', input), cancel: taskId => invoke('query.cancel', { taskId }), subscribe: listener => window.dbark.onTask(listener),
};
export interface SqliteTableImportInitialSource { file: FileChoice; sourceId: string; format: SqliteTableImportInspectInput['format']; encoding: SqliteTableImportInspectInput['encoding']; csvDelimiter?: NonNullable<SqliteTableImportInspectInput['csvDelimiter']>; csvHasHeader?: boolean; csvRowRange?: ImportRecordRange; xmlOptions?: SqliteXmlImportOptions; txtOptions?: TxtImportOptions; excelOptions?: ExcelImportOptions; }
interface Props { source: SqliteTableImportSource; initialSource?: SqliteTableImportInitialSource; initialDatabase?: SqliteInboundStart; databaseFamily?: 'postgresql' | 'mysql'; services?: SqliteTableImportServices; onActivity(delta: 1 | -1): void; onDirtyChange?(dirty: boolean): void; onClose(): void; onCommitted?(output: SqliteTableImportOutcome, sourceChanged: boolean): void; onCleanupError(message: string): void; }
type Mapping = { id: string; source: string | null; target: string; kind: SqliteTableImportMapping['kind'] };
type Draft = {
  networkProfile?: { selected: DataTransferProfileSummary; configuration: SqliteNetworkImportConfiguration };
  networkSourceVersion?: number;
  preset?: SqliteImportPresetConfiguration; format: SqliteTableImportInspectInput['format']; encoding: SqliteTableImportInspectInput['encoding']; delimiter: NonNullable<SqliteTableImportInspectInput['csvDelimiter']>; header: boolean; csvRowRange?: ImportRecordRange; xmlOptions: SqliteXmlImportOptions; txtOptions: TxtImportOptions; excelOptions: ExcelImportOptions; workbooks?: ImportBatchChoice; sheetIds?: Record<string, string>; file?: FileChoice; inspection?: SqliteTableImportInspectOutput; mapping: Mapping[]; matchMode?: SqliteImportConflictSelection['mode']; matchKeyId?: string; preview?: SqliteTableImportPreviewOutput & { review?: ExistingTransferReview }; confirmation: string; outcome?: SqliteTableImportOutcome; locked: boolean;
};
type Operation = { kind: 'choose' | 'inspect' | 'preview' | 'apply'; id?: string; draft: Draft; generation: number; readonly expectedRows?: number; cancelled: boolean; sent: boolean; resultReceived?: boolean; receivedOutcome?: SqliteTableImportOutcome; commitBoundary: boolean; fact?: SqliteImportWriteFact; cancel?: Promise<void>; promise?: Promise<void>; committed?: SqliteTableImportOutcome; committedNotified?: boolean; };

/** 完整文件检查与显式映射分阶段进行；只有一次明确确认才能提交原表的独立事务。 */
export function SqliteTableImportDialog({ source, initialSource, initialDatabase, databaseFamily, services = sqliteTableImportServices, ...callbacks }: Props) {
  const owner = useRef({ source, initialSource, initialDatabase, databaseFamily, services, callbacks }).current;
  const databaseText = owner.databaseFamily === 'mysql' ? mysqlSqliteImportZh : postgresSqliteImportZh;
  const [databaseSource, setDatabaseSource] = useState<PostgresSqliteSource | MysqlSqliteSource | undefined>(initialDatabase?.source);
  const [databaseSeed, setDatabaseSeed] = useState<{ id: string; source: NonNullable<typeof databaseSource> } | undefined>(() =>
    initialDatabase && { id: source.id, source: initialDatabase.source });
  const [reviewAfter, setReviewAfter] = useState(false);
  const [review, setReview] = useState<SqliteTransferReview>();
  const targetVersion = useWorkspace(state => state.connectionVersions[owner.source.target.connectionId] ?? 0);
  const databaseVersion = useWorkspace(state => state.connectionVersions[databaseSource?.connectionId ?? ''] ?? 0);
  // 只固定同一检查能力及原文件选项；仍需用户对真实新表重新检查、映射和预检。
  const seed = useRef(initialSource ? sqliteTableImportInspectSchema.safeParse({ ...source.target, sourceId: initialSource.sourceId, fileToken: initialSource.file.token, format: initialSource.format, encoding: initialSource.encoding, ...(initialSource.format === 'csv' ? { csvDelimiter: initialSource.csvDelimiter ?? ',', csvHasHeader: initialSource.csvHasHeader ?? true, ...csvRangeOption(initialSource.csvRowRange) } : {}), ...(initialSource.format === 'xml' ? { xmlOptions: initialSource.xmlOptions } : {}), ...(initialSource.format === 'txt' ? { txtOptions: initialSource.txtOptions } : {}), ...(initialSource.format === 'xlsx' ? { excelOptions: initialSource.excelOptions } : {}), taskId: 'initial-source-validation' }) : undefined).current;
  const [draft, setDraft] = useState<Draft>(() => ({ format: seed?.success ? seed.data.format : 'csv', encoding: seed?.success ? seed.data.encoding : 'utf8', delimiter: seed?.success ? seed.data.csvDelimiter ?? ',' : ',', header: seed?.success ? seed.data.csvHasHeader ?? true : true, csvRowRange: seed?.success ? seed.data.csvRowRange : undefined, xmlOptions: seed?.success && seed.data.xmlOptions ? seed.data.xmlOptions : sqliteXmlImportDefaults, txtOptions: seed?.success && seed.data.txtOptions ? seed.data.txtOptions : txtImportDefaults, excelOptions: seed?.success && seed.data.excelOptions ? seed.data.excelOptions : excelImportDefaults, ...(seed?.success ? { file: { ...initialSource!.file } } : {}), mapping: [], confirmation: '', locked: false })), live = useRef(draft); live.current = draft;
  const [busy, setBusy] = useState(false), [closing, setClosing] = useState(false), [discard, setDiscard] = useState(false), [stale, setStale] = useState(false), [error, setError] = useState(''), [message, setMessage] = useState(''), [progress, setProgress] = useState<TaskEvent>(), [timeRevision, tick] = useState(0);
  const mounted = useRef(true), closed = useRef(false), invalid = useRef(false), generation = useRef(0), operation = useRef<Operation | undefined>(undefined), consumed = useRef(new Set<string>()), closedProps = useRef({ source, services, initialSource, initialDatabase }); closedProps.current = { source, services, initialSource, initialDatabase };
  const propsEpoch = useRef(0), observedProps = useRef({ source, services, initialSource, initialDatabase });
  if (observedProps.current.source !== source || observedProps.current.services !== services || observedProps.current.initialSource !== initialSource || observedProps.current.initialDatabase !== initialDatabase) { observedProps.current = { source, services, initialSource, initialDatabase }; propsEpoch.current++; }
  const presetOperation = useRef(false), [presetBusy, setPresetBusy] = useState(false);
  const batches = useRef(new Set<string>()), inspections = useRef(new Set<string>()), previews = useRef(new Set<string>()), releases = useRef(new Map<string, Promise<void>>());
  const renderTicket = {}, committed = useRef<object | undefined>(undefined);
  useLayoutEffect(() => { committed.current = renderTicket; return () => { if (committed.current === renderTicket) committed.current = undefined; }; });
  if (owner.source !== source || owner.services !== services || owner.initialSource !== initialSource || owner.initialDatabase !== initialDatabase || owner.databaseFamily !== databaseFamily || seed && !seed.success) invalid.current = true;
  const sameTarget = (value: { connectionId: string; database: string; table: string }) => value.connectionId === owner.source.target.connectionId && value.database === 'main' && value.table === owner.source.target.table;
  function current(): boolean { if (!mounted.current || closed.current || invalid.current) return false; if (!owner.source.current()) invalid.current = true; return !invalid.current; }
  function localCurrent(): boolean { return mounted.current && !closed.current && committed.current === renderTicket && live.current === draft; }
  function editable(): boolean { return localCurrent() && current() && !operation.current && !presetOperation.current && !closing && !draft.locked; }
  function report(reason: unknown): void { const value = errorMessage(reason); if (mounted.current && !closed.current) setError(value); else try { owner.callbacks.onCleanupError(value); } catch { /* 收尾反馈不能替代原事务事实。 */ } }
  /** dirty先同步登记到原表页，退出守卫不能错过尚未提交的映射或预检。 */
  function replace(next: Draft, match?: SqliteImportConflictSelection): Draft {
    if (match) next = { ...next, matchMode: match.mode, matchKeyId: match.keyId };
    else if (next.matchMode && (next.inspection !== live.current.inspection || next.mapping !== live.current.mapping))
      next = { ...next, matchMode: undefined, matchKeyId: undefined };
    const previous = live.current.file?.token;
    if (previous && previous !== next.file?.token && batches.current.has(previous))
      void releaseOne('batch', previous).catch(report);
    live.current = next; owner.callbacks.onDirtyChange?.(!next.outcome?.fact.commitAcknowledged && (!!next.file || !!next.inspection || !!next.networkProfile || next.mapping.some(row => !!row.target) || next.locked)); setDraft(next);
    return next;
  }
  async function releaseOne(kind: 'inspectionId' | 'previewId' | 'batch', id: string): Promise<void> {
    const key = kind + ':' + id; let promise = releases.current.get(key);
    if (!promise) {
      promise = Promise.resolve().then(() => kind === 'batch' ? owner.services.releaseBatch?.(id) : owner.services.release({ [kind]: id }))
        .then(() => { (kind === 'batch' ? batches.current : kind === 'inspectionId' ? inspections.current : previews.current).delete(id); });
      releases.current.set(key, promise);
    }
    try { await promise; } finally { if (releases.current.get(key) === promise) releases.current.delete(key); }
  }
  async function releaseAll(includeBatch = false): Promise<void> {
    // 在首次等待前固定已有能力，旧清理不得领取随后新签发的检查。
    const owned = [['previewId', [...previews.current]], ['inspectionId', [...inspections.current]],
      ['batch', includeBatch ? [...batches.current] : []]] as const;
    const errors: string[] = [];
    for (const [kind, values] of owned) for (const id of values) {
      try { await releaseOne(kind, id); } catch (reason) { errors.push(errorMessage(reason)); }
    }
    if (errors.length) throw Error(errors.join('\n'));
  }
  function revokePreview(): void { if (draft.preview?.ok) void releaseOne('previewId', draft.preview.previewId).catch(report); }
  function changeMatching(matchMode?: Draft['matchMode'], matchKeyId?: string): void {
    if (!editable() || owner.initialSource || !draft.inspection || Date.parse(draft.inspection.expiresAt) <= Date.now()) return;
    revokePreview();
    replace({ ...draft, networkProfile: undefined, matchMode, matchKeyId, preview: undefined, confirmation: '', outcome: undefined });
    setError(''); setMessage('');
  }
  /** 配置仓库的原调用结束前占住父表页，避免关闭或改映射后发布过期回执。 */
  function presetActivity(delta: 1 | -1): void {
    if (delta === 1) {
      if (!editable()) throw Error(presetsText.unavailable);
      presetOperation.current = true;
      try { owner.callbacks.onActivity(1); }
      catch (reason) { presetOperation.current = false; throw reason; }
    } else if (presetOperation.current) {
      presetOperation.current = false;
      try { owner.callbacks.onActivity(-1); } catch (reason) { report(reason); }
    }
    if (mounted.current) setPresetBusy(presetOperation.current);
  }

  function capturePreset(): SqliteImportPresetConfiguration {
    const inspection = draft.inspection;
    if (!inspection || Date.parse(inspection.expiresAt) <= Date.now() || !current()) throw Error(presetsText.unavailable);
    const { sheetId: _sheetId, ...workbookOptions } = draft.excelOptions;
    const configuration = storedImportPresetConfigurationSchema.parse({
      format: draft.format, encoding: draft.encoding, columns: inspection.sourceColumns,
      sqliteMapping: draft.mapping.flatMap(({ source, target, kind }) => source !== null && target ? [{ source, target, kind }] : []),
      ...(draft.format === 'csv' ? { csvDelimiter: draft.delimiter, csvHasHeader: draft.header, ...csvRangeOption(draft.csvRowRange) } : {}),
      ...(draft.format === 'xml' ? { xmlOptions: draft.xmlOptions } : {}),
      ...(draft.format === 'txt' ? { txtOptions: draft.txtOptions } : {}),
      ...(draft.format === 'xlsx' ? { excelOptions: workbookOptions } : {}),
    });
    if (!('sqliteMapping' in configuration)) throw Error(presetsText.unavailable);
    presetMapping(configuration, inspection);
    return configuration;
  }

  /** 只恢复配置。原检查和预检能力全部撤销，本次文件与工作表需重新选择。 */
  function applyPreset(value: StoredImportPresetConfiguration): boolean {
    if (!editable() || owner.initialSource || !('sqliteMapping' in value)) return false;
    const xmlOptions = value.xmlOptions ? sqliteXmlImportOptionsSchema.parse(value.xmlOptions) : sqliteXmlImportDefaults;
    void releaseAll().catch(report);
    replace({ ...draft, preset: value, format: value.format, encoding: value.encoding, delimiter: value.csvDelimiter ?? ',',
      header: value.csvHasHeader ?? true, csvRowRange: value.csvRowRange, xmlOptions, txtOptions: value.txtOptions ?? txtImportDefaults,
      excelOptions: { ...excelImportDefaults, ...value.excelOptions },
      file: undefined, workbooks: undefined, sheetIds: undefined, inspection: undefined, mapping: [], preview: undefined, confirmation: '', outcome: undefined, locked: false });
    setError('');
    setMessage(value.format === 'xlsx' ? presetsText.chooseNewSheet : presetsText.chooseNewFile);
    return true;
  }

  /** 载入方案只更新表单。当前检查和提交能力随原草稿一起释放。 */
  async function applyNetworkProfile(selected: DataTransferProfileSummary): Promise<boolean> {
    if (!editable() || !owner.databaseFamily) return false;
    presetActivity(1);
    const epoch = propsEpoch.current;
    try {
      const configuration = sqliteNetworkImportConfigurationSchema.parse(await invoke('sqliteNetworkImportProfiles.read', { selected }));
      if (!current() || live.current !== draft || propsEpoch.current !== epoch) return false;
      if (!sameTarget(configuration.target)) throw Error(networkProfileText.wrongTarget);
      if (('family' in configuration.source) !== (owner.databaseFamily === 'mysql')) throw Error(networkProfileText.wrongFamily);
      void releaseAll().catch(report);
      setDatabaseSource(configuration.source);
      setDatabaseSeed({ id: uid(), source: configuration.source });
      replace({ ...draft, networkProfile: { selected, configuration }, inspection: undefined, mapping: [], matchMode: undefined,
        matchKeyId: undefined, preview: undefined, confirmation: '', outcome: undefined });
      setError(''); setProgress(undefined); setMessage(networkProfileText.applyHint);
      return true;
    } finally { presetActivity(-1); }
  }

  /** 配置变化撤销文件授权和原检查，不继承旧格式的令牌或旧SQL。 */
  function configure(patch: Partial<Pick<Draft, 'format' | 'encoding' | 'delimiter' | 'header' | 'csvRowRange' | 'xmlOptions' | 'txtOptions' | 'excelOptions' | 'sheetIds'>>): void {
    if (!editable() || owner.initialSource) return;
    const keepPreset = !!patch.sheetIds || !!patch.excelOptions && patch.excelOptions.sheetId !== draft.excelOptions.sheetId;
    const keepFile = draft.format === 'xlsx' && (!!patch.excelOptions || !!patch.sheetIds);
    void releaseAll().catch(report); replace({ ...draft, ...patch, preset: keepPreset ? draft.preset : undefined, ...(['xml', 'xlsx'].includes(patch.format ?? '') ? { encoding: 'utf8' } : {}), file: keepFile ? draft.file : undefined, workbooks: keepFile ? draft.workbooks : undefined, sheetIds: keepFile ? patch.sheetIds ?? draft.sheetIds : undefined, inspection: undefined, mapping: [], preview: undefined, confirmation: '', outcome: undefined, locked: false }); setError(''); setMessage('');
  }
  function mappingAt(row: Mapping, patch: Partial<Pick<Mapping, 'target' | 'kind'>>): void {
    const inspection = draft.inspection;
    if (!editable() || !inspection || Date.parse(inspection.expiresAt) <= Date.now() || row.source === null || !draft.mapping.includes(row)) return;
    const updated = { ...row, ...patch };
    const column = inspection.columns.find(column => column.name === updated.target);
    if (updated.kind === 'jsonb' && (!column || !sqliteTableImportJsonbTarget(column, inspection.strict))) updated.kind = 'text';
    revokePreview();
    replace({ ...draft, networkProfile: undefined, mapping: draft.mapping.map(value => value === row ? updated : value), preview: undefined, confirmation: '', outcome: undefined });
    setError('');
    setMessage('');
  }
  function addMapping(): void { if (!editable() || !draft.inspection || Date.parse(draft.inspection.expiresAt) <= Date.now() || draft.mapping.length >= sqliteTableImportLimits.mapping) return; revokePreview(); replace({ ...draft, networkProfile: undefined, mapping: [...draft.mapping, { id: uid(), source: null, target: '', kind: 'text' }], preview: undefined, confirmation: '', outcome: undefined }); }
  function removeMapping(row: Mapping): void { if (!editable() || !draft.inspection || Date.parse(draft.inspection.expiresAt) <= Date.now() || !draft.mapping.includes(row)) return; revokePreview(); replace({ ...draft, networkProfile: undefined, mapping: draft.mapping.filter(value => value !== row), preview: undefined, confirmation: '', outcome: undefined }); }
  /** 保留相同字段对的转换选择，新字段由目标声明给出初值，随后仍逐行预检。 */
  function remap(action: ImportMappingAction): void {
    const inspection = draft.inspection;
    if (!editable() || !inspection || Date.parse(inspection.expiresAt) <= Date.now()) return;
    const targets = matchImportColumns(action, inspection.sourceColumns, inspection.columns.filter(column => !column.generated));
    const previous = new Map(draft.mapping.map(row => [row.target, row]));
    const mapping = targets.flatMap((column, index): Mapping[] => {
      if (!column) return [];
      const source = inspection.sourceColumns[index], existing = previous.get(column.name);
      if (existing?.source === source) return [existing];
      const kind = inspection.transferKinds?.[index] ?? (column.affinity === 'integer' || column.affinity === 'numeric' ? 'integer' :
        column.affinity === 'real' ? 'real' : column.declaredType.toUpperCase().includes('BLOB') ? 'blob-base64' : 'text');
      return [{ id: uid(), source, target: column.name, kind }];
    });
    if (mapping.length > sqliteTableImportLimits.mapping) { setError(importMappingZh.limit(sqliteTableImportLimits.mapping)); return; }
    revokePreview();
    replace({ ...draft, networkProfile: undefined, mapping, preview: undefined, confirmation: '', outcome: undefined });
    setError('');
    setMessage('');
  }
  /** 空字符串是合法JSON键；只有null表示未选择，选项值用索引编码避免键名与哨兵冲突。 */
  function sourceAt(row: Mapping, encoded: string): void {
    if (!editable() || !draft.inspection || Date.parse(draft.inspection.expiresAt) <= Date.now() || !draft.mapping.includes(row)) return;
    const index = /^s\d+$/.test(encoded) ? Number(encoded.slice(1)) : -1;
    if (encoded !== '' && (!Number.isSafeInteger(index) || index < 0 || index >= draft.inspection.sourceColumns.length)) return;
    const source = encoded === '' ? null : draft.inspection.sourceColumns[index]; revokePreview();
    const kind = draft.inspection.transferKinds?.[index] ?? row.kind;
    replace({ ...draft, networkProfile: undefined, mapping: draft.mapping.map(value => value === row ? { ...row, source, kind } : value), preview: undefined, confirmation: '', outcome: undefined });
  }
  /** 同步原租约覆盖每个请求和原取消ACK；旧finally只释放自己的busy。 */
  function begin(kind: Operation['kind'], pendingDraft = draft, expectedRows?: number): Operation | undefined {
    if (!editable()) return;
    const op: Operation = { kind, ...(kind === 'choose' ? {} : { id: uid() }), draft: pendingDraft, generation: generation.current, expectedRows, cancelled: false, sent: false, commitBoundary: false }; operation.current = op;
    try { owner.callbacks.onActivity(1); if (!current()) throw Error(text.stale); if (pendingDraft !== draft) op.draft = replace(pendingDraft); setBusy(true); setError(''); setMessage(''); setProgress(undefined); return op; }
    catch (reason) { operation.current = undefined; try { owner.callbacks.onActivity(-1); } catch {} report(reason); }
  }
  const accepts = (op: Operation) => operation.current === op && generation.current === op.generation && live.current === op.draft && current() && !op.cancelled;
  async function finish(op: Operation): Promise<void> {
    let pending: Promise<void> | undefined; do { pending = op.cancel; if (pending) await pending; } while (pending !== op.cancel);
    // 原请求、预览释放和取消ACK均结束后，再收束清理期间晚到的真实事务ACK。
    reconcileAcknowledged(op);
    if (operation.current === op) operation.current = undefined;
    try { owner.callbacks.onActivity(-1); } catch (reason) { report(reason); }
    if (mounted.current && generation.current === op.generation) setBusy(false);
    if (op.committed && !op.committedNotified) { op.committedNotified = true; const changed = !mounted.current || invalid.current || !owner.source.current(); try { owner.callbacks.onCommitted?.(op.committed, changed); } catch (reason) { report(reason); } }
    if (!mounted.current) void releaseAll(true).catch(report);
  }
  function stop(op = operation.current): void { if (!op || operation.current !== op || op.cancelled || op.commitBoundary || op.resultReceived || op.fact?.commitAcknowledged || op.fact?.rollbackAcknowledged) return; op.cancelled = true; if (op.sent && op.id) op.cancel = Promise.resolve().then(() => owner.services.cancel(op.id!)).then(() => undefined).catch(report); if (mounted.current) setMessage(text.cancelling); }
  /** 取消文件选择保留完整旧草稿；chooser晚回不得给新格式或后继来源签入令牌。 */
  function choose(batch = false): void {
    if (owner.initialSource || batch && !owner.services.chooseBatch) return;
    const op = begin('choose'); if (!op) return;
    op.promise = (async () => {
      try {
        let file: FileChoice | null, workbooks: ImportBatchChoice | undefined;
        if (batch) {
          const choice = await owner.services.chooseBatch!({ ...owner.source.target, format: op.draft.format as ImportBatchChoose['format'] });
          if (choice) batches.current.add(choice.token);
          if (!accepts(op)) {
            if (choice) await releaseOne('batch', choice.token);
            return;
          }
          if (choice && op.draft.format === 'xlsx') workbooks = choice;
          file = choice ? { token: choice.token, name: text.batchCount(choice.files.length) } : null;
        } else file = await owner.services.choose({ purpose: 'import', format: op.draft.format });
        if (!accepts(op)) return;
        if (!file) { replace({ ...op.draft }); return; }
        if (!file.token || !file.name) throw Error(text.invalid);
        op.draft = { ...op.draft, ...(op.draft.format === 'xlsx' ? { excelOptions: { ...excelImportDefaults, ...op.draft.preset?.excelOptions } } : {}),
          file, workbooks, sheetIds: undefined, inspection: undefined, preview: undefined, confirmation: '', outcome: undefined };
        replace(op.draft); await releaseAll();
      } catch (reason) { if (mounted.current && generation.current === op.generation) report(reason); }
      finally { await finish(op); }
    })();
  }
  /** 检查完整原文件和准确目标元数据；有限样本不作为导入记录来源。 */
  function inspect(): void {
    if (!editable() || !(owner.databaseFamily ? databaseSource : draft.file)) return;
    const workbookBatch = draft.workbooks && { token: draft.workbooks.token,
      sheets: draft.workbooks.files.map(file => ({ fileToken: file.token, sheetId: draft.sheetIds?.[file.token] ?? '' })) };
    const excelOptions = workbookBatch ? { ...draft.excelOptions, sheetId: workbookBatch.sheets[0]?.sheetId ?? '' } : draft.excelOptions;
    const parsedInput = owner.databaseFamily
      ? (owner.databaseFamily === 'mysql' ? sqliteImportMysqlSchema : sqliteImportPostgresSchema).safeParse({ ...owner.source.target, source: databaseSource, taskId: uid() })
      : sqliteTableImportInspectSchema.safeParse({ ...owner.source.target, ...(seed?.success ? { sourceId: seed.data.sourceId } : {}), fileToken: draft.file!.token, format: draft.format, encoding: draft.encoding, ...(draft.format === 'csv' ? { csvDelimiter: draft.delimiter, csvHasHeader: draft.header, ...csvRangeOption(draft.csvRowRange) } : {}), ...(draft.format === 'xml' ? { xmlOptions: draft.xmlOptions } : {}), ...(draft.format === 'txt' ? { txtOptions: draft.txtOptions } : {}), ...(draft.format === 'xlsx' ? { excelOptions, ...(workbookBatch ? { workbookBatch } : {}) } : {}), taskId: uid() });
    if (!parsedInput.success) { setError(owner.databaseFamily ? parsedInput.error.issues[0]?.message ?? text.invalid : text.invalid); return; }
    const input = parsedInput.data;
    // 首次释放能力前同步撤销可提交草稿，停止/失败不能恢复已经release的旧预览。
    const op = begin('inspect', { ...draft, inspection: undefined, preview: undefined, confirmation: '', outcome: undefined }); if (!op) return; input.taskId = op.id!;
    op.promise = (async () => {
      try {
        await releaseAll(); if (!accepts(op)) return;
        const saved = op.draft.networkProfile;
        const sourceId = 'source' in input ? input.source.connectionId : undefined;
        if (saved) {
          // 载入与检查之间可能编辑了连接或更新了方案，先由 Main 再核对原修订和两端绑定。
          await invoke('sqliteNetworkImportProfiles.read', { selected: saved.selected });
          if (!accepts(op)) return;
        }
        op.sent = true;
        const raw = 'source' in input
          ? 'family' in input.source ? await invoke('sqlite.tableImport.inspectMysql', { ...input, source: input.source })
            : await invoke('sqlite.tableImport.inspectPostgres', { ...input, source: input.source })
          : await owner.services.inspect(input);
        if (typeof raw.inspectionId === 'string') inspections.current.add(raw.inspectionId); const value = sqliteTableImportInspectionSchema.parse(raw);
        if (!accepts(op)) { await releaseOne('inspectionId', value.inspectionId); return; }
        if (!sameTarget(value.target) || value.readOnly !== owner.source.readOnly || Date.parse(value.expiresAt) <= Date.now()) { await releaseOne('inspectionId', value.inspectionId); throw Error(text.invalid); }
        if (sourceId && (useWorkspace.getState().connectionVersions[sourceId] ?? 0) !== databaseVersion) {
          await releaseOne('inspectionId', value.inspectionId); throw Error(networkProfileText.sourceChanged);
        }
        let restored: SqliteTableImportMapping[] | undefined;
        let verifiedMatch: SqliteImportConflictSelection | undefined;
        if (saved) {
          try {
            verifiedMatch = verifySqliteNetworkImportConfiguration(saved.configuration, value);
            restored = saved.configuration.mapping;
          } catch (reason) { await releaseOne('inspectionId', value.inspectionId); throw reason; }
        } else if (owner.initialDatabase?.mapping) {
          // 对照本次来源的真实字段和转换，失效配对不能自动丢弃或按同名补入。
          const kinds = new Map(value.sourceColumns.map((name, index) => [name, value.transferKinds?.[index]]));
          const targets = new Set(value.columns.filter(column => !column.generated).map(column => column.name));
          restored = [];
          for (const pair of owner.initialDatabase.mapping) {
            const kind = kinds.get(pair.source);
            if (!kind || !targets.has(pair.target)) {
              await releaseOne('inspectionId', value.inspectionId);
              throw Error(networkProfileText.compareFieldsChanged);
            }
            restored.push({ ...pair, kind });
          }
        } else if (value.transferKinds) {
          const kinds = value.transferKinds;
          restored = matchImportColumns('name', value.sourceColumns, value.columns.filter(column => !column.generated))
            .flatMap((column, index) => column ? [{ source: value.sourceColumns[index], target: column.name, kind: kinds[index] }] : []);
          if (restored.length > sqliteTableImportLimits.mapping) restored = [];
        }
        if (op.draft.preset) {
          try { restored = presetMapping(op.draft.preset, value); }
          catch (reason) { await releaseOne('inspectionId', value.inspectionId); throw reason; }
        }
        const mapping = (restored ?? op.draft.mapping.filter(row => row.source !== null && value.sourceColumns.includes(row.source) &&
          value.columns.some(column => column.name === row.target && !column.generated))).map(row => ({ ...row, id: uid() }));
        replace({ ...op.draft, networkSourceVersion: sourceId ? databaseVersion : undefined,
          inspection: value, mapping, preview: undefined, confirmation: '', outcome: undefined }, verifiedMatch);
        if (saved) setMessage(networkProfileText.rechecked);
        else if (restored && op.draft.preset) setMessage(presetsText.sqliteApplied);
      } catch (reason) { if (mounted.current && generation.current === op.generation && !op.cancelled) { replace({ ...op.draft, file: undefined, workbooks: undefined, sheetIds: undefined, inspection: undefined, preview: undefined, confirmation: '' }); report(reason); } }
      finally { await finish(op); }
    })();
  }
  /** 全部映射先经共享严格合同，整文件预检有错误时没有可提交preview能力。 */
  function configureDatabase(value?: PostgresSqliteSource | MysqlSqliteSource): void {
    if (!editable() || !owner.databaseFamily) return;
    setDatabaseSource(value);
    void releaseAll().catch(report);
    replace({ ...draft, networkProfile: undefined, inspection: undefined, mapping: [], matchMode: undefined, matchKeyId: undefined,
      preview: undefined, confirmation: '', outcome: undefined });
    setError(''); setMessage('');
  }
  function preview(): void {
    if (!editable() || !draft.inspection) return;
    if (Date.parse(draft.inspection.expiresAt) <= Date.now()) { setError(text.expired); return; }
    const parsed = sqliteTableImportMappingSchema.safeParse(draft.mapping.flatMap(({ source, target, kind }) => source !== null && target ? [{ source, target, kind }] : [])); if (!parsed.success) { setError(text.noMapping); return; }
    if (draft.matchMode && !matchSelection) return;
    const op = begin('preview', { ...draft, preview: undefined, confirmation: '', outcome: undefined }); if (!op) return;
    op.promise = (async () => {
      try {
        for (const id of [...previews.current]) await releaseOne('previewId', id); if (!accepts(op)) return; op.sent = true;
        const raw = await owner.services.preview({ inspectionId: op.draft.inspection!.inspectionId, mapping: parsed.data, taskId: op.id!,
          ...(matchSelection ? { conflict: matchSelection } : {}) }); if (raw.ok && typeof raw.previewId === 'string') previews.current.add(raw.previewId); const value = sqliteTableImportPreviewOutputSchema.parse(raw);
        if (!accepts(op)) { if (value.ok) await releaseOne('previewId', value.previewId); return; }
        const original = op.draft.inspection!;
        if (!sameTarget(value.target) || value.inspectionId !== original.inspectionId || value.source.sha256 !== original.source.sha256 || value.source.bytes !== original.source.bytes || value.records !== original.records || value.ok && Date.parse(value.expiresAt) <= Date.now()) { if (value.ok) await releaseOne('previewId', value.previewId); throw Error(text.invalid); }
        // 将来源条件和匹配键绑定到这次通过预检的映射，重新预检须重新选择是否打开核对。
        const review = value.ok && networkOptions ? existingTransferReview(networkOptions, value.records,
          { sqlite: targetVersion, network: databaseVersion }, original.matchKeys?.find(key => key.id === 'primary')?.parts.map(part => part.name)) : undefined;
        setReviewAfter(false);
        replace({ ...op.draft, preview: review ? { ...value, review } : value, confirmation: '', outcome: undefined });
        if (!value.ok) setMessage(text.invalidRows);
      } catch (reason) { if (mounted.current && generation.current === op.generation && !op.cancelled) { replace({ ...op.draft, preview: undefined, confirmation: '' }); report(reason); } }
      finally { await finish(op); }
    })();
  }
  /** 只收束本操作已由Main事件核验的ACK；预览记录数在领取时固定，不能随显示草稿变化。 */
  function confirmedFailureOutcome(op: Operation): SqliteTableImportOutcome | undefined {
    const parsed = sqliteImportWriteFactSchema.safeParse(op.fact);
    if (!op.sent || op.kind !== 'apply' || !parsed.success || !sameTarget(parsed.data.target) || parsed.data.requestedRows !== op.expectedRows || parsed.data.conflict?.mode !== op.draft.matchMode || !parsed.data.commitAcknowledged && !parsed.data.rollbackAcknowledged) return;
    const fact = parsed.data;
    const received = op.receivedOutcome;
    // 已知终态不重建，保留原请求的失败行及清理告警；未知回执只能由同操作ACK收束。
    if (received && JSON.stringify(received.fact) === JSON.stringify(fact)) return received;
    return sqliteTableImportOutcomeSchema.parse({ operationId: fact.operationId, target: fact.target, outcome: fact.commitAcknowledged ? 'committed' : 'rolled-back', counts: sqliteImportOutcomeCounts(fact), fact, message: sqliteImportFactMessage(fact), cleanupWarning: true, ...(!fact.commitAcknowledged && received?.operationId === fact.operationId && received.failure ? { failure: received.failure } : {}) });
  }
  /** 事件只更新已settle请求的准确回执，提交通知仍由finish在所有原收尾完成后单次发送。 */
  function reconcileAcknowledged(op: Operation): SqliteTableImportOutcome | undefined {
    if (!op.resultReceived) return;
    const value = confirmedFailureOutcome(op); if (!value) return;
    if (value.fact.commitAcknowledged) op.committed = value;
    if (mounted.current && generation.current === op.generation) {
      replace({ ...op.draft, preview: undefined, confirmation: '', outcome: value, locked: value.fact.commitAcknowledged });
      setMessage(value.fact.commitAcknowledged ? sqliteImportCommittedMessage(value.fact) : sqliteImportFactMessage(value.fact));
    }
    return value;
  }
  /** 预览一次性消费，已确认COMMIT独立于晚取消和刷新；未知批次绝不自动重放。 */
  function apply(): void {
    const chosen = draft.preview;
    if (!editable() || !chosen?.ok || owner.source.readOnly || draft.inspection?.readOnly || draft.confirmation !== chosen.confirmation || consumed.current.has(chosen.previewId)) return;
    if (Date.parse(chosen.expiresAt) <= Date.now()) { setError(text.expired); return; }
    const op = begin('apply', draft, chosen.records); if (!op) return; consumed.current.add(chosen.previewId);
    op.promise = (async () => {
      try {
        if (!accepts(op)) return; op.sent = true; const value = sqliteTableImportOutcomeSchema.parse(await owner.services.apply({ previewId: chosen.previewId, confirmation: chosen.confirmation, taskId: op.id! }));
        if (!sameTarget(value.target) || value.fact.requestedRows !== op.expectedRows || value.fact.conflict?.mode !== op.draft.matchMode) throw Error(text.invalid);
        if (op.fact) assertSqliteImportWriteFactTransition(op.fact, value.fact);
        // 请求已取得可信终态；元数据释放仍在等待时，也不能再向已结束的任务发取消。
        op.fact = value.fact; op.receivedOutcome = value; op.resultReceived = true;
        if (value.fact.commitMayHaveBeenSent || value.fact.phase === 'unknown') op.commitBoundary = true;
        if (value.fact.commitAcknowledged) op.committed = value;
        if (chosen.review && value.outcome === 'committed' && !value.cleanupWarning && accepts(op)) {
          setReview(committedTransferReview(chosen.review, value.counts.insert + value.counts.update, value.fact.conflict?.counts));
        }
        if (mounted.current && generation.current === op.generation) { replace({ ...op.draft, preview: undefined, confirmation: '', outcome: value, locked: value.fact.commitAcknowledged || value.outcome === 'unknown' }); setMessage(value.fact.commitAcknowledged ? sqliteImportCommittedMessage(value.fact) : value.outcome === 'unknown' ? text.unknown : value.message); }
      } catch (reason) {
        const confirmed = confirmedFailureOutcome(op);
        // transport已settle并不代表release已完成；保持原busy等待，同时禁止旧Stop再取消终结任务。
        if (op.sent) op.resultReceived = true;
        if (confirmed?.fact.commitAcknowledged) op.committed = confirmed;
        if (mounted.current && generation.current === op.generation) {
          replace({ ...op.draft, preview: undefined, confirmation: '', ...(confirmed ? { outcome: confirmed } : {}), locked: confirmed ? confirmed.fact.commitAcknowledged : op.sent });
          setMessage(confirmed ? confirmed.fact.commitAcknowledged ? sqliteImportCommittedMessage(confirmed.fact) : confirmed.message : op.sent ? text.unknown : ''); report(reason);
        }
      }
      finally { await releaseOne('previewId', chosen.previewId).catch(report); await finish(op); }
    })();
  }
  /** 关闭只处理原owner，等待真实任务与取消ACK后再释放所有准确能力。 */
  function close(confirmed = false): void {
    if (!localCurrent() || closing || presetOperation.current) return;
    if (!confirmed && !draft.outcome?.fact.commitAcknowledged && (!!draft.file || !!draft.inspection || !!draft.networkProfile || draft.locked)) { setDiscard(true); return; }
    const token = generation.current, epoch = propsEpoch.current; setClosing(true); closed.current = true; const active = operation.current; stop(active);
    void (async () => { if (active?.promise) await active.promise; if (active?.cancel) await active.cancel; await releaseAll(true); if (mounted.current && generation.current === token && propsEpoch.current === epoch && closedProps.current.source === owner.source && closedProps.current.services === owner.services && closedProps.current.initialSource === owner.initialSource) { owner.callbacks.onDirtyChange?.(false); owner.callbacks.onClose(); } })().catch(reason => { closed.current = false; if (mounted.current) setClosing(false); report(reason); });
  }
  useEffect(() => {
    mounted.current = true;
    if (owner.initialSource && seed?.success) owner.callbacks.onDirtyChange?.(true);
    const unsubscribeSource = owner.source.subscribe(() => { invalid.current = true; if (mounted.current) setStale(true); stop(); });
    const unsubscribe = owner.services.subscribe(event => {
      const op = operation.current; if (!op || event.taskId !== op.id) return;
      if (op.kind === 'apply' && event.sqliteWrite) {
        const parsed = sqliteImportWriteFactSchema.safeParse(event.sqliteWrite);
        if (!parsed.success || !sameTarget(parsed.data.target) || parsed.data.requestedRows !== op.expectedRows || parsed.data.conflict?.mode !== op.draft.matchMode) return;
        try { if (op.fact) assertSqliteImportWriteFactTransition(op.fact, parsed.data); } catch { return; }
        op.fact = parsed.data;
        if (parsed.data.commitMayHaveBeenSent || parsed.data.phase === 'commit-pending' || parsed.data.phase === 'unknown') op.commitBoundary = true;
        reconcileAcknowledged(op);
      }
      // 来源撤权、旧stop闭包、关闭和卸载都必须尊重已观察的COMMIT单向边界。
      if (!owner.source.current()) { invalid.current = true; if (mounted.current) setStale(true); stop(op); }
      if (mounted.current) {
        // 迟到进度不能把已确认COMMIT/ROLLBACK重新描述为等待提交；原事实始终优先。
        if (op.fact?.commitAcknowledged) setMessage(sqliteImportCommittedMessage(op.fact));
        else if (op.fact?.rollbackAcknowledged) setMessage(sqliteImportFactMessage(op.fact));
        else if (op.kind === 'apply' && op.resultReceived && (!op.receivedOutcome || op.receivedOutcome.outcome === 'unknown')) setMessage(text.unknown);
        else if (op.commitBoundary) setMessage(text.commitBoundary);
        setProgress(event);
      }
    });
    return () => { mounted.current = false; generation.current++; unsubscribeSource(); unsubscribe(); stop(); if (!operation.current) void releaseAll(true).catch(report); owner.callbacks.onDirtyChange?.(false); };
  }, []);
  useEffect(() => { const now = Date.now(), deadlines = [draft.inspection?.expiresAt, draft.preview?.ok ? draft.preview.expiresAt : undefined].filter((value): value is string => !!value).map(Date.parse).filter(value => Number.isFinite(value) && value > now); if (!deadlines.length) return; const timer = setTimeout(() => tick(value => value + 1), Math.max(1, Math.min(...deadlines) - now + 1)); return () => clearTimeout(timer); }, [draft.preview, draft.inspection, timeRevision]);
  const valid = current(), disabled = busy || closing || presetBusy || !valid || draft.locked, inspection = draft.inspection, selected = draft.preview?.ok ? draft.preview : undefined;
  const configurationDisabled = disabled || !!owner.initialSource;
  const inspectionExpired = !!inspection && Date.parse(inspection.expiresAt) <= Date.now(), previewExpired = !!selected && Date.parse(selected.expiresAt) <= Date.now();
  const matchingKeys = owner.initialSource ? [] : inspection?.matchKeys ?? [];
  const mappedTargets = new Set(draft.mapping.filter(row => row.source !== null && row.target).map(row => row.target));
  const writableTargets = inspection?.columns.filter(column => !column.primary && mappedTargets.has(column.name)) ?? [];
  const keyOptions = matchingKeys.map(key => {
    const names = new Set(key.parts.map(part => part.name));
    const enabled = key.parts.every(part => mappedTargets.has(part.name)) &&
      (draft.matchMode === 'skip-existing' || writableTargets.some(column => !names.has(column.name)));
    return { key, enabled };
  });
  const matchSelection = draft.matchMode && draft.matchKeyId && keyOptions.some(option => option.enabled && option.key.id === draft.matchKeyId)
    ? { mode: draft.matchMode, keyId: draft.matchKeyId } : undefined;
  let networkOptions: SqliteNetworkImportConfiguration | undefined;
  if (databaseSource && inspection?.transferKinds && !inspectionExpired && databaseVersion === draft.networkSourceVersion && (!draft.matchMode || matchSelection)) {
    const matchedKey = matchSelection && matchingKeys.find(key => key.id === matchSelection.keyId);
    const configuration = sqliteNetworkImportConfigurationSchema.safeParse({ source: databaseSource, target: inspection.target,
      mapping: draft.mapping.flatMap(({ source, target, kind }) => source !== null && target ? [{ source, target, kind }] : []),
      ...(matchSelection && matchedKey ? { conflict: { mode: matchSelection.mode, key: matchedKey } } : {}) });
    if (configuration.success) try {
      verifySqliteNetworkImportConfiguration(configuration.data, inspection);
      networkOptions = configuration.data;
    } catch { /* 保存前须先具备完整的映射；预检仍可显示原诊断。 */ }
  }
  const renderedOperation = operation.current;
  let canSavePreset = false;
  if (!owner.databaseFamily && !owner.initialSource && inspection && !inspectionExpired && draft.mapping.length > 0) {
    try { capturePreset(); canSavePreset = true; } catch { /* 仍可在原预检流程查看映射诊断。 */ }
  }
  const validWorkbook = draft.format !== 'xlsx' || (draft.workbooks ?
    draft.workbooks.files.every(file => file.sheets?.some(sheet => sheet.id === draft.sheetIds?.[file.token])) &&
      excelImportOptionsSchema.safeParse({ ...draft.excelOptions, sheetId: draft.sheetIds?.[draft.workbooks.files[0]?.token] }).success
    : excelImportOptionsSchema.safeParse(draft.excelOptions).success);
  const validCsv = draft.format !== 'csv' || validCsvRange({ csvHasHeader: draft.header, ...csvRangeOption(draft.csvRowRange) });
  if (review && reviewAfter && !busy && !error) return <SqliteNetworkTransferReview transfer={review} back={() => close()}/>;
  return <Modal title={owner.databaseFamily ? databaseText.title : text.title} wide onClose={() => close()}><div className="modal-content sqlite-table-import" aria-busy={busy || closing || presetBusy}>
    <p>{owner.source.target.connectionId} / {owner.source.target.database} / {owner.source.target.table}</p><UsageHelp><p>{owner.databaseFamily ? databaseText.note : text.inspectHint}</p>{owner.databaseFamily && <p>{databaseText.jsonb}</p>}<p>{text.mappingHint}</p><p>{draft.format === 'xml' ? draft.xmlOptions?.documentResult === undefined ? xmlImportZh.hint : xmlImportZh.documentHint : text.nullHint}</p><p>{text.triggerHint}</p></UsageHelp>{owner.source.readOnly && <p className="warning-text">{text.readonly}</p>}{(!valid || stale) && !draft.outcome?.fact.commitAcknowledged && <ErrorBox message={text.stale}/>}
    {owner.databaseFamily ? <>
      {owner.initialDatabase && <p>{owner.initialDatabase.mapping ? networkProfileText.comparisonDraft : compareText.transferDraftFromTree}</p>}
      <TransferNamedProfiles kind="sqlite_network" options={networkOptions} disabled={configurationDisabled || owner.source.readOnly}
        allowApply={!owner.initialDatabase} limits={dataTransferProfileLimits} text={networkProfileText}
        list={listNetworkProfiles} mutate={mutateNetworkProfiles} onApply={applyNetworkProfile}/>
      <SqliteDatabaseImportSource key={databaseSeed?.id} initial={databaseSeed?.source} family={owner.databaseFamily}
        disabled={configurationDisabled} fixedEndpoint={!!owner.initialDatabase} onChange={configureDatabase}/>
      <button type="button" disabled={disabled || !databaseSource} onClick={inspect}>{databaseText.inspect}</button>
      {draft.networkProfile && !inspection && <button type="button" disabled={disabled} onClick={() => {
        if (!editable()) return;
        replace({ ...draft, networkProfile: undefined }); setError(''); setMessage('');
      }}>{networkProfileText.discard}</button>}
    </> : <>
    <div className="form-grid"><Field label={text.format}><select aria-label={text.format} value={draft.format} disabled={configurationDisabled} onChange={event => configure({ format: event.target.value as Draft['format'] })}><option value="csv">CSV</option><option value="json">JSON</option><option value="txt">{txtImportZh.format}</option><option value="xlsx">{excelImportZh.format}</option><option value="xml">XML</option></select></Field><Field label={text.encoding}><select aria-label={text.encoding} value={draft.encoding} disabled={configurationDisabled || draft.format === 'xml' || draft.format === 'xlsx'} onChange={event => configure({ encoding: event.target.value as Draft['encoding'] })}><option value="utf8">UTF-8</option><option value="utf16le">UTF-16 LE</option><option value="gb18030">GB18030</option></select></Field>{draft.format === 'csv' && <><Field label={text.delimiter}><select aria-label={text.delimiter} value={draft.delimiter} disabled={configurationDisabled} onChange={event => configure({ delimiter: event.target.value as Draft['delimiter'] })}>{csvImportDelimiters.map(value => <option value={value} key={value}>{value === '\t' ? 'Tab' : value}</option>)}</select></Field><label><input type="checkbox" aria-label={text.header} checked={draft.header} disabled={configurationDisabled} onChange={event => configure({ header: event.target.checked, csvRowRange: importRangeAfterHeaderChange(event.target.checked, draft.csvRowRange) })}/>{text.header}</label>
      <ImportRecordRangeFields hasHeader={draft.header} range={draft.csvRowRange} disabled={configurationDisabled}
        onChange={csvRowRange => configure({ csvRowRange })}/></>}{draft.format === 'xlsx' && (draft.workbooks ? <>
      <ExcelBatchSheetFields batch={draft.workbooks} selected={draft.sheetIds ?? {}} disabled={configurationDisabled} labelFor={text.workbookSheet}
        onSelect={(fileToken, sheetId) => configure({ sheetIds: { ...draft.sheetIds, [fileToken]: sheetId } })}/>
      <ExcelImportSettingsFields options={draft.excelOptions} disabled={configurationDisabled}
        onChange={settings => configure({ excelOptions: { ...draft.excelOptions, ...settings } })}/>
    </> : <ExcelImportFields fileToken={draft.file?.token} options={draft.excelOptions} disabled={configurationDisabled}
      frozen={!!owner.initialSource} onChange={excelOptions => configure({ excelOptions })}/>)}
      {draft.format === 'txt' && <TxtImportFields options={draft.txtOptions} disabled={configurationDisabled} onChange={txtOptions => configure({ txtOptions })}/>}{draft.format === 'xml' && <SqliteXmlImportFields options={draft.xmlOptions} disabled={configurationDisabled} onChange={xmlOptions => configure({ xmlOptions })}/>}</div>
    {!validCsv && <ErrorBox message={csvRangeInvalid}/>}
    <div className="sqlite-import-actions"><button type="button" disabled={configurationDisabled} onClick={() => choose()}>{draft.file ? text.chooseAgain : text.choose}</button>
      {owner.services.chooseBatch && <button type="button" disabled={configurationDisabled} onClick={() => choose(true)}>{text.chooseBatch}</button>}<span aria-label={text.source}>{draft.file?.name ?? text.noFile}</span><button type="button" disabled={disabled || !draft.file || !validCsv || !validWorkbook} onClick={inspect}>{text.inspect}</button></div></>}
    {!owner.initialSource && !owner.databaseFamily && <details><summary>{presetsText.title}</summary>
      <ImportPresets source={JSON.stringify([owner.source.id, draft.file?.token, inspection?.inspectionId, draft.mapping, draft.preset])}
        busy={busy || closing || !valid || draft.locked} canSave={canSavePreset} isCurrent={current}
        supports={value => 'sqliteMapping' in value} applyHint={presetsText.sqliteApplyHint}
        capture={capturePreset} onApply={applyPreset} onActivity={presetActivity}/>
    </details>}
    {draft.preset && <button type="button" disabled={disabled} onClick={() => configure({})}>{presetsText.cancelApply}</button>}
    {inspection && <><p>{inspection.transferKinds ? databaseText.records(inspection.records) : draft.format === 'xml' && draft.xmlOptions?.documentResult !== undefined ? xmlImportZh.documentRecords(inspection.records) : text.records(inspection.records)} · {inspection.strict ? text.strict : ''}</p><p className="muted small">{inspection.transferKinds ? databaseText.digest : inspection.files ? text.batchHash : text.sourceHash}：{inspection.source.sha256}</p>
      {inspection.files && <><p>{text.batchHint}</p><ol aria-label={text.batchFiles}>
        {inspection.files.map((file, index) => <li key={index}>{file.name}{file.sheet ? ' · ' + file.sheet : ''} · {text.records(file.records)}</li>)}
      </ol></>}<details><summary>{text.targetColumns}</summary><ul>{inspection.columns.map(column => <li key={column.name}>{column.name} · {column.declaredType} · {text.affinity} {column.affinity} · {column.nullable ? text.nullable : text.notNull} · {column.hasDefault ? text.hasDefault : text.noDefault}{column.generated ? ' · ' + text.generated : ''}</li>)}</ul></details>
      <section aria-label={text.mapping}>
        <h3>{text.mapping}</h3>
        <ImportMappingActions disabled={disabled || inspectionExpired} onAction={remap}/>
        <button type="button" disabled={disabled || inspectionExpired || draft.mapping.length >= sqliteTableImportLimits.mapping} onClick={addMapping}>{text.addMapping}</button>
        {draft.mapping.map((row, index) => {
          const sourceIndex = row.source === null ? -1 : inspection.sourceColumns.indexOf(row.source);
          const transferKind = inspection.transferKinds?.[sourceIndex];
          const targetColumn = inspection.columns.find(column => column.name === row.target);
          const canUseJsonb = transferKind === 'text' && !!targetColumn && sqliteTableImportJsonbTarget(targetColumn, inspection.strict);
          const kinds = transferKind ? [[transferKind, text.kinds[transferKind]]] : Object.entries(text.kinds);
          return <div className="sqlite-import-mapping" key={row.id}>
            <select aria-label={text.sourceColumn(index + 1)} value={sourceIndex < 0 ? '' : 's' + sourceIndex}
              disabled={disabled || inspectionExpired} onChange={event => sourceAt(row, event.target.value)}>
              <option value="">{text.noSource}</option>
              {inspection.sourceColumns.map((name, at) => <option key={at} value={'s' + at}>{name || text.emptySource}</option>)}
            </select>
            <select aria-label={text.target(row.source ?? text.noSource)} value={row.target}
              disabled={disabled || inspectionExpired || row.source === null} onChange={event => mappingAt(row, { target: event.target.value })}>
              <option value="">{text.exclude}</option>
              {inspection.columns.map(column => <option key={column.name} value={column.name} disabled={column.generated}>
                {column.name}{column.generated ? ' · ' + text.generated : ''}
              </option>)}
            </select>
            <select aria-label={text.kind(row.source ?? text.noSource)} value={row.kind}
              disabled={disabled || inspectionExpired || !row.target || (!!inspection.transferKinds && !canUseJsonb)}
              onChange={event => mappingAt(row, { kind: event.target.value as Mapping['kind'] })}>
              {kinds.map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}
              {canUseJsonb && <option value="jsonb">{text.jsonb}</option>}
            </select>
            <button type="button" aria-label={text.removeMapping(index + 1)} disabled={disabled || inspectionExpired} onClick={() => removeMapping(row)}>×</button>
          </div>;
        })}
      </section>
      {matchingKeys.length > 0 && <>
        <div className="form-grid">
          <Field label={conflictText.mode}><select aria-label={conflictText.mode} value={draft.matchMode ?? ''}
            disabled={disabled || inspectionExpired} onChange={event => changeMatching((event.target.value || undefined) as Draft['matchMode'])}>
            <option value="">{conflictText.insert}</option>
            <option value="skip-existing">{conflictText.skipExisting}</option>
            <option value="upsert">{conflictText.upsert}</option>
            <option value="update-existing">{conflictText.updateExisting}</option>
          </select></Field>
          {draft.matchMode && <Field label={conflictText.key}><select aria-label={conflictText.key} value={draft.matchKeyId ?? ''}
            disabled={disabled || inspectionExpired} onChange={event => changeMatching(draft.matchMode, event.target.value || undefined)}>
            <option value="">{conflictText.chooseKey}</option>
            {keyOptions.map(({ key, enabled }) => <option key={key.id} value={key.id} disabled={!enabled}>
              {key.name} ({key.parts.map(part => part.name).join(', ')})
            </option>)}
          </select></Field>}
        </div>
        {draft.matchMode && <p className="muted small">{keyOptions.some(option => option.enabled) ? text.conflictHint : text.conflictMappingHint}</p>}
      </>}
      <details><summary>{text.sample}</summary>{inspection.sampleOmitted && <p>{inspection.transferKinds ? databaseText.sample : text.sampleLimit}</p>}<div className="sqlite-import-scroll"><table aria-label={text.sample}><thead><tr>{inspection.sourceColumns.map(name => <th key={name}>{name}</th>)}</tr></thead><tbody>{inspection.sample.map((row, index) => <tr key={index}>{inspection.sourceColumns.map(name => <td key={name}>{!Object.hasOwn(row, name) ? draft.format === 'xml' ? text.null : text.missing : row[name] === null ? text.null : row[name] === '' ? text.empty : typeof row[name] === 'object' ? JSON.stringify(row[name]) : String(row[name])}</td>)}</tr>)}</tbody></table></div></details>
    </>}
    {draft.preview && <section aria-label={text.report}><h3>{text.report}</h3><p>{text.reportSummary(draft.preview.report.checkedRecords, draft.preview.records, draft.preview.report.invalidRecords, draft.preview.report.issueCount)}</p>{draft.preview.report.truncated && <p className="warning-text">{text.reportTruncated(draft.preview.report.issues.length, draft.preview.report.issueCount)}</p>}{!draft.preview.report.complete && <p className="warning-text">{text.reportPartial}</p>}<div className="sqlite-import-scroll"><table><thead><tr><th>{text.reportRow}</th><th>{text.reportColumn}</th><th>{text.reportReason}</th></tr></thead><tbody>{draft.preview.report.issues.map((issue, index) => <tr key={index}><td>{issue.record ?? ''}</td><td>{[issue.source, issue.target].filter(Boolean).join(' → ')}</td><td>{issue.code} · {issue.message}</td></tr>)}</tbody></table></div>{draft.preview.warnings.map((warning, index) => <p key={index} className="warning-text">{warning}</p>)}{selected && <><p>{draft.matchMode ? text.conflictPreviewHint : text.previewHint}</p><pre aria-label={draft.matchMode ? text.conflictPreviewTitle : text.previewTitle}>{selected.sql}</pre><Field label={text.confirmationHint(selected.confirmation)}><input aria-label={text.confirmation} value={draft.confirmation} disabled={disabled || previewExpired} onChange={event => { if (editable() && draft.preview === selected) replace({ ...draft, confirmation: event.target.value }); }}/></Field></>}</section>}
    {selected?.review && !previewExpired && !owner.source.readOnly && !inspection?.readOnly &&
      <label><input type="checkbox" disabled={disabled} checked={reviewAfter}
        onChange={event => { if (editable()) setReviewAfter(event.target.checked); }}/>{compareText.reviewAfterCreation}</label>}
    {review && !error && <button type="button" disabled={busy || closing} onClick={() => setReviewAfter(true)}>{compareText.reviewExisting}</button>}
    {draft.outcome && <details aria-label={text.factTitle}><summary>{text.phases[draft.outcome.fact.phase]}</summary><dl><dt>{text.factOperation}</dt><dd>{draft.outcome.operationId}</dd><dt>{text.factTarget}</dt><dd>{draft.outcome.target.connectionId} / {draft.outcome.target.database} / {draft.outcome.target.table}</dd><dt>{text.factRequested}</dt><dd>{draft.outcome.fact.requestedRows}</dd><dt>{text.factApplied}</dt><dd>{draft.outcome.fact.appliedRows}</dd></dl></details>}
    {draft.outcome?.failure && <table aria-label={text.failure}><thead><tr><th>{text.reportRow}</th><th>{text.reportColumn}</th><th>{text.reportReason}</th></tr></thead><tbody><tr><td>{draft.outcome.failure.record ?? ''}</td><td>{[draft.outcome.failure.source, draft.outcome.failure.target].filter(Boolean).join(' → ')}</td><td>{draft.outcome.failure.code} · {draft.outcome.failure.message}</td></tr></tbody></table>}
    {(previewExpired || !selected && inspectionExpired) && <ErrorBox message={text.expired}/>} {selected && !previewExpired && inspectionExpired && <p className="info-strip">{text.inspectionExpiredPreviewValid}</p>}<ErrorBox message={error}/>{message && <p role="status">{message}</p>}{progress && <p role="status">{progress.message}{progress.rows === undefined ? '' : ' · ' + progress.rows}<progress max={100} value={progress.progress}/></p>}{busy && <Spinner text={text.working}/>} {discard && <p className="warning-text">{text.discard}</p>}
  </div><footer className="modal-footer">{discard ? <><button type="button" disabled={closing} onClick={() => { if (localCurrent()) setDiscard(false); }}>{text.keep}</button><button type="button" disabled={closing} onClick={() => close(true)}>{text.discardClose}</button></> : <><button type="button" disabled={closing || presetBusy} onClick={() => close()}>{text.close}</button><span className="grow"/>{busy && renderedOperation?.id && <button type="button" disabled={renderedOperation.commitBoundary || renderedOperation.resultReceived || renderedOperation.fact?.commitAcknowledged || renderedOperation.fact?.rollbackAcknowledged} title={renderedOperation.fact?.commitAcknowledged ? sqliteImportCommittedMessage(renderedOperation.fact) : renderedOperation.fact?.rollbackAcknowledged ? sqliteImportFactMessage(renderedOperation.fact) : renderedOperation.commitBoundary ? text.commitBoundary : undefined} onClick={() => { if (localCurrent() && operation.current === renderedOperation) stop(renderedOperation); }}>{text.stop}</button>}<button type="button" disabled={disabled || !inspection || inspectionExpired || (!!draft.matchMode && !matchSelection)} onClick={preview}>{text.preview}</button><button type="button" className="primary" disabled={disabled || !selected || previewExpired || owner.source.readOnly || inspection?.readOnly || draft.confirmation !== selected.confirmation || consumed.current.has(selected.previewId)} onClick={apply}>{text.apply}</button></>}</footer></Modal>;
}
