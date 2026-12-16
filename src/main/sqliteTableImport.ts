import { csvRangeOption } from '../shared/csvImport';
import { createHash, randomUUID } from 'node:crypto';
import { lstat, realpath, stat } from 'node:fs/promises';
import { basename } from 'node:path';
import type { BigIntStats } from 'node:fs';
import type { DataRow, SqliteConnectionProfile } from '../shared/contracts';
import type { ImportFileInspectInput } from '../shared/importNewTable';
import { inspectImportFile, readVerifiedImportRecords } from '../engine/importNewTableSource';
import { SqliteDriverError, type SqliteDriverSession } from '../engine/sqlite/session';
import { SqliteJsonTransferWriter } from '../engine/sqlite/jsonTransfer';
import type { SqliteFileIdentity, SqliteValue } from '../engine/sqlite/protocol';
import { quoteSqliteIdentifier as quote, readSqliteBrowseKeys, readSqliteTableCatalogue, sqliteExactTextProjection, type SqliteTableCatalogue, type SqliteTableBrowseControl } from './sqliteTableBrowse';
import type { SqliteTransferDestination, SqliteTransferSnapshot } from '../engine/sqliteTransferSnapshot';
import { readSqliteTransferUniqueKeys, SqliteTransferKeyLimitError } from './sqliteTableTransferKeys';
import { sqliteEditParameter } from './sqliteTableEdit';
import { buildSqliteImportStatements, sqliteColumnAcceptsTypedRecord, sqliteRecordImportLimits, type SqliteTableImportConvertedRow, type SqliteTableImportInspectRecordsInput, type SqliteTableImportPreviewRecordsInput } from '../shared/sqliteTableImport';
import { sqliteImportConflictStart, sqliteImportMatchKeySchema, sqliteImportOutcomeCounts, type SqliteImportMatchKey, buildSqliteTableImportPlan, SqliteTableImportMappingError, sqliteTableImportAffinity, sqliteTableImportIssue, sqliteTableImportLimits as limits, sqliteTableImportMessages as text, type SqliteTableImportColumn, type SqliteTableImportInspectInput, type SqliteTableImportInspectOutput, type SqliteTableImportPreviewInput, type SqliteTableImportPreviewOutput, type SqliteTableImportApplyInput, type SqliteTableImportReleaseInput, type SqliteTableImportReport, type SqliteTableImportIssue, type SqliteTableImportOutcome, type SqliteImportWriteFact } from '../shared/sqliteTableImport';

export interface SqliteImportWorkbook { sheetId: string; name: string; source: SqliteTableImportInspectOutput['source']; }
export interface SqliteTableImportInspectRequest extends SqliteTableImportInspectInput {
  filePath: string; batchPaths?: readonly string[]; batchWorkbooks?: readonly SqliteImportWorkbook[]; assertCurrent(): void;
}
export interface SqliteTransferFile extends SqliteTransferDestination { source: SqliteTransferSnapshot['source']; }
export interface SqliteTableImportPreviewRequest extends SqliteTableImportPreviewInput { assertCurrent(): void; snapshotFile?: SqliteTransferFile; }
export interface SqliteTableImportApplyRequest extends SqliteTableImportApplyInput { operationId: string; assertCurrent(): void; recordWriteFact(fact: SqliteImportWriteFact): void; snapshotFile?: SqliteTransferFile; }
export interface SqliteTableImportControl extends SqliteTableBrowseControl { signal: AbortSignal; progress(records: number): void; }
export interface SqliteTableImportApplyControl extends SqliteTableImportControl { beginCommit(): void; }
export interface SqliteImportFileIdentity { device: string; inode: string; size: string; modified: string; changed: string; }
type SourceIdentity = SqliteImportFileIdentity;
export type SqliteImportFileInput = ImportFileInspectInput & { filePath: string };
export interface SqliteImportFileScan { source: SqliteTableImportInspectOutput['source']; records: number; sourceColumns: string[]; sample: DataRow[]; sampleOmitted: boolean; }
interface SqliteImportMember { filePath: string; fileIdentity: SourceIdentity; source: SqliteImportFileScan['source']; records: number; workbook?: SqliteImportWorkbook }
export interface SqliteImportTarget {
  target: SqliteTableImportInspectOutput['target']; profile: SqliteConnectionProfile; identity: SqliteFileIdentity;
  schemaVersion: string; catalogue: SqliteTableCatalogue; columns: SqliteTableImportColumn[]; strict: boolean;
  matchKeys?: SqliteImportMatchKey[];
}
interface ImportSourceData extends SqliteImportTarget, SqliteImportFileScan {}
interface FileImportData extends ImportSourceData {
  file: Omit<SqliteTableImportInspectRequest, 'assertCurrent' | 'batchPaths' | 'batchWorkbooks' | 'workbookBatch'>;
  fileIdentity: SourceIdentity; members?: SqliteImportMember[]; typed?: never; transferKinds?: never;
}
interface TypedImportData extends ImportSourceData {
  typed: Pick<SqliteTableImportInspectRecordsInput, 'columns' | 'rows'>;
  file?: never; fileIdentity?: never; members?: never; transferKinds?: never;
}
interface DatabaseImportData extends ImportSourceData {
  transferKinds: SqliteTransferSnapshot['kinds'];
  file?: never; fileIdentity?: never; members?: never; typed?: never;
}
type ImportData = FileImportData | TypedImportData | DatabaseImportData;
type InspectionLease = { id: string; expires: number; bytes: number };
export type SqliteImportInspection = ImportData & InspectionLease;
type FileImportPlan = ReturnType<typeof buildSqliteTableImportPlan> & { transferMatchKey?: SqliteImportMatchKey };
type TypedImportPlan = ReturnType<typeof buildSqliteImportStatements> & { boundRows: SqliteValue[][]; warnings: readonly string[] };
type ImportPlan = FileImportPlan | TypedImportPlan;
type ImportPreview = { plan?: ImportPlan; report: SqliteTableImportReport };
export interface SqliteImportClaim { id: string; expires: number; bytes: number; inspection: SqliteImportInspection; plan: ImportPlan; confirmation: string; confirmed: boolean; }
class SourceChanged extends Error { constructor() { super('SQLite导入源文件已变化，请重新检查文件'); } }
class TargetChanged extends Error { constructor() { super('SQLite导入目标实际文件身份已变化'); } }
const integer = (value: SqliteValue | undefined) => { if (!value || typeof value !== 'object' || value.type !== 'integer') throw Error('SQLite导入目录整数无效'); return value.value; };
const fileIdentity = (value: BigIntStats): SourceIdentity => ({ device: String(value.dev), inode: String(value.ino), size: String(value.size), modified: String(value.mtimeNs), changed: String(value.ctimeNs) });
const equal = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);

