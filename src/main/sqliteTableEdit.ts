import { TableWriteTraceCapture } from '../shared/tableWriteTrace';
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { parseSqliteTableDraft, sqliteDraftChanges, sqliteDraftGroups, sqliteTableDraftMessages, type SqliteTableDraftDocument, type SqliteDraftRestored } from '../shared/sqliteTableDraft';
import type { SqliteTablePage } from '../shared/sqliteTableBrowse';
import { sqliteWorkspaceValue } from './sqliteQuerySession';
import type { BigIntStats } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import type { SqliteConnectionProfile } from '../shared/contracts';
import { sqliteTableEditApplySchema, sqliteTableEditPreviewSchema, sqliteTableEditReleaseSchema, sqliteTableEditLimits as limits, sqliteTableEditMessages as text, type SqliteEditColumn, type SqliteEditTarget, type SqliteEditValue, type SqliteOriginalValue, type SqliteTableChange, type SqliteTableEditApplyInput, type SqliteTableEditCounts, type SqliteTableEditOutcome, type SqliteTableEditPage, type SqliteTableEditPreview, type SqliteTableEditPreviewInput, type SqliteTableEditReleaseInput, type SqliteWriteFact } from '../shared/sqliteTableEdit';
import type { SqliteTableRelation, SqliteTablePageInput } from '../shared/sqliteTableBrowse';
import { sqliteExportTextFunction, type SqliteFileIdentity, type SqliteValue } from '../engine/sqlite/protocol';
import { SqliteDriverError, type SqliteDriverSession } from '../engine/sqlite/session';
import { quoteSqliteIdentifier as quote, readSqliteTableCatalogue, withSqliteReadSnapshot, verifySqliteTableScope, buildSqliteTableRelationWhere, type SqliteEditReadPlan, type SqliteTableBrowseControl, type SqliteTableCatalogue } from './sqliteTableBrowse';
import { sqliteRelationshipName } from '../shared/sqliteRelationships';
import { sqliteInsertLiteral } from '../shared/sqliteInsertLiteral';
import { orderSqliteSyncWrites } from './sqliteSyncForeignKeys';


/** 文件路径与dev／inode只在Main计算摘要，文档不携带可执行路径或连接配置。 */
export function sqliteDraftFileKey(identity: SqliteFileIdentity): string { return createHash('sha256').update(JSON.stringify([identity.path, identity.device, identity.inode])).digest('hex'); }
/** 原TEXT和BLOB保持类型；原REAL无穷可用于旧值核对，不扩大新输入合同。 */
function sqliteDraftParameter(value: SqliteOriginalValue): SqliteValue {
  if (value.kind === 'null') return null;
  if (value.kind === 'text') return value.value;
  if (value.kind === 'blob') return { type: 'binary', base64: Buffer.from(value.value, 'hex').toString('base64') };
  return { type: value.kind, value: value.value };
}

export interface SqliteTableLocator { kind: 'rowid' | 'primary-key' | 'unique-key'; columns: string[]; collations: string[]; rowid?: string; }
interface Snapshot {
  relation?: SqliteTableRelation;
  searchRecord?: true;
  queryDuplicate?: true;
  id: string; pageOffset: number; pageLimit: number; restoredGroup?: boolean; target: SqliteEditTarget; profile: SqliteConnectionProfile; identity: SqliteFileIdentity;
  catalogue: SqliteTableCatalogue; columns: SqliteTableDraftDocument['columns']; schemaVersion: string; locator?: SqliteTableLocator;
  rows: SqliteValue[][]; locators: SqliteValue[][]; expires: number; bytes: number; active: number; revoked: boolean;
}
interface Statement { sql: string; parameters: SqliteValue[]; row?: number; source?: number; kind: SqliteTableChange['kind']; updatedColumns?: string[]; }
export interface SqliteEditClaim { batch?: SqliteEditClaim[]; snapshot: Snapshot; sources?: Snapshot[]; statements: Statement[]; counts: SqliteTableEditCounts; confirmation: string; synchronization?: { columns: string[]; rows: (SqliteValue[] | undefined)[] }; }
interface Preview extends SqliteEditClaim { id: string; expires: number; bytes: number; }
export interface SqliteEditApplyRequest extends SqliteTableEditApplyInput {
  includeWriteTrace?: true;
  operationId: string; assertCurrent(): void; recordWriteFact(fact: SqliteWriteFact): void;
}
export interface SqliteEditApplyControl extends SqliteTableBrowseControl { beginCommit(): void; }
const emptyCounts = (): SqliteTableEditCounts => ({ insert: 0, update: 0, delete: 0 });
/** 类型、负零和64位原文不经Number；二进制只比较规范字节包装。 */
const equal = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);
const integer = (value: SqliteValue | undefined): string => { if (!value || typeof value !== 'object' || value.type !== 'integer') throw Error('SQLite目录整数事实无效'); return value.value; };
/** 私有原TEXT校验同时适用于只读页和独立读写校验，不改变源列collation。 */
const projection = (column: string) => 'CASE WHEN typeof(' + column + ")='text' THEN " + sqliteExportTextFunction + '(' + column + ',CAST(' + column + ' AS BLOB)) ELSE ' + column + ' END';

