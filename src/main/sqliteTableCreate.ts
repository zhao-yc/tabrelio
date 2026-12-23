import { randomUUID } from 'node:crypto';
import { realpath, stat } from 'node:fs/promises';
import type { SqliteConnectionProfile } from '../shared/contracts';
import type { DataTransferObjects } from '../shared/dataTransferReceipt';
import { sqliteSynchronizedTriggerDefinition } from '../shared/sqliteObjects';
import { buildSqliteStagedTableCreate, buildSqliteTableCreate, sqliteExistingTransferAction, sqliteExistingTransferBatchAction, sqliteTableCreateApplySchema, sqliteTableCreateConfirmation, sqliteTableCreateNames, sqliteTableCreateLimits as limits, sqliteTransferIncludesReplacement, writesExistingSqliteTables, type SqliteExistingTransferMode, type SqliteTableCopyDraft, type SqliteTableExistingTransferDraft, type SqliteTableCreatePreviewInput, type SqliteTableCreatePreviewOutput, type SqliteTableCreateApplyInput, type SqliteTableCreateFact, type SqliteTableCreateOutcome } from '../shared/sqliteTableCreate';
import { SqliteDriverError, type SqliteDriverSession } from '../engine/sqlite/session';
import { sqliteDriverLimits, sqliteExportTextFunction, type SqliteFileIdentity, type SqliteValue } from '../engine/sqlite/protocol';
import { quoteSqliteIdentifier as quote, type SqliteTableBrowseControl } from './sqliteTableBrowse';
import { prepareSqliteCopyGroup, SqliteTableCopyDataError, verifySqliteTableCopy, type SqliteCopyBatch } from './sqliteTableCopy';
import { prepareSqliteExistingTransfer, runSqliteExistingTransferChecks, runSqliteVerifiedTransfer, SqliteExistingTransferMismatch } from './sqliteTableExistingTransfer';
import { compileTriggerEvents } from './sqliteObjects';
import { SqliteTransferForeignKeyError } from './sqliteTableTransferForeignKeys';
import { prepareSqliteTransferViews, verifySqliteTransferView, type SqliteTransferView } from './sqliteTableTransferViews';
import { writeSqliteDatabaseTable, type SqliteDatabaseCreatePlan } from './sqliteDatabaseTableCreate';
import type { SqliteTransferFile } from './sqliteTableImport';

type LocalCreateInput = Exclude<SqliteTableCreatePreviewInput, { fromDatabase: unknown }>;
export type SqliteTableCreatePreviewRequest = LocalCreateInput & { assertCurrent(): void; databasePlan?: SqliteDatabaseCreatePlan };
export interface SqliteTableCreateApplyRequest extends SqliteTableCreateApplyInput {
  operationId: string;
  assertCurrent(): void;
  recordCreateFact(fact: SqliteTableCreateFact, transferred?: DataTransferObjects): void;
  snapshotFile?: SqliteTransferFile;
}
export interface SqliteTableCreateControl extends SqliteTableBrowseControl { beginCommit(): void; }
type CopyGroup = Awaited<ReturnType<typeof prepareSqliteCopyGroup>>;
type ExistingGroup = Awaited<ReturnType<typeof prepareSqliteExistingTransfer>>;
type ExistingWrites = Pick<ExistingGroup, 'tables' | 'writes' | 'keyChecks' | 'checks'> & { action: NonNullable<SqliteTableCreateFact['action']> };
const existingTransferHints: Record<ExistingWrites['action'], string> = {
  append: '仅追加记录。核对映射后的原生存储值，发生冲突或值变化时整批回滚。',
  merge: '按所选目标键匹配。保留目标原主键及未映射字段，遇重复键、类型转换或关联写入时整批回滚。',
  'update-existing': '按所选目标键匹配，只更新匹配记录的已映射非主键字段。跳过缺失记录，提交前复核匹配范围、来源值和待覆盖的目标原值。',
  'skip-existing': '按所选目标键匹配，只插入目标缺失的记录。匹配记录保留原值，提交前复核来源值及匹配范围。',
  replace: '按每张目标表选择的范围删除旧记录，再写入来源记录。条件替换会核对新增记录也满足目标条件。',
  mixed: '逐表使用预览所示的方式写入，整批在一个目标事务中执行。',
  'mixed-replace': '先删除选定的替换范围，再按配对写入。条件替换会核对新增记录也满足目标条件。',
};
const existingTransferScopeChanged: Partial<Record<ExistingWrites['action'], string>> = {
  replace: '来源选中记录、目标原记录或两端定义已变化，请重新预览',
  'mixed-replace': '来源选中记录、目标原记录或两端定义已变化，请重新预览',
  'update-existing': '来源记录、主键匹配范围、将覆盖的目标字段或两端定义已变化，请重新预览',
  'skip-existing': '来源记录、主键匹配范围或两端定义已变化，请重新预览',
};

function existingTransferKeyNotice(table: ExistingWrites['tables'][number]): string[] {
  if (!table.matchKey) return [];
  const { name, columns } = table.matchKey;
  const prefix = `${table.target} · 匹配键 ${name}`;
  const detail = `${prefix}（${columns.join('、')}）`;
  // 目录允许宽复合键，预览警告保持在原 IPC 限额内，完整键仍可在字段映射和 SQL 中核对。
  return [detail.length <= 4096 ? detail : `${prefix}（${columns.length} 个字段）`];
}