/** 原文件能力还须绑定真实对象，SHA相同的新inode不能借用旧检查。 */
async function sourceIdentity(path: string, control: Pick<SqliteTableBrowseControl, 'check'>): Promise<SourceIdentity> {
  control.check(); try { const value = await lstat(path, { bigint: true }); control.check(); if (!value.isFile() || value.isSymbolicLink()) throw new SourceChanged(); return fileIdentity(value); } catch { control.check(); throw new SourceChanged(); }
}
/** 物理dev/ino覆盖硬链接；任何DB主库或固定日志对象都不能被当作导入源读取。 */
export async function assertSqliteImportSource(path: string, profile: SqliteConnectionProfile, control: Pick<SqliteTableBrowseControl, 'check'>, expected?: SourceIdentity): Promise<SourceIdentity> {
  const source = await sourceIdentity(path, control); if (expected && !equal(source, expected)) throw new SourceChanged();
  for (const suffix of ['', '-journal', '-wal', '-shm']) {
    control.check(); let value: BigIntStats;
    try { value = await stat(profile.sqlite.filePath! + suffix, { bigint: true }); } catch (reason) { control.check(); if (suffix && (reason as NodeJS.ErrnoException).code === 'ENOENT') continue; throw Error('SQLite导入目标文件或日志身份无法确认'); }
    control.check(); if (String(value.dev) === source.device && String(value.ino) === source.inode) throw Error('SQLite数据库及其日志或硬链接不能作为导入源');
  }
  return source;
}
async function assertDatabase(snapshot: SqliteImportTarget, control: Pick<SqliteTableBrowseControl, 'check'>): Promise<void> {
  control.check(); try { const path = await realpath(snapshot.profile.sqlite.filePath!); control.check(); const value = await stat(snapshot.profile.sqlite.filePath!, { bigint: true }); control.check(); if (path !== snapshot.identity.path || !value.isFile() || String(value.dev) !== snapshot.identity.device || String(value.ino) !== snapshot.identity.inode) throw Error(); } catch { control.check(); throw new TargetChanged(); }
}
async function read(driver: SqliteDriverSession, sql: string, parameters: SqliteValue[], maximum: number, control: Pick<SqliteTableBrowseControl, 'check'>): Promise<SqliteValue[][]> {
  control.check(); const rows: SqliteValue[][] = []; const value = await driver.execute(sql, { parameters, maxRows: maximum, maxBytes: 16 * 1024 * 1024, onBatch: batch => { control.check(); rows.push(...batch.rows); } }); control.check(); if (value.statements.length !== 1 || value.statements[0].truncated || value.statements[0].rows !== rows.length) throw Error('SQLite导入目标目录读取不完整'); return rows;
}

/** 只将非空的完整主键和普通唯一键列入候选。超过索引目录预算时，仍保留可确认的主键。 */
async function readImportMatchKeys(driver: SqliteDriverSession, table: string, columns: SqliteTableImportColumn[],
  primary: Awaited<ReturnType<typeof readSqliteBrowseKeys>>['primaryKey'], control: SqliteTableBrowseControl): Promise<SqliteImportMatchKey[]> {
  const nonNull = columns.filter(column => !column.nullable || column.autoGenerated).filter(column => !column.generated);
  const names = new Set(nonNull.map(column => column.name));
  const keys: SqliteImportMatchKey[] = [];
  if (primary?.length && primary.every(part => names.has(part.name))) {
    const key = sqliteImportMatchKeySchema.safeParse({ id: 'primary', name: 'PRIMARY KEY', parts: primary });
    if (key.success) keys.push(key.data);
  }
  try {
    for (const { key, parts } of await readSqliteTransferUniqueKeys(driver, table, nonNull, control)) {
      const candidate = sqliteImportMatchKeySchema.safeParse({ id: 'unique:' + key.name, name: key.name,
        parts: parts.map(part => ({ name: part.column, collation: part.collation.toUpperCase() })) });
      if (candidate.success) keys.push(candidate.data);
      if (keys.length >= 128) break;
    }
  } catch (error) { if (!(error instanceof SqliteTransferKeyLimitError)) throw error; }
  return keys;
}