/** driver保留的是打开时身份；事务边界还须重新核原配置路径，不能向已被替换/重定向的来源提交。 */
async function assertSnapshotFile(snapshot: Snapshot, control: Pick<SqliteTableBrowseControl, 'check'>): Promise<void> {
  control.check();
  const unavailable = () => Error('SQLite数据库路径的真实文件身份已变化或无法确认，本次修改拒绝提交');
  let canonical: string;
  try { canonical = await realpath(snapshot.profile.sqlite.filePath!); } catch { control.check(); throw unavailable(); }
  control.check(); if (canonical !== snapshot.identity.path) throw unavailable();
  // stat仍跟随原配置路径，以便发现realpath返回后该路径被再次重定向；mtime/ctime不属于文件身份。
  let current: BigIntStats;
  try { current = await stat(snapshot.profile.sqlite.filePath!, { bigint: true }); } catch { control.check(); throw unavailable(); }
  control.check();
  if (!current.isFile() || current.dev.toString() !== snapshot.identity.device || current.ino.toString() !== snapshot.identity.inode) throw unavailable();
}

/** 每次只接完整有界单语句，取消检查不能影响随后必需的rollback。 */
async function read(driver: SqliteDriverSession, sql: string, parameters: SqliteValue[], control: Pick<SqliteTableBrowseControl, 'check'>, maximum = 1025): Promise<SqliteValue[][]> {
  control.check(); const rows: SqliteValue[][] = [];
  const result = await driver.execute(sql, { parameters, maxRows: maximum, maxBytes: 16 * 1024 * 1024, onBatch: batch => { control.check(); rows.push(...batch.rows); } });
  control.check(); if (result.statements.length !== 1 || result.statements[0].truncated || result.statements[0].rows !== rows.length) throw Error('SQLite编辑目录或原行超过预算，未签发修改能力'); return rows;
}
/** 仅导出可写整组外键的字段索引，不把本次读到的提示当作候选或暂存授权。 */
async function readSqliteReferenceColumns(driver: SqliteDriverSession, table: string, columns: readonly SqliteEditColumn[],
  control: SqliteTableBrowseControl): Promise<readonly number[]> {
  const maximum = 1024;
  const facts = await read(driver, "SELECT id, \"from\" FROM pragma_foreign_key_list(?, 'main') LIMIT ?", [table, { type: 'integer', value: String(maximum + 1) }], control, maximum + 1);
  if (facts.length > maximum) return [];
  const names = new Map(columns.map((column, index) => [sqliteRelationshipName(column.name), column.generated ? -1 : index]));
  const keys = new Map<string, number[]>();
  for (const [id, name] of facts) {
    if (typeof name !== 'string') return [];
    const ordinal = integer(id), indices = keys.get(ordinal) ?? [];
    indices.push(names.get(sqliteRelationshipName(name)) ?? -1);
    keys.set(ordinal, indices);
  }
  return [...new Set([...keys.values()].filter(indices => indices.every(index => index >= 0) && new Set(indices).size === indices.length).flat())].sort((a, b) => a - b);
}

/** 公共typed页值仅供显示，apply完全使用Main私有原行，绝不信任客户端旧值。 */
function original(value: SqliteValue): SqliteOriginalValue {
  if (value === null) return { kind: 'null' };
  if (typeof value === 'string') return { kind: 'text', value };
  return value.type === 'binary' ? { kind: 'blob', value: Buffer.from(value.base64, 'base64').toString('hex') } : { kind: value.type, value: value.value };
}
/** 新输入严格沿共享typed合同，整数不丢精度，REAL负零不抹除。 */
export function sqliteEditParameter(value: SqliteEditValue): SqliteValue {
  if (value.kind === 'null') return null;
  if (value.kind === 'text') return value.value;
  if (value.kind === 'blob') return { type: 'binary', base64: Buffer.from(value.value, 'hex').toString('base64') };
  if (value.kind === 'integer') return { type: 'integer', value: BigInt(value.value).toString() };
  const number = Number(value.value); return { type: 'real', value: Object.is(number, -0) ? '-0' : String(number) };
}
/** 精确locator使用原存储类型和可靠键的实际collation，不被列默认collation扩大匹配范围。 */
export function sqliteEditLocator(snapshot: Pick<Snapshot, 'locator' | 'locators'>, row: number): { sql: string; parameters: SqliteValue[] } {
  const values = snapshot.locators[row], locator = snapshot.locator;
  if (!values || !locator) throw Error(text.stale);
  const names = locator.rowid ? [locator.rowid] : locator.columns;
  const parameters: SqliteValue[] = [], sql = names.map((name, index) => {
    const value = values[index], type = value === null ? 'null' : typeof value === 'string' ? 'text' : value.type === 'binary' ? 'blob' : value.type;
    parameters.push(type, value); return '(typeof(' + quote(name) + ')=? AND ' + quote(name) + (locator.collations[index] ? ' COLLATE ' + quote(locator.collations[index]) : '') + ' IS ?)';
  }).join(' AND ');
  return { sql, parameters };
}
const locate = sqliteEditLocator;
/** 显示SQL只由已验证计划和SQLite字面量组成，不作为apply执行输入。 */
function display(statement: Statement): string {
  let index = 0, result = '', quoted = '';
  for (let offset = 0; offset < statement.sql.length; offset++) {
    const character = statement.sql[offset];
    if (quoted) { result += character; if (character === quoted) { if (statement.sql[offset + 1] === quoted) result += statement.sql[++offset]; else quoted = ''; } }
    else if (character === '"' || character === "'") { quoted = character; result += character; }
    else result += character === '?' ? sqliteInsertLiteral(statement.parameters[index++]) : character;
  }
  if (index !== statement.parameters.length) throw Error('SQLite预览参数与语句不一致'); return result;
}

