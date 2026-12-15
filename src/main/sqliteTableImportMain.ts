import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { basename, resolve } from 'node:path';
import { SqliteImportSourceMain } from './sqliteImportSourceMain';
import type { ColumnsInvocation } from './columnsMainCapabilities';
import type { SqliteImportWorkbook, SqliteTransferFile } from './sqliteTableImport';
import type { ExcelSheet } from '../shared/excelTransfer';
import type { SelectedFile } from './fileTokens';
import type { SqliteConnectionProfile, TaskEvent, TaskRecord } from '../shared/contracts';
import type { SqliteEditTarget, SqliteTableEditOutcome, SqliteWriteFact } from '../shared/sqliteTableEdit';
import { sqliteTableImportInspectSchema, sqliteTableImportInspectionSchema, sqliteTableImportPreviewSchema, sqliteTableImportPreviewOutputSchema, sqliteTableImportApplySchema, sqliteTableImportReleaseSchema, sqliteTableImportOutcomeSchema, sqliteImportWriteFactSchema, assertSqliteImportWriteFactTransition, sqliteTableImportLimits as limits, type SqliteTableImportInspectInput, type SqliteTableImportInspectOutput, type SqliteTableImportPreviewInput, type SqliteTableImportPreviewOutput, type SqliteTableImportApplyInput, type SqliteTableImportReleaseInput, buildSqliteImportStatements, sqliteImportConflictStart, sqliteImportOutcomeCounts, type SqliteImportMatchKey, type SqliteImportConflictSelection } from '../shared/sqliteTableImport';
import { sqliteImportFactMessage, sqliteImportTaskMessage } from '../shared/sqliteTableImportFact';
import { sqliteTableImportInspectRecordsSchema, sqliteTableImportPreviewRecordsSchema, sqliteRecordImportLimits, type SqliteTableImportInspectRecordsInput, type SqliteTableImportPreviewRecordsInput } from '../shared/sqliteTableImport';
import { sqliteImportPostgresSchema, type PostgresSqliteSource, type SqliteImportPostgresInput } from '../shared/postgresSqliteTransfer';
import { sqliteImportMysqlSchema, type MysqlSqliteSource, type SqliteImportMysqlInput } from '../shared/mysqlSqliteTransfer';
import { createSqlitePostgresSpool } from './sqlitePostgresImport';
import type { SqliteTransferDestination, SqliteTransferSnapshot } from '../engine/sqliteTransferSnapshot';

type DatabaseSource = PostgresSqliteSource | MysqlSqliteSource;
type InspectInput = SqliteTableImportInspectInput | SqliteTableImportInspectRecordsInput | SqliteImportPostgresInput | SqliteImportMysqlInput;

interface BatchGrant {
  paths: readonly string[];
  files: ReadonlyMap<string, string>;
  workbooks?: ReadonlyMap<string, { sheets: readonly ExcelSheet[]; source: SqliteImportWorkbook['source'] }>;
}
interface Ports {
  assert(owner: ColumnsInvocation): void; same(left: ColumnsInvocation, right: ColumnsInvocation): boolean;
  revision(): number; epoch(id: string): object; available(id: string): void; closing(): boolean;
  profile(id: string): SqliteConnectionProfile | undefined; file(token: string, format: string): SelectedFile;
  batch?(owner: ColumnsInvocation, token: string, target: SqliteEditTarget, format: string): BatchGrant | undefined;
  request(command: string, input: unknown): Promise<unknown>;
  transferSnapshot?(source: DatabaseSource, taskId: string, key: string, destination?: SqliteTransferDestination): Promise<SqliteTransferSnapshot>;
  task(id: string): TaskRecord | undefined; replace(task: TaskRecord): void; save(task: TaskRecord): void; event(event: TaskEvent): void;
}
interface FileSelection { fileToken: string; file: SelectedFile; batch?: BatchGrant; workbooks?: readonly SqliteImportWorkbook[]; fileKey: string; format: string; }
interface Source { sourceId?: string; owner: ColumnsInvocation; revision: number; epoch: object; profile: string; target: SqliteEditTarget; expires: number; revoked: boolean; selection?: FileSelection; recordColumns?: string[]; databaseSource?: { endpoint: DatabaseSource; key: string; stamp?: string }; source?: { sha256: string; bytes: number }; records?: number; cancelled?(): boolean; }
interface Inspection extends Source { id: string; matchKeys: SqliteImportMatchKey[]; primaryColumns: string[]; }
interface Preview extends Source { id: string; inspectionId: string; confirmation: string; records: number; conflictMode?: SqliteImportConflictSelection['mode']; }
interface Operation { owner: ColumnsInvocation; inspection?: Inspection; cancelled: boolean; sent: boolean; check(): void; stop?: Promise<void>; settled: Promise<void>; settle(): void; }
/** Main仅比较固定来源和摘要，不将样本、映射、SQL或字段值留在能力表。 */
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
type ImportSpool = Awaited<ReturnType<typeof createSqlitePostgresSpool>>;
const profileKey = (profile: SqliteConnectionProfile) => digest([profile.id, profile.sqlite.filePath, profile.sqlite.readOnly, profile.sqlite.busyTimeoutMs, profile.pendingFiles]);
const sameTarget = (left: SqliteEditTarget, right: SqliteEditTarget) => digest(left) === digest(right);
const stale = 'SQLite导入的原文档、文件、连接或预览已失效，请重新检查；不会自动重放。';