/** 仅普通主表可导入；真实xinfo、STRICT和隐式INTEGER rowid自动值在独立RO快照内读取。 */
export async function readSqliteImportTarget(driver: SqliteDriverSession, profile: SqliteConnectionProfile, table: string, control: SqliteTableBrowseControl): Promise<SqliteImportTarget> {
  if (!driver.readOnly || !driver.identity || /^sqlite_/i.test(table)) throw Error('SQLite导入仅支持普通表的独立只读检查');
  let value: SqliteImportTarget | undefined, failure: unknown, failed = false;
  try {
    control.check(); await driver.execute('BEGIN'); control.check(); const schemaVersion = integer((await read(driver, 'PRAGMA main.schema_version', [], 1, control))[0]?.[0]);
    const catalogue = await readSqliteTableCatalogue(driver, table, control), flags = await read(driver, "SELECT type,wr,strict FROM pragma_table_list WHERE schema='main' AND name=? COLLATE BINARY LIMIT 2", [table], 2, control);
    if (catalogue.kind !== 'table' || flags.length !== 1 || flags[0][0] !== 'table') throw Error('SQLite视图、虚拟表和影子表不能导入');
    const { primaryKey, rowidAlias } = await readSqliteBrowseKeys(driver, table, catalogue, control);
    const auto = integer(flags[0][1]) === '1' ? undefined : rowidAlias;
    const strict = integer(flags[0][2]) === '1', columns: SqliteTableImportColumn[] = catalogue.xinfo.filter(row => integer(row[6]) !== '1').map(row => ({ name: row[1] as string, declaredType: row[2] as string, nullable: integer(row[3]) === '0', hasDefault: row[4] !== null, generated: ['2', '3'].includes(integer(row[6])), affinity: sqliteTableImportAffinity(row[2] as string, strict), ...(row[1] === auto ? { autoGenerated: true } : {}), ...(integer(row[5]) !== '0' ? { primary: true } : {}) }));
    const matchKeys = await readImportMatchKeys(driver, table, columns, primaryKey, control);
    value = { target: { connectionId: profile.id, database: 'main', table }, profile: structuredClone(profile), identity: driver.identity, schemaVersion, catalogue, columns, strict, ...(matchKeys.length ? { matchKeys } : {}) }; await assertDatabase(value, control);
  } catch (reason) { failure = reason; failed = true; }
  control.beginCleanup();
  if (driver.isUsable && driver.transaction === true) try { await driver.execute('ROLLBACK'); } catch (reason) { control.cleanupFailed(reason); failure = failed ? new AggregateError([failure, reason], 'SQLite导入检查及读快照收尾失败') : reason; failed = true; }
  else if (!driver.isClosed && driver.transaction !== false) { const reason = Error('SQLite导入检查读事务状态未知'); control.cleanupFailed(reason); failure = failed ? new AggregateError([failure, reason]) : reason; failed = true; }
  if (failed) throw failure; control.check(); return value!;
}
/** 预检两端分别开短RO快照，不在耗时源文件扫描期间持有数据库锁。 */
export async function verifySqliteImportTarget(driver: SqliteDriverSession, inspection: SqliteImportInspection, control: SqliteTableBrowseControl): Promise<void> {
  const current = await readSqliteImportTarget(driver, inspection.profile, inspection.target.table, control);
  if (!equal(current.identity, inspection.identity) || current.schemaVersion !== inspection.schemaVersion || current.catalogue.schemaKey !== inspection.catalogue.schemaKey || !equal(current.catalogue.xinfo, inspection.catalogue.xinfo) || current.strict !== inspection.strict || !equal(current.columns, inspection.columns) || !equal(current.matchKeys, inspection.matchKeys)) throw Error('SQLite原导入表目录已变化，请重新检查文件和表');
}
/** DB已正常关闭后才扫源文件，长文件检查不会持有数据库读锁。 */
export async function inspectSqliteImportFile(input: SqliteTableImportInspectRequest, target: SqliteImportTarget, expected: SourceIdentity, control: SqliteTableImportControl): Promise<FileImportData> {
  const { assertCurrent: _owner, batchPaths, batchWorkbooks, workbookBatch: _batch, ...file } = input;
  // 同一本工作簿的目录与整文件扫描必须指向相同字节，后续预检和写入继续使用原选工作表。
  const scan = async (filePath: string, identity: SourceIdentity, index: number, offset: number) => {
    const workbook = batchWorkbooks?.[index];
    const checked = await inspectSqliteImportRecords({ ...file, filePath,
      ...(workbook ? { excelOptions: { ...file.excelOptions!, sheetId: workbook.sheetId } } : {}) },
      target.profile, identity, { ...control, progress: count => control.progress(offset + count) });
    if (workbook && (checked.source.sha256 !== workbook.source.sha256 || checked.source.bytes !== workbook.source.bytes))
      throw Error('工作簿在读取目录后已变化，请重新选择');
    return checked;
  };
  const scanned = await scan(file.filePath, expected, 0, 0);
  const inspection = { ...target, file: structuredClone(file), fileIdentity: expected, ...scanned };
  if (!batchPaths) return inspection;
  if (!scanned.records || !scanned.sourceColumns.length) throw Error('第 1 个文件没有可导入的记录');
  const members: SqliteImportMember[] = [{ filePath: input.filePath, fileIdentity: expected, source: scanned.source, records: scanned.records, workbook: batchWorkbooks?.[0] }];
  const identities = new Set([JSON.stringify([expected.device, expected.inode])]);
  const fields = new Set(scanned.sourceColumns);
  let records = scanned.records, bytes = scanned.source.bytes;
  for (const [index, filePath] of batchPaths.slice(1).entries()) {
    try {
      const identity = await assertSqliteImportSource(filePath, target.profile, control);
      const key = JSON.stringify([identity.device, identity.inode]);
      if (identities.has(key)) throw Error('批次包含同一物理文件');
      identities.add(key);
      const member = await scan(filePath, identity, index + 1, records);
      if (!member.records) throw Error('没有可导入的记录');
      if (member.sourceColumns.length !== fields.size || member.sourceColumns.some(name => !fields.has(name)))
        throw Error('源字段与第一个文件不匹配');
      records += member.records; bytes += member.source.bytes;
      if (records > limits.records || !Number.isSafeInteger(bytes)) throw Error('批次超过导入预算');
      members.push({ filePath, fileIdentity: identity, source: member.source, records: member.records, workbook: batchWorkbooks?.[index + 1] });
    } catch (reason) {
      control.check();
      throw Error(`第 ${index + 2} 个文件未通过扫描。${reason instanceof Error ? reason.message : '读取失败'}`);
    }
  }
  // 对外用有序指纹表示整组，对内继续核对每份文件的真实身份及原字节。
  const sha256 = createHash('sha256').update(JSON.stringify(members.map(({ source, records, workbook }) => [source.sha256, source.bytes, records, ...(workbook ? [workbook.sheetId] : [])]))).digest('hex');
  return { ...inspection, source: { sha256, bytes }, records, sampleOmitted: true, members };
}
/** 共享严格原字节扫描，只读来源能力和最终目标检查沿同一reader及样本预算。 */
export async function inspectSqliteImportRecords(input: SqliteImportFileInput, profile: SqliteConnectionProfile, expected: SourceIdentity, control: SqliteTableImportControl): Promise<SqliteImportFileScan> {
  await assertSqliteImportSource(input.filePath, profile, control, expected);
  const inspected = await inspectImportFile({ fileToken: input.fileToken, taskId: input.taskId, format: input.format, encoding: input.encoding, ...(input.csvDelimiter === undefined ? {} : { csvDelimiter: input.csvDelimiter }), ...(input.csvHasHeader === undefined ? {} : { csvHasHeader: input.csvHasHeader }), ...csvRangeOption(input.csvRowRange), ...(input.xmlOptions ? { xmlOptions: input.xmlOptions } : {}), ...(input.txtOptions ? { txtOptions: input.txtOptions } : {}), ...(input.excelOptions ? { excelOptions: input.excelOptions } : {}), filePath: input.filePath, strictEncoding: true }, control.check, progress => { control.check(); if (progress.records > limits.records) throw Error('SQLite导入文件超过记录预算'); control.progress(progress.records); }, control.signal);
  control.check(); await assertSqliteImportSource(input.filePath, profile, control, expected);
  if (inspected.records > limits.records || inspected.columns.length > limits.sourceColumns) throw Error('SQLite导入文件记录或源列目录超过预算');
  const sample: DataRow[] = []; let sampleBytes = 2;
  for (const row of inspected.rows) {
    const size = Buffer.byteLength(JSON.stringify(row)); const valid = Object.values(row).every(cell => typeof cell !== 'string' || Buffer.byteLength(cell) <= limits.sourceValueBytes && !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(cell)) && Object.values(row).every(cell => !cell || typeof cell !== 'object' || cell.base64.length <= 4 * Math.ceil(limits.valueBytes / 3));
    if (valid && sample.length < limits.sampleRows && sampleBytes + size + (sample.length ? 1 : 0) <= limits.sampleBytes) { sampleBytes += size + (sample.length ? 1 : 0); sample.push(structuredClone(row)); }
  }
  return { source: inspected.source, records: inspected.records, sourceColumns: inspected.columns, sample, sampleOmitted: inspected.records > sample.length };
}