/** 同一目录快照下选择原生唯一键。编辑及搜索定位共用 rowid 遮蔽、索引和排序规则判定。 */
export async function chooseSqliteTableLocator(driver: SqliteDriverSession, table: string, catalogue: SqliteTableCatalogue,
  control: Pick<SqliteTableBrowseControl, 'check'>, mode: 'locate' | 'edit' | 'insert' = 'locate'): Promise<{ ordinary?: true; locator?: SqliteTableLocator; strict: boolean; rowidAlias?: string }> {
  const facts = await read(driver, "SELECT type,wr,strict FROM pragma_table_list WHERE schema='main' AND name=? COLLATE BINARY", [table], control, 2);
  if (facts.length !== 1 || facts[0][0] !== 'table') return { locator: undefined, strict: false };
  const withoutRowid = integer(facts[0][1]) === '1', strict = integer(facts[0][2]) === '1';
  if (mode === 'insert') return { ordinary: true, strict };
  const columns = catalogue.xinfo.filter(row => integer(row[6]) !== '1')
    .map(row => ({ name: row[1] as string, nullable: integer(row[3]) === '0' }));
  let locator: SqliteTableLocator | undefined;
  const fieldNames = new Set(columns.map(column => column.name.toLowerCase())), rowid = ['rowid', '_rowid_', 'oid'].find(name => !fieldNames.has(name));
  if (!withoutRowid && rowid && columns.length < 1024) locator = { kind: 'rowid', columns: [], rowid, collations: ['BINARY'] };
  if (!locator) {
    const indexes = await read(driver, 'SELECT name,origin FROM pragma_index_list(?,\'main\') WHERE "unique"=1 AND partial=0 ORDER BY seq', [table], control);
    for (const item of indexes) {
      if (typeof item[0] !== 'string' || withoutRowid && item[1] !== 'pk') continue;
      const parts = await read(driver, 'SELECT cid,name,coll FROM pragma_index_xinfo(?,\'main\') WHERE key=1 ORDER BY seqno', [item[0]], control);
      if (!parts.length || parts.some(part => BigInt(integer(part[0])) < 0n || typeof part[1] !== 'string' || !['BINARY', 'NOCASE', 'RTRIM'].includes(String(part[2])) || !columns.some(column => column.name === part[1] && (!column.nullable || withoutRowid)))) continue;
      locator = { kind: item[1] === 'pk' ? 'primary-key' : 'unique-key', columns: parts.map(part => part[1] as string), collations: parts.map(part => part[2] as string) }; break;
    }
  }
  // INTEGER 单列主键仍可能因内联 DESC 有独立主键索引；只在目录证明没有该索引时省略。
  const primary = mode === 'edit' && !withoutRowid ? catalogue.xinfo.filter(row => integer(row[5]) !== '0') : [];
  const candidate = primary.length === 1 && String(primary[0][2]).toUpperCase() === 'INTEGER' ? primary[0][1] as string : undefined;
  const rowidAlias = candidate && !(await read(driver, "SELECT 1 FROM pragma_index_list(?, 'main') WHERE origin='pk' LIMIT 1", [table], control, 1)).length
    ? candidate : undefined;
  return { locator, strict, rowidAlias };
}

/** 同一定位排序规则也用于跨页复制去重；只向窗口提供本进程内的摘要。 */
function sqliteLocatorKey(locator: SqliteTableLocator, values: readonly SqliteValue[]): string {
  return JSON.stringify(values.map((value, index) => typeof value !== 'string' ? value :
    locator.collations[index] === 'NOCASE' ? value.replace(/[A-Z]/g, letter => letter.toLowerCase()) :
      locator.collations[index] === 'RTRIM' ? value.replace(/ +$/, '') : value));
}