function existingTransferCounts(table: ExistingWrites['tables'][number]): string {
  switch (table.mode) {
    case 'merge': return `匹配 ${table.matched} 行，更新 ${table.updated} 行，插入 ${table.inserted} 行`;
    case 'update-existing': return `匹配 ${table.matched} 行，更新 ${table.updated} 行，跳过 ${table.rows - table.updated} 行`;
    case 'skip-existing': return `匹配 ${table.matched} 行，插入 ${table.inserted} 行，跳过 ${table.matched} 行`;
    case 'replace': return (table.filteredTarget ? '条件内' : '') +
      `删除 ${table.deleted} 行，写入 ${table.rows} 行` +
      (table.rows === 0 ? table.filteredTarget ? '（仅删除命中记录）' : '（目标表将为空）' : '');
    case 'append': return `${table.rows} 行`;
  }
}

type Compiled = Omit<CopyGroup['compiled'], 'parameters'> & { parameters?: Record<number, SqliteValue[]> };
type TransferDraft = Extract<SqliteTableCreatePreviewInput, { copy: unknown }>['copy'];
export interface SqliteCreateSnapshot {
  target: SqliteTableCreatePreviewOutput['target']; profile: SqliteConnectionProfile; identity: SqliteFileIdentity;
  schemaVersion: string; version: string; compiled: Compiled;
  staged?: { columns: string[]; count: number };
  databasePlan?: SqliteDatabaseCreatePlan;
  copy?: { draft: TransferDraft; sourceKey: string; tables: CopyGroup['tables']; parents?: CopyGroup['parents']; existing?: ExistingWrites; views?: SqliteTransferView[]; attachment?: { profile: SqliteConnectionProfile; identity: SqliteFileIdentity } };
}
export interface SqliteCreateClaim extends SqliteCreateSnapshot { id: string; expires: number; confirmation: string; bytes: number; }

const copyTableNames = ({ target, copy }: Pick<SqliteCreateSnapshot, 'target' | 'copy'>) =>
  copy && 'tables' in copy.draft ? copy.draft.tables.map(table => table.name) : [target.table];

/** 新建和已有表分别编排，预览按原配对顺序返回计数，不带出筛选参数、行摘要或内部校验计划。 */
function transferRows(copy: SqliteCreateSnapshot['copy']) {
  if (!copy || !('tables' in copy.draft) || !copy.draft.tables.length) return;
  return copy.draft.tables.map(({ source, name: target }) => {
    const write = copy.existing?.tables.find(table => table.source === source && table.target === target);
    if (write) return { source, target, rows: write.rows, inserted: write.inserted, updated: write.updated, deleted: write.deleted,
      ...(write.compareFields ? { compareFields: write.compareFields } : {}) };
    const created = copy.tables.find(({ draft }) => draft.source === source && draft.name === target);
    const rows = created?.draft.mode === 'structure' ? 0 : Number(created?.scope?.rows);
    if (!Number.isSafeInteger(rows) || rows < 0) throw Error('SQLite 传输表的预览行数无效');
    return { source, target, rows, inserted: rows, updated: 0, deleted: 0 };
  });
}

function offsetStatements<T>(values: Record<number, T>, offset: number): Record<number, T> {
  return Object.fromEntries(Object.entries(values).map(([index, value]) => [Number(index) + offset, value]));
}

/** 混合批次先建空表，再执行已有表的校验和写入，最后复制新表数据并安装触发器。 */
async function prepareTableTransfer(driver: SqliteDriverSession, draft: TransferDraft, control: SqliteTableBrowseControl):
  Promise<Omit<NonNullable<SqliteCreateSnapshot['copy']>, 'draft' | 'attachment'> & { compiled: Compiled }> {
  if (!('tables' in draft)) return prepareSqliteCopyGroup(driver, draft, control);
  const copies: (SqliteCopyBatch['tables'][number] & { mode: SqliteTableCopyDraft['mode'] })[] = [];
  const writes: (SqliteTableExistingTransferDraft['tables'][number] & { mode: SqliteExistingTransferMode })[] = [];
  for (const entry of draft.tables) {
    const mode = entry.mode ?? draft.mode;
    if (writesExistingSqliteTables(mode)) writes.push({ ...entry, mode });
    else copies.push({ source: entry.source, name: entry.name, sourceFilter: entry.sourceFilter, mode });
  }
  const parents = [...(draft.parentTables ?? []), ...writes.map(({ source, name }) => ({ source, target: name }))];
  const [firstCopy] = copies, [firstWrite] = writes;
  const creation = firstCopy ? await prepareSqliteCopyGroup(driver, { sourceConnectionId: draft.sourceConnectionId,
    mode: firstCopy.mode, tables: copies, parentTables: parents.length ? parents : undefined, includeTriggers: draft.includeTriggers,
  }, control) : undefined;
  const action = sqliteExistingTransferBatchAction(draft);
  if (!firstWrite || !action) {
    if (!creation) throw Error('SQLite 批量传输缺少有效表配对');
    return creation;
  }
  const plan = await prepareSqliteExistingTransfer(driver, { sourceConnectionId: draft.sourceConnectionId, mode: firstWrite.mode, tables: writes }, control);
  const existing = { action, tables: plan.tables, writes: plan.writes, checks: plan.checks, keyChecks: plan.keyChecks };
  if (!creation) return { compiled: plan.compiled, sourceKey: plan.sourceKey, tables: [], existing };

  const definitions = creation.compiled.sql.slice(creation.deferForeignKeys ? 1 : 0, creation.firstInsert);
  const tailOffset = definitions.length + plan.compiled.sql.length - creation.firstInsert;
  const compiled = {
    sql: [plan.compiled.sql[0], ...definitions, ...plan.compiled.sql.slice(1), ...creation.compiled.sql.slice(creation.firstInsert)],
    storedSql: creation.compiled.storedSql,
    parameters: { ...offsetStatements(plan.compiled.parameters, definitions.length), ...offsetStatements(creation.compiled.parameters, tailOffset) },
  };
  return { compiled, sourceKey: JSON.stringify([creation.sourceKey, plan.sourceKey]), parents: creation.parents,
    tables: creation.tables.map(table => table.insertAt === undefined ? table : { ...table, insertAt: table.insertAt + tailOffset }),
    existing: { ...existing, writes: offsetStatements(plan.writes, definitions.length),
      checks: offsetStatements(plan.checks, definitions.length), keyChecks: offsetStatements(plan.keyChecks, definitions.length) } };
}