/** 仅有界诊断穿过公共边界，不把第三方错误、文件行值或路径带入任务概要。 */
function issue(report: SqliteTableImportReport, value: SqliteTableImportIssue): void { report.issueCount++; if (report.issues.length < limits.issues) report.issues.push(value); report.truncated = report.issueCount > report.issues.length; }
const report = (): SqliteTableImportReport => ({ checkedRecords: 0, validRecords: 0, invalidRecords: 0, issueCount: 0, issues: [], truncated: false, complete: false });

function inspectionMembers(inspection: FileImportData | DatabaseImportData, member?: SqliteImportMember): SqliteImportMember[] {
  if (member) return [member];
  if (!inspection.file) throw new SourceChanged();
  return inspection.members ?? [{
    filePath: inspection.file.filePath, fileIdentity: inspection.fileIdentity, source: inspection.source, records: inspection.records,
  }];
}

async function transferImportMember(inspection: SqliteImportInspection, file: SqliteTransferFile | undefined,
  control: SqliteTableImportControl): Promise<SqliteImportMember | undefined> {
  if (!inspection.transferKinds) return;
  if (!file || file.source.bytes !== inspection.source.bytes) throw new SourceChanged();
  const fileIdentity = await assertSqliteImportSource(file.path, inspection.profile, control);
  if (fileIdentity.device !== file.device || fileIdentity.inode !== file.inode || fileIdentity.size !== String(file.source.bytes))
    throw new SourceChanged();
  return { filePath: file.path, fileIdentity, source: file.source, records: inspection.records };
}

async function assertInspectionFiles(inspection: SqliteImportInspection, control: SqliteTableImportControl, member?: SqliteImportMember): Promise<void> {
  if (inspection.typed) return;
  for (const file of inspectionMembers(inspection, member))
    await assertSqliteImportSource(file.filePath, inspection.profile, control, file.fileIdentity);
}

/** 预检与写入按相同顺序耗尽每份文件，上一份的回读不能替代下一份的完整核验。 */
async function* readInspectedRows(inspection: FileImportData | DatabaseImportData, control: SqliteTableImportControl,
  member?: SqliteImportMember): AsyncGenerator<DataRow> {
  const options = inspection.file ?? { format: 'json' as const, encoding: 'utf8' as const };
  for (const file of inspectionMembers(inspection, member)) {
    await assertSqliteImportSource(file.filePath, inspection.profile, control, file.fileIdentity);
    let count = 0;
    for await (const row of readVerifiedImportRecords({ ...options, filePath: file.filePath, expectedSource: file.source, strictEncoding: true,
      ...(file.workbook ? { excelOptions: { ...inspection.file!.excelOptions!, sheetId: file.workbook.sheetId } } : {}) }, control.check, control.signal)) {
      if (++count > file.records) throw new SourceChanged();
      yield row;
    }
    if (count !== file.records) throw new SourceChanged();
    await assertSqliteImportSource(file.filePath, inspection.profile, control, file.fileIdentity);
  }
}

/** 预检和事务使用同一转换规则，扫描退出或取消时释放私有 SQLite 编码连接。 */
async function* readConvertedImportRows(inspection: FileImportData | DatabaseImportData, plan: FileImportPlan | undefined,
  control: SqliteTableImportControl, member?: SqliteImportMember): AsyncGenerator<SqliteTableImportConvertedRow> {
  const writer = plan?.mapping.some(item => item.kind === 'jsonb') ? new SqliteJsonTransferWriter() : undefined;
  const encodeJsonb = writer && ((value: string) => writer.encode(value));
  let record = 0;
  try {
    for await (const row of readInspectedRows(inspection, control, member)) {
      if (!plan) throw new SourceChanged();
      yield plan.convertRow(row, ++record, encodeJsonb);
    }
  } finally {
    writer?.close();
  }
}

export async function previewSqliteImport(inspection: SqliteImportInspection, input: SqliteTableImportPreviewRequest, control: SqliteTableImportControl): Promise<ImportPreview> {
  if (inspection.typed) throw Error(text.stale);
  const checked = report(); let plan: FileImportPlan | undefined;
  try {
    const member = await transferImportMember(inspection, input.snapshotFile, control);
    await assertInspectionFiles(inspection, control, member); await assertDatabase(inspection, control);
    const key = input.conflict && !inspection.file?.sourceId ? inspection.matchKeys?.find(key => key.id === input.conflict!.keyId) : undefined;
    if (input.conflict && !key) { issue(checked, sqliteTableImportIssue('invalid-match-key')); return { report: checked }; }
    const { transferKinds } = inspection;
    if (input.mapping.some(item => {
      const kind = transferKinds?.[inspection.sourceColumns.indexOf(item.source)];
      return item.kind === 'jsonb' ? kind !== 'text' : !!transferKinds && kind !== item.kind;
    })) {
      issue(checked, sqliteTableImportIssue('invalid-mapping')); return { report: checked };
    }
    if (inspection.records) try { plan = buildSqliteTableImportPlan({ target: inspection.target, columns: inspection.columns, sourceColumns: inspection.sourceColumns, mapping: input.mapping, strict: inspection.strict, ...(inspection.file?.format === 'xml' ? { missingAsNull: true } : {}),
      ...(input.conflict && key ? { conflict: { mode: input.conflict.mode, key, primaryColumns: inspection.columns.filter(column => column.primary).map(column => column.name) } } : {}) });
      if (inspection.transferKinds && key) plan = { ...plan, transferMatchKey: key };
    }
    catch (reason) { if (reason instanceof SqliteTableImportMappingError) { for (const error of reason.issues) issue(checked, error); checked.issueCount += reason.issueCount - reason.issues.length; checked.truncated = checked.issueCount > checked.issues.length; } else issue(checked, sqliteTableImportIssue('invalid-mapping')); return { report: checked }; }
    for await (const converted of readConvertedImportRows(inspection, plan, control, member)) {
      control.check(); if (checked.checkedRecords >= limits.records) { issue(checked, sqliteTableImportIssue('record-limit')); return { report: checked }; }
      checked.checkedRecords++;
      if (converted.ok) checked.validRecords++; else { checked.invalidRecords++; for (const error of converted.issues) issue(checked, error); checked.issueCount += converted.issueCount - converted.issues.length; checked.truncated = checked.issueCount > checked.issues.length; }
      if (checked.checkedRecords % 128 === 0) control.progress(checked.checkedRecords);
    }
    await assertInspectionFiles(inspection, control, member);
    checked.complete = true; if (checked.checkedRecords !== inspection.records) throw new SourceChanged();
    if (!checked.checkedRecords) issue(checked, sqliteTableImportIssue('empty-file'));
  } catch (reason) { control.check(); checked.complete = false; issue(checked, sqliteTableImportIssue(reason instanceof SourceChanged || reason instanceof Error && /变化|替换|移动/.test(reason.message) ? 'source-changed' : 'parse-error')); }
  return { ...(plan && !checked.issueCount && checked.complete ? { plan } : {}), report: checked };
}