/** Main专有快照与一次性预览账本；释放不取消已经claim的写事务。 */
export class SqliteTableEdits {
  private readonly copyKey = randomBytes(32);
  private readonly snapshots = new Map<string, Snapshot>();
  private readonly previews = new Map<string, Preview>();
  private bytes = 0;
  /** 只删除到期且未使用的能力，活动apply仍持有并计入原快照预算。 */
  private prune(): void {
    for (const preview of this.previews.values()) if (preview.expires <= Date.now()) this.dropPreview(preview.id);
    for (const snapshot of this.snapshots.values()) if (snapshot.expires <= Date.now()) this.invalidate(snapshot);
  }
  private dropPreview(id: string): void { const value = this.previews.get(id); if (value) { this.bytes -= value.bytes; this.previews.delete(id); } }
  /** 提交或未知时撤销所有兄弟预览；活动写持有原记录直到执行终态，不提前归还内存预算。 */
  private invalidate(snapshot: Snapshot): void {
    snapshot.revoked = true; for (const preview of this.previews.values()) if ((preview.sources ?? [preview.snapshot]).includes(snapshot)) this.dropPreview(preview.id);
    if (!snapshot.active && this.snapshots.delete(snapshot.id)) { this.bytes -= snapshot.bytes; snapshot.rows = []; snapshot.locators = []; }
  }
  /** 连接显式关闭/配置切换撤销旧页，但不干预已经发送的SQL。 */
  releaseConnection(connectionId: string): void { for (const snapshot of this.snapshots.values()) if (snapshot.target.connectionId === connectionId) this.invalidate(snapshot); }
  release(input: SqliteTableEditReleaseInput): void { const value = sqliteTableEditReleaseSchema.parse(input); if (value.previewId) this.dropPreview(value.previewId); if (value.snapshotId) { const snapshot = this.snapshots.get(value.snapshotId); if (snapshot) this.invalidate(snapshot); } }
  /** 只读判断也沿真实目录；virtual/shadow/系统表不靠名称猜测成普通可写表。 */
  async preparePage(driver: SqliteDriverSession, input: SqliteTablePageInput, profile: SqliteConnectionProfile, catalogue: SqliteTableCatalogue, control: SqliteTableBrowseControl, inspectLocator?: (value: SqliteTableLocator) => void): Promise<SqliteEditReadPlan> {
    const readonly = (reason = text.readonly): SqliteEditReadPlan => ({ capture: () => ({ kind: 'readonly', reason }) });
    if (profile.sqlite.readOnly || catalogue.kind !== 'table' || /^sqlite_/i.test(input.table) || !driver.identity) return readonly();
    const operation = input.queryRecord && 'operation' in input.queryRecord ? input.queryRecord.operation : undefined;
    const inserting = operation === 'insert', duplicating = operation === 'duplicate';
    const { ordinary, locator, strict, rowidAlias } = await chooseSqliteTableLocator(driver, input.table, catalogue, control, inserting ? 'insert' : 'edit');
    const fields = catalogue.xinfo.filter(row => integer(row[6]) !== '1');
    const columns = fields.map(row => ({ name: row[1] as string, declaredType: row[2] as string, generated: ['2', '3'].includes(integer(row[6])), nullable: integer(row[3]) === '0', hasDefault: row[4] !== null }));
    if (inserting ? !ordinary : !locator) return readonly();
    const referenceColumns = input.queryRecord || input.searchRecordRef ? undefined : await readSqliteReferenceColumns(driver, input.table, columns, control);
    const schema = await read(driver, 'PRAGMA main.schema_version', [], control, 1), schemaVersion = integer(schema[0]?.[0]);
    const identity = driver.identity, chosen = locator;
    if (chosen) inspectLocator?.(structuredClone(chosen));
    return {
      project: projection, referenceColumns, ...(chosen?.rowid ? { extraColumn: '"__dbark_source".' + quote(chosen.rowid) } : {}),
      capture: values => {
        this.prune();
        if (!chosen && values.length) return { kind: 'readonly', reason: text.readonly };
        const rows = values.map(row => structuredClone(chosen?.rowid ? row.slice(1) : row));
        const locators = chosen ? values.map((row, index) => chosen.rowid ? [structuredClone(row[0])] : chosen.columns.map(name => structuredClone(rows[index][columns.findIndex(column => column.name === name)]))) : [];
        if (rows.some(row => row.length !== columns.length) || locators.some(row => row.some(value => value === null)) || chosen?.rowid && locators.some(row => !row[0] || typeof row[0] !== 'object' || row[0].type !== 'integer')) return { kind: 'readonly', reason: text.readonly };
        const rowKeys = chosen ? locators.map(values => createHmac('sha256', this.copyKey).update(sqliteLocatorKey(chosen, values)).digest('hex')) : [];
        if (duplicating && (rows.length !== input.limit || new Set(rowKeys).size !== rows.length))
          return { kind: 'readonly', reason: 'SQLite 查询副本来源包含重复或缺失的原记录' };
        const data = { pageOffset: input.offset, pageLimit: input.limit, ...(input.searchRecordRef ? { searchRecord: true as const } : {}),
          ...(duplicating ? { queryDuplicate: true as const } : {}), ...(input.relation ? { relation: structuredClone(input.relation) } : {}), target: { connectionId: profile.id, database: 'main' as const, table: input.table }, profile: structuredClone(profile), identity, catalogue: structuredClone(catalogue), columns, schemaVersion, locator: chosen, rows, locators };
        const size = Buffer.byteLength(JSON.stringify(data));
        if (this.snapshots.size >= limits.snapshots || this.bytes + size > limits.snapshotBytes) return { kind: 'readonly', reason: 'SQLite编辑快照预算已满，请关闭旧编辑来源后重新读取' };
        const snapshot: Snapshot = { ...data, id: randomUUID(), expires: Date.now() + limits.snapshotLifetimeMs, bytes: size, active: 0, revoked: false };
        this.snapshots.set(snapshot.id, snapshot); this.bytes += size;
        // 主键标记仅供界面判断映射兼容性，磁盘草稿继续使用既有字段格式。
        const pageColumns: SqliteEditColumn[] = columns.map((column, index) => ({ ...column, ...(integer(fields[index][5]) !== '0' ? { primary: true } : {}) }));
        return { kind: 'editable', snapshotId: snapshot.id, expiresAt: new Date(snapshot.expires).toISOString(), columns: pageColumns, rows: rows.map(row => row.map(original)),
          ...(strict ? { strict: true } : {}), ...(chosen ? { copy: { rowKeys, ...(rowidAlias ? { rowidAlias } : {}) }, locator: { kind: chosen.kind, columns: [...chosen.columns] } } : {}) };
      },
    };
  }
  /** 从准确私有原页捕获可移植草稿；复用原整组验证及重复定位门，不信任客户端旧值。 */
  captureDraft(source: SqliteTableEditPreviewInput, endpointKey: string, activeSnapshotId?: string): SqliteTableDraftDocument {
    const input = sqliteTableEditPreviewSchema.parse(source), preview = this.preview(input);
    try {
      const claim = this.previews.get(preview.previewId)!, snapshot = claim.snapshot, pages = claim.sources ?? [snapshot];
      if (snapshot.searchRecord) throw Error('SQLite 搜索命中修改只保留在本次编辑中');
      if (snapshot.queryDuplicate) throw Error('SQLite 查询副本只保留在本次编辑中');
      if (!snapshot.locator) throw Error('SQLite 查询新增只保留在本次编辑中');
      const groups = [input, ...(input.additionalPages ?? [])].map((group, index) => ({ group, snapshot: pages[index] })).sort((a, b) => a.snapshot.pageOffset - b.snapshot.pageOffset);
      const changes = groups.flatMap(({ group, snapshot: page }) => group.changes.map(change => {
        if (change.kind === 'insert') return { kind: change.kind, values: change.values };
        return { kind: change.kind, before: page.rows[change.row].map(original), key: page.locators[change.row].map(original), ...(change.kind === 'update' ? { values: change.values } : {}) };
      }));
      const grouped = groups.length > 1 || groups.some(item => item.snapshot.restoredGroup);
      const active = groups.find(item => item.snapshot.id === activeSnapshotId) ?? groups[0];
      return parseSqliteTableDraft({ kind: 'tabrelio.sqlite-table-draft', version: grouped ? 2 : 1, endpointKey, target: { ...snapshot.target }, fileKey: sqliteDraftFileKey(snapshot.identity), schemaKey: snapshot.catalogue.schemaKey, schemaVersion: snapshot.schemaVersion, columns: snapshot.columns, locator: snapshot.locator, ...(snapshot.relation ? { relation: snapshot.relation } : {}), changes,
        ...(grouped ? { workspace: { activeOffset: active.snapshot.pageOffset, pages: groups.map(item => ({ offset: item.snapshot.pageOffset, limit: item.snapshot.pageLimit, changes: item.group.changes.length })) } } : {}) });
    } finally { this.dropPreview(preview.previewId); }
  }
  /** 在独立物理只读快照中逐行核完整旧值和隐藏定位；全部通过及回滚后才签一份新编辑能力。 */
  async restoreDraft(driver: SqliteDriverSession, source: SqliteTableDraftDocument, profile: SqliteConnectionProfile, control: SqliteTableBrowseControl): Promise<SqliteDraftRestored> {
    const document = parseSqliteTableDraft(source), started = performance.now(), identity = driver.identity;
    if (!driver.readOnly || profile.sqlite.readOnly || !identity || profile.id !== document.target.connectionId) throw Error(sqliteTableDraftMessages.readonly);
    if (sqliteDraftFileKey(identity) !== document.fileKey) throw Error(sqliteTableDraftMessages.changed);
    const originalChanges = document.changes.filter(change => change.kind !== 'insert'), input: SqliteTablePageInput = { ...document.target, taskId: 'sqlite-draft-restore', mode: 'and', filters: [], sort: [], offset: 0, limit: Math.max(1, originalChanges.length), editing: true, ...(document.relation ? { relation: document.relation } : {}) };
    const groups = sqliteDraftGroups(document), plans: SqliteEditReadPlan[] = [];
    let plan: SqliteEditReadPlan | undefined, catalogue: SqliteTableCatalogue | undefined;
    const values = await withSqliteReadSnapshot(driver, control, async () => {
      await assertSnapshotFile({ profile, identity } as Snapshot, control);
      catalogue = await readSqliteTableCatalogue(driver, document.target.table, control);
      const schema = await read(driver, 'PRAGMA main.schema_version', [], control, 1);
      if (catalogue.kind !== 'table' || catalogue.schemaKey !== document.schemaKey || integer(schema[0]?.[0]) !== document.schemaVersion) throw Error(sqliteTableDraftMessages.changed);
      await verifySqliteTableScope(driver, input, control);
      let chosen: SqliteTableLocator | undefined;
      for (const group of groups) plans.push(await this.preparePage(driver, { ...input, offset: group.offset, limit: group.limit }, profile, catalogue, control, value => { chosen = value; }));
      plan = plans[0];
      const signature = (value: SqliteTableLocator) => JSON.stringify([value.kind, value.columns, value.collations, value.rowid ?? null]);
      if (!chosen || signature(chosen) !== signature(document.locator)) throw Error(sqliteTableDraftMessages.changed);
      const projectionSql = catalogue.columns.map(column => projection('"__dbark_source".' + quote(column.name))).join(','), savedKeys = originalChanges.map(change => change.key.map(sqliteDraftParameter)), rows: SqliteValue[][] = [];
      const scoped = document.relation ? buildSqliteTableRelationWhere(document.relation) : undefined;
      for (let index = 0; index < originalChanges.length; index++) {
        const where = locate({ locator: chosen, locators: savedKeys }, index);
        const current = await read(driver, 'SELECT ' + (plan.extraColumn ? plan.extraColumn + ',' : '') + projectionSql + ' FROM "main".' + quote(document.target.table) + ' AS "__dbark_source" WHERE ' + where.sql + (scoped ? ' AND (' + scoped.sql + ')' : '') + ' LIMIT 2', [...where.parameters, ...(scoped?.parameters ?? [])], control, 2);
        const offset = plan.extraColumn ? 1 : 0;
        if (current.length !== 1 || !equal(current[0].slice(offset).map(original), originalChanges[index].before) || chosen.rowid && !equal(current[0].slice(0, 1).map(original), originalChanges[index].key)) throw Error(sqliteTableDraftMessages.changed);
        rows.push(current[0]);
      }
      await assertSnapshotFile({ profile, identity } as Snapshot, control); return rows;
    });
    control.check(); await assertSnapshotFile({ profile, identity } as Snapshot, control);
    const restored: SqliteDraftRestored[] = [];
    let originalOffset = 0;
    try {
      for (let index = 0; index < groups.length; index++) {
        const group = groups[index], count = group.changes.filter(change => change.kind !== 'insert').length;
        const sourceRows = values.slice(originalOffset, originalOffset += count), edit = plans[index].capture(sourceRows);
        if (edit.kind !== 'editable') throw Error(edit.reason);
        // 先登记准确新能力，后续任一分组失败会释放已签发的全部能力。
        const rows = sourceRows.map(row => row.slice(plans[index].extraColumn ? 1 : 0));
        const page: SqliteTablePage = { target: { ...document.target, kind: 'table' }, schemaKey: document.schemaKey, columns: catalogue!.columns, offset: group.offset, limit: group.limit, hasMore: false, ...(document.relation ? { relation: document.relation } : {}), edit,
          storageTypes: rows.map(row => row.map(value => value === null ? 'n' : typeof value === 'string' ? 't' : value.type === 'integer' ? 'i' : value.type === 'real' ? 'r' : 'b').join('')),
          result: { columns: catalogue!.columns.map((column, index) => ({ key: 'c' + index, name: column.name, type: 'SQLITE' })), rows: rows.map(row => Object.fromEntries(row.map((value, index) => ['c' + index, sqliteWorkspaceValue(value)]))), elapsedMs: performance.now() - started, truncated: false, statement: '' } };
        if (plans[index].referenceColumns?.length) page.referenceColumns = plans[index].referenceColumns;
        restored.push({ page, changes: sqliteDraftChanges({ ...document, changes: group.changes }) });
        const snapshot = this.snapshots.get(edit.snapshotId)!;
        if (!equal(snapshot.columns, document.columns)) throw Error(sqliteTableDraftMessages.changed);
        if (document.workspace) snapshot.restoredGroup = true;
      }
      const primary = restored.find(item => item.page.offset === document.workspace?.activeOffset) ?? restored[0], others = restored.filter(item => item !== primary);
      return { ...primary, ...(document.workspace ? { additionalPages: others } : {}) };
    } catch (reason) { for (const item of restored) if (item.page.edit?.kind === 'editable') this.release({ snapshotId: item.page.edit.snapshotId }); throw reason; }
  }