/** 表记录写完后登记视图，供后续安装的触发器解析。视图失败时回滚此前的建表和写入。 */
async function prepareTransfer(driver: SqliteDriverSession, draft: TransferDraft, control: SqliteTableBrowseControl): ReturnType<typeof prepareTableTransfer> {
  if (!('tables' in draft) || !draft.views) return prepareTableTransfer(driver, draft, control);
  const tables = draft.tables.length ? await prepareTableTransfer(driver, draft, control) : undefined;
  const { views, sourceKey } = await prepareSqliteTransferViews(driver, draft, control);
  const original = tables?.compiled ?? { sql: [], storedSql: [] };
  const firstTrigger = original.sql.length - original.storedSql.filter(item => item.type === 'trigger').length;
  const sql = [...original.sql.slice(0, firstTrigger), ...views.map(view => view.sql), ...original.sql.slice(firstTrigger)];
  return { ...tables, tables: tables?.tables ?? [], views, compiled: { ...original, sql },
    sourceKey: JSON.stringify([tables?.sourceKey, sourceKey]) };
}

const stale = 'SQLite建表预览已失效，请重新读取并明确预览';
const integer = (value: SqliteValue | undefined): string => { if (!value || typeof value !== 'object' || value.type !== 'integer') throw Error('SQLite建表目录整数事实无效'); return value.value; };

/** 私有设计及编译计划不和公共输出共享引用，预览后不能改写DDL或默认值。 */
function immutable<T>(value: T): T { if (value && typeof value === 'object') { for (const field of Object.values(value)) immutable(field); Object.freeze(value); } return value; }
/** 不比较mtime/ctime；合法其它行写入不会被误认成路径替换。 */
export async function assertSqliteCreateFile(snapshot: Pick<SqliteCreateSnapshot, 'profile' | 'identity'>, control: Pick<SqliteTableBrowseControl, 'check'>): Promise<void> {
  control.check();
  try {
    const canonical = await realpath(snapshot.profile.sqlite.filePath!); control.check();
    if (canonical !== snapshot.identity.path) throw Error('SQLite建表源路径身份已变化');
    const current = await stat(snapshot.profile.sqlite.filePath!, { bigint: true }); control.check();
    if (!current.isFile() || current.dev.toString() !== snapshot.identity.device || current.ino.toString() !== snapshot.identity.inode) throw Error('SQLite建表源文件身份已变化');
  } catch { control.check(); throw Error('SQLite建表源文件身份已变化或无法确认，本次拒绝提交'); }
}
/** 每次元数据只接完整单语句，预算不足不能冒充名称可用或定义已核验。 */
async function read(driver: SqliteDriverSession, sql: string, parameters: SqliteValue[], maximum: number, control: Pick<SqliteTableBrowseControl, 'check'>): Promise<SqliteValue[][]> {
  control.check(); const values: SqliteValue[][] = [];
  const result = await driver.execute(sql, { parameters, maxRows: maximum, maxBytes: 4 * 1024 * 1024, onBatch: batch => { control.check(); values.push(...batch.rows); } });
  control.check(); if (result.statements.length !== 1 || result.statements[0].truncated || result.statements[0].rows !== values.length) throw Error('SQLite建表元数据未完整返回'); return values;
}
/** table/view/index共用SQLite ASCII NOCASE命名空间，trigger名称不占该空间。 */
export async function assertSqliteCreateNamesAvailable(driver: SqliteDriverSession, compiled: Compiled, control: Pick<SqliteTableBrowseControl, 'check'>, views: readonly SqliteTransferView[] = []): Promise<void> {
  for (const trigger of [false, true]) {
    const names = compiled.storedSql.filter(value => (value.type === 'trigger') === trigger).map(value => value.name);
    if (!trigger) names.push(...views.map(view => view.name));
    if (!names.length) continue;
    if (new Set(names.map(name => name.replace(/[A-Z]/g, letter => letter.toLowerCase()))).size !== names.length)
      throw Error(trigger ? 'SQLite 计划中的触发器名称重复' : views.length ? 'SQLite 计划中的表、视图或索引名称重复' : '本次 SQLite 计划中的新表或索引名称重复');
    const kinds = trigger ? "type='trigger'" : "type IN ('table','view','index')";
    const occupied = await read(driver, 'SELECT name FROM main.sqlite_schema WHERE ' + kinds +
      ' AND name COLLATE NOCASE IN (' + names.map(() => '?').join(',') + ') LIMIT 1', names, 1, control);
    if (occupied.length) throw Error(trigger ? `SQLite 目标触发器名称已被占用：${occupied[0][0]}` : views.length ?
      `SQLite 目标名称「${occupied[0][0]}」已被占用` : 'SQLite计划的表或索引名称已被占用，请修改设计并重新预览');
  }
}