export function inspectDatabaseSqliteImport(snapshot: SqliteTransferSnapshot, target: SqliteImportTarget): DatabaseImportData {
  const { source, sourceColumns, records, sample, sampleOmitted, kinds: transferKinds } = snapshot;
  if (target.profile.sqlite.readOnly || !records || sourceColumns.length !== transferKinds.length) throw Error(text.stale);
  return { ...target, source, sourceColumns, records, sample, sampleOmitted, transferKinds };
}

/** 已解析的原值只留在 SQLite 能力表，公开检查结果只包含摘要、映射和目录。 */
export function inspectSqliteTypedImport(input: SqliteTableImportInspectRecordsInput, target: SqliteImportTarget): TypedImportData {
  if (input.schemaKey !== target.catalogue.schemaKey || target.profile.sqlite.readOnly) throw Error(text.stale);
  const { columns, rows } = input, payload = JSON.stringify([columns, rows]);
  return { ...target, typed: { columns, rows }, source: { sha256: createHash('sha256').update(payload).digest('hex'), bytes: Buffer.byteLength(payload) },
    records: rows.length, sourceColumns: columns.map((_, index) => `c${index}`), sample: [], sampleOmitted: true };
}

/** 按真实目录核对映射和非空键，直接绑定原类型参数，避免经文本重新解释。 */
export function previewSqliteTypedImport(inspection: SqliteImportInspection, input: SqliteTableImportPreviewRecordsInput, control: SqliteTableImportControl): ImportPreview {
  if (!inspection.typed) throw Error(text.stale);
  const { columns, rows } = inspection.typed, checked = report();
  const key = inspection.matchKeys?.find(candidate => candidate.id === input.conflict.keyId);
  if (!key) { issue(checked, sqliteTableImportIssue('invalid-match-key')); return { report: checked }; }
  const available = new Map(inspection.columns.map(column => [column.name, column]));
  const mapped = columns.map(name => available.get(name));
  for (const [index, column] of mapped.entries()) if (!column || column.generated) issue(checked, sqliteTableImportIssue('invalid-mapping', { target: columns[index] }));
  if (input.conflict.mode !== 'update-existing') for (const column of inspection.columns)
    if (!columns.includes(column.name) && !column.generated && !column.nullable && !column.hasDefault && !column.autoGenerated) issue(checked, sqliteTableImportIssue('invalid-mapping', { target: column.name }));
  if (checked.issueCount) return { report: checked };
  let statements: ReturnType<typeof buildSqliteImportStatements>;
  try {
    statements = buildSqliteImportStatements(inspection.target.table, columns, { mode: input.conflict.mode, key,
      primaryColumns: inspection.columns.filter(column => column.primary).map(column => column.name) }, sqliteRecordImportLimits.columns);
  } catch (reason) {
    if (!(reason instanceof SqliteTableImportMappingError)) throw reason;
    for (const value of reason.issues) issue(checked, value);
    return { report: checked };
  }
  const matching = new Set(statements.conflict!.matchPositions), boundRows: SqliteValue[][] = [];
  for (const [index, row] of rows.entries()) {
    control.check(); const previous = checked.issueCount;
    for (const [position, value] of row.entries()) {
      const field = { record: index + 1, target: columns[position] };
      if (matching.has(position) && value.kind === 'null') issue(checked, sqliteTableImportIssue('null-match-key', field));
      else if (!sqliteColumnAcceptsTypedRecord(mapped[position]!, inspection.strict, value)) issue(checked, sqliteTableImportIssue('unsafe-affinity', field));
    }
    checked.checkedRecords++;
    if (checked.issueCount === previous) { checked.validRecords++; boundRows.push(row.map(sqliteEditParameter)); } else checked.invalidRecords++;
  }
  checked.complete = true;
  return { ...(checked.issueCount ? {} : { plan: { ...statements, boundRows, warnings: [text.triggers] } }), report: checked };
}

async function* readImportParameters(inspection: SqliteImportInspection, plan: ImportPlan, control: SqliteTableImportControl,
  member?: SqliteImportMember): AsyncGenerator<SqliteTableImportConvertedRow> {
  if ('boundRows' in plan) {
    for (const parameters of plan.boundRows) yield { ok: true, parameters };
    return;
  }
  if (inspection.typed) throw Error(text.stale);
  yield* readConvertedImportRows(inspection, plan, control, member);
}