  /** 预览只编译参数化DML，没有driver或SQL投递能力。 */
  preview(source: SqliteTableEditPreviewInput): SqliteTableEditPreview {
    const input = sqliteTableEditPreviewSchema.parse(source); this.prune(); const snapshot = this.snapshots.get(input.snapshotId);
    if (!snapshot) throw Error(text.stale);
    const groups = [input, ...(input.additionalPages ?? [])], sources = groups.map(group => this.snapshots.get(group.snapshotId));
    if (sources.some(source => !source || source.revoked || source.active)) throw Error(text.stale);
    const pages = sources as Snapshot[];
    if (pages.some(source => source.queryDuplicate) &&
        (pages.length !== 1 || input.changes.length !== snapshot.rows.length || input.changes.some(change => change.kind !== 'insert')))
      throw Error('SQLite 查询副本只允许按原记录数量整批新增');
    if (pages.some(source => !source.locator) && (pages.length !== 1 || input.changes.length !== 1 || input.changes[0].kind !== 'insert'))
      throw Error('SQLite 查询来源只允许新增一条记录');
    if (pages.some(source => source.searchRecord) &&
        (pages.length !== 1 || input.changes.length !== 1 || input.changes[0].kind !== 'update' || input.changes[0].row !== 0))
      throw Error('SQLite 搜索命中只允许修改本条记录');

    // 目标、文件、配置、目录、定位及关联范围必须完全相同，不由Renderer提供旧行或SQL。
    const scope = (source: Snapshot) => [source.target, source.profile, source.identity, source.catalogue, source.columns, source.schemaVersion, source.locator, source.relation ?? null];
    const signature = JSON.stringify(scope(snapshot));
    if (pages.some(source => JSON.stringify(scope(source)) !== signature)) throw Error('SQLite多页修改必须来自同一文件、表结构、定位和关联范围');
    const touched = new Set<string>();
    const changes = groups.flatMap((group, index) => group.changes.map(change => ({ change, source: index })));
    const table = '"main".' + quote(snapshot.target.table), counts = emptyCounts();
    const statements = changes.map(({ change, source: sourceIndex }) => {
      const snapshot = pages[sourceIndex], origin = pages.length > 1 ? { source: sourceIndex } : {};
      counts[change.kind]++;
      if (change.kind !== 'insert') {
        const locator = snapshot.locators[change.row]; if (!locator || !snapshot.locator) throw Error(text.stale);
        const key = sqliteLocatorKey(snapshot.locator, locator);
        if (touched.has(key)) throw Error('SQLite不同原页包含同一定位记录，不能重复修改'); touched.add(key);
      }
      if (change.kind !== 'insert' && !snapshot.rows[change.row]) throw Error(text.stale);
      const values = change.kind === 'delete' ? [] : change.values.map(value => { const column = snapshot.columns.find(column => column.name === value.column); if (!column || column.generated) throw Error('SQLite未知列或生成列不能写入'); return { column: column.name, value: sqliteEditParameter(value.value) }; });
      const where = change.kind === 'insert' ? undefined : locate(snapshot, change.row);
      if (change.kind === 'delete') return { ...origin, kind: change.kind, row: change.row, sql: 'DELETE FROM ' + table + ' WHERE ' + where!.sql, parameters: where!.parameters };
      if (change.kind === 'insert') return { ...origin, kind: change.kind, sql: values.length ? 'INSERT INTO ' + table + ' (' + values.map(value => quote(value.column)).join(',') + ') VALUES (' + values.map(() => '?').join(',') + ')' : 'INSERT INTO ' + table + ' DEFAULT VALUES', parameters: values.map(value => value.value) };
      return { ...origin, kind: change.kind, row: change.row, sql: 'UPDATE ' + table + ' SET ' + values.map(value => quote(value.column) + '=?').join(',') + ' WHERE ' + where!.sql, parameters: [...values.map(value => value.value), ...where!.parameters] };
    });
    const size = Buffer.byteLength(JSON.stringify(statements)); if (this.previews.size >= 64 || this.bytes + size > limits.snapshotBytes) throw Error('SQLite编辑预览超过内存预算，请释放旧预览');
    const preview: Preview = { id: randomUUID(), snapshot, ...(pages.length > 1 ? { sources: pages } : {}), statements, counts, confirmation: snapshot.target.database + '.' + snapshot.target.table, expires: Math.min(...pages.map(source => source.expires), Date.now() + limits.previewLifetimeMs), bytes: size };
    this.previews.set(preview.id, preview); this.bytes += size;
    return { previewId: preview.id, snapshotId: snapshot.id, ...(pages.length > 1 ? { snapshotIds: pages.map(source => source.id) } : {}), target: { ...snapshot.target }, schemaKey: snapshot.catalogue.schemaKey, expiresAt: new Date(preview.expires).toISOString(), confirmation: preview.confirmation, sql: statements.map(display), counts: { ...counts } };
  }
  /** 一次领取后立即撤预览，客户端重复apply不能重放；快照原行仍由本次claim强引用。 */
  claim(source: SqliteTableEditApplyInput): SqliteEditClaim {
    const input = sqliteTableEditApplySchema.parse(source); this.prune(); const preview = this.previews.get(input.previewId);
    if (!preview) throw Error(text.stale); this.dropPreview(preview.id);
    const sources = preview.sources ?? [preview.snapshot];
    if (preview.confirmation !== input.confirmation || sources.some(source => source.revoked || source.active || this.snapshots.get(source.id) !== source)) throw Error(text.stale);
    for (const source of sources) source.active++; return preview;
  }
  /** 只有确认回滚保留快照；提交/未知永久撤原页和兄弟预览，释放不影响已执行事务。 */
  settle(claim: SqliteEditClaim, outcome: SqliteTableEditOutcome['outcome']): void { for (const source of claim.sources ?? [claim.snapshot]) { source.active--; if (outcome === 'committed' || outcome === 'unknown' || source.revoked) this.invalidate(source); } }
}