/** 原只读连接BEGIN取目录快照；不执行任何CREATE，也不借用用户标签事务。 */
export async function prepareSqliteCreateSnapshot(driver: SqliteDriverSession, input: LocalCreateInput, profile: SqliteConnectionProfile,
  control: SqliteTableBrowseControl, sourceProfile?: SqliteConnectionProfile, databasePlan?: SqliteDatabaseCreatePlan): Promise<SqliteCreateSnapshot> {
  if (!driver.readOnly || !driver.identity) throw Error('SQLite建表预览必须使用有真实文件身份的独立只读连接');
  const version = /^(\d+)\.(\d+)\.(\d+)/.exec(driver.version), versionNumber = version ? Number(version[1]) * 1000000 + Number(version[2]) * 1000 + Number(version[3]) : 0;
  if ('design' in input && (input.design.strict && versionNumber < 3037000 || input.design.withoutRowid && versionNumber < 3008002)) throw Error('当前SQLite版本不支持设计使用的表选项');
  if ('staged' in input && versionNumber < 3037000) throw Error('暂存新表需要支持 STRICT 的 SQLite 版本');
  const context = { profile: structuredClone(profile), identity: driver.identity };
  const copySource = 'copy' in input ? input.copy.sourceConnectionId : undefined;
  const sourceId = copySource === profile.id ? undefined : copySource, sourceIdentity = driver.copySourceIdentity;
  if (sourceId ? sourceProfile?.id !== sourceId || !sourceIdentity : !!sourceProfile || !!sourceIdentity) throw Error('SQLite 复制源连接与实际文件不一致');
  const attachment = sourceProfile && sourceIdentity ? { profile: structuredClone(sourceProfile), identity: sourceIdentity } : undefined;
  let snapshot: SqliteCreateSnapshot | undefined;
  let failure: unknown, failed = false;
  try {
    await assertSqliteCreateFile(context, control); if (attachment) await assertSqliteCreateFile(attachment, control);
    await driver.execute('BEGIN'); control.check();
    const schemaVersion = integer((await read(driver, 'PRAGMA main.schema_version', [], 1, control))[0]?.[0]);
    const [table] = sqliteTableCreateNames(input);
    let compiled: Compiled, copy: SqliteCreateSnapshot['copy'];
    let staged: SqliteCreateSnapshot['staged'];
    if ('design' in input) compiled = buildSqliteTableCreate(input.design);
    else if ('staged' in input) {
      compiled = buildSqliteStagedTableCreate(input.staged, sqliteDriverLimits.columns);
      staged = { columns: [...input.staged.columns], count: input.staged.rows.length };
    }
    else {
      const { compiled: statements, ...plan } = await prepareTransfer(driver, input.copy, control);
      compiled = statements;
      copy = { draft: structuredClone(input.copy), ...plan, attachment };
    }
    snapshot = { ...context, target: { connectionId: profile.id, database: 'main', table }, schemaVersion, version: driver.version,
      compiled: immutable(compiled), copy: immutable(copy), staged: immutable(staged), databasePlan: immutable(databasePlan) };
    await assertSqliteCreateNamesAvailable(driver, snapshot.compiled, control, copy?.views); await assertSqliteCreateFile(snapshot, control);
    if (attachment) await assertSqliteCreateFile(attachment, control);
  } catch (reason) { failed = true; failure = reason; }
  control.beginCleanup();
  if (driver.isUsable && driver.transaction === true) try { await driver.execute('ROLLBACK'); } catch (reason) { control.cleanupFailed(reason); failure = failed ? new AggregateError([failure, reason], 'SQLite建表预览失败且读事务回滚未确认') : reason; failed = true; }
  else if (!driver.isClosed && driver.transaction !== false) { const reason = Error('SQLite建表预览读事务状态未知'); control.cleanupFailed(reason); failure = failed ? new AggregateError([failure, reason], 'SQLite建表预览收尾未确认') : reason; failed = true; }
  if (failed) throw failure; control.check(); return snapshot!;
}

function existingTransferSuccess({ action, tables }: ExistingWrites, copiedRows?: string): string {
  const updated = tables.reduce((sum, table) => sum + table.updated, 0);
  const inserted = tables.reduce((sum, table) => sum + table.inserted, 0);
  const scope = `${tables.length} 张 SQLite 表`;
  switch (action) {
    case 'merge': return `已合并 ${scope}，更新 ${updated} 行，插入 ${inserted} 行`;
    case 'update-existing': return `已处理 ${scope}，更新 ${updated} 行，跳过 ${tables.reduce((sum, table) => sum + table.rows, 0) - updated} 行`;
    case 'skip-existing': return `已处理 ${scope}，插入 ${inserted} 行，跳过 ${tables.reduce((sum, table) => sum + table.matched, 0)} 行`;
    case 'replace': return `已替换 ${scope}的数据，删除 ${tables.reduce((sum, table) => sum + table.deleted, 0)} 行，写入 ${inserted} 行`;
    case 'append': return `已向 ${scope}追加 ${copiedRows ?? '0'} 行`;
    case 'mixed': return `已传输 ${scope}，更新 ${updated} 行，写入 ${inserted} 行`;
    case 'mixed-replace': return `已传输 ${scope}，删除 ${tables.reduce((sum, table) => sum + table.deleted, 0)} 行，更新 ${updated} 行，写入 ${inserted} 行`;
  }
}