/** 来源和预检能力独立TTL，已claim任务只持准确强引用，不再因TTL中断其原事务。 */
export class SqliteTableImports {
  private readonly inspections = new Map<string, SqliteImportInspection>(); private readonly previews = new Map<string, SqliteImportClaim>(); private bytes = 0;
  private readonly pendingInspections = new Map<SqliteImportInspection, number>();
  private readonly revokedInspections = new WeakSet<SqliteImportInspection>();
  private dropPreview(id: string): void { const value = this.previews.get(id); if (value) { this.bytes -= value.bytes; this.previews.delete(id); } }
  /** 自然TTL仅移除新领取资格；显式撤销必须同时命中仍在扫描、已不在领取Map里的准确对象。 */
  private dropInspection(id: string, children: boolean): void {
    const value = this.inspections.get(id);
    if (children) {
      if (value) this.revokedInspections.add(value);
      for (const pending of this.pendingInspections.keys()) if (pending.id === id) this.revokedInspections.add(pending);
      for (const preview of this.previews.values()) if (preview.inspection.id === id) this.dropPreview(preview.id);
    }
    if (value) { if (!this.pendingInspections.has(value)) this.bytes -= value.bytes; this.inspections.delete(id); }
  }
  /** 过期但仍在途的快照继续占原64个/64MiB预算，不能以TTL删除Map来隐去强引用的成本。 */
  private inspectionCount(): number { let count = this.inspections.size; for (const value of this.pendingInspections.keys()) if (this.inspections.get(value.id) !== value) count++; return count; }
  private prune(): void { for (const value of this.previews.values()) if (value.expires <= Date.now()) this.dropPreview(value.id); for (const value of this.inspections.values()) if (value.expires <= Date.now()) this.dropInspection(value.id, false); }
  publish(value: ImportData): SqliteTableImportInspectOutput {
    this.prune(); const bytes = Buffer.byteLength(JSON.stringify(value)); if (this.inspectionCount() >= limits.inspections || this.bytes + bytes > limits.previewBytes) throw Error('SQLite导入来源预算已满，请释放旧来源');
    const inspection = { ...value, id: randomUUID(), expires: Date.now() + limits.previewLifetimeMs, bytes }; this.inspections.set(inspection.id, inspection); this.bytes += bytes;
    return { inspectionId: inspection.id, target: { ...inspection.target }, source: { ...inspection.source }, sourceColumns: [...inspection.sourceColumns], sample: structuredClone(inspection.sample), sampleOmitted: inspection.sampleOmitted, records: inspection.records, columns: structuredClone(inspection.columns), strict: inspection.strict, readOnly: inspection.profile.sqlite.readOnly, expiresAt: new Date(inspection.expires).toISOString(),
      ...(inspection.matchKeys && !inspection.file?.sourceId ? { matchKeys: structuredClone(inspection.matchKeys) } : {}),
      ...(inspection.transferKinds ? { transferKinds: [...inspection.transferKinds] } : {}),
      ...(inspection.members ? { files: inspection.members.map(file => ({ name: basename(file.filePath), records: file.records, ...(file.workbook ? { sheet: file.workbook.name } : {}) })) } : {}) };
  }
  inspection(id: string): SqliteImportInspection { this.prune(); const value = this.inspections.get(id); if (!value) throw Error(text.stale); return value; }
  /** 只读预检保留到原Promise终态；已claim writer不登记于此，不把metadata释放当成事务取消。 */
  retainInspection(inspection: SqliteImportInspection): { check(): void; release(): void } {
    if (this.revokedInspections.has(inspection)) throw Error(text.stale);
    this.pendingInspections.set(inspection, (this.pendingInspections.get(inspection) ?? 0) + 1); let released = false;
    return {
      check: () => { if (released || this.revokedInspections.has(inspection)) throw Error(text.stale); },
      release: () => {
        if (released) return; released = true; const count = this.pendingInspections.get(inspection)!;
        if (count > 1) this.pendingInspections.set(inspection, count - 1);
        else { this.pendingInspections.delete(inspection); if (this.inspections.get(inspection.id) !== inspection) this.bytes -= inspection.bytes; }
      },
    };
  }
  publishPreview(inspection: SqliteImportInspection, checked: ImportPreview): SqliteTableImportPreviewOutput {
    if (this.revokedInspections.has(inspection)) throw Error(text.stale);
    const common = { inspectionId: inspection.id, target: { ...inspection.target }, source: { ...inspection.source }, records: inspection.records, report: checked.report, warnings: inspection.typed ? [text.triggers] : [text.source, text.triggers] };
    if (!checked.plan) return { ok: false, ...common };
    const plan = checked.plan;
    this.prune(); const bytes = Buffer.byteLength(JSON.stringify({ inspection, sql: plan.sql, parameters: 'boundRows' in plan ? plan.boundRows : plan.mapping })); if (this.previews.size >= limits.previews || this.bytes + bytes > limits.previewBytes) throw Error('SQLite导入预检预算已满，请释放旧来源');
    const value: SqliteImportClaim = { id: randomUUID(), expires: Date.now() + limits.previewLifetimeMs, bytes, inspection, plan: checked.plan, confirmation: 'main.' + inspection.target.table, confirmed: false }; this.previews.set(value.id, value); this.bytes += bytes;
    return { ok: true, ...common, warnings: [...new Set([...common.warnings, ...checked.plan.warnings])], previewId: value.id, sql: value.plan.sql, confirmation: value.confirmation, expiresAt: new Date(value.expires).toISOString() };
  }
  claim(input: SqliteTableImportApplyInput): SqliteImportClaim { this.prune(); const value = this.previews.get(input.previewId); if (!value) throw Error(text.stale); this.dropPreview(value.id); return { ...value, confirmed: value.confirmation === input.confirmation }; }
  release(input: SqliteTableImportReleaseInput): void { if (input.previewId) this.dropPreview(input.previewId); if (input.inspectionId) this.dropInspection(input.inspectionId, true); }
  /** 来源显式释放或写批终态级联未领取能力；已claim writer仍持原快照，不冒充事务取消。 */
  releaseSource(id: string): void { for (const value of new Set([...this.inspections.values(), ...this.pendingInspections.keys()])) if (value.file?.sourceId === id) this.dropInspection(value.id, true); for (const value of this.previews.values()) if (value.inspection.file?.sourceId === id) this.dropPreview(value.id); }
  releaseConnection(id: string): void { for (const value of new Set([...this.inspections.values(), ...this.pendingInspections.keys()])) if (value.target.connectionId === id) this.dropInspection(value.id, true); for (const value of this.previews.values()) if (value.inspection.target.connectionId === id) this.dropPreview(value.id); }
  settle(value: SqliteImportClaim, outcome: SqliteTableImportOutcome['outcome']): void { if (outcome === 'committed' || outcome === 'unknown') this.dropInspection(value.inspection.id, true); }
}