/** 文件与预览能力绑定真实Main文档；流式数据库资源仍归原SQLite账本。 */
export class SqliteTableImportMain {
  private readonly inspections = new Map<string, Inspection>();
  private readonly previews = new Map<string, Preview>();
  private readonly operations = new Map<string, Operation>();
  private readonly applyingRecords = new Set<string>();
  private readonly watched = new WeakSet<object>();
  private readonly publications = new WeakMap<object, { owner: ColumnsInvocation; check(): void }>();
  private readonly sources: SqliteImportSourceMain;
  constructor(private readonly ports: Ports) {
    this.sources = new SqliteImportSourceMain(ports, {
      assertOwner: (owner, id) => { for (const source of [...this.inspections.values(), ...this.previews.values()]) if (source.sourceId === id && !ports.same(source.owner, owner)) throw Error(stale); },
      release: id => this.releaseSource(id),
      cancelClaim: id => { const operation = this.operations.get(id); return operation ? this.stop(id, operation) : Promise.resolve(); },
    });
  }
  /** 明确撤销只回收未领取目标能力，不把metadata释放当作事务取消。 */
  private async releaseSource(id: string): Promise<void> {
    const targets = [...this.inspections.values()].filter(source => source.sourceId === id);
    const previews = [...this.previews.values()].filter(source => source.sourceId === id);
    await Promise.all([...targets.map(source => this.discard('inspection', source)), ...previews.map(source => this.discard('preview', source))]);
  }