/** 一次性能力只存小型设计/DDL与真实来源事实，终态不会永久引用utility或用户session。 */
export class SqliteTableCreates {
  private readonly previews = new Map<string, SqliteCreateClaim>();
  private bytes = 0;
  private drop(id: string): void { const value = this.previews.get(id); if (value) { this.bytes -= value.bytes; this.previews.delete(id); } }
  private prune(): void { for (const value of this.previews.values()) if (value.expires <= Date.now()) this.drop(value.id); }
  /** 只在原只读driver正常关闭且实际exit之后由Runtime发布。 */
  publish(snapshot: SqliteCreateSnapshot): SqliteTableCreatePreviewOutput {
    const counts = transferRows(snapshot.copy);
    this.prune(); const bytes = Buffer.byteLength(JSON.stringify(snapshot)); if (this.previews.size >= limits.previews || this.bytes + bytes > limits.previewBytes) throw Error('SQLite建表预览预算已满，请释放旧预览');
    const existing = snapshot.copy?.existing;
    const tables = copyTableNames(snapshot), views = snapshot.copy?.views ?? [];
    const viewNames = views.map(view => view.name), names = [...tables, ...viewNames], batch = names.length > 1;
    const value = { ...snapshot, id: randomUUID(), confirmation: sqliteTableCreateConfirmation(names, existing?.action), expires: Date.now() + limits.previewLifetimeMs, bytes }; this.previews.set(value.id, value); this.bytes += bytes;
    const mixed = existing?.action === 'mixed' || existing?.action === 'mixed-replace';
    const warnings = existing ? [existingTransferHints[existing.action],
      ...(!value.copy?.attachment ? ['同文件传输会在同一事务内重新核对来源及目标。来源表不会作为写入目标。'] : []),
      ...existing.tables.flatMap(table => [
        `${table.source} → ${table.target} · ${mixed ? sqliteExistingTransferAction[table.mode] + ' · ' : ''}${existingTransferCounts(table)}`,
        ...existingTransferKeyNotice(table),
        ...(table.foreignKeyRemaps ? [`${table.target} · 按${table.waitsForParents ? '同批写入后的' : '已有'}父记录转换 ${table.foreignKeyRemaps} 项外键`] : []),
      ])] : views.length && !tables.length ? ['来源文件只读打开。'] : batch ? ['来源文件只读打开。批内外键按目标表名重新绑定，显式索引使用新名称。'] :
      value.copy ? [value.copy.attachment ? '来源文件只读打开。自引用改为副本，显式索引生成新名称。' : '外键保留原引用，自引用改为副本。显式索引生成新名称。'] : [];
    const draft = value.copy?.draft;
    const copies = value.copy?.tables ?? [];
    const dataCopies = copies.filter(({ draft }) => draft.mode === 'data');
    const triggerCount = value.compiled.storedSql.filter(item => item.type === 'trigger').length;
    if (copies.length) {
      if (existing || dataCopies.length > 0 && dataCopies.length < copies.length) for (const { draft: table } of copies)
        warnings.push(`${table.source} → ${table.name} · 新建${table.mode === 'data' ? '结构和数据' : '空表'}`);
      warnings.push(triggerCount ? `将复制 ${triggerCount} 个触发器。${dataCopies.length ? '数据写入后安装，' : ''}ON 绑定到新表，WHEN 和正文引用在目标库解析。` :
        draft && 'includeTriggers' in draft && draft.includeTriggers ? '所选来源表没有触发器。' : '本次不复制触发器。');
      if (triggerCount && !value.copy?.attachment) warnings.push('本文件使用新触发器名称。请核对正文中仍指向来源表的引用。');
    }
    for (const view of views) warnings.push(`${view.source} → ${view.name} · 新建视图，核对 ${view.columns.length} 个输出列`);
    for (const parent of value.copy?.parents ?? []) warnings.push(`使用已有父表 ${parent.source} → ${parent.target}`);
    const filtered = draft && 'tables' in draft && draft.tables.some(table => table.sourceFilter);
    if (sqliteTransferIncludesReplacement(existing?.action)) warnings.push('重新核对选中来源值与目标原记录。任一端变化、约束冲突或删除波及其它记录时须重新预览或修正配对。');
    else if (filtered) warnings.push('来源筛选条件使用类型绑定。确认后读取本次事务的筛选结果，所选行数变化时需要重新预览。');
    if (dataCopies.length) {
      warnings.push('复制前复核待传记录的原值，提交前回读副本。来源记录变化时须重新预览。');
      warnings.push('生成列重新计算，AUTOINCREMENT 按副本现有行重新建立高水位。');
      for (const { draft: table, scope } of dataCopies) if (scope)
        warnings.push(`${table.source} → ${table.name} · ${table.sourceFilter ? '筛选后' : '全部'} ${scope.rows} 行`);
    }
    if (value.staged) warnings.push(`写入已暂存的 ${value.staged.count} 行，提交前核对每格的值及存储类型。`);
    if (value.databasePlan) warnings.push(value.databasePlan.rows === null ? '确认后按预览创建字段。' :
      `确认后重新核对来源，在同一个事务内新建表并写入 ${value.databasePlan.rows} 行。`);
    if (value.profile.sqlite.readOnly) warnings.push('当前 SQLite 连接为只读，仅可预览');
    return { previewId: value.id, target: { ...value.target }, expiresAt: new Date(value.expires).toISOString(), confirmation: value.confirmation,
      sql: [...value.compiled.sql], warnings, ...(batch && tables.length ? { tables } : {}),
      ...(counts ? { transferRows: counts } : {}),
      ...(views.length ? { views: viewNames } : {}), ...(triggerCount ? { triggerCount } : {}),
      ...(value.databasePlan ? { databaseTransfer: { rows: value.databasePlan.rows, insertSql: value.databasePlan.insertSql } } : {}) };
  }
  release(id: string): void { this.drop(id); }
  releaseConnection(id: string): void { for (const value of this.previews.values()) if (value.target.connectionId === id || value.copy?.draft.sourceConnectionId === id) this.drop(value.id); }
  /** 确认文字错误同样立即消费原ID；重复apply不能重放。 */
  claim(input: SqliteTableCreateApplyInput): SqliteCreateClaim {
    const parsed = sqliteTableCreateApplySchema.parse(input); this.prune(); const value = this.previews.get(parsed.previewId); if (!value) throw Error(stale); this.drop(value.id); if (parsed.confirmation !== value.confirmation) throw Error(stale); return value;
  }
}