export function sqliteImportNotSent(claim: SqliteImportClaim, input: SqliteTableImportApplyRequest): SqliteTableImportOutcome {
  const fact: SqliteImportWriteFact = { operationId: input.operationId, target: { ...claim.inspection.target }, phase: 'not-sent', requestedRows: claim.inspection.records, appliedRows: 0, commitMayHaveBeenSent: false, commitAcknowledged: false, rollbackAcknowledged: false,
    ...(claim.plan.conflict ? { conflict: sqliteImportConflictStart(claim.plan.conflict.mode) } : {}) }; let warning = false;
  try { const value: unknown = input.recordWriteFact(fact); if (value && typeof (value as { then?: unknown }).then === 'function') throw Error('导入事实必须同步持久'); } catch { warning = true; }
  return { operationId: input.operationId, target: { ...fact.target }, outcome: 'not-sent', counts: sqliteImportOutcomeCounts(fact), fact, message: text.notSent, ...(warning ? { cleanupWarning: true } : {}) };
}

/** RETURNING 取得定位键。AFTER 触发器执行后和提交前均回读，防止后续记录的触发器改写先前的行。 */
async function sqliteTransferReadback(driver: SqliteDriverSession, inspection: SqliteImportInspection, plan: FileImportPlan,
  control: SqliteTableImportControl) {
  const table = inspection.target.table, target = '"main".' + quote(table);
  const flags = await read(driver, "SELECT wr FROM pragma_table_list WHERE schema='main' AND name=? COLLATE BINARY", [table], 1, control);
  const withoutRowid = integer(flags[0]?.[0]) === '1';
  const { primaryKey, rowidAlias } = await readSqliteBrowseKeys(driver, table, inspection.catalogue, control);
  const names = new Set(inspection.columns.map(column => column.name.toLowerCase()));
  const rowid = withoutRowid ? undefined : rowidAlias ?? ['rowid', '_rowid_', 'oid'].find(name => !names.has(name));
  const keys = rowid ? [{ name: rowid, collation: 'BINARY' }] : primaryKey;
  if (!keys?.length) throw Error('SQLite 目标表没有可独立回读的记录定位键');
  const returning = keys.map(key => quote(key.name)).join(', ');
  const where = keys.map(key => `${quote(key.name)} COLLATE ${quote(key.collation)} IS ?`).join(' AND ');
  const column = (index: number) => sqliteExactTextProjection(quote(plan.mapping[index].target));
  const indices = plan.mapping.map((_, index) => index), updates = plan.conflict?.updatePositions ?? [];
  const select = `SELECT ${indices.map(column).join(', ')} FROM ${target} WHERE ${where} LIMIT 2`;
  const proofs: { locator: SqliteValue[]; digest: string }[] = [];
  let locatorBytes = 0;
  const digest = (row: SqliteValue[]) => createHash('sha256').update(JSON.stringify(row)).digest('hex');
  return {
    async write(sql: string, parameters: SqliteValue[], expected: SqliteValue[], update: boolean) {
      const returned = await read(driver, sql + ' RETURNING ' + returning, parameters, 2, control);
      if (returned.length !== 1 || returned[0].length !== keys.length) throw Error('SQLite 未确认写入一条可回读记录');
      const locator = returned[0], actual = await read(driver, select, locator, 2, control);
      const changed = update ? updates : indices;
      if (actual.length !== 1 || !equal(changed.map(index => actual[0][index]), changed.map(index => expected[index])))
        throw Error('SQLite 实际存储值与来源不一致');
      locatorBytes += Buffer.byteLength(JSON.stringify(locator));
      if (locatorBytes > limits.previewBytes) throw Error('SQLite 写入记录的回读定位键超过校验预算');
      proofs.push({ locator, digest: digest(actual[0]) });
    },
    async verify() {
      for (const proof of proofs) {
        const actual = await read(driver, select, proof.locator, 2, control);
        if (actual.length !== 1 || digest(actual[0]) !== proof.digest) throw Error('SQLite 提交前回读发现已写入记录发生变化');
      }
    },
  };
}

/** 使用 SQLite 目标键的声明类型和排序规则判重，防止两条来源反复更新同一逻辑目标。 */
async function sqliteTransferUniqueKeys(driver: SqliteDriverSession, inspection: SqliteImportInspection, key: SqliteImportMatchKey) {
  const table = '"temp"."dbark_database_transfer_keys"';
  const columns = key.parts.map((_, index) => quote('k' + index));
  const definitions = key.parts.map(({ name, collation }, index) => {
    const type = inspection.columns.find(column => column.name === name)?.declaredType;
    if (type === undefined) throw Error('SQLite 匹配键列已不存在');
    return columns[index] + (type ? ' ' + quote(type) : '') + ' COLLATE ' + quote(collation) + ' NOT NULL';
  });
  await driver.execute(`CREATE TEMP TABLE ${table} (${definitions.join(', ')}, PRIMARY KEY (${columns.join(', ')}))
    WITHOUT ROWID${inspection.strict ? ', STRICT' : ''}`);
  return `INSERT OR ABORT INTO ${table} VALUES (${columns.map(() => '?').join(', ')})`;
}