/** UPDATE、DELETE 和查询副本都核对主进程保留的完整原行及定位。 */
async function verifySqliteEditOriginal(driver: SqliteDriverSession, snapshot: Snapshot, row: number, control: SqliteEditApplyControl): Promise<void> {
  const where = locate(snapshot, row), fields = snapshot.columns.map(column => projection('"__dbark_source".' + quote(column.name)) + ' AS ' + quote(column.name)).join(',');
  const scoped = snapshot.relation ? buildSqliteTableRelationWhere(snapshot.relation) : undefined;
  const current = await read(driver, 'SELECT ' + fields + ' FROM "main".' + quote(snapshot.target.table) + ' AS "__dbark_source" WHERE ' +
    where.sql + (scoped ? ' AND (' + scoped.sql + ')' : '') + ' LIMIT 2', [...where.parameters, ...(scoped?.parameters ?? [])], control, 2);
  if (current.length !== 1 || !equal(current[0], snapshot.rows[row]))
    throw Error('SQLite原记录已被其他操作修改、删除或trigger改变，整批未继续');
}

/** 领取后但尚未取得driver的失败也返回明确not-sent，不把参数错误冒充未知写入。 */
export function sqliteEditNotSent(claim: SqliteEditClaim, input: SqliteEditApplyRequest, message: string): SqliteTableEditOutcome {
  const fact: SqliteWriteFact = { operationId: input.operationId, target: { ...claim.snapshot.target }, ...(claim.batch ? { batchTables: claim.batch.map(group => group.snapshot.target.table) } : {}), phase: 'not-sent', requestedRows: claim.statements.length, appliedRows: 0, commitMayHaveBeenSent: false, commitAcknowledged: false, rollbackAcknowledged: false };
  let warning = false; try { input.recordWriteFact(fact); } catch { warning = true; }
  return { operationId: input.operationId, target: { ...claim.snapshot.target }, outcome: 'not-sent', counts: { ...claim.counts }, fact, message, ...(warning ? { cleanupWarning: true } : {}) };
}