/** 原生回读使用准确的文本字节；按多重集合比较可以保留重复行，且不会把列名 rowid 误当定位键。 */
async function verifySqliteStagedRows(driver: SqliteDriverSession, claim: SqliteCreateClaim,
  staged: NonNullable<SqliteCreateClaim['staged']>, control: SqliteTableBrowseControl) {
  const width = staged.columns.length;
  const values = Object.values(claim.compiled.parameters ?? {}).flat();
  const expected = Array.from({ length: staged.count }, (_, index) => JSON.stringify(values.slice(index * width, (index + 1) * width))).sort();
  const columns = staged.columns.map(name => {
    const column = quote(name);
    return `CASE WHEN typeof(${column})='text' THEN ${sqliteExportTextFunction}(${column},CAST(${column} AS BLOB)) ELSE ${column} END`;
  });
  const actual = await read(driver, `SELECT ${columns.join(', ')} FROM "main".${quote(claim.target.table)}`, [], staged.count + 1, control);
  if (values.length !== staged.count * width || actual.length !== staged.count ||
      JSON.stringify(actual.map(row => JSON.stringify(row)).sort()) !== JSON.stringify(expected))
    throw Error('SQLite 副本的值、存储类型或行数与暂存记录不同');
}

/** 原BEGIN之前拒绝也给明确事实；同步持久回调失败只添warning，不擅自补发任何SQL。 */
export function sqliteCreateNotSent(claim: SqliteCreateClaim, input: SqliteTableCreateApplyRequest): SqliteTableCreateOutcome {
  const fact: SqliteTableCreateFact = { operationId: input.operationId, target: { ...claim.target }, ...(claim.copy?.existing ? { action: claim.copy.existing.action } : {}), phase: 'not-sent', requestedStatements: claim.compiled.sql.length, completedStatements: 0, commitMayHaveBeenSent: false, commitAcknowledged: false, rollbackAcknowledged: false };
  let warning = false; try { const result: unknown = input.recordCreateFact(fact); if (result && typeof (result as { then?: unknown }).then === 'function') throw Error('SQLite建表事实必须同步持久化'); } catch { warning = true; }
  return { operationId: input.operationId, target: { ...claim.target }, outcome: 'not-sent', definitionVerified: false, fact, message: 'SQLite新建表未发送，连接或预览事实已变化，请重新明确预览', ...(warning ? { cleanupWarning: true } : {}) };
}