/** 每一条记录按锁内实际目标键分类，检查顶层写入回包，再进入下一条。 */
export async function applySqliteImport(driver: SqliteDriverSession, claim: SqliteImportClaim, input: SqliteTableImportApplyRequest, control: SqliteTableImportApplyControl): Promise<SqliteTableImportOutcome> {
  const { inspection, plan } = claim;
  const conflict = plan.conflict ? sqliteImportConflictStart(plan.conflict.mode) : undefined;
  let begun = false, sent = false, committed = false, rollback = false, appliedRows = 0, warning = false, currentRecord = 0, stage: 'source' | 'schema' | 'row' | 'transaction' = 'source', failure: SqliteTableImportIssue | undefined;
  const fact = (phase: SqliteImportWriteFact['phase']): SqliteImportWriteFact => ({ operationId: input.operationId, target: { ...inspection.target }, phase, requestedRows: inspection.records, appliedRows, commitMayHaveBeenSent: sent || phase === 'commit-pending', commitAcknowledged: committed, rollbackAcknowledged: rollback,
    ...(conflict ? { conflict: { mode: conflict.mode, counts: { ...conflict.counts } } } : {}) });
  const record = (phase: SqliteImportWriteFact['phase']) => { const value: unknown = input.recordWriteFact(fact(phase)); if (value && typeof (value as { then?: unknown }).then === 'function') throw Error('SQLite导入事实必须同步持久化'); };
  try {
    control.check(); if (!claim.confirmed || driver.readOnly || !equal(driver.identity, inspection.identity)) throw Error(text.stale);
    const member = await transferImportMember(inspection, input.snapshotFile, control);
    await assertDatabase(inspection, control); await assertInspectionFiles(inspection, control, member); stage = 'transaction'; record('not-sent');
    try { await driver.execute('BEGIN IMMEDIATE'); begun = true; } catch (reason) { if (reason instanceof SqliteDriverError && reason.completedStatements === 1 && reason.completedResults[0]?.transaction === true) begun = true; throw reason; }
    control.check(); stage = 'schema'; await assertDatabase(inspection, control);
    if (integer((await read(driver, 'PRAGMA main.schema_version', [], 1, control))[0]?.[0]) !== inspection.schemaVersion) throw Error(text.stale);
    const catalogue = await readSqliteTableCatalogue(driver, inspection.target.table, control); if (catalogue.schemaKey !== inspection.catalogue.schemaKey || !equal(catalogue.xinfo, inspection.catalogue.xinfo)) throw Error(text.stale);
    if (conflict) {
      const { primaryKey } = await readSqliteBrowseKeys(driver, inspection.target.table, catalogue, control);
      const keys = await readImportMatchKeys(driver, inspection.target.table, inspection.columns, primaryKey, control);
      if (!equal(keys, inspection.matchKeys)) throw Error(text.stale);
    }
    const verify = inspection.transferKinds && 'mapping' in plan ? await sqliteTransferReadback(driver, inspection, plan, control) : undefined;
    const uniqueKey = 'transferMatchKey' in plan && plan.transferMatchKey ? await sqliteTransferUniqueKeys(driver, inspection, plan.transferMatchKey) : undefined;
    stage = 'source'; await assertInspectionFiles(inspection, control, member); stage = 'transaction'; record('writing'); stage = 'source';
    for await (const converted of readImportParameters(inspection, plan, control, member)) {
      control.check(); if (appliedRows >= inspection.records) throw new SourceChanged(); currentRecord = appliedRows + 1; stage = 'row'; if (!converted.ok) { failure = converted.issues[0]; throw Error('SQLite导入原行未通过预检规则'); }
      let sql = plan.insert, parameters = converted.parameters, count: 'inserted' | 'matchedUpdates' | 'skippedExisting' | 'skippedMissing' = 'inserted';
      if (plan.conflict) {
        const key = plan.conflict.matchPositions.map(index => converted.parameters[index]);
        if (uniqueKey) await driver.execute(uniqueKey, { parameters: key });
        const matched = await read(driver, plan.conflict.match, key, 2, control);
        if (matched.length > 1 || matched.some(row => row.length !== 1 || integer(row[0]) !== '1')) throw Error('SQLite导入匹配结果无法确认');
        if (matched.length) {
          if (plan.conflict.update) {
            sql = plan.conflict.update;
            parameters = [...plan.conflict.updatePositions.map(index => converted.parameters[index]), ...key];
            count = 'matchedUpdates';
          } else count = 'skippedExisting';
        } else if (plan.conflict.mode === 'update-existing') count = 'skippedMissing';
      }
      if (verify && (count === 'inserted' || count === 'matchedUpdates')) {
        await verify.write(sql, parameters, converted.parameters, count === 'matchedUpdates');
      } else if (count === 'inserted' || count === 'matchedUpdates') {
        const value = await driver.execute(sql, { parameters });
        if (value.statements.length !== 1 || value.statements[0].truncated) throw Error('SQLite导入缺少原写入回执');
        const changed = await read(driver, 'SELECT changes()', [], 1, control);
        if (integer(changed[0]?.[0]) !== '1') throw Error('SQLite导入顶层写入不是准确1行，原批必须回滚');
      }
      if (conflict) conflict.counts[count]++;
      appliedRows++;
      if (appliedRows % 128 === 0) { stage = 'transaction'; record('writing'); control.progress(appliedRows); } stage = 'source';
    }
    if (appliedRows !== inspection.records) throw new SourceChanged();
    await assertInspectionFiles(inspection, control, member);
    stage = 'schema'; await assertDatabase(inspection, control);
    stage = 'transaction'; await verify?.verify(); record('writing'); record('commit-pending'); control.check(); control.beginCommit(); sent = true;
    await driver.execute('COMMIT'); committed = true; try { record('committed'); } catch { warning = true; }
  } catch (reason) {
    if (sent && reason instanceof SqliteDriverError && reason.completedStatements === 1 && reason.completedResults.length === 1 && reason.completedResults[0].index === 0 && reason.completedResults[0].rows === 0 && !reason.completedResults[0].truncated && reason.completedResults[0].transaction === false) { committed = true; warning = true; try { record('committed'); } catch { /* 保留真实ACK。 */ } }
    else if (!control.signal.aborted) failure ??= sqliteTableImportIssue(reason instanceof TargetChanged ? 'schema-changed' : reason instanceof SourceChanged || reason instanceof Error && /文件.*变化/.test(reason.message) ? 'source-changed' : stage === 'row' ? 'native-rejected' : stage === 'schema' ? 'schema-changed' : stage === 'source' ? 'read-error' : 'transaction-error', stage === 'row' && currentRecord ? { record: currentRecord } : {});
  }
  if (!committed) { control.beginCleanup(); if (driver.isUsable && driver.transaction === true) try { await driver.execute('ROLLBACK'); rollback = true; } catch (reason) { control.cleanupFailed(reason); } else if (begun) control.cleanupFailed(Error('SQLite导入原事务回滚未知')); }
  const outcome: SqliteTableImportOutcome['outcome'] = committed ? 'committed' : rollback ? 'rolled-back' : begun || sent ? 'unknown' : 'not-sent'; if (!committed) try { record(outcome); } catch { warning = true; }
  if (outcome === 'unknown') failure ??= sqliteTableImportIssue('transaction-error');
  const finalFact = fact(outcome);
  return { operationId: input.operationId, target: { ...inspection.target }, outcome, counts: sqliteImportOutcomeCounts(finalFact), fact: finalFact, message: committed ? text.committed : outcome === 'rolled-back' ? text.rolledBack : outcome === 'unknown' ? text.unknown : text.notSent, ...(!committed && failure ? { failure } : {}), ...(warning ? { cleanupWarning: true } : {}) };
}