/** 独立rw BEGIN IMMEDIATE包住全批；每条DML前核完整旧行，trigger改动后继行也会整批回滚。 */
export async function applySqliteTableEdit(driver: SqliteDriverSession, claim: SqliteEditClaim, input: SqliteEditApplyRequest, control: SqliteEditApplyControl): Promise<SqliteTableEditOutcome> {
  const snapshot = claim.snapshot, requestedRows = claim.statements.length;
  const groups = claim.batch ?? [claim];
  const batchTables = claim.batch?.map(group => group.snapshot.target.table);
  let currentTable: string | undefined;
  let appliedRows = 0, begun = false, commitSent = false, committed = false, rollback = false, warning = false, failure: unknown;
  const trace = input.includeWriteTrace ? new TableWriteTraceCapture() : undefined;
  const fact = (phase: SqliteWriteFact['phase']): SqliteWriteFact => ({ operationId: input.operationId, target: { ...snapshot.target }, ...(batchTables ? { batchTables } : {}), phase, requestedRows, appliedRows, commitMayHaveBeenSent: commitSent || phase === 'commit-pending', commitAcknowledged: committed, rollbackAcknowledged: rollback });
  const record = (phase: SqliteWriteFact['phase']) => { const value: unknown = input.recordWriteFact(fact(phase)); if (value && typeof (value as { then?: unknown }).then === 'function') throw Error('SQLite写入事实必须同步持久化，不能使用异步替身'); };
  try {
    control.check(); if (driver.readOnly || !equal(driver.identity, snapshot.identity)) throw Error('SQLite实际数据库文件身份已变化，原修改未发送');
    await assertSnapshotFile(snapshot, control); record('not-sent'); trace?.record('BEGIN IMMEDIATE');
    await driver.execute('BEGIN IMMEDIATE'); begun = true; control.check();
    await assertSnapshotFile(snapshot, control);
    // 先锁住同一个右侧文件并核对所有表，再发送第一条 DML。
    for (const group of groups) {
      const snapshot = group.snapshot;
      if (batchTables) currentTable = snapshot.target.table;
      if (!equal(driver.identity, snapshot.identity)) throw Error('SQLite 批次内的目标文件身份不一致');
      const schema = await read(driver, 'PRAGMA main.schema_version', [], control, 1);
      const catalogue = await readSqliteTableCatalogue(driver, snapshot.target.table, control);
      if (integer(schema[0]?.[0]) !== snapshot.schemaVersion || catalogue.schemaKey !== snapshot.catalogue.schemaKey || !equal(catalogue.xinfo, snapshot.catalogue.xinfo)) throw Error('SQLite表结构已变化，请重新读取原页');
      await verifySqliteTableScope(driver, { table: snapshot.target.table, relation: snapshot.relation }, control);
      // 副本只新增，但源行必须在同一个写事务内全部复核，避免复制陈旧的未投影字段。
      if (snapshot.queryDuplicate) for (const row of snapshot.rows.keys()) {
        control.check();
        await verifySqliteEditOriginal(driver, snapshot, row, control);
      }
      if (group.synchronization) {
        const table = snapshot.target.table;
        const effects = await read(driver, "SELECT EXISTS(SELECT 1 FROM main.sqlite_schema WHERE type='trigger' AND tbl_name=? COLLATE NOCASE)", [table], control, 1);
        if (effects.length !== 1 || integer(effects[0][0]) !== '0') throw Error('右侧表有触发器，本次同步未写入');
      }
    }
    // 原生连接始终保持外键检查开启。可延迟的约束由 SQLite 在提交时检查。
    currentTable = undefined;
    const execution = claim.synchronization || claim.batch ? await orderSqliteSyncWrites(driver, groups, control) : groups;
    record('writing');
    for (const group of execution) {
      const snapshot = group.snapshot;
      if (batchTables) currentTable = snapshot.target.table;
      for (const statement of group.statements) {
        control.check();
        if (statement.row !== undefined) {
          const source = (group.sources ?? [snapshot])[statement.source ?? 0]; if (!source) throw Error(text.stale);
          await verifySqliteEditOriginal(driver, source, statement.row, control);
        }
        control.check(); trace?.record(statement.sql); await driver.execute(statement.sql, { parameters: statement.parameters });
        const changed = await read(driver, 'SELECT changes()', [], control, 1); if (integer(changed[0]?.[0]) !== '1') throw Error('SQLite顶层修改行数不是1，整批必须回滚');
        appliedRows++; record('writing');
      }
    }
    // 所有写入完成后逐表复核，后续表引起的副作用也不能绕过校验。
    for (const group of groups) {
      const snapshot = group.snapshot;
      if (batchTables) currentTable = snapshot.target.table;
      if (group.synchronization) {
        const fields = group.synchronization.columns.map(column => projection(quote(column))).join(', ');
        for (const [row, expected] of group.synchronization.rows.entries()) {
          const where = locate(snapshot, row);
          const actual = await read(driver, 'SELECT ' + fields + ' FROM "main".' + quote(snapshot.target.table) + ' WHERE ' + where.sql + ' LIMIT 2', where.parameters, control, 2);
          if (!equal(actual, expected === undefined ? [] : [expected])) throw Error('同步后原值复核不一致，整批回滚');
        }
      }
    }
    currentTable = undefined;
    await assertSnapshotFile(snapshot, control); control.check(); record('commit-pending'); control.check(); control.beginCommit(); commitSent = true;
    trace?.record('COMMIT'); await driver.execute('COMMIT'); committed = true;
    try { record('committed'); } catch { warning = true; }
  } catch (reason) {
    failure = currentTable && reason instanceof Error ? Error('main.' + currentTable + '：' + reason.message, { cause: reason }) : reason;
    // 单条COMMIT的statementEnd已由原driver按operation顺序确认；随后completed丢失/进程退出不能抹掉提交ACK。
    const acknowledged = commitSent && reason instanceof SqliteDriverError && reason.completedStatements === 1 && reason.completedResults.length === 1
      && reason.completedResults[0].index === 0 && reason.completedResults[0].rows === 0 && !reason.completedResults[0].truncated && reason.completedResults[0].transaction === false;
    if (acknowledged) { committed = true; warning = true; try { record('committed'); } catch { /* 原提交事实优先，回调失败另记warning。 */ } }
  }
  if (!committed) {
    control.beginCleanup();
    if (driver.isUsable && driver.transaction === true) try { trace?.record('ROLLBACK'); await driver.execute('ROLLBACK'); rollback = true; } catch (reason) { control.cleanupFailed(reason); failure = new AggregateError([failure, reason], 'SQLite原修改失败且整批回滚未确认', { cause: failure }); }
    else if (begun && !rollback) { const reason = Error('SQLite写事务原回滚事实未知'); control.cleanupFailed(reason); failure ??= reason; }
  }
  const outcome: SqliteTableEditOutcome['outcome'] = committed ? 'committed' : rollback ? 'rolled-back' : begun || commitSent ? 'unknown' : 'not-sent';
  if (!committed) try { record(outcome); } catch { warning = true; }
  const captured = trace?.snapshot();
  return { operationId: input.operationId, target: { ...snapshot.target }, outcome, counts: { ...claim.counts }, fact: fact(outcome), message: committed ? text.committed : outcome === 'unknown' ? text.unknown : outcome === 'rolled-back' ? text.rolledBack + (failure instanceof Error ? ' ' + failure.message : '') : failure instanceof Error ? failure.message : text.stale, ...(warning ? { cleanupWarning: true } : {}), ...(captured ? { writeTrace: captured } : {}) };
}