/** 独立写事务锁内核对来源和全部目标定义，外键及触发器编译通过后才提交。 */
export async function applySqliteTableCreate(driver: SqliteDriverSession, claim: SqliteCreateClaim, input: SqliteTableCreateApplyRequest, control: SqliteTableCreateControl): Promise<SqliteTableCreateOutcome> {
  let begun = false, commitSent = false, committed = false, rollback = false, verified = false, completedStatements = 0, warning = false;
  let copiedRows: string | undefined, writeError: string | undefined;
  let transferred: DataTransferObjects | undefined;
  const changes = new Map<number, string>();
  const copy = claim.copy, existing = copy?.existing, views = copy?.views ?? [];
  const batch = (copy?.tables.length ?? 0) + views.length > 1;
  // 复制计划把触发器集中在末尾，仅为对应的 CREATE 语句授予对象创建能力。
  const triggers = claim.compiled.storedSql.filter(item => item.type === 'trigger');
  const firstTrigger = claim.compiled.sql.length - triggers.length;
  const firstView = firstTrigger - views.length;
  const fact = (phase: SqliteTableCreateFact['phase']): SqliteTableCreateFact => ({ operationId: input.operationId, target: { ...claim.target }, ...(existing ? { action: existing.action } : {}), phase, requestedStatements: claim.compiled.sql.length, completedStatements, commitMayHaveBeenSent: commitSent || phase === 'commit-pending', commitAcknowledged: committed, rollbackAcknowledged: rollback });
  const record = (phase: SqliteTableCreateFact['phase']) => {
    const value: unknown = input.recordCreateFact(fact(phase), phase === 'committed' ? transferred : undefined);
    if (value && typeof (value as { then?: unknown }).then === 'function') throw Error('SQLite建表事实必须同步持久化');
  };
  try {
    control.check(); if (driver.readOnly || JSON.stringify(driver.identity) !== JSON.stringify(claim.identity) || driver.version !== claim.version) throw Error('SQLite建表实际连接或版本已变化');
    const attachment = claim.copy?.attachment;
    if (JSON.stringify(attachment?.identity) !== JSON.stringify(driver.copySourceIdentity)) throw Error('SQLite 复制源文件已变化');
    await assertSqliteCreateFile(claim, control); if (attachment) await assertSqliteCreateFile(attachment, control);
    record('not-sent');
    try { await driver.execute('BEGIN IMMEDIATE'); begun = true; }
    catch (reason) { if (reason instanceof SqliteDriverError && reason.completedStatements === 1 && reason.completedResults[0]?.transaction === true) begun = true; throw reason; }
    control.check(); await assertSqliteCreateFile(claim, control); if (attachment) await assertSqliteCreateFile(attachment, control);
    if (integer((await read(driver, 'PRAGMA main.schema_version', [], 1, control))[0]?.[0]) !== claim.schemaVersion) throw Error('SQLite目录版本已变化，请重新预览');
    if (copy) {
      const current = await prepareTransfer(driver, copy.draft, control);
      if (current.sourceKey !== copy.sourceKey) {
        if (copy.tables.some(({ scope }, index) => scope &&
          (scope.rows !== current.tables[index]?.scope?.rows || scope.digest !== current.tables[index]?.scope?.digest)))
          throw new SqliteTableCopyDataError('SQLite 待复制的来源记录已变化，请重新预览');
        if (existing?.tables.some(table => table.foreignKeyRemaps))
          throw new SqliteExistingTransferMismatch('来源记录、父键配对结果或两端定义已变化，请重新预览');
        if (existing) throw new SqliteExistingTransferMismatch(existing.tables.some(table => table.matchKey) ?
          '来源记录、唯一键匹配范围、目标原值或两端定义已变化，请重新预览' :
          existingTransferScopeChanged[existing.action] ?? (attachment ? '来源记录数、匹配数量、字段映射或两端定义已变化'
            : '来源记录、匹配数量、字段映射或两端定义已变化'));
        throw Error('SQLite复制来源定义已变化');
      }
    }
    await assertSqliteCreateNamesAvailable(driver, claim.compiled, control, views); record('writing');
    for (const [index, sql] of claim.compiled.sql.entries()) {
      control.check();
      try {
        const checks = existing?.checks[index];
        if (checks) await runSqliteExistingTransferChecks(driver, checks, control);
        const write = existing?.writes[index];
        const checked = write ? await runSqliteVerifiedTransfer(driver, write, control) : undefined;
        const trigger = triggers[index - firstTrigger], view = views[index - firstView];
        const result = checked?.result ?? await driver.execute(sql, { parameters: claim.compiled.parameters?.[index] ?? [],
          ...(trigger ? { createGuard: { kind: 'trigger', name: trigger.name, allowedRelations: [trigger.table] } } :
            view ? { createGuard: { kind: 'view', name: view.name, allowedRelations: [] } } : {}) });
        if (result.statements.length !== 1 || result.statements[0].truncated) throw Error('SQLite建表缺少完整原生事实');
        completedStatements++;
        if (write || copy?.tables.some(table => table.insertAt === index)) changes.set(index, result.statements[0].changes);
        if (checked?.unintended) throw new SqliteExistingTransferMismatch('目标写入引发了关联记录变更');
        if (checked?.outsideScope) throw new SqliteExistingTransferMismatch('有新增记录不满足目标筛选条件');
        if (checked && !checked.matches) throw new SqliteExistingTransferMismatch('目标写入值与来源不同，请核对目标字段类型');
      }
      catch (reason) {
        if (reason instanceof SqliteDriverError && reason.completedStatements === 1 && reason.completedResults.length === 1 && reason.completedResults[0].index === 0 && reason.completedResults[0].rows === 0 && !reason.completedResults[0].truncated) completedStatements++;
        const keyCheck = existing?.keyChecks[index];
        if (keyCheck && reason instanceof SqliteDriverError && /^SQLITE_NATIVE_\d+$/.test(reason.code) && Number(reason.code.slice('SQLITE_NATIVE_'.length)) % 256 === 19)
          throw new SqliteExistingTransferMismatch(keyCheck === 'unique'
            ? '来源匹配键含空值、重复值或不符合目标键类型'
            : '来源主键含空值、重复值或不符合目标主键类型');
        throw reason;
      }
      record('writing'); control.check();
    }
    for (const view of views) {
      try { await verifySqliteTransferView(driver, view, control); }
      catch (reason) {
        control.check();
        writeError = reason instanceof SqliteDriverError ? `目标视图「${view.name}」无法编译，请核对目标表和字段` :
          reason instanceof Error ? reason.message : 'SQLite 目标视图核验失败';
        throw reason;
      }
    }
    const triggerDefinitions = new Map<string, string[]>();
    for (const trigger of triggers) {
      const definitions = triggerDefinitions.get(trigger.table) ?? [];
      definitions.push(trigger.sql); triggerDefinitions.set(trigger.table, definitions);
    }
    for (const [table, definitions] of triggerDefinitions) {
      try { await compileTriggerEvents(driver, definitions, table, control); }
      catch (reason) {
        control.check();
        writeError = '复制的触发器无法编译，请核对事件字段及正文引用的目标对象';
        throw reason;
      }
    }
    // 只编译被解释的INSERT检查FK；EXPLAIN输出可截断为一行，但绝不执行原INSERT/默认值。
    for (const table of copyTableNames(claim)) {
      const foreignKeys = await driver.execute('EXPLAIN INSERT INTO "main".' + quote(table) + ' DEFAULT VALUES', { parameters: [], maxRows: 1 }); control.check();
      if (foreignKeys.statements.length !== 1 || !foreignKeys.transaction) throw Error('SQLite外键编译检查未确认');
      if ((batch || existing || copy?.parents?.length) && (await read(driver, 'PRAGMA main.foreign_key_check(' + quote(table) + ')', [], 1, control)).length) {
        if (existing && copy?.tables.length) throw new SqliteExistingTransferMismatch(`目标表 ${table} 的记录违反外键约束`);
        if (sqliteTransferIncludesReplacement(existing?.action)) throw new SqliteExistingTransferMismatch('替换后的目标记录违反外键约束');
        throw Error('SQLite 批量复制的目标数据违反外键约束');
      }
    }
    for (const expected of claim.compiled.storedSql) {
      const value = 'CASE WHEN typeof(sql)=\'text\' THEN ' + sqliteExportTextFunction + '(sql,CAST(sql AS BLOB)) ELSE sql END';
      const rows = await read(driver, 'SELECT type,name,tbl_name,' + value + ' FROM main.sqlite_schema WHERE name=? COLLATE BINARY AND type=? LIMIT 2', [expected.name, expected.type], 2, control);
      const definition = rows[0]?.[3];
      if (rows.length !== 1 || rows[0][0] !== expected.type || rows[0][1] !== expected.name || rows[0][2] !== (expected.table ?? claim.target.table) ||
        (expected.type === 'trigger' && typeof definition === 'string' ? sqliteSynchronizedTriggerDefinition(definition, expected.name, expected.table) : definition) !== expected.sql)
        throw Error('SQLite真实storedSql与原预览定义不一致');
    }
    for (const { draft, insertAt, scope } of copy?.tables ?? [])
      await verifySqliteTableCopy(driver, draft, insertAt === undefined ? undefined : changes.get(insertAt), control, scope);
    if (claim.staged) await verifySqliteStagedRows(driver, claim, claim.staged, control);
    if (changes.size) copiedRows = [...changes.values()].reduce((total, rows) => total + BigInt(rows), 0n).toString();
    // 新表行数来自原生写入回读。已有表的写入和删除计数已逐语句检查，只有 COMMIT 确认后发布整批。
    if (copy) transferred = {
      tables: [
        ...copy.tables.map(({ draft, insertAt }) => ({
          name: draft.name, sourceName: draft.source, structure: 'created' as const,
          rows: insertAt === undefined ? null : Number(changes.get(insertAt)),
        })),
        ...(existing?.tables ?? []).map(table => {
          const rows = table.updated + table.inserted;
          return { name: table.target, sourceName: table.source, structure: 'existing' as const, rows,
            ...(table.mode !== 'append' && table.mode !== 'replace' && {
              matchedRows: table.updated, insertedRows: table.inserted, skippedSourceRows: table.rows - rows,
            }),
            ...(table.mode === 'replace' && { replacedRows: table.deleted }) };
        }),
        ...views.map(view => ({ name: view.name, sourceName: view.source, structure: 'created' as const, kind: 'view' as const, rows: null })),
      ],
      ...(triggers.length && { triggers: triggers.map(({ name, table }) => ({
        name, table: table ?? claim.target.table, status: 'verified' as const,
      })) }),
    };
    const database = claim.databasePlan;
    if (database) {
      let rows: number | null = null;
      if (database.rows !== null) {
        try { rows = await writeSqliteDatabaseTable(driver, claim.target.table, database, claim.profile, input.snapshotFile, control.check); }
        catch (reason) { writeError = reason instanceof Error ? reason.message : 'SQLite 新表数据核对失败'; throw reason; }
        copiedRows = String(rows);
      }
      transferred = { tables: [{ name: claim.target.table, sourceName: database.sourceName, structure: 'created', rows }] };
    }
    verified = true; await assertSqliteCreateFile(claim, control); if (attachment) await assertSqliteCreateFile(attachment, control);
    record('commit-pending'); control.check(); control.beginCommit(); commitSent = true;
    await driver.execute('COMMIT'); committed = true; try { record('committed'); } catch { warning = true; }
  } catch (reason) {
    if (reason instanceof SqliteTableCopyDataError ||
      existing && (reason instanceof SqliteExistingTransferMismatch || reason instanceof SqliteTransferForeignKeyError)) writeError = reason.message;
    if (sqliteTransferIncludesReplacement(existing?.action) && reason instanceof SqliteDriverError && reason.code === 'SQLITE_NATIVE_787')
      writeError = existing?.action === 'replace' ? '替换后的记录违反外键约束' : '目标记录违反外键约束';
    // 单条COMMIT的statementEnd是真实ACK；不能因最终completed/进程随后丢失而冒充unknown。
    if (commitSent && reason instanceof SqliteDriverError && reason.completedStatements === 1 && reason.completedResults.length === 1 && reason.completedResults[0].index === 0 && reason.completedResults[0].rows === 0 && !reason.completedResults[0].truncated && reason.completedResults[0].transaction === false) { committed = true; warning = true; try { record('committed'); } catch { /* 只报告warning，不抹已确认COMMIT。 */ } }
  }
  if (!committed) {
    control.beginCleanup();
    if (driver.isUsable && driver.transaction === true) try { await driver.execute('ROLLBACK'); rollback = true; } catch (reason) { control.cleanupFailed(reason); }
    else if (begun) control.cleanupFailed(Error('SQLite建表原事务回滚事实未知'));
  }
  const outcome: SqliteTableCreateOutcome['outcome'] = committed ? 'committed' : rollback ? 'rolled-back' : begun || commitSent ? 'unknown' : 'not-sent';
  if (!committed) try { record(outcome); } catch { warning = true; }
  const copiedTables = copy?.tables ?? [];
  const copyCounts = copiedTables.flatMap(({ insertAt }) => insertAt === undefined ? [] : [BigInt(changes.get(insertAt) ?? '0')]);
  const creationReceipt = copiedTables.length ? (batch || existing ? `已确认创建 ${copiedTables.length} 张 SQLite 表` : 'SQLite表副本已确认创建') +
    (copyCounts.length ? `，已复制 ${copyCounts.reduce((total, rows) => total + rows, 0n)} 行` : '') +
    (triggers.length ? `，已复制 ${triggers.length} 个触发器` : '') : '';
  const success = [creationReceipt, existing ? existingTransferSuccess(existing, copiedRows) : '',
    views.length ? `已确认创建 ${views.length} 个 SQLite 视图` : ''].filter(Boolean).join('。') ||
    (claim.databasePlan && copiedRows !== undefined ? `SQLite 新表已确认创建，已写入并核对 ${copiedRows} 行` :
      claim.staged ? `SQLite 新表已确认创建，已写入并核对 ${claim.staged.count} 行` : 'SQLite表和索引已确认创建');
  const action = existing && sqliteExistingTransferAction[existing.action];
  const failure = existing ? outcome === 'unknown' ? `SQLite ${action}结果未知，请独立核对目标表` : outcome === 'rolled-back' ?
    `${writeError ? writeError + '。' : ''}SQLite ${action}未提交，整批已回滚` : `SQLite ${action}未发送，请重新预览` :
    outcome === 'unknown' ? 'SQLite建表结果未知，禁止重放，请独立核对原数据库' : outcome === 'rolled-back' ?
      `${writeError ? writeError + '。' : ''}SQLite建表未提交，原整批事务已确认回滚，请重新明确预览` : 'SQLite建表未发送，请重新明确预览';
  return { operationId: input.operationId, target: { ...claim.target }, outcome, definitionVerified: committed && verified, fact: fact(outcome), message: committed ? success : failure, ...(warning ? { cleanupWarning: true } : {}) };
}