  /** TTL限制领取，不限制已经开始的长任务；其它身份和退出门持续复核。 */
  private valid(source: Source, claimed = false): void {
    this.ports.assert(source.owner); this.ports.available(source.target.connectionId);
    if (source.databaseSource) this.ports.available(source.databaseSource.endpoint.connectionId);
    const profile = this.ports.profile(source.target.connectionId);
    if (this.ports.closing() || source.revoked || source.cancelled?.() || !claimed && source.expires <= Date.now() || source.revision !== this.ports.revision() || source.epoch !== this.ports.epoch(source.target.connectionId) || !profile || profile.pendingFiles?.length || !profile.sqlite.filePath || profileKey(profile) !== source.profile) throw Error(stale);
    const selection = source.selection;
    if (selection && (selection.batch ? this.ports.batch?.(source.owner, selection.fileToken, source.target, selection.format) !== selection.batch :
        this.ports.file(selection.fileToken, selection.format) !== selection.file || digest([selection.file.path, selection.file.purpose, selection.file.format]) !== selection.fileKey)) throw Error(stale);
  }
  /** 文档导航同步撤权，不把旧来源移交给重载后的页面。 */
  private watch(owner: ColumnsInvocation): void {
    const contents = owner.owner.contents; if (this.watched.has(contents)) return; this.watched.add(contents);
    for (const event of ['did-start-navigation', 'did-navigate', 'render-process-gone', 'destroyed']) contents.on(event as 'destroyed', () => this.observe());
  }
  /** 仅释放准确能力，先撤Main登记再等待runtime回收。 */
  private discard(kind: 'inspection' | 'preview', source: Inspection | Preview): Promise<void> {
    const map = kind === 'inspection' ? this.inspections : this.previews;
    if (map.get(source.id) !== source) return Promise.resolve(); source.revoked = true; map.delete(source.id);
    if (kind === 'inspection') {
      for (const preview of this.previews.values()) if (preview.inspectionId === source.id) { preview.revoked = true; this.previews.delete(preview.id); }
      // 只取消仍在预检的原引用；已领取writer不在此引用表，不把撤元数据当回滚。
      for (const [id, operation] of this.operations) if (operation.inspection === source) void this.stop(id, operation).catch(() => {});
    }
    return this.ports.request('sqlite.tableImport.release', { [kind === 'inspection' ? 'inspectionId' : 'previewId']: source.id }).then(() => {});
  }
  /** profile ABA、文件令牌替换及原文档变化使旧能力永久失效。 */
  observe(): void {
    this.sources.observe();
    for (const [kind, map] of [['inspection', this.inspections], ['preview', this.previews]] as const) for (const source of map.values()) {
      // 自然TTL只回收自己的领取能力；runtime也按独立TTL回收，不能级联撤销更新的子预览。
      if (source.expires <= Date.now()) {
        // 领取资格已过期，但在途预检的归属和明确撤权入口须保留到原承诺settle。
        if (kind !== 'inspection' || ![...this.operations.values()].some(operation => operation.inspection === source)) map.delete(source.id);
        continue;
      }
      try { this.valid(source); } catch { void this.discard(kind, source).catch(() => {}); }
    }
    for (const [id, operation] of this.operations) try { operation.check(); } catch { void this.stop(id, operation).catch(() => {}); }
  }
  /** 文件凭据与内存记录共享准确文档、连接和配置绑定，内存记录不读取文件令牌。 */
  private source(owner: ColumnsInvocation, input: InspectInput): Source {
    this.watch(owner); this.observe(); this.ports.assert(owner); this.ports.available(input.connectionId);
    const target: SqliteEditTarget = { connectionId: input.connectionId, database: 'main', table: input.table };
    const profile = this.ports.profile(input.connectionId);
    if (!profile || profile.pendingFiles?.length || !profile.sqlite.filePath) throw Error('请先保存并授权准确SQLite文件连接');
    const source: Source = { owner, revision: this.ports.revision(), epoch: this.ports.epoch(input.connectionId), profile: profileKey(profile), target, expires: Infinity, revoked: false };
    if ('source' in input) {
      if (profile.sqlite.readOnly || !this.ports.transferSnapshot) throw Error(stale);
      source.databaseSource = { endpoint: input.source, key: randomBytes(32).toString('hex') };
      this.valid(source); return source;
    }
    if ('rows' in input) {
      if (profile.sqlite.readOnly) throw Error(stale);
      source.recordColumns = [...input.columns]; this.valid(source); return source;
    }
    const batch = this.ports.batch?.(owner, input.fileToken, target, input.format);
    if (batch && input.sourceId || (input.format === 'xlsx' && !!batch) !== !!input.workbookBatch) throw Error(stale);
    const workbooks = input.workbookBatch?.sheets.map(({ fileToken, sheetId }, index) => {
      const book = batch?.workbooks?.get(fileToken), sheet = book?.sheets.find(item => item.id === sheetId);
      if (!batch || !book || !sheet || batch.files.get(fileToken) !== batch.paths[index]) throw Error(stale);
      return { sheetId, name: sheet.name, source: book.source };
    });
    if (workbooks && workbooks.length !== batch?.paths.length) throw Error(stale);
    const file = batch ? { path: batch.paths[0], purpose: 'import', format: input.format } : this.ports.file(input.fileToken, input.format);
    const pathKey = (path: string) => process.platform === 'win32' ? resolve(path).toLowerCase() : resolve(path);
    if (['', '-wal', '-shm', '-journal'].some(suffix => (batch?.paths ?? [file.path]).some(path => pathKey(profile.sqlite.filePath! + suffix) === pathKey(path)))) throw Error('导入来源不能是目标SQLite文件或其日志');
    source.selection = { fileToken: input.fileToken, file, ...(batch ? { batch, workbooks } : {}), fileKey: digest([file.path, file.purpose, file.format]), format: input.format };
    if (input.sourceId) source.sourceId = input.sourceId;
    this.valid(source); return source;
  }
  /** 在首个await前独占编号，原取消和退出始终指向同一次操作。 */
  private operation(owner: ColumnsInvocation, taskId: string, check: () => void): Operation {
    if (this.ports.task(taskId) || this.operations.has(taskId) || this.operations.size >= limits.previews) throw Error('SQLite导入任务编号已使用或操作繁忙');
    let settle!: () => void;
    const operation: Operation = { owner, cancelled: false, sent: false, check: () => { this.ports.assert(owner); if (operation.cancelled || this.ports.closing()) throw Error(stale); check(); }, settled: new Promise<void>(resolve => { settle = resolve; }), settle: () => settle() };
    operation.check(); this.operations.set(taskId, operation); return operation;
  }
  /** 首次任务概要必须先落盘，任何存储拒绝都不能开始文件或数据库工作。 */
  private start(taskId: string, command: string): void {
    const task: TaskRecord = { id: taskId, kind: command, status: 'running', progress: 0, message: sqliteImportTaskMessage(command, 'running'), startedAt: new Date().toISOString() };
    this.ports.replace(task); this.ports.save(task);
  }
  /** 检查只存来源摘要；每次预检和提交独立重读，文件只活到本次原任务退出。 */
  private async transferSnapshot(source: Source, operation: Operation, taskId: string, materialize: boolean) {
    const binding = source.databaseSource;
    if (!binding || !this.ports.transferSnapshot) throw Error(stale);
    const mysql = 'family' in binding.endpoint;
    let spool: ImportSpool | undefined;
    try {
      if (materialize) { spool = await createSqlitePostgresSpool(); await spool.close(); }
      operation.check(); operation.sent = true;
      const destination = spool ? { path: spool.path, device: spool.device, inode: spool.inode } : undefined;
      const snapshot = await this.ports.transferSnapshot(binding.endpoint, taskId, binding.key, destination);
      operation.check();
      if (mysql && !snapshot.rowDigest) throw Error('未确认 MySQL／MariaDB 来源记录摘要');
      const stamp = digest([snapshot.schema, snapshot.sourceColumns, snapshot.kinds, snapshot.records, snapshot.source.bytes,
        mysql ? snapshot.rowDigest : snapshot.source.sha256]);
      if (binding.stamp && binding.stamp !== stamp)
        throw Error((mysql ? 'MySQL／MariaDB' : 'PostgreSQL') + ' 来源结构或记录已变化，请重新检查；尚未写入 SQLite');
      binding.stamp = stamp;
      const snapshotFile: SqliteTransferFile | undefined = destination && { ...destination, source: snapshot.source };
      return { snapshot, spool, snapshotFile };
    } catch (reason) {
      await spool?.dispose().catch(() => undefined);
      throw reason;
    } finally {
      // 到此只完成来源读取；SQLite 写事务的投递状态须由它自己的请求决定。
      operation.sent = false;
    }
  }
  /** 取消只投递一次，并始终观察准确原请求及取消应答。 */
  private stop(taskId: string, operation: Operation): Promise<void> {
    operation.cancelled = true;
    if (!operation.stop) operation.stop = operation.sent ? this.ports.request('query.cancel', { taskId }).then(() => {}) : Promise.resolve();
    void operation.stop.catch(() => {}); return operation.stop;
  }
  /** 原请求与取消都settle后才释放Main占用；数据库最终关闭另走原账本。 */
  private async finish(taskId: string, operation: Operation): Promise<void> {
    try { await operation.stop; } finally {
      if (this.operations.get(taskId) === operation) this.operations.delete(taskId);
      const inspection = operation.inspection;
      if (inspection && inspection.expires <= Date.now() && this.inspections.get(inspection.id) === inspection && ![...this.operations.values()].some(value => value.inspection === inspection)) this.inspections.delete(inspection.id);
      operation.settle();
    }
  }
  /** 公共取消必须属于同一原文档。 */
  owns(taskId: string): boolean { return this.operations.has(taskId) || this.sources.owns(taskId); }
  async cancel(owner: ColumnsInvocation, taskId: string): Promise<void> {
    if (this.sources.owns(taskId)) return this.sources.cancel(owner, taskId);
    this.ports.assert(owner); const operation = this.operations.get(taskId);
    if (!operation || !this.ports.same(operation.owner, owner)) throw Error(stale); await this.stop(taskId, operation);
  }
  /** 正常或强制退出均先观察原Main承诺，不能在提交边界关闭配置文件。 */
  async drain(): Promise<void> {
    await this.sources.drain();
    const operations = [...this.operations.entries()];
    await Promise.allSettled([...this.inspections.values()].map(source => this.discard('inspection', source)).concat([...this.previews.values()].map(source => this.discard('preview', source))));
    await Promise.allSettled(operations.map(([id, operation]) => this.stop(id, operation)));
    await Promise.all(operations.map(([, operation]) => operation.settled));
  }
  /** 释放可跨目标失效，但两个编号必须先整组核归属，不能半释放另一文档。 */
  private async release(owner: ColumnsInvocation, input: SqliteTableImportReleaseInput): Promise<void> {
    this.ports.assert(owner); const inspection = input.inspectionId ? this.inspections.get(input.inspectionId) : undefined, preview = input.previewId ? this.previews.get(input.previewId) : undefined;
    const children = input.inspectionId ? [...this.previews.values()].filter(value => value.inspectionId === input.inspectionId) : [];
    for (const source of [inspection, preview, ...children]) if (source && !this.ports.same(source.owner, owner)) throw Error(stale);
    // 父领取资格自然过期后，仍可由子能力的原owner核验显式级联释放。
    await Promise.all([inspection ? this.discard('inspection', inspection) : Promise.all(children.map(value => this.discard('preview', value))), preview ? this.discard('preview', preview) : undefined]);
  }
  /** 完整检查只发布有界元数据，持久任务不含文件名、摘要、值或路径。 */
  private async inspect(owner: ColumnsInvocation, input: InspectInput): Promise<SqliteTableImportInspectOutput> {
    const source = this.source(owner, input), selection = source.selection;
    const lease = 'fileToken' in input ? this.sources.bind(owner, input) : undefined; let claiming = !!lease;
    let operation: Operation;
    try { operation = this.operation(owner, input.taskId, () => { this.valid(source); if (claiming) lease?.check(); }); }
    catch (reason) { lease?.release(); throw reason; }
    source.cancelled = () => operation.cancelled;
    let output: SqliteTableImportInspectOutput | undefined, accepted: Inspection | undefined, receivedId: string | undefined;
    try {
      this.start(input.taskId, 'sqlite.tableImport.inspect');
      const database = source.databaseSource ? await this.transferSnapshot(source, operation, input.taskId, false) : undefined;
      operation.check(); operation.sent = true;
      const received = selection
        ? await this.ports.request('sqlite.tableImport.inspect', { ...input, filePath: selection.file.path, ...(selection.batch ? { batchPaths: selection.batch.paths, ...(selection.workbooks ? { batchWorkbooks: selection.workbooks } : {}) } : {}), assertCurrent: operation.check })
        : database ? await this.ports.request('sqlite.tableImport.inspectDatabase', {
          ...source.target, taskId: input.taskId, snapshot: database.snapshot, assertCurrent: operation.check,
        })
          : await this.ports.request('sqlite.tableImport.inspectRecords', { ...input, assertCurrent: operation.check });
      const candidate = (received as { inspectionId?: unknown } | undefined)?.inspectionId;
      if (typeof candidate === 'string' && candidate.length > 0 && candidate.length <= 200) receivedId = candidate;
      output = sqliteTableImportInspectionSchema.parse(received);
      operation.check(); const expires = Date.parse(output.expiresAt);
      const batch = selection?.batch;
      if (batch ? !output.files || output.files.length !== batch.paths.length ||
          output.files.some((file, index) => file.name !== basename(batch.paths[index]) || file.sheet !== selection.workbooks?.[index].name) : output.files) throw Error(stale);
      if ('rows' in input) {
        const payload = [input.columns, input.rows];
        if (output.readOnly || output.records !== input.rows.length || output.sample.length || output.sourceColumns.length !== input.columns.length ||
          output.source.sha256 !== digest(payload) || output.source.bytes !== Buffer.byteLength(JSON.stringify(payload))) throw Error(stale);
      }
      if (database && (output.readOnly || output.records !== database.snapshot.records ||
          output.source.sha256 !== database.snapshot.source.sha256 || output.source.bytes !== database.snapshot.source.bytes ||
          digest([output.sourceColumns, output.transferKinds]) !==
            digest([database.snapshot.sourceColumns, database.snapshot.kinds]))) throw Error(stale);
      if (!sameTarget(output.target, source.target) || !Number.isFinite(expires) || expires <= Date.now() || expires > Date.now() + limits.previewLifetimeMs + 5000 || this.inspections.has(output.inspectionId) || this.inspections.size >= limits.previews) throw Error(stale);
      lease?.accept(output); claiming = false;
      accepted = { ...source, id: output.inspectionId, expires, records: output.records, source: output.source,
        matchKeys: output.matchKeys ?? [], primaryColumns: output.columns.filter(column => column.primary).map(column => column.name) }; this.inspections.set(output.inspectionId, accepted);
      this.publications.set(output, { owner, check: operation.check });
      this.ports.event({ taskId: input.taskId, status: 'completed', progress: 100, message: sqliteImportTaskMessage('sqlite.tableImport.inspect', 'completed') }); return output;
    } catch (reason) {
      if (accepted) await this.discard('inspection', accepted).catch(() => {});
      else if (receivedId && !this.inspections.has(receivedId)) await this.ports.request('sqlite.tableImport.release', { inspectionId: receivedId }).catch(() => {});
      this.ports.event({ taskId: input.taskId, status: operation.cancelled ? 'cancelled' : 'failed', progress: 0, message: sqliteImportTaskMessage('sqlite.tableImport.inspect', 'failed') }); throw reason;
    } finally { claiming = false; lease?.release(); await this.finish(input.taskId, operation); }
  }
  /** 映射预检必须耗尽原文件；只接收同目标、同摘要、同记录总数的预览。 */
  private async preview(owner: ColumnsInvocation, input: SqliteTableImportPreviewInput | SqliteTableImportPreviewRecordsInput): Promise<SqliteTableImportPreviewOutput> {
    this.ports.assert(owner); const source = this.inspections.get(input.inspectionId);
    if (!source || !this.ports.same(source.owner, owner)) throw Error(stale); this.valid(source);
    const recordColumns = source.recordColumns, fileInput = 'mapping' in input;
    if (fileInput === !!recordColumns) throw Error(stale);
    const operation = this.operation(owner, input.taskId, () => this.valid(source, true)); operation.inspection = source;
    let output: SqliteTableImportPreviewOutput | undefined, accepted: Preview | undefined, receivedId: string | undefined;
    let spool: ImportSpool | undefined;
    try {
      this.start(input.taskId, 'sqlite.tableImport.preview');
      const materialized = source.databaseSource ? await this.transferSnapshot(source, operation, input.taskId, true) : undefined;
      spool = materialized?.spool;
      operation.check(); operation.sent = true;
      const received = await this.ports.request(fileInput ? 'sqlite.tableImport.preview' : 'sqlite.tableImport.previewRecords',
        { ...input, ...(materialized ? { snapshotFile: materialized.snapshotFile } : {}), assertCurrent: operation.check });
      const candidate = (received as { previewId?: unknown } | undefined)?.previewId;
      if (typeof candidate === 'string' && candidate.length > 0 && candidate.length <= 200) receivedId = candidate;
      output = sqliteTableImportPreviewOutputSchema.parse(received); operation.check();
      if (output.inspectionId !== source.id || !sameTarget(output.target, source.target) || digest(output.source) !== digest(source.source) || output.records !== source.records) throw Error(stale);
      if (output.ok) {
        const expires = Date.parse(output.expiresAt);
        const key = input.conflict && !source.sourceId ? source.matchKeys.find(key => key.id === input.conflict!.keyId) : undefined;
        if (input.conflict && !key) throw Error(stale);
        const targets = fileInput ? input.mapping.map(item => item.target) : recordColumns!;
        const sql = buildSqliteImportStatements(source.target.table, targets,
          input.conflict && key ? { mode: input.conflict.mode, key, primaryColumns: source.primaryColumns } : undefined, recordColumns ? sqliteRecordImportLimits.columns : undefined).sql;
        if (output.sql !== sql || output.inspectionId !== source.id || output.confirmation !== `main.${source.target.table}` || !Number.isFinite(expires) || expires <= Date.now() || expires > Date.now() + limits.previewLifetimeMs + 5000 || this.previews.has(output.previewId) || this.previews.size >= limits.previews) throw Error(stale);
        const { matchKeys: _keys, primaryColumns: _primary, ...binding } = source;
        accepted = { ...binding, id: output.previewId, inspectionId: source.id, expires, confirmation: output.confirmation,
          records: output.records, conflictMode: input.conflict?.mode, cancelled: () => operation.cancelled }; this.previews.set(output.previewId, accepted);
      }
      this.publications.set(output, { owner, check: operation.check });
      this.ports.event({ taskId: input.taskId, status: output.ok ? 'completed' : 'failed', progress: output.ok ? 100 : 0, message: sqliteImportTaskMessage('sqlite.tableImport.preview', output.ok ? 'completed' : 'failed') }); return output;
    } catch (reason) {
      if (accepted) await this.discard('preview', accepted).catch(() => {});
      else if (receivedId && !this.previews.has(receivedId)) await this.ports.request('sqlite.tableImport.release', { previewId: receivedId }).catch(() => {});
      this.ports.event({ taskId: input.taskId, status: operation.cancelled ? 'cancelled' : 'failed', progress: 0, message: sqliteImportTaskMessage('sqlite.tableImport.preview', 'failed') }); throw reason;
    } finally {
      await spool?.dispose().catch(() => console.error('数据库来源暂存清理未确认'));
      await this.finish(input.taskId, operation);
    }
  }
  /** 同步最小事实只接受准确原随机操作和数量；处理行数不代表已提交。 */
  private record(taskId: string, operationId: string, source: Preview, value: SqliteWriteFact): void {
    const fact = sqliteImportWriteFactSchema.parse(value), current = this.ports.task(taskId);
    if (!current || current.kind !== 'sqlite.tableImport.apply' || fact.operationId !== operationId || !sameTarget(fact.target, source.target) || fact.requestedRows !== source.records || fact.conflict?.mode !== source.conflictMode) throw Error('SQLite导入回执不属于原操作');
    if (current.sqliteWrite) assertSqliteImportWriteFactTransition(current.sqliteWrite, fact);
    const next: TaskRecord = { ...current, sqliteWrite: fact, message: sqliteImportFactMessage(fact), ...(fact.commitAcknowledged ? { status: 'completed', progress: 100, finishedAt: new Date().toISOString() } : {}) }; this.ports.replace(next);
    if (current.sqliteWrite?.phase !== 'writing' || fact.phase !== 'writing') this.ports.save(next);
    this.ports.event({ taskId, status: next.status, progress: next.progress, message: next.message });
  }
  /** 单次领取只在明确确认后写入，ACK和未知事实永不触发自动重放。 */
  private async apply(owner: ColumnsInvocation, input: SqliteTableImportApplyInput): Promise<SqliteTableEditOutcome> {
    this.ports.assert(owner); const source = this.previews.get(input.previewId);
    if (!source || !this.ports.same(source.owner, owner)) throw Error(stale); this.valid(source);
    if (source.recordColumns && this.applyingRecords.has(source.inspectionId)) throw Error(stale);
    const operation = this.operation(owner, input.taskId, () => this.valid(source, true)), operationId = randomUUID(); this.previews.delete(source.id);
    if (source.recordColumns) this.applyingRecords.add(source.inspectionId);
    let result: SqliteTableEditOutcome | undefined;
    let spool: ImportSpool | undefined;
    try {
      this.start(input.taskId, 'sqlite.tableImport.apply');
      const fact = { operationId, target: source.target, phase: 'not-sent' as const, requestedRows: source.records, appliedRows: 0, commitMayHaveBeenSent: false, commitAcknowledged: false, rollbackAcknowledged: false,
        ...(source.conflictMode ? { conflict: sqliteImportConflictStart(source.conflictMode) } : {}) };
      this.record(input.taskId, operationId, source, fact);
      if (this.ports.profile(source.target.connectionId)?.sqlite.readOnly) throw Error('SQLite连接为只读，导入尚未发送');
      if (input.confirmation !== source.confirmation) throw Error('准确库.表名确认不匹配；原预览已消费，导入尚未发送');
      const materialized = source.databaseSource ? await this.transferSnapshot(source, operation, input.taskId, true) : undefined;
      spool = materialized?.spool;
      operation.check(); operation.sent = true;
      const output = sqliteTableImportOutcomeSchema.parse(await this.ports.request('sqlite.tableImport.apply', { ...input, operationId,
        ...(materialized ? { snapshotFile: materialized.snapshotFile } : {}), recordWriteFact: (fact: SqliteWriteFact) => this.record(input.taskId, operationId, source, fact), assertCurrent: operation.check }));
      const recorded = this.ports.task(input.taskId)?.sqliteWrite;
      if (!recorded || output.operationId !== operationId || digest(recorded) !== digest(output.fact)) throw Error(stale); result = output;
    } catch (reason) {
      let fact = this.ports.task(input.taskId)?.sqliteWrite;
      if (!fact) { this.ports.event({ taskId: input.taskId, status: 'failed', progress: 0, message: sqliteImportTaskMessage('sqlite.tableImport.apply', 'failed') }); throw reason; }
      if (operation.sent && !fact.commitAcknowledged && !fact.rollbackAcknowledged) { try { this.record(input.taskId, operationId, source, { ...fact, phase: 'unknown' }); } catch { /* 原内存事实保留，持久失败不自动重试。 */ } fact = this.ports.task(input.taskId)?.sqliteWrite ?? fact; }
      result = { operationId, target: source.target, counts: sqliteImportOutcomeCounts(fact), outcome: fact.commitAcknowledged ? 'committed' : fact.rollbackAcknowledged ? 'rolled-back' : operation.sent ? 'unknown' : 'not-sent', fact, message: !operation.sent && reason instanceof Error ? reason.message : sqliteImportFactMessage(fact), cleanupWarning: true };
    } finally {
      try { await spool?.dispose(); } catch { if (result) result = { ...result, cleanupWarning: true }; }
      await this.ports.request('sqlite.tableImport.release', { previewId: source.id }).catch(() => {});
      // runtime在已提交/未知后撤销整个原来源，Main必须同步撤旧检查及其它未领取子预览。
      if (result?.outcome === 'committed' || result?.outcome === 'unknown') {
        if (source.sourceId) try { await this.sources.retire(source.sourceId); } catch { result = { ...result, cleanupWarning: true }; }
        const inspection = this.inspections.get(source.inspectionId);
        if (inspection) try { await this.discard('inspection', inspection); } catch { result = { ...result, cleanupWarning: true }; }
        else for (const child of this.previews.values()) if (child.inspectionId === source.inspectionId) try { await this.discard('preview', child); } catch { result = { ...result, cleanupWarning: true }; }
      }
      try { await this.finish(input.taskId, operation); } catch { if (result) result = { ...result, cleanupWarning: true }; }
      if (source.recordColumns) this.applyingRecords.delete(source.inspectionId);
    }
    if (!result) throw Error(stale);
    this.ports.event({ taskId: input.taskId, status: result.fact.commitAcknowledged ? 'completed' : operation.cancelled && result.outcome !== 'unknown' ? 'cancelled' : 'failed', progress: result.fact.commitAcknowledged ? 100 : 0, message: sqliteImportFactMessage(result.fact) }); return result;
  }
  /** IPC最终同步发布门守住检查/预览完成后的取消与导航窗口。 */
  assertPublication(owner: ColumnsInvocation, value: unknown, command: string): void {
    if (command === 'sqlite.importSource.inspect') return this.sources.assertPublication(owner, value);
    const publication = value && typeof value === 'object' ? this.publications.get(value) : undefined;
    if (!publication || !this.ports.same(publication.owner, owner)) throw Error(stale);
    this.publications.delete(value as object);
    const output = value as SqliteTableImportInspectOutput | SqliteTableImportPreviewOutput;
    const inspection = command === 'sqlite.tableImport.inspect' || command === 'sqlite.tableImport.inspectRecords' || command === 'sqlite.tableImport.inspectPostgres';
    if (inspection === ('ok' in output)) throw Error(stale);
    if ('ok' in output && !output.ok) { publication.check(); this.ports.assert(owner); return; }
    const id = 'ok' in output ? output.previewId : output.inspectionId;
    const source = inspection ? this.inspections.get(id) : this.previews.get(id);
    if (!source || command.endsWith('Records') !== !!source.recordColumns || !this.ports.same(source.owner, owner)) throw Error(stale);
    try { publication.check(); this.valid(source); }
    catch (reason) { void this.discard(inspection ? 'inspection' : 'preview', source).catch(() => {}); this.observe(); throw reason; }
  }
  /** 内部调用同样严格校验公开合同，私有路径和回调只在Main注入。 */
  async request(owner: ColumnsInvocation, command: string, input: unknown): Promise<unknown> {
    if (command.startsWith('sqlite.importSource.')) return this.sources.request(owner, command, input);
    switch (command) {
      case 'sqlite.tableImport.inspect': return this.inspect(owner, sqliteTableImportInspectSchema.parse(input));
      case 'sqlite.tableImport.inspectPostgres': return this.inspect(owner, sqliteImportPostgresSchema.parse(input));
      case 'sqlite.tableImport.inspectMysql': return this.inspect(owner, sqliteImportMysqlSchema.parse(input));
      case 'sqlite.tableImport.inspectRecords': return this.inspect(owner, sqliteTableImportInspectRecordsSchema.parse(input));
      case 'sqlite.tableImport.preview': return this.preview(owner, sqliteTableImportPreviewSchema.parse(input));
      case 'sqlite.tableImport.previewRecords': return this.preview(owner, sqliteTableImportPreviewRecordsSchema.parse(input));
      case 'sqlite.tableImport.apply': return this.apply(owner, sqliteTableImportApplySchema.parse(input));
      case 'sqlite.tableImport.release': return this.release(owner, sqliteTableImportReleaseSchema.parse(input));
      default: throw Error('SQLite导入命令未声明');
    }
  }
}
